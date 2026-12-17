## 2026-12-17 修复提示词库同源 URL 报错与跨节点旧缓存覆盖，移除「官方案例」并发布 101

- 2026-12-17：根治提示词库新建提示词后在新建节点看不到、刷新后列表为空（页面报错 `Failed to construct 'URL': Invalid URL`），并移除「官方案例」Tab 与后端上游代理，保留并修复「我的提示词」。**根因**：① 101 生产环境 `VITE_API_BASE_URL=/` 使 `promptLibraryApi.ts` 中 `apiBase` 归一为空串，`addQuery()` 调用 `new URL(`${apiBase}${path}`)` 缺少 origin 抛出 `Invalid URL`，导致 `listMine()` / 刷新 / 新建节点加载失败，而 `createMine()` 未走 `addQuery()` 实际已落库（`UserPromptLibraryItem`）；② `PromptLibraryPopover.tsx` 中模块级 `legacyMigrationPromise` 在首次空列表打开时永久缓存 `{ items: [] }`，导致同会话新建第二个提示词节点或重开面板时把服务端已有提示词覆盖为空。**修复**：① 抽出零依赖 `promptLibraryUrl.ts`（`buildPromptLibraryUrl` 使用 `URLSearchParams` + 字符串拼接，兼容 `/` 与空 base）并由 `promptLibraryApi.ts` 复用；② 抽出 `promptLibraryMigration.ts`，无旧 localStorage 数据时直接透传本次 `existing` 不缓存，仅对进行中的迁移去重并在 `finally` 清理且与最新 `existing` 按 ID 合并；③ `PromptLibraryPopover.tsx` 增加 `mutationVersionRef` 并发保护，移除 `官方案例` Tab 及 `PromptLibraryPopover.css` 冗余样式；④ 后端 `prompt-library` 模块移除 `/official` 代理与 `official` 来源枚举，保留 `mine` / `favorites` 账号级 CRUD。**验证与 101 隔离发布（UTC 06:13）**：前端 `promptLibraryApi.test.ts`（4/4）、`eslint`、后端 `prompt-library.spec.ts` 及前后端 `tsc --noEmit` 均通过；提交 `4156725a`（含代码、单测与模块文档）已推送 `main`，基于 `/opt/tanva-builds/hide-mobile-register-20261217` 创建隔离构建 `/opt/tanva-builds/prompt-library-mine-fix-20261217`（仅合入 10 个提示词库文件），单测与生产构建全部通过；核对后端待替换文件哈希一致后备份至 `/opt/tanva-backups/prompt-library-mine-fix-20261217/`，原子替换 `dist/prompt-library` 3 个模块（6 个 `.js`/`.d.ts`）并 `pm2 reload tanvas-api` + `pm2 save`，增量同步前端静态资源并原子切换 `sw.js`/`version.json`/`index.html`（入口包 `assets/index-DQQ8wSxI.js`、`assets/index-CwFY4Vhd.css`），发布清单 `/opt/tanva-releases/prompt-library-mine-fix-20261217/`。**线上验收**：`tanvas.cn/api/health` 与 `a.tanvas.cn/api/health` 均 200；`/api/prompt-library/official` 返回 404，`/api/prompt-library/mine` 与 `/favorites` 返回 401（已鉴权注册）；`version.json` `commitSha=4156725a8aa8`；线上入口包 `index-DQQ8wSxI.js`（SHA-256 `58105fec3d4925c644a575f86410d4b069ffb393b93f3764d3bc3de4821c7e18`）与 `index-CwFY4Vhd.css`（`2c1a0ec0127bf01c8af12d0e372b7aa5126ec6be27a076404dc160619ff56747`）校验通过且已含 `/api/prompt-library/mine` 与「我的提示词」、不含「官方案例」；数据库 `UserPromptLibraryItem` 21 条历史与用户新建数据完好；PM2 `tanvas-api` `online`。回退：从 `/opt/tanva-backups/prompt-library-mine-fix-20261217/` 还原 `backend/dist/prompt-library/` 并 `pm2 reload tanvas-api`，从 `frontend-entry-backup.tar.gz` 恢复前端入口文件。

## 2026-12-16 多站点管理：按站点隐藏 m 站登录页注册入口（非主站分站默认开启）

- 2026-12-16：`Tenant` 新增 `hideMobileRegister`（默认 `false`，迁移 `202612160001_add_tenant_hide_mobile_register`，幂等 `ADD COLUMN IF NOT EXISTS` 并为现有非主站分站 `isPlatform = false` 置 `true`）。`TenantAdminService.createTenant` 新建分站默认写入 `hideMobileRegister: true`；主站超管可在「租户管理」每个站点卡片勾选「隐藏 m 站注册入口（登录页底部注册链接，分站默认开启）」（`PATCH /api/admin/tenants/:id`）；`GET /api/settings/site-info` 按 Host 下发该开关；前端 `useHideMobileRegister()`（与 `useHideBrandLogo` 共用同一次 site-info 请求，sessionStorage 缓存，首屏无缓存时先隐藏防闪现，接口失败回落不隐藏）控制 `/m` 登录页（`MobileLogin.tsx`）底部「还没有账号？注册 Tanvas」链接。电脑端登录页 `/auth/login` 与 `/auth/register` 路由本身不受影响。`89697590` 已部署 101（UTC `2026-12-17T02:45:19Z`）：基于 `/opt/tanva-builds/nano3-8k-stream-upload-20261215` 创建隔离构建 `/opt/tanva-builds/hide-mobile-register-20261217`（仅合入本次 `hideMobileRegister` 改动，`tenant-hide-mobile-register.spec.ts` 与前后端生产构建均通过），单事务执行迁移并 `migrate resolve --applied` + `prisma generate`，原子替换 `dist/admin` 3 个模块（`dto/tenant-admin.dto`、`tenant-admin.service`、`settings-public.controller`，6 个 `.js`/`.d.ts` 文件）后 `pm2 reload tanvas-api` + `pm2 save`，增量同步前端静态资源并原子切换 `sw.js`/`version.json`/`index.html`（入口包 `assets/index-bvyyAhJ-.js`、`assets/MobileApp-lwbbOKlW.js`、`assets/index-CYtncM14.css`）。备份 `/opt/tanva-backups/hide-mobile-register-20261217/`（`tenant-before.csv`、`schema.prisma`、`prisma-client-root/`、`backend/dist/admin/`、`frontend-entry-backup.tar.gz`），发布清单 `/opt/tanva-releases/hide-mobile-register-20261217/`（`deployment.json`、`frontend-manifest.sha256`）。**线上验收**：`tanvas.cn/api/health` 与 `a.tanvas.cn/api/health` 均 200；`Tenant` 表确认 `default.hideMobileRegister=f`、`tenant_a.hideMobileRegister=t`；`https://tanvas.cn/api/settings/site-info` 返回 `"hideMobileRegister":false`，`https://a.tanvas.cn/api/settings/site-info` 返回 `"hideMobileRegister":true`；`version.json` `commitSha=89697590ac62`；线上入口包 `index-bvyyAhJ-.js` 与 `MobileApp-lwbbOKlW.js` 校验通过（SHA-256 与清单一致）；PM2 `tanvas-api` `online`，reload 后无新增报错。回退：拷回备份 `backend/dist/admin/`、`schema.prisma`、`prisma-client-root/client` 至 `node_modules/.prisma/client` 并 `pm2 reload tanvas-api`，从 `frontend-entry-backup.tar.gz` 恢复前端入口文件；新增列可保留，旧代码不受影响。

## 2026-12-02 m 站可选对话 / 图片 / 视频模型及规格

- 2026-12-02：`/m` 输入框上方新增「生成设置」（对话 / 图片 / 视频三栏），设置存在本机，每轮随消息发送，服务端按当前目录逐项校验、不认识的值回落默认。① 对话：列网关 `/api/models/list` 里登记的 `xiaot-agent-*`（渠道 43 → TapCanvas 小T门面），现有 小T（DeepSeek V4.1 Flash，默认，仍每轮固定 2 积分）、GPT-5.6 Terra、豆包 Seed 2.1 Lite、DeepSeek V4 Pro；非默认模型一律走签名消费订单按实际用量 ×1.5 结算（`TANVA_CONSUMPTION_SCOPE=desktop` 下也是），续跑沿用所选模型。豆包 Seed 2.1 Pro 实测一句「你好」199 秒、¥0.9，未列入。② 图片：模型（画布同一批 10 个）、该模型支持的画幅、1K/2K/4K、VIP 型号的质量；单图、详情页与定妆图都按它，重试沿用原图的模型与规格。③ 视频：自动 / Seedance 2.0 / 2.0 Fast / 2.5、画幅（自动 = 成片 9:16、复刻跟随原片）、分辨率；编辑原视频仍固定 Seedance 2.5、画幅跟随原片。用户在本条消息里明说的画幅优先于设置。网关：`IsTanvaConsumptionModel` 放行 `xiaot-agent-*`（价由 TapCanvas 回执定，非对话元数据仍拒绝）。`c673a48d` 已部署 101（UTC 2026-12-02 00:17–00:2x）：网关部署分支 `deploy/101-asset-plan-admission` 新增 `7f2aa058`，镜像 `backend-new-api:xiaot-models-20261202`（回退 `asset-plan-admission-20261201`），同步写入渠道 43 映射、abilities、ModelPrice（0.01 预扣）与 4 条 models 元数据（切换前 `pg_dump` 渠道/能力/选项/模型表到 `/opt/tanva-backups/xiaot-models-20261202/`）；后端替换 8 个模块 + 新增 `dist/mobile-chat/mobile-chat.models.js`（替换前核对线上与改动前编译逐字一致），排空图片队列后 `pm2 reload`，health 200、`/api/mobile-chat/models` 已注册；前端增量发布，公网 `commitSha=c673a48df9f7`。备份 `/opt/tanva-backups/mobile-models-20261202/`。新模型经网关真实调用一次走渠道 43、映射正确；未登录真机验收「生成设置」弹层，也未用签名订单真实跑过一轮非默认模型对话。

## 2026-12-01 成片拼接丢第二段画面 + 移动端「改原视频」不再走复刻

- 2026-12-01：`/m` 会话 bdca4586（`vprod_mx4r35tt4d747751dc9a`）两个问题。① 成片只有第一段画面、声音却是完整 12 秒：两段 Seedance 分镜编码参数完全一致（签名相同，走 `-c copy`），但视频时间基不同（1/90000 与 1/12288），concat 直拷把第二段 145 帧的时间戳挤进第一段末尾，视频轨只剩 6 秒。修复：直拷前把各段重封装到同一时间基（不重编码）；每次合成都核对视频轨时长与分段合计（差 0.5 秒以上视为失败），直拷不对改重编码，重编码仍不对则任务失败，不交付缺画面的成片。测试用与线上同序的两种时间基造片，旧代码复现视频轨 0.96 秒、新代码通过。② 用户说「视频内加入一只猫咪，其他不变」被路由到一键复刻（重新规划、整条重拍，原片画面不保留）。移动端新增宿主工具 `tanva_edit_video`：`video-productions` 新 `mode=edit`，不规划，一段 Seedance 2.5 视频编辑（与画布「视频编辑」节点同一请求：1 条参考视频、`ratio=adaptive`、`duration=-1`、输出跟随原片），原视频超过 15 秒（上游参考视频上限）提交前拒绝，附图不用并给出提示；路由说明写明「加/去/换一处、其余不变」走编辑，只有「做同款、换人换产品重拍」走复刻，拿不准按编辑。进度卡标题为「读取原视频」。`3a8ef747` 已部署 101（UTC 2026-12-01 23:27）：替换前核对线上 5 个后端模块与改动前编译逐字一致，排空图片队列后原子替换 `dist/{video-production/{plan-graph,requests,video-production.service},mobile-chat/{mobile-chat.protocol,mobile-chat.service}}.js` 并 `pm2 reload tanvas-api`，health 200；前端隔离构建（`VITE_API_BASE_URL=/`）增量同步后原子切换 `sw.js`/`version.json`/`index.html`，公网 `commitSha=3a8ef747ad8b`。备份 `/opt/tanva-backups/video-edit-concat-20261201/`，发布记录 `/opt/tanva-releases/video-edit-concat-20261201/`。未真实跑一次视频编辑。

## 2026-12-01 TapCanvas 资产规划「结果不确定」的单过期自动退款

- 2026-12-01：一键成片规划卡住，500 积分一直「结果待确认」。根因两层：① 上游 TapCanvas（159）自 11-25 起对 `POST /public/v1/asset-plans` 一律返回 500（`flows.content_sha256` 撞严格 schema，TapCanvas `d973e9d896` 已修复发布）；② 网关把提交的 5xx/网络错误/无法解析的 2xx 记为 `reconciliation_required` 且不绑定 job，自动对账只处理已绑定 job 的单，这类单没有出口，预扣永远冻结，Tanvas 后端轮询期间每次重提交。修复：TapCanvas 新增只读 `GET /public/v1/asset-plan-admissions?idempotencyKey=…[&sourceJobId=…]`（`c68893b459`，已发 159），受理只可能发生在请求到达后 `admissionWindowSeconds`（1800s）内。网关订单新增 `idempotency_key`/`source_job_id`/`last_dispatch_at`（启动自动迁移），后台每 5 秒扫描：最后一次转发超过窗口 + 5 分钟余量后按幂等键查询，已受理则绑定 job、按回执结算；渠道所有 key 都答「未受理」才全额退款（`tapcanvas_not_admitted`）；查询失败或答复不完整只延后 5 分钟。重发先写转发时间再转发，订单已退款时写入失败、直接回 409 `tanva_order_rejected`，退款单不会再被转发。新增 3 个网关用例（过期退款且不再转发、已受理绑定、不完整答复/更长窗口/查询后重发均不退）。已部署 101（UTC 2026-12-01 09:58）：部署分支 `deploy/101-asset-plan-admission`（`8ae31b4f` = 线上 `e926d8fc` + 本改动，不含 main 上未部署的任务日志镜像），镜像 `backend-new-api:asset-plan-admission-20261201`（二进制 sha256 `cedddea6…f7b0c`），排空图片队列后切换，环境与挂载不变，内外网 health 200；回退镜像 `backend-new-api:magi2-dynamic-video-20261127`；切换前 `tanva_consumptions` 备份在 `/opt/tanva-backups/asset-plan-admission-20261201/`，发布记录在 `/opt/tanva-releases/asset-plan-admission-20261201/`。存量唯一一单（id 1407，08:58 提交）补写幂等键，转发时间记为 09:58:25Z，10:33Z 后按新规则处理。

## 2026-12-01 多站点管理：按站点隐藏 m 站充值入口

- 2026-12-01：`Tenant` 新增 `hideMobileRecharge`（默认 `false`，迁移 `202612010001_add_tenant_hide_mobile_recharge`，幂等 `ADD COLUMN IF NOT EXISTS`）。主站超管在「多站点管理」每个站点卡片勾选「隐藏 m 站充值入口」（`PATCH /api/admin/tenants/:id`），`GET /api/settings/site-info` 按 Host 下发该开关；前端 `useHideMobileRecharge()`（与 `useHideBrandLogo` 共用同一次 site-info 请求，sessionStorage 缓存，首屏无缓存时先隐藏防闪现，接口失败回落不隐藏）控制 m 站 3 处入口：抽屉账号菜单「会员与充值」、成片任务余额不足暂停时的「去充值」、对话余额/积分报错下的「去充值」。「积分详情」保留（只读）；电脑端不受影响；`/membership` 路由本身未拦截（手输 URL 仍可进入，电脑端同租户共用该页）。`e61f8794` 已部署 101（2026-12-01 17:56–18:00 UTC+8）：迁移用 `psql -1` 单事务执行并 `migrate resolve --applied` 登记（注：11-20 的 `202611200001_add_tenant_hide_logo` 当时未登记到 `_prisma_migrations`）；替换服务器 `prisma/schema.prisma` 后 `prisma generate`；原子替换 `dist/admin` 下 3 个模块（9 个文件，替换前核对线上文件与新编译仅差本次改动）后 `pm2 reload tanvas-api` + `pm2 save`；前端基于推送提交隔离构建（`VITE_API_BASE_URL=/`），增量同步 27 个文件后原子切换 `sw.js`/`version.json`/`index.html`，manifest 校验通过。线上验收：`/api/health` 200；`tanvas.cn` 与 `a.tanvas.cn` 的 `/api/settings/site-info` 均返回 `hideMobileRecharge:false`；`version.json` `commitSha=e61f879407be`；线上入口包 `index-DtB12dOv.js` 含新开关缓存键；reload 后错误日志无新增。发布目录 `/opt/tanva-releases/hide-mobile-recharge-20261201/`（`deployment.json`、`frontend-manifest.sha256`），备份 `/opt/tanva-backups/hide-mobile-recharge-20261201/`（`backend/dist/admin`、`schema.prisma`、`prisma-client-root/`、`frontend-dist.tar.gz`、`tenant-before.csv`）。回退：拷回 dist 与 schema、`prisma-client-root/client` 覆盖回 `node_modules/.prisma/client` 后 reload；前端从 `frontend-dist.tar.gz` 恢复三个入口文件；新增列可保留，旧代码不受影响。

## 2026-11-28 动态视频模型自动进入「+ 添加节点」面板

- 2026-11-28：根治 `new-api` 已启用视频模型（如 `magi-2`）只在 Seedance 节点下拉可见、在「+ 添加节点」面板不可见且搜不到的问题。前端 `FlowOverlay` 拉取 `/api/ai/video-providers/models?container=seedance`，通过 `synthesizeDynamicVideoPaletteEntries` 为每个已启用且未在现有节点配置中重复的动态模型合成独立视频节点卡片（`dynamic-video:<key>`，复用 `doubaoVideo` 容器并注入 `defaultData`：`seedanceModel`、`managedModelKey`、`dynamicVideoProvider: "new-api"`、`dynamicNodeTitle`、`dynamicStandalone: true` 及规格默认参数），扩展 `matchesNodePaletteSearch` 支持按 key / 名称 / 紧凑名 / 描述 / 标签 / 能力检索（搜 `magi` 命中 `Magi 2`，搜 `seedance` 仍显示 `Seedance`，与 101 既有节点 0 重复）；`GenericVideoNode` 支持独立动态节点标题、积分预览展示与右侧输出桩对齐，`FlowOverlay` 节点创建、项目保存与重载归一化均完整保留动态字段且不落任何 base64/blob。本地单测（`dynamicVideoModelCatalog.test.ts` 7/7 通过）、变更行 ESLint（0 新增错误）与生产构建通过。纯前端提交 `e7d3e608`（`e7d3e608a5b5a5c6fc40f4e83748f0ec0d4eaa8f`）已部署 101（UTC 2026-11-28 05:17）：基于推送提交隔离构建（`VITE_API_BASE_URL=/`、`GITHUB_SHA=e7d3e608a5b5a5c6fc40f4e83748f0ec0d4eaa8f`），备份 `/www/wwwroot/tanvas.cn/frontend/dist` 至 `/opt/tanva-backups/dynamic-video-palette-20261127/frontend-dist.tar.gz`，增量发布 62 个产物文件（保留旧 hash 资源）并最后原子切换 `sw.js`/`version.json`/`index.html`，SHA-256 清单与发布记录归档于 `/opt/tanva-releases/dynamic-video-palette-20261127/`（`frontend-manifest.sha256`、`deployment.json`）。线上验收：`https://tanvas.cn/` 200、`/api/health` 200、`https://tanvas.cn/version.json` `commitSha=e7d3e608a5b5`，线上入口包 `/assets/index-DokkBxE0.js` 校验包含 `dynamic-video:`、`dynamicStandalone`、`dynamicNodeTitle`、`dynamicVideoProvider`。回退：从 `/opt/tanva-backups/dynamic-video-palette-20261127/frontend-dist.tar.gz` 解压并原子恢复 `sw.js`、`version.json`、`index.html` 至 `/www/wwwroot/tanvas.cn/frontend/dist/`。

## 2026-11-27 接入 Magi 2（ToAPIs）与 new-api 动态视频模型目录

- 2026-11-27：复用 Seedance 视频节点容器接入 ToAPIs `magi-2`，并建立以 `new-api` 为单一数据源（模型启用状态、能力规格、价格）的动态视频模型链路：① **new-api**：`GET /api/models/list?enabled=true` 过滤 `models.status=1` 且绑定已启用非空密钥渠道（`abilities.enabled=TRUE` + `channels.status=1`）的模型并按小写规范名跨渠道去重；`GET /api/pricing` 支持 `duration` 的 `min..max..step` 展开与按秒线性 `param_pricing`（含 `unit_prices`）动态推导；ToAPIs 适配器支持 `toapis.com/.cn/.xyz` 与 `magi-2` 严格扁平白名单协议（`text_to_video` / `first_frame_image_to_video` / `reference_to_video`、`4–30s`、`1080p`、6 种比例、`generate_audio`、显式 `seed: 0` 保留），零售价按 ToAPIs 成本 `¥0.56/s × 1.5 = ¥0.84/s`（`84 积分/秒`，5s=420 / 10s=840 / 30s=2520，音频与参考素材不额外加价），并通过 `X-NewApi-Consumed-Credits`（含通用任务回退头）支撑单轨计费；提供幂等 PostgreSQL 补丁 `new-api/patches/2026-11-27/001-add-magi-2-toapis.sql`（保留渠道启停状态）。② **Backend**：新增 `GET /api/ai/video-providers/models?container=seedance`（30s TTL 缓存 + `?refresh=true`），并行聚合 `new-api` `/api/models/list?enabled=true` 与 `/api/pricing`，内置跨渠道/大小写/路由后缀去重与既有节点模型隔离（兼容 101 线上节点：`volc-enhance*`、`MiniMax-Hailuo-*`、`gemini_omni_flash`、`grok-video-*`、`Seedance 2.0*`、`*-apimart` 等不泄漏）；`VideoProviderRequestDto` 与 `VideoProviderService` 新增 `provider: 'new-api'` 通用透传与 `serviceType: 'new-api-video'` 单轨网关计费（`withCreditsFromGateway` + `POST /api/credits/preview` 实时目录报价 + `GET /api/ai/video-task/:provider/:taskId` 全量 `newapi:`/`newapivod:` 任务统一补偿与结算），`node-config.service.ts`、`admin.service.ts`、`oss.service.ts` 同步适配。③ **Frontend**：`GenericVideoNode` 与 `FlowOverlay` 在 Seedance 容器中动态加载并去重追加 `new-api` 已启用视频模型，按 `params_def` 动态渲染模式/时长滑块/分辨率/比例/音频开关/输入桩/校验与积分预览，以 `provider: 'new-api'` 提交（保持 Seedance 1.5/2.0/2.5/Seed 2.0 向下兼容）。`go test`/`go build`、前后端单测与生产构建及 101 线上只读对账均已通过。已部署 101（UTC 2026-11-27 11:58–11:59）：先补提交线上既有热修 `ca141c0bd`（team-watermark）与 `e42f3e9d0`（seedance25-frame-ratio），再以 `fa75fb2cb` 推送 `main`；暂停图片队列并排空至 active=0、未结网关请求=0 后依次执行：① 网关 SQL 补丁 `2026-11-27/001-add-magi-2-toapis.sql`（先 ROLLBACK 预演再提交，登记 `schema_migrations`，写入 `models`/`abilities` 及 `ModelPrice["magi-2"]=0.84`，保持渠道 31 `status=2` 禁用不变）；② 替换 `tanva-new-api` 为基于线上 `ffd23fc6` 叠加本次网关改动构建的镜像 `backend-new-api:magi2-dynamic-video-20261127`（版本 `v0.0.0-e926d8fc`，二进制 SHA-256 `44f81d9c…3d98`，环境与挂载一致，健康且重启 0 次）；③ 后端原子替换 10 个模块（20 个 dist 文件）并 `pm2 reload tanvas-api` + `pm2 save`；④ 前端隔离构建后增量发布 62 文件并最后原子切换 `sw.js`/`version.json`/`index.html`（保留旧 hash 资源），随后恢复图片队列。发布目录 `/opt/tanva-releases/magi2-dynamic-video-20261127/`，备份 `/opt/tanva-backups/magi2-dynamic-video-20261127/`（`new-api-config-before.dump`、`backend/dist/`、`frontend-dist.tar.gz`；回退镜像 `backend-new-api:gpt-image-26-20261108`）。线上验收：`/api/models/list?enabled=true` 返回 75 个已启用模型且小写跨渠道去重 0 重复（`kling-*` 唯一）；后端 `fetchDynamicVideoCatalog` 实测 `container=seedance` 0 泄漏/0 重复、`container=all` 25 模型 0 重复，`/api/public/ai/node-configs` 的 `seedance20Video.metadata.catalogEndpoint` 已生效；公网 `https://tanvas.cn/`、`/api/health`、`https://t-api.tanvas.cn/api/status` 均 200，`version.json` `commitSha=fa75fb2cb328`。ToAPIs 渠道 31（`https://toapis.cn`）自 2026-11-08 起处于管理员禁用态（`status=2`），待在 `new-api` 管理台启用渠道 31（或启用任一 ToAPIs 渠道）后，`magi-2` 将自动在 `/api/models/list?enabled=true`、`/api/pricing` 及 Seedance 节点下拉生效。回退：网关切回 `rollback.yml`（`backend-new-api:gpt-image-26-20261108`）、后端拷回 `backend/dist/` 并删 `dynamic-video-catalog.{js,d.ts}` 后 `pm2 reload tanvas-api`、前端从 `frontend-dist.tar.gz` 恢复入口三文件。

## 2026-11-23 补齐 16 张表的 tenantId（移动端对话等 500）

- 2026-11-23：`/m` 点发送报 `Internal server error`；进入 `/m` 时会话列表也 500（前端 `.catch(() => {})` 吞掉了）。根因：`007c6e21` 合并多租户后，Prisma 租户扩展对所有不在 `TENANT_GLOBAL_MODELS` 的 model 注入 `tenantId`；多租户基础迁移（06-08 写于分支）之后 main 新增的 17 个 model 没有该列，Prisma 抛 `Unknown argument tenantId` → 500。101 自 11-20 发布起错误日志累计 1416 次（画布评论 970、Volc 素材组清理 280、移动端对话 160、提示词收藏 6）。修复：① 16 张用户/项目归属表补 `tenantId String @default("default")` 和索引（迁移 `202611230001_backfill_missing_tenant_id`：幂等加列，并按 User/Project/Team/父记录回填非主站租户的存量行）；② `VolcTaskAssetGroup` 是平台 Volc 账号资源，过期清理要跨租户扫描，所以加入全局白名单；③ 日聚合 `ApiUsageDailyStat` 写入 `tenantId`；④ 移动端启动时把 streaming 消息标记中断改成平台态执行（否则只会处理主站租户）；⑤ 画布评论嵌套创建显式带 `tenantId`；⑥ 新增 `src/prisma/tenant-model-coverage.spec.ts`，校验每个 model 要么有 `tenantId`，要么在白名单里，以后新加表漏配会被测试拦住。已部署 101（2026-11-23 17:15 UTC+8）：库迁移单事务执行并用 `migrate resolve --applied` 登记；在服务器上 `prisma generate`（应用实际加载的是 `node_modules/.prisma/client`）；单文件替换 4 个 dist 后 `pm2 reload tanvas-api`。线上冒烟：`default`/`tenant_a` 两个租户对 17 张表的查询全部通过，隔离正确；reload 后新进程没有再出现该错误。发布物在 `/opt/tanva-releases/tenant-coverage-20261123/`（含 `source.patch`），备份在 `/opt/tanva-backups/tenant-coverage-20261123/`（4 个 dist、schema、Prisma client、16 张表 `tables-before.dump`）。回退：拷回 dist、schema 和 `prisma-client-root/`，然后 reload；新增的列可以保留，不影响旧代码。

## 2026-11-16 注册邀请码标注为选填

- 2026-11-16：注册页、登录页微信绑定、登录弹窗的邀请码输入框占位文案由「邀请码（必填）/ Invite code (required)」改为「邀请码（选填）/ Invite code (optional)」，并删除已无引用的 `auth.register.inviteRequired` 文案。根因：`459711443` 已把前后端逻辑改为可选（后端 `RegisterDto.inviteCode` 非必填，填写时仍校验并绑定邀请关系），但漏改了占位文案。`b3d7b7fd` 已部署 101（纯前端，隔离构建到 `/opt/tanva-releases/invite-optional-20261116-b3d7b7fd/dist`，旧 dist 备份 `/opt/tanva-backups/invite-optional-20261116-b3d7b7fd/frontend-dist/`，rsync 增量发布后原子替换 `sw.js`、`version.json`、`index.html`；manifest 校验通过，公网 commitSha `b3d7b7fd0bc7`，线上主包含「邀请码（选填）」）。回退：把备份中的三个入口文件拷回 `frontend/dist/`。

## 2026-11-15 手机访问自动跳转 /m

- 2026-11-15：手机（iPhone / Android 手机 / 鸿蒙手机，含微信内置浏览器；不含 iPad、安卓平板）打开 `tanvas.cn/`、`/app`、`/workspace` 时前端路由守卫 `MobileRedirectGuard` 重定向到 `/m`（replace，不留历史）。`/m` 与桌面端同源、同一个 SPA，登录态（authStore / token / cookie）天然共享，无需额外同步；手机上登录后跳 `/app` 也会再落到 `/m`。`/my-credits`、`/membership`（/m 复用）、登录注册、法律条款、管理与调试页不跳转。`?desktop=1` 写入 `localStorage` `tanva:prefer-desktop` 强制桌面版，`?desktop=0` 恢复。判定在 `frontend/src/utils/mobileRedirect.ts`（单测 `mobileRedirect.test.ts`）。`32a624c9` 已部署 101（纯前端，隔离构建 + 增量发布，公网 commitSha `32a624c99427`，线上 bsk 模拟 iPhone 验证跳转）；真机未验收。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 一键成片补上导演设计

- 2026-11-13：移动端“1 分钟别墅电影大片”成片平、没有导演规划。线上 `vprod_mwezbew44c94fe9edec2`：对话模型写的故事是按清晨→黄昏→夜晚逐个空间参观的流水账，要求里只有“缓慢运镜”；规划请求不带 `knowledgeTier`（TapCanvas 缺省 low：作者拿不到任何知识卡与 Skill 方法）且 `reasoningEffort` 写死 `none`，作者没有能力也没有素材做导演取舍。TapCanvas Pro 的 pageIndex / Skill 库无需改动（知识已在，只是没加载）；TapCanvas 11-13 撤掉的是章节级“本章导演/影调”，项目级导演人格依赖项目，公开 asset-plans 无项目不可用。修复两层：① 移动端 `tanva_make_video` 新增必填 `direction`（导演设计：类型调性、分幕与秒数、开场钩子与高潮、镜头景别/速度对比、光影色彩变化、音乐节点、落版），作为“导演设计”置于创作要求最前；`story` 描述要求按“钩子→铺陈→转折/高潮→收束”推进，禁止空间罗列式流水账。② 一键成片规划改为 `knowledgeTier=medium`（按演出类型预载发现卡与对口 Skill 方法）+ `reasoningEffort=low`（TapCanvas 自家成片面板缺省），可用 `VIDEO_PRODUCTION_FILM_KNOWLEDGE_TIER` / `VIDEO_PRODUCTION_FILM_REASONING_EFFORT` 覆盖；复刻保持原档位。规划耗时与规划费会上升。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 一键成片时长锁定 + 移动端保存直连 TOS

- 2026-11-13：① “1 分钟别墅大片”出了 1 分 45 秒（`vprod_mwezbew44c94fe9edec2`：8 段 12–15 秒共 105 秒）。根因：成片总时长只以“成片总时长约 N 秒”写进创作要求，规划不受约束、事后也不校验。改为与复刻相同的 N 段 × S 秒锁定：`PlanInput.targetDurationSeconds`（仅 film，4–600），`filmClipPlan` 约 10 秒一段、最多 18 段（60 秒 = 6×10），下发 `step` + `max_duration` 并写入时长行；开启 `TAPCANVAS_PLAN_EXACT_DURATION` 时直接下发 `targetDurationSeconds`。规划仍偏离 max(5 秒, 20%) 时，在生成任何画面前重规划一次（多一次规划费），仍不达标带警告继续。未指定时长的提示词逐字不变。② 移动端保存视频一直“正在准备视频…”：40.8MB 成片整份经 101 `/api/assets/proxy` 读入内存、无进度，微信内两次只传出 3.3MB / 35.6MB。改为自家 TOS 桶直连下载（桶 CORS 已放行 tanvas.cn，不占 101 带宽；第三方地址才回退代理），显示百分比 / MB 进度条，30 秒无数据中止并提示重试；微信内置浏览器无法分享或下载文件，不再预下载，视频引导“在默认浏览器中打开”并可复制视频链接，图片长按保存。`996059a4` 已部署 101：后端单文件替换 2 个 dist（队列空闲时 PM2 reload，内外网 health 200，线上模块实测 60 秒 → 6×10），前端隔离构建后增量发布（commitSha `e93bbce80921`）；真机未验收。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 移动端附件直传 TOS（上传失败根治）

- 2026-11-13：修复移动端附件「一直上传后失败」。线上 nginx 日志：iPhone 微信内的图片上传在选图后正好 3 分钟 499（客户端中止）。根因两层：① 所有图片/视频都经 101 中转（nginx 缓冲 → Nest 读入内存 → 再传 TOS），上传速度受 101 带宽限制；浏览器直传路径其实一直失败——TOS 签名策略缺 `bucket` 条件，返回 `Extra input fields: bucket`，被静默回退到中转（并非代码注释所说的 CORS，桶 CORS 已放行）。② `ossUploadService.fetchWithTimeout` 没把超时传给 `fetchWithAuth`，其 3 分钟默认超时让 10 分钟上传窗口从未生效。修复：后端 TOS POST 策略加 `bucket`，允许 `Content-Type`/`Cache-Control`（对象头与中转一致），`/api/uploads/presign` 签名上限钳到 200MB；前端新增 `direct` 选项，移动端图片/视频直传 TOS（101 只签名），失败再回退中转；直传/中转超时按文件大小放宽（10–60 分钟）；移动端附件最多 2 个并发、失败提示原因。视频上限保持 200MB。101 上用生产签名代码实测：直传 204、CORS 正确、对象头正确，上传耗时超过策略有效期仍成功。`0665f6dd` 已部署 101：后端单文件替换 `dist/oss/{oss.service,uploads.controller}.js`（队列空闲时 PM2 reload，内外网 health 200），前端隔离构建后增量发布（保留旧 hash 资源，最后切换入口）；真机上传未验收。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 我的作品与我的素材

- 我的作品保留“详情页长图”“视频成片”，新增我的素材入口与同风格文件夹图标，收录“详情图分页”“视频素材图片”“视频分镜”和独立“图片”。兼容历史会话与视频任务的过程资源，分页在拼接完成后仍可查看。作品及素材列表卡片移除保存 / 下载按钮。类型检查、修改文件 ESLint、生产构建与浏览器 mock 回归通过，待真实数据及真机验收，未部署。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 视频保存预览

- 视频保存面板增加当前视频预览与原生播放控件，可在保存前确认内容，默认暂停。预览高度随屏幕限制，面板内容可滚动。

## 2026-11-13 成片卡片布局

- 保存成片与预估积分合并为同一行，按钮保持右对齐。制作过程的展开箭头缩小并紧邻标题，保留展开与收起交互。

## 2026-11-13 媒体保存文案

- 保存面板按钮简化为“系统分享”和“保存为文件”，说明简化为相册保存、长按图片与文件位置提示。仅修改文案。

## 2026-11-13 账号菜单与会员页返回

- 移动端账号菜单改为「积分详情」「会员与充值」，会员入口携带当前移动端路径与查询参数。会员页新增常驻 44px 返回按钮，优先返回来源，无来源时使用路由历史或 `/m` 兜底；支付成功跳到积分页时继续传递来源。
- TypeScript、修改文件 ESLint、生产构建和 Chrome mock 验证通过，涵盖首页/对话/作品往返、直接打开与无效来源兜底、接口失败返回及 320/390/768/1194px 返回栏。GitHub 源码交付，未部署生产。

## 2026-11-13 移动端媒体查看交互

- 看图改为深色纯底与完整缩略视图，支持双指缩放、双击切换和拖动。成片保存按钮右对齐。作品页视频点击进入全屏查看与播放，关闭即暂停。类型检查、构建、修改组件 ESLint 和浏览器回归通过，待真机验收，未部署。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 移动端图片定向重试

- 单图与详情页失败分屏新增「重新生成这张图」，原位保存新任务并恢复轮询，保留成功分屏。自然语言支持补齐失败图、按分屏序号或标题重试，更新原卡片。复用原始提示词、参考图与画幅，重复提交串行去重。
- 后端移动端回归与构建、前端类型检查、修改文件 ESLint、生产构建及 Chrome mock 回归通过。GitHub 源码交付，未部署生产。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 移动端媒体保存

- 图片、长图与视频改为页内保存面板，优先调用系统文件分享菜单，提供长按图片及手机文件下载方式。修正强制视频资源代理读取。浏览器回归、类型检查、生产构建及六个移动端组件 ESLint 通过，资源代理工具仍有三处既有 ESLint 错误；尚未真机相册验收，未部署。见 `wiki/mobile-web-20261110.md`。


## 2026-11-13 积分页返回按钮

- 2026-11-13：积分页新增「返回 / Back」按钮，加载与请求失败时可用；四个移动端积分/充值入口携带来源地址，支持返回原对话或作品页。类型检查、生产构建、修改页面 ESLint 与本地 mock 浏览器回归通过，未部署。见 `wiki/mobile-web-20261110.md`。

## 2026-11-13 移动端登录页

- 隐藏移动端横向滚动条，保留横向滑动。
- 登录页复用首页轮播文案，展示可用的创作场景。
- 提高发送按钮不可用状态下的图标对比度。

## 2026-11-12 移动端欢迎区与输入框细节

- “我的作品”页面统一使用菜单按钮打开侧边栏。
- 输入框在单行和多行之间切换时平滑过渡，并遵循减少动态效果设置。
- 首页使用用户提供的纯白 SVG 品牌标、Bold 问候语和 Medium 提示文字；扩充创作场景提示，并将轮播提示整句居中。

# Changelog

- 2026-11-13：优化移动端“我的作品”，手机每行 2 个媒体，768px 起每行 4 个；合并视频、生成图片和详情图，支持图片全屏、长图查看，保留视频播放。TypeScript、生产构建、修改文件 ESLint 与多屏宽模拟数据浏览器验证通过，本地未部署。见 `wiki/mobile-web-20261110.md`。

- 2026-11-13：移动端对话框支持粘贴图片、截图和视频，复用现有附件上传流程与限制，保留文字原生粘贴。TypeScript、生产构建、修改文件 ESLint 与 Chrome 剪贴板及附件流程验证通过（模拟上传和对话，本地未部署）。全量 ESLint 仍存在仓库已有错误。见 `wiki/mobile-web-20261110.md`。

- 2026-11-12：优化移动端首页欢迎区，将品牌标与问候语并排，收紧间距并提高轮播引导文字的可读性。
- 2026-11-12：移动端首页 Logo 略微缩小，欢迎提示轮流显示“讲个故事”“复刻爆款视频”“做一版详情页”。
- 2026-11-12：移动端首页问候语改为无衬线字体。
- 2026-11-12：精简移动端侧边栏，将新建会话大按钮移到顶部，仅保留我的作品与最近对话导航，账号入口和会话管理保留。
- 2026-11-12：调整移动端多行输入布局：文字位于上方，添加与发送按钮独占底部一行；恢复单行时按钮回到文字两侧。
- 2026-11-12：移动端 `/m` 输入框按参考视频调整为黑色页面、炭灰胶囊、白色加号与白底上箭头发送按钮；保留上传、发送、多行输入和底部安全区处理。已通过 TypeScript、生产构建、修改文件 ESLint 和 320/390/430/768px 浏览器布局检查，未部署。见 `wiki/mobile-web-20261110.md`。
- 2026-11-11：Wan2.7 / Wan2.6 / Wan2.6 R2V / 快乐马多图参考节点报价不随时长变化：节点查价发 `vendorKey=dashscope`，生产托管配置只有 `new_api` 线路，匹配不到按秒规则而落到静态兜底 600；实际扣费走 `new_api`，一直是按时长扣的。四个节点查价改为 `new_api`。Midjourney 生图成本 0.6 元/次，由 50 调为 100 积分：生产 `model_provider_mapping_v2` 中 midjourney 线路价与 nodeConfig 价已改（备份 `/opt/tanva-backups/mj-price-20261111/`），代码静态价与后台默认目录同步。前端 `60f2a851` 已部署 101（回退备份 `/opt/tanva-backups/wan-mj-pricing-20261111-60f2a851/`）。11-12 补充：MJ 实扣实际走代码静态价（请求不带 modelKey），后端 `dist/credits/credits.config.js` 单文件替换，排空图片队列后于 UTC 08:45 reload `tanvas-api`，health 正常、队列已恢复；`nodeConfig` 表 `midjourney`(50)/`midjourney v7`(60) 同步改为 100。备份均在 `/opt/tanva-backups/mj-price-20261111/`。
- 2026-11-11：修复小T宿主工具参数说明被 3 层深度上限截断（嵌套 items 被清空、enum 变 null），移动端详情页因此解析不到任何一屏；画布宿主工具同受益。详情页解析兼容常见字段写法。
- 2026-11-11：移动端新增多屏详情页 / 长图（`tanva_detail_page`）：2–10 屏统一风格、内容各异，每屏一个生图任务（同单张计费），卡片内上下相接实时出图，全部完成后服务端 sharp 拼成一张长图并转存 OSS（`POST /api/mobile-chat/messages/:id/stitch`，幂等）。见 `wiki/mobile-web-20261110.md`。
- 2026-11-11：移动端复刻穿帮根治：本条消息附件由宿主确定性带入工具（不再依赖模型转述，修复“用图中车替换”未生效）；不再强制 Seedance 2.0、沿用规划模型；复刻画幅按原片 ffprobe（含旋转）跟随；`remakeClipPlan` 改为段长约 6 秒（≤12 段，画布复刻节点同步）。移动端新增「生成图片」（gpt-image-2.6-sunburst 2K，image-tasks 计费），分镜卡显示每段生成用时。见 `wiki/mobile-web-20261110.md`。
- 2026-11-10：新增移动端网页 `/m`：对话经小T（TapCanvas，按轮网关订单计费），一键成片 / 一键复刻由宿主工具触发 Tanva `video-productions` 执行与计费。新增 `MobileConversation` / `MobileMessage`（迁移 `202611100001_mobile_chat`）和 `/api/mobile-chat/*`。前端 `/m` 独立分包，使用统一 Tanvas logo。11-11 补流式打字、并发与限流、余额前置校验、成片过程视图（单段重试），已部署 101，待真机验收。见 `wiki/mobile-web-20261110.md`。
- 2026-11-08：新增 GPT-Image-2.6 普通版 `gpt-image-2.6-flare` / `gpt-image-2.6-sunburst`，定价与 2.5 普通版一致（1K/2K/4K = 20/30/40 积分，固定 high）。ToAPIs 同名直连；APIMart 渠道 9 映射到 `gpt-image-2.6-ext` 并按型号补 `version`。画布 GPT-Image-2.5 节点下拉可选，小T协议、规划展开、服务端成片同步追加。网关数据补丁 `patches/2026-11-08/001-add-gpt-image-2-6.sql`。已部署 101（网关基于线上 `f963acbf` 叠加，后端 6 模块替换，前端整包），两型号经 APIMart 真实出图验收通过；toApi 渠道 31 生产当前为禁用，2.6 随之禁用。见 `wiki/gpt-image-26-20261108.md`。

- 2026-11-05：APIMart 图片失败积分不退（根治 + 已部署 101 + 历史已退）。APIMart 任务详情没有 billing 字段，后端又只认 `billing_status=refunded`，所以 10-21 起所有终态失败（内容审核、超时等）都卡在 pending。网关在 failed/cancelled 且 `cost=0`、`credits_cost=0` 时回执写 refunded；后端对上游已受理且终态 failed/cancelled 的任务统一立即退款，上游少量审核费由平台承担。网关镜像 `apimart-zero-cost-20261105` 基于线上 `2b188c1a` 构建，后端单文件替换后 reload，两次都先排空图片队列。历史 224 笔、9,820 积分、29 户已按原批次退回，账本已复核（含 133****3001 的 255 积分）。当天的超时来自上游变慢（4K normal 成功均耗时 83s→315s，约 600s 判超时），代码修不了。见 `wiki/apimart-failure-refund-20261105.md`。

- 2026-11-03：101 远程参考图准备误报「64MiB」。真实原因是 9999×5005（50MP）参考图超过 40M 像素解码上限。现将参考图准备的像素上限提到 100M；超限时明确提示「像素过大」；超过字节限额的 JPEG 不再先做整幅 PNG（50MP 从 4.9s 降到 0.7s）。已单文件替换 dist，并在队列空闲时 reload `tanvas-api`，health 200。已用用户两张原图在线上复验，均可原尺寸压到 10 MB 内。同日 Prompt Optimizer 120 秒超时，原因是 DeepSeek 官方渠道 49 过载（503/147s），已自行恢复，网关未改。见 `wiki/ref-pixel-limit-deepseek-busy-20261103.md`。

- 2026-11-02：GPT 生图节点移除 9:21 比例。APIMart `gpt-image-2.5-ext`（flare / sunburst 标准档）报错 `does not support size "9:21"`。`gptImage2` 节点比例选项过滤 9:21（含 4K 白名单）；已保存为 9:21 的节点自动改为 9:16；`normalizeToapiImageAspectRatio` 对标准档把 9:21 映射到 9:16；前后端默认节点元数据去掉 9:21（后端仅影响初始化/同步，未重载）。前端已原位发布 101：发布目录 `/opt/tanva-releases/gpt-ratio-921-20261102-b56d7165/`（含 `source.patch`、48 文件清单），旧版备份 `/opt/tanva-backups/gpt-ratio-921-20261102-b56d7165/frontend-dist.tar.gz`；公网 version.json、入口 JS 与本地一致，health 200。

- 2026-11-01：新增服务端「一键成片 / 爆款复刻 / 单段生视频」流水线，并通过 MCP 开放给 WorkBuddy 等外部 Agent。规划结果直接驱动生成，不建画布节点：规划 → 参考图 → Seedance → ffmpeg 合成 → OSS。生图、生视频调用画布节点用的同一批控制器方法，计费与结算由后端闭环。用户可通过 `GET /api/video-productions/models` / `tanva_list_models` 查看模型并指定规划、生图、视频模型（视频目前为 Seedance 系列）。不设积分上限，余额不足时在生成前暂停。任务断点续跑、幂等提交、只重跑失败部分。见 `wiki/mcp-video-production-20261101.md`。

- 2026-11-01：MCP OAuth 根治两处问题，均经线上真实授权验证后发现。① 授权长期有效、吊销立即生效：`RefreshToken` 新增 `grantId`（迁移 `202611010001_refresh_token_grant_id`）。OAuth 令牌带 `gid`，access 有效期 1h（`OAUTH_ACCESS_TTL`），refresh 有效期 3650d（`OAUTH_REFRESH_TTL`），每次刷新顺延，用户只需授权一次。按 grantId 精确查找会话，不再被网页登录挤出最近 32 条；轮换时先建新会话再删旧会话，并发刷新只有一个成功，授权不会丢失。`JwtStrategy` 校验 gid 对应的授权仍然有效，吊销（revoke 接受 refresh 或 access 令牌，`/api/auth/logout` 同样适用）后已签发的 access 立即 401；`/api/oauth/token` 拒绝网页 refresh 令牌。② OpenAPI 请求体为空：后端构建改为 `scripts/build.cjs`（TypeScript 编译 API + 官方 `@nestjs/swagger` 插件，开启 classValidatorShim，不处理 controller，不读取注释），按类型和 class-validator 装饰器为全部 DTO 生成字段。空 schema 从 34/74 降到 0/74（GenerateImageDto 有 34 个字段），另外，插件把字符串字面量联合（如 `aspectRatio`、`aiProvider`）写成了 `type: object`，`common/openapi/class-validator-schema.ts` 在生成文档时按 `@IsEnum/@IsIn/@IsString/@IsInt/@IsBoolean` 补出真实类型和枚举值，修正 32 处；剩下 28 个 object 都是真正的对象（`npm run test:openapi-schema`）。线上真实授权复验 22 项中 21 项通过，没通过的一项是 tanva-mcp 把令牌校验结果缓存了 60 秒，吊销后 `tools/list` 仍能用；已去掉缓存，每次请求都实时校验。类型错误仍会让构建失败，产物文件清单与 tsc 一致。`npm run test:oauth` 新增授权持久性与吊销回归测试，desktop / session 回归测试通过。

- 2026-10-31：新增远程 MCP 服务与 MCP OAuth 2.1 授权服务器，用于外部 Agent / WorkBuddy 连接器一键授权接入。后端 `/api/oauth/*`（公开客户端、PKCE S256、RFC 7591 无状态动态注册、consent 页、单次使用授权码，令牌即 Tanva 会话，支持 refresh 轮换与 revoke）；独立目录 `tanva-mcp/`（无状态 Streamable HTTP `/mcp` + `/.well-known/oauth-*`，提供账号 / 积分 / 项目 / 异步生图 / OpenAPI 检索 / 通用 `/api/*` 调用等工具）；前端登录回跳放行 `/api/oauth/consent`；WorkBuddy 连接器包在 `tanva-mcp/workbuddy/`。`npm run test:oauth`、`tanva-mcp npm test` 通过。2026-11-01 `4524bdc6` 已部署 101：后端 build + PM2 reload（队列空闲），新增 PM2 进程 `tanvas-mcp`（127.0.0.1:3920），Nginx 规则放在 `extension/tanvas.cn/mcp.conf`，前端静态增量发布；公网 401 质询、发现文档、动态注册、authorize→consent→登录跳转链路与 health 均核验通过，尚未用真实客户端走完授权。见 `wiki/mcp-oauth-workbuddy-20261031.md`。

- 2026-10-31：101 数据库连接池扩容。PG `max_connections`=100 不是瓶颈，Prisma 默认池在 101 上实测只有 5 个连接（`pool_timeout` 10s），60 并发复刻出 40 个 `P2024`。服务器 `DATABASE_URL` 追加 `connection_limit=40&pool_timeout=20`，同步更新 PM2 保存的环境（`--update-env` + `pm2 save`），复测 60/60 成功；队列空闲时 reload，health 200。新增复刻脚本 `backend/scripts/db-pool-loadtest.cjs`。见 `wiki/db-connection-pool-20261031.md`。

- 2026-10-26：修复协作下「卡在生成中」的僵尸节点：协作补丁（改参数/缩放时广播整份 node.data）会带上发起端的运行态（status=running、progressStartedAt 等），而 Nano Banana 等同步生图（`/ai/generate-image`）不建 ImageTask、后端从不广播状态与结果，对端节点永远停在模拟进度 95% 且看不到图（项目 40993338，云端数据其实已有图）。前端 `stripFlowRunStateForCollab` 在收发协作补丁时剔除运行态字段；后端同步生图按 nodeId 广播 `task_status`（processing → succeeded 带图 / failed），对端据此回填终态与结果。`npm run test:flow-progress-runtime`、`test:flow-image-submission` 通过。

- 2026-10-25：修复画板（Paper.js 图层）图片整批丢失：项目 40993338 在 10-24 v148→v149 被另一台设备打开约 7 秒后的自动保存覆盖为空画板（Flow 60/73 不变，体积少约 56KB），原因是保存只检查 Paper 项目存在，不检查云端画板是否已恢复进运行时，Flow 自动保存前的画板刷新也会带上空画板与空 `assets.images`。`paperSaveService` 新增按项目的「画板已恢复」门禁（反序列化成功或内容无画板时放行，`clearProject` 关闭），未恢复时保存保留原 paperJson/assets，恢复失败给出提示；后端在画板图片清空或骤降过半时先把旧 project.json 复制到 `<prefix>backups/paper-v<版本>-<时间>.json`（`[ProjectPaperPlungeGuard]`，`npm run test:paper-plunge-guard`）。另加用户意图门禁 `utils/autosaveUserIntent.ts`：每次加载项目重新计时，用户产生真实输入（isTrusted 的指针/键盘/粘贴/拖放/输入）之前，Flow 自动保存、画板保存与关页提示都不触发，水合、图片解码、重排、协作补丁等系统改动不再写云端；手动保存显式标记（`npm run test:autosave-user-intent`）。本地测试与构建通过，未部署；已丢失的 40993338 画板不做恢复。

- 2026-10-25：「爆款复刻」分段改由原片时长决定：项目 d0a35cb8 的 17 秒快剪在「单镜头」下被 TapCanvas 冻结为一镜一 Clip（每段 ≥4 秒），规划出 11 段共 45 秒，提示词里的总长约束无效。复刻读到原片时长时，后端改发 `max_duration` + `step`，按 N×S 贴合原片（17 秒 → 2 × 9 秒）并在提示词写明段数、段长与 Clip 内多镜头，节点在复刻模式下隐藏分段选项。展开不再创建没有节点消费的「镜头文本」（与视频提示词逐字相同，画布上多一份会与改过的提示词冲突）和配音卡文本。TapCanvas-pro 本地已为资产规划请求补 `targetDurationSeconds`（透传为 Workflow 精确总长）；Tanva 设 `TAPCANVAS_PLAN_EXACT_DURATION=true` 后复刻改发 `targetDurationSeconds=原片秒数` + `max_duration`、不带 step（17 秒精确命中），开关默认关闭，TapCanvas 上线前开启会被 strict 校验 400 拒绝。本地测试与构建通过，未部署；见 `wiki/tapcanvas-plan-node-20261025.md`。

- 2026-10-25：「爆款复刻」时长与孤立参考图：提交时读取参考视频时长写入规划提示词，要求全部 Clip 总长与原片一致（此前 17 秒原片在「最大时长」下只规划出 1 个 15 秒 Clip，「单镜头」下展开到 48 秒），复刻选「最大时长」时给出提示；展开时不再创建没有任何 Clip 引用的参考图（及只服务于它们的基础卡），省略清单写入展开提示，避免分组运行白扣费。`cce3467b` 已部署 101（后端 build + PM2 reload、前端原位构建；内外网 health 200，服务器 `test:tapcanvas-plans` 通过）。见 `wiki/tapcanvas-plan-node-20261025.md`。

- 2026-10-25：「爆款复刻 & 一键成片」展开改为可一键成片：规划视频模型无 Tanva 对应节点（本次 `minimax-h3`）时回落 Seedance 2.0 并提示，参考图/提示词全部连好，视频提示词的 `@参考名` 绑定到对应参考图（运行时改写为 @图N），生图沿用规划分辨率与质量，分组运行即可出片；组内改为按实测尺寸的槽位网格布局，消除叠压。左下角眼睛右侧新增「纯资产预览」，图片/视频节点只显示资产（GPT-Image/Nano2、通用视频节点、Pro 生图、Image）。见 `wiki/tapcanvas-plan-node-20261025.md`。

- 2026-10-25：新增画布节点「爆款复刻 & 一键成片」，接入 TapCanvas 资产规划：TapCanvas 只规划，成功后在节点右侧展开参考图/Clip 脚本/Seedance 2.0 视频节点（只建不跑）。计费收口 new-api：签名订单停靠 `tapcanvas_pending`，按 TapCanvas 新增的 `/public/v1/asset-plans/{jobId}/receipt` 人民币回执结算，Tanva 扣 回执 × 1.5 × 100 积分（= TapCanvas 积分 × 15）。本地构建与测试通过，未部署；见 `wiki/tapcanvas-plan-node-20261025.md`。

- 2026-10-24：会员生效口径单轨化。会员页/权益接口只看订阅 status 与滞后快照，而积分侧按真实结束时间判断，导致到期后 cron 扫描前出现“页面仍显示会员、签到积分已按免费清除、同档 199 无法重新购买”。新增 `effectiveSubscriptionWhere` 作为唯一口径，展示、预览、签到、衰减、赠送全部共用；支付激活前先结算已到期订阅，续费从支付时刻开新周期，升级单遇原订阅已到期按新开通。新增 `npm run test:membership-effective-subscription`。`9afea06c` 已部署 101，健康、产物、服务器测试与事故用户只读核验通过；见 `wiki/membership-effective-subscription-20261024.md`。

- 2026-10-23：视频抽帧新增按全部/单帧/范围下载原图 ZIP 和批量展开独立 Image 节点，保留远程引用，自动避让与单次撤销；修复带说明文字的 Markdown 分镜表误解析与明确旧坏缓存，无需重跑分析。`354ae09c` 已部署 101；隔离构建、28 项测试、完整浏览器回归、48 文件哈希与内外网版本/健康核验通过。见 `wiki/video-frame-batch-export-20261023.md`。

- 2026-10-22：修复全局历史加载按钮被浏览器翻译改写后触发 `removeChild`、导致历史图片打不开的问题；历史/详情弹层隔离翻译，动态文案使用稳定节点。图片预览沿用 TapCanvasPro 交互并将滚轮速度降至原来的 1/6，100px 滚轮实测 1.0→1.1，保持鼠标锚点与拖拽。`dcc041ad` 已推送部署101，三组浏览器回归、构建、48文件哈希和公网版本/健康核验通过。发布和验证见 `wiki/global-history-preview-fix-20261022.md`。

- 2026-10-21：视频分析分段去重提速。固定30秒硬切会把一个长镜头拆成多个镜号并重复描述（用户产物7–63秒同一访谈镜头被拆成M004/M005/M006）；改为一次解码生成≤960px/10fps分析代理（方舟每帧上限约0.67MP，4K无收益）并检测场景切点，分段边界贴近剪辑点，必要的非剪辑点边界标记延续并合并回同一镜头；切点作为提示传给模型，`input_video.fps=2`。Excel导出镜头列按镜头合并单元格，导入自动回填。见 `wiki/video-analysis-seed21-segments-20261021.md`。

- 2026-10-21：视频理解前后端升级Seed2.1 Pro/Lite/Turbo，默认仍Lite，旧节点精确2.0身份保留。Seed长视频改为30秒真实切片的后台任务，支持进度、刷新查询和失败片段恢复；固定回执避免整片重复收费，分镜按原时间轴完整合并。`0dd2a72a` 已推送部署101；模型/报价、真实72.585秒切片、恢复和浏览器回归通过，线上72.6秒合成视频三片真实分析全部成功；发布见 `wiki/video-analysis-seed21-segments-20261021.md`。

- 2026-10-21：对照 ToAPIs 已有图片档位，为 9「apimart」补齐 GPT 2.5 Flare/Sunburst 普通与 VIP、Nano 2.1 普通与官方六个公共 SKU。按两家官网区分 Ext/官方实际型号，修复递归映射降档、跨供应商 metadata 和管理台候选缺失；保留现有零售价及渠道31状态。`d3eb3bf9` 已推送部署101，六款真实出图、型号与账单核对全部通过；发布记录见 `wiki/apimart-image-tier-parity-20261021.md`。

- 2026-10-20：图片/视频上传上限统一为 200MB。后端 `MAX_IMAGE_SIZE` 32MB → 200MB；前端图片默认上限、VideoNode / 视频合成上传改为 200MB，中转上传前先校验大小并给出中文提示，图片中转超时放宽到 10 分钟。101 nginx `tanvas.cn` 的 `/api/` 增加 `client_max_body_size 200m`（全局原为 50m，此前视频超过 50MB 会被 nginx 413 拦截）。

- 2026-10-20：Ark 对话上线官方 Seed 2.1 Pro / Lite / Turbo，用户确认原 Mini 升级选择对应 Turbo；沿用官价 × 1.5 和 1 元 = 100 积分，新三款不套旧长上下文阶梯。`abb85be9d` 已提交推送并部署 101，含此前已提交的最新网关管理页、计费及后端目录诊断代码；SQL 隔离回归、Go 四包、桌面计费完整套件、构建、线上三款 Chat/Responses 六次请求及精确账单、产物哈希与公网健康全部通过。保留旧 2.0 视频理解兼容及鲁班独立价格，图片队列已恢复；见 `wiki/ark-seed21-20261020.md`。

- 2026-10-19：桌面动态模型目录补充固定安全诊断，区分网关凭据未配置、上游鉴权/接口/限流/不可用、目录格式、超时和网络故障；所有上游失败仍映射 HTTP 503，不把上游 401 当作 Tanva 登录失效，不返回错误原文或凭据。新增独立 `npm run test:desktop-catalog`，计费受理、钱包和原订单恢复不变。本轮未部署或重跑用户任务；证据和配置核对见 `wiki/desktop-catalog-diagnostics-20261019.md`。

- 2026-10-17：图片水印权益全链路统一。新增 `WatermarkEntitlementService`：有效会员期限、统一白名单“去水印”（`User.noWatermark`）、管理员均免水印；免费用户继续加水印。同步接口（`generate-image` / `edit-image` / `blend-images` / `expand-image`）与异步图片任务（`ImageTaskService` 落 OSS 前，含 GPT Image 2.5 / Seedream 5 / Generate 4 / 小T生图）共用同一判断，修复 Nano 2.1 专属节点有水印、正常生图节点无判断的问题。新增 `npm run test:watermark-entitlement`。`af14c582` 已推送并部署 101：本地/生产测试与构建、PM2 reload、公网 health、生产只读权益核验（会员/白名单 true、免费用户 false）及真实水印处理核验通过；无数据库迁移。详见 `wiki/watermark-entitlement-20261017.md`。AI Metadata 同步脚本在本机缺失，知识库已人工同步。

- 2026-10-16：Admin 用户列表新增独立“邀请人手机号”查询条件，完整号码精确匹配，并展示跨页邀请人数；与用户关键词组合时标明当前匹配人数。`65ef220e` 已部署 101，构建、后端/浏览器回归、线上 456 人分页与组合条件核对、54 文件哈希和公网健康验证通过。发布记录见 `wiki/admin-inviter-filter-20261016.md`。

- 2026-10-16：Admin 用户列表新增“邀请人手机号”列，读取邀请码兑换时保存的邀请人关联；无关联显示“—”。`efa872ce` 已推送部署 101，构建、浏览器显示、线上 10 个邀请关系只读核对、50 文件哈希与公网健康验证通过。无数据库迁移，不改变积分发放。发布验证记录见 `wiki/admin-inviter-phone-20261016.md`。

- 2026-10-16：按当前 ToAPIs 文档修复 VIP 全比例尺寸映射、Gemini metadata、参考图格式/大小准备与任务状态 GET 临时故障恢复。`2266da29` 已部署 101，六组独立供应商验证及上线后 GIF 转换/VIP 4K 两条链路均成功，健康、哈希和队列恢复通过；保留历史任务、原素材和计费核账。审计区分本地缺口与相同请求仍会发生的供应商失败，详见 `wiki/image-protocol-20261016.md`。

- 2026-10-14：Admin 积分详情补齐支付宝充值摘要及真实渠道标签，累计数据覆盖全部历史成功订单；新增“开发票”交易核对弹窗，每页 20 条，显示渠道、订单号、支付流水号、金额和支付时间。`f4183b23` 已推送部署 101，构建、服务/浏览器回归、线上只读核账及 54 文件哈希通过。详见 `wiki/admin-invoice-transactions-20261014.md`。

- 2026-10-14：修复 ToAPIs 图片参考图超限准备、旧 Nano2 metadata 参数合同、两项实测 VIP 4K 尺寸映射，以及异步失败原始错误码/任务回执/退款状态丢失；带回执任务保留核账，禁止按年龄误退。保留用户素材、原任务及手动重跑。4 次独立上游验证闭合，仍有供应商拒绝的规格，详见 `wiki/image-upstream-rootfix-20261014.md`；`adacee57`、`3300b5b4` 已提交推送并部署 101，7 个后端模块与网关镜像哈希、内外网健康及队列恢复验证通过。

- 2026-10-14：修复 Kling Omni 图片+视频混合输入漏填视频 `Usage` 导致腾讯拒绝请求，以及两张随附图片误判首尾帧、丢弃第二张的问题；视频与随附图统一为 `Reference`，保留参考/编辑与原声设置。已定向部署 101 后端模块；本地和生产隔离构建、旧代码失败/新代码通过的回归、线上编译产物与公网健康验证通过，未自动重提生成。源码已随 `eec7d31d` 提交推送，101 已 fast-forward 同步；从该提交隔离重建的视频模块与线上产物哈希完全一致。详见 `wiki/tencent-vod-canvas-video-routing.md`。

- 2026-10-13：画布横向控件的折叠入口恢复与工具栏中心线对齐，按钮/图标统一为眼睛尺寸，移除外层及折叠按钮背景、边框和阴影；短屏沿垂直空位避让。`85c6a019` 已推送部署 101，浏览器回归、定向 ESLint、隔离构建和公网校验通过；见 `wiki/canvas-view-controls.md`。

- 2026-10-13：修复背景色盘与左侧主工具栏重叠：眼睛区域改为默认折叠、向右横向展开的视图控件组，保留专注模式快捷键，按真实工具栏边界避让短屏并约束色盘弹层。`46557338` 已推送并部署 101，布局与快捷键浏览器回归、隔离构建、48 文件哈希和公网健康校验通过；详见 `wiki/canvas-view-controls.md`。

- 2026-10-13：同步 TapCanvasPro 画布背景色盘交互，支持明暗主题独立预设色、自定义颜色与 HEX、恢复默认及本机记忆；Paper/Flow 画布使用同一底色，网格随背景亮度调整，不修改项目设计内容。`a18b67b5` 已推送并部署 101，20 项单测、三组浏览器回归、隔离构建、48 文件哈希与公网资源/健康验证通过；见 `wiki/canvas-background-palette.md` 与 `wiki/canvas-controls-release-20261013.md`。

- 2026-10-13：画布眼睛按钮接入自定义快捷键，默认 Tab 切换专注模式，保留已有 Tab 配置并隔离输入、弹窗和长按。修复账号头像上传验证走代理、展示却仅直连导致的破图：支持鉴权代理读取与首字兜底，保存前验证图片可解码，只持久化原远程引用。代码 `d82e0436` 已推送，并随 `a18b67b5` 部署 101；验证与回退记录见 `wiki/canvas-controls-release-20261013.md`，功能见 `wiki/custom-keyboard-shortcuts.md` 与 `wiki/avatar-upload-display.md`。

- 2026-10-13：多选节点对齐工具条适配项目明暗主题，外框/按钮统一为 12px/8px 圆角，配套主题色、悬停与键盘焦点样式。保留布局操作及窄窗滚动；`2cfc56af` 已推送并部署 101，隔离浏览器回归、构建、48 文件哈希及公网资源/健康校验通过，保留回退备份。详见 `wiki/modules/frontend-flow.md`。

- 2026-10-12：设置新增自定义快捷键入口，统一通用、画布与节点快捷键配置，支持录入、冲突提示、清除、单项/全部恢复默认及浏览器本地保存；接入实际执行并隔离设置录入与文本编辑。详见 `wiki/custom-keyboard-shortcuts.md`；`8d5bc19e` 已推送并部署 101，隔离构建、核心/浏览器回归、48 文件哈希和公网资源/健康校验通过；保留旧静态资源，后端未重启。

- 2026-10-12：新增图片对比节点，复用 TapCanvasPro 的多图并排、滑动、叠加和点按交互；接入添加面板、图片连线、多选创建及免费目录，预览跟随上游实际图片/裁剪，只保存展示参数。详见 `wiki/image-compare-node.md`；本地修改，未部署。

- 2026-10-12：补齐图片预览底部候选的数据接入。Flow 预览直接读取当前画布同组图片，解决空本地历史/空集合入口缺少候选的问题；保留独立多图结果集合，切图不修改节点。新增真实节点双击入口回归，`8c763b7c` 已部署 101，真实节点/裁剪下载回归、构建与公网校验通过；发布记录见 `wiki/image-preview-20261012.md`。

- 2026-10-12：公共图片放大预览复用 TapCanvas-pro 的浮动工具栏、缩放滑杆、拖拽、双击复位、旋转、下载及底部历史切图，适配 Tanva 明暗主题；预览事件与底层画布隔离。`7fcf3464` 已推送并部署 101，浏览器回归、构建、48 文件哈希及公网页面/资源/健康校验通过，保留旧静态资源。详见 `wiki/image-preview-20261012.md`。

- 2026-10-12：Nano Banana 2.1 改为独立节点、移除型号下拉；普通线路使用 `gemini-nano-banana-2.1`，尊享使用 `gemini-nano-banana-2.1-official`，均走 toApi。按用户最新 TANVAS 表，1K/2K/4K 为普通 20/30/40、尊享 30/60/90 积分，覆盖此前三倍约定。Generate 与历史 Nano2 保留原模型。已推送并部署 101，六档 UI 报价、尊享 1K 出图与实扣 30、刷新持久化通过；公共目录保留 official 精确型号。验证与发布见 `wiki/toapis-vip-image-models-20261012.md`。

- 2026-10-12：Tanva 画布补齐 GPT Image 2.5 Flare/Sunburst VIP 五档质量选择和 Nano Banana 2.1 型号；前后端统一 toApi 路由与规格，积分预览、预扣、终态按截图售价，保留原 Nano 2 价格及旧节点。`a637aa54` 已推送并部署 101，三款线上画布实际出图、40/20/40 积分扣款及刷新持久化通过。发布与验收见 `wiki/toapis-vip-image-models-20261012.md`。

- 2026-10-12：new-api 的 toApi 渠道新增 GPT Image 2.5 Flare/Sunburst VIP 与 Nano Banana 2.1。三款先经真实 curl 成功后注册；VIP 按用户截图五档质量×三档分辨率定价，Nano 沿用 30/40/50 积分。统一预扣与上游参数，文档页显示质量；幂等注册、相关 Go/Node 回归与构建通过，已发布 new-api；三款网关生图、真实输出分辨率和扣费均通过验收。详见 `wiki/toapis-vip-image-models-20261012.md`。

- 2026-10-12：新增独立 Tanvas 企业资料库，支持个人云端/真实团队权限、企业分类与正文检索、版本 CAS、不可变引用与来源。实际 PostgreSQL SQL 迁移和 JWT HTTP 25 项、真实 Electron 云端资料闭环 2 项通过。桌面只读关键词 MCP 按主进程真实资料附件固定空间，暂停恢复保留原身份。生产迁移、部署与 Windows 仍未执行。见 `wiki/modules/backend-enterprise-library.md`。

- 2026-10-09：修复图片节点已失败但用量仍 pending 时手动 Run 被旧请求误拦，并补齐刷新首查失败后的原任务轮询恢复、Worker/孤儿清理的终态广播和失败耗时。GPT 图片节点补传 projectId；管理员流水区分生成终态与待核账，不再仅显示空耗时；延迟结算保留真实生成耗时。保留原账本及在途/幂等保护；提交 `8ef3433f` 已在 101 拉取并部署前后端，健康/公网资源校验通过，未自动重跑用户任务。见 `wiki/image-node-rerun-20261009.md`。

- 2026-10-09：图片 Worker 遇到上游 502/500/15 分钟超时等不确定结果时，不再让任务挂在 processing 等清理任务改成英文 `task stuck/orphaned`；改为立即失败并展示真实原因及「积分将在1小时内自动退还」，由孤儿退款任务结算。卡死清理文案改为中文。见 `wiki/orphan-image-refund-20261009.md`。

- 2026-10-09：修复图片孤儿任务扣费后永不结算：卡死任务清理只把 ImageTask 判 failed，ApiUsageRecord 留在 pending 且无人退款（后台显示已扣、无耗时）。每 5 分钟的 pending 退款任务改为只退「ImageTask 已 failed 且无出图、超过 1 小时」的用量，团队用量只标失败交由团队账本释放，网关消费订单不动，2026-10-09 手动清理之后的新账才自动处理，旧账不再参与。101 线上手动退还近 30 天 225 笔、12,445 积分、73 个用户；代码本地修改，待部署。见 `wiki/orphan-image-refund-20261009.md`。

- 2026-10-08：完成线上桌面专用消费签名切换，两个后端模块定向发布，共享私有凭据及 desktop 范围生效；等待活动任务完成后重载并恢复图片队列。公网 `/api/desktop/v1/models` 从 1 个变为 22 个，签名正反验证和健康检查通过，网页原计费保留。见 `wiki/desktop-model-catalog-scope-20261008.md`。

- 2026-10-08：修复并上线 new-api `/v1/models` 遗漏渠道独立定价模型；按有效分组、渠道/能力启用及定价合同补充目录，保留令牌白名单过滤。7 项 Gin/SQLite 回归、渠道定价测试和 vet 通过。线上目录 75 → 93，鲁班 22 个全部可见，原有模型无丢失；生产仅替换本机编译的静态二进制。见 `wiki/lluban-chat-channel-20261008.md`。

- 2026-10-08：新增鲁班对话渠道本地待部署补丁，按凭据可访问与上游启用目录交集导入 22 个 chat 模型，最终使用独立 CNY 官价基准与单一 `0.4` 倍率，仅保留鲁班对话路由、保留其他渠道媒体能力及动态模型目录；提供倍率编辑和官价快照同步。补齐安全密钥注入、SQL 幂等验证、单倍率官价同步、动态桌面目录、签名实际消费与零预冻结；新桌面不再追加 1.5 倍，历史订单保持。仅本地，未部署、未发付费请求。见 `wiki/lluban-chat-channel-20261008.md`。

- 2026-10-08：修复新版年卡支付首期 `membership_grant` 被自动刷新误判为历史一次性全年发放，统一五类带期号流水的当前周期核验与锁内去重。管理员发下一期改为先锁账户再决定期号，保留明确提前发放行为。服务级回归覆盖真实首期、旧版保护、漏期补齐、12 期余数、周期隔离与并发；修复前回归失败、修复后回归及后端构建通过。101 真实事务备份/回滚预演后补齐 2 户、2 期共 29,350 分，重复刷新新增 0；对应文件已替换但未重载，用户明确接手后续部署，已停止服务器操作。详见 `wiki/membership-yearly-installments-20261008.md`。

- 2026-09-30：完成原 344 户有消费账户的逐笔来源核验，保存每户具体证据缺口与最新脱敏清单；追加矫正 11 户、12 批次，清签到 250、当日免费衰减 71、已证实充值 2,000 保留。独立后段来源、唯一注册精确剩额与严格零池分别验证；真实服务定向回滚预演、正式提交、只读对账和重复执行通过。详见 `wiki/legacy-free-credit-sources-20260930.md`。

- 2026-09-30：在 101 矫正 2 个无消费且账本闭合账户的旧注册、受邀注册、CHECK_IN 与充值来源；补齐 7 个批次，保护充值 50,000 分，当日签到清理 100、免费衰减 100。扫描的另 344 个有消费账户留存私有核验清单。新增证据计划、真实服务回滚预演、锁内指纹提交及幂等测试；详见 `wiki/legacy-free-credit-sources-20260930.md`。

- 2026-09-25：修复 101 Seedance 参考素材上传到 `default`、生成 API Key 属于 `beq` 导致提交时报素材不存在。后端素材项目默认改为 `beq`；审核组、任务组和真人认证组保存项目归属并安全清理旧 `default` 记录，旧真人认证需重新进行。增加项目切换回归验证；已提交代码，待用户部署。

- 2026-09-21：修复小 Tai 回退提交导致的前端构建失败：将新增 import 移到原有 ts-nocheck 指令之后，恢复指令有效性；修复视频下载失败兜底引用 try 内局部变量的问题。

- 2026-09-21：小 Tai 对话临时退回旧版 Auto / 手动文字和图片执行链路，暂停 xiaotagent 与 Beta 入口；阻止缓存重新启用，后端默认关闭 canvasAgent。聊天视频提示使用画布节点。保留接入实现便于恢复；仅本地修改，未发布。

- 2026-09-20：修复图片重复执行与超时误退款：取消控制器/Provider 重发，阻断重复扣费句柄继续生成，Worker 原子抢占并保存计费身份，未知结果保留待核实；图片轮询等待真实终态，排队取消必须确认。新增并发/断网/退款/轮询回归，详见 helloagents/wiki/image-terminal-billing-20260920.md。

- 2026-09-19：修复节点对齐后叠压及工具栏被聊天框遮挡；对齐时自动补足间距，工具栏实时避让聊天浮层，对齐后在可用画布区域缩放居中。补充布局、视野与浏览器组件回归；本地修改，未发布。

- 2026-09-19：新增节点框选多选工具栏，支持六向对齐与打组；按实际尺寸计算选区，保留未选中节点和组内相对布局，兼容协作锁定、自动保存与撤销。新增布局回归测试；仅本地修改，未发布。

- 2026-09-14：修复单图节点准备阶段缺少即时反馈，以及停止后后台继续生成却允许再次提交的问题。运行入口立即显示进度、清除旧任务身份，准备异常显示失败；停止保留原任务轮询和防重锁直至真实终态。专业生图节点增加阶段文字。仅本地前端修改，未发布；详见 `wiki/image-generation-submission-feedback.md`。

- 2026-09-14：GPT Image 2 质量菜单移除 auto，默认 low；新建、型号切换、小T参数、报价与生成请求同步，稳定线路历史 auto 按 low 执行，保留 medium/high；普通线路报价及生成请求省略 quality，过滤旧默认值和线路切换残留。

- 2026-09-11：下线画布及小T目录中的基础 gpt-image-2.5，保留 Flare/Sunburst 与 GPT Image 2；新建 2.5 默认 Flare，历史基础型号迁移为 Flare，目录、显示、报价及执行同步，保留其他型号选择与已有结果。

- 2026-09-10：GPT 图片模型选择器替换原生 select，复用 Seedance 模式/分辨率使用的 NodeSelect，统一主题、选中标记与弹层交互。共享组件新增可选 disabled/onOpenChange，保持生成中禁用及同节点参数菜单互斥。

- 2026-09-10：修正此前模型切换范围误解，恢复 gpt-image-2.5 / flare / sunburst 三个真实型号及旧节点身份，取消强制归一；旧数据库目录自动兼容并按型号独立启停/路由，Flare/Sunburst 不发送基础型号质量值。四次 Flare/Sunburst 文生图/图生图 curl 全部 200，六项前端回归及后端目录/请求/计费回归通过。本次需要同时发布前后端，new-api 无改动；由用户提交部署。

- 2026-09-10：完成 GPT Image 模型切换的 new-api/Nest 配套审查。101 六个相关源码文件与本地一致，已有渠道及公开目录正常；网关三包测试、后端质量/目录/计价回归与构建通过。补充 Jichuan 请求与普通 token 选择测试、前端跨型号目录积分切换断言。本次运行变更仅需发布前端，不需数据库迁移或重建网关；提交部署由用户执行。

- 2026-09-10：curl 实测 101 Jichuan GPT Image 2.5 文生图和单图参考均 HTTP 200，分别约 36/38 秒，目视确认红杯改蓝杯。前端 GPT 节点补充 2 / 2.5 切换，同步路由身份、质量默认值与计费配置，保留输入/结果并遵循目录启停；4 项回归与生产构建通过。前端未发布，本地 4458 尚缺该渠道。详见 `wiki/gpt-image25-jichuan.md`。

- 2026-09-09：修复 Group 边框按初始高度计算导致图片节点溢出；优先真实测量尺寸并移除跳过下一轮更新的锁，保留成员排版。补充动态增高/缩小、负坐标、组外节点排除与未测量回退测试。仅本地修改，未发布。

- 2026-09-09：修复小T新增节点及回合完成自动整理全画布的问题；新节点在当前视窗避让旧节点与聊天浮层，通过提示词说明默认新建、仅在用户指定节点或框选时操作旧节点，保留旧图片；按用户要求不增加宿主保护，文本节点统一为 Prompt。仅本地修改，未发布。

- 2026-09-09：移除 GPT-Image-2.5 前端连接、执行和网关的一张参考图限制；兼容旧节点限制配置，多图完整转发，保留远程 URL 校验与原质量价格。仅本地修改。

- 2026-09-09：修复 GPT-Image-2.5 请求 `quality=max/xhigh` 被 Nest DTO 返回 400；将误加到 ThinkingLevel 的值移至质量枚举，补充实际 ValidationPipe 回归。仅本地修改，需部署 Tanva 后端生效。

## 2026-09-09 GPT-Image-2.5 已有数据库目录兼容修复

- 模型路由与公开节点目录读取旧 SystemSetting 时补齐缺失的 Flare/Sunburst，修复部署后统一节点仍被过滤的问题；保留显式禁用设置。新增旧数据库升级及模型禁用回归检查。

## 2026-09-09 GPT-Image-2.5 ToAPIs（本地，未发布）

- 新增 GPT-Image-2.5 统一生图节点，内置 Flare/Sunburst 切换和独立托管型号，沿用 GPT-Image-2 普通分辨率价格；请求保留真实型号，稳定线路不触发 Tencent 价格或 token 分组。
- 补充 ToAPIs 渠道与基础定价幂等迁移、网关参数报价及模型身份回归检查，详见 `wiki/gpt-image-25-toapis.md`。

## 2026-09-08 小T本地页面端到端验证与补充修复（未发布）

- 按用户要求从 101 定向同步本地 new-api 的小T/ARK 渠道、abilities 和相关计价条目，保留本地用户/令牌/历史并备份。补充普通 `deepseek-v4-flash` → ARK 日期型号的幂等迁移。
- 浏览器首次仅披露摘要，后续 `query_canvas` 通过有归属验证的 `host_context_query` / `POST runs/:id/host-context` 按需回传；不能再用后端收到的局部首轮上下文代替完整查询。浏览器查询读取当前项目真实节点，避免误用侧栏 80 字预览。
- 查询最多返回 12 个节点/24 条边，屏蔽运行时图片数据，结果请求有 30 秒期限、256KB 上限和单次消费，跨用户/回合返回被拒绝。
- 修复小T执行过程完成后仍显示运行中、进度文字残留；Wan3.0 纳入能力清单与实际媒体执行校验。
- 异步视频 `runNode` 提交后保持等待真实终态，最长 15 分钟；不再在供应商仍生成时仅等 5 秒误判失败，也不把运行中的旧视频 URL 当新结果。
- 本地普通文字、查询续接、新增/复制节点已实测；最终 Wan3.0 5 秒 480P 真实出片后聊天正常交付并结束等待，未误用旧视频或重复投递。前端 16 项定向测试和前后端构建通过。独立本地应用库 `tanva_local_ai_20260908`；TapCanvas Pro 仍使用已部署服务，详见 `helloagents/wiki/xiaot-local-verification-20260908.md`。

## 2026-09-08 小T宿主查询与续跑挂起修复（101 已部署）

- 根据生产项目请求确认首次预算采用 Agent 接入时间、恢复采用 Hono admission 时间，相差 39ms 后报 `logical_task_budget_changed_during_continuation`；上游统一使用持久 admission。
- 上游宿主查询在命令回执边界交回执行权；Hono 对声明内宿主查询/同步命令支持零 runNode 的执行交接，不把它当作视频受理或完成。
- UUID 根任务失败传播与 OpenAI 状态等待统一使用实际宿主隔离身份，避免子任务失败而用户界面继续等待。
- Tanva 上下文续接保留 capability/context，完整回传去重后的查询，共用原回合截止时间；增加真实读取步骤事件。网页声明并展示 request_user_input，按现有聊天发送入口回复。
- 真实远程工具回执按 data 解包；waiting_external 正确登记 external_handoff，公开 schema 接受零 runNode 查询交接。恢复流和 live [DONE] 及时释放连接，网页展示真实进度。
- 补入上游已提交的根模型自检/结构化意图冻结与持久恢复修复，移除导致续接反复失败的独立意图审批；保持最终交付与资产证据校验。
- 最终校验携带调用方原始输入/宿主查询结果作为只读来源，避免正确答案被误判无依据；这类来源不证明写入或资产完成。真实模型验收：查询回答 48.293s、查询后下发 addNode 21.255s，均自动续接并单次结算。
- 101 定向更新 Tanva 前后端、Hono/API 三个关联 Worker、两个 Bridge 与 LB；基于原镜像构建，未发布上游其他混合改动，未重投原项目视频。Hono 78 项、定向 Bridge 55 项及 Tanva 宿主/恢复回归通过。
- 诊断、真实模型验收、变更归属与回退范围见 `helloagents/wiki/xiaot-host-handoff-20260908.md` 与 `backend/patches/2026-09-08-xiaot-host-handoff/README.md`。

## 2026-09-07 剩余 GPT 文本入口统一 DeepSeek（本地）

- 提示词优化、普通 Text Chat、工具选择、Paper.js/HTML PPT、Agent 研究与默认文本请求统一使用 DeepSeek V4 Flash；迁移旧 GPT/Right 模型参数并移除 GPT 文本能力展示。
- 带图文本及图像转矢量改为 Gemini 识图后交 DeepSeek；识图失败阻止后续生成。GPT Image 2 保留。前后端构建和定向路由/终态/计费回归通过；未部署。

## 2026-09-07 小T固定 DeepSeek V4 Flash（本地）

- 网页、桌面、作品汇报统一仅提供 DeepSeek；迁移历史 GPT 模型偏好，移除桌面强制 Luna 及前后端跨模型失败重试。
- 后端固定 DeepSeek 专属门面，旧请求、配置和续跑参数不再启用 GPT；新增单模型路由、失败不补发/不扣费及历史偏好迁移回归。
- 前后端构建、模型路由/计费、偏好迁移与宿主恢复回归通过；相关独立前端模块 lint 通过，全量 frontend lint 未通过（2563 errors / 199 warnings）。未部署。

## 2026-09-07 小T断流后无主挂起修复包（未部署）

- 根据 101 的 Luna 连续两次 `provider_terminal_missing` 日志，提取 TapCanvas 上游最小源码补丁：断流重试耗尽转 `replan_required`，恢复时优先使用真实 physicalRunId。
- 增加旧线上产物本地复现、本地源码/产物回归与特定版本隔离构建；保留 Tanva 对真实无主挂起的失败校验。源码补丁、验证方式与发布范围见 `backend/patches/2026-09-07-xiaot-continuation/README.md`。用户自行部署，线上服务未切换或重启。

## 2026-09-07 聊天视频改由画布节点生成

- 移除聊天固定调用 Seedance 1.5 Pro 的独立提交、轮询和退款路径，聊天视频统一由小T创建画布节点并按节点规格生成；补齐参考图传递和真实结果验收。
- 后端对已停用的 1.5 Pro 在扣分和上游调用前拒绝请求。


## 2026-09-07 后台积分明细筛选与分页

- 用户细分积分流水增加 20/50/100 条分页、起止日期和模型关键词查询，取消固定仅加载最近 100 条的限制；服务端按完整账户流水筛选并返回准确总数。


- 2026-09-07：按业务要求统一积分消耗顺序为签到 → 管理员手动充值 → 系统邀请 → 会员 → 单独购买；识别 admin_add 赠送批次与历史 manual，四类个人预扣/补扣入口共用排序，增加跨来源优先级与退款回归。

- 2026-09-07：统一白名单新增独立“SD2 使用权限”，仅开放 Seedance 2.x；普通用户签到仍为基础 50 积分，未用部分次业务日清除，不附带会员或其他白名单权益。补齐数据库迁移、后台开关与权限/签到清理回归。
- 2026-09-07：本地修复免费积分消费优先级，覆盖预扣、精确扣费和终态补扣；旧邀请奖励在账户锁内按现有未分批余额迁移，消费和退款共用批次余额。移除旧奖励原额直接衰减，未审计旧奖励只消费不自动衰减，正常赠送规则保留。新增生产排序复现、混合扣费退款、余额守恒、迁移幂等和实际衰减服务回归；尚未部署。
- 2026-09-07：完成两名指定用户历史邀请奖励消费归属矫正，返还误衰减 250 / 350 分并恢复相应充值批次，当前这几笔奖励可衰减额归零。新增带预览指纹、事务锁、原始快照、幂等标记及证据校验的数据修复脚本与回归验证；本次未修改全站消费排序。
- 2026-09-07：修复视频网关网络失败被显示为笼统 500 的问题，统一返回明确 503 提示并沿用退款；重建本机 4458 网关及 PostgreSQL/Redis 卷，从补丁恢复配置和 Wan3.0 渠道。补丁 runner 对缺少凭据的小T渠道及其依赖保留待执行状态，避免阻塞后续模型初始化。
- 2026-09-07：补齐 Wan3.0 首帧/首尾帧、多图参考和参考视频生成/编辑的画布输入与端到端媒体转发，复用公共节点组件并按连接显示模式；后端校验媒体组合、远程地址和真实参考视频时长，网关支持仅媒体请求。新增连线容量、非法组合、时长、计费及网关媒体保真回归。
- 2026-09-07：修复 Wan3.0 提示词连线遗漏类型及容量校验的问题；界面复用 Seedance 的 GenericVideoNode，统一按钮、积分、预览和历史操作，时长统一 clipDuration 并兼容旧 duration。新增实际连线回调回归检查。
- 2026-09-06：作品汇报生成增加阶段进度面板，按配置校验、远程素材提交和交付验收显示当前阶段；只有真实小T请求完成后才关闭工具面。
- 2026-09-06：作品汇报章节模板按参考包补齐建筑 8 章、室内/景观/规划 7 章和通用叙事结构；切换项目类型会同步替换对应章节与内容提示，生成提示词可据此安排素材和页面。
- 2026-09-06：作品汇报素材导入增加内容角色识别提示（效果图、平面/剖面/立面、分析图、概念图、数据和现场照片），识别结果展示在素材卡并随远程引用提交给小T；仍要求生成前以实际内容复核。
- 2026-09-06：修复 Electron 桌面包启动时遗漏运行时模块导致渲染器空白的问题；打包白名单补齐 compute-use、动作宿主和本机 Codex 客户端，主窗口现可正常显示并通过 renderer-ready 冒烟检查。
- 2026-09-06：作品汇报素材导入补齐运行时检查。图片读取像素尺寸、比例方向，视频读取封面尺寸与时长；检查结果随远程引用进入配置和小T生成提示词，页面样式预设新增可视化预览卡，保持不落库 data/blob/base64。
- 2026-09-06：Blender 无安装时不再让 `export_glb` 只返回虚假路径；桥接现在用纯 Python 写出合法 glTF 2.0 GLB，真实渲染仍明确要求 Blender 渲染引擎。
- 2026-09-06：Blender 桥接新增 `create_floor_plan_meshes`，可直接接收建筑平面房间多边形并按高度批量挤出为可编辑网格，打通方案几何到 Blender 建模的参数链。
- 2026-09-06：增加受项目范围保护的 DXF 平面几何导出；建筑构件现在可输出 OBJ、DXF、IFC 三种中间/交付格式，导出动作和产物清单仍由 Electron compute-use 统一管理。
- 2026-09-06：新增独立 `ProjectEngineeringState` 项目工程状态表与 `/api/projects/:id/engineering` 读写 API。建筑/BIM/采购操作记录与设计 JSON 分离，支持项目访问控制、8MB 上限和乐观版本冲突保护；Electron 小T成功执行建筑/采购动作后会追加受限操作回执。

- 2026-09-06：建筑模型交付新增受项目范围保护的 OBJ/IFC 导出。OBJ 可作为 Blender/SketchUp 等建模工具的中间几何，IFC 生成结构化项目、场地和构件交付文件；导出结果记录到当前项目状态并标记后续上传要求。

- 2026-09-06：建筑方案排布从中心点占位改为确定性矩形排布。按矩形边界、目标面积、数量和间距生成不重叠房间多边形，返回已放置/未放置状态，并对复杂边界明确拒绝，结果可直接作为 Blender/SketchUp 建模输入。

- 2026-09-06：补齐 Electron 内置建筑与供应链业务链。新增受 Capability Host 约束的场地指标、空间计划、面积计算、显式规则校验、窗地比/疏散/无障碍筛查、BIM 构件版本、工程量提取、设计版本、图纸目录/结构检查、交付索引，以及材料清单、报价比较、预算、采购申请、采购订单、分批收货和设计变更逻辑。状态绑定现有项目并原子持久化，新增结构化回归测试；实际专业软件文件导出和地区规范认证仍需对应 MCP/专业软件执行。

- 2026-09-05：依据 jzxz_pc_1.1.15 安装包实际 WebUI 结构，将桌面聊天皮肤与 Tanva 真实 DesktopShell 合并；本机 MCP 工具面新增风险标记、逐次执行按钮与主进程授权结果反馈。
- 2026-09-05：补齐小T本机 MCP 工具查询事件处理；查询结果会回写当前任务，随后可继续走 Electron 一次性授权与真实工具执行。
- 2026-09-05：桌面任务头部新增“新建对话（保留已选技能）”与“修改配置”，分别复用会话状态和现有助手配置面板。
- 2026-09-05：Capability Host 增加受控 Streamable HTTP / SSE MCP 传输；仅允许 HTTPS 或本机回环 HTTP，禁止在配置头中携带认证密钥。
- 2026-09-05：MCP 工具执行在主进程授权前增加 inputSchema 必填字段、基础类型、整数、枚举和数组项校验，减少无效或误参数调用外部应用。
- 2026-09-05：连接器工具面新增本机 HTTP MCP 地址快捷连接，Grasshopper 默认填充 `http://127.0.0.1:26929/mcp`；地址仍由 Capability Host 按 SSE/Streamable HTTP 白名单校验并经 Electron 原生确认后连接。
- 2026-09-05：AI 消息补齐参考 WebUI 的复制与复制 Markdown 操作，统一经过 Tanva 剪贴板桥接并在无内容时禁用。
- 2026-09-05：桌面连接器目录扩展到参考包中的 3ds Max、Revit、Illustrator、InDesign 与 Windows MCP；统一复用应用发现、配置、MCP 连接、工具查询和逐次授权链路。
- 2026-09-05：桌面技能选择器按参考包 `Settings/Skills` 扩展到 Grasshopper、Revit、3ds Max、Illustrator、InDesign、Windows、网页汇报、建筑案例素材和 MCP 配置，并兼容旧版 DOCX/PDF 偏好值。
- 2026-09-05：MCP 导入器支持参考包 `MCP.Servers` 数组格式，兼容 `Name/Type/Endpoint/Command/Args/Cwd/Env` 字段和 `GrasshopperMCP` 等带后缀服务名；可直接解析随包运行时占位符。
- 2026-09-05：新增桌面 Skill/runtime 安装资源槽位 `desktop-bundle`、内置 MCP launcher 模板和存在性检查；有完整资源时连接器可直接连接，缺少运行时或入口文件时不会标记为已配置。

- 2026-09-04：统一免费积分衰减资格。非 VIP/白名单用户的注册赠送 `promo` 批次及未被 CreditLot 覆盖的历史非付费余额（无已支付订单）也进入每日衰减，不再因旧账缺少 lot 标记而永久保留；付费用户的无法追溯混合余额仍不自动扣除。

- 2026-09-04：Flow 前端移除 Seedance 2.0/2.5 参考视频与参考音频的时长预检，不再因 15.1 秒等容器尾差在浏览器本地拦截；原始远程引用直接提交给上游，素材数量、任务类型、输出规格及后端计费时长探测保持不变。

- 2026-09-03：任务日志改为长期保留在数据库，不再随后台 3 天清理任务删除；任务日志页新增按当前筛选条件一键导出全部记录的 CSV 下载，管理员可查看用户列，普通用户仅导出自己的任务。

- 2026-09-03：修复免费积分 lot 到期后仍显示 active、导致展示与扣费不一致的问题。余额汇总现在排除已过期 lot；每日到期清理不再因用户有历史充值而跳过；个人生图/其他积分扣费前会先收敛过期免费额度，确保有效免费积分按策略优先消耗，过期额度不再进入扣费或衰减。

- 2026-08-31：治理生产 Node 图片任务进程的原生内存长期滞留。保持 BullMQ 并发上限 1000，同时增加 64MB 结果硬上限和受限下载、去除 OSS 上传的重复 Buffer、收紧 Sharp cache/concurrency/pixel、按需加载 PDF/Skia，并让 PM2 优先使用 jemalloc；RSS 达 2GB 时仅在本进程无 active job 后安全回收，6GB PM2 阈值作为紧急保险。系统监控同步改为显示真实 PM2 阈值与 allocator，不再用硬编码 4GB 误报“会自动重启”。

- 2026-08-31：恢复并收紧免费积分生命周期。签到清理按执行时的当前有效月卡、年卡或 VIP 白名单动态判断：有资格时暂停；资格失效后所有已跨凌晨 3 点业务日边界的签到积分（包括会员期间累计与历史无 lot 记录）一次性清除，当日签到仍可使用到下一业务日。签到 gift 排除每日 50 衰减并以 `priority=-200` 优先消费。历史 VIP 签到误清积分由迁移自动补回，资格元数据只保留审计含义，不构成永久豁免。非有效 VIP 用户的邀请奖励、运营赠送和受邀注册免费额度等其他 gift 继续在每日 2 点默认衰减 50；充值本金和充值赠送统一归为不可衰减的 recharge。

- 2026-08-31：Tanva 后端撤销 Seedance 2.0/2.5 参考视频与参考音频的单条/总时长范围拦截，不再因 MP4 容器尾差（如 `15.01s`、`15.1s`）在本地拒绝，也不做 ffmpeg 裁切或重编码；原始远程素材引用直接进入计费和上游提交，最终支持范围及错误由 new-api/Seedance 上游裁决。素材数量、任务类型、输出时长和计费所需的真实参考视频时长探测保持不变。

- 2026-08-31：Flow 的历史 `omniFlashExtVideo` 节点保留类型和 `managedModelKey=omni-flash-ext` 以兼容旧画布，产品名更新为 Gemini Omni Flash；实际上游使用 ToAPIs 文档允许且当前渠道已配置的 `gemini_omni_flash` 别名（文档默认写法为 `gemini-omni-flash`）。节点仅保留 720P/1080P 和 4/6/10 秒，1080P 仅支持 16:9，参考视频输入会被拒绝。用户价按供应商成本 `x1.5` 计算并向上取整积分：720P 4/6/10 秒=`158/158/210`，1080P=`210/210/263`。new-api 增加同矩阵的提交前计费因子与幂等生产补丁。

- 2026-08-30：Flow 顶栏“一键整理”改为选区优先：存在选中节点时只按类别整理选中的原子节点/节点组，未选中节点保持原位；没有选区时继续整理全画布。小T新增节点触发的自动整理仍固定使用全画布范围，不受用户遗留选区影响；按钮提示与成功反馈会明确当前语义。

- 2026-08-26：修复旧价格版本月付会员无法换购当前套餐。旧月付用户现在可全额换购同档或更高档的 `2026-08-v2` 套餐；付款后旧套餐立即结束、旧会员额度清零，新套餐从付款时刻重新起算完整周期，不叠加剩余天数。独立充值与永久赠送积分保持不变；订单会绑定下单时的旧订阅 ID，回调时套餐若已变化则暂停自动覆盖，避免误清新套餐额度。

- 2026-08-26：Prompt 提示词库去掉面板左上角蓝色书本 Logo，改为紧凑纯文字标题。官方视频卡片默认仅展示封面，鼠标移入后按需静音循环播放，移出立即停止、复位并回到封面；视频加载失败时仅降级为封面。

- 2026-08-26：Flow 普通 Prompt 节点新增账号级提示词库。居中面板经 Tanva 后端代理实时读取 `https://tc.tanvas.cn/api/prompt-library` 的完整图片/视频案例、模型 facets 与分页数据，以媒体卡片而非纯文本展示；本地联调可用 `TAPCANVAS_PROMPT_LIBRARY_API_URL` 覆盖回 localhost。滚动接近底部自动分页，并用轻量圆点状态替代手动“加载更多”按钮。后端代理对相同请求合并、短缓存并重试一次瞬时失败，前端卡片启用 lazy media 与 `content-visibility`，提示词库由局部错误边界隔离，分页/媒体异常不会再击穿整个 Prompt 节点。用户提示词和官方/用户常用状态写入 PostgreSQL。自定义项支持上传、替换和移除卡片封面，文件先进入现有 OSS，数据库仅保存远程 URL；旧版 localStorage 自定义项首次打开自动迁移。数据库迁移 `202608260001_add_user_prompt_library` 已应用，并通过真实登录态验证官方 1,983 条数据、自动加载至第 3 页（72 张卡片）及用户提示词创建→查询→删除闭环。

- 2026-08-26：项目自动保存新增空 Flow 防护。`content.flow` 缺失或 `flow.nodes` 为空时，保留本地 `dirty` 状态但不发起整包云端 PUT，避免项目切换、水合或组件重建期间的短暂空状态覆盖已有工作流；手动保存与历史恢复保持原有链路。

- 2026-08-25：修复 AI Chat 带图 Auto 工具选择仍发送已停用 `gpt-5.4`、继而被 new-api 分配到 TC/小T侧渠道的问题。非小T标准文本默认模型改为 `gpt-5.6-terra`；工具候选去重后仅剩一个时前后端直接选中，不产生模型调用或工具选择扣费，多候选时只允许 Luna/Terra（默认 Terra），并用 `tanvas-right-gpt-5.6-*` 专用模型名锁定 new-api `right` channel。工具选择不再透传 Banana stable/VIP providerOptions；Flow Text Chat 与 Prompt Optimizer 的默认 Right 模型同步改为 Terra，并新增无付费路由回归。

- 2026-08-24：纠正 Flow Text Chat / Prompt Optimizer 的文本渠道边界：两者不再请求 `xiaot-agent-*` facade，也不再消费小T的 SSE/durable turn 状态。每次业务文本先经 new-api 的 `deepseek-v4-flash-260425` 做语义安全审核，只有同时满足“无政治违规、无敏感话题”才继续；拒绝、空结果、非法 JSON 或自相矛盾的审核结果都会原地失败，绝不调用后续 GPT。产品生成模型仅保留已在 4458 与生产真实验证通过的 GPT-5.6 Luna / Terra，最后一跳分别使用 `tanvas-right-gpt-5.6-luna` / `tanvas-right-gpt-5.6-terra` 锁定 new-api `right` channel；前端移除“小T”品牌与 Right 上游不支持的 DeepSeek 生成选项。图片 stable/ultra 线路参数不会再把业务文本切到 VIP token 分组。

- 2026-08-24：Flow Text Chat 移除已停用的 `小T-5.4` 固定入口，与 Prompt Optimizer 共用 Luna、Terra、DeepSeek V4 Flash 三模型选择和 `xiaot-agent-*` facade。两类节点继续按各自 service type 计费，但统一使用无工具、隔离会话的 SSE 终态收集与 durable turn 续接；前端统一走无自动重试的 `/api/ai/text-chat` 客户端，避免网络重试重复提交已受理文本任务。新增后端路由契约回归并通过前后端生产构建。

- 2026-08-24：修复 `/api/ai/text-chat` 把 new-api `HTTP 202` 错误/挂起信封当成成功并返回空正文、同时扣除提示词优化积分的问题。同步文本现在只接受 `HTTP 200 + 无 error 信封 + 非空 assistant 正文`；Provider 与 Controller 双层终态校验，计费包装器在空正文时标记失败并退款，图片/视频异步 `202` 不受影响。新增 Chat/Responses 状态矩阵及真实计费回滚回归。

- 2026-08-24：修复 Kling 3.0 Omni 视频输入默认语义与输出时长。节点选择“视频参考”时，前端、ToAPI/APIMart 与腾讯 VOD 均显式提交 `feature`；只有明确选择“视频编辑”才提交 `base`。3 秒参考素材配 6 秒输出会继续提交 `duration=6`，不再因旧节点缺少 `referenceVideoType` 而退化为沿用素材时长的视频编辑。新增双渠道默认值、显式编辑与腾讯最终请求回归。

- 2026-08-24：修复 Kling 3.0 Omni 命名角色图片在 ToAPIs 与腾讯 VOD 两条线路上的协议串用。ToAPIs 渠道现在把 APIMart 兼容的 `element_input_urls` 转为嵌套 `metadata.element_list[{url,type,role}]`，并生成 `<<<element_N>>>`；腾讯 VOD 将临时角色图作为 `FileInfos[].Usage=Reference`，把 `@角色名/@图N` 绑定为 `<<<image_N>>>`，不再误当文生或首帧。新增渠道隔离、首尾帧、别名边界、列表顺序和腾讯最终请求回归。

- 2026-08-24：修复 Kling O3 / Kling 3.0 Omni 连接参考图片后报 `Missing image placeholder in prompt`。画布继续使用可读的 `@图N`，后端在 new-api 最终请求边界统一转换为官方 `<<<image_N>>>` 语法；仅连线、未手写引用的图片及参考视频会自动补齐占位符，自定义分镜中的 `@图N` 也同步转换。新增无付费回归覆盖多图映射、纯连线补位、官方占位符去重与 `@图1/@图10` 边界。

- 2026-08-24：修复小T简单生图在 TapCanvas Agent bridge 已受理后偶发断流，导致 Tanvas 直接报错或把内部预算/续跑诊断提前显示在消息里的问题。Tanva 后端现在从 OpenAI chunk 保存稳定 `turnId`，中断后经现有 new-api `xiaot-agent` 渠道代理续读同一 durable turn，绝不重发原 prompt；重放的 `flow_patch` / `host_tool` 按 `toolCallId` 去重，续读连接再次中断只用 `afterEventId` 接续。助手正文改为终态验证后再交给前端。新增无付费集成回归，覆盖单次原请求、断流续接、重复补丁不重复执行、后续 `add/connect/run` 补齐和内部诊断不外显。

- 2026-08-23：修复导演台全景背景无法与地面网格对齐。场景新增 `skyboxPitch` 地平线/底部校准，工具栏和场景属性均可在 -45°..45° 调整；环境穹顶改为跟随每次实际 render camera，使导演视口、当前机位与离屏截图保持一致。约 2:1 图片继续按等距全景渲染，普通横图明确只做环幕适配，不再把视觉背景误称为真实地面几何。

- 2026-08-22：修复 Tanva 桌面端关闭后仍留在 macOS Dock/后台的问题。主窗口关闭、窗口 IPC 和系统退出现统一清理本机连接器并在有界超时后结束 Electron 主进程；网页继续保留 `beforeunload` 离站保护，Electron 依赖项目自动保存，明确退出时由 Main 放行 unload，不再让不可见的 macOS 提示卡住无窗口进程。同时新增重复退出去重、清理超时回归，并将退出生命周期模块加入 Electron 打包白名单。

- 2026-08-21：新建 Office 文件从 Tanva 固定模板切换为小T原生 Skill。PPT/PPTX 使用 `pptx-generator`，Excel/XLSX 使用 `minimax-xlsx`，在小T工作区生成并校验真实文件后通过 `present_file` 上传；OpenAI facade 将文件投影成 `artifact` 卡，消息与右侧文件工作台都可直接下载原始 PPTX/XLSX。桌面能力清单移除 `create_presentation` / `create_spreadsheet` 模板入口，仅保留已有 HTML 演示节点的编辑兼容路径，避免再次出现永远相同的三页黑底占位稿。

- 2026-08-21：桌面小T生图链路去重并收紧预览尺寸。同一回合同时返回旧版直接生图工具与画布生成节点时只执行画布节点，旧版工具仅在没有可执行画布生图节点时回退，避免重复生成和双重扣费；聊天图片改为 `128px` 紧凑缩略图，点击继续在右侧预览；Electron 画布工具栏恢复唯一的普通/稳定线路切换入口。

- 2026-08-21：修复小T把生成节点添加到画布后停在“等待生成”却仍判定任务完成。宿主现在把本轮新增、具有单一图片或视频资产输出的节点登记为待执行交付；若小T漏发 `runNode`，会在新增与连线全部落地后自动补齐一次，并以真实远程资产 URL 验收。明确只搭工作流时使用结构化 `data.deferExecution=true`，不依赖用户文案关键词，也不会重复运行已经执行过的节点。同步修复 Gemini 3 Pro / 3.1 Flash 图片通道错误发送 `output_format=png` 导致 new-api 400：这两个 URL-only 模型改用 `response_format=url`，其他图片模型继续保留原输出格式。

- 2026-08-21：桌面图片查看与画布导航进一步对齐 Codex。Electron 中点击聊天图片不再打开全屏模态框，而是激活无最大化入口的 `tanva.media-preview` 右侧工具面，保留任务侧栏和当前会话，并支持原图下载及多图切换；网页端继续使用原预览。Flow 节点 MiniMap 改为常驻能力，在低细节、拖动、缩放和大图交互期间也不卸载。

- 2026-08-21：修复 Electron 文件交付操作与小T宿主挂起尾帧稳定性。消息复制改由 Electron 主进程系统剪贴板承接，并提供成功/失败反馈；PPT、Excel、普通文档在消息卡和文件工作台均可直接下载，演示文稿卡持久化完整 deck，关闭画布或重启后仍可导出 HTML/PPTX。小T收到 `xiaot_turn_suspended` 时只记录逻辑宿主交接，不再提前冒充真实 `[DONE]`；允许上游在挂起信封与真实 `[DONE]` 之间发送 usage 审计尾帧，同时继续严格拒绝真实 `[DONE]` 后的数据。

- 2026-08-21：会员购买页与管理后台的权益说明明确补充 Seedance 2.5。原有 `seedance2Access` 继续统一控制 Seedance 2.x 权益，展示文案由“Seedance 2”统一为“Seedance 2.0 / 2.5”，不新增重复权限开关。

- 2026-08-21：修复 Electron 右侧画布已收到小T节点补丁却视觉空白。经真实桌面运行确认，节点数据与 Prompt 内容已经写入当前项目，但插件面板挂载竞态使 React Flow 的 ResizeObserver 未及时回写尺寸，节点外壳长期停在 `visibility: hidden`。所有从添加面板和小T `flow_patch` 创建的节点现在同步写入 `initialWidth/initialHeight`，首帧即可见，后续仍由真实测量尺寸接管。

- 2026-08-21：修复小T无法可靠操作当前选中项目画布。桌面 Work 会话在采集快照和执行补丁前硬绑定所属 `projectId`，只接受该项目完成水合后的快照；建节点、连线、运行事件均携带并校验项目身份，切换画布后旧队列不会落入新项目。同步修复 GPT Image 2/Nano2 节点“面板已有预设提示词，运行仍报缺少提示词”：新节点自动外置为 `textPrompt → 生成节点`，历史节点可直接消费 `presetPrompt` 重跑。浏览器验收新增当前项目接收、异项目拒绝断言。

- 2026-08-21：修复桌面顶栏画布开关在窄线程区被压成两行，以及小T执行中手动隐藏画布后又被后续 `flow_patch` 自动顶开。开关固定为单行“画布 / 隐藏”，收紧顶栏项目选择宽度；新增本轮自动唤起抑制，用户手动隐藏优先，直到主动打开、切换会话或发送下一条指令才解除。

- 2026-08-21：完成一轮本机 Codex 桌面运行时逐项对齐。项目行只展开/收起，常驻 `+` 可直接创建并绑定项目会话；Work、Chat、项目目录均可折叠。新增项目/会话置顶、会话重命名/移动/归档/恢复/删除、菜单失焦互斥、搜索上下选择、`⌘B` 侧栏显隐及宽度持久化；文件工作台补齐 PPT 逐页缩略图、大页预览和 HTML/PPTX 导出。完整矩阵记录于 `frontend/docs/desktop/04-Codex交互对齐清单.md`。

- 2026-08-21：补齐 Codex 项目直接发起任务入口。每个项目行常驻显示 `+`，点击后原子完成“创建全局桌面会话 → 绑定项目 → 展开 Work/项目 → 打开项目上下文 → 切换新任务”；`WORK` 标题右侧 `+` 继续只负责创建项目，避免入口职责混淆。浏览器与打包应用验收覆盖从项目创建任务、移动回 Chat 后继续留存及测试任务清理。

- 2026-08-21：桌面侧栏交互进一步按 Codex 状态机收口。Work 一级目录与所有项目二级目录均可折叠并持久化；点击项目行或箭头可展开/收起，任务拖入时自动展开 Work 和目标项目。修复拖入项目后任务消失：Electron 任务会话改为全局本地任务存储，项目画布加载不再通过 `Project.content.aiChatSessions` 重置桌面任务。项目/任务/扩展/账号弹层补齐点击外部、窗口失焦与 Escape 关闭，同层菜单互斥；重命名失焦保存，空的新建项目输入失焦取消。浏览器验收新增真实拖入后留存、Work/项目两级折叠和弹层失焦关闭断言。

- 2026-08-21：补齐 Codex 式桌面项目管理。`WORK` 标题右侧新增唯一项目创建入口，项目行新增持久化展开/收起和唯一 `…` 管理菜单，支持重命名、二次确认删除；删除项目会将绑定任务迁回 Chat。桌面端移除“无项目自动创建”和“删除最后项目自动补建未命名项目”的网页遗留副作用，点击 Work 且尚无项目时改为复用同一显式创建框。新增项目上下文清理与折叠状态回归测试。

- 2026-08-21：桌面登录改为长期设备会话。Electron 使用系统 `safeStorage` 加密保存 access/refresh token，首次升级自动迁移并删除旧 localStorage 明文；应用挂载前恢复登录态，弱网先进入本地桌面再后台按 JWT 真实签发时间续期。后端刷新令牌由“只校验账号最新 token”改为匹配当前设备实际提交的 token，刷新和退出只轮换/撤销本会话，网页登录或其他设备登录不再把桌面误顶下线。

- 2026-08-21：修复桌面端快速展开/收起画布时的 Paper.js 生命周期竞态。画布销毁会取消所有迟到的缩放、布局与尺寸回调，并只清理本次挂载对应的 Project/View，避免旧回调向已释放视图写入 `matrix` 导致错乱或白屏；浏览器验收新增文件工作台截图并重新通过全链路切换检查。

- 2026-08-21：桌面任务增加 `Work / Chat` 归属。新任务默认 Chat；任务可拖入项目成为 Work，也可拖回 Chat；只有 Work 展示项目选择与画布入口。左下角账号区新增个人/团队、余额和团队切换，切换后同步项目与计费上下文。

- 2026-08-21：新增 `tanva.artifacts` 文件工作台。PPT 生成后进入独立文件交付面并可回到画布编辑；新增 `create_spreadsheet`，支持多工作表预览和有效 XLSX 导出，不要求画布承载 Excel。

- 2026-08-21：真实复现小T facade 返回 `402 team_insufficient_credits`。这是 new-api 模型渠道额度，与左下角 Tanva 个人/团队积分不是同一本账。前端与后端现在都在 Luna、Terra、DeepSeek 可用线路间去重回退，任一线路成功即正常交付并只扣 Tanva 固定对话积分；全部渠道不可用时明确提示“与你的 Tanva 积分余额无关”，不再误导用户充值或二次包装成“上游回合以错误终态结束”。

- 2026-08-21：收口 Electron 画布集成态。当前任务顶栏新增唯一“画布 / 收起画布”开关；精确“打开/收起画布”对话命令改为本地宿主动作，不请求小T上游。Canvas 新增 `embeddedDesktop`，隐藏网页项目头、账号/积分导航、Focus 全局模式和第二套小T，并把工具栏、图层、素材、评论与缩放约束在右侧插件容器，避免覆盖任务边栏。前后端同时识别 TapCanvas 的 `xiaot_turn_suspended + host_execution_required/root_physical_execution_budget_exhausted` 为画布命令交接而非错误，继续等待真实节点/资产证据；错误展示改为解析完整上游信封，不再把结构化错误截成 `{`。所有内置 public 图片/视频/模型引用统一经桌面相对资源解析，修复 Logo 与小T头像重复裂图；浏览器验收新增手动开关、本地命令和嵌入边界检查。

- 2026-08-21：修复 Tanva Electron 安装包启动后纯白屏。根因是 Vite 生产 HTML 使用 `/assets/...` 根绝对路径，而打包应用通过 `file://` 加载，导致 JS/CSS 指向磁盘根目录；桌面构建现使用独立 `VITE_DESKTOP_BUILD=1` 相对资源基址，Electron 路由切换为 Hash Router，并停止在桌面环境注册网站 Service Worker。新增打包前资源路径断言、Renderer 加载/控制台诊断和“React 根节点有真实内容 + 5 个连接器 IPC”的加强冒烟，避免空 `#root` 再次误报成功；macOS arm64 App/DMG/ZIP 已重建并通过打包应用冒烟。

- 2026-08-21：完成 Tanva 桌面版第一轮产品与交互设计。v2 原型加入“一个功能只有一个唯一入口”的硬约束；v3 恢复 Tanva 几何蓝色品牌、纯白/Premium Black 画布、轻量液态玻璃、小T彩雾任务光环与既有 React Flow 节点；v4 进一步把整体框架纠正为 Codex 式“任务边栏 + 当前小T任务线程 + 可开合侧面工具面”，Tanva 画布对应 Codex 的 Browser panel，由小T在当前任务中调用，支持侧栏展开、最大化、恢复与关闭，不再设置“小T / 项目 / 任务 / 扩展”图标轨或“对话 / 协作 / 画布”三态切换器。JZXZ 继续作为首批文档、知识库/RAG、检索、MCP 与本地任务能力包；原型统一通过 TapCanvasPro 自有 `gpt-image-2` 链路生成。

- 2026-08-20：小T新增浏览器内演示文稿宿主工具 `create_presentation` / `edit_presentation`。用户要求 PPT、幻灯片、提案或建筑设计汇报时，小T会创建/定位 `htmlPpt` 节点，连接当前选中素材和消息附件，等待节点真实生成回执后在聊天中返回演示文稿成品卡；卡片支持打开画布、下载 HTML 和高保真 PPTX。默认新增 Tanva Studio 黑白设计系统，建筑模式明确禁止虚构面积、法规、结构、造价等工程事实，并要求优先展示图纸证据、体量、功能流线、气候与材料逻辑。整套改写按最多 3 页一批生成并校验精确页数，全部批次成功后原子提交；渠道不可用/503 时自动尝试兼容文本模型。PPTX 导出按需加载 MIT 开源 `PptxGenJS` + `html-to-image`，将固定设计画布逐页栅格化封装，优先保证浏览器预览与 PowerPoint 视觉一致。

- 2026-08-19：修复“参考图1/图2生成展示图”被“参考”一词误判为联网案例研究、继而发送已废弃 `web_search_preview` 并报 400。带图片请求现在先进入图片编辑/融合链路；前端不再用关键词自动打开联网，显式联网文本请求硬切 new-api `/v1/responses` + `web_search`，`thinking_level` 转为 `reasoning.effort`。删除联网失败后偷偷移除搜索的重试，失败会明确返回；新增礼盒参考图分流与 new-api payload 的无付费回归验证。

- 2026-08-19：修复 Prompt Optimizer 的 Terra 请求固定在 25 秒被前端误杀。三模型优化请求现允许单次等待 120 秒，并把该时限传入真实文本请求的 `AbortController` 与认证请求层；删除旧的 Promise 外层假超时及自动重试，避免界面已报错但底层请求仍运行、随后重试造成重复上游调用或重复计费。

- 2026-08-19：修复“小T只问你好也很慢”和每轮无条件上传完整画布的问题。纯问候由 Tanva 本地即时回复，不再启动上游代理、消耗 token 或扣对话积分；其他回合初始上下文改为画布节点计数/类型摘要，只附带当前选中节点及由请求明确命中的少量节点，单次最多 8 个，`data:`/`blob:`/超长字段会被剔除。40KB 完整能力清单压缩为节点执行结构，去掉长篇用途说明；后端新增受限画布查询器，限定 `summary/selected/ids/neighbors/search` 五种局部查询和 12 节点/24 连线硬上限。提示词优化 facade 每次使用独立临时会话，固定 `chat` 模式并禁用代理工具，避免继承小T画布、记忆或历史工具回合。

- 2026-08-19：小T大脑收口为 GPT-5.6 Luna、GPT-5.6 Terra、DeepSeek V4 Flash 三种 facade，默认 Luna，旧 5.4/5.5 偏好自动迁移。Flow Prompt Optimizer 与 AI Chat 提示词扩写面板同步开放三模型选择，Flow 节点恢复紧凑胶囊点击切换，节点标签、报价和运行请求读取同一产品模型；后端按 `prompt_optimize` 白名单强制走 new-api，并在最后一跳转换为对应 `xiaot-agent-*` 门面，复用小T已配置的大脑渠道，避免裸 Luna/Terra/DeepSeek 没有 ability 的 503。新增前后端无付费回归与覆盖 `default/auto/vip/svip` 的小T facade 补丁 `001-xiaot-luna-terra-deepseek-models.sql`。

- 2026-08-18：补齐托管模型单独下线到 Flow 型号菜单的闭环。Seedance 1.5 Pro（`seedance-1.5`）与 2.x（`seedance-2.0`）不再共享 `supportedModels` 归属；关闭 1.5 只移除其独立节点并把统一 Seedance 菜单中的 1.5 标为“已下线”，不影响 2.0/2.5/Fast。修复禁用键被清空后节点误通过可见性过滤的问题；历史节点不再自动切换型号，使用最新运行时配置展示状态并禁用 Run。
- 2026-08-17：新增节点模型“用户消费运营”配置。厂商 `pricing.v2.consumerPolicies` 可选择整条节点线路，或按型号、分辨率等规格配置限时折扣/单独禁用；折扣只改变 Tanva 最终扣减积分，不修改刊例价格、上游成本和请求参数，开始时间包含、结束时间不包含，到期自动恢复刊例积分。Seedance 2.5 1080P 于 `2026-08-14 14:00` 至 `2026-09-17 14:00`（Asia/Taipei）按刊例积分 `72%` 计费：5 秒刊例 `2813` 积分按精确金额折算后实扣 `2025`；4K 暂停开放，Flow 显示“暂未开放”且后端同步拦截。后台管理新增策略范围、优先级、折扣、禁用文案和时间窗编辑器。

- 2026-08-17：Seedance 2.5 补齐 1080P / 4K。Flow 选择器、后端提交守卫、管理端定价模板与 new-api catalog 统一开放 `480P/720P/1080P/4K`；新增高分辨率线性计费规则，继续按标准 Seedance 2.0 同规格当前商业单价 `×1.5`：1080P=`5.625 元/秒（562.5 积分/秒）`，4K=`11.25 元/秒（1125 积分/秒）`。任务总积分仍在完整时长价格计算后统一向上取整，2.5 仍不参与 `SEEDANCE20_FREE`。

- 2026-08-15：根治 Tanva 小T简单任务空转到物理 token 预算并误显示“已完成”。TapCanvas 上游把 `referenceResolution` 改为与运行时一致的判别式 JSON Schema，向模型分别公开 gpt-5.4 的 272,000 最大上下文、258,400 有效窗口、64,000 任务工作集与 120,000 物理累计预算，并在模型调用前预留 token；OpenAI facade 不再把物理窗口暂停包装成正文 + `finish_reason=stop`，而是返回显式 `xiaot_turn_suspended`。Tanva 后端只接受匹配交付通道的 `finish_reason` + `[DONE]` + 非空交付，前端必须收到 `done` 且无 `error` 才能进入完成态；上游会话键硬切 `xiaot-v2:`，隔离旧会话中重复失败的工具历史而不删除数据。

- 2026-08-12：修复管理后台白名单权益保存误报“至少选择一项白名单权益”。统一白名单提交接口现在显式使用 `application/json`，NestJS 可正确解析已开启的“去水印 / 最高档年卡权益 / 充值到账 120%”开关，不再把非空选择误判为空。

- 2026-08-12：修复小T生图只显示“持久异步执行器受理”或“任务已完成”却不向 Tanvas 交付节点的问题。TapCanvas 宿主模式现在把原始、已校验的 `flow_patch` 参数交给 OpenAI facade，投影失败显式返回 `host_flow_patch_projection_failed`，不再静默丢命令并生成空 `stop`。Tanva 后端把 `[DONE]` 与业务交付分离：正文、patch、宿主工具、UI 卡全部为空或 tool-call JSON 截断时 run 失败且不扣成功回合积分；前端继续串行等待 `addNode → connectEdge → runNode` 与真实 HTTP(S) 资产，并新增空交付校验，禁止用传输完成冒充用户任务完成。

- Flow/Credits/Image Pricing：按两张 Tanvas 对照表将普通与腾讯尊享图片线路统一切到 1.5 倍积分定价。普通 Fast/Pro/Nano Banana 2 分别为 `20`、`60/70/85`、`40/40/50/70`；尊享分别为 `40`、`130/130/240`、`45/65/100/155`。GPT Image 2 普通保持 `20/30/40`，尊享 Low/Medium/High 调整为 `30/40/50`、`60/120/190`、`230/460/760`，参考图仍为 `10/张`。生成、编辑、融合、preview、实际预扣、节点兜底和后台默认目录同步。极速线路入口暂停开放，preferences v7 与图片请求边界把历史 `ultra/beqlee` 迁回普通线路；新增 `verify:image-pricing` 覆盖全部规格。

- Payment/Credits/Whitelist：个人积分充值取消最高档年卡 `8 折`，所有用户价格不变；普通用户到账 `100%`，仅有效最高档年卡会员及白名单中显式开启“充值到账 120%”权益的用户额外获赠 `20%` 永久积分。个人档位调整为 `25 / 50 / 100 / 500 / 1000 / 5000` 元并删除 `200` 元档。创建订单时固化资格、基础/赠送/总积分，付款后将赠送部分写入永久 gift 批次；历史订单不追溯。原水印白名单抽象为统一白名单，可独立配置“去水印 / 最高档年卡权益 / 充值到账 120%”Tag；最高年卡权益白名单不创建订阅、不触发会员周期积分到账。

- Flow/Backend/new-api/Seedance 2.5：接入方舟 `omni_reference_task_type`。单视频“多模态参考 / 视频编辑 / 视频延长”分别前置引导为 `reference/edit/extend`；编辑固定 `ratio=adaptive,duration=-1` 且输入视频校验 4–30 秒，延长固定 `ratio=adaptive`，纯文生与首尾帧不误传。Tanva DTO、计费审计、直连/V2 Ark 请求、new-api 统一请求与 Doubao adapter 全链路透传并重复校验；节点补充任务一致的提示词写法。编辑与延长均保持既有商业口径：`billingDurationSec = inputVideoDurationSec + outputDurationSec`，其中编辑输出时长跟随输入视频。

- Flow/Runtime/Video：修复开启浏览器网页翻译后删减 Prompt 会让整张工作流显示“加载失败”的问题。Flow 动态区域及 Prompt Portal 禁止第三方 DOM 翻译，所有自定义节点增加节点级错误边界，单节点异常只在局部展示并上报节点上下文。视频任务来源补充 `files.toapis.com` 服务端白名单并逐跳校验重定向，查询成功后强制转存 Tanva OSS；前端检测到已托管 URL 时直接复用，避免浏览器跨域下载和重复上传。

- Runtime Stability/Flow：React `RuntimeErrorBoundary` 捕获的渲染异常现在以 `react-render-error` 上报 `/api/telemetry/frontend-error`，携带 JS stack、React component stack、边界、用户/项目、内容版本、Flow 节点/边数量与水合/缓存状态；后端直接写入结构化 PM2 error 日志并限制超长载荷，此入口不依赖已卸载的 OpenObserve。工作流边界随项目/内容版本变化自动复位，避免一次错误后永久停在白屏 fallback。Flow 节点报价新增共享请求池：完全相同的 `/api/credits/preview` 共用 in-flight 请求并缓存成功结果 60 秒，不同报价最多并发 6 个、12 秒超时、失败不缓存，消除大项目水合时的百级报价请求风暴且不改变后端权威价格。

- Flow/Credits/GPT Image 2：修复 new-api 腾讯图片适配器从错误的 `Extra.quality` 取值并按 2K/4K 自动抬升质量的问题；`auto + 4K` 现在保持 `image2_low + Resolution=4K`，medium/high 也只由 quality 决定。APIMart 补齐正式图片字段透传，腾讯渠道显式拒绝不支持的 `n>1`，网关计量识别 `resolution` 并按 GPT Image 2 的 1K/2K/4K 固定价格比例计算。Tanva 同步生图补齐质量、背景、审核、压缩、蒙版和官方回退参数；画布同步修正 GPT 尊享质量矩阵、文本节点、Seed 3D、Audio Studio、Sora/Seedream 兜底，并让视频分析的报价线路与实际请求保持一致。Banana `ultra/beqlee` 极速线路现在也会由两个图片请求封装完整保留，报价与执行不再分叉，极速兜底矩阵同步后端当前价格。GPT Image 2 尊享模式新增每张参考图 `10` 积分附加费，前端 preview、同步/异步实际预扣、节点说明和流水审计统一使用实际参考图数量。

- Flow/Video VOD capabilities：统一移除 Vidu 错峰入口并在预估、提交、Tencent `OutputConfig` 三层强制正常模式；修复 Vidu 单图带提示词被误判为参考生、Q3/Q3-Pro 版本与计价不一致的问题，新增文生/首帧/首尾帧/参考四档输入模式与最多 7 张参考图。Kling 2.6/3.0/Omni 现在保留首帧、尾帧、参考图角色，2.6 首尾帧按实际无声能力计费，普通 3.0 禁止误发参考视频，Omni 参考视频禁止 4K。Hailuo H3 增加后端媒体上限兜底与原生音频开关。新增正常价迁移：Kling 3.0 4K 无声/有声均为 3 元/秒，Vidu Q3/Q3-Pro 补齐正常价 2K/4K 规则并移除错峰规则。

- Flow/Video VOD routing：修复本地 new-api type=67 渠道缺少 `vip` abilities 导致 `kling-v3-omni` 在 distributor 阶段返回 503；六个 VOD-only 业务模型现在同时覆盖 `default`、`auto`、`vip`。同步校正 Kling 3.0-Omni 无参考 4K 价格，无声/有声均按腾讯 VOD 刊例价 `3 元/秒 = 300 积分/秒`，3 秒预览为 900 积分。

- Flow/Video VOD routing：当前画布启用的 Kling 2.6、Kling 3.0、Kling 3.0 Omni、Vidu Q2/Q3 与 Hailuo H3 收敛为 Tencent VOD 单线路。新建及历史节点都会自愈为 VOD；Backend 使用 `NEW_API_KEY_VIP` 经 new-api type 67 创建/轮询并保留具体 Vidu 子型号、参考媒体、声音和分镜参数；网关部署补丁禁用这些业务模型 ID 的非 VOD abilities。Seedance、Wan、HappyHorse 不变。

- Payment UX: “自定义积分充值”仅对超级管理员（`role = admin`）展示；普通用户和普通管理员继续使用固定档位，后端同步拒绝非超级管理员提交非固定档位订单。

- Membership purchase UX: 当前套餐及非升级目标的购买按钮置灰；只有当前可售最高档年卡的生效会员购买独立积分充值包时享 8 折，最高档年卡的标题说明与权益列表均明确展示该权益，充值区对未开通用户展示“年费旗舰会员享受 8 折”、对已生效用户展示“当前已享年费旗舰会员 8 折”；后端统一判定资格、报价、校验和落单，月卡和其他年卡均按充值原价购买，套餐订阅价格不参与该充值折扣。

- Admin/API statistics: added a dedicated `MINIMAX H3 VIDEO` model-node filter for `hailuo` / `hailuo-h3` usage records, and updated the Seedance filter label to explicitly include Seedance 2.5.
- Membership: 下架所有旧套餐（包括历史重复项与一次性到账年卡），可售目录收敛为 6 个 `2026-08-v2` 套餐。三档年卡均带 `creditIssuanceMode="yearly_monthly_installments"`，服务端按 12 期发放，已有订阅/订单仍保留原套餐行与快照以保证历史结算不变。
- Membership: 支付页套餐接口额外按 `metadata.priceVersion="2026-08-v2"` 过滤可售记录；月付/年付切换分别只显示对应的三档新版套餐，即使个别环境尚未清除旧 active 数据也不会误展示。
- Membership: 修复管理员“立即变更用户套餐”绕过年卡首期计算、误发全年积分的问题。新版分期年卡现在只发第 1 期并记录期号；已被旧后台路径一次性发放的年卡会被月度刷新任务识别为历史一次性发放，不再继续补发。
- Membership: 管理端套餐列表改为复用用户购买页的当前可售目录；后台不再允许新建、编辑或启停独立套餐，管理员仅可为具体用户切换同一套套餐或调整会员时长。
- Membership: 年卡升级抵扣改为校验当前订阅周期的实际积分流水。只有存在带 `annualInstallmentIndex` 的分期首期记录才可能按未发放期数折价；修复前被后台路径一次性发完全年额度的“新版快照”订阅不再错误获得年费剩余价值抵扣。
- Membership: 覆盖式升级不再按“剩余天数”给套餐现金抵扣，而是只按当前有效期内尚未实际发放的年卡期数折价。月卡、旧年卡、一次性发放异常年卡以及被手工缩短后已无未来发放期的年卡均不产生抵扣。
- Membership: 管理员用户会员抽屉将“调整天数”明确为“增减有效期（天）”，并说明正数/负数均在当前到期日基础上计算，避免将 `30` 误认为“设置总有效期为 30 天”。
- Membership: 增加受管理员权限保护的“手动发放年费下一期”入口，按当前订阅周期和期号幂等选择未发放的下一期并记录 `issuedEarlyByAdmin`，用于人工补发与验收，不会被定时任务重复发放。
- Membership: 用户会员操作抽屉新增年费分期清单与“手动发放下一期”按钮；立即到期会将当前订阅剩余待发期索引写入快照作废审计，并停止后续发放。
- Membership/Admin API: 修复“手动发放下一期”这一无 body POST 在携带 `Content-Type: application/json` 时被 Fastify 的空 JSON 解析拦截、再被全局异常过滤器误报为 500 的问题。前端不再发送无意义的 JSON header；后端将空 JSON 规范为 `{}`，并保留 Fastify 原始 4xx 状态。

- 异步视频任务的全局历史写入收口到后端：Seedance/new-api 后台补偿确认成功时会按 `taskId` 幂等写入用户全局历史；Sora 2 后端异步任务完成时同样写入。即使浏览器关闭、刷新或前端进程丢失，完成的视频仍可从“全局历史”找到。

- Flow/Prompt：编辑、删除文本或 `@` 引用时，统一规范化从持久化节点数据、工作流候选和个人库候选读出的字符串/数组；异常或旧格式数据会安全降级为空内容，避免一次 `.map()` / `.filter()` / 字符串操作异常触发画布错误边界。
- Flow/Seedance 2.5：正式开放选择器并升级方舟上游模型至 `doubao-seedance-2-5-260628`；输出时长扩展为 4–30 秒，多模态参考能力按官方规格扩展为 30 张图片、10 条视频、10 条音频，视频/音频单条与合计时长均校验为 2–30 秒，2.5 可仅使用音频作为输入。端点悬浮提示按 2.5 显示 30/10/10 与时长上限。`seedance-2.0` 保留为内部路由键，但请求提交前会强制写入 2.5 的 Ark 快照 ID，避免旧数据库模板将实际模型降级为 2.0。新增 new-api 幂等迁移，把已有的旧 2.5 catalog/ability 升级到当前快照模型 ID；即使旧 2.5 ability 缺失，也会直接从已启用的 Ark 2.0 ability 克隆 `default` 路由。
- Flow/Seedance 2.5：取消 Tanva 侧的 5000 字符提示词拦截。前端最终 prompt、DTO 校验及后端 new-api 提交均允许完整透传；其他视频模型继续保留原有长度保护。

## 2026-08-07

- Membership/Pricing: membership upgrades now use the price snapshot saved when the current plan was opened, calculate the remaining-time value as a deduction, and immediately replace the subscription with the target plan. Existing issued credits are retained while future unissued credits stop. Historical annual plans that issued their full annual quota upfront are explicitly excluded from the deduction. New annual plans opt into monthly 1/12 quota issuance through `metadata.creditIssuanceMode="yearly_monthly_installments"`, with `metadata.priceVersion` retained for audit; the membership checkout shows the calculated upgrade payment and deduction.
- Membership/Pricing: active members can now only purchase a strictly higher tier. Same-tier renewals and lower-tier purchases are rejected by the order API before an order is created; the membership panel previews eligibility before requesting a payment QR code.

## 2026-08-04

- Backend/Seedance：新增 `newapi:` 异步视频服务端补偿器。Seedance 任务创建后的积分仍先进入 `PENDING`，服务端每分钟按持久化 taskId 查询 new-api，成功自动确认、失败自动退款；查询接口也会幂等收敛终态，并优先复用已转存的 Tanva OSS 视频地址，降低页面关闭、项目切换或前端轮询中断造成的“视频已出但画布/积分未收敛”风险。
- Frontend/Hailuo H3：端点悬浮提示改为复用 Seedance 的动态端点布局，并从 new-api 模型目录展示图片、视频、音频输入上限；当前 H3 的图片/视频上限为 9/3，前端连线与运行校验继续按该规格拦截，已保存模型规格可在目录请求失败时回退使用。
- Frontend/Hailuo H3：修复物理图片连线与 Prompt `@` 图片引用重复计数的问题；同一张图只计一次，8 张图片不再因重复计数被误判为超过 9 张上限。
- Frontend/Referral Check-In：签到成功后直接使用接口返回结果更新状态并刷新余额，移除点击后的整块面板加载态、“签到中”文案和成功确认弹窗；失败信息改为面板内提示。
- Backend/Hailuo H3：修复上游已返回 `succeeded` 但腾讯 VOD 临时 HTTP 地址未被转存、导致浏览器 CORS/混合内容失败后额度长期停在 `PENDING` 的问题。`vod-qcloud.com` 现由后端转存到 Tanva OSS，视频任务查询在 Hailuo 终态按用户与持久化 taskId 幂等确认/退款，Flow 也先结算再上传资源；资源转存失败不再阻塞额度终态。
- Backend/Hailuo H3：修复异步任务创建后立即记为 `SUCCESS` 且丢失 `apiUsageId` 导致失败任务无法退款的问题。现在按 new-api 实际积分先记 `PENDING`，持久化 `taskId` 并返回 `apiUsageId`，成功确认、失败退款和 30 分钟超时兜底统一收敛；团队任务先冻结、终态成功才扣除。
- Backend/Hailuo H3：腾讯 VOD 任务不再把参考图片、视频、音频和尾帧逐个 `PullUpload` 成 VOD `FileId`；已托管的 TOS/OSS HTTPS URL 直接以 `FileInfos[].Type=Url` / `LastFrameUrl` 提交，去掉额外上传任务与轮询等待。

## 2026-08-03

- Backend/Hailuo H3：修复 Flow 参考图以 `data:image/*;base64,...` 运行时值进入 new-api `/v1/videos`、再被 Tencent VOD 当作 `FileInfos[].Url` 导致 URL 超过 8182 字符的问题。H3 提交前统一上传参考图/首尾帧到 OSS 并只下发 HTTPS URL，内部 Tencent VOD endpoint 同时保留最终兜底；设计数据和任务持久化仍不保存内联图片。
- Backend/new-api/Hailuo H3：修复腾讯外层 `FINISH` 但嵌套 `AigcVideoTask.ErrCode=70000` 的误报成功；只有实际视频 URL 才能返回成功，失败原因完整保留 `70000/InternalError`。H3 会按图片文件内容识别并修正历史 TOS 对象的 MIME 后再提交；type=67 内层借用旧 Tencent VOD 签名代理时跳过 legacy task/log 镜像，避免一次生成出现两个渠道任务和重复记账。

## 2026-08-02

- AI Chat/小T：对话费改为每个完整成功回合固定 `2` 积分，上游 `usage.total_tokens` 只保留作审计、不再换算扣费；生图、视频、识图等小T宿主任务继续独立计费。新增 DeepSeek V4 Flash 小T专属门面与生产网关幂等补丁；小T大脑选择器、普通文本/分析模式以及 Flow Text Chat/Prompt Optimizer 的 GPT 系型号统一改用 `小T-5.4/5.5/5.6 Luna` 外显。`verify:xiaot-chat-pricing` 无付费回归门禁同时覆盖 DeepSeek 门面转发、上游返回 `4867` usage 和缺失 usage 两种情况。

## 2026-08-01

- Flow/Seedance: changed the Seedance 2.5 selector entry to a localized “Coming soon” label and disabled it for all users, with a second guard in the model-change handler; backend and historical-value compatibility remain intact.

## 2026-07-31

- Flow/Storyboard: replaced the short built-in script-to-storyboard prompt with a naturalistic fast-cut directing contract. Plain scripts may gain camera coverage without gaining plot; existing numbered/timed storyboards enter a locked refinement mode. The default table now exposes duration, 15-second beat, lighting/position, shot, dialogue, sound, notes, delivery-rate, breathing, and micro-action fields while retaining legacy analysis-field parsing. A follow-up detail-density gate now requires starting geometry, motion chain/path/speed, camera/focus, light/occlusion, end state, and sound; visible actions over one second receive at least three genuinely changing timeline segments.
- Flow/Seedance: added Seedance 2.5 to the shared Seedance selector, preserving `seedanceModel=seedance-2.5` through request assembly and restricting the node to 480P/720P with automatic fallback from stale unsupported resolutions.
- Backend/Seedance: routed 2.5 to the exact Ark model ID `doubao-seedance-2-5`, reused the Seedance 2.x temporary asset, reference-media validation, polling, and total processed-duration billing paths, and added a server-side 480P/720P guard.
- Credits: added paid 2.5 linear rules at 1.5x the current standard 2.0 tier—480P `1.875 元/秒`, 720P `2.25 元/秒`—with dedicated billing labels and verification coverage. The Seedance 2.0 free-campaign switch does not zero this separate SKU.
- Gateway: registered `doubao-seedance-2-5` in the Ark Doubao adapter and model pricing catalog, documented it in OpenAPI, and added the idempotent PostgreSQL model/channel/ability patch `new-api/patches/2026-07-31/001-add-doubao-seedance-2-5.sql`.

## 2026-07-30

- Backend/new-api: completed the Wan2.6, Wan2.7 I2V, and HappyHorse migration from direct DashScope calls to new-api `/v1/videos`. Existing `/api/ai/dashscope/*` compatibility URLs remain stable, new tasks use `newapi:` IDs, and Tanva no longer requires `DASHSCOPE_API_KEY`; the upstream credential belongs only to a type-17 Ali channel in new-api.
- Gateway: expanded the Ali task adapter and managed model catalog for four official Wan request shapes and four HappyHorse models, preserving `media[]`, `reference_video_urls`, `ratio`, and `shot_type`. Added canonical routing, video pricing, an idempotent PostgreSQL patch, Go adapter tests, and a no-cost backend routing verifier.
- Admin/Flow metadata: Wan and HappyHorse managed vendors now identify as `new_api` / `new-api` while retaining existing per-second pricing and the ultimate `dashscope.aliyuncs.com` upstream marker. Async credit settlement behavior and Wan2.6 T2V/R2V synchronous compatibility are unchanged.
- Backend/Video Analysis: restored full Gemini video understanding for files up to 15MB. `/api/ai/analyze-video` now sends runtime-only `file.file_data=data:video/*;base64,...` through new-api, preserving motion/audio context while keeping project/task persistence URL-only; oversized videos retain the remote-frame fallback. Legacy Gemini 3 preview model names map to the currently available Gemini 3.5 Flash / 3.1 Pro routes.
- Backend/Seedance 2.0: reference video and audio inputs now join each request's temporary Ark asset group as `Video` and `Audio` assets. The submitted SD2 request uses their `asset://` URIs alongside image assets, the new-api Doubao adapter preserves them as `reference_video` / `reference_audio`, and the existing task-terminal cleanup removes the whole group.
- Backend/Video Analysis: frame-based video analysis now uploads extracted JPEG buffers to temporary OSS URLs before new-api image analysis, then cleans up the remote frames. This keeps base64/blob out of the multimodal analysis request and fixes the remote-reference validation failure.
- Backend/Seedance 2.0: server-side reference-media validation now reports video/audio counts and durations before Ark upload (up to 3 videos at 2–15s each, and up to 3 audio clips at 2–5s each). Ark asset errors now use media-aware copy instead of incorrectly describing all failures as image-size issues.

- 2026-07-25：小T创建 Seedance 2.0 / Seed 2.0 视频节点时，未显式指定生成模式现在默认使用“全能参考”（`reference_images`），仍保留用户明确指定的首帧、首尾帧和智能多帧意图。
- 2026-07-25：AI 对话框恢复“小T Beta / 图片编辑·Auto”入口切换；默认使用原图片编辑与 Auto 逻辑，用户主动选择后才进入小T Beta，并持久化后续选择。统一生成设置在两种模式下均可选择图片规格。
- 2026-07-24：AI Chat 将小T大脑、图片/视频模型、图片比例/尺寸、视频比例/时长、图片数量和风格锚定合并为一个“设置”弹窗，复用原风格入口并移除重复的独立控件。
- 2026-07-24：小T大脑统一为三档产品命名：Fast=GPT-5.4、Pro=GPT-5.5、Ultra=GPT-5.6 Luna；前后端白名单、选择器文案和生产 facade 映射同步更新。
- 2026-07-24：图片识别统一切到 Gemini 三档并只传远程 URL；小T即使使用 `gpt-5.6-luna` 大脑，也通过 `analyze_image` 宿主工具调用 Gemini。删除 Luna 下载图片并转 base64 的兼容分支，Image Chat 与小T分析前会先上传所有临时图片，后端拒绝内联图片。
- 2026-07-24：非小T高级文本能力从网关不存在的裸 `gpt-5.6` 改为 `gpt-5.6-luna`，覆盖 HTML PPT、Paper.js、图像转矢量和普通 Agent 研究；路由验证与积分模型识别同步更新。图像分析随后独立统一到 Gemini 三档。
- 2026-07-24：小T单轨恢复图片比例/尺寸与视频比例/时长四项生成偏好，并随每轮 capability manifest 传给小T；上传图片、PDF、文档入口继续保留。
- 2026-07-24：移除 AI Chat 的小T开关，小T成为固定单轨入口；preferences 升级到 v5 并忽略历史关闭偏好。旧能力统一通过小T `host_tool` 调用，不再允许用户切换回双轨模式。
- 2026-07-24：小T单轨补齐宿主工具协议 `host_tool`，把旧 AI Chat 的“只出图”和“案例搜索”注册为小T能力。请求始终先由小T判断，宿主在当前消息内复用原生生图或案例检索链路，不再前置分流。
- 2026-07-24：AI Chat 的小T画布智能体模式面向全量用户默认开启；preferences 升级到 v4，旧用户在缺少显式偏好时自动启用，同时持久化用户后续主动开关的选择。
- 2026-07-24：普通 AI Chat 的生图对话迁移到小T。手动生成直接进入小T；Auto 工具选择命中 `generateImage` 后复用已创建消息转交小T，由当前小T大脑整理提示词、选择图片模型并创建/运行画布节点，不再调用旧的 `generateImage` 直连流程。
- 2026-07-24：小T内容安全改为完全依赖 `xiaot-agent` 渠道自身判断。移除 Tanvas 前端关键词/姓名拦截与输出替换、后端 AI Guard、Agent 本地拒答和额外安全 system prompt；Tanvas 只原样调用小T，避免重复风控和策略口径不一致。
- 2026-07-23：Seedance 2.0 普通参考图改为每次生成重新审核。后端为每次任务创建隔离的 Ark 一次性素材组，忽略旧项目普通 `volcAssetId`，任务终态后删除；同步失败立即回收，服务重启或未轮询遗留组由数据库记录每小时兜底清理。刚创建的句柄若异常 not found，会在同一计费请求内删组、重审并重试一次。前端移除连线预审核、Run 前缓存复用和误导性的手动审核按钮；活体认证句柄作为用户授权凭据保留，失效时明确要求重新认证。
- 2026-07-23：Canvas/Flow 图片正式资产改为“先上传、后创建”，文件选择、粘贴、拖放、快速生成及外部图片不再以本地 base64/blob 或未托管外链兜底。AI 生图、编辑、融合与高清放大统一在前端提交边界上传当前渲染输入；后端 Controller、BullMQ 入队服务和 `NewApiProvider` 逐层只接受 HTTP(S) 图片 URL，阻止内联图片进入任务 `requestData`、Redis 或 new-api `image_urls`。
- 2026-07-23：小T大脑改为 GPT-5.4 / GPT-5.5 两档并默认 GPT-5.4；生图数量以底部 `1/2/4/8` 倍数为唯一权威，通过结构化 manifest 传递并在宿主执行层拦截额外图片、prompt、连线和运行任务。`gptImage2` manifest 显式声明单图片输出，使异步 `runNode` 可被 facade 按图片交付证据验收。小T新增节点自动复用一键整理并聚焦首个生图节点；一键整理改为优先使用持久化 `boxW/boxH`，修复放大图片节点相互覆盖。
- 2026-07-23：修复 Safari 15.6 调用小T后白屏：`remark-gfm` 的自动链接解析器会在渲染回复时动态创建后行断言正则，旧 Safari 抛出 `Invalid regular expression: invalid group specifier name`。前端现按正则能力启用 GFM，旧浏览器回退到基础 Markdown；同时为小T对话、Flow 画布和应用根节点增加分级错误边界，局部回复/节点异常不再卸载整页。
- 2026-07-22：撤销 Tanva 后端直连 tc-api 的 GPT 硬路由，普通对话、Flow Text Chat、提示词优化、工具选择、PDF 分析、HTML PPT、Paper.js 与普通 Agent 文本现统一使用 `NEW_API_BASE_URL` / `NEW_API_KEY` 调用 new-api `/v1/chat/completions`，tc-api 地址和 `tc_sk` 仅由 new-api 渠道集中管理。积分 provider、API usage channel 与成功 metadata 同步更正为 `new-api`；AI 对话框外显 `new-api · GPT-5.4/5.6`，Text Chat 与 Prompt Optimizer 外显实际 `GPT-5.4`。新增反向 mock 门禁，确保存在 tc-api key 也不会绕过 new-api；图片分析现由后续 Gemini 专用链路负责。
- 2026-07-21：非小T AI 对话硬切 tc-api GPT 路由：普通文字对话、Flow Text Chat、提示词优化、工具选择与 PDF 分析统一使用 `gpt-5.4`；图像理解、HTML PPT、Paper.js、图像转矢量和普通 Agent 规划/研究统一使用 `gpt-5.6`。移除活动链路中的 `gemini-3.5-flash` / `gpt-5.4-mini` 与误导性的旧文本模型选择，视频分析继续走 Gemini、小T继续走专属 GPT-5.6 facade。后端新增独立 tc-api base URL/key、缺 key 显式失败与 mock 路由验证，积分展示元数据同步标记为 tc-api，现有 Tanva 固定积分价格保持不变。
- 2026-07-21：修复 Flow 视频输入节点上传/加载视频后未持久化真实 `duration`，导致连接 Seedance 2.0/Fast/Mini 时试算始终只按输出时长显示固定积分的问题。视频输入节点现在在本地上传阶段读取媒体时长，并在已有远程视频元数据加载后自动补齐或校正；Seedance 下游还会直接探测所有已连接远程成片（包括画布内生成与合成视频）的实际媒体时长，节点请求时长只作探测失败兜底。试算随总输入时长重新请求，实际生成前仍由后端 `ffprobe` 复核；后端实际预扣链路复用可测试的总时长函数，并新增 `npm run verify:seedance-billing` 门禁。
- 2026-07-21：Flow 通用视频节点的 Run 积分展示改为只消费后端 `/api/credits/preview` 试算结果；删除前端 Seedance 2.0/Fast/Mini 硬编码单价和节点配置静态兜底。模型、分辨率、输出时长及输入视频总时长仍由前端作为试算参数提交，但价格规则、最终积分和实际预扣统一由后端同一报价解析器负责；接口未返回时不展示可能过期的积分数。
- 2026-07-21：修复 Seedance 2.0 等 Flow 视频节点在提示词过长、上游同步 4xx、创建响应明确失败或缺少有效 `taskId` 时仍显示 `running` 的历史问题。前端现在先校验创建响应再注册轮询，保留并展示后端具体错误，并将英文 prompt-length 错误明确显示为“提示词过长”；提交开始及失败时原子清理旧任务、积分记录、供应商和恢复轮询字段，避免旧轮询覆盖失败态。后端既有创建失败回滚逻辑不变，未成功创建的任务不扣积分。
- 2026-07-21：ToAPIs 与 Flow 画布同步上调 Seedance 2 标准版、Fast、Mini 价格：网关倍率由进价 `x1.2` 调到 `x1.5`（`ModelRatio 37.5 -> 46.875`），画布现有单价按 `1.5/1.2` 同比例调整。两条链路均按“显式输出时长 + 所有唯一输入参考视频的真实时长”计费，例如输入 `5s`、输出 `5s` 按 `10s`；网关和画布后端都在预扣前安全探测 MP4，失败时不扣分、不提交上游。画布节点预览、个人积分和团队积分使用同一总时长口径，并补齐 Mini 的按秒价格规则（本次未操作生产数据）。
- 2026-07-20：根治 Flow 同一视频节点并发重复建任务：前端显式下发项目/节点/运行/标签页身份，后端借助积分账户行锁实施 30 分钟 PENDING 单任务闸门；命中重复后复用原 taskId，任务创建中的短暂空窗返回可轮询的 apiUsage 别名而非前端报错，并跳过个人扣费、团队预留和上游调用。视频节点立即持久化任务身份，刷新自动恢复原任务；查询中断/超时不再误退款或丢弃仍在生成的任务。
- 2026-07-20：修复 Prompt 节点缩放后连接端点丢失；`TextPromptNode` 改用 React Flow 12 的 `onResize` 几何更新路径，保留 RAF 预览与协作节流，缩放期间持续同步 handle bounds，并移除会裁剪边缘句柄的 `paint` containment。
- 2026-07-19：小T大脑从 Claude 4.8/4.7/4.6 迁移到 GPT 5.6 Sol/Terra/Luna，默认 Sol；前后端白名单与选择器同步更新，preferences v2 自动清理历史 Claude 偏好，new-api 小T渠道以专属门面名和 `model_mapping` 送达 TapCanvas facade，避免裸 GPT 名绕过小T智能体链路。
- 2026-07-19：修复导演台无全景、清空全景或全景切换瞬间 `Skybox` 把两个空 URL 误判为同一纹理，继而读取空 `state.texture/state.mode` 导致 WebGL 视口崩溃；`verify:director-panorama` 新增无全景首屏门禁，并继续覆盖图片连入、AI 生成、持久化刷新和小半径天空球渲染。
- 2026-07-19：导演台 32 个模型、纹理、glTF bin、Gaussian 地形及许可证文件完整迁移至广州 TOS `director-assets/v1/`，50,103,802 bytes 经逐文件回读 SHA-256 校验一致；运行时与 X Bot 骨骼回归页改为远程资源，移除 `frontend/public/director` 本地副本，将 `frontend/public` 从约 65 MB 降至约 17 MB。上传脚本改为只接受仓库外的显式 staging 目录，避免素材再次进入前端包。
- 2026-07-19：导演台相机新增 `verify:director-camera` 永久门禁，纯解析和真实 WebGL 六模式覆盖手动坐标/手动旋转/角色注视/跟随/FOV25/FOV90；修复机位视角截图读取旧 OrbitControls target 导致新机位注视点偏离所见画面，并修复轨迹红色朝向调试箭头进入机位预览和 MediaRecorder 导出，现相机/导出门禁均要求红色 helper 像素为 0。
- 2026-07-19：导演台新增 `verify:director-persistence-io` 完整浏览器门禁：角色名称/位置/姿势与时间线时长写回后刷新逐值恢复；远程图片当前裁剪通过 `img→target` 输入边在刷新后继续作为全景运行时渲染；WebGL 截图上传远程后只保存 URL，通过 `source→img` 建图连边，刷新后截图画廊重新水合并可再次发送；真实 32-byte `.splat` 完成文件选择、presign 上传、远程入库、X 轴 pointer drag 和刷新精确恢复。所有阶段递归阻止 data:/blob:/flow-asset:/裸 base64 进入设计数据。
- 2026-07-19：导演台动画导出新增完整浏览器永久门禁 `verify:director-export`：0.70s 轨迹导出期间证明 MediaRecorder 录制的就是实时预览 WebGL canvas，画面真实前进；Blob 经后端视频上传与资产可读性检查后派发远程视频插入，完成后播放头、编辑模式、导演视角和导出前像素帧完全恢复。
- 2026-07-19：导演台八套素体轨迹新增真实 Chrome 平地/Gaussian 10% 坡面多时间点与回环确定性验收；修复绝对播放头 walk/run 绕过足部 IK，以及锁脚仅按垂直距离释放导致支撑脚可拖后 1.88m 的问题。锁脚改用三维距离并在求解后释放不可达缓存点；按蒙皮权重自动提取八体真实鞋底，坡地消费 `rootSlopeWeight` 并加入骨盆可达补偿。坡地最大锁脚水平/鞋底垂直/法线误差为 0.0134m/0.0492m/<0.0001°，分别受 0.02m/0.05m/1° 永久门禁约束。
- 2026-07-18：微信/支付宝扫码支付有效期统一为 30 分钟，前端按服务端 `expiredAt` 倒计时并在到期后隐藏旧码；自动对账扩大到最近 72 小时内全部 `pending/expired/cancelled/failed` 订单并提升为每 5 分钟执行，订单列表也会主动补查，修复刷新旧码后晚付款可能不入账的问题。
- 2026-07-18：LibTV 导演台新节点默认进入 `3D场景` 环境/地面检查器；对象选中时可按 Esc 返回环境控制，并让远程上传/AI 生成的场景全景正确显示为已连接。
- 2026-07-18：导演台主模态物理移除 Tanva 灰模 MP4、视频节点输出、长片拆分、旧 shot timeline、环绕预览、飞行录制与群演广播执行链；后台 capture runner 也不再接受 clip 视频任务，输出收敛为 LibTV 摄像机截图图片。生产 chunk 由约 78.77 kB 降至 63.12 kB。
- 2026-07-18：导演台八套默认素体不再复用 X Bot 整体缩放，改为项目自建的八套独立参数化网格与统一关节骨架；已同屏验证八种轮廓、地面落脚和男性招手姿势驱动。
- 2026-07-18：导演台“高斯地面吸附”从空开关升级为真实 `.splat` XYZ 解析、对象变换、XZ 高度空间索引与角色/道具移动提交吸附；确定性坡面点云浏览器回归得到 0.60/1.10/1.60 的递增高度。
- 2026-07-19：导演台男性/女性素体替换为 Quaternius Universal Base Characters Standard 的 CC0 开源蒙皮模型，精简未使用纹理为纯色 blocking PBR 材质，并补充 Unreal Humanoid 骨名映射；真实截图验证男女同屏、落地与男性招手。其余六体仍为程序化回退，未宣称八套素材完成。

All notable changes to this knowledge base will be documented in this file.

The format is based on Keep a Changelog, and this project adheres to Semantic Versioning (knowledge-base versioning).

## [Unreleased]
### Integration
- 2026-08-21：桌面端推进到 M1 基础。新增任务级项目绑定，切换任务/项目自动关闭旧工具面；接通 `⌘K`、`⌘N`、任务重命名/删除和账号退出；插件宿主改为订阅注册表并按插件独立持久化宽度。基于 JZXZ 1.1.11 安装包静态分析，纠正首批能力定位为专业软件 MCP、本机隔离运行时、动态 Skills、本地 RAG 与 CAD/3D 交付证据；新增 `tanva.desktop-connectors` 内置插件及受控 Electron IPC，可检测、手动指定和启动 SketchUp、Rhino、Grasshopper、AutoCAD、Photoshop。新增官方 MCP TypeScript Client 驱动的 stdio Capability Host，支持绝对路径配置、真实握手、工具发现、按需 schema 查询、四级风险标注和 Main 原生逐次确认；二进制/内联/base64/超长结果不会进入 Renderer 持久化。新增真实桌面壳浏览器验收、MCP 协议夹具测试与 JZXZ/Tanva 能力映射文档。
- 2026-08-21：落地 Tanva Electron M0。Electron 使用隔离上下文、沙箱 Renderer、关闭 Node integration、受信导航与最小窗口 IPC；桌面 UI 采用任务边栏 + 嵌入式小T线程 + 统一右侧工具面。新增 v1 插件 manifest、注册表、宽度/停靠/最大化状态和错误隔离，现有 Tanva 画布以 `tanva.canvas` 第一方内置插件接入；小T收到 `flow_patch` 或执行创建/编辑演示文稿时自动打开画布。扩展列表只管理/展示插件，不提供平行能力启动入口。新增插件合同测试、独立零依赖 Electron runtime 和 electron-builder 打包链路，macOS arm64 未签名 `.app` 已实际启动验证。
- Flow/剧本转分镜内置 Skill：新增拆镜创作/锁镜精修双模式，约束剧情与 `@` 标注保真、15 秒节拍、90–120 秒单集、拆镜模式 3 秒内切镜、中文 8 字换机位、英文不超过 3 词/秒、OS 闭唇、自然主义表演及空间/光影连续；新增八层镜头细节门槛和 3 秒手掌动作四段示例，超过 1 秒的可见动作至少拆成 3 个真实变化时序段，并为手部/面部/关键道具特写增加数量、关节/轮廓、纹理和遮挡关系的结构稳定约束；空分镜表同步增加时长、节拍、站位、运镜、音效、备注、语速和时序表演字段，并继续兼容历史视频分析列。
- Flow/剧本转分镜：在文字类节点增加独立“分镜表节点”入口，并在分镜表标题栏加入 Skill + 剧本双栏转换弹窗；两栏支持 `.txt/.md/.markdown/.docx` 本地文本填充，输出按当前动态列回填。转换直接复用小T对话当前 Fast/Pro/Ultra 模型。新增按用户隔离的 `StoryboardSkill` 数据表和鉴权 CRUD，支持账号内跨项目/设备复用、更新与删除。
- Flow/豆包视频分析计费与启用：补齐 Seed 2.0 Mini/Lite/Pro 在 `ark-doubao` 的模型目录、channel models 与 abilities。Pro/Lite/Mini 均以标准付费 Seedance 2.0 480P 为价格锚点，按后端探测到的视频真实时长分别以 `1/3`、`1/10`、`1/20` 计费（当前分别为 `125/3`、`12.5`、`6.25` 积分/秒，整段总价向上取整），前端媒体时长只作试算；Responses token 仅保留作上游调用审计，不参与这三个模型的用户侧扣费。旧 `60/90/120` 固定扣费不再参与豆包报价，内部 `pricingSnapshot` 只供服务端/管理员审计。
- Flow/视频分镜分析：视频分析节点新增独立模型选择，默认豆包 Seed 2.0 Lite，并支持豆包 Mini/Pro 与 Gemini 三档；豆包通过 new-api Responses `input_video` 直接读取远程视频 URL。分析结果自动生成标准 Prompt 的“分镜表”变体，按时间展开行、按返回字段动态生成列，支持表格/原文二次编辑、行列动态调整、镜头/时序作用域、表格单元内 `@` 三类资产及引用定位/原子删除、常驻横向滚动控制和 `.xlsx` 导入导出，同时保留标准 Prompt 连线与下游解析能力。
- Frontend/Vite：强制 React 与 ReactDOM 在 pnpm 软链接依赖中去重，并将 `@xyflow/react` 纳入同一预构建图；修复从旧 `reactflow` 缓存迁移后 ReactFlowProvider 使用第二份 React dispatcher 导致的 Invalid hook call 与全页白屏。
- Flow canvas engine upgraded from legacy `reactflow@11.11.4` to `@xyflow/react@12.11.2`, including the v12 named export, integrated node-resizer components, public node store selectors, and `nodeLookup` migration.
- Flow/3D Director Console：开始按 LibTV 线上导演台进行替代式重写，不再保留 Tanva 导演台额外能力。顶部采用导演/机位视角，底部采用场景编辑/动画时间轴；新建场景默认包含机位1、角色A和 LibTV 同款 3D 场景参数；节点句柄改为 `target/source`。后续继续移除旧灰模样片与镜头片段时间线，改为截图输出和属性关键帧轨道。
- Flow/3D Director Bodies：将八套素体模型本身纳入 LibTV 1:1 验收；当前同一 X Bot 的高度/宽度缩放方案已判定不合格，后续替换为八套独立许可资产并逐套完成骨骼重定向、姿势和截图回归。
- Flow/3D Director I/O：导演台截图输出改为确定性远程链路：截图 Blob 先上传 OSS，再创建只含远程 URL 的 Flow 图片节点，并在同一次创建流程中建立导演台 `source` 到图片节点 `img` 的边；不再把 dataURL 交给不确定的 Paper quick-upload。图片节点创建事件新增 world position、source 连接和完成回调支持。
- Flow/3D Director Camera：导演台已切换到 LibTV 字段集的摄像机面板，只展示属性与摄像机截图；属性包含 FOV、机位切换、位置、跟随目标、旋转、注视模式/坐标，截图包含分组、删除、单张发送、全屏、清空和批量发送。旧景别/镜头/焦距/景深/路径/飞行/环绕/灰模视频入口不再进入用户界面，导演台懒加载包减少约 11KB。
- Flow/3D Director Scene：LibTV 场景缩放/平移/旋转、天空颜色、全景球半径、地面显示/高度/透明度和角色标签已接入实时 WebGL 场景；离屏摄像机截图复用同一天空颜色、全局变换和标签开关。导演台 `target` 输入会解析上游图片或 ImageSplit 的当前裁剪结果，以运行时 object URL 显示且不把 `blob:`/base64 写入设计 JSON。
- Flow/3D Director Character：角色栏替换为 LibTV 固定的“属性/姿势”，动画、自定义动作、自定义姿势、收藏和群演广播不再暴露；姿势页固定按 LibTV 顺序展示站立、T型、行走、跑步等 20 项，并使用身体/躯干/头部/肩肘/髋膝同名调节组。动画模式额外显示“运动轨迹”页签。
- Flow/3D Director Timeline：旧“添加镜头/镜头片段/运镜切换/合成视频”时间线 UI 已替换为 LibTV 属性轨道壳层，提供播放、自动关键帧、循环、播放头/总时长、秒/毫秒、轨道增删、缩放、角色轨、主摄像机轨和属性关键帧行；旧 timeline 数据只作兼容读取，不再作为产品交互暴露。
- Flow/3D Director Keyframes：新增持久化的逐属性关键帧数据模型，角色位置/旋转/缩放/统一缩放与主摄像机位置/旋转/FOV/注视点可在播放头处添加或删除关键帧；播放和 scrub 会对数值/三维向量做线性插值并直接驱动 WebGL 场景。自动关键帧已接入属性面板和视口变换提交，关键帧只保存数值，不写入运行时媒体 URL。
- Flow/3D Director Keyframes：角色姿势/逐关节欧拉角现可作为属性轨道关键帧保存并逐关节插值；“＋轨道/－轨道”会为当前选中角色或机位真实创建/删除属性轨，“循环”开关真实决定播放到末尾时回绕或停下，非循环播放结束后再次播放会从 0 秒开始。
- Flow/3D Director Toolbar：底栏收敛到 LibTV 顺序的移动、添加角色、全景、添加机位、画幅、截图、AI 图片识别导入、全屏、场景编辑/动画时间轴；移除可见的撤销/重做、独立旋转/缩放、九宫格、删除选中和自定义群演阵列表单。BrowserSkill 已在真实本地项目中验证打开导演台无白屏、20 个姿势与属性轨道文本可见，且旧“添加镜头/合成视频/灰模”文本不再出现。
- Flow/3D Director Objects：添加角色菜单中的“空对象”改为真正无网格对象，不再伪装成平面；几何模型补齐圆环和棱锥并按 LibTV 隐藏旧平面入口。高斯泼溅使用独立 `.splat` 文件选择、远程上传和 Drei Splat 渲染链路。
- Flow/3D Director Uploads：本地 GLB/GLTF 与全景图不再把短命 `blob:` object URL 写入导演台 scene；模型先上传 `director-models/`、全景先上传 `director-shots/` 后才以远程 URL 添加对象/背景，高斯文件同样先上传 `director-gaussians/`，刷新和保存后资源引用可继续解析。
- Flow/3D Director Output：截图发送现在校验上传结果必须是可持久化远程引用，并要求每张截图都实际返回新建 Flow 图片节点 ID；监听器缺失、节点创建超时或批量数量不一致时明确失败，不再错误提示“发送成功”，发送期间会锁定按钮防止重复节点。
- Flow/3D Director Runtime：修复导演台模态打开时 Delete/Backspace 事件穿透到底层 Flow 画布、同时删除选中机位和导演台节点的问题；对象快捷键现在在捕获阶段独占事件。真实浏览器验证已证明截图产生约 45KB JPEG dataURL、上传为可 HTTP 200 访问的 TOS 远程 JPEG，并在 Flow 中创建 `image` 节点及 Director→Image 边。
- Flow/3D Director Environment：补齐 LibTV `3D场景` 环境控制器的真实访问和地面渲染语义：点击视口空白会取消对象选择并显示场景面板；地面开关控制半透明地面板与网格，透明度/高度进入 WebGL 和摄像机截图；网格不再被截图辅助物过滤；角色/机位 gizmo 松手时在启用网格吸附后按 0.5 场景单位吸附 X/Z。BrowserSkill 在线确认 LibTV 默认角色标签=true、网格吸附=false、高斯地面吸附=true、地面=true，Tanva 默认值已同步。
- Flow/3D Director Panorama：全景“历史记录”不再是空按钮，现通过跨组件事件打开现有全局历史面板；“AI生成”提供真实 prompt 表单，调用后端生成严格 2:1 无缝等距全景，非远程结果先上传再写 `scene.skybox`，成功后自动应用。新增完整 LibTV Director 功能矩阵 `helloagents/wiki/director-console-libtv-parity.md`，明确所有已完成、近似和缺失项。
- Flow/3D Director AI Import：`AI 识图导入` 不再是空按钮，新增与 LibTV 同结构的本地上传/历史、拖拽区、插入/覆盖和生成站位参考弹窗。来源图片先上传远程并创建 Flow image 节点，图片 `img` 会替换连接 Director `target`；站位参考使用参考生图生成、必要时上传远程、创建新图片节点，并以可编辑的 `站位参考层` 3D 图片平面插入场景。覆盖模式会清理当前全景/角色/机位后恢复默认机位并加入参考层。
- new-api/ToAPIs 补齐文档索引中的 30 个视频生成 model IDs，修复 flat `generation.task` 提交响应、视频专用轮询路径和状态/结果解析，并登记 Kling v3 Omni 的 Omni 引用及音视频互斥约束。
- Flow 视频通道现在按已部署网关能力选择正确入口与令牌：普通经 new-api `/v1/videos` 使用 `NEW_API_KEY`，尊享经腾讯 VOD proxy 使用 `NEW_API_KEY_VIP`。
- Flow Vidu 节点恢复可操作的普通/尊享通道按钮，并在 Q2/Q3 切换时同步托管模型键；后端会纠正历史节点中 Vidu 家族与 `managedModelKey` 不一致的请求，避免 VIP 渠道误查 Q2 或计费串台。
- Flow 视频通道新增显式 `channelTier=default|vip` 端到端字段，后端优先采用该值，避免旧节点残留的 `tencent_vod` 把用户选择的 Default 误判成 VIP。
- Flow 视频生成不再跨多次手动运行永久复用节点级幂等键，切换通道或模型后会创建新的请求记录。
- Flow 新建 Vidu/Kling 视频节点强制以普通通道初始化，不再继承后台 `defaultVendor=tencent_vod` 成为 VIP；尊享仍保留为显式可选通道。
- Flow 为视频通道增加显式选择标记并迁移历史自动 VIP 节点；未被用户明确选择过的通道在节点配置、画布水合和运行请求三层均强制回到 Default。
- Library Panel: the toolbar entry now displays as `素材库`; the former global-history tab is now a real `团队库` backed by `material-library` team assets/folders, with personal-workspace team selection and current-team locking in team workspaces. `项目库` remains on project-filtered Global History.
- Canvas/Flow: dragging Flow nodes while a drawing tool is active now bypasses the Paper canvas drawing event bus, so nodes can move directly without the drawing tool treating the action as a click and switching back to marquee/select mode.
- Membership/Pricing: yearly membership cards now calculate and label estimated earned credits by year, using the matching monthly plan's immediate credits multiplied by 12 plus 365 daily check-ins and 52 seven-day streak bonuses; monthly cards continue to use the monthly 30-day/4-streak calculation.
- Auth/Register: invite codes are now optional for phone registration and WeChat phone binding account creation; provided codes are still validated and redeemed.
- Membership/Credits: membership current/me responses now expose free, recharge, subscription, gift, fixed, and total credit balances. The VIP subscription header shows free and recharge credits, removes the old top-up status card, free starter credits are issued once to new users, decay by the daily policy amount only while the user has no paid membership/top-up order, and negative-priority free lots are consumed before paid credits.
- Admin/Auth: banning a user from user management now revokes active refresh tokens and blocks password, SMS, WeChat, Watcha, refresh, and protected-route auth with the message `此账号已被封控`; switching the status back to active allows login again.
- Canvas Comments: the comment drawer now reserves space for the canvas-level team avatar instead of rendering a duplicate presence bar inside the drawer.
- Team Collaboration/Profile: the fixed canvas presence avatar keeps the compact 40px avatar styling while continuing to use live profile/member data.
- Canvas Comments/Profile: comment pins, comment lists, popups, reply inputs, and mention suggestions now use the same user-id-based avatar fallback as profile and presence avatars.
- Canvas Comments: new comment drafts now open beside the clicked canvas point, and saved markers stay centered on the original click position.
- Team Collaboration: the floating canvas presence avatar bar is hidden in personal workspaces and remains visible for team workspaces.
- Auth/Profile: `/api/auth/me` now reads the latest user row, including `avatarUrl`, and profile updates refresh the local user session so edited avatars persist across page reloads.
- Canvas Comments: the new draft comment composer now uses the requested compact empty state and expanded input toolbar while leaving existing reply/edit composer behavior unchanged.
- Canvas Comments: comment thread popups now match the compact card/reply interaction more closely, with a shorter reply field and image upload controls appearing only after typing.
- Canvas Comments/Profile: comment thread creation now connects the required Prisma project relation instead of writing only the scalar project id. The profile settings panel now edits avatar uploads, persists only remote avatar URLs, avoids Enter-triggered username saves, and renders deterministic pastel default avatars.
- Team Collaboration/Profile: presence, cursor, and toast events now use the latest database-backed user name and avatar URL, online collaborator avatars render the profile image with pastel fallbacks, and profile edits refresh the active collaboration connection so teammates see updated identity immediately.
- Admin/Users: user credit detail recharge cards now count paid membership/WeChat orders instead of only credit transactions; membership order credits are displayed from the plan snapshot/quota, while the transaction list keeps showing only actual WeChat recharge ledger rows.
- Flow/GPT-Image-2: normal route now exposes `1K/2K/4K` in the resolution selector and preserves selected `2K/4K` in runtime requests instead of clamping them to `1K`.
- Admin/Users: user credit details now include paid membership orders and paid WeChat recharge orders in the recharge section, with per-user counts, amounts, credited totals, latest payment time, and recent related orders.
- Admin/API Stats: removed the channel filter from the model usage stats toolbar and widened the expand/collapse action button.
- Canvas/3D: uploading or clearing 3D models now clears stale canvas drag body classes and ignores invalid 3D overlay bounds, preventing 3D upload state from disabling 2D/Flow node dragging on other canvases.
- Admin/Users: add-user now follows the public registration validation rules for phone and password. Phone input is restricted to 11 numeric digits matching `^1[3-9]\d{9}$`; passwords must be 8-100 characters and include uppercase, lowercase, and digits, with the same constraints enforced by the backend DTO and service.
- Admin/Users: user deletion now checks production table/column presence before cleanup for optional or not-yet-migrated related tables, and explicitly clears user project shares plus owned-team child rows before deleting the account to prevent foreign-key rollback while leaving other admin behavior unchanged.
- Admin/Users: user deletion now treats PostgreSQL raw-query `42P01` missing-table errors as skippable legacy-table cleanup failures, so production databases without `GenerationImageReuse` / `GenerationImageAsset` can still delete users.
- Admin/RBAC: normal admins can enter the admin console and keep non-sensitive admin views such as dashboard, user/order lists, credit records, API stats/records, templates, and user/team detail views. They cannot access paid-user management, watermark whitelist, system settings, or node management, and user management hides/backend-blocks add user, delete user, credit add/deduct, and user membership operations. Full admins (`admin`) remain the highest backend role and can see/use every admin tab and operation; this is independent of team permissions.
- Admin/Users: deleting a user now clears additional user-owned records before removing the account, including WeChat login sessions, user templates, generation image cache rows, bio-auth groups, video tasks, team memberships, and teams owned by the user.
- Admin/Usage: added model usage monitoring at `/api/admin/api-usage/model-stats`, grouping raw API usage into uppercase model nodes such as NANO BANANA GEMINI IMAGE GENERATION / EDIT / BLEND, GPT-IMAGE-2 IMAGE GENERATION, MIDJOURNEY V7 / V8 / NIJI 7 IMAGE GENERATION, GEMINI AI TEXT CHAT, SEEDANCE 1.5 / SEEDANCE 2.0 / SEED 2.0 VIDEO, KLING 2.6 / KLING 3.0 / KLING O1-O3 VIDEO, VIDU Q2 / VIDU Q3 VIDEO, WAN 2.6 / WAN 2.7 VIDEO, HAPPYHORSE 1.0 R2V VIDEO, OMNI FLASH EXT VIDEO, SEED3D / 2D-TO-3D MODEL GENERATION, and MINIMAX / TENCENT AUDIO GENERATION. The admin stats tab now supports total/today/yesterday/day/week/custom ranges, channel filtering, channel breakdowns, and Top10 users ranked by consumed credits.
- Admin/Credits: API records now support model plus day/month filtering and show the filtered credit consumption summary below the filters; the backend returns filtered usage totals from `/api/admin/api-usage/records`.
- Admin/Credits: API record provider/model filters now load dynamic options from `/api/admin/api-usage/filter-options`, using the same credit-transaction-linked API usage provider/model data shown in credit details, with recent usage as fallback.
- Flow/3D Upload: GLB/GLTF uploads now use the backend `/api/uploads/model` OSS/TOS relay by default, keeping persisted model refs as remote URLs/keys while avoiding browser direct POST 403/CORS failures against TOS.
- Admin/Users: full admins can now create users from the user-management page with phone, password, nickname, and optional email; the backend exposes `POST /api/admin/users` and initializes the user's personal team and credit account.
- Flow/Text Chat: Text Chat node Skill, prompt, and response regions now pass canvas zoom wheel gestures through to the Flow canvas while preserving native scrolling for normal wheel input, preventing browser page zoom over the node body.
- Flow/Midjourney UI: moved Midjourney V7 and Niji 7 run-credit display into the Run button hover interaction so credits no longer render beside the node title.
- Flow/Midjourney: renamed the Midjourney V7 node chrome to Midjourney and added a V7/V8 model selector that drives the prompt version flag, backend model name, and credit preview.
- new-api/APIMart: added a repair data patch for `omni-flash-ext` model/channel/ability/pricing rows and locked the APIMart payload to upstream `model=Omni-Flash-Ext` to avoid APIMart `model_not_found`.
- Flow/APIMart: `omni-flash-ext` video now has explicit image/video handles and APIMart parameter validation. Requests use `managedModelKey=omni-flash-ext`, require a prompt, allow 1 image in single-image mode or 1-3 images in reference mode, limit reference video to one URL, omit `duration` when video input exists, and route credits through the managed Omni Flash Ext model with a default `new_api` route instead of Kling 2.6 fallback pricing.
- Flow/APIMart: `omni-flash-ext` now auto-switches to reference mode whenever a reference video is connected, and the runtime/connect validation allows `video` outputs plus `text`/`image` inputs only. This avoids sending `frame` mode together with `referenceVideos`, which APIMart rejects.
- Flow/APIMart: video task failures now map upstream `PUBLIC_ERROR_*` raw codes (including `PUBLIC_ERROR_UNDERSPECIFIED_ANIMAL`) to localized user-facing copy in Flow nodes while keeping the raw message in console logs.
- AI Chat PDF Analyze: PDF uploads now go through the backend `/api/uploads/document` OSS/TOS relay and store the remote URL for `/api/ai/analyze-image`; the analyze request only falls back to inline PDF base64 for legacy in-memory values.
- AI Analyze: new-api PDF analysis now accepts remote PDF URLs from OSS/TOS, fetches them server-side at runtime, and sends `input_file.file_data` upstream, avoiding incompatible `file_url` handling in the new-api Responses adapter.
- AI Analyze: PDF analysis requests now bypass model file-input adapters entirely: the backend extracts PDF text locally with `pdf-parse` and sends the text to the selected text model, avoiding both new-api PDF file schema issues and direct Gemini official network requirements.
- Canvas/Image Expand: quick-upload now falls back to placing a persistable remote result URL when managed re-upload fails, preventing the expand placeholder from disappearing without the generated image after a successful upstream edit.
- Canvas/Image Expand: the composed red-mask expand input is uploaded to OSS and sent to edit-image as `sourceImageUrl`, avoiding new-api Gemini's `base64 image is not allowed` rejection.
- Membership UI: VIP 套餐卡片“合计积分”改为预计月合计展示，明细包含套餐到账、每日签到 30 天，以及 7 天连签额外奖励按月 4 次计算（`frontend/src/components/payment/MembershipPanel.tsx`）。
- Membership UI: VIP 套餐权益列表将“每日赠送”替换为每周连签 7 天额外积分展示，并按不同套餐的 `dailyGiftCredits` 动态计算（`frontend/src/components/payment/MembershipPanel.tsx`）。
- NewApiProvider now snaps unsupported Gemini image aspect ratios to the nearest supported value before calling new-api, preventing Flow auto-detected ratios such as `2:1` or `9:21` from failing upstream.
- Credits: free users now receive the 500-credit free quota only once (`free_starter_quota`); historical `free_monthly_quota` grants count as already claimed, and the scheduler no longer renews this quota every 30 days.
- GPT-Image-2 routing now follows global `normal/stable` route in `nano2`: `stable` uses official model/profile (`gpt-image-2-official` with official parameter set), while `normal` keeps existing GPT2 behavior.
- GPT-Image-2 official submission now includes clearer upstream error observability (`requestId` + raw body logging), transient 5xx submit retry, and a single automatic fallback from `4k` to `2k` for stable-route official requests when upstream 5xx occurs.

### Added
- Backend/AI: added a first-pass text-to-image reuse cache. Eligible single-output, no-reference, no-web-search image requests now claim an unused matching `GenerationImageAsset` by stable request signature before calling the provider once the same-signature unused asset pool reaches `IMAGE_REUSE_CACHE_MIN_POOL_SIZE` (default 3); `IMAGE_REUSE_CACHE_SCOPE` defaults to `global` for a site-wide shared pool and can be set to `user` for per-user isolation. Cache hits still use normal credit deduction and wait `IMAGE_REUSE_CACHE_HIT_DELAY_MS` (default 8000ms) before returning so Flow progress does not look like an instant fake result; successful fresh generations are recorded for later reuse.
- AI Chat/Agent: `research_cases` can now use the Volcengine web/image search API (`VOLC_SEARCH_*`) plus model JSON extraction to build case cards from real web results, then populate real image thumbnails; static case cards are only a disabled/failed/empty-search fallback.
- AI Chat/Agent: `research_cases` runs now emit a structured research result with architecture case cards, source links, and image-search slots; Auto text chat also enables web search automatically for case/reference/research prompts.
- AI Chat/Agent: added a first-stage Agent Runtime skeleton with authenticated `/api/agent/runs` plus SSE run events, and AI Chat now records Auto-mode agent planning traces on the active AI message before handing off to the existing tool execution path.
- Frontend Campaign Notice: added a reusable top activity notice bar for `/` and `/app` with a Beijing-time countdown to `2026-06-06 00:00:00`, close-on-current-page behavior, refresh re-display, and canvas fixed-control offset handling.
- Flow/HTML PPT: added an HTML PPT node with multi-slide HTML/CSS editing, sandboxed preview/export, text-handle prompt input, and Ultra-powered current-slide rewrite while blocking non-persistable inline/local image refs.
- Flow/HTML PPT: enriched the node with slide thumbnails, template-based slide insertion, aspect-ratio switching, title/notes editing, and Slide/Deck AI rewrite scope.
- Flow/HTML PPT: widened the default node layout, moved Run to the top-right header, consolidated controls into a single toolbar row, and made the slide rail a fixed-height internal scroller with fixed thumbnail tiles and truncated titles so long decks do not stretch the node.
- Flow/HTML PPT: added an image input handle and multimodal text-chat payload support so connected images can guide slide/deck layout, visual interpretation, and copy synthesis; runtime-only image refs are uploaded to remote assets before AI rewrite when possible so images can be fully placed into exported HTML while preserving design JSON rules.
- Flow/HTML PPT: exported HTML now renders as a vertically paginated deck with visible page gaps, page numbers, and print page breaks so downloaded files read more like a real PPT instead of a single-slide player.
- Flow/HTML PPT: exported slides now use a fixed presentation design canvas (`1920x1080` or `1440x1080`) scaled as a whole page, keeping text/image proportions consistent between preview and downloaded HTML.
- Flow/HTML PPT: node preview, thumbnails, and style tiles now keep the iframe viewport at the fixed design canvas size and scale the whole iframe inside a dark centered viewer, so line wrapping and text proportions match the downloaded deck.
- Flow/HTML PPT: kept structured style-preset compatibility for existing nodes, but the visible Style panel now focuses on the real `Bold 34` HTML template starters to avoid mixing generated style-only previews with upstream templates.
- Flow/HTML PPT: added a local `Bold 34` template gallery mapped one-to-one to `zarazhangrui/beautiful-html-templates`. Each entry keeps Tanva-safe structured metadata, source path references, AI guidance, and a converted static starter deck from the upstream `template.html`.
- Flow/HTML PPT: Bold 34 gallery tiles now render the real upstream HTML template pages selected by the source README gallery; applying a template replaces the current deck with the converted 1920x1080 starter slides instead of only swapping theme CSS.
- Flow/HTML PPT: Bold 34 templates now carry the shared `author:zarazhangrui` tag and show the author chip in the template gallery.
- Flow/HTML PPT: AI responses that return complete HTML documents can now be converted into internal `HtmlPptDeck`/slide fragments by extracting safe slide bodies and style blocks, while stripping active document/runtime elements before the existing safety validation.
- Flow/Prompt Mentions: Prompt nodes can now use `@` to reference images from the current project library and personal 2D asset library. Selected references are stored as structured `mentions` and merged into Generate/Generate4/GeneratePro/GeneratePro4 runtime reference images without persisting inline image data.
- Flow/Prompt Mentions: Prompt nodes no longer read image inputs back from downstream nodes into a persistent available-workflow image strip, keeping explicit `@` references visually separate from connected node inputs.
- Flow/Prompt Mentions: selected `@` image references now render as inline image chips inside Prompt nodes, and Backspace/Delete removes the whole reference token atomically while syncing `data.mentions`.
- Flow/Video: video Run paths now consume connected Prompt image mentions as virtual reference images. Physical image edges remain first priority; Prompt `@` images fill empty frame slots or append to reference lists and add an explicit token mapping to the submitted prompt.
- Backend/Seedance 2.0: `reference_images` requests now fall back from new-api `/v1/videos` to the managed Ark `content`/role path if the compatibility layer reports first/last-frame media mixed with reference media, keeping all full-reference images as `reference_image`.
- Workspace Settings: added an AI image input target preference (`canvas`/`node`). In node-first mode, external image paste, drag/drop, and picker uploads create Flow Image nodes via `flow:createImageNode`; canvas-first keeps the previous direct canvas insertion behavior.
- App/Project Load: added a minimal full-screen project loading overlay that stays visible until Flow confirms first paint plus a short idle/stabilization window after hydrate, avoiding a blank/frozen-looking workspace during dense graph first render and immediate post-paint settling.
- Admin/Auth: added configurable login notice popup support. Full admins can edit `login_notice` in `/admin` system settings, users fetch `GET /api/settings/login-notice` after login, and the popup requires manual dismissal once per login.
- Admin/Auth: upgraded the login notice popup to an activity-modal layout with an optional image/video media header, restricted rich-text body, and configurable primary/secondary footer buttons. Admins can edit font, size, color, background color, bold, italic, and underline styles; the public notice response now includes media/button fields plus `contentHtml`, and the frontend sanitizes rich text and media URLs before rendering.
- Workspace Header: added a top-right quick route switch for Nano Banana/Gemini/GPT-Image-2 text/image route selection. It reuses the existing global `bananaImageRoute` store and now shows today's normal/stable route success rates from `GET /api/ai/banana-route-success-rates`.
- Flow/Image Node: added a fullscreen annotation editor from the image-node paintbrush action. It supports brush, arrow, rectangle, circle, and text markup, saves the flattened PNG back to the image node via OSS, and keeps node-local history versions for restore.
- Flow/Edges: holding `Shift` and clicking an edge now deletes that edge through the same controlled Flow deletion path used by the delete button and keyboard shortcuts, including label-editor cleanup and history commit.
- Flow/Edges: increased the invisible edge interaction width to 32px, explicitly enabled stroke hit-testing for the interaction path, and show a red minus cursor while Shift is held over an edge.
- Flow/Export: blank-canvas context menu can now export the currently selected Flow nodes as JSON, including only internal edges and reusing the existing template export cleanup path.
- Canvas Tools: added an `arrow` drawing mode in the tool store, toolbar, drawing hooks, interaction controller, and layer panel type/icon mapping. Arrows are stored as Paper paths with `data.tool = "arrow"` and do not change design JSON persistence rules.
- Workspace Settings: FPS frame monitoring is now controlled from Settings -> Advanced and reports a `Canvas` mode during canvas pan/move interactions in addition to node drag, image drag, and zoom.
- Project Manager: project cards now lazy-load current-page content previews and render a multi-image grid, with 12 projects per page and icon-only rename/delete actions.
- My Credits: paid VIP membership orders are now merged into the records list with plan name, payment amount, method, and order number, while regular recharge remains represented by credit ledger rows to avoid duplicates.

### Changed
- My Credits: removed the paid-user “check-in credits never expire” badge from `/my-credits`; expiring-credit alerts remain limited to non-paid users.
- AI Chat: expanded history mode now starts with a reserved top gap so a strip of the canvas/header remains visible, while manual height resize can still pull the panel close to full height.
- Admin/Auth: default login activity notice now hides the Seedance activity slide and shows only the 2026 Tanvas AI contest popup with registration/community QR and contest-detail actions.
- Flow/Prompt Mentions: inline `@` image references now use a non-layout background highlight drawn on the existing inline token, keeping textarea overlay wrapping and multiple-token alignment unchanged.
- Flow/HTML PPT: simplified Run by removing the automatic generated-visual pre-pass; connected upstream images are still prepared and sent to the final text-chat rewrite request for PPT layout.
- Flow/HTML PPT: internal scrollable/editor regions no longer stop wheel propagation before the shared Flow canvas wheel handler, so wheel and Ctrl/trackpad zoom over the node are handled by the canvas path instead of leaking browser page zoom.
- Admin/Auth: default login activity notice now uses a two-slide Seedance 2.0 / 2026 Tanvas AI contest carousel; the Seedance slide preserves its original layout, adds only the right-side floating arrow, auto-advances after the video ends, and the contest slide can return through the left arrow.
- Admin/Auth: WeChat QR settings now include a contest registration QR code; the contest popup registration/community button shows both the registration QR and the login-notice button QR.
- Admin/Auth: the contest popup "Get contest details" button now opens the WeChat public-account article at `https://mp.weixin.qq.com/s/E-WqYdpy-9bU5gtw0xQI4g` in a separate page, preserving the current canvas page.
- Credits: Seedance 2.0 parameter-based pricing now applies a 35% rate across Fast/standard resolution-duration tiers while preserving the product conversion of 100 credits = 1 yuan.
- Project Load Cache: project content now uses an account-scoped IndexedDB stale-while-revalidate cache. Recently opened projects can hydrate from local content first, then validate `contentVersion/updatedAt` in the background; autosave/manual save pause during validation and cache writes store the same sanitized payload sent to cloud save.
- Project Switch Performance: the workspace project dropdown now closes before scheduling `projectStore.open()`, Paper import can skip the duplicate internal clear when the switch path has already cleared the project, and project-load debug logs include Paper runtime rebuild timing to distinguish cache/network delay from main-thread Paper/Flow rebuild cost.
- Canvas/Image Drag Performance: image dragging now uses a DOM-layer preview during pointer move and commits `imageInstances` once on mouseup; selected image overlays follow the same preview event while Paper bounds polling is paused during drag, reducing high-frequency React updates when many images are on the canvas.
- Flow/Zoom Performance: `onlyRenderVisibleElements` now defaults to off again to avoid remount stutter when many nodes enter the viewport; automatic low-zoom hard degradation is disabled for readability, and graphs with more than 80 nodes hide MiniMap only during pan/zoom/node-drag style interactions while using a CSS soft-detail state that keeps real nodes, text, inputs, media previews, controls, resize affordances, and edges mounted while hiding only the visible connection-handle dots. Flow also prewarms remote preview images near the viewport with a bounded decode queue to reduce image decode/texture-upload spikes as nodes enter view.
- Workspace Header: project quick-switch dropdown now reads a local most-recently-opened project list (`tanva_recent_project_ids`) and shows the latest 5 opened projects, while backfilling from the full project list when history is short.
- Flow/Performance: MiniMap now stays visible while idle. Graphs with more than 80 nodes temporarily unmount it during canvas pan, canvas zoom, canvas object movement, and Flow node drag, then restore shortly after interaction idle.
- Flow/Drag Performance: image-preview-heavy Flow nodes now stabilize connected image/crop selector results, reducing unrelated rerenders when dragging a single node in dense graphs.
- Flow/Drag Performance: single-node drag now skips position-only derived scans for selected viewport anchors, node-removal polling cleanup, collapsed-group signatures, group preview images, and running-node detection; graphs without collapsed groups also reuse the prepared node array instead of remapping it every drag frame.
- Credits: 免费用户月度额度进入新周期前会先清空旧周期剩余额度，并新增定时兜底清理 `free_monthly_quota` 过期 lot，避免 30 天滚动周期下两笔 500 积分在账户余额中叠加。
- Flow/Seedream: `Seedream` 节点新增豆包通道专属 `4.5/5.0` 模型切换；观猹通道固定 5.0 且隐藏模型下拉。后端 `seedream5` 链路支持读取 `modelVersion`/`model` 并在豆包通道映射到 `doubao-seedream-4-5-251128` 或 `doubao-seedream-5-0-260128`。
- Flow/Canvas Eraser: Flow connection erasing is click-only again; drag-stroke edge deletion was removed to avoid Paper eraser trail residue.
- Membership UI: the standard plan card no longer shows the crown icon or the leading `基础月卡积分：500` benefit line.

### Updated
- Membership UI: quota refresh notice now warns that monthly plan quota clears on billing-day refresh, yearly plan quota clears at annual expiration, and separately purchased credits are unaffected.
- Payment/Credits: removed recharge double-bonus campaign from frontend display and package policy docs; recharge packages are now fixed tiers (`25=2500`, `50=5000`, `100=10000`, `200=20000`, `500=50000`, `1000=100000`) and visible to all users without VIP gating.

### Fixed
- AI Chat/小T：画布任务终帧兼容读取 `message` 与 `data.text` 正文并按 Markdown 展示，正文下方单独显示“已完成”；仅无正文时才用“任务已完成”或“任务已停止”替换思考占位。
- Project History/Autosave: same-project Undo/Redo now restores content through a dedicated store action without rolling back `contentVersion`, `lastSavedAt`, save/cache/stale guards, or resetting `dirtyCounter`; subsequent autosave therefore keeps the latest cloud base version instead of being rejected as a stale canvas.
- Corrected the Director shell layout: the bottom tool strip no longer consumes a full flex row and truncates both sidebars. It is now a consistently sized floating overlay constrained to the central viewport, sits 8px above the bottom in scene mode, and lifts above the expanded timeline; fixed-viewport browser assertions cover the 48px header, 240/910/320 columns, full-height sidebars, and toolbar bounds.
- Added real playback for persisted Paper video assets: double-clicking a video item opens a native controlled video lightbox backed by its remote URL, with autoplay, Escape/backdrop/button close, and identical behavior after project hydration. A permanent browser gate serves a real VP9 WebM with byte ranges and proves playback time advances both before and after reload.
- Added a full-Modal trajectory pointer gate: it creates a trajectory point on the WebGL ground plane, drags the actual spherical control handle with pointer down/move/up, verifies the persisted waypoint changes materially, and proves exact coordinates survive reload.
- Corrected the Director camera-preview interaction to match LibTV: removed the top-level director/camera viewpoint toggle and inspector “switch to camera view” action, selecting a camera now activates it and renders its live WebGL view directly in the camera inspector. Capturing while a camera is selected now snapshots that preview into the same camera group instead of silently creating a new camera for every shot.
- Global History: Flow image generation entries now store the actual request prompt separately from display titles like `Generate 22:18:44`, and legacy auto titles are no longer shown as prompts in image detail.
- Workspace Settings: invite status now paginates referral records via `/api/referral/stats?page=&pageSize=`, so users with more than 20 invites can navigate older records.
- AI Chat Image Count: explicit multi-image prompts such as `画三张...每张图1只` now split the batch into per-slot single-image prompts, so each parallel generation creates one independent image instead of reinterpreting the total count as a collage or multiple subjects in one image.
- AI Chat/Agent: research-only case lookup now returns both the text-stage web-search answer and the Volcengine structured search payload (`text` + `volc`), and removes local static case-library / hard-coded architect fallback seeds from the Agent research path.
- AI Chat/Agent: research-only text drafting now passes the same UI-selected text `model`, route `providerOptions`, and `thinkingLevel` as normal Text mode before Volcengine keyword search.
- AI Chat/Agent: research keyword extraction now prioritizes numbered/markdown case headings and trims explanatory title dashes before sending seed keywords to Volcengine.
- AI Chat/Agent: research keyword extraction is now configurable with `AGENT_RESEARCH_KEYWORD_EXTRACT_MODE=hybrid|ai|rule`; the default hybrid mode lets AI read both the user prompt and Text answer, then merges rule-based title keywords as fallback.
- AI Chat/Agent: research result cards no longer display internal seed-validation copy such as "文本候选/联网校验" or generic verification badges, and the card section title is normalized to "案例搜索".
- AI Chat/Agent: research-only final message text now stays on the text-stage answer; Volcengine search snippets and case summaries are stored as structured trace data and no longer appended to the chat body.
- AI Chat/Agent: case-search cards now render only candidates with real `imageUrl` values and no longer show link-only image placeholders when Volcengine image search returns no usable image.
- AI Chat/Agent: research-only text-stage timeout now matches normal Text chat's 60s budget, with prompt-derived non-static query fallback so Volcengine does not receive an empty keyword list when the text stage fails.
- AI Chat Text: NewAPI `HTTP 520: openai_error` during web-search text chat now triggers the existing retry without `web_search_preview`, and failed text placeholders no longer keep showing a generating message.
- AI Chat/Agent: research-only case lookup no longer marks all plan steps completed before real work starts, and Volcengine web/image/model search calls now have bounded timeouts with per-query failure fallback so SSE always proceeds to `research_result`/`done` instead of hanging after `research_text`.
- App/Device Access: iPad is no longer treated as a blocked mobile device at the `/app` entry point, including both classic `iPad` userAgent and iPadOS `MacIntel` touch detection paths.
- AI Chat/Agent: research case image lookup now tries multiple queries per case and constrains the frontend thumbnail grid width, reducing partial image misses and oversized thumbnails on wide chat layouts.
- AI Chat Text: text chat now retries once without `web_search_preview` when the new-api web-search tools call fails, and provider text failures return readable 503 errors instead of Nest's generic `Internal server error`.
- AI Chat Image UI: failed/timeout image slots now render a red failure state with the backend error message instead of continuing to show the loading spinner after `generationStatus.error` is set.
- AI Chat Image Count: Auto/Generate image requests now parse explicit output quantities from language such as `画两张`, `生成 3 张`, and `多张方案`, overriding the default UI multiplier while avoiding source-image phrases such as `用两张参考图`.
- AI Chat Context: text chat now separates iteration detection from conversation-context dependency detection, so prompts like `刚才/之前/上文/上一条/这两个/previous/last` include recent history without being treated only as design iterations; Auto-mode Agent trace also receives this context and shows a context-reading step when needed.
- Canvas/Flow: closing the top campaign notice now emits a canvas layout-change signal; Paper view resize, GridRenderer redraw, and ReactFlow viewport sync all subscribe to the same path so the workspace does not become misaligned after the banner is removed.
- Flow/Prompt Mentions: multi-`@` image references now match longest tokens first, preserve existing structured refs when typed-token candidate sync runs, skip ambiguous same-token auto-binding, and prefer exact node-handle lookup for workflow references to avoid prefix or multi-output image mixups.
- Flow/Prompt Mentions: restored the independent `工作流` source in the Prompt `@` picker when downstream image inputs are connected, storing selections as `flow` node/handle references.
- Flow/Prompt Mentions: personal-library entries in the Prompt `@` picker now use the unified `个人库` naming instead of `资产库` / `个人资产库`.
- Flow/Prompt Mentions: `@` image references now stay structured when the user continues typing directly after the token, including IME pinyin/composition and ASCII suffix text; Prompt nodes also show selected referenced resources as thumbnail chips below the input while available unselected workflow images remain insertable.
- Flow/Prompt Mentions: inline Prompt mention rendering now uses blue text only instead of a filled blue token background, reducing textarea overlay line-height and wrapping mismatches in dense/long prompts.
- Flow/Prompt Mentions: Prompt inputs now suspend the transparent mention overlay during IME composition, so typing Chinese/pinyin after an existing `@` image reference remains visible while the structured mention is preserved.
- Flow/Prompt Mentions: project-library and personal-library `@` menus no longer hide already available image candidates behind a blocking loading message while refreshing; failed library refreshes are short-timeout/throttled so the picker does not loop in `加载中...`.
- Flow/Text Nodes: Prompt and text-node editors now keep gray-white text fill and caret colors after focus in the black Flow theme, while Prompt mention textareas stay transparent so raw `@` reference tokens do not leak over the overlay.
- Flow/Prompt Mentions: typed `@图1`/`@图4` image references now sync to structured mention refs, preserve source handles for multi-output image nodes, use strict token-boundary matching, and send mentioned images first with an explicit prompt-to-reference-image mapping to prevent image-number mixups.
- Admin/Auth: contest popup QR codes now refresh when the activity modal is reopened, when switching to the contest slide, and when the registration/community button is triggered, so newly uploaded admin QR settings do not require a full page reload.
- Frontend Campaign Notice: top activity notice no longer auto-hides after the countdown reaches zero; the close button only hides the current page instance, so refresh shows the notice again.
- Flow/Generate: Auto aspect ratio no longer becomes `1:1` in the new-api image provider; Auto with image inputs now follows the first reference image's nearest supported ratio, and explicit ratios pass through for the Fast Generate node instead of being silently cleared.
- AI Chat/PDF Upload: PDF analysis now sends `application/pdf` payloads as new-api file content and uses PDF-capable text/document models instead of image-preview models; upstream analysis failures now surface as readable 503 errors instead of generic `Internal server error`.
- Flow/Undo Redo: restoring a same-project history snapshot now preserves the current project view-ready state, so undo/redo no longer triggers the full-screen project loading overlay.
- Flow/Prompt Mentions: image mention chips now prefer the referenced item name, hide generated numeric token suffixes in the visible badge, tighten chip spacing, and use fixed textarea/overlay line-height to avoid clipped suffix dots and reduce Windows font-metric misalignment.
- Flow/Prompt Mentions: mention chips now reserve the same layout width as their underlying `@` token, keeping textarea caret hit-testing aligned with the visible text after a chip.
- Flow/Prompt Mentions: after selecting an `@` image reference, continuing to type after the inserted token no longer reopens the image/source picker; the picker only opens for a newly typed unresolved `@`.
- Flow/Zoom Performance: Prompt node titles now carry the shared `.tanva-flow-node-title` marker, so 80+ node pan/zoom soft-detail mode keeps the Prompt title visible while hiding only the visible connection-handle dots.
- Backend/Uploads: replaced Express `FileInterceptor` (multer) usage in `POST /api/uploads/image` and `POST /api/uploads/video` with Fastify-native multipart parsing (`req.file()`), fixing `TypeError: req.on is not a function` under the Fastify adapter.
- Backend/OSS(TOS): switched server-side `putStream/putBuffer` write path on TOS hosts from `ali-oss` direct auth to presigned `PostObject` upload, fixing `InvalidArgument: Unsupported Authorization Type` during `/api/uploads/image` writes.
- Backend/OSS(TOS): removed unsigned extra multipart form fields (`Content-Type`/`Cache-Control`) from TOS PostObject relay uploads to prevent policy/signature mismatch (`SignatureDoesNotMatch`).
- Backend/OSS(TOS): added tolerant TOS PostObject signing for relay uploads by retrying with a decoded secret candidate when `OSS_ACCESS_KEY_SECRET` appears base64-wrapped and upstream returns `SignatureDoesNotMatch`.
- Backend/OSS(TOS): added optional temporary-credential token support for presign/upload (`OSS_SESSION_TOKEN`/`OSS_SECURITY_TOKEN`/`TOS_SESSION_TOKEN` -> `x-tos-security-token`) and explicit SignatureDoesNotMatch hints.
- Frontend/OSS Upload: changed image-upload relay default to off (`VITE_IMAGE_UPLOAD_BACKEND_RELAY` now defaults false), so image uploads prefer the direct presign upload path unless relay is explicitly enabled.
- Frontend/OSS Upload: when presign returns `securityToken`, direct TOS form upload now forwards `x-tos-security-token`.
- Backend/Uploads: image/video relay uploads now gracefully fallback to local disk storage under `.local-uploads/` when OSS/TOS write fails, and return `GET /api/uploads/local?key=...` URLs for immediate rendering.
- Frontend/OSS Upload: direct OSS image upload failures now automatically fallback to backend relay upload, reducing autosave/thumbnail failures when cloud signature configuration is unstable.
- Auth/Home: scoped the login notice popup to protected routes so logged-in users browsing the public homepage do not see the reminder overlay.
- Admin/Auth: login notice secondary actions can use `/__action__/wechat` to open and pin the workspace WeChat QR panel, and `/app` primary actions close without refreshing when the user is already on the canvas route.
- Backend Telemetry: OpenTelemetry startup now disables SDK default metrics/logs exporters while keeping the explicit OpenObserve trace exporter, preventing `localhost:4318` retry spam during local development without an OTLP collector.
- GPT-Image-2/Nano2: task query now treats upstream business `code=464` as immediate failure (instead of continuing poll-until-timeout), so request failure and credit-refund paths can execute promptly; stable/tencent polling also supports an explicit 15-minute wait budget override.
- AI Error Mapping: image-generation failure mapping now unifies upstream timeout and task-failure signals (`524`, timeout-like errors, `464`) to avoid mixed `Internal Server Error` user feedback.
- Flow/GPT-Image-2: node execution now uses async task creation + polling (`/api/ai/generate-image-async` + `/api/ai/image-task/:taskId`) with 15-minute timeout budget, while failed/timeout tasks rely on backend refund-safe status handling.
- Gateway Timeout Alignment: docs now explicitly require external proxy/gateway timeout >= 900 seconds for any remaining synchronous image path to reduce premature `HTTP 524`.
- Tencent AIGC Image Polling: when `DescribeTaskDetail` reaches success without direct `imageUrl`, backend now retries polling, attempts `FileId -> DescribeMediaInfos` URL fallback, and only fails after bounded retries, reducing false `completed but image URL is missing` errors for GPT-Image-2 stable text-only runs.
- GPT-Image-2 Credits: stable/tencent route now deducts by `quality × resolution` platform pricing (`low: 30/35/40`, `medium: 65/110/160`, `high: 190/350/560` for `1K/2K/4K`), and Nano2/GPT-image-2 node run-credit preview now reads the same backend quote instead of static node credits.
- Flow/Image Node: local image upload now detaches the node's existing image input edge and clears stale crop metadata after a successful OSS write, so a newly uploaded image is displayed instead of the upstream/old connected image.
- Flow/Batch Connect: pending batch-output preview lines now fall back per source node handle order when a DOM handle is temporarily unavailable, keeping single-output nodes anchored to their actual output handle instead of using the whole batch index.
- Flow/Prompt Nodes: Prompt and Prompt Pro textareas, plus the Generate node preset-prompt input, now stay in preview mode until the node is selected, so canvas/node drag gestures over unselected prompt text no longer focus the editor or get swallowed by `nodrag/nopan`/drag-stop handlers.
- Canvas/Flow Performance: Flow-overlay wheel zoom/pan now batches canvas viewport writes through `requestAnimationFrame`, and `GridRenderer`'s initialization fallback no longer reruns on every zoom tick.
- Canvas/Double Click: disabled double-click text edit entry on canvas text items/overlays, and changed selection-mode double-click on line paths to delete the line directly (with history + autosave commit).
- Flow/Viewport: Canvas-to-Flow viewport translation is now snapped to physical pixels using the selected node as the anchor when available, reducing whole-node softness from fractional transform offsets at the same zoom level.
- Flow/Viewport: removed the persistent `will-change: transform` hint from the ReactFlow viewport so static Flow text and image previews are not kept in a softened composited layer after zoom/pan interactions.
- Flow/Edges: pressing Enter in the edge label editor now commits the current editor state directly, stops Flow/global key handling, and renders the saved label at the edge midpoint.
- Flow/Edges: edge label editing now has a manual double-click fallback on edge clicks, and the label editor is positioned from the actual double-click point instead of the SVG path bounding box center so edge text editing remains reachable after edge selection rerenders.
- Flow/Edges: the selected-edge red delete button now deletes through `FlowOverlay`'s controlled edge state instead of calling the ReactFlow instance setter directly, and it handles pointer-down before ReactFlow/canvas click suppression can swallow the interaction.
- Flow/Image Nodes: `Generate`, `Multi Generate`, and `Generate Refer` run buttons now keep the `Run` label while disabled instead of switching to `Running...`.
- Canvas/Eraser: active Paper eraser trails are now exempt from layer-thumbnail/helper serialization cleanup, Paper view refreshes after helper restoration, mouseup resets transient eraser refs, drawing start points use refs to avoid native mousemove reading stale React state, and Flow connection erasing now mirrors a Paper eraser trail when the pointer starts on ReactFlow SVG/pane elements instead of the Paper canvas.
- Flow/Text Nodes: Prompt Optimizer preview editing now defers Flow node-data writes during IME composition, preventing Chinese input from committing raw pinyin fragments while candidates are still being selected.
- Flow/Text Inputs: Flow textarea editors now share IME-safe draft handling across Prompt, Prompt Pro, Agent prompts, Generate Refer, Video Analysis, MiniMax Music, and Kling O3 storyboard prompts, so Chinese composition is not interrupted by React Flow node-data writes.
- Membership UI: VIP subscription page now uses a compact current-membership summary bar, tighter plan cards, and clearer tier-specific card/CTA styling without changing membership order or payment logic.
- Library/History: Library panel global/project history now reuses shared media helpers for image/video labels, thumbnails, detail playback, and download names; video records can be sent or dragged to the canvas as video assets without going through image upload paths.
- AI Chat Context: plain text chat requests now send the current input directly by default; conversation history is only included for iterative/continue-style prompts, and Flow Text Chat remains unaffected.
- AI Chat Tool Routing: cached-image edit prompts such as `改文字` / `改成` now fall back to `editImage` instead of `chatResponse` when tool selection is unavailable, and Banana stable-route tool selection passes context into the Tencent text router.
- Flow/Text Chat UI: run-button credit tooltip now uses the same localized `消耗/积分` wording as other Flow run buttons.
- Flow/Node Palette: `generateRef` and `sora2Video` are hidden from the node palette and Quick Connect, matching the `lt-dev9` selective-migration visibility rules.
- Flow/Node Groups: Delete/Backspace and node context-menu delete now expand selected `nodeGroup` removals to child nodes and related edges, preventing group shells from being deleted alone.
- Flow/Node Groups: normal group drag now snapshots child start positions at drag start and applies child deltas from that snapshot, avoiding per-frame node-map rebuilds while keeping group children moving with the group.
- Flow Clipboard: Ctrl/Cmd+C and node context-menu copy now expand copied `nodeGroup` selections to child nodes/internal edges and preserve remapped `childNodeIds` on paste.
- Canvas/Image Groups: canvas copy/paste payloads now include image-group block snapshots and rebuild the group block/title/style around pasted images via source-to-new image id mapping.
- Canvas/Image Groups: Alt-drag copying grouped images now rebuilds the image-group block/title/style around cloned images using source-to-clone id mapping, while keeping the extra work to drag start and drop completion only.
- Flow/Send To Canvas: node header send now anchors to the owning node group when the source node is grouped, so images land below the group instead of below the child node; multi-image sends also force the resolved anchor position.
- Flow/Node Groups: Alt-drag copying a selected group now expands the copy set to its child nodes, remaps cloned `childNodeIds`, and normalizes internal edge handles by source node type so the cloned group keeps its children and links intact.
- AI Chat Session Scope: project-scoped chat sessions now align with `lt-dev9`; `ContextManager` no longer restores global local sessions in its constructor, and project mode only hydrates from `Project.content.aiChatSessions` to avoid old local conversation history leaking into the current project.
- Flow/Video Analysis: `videoAnalyze` pricing is realigned with `lt-dev9`: static default is `60` credits (`0.60` yuan), and preview/backend deduction use route+tier pricing (`normal=60/90/120`, `stable=80/120/160` for Fast/Pro/Ultra).
- Canvas/Viewport: high-frequency zoom/pan writes now go through a guarded atomic `setViewport` path, and global pinch/wheel capture batches viewport commits per animation frame to prevent nested React external-store update-depth loops during trackpad gestures.
- Canvas/Performance: `ImageContainer` now skips high-frequency viewport subscriptions for inactive image overlays, `GridRenderer` reduces low-zoom grid work and coalesces zoom redraws, and Flow node-internals updates are deferred while dragging.
- Canvas/Flow Performance: global pinch/wheel viewport commits are now batched strictly through `requestAnimationFrame`; project canvas-view sync is debounced and skips unchanged snapshots; Flow low-detail mode subscribes to canvas zoom outside React render, and `Image`/`ViewAngle` node resize observers are RAF-coalesced.
- Flow/Runtime: `GenerationProgressBar` now keeps simulated progress stable per node `runKey` across rerenders, and Flow node groups can stop pending group runs after the current child node finishes.
- Flow/Runtime: running flow nodes now receive a transient `progressStartedAt` timestamp that is removed when runs finish and stripped from copy/template export paths, keeping progress stable without persisting runtime UI state.
- Flow/Runtime: repeat node runs now replace stale progress timestamps at click time so Seedream/GPT Image/Banana reruns do not jump directly to or remain stuck at 95%.
- Workspace Route Switch: stable route UI is aligned with `lt-dev9` using the amber Crown treatment instead of the green Star treatment.
- Canvas/AI Edit: Shift precise-local-edit now snaps the drawn crop region to the nearest supported AI Chat aspect ratio before sending it to edit, then carries crop canvas bounds/pixel aspect into AI Chat and uses `precise-edit`/`lockToBounds` to keep the predictive placeholder on the selected region without matrix reflow; merged precise-edit replacement now also passes the original image bounds back to canvas so the outer image ratio is not changed by `_merged.png` dimensions. The precise-edit placeholder now renders as a lightweight outline with percentage text only instead of a translucent full-area overlay or progress bar.
- Canvas/Text Edit: selected-image `改文字` OCR, internal text detection, and apply-edit requests now force Banana `normal` route so global stable-route selection does not break text recognition/replacement.
- Canvas/Crop: image crop output now bakes the current canvas display ratio into the cropped asset, keeping the cropped image's natural pixel ratio aligned with its new canvas bounds for later edit/replace operations.
- Canvas/Background Removal: selected-image background removal and fast background removal now pass the current canvas bounds into quick upload, so the cutout result keeps the source image's displayed scale instead of being resized from the output PNG's natural pixels.
- Canvas/HD Upscale: HD upscale now creates a predictive placeholder and sends the 4K result to canvas instead of downloading it directly.
- Canvas/Image Expand: image expand UI now uses the dedicated Expand icon, red-mask prompt/fill semantics, releases the expand selector operation lock, and skips inactive image overlay rendering.
- Canvas/Image Toolbar: selected-image floating toolbar fixed entries and More-menu rotation now match `lt-dev9`: `生成节点 / 裁切 / 极速抠图` stay fixed, while the remaining image actions rotate by local usage.
- Flow/Image Split: downstream consumers now use the shared Image Split handle helper for `imageN/imgN` inputs; `VideoToGif` shows run credits and `VideoNode` isolates native video controls from canvas drag/pan gestures.
- Global History: image history UI now supports video media records with shared media helpers, video thumbnails/playback in list/detail views, and AI Chat Seedance video success writes to global history.
- AI Chat Video: 对话框视频生成默认模型改回 `seedance-1.5-pro`，并将聊天视频时长选项收敛到 Seedance 1.5 支持的 `3/4/5/6/8/10s`。
- Flow/HappyHorse: 快乐马视频生成改为前端 `taskId` 轮询恢复模式；后端创建 DashScope 任务后立即返回 `taskId/apiUsageId` 并保持积分 `pending`，前端成功回写、失败/超时退款，刷新页面后可从节点 `taskId` 继续轮询。
- Auth Fetch: 403 responses are now treated as business authorization failures instead of expired login sessions, so paid-feature denials such as HappyHorse entitlement checks no longer force logout or open the login page (`frontend/src/services/authFetch.ts`).
- Credits/Text Route Pricing: `gemini-text` and `gemini-prompt-optimize` now both use flat route pricing by channel for Fast/Pro/Ultra (`normal=5`, `stable=10`) in preview and deduction.
- Flow/Text Nodes: Text Chat node chrome no longer shows the bottom web-search checkbox/status row, runs with web search disabled, and no longer uses dynamic node resizing/internals syncing; Image Chat keeps the English title, Run, and Skill chrome while localizing helper/placeholder copy in zh mode.
- Flow/Text Nodes: The outer label for the `analysis` node is now `Image Chat` across the add panel, default node config, compatibility API output, admin import template, and NodeConfig backfill; its palette description now reads `图像对话与提示词提取`.
- Flow/Text Nodes: Image Chat now has a `Custom` Skill that reveals an editable prompt textarea while still appending connected text-handle prompts at runtime.
- Flow/Text Nodes: `PromptOptimize` now has a working Fast/Pro/Ultra node-level model switch (synced to backend request params), and `PromptOptimize` + `TextChat` Run-button credit badge interaction is aligned with image-node behavior.
- Flow/Text Nodes: `TextChat` now supports built-in Skill presets (Custom, Shot Split, Prompt Optimize, CN/EN Convert) and `PromptOptimize`/`TextChat` consume optimistic upstream text patches so Run uses the latest connected text.
- Flow/Storyboard Split: `StoryboardSplitNode` now supports a custom split-format sample (`分镜1`, `#1`, `|**1**|` etc.), auto-sizes output handles from parsed segments, and prunes stale prompt outputs/edges after re-splitting.
- Flow/Image References: `Generate`, `Agent(generatePro)`, and `Generate4` now cap connected reference-image previews by model tier (`Fast=3`, `Pro=11`, `Ultra=14`) using shared `flowModelProvider` limits.
- Flow/Image References: Flow connection admission and runtime request assembly now use the same model-tier reference-image limits (`Fast=3`, `Pro=11`, `Ultra=14`), so Pro/Ultra runs are no longer truncated to six references.
- Flow/Global History: successful Flow video outputs now write remote video records to Global History for Wan, HappyHorse, Sora2, Seedance/Kling/Vidu-family provider nodes, and Tencent Speech video output without changing design JSON persistence.
- Flow/Video Analysis: default analysis prompts localize between Chinese/English and requests now carry Banana route/channel hints for route-aware backend handling.
- Flow/Runtime: `Generate4` now resolves Image Split references through the shared `imageN/imgN` handle helper; `Seedream` uses available thumbnails for node preview, and `Video Analysis` run UI/localized copy is aligned with other run-credit buttons.
- Flow/GeneratePro4: the four-image pro node now has node-local Fast/Pro/Ultra selection, persists `modelProvider`, and previews run credits using the connected reference-image count capped by shared model-tier limits.
- AI Chat: `/api/ai/text-chat` response `metadata` is preserved on chat messages/context, and context prompts now instruct the model to answer the current user input directly without exposing internal intent analysis.
- Backend AI: non-Gemini `/api/ai/text-chat` responses now pass through `webSearchResult` and `metadata`; credit request params preserve explicit `channelHint`; provider video OSS transfer cache now has TTL and max-entry cleanup.
- Credits/Tool Selection: `/api/ai/tool-selection` now skips credit deduction entirely; Gemini tool-routing no longer consumes user credits.
- Credits Config: `gemini-tool-selection` default `creditsPerCall` is now `0` to prevent accidental charge paths.
- My Credits UI: transaction row metadata now prioritizes showing quantity (`数量：xN`) before route/model and removes aggressive truncation, so grouped multi-image deductions are auditable at a glance.
- Credits/Text: `gemini-prompt-optimize` uses the same route matrix as `gemini-text` (`normal: 5`, `stable: 10`; Fast/Pro/Ultra unified per route).
- Credits/Image Output Count: backend deduction now supports `unit credits × outputImageCount` for Gemini Banana image generate/edit/blend service types when requests carry multi-output count.
- Flow/My Credits: route-aware credits calculation now covers `promptOptimize`; `/my-credits` transaction items now show route channel label (`普通/尊享/官方`) and backend billing remark for clearer route-pricing audit.
- Gemini text billing: `gemini-text` follows normal/stable route pricing in backend deduction and preview quote (`normal: 5`, `stable: 10`; Fast/Pro/Ultra unified per route), and text-chat credit request forwards `providerOptions` so route info is preserved.
- Flow/Text Chat: run-button credit display for `textChat` node is now route-aware and tier-aware, aligned with backend Gemini text billing.
- Banana image billing: aligned normal/stable route resolution pricing across backend deduction tables and frontend credit displays (`FlowOverlay` + `FloatingHeader`) for generate/edit/blend fast/pro/ultra tiers, including stable ultra `1K/2K` and stable fast baseline.
- Banana image resolution routing: normalized `imageSize` tokens (`0.5K/1K/2K/4K`, case-insensitive input) before frontend request send, backend provider mapping, and Tencent VOD `OutputConfig.Resolution` submission to avoid selected `4K` being downgraded to fallback `1K`.
- Flow/Edge Reconnect: fixed legacy flow edge hydration where `sourceHandle` values like `image` / `image1` were not normalized to current handle ids (`img` / `img1`) on reopen, which could make existing node links appear disconnected after page load. Added source-handle normalization in Flow edge mapping and a compatibility output handle for `ImageCompressNode` (`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/nodes/ImageCompressNode.tsx`).
- AI Image Pipeline: 生图/改图/融合链路新增“成功结果必须包含有效图像载荷”校验；当上游返�?`HTTP 200` 但无 `imageData/imageUrl` 时，后端统一按失败处理并走退款路径，前端统一标记 `NO_IMAGE_PAYLOAD`，避免“显示成功但出图失败且重复扣分”�?
- Flow/Zoom: 修复节点文本输入区（`TextPrompt/TextPromptPro/Analysis/VideoAnalysis` �?`textarea`）内执行缩放时触发浏览器整页缩放的问题。当前按 `wheelZoomMode` 计算后，缩放手势会优先作用于画布；非缩放滚轮继续保留输入区原生滚动。同�?`GlobalZoomCapture` 已覆�?Flow 区域�?`gesturestart/gesturechange`，避免触控板 pinch 落到浏览器页面缩放（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/nodes/TextPromptNode.tsx`, `frontend/src/components/flow/nodes/TextPromptProNode.tsx`, `frontend/src/components/flow/nodes/AnalyzeNode.tsx`, `frontend/src/components/flow/nodes/VideoAnalyzeNode.tsx`, `frontend/src/components/canvas/GlobalZoomCapture.tsx`）�?
- Flow Clipboard: 针对部分浏览器下 `Ctrl/Cmd + Shift + V` 可能不稳定触�?`paste` 事件的问题，Flow 新增键盘层兜底；当内�?Flow 剪贴板已有节点数据时会直接执行“保留连线粘贴”（`frontend/src/components/flow/FlowOverlay.tsx`）�?
- Membership UI: 会员页年付入口不再硬编码为禁用状态，现按后端返回�?`billingCycle=yearly` 套餐动态启用；同时移除“年付即将开放”的固定文案，并让结算摘要按实际周期展示“年�?月卡”（`frontend/src/components/payment/MembershipPanel.tsx`）�?
- Video Provider: 修复 `viduq3-pro` 在收�?`reference2video` 请求时错误回退�?`text2video` 的问题。后端现已补�?Q3 �?`reference2video` 模式推断、endpoint 映射�?payload 组装，避免“明明传�?prompt 却被上游�?text_video 缺少 prompt”�?
- Flow/Video: `Seedance/Kling/Vidu/Wan/Sora2` 视频节点移除了运行态固�?`30%` 进度，统一改为使用 `GenerationProgressBar` �?5 分钟渐进模拟（运行期缓慢递增�?95%，成功后�?100%），避免“假进度�?30%”�?
- Flow/Image: 图片生成节点统一改为 `GenerationProgressBar` 动态渐进并支持配置时长，`Generate/GeneratePro/GenerateReference/Midjourney/Nano2/Seedream5/ViewAngle` 已切换为 `60s` 渐进�?`95%`（成功后�?`100%`）�?

### Added
- Admin/API Records: 后台 API 记录支持按用户关键词过滤，可匹配用户 ID、手机号、邮箱和昵称。
- Flow Clipboard: `GeneratePro / ImagePro / GeneratePro4` 的右键“复制节点”改为写�?Flow 剪贴板（不再直接生成副本），可配�?`Ctrl/Cmd + Shift + V` 使用“保留原连线粘贴”（`Ctrl/Cmd + V` 仍保持常规粘贴）�?
- Flow Model Switch: `Generate` / `Agent(generatePro)` 节点新增节点本地 `modelProvider` 持久化，节点�?Fast/Pro/Ultra 切换不再改写全局 `aiProvider`；同时全局设置/对话框切换会广播 `flow:sync-model-provider`，可一键批量同步相关节点（`generate/generatePro/generatePro4/analysis/textChat`）到统一模型档位�?
- Flow/Analysis: analysis node now has an independent Fast/Pro/Ultra model switch (node-local state), and no longer mutates global aiProvider.
- Flow/Text Chat: text chat node now has an independent Fast/Pro/Ultra model switch (`modelProvider`) and still participates in global model-tier sync.
- Flow/Analysis: analysis requests are pinned to Banana normal route in-node, so global normal/stable channel switching does not affect analysis execution.
- Flow/Analysis: analysis node now routes Fast/Pro/Ultra to the same text-model mapping as Text Chat (multimodal language model path), replacing prior image-model mapping.
- Credits: image-analysis pricing is now unified to 10 credits across Fast/Pro/Ultra (`gemini-2.5-image-analyze` / `gemini-image-analyze` / `gemini-3.1-image-analyze`) for preview and backend deduction consistency.
- Gemini/Banana Pricing: 统一模型管理默认目录与定价回�?migration 现按家族映射对齐 Gemini 图片模型价格，`gemini-2.5-*` 对齐 Nano Banana Fast、`gemini-image-* / gemini-3-pro-*` 对齐 Nano Banana Pro、`gemini-3.1-*` 对齐 Nano Banana 2；同时修�?`BananaProvider.analyzeImage` �?`gemini-2.5-flash-image-preview` 的旧 147 模型名归一化，避免图像分析继续命中未配置价格的 preview 型号�?
- Model Management Pricing: 新增 Prisma migration `202604140001_backfill_missing_managed_model_pricing_from_defaults`，按当前代码写死的默认配置回�?`model_provider_mapping_v2` 中缺失的统一模型管理 pricing，覆�?Banana 图片链路、Gemini 图像分析、Seedream5、Midjourney、Wan 2.6/2.7，以及按 `model` 维度补齐 Sora 2 �?pricing v2 规则�?
- Flow/Model Management: 图像分析节点默认配置改为挂接统一模型管理 `gemini-2.5-image-analyze`，并新增 Prisma migration `20260413203033_backfill_analysis_node_managed_routes_from_mapping` 回填既有 `NodeConfig.analysis` �?`modelKeys / managedModelKey / managedRoutes`，避免分析节点继续停留在�?`gemini-image-analyze` 单节点计费配置而无法命中统一模型路由�?
- 新增产品定价策略文档，统一整理三类积分、免费用户额度�?9/199/599 档会员权益与待确认规则（`frontend/docs/39-产品定价策略.md`）�?
- 新增面向官网/支付页的会员定价展示文案，包含标题、副标题、套餐卡片、对比表、积分说明与年费展示口径（`frontend/docs/40-会员定价展示文案.md`）�?
- Prisma migration fix: added `202604120001_fix_wechat_login_session_profile_columns` to backfill missing `WechatLoginSession.nickname` / `avatarUrl` columns that were omitted from the initial公众号扫码登录建�?migration, preventing `/api/auth/wechat-official/sessions/:id` from failing with Prisma missing-column errors on upgraded environments.
- Flow Credits Display: run-button credit badges now resolve with effective default parameters for video nodes and apply Kling 2.6/3.0 dynamic credit matrix so displayed credits match actual deduction.
- Workspace Safety: added global leave-risk warning banner and upgraded leave confirmation logic to cover both uploading tasks and running Flow tasks; leaving during in-flight tasks now warns about potential data loss.
- Runtime Stability: weak-network image delivery hardening for OSS/CDN resources, including adaptive timeout/retry in frontend image fetch (`imageSource.ts`) and proxy upstream timeout/retry in backend `/api/assets/proxy`.
- Runtime Stability: custom CDN host `tai.tarvas.cn` added to frontend managed/proxy allowlist for direct public URL and fallback proxy compatibility.
- Admin/Model Management: 后台“系统设置”新增“统一模型管理”tab，可直接编辑完整 `model_provider_mapping_v2` JSON，并支持通过 `models[].vendors[].metadata.specPricing` 配置按规格匹配的积分规则；默认模型目录补齐平台内图片模型（Nano Banana Fast/Pro/2、图像编辑、图像融合、Gemini 图像分析），模型列表新增搜索与类型筛选，图片规格积分按模型能力维度展示，不再只覆盖视频模型�?
- Seedance 2.0 模式参数补齐：模型管�?V2 请求体新�?`video_mode` 字段，前端模式选择可完整传递至方舟上游�?
- 认证系统新增“公众号扫码登录”闭环：后端支持带参数二维码会话、微信公众平台回调验签与 `subscribe/SCAN` 自动登录；前端登录页新增公众号扫码二维码面板与轮询消费登录会话�?
- Credits Backend 基础设施新增多形态积�?groundwork：Prisma 增加 `CreditLot` / `CreditConsumePolicy`，`CreditTransaction` 增加 lot / policy 审计字段；后端新�?`credit-lot-policy.ts` 用于 lot 过滤、优先级排序和扣减规划�?
- Credits Backend 已将三条发放链路接入 lot：充值成功、管理员补发、新用户注册赠送；当前均按 permanent lot 落库，为后续切换�?lot 真值扣减做准备�?
- Credits Backend 进一步接入每日签�?lot 化、hybrid lot 扣减�?lot 级退款恢复；`CreditConsumePolicy` 支持读取 `global_default` 配置并在 migration 中完成初始化�?
- Membership Backend P0 最小闭环：新增 `MembershipPlan` / `UserMembershipSubscription` / `MembershipEntitlementSnapshot`，`PaymentOrder` 支持 `membership` 订单类型；支付成功后可激�?续期订阅，并发放 `membership_bound` 积分 lot�?
- Membership Backend P1 补齐到期收口：新增会员到期小时级扫描任务；过期订阅会被标�?`expired`，其 `membership_bound` lot 会归零并写入 `membership_expire` 流水，权益快照回落到 `free/inactive`�?
- Membership Backend P1 继续补齐权益调度：新增每日赠送积分衰减任务（`gift_decay`）和年费会员月度额度刷新任务（`membership_refresh`），均由 `MembershipSchedulerService` 驱动�?
- Credits/Membership Backend 进一步对齐定价策略：新增免费用户月度额度发放（`free_monthly_quota`）闭环，默认消费优先级调整为 `月卡 -> 赠�?-> 固定`，`membership_credit_policy` 新增 `freeUserMonthlyQuotaCredits` 配置项�?
- Credits/Membership Backend 继续对齐签到策略：免费签到继续走策略配置，活�?VIP 的签到奖励改为只读取当前会员套餐 `dailyGiftCredits`，不叠加免费签到额度；第 7 天支持按倍率发放�?
- Membership Backend 新增读接口：`GET /api/membership/current` 返回当前订阅/套餐/权益聚合视图，`GET /api/membership/entitlement` 返回当前权益快照，供前端会员页接入�?
- 认证系统新增观猹 OAuth2 登录：后端增�?`/api/auth/watcha/authorize` + `/api/auth/watcha/callback`，支持授权回调后自动登录、绑�?创建本地账号（`watchaUserId`）�?
- 登录页在“登录”按钮下方新增观猹入口按钮，复用后端授权跳转链路并支持回调错误提示�?
- 工作流历史版本：新增 `WorkflowHistory` 表（�?`userId + projectId + updatedAt` 复合主键），后端提供查询接口；前端右上角增加 n8n 风格历史按钮与“恢复并保存”交互�?
- 画布�?AI 对话框支�?JSON 复制/导入（右�?+ `Ctrl/Cmd+Shift+C/V`），导出内容�?`Project.contentJson` 保持一致�?
- Flow 新增 `MiniMax 音乐生成` 节点（`minimaxMusic`）：支持 `prompt`、`lyrics`、`isInstrumental`、`lyricsOptimizer`，输出音�?URL 并支持历史回�?下载；后端新�?`POST /api/ai/minimax-music`，接�?MiniMax `music_generation` 接口并纳入积分服�?`minimax-music`�?
- 新增用户模板云端持久化：后端增加 `UserTemplate` 数据模型�?`/api/user-templates` 鉴权 CRUD，前端“我的模板”从本地 IndexedDB 优先切换为后端存储（保留本地回退与迁移）�?
- 前端右侧库面板新增双标签：`全局历史` �?`手动素材`，全局历史支持搜索、类型筛选、页码分页（`1 2 ... N`）、拖�?发送到画板；同时修复库面板内容区在部分视口下无法下滑的问题�?

### Changed
- AI Gemini 3.1 routing: backend text/analyze defaults now use `gemini-3.1-pro-preview`; the legacy `gemini-3.1-pro` APIMart facade is mapped to the preview upstream ID by `new-api/patches/2026-07-20/001-map-gemini-31-pro-to-preview.sql`, preventing the facade name from producing repeated upstream 503 errors.
- Membership/Payment UI: `MembershipPanel` 的积分充值入口从“仅月卡会员”调整为“任�?active 会员（含年卡）或白名单用户（`noWatermark`）可见”，并同步更新充值区提示文案（`frontend/src/components/payment/MembershipPanel.tsx`）�?
- AI Text Model Routing: Fast/Pro/Ultra 文本模型映射更新�?`banana-2.5 -> gemini-2.5-flash`、`banana -> gemini-3-pro-preview`、`banana-3.1/nano2 -> gemini-3.1-pro-preview`；前�?`auto` 工具选择请求现在显式携带文本模型，且 Banana Ultra �?147 �?Apimart 通道统一使用 `gemini-3.1-pro-preview`�?
- Flow/Performance: workflow 画布在大节点量场景下启用自适应性能策略：`onlyRenderVisibleElements` 默认改为开启，并在节点数较大时自动强制“仅渲染可见元素”；同时大图模式会自动关闭节点吸附对齐，减少拖拽时的全图对齐计算开销（`frontend/src/stores/flowStore.ts`, `frontend/src/components/flow/FlowOverlay.tsx`）�?
- Flow/Performance: 优化节点局部更新与连线扫描热点。`FlowOverlay` �?`flow:updateNodeData` 改为按节�?id 定位并只更新目标节点，避免每�?patch 全量 `map` 节点数组；`Generate/GeneratePro` 输入图选择器改为单次遍历边并优先读�?`nodeLookup`，`GenericVideo` 将多�?`edges` 扫描合并为一次统计，减少大图场景的重复计算（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/nodes/GenerateNode.tsx`, `frontend/src/components/flow/nodes/GenerateProNode.tsx`, `frontend/src/components/flow/nodes/GenericVideoNode.tsx`）�?
- Flow/Performance: `ImageNode` 进一步收�?store 热点读取。将 `hasInputConnection` �?`connectedFrameImage` 合并为单�?selector（共享边/节点索引），并把 `imageSplitCropInfo` 的链路解析改为使用预构建 `nodeById` �?`img` 入边索引，减少重�?`edges.find` / `getNodes().find` 扫描（`frontend/src/components/flow/nodes/ImageNode.tsx`）�?
- Flow/Performance: `ImageNode` 节点卡片展示改为“缩略图优先、原图兜底”，避免节点视图优先加载原图导致的解码与重绘开销（`frontend/src/components/flow/nodes/ImageNode.tsx`）�?
- Flow/Performance: 优化导入�?JSON 后的拖拽链路。拖拽期间的 `nodes/edges` 同步 effect 现在会在转换前直接短路，避免每帧执行 `rfNodesToTplNodes/rfEdgesToTplEdges`；同时导入模板时会将节点 `history` 数组压缩为最新一条，降低运行态对象体积与后续重渲染开销（`frontend/src/components/flow/FlowOverlay.tsx`）�?
- Flow/Performance: 继续优化大图拖拽路径。`collapsedChildToGroupId` 改为签名缓存，避免普通拖拽时触发全量边映射重算；`nodesWithHandlers` 引入按节点对象命中缓存，减少每帧对全量节点重新包装；节点数较大时自动隐藏 `MiniMap` �?`MiniMapImageOverlay`，降低缩略图层与全图映射的额外开销（`frontend/src/components/flow/FlowOverlay.tsx`）�?
- Flow/Performance: 恢复 `MiniMap` 常驻显示，仅在大图场景自动关�?`MiniMapImageOverlay` 图片叠加层；并优化双�?触控板缩放链路：`Canvas -> Flow` 视口同步改为 `RAF` 合帧，且缩放时将 `pan/zoom` 合并为单�?store 写入，减少缩放过程的重复 `setViewport` 与重绘（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/canvas/GlobalZoomCapture.tsx`）�?
- Flow/Performance: 关闭“仅渲染可见”的自动强制策略，并�?`flow-settings` v2 默认值回退为全量渲染（`onlyRenderVisibleElements=false`），减少节点进入视窗时的重挂载抖动；前端开关改为纯手动控制（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/stores/flowStore.ts`）�?
- Flow/Performance: 按需恢复“仅渲染可见”策略（含大图自动强制开启）；`flow-settings` 升级�?v3 并将 `onlyRenderVisibleElements` 默认恢复�?`true`，工具栏开关在大图场景显示“自动”状态（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/stores/flowStore.ts`）�?
- Flow/Performance: 新增“低缩放降级”策略。节点数达到阈值后，缩�?`<=40%` 自动进入低细节模式（`45%` 退出滞回）：节点缩略图改灰色占位、`SmartImage` 暂停图片解析转换、关键裁切缩略图 `canvas` 停止渲染；同时在该模式下隐藏连线�?MiniMap（节�?UI 保留），进一步降低全图缩小时�?SVG 重绘与样式计算开销（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/FlowRenderModeContext.tsx`, `frontend/src/components/ui/SmartImage.tsx` 及相关节点组件）�?
- Backend/Video Provider: 统一放宽视频生成接口 `VideoProviderRequestDto.prompt` 校验上限，从 `2500` 提升�?`5000` 字符，覆�?Seedance/Kling/Vidu 共用链路（`backend/src/ai/dto/video-provider.dto.ts`）�?
- Membership/Credits: removed frontend auto check-in at app bootstrap. Daily reward now requires an explicit user check-in action, and paid-tier `dailyGiftCredits` is defined as the member's daily check-in credit amount rather than an automatically issued daily grant.
- Credits Detail UI: `My Credits` transaction list and Admin `细分积分明细` now show `模型` under each record item, using API usage model when available and `--` fallback when absent.
- AI Analyze/Text defaults: `ai.controller` now defaults text/analyze model to `gemini-3.1-pro`, while `banana-2.5` analyze keeps `gemini-2.5-flash-image-preview`; Banana image-analyze adds quota-aware fast fallback (`3.1-pro -> 3-pro-image -> 2.5`) and stops same-model retries on explicit 429/quota errors.
- Flow / Agent Pro Node: replaced the run-toolbar resolution control from `NodeSelect` dropdown to chat-style `HD` button + segmented popup (`Auto/1K/2K/4K`, and `0.5K` for Ultra), with matching interaction (outside-click close, active state, and value persistence to `imageSize`).
- Flow/Video: 腾讯渠道 `Kling O3` 自定义分镜改�?C 端可用上传交互（图片/视频上传替代手填 URL），运行时会把节点上传素材并�?`referenceImages/referenceVideo` 并按腾讯文档校验（图片上�?`7`，视频参考场景图片上�?`4`，视频时�?`3-10s`），确保 FileInfos 参数可直接对齐下发（`frontend/src/components/flow/nodes/KlingO3VideoNode.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`）�?
- Membership/Credits: `VIP 69` no longer participates in legacy automatic daily-gift issuance, and now follows the same manual check-in reward path as other paid tiers. `dailyGiftCredits` is treated as check-in credits instead of an auto grant; frontend `/my-credits` still hides legacy `VIP 69 ... 每日赠送积分` rows.
- Credits/Quota: 免费用户生成配额改为按“是否存�?`paymentOrder.status=paid`”统一判定；未付费用户默认执行 `日生�?0、月生图100、日视频3、月视频10`（UTC 口径），管理员角色仍豁免（`backend/src/credits/credits.service.ts`）�?
- Credits/Quota: 免费用户�?`Run` 触发超限时，后端错误文案统一追加“免费额度已用尽，请前往充值，享有更多权限后可继续生成”，覆盖�?月图与日/月视频四类上限场景（`backend/src/credits/credits.service.ts`）�?
- Chat/Banana route: stable (Tencent) now applies explicit capability guards: manual `Analysis` mode is hidden/blocked, Tencent reference-image limits are enforced (Fast=3, Pro/Ultra=14), and auto tool-selection no longer picks `analyzeImage` on stable route.
- Flow/Video: disabled Run-button hover credit swap for video nodes (e.g. Kling, Vidu, Seedance). Hover/focus now keeps `Run` text and no longer shows points badge in-place (`frontend/src/components/flow/flow.css`).
- Flow/Video: 修复 `Seedance 2.0` 在切换到 `多图参�?/ 智能多帧` 后仍只能连接 1 张上游图片的问题；节点现会渲染与 `FlowOverlay` 分槽逻辑一致的 `image-slot-*` 目标句柄，确保多图连线可实际落到独立 slot（`frontend/src/components/flow/nodes/GenericVideoNode.tsx`）�?
- Flow/Video: `Seedance 2.0` �?`多图参�?/ 智能多帧` 现改为显式展示全部图片槽位句柄（最�?`9/10` 个），方便直接看到当前模式的最大接图数量与空闲 slot（`frontend/src/components/flow/nodes/GenericVideoNode.tsx`）�?
- Flow/Video: `Seedance 2.0` 改为“最大输入能�?+ 自动推导模式”；前端移除手动模式切换，固定展�?`text / 9 �?/ 尾帧 / video / audio` 句柄，并按当前连线自动推�?`video_mode`，旧 `smart_frames` 配置自动兼容�?`reference_images`（`frontend/src/components/flow/nodes/GenericVideoNode.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`, `backend/src/admin/services/node-config.service.ts`）�?
- Flow/Video: `Seedance 2.0` 节点补齐官方规格，新�?`Seedance 2.0 Fast` 模型选择、模式化句柄（文�?首帧/首尾�?多图/视频/音频组合）、`1-9` 图全能参考、`2-10` 智能多帧、`4-15s` 时长�? 种比例和 `480P/720P` 分辨率配置；运行时同步支持图/视频/音频多模态请求拼装（`frontend/src/components/flow/nodes/GenericVideoNode.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/services/videoProviderAPI.ts`）�?
- Backend/Admin: Seedance 2.0 模型管理与默认节点配置同步升级，`seedance-2.0` 统一支持 `seedance-2.0 / seedance-2.0-fast` 两个模型别名，请求路由按 `seedanceUpstreamModelId` 动态下发到官方 `260128 / fast-260128` 模型 ID，并修正后台默认能力描述、输入模式和输出规格（`backend/src/ai/services/video-provider.service.ts`, `backend/src/ai/services/model-routing.service.ts`, `backend/src/admin/services/node-config.service.ts`, `frontend/src/pages/Admin.tsx`）�?
- 认证页移动端适配：`/auth/login` �?`/auth/register` 在小屏下改为可纵向滚动的顶部对齐卡片，收紧内边距，三标签切换改为紧凑布局，验证码区和协议区适配窄屏换行，避免登�?注册页在手机端出现横向挤压和底部内容被遮挡（`frontend/src/pages/auth/Login.tsx`, `frontend/src/pages/auth/Register.tsx`）�?
- 登录页与登录弹窗统一改为三标签结构：`微信登录 / 密码登录 / 验证码登录`，默认进入微信登录；公众号扫码登录不再与手机号表单同时展开，减少界面拥挤与选择成本（`frontend/src/pages/auth/Login.tsx`, `frontend/src/components/auth/LoginModal.tsx`）�?
- OpenObserve `backend_request` 写入前新增请求体整体长度上限：`body` 序列化后若超�?`4096` 字符，会改写为包�?`preview` / `originalLength` 的摘要对象，避免完整 base64 请求体原样落�?`backend_requests`；可通过 `OPENOBSERVE_BACKEND_REQUEST_BODY_MAX_LENGTH` 调整（`backend/src/telemetry/openobserve-telemetry.service.ts`）�?
- 公众号明文模式回调新�?OpenObserve 结构化事件日志：收到 `/api/auth/wechat-official/callback` 时会把原�?XML 明文写入 `backend_events` 流，并在命中扫码登录授权后追加一条授权成功事件，便于直接�?OpenObserve 中排查公众号回调内容（`backend/src/auth/auth.service.ts`, `backend/src/telemetry/openobserve-telemetry.service.ts`）�?
- OpenObserve 改为默认保留明文请求日志并在生产默认开启：`backend_requests` 新增原始请求�?请求体，`upstream_requests` 不再对文�?header/body 做脱敏或截断，`frontend_error` 前端上报在生产默认开启，后端 tracing 也改为生产默认启用（`backend/src/telemetry/*`, `frontend/src/bootstrap/runtimeStability.ts`）�?
- Canvas：`ImageContainer` 的“高清放大”现在会先读取原图尺寸并推导最近似长宽比，一并传�?`gemini-3-pro-image-preview`；同时强化提示词，明确要求保持原始宽高比、禁止裁�?补边/拉伸/改构图，降低 4K 放大时输出尺寸漂移的概率（`frontend/src/components/canvas/ImageContainer.tsx`）�?
- Membership Backend 调整到期口径：订阅积分优先消耗，会员到期时重置订阅积分；免费用户继续�?30 天周期发�?`freeUserMonthlyQuotaCredits`（默�?`500`）�?

### Fixed
- Referral / Credits: 手动签到接口 `/api/referral/check-in` 现已复用 `CreditsService.claimDailyReward`，并沿用同一�?3AM 业务日、事务锁与幂等判断，避免重复发放�?
- Workspace / Membership Entry: 顶栏积分入口改为就地弹出 `MembershipPanel`，不再通过 `/membership` 路由切换页面；支付成功后仅刷新积分状态并关闭弹窗（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Backend / Seedance 2.0: 修正 `seedance_api` 直连时的 `resolution` 映射，Seedance V2 请求会把前端/节点里的 `480P/720P` 规范成上游要求的 `480p/720p`，避免规格已透传但因分辨率值格式不匹配被方舟拒绝（`backend/src/ai/services/video-provider.service.ts`）�?
- Backend / Seedance 2.0: �?`seedance_api` 直连�?`r2v` 请求增加分支保护，检测到参考图/视频/音频模式时自动省�?`resolution`，避免方舟返�?`the parameter resolution ... is not valid for model doubao-seedance-2-0 in r2v`（`backend/src/ai/services/video-provider.service.ts`）�?
- Backend / Model Routing: 修复数据库中旧版 `model_provider_mapping_v2` 覆盖默认 Seedance 2.0 V2 metadata 时丢失规格字段的问题；现�?`requestProfile` 做默认值合并，旧配置也会自动补�?`duration / video_mode / resolution / generate_audio` 等字段（`backend/src/ai/services/model-routing.service.ts`）�?
- Flow / Seedance 视频节点：新增节点级时长校准。画布内视频节点现在会为 Seedance 写入默认有效时长，并在模型切换或历史节点载入时将非法 `clipDuration` 自动修正到最近可用规格，避免时长面板已选择但运行请求未携带有效 `duration`（`frontend/src/components/flow/nodes/GenericVideoNode.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`）�?
- AI Chat / Seedance 2.0: 修复聊天视频生成链路未显式透传 `seedanceModel` �?`video_mode` 的问题；聊天面板视频时长选项同步校正�?`4/5/6/8/10/12/15s`，确保长宽比/时长等规格可以随请求带到上游（`frontend/src/stores/aiChatStore.ts`, `frontend/src/components/chat/AIChatDialog.tsx`）�?
- 公众号扫码登录改用微信推荐的稳定 `stable_token` 接口获取全局 `access_token`，并在生成登录二维码遇到 `access_token is invalid or not latest` 时自动强制刷新后重试一次，降低多实例或第三方系统并发刷�?token 导致的二维码生成失败�?
- 后台权限新增 `normal_admin`（普通管理）角色：后端仅放行 `概览、用户管理、API统计、API记录、公共模板、水印白名单` 对应接口，`admin` 仍保留全量后台权限（`backend/src/admin/admin.controller.ts`, `backend/src/admin/dto/admin.dto.ts`）�?
- 后台页面按角色显�?Tab：`normal_admin` 只显�?`概览 / 用户管理 / API统计 / API记录 / 公共模板 / 水印白名单`；并在“用户管理”中隐藏“角�?状态”列与“详�?删除”按钮（`frontend/src/pages/Admin.tsx`, `frontend/src/components/layout/FloatingHeader.tsx`）�?
- 工作流历史恢复新增来源标记：从历史版本“恢复并保存”后，新写入�?`WorkflowHistory` 会记�?`restoredFromUpdatedAt/restoredFromVersion`，前端历史列表可直接看到“恢复自哪个版本”，避免恢复生成的新记录与普通保存记录难以区分（`backend/src/projects/*`, `frontend/src/components/workflow-history/WorkflowHistoryButton.tsx`, `frontend/src/services/projectApi.ts`）�?
- Backend `WorkflowHistory` 新增 7 天保留策略：项目历史查询仍返回当前项目全部现存记录，但由 `projects` 定时任务每日凌晨物理清理 7 天前数据，并�?`updatedAt` 增加索引以降低批量删除成本（`backend/src/projects/projects.service.ts`, `backend/src/projects/projects-scheduler.service.ts`, `backend/src/projects/projects.module.ts`, `backend/prisma/schema.prisma`）�?
- Workspace 顶部右侧工具区恢复手动保存与工作流历史入口：`ManualSaveButton` �?`WorkflowHistoryButton` 重新挂载�?`FloatingHeader`，用户可再次直接保存并查�?恢复工作流历史（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Flow/Admin：将 `Vidu` 视频节点收拢为单一 `viduVideo` 入口，当前仅保留 `Q2 / Q3` 两档；移除除 `vidu-q2 / vidu-q3` 外的其余 Vidu 型号配置和暴露入口（`frontend/src/pages/Admin.tsx`, `backend/src/admin/services/node-config.service.ts`, `backend/src/ai/services/model-routing.service.ts`, `backend/src/ai/services/video-provider.service.ts`）�?
- Flow：修正节点添加面板分组逻辑，不再把所�?`category: "input"` 节点提前归入“文字类节点”；`video` 输入节点现在会按真实节点类型显示在“视频类节点”（`frontend/src/components/flow/FlowOverlay.tsx`）�?
- Workspace 顶部项目名区域新增快�?`+` 新建入口：在当前项目名称右侧可一键新建项目；项目下拉中的“新建项目”同步复用同一创建逻辑并增加防连点状态（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Flow: tightened connection validation in FlowOverlay so text handles (text/prompt/response-text) and image handles (img/image/image*) are no longer cross-connectable by source node type alone.
- Flow: fixed Kling video run-path image collection to include `image-2` (end frame) and enforce handle order (`image` -> `image-2`), so Kling 3.0 Pro start/end frame mode can take effect.
- AI `generate-image`：当上游仅返回外�?`imageUrl` 时，统一改为后端拉取并转�?OSS 后再返回；管理员/白名单仍可跳过水印，但不再直返第三方临时链接，减少云端历史过期裂图（`backend/src/ai/ai.controller.ts`）�?
- Credits Backend: `updateApiUsageStatus` 增加状态机保护，禁�?`failed -> success` �?`success -> failed` 反向回写，减少超时自动退款与晚到成功回写造成的状�?账务不一致（`backend/src/credits/credits.service.ts`）�?
- Frontend `/my-credits`: “今日消�?/ 最�?7 天消�?/ 趋势图”改为净消耗口径（`spend - refund`，最�?0），避免失败后已退款流水仍被计入消耗（`frontend/src/pages/MyCredits.tsx`）�?
- Flow：节点添加面板与快捷连接候选统一隐藏 `sora2Video` / `sora2Character` / `nano2`，不再展�?`Sora 2`、`Sora2 Character` �?`Nano2` 入口（`frontend/src/components/flow/FlowOverlay.tsx`）�?
- AI Analyze：`POST /api/ai/analyze-image` 增加 `sourceImages` 多图输入（兼容原 `sourceImage` 单图）；Flow `Analysis` 节点同步支持多图连线分析，`gemini/gemini-pro/banana` 按多文件联合分析，`midjourney describe` 对多图输入返回明确不支持错误�?
- Flow Analysis：`text` 句柄支持多条 Prompt 连线并在运行时串联拼接（不再被新连线覆盖）�?
- AI 图像调用（`generate-image` / `edit-image` / `blend-images`）前端自动重试从 3 次收敛为 1 次，避免网络抖动时同一次用户操作触发多条积分扣�?退款流水；失败重试由后�?provider 内部策略承接（`frontend/src/services/aiBackendAPI.ts`）�?
- Canvas 右键菜单中的 JSON 操作改为直接复用 Flow「我的模板」导�?导出链路：`导出画布 JSON` 触发 `flow:export-template-request`，`导入画布 JSON` 触发 `flow:import-template-request`；同�?`FlowOverlay` 新增 `flow:export-template-request` / `flow:import-template-request` / `flow:import-template-json` 事件监听，统一走同一套导入导出实现（`frontend/src/components/canvas/DrawingController.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`）�?
- Flow `Multi Generate`（`generate4`）节点移�?`Count` 配置，运行轮次固定为 4；新建节点初始化数据不再写入 `count` 字段，避免配置面板与实际行为不一致（`frontend/src/components/flow/nodes/Generate4Node.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/types.ts`）�?
- Credits 页面（`/my-credits`）概览卡片右上角改为“立即充值”按钮（点击弹出 `PaymentPanel`）；同时顶部“我的积分”入口图标升级为金币高光样式（`frontend/src/pages/MyCredits.tsx`, `frontend/src/components/layout/FloatingHeader.tsx`）�?
- Credits 充值弹窗布局微调：左侧套餐区域补充底部留白，视觉更舒展（`frontend/src/components/payment/PaymentPanel.tsx`）�?
- Workspace 保存状态提示位置调整：不再在画布顶部常驻显示，改为在设置首页（Workspace）用户信息区展示（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Workspace 顶部右侧工具区新增“积分”入口（图标 + 当前余额），并与设置弹窗“积分详情”复用同一跳转逻辑，统一打开 `/my-credits`（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Flow：节点拖拽新增自动对齐（边缘/中心吸附）与参考线展示，复用图片自动对齐算�?`detectAlignments/deduplicateAlignments`，并接入全局开�?`snapAlignmentEnabled`（`frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/flow.css`）�?
- Workspace 设置弹窗：切换左侧分组后，右侧内容区滚动位置会重置到顶部，不再记忆上一次分组的滚动位置（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Canvas：`ImageContainer` 图片操作新增“提取调色板”，点击后按当前图片提取 6 个主色，并在原图右侧生成独立调色板图片（走快速上传链路，最终持久化为远程引用）�?
- Canvas 绘制新增 `Shift` 融图交互：在仅选中 1 张图片且使用 `free/line/rect/circle` 绘制时，按住 `Shift` 完成绘制会将图形直接烘焙进该图片（含填充）；本地即时替换后后台上传并自动升级为远程引用，失败时回退保留原始图形（`frontend/src/components/canvas/DrawingController.tsx`）�?
- Canvas 绘图面板新增线条样式选项：`实线 / 虚线 / 点画�?/ 手绘风（两头粗中间细�? 手绘风（中间粗两头细）`；手绘风�?`free/line` 下会把中心线转换为闭合轮廓路径，并在 SVG 导出时保�?`stroke-dasharray` / `stroke-dashoffset`（`frontend/src/components/toolbar/ToolBar.tsx`, `frontend/src/stores/toolStore.ts`, `frontend/src/components/canvas/hooks/useDrawingTools.ts`, `frontend/src/components/canvas/DrawingController.tsx`）�?
- 管理后台「付费用户」列表新增白名单状态透出：后�?`GET /api/admin/paid-users` 返回 `noWatermark`，前端状态列对白名单用户显示 `VIP`（`backend/src/admin/admin.service.ts`, `frontend/src/services/adminApi.ts`, `frontend/src/pages/Admin.tsx`）�?
- Workspace 顶部帮助入口改为悬停下拉：问号按钮不再直接跳转，改为 hover 后显�?`用户手册` �?`更新日志` 两个链接项（`frontend/src/components/layout/FloatingHeader.tsx`）�?
- Workspace 外观设置：新用户默认 `风格样式` 改为 `网格`（`GridStyle.LINES`），用户手动切换后的样式继续按现有本地偏好持久化（`canvas-settings` / `tanva-view-settings`）保留�?
- Flow `ImageSplit` 新增“分割模式”配置：支持 `智能分割` �?`自定义网格`；`自定义网格` 可按 `列×行`（如 `4×2`）固定切分，并自动同步输出端口数量（总数限制 `<=50`）�?
- AI 生成分辨率选项调整：Pro（`banana` / `gemini-pro`）重新开�?`1K / 2K` 选择，不再固�?`4K`；聊天面板与 Flow 生成节点（`GenerateNode` / `GenerateProNode` / `GeneratePro4Node`）保持一致�?
- Credits: 调整图像编辑/融合计费与名称展示。Ultra（`gemini-3.1-image-edit`/`gemini-3.1-image-blend`�?.5K=20�?K=45；Pro（`gemini-image-edit`/`gemini-image-blend`�?K=40�?K=60；对应服务名更新�?`（Ultra）` / `（Pro）`，以便前端积分流水直接区分模式�?
- Credits/API: `GET /api/credits/transactions`（含管理员对应接口）新增返回 `provider` �?`model`，并继续返回 `channel`，用于前端直接展示“渠�?+ 模型”�?
- AI Analyze: `POST /api/ai/analyze-image` 计费链路补充 `aiProvider/channelHint` 入库，避免部分图像分析流水缺失渠道信息�?
- Frontend `/my-credits`: 交易列表“项目”行新增模型展示，与渠道并列显示（`渠道：X · 模型：Y`）�?
- Credits/Video Async：补齐异步视频积分状态收敛链路（新增 `POST /api/ai/video-task-success` 成功回写；`generate-video-provider` 创建失败退款兜底；pending 超时自动退款覆盖视频服务，默认 30 分钟）；`/my-credits` 交易列表新增状态列，`pending` 显示黄色“处理中”�?
- Credits/Video Async：新增视频自动退款分界线，默认仅处理 `2026-03-28T00:00:00.000Z` 之后创建�?`pending` 记录（可通过 `CREDITS_PENDING_VIDEO_REFUND_CUTOVER_AT` 覆盖，`off/none/0` 关闭），避免上线时历史记录批量退款�?
- Flow�?�??�?�??�?��?��?�??�??�?�?�?�?��?��??�?�??叠�?�?保�??�??�?卡�??�?�?�??子�??�?��?��?��?并保�??�?�?�?�??�?��??�?线�?端�?��?��?�?��??�?�??�?��?�?�??叠卡�??�?��?��?示�?�??�?��??缩�?��?��?�?�?`frontend/src/components/flow/FlowOverlay.tsx`�?�`frontend/src/components/flow/nodes/NodeGroupNode.tsx`�?�??
- Flow�?修复�??�?�?��??�?�?�?�??换�?�?线�?常�?失�??�?��?�?�??叠�?��?�??�?线�?�为 `hidden`�?保�??�??�?edge id�?�?�?�?�?可稳�?恢复�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- �?��?�积�??页�??积�??记�?�?�表格�?��?�??�?��?积�??�?��??�?使�?�每条交�??�?? `balanceAfter`�?�?�?管�?�??�??积�??详�??�?�中�??�?额�?示保�?��?�?��?`frontend/src/pages/MyCredits.tsx`�?`frontend/src/i18n/locales/zh-CN.ts`�?`frontend/src/i18n/locales/en-US.ts`�?�??
- 管�?�?台�?��?��??表�??�??积�??详�??�?�弹�?�?��?�??�?�??积�??�??�?�?�模�?�?对齐�?��?�端积�??�??�?�?示�?项�?�?积�??/�??�?��?��?�?�?�费�?��?��?�?并�?��?�??�?��?积�??�?�?�?��?�?额�?�?��?示�?�?端�?��?管�?�??�??�?��?��?�询积�??流水�?�口�?`GET /api/admin/users/:userId/credits/transactions`�?�??
- Canvas�?�?��??�?�?右侧缩�?��?��?�为项�?�级�??页�??�?�载�?不�?��?��?��??�?�?��?�??史�?`frontend/src/components/canvas/ImageContainer.tsx`�?�??
- Canvas�?�??中�?��??�?步�??AI 对话�?�?��?�?�??使�??`remoteUrl`�?缺失�?��?OSS key 转为可访�??URL�?`frontend/src/components/canvas/DrawingController.tsx`�?�??
- AI 对话�?�?�?�?�?�渲�??�?��?�?��??key 转为可访�??URL�?避�?��?��?`/projects/...` 导�?��?��??空�?��?`frontend/src/components/chat/AIChatDialog.tsx`�?�??
- Canvas�?�?传�??�??�?�确�?`remoteUrl` 为�?�??OSS URL�?�?��?`VITE_ASSET_PUBLIC_BASE_URL`�?�?避�?��??中�?��??只�?��?key�?`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Canvas�?�?传�??�??�?�?`imageData.url` �?�??使�?��?�? URL�?避�?��??中�?�仍落�?�?key�?`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Canvas�?�?��??�??�??�?传�?�?��?�?��?�触�?�?次保�?�?`frontend/src/components/canvas/hooks/useQuickImageUpload.ts`�?�`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Canvas�?�?��?��?传�?��??�?�?��?�??�?�项�?��?��?�??史�?确保�?�?�??表可见�?`frontend/src/components/canvas/ImageUploadComponent.tsx`�?�??
- Canvas�?�?�?�??�?��?传�?�?��?补�??项�?��?��?�??史�?`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Canvas�?Paper 反序�??�??�?�强�?�对�?�?�?��??走代�?�?避�?�跨�??空�?��?`frontend/src/services/paperSaveService.ts`�?�??
- Flow�?Image �??�?��?��?�??�?�?��?��?�板�?��??�?��?�?��?��?�?�?��?��??�?源�?�?��?�?��?��?��?�?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- AI 对话�?�?对话�?�??容�?�右�?�恢复为浏�?�?��?认�?�?�?不�?��?示�?��?�?�?�?�?`frontend/src/components/chat/AIChatDialog.tsx`�?�??
- AI 对话�?�?�??�?�模式�??�?��??�?��?�禁�?�不可�?�项�?�?�?��??�?�提示不�?��?��??�?��??�?��?�并�?��?��??�?? Auto�?`frontend/src/components/chat/AIChatDialog.tsx`�?�??
- AI 对话�?�?�?��?/�?�?�?�源�?�为�?�? URL �?��?�??�?�传�?端�?不�?�序�??�??�?base64�?`frontend/src/stores/aiChatStore.ts`�?�??
- Flow�?Image Split �??�?�运�?�?�使�??`canvas/flow-asset`�?Split �?�不�?�强�?��?�?OSS�?�?保�?�?��??�? `frontend/src/services/flowSaveService.ts` �?��?�补传并�? `inputImageUrl` �?�换为�?�?URL/OSS key�?�?��?�??仍为 `inputImageUrl + splitRects`�?Worker 侧计�?�?��?主线�?峰�?��??
- 设计 JSON�?`Project.contentJson` / `PublicTemplate.templateData` 强�?�禁�?`data:`/`blob:`/base64 �?��??�?�?�?DB/OSS�?�?端�?�?+ 提�?�?��?�修复�??�?��?�??
- �?�?AI�?`POST /api/ai/generate-image` 不�?��?�?? base64 `imageData`�?�?�为�?�?OSS 并�?�??`imageUrl`�?�?��?Flow/AI Chat �?�?�已�??�?��?�??
- AI Chat�?并�?�?��??�??�?��?X2/X4/X8�?并�?�?�?�提�?�?�?10�?并�?��?��??�? `VITE_AI_IMAGE_PARALLEL_CONCURRENCY` �?�置�?-10�?�??
- Flow�?�?��??�??�?��?�?�以�?�? URL/OSS key 为主�?Camera/Three/ImageGrid/VideoFrameExtract �?不�?��?��?�?? base64/缩�?��??`flow-asset:`�?�?运�?�?��?�许临�?��?�?��?�?保�?�?��?�?`content.flow` �?�??�?�?��??校�?补传�?�换�?避�?�落�?�??
- 保�?�?�?�?��?��?传�?��??�?�不�?��?��?�?端保�?�?�?�为提示�??�?丢失�?��?并�?�保�? payload 中�?�离�?��?��?��??�?�?��?�?��?面板对�?��?传�?��??�??�?并�?��?��?��?�?传�??
- Canvas�?�?�?�?��??�?�?��??�?��?remote URL / `/api/assets/proxy` / OSS key / �?�对路�?�?�?并�? `<img>`/Paper.js Raster �??�?示源�?�?�?�口�??`frontend/src/utils/imageSource.ts`�?`toRenderableImageSrc`�?�`isPersistableImageRef`�?�`normalizePersistableImageRef`�?�`resolveImageToBlob/DataUrl`�?�??
- Canvas�?�?��?��?传�?��?`blob:` �?�?�?�??�?�??�?��? OSS `key`�?��?台�?传�?�?��??�?�??�? `tanva:upgradeImageSource` �?�??�?�?�?�?�并�??�??`ObjectURL`�?�??
- �?�端 UI�?�?��?�?��?/缩�?��?��?�?示�?�?�?`SmartImage`/`useNonBase64ImageSrc`�?�? `data:image/*`/�?base64 渲�??�?�?转换�?`blob:`�?objectURL�?�??�?`canvas`�?�?��?大�?符串驻�??�?�??�?峰�?��??
- �?�端�?�?认禁�??`/api/assets/proxy` �?�?��?源代�?�?�?�为�?��? OSS/CDN�?`VITE_ASSET_PUBLIC_BASE_URL` �?��?�?`projects/...` �?key�?�??要代�?�?��?�式设置 `VITE_PROXY_ASSETS=true`�?�??
- �?�端�?�?�?�?��??�?��?�?��?传�?�?�?传�?��??�?离�?页面/�??换项�?�?�??�?��?��?�?�弹�?�确认提示�?�?�??`beforeunload` �?浏�?�?��?��?�?�??�?�??
- �?空�?��?�?�?��?undo/redo �??史并�?�?�?�贴�?�?��?��?�?�?避�?��?空�?仍被�?�快�?��?�?�导�?��??�?不�?��??
- �?端�?�?�?�?��?可�??�? `CORS_DEV_ALLOW_ALL` �?��?跨�??并忽�??`CORS_ORIGIN`�??
- �?端�?�?��??`CORS_ORIGIN=*` �?��?�??�??来源�?�?建议�?��??�?�?�?�??
- �?�端 AI�?`aiImageService` �?�?使�?�?`fetchWithAuth` 请�?�?确保工�?��??�?��?�??�??API 注�?��?��?头并复�?��?��?��?��?�?`frontend/src/services/aiImageService.ts`�?�??
- �?�端�?�?请�?�?�?��?��?�口�?�?`fetchWithAuth`�?�?�?�?��?�?401/403 �??�?��?��?�?并为�?��?/第�?�?�请�?提�?`auth: "omit"` �?`credentials` �?��?��?`frontend/src/services/authFetch.ts` �?�?�??
- �?�?AI�?Seedance�?doubao�?�?�?任�?��?��??�?�?��?��?传�??OSS�?�?�?�??�?��?? OSS �?��?�?��?��?避�?��?�?TOS �?��?��??CORS/�?�??�?��?�??

### Fixed
- Flow: Image nodes now resolve `ImageSplit` outputs as connected image inputs, including `imageN`/legacy `imgN` source handles and legacy `targetHandle=image` inputs, so `ImageSplit -> Image -> Image` keeps the cropped resource available (`frontend/src/components/flow/nodes/ImageNode.tsx`).
- Flow Image 节点：修复“上传失败后刷新出现幽灵图”。上传失败时会回滚预分配但未落地�?`imageUrl(key)`，避免把不存在的 OSS key 持久化；同时�?`uploading=true` 且携带图片数据的节点视为不可持久化，阻止自动保存在上传未完成时写入不稳定引用（`frontend/src/components/flow/nodes/ImageNode.tsx`, `frontend/src/utils/projectContentValidation.ts`）�?
- Flow：`Image Split` 读取 `seedream5` 上游时补�?`imageUrls/images` 兜底，并将分割加载源改为“强制代理优先、直连回退”候选策略，修复 Seedream 外链图在分割节点报“图片加载失败”（`frontend/src/components/flow/nodes/ImageSplitNode.tsx`）�?
- Flow：`Analysis` 节点输入解析改为多候选回退（`imageData/imageUrl/outputImage/thumbnail`）并在裁切链路支持多 baseRef 尝试；同�?`resolveImageToDataUrl/resolveImageToBlob` 对白名单远程 URL 增加“强�?`/api/assets/proxy`”候选兜底，修复线上偶发 `图片加载失败/缺少图片输入`（`frontend/src/components/flow/nodes/AnalyzeNode.tsx`, `frontend/src/utils/imageSource.ts`）�?
- Flow：`Image Split` 切片缩略图预览增加“代理优�?+ 原地址回退”加载策略，移除跨域 `anonymous` 的硬依赖，并允许缺失 `sourceWidth/sourceHeight` 时按天然尺寸回退渲染，修复“已分割但缩略图全灰块”（`frontend/src/components/flow/nodes/ImageSplitNode.tsx`）�?
- Canvas：重做图片裁切执行链路并修复偶发“像被压�?低清/裁切不可用”。`ImageContainer` 裁切改为按实时源解析 Blob 后再裁切（不依赖缓存 dataURL 输入），本地预览�?`blob:` + 后台上传回写远程引用；裁切开始即预分配新 OSS key 并清理上传中�?`remoteUrl`，避免回写竞争把图切回旧源；同时回写尺寸改为�?X/Y 独立缩放，`imageUrlCache` 新增图片源指纹命中策略，避免同一 `imageId` 更换源图后误用旧缓存（`frontend/src/components/canvas/ImageContainer.tsx`, `frontend/src/components/canvas/DrawingController.tsx`, `frontend/src/services/imageUrlCache.ts`）�?
- Flow：`Generate` 节点顶部输入缩略图现在会识别 `Image/ImagePro` �?`crop` 以及 `ImageSplit(splitRects)`，按裁切区域预览，避免视觉上误判为“传的是整图”；运行时传参逻辑保持按裁切结果处理（`frontend/src/components/flow/nodes/GenerateNode.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`）�?
- Flow：`Generate` 节点读取连线输入预览时改为优先使�?`imageData/inputImage`（运行时资源）再回退 `imageUrl/inputImageUrl`，修复“已连线时上�?替换图片后缩略图不立即更新”的问题（`frontend/src/components/flow/nodes/GenerateNode.tsx`）�?
- Canvas/LayerPanel: canvas selection now back-syncs to layer panel highlight for image/model/path, with auto-expand/activate of the owning layer (`frontend/src/components/panels/LayerPanel.tsx`, `frontend/src/components/canvas/DrawingController.tsx`).
- Flow/TextNote: 非编辑态下文本便签中心区域恢复可直接拖拽移动（不再仅边缘可拖），仅双击进入编辑态（`frontend/src/components/flow/nodes/TextNoteNode.tsx`）�?
- Flow/TextNote: 文本便签四边连接句柄改为默认隐藏且不可交互（不再自动弹出可连接节点面板），并将便签背景统一为淡土黄色（`frontend/src/components/flow/nodes/TextNoteNode.tsx`）�?
- Payment: 修复支付宝充值回调空实现导致的漏入账；新增回调体解析、主动查询核对、手动确认补单与过期订单清理，降低“第三方已支付但前端/积分未更新”风险�?
- 2D�?D�?修复混�??submit �?�?��?�容�?�?�??使�??`ImageUrl` �?符串并�?�?��?�?payload �??�??�?避�??`Code:1001 Invalid param`�?`backend/src/ai/services/convert-2d-to-3d.service.ts`�?�??
- 2D�?D�?�?�?��??工�?�栏�??�??D�?D�?��?端�?�?��??换为混�??�??D�?submit/query 轮询�?�?保�?��??�??�?�端交�?�?�?��?D�?�?�?�流�?不�?�?�?�?模�??�??�?�来源�?�换为混�??�?�口�?`backend/src/ai/services/convert-2d-to-3d.service.ts`�?�??
- 2D�?D�?修复混�??�?�??模�??�?��?�板 3D 容�?�中�?�载失败�?CORS�?�?��?�?`Model3DViewer` 对�?�?模�??URL 强�?��?`/api/assets/proxy`�?�?��?端代�?�?�名�?�?��?�?��?COS �??名�?`q-sign-*` �?签名�?�?��?�?��?`frontend/src/components/canvas/Model3DViewer.tsx`�?�`frontend/src/utils/assetProxy.ts`�?�`backend/src/oss/oss.service.ts`�?�??
- 2D�?D�?�?端模�??URL 提�?�?�为�??�??格式�?�??级�??�?��?��?�?�?? `glb/gltf`�?`zip` �??�?�?�?�?��?�?�??�??缩�??�?��?导�?��??�?�端模�??�?�载�?常�?`backend/src/ai/services/convert-2d-to-3d.service.ts`�?�??
- Flow�?恢�?`klingVideo` �??史�?线�??`targetHandle=audio` �?�容句�??�?修复�?�项�?��?�载�?��?�?React Flow `error#008`�?`frontend/src/components/flow/nodes/GenericVideoNode.tsx`�?�??
- Canvas 保�?�?`paperSaveService` �??Paper �?�就绪�?�不�?��?�?? `paperJson`�?避�?��?常�?��?�?�板�??容�??空快�?��?��??�??并�?��?��?��??丢失�?`frontend/src/services/paperSaveService.ts`�?�??
- 3D 模�??�?载�?�?�?模�??�?��?��?载�?��?�?强�?��?`/api/assets/proxy`�?修复混�??�?��?COS `q-sign-*` �?��?��?载�??CORS 失败�?`frontend/src/utils/downloadHelper.ts`�?�??
- AI 对话�?�?修复 AUTO 模式工�?��??�?��?��?��?�卡�?��??�?��??中�?��?��?�?Banana 工�?��??�?��?�?�?20s �?�?��?快�??�??�?�?�?�?�?`tool-selection` �?�?走�??�?�模�??解�?��?�路�?`backend/src/ai/providers/banana.provider.ts`�?�`backend/src/ai/ai.controller.ts`�?�??
- AI edit-image: stop auto-retrying on `NETWORK_ERROR` for long-running edit requests, preventing repeated long waits and duplicate retry calls after downstream/proxy connection close; also accept `imageUrl` as a valid success result in edit API mapping (`frontend/src/services/aiBackendAPI.ts`, `frontend/src/services/aiImageService.ts`).
- Canvas: fix refresh-time false image lock that made some images non-draggable/non-deletable; recovery now trusts explicit imageLocked/snapshot.locked only, and Delete gets an imageId-based fallback path (frontend/src/components/canvas/DrawingController.tsx, frontend/src/components/canvas/hooks/useImageTool.ts, frontend/src/components/canvas/hooks/useInteractionController.ts).
- Flow�?恢复�?线�??�?��?��??�?+ Delete �?��?��?��?为�?修复 `pointer/marquee/select` �?�?线�?��?�被误�?�为空�?��?�??起�?��?并�?��?�?线�?��?��?�式�??中�?Delete/Backspace �?��?�已�??�?线�??�??�?�?��?�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- Referral�?�??请码�?��??请�?�?�达�??10 人�?继续可�?�并继续记�?�??请�?�系�?�?�?止�?��?�??请积�??�?�?��?�?不�?��?�??�??已达�?�??�?��??�?�类�?�?�提示�?`backend/src/referral/referral.service.ts`�?�??
- Backend�?�?��??Kling �?�?�??�?�对�?�??�?�?�??模�??�??换�?kling-v2-1�?�?��?Kling 2.6 / Kling O3 �?��?保�?�不�?�?backend/src/ai/services/video-provider.service.ts�?�??
- Flow�?�??�?�弹�?�?��?�?��?端�??�?��?�置�?��?�?�为�??�?�?�??�?�??Flow �??�?�类�??�?��?�并�?�??使�?��?端�?�据�?避�?��?�端 fallback �?�?端�?�置叠�?��?�?��?��?�复�??Kling �??�?��?frontend/src/components/flow/FlowOverlay.tsx�?�??
- Flow�?�?��??Kling 2.6 �??�?��?�口�?不�?��?��??�?�弹�?�?快�??�?�?��?�?中�?�示�?�?�端�?认�??�?��?�置�?�?步移�?�该项�?frontend/src/components/flow/FlowOverlay.tsx�?�frontend/src/services/nodeConfigService.ts�?�??
- Flow�?修复�??�?�弹�?�?Kling 系�??�?�置名�?�正确�?��?�??Flow �??�?�类�??�?��?�?��?��?�?��??�?��??建�??�?��?�?�?��? Kling / Kling 2.6 / Kling O1 / Kling O3 �?�名�?�容�?frontend/src/components/flow/FlowOverlay.tsx�?�??
- Flow�?修�?`Seedream` �??�?�左�?`image` �?�?�句�??被容�?�校�?�??误�?��?��?�?�可正常�?�?��?��??�?�?�句�??�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- Flow�?修�?`Seedream` �??�?�中�??�??�?乱码�?帮�?�说�??�?��??�?�提示�?��?�?�?��?尺寸�?�??�?签�?�?并�?尺寸�?签�??�??�?�?�?ASCII �??�?��?避�?��?常�?符�?�示�?`frontend/src/components/flow/nodes/Seedream5Node.tsx`�?�??
- Flow�?�?�??�?页�?��?�?�项�?��?��?�??�?��?屏缩�?��?��?��??viewport �?步修正�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- Canvas�?�?�??�?页�?��?�?�项�?��?�?Paper �?��??�?�中/�??�?�偶�?失�??�??恢复�?��?�?`frontend/src/components/canvas/DrawingController.tsx`�?�`frontend/src/utils/paperCoords.ts`�?�??
- Flow�?�??�?��?�路�?�许传�??�?�?URL�?�?��?端�?载�?�?�?�?避�?�端跨�??读�?失败�?`frontend/src/components/flow/FlowOverlay.tsx`�?�`backend/src/ai/ai.controller.ts`�?�`backend/src/ai/dto/image-generation.dto.ts`�?�??
- AI 对话�?�?�?��?�?�混�?来源�?��??�??�?传�?��?��?源�?��?�?�?URL�?避�??CORS �?base64 序�??�??失败�?`frontend/src/stores/aiChatStore.ts`�?�??
- Flow�?Generate �?�?�解�?��?�??使�?�?Image �??�?��?�?�渲�??�?�据�?并�??proxy �??�?失败�?�使�?�带�?��?�??�?�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- Flow�?MiniMap 即�?��?�示�?��??占位�?导�?��?�?�即触�?�?�建并�?�导�?��?��?��?��??�?触�?�?`frontend/src/services/paperSaveService.ts`�?�`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Flow�?�?��?��? MiniMap �?��??占位不�?�示�??�?��?�?反序�??�??�?�?�即触�?�?�建�?件�?并�?��?�建失败�?��??�??�?�快�?�种子�??�?`frontend/src/services/paperSaveService.ts`�?�`frontend/src/components/canvas/DrawingController.tsx`�?�`frontend/src/components/canvas/hooks/useImageTool.ts`�?�??
- Flow�?MiniMap �?��??/�??�?��?�?�?��?��?��?可即�?��?��?��?�?�为�?件驱�?�并保�??1s �??�?轮询�?`frontend/src/components/flow/MiniMapImageOverlay.tsx`�?�`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Flow�?MiniMap 不�?��?��??�?��?��?�??�?��?��?��?��?保�?��?�续可见�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- Flow�?修复�?��??�??�?�裁�?��?�?尺寸读�?�?�?��?缩�?�影�?��?导�?��?��?��?�?�?被�?�大�?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Worker �?��??�?传�?主线�?�?�传 access token�?OSS presign 请�?携带 Authorization�?避�?�跨�?401�?`frontend/src/services/imageUploadWorkerClient.ts`�?�`frontend/src/workers/imageUploadWorker.ts`�?�`frontend/src/services/ossUploadService.ts`�?�??
- �?�端�?��?�?`fetchWithAuth` �?�?�?Authorization 为空�?�注�??access token�?避�?�空�?��?��?�注�?��?`frontend/src/services/authFetch.ts`�?�??
- Worker �?��??�??�?��?�??�?主线�?�?�传 access token 并�?�?Worker 请�?中补�?Authorization�?避�?�跨�?�?源�??�?401�?`frontend/src/services/imageSplitWorkerClient.ts`�?�`frontend/src/workers/imageSplitWorker.ts`�?�??
- �?�端 AI�?`aiImageService` �?��?��?话�?�补�??`refresh_token` Authorization 头�?避�?�跨�?�?依�?cookie 导�?�?401�?`frontend/src/services/aiImageService.ts`�?�??
- AI 对话�?�?�??中�??�?��?�右�?��?�许浏�?�?��?认�?�?�?确保可复�?��??中�??�?��?`frontend/src/components/chat/AIChatDialog.tsx`�?�??
- Flow�?Image �??�?��?�?��?��?�板�?�以�?�?�渲�??�?源为�??�?�?`crop`/ImageSplit �?�?裁�?��?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Image �??�?��?��?�?游�?�?��?��?保�??�?�?�裁�?�渲�??�?��?��?避�?��??�??�?��?��?��?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Image �??�?�裁�?��?�?�?�为�?�??�?�容�?��?�?�?中�?�示�?避�?��??�?��??�??�??�?�?尺寸�?常�?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Image �??�?�裁�?��?�?使�?��??�?裁�?��??辨�??�?�?�并缩�?��?示�?避�?��?�?保�?�?��??辨�??�?小�?模�?�?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Image �??�?�可�??�?解�?��?�?Image �?�路中�??裁�?�信息�?避�?��?��?�路�??�??�?��??�?�?��?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?ImageSplit �??�? Image �?�路�?�?��?��??�?解�?��?游裁�?�信息�?避�?��??�??�?��??�?��?`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?ImageSplit �?��?�裁�?��?�?? Image �??�?��?�?��?�可�??溯�?游解�?�?baseRef�?确保�??裁�?��?�??�??�?��??�?�??�?��?`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?ImageSplit �?�?��?�?�?��?游为裁�?��?�路�?��?�??�?�示裁�?��?�?并�?�?临�?��?�?��??�?好�?避�?��??�?�示�?��?��?跳�?�?`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?Image �??�?��??换�?�?��?线�?��?�?�?�?crop�?避�?�复�?��?�裁�?��?�??�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- Flow�?Image �??�?��?�?游读�?�?��??�?��?�??�?�?��?线�?避�?��?游�?��?��?�?游不�?��?��?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Image �??�?��?�?��?��?�板�?��?�??`crop`�?�?�?�裁�?��?�??�??�?�??�?��?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Analysis �??�?��?��?�?�?��?线�?��?�?�?�??�?��??�?�据�?避�?��?�?仍�?�示�?��?��?`frontend/src/components/flow/nodes/AnalyzeNode.tsx`�?�??
- Flow�?Analysis �??�?��??Image�??Image�??Analysis �?�路中可�??�?�?�?��?�?`crop`/`ImageSplit`�?避�?��??�??�?��?��?��?`frontend/src/components/flow/nodes/AnalyzeNode.tsx`�?�??
- Flow�?Analysis �??�?��?��?�?Image �?�?�?示�?��?继续�??溯�?��?�?�来渲�??�?�?�?避�?��?��?空�?��?`frontend/src/components/flow/nodes/AnalyzeNode.tsx`�?�??
- Flow�?Image �??�?��?��?�?��?��?�?Image/ImagePro �?��?�?�??使�?�源�??�?��?�身�?��??并�?��?�读�?�??`crop` �?裁�?��?�?�?避�?��?�路传�??�?�?��??空�?��??�??�??�?��?��?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?ImageSplit �??�?�?Image �??�?��?��?�??使�??`inputImageUrl/inputImage` �?为�?��?�?�?��?误�?��?游缩�?��?�导�?��??�?�?�度�?�?��?`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?ImageGrid 读�? Image/ImagePro �??�?��?��?�??�?�??`crop`�?避�?��?游仍使�?��?��?��?`frontend/src/components/flow/nodes/ImageGridNode.tsx`�?�??
- 项�?��??容�?�载�?�?�端对�?项�??`GET /api/projects/:id/content` �?并�?�?��?��?�?�?OSS �?��?��?禁�?��?�跳�?读�??并设置�?�?��?�?��?�?�复�?载�?�?��?��?�卡顿�??
- �?�?AI�?工�?��??�?��?��?解�?��?�稳健�?�?��?��?��?�?�??�?�?markdown code fence/尾�?��??�?松�?�?key:value/�?�??�?�提�?工�?�名�?�?避�?�误�?�级�?�?chatResponse�?`backend/src/ai/tool-selection-json.util.ts`�?�??
- AI 对话�?�?工�?��??�?��?�段�??�?示�??正�?��?��??�?..�?�占位提示�?并复�?��?次工�?��??�?��?�??避�?��?�复请�?�?`frontend/src/stores/aiChatStore.ts`�?�??
- AI �?��??�?�?�?`generate-image` 对�??空�??�?�?格式�?��?��?��?�?次请�?�??�?��?��?��?�?�??�?3 次�?�?并�?空�??�?�?格式�?�?�?�?502�?BadGateway�?�?�?�端保�??�??�?�?��?�?�?��?对话�? X4 模式偶�?只�??�??3 张�??�?��?�?`backend/src/ai/ai.controller.ts`�?�`frontend/src/services/aiBackendAPI.ts`�?�??
- Assets Proxy�?`GET /api/assets/proxy` �?�?��?��?�?�?�主�?�?cancel �?�?个�?��?�?�?客�?�端中�?��??abort �?�?fetch 并�?�?��?�?流�?避�??`ReadableStream is locked` �?��??�?�?��?�?�?�?��??代�?�?�??�??�?�?�?�占�?��??
- Flow�?Analyze/�?�??�?��??�?�?�?�?��??�?�使�??`credentials: omit`�?避�?�跨�??�?�署�? `/api/assets/proxy` �??`Access-Control-Allow-Origin=*` �?`credentials: include` �?�突导�?�浏�?�?��?��?��?`frontend/src/components/flow/nodes/AnalyzeNode.tsx`�?�`frontend/src/components/flow/FlowOverlay.tsx`�?�??
- �?�端�?��??转码�?�?��?�?��?并�?�?�流�?�??�?10�?�?�?�口�?��??�??�?�?转�??�?`canvas.toDataURL/toBlob`�?�`FileReader.readAsDataURL`�?�`Response.blob`�?�`createImageBitmap/WebCodecs` �?�?并�?�?AI Chat/Flow/�?��?�?�?�路复�?��?�?��?�?�?��?��?��?��?��??�?峰�?��?卡顿�??
- �?��?��?`AutoScreenshotService` �?�?�?Raster �?��?�?��??确�?跨�??�?�?�设�?crossOrigin�?��?��?��?��?�载�?��??�?避�?��?�?`/api/assets/proxy` �?源被�?�复请�?导�?��??�?�口�?�屏�?�??�?�??�?��??
- Canvas�?保�?`paperJson` �?��? `*/api/assets/proxy?...` 反解�?remote URL/OSS key�?避�?��?? `http://localhost:5173/...` �?运�?�?�代�?�?��?落�?�??
- Canvas�?修复反序�??�??�? `Raster.source` �?�?`<img>.src` 导�?�?OSS key/�?�?�?�?��?�被正确�?�?��?代�?�?�?��?��?��??空�?��?`frontend/src/services/paperSaveService.ts`�?�??
- 保�?�?�?端保�?�?��?额�?�?�?`aiChatSessions`/`assets.images` 中�?�??�?? `data:`/`blob:`/�?base64�?�?`localDataUrl/dataUrl/previewDataUrl`�?�`imageData/thumbnail` �?�?�?避�?��??�?��??�?空�?仍携�?dataURL�?�导�??payload �?大�??落�?污�??�??
- Flow�?Image Split �??�?��?�?��?�??�??�?��??�?��?�不�?�置灰�?�?��?��?��? `splitRects` �??�?�?Image �??�?�并�?�?Image �??�?�运�?�?�裁�?��?�?�?不落�?�?�??
- Flow�?Image Split �??�?��??Image �??�?�裁�?��?�?�?�右�?�保�?导�?��?�不�?��??�?contain �??�?��?�边�?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- Flow�?Image Split �?�置恢复为�??�?�?�端口�?��??1-50)�?�语�?�?�?格�??�??�??端口�?��?��?��?�导�?�?�?2048x2048 �?512x512 �??�??可设 `16`�?�?`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?Image Split�?Worker �?格�??�??�?不�?�对�??�??�?�??�?��?�边裁�??�?��?并保证�?�?��?��?�严格�?�?端口�?��?避�?��??�??尺寸被裁�?�?��?��?移�?`frontend/src/workers/imageSplitWorker.ts`�?�`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?Analysis �??�?��?��?�解�?�?Image Split / Image(crop) �??裁�??�?�?��?�?�?��??�?��?�口�?��?�?�?��??�??�?��?�??�?�?��?��?�?并保�?��??�??�??辨�??�?尺寸正确�?`frontend/src/components/flow/nodes/AnalyzeNode.tsx`�?�`frontend/src/components/flow/nodes/ImageSplitNode.tsx`�?�??
- Flow�?修�?Image Split �??�??�?��?游裁�??�?��?�?�误�??解码�?�?�素尺寸导�?��?导�?�只�?�载�?�缩�?��?��?��??辨�??被�??缩�?�?�? 2048->400 �?1024 �??�??�?200�?�?并�?��?边�?�?�边�?�??�?`frontend/src/components/flow/FlowOverlay.tsx`�?�`frontend/src/components/flow/nodes/ImageGridNode.tsx`�?�??
- Flow�?�?�?�??�?��?�??�?��??�?线解�?��?�?��?�?Image Split �??�??�?为�?�?��??
- Flow�?Image Split �??�?��??Image �??�?��?`crop`�?�?��?游运�?�?��??裁�??�?�??传�?�?避�?�仍使�?��?�?��??�?��??
- Canvas�?修复�? OSS key/proxy/path 误�?��?base64/�?�?传导�?��?��??置灰�??�?��?�?含快�??�?传�?�导�?��?�建�?�?�?��?�?缩�?��?��?�?载�?�路�?�??
- Canvas�?AI �?��??占位符�?级为�?�? URL �?��??�?�?�载�?��??换�?避�?��?��?�?��??�??�?��?��??�?��??
- Canvas�?�?��??�?级�??�?`Raster.source` �?�?即恢�?`bounds`/�??�?��??素�?避�??Paper.js �?��??�?�置尺寸导�?��??�?��?��??
- Canvas�?�?传中�?��??�?�许�??�?�移�?��?�?禁�?��?�?/�?�?�?�?��?�?避�?�误触�?�??
- Canvas�?修复误�?`HTMLImageElement` 传�? `Raster.source` 导�?��?�?�?`[object HTMLImageElement]`�?�?传�?�?��?�?��??�?�载失败/�?失�?`frontend/src/components/canvas/PaperCanvasManager.tsx`�?�`frontend/src/components/canvas/hooks/useQuickImageUpload.ts`�?�`frontend/src/components/canvas/DrawingController.tsx`�?�??
- Canvas�?修复�?传�?��??�?�?��?�??`ObjectURL` 误�?��?�使�?�被提�?��??�?��?导�?��?��??�?失�?��?��?��?�?�恢复�?�示�??�?��?�?`frontend/src/services/paperSaveService.ts`�?�`frontend/src/components/canvas/DrawingController.tsx`�?�??
- �?�端�?��?�?补齐�?��??�?��?请�?�?�触�?�?��?��??�?��??�?��?�?�?�?�??`fetchWithAuth`/`triggerAuthExpired` �?�? 401/403�?并�?��?��?失�??�?��?�?�?��?��?话�?�?�?`frontend/src/services/authEvents.ts`�?�`frontend/src/services/authFetch.ts`�?�??
- �?�端�?��?�?`fetchWithAuth` �??refresh �?�??�?��??�?�?��?�?401/403 �?��?�?触�?`triggerAuthExpired`�?避�?��?��?��?��?401 �?�?�跳转�?��?�??�?��?�?`frontend/src/services/authFetch.ts`�?�??
- Flow�?禁�?��??�?��??�?��?��??�?��?�平移�?`autoPanOnNodeDrag`�?�?并�?�?`dragStop` 强�?��??�?步�?口�?避�?�快�??�??�?��??�?��?��?口�?移导�?��?��?�??�?��?��?偏移�??
- Flow�?�?维�??�?��?`ThreeNode`�?�?传模�??�?�?��?��?中�?��?��?并�?模�??URL �?��?�??为�?�?�?�?��?避�?��??�?resize �?模�??丢失�??
- Flow�?�?维�??�?��?`ThreeNode`�?�?��??�?�?resize �??canvas 保�?��?�满�?�??�?��?�?中不�?�?`setSize` 避�?��?��?��?�??�?��?�?�?�?次�?��?�?renderer 并即�?�渲�??�??
- Flow�?修复�?��??�??�?�渲�??�?�?`uploading/uploadError` �?��?�?导�?��??�?�屏崩�?�?`frontend/src/components/flow/nodes/ImageNode.tsx`�?�??
- 项�?��?�?��?�?�??�??�??访�?�项�?��?��?�??�??项�?�不�?�?��?��?404�?�?触�?�?�端�?�?�?��?? `projectId` �??容�??�?��?�?避�?�误�?��?��?失�??�?`backend/src/projects/projects.service.ts`�?�??
- Flow�?模板导�??保�?�?��?��?`flow-asset:`/`blob:`/OSS key/`/api/assets/proxy?...` �?�?��??�?�?��?�?�??为可�?��?�??�?�?��?并�??Image Split 模板中迁�?`splitImages` -> `splitRects`�?避�?��?��?�模板�?��??缺失�?`frontend/src/components/flow/FlowOverlay.tsx`�?�??

## [0.1.0] - 2026-01-14
### Added
- Initial knowledge base scaffold: `project.md`, `wiki/*`, `history/index.md`, `plan/`.

## [Stability Note - 2026-03-20]
- Added frontend runtime stability bootstrap with storage schema guard, build version polling, and global runtime error capture/reporting.
- Added backend telemetry endpoint POST /api/telemetry/frontend-error for collecting frontend runtime failures.
- Hardened deployment cache behavior for index.html and version.json, and aligned frontend builder dependency installation.
- Kept autosave debounce at 5 seconds and added a minimum persisted save interval (15s) to reduce high-frequency write pressure.
- Added backend per-project serialized save execution and duplicate-content hash short-circuit to reduce save write amplification under concurrency.



- Added Object.hasOwn polyfill during frontend bootstrap to avoid white-screen crashes on legacy Edge builds.


- Flow: added `threePathTracer` node entry (3D PathTracer) and integrated optional `three-gpu-pathtracer` mode in `ThreeNode` with raster fallback on init/render errors.
- Flow: `ThreeNode` ? changing BG / light sliders no longer disposes the whole WebGL context; PathTracer load gap falls back to a raster frame (`requestRender`).
- Flow: quick-connect pins base targets first (`textPrompt` for text, `image` for image) while keeping usage-based ranking for the rest (`FlowOverlay.tsx`).


- 3D canvas interaction tuning for Mac trackpads: reduced OrbitControls rotate/zoom/pan sensitivity, lowered Model3DViewer max DPR to 1.25, and slowed camera-state sync frequency to reduce zoom overshoot and interaction stutter (frontend/src/components/canvas/Model3DViewer.tsx).

- Model3D canvas performance alignment with ThreeNode: switched Model3DViewer to demand-driven rendering (`frameloop="demand"`), removed always-on preserveDrawingBuffer, capped DPR at 1, and changed model move/resize persistence to commit only once at transform end to avoid per-frame history/autosave stalls (`frontend/src/components/canvas/Model3DViewer.tsx`, `frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/hooks/useModel3DTool.ts`, `frontend/src/components/canvas/DrawingController.tsx`).

- Model3D drag/resize now uses local preview updates during pointer move and commits to Paper/state/history only on pointer-up, reducing whole-canvas jank during transform (`frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/hooks/useModel3DTool.ts`, `frontend/src/components/canvas/DrawingController.tsx`).

## [Stability Note - 2026-03-21]
- Backend: reduced `/api/ai/text-chat` 500s under DB pressure by hardening credits scheduler and Prisma pool handling.
- Added non-overlap locks for credits cron jobs to avoid concurrent job pile-ups.
- Moved credit anomaly detection from every 5 minutes to hourly.
- Mapped Prisma connection-pool timeout (`P2024`) to `503 ServiceUnavailable` with retryable message.
- Reduced stale pending auto-refund default batch size from 200 to 100.
- Added Prisma index `ApiUsageRecord(responseStatus, serviceType, createdAt)` for stale pending scans.

- Model3D interaction smoothing follow-up: camera persistence now commits only at OrbitControls end (not during onChange), and Model3DViewer uses a lighter light rig to reduce shader cost on dense 2D->3D assets (`frontend/src/components/canvas/Model3DViewer.tsx`).

- Canvas 3D container now supports one-click conversion to Flow `three` node, auto-placing the node near the model and patching `modelUrl/modelName` for immediate loading (`frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`).

- ThreeNode performance guard during canvas image drag: skip non-essential Three.js renders while `tanva-canvas-dragging` is active, avoid redundant OrbitControls update loop on `change`, and trigger a single redraw on global mouseup to reduce drag-frame drops when 3D nodes are present (`frontend/src/components/flow/nodes/ThreeNode.tsx`).

- Gesture routing fix for 3D areas: global/Flow wheel-zoom capture now bypasses Flow `three` viewport and canvas `Model3DContainer`, so two-finger zoom inside 3D focuses on model controls instead of canvas zoom; plus freeze Flow 3D WebGL viewport visuals during canvas image dragging to reduce compositing overhead (`frontend/src/components/canvas/GlobalZoomCapture.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`, `frontend/src/components/flow/nodes/ThreeNode.tsx`, `frontend/src/components/flow/flow.css`).

- Refined 3D zoom gesture routing with robust hit detection (`target` + `composedPath` + `elementFromPoint`) so Flow `three` node pinch/ctrl-wheel no longer falls through to canvas zoom when event targets are retargeted by browser/input drivers (`frontend/src/components/canvas/GlobalZoomCapture.tsx`, `frontend/src/components/flow/FlowOverlay.tsx`).

- Canvas image-drag optimization for in-canvas 3D containers: add dedicated `tanva-image-dragging` state, suspend `Model3DViewer` rendering while image drag is active, and temporarily disable pointer events/visual updates for canvas 3D overlays to reduce drag jank (aligned with Flow ThreeNode freeze strategy) (`frontend/src/components/canvas/DrawingController.tsx`, `frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/Model3DViewer.tsx`, `frontend/src/index.css`).

- Reduced canvas drag rerenders around in-canvas 3D: memoized `Model3DContainer` and `Model3DViewer` with structural prop comparators (ignoring callback identity churn), plus `contain: layout paint` on container root so image/model drags do not repeatedly re-render 3D viewers when bounds/model data are unchanged (`frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/Model3DViewer.tsx`).

- Restored previous in-canvas 3D interaction chrome visibility (corner handles/border no longer clipped) by removing container paint containment, while keeping 3D content render suspended during model move/resize (`frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/Model3DViewer.tsx`).

- Drag UX/perf refinement for canvas 3D containers: when render is suspended (image drag or model move/resize), keep a visible static frame snapshot instead of blank viewport, and reduce per-move state churn by avoiding `realTimeBounds` state writes on every move tick (final bounds still committed on mouseup) (`frontend/src/components/canvas/Model3DViewer.tsx`, `frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/index.css`).
- Canvas 3D container resize/drag performance follow-up: `Model3DContainer` now subscribes only to `zoom/panX/panY` (instead of the full canvas store) to avoid unrelated high-frequency rerenders during image drag; `Model3DViewer` drops unused `width/height` props from memo comparison so resizing the 3D container no longer forces per-tick viewer rerenders, and suspended-frame snapshots are now reusable across drag/resize cycles (with tainted-canvas capture guarded) to reduce start-of-drag stutter (`frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas 3D drag/resize visual fallback: `Model3DViewer` now pre-warms a reusable suspended frame after model load, and when frame capture is unavailable it falls back to an inline SVG thumbnail card (model name + 3D marker), so moving/resizing 3D containers no longer appears as blank while rendering is suspended for performance (`frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas 3D suspended-preview reliability fix: replaced `data:image/svg+xml` fallback with a pure DOM/CSS placeholder card (still prefers captured frame when available) to avoid blank states in environments where `data:` image sources are blocked or sanitized during drag/resize suspension (`frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas 3D camera-save and WebGL lifecycle fix: `model3d-camera` autosave/history now only schedules when camera state actually changes (deduped via current instance ref), and camera sync callbacks are muted during container move/resize/image-drag to avoid transform-induced camera saves; `Model3DViewer` now skips initial camera persistence emit and force-releases WebGL renderer/context on unmount (`forceContextLoss`) to mitigate accumulated active-context warnings (`frontend/src/components/canvas/hooks/useModel3DTool.ts`, `frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas 3D capture white-image fix: before camera capture, request target `Model3DViewer` to refresh and publish a cached frame; screenshot pipeline now prioritizes this cached frame (`img[data-model3d-snapshot-cache="true"]`) and only falls back to raw WebGL canvas, avoiding blank captures under `frameloop="demand"` + non-preserved drawing buffers (`frontend/src/components/canvas/Model3DViewer.tsx`, `frontend/src/components/canvas/Model3DContainer.tsx`, `frontend/src/components/canvas/DrawingController.tsx`, `frontend/src/services/AutoScreenshotService.ts`).
- Dev-console cleanup for 3D viewer teardown: avoid calling `forceContextLoss` during DEV/HMR unmount cycles, and in PROD only call it when WebGL context is not already lost (`isContextLost` guard), eliminating noisy `WebGL: INVALID_OPERATION: loseContext: context already lost` logs while retaining production context-leak protection (`frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas refresh persistence hardening for 3D containers: in `tanvaPaperRestored` flow, added explicit 3D runtime rehydrate fallback from `assets.models` when Paper project has no usable 3D groups; `rebuildFromPaper` now restores 3D bounds from placeholder path, group bounds, or `data.bounds` fallback (instead of requiring a specific child path), and `setModel3DInstances` gained structural no-op guard/clear logic to avoid unnecessary repeated updates that could contribute to React update-depth loops (`frontend/src/components/canvas/DrawingController.tsx`).
- Canvas 3D moving/resizing visual stability upgrade: `Model3DViewer` now rejects likely-blank WebGL frame captures, asynchronously pre-generates a real model preview via `model3DPreviewService`, and uses `suspendedFrame || modelPreviewFrame` as the suspended visual/cache source; this ensures drag/resize displays a model thumbnail instead of blank even when demand-render WebGL buffer capture is empty (`frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas 3D interaction policy alignment with Flow ThreeNode: moving/resizing in-canvas 3D containers no longer enters suspended-thumbnail mode; model viewport stays visible during transform while OrbitControls remains disabled during drag/resize. Suspended preview is now reserved for explicit external suspension (e.g., image-drag performance guard) (`frontend/src/components/canvas/Model3DViewer.tsx`).
- Canvas 3D/Flow ThreeNode external-drag policy update: while dragging other 2D images (`tanva-image-dragging`), both canvas 3D containers and Flow ThreeNode viewports now stay blank (no visible thumbnail fallback), while keeping hidden frame cache only for screenshot capture reliability (`frontend/src/components/canvas/Model3DViewer.tsx`, `frontend/src/components/flow/flow.css`).
- Canvas image-drag visual policy refinement: 3D containers and Flow ThreeNode now keep the current frame visible (instead of forcing blank) while other 2D images are dragged; render loops are still gated under `tanva-canvas-dragging`/`tanva-image-dragging` (including PathTracer sample loop), preserving drag FPS while avoiding abrupt blanking (`frontend/src/components/canvas/Model3DViewer.tsx`, `frontend/src/components/flow/nodes/ThreeNode.tsx`, `frontend/src/components/flow/flow.css`, `frontend/src/index.css`).
- Flow ThreeNode interaction polish: increased `NodeResizer` invisible hit area (22px) to make resize/scale handles easier to grab, removed paint containment clipping on ThreeNode root, and lifted the image output handle to a dedicated high z-layer so it stays visible above node content/resizer overlays (`frontend/src/components/flow/nodes/ThreeNode.tsx`, `frontend/src/components/flow/flow.css`).
- Canvas 3D white-capture fix: `Model3DViewer` now forces a same-camera render before capture and can fall back to an offscreen renderer for explicit camera captures; runtime snapshot payload now carries `frameDataUrl` and source tag, while `AutoScreenshotService` only consumes runtime snapshots and skips near-blank WebGL fallback frames to avoid inserting white rectangles.

## [Credits Patch - 2026-03-21]
### Changed
- Backend credits now apply `resolutionPricing` to any service that defines this pricing block (not only `*-image` service types).
- Seedream 5.0 (`doubao-seedream-5-0-260128`) now correctly deducts 60 credits when `imageSize=4K`.
- Added 4K pricing for Pro and Nano banana 2 edit/blend services:
  - `gemini-image-edit`: 4K -> 60 credits
  - `gemini-image-blend`: 4K -> 60 credits
  - `gemini-3.1-image-edit`: 4K -> 60 credits
  - `gemini-3.1-image-blend`: 4K -> 60 credits
- Non-4K edit/blend pricing remains unchanged at 30 credits.
- Correction: Pro mode 4K edit/blend pricing is 120 (not 60): `gemini-image-edit` 4K -> 120, `gemini-image-blend` 4K -> 120.

## [Flow Patch - 2026-03-21]
### Fixed
- Flow `runNode` image input resolution now falls back across multiple image candidates (instead of stopping at the first failed value), reducing intermittent `viewAngle` failures with error `缺少图片输入` when a stale temporary image ref exists but a valid `imageUrl` is also present (`frontend/src/components/flow/FlowOverlay.tsx`).

## [Language Provider Patch - 2026-03-21]
### Added
- Admin 设置页新�?`banana_text_provider`（Banana 语言链路供应商切换），支�?`auto`、`legacy_auto`、`apimart`、`legacy`�?

### Changed
- Backend `BananaProvider` 文本链路（`/api/ai/text-chat`、`/api/ai/tool-selection`）接�?Apimart `POST /v1/chat/completions`，并复用 `NANO2_API_KEY`�?
- Banana 文本默认模型切换�?`gemini-3-flash-preview-apimart`；若切回 147 链路会自动归一化为兼容模型�?
- Follow-up: Banana Apimart 文本默认模型调整�?`gemini-2.5-flash`，并对文本链路启用快速失�?快速切换（减少 503/429 场景下的无效重试等待）�?

## [Apimart Text Model Patch - 2026-03-22]
### Changed
- Switched Banana Apimart text default model from `gemini-2.5-flash` to `gemini-3-flash-preview`.
- Updated backend text default model mapping for `banana` / `banana-2.5` / `banana-3.1` to `gemini-3-flash-preview`.
- Updated frontend `aiChatStore` Banana text defaults to `gemini-3-flash-preview` to keep client/server defaults aligned.

## [Canvas Batch Download Patch - 2026-03-22]
### Added
- Canvas 组合选择工具栏新增“批量下载”按钮，支持一次性下载当前选中集合（含组块内图片）中的全部图片（`frontend/src/components/canvas/SelectionGroupToolbar.tsx`, `frontend/src/components/canvas/DrawingController.tsx`）�?

### Changed
- `DrawingController` 的单图下载逻辑新增静默模式和布尔返回值，供批量下载复用并在批量完成后统一提示结果（`frontend/src/components/canvas/DrawingController.tsx`）�?

## [Flow Patch - 2026-03-24]
### Added
- Flow: added `videoToGif` node and backend `POST /api/video-gif/convert` pipeline (ffprobe + ffmpeg palettegen/paletteuse + OSS upload) to convert connected videos into GIF output URLs.

## [Flow Patch - 2026-03-24]
### Changed
- Flow `Image` node title now supports inline rename on double-click (`Enter`/blur to save, `Escape` to cancel), persisting to `data.label` (`frontend/src/components/flow/nodes/ImageNode.tsx`).

## [Flow Patch - 2026-03-24-2]
### Changed
- Flow `videoToGif` node UI: moved GIF download action to top-right button and removed bottom "open original" link row.

## [Flow Patch - 2026-03-24-3]
### Changed
- Flow `videoToGif` node removed loop toggle and fixed default GIF playback loop to non-infinite.
- Flow `videoToGif` node removed right-side output handle; node now acts as a conversion/download terminal.
- Flow `videoToGif` node credits updated to 30 in frontend fallback config and backend default node config.

## [Flow Patch - 2026-03-24-4]
### Changed
- Flow `videoToGif` backend now converts by input video duration by default (no hard `120s` cap in default path), and forces GIF output loop to non-infinite (`-loop 1`) even if loop param is provided by legacy callers (`backend/src/oss/video-gif.controller.ts`).
- Flow `videoToGif` node helper text updated to reflect duration behavior (`frontend/src/components/flow/nodes/VideoToGifNode.tsx`).

## [Flow Patch - 2026-03-24-5]
### Changed
- `videoToGif` conversion endpoint now integrates credits billing: pre-deduct 30 credits on start, mark success/failed status in `ApiUsageRecord`, and auto-refund on conversion failure (`backend/src/oss/video-gif.controller.ts`, `backend/src/credits/credits.config.ts`, `backend/src/oss/oss.module.ts`).
- Backend/frontend default node config for `videoToGif` now align with `serviceType=video-to-gif` and `priceYuan=0.3` for pricing/config consistency (`backend/src/admin/services/node-config.service.ts`, `frontend/src/services/nodeConfigService.ts`).
- Tencent Speech no-audio resilience: backend now probes input video audio stream before `ProcessMedia`; if no audio stream is detected, it auto-injects a silent AAC track via ffmpeg, uploads the patched video to OSS, and submits Tencent task with the patched URL. Added env toggles `TENCENT_MPS_AUTO_INJECT_SILENT_AUDIO` (default `true`), `TENCENT_MPS_FFPROBE_TIMEOUT_MS` (default `20000`), and `TENCENT_MPS_FFMPEG_TIMEOUT_MS` (default `180000`).

## [Bilingual Patch - 2026-03-29]
### Changed
- Frontend payment panel now uses locale-aware copy (`useLocaleText`) for order status, filter tabs, QR/payment prompts, and manual verification CTA (`frontend/src/components/payment/PaymentPanel.tsx`).
- Frontend library panel now uses locale-aware copy for upload/delete/send-to-canvas flows, detail panel labels, history filter/pagination, and 3D preview status text (`frontend/src/components/panels/LibraryPanel.tsx`).
- Frontend layer panel now uses locale-aware copy for panel header/actions, item/layer context menu labels, pending-upload badge/tooltip, default auto-generated item names, and bottom stats summary (`frontend/src/components/panels/LayerPanel.tsx`).
- Frontend toolbar now uses locale-aware copy for line-style picker labels, major tooltips/titles, and clear-canvas confirmation text (`frontend/src/components/toolbar/ToolBar.tsx`).
- Frontend AI chat dialog now uses locale-aware copy in key interaction controls: bottom parameter/tool buttons, upload/send helper prompts, history toolbar labels, and image/video preview action tooltips (`frontend/src/components/chat/AIChatDialog.tsx`).
- Frontend prompt optimization panel now uses locale-aware copy for labels/placeholders/errors/CTA buttons in the long-press expansion settings panel (`frontend/src/components/chat/PromptOptimizationPanel.tsx`).
- Frontend global keyboard shortcut handler now uses locale-aware copy for clipboard JSON toasts and cloud-save warning/error messages (`frontend/src/components/KeyboardShortcuts.tsx`).
- Frontend project manager modal now uses locale-aware copy for header, create/select/delete actions, leave-guard prompts, rename/delete confirms, empty state, and pagination text (`frontend/src/components/projects/ProjectManagerModal.tsx`).
- Frontend account badge now uses locale-aware copy for greeting, auth status labels/source tooltip, and logout button text (`frontend/src/components/AccountBadge.tsx`).
- Frontend app loader/overlay loading indicator now use locale-aware default loading messages (`frontend/src/components/AppLoader.tsx`, `frontend/src/components/AppLoadingIndicator.tsx`).
- Frontend auth wrapper now uses locale-aware copy for session-expired toast, auth-check loading message, and reload CTA (`frontend/src/components/AuthWrapper.tsx`).
- Frontend forgot-password modal now uses locale-aware copy for step labels, input placeholders, validation errors, and success/failure toasts across phone/verify/reset steps (`frontend/src/components/auth/ForgotPasswordModal.tsx`).
- Frontend autosave status/manual-save button now use locale-aware copy for saving/error/warning labels and blocked-cloud-save messaging (`frontend/src/components/autosave/AutosaveStatus.tsx`, `frontend/src/components/autosave/ManualSaveButton.tsx`).
- Frontend pending-upload leave guards now use locale-aware copy for navigation interception prompt title/message, detail lines, and action buttons (`frontend/src/components/guards/PendingUploadLeavePrompt.tsx`, `frontend/src/components/guards/PendingUploadNavigationGuard.tsx`).
- Frontend canvas zoom/focus/image-size indicators now use locale-aware copy for zoom menu entries/tooltips, focus-mode toggle tooltip, and original-size mode badge text (`frontend/src/components/canvas/ZoomIndicator.tsx`, `frontend/src/components/canvas/FocusModeButton.tsx`, `frontend/src/components/canvas/ImageSizeIndicator.tsx`).
- Frontend workflow history panel now uses locale-aware copy for empty/loading states, restore flow prompts, action labels, and panel header controls (`frontend/src/components/workflow-history/WorkflowHistoryButton.tsx`).
- Frontend layer-tool toggle and shared-template card now use locale-aware copy for toolbar/template action labels (`frontend/src/components/toolbar/LayerTool.tsx`, `frontend/src/components/template/SharedTemplateCard.tsx`).
- Cleaned residual Chinese inline comments in protected-route/template-overlay/smart-image utility components to keep bilingual scan baseline accurate (`frontend/src/routes/ProtectedRoute.tsx`, `frontend/src/components/template/TemplateLibraryOverlay.tsx`, `frontend/src/components/ui/SmartImage.tsx`).
- Frontend image/3D upload triggers now use locale-aware error copy for upload failure and picker readiness/opening errors (`frontend/src/components/canvas/ImageUploadComponent.tsx`, `frontend/src/components/canvas/Model3DUploadComponent.tsx`).
- Cleaned residual Chinese inline comments in canvas helper/renderer and shared UI primitive files to keep bilingual scan baseline accurate (`frontend/src/components/canvas/SelectionBoxOverlay.tsx`, `frontend/src/components/canvas/SnapGuideRenderer.tsx`, `frontend/src/components/canvas/ScaleBarRenderer.tsx`, `frontend/src/components/flow/nodes/GenerationProgressBar.tsx`, `frontend/src/components/ui/context-menu.tsx`, `frontend/src/components/ui/dropdown-menu.tsx`).
- Frontend OSS demo and prompt-optimizer demo pages now use locale-aware copy for user-facing actions, field labels, helper texts, and error messages (`frontend/src/pages/OSSDemo.tsx`, `frontend/src/pages/PromptOptimizerDemo.tsx`).
- Cleaned residual Chinese inline comment in app entry route bootstrap to keep bilingual scan baseline accurate (`frontend/src/main.tsx`).
- Frontend selection-group toolbar now uses locale-aware copy for capture/group/ungroup/batch-download/send-to-dialog action labels and tooltips (`frontend/src/components/canvas/SelectionGroupToolbar.tsx`).
- Cleaned residual Chinese inline comments/log labels in canvas container/interaction helpers to keep bilingual scan baseline accurate (`frontend/src/pages/Canvas.tsx`, `frontend/src/components/canvas/GlobalZoomCapture.tsx`, `frontend/src/components/canvas/InteractionController.tsx`).

## [Bilingual Patch - 2026-03-30]
### Changed
- Frontend background-removal tool + removed-image export panel now use locale-aware copy for upload prompts, success/failure messages, action buttons, and empty states (`frontend/src/components/canvas/BackgroundRemovalTool.tsx`, `frontend/src/components/canvas/BackgroundRemovedImageExport.tsx`).
- Frontend image preview modal now uses locale-aware copy for default title/history title, close/loading labels, generated-time tooltip, and fallback image alt text (`frontend/src/components/ui/ImagePreviewModal.tsx`).
- Frontend template modal now uses locale-aware copy for public/my tabs, loading states, user-template cards, add-template card, delete confirmations, and empty placeholders (`frontend/src/components/template/TemplateModal.tsx`).
- Frontend toolbar color/text controls now use locale-aware copy for eyedropper hints, transparent/fill labels, text style titles, color/alignment labels, and Chinese font display names (`frontend/src/components/toolbar/ColorPicker.tsx`, `frontend/src/components/toolbar/TextStylePanel.tsx`).
- Frontend expand-image selector and Sora2 test page now use locale-aware copy for operation hints/tooltips and Chinese prompt helper text (`frontend/src/components/canvas/ExpandImageSelector.tsx`, `frontend/src/pages/Sora2Test.tsx`).
- Frontend debug panels now use locale-aware copy for memory/history/cache labels, retry/API status text, and action buttons (`frontend/src/components/debug/MemoryDebugPanel.tsx`, `frontend/src/components/debug/HistoryDebugPanel.tsx`, `frontend/src/components/debug/CachedImageDebug.tsx`).
- Cleaned residual Chinese-only comments in MiniMap/text-selection overlay components to keep bilingual scan baseline accurate (`frontend/src/components/flow/MiniMapImageOverlay.tsx`, `frontend/src/components/canvas/TextSelectionOverlay.tsx`).
- Bilingual scanner baseline for unadapted TSX files reduced from `30` to `17` in this round.
- Removed deprecated RunningHub test page and public route (`/runninghub-test`) from frontend entry routing (`frontend/src/main.tsx`, `frontend/src/pages/RunningHubTest.tsx`, `helloagents/wiki/modules/frontend-app.md`).
- Frontend global-history list/detail views now use locale-aware copy for headers, filters, search placeholders, empty states, delete/undo prompts, and detail metadata labels (`frontend/src/components/global-history/GlobalImageHistoryPage.tsx`, `frontend/src/components/global-history/GlobalImageDetailModal.tsx`).
- Bilingual scanner baseline further reduced from `17` to `14` after removing `RunningHubTest` and adapting global-history pages.
- Flow add-panel template/custom empty states and category chips now use locale-aware labels (including `全部/All`, `其他/Other`, and placeholder subtitle copy) to avoid mixed-language UI in English mode (`frontend/src/components/flow/FlowOverlay.tsx`).
- Layer default naming now follows current locale for newly created layers (`图层 N`/`Layer N`), and layer panel display maps legacy `图层 N`/`Layer N` aliases to current language without mutating stored names (`frontend/src/stores/layerStore.ts`, `frontend/src/components/panels/LayerPanel.tsx`).
- Project default naming now follows current locale (`workspacePage.prompt.defaultName`) for auto-created/fallback projects, and header quick-switch display maps legacy `未命�?`/`Untitled*` aliases to current language (`frontend/src/stores/projectStore.ts`, `frontend/src/components/layout/FloatingHeader.tsx`).
- Payment package badges now localize backend-provided `tag/bonus` labels such as `首充翻倍` and `送X%`/`+X%` to prevent Chinese-only badge text in English mode (`frontend/src/components/payment/PaymentPanel.tsx`).


## [Seedream5 Provider Switch - 2026-04-05]
### Added
- Admin settings add `seedream5_provider` (`doubao` / `watcha`) to switch Seedream 5.0 provider channel.
- Backend Seedream5 service reads `seedream5_provider` and routes to Doubao or Watcha at runtime.

### Changed
- Watcha Seedream channel now supports dedicated env vars: `WATCHA_SEEDREAM_API_KEY`, `WATCHA_SEEDREAM_ENDPOINT`, `WATCHA_SEEDREAM_MODEL`.

## [Library Interaction Patch - 2026-04-05]
### Changed
- `�?-> 全局历史` 卡片单击行为从“直接发送到画板”改为“先打开左侧详情浮层”，详情浮层布局�?`个人素材` 保持一致，并提供发�?下载/删除操作（`frontend/src/components/panels/LibraryPanel.tsx`）�?
- `库` 面板内的 `个人素材` �?`全局历史` 卡片统一支持双击打开全屏预览（复�?`ImagePreviewModal`），单击仍用于选中并展示详情（`frontend/src/components/panels/LibraryPanel.tsx`）�?

## [Project Library Patch - 2026-04-05]
### Changed
- `库` 面板新增独立 `项目库` 标签（与 `全局历史`、`个人素材` 并列），按当前项�?ID 过滤展示项目内历史记录，并维护独立搜�?筛�?分页状态（`frontend/src/components/panels/LibraryPanel.tsx`）�?
- `项目库` 复用历史卡片交互：单击打开详情浮层（发送到画板/下载/删除），双击打开全屏预览；删除后会按项目过滤条件刷新当前列表（`frontend/src/components/panels/LibraryPanel.tsx`）�?

## [Membership Credit Policy Patch - 2026-04-08]
### Changed
- 后端新增独立业务策略模块 `backend/src/business-policy/*`，把会员积分策略统一收口�?`SystemSetting[membership_credit_policy]`�?
- 新增管理后台接口 `GET/POST /api/admin/membership-credit-policy`，支持配置赠送衰减值、固定积分有效期、签到奖励、签到有效期�? 日连签奖励、会员刷新周期�?
- 新增管理后台接口 `GET/POST/PATCH /api/admin/membership-plans*`，支持会员套餐列表管理、创建与编辑�?
- `PaymentService.processPaymentSuccess` �?`CreditsService.adminAddCredits` 现在�?`fixedCreditExpireDays` 创建充�?手工补发积分 lot，可�?`fixed_window` �?`permanent` 之间切换�?
- `CreditsService.claimDailyReward` 改为读取后台配置的签到积分、签到有效期�?7 日连签奖励�?
- `MembershipService.decayDailyGiftCredits` �?`MembershipService.refreshYearlySubscriptionQuotaLots` 改为读取后台配置，不再写�?`50/30`�?
- 任务接口文档补充�?`task/2026-04-08-tanva-membership-api.md`，覆盖后台策略接口与配置生效点�?
- 前端管理后台 `系统设置` 下新�?`VIP管理` 子页，集成会员套餐列表管理与会员积分策略配置�?
- 后台管理员正向加积分改为进入 `gift` 池，不再按固定积分处理；这部分积分会参与赠送积分衰减，并在 VIP 状态下�?`pauseGiftDecay` 保护�?
- 新增会员每日赠送积分发放任务：活跃会员按套�?`dailyGiftCredits` 每日自动发放一笔赠送积分，幂等键按“订�?+ 自然日”控制�?
- `/my-credits` 页面挂载时新增一次静默签到兜底，再刷新余额与交易流水，避免全局自动签到与页面首屏请求存在时序竞争时，看不到当日签到记录�?
- `CreditsService.claimDailyReward` 改为在事务内锁定 `CreditAccount` 行并再次校验业务日，修复多入口同时触发签到时可重复发放的问题�?
- `grantFreeUserMonthlyQuotaIfNeeded` 改为在事务内锁定 `CreditAccount` 行后再检查本周期发放记录，修复多个并发请求同时命中账户初始化/余额查询路径时，免费月额度可能重复记交易的问题�?
- `/my-credits` 页面移除额外的静默自动签到，自动签到重新收口为应用入口单点触发，减少无意义并发请求�?
- Admin/Credits: 统一模型管理开始升级为正式定价结构，vendor 支持 `pricing.defaults + pricing.rules`，管理台可维护默认积�?默认价格与规格规则价格；后端预扣费兼容解析新旧结构，并把命中�?`pricingSnapshot` 写入 API 使用记录审计字段�?
- upstream request telemetry 新增 `type` 字段，按请求/响应�?MIME、URL �?body 特征推断�?`text` / `video` / `picture`，便于在 `upstream_requests` 里区分不同媒介请求（`backend/src/telemetry/upstream-fetch-logger.ts`, `backend/src/telemetry/openobserve-telemetry.service.ts`）�?
- upstream request telemetry 扩展 `type` 枚举�?`text` / `video` / `picture` / `audio` / `file` / `binary` / `other`，并新增 `origin` / `origin_host` 记录发起请求时的来源域名，优先继承当前入站请求头，缺失时回退上游请求头中�?`Origin/Referer`（`backend/src/telemetry/request-context.ts`, `backend/src/telemetry/openobserve-request.interceptor.ts`, `backend/src/telemetry/upstream-fetch-logger.ts`, `backend/src/telemetry/openobserve-telemetry.service.ts`）�?

## [Chat Video Managed Pricing Defaults - 2026-04-29]
### Fixed
- Backend video-provider billing now applies managed route `pricing.displayConfig.defaultSelections` to missing billing specs before pre-deduct. Chat-created Seedance tasks now use the same default spec context as canvas nodes, so managed route pricing can match instead of falling back to static `doubao-video` pricing.

## [Tencent Kling2.6 Param Alignment - 2026-04-12]
### Changed
- Tencent route for `kling-2.6` now maps two-image input to official start-end request shape: first frame in `FileInfos` + `LastFrameUrl`, while non-start-end image inputs are tagged as `Usage=Reference`.
- Tencent `kling-2.6` now normalizes output params to documented capabilities: `Duration` constrained to `5/10`, `Resolution` constrained to `720P/1080P`, and start-end mode enforces `OutputConfig.AudioGeneration=Disabled`.
- Frontend `FlowOverlay` now avoids force-setting `sound=on` for Tencent `kling-2.6`, so user-selected sound intent can be transmitted (Tencent start-end no-audio rule is still enforced by backend).

## [Tencent Kling2.6 Image-2 Handle Fix - 2026-04-13]
### Changed
- Frontend `kling2.6` node now exposes `image-2` input in Tencent route even under `std` mode (not only `pro`), so users can actually configure start-end frames.
- Flow connection validation and edge admission rules now allow `image-2` for Tencent `kling-v2-6` route in both `std/pro`, while non-Tencent routes keep the original `pro`-only behavior.
- Added Tencent-route fallback detection for legacy nodes without explicit `vendorKey/platformKey`: when node metadata default vendor is `tencent_vod`, `image-2` is still enabled.

## [Tencent Kling3.0 Route Alignment - 2026-04-13]
### Changed
- Backend `video-provider` routing now prioritizes `klingModel=kling-v3-0` and always dispatches to managed `kling-3.0` flow (even when frontend provider is `kling-o3`), preventing accidental `3.0-Omni` path selection.
- Backend video-task query now resolves managed Tencent tasks by taskId prefix first, so `kling-v3-0` tasks are polled correctly even if frontend provider remains `kling-o3`.
- Frontend Tencent detection for `kling-o3` no longer treats missing `vendorKey/platformKey` as Tencent by default; it now requires explicit Tencent vendor keys or metadata `managedRoutes.defaultVendor=tencent_vod`.
- Frontend Tencent Kling parameter mapping now applies the Tencent sound behavior consistently to both `kling-2.6` and `kling-v3-0` routes (no non-Tencent `pro => sound=on` override on Tencent path).

## [Billing Idempotency Patch - 2026-04-13]
### Changed
- Frontend AI chat send path now has local in-flight guard for `send`, `optimized send`, and `resend`, preventing duplicate trigger bursts from rapid click/Enter.
- Frontend Flow `runNode` now has per-node in-flight guard, preventing concurrent duplicate runs of the same node before status updates settle.
- Frontend request clients now send `Idempotency-Key` for image/video generation and `generate-video-provider` calls; retries reuse the same logical request key.
- Backend `CreditsService.preDeductCredits` now supports idempotent pre-deduct (short-window duplicate detection by `idempotencyKey` and request fingerprint) and reuses existing `apiUsageId` instead of charging again.
- Backend `withCredits`, `generate-video-provider`, and `video-gif/convert` now forward idempotency keys into credits pre-deduct flow.

## [CORS Header Fix For Idempotency - 2026-04-13]
### Changed
- Backend Fastify CORS `allowedHeaders` now explicitly allows `idempotency-key`, `x-idempotency-key`, and `x-request-id`, fixing browser-side `Failed to fetch` on `/api/ai/generate-image` preflight in cross-origin dev.
- Stable(Tencent) Banana Fast pricing remains `30` credits in backend deduction and frontend display matrices.

## [Banana Route Billing Consistency - 2026-04-13]
### Changed
- Backend image credit pre-deduct now writes explicit `channel` from frontend `bananaImageRoute` (`normal -> apimart`, `stable -> tencent`) to avoid route mismatch during charging.
- Channel normalization no longer maps `nano2` to Tencent; `nano2` is normalized to `apimart` for billing channel resolution and usage remark generation.
- Tencent Banana pricing override now treats explicit route as highest priority (`stable` always Tencent matrix, `normal` always non-Tencent matrix).
- Pre-deduct duplicate detection now prioritizes `idempotencyKey`: when key exists it no longer falls back to `requestFingerprint` dedup in the same window, preventing two intentional consecutive runs from being merged into one billing record.
- Frontend image request layer now injects Banana route using runtime store state first (`window.__tanvaBananaImageRoute`), then persisted preferences, and writes route into `providerOptions` for every image request call.
- Frontend image requests now include `X-Banana-Image-Route`; backend CORS allows this header for cross-origin preflight.
- Wan Dynamic Pricing: Prisma migration `202604140002_backfill_wan_dynamic_pricing_from_aliyun` 现将 `wan-2.6` / `wan-2.6-r2v` / `wan-2.7` 升级�?`resolution × durationSec` 线性定价，并在阿里云百炼基线上执行“每�?+20 积分”上浮（720P `0.8 �?秒`�?080P `1.2 �?秒`，按现有 `1 �?= 100 积分` 自动折算�?`80 / 120 积分每秒`）�?
- Wan Credits Runtime: DashScope Wan 直连接口现在会把 `managedModelKey / vendorKey / resolution / durationSec / generationMode` 一并传入积分预扣，避免已有动�?pricing migration 生效后仍因请求上下文缺失而回退到固�?`600` 积分（`backend/src/ai/ai.controller.ts`）�?
- Pricing Catalog Modal: 画布右上角帮助菜单新增“定价一览”，前端支持查看全部模型或单模型定价；后端新�?`GET /api/credits/pricing/models` 只读接口，直接返回默认价、规则条件和 evaluator 公式，线性定价可直接展示计费公式�?

## [GPT-Image-2 Resolution + Fallback Alignment - 2026-04-24]
### Changed
- Frontend `gptImage2` node now shows `Resolution` selector (`1K/2K/4K`) and defaults to `1K`.
- Frontend `gptImage2` enforces APIMart 4K ratio limits in node UI: only `16:9 / 9:16 / 2:1 / 1:2 / 21:9 / 9:21` are selectable at `4K`, with invalid ratio auto-correction.
- Frontend run pipeline now sends `gptImage2` `resolution` and `official_fallback`; `official_fallback` defaults to `true`.
- Backend Nano2 provider/service and DTO now accept/passthrough `official_fallback` to APIMart payload.
- Backend/Frontend default node config metadata for `gptImage2` updated to enable resolution selector and carry default `officialFallback=true`.
- Frontend `gptImage2` now hard-fixes resolution options to `1K/2K/4K` (ignores incomplete metadata subsets such as only `1K`) and uses video-node style dropdown menus for both aspect ratio and resolution.
- Backend `nano2` provider now normalizes GPT-Image-2 `resolution` to APIMart-required lowercase values (`1k/2k/4k`) before upstream submission, preventing silent fallback to default 1k when frontend selects 2K/4K.
- GPT-Image-2 `official_fallback` default changed to `false` across frontend fallback config, flow runtime fallback, backend node defaults, and nano2 provider request fallback.

## [Generate4 Billing Route Consistency - 2026-04-27]
### Changed
- Flow `Generate4` execution now resolves provider from node-level `modelProvider` (same as node UI selection), instead of always using global provider.
- Flow route-aware credits for Banana image nodes now prioritize node-level `modelProvider` for tier resolution in both normal/stable routes, fixing mismatched `Pro/Fast/Ultra` badge costs.
- Credits transaction history enrichment now includes `outputImageCount` from API usage records.
- `/my-credits` transaction rows now show `xN` when `outputImageCount > 1`.

## [Parallel Multi-Image Canvas Visibility - 2026-04-27]
### Changed
- Canvas matrix layout for multi-image generate/edit/blend now uses centered horizontal-first placement (for `X4`, no forced four-grid), preventing “only one visible now” caused by right-only expansion.
- AI chat result remote-url extraction now accepts persistable image refs (OSS key/proxy/path), not just `http(s)` URLs, so multi-result images can be correctly placed on canvas.
- Parallel placeholder creation for chat `X4/X8` is now eager (all placeholders created before task queue starts), so even when runtime concurrency drops to `1`, users can still see all pending slots immediately.
## [Canvas Expand Selector Viewport Lock Fix - 2026-04-28]
### Changed
- Expand image selector now reprojects frame and preview positions on every canvas viewport change (`zoom/pan`), so fixed expansion bounds no longer drift while zooming/panning.
- Expand image selector world/screen coordinate conversion now consistently applies `devicePixelRatio`, fixing high-DPI offset and size mismatch during resize/drag interactions.
- Expand apply flow remains in-place replacement for the current `imageId` (no extra image node creation), matching direct-on-original editing behavior.
## [Expand Image Keep Source + Placeholder Output - 2026-04-29]
### Changed
- Removed legacy `expand-image` in-place replacement branch in `DrawingController` quick-upload event handling.
- Expand results now follow placeholder/new-image insertion path and no longer overwrite the source image node.

## [Main-Based Canvas Performance Migration - 2026-05-04]
### Changed
- Canvas viewport writes on the `lt-dev10` worktree now use guarded atomic `setViewport` updates, with RAF-batched global gesture zoom and reduced inactive overlay subscriptions.
- Flow `ImageSplit` previews now reuse shared image loading and support both `imageN` and legacy `imgN` output handles.
- Flow `TextPrompt` resize now batches ReactFlow node state updates until resize end, using local preview during the drag.
- Flow node palette now supports search by name/type/description, Quick Connect is filtered to palette-visible enabled node types, and redundant Flow snapshot hydration/write-back is skipped when signatures match.
- Flow `TextChat` now sends only its connected/manual node prompt to text generation, without global chat context injection.
- Flow `AnalyzeNode` now exposes Analysis/Prompt/JSON skill presets, stores `analysisSkillId`, and keeps connected text prompts as appended instructions.
- GPT-Image-2 stable route supplier switched from Apimart to Tencent VOD AIGC in `Nano2Provider`: when `providerOptions.banana.imageRoute=stable`, backend now submits `CreateAigcImageTask` with `OG/image2_*` mapping and returns Tencent channel metadata.

## 2026-05-12 Seedance Update
- Flow/Seedance Video: removed Seedance 2.0 Fast from model selector and added Seed 2.0 Lite (doubao-seed-2-0-lite-260428), with legacy 2.0-fast compatibility parsing.
- Flow/Seedance Video: added mode inputs 
eference_images / irst_frame / start_end / smart_frames and aligned ideo_mode passthrough + validation.
- Flow/Seedance Video: added online limit hints in node UI (Enterprise 600 RPM, Individual 80 RPM, Enterprise concurrency 10).

## [AI Chat Canvas Placeholder Timeout - 2026-06-08]
- AI Chat image-generation error status now dispatches a canvas placeholder remove event as a generic fallback.
- Canvas AI predictive placeholders now carry `createdAt/expiresAt` metadata and `useQuickImageUpload` removes expired or orphaned placeholders, preventing stuck 95% waiting boxes after task timeout or missed remove events.

## [AI Chat Research Case Alignment - 2026-06-08]
### Fixed
- Agent research cases now treat user-specified architects/subjects as hard filters during Volcengine web-search keyword expansion, model extraction, and post-extraction validation.
- Agent research case lookup now uses a two-stage flow: first plan concrete building/project names with the text model, then run real Volcengine web/image search for each planned project name.
- Agent research now emits a text-first `research_text` event: the text model answers with candidate cases first, the backend extracts project keywords from that reply, and Volcengine search then uses those extracted keywords to build image/source-backed case cards.
- Project-level research search now ranks per-project web results instead of dropping results that do not exactly match the Chinese project title; known architect seeds are used only as search-entry fallbacks and still require real web sources before display.
- Research case image lookup now remains tied to the extracted case list; when real search is disabled, fails, or returns no matching cases, the backend returns an explicit no-result summary instead of unrelated static architecture cases.
- AI Chat research-only responses now render the bottom text from the same `research_result` payload used by the case cards, including no-result summaries.
## [Director Console LibTV Camera Pose Unification - 2026-07-19]
### Fixed
- Director Console camera helper, active-camera preview and screenshot rendering now share one camera-pose resolver.
- LibTV-style manual-coordinate, manual-rotation and character-look-at modes are mutually exclusive; manual rotation is no longer overwritten by `lookAt()`.
- Camera follow now preserves an explicit character-relative offset, updates the rendered camera when its target moves, and recalculates the offset when position is edited.
- Switching the camera from the inspector now also selects that camera; new/default camera rotation and FOV copy/format match the observed LibTV controls more closely.
- Camera screenshot fullscreen now opens an in-console modal lightbox with close-button, backdrop and Escape dismissal instead of navigating to a new browser tab.

### Added
- Restored LibTV's top-level `导出到画布` as a narrowly scoped property-timeline export: it records the active camera WebGL canvas in real time, uploads a remote MP4/WebM asset, and inserts it through the existing canvas video-asset event.
- Timeline playback now feeds the sampled `displayedScene` into the main viewport, fixing previously static preview and exported footage.
- Global History now supports request-scoped image-picking mode. Director panorama history selection writes the selected remote image into `scene.skybox`; AI scene import history selection returns the same remote image into the dialog source preview without sending it to the canvas.
- LibTV-style trajectory drawing now works for both characters and the main camera. Viewport control points support add/move/delete/clear plus linear/curve modes; paths persist with the property timeline and compile into arc-length-timed position keyframes, including character ground/Gaussian height resolution.
- Replaced the six remaining procedural Director body fallbacks with independent CC0 skinned glTF assets from Quaternius Ultimate Animated Character Pack: Viking, Knight, Ninja, Elf and two Goblins. Extended pose mapping for the pack's `.L/.R` upper/lower-leg bone names and recorded the bundled CC0 license.
- Split LibTV's body and torso controls into distinct calibrated joints: lower body/abdomen uses `body`, while upper torso/chest remains `spine`, with exact aliases across Mixamo, Universal Base and Quaternius 23-joint rigs.
- Added an eight-body pose audit harness and completed a 20-pose batch render (160 body/pose combinations) in an independent SwiftShader WebGL browser with zero application console errors.
- Director camera screenshots now remoteize immediately and persist as remote-only `scene.cameraShots`; reopening the console hydrates the gallery, while send-to-canvas reuses an existing remote URL instead of uploading it twice.
- The property timeline minimize control is now functional, collapsing the 250px editor to its 42px transport bar and restoring it with an accessible expand control.

### Removed
- Physically removed the obsolete Director viewport clip-frame renderer, thumbnail renderer, free-flight recorder, legacy camera animation preview, recorded/path helper overlays and live-camera override.
- Deleted the unused legacy shot timeline, preview-clip, clip-animation, camera-path editor, lens and shot-preset modules, along with focal-length, aperture, focus-distance, roll and legacy path fields from the Director camera contract.
## 2026-07-19 — LibTV 导演台相机预览姿态与画幅修正

- 导演视角中的机位模型现在同步共享相机解析器计算出的最终位置和四元数，跟随、手动旋转、坐标注视和角色注视不再出现“视锥正确但机位模型朝向错误”。
- 相机视锥使用导演台当前画幅比例，不再固定为 16:9；机位预览、视锥和截图继续共享同一套相机姿态/FOV 语义。
- 导演台 scene 写入在 React commit 前同步更新内部权威引用，修复连续相机编辑、截图新建机位与异步上传回写之间可能由旧 scene 覆盖新 scene 的竞态；外部 scene 重载时同步水合摄像机截图画廊。
- 新增项目自有 CC0 标准 Gaussian Splat 起伏地面回归资产（4225 splats，135200 bytes）及确定性生成脚本；独立 Chromium/SwiftShader 实测 HTTP 加载、Drei 渲染零错误，XYZ 地面索引在 X=-2/0/2 返回 0.098/0.296/0.472。
- Director Harness 新增完整 React Flow + Director Modal 持久化宿主，可记录 `flow:updateNodeData`、卸载并刷新重开；浏览器回归证明相机位置/注视模式与远程截图分组恢复，序列化数据不含 `data:`/`blob:`。场景树对象行补齐 LibTV 同等 button 语义与键盘 Enter/Space 选择。
- 顶栏“导出到画布”改为只在动画时间轴模式显示，场景编辑模式隐藏；完整 Modal 浏览器快照已分别验证两种状态，匹配 LibTV 默认导演台/时间线快照。
- 底部工具栏从仅 hover title 的图标条改为 LibTV 同构的“图标 + 常驻文字”，补齐 `移动 (V)`、`全景图`、`AI 识图导入` 等精确文案和 navigation 语义；添加角色一级菜单同步改为 `添加空对象`、`群众 (3x3)`，几何模型收进独立二级入口。移除 Toolbar 遗留但不可见的九宫格/删除/撤销参数接口。
- 场景属性数值显示对齐 LibTV：缩放 `300%`、全景旋转 `0°`、透明度 `0.40`、高度 `0.0` 使用带格式文本提交，天空颜色使用 `#` + 六位 hex；XYZ 轴标签升级为可左右拖动调整的按钮。场景树补回 LibTV 快照中的常驻“搜索场景对象”标签。
- 角色属性颜色从原生 color picker 改为 LibTV 的 hex 文本，统一缩放固定一位小数，新角色默认色对齐 `#4F8EF7`。姿势调节分组/文案重排为“手臂 — 肩”“腿部 — 髋”及独立左右小节，补齐角度文本框 aria 语义，并移除 LibTV 快照不存在的额外“重置姿势”按钮。
- 属性时间线控件对齐 LibTV：自动帧/循环播放改为按钮，播放头和总时长使用同名文本输入，时间单位为 `s`/`ms` 单按钮，缩放改为 range；增删轨收敛为上下文“新建轨道/移除轨道”。未建轨角色不再预先列出，主轨改名“主机位”，展开属性与常驻“绘制轨迹”分离。
- 导演台 Flow 节点补齐 LibTV 的“资产管理”按钮，复用现有 `MaterialLibraryPanel` 状态入口，真实打开个人/团队素材与画布元素管理面板；与“打开导演台”并列显示，不提供空壳交互。
- 修复导演台默认场景仅存在于 Modal 内存兜底的问题：Flow 新建节点现在直接 seed 完整 `createDefaultDirectorConsoleData()`；历史缺 scene 节点首次打开时立即通过节点数据事件自愈写回，用户不编辑直接关闭也能保存看到的默认角色、机位、环境和地面设置。
- 导演台输入句柄由 `any` 收紧为 `image`。对象删除现在原子清理对应属性轨/运动轨迹，删除机位额外清理其持久化截图并回落 activeCamera；“全部发送”只消费当前有效机位分组，修复已删除机位的隐藏截图仍可能被输出的问题。
- 修复角色旋转单位与 LibTV/场景/摄像机面板不一致：角色属性输入和轴拖动现在显示/编辑角度，写入时再转换成 Three.js 弧度，保留既有 gizmo、关键帧与渲染内部单位。AI 识图生成期间关闭按钮与背景关闭不再被 busy 禁用，真正兑现“关闭不会中断识图任务”。
- 时间线旋转插值改为最短弧：角色根旋转和姿势关节按 2π 弧度周期，摄像机按 360° 周期，修复 350°→10°、170°→-170° 等关键帧跨界时反向绕长路的问题；位置/缩放/FOV 等仍保持线性插值。
- 属性时间线从整 Vec3 关键帧扩展为逐轴 component 轨：角色位置/旋转/缩放与机位位置/旋转/注视点可分别给 X/Y/Z 打帧，FOV 保持标量轨；时间线模式右侧面板补齐 LibTV 的“当前帧有/无关键帧”菱形按钮。旧整向量轨仍可采样并在轴按钮删除时安全清理，轨迹 position 轨会排除冲突的分量轨。
- 加固逐轴轨兼容优先级：重新建轨会替换同属性旧整向量轨，采样时先应用旧整向量基值、再由 component 轨覆盖对应轴，避免轨道数组顺序导致结果漂移；三轴输入改为可收缩布局，新增菱形按钮后仍保持在 320px 检查器内。
- 真实打包 `propertyTimeline.ts` 执行确定性断言时发现并修复分量 rotation 仍走标量线性插值的问题。回归现证明：仅 X 位置打帧时中点 `[5,2,3]`（Y/Z 不漂移）、摄像机 Y 轴 350°→10° 中点为 360°、旧整向量 `[1,2,3]` 与新 X=7 共存时结果为 `[7,2,3]`。
- 新增永久属性时间线回归门禁 `npm run verify:director-timeline`，直接打包并执行真实 `propertyTimeline.ts`，严格校验 X/Y/Z 建轨、新轨为空、单轴动画不污染其他轴、350°→10° 最短弧和旧整向量/新分量轨优先级；该门禁、前端生产构建及 `git diff --check` 均已通过。
## [Director Open-source Assets on OSS/TOS - 2026-07-19]

### Changed
- Director Console bundled CC0 glTF, texture and Gaussian Splat assets now resolve through the configured public OSS/TOS base at `director-assets/v1/open-source/`, bypassing frontend-server bandwidth while retaining a local fallback when no public base is configured.
- Added a repeatable backend upload command that preserves glTF-relative paths and writes immutable cache metadata plus a source SHA-256 object metadata value.

### Fixed
- Director local model import now accepts a complete GLTF package instead of silently uploading only the first selected file. It parses external buffer/image URIs, rejects missing/path-escaping dependencies, preserves declared relative directories in an isolated remote package, uploads dependencies before the GLTF entry, and persists only the remote entry URL; the full-Modal browser gate verifies upload and reload with an external `buffers/model.bin` resource.
- Director timeline playhead/duration fields now preserve incomplete editing drafts, commit on Enter/blur, cancel on Escape, convert seconds/milliseconds consistently, clamp playhead boundaries, and pull an out-of-range playhead back when duration shrinks. The permanent full-Modal browser verifier covers all of these cases.
- Director full-Modal persistence acceptance now enters/exits the real Fullscreen API and deletes an active camera carrying a persisted screenshot, property track and trajectory, proving dependent cleanup, active-camera fallback and non-reappearance after reload.
- Character trajectory curves, waypoint handles and pointer hit-testing now use the same scene position/rotation/scale transform as rendered characters; Gaussian-snapped curve heights use the same terrain sampler as position keyframes. Camera trajectories remain in world space at the camera's own Y level. This fixes XYZ motion drifting away from the drawn curve, including the default 3× scene scale.
- Character trajectory commits now generate a paired `rotation.y` track from the exact same normalized path samples as the position track. The established +Z model-forward convention follows Catmull-Rom/linear tangents with shortest-arc interpolation, so the face direction stays locked to travel direction through bends.
- Timeline playback now directly samples persisted trajectories every frame for exact curve position/tangent heading and current-XZ Gaussian height; closed Catmull-Rom paths use cyclic neighbors. Character trajectory UI adds follow/reverse/fixed facing plus degree offset controls, and legacy trajectories dynamically follow without manual migration.
- Auto-key now has an unmistakable red recording state and explanatory toast/tooltip. During playback, inspector keyframe diamonds stop evaluating the moving ±20ms window, preventing the right property panel from flashing while the viewport continues sampling animation every frame.
- Timeline trajectories now drive skeletal mixers from the absolute playhead. Path arc-length speed automatically selects walk/run for characters without an explicit motion and scales gait playback against 1.4 m/s walk / 3.2 m/s run reference speeds; Gaussian finite-difference gradients add heading-relative root pitch/roll on slopes.
- Director rigs now map `footL/footR` across both bundled skeleton families (`Foot.L/R`, `foot_l/r`, Mixamo aliases). After each absolute-time Mixer sample, a four-pass CCD solve applies hip→knee→foot contact at independently sampled terrain heights and aligns each sole up-axis to the local Gaussian normal; unsupported uploaded rigs safely skip the solver.
- Removed the legacy `widthScale` and procedural-body fallback from Director Console body rendering, so all eight LibTV body choices are now represented exclusively by their independent licensed meshes.
- Fixed Agent/headless Director capture using the obsolete two-argument canvas-output call and reporting success before the image node existed. The runner now awaits the three-argument output API, rejects a missing node, and is covered by `npm run verify:director-output` for the remote payload, `source → img` handles, placement, and completion ordering.
- 2026-07-19：修复导演台 AI 全景图“提示生成成功但画面不变化”：此前上游图片连线始终覆盖 `scene.skybox`，现在上传、AI 生成或历史选择代表用户明确选定的当前全景并优先渲染，清除后再回退上游连线。新增 `verify:director-panorama` 浏览器门禁，覆盖连线图→AI 新图即时应用、远程 URL 持久化以及刷新后不被旧连线反向覆盖。
- 2026-07-19：继续修复导演台全景加入后“看不到球体、乌漆嘛黑”：2:1 等距图不再只依赖 Three.js `scene.background`，与普通图片统一渲染真实 BackSide 内视球；OSS URL、OSS key 与历史 proxy 包装复用统一图片解析链，加载错误不再静默吞掉；纹理状态绑定来源 URL，消除切换时把旧纹理误报为新图 ready 的竞态。全景浏览器门禁升级为读取 WebGL 实际像素，确认贴图真正可见而非仅状态成功。
- 2026-07-19：修复全景球的另一条真实黑屏路径：右栏允许半径缩到 10，而默认导演相机距世界原点约 15，固定在原点的 BackSide 球会在相机位于球外时完全不可见。天空球现逐帧跟随当前导演/机位相机保持同心；新增“半径 10、相机在原球外仍有贴图像素”门禁。全景加载失败与源图片接近纯黑也会直接在导演台显示具体提示，不再只留下黑视口。
- 2026-07-19：修复图片节点手动连接导演台会被静默拒绝：`isValidConnection` 虽允许图片来源进入 `directorConsole/target`，但 `canAcceptConnection` 遗漏导演台分支并最终返回 false；现补齐单全景入口容量规则。导演台节点同时支持 `?directorNodeId=<id>` 项目深链自动打开，便于协作验收。已将全景可见性验收截图上传 TOS，并在项目 `580085f6-0948-4ac6-8890-0a3a644f4a8a` 最新导演台左侧添加图片节点及 `img → target` 边。

## [Annual Membership Cycle Guard - 2026-07-20]

### Fixed
- Paid membership upgrades no longer trust `PaymentOrder.metadata.membershipCycleSwitch` as the only cycle-reset signal. A real current/target billing-cycle mismatch always reopens the target cycle from `paidAt`, so a monthly subscription upgraded to yearly cannot retain the old monthly expiry even when the order marker is absent or false.
- Membership upgrade activation now re-reads and validates the subscription, entitlement snapshot, newly granted credit lot and carried credit-lot expiries before the payment transaction can commit. Any mismatch rolls the whole transaction back; the guard never compensates or grants credits outside the original paid-order amount.

### Added
- Added an hourly read-only audit for paid annual upgrades from the previous 48 hours. It reports subscription, entitlement and credit-lot period violations without automatically changing membership data or credit balances.
- Added `npm run verify:membership-cycle`, covering missing/false order markers, explicit cycle resets, retained same-cycle periods and invalid cycle durations.
## [Volc Asset Review Error Feedback - 2026-07-22]

### Fixed
- Ark `CreateAsset` image-dimension validation failures now return actionable HTTP 400 messages instead of truncated raw upstream payloads wrapped as 502.
- Ark asset polling content-review rejections now return a replace-image instruction as HTTP 400 instead of a generic gateway failure.
- Volc asset review responses retain the upstream error code and request ID for diagnosis without exposing raw upstream details to users.
- Manual and connection-triggered image review failures now show an immediate error toast while keeping the same message on the image node.
- Added `npm run verify:volc-asset-errors` to cover Ark response parsing and user-facing error mapping without making a paid upstream request.
# 2026-07-24

- 系统设置新增可定时、可指定用户、可配置每用户展示次数的维护公告；公告支持标题、富文本和纯图片正文，并改为服务端跨设备展示计数。
- Image Chat 从 GPT-5.6 Luna 恢复为 Gemini 多模态三档（2.5 Flash / 3.5 Flash / 3.1 Pro），ToAPIs 补齐真实模型 ID、abilities 与后端一致的 0.1 元固定价；小T新增 `analyze_image` 宿主工具并复用相同图片分析接口。
# 2026-08-03

- Flow/视频资产持久化：通用视频节点的同步成功、正常轮询成功和刷新恢复成功统一先将上游视频复制到 OSS，只有 OSS URL 才能写入节点与历史；上传失败时不再把供应商临时 URL 或 HTTP URL 当作最终设计资产。
- 新增 MiniMax Hailuo H3 腾讯 VOD 接入：真实验证 `Hailuo/H3` 的 2K、4 秒任务可成功提交并完成；新增 Flow「海螺 Hailuo」模型族节点，由 Tanva 后端动态代理 new-api 模型目录，根据所选模型/模式渲染输入端口、规格和价格，并将该节点纳入视频 Run 注入与重复提交保护名单。Hailuo 的 UI 与 Run 时长校验统一消费模型目录的 `min/max/step`，避免历史节点配置拒绝合法的 4 秒；new-api 任务扫描只排除旧 type=23 被动镜像任务，type=67 保持主动轮询，修复任务永久停在 `NOT_START/50%`。new-api type=67 task adaptor 统一校验 2K/4K、4–15 秒和多模态素材限制，在提交前将输出时长、唯一参考视频真实时长及超过 5 张后的图片附加费纳入唯一计价，并以 `X-NewApi-Consumed-Credits` 回传精确积分供 Tanva 后扣。2K 为 120 积分/处理秒，4K 为 150 积分/处理秒，超额图片 30 积分/张，音频免费；Tanva 内部腾讯 VOD endpoint 增加 H3 请求构建与独立任务查询前缀。
- 修复 Hailuo H3 腾讯轮询误报成功：腾讯可能返回外层 `FINISH`，但嵌套 `AigcVideoTask` 仍带非零 `ErrCode` 和失败消息；后端现在优先识别该错误，并要求存在真实视频 URL 后才报告成功，同时给 base64 图片上传保留原始 MIME，避免无类型对象继续进入腾讯任务。
- Flow/连线：连接线释放到节点主体时，会按拖拽方向和媒体类型自动选择兼容的输入/输出端口，并继续复用现有连线校验、容量限制、替换策略和协作广播；释放到真实端点时保持 React Flow 原有行为。
- Flow/Seedance 2.5：单个参考视频新增“视频编辑 / 视频延长 / 多模态参考”模式；视频编辑自动跟随输入视频时长，并在直连 Ark 与 managed/new-api 路径强制提交 `ratio=adaptive`、`duration=-1`。
- Backend/Seedance：视频编辑的 `duration=-1` 不再进入普通 4–30 秒计费校验；参考视频探测后按真实输入时长生成正数计费上下文，同时保持上游请求的 `duration=-1`。
- new-api/Doubao：保留 `/v1/videos` 的 `provider_options.videoMode`，并在 Seedance 2.5 视频编辑模式显式透传 Ark 所需的 `duration=-1`，修复兼容层把该字段静默丢弃导致上游判定参数缺失。

## 2026-08-11 — 微信公众号登录二维码刷新防风暴

### Fixed

- 独立登录页在微信公众号 access token/二维码创建失败后停止自动重试，修复错误态触发 effect 立即重入造成的二维码请求死循环。
- 登录页与登录弹窗的二维码刷新增加 5 秒可见冷却；请求期间和冷却期间禁止重复点击，刷新时保留当前二维码直到新会话创建成功。
- 二维码创建接口按匿名浏览器 visitor ID（旧客户端回退真实 IP + User-Agent）实施 5 秒服务端限流；Redis 可用时跨实例原子生效，绕过前端的重复请求返回 HTTP 429。
- 同一进程并发获取微信公众号 access token 时复用 in-flight 请求，避免微信缓存未命中时并发穿透。
# 2026-09-05 — JZXZ 核心宿主能力继续对齐

- 桌面小T补齐 `query_canvas` 与 `query_capabilities` 宿主事件：可按范围读取当前项目画布摘要/选中节点/邻接关系，并按节点类型查询可用能力规格，结果回写到真实会话消息元数据。
- 复刻对照文档更新为当前事实：Capability Host 已支持受控 HTTPS/本机回环 HTTP 的 Streamable HTTP/SSE MCP；尚未完成项收敛为专业软件桥接随包分发、Windows Utility Process、外部插件安装、签名/更新和正式 Windows 验收。
- 小T `choices` 卡补齐参考 WebUI 的交互闭环：可点选、输入“其他”、回车提交，并能根据回放数据显示已选项；旧桌面状态缺少 protocol 字段时连接器面仍按 stdio 兼容渲染。
- 桌面任务头新增技能选择器，内置建筑设计、专业软件 MCP、PPT/XLSX、DOCX/PDF 等技能；选择写入设备级桌面偏好，新建对话沿用选择，并随每次小T请求下发当前技能清单。
- 桌面 AI 消息中的 HTTP(S) 链接和绝对本地路径接入受控 `tanva:open-target` IPC：分别交给系统浏览器或系统默认应用打开，网页端仍使用原生链接行为。
- 连接器工具面支持在快速连接时选择 SSE 或 Streamable HTTP；参考程序导出的 UTF-8 BOM `appsettings.json` 可直接导入；AI 消息“复制”复制渲染后的纯文本，“复制 Markdown”保留原始 Markdown。
- Electron 打包显式包含桌面运行时解析、参考 MCP 配置归一化和内置模板模块，并随包带 `desktop-bundle` 资源槽位；当前仅验证目录与模板机制，未伪造专业软件运行时或桥接资源。
- 小T执行过程卡片改为可折叠时间线，完成回合默认收拢、执行中保持展开，并展示最多 12 个步骤；本机工具查询结果同时回传真实 `inputSchema`，便于下一步调用使用准确参数。
- 新增 `scripts/importDesktopBundle.mjs`：可从用户提供的参考安装目录导入隔离 Python/Node、MCP Skills 及其依赖到 `desktop-bundle/Settings`，先 dry-run 统计文件量，再用 `--force` 写入；跨平台状态检查不会把 Windows `.exe` 误报为 macOS 可执行。
- 增加 `pack:desktop:win` NSIS 构建入口，并让运行时解析器支持显式 Windows 平台测试；参考 WindowsMCP 的 `serve` 启动参数和资源路径已纳入安装包模板。
## 2026-09-06

- **桌面版作品汇报主流程**：新增与参考程序对应的作品汇报制作工具面，支持素材上传到 OSS、章节启停与自定义、网页/PPT 展示形式、语言、页面风格、播放动画和演示者模式；配置按会话之外的本地偏好保存，持久化素材只保留远程引用，生成时提交完整 JSON 给小T并复用现有 HTML/PPT 产物链路。
- **桌面版宿主工具**：新增 `open_report_builder` 宿主工具，使小T可以按用户意图打开作品汇报制作器。
- **作品汇报产物路线**：网页模式明确加载 `design-presentation-web` 并要求生成可编辑 HTML、打开文件工作台；PPT 模式明确加载 `pptx-generator`、校验真实 PPTX 并通过 `present_file` 交付，避免回退到旧模板工具。
- **配置交付**：作品汇报制作器新增配置 JSON 和大纲 Markdown 下载；导出前过滤 `data:`、`blob:`、`flow-asset:` 等临时资源，只输出远程 URL/路径引用。
- **配置器对齐**：补齐参考程序的页面风格九项、动画推荐组合与自由多选、页面排版/文字排版/色彩搭配；增加使用教程、示例作品入口和按项目类型的章节模板。
- **桌面聊天容错**：本地 Codex 可执行文件未配置或启动失败时，普通桌面聊天自动回退到远程小T，并复用同一轮消息，避免桌面包出现无响应对话。
# 2026-09-06

- 建筑能力继续补齐：新增 `validate_structure`（跨度、柱网间距的方案阶段筛查）和 `estimate_mep_loads`（按房间面积、人数、单位面积功率/用水量估算电气、冷负荷和日用水），两者均通过 Electron 内置 `architecture` Capability Host 暴露，结果写入项目工程操作回执并带有明确的专业复核边界。
- 平面方案实体化链路已接通：`generate_floor_plan` 输出的房间多边形可经 `materialize_floor_plan_model` 生成 BIM 房间构件和 Blender 挤出网格参数，再交给 `blender.create_floor_plan_meshes`，避免“只有计算结果、无法进入建模”的断点。
- 新增 `generate_building_mass`：根据建筑轮廓、层数和层高生成建筑级 BIM 体量及 Blender 挤出网格，场地分析结果可以继续流入建筑体量推演，而不是只能停留在指标报告。
- 新增 `generate_section_elevation`：从建筑轮廓、层数和层高生成结构化剖面/立面线稿、楼层标高和专业软件下一步动作，补齐建筑表达从体量到视图的过渡。
- 新增 `run_construction_workflow`：一次调用串联空间计划、矩形平面排布、房间 BIM/Blender 网格、工程量和材料清单，支持 `allowPartial` 明确控制超容量方案是否继续处理已放置空间。
- 工程量提取现在按语义处理建筑体量（m³）和房间饰面（m²），并新增供应商登记、设计变更审批，避免采购链只有草稿创建而没有主数据和状态闭环。
- `run_construction_workflow` 支持 `idempotencyKey`：同一项目任务重复请求会重放已完成结果而不重复创建 BIM 构件和材料清单，降低桌面端重试造成的重复工程数据。
- 工程工作流失败时恢复执行前的项目工程状态，避免在实体化或提量失败后留下半套 BIM、工程量和材料清单。
- 连接中心手工调用内置建筑/采购工具时，自动注入当前项目 ID 和面板任务 ID；未选择项目时阻止调用并给出提示，避免工程数据脱离项目范围。
- 连接中心手工调用建筑/采购工具后也写入项目工程操作回执，与小T自动调用共享同一审计记录结构。
- 新增 `generate_construction_schedule`：按施工任务依赖生成可持久化的开始/结束日期、楼层/专业任务和总工期，并拒绝缺失前置任务与循环依赖。
- 新增 `record_construction_progress`：回填任务进度和实际时间，自动更新计划总进度/状态，并阻止前置任务未完成时推进后续任务。
- 新增 `record_site_inspection`：记录现场质量检查项、证据和不合格项，自动生成 `continue_construction` 或 `create_rectification_order` 下一步。
- 补齐整改闭环：新增 `create_rectification_order` 和 `close_rectification_order`，支持由不合格检查项生成整改单、分配负责人/截止日期，复验通过后关闭或重新打开。
- 新增 `validate_site_setbacks`：按场地与建筑包围盒计算左/右/前/后退界，支持统一侧向退界和分方向阈值，输出逐栋违规证据，供方案筛查进入后续建筑体量与报规流程。
- 新增 `validate_parking_access`：校验停车位、无障碍车位、进场道路宽度、消防车道宽度和转弯半径等项目阈值，输出逐项证据及 `continue_design` / `revise_site_plan` 下一步动作。
- 新增 `estimate_energy_performance`：按围护结构面积、传热系数、度日和内部负荷估算方案能耗与 EUI，并支持项目输入的 EUI 上限校验，供方案比较和 BIM 交付前筛查。
- 新增 `reconcile_purchase_order`：按采购订单逐行汇总已交、已验收、拒收和未交数量，持久化对账记录并返回关闭订单、继续收货或处理异常的下一步动作，补齐供应链收口。
- 新增 `close_purchase_order`：在全部订单行交付且无拒收物料时关闭采购订单，记录关闭人/时间并把下一步交给应付交接；未完成或有拒收时明确拒绝关闭。
- 新增 `handover_to_accounts_payable`：基于已关闭采购订单生成应付交接单，汇总含税应付金额、发票号和付款条款并持久化，补齐采购到财务交接。
- 新增 `review_payment_handover` 与 `record_payment`：应付交接单支持审核、驳回/挂起、分次付款和余额追踪，付款完成后进入财务收口，补齐订单到付款执行的状态链。
- 新增 `close_finance`：付款余额清零后关闭财务交接，记录关闭人/时间并返回采购周期完成状态，消除财务链末端未实现的下一步。
- 工程操作回执写入增加 409 乐观锁冲突的有限重试，AI 和连接中心并发记录时会重新读取最新版本再追加，减少审计丢失。

- 修复 Electron 桌面聊天误走“只提交不回流”的本地 Codex 分支，统一恢复小T流式执行与画布/工具交付链路。
- 作品汇报配置器补齐会话级生成模型选择、章节上下移动和内嵌示例预览。
- Electron 增加受控工作文件夹：目录选择、递归列举、文本读取、确认写入和系统文件夹定位，并作为小T宿主工具提供。

- 采购异常闭环补齐：新增 `resolve_delivery_discrepancy`，支持拒收批次按数量复验接收或退货，退货后可按未交数量补货；对账改为按交付台账计算净收货量、拒收量、退货量并按单位汇总，关闭订单会再次校验台账。
- 应付异常闭环补齐：审核驳回或挂起后可通过 `revise_payment_handover` 修改发票号、付款条款和税率并保留审核历史后重新提交；财务关闭返回 `workflowStatus: complete` 与空下一步，采购到付款链路不再指向未实现动作。

- 建筑网格输出修正：体量与房间挤出模型现在按底面/顶面连续顶点生成，面索引与顶点布局一致；剖面/立面线段坐标改为稳定的小数精度，避免交给 Blender/SketchUp 时出现错面或异常坐标。

- 装修能力补齐：新增 `generate_renovation_scope`，按房间面积、周长、层高和门窗洞口估算地面/墙面/顶面饰面工程量，支持损耗率与材料编码，结果可直接进入 BOM、Blender 和 SketchUp 后续动作。

- 建筑到装修采购的一键流程已串联：`run_construction_workflow` 可接收 `renovationRooms`，把地面/墙面/顶面饰面工程量与建筑构件工程量合并进入 BOM，并返回 Blender/SketchUp 后续动作。

## 2026-09-07 — Wan3.0 文生视频

- 新增 Wan3.0 画布节点、模型目录/后台模板、API、异步任务恢复、历史与视频输出连接。
- 继续走 new-api 阿里渠道，新增跨数据库幂等注册命令。
- 官方标准价 × 1.5：45/90/180 积分每秒；新增路由、参数、积分与网关注册验证。

### Wan3.0 Compose 自动补丁

- 新增 `2026-09-07/001-add-wan3-0-video.sql`，接入现有 `_apply.sh`，完整 Compose 启动自动完成模型/渠道/价格注册。
- 增加隔离 PostgreSQL 验证脚本，覆盖缺少源渠道回滚、重复启动跳过、SQL 幂等及人工禁用保护；更新部署说明。

- 2026-09-08：定向同步 TapCanvas-pro new-api token 计费修复：实际上下文重选档位、冻结请求基础倍率、输入/输出分别预扣、额度越界拦截和异常核账日志。补充跨档/缓存/结算幂等回归；Go 构建与计费包测试通过，既有 stream scanner 测试失败已用修改前代码复现。详见 `wiki/new-api-token-billing-sync-20260908.md`。

- 2026-09-08：继续定向同步 TapCanvas-pro new-api：Chat/Responses 参数与工具兼容、Responses SSE 终态与无损 JSON 聚合、流状态保留、远程媒体免下载 token 估算；补齐真实 Responses/Chat-via-Responses 入口接线。构建与相关回归通过，旧 Claude 文件测试及 helper 并行全局配置干扰见 `wiki/new-api-capability-sync-20260908.md`。

- 2026-09-08：同步 new-api 全局主题、导航、首页与动态 API 文档 UI，保持 Tanvas logo/favicon 和企业标识；绘图日志结果图/参考图改为直接缩略图、点击放大，历史内联图片先转 Blob 展示。修复文档取消请求复用与浅色代码对比度，11 项测试通过。详见 `wiki/new-api-ui-sync-20260908.md`。

- 2026-09-09 GPT-Image-2.5 production fix (101): added ToAPIs .cn migration matching; backed up and registered both models and four default/vip abilities. Rebuilt/reloaded tanvas-api with saved-catalog compatibility fixes. Verified the public node catalog, deployed model selector, and gateway pricing entries. No paid generation executed.

- 2026-09-09 Jichuan GPT-Image-2.5 (101 deployed): synchronized TapCanvas jichuan-image channel only, added Jichuan to unified GPT-Image-2.5 model selector and low/high/xhigh/max quality control. Imported pixel-size/remote-reference edits contract. All qualities keep Tanva 20/30/40 credits at 1K/2K/4K; no source quality-price matrix copied. Live catalog, frontend bundle and gateway resolution-only pricing verified. See wiki/gpt-image25-jichuan.md.

- 2026-09-09 Local only: Jichuan GPT-Image-2.5 quality choices reduced to high/xhigh/max, default max; legacy low/auto/missing values normalize to max, prices unchanged. No deployment.

- 2026-09-09 Local only: frontend GPT-Image-2.5 fixed to Jichuan gpt-image-2.5; removed model selector, retained high/xhigh/max (default max). Legacy variant nodes normalize to the single model at display/execution. Updated palette metadata and agent model contract; no deployment.

## 2026-09-10 历史邀请积分恢复衰减（仅本地，用户自行部署）

- 移除 legacy_referral_migration + legacyReferralUnverified 对每日免费积分衰减的豁免；已有迁移批次无需改库，按实际剩余额度与账户余额上限扣减。会员/白名单保护、签到独立清理和每日幂等保持原规则，不追补历史漏衰减。
- 回归覆盖历史迁移批次参与衰减、连续多日清零、尾额不足 50、当日重复执行和充值余额保护；衰减策略测试、消费/衰减服务回归及后端构建通过。

## 2026-09-27 历史邀请免费积分恢复衰减（101 已部署）

- 按用户明确口径取消历史邀请待核账批次的每日衰减豁免，保留真实核账标记、VIP/白名单与充值保护、签到独立清理和每日幂等。只执行当日规则，不追扣历史天数。
- 事务回滚预览后，逐账户备份并校验快照，111 个账号共衰减 5,198 分；10 个当日已处理、1 个零余额跳过。指定账号“小鹿”扣 50 后余额 3,351。生产 reload 和健康检查通过，详见 `wiki/free-credit-decay-resume-20260927.md`。

## 2026-09-13 邀请积分逐账户核验与充值保护（101 已部署）

- 按用户最终口径撤销“全部历史奖励视为已消费”，原额回放 784 个账户的成功消费/退款/衰减；226 个完成有证据的修正或核验，4 人共返还 258，Jayden 返还 150 后余额 47,060。116 个无新增待处理奖励，442 个历史证据未闭环不自动改账。
- 未核验历史迁移批次继续优先消费，暂缓衰减；核验后真实余量及新邀请正常衰减。新增其他非衰减批次余额保护，防止陈旧免费批次侵蚀充值余额。
- 新增独立扫描、执行与回归脚本；逐账户事务/备份/计划校验/原流水保留/幂等修正，消费归属与退款来源一致。后端测试、构建、生产事务回滚验证及编译服务内存回归通过；生产定向更新并 reload，健康检查通过。详见 `wiki/free-credit-jayden-audit-20260913.md`。

- 2026-09-20：视频生成收敛到 new-api 单轨，移除 Seedance Ark 直连回退、旧生成入口与备用火山密钥；网关失败直接报错，保留网关内资源引用重试。见 `wiki/video-single-gateway-20260920.md`。

- 2026-09-20：修复视频停止后重提与退款状态不一致。运行任务保留身份，预扣 pending 节点防重不再超时失效；退款/成功回调核验上游终态，提交不确定保留预扣，停止视频超时自动退款并扩展网关任务服务端补偿。

## 2026-10-05：Tanva 独立桌面浏览器授权（待部署）

- 新增本企业 `/api/auth/desktop/*` PKCE grant、本站网页登录回授权页、固定 tanva callback、一次兑换为独立 Cookie 会话；生产授权状态要求 Redis 原子 CAS，不改数据库结构。
- 新 JWT 首字段随机 jti 区分 bcrypt 可见的 refresh token 前缀，桌面退出保留网页登录。
- 新增安全、真实 Nest/Fastify HTTP 和真实 Redis 跨实例消费测试；前端严格限制桌面授权 returnTo，并通过构建。仅源码与隔离验证，不声明生产端点可用。

### 2026-10-05 · 独立Tanva桌面对话积分与持久回执

- 新增Cookie鉴权 `/api/desktop/v1` 模型/余额/完整ChatCompletions/回执查询，复用既有个人批次与团队积分账本；当前DeepSeek V4.1 Flash每次模型请求30积分，视觉/工具能力依现有new-api注册目录，运行期确认提供型号。
- 请求主键与事务锁保留永久幂等；受理与个人预扣/团队预留原子提交，未知受理保留费用；已拿到真实回复的结算失败可只补原账本恢复，用户客户端停止不触发退款或重发。
- 实际隔离PostgreSQL与Nest/Fastify Cookie HTTP回归通过，新增 `npm run test:desktop-chat` 自动容器清理runner；未部署或执行生产付费模型任务。详见 `wiki/modules/backend-desktop-chat.md`。


## 2026-10-05 DeepSeek 官方用量结算

- 桌面新请求按官方人民币峰谷/缓存价格和1.5倍率结算，按用户最终要求每个物理请求积分向上取整，保留精确金额对账。预算预扣原子退差、原lot与成员quota保留；上游请求编号留存。旧固定30回执不追改。
- 无新增钱包/字段/迁移；本次仅本地代码与隔离测试，不部署、不额外生产付费。
- 网页文字对话、提示词优化与HTML PPT运行按钮改为“按量”，停止显示旧固定积分预览和节点配置兜底；tooltip说明实际token费用和按次向上取整。通用旧预览协议、其他固定价业务与小T2积分保持原边界，见 `wiki/deepseek-web-billing-20261005.md`。

## 2026-10-05 New API消费订单闭环

- 既有ApiUsageRecord新增独立消费状态、权威证明和自动对账游标；签名Webhook/主动查询按网关实际人民币消费×1.5×100按单ceil，不依赖模型正文usage。原个人lot/团队预留账本只结算一次，输出状态与费用状态分开。
- 未知消费、响应丢失、进程重启均保留原订单只查账/补账；只有权威零消费拒绝退款。迁移不回填旧记录；本地隔离PG验证及协议文档已新增，部署仍须两端配置签名secret和权威通知/查询。
- 最终 `npm run build` 与开启 `TANVA_CONSUMPTION_GO_INTEGRATION=1`、指定真实桌面transport的 `npm run test:desktop-chat` 全部通过。临时PG实际执行新增迁移SQL；真实Go Relay经本地供应商、网关账务/outbox、签名GET与重复HTTP通知，收敛到PG个人钱包只扣3积分（quota9656、人民币0.019312），输出仍待恢复。真实退款事务失败恢复、过期gift不复活、旧revision不回退终态与团队quota回归通过；未部署生产。完整命令见 `wiki/modules/backend-gateway-consumption-orders.md`。

## 2026-10-08 生产后端恢复及磁盘清理

- 使用既有 ecosystem 配置恢复缺失的 `tanvas-api`，保存 PM2 列表；修复开机服务 `User=undefined`，内网及公网健康检查通过。
- 按用户授权删除 30 份 TapCanvas 数据库备份并保守清理 Docker 缓存和闲置镜像，实测释放 19.60 GiB，占用 81% → 70%；在线数据库、Agent 数据及容器状态保留。见 `wiki/production-recovery-cleanup-20261008.md`。

## 2026-10-08 new-api 程序及鲁班渠道更新

- 本机重新构建 `f6f0b941` 的 web 和 Linux amd64 静态程序，生产仅打包并替换 new-api；容器、公网健康及程序/页面校验通过，已保留旧镜像和更新前数据库备份。
- 用户提供密钥后通过临时环境注入执行 `001/003` 原子事务，新增已启用 `lluban-chat`（ID 51、22 模型、66 路由、0.4 倍率），未修改 `.env`。保留旧路由，未执行会影响小T/图像理解的 `002`。
- 修复 `003` 局部变量 `settings` 与生产列同名造成的 SQL 歧义，并扩展真实列回归验证；两个隔离 PostgreSQL 迁移测试通过。详见 `wiki/lluban-chat-channel-20261008.md`。

## 2026-10-05 New API 首次请求定价缓存窗口

- 只读确认原Flash请求在新网关启动、SQL定价补丁完成与首次60秒缓存同步之间，被旧内存ModelRatio拒绝400；预扣160分已全退，净扣0。新启动事务在加载内存配置之前只修正三个Flash alias峰值1/4/.02并清其固定价，保留其他模型、渠道、分组与小T配置；坏JSON/写入失败回滚并阻止启动。
- SQLite缺行/幂等/事务失败/首次内存价目、两连接12并发启动与独立写入保留其他键、临时真实PostgreSQL12并发/坏JSON回滚测试及Go主程序构建均通过；未部署或重启生产。消费签名两端未配置仍是独立上线限制，详见 `wiki/modules/backend-gateway-consumption-orders.md`。

- 2026-10-12：企业库后端 `4ec4d43e` 已部署 101；定向事务迁移、PM2重载和公网鉴权/健康检查通过，详见 `wiki/modules/backend-enterprise-library.md`。
