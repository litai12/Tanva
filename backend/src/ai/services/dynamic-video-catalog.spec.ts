import assert from 'node:assert/strict';
import {
  buildDynamicNewApiVideoPayload,
  buildDynamicVideoCatalog,
  clearDynamicVideoCatalogCache,
  fetchDynamicVideoCatalog,
  quoteCreditsFromDynamicModel,
  shouldIncludeInVideoContainer,
} from './dynamic-video-catalog';

const MAGI2_PARAMS = [
  {
    key: 'mode',
    type: 'enum',
    default: 'text_to_video',
    options: [
      { value: 'text_to_video', label: '文生视频' },
      { value: 'first_frame_image_to_video', label: '首尾帧生视频' },
      { value: 'reference_to_video', label: '全能参考生视频' },
    ],
  },
  { key: 'duration', type: 'number', default: 5, min: 4, max: 30, step: 1 },
  {
    key: 'resolution',
    type: 'enum',
    default: '1080p',
    options: [{ value: '1080p', label: '1080P' }],
  },
  {
    key: 'aspect_ratio',
    type: 'enum',
    default: '16:9',
    options: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
  },
  { key: 'generate_audio', type: 'boolean', default: true },
  {
    key: 'billing',
    type: 'metadata',
    metadata: {
      billingMode: 'linear_by_duration_and_resolution',
      currency: 'CNY',
      cnyPerSecondByResolution: { '1080p': 0.84 },
      creditsPerYuan: 100,
      audioAffectsBilling: false,
      refVideoAffectsBilling: false,
    },
  },
];

function makeMagi2PricingRow(cnyPerSecond = 0.84) {
  const results = [];
  for (let sec = 4; sec <= 30; sec += 1) {
    results.push({
      spec_key: `video:1080p:${sec}s`,
      resolution: '1080p',
      duration_seconds: sec,
      price_cny: Number((cnyPerSecond * sec).toFixed(4)),
    });
  }
  return {
    model_name: 'magi-2',
    model_kind: 'video',
    model_price: cnyPerSecond,
    param_pricing: {
      currency: 'CNY',
      billing_mode: 'linear_by_duration_and_resolution',
      unit_prices: [{ resolution: '1080p', cny_per_second: cnyPerSecond }],
      results,
    },
  };
}

async function run() {
  // 1. Container inclusion & exclusion rules
  assert.equal(shouldIncludeInVideoContainer('magi-2', ['toapis', 'video', 'dynamic-video'], 'seedance'), true);
  assert.equal(shouldIncludeInVideoContainer('future-model-x', ['video'], 'seedance'), true);
  assert.equal(shouldIncludeInVideoContainer('kling-v3', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('vidu-q3', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('wan3.0-video', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('hailuo-h3', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('sora-2-pro', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('veo3-pro', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('gemini-omni-flash', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('gemini_omni_flash', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('happyhorse-1.0-r2v', ['video'], 'seedance'), false);
  // Live 101 server parity exclusions (channel 29 volc-mediakit, channel 31 toapis, channel 9 apimart)
  assert.equal(shouldIncludeInVideoContainer('volc-enhance-video', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('MiniMax-Hailuo-02', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('grok-video-3', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('tencent-vod-vidu', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('magi-2-apimart', ['video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('kling-v3-apimart', ['video'], 'seedance'), false);
  // Native Seedance aliases (hyphenated & space-separated) must NEVER leak in even if tagged
  assert.equal(shouldIncludeInVideoContainer('Seedance 2.0', ['toapis', 'video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('Seedance 2.0 Fast', ['toapis', 'video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('doubao-seedance-2-0-260128', ['dynamic-video', 'seedance-container'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('seedance-2.5', ['dynamic-video'], 'seedance'), false);
  assert.equal(shouldIncludeInVideoContainer('seed-2.0-pro', ['dynamic-video'], 'seedance'), false);

  // 2. Dynamic catalog filtering + strict cross-channel/case deduplication + pricing join
  const modelsListPayload = {
    success: true,
    data: [
      {
        id: 1,
        model_name: 'Magi-2',
        kind: 'video',
        status: 1,
        tags: 'toapis,video',
        description: '',
        capabilities: JSON.stringify(['text_to_video']),
        params_def: '[]',
      },
      {
        id: 2,
        model_name: 'magi-2',
        kind: 'video',
        status: 1,
        tags: 'toapis,video,dynamic-video',
        description: 'Magi 2 ToAPIs video generation',
        capabilities: JSON.stringify(['text_to_video', 'first_last_frame', 'reference_images', 'native_audio']),
        params_def: JSON.stringify(MAGI2_PARAMS),
      },
      {
        id: 3,
        model_name: 'MAGI-2',
        kind: 'video',
        status: 1,
        tags: 'toapis-cn,dynamic-video',
        capabilities: JSON.stringify(['reference_videos', 'reference_audios']),
        params_def: JSON.stringify(MAGI2_PARAMS),
      },
      { id: 4, model_name: 'kling-v3', kind: 'video', status: 1, tags: 'video', params_def: '[]' },
      { id: 5, model_name: 'doubao-seedance-2-0-260128', kind: 'video', status: 1, tags: 'dynamic-video', params_def: '[]' },
      { id: 6, model_name: 'magi-disabled', kind: 'video', status: 0, tags: 'dynamic-video', params_def: '[]' },
      { id: 7, model_name: 'deepseek-chat', kind: 'chat', status: 1, tags: 'chat', params_def: '[]' },
      // Live 101 leak candidates + channel-routing duplicates
      { id: 9, model_name: 'volc-enhance-video', kind: 'video', status: 1, tags: 'video', params_def: '[]' },
      { id: 10, model_name: 'MiniMax-Hailuo-02', kind: 'video', status: 1, tags: 'toapis,video', params_def: '[]' },
      { id: 11, model_name: 'gemini_omni_flash', kind: 'video', status: 1, tags: 'toapis,video', params_def: '[]' },
      { id: 12, model_name: 'grok-video-3', kind: 'video', status: 1, tags: 'toapis,video', params_def: '[]' },
      { id: 13, model_name: 'Seedance 2.0', kind: 'video', status: 1, tags: 'toapis,video', params_def: '[]' },
      { id: 14, model_name: 'Seedance 2.0 Fast', kind: 'video', status: 1, tags: 'toapis,video', params_def: '[]' },
      { id: 15, model_name: 'magi-2-apimart', kind: 'video', status: 1, tags: 'apimart,video', params_def: JSON.stringify(MAGI2_PARAMS) },
      { id: 16, model_name: 'magi-2-official', kind: 'video', status: 1, tags: 'video', params_def: JSON.stringify(MAGI2_PARAMS) },
      {
        id: 8,
        model_name: 'future-cinema-1',
        kind: 'video',
        status: 1,
        tags: 'dynamic-video',
        params_def: JSON.stringify([
          { key: 'duration', type: 'number', default: 6, min: 4, max: 12, step: 2 },
          { key: 'resolution', type: 'enum', default: '720p', options: [{ value: '720p', label: '720P' }] },
        ]),
      },
    ],
  };

  const pricingPayload = {
    success: true,
    data: [
      { model_name: 'MAGI-2', model_kind: 'video', model_price: 0.84 },
      makeMagi2PricingRow(0.84),
      {
        model_name: 'future-cinema-1',
        model_kind: 'video',
        model_price: 0.5,
      },
    ],
  };

  const catalog = buildDynamicVideoCatalog(modelsListPayload, pricingPayload, 'seedance');
  assert.equal(catalog.container, 'seedance');
  assert.equal(catalog.source, 'new-api');
  assert.deepEqual(
    catalog.models.map((m) => m.key),
    ['magi-2', 'future-cinema-1'],
    'Should deduplicate Magi-2/magi-2/MAGI-2 into one canonical entry and filter dedicated/native/disabled/non-video models',
  );

  const magi = catalog.models[0];
  assert.equal(magi.value, 'magi-2');
  assert.equal(magi.label, 'Magi 2');
  assert.equal(magi.description, 'Magi 2 ToAPIs video generation');
  assert.ok(magi.tags.includes('toapis-cn'));
  assert.ok(magi.capabilities.includes('reference_videos'));
  assert.equal(magi.pricing.currency, 'CNY');
  assert.equal(magi.pricing.creditsPerYuan, 100);
  assert.equal(magi.pricing.unitPrices[0].cnyPerSecond, 0.84);
  assert.equal(magi.pricing.unitPrices[0].creditsPerSecond, 84);

  // 3. magi-2 credit quotes (5s=420, 10s=840, 30s=2520)
  assert.equal(quoteCreditsFromDynamicModel(magi, { duration: 5, resolution: '1080p' }).credits, 420);
  assert.equal(quoteCreditsFromDynamicModel(magi, { duration: 10, resolution: '1080P' }).credits, 840);
  assert.equal(quoteCreditsFromDynamicModel(magi, { duration: 30, resolution: '1080p' }).credits, 2520);
  assert.equal(quoteCreditsFromDynamicModel(magi).credits, 420, 'Default duration 5s should quote 420 credits');

  // Verify dynamic admin price change in /api/pricing takes effect immediately (no hardcoding)
  const repricedCatalog = buildDynamicVideoCatalog(
    modelsListPayload,
    { success: true, data: [makeMagi2PricingRow(1.0)] },
    'seedance',
  );
  assert.equal(
    quoteCreditsFromDynamicModel(repricedCatalog.models[0], { duration: 5, resolution: '1080p' }).credits,
    500,
  );

  // Verify future model without param_pricing synthesizes specCredits from model_price + min..max..step
  const futureModel = catalog.models[1];
  assert.equal(futureModel.pricing.specCredits['video:720p:6s'], 300);
  assert.equal(quoteCreditsFromDynamicModel(futureModel, { duration: 10, resolution: '720p' }).credits, 500);

  // 4. Caching & refresh=true behavior in fetchDynamicVideoCatalog
  clearDynamicVideoCatalogCache();
  let fetchCalls = 0;
  const mockFetch = async (url: string) => {
    fetchCalls += 1;
    const payload = url.includes('/api/models/list') ? modelsListPayload : pricingPayload;
    return {
      ok: true,
      status: 200,
      json: async () => payload,
    } as Response;
  };
  await fetchDynamicVideoCatalog({ baseUrl: 'http://mock-new-api', apiKey: 'sk-test', container: 'seedance', fetchImpl: mockFetch });
  assert.equal(fetchCalls, 2);
  await fetchDynamicVideoCatalog({ baseUrl: 'http://mock-new-api', apiKey: 'sk-test', container: 'seedance', fetchImpl: mockFetch });
  assert.equal(fetchCalls, 2, 'Second call within TTL should hit cache');
  await fetchDynamicVideoCatalog({ baseUrl: 'http://mock-new-api', apiKey: 'sk-test', container: 'seedance', refresh: true, fetchImpl: mockFetch });
  assert.equal(fetchCalls, 4, 'refresh=true should bypass cache');
  clearDynamicVideoCatalogCache();

  // 5. provider: 'new-api' request payload mapping across all 3 magi-2 modes
  const textPayload = buildDynamicNewApiVideoPayload({
    model: 'magi-2',
    options: {
      provider: 'new-api',
      managedModelKey: 'magi-2',
      videoMode: 'text_to_video',
      prompt: 'A neon cityscape at dusk',
      duration: 10,
      resolution: '1080P',
      aspectRatio: '16:9',
      generateAudio: false,
      seed: 0,
    },
    referenceImages: ['https://oss.example.com/ignored.png'],
    referenceVideos: ['https://oss.example.com/ignored.mp4'],
    audioUrls: ['https://oss.example.com/ignored.mp3'],
  });
  assert.deepEqual(textPayload, {
    model: 'magi-2',
    prompt: 'A neon cityscape at dusk',
    duration: 10,
    resolution: '1080p',
    aspect_ratio: '16:9',
    generate_audio: false,
    seed: 0,
    mode: 'text_to_video',
    video_generation_mode: 'text_to_video',
  });
  assert.equal('size' in textPayload, false, 'Dynamic new-api payload must not emit WxH size');

  const firstFrameOnly = buildDynamicNewApiVideoPayload({
    model: 'magi-2',
    options: {
      provider: 'new-api',
      managedModelKey: 'magi-2',
      videoMode: 'first_frame_image_to_video',
      prompt: 'Slow pan across mountain',
      duration: 5,
      resolution: '1080p',
      aspectRatio: '9:16',
      generateAudio: true,
    },
    referenceImages: ['https://oss.example.com/first.png'],
    referenceVideos: [],
    audioUrls: [],
  });
  assert.deepEqual(firstFrameOnly.image_urls, ['https://oss.example.com/first.png']);
  assert.equal(firstFrameOnly.last_frame_url, undefined);

  const startEndPayload = buildDynamicNewApiVideoPayload({
    model: 'magi-2',
    options: {
      provider: 'new-api',
      managedModelKey: 'magi-2',
      videoMode: 'first_frame_image_to_video',
      prompt: 'Morph from start to end frame',
      duration: 8,
      resolution: '1080p',
      generateAudio: true,
    },
    referenceImages: ['https://oss.example.com/first.png', 'https://oss.example.com/last.png'],
    referenceVideos: ['https://oss.example.com/ignored.mp4'],
    audioUrls: ['https://oss.example.com/ignored.mp3'],
  });
  assert.deepEqual(startEndPayload.image_urls, ['https://oss.example.com/first.png']);
  assert.equal(startEndPayload.last_frame_url, 'https://oss.example.com/last.png');
  assert.equal(startEndPayload.video_urls, undefined);
  assert.equal(startEndPayload.audio_urls, undefined);

  const refPayload = buildDynamicNewApiVideoPayload({
    model: 'magi-2',
    options: {
      provider: 'new-api',
      managedModelKey: 'magi-2',
      videoMode: 'reference_to_video',
      prompt: 'Combine character and motion',
      duration: 12,
      resolution: '1080p',
      aspectRatio: '21:9',
      generateAudio: true,
    },
    referenceImages: ['https://oss.example.com/char1.png', 'https://oss.example.com/char2.png'],
    referenceVideos: ['https://oss.example.com/ref.mp4'],
    audioUrls: ['https://oss.example.com/voice.mp3'],
  });
  assert.deepEqual(refPayload.image_urls, ['https://oss.example.com/char1.png', 'https://oss.example.com/char2.png']);
  assert.deepEqual(refPayload.video_urls, ['https://oss.example.com/ref.mp4']);
  assert.deepEqual(refPayload.audio_urls, ['https://oss.example.com/voice.mp3']);
  assert.equal(refPayload.last_frame_url, undefined);

  console.log('✅ dynamic-video-catalog.spec.ts passed');
}

run().catch((error) => {
  console.error('❌ dynamic-video-catalog.spec.ts failed:', error);
  process.exit(1);
});
