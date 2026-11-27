import type { Prisma } from '@prisma/client';

export const MEMBERSHIP_PRICE_VERSION = '2026-08-v2';

export type MembershipPlanTierCandidate = {
  id: string;
  billingCycle: string;
  sortOrder?: number | null;
  monthlyQuotaCredits?: number | null;
  price?: unknown;
  metadata?: unknown;
};

type VipEntitlementClient = Pick<
  Prisma.TransactionClient,
  'user' | 'membershipPlan' | 'userMembershipSubscription'
>;

/**
 * 会员订阅「生效」的唯一口径：status=active 且 now ∈ [currentPeriodStartAt, currentPeriodEndAt)。
 * 到期扫描是小时级 cron，status 可能滞后；展示、下单、签到、衰减等所有判断必须共用此条件，
 * 不能单看 status，否则会出现“页面仍显示会员、积分侧已按免费用户处理”的双轨状态。
 */
export function effectiveSubscriptionWhere(now: Date) {
  return {
    status: 'active',
    currentPeriodStartAt: { lte: now },
    currentPeriodEndAt: { gt: now },
  } satisfies Prisma.UserMembershipSubscriptionWhereInput;
}

const normalizeBillingCycle = (value: unknown): string =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';

const toFiniteNumber = (value: unknown): number | null => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const getMetadataObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** 套餐层级与会员购买页一致：tierRank → sortOrder → 月额度 → 价格。 */
export function resolveMembershipPlanTierRank(plan: MembershipPlanTierCandidate): number {
  const metadataTierRank = toFiniteNumber(getMetadataObject(plan.metadata)?.tierRank);
  if (metadataTierRank !== null) return metadataTierRank;

  const sortOrder = toFiniteNumber(plan.sortOrder);
  if (sortOrder !== null && sortOrder !== 0) return sortOrder;

  const monthlyQuotaCredits = toFiniteNumber(plan.monthlyQuotaCredits);
  if (monthlyQuotaCredits !== null && monthlyQuotaCredits > 0) return monthlyQuotaCredits;

  return toFiniteNumber(plan.price) ?? 0;
}

export function findHighestTierYearlyPlan<T extends MembershipPlanTierCandidate>(
  plans: T[],
): T | null {
  const yearlyPlans = plans.filter((plan) => {
    const cycle = normalizeBillingCycle(plan.billingCycle);
    return cycle === 'yearly' || cycle === 'annual';
  });
  if (yearlyPlans.length === 0) return null;

  return yearlyPlans.reduce((highest, plan) => {
    const rankDelta = resolveMembershipPlanTierRank(plan) - resolveMembershipPlanTierRank(highest);
    if (rankDelta > 0) return plan;
    if (rankDelta < 0) return highest;
    return Number(plan.price ?? 0) > Number(highest.price ?? 0) ? plan : highest;
  });
}

export function isHighestTierYearlyPlan(
  membershipPlanId: string,
  activePlans: MembershipPlanTierCandidate[],
): boolean {
  const highestPlan = findHighestTierYearlyPlan(activePlans);
  return highestPlan?.id === membershipPlanId;
}

export async function findVipWhitelistHighestYearlyPlan(
  client: VipEntitlementClient,
  userId: string,
) {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { vipEntitlementWhitelist: true },
  });
  if (user?.vipEntitlementWhitelist !== true) return null;

  const activePlans = await client.membershipPlan.findMany({
    where: {
      isActive: true,
      metadata: {
        path: ['priceVersion'],
        equals: MEMBERSHIP_PRICE_VERSION,
      },
    },
  });
  return findHighestTierYearlyPlan(activePlans);
}

/**
 * 功能权益使用的有效套餐。白名单优先提升到最高档年卡；否则返回真实有效订阅套餐。
 * 该函数不创建订阅、积分批次或权益快照，因此白名单不会触发周期积分发放。
 */
export async function resolveEffectiveMembershipPlan(
  client: VipEntitlementClient,
  userId: string,
  now = new Date(),
) {
  const whitelistPlan = await findVipWhitelistHighestYearlyPlan(client, userId);
  if (whitelistPlan) {
    return { plan: whitelistPlan, source: 'vip_whitelist' as const };
  }

  const subscription = await client.userMembershipSubscription.findFirst({
    where: { userId, ...effectiveSubscriptionWhere(now) },
    select: { membershipPlanId: true },
    orderBy: [{ currentPeriodEndAt: 'desc' }, { createdAt: 'desc' }],
  });
  if (!subscription?.membershipPlanId) {
    return { plan: null, source: null };
  }

  const plan = await client.membershipPlan.findUnique({
    where: { id: subscription.membershipPlanId },
  });
  return { plan, source: plan ? ('subscription' as const) : null };
}

type TeamSeatEntitlementClient = {
  teamSeatPackage?: Pick<Prisma.TransactionClient['teamSeatPackage'], 'findFirst'>;
};

/**
 * 判断用户是否属于任意「有效非个人团队」且该团队持有「有效席位套餐（status=active、seats>0、未过期）」。
 * 团队购买/开通有效席位套餐后，团队成员自动享有与去水印白名单（User.noWatermark）同等的权益：
 * 免水印、Seedance 2.x 放行、豁免免费生图限额。
 */
export async function hasActiveTeamSeatPackage(
  client: TeamSeatEntitlementClient | null | undefined,
  userId: string,
  now = new Date(),
): Promise<boolean> {
  const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!normalizedUserId || normalizedUserId === 'anonymous') {
    return false;
  }
  if (!client?.teamSeatPackage?.findFirst) {
    return false;
  }

  const activePackage = await client.teamSeatPackage.findFirst({
    where: {
      status: 'active',
      seats: { gt: 0 },
      expiresAt: { gt: now },
      team: {
        isPersonal: false,
        status: 'active',
        memberships: {
          some: { userId: normalizedUserId },
        },
      },
    },
    select: { id: true },
  });
  return Boolean(activePackage);
}
