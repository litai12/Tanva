import { fetchWithAuth } from './authFetch';
import {
  buildPromptLibraryUrl,
  type PromptLibrarySource,
  type PromptMediaType,
  type UserPromptInput,
  type UserPromptItem,
} from './promptLibraryUrl';

export {
  buildPromptLibraryUrl,
  type PromptLibrarySource,
  type PromptMediaType,
  type UserPromptInput,
  type UserPromptItem,
};

const envApiBase = (import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL;
const apiBase =
  envApiBase && envApiBase.trim().length > 0
    ? envApiBase.trim().replace(/\/+$/, '')
    : 'http://localhost:4000';

export type PromptFavorite = {
  source: PromptLibrarySource;
  promptId: string;
  createdAt: string;
};

const readJson = async <T>(response: Response): Promise<T> => {
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const payload = await response.json();
      const candidate = payload?.message || payload?.error;
      message = Array.isArray(candidate) ? candidate.join('；') : candidate || message;
    } catch {}
    throw new Error(message);
  }
  return response.json() as Promise<T>;
};

const addQuery = (path: string, values: Record<string, string | number | undefined>): string =>
  buildPromptLibraryUrl(apiBase, path, values);

export const promptLibraryApi = {
  async listMine(input: { query?: string; mediaType?: PromptMediaType } = {}): Promise<UserPromptItem[]> {
    const response = await fetchWithAuth(addQuery('/api/prompt-library/mine', input));
    return readJson<UserPromptItem[]>(response);
  },

  async createMine(input: UserPromptInput): Promise<UserPromptItem> {
    const response = await fetchWithAuth(`${apiBase}/api/prompt-library/mine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return readJson<UserPromptItem>(response);
  },

  async updateMine(id: string, input: Partial<UserPromptInput>): Promise<UserPromptItem> {
    const response = await fetchWithAuth(`${apiBase}/api/prompt-library/mine/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    return readJson<UserPromptItem>(response);
  },

  async removeMine(id: string): Promise<{ ok: true }> {
    const response = await fetchWithAuth(`${apiBase}/api/prompt-library/mine/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return readJson<{ ok: true }>(response);
  },

  async listFavorites(): Promise<PromptFavorite[]> {
    const response = await fetchWithAuth(`${apiBase}/api/prompt-library/favorites`);
    return readJson<PromptFavorite[]>(response);
  },

  async setFavorite(source: PromptLibrarySource, promptId: string, favorite: boolean): Promise<void> {
    const response = await fetchWithAuth(
      `${apiBase}/api/prompt-library/favorites/${source}/${encodeURIComponent(promptId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorite }),
      },
    );
    await readJson(response);
  },
};
