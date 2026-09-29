"""
tida_engine.py - Complete Mathematical Engine for TI TIDA-010081 / TIDUET4A Power Supply Calculator
1-kW, >95% Efficiency Analog Control AC/DC Reference Design for 5G Telecom Rectifier
Continuous Conduction Mode Boost PFC + Resonant Half-Bridge LLC + AC Power Metering
"""

import math
from dataclasses import dataclass, asdict
from typing import Dict, Any, List, Optional


def find_standard_cap_uF(val_uF: float) -> float:
    """Finds next standard electrolytic capacitor rating >= required value."""
    standards = [
        10, 22, 33, 47, 68, 100, 120, 150, 180, 220, 270, 330, 390, 470, 560,
        680, 820, 1000, 1200, 1500, 1800, 2200, 2700, 3300, 4700, 6800, 10000
    ]
    for s in standards:
        if s >= val_uF:
            return float(s)
    return round(val_uF * 1.15, 0)


def find_standard_inductor_uH(val_uH: float) -> float:
    """Finds standard E12/E24 rounded inductor value >= required value."""
    e12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82]
    decade = 10 ** math.floor(math.log10(max(1.0, val_uH)))
    unit = val_uH / decade
    for val in e12:
        if val / 10.0 >= unit:
            return round((val / 10.0) * decade, 1)
    return round(val_uH * 1.1, 1)


def find_standard_resistor_mohm(val_mohm: float) -> float:
    """Finds standard sense resistor value <= maximum allowed threshold."""
    std = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 21, 22, 25, 30, 33, 40, 50, 75, 100]
    best = std[0]
    for s in std:
        if s <= val_mohm:
            best = s
        else:
            break
    return float(best)


def find_standard_voltage_rating(val_v: float, margin: float = 1.35) -> float:
    """Finds next standard capacitor/semiconductor voltage rating with engineering margin."""
    standards = [10.0, 16.0, 20.0, 25.0, 35.0, 50.0, 63.0, 80.0, 100.0, 120.0, 150.0, 200.0, 250.0, 400.0, 450.0, 500.0, 600.0, 650.0, 800.0, 1000.0]
    required = val_v * margin
    for s in standards:
        if s >= required:
            return float(s)
    return float(math.ceil(required / 50.0) * 50)


@dataclass
class DesignInputs:
    # -------------------------------------------------------------------------
    # 1. SYSTEM SPECS (SHARED)
    # -------------------------------------------------------------------------
    vac_min: float = 90.0             # VAC, Minimum operating AC input voltage (90V universal, 180V high-line)
    vac_nom: float = 230.0            # VAC, Nominal AC input voltage
    vac_max: float = 265.0            # VAC, Maximum AC input voltage
    f_line_min: float = 47.0          # Hz, Minimum AC line frequency
    f_line: float = 50.0              # Hz, Nominal AC line frequency
    f_line_max: float = 63.0          # Hz, Maximum AC line frequency
    v_out: float = 54.0               # VDC, Nominal Output Voltage
    p_out: float = 0.0                # W, Rated output power (0 = auto 1000W baseline if nothing specified)
    p_out_low: float = 0.0            # W, Low-line derated output power
    overload_margin: float = 1.10     # Overload margin (110% = 1.10)
    t_holdup: float = 0.020           # s, Hold-up time (20 ms)

    # -------------------------------------------------------------------------
    # 2. PFC STAGE
    # -------------------------------------------------------------------------
    # Core
    v_blk_nom: float = 390.0          # VDC, Bulk bus voltage Vbus
    eff_pfc: float = 0.98             # Target PFC efficiency (98%)
    pf: float = 0.99                  # Target power factor (0.99)
    f_sw_pfc: float = 65000.0         # Hz, PFC switching frequency (65 kHz)
    v_blk_min_holdup: float = 300.0   # VDC, Minimum bulk voltage at end of hold-up
    # Design choices / Advanced
    k_ripple_pfc: float = 0.30        # Inductor ripple ratio (30%)
    v_soc_min: float = 0.259          # V, Controller ISENSE soft-overcurrent threshold
    c_out_chosen_uF: float = 0.0      # uF, Chosen output capacitor (0 = auto-select recommended standard)

    # -------------------------------------------------------------------------
    # 3. LLC STAGE
    # -------------------------------------------------------------------------
    # Core
    v_indc_min: float = 0.0           # VDC, LLC input DC range MIN (0 = auto)
    v_indc_nom: float = 0.0           # VDC, LLC input DC range TYP (0 = auto v_blk_nom)
    v_indc_max: float = 0.0           # VDC, LLC input DC range MAX (0 = auto)
    v_indc_holdup: float = 0.0        # VDC, Minimum bulk voltage during holdup for Mg_max (0 = auto)
    v_out_min: float = 0.0            # VDC, Output voltage min (0 = auto)
    v_out_max: float = 0.0            # VDC, Output voltage max (0 = auto)
    f_0_target: float = 100000.0      # Hz, Target resonant frequency f0 (100 kHz)
    rectifier_type: str = "center_tapped_sr" # 'center_tapped_sr', 'center_tapped_diode', 'full_bridge_sr', 'full_bridge_diode'
    # Design choices / Advanced
    l_n: float = 9.0                  # Lm/Lr inductance ratio
    q_e: float = 0.31                 # Loaded quality factor Qe
    eff_llc: float = 0.97             # Target LLC efficiency (97%)
    n_override: float = 0.0           # Rounded turns ratio n (0 = auto)
    c_r_selected: float = 0.0         # F, Selected Cr (0 = auto)
    l_r_selected: float = 0.0         # H, Selected Lr (0 = auto)
    l_m_selected: float = 0.0         # H, Selected Lm (0 = auto)
    f_sw_min: float = 0.0             # Hz, Minimum switching frequency (0 = auto from gain curve)
    margin_v_pri: float = 1.5         # Voltage margin primary MOSFET (1.5x)
    margin_v_sec: float = 1.2         # Voltage margin secondary MOSFET (1.2x)
    margin_i: float = 1.1             # Current margin factor (1.1x)
    delta_vout_pkpk: float = 0.0      # V, Output ripple allowance Vpp (0 = auto)
    cout_derating_v: float = 0.0      # V, Output capacitor voltage derating (0 = auto from Vout)
    # Controller-specific threshold parameters
    v_blk_start: float = 0.0          # V, Bulk startup voltage (0 = auto)
    v_blk_th: float = 3.05            # V, BLK pin threshold
    p_blk_sns: float = 0.010          # W, BLK divider power budget (10 mW)
    v_ocp1: float = 0.425             # V, OCP3 threshold
    ocp_margin: float = 1.10          # OCP percentage of full load
    eff_isns: float = 0.97            # Assumed efficiency for ISNS calculation
    c_isns: float = 330e-12           # F, ISNS capacitor (330 pF)

    # -------------------------------------------------------------------------
    # 4. POWER-METERING BLOCK (OPTIONAL)
    # -------------------------------------------------------------------------
    enable_metering: bool = True      # Toggle
    i_meter_max: float = 0.0          # A, Maximum measured AC current (0 = auto)
    v_adc_fs: float = 0.900           # V, ADC full-scale input (900 mV)
    pga_gain: float = 16.0            # PGA gain (16x)
    v_meter_max: float = 0.0          # VAC, Maximum measured AC voltage (0 = auto)
    dynamic_range: float = 1000.0     # Dynamic range target (1000:1)
    r_div_upper_kohm: float = 1200.0  # kOhm, 4 x 300 kOhm
    r_div_lower_kohm: float = 1.0     # kOhm, Lower divider resistor

    # Compatibility aliases
    v_ac_min: float = 0.0
    v_ac_max: float = 0.0
    vac_high_min: float = 180.0
    vac_high_nom: float = 230.0
    vac_high_max: float = 265.0
    vac_low_min: float = 90.0
    vac_low_nom: float = 115.0
    vac_low_max: float = 127.0
    f_line_nom: float = 50.0
    p_dcbus_min: float = 0.0
    p_dcbus_max: float = 0.0
    p_out_high: float = 0.0
    p_out_llc: float = 0.0
    p_out_max: float = 0.0
    f_swnom: float = 100000.0
    pfc_line_reg_pct: float = 5.0
    pfc_load_reg_pct: float = 5.0
    llc_line_reg_pct: float = 1.0
    llc_load_reg_pct: float = 1.0
    pfc_overload: float = 1.10
    llc_overload: float = 1.10
    f_sw_max: float = 118000.0


def generate_llc_gain_curve(
    l_n: float = 9.0,
    q_e: float = 0.31,
    fn_min: float = 0.3,
    fn_max: float = 2.0,
    steps: int = 150
) -> List[Dict[str, float]]:
    """
    Computes First Harmonic Approximation (FHA) voltage gain Mg(fn) curve for the resonant tank.
    Mg(fn) = 1 / sqrt( (1 + 1/Ln * (1 - 1/fn^2))^2 + (Qe * (fn - 1/fn))^2 )
    """
    curve = []
    step_size = (fn_max - fn_min) / float(steps)
    for i in range(steps + 1):
        fn = fn_min + i * step_size
        if fn <= 0:
            continue
        term1 = 1.0 + (1.0 / l_n) * (1.0 - (1.0 / (fn**2)))
        term2 = q_e * (fn - (1.0 / fn))
        denom_sq = term1**2 + term2**2
        gain = 1.0 / math.sqrt(denom_sq)
        curve.append({
            "fn": round(fn, 3),
            "gain": round(gain, 4)
        })
    return curve


def calculate_design(inp: DesignInputs) -> Dict[str, Any]:
    """
    Executes complete mathematical power supply design covering CCM Boost PFC,
    Half-Bridge LLC Resonant DC/DC, and precision AC Power Metering.
    Dynamically generalized for any power supply project.
    """
    validation_flags = []

    # =========================================================================
    # 1. RESOLVE CORE SPECIFICATIONS
    # =========================================================================
    if inp.p_out > 0:
        p_out_rated = inp.p_out
    elif inp.p_out_llc > 0:
        p_out_rated = inp.p_out_llc
    elif inp.p_out_high > 0:
        p_out_rated = inp.p_out_high
    else:
        p_out_rated = 1000.0
    overload = inp.overload_margin if inp.overload_margin > 0 else inp.pfc_overload
    p_pfc_peak = p_out_rated * overload

    # Normalize AC Voltage bounds
    vac_min = inp.v_ac_min if inp.v_ac_min > 0 else (inp.vac_min if inp.vac_min > 0 else (inp.vac_low_min if inp.vac_low_min > 0 else 85.0))
    vac_max = inp.v_ac_max if inp.v_ac_max > 0 else (inp.vac_max if inp.vac_max > 0 else (inp.vac_high_max if inp.vac_high_max > 0 else 265.0))
    if vac_max <= 150.0:
        vac_high_min = vac_min
    elif vac_min >= 150.0:
        vac_high_min = vac_min
    else:
        vac_high_min = min(vac_max, max(inp.vac_high_min, 180.0) if inp.vac_high_min >= 150.0 else 180.0)

    f_line_val = inp.f_line if inp.f_line > 0 else 50.0
    f_line_min_val = inp.f_line_min if inp.f_line_min > 0 else 47.0

    # Low-line derated power handling:
    # If the user sets p_out_low > 0, use it; otherwise full rated power is delivered across the line.
    if inp.p_out_low > 0:
        p_low = inp.p_out_low
    else:
        p_low = p_out_rated

    p_low_peak = p_low * overload

    # =========================================================================
    # 2. PFC STAGE DESIGN
    # =========================================================================
    # Eq. (1): Maximum average output current
    i_out_pfc_max = p_pfc_peak / inp.v_blk_nom

    # Eq. (2): Maximum input RMS line current (evaluate worst-case across operating envelope)
    i_in_rms_high = p_pfc_peak / (vac_high_min * inp.eff_pfc * inp.pf)
    i_in_rms_low = p_low_peak / (vac_min * inp.eff_pfc * inp.pf)
    i_in_rms_max = max(i_in_rms_high, i_in_rms_low)

    # Eq. (3): Maximum input peak current
    i_in_pk_max = math.sqrt(2.0) * i_in_rms_max

    # Eq. (4): Maximum input average current (rectified sinusoid)
    i_in_avg_max = (2.0 / math.pi) * i_in_pk_max

    # Eq. (5): Inductor ripple current
    delta_i_ripple_max = inp.k_ripple_pfc * i_in_pk_max

    # Eq. (6): Maximum duty cycle (at peak of minimum low-line AC input: sqrt(2) * vac_min)
    v_in_pk_low = math.sqrt(2.0) * vac_min
    d_max = (inp.v_blk_nom - v_in_pk_low) / inp.v_blk_nom

    # Eq. (7): Minimum boost inductor value
    # Over the rectified AC half-cycle, duty cycle D(t) sweeps through 0.5 if d_max >= 0.5.
    # The term D*(1-D) attains its mathematical maximum of 0.25 at D = 0.5.
    d_ripple_factor = 0.25 if d_max >= 0.5 else (d_max * (1.0 - d_max))
    l_bst_min = (inp.v_blk_nom * d_ripple_factor) / (inp.f_sw_pfc * delta_i_ripple_max)
    l_bst_rec = find_standard_inductor_uH(l_bst_min * 1e6)

    # Eq. (8): Peak inductor current
    i_l_pk_max = i_in_pk_max + (delta_i_ripple_max / 2.0)

    # Eq. (9): MOSFET drain-to-source RMS current
    factor_high = max(0.0, 2.0 - (16.0 * math.sqrt(2.0) * vac_high_min) / (3.0 * math.pi * inp.v_blk_nom))
    i_ds_rms_high = (p_pfc_peak / (math.sqrt(2.0) * vac_high_min)) * math.sqrt(factor_high)
    if vac_min < vac_high_min:
        factor_low = max(0.0, 2.0 - (16.0 * math.sqrt(2.0) * vac_min) / (3.0 * math.pi * inp.v_blk_nom))
        i_ds_rms_low = (p_low_peak / (math.sqrt(2.0) * vac_min)) * math.sqrt(factor_low)
        i_ds_rms = max(i_ds_rms_high, i_ds_rms_low)
    else:
        i_ds_rms_low = 0.0
        i_ds_rms = i_ds_rms_high

    # Eq. (10): Bulk output capacitor sizing (3 criteria)
    # 1. Holdup requirement
    v_holdup_min = min(inp.v_blk_min_holdup, inp.v_blk_nom * 0.90)
    c_out_holdup = (2.0 * p_out_rated * inp.t_holdup) / (inp.v_blk_nom**2 - v_holdup_min**2)
    # 2. 2f line-frequency ripple requirement (allowance proportional to 5% line regulation)
    delta_v_2f_pk = inp.v_blk_nom * 0.02  # ~8V for 390V bus
    c_out_ripple = (p_out_rated / inp.v_blk_nom) / (2.0 * math.pi * (2.0 * f_line_val) * delta_v_2f_pk)
    # 3. Dynamic load step requirement (50% load step, 15Hz BW, ~30V allowable excursion)
    c_out_dynamic = (i_out_pfc_max * 0.5) / (2.0 * math.pi * 15.0 * (inp.v_blk_nom * 0.077))

    # Governed minimum bulk capacitor
    c_out_pfc_min = max(c_out_holdup, c_out_ripple, c_out_dynamic)
    c_out_pfc_rec = find_standard_cap_uF(c_out_pfc_min * 1e6)

    # Chosen bulk capacitor evaluation
    chosen_cap_uF = inp.c_out_chosen_uF if inp.c_out_chosen_uF > 0 else c_out_pfc_rec
    t_holdup_actual_s = (chosen_cap_uF * 1e-6 * (inp.v_blk_nom**2 - v_holdup_min**2)) / (2.0 * p_out_rated)
    holdup_pass = chosen_cap_uF >= (c_out_pfc_min * 1e6)

    # Check chosen bulk capacitor only if user explicitly provided a custom value
    if inp.c_out_chosen_uF > 0 and inp.c_out_chosen_uF < (c_out_pfc_min * 1e6):
        validation_flags.append({
            "type": "warning",
            "title": "Bulk Capacitor Under-Sized",
            "message": f"Chosen bulk capacitance ({inp.c_out_chosen_uF:.0f} µF) is less than required minimum ({c_out_pfc_min*1e6:.1f} µF) for {inp.t_holdup*1000:.0f} ms holdup."
        })

    # Twice line frequency output voltage ripple (100Hz / 120Hz nominal, and worst-case at f_line_min)
    v_ripple_2f = p_out_rated / (2.0 * math.pi * (2.0 * f_line_val) * inp.v_blk_nom * (chosen_cap_uF * 1e-6))
    v_ripple_2f_worst = p_out_rated / (2.0 * math.pi * (2.0 * f_line_min_val) * inp.v_blk_nom * (chosen_cap_uF * 1e-6))

    # Regulation thresholds based on line & load regulation
    v_blk_max_reg = inp.v_blk_nom * (1.0 + (inp.pfc_line_reg_pct / 100.0))
    v_blk_min_reg = inp.v_blk_nom * (1.0 - (inp.pfc_line_reg_pct / 100.0))

    # Eq. (11): Current Sense Resistor
    r_sense_max = inp.v_soc_min / (1.10 * i_l_pk_max)
    r_sense_rec = find_standard_resistor_mohm(r_sense_max * 1000.0)

    # Dynamic bridge & diode voltage stress
    v_bridge_min = max(600.0, vac_max * math.sqrt(2.0) * 1.5)
    i_bridge_min = i_in_avg_max
    v_diode_min = inp.v_blk_nom * 1.20
    i_diode_avg_min = i_out_pfc_max
    mosfet_vds_min = max(600.0, inp.v_blk_nom * inp.margin_v_pri)

    # Boost diode RMS current and Bulk Capacitor RMS ripple current
    i_diode_rms_high = i_in_rms_high * math.sqrt(max(0.0, (8.0 * math.sqrt(2.0) * vac_high_min) / (3.0 * math.pi * inp.v_blk_nom)))
    if vac_min < vac_high_min:
        i_diode_rms_low = i_in_rms_low * math.sqrt(max(0.0, (8.0 * math.sqrt(2.0) * vac_min) / (3.0 * math.pi * inp.v_blk_nom)))
        i_diode_rms = max(i_diode_rms_high, i_diode_rms_low)
    else:
        i_diode_rms = i_diode_rms_high
    i_cbulk_rms = math.sqrt(max(0.0, i_diode_rms**2 - i_out_pfc_max**2))

    pfc_results = {
        "p_in_max": p_pfc_peak / inp.eff_pfc,
        "p_pfc_peak": p_pfc_peak,
        "i_out_pfc_max": i_out_pfc_max,
        "i_in_rms_max": i_in_rms_max,
        "i_in_rms_low": i_in_rms_low,
        "i_in_pk_max": i_in_pk_max,
        "i_in_avg_max": i_in_avg_max,
        "delta_i_ripple_max": delta_i_ripple_max,
        "d_max": d_max,
        "l_bst_min_uH": l_bst_min * 1e6,
        "l_bst_recommended_uH": l_bst_rec,
        "i_l_pk_max": i_l_pk_max,
        "i_ds_rms": i_ds_rms,
        "i_ds_rms_high": i_ds_rms_high,
        "i_ds_rms_low": i_ds_rms_low,
        "i_cbulk_rms": i_cbulk_rms,
        "c_out_holdup_uF": c_out_holdup * 1e6,
        "c_out_ripple_uF": c_out_ripple * 1e6,
        "c_out_dynamic_uF": c_out_dynamic * 1e6,
        "c_out_pfc_min_uF": c_out_pfc_min * 1e6,
        "c_out_pfc_recommended_uF": c_out_pfc_rec,
        "c_out_chosen_uF": chosen_cap_uF,
        "t_holdup_actual_ms": t_holdup_actual_s * 1000.0,
        "holdup_pass": holdup_pass,
        "v_ripple_2f_pkpk": v_ripple_2f * 2.0,
        "v_ripple_2f_worst_pkpk": v_ripple_2f_worst * 2.0,
        "v_blk_max_reg": v_blk_max_reg,
        "v_blk_min_reg": v_blk_min_reg,
        "r_sense_max_mohm": r_sense_max * 1000.0,
        "r_sense_recommended_mohm": r_sense_rec,
        "v_bridge_min": v_bridge_min,
        "i_bridge_min": i_bridge_min,
        "v_diode_min": v_diode_min,
        "i_diode_avg_min": i_diode_avg_min,
        "mosfet_vds_min": mosfet_vds_min
    }

    # =========================================================================
    # 3. LLC RESONANT STAGE DESIGN
    # =========================================================================
    # Diode drop term depends on rectifier type
    v_f = 0.5 if "diode" in inp.rectifier_type else 0.0
    v_out_eff = inp.v_out + v_f

    # Eq. (12) & (13): Transformer turns ratio
    n_calc = (inp.v_blk_nom / 2.0) / v_out_eff
    n = inp.n_override if inp.n_override > 0 else round(n_calc, 1)

    # Eq. (14) & (15): LLC Gain Range
    v_indc_nom = inp.v_indc_nom if inp.v_indc_nom > 0 else inp.v_blk_nom
    v_indc_min = inp.v_indc_min if inp.v_indc_min > 0 else (v_indc_nom * (310.0 / 390.0))
    v_indc_max = inp.v_indc_max if inp.v_indc_max > 0 else (v_indc_nom * (410.0 / 390.0))
    v_holdup_dc = inp.v_indc_holdup if inp.v_indc_holdup > 0 else (inp.v_blk_min_holdup if inp.v_blk_min_holdup > 0 else (v_indc_nom * (300.0 / 390.0)))

    v_out_eff_min = (inp.v_out_min if inp.v_out_min > 0 else (inp.v_out * (1.0 - (inp.llc_line_reg_pct / 100.0)))) + v_f
    v_out_eff_max = (inp.v_out_max if inp.v_out_max > 0 else (inp.v_out * (1.0 + (inp.llc_line_reg_pct / 100.0)))) + v_f

    mg_min = n * (v_out_eff_min / (v_indc_max / 2.0)) if inp.v_out_min > 0 else n * (v_out_eff / (v_indc_max / 2.0))
    mg_max = n * (v_out_eff_max / (v_holdup_dc / 2.0)) if inp.v_out_max > 0 else n * (v_out_eff / (v_holdup_dc / 2.0))
    mg_normal_min = n * (v_out_eff / (v_indc_min / 2.0))

    # Eq. (16): Equivalent load resistance Re (First Harmonic Approximation)
    i_out_llc = p_out_rated / inp.v_out
    r_load = inp.v_out / i_out_llc
    r_e = (8.0 * (n**2) / (math.pi**2)) * r_load

    # Eq. (19) - (22): Resonant tank component values
    c_r_calc = 1.0 / (2.0 * math.pi * inp.q_e * inp.f_0_target * r_e)
    c_r = inp.c_r_selected if inp.c_r_selected > 0 else c_r_calc

    l_r_calc = 1.0 / ((2.0 * math.pi * inp.f_0_target)**2 * c_r)
    l_r = inp.l_r_selected if inp.l_r_selected > 0 else l_r_calc

    l_m_calc = inp.l_n * l_r
    l_m = inp.l_m_selected if inp.l_m_selected > 0 else l_m_calc

    # Eq. (26): Actual resonant frequency with selected components
    f_0_actual = 1.0 / (2.0 * math.pi * math.sqrt(l_r * c_r))
    l_n_actual = l_m / l_r
    z_0 = math.sqrt(l_r / c_r)
    q_e_actual = z_0 / r_e

    # Check peak attainable gain against Mg_max
    test_curve = generate_llc_gain_curve(l_n=l_n_actual, q_e=q_e_actual)
    peak_attainable_gain = max(pt["gain"] for pt in test_curve)
    if peak_attainable_gain < (mg_max - 0.01):
        validation_flags.append({
            "type": "danger",
            "title": "Peak Resonant Gain Insufficient",
            "message": f"Attainable peak gain is {peak_attainable_gain:.3f}, which is below required Mg_max ({mg_max:.3f}). The LLC converter cannot maintain output regulation at holdup dropout ({v_holdup_dc:.0f} V). Increase Ln or reduce Qe."
        })

    # Minimum switching frequency determination
    if inp.f_sw_min > 0:
        f_min_calc = inp.f_sw_min
    else:
        # Find peak normalized frequency below resonance on the FHA curve
        sub_res_pts = [pt for pt in test_curve if pt["fn"] < 1.0]
        peak_pt = max(sub_res_pts, key=lambda pt: pt["gain"]) if sub_res_pts else {"fn": 0.45, "gain": 1.3}

        # Solve normalized frequency where gain meets Mg_max on inductive branch (fn >= peak_fn)
        valid_pts = [pt for pt in sub_res_pts if pt["gain"] >= mg_max and pt["fn"] >= peak_pt["fn"]]
        fn_found = max(pt["fn"] for pt in valid_pts) if valid_pts else peak_pt["fn"]
        f_min_calc = max(35000.0, fn_found * f_0_actual)

    if f_min_calc < 35000.0:
        validation_flags.append({
            "type": "warning",
            "title": "fsw(min) Below Minimum Operating Limit",
            "message": f"Operating fsw(min) ({f_min_calc/1000:.1f} kHz) is below the recommended minimum frequency clamp (35 kHz)."
        })

    # Eq. (27): Primary side RMS load current (with overload allowance)
    i_pri_rms = (math.pi / (2.0 * math.sqrt(2.0))) * ((i_out_llc * overload) / n)

    # Eq. (28): RMS Magnetizing current at minimum switching frequency
    i_m_rms = (math.sqrt(2.0) * n * v_out_eff) / (math.pi**2 * f_min_calc * l_m)

    # Eq. (29): Total primary resonant RMS current
    i_r_rms = math.sqrt(i_pri_rms**2 + i_m_rms**2)

    # Eq. (30) - (32): Secondary currents depending on rectifier type
    i_sec_rms = n * i_pri_rms
    if "full_bridge" in inp.rectifier_type:
        i_ws_rms = i_sec_rms
        i_savg = (math.sqrt(2.0) * i_sec_rms) / math.pi
        v_ds_sec_min = inp.margin_v_sec * v_out_eff
    else: # Center-tapped
        i_ws_rms = i_sec_rms / math.sqrt(2.0)
        i_savg = (math.sqrt(2.0) * i_sec_rms) / math.pi
        v_ds_sec_min = inp.margin_v_sec * (2.0 * v_out_eff)

    # Eq. (33): Resonant Inductor AC voltage drop
    v_lr_ac = 2.0 * math.pi * f_min_calc * l_r * i_r_rms

    # Eq. (34) - (37): Resonant capacitor voltage stress
    v_cr_ac = i_r_rms / (2.0 * math.pi * f_min_calc * c_r)
    v_cr_pk = (v_indc_max / 2.0) + math.sqrt(2.0) * v_cr_ac
    v_cr_valley = (v_indc_max / 2.0) - math.sqrt(2.0) * v_cr_ac
    v_cr_rms = math.sqrt((v_indc_max / 2.0)**2 + v_cr_ac**2)

    # Eq. (38) - (39): Primary MOSFET rating
    v_ds_pri_min = max(600.0, inp.margin_v_pri * v_indc_max)
    i_d_pri_min = inp.margin_i * i_r_rms

    # Eq. (40) - (41): Secondary Rectifier / MOSFET rating
    i_d_sec_min = i_savg

    # Eq. (42) - (44): LLC Output Capacitors
    i_rect_pk = (math.pi / 2.0) * i_out_llc
    i_rect_rms = (math.pi / (2.0 * math.sqrt(2.0))) * i_out_llc
    i_cout_rms = math.sqrt(max(0.0, i_rect_rms**2 - i_out_llc**2))
    delta_vout_pkpk = inp.delta_vout_pkpk if inp.delta_vout_pkpk > 0 else round(inp.v_out * 0.005, 3)
    esr_max = delta_vout_pkpk / i_rect_pk

    # Eq. (45) - (48): BLK Pin Resistor Divider (Brown-in / Brown-out)
    v_start_actual = inp.v_blk_start if inp.v_blk_start > 0 else (inp.v_blk_nom * (360.0 / 390.0))
    k_blk = v_start_actual / inp.v_blk_th
    r_blk_total = (inp.v_blk_nom**2) / inp.p_blk_sns
    r_blk_lower = r_blk_total / k_blk
    r_blk_upper = r_blk_total - r_blk_lower

    # Eq. (49) - (51): ISNS Current Sense Circuit
    eff_llc_val = inp.eff_llc if inp.eff_llc > 0 else inp.eff_isns
    v_isns_fl = inp.v_ocp1 / 1.416667
    k_isns = v_isns_fl / (p_out_rated / (eff_llc_val * inp.v_blk_nom))
    r_isns = (k_isns * c_r) / inp.c_isns

    llc_results = {
        "rectifier_type": inp.rectifier_type,
        "n_calc": n_calc,
        "n": n,
        "mg_min": mg_min,
        "mg_normal_min": mg_normal_min,
        "mg_max": mg_max,
        "peak_attainable_gain": peak_attainable_gain,
        "f_sw_min_kHz": f_min_calc / 1000.0,
        "f_sw_min_pass": f_min_calc >= 35000.0,
        "v_out_min_reg": inp.v_out * (1.0 - (inp.llc_line_reg_pct / 100.0)),
        "v_out_max_reg": inp.v_out * (1.0 + (inp.llc_line_reg_pct / 100.0)),
        "i_out_llc": i_out_llc,
        "r_load": r_load,
        "r_e": r_e,
        "c_r_calc_uF": c_r_calc * 1e6,
        "c_r_selected_uF": c_r * 1e6,
        "l_r_calc_uH": l_r_calc * 1e6,
        "l_r_selected_uH": l_r * 1e6,
        "l_m_calc_uH": l_m_calc * 1e6,
        "l_m_selected_uH": l_m * 1e6,
        "f_0_actual_kHz": f_0_actual / 1000.0,
        "q_e_actual": q_e_actual,
        "l_n_actual": l_n_actual,
        "z_0": z_0,
        "i_pri_rms": i_pri_rms,
        "i_m_rms": i_m_rms,
        "i_r_rms": i_r_rms,
        "i_sec_rms": i_sec_rms,
        "i_ws_rms": i_ws_rms,
        "i_savg": i_savg,
        "v_lr_ac": v_lr_ac,
        "v_cr_ac": v_cr_ac,
        "v_cr_pk": v_cr_pk,
        "v_cr_valley": v_cr_valley,
        "v_cr_rms": v_cr_rms,
        "v_ds_pri_min": v_ds_pri_min,
        "i_d_pri_min": i_d_pri_min,
        "v_ds_sec_min": v_ds_sec_min,
        "i_d_sec_min": i_d_sec_min,
        "i_rect_pk": i_rect_pk,
        "i_cout_rms": i_cout_rms,
        "esr_max_mohm": esr_max * 1000.0,
        "cout_derating_v": inp.cout_derating_v if inp.cout_derating_v > 0 else find_standard_voltage_rating(inp.v_out, margin=1.35),
        "c_sec_voltage_rating": inp.cout_derating_v if inp.cout_derating_v > 0 else find_standard_voltage_rating(inp.v_out, margin=1.35),
        "k_blk": k_blk,
        "v_start_actual_V": v_start_actual,
        "r_blk_total_Mohm": r_blk_total / 1e6,
        "r_blk_lower_kohm": r_blk_lower / 1e3,
        "r_blk_upper_Mohm": r_blk_upper / 1e6,
        "r_blk_lower_kOhm": r_blk_lower / 1e3,
        "r_blk_upper_MOhm": r_blk_upper / 1e6,
        "v_isns_fl": v_isns_fl,
        "k_isns": k_isns,
        "r_isns": r_isns,
        "r_isns_ohm": r_isns
    }

    # =========================================================================
    # 4. AC INPUT POWER METERING
    # =========================================================================
    if inp.enable_metering:
        i_meter = inp.i_meter_max if inp.i_meter_max > 0 else max(1.0, round(i_in_rms_max * 1.05, 1))
        v_shunt_pk_max = inp.v_adc_fs / inp.pga_gain
        i_meter_pk = math.sqrt(2.0) * i_meter
        r_shunt = v_shunt_pk_max / i_meter_pk
        r_shunt_rec = find_standard_resistor_mohm(r_shunt * 1000.0)
        p_shunt = (i_meter**2) * (r_shunt_rec / 1000.0)

        # Voltage divider ratio
        r_up = inp.r_div_upper_kohm
        r_low = inp.r_div_lower_kohm
        div_ratio = r_low / (r_up + r_low)
        v_meter_max = inp.v_meter_max if inp.v_meter_max > 0 else vac_max
        v_adc_pk_meas = math.sqrt(2.0) * v_meter_max * div_ratio

        meter_results = {
            "enabled": True,
            "i_meter_max": i_meter,
            "r_shunt_calc_mohm": r_shunt * 1000.0,
            "r_shunt_recommended_mohm": r_shunt_rec,
            "p_shunt_W": p_shunt,
            "v_adc_fs_mV": inp.v_adc_fs * 1000.0,
            "pga_gain": inp.pga_gain,
            "v_adc_pk_meas_mV": v_adc_pk_meas * 1000.0,
            "v_adc_max_in_mV": v_adc_pk_meas * 1000.0,
            "div_ratio": div_ratio,
            "voltage_divider_ratio": (r_up + r_low) / r_low,
            "r_shunt_footprint": "2512 package, low TCR metal alloy"
        }
    else:
        meter_results = {"enabled": False}

    # =========================================================================
    # 5. BILL OF MATERIALS & COMPONENT RECOMMENDATIONS (100% DYNAMIC)
    # =========================================================================
    rec_bridge_v = max(600.0, math.ceil(v_bridge_min / 100.0) * 100)
    rec_bridge_i = math.ceil(i_in_avg_max * 2.0)
    rec_pfc_mos_v = max(600.0, math.ceil(mosfet_vds_min / 50.0) * 50)
    rec_bst_diode_v = math.ceil(v_diode_min / 50.0) * 50
    rec_bst_diode_i = math.ceil(i_out_pfc_max * 2.0)
    rec_cout_v = math.ceil((inp.v_blk_nom * 1.15) / 50.0) * 50
    rec_cr_v = max(600.0, math.ceil((v_cr_pk * 1.3) / 50.0) * 50)
    rec_pri_mos_v = max(600.0, math.ceil(v_ds_pri_min / 50.0) * 50)
    rec_sec_mos_v = find_standard_voltage_rating(v_ds_sec_min, margin=1.15)
    rec_sec_cout_v = inp.cout_derating_v if inp.cout_derating_v > 0 else find_standard_voltage_rating(inp.v_out, margin=1.35)

    bom = [
        {
            "stage": "PFC",
            "component": "Bridge Rectifier (BR1)",
            "calculated_stress": f"V_rrm >= {v_bridge_min:.0f}V, I_avg = {i_in_avg_max:.2f}A",
            "recommended_part": f"Bridge Rectifier (V_rrm >= {rec_bridge_v:.0f}V, I_f >= {rec_bridge_i}A)",
            "notes": "Handles peak inrush and rectified AC line current with safety margin"
        },
        {
            "stage": "PFC",
            "component": "Boost Inductor (L_bst)",
            "calculated_stress": f"L >= {l_bst_min*1e6:.1f} uH, I_pk = {i_l_pk_max:.2f}A",
            "recommended_part": f"Sendust / High-Flux Toroid {l_bst_rec:.0f} uH (Sat >= {math.ceil(i_l_pk_max*1.2)}A)",
            "notes": f"Low core loss at {inp.f_sw_pfc/1000:.0f} kHz CCM with high saturation margin"
        },
        {
            "stage": "PFC",
            "component": "PFC MOSFET (Q_pfc)",
            "calculated_stress": f"V_ds >= {mosfet_vds_min:.0f}V, I_rms = {i_ds_rms:.2f}A",
            "recommended_part": f"Power MOSFET (Vds >= {rec_pfc_mos_v:.0f}V, low Rdson)",
            "notes": "Low Rdson and low Coss for high-efficiency hard-switched boost PFC"
        },
        {
            "stage": "PFC",
            "component": "Boost Diode (D_bst)",
            "calculated_stress": f"V_r >= {v_diode_min:.0f}V, I_avg = {i_out_pfc_max:.2f}A",
            "recommended_part": f"SiC Schottky (V_r >= {rec_bst_diode_v:.0f}V, I_f >= {rec_bst_diode_i}A)",
            "notes": "Zero reverse recovery SiC Schottky eliminates MOSFET turn-on switching losses"
        },
        {
            "stage": "PFC",
            "component": "Bulk Output Capacitor (C_out)",
            "calculated_stress": f"C >= {c_out_pfc_min*1e6:.1f} uF, V_dc >= {rec_cout_v:.0f}V, I_ripple_rms = {i_cbulk_rms:.2f}A",
            "recommended_part": f"{c_out_pfc_rec:.0f} uF / {rec_cout_v:.0f}V Aluminum Electrolytic" + (f" (Chosen: {chosen_cap_uF:.0f} uF)" if inp.c_out_chosen_uF > 0 else ""),
            "notes": f"Sized to maintain {inp.t_holdup*1000:.0f} ms holdup down to {v_holdup_min:.0f} Vdc and absorb 2x line ripple"
        },
        {
            "stage": "PFC",
            "component": "Current Sense Resistor (R_sense)",
            "calculated_stress": f"R <= {r_sense_max*1000:.1f} mOhm, P = {(i_ds_rms**2)*(r_sense_rec/1000):.2f}W",
            "recommended_part": f"{r_sense_rec:.0f} mOhm, 2W-3W non-inductive resistor",
            "notes": "Non-inductive precision shunt sized for controller soft overcurrent threshold"
        },
        {
            "stage": "LLC",
            "component": "Resonant Inductor (L_r)",
            "calculated_stress": f"L_r = {l_r*1e6:.1f} uH, I_rms = {i_r_rms:.2f}A, V_ac = {v_lr_ac:.1f}V",
            "recommended_part": f"{l_r*1e6:.1f} uH ferrite core (Litz wire rated >= {math.ceil(i_r_rms*1.2)}A)",
            "notes": "Low-loss gapped ferrite core with Litz wire for high resonant AC current"
        },
        {
            "stage": "LLC",
            "component": "Resonant Capacitor (C_r)",
            "calculated_stress": f"C_r = {c_r*1e6:.3f} uF, I_rms = {i_r_rms:.2f}A, V_pk = {v_cr_pk:.1f}V (V_ac = {v_cr_ac:.1f}V)",
            "recommended_part": f"{c_r*1e6:.3f} uF / {rec_cr_v:.0f}V Polypropylene (MKP/FKP) low-loss film",
            "notes": "High dv/dt polypropylene film capacitor with ultra-low dissipation factor"
        },
        {
            "stage": "LLC",
            "component": "Transformer (T1)",
            "calculated_stress": f"Turns ratio n = {n:.1f}:1, L_m = {l_m*1e6:.0f} uH, P = {p_out_rated:.0f}W",
            "recommended_part": f"Ferrite Core (e.g. PQ35/35, ETD44, or planar sized for {p_out_rated:.0f}W)",
            "notes": f"Reinforced isolation, secondary configured as {inp.rectifier_type.replace('_', ' ').title()}"
        },
        {
            "stage": "LLC",
            "component": "Primary MOSFETs (Half-Bridge)",
            "calculated_stress": f"V_ds >= {v_ds_pri_min:.0f}V, I_d >= {i_d_pri_min:.2f}A",
            "recommended_part": f"Half-Bridge MOSFETs (Vds >= {rec_pri_mos_v:.0f}V, fast body diode)",
            "notes": "Fast intrinsic body diode and low Coss for zero-voltage switching (ZVS)"
        },
        {
            "stage": "LLC",
            "component": "Secondary SR MOSFETs",
            "calculated_stress": f"V_ds >= {v_ds_sec_min:.1f}V, I_d >= {i_d_sec_min:.2f}A",
            "recommended_part": f"Synchronous Rectifiers (Vds >= {rec_sec_mos_v:.0f}V, low Rdson)",
            "notes": "Ultra-low Rdson synchronous rectifiers for minimum conduction loss"
        },
        {
            "stage": "LLC",
            "component": "LLC Output Capacitors",
            "calculated_stress": f"I_ripple_rms = {i_cout_rms:.2f}A, ESR <= {esr_max*1000:.2f} mOhm",
            "recommended_part": f"Low-ESR Solid Polymer or Electrolytic bank (V_dc >= {rec_sec_cout_v:.0f}V)",
            "notes": f"Low-ESR capacitor bank sized for {i_cout_rms:.2f}A RMS high-frequency resonant ripple"
        },
        {
            "stage": "LLC",
            "component": "BLK Pin Resistor Network",
            "calculated_stress": f"Upper = {r_blk_upper/1e6:.2f} MOhm, Lower = {r_blk_lower/1e3:.1f} kOhm",
            "recommended_part": f"Upper: {r_blk_upper/1e6:.2f} MOhm, Lower: {r_blk_lower/1e3:.1f} kOhm",
            "notes": f"High-impedance divider setting {v_start_actual:.0f}V brown-in startup with low quiescent loss"
        },
        {
            "stage": "LLC",
            "component": "ISNS Sense Resistor (R_isns)",
            "calculated_stress": f"R = {r_isns:.1f} Ohm with C_isns = {inp.c_isns*1e12:.0f} pF",
            "recommended_part": f"{round(r_isns)} Ohm, 1% precision resistor",
            "notes": "Precision capacitive-divider shunt setting average overcurrent and power boost limits"
        },
        {
            "stage": "LLC",
            "component": "Auxiliary Bias Supply",
            "calculated_stress": "Vin = 100V - 450V DC, P_bias ~= 15W - 20W",
            "recommended_part": "Isolated Flyback Auxiliary Converter (Multi-output: 12V/15V bias)",
            "notes": "Powers PFC, LLC, and SR controllers before and during main power stage operation"
        }
    ]

    if inp.enable_metering:
        bom.append({
            "stage": "Meter",
            "component": "AC Current Shunt (R_shunt)",
            "calculated_stress": f"R = {meter_results['r_shunt_calc_mohm']:.2f} mOhm, P = {meter_results['p_shunt_W']:.2f}W",
            "recommended_part": f"{meter_results['r_shunt_recommended_mohm']:.0f} mOhm, 2W-3W, 2512 package",
            "notes": "Ultra-low TCR metal alloy shunt directly interfacing differential ADC inputs"
        })

    return {
        "inputs": asdict(inp),
        "validation_flags": validation_flags,
        "PFC": pfc_results,
        "LLC": llc_results,
        "Meter": meter_results,
        "BOM": bom
    }
