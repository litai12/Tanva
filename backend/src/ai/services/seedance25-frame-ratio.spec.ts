import 'reflect-metadata';
import assert from 'node:assert/strict';
import { VideoProviderService } from './video-provider.service';

async function run(): Promise<void> {
  const capturedPayloads: Array<{ path: string; body: Record<string, any> }> = [];

  const service = Object.create(VideoProviderService.prototype) as any;
  service.newApiKey = 'test-new-api-key';
  service.newApiTaskPrefix = 'newapi:';
  service.logger = {
    log: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  service.oss = {
    publicUrl: (key: string) => `https://oss.example.com/${key}`,
  };
  service.requestNewApiJson = async (path: string, init: RequestInit) => {
    capturedPayloads.push({
      path,
      body: JSON.parse(String(init.body || '{}')),
    });
    return {
      id: `task-${capturedPayloads.length}`,
      status: 'queued',
    };
  };

  // 1. Seedance 2.5 first_frame + 1 image + 16:9 + 720P -> adaptive ratio, omit size
  await service.createNewApiVideoTask({
    provider: 'doubao',
    seedanceModel: 'seedance-2.5',
    videoMode: 'first_frame',
    prompt: 'Smooth dolly in',
    referenceImages: ['https://cdn.example.com/first.jpg'],
    aspectRatio: '16:9',
    resolution: '720P',
    duration: 5,
  });

  const p1 = capturedPayloads.at(-1)?.body;
  assert.equal(p1?.model, 'doubao-seedance-2-5-260628');
  assert.equal(p1?.aspect_ratio, 'adaptive');
  assert.equal(p1?.size, undefined);
  assert.equal(p1?.resolution, '720p');
  assert.equal(p1?.image, 'https://cdn.example.com/first.jpg');

  // 2. Seedance 2.5 start_end + 2 images + 16:9 + 480P -> adaptive ratio, omit size, first & last frames
  await service.createNewApiVideoTask({
    provider: 'doubao',
    seedanceModel: 'seedance-2.5',
    videoMode: 'start_end',
    prompt: 'Transition cleanly',
    referenceImages: [
      'https://cdn.example.com/first.jpg',
      'https://cdn.example.com/last.jpg',
    ],
    aspectRatio: '16:9',
    resolution: '480P',
    duration: 5,
  });

  const p2 = capturedPayloads.at(-1)?.body;
  assert.equal(p2?.aspect_ratio, 'adaptive');
  assert.equal(p2?.size, undefined);
  assert.equal(p2?.image, 'https://cdn.example.com/first.jpg');
  assert.equal(p2?.lastFrame, 'https://cdn.example.com/last.jpg');

  // 3. Seedance 2.5 reference_images + 1 image + 16:9 -> keeps 16:9, uses referenceImages
  await service.createNewApiVideoTask({
    provider: 'doubao',
    seedanceModel: 'seedance-2.5',
    videoMode: 'reference_images',
    omniReferenceTaskType: 'reference',
    prompt: 'Subject reference',
    referenceImages: ['https://cdn.example.com/ref.jpg'],
    aspectRatio: '16:9',
    resolution: '720P',
    duration: 5,
  });

  const p3 = capturedPayloads.at(-1)?.body;
  assert.equal(p3?.aspect_ratio, '16:9');
  assert.deepEqual(p3?.referenceImages, ['https://cdn.example.com/ref.jpg']);

  // 4. Seedance 2.0 first_frame + 1 image + 16:9 -> keeps 16:9
  await service.createNewApiVideoTask({
    provider: 'doubao',
    seedanceModel: 'seedance-2.0',
    videoMode: 'first_frame',
    prompt: 'Animate first frame',
    referenceImages: ['https://cdn.example.com/first-20.jpg'],
    aspectRatio: '16:9',
    resolution: '720P',
    duration: 5,
  });

  const p4 = capturedPayloads.at(-1)?.body;
  assert.equal(p4?.model, 'doubao-seedance-2-0-260128');
  assert.equal(p4?.aspect_ratio, '16:9');
}

run()
  .then(() => console.log('seedance25-frame-ratio.spec: ok'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
