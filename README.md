# Initial WCS Automation

**3D Industrial PLC & Conveyor Station Simulator** — powered by **Rust WebAssembly**, **React 19 + Three.js**, **Firebase Auth/Admin Console**, and **Initial Gateways** (Native Windows Multi-PLC Ethernet Runtime).

Designed around the **Festo MPS Conveyor & Stacking Magazine Station (WorldSkills 2027)** with exact CAD geometry (`Conveyor_Station.STEP`), real-time `SOEG-RTD-Q20` (`0–10V`) height sensing, live **Mitsubishi FX5U SLMP 3E Binary** I/O exchange, and multi-vendor PLC support (**Mitsubishi FX5U · Siemens S7 · Allen-Bradley L1 & Micro800 · OMRON · CODESYS**).

---

## Project Structure

```text
Initial_WCS_Automation/
├── web/                        # React 19 + Vite + Three.js 3D Simulator Web App
│   ├── public/
│   │   ├── downloads/          # Portable Initial_Gateways.exe for web download
│   │   ├── models/             # Optimized 3D CAD GLB models
│   │   ├── previews/           # Station preview thumbnails
│   │   └── logo.png            # Brand logo
│   ├── server/
│   │   └── slmpBridge.mjs      # Local Vite dev SLMP 3E Binary bridge
│   └── src/                    # Components, Firebase Auth/Admin, WASM hooks & styles
├── sim-engine/                 # Rust WebAssembly physics & PLC logic engine
├── initial-gateways/           # Rust Native Windows Desktop PLC Gateway (.exe)
│   ├── assets/                 # Multi-size Windows app icon (16/32/48/256px)
│   ├── src/                    # Native Win32/WebView2 GUI + SLMP Ethernet engine
│   └── vendor/                 # Self-contained WebView2Loader embedding
├── release/                    # Ready-to-run portable Initial_Gateways.exe
├── cad/                        # Original 3D CAD STEP assembly (Conveyor_Station.STEP)
├── docs/                       # Reference engineering manuals & Festo MPS documentation
│   └── festo-mps-conveyor/
├── assets/                     # Brand assets (logo.png)
├── tools/                      # STEP-to-GLB conversion scripts
├── vercel.json                 # Vercel deployment configuration
└── .gitignore
```

---

## Quick Start

### 1. Run Web Simulator (Local Development)
```bash
cd web
npm install
npm run dev
```
Open `http://127.0.0.1:5173/`.

### 2. Connect to Real Hardware PLC (Mitsubishi FX5U)
- Run **`release/Initial_Gateways.exe`** (Portable Windows Native App — auto-elevates Administrator, listens on `127.0.0.1:18800`, connects to PLC over Ethernet e.g. `192.168.3.10:5010`).
- In the web simulator, open **Initial Gateways** to configure I/O mapping or switch to **PROGRAMMER** mode to drive the 3D station directly from your PLC ladder logic.

### 3. Build Rust WebAssembly Engine (`sim-engine/`)
```bash
cd sim-engine
wasm-pack build --target web --out-dir ../web/src/wasm
```

### 4. Build Native Desktop Gateway (`initial-gateways/`)
```bash
cd initial-gateways
cargo build --release
```

---

## Deployment (Vercel)
Push this repository to GitHub and import directly into **Vercel** — the root `vercel.json` automatically builds `web/` and deploys `web/dist` along with `public/downloads/Initial_Gateways.exe`.

---

**พัฒนาโดย ธนภูมิ แดงประดับ** — [keexlab-th.github.io](https://keexlab-th.github.io/)
