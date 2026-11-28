import React from "react";

// Module-level registry so the same (url, version) pair always gets the same _ts.
// Prevents remount of GenericVideoNode (or useMemo re-run) from producing a new
// cache-busting URL, which would change the <video key> and force a full reload.
const _videoTimestampRegistry = new Map<string, number>();
function getStableVideoTimestamp(url: string, version: number): number {
  const k = `${url}::${version}`;
  let ts = _videoTimestampRegistry.get(k);
  if (ts === undefined) {
    ts = Date.now();
    _videoTimestampRegistry.set(k, ts);
  }
  return ts;
}
import { Handle, Position, useReactFlow, useStore, useUpdateNodeInternals } from "@xyflow/react";
import { AlertTriangle, Video, Share2, Download, HelpCircle, Square } from "lucide-react";
import SmartImage from "../../ui/SmartImage";
import GenerationProgressBar from "./GenerationProgressBar";
import { useAuthStore } from "@/stores/authStore";
import { uploadAudioToOSS } from "@/stores/aiChatStore";
import { useProjectContentStore } from "@/stores/projectContentStore";
import { proxifyRemoteAssetUrl } from "@/utils/assetProxy";
import { useLocaleText } from "@/utils/localeText";
import RunCreditBadge from "./RunCreditBadge";
import NodeSelect from "./NodeSelect";
import { useBackendCreditsPreview } from "../hooks/useBackendCreditsPreview";
import {
  buildViduRequestSemantics,
  normalizeViduModelForApi,
  normalizeViduModelValue,
  type ViduModelValue,
} from "@/services/videoProviderParams";
import {
  getCachedDynamicVideoModelCatalog,
  getDynamicVideoModelCatalog,
  getHailuoModelCatalog,
  type DynamicVideoModelCatalog,
  type DynamicVideoModelSpec,
  type HailuoModelCatalog,
} from "@/services/videoProviderAPI";
import {
  buildDynamicConstraintTips,
  dedupeDynamicVideoModels,
  findDynamicCatalogModel,
  getDynamicHandleLabel,
  isNativeSeedanceModelValue,
  isSeedance20FamilyModelValue,
  normalizeSeedanceContainerModel,
  resolveDynamicAspectOptions,
  resolveDynamicCredits,
  resolveDynamicDefaults,
  resolveDynamicDurationOptions,
  resolveDynamicModeHandleSpec,
  resolveDynamicModeOptions,
  resolveDynamicModeValue,
  resolveDynamicResolutionOptions,
  supportsDynamicAudioToggle,
  type NativeSeedanceModel,
} from "@/services/dynamicVideoModelCatalog";
import {
  isSeedance25AdaptiveRatioMode,
  resolveSeedance25OmniReferenceTaskType,
  resolveSeedanceBillingDurations,
} from "@/services/seedance25TaskType";
import {
  getManagedRouteOption,
  getManagedRoutesMetadata,
  resolveManagedRouteConsumerPolicy,
  sanitizeVideoManagedRoutes,
  sanitizeVideoVendorKey,
} from "../managedRoutePricing";

export type VideoProvider =
  | "kling"
  | "kling-2.6"
  | "kling-o3"
  | "vidu"
  | "viduq3-pro"
  | "doubao"
  | "hailuo"
  | "wan30"
  | "new-api";
type ViduModel = ViduModelValue;
type SeedanceModel = NativeSeedanceModel | (string & {});
type Seedance20Mode =
  | "reference_images"
  | "start_end"
  | "first_frame"
  | "smart_frames"
  | "video_editing"
  | "video_extend"
  | "video_reference";
type Seedance15Mode = "text" | "image" | "start_end";
type SeedanceMode = Seedance20Mode | Seedance15Mode | (string & {});
type SeedFamily = "seedance" | "seed2";
type VodCapabilityMetadata = {
  label?: string;
  modelName?: string;
  modelVersion?: string;
  outputConfig?: {
    aspectRatios?: string[];
    durations?: number[];
    resolutions?: string[];
    audioGeneration?: boolean;
  };
  inputModes?: string[];
  notes?: string[];
};

type Props = {
  id: string;
  data: {
    status?: "idle" | "running" | "succeeded" | "failed";
    progressStartedAt?: number | string | null;
    videoUrl?: string;
    thumbnail?: string;
    error?: string;
    videoVersion?: number;
    onRun?: (id: string) => void;
    onStop?: (id: string) => void;
    onSend?: (id: string) => void;
    creditsPerCall?: number;
    managedModelKey?: string;
    vendorKey?: string;
    platformKey?: string;
    channelTier?: "default" | "vip";
    channelSelectionExplicit?: boolean;
    provider: VideoProvider;
    clipDuration?: number;
    aspectRatio?: string;
    klingModel?: "kling-v2-1" | "kling-v2-6" | "kling-v3-0";
    viduModel?: ViduModel;
    seedanceModel?: SeedanceModel;
    dynamicModelSpec?: DynamicVideoModelSpec;
    dynamicVideoProvider?: "new-api";
    dynamicNodeTitle?: string;
    dynamicStandalone?: boolean;
    hailuoModel?: "h3";
    hailuoMode?: HailuoMode;
    hailuoModelSpec?: HailuoModelCatalog["models"][number];
    seedFamily?: SeedFamily;
    seedanceMode?: SeedanceMode;
    mode?: "std" | "pro";
    sound?: boolean | string;
    audioUrls?: string[];
    generateAudio?: boolean;
    history?: VideoHistoryItem[];
    fallbackMessage?: string;
    resolution?: string;
    style?: string;
    offPeak?: boolean;
    camerafixed?: boolean;
    watermark?: boolean;
    nodeConfigKey?: string;
    nodeConfigNameZh?: string;
    nodeConfigNameEn?: string;
    nodeConfigMetadata?: Record<string, any>;
    seedance2AccessEnabled?: boolean;
    seedance2AccessResolved?: boolean;
  };
  selected?: boolean;
};

type VideoHistoryItem = {
  id: string;
  videoUrl: string;
  thumbnail?: string;
  prompt: string;
  createdAt: string;
  elapsedSeconds?: number;
};

type DownloadFeedback = {
  type: "progress" | "success" | "error";
  message: string;
};

type ConnectionStats = {
  hasImageInput: boolean;
  imageInputCount: number;
  hasImage2Input: boolean;
  hasVideoInput: boolean;
  videoInputCount: number;
  inputVideoDurationHintSec: number;
  videoInputDurationProbeKey: string;
  audioInputCount: number;
};

const EMPTY_CONNECTION_STATS: ConnectionStats = {
  hasImageInput: false,
  imageInputCount: 0,
  hasImage2Input: false,
  hasVideoInput: false,
  videoInputCount: 0,
  inputVideoDurationHintSec: 0,
  videoInputDurationProbeKey: "[]",
  audioInputCount: 0,
};

const areConnectionStatsEqual = (
  a: ConnectionStats,
  b: ConnectionStats
): boolean =>
  a.hasImageInput === b.hasImageInput &&
  a.imageInputCount === b.imageInputCount &&
  a.hasImage2Input === b.hasImage2Input &&
  a.hasVideoInput === b.hasVideoInput &&
  a.videoInputCount === b.videoInputCount &&
  a.inputVideoDurationHintSec === b.inputVideoDurationHintSec &&
  a.videoInputDurationProbeKey === b.videoInputDurationProbeKey &&
  a.audioInputCount === b.audioInputCount;

type ConnectedVideoDurationInput = {
  key: string;
  url?: string;
  hintDurationSec?: number;
  version?: string | number;
};

const probeRemoteVideoDuration = (
  rawUrl: string,
  signal: AbortSignal
): Promise<number | undefined> =>
  new Promise((resolve) => {
    const video = document.createElement("video");
    let settled = false;

    const finish = (value?: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      signal.removeEventListener("abort", handleAbort);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute("src");
      video.load();
      const duration = Number(value);
      resolve(
        Number.isFinite(duration) && duration > 0
          ? Number(duration.toFixed(3))
          : undefined
      );
    };

    const handleAbort = () => finish();
    const timeoutId = window.setTimeout(() => finish(), 8_000);
    signal.addEventListener("abort", handleAbort, { once: true });
    video.preload = "metadata";
    video.onloadedmetadata = () => finish(video.duration);
    video.onerror = () => finish();
    video.src = proxifyRemoteAssetUrl(rawUrl);
  });

const PROVIDER_CONFIG: Record<VideoProvider, { name: string; zh: string }> = {
  kling: { name: "Kling", zh: "Kling" },
  "kling-2.6": { name: "Kling 2.6", zh: "Kling 2.6" },
  "kling-o3": { name: "Kling O3", zh: "Kling O3" },
  vidu: { name: "Vidu", zh: "Vidu" },
  "viduq3-pro": { name: "Vidu Q3", zh: "Vidu Q3" },
  doubao: { name: "Seedance", zh: "Seedance" },
  hailuo: { name: "Hailuo", zh: "海螺 Hailuo" },
  wan30: { name: "Wan3.0", zh: "Wan3.0" },
  "new-api": { name: "Seedance", zh: "Seedance" },
};

const resolveVideoServiceType = (
  provider: VideoProvider,
  data: Props["data"]
): string => {
  if (
    provider === "new-api" ||
    (provider === "doubao" &&
      Boolean(data.seedanceModel) &&
      !isNativeSeedanceModelValue(data.seedanceModel))
  ) {
    return "new-api-video";
  }
  const klingModel = String(data.klingModel || "").trim().toLowerCase();
  if (
    (provider === "kling" || provider === "kling-2.6" || provider === "kling-o3") &&
    klingModel === "kling-v3-0"
  ) {
    return "kling-3.0-video";
  }
  if ((provider === "kling" || provider === "kling-2.6") && (!klingModel || klingModel === "kling-v2-6")) {
    return "kling-2.6-video";
  }
  return `${provider}-video`;
};

const resolvePreviewVideoBillingModel = (
  provider: VideoProvider,
  data: Props["data"],
  viduModelVariant?: ViduModel
): string => {
  if (provider === "wan30") return "wan3.0-video";
  if (provider === "vidu" || provider === "viduq3-pro") {
    return viduModelVariant || data.viduModel || provider;
  }
  if (provider === "doubao" || provider === "new-api") {
    if (data.seedanceModel && !isNativeSeedanceModelValue(data.seedanceModel)) {
      return data.managedModelKey || normalizeSeedanceContainerModel(data.seedanceModel);
    }
    return data.seedanceModel || provider;
  }
  if (provider === "hailuo") return data.hailuoModel || "h3";
  return data.klingModel || provider;
};

const stripVideoGenerationSuffix = (value: string): string =>
  value
    .replace(/\s*视频生成\s*/g, " ")
    .replace(/\s*瑙嗛鐢熸垚\s*/g, " ")
    .replace(/\s*video generation\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

const isViduQ3FamilyModel = (value?: string): boolean =>
  normalizeViduModelForApi(value) === "q3";

const isViduModelOptionSupported = (
  optionValue: ViduModel,
  supportedModels: string[]
): boolean => {
  if (supportedModels.length === 0) return true;
  const value = String(optionValue).trim().toLowerCase();
  if (supportedModels.includes(value)) return true;
  const family = normalizeViduModelForApi(optionValue);
  return supportedModels.includes(family);
};

const SUPPORTED_AUDIO_EXTENSIONS = [
  "mp3",
  "wav",
  "aac",
  "m4a",
  "ogg",
  "opus",
  "flac",
  "webm",
  "weba",
  "amr",
  "aiff",
  "aif",
  "wma",
];

const SUPPORTED_AUDIO_PATTERN = new RegExp(
  `\\.(${SUPPORTED_AUDIO_EXTENSIONS.join("|")})$`,
  "i"
);

const SUPPORTED_AUDIO_ACCEPT = SUPPORTED_AUDIO_EXTENSIONS.map((ext) => `.${ext}`).join(",");

const SEEDANCE20_DOC_ASPECT_RATIOS = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] as const;
const SEEDANCE20_DOC_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;
const SEEDANCE25_DOC_DURATIONS = Array.from({ length: 27 }, (_, index) => index + 4);
const SEEDANCE20_DOC_RESOLUTIONS = ["480P", "720P", "1080P"] as const;
const SEEDANCE15_DOC_RESOLUTIONS = ["720P", "1080P"] as const;
// Only the base seedance-2.0 upstream exposes 4K; seed-2.0-pro stays on 480P/720P/1080P.
const SEEDANCE20_BASE_DOC_RESOLUTIONS = ["480P", "720P", "1080P", "4K"] as const;
const SEEDANCE25_DOC_RESOLUTIONS = ["480P", "720P", "1080P", "4K"] as const;
const SEED20_LITE_DOC_RESOLUTIONS = ["480P", "720P"] as const;
const SEED20_MINI_DOC_RESOLUTIONS = ["480P", "720P"] as const;

const SEED20_MINI_SUPPORTED_MODES: Seedance20Mode[] = [
  "reference_images",
  "start_end",
  "first_frame",
];

const SEED2_INPUT_TIER_OPTIONS: Array<{
  value: "le32k" | "gt32k_le128k" | "gt128k_le256k";
  label: string;
}> = [
  { value: "le32k", label: "输入小于<=32K" },
  { value: "gt32k_le128k", label: "32K<输入<=128K" },
  { value: "gt128k_le256k", label: "128K<输入<=256K" },
];

const SEEDANCE20_MODE_VALUES: Seedance20Mode[] = [
  "reference_images",
  "start_end",
  "first_frame",
  "smart_frames",
  "video_editing",
  "video_extend",
  "video_reference",
];
const SEEDANCE15_MODE_VALUES: Seedance15Mode[] = ["text", "image", "start_end"];

const normalizeSeedanceModelValue = (value: unknown): SeedanceModel =>
  normalizeSeedanceContainerModel(value);

const isSeedance20ModelValue = (value: unknown): boolean =>
  isSeedance20FamilyModelValue(value);

const isSeedance20ModeValue = (value: unknown): value is Seedance20Mode =>
  typeof value === "string" && SEEDANCE20_MODE_VALUES.includes(value as Seedance20Mode);
const isSeedance15ModeValue = (value: unknown): value is Seedance15Mode =>
  typeof value === "string" && SEEDANCE15_MODE_VALUES.includes(value as Seedance15Mode);

const getSeedance20SupportedModes = (model: SeedanceModel): Seedance20Mode[] =>
  model === "seed-2.0-mini"
    ? SEED20_MINI_SUPPORTED_MODES
    : model === "seedance-2.5"
    ? SEEDANCE20_MODE_VALUES
    : SEEDANCE20_MODE_VALUES.filter(
        (mode) => !["video_editing", "video_extend", "video_reference"].includes(mode)
      );

const getSeedance20ResolutionList = (model: SeedanceModel): string[] => {
  if (model === "seedance-2.5") return [...SEEDANCE25_DOC_RESOLUTIONS];
  if (model === "seed-2.0-lite") return [...SEED20_LITE_DOC_RESOLUTIONS];
  if (model === "seed-2.0-mini") return [...SEED20_MINI_DOC_RESOLUTIONS];
  // Seedance 2.0 Fast shares the doubao-seedance-2-0-fast upstream (480P/720P,
  // no 1080P) — same as Lite/Mini.
  if (model === "seedance-2.0-fast") return [...SEED20_LITE_DOC_RESOLUTIONS];
  if (model === "seedance-2.0") return [...SEEDANCE20_BASE_DOC_RESOLUTIONS];
  return [...SEEDANCE20_DOC_RESOLUTIONS];
};

type SeedanceModeSpec = {
  visibleHandles: Array<"text" | "image" | "image-2" | "video" | "audio">;
  imageHandleMax: number;
  image2HandleMax: number;
  videoHandleMax: number;
  audioHandleMax: number;
};

type HailuoMode = "text" | "first_frame" | "start_end" | "reference";
type HailuoInputHandle = "image" | "image-2" | "video" | "audio";

const toPositiveInteger = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
};

const getHailuoHandleLabel = (
  handle: HailuoInputHandle,
  mode: HailuoMode,
  limits: Record<string, unknown>,
): string => {
  if (handle === "image-2") return "image-2 (图2)";
  if (handle === "image" && (mode === "first_frame" || mode === "start_end")) {
    return "image (1)";
  }

  const limitKey =
    handle === "image" ? "maxImages" : handle === "video" ? "maxVideos" : "maxAudios";
  const max = toPositiveInteger(limits[limitKey]);
  return Number.isFinite(max) && max > 0 ? `${handle} (1-${max})` : handle;
};

const getHailuoModeSpec = (mode: HailuoMode, limits?: Record<string, unknown>): SeedanceModeSpec => {
  if (mode === "text") return { visibleHandles: ["text"], imageHandleMax: 0, image2HandleMax: 0, videoHandleMax: 0, audioHandleMax: 0 };
  if (mode === "first_frame") return { visibleHandles: ["text", "image"], imageHandleMax: 1, image2HandleMax: 0, videoHandleMax: 0, audioHandleMax: 0 };
  if (mode === "start_end") return { visibleHandles: ["text", "image", "image-2"], imageHandleMax: 1, image2HandleMax: 1, videoHandleMax: 0, audioHandleMax: 0 };
  return {
    visibleHandles: ["text", "image", "video", "audio"],
    imageHandleMax: toPositiveInteger(limits?.maxImages),
    image2HandleMax: 0,
    videoHandleMax: toPositiveInteger(limits?.maxVideos),
    audioHandleMax: toPositiveInteger(limits?.maxAudios),
  };
};

const getSeedance20ModeSpec = (mode: Seedance20Mode, model: SeedanceModel): SeedanceModeSpec => {
  switch (mode) {
    case "first_frame":
      return {
        visibleHandles: ["text", "image"],
        imageHandleMax: 1,
        image2HandleMax: 0,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
    case "start_end":
      return {
        visibleHandles: ["text", "image"],
        imageHandleMax: 2,
        image2HandleMax: 0,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
    case "smart_frames":
      return {
        visibleHandles: ["text", "image"],
        imageHandleMax: 10,
        image2HandleMax: 0,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
    case "reference_images":
      return {
        visibleHandles: ["text", "image", "video", "audio"],
        imageHandleMax: model === "seedance-2.5" ? 30 : 9,
        image2HandleMax: 0,
        videoHandleMax: model === "seedance-2.5" ? 10 : 3,
        audioHandleMax: model === "seedance-2.5" ? 10 : 3,
      };
    case "video_editing":
    case "video_extend":
    case "video_reference":
      return {
        visibleHandles: ["text", "video"],
        imageHandleMax: 0,
        image2HandleMax: 0,
        videoHandleMax: 1,
        audioHandleMax: 0,
      };
    default:
      return {
        visibleHandles: ["text"],
        imageHandleMax: 0,
        image2HandleMax: 0,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
  }
};

const getSeedance15ModeSpec = (mode: Seedance15Mode): SeedanceModeSpec => {
  switch (mode) {
    case "image":
      return {
        visibleHandles: ["text", "image"],
        imageHandleMax: 1,
        image2HandleMax: 0,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
    case "start_end":
      return {
        visibleHandles: ["text", "image", "image-2"],
        imageHandleMax: 1,
        image2HandleMax: 1,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
    case "text":
    default:
      return {
        visibleHandles: ["text", "image"],
        imageHandleMax: 1,
        image2HandleMax: 0,
        videoHandleMax: 0,
        audioHandleMax: 0,
      };
  }
};

const getSeedanceHandleTopMap = (
  handles: Array<"text" | "image" | "image-2" | "video" | "audio">
): Record<string, string> => {
  const positionsByCount: Record<number, string[]> = {
    1: ["50%"],
    2: ["35%", "65%"],
    3: ["24%", "50%", "76%"],
    4: ["18%", "40%", "62%", "84%"],
  };
  const positions = positionsByCount[handles.length] || positionsByCount[4];
  return handles.reduce<Record<string, string>>((acc, handle, index) => {
    acc[handle] = positions[Math.min(index, positions.length - 1)];
    return acc;
  }, {});
};

const isSupportedAudioFile = (file: File): boolean => {
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("audio/")) return true;
  const name = (file.name || "").trim();
  return SUPPORTED_AUDIO_PATTERN.test(name);
};

function GenericVideoNodeInner({ id, data, selected }: Props) {
  const { lt, isZh } = useLocaleText();
  const { setEdges } = useReactFlow();
  const borderColor = selected ? "#2563eb" : "#e5e7eb";
  const boxShadow = selected
    ? "0 0 0 2px rgba(37,99,235,0.12)"
    : "0 1px 2px rgba(0,0,0,0.04)";
  const [hover, setHover] = React.useState<string | null>(null);
  const [previewAspect, setPreviewAspect] = React.useState<string>("16/9");
  const [modelMenuOpen, setModelMenuOpen] = React.useState(false);
  const [channelMenuOpen, setChannelMenuOpen] = React.useState(false);
  const [aspectMenuOpen, setAspectMenuOpen] = React.useState(false);
  const [durationMenuOpen, setDurationMenuOpen] = React.useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const audioInputRef = React.useRef<HTMLInputElement | null>(null);
  const [isDownloading, setIsDownloading] = React.useState(false);
  const [downloadFeedback, setDownloadFeedback] =
    React.useState<DownloadFeedback | null>(null);
  const [audioUploading, setAudioUploading] = React.useState(false);
  const [audioMessage, setAudioMessage] = React.useState<string | null>(null);
  const downloadFeedbackTimer = React.useRef<number | undefined>(undefined);
  const user = useAuthStore((state) => state.user);
  const projectId = useProjectContentStore((state) => state.projectId);
  const [showHistory, setShowHistory] = React.useState(false);
  const [showHelp, setShowHelp] = React.useState(false);
  const shouldProbeConnectedVideoDuration =
    (data.provider || "kling") === "hailuo" ||
    ((data.provider || "kling") === "doubao" && isSeedance20ModelValue(data.seedanceModel));

  const {
    hasImageInput,
    imageInputCount,
    hasImage2Input,
    hasVideoInput,
    videoInputCount,
    inputVideoDurationHintSec,
    videoInputDurationProbeKey,
    audioInputCount,
  } = useStore(
    React.useCallback((state): ConnectionStats => {
      const edges = Array.isArray(state?.edges) ? state.edges : [];
      if (edges.length === 0) return EMPTY_CONNECTION_STATS;

      let nextImageInputCount = 0;
      let nextHasImage2Input = false;
      let nextVideoInputCount = 0;
      let nextInputVideoDurationSec = 0;
      let nextAudioInputCount = 0;
      const seenVideoInputs = new Set<string>();
      const connectedVideoInputs: ConnectedVideoDurationInput[] = [];
      const nodes = Array.isArray(state?.nodes) ? state.nodes : [];

      for (let i = 0; i < edges.length; i += 1) {
        const edge = edges[i];
        if (edge.target !== id) continue;
        const targetHandle = edge.targetHandle;
        if (targetHandle === "image" || targetHandle === "image-2") {
          nextImageInputCount += 1;
          if (targetHandle === "image-2") nextHasImage2Input = true;
          continue;
        }
        if (targetHandle === "video") {
          const sourceNode = nodes.find((node) => node.id === edge.source);
          const sourceData = (sourceNode?.data || {}) as Record<string, unknown>;
          const sourceMetadata =
            sourceData.metadata &&
            typeof sourceData.metadata === "object" &&
            !Array.isArray(sourceData.metadata)
              ? (sourceData.metadata as Record<string, unknown>)
              : undefined;
          const rawUrl = sourceData.videoUrl ?? sourceData.url ?? sourceData.src;
          const dedupeKey =
            typeof rawUrl === "string" && rawUrl.trim() ? rawUrl.trim() : edge.source;
          if (seenVideoInputs.has(dedupeKey)) continue;
          seenVideoInputs.add(dedupeKey);
          nextVideoInputCount += 1;

          const rawDuration =
            sourceData.duration ??
            sourceData.clipDuration ??
            sourceData.videoDuration ??
            sourceMetadata?.duration;
          const duration = Number(rawDuration);
          if (Number.isFinite(duration) && duration > 0) {
            nextInputVideoDurationSec += duration;
          }
          connectedVideoInputs.push({
            key: dedupeKey,
            ...(typeof rawUrl === "string" && rawUrl.trim()
              ? { url: rawUrl.trim() }
              : {}),
            ...(Number.isFinite(duration) && duration > 0
              ? { hintDurationSec: Number(duration.toFixed(3)) }
              : {}),
            ...(typeof sourceData.videoVersion === "number" ||
              typeof sourceData.videoVersion === "string"
              ? { version: sourceData.videoVersion }
              : {}),
          });
          continue;
        }
        if (targetHandle === "audio") {
          nextAudioInputCount += 1;
        }
      }

      if (
        nextImageInputCount === 0 &&
        !nextHasImage2Input &&
        nextVideoInputCount === 0 &&
        nextAudioInputCount === 0
      ) {
        return EMPTY_CONNECTION_STATS;
      }

      return {
        hasImageInput: nextImageInputCount > 0,
        imageInputCount: nextImageInputCount,
        hasImage2Input: nextHasImage2Input,
        hasVideoInput: nextVideoInputCount > 0,
        videoInputCount: nextVideoInputCount,
        inputVideoDurationHintSec: Number(nextInputVideoDurationSec.toFixed(3)),
        videoInputDurationProbeKey: JSON.stringify(connectedVideoInputs),
        audioInputCount: nextAudioInputCount,
      };
    }, [id]),
    areConnectionStatsEqual
  );
  const [probedVideoDuration, setProbedVideoDuration] = React.useState<{
    key: string;
    totalDurationSec: number;
  }>({ key: "[]", totalDurationSec: 0 });
  React.useEffect(() => {
    let inputs: ConnectedVideoDurationInput[] = [];
    try {
      const parsed = JSON.parse(videoInputDurationProbeKey);
      if (Array.isArray(parsed)) inputs = parsed;
    } catch {
      inputs = [];
    }

    if (!shouldProbeConnectedVideoDuration || inputs.length === 0) {
      setProbedVideoDuration({
        key: videoInputDurationProbeKey,
        totalDurationSec: inputVideoDurationHintSec,
      });
      return;
    }

    const controller = new AbortController();
    void Promise.all(
      inputs.map(async (input) => {
        if (input.url) {
          const probed = await probeRemoteVideoDuration(input.url, controller.signal);
          if (probed !== undefined) return probed;
        }
        const hint = Number(input.hintDurationSec);
        return Number.isFinite(hint) && hint > 0 ? hint : 0;
      })
    ).then((durations) => {
      if (controller.signal.aborted) return;
      setProbedVideoDuration({
        key: videoInputDurationProbeKey,
        totalDurationSec: Number(
          durations.reduce((total, duration) => total + duration, 0).toFixed(3)
        ),
      });
    });

    return () => controller.abort();
  }, [inputVideoDurationHintSec, shouldProbeConnectedVideoDuration, videoInputDurationProbeKey]);
  const inputVideoDurationSec =
    probedVideoDuration.key === videoInputDurationProbeKey
      ? probedVideoDuration.totalDurationSec
      : inputVideoDurationHintSec;
  const provider = data.provider || "kling";
  const isWan30Model = provider === "wan30";
  const [hailuoCatalog, setHailuoCatalog] = React.useState<HailuoModelCatalog | null>(null);
  const [hailuoCatalogError, setHailuoCatalogError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (provider !== "hailuo") return;
    let active = true;
    getHailuoModelCatalog()
      .then((catalog) => { if (active) { setHailuoCatalog(catalog); setHailuoCatalogError(null); } })
      .catch((error) => { if (active) setHailuoCatalogError(error instanceof Error ? error.message : "Hailuo 规格加载失败"); });
    return () => { active = false; };
  }, [provider]);
  const hailuoCatalogModel =
    hailuoCatalog?.models.find((model) => model.value === (data.hailuoModel || "h3")) ||
    hailuoCatalog?.models[0] ||
    data.hailuoModelSpec;
  const hailuoParam = React.useCallback((key: string) => hailuoCatalogModel?.params.find((param) => param.key === key), [hailuoCatalogModel]);
  const hailuoInputLimits = React.useMemo(
    () => (hailuoParam("inputs")?.metadata || {}) as Record<string, unknown>,
    [hailuoParam]
  );
  React.useEffect(() => {
    if (provider !== "hailuo" || !hailuoCatalogModel) return;
    const duration = hailuoParam("duration")?.default;
    const resolution = hailuoParam("resolution")?.default;
    const aspectRatio = hailuoParam("size")?.default;
    const mode = hailuoParam("mode")?.default;
    const patch: Record<string, unknown> = {};
    if (JSON.stringify(data.hailuoModelSpec || null) !== JSON.stringify(hailuoCatalogModel)) patch.hailuoModelSpec = hailuoCatalogModel;
    if (typeof data.clipDuration !== "number" && typeof duration === "number") patch.clipDuration = duration;
    if (!data.resolution && typeof resolution === "string") patch.resolution = resolution;
    if (!data.aspectRatio && typeof aspectRatio === "string") patch.aspectRatio = aspectRatio;
    if (!data.hailuoMode && typeof mode === "string") patch.hailuoMode = mode;
    if (typeof data.generateAudio !== "boolean") patch.generateAudio = true;
    if (Object.keys(patch).length > 0) {
      window.dispatchEvent(new CustomEvent("flow:updateNodeData", { detail: { id, patch } }));
    }
  }, [data.aspectRatio, data.clipDuration, data.generateAudio, data.hailuoMode, data.hailuoModelSpec, data.resolution, hailuoCatalogModel, hailuoParam, id, provider]);
  const seedFamily: SeedFamily =
    (typeof data.seedFamily === "string" && data.seedFamily.trim().toLowerCase() === "seed2") ||
    data.nodeConfigKey === "seedVideo"
      ? "seed2"
      : "seedance";
  const isSeedanceModel = provider === "doubao" || provider === "new-api";
  const isSeed2FamilyNode = isSeedanceModel && seedFamily === "seed2";
  const isHailuoModel = provider === "hailuo";
  const [dynamicVideoCatalog, setDynamicVideoCatalog] =
    React.useState<DynamicVideoModelCatalog | null>(() =>
      isSeedanceModel && !isSeed2FamilyNode
        ? getCachedDynamicVideoModelCatalog("seedance")
        : null
    );
  const [dynamicVideoCatalogError, setDynamicVideoCatalogError] =
    React.useState<string | null>(null);
  React.useEffect(() => {
    if (!isSeedanceModel || isSeed2FamilyNode) return;
    let active = true;
    getDynamicVideoModelCatalog("seedance")
      .then((catalog) => {
        if (active) {
          setDynamicVideoCatalog(catalog);
          setDynamicVideoCatalogError(null);
        }
      })
      .catch((error) => {
        if (active) {
          setDynamicVideoCatalogError(
            error instanceof Error ? error.message : "动态视频模型规格加载失败"
          );
        }
      });
    return () => {
      active = false;
    };
  }, [isSeed2FamilyNode, isSeedanceModel]);
  const dynamicCatalogModels = React.useMemo(
    () => dedupeDynamicVideoModels(dynamicVideoCatalog?.models),
    [dynamicVideoCatalog]
  );
  const seedanceModel: SeedanceModel = normalizeSeedanceModelValue(data.seedanceModel);
  const isNativeSeedanceModel = isSeedanceModel && isNativeSeedanceModelValue(seedanceModel);
  const isDynamicSeedanceModel = isSeedanceModel && !isNativeSeedanceModel;
  const isDynamicStandaloneNode = isDynamicSeedanceModel && data.dynamicStandalone === true;
  const activeDynamicModel = React.useMemo(
    () =>
      isDynamicSeedanceModel
        ? findDynamicCatalogModel(dynamicCatalogModels, seedanceModel, data.dynamicModelSpec)
        : undefined,
    [data.dynamicModelSpec, dynamicCatalogModels, isDynamicSeedanceModel, seedanceModel]
  );
  const dynamicModelOffline =
    isDynamicSeedanceModel &&
    dynamicVideoCatalog !== null &&
    !dynamicCatalogModels.some(
      (model) =>
        model.key.trim().toLowerCase() === seedanceModel.trim().toLowerCase() ||
        model.value.trim().toLowerCase() === seedanceModel.trim().toLowerCase()
    );
  const dynamicModeOptions = React.useMemo(
    () => (isDynamicSeedanceModel ? resolveDynamicModeOptions(activeDynamicModel) : []),
    [activeDynamicModel, isDynamicSeedanceModel]
  );
  const dynamicMode = React.useMemo(
    () =>
      isDynamicSeedanceModel
        ? resolveDynamicModeValue(activeDynamicModel, data.seedanceMode)
        : "",
    [activeDynamicModel, data.seedanceMode, isDynamicSeedanceModel]
  );
  const dynamicHandleSpec = React.useMemo(
    () =>
      isDynamicSeedanceModel
        ? resolveDynamicModeHandleSpec(activeDynamicModel, dynamicMode)
        : null,
    [activeDynamicModel, dynamicMode, isDynamicSeedanceModel]
  );
  const dynamicAudioSupport = React.useMemo(
    () =>
      isDynamicSeedanceModel
        ? supportsDynamicAudioToggle(activeDynamicModel)
        : { supported: false, defaultValue: false },
    [activeDynamicModel, isDynamicSeedanceModel]
  );
  const dynamicGenerateAudio =
    dynamicAudioSupport.supported
      ? typeof data.generateAudio === "boolean"
        ? data.generateAudio
        : dynamicAudioSupport.defaultValue
      : false;
  React.useEffect(() => {
    if (!isDynamicSeedanceModel || !activeDynamicModel) return;
    const defaults = resolveDynamicDefaults(activeDynamicModel, {
      mode: data.seedanceMode,
      clipDuration: data.clipDuration,
      resolution: data.resolution,
      aspectRatio: data.aspectRatio,
      generateAudio: data.generateAudio,
    });
    const patch: Record<string, unknown> = {};
    if (
      JSON.stringify(data.dynamicModelSpec || null) !==
      JSON.stringify(activeDynamicModel)
    ) {
      patch.dynamicModelSpec = activeDynamicModel;
    }
    if (data.managedModelKey !== activeDynamicModel.key) {
      patch.managedModelKey = activeDynamicModel.key;
    }
    if (data.vendorKey !== "new_api") patch.vendorKey = "new_api";
    if (data.platformKey !== "new_api") patch.platformKey = "new_api";
    if (data.channelTier !== "default") patch.channelTier = "default";
    if (data.channelSelectionExplicit !== true) patch.channelSelectionExplicit = true;
    if (defaults.mode !== undefined && data.seedanceMode !== defaults.mode) {
      patch.seedanceMode = defaults.mode;
    }
    if (
      defaults.clipDuration !== undefined &&
      data.clipDuration !== defaults.clipDuration
    ) {
      patch.clipDuration = defaults.clipDuration;
    }
    if (
      defaults.resolution !== undefined &&
      data.resolution !== defaults.resolution
    ) {
      patch.resolution = defaults.resolution;
    }
    if (
      defaults.aspectRatio !== undefined &&
      data.aspectRatio !== defaults.aspectRatio
    ) {
      patch.aspectRatio = defaults.aspectRatio;
    }
    if (
      defaults.generateAudio !== undefined &&
      typeof data.generateAudio !== "boolean"
    ) {
      patch.generateAudio = defaults.generateAudio;
    }
    if (Object.keys(patch).length > 0) {
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", { detail: { id, patch } })
      );
    }
  }, [
    activeDynamicModel,
    data.aspectRatio,
    data.channelSelectionExplicit,
    data.channelTier,
    data.clipDuration,
    data.dynamicModelSpec,
    data.generateAudio,
    data.managedModelKey,
    data.platformKey,
    data.resolution,
    data.seedanceMode,
    data.vendorKey,
    id,
    isDynamicSeedanceModel,
  ]);
  const rawNodeConfigMetadata =
    data.nodeConfigMetadata && typeof data.nodeConfigMetadata === "object"
      ? (data.nodeConfigMetadata as Record<string, any>)
      : {};
  // 对 VOD-capable 画布模型收敛为单一 Tencent VOD 路由；非 VOD 模型保持原配置。
  const nodeConfigMetadata = React.useMemo(
    () => sanitizeVideoManagedRoutes(rawNodeConfigMetadata),
    [rawNodeConfigMetadata]
  );
  const sanitizedVendorKey = React.useMemo(
    () => {
      if (provider === "wan30") return "new_api";
      if (isDynamicSeedanceModel) return "new_api";
      // Seedance 2.5 is currently available only through the official Ark
      // default route. Ignore a stale Tencent/VIP selection from older nodes.
      if (provider === "doubao" && seedanceModel === "seedance-2.5") {
        return "seedance_api";
      }
      const route = getManagedRouteOption(
        nodeConfigMetadata,
        sanitizeVideoVendorKey(data.vendorKey)
      );
      if (route && (route.vendorKey === "tencent_vod" || route.vendorKey === "tengxun")) {
        return route.vendorKey;
      }
      return data.channelSelectionExplicit === true &&
        (data.channelTier === "vip" || data.channelTier === "default")
          ? sanitizeVideoVendorKey(data.vendorKey)
          : undefined;
    },
    [
      data.channelSelectionExplicit,
      data.channelTier,
      data.vendorKey,
      isDynamicSeedanceModel,
      provider,
      seedanceModel,
      nodeConfigMetadata,
    ]
  );
  const managedRoutesMetadata = React.useMemo(
    () => getManagedRoutesMetadata(nodeConfigMetadata),
    [nodeConfigMetadata]
  );
  const visibleManagedRouteOptions = React.useMemo(
    () =>
      isDynamicSeedanceModel
        ? []
        : (managedRoutesMetadata?.vendors ?? []).filter(
            (route) =>
              !(
                provider === "doubao" &&
                seedanceModel === "seedance-2.5" &&
                (route.vendorKey === "tencent_vod" || route.vendorKey === "tengxun")
              )
          ),
    [isDynamicSeedanceModel, managedRoutesMetadata, provider, seedanceModel]
  );
  const selectedManagedRoute = React.useMemo(
    () => getManagedRouteOption(nodeConfigMetadata, sanitizedVendorKey),
    [sanitizedVendorKey, nodeConfigMetadata]
  );
  const vodConfig =
    nodeConfigMetadata.vod && typeof nodeConfigMetadata.vod === "object"
      ? (nodeConfigMetadata.vod as VodCapabilityMetadata)
      : undefined;
  const isVodManagedNode = Boolean(vodConfig);
  const viduModel: ViduModel = normalizeViduModelValue(
    data.viduModel || (provider === "viduq3-pro" ? "q3" : "q2")
  );
  const hailuoMode: HailuoMode =
    data.hailuoMode === "text" || data.hailuoMode === "first_frame" ||
    data.hailuoMode === "start_end" || data.hailuoMode === "reference"
      ? data.hailuoMode
      : "reference";
  const seedance2AccessEnabled = data.seedance2AccessEnabled === true;
  const seedance2AccessResolved = data.seedance2AccessResolved === true;
  const seedance20RestrictedForCurrentUser =
    isSeedanceModel && seedance2AccessResolved && !seedance2AccessEnabled;
  const isSeedance20LockedOption = React.useCallback(
    (value: SeedanceModel): boolean =>
      seedance20RestrictedForCurrentUser && isSeedance20ModelValue(value),
    [seedance20RestrictedForCurrentUser]
  );
  const isSeedance20Model = isNativeSeedanceModel && isSeedance20ModelValue(seedanceModel);
  const seedance20SupportedModes = React.useMemo(
    () => getSeedance20SupportedModes(seedanceModel),
    [seedanceModel]
  );
  const seedanceGenerateAudio =
    isSeedance20Model && typeof data.generateAudio === "boolean"
      ? data.generateAudio
      : isSeedance20Model;
  const inferredSeedanceMode = React.useMemo<SeedanceMode>(() => {
    if (!isSeedanceModel) return "text";
    if (isSeedance20Model) {
      if (
        isSeedance20ModeValue(data.seedanceMode) &&
        seedance20SupportedModes.includes(data.seedanceMode)
      ) {
        return data.seedanceMode;
      }
      const legacyMode = String(data.seedanceMode || "").trim().toLowerCase();
      if (legacyMode === "start_end") return "start_end";
      if (legacyMode === "first_frame") return "first_frame";
      if (legacyMode === "smart_frames" && seedance20SupportedModes.includes("smart_frames")) {
        return "smart_frames";
      }
      return "reference_images";
    }
    const explicitMode = isSeedance15ModeValue(data.seedanceMode)
      ? data.seedanceMode
      : undefined;
    if (explicitMode === "start_end") return "start_end";
    const legacyMode = String(data.seedanceMode || "").trim().toLowerCase();
    if (legacyMode === "start_end" || legacyMode === "first_frame") return "start_end";
    if (legacyMode === "reference_images") return "image";
    if (hasImage2Input) return "start_end";
    if (imageInputCount >= 2) return "start_end";
    if (imageInputCount === 1) return "image";
    if (explicitMode === "image") return "image";
    return "text";
  }, [
    data.seedanceMode,
    hasImage2Input,
    imageInputCount,
    isSeedanceModel,
    isSeedance20Model,
    seedance20SupportedModes,
  ]);
  const seedanceMode: SeedanceMode = inferredSeedanceMode;
  const seedanceModeSpec = React.useMemo(
    () =>
      !isNativeSeedanceModel
        ? null
        : isSeedance20Model
        ? getSeedance20ModeSpec(seedanceMode as Seedance20Mode, seedanceModel)
        : getSeedance15ModeSpec(seedanceMode as Seedance15Mode),
    [isNativeSeedanceModel, isSeedance20Model, seedanceMode, seedanceModel]
  );
  const capabilityModeSpec = React.useMemo(
    () =>
      isHailuoModel
        ? getHailuoModeSpec(hailuoMode, hailuoInputLimits)
        : isDynamicSeedanceModel
        ? dynamicHandleSpec
        : seedanceModeSpec,
    [dynamicHandleSpec, hailuoMode, hailuoInputLimits, isDynamicSeedanceModel, isHailuoModel, seedanceModeSpec]
  );
  const seedanceHandleTopMap = React.useMemo(
    () => (capabilityModeSpec ? getSeedanceHandleTopMap(capabilityModeSpec.visibleHandles) : {}),
    [capabilityModeSpec]
  );
  const klingModel =
    data.klingModel ||
    (provider === "kling-o3" ? "kling-v3-0" : "kling-v2-6");
  const isKlingModel26Or30 =
    klingModel === "kling-v2-6" || klingModel === "kling-v3-0";
  const isUnifiedKlingNode =
    provider === "kling" ||
    provider === "kling-2.6" ||
    (provider === "kling-o3" && isKlingModel26Or30);
  const isKling26Model = isUnifiedKlingNode && isKlingModel26Or30;
  const klingSoundEnabled = React.useMemo(() => {
    if (typeof data.sound === "boolean") return data.sound;
    if (typeof data.sound === "string") {
      const normalized = data.sound.trim().toLowerCase();
      if (normalized === "on" || normalized === "true" || normalized === "yes") return true;
      if (normalized === "off" || normalized === "false" || normalized === "no") return false;
    }
    return true;
  }, [data.sound]);
  const isViduNode = provider === "vidu" || provider === "viduq3-pro";
  const viduRequestSemantics = isViduNode
    ? buildViduRequestSemantics({
        rawViduModel: viduModel,
      hasImage2Input,
      imageCount: imageInputCount,
      hasPrompt: false,
      explicitVideoMode: (data as any).viduMode || (data as any).videoMode,
      })
    : null;
  const normalizedViduModelVariant = viduRequestSemantics?.viduModelVariant;
  const viduModelForPreview = viduRequestSemantics?.viduModel;
  const viduInputMode = React.useMemo<"text" | "first_frame" | "start_end" | "reference">(() => {
    const mode = viduRequestSemantics?.videoMode;
    if (mode === "img2video") return "first_frame";
    if (mode === "start-end2video") return "start_end";
    if (mode === "reference2video") return "reference";
    return "text";
  }, [viduRequestSemantics?.videoMode]);
  const isProMode = ((data as any).mode || "std") === "pro";
  // 当前画布 Kling 全部走腾讯 VOD；2.6/3.0/Omni 都支持首尾帧输入。
  const canUseKlingImage2Input = isUnifiedKlingNode;

  // 动态显隐句柄(如切到 pro 才出现的 image-2)后，必须通知 React Flow 重算句柄坐标，
  // 否则连到新句柄的连线会画到旧/零坐标——在 Edge 上表现为“专业模式 image-2 连线不显示”
  // (Chrome 靠偶发重绘侥幸正常)。signature 变化即触发 updateNodeInternals。
  const updateNodeInternals = useUpdateNodeInternals();
  const visibleHandleSignature = React.useMemo(
    () =>
      [
        isWan30Model ? "wan30-media" : "",
        canUseKlingImage2Input ? "k2" : "",
        isViduNode ? "vidu" : "",
        (isSeedanceModel || isHailuoModel) ? (capabilityModeSpec?.visibleHandles || []).join(",") : "",
        isUnifiedKlingNode &&
        klingModel !== "kling-v2-6" &&
        klingModel !== "kling-v3-0"
          ? "audio"
          : "",
      ].join("|"),
    [
      isWan30Model,
      canUseKlingImage2Input,
      isViduNode,
      isSeedanceModel,
      isHailuoModel,
      capabilityModeSpec,
      isUnifiedKlingNode,
      klingModel,
    ]
  );
  React.useEffect(() => {
    updateNodeInternals(id);
  }, [id, visibleHandleSignature, updateNodeInternals]);
  const previewVideoMode = isWan30Model
    ? hasVideoInput ? "r2v" : hasImageInput || hasImage2Input ? "i2v" : "t2v"
    : isViduNode
    ? viduRequestSemantics?.videoMode
    : isDynamicSeedanceModel
    ? dynamicMode
    : isSeedanceModel
    ? seedanceMode
    : isHailuoModel
    ? hailuoMode
    : undefined;
  const seedance25OmniReferenceTaskType =
    isNativeSeedanceModel
      ? resolveSeedance25OmniReferenceTaskType({
          seedanceModel,
          seedanceMode,
          referenceImageCount: imageInputCount,
          referenceVideoCount: videoInputCount,
          referenceAudioCount: audioInputCount,
        })
      : undefined;
  const providerInfo = isUnifiedKlingNode
    ? PROVIDER_CONFIG.kling
    : PROVIDER_CONFIG[provider] || PROVIDER_CONFIG["kling"];
  const displayTitle = React.useMemo(() => {
    if (isDynamicSeedanceModel) {
      const dynamicTitle =
        activeDynamicModel?.label?.trim() ||
        (typeof data.dynamicNodeTitle === "string" ? data.dynamicNodeTitle.trim() : "") ||
        seedanceModel;
      if (dynamicTitle) {
        return dynamicTitle;
      }
    }
    const zhTitle = typeof data.nodeConfigNameZh === "string" && data.nodeConfigNameZh.trim()
      ? data.nodeConfigNameZh.trim()
      : providerInfo.zh;
    const enTitle = typeof data.nodeConfigNameEn === "string" && data.nodeConfigNameEn.trim()
      ? data.nodeConfigNameEn.trim()
      : providerInfo.name;
    const normalizedZhTitle = stripVideoGenerationSuffix(zhTitle) || providerInfo.zh;
    const normalizedEnTitle = stripVideoGenerationSuffix(enTitle) || providerInfo.name;
    return isZh ? normalizedZhTitle : normalizedEnTitle;
  }, [
    activeDynamicModel?.label,
    data.dynamicNodeTitle,
    data.nodeConfigNameEn,
    data.nodeConfigNameZh,
    isDynamicSeedanceModel,
    isZh,
    providerInfo.name,
    providerInfo.zh,
    seedanceModel,
  ]);
  const supportedModels = React.useMemo(
    () =>
      Array.isArray(nodeConfigMetadata.supportedModels)
        ? Array.from(
            new Set(
              nodeConfigMetadata.supportedModels.map((item: unknown) =>
                provider === "vidu" || provider === "viduq3-pro"
                  ? normalizeViduModelValue(String(item))
                  : String(item).trim()
              )
            )
          )
        : [],
    [nodeConfigMetadata.supportedModels, provider]
  );
  const pricingContext = React.useMemo(() => {
    const context: Record<string, any> = {};
    const duration =
      typeof data.clipDuration === "number" && Number.isFinite(data.clipDuration)
        ? Math.round(data.clipDuration)
        : 5;
    context.duration = duration;
    context.durationSec = duration;
    if (isSeedance20Model) {
      const billing = resolveSeedanceBillingDurations({
        taskType: seedance25OmniReferenceTaskType,
        requestedOutputDurationSec: duration,
        inputVideoDurationSec,
      });
      context.outputDurationSec = billing.outputDurationSec;
      context.inputVideoDurationSec = billing.inputVideoDurationSec;
      context.billingDurationSec = billing.billingDurationSec;
      context.duration = billing.billingDurationSec;
      context.durationSec = billing.billingDurationSec;
    }

    if (typeof data.resolution === "string" && data.resolution.trim()) {
      context.resolution = data.resolution.trim().toUpperCase();
    } else if (provider === "vidu" || provider === "viduq3-pro" || provider === "doubao") {
      context.resolution = "720P";
    }

    if (typeof data.aspectRatio === "string" && data.aspectRatio.trim()) {
      context.aspectRatio = data.aspectRatio.trim();
    } else if (provider === "vidu" || provider === "viduq3-pro") {
      context.aspectRatio = "16:9";
    }

    if (typeof (data as any).mode === "string" && String((data as any).mode).trim()) {
      context.mode = String((data as any).mode).trim().toLowerCase();
    } else if (isUnifiedKlingNode) {
      context.mode = "std";
    }

    if (isUnifiedKlingNode || typeof data.sound !== "undefined") {
      context.sound = klingSoundEnabled;
    }
    if (typeof data.generateAudio !== "undefined") {
      context.generateAudio = Boolean(data.generateAudio);
    }
    if (typeof data.watermark !== "undefined") {
      context.watermark = Boolean(data.watermark);
    }
    if (typeof data.seedanceModel === "string" && data.seedanceModel.trim()) {
      context.seedanceModel = data.seedanceModel.trim().toLowerCase();
    }
    const seed2InputTierRaw =
      typeof (data as any).seed2InputTier === "string"
        ? String((data as any).seed2InputTier).trim().toLowerCase()
        : "";
    if (
      seed2InputTierRaw === "le32k" ||
      seed2InputTierRaw === "gt32k_le128k" ||
      seed2InputTierRaw === "gt128k_le256k"
    ) {
      context.seed2InputTier = seed2InputTierRaw;
    }
    if (viduModelForPreview) {
      context.viduModel = viduModelForPreview;
    }
    if (normalizedViduModelVariant) {
      context.viduModelVariant = normalizedViduModelVariant;
    }
    if (typeof data.klingModel === "string" && data.klingModel.trim()) {
      context.klingModel = data.klingModel.trim().toLowerCase();
    }
    if (isViduNode) context.offPeak = false;
    context.referenceVideo = hasVideoInput;
    context.hasVideoInput = hasVideoInput;
    if (
      typeof (data as any).referenceVideoType === "string" &&
      String((data as any).referenceVideoType).trim()
    ) {
      context.referenceVideoType = String((data as any).referenceVideoType)
        .trim()
        .toLowerCase();
    }
    if (previewVideoMode) {
      context.videoMode = previewVideoMode;
      context.generationMode = previewVideoMode;
    }
    if (typeof data.seedanceMode === "string" && data.seedanceMode.trim()) {
      context.seedanceMode = data.seedanceMode.trim().toLowerCase();
    } else if (isSeedanceModel) {
      context.seedanceMode = seedanceMode;
    }
    if (isViduNode || isSeedanceModel || provider === "kling-o3") {
      context.inputType = hasVideoInput
        ? "video"
        : imageInputCount > 0
        ? audioInputCount > 0 && isSeedanceModel
          ? "image_audio"
          : "image"
        : "text";
    }
    return context;
  }, [
    audioInputCount,
    data.aspectRatio,
    data.clipDuration,
    data.generateAudio,
    hasImage2Input,
    data.klingModel,
    (data as any).offPeak,
    (data as any).referenceVideoType,
    data.resolution,
    data.seedanceMode,
    data.seedanceModel,
    data.sound,
    data.viduModel,
    data.watermark,
    hasVideoInput,
    imageInputCount,
    inputVideoDurationSec,
    isSeedanceModel,
    isSeedance20Model,
    isViduNode,
    normalizedViduModelVariant,
    previewVideoMode,
    seedance25OmniReferenceTaskType,
    seedanceMode,
    provider,
    viduModelForPreview,
    isUnifiedKlingNode,
    klingSoundEnabled,
    (data as any).mode,
  ]);
  const previewRequestParams = React.useMemo(
    () => ({
      ...pricingContext,
      aiProvider:
        data.provider === "wan30" || isDynamicSeedanceModel
          ? "new-api"
          : data.provider,
      managedModelKey: isDynamicSeedanceModel
        ? activeDynamicModel?.key || seedanceModel
        : data.managedModelKey,
      modelKey: isDynamicSeedanceModel
        ? activeDynamicModel?.key || seedanceModel
        : data.managedModelKey,
      // Resolved route is already Tencent-free (sanitized) — never preview/send tencent_vod.
      vendorKey: isDynamicSeedanceModel
        ? "new_api"
        : selectedManagedRoute?.vendorKey ?? sanitizedVendorKey,
      platformKey:
        data.provider === "wan30" || isDynamicSeedanceModel
          ? "new_api"
          : selectedManagedRoute?.platformKey ?? selectedManagedRoute?.vendorKey,
      route: isDynamicSeedanceModel ? undefined : selectedManagedRoute?.route,
      providerChannel: isDynamicSeedanceModel
        ? "new_api"
        : selectedManagedRoute?.platformKey ?? selectedManagedRoute?.vendorKey,
      routedProvider: isDynamicSeedanceModel
        ? "new-api"
        : selectedManagedRoute?.provider || data.provider,
      klingModel: data.klingModel,
      viduModel: viduModelForPreview,
      viduModelVariant: normalizedViduModelVariant,
      seedanceModel: isNativeSeedanceModel ? data.seedanceModel : undefined,
      seed2InputTier: isNativeSeedanceModel ? (data as any).seed2InputTier : undefined,
      // duration/durationSec 由 pricingContext 提供；所有 Seedance 2.x 参考视频任务
      // 都按输入视频总时长 + 实际输出视频时长计费。编辑的实际输出时长跟随输入视频。
      resolution:
        typeof data.resolution === "string" && data.resolution.trim()
          ? isDynamicSeedanceModel
            ? data.resolution.trim()
            : data.resolution.trim().toUpperCase()
          : isDynamicSeedanceModel
          ? resolveDynamicDefaults(activeDynamicModel).resolution
          : undefined,
      aspectRatio:
        seedance25OmniReferenceTaskType === "edit" ||
        seedance25OmniReferenceTaskType === "extend" ||
        (provider === "doubao" &&
          isSeedance25AdaptiveRatioMode({ seedanceModel, seedanceMode }))
          ? "adaptive"
          : data.aspectRatio,
      videoMode: previewVideoMode,
      generationMode: previewVideoMode,
      omniReferenceTaskType: seedance25OmniReferenceTaskType,
      generateAudio: isDynamicSeedanceModel
        ? dynamicAudioSupport.supported
          ? dynamicGenerateAudio
          : undefined
        : data.generateAudio,
      watermark: isNativeSeedanceModel ? data.watermark : undefined,
      offPeak: isViduNode ? false : undefined,
      referenceImageCount: imageInputCount,
      referenceVideoCount:
        isSeedance20Model || isHailuoModel || isDynamicSeedanceModel
          ? videoInputCount
          : hasVideoInput
          ? 1
          : 0,
      audioInputCount,
      referenceVideoType: (data as any).referenceVideoType,
    }),
    [
      activeDynamicModel?.key,
      audioInputCount,
      data.aspectRatio,
      data.clipDuration,
      data.generateAudio,
      data.klingModel,
      data.managedModelKey,
      data.offPeak,
      data.provider,
      data.resolution,
      data.seedanceModel,
      (data as any).seed2InputTier,
      dynamicAudioSupport.supported,
      dynamicGenerateAudio,
      sanitizedVendorKey,
      data.watermark,
      hasVideoInput,
      imageInputCount,
      isDynamicSeedanceModel,
      isHailuoModel,
      isNativeSeedanceModel,
      isSeedance20Model,
      videoInputCount,
      normalizedViduModelVariant,
      pricingContext,
      previewVideoMode,
      provider,
      seedance25OmniReferenceTaskType,
      seedanceMode,
      seedanceModel,
      selectedManagedRoute?.vendorKey,
      selectedManagedRoute?.platformKey,
      selectedManagedRoute?.provider,
      selectedManagedRoute?.route,
      viduModelForPreview,
    ]
  );
  const { credits: backendCredits } = useBackendCreditsPreview({
    serviceType: resolveVideoServiceType(data.provider, data),
    model: resolvePreviewVideoBillingModel(provider, data, normalizedViduModelVariant),
    requestParams: previewRequestParams,
    enabled: !isHailuoModel && !(isDynamicSeedanceModel && dynamicModelOffline),
  });
  const dynamicCatalogCredits = React.useMemo(() => {
    if (!isDynamicSeedanceModel || dynamicModelOffline) return undefined;
    return resolveDynamicCredits(activeDynamicModel, {
      duration: typeof data.clipDuration === "number" ? data.clipDuration : undefined,
      resolution: data.resolution,
      inputVideoDurationSec,
      imageInputCount,
    });
  }, [
    activeDynamicModel,
    data.clipDuration,
    data.resolution,
    dynamicModelOffline,
    imageInputCount,
    inputVideoDurationSec,
    isDynamicSeedanceModel,
  ]);
  const hailuoCatalogCredits = React.useMemo(() => {
    if (!isHailuoModel) return undefined;
    const billing = (hailuoParam("billing")?.metadata || {}) as any;
    const resolution = String(data.resolution || "").toUpperCase();
    const rate = Number(billing.outputAndInputVideoPerSecond?.[resolution]);
    const outputDuration = Number(data.clipDuration);
    if (!Number.isFinite(rate) || !Number.isFinite(outputDuration)) return undefined;
    const freeImages = Number(billing.imageFreeCount || 0);
    const extraImageCredits = Number(billing.extraImageCredits || 0);
    return Math.ceil((outputDuration + inputVideoDurationSec) * rate + Math.max(0, imageInputCount - freeImages) * extraImageCredits);
  }, [data.clipDuration, data.resolution, hailuoParam, imageInputCount, inputVideoDurationSec, isHailuoModel]);
  // The backend preview uses the same quote resolver as the actual deduction.
  // For dynamic new-api models, catalog pricing gives an instant quote from the same new-api source while preview resolves.
  const selectedCredits = isHailuoModel
    ? hailuoCatalogCredits
    : isDynamicSeedanceModel
    ? typeof backendCredits === "number" && backendCredits > 0
      ? backendCredits
      : dynamicCatalogCredits
    : backendCredits;
  const hasRunCredits = typeof selectedCredits === "number" && selectedCredits > 0;
  const showRunCredits = hasRunCredits;
  const vodAspectOptions = React.useMemo(() => {
    if (!Array.isArray(vodConfig?.outputConfig?.aspectRatios)) return [];
    return [
      { label: lt("自动", "Auto"), value: "" },
      ...vodConfig.outputConfig.aspectRatios.map((value) => ({
        label: value,
        value,
      })),
    ];
  }, [lt, vodConfig]);
  const vodDurationOptions = React.useMemo(() => {
    if (!Array.isArray(vodConfig?.outputConfig?.durations)) return [];
    return vodConfig.outputConfig.durations.map((value) => ({
      label: lt(`${value}秒`, `${value}s`),
      value,
    }));
  }, [lt, vodConfig]);
  const vodResolutionOptions = React.useMemo(() => {
    if (!Array.isArray(vodConfig?.outputConfig?.resolutions)) return [];
    return vodConfig.outputConfig.resolutions.map((value) => value.toUpperCase());
  }, [vodConfig]);
  const vodInputModeLabel = React.useMemo(() => {
    if (!Array.isArray(vodConfig?.inputModes) || vodConfig.inputModes.length === 0) return "";
    const labels = vodConfig.inputModes.map((mode) => {
      switch (mode) {
        case "text":
          return lt("鏂囩敓瑙嗛", "Text to video");
        case "image":
          return lt("鍥剧敓瑙嗛", "Image to video");
        case "first_frame":
          return lt("鍥剧敓瑙嗛-棣栧抚", "Image to video - first frame");
        case "start_end":
          return lt("首尾帧", "Start-end");
        case "reference":
          return lt("参考模式", "Reference");
        case "reference_images":
          return lt("多图参考", "Multi-image reference");
        case "smart_frames":
          return lt("鏅鸿兘澶氬抚", "Smart frames");
        case "reference_video":
          return lt("视频参考", "Video reference");
        case "image_audio":
          return lt("鍥剧墖 + 闊抽", "Image + audio");
        case "image_video":
          return lt("鍥剧墖 + 瑙嗛", "Image + video");
        case "video_audio":
          return lt("瑙嗛 + 闊抽", "Video + audio");
        case "image_video_audio":
          return lt("鍥剧墖 + 瑙嗛 + 闊抽", "Image + video + audio");
        default:
          return mode;
      }
    });
    return labels.join(" / ");
  }, [lt, vodConfig]);

  const sanitizeMediaUrl = React.useCallback((url?: string | null) => {
    if (!url || typeof url !== "string") return undefined;
    const trimmed = url.trim();
    if (!trimmed) return undefined;
    const markdownSplit = trimmed.split("](");
    const candidate = markdownSplit.length > 1 ? markdownSplit[0] : trimmed;
    const spaceIdx = candidate.indexOf(" ");
    return spaceIdx > 0 ? candidate.slice(0, spaceIdx) : candidate;
  }, []);

  const sanitizedVideoUrl = React.useMemo(
    () => sanitizeMediaUrl(data.videoUrl),
    [data.videoUrl, sanitizeMediaUrl]
  );

  const sanitizedThumbnail = React.useMemo(
    () => sanitizeMediaUrl(data.thumbnail),
    [data.thumbnail, sanitizeMediaUrl]
  );

  const cacheBustedVideoUrl = React.useMemo(() => {
    if (!sanitizedVideoUrl) return undefined;
    // presigned 链接（含 X-Amz / X-Tos 签名字段）不加 cache-bust，否则签名失效
    const isPresigned =
      /[?&](?:X-Amz|X-Tos)[^=]*=/i.test(sanitizedVideoUrl) ||
      /x-amz-|x-tos-/i.test(sanitizedVideoUrl);
    if (isPresigned) return sanitizedVideoUrl;
    const version = Number(data.videoVersion || 0);
    const separator = sanitizedVideoUrl.includes("?") ? "&" : "?";
    // Stable timestamp: same url+version always gets the same _ts across re-renders
    // and re-mounts, keeping <video key> stable and preventing unnecessary reloads.
    const ts = getStableVideoTimestamp(sanitizedVideoUrl, version);
    return `${sanitizedVideoUrl}${separator}v=${version}&_ts=${ts}`;
  }, [sanitizedVideoUrl, data.videoVersion]);

  const handleMediaError = React.useCallback(() => {
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { thumbnail: undefined, videoUrl: undefined } },
      })
    );
  }, [id]);

  React.useEffect(() => {
    if (!videoRef.current || !sanitizedVideoUrl) return;
    try {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
      videoRef.current.load();
    } catch (error) {
      console.warn(lt("无法重置视频播放器", "Failed to reset video player"), error);
    }
  }, [cacheBustedVideoUrl, lt, sanitizedVideoUrl]);

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video || !sanitizedVideoUrl) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!videoRef.current) return;
        if (entry.isIntersecting) {
          // came back into view — nothing to force-play, let user control
        } else {
          // left viewport — pause to free decoder resources
          if (!videoRef.current.paused) {
            videoRef.current.pause();
          }
        }
      },
      { threshold: 0.01 }
    );

    observer.observe(video);
    return () => observer.disconnect();
  }, [sanitizedVideoUrl]);

  // 鍏ㄥ睆鏃跺己鍒惰缃?object-fit: contain锛岀‘淇濊棰戞寜鍘熸瘮渚嬫樉绀?
  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleFullscreenChange = () => {
      const isFullscreen =
        document.fullscreenElement === video ||
        (document as any).webkitFullscreenElement === video ||
        (document as any).mozFullScreenElement === video ||
        (document as any).msFullscreenElement === video;

      if (isFullscreen) {
        video.style.objectFit = "contain";
        video.style.width = "100%";
        video.style.height = "100%";
        video.style.maxWidth = "100vw";
        video.style.maxHeight = "100vh";
        video.style.background = "#000";
      } else {
        video.style.objectFit = "cover";
        video.style.width = "100%";
        video.style.height = "100%";
        video.style.maxWidth = "";
        video.style.maxHeight = "";
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      document.removeEventListener("mozfullscreenchange", handleFullscreenChange);
      document.removeEventListener("MSFullscreenChange", handleFullscreenChange);
    };
  }, [sanitizedVideoUrl]);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest?.(".video-dropdown")) {
        setModelMenuOpen(false);
        setChannelMenuOpen(false);
        setAspectMenuOpen(false);
        setDurationMenuOpen(false);
      }
    };
    window.addEventListener("click", handleClickOutside);
    return () => {
      window.removeEventListener("click", handleClickOutside);
      if (downloadFeedbackTimer.current) {
        window.clearTimeout(downloadFeedbackTimer.current);
        downloadFeedbackTimer.current = undefined;
      }
    };
  }, []);

  const scheduleFeedbackClear = React.useCallback((delay: number = 3000) => {
    if (downloadFeedbackTimer.current) {
      window.clearTimeout(downloadFeedbackTimer.current);
      downloadFeedbackTimer.current = undefined;
    }
    downloadFeedbackTimer.current = window.setTimeout(() => {
      setDownloadFeedback(null);
      downloadFeedbackTimer.current = undefined;
    }, delay);
  }, []);

  const onRun = React.useCallback(() => data.onRun?.(id), [data, id]);
  const onStop = React.useCallback(() => data.onStop?.(id), [data, id]);
  const onSend = React.useCallback(() => data.onSend?.(id), [data, id]);

  const clipDuration =
    typeof data.clipDuration === "number" ? data.clipDuration : undefined;
  const aspectRatioValue =
    typeof data.aspectRatio === "string" ? data.aspectRatio : "";
  const audioUrls = React.useMemo(
    () => (Array.isArray(data.audioUrls) ? data.audioUrls.filter(Boolean) : []),
    [data.audioUrls]
  );

  // 鏍规嵁渚涘簲鍟嗛厤缃笉鍚岀殑閫夐」
  const getAspectOptions = () => {
    if (provider === "kling" || provider === "kling-2.6") {
      return [
        { label: lt("自动", "Auto"), value: "" },
        { label: lt("横屏 (16:9)", "Landscape (16:9)"), value: "16:9" },
        { label: lt("竖屏 (9:16)", "Portrait (9:16)"), value: "9:16" },
        { label: lt("方形 (1:1)", "Square (1:1)"), value: "1:1" },
      ];
    }
    return [
      { label: lt("自动", "Auto"), value: "" },
      { label: lt("横屏 (16:9)", "Landscape (16:9)"), value: "16:9" },
      { label: lt("竖屏 (9:16)", "Portrait (9:16)"), value: "9:16" },
    ];
  };

  const getDurationOptions = () => {
    if (isWan30Model) return [5, 10, 15, 20, 25, 30].map((value) => ({ label: lt(`${value}秒`, `${value}s`), value }));
    if (provider === "hailuo") {
      const duration = hailuoParam("duration");
      const min = Number(duration?.min);
      const max = Number(duration?.max);
      if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) return [];
      return Array.from({ length: max - min + 1 }, (_, index) => {
        const value = min + index;
        return { label: lt(`${value}秒`, `${value}s`), value };
      });
    }
    if (provider === "kling" || provider === "kling-2.6" || provider === "kling-o3") {
      // Tencent VOD: Kling 3.0/Omni 为 3–15s；视频参考模式上限 10s。
      // Kling 2.6 仍为离散 5/10s。
      if (klingModel === "kling-v3-0" || provider === "kling-o3") {
        const max = provider === "kling-o3" && hasVideoInput ? 10 : 15;
        return Array.from({ length: max - 2 }, (_, i) => {
          const value = i + 3;
          return { label: lt(`${value}秒`, `${value}s`), value };
        });
      }
      return [
        { label: lt("5秒", "5s"), value: 5 },
        { label: lt("10秒", "10s"), value: 10 },
      ];
    }
    if (provider === "vidu" && !isViduQ3FamilyModel(viduModel)) {
      return [
        { label: lt("1秒", "1s"), value: 1 },
        { label: lt("2秒", "2s"), value: 2 },
        { label: lt("3秒", "3s"), value: 3 },
        { label: lt("4秒", "4s"), value: 4 },
        { label: lt("5秒", "5s"), value: 5 },
        { label: lt("6秒", "6s"), value: 6 },
        { label: lt("7秒", "7s"), value: 7 },
        { label: lt("8秒", "8s"), value: 8 },
      ];
    }
    if (provider === "viduq3-pro" || isViduQ3FamilyModel(viduModel)) {
      // viduq3 upstream min is 3s (only viduq3-mix allows 1–2s).
      return [
        { label: lt("3秒", "3s"), value: 3 },
        { label: lt("4秒", "4s"), value: 4 },
        { label: lt("5秒", "5s"), value: 5 },
        { label: lt("6秒", "6s"), value: 6 },
        { label: lt("7秒", "7s"), value: 7 },
        { label: lt("8秒", "8s"), value: 8 },
        { label: lt("9秒", "9s"), value: 9 },
        { label: lt("10秒", "10s"), value: 10 },
        { label: lt("11秒", "11s"), value: 11 },
        { label: lt("12秒", "12s"), value: 12 },
        { label: lt("13秒", "13s"), value: 13 },
        { label: lt("14秒", "14s"), value: 14 },
        { label: lt("15秒", "15s"), value: 15 },
        { label: lt("16秒", "16s"), value: 16 },
      ];
    }
    if (provider === "doubao") {
      const values = isSeedance20Model
        ? [...SEEDANCE20_DOC_DURATIONS]
        // Seedance 1.5-pro: 4–12s per VolcEngine / apimart spec.
        : [4, 5, 6, 7, 8, 9, 10, 11, 12];
      return values.map((value) => ({ label: lt(`${value}秒`, `${value}s`), value }));
    }
    return [];
  };

  const dynamicAspectOptions = React.useMemo(
    () => (isDynamicSeedanceModel ? resolveDynamicAspectOptions(activeDynamicModel) : []),
    [activeDynamicModel, isDynamicSeedanceModel]
  );
  const dynamicResolutionOptionEntries = React.useMemo(
    () => (isDynamicSeedanceModel ? resolveDynamicResolutionOptions(activeDynamicModel) : []),
    [activeDynamicModel, isDynamicSeedanceModel]
  );
  const aspectOptions = React.useMemo(() => {
    if (provider === "wan30") return [{ label: lt("自适应", "Adaptive"), value: "adaptive" }];
    if (provider === "hailuo") {
      return (hailuoParam("size")?.options || []).map((option) => ({ label: option.label, value: String(option.value) }));
    }
    if (isDynamicSeedanceModel) {
      return dynamicAspectOptions;
    }
    if (provider === "doubao" && isSeedance20Model) {
      return [...SEEDANCE20_DOC_ASPECT_RATIOS].map((value) => ({ label: value, value }));
    }
    if (vodAspectOptions.length > 0) {
      return vodAspectOptions;
    }
    if (provider === "vidu" || provider === "viduq3-pro") {
      return [
        { label: lt("自动", "Auto"), value: "" },
        { label: lt("横屏 (16:9)", "Landscape (16:9)"), value: "16:9" },
        { label: lt("竖屏 (9:16)", "Portrait (9:16)"), value: "9:16" },
        { label: lt("竖版 (3:4)", "Vertical (3:4)"), value: "3:4" },
        { label: lt("横版 (4:3)", "Horizontal (4:3)"), value: "4:3" },
        { label: lt("方形 (1:1)", "Square (1:1)"), value: "1:1" },
      ];
    }
    if (provider === "doubao") {
      // Seedance 1.5-pro supports the same 6 ratios as 2.0 (incl 21:9/4:3/3:4).
      const ratios = [...SEEDANCE20_DOC_ASPECT_RATIOS];
      return ratios.map((value) => ({ label: value, value }));
    }
    return getAspectOptions();
  }, [getAspectOptions, hailuoParam, isSeedance20Model, lt, provider, vodAspectOptions]);
  const klingModelOptions = React.useMemo(
    () => [
      { label: "Kling 2.6", value: "kling-v2-6" as const },
      { label: "Kling 3.0", value: "kling-v3-0" as const },
    ],
    []
  );
  const viduModelOptions = React.useMemo(
    () => [
      { label: "Vidu Q2", value: "q2" as const },
      { label: "Vidu Q3", value: "q3" as const },
    ],
    []
  );
  const seedanceModelOptions = React.useMemo(
    () => [
      { label: "Seedance 1.5-Pro", value: "seedance-1.5-pro" as const },
      { label: "Seedance 2.0", value: "seedance-2.0" as const },
      {
        label: "Seedance 2.5",
        value: "seedance-2.5" as const,
      },
      { label: "Seedance 2.0 Fast", value: "seedance-2.0-fast" as const },
    ],
    [lt]
  );
  const hailuoModelOptions = React.useMemo(
    () => (hailuoCatalog?.models || []).map((model) => ({ label: model.label, value: model.value })),
    [hailuoCatalog]
  );
  const seed2ModelOptions = React.useMemo(
    () => [
      { label: "Seed 2.0 Pro", value: "seed-2.0-pro" as const },
      { label: "Seed 2.0 Lite", value: "seed-2.0-lite" as const },
      { label: "Seed 2.0 Mini", value: "seed-2.0-mini" as const },
    ],
    []
  );
  const availableSeedModelOptions = React.useMemo(
    () => (isSeed2FamilyNode ? seed2ModelOptions : seedanceModelOptions),
    [isSeed2FamilyNode, seed2ModelOptions, seedanceModelOptions]
  );
  const filteredKlingModelOptions = React.useMemo(
    () =>
      supportedModels.length > 0
        ? klingModelOptions.filter((opt) => supportedModels.includes(opt.value))
        : klingModelOptions,
    [klingModelOptions, supportedModels]
  );
  const filteredViduModelOptions = React.useMemo(
    () =>
      supportedModels.length > 0
        ? viduModelOptions.filter((opt) =>
            isViduModelOptionSupported(opt.value, supportedModels)
          )
        : viduModelOptions,
    [supportedModels, viduModelOptions]
  );
  const seedanceModelOptionsWithStatus = React.useMemo(
    () => {
      const normalized = new Set(
        supportedModels.map((item) => String(item).trim().toLowerCase())
      );
      // 2.0 与 Seed 2.0 系列属于同一模型族，任一可用时都展示，方便切换。
      if (
        normalized.has("seedance-2.0") ||
        normalized.has("seedance-2.5") ||
        normalized.has("doubao-seedance-2-5") ||
        normalized.has("seed-2.0-pro") ||
        normalized.has("seedance-2.0-pro") ||
        normalized.has("seed-2.0-lite") ||
        normalized.has("seed-2.0-mini") ||
        normalized.has("seedance-2.0-mini") ||
        normalized.has("seedance-2.0-fast")
      ) {
        normalized.add("seedance-2.0");
        normalized.add("seedance-2.5");
        normalized.add("seedance-2.0-fast");
        normalized.add("seed-2.0-pro");
        normalized.add("seed-2.0-lite");
        normalized.add("seed-2.0-mini");
      }
      const nativeOptions = availableSeedModelOptions.map((option) => {
        const disabledByModelConfig =
          supportedModels.length > 0 && !normalized.has(option.value);
        const optionManagedModelKey =
          option.value === "seedance-1.5-pro" ? "seedance-1.5" : "seedance-2.0";
        const consumerPolicy =
          !disabledByModelConfig && managedRoutesMetadata?.modelKey === optionManagedModelKey
            ? resolveManagedRouteConsumerPolicy(
                nodeConfigMetadata,
                sanitizedVendorKey,
                { seedanceModel: option.value }
              )
            : null;
        const disabledByConsumerPolicy =
          consumerPolicy?.availability?.available === false;
        const discountPercent = consumerPolicy?.discount
          ? Math.round(consumerPolicy.discount.multiplier * 100)
          : null;
        return {
          label: option.label,
          value: option.value as SeedanceModel,
          disabledByModelConfig,
          disabledByConsumerPolicy,
          unavailableMessage: disabledByModelConfig
            ? lt("已下线", "Offline")
            : consumerPolicy?.availability?.message,
          discountPercent,
          isDynamicCatalog: false,
        };
      });

      if (isSeed2FamilyNode) {
        return nativeOptions;
      }

      const seenValues = new Set<string>(
        nativeOptions.map((opt) => normalizeSeedanceContainerModel(opt.value).toLowerCase())
      );
      const dynamicOptions: typeof nativeOptions = [];
      for (const model of dynamicCatalogModels) {
        const canonicalValue = normalizeSeedanceContainerModel(model.key || model.value);
        const dedupeKey = canonicalValue.toLowerCase();
        if (!dedupeKey || seenValues.has(dedupeKey)) continue;
        seenValues.add(dedupeKey);
        dynamicOptions.push({
          label: model.label || model.key,
          value: model.key,
          disabledByModelConfig: false,
          disabledByConsumerPolicy: false,
          unavailableMessage: undefined,
          discountPercent: null,
          isDynamicCatalog: true,
        });
      }

      // If a saved node references a dynamic model that is no longer enabled in new-api
      // (or while catalog is still loading), keep it visible with clear status.
      if (isDynamicSeedanceModel) {
        const currentKey = seedanceModel.trim().toLowerCase();
        if (currentKey && !seenValues.has(currentKey)) {
          seenValues.add(currentKey);
          dynamicOptions.push({
            label: activeDynamicModel?.label || seedanceModel,
            value: seedanceModel,
            disabledByModelConfig: dynamicModelOffline,
            disabledByConsumerPolicy: false,
            unavailableMessage: dynamicModelOffline ? lt("已下线", "Offline") : undefined,
            discountPercent: null,
            isDynamicCatalog: true,
          });
        }
      }

      if (isDynamicStandaloneNode) {
        return dynamicOptions;
      }

      return [...nativeOptions, ...dynamicOptions];
    },
    [
      activeDynamicModel?.label,
      availableSeedModelOptions,
      dynamicCatalogModels,
      dynamicModelOffline,
      isDynamicSeedanceModel,
      isDynamicStandaloneNode,
      isSeed2FamilyNode,
      lt,
      managedRoutesMetadata?.modelKey,
      nodeConfigMetadata,
      sanitizedVendorKey,
      seedanceModel,
      supportedModels,
    ]
  );
  const currentSeedanceModelOption = React.useMemo(
    () =>
      seedanceModelOptionsWithStatus.find(
        (option) =>
          option.value === seedanceModel ||
          option.value.toLowerCase() === seedanceModel.toLowerCase()
      ),
    [seedanceModel, seedanceModelOptionsWithStatus]
  );
  const currentSeedanceConsumerPolicy = React.useMemo(
    () =>
      !isNativeSeedanceModel
        ? null
        : resolveManagedRouteConsumerPolicy(
            nodeConfigMetadata,
            sanitizedVendorKey,
            {
              seedanceModel,
              resolution: String(data.resolution || "720P").trim().toUpperCase(),
              duration: Number(data.clipDuration) || 5,
            }
          ),
    [
      data.clipDuration,
      data.resolution,
      isNativeSeedanceModel,
      nodeConfigMetadata,
      sanitizedVendorKey,
      seedanceModel,
    ]
  );
  const seedanceGenerationUnavailableMessage = !isSeedanceModel
    ? undefined
    : isDynamicSeedanceModel
    ? dynamicModelOffline
      ? lt("当前模型已下线", "The selected model is offline")
      : undefined
    : currentSeedanceModelOption?.disabledByModelConfig
    ? lt("当前模型已下线", "The selected model is offline")
    : currentSeedanceModelOption?.disabledByConsumerPolicy
    ? currentSeedanceModelOption.unavailableMessage || lt("当前模型暂未开放", "The selected model is not available yet")
    : currentSeedanceConsumerPolicy?.availability?.available === false
    ? currentSeedanceConsumerPolicy.availability.message || lt("当前规格暂未开放", "The selected specification is not available yet")
    : undefined;
  React.useEffect(() => {
    if (!seedance20RestrictedForCurrentUser || !isSeedance20Model) return;
    const seedance15Option = seedanceModelOptionsWithStatus.find(
      (option) => option.value === "seedance-1.5-pro"
    );
    // 1.5 已被后台单独下线时，不得把受限的 2.x 节点静默改写到一个同样不可用的型号。
    if (!seedance15Option || seedance15Option.disabledByModelConfig) return;
    // Forced fallback to Seedance 1.5-pro: clamp to its 4–12s range.
    const nextDuration =
      clipDuration && clipDuration >= 4 && clipDuration <= 12 ? clipDuration : 5;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: {
          id,
          patch: {
            seedanceModel: "seedance-1.5-pro",
            seedanceMode: "text",
            clipDuration: nextDuration,
          },
        },
      })
    );
  }, [
    clipDuration,
    id,
    isSeedance20Model,
    seedance20RestrictedForCurrentUser,
    seedanceModelOptionsWithStatus,
  ]);
  const durationOptions = React.useMemo(() => {
    if (
      provider === "doubao" &&
      seedanceModel === "seedance-2.5" &&
      seedanceMode === "video_editing" &&
      videoInputCount === 1 &&
      Number.isFinite(inputVideoDurationSec) &&
      inputVideoDurationSec >= 4 &&
      inputVideoDurationSec <= 30
    ) {
      const value = Math.round(inputVideoDurationSec);
      return [{ label: lt(`${value}秒（跟随参考视频）`, `${value}s (input video)`), value }];
    }
    if (provider === "hailuo") return getDurationOptions();
    if (isDynamicSeedanceModel) {
      return resolveDynamicDurationOptions(activeDynamicModel, (value) =>
        lt(`${value}秒`, `${value}s`)
      );
    }
    if (provider === "doubao" && isSeedance20Model) {
      const durationList =
        seedanceModel === "seedance-2.5"
          ? SEEDANCE25_DOC_DURATIONS
          : seedanceModel === "seed-2.0-mini"
          ? SEEDANCE20_DOC_DURATIONS.filter((value) => value <= 10)
          : [...SEEDANCE20_DOC_DURATIONS];
      return durationList.map((value) => ({
        label: lt(`${value}秒`, `${value}s`),
        value,
      }));
    }
    // Vidu Q2/Q3 share one VOD node, but their valid durations differ (Q2: 1–8s,
    // Q3: 3–16s). A single shared vodConfig list can't express both, so use the
    // model-aware getDurationOptions() instead — otherwise a stale DB config (e.g.
    // [1..16]) would offer 1s/2s which viduq3 upstream rejects.
    if (isViduNode) {
      return getDurationOptions();
    }
    // Kling 2.6/3.0 共用一个节点但时长不同（2.6:5/10、3.0:3–15）。与 Vidu 同理，
    // 单一 vodConfig 无法表达两套，改用 model-aware getDurationOptions()，否则切到
    // 3.0 仍会被 vodConfig 的旧 [5,10] 覆盖。
    if (provider === "kling" || provider === "kling-2.6" || provider === "kling-o3") {
      return getDurationOptions();
    }
    return vodDurationOptions.length > 0 ? vodDurationOptions : getDurationOptions();
  }, [activeDynamicModel, getDurationOptions, hailuoParam, inputVideoDurationSec, isDynamicSeedanceModel, isSeedance20Model, isViduNode, lt, provider, seedanceMode, seedanceModel, videoInputCount, vodDurationOptions]);
  const durationOptionValues = React.useMemo(
    () => durationOptions.map((option) => option.value),
    [durationOptions]
  );
  // 时长用进度条（滑块）呈现：当可选值是一段连续整数区间（如 Seedance 4~12 秒）
  // 时，用滑块替代下拉，更直观；离散区间（如 Kling 仅 5/10 秒）仍用下拉。
  const durationSliderRange = React.useMemo(() => {
    const values = durationOptionValues
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b);
    if (values.length < 3) return null;
    const min = values[0];
    const max = values[values.length - 1];
    const isContiguous =
      max - min + 1 === values.length &&
      values.every((value, index) => value === min + index);
    return isContiguous ? { min, max } : null;
  }, [durationOptionValues]);
  const shouldShowAspectSelector =
    isWan30Model ? true :
    isDynamicSeedanceModel
      ? dynamicAspectOptions.length > 0
      : provider === "doubao" &&
        isSeedance25AdaptiveRatioMode({ seedanceModel, seedanceMode })
      ? false
      : isHailuoModel
      ? true
      : isSeedanceModel
      ? true
      : provider === "viduq3-pro"
      ? !hasImageInput
      : provider === "vidu"
      ? true
      // kling 全系(apimart kling-v2-6/v3/v3-omni)各模式均接受 aspect_ratio，
      // 始终展示可选（图生/首尾帧时上游可能用图片实际比例覆盖，属合法行为）。
      : provider === "kling" || provider === "kling-2.6" || provider === "kling-o3"
      ? true
      : !hasImageInput;
  const seedance20ResolutionList = React.useMemo<string[]>(
    () => getSeedance20ResolutionList(seedanceModel),
    [seedanceModel]
  );
  const legacySeedanceResolutionOptions = React.useMemo(() => {
    if (provider !== "doubao" || isVodManagedNode || isDynamicSeedanceModel) return [];
    return isSeedance20Model ? seedance20ResolutionList : [...SEEDANCE15_DOC_RESOLUTIONS];
  }, [isDynamicSeedanceModel, isSeedance20Model, isVodManagedNode, provider, seedance20ResolutionList]);
  const resolutionOptions = React.useMemo(
    () => {
      if (provider === "wan30") return ["480P", "720P", "1080P"];
      if (provider === "hailuo") return (hailuoParam("resolution")?.options || []).map((option) => String(option.value));
      if (isDynamicSeedanceModel) {
        return dynamicResolutionOptionEntries.map((option) => option.value);
      }
      if (provider === "doubao" && isSeedance20Model) {
        if (vodResolutionOptions.length === 0) return seedance20ResolutionList;
        const allowed = new Set(seedance20ResolutionList);
        const filtered = vodResolutionOptions.filter((value) => allowed.has(value));
        return filtered.length > 0 ? filtered : seedance20ResolutionList;
      }
      if (provider === "doubao" && isSeedanceModel) {
        const allowed = new Set<string>(SEEDANCE15_DOC_RESOLUTIONS);
        const filtered = vodResolutionOptions.filter((value) => allowed.has(value));
        return filtered.length > 0 ? filtered : [...SEEDANCE15_DOC_RESOLUTIONS];
      }
      if (provider === "kling" || provider === "kling-2.6" || provider === "kling-o3") {
        return ["720P", "1080P", "2K", "4K"];
      }
      if (provider === "vidu" || provider === "viduq3-pro") {
        return ["720P", "1080P", "2K", "4K"];
      }
      return vodResolutionOptions.length > 0
        ? vodResolutionOptions
        : legacySeedanceResolutionOptions;
    },
    [
      dynamicResolutionOptionEntries,
      isDynamicSeedanceModel,
      isSeedance20Model,
      isSeedanceModel,
      hailuoParam,
      legacySeedanceResolutionOptions,
      provider,
      viduModel,
      seedance20ResolutionList,
      vodResolutionOptions,
    ]
  );
  const viduModelFamily = normalizeViduModelForApi(viduModel);
  const effectiveManagedModelKey =
    provider === "vidu" || provider === "viduq3-pro"
      ? viduModelFamily === "q3"
        ? "vidu-q3"
        : "vidu-q2"
      : managedRoutesMetadata?.modelKey;
  const isViduQ2FamilyModel = viduModelFamily === "q2";
  const isViduQ2ProMode = viduModel === "q2-pro";
  const isCurrentViduQ3FamilyModel = viduModelFamily === "q3";
  const isViduQ3TurboModel = viduModel === "q3-turbo";
  // 下拉只有 q2 / q3 两个选项，所以把所有变体(q2-pro / q3-pro / q3-turbo / q3-mix /
  // q2-turbo 等)统一折叠到家族值，否则像 q3-turbo 这种值在选项里找不到，按钮标签会
  // 回退成默认的 "Vidu Q2"——一个 Q3 节点被错显成 Q2，菜单也无高亮项。
  const viduModelSelectionValue: "q2" | "q3" = viduModelFamily;
  const shouldShowResolutionSelector = resolutionOptions.length > 0;
  React.useEffect(() => {
    if (provider !== "doubao" || !isNativeSeedanceModel) return;
    const currentResolution =
      typeof data.resolution === "string" ? data.resolution.trim().toUpperCase() : "";
    if (!currentResolution || resolutionOptions.includes(currentResolution)) return;
    const fallbackResolution = resolutionOptions.includes("720P")
      ? "720P"
      : resolutionOptions[0];
    if (!fallbackResolution) return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { resolution: fallbackResolution } },
      })
    );
  }, [
    data.resolution,
    id,
    isNativeSeedanceModel,
    provider,
    resolutionOptions,
  ]);
  const shouldShowLegacyViduOptions =
    (provider === "vidu" || provider === "viduq3-pro") && !isVodManagedNode;
  const shouldShowLegacySeedanceOptions =
    provider === "doubao" && isNativeSeedanceModel && !isVodManagedNode && !isSeedance20Model;
  const seedanceConstraintTips = React.useMemo(() => {
    if (!isSeedanceModel) return [] as string[];
    if (isDynamicSeedanceModel) {
      return buildDynamicConstraintTips(activeDynamicModel, dynamicMode, lt);
    }
    if (isSeedance20Model) {
      const resolutionTip =
        seedanceModel === "seedance-2.5"
          ? lt(
              "分辨率/尺寸：480P、720P、1080P、4K；21:9、16:9、4:3、1:1、3:4、9:16",
              "Resolution/ratio: 480P, 720P, 1080P, 4K; 21:9, 16:9, 4:3, 1:1, 3:4, 9:16"
            )
          : seedanceModel === "seedance-2.0"
          ? lt(
              "分辨率/尺寸：480P、720P、1080P、4K；21:9、16:9、4:3、1:1、3:4、9:16",
              "Resolution/ratio: 480P, 720P, 1080P, 4K; 21:9, 16:9, 4:3, 1:1, 3:4, 9:16"
            )
          : seedanceModel === "seedance-2.0-fast" ||
            seedanceModel === "seed-2.0-lite" ||
            seedanceModel === "seed-2.0-mini"
          ? lt(
              "分辨率/尺寸：480P、720P；21:9、16:9、4:3、1:1、3:4、9:16",
              "Resolution/ratio: 480P, 720P; 21:9, 16:9, 4:3, 1:1, 3:4, 9:16"
            )
          : lt(
              "分辨率/尺寸：480P、720P、1080P；21:9、16:9、4:3、1:1、3:4、9:16",
              "Resolution/ratio: 480P, 720P, 1080P; 21:9, 16:9, 4:3, 1:1, 3:4, 9:16"
            );
      return [
        lt("图片大小：单图建议不超过 30MB", "Image size: each image should be <= 30MB"),
        seedanceModel === "seed-2.0-mini"
          ? lt("生成时长：4-10 秒", "Output duration: 4-10s")
          : seedanceModel === "seedance-2.5"
          ? lt("生成时长：4-30 秒", "Output duration: 4-30s")
          : lt("生成时长：4-15 秒", "Output duration: 4-15s"),
        resolutionTip,
        ...(seedanceModel === "seedance-2.5"
          ? [lt(
              "参考素材：图片最多 30 张；视频/音频各最多 10 条（时长由上游校验；支持仅音频）",
              "References: up to 30 images and 10 videos / 10 audios (duration is validated upstream; audio-only supported)"
            )]
          : [lt(
              "参考视频最多 3 条；音频最多 3 条（时长由上游校验）",
              "Video refs <=3; audio refs <=3 (duration is validated upstream)"
            )]),
        ...(seedanceModel === "seed-2.0-mini"
          ? [lt("Mini 暂不支持 Smart Frames 模式", "Mini does not support Smart Frames mode yet")]
          : []),
        lt("在线限流：企业 600 RPM / 个人 80 RPM", "Online RPM: enterprise 600 / individual 80"),
        lt("在线最大并发：企业 10", "Online max concurrency: enterprise 10"),
      ];
    }
    return [
      lt("图片大小：单图建议不超过 30MB", "Image size: each image should be <= 30MB"),
      lt("生成时长：3-10 秒", "Output duration: 3-10s"),
      lt("分辨率/尺寸：720P；16:9、9:16、1:1", "Resolution/ratio: 720P; 16:9, 9:16, 1:1"),
    ];
  }, [
    activeDynamicModel,
    dynamicMode,
    isDynamicSeedanceModel,
    isSeedance20Model,
    isSeedanceModel,
    lt,
    seedanceModel,
  ]);
  const seedanceModeOptions = React.useMemo(
    () =>
      isSeedance20Model
        ? [
            {
              value: "reference_images",
              label: lt("全能参考", "Omni reference"),
              description:
                seedanceModel === "seedance-2.5"
                  ? lt(
                      "参考生成新视频：图≤30、视频≤10、音频≤10；提示词说明各素材用途",
                      "Generate a new video from references: image<=30, video<=10, audio<=10; describe each asset's role"
                    )
                  : lt(
                      "文不限，图≤9，视频≤3，音频≤3（时长由上游校验）",
                      "Text unlimited, image<=9, video<=3, audio<=3 (duration is validated upstream)"
                    ),
            },
            ...(seedanceModel === "seedance-2.5" && videoInputCount === 1
              ? [
                  {
                    value: "video_editing",
                    label: lt("视频编辑", "Video editing"),
                    description: lt(
                      "明确写“修改/替换”对象和保留项；比例与时长自动跟随参考视频",
                      "State what to modify/replace and what to preserve; ratio and duration follow the input"
                    ),
                  },
                  {
                    value: "video_extend",
                    label: lt("视频延长", "Video extension"),
                    description: lt(
                      "明确写“向前/向后延长”及延长内容；比例自动跟随参考视频",
                      "State whether to extend before/after and what to continue; ratio follows the input"
                    ),
                  },
                  {
                    value: "video_reference",
                    label: lt("多模态参考", "Multimodal reference"),
                    description: lt(
                      "说明仅参考原视频的动作、构图或运镜，并生成全新视频",
                      "Use the input only for motion, composition, or camera reference and generate a new video"
                    ),
                  },
                ]
              : []),
            {
              value: "first_frame",
              label: lt("首帧（1图）", "First frame (1 image)"),
              description:
                seedanceModel === "seedance-2.5"
                  ? lt(
                      "仅首帧图 + 提示词；比例自动跟随首帧图",
                      "Single first-frame image with prompt; ratio follows the first frame"
                    )
                  : lt("仅首帧图 + 提示词", "Single first-frame image with prompt"),
            },
            {
              value: "start_end",
              label: lt("首/尾帧（1-2图）", "Frame mode (1-2 images)"),
              description:
                seedanceModel === "seedance-2.5"
                  ? lt(
                      "支持首帧、尾帧、首尾帧（总共1-2张图）；比例自动跟随首帧图",
                      "Supports first/last/start-end frames (1-2 images total); ratio follows the first frame"
                    )
                  : lt(
                      "支持首帧、尾帧、首尾帧（总共1-2张图）",
                      "Supports first/last/start-end frames (1-2 images total)"
                    ),
            },
            {
              value: "smart_frames",
              label: lt("智能多帧（2-10图）", "Smart frames (2-10)"),
              description: lt("2-10 张图片序列智能衔接", "2-10 image sequence transition"),
            },
          ].filter((option) =>
            seedance20SupportedModes.includes(option.value as Seedance20Mode)
          )
        : [
            {
              value: "text",
              label: lt("文生视频", "Text to video"),
              description: lt("支持文本/单图/文+图（最多1张图）", "Text / image / text+image (max 1 image)"),
            },
            {
              value: "image",
              label: lt("图生视频", "Image to video"),
              description: lt("单图输入", "Single image input"),
            },
            {
              value: "start_end",
              label: lt("首尾帧（1~2图）", "Start-end frames (1-2 images)"),
              description: lt("首帧(image) + 尾帧(image-2)，总共 1-2 张图", "Start frame (image) + end frame (image-2), 1-2 images total"),
            },
          ],
    [isSeedance20Model, lt, seedance20SupportedModes, seedanceModel, videoInputCount]
  );

  React.useEffect(() => {
    if (
      provider !== "doubao" ||
      seedanceModel !== "seedance-2.5" ||
      seedanceMode !== "video_editing" ||
      videoInputCount !== 1 ||
      !Number.isFinite(inputVideoDurationSec) ||
      inputVideoDurationSec <= 0
    ) {
      return;
    }
    const nextDuration = Math.round(inputVideoDurationSec);
    if (nextDuration < 4 || nextDuration > 30 || nextDuration === clipDuration) return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { clipDuration: nextDuration } },
      })
    );
  }, [clipDuration, id, inputVideoDurationSec, provider, seedanceMode, seedanceModel, videoInputCount]);

  React.useEffect(() => {
    if (!["video_editing", "video_extend", "video_reference"].includes(seedanceMode)) {
      return;
    }
    if (
      provider === "doubao" &&
      seedanceModel === "seedance-2.5" &&
      videoInputCount === 1
    ) {
      return;
    }
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { seedanceMode: "reference_images" } },
      })
    );
  }, [id, provider, seedanceMode, seedanceModel, videoInputCount]);

  React.useEffect(() => {
    if (!shouldShowAspectSelector) {
      setAspectMenuOpen(false);
    }
  }, [shouldShowAspectSelector]);

  // 将解析后的通道同步到节点，保证预估、保存和实际请求使用同一通道。
  React.useEffect(() => {
    if (isDynamicSeedanceModel) return;
    if (!managedRoutesMetadata || managedRoutesMetadata.vendors.length === 0) return;
    if (!selectedManagedRoute) return;
    const desiredVendor = selectedManagedRoute.vendorKey;
    const desiredPlatform =
      selectedManagedRoute.platformKey || selectedManagedRoute.vendorKey;
    const desiredChannelTier: "default" | "vip" =
      desiredVendor === "tencent_vod" || desiredVendor === "tengxun"
        ? "vip"
        : "default";
    if (
      data.vendorKey === desiredVendor &&
      data.platformKey === desiredPlatform &&
      data.managedModelKey === effectiveManagedModelKey &&
      data.channelTier === desiredChannelTier &&
      typeof data.channelSelectionExplicit === "boolean"
    ) {
      return;
    }

    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: {
          id,
          patch: {
            managedModelKey: effectiveManagedModelKey,
            vendorKey: desiredVendor,
            platformKey: desiredPlatform,
            channelTier: desiredChannelTier,
            channelSelectionExplicit:
              desiredChannelTier === "vip" || data.channelSelectionExplicit === true,
          },
        },
      })
    );
  }, [
    id,
    managedRoutesMetadata,
    selectedManagedRoute,
    data.vendorKey,
    data.platformKey,
    data.managedModelKey,
    data.channelTier,
    data.channelSelectionExplicit,
    effectiveManagedModelKey,
  ]);

  React.useEffect(() => {
    if (!(provider === "vidu" || provider === "viduq3-pro")) return;
    if (filteredViduModelOptions.length === 0) return;
    if (
      filteredViduModelOptions.some((opt) =>
        isViduModelOptionSupported(viduModel, [String(opt.value)])
      )
    ) {
      return;
    }

    const fallbackModel = filteredViduModelOptions[0]?.value;
    if (!fallbackModel) return;

    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: {
          id,
          patch: {
            viduModel: fallbackModel,
            provider:
              normalizeViduModelForApi(fallbackModel) === "q3"
                ? "viduq3-pro"
                : "vidu",
            clipDuration: undefined,
          },
        },
      })
    );
  }, [filteredViduModelOptions, id, provider, viduModel]);

  const handleAspectChange = React.useCallback(
    (value: string) => {
      if (value === aspectRatioValue) return;
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: { id, patch: { aspectRatio: value || undefined } },
        })
      );
    },
    [aspectRatioValue, id]
  );

  const handleDurationChange = React.useCallback(
    (value: number) => {
      if (value === clipDuration) return;
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: { id, patch: { clipDuration: value } },
        })
      );
    },
    [clipDuration, id]
  );

  React.useEffect(() => {
    if (durationOptionValues.length === 0) return;

    const resolveNearestDuration = (target: number) => {
      return durationOptionValues.reduce((best, current) => {
        const currentDelta = Math.abs(current - target);
        const bestDelta = Math.abs(best - target);
        if (currentDelta !== bestDelta) {
          return currentDelta < bestDelta ? current : best;
        }
        return current < best ? current : best;
      }, durationOptionValues[0]);
    };

    const nextDuration =
      typeof clipDuration === "number" && Number.isFinite(clipDuration)
        ? durationOptionValues.includes(clipDuration)
          ? clipDuration
          : resolveNearestDuration(clipDuration)
        : provider === "doubao"
        ? 5
        : undefined;

    if (typeof nextDuration !== "number" || nextDuration === clipDuration) {
      return;
    }

    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { clipDuration: nextDuration } },
      })
    );
  }, [clipDuration, durationOptionValues, id, provider]);

  const handleKlingModelChange = React.useCallback(
    (value: "kling-v2-6" | "kling-v3-0") => {
      if (value === klingModel) return;
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: {
            id,
            patch: {
              klingModel: value,
            },
          },
        })
      );
    },
    [id, klingModel]
  );

  const handleKlingSoundToggle = React.useCallback(() => {
    if (!isKling26Model) return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { sound: !klingSoundEnabled } },
      })
    );
  }, [id, isKling26Model, klingSoundEnabled]);

  const handleViduModelChange = React.useCallback(
    (value: ViduModel) => {
      if (value === viduModel) return;
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: {
            id,
            patch: {
              viduModel: value,
              provider:
                normalizeViduModelForApi(value) === "q3"
                  ? "viduq3-pro"
                  : "vidu",
              clipDuration: undefined,
            },
          },
        })
      );
    },
    [id, viduModel]
  );

  const handleViduQ2ModeChange = React.useCallback(
    (value: "std" | "pro") => {
      const nextModel: ViduModel = value === "pro" ? "q2-pro" : "q2";
      if (nextModel === viduModel) return;
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: {
            id,
            patch: {
              viduModel: nextModel,
              provider: "vidu",
              clipDuration: undefined,
            },
          },
        })
      );
    },
    [id, viduModel]
  );

  const handleViduInputModeChange = React.useCallback(
    (value: "text" | "first_frame" | "start_end" | "reference") => {
      if (value === viduInputMode) return;
      const videoMode =
        value === "text"
          ? "text2video"
          : value === "first_frame"
          ? "img2video"
          : value === "start_end"
          ? "start-end2video"
          : "reference2video";
      setEdges((edges) => {
        let imageCount = 0;
        let image2Count = 0;
        return edges.flatMap((edge) => {
          if (
            edge.target !== id ||
            (edge.targetHandle !== "image" && edge.targetHandle !== "image-2")
          ) {
            return [edge];
          }
          if (value === "text") return [];
          if (value === "first_frame") {
            if (imageCount > 0) return [];
            imageCount += 1;
            return [{ ...edge, targetHandle: "image" }];
          }
          if (value === "start_end") {
            if (edge.targetHandle === "image-2") {
              if (image2Count > 0) return [];
              image2Count += 1;
              return [edge];
            }
            if (imageCount > 0) return [];
            imageCount += 1;
            return [edge];
          }
          if (imageCount >= 7) return [];
          imageCount += 1;
          return [{ ...edge, targetHandle: "image" }];
        });
      });
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: {
            id,
            patch: {
              viduMode: value,
              videoMode,
              // Q3/Q3-Pro are VOD input-mode versions, not a user-facing
              // quality switch. Keep the family value and resolve the concrete
              // version from videoMode at preview/submit time.
              viduModel: isCurrentViduQ3FamilyModel ? "q3" : viduModel,
            },
          },
        })
      );
    },
    [id, isCurrentViduQ3FamilyModel, setEdges, viduInputMode, viduModel]
  );

  const pruneNodeEdgesToHandleSpec = React.useCallback(
    (spec: SeedanceModeSpec) => {
      setEdges((edges) => {
        const targetEdges = edges.filter((edge) => edge.target === id);
        const otherEdges = edges.filter((edge) => edge.target !== id);
        let imageCount = 0;
        let image2Count = 0;
        let videoCount = 0;
        let audioCount = 0;

        const filteredTargetEdges = targetEdges.filter((edge) => {
          switch (edge.targetHandle) {
            case "text":
              return spec.visibleHandles.includes("text");
            case "image":
              if (!spec.visibleHandles.includes("image") || imageCount >= spec.imageHandleMax) {
                return false;
              }
              imageCount += 1;
              return true;
            case "image-2":
              if (!spec.visibleHandles.includes("image-2") || image2Count >= spec.image2HandleMax) {
                return false;
              }
              image2Count += 1;
              return true;
            case "video":
              if (!spec.visibleHandles.includes("video") || videoCount >= spec.videoHandleMax) {
                return false;
              }
              videoCount += 1;
              return true;
            case "audio":
              if (!spec.visibleHandles.includes("audio") || audioCount >= spec.audioHandleMax) {
                return false;
              }
              audioCount += 1;
              return true;
            default:
              return true;
          }
        });

        return [...otherEdges, ...filteredTargetEdges];
      });
    },
    [id, setEdges]
  );

  const handleSeedanceModelChange = React.useCallback(
    (value: SeedanceModel) => {
      if (value === seedanceModel) return;
      const targetOption = seedanceModelOptionsWithStatus.find(
        (option) => option.value === value
      );
      if (
        targetOption?.disabledByModelConfig ||
        targetOption?.disabledByConsumerPolicy
      ) {
        window.dispatchEvent(
          new CustomEvent("toast", {
            detail: {
              type: "info",
              message:
                targetOption.unavailableMessage ||
                lt("当前模型暂不可用", "The selected model is currently unavailable"),
            },
          })
        );
        return;
      }
      const targetDynamicModel = findDynamicCatalogModel(dynamicCatalogModels, value);
      if (targetDynamicModel) {
        const defaults = resolveDynamicDefaults(targetDynamicModel, {
          mode: data.seedanceMode,
          clipDuration,
          resolution: data.resolution,
          aspectRatio: data.aspectRatio,
          generateAudio: data.generateAudio,
        });
        const nextSpec = resolveDynamicModeHandleSpec(targetDynamicModel, defaults.mode);
        const nextLabel = targetDynamicModel.label || targetDynamicModel.key;
        pruneNodeEdgesToHandleSpec(nextSpec);
        window.dispatchEvent(
          new CustomEvent("flow:updateNodeData", {
            detail: {
              id,
              patch: {
                seedanceModel: targetDynamicModel.key,
                seedanceMode: defaults.mode,
                videoMode: defaults.mode,
                clipDuration: defaults.clipDuration,
                duration: defaults.clipDuration,
                resolution: defaults.resolution,
                aspectRatio: defaults.aspectRatio,
                generateAudio: defaults.generateAudio,
                dynamicModelSpec: targetDynamicModel,
                dynamicVideoProvider: "new-api",
                dynamicNodeTitle: nextLabel,
                ...(isDynamicStandaloneNode
                  ? {
                      nodeConfigNameZh: nextLabel,
                      nodeConfigNameEn: nextLabel,
                    }
                  : {}),
                managedModelKey: targetDynamicModel.key,
                vendorKey: "new_api",
                platformKey: "new_api",
                channelTier: "default",
                channelSelectionExplicit: true,
              },
            },
          })
        );
        return;
      }
      if (isSeedance20LockedOption(value)) {
        window.dispatchEvent(
          new CustomEvent("toast", {
            detail: {
              type: "info",
              message: lt(
                "Seedance 2.x / Seed 2.0 系列需开通 VIP 权益或配置对应白名单权益后才可选择",
                "Seedance 2.x / Seed 2.0 series requires VIP access or watermark whitelist access",
              ),
            },
          })
        );
        return;
      }
      const supportedModes = getSeedance20SupportedModes(value);
      const nextMode: SeedanceMode = isSeedance20ModelValue(value)
        ? supportedModes.includes(seedanceMode as Seedance20Mode)
          ? (seedanceMode as Seedance20Mode)
          : "reference_images"
        : "text";
      const nextDuration =
        isSeedance20ModelValue(value)
          ? clipDuration === 3
            ? 4
            : clipDuration &&
              clipDuration >= 4 &&
              clipDuration <= (value === "seed-2.0-mini" ? 10 : value === "seedance-2.5" ? 30 : 15)
            ? clipDuration
            : 5
          : // Seedance 1.5-pro: 4–12s.
          clipDuration && clipDuration >= 4 && clipDuration <= 12
          ? clipDuration
          : 5;
      const currentResolution =
        typeof data.resolution === "string" ? data.resolution.trim().toUpperCase() : "";
      const supportedResolutions = isSeedance20ModelValue(value)
        ? getSeedance20ResolutionList(value)
        : [...SEEDANCE15_DOC_RESOLUTIONS];
      // Switching from a wider-capability model must not retain an unsupported
      // resolution (Fast/Lite/Mini currently expose 480P/720P only).
      const nextResolution =
        currentResolution && !supportedResolutions.includes(currentResolution)
          ? "720P"
          : currentResolution || "720P";
      if (isDynamicSeedanceModel) {
        const nativeSpec = isSeedance20ModelValue(value)
          ? getSeedance20ModeSpec(nextMode as Seedance20Mode, value)
          : getSeedance15ModeSpec(nextMode as Seedance15Mode);
        pruneNodeEdgesToHandleSpec(nativeSpec);
      }
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: {
            id,
            patch: {
              seedanceModel: value,
              seedanceMode: nextMode,
              clipDuration: nextDuration,
              generateAudio:
                isSeedance20ModelValue(value)
                  ? typeof data.generateAudio === "boolean"
                    ? data.generateAudio
                    : true
                  : undefined,
              resolution: nextResolution,
              ...(isDynamicSeedanceModel
                ? {
                    dynamicModelSpec: undefined,
                    dynamicVideoProvider: undefined,
                    dynamicNodeTitle: undefined,
                    managedModelKey: undefined,
                    vendorKey: undefined,
                    platformKey: undefined,
                    channelSelectionExplicit: false,
                  }
                : {}),
            },
          },
        })
      );
    },
    [
      clipDuration,
      data.aspectRatio,
      data.generateAudio,
      data.resolution,
      data.seedanceMode,
      dynamicCatalogModels,
      id,
      isDynamicSeedanceModel,
      isDynamicStandaloneNode,
      isSeedance20LockedOption,
      lt,
      pruneNodeEdgesToHandleSpec,
      seedanceMode,
      seedanceModel,
      seedanceModelOptionsWithStatus,
    ]
  );

  const handleSeedanceAudioToggle = React.useCallback(() => {
    if (isDynamicSeedanceModel) {
      if (!dynamicAudioSupport.supported) return;
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: { id, patch: { generateAudio: !dynamicGenerateAudio } },
        })
      );
      return;
    }
    if (!isSeedance20Model) return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { generateAudio: !seedanceGenerateAudio } },
      })
    );
  }, [
    dynamicAudioSupport.supported,
    dynamicGenerateAudio,
    id,
    isDynamicSeedanceModel,
    isSeedance20Model,
    seedanceGenerateAudio,
  ]);

  const handleHailuoAudioToggle = React.useCallback(() => {
    if (!isHailuoModel) return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { generateAudio: data.generateAudio === false } },
      })
    );
  }, [data.generateAudio, id, isHailuoModel]);

  const handleSeedanceModeChange = React.useCallback(
    (value: SeedanceMode) => {
      if (!isSeedanceModel) return;
      if (isDynamicSeedanceModel) {
        if (value === dynamicMode) return;
        const spec = resolveDynamicModeHandleSpec(activeDynamicModel, String(value));
        pruneNodeEdgesToHandleSpec(spec);
        window.dispatchEvent(
          new CustomEvent("flow:updateNodeData", {
            detail: { id, patch: { seedanceMode: value } },
          })
        );
        return;
      }
      if (value === seedanceMode) return;
      const spec = isSeedance20Model
        ? getSeedance20ModeSpec(value as Seedance20Mode, seedanceModel)
        : getSeedance15ModeSpec(value as Seedance15Mode);

      pruneNodeEdgesToHandleSpec(spec);

      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: { id, patch: { seedanceMode: value } },
        })
      );
    },
    [
      activeDynamicModel,
      dynamicMode,
      id,
      isDynamicSeedanceModel,
      isSeedance20Model,
      isSeedanceModel,
      pruneNodeEdgesToHandleSpec,
      seedanceMode,
      seedanceModel,
    ]
  );

  const handleHailuoModeChange = React.useCallback((value: HailuoMode) => {
    if (!isHailuoModel || value === hailuoMode) return;
    const spec = getHailuoModeSpec(value, hailuoInputLimits);
    setEdges((edges) => {
      const counts: Record<string, number> = { image: 0, "image-2": 0, video: 0, audio: 0 };
      return edges.filter((edge) => {
        if (edge.target !== id) return true;
        const handle = String(edge.targetHandle || "");
        if (handle === "text") return true;
        if (!spec.visibleHandles.includes(handle as any)) return false;
        const limits: Record<string, number> = {
          image: spec.imageHandleMax,
          "image-2": spec.image2HandleMax,
          video: spec.videoHandleMax,
          audio: spec.audioHandleMax,
        };
        counts[handle] = (counts[handle] || 0) + 1;
        return counts[handle] <= (limits[handle] || 0);
      });
    });
    window.dispatchEvent(new CustomEvent("flow:updateNodeData", {
      detail: { id, patch: { hailuoMode: value } },
    }));
  }, [hailuoInputLimits, hailuoMode, id, isHailuoModel, setEdges]);

  const handleManagedRouteChange = React.useCallback(
    (vendorKey: string) => {
      const target = getManagedRouteOption(nodeConfigMetadata, vendorKey);
      if (!target) return;
      const targetPlatform = target.platformKey || target.vendorKey;
      const targetTier: "default" | "vip" =
        target.vendorKey === "tencent_vod" || target.vendorKey === "tengxun"
          ? "vip"
          : "default";
      if (
        target.vendorKey === (data.vendorKey || "").trim() &&
        targetPlatform === (data.platformKey || "").trim() &&
        targetTier === data.channelTier &&
        effectiveManagedModelKey === data.managedModelKey
      ) {
        return;
      }
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: {
            id,
            patch: {
              managedModelKey: effectiveManagedModelKey,
              vendorKey: target.vendorKey,
              platformKey: targetPlatform,
              channelTier: targetTier,
              channelSelectionExplicit: true,
            },
          },
        })
      );
    },
    [
      data.channelTier,
      data.channelSelectionExplicit,
      data.managedModelKey,
      data.platformKey,
      data.vendorKey,
      effectiveManagedModelKey,
      id,
      nodeConfigMetadata,
    ]
  );

  React.useEffect(() => {
    if (!isUnifiedKlingNode) return;
    if (klingModel !== "kling-v2-1") return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { klingModel: "kling-v2-6" } },
      })
    );
  }, [id, isUnifiedKlingNode, klingModel]);

  React.useEffect(() => {
    if (!isKling26Model) return;
    if (typeof data.sound !== "undefined" && data.sound !== null) return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { sound: true } },
      })
    );
  }, [data.sound, id, isKling26Model]);

  React.useEffect(() => {
    if (!isSeedance20Model || typeof data.generateAudio === "boolean") return;
    window.dispatchEvent(
      new CustomEvent("flow:updateNodeData", {
        detail: { id, patch: { generateAudio: true } },
      })
    );
  }, [data.generateAudio, id, isSeedance20Model]);

  const handleRemoveAudioAt = React.useCallback(
    (index: number) => {
      const nextAudioUrls = audioUrls.filter((_, itemIndex) => itemIndex !== index);
      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: { id, patch: { audioUrls: nextAudioUrls } },
        })
      );
      setAudioMessage(null);
      if (audioInputRef.current && nextAudioUrls.length === 0) {
        audioInputRef.current.value = "";
      }
    },
    [audioUrls, id]
  );

  const handleAudioInputChange = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const fileList = event.target.files;
      if (!fileList || fileList.length === 0) return;

      const incomingFiles = Array.from(fileList);
      if (incomingFiles.length + audioUrls.length > 2) {
        const message = lt("最多只能上传 2 个音频文件", "You can upload up to 2 audio files");
        setAudioMessage(message);
        window.dispatchEvent(
          new CustomEvent("toast", {
            detail: { message, type: "warning" },
          })
        );
        event.target.value = "";
        return;
      }

      try {
        setAudioUploading(true);
        setAudioMessage(lt("闊抽涓婁紶涓?..", "Uploading audio..."));
        const uploadedUrls: string[] = [];

        for (const file of incomingFiles) {
          if (!isSupportedAudioFile(file)) {
            throw new Error(
              lt(
                "涓嶆敮鎸佺殑闊抽鏍煎紡锛岃涓婁紶甯歌闊抽鏂囦欢",
                "Unsupported audio format, please upload a common audio file"
              )
            );
          }

          const objectUrl = URL.createObjectURL(file);
          try {
            const duration = await new Promise<number>((resolve, reject) => {
              const audio = document.createElement("audio");
              const timeoutId = window.setTimeout(() => {
                reject(
                  new Error(
                    lt("鏃犳硶璇诲彇闊抽鏃堕暱", "Unable to read audio duration")
                  )
                );
              }, 5000);

              audio.preload = "metadata";
              audio.src = objectUrl;
              audio.addEventListener("loadedmetadata", () => {
                window.clearTimeout(timeoutId);
                resolve(audio.duration || 0);
              });
              audio.addEventListener("error", () => {
                window.clearTimeout(timeoutId);
                reject(
                  new Error(
                    lt("鏃犳硶璇诲彇闊抽鏂囦欢锛岃纭鏍煎紡姝ｇ‘", "Unable to read audio file, please verify the format")
                  )
                );
              });
            });

            if (duration < 2 || duration > 5) {
              throw new Error(
                lt("每个音频文件时长需在 2 到 5 秒之间", "Each audio file must be between 2 and 5 seconds")
              );
            }
          } finally {
            URL.revokeObjectURL(objectUrl);
          }

          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === "string") resolve(reader.result);
              else reject(new Error(lt("鏃犳硶璇诲彇闊抽鏁版嵁", "Unable to read audio data")));
            };
            reader.onerror = () =>
              reject(new Error(lt("鏃犳硶璇诲彇闊抽鏂囦欢", "Unable to read audio file")));
            reader.readAsDataURL(file);
          });

          const uploaded = await uploadAudioToOSS(dataUrl, projectId);
          if (!uploaded) {
            throw new Error(lt("闊抽涓婁紶澶辫触锛岃閲嶈瘯", "Audio upload failed, please retry"));
          }
          uploadedUrls.push(uploaded);
        }

        const nextAudioUrls = [...audioUrls, ...uploadedUrls].slice(0, 2);
        window.dispatchEvent(
          new CustomEvent("flow:updateNodeData", {
            detail: {
              id,
              patch: {
                audioUrls: nextAudioUrls,
                sound: false,
              },
            },
          })
        );
        setAudioMessage(
          lt(
            "宸蹭笂浼犻煶棰戯紝sound 灏嗚嚜鍔ㄦ寜 no 鎻愪氦",
            "Audio uploaded, sound will be submitted as no automatically"
          )
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : lt("闊抽涓婁紶澶辫触锛岃绋嶅悗閲嶈瘯", "Audio upload failed, please retry later");
        setAudioMessage(message);
        window.dispatchEvent(
          new CustomEvent("toast", {
            detail: { message, type: "error" },
          })
        );
      } finally {
        setAudioUploading(false);
        event.target.value = "";
      }
    },
    [audioUrls, id, lt, projectId]
  );

  const aspectLabel = React.useMemo(() => {
    const match = aspectOptions.find((opt) => opt.value === aspectRatioValue);
    return match ? match.label : lt("自动", "Auto");
  }, [aspectOptions, aspectRatioValue, lt]);

  const durationLabel = React.useMemo(() => {
    const match = durationOptions.find((opt) => opt.value === clipDuration);
    if (match) return match.label;
    if (clipDuration) return lt(`${clipDuration}秒`, `${clipDuration}s`);
    return lt("未设置", "Not set");
  }, [clipDuration, durationOptions, lt]);
  const klingModelLabel = React.useMemo(() => {
    const match = filteredKlingModelOptions.find((opt) => opt.value === klingModel);
    return match?.label || "Kling 2.6";
  }, [filteredKlingModelOptions, klingModel]);

  React.useEffect(() => {
    if (!aspectRatioValue) {
      setPreviewAspect("16/9");
      return;
    }
    const [w, h] = aspectRatioValue.split(":");
    if (w && h) {
      setPreviewAspect(`${w}/${h}`);
    }
  }, [aspectRatioValue]);

  const feedbackColors = React.useMemo(() => {
    if (!downloadFeedback) return null;
    if (downloadFeedback.type === "error") {
      return {
        color: "#b91c1c",
        background: "#fef2f2",
        borderColor: "#fecaca",
      };
    }
    if (downloadFeedback.type === "success") {
      return {
        color: "#15803d",
        background: "#ecfdf5",
        borderColor: "#bbf7d0",
      };
    }
    return { color: "#1d4ed8", background: "#eff6ff", borderColor: "#bfdbfe" };
  }, [downloadFeedback]);

  const isDownloadDisabled = !data.videoUrl || isDownloading;
  const historyItems = React.useMemo<VideoHistoryItem[]>(
    () => (Array.isArray(data.history) ? data.history : []),
    [data.history]
  );

  const copyVideoLink = React.useCallback(async (url?: string) => {
    if (!url) {
      alert(lt("\u6ca1\u6709\u53ef\u590d\u5236\u7684\u89c6\u9891\u94fe\u63a5", "No video link to copy"));
      return;
    }
    try {
      // 浼樺厛浣跨敤 Clipboard API
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        alert(lt("\u89c6\u9891\u94fe\u63a5\u5df2\u590d\u5236", "Video link copied"));
        return;
      }
      // 澶囩敤鏂规锛氫娇鐢?execCommand
      const textArea = document.createElement("textarea");
      textArea.value = url;
      textArea.style.position = "fixed";
      textArea.style.left = "-9999px";
      textArea.style.top = "-9999px";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const success = document.execCommand("copy");
      document.body.removeChild(textArea);
      if (success) {
        alert(lt("\u89c6\u9891\u94fe\u63a5\u5df2\u590d\u5236", "Video link copied"));
      } else {
        alert(lt("\u590d\u5236\u5931\u8d25\uff0c\u8bf7\u624b\u52a8\u590d\u5236\uff1a\n", "Copy failed. Please copy manually:\n") + url);
      }
    } catch (error) {
      console.error(lt("\u590d\u5236\u5931\u8d25:", "Copy failed:"), error);
      // 鏈€鍚庣殑澶囩敤鏂规锛氭樉绀洪摼鎺ヨ鐢ㄦ埛鎵嬪姩澶嶅埗
      prompt(lt("\u590d\u5236\u5931\u8d25\uff0c\u8bf7\u624b\u52a8\u590d\u5236\u4ee5\u4e0b\u94fe\u63a5\uff1a", "Copy failed. Please copy this link manually:"), url);
    }
  }, [lt]);

  const triggerDownload = React.useCallback(
    async (url?: string) => {
      if (!url || isDownloading) return;
      if (downloadFeedbackTimer.current) {
        window.clearTimeout(downloadFeedbackTimer.current);
        downloadFeedbackTimer.current = undefined;
      }
      setIsDownloading(true);
      setDownloadFeedback({
        type: "progress",
        message: lt("\u89c6\u9891\u4e0b\u8f7d\u4e2d\uff0c\u8bf7\u7a0d\u7b49...", "Downloading video..."),
      });
      try {
        // 妫€娴嬫槸鍚︿负 OSS URL锛堥樋閲屼簯 OSS 鏀寔 CORS锛屽彲鐩存帴涓嬭浇锛?
        const isOssUrl = url.includes('aliyuncs.com');
        // 闈?OSS URL 闇€瑕佷唬鐞?
        const downloadUrl = isOssUrl ? url : proxifyRemoteAssetUrl(url, { forceProxy: true });
        console.log(`[Video Download] Source URL: ${url}`);
        console.log(`[Video Download] Download URL: ${downloadUrl}, isOSS: ${isOssUrl}`);

        const response = await fetch(downloadUrl, {
          mode: "cors",
          credentials: "omit",
        });
        console.log(`[Video Download] Response: ${response.status}, Content-Type: ${response.headers.get('content-type')}`);

        if (response.ok) {
          const blob = await response.blob();
          console.log(`[Video Download] Blob type: ${blob.type}, size: ${blob.size}`);
          // 纭繚 blob 绫诲瀷姝ｇ‘
          const videoBlob = blob.type.startsWith('video/')
            ? blob
            : new Blob([blob], { type: 'video/mp4' });
          const blobUrl = URL.createObjectURL(videoBlob);
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = `video-${new Date().toISOString().split("T")[0]}.mp4`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 200);
          setDownloadFeedback({
            type: "success",
            message: lt("\u4e0b\u8f7d\u5b8c\u6210", "Download completed"),
          });
          scheduleFeedbackClear(2000);
        } else {
          // 涓嬭浇澶辫触锛屽皾璇曞湪鏂版爣绛鹃〉鎵撳紑
          const link = document.createElement("a");
          link.href = url;
          link.target = "_blank";
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setDownloadFeedback({
            type: "success",
            message: lt("\u5df2\u5728\u65b0\u6807\u7b7e\u9875\u6253\u5f00\u89c6\u9891\u94fe\u63a5", "Opened video link in new tab"),
          });
          scheduleFeedbackClear(3000);
        }
      } catch (error) {
        console.error(lt("\u4e0b\u8f7d\u5931\u8d25:", "Download failed:"), error);
        // 涓嬭浇澶辫触鏃讹紝灏濊瘯鐩存帴鎵撳紑閾炬帴
        window.open(url, "_blank");
        setDownloadFeedback({
          type: "error",
          message: lt("\u4e0b\u8f7d\u5931\u8d25\uff0c\u5df2\u5728\u65b0\u6807\u7b7e\u9875\u6253\u5f00", "Download failed, opened in new tab"),
        });
        scheduleFeedbackClear(4000);
      } finally {
        setIsDownloading(false);
      }
    },
    [isDownloading, lt, scheduleFeedbackClear]
  );

  const handleApplyHistory = React.useCallback(
    (item: VideoHistoryItem) => {
      const patch: Record<string, any> = {
        videoUrl: item.videoUrl,
        thumbnail: item.thumbnail,
        videoVersion: Number(data.videoVersion || 0) + 1,
      };

      if (data.status !== "running") {
        patch.status = "succeeded";
        patch.error = undefined;
      }

      window.dispatchEvent(
        new CustomEvent("flow:updateNodeData", {
          detail: { id, patch },
        })
      );
    },
    [id, data.videoVersion, data.status]
  );

  const formatHistoryTime = React.useCallback((iso: string) => {
    if (!iso) return "-";
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }, []);

  const truncatePrompt = React.useCallback((text: string) => {
    if (!text) return lt("（无提示词）", "(No prompt)");
    return text.length > 80 ? `${text.slice(0, 80)}...` : text;
  }, [lt]);

  const handleMediaPointerDown = (
    event: React.PointerEvent | React.MouseEvent
  ) => {
    event.stopPropagation();
  };

  const handleMediaTouchStart = (event: React.TouchEvent) => {
    event.stopPropagation();
  };

  const handleButtonMouseDown = (event: React.MouseEvent) => {
    event.stopPropagation();
  };

  const renderPreview = () => {
    const commonMediaStyle: React.CSSProperties = {
      width: "100%",
      height: "100%",
      objectFit: "cover",
      borderRadius: 6,
      background: "#000",
    };

    if (sanitizedVideoUrl) {
      const rawSrc = cacheBustedVideoUrl || sanitizedVideoUrl;
      const videoSrc = proxifyRemoteAssetUrl(rawSrc);
      return (
        <video
          key={`${videoSrc}-${data.videoVersion || 0}`}
          ref={videoRef}
          controls
          preload="auto"
          {...(sanitizedThumbnail ? { poster: proxifyRemoteAssetUrl(sanitizedThumbnail) } : {})}
          style={commonMediaStyle}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) {
              setPreviewAspect(`${v.videoWidth}/${v.videoHeight}`);
            }
          }}
          onPointerDownCapture={handleMediaPointerDown}
          onMouseDownCapture={handleMediaPointerDown}
          onTouchStartCapture={handleMediaTouchStart}
          onError={handleMediaError}
        >
          <source src={videoSrc} type='video/mp4' />
          {lt("您的浏览器不支持 video 标签", "Your browser does not support video tag")}
        </video>
      );
    }
    if (sanitizedThumbnail) {
      return (
        <SmartImage
          src={proxifyRemoteAssetUrl(sanitizedThumbnail)}
          alt='video thumbnail'
          style={commonMediaStyle}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              setPreviewAspect(`${img.naturalWidth}/${img.naturalHeight}`);
            }
          }}
          onPointerDownCapture={handleMediaPointerDown}
          onMouseDownCapture={handleMediaPointerDown}
          onTouchStartCapture={handleMediaTouchStart}
          onError={handleMediaError}
        />
      );
    }
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          color: "#94a3b8",
        }}
      >
        <Video size={24} strokeWidth={2} />
        <div style={{ fontSize: 11 }}>{lt("等待生成...", "Waiting...")}</div>
      </div>
    );
  };

  return (
    <div
      className="tanva-asset-node"
      style={{
        width: 280,
        padding: 10,
        background: "#fff",
        border: `1px solid ${borderColor}`,
        borderRadius: 10,
        boxShadow,
        position: "relative",
      }}
    >
      <Handle
        type='target'
        position={Position.Left}
        id='text'
        style={{ top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.text || "32%" : "32%" }}
        onMouseEnter={() => setHover("text-in")}
        onMouseLeave={() => setHover(null)}
      />
      {((isSeedanceModel || isHailuoModel)
        ? capabilityModeSpec?.visibleHandles.includes("image")
        : !isViduNode || viduInputMode !== "text") && (
        <Handle
          type='target'
          position={Position.Left}
          id='image'
          style={{ top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.image || "60%" : "60%" }}
          onMouseEnter={() => setHover("image-in")}
          onMouseLeave={() => setHover(null)}
        />
      )}
      {/* image-2 句柄: Seedance/Vidu 与 Kling(2.6或Pro模式)可见 */}
      {(isWan30Model || ((isSeedanceModel || isHailuoModel) && capabilityModeSpec?.visibleHandles.includes("image-2")) ||
        canUseKlingImage2Input ||
        (isViduNode && viduInputMode === "start_end")) && (
        <Handle
          type='target'
          position={Position.Left}
          id='image-2'
          style={{ top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap["image-2"] || "78%" : "78%" }}
          onMouseEnter={() => setHover("image-2-in")}
          onMouseLeave={() => setHover(null)}
        />
      )}
      {(isWan30Model || ((isSeedanceModel || isHailuoModel) && capabilityModeSpec?.visibleHandles.includes("video"))) && (
        <Handle
          type='target'
          position={Position.Left}
          id='video'
          style={{ top: isWan30Model ? "90%" : seedanceHandleTopMap.video || "78%" }}
          onMouseEnter={() => setHover("video-in")}
          onMouseLeave={() => setHover(null)}
        />
      )}
      {(((isSeedanceModel || isHailuoModel) && capabilityModeSpec?.visibleHandles.includes("audio")) ||
        (isUnifiedKlingNode && klingModel !== "kling-v2-6" && klingModel !== "kling-v3-0")) && (
        <Handle
          type='target'
          position={Position.Left}
          id='audio'
          style={{ top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.audio || "78%" : "78%" }}
          onMouseEnter={() => setHover("audio-in")}
          onMouseLeave={() => setHover(null)}
        />
      )}
      <Handle
        type='source'
        position={Position.Right}
        id='video'
        style={{ top: "76%" }}
        onMouseEnter={() => setHover("video-out")}
        onMouseLeave={() => setHover(null)}
      />
      {hover === "text-in" && (
        <div
          className='flow-tooltip'
          style={{
            left: -8,
            top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.text || "32%" : "32%",
            transform: "translate(-100%, -50%)",
          }}
        >
          prompt
        </div>
      )}
      {hover === "image-in" && (
        <div
          className='flow-tooltip'
          style={{
            left: -8,
            top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.image || "60%" : "60%",
            transform: "translate(-100%, -50%)",
          }}
        >
          {isWan30Model ? lt("图片：单张作首帧，多张作参考（最多 10 张）", "Image: first frame or up to 10 references") : isDynamicSeedanceModel && dynamicHandleSpec
            ? getDynamicHandleLabel("image", dynamicHandleSpec)
            : isSeedanceModel
            ? isSeedance20Model
              ? seedanceMode === "reference_images"
                ? seedanceModel === "seedance-2.5"
                  ? "image (1-30)"
                  : "image (1-9)"
                : seedanceMode === "first_frame"
                ? "image (1)"
                : seedanceMode === "smart_frames"
                ? "image (2-10)"
                : "image (1-2)"
              : seedanceMode === "start_end"
              ? "image (1-2)"
              : "image"
            : isHailuoModel
            ? getHailuoHandleLabel("image", hailuoMode, hailuoInputLimits)
            : isKling26Model
            ? "image (图1)"
            : "image"}
        </div>
      )}
      {hover === "image-2-in" && (
        <div
          className='flow-tooltip'
          style={{
            left: -8,
            top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap["image-2"] || "78%" : "78%",
            transform: "translate(-100%, -50%)",
          }}
        >
          {isWan30Model ? lt("尾帧：须同时连接一张首帧", "End frame: requires one first frame") : "image-2 (图2)"}
        </div>
      )}
      {hover === "video-in" && (
        <div
          className='flow-tooltip'
          style={{
            left: -8,
            top: isWan30Model ? "90%" : (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.video || "78%" : "78%",
            transform: "translate(-100%, -50%)",
          }}
        >
          {isWan30Model ? lt("参考视频：最多 5 段，总长 ≤ 15 秒", "Reference video: up to 5 clips, total ≤ 15s") : isDynamicSeedanceModel && dynamicHandleSpec
            ? getDynamicHandleLabel("video", dynamicHandleSpec)
            : isSeedanceModel
            ? seedanceModel === "seedance-2.5"
              ? "video (1-10; duration validated upstream)"
              : "video (1-3; duration validated upstream)"
            : isHailuoModel
            ? getHailuoHandleLabel("video", hailuoMode, hailuoInputLimits)
            : "video"}
        </div>
      )}
      {hover === "audio-in" && (
        <div
          className='flow-tooltip'
          style={{
            left: -8,
            top: (isSeedanceModel || isHailuoModel) ? seedanceHandleTopMap.audio || "78%" : "78%",
            transform: "translate(-100%, -50%)",
          }}
        >
          {isDynamicSeedanceModel && dynamicHandleSpec
            ? getDynamicHandleLabel("audio", dynamicHandleSpec)
            : isSeedanceModel
            ? seedanceModel === "seedance-2.5"
              ? "audio (1-10; duration validated upstream)"
              : "audio (1-3; duration validated upstream)"
            : isHailuoModel
            ? getHailuoHandleLabel("audio", hailuoMode, hailuoInputLimits)
            : "audio"}
        </div>
      )}
      {hover === "video-out" && (
        <div
          className='flow-tooltip'
          style={{ right: -8, top: "76%", transform: "translate(100%, -50%)" }}
        >
          video
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <div
          style={{
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Video size={18} />
          <span>
            {displayTitle}
          </span>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {/* 鐜╂硶璇存槑鎸夐挳: 浠?Kling 2.6/3.0 鑺傜偣鏄剧ず */}
          {isKling26Model && (
            <button
              className={`tanva-video-header-btn tanva-video-header-help ${showHelp ? "is-active" : "is-inactive"}`}
              onClick={() => setShowHelp(!showHelp)}
              style={{
                fontSize: 12,
                padding: "4px 8px",
                background: showHelp ? "#3b82f6" : "#f3f4f6",
                color: showHelp ? "#fff" : "#6b7280",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
              }}
              title={lt("玩法说明", "Help")}
            >
              <HelpCircle size={14} />
            </button>
          )}
          {data.status === "running" ? (
            <button
              className="tanva-video-header-btn tanva-video-header-stop"
              onClick={onStop}
              onMouseDown={handleButtonMouseDown}
              title={lt("停止并重置，可重新生成", "Stop and reset to regenerate")}
              style={{
                width: 64,
                minWidth: 64,
                padding: "0 10px",
                height: 32,
                borderRadius: 8,
                border: "none",
                background: "#111827",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                fontSize: 12,
                gap: 0,
              }}
            >
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button
              className="tanva-video-header-btn tanva-video-header-run run-btn-with-credit"
              onClick={onRun}
              onMouseDown={handleButtonMouseDown}
              disabled={Boolean(seedanceGenerationUnavailableMessage)}
              title={
                seedanceGenerationUnavailableMessage ||
                (showRunCredits
                  ? `${lt("本次消耗", "Cost")}: ${selectedCredits} ${lt("积分", "credits")}`
                  : lt("运行", "Run"))
              }
              style={{
                width: showRunCredits ? "auto" : 36,
                minWidth: showRunCredits ? 64 : 36,
                padding: showRunCredits ? "0 10px" : undefined,
                height: 32,
                borderRadius: 8,
                border: "none",
                background: seedanceGenerationUnavailableMessage ? "#9ca3af" : "#111827",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: seedanceGenerationUnavailableMessage ? "not-allowed" : "pointer",
                fontSize: 12,
                gap: 0,
              }}
            >
              <span className="run-text-trigger">Run</span>
              {showRunCredits ? (
                <RunCreditBadge credits={selectedCredits} runButton />
              ) : null}
            </button>
          )}
          <button
            className="tanva-video-header-btn tanva-video-header-share"
            onClick={() => copyVideoLink(data.videoUrl)}
            onMouseDown={handleButtonMouseDown}
            title={lt("复制链接", "Copy link")}
            style={{
              width: 36,
              height: 32,
              borderRadius: 8,
              border: "none",
              background: "#111827",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: data.videoUrl ? "pointer" : "not-allowed",
              color: "#fff",
              opacity: data.videoUrl ? 1 : 0.35,
            }}
            disabled={!data.videoUrl}
          >
            <Share2 size={14} />
          </button>
          <button
            className="tanva-video-header-btn tanva-video-header-download"
            onClick={() => triggerDownload(data.videoUrl)}
            onMouseDown={handleButtonMouseDown}
            title={lt("下载视频", "Download video")}
            style={{
              width: 36,
              height: 32,
              borderRadius: 8,
              border: "none",
              background: isDownloadDisabled ? "#e5e7eb" : "#111827",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: isDownloadDisabled ? "not-allowed" : "pointer",
              color: "#fff",
              opacity: isDownloadDisabled ? 0.35 : 1,
            }}
            disabled={isDownloadDisabled}
          >
            {isDownloading ? (
              <span style={{ fontSize: 10, fontWeight: 600, color: "#111827" }}>
                下载中...
              </span>
            ) : (
              <Download size={14} />
            )}
          </button>
        </div>
      </div>

      {isWan30Model && (
        <div style={{ fontSize: 11, color: "#64748b", marginBottom: 8 }}>
          {hasVideoInput ? lt("参考视频生成 / 编辑 · 按提示词处理", "Video reference / editing · follows your prompt")
            : hasImage2Input ? lt("首尾帧生视频", "First and last frame to video")
            : imageInputCount > 1 ? lt("多图参考生视频", "Reference images to video")
            : hasImageInput ? lt("首帧图生视频", "First frame to video")
            : lt("文生视频 · 可连接图片或参考视频", "Text to video · connect images or reference videos")}
        </div>
      )}

      {downloadFeedback && feedbackColors && (
        <div
          style={{
            margin: "2px 0",
            padding: "4px 8px",
            borderRadius: 6,
            fontSize: 11,
            border: `1px solid ${feedbackColors.borderColor}`,
            background: feedbackColors.background,
            color: feedbackColors.color,
          }}
        >
          {downloadFeedback.message}
        </div>
      )}

      {/* 使用说明 */}
      {isKling26Model && showHelp && (
        <div style={{
          fontSize: 11,
          color: "#374151",
          background: "#f0f9ff",
          padding: "8px",
          borderRadius: 6,
          marginBottom: 8,
          border: "1px solid #bfdbfe",
          lineHeight: 1.5,
        }}>
          <div style={{ fontWeight: 600, marginBottom: 4, color: "#1e40af" }}>
            {lt("玩法说明", "Usage Guide")} {klingModel === "kling-v2-6" ? "(Kling 2.6)" : klingModel === "kling-v3-0" ? "(Kling 3.0)" : ""}
          </div>
          {klingModel === "kling-v2-6" ? (
            <>
              <div style={{ marginBottom: 3 }}>
                <strong>{lt("标准模式（Std）", "Standard (Std)")}:</strong>{" "}
                {lt("1 张图生成视频（无音效）", "1 image -> video (no sound)")}
              </div>
              <div style={{ marginBottom: 3 }}>
                <strong>{lt("专业模式（Pro）", "Professional (Pro)")}:</strong>{" "}
                {lt("1 张图生成视频（有音效）", "1 image -> video (with sound)")}
              </div>
              <div style={{ marginBottom: 3 }}>
                <strong>{lt("首尾帧（Pro）", "Start-End (Pro)")}:</strong>{" "}
                {lt("2 张图（首帧+尾帧）生成视频（有音效）", "2 images (start+end) -> video (with sound)")}
              </div>
              <div style={{ color: "#6b7280", fontSize: 10, marginTop: 4 }}>
                提示：
                {lt("Std 仅支持 1 张图，Pro 支持 1-2 张图（首尾帧）", "Tip: Std mode = 1 image, Pro mode = 1 or 2 images (start-end)")}
              </div>
            </>
          ) : (
            <>
              <div style={{ marginBottom: 3 }}>
                <strong>{lt("标准模式（Std）", "Standard (Std)")}:</strong>{" "}
                {lt("1 张图生成视频", "1 image -> video")}
              </div>
              <div style={{ marginBottom: 3 }}>
                <strong>{lt("专业模式（Pro）", "Professional (Pro)")}:</strong>{" "}
                {lt("1 张图生成视频（有音效），2 张图支持首尾帧", "1 image -> video (with sound), 2 images -> start-end")}
              </div>
              <div style={{ color: "#6b7280", fontSize: 10, marginTop: 4 }}>
                提示：{lt("Kling 3.0 已全面升级，推荐优先使用", "Kling 3.0 is fully upgraded, recommended")}{" "}
                <span style={{ color: "#059669", fontWeight: 600 }}>{lt("★ Pro 模式效果更佳", "★ Pro mode recommended")}</span>
              </div>
            </>
          )}
        </div>
      )}

      {isVodManagedNode && (
        <div
          style={{
            display: "none",
            marginBottom: 8,
            padding: "8px 10px",
            borderRadius: 10,
            border: "1px solid #dbeafe",
            background: "#f8fbff",
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: "#1d4ed8" }}>
            {vodConfig?.label || lt("VOD 视频生成节点", "VOD video generation node")}
          </div>
          <div style={{ fontSize: 11, color: "#64748b", marginTop: 4, lineHeight: 1.5 }}>
            {Array.isArray(vodConfig?.outputConfig?.resolutions) && vodConfig.outputConfig.resolutions.length > 0 ? `Resolution: ${vodConfig.outputConfig.resolutions.join("/")}` : null}
            {Array.isArray(vodConfig?.outputConfig?.durations) && vodConfig.outputConfig.durations.length > 0 ? `  |  Duration: ${Math.min(...vodConfig.outputConfig.durations)}-${Math.max(...vodConfig.outputConfig.durations)}s` : null}
          </div>
          {vodInputModeLabel ? (
            <div style={{ fontSize: 11, color: "#475569", marginTop: 4 }}>
              {lt("支持输入", "Supported input")}: {vodInputModeLabel}
            </div>
          ) : null}
          {Array.isArray(vodConfig?.notes) && vodConfig.notes.length > 0 ? (
            <div style={{ fontSize: 11, color: "#475569", marginTop: 4 }}>
              {vodConfig.notes[0]}
            </div>
          ) : null}
        </div>
      )}

      {managedRoutesMetadata && visibleManagedRouteOptions.length > 1 && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("通道", "Channel")}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `repeat(${visibleManagedRouteOptions.length}, minmax(0, 1fr))`,
              gap: 6,
            }}
          >
            {visibleManagedRouteOptions.map((routeOption) => {
              const active = selectedManagedRoute?.vendorKey === routeOption.vendorKey;
              const premium =
                routeOption.vendorKey === "tencent_vod" ||
                routeOption.vendorKey === "tengxun";
              return (
                <button
                  key={routeOption.vendorKey}
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleManagedRouteChange(routeOption.vendorKey);
                  }}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 8,
                    border: active ? "1px solid #2563eb" : "1px solid #e5e7eb",
                    background: active ? "#eff6ff" : "#fff",
                    color: active ? "#1d4ed8" : "#4b5563",
                    fontSize: 11,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {premium
                    ? lt("尊享", "Premium")
                    : lt("普通（Default）", "Default")}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 妯″瀷閫夋嫨 */}
      {(isUnifiedKlingNode || provider === "vidu" || provider === "viduq3-pro" || isSeedanceModel || provider === "hailuo") && (
        <div
          className='video-dropdown'
          style={{ marginBottom: 8, position: "relative" }}
        >
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("模型", "Model")}
          </div>
          <button
            type='button'
            onClick={(event) => {
              event.stopPropagation();
              setAspectMenuOpen(false);
              setDurationMenuOpen(false);
              setModelMenuOpen((open) => !open);
            }}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e5e7eb",
              background: "#fff",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            <span>
              {isUnifiedKlingNode
                ? klingModelLabel
                : provider === "hailuo"
                ? hailuoModelOptions.find((opt) => opt.value === (data.hailuoModel || "h3"))?.label || lt("加载模型规格…", "Loading model spec…")
                : isSeedanceModel
                ? (() => {
                    const option = seedanceModelOptionsWithStatus.find(
                      (item) =>
                        item.value === seedanceModel ||
                        item.value.toLowerCase() === seedanceModel.toLowerCase()
                    );
                    if (!option) return isDynamicSeedanceModel ? activeDynamicModel?.label || seedanceModel : "Seedance 1.5-Pro";
                    if (option.disabledByModelConfig || option.disabledByConsumerPolicy) {
                      return `${option.label} · ${option.unavailableMessage || lt("暂未开放", "Not available yet")}`;
                    }
                    return option.discountPercent
                      ? `${option.label} · ${option.discountPercent / 10} 折`
                      : option.label;
                  })()
                : filteredViduModelOptions.find((opt) => opt.value === viduModelSelectionValue)?.label ||
                  "Vidu Q2"}
            </span>
            <span style={{ fontSize: 16, lineHeight: 1 }}>
              {modelMenuOpen ? "▴" : "▾"}
            </span>
          </button>
          {modelMenuOpen && (
            <div
              className='video-dropdown-menu'
              onClick={(event) => event.stopPropagation()}
              style={{
                position: "absolute",
                zIndex: 20,
                top: "calc(100% + 4px)",
                left: 0,
                right: 0,
                background: "#fff",
                border: "1px solid #e5e7eb",
                borderRadius: 8,
                padding: 8,
                boxShadow: "0 8px 16px rgba(15,23,42,0.08)",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {(isUnifiedKlingNode
                  ? filteredKlingModelOptions
                  : provider === "hailuo"
                  ? hailuoModelOptions
                  : isSeedanceModel
                  ? seedanceModelOptionsWithStatus
                  : filteredViduModelOptions).map((opt) => {
                  const selectedValue = isUnifiedKlingNode
                    ? klingModel
                    : provider === "hailuo"
                    ? data.hailuoModel || "h3"
                    : isSeedanceModel
                    ? seedanceModel
                    : viduModelSelectionValue;
                  const isActive =
                    selectedValue === opt.value ||
                    String(selectedValue).toLowerCase() === String(opt.value).toLowerCase();
                  const isSeedanceLocked =
                    isSeedanceModel &&
                    isSeedance20LockedOption(opt.value as SeedanceModel);
                  const seedanceOptionStatus =
                    isSeedanceModel
                      ? (opt as typeof seedanceModelOptionsWithStatus[number])
                      : undefined;
                  const isSeedanceUnavailable =
                    Boolean(seedanceOptionStatus?.disabledByModelConfig) ||
                    Boolean(seedanceOptionStatus?.disabledByConsumerPolicy);
                  const seedanceUnavailableMessage = seedanceOptionStatus?.unavailableMessage;
                  const seedanceDiscountPercent = seedanceOptionStatus?.discountPercent ?? null;
                  const isModelOptionDisabled = isSeedanceLocked || isSeedanceUnavailable;
                  return (
                    <button
                      key={opt.value}
                      type='button'
                      title={
                        isSeedanceUnavailable
                          ? seedanceUnavailableMessage || lt("当前模型暂不可用", "The selected model is currently unavailable")
                          : isSeedanceLocked
                          ? lt(
                              "需开通 VIP 权益或配置对应白名单权益后才能选择",
                              "Requires VIP access or watermark whitelist access",
                            )
                          : undefined
                      }
                      onClick={() => {
                        if (isModelOptionDisabled) return;
                        if (isUnifiedKlingNode) {
                          handleKlingModelChange(opt.value as "kling-v2-6" | "kling-v3-0");
                        } else if (provider === "hailuo") {
                          const selectedModel = hailuoCatalog?.models.find((model) => model.value === opt.value);
                          window.dispatchEvent(new CustomEvent("flow:updateNodeData", {
                            detail: { id, patch: { hailuoModel: opt.value, managedModelKey: selectedModel?.key } },
                          }));
                        } else if (isSeedanceModel) {
                          handleSeedanceModelChange(opt.value as SeedanceModel);
                        } else {
                          handleViduModelChange(opt.value as ViduModel);
                        }
                        setModelMenuOpen(false);
                      }}
                      style={{
                        padding: "6px 10px",
                        borderRadius: 8,
                        border: `1px solid ${isActive ? "#2563eb" : "#e5e7eb"}`,
                        background: isActive ? "#eff6ff" : "#fff",
                        color: isModelOptionDisabled ? "#9ca3af" : isActive
                          ? "#1d4ed8"
                          : "#111827",
                        fontSize: 12,
                        textAlign: "left",
                        cursor: isModelOptionDisabled ? "not-allowed" : "pointer",
                        opacity: isModelOptionDisabled ? 0.55 : 1,
                      }}
                      disabled={isModelOptionDisabled}
                    >
                      {opt.label}
                      {isSeedanceUnavailable
                        ? ` · ${seedanceUnavailableMessage || lt("暂未开放", "Not available yet")}`
                        : seedanceDiscountPercent
                        ? ` · ${seedanceDiscountPercent / 10} 折`
                        : ""}
                    </button>
                  );
                })}
              </div>
              {provider === "doubao" && !isDynamicStandaloneNode && seedance20RestrictedForCurrentUser ? (
                <div
                  style={{
                    marginTop: 6,
                    paddingTop: 6,
                    borderTop: "1px dashed #e5e7eb",
                    fontSize: 11,
                    color: "#6b7280",
                    lineHeight: 1.45,
                  }}
                >
                  {lt(
                    "提示：Seedance 2.x / Seed 2.0 系列需开通 VIP 权益",
                    "Tip: Seedance 2.x / Seed 2.0 series requires VIP access",
                  )}
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {isHailuoModel && (
        <>
          <div className='video-dropdown' style={{ marginBottom: 8, position: "relative" }}>
            <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>{lt("模式", "Mode")}</div>
            <NodeSelect
              value={hailuoMode}
              options={(hailuoParam("mode")?.options || []).map((option) => ({
                value: String(option.value),
                label: option.label,
              }))}
              onChange={(value) => handleHailuoModeChange(value as HailuoMode)}
              title={lt("选择 Hailuo 模式", "Select Hailuo mode")}
            />
            {hailuoCatalogError && <div style={{ marginTop: 5, color: "#dc2626", fontSize: 11 }}>{hailuoCatalogError}</div>}
          </div>
          <button
            type='button'
            onClick={handleHailuoAudioToggle}
            style={{
              width: "100%",
              marginBottom: 8,
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e5e7eb",
              background: data.generateAudio === false ? "#fff" : "#111827",
              color: data.generateAudio === false ? "#111827" : "#fff",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {lt("生成音频", "Generate audio")}: {data.generateAudio === false ? lt("关闭", "Off") : lt("开启", "On")}
          </button>
        </>
      )}

      {isSeedanceModel && (!isDynamicSeedanceModel || dynamicModeOptions.length > 1) && (
        <div
          className='video-dropdown'
          style={{ marginBottom: 8, position: "relative" }}
        >
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("模式", "Mode")}
          </div>
          <NodeSelect
            value={isDynamicSeedanceModel ? dynamicMode : seedanceMode}
            options={isDynamicSeedanceModel ? dynamicModeOptions : seedanceModeOptions}
            onChange={(value) => handleSeedanceModeChange(value as SeedanceMode)}
            menuLabel={
              isDynamicSeedanceModel
                ? lt(
                    `${activeDynamicModel?.label || seedanceModel} 模式`,
                    `${activeDynamicModel?.label || seedanceModel} modes`
                  )
                : isSeedance20Model
                ? lt("Seedance 2.x 模式", "Seedance 2.x modes")
                : lt("Seedance 1.5 模式", "Seedance 1.5 modes")
            }
            title={
              isDynamicSeedanceModel
                ? lt("选择生成模式", "Select generation mode")
                : isSeedance20Model
                ? lt("选择 Seedance 2.x 模式", "Select Seedance 2.x mode")
                : lt("选择 Seedance 1.5 模式", "Select Seedance 1.5 mode")
            }
          />
          {isDynamicSeedanceModel && dynamicVideoCatalogError && !activeDynamicModel && (
            <div style={{ marginTop: 5, color: "#dc2626", fontSize: 11 }}>
              {dynamicVideoCatalogError}
            </div>
          )}
        </div>
      )}

      {shouldShowAspectSelector && (
        <div
          className='video-dropdown'
          style={{ marginBottom: 8, position: "relative" }}
        >
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("尺寸", "Size")}
          </div>
          <button
            type='button'
            onClick={(event) => {
              event.stopPropagation();
              setModelMenuOpen(false);
              setDurationMenuOpen(false);
              setAspectMenuOpen((open) => !open);
            }}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e5e7eb",
              background: "#fff",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            <span>{aspectLabel}</span>
            <span style={{ fontSize: 16, lineHeight: 1 }}>
              {aspectMenuOpen ? "▴" : "▾"}
            </span>
          </button>
          {aspectMenuOpen && (
            <div
              className='video-dropdown-menu'
              onClick={(event) => event.stopPropagation()}
              style={{
                position: "absolute",
                zIndex: 20,
                top: "calc(100% + 4px)",
                left: 0,
                right: 0,
                background: "#fff",
                border: "1px solid #e5e7eb",
                borderRadius: 8,
                padding: 8,
                boxShadow: "0 8px 16px rgba(15,23,42,0.08)",
              }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {aspectOptions.map((option) => {
                  const isActive = option.value === aspectRatioValue;
                  return (
                    <button
                      key={option.value || "auto"}
                      type='button'
                      onClick={() => {
                        handleAspectChange(option.value);
                        setAspectMenuOpen(false);
                      }}
                      style={{
                        padding: "4px 10px",
                        borderRadius: 999,
                        border: `1px solid ${isActive ? "#2563eb" : "#e5e7eb"}`,
                        background: isActive ? "#2563eb" : "#fff",
                        color: isActive ? "#fff" : "#111827",
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {(!isDynamicSeedanceModel || durationOptions.length > 0) && (
      <div
        className='video-dropdown'
        style={{ marginBottom: 8, position: "relative" }}
      >
        <div
          style={{
            fontSize: 12,
            color: "#6b7280",
            marginBottom: 4,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingRight: 4,
          }}
        >
          <span>{lt("时长", "Duration")}</span>
          {durationSliderRange && (
            <span style={{ color: "#111827", fontWeight: 600 }}>
              {durationLabel}
            </span>
          )}
        </div>
        {durationSliderRange ? (
          <div style={{ padding: "2px 2px 0" }}>
            <input
              className='nodrag nopan'
              type='range'
              min={durationSliderRange.min}
              max={durationSliderRange.max}
              step={1}
              value={
                typeof clipDuration === "number" &&
                clipDuration >= durationSliderRange.min &&
                clipDuration <= durationSliderRange.max
                  ? clipDuration
                  : durationSliderRange.min
              }
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
              onChange={(event) =>
                handleDurationChange(Number(event.target.value))
              }
              style={{
                width: "100%",
                accentColor: "#2563eb",
                cursor: "pointer",
              }}
            />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 10,
                color: "#9ca3af",
                marginTop: 2,
              }}
            >
              <span>{lt(`${durationSliderRange.min}秒`, `${durationSliderRange.min}s`)}</span>
              <span>{lt(`${durationSliderRange.max}秒`, `${durationSliderRange.max}s`)}</span>
            </div>
          </div>
        ) : (
          <button
            type='button'
            onClick={(event) => {
              event.stopPropagation();
              setModelMenuOpen(false);
              setAspectMenuOpen(false);
              setDurationMenuOpen((open) => !open);
            }}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e5e7eb",
              background: "#fff",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            <span>{durationLabel}</span>
            <span style={{ fontSize: 16, lineHeight: 1 }}>
              {durationMenuOpen ? "▴" : "▾"}
            </span>
          </button>
        )}
        {!durationSliderRange && durationMenuOpen && (
          <div
            className='video-dropdown-menu'
            onClick={(event) => event.stopPropagation()}
            style={{
              position: "absolute",
              zIndex: 20,
              top: "calc(100% + 4px)",
              left: 0,
              right: 0,
              background: "#fff",
              border: "1px solid #e5e7eb",
              borderRadius: 8,
              padding: 8,
              boxShadow: "0 8px 16px rgba(15,23,42,0.08)",
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {durationOptions.map((option: any) => {
                const isActive = option.value === clipDuration;
                const isLocked = option.locked;
                return (
                  <button
                    key={option.value}
                    type='button'
                    title={isLocked ? lt("仅管理员可用", "Admin only") : undefined}
                    onClick={() => {
                      if (isLocked) return;
                      handleDurationChange(option.value);
                      setDurationMenuOpen(false);
                    }}
                    disabled={isLocked}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 999,
                      border: `1px solid ${isActive ? "#2563eb" : "#e5e7eb"}`,
                      background: isActive ? "#2563eb" : "#fff",
                      color: isActive
                        ? "#fff"
                        : isLocked
                        ? "#9ca3af"
                        : "#111827",
                      fontSize: 12,
                      cursor: isLocked ? "not-allowed" : "pointer",
                      opacity: isLocked ? 0.6 : 1,
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      )}

      {/* Kling 涓撶敤鍙傛暟锛氭ā寮忛€夋嫨 */}
      {isUnifiedKlingNode && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("模式 / 分辨率", "Mode / Resolution")}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {/* APIMart Kling 无独立分辨率字段，画质由 mode 决定：标准=720P、专业=1080P。
                故模式选择即分辨率选择，按钮标注对应分辨率。 */}
            {[
              { label: lt("标准 720P", "Std 720P"), value: "std" },
              { label: lt("专业 1080P", "Pro 1080P"), value: "pro" },
            ].map((opt) => {
              const isActive = (((data as any).mode || "std") === opt.value);
              return (
                <button
                  key={opt.value}
                  type='button'
                  onClick={() => {
                    const current = (data as any).mode || "std";
                    if (current === opt.value) return;
                    window.dispatchEvent(
                      new CustomEvent("flow:updateNodeData", {
                        detail: { id, patch: { mode: opt.value } },
                      })
                    );
                  }}
                  style={{
                    flex: 1,
                    padding: "6px 10px",
                    borderRadius: 8,
                    border: `1px solid #e5e7eb`,
                    background: isActive ? "#111827" : "#fff",
                    color: isActive ? "#fff" : "#111827",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isKling26Model && (
        <div style={{ marginBottom: 8 }}>
          <button
            type='button'
            onClick={handleKlingSoundToggle}
            style={{
              width: "100%",
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e5e7eb",
              background: klingSoundEnabled ? "#111827" : "#fff",
              color: klingSoundEnabled ? "#fff" : "#111827",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {lt("音频", "Audio")}:{" "}
            {klingSoundEnabled ? lt("开启", "On") : lt("关闭", "Off")}
          </button>
        </div>
      )}

      {(provider === "vidu" || provider === "viduq3-pro") && isViduQ2FamilyModel && (
        <div style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("模式", "Mode")}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {[
              { label: lt("标准", "Standard"), value: "std" as const },
              { label: lt("专业", "Pro"), value: "pro" as const },
            ].map((opt) => {
              const isActive = (isViduQ2ProMode ? "pro" : "std") === opt.value;
              return (
                <button
                  key={opt.value}
                  type='button'
                  onClick={() => handleViduQ2ModeChange(opt.value)}
                  style={{
                    flex: 1,
                    padding: "6px 10px",
                    borderRadius: 8,
                    border: "1px solid #e5e7eb",
                    background: isActive ? "#111827" : "#fff",
                    color: isActive ? "#fff" : "#111827",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {(provider === "vidu" || provider === "viduq3-pro") && !isViduQ3TurboModel && (
          <div style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
              {lt("输入模式", "Input mode")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
              {[
                { label: lt("文生", "Text"), value: "text" as const },
                { label: lt("首帧", "First"), value: "first_frame" as const },
                { label: lt("首尾", "Frames"), value: "start_end" as const },
                { label: lt("参考", "Reference"), value: "reference" as const },
              ].map((opt) => {
                const isActive = viduInputMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type='button'
                    onClick={() => handleViduInputModeChange(opt.value)}
                    style={{
                      padding: "6px 4px",
                      borderRadius: 8,
                      border: "1px solid #e5e7eb",
                      background: isActive ? "#111827" : "#fff",
                      color: isActive ? "#fff" : "#111827",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {false && isKling26Model && (
        <div style={{ marginBottom: 8 }}>
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 4,
                fontSize: 12,
                color: "#6b7280",
              }}
            >
              <span>{lt("闊抽鏂囦欢锛堟渶澶?2 涓級", "Audio files (max 2)")}</span>
              <span>{audioUrls.length}/2</span>
            </div>
            <input
              ref={audioInputRef}
              type='file'
              accept={SUPPORTED_AUDIO_ACCEPT}
              multiple
              onChange={handleAudioInputChange}
              style={{ display: "none" }}
            />
            <button
              type='button'
              onClick={() => audioInputRef.current?.click()}
              disabled={audioUploading || audioUrls.length >= 2}
              style={{
                width: "100%",
                padding: "6px 10px",
                borderRadius: 8,
                border: "1px solid #e5e7eb",
                background: "#fff",
                color: "#111827",
                fontSize: 12,
                cursor:
                  audioUploading || audioUrls.length >= 2 ? "not-allowed" : "pointer",
                opacity: audioUploading || audioUrls.length >= 2 ? 0.6 : 1,
              }}
            >
              {audioUploading
                ? lt("涓婁紶涓?..", "Uploading...")
                : audioUrls.length > 0
                ? lt("缁х画涓婁紶", "Upload more")
                : lt("涓婁紶闊抽", "Upload audio")}
            </button>
            {audioUrls.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
                {audioUrls.map((url, index) => (
                  <div
                    key={`${url}-${index}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "6px 8px",
                      borderRadius: 8,
                      border: "1px solid #e5e7eb",
                      background: "#f8fafc",
                      fontSize: 11,
                    }}
                  >
                    <span style={{ color: "#334155" }}>
                      {lt("闊抽", "Audio")} {index + 1}
                    </span>
                    <button
                      type='button'
                      onClick={() => handleRemoveAudioAt(index)}
                      style={{
                        padding: "2px 6px",
                        borderRadius: 6,
                        border: "1px solid #cbd5e1",
                        background: "#fff",
                        fontSize: 11,
                        cursor: "pointer",
                      }}
                    >
                      {lt("绉婚櫎", "Remove")}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {audioMessage && (
              <div
                style={{
                  marginTop: 6,
                  padding: "6px 8px",
                  borderRadius: 6,
                  border: "1px solid #e5e7eb",
                  background: "#f8fafc",
                  color: "#475569",
                  fontSize: 11,
                }}
              >
                {audioMessage}
              </div>
            )}
          </div>
        </div>
      )}

      {shouldShowResolutionSelector && (
        <div
          className='video-dropdown'
          style={{ marginBottom: 8, position: "relative" }}
        >
          <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
            {lt("分辨率", "Resolution")}
          </div>
          <NodeSelect
            value={
              isDynamicSeedanceModel
                ? dynamicResolutionOptionEntries.find(
                    (opt) =>
                      opt.value.toLowerCase() ===
                      String(data.resolution || "").trim().toLowerCase()
                  )?.value ||
                  dynamicResolutionOptionEntries[0]?.value ||
                  ""
                : String(data.resolution || resolutionOptions[0] || "720P").toUpperCase()
            }
            options={
              isDynamicSeedanceModel
                ? dynamicResolutionOptionEntries.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))
                : resolutionOptions.map((option) => {
                    const normalizedOption = String(option).toUpperCase();
                    const consumerPolicy = resolveManagedRouteConsumerPolicy(
                      nodeConfigMetadata,
                      sanitizedVendorKey,
                      {
                        seedanceModel,
                        resolution: normalizedOption,
                        duration: Number(data.clipDuration) || 5,
                      }
                    );
                    const unavailable = consumerPolicy?.availability?.available === false;
                    const discountPercent = consumerPolicy?.discount
                      ? Math.round(consumerPolicy.discount.multiplier * 100)
                      : null;
                    return {
                      value: normalizedOption,
                      label: unavailable
                        ? `${normalizedOption} · ${consumerPolicy?.availability?.message || lt("暂未开放", "Not available yet")}`
                        : discountPercent
                        ? `${normalizedOption} · ${discountPercent / 10} 折`
                        : normalizedOption,
                      description: unavailable
                        ? consumerPolicy?.availability?.message || lt("暂未开放", "Not available yet")
                        : consumerPolicy?.discount?.label,
                      disabled: unavailable,
                    };
                  })
            }
            onChange={(value) =>
              window.dispatchEvent(
                new CustomEvent("flow:updateNodeData", {
                  detail: { id, patch: { resolution: value } },
                })
              )
            }
            menuLabel={lt("分辨率", "Resolution")}
            title={lt("选择分辨率", "Select resolution")}
          />
        </div>
      )}

      {/* Vidu 鏃ч摼璺笓鐢ㄥ弬鏁?*/}
      {shouldShowLegacyViduOptions && (
        <>
          <div
            className='video-dropdown'
            style={{ marginBottom: 8, position: "relative" }}
          >
            <div style={{ fontSize: 12, color: "#6b7280", marginBottom: 4 }}>
              {lt("分辨率", "Resolution")}
            </div>
            <NodeSelect
              value={(data as any).resolution || "720p"}
              options={["540p", "720p", "1080p"].map((option) => ({
                value: option,
                label: option,
              }))}
              onChange={(value) =>
                window.dispatchEvent(
                  new CustomEvent("flow:updateNodeData", {
                    detail: {
                      id,
                      patch: { resolution: value },
                    },
                  })
                )
              }
              menuLabel={lt("分辨率", "Resolution")}
              title={lt("选择分辨率", "Select resolution")}
            />
          </div>
          {isViduQ2FamilyModel && !isViduQ2ProMode && (
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            <button
              type='button'
              onClick={() => {
                const currentStyle = (data as any).style || "general";
                window.dispatchEvent(
                  new CustomEvent("flow:updateNodeData", {
                    detail: {
                      id,
                      patch: {
                        style: currentStyle === "general" ? "anime" : "general",
                      },
                    },
                  })
                );
              }}
              style={{
                flex: 1,
                padding: "6px 10px",
                borderRadius: 8,
                border: `1px solid #e5e7eb`,
                background:
                  (data as any).style === "anime" ? "#111827" : "#fff",
                color: (data as any).style === "anime" ? "#fff" : "#111827",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              {lt("椋庢牸", "Style")}: {(data as any).style === "anime" ? lt("鍔ㄦ极", "Anime") : lt("閫氱敤", "General")}
            </button>
            </div>
          )}
        </>
      )}

      {/* Seedance 鏃ч摼璺笓鐢ㄥ弬鏁?*/}
      {shouldShowLegacySeedanceOptions && (
        <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <button
            type='button'
            onClick={() => {
              const currentCamerafixed = (data as any).camerafixed ?? false;
              window.dispatchEvent(
                new CustomEvent("flow:updateNodeData", {
                  detail: { id, patch: { camerafixed: !currentCamerafixed } },
                })
              );
            }}
            style={{
              flex: 1,
              padding: "6px 10px",
              borderRadius: 8,
              border: `1px solid #e5e7eb`,
              background: (data as any).camerafixed ? "#111827" : "#fff",
              color: (data as any).camerafixed ? "#fff" : "#111827",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {lt("闀滃ご", "Camera")}: {(data as any).camerafixed ? lt("鍥哄畾", "Fixed") : lt("杩愬姩", "Dynamic")}
          </button>
          <button
            type='button'
            onClick={() => {
              const currentWatermark = (data as any).watermark ?? false;
              window.dispatchEvent(
                new CustomEvent("flow:updateNodeData", {
                  detail: { id, patch: { watermark: !currentWatermark } },
                })
              );
            }}
            style={{
              flex: 1,
              padding: "6px 10px",
              borderRadius: 8,
              border: `1px solid #e5e7eb`,
              background: (data as any).watermark ? "#111827" : "#fff",
              color: (data as any).watermark ? "#fff" : "#111827",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {lt("关闭", "Off")}
          </button>
        </div>
      )}

      {(isSeedance20Model || (isDynamicSeedanceModel && dynamicAudioSupport.supported)) && (
        <div style={{ marginBottom: 8 }}>
          <button
            type='button'
            onClick={handleSeedanceAudioToggle}
            style={{
              width: "100%",
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid #e5e7eb",
              background: (isDynamicSeedanceModel ? dynamicGenerateAudio : seedanceGenerateAudio)
                ? "#111827"
                : "#fff",
              color: (isDynamicSeedanceModel ? dynamicGenerateAudio : seedanceGenerateAudio)
                ? "#fff"
                : "#111827",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {lt("音频", "Audio")}:{" "}
            {(isDynamicSeedanceModel ? dynamicGenerateAudio : seedanceGenerateAudio)
              ? lt("开启", "On")
              : lt("关闭", "Off")}
          </button>
        </div>
      )}

      {isSeedanceModel && (seedanceConstraintTips.length > 0 || (isDynamicSeedanceModel && showRunCredits)) && (
        <div
          style={{
            marginBottom: 8,
            padding: "6px 8px",
            borderRadius: 8,
            border: "1px solid #e2e8f0",
            background: "#f8fafc",
            color: "#475569",
            fontSize: 11,
            lineHeight: 1.45,
          }}
        >
          {isDynamicSeedanceModel && showRunCredits && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: seedanceConstraintTips.length > 0 ? 4 : 0,
                paddingBottom: seedanceConstraintTips.length > 0 ? 4 : 0,
                borderBottom: seedanceConstraintTips.length > 0 ? "1px dashed #e2e8f0" : "none",
                color: "#0f172a",
                fontWeight: 600,
              }}
            >
              <span>{lt("预计消耗", "Estimated cost")}</span>
              <span style={{ color: "#d97706" }}>
                {selectedCredits} {lt("积分", "credits")}
              </span>
            </div>
          )}
          {seedanceConstraintTips.map((tip, index) => (
            <div key={`${tip}-${index}`}>• {tip}</div>
          ))}
        </div>
      )}

      <div
        className="tanva-flow-node-asset"
        style={{
          width: "100%",
          aspectRatio: previewAspect,
          minHeight: 140,
          background: "#f8fafc",
          borderRadius: 6,
          border: "1px solid #eef0f2",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        {renderPreview()}
      </div>

      <GenerationProgressBar
        status={data.status || "idle"}
        startedAt={data.progressStartedAt}
        runKey={id}
      />

      {historyItems.length > 0 && (
        <div
          className="tanva-video-history"
          style={{
            marginTop: 8,
            padding: "8px 10px",
            borderRadius: 8,
            border: "1px solid #e2e8f0",
            background: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }}
            onClick={() => setShowHistory(!showHistory)}
          >
            <span style={{ fontSize: 12, fontWeight: 600, color: "#0f172a" }}>{lt("历史记录", "History")}</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 11, color: "#94a3b8" }}>{historyItems.length} {lt("条", "items")}</span>
              <span style={{ fontSize: 14, color: "#64748b" }}>{showHistory ? "▴" : "▾"}</span>
            </div>
          </div>
          {showHistory && historyItems.map((item, index) => {
            const isActive = item.videoUrl === data.videoUrl;
            // 浣跨敤缁勫悎 key 纭繚鍞竴鎬э細id + index
            const uniqueKey = `${item.id}-${index}`;

            // 浠?URL 涓彁鍙栬棰?ID 浣滀负鍞竴鏍囪瘑
            const videoId = item.videoUrl?.split('/').pop()?.split('?')[0]?.slice(-12) || '';

            return (
              <div
                className="tanva-video-history-item"
                key={uniqueKey}
                style={{
                  borderRadius: 6,
                  border: "1px solid " + (isActive ? "#c7d2fe" : "#e2e8f0"),
                  background: isActive ? "#eef2ff" : "#fff",
                  padding: "6px 8px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: 11,
                    color: "#475569",
                  }}
                >
                  <span>
                    #{index + 1} 路 {formatHistoryTime(item.createdAt)}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {videoId && (
                      <span
                        style={{
                          fontSize: 9,
                          color: "#94a3b8",
                          fontFamily: "monospace",
                        }}
                        title={`${lt("视频ID", "Video ID")}: ${videoId}`}
                      >
                        {videoId}
                      </span>
                    )}
                    {isActive && (
                      <span
                        style={{
                          fontSize: 10,
                          color: "#1d4ed8",
                          fontWeight: 600,
                        }}
                      >
                        {lt("当前", "Current")}
                      </span>
                    )}
                  </div>
                </div>
                {typeof item.elapsedSeconds === "number" && (
                  <div style={{ fontSize: 11, color: "#475569" }}>
                    {lt("耗时", "Elapsed")} {item.elapsedSeconds}s
                  </div>
                )}
                <div style={{ fontSize: 11, color: "#0f172a" }}>
                  {truncatePrompt(item.prompt)}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {!isActive && (
                    <button
                      type='button'
                      onClick={() => handleApplyHistory(item)}
                      style={{
                        padding: "4px 8px",
                        borderRadius: 6,
                        border: "1px solid #94a3b8",
                        background: "#fff",
                        fontSize: 11,
                        cursor: "pointer",
                      }}
                    >
                      {lt("设为当前", "Set current")}
                    </button>
                  )}
                  <button
                    type='button'
                    onClick={() => copyVideoLink(item.videoUrl)}
                    style={{
                      padding: "4px 8px",
                      borderRadius: 6,
                      border: "1px solid #94a3b8",
                      background: "#fff",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    {lt("复制链接", "Copy link")}
                  </button>
                  <button
                    type='button'
                    onClick={() => triggerDownload(item.videoUrl)}
                    style={{
                      padding: "4px 8px",
                      borderRadius: 6,
                      border: "1px solid #94a3b8",
                      background: "#fff",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    {lt("\u4e0b\u8f7d", "Download")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {data.error && (
        <div
          style={{
            marginTop: 6,
            padding: "6px 8px",
            background: "#fef2f2",
            border: "1px solid #fecdd3",
            borderRadius: 6,
            color: "#b91c1c",
            fontSize: 12,
            display: "flex",
            gap: 6,
            alignItems: "center",
          }}
        >
          <AlertTriangle size={14} />
          <span>{data.error}</span>
        </div>
      )}

      {data.fallbackMessage && (
        <div
          style={{
            marginTop: 6,
            padding: "6px 8px",
            background: "#fefce8",
            border: "1px solid #fde047",
            borderRadius: 6,
            fontSize: 11,
            color: "#854d0e",
            display: "flex",
            gap: 6,
            alignItems: "center",
          }}
        >
          <span>鈩癸笍</span>
          <span>{data.fallbackMessage}</span>
        </div>
      )}
    </div>
  );
}

export default React.memo(GenericVideoNodeInner);
