/**
 * calculators/push_pull.js - Calculator #08:
 * Push-Pull Isolated Converter (Center-Tapped & Full-Bridge Secondary, Diode & Sync SR)
 * Covers Dual 180-deg Out-of-Phase Primary Switches (D < 50% per switch, 2*f_sw effective output),
 * 3-Level Primary FET Drain Stress (0 / Vin / 2*Vin), Center-Tap Secondary 50/50 Freewheel
 * Current Splitting, 2*f_sw Output LC & Transient Sizing, Flux-Imbalance Peak CMC & Type-2 Loop.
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
      l_out_H, c_out_F, r_esr_mohm, opto_ctr = 2.0, opto_vf = 1.3,
      r_fb_top_kohm = 10.0, v_ref_comp = 1.25, r_pullup_kohm = 2.0,
      v_pullup = 5.0, v_opto_sup = 5.0, f_opto_pole_khz = 12.0, f_c_override_khz = 0.0
    } = ctx;

    const r_load = v_out / i_out;
    const r_esr = Math.max(1e-4, r_esr_mohm / 1000.0);
    // Peak CMC DC control-to-output gain for 2*f_sw push-pull stage
    const k_gain = (nps * n_cs * r_load) / (Math.max(1e-3, r_cs_ohm) * 4.5);

    const f_p_filt_hz = 1.0 / (2.0 * Math.PI * (r_load + r_esr) * c_out_F);
    const f_z_esr_hz = 1.0 / (2.0 * Math.PI * r_esr * c_out_F);
    // Current-mode sampling double pole at f_eff / 2 = f_sw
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
        f_hz: Number(fHz.toFixed(1)),
        plant_db: Number(pl.magDb.toFixed(2)),
        comp_db: Number(cp.compDb.toFixed(2)),
        plant_deg: Number(pl.phaseDeg.toFixed(1)),
        loop_db: Number((pl.magDb + cp.compDb).toFixed(2)),
        loop_deg: Number((pl.phaseDeg + cp.compPhaseDeg).toFixed(1))
      });
    }

    const phase_margin_deg = plFc.phaseDeg + evalCompAndOpto(f_c_hz).compPhaseDeg;
    return {
      k_gain,
      f_p_filt_hz,
      f_z_esr_hz,
      f_sam_hz,
      f_c_hz,
      phase_margin_deg,
      r_top_kohm: r_fb_top_kohm,
      r_bot_kohm,
      r_opto_ohm,
      g_opto_db: 20.0 * Math.log10(Math.max(0.05, g_opto_dc)),
      r_fb_kohm,
      c_zero_nF,
      c_pole_pF,
      bodeCurve
    };
  }

  function buildPayload(raw) {
    const rect_mode = raw.rect_mode === 'sr' ? 'sr' : 'diode';
    const sec_type = raw.sec_type === 'full_bridge' ? 'full_bridge' : 'center_tap';
    const cs_mode = raw.cs_mode === 'shunt' ? 'shunt' : 'ct';
    const isSr = rect_mode === 'sr';

    const v_in_min = numOr(raw.v_in_min, 36.0);
    const v_in_nom = numOr(raw.v_in_nom, 48.0);
    const v_in_max = numOr(raw.v_in_max, 72.0);
    const v_out = numOr(raw.v_out, isSr ? 5.0 : 12.0);
    const i_out = numOr(raw.i_out, isSr ? 40.0 : 15.0);
    const i_out_lim = numOr(raw.i_out_lim, Number((i_out * 1.15).toFixed(1)));

    return {
      rect_mode,
      sec_type,
      cs_mode,
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      i_out_lim,
      f_sw: numOr(raw.f_sw_khz, isSr ? 125.0 : 100.0) * 1000.0,
      d_max_target_pct: numOr(raw.d_max_target_pct, 44.0),
      eff_pct: numOr(raw.eff_pct, isSr ? 94.0 : 91.0),
      k_ind_pct: numOr(raw.k_ind_pct, 25.0),
      nps_override: numOr(raw.nps_override, 0.0),
      l_out_chosen_uH: numOr(raw.l_out_chosen_uH, 0.0),
      l_mag_uH: numOr(raw.l_mag_uH, 0.0),
      v_d_rect: numOr(raw.v_d_rect, isSr ? 0.1 : 0.48),
      sr_rds_mohm: numOr(raw.sr_rds_mohm, 2.8),
      sr_parallel: numOr(raw.sr_parallel, 1),
      sr_qg_nC: numOr(raw.sr_qg_nC, 24.0),
      q_main_rds_mohm: numOr(raw.q_main_rds_mohm, 14.0),
      q_main_qg_nC: numOr(raw.q_main_qg_nC, 22.0),
      q_main_coss_pF: numOr(raw.q_main_coss_pF, 180.0),
      t_rise_ns: numOr(raw.t_rise_ns, 18.0),
      t_fall_ns: numOr(raw.t_fall_ns, 15.0),
      l_out_dcr_mohm: numOr(raw.l_out_dcr_mohm, isSr ? 1.8 : 4.2),
      r_dc_pri_mohm: numOr(raw.r_dc_pri_mohm, 0.0),
      r_dc_sec_mohm: numOr(raw.r_dc_sec_mohm, 0.0),
      xfmr_p_core_W: numOr(raw.xfmr_p_core_W, 0.0),
      delta_vout_mv: numOr(raw.delta_vout_mv, isSr ? 50.0 : 80.0),
      r_esr_mohm: numOr(raw.r_esr_mohm, isSr ? 3.0 : 6.0),
      c_out_chosen_uF: numOr(raw.c_out_chosen_uF, 0.0),
      delta_i_step_pct: numOr(raw.delta_i_step_pct, 50.0),
      delta_v_os_mv: numOr(raw.delta_v_os_mv, Math.max(150.0, v_out * 30.0)),
      delta_vin_pct: numOr(raw.delta_vin_pct, 2.0),
      n_cs: numOr(raw.n_cs, 100.0),
      v_cs_limit: numOr(raw.v_cs_limit, cs_mode === 'ct' ? 0.50 : 0.45),
      r_cs_mohm: numOr(raw.r_cs_mohm, 0.0),
      slope_m: numOr(raw.slope_m, 0.75),
      v_drv: numOr(raw.v_drv, 10.0),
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
      throw new Error('Target per-switch D_max must stay strictly inside (5%, 50%) to prevent Q1/Q2 cross-conduction.');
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
    const r_sr_eff = (inp.sr_rds_mohm / 1000.0) / Math.max(1, inp.sr_parallel);
    const v_rect_drop_single = isSr ? i_out * r_sr_eff : inp.v_d_rect;
    const v_sec_drop = (isFullBridge ? 2.0 : 1.0) * v_rect_drop_single;

    // Poster Eq: D = 0.5 * (V_out + V_drop) * (Np / Ns) / Vin -> Np/Ns = 2 * Vin_min * D_max / (V_out + V_drop)
    const nps_ideal = (2.0 * v_in_min * d_max_target) / (v_out + v_sec_drop);
    const nps = inp.nps_override > 0 ? inp.nps_override : Math.max(0.25, Number(nps_ideal.toFixed(2)));

    const d_max_op = (0.5 * (v_out + v_sec_drop) * nps) / v_in_min;
    const d_nom_op = (0.5 * (v_out + v_sec_drop) * nps) / v_in_nom;
    const d_min_op = (0.5 * (v_out + v_sec_drop) * nps) / v_in_max;

    if (d_max_op >= 0.50) {
      validation_flags.push({
        type: 'danger',
        title: 'Per-Switch Duty >= 50% — Q1/Q2 Shoot-Through & Regulation Loss',
        message: `At Vin(min)=${v_in_min} V with Np/Ns=${nps.toFixed(2)}:1, required per-switch D_max reaches ${(d_max_op * 100).toFixed(1)}% (>= 50%). Reduce Np/Ns turns ratio or raise Vin(min) so Q1 and Q2 never cross-conduct.`
      });
    } else if (d_max_op > 0.465) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Dead-Time Margin Near 50% Duty Limit',
        message: `D_max reaches ${(d_max_op * 100).toFixed(1)}%, leaving only ${((0.5 - d_max_op) * 200).toFixed(1)}% cycle dead-time t2. Verify gate turn-off delay so Q1/Q2 never overlap.`
      });
    }
    const d_max_eff_wf = Math.min(0.495, d_max_op);

    // 2. Output Filter Inductor L1 & Output Capacitor at 2 * f_sw
    const delta_i_target = Math.max(0.1, i_out * (inp.k_ind_pct / 100.0));
    // L1 = V_out * (0.5 - D_min) / (dI * f_sw) = V_out * (1 - 2*D_min) / (dI * 2*f_sw)
    const l_out_min_H = (v_out * Math.max(0.02, 0.5 - d_min_op)) / (delta_i_target * f_sw);
    const l_out_rec_uH = findStandardInductorSmall_uH(l_out_min_H * 1e6);
    const l_out_chosen_uH = inp.l_out_chosen_uH > 0 ? inp.l_out_chosen_uH : l_out_rec_uH;
    const l_out_H = l_out_chosen_uH * 1e-6;

    const delta_i_lo_max = (v_out * Math.max(0.02, 0.5 - d_min_op)) / (l_out_H * f_sw);
    const delta_i_lo_min = (v_out * Math.max(0.005, 0.5 - d_max_eff_wf)) / (l_out_H * f_sw);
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
    // Poster Eq: V_Q1 = 2 * Vin (Q1 blocks Vin across its own winding + Vin induced from Q2 winding)
    const v_q1_vmin = 2.0 * v_in_min;
    const v_q1_vmax = 2.0 * v_in_max;
    const v_q1_max = v_q1_vmax;
    const v_fet_rec = std.findStandardVoltageRating(v_q1_max, inp.margin_v_fet);

    if (v_q1_max > 650) {
      validation_flags.push({
        type: 'warning',
        title: 'Primary 2*Vin Stress High (> 650 V) — Prefer Half/Full-Bridge on High-Voltage DC',
        message: `Doubled center-tap blocking stress hits V_Q1 = 2*Vin(max) = ${v_q1_max.toFixed(0)} V (>= ${v_fet_rec} V FET). High-voltage off-line buses typically prefer Half-Bridge or Full-Bridge.`
      });
    }

    // Poster Eq: V_D1 = 2 * Vin * (Ns / Np) - Vf (Center-Tapped) | Vin*(Ns/Np) - Vf (Full-Bridge)
    const v_sec_winding_max = v_in_max / nps;
    const v_sec_winding_min = v_in_min / nps;
    const v_rect_drop_piv = isSr ? 0.0 : inp.v_d_rect;
    const v_d1_piv = Math.max(0.5, (isFullBridge ? 1.0 : 2.0) * v_sec_winding_max - v_rect_drop_piv);
    const v_d1_vmin = Math.max(0.5, (isFullBridge ? 1.0 : 2.0) * v_sec_winding_min - v_rect_drop_piv);
    const v_sec_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_sec);

    if (isSr && v_sec_winding_max > 25.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Secondary Winding Exceeds Direct Gate-Drive Threshold (> 25 V)',
        message: `Ns peak ${v_sec_winding_max.toFixed(1)} V requires isolated/driver-regulated SR gate drive rather than direct self-drive.`
      });
    }

    // 4. Primary Magnetizing, Switch, Secondary Winding & Rectifier Currents
    const i_pri_reflected_avg = i_out / nps;
    const l_mag_auto_uH = std.findStandardInductor_uH(((v_in_min * d_max_eff_wf) / (f_sw * Math.max(0.25, 0.15 * i_pri_reflected_avg))) * 1e6);
    const l_mag_uH = inp.l_mag_uH > 0 ? inp.l_mag_uH : l_mag_auto_uH;
    const l_mag_H = l_mag_uH * 1e-6;

    // Bipolar magnetizing excursion over Q1 ON [0, D] and Q2 ON [0.5, 0.5+D]
    const i_mag_pp = (v_in_min * d_max_eff_wf) / (f_sw * l_mag_H);
    const i_mag_pk = i_mag_pp / 2.0;

    const i_pri_val = Math.max(0.0, (i_lo_val / nps) - i_mag_pk);
    const i_pri_pk = (i_lo_pk / nps) + i_mag_pk; // at Vin_min (max duty)
    const i_pri_pk_vmax = ((i_out + delta_i_lo_max / 2.0) / nps) + i_mag_pk;
    const i_pri_cl_pk = ((i_out_lim + delta_i_lo_max / 2.0) / nps) + i_mag_pk;

    // Single primary switch (Q1 or Q2) conducts D of Ts -> same RMS in half-winding Np1 & Np2
    const d_slope_pri = (delta_i_lo_min / nps) + i_mag_pp;
    const i_q1_rms = Math.sqrt(d_max_eff_wf * (i_pri_reflected_avg * i_pri_reflected_avg + (d_slope_pri * d_slope_pri) / 12.0));
    const i_pri_bus_rms = Math.sqrt(2.0) * i_q1_rms; // total common bus / CT current

    // Secondary Rectifier Current Splitting (Poster: 100% in t1, 50% in both dead-times t2, 0% in opposite FET)
    // Exact integral yields I_D1(avg) = 0.5 * I_out for both Center-Tap and Full-Bridge legs
    const i_rect_avg = 0.5 * i_out;
    const i_rect_rms = isFullBridge
      ? Math.sqrt(0.5) * i_lo_rms // each diagonal pair carries full Io during D and 50% freewheel -> equiv 0.5*Io_rms^2
      : Math.sqrt(
          d_max_eff_wf * (i_out * i_out + (delta_i_lo_min * delta_i_lo_min) / 12.0) +
          (1.0 - 2.0 * d_max_eff_wf) * (0.25 * i_out * i_out + (0.25 * delta_i_lo_min * delta_i_lo_min) / 12.0)
        );
    // Center-tap half-secondary winding RMS equals rectifier leg RMS; Full-Bridge single secondary RMS equals i_lo_rms
    const i_sec_winding_rms = isFullBridge
      ? Math.sqrt(2.0 * d_max_eff_wf * (i_out * i_out + (delta_i_lo_min * delta_i_lo_min) / 12.0))
      : i_rect_rms;

    // 5. Transformer Core Selection (Bipolar Push-Pull Core Flux Utilization) & Copper/Core Losses
    const mag = suite.designMagnetics({
      l_m_H: l_mag_H,
      i_rms_tot: i_pri_bus_rms + (isFullBridge ? i_sec_winding_rms : Math.sqrt(2) * i_sec_winding_rms) / nps,
      i_pri_rms: i_q1_rms,
      i_sec_rms: i_sec_winding_rms,
      ns_np: 1.0 / nps,
      i_pk: Math.max(i_mag_pk, i_pri_pk * 0.5),
      f_sw,
      b_max_T: inp.b_max_T > 0 ? inp.b_max_T : 0.28, // bipolar B-H utilization
      ae_mm2_override: inp.core_ae_mm2,
      ve_mm3_override: inp.core_ve_mm3,
      k_u_override: inp.k_u
    });
    const r_dc_pri_ohm = inp.r_dc_pri_mohm > 0 ? inp.r_dc_pri_mohm / 1000.0 : mag.r_dc_pri_mohm / 1000.0;
    const r_dc_sec_ohm = inp.r_dc_sec_mohm > 0 ? inp.r_dc_sec_mohm / 1000.0 : mag.r_dc_sec_mohm / 1000.0;
    // Two primary half-windings Np1, Np2 + (2 half-secondaries for CT or 1 secondary for FB)
    const p_xfmr_cu = 2.0 * (i_q1_rms * i_q1_rms * r_dc_pri_ohm) +
      (isFullBridge ? 1.0 : 2.0) * (i_sec_winding_rms * i_sec_winding_rms * r_dc_sec_ohm);
    // Bipolar half-swing dB_pk = (Vin * D) / (2 * N_p * Ae * f_sw)
    const b_ac_T = Math.max(0.01, (v_in_nom * d_nom_op) / (2.0 * Math.max(1, mag.n_pri) * (mag.core.ae_mm2 * 1e-6) * f_sw));
    const p_core_est_W = 0.045 * Math.pow(f_sw / 100e3, 1.45) * Math.pow(b_ac_T / 0.1, 2.5) * (mag.core.ve_mm3 / 1000.0);
    const p_xfmr_core = inp.xfmr_p_core_W > 0 ? inp.xfmr_p_core_W : p_core_est_W;
    const p_xfmr_tot = p_xfmr_cu + p_xfmr_core;
    if (b_ac_T > 0.28 || mag.b_pk_mT > 320) {
      validation_flags.push({
        type: 'warning',
        title: 'Transformer Core Flux Saturation Margin Tight',
        message: `Peak AC flux swing dB = ${b_ac_T.toFixed(3)} T (B_pk = ${mag.b_pk_mT} mT) with Ae = ${mag.core.ae_mm2} mm^2 exceeds 0.28 T ferrite target.`
      });
    }

    // 6. Primary Q1/Q2 Hard-Switched Losses & Secondary Rectifier Losses
    const p_q1_cond = i_q1_rms * i_q1_rms * (inp.q_main_rds_mohm / 1000.0);
    const t_vi_overlap_s = (inp.t_rise_ns + inp.t_fall_ns) * 1e-9;
    const p_q1_vi = 0.5 * v_q1_vmin * (i_out / nps) * t_vi_overlap_s * f_sw;
    const p_q1_coss = 0.5 * (inp.q_main_coss_pF * 1e-12) * Math.pow(v_in_nom, 2) * f_sw; // discharged from idle Vin plateau
    const p_q_pri_tot = 2.0 * (p_q1_cond + p_q1_vi + p_q1_coss);
    const p_drv_pri = 2.0 * (inp.q_main_qg_nC * 1e-9) * inp.v_drv * f_sw;

    const r_sr_single_ohm = inp.sr_rds_mohm / 1000.0;
    const n_sr_par = Math.max(1, inp.sr_parallel);
    const p_rect_cond_single = isSr
      ? i_rect_rms * i_rect_rms * (r_sr_single_ohm / n_sr_par)
      : i_rect_avg * inp.v_d_rect;
    const p_rect_drv = isSr ? (isFullBridge ? 4 : 2) * n_sr_par * (inp.sr_qg_nC * 1e-9) * Math.min(10, v_sec_winding_min) * f_sw : 0.0;
    const p_rect_tot = (isFullBridge ? (isSr ? 4 : 4) : 2) * p_rect_cond_single + p_rect_drv;

    // 7. Primary Current Sensing (CT vs Shunt)
    const n_cs = isCt ? Math.max(10, inp.n_cs) : 1.0;
    const r_cs_max_ohm = (inp.v_cs_limit * n_cs) / Math.max(0.2, i_pri_cl_pk);
    const r_cs_used_ohm = inp.r_cs_mohm > 0
      ? inp.r_cs_mohm / 1000.0
      : isCt
        ? Number(Math.max(0.5, r_cs_max_ohm * 0.90).toFixed(2))
        : findStandardSenseMohm(r_cs_max_ohm * 1000.0) / 1000.0;

    const p_rcs = isCt
      ? Math.pow(i_pri_bus_rms / n_cs, 2) * r_cs_used_ohm
      : i_pri_bus_rms * i_pri_bus_rms * r_cs_used_ohm;
    const p_tcs_extra = isCt
      ? (i_pri_bus_rms * i_pri_bus_rms * 0.005) + Math.pow(i_pri_bus_rms / n_cs, 2) * 5.0 + (2 * 0.6 * i_pri_reflected_avg * (2 * d_max_eff_wf)) / n_cs
      : 0.0;
    const p_tcs_tot = p_rcs + p_tcs_extra;

    // Peak CMC slope compensation referred to CS pin for Push-Pull L1 down-slope (m * m_2)
    const dv_l_dt_V_us = (v_out * r_cs_used_ohm) / (nps * (l_out_H * 1e6) * n_cs);
    const v_slope_needed_V = (d_max_eff_wf / (f_sw * 1e-6)) * inp.slope_m * Math.max(0.001, dv_l_dt_V_us);

    // 8. Input Capacitor Bank (2 * f_sw pulsation)
    const i_in_dc = p_out / (eff * v_in_min);
    const delta_v_in = Math.max(0.1, v_in_min * (inp.delta_vin_pct / 100.0));
    const i_cin_rms = Math.sqrt(
      2.0 * d_max_eff_wf * (Math.pow(i_in_dc - i_pri_reflected_avg, 2) + (d_slope_pri * d_slope_pri) / 12.0) +
      Math.max(0.0, 1.0 - 2.0 * d_max_eff_wf) * i_in_dc * i_in_dc
    );
    const q_in_pulse = Math.max(1e-8, Math.abs(i_pri_reflected_avg - i_in_dc) * (d_max_eff_wf / f_sw));
    const c_in_min_F = q_in_pulse / delta_v_in;
    const c_in_rec_uF = Math.max(2.2, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const esr_in_max_mohm = (delta_v_in / Math.max(0.1, i_pri_pk)) * 1000.0;
    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);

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
      const q_loss = 2.0 * (q_rms * q_rms * (inp.q_main_rds_mohm / 1000.0) + 0.5 * v_in_nom * 2 * (i_ld / nps) * t_vi_overlap_s * f_sw * 0.5 + p_q1_coss);
      const rect_rms_ld = isFullBridge
        ? Math.sqrt(0.5 * (i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0))
        : Math.sqrt(d_nom_op * (i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0) + (1.0 - 2.0 * d_nom_op) * 0.25 * i_ld * i_ld);
      const rec_loss = isSr
        ? (isFullBridge ? 4 : 2) * (rect_rms_ld * rect_rms_ld * (r_sr_single_ohm / n_sr_par)) + p_rect_drv
        : (isFullBridge ? 2 : 1) * i_ld * inp.v_d_rect;
      const xf_loss = p_xfmr_core + 2.0 * q_rms * q_rms * r_dc_pri_ohm + (isFullBridge ? 1 : 2) * rect_rms_ld * rect_rms_ld * r_dc_sec_ohm;
      const cs_rms = Math.sqrt(2.0) * q_rms;
      const cs_loss = isCt ? Math.pow(cs_rms / n_cs, 2) * (r_cs_used_ohm + 5.0) : cs_rms * cs_rms * r_cs_used_ohm;
      const p_tot = l_cu + q_loss + rec_loss + xf_loss + p_drv_pri + cs_loss;
      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    // 10. Stress Curve vs Vin (V_Q1 = 2*Vin, V_D1, Duty D)
    const stressCurve = [];
    for (let i = 0; i <= 24; i++) {
      const vin = v_in_min + ((v_in_max - v_in_min) * i) / 24;
      const dOp = Math.min(0.495, (0.5 * (v_out + v_sec_drop) * nps) / vin);
      const vSec = vin / nps;
      const vD1 = Math.max(0.5, (isFullBridge ? 1.0 : 2.0) * vSec - v_rect_drop_piv);
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        v_q1_pk: Number((2.0 * vin).toFixed(2)),
        v_d1_pk: Number(vD1.toFixed(2)),
        d_pct: Number((dOp * 100.0).toFixed(2))
      });
    }

    // 11. Peak CMC Control Loop (with Optocoupler & 2*f_sw Plant)
    const comp = calculateControlLoop({
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm: r_cs_used_ohm,
      l_out_H, c_out_F: c_out_rec_uF * 1e-6, r_esr_mohm: inp.r_esr_mohm,
      opto_ctr: inp.opto_ctr, r_fb_top_kohm: inp.r_top_kohm,
      f_opto_pole_khz: inp.f_opto_pole_khz, f_c_override_khz: inp.f_c_comp_khz
    });

    const bom = [
      {
        stage: 'Transformer',
        component: isFullBridge ? 'Push-Pull Center-Tapped Pri / Single Sec XFMR (T1)' : 'Push-Pull Center-Tapped Primary & Secondary XFMR (T1)',
        calculated_stress: `Np1+Np2 : ${isFullBridge ? 'Ns' : 'Ns1+Ns2'} (Np/Ns=${nps.toFixed(2)}:1), L_mag=${l_mag_uH.toFixed(1)} uH`,
        recommended_part: `${mag.core.name} Ferrite (${mag.n_pri}+${mag.n_pri}:${mag.n_sec}${isFullBridge ? '' : '+' + mag.n_sec}T, I_pk>=${Math.ceil(i_pri_cl_pk * 1.25)}A)`,
        notes: `Symmetric bipolar +/-B_pk swing (${b_ac_T.toFixed(2)} T); Cu+Core loss = ${p_xfmr_tot.toFixed(2)} W`
      },
      {
        stage: 'Primary',
        component: 'Push-Pull Primary MOSFETs (Q1 & Q2, 180 deg Phase)',
        calculated_stress: `V_Q1 = 2*Vin = ${v_q1_max.toFixed(1)} V, I_rms(each) = ${i_q1_rms.toFixed(2)} A, I_pk = ${i_pri_pk.toFixed(2)} A`,
        recommended_part: `2x N-Ch MOSFET (V_ds >= ${v_fet_rec} V, R_ds <= ${inp.q_main_rds_mohm} mOhm)`,
        notes: '3-level drain waveform (0, Vin, 2*Vin); match Q1/Q2 gate delay to minimize flux walk'
      },
      {
        stage: 'Secondary',
        component: isSr
          ? (isFullBridge ? 'Full-Bridge Sync Rectifiers (4x MOSFET)' : 'Center-Tap Sync Rectifiers (Q_F1, Q_F2)')
          : (isFullBridge ? 'Full-Bridge Output Diodes (D1-D4)' : 'Center-Tap Output Rectifiers (D1, D2)'),
        calculated_stress: isSr
          ? `V_sec(pk) = ${v_d1_piv.toFixed(1)} V, I_leg(rms) = ${i_rect_rms.toFixed(1)} A`
          : `V_PIV = ${v_d1_piv.toFixed(1)} V, I_avg(leg) = ${i_rect_avg.toFixed(1)} A, I_pk = ${i_lo_pk.toFixed(1)} A`,
        recommended_part: isSr
          ? `${(isFullBridge ? 4 : 2) * n_sr_par}x N-Ch (V_ds >= ${v_sec_rec} V, R_ds <= ${inp.sr_rds_mohm} mOhm)`
          : `${isFullBridge ? 4 : 2}x Schottky/Fast Diode (V_rrm >= ${v_sec_rec} V, I_f >= ${Math.ceil(i_rect_avg * 1.6)} A)`,
        notes: `${isFullBridge ? 'Full-bridge 1x Vin/N PIV' : 'Center-tap 50/50 freewheel current share'}; loss = ${p_rect_tot.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: '2*f_sw Output Filter Inductor (L1)',
        calculated_stress: `L >= ${(l_out_min_H * 1e6).toFixed(2)} uH, dI = ${delta_i_lo_max.toFixed(2)} A @ ${(f_eff / 1000).toFixed(0)} kHz`,
        recommended_part: `${l_out_chosen_uH.toFixed(2)} uH Choke (I_rms >= ${Math.ceil(i_lo_rms)} A, I_sat >= ${Math.ceil(i_lo_pk_lim * 1.15)} A)`,
        notes: `Sized at 2*f_sw (${(f_eff / 1000).toFixed(0)} kHz); winding loss = ${p_lout_cu.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Capacitor Bank (C_out)',
        calculated_stress: `C >= ${(c_out_min_F * 1e6).toFixed(0)} uF, ESR <= ${esr_out_max_mohm.toFixed(1)} mOhm, I_rms = ${i_cout_rms.toFixed(2)} A`,
        recommended_part: `${c_out_rec_uF} uF / ${v_cout_rating} V Low-ESR Polymer + MLCC`,
        notes: `2*f_sw ripple cut + ${(delta_i_step).toFixed(1)} A transient step <= ${(delta_v_os * 1000).toFixed(0)} mV`
      },
      {
        stage: 'Primary',
        component: isCt ? `Current Sense XFMR (${n_cs}:1) + Burden` : 'Common Source Current Shunt (R_cs)',
        calculated_stress: `I_pri(CL) = ${i_pri_cl_pk.toFixed(2)} A -> R_cs = ${(r_cs_used_ohm * (isCt ? 1 : 1000)).toFixed(isCt ? 2 : 0)} ${isCt ? 'Ohm' : 'mOhm'}, Loss = ${(p_tcs_tot * 1000).toFixed(0)} mW`,
        recommended_part: isCt
          ? `${n_cs}:1 CS XFMR + ${r_cs_used_ohm.toFixed(2)} Ohm Burden`
          : `${(r_cs_used_ohm * 1000).toFixed(0)} mOhm Low-ESL Shunt (>= ${Math.max(0.5, Number((p_tcs_tot * 2).toFixed(1)))} W)`,
        notes: 'Peak CMC prevents flux-imbalance staircase saturation across Q1/Q2'
      },
      {
        stage: 'Primary',
        component: 'Input Bus Capacitor Bank (C_in)',
        calculated_stress: `C >= ${(c_in_min_F * 1e6).toFixed(2)} uF, I_Cin(rms) = ${i_cin_rms.toFixed(2)} A, ESR <= ${esr_in_max_mohm.toFixed(0)} mOhm`,
        recommended_part: `${c_in_rec_uF} uF / ${v_cin_rating} V X7R MLCC + Low-ESR Bulk`,
        notes: `Handles 2*f_sw (${(f_eff / 1000).toFixed(0)} kHz) primary current pulses`
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      PushPull: {
        isSr,
        isFullBridge,
        isCt,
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
        nps_ideal,
        nps,
        d_min_op,
        d_nom_op,
        d_max_op,
        l_out_min_uH: l_out_min_H * 1e6,
        l_out_chosen_uH,
        delta_i_lo_max,
        delta_i_lo_min,
        i_lo_pk,
        i_lo_pk_max,
        i_lo_pk_lim,
        i_lo_val,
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
        v_d1_piv,
        v_d1_vmin,
        v_sec_winding_min,
        v_sec_winding_max,
        v_fet_rec,
        v_sec_rec,
        l_mag_uH,
        i_mag_pp,
        i_mag_pk,
        i_pri_val,
        i_pri_pk,
        i_pri_pk_vmax,
        i_pri_cl_pk,
        i_q1_rms,
        i_pri_bus_rms,
        i_rect_avg,
        i_rect_rms,
        i_sec_winding_rms,
        mag,
        b_ac_T,
        r_dc_pri_ohm,
        r_dc_sec_ohm,
        p_xfmr_cu,
        p_xfmr_core,
        p_xfmr_tot,
        p_q1_cond,
        p_q1_vi,
        p_q1_coss,
        p_q_pri_tot,
        p_drv_pri,
        p_rect_tot,
        n_cs,
        r_cs_max_ohm,
        r_cs_used_ohm,
        p_rcs,
        p_tcs_tot,
        dv_l_dt_V_us,
        v_slope_needed_V,
        i_in_dc,
        i_cin_rms,
        c_in_min_uF: c_in_min_F * 1e6,
        c_in_rec_uF,
        esr_in_max_mohm,
        v_cin_rating,
        p_loss_full,
        eff_calc,
        lossCurve,
        stressCurve,
        comp,
        waveform: {
          d: d_max_eff_wf,
          d_vmax: Math.min(0.495, d_min_op),
          nps,
          isSr,
          isFullBridge,
          v_in_min,
          v_in_max,
          v_q1_vmax,
          v_d1_vmax: v_d1_piv,
          i_pri_val,
          i_pri_pk,
          i_lo_val,
          i_lo_pk,
          i_lo_avg: i_out,
          i_in_dc
        }
      },
      bom
    };
  }

  function formatViewModel(data) {
    const inp = data.inputs;
    const pp = data.PushPull;
    const bom = data.bom;
    const f_swK = inp.f_sw / 1000.0;
    const f_effK = pp.f_eff / 1000.0;

    const okBanner = {
      type: 'ok',
      title: `Push-Pull Converter Valid (${pp.isFullBridge ? 'Full-Bridge' : 'Center-Tap'} ${pp.isSr ? 'Sync SR' : 'Diode'} @ ${(pp.eff_calc * 100).toFixed(1)}% Est. Eff.)`,
      message: `Np/Ns = ${pp.nps.toFixed(2)}:1 | D = ${(pp.d_min_op * 100).toFixed(1)}-${(pp.d_max_op * 100).toFixed(1)}% (<50%) | V_Q1 = 2*Vin = ${pp.v_q1_max.toFixed(0)} V (Rec >= ${pp.v_fet_rec} V) | L1 @ ${f_effK.toFixed(0)} kHz.`
    };

    const metrics = [
      {
        title: 'XFMR & Per-Switch Duty',
        value: `${pp.nps.toFixed(2)} : 1`,
        unit: `${(pp.d_min_op * 100).toFixed(1)}-${(pp.d_max_op * 100).toFixed(1)}%`,
        subtext: `2*D = ${(pp.d_min_op * 200).toFixed(0)}-${(pp.d_max_op * 200).toFixed(0)}% | ${pp.mag.core.name} (+/-${pp.b_ac_T.toFixed(2)} T)`
      },
      {
        title: 'Q1 / Q2 Blocking (2*Vin)',
        value: `${pp.v_q1_max.toFixed(0)} V`,
        unit: `>= ${pp.v_fet_rec} V FET`,
        subtext: `3-Level 0/Vin/2*Vin | I_Q1(rms) ${pp.i_q1_rms.toFixed(2)} A`
      },
      {
        title: pp.isFullBridge ? 'Full-Bridge Rectifiers' : (pp.isSr ? 'Center-Tap Sync SR' : 'Center-Tap Diodes (D1/D2)'),
        value: `${pp.v_d1_piv.toFixed(1)} V`,
        unit: `>= ${pp.v_sec_rec} V`,
        subtext: `I_avg ${pp.i_rect_avg.toFixed(1)} A | I_rms ${pp.i_rect_rms.toFixed(1)} A | Loss ${pp.p_rect_tot.toFixed(2)} W`
      },
      {
        title: `2*f_sw Filter (${f_effK.toFixed(0)} kHz) & Eff`,
        value: `${pp.l_out_chosen_uH.toFixed(2)} uH / ${pp.c_out_rec_uF} uF`,
        unit: `${(pp.eff_calc * 100).toFixed(1)}%`,
        subtext: `Loss ${pp.p_loss_full.toFixed(2)} W | f_c ${(pp.comp.f_c_hz / 1000).toFixed(1)} kHz (PM ${pp.comp.phase_margin_deg.toFixed(0)} deg)`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const coreRows = [
      rowSpec('Turns Ratio & Per-Switch Duty (< 50%)', 'Np/Ns & D', `${pp.nps.toFixed(2)}:1 | ${(pp.d_min_op * 100).toFixed(1)}-${(pp.d_max_op * 100).toFixed(1)}%`, `Dead time t2 = ${((0.5 - pp.d_max_op) * 100).toFixed(1)}%..${((0.5 - pp.d_min_op) * 100).toFixed(1)}% Ts | f_eff = ${f_effK.toFixed(0)} kHz`, {
        params: [`Vin(min) = ${inp.v_in_min} V`, `Vin(max) = ${inp.v_in_max} V`, `V_out = ${pp.v_out} V`, `V_drop = ${pp.v_sec_drop.toFixed(2)} V`, `Np/Ns = ${pp.nps.toFixed(2)}`],
        formula: 'D = 0.5 * (V_out + V_drop) * (Np / Ns) / Vin (strictly D < 0.50; output at 2*f_sw)',
        calc: `Ideal Np/Ns = ${pp.nps_ideal.toFixed(2)} -> ${pp.nps.toFixed(2)}:1 | D_max = ${(pp.d_max_op * 100).toFixed(1)}%`
      }),
      rowSpec('Primary Switch Voltage Stress (Q1, Q2)', 'V_Q1 = 2*Vin', `${pp.v_q1_max.toFixed(1)} V`, `3-level V_DS: 0 V (t1) -> Vin (t2) -> 2*Vin (Q2 ON) | FET >= ${pp.v_fet_rec} V`, {
        params: [`Vin(min) = ${inp.v_in_min} V`, `Vin(max) = ${inp.v_in_max} V`, `Margin = ${inp.margin_v_fet}x`],
        formula: 'V_Q1(pk) = 2 * Vin (center-tapped winding auto-transformer action doubles off-FET blocking stress)',
        calc: `@Vin(min)=${pp.v_q1_vmin.toFixed(1)}V | @Vin(max)=${pp.v_q1_vmax.toFixed(1)}V -> Rec >= ${pp.v_fet_rec} V`
      }),
      rowSpec('Primary Switch & Half-Winding Currents', 'I_Q1(pk/rms)', `${pp.i_pri_pk.toFixed(2)} A / ${pp.i_q1_rms.toFixed(2)} A`, `Bus RMS ${pp.i_pri_bus_rms.toFixed(2)} A | I_mag +/-${pp.i_mag_pk.toFixed(2)} A (L_m=${pp.l_mag_uH.toFixed(1)} uH)`, {
        params: [`I_out = ${pp.i_out} A`, `I_lim = ${pp.i_out_lim} A`, `L_mag = ${pp.l_mag_uH.toFixed(1)} uH`, `Np/Ns = ${pp.nps.toFixed(2)}`, `I_pk(CL) = ${pp.i_pri_cl_pk.toFixed(2)} A`],
        formula: 'I_Q1(rms) = sqrt(D * ((Io/N)^2 + dI_pri^2 / 12)); I_bus(rms) = sqrt(2) * I_Q1(rms)',
        calc: `Q1/Q2 each ${pp.i_q1_rms.toFixed(2)} A RMS | Pri XFMR ${pp.r_dc_pri_ohm.toFixed(3)} Ohm/half`
      }),
      rowSpec(`Output Inductor L1 @ ${f_effK.toFixed(0)} kHz (2*f_sw)`, 'L1 / dI', `${pp.l_out_chosen_uH.toFixed(2)} uH (${pp.delta_i_lo_max.toFixed(2)} A)`, `Min >= ${pp.l_out_min_uH.toFixed(2)} uH | I_rms = ${pp.i_lo_rms.toFixed(1)} A | P_cu = ${pp.p_lout_cu.toFixed(2)} W`, {
        params: [`V_out = ${pp.v_out} V`, `L1 = ${pp.l_out_chosen_uH.toFixed(2)} uH`, `dI/Io = ${inp.k_ind_pct}%`, `f_sw = ${f_swK.toFixed(0)} kHz`, `DCR = ${inp.l_out_dcr_mohm} mOhm`, `0.5 - D_min = ${(0.5 - pp.d_min_op).toFixed(3)}`],
        formula: 'L1 = (V_out * (0.5 - D_min)) / (dI * f_sw)',
        calc: `Min ${pp.l_out_min_uH.toFixed(2)} uH -> Chosen ${pp.l_out_chosen_uH.toFixed(2)} uH (I_sat >= ${(pp.i_lo_pk_lim * 1.15).toFixed(1)} A)`
      }),
      rowSpec('Transformer Core & Bipolar Flux Utilization', 'T1 / B_ac', `${pp.mag.core.name} (${pp.b_ac_T.toFixed(2)} T)`, `${pp.mag.n_pri}+${pp.mag.n_pri}:${pp.mag.n_sec}${pp.isFullBridge ? '' : '+' + pp.mag.n_sec}T | Cu ${pp.p_xfmr_cu.toFixed(2)}W + Core ${pp.p_xfmr_core.toFixed(2)}W`, {
        params: [`Ae = ${pp.mag.core.ae_mm2} mm^2`, `Ve = ${pp.mag.core.ve_mm3} mm^3`, `R_pri = ${(pp.r_dc_pri_ohm * 1000).toFixed(1)} mOhm`, `P_core = ${pp.p_xfmr_core.toFixed(2)} W`, `B_max = ${(pp.mag.b_max_mT / 1000).toFixed(2)} T`],
        formula: 'Bipolar +/-B_pk swing utilizes both B-H quadrants; Peak CMC eliminates volt-second flux imbalance',
        calc: `Total XFMR loss = ${pp.p_xfmr_tot.toFixed(2)} W | dB_ac = ${pp.b_ac_T.toFixed(3)} T`
      })
    ];

    const stressRows = [
      rowSpec(pp.isFullBridge ? 'Full-Bridge Rectifiers (D1-D4)' : 'Center-Tap Rectifiers (D1, D2)', 'V_PIV / I_avg / I_rms', `${pp.v_d1_piv.toFixed(1)} V / ${pp.i_rect_avg.toFixed(1)} A`, `Leg RMS ${pp.i_rect_rms.toFixed(1)} A | Loss ${pp.p_rect_tot.toFixed(2)} W | Rec >= ${pp.v_sec_rec} V`, {
        params: [`Vin_max/N = ${pp.v_sec_winding_max.toFixed(1)} V`, ...(pp.isSr ? [`SR R_ds = ${inp.sr_rds_mohm} mOhm`, `SR Qty = ${inp.sr_parallel}`] : [`V_drop = ${inp.v_d_rect} V`]), `Margin_sec = ${inp.margin_v_sec}x`, `Mode: ${pp.isFullBridge ? 'Full-Bridge' : 'Center-Tap'}`],
        formula: pp.isFullBridge ? 'V_D = Vin*(Ns/Np) - Vf; I_avg(leg) = 0.5*I_out' : 'V_D1 = 2*Vin*(Ns/Np) - Vf; I_D1(avg) = 0.5*I_out (50/50 split during dead times)',
        calc: `PIV @ Vin(max)=${pp.v_d1_piv.toFixed(1)}V (@Vin_min=${pp.v_d1_vmin.toFixed(1)}V) | Total Loss=${pp.p_rect_tot.toFixed(2)} W`
      }),
      rowSpec('Output & Input Capacitor Banks', 'C_out / C_in', `${pp.c_out_rec_uF} uF / ${pp.c_in_rec_uF} uF`, `ESR_out <= ${pp.esr_out_max_mohm.toFixed(1)} mOhm (${pp.i_cout_rms.toFixed(2)} A) | I_Cin = ${pp.i_cin_rms.toFixed(2)} A`, {
        params: [`C_out = ${pp.c_out_rec_uF} uF`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `dV_out = ${inp.delta_vout_mv} mV`, `C_rip(2*fsw) = ${pp.c_out_rip_uF.toFixed(0)} uF`, `C_tran = ${pp.c_out_tran_uF.toFixed(0)} uF`],
        formula: 'C_rip = dI / (16 * f_sw * dV_out); C_tran = L1 * dI_step^2 / ((V_out + dV_os)^2 - V_out^2)',
        calc: `C_out >= ${pp.c_out_min_uF.toFixed(0)} uF -> ${pp.c_out_rec_uF} uF/${pp.v_cout_rating}V | C_in >= ${pp.c_in_min_uF.toFixed(2)} uF -> ${pp.c_in_rec_uF} uF/${pp.v_cin_rating}V`
      }),
      rowSpec(pp.isCt ? `Current Sense XFMR (${pp.n_cs}:1) & Flux Balance` : 'Common Source Sense Shunt & Flux Balance', 'R_cs / P_cs / m', `${(pp.r_cs_used_ohm * (pp.isCt ? 1 : 1000)).toFixed(pp.isCt ? 2 : 0)} ${pp.isCt ? 'Ohm' : 'mOhm'} / ${(pp.p_tcs_tot * 1000).toFixed(0)} mW`, `I_pk(CL) = ${pp.i_pri_cl_pk.toFixed(2)} A | Slope ${(pp.v_slope_needed_V * 1000).toFixed(0)} mV (m=${inp.slope_m})`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `R_cs = ${(pp.r_cs_used_ohm * 1000).toFixed(0)} mOhm`, `N_cs = ${pp.n_cs}:1`, `Slope m = ${inp.slope_m}`, `dV_L/dt = ${(pp.dv_l_dt_V_us * 1000).toFixed(1)} mV/us`],
        formula: 'R_cs = V_cs * N_cs / I_pri(CL); V_slope = m * (D/f_sw) * (V_out * R_cs / (N * L1 * N_cs))',
        calc: `R_max = ${pp.r_cs_max_ohm.toFixed(3)} Ohm -> Used ${pp.r_cs_used_ohm.toFixed(3)} Ohm | Slope ramp ${(pp.v_slope_needed_V * 1000).toFixed(0)} mV`
      }),
      rowSpec('Power Stage Efficiency Breakdown', 'P_loss / eta', `${pp.p_loss_full.toFixed(2)} W / ${(pp.eff_calc * 100).toFixed(1)}%`, `Rect ${pp.p_rect_tot.toFixed(2)} + Q1/Q2 ${(pp.p_q_pri_tot + pp.p_drv_pri).toFixed(2)} + XFMR ${pp.p_xfmr_tot.toFixed(2)} + L1 ${pp.p_lout_cu.toFixed(2)} W`, {
        params: [`R_ds(on) = ${inp.q_main_rds_mohm} mOhm`, `C_oss(0) = ${inp.q_main_coss_pF} pF`, `t_r = ${inp.t_rise_ns} ns`, `t_f = ${inp.t_fall_ns} ns`, `Q_g = ${inp.q_main_qg_nC} nC`, `V_drv = ${inp.v_drv} V`, `Q1/Q2 Cond = ${(2 * pp.p_q1_cond).toFixed(2)} W`, `Sw = ${(2 * (pp.p_q1_vi + pp.p_q1_coss)).toFixed(2)} W`],
        formula: 'eta = P_out / (P_out + P_rect + P_Q1/Q2 + P_drv + P_xfmr + P_L1 + P_cs)',
        calc: `Total Loss = ${pp.p_loss_full.toFixed(2)} W -> Est. Full-Load Eff = ${(pp.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec('Peak CMC Optocoupler Type-2 Compensation', 'f_c / R_fb / C_z / C_p', `${(pp.comp.f_c_hz / 1000).toFixed(1)} kHz | ${pp.comp.r_fb_kohm.toFixed(1)}k / ${pp.comp.c_zero_nF.toFixed(0)}nF`, `PM = ${pp.comp.phase_margin_deg.toFixed(1)} deg | f_sam = ${(pp.comp.f_sam_hz / 1000).toFixed(0)} kHz`, {
        params: [`f_c = ${(pp.comp.f_c_hz / 1000).toFixed(1)} kHz`, `R_top = ${pp.comp.r_top_kohm} k`, `Opto CTR = ${inp.opto_ctr}`, `f_opto = ${inp.f_opto_pole_khz} kHz`, `G_opto = ${pp.comp.g_opto_db.toFixed(1)} dB`],
        formula: 'f_c <= 2*f_sw / 10; CMC double pole at f_sam = f_sw',
        calc: `R_fb=${pp.comp.r_fb_kohm.toFixed(1)}k, C_z=${pp.comp.c_zero_nF.toFixed(1)}nF, C_p=${pp.comp.c_pole_pF.toFixed(0)}pF -> PM=${pp.comp.phase_margin_deg.toFixed(1)} deg`
      })
    ];

    const tabs = [
      {
        id: 'tab-pp-core',
        label: 'Turns, Duty (<50%) & FET Stress',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-pp-stress',
        label: 'Rectifiers, Caps & Loop',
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

    const charts = [
      {
        key: 'stress',
        tabLabel: 'FET & Diode Stress vs. Vin',
        title: `Push-Pull Blocking Stress (V_Q1 = 2*Vin & V_D1) + Per-Switch Duty (<50%) vs. Vin`,
        badge: `Np/Ns = ${pp.nps.toFixed(2)}:1 | V_Q1(max) = ${pp.v_q1_max.toFixed(0)} V`,
        renderer: 'renderPushPullStressChart'
      },
      {
        key: 'currents',
        tabLabel: `Currents @ ${inp.v_in_min}V`,
        title: `180-deg Switch (I_Q1/I_Q2), Ns2 Current Split (100/50/0/50%) & 2*f_sw I_L1 @ ${inp.v_in_min} V`,
        badge: `I_pk=${pp.i_pri_pk.toFixed(2)}A | I_L1(pk)=${pp.i_lo_pk.toFixed(1)}A @ ${f_effK.toFixed(0)} kHz`,
        renderer: 'renderPushPullCurrentChart'
      },
      {
        key: 'voltages',
        tabLabel: `Voltages @ ${inp.v_in_max}V`,
        title: `3-Level Q1 Drain V_DS (0 / Vin / 2*Vin) & D1/D2 Blocking @ Vin_max = ${inp.v_in_max} V`,
        badge: `V_Q1 = ${pp.v_q1_max.toFixed(0)} V | V_D1 = ${pp.v_d1_piv.toFixed(1)} V`,
        renderer: 'renderPushPullVoltageChart'
      },
      {
        key: 'cap-ac',
        tabLabel: 'Cap AC Currents (I_CIN / I_COUT)',
        title: `2*f_sw Input & Output Capacitor AC Ripple Currents @ ${inp.v_in_min} V`,
        badge: `I_CIN(rms) ${pp.i_cin_rms.toFixed(2)} A | I_COUT(rms) ${pp.i_cout_rms.toFixed(2)} A`,
        renderer: 'renderPushPullCapChart'
      },
      {
        key: 'efficiency',
        tabLabel: 'Efficiency & Loss vs. Load',
        title: `Estimated Efficiency & Power Stage Loss vs. Load (@ ${inp.v_in_nom} V)`,
        badge: `Peak Eff ~ ${Math.max(...pp.lossCurve.map(p => p.eff_pct)).toFixed(1)}% | Full ${pp.p_loss_full.toFixed(2)} W`,
        renderer: 'renderFlybackLossChart'
      },
      {
        key: 'bode',
        tabLabel: 'Control Loop Bode (Type-2)',
        title: `Peak CMC Plant (Sampled @ ${f_effK.toFixed(0)} kHz) & Type-2 Loop Response`,
        badge: `f_c ${(pp.comp.f_c_hz / 1000).toFixed(1)} kHz | PM ${pp.comp.phase_margin_deg.toFixed(0)} deg`,
        renderer: 'renderFlybackBodeChart'
      },
      {
        key: 'poster-waveforms',
        tabLabel: 'Poster Waveforms (6-Trace)',
        title: `Push-Pull Poster Waveforms (PWM, Q1 V_DS, I_Q1, I_Np1, I_Ns2 Split & I_L1 @ ${inp.v_in_min} V)`,
        badge: `D ${(pp.d_max_op * 100).toFixed(1)}% | 2*Vin ${pp.v_q1_vmin.toFixed(0)}V | I_L1 ${pp.i_lo_pk.toFixed(1)}A`,
        renderer: 'renderPosterWaveformsChart'
      }
    ];

    const wf = pp.waveform;
    const dOp = wf.d;
    const tDead = 0.5 - dOp;
    const iPriMid = wf.i_pri_val;
    const iPriPk = wf.i_pri_pk;
    const iLoMid = (wf.i_lo_val + wf.i_lo_pk) / 2.0;
    const vQ1Vmin = pp.v_q1_vmin;
    const vInMin = inp.v_in_min;
    const posterWaveforms = {
      xLabel: `Push-Pull Period @ Vin(min) = ${vInMin} V (t1=${(dOp * 100).toFixed(1)}%, t2=${(tDead * 100).toFixed(1)}% dead time)`,
      phases: [
        { t0: 0, t1: dOp, label: 't1 (Q1)', color: 'rgba(29, 78, 216, 0.05)' },
        { t0: dOp, t1: 0.5, label: 't2 (50/50)', color: 'rgba(107, 114, 128, 0.05)' },
        { t0: 0.5, t1: 0.5 + dOp, label: 'Q2 ON', color: 'rgba(124, 58, 237, 0.05)' },
        { t0: 0.5 + dOp, t1: 1.0, label: 't2 (50/50)', color: 'rgba(107, 114, 128, 0.05)' }
      ],
      channels: [
        {
          label: 'PWM (Q1 Gate)',
          rangeText: `D = ${(dOp * 100).toFixed(1)}%`,
          color: '#b91c1c',
          yMin: 0,
          yMax: 1.15,
          pts: [[0, 1], [dOp, 1], [dOp, 0], [1.0, 0]]
        },
        {
          label: 'Q1 FET Voltage (V_DS)',
          rangeText: `0 / ${vInMin} / ${vQ1Vmin.toFixed(0)} V`,
          color: '#b91c1c',
          yMin: 0,
          yMax: vQ1Vmin,
          pts: [[0, 0], [dOp, 0], [dOp, vInMin], [0.5, vInMin], [0.5, vQ1Vmin], [0.5 + dOp, vQ1Vmin], [0.5 + dOp, vInMin], [1.0, vInMin]]
        },
        {
          label: 'Q1 FET Current',
          rangeText: `${iPriMid.toFixed(2)} -> ${iPriPk.toFixed(2)} A`,
          color: '#1d4ed8',
          yMin: 0,
          yMax: iPriPk,
          pts: [[0, 0], [0, iPriMid], [dOp, iPriPk], [dOp, 0], [1.0, 0]]
        },
        {
          label: 'Np1 Primary Current',
          rangeText: `${iPriMid.toFixed(2)} -> ${iPriPk.toFixed(2)} A`,
          color: '#1d4ed8',
          yMin: 0,
          yMax: iPriPk,
          pts: [[0, 0], [0, iPriMid], [dOp, iPriPk], [dOp, 0], [1.0, 0]]
        },
        {
          label: 'Ns2 Secondary Current',
          rangeText: pp.isFullBridge ? `100% <-> 0% (${wf.i_lo_pk.toFixed(1)} A)` : `100% -> 50% -> 0% -> 50%`,
          color: '#1d4ed8',
          yMin: 0,
          yMax: wf.i_lo_pk,
          pts: pp.isFullBridge
            ? [[0, 0], [0, wf.i_lo_val], [dOp, wf.i_lo_pk], [dOp, 0], [1.0, 0]]
            : [
                [0, 0.5 * wf.i_lo_val], [0, wf.i_lo_val], [dOp, wf.i_lo_pk],
                [dOp, 0.5 * wf.i_lo_pk], [0.5, 0.5 * wf.i_lo_val], [0.5, 0],
                [0.5 + dOp, 0], [0.5 + dOp, 0.5 * wf.i_lo_pk], [1.0, 0.5 * wf.i_lo_val]
              ]
        },
        {
          label: 'L1 Inductor Current',
          rangeText: `${wf.i_lo_val.toFixed(1)} <-> ${wf.i_lo_pk.toFixed(1)} A (@ 2*f_sw)`,
          color: '#1d4ed8',
          yMin: 0,
          yMax: wf.i_lo_pk,
          pts: [[0, wf.i_lo_val], [dOp, wf.i_lo_pk], [0.5, wf.i_lo_val], [0.5 + dOp, wf.i_lo_pk], [1.0, wf.i_lo_val]]
        }
      ]
    };

    const reportSections = [
      {
        heading: '1. Push-Pull Converter Specifications',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Secondary & Sensing Mode', `${pp.isFullBridge ? 'Full-Bridge' : 'Center-Tapped'} ${pp.isSr ? 'Sync SR' : 'Diode'} / ${pp.isCt ? `${pp.n_cs}:1 CT` : 'Shunt'}`, '-', 'Secondary rectification architecture and primary current sense'],
          ['Input Voltage Range', `${inp.v_in_min} / ${inp.v_in_nom} / ${inp.v_in_max}`, 'VDC', 'Min / Nom / Max DC input bus'],
          ['Output Power Rail', `${pp.v_out} V @ ${pp.i_out} A (${pp.p_out.toFixed(1)} W)`, 'VDC / A', `Overcurrent limit target ${pp.i_out_lim} A`],
          ['Frequency & Per-Switch Duty', `${f_swK.toFixed(0)} kHz / ${(pp.d_min_op * 100).toFixed(1)}%-${(pp.d_max_op * 100).toFixed(1)}%`, 'kHz / %', `Output LC sees 2*f_sw = ${f_effK.toFixed(0)} kHz (strict D < 50% guard)`],
          ['Blocking Stresses', `V_Q1 = ${pp.v_q1_max.toFixed(0)} V | V_D1 = ${pp.v_d1_piv.toFixed(1)} V`, 'V', `2*Vin FET stress and ${pp.isFullBridge ? '1*Vin/N' : '2*Vin/N'} secondary PIV`]
        ]
      },
      {
        heading: '2. Turns Ratio, FETs, 2*f_sw Inductor & Core Sizing',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: coreRows
      },
      {
        heading: '3. Rectifiers, Capacitors, Losses & Control Loop',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: stressRows
      },
      {
        heading: '4. Bill of Materials Summary',
        headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Rating', 'Notes'],
        rows: bom.map(b => [b.stage, b.component, b.calculated_stress, b.recommended_part, b.notes])
      }
    ];

    const calculations = [
      {
        heading: '2.1 Per-Switch Duty (< 50%), Primary 2*Vin & Secondary PIV',
        items: [
          {
            name: 'Push-Pull Turns Ratio & Duty Cycle',
            formula: 'D = 0.5 * (V_out + V_drop) * (Np / Ns) / Vin; strictly D < 0.50',
            substitution: `Vin=${inp.v_in_min}..${inp.v_in_max}V, V_out+V_drop=${(pp.v_out + pp.v_sec_drop).toFixed(2)}V, Np/Ns=${pp.nps.toFixed(2)}:1`,
            result: `D = ${(pp.d_min_op * 100).toFixed(1)}%..${(pp.d_max_op * 100).toFixed(1)}% | Effective 2*D = ${(pp.d_min_op * 200).toFixed(1)}%..${(pp.d_max_op * 200).toFixed(1)}%`
          },
          {
            name: 'MOSFET Q1/Q2 2*Vin Stress & Rectifier PIV',
            formula: pp.isFullBridge ? 'V_Q1 = 2*Vin; V_D = Vin*(Ns/Np) - Vf' : 'V_Q1 = 2*Vin; V_D1 = 2*Vin*(Ns/Np) - Vf',
            substitution: `Vin(max)=${inp.v_in_max}V, Np/Ns=${pp.nps.toFixed(2)}`,
            result: `V_Q1(max)=${pp.v_q1_max.toFixed(1)}V (Rec >= ${pp.v_fet_rec}V) | V_D1=${pp.v_d1_piv.toFixed(1)}V (Rec >= ${pp.v_sec_rec}V)`
          }
        ]
      },
      {
        heading: '2.2 2*f_sw Output Filter, Rectifier Splitting & Capacitor Sizing',
        items: [
          {
            name: 'Output Inductor L1 & Transient Output Capacitance',
            formula: 'L1 = V_out*(0.5-D_min)/(dI*f_sw); C_rip = dI/(16*f_sw*dV); C_tran = L1*dI_step^2/((Vo+dVos)^2 - Vo^2)',
            substitution: `f_eff=${f_effK.toFixed(0)}kHz, L1=${pp.l_out_chosen_uH.toFixed(2)}uH, dI=${pp.delta_i_lo_max.toFixed(2)}A`,
            result: `C_out >= ${pp.c_out_min_uF.toFixed(0)}uF -> ${pp.c_out_rec_uF}uF/${pp.v_cout_rating}V | ESR <= ${pp.esr_out_max_mohm.toFixed(1)}mOhm`
          },
          {
            name: 'Rectifier Average & RMS Current Split',
            formula: 'I_D(avg) = 0.5*I_out; I_D1(rms) = sqrt(D*(Io^2 + dI^2/12) + (1-2D)*(0.25*Io^2 + 0.25*dI^2/12))',
            substitution: `I_out=${pp.i_out}A, D_max=${pp.d_max_op.toFixed(3)}`,
            result: `I_D(avg)=${pp.i_rect_avg.toFixed(2)}A, I_D(rms)=${pp.i_rect_rms.toFixed(2)}A | Stage Eff ${(pp.eff_calc * 100).toFixed(1)}%`
          }
        ]
      },
      {
        heading: '2.3 Current Sense (Flux Balance) & Type-2 Compensation',
        items: [
          {
            name: 'Current Sense Burden & Peak CMC Type-2 Optocoupler Loop',
            formula: 'R_cs = V_cs*N_cs/I_pri(CL); crossover f_c <= f_eff/10',
            substitution: `N_cs=${pp.n_cs}:1, R_cs=${pp.r_cs_used_ohm.toFixed(3)}Ohm, f_c=${(pp.comp.f_c_hz / 1000).toFixed(1)}kHz`,
            result: `R_top=${pp.comp.r_top_kohm}k, R_bot=${pp.comp.r_bot_kohm.toFixed(2)}k, R_fb=${pp.comp.r_fb_kohm.toFixed(1)}k, C_z=${pp.comp.c_zero_nF.toFixed(1)}nF, C_p=${pp.comp.c_pole_pF.toFixed(0)}pF (PM=${pp.comp.phase_margin_deg.toFixed(1)} deg)`
          }
        ]
      }
    ];

    const designRules = [
      'Enforce a strict < 50% duty clamp per primary switch (typically <= 44% at Vin_min) so Q1 and Q2 never cross-conduct and short-circuit the center-tapped primary.',
      'Use Peak Current-Mode Control (CMC) to detect slight Q1/Q2 current differences cycle-by-cycle and prevent flux-imbalance staircase core saturation.',
      'Size output inductor L1 and output capacitors C_out at the doubled ripple frequency 2*f_sw to realize compact filter volume and fast transient response.',
      'Route the Np1 and Np2 primary half-windings symmetrically (bifilar or interleaved) and clamp leakage inductive spikes so V_DS stays safely below V_BR.',
      'Account for center-tapped dead-time current sharing (50% in each rectifier during t2) so D1/D2 thermal sharing remains balanced.'
    ];

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'push-pull',
        stressCurve: pp.stressCurve,
        lossCurve: pp.lossCurve,
        bodeCurve: pp.comp.bodeCurve,
        fcHz: pp.comp.f_c_hz,
        pmDeg: pp.comp.phase_margin_deg,
        waveform: pp.waveform,
        posterWaveforms,
        charts
      },
      tabs,
      bom,
      report: {
        title: `Push-Pull Converter Report: ${pp.v_out}V @ ${pp.i_out}A (${pp.p_out.toFixed(1)}W)`,
        subtitle: `Isolated Push-Pull Converter (${pp.isFullBridge ? 'Full-Bridge' : 'Center-Tapped'} ${pp.isSr ? 'Sync SR' : 'Diode'} Output, ${inp.v_in_min}-${inp.v_in_max} VDC)`,
        summaryLine: `Mode: ${pp.isFullBridge ? 'Full-Bridge' : 'Center-Tap'} ${pp.isSr ? 'SR' : 'Diode'} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${pp.v_out}V @ ${pp.i_out}A | Np/Ns=${pp.nps.toFixed(2)}:1, V_Q1=${pp.v_q1_max.toFixed(0)}V`,
        filePrefix: `PushPull_${pp.v_out}V_${pp.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'push-pull',
    number: '08',
    category: 'DC/DC Isolated',
    reference: '180-deg Out-of-Phase (<50% Duty/FET, 2*f_sw Out)',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 08',
    title: 'Push-Pull Converter (Center-Tapped & Sync SR)',
    shortTitle: 'Push-Pull Converter',
    presetLabel: 'Load 48V->12V/15A Push-Pull Preset',
    emptyDescription: 'Choose Center-Tapped or Full-Bridge secondary and Diode or Sync SR rectification, then enter DC input range and output rail, or load the reference preset.',
    subtitle: 'Center-tapped isolated Push-Pull topology: bipolar B-H flux swing, 2*Vin primary FET stress, D < 50% shoot-through guard, 2*f_sw output LC, and 50/50 freewheel rectifier splitting.',
    cardSpecs: [
      { label: 'Duty & Switches', value: 'D < 50% per FET | V_Q1 = 2 * Vin (3-Level)' },
      { label: 'Secondary', value: 'Center-Tap (2*Vin/N PIV) or Full-Bridge' },
      { label: 'Output Filter', value: 'Doubled 2*f_sw Ripple Across L1 & C_out' },
      { label: 'Waveforms', value: 'V_Q1/V_D1(Vin), Ns2 Split, Cap AC & Bode' }
    ],
    inputPanels: [
      {
        title: '01 / Secondary Topology, Rectification & Power Rail',
        badge: 'Push-Pull',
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
                  { value: 'center_tap', label: 'Center-Tapped (Ns1/Ns2 — 2*Vin/N PIV, 2 Rectifiers)' },
                  { value: 'full_bridge', label: 'Full-Bridge (Single Ns — 1*Vin/N PIV, 4 Rectifiers)' }
                ]
              },
              {
                id: 'rect_mode',
                label: 'Output Rectification Mode',
                kind: 'select',
                defaultValue: 'diode',
                options: [
                  { value: 'diode', label: 'Diode — Schottky / Fast Recovery (D1 / D2)' },
                  { value: 'sr', label: 'Sync SR — Low-Voltage MOSFETs (High Current)' }
                ]
              }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_in_min', label: 'Vin(min)', unit: 'VDC', placeholder: '36' },
              { id: 'v_in_nom', label: 'Vin(nom)', unit: 'VDC', placeholder: '48' },
              { id: 'v_in_max', label: 'Vin(max)', unit: 'VDC', placeholder: '72' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '12' },
              { id: 'i_out', label: 'Max Load Current (I_out)', unit: 'A', placeholder: '15' },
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
          return 'Enter V_out and I_out to preview Push-Pull load power and impedance';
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
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '91' }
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
              { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mV', placeholder: '80' },
              { id: 'v_d_rect', label: 'Diode V_f Drop', unit: 'V', placeholder: '0.48', visibleWhen: r => r.rect_mode !== 'sr' }
            ]
          }
        ],
        advanced: {
          title: '03 / FETs, Rectifiers, Capacitors, Sensing & Loop Overrides',
          subtitle: 'Q1/Q2, SR/Diode, ESR, CT/Shunt, Type-2 Loop',
          rows: [
            {
              type: 'single',
              field: {
                id: 'cs_mode',
                label: 'Primary Current Sensing Topology (Peak CMC Flux Balance)',
                kind: 'select',
                defaultValue: 'ct',
                options: [
                  { value: 'ct', label: 'CT — Current Sense Transformer (Isolated, Low Loss)' },
                  { value: 'shunt', label: 'Shunt — Common Q1/Q2 Source Sense Resistor' }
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
                { id: 'q_main_rds_mohm', label: 'Q1/Q2 R_ds(on)', unit: 'mOhm', placeholder: '14' },
                { id: 'q_main_qg_nC', label: 'Q1/Q2 Q_g', unit: 'nC', placeholder: '22' },
                { id: 'q_main_coss_pF', label: 'Q1/Q2 C_oss', unit: 'pF', placeholder: '180' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 't_rise_ns', label: 'Switch Rise t_r', unit: 'ns', placeholder: '18' },
                { id: 't_fall_ns', label: 'Switch Fall t_f', unit: 'ns', placeholder: '15' },
                { id: 'v_drv', label: 'Gate Drive V_drv', unit: 'V', placeholder: '10' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'sr_rds_mohm', label: 'SR MOSFET R_ds', unit: 'mOhm', placeholder: '2.8', visibleWhen: r => r.rect_mode === 'sr' },
                { id: 'sr_parallel', label: 'Parallel SR / Leg', placeholder: '1', visibleWhen: r => r.rect_mode === 'sr' },
                { id: 'sr_qg_nC', label: 'SR Q_g', unit: 'nC', placeholder: '24', visibleWhen: r => r.rect_mode === 'sr' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_out_dcr_mohm', label: 'L1 DCR', unit: 'mOhm', placeholder: '4.2' },
                { id: 'r_dc_pri_mohm', label: 'XFMR R_dc_pri/leg', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'r_dc_sec_mohm', label: 'XFMR R_dc_sec/leg', unit: 'mOhm', placeholder: 'Auto' }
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
                { id: 'delta_i_step_pct', label: 'Load Step dI', unit: '%', placeholder: '50' },
                { id: 'delta_v_os_mv', label: 'Max Step Overshoot', unit: 'mV', placeholder: 'Auto' },
                { id: 'delta_vin_pct', label: 'Max C_in Ripple', unit: '%', placeholder: '2' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'opto_ctr', label: 'Optocoupler CTR', unit: 'A/A', placeholder: '2.0' },
                { id: 'r_top_kohm', label: 'FB R_top', unit: 'kOhm', placeholder: '10' },
                { id: 'f_opto_pole_khz', label: 'Opto Pole f_opto', unit: 'kHz', placeholder: '12' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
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
          v_in_min: 36,
          v_in_nom: 48,
          v_in_max: 72,
          v_out: 5,
          i_out: 40,
          i_out_lim: 46,
          f_sw_khz: 125,
          d_max_target_pct: 44,
          eff_pct: 94,
          k_ind_pct: 25,
          sr_rds_mohm: 2.8,
          sr_parallel: 1,
          l_out_dcr_mohm: 1.8,
          r_esr_mohm: 3.0,
          delta_vout_mv: 50
        };
      }
      if (raw?.sec_type === 'full_bridge') {
        return {
          ...this.exampleValues,
          sec_type: 'full_bridge',
          v_out: 24,
          i_out: 8,
          i_out_lim: 9.2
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
        r_cs_mohm: '',
        delta_v_os_mv: ''
      };
      if (changedId === 'rect_mode') {
        if (raw.rect_mode === 'sr') {
          patch.cs_mode = 'ct';
          if (!raw.f_sw_khz || raw.f_sw_khz === '100') patch.f_sw_khz = '125';
        } else {
          if (!raw.f_sw_khz || raw.f_sw_khz === '125') patch.f_sw_khz = '100';
        }
      }
      return patch;
    },
    exampleValues: {
      sec_type: 'center_tap',
      rect_mode: 'diode',
      cs_mode: 'ct',
      v_in_min: 36,
      v_in_nom: 48,
      v_in_max: 72,
      v_out: 12,
      i_out: 15,
      i_out_lim: 17.5,
      f_sw_khz: 100,
      d_max_target_pct: 44,
      eff_pct: 91,
      k_ind_pct: 25,
      v_d_rect: 0.48,
      l_out_dcr_mohm: 4.2,
      r_esr_mohm: 6.0,
      delta_vout_mv: 80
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
      if (data?.PushPull) {
        chips.push({ label: `N=${data.PushPull.nps.toFixed(2)}:1` });
        chips.push({ label: `V_Q1=${data.PushPull.v_q1_max.toFixed(0)}V` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.PushPull ? data.PushPull.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      const sec = raw.sec_type === 'full_bridge' ? 'Full-Bridge' : 'Center-Tap';
      const rm = raw.rect_mode === 'sr' ? 'Sync SR' : 'Diode';
      return `Push-Pull (${sec} ${rm}) ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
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
