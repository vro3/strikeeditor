import { useEffect, useState, type ReactNode } from 'react';
import ppMark from './assets/pp-mark.svg';

const ATMOSPHERES = ['dusk', 'twilight', 'sundown', 'sunrise'] as const;
type Atmosphere = (typeof ATMOSPHERES)[number];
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
  const [atmosphere, setAtmosphere] = useState<Atmosphere>('dusk');

  useEffect(() => {
    document.documentElement.dataset.theme = atmosphere;
  }, [atmosphere]);

  return (
    <header className="topbar">
      <div className="wordmark">
        <img src={ppMark} alt="" className="brand-mark-img" aria-hidden="true" />
        <div className="wordmark-stack">
          <span className="eyebrow">PERFORMANCE PERCUSSION</span>
          <span className="app-title">Strike Editor</span>
        </div>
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

      <div className="atmosphere" role="group" aria-label="Atmosphere">
        {ATMOSPHERES.map((value) => {
          const label = value[0].toUpperCase() + value.slice(1);
          return (
            <button
              key={value}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={value === atmosphere}
              className={`atmosphere-${value}`}
              onClick={() => setAtmosphere(value)}
            >
              <span />
            </button>
          );
        })}
      </div>
    </header>
  );
}
