import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PromptLibraryController } from './prompt-library.controller';
import { PromptLibraryService } from './prompt-library.service';

async function main() {
  const items = new Map<string, any>();
  const favorites = new Map<string, { id: string; userId: string; source: string; promptId: string; createdAt: Date }>();
  let seq = 1;

  const prisma: any = {
    userPromptLibraryItem: {
      findMany: async ({ where }: any) =>
        Array.from(items.values())
          .filter((item) => item.userId === where.userId && (!where.mediaType || item.mediaType === where.mediaType))
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()),
      create: async ({ data }: any) => {
        const now = new Date(1797487345000 + seq * 1000);
        const created = {
          id: `prompt-${seq++}`,
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        items.set(created.id, created);
        return created;
      },
      findFirst: async ({ where }: any) => {
        const found = items.get(where.id);
        return found && found.userId === where.userId ? found : null;
      },
      update: async ({ where, data }: any) => {
        const existing = items.get(where.id);
        const updated = { ...existing, ...data, updatedAt: new Date(Date.now() + seq++) };
        items.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }: any) => {
        items.delete(where.id);
        return { id: where.id };
      },
    },
    userPromptLibraryFavorite: {
      findMany: async ({ where }: any) =>
        Array.from(favorites.values()).filter(
          (fav) => fav.userId === where.userId && fav.source === where.source,
        ),
      upsert: async ({ where, create }: any) => {
        const key = `${where.userId_source_promptId.userId}:${where.userId_source_promptId.source}:${where.userId_source_promptId.promptId}`;
        if (!favorites.has(key)) {
          favorites.set(key, { id: `fav-${seq++}`, ...create, createdAt: new Date() });
        }
        return favorites.get(key);
      },
      deleteMany: async ({ where }: any) => {
        const key = `${where.userId}:${where.source}:${where.promptId}`;
        favorites.delete(key);
        return { count: 1 };
      },
    },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  };

  const service = new PromptLibraryService(prisma);
  const controller = new PromptLibraryController(service);
  const req = { user: { sub: 'user-1' } };

  const created1 = await controller.createMine(req, {
    title: '  鸟瞰全景园区  ',
    description: '  商业综合体  ',
    promptText: '  aerial view of modern campus  ',
    mediaType: 'image',
    previewUrl: 'https://cdn.example.com/cover.png',
  });
  assert.equal(created1.title, '鸟瞰全景园区');
  assert.equal(created1.previewUrl, 'https://cdn.example.com/cover.png');

  const created2 = await controller.createMine(req, {
    title: '高技派玻璃绿植高层建筑',
    promptText: 'high-tech glass tower with vertical greenery',
    mediaType: 'image',
  });

  await assert.rejects(
    async () =>
      controller.createMine(req, {
        title: 'bad preview',
        promptText: 'test',
        mediaType: 'image',
        previewUrl: 'blob:https://tanvas.cn/123',
      }),
    BadRequestException,
  );

  const mineList = await controller.listMine(req, {});
  assert.equal(mineList.length, 2);
  assert.deepEqual(
    mineList.map((item) => item.id),
    [created2.id, created1.id],
  );

  const favRes = await controller.setFavorite(req, 'custom', created1.id, { favorite: true });
  assert.deepEqual(favRes, { source: 'custom', promptId: created1.id, favorite: true });

  assert.throws(
    () => controller.setFavorite(req, 'official', created1.id, { favorite: true }),
    BadRequestException,
  );

  const favList = await controller.listFavorites(req);
  assert.equal(favList.length, 1);
  assert.equal(favList[0].promptId, created1.id);

  await assert.rejects(
    () => controller.updateMine({ user: { sub: 'other-user' } }, created1.id, { title: 'x' }),
    NotFoundException,
  );

  const updated = await controller.updateMine(req, created1.id, { title: '鸟瞰全景园区 V2' });
  assert.equal(updated.title, '鸟瞰全景园区 V2');

  const removed = await controller.removeMine(req, created1.id);
  assert.deepEqual(removed, { ok: true });
  assert.equal((await controller.listMine(req, {})).length, 1);
  assert.equal((await controller.listFavorites(req)).length, 0);

  console.log('prompt-library.spec.ts passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
