import { STRIKE_SAMPLE_RATE } from 'strike-format/types.js';
import { float32ToStrikeWav, inspectWav } from 'strike-format/wav.js';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext {
  if (!sharedCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

export async function playWavBytes(wavBytes: Uint8Array, gainScalar = 1): Promise<void> {
  if (!wavBytes || wavBytes.byteLength < 44) return;
  const ctx = getAudioContext();
  const copy = wavBytes.slice().buffer;
  const decoded = await ctx.decodeAudioData(copy);
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  gain.gain.value = Math.max(0, Math.min(1, gainScalar));
  src.buffer = decoded;
  src.connect(gain);
  gain.connect(ctx.destination);
  src.start();
}

const MAX_IMPORT_BYTES = 64 * 1024 * 1024;

export async function decodeAudioFileToStrikeWav(file: File): Promise<Uint8Array> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error(`"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB (max 64 MB).`);
  }
  const raw = new Uint8Array(await file.arrayBuffer());
  if (raw.byteLength >= 44 && raw[0] === 0x52 && raw[1] === 0x49 && raw[2] === 0x46 && raw[3] === 0x46) {
    try {
      const info = inspectWav(raw);
      if (info.isStrikeCompatible) return raw;
    } catch {
      // Fall back to Web Audio decode + resample
    }
  }
  const ctx = getAudioContext();
  const decoded = await ctx.decodeAudioData(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const channels: Float32Array[] = [];
  const count = Math.min(2, decoded.numberOfChannels);
  for (let c = 0; c < count; c++) {
    channels.push(decoded.getChannelData(c));
  }
  return float32ToStrikeWav(channels, decoded.sampleRate);
}

export function synthWav(seconds: number, fn: (t: number) => number): Uint8Array {
  const frames = Math.floor(STRIKE_SAMPLE_RATE * seconds);
  const ch = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    ch[i] = Math.max(-1, Math.min(1, fn(i / STRIKE_SAMPLE_RATE)));
  }
  return float32ToStrikeWav([ch], STRIKE_SAMPLE_RATE);
}
