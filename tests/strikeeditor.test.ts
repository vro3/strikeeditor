import { describe, expect, it } from 'vitest';
import { parseSin, serializeSin } from 'strike-format/sin.js';
import { parseSkt, serializeSkt } from 'strike-format/skt.js';
import { calculateKitRamBytes, inspectWav } from 'strike-format/wav.js';
import { createStarterWorkspace } from '../src/renderer/starter.js';

describe('strikeeditor starter workspace', () => {
  it('builds a valid starter kit, instruments, and 44.1 kHz 16-bit WAV samples', () => {
    const ws = createStarterWorkspace();
    expect(ws.kits.size).toBe(1);
    expect(ws.instruments.size).toBe(6);
    expect(ws.samples.size).toBe(10);

    for (const [rel, wav] of ws.samples) {
      const info = inspectWav(wav);
      expect(info.isStrikeCompatible, rel).toBe(true);
      expect(info.sampleRate).toBe(44100);
      expect(info.bitsPerSample).toBe(16);
    }

    for (const [rel, inst] of ws.instruments) {
      const raw = serializeSin(inst);
      const reparsed = parseSin(raw);
      expect(reparsed.samples.length, rel).toBe(inst.samples.length);
      for (const s of reparsed.samples) {
        expect(ws.samples.has(s.samplePath), `${rel} -> ${s.samplePath}`).toBe(true);
      }
    }

    const [kitRel, kit] = Array.from(ws.kits.entries())[0];
    const sktBytes = serializeSkt(kit);
    const parsedKit = parseSkt(sktBytes);
    expect(parsedKit.zones.length).toBe(24);
    const budget = calculateKitRamBytes(parsedKit, ws.instruments, ws.sampleSizes);
    expect(budget.overLimit).toBe(false);
    expect(budget.uniqueSampleCount).toBe(10);
    expect(kitRel).toContain('.skt');
  });
});
