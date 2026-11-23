/** 主站（默认租户）固定 id */
export const PLATFORM_TENANT_ID = 'default';
/** CLS 中存当前租户 id 的 key */
export const CLS_TENANT_KEY = 'tenantId';
/** CLS 中标记「平台态/逃生舱」的 key —— 为 true 时 Prisma 扩展不注入 tenantId */
export const CLS_PLATFORM_MODE_KEY = 'platformMode';
/**
 * 全局白名单 model（Prisma model 名）。这些表不做租户注入。
 *
 * 不变量（由 tenant-model-coverage.spec.ts 守护）：schema 里每个 model 要么有 tenantId 列，
 * 要么在本白名单里；否则扩展注入 tenantId 会让 Prisma 抛 Unknown argument → 500。
 * 新增 model 时必须二选一。
 */
export const TENANT_GLOBAL_MODELS: ReadonlySet<string> = new Set([
  'Tenant', 'TenantDomain', 'SystemSetting', 'NodeConfig', 'PublicTemplate',
  'CreditPricing', 'CreditPackage', 'CreditConsumePolicy', 'postgres_log',
  // 平台 Volc 账号下的一次性素材组；groupId 全局唯一，过期清理任务需跨租户扫描。
  'VolcTaskAssetGroup',
]);
