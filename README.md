# Power Electronics Design Suite

A zero-dependency **Master Calculator Suite** for power electronics engineering, built with pure HTML/CSS/JavaScript and a **self-hosted Node.js + SQLite team server** (`node:sqlite`) for sharing saved designs across a 7–8 engineer team on an office LAN.

See [DESIGN_GUIDE.md](DESIGN_GUIDE.md) for the complete architecture, datasheet verification matrix (Equations 1–52), graphing standards, export specification, and security rules.

---

## Project Structure

```text
designcalculator-/
├── index.html                 # Master Suite UI shell (Catalog, Workbench, Modals)
├── styles.css                 # Shared engineering UI stylesheet
├── server.js                  # Self-hosted office server (Auth + CSRF + SQLite + static serving)
├── DESIGN_GUIDE.md            # Persistent architecture & equation verification blueprint
├── HOSTING_GUIDE.md
├── README.md
├── db/
│   └── store.js               # Built-in node:sqlite store (users, invites, sessions, designs)
├── js/
│   ├── registry.js            # CalculatorSuite registry + component lookup tables & UI helpers
│   ├── app.js                 # Catalog, router, dynamic form/results, zoom lightbox, row details
│   ├── chart.js               # Adaptive SVG plotters (PFC stress/holdup + LLC gain/peak curves)
│   ├── storage.js             # Team SQLite API client (with localStorage static fallback)
│   └── exporters.js           # Client-side Full Word (.docx), Report CSV, and BOM CSV exporters
├── calculators/
│   ├── boost_pfc.js           # Calculator #01: CCM Boost PFC Converter + AC Input Metering
│   ├── hb_llc.js              # Calculator #02: Half-Bridge LLC Resonant Converter
│   └── fly_buck.js            # Calculator #03: Isolated Fly-Buck™ Converter
└── tests/
    ├── boost_pfc.test.js      # Boost PFC + Metering equation parity, charts & exporter tests
    ├── hb_llc.test.js         # Half-Bridge LLC FHA/tank equation parity, charts & exporter tests
    ├── fly_buck.test.js       # Isolated Fly-Buck equations, waveforms & exporter tests
    └── server.test.js         # Auth strength, CSRF, rate limit, invite flow & SQLite tests
```

---

## Running the Shared Office Server (7–8 Engineers)

Requires **Node.js 22+** (zero `npm install` needed):

```bash
node server.js
```

* Default URL: `http://localhost:8080` (binds to `0.0.0.0:8080` so teammates on the office LAN can open `http://<office-pc-ip>:8080`).
* SQLite database file is created automatically at `data/power_suite.db`.
* **First-time setup**: Click **Setup Admin** in the top bar to create the Admin account, then open **Account ▾ -> Team & Invites** to generate single-use invite links so each engineer sets their own private password.
* Every saved design is tagged with its author and is immediately visible to all signed-in team members. Only the author or Admin can delete a design.

---

## Running Automated Tests

```bash
node --test tests/*.test.js
```

---

## Adding a New Calculator

1. Read [DESIGN_GUIDE.md](DESIGN_GUIDE.md) to follow all calculation, UI, plotting, export, and testing rules.
2. Create `calculators/<name>.js` calling `window.CalculatorSuite.register({...})` (use [calculators/boost_pfc.js](calculators/boost_pfc.js) or [calculators/hb_llc.js](calculators/hb_llc.js) as the reference module).
3. Add `<script src="calculators/<name>.js"></script>` to [index.html](index.html).
4. Add unit tests in `tests/<name>.test.js`.
