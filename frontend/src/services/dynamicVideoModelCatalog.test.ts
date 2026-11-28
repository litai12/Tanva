import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDynamicConstraintTips,
  buildDynamicVideoNodeDefaultData,
  dedupeDynamicVideoModels,
  findDynamicCatalogModel,
  getDynamicHandleLabel,
  isDynamicCatalogModelKey,
  isDynamicVideoPaletteConfig,
  isNativeSeedanceModelValue,
  isSeedance20FamilyModelValue,
  matchesNodePaletteSearch,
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
  synthesizeDynamicVideoPaletteEntries,
  validateDynamicVideoInputs,
  type DynamicVideoModelSpec,
} from "./dynamicVideoModelCatalog.ts";

const MAGI_2_SPEC: DynamicVideoModelSpec = {
  key: "magi-2",
  value: "magi-2",
  label: "Magi 2",
  description: "ToAPIs Magi 2 1080P 视频生成",
  tags: ["toapis", "video", "dynamic-video"],
  kind: "video",
  capabilities: [
    "text_to_video",
    "first_last_frame",
    "multimodal_reference",
    "reference_images",
    "reference_videos",
    "reference_audios",
    "native_audio",
  ],
  params: [
    {
      key: "mode",
      type: "enum",
      default: "text_to_video",
      options: [
        { value: "text_to_video", label: "文生视频" },
        { value: "first_frame_image_to_video", label: "首尾帧生视频" },
        { value: "reference_to_video", label: "全能参考生视频" },
      ],
    },
    {
      key: "duration",
      type: "number",
      default: 5,
      min: 4,
      max: 30,
      step: 1,
    },
    {
      key: "resolution",
      type: "enum",
      default: "1080p",
      options: [{ value: "1080p", label: "1080P" }],
    },
    {
      key: "aspect_ratio",
      type: "enum",
      default: "16:9",
      options: [
        { value: "21:9", label: "21:9" },
        { value: "16:9", label: "16:9" },
        { value: "4:3", label: "4:3" },
        { value: "1:1", label: "1:1" },
        { value: "3:4", label: "3:4" },
        { value: "9:16", label: "9:16" },
      ],
    },
    {
      key: "generate_audio",
      type: "boolean",
      default: true,
    },
    {
      key: "inputs",
      type: "object",
      metadata: {
        maxImages: 10,
        maxVideos: 5,
        maxAudios: 5,
        modeRules: {
          text_to_video: {
            handles: ["text"],
            maxImages: 0,
            maxVideos: 0,
            maxAudios: 0,
            promptRequired: true,
          },
          first_frame_image_to_video: {
            handles: ["text", "image", "image-2"],
            minImages: 1,
            maxImages: 2,
            maxVideos: 0,
            maxAudios: 0,
            promptRequired: true,
          },
          reference_to_video: {
            handles: ["text", "image", "video", "audio"],
            minMedia: 1,
            maxImages: 10,
            maxVideos: 5,
            maxAudios: 5,
            promptRequired: true,
          },
        },
      },
    },
    {
      key: "billing",
      type: "object",
      metadata: {
        billingMode: "linear_by_duration_and_resolution",
        currency: "CNY",
        cnyPerSecondByResolution: { "1080p": 0.84 },
        creditsPerYuan: 100,
        audioAffectsBilling: false,
        refVideoAffectsBilling: false,
      },
    },
  ],
  pricing: {
    currency: "CNY",
    creditsPerYuan: 100,
    billingMode: "linear_by_duration_and_resolution",
    basePriceCny: 0.84,
    unitPrices: [{ resolution: "1080p", cnyPerSecond: 0.84, creditsPerSecond: 84 }],
    specCredits: {
      "video:1080p:5s": 420,
      "video:1080p:10s": 840,
      "video:1080p:30s": 2520,
    },
  },
};

// Synthetic future model to prove zero per-model hardcoding on frontend:
// single-mode (hidden mode selector), discrete durations, no audio toggle, multi-resolution pricing.
const SYNTHETIC_FUTURE_MODEL_SPEC: DynamicVideoModelSpec = {
  key: "nova-video-v3",
  value: "nova-video-v3",
  label: "Nova Video v3",
  kind: "video",
  params: [
    {
      key: "mode",
      type: "enum",
      default: "i2v",
      options: [{ value: "i2v", label: "图生视频" }],
    },
    {
      key: "duration",
      type: "enum",
      default: 6,
      options: [
        { value: 6, label: "6秒" },
        { value: 12, label: "12秒" },
      ],
    },
    {
      key: "resolution",
      type: "enum",
      default: "720p",
      options: [
        { value: "720p", label: "720P" },
        { value: "4k", label: "4K" },
      ],
    },
    {
      key: "size",
      type: "enum",
      default: "16:9",
      options: [
        { value: "16:9", label: "16:9" },
        { value: "9:16", label: "9:16" },
      ],
    },
    {
      key: "inputs",
      type: "object",
      metadata: {
        maxImages: 3,
        maxVideos: 0,
        maxAudios: 0,
        modeRules: {
          i2v: {
            handles: ["text", "image"],
            minImages: 1,
            maxImages: 3,
            maxVideos: 0,
            maxAudios: 0,
            promptRequired: false,
          },
        },
      },
    },
  ],
  pricing: {
    currency: "CNY",
    creditsPerYuan: 100,
    billingMode: "linear_by_duration_and_resolution",
    unitPrices: [
      { resolution: "720p", cnyPerSecond: 0.5, creditsPerSecond: 50 },
      { resolution: "4k", cnyPerSecond: 1.2, creditsPerSecond: 120 },
    ],
  },
};

test("preserves dynamic catalog model keys verbatim and never classifies them as Seedance 2.0 VIP", () => {
  assert.equal(normalizeSeedanceContainerModel("magi-2"), "magi-2");
  assert.equal(normalizeSeedanceContainerModel("nova-video-v3"), "nova-video-v3");
  assert.equal(normalizeSeedanceContainerModel("doubao-seedance-2-5-260628"), "seedance-2.5");
  assert.equal(normalizeSeedanceContainerModel("Seedance 2.0 Fast"), "seedance-2.0-fast");
  assert.equal(normalizeSeedanceContainerModel("Seedance 2.0"), "seedance-2.0");
  assert.equal(normalizeSeedanceContainerModel(""), "seedance-1.5-pro");

  assert.equal(isNativeSeedanceModelValue("seedance-2.0"), true);
  assert.equal(isNativeSeedanceModelValue("seedance-1.5-pro"), true);
  assert.equal(isNativeSeedanceModelValue("magi-2"), false);

  assert.equal(isSeedance20FamilyModelValue("seedance-2.0"), true);
  assert.equal(isSeedance20FamilyModelValue("seedance-2.5"), true);
  assert.equal(isSeedance20FamilyModelValue("seedance-1.5-pro"), false);
  assert.equal(isSeedance20FamilyModelValue("magi-2"), false);
  assert.equal(isDynamicCatalogModelKey("magi-2", [MAGI_2_SPEC]), true);
  assert.equal(isDynamicCatalogModelKey("seedance-2.0", [MAGI_2_SPEC]), false);
});

test("strictly deduplicates cross-channel / case-variant models and strips native Seedance aliases", () => {
  const deduped = dedupeDynamicVideoModels([
    MAGI_2_SPEC,
    { ...MAGI_2_SPEC, key: "Magi-2", value: "Magi-2", label: "Magi 2 (Channel B)" },
    {
      ...MAGI_2_SPEC,
      key: "doubao-seedance-2-0-260128",
      value: "doubao-seedance-2-0-260128",
      label: "Seedance 2.0 Raw",
    },
    {
      ...MAGI_2_SPEC,
      key: "Seedance 2.0 Fast",
      value: "Seedance 2.0 Fast",
      label: "Seedance 2.0 Fast",
    },
    SYNTHETIC_FUTURE_MODEL_SPEC,
  ]);
  assert.deepEqual(
    deduped.map((m) => m.key),
    ["magi-2", "nova-video-v3"],
  );
  assert.equal(findDynamicCatalogModel(deduped, "MAGI-2")?.key, "magi-2");
});

test("magi-2 resolves all 3 modes, handles, 4-30s continuous slider durations, audio toggle, and 84 credits/s", () => {
  const modes = resolveDynamicModeOptions(MAGI_2_SPEC);
  assert.deepEqual(
    modes.map((m) => m.value),
    ["text_to_video", "first_frame_image_to_video", "reference_to_video"],
  );
  assert.equal(resolveDynamicModeValue(MAGI_2_SPEC, undefined), "text_to_video");
  assert.equal(resolveDynamicModeValue(MAGI_2_SPEC, "invalid_mode"), "text_to_video");

  // Mode 1: text_to_video
  const t2vHandles = resolveDynamicModeHandleSpec(MAGI_2_SPEC, "text_to_video");
  assert.deepEqual(t2vHandles.visibleHandles, ["text"]);
  assert.equal(t2vHandles.imageHandleMax, 0);
  assert.equal(t2vHandles.videoHandleMax, 0);
  assert.equal(t2vHandles.audioHandleMax, 0);
  assert.equal(t2vHandles.promptRequired, true);

  // Mode 2: first_frame_image_to_video
  const i2vHandles = resolveDynamicModeHandleSpec(MAGI_2_SPEC, "first_frame_image_to_video");
  assert.deepEqual(i2vHandles.visibleHandles, ["text", "image", "image-2"]);
  assert.equal(i2vHandles.imageHandleMax, 1);
  assert.equal(i2vHandles.image2HandleMax, 1);
  assert.equal(i2vHandles.totalImagesMax, 2);
  assert.equal(i2vHandles.minImages, 1);
  assert.equal(getDynamicHandleLabel("image", i2vHandles), "image (1)");
  assert.equal(getDynamicHandleLabel("image-2", i2vHandles), "image-2 (图2)");

  // Mode 3: reference_to_video
  const r2vHandles = resolveDynamicModeHandleSpec(MAGI_2_SPEC, "reference_to_video");
  assert.deepEqual(r2vHandles.visibleHandles, ["text", "image", "video", "audio"]);
  assert.equal(r2vHandles.imageHandleMax, 10);
  assert.equal(r2vHandles.videoHandleMax, 5);
  assert.equal(r2vHandles.audioHandleMax, 5);
  assert.equal(r2vHandles.minMedia, 1);
  assert.equal(getDynamicHandleLabel("image", r2vHandles), "image (1-10)");
  assert.equal(getDynamicHandleLabel("video", r2vHandles), "video (1-5)");
  assert.equal(getDynamicHandleLabel("audio", r2vHandles), "audio (1-5)");

  // Duration 4-30s continuous integer range
  const durations = resolveDynamicDurationOptions(MAGI_2_SPEC);
  assert.equal(durations.length, 27);
  assert.equal(durations[0].value, 4);
  assert.equal(durations[durations.length - 1].value, 30);

  // Aspect ratios, resolutions, audio toggle
  assert.equal(resolveDynamicAspectOptions(MAGI_2_SPEC).length, 6);
  assert.deepEqual(resolveDynamicResolutionOptions(MAGI_2_SPEC), [
    { value: "1080p", label: "1080P" },
  ]);
  assert.deepEqual(supportsDynamicAudioToggle(MAGI_2_SPEC), {
    supported: true,
    defaultValue: true,
    label: undefined,
  });

  // Pricing: 84 credits/s (¥0.56 * 1.5 = ¥0.84/s), ref video does not add cost
  assert.equal(resolveDynamicCredits(MAGI_2_SPEC, { duration: 4, resolution: "1080p" }), 336);
  assert.equal(resolveDynamicCredits(MAGI_2_SPEC, { duration: 5, resolution: "1080P" }), 420);
  assert.equal(resolveDynamicCredits(MAGI_2_SPEC, { duration: 10, resolution: "1080p" }), 840);
  assert.equal(
    resolveDynamicCredits(MAGI_2_SPEC, { duration: 30, resolution: "1080p", inputVideoDurationSec: 12 }),
    2520,
  );

  // Validation across all 3 modes
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "text_to_video",
      prompt: "",
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
      duration: 5,
    }).valid,
    false,
  );
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "text_to_video",
      prompt: "A futuristic city",
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
      duration: 5,
    }).valid,
    true,
  );
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "first_frame_image_to_video",
      prompt: "Slow pan",
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
      duration: 5,
    }).valid,
    false,
  );
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "first_frame_image_to_video",
      prompt: "Slow pan",
      imageCount: 2,
      videoCount: 0,
      audioCount: 0,
      duration: 5,
    }).valid,
    true,
  );
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "reference_to_video",
      prompt: "Combine character and soundtrack",
      imageCount: 0,
      videoCount: 0,
      audioCount: 0,
      duration: 5,
    }).valid,
    false,
  );
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "reference_to_video",
      prompt: "Combine character and soundtrack",
      imageCount: 1,
      videoCount: 1,
      audioCount: 1,
      duration: 10,
    }).valid,
    true,
  );
  assert.equal(
    validateDynamicVideoInputs(MAGI_2_SPEC, {
      mode: "reference_to_video",
      prompt: "Too many images",
      imageCount: 11,
      videoCount: 0,
      audioCount: 0,
      duration: 10,
    }).valid,
    false,
  );
});

test("synthetic future model renders dynamically with zero frontend hardcoding", () => {
  // Single mode -> UI hides mode dropdown (length <= 1)
  assert.equal(resolveDynamicModeOptions(SYNTHETIC_FUTURE_MODEL_SPEC).length, 1);

  // Discrete durations [6, 12]
  assert.deepEqual(
    resolveDynamicDurationOptions(SYNTHETIC_FUTURE_MODEL_SPEC).map((d) => d.value),
    [6, 12],
  );

  // No audio toggle declared in spec -> strictly hidden
  assert.equal(supportsDynamicAudioToggle(SYNTHETIC_FUTURE_MODEL_SPEC).supported, false);

  // Defaults clamp out-of-range duration (5 -> 6) and unsupported resolution (1080P -> 720p)
  const defaults = resolveDynamicDefaults(SYNTHETIC_FUTURE_MODEL_SPEC, {
    mode: "reference_images",
    clipDuration: 5,
    resolution: "1080P",
    aspectRatio: "21:9",
    generateAudio: true,
  });
  assert.deepEqual(defaults, {
    mode: "i2v",
    clipDuration: 6,
    resolution: "720p",
    aspectRatio: "16:9",
  });

  // Multi-resolution pricing works directly from spec.pricing.unitPrices
  assert.equal(
    resolveDynamicCredits(SYNTHETIC_FUTURE_MODEL_SPEC, { duration: 6, resolution: "720p" }),
    300,
  );
  assert.equal(
    resolveDynamicCredits(SYNTHETIC_FUTURE_MODEL_SPEC, { duration: 12, resolution: "4k" }),
    1440,
  );

  // Prompt optional, image 1-3 required
  assert.equal(
    validateDynamicVideoInputs(SYNTHETIC_FUTURE_MODEL_SPEC, {
      mode: "i2v",
      prompt: "",
      imageCount: 2,
      videoCount: 0,
      audioCount: 0,
      duration: 6,
    }).valid,
    true,
  );
  assert.equal(
    validateDynamicVideoInputs(SYNTHETIC_FUTURE_MODEL_SPEC, {
      mode: "i2v",
      prompt: "",
      imageCount: 2,
      videoCount: 0,
      audioCount: 0,
      duration: 5,
    }).valid,
    false,
  );

  const tips = buildDynamicConstraintTips(SYNTHETIC_FUTURE_MODEL_SPEC, "i2v");
  assert.ok(tips.some((tip) => tip.includes("6-12")));
  assert.ok(tips.some((tip) => tip.includes("720P")));
  assert.ok(tips.some((tip) => tip.includes("1-3")));
});

test("synthesizes standalone dynamic video palette entries reusing Seedance container with spec defaults", () => {
  const existing101Palette = [
    {
      nodeKey: "doubaoVideo",
      nameZh: "Seedance",
      nameEn: "Seedance",
      metadata: {
        supportedModels: ["seedance-2.0", "seedance-2.5", "seedance-2.0-fast"],
      },
    },
    { nodeKey: "hailuoVideo", nameZh: "海螺 Hailuo", nameEn: "Hailuo", metadata: { managedModelKey: "hailuo-h3" } },
    { nodeKey: "klingVideo", nameZh: "Kling", nameEn: "Kling", metadata: { supportedModels: ["kling-v2-6", "kling-v3-0"] } },
    { nodeKey: "viduVideo", nameZh: "Vidu", nameEn: "Vidu", metadata: { supportedModels: ["q2", "q3"] } },
    { nodeKey: "wan30Video", nameZh: "Wan3.0", nameEn: "Wan3.0", metadata: { managedModelKey: "wan3.0-video" } },
    { nodeKey: "volcEnhanceVideo", nameZh: "视频画质增强", nameEn: "Video Enhance" },
  ];

  const entries = synthesizeDynamicVideoPaletteEntries(
    [MAGI_2_SPEC, SYNTHETIC_FUTURE_MODEL_SPEC],
    existing101Palette,
  );

  assert.equal(entries.length, 2);

  const magiEntry = entries[0];
  assert.equal(magiEntry.nodeKey, "dynamic-video:magi-2");
  assert.equal(magiEntry.nameZh, "Magi 2");
  assert.equal(magiEntry.nameEn, "Magi 2");
  assert.equal(magiEntry.category, "video");
  assert.equal(magiEntry.status, "normal");
  assert.equal(magiEntry.serviceType, "new-api-video");
  assert.equal(magiEntry.creditsPerCall, 420);
  assert.equal(isDynamicVideoPaletteConfig(magiEntry), true);
  assert.equal(isDynamicVideoPaletteConfig(existing101Palette[0]), false);

  const magiMeta = magiEntry.metadata as Record<string, unknown>;
  assert.equal(magiMeta.flowNodeType, "doubaoVideo");
  assert.equal(magiMeta.paletteVariantKey, "dynamic-video:magi-2");
  assert.equal(magiMeta.dynamicVideoProvider, "new-api");
  assert.equal(magiMeta.dynamicStandalone, true);
  const magiDefault = magiMeta.defaultData as Record<string, unknown>;
  assert.deepEqual(magiDefault, buildDynamicVideoNodeDefaultData(MAGI_2_SPEC));
  assert.equal(magiDefault.seedanceModel, "magi-2");
  assert.equal(magiDefault.managedModelKey, "magi-2");
  assert.equal(magiDefault.dynamicVideoProvider, "new-api");
  assert.equal(magiDefault.dynamicNodeTitle, "Magi 2");
  assert.equal(magiDefault.dynamicStandalone, true);
  assert.equal(magiDefault.clipDuration, 5);
  assert.equal(magiDefault.duration, 5);
  assert.equal(magiDefault.aspectRatio, "16:9");
  assert.equal(magiDefault.resolution, "1080p");
  assert.equal(magiDefault.seedanceMode, "text_to_video");
  assert.equal(magiDefault.videoMode, "text_to_video");
  assert.equal(magiDefault.generateAudio, true);

  const novaEntry = entries[1];
  assert.equal(novaEntry.nodeKey, "dynamic-video:nova-video-v3");
  assert.equal(novaEntry.nameEn, "Nova Video v3");
  assert.equal(novaEntry.creditsPerCall, 300);
  const novaDefault = (novaEntry.metadata as Record<string, unknown>).defaultData as Record<string, unknown>;
  assert.equal(novaDefault.clipDuration, 6);
  assert.equal(novaDefault.resolution, "720p");
  assert.equal(novaDefault.aspectRatio, "16:9");
  assert.equal(novaDefault.seedanceMode, "i2v");
  assert.equal(novaDefault.generateAudio, undefined);
});

test("palette search matches dynamic video entries by key, label, compact name, description, tags, and capabilities", () => {
  const [magiEntry] = synthesizeDynamicVideoPaletteEntries([MAGI_2_SPEC], []);
  assert.ok(magiEntry);

  for (const query of [
    "magi",
    "MAGI",
    "Magi 2",
    "magi-2",
    "magi2",
    "toapis",
    "dynamic-video",
    "1080p",
    "multimodal_reference",
    "视频生成",
  ]) {
    assert.equal(
      matchesNodePaletteSearch(magiEntry, query),
      true,
      `expected query "${query}" to match Magi 2 palette entry`,
    );
  }

  for (const nonMatchingQuery of ["sora", "kling", "vidu", "hailuo"]) {
    assert.equal(
      matchesNodePaletteSearch(magiEntry, nonMatchingQuery),
      false,
      `expected query "${nonMatchingQuery}" NOT to match Magi 2 palette entry`,
    );
  }
});

test("strictly deduplicates dynamic video palette entries against existing static/configured nodes and case/channel duplicates", () => {
  const entriesWhenAlreadyConfiguredByManagedKey = synthesizeDynamicVideoPaletteEntries(
    [
      MAGI_2_SPEC,
      { ...MAGI_2_SPEC, key: "Magi-2", value: "Magi-2", label: "Magi 2 (Dup)" },
      { ...MAGI_2_SPEC, key: "Seedance 2.0", value: "Seedance 2.0", label: "Seedance 2.0" },
      SYNTHETIC_FUTURE_MODEL_SPEC,
    ],
    [
      {
        nodeKey: "magiCustomNode",
        nameZh: "Magi 2 视频",
        nameEn: "Magi 2",
        metadata: { managedModelKey: "magi-2" },
      },
    ],
  );
  assert.deepEqual(
    entriesWhenAlreadyConfiguredByManagedKey.map((entry) => entry.nodeKey),
    ["dynamic-video:nova-video-v3"],
  );

  const entriesWhenConfiguredByNameOnly = synthesizeDynamicVideoPaletteEntries(
    [MAGI_2_SPEC, SYNTHETIC_FUTURE_MODEL_SPEC],
    [
      {
        nodeKey: "customVideo",
        nameZh: "Magi 2",
        nameEn: "Magi 2",
      },
    ],
  );
  assert.deepEqual(
    entriesWhenConfiguredByNameOnly.map((entry) => entry.nodeKey),
    ["dynamic-video:nova-video-v3"],
  );

  const entriesWhenConfiguredByModelKeys = synthesizeDynamicVideoPaletteEntries(
    [MAGI_2_SPEC, SYNTHETIC_FUTURE_MODEL_SPEC],
    [
      {
        nodeKey: "partnerVideo",
        nameZh: "Partner Video",
        nameEn: "Partner Video",
        metadata: { modelKeys: ["magi-2"] },
      },
    ],
  );
  assert.deepEqual(
    entriesWhenConfiguredByModelKeys.map((entry) => entry.nodeKey),
    ["dynamic-video:nova-video-v3"],
  );
});
