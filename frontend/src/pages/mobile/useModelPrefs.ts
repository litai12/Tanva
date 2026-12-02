// /m 生成设置的本机存储与目录同步（组件见 ModelSettingsSheet）。
import { useEffect, useState } from 'react';
import { mobileChatApi, type MobileModelCatalog, type MobileModelPrefs } from '../../services/mobileChatApi';

const STORAGE_KEY = 'tanva:m:model-prefs';
const AUTO = 'auto';

export function readModelPrefs(): MobileModelPrefs | null {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
}
function writeModelPrefs(prefs: MobileModelPrefs) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* 隐私模式：只在本次会话生效 */ }
}

/** 目录变了（模型下架、规格收窄）时，把本机设置收敛到目录里还有的值。 */
function normalize(prefs: MobileModelPrefs | null, catalog: MobileModelCatalog): MobileModelPrefs {
  const d = catalog.defaults;
  const p = prefs ?? d;
  const inList = (v: string | undefined, list: string[], fallback: string) => (v && list.includes(v) ? v : fallback);
  const chatModel = inList(p.chatModel, catalog.chat.map((c) => c.modelKey), d.chatModel);
  const image = catalog.image.find((m) => m.modelKey === p.image?.model) ?? catalog.image.find((m) => m.modelKey === d.image.model) ?? catalog.image[0];
  const quality = image.qualities.length ? inList(p.image?.quality, image.qualities, 'high') : undefined;
  const video = p.video?.model === AUTO ? null : catalog.video.find((m) => m.modelKey === p.video?.model) ?? null;
  const videoRatios = video?.aspectRatios ?? catalog.video[0]?.aspectRatios ?? [];
  const videoResolutions = video?.resolutions ?? catalog.video[0]?.resolutions ?? [];
  return {
    chatModel,
    image: { model: image.modelKey, aspectRatio: inList(p.image?.aspectRatio, [AUTO, ...image.aspectRatios], AUTO),
      resolution: inList(p.image?.resolution, image.resolutions, d.image.resolution), ...(quality ? { quality } : {}) },
    video: { model: video?.modelKey ?? AUTO, aspectRatio: inList(p.video?.aspectRatio, [AUTO, ...videoRatios], AUTO),
      resolution: inList(p.video?.resolution, videoResolutions, d.video.resolution) },
  };
}

/** 目录与当前设置：组件挂载即拉目录，拿不到目录时不带设置发送（服务端用默认）。 */
export function useModelPrefs() {
  const [catalog, setCatalog] = useState<MobileModelCatalog | null>(null);
  const [error, setError] = useState('');
  const [prefs, setPrefs] = useState<MobileModelPrefs | null>(readModelPrefs);
  const load = () => {
    setError('');
    mobileChatApi.models().then((c) => { setCatalog(c); setPrefs((p) => normalize(p, c)); }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  useEffect(load, []);
  const update = (next: MobileModelPrefs) => { const fixed = catalog ? normalize(next, catalog) : next; setPrefs(fixed); writeModelPrefs(fixed); };
  return { catalog, error, prefs: catalog ? prefs : null, update, retry: load };
}

