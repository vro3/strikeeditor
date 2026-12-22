import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  autoMapSamples,
  createEmptyInstrument,
  parseSin,
  serializeSin,
} from 'strike-format/sin.js';
import {
  createEmptyKit,
  parseSkt,
  referencedSinPaths,
  serializeSkt,
} from 'strike-format/skt.js';
import {
  MAX_KIT_RAM_BYTES,
  STRIKE_ZONES,
  type CycleMode,
  type SinSampleEntry,
  type StrikeInstrument,
  type StrikeKit,
  type StrikeKitZone,
} from 'strike-format/types.js';
import { calculateKitRamBytes } from 'strike-format/wav.js';
import { ensureExtension } from 'strike-format/sd.js';
import { decodeAudioFileToStrikeWav, playWavBytes } from './audio.js';
import {
  chooseFolderDialog,
  detectVolumes,
  ejectVolume,
  isElectron,
  openStrikeFile,
  saveStrikeFile,
  scanWorkspace,
  writeWorkspace,
  type StrikeVolume,
  type WorkspaceWriteFile,
} from './bridge.js';
import { createStarterWorkspace, type StrikeWorkspaceDoc } from './starter.js';
import { useUnsavedGuard } from './unsavedGuard.js';
import { WorkspaceHeader, type StrikeView } from './WorkspaceHeader.js';

const MAX_UNDO = 25;

function cloneWorkspace(doc: StrikeWorkspaceDoc): StrikeWorkspaceDoc {
  return {
    kits: new Map(Array.from(doc.kits.entries()).map(([k, v]) => [k, structuredClone(v)])),
    instruments: new Map(
      Array.from(doc.instruments.entries()).map(([k, v]) => [k, structuredClone(v)]),
    ),
    samples: new Map(doc.samples),
    sampleSizes: new Map(doc.sampleSizes),
  };
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileBaseName(relPath: string): string {
  const part = relPath.split('/').pop() ?? relPath;
  return part.replace(/\.(skt|sin|wav)$/i, '');
}

export default function App() {
  const [doc, setDoc] = useState<StrikeWorkspaceDoc>(() => createStarterWorkspace());
  const [undoStack, setUndoStack] = useState<StrikeWorkspaceDoc[]>([]);
  const [redoStack, setRedoStack] = useState<StrikeWorkspaceDoc[]>([]);
  const [view, setView] = useState<StrikeView>('kits');
  const [sourceLabel, setSourceLabel] = useState('Virtual Strike');
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(null);
  const [activeVolUuid, setActiveVolUuid] = useState<string | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  useUnsavedGuard(dirty);

  const kitKeys = useMemo(() => Array.from(doc.kits.keys()).sort(), [doc.kits]);
  const instKeys = useMemo(() => Array.from(doc.instruments.keys()).sort(), [doc.instruments]);

  const [selectedKitPath, setSelectedKitPath] = useState<string>(() => kitKeys[0] ?? '');
  const [selectedZoneIdx, setSelectedZoneIdx] = useState<number>(0);
  const [selectedInstPath, setSelectedInstPath] = useState<string>(() => instKeys[0] ?? '');
  const [testVelocity, setTestVelocity] = useState<number>(100);
  const [rrPerLayer, setRrPerLayer] = useState<number>(2);
  const [dragOver, setDragOver] = useState(false);

  const [volumes, setVolumes] = useState<StrikeVolume[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!doc.kits.has(selectedKitPath) && kitKeys.length > 0) {
      setSelectedKitPath(kitKeys[0]);
    }
  }, [doc.kits, kitKeys, selectedKitPath]);

  useEffect(() => {
    if (!doc.instruments.has(selectedInstPath) && instKeys.length > 0) {
      setSelectedInstPath(instKeys[0]);
    }
  }, [doc.instruments, instKeys, selectedInstPath]);

  const activeKit = doc.kits.get(selectedKitPath) ?? null;
  const activeZone: StrikeKitZone | null = activeKit?.zones[selectedZoneIdx] ?? null;
  const activeZoneMeta = STRIKE_ZONES[selectedZoneIdx] ?? STRIKE_ZONES[0];
  const activeInst = doc.instruments.get(selectedInstPath) ?? null;

  const kitRam = useMemo(() => {
    if (!activeKit) return { totalBytes: 0, percentUsed: 0, overLimit: false, uniqueSampleCount: 0 };
    return calculateKitRamBytes(activeKit, doc.instruments, doc.sampleSizes);
  }, [activeKit, doc.instruments, doc.sampleSizes]);

  const commit = useCallback(
    (mutator: (next: StrikeWorkspaceDoc) => void) => {
      setDoc((prev) => {
        setUndoStack((u) => [...u.slice(-(MAX_UNDO - 1)), prev]);
        setRedoStack([]);
        const next = cloneWorkspace(prev);
        mutator(next);
        setDirty(true);
        return next;
      });
    },
    [],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const prev = u[u.length - 1];
      setRedoStack((r) => [...r, doc]);
      setDoc(prev);
      return u.slice(0, -1);
    });
  }, [doc]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, doc]);
      setDoc(next);
      return r.slice(0, -1);
    });
  }, [doc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  const refreshVolumes = useCallback(async () => {
    try {
      setVolumes(await detectVolumes());
    } catch {
      setVolumes([]);
    }
  }, []);

  useEffect(() => {
    if (isElectron()) void refreshVolumes();
  }, [refreshVolumes]);

  const auditionSamplePath = useCallback(
    (samplePath: string, vel = 127) => {
      const wav = doc.samples.get(samplePath);
      if (!wav) return;
      void playWavBytes(wav, Math.max(0.08, vel / 127));
    },
    [doc.samples],
  );

  const auditionInstrument = useCallback(
    (instPath: string | null, velocity = testVelocity) => {
      if (!instPath) return;
      const inst = doc.instruments.get(instPath);
      if (!inst || inst.samples.length === 0) return;
      const candidates = inst.samples.filter((s) => velocity >= s.velMin && velocity <= s.velMax);
      const chosen = candidates[0] ?? inst.samples[0];
      auditionSamplePath(chosen.samplePath, velocity);
    },
    [doc.instruments, testVelocity, auditionSamplePath],
  );

  const handleCreateKit = () => {
    const num = String(kitKeys.length + 1).padStart(3, '0');
    const rel = `User/${num}-Custom Kit.skt`;
    commit((next) => {
      next.kits.set(rel, createEmptyKit());
    });
    setSelectedKitPath(rel);
    setView('kits');
  };

  const handleCreateInstrument = () => {
    const num = instKeys.length + 1;
    const rel = `Custom/Instrument_${num}.sin`;
    commit((next) => {
      next.instruments.set(rel, createEmptyInstrument());
    });
    setSelectedInstPath(rel);
    setView('instruments');
  };

  const handleImportSin = async () => {
    const res = await openStrikeFile('sin');
    if (!res) return;
    try {
      const parsed = parseSin(res.bytes);
      const rel = `Imported/${res.name}`;
      commit((next) => {
        next.instruments.set(rel, parsed);
      });
      setSelectedInstPath(rel);
      setView('instruments');
      setStatusMsg({ kind: 'ok', text: `Loaded ${res.name} (${parsed.samples.length} samples).` });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  const handleImportSkt = async () => {
    const res = await openStrikeFile('skt');
    if (!res) return;
    try {
      const parsed = parseSkt(res.bytes);
      const rel = `Imported/${res.name}`;
      commit((next) => {
        next.kits.set(rel, parsed);
      });
      setSelectedKitPath(rel);
      setView('kits');
      setStatusMsg({ kind: 'ok', text: `Loaded ${res.name} (24 zones).` });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  const handleExportActiveSkt = async () => {
    if (!activeKit) return;
    const bytes = serializeSkt(activeKit);
    const saved = await saveStrikeFile(bytes, `${fileBaseName(selectedKitPath)}.skt`, 'skt');
    if (saved) setStatusMsg({ kind: 'ok', text: `Exported ${saved}` });
  };

  const handleExportActiveSin = async () => {
    if (!activeInst) return;
    const bytes = serializeSin(activeInst);
    const saved = await saveStrikeFile(bytes, `${fileBaseName(selectedInstPath)}.sin`, 'sin');
    if (saved) setStatusMsg({ kind: 'ok', text: `Exported ${saved}` });
  };

  const handleImportWavsIntoInst = async (files: FileList | File[]) => {
    if (!activeInst) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    setBusy(true);
    try {
      const instFolder = fileBaseName(selectedInstPath);
      const addedPaths: string[] = [];
      const decodedMap = new Map<string, Uint8Array>();

      for (const file of list) {
        const wavBytes = await decodeAudioFileToStrikeWav(file);
        const cleanName = file.name.replace(/\.[^.]+$/, '') + '.wav';
        const rel = `${instFolder}/${cleanName}`;
        decodedMap.set(rel, wavBytes);
        addedPaths.push(rel);
      }

      commit((next) => {
        for (const [rel, wavBytes] of decodedMap) {
          next.samples.set(rel, wavBytes);
          next.sampleSizes.set(rel, wavBytes.byteLength);
        }
        const target = next.instruments.get(selectedInstPath);
        if (!target) return;
        const existingPaths = target.samples.map((s) => s.samplePath);
        target.samples = autoMapSamples([...existingPaths, ...addedPaths], rrPerLayer);
      });
      setStatusMsg({
        kind: 'ok',
        text: `Imported ${addedPaths.length} sample(s) as 44.1 kHz 16-bit WAV.`,
      });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const loadWorkspaceFolder = async (rootPath: string, volUuid?: string) => {
    setBusy(true);
    try {
      const scan = await scanWorkspace(rootPath);
      const kits = new Map<string, StrikeKit>();
      const instruments = new Map<string, StrikeInstrument>();
      const samples = new Map<string, Uint8Array>();
      const sampleSizes = new Map<string, number>();

      for (const k of scan.kits) {
        if (k.bytes) kits.set(k.relPath, parseSkt(k.bytes));
      }
      for (const inst of scan.instruments) {
        if (inst.bytes) instruments.set(inst.relPath, parseSin(inst.bytes));
      }
      for (const s of scan.samples) {
        sampleSizes.set(s.relPath, s.sizeBytes);
      }

      setDoc({ kits, instruments, samples, sampleSizes });
      setUndoStack([]);
      setRedoStack([]);
      setWorkspaceRoot(rootPath);
      setActiveVolUuid(volUuid);
      setSourceLabel(rootPath.split('/').pop() || rootPath);
      setDirty(false);
      setStatusMsg({
        kind: 'ok',
        text: `Loaded ${kits.size} kits, ${instruments.size} instruments, ${sampleSizes.size} WAVs.`,
      });
      setView('kits');
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const writeWorkspaceToTarget = async (rootPath: string, volUuid?: string) => {
    setBusy(true);
    try {
      const files: WorkspaceWriteFile[] = [];
      for (const [rel, kit] of doc.kits) {
        files.push({ relPath: `Kits/${ensureExtension(rel, '.skt')}`, bytes: serializeSkt(kit) });
      }
      for (const [rel, inst] of doc.instruments) {
        files.push({
          relPath: `Instruments/${ensureExtension(rel, '.sin')}`,
          bytes: serializeSin(inst),
        });
      }
      for (const [rel, bytes] of doc.samples) {
        files.push({ relPath: `Samples/${ensureExtension(rel, '.wav')}`, bytes });
      }
      const res = await writeWorkspace(rootPath, files, volUuid);
      setDirty(false);
      setStatusMsg({
        kind: 'ok',
        text: `Wrote ${res.written} files (${formatMb(res.totalBytes)})${res.backupDir ? ` — backup saved to ${res.backupDir}` : ''}.`,
      });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const updateZone = (fn: (z: StrikeKitZone) => void) => {
    if (!activeKit) return;
    commit((next) => {
      const k = next.kits.get(selectedKitPath);
      if (k?.zones[selectedZoneIdx]) fn(k.zones[selectedZoneIdx]);
    });
  };

  const updateActiveInst = (fn: (inst: StrikeInstrument) => void) => {
    if (!activeInst) return;
    commit((next) => {
      const target = next.instruments.get(selectedInstPath);
      if (target) fn(target);
    });
  };

  const ramPct = Math.min(100, kitRam.percentUsed);
  const ramClass = kitRam.overLimit ? 'over' : kitRam.percentUsed > 80 ? 'warn' : '';

  return (
    <div className="app">
      <WorkspaceHeader
        view={view}
        onView={setView}
        source={sourceLabel}
        connected={Boolean(workspaceRoot)}
        dirty={dirty}
        onUndo={handleUndo}
        onRedo={handleRedo}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
      >
        <button type="button" className="btn small" onClick={handleImportSkt}>
          Open .skt
        </button>
        <button type="button" className="btn small" onClick={handleImportSin}>
          Open .sin
        </button>
        {view === 'kits' && activeKit && (
          <button type="button" className="btn primary small" onClick={handleExportActiveSkt}>
            Export .skt
          </button>
        )}
        {view === 'instruments' && activeInst && (
          <button type="button" className="btn primary small" onClick={handleExportActiveSin}>
            Export .sin
          </button>
        )}
      </WorkspaceHeader>

      {view === 'kits' && (
        <main className="workspace">
          <aside className="rail" aria-label="Kits list">
            <div className="panel-head">
              <h2>Kits ({kitKeys.length})</h2>
              <button type="button" className="btn small" onClick={handleCreateKit}>
                + New kit
              </button>
            </div>
            <div className="scroll-list" role="listbox" aria-label="Kits">
              {kitKeys.map((k) => {
                const count = doc.kits.get(k) ? referencedSinPaths(doc.kits.get(k)!).length : 0;
                return (
                  <button
                    key={k}
                    type="button"
                    role="option"
                    aria-selected={k === selectedKitPath}
                    className="list-item"
                    onClick={() => setSelectedKitPath(k)}
                  >
                    <span className="list-item-name">{fileBaseName(k)}</span>
                    <span className="list-item-meta">{count} inst</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="stage" aria-label="24-zone Strike kit">
            <div className="stage-bar">
              <div>
                <strong>{activeKit ? fileBaseName(selectedKitPath) : 'No kit selected'}</strong>
                <span className="mono" style={{ marginLeft: 10, color: 'var(--muted)' }}>
                  24 trigger zones
                </span>
              </div>
              <div className="ram-meter" title="Alesis Strike hardware limit: 200 MB per kit">
                <span className="mono" style={{ fontSize: 11 }}>
                  {formatMb(kitRam.totalBytes)} / 200 MB
                </span>
                <div className="ram-track">
                  <div className={`ram-fill ${ramClass}`} style={{ width: `${ramPct}%` }} />
                </div>
              </div>
            </div>

            <div className="zone-grid">
              {(activeKit?.zones ?? []).map((z, idx) => {
                const meta = STRIKE_ZONES[idx];
                return (
                  <button
                    key={z.id}
                    type="button"
                    aria-selected={idx === selectedZoneIdx}
                    className="zone-card"
                    onClick={() => {
                      setSelectedZoneIdx(idx);
                      auditionInstrument(z.layerA.instrumentPath);
                    }}
                  >
                    <div className="zone-card-top">
                      <span className="zone-title">
                        {meta.padGroup} · {meta.zoneName}
                      </span>
                      <span className="zone-tag">
                        {meta.shortCode} · {z.midiNote}
                      </span>
                    </div>
                    <div className="zone-layer-row">
                      <span className="zone-layer-badge">A</span>
                      <span className="zone-layer-name">
                        {z.layerA.instrumentPath ? fileBaseName(z.layerA.instrumentPath) : 'Empty'}
                      </span>
                    </div>
                    <div className="zone-layer-row">
                      <span className="zone-layer-badge">B</span>
                      <span className="zone-layer-name">
                        {z.layerB.instrumentPath ? fileBaseName(z.layerB.instrumentPath) : 'Empty'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <aside className="inspector" aria-label="Zone inspector">
            <div className="panel-head">
              <h2>
                {activeZoneMeta.padGroup} — {activeZoneMeta.zoneName}
              </h2>
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                {activeZoneMeta.id.trim()}
              </span>
            </div>
            {activeZone && activeKit && (
              <div className="inspector-body">
                <div className="section-card">
                  <h3>Zone routing</h3>
                  <div className="field-row">
                    <label htmlFor="kit-master">Kit master</label>
                    <input
                      id="kit-master"
                      type="range"
                      min={0}
                      max={99}
                      value={activeKit.masterLevel}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        commit((next) => {
                          const k = next.kits.get(selectedKitPath);
                          if (k) k.masterLevel = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeKit.masterLevel}</span>
                  </div>
                  <div className="field-row">
                    <label htmlFor="zone-midi">MIDI note</label>
                    <input
                      id="zone-midi"
                      type="range"
                      min={0}
                      max={127}
                      value={activeZone.midiNote}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateZone((z) => {
                          z.midiNote = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeZone.midiNote}</span>
                  </div>
                  <div className="field-row">
                    <label htmlFor="zone-out">Direct out</label>
                    <select
                      id="zone-out"
                      className="select"
                      value={activeZone.outputAssign}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateZone((z) => {
                          z.outputAssign = v;
                        });
                      }}
                    >
                      <option value={0}>Main L/R</option>
                      <option value={1}>Direct 1/2</option>
                      <option value={2}>Direct 3/4</option>
                      <option value={3}>Direct 5/6</option>
                      <option value={4}>Direct 7/8</option>
                    </select>
                    <span className="field-val">{activeZone.outputAssign}</span>
                  </div>
                </div>

                {(['layerA', 'layerB'] as const).map((layerKey) => {
                  const slot = activeZone[layerKey];
                  const label = layerKey === 'layerA' ? 'Layer A' : 'Layer B';
                  return (
                    <div className="section-card" key={layerKey}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <h3>{label}</h3>
                        {slot.instrumentPath && (
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => {
                              setSelectedInstPath(slot.instrumentPath!);
                              setView('instruments');
                            }}
                          >
                            Edit .sin
                          </button>
                        )}
                      </div>
                      <select
                        aria-label={`${label} instrument`}
                        className="select"
                        value={slot.instrumentPath ?? ''}
                        onChange={(e) => {
                          const val = e.target.value || null;
                          updateZone((z) => {
                            z[layerKey].instrumentPath = val;
                          });
                        }}
                      >
                        <option value="">— Empty —</option>
                        {instKeys.map((ik) => (
                          <option key={ik} value={ik}>
                            {ik}
                          </option>
                        ))}
                      </select>
                      <div className="field-row">
                        <label>Level</label>
                        <input
                          type="range"
                          min={0}
                          max={99}
                          value={slot.level}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateZone((z) => {
                              z[layerKey].level = v;
                            });
                          }}
                        />
                        <span className="field-val">{slot.level}</span>
                      </div>
                      <div className="field-row">
                        <label>Pan</label>
                        <input
                          type="range"
                          min={-50}
                          max={50}
                          value={slot.pan}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateZone((z) => {
                              z[layerKey].pan = v;
                            });
                          }}
                        />
                        <span className="field-val">{slot.pan}</span>
                      </div>
                      <div className="field-row">
                        <label>Tune (semi)</label>
                        <input
                          type="range"
                          min={-24}
                          max={24}
                          value={slot.coarseTune}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateZone((z) => {
                              z[layerKey].coarseTune = v;
                            });
                          }}
                        />
                        <span className="field-val">{slot.coarseTune}</span>
                      </div>
                      <div className="field-row">
                        <label>Decay</label>
                        <input
                          type="range"
                          min={0}
                          max={99}
                          value={slot.decay}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateZone((z) => {
                              z[layerKey].decay = v;
                            });
                          }}
                        />
                        <span className="field-val">{slot.decay}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </main>
      )}

      {view === 'instruments' && (
        <main className="workspace">
          <aside className="rail" aria-label="Instruments list">
            <div className="panel-head">
              <h2>Instruments ({instKeys.length})</h2>
              <button type="button" className="btn small" onClick={handleCreateInstrument}>
                + New .sin
              </button>
            </div>
            <div className="scroll-list" role="listbox" aria-label="Instruments">
              {instKeys.map((ik) => {
                const item = doc.instruments.get(ik)!;
                return (
                  <button
                    key={ik}
                    type="button"
                    role="option"
                    aria-selected={ik === selectedInstPath}
                    className="list-item"
                    onClick={() => setSelectedInstPath(ik)}
                  >
                    <span className="list-item-name">{fileBaseName(ik)}</span>
                    <span className="list-item-meta">{item.samples.length} wav</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="stage" aria-label="Velocity and round-robin sample map">
            <div className="stage-bar">
              <div>
                <strong>{activeInst ? fileBaseName(selectedInstPath) : 'No instrument'}</strong>
                <span className="mono" style={{ marginLeft: 10, color: 'var(--muted)' }}>
                  {activeInst?.samples.length ?? 0} / 240 samples
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label className="mono" style={{ fontSize: 11 }}>
                  Test vel: {testVelocity}
                </label>
                <input
                  type="range"
                  min={1}
                  max={127}
                  value={testVelocity}
                  onChange={(e) => setTestVelocity(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => auditionInstrument(selectedInstPath, testVelocity)}
                >
                  Trigger
                </button>
              </div>
            </div>

            <div
              className={`dropzone${dragOver ? ' active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files.length > 0) {
                  void handleImportWavsIntoInst(e.dataTransfer.files);
                }
              }}
            >
              <div>
                <strong>Drop WAV / AIFF / FLAC / MP3 files here</strong>
                <div style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                  Auto-converted to 44.1 kHz 16-bit PCM WAV and mapped across velocities 1–127.
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label style={{ fontSize: 11.5 }}>RR/layer:</label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={rrPerLayer}
                  onChange={(e) => setRrPerLayer(Math.max(1, Math.min(16, Number(e.target.value))))}
                  className="num-input"
                  style={{ width: 46 }}
                />
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    updateActiveInst((inst) => {
                      inst.samples = autoMapSamples(
                        inst.samples.map((s) => s.samplePath),
                        rrPerLayer,
                      );
                    });
                  }}
                >
                  Auto-Map
                </button>
                <label className="btn small">
                  Add audio…
                  <input
                    type="file"
                    accept="audio/*"
                    multiple
                    hidden
                    onChange={(e) => {
                      if (e.target.files) void handleImportWavsIntoInst(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="sample-table-wrap">
              <table className="sample-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Sample path (Samples/…)</th>
                    <th>Vel min</th>
                    <th>Vel max</th>
                    <th>RR</th>
                    <th>Level</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(activeInst?.samples ?? []).map((entry: SinSampleEntry, i: number) => (
                    <tr key={`${entry.samplePath}-${i}`}>
                      <td className="mono">{i + 1}</td>
                      <td className="mono">{entry.samplePath}</td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={127}
                          className="num-input"
                          value={entry.velMin}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateActiveInst((inst) => {
                              inst.samples[i].velMin = v;
                            });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={127}
                          className="num-input"
                          value={entry.velMax}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateActiveInst((inst) => {
                              inst.samples[i].velMax = v;
                            });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={254}
                          className="num-input"
                          value={entry.roundRobinIndex}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateActiveInst((inst) => {
                              inst.samples[i].roundRobinIndex = v;
                            });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={99}
                          className="num-input"
                          value={entry.level}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateActiveInst((inst) => {
                              inst.samples[i].level = v;
                            });
                          }}
                        />
                      </td>
                      <td style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => auditionSamplePath(entry.samplePath, 127)}
                        >
                          Play
                        </button>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => {
                            updateActiveInst((inst) => {
                              inst.samples.splice(i, 1);
                            });
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <aside className="inspector" aria-label="Instrument settings">
            <div className="panel-head">
              <h2>Instrument parameters</h2>
            </div>
            {activeInst && (
              <div className="inspector-body">
                <div className="section-card">
                  <h3>Playback & Cycling</h3>
                  <div className="field-row">
                    <label htmlFor="inst-cycle">Cycle mode</label>
                    <select
                      id="inst-cycle"
                      className="select"
                      value={activeInst.cycleMode}
                      onChange={(e) => {
                        const mode = e.target.value as CycleMode;
                        updateActiveInst((inst) => {
                          inst.cycleMode = mode;
                        });
                      }}
                    >
                      <option value="round-robin">Round Robin</option>
                      <option value="random">Random</option>
                    </select>
                    <span className="field-val">{activeInst.cycleMode === 'random' ? 'RND' : 'RR'}</span>
                  </div>
                  <div className="field-row">
                    <label>Level</label>
                    <input
                      type="range"
                      min={0}
                      max={99}
                      value={activeInst.level}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateActiveInst((inst) => {
                          inst.level = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeInst.level}</span>
                  </div>
                  <div className="field-row">
                    <label>Pan</label>
                    <input
                      type="range"
                      min={-50}
                      max={50}
                      value={activeInst.pan}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateActiveInst((inst) => {
                          inst.pan = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeInst.pan}</span>
                  </div>
                  <div className="field-row">
                    <label>Decay</label>
                    <input
                      type="range"
                      min={0}
                      max={99}
                      value={activeInst.decay}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateActiveInst((inst) => {
                          inst.decay = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeInst.decay}</span>
                  </div>
                  <div className="field-row">
                    <label>Filter cutoff</label>
                    <input
                      type="range"
                      min={0}
                      max={127}
                      value={activeInst.filterCutoff}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateActiveInst((inst) => {
                          inst.filterCutoff = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeInst.filterCutoff}</span>
                  </div>
                  <div className="field-row">
                    <label>Coarse tune</label>
                    <input
                      type="range"
                      min={-24}
                      max={24}
                      value={activeInst.coarseTune}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateActiveInst((inst) => {
                          inst.coarseTune = v;
                        });
                      }}
                    />
                    <span className="field-val">{activeInst.coarseTune}</span>
                  </div>
                </div>
              </div>
            )}
          </aside>
        </main>
      )}

      {view === 'sd' && (
        <main className="workspace sd-mode">
          <div className="sd-grid">
            <div className="sd-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2>Removable SD Volumes</h2>
                <button type="button" className="btn small" onClick={() => void refreshVolumes()}>
                  Refresh
                </button>
              </div>
              {volumes.length === 0 ? (
                <p style={{ color: 'var(--muted)' }}>
                  No removable FAT32 SD card detected. Insert your Strike SD card or pick a local folder below.
                </p>
              ) : (
                volumes.map((v) => (
                  <div key={v.path} className="vol-row">
                    <div>
                      <strong>{v.name}</strong>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {v.fsType} · {(v.freeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB free
                        {v.hasStrikeFolders ? ' · Strike layout detected' : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn small"
                        disabled={busy}
                        onClick={() => void loadWorkspaceFolder(v.path, v.uuid)}
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        className="btn small primary"
                        disabled={busy}
                        onClick={() => void writeWorkspaceToTarget(v.path, v.uuid)}
                      >
                        Write SD
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => void ejectVolume(v.path, v.uuid).then(() => refreshVolumes())}
                      >
                        Eject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="sd-card">
              <h2>Local Strike Folder Workspace</h2>
              <p style={{ color: 'var(--muted)' }}>
                Open or export a Strike SD folder structure (<code>Kits/</code>, <code>Instruments/</code>,{' '}
                <code>Samples/</code>) on disk. Overwritten files are backed up automatically before writing.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !isElectron()}
                  onClick={async () => {
                    const folder = await chooseFolderDialog();
                    if (folder) await loadWorkspaceFolder(folder);
                  }}
                >
                  Open SD Folder…
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy || !isElectron()}
                  onClick={async () => {
                    const folder = workspaceRoot || (await chooseFolderDialog());
                    if (folder) await writeWorkspaceToTarget(folder, activeVolUuid);
                  }}
                >
                  {workspaceRoot ? 'Save to Active Folder' : 'Export Folder…'}
                </button>
              </div>
              {statusMsg && (
                <div className={`notice-banner ${statusMsg.kind}`}>{statusMsg.text}</div>
              )}
            </div>
          </div>
        </main>
      )}

      <footer className="statusbar">
        <span>
          {kitKeys.length} kits · {instKeys.length} instruments · {doc.samples.size} WAVs ·{' '}
          {formatMb(kitRam.totalBytes)} / 200 MB active kit
        </span>
        <span>
          {statusMsg ? statusMsg.text : '44.1 kHz 16-bit PCM · Reverse-engineered .sin/.skt v1.5 verified'}
        </span>
      </footer>
    </div>
  );
}
