/**
 * calculators/flyback.js - Calculator #04:
 * Isolated Flyback Converter (CCM & DCM Operating Modes)
 * Formulas verified against CCM Flyback (SSZTCY0 Eqs. 1-17) & DCM Flyback (SSZTCW6 Eqs. 1-27).
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function pickTurnsRatio(idealNps) {
    if (idealNps >= 2.0) return Math.max(0.5, Math.round(idealNps * 2.0) / 2.0);
    return Math.max(0.1, Number(idealNps.toFixed(2)));
  }

  function findLargestInductorBelow_uH(max_uH) {
    const e12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
    const target = max_uH * 0.92;
    let best = 1.0;
    for (let dec = 0.1; dec <= 10000; dec *= 10) {
      for (const v of e12) {
        const val = Number(((v / 10.0) * dec).toFixed(2));
        if (val <= target) best = val;
      }
    }
    return best;
  }

  function findStandardSenseMohm(max_mohm) {
    const e12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
    const target = Math.max(10.0, max_mohm);
    let best = 10.0;
    for (let dec = 10; dec <= 10000; dec *= 10) {
      for (const v of e12) {
        const val = Number(((v / 10.0) * dec).toFixed(1));
        if (val <= target) best = val;
      }
    }
    return best;
  }

  function computeRcdClampAndMag(ctx) {
    const {
      v_in_min, v_in_max, v_out, v_d, f_sw, nps,
      l_pri_H, l_leak_H, c_oss_0_pF, i_pri_pk, i_pri_rms, i_sec_rms,
      v_ds_flat, v_clamp_override, delta_v_clamp_mv,
      core_ae_mm2 = 0, core_ve_mm3 = 0, b_max_T = 0, k_u = 0
    } = ctx;

    const v_reflected = v_out * nps;
    const v_clamp_auto = Math.ceil(Math.max(v_ds_flat + 15.0, v_in_max + nps * (v_out + v_d) * 1.45) / 5.0) * 5.0;
    const v_clamp = v_clamp_override > 0 ? Math.max(v_in_min + v_reflected + 2.0, v_clamp_override) : v_clamp_auto;
    const v_clamp_diode_min = v_clamp - v_in_min;
    const r_clamp_ohm = (2.0 * (v_clamp - v_in_min) * Math.max(1.0, (v_clamp - v_in_min) - v_reflected)) /
      (Math.max(1e-9, l_leak_H) * i_pri_pk * i_pri_pk * f_sw);
    const delta_v_clamp_V = delta_v_clamp_mv > 0
      ? delta_v_clamp_mv / 1000.0
      : Math.max(0.05, (v_clamp - v_in_min) * 0.01);
    const c_clamp_uF = ((v_clamp - v_in_min) / (delta_v_clamp_V * f_sw * Math.max(1.0, r_clamp_ohm))) * 1e6;
    const p_clamp_W = 0.5 * i_pri_pk * i_pri_pk * l_leak_H * f_sw *
      ((v_clamp - v_in_min) / Math.max(0.5, (v_clamp - v_in_min) + v_reflected));
    const v_ds_ring_lk = v_ds_flat + i_pri_pk * Math.sqrt(l_leak_H / Math.max(1e-12, c_oss_0_pF * 1e-12));

    const i_rms_tot = i_pri_rms + i_sec_rms / Math.max(0.05, nps);
    const mag = suite.designMagnetics({
      l_m_H: l_pri_H,
      i_rms_tot,
      i_pri_rms,
      i_sec_rms,
      ns_np: 1.0 / nps,
      i_pk: i_pri_pk,
      f_sw,
      b_max_T: b_max_T > 0 ? b_max_T : 0.25,
      ae_mm2_override: core_ae_mm2,
      ve_mm3_override: core_ve_mm3,
      k_u_override: k_u
    });

    return {
      l_leak_uH: l_leak_H * 1e6,
      v_clamp,
      v_clamp_diode_min,
      r_clamp_kohm: r_clamp_ohm / 1000.0,
      c_clamp_uF,
      delta_v_clamp_mv: delta_v_clamp_V * 1000.0,
      p_clamp_W,
      v_ds_ring_lk,
      i_rms_tot,
      mag
    };
  }

  function computeSmallSignalAndComp(ctx) {
    const {
      mode, v_in_min, v_in_nom, v_in_max, v_out, i_out, f_sw, nps,
      d_min_op, d_nom_op, d_max_op, l_pri_H, c_out_F, r_esr_mohm,
      r_sense_ohm, v_slope_comp = 0.105, r_fb_top_kohm = 10.0,
      v_ref_comp = 1.25, opto_ctr = 1.5, opto_vf = 1.0,
      r_pullup_kohm = 5.0, v_pullup = 5.0, f_c_override_khz = 0.0
    } = ctx;

    const r_load = v_out / i_out;
    const r_esr = Math.max(1e-4, r_esr_mohm / 1000.0);
    const w_z_esr = 1.0 / (c_out_F * r_esr);
    const f_z_esr_hz = w_z_esr / (2.0 * Math.PI);
    const r_i_eq = Math.max(1e-3, r_sense_ohm);

    let a_dc_min = 1.0;
    let f_p_hz = 100.0;
    let f_l_hz = f_sw;
    let f_rhp_hz = 0.0;

    if (mode === 'ccm') {
      const r_i_sec = r_i_eq / nps;
      const l_s = l_pri_H / (nps * nps);
      const m_a = ((v_out * r_i_sec) / (l_s * f_sw)) + v_slope_comp;
      const km_min = ((v_in_min / nps) + v_out) / m_a;
      const w_p = (1.0 + d_max_op) / (c_out_F * r_load);
      const w_l = (km_min * r_i_sec) / l_s;
      const w_r = (r_load * Math.pow(1.0 - d_max_op, 2)) / (l_s * d_max_op);
      a_dc_min = (v_out * (1.0 - d_max_op)) / (i_out * (1.0 + d_max_op) * 3.0 * r_i_sec);
      f_p_hz = w_p / (2.0 * Math.PI);
      f_l_hz = w_l / (2.0 * Math.PI);
      f_rhp_hz = w_r / (2.0 * Math.PI);
    } else {
      const k_dc = 1.0 / r_i_eq;
      a_dc_min = k_dc * Math.sqrt((r_load * l_pri_H * f_sw) / 2.0);
      const w_p = 2.0 / (r_load * c_out_F);
      f_p_hz = w_p / (2.0 * Math.PI);
    }

    const f_c_rec_hz = mode === 'ccm'
      ? Math.max(250.0, Math.min(f_sw / 10.0, f_rhp_hz / 4.0))
      : Math.max(250.0, Math.min(f_sw / 10.0, f_z_esr_hz / 2.0));
    const f_c_hz = f_c_override_khz > 0 ? f_c_override_khz * 1000.0 : Number(f_c_rec_hz.toFixed(0));
    const f_zero_hz = f_p_hz;
    const f_pole_hz = mode === 'ccm'
      ? Math.max(f_c_hz * 1.5, Math.min(f_z_esr_hz, f_rhp_hz))
      : Math.max(f_c_hz * 1.5, Math.min(f_z_esr_hz, f_sw * 0.5));

    function evalPlantAtFreq(fHz) {
      const s = fHz; // ratio against Hz corner frequencies
      // Complex arithmetic using normalized j*(f/f_corner)
      const cMul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
      const cDiv = (a, b) => {
        const den = b[0] * b[0] + b[1] * b[1];
        return [(a[0] * b[0] + a[1] * b[1]) / den, (a[1] * b[0] - a[0] * b[1]) / den];
      };
      const num1 = [1.0, s / f_z_esr_hz];
      const num2 = f_rhp_hz > 0 ? [1.0, -s / f_rhp_hz] : [1.0, 0.0];
      const num = cMul([a_dc_min, 0.0], cMul(num1, num2));
      const den1 = [1.0, s / f_p_hz];
      const den2 = mode === 'ccm' ? [1.0, s / f_l_hz] : [1.0, 0.0];
      const g = cDiv(num, cMul(den1, den2));
      const mag = Math.hypot(g[0], g[1]);
      const phaseDeg = (Math.atan2(g[1], g[0]) * 180.0) / Math.PI;
      return { mag, magDb: 20.0 * Math.log10(Math.max(1e-6, mag)), phaseDeg };
    }

    const plantFc = evalPlantAtFreq(f_c_hz);
    const gain_fc = plantFc.mag;

    const r_fb_top_ohm = r_fb_top_kohm * 1000.0;
    const r_fb_bot_kohm = v_out > v_ref_comp ? (r_fb_top_kohm * v_ref_comp) / (v_out - v_ref_comp) : 0.0;
    const r_pullup_ohm = r_pullup_kohm * 1000.0;
    const r_led_max_ohm = v_out > v_ref_comp + opto_vf
      ? ((v_out - v_ref_comp - opto_vf) / v_pullup) * opto_ctr * r_pullup_ohm
      : r_pullup_ohm;
    const r_led_ohm = (gain_fc * opto_ctr * f_zero_hz * r_pullup_ohm *
      Math.sqrt((1.0 + Math.pow(f_c_hz / f_zero_hz, 2)) / (1.0 + Math.pow(f_c_hz / f_pole_hz, 2)))) /
      Math.max(1.0, f_c_hz);
    const c_zero_opto_nF = (1.0 / (2.0 * Math.PI * r_fb_top_ohm * f_zero_hz)) * 1e9;
    const c_pole_opto_nF = (1.0 / (2.0 * Math.PI * r_pullup_ohm * f_pole_hz)) * 1e9;

    const g_req = (2.0 * Math.PI * f_c_hz *
      Math.sqrt((1.0 + Math.pow(f_c_hz / f_pole_hz, 2)) / (1.0 + Math.pow(f_c_hz / f_zero_hz, 2)))) /
      Math.max(1e-6, gain_fc);
    const c_pole_ea_nF = (f_zero_hz / (f_pole_hz * g_req * r_fb_top_ohm)) * 1e9;
    const c_zero_ea_nF = Math.max(0.01, (1.0 / (g_req * r_fb_top_ohm)) * 1e9 - c_pole_ea_nF);
    const r_comp_kohm = (1.0 / (2.0 * Math.PI * f_zero_hz * (c_zero_ea_nF * 1e-9))) / 1000.0;

    // Generate 50-point Bode curve from f_min to 0.5*f_sw
    const fMinBode = Math.max(5.0, Math.min(20.0, f_p_hz / 15.0));
    const fMaxBode = Math.max(fMinBode * 100.0, f_sw * 0.5);
    const bodeCurve = [];
    for (let i = 0; i <= 48; i++) {
      const fHz = fMinBode * Math.pow(fMaxBode / fMinBode, i / 48);
      const pl = evalPlantAtFreq(fHz);
      // Opto Type-2 compensator: |Gc| & Phase (shifted +180 for standard Phase Margin)
      const w = 2.0 * Math.PI * fHz;
      const cZeroF = c_zero_opto_nF * 1e-9;
      const cPoleF = c_pole_opto_nF * 1e-9;
      const numMag = Math.hypot(1.0, w * r_fb_top_ohm * cZeroF);
      const denMag = Math.hypot(1.0, w * r_pullup_ohm * cPoleF);
      const gcMag = (opto_ctr * r_pullup_ohm / (Math.max(1.0, r_led_ohm) * r_fb_top_ohm * cZeroF * w)) * (numMag / denMag);
      const gcPhase = -90.0 + (Math.atan(w * r_fb_top_ohm * cZeroF) - Math.atan(w * r_pullup_ohm * cPoleF)) * (180.0 / Math.PI) + 180.0;
      const compDb = 20.0 * Math.log10(Math.max(1e-6, gcMag));
      const loopGainDb = pl.magDb + compDb;
      const loopPhaseDeg = pl.phaseDeg + gcPhase;
      bodeCurve.push({
        f_hz: Number(fHz.toFixed(1)),
        plant_db: Number(pl.magDb.toFixed(2)),
        comp_db: Number(compDb.toFixed(2)),
        plant_deg: Number(pl.phaseDeg.toFixed(1)),
        loop_db: Number(loopGainDb.toFixed(2)),
        loop_deg: Number(loopPhaseDeg.toFixed(1))
      });
    }

    // Interpolate Phase Margin at 0 dB crossing
    let phase_margin_deg = evalPlantAtFreq(f_c_hz).phaseDeg +
      (-90.0 + (Math.atan(f_c_hz / f_zero_hz) - Math.atan(f_c_hz / f_pole_hz)) * (180.0 / Math.PI) + 180.0);

    return {
      a_dc_min,
      f_p_hz,
      f_l_hz,
      f_z_esr_hz,
      f_rhp_hz,
      f_c_rec_hz,
      f_c_hz,
      f_zero_hz,
      f_pole_hz,
      gain_fc_db: plantFc.magDb,
      phase_margin_deg,
      r_fb_top_kohm,
      r_fb_bot_kohm,
      r_led_max_kohm: r_led_max_ohm / 1000.0,
      r_led_kohm: r_led_ohm / 1000.0,
      c_zero_opto_nF,
      c_pole_opto_nF,
      r_comp_kohm,
      c_zero_ea_nF,
      c_pole_ea_nF,
      bodeCurve
    };
  }

  function calculateCcm(inp, validation_flags) {
    const v_in_min = inp.v_in_min;
    const v_in_nom = inp.v_in_nom;
    const v_in_max = inp.v_in_max;
    const v_out = inp.v_out;
    const i_out = inp.i_out;
    const f_sw = inp.f_sw;
    const v_d = inp.v_d;
    const eff = inp.eff_est;
    const d_target = inp.d_max_target;
    const p_out = v_out * i_out;

    if (d_target <= 0.05 || d_target >= 0.85) {
      throw new Error('Target maximum duty cycle D_max must be between 5% and 85%.');
    }

    const nps_ideal = (v_in_min / (v_out + v_d)) * (d_target / (1.0 - d_target));
    const nps = inp.nps_override > 0 ? inp.nps_override : pickTurnsRatio(nps_ideal);

    const calcDutyAtVin = vin => (nps * (v_out + v_d)) / (vin + nps * (v_out + v_d));
    const d_max_op = calcDutyAtVin(v_in_min);
    const d_nom_op = calcDutyAtVin(v_in_nom);
    const d_min_op = calcDutyAtVin(v_in_max);

    if (d_max_op > 0.65) {
      validation_flags.push({
        type: 'warning',
        title: 'High Primary Duty Cycle Above 65%',
        message: `Operating D_max = ${(d_max_op * 100).toFixed(1)}% at ${v_in_min} V increases primary RMS current and narrows demagnetization window. Consider increasing Np/Ns.`
      });
    }

    // FET V_ds & Diode Reverse Voltage Stress
    const v_ds_flat = v_in_max + nps * (v_out + v_d);
    const v_ds_ring = v_ds_flat * 1.35;
    const v_d1_piv = v_out + v_in_max / nps;
    const v_fet_rec = std.findStandardVoltageRating(v_ds_flat, inp.margin_v_fet);
    const v_diode_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_diode);

    // CCM Boundary Inductance & Primary Inductance
    const p_out_min = p_out * (inp.p_out_min_pct / 100.0);
    const l_pri_min_H = (v_in_min * v_in_min * d_max_op * d_max_op * eff) / (2.0 * f_sw * p_out_min);
    const l_pri_rec_uH = std.findStandardInductor_uH(l_pri_min_H * 1e6);
    const l_pri_chosen_uH = inp.l_pri_chosen_uH > 0 ? inp.l_pri_chosen_uH : l_pri_rec_uH;
    const l_pri_H = l_pri_chosen_uH * 1e-6;

    if (inp.l_pri_chosen_uH > 0 && inp.l_pri_chosen_uH < l_pri_min_H * 1e6 * 0.98) {
      validation_flags.push({
        type: 'warning',
        title: 'Inductance Below CCM Boundary Minimum',
        message: `Selected L_pri (${l_pri_chosen_uH.toFixed(1)} uH) is below critical CCM minimum (${(l_pri_min_H * 1e6).toFixed(1)} uH) at ${inp.p_out_min_pct}% load.`
      });
    }

    const i_pri_pedestal = i_out / ((1.0 - d_max_op) * nps);
    const delta_i_pri = (v_in_min * d_max_op) / (l_pri_H * f_sw);
    const i_pri_pk = i_pri_pedestal + delta_i_pri / 2.0;
    const i_pri_val = i_pri_pedestal - delta_i_pri / 2.0;

    if (i_pri_val <= 0) {
      validation_flags.push({
        type: 'warning',
        title: 'Converter Enters DCM at Full Load',
        message: `Primary valley current (${i_pri_val.toFixed(2)} A) falls to <= 0 A even at full load. Raise L_pri above ${(l_pri_min_H * 1e6 * (p_out_min / p_out)).toFixed(1)} uH for CCM or switch to DCM Mode.`
      });
    }

    const i_d1_avg = i_out;
    const i_sec_pedestal = i_out / (1.0 - d_max_op);
    const i_d1_pk = i_sec_pedestal + (nps * delta_i_pri) / 2.0;
    const i_d1_val = Math.max(0.0, i_sec_pedestal - (nps * delta_i_pri) / 2.0);
    const p_d1_loss = i_out * v_d;

    // Sense Resistor, FET RMS & Switching Losses
    const r_sense_max = inp.v_cs_limit / i_pri_pk;
    const r_sense_rec_mohm = findStandardSenseMohm(r_sense_max * 1000.0 * 0.70);
    const r_sense_used_mohm = inp.r_sense_mohm > 0 ? inp.r_sense_mohm : r_sense_rec_mohm;
    const v_drop_actual = i_pri_pk * ((inp.rds_on_mohm + r_sense_used_mohm) / 1000.0);
    const i_pri_rms = Math.sqrt(d_max_op * (i_pri_pedestal * i_pri_pedestal + (delta_i_pri * delta_i_pri) / 12.0));
    const p_rs_loss = i_pri_rms * i_pri_rms * (r_sense_used_mohm / 1000.0);

    const i_sec_rms = Math.sqrt((1.0 - d_max_op) * (i_sec_pedestal * i_sec_pedestal + Math.pow(nps * delta_i_pri, 2) / 12.0));
    const l_leak_H = inp.l_leak_uH > 0 ? inp.l_leak_uH * 1e-6 : l_pri_H * 0.015;
    const clampMag = computeRcdClampAndMag({
      v_in_min, v_in_max, v_out, v_d, f_sw, nps,
      l_pri_H, l_leak_H, c_oss_0_pF: inp.c_oss_0_pF, i_pri_pk, i_pri_rms, i_sec_rms,
      v_ds_flat, v_clamp_override: inp.v_clamp, delta_v_clamp_mv: inp.delta_v_clamp_mv,
      core_ae_mm2: inp.core_ae_mm2, core_ve_mm3: inp.core_ve_mm3, b_max_T: inp.b_max_T, k_u: inp.k_u
    });

    const calcLossesAtLoad = loadFrac => {
      const i_ld = Math.max(0.05, i_out * loadFrac);
      const p_ld = v_out * i_ld;
      const ped = i_ld / ((1.0 - d_nom_op) * nps);
      const di_nom = (v_in_nom * d_nom_op) / (l_pri_H * f_sw);
      const in_dcm = ped - di_nom / 2.0 <= 0;
      let d_eff = d_nom_op;
      let ipk = ped + di_nom / 2.0;
      let irms;
      if (in_dcm) {
        d_eff = Math.min(0.65, Math.sqrt((2.0 * f_sw * v_out * i_ld * l_pri_H) / (v_in_nom * v_in_nom * eff)));
        ipk = (v_in_nom * d_eff) / (l_pri_H * f_sw);
        irms = ipk * Math.sqrt(d_eff / 3.0);
      } else {
        irms = Math.sqrt(d_eff * (ped * ped + (di_nom * di_nom) / 12.0));
      }
      const p_fet_c = irms * irms * (inp.rds_on_mohm / 1000.0);
      const vds_nom_pk = (v_in_nom + nps * (v_out + v_d)) * 1.25;
      const p_sw = 0.25 * (inp.t_sw_ns * 1e-9) * f_sw * vds_nom_pk * ipk;
      const q_tot = (inp.c_oss_0_pF * 1e-12) * 2.0 * (Math.sqrt(1.0 + v_ds_flat) - 1.0);
      const p_coss = (f_sw * q_tot * v_ds_flat) / 2.0;
      const p_rs = irms * irms * (r_sense_used_mohm / 1000.0);
      const p_d = i_ld * v_d;
      const p_sec_cu = (i_ld * i_ld / Math.max(0.1, 1.0 - d_eff)) * 0.015;
      const v_cl_nom = Math.max(1.0, clampMag.v_clamp - v_in_nom);
      const p_clamp_l = 0.5 * ipk * ipk * l_leak_H * f_sw * (v_cl_nom / Math.max(1.0, v_cl_nom + v_out * nps));
      const p_tot = p_fet_c + p_sw + p_coss + p_rs + p_d + p_sec_cu + p_clamp_l + 0.12;
      return {
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      };
    };

    const p_fet_cond = i_pri_rms * i_pri_rms * (inp.rds_on_mohm / 1000.0);
    const p_fet_sw = 0.25 * (inp.t_sw_ns * 1e-9) * f_sw * v_ds_ring * i_pri_pk;
    const q_tot_coss = (inp.c_oss_0_pF * 1e-12) * 2.0 * (Math.sqrt(1.0 + v_ds_flat) - 1.0);
    const p_fet_coss = (f_sw * q_tot_coss * v_ds_flat) / 2.0;
    const p_loss_full = p_fet_cond + p_fet_sw + p_fet_coss + p_rs_loss + p_d1_loss + clampMag.p_clamp_W + 0.15;
    const eff_calc = p_out / (p_out + p_loss_full);

    // Output & Input Capacitors
    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(3));
    const delta_v_in = inp.delta_vin_pp > 0 ? inp.delta_vin_pp : Number((v_in_nom * 0.03).toFixed(3));

    const c_out_min_F = (i_out * d_max_op) / (f_sw * delta_v_out);
    const c_out_std_uF = std.findStandardCap_uF(c_out_min_F * 1e6);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_std_uF;
    if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < c_out_min_F * 1e6 * 0.99) {
      validation_flags.push({
        type: 'warning',
        title: 'Selected Output Capacitance Below Ripple Minimum',
        message: `Selected C_out (${inp.c_out_chosen_uF} uF) is below minimum required ${(c_out_min_F * 1e6).toFixed(1)} uF for ${(delta_v_out * 1000).toFixed(0)} mVpp ripple.`
      });
    }
    const i_out_cap_rms = i_out * Math.sqrt(d_max_op / (1.0 - d_max_op));
    const esr_out_max_mohm = (delta_v_out / Math.max(0.1, i_d1_pk)) * 1000.0;

    const c_in_min_F = (i_pri_pk * d_max_op) / (2.0 * f_sw * delta_v_in);
    const c_in_rec_uF = Math.max(4.7, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const i_in_cap_rms = (i_out / nps) * Math.sqrt(d_max_op / (1.0 - d_max_op));

    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.45);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.35);

    const ns_aux_ns1 = inp.v_aux > 0 ? (inp.v_aux + inp.v_d_aux) / (v_out + v_d) : 0.0;
    const comp = computeSmallSignalAndComp({
      mode: 'ccm', v_in_min, v_in_nom, v_in_max, v_out, i_out, f_sw, nps,
      d_min_op, d_nom_op, d_max_op, l_pri_H, c_out_F: c_out_rec_uF * 1e-6,
      r_esr_mohm: inp.r_esr_mohm, r_sense_ohm: r_sense_used_mohm / 1000.0,
      v_slope_comp: inp.v_slope_comp, r_fb_top_kohm: inp.r_fb_top_kohm,
      r_pullup_kohm: inp.r_pullup_kohm, opto_ctr: inp.opto_ctr, f_c_override_khz: inp.f_c_comp_khz
    });

    const stressCurve = [];
    const sweepMin = v_in_max - v_in_min < 1.0 ? v_in_min * 0.85 : v_in_min;
    const sweepMax = v_in_max - v_in_min < 1.0 ? v_in_max * 1.15 : v_in_max;
    for (let i = 0; i <= 50; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / 50;
      const d = calcDutyAtVin(vin);
      const ped = i_out / ((1.0 - d) * nps);
      const di = (vin * d) / (l_pri_H * f_sw);
      const ipk = ped + di / 2.0;
      const idpk = i_out / (1.0 - d) + (nps * di) / 2.0;
      const vds = vin + nps * (v_out + v_d);
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((d * 100.0).toFixed(2)),
        i_pri_pk: Number(ipk.toFixed(3)),
        i_sec_pk: Number(idpk.toFixed(3)),
        v_ds_flat: Number(vds.toFixed(1)),
        t3_pct: 0.0
      });
    }

    const lossCurve = [];
    for (let i = 1; i <= 20; i++) {
      lossCurve.push(calcLossesAtLoad(i / 20));
    }

    return {
      mode: 'ccm',
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      p_out,
      v_d,
      f_sw,
      nps_ideal,
      nps,
      d_min_op,
      d_nom_op,
      d_max_op,
      t1_us: (d_max_op / f_sw) * 1e6,
      t2_us: ((1.0 - d_max_op) / f_sw) * 1e6,
      t3_us: 0.0,
      v_ds_flat,
      v_ds_ring,
      v_d1_piv,
      v_fet_rec,
      v_diode_rec,
      l_pri_limit_label: 'Min CCM L_pri',
      l_pri_limit_uH: l_pri_min_H * 1e6,
      l_pri_rec_uH,
      l_pri_chosen_uH,
      delta_i_pri,
      i_pri_pk,
      i_pri_val,
      i_pri_rms,
      i_d1_avg,
      i_d1_pk,
      i_d1_val,
      i_sec_rms,
      clampMag,
      comp,
      r_sense_max_mohm: r_sense_max * 1000.0,
      r_sense_used_mohm,
      v_drop_actual,
      p_rs_loss,
      p_fet_cond,
      p_fet_sw,
      p_fet_coss,
      p_d1_loss,
      p_loss_full,
      eff_calc,
      c_out_min_uF: c_out_min_F * 1e6,
      c_out_tran_uF: 0.0,
      c_out_rec_uF,
      i_out_cap_rms,
      esr_out_max_mohm,
      delta_v_out,
      v_cout_rating,
      c_in_min_uF: c_in_min_F * 1e6,
      c_in_rec_uF,
      i_in_cap_rms,
      delta_v_in,
      v_cin_rating,
      ns_aux_ns1,
      stressCurve,
      lossCurve,
      waveform: {
        mode: 'ccm',
        vin: v_in_min,
        v_out,
        v_d,
        nps,
        d: d_max_op,
        t1Frac: d_max_op,
        t2Frac: 1.0 - d_max_op,
        t3Frac: 0.0,
        i_in_avg: p_out / (v_in_min * eff),
        i_out,
        i_pri_val,
        i_pri_pk,
        i_sec_pk: i_d1_pk,
        i_sec_val: i_d1_val,
        v_ds_flat,
        v_ds_ring
      }
    };
  }

  function calculateDcm(inp, validation_flags) {
    const v_in_min = inp.v_in_min;
    const v_in_nom = inp.v_in_nom;
    const v_in_max = inp.v_in_max;
    const v_out = inp.v_out;
    const i_out = inp.i_out;
    const f_sw = inp.f_sw;
    const v_d = inp.v_d;
    const eff = inp.eff_est;
    const d_target = inp.d_max_target;
    const x_idle = inp.x_idle;
    const p_out = v_out * i_out;

    if (x_idle < 0.02 || x_idle >= 0.5) {
      throw new Error('Minimum DCM idle ratio x (t3/Ts) must be between 2% and 50%.');
    }
    if (d_target <= 0.05 || d_target >= 1.0 - x_idle - 0.02) {
      throw new Error(`Target D_max (${(d_target * 100).toFixed(0)}%) leaves insufficient time for demagnetization & ${(x_idle * 100).toFixed(0)}% idle period.`);
    }

    // Eqs. (1)-(3): Initial t1, I_pk estimate & Np/Ns turns ratio from Area A = Area B
    const t1_target = d_target / f_sw;
    const v_in_eff_min = Math.max(1.0, v_in_min - inp.v_drop_fet_rs);
    const nps_ideal = (v_in_eff_min * t1_target) / (Math.max(1e-9, (1.0 / f_sw) * (1.0 - x_idle) - t1_target) * (v_out + v_d));
    const nps = inp.nps_override > 0 ? inp.nps_override : pickTurnsRatio(nps_ideal);

    const v_ds_flat = v_in_max + (v_out + v_d) * nps;
    const v_ds_ring = v_ds_flat * 1.30;
    const v_d1_piv = v_out + v_in_max / nps;
    const v_fet_rec = std.findStandardVoltageRating(v_ds_flat, inp.margin_v_fet);
    const v_diode_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_diode);

    // Eqs. (6)-(7): Maximum t1 and Maximum Primary Inductance to stay DCM
    const t1_max = ((v_out + v_d) * nps * (1.0 / f_sw) * (1.0 - x_idle)) / (v_in_min + (v_out + v_d) * nps);
    const l_pri_max_H = (v_in_min * v_in_min * t1_max * t1_max * eff * f_sw) / (2.0 * v_out * i_out);
    const l_pri_rec_uH = findLargestInductorBelow_uH(l_pri_max_H * 1e6);
    const l_pri_chosen_uH = inp.l_pri_chosen_uH > 0 ? inp.l_pri_chosen_uH : l_pri_rec_uH;
    const l_pri_H = l_pri_chosen_uH * 1e-6;

    if (inp.l_pri_chosen_uH > 0 && inp.l_pri_chosen_uH > l_pri_max_H * 1e6 * 1.005) {
      validation_flags.push({
        type: 'danger',
        title: 'Inductance Exceeds Maximum DCM Boundary',
        message: `Selected L_pri (${l_pri_chosen_uH.toFixed(1)} uH) exceeds L_pri(max) (${(l_pri_max_H * 1e6).toFixed(1)} uH). Idle interval t3 collapses and converter enters CCM.`
      });
    }

    // Eqs. (8)-(10) & (23)-(25): Actual DCM Duty, Peak/RMS Currents & t1/t2/t3 intervals
    const evalDcmAtVin = vin => {
      const t1 = Math.sqrt((2.0 * v_out * i_out * l_pri_H) / (vin * vin * eff * f_sw));
      const d = t1 * f_sw;
      const t2 = (t1 * vin) / ((v_out + v_d) * nps);
      const t3 = (1.0 / f_sw) - t1 - t2;
      const ipk = (vin * t1) / l_pri_H;
      return { vin, t1, t2, t3, d, ipk, idpk: ipk * nps };
    };

    const atMin = evalDcmAtVin(v_in_min);
    const atNom = evalDcmAtVin(v_in_nom);
    const atMax = evalDcmAtVin(v_in_max);

    const d_max_op = atMin.d;
    const d_nom_op = atNom.d;
    const d_min_op = atMax.d;
    const i_pri_pk = atMin.ipk;
    const i_pri_rms = i_pri_pk * Math.sqrt(d_max_op / 3.0);
    const i_sec_pk = i_pri_pk * nps;
    const i_sec_rms = i_sec_pk * Math.sqrt((atMin.t2 * f_sw) / 3.0);

    if (atMin.t3 <= 0) {
      validation_flags.push({
        type: 'danger',
        title: 'Zero Idle Time (DCM Entered CCM at Vin_min)',
        message: `t1 + t2 (${((atMin.t1 + atMin.t2) * 1e6).toFixed(2)} us) >= Ts (${(1e6 / f_sw).toFixed(2)} us) at ${v_in_min} V. Reduce L_pri below ${(l_pri_max_H * 1e6).toFixed(1)} uH or raise f_sw / Np/Ns.`
      });
    } else if (atMin.t3 * f_sw < 0.08) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow DCM Idle Margin at Vin(min)',
        message: `Remaining dead/idle time t3 is only ${((atMin.t3 * f_sw) * 100).toFixed(1)}% of Ts at ${v_in_min} V; component tolerances could push into CCM.`
      });
    }

    // Eqs. (11)-(17): Sense Resistor, FET Losses (Conduction, Switching, Coss) & Diode Loss
    const r_sense_max = inp.v_cs_limit / i_pri_pk;
    const r_sense_rec_mohm = findStandardSenseMohm(r_sense_max * 1000.0 * 0.70);
    const r_sense_used_mohm = inp.r_sense_mohm > 0 ? inp.r_sense_mohm : r_sense_rec_mohm;
    const v_drop_actual = i_pri_pk * ((inp.rds_on_mohm + r_sense_used_mohm) / 1000.0);
    const p_rs_loss = i_pri_rms * i_pri_rms * (r_sense_used_mohm / 1000.0);
    const p_fet_cond = i_pri_rms * i_pri_rms * (inp.rds_on_mohm / 1000.0);

    const l_leak_H = inp.l_leak_uH > 0 ? inp.l_leak_uH * 1e-6 : l_pri_H * 0.015;
    const clampMag = computeRcdClampAndMag({
      v_in_min, v_in_max, v_out, v_d, f_sw, nps,
      l_pri_H, l_leak_H, c_oss_0_pF: inp.c_oss_0_pF, i_pri_pk, i_pri_rms, i_sec_rms,
      v_ds_flat, v_clamp_override: inp.v_clamp, delta_v_clamp_mv: inp.delta_v_clamp_mv,
      core_ae_mm2: inp.core_ae_mm2, core_ve_mm3: inp.core_ve_mm3, b_max_T: inp.b_max_T, k_u: inp.k_u
    });

    // Switching turn-off loss highest at Vin_max (Eq. 14) + Coss loss (Eqs. 15-16)
    const p_fet_sw = 0.25 * (inp.q_drv_nC * 1e-9 / inp.i_drv_A) * f_sw * atMax.ipk * v_ds_flat;
    const q_tot_coss = (inp.c_oss_0_pF * 1e-12) * 2.0 * (Math.sqrt(1.0 + v_ds_flat) - 1.0);
    const p_fet_coss = (f_sw * q_tot_coss * v_ds_flat) / 2.0;
    const p_d1_loss = i_out * v_d;
    const p_loss_full = p_fet_cond + p_fet_sw + p_fet_coss + p_rs_loss + p_d1_loss + clampMag.p_clamp_W;
    const eff_calc = p_out / (p_out + p_loss_full);

    // Eqs. (18)-(22): Output & Input Capacitors (Ripple + Transient)
    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(3));
    const delta_v_in = inp.delta_vin_pp > 0 ? inp.delta_vin_pp : Number((v_in_nom * 0.03).toFixed(3));
    const esr_drop = i_sec_pk * (inp.r_esr_mohm / 1000.0);
    const eff_cap_rip_V = delta_v_out - esr_drop;
    if (eff_cap_rip_V <= 0) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Cap ESR Exceeds Ripple Budget',
        message: `Peak secondary current (${i_sec_pk.toFixed(1)} A) across ${inp.r_esr_mohm} mOhm ESR alone produces ${(esr_drop * 1000).toFixed(0)} mV, above ${(delta_v_out * 1000).toFixed(0)} mV ripple target.`
      });
    }
    const c_out_ripple_F = (i_out * (1.0 - d_max_op)) / (Math.max(0.005, eff_cap_rip_V) * f_sw);
    const delta_i_tran = inp.delta_i_tran > 0 ? inp.delta_i_tran : Math.max(0.1, i_out * 0.5);
    const delta_v_tran = inp.delta_v_tran > 0 ? inp.delta_v_tran : Number((v_out * 0.03).toFixed(3));
    const c_out_tran_F = delta_i_tran / (2.0 * Math.PI * delta_v_tran * (inp.f_bw_khz * 1000.0));
    const c_out_min_F = Math.max(c_out_ripple_F, c_out_tran_F);
    const c_out_std_uF = std.findStandardCap_uF(c_out_min_F * 1e6);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_std_uF;
    if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < c_out_min_F * 1e6 * 0.99) {
      validation_flags.push({
        type: 'warning',
        title: 'Selected Output Capacitance Below Minimum',
        message: `Selected C_out (${inp.c_out_chosen_uF} uF) is below minimum required ${(c_out_min_F * 1e6).toFixed(1)} uF for ripple/transient target.`
      });
    }
    const i_out_cap_rms = Math.sqrt(Math.max(0.0, i_sec_rms * i_sec_rms - i_out * i_out));
    const esr_out_max_mohm = (delta_v_out / Math.max(0.1, i_sec_pk)) * 1000.0;

    const c_in_min_F = (i_pri_pk * d_max_op) / (2.0 * f_sw * delta_v_in);
    const c_in_rec_uF = Math.max(4.7, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const i_in_cap_rms = Math.sqrt(Math.max(0.0, (i_pri_pk * i_pri_pk * d_max_op) / 3.0 - Math.pow(p_out / (v_in_min * eff), 2)));

    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.45);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.35);
    const ns_aux_ns1 = inp.v_aux > 0 ? (inp.v_aux + inp.v_d_aux) / (v_out + v_d) : 0.0;
    const comp = computeSmallSignalAndComp({
      mode: 'dcm', v_in_min, v_in_nom, v_in_max, v_out, i_out, f_sw, nps,
      d_min_op, d_nom_op, d_max_op, l_pri_H, c_out_F: c_out_rec_uF * 1e-6,
      r_esr_mohm: inp.r_esr_mohm, r_sense_ohm: r_sense_used_mohm / 1000.0,
      v_slope_comp: inp.v_slope_comp, r_fb_top_kohm: inp.r_fb_top_kohm,
      r_pullup_kohm: inp.r_pullup_kohm, opto_ctr: inp.opto_ctr, f_c_override_khz: inp.f_c_comp_khz
    });

    const stressCurve = [];
    const sweepMin = v_in_max - v_in_min < 1.0 ? v_in_min * 0.85 : v_in_min;
    const sweepMax = v_in_max - v_in_min < 1.0 ? v_in_max * 1.15 : v_in_max;
    for (let i = 0; i <= 50; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / 50;
      const pt = evalDcmAtVin(vin);
      const vds = vin + (v_out + v_d) * nps;
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((pt.d * 100.0).toFixed(2)),
        i_pri_pk: Number(pt.ipk.toFixed(3)),
        i_sec_pk: Number(pt.idpk.toFixed(3)),
        v_ds_flat: Number(vds.toFixed(1)),
        t3_pct: Number((Math.max(0.0, pt.t3 * f_sw) * 100.0).toFixed(2))
      });
    }

    const lossCurve = [];
    const v_ds_nom = v_in_nom + (v_out + v_d) * nps;
    for (let i = 1; i <= 20; i++) {
      const i_ld = Math.max(0.05, i_out * (i / 20));
      const p_ld = v_out * i_ld;
      const t1_l = Math.sqrt((2.0 * v_out * i_ld * l_pri_H) / (v_in_nom * v_in_nom * eff * f_sw));
      const d_l = t1_l * f_sw;
      const ipk_l = (v_in_nom * t1_l) / l_pri_H;
      const irms_l = ipk_l * Math.sqrt(d_l / 3.0);
      const p_fc = irms_l * irms_l * (inp.rds_on_mohm / 1000.0);
      const p_sw_l = 0.25 * (inp.q_drv_nC * 1e-9 / inp.i_drv_A) * f_sw * ipk_l * v_ds_nom;
      const p_rs_l = irms_l * irms_l * (r_sense_used_mohm / 1000.0);
      const v_cl_nom = Math.max(1.0, clampMag.v_clamp - v_in_nom);
      const p_clamp_l = 0.5 * ipk_l * ipk_l * l_leak_H * f_sw * (v_cl_nom / Math.max(1.0, v_cl_nom + v_out * nps));
      const p_tot = p_fc + p_sw_l + p_fet_coss + p_rs_l + i_ld * v_d + p_clamp_l;
      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    return {
      mode: 'dcm',
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      p_out,
      v_d,
      f_sw,
      nps_ideal,
      nps,
      d_min_op,
      d_nom_op,
      d_max_op,
      t1_us: atMin.t1 * 1e6,
      t2_us: atMin.t2 * 1e6,
      t3_us: atMin.t3 * 1e6,
      v_ds_flat,
      v_ds_ring,
      v_d1_piv,
      v_fet_rec,
      v_diode_rec,
      l_pri_limit_label: 'Max DCM L_pri',
      l_pri_limit_uH: l_pri_max_H * 1e6,
      l_pri_rec_uH,
      l_pri_chosen_uH,
      delta_i_pri: i_pri_pk,
      i_pri_pk,
      i_pri_val: 0.0,
      i_pri_rms,
      i_d1_avg: i_out,
      i_d1_pk: i_sec_pk,
      i_d1_val: 0.0,
      i_sec_rms,
      clampMag,
      comp,
      r_sense_max_mohm: r_sense_max * 1000.0,
      r_sense_used_mohm,
      v_drop_actual,
      p_rs_loss,
      p_fet_cond,
      p_fet_sw,
      p_fet_coss,
      p_d1_loss,
      p_loss_full,
      eff_calc,
      c_out_min_uF: c_out_min_F * 1e6,
      c_out_ripple_uF: c_out_ripple_F * 1e6,
      c_out_tran_uF: c_out_tran_F * 1e6,
      c_out_rec_uF,
      i_out_cap_rms,
      esr_out_max_mohm,
      delta_v_out,
      v_cout_rating,
      c_in_min_uF: c_in_min_F * 1e6,
      c_in_rec_uF,
      i_in_cap_rms,
      delta_v_in,
      v_cin_rating,
      ns_aux_ns1,
      stressCurve,
      lossCurve,
      waveform: {
        mode: 'dcm',
        vin: v_in_min,
        v_out,
        v_d,
        nps,
        d: atMin.d,
        t1Frac: atMin.t1 * f_sw,
        t2Frac: Math.min(1.0 - atMin.t1 * f_sw, atMin.t2 * f_sw),
        t3Frac: Math.max(0.0, atMin.t3 * f_sw),
        i_in_avg: p_out / (v_in_min * eff),
        i_out,
        i_pri_val: 0.0,
        i_pri_pk,
        i_sec_pk,
        i_sec_val: 0.0,
        v_ds_flat,
        v_ds_ring
      }
    };
  }

  function calculate(inp) {
    const validation_flags = [];
    if (!(inp.v_in_min > 0) || !(inp.v_in_nom > 0) || !(inp.v_in_max > 0)) {
      throw new Error('Input voltages (Vin Min / Nom / Max) must be greater than 0 V.');
    }
    if (inp.v_in_min > inp.v_in_nom || inp.v_in_nom > inp.v_in_max) {
      throw new Error('Input voltage must satisfy Vin(min) <= Vin(nom) <= Vin(max).');
    }
    if (!(inp.v_out > 0) || !(inp.i_out > 0)) {
      throw new Error('Output voltage (V_out) and output current (I_out) must be greater than 0.');
    }
    if (!(inp.f_sw > 0) || !(inp.eff_est > 0 && inp.eff_est <= 1.0)) {
      throw new Error('Switching frequency and efficiency must be valid positive values.');
    }
    if (!(inp.p_out_min_pct > 0 && inp.p_out_min_pct <= 100) || !(inp.r_fb_top_kohm > 0)) {
      throw new Error('Minimum load threshold (% P_out) and FB top resistor must be positive.');
    }
    if (!(inp.f_bw_khz > 0) || !(inp.i_drv_A > 0)) {
      throw new Error('Transient bandwidth and gate drive sink current must be positive.');
    }

    const fb = inp.op_mode === 'dcm'
      ? calculateDcm(inp, validation_flags)
      : calculateCcm(inp, validation_flags);

    if (fb.clampMag && fb.clampMag.v_clamp <= fb.v_ds_flat) {
      validation_flags.push({
        type: 'warning',
        title: 'RCD Clamp Voltage Below Flat-Top Drain Voltage',
        message: `Clamp voltage (${fb.clampMag.v_clamp.toFixed(1)} V) <= reflected drain plateau (${fb.v_ds_flat.toFixed(1)} V); clamp will conduct continuously and overheat. Raise V_clamp above ${(fb.v_ds_flat * 1.15).toFixed(0)} V.`
      });
    }
    if (fb.comp && fb.comp.r_led_kohm > fb.comp.r_led_max_kohm) {
      validation_flags.push({
        type: 'warning',
        title: 'Optocoupler Loop Bias Headroom Exceeded',
        message: `Required R_led (${fb.comp.r_led_kohm.toFixed(2)} kOhm) exceeds bias headroom max (${fb.comp.r_led_max_kohm.toFixed(2)} kOhm) for V_out=${fb.v_out} V and CTR=${inp.opto_ctr}. Lower f_c target or increase optocoupler CTR.`
      });
    }
    if (fb.comp && fb.comp.phase_margin_deg < 45.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Low Control Loop Phase Margin (< 45 deg)',
        message: `Estimated Type-2 loop phase margin is ${fb.comp.phase_margin_deg.toFixed(1)} deg at f_c=${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz. Reduce crossover target or increase C_out to restore >= 45 deg margin.`
      });
    }

    const bom = [
      {
        stage: 'Transformer',
        component: 'Isolation Flyback Transformer (T1)',
        calculated_stress: `Np/Ns = ${fb.nps.toFixed(2)}:1, L_pri = ${fb.l_pri_chosen_uH.toFixed(1)} uH, I_pk = ${fb.i_pri_pk.toFixed(2)} A`,
        recommended_part: `${fb.l_pri_chosen_uH.toFixed(1)} uH (${fb.nps.toFixed(2)}:1, I_sat >= ${Math.ceil(fb.i_pri_pk * 1.25)} A, I_rms >= ${fb.i_pri_rms.toFixed(2)} A)`,
        notes: `${fb.mode.toUpperCase()} design, low leakage (< 1-2% L_pri) with reinforced isolation`
      },
      {
        stage: 'Primary',
        component: 'Primary Switching MOSFET (Q1)',
        calculated_stress: `V_ds(flat) = ${fb.v_ds_flat.toFixed(0)} V (~${fb.v_ds_ring.toFixed(0)} V w/ ring), I_rms = ${fb.i_pri_rms.toFixed(2)} A, I_pk = ${fb.i_pri_pk.toFixed(2)} A`,
        recommended_part: `N-Ch Power FET (V_ds >= ${fb.v_fet_rec} V, R_ds <= ${inp.rds_on_mohm} mOhm)`,
        notes: 'Include primary RCD / Zener clamp across L_lk to limit drain spike below V_ds(max)'
      },
      {
        stage: 'Primary',
        component: 'Current Sense Resistor (R_sense)',
        calculated_stress: `R_max = ${fb.r_sense_max_mohm.toFixed(0)} mOhm, P_loss = ${fb.p_rs_loss.toFixed(2)} W`,
        recommended_part: `${fb.r_sense_used_mohm.toFixed(0)} mOhm Non-Inductive Shunt (>= ${Math.max(0.25, Number((fb.p_rs_loss * 2).toFixed(1)))} W)`,
        notes: `Peak CS threshold ${(inp.v_cs_limit * 1000).toFixed(0)} mV with Kelvin return trace`
      },
      {
        stage: 'Secondary',
        component: 'Output Rectifier Diode (D1)',
        calculated_stress: `V_PIV = ${fb.v_d1_piv.toFixed(1)} V, I_avg = ${fb.i_d1_avg.toFixed(2)} A, I_pk = ${fb.i_d1_pk.toFixed(2)} A`,
        recommended_part: `Schottky / Fast Rectifier (V_rrm >= ${fb.v_diode_rec} V, I_f >= ${Math.ceil(fb.i_d1_avg * 2.0)} A)`,
        notes: `Est. conduction loss ${fb.p_d1_loss.toFixed(2)} W at V_d = ${fb.v_d.toFixed(2)} V`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Capacitor Bank (C_out)',
        calculated_stress: `C >= ${fb.c_out_min_uF.toFixed(1)} uF, I_rms = ${fb.i_out_cap_rms.toFixed(2)} A, ESR <= ${fb.esr_out_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${fb.c_out_rec_uF} uF / ${fb.v_cout_rating} V Low-ESR Polymer/Ceramic`,
        notes: `Optional small post-LC pi-filter lowers HF switching spikes below ${(fb.delta_v_out * 1000).toFixed(0)} mVpp`
      },
      {
        stage: 'Primary',
        component: 'RCD Snubber Clamp (D_c, R_c, C_c)',
        calculated_stress: `V_clamp = ${fb.clampMag.v_clamp.toFixed(0)} V, P_clamp = ${fb.clampMag.p_clamp_W.toFixed(2)} W, L_lk = ${fb.clampMag.l_leak_uH.toFixed(2)} uH`,
        recommended_part: `${fb.clampMag.r_clamp_kohm.toFixed(1)} kOhm / ${fb.clampMag.c_clamp_uF.toFixed(2)} uF + Fast Diode >= ${Math.ceil(fb.clampMag.v_clamp_diode_min * 1.3)} V`,
        notes: `Clamps leakage ring (~${fb.clampMag.v_ds_ring_lk.toFixed(0)} V unclamped) across L_lk`
      },
      {
        stage: 'Primary',
        component: 'Input Bulk / Decoupling Caps (C_in)',
        calculated_stress: `C >= ${fb.c_in_min_uF.toFixed(1)} uF, I_rms = ${fb.i_in_cap_rms.toFixed(2)} A, V_dc >= ${fb.v_cin_rating} V`,
        recommended_part: `${fb.c_in_rec_uF} uF / ${fb.v_cin_rating} V Low-ESR Cap Bank`,
        notes: 'Account for MLCC DC-bias derating near Vin(max)'
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      Flyback: fb,
      BOM: bom
    };
  }

  function buildPayload(raw) {
    const v_in_min = parseFloat(raw.v_in_min);
    const v_in_max = parseFloat(raw.v_in_max);
    const v_out = parseFloat(raw.v_out);
    const i_out = parseFloat(raw.i_out);
    if (!(v_in_min > 0) || !(v_in_max > 0) || !(v_out > 0) || !(i_out > 0)) {
      return null;
    }

    const op_mode = raw.op_mode === 'dcm' ? 'dcm' : 'ccm';
    const v_in_nom = numOr(raw.v_in_nom, Number(((v_in_min + v_in_max) / 2.0).toFixed(1)));
    const f_sw_khz = numOr(raw.f_sw_khz, op_mode === 'dcm' ? 150.0 : 250.0);
    const d_max_target_pct = numOr(raw.d_max_target_pct, op_mode === 'dcm' ? 45.0 : 50.0);
    const v_d = numOr(raw.v_d, 0.5);
    const eff_pct = numOr(raw.eff_pct, op_mode === 'dcm' ? 88.0 : 91.0);
    const p_out_min_pct = numOr(raw.p_out_min_pct, 25.0);
    const x_idle_pct = numOr(raw.x_idle_pct, 20.0);
    const nps_override = numOr(raw.nps_override, 0.0);
    const l_pri_chosen_uH = numOr(raw.l_pri_chosen_uH, 0.0);
    const v_cs_limit = numOr(raw.v_cs_limit, 0.9);
    const r_sense_mohm = numOr(raw.r_sense_mohm, 0.0);
    const rds_on_mohm = numOr(raw.rds_on_mohm, 120.0);
    const t_sw_ns = numOr(raw.t_sw_ns, 25.0);
    const c_oss_0_pF = numOr(raw.c_oss_0_pF, 450.0);
    const q_drv_nC = numOr(raw.q_drv_nC, op_mode === 'dcm' ? 10.0 : 12.0);
    const i_drv_A = numOr(raw.i_drv_A, op_mode === 'dcm' ? 0.4 : 1.5);
    const margin_v_fet = numOr(raw.margin_v_fet, 1.6);
    const margin_v_diode = numOr(raw.margin_v_diode, 1.5);
    const delta_vout_pp = numOr(raw.delta_vout_mv, 0.0) / 1000.0;
    const delta_vin_pp = numOr(raw.delta_vin_mv, 0.0) / 1000.0;
    const v_drop_fet_rs = numOr(raw.v_drop_fet_rs, 0.5);
    const r_esr_mohm = numOr(raw.r_esr_mohm, 15.0);
    const c_out_chosen_uF = numOr(raw.c_out_chosen_uF, 0.0);
    const delta_i_tran = numOr(raw.delta_i_tran, 0.0);
    const delta_v_tran = numOr(raw.delta_v_tran_mv, 0.0) / 1000.0;
    const f_bw_khz = numOr(raw.f_bw_khz, 5.0);
    const v_aux = numOr(raw.v_aux, 0.0);
    const v_d_aux = numOr(raw.v_d_aux, 0.7);
    const l_leak_uH = numOr(raw.l_leak_uH, 0.0);
    const v_clamp = numOr(raw.v_clamp, 0.0);
    const delta_v_clamp_mv = numOr(raw.delta_v_clamp_mv, 0.0);
    const r_pullup_kohm = numOr(raw.r_pullup_kohm, 5.0);
    const v_slope_comp = numOr(raw.v_slope_comp, 0.105);
    const r_fb_top_kohm = numOr(raw.r_fb_top_kohm, 10.0);
    const opto_ctr = numOr(raw.opto_ctr, 1.5);
    const f_c_comp_khz = numOr(raw.f_c_comp_khz, 0.0);

    return {
      op_mode,
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      f_sw: f_sw_khz * 1000.0,
      d_max_target: d_max_target_pct / 100.0,
      v_d,
      eff_est: eff_pct / 100.0,
      p_out_min_pct,
      x_idle: x_idle_pct / 100.0,
      nps_override,
      l_pri_chosen_uH,
      v_cs_limit,
      r_sense_mohm,
      rds_on_mohm,
      t_sw_ns,
      c_oss_0_pF,
      q_drv_nC,
      i_drv_A,
      margin_v_fet,
      margin_v_diode,
      delta_vout_pp,
      delta_vin_pp,
      v_drop_fet_rs,
      r_esr_mohm,
      c_out_chosen_uF,
      delta_i_tran,
      delta_v_tran,
      f_bw_khz,
      v_aux,
      v_d_aux,
      l_leak_uH,
      v_clamp,
      delta_v_clamp_mv,
      r_pullup_kohm,
      v_slope_comp,
      r_fb_top_kohm,
      opto_ctr,
      f_c_comp_khz,
      core_ae_mm2: numOr(raw.core_ae_mm2, 0.0),
      core_ve_mm3: numOr(raw.core_ve_mm3, 0.0),
      b_max_T: numOr(raw.b_max_T, 0.0),
      k_u: numOr(raw.k_u, 0.0)
    };
  }

  function formatViewModel(data) {
    const fb = data.Flyback;
    const bom = data.BOM;
    const inp = data.inputs;
    const isDcm = fb.mode === 'dcm';

    const okBanner = {
      type: 'ok',
      title: `${fb.mode.toUpperCase()} Flyback Design Verified`,
      message: `Np/Ns = ${fb.nps.toFixed(2)}:1, L_pri = ${fb.l_pri_chosen_uH.toFixed(1)} uH, D = ${(fb.d_min_op * 100).toFixed(1)}%-${(fb.d_max_op * 100).toFixed(1)}%, I_pri(pk) = ${fb.i_pri_pk.toFixed(2)} A, Q1 V_ds = ${fb.v_ds_flat.toFixed(0)} V (${fb.v_fet_rec} V rating), D1 V_PIV = ${fb.v_d1_piv.toFixed(1)} V.`
    };

    const metrics = [
      {
        title: `Transformer (${fb.mode.toUpperCase()})`,
        value: `${fb.l_pri_chosen_uH.toFixed(1)}`,
        unit: 'uH',
        subtext: `Np/Ns = ${fb.nps.toFixed(2)}:1 | Limit ${fb.l_pri_limit_uH.toFixed(1)} uH`
      },
      {
        title: 'Primary Peak / RMS',
        value: `${fb.i_pri_pk.toFixed(2)}`,
        unit: 'A',
        subtext: `I_rms = ${fb.i_pri_rms.toFixed(2)} A | D_max ${(fb.d_max_op * 100).toFixed(1)}%`
      },
      {
        title: 'FET & Diode Stress',
        value: `${fb.v_ds_flat.toFixed(0)} V`,
        unit: `${fb.v_d1_piv.toFixed(1)} V`,
        subtext: `Q1 >= ${fb.v_fet_rec} V | D1 >= ${fb.v_diode_rec} V`
      },
      {
        title: 'Caps & Est. Eff',
        value: `${fb.c_out_rec_uF} uF`,
        unit: `${(fb.eff_calc * 100).toFixed(1)}%`,
        subtext: `I_Cout ${fb.i_out_cap_rms.toFixed(2)} A | Loss ${fb.p_loss_full.toFixed(2)} W`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const coreRows = [
      rowSpec('Transformer Turns Ratio', 'Np / Ns', `${fb.nps.toFixed(2)} : 1`, `Ideal ${fb.nps_ideal.toFixed(3)}:1 for D_max=${(inp.d_max_target * 100).toFixed(0)}%${fb.ns_aux_ns1 > 0 ? ` | Aux Ns2/Ns1 = ${fb.ns_aux_ns1.toFixed(2)}` : ''}`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `V_out = ${fb.v_out} V`, `V_d = ${fb.v_d} V`, `D_target = ${(inp.d_max_target * 100).toFixed(0)}%`],
        formula: isDcm
          ? 'Np/Ns = ((Vin_min - V_drop) * t1) / ((Ts*(1 - x) - t1) * (V_out + V_d))'
          : 'Np/Ns = (Vin_min / (V_out + V_d)) * (D_max / (1 - D_max))',
        calc: `Ideal = ${fb.nps_ideal.toFixed(3)} -> Used ${fb.nps.toFixed(2)} : 1`
      }),
      rowSpec('Duty Cycle Envelope & Timing', 'D / t1, t2, t3', `${(fb.d_min_op * 100).toFixed(1)}% - ${(fb.d_max_op * 100).toFixed(1)}%`, `t1=${fb.t1_us.toFixed(2)} us, t2=${fb.t2_us.toFixed(2)} us${isDcm ? `, t3=${fb.t3_us.toFixed(2)} us` : ''}`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `Vin_max = ${inp.v_in_max} V`, `Np/Ns = ${fb.nps.toFixed(2)}`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: isDcm
          ? 't1 = sqrt(2*V_out*I_out*L_pri / (Vin^2*f_sw*eta)); t2 = t1*Vin/((V_out+V_d)*Np/Ns); t3 = Ts - t1 - t2'
          : 'D = Np/Ns*(V_out + V_d) / (Vin + Np/Ns*(V_out + V_d))',
        calc: `D_max @ ${inp.v_in_min}V: ${(fb.d_max_op * 100).toFixed(1)}% | D_min @ ${inp.v_in_max}V: ${(fb.d_min_op * 100).toFixed(1)}%`
      }),
      rowSpec(isDcm ? 'Primary Inductance (Max DCM / Chosen)' : 'Primary Inductance (Min CCM / Chosen)', 'L_pri', `${fb.l_pri_limit_uH.toFixed(1)} uH / ${fb.l_pri_chosen_uH.toFixed(1)} uH`, `Std rec: ${fb.l_pri_rec_uH} uH${isDcm ? ' (must be <= L_max)' : ` (@ ${inp.p_out_min_pct}% CCM boundary)`}`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `P_out = ${fb.p_out.toFixed(1)} W`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`, `eta = ${(inp.eff_est * 100).toFixed(0)}%`],
        formula: isDcm
          ? 'L_pri_max = Vin_min^2 * t1_max^2 * eta * f_sw / (2 * V_out * I_out)'
          : 'L_min = Vin_min^2 * D_max^2 * eta / (2 * f_sw * P_out_min)',
        calc: `Boundary ${fb.l_pri_limit_uH.toFixed(1)} uH -> Chosen ${fb.l_pri_chosen_uH.toFixed(1)} uH`
      }),
      rowSpec('Primary Peak, Valley & RMS Current', 'I_pk / I_val / I_rms', `${fb.i_pri_pk.toFixed(2)} A / ${fb.i_pri_val.toFixed(2)} A / ${fb.i_pri_rms.toFixed(2)} A`, `Ripple dI_pri = ${fb.delta_i_pri.toFixed(2)} A @ Vin(min)`, {
        params: [`L_pri = ${fb.l_pri_chosen_uH} uH`, `I_out = ${fb.i_out} A`, `Np/Ns = ${fb.nps.toFixed(2)}`, `D_max = ${fb.d_max_op.toFixed(3)}`],
        formula: isDcm
          ? 'I_pk = sqrt(2*V_out*I_out / (L_pri*f_sw*eta)); I_rms = I_pk * sqrt(D_max / 3)'
          : 'I_pk = I_out/((1-D)*Np/Ns) + Vin*D/(2*L_pri*f_sw); I_rms = sqrt(D*(I_ped^2 + dI^2/12))',
        calc: `I_pk = ${fb.i_pri_pk.toFixed(2)} A | Valley = ${fb.i_pri_val.toFixed(2)} A | I_rms = ${fb.i_pri_rms.toFixed(2)} A`
      }),
      rowSpec('Current Sense Resistor & Drop', 'R_sense / P_Rs', `${fb.r_sense_used_mohm.toFixed(0)} mOhm / ${fb.p_rs_loss.toFixed(2)} W`, `Max allowed ${fb.r_sense_max_mohm.toFixed(0)} mOhm | Peak Q1+Rs drop ${fb.v_drop_actual.toFixed(2)} V${fb.mode === 'dcm' ? ` (vs ${inp.v_drop_fet_rs.toFixed(2)} V assumed)` : ''}`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `I_pri_pk = ${fb.i_pri_pk.toFixed(2)} A`, `I_pri_rms = ${fb.i_pri_rms.toFixed(2)} A`],
        formula: 'R_sense <= V_cs / I_pri_pk; V_drop = I_pri_pk * (R_ds(on) + R_sense); P_Rs = I_pri_rms^2 * R_sense',
        calc: `R_max = ${fb.r_sense_max_mohm.toFixed(0)} mOhm -> Used ${fb.r_sense_used_mohm.toFixed(0)} mOhm | V_drop = ${fb.v_drop_actual.toFixed(2)} V (${fb.p_rs_loss.toFixed(2)} W)`
      }),
      rowSpec('Core Geometry, Turns & Air Gap', 'Kg / Core / Np:Ns', `${fb.clampMag.mag.core.name} (${fb.clampMag.mag.n_pri}:${fb.clampMag.mag.n_sec}T)`, `Kg >= ${fb.clampMag.mag.kg_min_cm5.toExponential(2)} cm^5 | Gap ${fb.clampMag.mag.l_gap_mm.toFixed(3)} mm | AWG ${fb.clampMag.mag.awg_pri}/${fb.clampMag.mag.awg_sec}`, {
        params: [`Ae = ${fb.clampMag.mag.core.ae_mm2} mm^2`, `Ve = ${fb.clampMag.mag.core.ve_mm3} mm^3`, `B_max = ${(fb.clampMag.mag.b_max_mT / 1000).toFixed(2)} T`, `K_u = ${(fb.clampMag.mag.k_u_used || 0.5).toFixed(2)}`],
        formula: 'Kg >= (rho_Cu * L_pri^2 * I_rms_tot^2 * I_pk^2 * 10^8) / (B_max^2 * P_cu * K_u); Np >= L_pri*I_pk / (B_max*Ae)',
        calc: `Core ${fb.clampMag.mag.core.name} | Np=${fb.clampMag.mag.n_pri}, Ns=${fb.clampMag.mag.n_sec} | Gap=${fb.clampMag.mag.l_gap_mm.toFixed(3)} mm | 100C Rdc ${fb.clampMag.mag.r_dc_pri_mohm.toFixed(0)}/${fb.clampMag.mag.r_dc_sec_mohm.toFixed(0)} mOhm`
      })
    ];

    const stressRows = [
      rowSpec('Primary MOSFET Voltage Stress', 'V_ds(flat / w/ ring)', `${fb.v_ds_flat.toFixed(0)} V / ~${fb.v_ds_ring.toFixed(0)} V`, `Recommend >= ${fb.v_fet_rec} V FET (${inp.margin_v_fet}x flat-top)`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `Np/Ns = ${fb.nps.toFixed(2)}`, `V_out = ${fb.v_out} V`, `V_d = ${fb.v_d} V`],
        formula: 'V_ds(max) = Vin_max + (Np/Ns) * (V_out + V_d)',
        calc: `${inp.v_in_max} + ${fb.nps.toFixed(2)}*(${fb.v_out} + ${fb.v_d}) = ${fb.v_ds_flat.toFixed(1)} V -> Rec >= ${fb.v_fet_rec} V`
      }),
      rowSpec('Secondary Rectifier D1 Stress & Loss', 'V_PIV / I_D1 / P_D1', `${fb.v_d1_piv.toFixed(1)} V / ${fb.i_d1_pk.toFixed(1)} A pk / ${fb.p_d1_loss.toFixed(2)} W`, `Recommend >= ${fb.v_diode_rec} V (${inp.margin_v_diode}x) | Sec RMS ${fb.i_sec_rms.toFixed(2)} A`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `V_out = ${fb.v_out} V`, `Np/Ns = ${fb.nps.toFixed(2)}`, `V_d = ${fb.v_d} V`],
        formula: 'V_PIV = V_out + Vin_max / (Np/Ns); P_D1 = I_out * V_d',
        calc: `V_PIV = ${fb.v_d1_piv.toFixed(1)} V -> >= ${fb.v_diode_rec} V | I_sec_rms = ${fb.i_sec_rms.toFixed(2)} A`
      }),
      rowSpec('Output Filter Capacitor Bank', 'C_out / I_Cout_rms', `>= ${fb.c_out_min_uF.toFixed(1)} uF (${fb.c_out_rec_uF} uF)`, `I_Cout_rms = ${fb.i_out_cap_rms.toFixed(2)} A | ESR <= ${fb.esr_out_max_mohm.toFixed(1)} mOhm`, {
        params: [`I_out = ${fb.i_out} A`, `dV_out = ${(fb.delta_v_out * 1000).toFixed(0)} mVpp`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: isDcm
          ? 'Cout_rip = I_out*(1-D)/((dV - I_sec_pk*ESR)*f_sw); I_Cout_rms = sqrt(I_sec_rms^2 - I_out^2)'
          : 'Cout >= I_out*D_max / (f_sw*dV_out); I_Cout_rms = I_out * sqrt(D_max/(1-D_max))',
        calc: `Min ${fb.c_out_min_uF.toFixed(1)} uF -> Rec ${fb.c_out_rec_uF} uF / ${fb.v_cout_rating} V (${fb.i_out_cap_rms.toFixed(2)} A RMS)`
      }),
      rowSpec('Input Capacitor Bank', 'C_in / I_Cin_rms', `>= ${fb.c_in_min_uF.toFixed(1)} uF (${fb.c_in_rec_uF} uF)`, `I_Cin_rms = ${fb.i_in_cap_rms.toFixed(2)} A, V_dc >= ${fb.v_cin_rating} V`, {
        params: [`I_pri_pk = ${fb.i_pri_pk.toFixed(2)} A`, `D_max = ${fb.d_max_op.toFixed(3)}`, `dV_in = ${(fb.delta_v_in * 1000).toFixed(0)} mVpp`],
        formula: isDcm
          ? 'Cin >= I_pk*D/(2*f_sw*dV_in); I_Cin_rms = sqrt(I_pk^2*D/3 - (P_out/(Vin*eta))^2)'
          : 'Cin >= I_pri_pk*D_max/(2*f_sw*dV_in); I_Cin_rms = (I_out/Np/Ns)*sqrt(D/(1-D))',
        calc: `Min ${fb.c_in_min_uF.toFixed(1)} uF -> Rec ${fb.c_in_rec_uF} uF / ${fb.v_cin_rating} V (${fb.i_in_cap_rms.toFixed(2)} A RMS)`
      }),
      rowSpec('FET Conduction, Switching, Coss & Clamp Loss', 'P_loss / eta', `${fb.p_loss_full.toFixed(2)} W / ${(fb.eff_calc * 100).toFixed(1)}%`, `Cond ${fb.p_fet_cond.toFixed(2)} W + Sw ${fb.p_fet_sw.toFixed(2)} W + Coss ${fb.p_fet_coss.toFixed(2)} W + Clamp ${fb.clampMag.p_clamp_W.toFixed(2)} W + D1 ${fb.p_d1_loss.toFixed(2)} W`, {
        params: [`R_ds(on) = ${inp.rds_on_mohm} mOhm`, `C_oss(0) = ${inp.c_oss_0_pF} pF`, `P_out = ${fb.p_out.toFixed(1)} W`],
        formula: 'P_loss = I_rms^2*(R_ds+R_s) + P_sw + P_Coss + P_clamp + I_out*V_d',
        calc: `Total loss = ${fb.p_loss_full.toFixed(2)} W (incl. ${fb.clampMag.p_clamp_W.toFixed(2)} W clamp) -> Est. Efficiency = ${(fb.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec('RCD Snubber Clamp & Leakage Ringing', 'R_clamp / C_clamp / P', `${fb.clampMag.r_clamp_kohm.toFixed(1)} kOhm / ${fb.clampMag.c_clamp_uF.toFixed(2)} uF / ${fb.clampMag.p_clamp_W.toFixed(2)} W`, `V_clamp = ${fb.clampMag.v_clamp.toFixed(0)} V (D_c >= ${Math.ceil(fb.clampMag.v_clamp_diode_min)} V) | Ring ~${fb.clampMag.v_ds_ring_lk.toFixed(0)} V`, {
        params: [`L_lk = ${fb.clampMag.l_leak_uH.toFixed(2)} uH`, `I_pk = ${fb.i_pri_pk.toFixed(2)} A`, `V_clamp = ${fb.clampMag.v_clamp.toFixed(0)} V`, `dV_c = ${fb.clampMag.delta_v_clamp_mv.toFixed(0)} mV`],
        formula: 'R_c = 2*(V_c-Vin)*((V_c-Vin)-V_out*N)/(L_lk*I_pk^2*f_sw); P_c = 0.5*I_pk^2*L_lk*f_sw*(V_c-Vin)/(V_c-Vin+V_out*N)',
        calc: `R_c = ${fb.clampMag.r_clamp_kohm.toFixed(1)} kOhm | C_c = ${fb.clampMag.c_clamp_uF.toFixed(2)} uF | D_c >= ${Math.ceil(fb.clampMag.v_clamp_diode_min)} V | P_clamp = ${fb.clampMag.p_clamp_W.toFixed(2)} W`
      }),
      rowSpec('Small-Signal Plant Poles, Zeros & RHPZ', 'f_p / f_esr / f_RHP', `${(fb.comp.f_p_hz / 1000).toFixed(2)} kHz / ${(fb.comp.f_z_esr_hz / 1000).toFixed(1)} kHz${fb.comp.f_rhp_hz > 0 ? ` / ${(fb.comp.f_rhp_hz / 1000).toFixed(1)} kHz` : ''}`, `Crossover f_c = ${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz | Phase Margin ${fb.comp.phase_margin_deg.toFixed(1)} deg`, {
        params: [`A_dc = ${(20 * Math.log10(Math.max(1e-4, fb.comp.a_dc_min))).toFixed(1)} dB`, `f_p = ${fb.comp.f_p_hz.toFixed(0)} Hz`, `f_esr = ${(fb.comp.f_z_esr_hz / 1000).toFixed(1)} kHz`],
        formula: isDcm ? 'fp = 2 / (2*pi*R_out*C_out); A_dc = sqrt(R_out*L_pri*f_sw/2) / R_i' : 'fp = (1+D)/(2*pi*R_out*C_out); f_rhp = R_out*(1-D)^2 / (2*pi*L_s*D)',
        calc: `f_c = ${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz | Gain@fc = ${fb.comp.gain_fc_db.toFixed(1)} dB | PM ~ ${fb.comp.phase_margin_deg.toFixed(1)} deg`
      }),
      rowSpec('Type-2 Feedback & Opto Compensation', 'R_led / C_zero / C_pole', `${fb.comp.r_led_kohm.toFixed(2)} kOhm / ${fb.comp.c_zero_opto_nF.toFixed(1)} nF / ${fb.comp.c_pole_opto_nF.toFixed(2)} nF`, `R_fb = ${fb.comp.r_fb_top_kohm.toFixed(1)}k / ${fb.comp.r_fb_bot_kohm.toFixed(2)}k | EA: ${fb.comp.r_comp_kohm.toFixed(1)}k, ${fb.comp.c_zero_ea_nF.toFixed(1)}nF, ${fb.comp.c_pole_ea_nF.toFixed(2)}nF`, {
        params: [`f_c = ${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz`, `R_top = ${inp.r_fb_top_kohm} kOhm`, `CTR = ${inp.opto_ctr}`, `f_z = ${fb.comp.f_zero_hz.toFixed(0)} Hz`, `f_p = ${(fb.comp.f_pole_hz / 1000).toFixed(1)} kHz`, `R_pu = ${inp.r_pullup_kohm ?? 5} kOhm`],
        formula: 'R_led = (|G_ps|*CTR*fz*R_pu/fc)*sqrt((1+(fc/fz)^2)/(1+(fc/fp)^2)); C_z = 1/(2*pi*R_top*fz); C_p = 1/(2*pi*R_pu*fp)',
        calc: `R_led_max=${fb.comp.r_led_max_kohm.toFixed(2)}k | Opto R_led=${fb.comp.r_led_kohm.toFixed(2)}k, Cz=${fb.comp.c_zero_opto_nF.toFixed(1)}nF, Cp=${fb.comp.c_pole_opto_nF.toFixed(2)}nF | EA Rcomp=${fb.comp.r_comp_kohm.toFixed(1)}k, Cz=${fb.comp.c_zero_ea_nF.toFixed(1)}nF, Cp=${fb.comp.c_pole_ea_nF.toFixed(2)}nF`
      })
    ];

    const tabs = [
      {
        id: 'tab-fbk-core',
        label: 'Transformer & Primary',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-fbk-stress',
        label: 'Switches, Caps & Losses',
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
        tabLabel: 'Stress & Duty vs. Vin',
        title: `${fb.mode.toUpperCase()} Flyback Peak Currents & Duty vs. Vin`,
        badge: `Np/Ns = ${fb.nps.toFixed(2)}:1 | D = ${(fb.d_min_op * 100).toFixed(1)}%-${(fb.d_max_op * 100).toFixed(1)}%`,
        renderer: 'renderFlybackStressChart'
      },
      {
        key: 'currents',
        tabLabel: `Currents @ ${inp.v_in_min}V`,
        title: `${fb.mode.toUpperCase()} Switching Current Waveforms (I_pri, I_D1 @ Vin_min = ${inp.v_in_min} V)`,
        badge: `t1=${fb.t1_us.toFixed(2)}us | t2=${fb.t2_us.toFixed(2)}us${isDcm ? ` | t3=${fb.t3_us.toFixed(2)}us` : ''}`,
        renderer: 'renderFlybackCurrentChart'
      },
      {
        key: 'voltages',
        tabLabel: `Voltages @ ${inp.v_in_max}V`,
        title: `Primary FET Drain V_FET(t) & Secondary Winding V_SW(t) (@ Vin_max = ${inp.v_in_max} V)`,
        badge: `V_ds(flat) = ${fb.v_ds_flat.toFixed(0)} V | V_PIV = ${fb.v_d1_piv.toFixed(1)} V`,
        renderer: 'renderFlybackVoltageChart'
      },
      {
        key: 'cap-ac',
        tabLabel: 'Cap AC Currents (I_CIN / I_COUT)',
        title: `Input & Output Capacitor AC Ripple Waveforms @ ${inp.v_in_min} V (${fb.mode.toUpperCase()})`,
        badge: `I_CIN(rms) ${fb.i_in_cap_rms.toFixed(2)} A | I_COUT(rms) ${fb.i_out_cap_rms.toFixed(2)} A`,
        renderer: 'renderFlybackCapCurrentChart'
      },
      {
        key: 'efficiency',
        tabLabel: 'Efficiency & Loss vs. Load',
        title: `Estimated Efficiency & Total Power Loss vs. Output Current (@ ${inp.v_in_nom} V)`,
        badge: `Peak Eff ~ ${Math.max(...fb.lossCurve.map(p => p.eff_pct)).toFixed(1)}% | Full ${fb.p_loss_full.toFixed(2)} W`,
        renderer: 'renderFlybackLossChart'
      },
      {
        key: 'bode',
        tabLabel: 'Control Loop Bode',
        title: `Small-Signal Plant & Closed-Loop Opto Type-2 Bode (@ Vin_min = ${inp.v_in_min} V)`,
        badge: `f_c ${(fb.comp.f_c_hz / 1000).toFixed(1)} kHz | PM ${fb.comp.phase_margin_deg.toFixed(0)} deg`,
        renderer: 'renderFlybackBodeChart'
      },
      {
        key: 'poster-waveforms',
        tabLabel: 'Poster Waveforms (7-Trace)',
        title: `${fb.mode.toUpperCase()} Flyback Poster Waveforms (PWM, Q1, D1, Np & Ns @ ${inp.v_in_min} V)`,
        badge: `V_ds(flat) ${fb.v_ds_flat.toFixed(0)}V | V_D1 ${fb.v_d1_piv.toFixed(1)}V | I_pk ${fb.i_pri_pk.toFixed(2)}A`,
        renderer: 'renderPosterWaveformsChart'
      }
    ];

    const reportSections = [
      {
        heading: '1. Flyback Converter Specifications & Mode',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Conduction Mode', fb.mode.toUpperCase(), '-', isDcm ? 'Discontinuous Conduction Mode (DCM with idle t3)' : 'Continuous Conduction Mode (CCM trapezoidal)'],
          ['Input Voltage Range', `${inp.v_in_min} / ${inp.v_in_nom} / ${inp.v_in_max}`, 'VDC', 'Min / Nom / Max DC input rail'],
          ['Isolated Output', `${fb.v_out} V @ ${fb.i_out} A (${fb.p_out.toFixed(1)} W)`, 'VDC / A', 'Regulated isolated secondary output'],
          ['Switching Frequency', String(inp.f_sw / 1000), 'kHz', 'Fixed PWM switching frequency'],
          ['Target D_max / Diode V_d', `${(inp.d_max_target * 100).toFixed(0)}% / ${fb.v_d} V`, '% / V', 'Design duty cycle target and secondary rectifier drop']
        ]
      },
      {
        heading: '2. Transformer, Duty & Primary Current Sizing',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: coreRows
      },
      {
        heading: '3. Semiconductors, Capacitors & Losses',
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
        heading: '2.1 Transformer Turns Ratio, Inductance & Primary Peak Calculations',
        items: [
          {
            name: 'Transformer Turns Ratio & Volt-Second Balance',
            formula: isDcm ? 'Np/Ns = ((Vin_min - V_drop) * t1) / ((Ts*(1-x) - t1)*(V_out + V_d))' : 'Np/Ns = (Vin_min / (V_out + V_d)) * (D_max / (1 - D_max))',
            substitution: `Vin_min=${inp.v_in_min}V, V_out=${fb.v_out}V, V_d=${fb.v_d}V`,
            result: `Np/Ns = ${fb.nps.toFixed(2)}:1 (Ideal ${fb.nps_ideal.toFixed(3)})`
          },
          {
            name: isDcm ? 'Maximum DCM Inductance & Actual Duty' : 'Minimum CCM Inductance & Peak Current',
            formula: isDcm ? 'L_pri_max = Vin_min^2*t1_max^2*eta*f_sw / (2*V_out*I_out); I_pk = sqrt(2*V_out*I_out/(L_pri*f_sw*eta))' : 'L_min = Vin_min^2*D_max^2*eta / (2*f_sw*P_out_min); I_pk = I_out/((1-D)*N) + Vin*D/(2*L*f_sw)',
            substitution: `L_boundary=${fb.l_pri_limit_uH.toFixed(1)} uH, Chosen=${fb.l_pri_chosen_uH.toFixed(1)} uH`,
            result: `I_pri(pk) = ${fb.i_pri_pk.toFixed(2)} A, I_pri(rms) = ${fb.i_pri_rms.toFixed(2)} A, D_max = ${(fb.d_max_op * 100).toFixed(1)}%`
          }
        ]
      },
      {
        heading: '2.2 Semiconductor Stress, Output/Input Capacitors & Loss Estimate',
        items: [
          {
            name: 'FET & Rectifier Voltage Stress',
            formula: 'V_ds(max) = Vin_max + (Np/Ns)*(V_out + V_d); V_PIV = V_out + Vin_max/(Np/Ns)',
            substitution: `Vin_max=${inp.v_in_max}V, Np/Ns=${fb.nps.toFixed(2)}`,
            result: `V_ds = ${fb.v_ds_flat.toFixed(1)} V (Rec >= ${fb.v_fet_rec} V), D1 V_PIV = ${fb.v_d1_piv.toFixed(1)} V (Rec >= ${fb.v_diode_rec} V)`
          },
          {
            name: 'Output & Input Capacitors + Efficiency',
            formula: 'Cout = max(I*D/(f*dV)); I_Cout_rms = sqrt(I_sec_rms^2 - I_out^2); eta = P_out / (P_out + P_loss)',
            substitution: `C_out >= ${fb.c_out_min_uF.toFixed(1)} uF, C_in >= ${fb.c_in_min_uF.toFixed(1)} uF`,
            result: `C_out ${fb.c_out_rec_uF} uF (${fb.i_out_cap_rms.toFixed(2)} A RMS), Est. Eff = ${(fb.eff_calc * 100).toFixed(1)}%`
          }
        ]
      },
      {
        heading: '2.3 RCD Snubber Clamp, Core Magnetics & Control Loop Compensation',
        items: [
          {
            name: 'Primary RCD Snubber Clamp',
            formula: 'R_c = 2*(V_c-Vin_min)*((V_c-Vin_min)-V_out*N)/(L_lk*I_pk^2*f_sw); P_c = 0.5*I_pk^2*L_lk*f_sw*(V_c-Vin)/(V_c-Vin+V_out*N)',
            substitution: `V_clamp=${fb.clampMag.v_clamp.toFixed(1)}V, L_lk=${fb.clampMag.l_leak_uH.toFixed(2)}uH, I_pk=${fb.i_pri_pk.toFixed(2)}A`,
            result: `R_c=${fb.clampMag.r_clamp_kohm.toFixed(1)} kOhm, C_c=${fb.clampMag.c_clamp_uF.toFixed(2)} uF, D_c>=${Math.ceil(fb.clampMag.v_clamp_diode_min)} V, P_clamp=${fb.clampMag.p_clamp_W.toFixed(2)} W`
          },
          {
            name: 'Transformer Core Selection, Turns & Air Gap',
            formula: 'N_pri >= L_pri*I_pk/(B_max*A_e); l_g = mu_0*A_e*N_pri^2/L_pri',
            substitution: `${fb.clampMag.mag.core.name} (A_e=${fb.clampMag.mag.core.ae_mm2} mm^2, B_pk=${fb.clampMag.mag.b_pk_mT} mT)`,
            result: `N_p:N_s=${fb.clampMag.mag.n_pri}:${fb.clampMag.mag.n_sec}T, Gap=${fb.clampMag.mag.l_gap_mm.toFixed(3)} mm, K_u=${(fb.clampMag.mag.window_util * 100).toFixed(1)}%`
          },
          {
            name: 'Small-Signal Plant & Type-2 Opto / EA Compensation',
            formula: 'R_led = (|G_ps|*CTR*fz*R_pu/fc)*sqrt((1+(fc/fz)^2)/(1+(fc/fp)^2)); C_z = 1/(2*pi*R_top*fz)',
            substitution: `f_c=${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz, f_p=${fb.comp.f_p_hz.toFixed(0)} Hz${fb.comp.f_rhp_hz > 0 ? `, f_rhp=${(fb.comp.f_rhp_hz / 1000).toFixed(1)} kHz` : ''}`,
            result: `Opto R_led=${fb.comp.r_led_kohm.toFixed(2)} kOhm (max ${fb.comp.r_led_max_kohm.toFixed(2)}k), C_z=${fb.comp.c_zero_opto_nF.toFixed(1)} nF, C_p=${fb.comp.c_pole_opto_nF.toFixed(2)} nF | EA R_comp=${fb.comp.r_comp_kohm.toFixed(1)} kOhm, PM=${fb.comp.phase_margin_deg.toFixed(1)} deg`
          }
        ]
      }
    ];

    const designRules = [
      'Derate Q1 drain voltage 25-50% above V_ds(flat) to absorb primary leakage inductance ringing, and add a primary RCD or Zener clamp.',
      'In DCM, verify chosen primary inductance remains strictly below L_pri(max) so idle dead-time t3 > 0 persists at minimum input voltage.',
      'In CCM, ensure L_pri exceeds L_min down to the intended CCM-DCM transition load and include slope compensation if operating above D > 50%.',
      'Keep transformer leakage inductance under 1-2% via interleaved primary-secondary windings and use Kelvin routing on R_sense.',
      'Account for DC-bias capacitance derating on MLCC input/output capacitors and size C_out RMS rating above I_Cout(rms).'
    ];

    const wfFly = fb.waveform;
    const t1F = wfFly.t1Frac;
    const t2F = wfFly.t2Frac;
    const vQ1FlyPts = [[0, 0], [t1F, 0], [t1F, fb.v_ds_ring], [Math.min(t1F + 0.04, t1F + t2F * 0.5), fb.v_ds_flat], [t1F + t2F, fb.v_ds_flat]];
    if (isDcm && t1F + t2F < 0.99) {
      vQ1FlyPts.push([t1F + t2F + 0.02, inp.v_in_min], [1, inp.v_in_min]);
    } else {
      vQ1FlyPts.push([1, fb.v_ds_flat]);
    }
    const vD1FlyBlk = wfFly.v_out + (inp.v_in_max / wfFly.nps);
    const vD1FlyPts = [[0, -vD1FlyBlk], [t1F, -vD1FlyBlk], [t1F, 0], [t1F + t2F, 0], [1, isDcm ? -wfFly.v_out : 0]];
    const iPriFlyPts = [[0, 0], [0, wfFly.i_pri_val], [t1F, wfFly.i_pri_pk], [t1F, 0], [1, 0]];
    const iSecFlyPts = [[0, 0], [t1F, 0], [t1F, wfFly.i_sec_pk], [t1F + t2F, wfFly.i_sec_val], [t1F + t2F, 0], [1, 0]];
    const flyPhases = [{ t0: 0, t1: t1F, label: 't1 (Q1 ON)', color: 'rgba(29, 78, 216, 0.04)' }, { t0: t1F, t1: t1F + t2F, label: 't2 (D1 ON)', color: 'rgba(217, 119, 6, 0.04)' }];
    if (isDcm && wfFly.t3Frac > 0.02) flyPhases.push({ t0: t1F + t2F, t1: 1, label: 't3 (Idle)' });
    const flyPoster = {
      xLabel: `Flyback ${fb.mode.toUpperCase()} Period @ Vin(min) = ${inp.v_in_min} V (D=${(t1F * 100).toFixed(1)}%)`,
      phases: flyPhases,
      channels: [
        { label: 'PWM Gate (Q1)', rangeText: `D = ${(t1F * 100).toFixed(1)}%`, color: '#b91c1c', yMin: 0, yMax: 1.15, pts: [[0, 1], [t1F, 1], [t1F, 0], [1, 0]] },
        { label: 'Q1 FET Voltage (V_DS)', rangeText: `0 -> ${fb.v_ds_ring.toFixed(0)} V`, color: '#b91c1c', yMin: 0, yMax: fb.v_ds_ring, pts: vQ1FlyPts },
        { label: 'Q1 FET Current (I_Q1)', rangeText: `${wfFly.i_pri_val.toFixed(2)} -> ${wfFly.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfFly.i_pri_pk, pts: iPriFlyPts },
        { label: 'D1 Diode Voltage', rangeText: `-${vD1FlyBlk.toFixed(1)} -> 0 V`, color: '#b91c1c', zeroAxis: true, yMin: -vD1FlyBlk, yMax: 0.1 * vD1FlyBlk, pts: vD1FlyPts },
        { label: 'D1 Diode Current', rangeText: `${wfFly.i_sec_pk.toFixed(1)} -> ${wfFly.i_sec_val.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfFly.i_sec_pk, pts: iSecFlyPts },
        { label: 'Np Primary Current', rangeText: `0 -> ${wfFly.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfFly.i_pri_pk, pts: iPriFlyPts },
        { label: 'Ns Secondary Current', rangeText: `0 -> ${wfFly.i_sec_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfFly.i_sec_pk, pts: iSecFlyPts }
      ]
    };

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'flyback',
        stressCurve: fb.stressCurve,
        lossCurve: fb.lossCurve,
        bodeCurve: fb.comp.bodeCurve,
        fcHz: fb.comp.f_c_hz,
        pmDeg: fb.comp.phase_margin_deg,
        waveform: fb.waveform,
        posterWaveforms: flyPoster,
        vInMax: inp.v_in_max,
        vD1Piv: fb.v_d1_piv,
        isDcm,
        charts
      },
      tabs,
      bom,
      report: {
        title: `${fb.mode.toUpperCase()} Flyback Design Report: ${fb.v_out}V @ ${fb.i_out}A (${fb.p_out.toFixed(1)}W)`,
        subtitle: `Isolated ${fb.mode.toUpperCase()} Flyback Converter (${inp.v_in_min}-${inp.v_in_max} VDC Input)`,
        summaryLine: `Mode: ${fb.mode.toUpperCase()} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${fb.v_out}V @ ${fb.i_out}A | Np/Ns=${fb.nps.toFixed(2)}:1, L_pri=${fb.l_pri_chosen_uH.toFixed(1)} uH`,
        filePrefix: `Flyback_${fb.mode.toUpperCase()}_Report_${fb.v_out}V_${fb.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'flyback',
    number: '04',
    category: 'DC/DC Isolated',
    reference: 'CCM / DCM Flyback Topology',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 04',
    title: 'Flyback Isolated Converter (CCM / DCM)',
    shortTitle: 'Flyback Converter (CCM / DCM)',
    presetLabel: 'Load 53V->12V/5A Preset',
    emptyDescription: 'Choose CCM or DCM mode and enter the input range, output rail, and switching frequency on the left, or select Load 53V->12V/5A Preset to preview a validated baseline.',
    subtitle: 'Full power-stage synthesis for Continuous (CCM) and Discontinuous (DCM) isolated flyback converters: turns ratio, boundary inductance, FET/diode stress, caps & losses.',
    cardSpecs: [
      { label: 'Modes', value: 'CCM (Med/High) & DCM (Low Power)' },
      { label: 'Core Sizing', value: 'Np/Ns, L_pri Boundary, R_sense' },
      { label: 'Loss Model', value: 'FET Cond/Sw/Coss, D1 & Shunt' },
      { label: 'Waveforms', value: 'Stress, I(t), V_FET/V_SW, Efficiency' }
    ],
    inputPanels: [
      {
        title: '01 / Mode, Input & Output Specifications',
        badge: 'Flyback',
        rows: [
          {
            type: 'single',
            field: {
              id: 'op_mode',
              label: 'Conduction Operating Mode',
              kind: 'select',
              defaultValue: 'ccm',
              options: [
                { value: 'ccm', label: 'CCM — Continuous Conduction Mode (Medium/High Power)' },
                { value: 'dcm', label: 'DCM — Discontinuous Conduction Mode (Low Power / Zero t3)' }
              ]
            }
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_in_min', label: 'Vin(min)', unit: 'VDC', placeholder: '51' },
              { id: 'v_in_nom', label: 'Vin(nom)', unit: 'VDC', placeholder: '53' },
              { id: 'v_in_max', label: 'Vin(max)', unit: 'VDC', placeholder: '57' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '12' },
              { id: 'i_out', label: 'Max Output Current (I_out)', unit: 'A', placeholder: '5' }
            ]
          }
        ],
        preview(raw) {
          const vo = parseFloat(raw.v_out);
          const io = parseFloat(raw.i_out);
          const m = (raw.op_mode || 'ccm').toUpperCase();
          if (vo > 0 && io > 0) {
            return `Mode: ${m} | P_out = ${(vo * io).toFixed(1)} W | R_load = ${(vo / io).toFixed(2)} Ohm`;
          }
          return 'Enter V_out and I_out to preview output power and mode';
        }
      },
      {
        title: '02 / Frequency, Duty & Magnetic Boundaries',
        badge: 'T1 & FET',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'f_sw', unit: 'kHz', placeholder: '250' },
              { id: 'd_max_target_pct', label: 'Target D_max', unit: '%', placeholder: '50' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '91' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_d', label: 'Rectifier Drop (V_d)', unit: 'V', placeholder: '0.5' },
              { id: 'l_pri_chosen_uH', label: 'Selected L_pri', unit: 'uH', placeholder: 'Auto (E12)' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'p_out_min_pct', label: 'CCM Min Load Boundary', unit: '% P_out', placeholder: '25', visibleWhen: r => r.op_mode !== 'dcm' },
              { id: 'x_idle_pct', label: 'DCM Idle Time (x=t3/Ts)', unit: '%', placeholder: '20', visibleWhen: r => r.op_mode === 'dcm' }
            ]
          }
        ],
        advanced: {
          title: '03 / Turns Ratio, Sense, FET Coss & Capacitor Overrides',
          subtitle: 'Np/Ns, R_sense, Coss, ESR, Aux',
          rows: [
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'nps_override', label: 'Np / Ns Ratio', placeholder: 'Auto' },
                { id: 'v_cs_limit', label: 'CS Threshold V_cs', unit: 'V', placeholder: '0.9' },
                { id: 'r_sense_mohm', label: 'Sense R_sense', unit: 'mOhm', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'rds_on_mohm', label: 'FET R_ds(on)', unit: 'mOhm', placeholder: '120' },
                { id: 'c_oss_0_pF', label: 'FET C_oss(0V)', unit: 'pF', placeholder: '450' },
                { id: 't_sw_ns', label: 'Turn-off t_sw (CCM)', unit: 'ns', placeholder: '25', visibleWhen: r => r.op_mode !== 'dcm' },
                { id: 'v_drop_fet_rs', label: 'V_drop (Q1+Rs)', unit: 'V', placeholder: '0.5', visibleWhen: r => r.op_mode === 'dcm' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mVpp', placeholder: '1% Auto' },
                { id: 'r_esr_mohm', label: 'C_out ESR', unit: 'mOhm', placeholder: '15' },
                { id: 'f_bw_khz', label: 'Transient BW (DCM)', unit: 'kHz', placeholder: '5', visibleWhen: r => r.op_mode === 'dcm' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_leak_uH', label: 'Leakage L_lk', unit: 'uH', placeholder: '1.5% Auto' },
                { id: 'v_clamp', label: 'RCD Clamp V_clamp', unit: 'V', placeholder: 'Auto' },
                { id: 'delta_v_clamp_mv', label: 'Clamp Ripple', unit: 'mVpp', placeholder: '1% Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'r_fb_top_kohm', label: 'FB Top (R_top)', unit: 'kOhm', placeholder: '10' },
                { id: 'opto_ctr', label: 'Opto CTR', placeholder: '1.5' },
                { id: 'f_c_comp_khz', label: 'Comp Crossover f_c', unit: 'kHz', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_vin_mv', label: 'Max V_in Ripple', unit: 'mVpp', placeholder: '3% Auto' },
                { id: 'q_drv_nC', label: 'Gate Charge Q_g', unit: 'nC', placeholder: '10', visibleWhen: r => r.op_mode === 'dcm' },
                { id: 'i_drv_A', label: 'Gate Drive I_drv', unit: 'A', placeholder: '0.4', visibleWhen: r => r.op_mode === 'dcm' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'margin_v_fet', label: 'FET Voltage Margin', unit: 'x', placeholder: '1.6' },
                { id: 'v_slope_comp', label: 'Slope Comp (CCM)', unit: 'V', placeholder: '0.105', visibleWhen: r => r.op_mode !== 'dcm' },
                { id: 'delta_i_tran', label: 'Load Step Delta I', unit: 'A', placeholder: '0.5*I_out', visibleWhen: r => r.op_mode === 'dcm' },
                { id: 'delta_v_tran_mv', label: 'Transient Droop', unit: 'mV', placeholder: '5% Auto', visibleWhen: r => r.op_mode === 'dcm' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'c_out_chosen_uF', label: 'Selected C_out', unit: 'uF', placeholder: 'Auto' },
                { id: 'margin_v_diode', label: 'Diode Margin', unit: 'x', placeholder: '1.5' },
                { id: 'v_aux', label: 'Aux Winding V_aux', unit: 'V', placeholder: 'Optional' }
              ]
            }
          ]
        }
      }
    ],
    getPresetLabel(raw) {
      return raw?.op_mode === 'dcm' ? 'Load 18V->5V/2A DCM Preset' : 'Load 53V->12V/5A CCM Preset';
    },
    getPresetValues(raw) {
      if (raw?.op_mode === 'dcm') {
        return {
          op_mode: 'dcm',
          v_in_min: 12,
          v_in_nom: 18,
          v_in_max: 24,
          v_out: 5,
          i_out: 2,
          f_sw_khz: 150,
          d_max_target_pct: 45,
          eff_pct: 88,
          v_d: 0.5,
          x_idle_pct: 20,
          delta_vout_mv: 100,
          r_esr_mohm: 4
        };
      }
      return this.exampleValues;
    },
    onInputChange(changedId, raw) {
      if (changedId !== 'op_mode') return null;
      const patch = {
        l_pri_chosen_uH: '',
        r_sense_mohm: '',
        nps_override: '',
        c_out_chosen_uF: ''
      };
      if (raw.op_mode === 'dcm') {
        if (!raw.f_sw_khz || raw.f_sw_khz === '250') patch.f_sw_khz = '150';
        if (!raw.d_max_target_pct || raw.d_max_target_pct === '50') patch.d_max_target_pct = '45';
        if (!raw.eff_pct || raw.eff_pct === '91') patch.eff_pct = '88';
      } else {
        if (!raw.f_sw_khz || raw.f_sw_khz === '150') patch.f_sw_khz = '250';
        if (!raw.d_max_target_pct || raw.d_max_target_pct === '45') patch.d_max_target_pct = '50';
        if (!raw.eff_pct || raw.eff_pct === '88') patch.eff_pct = '91';
      }
      return patch;
    },
    exampleValues: {
      op_mode: 'ccm',
      v_in_min: 51,
      v_in_nom: 53,
      v_in_max: 57,
      v_out: 12,
      i_out: 5,
      f_sw_khz: 250,
      d_max_target_pct: 50,
      eff_pct: 91,
      v_d: 0.5,
      l_pri_chosen_uH: 80,
      r_sense_mohm: 180
    },
    buildPayload,
    calculate,
    formatViewModel,
    summarizeDesign(raw, data) {
      const m = (raw.op_mode || 'ccm').toUpperCase();
      const chips = [
        { label: `Mode: ${m}` },
        { label: `Vin: ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V` },
        { label: `Vout: ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A` }
      ];
      if (data?.Flyback) {
        chips.push({ label: `Lpri: ${data.Flyback.l_pri_chosen_uH.toFixed(0)} uH` });
        chips.push({ label: `Np/Ns: ${data.Flyback.nps.toFixed(1)}:1` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.Flyback ? data.Flyback.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      return `${raw.v_out || '--'}V ${raw.op_mode === 'dcm' ? 'DCM' : 'CCM'} Flyback (${raw.v_in_nom || '--'}Vin)`;
    },
    draftSummaryText(raw) {
      return `${(raw.op_mode || 'ccm').toUpperCase()} | ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}Vin -> ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
