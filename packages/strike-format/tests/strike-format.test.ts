import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  autoMapSamples,
  createEmptyInstrument,
  parseSin,
  serializeSin,
} from '../src/sin.js';
import {
  createEmptyKit,
  parseSkt,
  referencedSinPaths,
  serializeSkt,
} from '../src/skt.js';
import {
  MAX_KIT_RAM_BYTES,
  STRIKE_ZONES,
} from '../src/types.js';
import {
  calculateKitRamBytes,
  encodeWav441k16,
  float32ToStrikeWav,
  inspectWav,
} from '../src/wav.js';
import {
  ensureExtension,
  isAppleDoubleFilename,
  normalizeStrikeRelPath,
} from '../src/sd.js';

function collectFiles(dir: string, ext: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (d: string) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.toLowerCase().endsWith(ext)) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

const FACTORY_ROOT = '/tmp/strike-re/factory_fixtures';
const FACTORY_SIN = collectFiles(path.join(FACTORY_ROOT, 'Instruments'), '.sin');
const FACTORY_SKT = collectFiles(path.join(FACTORY_ROOT, 'Kits'), '.skt');

describe('strike-format .sin codec', () => {
  it('round-trips synthetic multi-velocity round-robin .sin cleanly', () => {
    const inst = createEmptyInstrument();
    inst.level = 95;
    inst.pan = -12;
    inst.decay = 88;
    inst.coarseTune = 2;
    inst.fineTune = -15;
    inst.filterCutoff = 110;
    inst.cycleMode = 'random';
    inst.samples = autoMapSamples(
      [
        'CustomSnare/Soft_RR1.wav',
        'CustomSnare/Soft_RR2.wav',
        'CustomSnare/Hard_RR1.wav',
        'CustomSnare/Hard_RR2.wav',
      ],
      2,
    );

    const bytes = serializeSin(inst);
    expect(bytes.byteLength % 4).toBe(0);
    const parsed = parseSin(bytes);
    expect(parsed.level).toBe(95);
    expect(parsed.pan).toBe(-12);
    expect(parsed.decay).toBe(88);
    expect(parsed.coarseTune).toBe(2);
    expect(parsed.fineTune).toBe(-15);
    expect(parsed.filterCutoff).toBe(110);
    expect(parsed.cycleMode).toBe('random');
    expect(parsed.samples).toHaveLength(4);
    expect(parsed.samples[0].velMin).toBe(1);
    expect(parsed.samples[0].velMax).toBe(63);
    expect(parsed.samples[0].roundRobinIndex).toBe(1);
    expect(parsed.samples[1].roundRobinIndex).toBe(2);
    expect(parsed.samples[2].velMin).toBe(64);
    expect(parsed.samples[2].velMax).toBe(127);

    // Second pass produces identical bytes
    expect(Buffer.from(serializeSin(parsed))).toEqual(Buffer.from(bytes));
  });

  it('rejects truncated or malformed .sin buffers', () => {
    expect(() => parseSin(new Uint8Array(10))).toThrow();
    const badMagic = new Uint8Array(64);
    expect(() => parseSin(badMagic)).toThrow(/INST/);
  });

  it.skipIf(FACTORY_SIN.length === 0)(
    `round-trips all ${FACTORY_SIN.length} factory v1.5 .sin files byte-for-byte`,
    () => {
      expect(FACTORY_SIN.length).toBe(1902);
      for (const file of FACTORY_SIN) {
        const orig = fs.readFileSync(file);
        const parsed = parseSin(orig);
        const reserialized = Buffer.from(serializeSin(parsed));
        if (!orig.equals(reserialized)) {
          throw new Error(`Byte mismatch on ${file} (${orig.length} vs ${reserialized.length})`);
        }
      }
    },
  );
});

describe('strike-format .skt codec', () => {
  it('round-trips synthetic 24-zone .skt with deduplicated string paths', () => {
    const kit = createEmptyKit();
    kit.masterLevel = 92;
    kit.zones[0].layerA.instrumentPath = 'Snares/CustomSnare.sin';
    kit.zones[0].layerB.instrumentPath = 'Snares/CustomSnare_Layer.sin';
    kit.zones[0].layerB.level = 70;
    kit.zones[0].layerB.pan = 15;
    kit.zones[1].layerA.instrumentPath = 'Snares/CustomSnare.sin'; // duplicate path should share index
    kit.zones[22].layerA.instrumentPath = 'Kicks/TightKick.sin';
    kit.zones[22].midiNote = 36;
    kit.zones[22].outputAssign = 1;

    const bytes = serializeSkt(kit);
    expect(bytes.byteLength % 4).toBe(0);
    const parsed = parseSkt(bytes);
    expect(parsed.masterLevel).toBe(92);
    expect(parsed.zones).toHaveLength(STRIKE_ZONES.length);
    expect(parsed.zones[0].layerA.instrumentPath).toBe('Snares/CustomSnare.sin');
    expect(parsed.zones[0].layerB.instrumentPath).toBe('Snares/CustomSnare_Layer.sin');
    expect(parsed.zones[0].layerB.level).toBe(70);
    expect(parsed.zones[0].layerB.pan).toBe(15);
    expect(parsed.zones[1].layerA.instrumentPath).toBe('Snares/CustomSnare.sin');
    expect(parsed.zones[22].outputAssign).toBe(1);
    expect(referencedSinPaths(parsed)).toEqual([
      'Snares/CustomSnare.sin',
      'Snares/CustomSnare_Layer.sin',
      'Kicks/TightKick.sin',
    ]);
    expect(Buffer.from(serializeSkt(parsed))).toEqual(Buffer.from(bytes));
  });

  it('rejects malformed .skt buffers', () => {
    expect(() => parseSkt(new Uint8Array(100))).toThrow();
  });

  it.skipIf(FACTORY_SKT.length === 0)(
    `round-trips all ${FACTORY_SKT.length} factory v1.5 .skt files byte-for-byte`,
    () => {
      expect(FACTORY_SKT.length).toBe(137);
      for (const file of FACTORY_SKT) {
        const orig = fs.readFileSync(file);
        const parsed = parseSkt(orig);
        const reserialized = Buffer.from(serializeSkt(parsed));
        if (!orig.equals(reserialized)) {
          throw new Error(`Byte mismatch on ${file} (${orig.length} vs ${reserialized.length})`);
        }
      }
    },
  );
});

describe('strike-format WAV, RAM budget & SD path helpers', () => {
  it('encodes, inspects, and resamples WAVs to 44.1 kHz 16-bit PCM', () => {
    const pcm = new Int16Array(4410);
    for (let i = 0; i < pcm.length; i++) {
      pcm[i] = Math.round(Math.sin((i / 44100) * 440 * Math.PI * 2) * 16000);
    }
    const wav = encodeWav441k16([pcm], 44100);
    const info = inspectWav(wav);
    expect(info.sampleRate).toBe(44100);
    expect(info.bitsPerSample).toBe(16);
    expect(info.channels).toBe(1);
    expect(info.isStrikeCompatible).toBe(true);
    expect(info.frameCount).toBe(4410);

    // 48 kHz Float32 resampled down to 44.1 kHz
    const src48 = new Float32Array(4800).fill(0.25);
    const converted = float32ToStrikeWav([src48, src48], 48000);
    const convInfo = inspectWav(converted);
    expect(convInfo.isStrikeCompatible).toBe(true);
    expect(convInfo.channels).toBe(2);
    expect(convInfo.frameCount).toBe(4410);
  });

  it('calculates deduplicated 200 MB kit RAM budget', () => {
    const kit = createEmptyKit();
    kit.zones[0].layerA.instrumentPath = 'Snares/SnareA.sin';
    kit.zones[1].layerA.instrumentPath = 'Snares/SnareA.sin'; // shared .sin
    const inst = createEmptyInstrument();
    inst.samples = autoMapSamples(['Snares/a.wav', 'Snares/b.wav']);
    const instMap = new Map([['Snares/SnareA.sin', inst]]);
    const sizeMap = new Map([
      ['Snares/a.wav', 120 * 1024 * 1024],
      ['Snares/b.wav', 90 * 1024 * 1024],
    ]);
    const budget = calculateKitRamBytes(kit, instMap, sizeMap);
    expect(budget.uniqueSampleCount).toBe(2);
    expect(budget.totalBytes).toBe(210 * 1024 * 1024);
    expect(budget.overLimit).toBe(true);
    expect(MAX_KIT_RAM_BYTES).toBe(200 * 1024 * 1024);
  });

  it('normalizes relative SD paths and rejects traversal / AppleDouble', () => {
    expect(normalizeStrikeRelPath('\\Samples\\Custom\\Hit.wav')).toBe('Samples/Custom/Hit.wav');
    expect(() => normalizeStrikeRelPath('../secret.wav')).toThrow();
    expect(ensureExtension('Snares/MySnare', '.sin')).toBe('Snares/MySnare.sin');
    expect(isAppleDoubleFilename('._MyKit.skt')).toBe(true);
    expect(isAppleDoubleFilename('MyKit.skt')).toBe(false);
  });
});
