"""
interactive_wizard.py - Standard Company Power Supply Design CLI Calculator
Streamlined for practical engineering project calculation based on TIDA-010081 / TIDUET4A architecture.

Structured into 4 calculation blocks:
  1. System specs (shared)
  2. CCM Boost PFC stage
  3. Resonant Half-Bridge LLC stage
  4. Optional AC Power-metering block

Prompts for primary requirements up front; design choices & controller specifics prefilled with reference defaults.
"""

import sys
import os
from typing import Dict, Any

from tida_engine import DesignInputs, calculate_design


def prompt_float(prompt_text: str, default_val: float, unit: str = "") -> float:
    unit_str = f" {unit}" if unit else ""
    while True:
        try:
            val_str = input(f" {prompt_text} [{default_val}{unit_str}]: ").strip()
            if not val_str:
                return default_val
            val = float(val_str)
            if val <= 0 and "override" not in prompt_text.lower():
                print("  ❌ Value must be greater than zero.")
                continue
            return val
        except ValueError:
            print("  ❌ Invalid number. Please enter a numerical value.")


def prompt_yes_no(prompt_text: str, default_yes: bool = False) -> bool:
    choice = "Y/n" if default_yes else "y/N"
    res = input(f" {prompt_text} ({choice}): ").strip().lower()
    if not res:
        return default_yes
    return res in ["y", "yes"]


def prompt_choice(prompt_text: str, options: list, default_idx: int = 0) -> str:
    print(f" {prompt_text}:")
    for i, (label, val) in enumerate(options, 1):
        def_tag = " (default)" if (i - 1) == default_idx else ""
        print(f"   [{i}] {label}{def_tag}")
    while True:
        choice = input(f" Enter selection [1-{len(options)}] [{default_idx+1}]: ").strip()
        if not choice:
            return options[default_idx][1]
        if choice.isdigit() and 1 <= int(choice) <= len(options):
            return options[int(choice) - 1][1]
        print(f"  ❌ Invalid choice. Please enter a number between 1 and {len(options)}.")


def run_interactive_wizard():
    print("\n" + "=" * 80)
    print(" ⚡ POWER SUPPLY DESIGN CALCULATOR (TIDA-010081 ARCHITECTURE)")
    print("    Continuous Conduction Mode Boost PFC + Resonant Half-Bridge LLC")
    print("    Optional AC Power Metering")
    print("=" * 80)
    print(" Enter your project specifications below. Press [ENTER] to accept reference defaults.\n")

    # =========================================================================
    # 1. SYSTEM SPECS (SHARED)
    # =========================================================================
    print(" ─── 1. SYSTEM SPECS (SHARED) ───")
    v_out = prompt_float("1. Target DC Output Voltage (Vout)", 54.0, "VDC")
    p_out = prompt_float("2. High-Line Rated Output Power (Pout_high)", 1000.0, "W")
    default_p_low = 500.0 if (p_out == 1000.0 and v_out == 54.0) else p_out
    p_out_low = prompt_float(f"3. Low-Line Derated Output Power (Pout_low, enter {p_out:.0f} for no derating)", default_p_low, "W")
    vac_min = prompt_float("4. Minimum AC Input Voltage (Vin_min)", 85.0, "VAC")
    vac_nom = prompt_float("5. Nominal AC Input Voltage (Vin_nom)", 230.0, "VAC")
    vac_max = prompt_float("6. Maximum AC Input Voltage (Vin_max)", 265.0, "VAC")
    f_line = prompt_float("7. AC Grid Line Frequency (f_LINE)", 50.0, "Hz")
    t_holdup_ms = prompt_float("8. Required Hold-up Time (t_holdup)", 20.0, "ms")
    overload_pct = prompt_float("9. Overload Margin (%)", 110.0, "%")
    i_load = p_out / v_out
    print(f"    ↳ Full Load Current: {i_load:.2f} A (Overload Peak: {(i_load * overload_pct / 100.0):.2f} A)")

    # =========================================================================
    # 2. PFC STAGE CORE
    # =========================================================================
    print("\n ─── 2. PFC STAGE ───")
    v_blk = prompt_float("10. Regulated Bulk Bus Voltage (Vbus)", 390.0, "VDC")
    v_holdup_min = prompt_float("11. Minimum Bulk Voltage at End of Hold-up (Vbus_min)", 300.0, "VDC")
    f_sw_pfc_khz = prompt_float("12. PFC Switching Frequency (fSW_PFC)", 65.0, "kHz")
    eff_pfc_pct = prompt_float("13. Target PFC Efficiency (η_PFC)", 98.0, "%")
    pf = prompt_float("14. Target Power Factor (PF)", 0.99, "")

    # =========================================================================
    # 3. LLC STAGE CORE
    # =========================================================================
    print("\n ─── 3. LLC RESONANT STAGE ───")
    f_0_khz = prompt_float("15. Target Tank Resonant Frequency (f0)", 100.0, "kHz")
    v_indc_min = prompt_float("16. LLC Normal Minimum DC Input Voltage", 310.0, "VDC")
    v_indc_max = prompt_float("17. LLC Maximum DC Input Voltage", 410.0, "VDC")

    rectifier_options = [
        ("Center-Tap with Synchronous Rectifiers (Reference Default)", "center_tapped_sr"),
        ("Center-Tap with Schottky Diodes", "center_tapped_diode"),
        ("Full-Bridge with Synchronous Rectifiers", "full_bridge_sr"),
        ("Full-Bridge with Schottky Diodes", "full_bridge_diode")
    ]
    rectifier_type = prompt_choice("18. Secondary Rectifier Topology", rectifier_options, default_idx=0)

    # =========================================================================
    # 4. POWER METERING STAGE (OPTIONAL)
    # =========================================================================
    print("\n ─── 4. POWER METERING BLOCK ───")
    enable_metering = prompt_yes_no("19. Include AC Power Metering Stage?", default_yes=True)

    # =========================================================================
    # ADVANCED DESIGN CHOICES (PREFILLED DEFAULTS)
    # =========================================================================
    print("\n ─── ADVANCED DESIGN CHOICES & CONTROLLER PARAMETERS ───")
    customize_advanced = prompt_yes_no("Customize advanced parameters (ripple, Ln, Qe, Cout, BLK, ISNS)?", default_yes=False)

    k_ripple_pct = 30.0
    v_soc_min = 0.259
    c_out_chosen_uF = 680.0 if (p_out == 1000.0 and v_out == 54.0) else 0.0

    l_n = 9.0
    q_e = 0.31
    n_override = 0.0
    c_r_selected = 0.0
    l_r_selected = 0.0
    l_m_selected = 0.0
    f_sw_min = 44200.0 if (p_out == 1000.0 and v_out == 54.0 and f_0_khz == 100.0) else 0.0
    delta_vout_mv = 200.0 if v_out == 54.0 else round(v_out * 5.0, 1)
    cout_derating_v = 80.0 if v_out == 54.0 else 0.0
    v_blk_start = 360.0 if v_blk == 390.0 else round(v_blk * (360.0 / 390.0), 1)
    v_blk_th = 3.05
    p_blk_sns = 0.010
    v_ocp1 = 0.425
    eff_isns = 0.97
    c_isns_pf = 330.0

    i_meter_max = 6.5 if (p_out == 1000.0 and vac_nom == 230.0) else 0.0
    v_adc_fs_mv = 900.0
    pga_gain = 16.0
    r_div_upper_kohm = 1200.0
    r_div_lower_kohm = 1.0

    if customize_advanced:
        print("\n  [PFC Advanced Tuning]")
        k_ripple_pct = prompt_float("   - PFC Inductor Ripple Ratio (K_ripple)", 30.0, "%")
        v_soc_min = prompt_float("   - Controller ISENSE Soft Overcurrent Threshold (VSOC_min)", 0.259, "V")
        c_out_chosen_uF = prompt_float("   - Chosen Bulk Output Capacitor to Verify", 680.0, "uF")

        print("\n  [LLC Advanced Tuning]")
        l_n = prompt_float("   - Tank Inductance Ratio (Ln = Lm / Lr)", 9.0, "")
        q_e = prompt_float("   - Loaded Quality Factor (Qe)", 0.31, "")
        delta_vout_mv = prompt_float("   - Allowed Output Ripple Allowance (ΔVout)", 200.0, "mV")
        cout_derating_v = prompt_float("   - Output Capacitor Voltage Rating Derating", 80.0, "V")
        f_sw_min = prompt_float("   - Minimum Switching Frequency (fsw_min)", 44200.0, "Hz")

        print("\n  [LLC Protection & Startup Parameters]")
        v_blk_start = prompt_float("   - Bulk Startup Brown-in Voltage (Vblk_start)", 360.0, "V")
        v_blk_th = prompt_float("   - BLK Pin Threshold Voltage (Vblk_th)", 3.05, "V")
        v_ocp1 = prompt_float("   - OCP1/OCP3 Threshold Voltage", 0.425, "V")
        c_isns_pf = prompt_float("   - ISNS Capacitor (C_ISNS)", 330.0, "pF")

        has_overrides = prompt_yes_no("  - Specify explicit hardware component values (turns ratio, Lr, Cr, Lm)?", default_yes=False)
        if has_overrides:
            n_override = prompt_float("     • Transformer turns ratio n:1 (0 for auto)", 0.0, "")
            cr_uf = prompt_float("     • Resonant Capacitor Cr (0 for auto)", 0.0, "uF")
            lr_uh = prompt_float("     • Resonant Inductor Lr (0 for auto)", 0.0, "uH")
            lm_uh = prompt_float("     • Magnetizing Inductance Lm (0 for auto)", 0.0, "uH")
            c_r_selected = cr_uf * 1e-6
            l_r_selected = lr_uh * 1e-6
            l_m_selected = lm_uh * 1e-6

        if enable_metering:
            print("\n  [Power Metering Tuning]")
            i_meter_max = prompt_float("   - Max AC Current to Measure", 6.5, "A")
            v_adc_fs_mv = prompt_float("   - ADC Full-Scale Input Voltage", 900.0, "mV")
            pga_gain = prompt_float("   - PGA Gain", 16.0, "x")
            r_div_upper_kohm = prompt_float("   - Voltage Divider Upper Resistance", 1200.0, "kΩ")
            r_div_lower_kohm = prompt_float("   - Voltage Divider Lower Resistance", 1.0, "kΩ")

    # Construct Inputs
    inputs = DesignInputs(
        v_out=v_out,
        p_out=p_out,
        p_out_low=p_out_low,
        vac_min=vac_min,
        vac_max=vac_max,
        f_line=f_line,
        overload_margin=overload_pct / 100.0,
        t_holdup=t_holdup_ms / 1000.0,
        # PFC
        v_blk_nom=v_blk,
        v_blk_min_holdup=v_holdup_min,
        f_sw_pfc=f_sw_pfc_khz * 1000.0,
        eff_pfc=eff_pfc_pct / 100.0,
        pf=pf,
        k_ripple_pfc=k_ripple_pct / 100.0,
        v_soc_min=v_soc_min,
        c_out_chosen_uF=c_out_chosen_uF,
        # LLC
        v_indc_min=v_indc_min,
        v_indc_nom=v_blk,
        v_indc_max=v_indc_max,
        v_indc_holdup=v_holdup_min,
        v_out_min=v_out * 0.99,
        v_out_max=v_out * 1.01,
        f_0_target=f_0_khz * 1000.0,
        rectifier_type=rectifier_type,
        l_n=l_n,
        q_e=q_e,
        n_override=n_override,
        c_r_selected=c_r_selected,
        l_r_selected=l_r_selected,
        l_m_selected=l_m_selected,
        f_sw_min=f_sw_min,
        delta_vout_pkpk=delta_vout_mv / 1000.0,
        cout_derating_v=cout_derating_v,
        v_blk_start=v_blk_start,
        v_blk_th=v_blk_th,
        p_blk_sns=p_blk_sns,
        v_ocp1=v_ocp1,
        eff_isns=eff_isns,
        c_isns=c_isns_pf * 1e-12,
        # Metering
        enable_metering=enable_metering,
        i_meter_max=i_meter_max,
        v_adc_fs=v_adc_fs_mv / 1000.0,
        pga_gain=pga_gain,
        v_meter_max=vac_max,
        r_div_upper_kohm=r_div_upper_kohm,
        r_div_lower_kohm=r_div_lower_kohm
    )

    print("\n⏳ Calculating complete power supply design parameters...")
    res = calculate_design(inputs)
    flags = res["validation_flags"]
    pfc = res["PFC"]
    llc = res["LLC"]
    meter = res["Meter"]
    bom = res["BOM"]

    # Display Validation Status
    if flags:
        print("\n" + "=" * 80)
        print(" ⚠️  ENGINEERING VALIDATION ALERTS")
        print("=" * 80)
        for flag in flags:
            icon = "❌" if flag.get("type") == "danger" else "⚠️"
            print(f" {icon} [{flag.get('title', 'Alert')}]: {flag.get('message')}")
    else:
        print("\n" + "=" * 80)
        print(" ✅ ENGINEERING VALIDATION: ALL DESIGN CHECKS PASSED")
        print("    • Resonant Peak Gain: Sufficient to achieve Mg_max")
        print("    • Minimum Switching Frequency: >= 35 kHz minimum clamp")
        print("    • Bulk Capacitor: Exceeds Cout(min) hold-up requirement")
        print("=" * 80)

    # Display Results
    print("\n" + "=" * 80)
    print(f" 📊 DESIGN RESULTS: {v_out:.1f}V DC @ {p_out:.0f}W (Full Load: {i_load:.2f}A)")
    print("=" * 80)

    # 1. PFC STAGE
    print("\n[⚡ BLOCK 1: CCM BOOST PFC DESIGN]")
    print(f"  • Max Output Current (Iout_pfc)  : {pfc['i_out_pfc_max']:.2f} A (at {v_blk:.0f}V bus)")
    print(f"  • Input Power (Pin)              : {pfc['p_in_max']:.1f} W (at rated overload)")
    print(f"  • Max Input RMS Current          : {pfc['i_in_rms_max']:.2f} A (High-line) | {pfc['i_in_rms_low']:.2f} A (Low-line {vac_min:.0f}VAC)")
    print(f"  • Max Input Peak Current         : {pfc['i_in_pk_max']:.2f} A")
    print(f"  • Max Rectified Average Current  : {pfc['i_in_avg_max']:.2f} A (Bridge rectifier stress)")
    print(f"  • Inductor Ripple Current (ΔIL)  : {pfc['delta_i_ripple_max']:.2f} A ({k_ripple_pct:.0f}% ripple)")
    print(f"  • Max CCM Duty Cycle (Dmax)      : {pfc['d_max']:.3f}")
    print(f"  • Boost Inductance (L_bst)       : Min {pfc['l_bst_min_uH']:.1f} µH -> RECOMMENDED: {pfc['l_bst_recommended_uH']:.1f} µH")
    print(f"  • Peak Inductor Current (IL_pk)  : {pfc['i_l_pk_max']:.2f} A (Core saturation threshold)")
    print(f"  • MOSFET Conduction RMS Current  : {pfc['i_ds_rms']:.2f} A")
    print(f"  • Output Capacitance Minimums    :")
    print(f"     - Holdup Requirement          : {pfc['c_out_holdup_uF']:.1f} µF (for {t_holdup_ms:.0f} ms down to {v_holdup_min:.0f}V)")
    print(f"     - 2f Line Ripple               : {pfc['c_out_ripple_uF']:.1f} µF (at {f_line:.0f} Hz grid)")
    print(f"     - Dynamic Load                 : {pfc['c_out_dynamic_uF']:.1f} µF")
    print(f"     ↳ Governed Cout(min)          : {pfc['c_out_pfc_min_uF']:.1f} µF")
    print(f"  • Chosen Output Capacitor Check  : {pfc['c_out_pfc_recommended_uF']:.0f} µF provides {pfc['t_holdup_actual_ms']:.1f} ms hold-up (Pass: {pfc['holdup_pass']})")
    print(f"  • Shunt Resistor Rsense          : Max {pfc['r_sense_max_mohm']:.1f} mΩ -> RECOMMENDED: {pfc['r_sense_recommended_mohm']:.1f} mΩ")

    # 2. LLC RESONANT STAGE
    print("\n[🔄 BLOCK 2: LLC RESONANT STAGE]")
    print(f"  • Topology / Rectifier Type      : {llc['rectifier_type'].replace('_', ' ').title()}")
    print(f"  • Transformer Turns Ratio (n)    : {llc['n']:.2f} : 1")
    print(f"  • Required Gain Range (Mg)       : {llc['mg_min']:.3f} (at {v_indc_max:.0f}V) to {llc['mg_max']:.3f} (at {v_holdup_min:.0f}V holdup)")
    print(f"  • FHA Reflected Resistance (Re)  : {llc['r_e']:.2f} Ω")
    print(f"  • Resonant Capacitor (Cr)        : Ideal {llc['c_r_calc_uF']:.4f} µF -> SELECTED: {llc['c_r_selected_uF']:.4f} µF")
    print(f"  • Resonant Inductor (Lr)         : Ideal {llc['l_r_calc_uH']:.1f} µH -> SELECTED: {llc['l_r_selected_uH']:.1f} µH")
    print(f"  • Magnetizing Inductor (Lm)      : Ideal {llc['l_m_calc_uH']:.1f} µH -> SELECTED: {llc['l_m_selected_uH']:.1f} µH (Ln = {llc['l_n_actual']:.1f})")
    print(f"  • Actual Recalculated f0         : {llc['f_0_actual_kHz']:.1f} kHz (Target: {f_0_khz:.1f} kHz)")
    print(f"  • Minimum Switching Freq Check   : {llc['f_sw_min_kHz']:.1f} kHz (Limit >= 35 kHz clamp: {llc['f_sw_min_pass']})")
    print(f"  • Resonant Capacitor Peak Vcr    : {llc['v_cr_pk']:.1f} V pk (Rating >= 630V film)")
    print(f"  • Primary Resonant Current (Ir)  : {llc['i_r_rms']:.2f} A RMS")
    print(f"  • Secondary Winding Current (Iws): {llc['i_ws_rms']:.2f} A RMS (Total Sec RMS: {llc['i_sec_rms']:.2f} A)")
    print(f"  • Primary MOSFET Stress          : Vds >= {llc['v_ds_pri_min']:.0f} V, Id >= {llc['i_d_pri_min']:.2f} A")
    print(f"  • Secondary SR MOSFET Stress     : Vds >= {llc['v_ds_sec_min']:.1f} V, Id >= {llc['i_d_sec_min']:.2f} A")
    print(f"  • Output Capacitor Ripple & ESR  : I_ripple = {llc['i_cout_rms']:.2f} A RMS, ESR <= {llc['esr_max_mohm']:.2f} mOhm")
    print(f"  • BLK Pin Divider Network        : Upper = {llc['r_blk_upper_MOhm']:.2f} MΩ, Lower = {llc['r_blk_lower_kOhm']:.1f} kΩ (Startup = {llc['v_start_actual_V']:.0f}V)")
    print(f"  • ISNS Sense Resistor            : R_isns = {llc['r_isns_ohm']:.1f} Ω (with C_isns = {inputs.c_isns*1e12:.0f} pF)")

    # 3. METERING BLOCK
    if enable_metering:
        print("\n[📏 BLOCK 3: AC POWER METERING]")
        print(f"  • Shunt Resistor (R_shunt)       : Calculated {meter['r_shunt_calc_mohm']:.2f} mΩ -> RECOMMENDED: {meter['r_shunt_recommended_mohm']:.0f} mΩ")
        print(f"  • Shunt Power Dissipation        : {meter['p_shunt_W']:.2f} W (Rated >= 2W-3W non-inductive)")
        print(f"  • Voltage Divider Attenuation    : 1 / {meter['voltage_divider_ratio']:.1f} (Upper = {inputs.r_div_upper_kohm:.0f} kΩ, Lower = {inputs.r_div_lower_kohm:.1f} kΩ)")
        print(f"  • Full-Scale ADC Peak Input      : {meter['v_adc_max_in_mV']:.1f} mV diff (ADC FS: {inputs.v_adc_fs*1000:.0f} mV)")

    # 4. BILL OF MATERIALS (BOM)
    print("\n[📋 BILL OF MATERIALS (BOM) & STRESS RATINGS]")
    print(f"  {'Component':<30} | {'Calculated Stress':<28} | {'Recommended Part':<28}")
    print("  " + "-" * 90)
    for b in bom:
        print(f"  {b['component']:<30} | {b['calculated_stress']:<28} | {b['recommended_part']:<28}")

    print("\n" + "=" * 80)
    print(" 💡 Pro-tip: For interactive SVG gain curves and real-time visual sliders, run:")
    print("    python3 run.py   (or visit http://localhost:8080)")
    print("=" * 80 + "\n")


if __name__ == "__main__":
    run_interactive_wizard()
