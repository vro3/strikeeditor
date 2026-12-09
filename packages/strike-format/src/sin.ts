import {
  MAX_SIN_SAMPLES,
  type CycleMode,
  type SinSampleEntry,
  type StrikeInstrument,
} from './types.js';

const INST_SIZE = 24;
const MSMP_HDR_SIZE = 4;
const MSMP_ENTRY_SIZE = 28;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8');

function readTag(view: DataView, off: number): string {
  return String.fromCharCode(
    view.getUint8(off),
    view.getUint8(off + 1),
    view.getUint8(off + 2),
    view.getUint8(off + 3),
  );
}

function writeTag(buf: Uint8Array, off: number, tag: string): void {
  for (let i = 0; i < 4; i++) {
    buf[off + i] = tag.charCodeAt(i);
  }
}

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function createEmptyInstrument(): StrikeInstrument {
  const rawInst = new Uint8Array(INST_SIZE);
  rawInst[2] = 1;
  rawInst[6] = 90;
  rawInst[8] = 99;
  rawInst[13] = 127;
  rawInst[20] = 127;
  return {
    level: 90,
    pan: 0,
    decay: 99,
    coarseTune: 0,
    fineTune: 0,
    filterCutoff: 127,
    oneShot: 0,
    velSensitivity: 0,
    resonance: 0,
    cycleMode: 'round-robin',
    rawInst,
    samples: [],
  };
}

/**
 * Parse an Alesis Strike `.sin` instrument binary (`INST` + `msmp` + `str `).
 */
export function parseSin(input: Uint8Array): StrikeInstrument {
  if (input.byteLength < 8 + INST_SIZE + 8 + MSMP_HDR_SIZE + 8) {
    throw new Error(`Invalid .sin file: buffer too short (${input.byteLength} bytes).`);
  }
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);

  // Chunk 1: INST
  const instTag = readTag(view, 0);
  const instSize = view.getUint32(4, true);
  if (instTag !== 'INST' || instSize !== INST_SIZE) {
    throw new Error(`Invalid .sin INST header: tag=${JSON.stringify(instTag)} size=${instSize}.`);
  }
  const rawInst = input.slice(8, 8 + INST_SIZE);

  // Chunk 2: msmp
  const msmpChunkOff = 8 + INST_SIZE;
  const msmpTag = readTag(view, msmpChunkOff);
  const msmpSize = view.getUint32(msmpChunkOff + 4, true);
  if (msmpTag !== 'msmp' || msmpSize < MSMP_HDR_SIZE || (msmpSize - MSMP_HDR_SIZE) % MSMP_ENTRY_SIZE !== 0) {
    throw new Error(`Invalid .sin msmp chunk: tag=${JSON.stringify(msmpTag)} size=${msmpSize}.`);
  }
  const msmpOff = msmpChunkOff + 8;
  if (msmpOff + msmpSize + 8 > input.byteLength) {
    throw new Error('Invalid .sin file: msmp chunk extends past EOF.');
  }
  const rawMsmpHeader = input.slice(msmpOff, msmpOff + MSMP_HDR_SIZE);
  const cycleMode: CycleMode = rawMsmpHeader[0] === 1 ? 'random' : 'round-robin';
  const expectedSamples = (msmpSize - MSMP_HDR_SIZE) / MSMP_ENTRY_SIZE;

  // Chunk 3: str 
  const strChunkOff = msmpOff + msmpSize;
  const strTag = readTag(view, strChunkOff);
  const strSize = view.getUint32(strChunkOff + 4, true);
  if (strTag !== 'str ') {
    throw new Error(`Invalid .sin str chunk tag: ${JSON.stringify(strTag)}.`);
  }
  const strStart = strChunkOff + 8;
  if (strStart + strSize > input.byteLength) {
    throw new Error('Invalid .sin file: str chunk extends past EOF.');
  }

  // Decode null-terminated strings sequentially
  const strings: string[] = [];
  let cursor = strStart;
  const strEnd = strStart + strSize;
  while (cursor < strEnd) {
    const nul = input.indexOf(0, cursor);
    if (nul === -1 || nul >= strEnd) break;
    strings.push(textDecoder.decode(input.subarray(cursor, nul)));
    cursor = nul + 1;
  }

  const samples: SinSampleEntry[] = [];
  for (let i = 0; i < expectedSamples; i++) {
    const eOff = msmpOff + MSMP_HDR_SIZE + i * MSMP_ENTRY_SIZE;
    const rawEntry = input.slice(eOff, eOff + MSMP_ENTRY_SIZE);
    const eView = new DataView(rawEntry.buffer, rawEntry.byteOffset, MSMP_ENTRY_SIZE);
    const strIdx = eView.getUint16(0, true);
    const samplePath = strings[strIdx] ?? '';
    samples.push({
      samplePath,
      level: rawEntry[2],
      velMin: rawEntry[3],
      velMax: rawEntry[4],
      keyMin: rawEntry[5],
      keyMax: rawEntry[6],
      roundRobinIndex: rawEntry[7],
      pedalMin: rawEntry[10],
      pedalMax: rawEntry[11],
      gainComp: eView.getUint16(18, true),
      rootKey: rawEntry[24],
      flags: rawEntry[25],
      rawEntry,
    });
  }

  return {
    level: rawInst[6],
    pan: view.getInt8(8 + 7),
    decay: rawInst[8],
    coarseTune: view.getInt8(8 + 11),
    fineTune: view.getInt8(8 + 12),
    filterCutoff: rawInst[13],
    oneShot: rawInst[14],
    velSensitivity: rawInst[15],
    resonance: rawInst[18],
    cycleMode,
    rawInst,
    rawMsmpHeader,
    samples,
  };
}

/**
 * Serialize a StrikeInstrument to an Alesis Strike `.sin` binary.
 */
export function serializeSin(inst: StrikeInstrument): Uint8Array {
  if (inst.samples.length > MAX_SIN_SAMPLES) {
    throw new Error(`Strike .sin supports at most ${MAX_SIN_SAMPLES} sample entries (got ${inst.samples.length}).`);
  }

  // 1. INST chunk (24 bytes)
  const instPayload = inst.rawInst && inst.rawInst.byteLength === INST_SIZE
    ? new Uint8Array(inst.rawInst)
    : new Uint8Array(INST_SIZE);
  if (!inst.rawInst) {
    instPayload[2] = 1;
    instPayload[20] = 127;
  }
  const instView = new DataView(instPayload.buffer);
  instPayload[6] = clampInt(inst.level, 0, 99);
  instView.setInt8(7, clampInt(inst.pan, -50, 50));
  instPayload[8] = clampInt(inst.decay, 0, 99);
  instView.setInt8(11, clampInt(inst.coarseTune, -48, 48));
  instView.setInt8(12, clampInt(inst.fineTune, -99, 99));
  instPayload[13] = clampInt(inst.filterCutoff, 0, 127);
  instPayload[14] = clampInt(inst.oneShot, 0, 1);
  instPayload[15] = clampInt(inst.velSensitivity, 0, 99);
  instPayload[18] = clampInt(inst.resonance, 0, 99);

  // 2. str chunk (one null-terminated path per sample entry)
  const encodedPaths = inst.samples.map((s) => textEncoder.encode(s.samplePath));
  const strSize = encodedPaths.reduce((acc, b) => acc + b.byteLength + 1, 0);

  // 3. msmp chunk (4-byte header + N * 28-byte entries)
  const n = inst.samples.length;
  const msmpSize = MSMP_HDR_SIZE + n * MSMP_ENTRY_SIZE;
  const msmpPayload = new Uint8Array(msmpSize);
  const msmpView = new DataView(msmpPayload.buffer);

  // Determine max active RR slot to encode msmp+3 when header not preserved or sample count changed
  const maxActiveRR = inst.samples.reduce((m, s) => {
    if (s.roundRobinIndex >= 1 && s.roundRobinIndex <= 16) {
      return Math.max(m, s.roundRobinIndex);
    }
    return m;
  }, 0);

  if (inst.rawMsmpHeader && inst.rawMsmpHeader.byteLength === MSMP_HDR_SIZE && inst.rawMsmpHeader[2] === n) {
    msmpPayload.set(inst.rawMsmpHeader, 0);
    msmpPayload[0] = inst.cycleMode === 'random' ? 1 : 0;
  } else {
    msmpPayload[0] = inst.cycleMode === 'random' ? 1 : 0;
    msmpPayload[1] = 0;
    msmpPayload[2] = n;
    const nib = maxActiveRR > 1 ? Math.min(15, maxActiveRR - 1) : 0;
    msmpPayload[3] = (nib << 4) | nib;
  }

  for (let i = 0; i < n; i++) {
    const s = inst.samples[i];
    const eOff = MSMP_HDR_SIZE + i * MSMP_ENTRY_SIZE;
    if (s.rawEntry && s.rawEntry.byteLength === MSMP_ENTRY_SIZE) {
      msmpPayload.set(s.rawEntry, eOff);
    } else {
      msmpPayload[eOff + 11] = 127; // pedalMax default
    }
    msmpView.setUint16(eOff, i, true);
    msmpPayload[eOff + 2] = clampInt(s.level, 0, 99);
    msmpPayload[eOff + 3] = clampInt(s.velMin, 0, 127);
    msmpPayload[eOff + 4] = clampInt(s.velMax, 0, 127);
    msmpPayload[eOff + 5] = clampInt(s.keyMin, 0, 127);
    msmpPayload[eOff + 6] = clampInt(s.keyMax, 0, 127);
    msmpPayload[eOff + 7] = clampInt(s.roundRobinIndex, 0, 254);
    msmpPayload[eOff + 10] = clampInt(s.pedalMin, 0, 127);
    msmpPayload[eOff + 11] = clampInt(s.pedalMax, 0, 127);
    msmpView.setUint16(eOff + 18, clampInt(s.gainComp, 0, 65535), true);
    msmpPayload[eOff + 24] = clampInt(s.rootKey, 0, 127);
    msmpPayload[eOff + 25] = clampInt(s.flags, 0, 255);
  }

  // Assemble file padded to 4-byte boundary
  const unpaddedLen = 8 + INST_SIZE + 8 + msmpSize + 8 + strSize;
  const padLen = (4 - (unpaddedLen % 4)) % 4;
  const out = new Uint8Array(unpaddedLen + padLen);
  const outView = new DataView(out.buffer);

  let pos = 0;
  writeTag(out, pos, 'INST');
  outView.setUint32(pos + 4, INST_SIZE, true);
  out.set(instPayload, pos + 8);
  pos += 8 + INST_SIZE;

  writeTag(out, pos, 'msmp');
  outView.setUint32(pos + 4, msmpSize, true);
  out.set(msmpPayload, pos + 8);
  pos += 8 + msmpSize;

  writeTag(out, pos, 'str ');
  outView.setUint32(pos + 4, strSize, true);
  pos += 8;
  for (const bytes of encodedPaths) {
    out.set(bytes, pos);
    pos += bytes.byteLength;
    out[pos++] = 0;
  }

  return out;
}

/**
 * Evenly distribute sample paths across velocity ranges (1..127), grouping
 * multiple samples per tier as round-robins if desired.
 */
export function autoMapSamples(
  samplePaths: string[],
  roundRobinsPerLayer = 1,
): SinSampleEntry[] {
  if (samplePaths.length === 0) return [];
  const rrCount = Math.max(1, Math.min(16, Math.round(roundRobinsPerLayer)));
  const layerCount = Math.ceil(samplePaths.length / rrCount);
  const entries: SinSampleEntry[] = [];

  for (let layer = 0; layer < layerCount; layer++) {
    const velMin = layer === 0 ? 1 : Math.floor((layer * 127) / layerCount) + 1;
    const velMax = layer === layerCount - 1 ? 127 : Math.floor(((layer + 1) * 127) / layerCount);
    const slice = samplePaths.slice(layer * rrCount, (layer + 1) * rrCount);
    slice.forEach((samplePath, idx) => {
      entries.push({
        samplePath,
        level: 99,
        velMin: Math.min(velMin, velMax),
        velMax,
        keyMin: 0,
        keyMax: 127,
        roundRobinIndex: slice.length > 1 ? idx + 1 : 254,
        pedalMin: 0,
        pedalMax: 127,
        gainComp: 64,
        rootKey: 60,
        flags: 0,
      });
    });
  }
  return entries;
}
