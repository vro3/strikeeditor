// Strike Editor — Electron main process
// Safe FAT32 SD / folder workspace scanning, pre-write backups, SHA-256 verified atomic writes.
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { writeSet } = require('./write-set.cjs');

app.setName('Strike Editor');

// A second copy would compete for the same files and MIDI ports. Bring the
// open one forward instead. (macOS already does this for App Store builds.)
if (!process.argv.includes('--smoke') && !process.mas && !app.requestSingleInstanceLock()) process.exit(0);
app.on('second-instance', () => {
  const open = BrowserWindow.getAllWindows()[0];
  if (!open) return;
  if (open.isMinimized()) open.restore();
  open.show();
  open.focus();
});

const PP_DOCS = path.join(os.homedir(), 'Documents', 'Performance Percussion');
const BACKUP_ROOT = path.join(PP_DOCS, 'Strike Editor Backups');
const DIST_INDEX_URL = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function assertTrustedSender(evt) {
  const url = evt?.senderFrame?.url || '';
  const devUrl = !app.isPackaged ? process.env.VITE_DEV_SERVER_URL : null;
  if (url === DIST_INDEX_URL || url.startsWith(`${DIST_INDEX_URL}#`) || url.startsWith(`${DIST_INDEX_URL}?`)) {
    return;
  }
  if (devUrl && url.startsWith(devUrl)) return;
  throw new Error('Refused IPC call from untrusted renderer origin.');
}

function uniqueTimestampSlug() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  const rand = crypto.randomBytes(2).toString('hex');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}_${rand}`;
}

function normalizeRel(rel) {
  const cleaned = String(rel || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((s) => s.length > 0 && s !== '.');
  if (cleaned.length === 0 || cleaned.some((s) => s === '..')) {
    throw new Error(`Unsafe relative path: ${rel}`);
  }
  return cleaned.join('/');
}

function writeFileAtomic(targetPath, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const expectedHash = crypto.createHash('sha256').update(buf).digest('hex');
  const dir = path.dirname(targetPath);
  ensureDir(dir);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmpPath, 'w');
    let offset = 0;
    while (offset < buf.length) {
      const written = fs.writeSync(fd, buf, offset, buf.length - offset);
      if (written <= 0) throw new Error(`Short write to ${base}`);
      offset += written;
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;

    const st = fs.statSync(tmpPath);
    if (st.size !== buf.length) throw new Error(`Size mismatch verifying ${base}`);
    const actualHash = crypto.createHash('sha256').update(fs.readFileSync(tmpPath)).digest('hex');
    if (actualHash !== expectedHash) throw new Error(`Checksum mismatch verifying ${base}`);

    fs.renameSync(tmpPath, targetPath);
    return buf.length;
  } catch (err) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

function stripOwnAppleDouble(targetPath) {
  const sidecar = path.join(path.dirname(targetPath), `._${path.basename(targetPath)}`);
  try {
    if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
  } catch {}
}

function runExec(cmd, args, timeout = 4000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

async function inspectVolumeMac(volumePath) {
  const stdout = await runExec('diskutil', ['info', '-plist', volumePath]);
  const getBool = (key) => {
    const m = stdout.match(new RegExp(`<key>${key}</key>\\s*<(true|false)/>`));
    return m ? m[1] === 'true' : null;
  };
  const getStr = (key) => {
    const m = stdout.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
    return m ? m[1] : null;
  };
  const getInt = (key) => {
    const m = stdout.match(new RegExp(`<key>${key}</key>\\s*<integer>(\\d+)</integer>`));
    return m ? Number(m[1]) : null;
  };
  const internal = getBool('Internal');
  const ejectable = getBool('Ejectable');
  const removable = getBool('RemovableMediaOrExternalDevice') ?? getBool('RemovableMedia');
  const fsType = getStr('FilesystemType') || getStr('FilesystemName') || '';
  const uuid = getStr('VolumeUUID') || getStr('DiskUUID') || '';
  const mediaName = getStr('MediaName') || '';
  const freeBytes = getInt('FreeSpace') ?? getInt('VolumeFreeSpace') ?? 0;

  if (internal === true) return null;
  if (/disk image/i.test(mediaName)) return null;
  if (ejectable !== true && removable !== true) return null;

  return {
    name: path.basename(volumePath),
    path: volumePath,
    uuid,
    fsType,
    freeBytes,
    hasStrikeFolders:
      fs.existsSync(path.join(volumePath, 'Kits')) ||
      fs.existsSync(path.join(volumePath, 'Instruments')),
  };
}

async function listRemovableVolumes() {
  if (process.platform !== 'darwin' || !fs.existsSync('/Volumes')) return [];
  const entries = fs.readdirSync('/Volumes', { withFileTypes: true });
  const results = [];
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    const volPath = path.join('/Volumes', ent.name);
    try {
      const info = await inspectVolumeMac(volPath);
      if (info) results.push(info);
    } catch {}
  }
  return results;
}

function walkSubdir(root, subdir, extFilter, readBytes) {
  const base = path.join(root, subdir);
  const items = [];
  if (!fs.existsSync(base)) return items;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('._') || ent.name === '.DS_Store') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith(extFilter)) {
        const rel = path.relative(base, full).replace(/\\/g, '/');
        const st = fs.statSync(full);
        items.push({
          relPath: rel,
          sizeBytes: st.size,
          bytes: readBytes ? new Uint8Array(fs.readFileSync(full)) : undefined,
        });
      }
    }
  };
  walk(base);
  items.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return items;
}

let mainWin = null;

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0b0e14',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWin.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWin.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(mainWin, {
      type: 'warning', buttons: ['Keep editing', 'Close without saving'], defaultId: 0, cancelId: 0,
      message: 'You have unsaved changes.',
      detail: 'Write your kits to the SD card or a folder to keep them.',
    });
    if (choice === 1) event.preventDefault();
  });

  if (!app.isPackaged && process.env.VITE_DEV_SERVER_URL) {
    mainWin.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWin.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

app.whenReady().then(() => {
  ipcMain.handle('strike:detectVolumes', async (evt) => {
    assertTrustedSender(evt);
    return listRemovableVolumes();
  });

  ipcMain.handle('strike:chooseFolderDialog', async (evt) => {
    assertTrustedSender(evt);
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Choose Strike SD Card or Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('strike:scanWorkspace', async (evt, rootPath) => {
    assertTrustedSender(evt);
    if (!rootPath || !fs.existsSync(rootPath)) {
      throw new Error('Selected folder does not exist.');
    }
    const kits = walkSubdir(rootPath, 'Kits', '.skt', true);
    const instruments = walkSubdir(rootPath, 'Instruments', '.sin', true);
    const samples = walkSubdir(rootPath, 'Samples', '.wav', false);
    return { rootPath, kits, instruments, samples };
  });

  ipcMain.handle('strike:writeWorkspace', async (evt, { rootPath, files, volumeUuid }) => {
    assertTrustedSender(evt);
    if (!rootPath || !fs.existsSync(rootPath)) {
      throw new Error('Target folder does not exist.');
    }
    if (volumeUuid) {
      const info = await inspectVolumeMac(rootPath);
      if (!info || info.uuid !== volumeUuid) {
        throw new Error('Removable SD volume changed or disconnected before write.');
      }
    }

    return writeSet({
      rootPath,
      files,
      backupDir: path.join(BACKUP_ROOT, uniqueTimestampSlug()),
      normalizeRel,
      writeFile: writeFileAtomic,
      onWritten: stripOwnAppleDouble,
    });
  });

  ipcMain.handle('strike:openFileDialog', async (evt, filters) => {
    assertTrustedSender(evt);
    const res = await dialog.showOpenDialog(mainWin, {
      properties: ['openFile'],
      filters: filters || [{ name: 'Strike Files', extensions: ['sin', 'skt', 'wav'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const p = res.filePaths[0];
    return {
      path: p,
      name: path.basename(p),
      bytes: new Uint8Array(fs.readFileSync(p)),
    };
  });

  ipcMain.handle('strike:saveFileDialog', async (evt, { bytes, defaultName, ext }) => {
    assertTrustedSender(evt);
    const res = await dialog.showSaveDialog(mainWin, {
      defaultPath: defaultName,
      filters: [{ name: `Strike ${ext.toUpperCase()} File`, extensions: [ext] }],
    });
    if (res.canceled || !res.filePath) return null;
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    writeFileAtomic(res.filePath, data);
    stripOwnAppleDouble(res.filePath);
    return { path: res.filePath, size: data.byteLength };
  });

  ipcMain.handle('strike:ejectVolume', async (evt, { volumePath, volumeUuid }) => {
    assertTrustedSender(evt);
    const info = await inspectVolumeMac(volumePath);
    if (!info || (volumeUuid && info.uuid !== volumeUuid)) {
      throw new Error('Volume could not be verified for safe eject.');
    }
    await runExec('diskutil', ['eject', volumePath], 10000);
    return true;
  });

  createWindow();
  if (process.argv.includes('--smoke')) {
    const smokeDir = path.join(os.tmpdir(), 'strikeeditor-smoke-sd');
    fs.rmSync(smokeDir, { recursive: true, force: true });
    ensureDir(smokeDir);
    const consoleErrors = [];
    mainWin.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 3) consoleErrors.push(msg);
    });
    mainWin.webContents.on('did-finish-load', async () => {
      try {
        const res = await mainWin.webContents.executeJavaScript(`
          (async () => {
            await new Promise(r => setTimeout(r, 250));
            const title = document.querySelector('.app-title')?.textContent?.trim();
            const zones = document.querySelectorAll('.zone-card').length;
            const tabs = Array.from(document.querySelectorAll('.viewtabs button'));
            tabs[1]?.click();
            await new Promise(r => setTimeout(r, 80));
            const rows = document.querySelectorAll('.sample-table tbody tr').length;
            tabs[2]?.click();
            await new Promise(r => setTimeout(r, 80));
            const sdHead = document.querySelector('.sd-card h2')?.textContent?.trim();
            return { title, zones, rows, sdHead, hasBridge: Boolean(window.strike) };
          })()
        `);
        if (consoleErrors.length > 0) {
          throw new Error('Console errors: ' + consoleErrors.join(' | '));
        }
        console.log('SMOKE_OK', JSON.stringify(res));
        app.exit(0);
      } catch (err) {
        console.error('SMOKE_FAIL', err);
        app.exit(1);
      }
    });
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
