import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  type CreateUserPromptDto,
  type ListUserPromptsDto,
  type PromptLibrarySource,
  type UpdateUserPromptDto,
} from './dto/prompt-library.dto';

const USER_PROMPT_SELECT = {
  id: true,
  title: true,
  description: true,
  promptText: true,
  mediaType: true,
  previewUrl: true,
  createdAt: true,
  updatedAt: true,
} as const;

const readString = (value: unknown, maxLength: number): string =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

const normalizeRemoteUrl = (value: unknown): string | null => {
  const raw = readString(value, 2_048);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

const requireRemoteUrl = (value: string | undefined): string | null => {
  if (!value?.trim()) return null;
  const normalized = normalizeRemoteUrl(value);
  if (!normalized) {
    throw new BadRequestException('预览图必须使用 HTTP(S) 远程 URL');
  }
  return normalized;
};

@Injectable()
export class PromptLibraryService {
  constructor(private readonly prisma: PrismaService) {}

  listMine(userId: string, input: ListUserPromptsDto) {
    const query = input.query?.trim();
    return this.prisma.userPromptLibraryItem.findMany({
      where: {
        userId,
        ...(input.mediaType ? { mediaType: input.mediaType } : {}),
        ...(query ? {
          OR: [
            { title: { contains: query, mode: 'insensitive' as const } },
            { description: { contains: query, mode: 'insensitive' as const } },
            { promptText: { contains: query, mode: 'insensitive' as const } },
          ],
        } : {}),
      },
      select: USER_PROMPT_SELECT,
      orderBy: [{ updatedAt: 'desc' }],
    });
  }

  createMine(userId: string, dto: CreateUserPromptDto) {
    return this.prisma.userPromptLibraryItem.create({
      data: {
        userId,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        promptText: dto.promptText.trim(),
        mediaType: dto.mediaType,
        previewUrl: requireRemoteUrl(dto.previewUrl),
      },
      select: USER_PROMPT_SELECT,
    });
  }

  async updateMine(userId: string, id: string, dto: UpdateUserPromptDto) {
    const existing = await this.prisma.userPromptLibraryItem.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('提示词不存在');
    return this.prisma.userPromptLibraryItem.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.promptText !== undefined ? { promptText: dto.promptText.trim() } : {}),
        ...(dto.mediaType !== undefined ? { mediaType: dto.mediaType } : {}),
        ...(dto.previewUrl !== undefined ? { previewUrl: requireRemoteUrl(dto.previewUrl) } : {}),
      },
      select: USER_PROMPT_SELECT,
    });
  }

  async removeMine(userId: string, id: string): Promise<{ ok: true }> {
    const existing = await this.prisma.userPromptLibraryItem.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('提示词不存在');
    await this.prisma.$transaction([
      this.prisma.userPromptLibraryFavorite.deleteMany({
        where: { userId, source: 'custom', promptId: id },
      }),
      this.prisma.userPromptLibraryItem.delete({ where: { id } }),
    ]);
    return { ok: true };
  }

  listFavorites(userId: string) {
    return this.prisma.userPromptLibraryFavorite.findMany({
      where: { userId, source: 'custom' },
      select: { source: true, promptId: true, createdAt: true },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async setFavorite(
    userId: string,
    source: PromptLibrarySource,
    promptId: string,
    favorite: boolean,
  ): Promise<{ source: PromptLibrarySource; promptId: string; favorite: boolean }> {
    const normalizedId = promptId.trim();
    if (!normalizedId || normalizedId.length > 200) {
      throw new BadRequestException('提示词 ID 无效');
    }
    if (source === 'custom') {
      const owned = await this.prisma.userPromptLibraryItem.findFirst({
        where: { id: normalizedId, userId },
        select: { id: true },
      });
      if (!owned) throw new NotFoundException('提示词不存在');
    }
    if (favorite) {
      await this.prisma.userPromptLibraryFavorite.upsert({
        where: { userId_source_promptId: { userId, source, promptId: normalizedId } },
        create: { userId, source, promptId: normalizedId },
        update: {},
      });
    } else {
      await this.prisma.userPromptLibraryFavorite.deleteMany({
        where: { userId, source, promptId: normalizedId },
      });
    }
    return { source, promptId: normalizedId, favorite };
  }
}
