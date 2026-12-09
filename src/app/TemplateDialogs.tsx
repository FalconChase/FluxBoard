import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { builtinTemplates } from './builtinTemplates';
import { ConfirmDialog } from './ConfirmDialog';
import { TrashIcon, iconButtonStyle } from './listRowStyles';
import { STYLE_DETAILS, TEMPLATE_STYLES, aspectLabel, deleteTemplate, loadTemplates, styleOf, type Template, type TemplateStyle } from './templates';
import { theme } from './theme';

/** Backdrop and panel shared by the template dialogs and the projects hub.
 * Esc or a click outside closes. */
export function Modal({
  title,
  width,
  height,
  closeButton,
  onClose,
  children,
}: {
  title: string;
  width: number;
  height?: number;
  closeButton?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div onMouseDown={onClose} style={backdropStyle}>
      <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()} style={{ ...panelStyle, width, height }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
          {closeButton && (
            <button type="button" onClick={onClose} title="Close (Esc)" aria-label="Close" style={{ ...buttonStyle, padding: '2px 9px' }}>
              ✕
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

function Actions({ confirmLabel, disabled, onCancel }: { confirmLabel: string; disabled: boolean; onCancel: () => void }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
      <button type="button" onClick={onCancel} style={buttonStyle}>
        Cancel
      </button>
      <button type="submit" disabled={disabled} style={{ ...buttonStyle, background: theme.accent, color: '#fff', fontWeight: 600, opacity: disabled ? 0.5 : 1 }}>
        {confirmLabel}
      </button>
    </div>
  );
}

export function SaveTemplateDialog({
  defaultName,
  defaultStyle,
  thumbnail,
  aspect,
  onSave,
  onCancel,
}: {
  defaultName: string;
  /** The shelf the board looks like it belongs on. */
  defaultStyle: TemplateStyle;
  thumbnail: string;
  aspect: string;
  onSave: (name: string, description: string, style: TemplateStyle) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState('');
  const [style, setStyle] = useState<TemplateStyle>(defaultStyle);
  return (
    <Modal title="Save as template" width={380} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim(), description.trim(), style);
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <Thumbnail src={thumbnail} aspect={aspect} />
        <label style={fieldStyle}>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
        </label>
        <label style={fieldStyle}>
          Style
          <select value={style} onChange={(e) => setStyle(e.target.value as TemplateStyle)} style={inputStyle}>
            {TEMPLATE_STYLES.map((s) => (
              <option key={s} value={s}>
                {STYLE_DETAILS[s].label}
              </option>
            ))}
          </select>
        </label>
        <label style={fieldStyle}>
          Description (optional)
          <textarea value={description} rows={2} onChange={(e) => setDescription(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
        </label>
        <Actions confirmLabel="Save template" disabled={!name.trim()} onCancel={onCancel} />
      </form>
    </Modal>
  );
}

/** Asked on the first Save of a project made from a template. */
export function NameProjectDialog({ defaultName, onSave, onCancel }: { defaultName: string; onSave: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(defaultName);
  return (
    <Modal title="Name this project" width={360} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
      >
        <div style={{ fontSize: 12, color: theme.text2 }}>This project came from a template. The template itself stays as it is.</div>
        <label style={fieldStyle}>
          Project name
          <input autoFocus onFocus={(e) => e.target.select()} value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
        </label>
        <Actions confirmLabel="Save project" disabled={!name.trim()} onCancel={onCancel} />
      </form>
    </Modal>
  );
}

/** Saved and built-in templates as cards; clicking one starts a project. */
export function TemplateGallery({ onUse, onConfirmingChange }: { onUse: (t: Template) => void; onConfirmingChange: (confirming: boolean) => void }) {
  const builtins = useMemo(() => builtinTemplates(), []);
  const [custom, setCustom] = useState<Template[] | null>(null);
  const [doomed, setDoomed] = useState<Template | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<TemplateStyle | 'all'>('all');
  useEffect(() => {
    void loadTemplates().then(setCustom);
  }, []);
  useEffect(() => {
    onConfirmingChange(doomed !== null);
    return () => onConfirmingChange(false);
  }, [doomed, onConfirmingChange]);

  async function confirmDelete(t: Template): Promise<void> {
    setDoomed(null);
    const ok = await deleteTemplate(t.id);
    setError(ok ? '' : `Could not delete “${t.name}”`);
    setCustom(await loadTemplates());
  }

  const card = (t: Template) => (
    <div key={t.id} style={{ position: 'relative', display: 'flex' }}>
      <button type="button" onClick={() => onUse(t)} title={`New project from “${t.name}”`} style={cardStyle}>
        <Thumbnail src={t.info.thumbnail} aspect={aspectLabel(t.info.format)} />
        <span style={{ fontSize: 12, fontWeight: 700 }}>{t.name}</span>
        <span style={{ fontSize: 11, color: theme.text3 }}>{t.info.description}</span>
      </button>
      {!t.builtin && (
        <button type="button" onClick={() => setDoomed(t)} title={`Delete template “${t.name}”`} style={{ ...iconButtonStyle, position: 'absolute', top: 10, left: 10, background: theme.bgPanel }}>
          <TrashIcon />
        </button>
      )}
    </div>
  );

  const all = useMemo(() => [...(custom ?? []), ...builtins], [custom, builtins]);
  const shown = TEMPLATE_STYLES.filter((s) => filter === 'all' || filter === s);
  const count = (s: TemplateStyle | 'all'): number => (s === 'all' ? all.length : all.filter((t) => styleOf(t) === s).length);

  return (
    <>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="tablist" aria-label="Template style">
        {(['all', ...TEMPLATE_STYLES] as const).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} onClick={() => setFilter(s)} style={{ ...chipStyle, ...(filter === s ? chipOnStyle : {}) }}>
            {s === 'all' ? 'All' : STYLE_DETAILS[s].label} <span style={{ opacity: 0.7 }}>{count(s)}</span>
          </button>
        ))}
      </div>
      {custom === null && <div style={noteStyle}>Loading…</div>}
      {shown.map((s) => {
        const here = all.filter((t) => styleOf(t) === s);
        return (
          <section key={s} aria-label={STYLE_DETAILS[s].label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div>
              <div style={headingStyle}>{STYLE_DETAILS[s].label}</div>
              <div style={noteStyle}>{STYLE_DETAILS[s].blurb}</div>
            </div>
            {here.length === 0 ? <div style={noteStyle}>None yet. Use “Save Current as Template…” on a board of this style.</div> : <div style={gridStyle}>{here.map(card)}</div>}
          </section>
        );
      })}
      {error && <div style={{ fontSize: 12, color: theme.danger }}>{error}</div>}
      {doomed && (
        <ConfirmDialog
          title="Delete template"
          message={`Delete the template “${doomed.name}”? Projects already made from it are not affected.`}
          confirmLabel="Delete"
          onConfirm={() => void confirmDelete(doomed)}
          onCancel={() => setDoomed(null)}
        />
      )}
    </>
  );
}

function Thumbnail({ src, aspect }: { src: string; aspect: string }) {
  return (
    <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 130, background: theme.bgPanel2, borderRadius: 6, overflow: 'hidden' }}>
      {src ? <img src={src} alt="" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <span style={noteStyle}>No preview</span>}
      <span style={badgeStyle}>{aspect}</span>
    </span>
  );
}

const backdropStyle: CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 };
const panelStyle: CSSProperties = {
  maxWidth: '92vw',
  maxHeight: '88vh',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  background: theme.bgPanel,
  color: theme.text1,
  border: `1px solid ${theme.borderStrong}`,
  borderRadius: 10,
  padding: 18,
  boxShadow: '0 12px 40px rgba(0,0,0,0.4)',
  fontFamily: 'system-ui, sans-serif',
};
export const buttonStyle: CSSProperties = { padding: '6px 14px', fontSize: 13, borderRadius: 6, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer' };
const fieldStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 600, color: theme.text2 };
export const inputStyle: CSSProperties = { fontSize: 13, fontFamily: 'inherit', padding: '6px 8px', borderRadius: 6, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1 };
const gridStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10 };
const cardStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: 6,
  textAlign: 'left',
  borderRadius: 8,
  border: `1px solid ${theme.borderStrong}`,
  background: theme.bgPanel,
  color: theme.text1,
  cursor: 'pointer',
  fontFamily: 'inherit',
};
const chipStyle: CSSProperties = { padding: '4px 11px', fontSize: 12, borderRadius: 14, border: `1px solid ${theme.borderStrong}`, background: theme.bgPanel2, color: theme.text1, cursor: 'pointer', fontFamily: 'inherit' };
const chipOnStyle: CSSProperties = { background: theme.accent, color: '#fff', fontWeight: 600 };
const headingStyle: CSSProperties = { fontSize: 11, fontWeight: 700, color: theme.text3, textTransform: 'uppercase', letterSpacing: 0.4 };
export const noteStyle: CSSProperties = { fontSize: 11, color: theme.text3 };
const badgeStyle: CSSProperties = { position: 'absolute', right: 4, top: 4, padding: '1px 6px', borderRadius: 8, background: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: 10, fontWeight: 700 };
