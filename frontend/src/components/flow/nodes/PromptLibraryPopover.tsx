import React from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen, Check, Edit3, Image as ImageIcon, Loader2,
  Play, Plus, Search, Star, Trash2, UploadCloud, Video, X,
} from 'lucide-react';
import { useLocaleText } from '@/utils/localeText';
import { imageUploadService } from '@/services/imageUploadService';
import {
  promptLibraryApi,
  type PromptMediaType,
  type UserPromptInput,
  type UserPromptItem,
} from '@/services/promptLibraryApi';
import { customFavoriteKey as favoriteKey, migrateLegacyPrompts } from '@/services/promptLibraryMigration';
import './PromptLibraryPopover.css';

export type PromptLibraryApplyMode = 'replace' | 'append';

type PromptLibraryPopoverProps = {
  open: boolean;
  dark: boolean;
  /** Open the library directly in the personal-prompt editor. */
  startInCreate?: boolean;
  /** Optional prompt text to seed when creating from a Prompt node. */
  initialPromptText?: string;
  onClose: () => void;
  onApply: (prompt: string, mode: PromptLibraryApplyMode) => void;
};

type MediaFilter = 'all' | PromptMediaType;
type EditorDraft = UserPromptInput;

const EMPTY_DRAFT: EditorDraft = {
  title: '', description: '', promptText: '', mediaType: 'image', previewUrl: '',
};

const mediaLabel = (
  mediaType: MediaFilter,
  lt: (zh: string, en: string) => string,
): string => {
  if (mediaType === 'image') return lt('图片', 'Image');
  if (mediaType === 'video') return lt('视频', 'Video');
  return lt('全部', 'All');
};

function PromptMediaPreview({
  type, url, title,
}: {
  type: PromptMediaType;
  url: string | null;
  title: string;
}) {
  const [imageFailed, setImageFailed] = React.useState(false);

  React.useEffect(() => {
    setImageFailed(false);
  }, [url]);

  if (!url || imageFailed) {
    return (
      <div className={`tanva-prompt-library__placeholder is-${type}`}>
        {type === 'video' ? <Video size={28} /> : <ImageIcon size={28} />}
        <span>{title}</span>
      </div>
    );
  }

  return (
    <img
      className="tanva-prompt-library__media"
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setImageFailed(true)}
    />
  );
}

function SkeletonCards() {
  return (
    <div className="tanva-prompt-library__grid" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <div className="tanva-prompt-library__skeleton" key={index}><span /><i /><i /></div>
      ))}
    </div>
  );
}

export default function PromptLibraryPopover({
  open,
  dark,
  startInCreate = false,
  initialPromptText = '',
  onClose,
  onApply,
}: PromptLibraryPopoverProps): React.ReactPortal | null {
  const { lt } = useLocaleText();
  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = React.useState('');
  const [mediaType, setMediaType] = React.useState<MediaFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = React.useState(false);
  const [applyMode, setApplyMode] = React.useState<PromptLibraryApplyMode>('replace');
  const [favorites, setFavorites] = React.useState<Set<string>>(new Set());
  const [mine, setMine] = React.useState<UserPromptItem[]>([]);
  const [loadingMine, setLoadingMine] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<EditorDraft>(EMPTY_DRAFT);
  const [coverFile, setCoverFile] = React.useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = React.useState('');
  const [error, setError] = React.useState('');
  const [formError, setFormError] = React.useState('');
  const createInitRef = React.useRef(false);
  const mutationVersionRef = React.useRef(0);

  const resetEditor = React.useCallback(() => {
    setEditorOpen(false);
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setCoverFile(null);
    setCoverPreviewUrl((current) => {
      if (current.startsWith('blob:')) URL.revokeObjectURL(current);
      return '';
    });
    setFormError('');
  }, []);

  React.useEffect(() => () => {
    if (coverPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(coverPreviewUrl);
  }, [coverPreviewUrl]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (editorOpen) resetEditor(); else onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [editorOpen, onClose, open, resetEditor]);

  React.useEffect(() => {
    if (!open) return;
    setError('');
    setLoadingMine(true);
    let active = true;
    const loadVersion = mutationVersionRef.current;
    Promise.all([promptLibraryApi.listMine(), promptLibraryApi.listFavorites()])
      .then(async ([items, saved]) => {
        const migrated = await migrateLegacyPrompts(items, { api: promptLibraryApi });
        if (!active) return;
        setMine((current) => {
          if (mutationVersionRef.current === loadVersion) return migrated.items;
          const existingIds = new Set(current.map((item) => item.id));
          return [...current, ...migrated.items.filter((item) => !existingIds.has(item.id))];
        });
        setFavorites(new Set([
          ...saved.filter((item) => item.source === 'custom').map((item) => favoriteKey(item.promptId)),
          ...migrated.favoriteKeys,
        ]));
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : lt('个人提示词加载失败', 'Failed to load your prompts'));
      })
      .finally(() => { if (active) setLoadingMine(false); });
    return () => { active = false; };
  }, [lt, open]);

  React.useEffect(() => {
    if (!open) {
      setQuery('');
      setFavoritesOnly(false);
      resetEditor();
    }
  }, [open, resetEditor]);

  React.useEffect(() => {
    if (!editorOpen) return;
    const frame = window.requestAnimationFrame(() => titleInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [editorOpen]);

  const filteredMine = React.useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return mine.filter((item) => {
      if (mediaType !== 'all' && item.mediaType !== mediaType) return false;
      if (favoritesOnly && !favorites.has(favoriteKey(item.id))) return false;
      if (!normalizedQuery) return true;
      return `${item.title} ${item.description || ''} ${item.promptText}`.toLocaleLowerCase().includes(normalizedQuery);
    });
  }, [favorites, favoritesOnly, mediaType, mine, query]);

  const mediaCounts = React.useMemo(() => {
    let image = 0;
    let video = 0;
    mine.forEach((item) => {
      if (item.mediaType === 'video') video += 1; else image += 1;
    });
    return { all: mine.length, image, video };
  }, [mine]);

  const toggleFavorite = React.useCallback(async (id: string) => {
    const key = favoriteKey(id);
    const nextValue = !favorites.has(key);
    setFavorites((current) => {
      const next = new Set(current);
      if (nextValue) next.add(key); else next.delete(key);
      return next;
    });
    try {
      await promptLibraryApi.setFavorite('custom', id, nextValue);
    } catch (reason) {
      setFavorites((current) => {
        const next = new Set(current);
        if (nextValue) next.delete(key); else next.add(key);
        return next;
      });
      setError(reason instanceof Error ? reason.message : lt('常用状态保存失败', 'Failed to save favorite'));
    }
  }, [favorites, lt]);

  const startCreate = React.useCallback((seedPromptText = '') => {
    setEditingId(null);
    setDraft({
      ...EMPTY_DRAFT,
      mediaType: mediaType === 'all' ? 'image' : mediaType,
      promptText: seedPromptText,
    });
    setCoverFile(null);
    setCoverPreviewUrl('');
    setFormError('');
    setEditorOpen(true);
  }, [mediaType]);

  // The Prompt node's plus button reuses this editor, while the book button
  // continues to open the normal browse view. Guard with a ref so changes to
  // the surrounding filters do not reset a draft that the user is editing.
  React.useEffect(() => {
    if (!open || !startInCreate) {
      createInitRef.current = false;
      return;
    }
    if (createInitRef.current) return;
    createInitRef.current = true;
    startCreate(initialPromptText);
  }, [initialPromptText, open, startCreate, startInCreate]);

  const startEdit = React.useCallback((item: UserPromptItem) => {
    setEditingId(item.id);
    setDraft({
      title: item.title,
      description: item.description || '',
      promptText: item.promptText,
      mediaType: item.mediaType,
      previewUrl: item.previewUrl || '',
    });
    setCoverFile(null);
    setCoverPreviewUrl(item.previewUrl || '');
    setFormError('');
    setEditorOpen(true);
  }, []);

  const chooseCover = React.useCallback((file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError(lt('请选择图片作为封面', 'Choose an image for the cover'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setFormError(lt('封面图片不能超过 12MB', 'Cover image must be 12MB or smaller'));
      return;
    }
    setFormError('');
    setCoverFile(file);
    setCoverPreviewUrl((current) => {
      if (current.startsWith('blob:')) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
  }, [lt]);

  const removeCover = React.useCallback(() => {
    setCoverFile(null);
    setDraft((current) => ({ ...current, previewUrl: '' }));
    setCoverPreviewUrl((current) => {
      if (current.startsWith('blob:')) URL.revokeObjectURL(current);
      return '';
    });
  }, []);

  const saveCustomItem = React.useCallback(async () => {
    const title = draft.title.trim();
    const promptText = draft.promptText.trim();
    if (!title || !promptText) {
      setFormError(lt('请填写名称和提示词内容', 'Add both a name and prompt content'));
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      let previewUrl = draft.previewUrl?.trim() || '';
      if (coverFile) {
        const uploaded = await imageUploadService.uploadImageFile(coverFile, {
          dir: 'prompt-library/covers/',
          maxFileSize: 12 * 1024 * 1024,
          fileName: coverFile.name,
        });
        if (!uploaded.success || !uploaded.asset?.url) {
          throw new Error(uploaded.error || lt('封面上传失败', 'Cover upload failed'));
        }
        previewUrl = uploaded.asset.url;
      }
      const input: UserPromptInput = {
        title,
        description: draft.description?.trim() || '',
        promptText,
        mediaType: draft.mediaType,
        previewUrl,
      };
      if (editingId) {
        const updated = await promptLibraryApi.updateMine(editingId, input);
        mutationVersionRef.current += 1;
        setMine((current) => current.map((item) => item.id === updated.id ? updated : item));
      } else {
        const created = await promptLibraryApi.createMine(input);
        mutationVersionRef.current += 1;
        setMine((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      }
      resetEditor();
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : lt('保存失败，请重试', 'Save failed, please retry'));
    } finally {
      setSaving(false);
    }
  }, [coverFile, draft, editingId, lt, resetEditor]);

  const deleteCustomItem = React.useCallback(async (item: UserPromptItem) => {
    if (!window.confirm(lt(`确认删除“${item.title}”吗？`, `Delete “${item.title}”?`))) return;
    setError('');
    try {
      await promptLibraryApi.removeMine(item.id);
      mutationVersionRef.current += 1;
      setMine((current) => current.filter((candidate) => candidate.id !== item.id));
      setFavorites((current) => {
        const next = new Set(current);
        next.delete(favoriteKey(item.id));
        return next;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : lt('删除失败，请重试', 'Delete failed, please retry'));
    }
  }, [lt]);

  const applyPrompt = React.useCallback((prompt: string) => {
    onApply(prompt, applyMode);
    onClose();
  }, [applyMode, onApply, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`tanva-prompt-library-overlay notranslate nodrag nopan${dark ? ' is-dark' : ''}`}
      translate="no"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        className="tanva-prompt-library"
        role="dialog"
        aria-modal="true"
        aria-label={lt('提示词库', 'Prompt library')}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="tanva-prompt-library__header">
          <div className="tanva-prompt-library__heading">
            <div><h2>{lt('我的提示词', 'My prompts')}</h2><p>{lt('管理并复用已保存的提示词，点击直接带进当前 Prompt', 'Manage and reuse your saved prompts directly in this Prompt')}</p></div>
          </div>
          <button type="button" className="tanva-prompt-library__icon-button" aria-label={lt('关闭', 'Close')} onClick={onClose}><X size={21} /></button>
        </header>

        <div className="tanva-prompt-library__toolbar">
          <label className="tanva-prompt-library__search">
            <Search size={17} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={lt('搜索名称、描述或提示词', 'Search title, description, or prompt')} />
            {query ? <button type="button" aria-label={lt('清空搜索', 'Clear')} onClick={() => setQuery('')}><X size={14} /></button> : null}
          </label>
          <button type="button" className={`tanva-prompt-library__favorite-filter${favoritesOnly ? ' is-active' : ''}`} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((current) => !current)}>
            <Star size={16} fill={favoritesOnly ? 'currentColor' : 'none'} />{lt('常用', 'Saved')}
          </button>
          <button type="button" className="tanva-prompt-library__new-button" onClick={() => startCreate()}><Plus size={16} />{lt('新建', 'New')}</button>
        </div>

        <div className="tanva-prompt-library__filters">
          <div className="tanva-prompt-library__media-tabs" role="group" aria-label={lt('素材类型', 'Media type')}>
            {(['all', 'image', 'video'] as const).map((value) => (
              <button type="button" key={value} className={mediaType === value ? 'is-active' : ''} onClick={() => setMediaType(value)}>
                {value === 'image' ? <ImageIcon size={14} /> : value === 'video' ? <Video size={14} /> : null}
                {mediaLabel(value, lt)}
                <small>{mediaCounts[value]}</small>
              </button>
            ))}
          </div>
          <span className="tanva-prompt-library__account-hint">{lt('已保存到当前账号', 'Saved to your account')}</span>
        </div>

        {error ? <div className="tanva-prompt-library__error" role="alert"><span>{error}</span><button type="button" onClick={() => setError('')}><X size={13} /></button></div> : null}

        <div className="tanva-prompt-library__content">
          {editorOpen ? (
            <section className="tanva-prompt-library__editor" aria-label={editingId ? lt('编辑提示词', 'Edit prompt') : lt('新建提示词', 'Create prompt')}>
              <div className="tanva-prompt-library__editor-heading">
                <div><strong>{editingId ? lt('编辑我的提示词', 'Edit my prompt') : lt('新建我的提示词', 'Create my prompt')}</strong><span>{lt('保存后可在任意设备登录当前账号使用', 'Available on every device signed in to this account')}</span></div>
                <button type="button" onClick={resetEditor} aria-label={lt('取消编辑', 'Cancel')}><X size={18} /></button>
              </div>
              <div className="tanva-prompt-library__editor-grid">
                <label><span>{lt('名称', 'Title')} *</span><input ref={titleInputRef} maxLength={120} value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} placeholder={lt('例如：电影感产品特写', 'e.g. Cinematic product close-up')} /></label>
                <label><span>{lt('素材类型', 'Media type')}</span><select value={draft.mediaType} onChange={(event) => setDraft((current) => ({ ...current, mediaType: event.target.value as PromptMediaType }))}><option value="image">{lt('图片', 'Image')}</option><option value="video">{lt('视频', 'Video')}</option></select></label>
                <label className="is-wide"><span>{lt('描述', 'Description')}</span><input maxLength={1000} value={draft.description || ''} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder={lt('一句话说明适用场景（可选）', 'Describe the use case (optional)')} /></label>
                <label className="is-wide"><span>{lt('提示词', 'Prompt')} *</span><textarea maxLength={50000} value={draft.promptText} onChange={(event) => setDraft((current) => ({ ...current, promptText: event.target.value }))} placeholder={lt('输入要复用的完整提示词…', 'Enter the complete reusable prompt…')} /></label>
                <div className="tanva-prompt-library__cover-field">
                  <span>{lt('卡片封面（可选）', 'Card cover (optional)')}</span>
                  {coverPreviewUrl ? (
                    <div className="tanva-prompt-library__cover-preview">
                      <img src={coverPreviewUrl} alt={lt('封面预览', 'Cover preview')} />
                      <div>
                        <label className="tanva-prompt-library__cover-action">
                          <UploadCloud size={15} />{lt('更换封面', 'Replace cover')}
                          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => chooseCover(event.target.files?.[0] || null)} />
                        </label>
                        <button type="button" className="tanva-prompt-library__cover-remove" onClick={removeCover}><Trash2 size={14} />{lt('移除', 'Remove')}</button>
                      </div>
                    </div>
                  ) : (
                    <label
                      className="tanva-prompt-library__cover-dropzone"
                      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
                      onDrop={(event) => { event.preventDefault(); chooseCover(event.dataTransfer.files?.[0] || null); }}
                    >
                      <UploadCloud size={24} />
                      <strong>{lt('点击或拖入封面图片', 'Click or drop a cover image')}</strong>
                      <small>{lt('支持 JPG、PNG、WebP、GIF，最大 12MB', 'JPG, PNG, WebP, or GIF up to 12MB')}</small>
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => chooseCover(event.target.files?.[0] || null)} />
                    </label>
                  )}
                </div>
              </div>
              <div className="tanva-prompt-library__editor-actions">
                <span role="alert">{formError}</span>
                <button type="button" className="is-secondary" onClick={resetEditor}>{lt('取消', 'Cancel')}</button>
                <button type="button" className="is-primary" disabled={saving} onClick={() => void saveCustomItem()}>{saving ? <Loader2 size={15} className="is-spinning" /> : <Check size={15} />}{lt('保存到账号', 'Save to account')}</button>
              </div>
            </section>
          ) : loadingMine ? <SkeletonCards /> : filteredMine.length > 0 ? (
            <div className="tanva-prompt-library__grid" role="list">
              {filteredMine.map((item) => {
                const saved = favorites.has(favoriteKey(item.id));
                return (
                  <article className="tanva-prompt-library__card is-custom" role="listitem" key={item.id} onClick={() => applyPrompt(item.promptText)}>
                    <div className="tanva-prompt-library__preview">
                      <PromptMediaPreview type={item.previewUrl ? 'image' : item.mediaType} url={item.previewUrl} title={item.title} />
                      <span className={`tanva-prompt-library__type is-${item.mediaType}`}>{item.mediaType === 'video' ? <Play size={11} fill="currentColor" /> : <ImageIcon size={11} />}{mediaLabel(item.mediaType, lt)}</span>
                      <div className="tanva-prompt-library__card-copy"><strong>{item.title}</strong><span>{lt('我的提示词', 'My prompt')}</span></div>
                    </div>
                    <p>{item.description || item.promptText}</p>
                    <div className="tanva-prompt-library__custom-actions">
                      <button type="button" className={saved ? 'is-active' : ''} onClick={(event) => { event.stopPropagation(); void toggleFavorite(item.id); }}><Star size={14} fill={saved ? 'currentColor' : 'none'} />{lt('常用', 'Saved')}</button>
                      <button type="button" onClick={(event) => { event.stopPropagation(); startEdit(item); }}><Edit3 size={14} />{lt('编辑', 'Edit')}</button>
                      <button type="button" className="is-danger" onClick={(event) => { event.stopPropagation(); void deleteCustomItem(item); }}><Trash2 size={14} />{lt('删除', 'Delete')}</button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="tanva-prompt-library__empty">
              <span><BookOpen size={28} /></span>
              <strong>
                {favoritesOnly
                  ? lt('这里还没有常用提示词', 'No saved prompts here yet')
                  : mine.length > 0
                    ? lt('没有找到匹配内容', 'No matching prompts')
                    : lt('还没有保存的提示词', 'No saved prompts yet')}
              </strong>
              <p>
                {favoritesOnly
                  ? lt('点击卡片上的“常用”标记后，会显示在这里。', 'Mark a prompt as Saved to quickly find it here.')
                  : mine.length > 0
                    ? lt('调整搜索词或素材类型后再试。', 'Try another search or media type.')
                    : lt('新建一条并保存到账号，之后可以随时复用。', 'Create one and save it to your account for reuse.')}
              </p>
              {!favoritesOnly ? <button type="button" onClick={() => startCreate()}><Plus size={15} />{lt('新建提示词', 'Create prompt')}</button> : null}
            </div>
          )}
        </div>

        <footer className="tanva-prompt-library__footer">
          <div><span>{lt('点击卡片时', 'On card click')}</span><div role="group">{(['replace', 'append'] as const).map((value) => <button type="button" key={value} className={applyMode === value ? 'is-active' : ''} onClick={() => setApplyMode(value)}>{value === 'replace' ? lt('替换', 'Replace') : lt('追加', 'Append')}</button>)}</div></div>
          <span>{lt('账号云端保存', 'Saved to your account')}</span>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
