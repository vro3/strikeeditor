import {
  STRIKE_ZONES,
  STRIKE_ZONE_COUNT,
  type KitLayerSlot,
  type StrikeKit,
  type StrikeKitZone,
  type StrikeZoneId,
} from './types.js';

const KIT_SIZE = 44;
const INST_ZONE_SIZE = 72;
const LAYER_BLOCK_SIZE = 18;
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

function emptyLayer(): KitLayerSlot {
  const rawLayer = new Uint8Array(LAYER_BLOCK_SIZE);
  rawLayer[0] = 90; // +6 level
  rawLayer[2] = 99; // +8 decay
  rawLayer[7] = 127; // +13 filterCutoff
  rawLayer[14] = 127; // +20
  return {
    instrumentPath: null,
    level: 90,
    pan: 0,
    decay: 99,
    coarseTune: 0,
    fineTune: 0,
    filterCutoff: 127,
    oneShot: 0,
    rawLayer,
  };
}

export function createEmptyKit(): StrikeKit {
  const rawKitHeader = new Uint8Array(KIT_SIZE);
  rawKitHeader[2] = 99;
  const zones: StrikeKitZone[] = STRIKE_ZONES.map((meta) => {
    const rawZone = new Uint8Array(INST_ZONE_SIZE);
    writeTag(rawZone, 0, meta.id);
    const dv = new DataView(rawZone.buffer);
    dv.setInt16(4, -1, true);
    dv.setInt16(24, -1, true);
    rawZone.set(emptyLayer().rawLayer!, 6);
    rawZone.set(emptyLayer().rawLayer!, 26);
    rawZone[52] = meta.defaultMidiNote;
    rawZone[53] = 255;
    rawZone[56] = 255;
    rawZone[57] = 255;
    rawZone[58] = 255;
    rawZone[59] = 255;
    rawZone[60] = 255;
    return {
      id: meta.id,
      layerA: emptyLayer(),
      layerB: emptyLayer(),
      midiNote: meta.defaultMidiNote,
      outputAssign: 0,
      rawZone,
    };
  });
  return {
    masterLevel: 99,
    rawKitHeader,
    zones,
  };
}

function parseLayer(buf: Uint8Array, off: number, instrumentPath: string | null): KitLayerSlot {
  const rawLayer = buf.slice(off, off + LAYER_BLOCK_SIZE);
  const dv = new DataView(rawLayer.buffer, rawLayer.byteOffset, LAYER_BLOCK_SIZE);
  return {
    instrumentPath,
    level: rawLayer[0],        // inst+6 / +26
    pan: dv.getInt8(1),        // inst+7 / +27
    decay: rawLayer[2],        // inst+8 / +28
    coarseTune: dv.getInt8(5), // inst+11 / +31
    fineTune: dv.getInt8(6),   // inst+12 / +32
    filterCutoff: rawLayer[7], // inst+13 / +33
    oneShot: rawLayer[8],      // inst+14 / +34
    rawLayer,
  };
}

function writeLayer(zoneBuf: Uint8Array, off: number, layer: KitLayerSlot): void {
  const block = layer.rawLayer && layer.rawLayer.byteLength === LAYER_BLOCK_SIZE
    ? new Uint8Array(layer.rawLayer)
    : new Uint8Array(LAYER_BLOCK_SIZE);
  if (!layer.rawLayer) {
    block[14] = 127;
  }
  const dv = new DataView(block.buffer);
  block[0] = clampInt(layer.level, 0, 99);
  dv.setInt8(1, clampInt(layer.pan, -50, 50));
  block[2] = clampInt(layer.decay, 0, 99);
  dv.setInt8(5, clampInt(layer.coarseTune, -48, 48));
  dv.setInt8(6, clampInt(layer.fineTune, -99, 99));
  block[7] = clampInt(layer.filterCutoff, 0, 127);
  block[8] = clampInt(layer.oneShot, 0, 1);
  zoneBuf.set(block, off);
}

/**
 * Parse an Alesis Strike `.skt` kit binary (`KIT ` + 24× `inst` + `str `).
 */
export function parseSkt(input: Uint8Array): StrikeKit {
  const minLen = 8 + KIT_SIZE + STRIKE_ZONE_COUNT * (8 + INST_ZONE_SIZE) + 8;
  if (input.byteLength < minLen) {
    throw new Error(`Invalid .skt file: buffer too short (${input.byteLength} bytes).`);
  }
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);

  // Chunk 1: KIT 
  const kitTag = readTag(view, 0);
  const kitSize = view.getUint32(4, true);
  if (kitTag !== 'KIT ' || kitSize !== KIT_SIZE) {
    throw new Error(`Invalid .skt KIT header: tag=${JSON.stringify(kitTag)} size=${kitSize}.`);
  }
  const rawKitHeader = input.slice(8, 8 + KIT_SIZE);

  // Chunk 27 (after 24 inst chunks): str 
  const strChunkOff = 8 + KIT_SIZE + STRIKE_ZONE_COUNT * (8 + INST_ZONE_SIZE);
  const strTag = readTag(view, strChunkOff);
  const strSize = view.getUint32(strChunkOff + 4, true);
  if (strTag !== 'str ' || strChunkOff + 8 + strSize > input.byteLength) {
    throw new Error(`Invalid .skt str chunk: tag=${JSON.stringify(strTag)} size=${strSize}.`);
  }

  const strings: string[] = [];
  let cursor = strChunkOff + 8;
  const strEnd = cursor + strSize;
  while (cursor < strEnd) {
    const nul = input.indexOf(0, cursor);
    if (nul === -1 || nul >= strEnd) break;
    strings.push(textDecoder.decode(input.subarray(cursor, nul)));
    cursor = nul + 1;
  }

  const zones: StrikeKitZone[] = [];
  for (let i = 0; i < STRIKE_ZONE_COUNT; i++) {
    const zChunkOff = 8 + KIT_SIZE + i * (8 + INST_ZONE_SIZE);
    const zTag = readTag(view, zChunkOff);
    const zSize = view.getUint32(zChunkOff + 4, true);
    if (zTag !== 'inst' || zSize !== INST_ZONE_SIZE) {
      throw new Error(`Invalid .skt zone #${i} chunk: tag=${JSON.stringify(zTag)} size=${zSize}.`);
    }
    const rawZone = input.slice(zChunkOff + 8, zChunkOff + 8 + INST_ZONE_SIZE);
    const zView = new DataView(rawZone.buffer, rawZone.byteOffset, INST_ZONE_SIZE);
    const id = readTag(zView, 0) as StrikeZoneId;
    const idxA = zView.getInt16(4, true);
    const idxB = zView.getInt16(24, true);
    if (idxA !== -1 && (idxA < 0 || idxA >= strings.length)) {
      throw new Error(`Zone ${id} Layer A string index ${idxA} out of bounds.`);
    }
    if (idxB !== -1 && (idxB < 0 || idxB >= strings.length)) {
      throw new Error(`Zone ${id} Layer B string index ${idxB} out of bounds.`);
    }

    zones.push({
      id,
      layerA: parseLayer(rawZone, 6, idxA >= 0 ? strings[idxA] : null),
      layerB: parseLayer(rawZone, 26, idxB >= 0 ? strings[idxB] : null),
      midiNote: rawZone[52],
      outputAssign: rawZone[49],
      rawZone,
    });
  }

  return {
    masterLevel: rawKitHeader[2],
    rawKitHeader,
    zones,
  };
}

/**
 * Serialize a StrikeKit back to an Alesis Strike `.skt` binary.
 */
export function serializeSkt(kit: StrikeKit): Uint8Array {
  if (kit.zones.length !== STRIKE_ZONE_COUNT) {
    throw new Error(`Strike .skt requires exactly ${STRIKE_ZONE_COUNT} zones (got ${kit.zones.length}).`);
  }

  const strings: string[] = [];
  const strIndexMap = new Map<string, number>();
  const intern = (p: string | null): number => {
    if (!p) return -1;
    const existing = strIndexMap.get(p);
    if (existing !== undefined) return existing;
    const idx = strings.length;
    strings.push(p);
    strIndexMap.set(p, idx);
    return idx;
  };

  const encodedZones: Uint8Array[] = [];
  for (const zone of kit.zones) {
    const zBuf = zone.rawZone && zone.rawZone.byteLength === INST_ZONE_SIZE
      ? new Uint8Array(zone.rawZone)
      : new Uint8Array(INST_ZONE_SIZE);
    const dv = new DataView(zBuf.buffer);
    writeTag(zBuf, 0, zone.id);
    const idxA = intern(zone.layerA.instrumentPath);
    const idxB = intern(zone.layerB.instrumentPath);
    dv.setInt16(4, idxA, true);
    writeLayer(zBuf, 6, zone.layerA);
    dv.setInt16(24, idxB, true);
    writeLayer(zBuf, 26, zone.layerB);
    zBuf[49] = clampInt(zone.outputAssign, 0, 7);
    zBuf[52] = clampInt(zone.midiNote, 0, 255);
    encodedZones.push(zBuf);
  }

  const encodedStrs = strings.map((s) => textEncoder.encode(s));
  const strSize = encodedStrs.reduce((acc, b) => acc + b.byteLength + 1, 0);

  const kitHdr = kit.rawKitHeader && kit.rawKitHeader.byteLength === KIT_SIZE
    ? new Uint8Array(kit.rawKitHeader)
    : new Uint8Array(KIT_SIZE);
  kitHdr[2] = clampInt(kit.masterLevel, 0, 99);

  const unpaddedLen = 8 + KIT_SIZE + STRIKE_ZONE_COUNT * (8 + INST_ZONE_SIZE) + 8 + strSize;
  const padLen = (4 - (unpaddedLen % 4)) % 4;
  const out = new Uint8Array(unpaddedLen + padLen);
  const outView = new DataView(out.buffer);

  let pos = 0;
  writeTag(out, pos, 'KIT ');
  outView.setUint32(pos + 4, KIT_SIZE, true);
  out.set(kitHdr, pos + 8);
  pos += 8 + KIT_SIZE;

  for (const zBuf of encodedZones) {
    writeTag(out, pos, 'inst');
    outView.setUint32(pos + 4, INST_ZONE_SIZE, true);
    out.set(zBuf, pos + 8);
    pos += 8 + INST_ZONE_SIZE;
  }

  writeTag(out, pos, 'str ');
  outView.setUint32(pos + 4, strSize, true);
  pos += 8;
  for (const b of encodedStrs) {
    out.set(b, pos);
    pos += b.byteLength;
    out[pos++] = 0;
  }

  return out;
}

export function referencedSinPaths(kit: StrikeKit): string[] {
  const seen = new Set<string>();
  for (const z of kit.zones) {
    if (z.layerA.instrumentPath) seen.add(z.layerA.instrumentPath);
    if (z.layerB.instrumentPath) seen.add(z.layerB.instrumentPath);
  }
  return Array.from(seen);
}
