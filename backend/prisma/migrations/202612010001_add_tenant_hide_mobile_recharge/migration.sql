-- 租户级开关：隐藏 m 站充值入口（会员与充值、余额不足时的「去充值」按钮；电脑端不受影响）
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "hideMobileRecharge" BOOLEAN NOT NULL DEFAULT false;
