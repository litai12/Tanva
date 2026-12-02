import 'reflect-metadata';
import assert from 'node:assert/strict';
import { XiaotAgentService } from './xiaot-agent.service';

async function main() {
  const originalFetch = globalThis.fetch;
  let legacyCharges = 0;
  const orders: any[] = [];
  const outputStatuses: string[] = [];
  const emitted: any[] = [];
  let requests = 0;
  let enabled = true;
  const coordinator = {
    isGatewayEnabled: () => enabled,
    begin: async (input: any) => { orders.push(input); return { apiUsageId: input.identity, gatewayMode: true, duplicate: false }; },
    gatewayHeaders: async (charge: any, request: any) => {
      assert.equal(JSON.parse(request.rawBody).model, 'xiaot-agent-deepseek-v4-flash');
      return { 'X-Tanva-Order-Id': charge.apiUsageId, 'X-Tanva-Signature': 'test' };
    },
    gatewayOutput: async (_charge: any, _output: any, status: string) => {
      outputStatuses.push(status); return { enabled: true, status: 'pending' };
    },
  };
  const service = new XiaotAgentService({ get: () => undefined } as any,
    { deductExact: async () => { legacyCharges++; } } as any, {} as any, coordinator as any);
  globalThis.fetch = async (_url, init) => {
    requests++;
    enabled = false; // An accepted continuation must keep its signed mode.
    assert.equal((init?.headers as any)['X-Tanva-Order-Id'], `stable-run:${requests - 1}`);
    const delta = requests < 3 ? { tool_calls: [{ index: 0, id: `query-${requests}`,
      function: { name: 'host_tool', arguments: JSON.stringify({ name: 'query_canvas', arguments: { scope: 'all' } }) } }] }
      : { content: '真实完成正文' };
    const frame = { choices: [{ delta, finish_reason: requests < 3 ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 0, completion_tokens: 100000, total_tokens: 100000 } };
    return new Response(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
  };
  try {
    await service.run({ prompt: '读取画布', sessionId: 'session', mode: 'canvasAgent', canvasContext: { nodes: [], edges: [] } },
      'user-test', (type, payload) => emitted.push({ type, ...payload }), undefined, undefined, undefined, 'stable-run');
    assert.equal(requests, 3);
    assert.deepEqual(orders.map(order => order.identity), ['stable-run:0', 'stable-run:1', 'stable-run:2']);
    assert.deepEqual(outputStatuses, ['ready', 'ready', 'ready']);
    assert.equal(legacyCharges, 0, 'gateway mode must not double-charge legacy two credits');
    const final = emitted.find(event => event.type === 'final');
    assert.equal(final.data.text, '真实完成正文');
    assert.equal(final.data.billingOrders.length, 3, 'pending consumption cannot discard successful output');
    assert.ok(final.data.billingOrders.every((bill: any) => bill.basis === 'gateway_fixed_price'));
    enabled = true;
    coordinator.begin = async () => ({ apiUsageId: 'failed-original', gatewayMode: true, duplicate: true,
      response: { success: false, error: { message: 'original upstream failure' } } }) as any;
    await assert.rejects(service.run({ prompt: '原请求', mode: 'canvasAgent' }, 'user-test', () => undefined,
      undefined, undefined, undefined, 'original'), /original upstream failure/);
    coordinator.begin = async () => ({ apiUsageId: 'handoff-original', gatewayMode: true, duplicate: true,
      response: { text: '', contextQueryCount: 1 } }) as any;
    await assert.rejects(service.run({ prompt: '原请求', mode: 'canvasAgent' }, 'user-test', () => undefined,
      undefined, undefined, undefined, 'original'), error => (error as any).getResponse().outputStatus === 'context_handoff');
    assert.equal(requests, 3, 'saved failures or context handoffs must not be resubmitted or reported as completed tasks');
    // 12-01：/m 选的非默认小T模型：网页 scope 关着也只走签名订单（按实际用量），请求与续跑都用所选模型。
    enabled = false; requests = 0; orders.length = 0; legacyCharges = 0;
    const sentModels: string[] = [];
    coordinator.begin = async (input: any) => { orders.push(input); return { apiUsageId: input.identity, gatewayMode: true, duplicate: false }; };
    coordinator.gatewayHeaders = async (charge: any, request: any) => { sentModels.push(JSON.parse(request.rawBody).model); return { 'X-Tanva-Order-Id': charge.apiUsageId }; };
    globalThis.fetch = async () => {
      requests++;
      const delta = requests < 2 ? { tool_calls: [{ index: 0, id: 'q', function: { name: 'host_tool', arguments: JSON.stringify({ name: 'query_canvas', arguments: { scope: 'all' } }) } }] }
        : { content: '选定模型回复' };
      return new Response(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: requests < 2 ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`);
    };
    await service.run({ prompt: '读取画布', sessionId: 's2', mode: 'canvasAgent', canvasContext: { nodes: [], edges: [] } }, 'user-test', () => undefined,
      undefined, undefined, undefined, 'picked-run', undefined, { model: 'xiaot-agent-gpt-5-6-terra' });
    assert.deepEqual(sentModels, ['xiaot-agent-gpt-5-6-terra', 'xiaot-agent-gpt-5-6-terra'], 'continuations keep the picked model');
    assert.ok(orders.every(order => order.selectedModel === true && order.model === 'xiaot-agent-gpt-5-6-terra'));
    assert.equal(legacyCharges, 0, 'a picked model is never billed the fixed two credits');
    console.log('Xiaot physical orders, pending output and legacy charge exclusion: passed');
  } finally { globalThis.fetch = originalFetch; }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
