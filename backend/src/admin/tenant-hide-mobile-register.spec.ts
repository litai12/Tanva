import assert from 'node:assert/strict';
import { SettingsPublicController } from './settings-public.controller';
import { TenantAdminService } from './tenant-admin.service';

async function main() {
  const tenants = new Map<string, any>([
    [
      'default',
      {
        id: 'default',
        slug: 'platform',
        name: '主站',
        status: 'active',
        isPlatform: true,
        homepage: 'default',
        hideLogo: false,
        hideMobileRecharge: false,
        hideMobileRegister: false,
        disableDailyCreditDecay: false,
        hideCheckIn: false,
        allUsersWhitelist: false,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        domains: [],
      },
    ],
    [
      'tenant_a',
      {
        id: 'tenant_a',
        slug: 'a',
        name: 'A分站',
        status: 'active',
        isPlatform: false,
        homepage: 'default',
        hideLogo: true,
        hideMobileRecharge: false,
        hideMobileRegister: true,
        disableDailyCreditDecay: false,
        hideCheckIn: false,
        allUsersWhitelist: true,
        createdAt: new Date('2026-06-01T00:00:00Z'),
        domains: [],
      },
    ],
  ]);

  let currentTenantId = 'tenant_a';

  const prisma: any = {
    tenant: {
      findUnique: async ({ where, select }: any) => {
        const found = tenants.get(where.id) ?? Array.from(tenants.values()).find((t) => t.slug === where.slug) ?? null;
        if (!found) return null;
        if (!select) return found;
        const picked: Record<string, any> = {};
        for (const k of Object.keys(select)) {
          if (select[k]) picked[k] = found[k];
        }
        return picked;
      },
      findMany: async () => Array.from(tenants.values()),
      create: async ({ data }: any) => {
        const created = {
          id: `tenant_${data.slug}`,
          homepage: 'default',
          hideLogo: false,
          hideMobileRecharge: false,
          hideMobileRegister: false,
          disableDailyCreditDecay: false,
          hideCheckIn: false,
          allUsersWhitelist: false,
          createdAt: new Date(),
          domains: [],
          ...data,
        };
        tenants.set(created.id, created);
        return created;
      },
      update: async ({ where, data }: any) => {
        const cur = tenants.get(where.id);
        Object.assign(cur, data);
        return cur;
      },
    },
    user: {
      groupBy: async () => [],
      findMany: async () => [],
    },
    membershipPlan: {
      findMany: async () => [],
      createMany: async () => ({ count: 0 }),
    },
  };

  const tenantAdmin = new TenantAdminService(
    prisma,
    { invalidate: () => undefined } as any,
    { invalidate: () => undefined } as any,
    { runAsPlatform: async (fn: any) => fn(), runAsTenant: async (_id: string, fn: any) => fn() } as any,
  );

  // 1. 新建分站默认开启 hideMobileRegister
  const created = await tenantAdmin.createTenant({ name: 'B分站', slug: 'b' });
  assert.equal(created.hideMobileRegister, true, 'newly created subsite defaults to hideMobileRegister=true');

  // 2. listTenants 正确返回主站(false)与分站(true)
  const listed = await tenantAdmin.listTenants();
  assert.equal(listed.find((t: any) => t.id === 'default')?.hideMobileRegister, false);
  assert.equal(listed.find((t: any) => t.id === 'tenant_a')?.hideMobileRegister, true);

  // 3. SettingsPublicController.getSiteInfo 按当前租户返回 hideMobileRegister
  const settingsPublic = new SettingsPublicController(
    {} as any,
    prisma,
    { getTenantId: () => currentTenantId } as any,
  );
  currentTenantId = 'tenant_a';
  assert.equal((await settingsPublic.getSiteInfo()).hideMobileRegister, true);
  currentTenantId = 'default';
  assert.equal((await settingsPublic.getSiteInfo()).hideMobileRegister, false);

  // 4. updateTenant 支持分站与主站切换 hideMobileRegister
  const disabledOnA = await tenantAdmin.updateTenant('tenant_a', { hideMobileRegister: false });
  assert.equal(disabledOnA.hideMobileRegister, false);
  currentTenantId = 'tenant_a';
  assert.equal((await settingsPublic.getSiteInfo()).hideMobileRegister, false);

  const enabledOnDefault = await tenantAdmin.updateTenant('default', { hideMobileRegister: true });
  assert.equal(enabledOnDefault.hideMobileRegister, true);
  currentTenantId = 'default';
  assert.equal((await settingsPublic.getSiteInfo()).hideMobileRegister, true);

  console.log('Tenant hideMobileRegister: default-on subsite creation, listTenants, site-info, and updateTenant toggle passed');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
