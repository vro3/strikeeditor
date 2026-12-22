'use strict';
// Writes a set of files as one unit: everything is checked and backed up first,
// and a failure puts back every file already replaced.
const fs = require('node:fs');
const path = require('node:path');

function writeSet({ rootPath, files, backupDir, normalizeRel, writeFile, onWritten = () => {} }) {
  const resolvedRoot = path.resolve(rootPath);
  const plan = files.map((file) => {
    const rel = normalizeRel(file.relPath);
    const target = path.resolve(resolvedRoot, rel);
    if (!target.startsWith(resolvedRoot + path.sep)) throw new Error(`Path escapes workspace root: ${rel}`);
    const data = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    return { rel, target, data, backup: null };
  });

  let backedUp = 0;
  for (const item of plan) {
    if (!fs.existsSync(item.target)) continue;
    const backup = path.join(backupDir, item.rel);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.copyFileSync(item.target, backup);
    item.backup = backup;
    backedUp++;
  }

  const done = [];
  let totalBytes = 0;
  try {
    for (const item of plan) {
      const size = writeFile(item.target, item.data);
      done.push(item);
      totalBytes += size;
      onWritten(item.target);
    }
  } catch (error) {
    const stuck = [];
    for (const item of done.reverse()) {
      try {
        if (item.backup) writeFile(item.target, fs.readFileSync(item.backup));
        else fs.unlinkSync(item.target);
        onWritten(item.target);
      } catch {
        stuck.push(item.rel);
      }
    }
    if (stuck.length === 0) {
      throw new Error(`Nothing was changed: ${error.message}`);
    }
    throw new Error(`The write stopped partway (${error.message}). ${stuck.length} of ${plan.length} files could not be put back.${
      backedUp > 0 ? ` Your originals are in ${backupDir}.` : ''}`);
  }
  return { written: done.length, backedUp, backupDir: backedUp > 0 ? backupDir : null, totalBytes };
}

module.exports = { writeSet };
