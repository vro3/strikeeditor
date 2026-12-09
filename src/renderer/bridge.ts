export interface StrikeVolume {
  name: string;
  path: string;
  uuid: string;
  fsType: string;
  freeBytes: number;
  hasStrikeFolders: boolean;
}

export interface WorkspaceScanFile {
  relPath: string;
  sizeBytes: number;
  bytes?: Uint8Array;
}

export interface WorkspaceScanResult {
  rootPath: string;
  kits: WorkspaceScanFile[];
  instruments: WorkspaceScanFile[];
  samples: WorkspaceScanFile[];
}

export interface WorkspaceWriteFile {
  relPath: string;
  bytes: Uint8Array;
}

export interface WorkspaceWriteResult {
  written: number;
  backedUp: number;
  backupDir: string | null;
  totalBytes: number;
}

interface StrikeElectronApi {
  detectVolumes: () => Promise<StrikeVolume[]>;
  chooseFolderDialog: () => Promise<string | null>;
  scanWorkspace: (rootPath: string) => Promise<WorkspaceScanResult>;
  writeWorkspace: (
    rootPath: string,
    files: WorkspaceWriteFile[],
    volumeUuid?: string,
  ) => Promise<WorkspaceWriteResult>;
  openFileDialog: (
    filters?: Array<{ name: string; extensions: string[] }>,
  ) => Promise<{ path: string; name: string; bytes: Uint8Array } | null>;
  saveFileDialog: (
    bytes: Uint8Array,
    defaultName: string,
    ext: string,
  ) => Promise<{ path: string; size: number } | null>;
  ejectVolume: (volumePath: string, volumeUuid?: string) => Promise<boolean>;
}

declare global {
  interface Window {
    strike?: StrikeElectronApi;
  }
}

export const isElectron = (): boolean => typeof window !== 'undefined' && Boolean(window.strike);

export async function detectVolumes(): Promise<StrikeVolume[]> {
  return window.strike ? window.strike.detectVolumes() : [];
}

export async function chooseFolderDialog(): Promise<string | null> {
  return window.strike ? window.strike.chooseFolderDialog() : null;
}

export async function scanWorkspace(rootPath: string): Promise<WorkspaceScanResult> {
  if (!window.strike) throw new Error('Folder scanning requires the desktop app.');
  return window.strike.scanWorkspace(rootPath);
}

export async function writeWorkspace(
  rootPath: string,
  files: WorkspaceWriteFile[],
  volumeUuid?: string,
): Promise<WorkspaceWriteResult> {
  if (!window.strike) throw new Error('SD writing requires the desktop app.');
  return window.strike.writeWorkspace(rootPath, files, volumeUuid);
}

export async function openStrikeFile(
  ext: 'sin' | 'skt',
): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (window.strike) {
    const res = await window.strike.openFileDialog([
      { name: `Strike ${ext.toUpperCase()}`, extensions: [ext] },
    ]);
    return res ? { name: res.name, bytes: res.bytes } : null;
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `.${ext}`;
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      resolve({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    };
    input.click();
  });
}

export async function saveStrikeFile(
  bytes: Uint8Array,
  defaultName: string,
  ext: 'sin' | 'skt',
): Promise<string | null> {
  if (window.strike) {
    const res = await window.strike.saveFileDialog(bytes, defaultName, ext);
    return res ? res.path : null;
  }
  const blob = new Blob([bytes.slice()], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultName;
}

export async function ejectVolume(volumePath: string, volumeUuid?: string): Promise<boolean> {
  if (!window.strike) return false;
  return window.strike.ejectVolume(volumePath, volumeUuid);
}
