"""
cli.py - Command Line Interface for TI TIDA-010081 / TIDUET4A Power Supply Calculator
"""

import argparse
import json
import sys
from tida_engine import DesignInputs, calculate_design


def main():
    parser = argparse.ArgumentParser(
        description="TI TIDA-010081 Power Supply Automated Design Calculator (TIDUET4A)"
    )
    # PFC args
    parser.add_argument("--vac-min", type=float, default=0.0, help="Min Operating AC Voltage (Vrms) [default: auto/90]")
    parser.add_argument("--vac-high-min", type=float, default=180.0, help="Min High-Line AC Voltage (Vrms) [default: 180]")
    parser.add_argument("--vac-high-max", type=float, default=265.0, help="Max High-Line AC Voltage (Vrms) [default: 265]")
    parser.add_argument("--vac-low-min", type=float, default=90.0, help="Min Low-Line AC Voltage (Vrms) [default: 90]")
    parser.add_argument("--vblk", type=float, default=390.0, help="PFC Bulk DC Bus Voltage (Vdc) [default: 390]")
    parser.add_argument("--pout", type=float, default=1000.0, help="Total Output Power (W) [default: 1000]")
    parser.add_argument("--pout-low", type=float, default=0.0, help="Low-Line Derated Power (W) [default: 0 (auto)]")
    parser.add_argument("--fsw-pfc", type=float, default=65.0, help="PFC Switching Frequency (kHz) [default: 65]")
    parser.add_argument("--holdup-ms", type=float, default=20.0, help="Holdup Time (ms) [default: 20]")

    # LLC args
    parser.add_argument("--vout", type=float, default=54.0, help="LLC DC Output Voltage (Vdc) [default: 54]")
    parser.add_argument("--f0", type=float, default=100.0, help="LLC Target Resonant Frequency (kHz) [default: 100]")
    parser.add_argument("--ln", type=float, default=9.0, help="LLC Inductance Ratio Ln = Lm/Lr [default: 9.0]")
    parser.add_argument("--qe", type=float, default=0.31, help="LLC Resonant Quality Factor Qe [default: 0.31]")
    parser.add_argument("--n", type=float, default=0.0, help="Transformer Turns Ratio n:1 [default: 0 (auto-calculate)]")

    # Output options
    parser.add_argument("--json", action="store_true", help="Output results in JSON format")
    parser.add_argument("--csv", type=str, default="", help="Path to save Bill of Materials CSV")
    parser.add_argument("--report", type=str, default="", help="Path to save Markdown design report")

    args = parser.parse_args()

    vac_min_val = args.vac_min if args.vac_min > 0 else args.vac_low_min

    inp = DesignInputs(
        vac_min=vac_min_val,
        vac_high_min=args.vac_high_min,
        vac_high_max=args.vac_high_max,
        vac_low_min=args.vac_low_min,
        v_blk_nom=args.vblk,
        p_out=args.pout,
        p_out_high=args.pout,
        p_out_llc=args.pout,
        p_out_low=args.pout_low,
        f_sw_pfc=args.fsw_pfc * 1000.0,
        t_holdup=args.holdup_ms / 1000.0,
        v_out=args.vout,
        f_0_target=args.f0 * 1000.0,
        l_n=args.ln,
        q_e=args.qe,
        n_override=args.n
    )

    results = calculate_design(inp)

    if args.json:
        print(json.dumps(results, indent=2))
        return

    pfc = results["PFC"]
    llc = results["LLC"]
    bom = results["BOM"]

    print("=" * 80)
    print(" TEXAS INSTRUMENTS TIDA-010081 POWER SUPPLY CALCULATOR (TIDUET4A)")
    print(f" Output Target: {inp.v_out:.1f}V DC @ {inp.p_out_llc:.0f}W ({(inp.p_out_llc/inp.v_out):.2f}A)")
    print("=" * 80)

    print("\n[1] PFC STAGE DESIGN (Continuous Conduction Mode Boost PFC)")
    print(f"  • Max Input RMS Current         : {pfc['i_in_rms_max']:.2f} A (at {inp.vac_high_min:.0f} VAC)")
    print(f"  • Max Input Peak Current        : {pfc['i_in_pk_max']:.2f} A")
    print(f"  • Maximum Duty Cycle Dmax       : {pfc['d_max']:.3f}")
    print(f"  • Boost Inductance Lbst         : Min {pfc['l_bst_min_uH']:.1f} uH -> Recommended {pfc['l_bst_recommended_uH']:.0f} uH")
    print(f"  • Peak Inductor Current         : {pfc['i_l_pk_max']:.2f} A (Core saturation threshold)")
    print(f"  • Switch Conduction Irms        : {pfc['i_ds_rms']:.2f} A (Rating >= 600V)")
    print(f"  • Bulk Output Cap Cout          : Min {pfc['c_out_pfc_min_uF']:.1f} uF -> Recommended {pfc['c_out_pfc_recommended_uF']:.0f} uF / 450V")
    print(f"  • Current Sense Rsense          : Max {pfc['r_sense_max_mohm']:.1f} mOhm -> Selected {pfc['r_sense_recommended_mohm']:.0f} mOhm")

    print("\n[2] LLC RESONANT STAGE DESIGN (Isolated Half-Bridge LLC)")
    print(f"  • Transformer Turns Ratio n     : {llc['n']:.2f} : 1")
    print(f"  • Gain Envelope (Mg_min, Mg_max): {llc['mg_min']:.3f} to {llc['mg_max']:.3f}")
    print(f"  • Equivalent AC Load Re         : {llc['r_e']:.2f} Ohm")
    print(f"  • Resonant Inductor Lr          : {llc['l_r_selected_uH']:.1f} uH (Calculated: {llc['l_r_calc_uH']:.1f} uH)")
    print(f"  • Resonant Capacitor Cr         : {llc['c_r_selected_uF']:.3f} uF (Calculated: {llc['c_r_calc_uF']:.3f} uF)")
    print(f"  • Magnetizing Inductance Lm     : {llc['l_m_selected_uH']:.0f} uH (Ln = {llc['l_n_actual']:.1f})")
    print(f"  • Actual Resonant Freq F0       : {llc['f_0_actual_kHz']:.1f} kHz")
    print(f"  • Primary Resonant Current Ir   : {llc['i_r_rms']:.2f} A RMS")
    print(f"  • Resonant Cap Peak Voltage     : {llc['v_cr_pk']:.1f} V (Use >= 630V film capacitor)")
    print(f"  • Primary Switch Stress         : Vds >= {llc['v_ds_pri_min']:.0f} V, Id >= {llc['i_d_pri_min']:.2f} A")
    print(f"  • Secondary SR Switch Stress    : Vds >= {llc['v_ds_sec_min']:.1f} V, Id >= {llc['i_d_sec_min']:.2f} A")
    print(f"  • Output Capacitor Ripple Irms  : {llc['i_cout_rms']:.2f} A RMS, Max ESR <= {llc['esr_max_mohm']:.2f} mOhm")
    print(f"  • BLK Pin Resistor Divider      : Upper = {llc['r_blk_upper_Mohm']:.2f} MOhm, Lower = {llc['r_blk_lower_kohm']:.1f} kOhm")
    print(f"  • ISNS Current Sense Resistor   : {llc['r_isns']:.1f} Ohm with Cisns = 330 pF")

    print("\n[3] BILL OF MATERIALS & RECOMMENDED PARTS")
    print("-" * 80)
    print(f"{'Component':<28} | {'Calculated Stress':<26} | {'Recommended Part':<20}")
    print("-" * 80)
    for b in bom:
        print(f"{b['component']:<28} | {b['calculated_stress']:<26} | {b['recommended_part']:<20}")
    print("=" * 80)

    if args.csv:
        with open(args.csv, "w", encoding="utf-8") as f:
            f.write("Stage,Component,Calculated Stress,Recommended Part,Notes\n")
            for b in bom:
                f.write(f'"{b["stage"]}","{b["component"]}","{b["calculated_stress"]}","{b["recommended_part"]}","{b["notes"]}"\n')
        print(f"\n[+] Saved BOM to: {args.csv}")

    if args.report:
        with open(args.report, "w", encoding="utf-8") as f:
            f.write(f"# Power Supply Design Report: TI TIDA-010081 / TIDUET4A\n\n")
            f.write(f"**Output**: {inp.v_out}V DC @ {inp.p_out_llc}W ({(inp.p_out_llc/inp.v_out):.2f}A)\n\n")
            f.write(f"## 1. PFC Stage\n")
            f.write(f"- Boost Inductor Lbst: {pfc['l_bst_recommended_uH']:.0f} uH (Min: {pfc['l_bst_min_uH']:.1f} uH)\n")
            f.write(f"- Bulk Capacitor Cout: {pfc['c_out_pfc_recommended_uF']:.0f} uF (Min: {pfc['c_out_pfc_min_uF']:.1f} uF)\n")
            f.write(f"- Current Sense Resistor: {pfc['r_sense_recommended_mohm']:.0f} mΩ\n\n")
            f.write(f"## 2. LLC Resonant Stage\n")
            f.write(f"- Turns Ratio n: {llc['n']}:1\n")
            f.write(f"- Resonant Tank: Lr = {llc['l_r_selected_uH']:.1f} uH, Cr = {llc['c_r_selected_uF']:.3f} uF, Lm = {llc['l_m_selected_uH']:.0f} uH\n")
            f.write(f"- Resonant Freq F0: {llc['f_0_actual_kHz']:.1f} kHz\n")
            f.write(f"- Resonant Cap Voltage: Vpk = {llc['v_cr_pk']:.1f} V, Irms = {llc['i_r_rms']:.2f} A\n\n")
            f.write(f"## 3. Bill of Materials\n\n")
            f.write(f"| Component | Calculated Stress | Recommended Part | Notes |\n")
            f.write(f"| :--- | :--- | :--- | :--- |\n")
            for b in bom:
                f.write(f"| {b['component']} | {b['calculated_stress']} | {b['recommended_part']} | {b['notes']} |\n")
        print(f"\n[+] Saved Design Report to: {args.report}")


if __name__ == "__main__":
    main()
