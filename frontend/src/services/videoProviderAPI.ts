/**
 * 瑙嗛鐢熸垚渚涘簲鍟咥PI璋冪敤鏈嶅姟
 * 閫氳繃鍚庣浠ｇ悊浠ラ伩鍏?CORS 閿欒骞朵繚鎶?API Key
 */
import { fetchWithAuth } from "./authFetch";
import { getApiBaseUrl } from "../utils/assetProxy";
import {
  extractVideoProviderErrorMessage,
  validateVideoGenerationResponse,
} from "./videoProviderResponse";
import type { Seedance25OmniReferenceTaskType } from "./seedance25TaskType";
import {
  dedupeDynamicVideoModels,
  type DynamicVideoModelCatalog,
} from "./dynamicVideoModelCatalog";

export type { Seedance25OmniReferenceTaskType } from "./seedance25TaskType";
export type {
  DynamicVideoModelCatalog,
  DynamicVideoModelParamSpec,
  DynamicVideoModelPricing,
  DynamicVideoModelPricingUnitPrice,
  DynamicVideoModelSpec,
} from "./dynamicVideoModelCatalog";

export type VideoProvider =
  | "kling"
  | "kling-2.6"
  | "kling-o3"
  | "vidu"
  | "viduq3-pro"
  | "doubao"
  | "wan2.7"
  | "hailuo"
  | "new-api";

const buildIdempotencyKey = (scope: string): string => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${scope}-${Date.now()}-${crypto.randomUUID()}`;
    }
  } catch {
    // noop
  }
  return `${scope}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

let cachedClientTabId: string | undefined;

const getClientTabId = (): string => {
  if (cachedClientTabId) return cachedClientTabId;
  const storageKey = "tanva_video_client_tab_id";
  try {
    const existing = sessionStorage.getItem(storageKey)?.trim();
    if (existing) {
      cachedClientTabId = existing.slice(0, 128);
      return cachedClientTabId;
    }
  } catch {
    // Session storage may be disabled; the in-memory value still identifies this tab lifetime.
  }
  cachedClientTabId = buildIdempotencyKey("tab").slice(0, 128);
  try {
    sessionStorage.setItem(storageKey, cachedClientTabId);
  } catch {
    // noop
  }
  return cachedClientTabId;
};

export interface VideoGenerationRequest {
  prompt?: string;
  negativePrompt?: string;
  referenceImages?: string[]; // Base64 Data URI 鏁扮粍
  // Kling omni 命名角色(element_list)专用：角色参考图 + 名字 + 描述
  elementImages?: string[];
  elementName?: string;
  elementDescription?: string;
  audioUrls?: string[];
  referenceVideos?: string[];
  videoMode?: string;
  omniReferenceTaskType?: Seedance25OmniReferenceTaskType;
  managedModelKey?: string;
  vendorKey?: string;
  platformKey?: string;
  channelTier?: "default" | "vip";
  duration?: number;
  aspectRatio?: string;
  provider: VideoProvider;
  // Vidu 涓撶敤鍙傛暟
  resolution?: string;
  style?: "general" | "anime";
  offPeak?: boolean;
  // Seedance 1.5 Pro涓撶敤鍙傛暟
  camerafixed?: boolean;
  watermark?: boolean;
  // Kling/Kling-O1 涓撶敤鍙傛暟
  mode?: "std" | "pro" | "4k";
  sound?: string;
  klingModel?: "kling-v2-1" | "kling-v2-6" | "kling-v3-0" | "kling-o3" | "kling-v3-omni";
  klingStoryboardMode?: "single" | "intelligence" | "customize";
  klingStoryboardScript?: string;
  viduModel?: "q2" | "q3";
  viduModelVariant?: "q2" | "q2-pro" | "q2-turbo" | "q3" | "q3-pro" | "q3-turbo";
  seedanceModel?:
    | "seedance-1.5-pro"
    | "seedance-2.0"
    | "seedance-2.5"
    | "seed-2.0-pro"
    | "seed-2.0-lite"
    | "seed-2.0-mini"
    | "seedance-2.0-fast";
  seed2InputTier?: "le32k" | "gt32k_le128k" | "gt128k_le256k";
  hailuoModel?: "h3";
  // Kling O1 瑙嗛缂栬緫涓撶敤鍙傛暟
  referenceVideo?: string;
  referenceVideoType?: "feature" | "base";
  keepOriginalSound?: "yes" | "no";
  generateAudio?: boolean;
  idempotencyKey?: string;
  clientProjectId?: string;
  clientNodeId?: string;
  clientRunId?: string;
  runSource?: string;
  clientTabId?: string;
}

export interface VideoGenerationResult {
  taskId?: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  status: string;
  error?: string;
  apiUsageId?: string; // 用于失败时退款
  provider?: VideoProvider;
  deduplicated?: boolean;
}

export interface VideoTaskQueryResult {
  status: string;
  videoUrl?: string;
  thumbnailUrl?: string;
  error?: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface VideoModelParamSpec {
  key: string;
  type: string;
  label?: string;
  required?: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string | number; label: string }>;
  metadata?: Record<string, unknown>;
}

export interface HailuoModelCatalog {
  family: "hailuo";
  source: "new-api";
  models: Array<{
    key: string;
    value: string;
    label: string;
    kind: "video";
    capabilities?: string[];
    params: VideoModelParamSpec[];
  }>;
}

export async function getHailuoModelCatalog(): Promise<HailuoModelCatalog> {
  const response = await fetchWithAuth(`${getApiBaseUrl()}/api/ai/video-providers/hailuo/models`);
  if (!response.ok) throw new Error(`获取 Hailuo 模型规格失败 (${response.status})`);
  return response.json();
}

const DYNAMIC_VIDEO_CATALOG_TTL_MS = 60_000;
const dynamicVideoCatalogCache = new Map<
  string,
  { data: DynamicVideoModelCatalog; expiresAt: number }
>();
const dynamicVideoCatalogInFlight = new Map<string, Promise<DynamicVideoModelCatalog>>();

export function getCachedDynamicVideoModelCatalog(
  container = "seedance",
): DynamicVideoModelCatalog | null {
  const normalizedContainer = container.trim() || "seedance";
  const entry = dynamicVideoCatalogCache.get(normalizedContainer);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) return null;
  return entry.data;
}

export function clearDynamicVideoModelCatalogCache(container?: string): void {
  if (typeof container === "string" && container.trim()) {
    dynamicVideoCatalogCache.delete(container.trim());
    return;
  }
  dynamicVideoCatalogCache.clear();
}

export async function getDynamicVideoModelCatalog(
  container = "seedance",
  options?: { force?: boolean },
): Promise<DynamicVideoModelCatalog> {
  const normalizedContainer = container.trim() || "seedance";
  const force = Boolean(options?.force);

  if (!force) {
    const cached = getCachedDynamicVideoModelCatalog(normalizedContainer);
    if (cached) return cached;
    const inFlight = dynamicVideoCatalogInFlight.get(normalizedContainer);
    if (inFlight) return inFlight;
  }

  const refreshQuery = force ? "&refresh=true" : "";
  const requestPromise = (async () => {
    const response = await fetchWithAuth(
      `${getApiBaseUrl()}/api/ai/video-providers/models?container=${encodeURIComponent(normalizedContainer)}${refreshQuery}`,
    );
    if (!response.ok) {
      throw new Error(`获取动态视频模型目录失败 (${response.status})`);
    }
    const payload = (await response.json()) as DynamicVideoModelCatalog;
    const normalized: DynamicVideoModelCatalog = {
      container: payload?.container || normalizedContainer,
      source: "new-api",
      fetchedAt: payload?.fetchedAt,
      models: dedupeDynamicVideoModels(payload?.models),
    };
    dynamicVideoCatalogCache.set(normalizedContainer, {
      data: normalized,
      expiresAt: Date.now() + DYNAMIC_VIDEO_CATALOG_TTL_MS,
    });
    return normalized;
  })();

  dynamicVideoCatalogInFlight.set(normalizedContainer, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (dynamicVideoCatalogInFlight.get(normalizedContainer) === requestPromise) {
      dynamicVideoCatalogInFlight.delete(normalizedContainer);
    }
  }
}

/**
 * 缁熶竴鐨勮棰戠敓鎴愭帴鍙ｏ紙鍚庣浠ｇ悊鐗堬級
 */
export async function generateVideoByProvider(
  request: VideoGenerationRequest
): Promise<VideoGenerationResult> {
  const apiBaseUrl = getApiBaseUrl();
  const idempotencyKey =
    typeof request.idempotencyKey === "string" && request.idempotencyKey.trim().length > 0
      ? request.idempotencyKey.trim().slice(0, 128)
      : buildIdempotencyKey("video-provider");
  const { idempotencyKey: _idempotencyKey, ...requestPayload } = request;
  const payload =
    requestPayload.clientProjectId && requestPayload.clientNodeId
      ? {
          ...requestPayload,
          clientTabId: requestPayload.clientTabId || getClientTabId(),
        }
      : requestPayload;
  const response = await fetchWithAuth(
    `${apiBaseUrl}/api/ai/generate-video-provider`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(payload),
    }
  );

  const responseText = await response.text();
  let responsePayload: unknown = {};
  if (responseText) {
    try {
      responsePayload = JSON.parse(responseText);
    } catch {
      responsePayload = responseText;
    }
  }

  return validateVideoGenerationResponse(responsePayload, response) as unknown as VideoGenerationResult;
}

/**
 * 鏌ヨ浠诲姟鐘舵€侊紙鍚庣浠ｇ悊鐗堬級
 */
export async function queryVideoTask(
  provider: VideoProvider,
  taskId: string
): Promise<VideoTaskQueryResult> {
  const apiBaseUrl = getApiBaseUrl();
  const response = await fetchWithAuth(
    `${apiBaseUrl}/api/ai/video-task/${encodeURIComponent(provider)}/${encodeURIComponent(taskId)}`
  );

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || `HTTP ${response.status}`);
  }

  const payload = await response.json().catch(() => ({}));
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { status: "failed", error: "视频任务状态响应无效" };
  }

  const result = payload as Record<string, unknown>;
  const status = typeof result.status === "string" ? result.status.trim().toLowerCase() : "";
  const terminalFailure = ["failed", "failure", "error", "cancelled", "canceled"].includes(status);
  return {
    ...(result as unknown as VideoTaskQueryResult),
    status: status || "processing",
    ...(terminalFailure
      ? {
          error: extractVideoProviderErrorMessage(
            result.error ?? result,
            "视频生成任务失败"
          ),
        }
      : {}),
  };
}

/**
 * 瑙嗛浠诲姟澶辫触鏃堕€€杩樼Н鍒?
 */
export async function refundVideoTask(apiUsageId: string): Promise<{ success: boolean; newBalance: number }> {
  const apiBaseUrl = getApiBaseUrl();
  const retryDelays = [0, 300, 800];
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < retryDelays.length; attempt++) {
    if (attempt > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, retryDelays[attempt]));
    }
    try {
      const response = await fetchWithAuth(
        `${apiBaseUrl}/api/ai/video-task-refund`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ apiUsageId }),
        }
      );

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        const message = error.message || `HTTP ${response.status}`;
        // 4xx 通常是业务态（如已成功任务不可退款），不做重试
        if (response.status >= 400 && response.status < 500) {
          throw new Error(`NON_RETRY:${message}`);
        }
        throw new Error(message);
      }

      return response.json();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (lastError.message.startsWith("NON_RETRY:")) {
        throw new Error(lastError.message.replace(/^NON_RETRY:/, ""));
      }
      if (attempt === retryDelays.length - 1) {
        break;
      }
    }
  }

  throw lastError || new Error("Refund failed");
}

/**
 * 瑙嗛浠诲姟鎴愬姛鍚庣‘璁ょН鍒嗙姸鎬侊紙灏?pending 鏍囪涓?success锛?
 */
export async function markVideoTaskSuccess(
  apiUsageId: string,
  processingTime?: number,
  tokenUsage?: { inputTokens?: number; outputTokens?: number }
): Promise<{ success: boolean }> {
  const apiBaseUrl = getApiBaseUrl();
  const response = await fetchWithAuth(
    `${apiBaseUrl}/api/ai/video-task-success`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        apiUsageId,
        processingTime,
        inputTokens: tokenUsage?.inputTokens,
        outputTokens: tokenUsage?.outputTokens,
      }),
    }
  );

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.message || `HTTP ${response.status}`);
  }

  return response.json();
}
