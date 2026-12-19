# Strike Editor

> [!WARNING]
> **UNTESTED ON PHYSICAL HARDWARE — USE AT YOUR OWN RISK & BACK UP YOUR SD CARD FIRST.**
>
> **We do not own a physical Alesis Strike, Strike Pro, or Strike Pro SE module, so this app has NOT been tested on a real device yet.**
>
> We built this using our experience reverse-engineering and shipping editors for other percussion hardware (Roland SPD-SX / SPD-SX Pro, Roland HPD-20, Millenium NonaPad / Avatar PD705, and Pearl Mimic Pro), by disassembling the official `Alesis Strike Editor 1.1.6` binary and verifying byte-for-byte round-trip parsing/writing against all **1,902 `.sin`** and **137 `.skt`** files from the official Strike v1.5 content update.
>
> We did the best we could without hardware in hand—**please fork this repository, test on your module, and open issues or pull requests with real-hardware findings!**

Modern macOS kit, instrument, velocity-layer, round-robin, and SD card editor for the **Alesis Strike**, **Strike Pro**, and **Strike Pro SE** drum modules.

Built in React 19 + TypeScript + Vite + Electron in the Performance Percussion visual grammar.

## Run & Build

```bash
npm ci             # installs locked deps + local packages/strike-format
npm run dev        # Vite dev server (http://localhost:5225)
npm run build      # Production web bundle (dist/)
npm run electron   # Desktop Electron app with SD volume detection & safe write
npm run typecheck  # TypeScript check
npm test           # Vitest suite (app + vendored strike-format tests)
npm run pack:mac   # Package macOS .app (arm64)
```

## Reverse-Engineered Formats (`packages/strike-format`)

Verified offline against `Alesis Strike Editor 1.1.6` (`Panel`) and all **1,902 `.sin`** + **137 `.skt`** v1.5 factory files:

- **`.sin` (Strike Instrument):** `INST` (24 B global level/pan/decay/tune/filter) + `msmp` (4 B header with Round-Robin/Random cycle flag + `N × 28 B` sample velocity/key/RR/pedal entries) + `str ` (null-terminated `Samples/`-relative `.wav` paths, 4-byte padded).
- **`.skt` (Strike Kit):** `KIT ` (44 B master/FX header) + 24 × `inst` (72 B trigger zones `S1H `..`K2H ` with Layer A + Layer B `.sin` references, mixer, MIDI note, output assign) + `str ` (null-terminated `Instruments/`-relative `.sin` paths, 4-byte padded).
- **Audio & RAM budget:** 44.1 kHz 16-bit PCM WAV validation & resampling, plus live **200 MB per-kit RAM budget** tracking.
- **Safety:** Automatic pre-write backups to `~/Documents/Performance Percussion/Strike Editor Backups/<timestamp>/`, SHA-256 verified atomic file writes, and `._*` AppleDouble cleanup.
