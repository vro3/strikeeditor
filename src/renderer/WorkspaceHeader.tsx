import { useEffect, useRef, useState, type ReactNode } from 'react';
import ppMark from './assets/pp-mark.svg';

const ATMOSPHERES = ['midnight', 'dusk', 'sundown', 'sunrise'] as const;
type Atmosphere = (typeof ATMOSPHERES)[number];
const THEME_KEY = 'strikeeditor.theme';

function loadAtmosphere(): Atmosphere {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return ATMOSPHERES.find((value) => value === saved) ?? 'midnight';
  } catch { return 'midnight'; }
}
export type StrikeView = 'kits' | 'instruments' | 'sd';

const VIEWS: Array<{ id: StrikeView; label: string; icon: string }> = [
  { id: 'kits', label: 'Kits', icon: 'M3 3h5v5H3z M12 3h5v5h-5z M3 12h5v5H3z M12 12h5v5h-5z' },
  { id: 'instruments', label: 'Instruments', icon: 'M4 15h3v-5H4z M9 15h3V5H9z M14 15h3V8h-3z' },
  { id: 'sd', label: 'SD Card', icon: 'M5 3h7l3 3v11H5z M8 3v4h4' },
];

export function WorkspaceHeader({
  view,
  onView,
  source,
  connected,
  dirty,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  children,
}: {
  view: StrikeView;
  onView: (view: StrikeView) => void;
  source: string;
  connected: boolean;
  dirty: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  children?: ReactNode;
}) {
  const [atmosphere, setAtmosphere] = useState<Atmosphere>(loadAtmosphere);
  const settings = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = atmosphere;
    try { localStorage.setItem(THEME_KEY, atmosphere); } catch { /* the theme still applies for this session */ }
  }, [atmosphere]);

  return (
    <header className="topbar">
      <div className="suite-id">
        <img src={ppMark} alt="" />
        Strike Editor
      </div>

      <nav className="viewtabs" aria-label="Workspaces">
        {VIEWS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => onView(id)}
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={icon} />
            </svg>
            {label}
          </button>
        ))}
      </nav>

      <div className="topbar-tools">
        <div className="devicechip" title={source}>
          <span className={`dot${connected ? ' live' : ''}`} aria-hidden="true" />
          <span className="device-name">{source}</span>
          {dirty && <span className="dirty-dot" role="img" aria-label="Unsaved changes" />}
        </div>
        <div className="history-tools" role="group" aria-label="Edit history">
          <button
            type="button"
            className="btn icon-control"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Cmd+Z)"
            aria-label="Undo"
          >
            ↶
          </button>
          <button
            type="button"
            className="btn icon-control"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Cmd+Shift+Z)"
            aria-label="Redo"
          >
            ↷
          </button>
        </div>
        {children && <div className="file-tools">{children}</div>}
      </div>

      <button type="button" className="gear" title="Settings" aria-label="Settings" aria-haspopup="dialog" onClick={() => settings.current?.showModal()}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.671 4.136a2.34 2.34 0 0 1 4.658 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.658 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831 2.34 2.34 0 0 1 2.33-4.033 2.34 2.34 0 0 0 3.32-1.915Z"/><circle cx="12" cy="12" r="3"/></svg>
      </button>
      <dialog className="settings-dialog" ref={settings} aria-label="Settings">
        <h2>Settings</h2>
        <label>Theme <select aria-label="Theme" value={atmosphere} onChange={(event) => setAtmosphere(event.target.value as Atmosphere)}>
          {ATMOSPHERES.map((value) => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
        </select></label>
        <button type="button" className="btn" onClick={() => settings.current?.close()}>Done</button>
      </dialog>
    </header>
  );
}
