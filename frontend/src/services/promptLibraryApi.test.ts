import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPromptLibraryUrl, type UserPromptItem } from './promptLibraryUrl.ts';
import {
  LEGACY_CUSTOM_KEY,
  LEGACY_FAVORITES_KEY,
  migrateLegacyPrompts,
} from './promptLibraryMigration.ts';

const createMockStorage = (initial: Record<string, string> = {}) => {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    has(key: string): boolean {
      return store.has(key);
    },
  };
};

const makeItem = (id: string, title: string, promptText = `${title} prompt`): UserPromptItem => ({
  id,
  title,
  description: null,
  promptText,
  mediaType: 'image',
  previewUrl: null,
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
});

test('buildPromptLibraryUrl supports same-origin relative base without throwing Invalid URL', () => {
  assert.equal(buildPromptLibraryUrl('/', '/api/prompt-library/mine'), '/api/prompt-library/mine');
  assert.equal(buildPromptLibraryUrl('', '/api/prompt-library/mine'), '/api/prompt-library/mine');
  assert.equal(
    buildPromptLibraryUrl('/', '/api/prompt-library/mine', {
      query: '建筑',
      mediaType: 'image',
      empty: '   ',
      missing: undefined,
    }),
    '/api/prompt-library/mine?query=%E5%BB%BA%E7%AD%91&mediaType=image',
  );
  assert.equal(
    buildPromptLibraryUrl('https://tanvas.cn/', '/api/prompt-library/mine'),
    'https://tanvas.cn/api/prompt-library/mine',
  );
  assert.equal(
    buildPromptLibraryUrl('http://localhost:4000', '/api/prompt-library/mine', { mediaType: 'video' }),
    'http://localhost:4000/api/prompt-library/mine?mediaType=video',
  );
});

test('migrateLegacyPrompts does not cache empty results across subsequent opens or new prompt nodes', async () => {
  const storage = createMockStorage();
  const api = {
    createMine: async () => {
      throw new Error('should not create when no legacy prompts exist');
    },
    setFavorite: async () => {
      throw new Error('should not favorite when no legacy prompts exist');
    },
  };

  const firstOpen = await migrateLegacyPrompts([], { storage, api });
  assert.deepEqual(firstOpen, { items: [], favoriteKeys: [] });

  const serverItems = [makeItem('1', '鸟瞰全景园区'), makeItem('2', '高技派玻璃绿植高层建筑')];
  const secondOpen = await migrateLegacyPrompts(serverItems, { storage, api });
  assert.deepEqual(secondOpen.items, serverItems);
  assert.deepEqual(secondOpen.favoriteKeys, []);
});

test('migrateLegacyPrompts migrates local items once, clears storage, and merges fresh server items', async () => {
  const storage = createMockStorage({
    [LEGACY_CUSTOM_KEY]: JSON.stringify([
      { id: 'legacy-1', title: '本地提示词', prompt: '电影质感特写', category: 'image' },
    ]),
    [LEGACY_FAVORITES_KEY]: JSON.stringify(['legacy-1']),
  });

  let createCalls = 0;
  let favCalls = 0;
  const api = {
    createMine: async (input: { title: string; promptText: string; mediaType: 'image' | 'video' }) => {
      createCalls += 1;
      return makeItem('created-1', input.title, input.promptText);
    },
    setFavorite: async () => {
      favCalls += 1;
    },
  };

  const existingBefore = [makeItem('server-1', '已保存提示词')];
  const migrated = await migrateLegacyPrompts(existingBefore, { storage, api });
  assert.equal(createCalls, 1);
  assert.equal(favCalls, 1);
  assert.equal(storage.has(LEGACY_CUSTOM_KEY), false);
  assert.equal(storage.has(LEGACY_FAVORITES_KEY), false);
  assert.deepEqual(
    migrated.items.map((item) => item.id),
    ['created-1', 'server-1'],
  );
  assert.deepEqual(migrated.favoriteKeys, ['custom:created-1']);

  const existingLater = [makeItem('server-2', '新创建提示词'), makeItem('created-1', '本地提示词', '电影质感特写')];
  const nextOpen = await migrateLegacyPrompts(existingLater, { storage, api });
  assert.equal(createCalls, 1);
  assert.deepEqual(
    nextOpen.items.map((item) => item.id),
    ['server-2', 'created-1'],
  );
});

test('migrateLegacyPrompts resets in-flight promise after failure so retry succeeds', async () => {
  const storage = createMockStorage({
    [LEGACY_CUSTOM_KEY]: JSON.stringify([
      { id: 'legacy-retry', title: '重试项', prompt: 'retry prompt', category: 'video' },
    ]),
  });

  let attempt = 0;
  const api = {
    createMine: async (input: { title: string; promptText: string; mediaType: 'image' | 'video' }) => {
      attempt += 1;
      if (attempt === 1) throw new Error('network error');
      return makeItem('created-retry', input.title, input.promptText);
    },
    setFavorite: async () => {},
  };

  await assert.rejects(() => migrateLegacyPrompts([], { storage, api }), /network error/);
  assert.equal(storage.has(LEGACY_CUSTOM_KEY), true);

  const retried = await migrateLegacyPrompts([], { storage, api });
  assert.equal(retried.items.length, 1);
  assert.equal(retried.items[0].id, 'created-retry');
  assert.equal(storage.has(LEGACY_CUSTOM_KEY), false);
});
