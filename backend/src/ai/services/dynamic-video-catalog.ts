import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { VideoProviderRequestDto } from '../dto/video-provider.dto';

export const DYNAMIC_VIDEO_CREDITS_PER_YUAN = 100;
export const DEFAULT_DYNAMIC_VIDEO_CATALOG_TTL_MS = 30_000;

export interface DynamicVideoModelParamOption {
  value: string | number;
  label?: string;
  [key: string]: any;
}

export interface DynamicVideoModelParamSpec {
  key: string;
  type?: string;
  label?: string;
  default?: any;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<string | number | DynamicVideoModelParamOption>;
  metadata?: Record<string, any>;
  [key: string]: any;
}

export interface DynamicVideoModelUnitPrice {
  resolution: string;
  cnyPerSecond: number;
  creditsPerSecond: number;
}

export interface DynamicVideoModelPricing {
  currency: string;
  creditsPerYuan: number;
  billingMode: string;
  basePriceCny: number;
  unitPrices: DynamicVideoModelUnitPrice[];
  specCredits: Record<string, number>;
}

export interface DynamicVideoModelItem {
  key: string;
  value: string;
  label: string;
  description: string;
  tags: string[];
  kind: 'video';
  capabilities: string[];
  params: DynamicVideoModelParamSpec[];
  pricing: DynamicVideoModelPricing;
}

export interface DynamicVideoModelCatalog {
  container: string;
  source: 'new-api';
  fetchedAt: string;
  models: DynamicVideoModelItem[];
}

export interface DynamicVideoCreditQuote {
  model: DynamicVideoModelItem;
  credits: number;
  priceCny: number;
  resolution?: string;
  duration?: number;
  specKey?: string;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface CatalogCacheEntry {
  expiresAt: number;
  catalog: DynamicVideoModelCatalog;
}

const catalogCache = new Map<string, CatalogCacheEntry>();
const catalogInFlight = new Map<string, Promise<DynamicVideoModelCatalog>>();

export function clearDynamicVideoCatalogCache(): void {
  catalogCache.clear();
  catalogInFlight.clear();
}

export function cnyToCredits(
  priceCny: number,
  creditsPerYuan = DYNAMIC_VIDEO_CREDITS_PER_YUAN,
): number {
  if (!Number.isFinite(priceCny) || priceCny <= 0) return 0;
  const rate =
    Number.isFinite(creditsPerYuan) && creditsPerYuan > 0
      ? creditsPerYuan
      : DYNAMIC_VIDEO_CREDITS_PER_YUAN;
  return Math.max(1, Math.ceil(priceCny * rate - 1e-9));
}

export function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean),
      ),
    );
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    );
  }
  return [];
}

export function parseJsonArray<T = any>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

const DEDICATED_NODE_PREFIXES = [
  'kling',
  'vidu',
  'wan',
  'hailuo',
  'minimax-hailuo',
  'minimax-h3',
  'veo',
  'sora',
  'gemini-omni-flash',
  'omni-flash',
  'happyhorse',
  'volc-enhance',
  'tencent-vod',
  'grok-video',
];

const NATIVE_SEEDANCE_PREFIXES = [
  'doubao-seedance',
  'doubao-seed-2',
  'seedance',
  'seed-2.0',
  'seed-2-0',
];

const CHANNEL_ROUTING_SUFFIXES = ['-apimart'];

function normalizePrefixComparable(modelName: string): string {
  return String(modelName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-');
}

export function canonicalizeDynamicModelKey(modelName: string): string {
  return String(modelName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function isNativeSeedanceAlias(modelName: string): boolean {
  const comparable = normalizePrefixComparable(modelName);
  if (!comparable) return false;
  return NATIVE_SEEDANCE_PREFIXES.some(
    (prefix) =>
      comparable === prefix ||
      comparable.startsWith(`${prefix}-`) ||
      comparable.startsWith(`${prefix}.`),
  );
}

export function isDedicatedVideoNodeModel(modelName: string): boolean {
  const comparable = normalizePrefixComparable(modelName);
  if (!comparable) return false;
  return DEDICATED_NODE_PREFIXES.some(
    (prefix) =>
      comparable === prefix ||
      comparable.startsWith(`${prefix}-`) ||
      comparable.startsWith(`${prefix}.`) ||
      comparable.startsWith(prefix),
  );
}

export function isChannelRoutingAlias(modelName: string): boolean {
  const comparable = normalizePrefixComparable(modelName);
  if (!comparable) return false;
  return CHANNEL_ROUTING_SUFFIXES.some((suffix) => comparable.endsWith(suffix));
}

export function shouldIncludeInVideoContainer(
  modelName: string,
  tags: readonly string[],
  container = 'seedance',
): boolean {
  const normalizedContainer = String(container || 'seedance').trim().toLowerCase();
  if (normalizedContainer === 'all' || normalizedContainer === '*') {
    return true;
  }

  const lowerName = canonicalizeDynamicModelKey(modelName);
  if (!lowerName) return false;

  const tagSet = new Set(tags.map((tag) => String(tag || '').trim().toLowerCase()));

  if (normalizedContainer === 'seedance') {
    // Native Seedance aliases (including space-separated "Seedance 2.0" / "Seedance 2.0 Fast")
    // and channel-routing aliases (e.g. "*-apimart") must never leak into the dynamic list.
    if (isNativeSeedanceAlias(lowerName) || isChannelRoutingAlias(lowerName)) {
      return false;
    }
    if (tagSet.has('seedance-container')) {
      return true;
    }
    if (isDedicatedVideoNodeModel(lowerName)) {
      return false;
    }
    if (tagSet.has('dynamic-video')) {
      return true;
    }
    return true;
  }

  return tagSet.has(`${normalizedContainer}-container`) || tagSet.has(normalizedContainer);
}

export function formatDynamicModelLabel(
  modelName: string,
  rawItem?: Record<string, any>,
): string {
  const explicitLabel =
    (typeof rawItem?.label === 'string' && rawItem.label.trim()) ||
    (typeof rawItem?.display_name === 'string' && rawItem.display_name.trim()) ||
    (typeof rawItem?.displayName === 'string' && rawItem.displayName.trim()) ||
    '';
  if (explicitLabel) return explicitLabel;

  return String(modelName || '')
    .trim()
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => (/^[a-z]/.test(part) ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function extractDurationValues(params: readonly DynamicVideoModelParamSpec[]): number[] {
  const durationParam = params.find(
    (param) => String(param?.key || '').trim().toLowerCase() === 'duration',
  );
  if (!durationParam) return [];

  const values = new Set<number>();
  if (Array.isArray(durationParam.options) && durationParam.options.length > 0) {
    for (const option of durationParam.options) {
      const rawValue =
        option !== null && typeof option === 'object' ? (option as any).value : option;
      const parsed = Number(rawValue);
      if (Number.isFinite(parsed) && parsed > 0) {
        values.add(Math.round(parsed));
      }
    }
  }

  const minVal = Number(durationParam.min);
  const maxVal = Number(durationParam.max);
  const rawStep = Number(durationParam.step);
  const step = Number.isFinite(rawStep) && rawStep > 0 ? Math.round(rawStep) : 1;
  if (Number.isFinite(minVal) && Number.isFinite(maxVal) && maxVal >= minVal && minVal > 0) {
    const start = Math.max(1, Math.round(minVal));
    const end = Math.min(60, Math.round(maxVal));
    for (let sec = start; sec <= end; sec += step) {
      values.add(sec);
    }
  }

  return Array.from(values).sort((a, b) => a - b);
}

function extractResolutionValues(params: readonly DynamicVideoModelParamSpec[]): string[] {
  const resolutionParam = params.find(
    (param) => String(param?.key || '').trim().toLowerCase() === 'resolution',
  );
  if (!resolutionParam || !Array.isArray(resolutionParam.options)) return [];

  const values: string[] = [];
  for (const option of resolutionParam.options) {
    const rawValue =
      option !== null && typeof option === 'object' ? (option as any).value : option;
    const normalized = String(rawValue ?? '').trim().toLowerCase();
    if (normalized && !values.includes(normalized)) {
      values.push(normalized);
    }
  }
  return values;
}

export function buildDynamicVideoModelPricing(
  pricingRow: Record<string, any> | undefined,
  params: readonly DynamicVideoModelParamSpec[],
): DynamicVideoModelPricing {
  const billingParam = params.find(
    (param) => String(param?.key || '').trim().toLowerCase() === 'billing',
  );
  const billingMeta =
    billingParam?.metadata && typeof billingParam.metadata === 'object'
      ? billingParam.metadata
      : undefined;

  const paramPricing =
    pricingRow?.param_pricing && typeof pricingRow.param_pricing === 'object'
      ? pricingRow.param_pricing
      : undefined;

  const creditsPerYuanRaw = Number(billingMeta?.creditsPerYuan);
  const creditsPerYuan =
    Number.isFinite(creditsPerYuanRaw) && creditsPerYuanRaw > 0
      ? creditsPerYuanRaw
      : DYNAMIC_VIDEO_CREDITS_PER_YUAN;

  const currency = String(
    paramPricing?.currency || billingMeta?.currency || 'CNY',
  )
    .trim()
    .toUpperCase();

  const unitPriceMap = new Map<string, number>();

  // 1. Authoritative unit_prices published by new-api /api/pricing.
  if (Array.isArray(paramPricing?.unit_prices)) {
    for (const entry of paramPricing.unit_prices) {
      const resolution = String(entry?.resolution || '').trim().toLowerCase();
      const rate = Number(entry?.cny_per_second ?? entry?.cnyPerSecond);
      if (resolution && Number.isFinite(rate) && rate > 0) {
        unitPriceMap.set(resolution, Number(rate.toFixed(6)));
      }
    }
  }

  // 2. Spec-level results published by new-api /api/pricing.
  const specCredits: Record<string, number> = {};
  if (Array.isArray(paramPricing?.results)) {
    for (const entry of paramPricing.results) {
      const specKey = String(entry?.spec_key || entry?.specKey || '').trim().toLowerCase();
      const priceCny = Number(entry?.price_cny ?? entry?.priceCny);
      const resolution = String(entry?.resolution || '').trim().toLowerCase();
      const durationSec = Number(entry?.duration_seconds ?? entry?.durationSeconds);

      if (Number.isFinite(priceCny) && priceCny > 0) {
        const key =
          specKey ||
          (resolution && Number.isFinite(durationSec) && durationSec > 0
            ? `video:${resolution}:${Math.round(durationSec)}s`
            : '');
        if (key) {
          specCredits[key] = cnyToCredits(priceCny, creditsPerYuan);
        }
        if (
          resolution &&
          Number.isFinite(durationSec) &&
          durationSec > 0 &&
          !unitPriceMap.has(resolution) &&
          String(paramPricing?.billing_mode || '').toLowerCase().includes('linear')
        ) {
          unitPriceMap.set(resolution, Number((priceCny / durationSec).toFixed(6)));
        }
      }
    }
  }

  const rawModelPrice = Number(pricingRow?.model_price);
  const hasModelPrice = Number.isFinite(rawModelPrice) && rawModelPrice > 0;

  // 3. Fallback to billing metadata / model_price only when /api/pricing didn't publish unit prices.
  if (unitPriceMap.size === 0) {
    const metaRates = billingMeta?.cnyPerSecondByResolution;
    if (metaRates && typeof metaRates === 'object' && !Array.isArray(metaRates)) {
      for (const [rawRes, rawRate] of Object.entries(metaRates)) {
        const resolution = String(rawRes || '').trim().toLowerCase();
        const rate = Number(rawRate);
        if (resolution && Number.isFinite(rate) && rate > 0) {
          unitPriceMap.set(resolution, Number(rate.toFixed(6)));
        }
      }
    }
    if (unitPriceMap.size === 0 && hasModelPrice) {
      const resolutions = extractResolutionValues(params);
      const targetResolutions = resolutions.length > 0 ? resolutions : ['1080p'];
      for (const resolution of targetResolutions) {
        unitPriceMap.set(resolution, Number(rawModelPrice.toFixed(6)));
      }
    }
  }

  const unitPrices: DynamicVideoModelUnitPrice[] = Array.from(unitPriceMap.entries()).map(
    ([resolution, cnyPerSecond]) => ({
      resolution,
      cnyPerSecond,
      creditsPerSecond: cnyToCredits(cnyPerSecond, creditsPerYuan),
    }),
  );

  // Synthesize specCredits if /api/pricing omitted results but we have unit prices + durations.
  if (Object.keys(specCredits).length === 0 && unitPrices.length > 0) {
    const durations = extractDurationValues(params);
    for (const unit of unitPrices) {
      for (const duration of durations) {
        const specKey = `video:${unit.resolution}:${duration}s`;
        specCredits[specKey] = cnyToCredits(
          Number((unit.cnyPerSecond * duration).toFixed(6)),
          creditsPerYuan,
        );
      }
    }
  }

  const billingMode = String(
    paramPricing?.billing_mode ||
      billingMeta?.billingMode ||
      (unitPrices.length > 0 ? 'linear_by_duration_and_resolution' : 'fixed'),
  ).trim();

  const basePriceCny = hasModelPrice
    ? Number(rawModelPrice.toFixed(6))
    : unitPrices[0]?.cnyPerSecond ?? 0;

  return {
    currency,
    creditsPerYuan,
    billingMode,
    basePriceCny,
    unitPrices,
    specCredits,
  };
}

export function buildDynamicVideoCatalog(
  modelsListPayload: unknown,
  pricingPayload: unknown,
  container = 'seedance',
  now = new Date(),
): DynamicVideoModelCatalog {
  const modelsData = Array.isArray((modelsListPayload as any)?.data)
    ? ((modelsListPayload as any).data as Record<string, any>[])
    : Array.isArray(modelsListPayload)
      ? (modelsListPayload as Record<string, any>[])
      : null;

  if (!modelsData) {
    throw new ServiceUnavailableException('new-api /api/models/list 返回格式无效');
  }

  const pricingData = Array.isArray((pricingPayload as any)?.data)
    ? ((pricingPayload as any).data as Record<string, any>[])
    : Array.isArray(pricingPayload)
      ? (pricingPayload as Record<string, any>[])
      : [];

  const pricingByModel = new Map<string, Record<string, any>>();
  const pricingScore = (row: Record<string, any> | undefined): number => {
    if (!row) return 0;
    let score = 0;
    if (row.param_pricing && typeof row.param_pricing === 'object') {
      score += 10;
      if (Array.isArray(row.param_pricing.unit_prices) && row.param_pricing.unit_prices.length > 0) score += 4;
      if (Array.isArray(row.param_pricing.results) && row.param_pricing.results.length > 0) score += 4;
    }
    if (Number(row.model_price) > 0) score += 2;
    return score;
  };
  for (const row of pricingData) {
    const name = typeof row?.model_name === 'string' ? canonicalizeDynamicModelKey(row.model_name) : '';
    if (!name) continue;
    const existing = pricingByModel.get(name);
    if (!existing || pricingScore(row) > pricingScore(existing)) {
      pricingByModel.set(name, row);
    }
  }

  const normalizedContainer = String(container || 'seedance').trim().toLowerCase() || 'seedance';
  const models: DynamicVideoModelItem[] = [];
  const modelsByCanonicalKey = new Map<string, DynamicVideoModelItem>();

  for (const row of modelsData) {
    if (!row || typeof row !== 'object') continue;
    const rawModelName = typeof row.model_name === 'string' ? row.model_name.trim() : '';
    if (!rawModelName) continue;
    const canonicalKey = canonicalizeDynamicModelKey(rawModelName);
    if (!canonicalKey) continue;

    const kind = String(row.kind || '').trim().toLowerCase();
    if (kind !== 'video') continue;

    if (row.status !== undefined && Number(row.status) !== 1) continue;

    const tags = parseTags(row.tags);
    if (!shouldIncludeInVideoContainer(rawModelName, tags, normalizedContainer)) {
      continue;
    }

    const capabilities = parseJsonArray<string>(row.capabilities)
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);

    const params = parseJsonArray<DynamicVideoModelParamSpec>(row.params_def ?? row.params).filter(
      (item): item is DynamicVideoModelParamSpec =>
        Boolean(item && typeof item === 'object' && typeof item.key === 'string' && item.key.trim()),
    );

    const pricingRow = pricingByModel.get(canonicalKey);
    const pricing = buildDynamicVideoModelPricing(pricingRow, params);
    const description = typeof row.description === 'string' ? row.description.trim() : '';

    const existing = modelsByCanonicalKey.get(canonicalKey);
    if (existing) {
      // Merge duplicate channel / case-variant rows into one canonical model entry.
      existing.tags = Array.from(new Set([...existing.tags, ...tags]));
      existing.capabilities = Array.from(new Set([...existing.capabilities, ...capabilities]));
      if (!existing.description && description) {
        existing.description = description;
      }
      if (existing.params.length === 0 && params.length > 0) {
        existing.params = params;
      }
      const existingPricingScore =
        Object.keys(existing.pricing.specCredits).length +
        existing.pricing.unitPrices.length * 10 +
        (existing.pricing.basePriceCny > 0 ? 1 : 0);
      const nextPricingScore =
        Object.keys(pricing.specCredits).length +
        pricing.unitPrices.length * 10 +
        (pricing.basePriceCny > 0 ? 1 : 0);
      if (nextPricingScore > existingPricingScore) {
        existing.pricing = pricing;
      }
      if (existing.key !== canonicalKey && rawModelName === canonicalKey) {
        existing.key = canonicalKey;
        existing.value = canonicalKey;
      }
      continue;
    }

    const item: DynamicVideoModelItem = {
      key: canonicalKey,
      value: canonicalKey,
      label: formatDynamicModelLabel(rawModelName, row),
      description,
      tags,
      kind: 'video',
      capabilities,
      params,
      pricing,
    };
    modelsByCanonicalKey.set(canonicalKey, item);
    models.push(item);
  }

  // Drop "-official" channel-routing duplicates when the canonical base model is also present.
  const deduplicatedModels = models.filter((item) => {
    if (item.key.endsWith('-official')) {
      const baseKey = item.key.slice(0, -'-official'.length);
      if (baseKey && modelsByCanonicalKey.has(baseKey)) {
        return false;
      }
    }
    return true;
  });

  return {
    container: normalizedContainer,
    source: 'new-api',
    fetchedAt: now.toISOString(),
    models: deduplicatedModels,
  };
}

export function quoteCreditsFromDynamicModel(
  model: DynamicVideoModelItem,
  options?: { duration?: number; resolution?: string },
): DynamicVideoCreditQuote {
  const durationParam = model.params.find(
    (param) => String(param?.key || '').trim().toLowerCase() === 'duration',
  );
  const resolutionParam = model.params.find(
    (param) => String(param?.key || '').trim().toLowerCase() === 'resolution',
  );

  const requestedDuration = Number(options?.duration);
  const defaultDuration = Number(durationParam?.default);
  const duration =
    Number.isFinite(requestedDuration) && requestedDuration > 0
      ? Math.round(requestedDuration)
      : Number.isFinite(defaultDuration) && defaultDuration > 0
        ? Math.round(defaultDuration)
        : 5;

  const requestedResolution =
    typeof options?.resolution === 'string' ? options.resolution.trim().toLowerCase() : '';
  const defaultResolution =
    typeof resolutionParam?.default === 'string'
      ? resolutionParam.default.trim().toLowerCase()
      : '';
  const fallbackResolution = model.pricing.unitPrices[0]?.resolution || '1080p';
  const resolution = requestedResolution || defaultResolution || fallbackResolution;

  const creditsPerYuan = model.pricing.creditsPerYuan || DYNAMIC_VIDEO_CREDITS_PER_YUAN;
  const specKey = `video:${resolution}:${duration}s`;

  const matchedUnit =
    model.pricing.unitPrices.find(
      (entry) => entry.resolution.trim().toLowerCase() === resolution,
    ) || (model.pricing.unitPrices.length === 1 ? model.pricing.unitPrices[0] : undefined);

  const exactSpecCredits = model.pricing.specCredits[specKey];
  if (typeof exactSpecCredits === 'number' && Number.isFinite(exactSpecCredits) && exactSpecCredits > 0) {
    const priceCny = matchedUnit
      ? Number((matchedUnit.cnyPerSecond * duration).toFixed(6))
      : Number((exactSpecCredits / creditsPerYuan).toFixed(6));
    return {
      model,
      credits: Math.round(exactSpecCredits),
      priceCny,
      resolution,
      duration,
      specKey,
    };
  }

  if (matchedUnit) {
    const priceCny = Number((matchedUnit.cnyPerSecond * duration).toFixed(6));
    return {
      model,
      credits: cnyToCredits(priceCny, creditsPerYuan),
      priceCny,
      resolution: matchedUnit.resolution,
      duration,
      specKey: `video:${matchedUnit.resolution}:${duration}s`,
    };
  }

  if (model.pricing.basePriceCny > 0) {
    const isLinear = model.pricing.billingMode.toLowerCase().includes('linear');
    const priceCny = Number(
      (isLinear ? model.pricing.basePriceCny * duration : model.pricing.basePriceCny).toFixed(6),
    );
    return {
      model,
      credits: cnyToCredits(priceCny, creditsPerYuan),
      priceCny,
      resolution,
      duration,
      specKey,
    };
  }

  return {
    model,
    credits: 0,
    priceCny: 0,
    resolution,
    duration,
    specKey,
  };
}

export async function fetchDynamicVideoCatalog(params: {
  baseUrl?: string;
  apiKey?: string;
  container?: string;
  refresh?: boolean;
  ttlMs?: number;
  fetchImpl?: FetchLike;
}): Promise<DynamicVideoModelCatalog> {
  const baseUrl = (
    params.baseUrl ||
    process.env.NEW_API_BASE_URL ||
    'http://localhost:4458'
  ).replace(/\/+$/, '');
  const apiKey = (
    params.apiKey ??
    process.env.NEW_API_KEY ??
    process.env.NEW_API_TOKEN ??
    ''
  ).trim();
  const container = String(params.container || 'seedance').trim().toLowerCase() || 'seedance';
  const ttlMs = params.ttlMs ?? DEFAULT_DYNAMIC_VIDEO_CATALOG_TTL_MS;
  const cacheKey = `${baseUrl}|${container}`;
  const now = Date.now();

  if (!params.refresh) {
    const cached = catalogCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.catalog;
    }
    const pending = catalogInFlight.get(cacheKey);
    if (pending) {
      return pending;
    }
  }

  const fetchImpl: FetchLike = params.fetchImpl || fetch;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };

  const loadPromise = (async () => {
    const [modelsResp, pricingResp] = await Promise.all([
      fetchImpl(`${baseUrl}/api/models/list?enabled=true`, { method: 'GET', headers }),
      fetchImpl(`${baseUrl}/api/pricing`, { method: 'GET', headers }),
    ]).catch((error) => {
      throw new ServiceUnavailableException(
        `new-api 动态视频目录请求失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    });

    if (!modelsResp.ok) {
      throw new ServiceUnavailableException(
        `new-api /api/models/list 返回 HTTP ${modelsResp.status}`,
      );
    }
    if (!pricingResp.ok) {
      throw new ServiceUnavailableException(
        `new-api /api/pricing 返回 HTTP ${pricingResp.status}`,
      );
    }

    const [modelsPayload, pricingPayload] = await Promise.all([
      modelsResp.json().catch(() => null),
      pricingResp.json().catch(() => null),
    ]);

    const catalog = buildDynamicVideoCatalog(modelsPayload, pricingPayload, container, new Date());
    catalogCache.set(cacheKey, {
      expiresAt: Date.now() + ttlMs,
      catalog,
    });
    return catalog;
  })();

  catalogInFlight.set(cacheKey, loadPromise);
  try {
    return await loadPromise;
  } finally {
    if (catalogInFlight.get(cacheKey) === loadPromise) {
      catalogInFlight.delete(cacheKey);
    }
  }
}

export async function quoteDynamicVideoModelCreditsFromNewApi(params: {
  modelKey: string;
  duration?: number;
  resolution?: string;
  container?: string;
  refresh?: boolean;
  baseUrl?: string;
  apiKey?: string;
  fetchImpl?: FetchLike;
}): Promise<DynamicVideoCreditQuote | null> {
  const normalizedKey = String(params.modelKey || '').trim().toLowerCase();
  if (!normalizedKey) return null;

  const catalog = await fetchDynamicVideoCatalog({
    baseUrl: params.baseUrl,
    apiKey: params.apiKey,
    container: params.container || 'all',
    refresh: params.refresh,
    fetchImpl: params.fetchImpl,
  });

  const matched = catalog.models.find((item) => item.key.toLowerCase() === normalizedKey);
  if (!matched) return null;

  return quoteCreditsFromDynamicModel(matched, {
    duration: params.duration,
    resolution: params.resolution,
  });
}

const TEXT_ONLY_MODES = new Set(['text_to_video', 'text', 'text2video']);
const FRAME_PAIR_MODES = new Set([
  'first_frame_image_to_video',
  'first_frame',
  'start_end',
  'start-end',
  'frame',
  'start-end2video',
]);
const REFERENCE_MODES = new Set([
  'reference_to_video',
  'reference',
  'reference_images',
  'smart_frames',
]);

export function buildDynamicNewApiVideoPayload(params: {
  model: string;
  options: VideoProviderRequestDto;
  referenceImages: string[];
  referenceVideos: string[];
  audioUrls: string[];
}): Record<string, any> {
  const { model, options, referenceImages, referenceVideos, audioUrls } = params;
  const trimmedModel = String(model || '').trim();
  if (!trimmedModel) {
    throw new BadRequestException('动态视频请求缺少模型标识');
  }

  const normalizedMode = String(options.videoMode || '').trim();
  const modeLower = normalizedMode.toLowerCase();

  const rawDuration = Number(options.duration);
  const duration =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.max(1, Math.min(60, Math.round(rawDuration)))
      : undefined;

  const resolution =
    typeof options.resolution === 'string' && options.resolution.trim()
      ? options.resolution.trim().toLowerCase()
      : undefined;

  const aspectRatio =
    typeof options.aspectRatio === 'string' && options.aspectRatio.trim()
      ? options.aspectRatio.trim()
      : undefined;

  const seed =
    typeof options.seed === 'number' && Number.isFinite(options.seed)
      ? Math.trunc(options.seed)
      : undefined;

  let mediaFields: Record<string, any> = {};
  if (TEXT_ONLY_MODES.has(modeLower)) {
    mediaFields = {};
  } else if (FRAME_PAIR_MODES.has(modeLower)) {
    const firstFrame = referenceImages[0];
    const lastFrame = referenceImages.length >= 2 ? referenceImages[1] : undefined;
    mediaFields = {
      image: firstFrame,
      image_urls: firstFrame ? [firstFrame] : undefined,
      lastFrame,
      last_frame_url: lastFrame,
    };
  } else if (REFERENCE_MODES.has(modeLower)) {
    mediaFields = {
      images: referenceImages.length > 0 ? referenceImages : undefined,
      image_urls: referenceImages.length > 0 ? referenceImages : undefined,
      referenceImages: referenceImages.length > 0 ? referenceImages : undefined,
      video_urls: referenceVideos.length > 0 ? referenceVideos : undefined,
      reference_videos: referenceVideos.length > 0 ? referenceVideos : undefined,
      audio_urls: audioUrls.length > 0 ? audioUrls : undefined,
    };
  } else {
    mediaFields = {
      image: referenceImages[0],
      images: referenceImages.length > 0 ? referenceImages : undefined,
      image_urls: referenceImages.length > 0 ? referenceImages : undefined,
      video_urls: referenceVideos.length > 0 ? referenceVideos : undefined,
      reference_videos: referenceVideos.length > 0 ? referenceVideos : undefined,
      audio_urls: audioUrls.length > 0 ? audioUrls : undefined,
    };
  }

  const payload: Record<string, any> = {
    model: trimmedModel,
    prompt: typeof options.prompt === 'string' ? options.prompt : '',
    duration,
    resolution,
    aspect_ratio: aspectRatio,
    generate_audio:
      typeof options.generateAudio === 'boolean' ? options.generateAudio : undefined,
    seed,
    mode: normalizedMode || options.mode,
    video_generation_mode: normalizedMode || undefined,
    ...mediaFields,
  };

  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}
