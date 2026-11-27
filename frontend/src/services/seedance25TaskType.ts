export type Seedance25OmniReferenceTaskType =
  | "auto"
  | "reference"
  | "edit"
  | "extend";

const SEEDANCE25_ALIASES = new Set([
  "seedance-2.5",
  "seedance-2-5",
  "doubao-seedance-2-5",
  "doubao-seedance-2-5-260628",
  "doubao-seedance-2.5",
  "2.5",
]);

const SEEDANCE25_ADAPTIVE_RATIO_MODES = new Set([
  "video_editing",
  "video_extend",
  "first_frame",
  "start_end",
  "start-end",
  "last_frame",
  "frame",
]);

export const isSeedance25Model = (seedanceModel: unknown): boolean => {
  const model = typeof seedanceModel === "string"
    ? seedanceModel.trim().toLowerCase()
    : "";
  return SEEDANCE25_ALIASES.has(model) || model.startsWith("doubao-seedance-2-5-");
};

export const isSeedance25AdaptiveRatioMode = (input: {
  seedanceModel: unknown;
  seedanceMode: unknown;
}): boolean => {
  if (!isSeedance25Model(input.seedanceModel)) return false;
  const mode = typeof input.seedanceMode === "string"
    ? input.seedanceMode.trim().toLowerCase()
    : "";
  return SEEDANCE25_ADAPTIVE_RATIO_MODES.has(mode);
};

export const resolveSeedance25OmniReferenceTaskType = (input: {
  seedanceModel: unknown;
  seedanceMode: unknown;
  referenceImageCount?: number;
  referenceVideoCount?: number;
  referenceAudioCount?: number;
}): Seedance25OmniReferenceTaskType | undefined => {
  if (!isSeedance25Model(input.seedanceModel)) return undefined;

  const mode = typeof input.seedanceMode === "string"
    ? input.seedanceMode.trim().toLowerCase()
    : "";
  if (mode === "video_editing") return "edit";
  if (mode === "video_extend") return "extend";
  if (mode === "video_reference") return "reference";

  const referenceCount =
    Math.max(0, Number(input.referenceImageCount) || 0) +
    Math.max(0, Number(input.referenceVideoCount) || 0) +
    Math.max(0, Number(input.referenceAudioCount) || 0);
  if (
    referenceCount > 0 &&
    ["reference", "reference_images", "smart_frames"].includes(mode)
  ) {
    return "reference";
  }
  return undefined;
};

export const resolveSeedanceBillingDurations = (input: {
  taskType?: Seedance25OmniReferenceTaskType;
  requestedOutputDurationSec: number;
  inputVideoDurationSec: number;
}): {
  outputDurationSec: number;
  inputVideoDurationSec: number;
  billingDurationSec: number;
} => {
  const requestedOutputDurationSec =
    Number.isFinite(input.requestedOutputDurationSec) && input.requestedOutputDurationSec > 0
      ? input.requestedOutputDurationSec
      : 0;
  const inputVideoDurationSec =
    Number.isFinite(input.inputVideoDurationSec) && input.inputVideoDurationSec > 0
      ? input.inputVideoDurationSec
      : 0;
  // Ark uses duration=-1 for editing, but pricing must use the real output length.
  // Editing output follows the input video, then both processed durations are charged.
  const outputDurationSec =
    input.taskType === "edit" && inputVideoDurationSec > 0
      ? inputVideoDurationSec
      : requestedOutputDurationSec;

  return {
    outputDurationSec: Number(outputDurationSec.toFixed(3)),
    inputVideoDurationSec: Number(inputVideoDurationSec.toFixed(3)),
    billingDurationSec: Number((outputDurationSec + inputVideoDurationSec).toFixed(3)),
  };
};
