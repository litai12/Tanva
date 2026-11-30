/**
 * Seedream 图片模型的唯一出口（与 backend/src/ai/seedream-model.ts 保持一致）。
 *
 * 火山方舟 2026-11-24 14:00（UTC+8）下线了 doubao-seedream-4-0-250828 / 4-5-251128 /
 * 5-0-260128 / 5-0-lite-260128，且不自动迁移，继续调用返回 InvalidEndpoint.ClosedEndpoint。
 * 官方后继为 5.0 Pro。旧项目里保存的 modelVersion（4.0/4.5/5.0）一律归一到 5.0 Pro。
 */
export const SEEDREAM_MODEL_VERSION = "5.0-pro" as const;
export const SEEDREAM_IMAGE_MODEL = "doubao-seedream-5-0-pro-260628";
/** 5.0 Pro 只支持 1K / 2K */
export const SEEDREAM_RESOLUTIONS = ["1K", "2K"] as const;
export type SeedreamResolution = (typeof SEEDREAM_RESOLUTIONS)[number];
