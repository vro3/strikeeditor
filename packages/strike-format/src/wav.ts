import {
  MAX_KIT_RAM_BYTES,
  STRIKE_BIT_DEPTH,
  STRIKE_SAMPLE_RATE,
  type StrikeInstrument,
  type StrikeKit,
  type WavInfo,
} from './types.js';
import { referencedSinPaths } from './skt.js';

/**
 * Parse a standard RIFF WAVE header and verify Strike compatibility (44.1 kHz, 16-bit PCM).
 */
export function inspectWav(bytes: Uint8Array): WavInfo {
  if (bytes.byteLength < 44) {
    throw new Error('Invalid WAV: file shorter than 44 bytes.');
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Invalid WAV: missing RIFF/WAVE header.');
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataBytes = 0;

  let off = 12;
  while (off + 8 <= bytes.byteLength) {
    const id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
    const size = dv.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= bytes.byteLength) {
      audioFormat = dv.getUint16(body, true);
      channels = dv.getUint16(body + 2, true);
      sampleRate = dv.getUint32(body + 4, true);
      bitsPerSample = dv.getUint16(body + 14, true);
    } else if (id === 'data') {
      dataBytes = Math.min(size, bytes.byteLength - body);
    }
    off = body + size + (size % 2);
  }

  if (channels === 0 || sampleRate === 0) {
    throw new Error('Invalid WAV: missing fmt chunk.');
  }
  const bytesPerFrame = channels * (bitsPerSample / 8);
  const frameCount = bytesPerFrame > 0 ? Math.floor(dataBytes / bytesPerFrame) : 0;
  const durationSec = sampleRate > 0 ? frameCount / sampleRate : 0;
  const isStrikeCompatible =
    audioFormat === 1 &&
    sampleRate === STRIKE_SAMPLE_RATE &&
    bitsPerSample === STRIKE_BIT_DEPTH &&
    (channels === 1 || channels === 2);

  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataBytes,
    frameCount,
    durationSec,
    isStrikeCompatible,
  };
}

/**
 * Encode interleaved Int16 PCM channels (1 or 2) into a 44.1 kHz 16-bit WAV file.
 */
export function encodeWav441k16(channelsData: Int16Array[], sampleRate = STRIKE_SAMPLE_RATE): Uint8Array {
  const numChannels = channelsData.length;
  if (numChannels !== 1 && numChannels !== 2) {
    throw new Error(`Expected 1 or 2 channels, got ${numChannels}.`);
  }
  const frames = channelsData[0].length;
  const dataBytes = frames * numChannels * 2;
  const out = new Uint8Array(44 + dataBytes);
  const dv = new DataView(out.buffer);

  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  dv.setUint32(4, 36 + dataBytes, true);
  out.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  out.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt 
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, numChannels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * numChannels * 2, true);
  dv.setUint16(32, numChannels * 2, true);
  dv.setUint16(34, 16, true);
  out.set([0x64, 0x61, 0x74, 0x61], 36); // data
  dv.setUint32(40, dataBytes, true);

  let pos = 44;
  for (let i = 0; i < frames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      dv.setInt16(pos, channelsData[ch][i], true);
      pos += 2;
    }
  }
  return out;
}

/**
 * Convert Float32 channel arrays at any source sample rate to 44.1 kHz 16-bit WAV bytes.
 */
export function float32ToStrikeWav(channels: Float32Array[], sourceSampleRate: number): Uint8Array {
  if (channels.length === 0) throw new Error('No audio channels provided.');
  const chCount = Math.min(2, channels.length);
  const srcLen = channels[0].length;
  const ratio = sourceSampleRate / STRIKE_SAMPLE_RATE;
  const dstLen = Math.max(1, Math.round(srcLen / ratio));
  const outCh: Int16Array[] = [];

  for (let ch = 0; ch < chCount; ch++) {
    const src = channels[ch];
    const dst = new Int16Array(dstLen);
    for (let i = 0; i < dstLen; i++) {
      const pos = i * ratio;
      const i0 = Math.min(srcLen - 1, Math.floor(pos));
      const i1 = Math.min(srcLen - 1, i0 + 1);
      const frac = pos - i0;
      const sample = src[i0] * (1 - frac) + src[i1] * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      dst[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    }
    outCh.push(dst);
  }
  return encodeWav441k16(outCh, STRIKE_SAMPLE_RATE);
}

/**
 * Estimate total unique sample RAM footprint for a kit (Strike enforces 200 MB per kit).
 */
export function calculateKitRamBytes(
  kit: StrikeKit,
  instrumentsByPath: ReadonlyMap<string, StrikeInstrument>,
  sampleSizesByPath: ReadonlyMap<string, number>,
): { totalBytes: number; percentUsed: number; overLimit: boolean; uniqueSampleCount: number } {
  const sinPaths = referencedSinPaths(kit);
  const uniqueSamples = new Set<string>();
  for (const sinPath of sinPaths) {
    const inst = instrumentsByPath.get(sinPath);
    if (!inst) continue;
    for (const entry of inst.samples) {
      if (entry.samplePath) uniqueSamples.add(entry.samplePath);
    }
  }
  let totalBytes = 0;
  for (const sPath of uniqueSamples) {
    totalBytes += sampleSizesByPath.get(sPath) ?? 0;
  }
  return {
    totalBytes,
    percentUsed: Math.min(999, (totalBytes / MAX_KIT_RAM_BYTES) * 100),
    overLimit: totalBytes > MAX_KIT_RAM_BYTES,
    uniqueSampleCount: uniqueSamples.size,
  };
}
