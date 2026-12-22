import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const { writeSet } = createRequire(import.meta.url)('../electron/write-set.cjs');
let root: string;
let backupDir: string;
const bytes = (text: string) => new TextEncoder().encode(text);
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const write = (target: string, data: Uint8Array) => {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
  return data.length;
};
const normalizeRel = (rel: string) => rel;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'strike-set-'));
  backupDir = path.join(root, '..', `${path.basename(root)}-backup`);
  write(path.join(root, 'Kits/A.skt'), bytes('old A'));
  write(path.join(root, 'Kits/B.skt'), bytes('old B'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(backupDir, { recursive: true, force: true });
});
const files = [
  { relPath: 'Kits/A.skt', bytes: bytes('new A') },
  { relPath: 'Kits/New.skt', bytes: bytes('new') },
  { relPath: 'Kits/B.skt', bytes: bytes('new B') },
];

it('writes the whole set and backs up what it replaced', () => {
  const result = writeSet({ rootPath: root, files, backupDir, normalizeRel, writeFile: write });
  expect(result).toMatchObject({ written: 3, backedUp: 2, backupDir });
  expect([read('Kits/A.skt'), read('Kits/New.skt'), read('Kits/B.skt')]).toEqual(['new A', 'new', 'new B']);
  expect(fs.readFileSync(path.join(backupDir, 'Kits/B.skt'), 'utf8')).toBe('old B');
});

it('puts every file back when the card fails partway', () => {
  const writeFile = (target: string, data: Uint8Array) => {
    if (target.endsWith('B.skt')) throw new Error('disk full');
    return write(target, data);
  };
  expect(() => writeSet({ rootPath: root, files, backupDir, normalizeRel, writeFile })).toThrow('Nothing was changed: disk full');
  expect([read('Kits/A.skt'), read('Kits/B.skt')]).toEqual(['old A', 'old B']);
  expect(fs.existsSync(path.join(root, 'Kits/New.skt'))).toBe(false);
});

it('says where the originals are when the card is gone', () => {
  let calls = 0;
  const writeFile = (target: string, data: Uint8Array) => {
    if (++calls > 1) throw new Error('disconnected');
    return write(target, data);
  };
  expect(() => writeSet({ rootPath: root, files, backupDir, normalizeRel, writeFile }))
    .toThrow(`1 of 3 files could not be put back. Your originals are in ${backupDir}.`);
});

it('checks every path before touching anything', () => {
  const bad = [...files, { relPath: '../outside.skt', bytes: bytes('x') }];
  expect(() => writeSet({ rootPath: root, files: bad, backupDir, normalizeRel, writeFile: write })).toThrow('escapes');
  expect(read('Kits/A.skt')).toBe('old A');
});
