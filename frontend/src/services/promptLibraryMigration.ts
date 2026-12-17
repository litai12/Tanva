import {
  type PromptLibrarySource,
  type UserPromptInput,
  type UserPromptItem,
} from './promptLibraryUrl';

export const LEGACY_CUSTOM_KEY = 'tanva:prompt-library:custom:v1';
export const LEGACY_FAVORITES_KEY = 'tanva:prompt-library:favorites:v1';

export type LegacyPrompt = {
  id: string;
  title: string;
  prompt: string;
  category: string;
};

export type LegacyMigrationStorage = Pick<Storage, 'getItem' | 'removeItem'>;

export type LegacyMigrationApi = {
  createMine: (input: UserPromptInput) => Promise<UserPromptItem>;
  setFavorite: (source: PromptLibrarySource, promptId: string, favorite: boolean) => Promise<void>;
};

export const customFavoriteKey = (id: string): string => `custom:${id}`;

const getDefaultStorage = (): LegacyMigrationStorage | null => {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const readLegacyPrompts = (
  storage: LegacyMigrationStorage | null = getDefaultStorage(),
): LegacyPrompt[] => {
  if (!storage) return [];
  try {
    const value: unknown = JSON.parse(storage.getItem(LEGACY_CUSTOM_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.flatMap((item): LegacyPrompt[] => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
      const record = item as Record<string, unknown>;
      const id = typeof record.id === 'string' ? record.id.trim() : '';
      const title = typeof record.title === 'string' ? record.title.trim() : '';
      const prompt = typeof record.prompt === 'string' ? record.prompt.trim() : '';
      const category = typeof record.category === 'string' ? record.category : 'image';
      return id && title && prompt ? [{ id, title, prompt, category }] : [];
    });
  } catch {
    return [];
  }
};

export const readLegacyFavorites = (
  storage: LegacyMigrationStorage | null = getDefaultStorage(),
): Set<string> => {
  if (!storage) return new Set();
  try {
    const value: unknown = JSON.parse(storage.getItem(LEGACY_FAVORITES_KEY) || '[]');
    return new Set(
      Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [],
    );
  } catch {
    return new Set();
  }
};

let inFlightLegacyMigration: Promise<{
  created: UserPromptItem[];
  favoriteKeys: string[];
}> | null = null;

export const migrateLegacyPrompts = async (
  existing: UserPromptItem[],
  deps: {
    storage?: LegacyMigrationStorage | null;
    api: LegacyMigrationApi;
  },
): Promise<{ items: UserPromptItem[]; favoriteKeys: string[] }> => {
  const storage = 'storage' in deps ? (deps.storage ?? null) : getDefaultStorage();
  const api = deps.api;

  const legacy = readLegacyPrompts(storage);
  if (!legacy.length) {
    return { items: existing, favoriteKeys: [] };
  }

  if (!inFlightLegacyMigration) {
    inFlightLegacyMigration = (async () => {
      const legacyFavorites = readLegacyFavorites(storage);
      const known = [...existing];
      const created: UserPromptItem[] = [];
      const migratedFavoriteKeys: string[] = [];

      for (const item of legacy) {
        let saved = known.find(
          (candidate) =>
            candidate.title.trim() === item.title && candidate.promptText.trim() === item.prompt,
        );
        if (!saved) {
          saved = await api.createMine({
            title: item.title,
            promptText: item.prompt,
            mediaType: item.category === 'image' ? 'image' : 'video',
          });
          known.unshift(saved);
          created.push(saved);
        }
        if (legacyFavorites.has(item.id)) {
          await api.setFavorite('custom', saved.id, true);
          migratedFavoriteKeys.push(customFavoriteKey(saved.id));
        }
      }

      storage?.removeItem(LEGACY_CUSTOM_KEY);
      storage?.removeItem(LEGACY_FAVORITES_KEY);
      return { created, favoriteKeys: migratedFavoriteKeys };
    })().finally(() => {
      inFlightLegacyMigration = null;
    });
  }

  const { created, favoriteKeys } = await inFlightLegacyMigration;
  const existingIds = new Set(existing.map((item) => item.id));
  const merged = [...created.filter((item) => !existingIds.has(item.id)), ...existing];
  return { items: merged, favoriteKeys };
};
