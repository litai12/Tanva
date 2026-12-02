// /m 生成设置：对话模型、图片模型（画幅 / 分辨率 / 质量）、视频模型（画幅 / 分辨率）。
// 12-01 用户：参考 TapCanvas，给 m 站加选择对话模型 & 图片模型 & 视频模型，包括对应尺寸和分辨率。
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, SlidersHorizontal, X } from 'lucide-react';
import type { MobileModelCatalog, MobileModelPrefs } from '../../services/mobileChatApi';
import type { useModelPrefs } from './useModelPrefs';

const AUTO = 'auto';

function Chips({ label, value, options, onPick }: { label: string; value: string; options: Array<{ value: string; label: string }>; onPick: (v: string) => void }) {
  return (
    <div className="mt-3">
      <div className="mb-1.5 text-xs text-white/50">{label}</div>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" onClick={() => onPick(o.value)}
            className={`h-8 rounded-full border px-3 text-[13px] ${o.value === value ? 'border-white bg-white text-[#1B1D1B]' : 'border-white/15 text-white/80'}`}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

function ModelList({ items, value, onPick }: { items: Array<{ value: string; label: string; hint?: string }>; value: string; onPick: (v: string) => void }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10">
      {items.map((item, i) => (
        <button key={item.value} type="button" onClick={() => onPick(item.value)}
          className={`flex w-full items-center gap-3 px-4 py-3 text-left ${i ? 'border-t border-white/[0.06]' : ''} ${item.value === value ? 'bg-white/[0.06]' : ''}`}>
          <span className="min-w-0 flex-1"><span className="block truncate text-[14px] text-white">{item.label}</span>
            {item.hint && <span className="mt-0.5 block truncate text-xs text-white/45">{item.hint}</span>}</span>
          {item.value === value && <Check className="h-4 w-4 shrink-0 text-white" />}
        </button>
      ))}
    </div>
  );
}

const ratioLabel = (v: string, autoText: string) => (v === AUTO ? autoText : v);

export function ModelSettingsButton({ state, disabled }: { state: ReturnType<typeof useModelPrefs>; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const { catalog, prefs } = state;
  const summary = useMemo(() => {
    if (!catalog || !prefs) return state.error ? '模型目录加载失败' : '加载模型…';
    const chat = catalog.chat.find((c) => c.modelKey === prefs.chatModel)?.label ?? '小T';
    const image = catalog.image.find((m) => m.modelKey === prefs.image.model)?.label ?? '';
    return `${chat} · ${image}`;
  }, [catalog, prefs, state.error]);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => (catalog ? setOpen(true) : state.retry())}
        className="mb-2 flex h-8 max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 text-xs text-white/75">
        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{summary}</span>
        {catalog ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : state.error ? null : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      </button>
      {open && catalog && prefs && <Sheet catalog={catalog} prefs={prefs} onChange={state.update} onClose={() => setOpen(false)} />}
    </>
  );
}

function Sheet({ catalog, prefs, onChange, onClose }: { catalog: MobileModelCatalog; prefs: MobileModelPrefs; onChange: (p: MobileModelPrefs) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'chat' | 'image' | 'video'>('chat');
  const image = catalog.image.find((m) => m.modelKey === prefs.image.model) ?? catalog.image[0];
  const video = catalog.video.find((m) => m.modelKey === prefs.video.model);
  const videoSpec = video ?? catalog.video[0];
  const setImage = (patch: Partial<MobileModelPrefs['image']>) => onChange({ ...prefs, image: { ...prefs.image, ...patch } });
  const setVideo = (patch: Partial<MobileModelPrefs['video']>) => onChange({ ...prefs, video: { ...prefs.video, ...patch } });
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end bg-black/60" onClick={onClose}>
      <div className="max-h-[85dvh] w-full overflow-y-auto rounded-t-[28px] border-t border-white/10 bg-[#1E1E1E] px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 text-white"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[16px] font-medium">生成设置</span>
          <button type="button" aria-label="关闭" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06]"><X className="h-4 w-4" /></button>
        </div>
        <div className="mb-4 grid grid-cols-3 rounded-full bg-white/[0.06] p-1 text-[13px]">
          {([['chat', '对话'], ['image', '图片'], ['video', '视频']] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)} className={`h-8 rounded-full ${tab === key ? 'bg-white text-[#1B1D1B]' : 'text-white/70'}`}>{label}</button>
          ))}
        </div>
        {tab === 'chat' && (<>
          <ModelList value={prefs.chatModel} onPick={(v) => onChange({ ...prefs, chatModel: v })}
            items={catalog.chat.map((c) => ({ value: c.modelKey, label: c.label, hint: c.billing === 'fixed' ? '默认 · 每轮固定积分' : '按实际用量扣积分' }))} />
          <p className="mt-3 text-xs leading-5 text-white/45">{catalog.notes.chat}</p>
        </>)}
        {tab === 'image' && (<>
          <ModelList value={image.modelKey} onPick={(v) => setImage({ model: v })}
            items={catalog.image.map((m) => ({ value: m.modelKey, label: m.label, hint: m.description }))} />
          <Chips label="画幅" value={prefs.image.aspectRatio} onPick={(v) => setImage({ aspectRatio: v })}
            options={[AUTO, ...image.aspectRatios].map((v) => ({ value: v, label: ratioLabel(v, '自动') }))} />
          <Chips label="分辨率" value={prefs.image.resolution} onPick={(v) => setImage({ resolution: v })}
            options={image.resolutions.map((v) => ({ value: v, label: v }))} />
          {image.qualities.length > 0 && <Chips label="质量" value={prefs.image.quality ?? 'high'} onPick={(v) => setImage({ quality: v })}
            options={image.qualities.map((v) => ({ value: v, label: v }))} />}
          <p className="mt-3 text-xs leading-5 text-white/45">画幅选「自动」时由小T按内容定；对话里明确说了画幅（如“做成横版”）以对话为准。</p>
        </>)}
        {tab === 'video' && (<>
          <ModelList value={prefs.video.model} onPick={(v) => setVideo({ model: v })}
            items={[{ value: AUTO, label: '自动', hint: catalog.notes.videoAuto }, ...catalog.video.map((m) => ({ value: m.modelKey, label: m.label, hint: m.description }))]} />
          {videoSpec && <>
            <Chips label="画幅" value={prefs.video.aspectRatio} onPick={(v) => setVideo({ aspectRatio: v })}
              options={[AUTO, ...videoSpec.aspectRatios].map((v) => ({ value: v, label: ratioLabel(v, '自动（成片 9:16，复刻跟随原片）') }))} />
            <Chips label="分辨率" value={prefs.video.resolution} onPick={(v) => setVideo({ resolution: v })}
              options={videoSpec.resolutions.map((v) => ({ value: v, label: v }))} />
          </>}
          <p className="mt-3 text-xs leading-5 text-white/45">编辑原视频固定用 Seedance 2.5，画幅跟随原视频。</p>
        </>)}
      </div>
    </div>,
    document.body,
  );
}
