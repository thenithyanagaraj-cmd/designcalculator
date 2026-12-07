/**
 * calculators/psfb.js - Calculator #10:
 * Phase-Shifted Full-Bridge (PSFB) ZVS Isolated Converter
 * Covers Poster PSFB Inductive-Divider Duty & Duty-Cycle Loss dD_loss across Shim Inductor L_sh,
 * Q1-Q4 Full-Bridge ZVS/LVS Energy Balance (Active-to-Passive Q2/Q3 vs Passive-to-Active Q1/Q4),
 * 1x Vin Primary Blocking, Center-Tapped / Full-Bridge / Sync SR Secondary, 2*f_sw Output LC,
 * Clamp Diodes / Series C_blk, Peak CMC (Flux Balance) & VMC Control Loop, and 7 Poster Waveforms.
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function findStandardInductorSmall_uH(min_uH) {
    const stdVals = [0.47, 0.68, 1.0, 1.2, 1.5, 1.8, 2.0, 2.2, 2.7, 3.3, 4.7, 5.6, 6.8, 8.2, 10, 12, 15, 18, 22, 27, 33, 47, 68, 82, 100, 150, 220, 330, 470, 680, 1000];
    for (const v of stdVals) {
      if (v >= min_uH * 0.96) return v;
    }
    return std.findStandardInductor_uH(min_uH);
  }

  function findStandardOhm(target_ohm) {
    const e24 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.1, 6.8, 8.2, 10, 12, 15, 18, 22, 27, 33, 39, 47, 48.7, 56, 68, 82];
    const t = Math.max(0.5, target_ohm);
    let best = 1.0;
    for (const dec of [0.1, 1, 10, 100]) {
      for (const v of e24) {
        const cand = Number((v * dec).toFixed(2));
        if (cand <= t * 1.02) best = cand;
      }
    }
    return best;
  }

  function calculateControlLoop(ctx) {
    const {
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm,
      l_out_H, c_out_F, r_esr_mohm, opto_ctr = 2.0, opto_vf = 1.3,
      r_fb_top_kohm = 10.0, v_ref_comp = 1.25, r_pullup_kohm = 2.0,
      v_pullup = 5.0, v_opto_sup = 5.0, f_opto_pole_khz = 12.0, f_c_override_khz = 0.0,
      ctrl_mode = 'pcmc', v_in_nom = 400, slope_m = 0.75, d_eff_nom = 0.65
    } = ctx;

    const r_load = v_out / i_out;
    const r_esr = Math.max(1e-4, r_esr_mohm / 1000.0);
    const f_eff = 2.0 * f_sw;
    const f_sam_hz = f_eff / 2.0;

    const f_lc_hz = 1.0 / (2.0 * Math.PI * Math.sqrt(Math.max(1e-9, l_out_H * c_out_F)));
    const f_p_filt_hz = 1.0 / (2.0 * Math.PI * (r_load + r_esr) * c_out_F);
    const f_z_esr_hz = 1.0 / (2.0 * Math.PI * r_esr * c_out_F);
    const isVmc = ctrl_mode === 'vmc';
    const d_prime = Math.max(0.1, 1.0 - d_eff_nom);
    const k_ridley_den = 1.0 + ((r_load * (0.5 / f_sw)) / Math.max(1e-8, l_out_H)) * ((1.0 + slope_m) * d_prime - 0.5);
    const k_gain = isVmc
      ? (v_in_nom / Math.max(0.5, nps)) / 2.5
      : (nps * n_cs * r_load) / (Math.max(0.05, r_cs_ohm) * Math.max(1.2, k_ridley_den) * 2.0);

    const f_opto_pole_hz = Math.max(1000.0, f_opto_pole_khz * 1000.0);
    const f_c_rec_hz = Math.max(800.0, Math.min(f_eff / 10.0, f_z_esr_hz * 0.5, f_opto_pole_hz * 1.1));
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
      if (isVmc) {
        const q_lc = Math.max(0.5, r_load / Math.sqrt(Math.max(1e-6, l_out_H / c_out_F)));
        const wr = fHz / f_lc_hz;
        const glc = cDiv([1.0, w * c_out_F * r_esr], [1.0 - wr * wr, wr / q_lc]);
        const tot = cMul([k_gain, 0.0], glc);
        const mag = Math.hypot(tot[0], tot[1]);
        return { mag, magDb: 20.0 * Math.log10(Math.max(1e-6, mag)), phaseDeg: (Math.atan2(tot[1], tot[0]) * 180.0) / Math.PI };
      }
      const gf = cDiv([1.0, w * c_out_F * r_esr], [1.0, w * (r_load + r_esr) * c_out_F]);
      const ratio = fHz / Math.max(1000.0, f_sam_hz);
      const g_sam = cDiv([1.0, 0.0], [1.0 - ratio * ratio, ratio / 0.7]);
      const tot = cMul([k_gain, 0.0], cMul(gf, g_sam));
      const mag = Math.hypot(tot[0], tot[1]);
      return { mag, magDb: 20.0 * Math.log10(Math.max(1e-6, mag)), phaseDeg: (Math.atan2(tot[1], tot[0]) * 180.0) / Math.PI };
    }

    const r_pullup_ohm = r_pullup_kohm * 1000.0;
    const plFc = evalPlant(f_c_hz);
    const f_zero_hz = isVmc
      ? Math.max(80.0, Math.min(f_lc_hz * 0.7, f_c_hz / 4.0))
      : Math.max(50.0, Math.min(f_p_filt_hz * 1.2, f_c_hz / 4.0));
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

    const evalComp = fHz => {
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
      const cp = evalComp(fHz);
      bodeCurve.push({
        f_hz: fHz,
        plant_db: pl.magDb,
        comp_db: cp.compDb,
        loop_db: pl.magDb + cp.compDb,
        loop_deg: pl.phaseDeg + cp.compPhaseDeg
      });
    }
    const atFc = evalComp(f_c_hz);
    const phase_margin_deg = Math.max(10.0, Math.min(90.0, plFc.phaseDeg + atFc.compPhaseDeg));

    return {
      k_gain,
      f_p_filt_hz: isVmc ? f_lc_hz : f_p_filt_hz,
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
    const rect_mode = raw.rect_mode === 'diode' ? 'diode' : 'sr';
    const ctrl_mode = raw.ctrl_mode === 'vmc' ? 'vmc' : 'pcmc';
    const isSr = rect_mode === 'sr';

    return {
      sec_type,
      rect_mode,
      ctrl_mode,
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      i_out_lim: numOr(raw.i_out_lim, Number((i_out * 1.12).toFixed(1))),
      f_sw: numOr(raw.f_sw_khz, 100.0) * 1000.0,
      d_eff_target_pct: numOr(raw.d_eff_target_pct, 72.0),
      eff_pct: numOr(raw.eff_pct, isSr ? 95.0 : 92.5),
      k_ind_pct: numOr(raw.k_ind_pct, 25.0),
      nps_override: numOr(raw.nps_override, 0.0),
      l_out_chosen_uH: numOr(raw.l_out_chosen_uH, 0.0),
      l_mag_uH: numOr(raw.l_mag_uH, 1200.0),
      l_sh_uH: numOr(raw.l_sh_uH, 26.0),
      l_lkg_uH: numOr(raw.l_lkg_uH, 2.5),
      v_d_rect: numOr(raw.v_d_rect, isSr ? 0.1 : 0.55),
      sr_rds_mohm: numOr(raw.sr_rds_mohm, 3.2),
      sr_parallel: numOr(raw.sr_parallel, 1),
      sr_qg_nC: numOr(raw.sr_qg_nC, 28.0),
      q_main_rds_mohm: numOr(raw.q_main_rds_mohm, 150.0),
      q_main_qg_nC: numOr(raw.q_main_qg_nC, 35.0),
      q_main_coss_pF: numOr(raw.q_main_coss_pF, 180.0),
      c_xfmr_pF: numOr(raw.c_xfmr_pF, 120.0),
      t_dead_ns: numOr(raw.t_dead_ns, 0.0),
      l_out_dcr_mohm: numOr(raw.l_out_dcr_mohm, 1.2),
      r_dc_pri_mohm: numOr(raw.r_dc_pri_mohm, 0.0),
      r_dc_sec_mohm: numOr(raw.r_dc_sec_mohm, 0.0),
      xfmr_p_core_W: numOr(raw.xfmr_p_core_W, 0.0),
      delta_vout_mv: numOr(raw.delta_vout_mv, isSr ? 60.0 : 100.0),
      r_esr_mohm: numOr(raw.r_esr_mohm, isSr ? 2.5 : 5.0),
      c_out_chosen_uF: numOr(raw.c_out_chosen_uF, 0.0),
      delta_i_step_pct: numOr(raw.delta_i_step_pct, 50.0),
      delta_v_os_mv: numOr(raw.delta_v_os_mv, Math.max(200.0, v_out * 25.0)),
      delta_vin_pct: numOr(raw.delta_vin_pct, 2.0),
      n_cs: numOr(raw.n_cs, 100.0),
      v_cs_limit: numOr(raw.v_cs_limit, 2.5),
      r_cs_ohm: numOr(raw.r_cs_ohm, 0.0),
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
      margin_v_sec: numOr(raw.margin_v_sec, 1.50)
    };
  }

  function calculate(inp) {
    if (inp.v_in_min <= 0 || inp.v_in_nom < inp.v_in_min || inp.v_in_max < inp.v_in_nom) {
      throw new Error('Require 0 < Vin(min) <= Vin(nom) <= Vin(max).');
    }
    if (inp.v_out <= 0 || inp.i_out <= 0 || inp.f_sw <= 0) {
      throw new Error('V_out, I_out, and per-switch f_sw must be positive.');
    }
    if (inp.d_eff_target_pct <= 15 || inp.d_eff_target_pct >= 95) {
      throw new Error('Target effective secondary duty D_eff must lie strictly inside (15%, 95%).');
    }

    const validation_flags = [];
    const isSr = inp.rect_mode === 'sr';
    const isFullBridge = inp.sec_type === 'full_bridge';
    const isVmc = inp.ctrl_mode === 'vmc';

    const { v_in_min, v_in_nom, v_in_max, v_out, i_out, i_out_lim, f_sw } = inp;
    const f_eff = 2.0 * f_sw;
    const p_out = v_out * i_out;
    const eff = Math.min(0.99, Math.max(0.50, inp.eff_pct / 100.0));
    const d_eff_target = inp.d_eff_target_pct / 100.0;

    // 1. Inductive Divider L_p / (L_p + L_sh), Turns Ratio & Duty-Cycle Loss
    const l_p_uH = Math.max(20.0, inp.l_mag_uH);
    const l_sh_uH = Math.max(0.1, inp.l_sh_uH);
    const l_res_tot_uH = l_sh_uH + Math.max(0.0, inp.l_lkg_uH);
    const l_res_tot_H = l_res_tot_uH * 1e-6;
    // Poster inductive voltage divider across primary T1 & shim inductor L_sh
    const k_div = l_p_uH / (l_p_uH + l_sh_uH);

    const n_sr_par = Math.max(1, Math.round(inp.sr_parallel));
    const r_sr_eff = (inp.sr_rds_mohm / 1000.0) / n_sr_par;
    const v_rect_drop_single = isSr ? i_out * r_sr_eff : inp.v_d_rect;
    const v_sec_drop = (isFullBridge ? 2.0 : 1.0) * v_rect_drop_single;

    // Poster Eq: D_eff = (V_out + V_drop) * (Np / Ns) / (Vin * Lp / (Lp + Lsh))
    const nps_ideal = (v_in_min * k_div * d_eff_target) / (v_out + v_sec_drop);
    const nps = inp.nps_override > 0 ? inp.nps_override : Math.max(0.5, Number(nps_ideal.toFixed(1)));

    const d_eff_max = ((v_out + v_sec_drop) * nps) / (v_in_min * k_div);
    const d_eff_nom = ((v_out + v_sec_drop) * nps) / (v_in_nom * k_div);
    const d_eff_min = ((v_out + v_sec_drop) * nps) / (v_in_max * k_div);

    // Phase-Shift Primary Duty Loss across L_res = L_sh + L_lk during polarity reversal:
    // dD_loss = 4 * L_res * f_sw * (I_out / N) / (Vin * k_div)
    const i_pri_load = i_out / nps;
    const d_loss_vmin = (4.0 * l_res_tot_H * f_sw * i_pri_load) / (v_in_min * k_div);
    const d_loss_vnom = (4.0 * l_res_tot_H * f_sw * i_pri_load) / (v_in_nom * k_div);
    const d_loss_vmax = (4.0 * l_res_tot_H * f_sw * i_pri_load) / (v_in_max * k_div);

    const d_cmd_max = d_eff_max + d_loss_vmin;
    const d_cmd_min = d_eff_min + d_loss_vmax;
    const phase_shift_max_deg = d_cmd_max * 180.0;
    const phase_shift_min_deg = d_cmd_min * 180.0;

    if (d_cmd_max >= 0.96) {
      validation_flags.push({
        type: 'danger',
        title: 'Phase-Shift Command Duty Saturates (>= 96%) Under Low-Line Load',
        message: `D_eff (${(d_eff_max * 100).toFixed(1)}%) + Shim Duty Loss (${(d_loss_vmin * 100).toFixed(1)}%) = ${(d_cmd_max * 100).toFixed(1)}% at Vin(min)=${v_in_min} V. Reduce Np/Ns turns ratio or reduce shim L_sh.`
      });
    } else if (d_cmd_max > 0.90) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Phase-Shift Headroom Near 180 deg Ceiling',
        message: `Commanded D_phi = ${(d_cmd_max * 100).toFixed(1)}% (${phase_shift_max_deg.toFixed(0)} deg) leaves limited transient regulation headroom at Vin(min).`
      });
    }

    // 2. Output Inductor L1 & Output Capacitor @ 2*f_sw (Poster: t_on = 0.5*D_eff*Ts, t_off = 0.5*(1 - D_eff)*Ts)
    const d_eff_wf = Math.min(0.92, d_eff_max);
    const delta_i_target = Math.max(0.2, i_out * (inp.k_ind_pct / 100.0));
    const v_freewheel = isSr ? v_out : (v_out + v_rect_drop_single);
    const l_out_min_H = (v_freewheel * Math.max(0.04, 1.0 - d_eff_min)) / (delta_i_target * f_eff);
    const l_out_rec_uH = findStandardInductorSmall_uH(l_out_min_H * 1e6);
    const l_out_chosen_uH = inp.l_out_chosen_uH > 0 ? inp.l_out_chosen_uH : l_out_rec_uH;
    const l_out_H = l_out_chosen_uH * 1e-6;

    const delta_i_lo_max = (v_freewheel * Math.max(0.04, 1.0 - d_eff_min)) / (l_out_H * f_eff);
    const delta_i_lo_min = (v_freewheel * Math.max(0.02, 1.0 - d_eff_wf)) / (l_out_H * f_eff);
    const i_lo_pk = i_out + delta_i_lo_min / 2.0;
    const i_lo_val = Math.max(0.0, i_out - delta_i_lo_min / 2.0);
    const i_lo_pk_lim = i_out_lim + delta_i_lo_max / 2.0;
    const i_lo_rms = Math.sqrt(i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0);
    const p_lout_cu = i_lo_rms * i_lo_rms * (inp.l_out_dcr_mohm / 1000.0);

    // Output Cap (2*f_sw ripple & step overshoot)
    const delta_v_out = Math.max(0.005, inp.delta_vout_mv / 1000.0);
    const c_out_rip_F = delta_i_lo_max / (8.0 * f_eff * delta_v_out);
    const esr_out_max_mohm = (delta_v_out / Math.max(0.05, delta_i_lo_max)) * 1000.0;
    const delta_i_step = Math.max(0.5, i_out * (inp.delta_i_step_pct / 100.0));
    const delta_v_os = Math.max(0.02, inp.delta_v_os_mv / 1000.0);
    const c_out_tran_F = (l_out_H * delta_i_step * delta_i_step) / (Math.pow(v_out + delta_v_os, 2) - v_out * v_out);
    const c_out_min_F = Math.max(c_out_rip_F, c_out_tran_F);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : std.findStandardCap_uF(c_out_min_F * 1e6);
    const i_cout_rms = delta_i_lo_max / Math.sqrt(12.0);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.5);

    if (inp.r_esr_mohm > esr_out_max_mohm * 1.15) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Capacitor ESR Exceeds 2*f_sw Ripple Target',
        message: `C_out ESR (${inp.r_esr_mohm} mOhm) > max allowed ${esr_out_max_mohm.toFixed(1)} mOhm for ${inp.delta_vout_mv} mV ripple. Parallel more low-ESR capacitors (e.g. 5x 1500 uF bank).`
      });
    }

    // 3. Switch Q1-Q4 & Rectifier Voltage Stress (Poster PSFB Eqs)
    // Poster: V_Q1 = Vin; V_D1 = (2 * Vin * Lp / (Lp + Ls)) * (Ns / Np) - Vf (Center-Tap)
    const v_q1_max = v_in_max;
    const v_fet_rec = std.findStandardVoltageRating(v_q1_max, inp.margin_v_fet);
    const v_rect_drop_piv = isSr ? 0.0 : inp.v_d_rect;
    const v_sec_base_max = (v_in_max * k_div) / nps;
    const v_sec_base_min = (v_in_min * k_div) / nps;
    const v_d1_piv = Math.max(0.5, (isFullBridge ? 1.0 : 2.0) * v_sec_base_max - v_rect_drop_piv);
    const v_d1_vmin = Math.max(0.5, (isFullBridge ? 1.0 : 2.0) * v_sec_base_min - v_rect_drop_piv);
    const v_sec_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_sec);

    // 4. Primary Magnetizing, Bipolar Currents & ZVS / LVS Transition Physics (TIDU248 Sec 2.3)
    const i_mag_pp = (v_in_min * k_div * 0.5 * d_eff_wf) / (f_sw * (l_p_uH * 1e-6));
    const i_mag_pk = 0.5 * i_mag_pp;
    const i_pri_pk = i_lo_pk / nps + i_mag_pk;
    const i_pri_val = Math.max(0.0, i_lo_val / nps - i_mag_pk);
    const i_pri_cl_pk = i_lo_pk_lim / nps + i_mag_pk;

    // Each primary leg carries 50% duty (~0.5*T) active + circulating freewheel I_pri:
    // I_pri_rms ~ sqrt(I_pri_active^2 * D_eff + I_circ^2 * (1 - D_eff)), each FET Q1-Q4 ~ I_pri_rms / sqrt(2)
    const i_pri_circ = Math.max(0.05, 0.85 * i_pri_val + 0.5 * i_mag_pk);
    const i_pri_rms = Math.sqrt(
      d_eff_wf * (i_pri_load * i_pri_load + (Math.pow(delta_i_lo_min / nps + i_mag_pp, 2)) / 12.0) +
      Math.max(0.0, 1.0 - d_eff_wf) * i_pri_circ * i_pri_circ
    );
    const i_q1_rms = i_pri_rms / Math.SQRT2;

    // ZVS / LVS Energy Check:
    // Active-to-Passive leg (Q2-Q3): transitions at I_pri_pk with reflected L1 aiding ZVS down to light load.
    // Passive-to-Active leg (Q1-Q4): relies purely on L_sh + L_lk and circulating current at end of freewheel t_ph.
    const c_leg_eff_F = 2.0 * (inp.q_main_coss_pF * 1e-12) + (inp.c_xfmr_pF * 1e-12);
    const e_zvs_req_uJ = 0.5 * c_leg_eff_F * v_in_nom * v_in_nom * 1e6;
    const i_pri_p2a = i_load_a => Math.max(0.05, (i_load_a - 0.5 * delta_i_lo_min) / nps + i_mag_pk);
    const i_pri_p2a_full = i_pri_p2a(i_out);
    const e_ind_full_uJ = 0.5 * l_res_tot_H * i_pri_p2a_full * i_pri_p2a_full * 1e6;
    const e_ind_crit_Ipri = Math.sqrt((2.0 * (e_zvs_req_uJ * 1e-6)) / l_res_tot_H);
    const i_out_zvs_thresh = Math.min(i_out * 1.8, Math.max(0.5, (e_ind_crit_Ipri - i_mag_pk) * nps + 0.5 * delta_i_lo_min));
    const zvs_full_load_ok = e_ind_full_uJ >= e_zvs_req_uJ;
    const t_db_p2a_ns = (Math.PI / 2.0) * Math.sqrt(l_res_tot_H * c_leg_eff_F) * 1e9;
    const t_db_a2p_ns = Math.max(60.0, ((c_leg_eff_F * v_in_nom) / Math.max(0.25, i_pri_pk)) * 1e9 * 1.4);
    const t_db_used_ns = inp.t_dead_ns > 0 ? inp.t_dead_ns : Number(Math.min(500.0, Math.max(80.0, t_db_p2a_ns)).toFixed(0));

    if (!zvs_full_load_ok) {
      validation_flags.push({
        type: 'warning',
        title: 'Shim Energy Below Full-Load Passive-Leg ZVS Threshold',
        message: `E_ind (${e_ind_full_uJ.toFixed(1)} uJ) < E_ZVS (${e_zvs_req_uJ.toFixed(1)} uJ) @ Vin_nom=${v_in_nom} V. Increase L_sh above ${((2.0 * e_zvs_req_uJ) / (i_pri_p2a_full * i_pri_p2a_full)).toFixed(1)} uH or lower C_oss.`
      });
    }

    // 5. Secondary Currents & Rectifier Loss
    const i_rect_avg = 0.5 * i_out;
    const i_rect_rms = isFullBridge
      ? Math.sqrt(0.5 * (i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0))
      : Math.sqrt(0.5 * d_eff_wf * (i_out * i_out) + (1.0 - d_eff_wf) * 0.25 * i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0);
    const r_sr_single_ohm = (inp.sr_rds_mohm * 1.30) / 1000.0; // Hot Tj=100C Rds(on) factor
    const p_rect_cond = isSr
      ? (isFullBridge ? 4.0 : 2.0) * (i_rect_rms * i_rect_rms * (r_sr_single_ohm / n_sr_par))
      : (isFullBridge ? 2.0 : 1.0) * i_out * inp.v_d_rect;
    const p_rect_drv = isSr ? (isFullBridge ? 4.0 : 2.0) * n_sr_par * (inp.sr_qg_nC * 1e-9) * inp.v_drv * f_sw : 0.0;
    const p_rect_tot = p_rect_cond + p_rect_drv;

    // 6. Bipolar Transformer Core Selection (Volt-Second Transformer Kg & Integer Winding Turns)
    const b_design_T = inp.b_max_T > 0 ? inp.b_max_T : 0.16;
    const ku_used = inp.k_u > 0 ? inp.k_u : 0.40;
    const lambda_xfmr_Wb = (v_in_nom * k_div * 0.5 * d_eff_nom) / f_sw;
    const i_sec_xfmr_rms = isFullBridge ? i_rect_rms : Math.SQRT2 * i_rect_rms;
    const i_rms_tot_xfmr = i_pri_rms + i_sec_xfmr_rms / nps;
    // Scale magnetizing volt-seconds equivalently into Kg check for true power-rating core selection (Erickson Eq. 15.27)
    const l_m_kg_equiv_H = lambda_xfmr_Wb / Math.max(0.25, i_rms_tot_xfmr * 0.25);
    const i_pk_kg = Math.max(i_mag_pk, (1.6 * lambda_xfmr_Wb) / Math.max(l_p_uH * 1e-6, l_m_kg_equiv_H));
    const mag = suite.designMagnetics({
      l_m_H: Math.max(l_p_uH * 1e-6, l_m_kg_equiv_H),
      i_rms_tot: i_rms_tot_xfmr,
      i_pri_rms,
      i_sec_rms: i_sec_xfmr_rms,
      ns_np: 1.0 / nps,
      i_pk: i_pk_kg,
      f_sw,
      b_max_T: b_design_T,
      k_u: ku_used,
      p_cu_budget_W: Math.max(0.8, p_out * 0.006),
      ae_mm2_override: inp.core_ae_mm2,
      ve_mm3_override: inp.core_ve_mm3,
      k_u_override: inp.k_u
    });
    const n_pri_faraday = Math.max(4, Math.ceil((v_in_max * k_div * 0.5 * d_eff_min) / (2.0 * b_design_T * f_sw * (mag.core.ae_mm2 * 1e-6))));
    // Choose smallest integer secondary & primary turns >= n_pri_faraday matching Np/Ns within <= 1.5%
    let bestPri = n_pri_faraday;
    let bestSec = Math.max(1, Math.round(n_pri_faraday / nps));
    let bestErr = Infinity;
    for (let s = Math.max(1, Math.floor(n_pri_faraday / (nps * 1.15))); s <= Math.max(2, Math.ceil(n_pri_faraday / nps) + 3); s++) {
      const pCand = Math.max(n_pri_faraday, Math.round(s * nps));
      const err = Math.abs(pCand / s - nps) / nps;
      if (err < bestErr - 1e-4) {
        bestErr = err;
        bestPri = pCand;
        bestSec = s;
        if (err <= 0.015) break;
      }
    }
    mag.n_pri = bestPri;
    mag.n_sec = bestSec;
    const b_ac_T = (v_in_nom * k_div * 0.5 * d_eff_nom) / (2.0 * mag.n_pri * (mag.core.ae_mm2 * 1e-6) * f_sw);
    mag.b_max_mT = Number((b_ac_T * 1000.0).toFixed(1));

    const w_tfe_g = mag.core.ve_mm3 * 4.8e-3;
    const p_xfmr_core_steinmetz = 0.25 * Math.pow(f_sw / 100e3, 1.45) * Math.pow(b_ac_T / 0.16, 2.2) * (mag.core.ve_mm3 / 5000.0);
    const p_xfmr_core_an108 = 8.64e-7 * Math.pow(f_sw, 1.834) * Math.pow(b_ac_T, 2.1122) * w_tfe_g * 1e-3;
    const p_xfmr_core = inp.xfmr_p_core_W > 0 ? inp.xfmr_p_core_W : Number(Math.max(0.15, 0.5 * (p_xfmr_core_steinmetz + p_xfmr_core_an108)).toFixed(2));
    const r_dc_pri_ohm = inp.r_dc_pri_mohm > 0 ? inp.r_dc_pri_mohm / 1000.0 : mag.r_dc_pri_mohm / 1000.0;
    const r_dc_sec_ohm = inp.r_dc_sec_mohm > 0 ? inp.r_dc_sec_mohm / 1000.0 : mag.r_dc_sec_mohm / 1000.0;
    const p_xfmr_cu = (i_pri_rms * i_pri_rms * r_dc_pri_ohm) + ((isFullBridge ? 1.0 : 2.0) * i_rect_rms * i_rect_rms * r_dc_sec_ohm);
    const p_shim_loss = 0.65 + i_pri_rms * i_pri_rms * 0.12; // Shim L_sh copper (skin+DCR) + high-freq core loss
    const p_lout_core = 0.45 + 0.015 * delta_i_lo_max * delta_i_lo_max; // L1 AC core & HF winding loss
    const p_xfmr_tot = p_xfmr_core + p_xfmr_cu + p_shim_loss;

    // 7. Full-Bridge MOSFET Loss Breakdown (4x FETs with ZVS Credit above I_crit + hot Rds(on) + clamp/dead-time diode drop)
    function legSwitchLossFraction(i_load_a) {
      const ip2a = i_pri_p2a(i_load_a);
      const e_avail = 0.5 * l_res_tot_H * ip2a * ip2a * 1e6;
      // Passive-to-active leg Q1-Q4 transitions smoothly from LVS (~42% Coss loss) to full ZVS when e_avail >= e_zvs_req_uJ
      const p2a_sw_frac = Math.max(0.0, Math.min(0.45, 0.45 * (1.0 - e_avail / Math.max(1e-3, e_zvs_req_uJ))));
      // Active-to-passive leg Q2-Q3 retains ZVS down to ~10% load via Lo current reflection
      const a2p_sw_frac = i_load_a >= 0.1 * i_out ? 0.04 : 0.22;
      return { a2p_sw_frac, p2a_sw_frac, e_avail };
    }

    const swAtFull = legSwitchLossFraction(i_out);
    const r_q_hot_ohm = (inp.q_main_rds_mohm * 1.40) / 1000.0; // Hot Tj=100C Rds(on) factor (~1.4x)
    const p_q_cond_4 = 4.0 * (i_q1_rms * i_q1_rms * r_q_hot_ohm);
    const p_coss_single_hard = 0.5 * (inp.q_main_coss_pF * 1e-12) * v_in_nom * v_in_nom * f_sw;
    const p_dead_diode = 2.0 * (t_db_used_ns * 1e-9) * f_sw * i_pri_pk * 1.1 * 2.0; // Freewheel body-diode drop during dead-time
    const p_clamp_ring = 1.2 + (isSr ? 0.8 : 0.3) * (i_pri_pk / 3.0); // Primary clamp / secondary ringing damping
    const p_q_sw_4 = 2.0 * p_coss_single_hard * (swAtFull.a2p_sw_frac + swAtFull.p2a_sw_frac) + p_dead_diode + p_clamp_ring;
    const p_drv_4 = 4.0 * (inp.q_main_qg_nC * 1e-9) * inp.v_drv * f_sw;
    const p_q_tot = p_q_cond_4 + p_q_sw_4 + p_drv_4;

    // 8. Current Transformer Sensing (e.g. 1:100 CT + Burden) & Optional VMC Blocking Cap C_blk
    const n_cs = Math.max(10.0, inp.n_cs);
    const r_cs_max_ohm = (inp.v_cs_limit * n_cs) / Math.max(0.1, i_pri_cl_pk);
    const r_cs_rec_ohm = findStandardOhm(r_cs_max_ohm);
    const r_cs_used_ohm = inp.r_cs_ohm > 0 ? inp.r_cs_ohm : r_cs_rec_ohm;
    const p_cs_W = Math.pow(i_pri_rms / n_cs, 2) * (r_cs_used_ohm + 2.0);
    const dv_l_dt_V_us = (v_freewheel * r_cs_used_ohm) / (nps * (l_out_H * 1e6) * n_cs);
    const v_slope_needed_V = (0.5 * d_eff_wf / (f_sw * 1e-6)) * inp.slope_m * Math.max(0.001, dv_l_dt_V_us);

    // Input Cap & Optional VMC Blocking Cap (2 * f_sw ripple)
    const i_in_dc = p_out / (eff * v_in_min);
    const delta_v_in = Math.max(0.2, v_in_min * (inp.delta_vin_pct / 100.0));
    const i_cin_rms = Math.sqrt(Math.max(0.01, d_eff_wf * Math.pow(i_pri_load - i_in_dc, 2) + Math.max(0.0, 1.0 - d_eff_wf) * i_in_dc * i_in_dc));
    const c_in_min_F = Math.max(1e-7, (Math.abs(i_pri_load - i_in_dc) * (0.5 * d_eff_wf / f_sw)) / delta_v_in);
    const c_in_rec_uF = Math.max(10, std.findStandardCap_uF(c_in_min_F * 1e6));
    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);
    const c_blk_rec_uF = Math.max(1.0, Number((((i_pri_load * (0.5 * d_eff_wf / f_sw)) / Math.max(1.0, 0.05 * v_in_min)) * 1e6).toFixed(1)));

    // 9. Efficiency, ZVS Energy Curve & Stress Sweep
    const p_loss_full = p_lout_cu + p_lout_core + p_rect_tot + p_xfmr_tot + p_q_tot + p_cs_W;
    const eff_calc = p_out / (p_out + p_loss_full);

    const lossCurve = [];
    const zvsCurve = [];
    for (let i = 1; i <= 20; i++) {
      const i_ld = Math.max(0.5, (i_out * i) / 20);
      const p_ld = v_out * i_ld;
      const ipri_ld = i_ld / nps;
      const circ_ld = Math.max(0.05, 0.85 * ipri_ld + 0.5 * i_mag_pk);
      const ipri_rms_ld = Math.sqrt(d_eff_nom * ipri_ld * ipri_ld + Math.max(0.0, 1.0 - d_eff_nom) * circ_ld * circ_ld);
      const iq_rms_ld = ipri_rms_ld / Math.SQRT2;
      const swLd = legSwitchLossFraction(i_ld);

      const l_cu = (i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0) * (inp.l_out_dcr_mohm / 1000.0) + p_lout_core;
      const rect_rms_ld = Math.sqrt(0.5 * d_eff_nom * i_ld * i_ld + (1.0 - d_eff_nom) * 0.25 * i_ld * i_ld + (delta_i_lo_max * delta_i_lo_max) / 12.0);
      const rec_l = isSr
        ? (isFullBridge ? 4 : 2) * rect_rms_ld * rect_rms_ld * (r_sr_single_ohm / n_sr_par) + p_rect_drv
        : (isFullBridge ? 2 : 1) * i_ld * inp.v_d_rect;
      const q_l = 4.0 * iq_rms_ld * iq_rms_ld * r_q_hot_ohm +
        2.0 * p_coss_single_hard * (swLd.a2p_sw_frac + swLd.p2a_sw_frac) + p_drv_4 +
        0.95 + (ipri_ld / Math.max(0.2, i_pri_load)) * (p_dead_diode + p_clamp_ring);
      const xf_l = p_xfmr_core + ipri_rms_ld * ipri_rms_ld * (r_dc_pri_ohm + 0.12) + 0.65 + (isFullBridge ? 1 : 2) * rect_rms_ld * rect_rms_ld * r_dc_sec_ohm;
      const p_tot = l_cu + rec_l + q_l + xf_l + Math.pow(ipri_rms_ld / n_cs, 2) * (r_cs_used_ohm + 2.0);

      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
      zvsCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        e_ind_uJ: Number(swLd.e_avail.toFixed(2)),
        e_zvs_uJ: Number(e_zvs_req_uJ.toFixed(2))
      });
    }
    const peak_eff_pct = Math.max(...lossCurve.map(pt => pt.eff_pct));

    const stressCurve = [];
    for (let i = 0; i <= 24; i++) {
      const vin = v_in_min + ((v_in_max - v_in_min) * i) / 24;
      const dEffOp = ((v_out + v_sec_drop) * nps) / (vin * k_div);
      const dLossOp = (4.0 * l_res_tot_H * f_sw * i_pri_load) / (vin * k_div);
      const dCmdOp = Math.min(0.99, dEffOp + dLossOp);
      const vD1Op = Math.max(0.5, (isFullBridge ? 1.0 : 2.0) * ((vin * k_div) / nps) - v_rect_drop_piv);
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        v_q1_pk: Number(vin.toFixed(2)),
        v_d1_pk: Number(vD1Op.toFixed(2)),
        d_eff_pct: Number((dEffOp * 100.0).toFixed(2)),
        d_cmd_pct: Number((dCmdOp * 100.0).toFixed(2))
      });
    }

    // 10. Loop Compensation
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
      f_c_override_khz: inp.f_c_comp_khz,
      ctrl_mode: inp.ctrl_mode,
      v_in_nom,
      slope_m: inp.slope_m,
      d_eff_nom
    });

    const bom = [
      {
        stage: 'Primary',
        component: 'Full-Bridge ZVS MOSFETs (Q1-Q4)',
        calculated_stress: `V_Q1..Q4 = ${v_q1_max.toFixed(0)} V | I_Q(rms) = ${i_q1_rms.toFixed(2)} A | I_pk = ${i_pri_pk.toFixed(2)} A`,
        recommended_part: `4x ${v_fet_rec} V Fast-Body-Diode FET (<= ${inp.q_main_rds_mohm} mOhm, C_oss ~ ${inp.q_main_coss_pF} pF)`,
        notes: `${zvs_full_load_ok ? 'ZVS met at full load' : 'Partial ZVS'}; Dead-times t_db ~ ${t_db_used_ns} ns | Loss = ${p_q_tot.toFixed(2)} W`
      },
      {
        stage: 'Primary ZVS',
        component: `Shim Inductor (L_sh) + Clamp Diodes + ${isVmc ? 'VMC C_blk' : 'PCMC'}`,
        calculated_stress: `L_sh = ${l_sh_uH.toFixed(1)} uH (E_ind = ${e_ind_full_uJ.toFixed(1)} uJ vs ${e_zvs_req_uJ.toFixed(1)} uJ req) | dD_loss = ${(d_loss_vmin * 100).toFixed(1)}%`,
        recommended_part: `${l_sh_uH.toFixed(1)} uH Shim Inductor (>= ${Math.ceil(i_pri_cl_pk * 1.15)} A_sat) + 2x ${v_fet_rec} V Fast Clamp Diodes${isVmc ? ` + ${c_blk_rec_uF} uF Film C_blk` : ''}`,
        notes: 'Clamp diodes return leakage ringing to DC bus without dissipative snubbers'
      },
      {
        stage: 'Transformer',
        component: `Main Power XFMR (${mag.n_pri}:${mag.n_sec}${isFullBridge ? '' : '+' + mag.n_sec}T)`,
        calculated_stress: `Np/Ns = ${nps.toFixed(1)}:1 (k_div = ${k_div.toFixed(3)}) | +/-${b_ac_T.toFixed(2)} T | I_pri(rms) = ${i_pri_rms.toFixed(2)} A`,
        recommended_part: `${mag.core.name} Ferrite Core (L_p = ${l_p_uH} uH, AWG #${mag.awg_pri}/#${mag.awg_sec})`,
        notes: `Core ${p_xfmr_core.toFixed(2)} W + Cu ${(p_xfmr_cu + p_shim_loss).toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: isSr
          ? (isFullBridge ? 'Full-Bridge Sync SR MOSFETs (4x)' : 'Center-Tap Sync SR MOSFETs (Q5, Q6)')
          : (isFullBridge ? 'Full-Bridge Rectifier Diodes' : 'Center-Tap Rectifiers (D1, D2)'),
        calculated_stress: `V_PIV = ${v_d1_piv.toFixed(1)} V, I_avg = ${i_rect_avg.toFixed(1)} A, I_rms = ${i_rect_rms.toFixed(1)} A`,
        recommended_part: isSr
          ? `${isFullBridge ? '4x' : '2x'} ${n_sr_par}p ${v_sec_rec} V Low-Rds SR FET (<= ${inp.sr_rds_mohm} mOhm)`
          : `${isFullBridge ? '4x' : '2x'} Schottky / Ultrafast (>= ${v_sec_rec} V, I_f >= ${Math.ceil(i_out)} A)`,
        notes: `Mode: ${isSr ? 'Adaptive Sync SR' : 'Diode'} | Loss = ${p_rect_tot.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: `Output Inductor L1 @ ${(f_eff / 1000).toFixed(0)} kHz`,
        calculated_stress: `L >= ${(l_out_min_H * 1e6).toFixed(2)} uH, dI = ${delta_i_lo_max.toFixed(2)} A, I_rms = ${i_lo_rms.toFixed(1)} A`,
        recommended_part: `${l_out_chosen_uH.toFixed(2)} uH High-Current Choke (I_sat >= ${Math.ceil(i_lo_pk_lim * 1.15)} A)`,
        notes: `2*f_sw ripple | DCR loss = ${p_lout_cu.toFixed(2)} W @ ${inp.l_out_dcr_mohm} mOhm`
      },
      {
        stage: 'Secondary / Bus',
        component: 'Output Capacitor Bank (C_out) & DC Bus Cap (C_in)',
        calculated_stress: `C_out >= ${(c_out_min_F * 1e6).toFixed(0)} uF (ESR <= ${esr_out_max_mohm.toFixed(1)} mOhm) | I_Cin(rms) = ${i_cin_rms.toFixed(2)} A`,
        recommended_part: `${c_out_rec_uF} uF / ${v_cout_rating} V Output + ${c_in_rec_uF} uF / ${v_cin_rating} V DC Bus`,
        notes: `${delta_i_step.toFixed(0)} A step <= ${(delta_v_os * 1000).toFixed(0)} mV | 2*f_sw ripple`
      },
      {
        stage: 'Control / CS',
        component: `Current Transformer (${n_cs}:1 CT) & ${isVmc ? 'VMC' : 'PCMC'} Loop`,
        calculated_stress: `I_pk(CL) = ${i_pri_cl_pk.toFixed(2)} A -> R_cs = ${r_cs_used_ohm.toFixed(1)} Ohm | Slope ${(v_slope_needed_V * 1000).toFixed(0)} mV`,
        recommended_part: `1:${n_cs} CT + ${r_cs_used_ohm.toFixed(1)} Ohm Burden | R_fb=${comp.r_fb_kohm.toFixed(1)}k, C_z=${comp.c_zero_nF.toFixed(1)}nF`,
        notes: `${isVmc ? 'VMC phase-shift loop (use series C_blk)' : 'Cycle-by-cycle PCMC flux balance'}; PM = ${comp.phase_margin_deg.toFixed(0)} deg`
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      PSFB: {
        isSr,
        isFullBridge,
        isVmc,
        secLabel: isFullBridge ? 'Full-Bridge' : 'Center-Tap',
        rectLabel: isSr ? 'Sync SR' : 'Diode',
        ctrlLabel: isVmc ? 'VMC' : 'PCMC',
        v_in_min,
        v_in_nom,
        v_in_max,
        v_out,
        i_out,
        i_out_lim,
        p_out,
        f_sw,
        f_eff,
        l_p_uH,
        l_sh_uH,
        l_res_tot_uH,
        k_div,
        v_sec_drop,
        v_freewheel,
        nps_ideal,
        nps,
        d_eff_min,
        d_eff_nom,
        d_eff_max,
        d_eff_wf,
        d_loss_vmin,
        d_loss_vnom,
        d_loss_vmax,
        d_cmd_max,
        d_cmd_min,
        phase_shift_max_deg,
        phase_shift_min_deg,
        l_out_min_uH: l_out_min_H * 1e6,
        l_out_rec_uH,
        l_out_chosen_uH,
        delta_i_lo_max,
        delta_i_lo_min,
        i_lo_pk,
        i_lo_val,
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
        v_q1_max,
        v_fet_rec,
        v_d1_piv,
        v_d1_vmin,
        v_sec_rec,
        i_mag_pp,
        i_mag_pk,
        i_pri_pk,
        i_pri_val,
        i_pri_cl_pk,
        i_pri_circ,
        i_pri_rms,
        i_q1_rms,
        e_zvs_req_uJ,
        e_ind_full_uJ,
        i_out_zvs_thresh,
        zvs_full_load_ok,
        t_db_res_ns: t_db_p2a_ns,
        t_db_p2a_ns,
        t_db_a2p_ns,
        t_db_used_ns,
        i_rect_avg,
        i_rect_rms,
        p_rect_cond,
        p_rect_drv,
        p_rect_tot,
        mag,
        b_ac_T,
        p_xfmr_core,
        r_dc_pri_ohm,
        r_dc_sec_ohm,
        p_xfmr_cu,
        p_shim_cu: p_shim_loss,
        p_shim_loss,
        p_lout_core,
        p_xfmr_tot,
        p_q_cond_4,
        p_q_sw_4,
        p_drv_4,
        p_q_tot,
        n_cs,
        r_cs_max_ohm,
        r_cs_used_ohm,
        p_cs_W,
        dv_l_dt_V_us,
        v_slope_needed_V,
        i_in_dc,
        i_cin_rms,
        c_in_rec_uF,
        v_cin_rating,
        c_blk_rec_uF,
        p_loss_full,
        eff_calc,
        peak_eff_pct,
        lossCurve,
        zvsCurve,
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
    const pb = data.PSFB;
    const bom = data.bom;
    const f_swK = pb.f_sw / 1000.0;
    const f_effK = pb.f_eff / 1000.0;

    const okBanner = {
      type: 'ok',
      title: `Phase-Shifted Full-Bridge Valid (${pb.secLabel} ${pb.rectLabel}, ${pb.ctrlLabel} @ ${(pb.eff_calc * 100).toFixed(1)}% Full / ${pb.peak_eff_pct.toFixed(1)}% Peak)`,
      message: `Np/Ns = ${pb.nps.toFixed(1)}:1 | D_eff = ${(pb.d_eff_min * 100).toFixed(1)}-${(pb.d_eff_max * 100).toFixed(1)}% + dD_loss ${(pb.d_loss_vmin * 100).toFixed(1)}% (${pb.phase_shift_max_deg.toFixed(0)} deg) | ZVS > ${pb.i_out_zvs_thresh.toFixed(1)} A | L1 @ ${f_effK.toFixed(0)} kHz.`
    };

    const metrics = [
      {
        title: 'Turns Ratio & Effective Duty',
        value: `${pb.nps.toFixed(1)} : 1`,
        unit: `D_eff ${(pb.d_eff_max * 100).toFixed(1)}%`,
        subtext: `D_cmd ${(pb.d_cmd_max * 100).toFixed(1)}% (${pb.phase_shift_max_deg.toFixed(0)} deg) | dD_loss ${(pb.d_loss_vmin * 100).toFixed(1)}%`
      },
      {
        title: 'ZVS Shim & Passive-Leg Threshold',
        value: `${pb.l_sh_uH.toFixed(1)} uH`,
        unit: `${pb.e_ind_full_uJ.toFixed(1)} uJ`,
        subtext: `Req ${pb.e_zvs_req_uJ.toFixed(1)} uJ | ZVS > ${pb.i_out_zvs_thresh.toFixed(1)} A (dbP2A ${pb.t_db_used_ns.toFixed(0)} / dbA2P ${pb.t_db_a2p_ns.toFixed(0)} ns)`
      },
      {
        title: 'Q1-Q4 Stress & Rectifier PIV',
        value: `${pb.v_q1_max.toFixed(0)} V / ${pb.v_d1_piv.toFixed(1)} V`,
        unit: `FET >= ${pb.v_fet_rec} V`,
        subtext: `${pb.rectLabel} >= ${pb.v_sec_rec} V | Loss ${pb.p_rect_tot.toFixed(2)} W`
      },
      {
        title: `2*f_sw Filter (${f_effK.toFixed(0)} kHz) & Eff`,
        value: `${pb.l_out_chosen_uH.toFixed(2)} uH / ${pb.c_out_rec_uF} uF`,
        unit: `${(pb.eff_calc * 100).toFixed(1)}%`,
        subtext: `Loss ${pb.p_loss_full.toFixed(2)} W | f_c ${(pb.comp.f_c_hz / 1000).toFixed(1)} kHz (PM ${pb.comp.phase_margin_deg.toFixed(0)} deg)`
      }
    ];

    // Exact 7-Channel Poster Phase-Shifted Full-Bridge Waveforms (0..2 Ts)
    // Half-cycle t1 = [0..0.5], t2 = [0.5..1.0]. Phase-shift freewheel gap t_ph = 0.5 * (1 - D_eff)
    const dHalf = 0.5 * pb.d_eff_wf;
    const tPh = Math.max(0.03, 0.5 - dHalf);
    const stepT = 0.005;
    const vLo = pb.i_lo_val;
    const vPk = pb.i_lo_pk;
    const vRectDrop = pb.isSr ? 0.1 : inp.v_d_rect;
    const iQ1Min = Math.max(0.1, pb.i_pri_val);
    const iQ1Max = Math.max(iQ1Min + 0.1, pb.i_pri_pk);
    const iQ1Neg = -Math.max(0.2, 0.7 * iQ1Min);

    const pwChannels = [
      {
        label: 'Primary Drive (PWM)',
        rangeText: `t_ph=${(tPh * 100).toFixed(0)}% | D_eff=${(pb.d_eff_wf * 100).toFixed(0)}%`,
        color: '#b91c1c',
        yMin: -0.08,
        yMax: 1.15,
        pts: [[0, 0], [tPh, 0], [tPh + stepT, 1], [0.5, 1], [0.5 + stepT, 0], [0.5 + tPh, 0], [0.5 + tPh + stepT, 1], [1.0, 1]]
      },
      {
        label: 'Q1 Voltage (V_DS 50%)',
        rangeText: `0 / ${pb.v_in_min.toFixed(0)} V`,
        color: '#b91c1c',
        yMin: -pb.v_in_min * 0.06,
        yMax: pb.v_in_min * 1.12,
        pts: [[0, 0], [0.5, 0], [0.5 + stepT, pb.v_in_min], [1.0, pb.v_in_min]]
      },
      {
        label: 'Q1 Current (I_Q1 ZVS)',
        rangeText: `${iQ1Neg.toFixed(2)} -> +${iQ1Max.toFixed(2)} A`,
        color: '#1d4ed8',
        zeroAxis: true,
        yMin: iQ1Neg * 1.25,
        yMax: iQ1Max * 1.15,
        pts: [
          [0, iQ1Neg], [tPh, iQ1Neg * 0.9], [tPh + stepT, iQ1Min], [0.5, iQ1Max], [0.5 + stepT, 0], [1.0 - stepT, 0], [1.0, iQ1Neg]
        ]
      },
      {
        label: 'Np Primary I_Np',
        rangeText: `+/-${iQ1Max.toFixed(2)} A (Circ in t_ph)`,
        color: '#1d4ed8',
        zeroAxis: true,
        yMin: -iQ1Max * 1.15,
        yMax: iQ1Max * 1.15,
        pts: [
          [0, -pb.i_pri_circ], [tPh, -pb.i_pri_circ * 0.85], [tPh + stepT, iQ1Min], [0.5, iQ1Max],
          [0.5 + stepT, pb.i_pri_circ], [0.5 + tPh, pb.i_pri_circ * 0.85], [0.5 + tPh + stepT, -iQ1Min], [1.0, -iQ1Max]
        ]
      },
      {
        label: 'Ns Sec & D1 Current',
        rangeText: `0 -> ${vPk.toFixed(1)} A`,
        color: '#1d4ed8',
        zeroAxis: true,
        yMin: 0,
        yMax: Math.max(1.0, vPk * 1.15),
        pts: [
          [0, 0], [tPh, 0], [tPh + stepT, vLo], [0.5, vPk], [0.5 + tPh, vLo], [0.5 + tPh + stepT, 0], [1.0, 0]
        ]
      },
      {
        label: 'D1 Voltage (V_AK)',
        rangeText: `0 / -${pb.v_d1_vmin.toFixed(1)} V`,
        color: '#b91c1c',
        zeroAxis: true,
        yMin: -pb.v_d1_vmin * 1.15,
        yMax: Math.max(2.0, pb.v_d1_vmin * 0.18),
        pts: [
          [0, vRectDrop], [0.5 + tPh, vRectDrop], [0.5 + tPh + stepT, -pb.v_d1_vmin], [1.0 - stepT, -pb.v_d1_vmin], [1.0, vRectDrop]
        ]
      },
      {
        label: `L1 Current @ ${f_effK.toFixed(0)} kHz`,
        rangeText: `${vLo.toFixed(1)} <-> ${vPk.toFixed(1)} A`,
        color: '#1d4ed8',
        yMin: Math.max(0, vLo * 0.72),
        yMax: Math.max(1.0, vPk * 1.12),
        pts: [
          [0, vPk], [tPh, vLo], [0.5, vPk], [0.5 + tPh, vLo], [1.0, vPk]
        ]
      }
    ];

    const chart = {
      kind: 'psfb',
      stressCurve: pb.stressCurve,
      lossCurve: pb.lossCurve,
      zvsCurve: pb.zvsCurve,
      i_out_zvs_thresh: pb.i_out_zvs_thresh,
      bodeCurve: pb.comp.bodeCurve,
      fcHz: pb.comp.f_c_hz,
      pmDeg: pb.comp.phase_margin_deg,
      waveform: {
        d_eff: pb.d_eff_wf,
        t_ph: tPh,
        v_in_min: pb.v_in_min,
        v_in_max: pb.v_in_max,
        v_q1_max: pb.v_q1_max,
        v_d1_vmax: pb.v_d1_piv,
        i_pri_pk: iQ1Max,
        i_pri_min: iQ1Min,
        i_pri_neg: iQ1Neg,
        i_pri_circ: pb.i_pri_circ,
        i_lo_val: vLo,
        i_lo_pk: vPk,
        isFullBridge: pb.isFullBridge
      },
      posterWaveforms: {
        phases: [
          { t0: 0, t1: tPh, color: 'rgba(148, 163, 184, 0.08)', label: 't_ph' },
          { t0: tPh, t1: 0.5, color: 'rgba(29, 78, 216, 0.055)', label: 'Active (Q1+Q2)' },
          { t0: 0.5, t1: 0.5 + tPh, color: 'rgba(148, 163, 184, 0.08)', label: 't_ph' },
          { t0: 0.5 + tPh, t1: 1.0, color: 'rgba(220, 38, 38, 0.045)', label: 'Active (Q3+Q4)' }
        ],
        channels: pwChannels,
        xLabel: `PSFB Switching Waveforms @ Vin(min)=${pb.v_in_min} V (Per-Switch f_sw = ${f_swK.toFixed(0)} kHz | Output = ${f_effK.toFixed(0)} kHz)`
      },
      charts: [
        { key: 'poster-waveforms', tabLabel: 'Poster Waveforms (7-Ch)', title: 'PSFB Poster Waveforms (PWM, V_Q1 50%, I_Q1 ZVS, Bipolar I_Np, I_D1, V_D1, I_L1 @ 2*f_sw)', badge: `${pb.secLabel} ${pb.rectLabel}`, renderer: 'renderPosterWaveformsChart' },
        { key: 'stress', tabLabel: 'Duty & Stress vs Vin', title: 'Effective Duty D_eff, Shim Duty-Loss (D_cmd) & Blocking Stress vs Vin', badge: `dD_loss = ${(pb.d_loss_vmin * 100).toFixed(1)}%`, renderer: 'renderPsfbStressChart' },
        { key: 'zvs', tabLabel: 'ZVS Energy vs Load', title: 'Passive-to-Active Leg ZVS Inductive Energy (E_ind) vs Leg Capacitance Requirement', badge: `ZVS > ${pb.i_out_zvs_thresh.toFixed(1)} A`, renderer: 'renderPsfbZvsChart' },
        { key: 'currents', tabLabel: 'ZVS Current Waveforms', title: 'Primary FET I_Q1 (w/ ZVS Negative Transition), Bipolar I_Np & 2*f_sw I_L1', badge: `t_ph = ${(tPh * 100).toFixed(0)}%`, renderer: 'renderPsfbCurrentChart' },
        { key: 'voltages', tabLabel: 'Primary V_AB & Rect PIV', title: 'Transformer V_AB (3-Level Phase-Shifted Bipolar) & Secondary Rectifier Blocking @ Vin(max)', badge: `V_D1 = ${pb.v_d1_piv.toFixed(1)} V`, renderer: 'renderPsfbVoltageChart' },
        { key: 'loss', tabLabel: 'Efficiency Curve', title: 'PSFB Efficiency & Power Loss Across Load Current (ZVS Credit + Sync SR)', badge: `${pb.peak_eff_pct.toFixed(1)}% Peak`, renderer: 'renderFlybackLossChart' },
        { key: 'bode', tabLabel: 'Loop Bode Plot', title: `${pb.ctrlLabel} Control Loop Bode Plot @ 2*f_sw = ${f_effK.toFixed(0)} kHz`, badge: `f_c = ${(pb.comp.f_c_hz / 1000).toFixed(1)} kHz`, renderer: 'renderFlybackBodeChart' }
      ]
    };

    const coreRows = [
      rowSpec('Turns Ratio, Effective Duty & Shim Loss', 'Np/Ns & D_eff', `${pb.nps.toFixed(1)}:1 | ${(pb.d_eff_min * 100).toFixed(1)}-${(pb.d_eff_max * 100).toFixed(1)}%`, `D_cmd = ${(pb.d_cmd_min * 100).toFixed(1)}-${(pb.d_cmd_max * 100).toFixed(1)}% (${pb.phase_shift_min_deg.toFixed(0)}-${pb.phase_shift_max_deg.toFixed(0)} deg) | k_div = ${pb.k_div.toFixed(3)}`, {
        params: [`Vin(min) = ${inp.v_in_min} V`, `Vin(max) = ${inp.v_in_max} V`, `V_out = ${pb.v_out} V`, `V_drop = ${pb.v_sec_drop.toFixed(2)} V`, `Np/Ns = ${pb.nps.toFixed(1)}`, `L_sh = ${pb.l_sh_uH} uH`, `L_p = ${pb.l_p_uH} uH`],
        formula: 'D_eff = (V_out + V_drop) / (Vin * L_p / (L_p + L_sh) * Ns / Np); dD_loss = 4*(L_sh + L_lk)*f_sw*(I_o/N)/(Vin*k_div)',
        calc: `Ideal Np/Ns=${pb.nps_ideal.toFixed(2)} -> ${pb.nps.toFixed(1)}:1 | D_eff=${(pb.d_eff_max * 100).toFixed(1)}% + dD_loss=${(pb.d_loss_vmin * 100).toFixed(1)}% = ${(pb.d_cmd_max * 100).toFixed(1)}%`
      }),
      rowSpec('Full-Bridge Switch Stress (Q1-Q4, 50% Legs)', 'V_Q1 = Vin', `${pb.v_q1_max.toFixed(1)} V`, `Fixed 50% per-leg duty | Recommend >= ${pb.v_fet_rec} V FETs (${inp.margin_v_fet}x)`, {
        params: [`Vin(min) = ${inp.v_in_min} V`, `Vin(max) = ${inp.v_in_max} V`, `Margin = ${inp.margin_v_fet}x`],
        formula: 'V_Q1 = V_Q2 = V_Q3 = V_Q4 = Vin (full-bridge leg midpoint swings 0 <-> Vin)',
        calc: `Max switch stress = ${pb.v_q1_max.toFixed(1)} V -> Recommend >= ${pb.v_fet_rec} V Fast-Recovery MOSFETs`
      }),
      rowSpec('ZVS Shim Inductor (L_sh) & Leg Dead-Time', 'L_sh / E_ind / t_db', `${pb.l_sh_uH.toFixed(1)} uH | ${pb.e_ind_full_uJ.toFixed(1)} uJ`, `Req >= ${pb.e_zvs_req_uJ.toFixed(1)} uJ (ZVS > ${pb.i_out_zvs_thresh.toFixed(1)} A) | dbP2A ~ ${pb.t_db_used_ns.toFixed(0)} ns / dbA2P ~ ${pb.t_db_a2p_ns.toFixed(0)} ns`, {
        params: [`L_sh = ${pb.l_sh_uH} uH`, `L_lk = ${inp.l_lkg_uH} uH`, `C_oss(0) = ${inp.q_main_coss_pF} pF`, `C_w = ${inp.c_xfmr_pF} pF`, `Vin(nom) = ${inp.v_in_nom} V`],
        formula: 'E_ind = 0.5*(L_sh + L_lk)*I_p2a^2 > E_ZVS = 0.5*(2*C_oss + C_w)*Vin^2; dbP2A = (pi/2)*sqrt(L_res*C_leg)',
        calc: `Full load E_ind = ${pb.e_ind_full_uJ.toFixed(1)} uJ vs ${pb.e_zvs_req_uJ.toFixed(1)} uJ | ZVS > ${pb.i_out_zvs_thresh.toFixed(1)} A | dbA2P ${pb.t_db_a2p_ns.toFixed(0)} ns / dbP2A ${pb.t_db_used_ns.toFixed(0)} ns`
      }),
      rowSpec(`Output Inductor L1 @ ${f_effK.toFixed(0)} kHz (2*f_sw)`, 'L1 / dI', `${pb.l_out_chosen_uH.toFixed(2)} uH (${pb.delta_i_lo_max.toFixed(2)} A)`, `Min >= ${pb.l_out_min_uH.toFixed(2)} uH | I_rms = ${pb.i_lo_rms.toFixed(1)} A | Cu+Core = ${(pb.p_lout_cu + pb.p_lout_core).toFixed(2)} W`, {
        params: [`V_out = ${pb.v_out} V`, `L1 = ${pb.l_out_chosen_uH.toFixed(2)} uH`, `dI/Io = ${inp.k_ind_pct}%`, `f_sw = ${f_swK.toFixed(0)} kHz`, `DCR = ${inp.l_out_dcr_mohm} mOhm`],
        formula: 'L1 = ((V_out + V_f) * (1 - D_eff_min)) / (2 * f_sw * dI); I_L1(rms) = sqrt(I_o^2 + dI^2 / 12)',
        calc: `Min ${pb.l_out_min_uH.toFixed(2)} uH -> Chosen ${pb.l_out_chosen_uH.toFixed(2)} uH (I_sat >= ${(pb.i_lo_pk_lim * 1.15).toFixed(1)} A)`
      }),
      rowSpec('Transformer Core & Bipolar Flux Swing', 'T1 / B_ac', `${pb.mag.core.name} (${pb.b_ac_T.toFixed(2)} T)`, `${pb.mag.n_pri}:${pb.mag.n_sec}${pb.isFullBridge ? '' : '+' + pb.mag.n_sec}T (${(pb.mag.n_pri / pb.mag.n_sec).toFixed(1)}:1) | Cu+Shim ${(pb.p_xfmr_cu + pb.p_shim_loss).toFixed(2)}W + Core ${pb.p_xfmr_core.toFixed(2)}W`, {
        params: [`Ae = ${pb.mag.core.ae_mm2} mm^2`, `Ve = ${pb.mag.core.ve_mm3} mm^3`, `R_pri = ${(pb.r_dc_pri_ohm * 1000).toFixed(1)} mOhm`, `P_core = ${pb.p_xfmr_core.toFixed(2)} W`, `B_max = ${(pb.mag.b_max_mT / 1000).toFixed(2)} T`, `K_u = ${(pb.mag.k_u_used || 0.4).toFixed(2)}`],
        formula: 'Np >= (Vin * k_div * D_eff) / (4 * B_ac * Ae * f_sw); bipolar +/-B_ac core utilization',
        calc: `Primary RMS = ${pb.i_pri_rms.toFixed(2)} A | Core+Cu+Shim = ${pb.p_xfmr_tot.toFixed(2)} W`
      })
    ];

    const stressRows = [
      rowSpec(pb.isFullBridge ? 'Full-Bridge Rectifiers' : (pb.isSr ? 'Center-Tap Sync Rectifiers (Q5, Q6)' : 'Center-Tap Rectifier Diodes (D1, D2)'), 'V_PIV / I_avg / I_rms', `${pb.v_d1_piv.toFixed(1)} V / ${pb.i_rect_avg.toFixed(1)} A`, `Leg RMS ${pb.i_rect_rms.toFixed(1)} A | Loss ${pb.p_rect_tot.toFixed(2)} W | Rec >= ${pb.v_sec_rec} V`, {
        params: [`L_p = ${pb.l_p_uH} uH`, `L_sh = ${pb.l_sh_uH} uH`, `Np/Ns = ${pb.nps.toFixed(1)}`, ...(pb.isSr ? [`SR R_ds = ${inp.sr_rds_mohm} mOhm`, `SR Qty = ${inp.sr_parallel}`] : [`V_drop = ${inp.v_d_rect} V`]), `Margin_sec = ${inp.margin_v_sec}x`],
        formula: pb.isFullBridge ? 'V_D = (Vin * L_p / (L_p + L_sh)) * (Ns / Np) - Vf' : 'V_D1 = (2 * Vin * L_p / (L_p + L_sh)) * (Ns / Np) - Vf',
        calc: `PIV @ Vin(max)=${pb.v_d1_piv.toFixed(1)}V (@Vin_min=${pb.v_d1_vmin.toFixed(1)}V) -> Rec >= ${pb.v_sec_rec} V`
      }),
      rowSpec('Output & DC Bus Capacitors (2*f_sw)', 'C_out / C_in', `${pb.c_out_rec_uF} uF / ${pb.c_in_rec_uF} uF`, `ESR <= ${pb.esr_out_max_mohm.toFixed(1)} mOhm (${pb.i_cout_rms.toFixed(2)} A) | I_Cin = ${pb.i_cin_rms.toFixed(2)} A | C_blk = ${pb.c_blk_rec_uF} uF`, {
        params: [`C_out = ${pb.c_out_rec_uF} uF`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `dV_out = ${inp.delta_vout_mv} mV`, `dI_step = ${inp.delta_i_step_pct}%`, `dV_os = ${inp.delta_v_os_mv.toFixed(0)} mV`],
        formula: 'C_rip = dI / (16 * f_sw * dV_out); C_tran = L1 * dI_step^2 / ((V_out + dV_os)^2 - V_out^2)',
        calc: `C_rip=${pb.c_out_rip_uF.toFixed(0)} uF, C_tran=${pb.c_out_tran_uF.toFixed(0)} uF -> ${pb.c_out_rec_uF} uF/${pb.v_cout_rating} V | ${pb.isVmc ? 'Use series C_blk' : 'PCMC balances flux'}`
      }),
      rowSpec(`Current Transformer (${pb.n_cs}:1 CT) & Slope Comp`, 'R_cs / m_slope', `${pb.r_cs_used_ohm.toFixed(1)} Ohm / ${(pb.p_cs_W * 1000).toFixed(0)} mW`, `I_pk(CL) = ${pb.i_pri_cl_pk.toFixed(2)} A | Slope ${(pb.v_slope_needed_V * 1000).toFixed(0)} mV (dV/dt ${(pb.dv_l_dt_V_us * 1000).toFixed(1)} mV/us)`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `R_cs = ${pb.r_cs_used_ohm.toFixed(1)} Ohm`, `N_cs = ${pb.n_cs}:1`, `Slope m = ${inp.slope_m}`, `I_lim = ${pb.i_out_lim} A`],
        formula: 'R_cs = V_cs * N_cs / I_pri(CL); V_slope = m * (0.5 * D_eff / f_sw) * (V_out * R_cs / (N * L1 * N_cs))',
        calc: `I_pri(CL) = ${pb.i_pri_cl_pk.toFixed(2)} A | R_cs(max) = ${pb.r_cs_max_ohm.toFixed(1)} Ohm -> ${pb.r_cs_used_ohm.toFixed(1)} Ohm`
      }),
      rowSpec('Power Stage ZVS Efficiency Breakdown', 'P_loss / eta', `${pb.p_loss_full.toFixed(2)} W / ${(pb.eff_calc * 100).toFixed(1)}%`, `Q1-Q4 ${pb.p_q_tot.toFixed(2)} + Rect ${pb.p_rect_tot.toFixed(2)} + XFMR/Lsh ${pb.p_xfmr_tot.toFixed(2)} + L1 ${(pb.p_lout_cu + pb.p_lout_core).toFixed(2)} W`, {
        params: [`R_ds(on) = ${inp.q_main_rds_mohm} mOhm`, `C_oss(0) = ${inp.q_main_coss_pF} pF`, `Q_g = ${inp.q_main_qg_nC} nC`, `V_drv = ${inp.v_drv} V`],
        formula: 'eta = P_out / (P_out + P_Q1..4(cond + ZVS_sw + drv) + P_rect + P_xfmr + P_Lsh + P_L1)',
        calc: `Cond=${pb.p_q_cond_4.toFixed(2)}W, ZVS Sw=${pb.p_q_sw_4.toFixed(2)}W, Drv=${pb.p_drv_4.toFixed(2)}W -> Eff = ${(pb.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec(`${pb.ctrlLabel} Type-2 Opto Loop Compensation`, 'f_c / R_fb / C_z', `${(pb.comp.f_c_hz / 1000).toFixed(1)} kHz | ${pb.comp.r_fb_kohm.toFixed(1)}k / ${pb.comp.c_zero_nF.toFixed(1)}nF`, `PM = ${pb.comp.phase_margin_deg.toFixed(1)} deg | f_sam = ${(pb.comp.f_sam_hz / 1000).toFixed(0)} kHz`, {
        params: [`f_c = ${(pb.comp.f_c_hz / 1000).toFixed(1)} kHz`, `R_top = ${pb.comp.r_top_kohm} k`, `Opto CTR = ${inp.opto_ctr}`, `f_opto = ${inp.f_opto_pole_khz} kHz`, `G_opto = ${pb.comp.g_opto_db.toFixed(1)} dB`],
        formula: 'f_c <= 2*f_sw / 10; loop phase margin >= 45 deg across 2*f_sw output stage',
        calc: `R_fb=${pb.comp.r_fb_kohm.toFixed(1)}k, C_z=${pb.comp.c_zero_nF.toFixed(1)}nF, C_p=${pb.comp.c_pole_pF.toFixed(0)}pF -> PM=${pb.comp.phase_margin_deg.toFixed(1)} deg`
      })
    ];

    const tabs = [
      {
        id: 'tab-psfb-core',
        label: 'Phase-Shift, ZVS & Magnetics',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-psfb-stress',
        label: 'Rectifiers, Caps, CT & Loop',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(stressRows)
      },
      {
        id: 'tab-psfb-bom',
        label: 'Bill of Materials',
        headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Part', 'Notes'],
        rowsHtml: suite.renderBomExpandableRows(bom)
      }
    ];

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    const calculations = [
      {
        heading: '2.1 Poster PSFB Effective Duty, Inductive Divider & Duty-Cycle Loss',
        items: [
          {
            name: 'Turns Ratio, Effective Duty & Shim Duty-Cycle Loss',
            formula: 'D_eff = (V_out + V_drop)/(Vin*(Lp/(Lp+Lsh))*(Ns/Np)); dD_loss = 4*(Lsh+Llk)*f_sw*(I_o/N)/(Vin*k_div)',
            substitution: `Vin=${inp.v_in_min}..${inp.v_in_max}V, Np/Ns=${pb.nps.toFixed(1)}:1, L_p=${pb.l_p_uH}uH, L_sh=${pb.l_sh_uH}uH`,
            result: `D_eff=${(pb.d_eff_max * 100).toFixed(1)}%, dD_loss=${(pb.d_loss_vmin * 100).toFixed(1)}%, D_cmd=${(pb.d_cmd_max * 100).toFixed(1)}% (${pb.phase_shift_max_deg.toFixed(0)} deg)`
          },
          {
            name: 'Primary Switch Stress (V_Q1 = Vin) & Rectifier Blocking PIV',
            formula: pb.isFullBridge ? 'V_Q1 = Vin; V_D = (Vin*Lp/(Lp+Lsh))*(Ns/Np) - Vf' : 'V_Q1 = Vin; V_D1 = (2*Vin*Lp/(Lp+Lsh))*(Ns/Np) - Vf',
            substitution: `Vin(max)=${inp.v_in_max}V, k_div=${pb.k_div.toFixed(3)}, Np/Ns=${pb.nps.toFixed(1)}`,
            result: `V_Q1=${pb.v_q1_max.toFixed(1)}V (Rec >= ${pb.v_fet_rec}V) | V_D1=${pb.v_d1_piv.toFixed(1)}V (Rec >= ${pb.v_sec_rec}V)`
          }
        ]
      },
      {
        heading: '2.2 ZVS Leg Energy Balance & 2*f_sw Output Filter',
        items: [
          {
            name: 'ZVS Shim Tank Energy & Resonant Dead-Time',
            formula: 'E_ind = 0.5*(L_sh+L_lk)*I_pri^2 > 0.5*(2*C_oss+C_w)*Vin^2; t_db = (pi/2)*sqrt(L_res*C_leg)',
            substitution: `L_res=${pb.l_res_tot_uH.toFixed(1)}uH, I_pri=${pb.i_pri_pk.toFixed(2)}A, C_oss=${inp.q_main_coss_pF}pF`,
            result: `E_ind=${pb.e_ind_full_uJ.toFixed(1)}uJ vs ${pb.e_zvs_req_uJ.toFixed(1)}uJ (ZVS > ${pb.i_out_zvs_thresh.toFixed(1)}A, t_db=${pb.t_db_used_ns.toFixed(0)}ns)`
          },
          {
            name: 'Output Inductor L1 & Capacitance at 2*f_sw',
            formula: 'L1 = (V_out + V_f)*(1 - D_eff)/(2*f_sw*dI); C_rip = dI/(16*f_sw*dV)',
            substitution: `f_eff=${f_effK.toFixed(0)}kHz, L1=${pb.l_out_chosen_uH.toFixed(2)}uH, dI=${pb.delta_i_lo_max.toFixed(2)}A`,
            result: `C_out=${pb.c_out_rec_uF}uF/${pb.v_cout_rating}V (ESR <= ${pb.esr_out_max_mohm.toFixed(1)}mOhm) | Est. Eff ${(pb.eff_calc * 100).toFixed(1)}%`
          }
        ]
      },
      {
        heading: '2.3 Current Transformer Sensing & Loop Compensation',
        items: [
          {
            name: `1:${pb.n_cs} CT Burden & ${pb.ctrlLabel} Type-2 Compensation`,
            formula: 'R_cs = V_cs*N_cs/I_pri(CL); f_c <= 2*f_sw/10',
            substitution: `R_cs=${pb.r_cs_used_ohm.toFixed(1)}Ohm, f_c=${(pb.comp.f_c_hz / 1000).toFixed(1)}kHz`,
            result: `R_fb=${pb.comp.r_fb_kohm.toFixed(1)}k, C_z=${pb.comp.c_zero_nF.toFixed(1)}nF, C_p=${pb.comp.c_pole_pF.toFixed(0)}pF (PM=${pb.comp.phase_margin_deg.toFixed(1)} deg)`
          }
        ]
      }
    ];

    const designRules = [
      'Tune shim inductor L_sh carefully: larger L_sh lowers passive-to-active leg ZVS threshold load, but increases duty-cycle loss dD_loss and secondary diode stress divider.',
      'Differentiate Active-to-Passive leg dead-time dbAtoP (ZVS down to light load using L1 reflection) from Passive-to-Active dead-time dbPtoA (resorts to LVS valley turn-on at light load).',
      'Add primary fast-recovery clamp diodes across the shim inductor to the DC rails to return secondary ringing energy without lossy RC snubbers.',
      'When running Voltage Mode Control (VMC), retain a series DC-blocking film capacitor in primary series with T1 to prevent volt-second staircase saturation (optional/jumpered in Peak CMC).',
      'Size output choke L1 and bank C_out at the doubled ripple frequency 2*f_sw and verify Sync SR mode transitions (Diode -> Overlap -> Complementary SR) across load steps.'
    ];

    const reportSections = [
      {
        heading: '1. Phase-Shifted Full-Bridge Specifications & ZVS Mode',
        headers: ['Specification', 'Symbol', 'Value', 'Condition / Basis'],
        rows: [
          ['DC Bus Voltage Range', 'Vin', `${inp.v_in_min} .. ${inp.v_in_nom} .. ${inp.v_in_max} VDC`, 'Full-bridge 50% legs (V_Q1..Q4 = Vin)'],
          ['Output Rail & Power', 'V_out / I_out', `${pb.v_out} V @ ${pb.i_out} A (${pb.p_out.toFixed(1)} W)`, `Current limit I_LIM = ${pb.i_out_lim} A`],
          ['Control, Rectification & Tank', 'Mode / L_sh', `${pb.ctrlLabel} | ${pb.secLabel} ${pb.rectLabel}`, `L_sh = ${pb.l_sh_uH} uH, L_p = ${pb.l_p_uH} uH | 2*f_sw = ${f_effK.toFixed(0)} kHz`]
        ]
      },
      { heading: '2. Phase-Shift Duty, ZVS Shim & Transformer Sizing', headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'], rows: coreRows },
      { heading: '3. Rectifiers, Caps, CT Sensing, Losses & Control Loop', headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'], rows: stressRows },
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
        title: `Phase-Shifted Full-Bridge Report: ${pb.v_out}V @ ${pb.i_out}A (${pb.p_out.toFixed(1)}W)`,
        subtitle: `ZVS Phase-Shifted Full-Bridge (${pb.ctrlLabel}, ${pb.secLabel} ${pb.rectLabel}, ${inp.v_in_min}-${inp.v_in_max} VDC)`,
        summaryLine: `Mode: ${pb.ctrlLabel} ${pb.secLabel} ${pb.rectLabel} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${pb.v_out}V @ ${pb.i_out}A | Np/Ns=${pb.nps.toFixed(1)}:1, L_sh=${pb.l_sh_uH}uH`,
        filePrefix: `PSFB_${pb.v_out}V_${pb.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'psfb',
    number: '10',
    category: 'DC/DC Isolated',
    reference: 'ZVS / LVS Phase-Shifted Full-Bridge',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 10',
    title: 'Phase-Shifted Full-Bridge (PSFB)',
    shortTitle: 'Phase-Shifted Full-Bridge',
    presetLabel: 'Load 400V->12V/50A (600W) PSFB Preset',
    emptyDescription: 'Select PCMC or VMC control and Sync SR or Diode rectification, then enter HV DC bus Vin and output rail, or load the 600 W 400V->12V/50A PSFB reference preset.',
    subtitle: '4-switch phase-shifted ZVS full-bridge: fixed 50% leg drive, inductive shim L_sh duty-loss & ZVS/LVS energy check, 1x Vin FET stress, 2*f_sw output filter, clamp diodes & 7-channel poster waveforms.',
    cardSpecs: [
      { label: 'Duty & Shim Loss', value: 'D_eff = (Vo+Vf) / [Vin*Lp/(Lp+Ls)*Ns/Np]' },
      { label: 'ZVS / LVS Bridge', value: '4x FETs @ Vin | Active vs Passive Leg ZVS' },
      { label: 'Secondary', value: 'Current-Doubler / CT Sync SR or Diode @ 2*f_sw' },
      { label: 'Control Modes', value: 'PCMC (Flux Balance) & VMC (+ C_blk)' }
    ],
    inputPanels: [
      {
        title: '01 / Bridge Control, Rectification & Power Rail',
        badge: 'ZVS Full-Bridge',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              {
                id: 'ctrl_mode',
                label: 'Control Scheme',
                kind: 'select',
                defaultValue: 'pcmc',
                options: [
                  { value: 'pcmc', label: 'PCMC — Peak Current Mode' },
                  { value: 'vmc', label: 'VMC — Voltage Mode (+C_blk)' }
                ]
              },
              {
                id: 'sec_type',
                label: 'Secondary Winding',
                kind: 'select',
                defaultValue: 'center_tap',
                options: [
                  { value: 'center_tap', label: 'Center-Tap (Poster)' },
                  { value: 'full_bridge', label: 'Full-Bridge Sec' }
                ]
              },
              {
                id: 'rect_mode',
                label: 'Rectifier Mode',
                kind: 'select',
                defaultValue: 'sr',
                options: [
                  { value: 'sr', label: 'Sync SR (MOSFETs)' },
                  { value: 'diode', label: 'Diode Rectifiers' }
                ]
              }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_in_min', label: 'Vin(min)', unit: 'VDC', placeholder: '370' },
              { id: 'v_in_nom', label: 'Vin(nom)', unit: 'VDC', placeholder: '400' },
              { id: 'v_in_max', label: 'Vin(max)', unit: 'VDC', placeholder: '410' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '12' },
              { id: 'i_out', label: 'Rated Load (I_out)', unit: 'A', placeholder: '50' },
              { id: 'i_out_lim', label: 'Current Limit (I_LIM)', unit: 'A', placeholder: '1.12x Auto' }
            ]
          }
        ],
        preview(raw) {
          const vo = parseFloat(raw.v_out);
          const io = parseFloat(raw.i_out);
          const rm = raw.rect_mode === 'diode' ? 'Diode' : 'Sync SR';
          const cm = raw.ctrl_mode === 'vmc' ? 'VMC' : 'PCMC';
          if (vo > 0 && io > 0) {
            return `Mode: ${cm} ${rm} | P_out = ${(vo * io).toFixed(1)} W | R_load = ${(vo / io).toFixed(3)} Ohm`;
          }
          return 'Enter Vin, V_out & I_out to preview 600W-class PSFB power and impedance';
        }
      },
      {
        title: '02 / Frequency, ZVS Shim Tank & Output Filter',
        badge: '2*f_sw Output',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'Per-Switch f_sw', unit: 'kHz', placeholder: '100' },
              { id: 'd_eff_target_pct', label: 'Target D_eff (<90%)', unit: '%', placeholder: '72' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '95' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'l_sh_uH', label: 'ZVS Shim L_sh', unit: 'uH', placeholder: '26' },
              { id: 'l_mag_uH', label: 'XFMR Primary L_p', unit: 'uH', placeholder: '1200' },
              { id: 'l_lkg_uH', label: 'XFMR L_lk', unit: 'uH', placeholder: '2.5' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'nps_override', label: 'Np / Ns Ratio', placeholder: 'Auto' },
              { id: 'l_out_chosen_uH', label: 'Selected L1 (2*fsw)', unit: 'uH', placeholder: 'Auto (2.0)' },
              { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mV', placeholder: '60' }
            ]
          }
        ],
        advanced: {
          title: '03 / Q1-Q4 ZVS, SR/Diode, CT & Loop Overrides',
          subtitle: 'C_oss, Dead-Time, L1 Ripple, SR R_ds, CT Burden',
          rows: [
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'q_main_rds_mohm', label: 'Q1-Q4 R_ds(on)', unit: 'mOhm', placeholder: '150' },
                { id: 'q_main_coss_pF', label: 'Q1-Q4 C_oss(eff)', unit: 'pF', placeholder: '180' },
                { id: 'c_xfmr_pF', label: 'XFMR C_w', unit: 'pF', placeholder: '120' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'q_main_qg_nC', label: 'Q1-Q4 Q_g', unit: 'nC', placeholder: '35' },
                { id: 't_dead_ns', label: 'Leg Dead-Time', unit: 'ns', placeholder: 'Auto' },
                { id: 'v_drv', label: 'Gate Drive V_drv', unit: 'V', placeholder: '12' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'sr_rds_mohm', label: 'SR Q5/Q6 R_ds', unit: 'mOhm', placeholder: '3.2', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'sr_parallel', label: 'Parallel SR / Leg', placeholder: '1', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'sr_qg_nC', label: 'SR Q_g', unit: 'nC', placeholder: '28', visibleWhen: r => r.rect_mode !== 'diode' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'v_d_rect', label: 'Diode V_f Drop', unit: 'V', placeholder: '0.55', visibleWhen: r => r.rect_mode === 'diode' },
                { id: 'k_ind_pct', label: 'L1 Ripple dI / Io', unit: '%', placeholder: '25' },
                { id: 'l_out_dcr_mohm', label: 'L1 DCR', unit: 'mOhm', placeholder: '1.2' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'r_dc_pri_mohm', label: 'XFMR R_dc_pri', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'r_dc_sec_mohm', label: 'XFMR R_dc_sec', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'xfmr_p_core_W', label: 'XFMR P_core', unit: 'W', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'r_esr_mohm', label: 'C_out ESR', unit: 'mOhm', placeholder: '2.5' },
                { id: 'c_out_chosen_uF', label: 'Selected C_out', unit: 'uF', placeholder: 'Auto (7500)' },
                { id: 'delta_i_step_pct', label: 'Load Step dI', unit: '%', placeholder: '50' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_v_os_mv', label: 'Step Overshoot', unit: 'mV', placeholder: 'Auto' },
                { id: 'delta_vin_pct', label: 'Max C_in Ripple', unit: '%', placeholder: '2' },
                { id: 'n_cs', label: 'CT Turns N_cs', unit: ':1', placeholder: '100' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'v_cs_limit', label: 'CS Threshold V_cs', unit: 'V', placeholder: '2.5' },
                { id: 'r_cs_ohm', label: 'CT Burden R_cs', unit: 'Ohm', placeholder: 'Auto (48.7)' },
                { id: 'slope_m', label: 'Slope Factor m', placeholder: '0.75' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'opto_ctr', label: 'Opto CTR', unit: 'A/A', placeholder: '2.0' },
                { id: 'r_top_kohm', label: 'FB R_top', unit: 'kOhm', placeholder: '10' },
                { id: 'f_opto_pole_khz', label: 'Opto f_opto', unit: 'kHz', placeholder: '12' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'f_c_comp_khz', label: 'Loop Crossover f_c', unit: 'kHz', placeholder: 'Auto' },
                { id: 'margin_v_fet', label: 'Q1-Q4 V Margin', unit: 'x', placeholder: '1.35' },
                { id: 'margin_v_sec', label: 'Sec V Margin', unit: 'x', placeholder: '1.50' }
              ]
            }
          ]
        }
      }
    ],
    getPresetValues(raw) {
      if (raw?.rect_mode === 'diode') {
        return {
          ...this.exampleValues,
          rect_mode: 'diode',
          eff_pct: 92.5,
          v_d_rect: 0.55,
          delta_vout_mv: 100
        };
      }
      if (raw?.ctrl_mode === 'vmc') {
        return {
          ...this.exampleValues,
          ctrl_mode: 'vmc'
        };
      }
      return this.exampleValues;
    },
    onInputChange(changedId, raw) {
      if (changedId !== 'rect_mode' && changedId !== 'sec_type' && changedId !== 'ctrl_mode') return null;
      return {
        nps_override: '',
        l_out_chosen_uH: '',
        c_out_chosen_uF: '',
        r_cs_ohm: '',
        delta_v_os_mv: ''
      };
    },
    exampleValues: {
      ctrl_mode: 'pcmc',
      sec_type: 'center_tap',
      rect_mode: 'sr',
      v_in_min: 370,
      v_in_nom: 400,
      v_in_max: 410,
      v_out: 12,
      i_out: 50,
      i_out_lim: 56,
      f_sw_khz: 100,
      d_eff_target_pct: 72,
      eff_pct: 95,
      l_sh_uH: 26,
      l_mag_uH: 1200,
      l_lkg_uH: 2.5,
      l_out_chosen_uH: 2.0,
      c_out_chosen_uF: 7500,
      k_ind_pct: 25,
      sr_rds_mohm: 3.2,
      l_out_dcr_mohm: 1.2,
      r_esr_mohm: 2.5,
      delta_vout_mv: 60,
      r_cs_ohm: 48.7
    },
    buildPayload,
    calculate,
    formatViewModel,
    summarizeDesign(raw, data) {
      const rm = raw.rect_mode === 'diode' ? 'Diode' : 'Sync SR';
      const cm = raw.ctrl_mode === 'vmc' ? 'VMC' : 'PCMC';
      const chips = [
        { label: `Mode: ${cm} ${rm}` },
        { label: `Vin: ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V` },
        { label: `Vout: ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A` }
      ];
      if (data?.PSFB) {
        chips.push({ label: `N=${data.PSFB.nps.toFixed(1)}:1` });
        chips.push({ label: `L_sh=${data.PSFB.l_sh_uH}uH` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.PSFB ? data.PSFB.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      const rm = raw.rect_mode === 'diode' ? 'Diode' : 'Sync SR';
      const cm = raw.ctrl_mode === 'vmc' ? 'VMC' : 'PCMC';
      return `PSFB (${cm} ${rm}) ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    },
    draftSummaryText(raw) {
      const rm = raw.rect_mode === 'diode' ? 'Diode' : 'SR';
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
