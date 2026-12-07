/**
 * calculators/two_switch_flyback.js - Calculator #05:
 * Two-Switch Clamped Flyback Isolated Converter (CCM & DCM Operating Modes)
 * Clamps Q1 & Q2 to V_in via D3 & D4, recovering leakage energy back to C_in
 * with strict D_max < 50% primary reset constraint.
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

  function computeClampRecoveryAndMag(ctx) {
    const {
      v_in_min, v_in_max, v_out, v_d, f_sw, nps,
      l_pri_H, l_leak_H, i_pri_pk, i_pri_rms, i_sec_rms,
      v_d_clamp_vf = 0.9,
      core_ae_mm2 = 0, core_ve_mm3 = 0, b_max_T = 0, k_u = 0
    } = ctx;

    const v_reflected = (v_out + v_d) * nps;
    const reset_headroom_min = v_in_min - v_reflected;
    // Clamp reset duration when D3 & D4 return L_leak energy into C_in
    const t_lk_s = (l_leak_H * i_pri_pk) / Math.max(5.0, reset_headroom_min);
    const t_lk_frac = Math.min(0.25, t_lk_s * f_sw);
    const i_d34_avg = 0.5 * i_pri_pk * t_lk_s * f_sw;
    const i_d34_rms = i_pri_pk * Math.sqrt((t_lk_s * f_sw) / 3.0);
    const p_lk_recovered_W = 0.5 * l_leak_H * i_pri_pk * i_pri_pk * f_sw;
    const p_d34_loss_W = 2.0 * v_d_clamp_vf * i_d34_avg;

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
      v_reflected,
      reset_headroom_min,
      l_leak_uH: l_leak_H * 1e6,
      t_lk_ns: t_lk_s * 1e9,
      t_lk_frac,
      v_clamp_diode: v_in_max,
      i_d34_pk: i_pri_pk,
      i_d34_avg,
      i_d34_rms,
      p_lk_recovered_W,
      p_d34_loss_W,
      i_rms_tot,
      mag
    };
  }

  function computeSmallSignalAndComp(ctx) {
    const {
      mode, v_in_min, v_out, i_out, f_sw, nps,
      d_max_op, l_pri_H, c_out_F, r_esr_mohm,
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
      const s = fHz;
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

    const fMinBode = Math.max(5.0, Math.min(20.0, f_p_hz / 15.0));
    const fMaxBode = Math.max(fMinBode * 100.0, f_sw * 0.5);
    const bodeCurve = [];
    for (let i = 0; i <= 48; i++) {
      const fHz = fMinBode * Math.pow(fMaxBode / fMinBode, i / 48);
      const pl = evalPlantAtFreq(fHz);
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

    const phase_margin_deg = evalPlantAtFreq(f_c_hz).phaseDeg +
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

    if (d_target <= 0.05 || d_target >= 0.50) {
      throw new Error('Two-Switch Flyback target D_max must be strictly below 50% (between 5% and 49.5%) so D3/D4 reset flux within Vin.');
    }

    // Poster Duty-Cycle relation: D = [(Vout + Vf)*(Np/Ns)] / [Vin + (Vout + Vf)*(Np/Ns)]
    const nps_ideal = (v_in_min / (v_out + v_d)) * (d_target / (1.0 - d_target));
    const nps = inp.nps_override > 0 ? inp.nps_override : pickTurnsRatio(nps_ideal);

    const calcDutyAtVin = vin => (nps * (v_out + v_d)) / (vin + nps * (v_out + v_d));
    const d_max_op = calcDutyAtVin(v_in_min);
    const d_nom_op = calcDutyAtVin(v_in_nom);
    const d_min_op = calcDutyAtVin(v_in_max);

    const v_refl = (v_out + v_d) * nps;
    if (d_max_op >= 0.50 || v_refl >= v_in_min) {
      validation_flags.push({
        type: 'danger',
        title: 'Duty Cycle >= 50% (Primary Clamp Conduction Risk)',
        message: `Reflected voltage (${v_refl.toFixed(1)} V) >= Vin_min (${v_in_min} V), pushing D_max to ${(d_max_op * 100).toFixed(1)}%. Lower Np/Ns below ${(v_in_min / (v_out + v_d)).toFixed(2)} so D3/D4 do not clamp continuously.`
      });
    } else if (d_max_op > 0.46) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Primary Demagnetization Margin Near 50% Duty',
        message: `D_max = ${(d_max_op * 100).toFixed(1)}% at ${v_in_min} V leaves limited reset margin below 50%. Verify leakage reset interval t_lk completes before next cycle.`
      });
    }

    // Poster Dual-Switch FET Voltage Stress & SNVA716 Eq. 5 clamp diode drop:
    // Symmetric off-state plateau: V_Q1 = V_Q2 = (Vin + (Vout + Vf)*Np/Ns) / 2
    // Clamp ceiling during D3/D4 reset: V_Q(clamp) = Vin_max + Vf_clamp
    const v_q_plat_max = (v_in_max + v_refl) / 2.0;
    const v_q_plat_min = (v_in_min + v_refl) / 2.0;
    const v_q_clamp = v_in_max + inp.v_d_clamp;
    const v_d1_piv = v_out + v_in_max / nps; // Poster D1 PIV formula
    const v_fet_rec = std.findStandardVoltageRating(Math.max(v_q_plat_max, v_q_clamp), inp.margin_v_fet);
    const v_diode_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_diode);
    const v_clamp_diode_rec = std.findStandardVoltageRating(v_in_max, inp.margin_v_diode);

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
        message: `Primary valley current (${i_pri_val.toFixed(2)} A) drops <= 0 A at full load. Raise L_pri or switch to DCM/QR Mode.`
      });
    }

    const i_d1_avg = i_out;
    const i_sec_pedestal = i_out / (1.0 - d_max_op);
    const i_d1_pk = i_sec_pedestal + (nps * delta_i_pri) / 2.0;
    const i_d1_val = Math.max(0.0, i_sec_pedestal - (nps * delta_i_pri) / 2.0);
    const p_d1_loss = i_out * v_d;

    const r_sense_max = inp.v_cs_limit / i_pri_pk;
    const r_sense_rec_mohm = findStandardSenseMohm(r_sense_max * 1000.0 * 0.70);
    const r_sense_used_mohm = inp.r_sense_mohm > 0 ? inp.r_sense_mohm : r_sense_rec_mohm;
    const v_drop_actual = i_pri_pk * ((2.0 * inp.rds_on_mohm + r_sense_used_mohm) / 1000.0);
    const i_pri_rms = Math.sqrt(d_max_op * (i_pri_pedestal * i_pri_pedestal + (delta_i_pri * delta_i_pri) / 12.0));
    const p_rs_loss = i_pri_rms * i_pri_rms * (r_sense_used_mohm / 1000.0);

    const i_sec_rms = Math.sqrt((1.0 - d_max_op) * (i_sec_pedestal * i_sec_pedestal + Math.pow(nps * delta_i_pri, 2) / 12.0));
    const l_leak_H = inp.l_leak_uH > 0 ? inp.l_leak_uH * 1e-6 : l_pri_H * 0.015;
    const clampMag = computeClampRecoveryAndMag({
      v_in_min, v_in_max, v_out, v_d, f_sw, nps,
      l_pri_H, l_leak_H, i_pri_pk, i_pri_rms, i_sec_rms,
      v_d_clamp_vf: inp.v_d_clamp,
      core_ae_mm2: inp.core_ae_mm2, core_ve_mm3: inp.core_ve_mm3, b_max_T: inp.b_max_T, k_u: inp.k_u
    });

    const p_fet_drv = 2.0 * inp.v_gs_drive * (inp.q_drv_nC * 1e-9) * f_sw;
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
        d_eff = Math.min(0.49, Math.sqrt((2.0 * f_sw * v_out * i_ld * l_pri_H) / (v_in_nom * v_in_nom * eff)));
        ipk = (v_in_nom * d_eff) / (l_pri_H * f_sw);
        irms = ipk * Math.sqrt(d_eff / 3.0);
      } else {
        irms = Math.sqrt(d_eff * (ped * ped + (di_nom * di_nom) / 12.0));
      }
      // Two FETs in series carry I_rms; Coss, switching & gate drive across two switches clamped at Vin + Vf
      const p_fet_c = 2.0 * irms * irms * (inp.rds_on_mohm / 1000.0);
      const p_sw = 2.0 * 0.25 * (inp.t_sw_ns * 1e-9) * f_sw * (v_in_nom + inp.v_d_clamp) * ipk;
      const vq_nom_plat = (v_in_nom + v_refl) / 2.0;
      const q_tot = (inp.c_oss_0_pF * 1e-12) * 2.0 * (Math.sqrt(1.0 + vq_nom_plat) - 1.0);
      const p_coss = 2.0 * (f_sw * q_tot * vq_nom_plat) / 2.0;
      const t_lk_l = (l_leak_H * ipk) / Math.max(5.0, v_in_nom - v_refl);
      const p_d34_l = 2.0 * inp.v_d_clamp * (0.5 * ipk * t_lk_l * f_sw);
      const p_rs = irms * irms * (r_sense_used_mohm / 1000.0);
      const p_d = i_ld * v_d;
      const p_sec_cu = (i_ld * i_ld / Math.max(0.1, 1.0 - d_eff)) * 0.015;
      const p_tot = p_fet_c + p_sw + p_coss + p_fet_drv + p_d34_l + p_rs + p_d + p_sec_cu + 0.12;
      return {
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      };
    };

    const p_fet_cond = 2.0 * i_pri_rms * i_pri_rms * (inp.rds_on_mohm / 1000.0);
    const p_fet_sw = 2.0 * 0.25 * (inp.t_sw_ns * 1e-9) * f_sw * (v_in_min + inp.v_d_clamp) * i_pri_pk;
    const q_tot_coss = (inp.c_oss_0_pF * 1e-12) * 2.0 * (Math.sqrt(1.0 + v_q_plat_max) - 1.0);
    const p_fet_coss = 2.0 * (f_sw * q_tot_coss * v_q_plat_max) / 2.0;
    const p_loss_full = p_fet_cond + p_fet_sw + p_fet_coss + p_fet_drv + clampMag.p_d34_loss_W + p_rs_loss + p_d1_loss + 0.15;
    const eff_calc = p_out / (p_out + p_loss_full);

    // Output & Input Capacitors (with AN5287 Eqs. 14 & 19 I_DCp / I_ACp / ESR_in_max)
    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(3));
    const delta_v_in = inp.delta_vin_pp > 0 ? inp.delta_vin_pp : Number((v_in_nom * 0.03).toFixed(3));

    const c_out_min_F = (i_out * d_max_op) / (f_sw * delta_v_out);
    const c_out_std_uF = std.findStandardCap_uF(c_out_min_F * 1e6);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_std_uF;
    if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < c_out_min_F * 1e6 * 0.99) {
      validation_flags.push({
        type: 'warning',
        title: 'Selected Output Capacitance Below Ripple Minimum',
        message: `Selected C_out (${inp.c_out_chosen_uF} uF) is below minimum ${(c_out_min_F * 1e6).toFixed(1)} uF for ${(delta_v_out * 1000).toFixed(0)} mVpp ripple.`
      });
    }
    const i_out_cap_rms = i_out * Math.sqrt(d_max_op / (1.0 - d_max_op));
    const esr_out_max_mohm = (delta_v_out / Math.max(0.1, i_d1_pk)) * 1000.0;

    const i_in_dc = p_out / (v_in_min * eff);
    const c_in_min_F = (i_pri_pk * d_max_op) / (2.0 * f_sw * delta_v_in);
    const c_in_rec_uF = Math.max(4.7, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const i_in_cap_rms = Math.sqrt(Math.max(0.0, i_pri_rms * i_pri_rms - i_in_dc * i_in_dc));
    const esr_in_max_mohm = (delta_v_in / Math.max(0.05, i_in_cap_rms)) * 1000.0;

    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.35);
    const ns_aux_ns1 = inp.v_aux > 0 ? (inp.v_aux + inp.v_d_aux) / (v_out + v_d) : 0.0;

    const comp = computeSmallSignalAndComp({
      mode: 'ccm', v_in_min, v_out, i_out, f_sw, nps,
      d_max_op, l_pri_H, c_out_F: c_out_rec_uF * 1e-6,
      r_esr_mohm: inp.r_esr_mohm, r_sense_ohm: r_sense_used_mohm / 1000.0,
      v_slope_comp: inp.v_slope_comp, r_fb_top_kohm: inp.r_fb_top_kohm,
      opto_ctr: inp.opto_ctr, f_c_override_khz: inp.f_c_comp_khz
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
      const vq_plat = (vin + v_refl) / 2.0;
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((d * 100.0).toFixed(2)),
        i_pri_pk: Number(ipk.toFixed(3)),
        i_sec_pk: Number(idpk.toFixed(3)),
        v_q_plat: Number(vq_plat.toFixed(1)),
        v_q_clamp: Number((vin + inp.v_d_clamp).toFixed(1)),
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
      v_q_plat_max,
      v_q_plat_min,
      v_q_clamp,
      v_refl,
      v_d1_piv,
      v_fet_rec,
      v_diode_rec,
      v_clamp_diode_rec,
      l_pri_limit_label: 'Min CCM L_pri',
      l_pri_limit_uH: l_pri_min_H * 1e6,
      l_pri_rec_uH,
      l_pri_chosen_uH,
      delta_i_pri,
      i_pri_pk,
      i_pri_val,
      i_pri_rms,
      i_in_dc,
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
      p_fet_drv,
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
      esr_in_max_mohm,
      delta_v_in,
      v_cin_rating,
      ns_aux_ns1,
      stressCurve,
      lossCurve,
      waveform: {
        mode: 'ccm',
        vin: v_in_min,
        v_in_max,
        v_out,
        v_d,
        nps,
        v_refl,
        d: d_max_op,
        t1Frac: d_max_op,
        t2Frac: 1.0 - d_max_op,
        t3Frac: 0.0,
        tLkFrac: clampMag.t_lk_frac,
        i_in_avg: i_in_dc,
        i_out,
        i_pri_val,
        i_pri_pk,
        i_sec_pk: i_d1_pk,
        i_sec_val: i_d1_val,
        v_q_plat_max,
        v_q_clamp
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

    if (x_idle < 0.02 || x_idle >= 0.45) {
      throw new Error('Minimum DCM idle ratio x (t3/Ts) must be between 2% and 45%.');
    }
    if (d_target <= 0.05 || d_target >= 0.50) {
      throw new Error('Two-Switch Flyback target D_max must be strictly below 50% (between 5% and 49.5%).');
    }

    const t1_target = d_target / f_sw;
    const v_in_eff_min = Math.max(1.0, v_in_min - inp.v_drop_fet_rs);
    const nps_ideal = (v_in_eff_min * t1_target) / (Math.max(1e-9, (1.0 / f_sw) * (1.0 - x_idle) - t1_target) * (v_out + v_d));
    const nps = inp.nps_override > 0 ? inp.nps_override : pickTurnsRatio(nps_ideal);

    const v_refl = (v_out + v_d) * nps;
    if (v_refl >= v_in_min) {
      validation_flags.push({
        type: 'danger',
        title: 'Reflected Voltage Exceeds Vin(min) Clamp Ceiling',
        message: `Reflected voltage (${v_refl.toFixed(1)} V) >= Vin_min (${v_in_min} V), preventing clean transformer reset via D3/D4. Reduce Np/Ns.`
      });
    }

    const v_q_plat_max = (v_in_max + v_refl) / 2.0;
    const v_q_plat_min = (v_in_min + v_refl) / 2.0;
    const v_q_clamp = v_in_max + inp.v_d_clamp;
    const v_d1_piv = v_out + v_in_max / nps;
    const v_fet_rec = std.findStandardVoltageRating(Math.max(v_q_plat_max, v_q_clamp), inp.margin_v_fet);
    const v_diode_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_diode);
    const v_clamp_diode_rec = std.findStandardVoltageRating(v_in_max, inp.margin_v_diode);

    const t1_max = Math.min(0.495 / f_sw, ((v_out + v_d) * nps * (1.0 / f_sw) * (1.0 - x_idle)) / (v_in_min + (v_out + v_d) * nps));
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

    if (d_max_op >= 0.50) {
      validation_flags.push({
        type: 'danger',
        title: 'Operating Duty Exceeds 50% Limit',
        message: `DCM duty cycle reaches ${(d_max_op * 100).toFixed(1)}% at ${v_in_min} V; Two-Switch Flyback requires D < 50%.`
      });
    }
    if (atMin.t3 <= 0) {
      validation_flags.push({
        type: 'danger',
        title: 'Zero Idle Time (DCM Entered CCM at Vin_min)',
        message: `t1 + t2 >= Ts at ${v_in_min} V. Reduce L_pri below ${(l_pri_max_H * 1e6).toFixed(1)} uH.`
      });
    } else if (atMin.t3 * f_sw < 0.08) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow DCM Idle Margin at Vin(min)',
        message: `Remaining idle time t3 is ${((atMin.t3 * f_sw) * 100).toFixed(1)}% of Ts at ${v_in_min} V.`
      });
    }

    const r_sense_max = inp.v_cs_limit / i_pri_pk;
    const r_sense_rec_mohm = findStandardSenseMohm(r_sense_max * 1000.0 * 0.70);
    const r_sense_used_mohm = inp.r_sense_mohm > 0 ? inp.r_sense_mohm : r_sense_rec_mohm;
    const v_drop_actual = i_pri_pk * ((2.0 * inp.rds_on_mohm + r_sense_used_mohm) / 1000.0);
    const p_rs_loss = i_pri_rms * i_pri_rms * (r_sense_used_mohm / 1000.0);
    const p_fet_cond = 2.0 * i_pri_rms * i_pri_rms * (inp.rds_on_mohm / 1000.0);

    const l_leak_H = inp.l_leak_uH > 0 ? inp.l_leak_uH * 1e-6 : l_pri_H * 0.015;
    const clampMag = computeClampRecoveryAndMag({
      v_in_min, v_in_max, v_out, v_d, f_sw, nps,
      l_pri_H, l_leak_H, i_pri_pk, i_pri_rms, i_sec_rms,
      v_d_clamp_vf: inp.v_d_clamp,
      core_ae_mm2: inp.core_ae_mm2, core_ve_mm3: inp.core_ve_mm3, b_max_T: inp.b_max_T, k_u: inp.k_u
    });

    const p_fet_drv = 2.0 * inp.v_gs_drive * (inp.q_drv_nC * 1e-9) * f_sw;
    const p_fet_sw = 2.0 * 0.25 * (inp.q_drv_nC * 1e-9 / inp.i_drv_A) * f_sw * i_pri_pk * (v_in_min + inp.v_d_clamp);
    const q_tot_coss = (inp.c_oss_0_pF * 1e-12) * 2.0 * (Math.sqrt(1.0 + v_q_plat_min) - 1.0);
    const p_fet_coss = 2.0 * (f_sw * q_tot_coss * v_q_plat_min) / 2.0;
    const p_d1_loss = i_out * v_d;
    const p_loss_full = p_fet_cond + p_fet_sw + p_fet_coss + p_fet_drv + clampMag.p_d34_loss_W + p_rs_loss + p_d1_loss;
    const eff_calc = p_out / (p_out + p_loss_full);

    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(3));
    const delta_v_in = inp.delta_vin_pp > 0 ? inp.delta_vin_pp : Number((v_in_nom * 0.03).toFixed(3));
    const esr_drop = i_sec_pk * (inp.r_esr_mohm / 1000.0);
    const eff_cap_rip_V = delta_v_out - esr_drop;
    if (eff_cap_rip_V <= 0) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Cap ESR Exceeds Ripple Budget',
        message: `Peak secondary current (${i_sec_pk.toFixed(1)} A) across ${inp.r_esr_mohm} mOhm ESR alone produces ${(esr_drop * 1000).toFixed(0)} mV > ${(delta_v_out * 1000).toFixed(0)} mV ripple target.`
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
        message: `Selected C_out (${inp.c_out_chosen_uF} uF) is below minimum required ${(c_out_min_F * 1e6).toFixed(1)} uF.`
      });
    }
    const i_out_cap_rms = Math.sqrt(Math.max(0.0, i_sec_rms * i_sec_rms - i_out * i_out));
    const esr_out_max_mohm = (delta_v_out / Math.max(0.1, i_sec_pk)) * 1000.0;

    const i_in_dc = p_out / (v_in_min * eff);
    const c_in_min_F = (i_pri_pk * d_max_op) / (2.0 * f_sw * delta_v_in);
    const c_in_rec_uF = Math.max(4.7, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const i_in_cap_rms = Math.sqrt(Math.max(0.0, i_pri_rms * i_pri_rms - i_in_dc * i_in_dc));
    const esr_in_max_mohm = (delta_v_in / Math.max(0.05, i_in_cap_rms)) * 1000.0;

    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.35);
    const ns_aux_ns1 = inp.v_aux > 0 ? (inp.v_aux + inp.v_d_aux) / (v_out + v_d) : 0.0;

    const comp = computeSmallSignalAndComp({
      mode: 'dcm', v_in_min, v_out, i_out, f_sw, nps,
      d_max_op, l_pri_H, c_out_F: c_out_rec_uF * 1e-6,
      r_esr_mohm: inp.r_esr_mohm, r_sense_ohm: r_sense_used_mohm / 1000.0,
      v_slope_comp: inp.v_slope_comp, r_fb_top_kohm: inp.r_fb_top_kohm,
      opto_ctr: inp.opto_ctr, f_c_override_khz: inp.f_c_comp_khz
    });

    const stressCurve = [];
    const sweepMin = v_in_max - v_in_min < 1.0 ? v_in_min * 0.85 : v_in_min;
    const sweepMax = v_in_max - v_in_min < 1.0 ? v_in_max * 1.15 : v_in_max;
    for (let i = 0; i <= 50; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / 50;
      const pt = evalDcmAtVin(vin);
      const vq_plat = (vin + v_refl) / 2.0;
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((pt.d * 100.0).toFixed(2)),
        i_pri_pk: Number(pt.ipk.toFixed(3)),
        i_sec_pk: Number(pt.idpk.toFixed(3)),
        v_q_plat: Number(vq_plat.toFixed(1)),
        v_q_clamp: Number((vin + inp.v_d_clamp).toFixed(1)),
        t3_pct: Number((Math.max(0.0, pt.t3 * f_sw) * 100.0).toFixed(2))
      });
    }

    const lossCurve = [];
    for (let i = 1; i <= 20; i++) {
      const i_ld = Math.max(0.05, i_out * (i / 20));
      const p_ld = v_out * i_ld;
      const t1_l = Math.sqrt((2.0 * v_out * i_ld * l_pri_H) / (v_in_nom * v_in_nom * eff * f_sw));
      const d_l = t1_l * f_sw;
      const ipk_l = (v_in_nom * t1_l) / l_pri_H;
      const irms_l = ipk_l * Math.sqrt(d_l / 3.0);
      const p_fc = 2.0 * irms_l * irms_l * (inp.rds_on_mohm / 1000.0);
      const p_sw_l = 2.0 * 0.25 * (inp.q_drv_nC * 1e-9 / inp.i_drv_A) * f_sw * ipk_l * (v_in_nom + inp.v_d_clamp);
      const t_lk_l = (l_leak_H * ipk_l) / Math.max(5.0, v_in_nom - v_refl);
      const p_d34_l = 2.0 * inp.v_d_clamp * (0.5 * ipk_l * t_lk_l * f_sw);
      const p_rs_l = irms_l * irms_l * (r_sense_used_mohm / 1000.0);
      const p_tot = p_fc + p_sw_l + p_fet_coss + p_fet_drv + p_d34_l + p_rs_l + i_ld * v_d;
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
      v_q_plat_max,
      v_q_plat_min,
      v_q_clamp,
      v_refl,
      v_d1_piv,
      v_fet_rec,
      v_diode_rec,
      v_clamp_diode_rec,
      l_pri_limit_label: 'Max DCM L_pri',
      l_pri_limit_uH: l_pri_max_H * 1e6,
      l_pri_rec_uH,
      l_pri_chosen_uH,
      delta_i_pri: i_pri_pk,
      i_pri_pk,
      i_pri_val: 0.0,
      i_pri_rms,
      i_in_dc,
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
      p_fet_drv,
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
      esr_in_max_mohm,
      delta_v_in,
      v_cin_rating,
      ns_aux_ns1,
      stressCurve,
      lossCurve,
      waveform: {
        mode: 'dcm',
        vin: v_in_min,
        v_in_max,
        v_out,
        v_d,
        nps,
        v_refl,
        d: atMin.d,
        t1Frac: atMin.t1 * f_sw,
        t2Frac: Math.min(1.0 - atMin.t1 * f_sw, atMin.t2 * f_sw),
        t3Frac: Math.max(0.0, atMin.t3 * f_sw),
        tLkFrac: clampMag.t_lk_frac,
        i_in_avg: i_in_dc,
        i_out,
        i_pri_val: 0.0,
        i_pri_pk,
        i_sec_pk,
        i_sec_val: 0.0,
        v_q_plat_max,
        v_q_clamp
      }
    };
  }

  /**
   * Quasi-Resonant (QR / TM Valley-Switching) Two-Switch Flyback Mode
   * Implements AN5287 Eqs. (1)-(22) & SNVA716 clamped drain/valley equations.
   */
  function calculateQr(inp, validation_flags) {
    const v_in_min = inp.v_in_min;
    const v_in_nom = inp.v_in_nom;
    const v_in_max = inp.v_in_max;
    const v_out = inp.v_out;
    const i_out = inp.i_out;
    const f_sw_min_target = inp.f_sw;
    const v_d = inp.v_d;
    const eff = inp.eff_est;
    const d_target = inp.d_max_target;
    const p_out = v_out * i_out;
    const p_in = p_out / eff;

    if (d_target <= 0.05 || d_target >= 0.50) {
      throw new Error('Two-Switch QR Flyback target D_max must be strictly below 50% (between 5% and 49.5%) so V_R < Vin_min.');
    }

    const nps_ideal = (v_in_min / (v_out + v_d)) * (d_target / (1.0 - d_target));
    const nps = inp.nps_override > 0 ? inp.nps_override : pickTurnsRatio(nps_ideal);
    const v_refl = (v_out + v_d) * nps;

    if (v_refl >= v_in_min) {
      validation_flags.push({
        type: 'danger',
        title: 'Reflected Voltage Exceeds Vin(min) Clamp Ceiling',
        message: `Reflected voltage (${v_refl.toFixed(1)} V) >= Vin_min (${v_in_min} V); clamping diodes D3/D4 would force continuous full-bridge clamping.`
      });
    }

    const c_d_F = Math.max(20e-12, inp.c_oss_0_pF * 1e-12);
    // AN5287 Eq. (2): Maximum primary inductance at Fmin and Vin_min
    const l_pri_max_H = 1.0 / Math.pow(
      Math.sqrt(2.0 * p_in * f_sw_min_target) * (1.0 / v_in_min + 1.0 / v_refl) +
      Math.PI * f_sw_min_target * Math.sqrt(c_d_F),
      2
    );
    const l_pri_rec_uH = findLargestInductorBelow_uH(l_pri_max_H * 1e6);
    const l_pri_chosen_uH = inp.l_pri_chosen_uH > 0 ? inp.l_pri_chosen_uH : l_pri_rec_uH;
    const l_pri_H = l_pri_chosen_uH * 1e-6;

    if (inp.l_pri_chosen_uH > 0 && inp.l_pri_chosen_uH > l_pri_max_H * 1e6 * 1.005) {
      validation_flags.push({
        type: 'warning',
        title: 'Inductance Exceeds Maximum QR Frequency Bound',
        message: `Selected L_pri (${l_pri_chosen_uH.toFixed(1)} uH) exceeds L_pmax (${(l_pri_max_H * 1e6).toFixed(1)} uH); valley frequency falls below target f_sw(min) = ${(f_sw_min_target / 1000).toFixed(1)} kHz.`
      });
    }

    // AN5287 Eq. (3)-(9): Tank resonance & variable-frequency valley switching across Vin
    const f_r_hz = 1.0 / (2.0 * Math.PI * Math.sqrt(l_pri_H * c_d_F));
    const evalQrAtVin = vin => {
      const f_T = 1.0 / (2.0 * p_in * l_pri_H * Math.pow(1.0 / vin + 1.0 / v_refl, 2));
      const f_sw_v = (2.0 * f_T) / (1.0 + f_T / f_r_hz + Math.sqrt(1.0 + (2.0 * f_T) / f_r_hz));
      const d = (1.0 / vin) * Math.sqrt(2.0 * p_in * l_pri_H * f_sw_v);
      const dp = (1.0 / v_refl) * Math.sqrt(2.0 * p_out * l_pri_H * f_sw_v);
      const ipk = Math.sqrt((2.0 * p_in) / (l_pri_H * f_sw_v));
      const idpk = (2.0 * i_out) / dp;
      const t1 = d / f_sw_v;
      const t2 = dp / f_sw_v;
      const t3 = Math.max(0.0, (1.0 / f_sw_v) - t1 - t2);
      return { vin, f_T, f_sw_v, d, dp, ipk, idpk, t1, t2, t3 };
    };

    const atMin = evalQrAtVin(v_in_min);
    const atNom = evalQrAtVin(v_in_nom);
    const atMax = evalQrAtVin(v_in_max);

    const f_sw_op_min = atMin.f_sw_v;
    const f_sw_op_max = atMax.f_sw_v;
    const d_max_op = atMin.d;
    const d_nom_op = atNom.d;
    const d_min_op = atMax.d;
    const i_pri_pk = atMin.ipk;
    const i_pri_rms = i_pri_pk * Math.sqrt(d_max_op / 3.0);
    const i_sec_pk = atMin.idpk;
    const i_sec_rms = i_sec_pk * Math.sqrt(atMin.dp / 3.0);

    if (d_max_op >= 0.50) {
      validation_flags.push({
        type: 'danger',
        title: 'Operating Duty Exceeds 50% Limit',
        message: `QR duty cycle reaches ${(d_max_op * 100).toFixed(1)}% at ${v_in_min} V; Two-Switch Flyback requires D < 50%.`
      });
    }

    const v_q_plat_max = (v_in_max + v_refl) / 2.0;
    const v_q_plat_min = (v_in_min + v_refl) / 2.0;
    const v_q_clamp = v_in_max + inp.v_d_clamp;
    const v_d1_piv = v_out + v_in_max / nps;
    const v_fet_rec = std.findStandardVoltageRating(Math.max(v_q_plat_max, v_q_clamp), inp.margin_v_fet);
    const v_diode_rec = std.findStandardVoltageRating(v_d1_piv, inp.margin_v_diode);
    const v_clamp_diode_rec = std.findStandardVoltageRating(v_in_max, inp.margin_v_diode);

    const r_sense_max = inp.v_cs_limit / i_pri_pk;
    const r_sense_rec_mohm = findStandardSenseMohm(r_sense_max * 1000.0 * 0.70);
    const r_sense_used_mohm = inp.r_sense_mohm > 0 ? inp.r_sense_mohm : r_sense_rec_mohm;
    const v_drop_actual = i_pri_pk * ((2.0 * inp.rds_on_mohm + r_sense_used_mohm) / 1000.0);
    const p_rs_loss = i_pri_rms * i_pri_rms * (r_sense_used_mohm / 1000.0);

    const l_leak_H = inp.l_leak_uH > 0 ? inp.l_leak_uH * 1e-6 : l_pri_H * 0.015;
    const clampMag = computeClampRecoveryAndMag({
      v_in_min, v_in_max, v_out, v_d, f_sw: f_sw_op_min, nps,
      l_pri_H, l_leak_H, i_pri_pk, i_pri_rms, i_sec_rms,
      v_d_clamp_vf: inp.v_d_clamp,
      core_ae_mm2: inp.core_ae_mm2, core_ve_mm3: inp.core_ve_mm3, b_max_T: inp.b_max_T, k_u: inp.k_u
    });

    // AN5287 Eq. (21)-(22): 1.6x hot Rds(on), valley capacitive loss P_Cd, turn-off loss, gate drive & diode loss
    const t_sw_qr_s = inp.t_sw_ns > 0 ? inp.t_sw_ns * 1e-9 : (inp.q_drv_nC * 1e-9) / inp.i_drv_A;
    const p_fet_cond = 2.0 * 1.6 * i_pri_rms * i_pri_rms * (inp.rds_on_mohm / 1000.0);
    const p_fet_sw = 2.0 * 0.25 * t_sw_qr_s * f_sw_op_min * i_pri_pk * (v_in_min + inp.v_d_clamp);
    const v_valley_min = Math.max(0.0, (v_in_min - v_refl) / 2.0);
    const v_valley_max = Math.max(0.0, (v_in_max - v_refl) / 2.0);
    const p_fet_coss = 2.0 * 0.5 * c_d_F * v_valley_min * v_valley_min * f_sw_op_min;
    const p_fet_drv = 2.0 * inp.v_gs_drive * (inp.q_drv_nC * 1e-9) * f_sw_op_min;
    const p_d1_loss = i_out * v_d;
    const p_loss_full = p_fet_cond + p_fet_sw + p_fet_coss + p_fet_drv + clampMag.p_d34_loss_W + p_rs_loss + p_d1_loss;
    const eff_calc = p_out / (p_out + p_loss_full);

    // Evaluate worst-case high-line (Vin_max) losses where valley Coss & switching dominate
    const i_rms_vmax = atMax.ipk * Math.sqrt(d_min_op / 3.0);
    const p_cond_vmax = 2.0 * 1.6 * i_rms_vmax * i_rms_vmax * (inp.rds_on_mohm / 1000.0);
    const p_sw_vmax = 2.0 * 0.25 * t_sw_qr_s * f_sw_op_max * atMax.ipk * (v_in_max + inp.v_d_clamp);
    const p_fet_coss_vmax = 2.0 * 0.5 * c_d_F * v_valley_max * v_valley_max * f_sw_op_max;
    const p_drv_vmax = 2.0 * inp.v_gs_drive * (inp.q_drv_nC * 1e-9) * f_sw_op_max;
    const t_lk_vmax = (l_leak_H * atMax.ipk) / Math.max(5.0, v_in_max - v_refl);
    const p_d34_vmax = 2.0 * inp.v_d_clamp * (0.5 * atMax.ipk * t_lk_vmax * f_sw_op_max);
    const p_rs_vmax = i_rms_vmax * i_rms_vmax * (r_sense_used_mohm / 1000.0);
    const p_loss_vin_max = p_cond_vmax + p_sw_vmax + p_fet_coss_vmax + p_drv_vmax + p_d34_vmax + p_rs_vmax + p_d1_loss;
    const eff_vin_max = p_out / (p_out + p_loss_vin_max);

    // Output & Input Capacitors (AN5287 Eqs. 14-15 & 19-20)
    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(3));
    const delta_v_in = inp.delta_vin_pp > 0 ? inp.delta_vin_pp : Number((v_in_nom * 0.03).toFixed(3));
    const esr_drop = i_sec_pk * (inp.r_esr_mohm / 1000.0);
    const eff_cap_rip_raw = delta_v_out - esr_drop;
    if (eff_cap_rip_raw <= 0) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Cap ESR Exceeds Ripple Budget',
        message: `Peak secondary current (${i_sec_pk.toFixed(1)} A) across ${inp.r_esr_mohm} mOhm ESR alone produces ${(esr_drop * 1000).toFixed(0)} mV > ${(delta_v_out * 1000).toFixed(0)} mV ripple target.`
      });
    }
    const eff_cap_rip_V = Math.max(0.005, eff_cap_rip_raw);
    const c_out_ripple_F = (i_out * (1.0 - d_max_op)) / (eff_cap_rip_V * f_sw_op_min);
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
        message: `Selected C_out (${inp.c_out_chosen_uF} uF) is below minimum required ${(c_out_min_F * 1e6).toFixed(1)} uF.`
      });
    }

    const i_in_dc = p_in / v_in_min;
    const i_in_cap_rms = Math.sqrt(Math.max(0.0, i_pri_rms * i_pri_rms - i_in_dc * i_in_dc));
    const i_out_cap_rms = Math.sqrt(Math.max(0.0, i_sec_rms * i_sec_rms - i_out * i_out));
    const esr_in_max_mohm = (delta_v_in / Math.max(0.05, i_in_cap_rms)) * 1000.0;
    const esr_out_max_mohm = (delta_v_out / Math.max(0.1, i_sec_pk)) * 1000.0;

    const c_in_min_F = (i_pri_pk * d_max_op) / (2.0 * f_sw_op_min * delta_v_in);
    const c_in_rec_uF = Math.max(2.2, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.25);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.35);
    const ns_aux_ns1 = inp.v_aux > 0 ? (inp.v_aux + inp.v_d_aux) / (v_out + v_d) : 0.0;

    const comp = computeSmallSignalAndComp({
      mode: 'dcm', v_in_min, v_out, i_out, f_sw: f_sw_op_min, nps,
      d_max_op, l_pri_H, c_out_F: c_out_rec_uF * 1e-6,
      r_esr_mohm: inp.r_esr_mohm, r_sense_ohm: r_sense_used_mohm / 1000.0,
      v_slope_comp: inp.v_slope_comp, r_fb_top_kohm: inp.r_fb_top_kohm,
      opto_ctr: inp.opto_ctr, f_c_override_khz: inp.f_c_comp_khz
    });

    const stressCurve = [];
    const sweepMin = v_in_max - v_in_min < 1.0 ? v_in_min * 0.85 : v_in_min;
    const sweepMax = v_in_max - v_in_min < 1.0 ? v_in_max * 1.15 : v_in_max;
    for (let i = 0; i <= 50; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / 50;
      const pt = evalQrAtVin(vin);
      const vq_plat = (vin + v_refl) / 2.0;
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((pt.d * 100.0).toFixed(2)),
        f_sw_khz: Number((pt.f_sw_v / 1000.0).toFixed(1)),
        i_pri_pk: Number(pt.ipk.toFixed(3)),
        i_sec_pk: Number(pt.idpk.toFixed(3)),
        v_q_plat: Number(vq_plat.toFixed(1)),
        v_q_clamp: Number((vin + inp.v_d_clamp).toFixed(1)),
        t3_pct: Number((Math.max(0.0, pt.t3 * pt.f_sw_v) * 100.0).toFixed(2))
      });
    }

    const lossCurve = [];
    for (let i = 1; i <= 20; i++) {
      const i_ld = Math.max(0.05, i_out * (i / 20));
      const p_ld = v_out * i_ld;
      const p_in_l = p_ld / eff;
      const f_T_l = 1.0 / (2.0 * p_in_l * l_pri_H * Math.pow(1.0 / v_in_nom + 1.0 / v_refl, 2));
      const f_sw_l = (2.0 * f_T_l) / (1.0 + f_T_l / f_r_hz + Math.sqrt(1.0 + (2.0 * f_T_l) / f_r_hz));
      const d_l = (1.0 / v_in_nom) * Math.sqrt(2.0 * p_in_l * l_pri_H * f_sw_l);
      const ipk_l = Math.sqrt((2.0 * p_in_l) / (l_pri_H * f_sw_l));
      const irms_l = ipk_l * Math.sqrt(d_l / 3.0);
      const p_fc = 2.0 * 1.6 * irms_l * irms_l * (inp.rds_on_mohm / 1000.0);
      const p_sw_l = 2.0 * 0.25 * t_sw_qr_s * f_sw_l * ipk_l * (v_in_nom + inp.v_d_clamp);
      const v_val_nom = Math.max(0.0, (v_in_nom - v_refl) / 2.0);
      const p_cap_l = 2.0 * 0.5 * c_d_F * v_val_nom * v_val_nom * f_sw_l;
      const p_drv_l = 2.0 * inp.v_gs_drive * (inp.q_drv_nC * 1e-9) * f_sw_l;
      const t_lk_l = (l_leak_H * ipk_l) / Math.max(5.0, v_in_nom - v_refl);
      const p_d34_l = 2.0 * inp.v_d_clamp * (0.5 * ipk_l * t_lk_l * f_sw_l);
      const p_rs_l = irms_l * irms_l * (r_sense_used_mohm / 1000.0);
      const p_tot = p_fc + p_sw_l + p_cap_l + p_drv_l + p_d34_l + p_rs_l + i_ld * v_d;
      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    return {
      mode: 'qr',
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      p_out,
      v_d,
      f_sw: f_sw_op_min,
      f_sw_min_op: f_sw_op_min,
      f_sw_nom_op: atNom.f_sw_v,
      f_sw_max_op: f_sw_op_max,
      f_r_hz,
      v_valley_min,
      v_valley_max,
      nps_ideal,
      nps,
      d_min_op,
      d_nom_op,
      d_max_op,
      dp_max_op: atMin.dp,
      t1_us: atMin.t1 * 1e6,
      t2_us: atMin.t2 * 1e6,
      t3_us: atMin.t3 * 1e6,
      v_q_plat_max,
      v_q_plat_min,
      v_q_clamp,
      v_refl,
      v_d1_piv,
      v_fet_rec,
      v_diode_rec,
      v_clamp_diode_rec,
      l_pri_limit_label: 'Max QR L_pri',
      l_pri_limit_uH: l_pri_max_H * 1e6,
      l_pri_rec_uH,
      l_pri_chosen_uH,
      delta_i_pri: i_pri_pk,
      i_pri_pk,
      i_pri_val: 0.0,
      i_pri_rms,
      i_in_dc,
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
      p_fet_drv,
      p_d1_loss,
      p_loss_full,
      eff_calc,
      p_loss_vin_max,
      eff_vin_max,
      p_fet_coss_vmax,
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
      esr_in_max_mohm,
      delta_v_in,
      v_cin_rating,
      ns_aux_ns1,
      stressCurve,
      lossCurve,
      waveform: {
        mode: 'qr',
        vin: v_in_min,
        v_in_max,
        v_out,
        v_d,
        nps,
        v_refl,
        d: atMin.d,
        t1Frac: atMin.t1 * f_sw_op_min,
        t2Frac: Math.min(0.95 - atMin.t1 * f_sw_op_min, atMin.t2 * f_sw_op_min),
        t3Frac: Math.max(0.02, atMin.t3 * f_sw_op_min),
        tLkFrac: clampMag.t_lk_frac,
        i_in_avg: i_in_dc,
        i_out,
        i_pri_val: 0.0,
        i_pri_pk,
        i_sec_pk,
        i_sec_val: 0.0,
        v_q_plat_max,
        v_q_clamp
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
      : (inp.op_mode === 'qr' ? calculateQr(inp, validation_flags) : calculateCcm(inp, validation_flags));

    if (fb.comp && fb.comp.r_led_kohm > fb.comp.r_led_max_kohm) {
      validation_flags.push({
        type: 'warning',
        title: 'Optocoupler Loop Bias Headroom Exceeded',
        message: `Required R_led (${fb.comp.r_led_kohm.toFixed(2)} kOhm) exceeds bias headroom max (${fb.comp.r_led_max_kohm.toFixed(2)} kOhm). Lower f_c target or increase optocoupler CTR.`
      });
    }
    if (fb.comp && fb.comp.phase_margin_deg < 45.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Low Control Loop Phase Margin (< 45 deg)',
        message: `Estimated Type-2 loop phase margin is ${fb.comp.phase_margin_deg.toFixed(1)} deg at f_c=${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz. Reduce crossover target or adjust C_out.`
      });
    }

    const bom = [
      {
        stage: 'Transformer',
        component: 'Two-Switch Flyback Transformer (T1)',
        calculated_stress: `Np/Ns = ${fb.nps.toFixed(2)}:1, L_pri = ${fb.l_pri_chosen_uH.toFixed(1)} uH, I_pk = ${fb.i_pri_pk.toFixed(2)} A`,
        recommended_part: `${fb.clampMag.mag.core.name} Core, ${fb.l_pri_chosen_uH.toFixed(1)} uH (${fb.clampMag.mag.n_pri}:${fb.clampMag.mag.n_sec}T, I_sat >= ${Math.ceil(fb.i_pri_pk * 1.25)} A)`,
        notes: `${fb.mode.toUpperCase()} interleaved winding (< 1-2% L_lk); leakage energy returns to C_in via D3/D4`
      },
      {
        stage: 'Primary',
        component: 'High/Low-Side Series MOSFETs (Q1, Q2 - Qty 2)',
        calculated_stress: `V_Q(plat) = ${fb.v_q_plat_max.toFixed(0)} V, V_clamp = ${fb.v_q_clamp.toFixed(0)} V, I_rms = ${fb.i_pri_rms.toFixed(2)} A`,
        recommended_part: `2x N-Ch Power FET (V_ds >= ${fb.v_fet_rec} V, R_ds <= ${inp.rds_on_mohm} mOhm)`,
        notes: 'Requires isolated/bootstrapped high-side gate drive for Q2; synchronized PWM with Q1'
      },
      {
        stage: 'Primary',
        component: 'Primary Clamp Recovery Diodes (D3, D4 - Qty 2)',
        calculated_stress: `V_R = ${fb.clampMag.v_clamp_diode.toFixed(0)} V, I_pk = ${fb.i_pri_pk.toFixed(2)} A, I_avg = ${(fb.clampMag.i_d34_avg * 1000).toFixed(1)} mA`,
        recommended_part: `2x Ultra-Fast / SiC Diode (V_rrm >= ${fb.v_clamp_diode_rec} V, I_f(pk) >= ${Math.ceil(fb.i_pri_pk * 1.3)} A)`,
        notes: `Returns ${fb.clampMag.p_lk_recovered_W.toFixed(2)} W leakage energy directly into C_in (D3+D4 loss ${fb.clampMag.p_d34_loss_W.toFixed(2)} W)`
      },
      {
        stage: 'Primary',
        component: 'Current Sense Resistor (R_sense)',
        calculated_stress: `R_max = ${fb.r_sense_max_mohm.toFixed(0)} mOhm, P_loss = ${fb.p_rs_loss.toFixed(2)} W`,
        recommended_part: `${fb.r_sense_used_mohm.toFixed(0)} mOhm Non-Inductive Shunt (>= ${Math.max(0.25, Number((fb.p_rs_loss * 2).toFixed(1)))} W)`,
        notes: `Peak CS threshold ${(inp.v_cs_limit * 1000).toFixed(0)} mV in source of Q1`
      },
      {
        stage: 'Secondary',
        component: 'Output Rectifier Diode (D1)',
        calculated_stress: `V_PIV = ${fb.v_d1_piv.toFixed(1)} V, I_avg = ${fb.i_d1_avg.toFixed(2)} A, I_pk = ${fb.i_d1_pk.toFixed(2)} A`,
        recommended_part: `Schottky / Fast Rectifier (V_rrm >= ${fb.v_diode_rec} V, I_f >= ${Math.ceil(fb.i_d1_avg * 2.0)} A)`,
        notes: `V_PIV = V_out + Vin_max*(Ns/Np) | Est. loss ${fb.p_d1_loss.toFixed(2)} W at V_d = ${fb.v_d.toFixed(2)} V`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Capacitor Bank (C_out)',
        calculated_stress: `C >= ${fb.c_out_min_uF.toFixed(1)} uF, I_rms = ${fb.i_out_cap_rms.toFixed(2)} A, ESR <= ${fb.esr_out_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${fb.c_out_rec_uF} uF / ${fb.v_cout_rating} V Low-ESR Polymer/Ceramic`,
        notes: `Limits output ripple below ${(fb.delta_v_out * 1000).toFixed(0)} mVpp`
      },
      {
        stage: 'Primary',
        component: 'Input Bulk / Clamp Return Cap (C_in)',
        calculated_stress: `C >= ${fb.c_in_min_uF.toFixed(1)} uF, I_rms = ${fb.i_in_cap_rms.toFixed(2)} A, V_dc >= ${fb.v_cin_rating} V`,
        recommended_part: `${fb.c_in_rec_uF} uF / ${fb.v_cin_rating} V Film + Low-ESR Bulk`,
        notes: 'Must be placed close to Q2 drain, Q1 source, D3 cathode & D4 anode for low clamp-loop ESL'
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      TwoSwitchFlyback: fb,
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

    const op_mode = raw.op_mode === 'dcm' ? 'dcm' : (raw.op_mode === 'qr' ? 'qr' : 'ccm');
    const v_in_nom = numOr(raw.v_in_nom, Number(((v_in_min + v_in_max) / 2.0).toFixed(1)));
    const f_sw_khz = numOr(raw.f_sw_khz, op_mode === 'qr' ? 30.0 : (op_mode === 'dcm' ? 80.0 : 100.0));
    const d_max_target_pct = numOr(raw.d_max_target_pct, op_mode === 'qr' ? 31.0 : (op_mode === 'dcm' ? 40.0 : 42.0));
    const v_d = numOr(raw.v_d, 0.55);
    const v_d_clamp = numOr(raw.v_d_clamp, 0.9);
    const eff_pct = numOr(raw.eff_pct, op_mode === 'qr' ? 85.0 : (op_mode === 'dcm' ? 90.0 : 92.0));
    const p_out_min_pct = numOr(raw.p_out_min_pct, 25.0);
    const x_idle_pct = numOr(raw.x_idle_pct, 20.0);
    const nps_override = numOr(raw.nps_override, 0.0);
    const l_pri_chosen_uH = numOr(raw.l_pri_chosen_uH, 0.0);
    const v_cs_limit = numOr(raw.v_cs_limit, 0.9);
    const r_sense_mohm = numOr(raw.r_sense_mohm, 0.0);
    const rds_on_mohm = numOr(raw.rds_on_mohm, 180.0);
    const t_sw_ns = numOr(raw.t_sw_ns, 25.0);
    const c_oss_0_pF = numOr(raw.c_oss_0_pF, 180.0);
    const q_drv_nC = numOr(raw.q_drv_nC, 15.0);
    const i_drv_A = numOr(raw.i_drv_A, 1.5);
    const v_gs_drive = numOr(raw.v_gs_drive, 12.0);
    const margin_v_fet = numOr(raw.margin_v_fet, 1.35);
    const margin_v_diode = numOr(raw.margin_v_diode, 1.35);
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
      v_d_clamp,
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
      v_gs_drive,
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
    const fb = data.TwoSwitchFlyback;
    const bom = data.BOM;
    const inp = data.inputs;
    const isDcm = fb.mode === 'dcm';
    const isQr = fb.mode === 'qr';
    const isValleyMode = isDcm || isQr;

    const okBanner = {
      type: 'ok',
      title: `${fb.mode.toUpperCase()} Two-Switch Flyback Verified`,
      message: `Np/Ns = ${fb.nps.toFixed(2)}:1, L_pri = ${fb.l_pri_chosen_uH.toFixed(1)} uH, D = ${(fb.d_min_op * 100).toFixed(1)}%-${(fb.d_max_op * 100).toFixed(1)}% (<50%)${isQr ? `, f_sw = ${(fb.f_sw_min_op / 1000).toFixed(1)}-${(fb.f_sw_max_op / 1000).toFixed(1)} kHz (f_r=${(fb.f_r_hz / 1000).toFixed(0)} kHz)` : ''}, Q1/Q2 V_plat = ${fb.v_q_plat_max.toFixed(0)} V (Clamped @ ${fb.v_q_clamp.toFixed(1)} V, Rec >= ${fb.v_fet_rec} V), D1 V_PIV = ${fb.v_d1_piv.toFixed(1)} V.`
    };

    const metrics = [
      {
        title: `Transformer (${fb.mode.toUpperCase()})`,
        value: `${fb.l_pri_chosen_uH.toFixed(1)}`,
        unit: 'uH',
        subtext: `Np/Ns = ${fb.nps.toFixed(2)}:1 | D_max ${(fb.d_max_op * 100).toFixed(1)}%`
      },
      {
        title: 'Q1/Q2 Stress (Plat / Clamp)',
        value: `${fb.v_q_plat_max.toFixed(0)} / ${fb.v_q_clamp.toFixed(0)} V`,
        unit: `>= ${fb.v_fet_rec} V`,
        subtext: `D3/D4 clamped @ Vin(max) | I_pk ${fb.i_pri_pk.toFixed(2)} A`
      },
      {
        title: 'Output D1 & Recovery',
        value: `${fb.v_d1_piv.toFixed(1)} V`,
        unit: `${fb.clampMag.p_lk_recovered_W.toFixed(2)} W rec`,
        subtext: `D1 >= ${fb.v_diode_rec} V | D3/D4 >= ${fb.v_clamp_diode_rec} V`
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
      rowSpec('Transformer Turns Ratio', 'Np / Ns', `${fb.nps.toFixed(2)} : 1`, `Ideal ${fb.nps_ideal.toFixed(3)}:1 for D_max=${(inp.d_max_target * 100).toFixed(0)}%${fb.ns_aux_ns1 > 0 ? ` | Aux ${fb.ns_aux_ns1.toFixed(2)}` : ''}`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `V_out = ${fb.v_out} V`, `V_f = ${fb.v_d} V`, `D_target = ${(inp.d_max_target * 100).toFixed(0)}%`],
        formula: isQr
          ? 'Np/Ns = (Vin_min * D_max) / ((V_out + V_f) * (1 - D_max)) with V_refl < Vin_min'
          : (isDcm
            ? 'Np/Ns = ((Vin_min - V_drop) * t1) / ((Ts*(1-x) - t1) * (V_out + V_f))'
            : 'D = (V_out + V_f)*(Np/Ns) / (Vin + (V_out + V_f)*(Np/Ns)) < 0.50'),
        calc: `Ideal = ${fb.nps_ideal.toFixed(3)} -> Used ${fb.nps.toFixed(2)} : 1 (Reflected V_refl = ${fb.clampMag.v_reflected.toFixed(1)} V < ${inp.v_in_min} V)`
      }),
      rowSpec('Duty Cycle Envelope (< 50% Limit)', 'D / t1, t2, t3', `${(fb.d_min_op * 100).toFixed(1)}% - ${(fb.d_max_op * 100).toFixed(1)}%`, `t1=${fb.t1_us.toFixed(2)} us, t2=${fb.t2_us.toFixed(2)} us${isValleyMode ? `, t3=${fb.t3_us.toFixed(2)} us` : ''}${isQr ? ` | f_sw ${(fb.f_sw_min_op / 1000).toFixed(1)}-${(fb.f_sw_max_op / 1000).toFixed(1)} kHz` : ''}`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `Vin_max = ${inp.v_in_max} V`, `Np/Ns = ${fb.nps.toFixed(2)}`, isQr ? `f_r = ${(fb.f_r_hz / 1000).toFixed(0)} kHz` : `f_sw = ${(inp.f_sw / 1000).toFixed(0)} kHz`],
        formula: isQr
          ? 't_on = I_pkp*L_pri/Vin; t_fw = I_pkp*L_pri/V_refl; t3 = 1/(2*f_r); f_sw = 1/(t_on + t_fw + t3)'
          : (isDcm
            ? 't1 = sqrt(2*V_out*I_out*L_pri / (Vin^2*f_sw*eta)); t2 = t1*Vin/((V_out+V_f)*Np/Ns)'
            : 'D = (V_out + V_f)*(Np/Ns) / (Vin + (V_out + V_f)*(Np/Ns))'),
        calc: isQr
          ? `D_max=${(fb.d_max_op * 100).toFixed(1)}%, D'=${(fb.dp_max_op * 100).toFixed(1)}% @ ${inp.v_in_min}V | f_sw=${(fb.f_sw_min_op / 1000).toFixed(1)}..${(fb.f_sw_max_op / 1000).toFixed(1)} kHz`
          : `D_max @ ${inp.v_in_min}V: ${(fb.d_max_op * 100).toFixed(1)}% (<50%) | D_min @ ${inp.v_in_max}V: ${(fb.d_min_op * 100).toFixed(1)}%`
      }),
      rowSpec(isQr ? 'Primary Inductance (Max QR / Chosen)' : (isDcm ? 'Primary Inductance (Max DCM / Chosen)' : 'Primary Inductance (Min CCM / Chosen)'), 'L_pri', `${fb.l_pri_limit_uH.toFixed(1)} uH / ${fb.l_pri_chosen_uH.toFixed(1)} uH`, `Std rec: ${fb.l_pri_rec_uH} uH${isQr ? ' (<= L_max @ f_sw_min)' : (isDcm ? ' (<= L_max)' : ` (@ ${inp.p_out_min_pct}% CCM boundary)`)}`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `P_out = ${fb.p_out.toFixed(1)} W`, `f_sw = ${(fb.f_sw / 1000).toFixed(1)} kHz`, `eta = ${(inp.eff_est * 100).toFixed(0)}%`],
        formula: isQr
          ? 'L_pri_max = (Vin_min * D_max)^2 / (2 * P_in * f_sw_min); f_r = 1 / (2*pi*sqrt(L_pri*C_d))'
          : (isDcm
            ? 'L_pri_max = Vin_min^2 * t1_max^2 * eta * f_sw / (2 * V_out * I_out)'
            : 'L_min = Vin_min^2 * D_max^2 * eta / (2 * f_sw * P_out_min)'),
        calc: `Boundary ${fb.l_pri_limit_uH.toFixed(1)} uH -> Chosen ${fb.l_pri_chosen_uH.toFixed(1)} uH`
      }),
      rowSpec('Primary Peak, Valley & RMS Current', 'I_pk / I_val / I_rms', `${fb.i_pri_pk.toFixed(2)} A / ${fb.i_pri_val.toFixed(2)} A / ${fb.i_pri_rms.toFixed(2)} A`, `Ripple dI_pri = ${fb.delta_i_pri.toFixed(2)} A @ Vin(min)`, {
        params: [`L_pri = ${fb.l_pri_chosen_uH} uH`, `I_out = ${fb.i_out} A`, `Np/Ns = ${fb.nps.toFixed(2)}`, `D_max = ${fb.d_max_op.toFixed(3)}`],
        formula: isValleyMode
          ? 'I_pk = sqrt(2*V_out*I_out / (L_pri*f_sw*eta)); I_rms = I_pk * sqrt(D_max / 3)'
          : 'I_pk = I_out/((1-D)*Np/Ns) + Vin*D/(2*L_pri*f_sw); I_rms = sqrt(D*(I_ped^2 + dI^2/12))',
        calc: `I_pk = ${fb.i_pri_pk.toFixed(2)} A | Valley = ${fb.i_pri_val.toFixed(2)} A | I_rms = ${fb.i_pri_rms.toFixed(2)} A`
      }),
      rowSpec('Current Sense Resistor & Path Drop', 'R_sense / P_Rs', `${fb.r_sense_used_mohm.toFixed(0)} mOhm / ${fb.p_rs_loss.toFixed(2)} W`, `Max ${fb.r_sense_max_mohm.toFixed(0)} mOhm | Peak Q1+Q2+Rs drop ${fb.v_drop_actual.toFixed(2)} V`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `I_pri_pk = ${fb.i_pri_pk.toFixed(2)} A`, `I_pri_rms = ${fb.i_pri_rms.toFixed(2)} A`],
        formula: 'R_sense <= V_cs / I_pri_pk; V_drop = I_pk * (2*R_ds + R_s); P_Rs = I_rms^2 * R_s',
        calc: `R_max = ${fb.r_sense_max_mohm.toFixed(0)} mOhm -> Used ${fb.r_sense_used_mohm.toFixed(0)} mOhm (${fb.p_rs_loss.toFixed(2)} W)`
      }),
      rowSpec('Core Geometry, Turns & Air Gap', 'Kg / Core / Np:Ns', `${fb.clampMag.mag.core.name} (${fb.clampMag.mag.n_pri}:${fb.clampMag.mag.n_sec}T)`, `Kg >= ${fb.clampMag.mag.kg_min_cm5.toExponential(2)} cm^5 | Gap ${fb.clampMag.mag.l_gap_mm.toFixed(3)} mm | AWG ${fb.clampMag.mag.awg_pri}/${fb.clampMag.mag.awg_sec}`, {
        params: [`Ae = ${fb.clampMag.mag.core.ae_mm2} mm^2`, `Ve = ${fb.clampMag.mag.core.ve_mm3} mm^3`, `B_max = ${(fb.clampMag.mag.b_max_mT / 1000).toFixed(2)} T`, `K_u = ${(fb.clampMag.mag.k_u_used || 0.5).toFixed(2)}`],
        formula: 'Kg >= (rho_Cu * L_pri^2 * I_rms_tot^2 * I_pk^2 * 10^8) / (B_max^2 * P_cu * K_u); Np >= L_pri*I_pk / (B_max*Ae)',
        calc: `Core ${fb.clampMag.mag.core.name} (Ae=${fb.clampMag.mag.core.ae_mm2} mm^2) | Np=${fb.clampMag.mag.n_pri}, Ns=${fb.clampMag.mag.n_sec} | Gap=${fb.clampMag.mag.l_gap_mm.toFixed(3)} mm | Ku=${(fb.clampMag.mag.window_util * 100).toFixed(1)}%`
      })
    ];

    const stressRows = [
      rowSpec('Series Switch Stress (Q1 & Q2)', 'V_Q(plat / clamp)', `${fb.v_q_plat_max.toFixed(1)} V / ${fb.v_q_clamp.toFixed(1)} V`, `Recommend >= ${fb.v_fet_rec} V FETs (${inp.margin_v_fet}x Vin_max+Vf clamp)`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `Np/Ns = ${fb.nps.toFixed(2)}`, `V_out = ${fb.v_out} V`, `V_f = ${fb.v_d} V`, `V_f(clamp) = ${inp.v_d_clamp} V`, `Margin = ${inp.margin_v_fet}x`],
        formula: 'V_Q1 = V_Q2 = [Vin + (V_out + V_f)*(Np/Ns)] / 2 (plateau); V_Q(clamp) = Vin_max + V_f(D3/D4) (during reset)',
        calc: `Off-plateau = ${fb.v_q_plat_max.toFixed(1)} V | Clamp ceiling = ${fb.v_q_clamp.toFixed(1)} V -> Rec >= ${fb.v_fet_rec} V (vs ${(inp.v_in_max + fb.clampMag.v_reflected).toFixed(0)} V single-switch flat)`
      }),
      rowSpec('Primary Clamp Diodes (D3, D4) & Energy Recovery', 't_lk / P_rec / P_D34', `${fb.clampMag.t_lk_ns.toFixed(0)} ns / ${fb.clampMag.p_lk_recovered_W.toFixed(2)} W rec / ${fb.clampMag.p_d34_loss_W.toFixed(2)} W`, `V_rrm >= ${fb.v_clamp_diode_rec} V (Vin_max=${inp.v_in_max} V) | I_D34(avg) ${(fb.clampMag.i_d34_avg * 1000).toFixed(1)} mA`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `L_lk = ${fb.clampMag.l_leak_uH.toFixed(2)} uH`, `Vin_min - V_refl = ${fb.clampMag.reset_headroom_min.toFixed(1)} V`, `V_f(D3/D4) = ${inp.v_d_clamp} V`],
        formula: 't_lk = L_lk*I_pk/(Vin - V_refl); P_rec = 0.5*L_lk*I_pk^2*f_sw (returned to C_in)',
        calc: `t_lk = ${fb.clampMag.t_lk_ns.toFixed(0)} ns | Recovered P = ${fb.clampMag.p_lk_recovered_W.toFixed(2)} W | Loss D3+D4 = ${fb.clampMag.p_d34_loss_W.toFixed(2)} W`
      }),
      rowSpec('Secondary Rectifier D1 Stress & Loss', 'V_D1 / I_D1 / P_D1', `${fb.v_d1_piv.toFixed(1)} V / ${fb.i_d1_pk.toFixed(1)} A pk / ${fb.p_d1_loss.toFixed(2)} W`, `Recommend >= ${fb.v_diode_rec} V (${inp.margin_v_diode}x) | Sec RMS ${fb.i_sec_rms.toFixed(2)} A`, {
        params: [`Vin_max = ${inp.v_in_max} V`, `V_out = ${fb.v_out} V`, `Np/Ns = ${fb.nps.toFixed(2)}`, `V_f = ${fb.v_d} V`],
        formula: 'V_D1 = V_out + Vin_max * (Ns/Np); P_D1 = I_out * V_f',
        calc: `V_D1 = ${fb.v_d1_piv.toFixed(1)} V -> >= ${fb.v_diode_rec} V | I_sec_rms = ${fb.i_sec_rms.toFixed(2)} A`
      }),
      rowSpec('Output & Input Capacitor Banks', 'C_out / C_in', `${fb.c_out_rec_uF} uF / ${fb.c_in_rec_uF} uF`, `I_Cout = ${fb.i_out_cap_rms.toFixed(2)} A (ESR <= ${fb.esr_out_max_mohm.toFixed(1)} mOhm) | I_Cin = ${fb.i_in_cap_rms.toFixed(2)} A (ESR <= ${fb.esr_in_max_mohm.toFixed(1)} mOhm)`, {
        params: [`C_out = ${fb.c_out_rec_uF} uF`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `dV_out = ${(fb.delta_v_out * 1000).toFixed(0)} mVpp`, `dV_in = ${(fb.delta_v_in * 1000).toFixed(0)} mVpp`, `I_DC(in) = ${fb.i_in_dc.toFixed(2)} A`],
        formula: isValleyMode ? 'Cout = I_out*(1-D)/((dV-Ipk*ESR)*fsw); I_Cin_ac = sqrt(I_rms^2 - I_dc^2); ESR_in <= dV_in/I_Cin_ac' : 'Cout = I_out*D/(fsw*dV); I_Cin_ac = sqrt(I_rms^2 - I_dc^2); ESR_in <= dV_in/I_Cin_ac',
        calc: `C_out >= ${fb.c_out_min_uF.toFixed(1)} uF -> ${fb.c_out_rec_uF} uF/${fb.v_cout_rating}V | C_in >= ${fb.c_in_min_uF.toFixed(1)} uF -> ${fb.c_in_rec_uF} uF/${fb.v_cin_rating}V`
      }),
      rowSpec('2-Switch Power Stage Loss Breakdown', 'P_loss / eta', `${fb.p_loss_full.toFixed(2)} W / ${(fb.eff_calc * 100).toFixed(1)}%`, `2xFET Cond ${fb.p_fet_cond.toFixed(2)} + Sw ${fb.p_fet_sw.toFixed(2)} + Coss ${fb.p_fet_coss.toFixed(2)} + Drv ${fb.p_fet_drv.toFixed(2)} + D3/4 ${fb.clampMag.p_d34_loss_W.toFixed(2)} + D1 ${fb.p_d1_loss.toFixed(2)} W`, {
        params: [`R_ds(on) = ${inp.rds_on_mohm} mOhm`, `C_oss(0) = ${inp.c_oss_0_pF} pF`, `V_gs = ${inp.v_gs_drive} V`, `Q_g = ${inp.q_drv_nC} nC`],
        formula: 'P_loss = I_rms^2*(2*R_ds + R_s) + P_sw + P_Coss + 2*V_gs*Q_g*f_sw + P_D34 + I_out*V_f',
        calc: isQr
          ? `Vin_min: ${fb.p_loss_full.toFixed(2)} W (${(fb.eff_calc * 100).toFixed(1)}%) | Vin_max: ${fb.p_loss_vin_max.toFixed(2)} W (${(fb.eff_vin_max * 100).toFixed(1)}%, P_Cd=${fb.p_fet_coss_vmax.toFixed(2)} W)`
          : `Total loss = ${fb.p_loss_full.toFixed(2)} W -> Est. Efficiency = ${(fb.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec('Small-Signal Plant & Type-2 Compensation', 'f_c / R_led / PM', `${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz / ${fb.comp.r_led_kohm.toFixed(2)} kOhm / ${fb.comp.phase_margin_deg.toFixed(1)} deg`, `Cz=${fb.comp.c_zero_opto_nF.toFixed(1)}nF, Cp=${fb.comp.c_pole_opto_nF.toFixed(2)}nF | EA: R_comp=${fb.comp.r_comp_kohm.toFixed(1)}k, Cz=${fb.comp.c_zero_ea_nF.toFixed(1)}nF`, {
        params: [`f_c = ${(fb.comp.f_c_hz / 1000).toFixed(2)} kHz`, `R_top = ${inp.r_fb_top_kohm} kOhm`, `CTR = ${inp.opto_ctr}`, `f_p = ${fb.comp.f_p_hz.toFixed(0)} Hz`, `f_esr = ${(fb.comp.f_z_esr_hz / 1000).toFixed(1)} kHz`, `${fb.comp.f_rhp_hz > 0 ? `f_RHP = ${(fb.comp.f_rhp_hz / 1000).toFixed(1)} kHz` : 'DCM (No RHPZ)'}`],
        formula: 'R_led = (|G_ps|*CTR*fz*R_pu/fc)*sqrt((1+(fc/fz)^2)/(1+(fc/fp)^2)); C_z = 1/(2*pi*R_top*fz)',
        calc: `R_led_max=${fb.comp.r_led_max_kohm.toFixed(2)}k | R_fb=${fb.comp.r_fb_top_kohm}k/${fb.comp.r_fb_bot_kohm.toFixed(2)}k | PM = ${fb.comp.phase_margin_deg.toFixed(1)} deg`
      })
    ];

    const tabs = [
      {
        id: 'tab-2sw-core',
        label: 'Transformer & Reset',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-2sw-stress',
        label: 'Switches, Clamp & Loop',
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
        tabLabel: 'Stress & Duty (<50%) vs. Vin',
        title: `${fb.mode.toUpperCase()} Two-Switch Flyback Peak Currents & Duty vs. Vin`,
        badge: `Np/Ns = ${fb.nps.toFixed(2)}:1 | D = ${(fb.d_min_op * 100).toFixed(1)}%-${(fb.d_max_op * 100).toFixed(1)}% (<50%)`,
        renderer: 'renderFlybackStressChart'
      },
      {
        key: 'currents',
        tabLabel: `Currents @ ${inp.v_in_min}V`,
        title: `Two-Switch Switching Currents (Q1/Q2, D3/D4 Reset, D1 @ ${inp.v_in_min} V)`,
        badge: `t1=${fb.t1_us.toFixed(2)}us | t2=${fb.t2_us.toFixed(2)}us | t_lk=${fb.clampMag.t_lk_ns.toFixed(0)}ns`,
        renderer: 'renderTwoSwitchCurrentChart'
      },
      {
        key: 'voltages',
        tabLabel: `Voltages @ ${inp.v_in_max}V`,
        title: `Q1/Q2 Drain Voltage (Plateau vs Vin Clamp) & D1 PIV (@ Vin_max = ${inp.v_in_max} V)`,
        badge: `V_Q(plat) = ${fb.v_q_plat_max.toFixed(0)} V | V_clamp = ${fb.v_q_clamp.toFixed(1)} V | D1 = ${fb.v_d1_piv.toFixed(1)} V`,
        renderer: 'renderTwoSwitchVoltageChart'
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
        title: `Estimated Efficiency & Total Loss vs. Load (@ ${inp.v_in_nom} V, Zero-Loss Clamp)`,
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
        title: `Two-Switch ${fb.mode.toUpperCase()} Poster Waveforms (PWM, Q1/Q2, D1, Np & Ns @ ${inp.v_in_min} V)`,
        badge: `V_clamp ${fb.v_q_clamp.toFixed(0)}V | V_D1 ${fb.v_d1_piv.toFixed(1)}V | I_pk ${fb.i_pri_pk.toFixed(2)}A`,
        renderer: 'renderPosterWaveformsChart'
      }
    ];

    const reportSections = [
      {
        heading: '1. Two-Switch Flyback Specifications & Clamp Envelope',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Conduction Mode', fb.mode.toUpperCase(), '-', isQr ? 'Quasi-Resonant / Transition Mode (Valley Switching)' : (isDcm ? 'Discontinuous Conduction Mode (DCM with idle t3)' : 'Continuous Conduction Mode (CCM trapezoidal)')],
          ['Input Voltage Range', `${inp.v_in_min} / ${inp.v_in_nom} / ${inp.v_in_max}`, 'VDC', 'Min / Nom / Max high-voltage DC bus rail'],
          ['Isolated Output', `${fb.v_out} V @ ${fb.i_out} A (${fb.p_out.toFixed(1)} W)`, 'VDC / A', 'Regulated isolated secondary output'],
          ['Switching Frequency', isQr ? `${(fb.f_sw_min_op / 1000).toFixed(1)}-${(fb.f_sw_max_op / 1000).toFixed(1)} (fr=${(fb.f_r_hz / 1000).toFixed(0)})` : String(inp.f_sw / 1000), 'kHz', isQr ? 'Variable valley-locked frequency across input rail' : 'Fixed PWM frequency with synchronous Q1/Q2 drive'],
          ['Duty Cycle Limit', `${(fb.d_min_op * 100).toFixed(1)}% - ${(fb.d_max_op * 100).toFixed(1)}%`, '%', 'Must stay strictly < 50% for D3/D4 core & leakage reset']
        ]
      },
      {
        heading: '2. Transformer, Duty & Primary Current Sizing',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: coreRows
      },
      {
        heading: '3. Series FETs, Recovery Diodes, Caps & Control Loop',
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
        heading: '2.1 Duty Cycle (< 50%), Turns Ratio & Magnetics Sizing',
        items: [
          {
            name: 'Two-Switch Duty Cycle & Turns Ratio',
            formula: 'D = [(V_out + V_f)*(Np/Ns)] / [Vin + (V_out + V_f)*(Np/Ns)] < 0.50',
            substitution: `Vin_min=${inp.v_in_min}V, V_out=${fb.v_out}V, V_f=${fb.v_d}V`,
            result: `Np/Ns = ${fb.nps.toFixed(2)}:1 | D = ${(fb.d_min_op * 100).toFixed(1)}%..${(fb.d_max_op * 100).toFixed(1)}% (V_refl=${fb.clampMag.v_reflected.toFixed(1)}V)`
          },
          {
            name: isQr ? 'Maximum QR Inductance & Peak Current' : (isDcm ? 'Maximum DCM Inductance & Peak Current' : 'Minimum CCM Inductance & Peak Current'),
            formula: isQr ? 'L_max = (Vin_min*D_max)^2/(2*P_in*fsw_min); fr = 1/(2*pi*sqrt(Lp*Cd))' : (isDcm ? 'L_max = Vin_min^2*t1_max^2*eta*fsw/(2*V_out*I_out)' : 'L_min = Vin_min^2*D_max^2*eta/(2*fsw*P_out_min)'),
            substitution: `Limit=${fb.l_pri_limit_uH.toFixed(1)}uH, Chosen=${fb.l_pri_chosen_uH.toFixed(1)}uH`,
            result: `I_pk=${fb.i_pri_pk.toFixed(2)}A, I_rms=${fb.i_pri_rms.toFixed(2)}A, Core ${fb.clampMag.mag.core.name} (${fb.clampMag.mag.n_pri}:${fb.clampMag.mag.n_sec}T)`
          }
        ]
      },
      {
        heading: '2.2 Dual-Switch Voltage Stress & Non-Dissipative Clamp',
        items: [
          {
            name: 'Q1/Q2 Drain Stress & D1 Reverse PIV',
            formula: 'V_Q(plat) = [Vin + (V_out + V_f)*(Np/Ns)] / 2; V_Q(clamp) = Vin + V_f(clamp); V_D1 = V_out + Vin*(Ns/Np)',
            substitution: `Vin_max=${inp.v_in_max}V, Np/Ns=${fb.nps.toFixed(2)}`,
            result: `V_Q(plat)=${fb.v_q_plat_max.toFixed(1)}V, V_Q(clamp)=${fb.v_q_clamp.toFixed(1)}V (Rec >= ${fb.v_fet_rec}V); V_D1=${fb.v_d1_piv.toFixed(1)}V`
          },
          {
            name: 'D3/D4 Leakage Energy Recovery & Power Stage Loss',
            formula: 't_lk = L_lk*I_pk/(Vin_min - V_refl); P_rec = 0.5*L_lk*I_pk^2*f_sw',
            substitution: `L_lk=${fb.clampMag.l_leak_uH.toFixed(2)}uH, Headroom=${fb.clampMag.reset_headroom_min.toFixed(1)}V`,
            result: `t_lk=${fb.clampMag.t_lk_ns.toFixed(0)}ns | Recovered=${fb.clampMag.p_lk_recovered_W.toFixed(2)}W | Total Loss=${fb.p_loss_full.toFixed(2)}W (Eff ${(fb.eff_calc * 100).toFixed(1)}%)`
          }
        ]
      },
      {
        heading: '2.3 Output Capacitors & Type-2 Control Loop Compensation',
        items: [
          {
            name: 'Filter Capacitors & Small-Signal Poles/Zeros',
            formula: 'C_out >= max(I*D/(fsw*dV)); f_p = (1+D)/(2*pi*R*Cout) [CCM]',
            substitution: `C_out=${fb.c_out_rec_uF}uF, C_in=${fb.c_in_rec_uF}uF, f_c=${(fb.comp.f_c_hz / 1000).toFixed(2)}kHz`,
            result: `Opto R_led=${fb.comp.r_led_kohm.toFixed(2)}kOhm, Cz=${fb.comp.c_zero_opto_nF.toFixed(1)}nF, Cp=${fb.comp.c_pole_opto_nF.toFixed(2)}nF | PM=${fb.comp.phase_margin_deg.toFixed(1)} deg`
          }
        ]
      }
    ];

    const designRules = [
      'Enforce D_max strictly < 50% ((V_out + V_f)*(Np/Ns) < Vin_min) at minimum input line so primary clamping diodes D3 and D4 can completely demagnetize T1 before the next switching cycle.',
      'Select Q1 and Q2 rated >= 1.35x Vin(max): clamping diodes D3 & D4 cap each FET drain at Vin(max), enabling 600 V FETs on a 400 VDC bus without high-voltage RCD ringing spikes.',
      'Minimize PCB loop inductance across C_in -> Q2 -> T1 -> Q1 and the D3/D4 clamp return paths so drain overshoot above Vin(max) stays negligible.',
      'Size ultra-fast clamp diodes D3 and D4 for full primary peak current I_pk pulse capability and Vin(max) reverse voltage; interleaved windings minimize reset interval t_lk.',
      'Use an isolated high-side gate driver or pulse transformer rated for Vin(max) + dv/dt immunity to switch Q2 synchronously in lockstep with Q1.'
    ];

    const wfTs = fb.waveform;
    const t1T = wfTs.t1Frac;
    const t2T = wfTs.t2Frac;
    const tLkT = Math.min(0.08, wfTs.tLkFrac);
    const vQ1TsPts = [[0, 0], [t1T, 0], [t1T, fb.v_q_clamp], [t1T + tLkT, fb.v_q_clamp], [t1T + tLkT + 0.005, fb.v_q_plat_max], [t1T + t2T, fb.v_q_plat_max]];
    if ((isDcm || isQr) && t1T + t2T < 0.99) {
      vQ1TsPts.push([t1T + t2T + 0.02, inp.v_in_max * 0.5], [1, inp.v_in_max * 0.5]);
    } else {
      vQ1TsPts.push([1, fb.v_q_plat_max]);
    }
    const vD1TsBlk = wfTs.v_out + (inp.v_in_max / wfTs.nps);
    const vD1TsPts = [[0, -vD1TsBlk], [t1T, -vD1TsBlk], [t1T, 0], [t1T + t2T, 0], [1, (isDcm || isQr) ? -wfTs.v_out : 0]];
    const iPriTsPts = [[0, 0], [0, wfTs.i_pri_val], [t1T, wfTs.i_pri_pk], [t1T, 0], [1, 0]];
    const iSecTsPts = [[0, 0], [t1T, 0], [t1T, wfTs.i_sec_pk], [t1T + t2T, wfTs.i_sec_val], [t1T + t2T, 0], [1, 0]];
    const tsPhases = [{ t0: 0, t1: t1T, label: 't1 (Q1/Q2 ON)', color: 'rgba(29, 78, 216, 0.04)' }, { t0: t1T, t1: t1T + t2T, label: 't2 (D1 ON)', color: 'rgba(217, 119, 6, 0.04)' }];
    if ((isDcm || isQr) && wfTs.t3Frac > 0.02) tsPhases.push({ t0: t1T + t2T, t1: 1, label: isQr ? 't3 (Valley)' : 't3 (Idle)' });
    const tsPoster = {
      xLabel: `Two-Switch Flyback ${fb.mode.toUpperCase()} Period (D=${(t1T * 100).toFixed(1)}% < 50%)`,
      phases: tsPhases,
      channels: [
        { label: 'PWM Gate (Q1 & Q2)', rangeText: `D = ${(t1T * 100).toFixed(1)}%`, color: '#b91c1c', yMin: 0, yMax: 1.15, pts: [[0, 1], [t1T, 1], [t1T, 0], [1, 0]] },
        { label: 'Q1/Q2 FET Voltage', rangeText: `0 -> ${fb.v_q_clamp.toFixed(0)} V (Vin Clamp)`, color: '#b91c1c', yMin: 0, yMax: fb.v_q_clamp, pts: vQ1TsPts },
        { label: 'Q1 FET Current', rangeText: `${wfTs.i_pri_val.toFixed(2)} -> ${wfTs.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfTs.i_pri_pk, pts: iPriTsPts },
        { label: 'D1 Diode Voltage', rangeText: `-${vD1TsBlk.toFixed(1)} -> 0 V`, color: '#b91c1c', zeroAxis: true, yMin: -vD1TsBlk, yMax: 0.1 * vD1TsBlk, pts: vD1TsPts },
        { label: 'D1 Diode Current', rangeText: `${wfTs.i_sec_pk.toFixed(1)} -> ${wfTs.i_sec_val.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfTs.i_sec_pk, pts: iSecTsPts },
        { label: 'Np Primary Current', rangeText: `0 -> ${wfTs.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfTs.i_pri_pk, pts: iPriTsPts },
        { label: 'Ns Secondary Current', rangeText: `0 -> ${wfTs.i_sec_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfTs.i_sec_pk, pts: iSecTsPts }
      ]
    };

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'two-switch-flyback',
        stressCurve: fb.stressCurve,
        lossCurve: fb.lossCurve,
        bodeCurve: fb.comp.bodeCurve,
        fcHz: fb.comp.f_c_hz,
        pmDeg: fb.comp.phase_margin_deg,
        waveform: fb.waveform,
        posterWaveforms: tsPoster,
        vInMax: inp.v_in_max,
        vD1Piv: fb.v_d1_piv,
        isDcm: isDcm || isQr,
        isQr,
        charts
      },
      tabs,
      bom,
      report: {
        title: `${fb.mode.toUpperCase()} Two-Switch Flyback Report: ${fb.v_out}V @ ${fb.i_out}A (${fb.p_out.toFixed(1)}W)`,
        subtitle: `Two-Switch Clamped ${fb.mode.toUpperCase()} Flyback Converter (${inp.v_in_min}-${inp.v_in_max} VDC Input)`,
        summaryLine: `Mode: ${fb.mode.toUpperCase()} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${fb.v_out}V @ ${fb.i_out}A | Np/Ns=${fb.nps.toFixed(2)}:1, V_Q(clamp)=${fb.v_q_clamp}V`,
        filePrefix: `TwoSwitchFlyback_${fb.mode.toUpperCase()}_${fb.v_out}V_${fb.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'two-switch-flyback',
    number: '05',
    category: 'DC/DC Isolated',
    reference: 'Clamped Dual-Switch Topology (<50% Duty)',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 05',
    title: 'Two-Switch Flyback Converter (CCM / DCM / QR)',
    shortTitle: 'Two-Switch Flyback',
    presetLabel: 'Load 390V->24V/5A Preset',
    emptyDescription: 'Select CCM, DCM, or Quasi-Resonant (QR) mode and enter high-voltage DC bus & output rails (enforcing D_max < 50% reset limit), or load a mode preset.',
    subtitle: 'Series Q1/Q2 flyback with D3/D4 lossless leakage clamp to V_in: V_Q = (Vin + V_refl)/2 plateau, Vin + Vf clamp ceiling, D < 50% check & full loop synthesis.',
    cardSpecs: [
      { label: 'Modes & Limit', value: 'CCM / DCM / QR Valley (Strict D < 50%)' },
      { label: 'FET Voltage', value: '[Vin + (Vout+Vf)Np/Ns]/2 (<= Vin+Vf)' },
      { label: 'Clamp Reset', value: 'Lossless D3/D4 Energy Recovery to C_in' },
      { label: 'Waveforms', value: 'Q1/Q2 V_ds, D3/D4 Reset, D1 & Bode' }
    ],
    inputPanels: [
      {
        title: '01 / Mode, Input Bus & Output Specifications',
        badge: '2-Sw Flyback',
        rows: [
          {
            type: 'single',
            field: {
              id: 'op_mode',
              label: 'Conduction Operating Mode',
              kind: 'select',
              defaultValue: 'ccm',
              options: [
                { value: 'ccm', label: 'CCM — Continuous Conduction Mode (High Power Bus)' },
                { value: 'dcm', label: 'DCM — Discontinuous Conduction Mode (Zero Valley + Idle)' },
                { value: 'qr', label: 'QR / TM — Quasi-Resonant Valley Switching (HV Bus)' }
              ]
            }
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'v_in_min', label: 'Vin(min)', unit: 'VDC', placeholder: '360' },
              { id: 'v_in_nom', label: 'Vin(nom)', unit: 'VDC', placeholder: '390' },
              { id: 'v_in_max', label: 'Vin(max)', unit: 'VDC', placeholder: '410' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '24' },
              { id: 'i_out', label: 'Max Output Current (I_out)', unit: 'A', placeholder: '5' }
            ]
          }
        ],
        preview(raw) {
          const vo = parseFloat(raw.v_out);
          const io = parseFloat(raw.i_out);
          const m = (raw.op_mode || 'ccm').toUpperCase();
          if (vo > 0 && io > 0) {
            return `Mode: ${m} (D < 50%) | P_out = ${(vo * io).toFixed(1)} W | R_load = ${(vo / io).toFixed(2)} Ohm`;
          }
          return 'Enter V_out and I_out to preview output power and D < 50% envelope';
        }
      },
      {
        title: '02 / Frequency, Duty (<50%) & Magnetic Boundaries',
        badge: 'T1 & D3/D4',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'f_sw', unit: 'kHz', placeholder: '100' },
              { id: 'd_max_target_pct', label: 'Target D_max (<50%)', unit: '%', placeholder: '42' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '92' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_d', label: 'Sec Diode Drop (V_f)', unit: 'V', placeholder: '0.55' },
              { id: 'l_pri_chosen_uH', label: 'Selected L_pri', unit: 'uH', placeholder: 'Auto (E12)' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'p_out_min_pct', label: 'CCM Min Load Boundary', unit: '% P_out', placeholder: '25', visibleWhen: r => !r.op_mode || r.op_mode === 'ccm' },
              { id: 'x_idle_pct', label: 'DCM Idle Time (x=t3/Ts)', unit: '%', placeholder: '20', visibleWhen: r => r.op_mode === 'dcm' }
            ]
          }
        ],
        advanced: {
          title: '03 / Turns Ratio, Dual FETs, D3/D4 Clamp & Loop Overrides',
          subtitle: 'Np/Ns, R_sense, V_gs/Q_g, L_lk, C_out, Opto Loop',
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
                { id: 'rds_on_mohm', label: 'Each FET R_ds(on)', unit: 'mOhm', placeholder: '180' },
                { id: 'c_oss_0_pF', label: 'Each FET C_oss(0)', unit: 'pF', placeholder: '180' },
                { id: 't_sw_ns', label: 'Turn-off t_sw (CCM/QR)', unit: 'ns', placeholder: '25', visibleWhen: r => r.op_mode !== 'dcm' },
                { id: 'v_drop_fet_rs', label: 'V_drop (Q1+Q2+Rs)', unit: 'V', placeholder: '0.5', visibleWhen: r => r.op_mode === 'dcm' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'v_gs_drive', label: 'Gate Drive V_gs', unit: 'V', placeholder: '12' },
                { id: 'q_drv_nC', label: 'FET Gate Charge Q_g', unit: 'nC', placeholder: '15' },
                { id: 'i_drv_A', label: 'Driver Sink I_drv (DCM)', unit: 'A', placeholder: '1.5', visibleWhen: r => r.op_mode === 'dcm' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_leak_uH', label: 'Leakage L_lk', unit: 'uH', placeholder: '1.5% Auto' },
                { id: 'v_d_clamp', label: 'Clamp D3/D4 V_f', unit: 'V', placeholder: '0.9' },
                { id: 'margin_v_fet', label: 'FET Voltage Margin', unit: 'x', placeholder: '1.35' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mVpp', placeholder: '1% Auto' },
                { id: 'r_esr_mohm', label: 'C_out ESR', unit: 'mOhm', placeholder: '15' },
                { id: 'c_out_chosen_uF', label: 'Selected C_out', unit: 'uF', placeholder: 'Auto' }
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
                { id: 'margin_v_diode', label: 'Diode Margin', unit: 'x', placeholder: '1.35' },
                { id: 'v_slope_comp', label: 'Slope Comp (CCM)', unit: 'V', placeholder: '0.105', visibleWhen: r => !r.op_mode || r.op_mode === 'ccm' },
                { id: 'f_bw_khz', label: 'Transient BW (DCM/QR)', unit: 'kHz', placeholder: '5', visibleWhen: r => r.op_mode === 'dcm' || r.op_mode === 'qr' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'v_aux', label: 'Aux Winding V_aux', unit: 'V', placeholder: 'Optional' },
                { id: 'delta_i_tran', label: 'Load Step Delta I', unit: 'A', placeholder: '0.5*I_out', visibleWhen: r => r.op_mode === 'dcm' || r.op_mode === 'qr' },
                { id: 'delta_v_tran_mv', label: 'Transient Droop', unit: 'mV', placeholder: '3% Auto', visibleWhen: r => r.op_mode === 'dcm' || r.op_mode === 'qr' }
              ]
            }
          ]
        }
      }
    ],
    getPresetLabel(raw) {
      if (raw?.op_mode === 'qr') return 'Load 800V->48V/3.6A QR Preset';
      return raw?.op_mode === 'dcm' ? 'Load 360V->12V/3A DCM Preset' : 'Load 390V->24V/5A CCM Preset';
    },
    getPresetValues(raw) {
      if (raw?.op_mode === 'qr') {
        return {
          op_mode: 'qr',
          v_in_min: 400,
          v_in_nom: 800,
          v_in_max: 1200,
          v_out: 48,
          i_out: 3.6,
          f_sw_khz: 30,
          d_max_target_pct: 31,
          eff_pct: 85,
          v_d: 1.4,
          l_pri_chosen_uH: 1000,
          r_sense_mohm: 300,
          v_cs_limit: 1.13,
          rds_on_mohm: 1900,
          c_oss_0_pF: 150,
          q_drv_nC: 47,
          v_gs_drive: 12,
          t_sw_ns: 135,
          delta_vout_mv: 500,
          r_esr_mohm: 20
        };
      }
      if (raw?.op_mode === 'dcm') {
        return {
          op_mode: 'dcm',
          v_in_min: 300,
          v_in_nom: 360,
          v_in_max: 400,
          v_out: 12,
          i_out: 3,
          f_sw_khz: 80,
          d_max_target_pct: 34,
          eff_pct: 90,
          v_d: 0.55,
          x_idle_pct: 20,
          delta_vout_mv: 150,
          r_esr_mohm: 6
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
      if (raw.op_mode === 'qr') {
        if (!raw.f_sw_khz || raw.f_sw_khz === '100' || raw.f_sw_khz === '80') patch.f_sw_khz = '30';
        if (!raw.d_max_target_pct || raw.d_max_target_pct === '42' || raw.d_max_target_pct === '34') patch.d_max_target_pct = '31';
        if (!raw.eff_pct || raw.eff_pct === '92' || raw.eff_pct === '90') patch.eff_pct = '85';
      } else if (raw.op_mode === 'dcm') {
        if (!raw.f_sw_khz || raw.f_sw_khz === '100' || raw.f_sw_khz === '30') patch.f_sw_khz = '80';
        if (!raw.d_max_target_pct || raw.d_max_target_pct === '42' || raw.d_max_target_pct === '31') patch.d_max_target_pct = '34';
        if (!raw.eff_pct || raw.eff_pct === '92' || raw.eff_pct === '85') patch.eff_pct = '90';
      } else {
        if (!raw.f_sw_khz || raw.f_sw_khz === '80' || raw.f_sw_khz === '30') patch.f_sw_khz = '100';
        if (!raw.d_max_target_pct || raw.d_max_target_pct === '34' || raw.d_max_target_pct === '31') patch.d_max_target_pct = '42';
        if (!raw.eff_pct || raw.eff_pct === '90' || raw.eff_pct === '85') patch.eff_pct = '92';
      }
      return patch;
    },
    exampleValues: {
      op_mode: 'ccm',
      v_in_min: 360,
      v_in_nom: 390,
      v_in_max: 410,
      v_out: 24,
      i_out: 5,
      f_sw_khz: 100,
      d_max_target_pct: 42,
      eff_pct: 92,
      v_d: 0.55,
      l_pri_chosen_uH: 3900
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
      if (data?.TwoSwitchFlyback) {
        chips.push({ label: `Lpri: ${data.TwoSwitchFlyback.l_pri_chosen_uH.toFixed(0)} uH` });
        chips.push({ label: `VQ_clamp: ${data.TwoSwitchFlyback.v_q_clamp.toFixed(0)} V` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.TwoSwitchFlyback ? data.TwoSwitchFlyback.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      const m = (raw.op_mode || 'ccm').toUpperCase();
      return `Two-Switch ${m} Flyback ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    },
    draftSummaryText(raw) {
      const m = (raw.op_mode || 'ccm').toUpperCase();
      return `${m} 2-Sw ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V -> ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
