# Power Electronics Design Suite — Engineering & Architecture Design Guide

This document is the canonical engineering blueprint for building, auditing, and extending calculators in the **Power Electronics Design Suite**. Every future calculator (e.g., Totem-Pole PFC, Interleaved Boost PFC, Phase-Shifted Full-Bridge, Flyback, Buck/Boost, DAB) **must** follow these architecture, mathematical accuracy, UI, plotting, export, and security standards.

---

## 1. Architecture & File Layout

Pure **HTML/CSS/JavaScript** modular frontend backed by a **zero-dependency Node.js (22+/26+) + built-in `node:sqlite`** office server (`server.js` + `db/store.js`). No external runtime packages or Python build steps are used.

```text
designcalculator-/
├── index.html             # Master Suite shell (Catalog, Workbench, Modals, Script tags)
├── styles.css             # Shared industrial CAD theme (no gradients/neon/glassmorphism)
├── server.js              # Self-hosted HTTP + Auth/CSRF/Rate-Limit + static no-cache server
├── db/
│   └── store.js           # Built-in node:sqlite store (users, invites, sessions, designs)
├── js/
│   ├── registry.js        # CalculatorSuite registry + E12/cap/resistor tables + shared UI/numOr helpers
│   ├── app.js             # Hub/Catalog, URL routing, dynamic forms, chart lightbox, row details
│   ├── chart.js           # Pure SVG engineering plotters (LLC gain/peak + Boost PFC stress/holdup)
│   ├── storage.js         # Team SQLite REST client (+ localStorage static fallback)
│   └── exporters.js       # Full Word (.docx) engineering report, Full Report CSV, BOM CSV
├── calculators/
│   ├── calculators/boost_pfc.js  # Calculator #01: CCM Boost PFC Converter + AC Input Metering
│   ├── calculators/hb_llc.js     # Calculator #02: Half-Bridge LLC Resonant DC-DC Converter
│   ├── calculators/fly_buck.js          # Calculator #03: Isolated Fly-Buck™ Synchronous Buck Converter
│   ├── calculators/flyback.js           # Calculator #04: Isolated Flyback Converter (CCM & DCM)
│   ├── calculators/two_switch_flyback.js # Calculator #05: Two-Switch Flyback Converter (CCM, DCM & QR)
│   ├── calculators/active_clamp_forward.js # Calculator #06: Active Clamp Forward Converter (SR & Diode)
│   ├── calculators/single_switch_forward.js # Calculator #07: Single-Switch Forward Converter (Diode & SR)
│   ├── calculators/push_pull.js # Calculator #08: Push-Pull Converter (Center-Tap, Full-Bridge & SR)
│   ├── calculators/half_bridge.js # Calculator #09: Half-Bridge Converter (Split C1/C2, CT/FB & SR)
│   ├── calculators/psfb.js      # Calculator #10: Phase-Shifted Full-Bridge (ZVS Shim L_sh, CT/FB, PCMC/VMC)
│   └── calculators/fb_llc.js    # Calculator #11: Full-Bridge LLC Resonant (Bipolar +/-Vin, 0V DC C_r, 4-FET ZVS)
└── tests/
    ├── boost_pfc.test.js  # PFC Eqs. 1-11 & Metering Eq. 52, charts, rules & exporter tests
    ├── hb_llc.test.js     # LLC Eqs. 12-51, FHA/peak gain curves, rules & exporter tests
    ├── fly_buck.test.js   # Fly-Buck turns ratio, stress, waveforms & exporter tests
    ├── flyback.test.js    # CCM/DCM Flyback equations, RCD clamp, loop & exporter tests
    ├── two_switch_flyback.test.js # Two-Switch Flyback CCM/DCM/QR, D<50% guard, charts & exports
    ├── active_clamp_forward.test.js # Active Clamp Forward >50% duty, clamp, ZVS, charts & exports
    ├── single_switch_forward.test.js # Single-Switch Forward Nd reset, 2*Vin stress, 3-level waveforms & exports
    ├── push_pull.test.js  # Push-Pull D<50%, 2*Vin FET stress, 2*fsw output, 50/50 split & exports
    ├── half_bridge.test.js # Half-Bridge D<50%, Vin FET stress, C1/C2 split caps, 2*fsw output & exports
    ├── psfb.test.js       # PSFB D_eff, k_div, dD_loss, ZVS energy, 1:100 CT & exports
    ├── fb_llc.test.js     # Full-Bridge LLC 2x turns ratio, 0V DC C_r, ZPA ridge, 2-leg ZVS & exports
    └── server.test.js     # SQLite store, password policy, CSRF, rate limit, invite & RBAC tests
```

---

## 2. How to Add a New Calculator (`calculators/<id>.js`)

Every calculator is a self-contained UMD-compatible module registering via `window.CalculatorSuite.register(calcDef)` and exporting `module.exports = calcDef` for Node unit testing.

### Required `calcDef` Contract
1. **Identity & Hub Card Metadata**:
   - `id`, `number` (`'01'`, `'02'`, ...), `category`, `reference` *(keep UI labels vendor/standard neutral — e.g. `'Universal AC-DC Topology'`, never cite PDF filenames or `Eq. N` / `Figure N` in visible UI strings)*, `breadcrumb`, `title`, `shortTitle`, `subtitle`, `cardSpecs`.
2. **Input Panels (`inputPanels`)**:
   - Maximum **2 main input panels** (`01 / ...`, `02 / ...`) + **1 collapsible `<details>` block** (`03 / ...`) inside Panel 02 with explicit chevron + `SHOW`/`HIDE` badge so Section 03 is unmistakably clickable and never scrolls inside a box.
   - Support `'pair'`, `'grid'` (`cols: 2 | 3`), `'single'`, `'select'`, and `'checkbox'` field types.
   - Include a live `preview(raw)` strip at the bottom of Panel 01 showing derived load impedance/current before calculation.
3. **Pure Calculation Engine**:
   - `exampleValues`: A **guaranteed-passing** reference preset (0 `danger`/`warning` flags) for the topbar **`Load ... Preset`** button.
   - `buildPayload(raw)`: Validates essential positive inputs, returns `null` until required fields exist, and **never uses `x || default`** on numeric fields that can legally be `0` (always use `numOr(val, fallback)`).
   - `calculate(inp)`:
     - Validates physical bounds (throw descriptive `Error` on `V_out <= 0`, `vac_max < vac_min`, `v_holdup >= v_blk`, etc.).
     - Computes exact theoretical values first, then snaps to nearest real standard values via `CalculatorSuite.standards` (`E12` inductors, standard bulk caps, current-sense resistors, standard voltage ratings) while allowing manual hardware overrides cleanly without silent clamps.
     - Emits structured `validation_flags` (`ok`, `warning`, `danger`) covering **every physical and controller boundary** (boost headroom at both low and high line, peak gain margin, capacitive ZCS boundary, controller `f_sw(min..max)` limits, no-load gain ceiling, `2f` ripple budget, ADC/sensor saturation).
     - Keeps BOM text (`component`, `calculated_stress`, `recommended_part`, `notes`) 100% generic (no proprietary IC part numbers or datasheet figure/equation numbers).
4. **ViewModel & Interactive Row Breakdowns (`formatViewModel(data)`)**:
   - Returns `{ validation_flags, metrics, chart, tabs, bom, report }`.
   - `metrics`: 4 crisp KPI cards at top of results.
   - **Expandable Table Rows**: Every row across parameter tabs **must** attach `.detail = { params: [...], formula, calc }` and render `<tr class="calc-row">` + `<tr class="calc-detail-row">` so engineers can click any row to inspect:
     - **Parameters Considered** (pill tags with exact resolved numeric inputs)
     - **Formula Used** (governing symbolic equation)
     - **Calculated Value** (substituted numeric math + final result)
   - Keep pure 4/5-string arrays in `report.sections` (so CSV & Word exports remain flat strings).

---

## 3. Datasheet Verification Standard (Benchmark Parity Matrix)

All math for Calculators #01 (`boost_pfc.js`) and #02 (`hb_llc.js`) was verified line-by-line against TI reference guide `TIDUET4A` (`tiduet4a (1).pdf`, Pages 1–33, Tables 1–3, Equations 1–52, Figures 2–4):

| Stage | Equations | Reference Input Condition | Verified Model Output vs. Datasheet |
| :--- | :--- | :--- | :--- |
| **PFC** | Eq. (1)–(4) | `1 kW`, `180–265 VAC`, `90–127 VAC` @ `500 W`, `390 V`, `110%` | `I_out(max) = 2.82 A`, `I_in_rms = 6.30 A`, `I_pk = 8.91 A` (8.9), `I_avg = 5.67 A` |
| **PFC** | Eq. (5)–(8) | `K_rip = 0.30`, `f_sw = 65 kHz` | `dI_L = 2.67 A`, `D_max = 0.674`, `L_bst = 561.3 uH` -> `680 uH` E12, `I_L_pk = 10.24 A` |
| **PFC** | Eq. (9)–(11) | `t_hold = 20 ms -> 300 V`, `V_soc = 0.259 V` | `I_ds_rms = 4.08 A`, `C_hold = 644.1 uF` (`680 uF`), `R_sense <= 23.0 mOhm` -> `22 mOhm` |
| **LLC** | Eq. (12)–(16) | `V_blk = 390 V`, `310..410 V`, `300 V` holdup, `54 V`, SR | `n = 3.61 -> 3.6`, `Mg = 0.948..1.296`, `R_E = 30.63 Ohm` |
| **LLC** | Eq. (17)–(26) | `Ln = 9, Qe = 0.31, Cr = 0.164 uF, Lr = 16 uH, Lm = 144 uH` | `Cr_calc = 0.168 uF`, `Lr_calc = 15.45 uH`, `f0 = 98.3 kHz` |
| **LLC** | Eq. (27)–(37) | `f_sw(min) = 44.2 kHz`, center-tapped SR | `I_pri = 6.285 A`, `I_m = 4.376 A`, `I_r = 7.659 A`, `I_sec = 22.63 A`, `I_ws = 16.00 A`, `I_savg = 10.185 A`, `V_Lr = 34.0 V`, `V_Cr_ac = 168.2 V`, `V_Cr_rms = 265.1 V`, `V_Cr_pk = 442.8 V`, `V_Cr_val = -32.8 V` |
| **LLC** | Eq. (38)–(44) | `V_out = 54 V`, `dV_out = 200 mVpp` | `V_ds_pri = 615 V`, `I_d_pri = 8.424 A`, `V_ds_sec = 130 V`, `I_RECT = 20.57 A`, `I_Cout = 8.95 A`, `ESR <= 6.875 mOhm`, `Cap >= 80 V` |
| **LLC** | Eq. (45)–(51) | `V_start = 360 V`, `C_isns = 330 pF`, `V_ocp1 = 0.425 V` | `K_BLK = 118`, `R_tot = 15.21 M`, `R_lo = 129 k`, `R_up = 15.1 M`, `V_fl = 0.3 V`, `K_ISNS = 0.11`, `R_isns = 56.4 Ohm` |
| **Meter** | Eq. (52) & Fig. 4 | `V_FS = 900 mV`, `PGA = 16x`, `I_max = 6.5 A`, `990k / 1.5k` | `V_ADC(rms,max) = 39.77 mVrms`, `R_shunt = 6.12 mOhm` -> `6 mOhm`, `V_ADC_pk = 567.0 mV` |

### Critical Engineering Rules Enforced
1. **No Silent Clamps That Hide Failures**: Never clamp `f_sw(min)` to `35 kHz` before evaluating ZCS (`f_sw(min) < f_peak`) or controller frequency checks, and never clamp `V_blk_min_holdup`.
2. **Both Line-End Headroom Checks**: Verify boost bus `V_blk > sqrt(2) * Vac_max` (high-line uncontrolled diode bypass prevention) as well as low-line `D_max > 0`.
3. **No-Load Frequency Controllability**: Verify `Ln / (Ln + 1) <= Mg_min` and plot the **No-Load Gain Curve ($Q_E = 0$)** alongside the loaded gain curve.
4. **Dual Design Charts Required for LLC**:
   - **Chart 1 (`Mg(fn)`)**: Loaded Gain + No-Load Gain ($Q_E = 0$) + shaded **Capacitive ZCS Zone** ($f_n < f_{\text{peak}}$) + $M_{g,\min}$/$M_{g,\max}$ bounds + $f_{\text{sw(min)}}$/$f_{\text{sw(max)}}$ markers.
   - **Chart 2 (`Mg_peak vs. Qe by Ln`)**: Multi-$L_N$ family (`2..9` + custom active $L_N$) with exact top-axis border interpolation, $M_{g,\max}$ threshold, and active $(Q_E, M_{G(\text{peak})})$ operating marker.

---

## 4. UI, Graphing & Export Rules

1. **Industrial Visual Language**:
   - High-density 2-column workbench (`420px` sidebar + fluid workspace) with sticky workbench action bar (`calc-view`), light neutral slate palette (`#f3f5f8` ground, `#ffffff` panels, `#111827` topbar, `#b91c1c` crimson primary action, monospace tabular numbers).
2. **Adaptive SVG Charts + Zoom Lightbox**:
   - All SVGs scale dynamically in X and Y (`viewBox` updated per call; no hardcoded gain ceilings like `2.4` that clip wide-input designs).
   - White halo stroke (`paint-order: stroke; stroke: #ffffff`) on all data labels so grid lines and adjacent curves never slice through text; auto-flip labels left near the right margin and nudge colliding right-axis thresholds.
   - Clicking either chart opens the `#chartModalOverlay` lightbox (CSS `.modal-card.modal-xl` declared *after* `.modal-card`, sized `min(1400px, 96vw)`) rendering at **`1280 × 580`** with direct chart-type switching and `Escape` close.
3. **Single `Export ▾` Dropdown (No Markdown)**:
   - One dropdown in the results header with:
     - **Word Report (`.docx`)**: Pure client-side OOXML zip generator (`js/exporters.js`) producing a full design report — **Verification Status**, **Key Hardware Sizing Summary**, **System Specs**, **Section 2: Governing Formulas & Step-by-Step Substituted Calculations** (`calculations[]`), **Summary Stress Tables**, **Bill of Materials**, and **Engineering Design Rules & Layout Checkpoints** (`<w:keepNext/>`, `<w:tblHeader/>`, `<w:cantSplit/>`, 0.75 in page margins).
     - **Full Design Report (`.csv`)**: Writes each section's native table headers and exact column values cleanly without concatenating columns.
     - **Bill of Materials (`.csv`)**: 5-column BOM table (`Stage, Component, Calculated Stress, Recommended Part, Notes`).

---

## 5. Team Database, Auth & Server Security Standard

Built for a 7–8 engineer LAN team (`server.js` + `db/store.js`) with zero npm dependencies:
- **SQLite (`node:sqlite` `DatabaseSync`)**: WAL mode, foreign keys ON, atomic transactions (`BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`) on invite acceptance and first-admin setup.
- **Zero Plaintext / Shared Passwords**: Per-user random 16-byte salt + `scrypt` (`N=16384, r=8, p=1`), constant-time `timingSafeEqual`, and timing-equalized unknown-email authentication using `DUMMY_SALT`. Admins **never** see or choose engineer passwords — onboarding and password resets use single-use SHA-256-hashed **Invite / Reset Links**.
- **Password Policy**: 8–128 chars, rejects common passwords, requires >= 3 character classes, paired with a live frontend strength meter.
- **Session & HTTP Hardening**: `HttpOnly; SameSite=Strict` session cookies, per-device session tracking (`user_agent`, `ip_addr`) with self-service session revocation (`Account Settings -> Active Sessions`), same-origin CSRF guard (`403`), per-IP + email sliding-window brute-force rate limiter (`5` failures / `15 min` -> `429`), `SECURITY_HEADERS`, and `Cache-Control: no-cache` on static files.

---

## 6. Verification Checklist Before Finishing Any Change

Always verify all checks together before reporting completion:
1. Run `node --test tests/*.test.js` — all math, rule flags, extreme chart scaling, expandable row DOM strings, `.docx` XML validity, CSV structure, SQLite store, and HTTP server security tests must pass (`0` failures).
2. Run `node --check` across `server.js`, `db/*.js`, `js/*.js`, `calculators/*.js`, and `tests/*.js`.
3. Validate generated `.docx` with Python `zipfile` + `xml.etree.ElementTree` when modifying `exporters.js`.
4. Verify HTML `id` bindings in `js/app.js` match `index.html` cleanly with zero undefined element lookups.

