#!/usr/bin/env python3
"""
ti_power_calculator.py - Standard Company Power Supply Design Calculator
High-Efficiency (>95%) Analog Control AC/DC Converter based on Texas Instruments TIDA-010081 / TIDUET4A.

Architecture (4 Calculation Blocks):
  1. System Specs (Shared): AC grid bounds, DC output, high-line/low-line power, overload, holdup time.
  2. CCM Boost PFC Stage: Core parameters + advanced inductor ripple, ISENSE, and 3-criteria Cout check.
  3. Resonant Half-Bridge LLC Stage: Core parameters with topology selection (Center-Tap vs
     Full-Bridge, Diode vs Synchronous Rectifier), source mismatch resolution, and BLK/ISNS pin sizing.
  4. AC Power Metering Stage: Current shunt sizing and resistor divider attenuation.

Zero external dependencies - runs out of the box with standard Python 3.7+.

Usage:
  python3 ti_power_calculator.py                    # Launches interactive 4-block wizard
  python3 ti_power_calculator.py --vout 48 --pout 800  # Quick calculation
  python3 ti_power_calculator.py --json             # Dumps full calculated design as JSON
"""

import sys
import os
import math
import json
import argparse
from typing import Dict, Any, List, Optional

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from tida_engine import (
    DesignInputs,
    calculate_design,
    generate_llc_gain_curve,
    find_standard_cap_uF,
    find_standard_inductor_uH,
    find_standard_resistor_mohm,
    find_standard_voltage_rating
)
from interactive_wizard import run_interactive_wizard


def main():
    if len(sys.argv) > 1 and sys.argv[1] not in ["--wizard", "-w"]:
        parser = argparse.ArgumentParser(description="Standard Company Power Supply Design Calculator")
        parser.add_argument("--vout", type=float, default=54.0, help="Output Voltage in Vdc")
        parser.add_argument("--pout", type=float, default=1000.0, help="Output Power in W")
        parser.add_argument("--vin-min", type=float, default=85.0, help="Min AC input voltage in VAC")
        parser.add_argument("--vin-max", type=float, default=265.0, help="Max AC input voltage in VAC")
        parser.add_argument("--f0", type=float, default=100.0, help="LLC resonant frequency in kHz")
        parser.add_argument("--json", action="store_true", help="Output full design dictionary as JSON")
        args = parser.parse_args()

        inp = DesignInputs(
            v_out=args.vout,
            p_out=args.pout,
            vac_min=args.vin_min,
            vac_max=args.vin_max,
            f_0_target=args.f0 * 1000.0
        )
        res = calculate_design(inp)
        if args.json:
            print(json.dumps(res, indent=2))
        else:
            pfc = res["PFC"]
            llc = res["LLC"]
            print(f"Power Supply Design for {args.vout}V @ {args.pout}W:")
            print(f"  • PFC Boost Inductor : {pfc['l_bst_recommended_uH']:.0f} µH (Min: {pfc['l_bst_min_uH']:.1f} µH, Ipk: {pfc['i_l_pk_max']:.2f}A)")
            print(f"  • Bulk Capacitor     : {pfc['c_out_pfc_recommended_uF']:.0f} µF (Min: {pfc['c_out_pfc_min_uF']:.1f} µF for 20ms holdup)")
            print(f"  • LLC Turns Ratio    : {llc['n']:.1f}:1")
            print(f"  • Resonant Tank      : Lr={llc['l_r_selected_uH']:.1f} µH, Cr={llc['c_r_selected_uF']:.3f} µF, Lm={llc['l_m_selected_uH']:.0f} µH")
            print(f"  • Recalculated f0    : {llc['f_0_actual_kHz']:.1f} kHz")
            print(f"  • Primary Switches   : Vds >= {llc['v_ds_pri_min']:.0f}V, Id >= {llc['i_d_pri_min']:.2f}A")
            print(f"  • Secondary Switches : Vds >= {llc['v_ds_sec_min']:.1f}V, Id >= {llc['i_d_sec_min']:.2f}A")
    else:
        run_interactive_wizard()


if __name__ == "__main__":
    main()
