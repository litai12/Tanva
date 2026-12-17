-- 租户级开关：隐藏 m 站登录页注册入口（默认对所有非主站分站开启，主站保持关闭）
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "hideMobileRegister" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Tenant" SET "hideMobileRegister" = true WHERE "isPlatform" = false;
