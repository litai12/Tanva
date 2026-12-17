export type PromptMediaType = 'image' | 'video';
export type PromptLibrarySource = 'custom';

export type UserPromptItem = {
  id: string;
  title: string;
  description: string | null;
  promptText: string;
  mediaType: PromptMediaType;
  previewUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type UserPromptInput = {
  title: string;
  description?: string;
  promptText: string;
  mediaType: PromptMediaType;
  previewUrl?: string;
};

export const buildPromptLibraryUrl = (
  base: string,
  path: string,
  values: Record<string, string | number | undefined> = {},
): string => {
  const normalizedBase = base.trim().replace(/\/+$/, '');
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && String(value).trim()) params.set(key, String(value));
  });
  const queryString = params.toString();
  return queryString ? `${normalizedBase}${path}?${queryString}` : `${normalizedBase}${path}`;
};
