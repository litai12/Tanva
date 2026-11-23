import { Prisma } from '@prisma/client';
import { TENANT_GLOBAL_MODELS } from '../tenancy/tenant.constants';

/**
 * 租户扩展对所有非白名单 model 注入 tenantId；model 缺列时 Prisma 抛 Unknown argument → HTTP 500。
 * 2026-11 合并多租户分支后 17 张 main 新增表因此全部 500（移动端对话、画布评论等）。
 * 这里守护不变量：每个 model 要么有 tenantId 列，要么显式列入 TENANT_GLOBAL_MODELS。
 */
describe('tenant model coverage', () => {
  const models = Prisma.dmmf.datamodel.models;

  it('每个 model 要么有 tenantId，要么在 TENANT_GLOBAL_MODELS', () => {
    const missing = models
      .filter((m) => !TENANT_GLOBAL_MODELS.has(m.name))
      .filter((m) => !m.fields.some((f) => f.name === 'tenantId' && f.kind === 'scalar'))
      .map((m) => m.name);
    expect(missing).toEqual([]);
  });
});
