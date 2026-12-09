import { autoMapSamples, createEmptyInstrument } from 'strike-format/sin.js';
import { createEmptyKit } from 'strike-format/skt.js';
import type { StrikeInstrument, StrikeKit } from 'strike-format/types.js';
import { synthWav } from './audio.js';

export interface StrikeWorkspaceDoc {
  kits: Map<string, StrikeKit>;
  instruments: Map<string, StrikeInstrument>;
  samples: Map<string, Uint8Array>;
  sampleSizes: Map<string, number>;
}

function makeNoiseFn(seedInit = 4242): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 1073741823.5 - 1;
  };
}

export function createStarterWorkspace(): StrikeWorkspaceDoc {
  const samples = new Map<string, Uint8Array>();
  const sampleSizes = new Map<string, number>();

  const addWav = (relPath: string, bytes: Uint8Array) => {
    samples.set(relPath, bytes);
    sampleSizes.set(relPath, bytes.byteLength);
  };

  const n1 = makeNoiseFn(101);
  const n2 = makeNoiseFn(202);
  const n3 = makeNoiseFn(303);

  addWav('Starter/Kick_Soft.wav', synthWav(0.35, (t) => Math.sin(2 * Math.PI * (52 + 80 * Math.exp(-t * 32)) * t) * Math.exp(-t * 7.5) * 0.58));
  addWav('Starter/Kick_Hard.wav', synthWav(0.42, (t) => Math.sin(2 * Math.PI * (48 + 130 * Math.exp(-t * 40)) * t) * Math.exp(-t * 6.5) * 0.94));

  addWav('Starter/Snare_Soft_RR1.wav', synthWav(0.20, (t) => (Math.sin(2 * Math.PI * 190 * t) * 0.4 + n1() * 0.35) * Math.exp(-t * 20)));
  addWav('Starter/Snare_Soft_RR2.wav', synthWav(0.20, (t) => (Math.sin(2 * Math.PI * 193 * t) * 0.4 + n2() * 0.36) * Math.exp(-t * 19)));
  addWav('Starter/Snare_Hard_RR1.wav', synthWav(0.28, (t) => (Math.sin(2 * Math.PI * (185 + 75 * Math.exp(-t * 45)) * t) * 0.6 + n2() * 0.7) * Math.exp(-t * 14)));
  addWav('Starter/Snare_Hard_RR2.wav', synthWav(0.28, (t) => (Math.sin(2 * Math.PI * (187 + 75 * Math.exp(-t * 45)) * t) * 0.6 + n3() * 0.72) * Math.exp(-t * 14)));

  addWav('Starter/Tom_High.wav', synthWav(0.34, (t) => Math.sin(2 * Math.PI * (138 + 65 * Math.exp(-t * 24)) * t) * Math.exp(-t * 8) * 0.85));
  addWav('Starter/Tom_Low.wav', synthWav(0.38, (t) => Math.sin(2 * Math.PI * (88 + 50 * Math.exp(-t * 22)) * t) * Math.exp(-t * 7.5) * 0.88));
  addWav('Starter/Crash_Bright.wav', synthWav(0.55, (t) => n1() * Math.exp(-t * 4.5) * 0.48));
  addWav('Starter/Hat_Closed.wav', synthWav(0.09, (t) => n3() * Math.exp(-t * 45) * 0.45));

  const instruments = new Map<string, StrikeInstrument>();

  const kick = createEmptyInstrument();
  kick.samples = autoMapSamples(['Starter/Kick_Soft.wav', 'Starter/Kick_Hard.wav'], 1);
  instruments.set('Kicks/Starter Kick.sin', kick);

  const snare = createEmptyInstrument();
  snare.samples = autoMapSamples([
    'Starter/Snare_Soft_RR1.wav',
    'Starter/Snare_Soft_RR2.wav',
    'Starter/Snare_Hard_RR1.wav',
    'Starter/Snare_Hard_RR2.wav',
  ], 2);
  instruments.set('Snares/Starter Snare.sin', snare);

  const tomHi = createEmptyInstrument();
  tomHi.samples = autoMapSamples(['Starter/Tom_High.wav'], 1);
  instruments.set('Toms/Starter Tom High.sin', tomHi);

  const tomLo = createEmptyInstrument();
  tomLo.samples = autoMapSamples(['Starter/Tom_Low.wav'], 1);
  instruments.set('Toms/Starter Tom Low.sin', tomLo);

  const crash = createEmptyInstrument();
  crash.samples = autoMapSamples(['Starter/Crash_Bright.wav'], 1);
  instruments.set('Crashes/Starter Crash.sin', crash);

  const hat = createEmptyInstrument();
  hat.samples = autoMapSamples(['Starter/Hat_Closed.wav'], 1);
  instruments.set('HiHats/Starter Hat.sin', hat);

  const kit = createEmptyKit();
  const byId = new Map(kit.zones.map((z) => [z.id, z]));
  byId.get('K1H ')!.layerA.instrumentPath = 'Kicks/Starter Kick.sin';
  byId.get('S1H ')!.layerA.instrumentPath = 'Snares/Starter Snare.sin';
  byId.get('T1H ')!.layerA.instrumentPath = 'Toms/Starter Tom High.sin';
  byId.get('T3H ')!.layerA.instrumentPath = 'Toms/Starter Tom Low.sin';
  byId.get('C1B ')!.layerA.instrumentPath = 'Crashes/Starter Crash.sin';
  byId.get('H1B ')!.layerA.instrumentPath = 'HiHats/Starter Hat.sin';

  const kits = new Map<string, StrikeKit>();
  kits.set('User/001-Starter Studio.skt', kit);

  return { kits, instruments, samples, sampleSizes };
}
