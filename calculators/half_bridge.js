/**
 * calculators/half_bridge.js - Calculator #09:
 * Half-Bridge Isolated Converter (Center-Tapped & Full-Bridge Secondary, Diode & Sync SR)
 * Covers Split DC Bus Capacitors (C1/C2 @ Vin/2), Dual 180-deg Out-of-Phase Primary Switches
 * (D < 50%, V_Q1 = Vin with 0 / Vin/2 / Vin 3-level staircase, bipolar +/-Vin/2 on Np),
 * Center-Tap 50/50 Freewheel Current Splitting, 2*f_sw Output LC, Bipolar Core + AN108 Skin-Depth
 * Winding Design, Peak CMC & Isolated Type-2 Loop Compensation.
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function findStandardSenseMohm(max_mohm) {
    const e12 = [5, 6.8, 8.2, 10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
    const target = Math.max(5.0, max_mohm);
    let best = 5.0;
    for (let dec = 10; dec <= 10000; dec *= 10) {
      for (const v of e12) {
        const val = Number(((v / 10.0) * dec).toFixed(1));
        if (val <= target) best = val;
      }
    }
    return best;
  }

  function findStandardInductorSmall_uH(min_uH) {
    const stdVals = [0.47, 0.68, 1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 4.7, 5.6, 6.8, 8.2, 10, 12, 15, 18, 22, 27, 33, 47, 68, 82, 100, 120, 150, 180, 220, 330, 470, 680, 1000];
    for (const v of stdVals) {
      if (v >= min_uH * 0.98) return v;
    }
    return std.findStandardInductor_uH(min_uH);
  }

  function calculateControlLoop(ctx) {
    const {
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm,
      c_out_F, r_esr_mohm, opto_ctr = 2.0, opto_vf = 1.3,
      r_fb_top_kohm = 10.0, v_ref_comp = 1.25, r_pullup_kohm = 2.0,
      v_pullup = 5.0, v_opto_sup = 5.0, f_opto_pole_khz = 12.0, f_c_override_khz = 0.0
    } = ctx;

    const r_load = v_out / i_out;
    const r_esr = Math.max(1e-4, r_esr_mohm / 1000.0);
    // Peak CMC DC control-to-output gain for 2*f_sw Half-Bridge stage
    const k_gain = (nps * n_cs * r_load) / (Math.max(1e-3, r_cs_ohm) * 4.5);

    const f_p_filt_hz = 1.0 / (2.0 * Math.PI * (r_load + r_esr) * c_out_F);
    const f_z_esr_hz = 1.0 / (2.0 * Math.PI * r_esr * c_out_F);
    const f_eff = 2.0 * f_sw;
    const f_sam_hz = f_eff / 2.0;

    const f_opto_pole_hz = Math.max(1000.0, f_opto_pole_khz * 1000.0);
    const f_c_rec_hz = Math.max(800.0, Math.min(f_eff / 10.0, f_z_esr_hz * 0.45, f_opto_pole_hz * 1.1));
    const f_c_hz = f_c_override_khz > 0 ? f_c_override_khz * 1000.0 : Number(f_c_rec_hz.toFixed(0));

    function cMul(a, b) {
      return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
    }
    function cDiv(a, b) {
      const den = b[0] * b[0] + b[1] * b[1];
      return [(a[0] * b[0] + a[1] * b[1]) / den, (a[1] * b[0] - a[0] * b[1]) / den];
    }

    function evalPlant(fHz) {
      const w = 2.0 * Math.PI * fHz;
      const gf = cDiv([1.0, w * c_out_F * r_esr], [1.0, w * (r_load + r_esr) * c_out_F]);
      const ratio = fHz / Math.max(1000.0, f_sam_hz);
      const q_sam = 0.7;
      const g_sam = cDiv([1.0, 0.0], [1.0 - ratio * ratio, ratio / q_sam]);
      const tot = cMul([k_gain, 0.0], cMul(gf, g_sam));
      const mag = Math.hypot(tot[0], tot[1]);
      return {
        mag,
        magDb: 20.0 * Math.log10(Math.max(1e-6, mag)),
        phaseDeg: (Math.atan2(tot[1], tot[0]) * 180.0) / Math.PI
      };
    }

    const r_pullup_ohm = r_pullup_kohm * 1000.0;
    const plFc = evalPlant(f_c_hz);
    const f_zero_hz = Math.max(50.0, Math.min(f_p_filt_hz * 1.2, f_c_hz / 4.0));
    const f_pole_hz = Math.max(f_c_hz * 3.0, Math.min(f_z_esr_hz, f_eff * 0.45));

    const r_top_ohm = r_fb_top_kohm * 1000.0;
    const r_bot_kohm = v_out > v_ref_comp ? (r_fb_top_kohm * v_ref_comp) / (v_out - v_ref_comp) : 0.0;

    const r_opto_max_ohm = Math.max(100.0, ((v_opto_sup - opto_vf - v_ref_comp) / (v_pullup / r_pullup_ohm)) * opto_ctr);
    const r_opto_ohm = Math.min(r_opto_max_ohm * 0.85, Math.max(220.0, 0.4 * r_pullup_ohm));
    const g_opto_dc = (r_pullup_ohm / r_opto_ohm) * opto_ctr;
    const g_uncomp_fc = plFc.mag * (g_opto_dc / Math.hypot(1.0, f_c_hz / f_opto_pole_hz));

    const r_fb_kohm = Math.max(0.5, (r_fb_top_kohm / Math.max(0.05, g_uncomp_fc)) *
      Math.sqrt((1.0 + Math.pow(f_c_hz / f_pole_hz, 2)) / (1.0 + Math.pow(f_zero_hz / f_c_hz, 2))));
    const r_fb_ohm = r_fb_kohm * 1000.0;
    const c_zero_nF = (1.0 / (2.0 * Math.PI * r_fb_ohm * f_zero_hz)) * 1e9;
    const c_pole_pF = (1.0 / (2.0 * Math.PI * r_fb_ohm * f_pole_hz)) * 1e12;

    const evalCompAndOpto = fHz => {
      const w = 2.0 * Math.PI * fHz;
      const czF = c_zero_nF * 1e-9;
      const cpF = c_pole_pF * 1e-12;
      const eaMag = (1.0 / (w * r_top_ohm * czF)) * (Math.hypot(1.0, w * r_fb_ohm * czF) / Math.hypot(1.0, w * r_fb_ohm * cpF));
      const eaPhase = -90.0 + (Math.atan(w * r_fb_ohm * czF) - Math.atan(w * r_fb_ohm * cpF)) * (180.0 / Math.PI);
      const optoMag = g_opto_dc / Math.hypot(1.0, fHz / f_opto_pole_hz);
      const optoPhase = -Math.atan(fHz / f_opto_pole_hz) * (180.0 / Math.PI);
      return {
        compDb: 20.0 * Math.log10(Math.max(1e-6, eaMag * optoMag)),
        compPhaseDeg: eaPhase + optoPhase + 180.0
      };
    };

    const fMinBode = Math.max(20.0, Math.min(100.0, f_zero_hz / 5.0));
    const fMaxBode = Math.max(fMinBode * 100.0, f_eff * 1.25);
    const bodeCurve = [];
    for (let i = 0; i <= 48; i++) {
      const fHz = fMinBode * Math.pow(fMaxBode / fMinBode, i / 48);
      const pl = evalPlant(fHz);
      const cp = evalCompAndOpto(fHz);
      bodeCurve.push({
        f_hz: fHz,
        plant_db: pl.magDb,
        comp_db: cp.compDb,
        loop_db: pl.magDb + cp.compDb,
        loop_deg: pl.phaseDeg + cp.compPhaseDeg
      });
    }
    const atFc = evalCompAndOpto(f_c_hz);
    const phase_margin_deg = Math.max(10.0, Math.min(90.0, plFc.phaseDeg + atFc.compPhaseDeg));

    return {
      k_gain,
      f_p_filt_hz,
      f_z_esr_hz,
      f_sam_hz,
      f_opto_pole_hz,
      f_c_hz,
      f_zero_hz,
      f_pole_hz,
      r_top_kohm: r_fb_top_kohm,
      r_bot_kohm,
      r_opto_ohm,
      g_opto_db: 20.0 * Math.log10(Math.max(1e-4, g_opto_dc)),
      r_fb_kohm,
      c_zero_nF,
      c_pole_pF,
      phase_margin_deg,
      bodeCurve
    };
  }

  function buildPayload(raw) {
    if (!raw || raw.v_in_min == null || raw.v_in_nom == null || raw.v_in_max == null || raw.v_out == null || raw.i_out == null) {
      return null;
    }
    const v_in_min = numOr(raw.v_in_min, NaN);
    const v_in_nom = numOr(raw.v_in_nom, NaN);
    const v_in_max = numOr(raw.v_in_max, NaN);
    const v_out = numOr(raw.v_out, NaN);
    const i_out = numOr(raw.i_out, NaN);
    if (![v_in_min, v_in_nom, v_in_max, v_out, i_out].every(Number.isFinite)) {
      return null;
    }

    const sec_type = raw.sec_type === 'full_bridge' ? 'full_bridge' : 'center_tap';
    const rect_mode = raw.rect_mode === 'sr' ? 'sr' : 'diode';
    const cs_mode = raw.cs_mode === 'shunt' ? 'shunt' : 'ct';
    const isSr = rect_mode === 'sr';

    return {
      sec_type,
      rect_mode,
      cs_mode,
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      i_out_lim: numOr(raw.i_out_lim, Number((i_out * 1.15).toFixed(1))),
      f_sw: numOr(raw.f_sw_khz, 100.0) * 1000.0,
      d_max_target_pct: numOr(raw.d_max_target_pct, 44.0),
      eff_pct: numOr(raw.eff_pct, isSr ? 94.0 : 92.0),
      k_ind_pct: numOr(raw.k_ind_pct, 25.0),
      nps_override: numOr(raw.nps_override, 0.0),
      l_out_chosen_uH: numOr(raw.l_out_chosen_uH, 0.0),
      l_mag_uH: numOr(raw.l_mag_uH, 0.0),
      v_d_rect: numOr(raw.v_d_rect, isSr ? 0.1 : 0.65),
      sr_rds_mohm: numOr(raw.sr_rds_mohm, 4.2),
      sr_parallel: numOr(raw.sr_parallel, 1),
      sr_qg_nC: numOr(raw.sr_qg_nC, 24.0),
      q_main_rds_mohm: numOr(raw.q_main_rds_mohm, 95.0),
      q_main_qg_nC: numOr(raw.q_main_qg_nC, 28.0),
      q_main_coss_pF: numOr(raw.q_main_coss_pF, 110.0),
      t_rise_ns: numOr(raw.t_rise_ns, 18.0),
      t_fall_ns: numOr(raw.t_fall_ns, 15.0),
      l_out_dcr_mohm: numOr(raw.l_out_dcr_mohm, isSr ? 1.8 : 2.5),
      r_dc_pri_mohm: numOr(raw.r_dc_pri_mohm, 0.0),
      r_dc_sec_mohm: numOr(raw.r_dc_sec_mohm, 0.0),
      xfmr_p_core_W: numOr(raw.xfmr_p_core_W, 0.0),
      delta_vout_mv: numOr(raw.delta_vout_mv, isSr ? 60.0 : 100.0),
      r_esr_mohm: numOr(raw.r_esr_mohm, isSr ? 3.5 : 6.0),
      c_out_chosen_uF: numOr(raw.c_out_chosen_uF, 0.0),
      c_split_chosen_uF: numOr(raw.c_split_chosen_uF, 0.0),
      delta_i_step_pct: numOr(raw.delta_i_step_pct, 50.0),
      delta_v_os_mv: numOr(raw.delta_v_os_mv, Math.max(150.0, v_out * 30.0)),
      delta_vin_pct: numOr(raw.delta_vin_pct, 3.0),
      n_cs: numOr(raw.n_cs, 100.0),
      v_cs_limit: numOr(raw.v_cs_limit, cs_mode === 'ct' ? 0.50 : 0.45),
      r_cs_mohm: numOr(raw.r_cs_mohm, 0.0),
      slope_m: numOr(raw.slope_m, 0.75),
      v_drv: numOr(raw.v_drv, 12.0),
      opto_ctr: numOr(raw.opto_ctr, 2.0),
      r_top_kohm: numOr(raw.r_top_kohm, 10.0),
      f_opto_pole_khz: numOr(raw.f_opto_pole_khz, 12.0),
      f_c_comp_khz: numOr(raw.f_c_comp_khz, 0.0),
      core_ae_mm2: numOr(raw.core_ae_mm2, 0.0),
      core_ve_mm3: numOr(raw.core_ve_mm3, 0.0),
      b_max_T: numOr(raw.b_max_T, 0.0),
      k_u: numOr(raw.k_u, 0.0),
      margin_v_fet: numOr(raw.margin_v_fet, 1.35),
      margin_v_sec: numOr(raw.margin_v_sec, 1.35)
    };
  }

  function calculate(inp) {
    if (inp.v_in_min <= 0 || inp.v_in_nom < inp.v_in_min || inp.v_in_max < inp.v_in_nom) {
      throw new Error('Require 0 < Vin(min) <= Vin(nom) <= Vin(max).');
    }
    if (inp.v_out <= 0 || inp.i_out <= 0 || inp.f_sw <= 0) {
      throw new Error('V_out, I_out, and per-switch f_sw must be positive.');
    }
    if (inp.d_max_target_pct <= 5 || inp.d_max_target_pct >= 50) {
      throw new Error('Target per-switch D_max must stay strictly inside (5%, 50%) to prevent half-bridge shoot-through.');
    }

    const validation_flags = [];
    const isSr = inp.rect_mode === 'sr';
    const isFullBridge = inp.sec_type === 'full_bridge';
    const isCt = inp.cs_mode === 'ct';

    const { v_in_min, v_in_nom, v_in_max, v_out, i_out, i_out_lim, f_sw } = inp;
    const f_eff = 2.0 * f_sw; // Double output ripple frequency across L1 & Cout
    const p_out = v_out * i_out;
    const eff = Math.min(0.99, Math.max(0.50, inp.eff_pct / 100.0));
    const d_max_target = inp.d_max_target_pct / 100.0;

    // 1. Secondary Forward Drop, Turns Ratio Np/Ns & Per-Switch Duty D (< 50%)
    // Poster Half-Bridge Eq: D = (V_out + V_f) * (Np / Ns) / Vin -> Np/Ns = Vin_min * D_max / (V_out + V_f)
    // (Primary winding sees Vin / 2 across C1/C2 midpoint, with two pulses per period)
    const r_sr_eff = (inp.sr_rds_mohm / 1000.0) / Math.max(1, inp.sr_parallel);
    const v_rect_drop_single = isSr ? i_out * r_sr_eff : inp.v_d_rect;
    const v_sec_drop = (isFullBridge ? 2.0 : 1.0) * v_rect_drop_single;

    const nps_ideal = (v_in_min * d_max_target) / (v_out + v_sec_drop);
    const nps = inp.nps_override > 0 ? inp.nps_override : Math.max(0.25, Number(nps_ideal.toFixed(2)));

    const d_max_op = ((v_out + v_sec_drop) * nps) / v_in_min;
    const d_nom_op = ((v_out + v_sec_drop) * nps) / v_in_nom;
    const d_min_op = ((v_out + v_sec_drop) * nps) / v_in_max;

    if (d_max_op >= 0.50) {
      validation_flags.push({
        type: 'danger',
        title: 'Per-Switch Duty >= 50% — Half-Bridge Shoot-Through Risk',
        message: `At Vin(min)=${v_in_min} V with Np/Ns=${nps.toFixed(2)}:1, required per-switch D_max reaches ${(d_max_op * 100).toFixed(1)}% (>= 50%). Reduce Np/Ns turns ratio or raise Vin(min) so high-side Q2 and low-side Q1 never shoot through.`
      });
    } else if (d_max_op > 0.465) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Dead-Time Margin Near 50% Limit',
        message: `D_max reaches ${(d_max_op * 100).toFixed(1)}%, leaving only ${((0.5 - d_max_op) * 200).toFixed(1)}% cycle dead-time t2. Verify gate driver dead-time against Q1/Q2 turn-off delay.`
      });
    }
    const d_max_eff_wf = Math.min(0.495, d_max_op);

    // 2. Output Filter Inductor L1 & Output Capacitor at 2 * f_sw
    const delta_i_target = Math.max(0.1, i_out * (inp.k_ind_pct / 100.0));
    const v_freewheel = isSr ? v_out : (v_out + v_rect_drop_single);
    const l_out_min_H = (v_freewheel * Math.max(0.02, 0.5 - d_min_op)) / (delta_i_target * f_sw);
    const l_out_rec_uH = findStandardInductorSmall_uH(l_out_min_H * 1e6);
    const l_out_chosen_uH = inp.l_out_chosen_uH > 0 ? inp.l_out_chosen_uH : l_out_rec_uH;
    const l_out_H = l_out_chosen_uH * 1e-6;

    const delta_i_lo_max = (v_freewheel * Math.max(0.02, 0.5 - d_min_op)) / (l_out_H * f_sw);
    const delta_i_lo_min = (v_freewheel * Math.max(0.005, 0.5 - d_max_eff_wf)) / (l_out_H * f_sw);
    const i_lo_pk = i_out + delta_i_lo_min / 2.0; // Vin_min waveform peak
    const i_lo_val = Math.max(0.0, i_out - delta_i_lo_min / 2.0);
    const i_lo_pk_max = i_out + delta_i_lo_max / 2.0;
    const i_lo_pk_lim = i_out_lim + delta_i_lo_max / 2.0;
    const i_lo_rms = Math.sqrt(i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0);
    const p_lout_cu = i_lo_rms * i_lo_rms * (inp.l_out_dcr_mohm / 1000.0);

    // Output Capacitor (2 * f_sw ripple + load transient step)
    const delta_v_out = Math.max(0.005, inp.delta_vout_mv / 1000.0);
    const c_out_rip_F = delta_i_lo_max / (8.0 * f_eff * delta_v_out);
    const esr_out_max_mohm = (delta_v_out / Math.max(0.05, delta_i_lo_max)) * 1000.0;
    const delta_i_step = Math.max(0.2, i_out * (inp.delta_i_step_pct / 100.0));
    const delta_v_os = Math.max(0.02, inp.delta_v_os_mv / 1000.0);
    const c_out_tran_F = (l_out_H * delta_i_step * delta_i_step) / (Math.pow(v_out + delta_v_os, 2) - v_out * v_out);
    const c_out_min_F = Math.max(c_out_rip_F, c_out_tran_F);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : std.findStandardCap_uF(c_out_min_F * 1e6);
    const i_cout_rms = delta_i_lo_max / Math.sqrt(12.0);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.5);

    if (inp.r_esr_mohm > esr_out_max_mohm * 1.15) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Capacitor ESR Exceeds Ripple Target',
        message: `C_out ESR (${inp.r_esr_mohm} mOhm) > max allowed ${esr_out_max_mohm.toFixed(1)} mOhm for ${inp.delta_vout_mv} mV ripple. Parallel more polymer/ceramic capacitors.`
      });
    }

    // 3. Primary Switch Q1/Q2 & Secondary Rectifier D1/D2 Voltage Stress
    // Poster Half-Bridge Eq: V_Q1 = V_Q2 = Vin (3-level staircase 0 -> Vin/2 -> Vin -> Vin/2)
    const v_q1_vmin = v_in_min;
    const v_q1_vmax = v_in_max;
    const v_q1_max = v_q1_vmax;
    const v_q1_mid_vmax = 0.5 * v_in_max;
    const v_fet_rec = std.findStandardVoltageRating(v_q1_max, inp.margin_v_fet);

    // Poster Half-Bridge Eq: Center-Tap V_D1 = Vin * (Ns/Np) - Vf; Full-Bridge V_D = 0.5 * Vin * (Ns/Np) - Vf
    const v_rect_drop_piv = isSr ? 0.0 : inp.v_d_rect;
    const v_sec_winding_max = v_in_max / nps;
    const v_sec_winding_min = v_in_min / nps;
    const v_d1_piv = Math.max(0.5, (isFullBridge ? 0.5 : 1.0) * v_sec_winding_max - v_rect_drop_piv);
    const v_d1_vmin = Math.max(0.5, (isFullBridge ? 0.5 : 1.0) * v_sec_winding_min - v_rect_drop_piv);
    const v_sec_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_sec);

    // 4. Primary Magnetizing, Bipolar Core Selection & AN108 Skin Depth
    // Primary winding sees Vin / 2 amplitude each half-cycle
    const v_pri_amp_min = 0.5 * v_in_min;
    const i_pri_reflected_avg = i_out / nps;
    const i_mag_pp_tgt = Math.max(0.04, 0.08 * i_pri_reflected_avg);
    const l_mag_default_uH = (v_pri_amp_min * d_max_eff_wf) / (f_sw * i_mag_pp_tgt) * 1e6;
    const l_mag_uH = inp.l_mag_uH > 0 ? inp.l_mag_uH : Math.max(20.0, Number(l_mag_default_uH.toFixed(1)));
    const l_mag_H = l_mag_uH * 1e-6;

    const i_mag_pp = (v_pri_amp_min * d_max_eff_wf) / (f_sw * l_mag_H);
    const i_mag_pk = 0.5 * i_mag_pp; // Bipolar -I_mag_pk -> +I_mag_pk
    const i_pri_pk = (i_out + delta_i_lo_min / 2.0) / nps + i_mag_pk;
    const i_pri_val = Math.max(0.0, (i_out - delta_i_lo_min / 2.0) / nps - i_mag_pk);
    const i_pri_cl_pk = (i_out_lim + delta_i_lo_max / 2.0) / nps + i_mag_pk;

    // Single FET RMS = sqrt(D * ((Io/N)^2 + dI_pri^2 / 12)); Primary Np RMS = sqrt(2) * I_Q1(rms)
    const d_slope_pri = (delta_i_lo_min / nps) + i_mag_pp;
    const i_q1_rms = Math.sqrt(d_max_eff_wf * (i_pri_reflected_avg * i_pri_reflected_avg + (d_slope_pri * d_slope_pri) / 12.0));
    const i_pri_bus_rms = Math.sqrt(2.0) * i_q1_rms; // True bipolar AC RMS through primary Np

    // Secondary Currents (Center-Tap splits 50/50 during both dead times t2)
    const i_rect_avg = 0.5 * i_out;
    const i_rect_rms = isFullBridge
      ? Math.sqrt(0.5 * (i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0))
      : Math.sqrt(
          d_max_eff_wf * (i_out * i_out + (delta_i_lo_min * delta_i_lo_min) / 12.0) +
          Math.max(0.0, 1.0 - 2.0 * d_max_eff_wf) * (0.25 * i_out * i_out + (0.25 * delta_i_lo_min * delta_i_lo_min) / 12.0)
        );

    const n_sr_par = Math.max(1, Math.round(inp.sr_parallel));
    const r_sr_single_ohm = inp.sr_rds_mohm / 1000.0;
    const p_rect_cond = isSr
      ? (isFullBridge ? 4.0 : 2.0) * (i_rect_rms * i_rect_rms * (r_sr_single_ohm / n_sr_par))
      : (isFullBridge ? 2.0 : 1.0) * i_out * inp.v_d_rect;
    const p_rect_drv = isSr ? (isFullBridge ? 4.0 : 2.0) * n_sr_par * (inp.sr_qg_nC * 1e-9) * inp.v_drv * f_sw : 0.0;
    const p_rect_tot = p_rect_cond + p_rect_drv;

    // 5. Bipolar Transformer Core & AN108 Skin-Depth Design (Single Primary Np, bipolar +/-B_ac)
    const b_design_T = inp.b_max_T > 0 ? inp.b_max_T : 0.16;
    const mag = suite.designMagnetics({
      l_m_H: l_mag_H,
      i_rms_tot: i_pri_bus_rms + (isFullBridge ? i_rect_rms : Math.SQRT2 * i_rect_rms) / nps,
      i_pri_rms: i_pri_bus_rms,
      i_sec_rms: isFullBridge ? i_rect_rms : Math.SQRT2 * i_rect_rms,
      ns_np: 1.0 / nps,
      i_pk: i_mag_pk,
      f_sw,
      b_max_T: b_design_T,
      k_u: inp.k_u > 0 ? inp.k_u : 0.40,
      p_cu_budget_W: Math.max(0.5, p_out * 0.015),
      ae_mm2_override: inp.core_ae_mm2,
      ve_mm3_override: inp.core_ve_mm3,
      k_u_override: inp.k_u
    });
    // Ensure Faraday volt-second turns for (Vin/2)*D_max bipolar swing (+/-B_max)
    const n_pri_faraday = Math.max(2, Math.ceil((v_pri_amp_min * d_max_eff_wf) / (2.0 * b_design_T * f_sw * (mag.core.ae_mm2 * 1e-6))));
    mag.n_pri = Math.max(mag.n_pri, n_pri_faraday);
    mag.n_sec = Math.max(1, Math.round(mag.n_pri / nps));

    const b_ac_T = (v_pri_amp_min * d_max_eff_wf) / (2.0 * mag.n_pri * (mag.core.ae_mm2 * 1e-6) * f_sw);
    mag.b_max_mT = Number((b_ac_T * 1000.0).toFixed(1));
    // Skin depth in cm = 6.62 / sqrt(f_sw) per AN108 -> diameter <= 2*d for R_ac/R_dc = 1
    const skin_depth_cm = 6.62 / Math.sqrt(Math.max(1000.0, f_sw));
    const max_wire_dia_mm = 2.0 * skin_depth_cm * 10.0;
    const j_density_A_cm2 = mag.aw_pri_cm2 > 0 ? (i_pri_bus_rms / (mag.aw_pri_cm2 * Math.max(1, mag.n_pri / 10))) : 450.0;

    const w_tfe_g = mag.core.ve_mm3 * 4.8e-3;
    const p_xfmr_core_an108 = 8.64e-7 * Math.pow(f_sw, 1.834) * Math.pow(b_ac_T, 2.1122) * w_tfe_g * 1e-3;
    const p_xfmr_core_steinmetz = 0.25 * Math.pow(f_sw / 100e3, 1.45) * Math.pow(b_ac_T / 0.16, 2.2) * (mag.core.ve_mm3 / 5000.0);
    const p_xfmr_core = inp.xfmr_p_core_W > 0 ? inp.xfmr_p_core_W : Number(Math.max(0.02, 0.5 * (p_xfmr_core_an108 + p_xfmr_core_steinmetz)).toFixed(2));
    const r_dc_pri_ohm = inp.r_dc_pri_mohm > 0 ? inp.r_dc_pri_mohm / 1000.0 : mag.r_dc_pri_mohm / 1000.0;
    const r_dc_sec_ohm = inp.r_dc_sec_mohm > 0 ? inp.r_dc_sec_mohm / 1000.0 : mag.r_dc_sec_mohm / 1000.0;
    const p_xfmr_cu = (i_pri_bus_rms * i_pri_bus_rms * r_dc_pri_ohm) + ((isFullBridge ? 1.0 : 2.0) * i_rect_rms * i_rect_rms * r_dc_sec_ohm);
    const p_xfmr_tot = p_xfmr_core + p_xfmr_cu;

    // 6. Primary MOSFET Q1 & Q2 Loss + Gate Drive (switched voltage = Vin_nom)
    const t_vi_overlap_s = (inp.t_rise_ns + inp.t_fall_ns) * 1e-9;
    const p_q1_cond = i_q1_rms * i_q1_rms * (inp.q_main_rds_mohm / 1000.0);
    const p_q1_vi = 0.5 * v_in_nom * i_pri_reflected_avg * t_vi_overlap_s * f_sw;
    const p_q1_coss = 0.5 * (inp.q_main_coss_pF * 1e-12) * v_in_nom * v_in_nom * f_sw;
    const p_q_pri_tot = 2.0 * (p_q1_cond + p_q1_vi + p_q1_coss);
    const p_drv_pri = 2.0 * (inp.q_main_qg_nC * 1e-9) * inp.v_drv * f_sw;

    // 7. Peak CMC Current Sensing & Slope Compensation
    const n_cs = isCt ? Math.max(10.0, inp.n_cs) : 1.0;
    const r_cs_max_ohm = (inp.v_cs_limit * n_cs) / Math.max(0.1, i_pri_cl_pk);
    const r_cs_rec_mohm = findStandardSenseMohm(r_cs_max_ohm * 1000.0);
    const r_cs_used_ohm = inp.r_cs_mohm > 0 ? inp.r_cs_mohm / 1000.0 : r_cs_rec_mohm / 1000.0;
    const p_rcs = isCt
      ? Math.pow(i_pri_bus_rms / n_cs, 2) * r_cs_used_ohm
      : i_pri_bus_rms * i_pri_bus_rms * r_cs_used_ohm;
    const p_tcs_extra = isCt ? Math.pow(i_pri_bus_rms / n_cs, 2) * 5.0 : 0.0;
    const p_tcs_tot = p_rcs + p_tcs_extra;

    const dv_l_dt_V_us = (v_freewheel * r_cs_used_ohm) / (nps * (l_out_H * 1e6) * n_cs);
    const v_slope_needed_V = (d_max_eff_wf / (f_sw * 1e-6)) * inp.slope_m * Math.max(0.001, dv_l_dt_V_us);

    // 8. Split DC Bus Capacitors (C1, C2 @ Vin/2) + Optional Series DC Blocking Cap (C_blk)
    // Half of primary pulse flows through C1 & half through C2 -> dQ_split = 0.5 * I_pri_avg * (D / f_sw)
    const i_in_dc = p_out / (eff * v_in_min);
    const delta_v_mid_tgt = Math.max(0.2, 0.5 * v_in_min * (inp.delta_vin_pct / 100.0));
    const dQ_split = 0.5 * i_pri_reflected_avg * (d_max_eff_wf / f_sw);
    const c_split_min_F = dQ_split / delta_v_mid_tgt;
    const c_split_rec_uF = inp.c_split_chosen_uF > 0
      ? inp.c_split_chosen_uF
      : Math.max(4.7, std.findStandardCap_uF(c_split_min_F * 1e6));
    const dv_mid_actual_V = (dQ_split / (c_split_rec_uF * 1e-6));
    const i_csplit_rms = 0.5 * i_pri_bus_rms;
    const v_csplit_rating = std.findStandardVoltageRating(v_q1_mid_vmax, 1.35);
    const esr_split_max_mohm = (delta_v_mid_tgt / Math.max(0.1, 0.5 * i_pri_pk)) * 1000.0;

    // Optional Series DC Blocking Film Cap (<= 5% of Vin/2 droop over t_on)
    const c_blk_min_uF = ((i_pri_reflected_avg * (d_max_eff_wf / f_sw)) / Math.max(0.5, 0.05 * 0.5 * v_in_min)) * 1e6;
    const c_blk_rec_uF = Math.max(0.47, Number((c_blk_min_uF * 1.5).toFixed(2)));

    // 9. Total Stage Loss & Efficiency Curve
    const p_loss_full = p_lout_cu + p_rect_tot + p_xfmr_tot + p_q_pri_tot + p_drv_pri + p_tcs_tot;
    const eff_calc = p_out / (p_out + p_loss_full);

    const lossCurve = [];
    const d_slope_nom = (delta_i_lo_max / nps) + i_mag_pp;
    for (let i = 1; i <= 20; i++) {
      const frac = i / 20;
      const i_ld = Math.max(0.2, i_out * frac);
      const p_ld = v_out * i_ld;
      const l_cu = (i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0) * (inp.l_out_dcr_mohm / 1000.0);
      const q_rms = Math.sqrt(d_nom_op * (Math.pow(i_ld / nps, 2) + (d_slope_nom * d_slope_nom) / 12.0));
      const pri_bus_ld = Math.SQRT2 * q_rms;
      const q_loss = 2.0 * (q_rms * q_rms * (inp.q_main_rds_mohm / 1000.0) + 0.5 * v_in_nom * (i_ld / nps) * t_vi_overlap_s * f_sw + p_q1_coss);
      const rect_rms_ld = isFullBridge
        ? Math.sqrt(0.5 * (i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0))
        : Math.sqrt(d_nom_op * (i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0) + (1.0 - 2.0 * d_nom_op) * 0.25 * i_ld * i_ld);
      const rec_loss = isSr
        ? (isFullBridge ? 4 : 2) * (rect_rms_ld * rect_rms_ld * (r_sr_single_ohm / n_sr_par)) + p_rect_drv
        : (isFullBridge ? 2 : 1) * i_ld * inp.v_d_rect;
      const xf_loss = p_xfmr_core + pri_bus_ld * pri_bus_ld * r_dc_pri_ohm + (isFullBridge ? 1 : 2) * rect_rms_ld * rect_rms_ld * r_dc_sec_ohm;
      const cs_loss = isCt ? Math.pow(pri_bus_ld / n_cs, 2) * (r_cs_used_ohm + 5.0) : pri_bus_ld * pri_bus_ld * r_cs_used_ohm;
      const p_tot = l_cu + q_loss + rec_loss + xf_loss + p_drv_pri + cs_loss;
      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    // 10. Stress Curve vs Vin (V_Q1 = Vin, V_D1, Duty D)
    const stressCurve = [];
    for (let i = 0; i <= 24; i++) {
      const vin = v_in_min + ((v_in_max - v_in_min) * i) / 24;
      const dOp = Math.min(0.495, ((v_out + v_sec_drop) * nps) / vin);
      const vSec = vin / nps;
      const vD1 = Math.max(0.5, (isFullBridge ? 0.5 : 1.0) * vSec - v_rect_drop_piv);
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        v_q1_pk: Number(vin.toFixed(2)),
        v_d1_pk: Number(vD1.toFixed(2)),
        d_pct: Number((dOp * 100.0).toFixed(2))
      });
    }

    // 11. Control Loop (Opto Type-2 @ 2*f_sw)
    const comp = calculateControlLoop({
      v_out,
      i_out,
      f_sw,
      nps,
      n_cs,
      r_cs_ohm: r_cs_used_ohm,
      l_out_H,
      c_out_F: c_out_rec_uF * 1e-6,
      r_esr_mohm: inp.r_esr_mohm,
      opto_ctr: inp.opto_ctr,
      r_fb_top_kohm: inp.r_top_kohm,
      f_opto_pole_khz: inp.f_opto_pole_khz,
      f_c_override_khz: inp.f_c_comp_khz
    });

    if (comp.f_c_hz > f_eff / 8.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Loop Crossover f_c High Relative to 2*f_sw Sampling',
        message: `Crossover f_c = ${(comp.f_c_hz / 1000).toFixed(1)} kHz exceeds f_eff/8 = ${(f_eff / 8000).toFixed(1)} kHz. Reduce f_c for adequate phase margin.`
      });
    }

    const bom = [
      {
        stage: 'Primary',
        component: 'Half-Bridge FETs (Q1 Low-Side, Q2 High-Side)',
        calculated_stress: `V_Q1 = V_Q2 = ${v_q1_max.toFixed(0)} V (staircase 0/${(v_in_max * 0.5).toFixed(0)}/${v_q1_max.toFixed(0)}V) | I_rms = ${i_q1_rms.toFixed(2)} A`,
        recommended_part: `2x ${v_fet_rec} V N-Ch MOSFET (<= ${inp.q_main_rds_mohm} mOhm, Q_g ~ ${inp.q_main_qg_nC} nC)`,
        notes: `Half of Push-Pull 2*Vin stress! Total FET P_loss = ${p_q_pri_tot.toFixed(2)} W`
      },
      {
        stage: 'Primary',
        component: 'Split DC Bus Divider Caps (C1, C2 @ Vin/2)',
        calculated_stress: `V_C1 = V_C2 = ${v_q1_mid_vmax.toFixed(0)} V | I_Csplit(rms) = ${i_csplit_rms.toFixed(2)} A`,
        recommended_part: `2x ${c_split_rec_uF} uF / ${v_csplit_rating} V + 1x ${c_blk_rec_uF} uF Film C_blk`,
        notes: `Midpoint ripple ~ ${dv_mid_actual_V.toFixed(2)} Vpp | Series C_blk prevents flux staircase imbalance`
      },
      {
        stage: 'Transformer',
        component: `Bipolar XFMR (${mag.n_pri} : ${mag.n_sec}${isFullBridge ? '' : '+' + mag.n_sec}T)`,
        calculated_stress: `V_pri = ${(0.5 * v_in_max).toFixed(0)} V | +/-${b_ac_T.toFixed(2)} T | I_pri(rms) = ${i_pri_bus_rms.toFixed(2)} A`,
        recommended_part: `${mag.core.name} Ferrite Core (L_mag ~ ${l_mag_uH.toFixed(0)} uH, AWG #${mag.awg_pri}/#${mag.awg_sec})`,
        notes: `Max strand dia <= ${max_wire_dia_mm.toFixed(2)} mm (skin depth ${(skin_depth_cm * 10).toFixed(2)} mm) | Core+Cu = ${p_xfmr_tot.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: isSr
          ? (isFullBridge ? 'Full-Bridge Sync SR MOSFETs (4x)' : 'Center-Tap Sync SR MOSFETs (Q_F1, Q_F2)')
          : (isFullBridge ? 'Full-Bridge Rectifier Diodes (D1-D4)' : 'Center-Tap Dual Rectifiers (D1, D2)'),
        calculated_stress: `V_PIV = ${v_d1_piv.toFixed(1)} V, I_avg = ${i_rect_avg.toFixed(1)} A, I_rms = ${i_rect_rms.toFixed(1)} A`,
        recommended_part: isSr
          ? `${isFullBridge ? '4x' : '2x'} ${n_sr_par}p ${v_sec_rec} V SR FET (<= ${inp.sr_rds_mohm} mOhm)`
          : `${isFullBridge ? '4x' : '2x'} Schottky / Ultrafast (>= ${v_sec_rec} V, I_f >= ${Math.ceil(i_out)} A)`,
        notes: `${isFullBridge ? 'Full-bridge' : '50/50 dead-time freewheel split'}; Loss = ${p_rect_tot.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: `Output Inductor L1 @ ${(f_eff / 1000).toFixed(0)} kHz`,
        calculated_stress: `L >= ${(l_out_min_H * 1e6).toFixed(2)} uH, dI = ${delta_i_lo_max.toFixed(2)} A, I_rms = ${i_lo_rms.toFixed(1)} A`,
        recommended_part: `${l_out_chosen_uH.toFixed(2)} uH Power Inductor (I_sat >= ${Math.ceil(i_lo_pk_lim * 1.15)} A)`,
        notes: `2*f_sw ripple cuts inductance 2x; DCR loss = ${p_lout_cu.toFixed(2)} W @ ${inp.l_out_dcr_mohm} mOhm`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Capacitor Bank (C_out)',
        calculated_stress: `C >= ${(c_out_min_F * 1e6).toFixed(0)} uF, I_rms = ${i_cout_rms.toFixed(2)} A, ESR <= ${esr_out_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${c_out_rec_uF} uF / ${v_cout_rating} V Low-ESR Bank`,
        notes: `Sized at 2*f_sw = ${(f_eff / 1000).toFixed(0)} kHz & ${delta_i_step.toFixed(1)} A load step <= ${(delta_v_os * 1000).toFixed(0)} mV`
      },
      {
        stage: 'Control / CS',
        component: isCt ? `Current Sense XFMR (${n_cs}:1) + Burden` : 'Current Sense Shunt (R_cs)',
        calculated_stress: `I_pk(CL) = ${i_pri_cl_pk.toFixed(2)} A -> R_cs = ${(r_cs_used_ohm * (isCt ? 1 : 1000)).toFixed(isCt ? 2 : 0)} ${isCt ? 'Ohm' : 'mOhm'}`,
        recommended_part: isCt ? `${n_cs}:1 CT + ${(r_cs_used_ohm).toFixed(2)} Ohm Burden` : `${(r_cs_used_ohm * 1000).toFixed(0)} mOhm Low-ESL Shunt`,
        notes: `Opto Type-2 Comp: R_fb=${comp.r_fb_kohm.toFixed(1)}k, C_z=${comp.c_zero_nF.toFixed(1)}nF, C_p=${comp.c_pole_pF.toFixed(0)}pF (PM=${comp.phase_margin_deg.toFixed(0)} deg)`
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      HalfBridge: {
        isSr,
        isFullBridge,
        isCt,
        secLabel: isFullBridge ? 'Full-Bridge' : 'Center-Tap',
        rectLabel: isSr ? 'Sync SR' : 'Diode',
        csLabel: isCt ? `CT ${n_cs}:1` : 'Shunt',
        v_in_min,
        v_in_nom,
        v_in_max,
        v_out,
        i_out,
        i_out_lim,
        p_out,
        f_sw,
        f_eff,
        v_sec_drop,
        v_freewheel,
        nps_ideal,
        nps,
        d_min_op,
        d_nom_op,
        d_max_op,
        d_max_eff_wf,
        l_out_min_uH: l_out_min_H * 1e6,
        l_out_rec_uH,
        l_out_chosen_uH,
        delta_i_lo_max,
        delta_i_lo_min,
        i_lo_pk,
        i_lo_val,
        i_lo_pk_max,
        i_lo_pk_lim,
        i_lo_rms,
        p_lout_cu,
        delta_v_out,
        c_out_rip_uF: c_out_rip_F * 1e6,
        c_out_tran_uF: c_out_tran_F * 1e6,
        c_out_min_uF: c_out_min_F * 1e6,
        c_out_rec_uF,
        i_cout_rms,
        esr_out_max_mohm,
        v_cout_rating,
        v_q1_vmin,
        v_q1_vmax,
        v_q1_max,
        v_q1_mid_vmax,
        v_fet_rec,
        v_sec_winding_max,
        v_d1_piv,
        v_d1_vmin,
        v_sec_rec,
        l_mag_uH,
        i_mag_pp,
        i_mag_pk,
        i_pri_pk,
        i_pri_val,
        i_pri_cl_pk,
        i_q1_rms,
        i_pri_bus_rms,
        i_rect_avg,
        i_rect_rms,
        p_rect_cond,
        p_rect_drv,
        p_rect_tot,
        mag,
        b_ac_T,
        skin_depth_mm: skin_depth_cm * 10.0,
        max_wire_dia_mm,
        j_density_A_cm2,
        p_xfmr_core,
        r_dc_pri_ohm,
        r_dc_sec_ohm,
        p_xfmr_cu,
        p_xfmr_tot,
        p_q1_cond,
        p_q1_vi,
        p_q1_coss,
        p_q_pri_tot,
        p_drv_pri,
        n_cs,
        r_cs_max_ohm,
        r_cs_used_ohm,
        p_tcs_tot,
        dv_l_dt_V_us,
        v_slope_needed_V,
        i_in_dc,
        c_split_min_uF: c_split_min_F * 1e6,
        c_split_rec_uF,
        dv_mid_actual_V,
        i_csplit_rms,
        v_csplit_rating,
        esr_split_max_mohm,
        c_blk_min_uF,
        c_blk_rec_uF,
        p_loss_full,
        eff_calc,
        lossCurve,
        stressCurve,
        comp
      },
      bom
    };
  }

  function rowSpec(param, symbol, val, basis, detail) {
    const r = [param, symbol, val, basis];
    r.detail = detail;
    return r;
  }

  function formatViewModel(data) {
    const inp = data.inputs;
    const hb = data.HalfBridge;
    const bom = data.bom;
    const f_swK = hb.f_sw / 1000.0;
    const f_effK = hb.f_eff / 1000.0;

    const okBanner = {
      type: 'ok',
      title: `Half-Bridge Converter Valid (${hb.secLabel} ${hb.rectLabel} @ ${(hb.eff_calc * 100).toFixed(1)}% Est. Eff.)`,
      message: `Np/Ns = ${hb.nps.toFixed(2)}:1 | D = ${(hb.d_min_op * 100).toFixed(1)}-${(hb.d_max_op * 100).toFixed(1)}% (<50%) | V_Q1 = Vin = ${hb.v_q1_max.toFixed(0)} V (Rec >= ${hb.v_fet_rec} V) | Split C1/C2 = ${hb.c_split_rec_uF} uF | L1 @ ${f_effK.toFixed(0)} kHz.`
    };

    const metrics = [
      {
        title: 'XFMR & Per-Switch Duty',
        value: `${hb.nps.toFixed(2)} : 1`,
        unit: `${(hb.d_min_op * 100).toFixed(1)}-${(hb.d_max_op * 100).toFixed(1)}%`,
        subtext: `2*D = ${(hb.d_min_op * 200).toFixed(0)}-${(hb.d_max_op * 200).toFixed(0)}% | ${hb.mag.core.name} (+/-${hb.b_ac_T.toFixed(2)} T)`
      },
      {
        title: 'Q1 / Q2 Blocking (1x Vin)',
        value: `${hb.v_q1_max.toFixed(0)} V`,
        unit: `>= ${hb.v_fet_rec} V FET`,
        subtext: `3-Level 0 / Vin/2 / Vin | Split C1/C2 = 2x ${hb.c_split_rec_uF} uF/${hb.v_csplit_rating} V`
      },
      {
        title: hb.isFullBridge ? 'Full-Bridge Rectifiers' : (hb.isSr ? 'Center-Tap Sync SR' : 'Center-Tap Diodes (D1/D2)'),
        value: `${hb.v_d1_piv.toFixed(1)} V`,
        unit: `>= ${hb.v_sec_rec} V`,
        subtext: `I_avg ${hb.i_rect_avg.toFixed(1)} A | I_rms ${hb.i_rect_rms.toFixed(1)} A | Loss ${hb.p_rect_tot.toFixed(2)} W`
      },
      {
        title: `2*f_sw Filter (${f_effK.toFixed(0)} kHz) & Eff`,
        value: `${hb.l_out_chosen_uH.toFixed(2)} uH / ${hb.c_out_rec_uF} uF`,
        unit: `${(hb.eff_calc * 100).toFixed(1)}%`,
        subtext: `Loss ${hb.p_loss_full.toFixed(2)} W | f_c ${(hb.comp.f_c_hz / 1000).toFixed(1)} kHz (PM ${hb.comp.phase_margin_deg.toFixed(0)} deg)`
      }
    ];

    // Exact 7-Channel Poster Half-Bridge Waveforms (0..2 Ts) at Vin(min)
    const dWf = hb.d_max_eff_wf;
    const t2Frac = Math.max(0.01, 0.5 - dWf);
    const stepT = 0.004;
    const vMidPt = Number((0.5 * hb.v_in_min).toFixed(1));
    const vLo = hb.i_lo_val;
    const vPk = hb.i_lo_pk;
    const vMidLo = 0.5 * vLo;
    const vMidPk = 0.5 * vPk;
    const vRectDrop = hb.isSr ? 0.1 : inp.v_d_rect;

    const pwChannels = [
      {
        label: 'PWM (Q1 solid / Q2 on at 0.5 Ts)',
        rangeText: `D=${(dWf * 100).toFixed(0)}% | t2=${(t2Frac * 100).toFixed(0)}%`,
        color: '#b91c1c',
        yMin: -0.08,
        yMax: 1.15,
        pts: [[0, 1], [dWf, 1], [dWf + stepT, 0], [0.5, 0], [0.5 + stepT, 1], [0.5 + dWf, 1], [0.5 + dWf + stepT, 0], [1, 0]]
      },
      {
        label: 'Q1 FET Voltage (V_DS)',
        rangeText: `0 / ${vMidPt.toFixed(0)} / ${hb.v_in_min.toFixed(0)} V`,
        color: '#b91c1c',
        yMin: -hb.v_in_min * 0.06,
        yMax: hb.v_in_min * 1.12,
        pts: [
          [0, 0], [dWf, 0], [dWf + stepT, vMidPt], [0.5, vMidPt],
          [0.5 + stepT, hb.v_in_min], [0.5 + dWf, hb.v_in_min], [0.5 + dWf + stepT, vMidPt], [1 - stepT, vMidPt], [1, 0]
        ]
      },
      {
        label: 'Q1 FET Current (I_Q1)',
        rangeText: `${hb.i_pri_val.toFixed(2)} -> ${hb.i_pri_pk.toFixed(2)} A`,
        color: '#1d4ed8',
        zeroAxis: true,
        yMin: 0,
        yMax: Math.max(0.5, hb.i_pri_pk * 1.15),
        pts: [[0, 0], [stepT, hb.i_pri_val], [dWf, hb.i_pri_pk], [dWf + stepT, 0], [1, 0]]
      },
      {
        label: 'Np Primary Current (I_Np)',
        rangeText: `+/-${hb.i_pri_pk.toFixed(2)} A (AC Bipolar)`,
        color: '#1d4ed8',
        zeroAxis: true,
        yMin: -hb.i_pri_pk * 1.15,
        yMax: hb.i_pri_pk * 1.15,
        pts: [
          [0, 0], [stepT, hb.i_pri_val], [dWf, hb.i_pri_pk], [dWf + stepT, 0],
          [0.5, 0], [0.5 + stepT, -hb.i_pri_val], [0.5 + dWf, -hb.i_pri_pk], [0.5 + dWf + stepT, 0], [1, 0]
        ]
      },
      {
        label: hb.isFullBridge ? 'Ns Winding & Rectifier Current' : 'Ns Sec & D1 Diode Current',
        rangeText: hb.isFullBridge ? `0 -> ${vPk.toFixed(1)} A` : `100% -> 50% Split (${vPk.toFixed(1)} A)`,
        color: '#1d4ed8',
        zeroAxis: true,
        yMin: 0,
        yMax: Math.max(1.0, vPk * 1.15),
        pts: hb.isFullBridge
          ? [[0, 0], [stepT, vLo], [dWf, vPk], [dWf + stepT, 0], [1, 0]]
          : [
              [0, vMidLo], [stepT, vLo], [dWf, vPk], [dWf + stepT, vMidPk],
              [0.5, vMidLo], [0.5 + stepT, 0], [0.5 + dWf, 0], [0.5 + dWf + stepT, vMidLo], [1, vMidLo]
            ]
      },
      {
        label: 'D1 Diode Voltage (V_AK)',
        rangeText: `0 / -${hb.v_d1_vmin.toFixed(1)} V`,
        color: '#b91c1c',
        zeroAxis: true,
        yMin: -hb.v_d1_vmin * 1.15,
        yMax: Math.max(2.0, hb.v_d1_vmin * 0.18),
        pts: [
          [0, vRectDrop], [0.5, vRectDrop], [0.5 + stepT, -hb.v_d1_vmin],
          [0.5 + dWf, -hb.v_d1_vmin], [0.5 + dWf + stepT, vRectDrop], [1, vRectDrop]
        ]
      },
      {
        label: `L1 Inductor Current @ ${f_effK.toFixed(0)} kHz`,
        rangeText: `${vLo.toFixed(1)} <-> ${vPk.toFixed(1)} A`,
        color: '#1d4ed8',
        yMin: Math.max(0, vLo * 0.72),
        yMax: Math.max(1.0, vPk * 1.12),
        pts: [[0, vLo], [dWf, vPk], [0.5, vLo], [0.5 + dWf, vPk], [1, vLo]]
      }
    ];

    const chart = {
      kind: 'half-bridge',
      fetLabel: `Primary FET Q1/Q2 Stress V_Q1 = Vin`,
      stressCurve: hb.stressCurve,
      comp: hb.comp,
      lossCurve: hb.lossCurve,
      bodeCurve: hb.comp.bodeCurve,
      fcHz: hb.comp.f_c_hz,
      pmDeg: hb.comp.phase_margin_deg,
      waveform: {
        isHalfBridge: true,
        d: dWf,
        d_vmax: hb.d_min_op,
        v_in_min: hb.v_in_min,
        v_in_max: hb.v_in_max,
        v_mid: hb.v_q1_mid_vmax,
        v_q1_vmax: hb.v_q1_vmax,
        v_d1_vmax: hb.v_d1_piv,
        pkTag: 'Vin',
        deadTag: 'Dead Vin/2',
        fetLeg: 'Q1 Drain V_ds(t) (0 in t1, Vin/2 in t2, Vin during Q2)',
        recLeg: hb.isFullBridge ? 'Bridge Diode PIV 0.5*Vin*(Ns/Np) - Vf' : 'Rectifier D1 PIV Vin*(Ns/Np) - Vf',
        i_pri_val: hb.i_pri_val,
        i_pri_pk: hb.i_pri_pk,
        i_lo_val: hb.i_lo_val,
        i_lo_pk: hb.i_lo_pk,
        i_in_dc: hb.i_in_dc,
        isFullBridge: hb.isFullBridge
      },
      posterWaveforms: {
        phases: [
          { t0: 0, t1: dWf, color: 'rgba(29, 78, 216, 0.055)', label: 't1 (Q1)' },
          { t0: dWf, t1: 0.5, color: 'rgba(148, 163, 184, 0.07)', label: 't2 (50/50)' },
          { t0: 0.5, t1: 0.5 + dWf, color: 'rgba(220, 38, 38, 0.045)', label: 'Q2 ON' },
          { t0: 0.5 + dWf, t1: 1.0, color: 'rgba(148, 163, 184, 0.07)', label: 't2' }
        ],
        channels: pwChannels,
        xLabel: `Half-Bridge Switching Waveforms @ Vin(min)=${hb.v_in_min} V (Per-Switch f_sw = ${f_swK.toFixed(0)} kHz | Output = ${f_effK.toFixed(0)} kHz)`
      },
      charts: [
        { key: 'poster-waveforms', tabLabel: 'Poster Waveforms (7-Ch)', title: 'Half-Bridge Poster Waveforms (PWM, V_Q1 3-Level, I_Q1, I_Np, I_D1 50/50, V_D1, I_L1)', badge: `${hb.secLabel} ${hb.rectLabel}`, renderer: 'renderPosterWaveformsChart' },
        { key: 'stress', tabLabel: 'Stress vs Vin', title: 'Half-Bridge Switch & Diode Stress Envelope vs DC Bus Voltage', badge: 'V_Q1 = Vin | D < 50%', renderer: 'renderPushPullStressChart' },
        { key: 'currents', tabLabel: 'Switch & L1 Currents', title: 'Primary FET Q1/Q2, Output L1 & Secondary Winding Currents', badge: `d = ${(hb.d_max_op * 100).toFixed(1)}%`, renderer: 'renderPushPullCurrentChart' },
        { key: 'voltages', tabLabel: 'V_DS (Vin) & D1 PIV', title: '3-Level Q1 V_DS (0 / Vin/2 / Vin) & Secondary Rectifier Blocking @ Vin(max)', badge: `V_Q1 = ${hb.v_q1_max.toFixed(0)} V`, renderer: 'renderPushPullVoltageChart' },
        { key: 'caps', tabLabel: 'C1/C2 Split & C_out Ripple', title: 'Split Divider Cap (C1/C2 +/-0.5*I_pri) & Output Cap (2*f_sw) Ripple', badge: `C1=C2=${hb.c_split_rec_uF} uF`, renderer: 'renderPushPullCapChart' },
        { key: 'loss', tabLabel: 'Efficiency & Loss Curve', title: 'Half-Bridge Efficiency & Loss Across Load Current', badge: `${(hb.eff_calc * 100).toFixed(1)}% Peak`, renderer: 'renderFlybackLossChart' },
        { key: 'bode', tabLabel: 'Loop Bode Plot', title: 'Peak CMC Plant + Isolated Optocoupler Type-2 Loop Bode Plot', badge: `f_c = ${(hb.comp.f_c_hz / 1000).toFixed(1)} kHz`, renderer: 'renderFlybackBodeChart' }
      ]
    };

    const coreRows = [
      rowSpec('Turns Ratio & Per-Switch Duty (< 50%)', 'Np/Ns & D', `${hb.nps.toFixed(2)}:1 | ${(hb.d_min_op * 100).toFixed(1)}-${(hb.d_max_op * 100).toFixed(1)}%`, `Dead time t2 = ${(t2Frac * 100).toFixed(1)}..${((0.5 - hb.d_min_op) * 100).toFixed(1)}% Ts | f_eff = ${f_effK.toFixed(0)} kHz`, {
        params: [`Vin(min) = ${inp.v_in_min} V`, `Vin(max) = ${inp.v_in_max} V`, `V_out = ${hb.v_out} V`, `V_drop = ${hb.v_sec_drop.toFixed(2)} V`, `Np/Ns = ${hb.nps.toFixed(2)}`],
        formula: 'D = (V_out + V_drop) * (Np / Ns) / Vin (strictly D < 0.50; primary sees Vin / 2)',
        calc: `Ideal Np/Ns = ${hb.nps_ideal.toFixed(2)} -> ${hb.nps.toFixed(2)}:1 | D_max = ${(hb.d_max_op * 100).toFixed(1)}%`
      }),
      rowSpec('Primary Switch Voltage Stress (Q1, Q2)', 'V_Q1 = Vin', `${hb.v_q1_max.toFixed(1)} V`, `3-level V_DS: 0 V (t1) -> ${(0.5 * hb.v_in_max).toFixed(0)} V (t2) -> ${hb.v_in_max.toFixed(0)} V (Q2 ON) | FET >= ${hb.v_fet_rec} V`, {
        params: [`Vin(min) = ${inp.v_in_min} V`, `Vin(max) = ${inp.v_in_max} V`, `Margin = ${inp.margin_v_fet}x`],
        formula: 'V_Q1(pk) = Vin (split cap C1/C2 midpoint holds Vin / 2 in dead-time, half Push-Pull stress)',
        calc: `@Vin(min)=${hb.v_q1_vmin.toFixed(1)}V | @Vin(max)=${hb.v_q1_vmax.toFixed(1)}V -> Rec >= ${hb.v_fet_rec} V`
      }),
      rowSpec('Primary Switch & Bipolar Np Winding Currents', 'I_Q1 / I_Np(rms)', `${hb.i_pri_pk.toFixed(2)} A pk | ${hb.i_q1_rms.toFixed(2)} / ${hb.i_pri_bus_rms.toFixed(2)} A`, `I_mag +/-${hb.i_mag_pk.toFixed(2)} A (L_m=${hb.l_mag_uH.toFixed(1)} uH)`, {
        params: [`I_out = ${hb.i_out} A`, `I_lim = ${hb.i_out_lim} A`, `L_mag = ${hb.l_mag_uH.toFixed(1)} uH`, `Np/Ns = ${hb.nps.toFixed(2)}`, `I_pk(CL) = ${hb.i_pri_cl_pk.toFixed(2)} A`],
        formula: 'I_Q1(rms) = sqrt(D * ((Io/N)^2 + dI_pri^2 / 12)); I_Np(rms) = sqrt(2) * I_Q1(rms)',
        calc: `Q1/Q2 each ${hb.i_q1_rms.toFixed(2)} A RMS | Bipolar Np RMS = ${hb.i_pri_bus_rms.toFixed(2)} A`
      }),
      rowSpec(`Output Inductor L1 @ ${f_effK.toFixed(0)} kHz (2*f_sw)`, 'L1 / dI', `${hb.l_out_chosen_uH.toFixed(2)} uH (${hb.delta_i_lo_max.toFixed(2)} A)`, `Min >= ${hb.l_out_min_uH.toFixed(2)} uH | I_rms = ${hb.i_lo_rms.toFixed(1)} A | P_cu = ${hb.p_lout_cu.toFixed(2)} W`, {
        params: [`V_out = ${hb.v_out} V`, `L1 = ${hb.l_out_chosen_uH.toFixed(2)} uH`, `dI/Io = ${inp.k_ind_pct}%`, `f_sw = ${f_swK.toFixed(0)} kHz`, `DCR = ${inp.l_out_dcr_mohm} mOhm`, `0.5 - D_min = ${(0.5 - hb.d_min_op).toFixed(3)}`],
        formula: 'L1 = ((V_out + V_f) * (0.5 - D_min)) / (dI * f_sw)',
        calc: `Min ${hb.l_out_min_uH.toFixed(2)} uH -> Chosen ${hb.l_out_chosen_uH.toFixed(2)} uH (I_sat >= ${(hb.i_lo_pk_lim * 1.15).toFixed(1)} A)`
      }),
      rowSpec('Transformer Core, Bipolar Flux & Skin Depth', 'T1 / B_ac / d_skin', `${hb.mag.core.name} (${hb.b_ac_T.toFixed(2)} T)`, `${hb.mag.n_pri}:${hb.mag.n_sec}${hb.isFullBridge ? '' : '+' + hb.mag.n_sec}T | 2*d <= ${hb.max_wire_dia_mm.toFixed(2)} mm | Cu ${hb.p_xfmr_cu.toFixed(2)}W + Core ${hb.p_xfmr_core.toFixed(2)}W`, {
        params: [`Ae = ${hb.mag.core.ae_mm2} mm^2`, `Ve = ${hb.mag.core.ve_mm3} mm^3`, `R_pri = ${(hb.r_dc_pri_ohm * 1000).toFixed(1)} mOhm`, `P_core = ${hb.p_xfmr_core.toFixed(2)} W`, `B_max = ${(hb.mag.b_max_mT / 1000).toFixed(2)} T`, `K_u = ${(hb.mag.k_u_used || 0.4).toFixed(2)}`],
        formula: 'Np >= (Vin/2 * D_max) / (2 * B_ac * Ae * f_sw); d_skin = 6.62 / sqrt(f_sw)',
        calc: `Total XFMR loss = ${hb.p_xfmr_tot.toFixed(2)} W | d_skin = ${hb.skin_depth_mm.toFixed(3)} mm (max solid wire ${hb.max_wire_dia_mm.toFixed(2)} mm)`
      })
    ];

    const stressRows = [
      rowSpec(hb.isFullBridge ? 'Full-Bridge Rectifiers (D1-D4)' : 'Center-Tap Rectifiers (D1, D2)', 'V_PIV / I_avg / I_rms', `${hb.v_d1_piv.toFixed(1)} V / ${hb.i_rect_avg.toFixed(1)} A`, `Leg RMS ${hb.i_rect_rms.toFixed(1)} A | Loss ${hb.p_rect_tot.toFixed(2)} W | Rec >= ${hb.v_sec_rec} V`, {
        params: [`Vin_max/N = ${hb.v_sec_winding_max.toFixed(1)} V`, ...(hb.isSr ? [`SR R_ds = ${inp.sr_rds_mohm} mOhm`, `SR Qty = ${inp.sr_parallel}`] : [`V_drop = ${inp.v_d_rect} V`]), `Margin_sec = ${inp.margin_v_sec}x`, `Mode: ${hb.isFullBridge ? 'Full-Bridge' : 'Center-Tap'}`],
        formula: hb.isFullBridge ? 'V_D = 0.5*Vin*(Ns/Np) - Vf; I_avg(leg) = 0.5*I_out' : 'V_D1 = Vin*(Ns/Np) - Vf; I_D1(avg) = 0.5*I_out (50/50 split during dead times)',
        calc: `PIV @ Vin(max)=${hb.v_d1_piv.toFixed(1)}V (@Vin_min=${hb.v_d1_vmin.toFixed(1)}V) | Total Loss=${hb.p_rect_tot.toFixed(2)} W`
      }),
      rowSpec('Split DC Bus Caps (C1, C2) & Series Blocking C_blk', 'C1, C2 / C_blk', `2x ${hb.c_split_rec_uF} uF / ${hb.c_blk_rec_uF} uF`, `V_mid = ${(0.5 * hb.v_in_nom).toFixed(0)} V (+/-${hb.dv_mid_actual_V.toFixed(2)} V) | I_rms = ${hb.i_csplit_rms.toFixed(2)} A | >= ${hb.v_csplit_rating} V`, {
        params: [`C1/C2 = ${hb.c_split_rec_uF} uF`, `Vin(max) = ${inp.v_in_max} V`, `dV_in = ${inp.delta_vin_pct}%`, `C_split(min) = ${hb.c_split_min_uF.toFixed(1)} uF`],
        formula: 'C_split >= 0.5 * (I_o / N) * D_max / (f_sw * dV_mid); I_C1(rms) = 0.5 * I_Np(rms)',
        calc: `Each split cap >= ${hb.c_split_min_uF.toFixed(1)} uF -> ${hb.c_split_rec_uF} uF / ${hb.v_csplit_rating} V | Series MKP C_blk >= ${hb.c_blk_min_uF.toFixed(2)} uF`
      }),
      rowSpec('Output Filter Capacitor Bank @ 2*f_sw', 'C_out / I_Cout_rms', `${hb.c_out_rec_uF} uF (${hb.i_cout_rms.toFixed(2)} A RMS)`, `ESR_out <= ${hb.esr_out_max_mohm.toFixed(1)} mOhm | dV_out <= ${inp.delta_vout_mv} mV | >= ${hb.v_cout_rating} V`, {
        params: [`C_out = ${hb.c_out_rec_uF} uF`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `dV_out = ${inp.delta_vout_mv} mV`, `dI_step = ${inp.delta_i_step_pct}%`, `dV_os = ${inp.delta_v_os_mv.toFixed(0)} mV`],
        formula: 'C_rip = dI / (16 * f_sw * dV_out); C_tran = L1 * dI_step^2 / ((V_out + dV_os)^2 - V_out^2)',
        calc: `C_rip=${hb.c_out_rip_uF.toFixed(0)} uF, C_tran=${hb.c_out_tran_uF.toFixed(0)} uF -> ${hb.c_out_rec_uF} uF / ${hb.v_cout_rating} V`
      }),
      rowSpec(hb.isCt ? `Current Sense XFMR (${hb.n_cs}:1) & Slope` : 'Current Sense Shunt & Slope', 'R_cs / P_cs / m', `${(hb.r_cs_used_ohm * (hb.isCt ? 1 : 1000)).toFixed(hb.isCt ? 2 : 0)} ${hb.isCt ? 'Ohm' : 'mOhm'} / ${(hb.p_tcs_tot * 1000).toFixed(0)} mW`, `I_pk(CL) = ${hb.i_pri_cl_pk.toFixed(2)} A | Slope ${(hb.v_slope_needed_V * 1000).toFixed(0)} mV (m=${inp.slope_m})`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `R_cs = ${(hb.r_cs_used_ohm * 1000).toFixed(0)} mOhm`, `N_cs = ${hb.n_cs}:1`, `Slope m = ${inp.slope_m}`, `dV_L/dt = ${(hb.dv_l_dt_V_us * 1000).toFixed(1)} mV/us`],
        formula: 'R_cs = V_cs * N_cs / I_pri(CL); V_slope = m * (D/f_sw) * (V_out * R_cs / (N * L1 * N_cs))',
        calc: `R_max = ${hb.r_cs_max_ohm.toFixed(3)} Ohm -> Used ${hb.r_cs_used_ohm.toFixed(3)} Ohm | V_slope = ${(hb.v_slope_needed_V * 1000).toFixed(0)} mV`
      }),
      rowSpec('Power Stage Efficiency Breakdown', 'P_loss / eta', `${hb.p_loss_full.toFixed(2)} W / ${(hb.eff_calc * 100).toFixed(1)}%`, `Rect ${hb.p_rect_tot.toFixed(2)} + Q1/Q2 ${(hb.p_q_pri_tot + hb.p_drv_pri).toFixed(2)} + XFMR ${hb.p_xfmr_tot.toFixed(2)} + L1 ${hb.p_lout_cu.toFixed(2)} W`, {
        params: [`R_ds(on) = ${inp.q_main_rds_mohm} mOhm`, `C_oss(0) = ${inp.q_main_coss_pF} pF`, `t_r = ${inp.t_rise_ns} ns`, `t_f = ${inp.t_fall_ns} ns`, `Q_g = ${inp.q_main_qg_nC} nC`, `V_drv = ${inp.v_drv} V`],
        formula: 'eta = P_out / (P_out + P_rect + P_Q1/Q2 + P_drv + P_xfmr + P_L1 + P_cs)',
        calc: `Total Loss = ${hb.p_loss_full.toFixed(2)} W -> Est. Full-Load Eff = ${(hb.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec('Optocoupler Type-2 Compensation', 'f_c / R_fb / C_z / C_p', `${(hb.comp.f_c_hz / 1000).toFixed(1)} kHz | ${hb.comp.r_fb_kohm.toFixed(1)}k / ${hb.comp.c_zero_nF.toFixed(1)}nF`, `PM = ${hb.comp.phase_margin_deg.toFixed(1)} deg | f_sam = ${(hb.comp.f_sam_hz / 1000).toFixed(0)} kHz`, {
        params: [`f_c = ${(hb.comp.f_c_hz / 1000).toFixed(1)} kHz`, `R_top = ${hb.comp.r_top_kohm} k`, `Opto CTR = ${inp.opto_ctr}`, `f_opto = ${inp.f_opto_pole_khz} kHz`, `G_opto = ${hb.comp.g_opto_db.toFixed(1)} dB`],
        formula: 'f_c <= 2*f_sw / 10; CMC double pole at f_sam = f_sw',
        calc: `R_fb=${hb.comp.r_fb_kohm.toFixed(1)}k, C_z=${hb.comp.c_zero_nF.toFixed(1)}nF, C_p=${hb.comp.c_pole_pF.toFixed(0)}pF -> PM=${hb.comp.phase_margin_deg.toFixed(1)} deg`
      })
    ];

    const tabs = [
      {
        id: 'tab-hb-core',
        label: 'Turns, Duty (<50%) & Magnetics',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-hb-stress',
        label: 'Split Caps, Rectifiers & Loop',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(stressRows)
      },
      {
        id: 'tab-hb-bom',
        label: 'Bill of Materials',
        headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Part', 'Notes'],
        rowsHtml: suite.renderBomExpandableRows(bom)
      }
    ];

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    const calculations = [
      {
        heading: '2.1 Per-Switch Duty (< 50%), Primary Vin FET Stress & Secondary PIV',
        items: [
          {
            name: 'Half-Bridge Turns Ratio & Duty Cycle',
            formula: 'D = (V_out + V_drop) * (Np / Ns) / Vin (strictly D < 0.50; primary sees Vin / 2)',
            substitution: `Vin=${inp.v_in_min}..${inp.v_in_max}V, V_out+V_drop=${(hb.v_out + hb.v_sec_drop).toFixed(2)}V, Np/Ns=${hb.nps.toFixed(2)}:1`,
            result: `D = ${(hb.d_min_op * 100).toFixed(1)}%..${(hb.d_max_op * 100).toFixed(1)}% | Effective 2*D = ${(hb.d_min_op * 200).toFixed(1)}%..${(hb.d_max_op * 200).toFixed(1)}%`
          },
          {
            name: 'MOSFET Q1/Q2 1x Vin Stress & Rectifier PIV',
            formula: hb.isFullBridge ? 'V_Q1 = Vin; V_D = 0.5*Vin*(Ns/Np) - Vf' : 'V_Q1 = Vin; V_D1 = Vin*(Ns/Np) - Vf',
            substitution: `Vin(max)=${inp.v_in_max}V, Np/Ns=${hb.nps.toFixed(2)}`,
            result: `V_Q1(max)=${hb.v_q1_max.toFixed(1)}V (Rec >= ${hb.v_fet_rec}V) | V_D1=${hb.v_d1_piv.toFixed(1)}V (Rec >= ${hb.v_sec_rec}V)`
          }
        ]
      },
      {
        heading: '2.2 Split DC Bus Caps (C1/C2), 2*f_sw Output Filter & Core Magnetics',
        items: [
          {
            name: 'Split Divider Caps C1/C2, L1 & C_out @ 2*f_sw',
            formula: 'C_split >= 0.5*(Io/N)*D_max/(f_sw*dV_mid); L1 = (V_out + V_f)*(0.5-D_min)/(dI*f_sw)',
            substitution: `f_eff=${f_effK.toFixed(0)}kHz, L1=${hb.l_out_chosen_uH.toFixed(2)}uH, dI=${hb.delta_i_lo_max.toFixed(2)}A`,
            result: `C1=C2=${hb.c_split_rec_uF}uF/${hb.v_csplit_rating}V | C_out=${hb.c_out_rec_uF}uF/${hb.v_cout_rating}V | d_skin=${hb.skin_depth_mm.toFixed(2)}mm`
          },
          {
            name: 'Rectifier Current Split & Bipolar Core Flux',
            formula: 'I_D(avg) = 0.5*I_out; Np >= (Vin/2 * D_max)/(2*B_ac*Ae*f_sw)',
            substitution: `Core=${hb.mag.core.name}, B_ac=+/-${hb.b_ac_T.toFixed(2)}T, I_Np(rms)=${hb.i_pri_bus_rms.toFixed(2)}A`,
            result: `${hb.mag.n_pri}:${hb.mag.n_sec}T | P_loss=${hb.p_loss_full.toFixed(2)}W | Stage Eff ${(hb.eff_calc * 100).toFixed(1)}%`
          }
        ]
      },
      {
        heading: '2.3 Current Sense & Optocoupler Type-2 Compensation',
        items: [
          {
            name: 'Current Sense Burden & Peak CMC Type-2 Loop',
            formula: 'R_cs = V_cs*N_cs/I_pri(CL); crossover f_c <= 2*f_sw/10',
            substitution: `N_cs=${hb.n_cs}:1, R_cs=${hb.r_cs_used_ohm.toFixed(3)}Ohm, f_c=${(hb.comp.f_c_hz / 1000).toFixed(1)}kHz`,
            result: `R_top=${hb.comp.r_top_kohm}k, R_bot=${hb.comp.r_bot_kohm.toFixed(2)}k, R_fb=${hb.comp.r_fb_kohm.toFixed(1)}k, C_z=${hb.comp.c_zero_nF.toFixed(1)}nF, C_p=${hb.comp.c_pole_pF.toFixed(0)}pF (PM=${hb.comp.phase_margin_deg.toFixed(1)} deg)`
          }
        ]
      }
    ];

    const designRules = [
      'Enforce a strict < 50% duty clamp per primary switch so high-side Q2 and low-side Q1 never shoot through across the DC bus.',
      'Size split DC bus divider capacitors C1 and C2 (and add an optional series film blocking capacitor C_blk) so midpoint voltage remains centered at Vin/2.',
      'Half-Bridge reduces primary switch stress from 2*Vin (Push-Pull) to 1*Vin, enabling 600 V FETs cleanly on 310..410 VDC off-line buses.',
      'Respect high-frequency copper skin depth d_skin = 6.62 / sqrt(f_sw) cm via parallel insulated magnet-wire strands or Litz winding.',
      'Size output inductor L1 and output capacitors C_out at the doubled ripple frequency 2*f_sw for compact output filtering and clean Type-2 crossover.'
    ];

    const reportSections = [
      {
        heading: '1. Half-Bridge Specifications & Topology',
        headers: ['Specification', 'Symbol', 'Value', 'Condition / Basis'],
        rows: [
          ['DC Bus Voltage Range', 'Vin', `${inp.v_in_min} .. ${inp.v_in_nom} .. ${inp.v_in_max} VDC`, 'Split capacitor C1/C2 midpoint @ Vin/2'],
          ['Output Rail & Power', 'V_out / I_out', `${hb.v_out} V @ ${hb.i_out} A (${hb.p_out.toFixed(1)} W)`, `Current limit I_LIM = ${hb.i_out_lim} A`],
          ['Secondary Topology', 'Sec / Rect', `${hb.secLabel} ${hb.rectLabel}`, `Per-switch f_sw = ${f_swK.toFixed(0)} kHz | Output f_eff = ${f_effK.toFixed(0)} kHz`]
        ]
      },
      { heading: '2. Turns Ratio, Magnetics & Filter Sizing', headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'], rows: coreRows },
      { heading: '3. Split Bus Caps, Rectifiers, Losses & Control Loop', headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'], rows: stressRows },
      {
        heading: '4. Bill of Materials Summary',
        headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Part', 'Notes'],
        rows: bom.map(b => [b.stage, b.component, b.calculated_stress, b.recommended_part, b.notes])
      }
    ];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart,
      tabs,
      bom,
      report: {
        title: `Half-Bridge Converter Report: ${hb.v_out}V @ ${hb.i_out}A (${hb.p_out.toFixed(1)}W)`,
        subtitle: `Isolated Half-Bridge Converter (${hb.secLabel} ${hb.rectLabel} Output, ${inp.v_in_min}-${inp.v_in_max} VDC)`,
        summaryLine: `Mode: ${hb.secLabel} ${hb.rectLabel} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${hb.v_out}V @ ${hb.i_out}A | Np/Ns=${hb.nps.toFixed(2)}:1, V_Q1=${hb.v_q1_max.toFixed(0)}V`,
        filePrefix: `HalfBridge_${hb.v_out}V_${hb.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'half-bridge',
    number: '09',
    category: 'DC/DC Isolated',
    reference: 'Split-Bus Dual-Switch Topology',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 09',
    title: 'Half-Bridge Isolated Converter',
    shortTitle: 'Half-Bridge Converter',
    presetLabel: 'Load 380V->24V/20A Half-Bridge Preset',
    emptyDescription: 'Choose Center-Tapped or Full-Bridge secondary and Diode or Sync SR rectification, then enter high-voltage DC bus Vin and output rail, or load the reference preset.',
    subtitle: 'Split-bus isolated Half-Bridge topology: D < 50% per FET, 1x Vin primary FET stress (half of Push-Pull), split C1/C2 midpoint @ Vin/2, 2*f_sw output LC, and bipolar magnetics.',
    cardSpecs: [
      { label: 'Duty & Switches', value: 'D < 50% | V_Q1 = Vin (Half Push-Pull)' },
      { label: 'Split Bus', value: 'C1, C2 Divider @ Vin/2 + Series C_blk' },
      { label: 'Secondary', value: 'Center-Tap (Vin/N - Vf) or Full-Bridge' },
      { label: 'Waveforms', value: 'V_Q1 3-Level, Bipolar Np, 50/50 Ns & Bode' }
    ],
    inputPanels: [
      {
        title: '01 / Secondary Topology, Rectification & DC Bus',
        badge: 'Half-Bridge',
        rows: [
          {
            type: 'grid',
            cols: 2,
            fields: [
              {
                id: 'sec_type',
                label: 'Secondary Winding Type',
                kind: 'select',
                defaultValue: 'center_tap',
                options: [
                  { value: 'center_tap', label: 'Center-Tapped (Ns1/Ns2, Poster)' },
                  { value: 'full_bridge', label: 'Full-Bridge Secondary (4 Rect)' }
                ]
              },
              {
                id: 'rect_mode',
                label: 'Output Rectification Mode',
                kind: 'select',
                defaultValue: 'diode',
                options: [
                  { value: 'diode', label: 'Diode — Schottky / Ultrafast' },
                  { value: 'sr', label: 'Synchronous MOSFETs (SR)' }
                ]
              }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_in_min', label: 'Vin(min)', unit: 'VDC', placeholder: '310' },
              { id: 'v_in_nom', label: 'Vin(nom)', unit: 'VDC', placeholder: '380' },
              { id: 'v_in_max', label: 'Vin(max)', unit: 'VDC', placeholder: '410' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '24' },
              { id: 'i_out', label: 'Max Load Current (I_out)', unit: 'A', placeholder: '20' },
              { id: 'i_out_lim', label: 'Current Limit (I_LIM)', unit: 'A', placeholder: '1.15x Auto' }
            ]
          }
        ],
        preview(raw) {
          const vo = parseFloat(raw.v_out);
          const io = parseFloat(raw.i_out);
          const sec = raw.sec_type === 'full_bridge' ? 'Full-Bridge' : 'Center-Tap';
          const rm = raw.rect_mode === 'sr' ? 'Sync SR' : 'Diode';
          if (vo > 0 && io > 0) {
            return `Mode: ${sec} ${rm} | P_out = ${(vo * io).toFixed(1)} W | R_load = ${(vo / io).toFixed(3)} Ohm`;
          }
          return 'Enter V_out and I_out to preview Half-Bridge load power and impedance';
        }
      },
      {
        title: '02 / Per-Switch Frequency, Duty (<50%) & Filter Bounds',
        badge: '2*f_sw Output',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'Per-Switch f_sw', unit: 'kHz', placeholder: '100' },
              { id: 'd_max_target_pct', label: 'Target D_max (<50%)', unit: '%', placeholder: '44' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '92' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'k_ind_pct', label: 'L1 Ripple dI / I_out', unit: '%', placeholder: '25' },
              { id: 'l_out_chosen_uH', label: 'Selected L1 (2*fsw)', unit: 'uH', placeholder: 'Auto (E12)' },
              { id: 'l_mag_uH', label: 'XFMR L_mag', unit: 'uH', placeholder: 'Auto' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'nps_override', label: 'Np / Ns Ratio', placeholder: 'Auto' },
              { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mV', placeholder: '100' },
              { id: 'v_d_rect', label: 'Diode V_f Drop', unit: 'V', placeholder: '0.65', visibleWhen: r => r.rect_mode !== 'sr' }
            ]
          }
        ],
        advanced: {
          title: '03 / FETs, Split Caps, Rectifiers, Sensing & Loop Overrides',
          subtitle: 'Q1/Q2, C1/C2, SR/Diode, CT/Shunt, Loop',
          rows: [
            {
              type: 'single',
              field: {
                id: 'cs_mode',
                label: 'Primary Current Sensing Topology (Peak CMC)',
                kind: 'select',
                defaultValue: 'ct',
                options: [
                  { value: 'ct', label: 'CT — Current Sense Transformer (Isolated, Low Loss)' },
                  { value: 'shunt', label: 'Shunt — Common Return Sense Resistor' }
                ]
              }
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'n_cs', label: 'CT Turns N_cs', unit: ':1', placeholder: '100', visibleWhen: r => r.cs_mode !== 'shunt' },
                { id: 'v_cs_limit', label: 'CS Threshold V_cs', unit: 'V', placeholder: '0.50' },
                { id: 'r_cs_mohm', label: 'CS Burden / Shunt', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'slope_m', label: 'Slope Factor m', placeholder: '0.75' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'q_main_rds_mohm', label: 'Q1/Q2 R_ds(on)', unit: 'mOhm', placeholder: '95' },
                { id: 'q_main_qg_nC', label: 'Q1/Q2 Q_g', unit: 'nC', placeholder: '28' },
                { id: 'q_main_coss_pF', label: 'Q1/Q2 C_oss', unit: 'pF', placeholder: '110' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 't_rise_ns', label: 'Switch Rise t_r', unit: 'ns', placeholder: '18' },
                { id: 't_fall_ns', label: 'Switch Fall t_f', unit: 'ns', placeholder: '15' },
                { id: 'v_drv', label: 'Gate Drive V_drv', unit: 'V', placeholder: '12' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'sr_rds_mohm', label: 'SR MOSFET R_ds', unit: 'mOhm', placeholder: '4.2', visibleWhen: r => r.rect_mode === 'sr' },
                { id: 'sr_parallel', label: 'Parallel SR / Leg', placeholder: '1', visibleWhen: r => r.rect_mode === 'sr' },
                { id: 'sr_qg_nC', label: 'SR Q_g', unit: 'nC', placeholder: '24', visibleWhen: r => r.rect_mode === 'sr' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_out_dcr_mohm', label: 'L1 DCR', unit: 'mOhm', placeholder: '2.5' },
                { id: 'r_dc_pri_mohm', label: 'XFMR R_dc_pri', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'r_dc_sec_mohm', label: 'XFMR R_dc_sec', unit: 'mOhm', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'xfmr_p_core_W', label: 'XFMR P_core', unit: 'W', placeholder: 'Auto' },
                { id: 'r_esr_mohm', label: 'C_out ESR', unit: 'mOhm', placeholder: '6.0' },
                { id: 'c_out_chosen_uF', label: 'Selected C_out', unit: 'uF', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'c_split_chosen_uF', label: 'Split Cap C1/C2', unit: 'uF', placeholder: 'Auto' },
                { id: 'delta_i_step_pct', label: 'Load Step dI', unit: '%', placeholder: '50' },
                { id: 'delta_v_os_mv', label: 'Max Step Overshoot', unit: 'mV', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_vin_pct', label: 'Max Midpoint Ripple', unit: '%', placeholder: '3' },
                { id: 'opto_ctr', label: 'Optocoupler CTR', unit: 'A/A', placeholder: '2.0' },
                { id: 'r_top_kohm', label: 'FB R_top', unit: 'kOhm', placeholder: '10' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'f_opto_pole_khz', label: 'Opto Pole f_opto', unit: 'kHz', placeholder: '12' },
                { id: 'f_c_comp_khz', label: 'Loop Crossover f_c', unit: 'kHz', placeholder: 'Auto' },
                { id: 'margin_v_fet', label: 'Q1/Q2 V Margin', unit: 'x', placeholder: '1.35' },
                { id: 'margin_v_sec', label: 'Sec V Margin', unit: 'x', placeholder: '1.35' }
              ]
            }
          ]
        }
      }
    ],
    getPresetValues(raw) {
      if (raw?.rect_mode === 'sr') {
        return {
          sec_type: raw.sec_type === 'full_bridge' ? 'full_bridge' : 'center_tap',
          rect_mode: 'sr',
          cs_mode: 'ct',
          v_in_min: 310,
          v_in_nom: 380,
          v_in_max: 410,
          v_out: 12,
          i_out: 40,
          i_out_lim: 46,
          f_sw_khz: 120,
          d_max_target_pct: 44,
          eff_pct: 94,
          k_ind_pct: 25,
          sr_rds_mohm: 3.2,
          sr_parallel: 1,
          l_out_dcr_mohm: 1.5,
          r_esr_mohm: 3.0,
          delta_vout_mv: 60
        };
      }
      if (raw?.sec_type === 'full_bridge') {
        return {
          ...this.exampleValues,
          sec_type: 'full_bridge',
          v_out: 48,
          i_out: 10,
          i_out_lim: 11.5
        };
      }
      return this.exampleValues;
    },
    onInputChange(changedId, raw) {
      if (changedId !== 'rect_mode' && changedId !== 'sec_type') return null;
      const patch = {
        nps_override: '',
        l_out_chosen_uH: '',
        l_mag_uH: '',
        c_out_chosen_uF: '',
        c_split_chosen_uF: '',
        r_cs_mohm: '',
        delta_v_os_mv: ''
      };
      if (changedId === 'rect_mode') {
        if (raw.rect_mode === 'sr') {
          patch.cs_mode = 'ct';
          if (!raw.f_sw_khz || raw.f_sw_khz === '100') patch.f_sw_khz = '120';
        } else {
          if (!raw.f_sw_khz || raw.f_sw_khz === '120') patch.f_sw_khz = '100';
        }
      }
      return patch;
    },
    exampleValues: {
      sec_type: 'center_tap',
      rect_mode: 'diode',
      cs_mode: 'ct',
      v_in_min: 310,
      v_in_nom: 380,
      v_in_max: 410,
      v_out: 24,
      i_out: 20,
      i_out_lim: 23,
      f_sw_khz: 100,
      d_max_target_pct: 44,
      eff_pct: 92,
      k_ind_pct: 25,
      v_d_rect: 0.65,
      l_out_dcr_mohm: 2.5,
      r_esr_mohm: 6.0,
      delta_vout_mv: 100
    },
    buildPayload,
    calculate,
    formatViewModel,
    summarizeDesign(raw, data) {
      const sec = raw.sec_type === 'full_bridge' ? 'FB' : 'CT';
      const rm = raw.rect_mode === 'sr' ? 'SR' : 'Diode';
      const chips = [
        { label: `Mode: ${sec} ${rm}` },
        { label: `Vin: ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V` },
        { label: `Vout: ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A` }
      ];
      if (data?.HalfBridge) {
        chips.push({ label: `N=${data.HalfBridge.nps.toFixed(2)}:1` });
        chips.push({ label: `V_Q1=${data.HalfBridge.v_q1_max.toFixed(0)}V` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.HalfBridge ? data.HalfBridge.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      const sec = raw.sec_type === 'full_bridge' ? 'Full-Bridge' : 'Center-Tap';
      const rm = raw.rect_mode === 'sr' ? 'Sync SR' : 'Diode';
      return `Half-Bridge (${sec} ${rm}) ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    },
    draftSummaryText(raw) {
      const rm = raw.rect_mode === 'sr' ? 'SR' : 'Diode';
      return `${rm} ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V -> ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
