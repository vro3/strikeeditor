# Strike Editor

Modern macOS kit, instrument, velocity-layer, round-robin, and SD card editor for the **Alesis Strike**, **Strike Pro**, and **Strike Pro SE** drum modules.

Built in the React 19 + TypeScript + Vite + Electron architecture and Performance Percussion visual grammar as `apps/nonapadeditor` and `apps/sx9padeditor`.

## Run & Build

```bash
npm run dev        # Vite dev server (http://localhost:5225)
npm run build      # Production web bundle (dist/)
npm run electron   # Desktop Electron app with SD volume detection & safe write
npm run typecheck  # TypeScript check
npm test           # Vitest suite
npm run pack:mac   # Package macOS .app (arm64)
```

## Reverse-Engineered Formats (`libs/strike-format`)

Verified against `Alesis Strike Editor 1.1.6` (`Panel`) and all **1,902 `.sin`** + **137 `.skt`** v1.5 factory files:

- **`.sin` (Strike Instrument):** `INST` (24 B global level/pan/decay/tune/filter) + `msmp` (4 B header with Round-Robin/Random cycle flag + `N × 28 B` sample velocity/key/RR/pedal entries) + `str ` (null-terminated `Samples/`-relative `.wav` paths, 4-byte padded).
- **`.skt` (Strike Kit):** `KIT ` (44 B master/FX header) + 24 × `inst` (72 B trigger zones `S1H `..`K2H ` with Layer A + Layer B `.sin` references, mixer, MIDI note, output assign) + `str ` (null-terminated `Instruments/`-relative `.sin` paths, 4-byte padded).
- **Audio & RAM budget:** 44.1 kHz 16-bit PCM WAV validation & resampling, plus live **200 MB per-kit RAM budget** tracking.
- **Safety:** Automatic pre-write backups to `~/Documents/Performance Percussion/Strike Editor Backups/<timestamp>/`, SHA-256 verified atomic file writes, and `._*` AppleDouble cleanup.
