import assert from 'node:assert/strict';
import { ConfigService } from '@nestjs/config';
import { Seedream5Service } from './seedream5.service';
import { SEEDREAM_IMAGE_MODEL } from '../seedream-model';

// 方舟 2026-11-24 下线的型号：任何请求都不允许再发往这些型号（否则返回 InvalidEndpoint.ClosedEndpoint）
const RETIRED_MODELS = [
  'doubao-seedream-4-0-250828',
  'doubao-seedream-4-5-251128',
  'doubao-seedream-5-0-260128',
  'doubao-seedream-5-0-lite-260128',
];

async function main(): Promise<void> {
  assert.equal(SEEDREAM_IMAGE_MODEL, 'doubao-seedream-5-0-pro-260628');

  const service = new Seedream5Service(
    new ConfigService({ NEW_API_KEY: 'test-key', NEW_API_BASE_URL: 'http://gateway.test' }),
  );

  const sent: Array<{ model: string; size: string }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    sent.push({ model: body.model, size: body.size });
    return new Response(JSON.stringify({ data: [{ url: 'https://img.example.test/a.png' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const cases: Array<{ model?: string; modelVersion?: string; size?: string }> = [
      { modelVersion: '4.0' },
      { modelVersion: '4.5', size: '4K' },
      { modelVersion: '5.0', size: '3K' },
      { modelVersion: '5.0-pro', size: '1K' },
      { model: 'doubao-seedream-5-0-260128' },
      { model: 'doubao-seedream-4-5-251128' },
      {},
    ];
    for (const c of cases) {
      await service.generateImage({ prompt: 'a cat', ...c });
    }
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(sent.length, 7);
  for (const req of sent) {
    assert.equal(req.model, SEEDREAM_IMAGE_MODEL);
    assert.ok(!RETIRED_MODELS.includes(req.model));
    // 5.0 Pro 只支持 1K/2K
    assert.ok(req.size === '1K' || req.size === '2K', req.size);
  }

  const info = await service.getProviderExecutionInfoWithOptions({ requestedModelVersion: '5.0' });
  assert.equal(info.provider, 'doubao');
  assert.equal(info.model, SEEDREAM_IMAGE_MODEL);

  console.log('Seedream retired-model routing passed: all legacy versions route to 5.0 Pro with 1K/2K sizes.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
