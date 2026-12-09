/**
 * Alesis Strike / Strike Pro / Strike Pro SE binary format types & constants.
 * Reverse-engineered from Alesis Strike Editor 1.1.6 (`Panel`) and verified
 * against all 1,902 `.sin` and 137 `.skt` v1.5 factory files.
 */

export const STRIKE_SAMPLE_RATE = 44100;
export const STRIKE_BIT_DEPTH = 16;
export const MAX_KIT_RAM_BYTES = 200 * 1024 * 1024; // 200 MB per-kit hardware ceiling
export const MAX_SIN_SAMPLES = 240;
export const STRIKE_ZONE_COUNT = 24;

export const ZONE_FOURCCS = [
  'S1H ', 'S1R ',
  'T1H ', 'T1R ',
  'T2H ', 'T2R ',
  'T3H ', 'T3R ',
  'T4H ', 'T4R ',
  'R1D ', 'R1B ', 'R1E ',
  'C1B ', 'C1E ',
  'C2B ', 'C2E ',
  'C3B ', 'C3E ',
  'H1B ', 'H1E ', 'H1F ',
  'K1H ', 'K2H ',
] as const;

export type StrikeZoneId = (typeof ZONE_FOURCCS)[number];

export interface StrikeZoneMeta {
  id: StrikeZoneId;
  padGroup: 'Snare' | 'Tom 1' | 'Tom 2' | 'Tom 3' | 'Tom 4' | 'Ride' | 'Crash 1' | 'Crash 2' | 'Crash 3' | 'Hi-Hat' | 'Kick';
  zoneName: string;
  shortCode: string;
  defaultMidiNote: number;
}

export const STRIKE_ZONES: readonly StrikeZoneMeta[] = [
  { id: 'S1H ', padGroup: 'Snare', zoneName: 'Head', shortCode: 'S1H', defaultMidiNote: 38 },
  { id: 'S1R ', padGroup: 'Snare', zoneName: 'Rim', shortCode: 'S1R', defaultMidiNote: 40 },
  { id: 'T1H ', padGroup: 'Tom 1', zoneName: 'Head', shortCode: 'T1H', defaultMidiNote: 50 },
  { id: 'T1R ', padGroup: 'Tom 1', zoneName: 'Rim', shortCode: 'T1R', defaultMidiNote: 48 },
  { id: 'T2H ', padGroup: 'Tom 2', zoneName: 'Head', shortCode: 'T2H', defaultMidiNote: 47 },
  { id: 'T2R ', padGroup: 'Tom 2', zoneName: 'Rim', shortCode: 'T2R', defaultMidiNote: 45 },
  { id: 'T3H ', padGroup: 'Tom 3', zoneName: 'Head', shortCode: 'T3H', defaultMidiNote: 43 },
  { id: 'T3R ', padGroup: 'Tom 3', zoneName: 'Rim', shortCode: 'T3R', defaultMidiNote: 58 },
  { id: 'T4H ', padGroup: 'Tom 4', zoneName: 'Head', shortCode: 'T4H', defaultMidiNote: 41 },
  { id: 'T4R ', padGroup: 'Tom 4', zoneName: 'Rim', shortCode: 'T4R', defaultMidiNote: 73 },
  { id: 'R1D ', padGroup: 'Ride', zoneName: 'Bell', shortCode: 'R1D', defaultMidiNote: 53 },
  { id: 'R1B ', padGroup: 'Ride', zoneName: 'Bow', shortCode: 'R1B', defaultMidiNote: 51 },
  { id: 'R1E ', padGroup: 'Ride', zoneName: 'Edge', shortCode: 'R1E', defaultMidiNote: 59 },
  { id: 'C1B ', padGroup: 'Crash 1', zoneName: 'Bow', shortCode: 'C1B', defaultMidiNote: 48 },
  { id: 'C1E ', padGroup: 'Crash 1', zoneName: 'Edge', shortCode: 'C1E', defaultMidiNote: 49 },
  { id: 'C2B ', padGroup: 'Crash 2', zoneName: 'Bow', shortCode: 'C2B', defaultMidiNote: 60 },
  { id: 'C2E ', padGroup: 'Crash 2', zoneName: 'Edge', shortCode: 'C2E', defaultMidiNote: 57 },
  { id: 'C3B ', padGroup: 'Crash 3', zoneName: 'Bow', shortCode: 'C3B', defaultMidiNote: 28 },
  { id: 'C3E ', padGroup: 'Crash 3', zoneName: 'Edge', shortCode: 'C3E', defaultMidiNote: 55 },
  { id: 'H1B ', padGroup: 'Hi-Hat', zoneName: 'Bow', shortCode: 'H1B', defaultMidiNote: 8 },
  { id: 'H1E ', padGroup: 'Hi-Hat', zoneName: 'Edge', shortCode: 'H1E', defaultMidiNote: 7 },
  { id: 'H1F ', padGroup: 'Hi-Hat', zoneName: 'Pedal / Chick', shortCode: 'H1F', defaultMidiNote: 22 },
  { id: 'K1H ', padGroup: 'Kick', zoneName: 'Kick 1', shortCode: 'K1H', defaultMidiNote: 36 },
  { id: 'K2H ', padGroup: 'Kick', zoneName: 'Kick 2', shortCode: 'K2H', defaultMidiNote: 35 },
] as const;

export type CycleMode = 'round-robin' | 'random';

export interface SinSampleEntry {
  /** Relative path under Samples/, e.g. "Custom/Snare_Soft_1.wav" */
  samplePath: string;
  /** 0..99 (default 99) */
  level: number;
  /** 0..127 */
  velMin: number;
  /** 0..127 */
  velMax: number;
  /** 0..127 (default 0) */
  keyMin: number;
  /** 0..127 (default 127) */
  keyMax: number;
  /** 1..N for active round-robin slot, or 254 (0xFE) when disabled */
  roundRobinIndex: number;
  /** 0..127 Hi-hat pedal min (default 0) */
  pedalMin: number;
  /** 0..127 Hi-hat pedal max (default 127) */
  pedalMax: number;
  /** Velocity/gain compensation word at +18..19 (default 64) */
  gainComp: number;
  /** Root MIDI note (0 or 60) */
  rootKey: number;
  /** Flags byte at +25 (default 0) */
  flags: number;
  /** Raw 28-byte record preserved for exact byte round-trip of unedited fields */
  rawEntry?: Uint8Array;
}

export interface StrikeInstrument {
  /** Layer-level volume 0..99 (INST+6, default 90) */
  level: number;
  /** Pan signed -50..+50 stored at INST+7 (default 0) */
  pan: number;
  /** Decay 0..99 (INST+8, default 99) */
  decay: number;
  /** Coarse tune semitones int8 (INST+11, default 0) */
  coarseTune: number;
  /** Fine tune cents int8 (INST+12, default 0) */
  fineTune: number;
  /** Filter cutoff 0..127 (INST+13, default 127) */
  filterCutoff: number;
  /** Poly/one-shot mode byte (INST+14, default 0) */
  oneShot: number;
  /** Velocity to filter/env (INST+15, default 0) */
  velSensitivity: number;
  /** Resonance / vel dynamics (INST+18, default 0) */
  resonance: number;
  /** Sample cycle mode across round-robins (msmp+0: 0 = round-robin, 1 = random) */
  cycleMode: CycleMode;
  /** Raw 24-byte INST payload for byte-exact preservation of reserved bytes */
  rawInst?: Uint8Array;
  /** Raw 4-byte msmp header for byte-exact preservation when sample topology unchanged */
  rawMsmpHeader?: Uint8Array;
  samples: SinSampleEntry[];
}

export interface KitLayerSlot {
  /** Relative path under Instruments/, e.g. "Snares/MySnare.sin", or null if empty */
  instrumentPath: string | null;
  /** 0..99 (default 90) */
  level: number;
  /** Signed pan -50..+50 (default 0) */
  pan: number;
  /** Decay 0..99 (default 99) */
  decay: number;
  /** Coarse tune int8 (default 0) */
  coarseTune: number;
  /** Fine tune int8 (default 0) */
  fineTune: number;
  /** Filter cutoff 0..127 (default 127) */
  filterCutoff: number;
  /** One-shot flag (default 0) */
  oneShot: number;
  /** Raw 18-byte layer block (+6..+23 or +26..+43) preserved for round-trip fidelity */
  rawLayer?: Uint8Array;
}

export interface StrikeKitZone {
  id: StrikeZoneId;
  layerA: KitLayerSlot;
  layerB: KitLayerSlot;
  /** Zone MIDI output note 0..127 (inst+52, or 0xFF if unset) */
  midiNote: number;
  /** Output routing pair index (inst+49, 0..3) */
  outputAssign: number;
  /** Raw 72-byte inst chunk payload preserved for untouched kit/zone DSP parameters */
  rawZone?: Uint8Array;
}

export interface StrikeKit {
  /** Master kit output level 0..99 (KIT+2, default 99) */
  masterLevel: number;
  /** Raw 44-byte KIT header chunk preserved for global FX/reverb/comp/EQ */
  rawKitHeader: Uint8Array;
  /** Exactly 24 trigger zones in Strike order */
  zones: StrikeKitZone[];
}

export interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataBytes: number;
  frameCount: number;
  durationSec: number;
  isStrikeCompatible: boolean;
}
