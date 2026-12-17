import { useEffect, useState } from "react";
import {
  getTenants,
  getTenantStats,
  createTenant,
  updateTenant,
  addTenantDomain,
  removeTenantDomain,
  setTenantApiKeys,
  getTenantPaymentConfig,
  setTenantPaymentConfig,
  addCredits,
  type TenantInfo,
  type TenantStat,
  type TenantPaymentConfig,
  type SetTenantPaymentConfigBody,
} from "@/services/adminApi";

// 支付配置表单字段：明文回显，密文留空=不变
type PayForm = {
  wechatAppId: string;
  wechatMchId: string;
  wechatSerialNo: string;
  wechatPrivateKey: string;
  wechatCertificate: string;
  wechatApiV3Key: string;
  alipayAppId: string;
  alipayPrivateKey: string;
  alipayPublicKey: string;
};
const EMPTY_PAY_FORM: PayForm = {
  wechatAppId: "",
  wechatMchId: "",
  wechatSerialNo: "",
  wechatPrivateKey: "",
  wechatCertificate: "",
  wechatApiV3Key: "",
  alipayAppId: "",
  alipayPrivateKey: "",
  alipayPublicKey: "",
};

/** 主站超管的租户管理面板（系统设置 → 租户管理） */
export default function TenantManagement() {
  const [tenants, setTenants] = useState<TenantInfo[]>([]);
  const [stats, setStats] = useState<TenantStat[]>([]);
  const [rechargeModal, setRechargeModal] = useState<{
    tenantName: string;
    adminId: string;
    adminLabel: string;
    balance: number;
  } | null>(null);
  const [rechargeAmount, setRechargeAmount] = useState("");
  const [rechargeReason, setRechargeReason] = useState("主站充值代理商积分池");
  const [recharging, setRecharging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // 新建租户表单
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: "", slug: "", host: "" });

  // 给某租户加域名
  const [domainInput, setDomainInput] = useState<Record<string, string>>({});

  // new-api key 配置：展开的租户id + 三档输入
  const [keyPanel, setKeyPanel] = useState<string | null>(null);
  const [keyForm, setKeyForm] = useState<{
    newApiKey: string;
    newApiKeyVip: string;
    newApiKeySvip: string;
  }>({ newApiKey: "", newApiKeyVip: "", newApiKeySvip: "" });
  const [keySaving, setKeySaving] = useState(false);

  // 支付配置：展开的租户id + 当前配置 + 表单
  const [payPanel, setPayPanel] = useState<string | null>(null);
  const [payCfg, setPayCfg] = useState<TenantPaymentConfig | null>(null);
  const [payForm, setPayForm] = useState<PayForm>(EMPTY_PAY_FORM);
  const [paySaving, setPaySaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setErr(null);
    try {
      const [ts, st] = await Promise.all([getTenants(), getTenantStats()]);
      setTenants(ts);
      setStats(st.tenants);
    } catch (e: any) {
      setErr(e?.message || "加载失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async () => {
    if (!form.name.trim() || !form.slug.trim()) {
      setErr("名称和 slug 必填");
      return;
    }
    try {
      await createTenant({
        name: form.name.trim(),
        slug: form.slug.trim(),
        host: form.host.trim() || undefined,
      });
      setForm({ name: "", slug: "", host: "" });
      setShowCreate(false);
      await load();
    } catch (e: any) {
      setErr(e?.message || "新建失败");
    }
  };

  const toggleStatus = async (t: TenantInfo) => {
    try {
      await updateTenant(t.id, { status: t.status === "active" ? "suspended" : "active" });
      await load();
    } catch (e: any) {
      setErr(e?.message || "更新失败");
    }
  };

  const handleHomepageChange = async (t: TenantInfo, homepage: "default" | "newway" | "xingdou") => {
    if (homepage === t.homepage) return;
    try {
      await updateTenant(t.id, { homepage });
      await load();
    } catch (e: any) {
      setErr(e?.message || "更新首页模板失败");
    }
  };

  const handleToggleHideLogo = async (t: TenantInfo) => {
    try {
      await updateTenant(t.id, { hideLogo: !t.hideLogo });
      await load();
    } catch (e: any) {
      setErr(e?.message || "更新隐藏 Logo 设置失败");
    }
  };

  const handleToggleHideMobileRecharge = async (t: TenantInfo) => {
    try {
      await updateTenant(t.id, { hideMobileRecharge: !t.hideMobileRecharge });
      await load();
    } catch (e: any) {
      setErr(e?.message || "更新隐藏 m 站充值入口设置失败");
    }
  };

  const handleToggleHideMobileRegister = async (t: TenantInfo) => {
    try {
      await updateTenant(t.id, { hideMobileRegister: !t.hideMobileRegister });
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "更新隐藏 m 站注册入口设置失败");
    }
  };

  const handleRechargeAdminPool = async () => {
    if (!rechargeModal) return;
    const amount = Number(rechargeAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
      setErr("请输入大于 0 的整数积分");
      return;
    }
    setRecharging(true);
    setErr(null);
    try {
      await addCredits(
        rechargeModal.adminId,
        amount,
        rechargeReason.trim() || "主站充值代理商积分池",
      );
      setRechargeModal(null);
      setRechargeAmount("");
      await load();
    } catch (e: any) {
      setErr(e?.message || "充值失败");
    } finally {
      setRecharging(false);
    }
  };

  const handleAddDomain = async (tenantId: string) => {
    const host = (domainInput[tenantId] || "").trim();
    if (!host) return;
    try {
      await addTenantDomain(tenantId, { host });
      setDomainInput((s) => ({ ...s, [tenantId]: "" }));
      await load();
    } catch (e: any) {
      setErr(e?.message || "添加域名失败");
    }
  };

  const handleRemoveDomain = async (tenantId: string, domainId: string) => {
    try {
      await removeTenantDomain(tenantId, domainId);
      await load();
    } catch (e: any) {
      setErr(e?.message || "删除域名失败");
    }
  };

  const openKeyPanel = (tenantId: string) => {
    setKeyPanel((cur) => (cur === tenantId ? null : tenantId));
    // 不回填明文（后端不返回），留空表示保持不变
    setKeyForm({ newApiKey: "", newApiKeyVip: "", newApiKeySvip: "" });
  };

  const handleSaveKeys = async (tenantId: string) => {
    setKeySaving(true);
    try {
      // 只提交非空字段；要清除某档请输入单个空格（trim 后为空 → 后端清除）
      const body: Record<string, string> = {};
      if (keyForm.newApiKey !== "") body.newApiKey = keyForm.newApiKey;
      if (keyForm.newApiKeyVip !== "") body.newApiKeyVip = keyForm.newApiKeyVip;
      if (keyForm.newApiKeySvip !== "") body.newApiKeySvip = keyForm.newApiKeySvip;
      await setTenantApiKeys(tenantId, body);
      setKeyPanel(null);
      await load();
    } catch (e: any) {
      setErr(e?.message || "保存 key 失败");
    } finally {
      setKeySaving(false);
    }
  };

  const openPayPanel = async (tenantId: string) => {
    if (payPanel === tenantId) {
      setPayPanel(null);
      return;
    }
    setPayPanel(tenantId);
    setPayCfg(null);
    setPayForm(EMPTY_PAY_FORM);
    try {
      const cfg = await getTenantPaymentConfig(tenantId);
      setPayCfg(cfg);
      // 明文字段回显，便于核对；密文字段留空表示保持不变
      setPayForm({
        ...EMPTY_PAY_FORM,
        wechatAppId: cfg.wechat.appId || "",
        wechatMchId: cfg.wechat.mchId || "",
        wechatSerialNo: cfg.wechat.serialNo || "",
        alipayAppId: cfg.alipay.appId || "",
      });
    } catch (e: any) {
      setErr(e?.message || "加载支付配置失败");
    }
  };

  const handleSavePayment = async (tenantId: string) => {
    setPaySaving(true);
    try {
      // 只提交有变化/有值的字段；要清除某项请输入一个空格
      const body: SetTenantPaymentConfigBody = {};
      (Object.keys(payForm) as (keyof PayForm)[]).forEach((k) => {
        if (payForm[k] !== "") body[k] = payForm[k];
      });
      await setTenantPaymentConfig(tenantId, body);
      setPayPanel(null);
      await load();
    } catch (e: any) {
      setErr(e?.message || "保存支付配置失败");
    } finally {
      setPaySaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">租户管理</h3>
        <div className="flex gap-2">
          <button
            onClick={() => void load()}
            className="rounded-md border px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
          >
            刷新
          </button>
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            {showCreate ? "取消" : "+ 新建租户"}
          </button>
        </div>
      </div>

      {err && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>
      )}

      {/* 分租户经营统计：下单/消耗走平台主账号，但数据按 tenantId 分开 */}
      {stats.length > 0 && (
        <div className="rounded-lg border bg-white p-4 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-gray-700">分租户经营统计</h4>
            <span className="text-xs text-gray-400">
              下单/消耗走平台主账号，数据按租户隔离
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-400">
                  <th className="py-1 pr-4 font-medium">租户</th>
                  <th className="py-1 pr-4 text-right font-medium">实付订单</th>
                  <th className="py-1 pr-4 text-right font-medium">营收(元)</th>
                  <th className="py-1 pr-4 text-right font-medium">售出积分</th>
                  <th className="py-1 pr-4 text-right font-medium">消耗积分</th>
                  <th className="py-1 text-right font-medium">调用次数</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.tenantId} className="border-t">
                    <td className="py-1.5 pr-4">
                      <span className="font-medium">{s.name}</span>
                      {s.slug && <span className="ml-1 text-gray-400">@{s.slug}</span>}
                      {s.isPlatform && (
                        <span className="ml-1 rounded bg-purple-100 px-1 text-purple-700">
                          主站
                        </span>
                      )}
                      {!s.known && (
                        <span
                          className="ml-1 rounded bg-amber-100 px-1 text-amber-700"
                          title={s.tenantId}
                        >
                          孤儿
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">{s.paidOrderCount}</td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">
                      {s.revenueYuan.toFixed(2)}
                    </td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">{s.creditsSold}</td>
                    <td className="py-1.5 pr-4 text-right tabular-nums">{s.creditsConsumed}</td>
                    <td className="py-1.5 text-right tabular-nums">{s.apiCallCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="rounded-lg border bg-gray-50 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              className="rounded-md border px-3 py-2 text-sm"
              placeholder="名称（如 Acme公司）"
              value={form.name}
              onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
            />
            <input
              className="rounded-md border px-3 py-2 text-sm"
              placeholder="slug（小写字母/数字/-）"
              value={form.slug}
              onChange={(e) => setForm((s) => ({ ...s, slug: e.target.value }))}
            />
            <input
              className="rounded-md border px-3 py-2 text-sm"
              placeholder="首个域名（可选，如 acme.localhost）"
              value={form.host}
              onChange={(e) => setForm((s) => ({ ...s, host: e.target.value }))}
            />
          </div>
          <div className="mt-3">
            <button
              onClick={() => void handleCreate()}
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              创建
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-sm text-gray-400">加载中…</div>
      ) : (
        <div className="space-y-3">
          {tenants.map((t) => (
            <div key={t.id} className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{t.name}</span>
                  <span className="text-xs text-gray-400">@{t.slug}</span>
                  {t.isPlatform && (
                    <span className="rounded bg-purple-100 px-1.5 py-0.5 text-xs text-purple-700">
                      主站
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs ${
                      t.status === "active"
                        ? "bg-green-100 text-green-700"
                        : "bg-gray-200 text-gray-600"
                    }`}
                  >
                    {t.status === "active" ? "启用" : "停用"}
                  </span>
                  <span className="text-xs text-gray-500">{t.userCount} 用户</span>
                </div>
                {!t.isPlatform && (
                  <button
                    onClick={() => void toggleStatus(t)}
                    className="rounded-md border px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                  >
                    {t.status === "active" ? "停用" : "启用"}
                  </button>
                )}
              </div>

              <div className="mt-3">
                <div className="mb-1 text-xs font-medium text-gray-500">域名</div>
                <div className="flex flex-wrap gap-2">
                  {t.domains.map((d) => (
                    <span
                      key={d.id}
                      className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs"
                    >
                      {d.host}
                      {d.isPrimary && <span className="text-blue-600">主</span>}
                      <button
                        onClick={() => void handleRemoveDomain(t.id, d.id)}
                        className="text-gray-400 hover:text-red-500"
                        title="删除域名"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {t.domains.length === 0 && (
                    <span className="text-xs text-gray-400">暂无域名</span>
                  )}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    className="rounded-md border px-2 py-1 text-xs"
                    placeholder="添加域名，如 acme.localhost"
                    value={domainInput[t.id] || ""}
                    onChange={(e) =>
                      setDomainInput((s) => ({ ...s, [t.id]: e.target.value }))
                    }
                  />
                  <button
                    onClick={() => void handleAddDomain(t.id)}
                    className="rounded-md border px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                  >
                    添加
                  </button>
                </div>
              </div>

              {/* 首页模板 & 隐藏 Logo */}
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-gray-500">首页</span>
                  <select
                    className="rounded-md border px-2 py-1 text-xs"
                    value={t.homepage ?? "default"}
                    onChange={(e) =>
                      void handleHomepageChange(t, e.target.value as "default" | "newway" | "xingdou")
                    }
                  >
                    <option value="default">平台默认首页</option>
                    <option value="newway">NewWay 官网（宣发页）</option>
                    <option value="xingdou">星斗传媒官网（着陆页+工作台）</option>
                  </select>
                  {t.homepage !== "default" && (
                    <span className="rounded bg-cyan-100 px-1.5 py-0.5 text-xs text-cyan-700">
                      官网已启用
                    </span>
                  )}
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-gray-600 select-none">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded border-gray-300 accent-blue-600"
                    checked={Boolean(t.hideLogo)}
                    onChange={() => void handleToggleHideLogo(t)}
                  />
                  <span>隐藏 Logo（电脑端与 m 站不展示）</span>
                  {t.hideLogo && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-700">
                      已隐藏
                    </span>
                  )}
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-gray-600 select-none">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded border-gray-300 accent-blue-600"
                    checked={Boolean(t.hideMobileRecharge)}
                    onChange={() => void handleToggleHideMobileRecharge(t)}
                  />
                  <span>隐藏 m 站充值入口（会员与充值、去充值按钮）</span>
                  {t.hideMobileRecharge && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-700">
                      已隐藏
                    </span>
                  )}
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-gray-600 select-none">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded border-gray-300 accent-blue-600"
                    checked={Boolean(t.hideMobileRegister)}
                    onChange={() => void handleToggleHideMobileRegister(t)}
                  />
                  <span>隐藏 m 站注册入口（登录页底部注册链接，分站默认开启）</span>
                  {t.hideMobileRegister && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-700">
                      已隐藏
                    </span>
                  )}
                </label>
              </div>

              {/* 分站代理商积分池（主站超管一键给分站管理员充值） */}
              {!t.isPlatform && (
                <div className="mt-3 rounded-lg border border-blue-100 bg-blue-50/40 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-gray-700">代理商积分池</span>
                    <span className="text-[11px] text-gray-400">
                      充值到分站管理员账号后，由其在分站后台分配给名下客户
                    </span>
                  </div>
                  {t.admins && t.admins.length > 0 ? (
                    <div className="mt-2 space-y-1.5">
                      {t.admins.map((admin) => (
                        <div
                          key={admin.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-xs border border-gray-100"
                        >
                          <div className="flex items-center gap-2 text-gray-700">
                            <span className="font-medium">{admin.name || "分站管理员"}</span>
                            <span className="font-mono text-gray-500">{admin.phone}</span>
                            <span className="rounded bg-blue-100 px-1.5 py-0.5 font-mono text-blue-700">
                              余额 {admin.balance} 积分
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setErr(null);
                              setRechargeAmount("");
                              setRechargeReason("主站充值代理商积分池");
                              setRechargeModal({
                                tenantName: t.name,
                                adminId: admin.id,
                                adminLabel: `${admin.name || "分站管理员"} (${admin.phone})`,
                                balance: admin.balance,
                              });
                            }}
                            className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                          >
                            充值积分
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-1.5 text-xs text-gray-400">
                      暂未设置分站管理员（请先在「用户管理」切换至该分站将对应账号设为管理员）
                    </div>
                  )}
                </div>
              )}

              {/* new-api 三组 key 配置 */}
              {!t.isPlatform && (
                <div className="mt-3 border-t pt-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
                      <span>new-api Key</span>
                      {(["normal", "vip", "svip"] as const).map((k) => (
                        <span
                          key={k}
                          className={`rounded px-1.5 py-0.5 ${
                            t.apiKeys?.[k]
                              ? "bg-green-100 text-green-700"
                              : "bg-gray-100 text-gray-400"
                          }`}
                          title={t.apiKeys?.[k] ? "已配置" : "未配置(回落平台key)"}
                        >
                          {k}
                          {t.apiKeys?.[k] ? "✓" : "·"}
                        </span>
                      ))}
                    </div>
                    <button
                      onClick={() => openKeyPanel(t.id)}
                      className="rounded-md border px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                    >
                      {keyPanel === t.id ? "收起" : "配置 key"}
                    </button>
                  </div>

                  {keyPanel === t.id && (
                    <div className="mt-2 space-y-2 rounded-md bg-gray-50 p-3">
                      <p className="text-xs text-gray-400">
                        留空=保持不变；要清除某档请输入一个空格。未配置则回落平台共享 key。
                      </p>
                      {(
                        [
                          ["newApiKey", "普通 (normal)"],
                          ["newApiKeyVip", "VIP"],
                          ["newApiKeySvip", "SVIP"],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field} className="flex items-center gap-2">
                          <span className="w-24 shrink-0 text-xs text-gray-500">{label}</span>
                          <input
                            className="flex-1 rounded-md border px-2 py-1 font-mono text-xs"
                            placeholder="sk-..."
                            value={keyForm[field]}
                            onChange={(e) =>
                              setKeyForm((s) => ({ ...s, [field]: e.target.value }))
                            }
                          />
                        </div>
                      ))}
                      <button
                        onClick={() => void handleSaveKeys(t.id)}
                        disabled={keySaving}
                        className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {keySaving ? "保存中…" : "保存 key"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 支付商户配置（独立商户号/证书，未配则回落主站） */}
              {!t.isPlatform && (
                <div className="mt-3 border-t pt-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
                      <span>支付商户</span>
                      {(["wechat", "alipay"] as const).map((c) => (
                        <span
                          key={c}
                          className={`rounded px-1.5 py-0.5 ${
                            t.payment?.[c]
                              ? "bg-green-100 text-green-700"
                              : "bg-gray-100 text-gray-400"
                          }`}
                          title={t.payment?.[c] ? "已配置独立商户" : "未配置(回落主站)"}
                        >
                          {c === "wechat" ? "微信" : "支付宝"}
                          {t.payment?.[c] ? "✓" : "·"}
                        </span>
                      ))}
                    </div>
                    <button
                      onClick={() => void openPayPanel(t.id)}
                      className="rounded-md border px-3 py-1 text-xs text-gray-600 hover:bg-gray-100"
                    >
                      {payPanel === t.id ? "收起" : "配置支付"}
                    </button>
                  </div>

                  {payPanel === t.id && (
                    <div className="mt-2 space-y-3 rounded-md bg-gray-50 p-3">
                      <p className="text-xs text-gray-400">
                        明文(appid/商户号/序列号)回显当前值；私钥/证书/APIv3 key 留空=保持不变，
                        要清除请输入一个空格。整渠道未配则回落主站。
                      </p>

                      {(
                        [
                          {
                            title: "微信支付",
                            fields: [
                              ["wechatAppId", "AppID", false, false],
                              ["wechatMchId", "商户号 mchid", false, false],
                              ["wechatSerialNo", "证书序列号", false, false],
                              ["wechatPrivateKey", "商户私钥", true, payCfg?.wechat.privateKey],
                              ["wechatCertificate", "平台证书", true, payCfg?.wechat.certificate],
                              ["wechatApiV3Key", "APIv3 Key", true, payCfg?.wechat.apiV3Key],
                            ] as const,
                          },
                          {
                            title: "支付宝",
                            fields: [
                              ["alipayAppId", "AppID", false, false],
                              ["alipayPrivateKey", "应用私钥", true, payCfg?.alipay.privateKey],
                              ["alipayPublicKey", "支付宝公钥", true, payCfg?.alipay.publicKey],
                            ] as const,
                          },
                        ] as const
                      ).map((group) => (
                        <div key={group.title} className="space-y-2">
                          <div className="text-xs font-semibold text-gray-600">{group.title}</div>
                          {group.fields.map(([field, label, isSecret, configured]) => (
                            <div key={field} className="flex items-start gap-2">
                              <span className="mt-1 w-24 shrink-0 text-xs text-gray-500">{label}</span>
                              {isSecret ? (
                                <textarea
                                  className="flex-1 rounded-md border px-2 py-1 font-mono text-xs"
                                  rows={2}
                                  placeholder={configured ? "已配置，留空=保持不变" : "未配置"}
                                  value={payForm[field as keyof PayForm]}
                                  onChange={(e) =>
                                    setPayForm((s) => ({ ...s, [field]: e.target.value }))
                                  }
                                />
                              ) : (
                                <input
                                  className="flex-1 rounded-md border px-2 py-1 font-mono text-xs"
                                  placeholder={label}
                                  value={payForm[field as keyof PayForm]}
                                  onChange={(e) =>
                                    setPayForm((s) => ({ ...s, [field]: e.target.value }))
                                  }
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      ))}

                      <button
                        onClick={() => void handleSavePayment(t.id)}
                        disabled={paySaving}
                        className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {paySaving ? "保存中…" : "保存支付配置"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 给分站管理员充值积分池弹窗 */}
      {rechargeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-gray-900">
              充值代理商积分池 - {rechargeModal.tenantName}
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              管理员：{rechargeModal.adminLabel}（当前余额 {rechargeModal.balance} 积分）
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-gray-600">充值积分数量</label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  className="w-full rounded-md border px-3 py-1.5 text-sm"
                  placeholder="例如：10000"
                  value={rechargeAmount}
                  onChange={(e) => setRechargeAmount(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-gray-600">备注原因</label>
                <input
                  type="text"
                  className="w-full rounded-md border px-3 py-1.5 text-sm"
                  value={rechargeReason}
                  onChange={(e) => setRechargeReason(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRechargeModal(null)}
                disabled={recharging}
                className="rounded-md border px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleRechargeAdminPool()}
                disabled={recharging}
                className="rounded-md bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {recharging ? "充值中…" : "确认充值"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
