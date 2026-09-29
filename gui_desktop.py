"""
gui_desktop.py - Light Theme Native Desktop GUI for TI TIDA-010081 / TIDUET4A Calculator
Zero external dependencies (uses standard library tkinter / ttk).
"""

import tkinter as tk
from tkinter import ttk, messagebox, filedialog
import os
import sys

from tida_engine import DesignInputs, calculate_design


class PowerCalculatorApp:
    def __init__(self, root):
        self.root = root
        self.root.title("TI TIDA-010081 Power Supply Calculator (TIDUET4A)")
        self.root.geometry("1120x800")
        self.root.minsize(920, 680)

        # Light theme styling
        self.style = ttk.Style()
        try:
            self.style.theme_use("clam")
        except Exception:
            pass

        # Configure clean light theme colors
        self.style.configure(".", background="#f8fafc", foreground="#0f172a", font=("Helvetica", 10))
        self.style.configure("TFrame", background="#f8fafc")
        self.style.configure("TLabelframe", background="#ffffff", relief="solid", borderwidth=1)
        self.style.configure("TLabelframe.Label", background="#ffffff", foreground="#0f172a", font=("Helvetica", 10, "bold"))
        self.style.configure("TNotebook", background="#f8fafc", borderwidth=0)
        self.style.configure("TNotebook.Tab", background="#e2e8f0", foreground="#475569", padding=(12, 6), font=("Helvetica", 10, "bold"))
        self.style.map("TNotebook.Tab", background=[("selected", "#ffffff")], foreground=[("selected", "#cc0000")])
        self.style.configure("Treeview", background="#ffffff", foreground="#0f172a", fieldbackground="#ffffff", rowheight=26, font=("Helvetica", 9))
        self.style.configure("Treeview.Heading", background="#f1f5f9", foreground="#0f172a", font=("Helvetica", 9, "bold"))
        self.style.configure("TButton", font=("Helvetica", 9, "bold"), padding=5)
        self.style.configure("Primary.TButton", background="#cc0000", foreground="#ffffff")

        self.inputs = DesignInputs()
        self.results = None

        self._build_ui()
        self._load_inputs_to_ui(self.inputs)
        self.on_calculate()

    def _build_ui(self):
        # Header
        header = ttk.Frame(self.root, padding=(16, 12, 16, 8))
        header.pack(fill=tk.X)

        top_row = ttk.Frame(header)
        top_row.pack(fill=tk.X)

        title_lbl = ttk.Label(
            top_row,
            text="⚡ TI TIDA-010081 Reference Design Calculator",
            font=("Helvetica", 16, "bold"),
            foreground="#cc0000"
        )
        title_lbl.pack(side=tk.LEFT)

        badge_lbl = ttk.Label(
            top_row,
            text=" TIDUET4A Guide ",
            font=("Helvetica", 8, "bold"),
            background="#fee2e2",
            foreground="#991b1b"
        )
        badge_lbl.pack(side=tk.LEFT, padx=10)

        sub_lbl = ttk.Label(
            header,
            text="Continuous Conduction Mode Boost PFC + Isolated Resonant Half-Bridge LLC + Synchronous Rectification",
            font=("Helvetica", 9),
            foreground="#64748b"
        )
        sub_lbl.pack(anchor=tk.W, pady=(2, 6))

        # Action Bar in Header
        top_btn_frame = ttk.Frame(header)
        top_btn_frame.pack(fill=tk.X, pady=(2, 6))
        ttk.Button(top_btn_frame, text="📋 Fill TIDUET4A Reference Example", command=self.load_example).pack(side=tk.LEFT, padx=3)
        ttk.Button(top_btn_frame, text="✕ Clear All Inputs", command=self.clear_inputs).pack(side=tk.LEFT, padx=3)

        # Main Notebook Tabs
        self.notebook = ttk.Notebook(self.root)
        self.notebook.pack(fill=tk.BOTH, expand=True, padx=16, pady=4)

        self.tab_inputs = ttk.Frame(self.notebook, padding=12)
        self.tab_pfc = ttk.Frame(self.notebook, padding=12)
        self.tab_llc = ttk.Frame(self.notebook, padding=12)
        self.tab_bom = ttk.Frame(self.notebook, padding=12)

        self.notebook.add(self.tab_inputs, text="⚙️ Project Inputs")
        self.notebook.add(self.tab_pfc, text="⚡ PFC Stage")
        self.notebook.add(self.tab_llc, text="🔄 LLC Resonant Stage")
        self.notebook.add(self.tab_bom, text="📋 BOM & Component Stress")

        self._build_inputs_tab()
        self._build_pfc_tab()
        self._build_llc_tab()
        self._build_bom_tab()

        # Bottom Action Bar
        bottom_bar = ttk.Frame(self.root, padding=12)
        bottom_bar.pack(fill=tk.X)

        self.status_var = tk.StringVar(value="Ready.")
        ttk.Label(bottom_bar, textvariable=self.status_var, foreground="#059669", font=("Helvetica", 9, "bold")).pack(side=tk.LEFT)

        ttk.Button(bottom_bar, text="📋 BOM (CSV)", command=self.export_csv).pack(side=tk.RIGHT, padx=4)
        ttk.Button(bottom_bar, text="📊 Full Report (CSV)", command=self.export_full_csv).pack(side=tk.RIGHT, padx=4)
        ttk.Button(bottom_bar, text="📄 Word (.docx)", command=self.export_docx).pack(side=tk.RIGHT, padx=4)
        ttk.Button(bottom_bar, text="📝 Markdown", command=self.export_report).pack(side=tk.RIGHT, padx=4)
        ttk.Button(bottom_bar, text="🚀 Recalculate Now", style="Primary.TButton", command=self.on_calculate).pack(side=tk.RIGHT, padx=4)

    def _build_inputs_tab(self):
        container = ttk.Frame(self.tab_inputs)
        container.pack(fill=tk.BOTH, expand=True)

        self.entries = {}

        # Left Column: System & DC Output
        left_group = ttk.LabelFrame(container, text=" 1. DC Output Target ", padding=14)
        left_group.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(0, 8))

        pfc_fields = [
            ("v_out", "Target Output Voltage Vout (Vdc)", "54.0"),
            ("p_out", "Target Output Power Pout (Watts)", "1000.0"),
            ("p_out_low", "Low-Line (90V AC) Power (Watts)", "500.0"),
            ("overload_margin", "Overload Safety Margin (1.10 = 110%)", "1.10"),
        ]
        for row, (key, label, default) in enumerate(pfc_fields):
            ttk.Label(left_group, text=label).grid(row=row, column=0, sticky=tk.W, pady=8)
            ent = ttk.Entry(left_group, width=14)
            ent.insert(0, default)
            ent.grid(row=row, column=1, sticky=tk.E, pady=8, padx=(8, 0))
            self.entries[key] = ent

        ttk.Label(
            left_group,
            text="* Set low-line power equal to Pout if your universal project does not derate at 90V.",
            font=("Helvetica", 8, "italic"),
            foreground="#64748b"
        ).grid(row=len(pfc_fields), column=0, columnspan=2, sticky=tk.W, pady=(16, 0))

        # Right Column: AC Grid & Frequencies
        right_group = ttk.LabelFrame(container, text=" 2. AC Grid & Operating Frequencies ", padding=14)
        right_group.pack(side=tk.RIGHT, fill=tk.BOTH, expand=True, padx=(8, 0))

        grid_fields = [
            ("vac_min", "Min AC Input Voltage (VAC)", "90.0"),
            ("vac_max", "Max AC Input Voltage (VAC)", "265.0"),
            ("f_line", "AC Grid Line Frequency (Hz)", "50.0"),
            ("f_sw_pfc", "PFC Switching Frequency (Hz)", "65000.0"),
            ("f_0_target", "LLC Resonant Frequency F0 (Hz)", "100000.0"),
        ]
        for row, (key, label, default) in enumerate(grid_fields):
            ttk.Label(right_group, text=label).grid(row=row, column=0, sticky=tk.W, pady=8)
            ent = ttk.Entry(right_group, width=14)
            ent.insert(0, default)
            ent.grid(row=row, column=1, sticky=tk.E, pady=8, padx=(8, 0))
            self.entries[key] = ent

        ttk.Label(
            right_group,
            text="* All component values (turns ratio n, Lr, Cr, Lm, Lbst, Cout) are auto-calculated.",
            font=("Helvetica", 8, "italic"),
            foreground="#64748b"
        ).grid(row=len(grid_fields), column=0, columnspan=2, sticky=tk.W, pady=(16, 0))

    def _build_pfc_tab(self):
        self.pfc_tree = ttk.Treeview(self.tab_pfc, columns=("Param", "Value", "Eq", "Description"), show="headings")
        self.pfc_tree.heading("Param", text="Parameter")
        self.pfc_tree.heading("Value", text="Calculated Value")
        self.pfc_tree.heading("Eq", text="Governing Formula")
        self.pfc_tree.heading("Description", text="Design Guidance & Stress Limit")

        self.pfc_tree.column("Param", width=220)
        self.pfc_tree.column("Value", width=160)
        self.pfc_tree.column("Eq", width=110)
        self.pfc_tree.column("Description", width=420)
        self.pfc_tree.pack(fill=tk.BOTH, expand=True)

    def _build_llc_tab(self):
        self.llc_tree = ttk.Treeview(self.tab_llc, columns=("Param", "Value", "Eq", "Description"), show="headings")
        self.llc_tree.heading("Param", text="Parameter")
        self.llc_tree.heading("Value", text="Calculated Value")
        self.llc_tree.heading("Eq", text="Governing Formula")
        self.llc_tree.heading("Description", text="Design Guidance & Stress Limit")

        self.llc_tree.column("Param", width=220)
        self.llc_tree.column("Value", width=160)
        self.llc_tree.column("Eq", width=110)
        self.llc_tree.column("Description", width=420)
        self.llc_tree.pack(fill=tk.BOTH, expand=True)

    def _build_bom_tab(self):
        self.bom_tree = ttk.Treeview(self.tab_bom, columns=("Stage", "Component", "Stress", "Recommended", "Notes"), show="headings")
        self.bom_tree.heading("Stage", text="Stage")
        self.bom_tree.heading("Component", text="Component")
        self.bom_tree.heading("Stress", text="Calculated Stress")
        self.bom_tree.heading("Recommended", text="Recommended Rating / Part")
        self.bom_tree.heading("Notes", text="Application Notes")

        self.bom_tree.column("Stage", width=80)
        self.bom_tree.column("Component", width=200)
        self.bom_tree.column("Stress", width=240)
        self.bom_tree.column("Recommended", width=240)
        self.bom_tree.column("Notes", width=260)
        self.bom_tree.pack(fill=tk.BOTH, expand=True)

    def _load_inputs_to_ui(self, inp: DesignInputs):
        vals = {
            "v_out": str(inp.v_out),
            "p_out": str(inp.p_out),
            "p_out_low": str(inp.p_out_low),
            "overload_margin": str(inp.overload_margin),
            "vac_min": str(inp.vac_min),
            "vac_max": str(inp.vac_max),
            "f_line": str(inp.f_line),
            "f_sw_pfc": str(inp.f_sw_pfc),
            "f_0_target": str(inp.f_0_target),
        }
        for k, v in vals.items():
            if k in self.entries:
                self.entries[k].delete(0, tk.END)
                self.entries[k].insert(0, v)

    def clear_inputs(self):
        for ent in self.entries.values():
            ent.delete(0, tk.END)
        for item in self.pfc_tree.get_children(): self.pfc_tree.delete(item)
        for item in self.llc_tree.get_children(): self.llc_tree.delete(item)
        for item in self.bom_tree.get_children(): self.bom_tree.delete(item)
        self.status_var.set("Inputs cleared. Enter project specifications and click Recalculate.")

    def load_example(self):
        example_specs = {
            "vac_min": "195.0",
            "vac_max": "265.0",
            "f_line": "50.0",
            "f_sw_pfc": "120000.0",
            "p_out": "1000.0",
            "p_out_low": "650.0",
            "overload_margin": "1.10",
            "v_out": "54.0",
            "f_0_target": "100000.0",
        }
        for k, v in example_specs.items():
            if k in self.entries:
                self.entries[k].delete(0, tk.END)
                self.entries[k].insert(0, v)
        self.on_calculate()

    def on_calculate(self):
        try:
            p_out_txt = self.entries["p_out"].get().strip()
            v_out_txt = self.entries["v_out"].get().strip()
            vac_min_txt = self.entries["vac_min"].get().strip()
            vac_max_txt = self.entries["vac_max"].get().strip()

            if not p_out_txt or not v_out_txt or not vac_min_txt or not vac_max_txt:
                messagebox.showinfo("Enter Specifications", "Please enter at least Output Voltage, Output Power, and AC Voltage range to calculate.")
                return

            p_out = float(p_out_txt)
            v_out = float(v_out_txt)
            vac_min = float(vac_min_txt)
            vac_max = float(vac_max_txt)

            p_low_txt = self.entries["p_out_low"].get().strip() if "p_out_low" in self.entries else ""
            p_low = float(p_low_txt) if p_low_txt else 0.0

            f_line = float(self.entries["f_line"].get().strip() or "50.0")
            f_sw_pfc = float(self.entries["f_sw_pfc"].get().strip() or "120000.0")
            f_0_target = float(self.entries["f_0_target"].get().strip() or "100000.0")
            overload = float(self.entries["overload_margin"].get().strip() or "1.10")

            inp = DesignInputs(
                v_out=v_out,
                p_out=p_out,
                p_out_low=p_low,
                vac_min=vac_min,
                vac_max=vac_max,
                f_line=f_line,
                f_sw_pfc=f_sw_pfc,
                f_0_target=f_0_target,
                overload_margin=overload,
            )
        except ValueError as e:
            messagebox.showerror("Input Error", f"Invalid numeric input: {e}")
            return

        self.inputs = inp
        self.results = calculate_design(inp)
        self._update_views()
        self.status_var.set(f"Calculated: {inp.v_out:.1f}V DC @ {inp.p_out:.0f}W | Boost L={self.results['PFC']['l_bst_recommended_uH']:.0f}uH | Resonant F0={self.results['LLC']['f_0_actual_kHz']:.1f}kHz")

    def _update_views(self):
        pfc = self.results["PFC"]
        llc = self.results["LLC"]
        bom = self.results["BOM"]

        for item in self.pfc_tree.get_children(): self.pfc_tree.delete(item)
        for item in self.llc_tree.get_children(): self.llc_tree.delete(item)
        for item in self.bom_tree.get_children(): self.bom_tree.delete(item)

        # PFC Tab
        pfc_rows = [
            ("Max Average Output Current", f"{pfc['i_out_pfc_max']:.2f} A", "P_pk / V_bus", "At 110% overload power"),
            ("Max Input RMS Current", f"{pfc['i_in_rms_max']:.2f} A", "P_in / (V_in * PF)", f"At min input {self.inputs.vac_high_min:.0f} VAC"),
            ("Max Input Peak Current", f"{pfc['i_in_pk_max']:.2f} A", "√2 * I_in_rms", "Sinusoidal peak AC line current"),
            ("Max Input Average Current", f"{pfc['i_in_avg_max']:.2f} A", "2/π * I_in_pk", "Average rectified current for Bridge sizing"),
            ("Inductor Ripple Current", f"{pfc['delta_i_ripple_max']:.2f} A", "k_rip * I_in_pk", f"{self.inputs.k_ripple_pfc*100:.0f}% of peak AC current"),
            ("Maximum Duty Cycle (Dmax)", f"{pfc['d_max']:.3f}", "(Vo - Vin_pk) / Vo", "Occurs at low-line AC peak"),
            ("Minimum Boost Inductor", f"{pfc['l_bst_min_uH']:.1f} uH", "Vo*0.25 / (fsw*ΔIL)", f"Recommended standard: {pfc['l_bst_recommended_uH']:.0f} uH"),
            ("Peak Inductor Current", f"{pfc['i_l_pk_max']:.2f} A", "I_pk + ΔIL / 2", "Core saturation current limit"),
            ("MOSFET RMS Current", f"{pfc['i_ds_rms']:.2f} A", "CCM Integral", "CCM Boost switch conduction heating"),
            ("Minimum Bulk Capacitor", f"{pfc['c_out_pfc_min_uF']:.1f} uF", "2*P*thold / ΔV²", f"Recommended standard: {pfc['c_out_pfc_recommended_uF']:.0f} uF / 450V"),
            ("Current Sense Resistor", f"{pfc['r_sense_max_mohm']:.1f} mΩ", "Vsoc / (1.1*ILpk)", f"Selected standard: {pfc['r_sense_recommended_mohm']:.0f} mΩ"),
        ]
        for row in pfc_rows:
            self.pfc_tree.insert("", tk.END, values=row)

        # LLC Tab
        llc_rows = [
            ("Transformer Turns Ratio n", f"{llc['n']:.2f} : 1", "(Vin/2) / Vout", "Half-bridge primary to secondary ratio"),
            ("Minimum Gain (Mg_min)", f"{llc['mg_min']:.3f}", "n * (Vo/Vmax_hb)", "At maximum bulk voltage"),
            ("Maximum Gain (Mg_max)", f"{llc['mg_max']:.3f}", "n * (Vo/Vmin_hb)", "At minimum bulk voltage (holdup)"),
            ("Equivalent Load Re", f"{llc['r_e']:.2f} Ω", "8*n²/π² * RL", "First Harmonic AC equivalent resistance"),
            ("Resonant Capacitor Cr", f"{llc['c_r_selected_uF']:.3f} uF", "1/(2π*Qe*f0*Re)", f"Calculated ideal: {llc['c_r_calc_uF']:.3f} uF"),
            ("Resonant Inductor Lr", f"{llc['l_r_selected_uH']:.1f} uH", "1/((2π*f0)²*Cr)", f"Calculated ideal: {llc['l_r_calc_uH']:.1f} uH"),
            ("Magnetizing Inductance Lm", f"{llc['l_m_selected_uH']:.0f} uH", "Ln * Lr", f"Ln = {llc['l_n_actual']:.1f} ratio"),
            ("Actual Resonant Freq F0", f"{llc['f_0_actual_kHz']:.1f} kHz", "1/(2π*√(Lr*Cr))", "Series tank natural resonance"),
            ("Primary Resonant Current", f"{llc['i_r_rms']:.2f} A", "√(Ipri² + Im²)", "Combined load + magnetizing RMS current"),
            ("Secondary Winding Current", f"{llc['i_ws_rms']:.2f} A", "Isec / √2", "Center-tapped per-winding RMS current"),
            ("Resonant Inductor AC Drop", f"{llc['v_lr_ac']:.1f} V", "2π*fmin*Lr*Ir", "AC drop across Lr at min frequency"),
            ("Resonant Capacitor Peak V", f"{llc['v_cr_pk']:.1f} V", "Vin/2 + √2*Vcr_ac", "Peak voltage across Cr (Rating >= 630V)"),
            ("Primary MOSFET Vds Stress", f"≥ {llc['v_ds_pri_min']:.0f} V", "1.5 * Vin_max", "1.5 * Vin_max (Use 650V CoolMOS/GaN)"),
            ("Secondary SR MOSFET Vds Stress", f"≥ {llc['v_ds_sec_min']:.1f} V", "1.2 * 2 * Vout", "1.2 * 2 * Vout (Use 150V MOSFETs)"),
            ("Output Capacitor Ripple RMS", f"{llc['i_cout_rms']:.2f} A", "Iout*√(π²/8 - 1)", "100 kHz rectifier ripple current"),
            ("Output Capacitor Max ESR", f"{llc['esr_max_mohm']:.2f} mΩ", "ΔVout / Irect_pk", f"For <= {self.inputs.delta_vout_pkpk*1000:.0f} mV pk-pk ripple"),
            ("BLK Pin Divider Resistors", f"Up: {llc['r_blk_upper_Mohm']:.2f}MΩ / Low: {llc['r_blk_lower_kohm']:.1f}kΩ", "Vstart / Vth", "Sets brown-in startup"),
            ("ISNS Sense Resistor", f"{llc['r_isns']:.1f} Ω", "k_isns*Cr / Cisns", "With Cisns = 330 pF"),
        ]
        for row in llc_rows:
            self.llc_tree.insert("", tk.END, values=row)

        # BOM Tab
        for item in bom:
            self.bom_tree.insert("", tk.END, values=(
                item["stage"],
                item["component"],
                item["calculated_stress"],
                item["recommended_part"],
                item["notes"]
            ))

    def export_csv(self):
        if not self.results: return
        file_path = filedialog.asksaveasfilename(defaultextension=".csv", filetypes=[("CSV Files", "*.csv")])
        if not file_path: return
        with open(file_path, "w", encoding="utf-8") as f:
            f.write("Stage,Component,Calculated Stress,Recommended Part,Notes\n")
            for b in self.results["BOM"]:
                f.write(f'"{b["stage"]}","{b["component"]}","{b["calculated_stress"]}","{b["recommended_part"]}","{b["notes"]}"\n')
        messagebox.showinfo("Export Successful", f"Saved BOM to:\n{file_path}")

    def export_report(self):
        if not self.results: return
        file_path = filedialog.asksaveasfilename(defaultextension=".md", filetypes=[("Markdown Files", "*.md")])
        if not file_path: return
        d = self.results
        with open(file_path, "w", encoding="utf-8") as f:
            f.write(f"# Power Supply Design Report: {d['inputs']['v_out']}V DC @ {d['inputs']['p_out_llc']}W\n\n")
            f.write(f"## 1. PFC Stage Design\n")
            f.write(f"- Boost Inductor Lbst: {d['PFC']['l_bst_recommended_uH']} uH (Min: {d['PFC']['l_bst_min_uH']:.1f} uH, Ipk: {d['PFC']['i_l_pk_max']:.2f} A)\n")
            f.write(f"- Bulk Capacitor Cout: {d['PFC']['c_out_pfc_recommended_uF']} uF (Min: {d['PFC']['c_out_pfc_min_uF']:.1f} uF)\n")
            f.write(f"- Current Sense Resistor: {d['PFC']['r_sense_recommended_mohm']} mΩ\n\n")
            f.write(f"## 2. LLC Stage Design\n")
            f.write(f"- Turns Ratio n: {d['LLC']['n']}:1\n")
            f.write(f"- Resonant Tank: Lr = {d['LLC']['l_r_selected_uH']} uH, Cr = {d['LLC']['c_r_selected_uF']} uF, Lm = {d['LLC']['l_m_selected_uH']} uH\n")
            f.write(f"- Resonant Freq F0: {d['LLC']['f_0_actual_kHz']:.1f} kHz\n\n")
            f.write(f"## 3. Bill of Materials\n\n")
            f.write(f"| Stage | Component | Calculated Stress | Recommended Part | Notes |\n")
            f.write(f"| :--- | :--- | :--- | :--- | :--- |\n")
            for b in d["BOM"]:
                f.write(f"| {b['stage']} | {b['component']} | {b['calculated_stress']} | {b['recommended_part']} | {b['notes']} |\n")
        messagebox.showinfo("Export Successful", f"Saved Design Report to:\n{file_path}")

    def export_full_csv(self):
        if not self.results: return
        v_out = self.results['inputs']['v_out']
        p_out = self.results['inputs']['p_out_llc']
        file_path = filedialog.asksaveasfilename(
            defaultextension=".csv",
            filetypes=[("CSV Spreadsheet", "*.csv")],
            initialfile=f"Power_Supply_Report_{v_out}V_{p_out}W.csv"
        )
        if not file_path: return
        d = self.results
        inp = d["inputs"]
        pfc = d["PFC"]
        llc = d["LLC"]
        meter = d.get("Meter", {})
        bom = d["BOM"]

        rows = [
            ["Section", "Parameter", "Calculated Value", "Unit", "Engineering Description & Formulas"],
            ["1. System Specs", "Output Voltage (Vout)", str(inp["v_out"]), "VDC", "Nominal regulated DC output"],
            ["1. System Specs", "Full-Load Output Power (Pout)", str(inp["p_out_llc"]), "Watts", "Continuous rated power"],
            ["1. System Specs", "Low-Line Power (Plow)", str(inp.get("p_out_low", inp["p_out_llc"])), "Watts", "Power at minimum AC line"],
            ["1. System Specs", "Minimum AC Line (Vac_min)", str(inp["vac_min"]), "VAC", "Brown-out / minimum line voltage"],
            ["1. System Specs", "Maximum AC Line (Vac_max)", str(inp["vac_max"]), "VAC", "High-line surge / maximum line voltage"],
            ["1. System Specs", "Line Frequency (fLINE)", str(inp["f_line"]), "Hz", "Nominal grid frequency"],
            ["1. System Specs", "PFC DC Bus (Vblk)", str(inp["v_blk_nom"]), "VDC", "Intermediate regulated DC voltage"],
            ["1. System Specs", "Hold-up Time", str(inp["t_holdup"] * 1000), "ms", f"Required holdup time down to {inp['v_blk_min_holdup']}V"],

            ["2. PFC Stage", "Max Output Current (Iout_max)", f"{pfc['i_out_pfc_max']:.2f}", "A", "DC bus output current (P_peak / V_bus)"],
            ["2. PFC Stage", "Max Input RMS Current (Iin_rms)", f"{pfc['i_in_rms_max']:.2f}", "A RMS", "Worst-case AC line current across operating range"],
            ["2. PFC Stage", "Input Peak Current (Iin_pk)", f"{pfc['i_in_pk_max']:.2f}", "A pk", "Peak line current (sqrt(2) * Iin_rms)"],
            ["2. PFC Stage", "Inductor Ripple Current (ΔIL)", f"{pfc['delta_i_ripple_max']:.2f}", "A pk-pk", "High-frequency switching ripple"],
            ["2. PFC Stage", "Maximum Duty Cycle (Dmax)", f"{pfc['d_max']:.3f}", "-", "Boost duty cycle at peak of low AC line"],
            ["2. PFC Stage", "Minimum Boost Inductance (L_bst)", f"{pfc['l_bst_min_uH']:.1f}", "µH", "Minimum inductance for CCM operation"],
            ["2. PFC Stage", "Recommended Boost Inductance", str(pfc['l_bst_recommended_uH']), "µH", "Standard core value with saturation margin"],
            ["2. PFC Stage", "Peak Inductor Current (IL_pk)", f"{pfc['i_l_pk_max']:.2f}", "A pk", "Inductor core saturation sizing threshold"],
            ["2. PFC Stage", "MOSFET RMS Conduction Current", f"{pfc['i_ds_rms']:.2f}", "A RMS", "Boost switch conduction heating stress"],
            ["2. PFC Stage", "Minimum Bulk Capacitance (Cout_min)", f"{pfc['c_out_pfc_min_uF']:.1f}", "µF", f"Sized for {inp['t_holdup']*1000:.0f}ms holdup and 2f ripple"],
            ["2. PFC Stage", "Chosen Bulk Capacitance", str(pfc['c_out_pfc_recommended_uF']), "µF", "Standard electrolytic capacitance"],
            ["2. PFC Stage", "Bulk Capacitor Ripple Current", f"{pfc['i_cbulk_rms']:.2f}", "A RMS", "Capacitor internal ripple heating stress"],
            ["2. PFC Stage", "Current Sense Resistor (Rsense)", str(pfc['r_sense_recommended_mohm']), "mΩ", f"Selected standard (Max limit: {pfc['r_sense_max_mohm']:.1f} mΩ)"],

            ["3. LLC Stage", "Transformer Turns Ratio (n)", f"{llc['n']:.2f}", ": 1", "Half-bridge primary to secondary ratio"],
            ["3. LLC Stage", "Required Minimum Gain (Mg_min)", f"{llc['mg_min']:.3f}", "-", "At high-line input DC voltage"],
            ["3. LLC Stage", "Required Maximum Gain (Mg_max)", f"{llc['mg_max']:.3f}", "-", "At holdup dropout voltage"],
            ["3. LLC Stage", "Attainable Peak Gain", f"{llc['peak_attainable_gain']:.3f}", "-", "Resonant tank peak gain margin"],
            ["3. LLC Stage", "Resonant Inductor (Lr)", f"{llc['l_r_selected_uH']:.1f}", "µH", "Selected series resonant inductor"],
            ["3. LLC Stage", "Resonant Capacitor (Cr)", f"{llc['c_r_selected_uF']:.3f}", "µF", "Selected series film capacitor"],
            ["3. LLC Stage", "Magnetizing Inductance (Lm)", f"{llc['l_m_selected_uH']:.0f}", "µH", f"Transformer primary magnetizing inductance (Ln = {llc['l_n_actual']:.1f})"],
            ["3. LLC Stage", "Actual Natural Resonance (f0)", f"{llc['f_0_actual_kHz']:.1f}", "kHz", "Recalculated natural resonant frequency"],
            ["3. LLC Stage", "Minimum Operating Frequency", f"{llc['f_sw_min_kHz']:.1f}", "kHz", "Switching frequency required to attain Mg_max during holdup"],
            ["3. LLC Stage", "Primary Resonant Current (Ir_rms)", f"{llc['i_r_rms']:.2f}", "A RMS", "Primary total resonant RMS current"],
            ["3. LLC Stage", "Secondary Winding Current", f"{llc['i_ws_rms']:.2f}", "A RMS", "Secondary conduction current"],
            ["3. LLC Stage", "Resonant Cap Peak Voltage (Vcr_pk)", f"{llc['v_cr_pk']:.1f}", "V pk", "Peak voltage stress on Cr (Rating >= 630V)"],
            ["3. LLC Stage", "Primary MOSFET Rating (Vds / Id)", f"Vds >= {llc['v_ds_pri_min']:.0f}V, Id >= {llc['i_d_pri_min']:.2f}A", "-", "Half-bridge switches with margin"],
            ["3. LLC Stage", "Secondary SR MOSFET Rating", f"Vds >= {llc['v_ds_sec_min']:.1f}V, Id >= {llc['i_d_sec_min']:.2f}A", "-", "Synchronous rectifier switches"],
            ["3. LLC Stage", "Output Capacitor Max ESR", f"{llc['esr_max_mohm']:.2f}", "mΩ", f"ESR limit for target {inp['delta_vout_pkpk']*1000:.0f}mV ripple"],
        ]
        if meter and meter.get("enabled"):
            rows.extend([
                ["4. Metering Stage", "Max Measured Current", f"{meter['i_meter_max']:.2f}", "A RMS", "Current measurement limit"],
                ["4. Metering Stage", "Shunt Resistor (R_shunt)", str(meter['r_shunt_recommended_mohm']), "mΩ", "2512 precision low-TCR alloy shunt"],
                ["4. Metering Stage", "Shunt Power Dissipation", f"{meter['p_shunt_W']:.3f}", "W", "Continuous thermal dissipation"],
                ["4. Metering Stage", "ADC Full Scale", f"{meter['v_adc_fs_mV']:.0f}", "mV", f"PGA gain = {meter['pga_gain']}x"]
            ])
        for b in bom:
            rows.append([f"5. BOM - {b['stage']}", b["component"], b["calculated_stress"], b["recommended_part"], b["notes"]])

        import csv
        with open(file_path, "w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f)
            writer.writerows(rows)
        messagebox.showinfo("Export Successful", f"Saved Full Calculation Report to:\n{file_path}")

    def export_docx(self):
        if not self.results: return
        import zipfile
        from xml.sax.saxutils import escape
        from datetime import datetime

        v_out = self.results['inputs']['v_out']
        p_out = self.results['inputs']['p_out_llc']
        file_path = filedialog.asksaveasfilename(
            defaultextension=".docx",
            filetypes=[("Microsoft Word Document", "*.docx")],
            initialfile=f"Power_Supply_Report_{v_out}V_{p_out}W.docx"
        )
        if not file_path: return

        d = self.results
        inp = d["inputs"]
        pfc = d["PFC"]
        llc = d["LLC"]
        meter = d.get("Meter", {})
        bom = d["BOM"]

        def p(text, bold=False, italic=False, size=None, color=None, space_after=None):
            r_pr = ""
            if bold: r_pr += "<w:b/>"
            if italic: r_pr += "<w:i/>"
            if size: r_pr += f'<w:sz w:val="{size}"/>'
            if color: r_pr += f'<w:color w:val="{color}"/>'
            p_pr = ""
            if space_after: p_pr += f'<w:spacing w:after="{space_after}"/>'
            p_pr_xml = f"<w:pPr>{p_pr}</w:pPr>" if p_pr else ""
            r_pr_xml = f"<w:rPr>{r_pr}</w:rPr>" if r_pr else ""
            return f'<w:p>{p_pr_xml}<w:r>{r_pr_xml}<w:t xml:space="preserve">{escape(str(text))}</w:t></w:r></w:p>'

        def tbl(headers, rows):
            t = '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' \
                '<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' \
                '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' \
                '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' \
                '<w:insideV w:val="none"/></w:tblBorders></w:tblPr>'
            t += '<w:tr>'
            for h in headers:
                t += f'<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/></w:tcPr>' \
                     f'<w:p><w:pPr><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="19"/><w:color w:val="0F172A"/></w:rPr>' \
                     f'<w:t>{escape(str(h))}</w:t></w:r></w:p></w:tc>'
            t += '</w:tr>'
            for idx, r in enumerate(rows):
                bg = ' fill="F8FAFC"' if idx % 2 == 1 else ''
                t += '<w:tr>'
                for c_idx, cell in enumerate(r):
                    is_b = (c_idx == 0 or c_idx == 1)
                    b_tag = '<w:b/>' if is_b else ''
                    shd = f'<w:tcPr><w:shd w:val="clear" w:color="auto"{bg}/></w:tcPr>' if bg else ''
                    t += f'<w:tc>{shd}<w:p><w:pPr><w:spacing w:after="60"/></w:pPr><w:r><w:rPr>{b_tag}<w:sz w:val="19"/></w:rPr>' \
                         f'<w:t xml:space="preserve">{escape(str(cell))}</w:t></w:r></w:p></w:tc>'
                t += '</w:tr>'
            t += '</w:tbl>'
            return t

        body = ""
        body += p("Power Supply Design Calculation Report", bold=True, size=36, color="CC0000", space_after=100)
        body += p("Continuous Conduction Mode Boost PFC + Resonant Half-Bridge LLC (TI TIDA-010062 / TIDUET4A Standard)", italic=True, size=20, color="64748B", space_after=200)
        date_str = datetime.now().strftime("%B %d, %Y")
        body += p(f"Generated: {date_str} | Target Output: {inp['v_out']} VDC @ {inp['p_out_llc']} W ({inp['p_out_llc']/inp['v_out']:.2f} A) | Input: {inp['vac_min']}-{inp['vac_max']} VAC ({inp['f_line']} Hz)", size=18, color="334155", space_after=200)

        body += p("1. System Specifications & Targets", bold=True, size=24, color="0F172A", space_after=100)
        body += tbl(["Parameter", "Target Value", "Unit", "Engineering Description"], [
            ["Output Voltage (Vout)", str(inp["v_out"]), "VDC", "Regulated telecom DC bus"],
            ["Rated Output Power (Pout)", str(inp["p_out_llc"]), "Watts", "Continuous full-load power"],
            ["Low-Line Output Power (Plow)", str(inp.get("p_out_low", inp["p_out_llc"])), "Watts", "Power at brownout AC line"],
            ["AC Input Operating Range", f"{inp['vac_min']} - {inp['vac_max']}", "VAC", "Mains input operating window"],
            ["AC Grid Frequency (fLINE)", str(inp["f_line"]), "Hz", "Nominal line frequency"],
            ["PFC Regulated Bus (Vblk)", str(inp["v_blk_nom"]), "VDC", "Intermediate boost bus voltage"],
            ["Hold-up Time Requirement", str(inp["t_holdup"] * 1000), "ms", f"Required holdup time down to {inp['v_blk_min_holdup']}V"]
        ])

        body += p("2. CCM Boost PFC Stage Results", bold=True, size=24, color="0F172A", space_after=100)
        body += tbl(["Parameter", "Calculated Value", "Engineering Description & Sizing Formulas"], [
            ["Max Output Current (Iout_max)", f"{pfc['i_out_pfc_max']:.2f} A", f"Rated peak output current on {inp['v_blk_nom']}V DC bus"],
            ["Max Input RMS Current (Iin_rms)", f"{pfc['i_in_rms_max']:.2f} A", "Worst-case RMS line current evaluated across operating envelope"],
            ["Sinusoidal Peak Current (Iin_pk)", f"{pfc['i_in_pk_max']:.2f} A", "Peak AC line current (sqrt(2) * Iin_rms)"],
            ["Inductor Ripple Current (ΔIL)", f"{pfc['delta_i_ripple_max']:.2f} A", f"High-frequency ripple current ({inp['k_ripple_pfc']*100:.0f}% of peak)"],
            ["Maximum Duty Cycle (Dmax)", f"{pfc['d_max']:.3f}", "Maximum boost duty cycle at peak of low AC line"],
            ["Minimum Boost Inductance (L_bst)", f"{pfc['l_bst_min_uH']:.1f} µH", f"CCM sizing threshold (Selected: {pfc['l_bst_recommended_uH']} µH)"],
            ["Peak Inductor Current (IL_pk)", f"{pfc['i_l_pk_max']:.2f} A", "Core saturation threshold (I_pk + ΔIL / 2)"],
            ["MOSFET Conduction RMS Current", f"{pfc['i_ds_rms']:.2f} A", "Boost switch conduction heating stress across AC cycle"],
            ["Minimum Bulk Capacitance (Cout_min)", f"{pfc['c_out_pfc_min_uF']:.1f} µF", f"Sized for {inp['t_holdup']*1000:.0f}ms holdup (Chosen: {pfc['c_out_pfc_recommended_uF']} µF)"],
            ["Bulk Capacitor Ripple Current", f"{pfc['i_cbulk_rms']:.2f} A RMS", "Capacitor internal ripple heating stress"],
            ["Current Sense Resistor (Rsense)", f"{pfc['r_sense_max_mohm']:.1f} mΩ max", f"Sized for overcurrent limit (Selected: {pfc['r_sense_recommended_mohm']} mΩ)"]
        ])

        body += p("3. Half-Bridge LLC Resonant Stage Results", bold=True, size=24, color="0F172A", space_after=100)
        body += tbl(["Parameter", "Calculated Value", "Engineering Description & Formulas"], [
            ["Transformer Turns Ratio (n)", f"{llc['n']:.2f} : 1", "Half-bridge primary to secondary turns ratio"],
            ["Required Gain Range", f"Mg_min = {llc['mg_min']:.3f}, Mg_max = {llc['mg_max']:.3f}", "Operating gain between high-line input and holdup dropout"],
            ["Attainable Peak Gain", f"{llc['peak_attainable_gain']:.3f}", "Resonant tank peak gain capability"],
            ["Resonant Inductor (Lr)", f"{llc['l_r_selected_uH']:.1f} µH", "Selected series resonant inductor"],
            ["Resonant Capacitor (Cr)", f"{llc['c_r_selected_uF']:.3f} µF", "Selected series film capacitor"],
            ["Magnetizing Inductance (Lm)", f"{llc['l_m_selected_uH']:.0f} µH", f"Transformer primary magnetizing inductance (Ln = {llc['l_n_actual']:.1f})"],
            ["Actual Natural Resonance (f0)", f"{llc['f_0_actual_kHz']:.1f} kHz", "Natural series resonant frequency"],
            ["Minimum Switching Frequency", f"{llc['f_sw_min_kHz']:.1f} kHz", "Switching frequency required to attain Mg_max during holdup"],
            ["Primary Resonant Current (Ir_rms)", f"{llc['i_r_rms']:.2f} A RMS", "Total primary resonant RMS current"],
            ["Secondary Winding Current", f"{llc['i_ws_rms']:.2f} A RMS", "Secondary winding RMS conduction current"],
            ["Resonant Capacitor Peak Voltage", f"{llc['v_cr_pk']:.1f} V pk", "Peak voltage stress across Cr (Rating >= 630V film)"],
            ["Primary MOSFET Ratings", f"Vds >= {llc['v_ds_pri_min']:.0f} V, Id >= {llc['i_d_pri_min']:.2f} A", "Half-bridge switch ratings with margin"],
            ["Secondary SR MOSFET Ratings", f"Vds >= {llc['v_ds_sec_min']:.1f} V, Id >= {llc['i_d_sec_min']:.2f} A", "Synchronous rectifier switch ratings"],
            ["Output Capacitor Max ESR", f"{llc['esr_max_mohm']:.2f} mΩ", "Maximum ESR to keep ripple within spec"]
        ])

        if meter and meter.get("enabled"):
            body += p("4. AC Power Metering Stage Results", bold=True, size=24, color="0F172A", space_after=100)
            body += tbl(["Parameter", "Calculated Value", "Engineering Description"], [
                ["Max Measured Current", f"{meter['i_meter_max']:.2f} A RMS", "Current measurement limit"],
                ["Shunt Resistor (R_shunt)", f"{meter['r_shunt_recommended_mohm']} mΩ", "2512 precision low-TCR alloy shunt"],
                ["Shunt Power Dissipation", f"{meter['p_shunt_W']:.3f} W", "Continuous thermal dissipation"],
                ["ADC Full Scale", f"{meter['v_adc_fs_mV']:.0f} mV", f"PGA gain = {meter['pga_gain']}x"]
            ])

        body += p("5. Bill of Materials & Component Sizing Summary", bold=True, size=24, color="0F172A", space_after=100)
        bom_rows = [[b["stage"], b["component"], b["calculated_stress"], b["recommended_part"], b["notes"]] for b in bom]
        body += tbl(["Stage", "Component", "Calculated Stress", "Recommended Part", "Application Notes"], bom_rows)

        doc_xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' \
                  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' \
                  f'<w:body>{body}</w:body></w:document>'

        content_types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' \
                        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' \
                        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' \
                        '<Default Extension="xml" ContentType="application/xml"/>' \
                        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' \
                        '</Types>'

        rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' \
               '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' \
               '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' \
               '</Relationships>'

        with zipfile.ZipFile(file_path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
            z.writestr('[Content_Types].xml', content_types)
            z.writestr('_rels/.rels', rels)
            z.writestr('word/document.xml', doc_xml)

        messagebox.showinfo("Export Successful", f"Saved Word Report to:\n{file_path}")


def launch_gui():
    root = tk.Tk()
    app = PowerCalculatorApp(root)
    root.mainloop()


if __name__ == "__main__":
    launch_gui()
