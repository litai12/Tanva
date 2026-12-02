// /m 的模型与规格选择（纯函数，便于单测）。12-01 用户：「给 tanvas 的 m 站添加选择对话模型 & 图片模型 & 视频模型，包括对应尺寸和分辨率」。
// 选择存在客户端、每轮随消息发来；服务端按当前目录逐项校验，不认识的值回落默认，绝不原样透传。
import {
  IMAGE_MODEL_OPTIONS, NANO21_RATIOS, VIDEO_MODEL_OPTIONS, VIDEO_RATIOS, VIDEO_RESOLUTIONS, VIP_MODELS, VIP_QUALITIES, VIP_RATIOS,
} from '../video-production/requests';

/** 小T默认模型：每轮固定费；其余网关登记的 xiaot-agent-* 按签名订单实际用量结算。 */
export const DEFAULT_CHAT_MODEL = 'xiaot-agent-deepseek-v4-flash';
export const CHAT_MODEL_PREFIX = 'xiaot-agent-';
export const DEFAULT_IMAGE_MODEL = 'gpt-image-2.6-sunburst';
export const DEFAULT_IMAGE_RESOLUTION = '2K';
export const DEFAULT_VIDEO_RESOLUTION = '720P';
/** 画幅/视频模型的「自动」：由小T按内容定（成片默认 9:16，复刻跟随原片，视频模型按规划）。 */
export const AUTO = 'auto';

const COMMON_IMAGE_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2'];
const IMAGE_RESOLUTIONS = ['1K', '2K', '4K'];

export type ChatModelOption = { modelKey: string; label: string; billing: 'fixed' | 'usage' };
export type ImageModelSpec = { modelKey: string; label: string; description: string; aspectRatios: string[]; resolutions: string[]; qualities: string[] };
export type VideoModelSpec = { modelKey: string; label: string; description: string; aspectRatios: string[]; resolutions: string[] };

export type MobileModelPrefs = {
  chatModel: string;
  image: { model: string; aspectRatio: string; resolution: string; quality?: string };
  video: { model: string; aspectRatio: string; resolution: string };
};

export function imageModelSpecs(): ImageModelSpec[] {
  return IMAGE_MODEL_OPTIONS.map(option => {
    const vip = VIP_MODELS.has(option.model);
    const aspectRatios = vip ? VIP_RATIOS : option.model.startsWith('gemini-nano-banana-2.1') ? NANO21_RATIOS : COMMON_IMAGE_RATIOS;
    return { modelKey: option.id, label: option.label, description: option.description, aspectRatios: [...aspectRatios],
      resolutions: IMAGE_RESOLUTIONS, qualities: vip ? [...VIP_QUALITIES] : [] };
  });
}

export function videoModelSpecs(): VideoModelSpec[] {
  return VIDEO_MODEL_OPTIONS.map(option => ({ modelKey: option.id, label: option.label, description: option.description,
    aspectRatios: VIDEO_RATIOS, resolutions: VIDEO_RESOLUTIONS }));
}

/** 网关 GET /api/models/list?enabled=true 里登记、已启用、渠道可用的 xiaot-agent-* 对话模型；默认模型总在第一位。 */
export function chatOptionsFromGateway(payload: unknown): ChatModelOption[] {
  const rows = Array.isArray((payload as any)?.data) ? (payload as any).data as any[] : [];
  const listed = rows
    .filter(row => typeof row?.model_name === 'string' && row.model_name.startsWith(CHAT_MODEL_PREFIX)
      && (row.kind === 'chat' || !row.kind) && Number(row.status ?? 1) === 1)
    .map(row => ({ modelKey: row.model_name as string, label: (typeof row.description === 'string' && row.description.trim()) || row.model_name,
      billing: row.model_name === DEFAULT_CHAT_MODEL ? 'fixed' as const : 'usage' as const }));
  const unique = [...new Map(listed.map(item => [item.modelKey, item])).values()];
  const fallback: ChatModelOption = { modelKey: DEFAULT_CHAT_MODEL, label: '小T（DeepSeek V4.1 Flash）', billing: 'fixed' };
  const head = unique.find(item => item.modelKey === DEFAULT_CHAT_MODEL) ?? fallback;
  return [head, ...unique.filter(item => item.modelKey !== DEFAULT_CHAT_MODEL)];
}

const pick = (value: unknown, allowed: readonly string[], fallback: string) =>
  typeof value === 'string' && allowed.includes(value) ? value : fallback;

export function parseModelPrefs(raw: unknown, chatOptions: readonly ChatModelOption[]): MobileModelPrefs {
  const input = raw && typeof raw === 'object' ? raw as Record<string, any> : {};
  const images = imageModelSpecs();
  const imageRaw = input.image && typeof input.image === 'object' ? input.image : {};
  const imageSpec = images.find(spec => spec.modelKey === imageRaw.model) ?? images.find(spec => spec.modelKey === DEFAULT_IMAGE_MODEL)!;
  const quality = imageSpec.qualities.length ? pick(imageRaw.quality, imageSpec.qualities, 'high') : undefined;
  const videoRaw = input.video && typeof input.video === 'object' ? input.video : {};
  const videoModel = pick(videoRaw.model, [AUTO, ...VIDEO_MODEL_OPTIONS.map(option => option.id)], AUTO);
  return {
    chatModel: pick(input.chatModel, chatOptions.map(option => option.modelKey), DEFAULT_CHAT_MODEL),
    image: { model: imageSpec.modelKey, aspectRatio: pick(imageRaw.aspectRatio, [AUTO, ...imageSpec.aspectRatios], AUTO),
      resolution: pick(imageRaw.resolution, imageSpec.resolutions, DEFAULT_IMAGE_RESOLUTION), ...(quality ? { quality } : {}) },
    video: { model: videoModel, aspectRatio: pick(videoRaw.aspectRatio, [AUTO, ...VIDEO_RATIOS], AUTO),
      resolution: pick(videoRaw.resolution, VIDEO_RESOLUTIONS, DEFAULT_VIDEO_RESOLUTION) },
  };
}

/** 告诉小T用户已选的规格：用户本条消息没另提要求时，工具里不填画幅，由宿主套用这里的设置。 */
export function modelPrefsNote(prefs: MobileModelPrefs): string {
  const image = imageModelSpecs().find(spec => spec.modelKey === prefs.image.model);
  const video = VIDEO_MODEL_OPTIONS.find(option => option.id === prefs.video.model);
  return ['【用户的生成设置】',
    `- 图片：${image?.label ?? prefs.image.model}，画幅${prefs.image.aspectRatio === AUTO ? '由你按内容定' : ` ${prefs.image.aspectRatio}`}，分辨率 ${prefs.image.resolution}`,
    `- 视频：${video?.label ?? '按规划自动选模型'}，画幅${prefs.video.aspectRatio === AUTO ? '自动（成片 9:16，复刻跟随原片）' : ` ${prefs.video.aspectRatio}`}，分辨率 ${prefs.video.resolution}`,
    '用户本条消息没有另提画幅时，工具参数里不要填 aspectRatio，宿主会套用上面的设置。'].join('\n');
}
