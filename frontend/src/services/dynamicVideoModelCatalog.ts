export interface DynamicVideoModelParamOption {
  value: string | number;
  label: string;
  description?: string;
}

export interface DynamicVideoModelParamSpec {
  key: string;
  type: string;
  label?: string;
  required?: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: DynamicVideoModelParamOption[];
  metadata?: Record<string, unknown>;
}

export interface DynamicVideoModelPricingUnitPrice {
  resolution?: string;
  cnyPerSecond?: number;
  creditsPerSecond?: number;
}

export interface DynamicVideoModelPricing {
  currency?: string;
  creditsPerYuan?: number;
  billingMode?: string;
  basePriceCny?: number;
  unitPrices?: DynamicVideoModelPricingUnitPrice[];
  specCredits?: Record<string, number>;
}

export interface DynamicVideoModelSpec {
  key: string;
  value: string;
  label: string;
  description?: string;
  tags?: string[];
  kind: "video";
  capabilities?: string[];
  params: DynamicVideoModelParamSpec[];
  pricing?: DynamicVideoModelPricing;
}

export interface DynamicVideoModelCatalog {
  container: string;
  source: "new-api";
  fetchedAt?: string;
  models: DynamicVideoModelSpec[];
}

export type DynamicVideoHandle = "text" | "image" | "image-2" | "video" | "audio";

export interface DynamicModeHandleSpec {
  visibleHandles: DynamicVideoHandle[];
  imageHandleMax: number;
  image2HandleMax: number;
  totalImagesMax: number;
  minImages: number;
  videoHandleMax: number;
  audioHandleMax: number;
  minMedia: number;
  maxMixedMedia: number;
  promptRequired: boolean;
}

export type NativeSeedanceModel =
  | "seedance-1.5-pro"
  | "seedance-2.0"
  | "seedance-2.5"
  | "seedance-2.0-fast"
  | "seed-2.0-pro"
  | "seed-2.0-lite"
  | "seed-2.0-mini";

const NATIVE_SEEDANCE_20_SET = new Set<string>([
  "seedance-2.0",
  "seedance-2.5",
  "seedance-2.0-fast",
  "seed-2.0-pro",
  "seed-2.0-lite",
  "seed-2.0-mini",
]);

const NATIVE_SEEDANCE_ALL_SET = new Set<string>([
  "seedance-1.5-pro",
  ...NATIVE_SEEDANCE_20_SET,
]);

const VALID_HANDLES = new Set<DynamicVideoHandle>([
  "text",
  "image",
  "image-2",
  "video",
  "audio",
]);

const DEFAULT_CREDITS_PER_YUAN = 100;
const MAX_EXPANDED_DURATION_STEPS = 120;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const toNonNegativeInt = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
};

const toFiniteNumber = (value: unknown): number | undefined => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

/**
 * Normalizes a model identifier stored on a Seedance container node (`doubaoVideo` / `seedance20Video`).
 * - Native Seedance / Seed 2.0 aliases normalize to their canonical native IDs.
 * - Unknown non-empty IDs (e.g. dynamic `new-api` catalog models such as `"magi-2"`) are preserved verbatim.
 * - Empty / missing values default to `"seedance-1.5-pro"` for legacy backward compatibility.
 */
export const normalizeSeedanceContainerModel = (value?: unknown): string => {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "seedance-1.5-pro";
  const normalized = raw.toLowerCase().replace(/[\s_]+/g, "-");
  if (
    normalized === "seedance-2.5" ||
    normalized === "seedance-2-5" ||
    normalized === "doubao-seedance-2-5" ||
    normalized === "doubao-seedance-2-5-260628" ||
    normalized === "doubao-seedance-2.5" ||
    normalized.startsWith("doubao-seedance-2-5-") ||
    normalized === "2.5"
  ) {
    return "seedance-2.5";
  }
  if (
    normalized === "seed-2.0-pro" ||
    normalized === "seedance-2.0-pro" ||
    normalized === "seed-2-0-pro" ||
    normalized === "2.0-pro"
  ) {
    return "seed-2.0-pro";
  }
  if (
    normalized === "seed-2.0-lite" ||
    normalized === "seedance-2.0-lite" ||
    normalized === "seed-2-0-lite" ||
    normalized === "2.0-lite"
  ) {
    return "seed-2.0-lite";
  }
  if (
    normalized === "seed-2.0-mini" ||
    normalized === "seedance-2.0-mini" ||
    normalized === "seed-2-0-mini" ||
    normalized === "2.0-mini"
  ) {
    return "seed-2.0-mini";
  }
  if (
    normalized === "seedance-2.0-fast" ||
    normalized === "seed-2.0-fast" ||
    normalized === "doubao-seedance-2-0-fast" ||
    normalized.startsWith("doubao-seedance-2-0-fast-") ||
    normalized === "2.0-fast"
  ) {
    return "seedance-2.0-fast";
  }
  if (
    normalized === "seedance-2.0" ||
    normalized === "seedance-2-0" ||
    normalized === "doubao-seedance-2-0" ||
    normalized.startsWith("doubao-seedance-2-0-") ||
    normalized === "2.0"
  ) {
    return "seedance-2.0";
  }
  if (
    normalized === "seedance-1.5-pro" ||
    normalized === "seedance-1.5" ||
    normalized === "doubao-seedance-1-5-pro" ||
    normalized.startsWith("doubao-seedance-1-5-") ||
    normalized === "1.5" ||
    normalized === "1.5-pro"
  ) {
    return "seedance-1.5-pro";
  }
  return raw;
};

export const isNativeSeedanceModelValue = (value?: unknown): value is NativeSeedanceModel =>
  NATIVE_SEEDANCE_ALL_SET.has(normalizeSeedanceContainerModel(value));

/**
 * Matches ONLY the native Seedance 2.x / Seed 2.0 family.
 * Dynamic `new-api` catalog models (e.g. `magi-2`) return `false` so they are never
 * mistakenly VIP-locked or forced to fall back to `seedance-1.5-pro`.
 */
export const isSeedance20FamilyModelValue = (value?: unknown): boolean =>
  NATIVE_SEEDANCE_20_SET.has(normalizeSeedanceContainerModel(value));

export const isDynamicCatalogModelKey = (
  value?: unknown,
  catalogModels?: ReadonlyArray<Pick<DynamicVideoModelSpec, "key" | "value">> | null,
): boolean => {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return false;
  if (isNativeSeedanceModelValue(raw)) return false;
  if (Array.isArray(catalogModels) && catalogModels.length > 0) {
    const lowered = raw.toLowerCase();
    return catalogModels.some(
      (item) =>
        item.key.trim().toLowerCase() === lowered ||
        item.value.trim().toLowerCase() === lowered,
    );
  }
  return true;
};

/**
 * Defensively deduplicates dynamic video catalog models by canonical lowercase key/value
 * and filters out any model that aliases a native Seedance entry (or an explicit exclude list),
 * preventing duplicate options when the same model is enabled across multiple channels/groups.
 */
export const dedupeDynamicVideoModels = (
  models: ReadonlyArray<DynamicVideoModelSpec> | null | undefined,
  excludeKeys?: ReadonlyArray<string>,
): DynamicVideoModelSpec[] => {
  if (!Array.isArray(models) || models.length === 0) return [];
  const excluded = new Set<string>(
    (excludeKeys || [])
      .map((item) => normalizeSeedanceContainerModel(item).trim().toLowerCase())
      .filter(Boolean),
  );
  const seen = new Set<string>();
  const result: DynamicVideoModelSpec[] = [];
  for (const model of models) {
    if (!model || typeof model !== "object") continue;
    const rawKey = String(model.key || model.value || "").trim();
    const rawValue = String(model.value || model.key || "").trim();
    if (!rawKey && !rawValue) continue;
    const canonicalFromKey = normalizeSeedanceContainerModel(rawKey || rawValue);
    const canonicalFromValue = normalizeSeedanceContainerModel(rawValue || rawKey);
    if (
      isNativeSeedanceModelValue(canonicalFromKey) ||
      isNativeSeedanceModelValue(canonicalFromValue)
    ) {
      continue;
    }
    const dedupeKey = canonicalFromKey.toLowerCase();
    const dedupeValue = canonicalFromValue.toLowerCase();
    if (
      excluded.has(dedupeKey) ||
      excluded.has(dedupeValue) ||
      seen.has(dedupeKey) ||
      seen.has(dedupeValue)
    ) {
      continue;
    }
    seen.add(dedupeKey);
    seen.add(dedupeValue);
    result.push({
      ...model,
      key: rawKey || rawValue,
      value: rawValue || rawKey,
      label: String(model.label || rawKey || rawValue).trim(),
      params: Array.isArray(model.params) ? model.params : [],
    });
  }
  return result;
};

export const findDynamicCatalogModel = (
  catalogModels: ReadonlyArray<DynamicVideoModelSpec> | null | undefined,
  modelId: unknown,
  fallbackSpec?: DynamicVideoModelSpec | null,
): DynamicVideoModelSpec | undefined => {
  const raw = typeof modelId === "string" ? modelId.trim() : "";
  if (!raw || isNativeSeedanceModelValue(raw)) return undefined;
  const lowered = raw.toLowerCase();
  const fromCatalog = (catalogModels || []).find(
    (item) =>
      item.key.trim().toLowerCase() === lowered ||
      item.value.trim().toLowerCase() === lowered,
  );
  if (fromCatalog) return fromCatalog;
  if (
    fallbackSpec &&
    (fallbackSpec.key.trim().toLowerCase() === lowered ||
      fallbackSpec.value.trim().toLowerCase() === lowered)
  ) {
    return fallbackSpec;
  }
  return undefined;
};

export const findDynamicParam = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
  keys: string | string[],
): DynamicVideoModelParamSpec | undefined => {
  const params = Array.isArray(spec?.params) ? spec.params : [];
  const keyList = (Array.isArray(keys) ? keys : [keys]).map((k) => k.trim().toLowerCase());
  for (const targetKey of keyList) {
    const found = params.find((p) => String(p?.key || "").trim().toLowerCase() === targetKey);
    if (found) return found;
  }
  return undefined;
};

export const resolveDynamicModeOptions = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
): Array<{ value: string; label: string; description?: string }> => {
  const param = findDynamicParam(spec, ["mode", "video_generation_mode"]);
  if (!Array.isArray(param?.options)) return [];
  const seen = new Set<string>();
  const result: Array<{ value: string; label: string; description?: string }> = [];
  for (const opt of param.options) {
    const value = String(opt?.value ?? "").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push({
      value,
      label: String(opt?.label ?? value).trim() || value,
      ...(typeof opt?.description === "string" && opt.description.trim()
        ? { description: opt.description.trim() }
        : {}),
    });
  }
  return result;
};

export const resolveDynamicModeValue = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
  currentMode?: unknown,
): string => {
  const options = resolveDynamicModeOptions(spec);
  const current = typeof currentMode === "string" ? currentMode.trim() : "";
  if (current && options.some((opt) => opt.value === current)) {
    return current;
  }
  const param = findDynamicParam(spec, ["mode", "video_generation_mode"]);
  const def = typeof param?.default === "string" ? param.default.trim() : "";
  if (def && (options.length === 0 || options.some((opt) => opt.value === def))) {
    return def;
  }
  return options[0]?.value || current || "";
};

const lookupModeRule = (
  inputsMeta: Record<string, unknown>,
  mode: string,
): Record<string, unknown> | null => {
  const modeRules = asRecord(inputsMeta.modeRules);
  if (!modeRules) return null;
  if (mode && asRecord(modeRules[mode])) {
    return asRecord(modeRules[mode]);
  }
  const lowered = mode.trim().toLowerCase();
  if (!lowered) return null;
  for (const [ruleKey, ruleVal] of Object.entries(modeRules)) {
    if (ruleKey.trim().toLowerCase() === lowered) {
      return asRecord(ruleVal);
    }
  }
  return null;
};

const sanitizeHandleList = (raw: unknown): DynamicVideoHandle[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<DynamicVideoHandle>();
  const out: DynamicVideoHandle[] = [];
  for (const item of raw) {
    const normalized = String(item || "").trim().toLowerCase() as DynamicVideoHandle;
    if (VALID_HANDLES.has(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
};

export const resolveDynamicModeHandleSpec = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
  mode?: string,
): DynamicModeHandleSpec => {
  const effectiveMode = resolveDynamicModeValue(spec, mode);
  const inputsMeta = asRecord(findDynamicParam(spec, "inputs")?.metadata) || {};
  const topMaxImages = toNonNegativeInt(inputsMeta.maxImages);
  const topMaxVideos = toNonNegativeInt(inputsMeta.maxVideos);
  const topMaxAudios = toNonNegativeInt(inputsMeta.maxAudios);
  const topMaxMixed = toNonNegativeInt(inputsMeta.maxMixedMedia);

  const modeRule = lookupModeRule(inputsMeta, effectiveMode);
  if (modeRule) {
    const explicitHandles = sanitizeHandleList(modeRule.handles);
    const totalImagesMax =
      modeRule.maxImages !== undefined ? toNonNegativeInt(modeRule.maxImages) : topMaxImages;
    const videoHandleMax =
      modeRule.maxVideos !== undefined ? toNonNegativeInt(modeRule.maxVideos) : topMaxVideos;
    const audioHandleMax =
      modeRule.maxAudios !== undefined ? toNonNegativeInt(modeRule.maxAudios) : topMaxAudios;
    const minImages = toNonNegativeInt(modeRule.minImages);
    const minMedia = toNonNegativeInt(modeRule.minMedia);
    const maxMixedMedia =
      modeRule.maxMixedMedia !== undefined
        ? toNonNegativeInt(modeRule.maxMixedMedia)
        : topMaxMixed;
    const promptRequired =
      typeof modeRule.promptRequired === "boolean" ? modeRule.promptRequired : true;

    const visibleHandles: DynamicVideoHandle[] =
      explicitHandles.length > 0
        ? explicitHandles
        : [
            "text",
            ...(totalImagesMax > 0 ? (["image"] as DynamicVideoHandle[]) : []),
            ...(videoHandleMax > 0 ? (["video"] as DynamicVideoHandle[]) : []),
            ...(audioHandleMax > 0 ? (["audio"] as DynamicVideoHandle[]) : []),
          ];

    const hasImage = visibleHandles.includes("image");
    const hasImage2 = visibleHandles.includes("image-2");
    const imageHandleMax = hasImage
      ? hasImage2
        ? Math.min(1, totalImagesMax || 1)
        : totalImagesMax
      : 0;
    const image2HandleMax = hasImage2
      ? Math.max(1, totalImagesMax > imageHandleMax ? totalImagesMax - imageHandleMax : 1)
      : 0;

    return {
      visibleHandles,
      imageHandleMax,
      image2HandleMax,
      totalImagesMax: hasImage || hasImage2 ? Math.max(totalImagesMax, imageHandleMax + image2HandleMax) : 0,
      minImages,
      videoHandleMax: visibleHandles.includes("video") ? videoHandleMax : 0,
      audioHandleMax: visibleHandles.includes("audio") ? audioHandleMax : 0,
      minMedia,
      maxMixedMedia,
      promptRequired,
    };
  }

  // Fallback when `modeRules` is omitted: derive from top-level `inputs` metadata and generic mode semantics.
  const loweredMode = effectiveMode.toLowerCase();
  if (loweredMode === "text" || loweredMode === "text_to_video" || loweredMode === "t2v") {
    return {
      visibleHandles: ["text"],
      imageHandleMax: 0,
      image2HandleMax: 0,
      totalImagesMax: 0,
      minImages: 0,
      videoHandleMax: 0,
      audioHandleMax: 0,
      minMedia: 0,
      maxMixedMedia: 0,
      promptRequired: true,
    };
  }
  if (loweredMode === "first_frame" || loweredMode === "i2v" || loweredMode === "image") {
    return {
      visibleHandles: ["text", "image"],
      imageHandleMax: Math.max(1, Math.min(1, topMaxImages || 1)),
      image2HandleMax: 0,
      totalImagesMax: 1,
      minImages: 1,
      videoHandleMax: 0,
      audioHandleMax: 0,
      minMedia: 1,
      maxMixedMedia: 1,
      promptRequired: false,
    };
  }
  if (
    loweredMode === "start_end" ||
    loweredMode === "first_last_frame" ||
    loweredMode === "first_frame_image_to_video"
  ) {
    return {
      visibleHandles: ["text", "image", "image-2"],
      imageHandleMax: 1,
      image2HandleMax: 1,
      totalImagesMax: 2,
      minImages: 1,
      videoHandleMax: 0,
      audioHandleMax: 0,
      minMedia: 1,
      maxMixedMedia: 2,
      promptRequired: false,
    };
  }

  const visibleHandles: DynamicVideoHandle[] = ["text"];
  if (topMaxImages > 0) visibleHandles.push("image");
  if (topMaxVideos > 0) visibleHandles.push("video");
  if (topMaxAudios > 0) visibleHandles.push("audio");
  return {
    visibleHandles,
    imageHandleMax: topMaxImages,
    image2HandleMax: 0,
    totalImagesMax: topMaxImages,
    minImages: 0,
    videoHandleMax: topMaxVideos,
    audioHandleMax: topMaxAudios,
    minMedia: 0,
    maxMixedMedia: topMaxMixed,
    promptRequired: topMaxImages === 0 && topMaxVideos === 0 && topMaxAudios === 0,
  };
};

export const getDynamicHandleLabel = (
  handle: Exclude<DynamicVideoHandle, "text">,
  handleSpec: DynamicModeHandleSpec,
): string => {
  if (handle === "image-2") return "image-2 (图2)";
  if (handle === "image") {
    if (handleSpec.imageHandleMax === 1) return "image (1)";
    return handleSpec.imageHandleMax > 1 ? `image (1-${handleSpec.imageHandleMax})` : "image";
  }
  if (handle === "video") {
    if (handleSpec.videoHandleMax === 1) return "video (1)";
    return handleSpec.videoHandleMax > 1 ? `video (1-${handleSpec.videoHandleMax})` : "video";
  }
  if (handleSpec.audioHandleMax === 1) return "audio (1)";
  return handleSpec.audioHandleMax > 1 ? `audio (1-${handleSpec.audioHandleMax})` : "audio";
};

export const resolveDynamicDurationOptions = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
  formatLabel: (seconds: number) => string = (seconds) => `${seconds}s`,
): Array<{ label: string; value: number }> => {
  const param = findDynamicParam(spec, ["duration", "seconds"]);
  if (!param) return [];

  if (Array.isArray(param.options) && param.options.length > 0) {
    const seen = new Set<number>();
    const options: Array<{ label: string; value: number }> = [];
    for (const opt of param.options) {
      const value = toFiniteNumber(opt?.value);
      if (value === undefined || value <= 0 || seen.has(value)) continue;
      seen.add(value);
      options.push({
        value,
        label: String(opt?.label ?? formatLabel(value)).trim() || formatLabel(value),
      });
    }
    return options.sort((a, b) => a.value - b.value);
  }

  const min = toFiniteNumber(param.min);
  const max = toFiniteNumber(param.max);
  const step = toFiniteNumber(param.step) ?? 1;
  if (min === undefined || max === undefined || max < min || step <= 0) {
    const def = toFiniteNumber(param.default);
    return def !== undefined && def > 0 ? [{ value: def, label: formatLabel(def) }] : [];
  }

  const result: Array<{ label: string; value: number }> = [];
  for (
    let value = min, count = 0;
    value <= max + 1e-9 && count < MAX_EXPANDED_DURATION_STEPS;
    value = Number((value + step).toFixed(4)), count += 1
  ) {
    const rounded = Number.isInteger(step) ? Math.round(value) : value;
    result.push({ value: rounded, label: formatLabel(rounded) });
  }
  return result;
};

export const resolveDynamicAspectOptions = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
): Array<{ label: string; value: string }> => {
  const param = findDynamicParam(spec, ["aspect_ratio", "aspectRatio", "size"]);
  if (!Array.isArray(param?.options)) return [];
  const seen = new Set<string>();
  const result: Array<{ label: string; value: string }> = [];
  for (const opt of param.options) {
    const value = String(opt?.value ?? "").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push({
      value,
      label: String(opt?.label ?? value).trim() || value,
    });
  }
  return result;
};

export const resolveDynamicResolutionOptions = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
): Array<{ value: string; label: string }> => {
  const param = findDynamicParam(spec, "resolution");
  if (!Array.isArray(param?.options)) return [];
  const seen = new Set<string>();
  const result: Array<{ value: string; label: string }> = [];
  for (const opt of param.options) {
    const value = String(opt?.value ?? "").trim();
    if (!value) continue;
    const dedupeKey = value.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push({
      value,
      label: String(opt?.label ?? value.toUpperCase()).trim() || value.toUpperCase(),
    });
  }
  return result;
};

export const supportsDynamicAudioToggle = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
): { supported: boolean; defaultValue: boolean; label?: string } => {
  const param = findDynamicParam(spec, ["generate_audio", "generateAudio", "audio"]);
  if (!param) {
    return { supported: false, defaultValue: false };
  }
  return {
    supported: true,
    defaultValue: typeof param.default === "boolean" ? param.default : true,
    label: typeof param.label === "string" && param.label.trim() ? param.label.trim() : undefined,
  };
};

export const resolveDynamicDefaults = (
  spec: Pick<DynamicVideoModelSpec, "params"> | null | undefined,
  current?: {
    mode?: unknown;
    clipDuration?: unknown;
    resolution?: unknown;
    aspectRatio?: unknown;
    generateAudio?: unknown;
  },
): {
  mode?: string;
  clipDuration?: number;
  resolution?: string;
  aspectRatio?: string;
  generateAudio?: boolean;
} => {
  const modeOptions = resolveDynamicModeOptions(spec);
  const mode = modeOptions.length > 0 ? resolveDynamicModeValue(spec, current?.mode) : undefined;

  const durationOptions = resolveDynamicDurationOptions(spec);
  const durationValues = durationOptions.map((item) => item.value);
  const currentDuration = toFiniteNumber(current?.clipDuration);
  const defaultDuration = toFiniteNumber(findDynamicParam(spec, ["duration", "seconds"])?.default);
  let clipDuration: number | undefined;
  if (durationValues.length > 0) {
    if (currentDuration !== undefined && durationValues.includes(currentDuration)) {
      clipDuration = currentDuration;
    } else if (defaultDuration !== undefined && durationValues.includes(defaultDuration)) {
      clipDuration = defaultDuration;
    } else if (currentDuration !== undefined) {
      clipDuration = durationValues.reduce((best, candidate) =>
        Math.abs(candidate - currentDuration) < Math.abs(best - currentDuration) ? candidate : best,
      durationValues[0]);
    } else {
      clipDuration = durationValues[0];
    }
  }

  const resolutionOptions = resolveDynamicResolutionOptions(spec);
  const currentRes = typeof current?.resolution === "string" ? current.resolution.trim() : "";
  const defaultRes = String(findDynamicParam(spec, "resolution")?.default ?? "").trim();
  const matchedCurrentRes = currentRes
    ? resolutionOptions.find((opt) => opt.value.toLowerCase() === currentRes.toLowerCase())
    : undefined;
  const matchedDefaultRes = defaultRes
    ? resolutionOptions.find((opt) => opt.value.toLowerCase() === defaultRes.toLowerCase())
    : undefined;
  const resolution =
    matchedCurrentRes?.value ?? matchedDefaultRes?.value ?? resolutionOptions[0]?.value;

  const aspectOptions = resolveDynamicAspectOptions(spec);
  const currentAspect = typeof current?.aspectRatio === "string" ? current.aspectRatio.trim() : "";
  const defaultAspect = String(
    findDynamicParam(spec, ["aspect_ratio", "aspectRatio", "size"])?.default ?? "",
  ).trim();
  const aspectRatio =
    aspectOptions.find((opt) => opt.value === currentAspect)?.value ??
    aspectOptions.find((opt) => opt.value === defaultAspect)?.value ??
    aspectOptions[0]?.value;

  const audioSupport = supportsDynamicAudioToggle(spec);
  const generateAudio = audioSupport.supported
    ? typeof current?.generateAudio === "boolean"
      ? current.generateAudio
      : audioSupport.defaultValue
    : undefined;

  return {
    ...(mode !== undefined ? { mode } : {}),
    ...(clipDuration !== undefined ? { clipDuration } : {}),
    ...(resolution !== undefined ? { resolution } : {}),
    ...(aspectRatio !== undefined ? { aspectRatio } : {}),
    ...(generateAudio !== undefined ? { generateAudio } : {}),
  };
};

const lookupCaseInsensitiveNumber = (
  record: Record<string, unknown> | null,
  key: string,
): number | undefined => {
  if (!record) return undefined;
  if (key && toFiniteNumber(record[key]) !== undefined) {
    return toFiniteNumber(record[key]);
  }
  const lowered = key.trim().toLowerCase();
  if (lowered) {
    for (const [k, v] of Object.entries(record)) {
      if (k.trim().toLowerCase() === lowered) {
        const num = toFiniteNumber(v);
        if (num !== undefined) return num;
      }
    }
  }
  const entries = Object.values(record)
    .map((v) => toFiniteNumber(v))
    .filter((v): v is number => v !== undefined);
  return entries.length === 1 ? entries[0] : undefined;
};

export const resolveDynamicCredits = (
  spec: Pick<DynamicVideoModelSpec, "params" | "pricing"> | null | undefined,
  params: {
    duration?: number;
    resolution?: string;
    inputVideoDurationSec?: number;
    imageInputCount?: number;
  },
): number | undefined => {
  if (!spec) return undefined;
  const pricing = spec.pricing;
  const billingMeta = asRecord(findDynamicParam(spec, "billing")?.metadata);
  const creditsPerYuan =
    toFiniteNumber(pricing?.creditsPerYuan) ??
    toFiniteNumber(billingMeta?.creditsPerYuan) ??
    DEFAULT_CREDITS_PER_YUAN;

  const defaults = resolveDynamicDefaults(spec, {
    clipDuration: params.duration,
    resolution: params.resolution,
  });
  const outputDuration = toFiniteNumber(params.duration) ?? defaults.clipDuration;
  const resolution = String(params.resolution || defaults.resolution || "").trim();
  const resLower = resolution.toLowerCase();
  const resUpper = resolution.toUpperCase();

  const refVideoAffectsBilling =
    billingMeta?.refVideoAffectsBilling === true ||
    Boolean(asRecord(billingMeta?.outputAndInputVideoPerSecond));
  const inputVideoDurationSec =
    refVideoAffectsBilling &&
    typeof params.inputVideoDurationSec === "number" &&
    Number.isFinite(params.inputVideoDurationSec) &&
    params.inputVideoDurationSec > 0
      ? params.inputVideoDurationSec
      : 0;

  // 1. Direct lookup in `pricing.specCredits` when ref video doesn't alter billing
  if (
    pricing?.specCredits &&
    outputDuration !== undefined &&
    inputVideoDurationSec === 0
  ) {
    const candidates = [
      `video:${resLower}:${outputDuration}s`,
      `video:${resUpper}:${outputDuration}s`,
      `${resLower}:${outputDuration}s`,
      `${resUpper}:${outputDuration}s`,
      `${outputDuration}s`,
    ];
    for (const candidate of candidates) {
      const exact = toFiniteNumber(pricing.specCredits[candidate]);
      if (exact !== undefined && exact > 0) {
        return Math.ceil(exact);
      }
    }
  }

  // 2. Unit per-second pricing from `pricing.unitPrices`
  if (Array.isArray(pricing?.unitPrices) && pricing.unitPrices.length > 0 && outputDuration !== undefined) {
    const matched =
      pricing.unitPrices.find(
        (entry) => String(entry?.resolution || "").trim().toLowerCase() === resLower,
      ) || (pricing.unitPrices.length === 1 ? pricing.unitPrices[0] : undefined);
    if (matched) {
      const creditsPerSecond =
        toFiniteNumber(matched.creditsPerSecond) ??
        (toFiniteNumber(matched.cnyPerSecond) !== undefined
          ? Number(matched.cnyPerSecond) * creditsPerYuan
          : undefined);
      if (creditsPerSecond !== undefined && creditsPerSecond > 0) {
        const totalDuration = outputDuration + inputVideoDurationSec;
        return Math.ceil(Number((totalDuration * creditsPerSecond).toFixed(6)));
      }
    }
  }

  // 3. Fallback to `billing` param metadata
  if (billingMeta && outputDuration !== undefined) {
    const cnyPerSecMap = asRecord(billingMeta.cnyPerSecondByResolution);
    const cnyPerSec = lookupCaseInsensitiveNumber(cnyPerSecMap, resolution);
    if (cnyPerSec !== undefined && cnyPerSec > 0) {
      const totalDuration = outputDuration + inputVideoDurationSec;
      return Math.ceil(Number((totalDuration * cnyPerSec * creditsPerYuan).toFixed(6)));
    }

    const creditsPerSecMap = asRecord(billingMeta.outputAndInputVideoPerSecond);
    const creditsPerSec = lookupCaseInsensitiveNumber(creditsPerSecMap, resolution);
    if (creditsPerSec !== undefined && creditsPerSec > 0) {
      const freeImages = toNonNegativeInt(billingMeta.imageFreeCount);
      const extraImageCredits = toFiniteNumber(billingMeta.extraImageCredits) ?? 0;
      const imageCount = toNonNegativeInt(params.imageInputCount);
      return Math.ceil(
        Number(
          (
            (outputDuration + inputVideoDurationSec) * creditsPerSec +
            Math.max(0, imageCount - freeImages) * extraImageCredits
          ).toFixed(6),
        ),
      );
    }
  }

  // 4. Fixed basePriceCny fallback
  const basePriceCny = toFiniteNumber(pricing?.basePriceCny);
  if (basePriceCny !== undefined && basePriceCny > 0) {
    if (pricing?.billingMode === "linear_by_duration_and_resolution" && outputDuration !== undefined) {
      return Math.ceil(Number((outputDuration * basePriceCny * creditsPerYuan).toFixed(6)));
    }
    return Math.ceil(Number((basePriceCny * creditsPerYuan).toFixed(6)));
  }

  return undefined;
};

export const validateDynamicVideoInputs = (
  spec: Pick<DynamicVideoModelSpec, "label" | "key" | "params"> | null | undefined,
  input: {
    mode?: string;
    prompt?: string;
    imageCount: number;
    image2Count?: number;
    videoCount: number;
    audioCount: number;
    duration?: number;
  },
): { valid: true } | { valid: false; message: string } => {
  if (!spec) {
    return { valid: false, message: "模型规格尚未加载，请稍后重试" };
  }
  const modelLabel = spec.label || spec.key;
  const handleSpec = resolveDynamicModeHandleSpec(spec, input.mode);
  const promptText = typeof input.prompt === "string" ? input.prompt.trim() : "";

  if (handleSpec.promptRequired && !promptText) {
    return { valid: false, message: `${modelLabel} 当前模式需要提供提示词` };
  }

  const imageCount = Math.max(0, Math.floor(input.imageCount || 0));
  const videoCount = Math.max(0, Math.floor(input.videoCount || 0));
  const audioCount = Math.max(0, Math.floor(input.audioCount || 0));
  const totalMedia = imageCount + videoCount + audioCount;

  if (handleSpec.minImages > 0 && imageCount < handleSpec.minImages) {
    return {
      valid: false,
      message: `${modelLabel} 当前模式至少需要 ${handleSpec.minImages} 张图片`,
    };
  }
  if (imageCount > handleSpec.totalImagesMax) {
    return {
      valid: false,
      message:
        handleSpec.totalImagesMax === 0
          ? `${modelLabel} 当前模式不支持图片输入`
          : `${modelLabel} 最多支持 ${handleSpec.totalImagesMax} 张图片`,
    };
  }
  if (videoCount > handleSpec.videoHandleMax) {
    return {
      valid: false,
      message:
        handleSpec.videoHandleMax === 0
          ? `${modelLabel} 当前模式不支持视频参考`
          : `${modelLabel} 最多支持 ${handleSpec.videoHandleMax} 条视频参考`,
    };
  }
  if (audioCount > handleSpec.audioHandleMax) {
    return {
      valid: false,
      message:
        handleSpec.audioHandleMax === 0
          ? `${modelLabel} 当前模式不支持音频参考`
          : `${modelLabel} 最多支持 ${handleSpec.audioHandleMax} 条音频参考`,
    };
  }
  if (handleSpec.minMedia > 0 && totalMedia < handleSpec.minMedia) {
    return {
      valid: false,
      message: `${modelLabel} 当前模式至少需要 ${handleSpec.minMedia} 个参考素材`,
    };
  }
  if (handleSpec.maxMixedMedia > 0 && totalMedia > handleSpec.maxMixedMedia) {
    return {
      valid: false,
      message: `${modelLabel} 混合参考素材最多支持 ${handleSpec.maxMixedMedia} 个`,
    };
  }

  const durationOptions = resolveDynamicDurationOptions(spec);
  if (
    durationOptions.length > 0 &&
    typeof input.duration === "number" &&
    Number.isFinite(input.duration) &&
    !durationOptions.some((opt) => opt.value === input.duration)
  ) {
    const values = durationOptions.map((opt) => opt.value);
    const min = values[0];
    const max = values[values.length - 1];
    return {
      valid: false,
      message: `${modelLabel} 当前时长不受支持：${input.duration}秒（支持 ${min}-${max}秒）`,
    };
  }

  return { valid: true };
};

export const buildDynamicConstraintTips = (
  spec: Pick<DynamicVideoModelSpec, "description" | "params"> | null | undefined,
  mode?: string,
  lt: (zh: string, en: string) => string = (zh) => zh,
): string[] => {
  if (!spec) return [];
  const tips: string[] = [];
  const durations = resolveDynamicDurationOptions(spec).map((d) => d.value);
  if (durations.length > 1) {
    tips.push(
      lt(
        `生成时长：${durations[0]}-${durations[durations.length - 1]} 秒`,
        `Output duration: ${durations[0]}-${durations[durations.length - 1]}s`,
      ),
    );
  } else if (durations.length === 1) {
    tips.push(lt(`生成时长：${durations[0]} 秒`, `Output duration: ${durations[0]}s`));
  }

  const resolutions = resolveDynamicResolutionOptions(spec).map((r) => r.label);
  const aspects = resolveDynamicAspectOptions(spec).map((a) => a.label);
  if (resolutions.length > 0 || aspects.length > 0) {
    const parts: string[] = [];
    if (resolutions.length > 0) parts.push(resolutions.join("、"));
    if (aspects.length > 0) parts.push(aspects.join("、"));
    tips.push(lt(`分辨率/尺寸：${parts.join("；")}`, `Resolution/ratio: ${parts.join("; ")}`));
  }

  const handleSpec = resolveDynamicModeHandleSpec(spec, mode);
  const mediaParts: string[] = [];
  if (handleSpec.totalImagesMax > 0) {
    mediaParts.push(
      handleSpec.minImages > 0
        ? lt(`图 ${handleSpec.minImages}-${handleSpec.totalImagesMax} 张`, `images ${handleSpec.minImages}-${handleSpec.totalImagesMax}`)
        : lt(`图≤${handleSpec.totalImagesMax} 张`, `images<=${handleSpec.totalImagesMax}`),
    );
  }
  if (handleSpec.videoHandleMax > 0) {
    mediaParts.push(lt(`视频≤${handleSpec.videoHandleMax} 条`, `videos<=${handleSpec.videoHandleMax}`));
  }
  if (handleSpec.audioHandleMax > 0) {
    mediaParts.push(lt(`音频≤${handleSpec.audioHandleMax} 条`, `audios<=${handleSpec.audioHandleMax}`));
  }
  if (mediaParts.length > 0) {
    tips.push(lt(`输入素材：${mediaParts.join("，")}`, `Inputs: ${mediaParts.join(", ")}`));
  }

  return tips;
};

export interface DynamicVideoPaletteEntry {
  nodeKey: string;
  nameZh: string;
  nameEn: string;
  category: "video";
  status: "normal";
  creditsPerCall: number;
  serviceType: "new-api-video";
  sortOrder: number;
  description?: string;
  metadata: Record<string, unknown>;
}

export interface DynamicVideoPaletteExistingConfig {
  nodeKey?: string;
  nameZh?: string;
  nameEn?: string;
  description?: string;
  metadata?: Record<string, unknown>;
}

const DYNAMIC_VIDEO_PALETTE_PREFIX = "dynamic-video:";

const compactPaletteIdentifier = (value: unknown): string => {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
};

const normalizePaletteToken = (value: unknown): string => {
  if (typeof value !== "string") return "";
  return value.trim().toLowerCase();
};

const addPaletteDedupeTokens = (target: Set<string>, value: unknown): void => {
  const normalized = normalizePaletteToken(value);
  if (!normalized) return;
  target.add(normalized);
  const compact = compactPaletteIdentifier(normalized);
  if (compact) target.add(compact);
  const canonical = normalizeSeedanceContainerModel(normalized).trim().toLowerCase();
  if (canonical) {
    target.add(canonical);
    const compactCanonical = compactPaletteIdentifier(canonical);
    if (compactCanonical) target.add(compactCanonical);
  }
};

export const isDynamicVideoPaletteConfig = (
  config?: { nodeKey?: string; metadata?: Record<string, unknown> } | null,
): boolean => {
  if (!config || typeof config !== "object") return false;
  const metadata = asRecord(config.metadata);
  if (metadata?.dynamicVideoProvider === "new-api") return true;
  if (metadata?.dynamicStandalone === true) return true;
  const variantKey =
    typeof metadata?.paletteVariantKey === "string" ? metadata.paletteVariantKey.trim() : "";
  if (variantKey.startsWith(DYNAMIC_VIDEO_PALETTE_PREFIX)) return true;
  const nodeKey = typeof config.nodeKey === "string" ? config.nodeKey.trim() : "";
  return nodeKey.startsWith(DYNAMIC_VIDEO_PALETTE_PREFIX);
};

export const buildDynamicVideoNodeDefaultData = (
  spec: DynamicVideoModelSpec,
): Record<string, unknown> => {
  const modelKey = String(spec.key || spec.value || "").trim();
  const label = String(spec.label || modelKey).trim() || modelKey;
  const defaults = resolveDynamicDefaults(spec);
  return {
    provider: "doubao",
    seedanceModel: modelKey,
    managedModelKey: modelKey,
    dynamicVideoProvider: "new-api",
    dynamicNodeTitle: label,
    dynamicStandalone: true,
    dynamicModelSpec: spec,
    vendorKey: "new_api",
    platformKey: "new_api",
    channelTier: "default",
    channelSelectionExplicit: true,
    ...(defaults.mode !== undefined
      ? { seedanceMode: defaults.mode, videoMode: defaults.mode }
      : {}),
    ...(defaults.clipDuration !== undefined
      ? { clipDuration: defaults.clipDuration, duration: defaults.clipDuration }
      : {}),
    ...(defaults.aspectRatio !== undefined ? { aspectRatio: defaults.aspectRatio } : {}),
    ...(defaults.resolution !== undefined ? { resolution: defaults.resolution } : {}),
    ...(defaults.generateAudio !== undefined ? { generateAudio: defaults.generateAudio } : {}),
  };
};

export const buildDynamicVideoPaletteDescription = (
  spec: DynamicVideoModelSpec,
): string | undefined => {
  const rawDescription = typeof spec.description === "string" ? spec.description.trim() : "";
  const label = String(spec.label || spec.key || "").trim();
  const segments: string[] = [];
  if (rawDescription && rawDescription.toLowerCase() !== label.toLowerCase()) {
    segments.push(rawDescription);
  }
  const resolutions = resolveDynamicResolutionOptions(spec).map((item) => item.label);
  const durations = resolveDynamicDurationOptions(spec).map((item) => item.value);
  const specSummary: string[] = [];
  if (resolutions.length > 0) {
    specSummary.push(resolutions.join("/"));
  }
  if (durations.length > 1) {
    specSummary.push(`${durations[0]}-${durations[durations.length - 1]}s`);
  } else if (durations.length === 1) {
    specSummary.push(`${durations[0]}s`);
  }
  if (segments.length === 0 && specSummary.length > 0) {
    segments.push(specSummary.join(" · "));
  }
  const result = segments.join(" · ").trim();
  return result || rawDescription || undefined;
};

/**
 * Synthesizes standalone Node Palette entries (under the `video` category) for enabled
 * dynamic `new-api` video models, strictly deduplicated against existing static/configured
 * palette entries so configured nodes on live environments never appear twice.
 */
export const synthesizeDynamicVideoPaletteEntries = (
  models: ReadonlyArray<DynamicVideoModelSpec> | null | undefined,
  existingConfigs: ReadonlyArray<DynamicVideoPaletteExistingConfig> | null | undefined = [],
): DynamicVideoPaletteEntry[] => {
  const dedupedModels = dedupeDynamicVideoModels(models);
  if (dedupedModels.length === 0) return [];

  const existingTokens = new Set<string>();
  for (const config of existingConfigs || []) {
    if (!config || typeof config !== "object") continue;
    addPaletteDedupeTokens(existingTokens, config.nodeKey);
    addPaletteDedupeTokens(existingTokens, config.nameZh);
    addPaletteDedupeTokens(existingTokens, config.nameEn);
    const metadata = asRecord(config.metadata);
    if (!metadata) continue;
    addPaletteDedupeTokens(existingTokens, metadata.managedModelKey);
    addPaletteDedupeTokens(existingTokens, metadata.dynamicVideoModelKey);
    addPaletteDedupeTokens(existingTokens, metadata.model);
    addPaletteDedupeTokens(existingTokens, metadata.paletteVariantKey);
    if (Array.isArray(metadata.modelKeys)) {
      for (const item of metadata.modelKeys) addPaletteDedupeTokens(existingTokens, item);
    }
    if (Array.isArray(metadata.supportedModels)) {
      for (const item of metadata.supportedModels) addPaletteDedupeTokens(existingTokens, item);
    }
  }

  const entries: DynamicVideoPaletteEntry[] = [];
  for (let index = 0; index < dedupedModels.length; index += 1) {
    const spec = dedupedModels[index];
    const modelKey = String(spec.key || spec.value || "").trim();
    const label = String(spec.label || modelKey).trim() || modelKey;
    if (!modelKey) continue;

    const candidateTokens = [
      normalizePaletteToken(modelKey),
      compactPaletteIdentifier(modelKey),
      normalizePaletteToken(spec.value),
      compactPaletteIdentifier(spec.value),
      normalizePaletteToken(label),
      compactPaletteIdentifier(label),
      normalizePaletteToken(`${DYNAMIC_VIDEO_PALETTE_PREFIX}${modelKey}`),
    ].filter(Boolean);

    if (candidateTokens.some((token) => existingTokens.has(token))) {
      continue;
    }

    const defaults = resolveDynamicDefaults(spec);
    const defaultCredits =
      resolveDynamicCredits(spec, {
        duration: defaults.clipDuration,
        resolution: defaults.resolution,
      }) ?? 0;
    const description = buildDynamicVideoPaletteDescription(spec);
    const variantKey = `${DYNAMIC_VIDEO_PALETTE_PREFIX}${modelKey}`;
    const tags = Array.isArray(spec.tags)
      ? spec.tags.map((item) => String(item || "").trim()).filter(Boolean)
      : [];
    const capabilities = Array.isArray(spec.capabilities)
      ? spec.capabilities.map((item) => String(item || "").trim()).filter(Boolean)
      : [];

    entries.push({
      nodeKey: variantKey,
      nameZh: label,
      nameEn: label,
      category: "video",
      status: "normal",
      creditsPerCall: defaultCredits,
      serviceType: "new-api-video",
      sortOrder: 900 + index,
      ...(description ? { description } : {}),
      metadata: {
        type: "doubaoVideo",
        flowNodeType: "doubaoVideo",
        paletteVariantKey: variantKey,
        dynamicVideoProvider: "new-api",
        dynamicVideoModelKey: modelKey,
        dynamicStandalone: true,
        managedModelKey: modelKey,
        tags,
        capabilities,
        defaultData: buildDynamicVideoNodeDefaultData(spec),
        nodeConfig: {
          flowNodeType: "doubaoVideo",
          taskType: "video",
          ...(description ? { description } : {}),
        },
      },
    });

    candidateTokens.forEach((token) => existingTokens.add(token));
  }

  return entries;
};

/**
 * Matches a node palette entry against a search query across nodeKey, localized names,
 * description/caption, dynamic model keys, tags, and capabilities (both substring and compact match).
 */
export const matchesNodePaletteSearch = (
  config: DynamicVideoPaletteExistingConfig,
  searchTerm: string,
  extraCaption?: string,
): boolean => {
  const normalizedTerm = normalizePaletteToken(searchTerm);
  if (!normalizedTerm) return true;

  const metadata = asRecord(config.metadata);
  const nodeConfig = asRecord(metadata?.nodeConfig);
  const tags = Array.isArray(metadata?.tags) ? metadata.tags : [];
  const capabilities = Array.isArray(metadata?.capabilities) ? metadata.capabilities : [];
  const fields: unknown[] = [
    config.nodeKey,
    config.nameZh,
    config.nameEn,
    config.description,
    extraCaption,
    nodeConfig?.description,
    metadata?.managedModelKey,
    metadata?.dynamicVideoModelKey,
    metadata?.model,
    ...tags,
    ...capabilities,
  ];

  const searchText = fields
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ")
    .toLowerCase();

  if (searchText.includes(normalizedTerm)) return true;

  const compactTerm = compactPaletteIdentifier(normalizedTerm);
  if (compactTerm.length >= 2) {
    const compactHaystack = fields
      .map((value) => compactPaletteIdentifier(value))
      .filter(Boolean)
      .join(" ");
    if (compactHaystack.includes(compactTerm)) return true;
  }

  return false;
};
