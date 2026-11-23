-- 补齐租户列：tenancy_foundation（2026-06-08，在分支上写）之后 main 新增的 16 张租户表漏了 tenantId，
-- 合并后 Prisma 租户扩展会向这些表的 data/where 注入 tenantId → PrismaClientValidationError → HTTP 500。
-- VolcTaskAssetGroup 是平台 Volc 账号下的基础设施记录（全局过期清理），改入 TENANT_GLOBAL_MODELS，不加列。
-- 纯增量 + 幂等：常量默认值不重写全表（PG11+），可重复执行。

-- ===== 1. 加列 + 索引 =====
ALTER TABLE "StoryboardSkill" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "StoryboardSkill_tenantId_idx" ON "StoryboardSkill"("tenantId");
ALTER TABLE "UserPromptLibraryItem" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "UserPromptLibraryItem_tenantId_idx" ON "UserPromptLibraryItem"("tenantId");
ALTER TABLE "UserPromptLibraryFavorite" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "UserPromptLibraryFavorite_tenantId_idx" ON "UserPromptLibraryFavorite"("tenantId");
ALTER TABLE "ProjectEngineeringState" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "ProjectEngineeringState_tenantId_idx" ON "ProjectEngineeringState"("tenantId");
ALTER TABLE "CanvasCommentThread" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "CanvasCommentThread_tenantId_idx" ON "CanvasCommentThread"("tenantId");
ALTER TABLE "CanvasComment" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "CanvasComment_tenantId_idx" ON "CanvasComment"("tenantId");
ALTER TABLE "ApiUsageDailyStat" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "ApiUsageDailyStat_tenantId_idx" ON "ApiUsageDailyStat"("tenantId");
ALTER TABLE "GenerationImageAsset" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "GenerationImageAsset_tenantId_idx" ON "GenerationImageAsset"("tenantId");
ALTER TABLE "GenerationImageReuse" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "GenerationImageReuse_tenantId_idx" ON "GenerationImageReuse"("tenantId");
ALTER TABLE "AnnouncementView" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "AnnouncementView_tenantId_idx" ON "AnnouncementView"("tenantId");
ALTER TABLE "MaterialAsset" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "MaterialAsset_tenantId_idx" ON "MaterialAsset"("tenantId");
ALTER TABLE "MaterialFolder" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "MaterialFolder_tenantId_idx" ON "MaterialFolder"("tenantId");
ALTER TABLE "EnterpriseKnowledgeDocument" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "EnterpriseKnowledgeDocument_tenantId_idx" ON "EnterpriseKnowledgeDocument"("tenantId");
ALTER TABLE "EnterpriseKnowledgeRevision" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "EnterpriseKnowledgeRevision_tenantId_idx" ON "EnterpriseKnowledgeRevision"("tenantId");
ALTER TABLE "MobileConversation" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "MobileConversation_tenantId_idx" ON "MobileConversation"("tenantId");
ALTER TABLE "MobileMessage" ADD COLUMN IF NOT EXISTS "tenantId" TEXT NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS "MobileMessage_tenantId_idx" ON "MobileMessage"("tenantId");

-- ===== 2. 回填：存量行按归属实体的 tenantId 修正（只动非 default 归属，主站行为 no-op） =====
-- 按用户归属

UPDATE "StoryboardSkill" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "UserPromptLibraryItem" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "UserPromptLibraryFavorite" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "ApiUsageDailyStat" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "GenerationImageAsset" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "GenerationImageReuse" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "AnnouncementView" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "MaterialAsset" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."ownerId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "EnterpriseKnowledgeDocument" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."ownerId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "MobileConversation" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "MobileMessage" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."userId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
-- 文件夹：个人看 owner，团队看 team
UPDATE "MaterialFolder" t SET "tenantId" = u."tenantId" FROM "User" u WHERE u."id" = t."ownerId" AND u."tenantId" <> 'default' AND t."tenantId" <> u."tenantId";
UPDATE "MaterialFolder" t SET "tenantId" = tm."tenantId" FROM "Team" tm WHERE t."ownerId" IS NULL AND tm."id" = t."teamId" AND tm."tenantId" <> 'default' AND t."tenantId" <> tm."tenantId";
-- 按项目归属
UPDATE "ProjectEngineeringState" t SET "tenantId" = p."tenantId" FROM "Project" p WHERE p."id" = t."projectId" AND p."tenantId" <> 'default' AND t."tenantId" <> p."tenantId";
UPDATE "CanvasCommentThread" t SET "tenantId" = p."tenantId" FROM "Project" p WHERE p."id" = t."projectId" AND p."tenantId" <> 'default' AND t."tenantId" <> p."tenantId";
-- 按父记录归属（须在父表回填之后）
UPDATE "CanvasComment" t SET "tenantId" = th."tenantId" FROM "CanvasCommentThread" th WHERE th."id" = t."threadId" AND th."tenantId" <> 'default' AND t."tenantId" <> th."tenantId";
UPDATE "EnterpriseKnowledgeRevision" t SET "tenantId" = d."tenantId" FROM "EnterpriseKnowledgeDocument" d WHERE d."id" = t."documentId" AND d."tenantId" <> 'default' AND t."tenantId" <> d."tenantId";
