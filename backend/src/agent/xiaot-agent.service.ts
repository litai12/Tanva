// 经 Tanva new-api 渠道流式调用小T（xiaot-agent 模型），把标准 chat.completion.chunk
// 翻译成 AgentRunEvent 推给前端；签名模式按每次网关实际消费结算，未配置时保留成功回合固定费。
// 生成/分析宿主任务由各自链路另行计费。
import { ConflictException, ForbiddenException, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DeepSeekChatBillingService, DeepSeekChatCharge } from '../ai/services/deepseek-chat-billing.service';
import { ConfigService } from '@nestjs/config';
import { CreditsService } from '../credits/credits.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAgentRunDto } from './dto/agent-run.dto';
import { AgentEventType } from './agent.types';
import {
  assertXiaotUpstreamDelivery,
  buildXiaotDurableSessionKey,
  buildXiaotUpstreamSessionUser,
  isXiaotInterruptedStreamEnvelope,
  isXiaotHostExecutionSuspension,
  readXiaotOpenAiTurnId,
} from './xiaot-agent-delivery';
import {
  isXiaotDeferredReplayFrame,
  isXiaotDurableContinuationPlaceholder,
  replayXiaotTurn,
  XiaotReplayFrame,
  XiaotTurnReplayError,
} from './xiaot-agent-recovery';
import {
  buildCanvasContextSummary,
  buildCapabilityManifestSummary,
  queryCanvasContext,
  queryCapabilityManifest,
  queryDesktopTools,
  resolveLocalGreeting,
} from './xiaot-host-context';

/**
 * 可选的实时文本通道（移动端 /m 使用；画布不传，行为不变）。
 * delta 为上游增量；reset 表示此前下发的文本作废（断线续接 / 物理窗口挂起回放会从头重放）。
 */
export interface XiaotTextStream {
  delta(text: string): void;
  reset(): void;
}

type XiaotEmit = (
  type: AgentEventType,
  payload: { title?: string; message?: string; data?: Record<string, unknown> },
) => void;

type ChatMessage = { role: 'system' | 'user'; content: string };

/** 按 tool_call index 累积的分片缓冲（兼容 arguments 跨帧分片的 OpenAI 协议形态）。 */
type ToolCallAccumulator = { id: string; name: string; args: string };
type ContextQueryRequest = {
  name: 'query_canvas' | 'query_capabilities' | 'query_desktop_tools';
  arguments: Record<string, unknown>;
};
type RunContinuation = {
  depth: number;
  deadlineAt: number;
  usageUnits: number;
  text: string;
  patchCount: number;
  hostToolCount: number;
  hostUiCount: number;
  model: string;
  hostScopeId: string;
  billingIdentity?: string;
  gatewayMode?: boolean;
  billingTeamId?: string | null;
  billingOrders?: unknown[];
};

class XiaotInterruptedStreamError extends Error {
  constructor() {
    super('xiaot-agent upstream stream interrupted');
    this.name = 'XiaotInterruptedStreamError';
  }
}

class XiaotTransportReadError extends Error {
  constructor(readonly diagnostic: string) {
    super('xiaot-agent transport read failed');
    this.name = 'XiaotTransportReadError';
  }
}

/** 小T固定模型，与前端 xiaotChatModels.ts 保持一致。 */
export const XIAOT_CHAT_MODELS = [
  'xiaot-agent-deepseek-v4-flash',
] as const;
const DEFAULT_XIAOT_CHAT_MODEL = XIAOT_CHAT_MODELS[0];

function readRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 未配置消费订单签名时保留的旧成功回合固定积分。 */
export const XIAOT_CHAT_CREDITS_PER_RUN = 2;

@Injectable()
export class XiaotAgentService {
  private readonly logger = new Logger(XiaotAgentService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly creditsService: CreditsService,
    private readonly prisma: PrismaService,
    @Optional() private readonly chatBilling?: DeepSeekChatBillingService,
  ) {}

  private get baseUrl(): string {
    const raw =
      this.config.get<string>('NEW_API_BASE_URL') || 'http://localhost:4458';
    return raw.trim().replace(/\/+$/, '');
  }

  private get apiKey(): string {
    return (
      this.config.get<string>('NEW_API_KEY') ||
      this.config.get<string>('NEW_API_TOKEN') ||
      ''
    );
  }

  /** 流式总时长上限（毫秒），默认 15 分钟；超时 abort 整个请求。 */
  private get timeoutMs(): number {
    const parsed = Number(
      this.config.get<string>('XIAOT_AGENT_TIMEOUT_MS') || '900000',
    );
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 900000;
  }

  private buildMessages(dto: CreateAgentRunDto, includeHostContext: boolean): ChatMessage[] {
    const messages: ChatMessage[] = [];
    if (includeHostContext && dto.capabilityManifest) {
      messages.push({
        role: 'system',
        content: `<capability_manifest>${JSON.stringify(
          buildCapabilityManifestSummary(dto.capabilityManifest),
        )}</capability_manifest>`,
      });
    }
    if (includeHostContext && dto.canvasContext) {
      messages.push({
        role: 'system',
        content: `<canvas_context>${JSON.stringify(
          buildCanvasContextSummary(dto.canvasContext, dto.prompt),
        )}</canvas_context>`,
      });
    }
    if (includeHostContext && dto.generationContract) {
      messages.push({
        role: 'system',
        content: `<generation_contract>${JSON.stringify(dto.generationContract)}</generation_contract>`,
      });
    }
    // 风格参考图：拼进 prompt 前缀，指示小T把它接入生成节点 img 输入
    const prompt = dto.styleReferenceUrl
      ? `【风格参考图】${dto.styleReferenceUrl}（把它接入生成节点的 img 输入作为风格参考）\n${dto.prompt}`
      : dto.prompt;
    messages.push({ role: 'user', content: prompt });
    return messages;
  }

  /**
   * 判定是否为"真团队"（存在且非个人团队）。对齐 credits 侧口径
   * `teamId = (activeTeam && !activeTeam.isPersonal) ? activeTeam.id : null`；
   * 个人空间(isPersonal)或空 header 一律返 null，走个人隔离分支。
   */
  private async resolveRealTeamId(teamId?: string, userId?: string): Promise<string | null> {
    const id = typeof teamId === 'string' ? teamId.trim() : '';
    if (!id) return null;
    if (this.chatBilling?.isGatewayEnabled()) {
      const team = await this.prisma.team.findUnique({ where: { id }, select: { isPersonal: true, status: true } });
      const member = await this.prisma.teamMembership.findUnique({
        where: { teamId_userId: { teamId: id, userId: userId! } }, select: { userId: true },
      });
      if (!team || team.status !== 'active' || !member) throw new ForbiddenException('当前账号无权使用此团队积分');
      return team.isPersonal === false ? id : null;
    }
    try {
      const team = await this.prisma.team.findUnique({
        where: { id },
        select: { isPersonal: true },
      });
      return team && team.isPersonal === false ? id : null;
    } catch {
      return null;
    }
  }

  async run(
    dto: CreateAgentRunDto,
    userId: string,
    emit: XiaotEmit,
    teamId?: string,
    continuation?: RunContinuation,
    resolveCanvasQuery?: (args: Record<string, unknown>) => Promise<Record<string, unknown>>,
    rootRunId?: string,
    textStream?: XiaotTextStream,
    options?: { model?: string },
  ): Promise<void> {
    // 默认 DeepSeek；旧请求体与环境配置仍不能改模型。只有宿主（/m）按网关登记的小T模型校验过的选择可以换，
    // 续跑沿用首轮选择（12-01 用户：m 站可选对话模型）。
    const model = continuation?.model || options?.model || DEFAULT_XIAOT_CHAT_MODEL;
    const selectedModel = model !== DEFAULT_XIAOT_CHAT_MODEL;

    if (!continuation) {
      const localGreeting = resolveLocalGreeting(dto.prompt);
      if (localGreeting) {
        emit('run_started', { title: '小T已接入', data: { model, route: 'local-greeting' } });
        emit('assistant_delta', { data: { delta: localGreeting } });
        emit('final', { message: localGreeting, data: { text: localGreeting, patchCount: 0, usageUnits: 0 } });
        emit('done', {});
        return;
      }
    }

    // 记忆/skill/画像隔离维度：真团队 → 全团队共享同一空间；个人模式 → 每用户独立。
    // 前缀防 team/user id 命名空间相撞。
    const realTeamId = continuation ? continuation.billingTeamId ?? null : await this.resolveRealTeamId(teamId, userId);
    const billingIdentity = continuation?.billingIdentity || rootRunId || randomUUID();
    const gatewayMode = continuation?.gatewayMode ?? (selectedModel || this.chatBilling?.isGatewayEnabled() === true
      || (!!rootRunId && await this.chatBilling?.hasGatewayOrder?.(userId, `${billingIdentity}:0`) === true));
    const billingOrders = [...(continuation?.billingOrders || [])];
    const hostScopeId = continuation?.hostScopeId ||
      (realTeamId ? `team:${realTeamId}` : `user:${userId}`);
    if (!continuation) {
      emit('run_started', {
        title: '小T已接入',
        data: { model },
      });
    }

    // 流式总时长上限：超时 abort fetch/reader，异常沿现有 catch 路径转成 error+done 事件。
    const controller = new AbortController();
    const deadlineAt = continuation?.deadlineAt ?? Date.now() + this.timeoutMs;
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) throw new Error('小T请求超时，未取得完整执行结果');
    const timeout = setTimeout(() => controller.abort(), remainingMs);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let charge: DeepSeekChatCharge | undefined;
    let outputSaved = false;
    let billingResponse: unknown;
    try {
      const requestBody = {
        model,
        stream: true,
        // 终帧 usage 仅供审计；新模式使用网关消费金额，旧模式保留固定费。
        stream_options: { include_usage: true },
        // v2 hard cutover: v1 upstream histories may contain repeated tool-schema
        // failures. Keep those records intact but never feed them into a v2 turn.
        user: buildXiaotUpstreamSessionUser(dto.sessionId, userId),
        metadata: { host_user_id: hostScopeId },
        host_user_id: hostScopeId,
        messages: this.buildMessages(dto, true),
      };
      const rawBody = JSON.stringify(requestBody);
      if (gatewayMode) {
        charge = await this.chatBilling!.begin({ userId, teamId: teamId || null, model, selectedModel,
          ...(selectedModel ? { reservedCredits: 10 } : {}),
          serviceType: 'agent-chat', serviceName: 'xiaot-agent', requestBody,
          identity: `${billingIdentity}:${continuation?.depth || 0}` });
        if (charge.duplicate) {
          if (charge.response === undefined) {
            const billing = await this.chatBilling!.reconcileGateway(charge);
            outputSaved = true;
            throw new ConflictException({ code: 'XIAOT_REQUEST_ACCEPTED', outputStatus: 'unknown',
              orderId: charge.apiUsageId, billing });
          }
          const saved = readRecord(charge.response);
          const billing = await this.chatBilling!.gatewayOutput(charge, charge.response,
            saved?.success === false ? 'failed' : 'ready');
          outputSaved = true;
          if (saved?.success === false) {
            throw new Error(String(readRecord(saved.error)?.message || '原小T请求失败，消费状态已独立记录'));
          }
          if (typeof saved?.contextQueryCount === 'number' && saved.contextQueryCount > 0) {
            throw new ConflictException({ code: 'XIAOT_REQUEST_ACCEPTED', outputStatus: 'context_handoff',
              orderId: charge.apiUsageId, billing, response: saved });
          }
          emit('final', { message: typeof saved?.text === 'string' ? saved.text : '',
            data: { ...saved, billing, orderId: charge.apiUsageId, replayed: true } });
          emit('done', {});
          return;
        }
      }
      const orderHeaders = charge ? await this.chatBilling!.gatewayHeaders(charge,
        { method: 'POST', path: '/v1/chat/completions', rawBody }) : {};
      const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
          ...orderHeaders,
        },
        body: rawBody,
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        let detail = '';
        try {
          detail = (await response.text()).slice(0, 300);
        } catch {}
        throw new Error(
          `xiaot-agent upstream error: status=${response.status} body=${detail}`,
        );
      }

      reader = response.body.getReader();
      emit('step_started', { title: '小T已受理，正在处理请求' });
      const decoder = new TextDecoder('utf-8');
      // 跨 read 的行缓冲：一次 read 可能截断在行中间。
      let buffer = '';
      let fullText = '';
      let patchCount = 0;
      let hostToolCount = 0;
      let hostUiCount = 0;
      let usageUnits = 0;
      let finishReason: string | null = null;
      let doneReceived = false;
      let upstreamTurnId: string | null = null;
      const contextQueries: ContextQueryRequest[] = [];
      const deliveredToolCallKeys = new Set<string>();
      const deliveredMediaUrls = new Set<string>();
      // 小T facade 通常"每帧完整下发一个 tool_call"（arguments 一次给全），走单帧直解路径；
      // 但标准 OpenAI 协议允许 arguments 按同 index 跨帧分片，所以 parse 失败时按 index 累积、
      // 后续帧补齐后再试，成功即 emit 并清该 index——两种形态都覆盖。
      const toolCallBuffers = new Map<number, ToolCallAccumulator>();

      const deliverCompletedToolCall = (
        toolName: string,
        parsedArgs: Record<string, unknown>,
        toolCallId: string,
      ): void => {
        const fallbackKey = `${toolName}:${JSON.stringify(parsedArgs)}`;
        const deliveryKey = toolCallId.trim() || fallbackKey;
        if (deliveredToolCallKeys.has(deliveryKey)) return;
        deliveredToolCallKeys.add(deliveryKey);

        if (toolName === 'flow_patch') {
          patchCount += 1;
          emit('step_started', { title: '正在执行画布操作' });
          emit('flow_patch', { data: { patch: parsedArgs } });
          return;
        }
        if (toolName === 'host_tool') {
          if (typeof parsedArgs.name !== 'string' || !parsedArgs.name.trim()) return;
          if (
            parsedArgs.name === 'query_canvas' ||
            parsedArgs.name === 'query_capabilities' ||
            parsedArgs.name === 'query_desktop_tools'
          ) {
            contextQueries.push({
              name: parsedArgs.name,
              arguments: readRecord(parsedArgs.arguments) || {},
            });
            return;
          }
          hostToolCount += 1;
          emit('host_tool', {
            data: {
              name: parsedArgs.name,
              arguments: readRecord(parsedArgs.arguments) || {},
            },
          });
          return;
        }
        if (toolName === 'host_ui') {
          if (typeof parsedArgs.kind !== 'string' || !parsedArgs.kind.trim()) return;
          hostUiCount += 1;
          emit('host_ui', {
            data: { kind: parsedArgs.kind, payload: parsedArgs.payload },
          });
        }
      };

      const deliverHostUi = (kind: string, payload: unknown, key: string): void => {
        if (deliveredToolCallKeys.has(key)) return;
        deliveredToolCallKeys.add(key);
        hostUiCount += 1;
        emit('host_ui', { data: { kind, payload } });
      };

      const handleReplayFrame = (frame: XiaotReplayFrame): void => {
        const data = frame.data;
        if (isXiaotDeferredReplayFrame(frame)) {
          // A physical execution window ended, but the durable task owns a
          // verified continuation. Discard its public placeholder/partial text;
          // replayXiaotTurn reconnects from this exact event id and waits for
          // the later logical terminal without resubmitting the prompt.
          if (frame.event === 'result') { fullText = ''; textStream?.reset(); }
          doneReceived = false;
          return;
        }
        if (frame.event === 'content') {
          const delta = typeof data.delta === 'string' ? data.delta : '';
          if (delta) { fullText += delta; textStream?.delta(delta); }
          return;
        }
        if (frame.event === 'tool') {
          const toolName = typeof data.toolName === 'string' ? data.toolName : '';
          const status = typeof data.status === 'string' ? data.status : '';
          const input = readRecord(data.input);
          if (
            status === 'succeeded' &&
            input &&
            (toolName === 'flow_patch' || toolName === 'host_tool')
          ) {
            deliverCompletedToolCall(
              toolName,
              input,
              typeof data.toolCallId === 'string' ? data.toolCallId : '',
            );
          }
          return;
        }
        if (frame.event === 'suggestions') {
          const items = Array.isArray(data.items)
            ? data.items
                .map((item) =>
                  typeof item === 'string'
                    ? item
                    : typeof readRecord(item)?.text === 'string'
                      ? String(readRecord(item)?.text)
                      : '',
                )
                .filter((item) => item.trim().length > 0)
            : [];
          if (items.length > 0) {
            deliverHostUi('suggestions', { items }, frame.id || `suggestions:${JSON.stringify(items)}`);
          }
          return;
        }
        if (frame.event === 'block' && data.op === 'set') {
          const block = readRecord(data.block);
          if (block?.type === 'choice') {
            deliverHostUi(
              'request_user_input',
              {
                requestId: typeof block.requestId === 'string' ? block.requestId : '',
                questions: Array.isArray(block.questions) ? block.questions : [],
              },
              frame.id || `choice:${JSON.stringify(block)}`,
            );
          } else if (block?.type === 'media' && Array.isArray(block.items)) {
            for (const item of block.items) {
              const url = readRecord(item)?.url;
              if (typeof url === 'string' && url) deliveredMediaUrls.add(url);
            }
            deliverHostUi(
              'media',
              {
                layout: block.layout === 'grid' ? 'grid' : 'single',
                items: block.items,
              },
              frame.id || `media:${JSON.stringify(block.items)}`,
            );
          }
          return;
        }
        if (frame.event === 'result') {
          const resultResponse = readRecord(data.response);
          if (!fullText && typeof resultResponse?.text === 'string') {
            fullText = resultResponse.text;
          }
          const assets = Array.isArray(resultResponse?.assets)
            ? resultResponse.assets
            : [];
          const freshMedia = assets
            .map((asset) => readRecord(asset))
            .filter((asset): asset is Record<string, unknown> => Boolean(asset))
            .filter((asset) => asset.type !== 'file' && typeof asset.url === 'string')
            .filter((asset) => {
              const url = String(asset.url);
              if (deliveredMediaUrls.has(url)) return false;
              deliveredMediaUrls.add(url);
              return true;
            })
            .map((asset) => ({
              kind: asset.type === 'video' ? 'video' : 'image',
              url: asset.url,
              ...(typeof asset.thumbnailUrl === 'string'
                ? { thumbnailUrl: asset.thumbnailUrl }
                : {}),
            }));
          if (freshMedia.length > 0) {
            deliverHostUi(
              'media',
              { layout: freshMedia.length > 1 ? 'grid' : 'single', items: freshMedia },
              frame.id || `result-media:${JSON.stringify(freshMedia)}`,
            );
          }
          finishReason =
            patchCount + hostToolCount + hostUiCount + contextQueries.length > 0 ? 'tool_calls' : 'stop';
          doneReceived = true;
          return;
        }
        if (frame.event === 'done') {
          finishReason =
            patchCount + hostToolCount + hostUiCount + contextQueries.length > 0 ? 'tool_calls' : 'stop';
          doneReceived = true;
          return;
        }
        if (frame.event === 'error' && data.terminal === true) {
          this.logger.warn(
            `xiaot-agent replay reached terminal error for ${upstreamTurnId || 'unknown'}: ${JSON.stringify(data).slice(0, 1000)}`,
          );
          throw new Error('小T任务执行失败，已停止本次操作');
        }
      };

      const handleLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload) return;
        if (payload === '[DONE]') {
          doneReceived = true;
          return;
        }
        if (doneReceived) {
          throw new Error('xiaot-agent protocol error: received data after [DONE]');
        }

        let parsedValue: unknown;
        try {
          parsedValue = JSON.parse(payload) as unknown;
        } catch {
          throw new Error('xiaot-agent protocol error: invalid JSON data frame');
        }
        const parsed = readRecord(parsedValue);
        if (!parsed) {
          throw new Error('xiaot-agent protocol error: data frame must be an object');
        }
        upstreamTurnId = readXiaotOpenAiTurnId(parsed.id) || upstreamTurnId;
        if (parsed.error) {
          if (isXiaotHostExecutionSuspension(parsed.error)) {
            // The flow_patch/host_tool frames emitted before this terminal are
            // now owned by Tanva's host executor. Normalize the logical finish
            // reason, but do not mark the SSE transport as done yet: new-api may
            // legally append its usage audit chunk before the real [DONE] frame.
            // Conflating the suspension with [DONE] made successful Excel/PPT
            // deliveries fail with "received data after [DONE]".
            finishReason = 'tool_calls';
            return;
          }
          if (isXiaotInterruptedStreamEnvelope(parsed.error)) {
            throw new XiaotInterruptedStreamError();
          }
          throw new Error(
            `xiaot-agent stream error: ${JSON.stringify(parsed.error).slice(0, 300)}`,
          );
        }

        const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
        const choice = readRecord(choices[0]);
        const delta = readRecord(choice?.delta);
        if (typeof delta?.content === 'string' && delta.content) {
          fullText += delta.content;
          textStream?.delta(delta.content);
        }

        if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
          finishReason = choice.finish_reason;
        }

        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const toolCall = readRecord(tc);
            const toolFunction = readRecord(toolCall?.function);
            const index = typeof toolCall?.index === 'number' ? toolCall.index : 0;
            let acc = toolCallBuffers.get(index);
            // 同 index 出现新 id 时视为新的一次 tool_call，重置累积器。
            if (
              acc &&
              typeof toolCall?.id === 'string' &&
              toolCall.id &&
              acc.id &&
              toolCall.id !== acc.id
            ) {
              acc = undefined;
            }
            if (!acc) {
              acc = { id: '', name: '', args: '' };
              toolCallBuffers.set(index, acc);
            }
            if (typeof toolCall?.id === 'string' && toolCall.id) acc.id = toolCall.id;
            if (typeof toolFunction?.name === 'string') acc.name += toolFunction.name;
            if (typeof toolFunction?.arguments === 'string') {
              acc.args += toolFunction.arguments;
            }

            // 累积对所有 name 通用，flush 时按 name 分派。
            if (
              acc.name !== 'flow_patch' &&
              acc.name !== 'host_tool' &&
              acc.name !== 'host_ui'
            )
              continue;
            let parsedArgs: unknown;
            try {
              parsedArgs = JSON.parse(acc.args);
            } catch {
              continue; // 分片未齐，等后续帧补齐后再试
            }
            toolCallBuffers.delete(index);
            const args = readRecord(parsedArgs);
            if (!args) continue;
            deliverCompletedToolCall(acc.name, args, acc.id);
          }
        }

        const totalTokens = readRecord(parsed.usage)?.total_tokens;
        if (typeof totalTokens === 'number' && Number.isFinite(totalTokens)) {
          usageUnits = Math.max(usageUnits, totalTokens);
        }
      };

      let interrupted = false;
      try {
        while (true) {
          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await reader.read();
          } catch (error: unknown) {
            if (controller.signal.aborted) throw error;
            throw new XiaotTransportReadError(
              error instanceof Error ? error.message : String(error),
            );
          }
          const { done, value } = readResult;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            handleLine(line);
          }
          if (doneReceived) break;
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          handleLine(buffer);
        }
      } catch (error: unknown) {
        if (
          !(error instanceof XiaotInterruptedStreamError) &&
          !(error instanceof XiaotTransportReadError)
        ) {
          throw error;
        }
        if (error instanceof XiaotTransportReadError) {
          this.logger.warn(
            `xiaot-agent transport read failed before terminal: ${error.diagnostic}`,
          );
        }
        interrupted = true;
      }

      const durableContinuationPending =
        isXiaotDurableContinuationPlaceholder(fullText);
      if ((interrupted || !doneReceived || durableContinuationPending) && upstreamTurnId) {
        emit('step_started', {
          title: '正在恢复已受理的任务',
          data: { upstreamTurnId },
        });
        this.logger.warn(
          durableContinuationPending
            ? `xiaot-agent physical window suspended; following durable turn ${upstreamTurnId}`
            : `xiaot-agent live stream interrupted; replaying accepted turn ${upstreamTurnId}`,
        );
        // The durable journal is authoritative and starts at sequence one.
        // Text was deliberately buffered, so replacing it cannot make the user
        // see duplicated or pre-terminal internal copy. Tool calls remain
        // protected by their stable toolCallId set.
        await reader.cancel().catch(() => {});
        fullText = '';
        textStream?.reset();
        toolCallBuffers.clear();
        try {
          await replayXiaotTurn({
            gatewayBaseUrl: this.baseUrl,
            apiKey: this.apiKey,
            sessionKey: buildXiaotDurableSessionKey(requestBody.user),
            turnId: upstreamTurnId,
            signal: controller.signal,
            onFrame: handleReplayFrame,
          });
        } catch (error: unknown) {
          if (error instanceof XiaotTurnReplayError) {
            this.logger.warn(
              `xiaot-agent replay request failed for ${upstreamTurnId}: ${error.diagnostic}`,
            );
          }
          throw error;
        }
      } else if (interrupted) {
        throw new Error('小T任务已被受理，但响应中断且缺少安全续接标识');
      }

      const nextUsageUnits = (continuation?.usageUnits || 0) + usageUnits;
      const nextText = `${continuation?.text || ''}${fullText}`;
      const nextPatchCount = (continuation?.patchCount || 0) + patchCount;
      const nextHostToolCount = (continuation?.hostToolCount || 0) + hostToolCount;
      const nextHostUiCount = (continuation?.hostUiCount || 0) + hostUiCount;
      billingResponse = { text: fullText, patchCount, hostToolCount, hostUiCount,
        contextQueryCount: contextQueries.length };

      if (contextQueries.length > 0) {
        if (!doneReceived || toolCallBuffers.size > 0 || finishReason !== 'tool_calls') {
          throw new Error('xiaot-agent context query ended with an invalid tool-call state');
        }
        if (charge) {
          const billing = await this.chatBilling!.gatewayOutput(charge, billingResponse, 'ready');
          outputSaved = true;
          billingOrders.push({ ...billing, orderId: charge.apiUsageId, basis: 'gateway_fixed_price' });
        }
        const depth = continuation?.depth || 0;
        emit('step_started', { title: '正在读取画布与工具信息' });
        const uniqueQueries = [...new Map(contextQueries.map((query) =>
          [JSON.stringify(query), query] as const)).values()];
        const results = await Promise.all(uniqueQueries.map(async (query) => ({
          name: query.name,
          result:
            query.name === 'query_canvas'
              ? resolveCanvasQuery
                ? await resolveCanvasQuery(query.arguments)
                : queryCanvasContext(dto.canvasContext, query.arguments)
              : query.name === 'query_desktop_tools'
                ? queryDesktopTools(dto.capabilityManifest, query.arguments)
                : queryCapabilityManifest(dto.capabilityManifest, query.arguments),
        })));
        emit('step_completed', { title: '画布与工具信息已读取' });
        this.logger.log(`xiaot-agent context handoff: queries=${results.length} depth=${depth + 1}`);
        // Release this finished physical stream before opening its successor.
        await reader?.cancel().catch(() => {});
        clearTimeout(timeout);
        await this.run(
          {
            ...dto,
            prompt:
              `<host_tool_results>${JSON.stringify(results)}</host_tool_results>\n` +
              '以上是宿主按你刚才的请求返回的局部结果。请继续完成上一条用户请求；如信息仍不足，只能再次发起范围更小的查询。',
          },
          userId,
          emit,
          teamId,
          {
            depth: depth + 1,
            deadlineAt,
            usageUnits: nextUsageUnits,
            text: nextText,
            patchCount: nextPatchCount,
            hostToolCount: nextHostToolCount,
            hostUiCount: nextHostUiCount,
            model,
            hostScopeId,
            billingIdentity,
            gatewayMode,
            billingTeamId: realTeamId,
            billingOrders,
          },
          resolveCanvasQuery,
          rootRunId,
          textStream,
        );
        return;
      }

      assertXiaotUpstreamDelivery({
        text: fullText,
        patchCount,
        hostToolCount,
        hostUiCount,
        incompleteToolCallCount: toolCallBuffers.size,
        finishReason,
        doneReceived,
      });

      if (charge) {
        const billing = await this.chatBilling!.gatewayOutput(charge, billingResponse, 'ready');
        outputSaved = true;
        billingOrders.push({ ...billing, orderId: charge.apiUsageId, basis: 'gateway_fixed_price' });
      } else await this.settleCredits(userId, nextUsageUnits, model, {
        textChars: nextText.length,
        patchCount: nextPatchCount,
        hostToolCount: nextHostToolCount,
        hostUiCount: nextHostUiCount,
        contextQueryCount: continuation?.depth || 0,
      });

      if (nextText) {
        emit('assistant_delta', { data: { delta: nextText } });
      }
      emit('final', {
        message: nextText,
        data: { text: nextText, patchCount: nextPatchCount, usageUnits: nextUsageUnits,
          ...(billingOrders.length ? { billingOrders } : {}) },
      });
      emit('done', {});
    } catch (error) {
      if (charge && !outputSaved) {
        const billing = await this.chatBilling!.gatewayOutput(charge,
          { success: false, error: { message: error instanceof Error ? error.message : String(error) }, partial: billingResponse }, 'failed');
        emit('step_completed', { title: '消费订单已记录', data: { billing, orderId: charge.apiUsageId } });
      }
      if (controller.signal.aborted) {
        throw new Error('小T执行超时，未收到完整结果；已下发的画布操作和生成资产会保留，请查看画布状态');
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      // 兜底释放上游 socket（正常读完 cancel 是幂等 no-op）。
      void reader?.cancel().catch(() => {});
    }
  }

  private async settleCredits(
    userId: string,
    usageUnits: number,
    model: string,
    meta: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.creditsService.deductExact(
        userId,
        null,
        XIAOT_CHAT_CREDITS_PER_RUN,
        {
          serviceType: 'agent-chat',
          serviceName: 'xiaot-agent',
          provider: 'new-api',
          model,
          requestParams: {
            billingMode: 'fixed_per_completed_run',
            chatCredits: XIAOT_CHAT_CREDITS_PER_RUN,
            // 仅保留上游 usage 作运营审计，不再参与 Tanva 对话计费。
            usageUnits,
            ...meta,
          },
        },
      );
    } catch (error) {
      // v1 取舍：回复已经完整送达前端，扣费失败只记日志不回滚/不中断，
      // 避免用户看到"内容成功但报错"的割裂体验；后续可加异步补扣。
      this.logger.error(
        `xiaot-agent settleCredits failed for user ${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
