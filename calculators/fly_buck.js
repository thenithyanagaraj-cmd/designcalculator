/**
 * calculators/fly_buck.js - Calculator #03:
 * Isolated Synchronous Buck (Fly-Buck™) Converter
 * Formulas verified against synchronous coupled-inductor buck theory & TI SNVA790A Eqs. (1)-(45).
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function evaluateFlyBuckAtVin(vin, params) {
    const {
      v_pri,
      i_pri_out,
      i_sec_out,
      ns_np,
      l_m,
      f_sw,
      i_lm_dc
    } = params;
    const d = v_pri / vin;
    const oneMinusD = Math.max(0.05, 1.0 - d);
    const delta_i_lm = ((vin - v_pri) * d) / (l_m * f_sw);
    const i_pri_pospk = i_pri_out + ns_np * i_sec_out + delta_i_lm / 2.0;
    const i_lm_val = i_lm_dc - delta_i_lm / 2.0;
    const i_pri_negpk = -ns_np * i_sec_out * ((2.0 * d) / oneMinusD) - delta_i_lm / 2.0 + i_pri_out;
    const i_d1_pk = (2.0 * i_sec_out) / oneMinusD;
    return {
      vin,
      d,
      delta_i_lm,
      i_pri_pospk,
      i_lm_val,
      i_pri_negpk,
      i_d1_pk
    };
  }

  function generateStressCurve(params) {
    const { v_in_min, v_in_max } = params;
    const sweepMin = (v_in_max - v_in_min < 1.0) ? Math.max(params.v_pri * 1.04, v_in_min * 0.85) : v_in_min;
    const sweepMax = (v_in_max - v_in_min < 1.0) ? Math.max(sweepMin + 1.0, v_in_max * 1.15) : v_in_max;
    const points = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / steps;
      const pt = evaluateFlyBuckAtVin(vin, params);
      points.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((pt.d * 100.0).toFixed(2)),
        i_pri_pospk: Number(pt.i_pri_pospk.toFixed(3)),
        i_pri_negpk: Number(pt.i_pri_negpk.toFixed(3)),
        i_pri_sink_mag: Number(Math.max(0.0, -pt.i_pri_negpk).toFixed(3)),
        i_d1_pk: Number(pt.i_d1_pk.toFixed(3))
      });
    }
    return points;
  }

  function calculate(inp) {
    const validation_flags = [];

    const v_in_min = inp.v_in_min;
    const v_in_nom = inp.v_in_nom;
    const v_in_max = inp.v_in_max;
    const v_pri = inp.v_pri;
    const v_sec = inp.v_sec;
    const i_pri_out = inp.i_pri_out;
    const i_sec_out = inp.i_sec_out;
    const f_sw = inp.f_sw;

    if (!(v_in_min > 0) || !(v_in_nom > 0) || !(v_in_max > 0)) {
      throw new Error('Input voltages (Vin Min / Nom / Max) must be greater than 0 V.');
    }
    if (v_in_min > v_in_nom || v_in_nom > v_in_max) {
      throw new Error('Input voltage must satisfy Vin(min) <= Vin(nom) <= Vin(max).');
    }
    if (!(v_pri > 0) || !(v_sec > 0)) {
      throw new Error('Primary and isolated secondary voltages (V_out1, V_out2) must be greater than 0 V.');
    }
    if (i_pri_out < 0 || i_sec_out <= 0) {
      throw new Error('Primary current >= 0 A and isolated secondary current > 0 A are required.');
    }
    if (!(f_sw > 0) || !(inp.k_ripple > 0) || !(inp.eff_est > 0 && inp.eff_est <= 1.0)) {
      throw new Error('Switching frequency, ripple ratio, and efficiency must be valid positive values.');
    }
    if (v_pri >= v_in_min) {
      throw new Error(`Primary regulated voltage (${v_pri} V) must be strictly less than Vin(min) (${v_in_min} V) for buck operation.`);
    }

    const v_f = inp.v_f >= 0 ? inp.v_f : 0.6;
    const ns_np_ideal = (v_sec + v_f) / v_pri;
    const ns_np = inp.ns_np_override > 0 ? inp.ns_np_override : Number(ns_np_ideal.toFixed(3));
    const n_ps = 1.0 / ns_np;
    const v_sec_actual = v_pri * ns_np - v_f;
    const sec_reg_err_pct = ((v_sec_actual - v_sec) / v_sec) * 100.0;

    if (Math.abs(sec_reg_err_pct) > 5.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Secondary Turns-Ratio Offset',
        message: `With Ns/Np = ${ns_np.toFixed(3)} and Vf = ${v_f.toFixed(2)} V, open-loop V_out2 is ${v_sec_actual.toFixed(2)} V (${sec_reg_err_pct >= 0 ? '+' : ''}${sec_reg_err_pct.toFixed(1)}% vs ${v_sec} V). Add a ${v_sec} V Zener clamp or adjust Vf / V_out1.`
      });
    }

    // Duty cycle envelope: D = V_out1 / V_in
    const d_min = v_pri / v_in_max;
    const d_nom = v_pri / v_in_nom;
    const d_max = v_pri / v_in_min;
    const t_on_min_ns = (d_min / f_sw) * 1e9;
    const t_off_min_ns = ((1.0 - d_max) / f_sw) * 1e9;

    if (d_max >= 0.70) {
      validation_flags.push({
        type: 'danger',
        title: 'Excessive Maximum Duty Cycle (Secondary Transfer Too Short)',
        message: `D_max = ${(d_max * 100).toFixed(1)}% at ${v_in_min} V leaves only ${((1 - d_max) * 100).toFixed(1)}% off-time for isolated secondary energy transfer. Lower V_out1 or raise Vin(min).`
      });
    } else if (d_max > 0.55) {
      validation_flags.push({
        type: 'warning',
        title: 'High Duty Cycle Above 50% Fly-Buck Guideline',
        message: `D_max = ${(d_max * 100).toFixed(1)}% exceeds typical 50%-55% Fly-Buck limit. Secondary peak and negative primary sink currents rise sharply above D = 50%.`
      });
    }
    if (t_on_min_ns < 90.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Minimum On-Time at Vin(max)',
        message: `t_on(min) = ${t_on_min_ns.toFixed(0)} ns at ${v_in_max} V / ${(f_sw / 1000).toFixed(0)} kHz may hit controller minimum controllable on-time.`
      });
    }
    if (t_off_min_ns < 140.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Minimum Off-Time at Vin(min)',
        message: `t_off(min) = ${t_off_min_ns.toFixed(0)} ns at ${v_in_min} V restricts secondary diode conduction.`
      });
    }

    const p_pri = v_pri * i_pri_out;
    const p_sec = v_sec * i_sec_out;
    const p_out_total = p_pri + p_sec;
    const p_in_total = p_out_total / inp.eff_est;
    const i_in_avg_max = p_in_total / v_in_min;

    // Coupled Inductor Magnetizing Current & Inductance (L_pri)
    const i_lm_dc = i_pri_out + ns_np * i_sec_out;
    const delta_i_lm_target = Math.max(0.05, inp.k_ripple * i_lm_dc);
    const l_m_min = ((v_in_max - v_pri) * d_min) / (delta_i_lm_target * f_sw);
    const l_m_rec_uH = std.findStandardInductor_uH(l_m_min * 1e6);
    const l_m_chosen_uH = inp.l_m_chosen_uH > 0 ? inp.l_m_chosen_uH : l_m_rec_uH;
    const l_m = l_m_chosen_uH * 1e-6;

    if (inp.l_m_chosen_uH > 0 && inp.l_m_chosen_uH < l_m_min * 1e6 * 0.99) {
      validation_flags.push({
        type: 'warning',
        title: 'Magnetizing Inductance Below Target Ripple',
        message: `Chosen L_pri (${l_m_chosen_uH.toFixed(1)} uH) is below minimum (${(l_m_min * 1e6).toFixed(1)} uH) for ${(inp.k_ripple * 100).toFixed(0)}% ripple target.`
      });
    }

    // Ripple & Peak Primary Positive / Negative Currents across Vin_min .. Vin_max
    const delta_i_lm_max = ((v_in_max - v_pri) * d_min) / (l_m * f_sw);
    const delta_i_lm_nom = ((v_in_nom - v_pri) * d_nom) / (l_m * f_sw);
    const delta_i_lm_min = ((v_in_min - v_pri) * d_max) / (l_m * f_sw);

    const i_pri_pospk = i_pri_out + ns_np * i_sec_out + delta_i_lm_max / 2.0;
    const i_lm_val_max_rip = i_lm_dc - delta_i_lm_max / 2.0;
    if (i_lm_val_max_rip < 0) {
      validation_flags.push({
        type: 'warning',
        title: 'Negative Valley Magnetizing Current at Vin(max)',
        message: `Valley magnetizing current reaches ${i_lm_val_max_rip.toFixed(2)} A at ${v_in_max} V (FPWM forced-CCM). Ensure converter operates in FPWM with no diode emulation.`
      });
    }

    // Worst-case negative peak current at D_max (using worst-case ripple)
    const oneMinusDmax = 1.0 - d_max;
    const i_pri_negpk_dmax = -ns_np * i_sec_out * ((2.0 * d_max) / oneMinusDmax) - delta_i_lm_max / 2.0 + i_pri_out;
    const i_pri_negpk_vmin = -ns_np * i_sec_out * ((2.0 * d_max) / oneMinusDmax) - delta_i_lm_min / 2.0 + i_pri_out;
    const i_pri_negpk = Math.min(i_pri_negpk_dmax, i_pri_negpk_vmin);

    // Optional controller HS / LS negative current limit compliance checks
    if (inp.i_sc_limit > 0 && i_pri_pospk > inp.i_sc_limit) {
      validation_flags.push({
        type: 'danger',
        title: 'High-Side Current Limit Exceeded',
        message: `I_pri(pospk) = ${i_pri_pospk.toFixed(2)} A exceeds IC minimum HS current limit (${inp.i_sc_limit.toFixed(2)} A).`
      });
    }
    if (inp.i_lneg_limit > 0 && i_pri_negpk < 0 && -i_pri_negpk > inp.i_lneg_limit) {
      validation_flags.push({
        type: 'danger',
        title: 'Low-Side Negative Sink Current Limit Exceeded',
        message: `|I_pri(negpk)| = ${Math.abs(i_pri_negpk).toFixed(2)} A exceeds IC negative current limit (${inp.i_lneg_limit.toFixed(2)} A). Lower D_max or I_out2.`
      });
    }

    // Primary Q1 & Q2 Switch RMS (evaluated across Vin_min & Vin_max worst-case duty) + Winding RMS
    const i_q1_rms = Math.sqrt(d_max * (i_lm_dc * i_lm_dc + (delta_i_lm_min * delta_i_lm_min) / 12.0));
    const calcQ2RmsAtD = (dVal, dIVal) => {
      const omd = Math.max(0.05, 1.0 - dVal);
      const offAvg = (i_pri_out - dVal * i_lm_dc) / omd;
      return Math.sqrt(
        omd * (offAvg * offAvg + (dIVal * dIVal) / 12.0) +
        (ns_np * i_sec_out * dIVal) / 3.0 +
        Math.pow(ns_np * i_sec_out, 2) / (3.0 * omd)
      );
    };
    const i_q2_rms_vmin = calcQ2RmsAtD(d_max, delta_i_lm_min);
    const i_q2_rms_vmax = calcQ2RmsAtD(d_min, delta_i_lm_max);
    const i_q2_rms = Math.max(i_q2_rms_vmin, i_q2_rms_vmax);
    const i_pri_winding_rms = Math.sqrt(i_q1_rms * i_q1_rms + i_q2_rms * i_q2_rms);

    // Rectifier Diode D1 Current & Reverse Voltage
    const i_d1_avg = i_sec_out;
    const i_d1_pk = (2.0 * i_sec_out) / oneMinusDmax;
    const i_d1_rms = i_sec_out * Math.sqrt(4.0 / (3.0 * oneMinusDmax));

    const margin_v = inp.margin_v > 0 ? inp.margin_v : 1.35;
    const v_q1_stress = v_in_max;
    const v_q2_stress = v_in_max;
    const v_d1_stress = v_sec_actual + ns_np * (v_in_max - v_pri);
    const v_fet_min_rating = std.findStandardVoltageRating(v_in_max, margin_v);
    const v_diode_min_rating = std.findStandardVoltageRating(v_d1_stress, margin_v);

    // Primary Output Capacitor Sizing (Transient + Steady-State Ripple + Piecewise-Linear RMS)
    const delta_i_tran = inp.delta_i_tran > 0 ? inp.delta_i_tran : Math.max(0.1, i_pri_out > 0 ? i_pri_out : i_lm_dc * 0.5);
    const delta_v_tran = inp.delta_v_tran > 0 ? inp.delta_v_tran : Number((v_pri * 0.004).toFixed(3));
    const k_tran = inp.k_tran > 0 ? inp.k_tran : 0.5;
    const c_pri_tran = (delta_i_tran / (f_sw * delta_v_tran * k_tran)) * ((1.0 - d_max) * (1.0 + k_tran) + ((k_tran * k_tran) / 12.0) * (2.0 - d_max));
    const esr_pri_max = ((2.0 + k_tran) * delta_v_tran) / (2.0 * delta_i_tran * (1.0 + k_tran + ((k_tran * k_tran) / 12.0) * (1.0 + 1.0 / oneMinusDmax)));

    const delta_vpri_pp = inp.delta_vpri_pp > 0 ? inp.delta_vpri_pp : Number((v_pri * 0.01).toFixed(3));
    const c_pri_steady = Math.max(
      delta_i_lm_max / (8.0 * f_sw * delta_vpri_pp),
      (ns_np * i_sec_out * d_max) / (f_sw * delta_vpri_pp)
    );
    const c_pri_min = Math.max(c_pri_tran, c_pri_steady);
    const c_pri_rec_uF = std.findStandardCap_uF(c_pri_min * 1e6);

    const esr_pri_used = (inp.esr_pri_mohm > 0 ? inp.esr_pri_mohm : 5.0) / 1000.0;
    const v_ripple_pri_actual = delta_i_lm_max * Math.sqrt(esr_pri_used * esr_pri_used + Math.pow(1.0 / (8.0 * f_sw * (c_pri_rec_uF * 1e-6)), 2));

    // Piecewise-linear primary output cap AC RMS current (DC-free: I_pri(t) - I_out1 across D & 1-D)
    const x_pri = i_pri_pospk - i_pri_out;
    const y_pri = ns_np * i_sec_out - delta_i_lm_max / 2.0;
    const z_pri = i_pri_negpk - i_pri_out;
    const i_pri_cout_rms = Math.sqrt(
      ((y_pri * y_pri + x_pri * x_pri + x_pri * y_pri) / 3.0) * d_max +
      ((x_pri * x_pri + z_pri * z_pri + x_pri * z_pri) / 3.0) * oneMinusDmax
    );

    // Secondary Output Capacitor Sizing & RMS
    const delta_vsec_pp = inp.delta_vsec_pp > 0 ? inp.delta_vsec_pp : Number((v_sec * 0.01).toFixed(3));
    const c_sec_min = (i_sec_out * d_max) / (f_sw * delta_vsec_pp);
    const c_sec_rec_uF = std.findStandardCap_uF(c_sec_min * 1e6);
    const esr_sec_max = delta_vsec_pp / Math.max(0.1, i_d1_pk);
    const i_csec_rms = Math.sqrt(Math.max(0.0, i_d1_rms * i_d1_rms - i_sec_out * i_sec_out));

    // Input Decoupling Capacitance
    const delta_vin_pp = inp.delta_vin_pp > 0 ? inp.delta_vin_pp : Number((v_in_nom * 0.02).toFixed(3));
    const d_cin_worst = (0.5 >= d_min && 0.5 <= d_max) ? 0.5 : (Math.abs(d_min - 0.5) < Math.abs(d_max - 0.5) ? d_min : d_max);
    const i_cin_rms = i_lm_dc * Math.sqrt(d_cin_worst * (1.0 - d_cin_worst));
    const c_in_min = (i_lm_dc * d_cin_worst * (1.0 - d_cin_worst)) / (f_sw * delta_vin_pp);
    const c_in_rec_uF = std.findStandardCap_uF(c_in_min * 1e6);

    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);
    const v_cpri_rating = std.findStandardVoltageRating(v_pri, 1.5);
    const v_csec_rating = std.findStandardVoltageRating(v_sec, 1.5);

    // Preload Resistor, Zener Clamp, Leakage Transfer & RC Secondary Snubber
    const i_preload_A = inp.i_preload_mA > 0 ? inp.i_preload_mA / 1000.0 : 0.005;
    const r_preload_ohm = v_sec / i_preload_A;
    const p_preload_W = i_preload_A * i_preload_A * r_preload_ohm;

    const l_leakage_H = l_m * ((inp.leakage_pct > 0 ? inp.leakage_pct : 1.0) / 100.0) * (ns_np * ns_np);
    const t_lk_ns = ((l_leakage_H * i_d1_pk) / Math.max(0.5, v_sec_actual + v_f)) * 1e9;
    const t_off_eff_ns = Math.max(0.0, t_off_min_ns - t_lk_ns);
    if (t_off_min_ns > 0 && t_lk_ns > 0.25 * t_off_min_ns) {
      validation_flags.push({
        type: 'warning',
        title: 'High Leakage Inductance Delays Secondary Energy Transfer',
        message: `Secondary leakage ramp delay (~${t_lk_ns.toFixed(0)} ns) exceeds 25% of t_off(min) (${t_off_min_ns.toFixed(0)} ns). Lower leakage inductance or D_max.`
      });
    }

    const c_junc_F = (inp.c_diode_junc_pF > 0 ? inp.c_diode_junc_pF : 5.0) * 1e-12;
    const f_tank_MHz = (1.0 / (2.0 * Math.PI * Math.sqrt(Math.max(1e-18, l_leakage_H * c_junc_F)))) / 1e6;
    const r_snub_ohm = inp.r_snub_ohm > 0 ? inp.r_snub_ohm : 200.0;
    const c_snub_pF = inp.c_snub_pF > 0 ? inp.c_snub_pF : 100.0;
    const f_snub_kHz = (1.0 / (2.0 * Math.PI * r_snub_ohm * (c_snub_pF * 1e-12))) / 1000.0;
    const p_snub_mW = (c_snub_pF * 1e-12) * (v_d1_stress * v_d1_stress) * f_sw * 1000.0;

    // Zener Clamp & Winding DCR Loss + Primary FB Divider
    const r_zener_ohm = inp.r_zener_ohm > 0 ? inp.r_zener_ohm : 10.0;
    const zener_over_v = Math.max(0.0, v_sec_actual - v_sec);
    const i_zener_mA = zener_over_v > 0.05 ? Math.min(200.0, (zener_over_v / r_zener_ohm) * 1000.0) : 0.0;
    const p_zener_mW = v_sec * (i_zener_mA / 1000.0) * 1000.0;

    const dcr_pri_mohm = inp.dcr_pri_mohm >= 0 ? inp.dcr_pri_mohm : 40.0;
    const dcr_sec_mohm = inp.dcr_sec_mohm >= 0 ? inp.dcr_sec_mohm : 40.0;
    const p_cu_loss =
      (i_pri_winding_rms * i_pri_winding_rms) * (dcr_pri_mohm / 1000.0) +
      (i_d1_rms * i_d1_rms) * (dcr_sec_mohm / 1000.0);
    const i_pri_off_nom = (i_pri_out - d_nom * i_lm_dc) / Math.max(0.05, 1.0 - d_nom);
    const i_sec_cond_nom = i_sec_out / Math.max(0.05, 1.0 - d_nom);
    const v_sec_loaded =
      ns_np * (v_pri - i_pri_off_nom * (dcr_pri_mohm / 1000.0)) -
      v_f -
      i_sec_cond_nom * (dcr_sec_mohm / 1000.0);

    const v_ref_fb = inp.v_ref_fb > 0 ? inp.v_ref_fb : 1.0;
    const r_fb_top_kohm = inp.r_fb_top_kohm > 0 ? inp.r_fb_top_kohm : 100.0;
    const r_fb_bot_kohm = v_pri > v_ref_fb ? r_fb_top_kohm / (v_pri / v_ref_fb - 1.0) : 0.0;
    const v_inj_mv = inp.v_inj_mv > 0 ? inp.v_inj_mv : 50.0;
    const c_ac_nF = inp.c_ac_nF > 0 ? inp.c_ac_nF : 100.0;
    const r_fb_top_ohm = r_fb_top_kohm * 1000.0;
    const r_fb_bot_ohm = r_fb_bot_kohm * 1000.0;
    const r_par_fb_ohm = r_fb_bot_ohm > 0 ? (r_fb_top_ohm * r_fb_bot_ohm) / (r_fb_top_ohm + r_fb_bot_ohm) : r_fb_top_ohm;
    const c_r_nF = (15.0 / (2.0 * Math.PI * r_par_fb_ohm * f_sw)) * 1e9;
    const r_r_kohm = ((v_in_min - v_pri) * (d_max / f_sw)) / ((v_inj_mv * 1e-3) * (c_r_nF * 1e-9)) / 1000.0;
    const v_rip_inj_max_mv = ((v_in_max - v_pri) * (d_min / f_sw)) / ((c_r_nF * 1e-9) * (r_r_kohm * 1000.0)) * 1000.0;

    // Coupled Transformer Core Geometry, Turns, Air Gap & Wire Sizing
    const i_rms_tot = i_pri_winding_rms + ns_np * i_d1_rms;
    const mag = suite.designMagnetics({
      l_m_H: l_m,
      i_rms_tot,
      i_pri_rms: i_pri_winding_rms,
      i_sec_rms: i_d1_rms,
      ns_np,
      i_pk: i_pri_pospk,
      f_sw,
      b_max_T: inp.b_max_T > 0 ? inp.b_max_T : 0.25,
      ae_mm2_override: inp.core_ae_mm2,
      ve_mm3_override: inp.core_ve_mm3,
      k_u_override: inp.k_u
    });

    // Loss Breakdown & Efficiency Curve across Vin (unified scalar & curve helper)
    const rds_q1 = inp.rds_on_mohm / 1000.0;
    const p_diode_loss = v_f * i_sec_out;
    function evalLossAtVin(vin) {
      const dV = v_pri / vin;
      const dIV = ((vin - v_pri) * dV) / (l_m * f_sw);
      const iq1_v = Math.sqrt(dV * (i_lm_dc * i_lm_dc + (dIV * dIV) / 12.0));
      const iq2_v = calcQ2RmsAtD(dV, dIV);
      const p_fet_v = (iq1_v * iq1_v + iq2_v * iq2_v) * rds_q1;
      const p_sw_v = 0.5 * vin * i_lm_dc * 30e-9 * f_sw;
      const p_dead_v = i_lm_dc * 25e-9 * 1.0 * f_sw;
      const p_qrr_v = 20e-9 * f_sw * vin;
      const p_cu_v = (iq1_v * iq1_v + iq2_v * iq2_v) * (dcr_pri_mohm / 1000.0) + (i_d1_rms * i_d1_rms) * (dcr_sec_mohm / 1000.0);
      const p_snub_v = (c_snub_pF * 1e-12) * Math.pow(v_sec_actual + ns_np * (vin - v_pri), 2) * f_sw;
      const p_tot_v = p_fet_v + p_sw_v + p_dead_v + p_qrr_v + p_diode_loss + p_cu_v + p_preload_W + p_snub_v;
      return { p_fet_v, p_sw_v, p_dead_v, p_qrr_v, p_cu_v, p_snub_v, p_tot_v };
    }

    const nomLoss = evalLossAtVin(v_in_nom);
    const p_cond_fets = nomLoss.p_fet_v;
    const p_sw_est = nomLoss.p_sw_v + nomLoss.p_dead_v + nomLoss.p_qrr_v;
    const p_loss_est = nomLoss.p_tot_v;
    const eff_calc = p_out_total / (p_out_total + p_loss_est);

    const lossCurve = [];
    const vinSteps = 24;
    for (let i = 0; i <= vinSteps; i++) {
      const vin = v_in_min + ((v_in_max - v_in_min) * i) / vinSteps;
      const vLoss = evalLossAtVin(vin);
      lossCurve.push({
        vin: Number(vin.toFixed(2)),
        p_loss: Number(vLoss.p_tot_v.toFixed(3)),
        eff_pct: Number(((p_out_total / (p_out_total + vLoss.p_tot_v)) * 100.0).toFixed(2))
      });
    }

    const minOp = evaluateFlyBuckAtVin(v_in_min, {
      v_pri,
      i_pri_out,
      i_sec_out,
      ns_np,
      l_m,
      f_sw,
      i_lm_dc
    });
    const maxOp = evaluateFlyBuckAtVin(v_in_max, {
      v_pri,
      i_pri_out,
      i_sec_out,
      ns_np,
      l_m,
      f_sw,
      i_lm_dc
    });

    const stressCurve = generateStressCurve({
      v_in_min,
      v_in_max,
      v_pri,
      i_pri_out,
      i_sec_out,
      ns_np,
      l_m,
      f_sw,
      i_lm_dc
    });

    const nomOp = evaluateFlyBuckAtVin(v_in_nom, {
      v_pri,
      i_pri_out,
      i_sec_out,
      ns_np,
      l_m,
      f_sw,
      i_lm_dc
    });

    const fb = {
      v_pri,
      v_sec,
      v_sec_actual,
      sec_reg_err_pct,
      v_f,
      ns_np_ideal,
      ns_np,
      n_ps,
      d_min,
      d_nom,
      d_max,
      t_on_min_ns,
      t_off_min_ns,
      p_pri,
      p_sec,
      p_out_total,
      p_in_total,
      i_in_avg_max,
      i_lm_dc,
      l_m_min_uH: l_m_min * 1e6,
      l_m_rec_uH,
      l_m_chosen_uH,
      delta_i_lm_max,
      delta_i_lm_nom,
      delta_i_lm_min,
      i_pri_pospk,
      i_lm_val_max_rip,
      i_pri_negpk,
      i_q1_rms,
      i_q2_rms,
      i_pri_winding_rms,
      i_d1_avg,
      i_d1_pk,
      i_d1_rms,
      v_q1_stress,
      v_q2_stress,
      v_d1_stress,
      v_fet_min_rating,
      v_diode_min_rating,
      delta_i_tran,
      delta_v_tran,
      k_tran,
      c_pri_tran_uF: c_pri_tran * 1e6,
      c_pri_min_uF: c_pri_min * 1e6,
      c_pri_rec_uF,
      esr_pri_max_mohm: esr_pri_max * 1000.0,
      v_ripple_pri_actual_mVpp: v_ripple_pri_actual * 1000.0,
      i_pri_cout_rms,
      v_cpri_rating,
      delta_vsec_pp,
      c_sec_min_uF: c_sec_min * 1e6,
      c_sec_rec_uF,
      i_csec_rms,
      esr_sec_max_mohm: esr_sec_max * 1000.0,
      v_csec_rating,
      delta_vin_pp,
      i_cin_rms,
      c_in_min_uF: c_in_min * 1e6,
      c_in_rec_uF,
      v_cin_rating,
      r_preload_ohm,
      p_preload_mW: p_preload_W * 1000.0,
      l_leakage_uH: l_leakage_H * 1e6,
      t_lk_ns,
      t_off_eff_ns,
      f_tank_MHz,
      r_snub_ohm,
      c_snub_pF,
      f_snub_kHz,
      p_snub_mW,
      r_zener_ohm,
      i_zener_mA,
      p_zener_mW,
      p_cu_loss,
      v_sec_loaded,
      v_ref_fb,
      r_fb_top_kohm,
      r_fb_bot_kohm,
      v_inj_mv,
      c_ac_nF,
      c_r_nF,
      r_r_kohm,
      v_rip_inj_max_mv,
      mag,
      p_cond_fets,
      p_diode_loss,
      p_sw_est,
      p_loss_est,
      eff_calc,
      lossCurve
    };

    const bom = [
      {
        stage: 'Coupled Mag',
        component: 'Coupled Inductor / Transformer (L_pri)',
        calculated_stress: `L_pri >= ${(l_m_min * 1e6).toFixed(1)} uH, N2/N1 = ${ns_np.toFixed(3)}, I_pk = ${i_pri_pospk.toFixed(2)} A, I_pri_rms = ${i_pri_winding_rms.toFixed(2)} A`,
        recommended_part: `${l_m_chosen_uH.toFixed(0)} uH Coupled Inductor (1 : ${ns_np.toFixed(2)}, I_sat >= ${Math.ceil(i_pri_pospk * 1.25)} A)`,
        notes: 'Low leakage (< 2% L_pri) and saturation rating above max short-circuit limit'
      },
      {
        stage: 'Primary',
        component: 'FPWM Synchronous Buck IC / FET Pair (Q1, Q2)',
        calculated_stress: `V_ds = ${v_in_max.toFixed(0)} V, +I_pk = ${i_pri_pospk.toFixed(2)} A, -I_pk = ${i_pri_negpk.toFixed(2)} A`,
        recommended_part: `FPWM Synchronous Buck Stage (V_in >= ${v_fet_min_rating} V, I_SC > ${Math.ceil(i_pri_pospk * 1.25)} A)`,
        notes: 'Must force continuous conduction (FPWM) to sink negative secondary current during off-time'
      },
      {
        stage: 'Secondary',
        component: 'Isolated Rectifier Diode (D1)',
        calculated_stress: `V_R = ${v_d1_stress.toFixed(1)} V, I_avg = ${i_d1_avg.toFixed(2)} A, I_pk = ${i_d1_pk.toFixed(2)} A`,
        recommended_part: `${v_f >= 0.8 ? 'Ultra-Fast' : 'Schottky'} Rectifier (V_rrm >= ${v_diode_min_rating} V, I_f >= ${Math.ceil(i_d1_avg * 2.0)} A)`,
        notes: 'Low junction capacitance minimizes switch-node leakage ringing'
      },
      {
        stage: 'Primary',
        component: 'Input Decoupling Capacitors (C_in)',
        calculated_stress: `C >= ${(c_in_min * 1e6).toFixed(2)} uF, I_rms = ${i_cin_rms.toFixed(2)} A, V_dc >= ${v_cin_rating} V`,
        recommended_part: `${c_in_rec_uF} uF / ${v_cin_rating} V X7R Ceramic + Bulk`,
        notes: 'Place MLCCs right across VIN and PGND pins'
      },
      {
        stage: 'Primary',
        component: 'Primary Output Capacitor Bank (C_out1)',
        calculated_stress: `C >= ${fb.c_pri_min_uF.toFixed(1)} uF, I_rms = ${i_pri_cout_rms.toFixed(2)} A, ESR <= ${fb.esr_pri_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${c_pri_rec_uF} uF / ${v_cpri_rating} V Low-ESR Ceramic (+ 100 nF HF bypass)`,
        notes: 'Account for DC bias derating and piecewise-linear primary AC RMS heating'
      },
      {
        stage: 'Secondary',
        component: 'Isolated Output Capacitor (C_out2)',
        calculated_stress: `C >= ${fb.c_sec_min_uF.toFixed(1)} uF, I_rms = ${i_csec_rms.toFixed(2)} A, ESR <= ${fb.esr_sec_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${c_sec_rec_uF} uF / ${v_csec_rating} V Ceramic (+ 220 nF HF bypass)`,
        notes: `Filters secondary pulse current to <= ${(delta_vsec_pp * 1000).toFixed(0)} mVpp`
      },
      {
        stage: 'Secondary',
        component: 'Preload Resistor & Secondary RC Snubber',
        calculated_stress: `R_preload = ${(r_preload_ohm >= 1000 ? (r_preload_ohm / 1000).toFixed(2) + ' kOhm' : r_preload_ohm.toFixed(0) + ' Ohm')}, P_snub = ${p_snub_mW.toFixed(1)} mW`,
        recommended_part: `R_pre ${r_preload_ohm.toFixed(0)} Ohm (${(i_preload_A * 1000).toFixed(1).replace(/\.0$/, '')} mA) | Snub: ${r_snub_ohm.toFixed(0)} Ohm + ${c_snub_pF.toFixed(0)} pF`,
        notes: 'Controls no-load peak overshoot and damps secondary leakage LC ringing across D1'
      }
    ];

    const resolvedInputs = {
      ...inp,
      ns_np,
      v_f,
      margin_v,
      delta_vin_pp,
      delta_vpri_pp,
      delta_vsec_pp,
      delta_i_tran,
      delta_v_tran,
      k_tran,
      r_snub_ohm,
      c_snub_pF
    };

    return {
      inputs: resolvedInputs,
      validation_flags,
      FlyBuck: fb,
      BOM: bom,
      stressCurve,
      waveformOp: nomOp,
      minOp,
      maxOp
    };
  }

  function buildPayload(raw) {
    const v_in_min = parseFloat(raw.v_in_min);
    const v_in_max = parseFloat(raw.v_in_max);
    const v_pri = parseFloat(raw.v_pri);
    const v_sec = parseFloat(raw.v_sec);
    const i_sec_out = parseFloat(raw.i_sec_out);
    if (!(v_in_min > 0) || !(v_in_max > 0) || !(v_pri > 0) || !(v_sec > 0) || !(i_sec_out > 0)) {
      return null;
    }

    const v_in_nom = numOr(raw.v_in_nom, Number(((v_in_min + v_in_max) / 2.0).toFixed(1)));
    const i_pri_out = numOr(raw.i_pri_out, 0.0);
    const f_sw_khz = numOr(raw.f_sw_khz, 400.0);
    const k_ripple = numOr(raw.k_ripple, 0.40);
    const eff_pct = numOr(raw.eff_pct, 88.0);
    const v_f = numOr(raw.v_f, 0.6);
    const ns_np_override = numOr(raw.ns_np_override, 0.0);
    const l_m_chosen_uH = numOr(raw.l_m_chosen_uH, 0.0);
    const delta_vsec_mv = numOr(raw.delta_vsec_mv, 0.0);
    const delta_vpri_mv = numOr(raw.delta_vpri_mv, 0.0);
    const delta_vin_mv = numOr(raw.delta_vin_mv, 0.0);
    const margin_v = numOr(raw.margin_v, 1.35);
    const rds_on_mohm = numOr(raw.rds_on_mohm, 60.0);
    const delta_i_tran = numOr(raw.delta_i_tran, 0.0);
    const delta_v_tran = numOr(raw.delta_v_tran_mv, 0.0) / 1000.0;
    const k_tran = numOr(raw.k_tran, 0.5);
    const esr_pri_mohm = numOr(raw.esr_pri_mohm, 5.0);
    const i_preload_mA = numOr(raw.i_preload_mA, 5.0);
    const leakage_pct = numOr(raw.leakage_pct, 1.0);
    const c_diode_junc_pF = numOr(raw.c_diode_junc_pF, 5.0);
    const r_snub_ohm = numOr(raw.r_snub_ohm, 200.0);
    const c_snub_pF = numOr(raw.c_snub_pF, 100.0);
    const i_sc_limit = numOr(raw.i_sc_limit, 0.0);
    const i_lneg_limit = numOr(raw.i_lneg_limit, 0.0);
    const r_zener_ohm = numOr(raw.r_zener_ohm, 10.0);
    const dcr_pri_mohm = numOr(raw.dcr_pri_mohm, 40.0);
    const dcr_sec_mohm = numOr(raw.dcr_sec_mohm, 40.0);
    const v_ref_fb = numOr(raw.v_ref_fb, 1.0);
    const r_fb_top_kohm = numOr(raw.r_fb_top_kohm, 100.0);
    const v_inj_mv = numOr(raw.v_inj_mv, 50.0);
    const c_ac_nF = numOr(raw.c_ac_nF, 100.0);

    return {
      v_in_min,
      v_in_nom,
      v_in_max,
      v_pri,
      i_pri_out,
      v_sec,
      i_sec_out,
      f_sw: f_sw_khz * 1000.0,
      k_ripple,
      eff_est: eff_pct / 100.0,
      v_f,
      ns_np_override,
      l_m_chosen_uH,
      delta_vsec_pp: delta_vsec_mv / 1000.0,
      delta_vpri_pp: delta_vpri_mv / 1000.0,
      delta_vin_pp: delta_vin_mv / 1000.0,
      margin_v,
      rds_on_mohm,
      delta_i_tran,
      delta_v_tran,
      k_tran,
      esr_pri_mohm,
      i_preload_mA,
      leakage_pct,
      c_diode_junc_pF,
      r_snub_ohm,
      c_snub_pF,
      i_sc_limit,
      i_lneg_limit,
      r_zener_ohm,
      dcr_pri_mohm,
      dcr_sec_mohm,
      v_ref_fb,
      r_fb_top_kohm,
      v_inj_mv,
      c_ac_nF,
      core_ae_mm2: numOr(raw.core_ae_mm2, 0.0),
      core_ve_mm3: numOr(raw.core_ve_mm3, 0.0),
      b_max_T: numOr(raw.b_max_T, 0.0),
      k_u: numOr(raw.k_u, 0.0)
    };
  }

  function formatViewModel(data) {
    const fb = data.FlyBuck;
    const bom = data.BOM;
    const inp = data.inputs;

    const okBanner = {
      type: 'ok',
      title: 'Fly-Buck Design Verified',
      message: `Duty cycle D = ${(fb.d_min * 100).toFixed(1)}% - ${(fb.d_max * 100).toFixed(1)}%, L_pri = ${fb.l_m_chosen_uH.toFixed(0)} uH (N2/N1 = ${fb.ns_np.toFixed(3)}), +I_pk = ${fb.i_pri_pospk.toFixed(2)} A, -I_pk = ${fb.i_pri_negpk.toFixed(2)} A, D1 V_R = ${fb.v_d1_stress.toFixed(1)} V.`
    };

    const metrics = [
      {
        title: 'Coupled Inductor (L_pri)',
        value: fb.l_m_chosen_uH.toFixed(0),
        unit: 'uH',
        subtext: `Min ${fb.l_m_min_uH.toFixed(1)} uH | N2/N1 = ${fb.ns_np.toFixed(2)} | +I_pk ${fb.i_pri_pospk.toFixed(2)} A`
      },
      {
        title: 'Negative / Sink Peak',
        value: `${fb.i_pri_negpk.toFixed(2)}`,
        unit: 'A',
        subtext: `D ${(fb.d_min * 100).toFixed(1)}%-${(fb.d_max * 100).toFixed(1)}% | D1_pk ${fb.i_d1_pk.toFixed(2)} A`
      },
      {
        title: 'Output Caps (C1 / C2)',
        value: `${fb.c_pri_rec_uF} / ${fb.c_sec_rec_uF}`,
        unit: 'uF',
        subtext: `I_C1 ${fb.i_pri_cout_rms.toFixed(2)} A | I_C2 ${fb.i_csec_rms.toFixed(2)} A RMS`
      },
      {
        title: 'Diode & Snubber',
        value: `${fb.v_d1_stress.toFixed(1)} V`,
        unit: `${fb.p_snub_mW.toFixed(0)} mW`,
        subtext: `D1 >= ${fb.v_diode_min_rating} V | ${fb.r_snub_ohm.toFixed(0)} Ohm / ${fb.c_snub_pF.toFixed(0)} pF`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const coreRows = [
      rowSpec('Transformer Turns Ratio', 'N2 / N1', `${fb.ns_np.toFixed(3)} (1 : ${fb.ns_np.toFixed(2)})`, `Ideal (V_out2 + V_f) / V_out1 = ${fb.ns_np_ideal.toFixed(3)} | V_out2(act) = ${fb.v_sec_actual.toFixed(2)} V`, {
        params: [`V_out1 = ${fb.v_pri} V`, `V_out2 = ${fb.v_sec} V`, `V_f = ${fb.v_f} V`, `Override = ${inp.ns_np_override > 0 ? inp.ns_np_override : 'Auto'}`],
        formula: 'N2 / N1 = (V_out2 + V_f) / V_out1; V_out2(actual) = V_out1 * (N2/N1) - V_f',
        calc: `(${fb.v_sec} + ${fb.v_f}) / ${fb.v_pri} = ${fb.ns_np_ideal.toFixed(3)} -> Used ${fb.ns_np.toFixed(3)} (V_out2 = ${fb.v_sec_actual.toFixed(2)} V)`
      }),
      rowSpec('Duty Cycle Envelope', 'D_min / D_nom / D_max', `${(fb.d_min * 100).toFixed(1)}% / ${(fb.d_nom * 100).toFixed(1)}% / ${(fb.d_max * 100).toFixed(1)}%`, `D = V_out1 / V_in across ${inp.v_in_min} - ${inp.v_in_max} V`, {
        params: [`V_out1 = ${fb.v_pri} V`, `Vin_min = ${inp.v_in_min} V`, `Vin_nom = ${inp.v_in_nom} V`, `Vin_max = ${inp.v_in_max} V`],
        formula: 'D = V_out1 / V_in',
        calc: `Min @ ${inp.v_in_max}V: ${(fb.d_min * 100).toFixed(1)}% | Nom: ${(fb.d_nom * 100).toFixed(1)}% | Max @ ${inp.v_in_min}V: ${(fb.d_max * 100).toFixed(1)}%`
      }),
      rowSpec('Min On-Time / Off-Time', 't_on(min) / t_off(min)', `${fb.t_on_min_ns.toFixed(0)} ns / ${fb.t_off_min_ns.toFixed(0)} ns`, `At f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`, {
        params: [`D_min = ${fb.d_min.toFixed(3)}`, `D_max = ${fb.d_max.toFixed(3)}`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: 't_on(min) = D_min / f_sw; t_off(min) = (1 - D_max) / f_sw',
        calc: `${fb.d_min.toFixed(3)} / ${inp.f_sw} = ${fb.t_on_min_ns.toFixed(0)} ns; ${(1 - fb.d_max).toFixed(3)} / ${inp.f_sw} = ${fb.t_off_min_ns.toFixed(0)} ns`
      }),
      rowSpec('Average Magnetizing Current', 'I_m', `${fb.i_lm_dc.toFixed(2)} A`, `I_out1 + (N2/N1)*I_out2 reflected to primary`, {
        params: [`I_out1 = ${inp.i_pri_out} A`, `N2/N1 = ${fb.ns_np.toFixed(3)}`, `I_out2 = ${inp.i_sec_out} A`],
        formula: 'I_m = I_out1 + (N2 / N1) * I_out2',
        calc: `${inp.i_pri_out} + (${fb.ns_np.toFixed(3)} * ${inp.i_sec_out}) = ${fb.i_lm_dc.toFixed(2)} A`
      }),
      rowSpec('Primary Inductance (Min / Chosen)', 'L_pri', `${fb.l_m_min_uH.toFixed(1)} uH / ${fb.l_m_chosen_uH.toFixed(0)} uH`, `E12 rec: ${fb.l_m_rec_uH} uH @ ${(inp.k_ripple * 100).toFixed(0)}% ripple target`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `V_out1 = ${fb.v_pri} V`, `D_min = ${fb.d_min.toFixed(3)}`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`, `Delta_i_tgt = ${(inp.k_ripple * fb.i_lm_dc).toFixed(2)} A`],
        formula: 'L_pri >= (Vin_max - V_out1) * D_min / (Delta_i_tgt * f_sw)',
        calc: `(${inp.v_in_max} - ${fb.v_pri}) * ${fb.d_min.toFixed(3)} / (${(inp.k_ripple * fb.i_lm_dc).toFixed(2)} * ${inp.f_sw}) = ${fb.l_m_min_uH.toFixed(1)} uH -> Chosen: ${fb.l_m_chosen_uH} uH`
      }),
      rowSpec('Magnetizing Peak-to-Peak Ripple', 'Delta i_m', `${fb.delta_i_lm_max.toFixed(3)} A`, `Max @ Vin_max=${inp.v_in_max}V (Nom: ${fb.delta_i_lm_nom.toFixed(3)} A)`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `V_out1 = ${fb.v_pri} V`, `D_min = ${fb.d_min.toFixed(3)}`, `L_pri = ${fb.l_m_chosen_uH} uH`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: 'Delta_i_m = (Vin_max - V_out1) * D_min / (L_pri * f_sw)',
        calc: `(${inp.v_in_max} - ${fb.v_pri}) * ${fb.d_min.toFixed(3)} / (${fb.l_m_chosen_uH}uH * ${inp.f_sw}) = ${fb.delta_i_lm_max.toFixed(3)} A`
      }),
      rowSpec('Primary Positive & Negative Peaks', 'I_pri(+pk / -pk)', `${fb.i_pri_pospk.toFixed(3)} A / ${fb.i_pri_negpk.toFixed(3)} A`, `Compare against HS limit (+I_SC) & negative sink limit (-I_L_NEG)`, {
        params: [`I_out1 = ${inp.i_pri_out} A`, `N2/N1 = ${fb.ns_np.toFixed(3)}`, `I_out2 = ${inp.i_sec_out} A`, `D_max = ${fb.d_max.toFixed(3)}`, `Delta_i_m = ${fb.delta_i_lm_max.toFixed(3)} A`],
        formula: 'I_pospk = I_out1 + (N2/N1)*I_out2 + dI/2; I_negpk = -(N2/N1)*I_out2*(2*D_max/(1-D_max)) - dI/2 + I_out1',
        calc: `+I_pk = ${fb.i_pri_pospk.toFixed(3)} A | -I_pk = ${fb.i_pri_negpk.toFixed(3)} A`
      }),
      rowSpec('Core Geometry & Turns Allocation', 'Kg / Core / Np:Ns', `${fb.mag.core.name} (${fb.mag.n_pri}:${fb.mag.n_sec}T)`, `Kg >= ${fb.mag.kg_min_cm5.toExponential(2)} cm^5 | Gap ${fb.mag.l_gap_mm.toFixed(3)} mm | AWG ${fb.mag.awg_pri}/${fb.mag.awg_sec}`, {
        params: [`Ae = ${fb.mag.core.ae_mm2} mm^2`, `Ve = ${fb.mag.core.ve_mm3} mm^3`, `B_max = ${(fb.mag.b_max_mT / 1000).toFixed(2)} T`, `K_u = ${(fb.mag.k_u_used || 0.5).toFixed(2)}`],
        formula: 'Kg >= (rho_Cu * L_pri^2 * I_rms_tot^2 * I_pk^2 * 10^8) / (B_max^2 * P_cu * K_u); Np >= (L_pri * I_pk) / (B_max * Ae)',
        calc: `Core ${fb.mag.core.name} | Np=${fb.mag.n_pri}, Ns=${fb.mag.n_sec} | Gap=${fb.mag.l_gap_mm.toFixed(3)} mm | 100C Rdc ${fb.mag.r_dc_pri_mohm.toFixed(0)}/${fb.mag.r_dc_sec_mohm.toFixed(0)} mOhm`
      })
    ];

    const stressRows = [
      rowSpec('Primary Switch Voltage & Currents', 'V_ds / Q1,Q2 RMS', `${fb.v_q1_stress.toFixed(0)} V / ${fb.i_q1_rms.toFixed(2)}, ${fb.i_q2_rms.toFixed(2)} A`, `Recommend FET >= ${fb.v_fet_min_rating} V (${inp.margin_v}x) | Winding RMS ${fb.i_pri_winding_rms.toFixed(2)} A`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `R_ds(on) = ${inp.rds_on_mohm} mOhm`, `Margin = ${inp.margin_v}x`, `I_m = ${fb.i_lm_dc.toFixed(2)} A`, `D_max = ${fb.d_max.toFixed(3)}`, `N2/N1 = ${fb.ns_np.toFixed(3)}`],
        formula: 'V_ds = Vin_max; I_Q1_rms = sqrt(D_max*(I_m^2 + dI^2/12)) (Q2 includes reflected secondary)',
        calc: `Q1 RMS = ${fb.i_q1_rms.toFixed(2)} A | Q2 RMS = ${fb.i_q2_rms.toFixed(2)} A | Pri Winding RMS = ${fb.i_pri_winding_rms.toFixed(2)} A`
      }),
      rowSpec('Secondary D1 Reverse Voltage & Current', 'V_D / I_D1(avg,pk)', `${fb.v_d1_stress.toFixed(1)} V / ${fb.i_d1_avg.toFixed(2)} A, ${fb.i_d1_pk.toFixed(2)} A`, `Rec >= ${fb.v_diode_min_rating} V | I_D1_rms = ${fb.i_d1_rms.toFixed(2)} A`, {
        params: [`V_out2 = ${fb.v_sec_actual.toFixed(2)} V`, `N2/N1 = ${fb.ns_np.toFixed(3)}`, `Vin_max = ${inp.v_in_max} V`, `V_out1 = ${fb.v_pri} V`, `D_max = ${fb.d_max.toFixed(3)}`],
        formula: 'V_D = V_out2 + (N2/N1)*(Vin_max - V_out1); I_D1_pk = 2*I_out2/(1-D_max)',
        calc: `V_D = ${fb.v_d1_stress.toFixed(1)} V -> Rec >= ${fb.v_diode_min_rating} V | I_D1_pk = ${fb.i_d1_pk.toFixed(2)} A`
      }),
      rowSpec('Primary Output Cap (Transient & ESR)', 'C_out1 / ESR_max', `>= ${fb.c_pri_tran_uF.toFixed(1)} uF / <= ${fb.esr_pri_max_mohm.toFixed(1)} mOhm`, `Rec: ${fb.c_pri_rec_uF} uF / ${fb.v_cpri_rating} V -> Ripple ~ ${fb.v_ripple_pri_actual_mVpp.toFixed(1)} mVpp`, {
        params: [`dI_tran = ${fb.delta_i_tran.toFixed(2)} A`, `dV_tran = ${(fb.delta_v_tran * 1000).toFixed(0)} mV`, `C_out1 ESR = ${inp.esr_pri_mohm} mOhm`, `K_tran = ${fb.k_tran}`, `D_max = ${fb.d_max.toFixed(3)}`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: 'C_out1 >= dI/(f_sw*dV*K)*[(1-D)*(1+K)+K^2/12*(2-D)]; V_r = dI_m*sqrt(ESR^2 + 1/(8*f_sw*C)^2)',
        calc: `Transient min ${fb.c_pri_tran_uF.toFixed(1)} uF, ESR <= ${fb.esr_pri_max_mohm.toFixed(1)} mOhm -> Rec ${fb.c_pri_rec_uF} uF (${fb.v_ripple_pri_actual_mVpp.toFixed(1)} mVpp)`
      }),
      rowSpec('Primary Output Cap Piecewise RMS', 'i_pri_cout_rms', `${fb.i_pri_cout_rms.toFixed(3)} A RMS`, `DC-free AC piecewise current across D & (1-D)`, {
        params: [`x_ac = ${(fb.i_pri_pospk - inp.i_pri_out).toFixed(3)} A`, `y_ac = ${(fb.ns_np * inp.i_sec_out - fb.delta_i_lm_max / 2).toFixed(3)} A`, `z_ac = ${(fb.i_pri_negpk - inp.i_pri_out).toFixed(3)} A`, `D_max = ${fb.d_max.toFixed(3)}`],
        formula: 'i_rms = sqrt(((y_ac^2+x_ac^2+x_ac*y_ac)/3)*D + ((x_ac^2+z_ac^2+x_ac*z_ac)/3)*(1-D))',
        calc: `i_pri_cout_rms = ${fb.i_pri_cout_rms.toFixed(3)} A RMS`
      }),
      rowSpec('Secondary Output Cap & RMS', 'C_out2 / i_cout2_rms', `>= ${fb.c_sec_min_uF.toFixed(1)} uF / ${fb.i_csec_rms.toFixed(3)} A RMS`, `Rec: ${fb.c_sec_rec_uF} uF / ${fb.v_csec_rating} V | ESR <= ${fb.esr_sec_max_mohm.toFixed(1)} mOhm`, {
        params: [`I_out2 = ${inp.i_sec_out} A`, `D_max = ${fb.d_max.toFixed(3)}`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`, `dV_out2 = ${(fb.delta_vsec_pp * 1000).toFixed(0)} mVpp`],
        formula: 'C_out2 >= I_out2*D_max / (f_sw*dV_out2); i_cout2_rms = sqrt(I_D1_rms^2 - I_out2^2)',
        calc: `C_out2 >= ${fb.c_sec_min_uF.toFixed(1)} uF -> Rec ${fb.c_sec_rec_uF} uF (${fb.i_csec_rms.toFixed(3)} A RMS)`
      }),
      rowSpec('Input Capacitor (C_in / RMS)', 'C_in / I_Cin', `>= ${fb.c_in_min_uF.toFixed(2)} uF (${fb.c_in_rec_uF} uF)`, `I_Cin_rms = ${fb.i_cin_rms.toFixed(2)} A, V_dc >= ${fb.v_cin_rating} V`, {
        params: [`I_m = ${fb.i_lm_dc.toFixed(2)} A`, `Delta_Vin = ${(fb.delta_vin_pp * 1000).toFixed(0)} mVpp`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: 'I_Cin_rms = I_m * sqrt(D*(1-D)); C_in >= I_m * D*(1-D) / (f_sw * Delta_Vin)',
        calc: `Min ${fb.c_in_min_uF.toFixed(2)} uF -> Rec ${fb.c_in_rec_uF} uF / ${fb.v_cin_rating} V`
      }),
      rowSpec('Preload Resistor & Zener Clamp', 'R_preload / P_pre', `${fb.r_preload_ohm.toFixed(0)} Ohm / ${fb.p_preload_mW.toFixed(1)} mW`, `~${inp.i_preload_mA} mA preload (or ${fb.v_sec} V Zener clamp)`, {
        params: [`V_out2 = ${fb.v_sec} V`, `I_preload = ${inp.i_preload_mA} mA`],
        formula: 'R_preload = V_out2 / I_preload; P_preload = I_preload^2 * R_preload',
        calc: `${fb.v_sec} V / ${inp.i_preload_mA} mA = ${fb.r_preload_ohm.toFixed(0)} Ohm (${fb.p_preload_mW.toFixed(1)} mW)`
      }),
      rowSpec('Secondary RC Snubber Network', 'R_snub / C_snub / P', `${fb.r_snub_ohm.toFixed(0)} Ohm / ${fb.c_snub_pF.toFixed(0)} pF / ${fb.p_snub_mW.toFixed(1)} mW`, `Tank f_tank=${fb.f_tank_MHz.toFixed(0)} MHz (L_lk=${fb.l_leakage_uH.toFixed(2)} uH) -> Pole ${fb.f_snub_kHz >= 1000 ? (fb.f_snub_kHz / 1000).toFixed(2) + ' MHz' : fb.f_snub_kHz.toFixed(1) + ' kHz'}`, {
        params: [`L_lk = ${fb.l_leakage_uH.toFixed(2)} uH`, `C_j = ${inp.c_diode_junc_pF} pF`, `R_snub = ${fb.r_snub_ohm} Ohm`, `C_snub = ${fb.c_snub_pF} pF`, `V_D = ${fb.v_d1_stress.toFixed(1)} V`],
        formula: 'f_tank = 1/(2*pi*sqrt(L_lk*C_j)); f_snub = 1/(2*pi*R_snub*C_snub); P_snub = C_snub * V_D^2 * f_sw',
        calc: `f_tank=${fb.f_tank_MHz.toFixed(1)} MHz | f_snub=${fb.f_snub_kHz >= 1000 ? (fb.f_snub_kHz / 1000).toFixed(2) + ' MHz' : fb.f_snub_kHz.toFixed(1) + ' kHz'} | P_snub=${fb.p_snub_mW.toFixed(1)} mW`
      }),
      rowSpec('Leakage Ramp Delay & Zener Clamp', 't_lk / V_Z / P_Z', `${fb.t_lk_ns.toFixed(0)} ns / ${fb.v_sec} V (${fb.i_zener_mA.toFixed(0)} mA)`, `Eff off-time ${fb.t_off_eff_ns.toFixed(0)} ns | Clamp P_Z ~ ${fb.p_zener_mW.toFixed(0)} mW`, {
        params: [`L_lk = ${fb.l_leakage_uH.toFixed(2)} uH`, `I_D1_pk = ${fb.i_d1_pk.toFixed(2)} A`, `V_sec(open) = ${fb.v_sec_actual.toFixed(2)} V`, `R_zener = ${fb.r_zener_ohm} Ohm`],
        formula: 't_lk = L_lk*I_D1_pk / (V_out2+V_f); P_zener = V_Z * max(0, V_open - V_Z) / R_zener',
        calc: `t_lk = ${fb.t_lk_ns.toFixed(0)} ns (eff t_off = ${fb.t_off_eff_ns.toFixed(0)} ns) | P_Z = ${fb.p_zener_mW.toFixed(0)} mW`
      }),
      rowSpec('Primary FB Divider & COT Ripple Injection', 'R_fb / Cr / Rr', `${fb.r_fb_top_kohm.toFixed(0)}k / ${fb.r_fb_bot_kohm > 0 ? fb.r_fb_bot_kohm.toFixed(2) + 'k' : 'Direct'} | ${fb.c_r_nF.toFixed(2)} nF / ${fb.r_r_kohm.toFixed(1)} kOhm`, `Target ${fb.v_inj_mv.toFixed(0)} mV @ Vin_min (${fb.v_rip_inj_max_mv.toFixed(0)} mV @ Vin_max) | C_ac ${fb.c_ac_nF} nF`, {
        params: [`V_out1 = ${fb.v_pri} V`, `V_ref = ${fb.v_ref_fb} V`, `R_top = ${fb.r_fb_top_kohm} kOhm`, `V_inj >= ${fb.v_inj_mv} mV`],
        formula: 'Cr = 15/(2*pi*R_par*f_sw); Rr = (Vin_min - V_out1)*t_on_max / (V_inj * Cr)',
        calc: `R_bot = ${fb.r_fb_bot_kohm > 0 ? fb.r_fb_bot_kohm.toFixed(2) + ' kOhm' : 'Direct'} | Cr = ${fb.c_r_nF.toFixed(2)} nF | Rr = ${fb.r_r_kohm.toFixed(1)} kOhm | Loaded V_out2 ~ ${fb.v_sec_loaded.toFixed(2)} V`
      }),
      rowSpec('Estimated Converter Loss & Efficiency', 'P_loss / eta', `${fb.p_loss_est.toFixed(2)} W / ${(fb.eff_calc * 100).toFixed(1)}%`, `FET ${fb.p_cond_fets.toFixed(2)} + Sw ${fb.p_sw_est.toFixed(2)} + D1 ${fb.p_diode_loss.toFixed(2)} + Cu ${fb.p_cu_loss.toFixed(2)} + Snub/Pre ${((fb.p_preload_mW + fb.p_snub_mW) / 1000).toFixed(2)} W`, {
        params: [`R_ds(on) = ${inp.rds_on_mohm} mOhm`, `V_f = ${fb.v_f} V`, `Cu = ${fb.p_cu_loss.toFixed(2)} W`, `Sw+Dead+Qrr = ${fb.p_sw_est.toFixed(2)} W`, `P_out = ${fb.p_out_total.toFixed(2)} W`],
        formula: 'P_loss = (I_Q1^2 + I_Q2^2)*R_ds + P_sw + P_dead + P_Qrr + V_f*I_out2 + P_Cu + P_snub + P_preload',
        calc: `Total loss ${fb.p_loss_est.toFixed(2)} W -> Est. Eff = ${(fb.eff_calc * 100).toFixed(1)}%`
      })
    ];

    const tabs = [
      {
        id: 'tab-fb-core',
        label: 'Coupled Inductor & Currents',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-fb-stress',
        label: 'Capacitors, Diode & Snubber',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(stressRows)
      },
      {
        id: 'tab-bom',
        label: 'Bill of Materials',
        headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Rating', 'Notes'],
        rowsHtml: suite.renderBomExpandableRows(bom)
      }
    ];

    const reportSections = [
      {
        heading: '1. Isolated Fly-Buck Specifications & Targets',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Input Voltage Range', `${inp.v_in_min} / ${inp.v_in_nom} / ${inp.v_in_max}`, 'VDC', 'Min / Nom / Max DC input rail'],
          ['Primary Buck Output (V_out1)', `${fb.v_pri} V @ ${inp.i_pri_out} A (${fb.p_pri.toFixed(1)} W)`, 'VDC / A', 'Non-isolated regulated primary feedback rail'],
          ['Isolated Secondary Output (V_out2)', `${fb.v_sec} V @ ${inp.i_sec_out} A (${fb.p_sec.toFixed(1)} W)`, 'VDC / A', 'Isolated secondary output via coupled winding'],
          ['Switching Frequency (f_sw)', String(inp.f_sw / 1000), 'kHz', 'Fixed FPWM switching frequency'],
          ['Target Ripple / Diode Vf', `${(inp.k_ripple * 100).toFixed(0)}% / ${fb.v_f} V`, '% / V', 'Magnetizing ripple target and D1 forward drop']
        ]
      },
      {
        heading: '2. Coupled Inductor, Duty Cycle & Primary Current Results',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: coreRows
      },
      {
        heading: '3. Capacitors, Diode, Preload & Snubber Results',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: stressRows
      },
      {
        heading: '4. Bill of Materials & Stress Summary',
        headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Rating', 'Notes'],
        rows: bom.map(b => [b.stage, b.component, b.calculated_stress, b.recommended_part, b.notes])
      }
    ];

    const calculations = [
      {
        heading: '2.1 Coupled Winding, Duty Cycle & Primary Peak Calculations',
        items: [
          {
            name: 'Coupled Winding Turns Ratio',
            formula: 'N2 / N1 = (V_out2 + V_f) / V_out1',
            substitution: `(${fb.v_sec} + ${fb.v_f}) / ${fb.v_pri} = ${fb.ns_np_ideal.toFixed(3)}`,
            result: `N2/N1 = ${fb.ns_np.toFixed(3)} (Open-loop V_out2 = ${fb.v_sec_actual.toFixed(2)} V)`
          },
          {
            name: 'Duty Cycle Envelope',
            formula: 'D_min = V_out1 / Vin_max; D_max = V_out1 / Vin_min',
            substitution: `${fb.v_pri}/${inp.v_in_max}; ${fb.v_pri}/${inp.v_in_min}`,
            result: `D = ${(fb.d_min * 100).toFixed(1)}% .. ${(fb.d_max * 100).toFixed(1)}%`
          },
          {
            name: 'Coupled Magnetizing Inductance & Ripple',
            formula: 'L_pri >= (Vin_max - V_out1) * D_min / (Delta_i * f_sw); Delta_i_m = (Vin_max - V_out1) * D_min / (L_pri * f_sw)',
            substitution: `(${inp.v_in_max} - ${fb.v_pri})*${fb.d_min.toFixed(3)} / (${fb.l_m_chosen_uH}uH * ${inp.f_sw})`,
            result: `Min ${fb.l_m_min_uH.toFixed(1)} uH -> Chosen ${fb.l_m_chosen_uH} uH (Delta i_m = ${fb.delta_i_lm_max.toFixed(3)} A)`
          },
          {
            name: 'Primary Positive & Negative Peak Currents',
            formula: 'I_pospk = I_out1 + (N2/N1)*I_out2 + dI_m/2; I_negpk = -(N2/N1)*I_out2*(2D/(1-D)) - dI_m/2 + I_out1',
            substitution: `I_out1=${inp.i_pri_out} A, N2/N1=${fb.ns_np.toFixed(3)}, I_out2=${inp.i_sec_out} A, D_max=${fb.d_max.toFixed(3)}`,
            result: `I_pri(pospk) = ${fb.i_pri_pospk.toFixed(3)} A | I_pri(negpk) = ${fb.i_pri_negpk.toFixed(3)} A`
          }
        ]
      },
      {
        heading: '2.2 Rectifier Diode, Capacitors, Preload & Snubber Calculations',
        items: [
          {
            name: 'Secondary Diode Reverse Voltage & Current',
            formula: 'V_D = V_out2 + (N2/N1)*(Vin_max - V_out1); I_D1_pk = 2*I_out2/(1-D_max)',
            substitution: `${fb.v_sec_actual.toFixed(2)} + ${fb.ns_np.toFixed(3)}*(${inp.v_in_max} - ${fb.v_pri})`,
            result: `V_D = ${fb.v_d1_stress.toFixed(1)} V (>= ${fb.v_diode_min_rating} V); I_D1_pk = ${fb.i_d1_pk.toFixed(2)} A`
          },
          {
            name: 'Primary Output Capacitor Bank & Piecewise RMS',
            formula: 'C_out1 >= dI/(f_sw*dV*K)*[(1-D)*(1+K)+K^2/12*(2-D)]; i_rms = sqrt(((y_ac^2+x_ac^2+x_ac*y_ac)/3)*D + ((x_ac^2+z_ac^2+x_ac*z_ac)/3)*(1-D))',
            substitution: `Transient C >= ${fb.c_pri_tran_uF.toFixed(1)} uF, ESR <= ${fb.esr_pri_max_mohm.toFixed(1)} mOhm`,
            result: `Rec ${fb.c_pri_rec_uF} uF (${fb.v_ripple_pri_actual_mVpp.toFixed(1)} mVpp), i_pri_cout_rms = ${fb.i_pri_cout_rms.toFixed(3)} A`
          },
          {
            name: 'Secondary Output Cap, Preload & Snubber',
            formula: 'C_out2 >= I_out2*D_max/(f_sw*dV_out2); P_snub = C_snub * V_D^2 * f_sw',
            substitution: `C_out2 >= ${fb.c_sec_min_uF.toFixed(1)} uF; C_snub=${fb.c_snub_pF} pF, V_D=${fb.v_d1_stress.toFixed(1)} V`,
            result: `C_out2 Rec ${fb.c_sec_rec_uF} uF (${fb.i_csec_rms.toFixed(3)} A RMS); Snub ${fb.p_snub_mW.toFixed(1)} mW`
          }
        ]
      },
      {
        heading: '2.3 Core Geometry, Winding Allocation & COT Ripple Injection',
        items: [
          {
            name: 'COT Ripple Injection Network (R_bot, C_r, R_r, C_ac)',
            formula: 'R_bot = R_top*V_ref/(V_pri-V_ref); C_r = ((V_in-V_pri)*D)/(f_sw*dV_inj*R_r)',
            substitution: `R_top=${fb.r_fb_top_kohm} kOhm, V_ref=${fb.v_ref_fb} V, dV_inj=${fb.v_inj_mv} mV`,
            result: `R_bot=${fb.r_fb_bot_kohm.toFixed(3)} kOhm; C_r=${fb.c_r_nF.toFixed(2)} nF; R_r=${fb.r_r_kohm} kOhm; C_ac=${fb.c_ac_nF.toFixed(2)} nF`
          },
          {
            name: 'Ferrite Core Selection, Turns & Air Gap',
            formula: 'N_pri >= L_m*I_lm,pk/(B_max*A_e); l_g = mu_0*A_e*N_pri^2/L_m',
            substitution: `${fb.mag.core.name} (A_e=${fb.mag.core.ae_mm2} mm^2, B_pk=${fb.mag.b_pk_mT} mT); B_max=${fb.mag.b_max_mT} mT`,
            result: `N_p:N_s = ${fb.mag.n_pri}:${fb.mag.n_sec}T; Gap=${fb.mag.l_gap_mm.toFixed(3)} mm; K_u=${(fb.mag.window_util * 100).toFixed(1)}%`
          },
          {
            name: 'Unified Loss Breakdown & Line-Sweep Efficiency',
            formula: 'P_loss(V_in) = P_cond + P_sw + P_dead + P_qrr + P_diode + P_cu + P_preload + P_snub',
            substitution: `P_cond=${fb.p_cond_fets.toFixed(3)} W, P_sw+dead+Qrr=${fb.p_sw_est.toFixed(3)} W, P_D1=${fb.p_diode_loss.toFixed(3)} W, P_cu=${fb.p_cu_loss.toFixed(3)} W`,
            result: `P_loss=${fb.p_loss_est.toFixed(3)} W; Eff=${(fb.eff_calc * 100).toFixed(2)}% at V_in,nom`
          }
        ]
      }
    ];

    const designRules = [
      'Use a Forced PWM (FPWM) synchronous buck regulator — diode-emulation or PFM modes block negative primary current and break secondary energy transfer.',
      'Hold maximum duty cycle D_max <= 50% at Vin(min) so adequate off-time (1 - D) remains and negative sink current I_pri(negpk) stays well inside the low-side current limit.',
      'Verify both +I_pri(pospk) <= min HS current limit (I_SC) and |I_pri(negpk)| <= |LS negative current limit| across the full Vin range.',
      'Choose a coupled inductor with saturation current above the maximum short-circuit current limit and < 2% leakage inductance for tight cross-regulation.',
      'Include a secondary preload resistor (~5 mA) or Zener clamp plus an RC snubber across D1 to limit light-load overshoot and leakage-capacitance ringing.'
    ];

    const wfFb = data.waveformOp;
    const dFb = wfFb.d;
    const fbD1Pts = [[0, 0], [dFb, 0]];
    const fbNpPts = [[0, wfFb.i_lm_val], [dFb, wfFb.i_pri_pospk]];
    for (let i = 0; i <= 16; i++) {
      const u = i / 16;
      const t = dFb + u * (1.0 - dFb);
      const shape = Math.sqrt(Math.sin(u * (Math.PI / 2)));
      const id1 = wfFb.i_d1_pk * shape;
      const i_lm_t = wfFb.i_pri_pospk - (wfFb.i_pri_pospk - wfFb.i_lm_val) * u;
      const il_pri_off = i_lm_t - (i_lm_t - wfFb.i_pri_negpk + (wfFb.i_pri_pospk - wfFb.i_lm_val) * (1 - u)) * shape;
      fbD1Pts.push([t, id1]);
      fbNpPts.push([t, il_pri_off]);
    }
    fbD1Pts.push([1.0, 0]);
    fbNpPts.push([1.0, wfFb.i_lm_val]);
    const fbPoster = {
      xLabel: `Fly-Buck Period @ Vin(nom) = ${inp.v_in_nom} V (D=${(dFb * 100).toFixed(1)}%)`,
      phases: [
        { t0: 0, t1: dFb, label: 't1 (Q1 ON)', color: 'rgba(29, 78, 216, 0.04)' },
        { t0: dFb, t1: 1.0, label: 't2 (Q2/D1 ON)', color: 'rgba(217, 119, 6, 0.04)' }
      ],
      channels: [
        { label: 'PWM Gate (Q1)', rangeText: `D = ${(dFb * 100).toFixed(1)}%`, color: '#b91c1c', yMin: 0, yMax: 1.15, pts: [[0, 1], [dFb, 1], [dFb, 0], [1, 0]] },
        { label: 'Q1 FET Voltage (V_DS)', rangeText: `0 -> ${inp.v_in_max.toFixed(0)} V`, color: '#b91c1c', yMin: 0, yMax: inp.v_in_max, pts: [[0, 0], [dFb, 0], [dFb, inp.v_in_max], [1, inp.v_in_max]] },
        { label: 'Q1 FET Current (I_Q1)', rangeText: `${wfFb.i_lm_val.toFixed(2)} -> ${wfFb.i_pri_pospk.toFixed(2)} A`, color: '#1d4ed8', zeroAxis: true, yMin: Math.min(0, wfFb.i_lm_val), yMax: wfFb.i_pri_pospk, pts: [[0, 0], [0, wfFb.i_lm_val], [dFb, wfFb.i_pri_pospk], [dFb, 0], [1, 0]] },
        { label: 'D1 Diode Voltage', rangeText: `-${fb.v_d1_stress.toFixed(1)} -> 0 V`, color: '#b91c1c', zeroAxis: true, yMin: -fb.v_d1_stress, yMax: 0.1 * fb.v_d1_stress, pts: [[0, -fb.v_d1_stress], [dFb, -fb.v_d1_stress], [dFb, 0], [1, 0]] },
        { label: 'D1 Diode Current', rangeText: `0 -> ${wfFb.i_d1_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: Math.max(0.2, wfFb.i_d1_pk), pts: fbD1Pts },
        { label: 'Np Primary Current', rangeText: `${wfFb.i_pri_negpk.toFixed(2)} -> ${wfFb.i_pri_pospk.toFixed(2)} A`, color: '#1d4ed8', zeroAxis: true, yMin: Math.min(0, wfFb.i_pri_negpk, wfFb.i_lm_val), yMax: wfFb.i_pri_pospk, pts: fbNpPts },
        { label: 'Ns Secondary Current', rangeText: `0 -> ${wfFb.i_d1_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: Math.max(0.2, wfFb.i_d1_pk), pts: fbD1Pts }
      ]
    };

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'fly-buck',
        primaryTabLabel: 'Peak Stress vs. Vin',
        secondaryTabLabel: 'Currents @ Vin(nom)',
        title: 'Primary Peak Currents (+ / -) & Duty vs. Vin',
        badge: `D = ${(fb.d_min * 100).toFixed(1)}% - ${(fb.d_max * 100).toFixed(1)}%`,
        peakTitle: `Switching Current Waveforms (I_m, I_pri, I_sec @ ${inp.v_in_nom} V)`,
        peakBadge: `D = ${(fb.d_nom * 100).toFixed(1)}% | L_pri = ${fb.l_m_chosen_uH} uH`,
        stressCurve: data.stressCurve,
        lossCurve: fb.lossCurve,
        waveformOp: data.waveformOp,
        posterWaveforms: fbPoster,
        minOp: data.minOp,
        maxOp: data.maxOp,
        vInNom: inp.v_in_nom,
        vInMin: inp.v_in_min,
        vInMax: inp.v_in_max,
        vPri: fb.v_pri,
        vSecActual: fb.v_sec_actual,
        vD1Stress: fb.v_d1_stress,
        iLmDc: fb.i_lm_dc,
        nsNp: fb.ns_np,
        iPriOut: inp.i_pri_out,
        iSecOut: inp.i_sec_out,
        iPriPosPkMax: fb.i_pri_pospk,
        iD1PkMax: fb.i_d1_pk,
        charts: [
          {
            key: 'stress',
            tabLabel: 'Stress & Duty vs. Vin',
            title: 'Primary Peak Currents (+ / -) & Duty vs. Vin',
            badge: `D = ${(fb.d_min * 100).toFixed(1)}% - ${(fb.d_max * 100).toFixed(1)}%`,
            renderer: 'renderFlyBuckStressChart'
          },
          {
            key: 'waveforms',
            tabLabel: `Currents @ ${inp.v_in_nom}V`,
            title: `Switching Current Waveforms (I_m, I_pri, I_sec @ ${inp.v_in_nom} V)`,
            badge: `D = ${(fb.d_nom * 100).toFixed(1)}% | L_pri = ${fb.l_m_chosen_uH} uH`,
            renderer: 'renderFlyBuckWaveformChart'
          },
          {
            key: 'cap-ac',
            tabLabel: `Cap AC @ ${inp.v_in_min}V`,
            title: `Worst-Case Capacitor AC & Sink Currents (@ Vin_min = ${inp.v_in_min} V)`,
            badge: `D_max = ${(fb.d_max * 100).toFixed(1)}% | I_C1 ${fb.i_pri_cout_rms.toFixed(2)}A / I_C2 ${fb.i_csec_rms.toFixed(2)}A`,
            renderer: 'renderFlyBuckCapCurrentChart'
          },
          {
            key: 'voltages',
            tabLabel: `Voltages @ ${inp.v_in_max}V`,
            title: `Switch Node, Winding & Diode Blocking Voltages (@ Vin_max = ${inp.v_in_max} V)`,
            badge: `V_sw = ${inp.v_in_max} V | V_D1 = ${fb.v_d1_stress.toFixed(1)} V`,
            renderer: 'renderFlyBuckVoltageChart'
          },
          {
            key: 'efficiency',
            tabLabel: 'Efficiency & Loss vs. Vin',
            title: `Estimated Efficiency & Total Loss across Line (${inp.v_in_min} - ${inp.v_in_max} V)`,
            badge: `Peak Eff ${Math.max(...fb.lossCurve.map(p => p.eff_pct)).toFixed(1)}% | Est ${fb.p_loss_est.toFixed(2)} W`,
            renderer: 'renderFlyBuckLossChart'
          },
          {
            key: 'poster-waveforms',
            tabLabel: 'Poster Waveforms (7-Trace)',
            title: `Fly-Buck Switching Waveforms (PWM, Q1, D1, Np & Ns @ ${inp.v_in_nom} V)`,
            badge: `V_in(max) ${inp.v_in_max}V | V_D1 ${fb.v_d1_stress.toFixed(1)}V | I_D1(pk) ${wfFb.i_d1_pk.toFixed(2)}A`,
            renderer: 'renderPosterWaveformsChart'
          }
        ]
      },
      tabs,
      bom,
      report: {
        title: `Fly-Buck Design Report: ${fb.v_sec}V Iso / ${fb.v_pri}V Pri (${fb.p_out_total.toFixed(1)}W)`,
        subtitle: `Isolated Synchronous Buck (Fly-Buck™) Converter (${inp.v_in_min}-${inp.v_in_max} VDC Input)`,
        summaryLine: `Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Pri: ${fb.v_pri}V @ ${inp.i_pri_out}A | Iso Sec: ${fb.v_sec}V @ ${inp.i_sec_out}A | L_pri=${fb.l_m_chosen_uH} uH, N2/N1=${fb.ns_np.toFixed(2)}`,
        filePrefix: `FlyBuck_Report_${fb.v_sec}V_${fb.p_out_total.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'fly-buck',
    number: '03',
    category: 'DC/DC Isolated',
    reference: 'FPWM Coupled-Inductor Buck',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 03',
    title: 'Fly-Buck™ Isolated Converter',
    shortTitle: 'Fly-Buck Isolated Converter',
    presetLabel: 'Load 24V->5V/3.3V Preset',
    emptyDescription: 'Populate the input range, primary buck rail, and isolated secondary rail on the left, or select Load 24V->5V/3.3V Preset to inspect a validated Fly-Buck baseline.',
    subtitle: 'FPWM synchronous buck with coupled secondary winding: turns-ratio synthesis, +I_pk/-I_negpk limit checks, piecewise cap RMS, preload & RC snubber.',
    cardSpecs: [
      { label: 'Input Range', value: '4.5 - 100 VDC (FPWM)' },
      { label: 'Outputs', value: 'Primary V_out1 + Isolated V_out2' },
      { label: 'Checks', value: '+I_pk / -I_negpk Limits & D <= 50%' },
      { label: 'Methodology', value: 'Coupled L_pri + Preload & Snubber' }
    ],
    inputPanels: [
      {
        title: '01 / Input & Dual-Output Specifications',
        badge: 'Fly-Buck',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_in_min', label: 'Vin(min)', unit: 'VDC', placeholder: '10' },
              { id: 'v_in_nom', label: 'Vin(nom)', unit: 'VDC', placeholder: '24' },
              { id: 'v_in_max', label: 'Vin(max)', unit: 'VDC', placeholder: '36' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_pri', label: 'Primary Rail (V_out1)', unit: 'VDC', placeholder: '5.0' },
              { id: 'i_pri_out', label: 'Primary Load (I_out1)', unit: 'A', placeholder: '0.5' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_sec', label: 'Isolated Out (V_out2)', unit: 'VDC', placeholder: '3.3' },
              { id: 'i_sec_out', label: 'Isolated Load (I_out2)', unit: 'A', placeholder: '0.5' }
            ]
          }
        ],
        preview(raw) {
          const vp = parseFloat(raw.v_pri);
          const ip = numOr(raw.i_pri_out, 0);
          const vs = parseFloat(raw.v_sec);
          const is = parseFloat(raw.i_sec_out);
          const vinMin = parseFloat(raw.v_in_min);
          if (vp > 0 && vs > 0 && is > 0) {
            const pTot = vp * ip + vs * is;
            const dStr = vinMin > vp ? ` | D_max = ${((vp / vinMin) * 100).toFixed(1)}%` : '';
            return `P_total = ${pTot.toFixed(1)} W${dStr}`;
          }
          return 'Enter V_out1, V_out2, and I_out2 to preview power and D_max';
        }
      },
      {
        title: '02 / Coupled Inductor, Switching & Limits',
        badge: 'L_pri & Limits',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'f_sw', unit: 'kHz', placeholder: '400' },
              { id: 'k_ripple', label: 'Ripple K_rip', placeholder: '0.40' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '88' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_f', label: 'Diode Drop (V_f)', unit: 'V', placeholder: '0.6' },
              { id: 'l_m_chosen_uH', label: 'Selected L_pri', unit: 'uH', placeholder: 'Auto (E12)' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'i_sc_limit', label: 'IC HS Limit (I_SC)', unit: 'A', placeholder: 'Optional' },
              { id: 'i_lneg_limit', label: 'IC Sink Limit |I_NEG|', unit: 'A', placeholder: 'Optional' }
            ]
          }
        ],
        advanced: {
          title: '03 / Turns Ratio, Transient Caps & Snubber Overrides',
          subtitle: 'N2/N1, C_out1/2, R_snub, C_snub',
          rows: [
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'ns_np_override', label: 'N2 / N1 Ratio', placeholder: 'Auto' },
                { id: 'rds_on_mohm', label: 'FET R_ds(on)', unit: 'mOhm', placeholder: '60' },
                { id: 'margin_v', label: 'Voltage Margin', unit: 'x', placeholder: '1.35' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_i_tran', label: 'Pri Step dI_tran', unit: 'A', placeholder: 'Auto (I_out1)' },
                { id: 'delta_v_tran_mv', label: 'Pri Droop dV_tran', unit: 'mV', placeholder: 'Auto (20 mV)' },
                { id: 'esr_pri_mohm', label: 'C_out1 ESR', unit: 'mOhm', placeholder: '5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'i_preload_mA', label: 'Preload Current', unit: 'mA', placeholder: '5' },
                { id: 'r_snub_ohm', label: 'Snubber R_snub', unit: 'Ohm', placeholder: '200' },
                { id: 'c_snub_pF', label: 'Snubber C_snub', unit: 'pF', placeholder: '100' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'leakage_pct', label: 'Leakage % of L_pri', unit: '%', placeholder: '1.0' },
                { id: 'c_diode_junc_pF', label: 'Diode C_j', unit: 'pF', placeholder: '5' },
                { id: 'delta_vsec_mv', label: 'Max V_out2 Ripple', unit: 'mVpp', placeholder: '1% Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'dcr_pri_mohm', label: 'Pri Winding DCR', unit: 'mOhm', placeholder: '40' },
                { id: 'dcr_sec_mohm', label: 'Sec Winding DCR', unit: 'mOhm', placeholder: '40' },
                { id: 'v_ref_fb', label: 'FB Ref (V_ref)', unit: 'V', placeholder: '1.0' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'r_fb_top_kohm', label: 'FB Top (R_top)', unit: 'kOhm', placeholder: '100' },
                { id: 'v_inj_mv', label: 'COT Injection V_inj', unit: 'mV', placeholder: '50' },
                { id: 'c_ac_nF', label: 'AC Coupling C_ac', unit: 'nF', placeholder: '100' }
              ]
            }
          ]
        }
      }
    ],
    exampleValues: {
      v_in_min: 10,
      v_in_nom: 24,
      v_in_max: 36,
      v_pri: 5.0,
      i_pri_out: 0.5,
      v_sec: 3.3,
      i_sec_out: 0.5,
      f_sw_khz: 400,
      k_ripple: 0.55,
      eff_pct: 88,
      v_f: 0.6,
      l_m_chosen_uH: 22
    },
    buildPayload,
    calculate,
    formatViewModel,
    summarizeDesign(raw, data) {
      const chips = [
        { label: `Vin: ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V` },
        { label: `Vout2: ${raw.v_sec || '--'}V @ ${raw.i_sec_out || '--'}A` },
        { label: `Vout1: ${raw.v_pri || '--'}V` }
      ];
      if (data?.FlyBuck) {
        chips.push({ label: `Lpri: ${data.FlyBuck.l_m_chosen_uH.toFixed(0)} uH` });
        chips.push({ label: `N2/N1: ${data.FlyBuck.ns_np.toFixed(2)}` });
      }
      return {
        v_out: raw.v_sec || '--',
        p_out: data?.FlyBuck ? data.FlyBuck.p_out_total.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      return `${raw.v_sec || '--'}V Iso Fly-Buck (${raw.v_in_nom || '--'}Vin)`;
    },
    draftSummaryText(raw) {
      return `${raw.v_in_min || '--'}-${raw.v_in_max || '--'}Vin -> ${raw.v_pri || '--'}V / ${raw.v_sec || '--'}V Iso`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
