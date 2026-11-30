/**
 * Seedream 图片模型的唯一出口（执行、计费、默认模型都从这里取）。
 *
 * 火山方舟第十批模型下线：2026-11-24 14:00（UTC+8）起
 * doubao-seedream-4-0-250828 / 4-5-251128 / 5-0-260128 / 5-0-lite-260128 停服，
 * 且不自动迁移，继续调用会返回 400 InvalidEndpoint.ClosedEndpoint。
 * 官方后继为 doubao-seedream-5-0-pro-260628。
 *
 * 旧项目节点与旧客户端仍会携带 modelVersion=4.0/4.5/5.0 或旧 model id，
 * 这里不再按版本分流，统一归一到当前在役模型；执行与计费共用同一常量，
 * 避免"执行走 A、计费按 B"的错配。下次方舟再下线型号时只需改这一处。
 */
export const SEEDREAM_IMAGE_MODEL = 'doubao-seedream-5-0-pro-260628';
export const SEEDREAM_MODEL_VERSION = '5.0-pro';
