# Texas Instruments TIDA-010081 Automated Design Calculator
### Reference Design Guide: **TIDUET4A**
> **High-Efficiency (>95%), 1-kW Analog Control AC/DC Reference Design for 5G Telecom Rectifiers**

---

## 📌 Overview

This software calculator automates the mathematical sizing, component stress verification, and Bill-of-Materials (BOM) generation for Texas Instruments' **TIDA-010081** reference design (`tiduet4a.pdf`). 

**No hardcoded parameters**: All inputs are fully dynamic. The calculator actively prompts the user for project specifications (e.g. 54V, 48V, 24V, 12V; 200W to 3000W+) and dynamically computes the transformer ratio, resonant tank values, boost inductor, bulk capacitance, and component stress ratings.

### Key Features
1. **Interactive User Prompting**:
   - `python3 calculate.py`: Step-by-step CLI prompt wizard with default fallbacks.
2. **Clean Light Theme**:
   - Modern, professional engineering styling (white/slate background, high-contrast typography, TI Red accents).
3. **Multi-Interface Architecture**:
   - 🌐 **Web Dashboard (Light Theme)**: Live sliders, instant recalculation, and interactive SVG LLC gain curve.
   - 💻 **Desktop Native GUI**: Zero-dependency `tkinter` desktop app in clean light theme.
   - ⌨️ **Terminal Prompt Wizard**: Interactive CLI walkthrough for custom projects.
   - 🐍 **Modular Python API**: Easily import `tida_engine` for custom optimization loops.
4. **100% Exact Equations from TIDUET4A**:
   - Implements Equations (1) through (52) covering CCM Boost PFC, Resonant LLC, Synchronous Rectification, and AC Power Metering.
5. **One-Click Export**:
   - Export BOM to CSV
   - Export Engineering Design Report to Markdown

---

## 🚀 How to Run

### 1. Interactive Step-by-Step Prompting Wizard
To have the calculator prompt you for your project requirements step-by-step:
```bash
python3 calculate.py
```
*(Press `[ENTER]` on any prompt to accept the dynamic engineering recommendation).*

### 2. Light Theme Web Dashboard (Live Sliders & Resonant Gain Curve)
```bash
python3 run.py
```
*Opens in your browser at `http://localhost:8080` with instant live recalculation as you type.*

### 3. Native Desktop GUI (Tkinter Light Theme)
```bash
python3 run.py --gui
```
*Or directly: `python3 gui_desktop.py`*

### 4. Direct CLI Run with Flags
```bash
# Example: Custom 48V / 1200W Telecom project:
python3 cli.py --vout 48 --pout 1200 --csv bom_48v.csv

# Example: 24V / 600W Industrial project:
python3 cli.py --vout 24 --pout 600 --vac-min 90

# Example: Run reference TIDA-010081 benchmark:
python3 cli.py --vout 54 --pout 1000 --pout-low 500 --n 3.6
```

### 5. Automated Verification Test Suite
```bash
python3 test_engine.py
```

---

## 🌐 Free Hosting for Employees

To host this calculator **100% for free** so all employees can access it from their phones or laptops:
- **Netlify Drop (Recommended - 30 seconds)**: Drag & drop [`index.html`](file:///Users/niyu/Downloads/power%20calculator/index.html) into [app.netlify.com/drop](https://app.netlify.com/drop) for an instant permanent HTTPS link with 0 server delay.
- **GitHub Pages**: Upload [`index.html`](file:///Users/niyu/Downloads/power%20calculator/index.html) to a GitHub repo and enable GitHub Pages in Settings.
- **Render.com**: Connect the repository to [render.com](https://render.com) (configured with [`render.yaml`](file:///Users/niyu/Downloads/power%20calculator/render.yaml) & [`Procfile`](file:///Users/niyu/Downloads/power%20calculator/Procfile)).
- **Office Wi-Fi**: Run `python3 run.py` and share your local IP (`http://<your-ip>:8080`).

👉 See the full step-by-step guide in [HOSTING_GUIDE.md](file:///Users/niyu/Downloads/power%20calculator/HOSTING_GUIDE.md).

---

```
ti_power_calculator/
├── calculate.py          # Direct interactive prompt wizard (asks user inputs)
├── interactive_wizard.py # Step-by-step CLI prompter and report exporter
├── run.py                # Master launcher (Web, Wizard, GUI, or CLI)
├── web_app.py            # Light-theme interactive browser dashboard
├── gui_desktop.py        # Light-theme native desktop GUI (Tkinter)
├── cli.py                # Command-line interface with flags
├── tida_engine.py        # Dynamic calculation engine (Eqs 1-52)
├── test_engine.py        # Verification unit test suite
└── README.md             # Documentation
```
