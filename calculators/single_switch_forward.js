/**
 * calculators/single_switch_forward.js - Calculator #07:
 * Single-Switch Forward Isolated Converter (Reset Winding Nd/D3, Diode & Sync SR Modes)
 * Covers <50% Duty Limit (when Np=Nd), 2*Vin + Vf Switch Stress, 3-Level Drain/Diode Waveforms
 * (t1 ON, td Demagnetization Reset, t2 Idle), Output LC & Transient Cap, Unipolar Core Sizing,
 * Current Sensing (Shunt / CT), Slope Compensation & Optocoupler Type-2 Compensation.
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function findStandardInductorSmall_uH(min_uH) {
    const stdVals = [0.47, 0.68, 1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 4.7, 5.6, 6.8, 8.2, 10, 12, 15, 18, 22, 27, 33, 47, 68, 82, 100, 120, 150, 180, 220, 330, 470, 680, 1000];
    for (const v of stdVals) {
      if (v >= min_uH * 0.98) return v;
    }
    return std.findStandardInductor_uH(min_uH);
  }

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

  function calculateControlLoop(ctx) {
    const {
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm,
      c_out_F, r_esr_mohm, opto_ctr = 1.5, opto_vf = 1.3,
      r_fb_top_kohm = 28.7, v_ref_comp = 1.25, r_pullup_kohm = 2.0,
      v_pullup = 5.0, v_opto_sup = 5.0, f_opto_pole_khz = 10.0, f_c_override_khz = 0.0
    } = ctx;

    const r_load = v_out / i_out;
    const r_esr = Math.max(1e-4, r_esr_mohm / 1000.0);
    // Current-mode control DC plant gain K = (N * N_cs * V_out) / (I_out * R_cs * 5)
    const k_gain = (nps * n_cs * v_out) / (i_out * Math.max(1e-3, r_cs_ohm) * 5.0);

    const w_p_filt = 1.0 / ((r_load + r_esr) * c_out_F);
    const f_p_filt_hz = w_p_filt / (2.0 * Math.PI);
    const w_z_esr = 1.0 / (r_esr * c_out_F);
    const f_z_esr_hz = w_z_esr / (2.0 * Math.PI);

    const f_opto_pole_hz = Math.max(1000.0, f_opto_pole_khz * 1000.0);
    // Optocoupler isolated Type-2 practical crossover kept below optocoupler pole to preserve >50 deg phase margin
    const f_c_rec_hz = Math.max(800.0, Math.min(f_sw / 20.0, f_opto_pole_hz * 0.6, f_z_esr_hz * 0.45));
    const f_c_hz = f_c_override_khz > 0 ? f_c_override_khz * 1000.0 : Number(f_c_rec_hz.toFixed(0));

    function evalPlant(fHz) {
      const w = 2.0 * Math.PI * fHz;
      const numRe = 1.0;
      const numIm = w * c_out_F * r_esr;
      const denRe = 1.0;
      const denIm = w * (r_load + r_esr) * c_out_F;
      const denSq = denRe * denRe + denIm * denIm;
      const gfRe = (numRe * denRe + numIm * denIm) / denSq;
      const gfIm = (numIm * denRe - numRe * denIm) / denSq;
      const mag = k_gain * Math.hypot(gfRe, gfIm);
      const phaseDeg = (Math.atan2(gfIm, gfRe) * 180.0) / Math.PI;
      return { mag, magDb: 20.0 * Math.log10(Math.max(1e-6, mag)), phaseDeg };
    }

    const r_pullup_ohm = r_pullup_kohm * 1000.0;
    const plFc = evalPlant(f_c_hz);

    const f_zero_hz = Math.max(50.0, Math.min(f_p_filt_hz, f_c_hz / 4.0));
    const f_pole_hz = Math.max(f_c_hz * 3.0, Math.min(f_z_esr_hz, f_sw * 0.5));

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
      const numMag = Math.hypot(1.0, w * r_fb_ohm * czF);
      const denMag = Math.hypot(1.0, w * r_fb_ohm * cpF);
      const eaMag = (1.0 / (w * r_top_ohm * czF)) * (numMag / denMag);
      const eaPhase = -90.0 + (Math.atan(w * r_fb_ohm * czF) - Math.atan(w * r_fb_ohm * cpF)) * (180.0 / Math.PI);
      const optoMag = g_opto_dc / Math.hypot(1.0, fHz / f_opto_pole_hz);
      const optoPhase = -Math.atan(fHz / f_opto_pole_hz) * (180.0 / Math.PI);
      return {
        compMag: eaMag * optoMag,
        compDb: 20.0 * Math.log10(Math.max(1e-6, eaMag * optoMag)),
        compPhaseDeg: eaPhase + optoPhase + 180.0
      };
    };

    const fMinBode = Math.max(20.0, Math.min(100.0, f_zero_hz / 5.0));
    const fMaxBode = Math.max(fMinBode * 100.0, f_sw * 1.5);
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
      f_opto_pole_hz,
      f_c_hz,
      f_zero_hz,
      f_pole_hz,
      gain_fc_db: plFc.magDb,
      phase_margin_deg,
      r_top_kohm: r_fb_top_kohm,
      r_bot_kohm,
      r_opto_ohm,
      r_pullup_kohm,
      g_opto_db: 20.0 * Math.log10(Math.max(1e-4, g_opto_dc)),
      r_fb_kohm,
      c_zero_nF,
      c_pole_pF,
      bodeCurve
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
      throw new Error('Output voltage (V_out) and load current (I_out) must be greater than 0.');
    }
    if (!(inp.f_sw > 0) || !(inp.eff_est > 0 && inp.eff_est <= 1.0)) {
      throw new Error('Switching frequency and efficiency must be valid positive values.');
    }
    if (!(inp.n_pd > 0.25 && inp.n_pd <= 4.0)) {
      throw new Error('Reset winding turns ratio Np/Nd must be between 0.25 and 4.0.');
    }
    if (!(inp.k_ind_pct > 0)) {
      throw new Error('Output inductor ripple ratio (%) must be positive.');
    }

    const isSr = inp.rect_mode === 'sr';
    const isCt = inp.cs_mode === 'ct';
    const v_in_min = inp.v_in_min;
    const v_in_nom = inp.v_in_nom;
    const v_in_max = inp.v_in_max;
    const v_out = inp.v_out;
    const i_out = inp.i_out;
    const i_out_lim = inp.i_out_lim > i_out ? inp.i_out_lim : Number((i_out * 1.15).toFixed(2));
    const p_out = v_out * i_out;
    const f_sw = inp.f_sw;
    const eff = inp.eff_est;
    const n_pd = inp.n_pd; // Np / Nd (default 1.0 -> symmetric 1:1 demagnetizing winding)
    const v_d3_drop = inp.v_d3_drop;

    // Maximum volt-second core reset limit at Vin_min: D_reset_lim = 1 / (1 + Vin_min / ((Vin_min + V_d3) * (Np/Nd)))
    const d_reset_limit_min = 1.0 / (1.0 + v_in_min / ((v_in_min + v_d3_drop) * n_pd));
    const d_target = inp.d_max_target;
    if (d_target <= 0.10 || d_target >= d_reset_limit_min) {
      throw new Error(`Target D_max (${(d_target * 100).toFixed(1)}%) must stay strictly below core-reset ceiling ${(d_reset_limit_min * 100).toFixed(1)}% for Np/Nd=${n_pd.toFixed(2)}.`);
    }

    // 1. Turns Ratio Np/Ns & Operating Duty (SLVAFW4 Eq. 1: D = (V_out + V_sec_drop) * (Np/Ns) / Vin)
    const sr_r_eff_ohm = (inp.sr_rds_mohm / 1000.0) / Math.max(1, inp.sr_parallel);
    const v_sec_drop = isSr
      ? i_out * (sr_r_eff_ohm + inp.l_out_dcr_mohm / 1000.0)
      : inp.v_d_rect + i_out * (inp.l_out_dcr_mohm / 1000.0);
    const v_out_eff = v_out + v_sec_drop;

    const v_s_min_target = v_out_eff / d_target;
    const nps_ideal = v_in_min / v_s_min_target;
    const nps = inp.nps_override > 0
      ? inp.nps_override
      : (nps_ideal >= 2.0 ? Math.max(1.0, Math.floor(nps_ideal)) : Math.max(0.25, Math.floor(nps_ideal * 100) / 100));

    const calcDutyAtVin = vin => (v_out_eff * nps) / vin;
    const calcDemagAtVin = (vin, d) => d * (vin / ((vin + v_d3_drop) * n_pd));
    const d_max_op = calcDutyAtVin(v_in_min);
    const d_nom_op = calcDutyAtVin(v_in_nom);
    const d_min_op = calcDutyAtVin(v_in_max);

    const d_demag_vmin = calcDemagAtVin(v_in_min, d_max_op);
    const d_demag_vmax = calcDemagAtVin(v_in_max, d_min_op);
    const d_idle_vmin = 1.0 - d_max_op - d_demag_vmin;
    const d_idle_vmax = 1.0 - d_min_op - d_demag_vmax;
    const d_total_max = d_max_op + d_demag_vmin;

    if (d_total_max >= 0.98) {
      validation_flags.push({
        type: 'danger',
        title: 'Insufficient Core Reset Time (Transformer Saturation Risk)',
        message: `At Vin(min) = ${v_in_min} V, conduction D = ${(d_max_op * 100).toFixed(1)}% plus demagnetization t_d/Ts = ${(d_demag_vmin * 100).toFixed(1)}% hits ${(d_total_max * 100).toFixed(1)}% >= 98%. Lower Np/Ns or increase Np/Nd.`
      });
    } else if (d_max_op > d_reset_limit_min * 0.93) {
      validation_flags.push({
        type: 'warning',
        title: 'Narrow Core Reset Dead-Time Margin (< 7%)',
        message: `Operating D_max = ${(d_max_op * 100).toFixed(1)}% leaves only ${(d_idle_vmin * 100).toFixed(1)}% idle margin before incomplete reset at ${v_in_min} V.`
      });
    }

    // 2. Output Inductor L1 & CCM Ripple / RMS Current
    const k_ind = inp.k_ind_pct / 100.0;
    const l_out_min_H = (v_out / (k_ind * i_out * f_sw)) * (1.0 - d_min_op);
    const l_out_rec_uH = findStandardInductorSmall_uH(l_out_min_H * 1e6);
    const l_out_chosen_uH = inp.l_out_chosen_uH > 0 ? inp.l_out_chosen_uH : l_out_rec_uH;
    const l_out_H = l_out_chosen_uH * 1e-6;

    const delta_i_lo_max = (v_out / (l_out_H * f_sw)) * (1.0 - d_min_op);
    const delta_i_lo_min = (v_out / (l_out_H * f_sw)) * (1.0 - d_max_op);
    const i_lo_pk = i_out + delta_i_lo_max / 2.0;
    const i_lo_pk_lim = i_out_lim + delta_i_lo_max / 2.0;
    const i_lo_val = Math.max(0.0, i_out - delta_i_lo_max / 2.0);
    const i_lo_val_vmin = Math.max(0.0, i_out - delta_i_lo_min / 2.0);
    const i_lo_pk_vmin = i_out + delta_i_lo_min / 2.0;
    const i_lo_rms = Math.sqrt(i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0);
    const p_lout_cu = i_lo_rms * i_lo_rms * (inp.l_out_dcr_mohm / 1000.0);

    if (delta_i_lo_max > i_out * 0.65) {
      validation_flags.push({
        type: 'warning',
        title: 'High Output Inductor Ripple Current (> 65% I_out)',
        message: `Peak-to-peak inductor ripple dI_L1 = ${delta_i_lo_max.toFixed(2)} A (${((delta_i_lo_max / i_out) * 100).toFixed(0)}% of I_out). Increase L1 above ${(l_out_min_H * 1e6).toFixed(2)} uH.`
      });
    }

    // 3. Output Capacitor (Ripple, ESR & Load-Step Overshoot)
    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(4));
    const c_out_rip_F = delta_i_lo_max / (8.0 * f_sw * delta_v_out);
    const esr_out_max_mohm = (delta_v_out / Math.max(0.05, delta_i_lo_max)) * 1000.0;

    const delta_i_step = inp.delta_i_step > 0 ? inp.delta_i_step : i_out * 0.5;
    const delta_v_os = inp.delta_v_os > 0 ? inp.delta_v_os : v_out * 0.03;
    const v_os_pk = v_out + delta_v_os;
    const c_out_tran_F = (l_out_H * delta_i_step * delta_i_step) / (v_os_pk * v_os_pk - v_out * v_out);
    const c_out_min_F = Math.max(c_out_rip_F, c_out_tran_F);
    const c_out_std_uF = std.findStandardCap_uF(c_out_min_F * 1e6);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_std_uF;
    const i_cout_rms = delta_i_lo_max / Math.sqrt(12.0);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.5);

    if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < c_out_rip_F * 1e6 * 0.98) {
      validation_flags.push({
        type: 'warning',
        title: 'Selected Output Capacitance Below Ripple Minimum',
        message: `Selected C_o (${inp.c_out_chosen_uF} uF) < capacitive ripple floor ${(c_out_rip_F * 1e6).toFixed(1)} uF for ${(delta_v_out * 1000).toFixed(1)} mVpp.`
      });
    }
    if (inp.r_esr_mohm > esr_out_max_mohm * 1.15) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Capacitor ESR Exceeds Ripple Budget',
        message: `Assumed C_o ESR (${inp.r_esr_mohm.toFixed(1)} mOhm) yields ${(delta_i_lo_max * inp.r_esr_mohm).toFixed(1)} mVpp > ${(delta_v_out * 1000).toFixed(1)} mVpp budget (need <= ${esr_out_max_mohm.toFixed(1)} mOhm).`
      });
    }

    // 4. Primary & Secondary Switch / Diode Voltage Stress (SLVAFW4 Eqs. 2-4 & Poster)
    // Q1 off-stress during demagnetization t_d: V_Q1 = Vin + (Vin + V_d3) * (Np/Nd) [= 2*Vin + Vf for Np=Nd]
    const stressCurve = [];
    const sweepMin = v_in_max - v_in_min < 1.0 ? v_in_min * 0.85 : v_in_min;
    const sweepMax = v_in_max - v_in_min < 1.0 ? v_in_max * 1.15 : v_in_max;
    for (let i = 0; i <= 50; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / 50;
      const d = calcDutyAtVin(vin);
      const dd = calcDemagAtVin(vin, d);
      const v_pri_rst = (vin + v_d3_drop) * n_pd;
      const v_q1_pk = vin + v_pri_rst;
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((d * 100.0).toFixed(2)),
        d_tot_pct: Number(((d + dd) * 100.0).toFixed(2)),
        v_q1_pk: Number(v_q1_pk.toFixed(2)),
        v_pri_rst: Number(v_pri_rst.toFixed(2))
      });
    }

    const v_q1_max = v_in_max + (v_in_max + v_d3_drop) * n_pd;
    const v_d3_piv = v_in_max * (1.0 + 1.0 / n_pd);
    const v_sec_drop_ref = isSr ? 0.0 : inp.v_d_rect;
    // Secondary forward rectifier D1 blocks reset voltage during t_d: ((Vin + Vf) * (Np/Nd) / N) - Vf
    const v_d1_piv = Math.max(0.0, ((v_in_max + v_d3_drop) * n_pd) / nps - v_sec_drop_ref);
    // Secondary freewheel diode D2 blocks forward voltage during t1: (Vin / N) - Vf
    const v_d2_piv = Math.max(0.0, (v_in_max / nps) - v_sec_drop_ref);
    const v_sec_piv = Math.max(v_d1_piv, v_d2_piv);

    const v_fet_rec = std.findStandardVoltageRating(v_q1_max, inp.margin_v_fet);
    const v_d3_rec = std.findStandardVoltageRating(v_d3_piv, inp.margin_v_fet);
    const v_sec_rec = std.findStandardVoltageRating(v_sec_piv, inp.margin_v_sec);

    if (v_q1_max > 650.0) {
      validation_flags.push({
        type: 'warning',
        title: 'High Single-Switch MOSFET Stress (> 650 V)',
        message: `Peak reset voltage reaches ${v_q1_max.toFixed(0)} V (= Vin + (Vin+Vd3)*Np/Nd). For high-voltage DC buses consider a two-switch forward topology.`
      });
    }

    // 5. Magnetizing Inductance (Unipolar Reset 0 -> +I_mag_pk) & Core Magnetics Sizing
    const i_pri_reflected_avg = i_out / nps;
    const l_mag_auto_uH = std.findStandardInductor_uH(((v_in_min * d_max_op) / (f_sw * Math.max(0.15, 0.15 * i_pri_reflected_avg))) * 1e6);
    const l_mag_uH = inp.l_mag_uH > 0 ? inp.l_mag_uH : l_mag_auto_uH;
    const l_mag_H = l_mag_uH * 1e-6;

    // Note: in volt-second balance Vin * D = const * f_sw -> unipolar magnetizing swing is ~line-invariant
    const i_mag_pk = (v_in_min * d_max_op) / (f_sw * l_mag_H);
    const i_d3_pk = i_mag_pk * n_pd;
    const i_d3_rms = i_d3_pk * Math.sqrt(Math.max(0.01, d_demag_vmin) / 3.0);
    const i_d3_avg = 0.5 * i_d3_pk * d_demag_vmin;

    const i_pri_start_vmin = i_lo_val_vmin / nps; // I_mag starts at 0 A each cycle
    const i_pri_pk_vmin = (i_lo_pk_vmin / nps) + i_mag_pk;
    const i_pri_pk = ((i_out + delta_i_lo_max / 2.0) / nps) + i_mag_pk;
    const i_pri_cl_pk = ((i_out_lim + delta_i_lo_max / 2.0) / nps) + i_mag_pk;

    const i_pri_mid = (i_out / nps) + 0.5 * i_mag_pk;
    const d_slope_pri_on = (delta_i_lo_min / nps) + i_mag_pk;
    const i_q1_rms = Math.sqrt(d_max_op * (i_pri_mid * i_pri_mid + (d_slope_pri_on * d_slope_pri_on) / 12.0));
    const i_qf_rms = Math.sqrt(d_max_op * (i_out * i_out + (delta_i_lo_min * delta_i_lo_min) / 12.0));
    const i_qr_rms = Math.sqrt((1.0 - d_min_op) * (i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0));

    const mag = suite.designMagnetics({
      l_m_H: l_mag_H,
      i_rms_tot: i_q1_rms + i_qf_rms / nps + i_d3_rms / n_pd,
      i_pri_rms: i_q1_rms,
      i_sec_rms: i_qf_rms,
      ns_np: 1.0 / nps,
      i_pk: Math.max(i_mag_pk, i_pri_pk * 0.45),
      f_sw,
      b_max_T: inp.b_max_T > 0 ? inp.b_max_T : 0.25,
      ae_mm2_override: inp.core_ae_mm2,
      ve_mm3_override: inp.core_ve_mm3,
      k_u_override: inp.k_u
    });
    const r_dc_pri_ohm = inp.r_dc_pri_mohm > 0 ? inp.r_dc_pri_mohm / 1000.0 : mag.r_dc_pri_mohm / 1000.0;
    const r_dc_sec_ohm = inp.r_dc_sec_mohm > 0 ? inp.r_dc_sec_mohm / 1000.0 : mag.r_dc_sec_mohm / 1000.0;
    const p_xfmr_cu = i_q1_rms * i_q1_rms * r_dc_pri_ohm + i_qf_rms * i_qf_rms * r_dc_sec_ohm + i_d3_rms * i_d3_rms * (r_dc_pri_ohm * 2.0);
    // Unipolar flux excursion delta_B = (Vin * D) / (N_pri * A_e * f_sw)
    const b_ac_T = Math.max(0.01, (v_in_nom * d_nom_op) / (2.0 * Math.max(1, mag.n_pri) * (mag.core.ae_mm2 * 1e-6) * f_sw));
    const p_core_est_W = 0.045 * Math.pow(f_sw / 100e3, 1.45) * Math.pow(b_ac_T / 0.1, 2.5) * (mag.core.ve_mm3 / 1000.0);
    const p_xfmr_core = inp.xfmr_p_core_W > 0 ? inp.xfmr_p_core_W : p_core_est_W;
    const p_xfmr_tot = p_xfmr_cu + p_xfmr_core;
    if (b_ac_T > 0.28 || mag.b_pk_mT > 320) {
      validation_flags.push({
        type: 'warning',
        title: 'Transformer Core Flux Saturation Margin Tight',
        message: `Flux swing dB = ${b_ac_T.toFixed(3)} T (B_pk = ${mag.b_pk_mT} mT) with Ae = ${mag.core.ae_mm2} mm^2 exceeds 0.28 T ferrite limit.`
      });
    }

    // 6. Primary Switch (Q1), Reset Diode (D3), Leakage Snubber & Secondary Rectifier Losses
    // Single-switch forward is hard-switched across Vin(min) at turn-on and Vin(min)+Vrst at turn-off (at peak current line condition)
    const p_q1_cond = i_q1_rms * i_q1_rms * (inp.q1_rds_mohm / 1000.0);
    const v_q1_vmin_pk = v_in_min + (v_in_min + v_d3_drop) * n_pd;
    const t_sw_q1_s = (0.45 * inp.q1_qg_nC * 1e-9) / Math.max(0.2, inp.i_drv_A); // Q_sw ~ 45% of Q_g total
    const p_q1_sw = 0.5 * v_q1_vmin_pk * i_pri_pk_vmin * t_sw_q1_s * f_sw +
      0.5 * v_in_min * i_pri_start_vmin * t_sw_q1_s * f_sw +
      0.5 * (inp.q1_coss_pF * 1e-12) * Math.pow(v_in_min, 2) * f_sw;
    const p_drv_pri = (inp.q1_qg_nC * 1e-9) * 12.0 * f_sw;
    const p_d3_reset = i_d3_avg * v_d3_drop;
    // Uncoupled Np-Nd leakage inductance spike loss (remaining primary-to-secondary leakage is recovered via D3)
    const l_lkg_H = inp.l_lkg_nH * 1e-9;
    const p_leak_loss = 0.5 * (l_lkg_H * 0.35) * i_pri_pk_vmin * i_pri_pk_vmin * f_sw;

    let p_rect_tot = 0.0;
    let p_rect_noncond = 0.0;
    let p_qf_single = 0.0;
    let p_qr_single = 0.0;
    let n_qf_rec = 1;
    let n_qr_rec = 1;
    if (isSr) {
      const nPar = Math.max(1, inp.sr_parallel);
      const t_r_qf = ((inp.sr_qg_nC * 1e-9) * 3.0) / 10.0;
      const p_sw_qf_total = v_d1_piv * i_lo_val_vmin * t_r_qf * f_sw * 0.5;
      const p_bd_qf_total = 1.0 * i_qf_rms * f_sw * 40e-9;
      const p_bd_qr_total = 1.0 * i_qr_rms * f_sw * 60e-9;
      const p_drv_sr = 2.0 * (inp.sr_qg_nC * 1e-9) * nPar * 10.0 * f_sw;

      p_qf_single = (p_sw_qf_total + p_bd_qf_total + p_drv_sr * 0.5) / nPar + Math.pow(i_qf_rms / nPar, 2) * (inp.sr_rds_mohm / 1000.0);
      p_qr_single = (p_bd_qr_total + p_drv_sr * 0.5) / nPar + Math.pow(i_qr_rms / nPar, 2) * (inp.sr_rds_mohm / 1000.0);

      const calcQfPerFet = k => (p_sw_qf_total + p_bd_qf_total) / k + Math.pow(i_qf_rms / k, 2) * (inp.sr_rds_mohm / 1000.0) + (inp.sr_qg_nC * 1e-9) * 10.0 * f_sw;
      const calcQrPerFet = k => p_bd_qr_total / k + Math.pow(i_qr_rms / k, 2) * (inp.sr_rds_mohm / 1000.0) + (inp.sr_qg_nC * 1e-9) * 10.0 * f_sw;
      while (n_qf_rec < 8 && calcQfPerFet(n_qf_rec) > inp.sr_p_lim_W) n_qf_rec += 1;
      while (n_qr_rec < 8 && calcQrPerFet(n_qr_rec) > inp.sr_p_lim_W) n_qr_rec += 1;

      p_rect_noncond = p_sw_qf_total + p_bd_qf_total + p_bd_qr_total + p_drv_sr;
      p_rect_tot = (p_qf_single + p_qr_single) * nPar;
    } else {
      // D1 conducts during D (I_out * D), D2 conducts during 1 - D (I_out * (1 - D)) -> total I_out * V_f
      p_rect_tot = i_out * inp.v_d_rect;
    }

    // 7. Current Sensing (Shunt or CT) & Slope Compensation
    const n_cs = isCt ? Math.max(10, inp.n_cs) : 1;
    const i_cs_cl_pk = i_pri_cl_pk / n_cs;
    const r_cs_max_ohm = inp.v_cs_limit / Math.max(1e-3, i_cs_cl_pk);
    const r_cs_used_ohm = inp.r_cs_mohm > 0
      ? inp.r_cs_mohm / 1000.0
      : (isCt ? Number((r_cs_max_ohm * 0.96).toFixed(2)) : findStandardSenseMohm(r_cs_max_ohm * 1000.0 * 0.90) / 1000.0);
    const p_rcs = Math.pow(i_q1_rms / n_cs, 2) * r_cs_used_ohm;
    const p_tcs_tot = isCt
      ? p_rcs + Math.pow(i_q1_rms, 2) * 0.006 + Math.pow(i_q1_rms / n_cs, 2) * 5.5 + 0.6 * (i_q1_rms / n_cs)
      : p_rcs;
    const r_reset_ct_ohm = isCt
      ? ((inp.v_cs_limit + 0.6) * d_max_op * n_cs) / Math.max(0.05, d_demag_vmin * i_mag_pk)
      : 0.0;

    // Down-slope referred to CS pin for optional subharmonic damping near D=0.45-0.5
    const dv_l_down_V_us = (v_out * r_cs_used_ohm) / (nps * (l_out_H * 1e6) * n_cs);
    const dv_l_up_V_us = Math.max(0.0, ((v_in_min / nps - v_out) * r_cs_used_ohm) / (nps * (l_out_H * 1e6) * n_cs));
    const v_slope_needed_V = (d_max_op / (f_sw * 1e-6)) * inp.slope_m * Math.max(dv_l_up_V_us, dv_l_down_V_us * 0.5);

    // 8. Input Capacitor (Pulsed Forward ON Current + Unipolar Demagnetization Recovery into Vin)
    const i_in_dc = p_out / (eff * v_in_min);
    const delta_v_in = Math.max(0.1, v_in_min * (inp.delta_vin_pct / 100.0));
    const integ_on = (Math.pow(i_in_dc - i_pri_mid, 2) + (d_slope_pri_on * d_slope_pri_on) / 12.0) * d_max_op;
    const integ_demag = (Math.pow(i_in_dc + 0.5 * i_d3_pk, 2) + (i_d3_pk * i_d3_pk) / 12.0) * d_demag_vmin;
    const integ_idle = (i_in_dc * i_in_dc) * Math.max(0.0, d_idle_vmin);
    const i_cin_rms = Math.sqrt(integ_on + integ_demag + integ_idle);
    const q_in_on = Math.max(1e-8, Math.abs(i_pri_mid - i_in_dc) * (d_max_op / f_sw));
    const c_in_min_F = q_in_on / delta_v_in;
    const c_in_rec_uF = Math.max(2.2, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const esr_in_max_mohm = (delta_v_in / Math.max(0.1, i_pri_pk)) * 1000.0;
    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);

    // 9. Total Loss & Load Efficiency Sweep (@ Vin_nom)
    const p_loss_full = p_lout_cu + p_rect_tot + p_xfmr_tot + p_q1_cond + p_q1_sw + p_d3_reset + p_leak_loss + p_drv_pri + p_tcs_tot;
    const eff_calc = p_out / (p_out + p_loss_full);

    const lossCurve = [];
    const srParCount = Math.max(1, inp.sr_parallel);
    const delta_i_lo_nom = (v_out / (l_out_H * f_sw)) * (1.0 - d_nom_op);
    const d_slope_nom_on = (delta_i_lo_nom / nps) + i_mag_pk;
    const v_q1_nom_pk = v_in_nom + (v_in_nom + v_d3_drop) * n_pd;
    const p_coss_nom = 0.5 * (inp.q1_coss_pF * 1e-12) * v_in_nom * v_in_nom * f_sw;
    for (let i = 1; i <= 20; i++) {
      const frac = i / 20;
      const i_ld = Math.max(0.15, i_out * frac);
      const p_ld = v_out * i_ld;
      const l_cu = (i_ld * i_ld + (delta_i_lo_nom * delta_i_lo_nom) / 12.0) * (inp.l_out_dcr_mohm / 1000.0);
      const pri_mid = (i_ld / nps) + 0.5 * i_mag_pk;
      const q1_rms = Math.sqrt(d_nom_op * (pri_mid * pri_mid + (d_slope_nom_on * d_slope_nom_on) / 12.0));
      const p_q1_sw_ld = 0.5 * v_q1_nom_pk * ((i_ld / nps) + i_mag_pk) * t_sw_q1_s * f_sw + p_coss_nom;
      const q1_tot = q1_rms * q1_rms * (inp.q1_rds_mohm / 1000.0) + p_q1_sw_ld;
      const sr_l = isSr
        ? (i_ld * i_ld + (delta_i_lo_nom * delta_i_lo_nom) / 12.0) * ((inp.sr_rds_mohm / 1000.0) / srParCount) + p_rect_noncond * frac
        : i_ld * inp.v_d_rect;
      const xf_l = p_xfmr_core + q1_rms * q1_rms * r_dc_pri_ohm + (i_ld * i_ld * d_nom_op) * r_dc_sec_ohm + i_d3_rms * i_d3_rms * (r_dc_pri_ohm * 2.0);
      const cs_l = isCt
        ? Math.pow(q1_rms / n_cs, 2) * (r_cs_used_ohm + 5.5) + q1_rms * q1_rms * 0.006 + 0.6 * (q1_rms / n_cs)
        : q1_rms * q1_rms * r_cs_used_ohm;
      const p_tot = l_cu + q1_tot + sr_l + xf_l + p_d3_reset + p_leak_loss * (frac * frac) + p_drv_pri + cs_l;
      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    // 10. Optocoupler + Type-2 Control Loop
    const comp = calculateControlLoop({
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm: r_cs_used_ohm,
      c_out_F: c_out_rec_uF * 1e-6, r_esr_mohm: inp.r_esr_mohm,
      opto_ctr: inp.opto_ctr, r_fb_top_kohm: inp.r_top_kohm,
      f_opto_pole_khz: inp.f_opto_pole_khz, f_c_override_khz: inp.f_c_comp_khz
    });

    if (comp.phase_margin_deg < 42.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Low Loop Phase Margin (< 42 deg)',
        message: `Estimated phase margin is ${comp.phase_margin_deg.toFixed(1)} deg at f_c=${(comp.f_c_hz / 1000).toFixed(1)} kHz. Reduce f_c or verify optocoupler pole frequency.`
      });
    }

    const bom = [
      {
        stage: 'Transformer',
        component: `Forward Power XFMR T1 (Np:Ns:Nd = ${nps.toFixed(2)}:1:${(nps / n_pd).toFixed(2)})`,
        calculated_stress: `L_mag = ${l_mag_uH.toFixed(1)} uH, I_pk = ${i_pri_pk.toFixed(2)} A, V_rst = ${((v_in_max + v_d3_drop) * n_pd).toFixed(1)} V`,
        recommended_part: `${mag.core.name} (${mag.n_pri}:${mag.n_sec}:${Math.max(1, Math.round(mag.n_pri / n_pd))}T, I_sat >= ${Math.ceil(i_pri_cl_pk * 1.25)} A)`,
        notes: `Reset via tertiary winding Nd & D3; copper + core loss = ${p_xfmr_tot.toFixed(2)} W`
      },
      {
        stage: 'Primary',
        component: 'Main Switching MOSFET (Q1)',
        calculated_stress: `V_Q1(pk) = ${v_q1_max.toFixed(1)} V, I_rms = ${i_q1_rms.toFixed(2)} A, I_pk = ${i_pri_pk.toFixed(2)} A`,
        recommended_part: `N-Ch MOSFET (V_ds >= ${v_fet_rec} V, R_ds <= ${inp.q1_rds_mohm} mOhm)`,
        notes: `Off-state plateaus at Vin + (Vin+Vd3)*Np/Nd during demag t_d, then Vin during idle t2`
      },
      {
        stage: 'Primary',
        component: 'Demagnetizing Reset Diode (D3)',
        calculated_stress: `V_RRM >= ${v_d3_piv.toFixed(1)} V, I_pk = ${i_d3_pk.toFixed(2)} A, I_avg = ${(i_d3_avg * 1000).toFixed(0)} mA`,
        recommended_part: `Ultrafast / SiC Diode (V_rrm >= ${v_d3_rec} V, I_f >= ${Math.max(1, Math.ceil(i_d3_pk * 1.5))} A)`,
        notes: 'Returns magnetizing energy to +Vin bus during demagnetization interval t_d'
      },
      {
        stage: 'Secondary',
        component: isSr ? 'Sync Rectifier MOSFETs (Q_F & Q_R)' : 'Forward & Freewheel Diodes (D1, D2)',
        calculated_stress: `V_D1/QF = ${v_d1_piv.toFixed(1)} V, V_D2/QR = ${v_d2_piv.toFixed(1)} V, I_rms(F/R) = ${i_qf_rms.toFixed(1)}/${i_qr_rms.toFixed(1)} A`,
        recommended_part: isSr
          ? `${n_qf_rec}x Q_F + ${n_qr_rec}x Q_R N-Ch (V_ds >= ${v_sec_rec} V, <= ${inp.sr_rds_mohm} mOhm)`
          : `2x Schottky Rectifier (V_rrm >= ${v_sec_rec} V, I_f >= ${Math.ceil(i_out * 1.5)} A)`,
        notes: isSr ? `Estimated SR total loss = ${p_rect_tot.toFixed(2)} W` : `Estimated diode loss = ${p_rect_tot.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Inductor (L1)',
        calculated_stress: `L >= ${(l_out_min_H * 1e6).toFixed(2)} uH, dI = ${delta_i_lo_max.toFixed(2)} A, I_pk(lim) = ${i_lo_pk_lim.toFixed(1)} A`,
        recommended_part: `${l_out_chosen_uH.toFixed(2)} uH Power Inductor (I_rms >= ${Math.ceil(i_lo_rms)} A, I_sat >= ${Math.ceil(i_lo_pk_lim * 1.15)} A)`,
        notes: `Continuous output current; DCR loss = ${p_lout_cu.toFixed(2)} W @ ${inp.l_out_dcr_mohm} mOhm`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Capacitor Bank (C_o)',
        calculated_stress: `C >= ${(c_out_min_F * 1e6).toFixed(0)} uF (Tran ${(c_out_tran_F * 1e6).toFixed(0)} uF), ESR <= ${esr_out_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${c_out_rec_uF} uF / ${v_cout_rating} V Low-ESR Bank`,
        notes: `Sized for ${delta_i_step.toFixed(1)} A step <= ${(delta_v_os * 1000).toFixed(0)} mV overshoot`
      },
      {
        stage: 'Primary',
        component: isCt ? `Current Sense XFMR (${n_cs}:1) + Burden R_cs` : 'Current Sense Shunt (R_cs)',
        calculated_stress: `I_pri(CL) = ${i_pri_cl_pk.toFixed(2)} A -> R_cs = ${(r_cs_used_ohm * (isCt ? 1 : 1000)).toFixed(isCt ? 2 : 0)} ${isCt ? 'Ohm' : 'mOhm'}, Loss = ${(p_tcs_tot * 1000).toFixed(0)} mW`,
        recommended_part: isCt
          ? `${n_cs}:1 CS XFMR + ${r_cs_used_ohm.toFixed(2)} Ohm burden + ${r_reset_ct_ohm.toFixed(0)} Ohm reset`
          : `${(r_cs_used_ohm * 1000).toFixed(0)} mOhm Low-ESL Shunt (>= ${Math.max(0.5, Number((p_tcs_tot * 2).toFixed(1)))} W)`,
        notes: `Peak threshold ${inp.v_cs_limit} V; down-slope dV_L/dt = ${(dv_l_down_V_us * 1000).toFixed(1)} mV/us`
      },
      {
        stage: 'Primary',
        component: 'Input Filter Capacitor Bank (C_i)',
        calculated_stress: `C >= ${(c_in_min_F * 1e6).toFixed(2)} uF, I_Ci(rms) = ${i_cin_rms.toFixed(2)} A, ESR <= ${esr_in_max_mohm.toFixed(0)} mOhm`,
        recommended_part: `${c_in_rec_uF} uF / ${v_cin_rating} V Low-ESR Input Capacitor Bank`,
        notes: 'High input di/dt from pulsed forward primary current; add EMI LC stage before source'
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      SingleSwitchForward: {
        isSr,
        isCt,
        v_in_min,
        v_in_nom,
        v_in_max,
        v_out,
        i_out,
        i_out_lim,
        p_out,
        f_sw,
        n_pd,
        v_d3_drop,
        d_reset_limit_min,
        v_sec_drop,
        nps_ideal,
        nps,
        d_min_op,
        d_nom_op,
        d_max_op,
        d_demag_vmin,
        d_demag_vmax,
        d_idle_vmin,
        d_idle_vmax,
        d_total_max,
        l_out_min_uH: l_out_min_H * 1e6,
        l_out_chosen_uH,
        delta_i_lo_max,
        delta_i_lo_min,
        i_lo_pk,
        i_lo_pk_lim,
        i_lo_val,
        i_lo_val_vmin,
        i_lo_pk_vmin,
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
        v_d3_piv,
        v_d1_piv,
        v_d2_piv,
        v_sec_piv,
        v_fet_rec,
        v_d3_rec,
        v_sec_rec,
        l_mag_uH,
        i_mag_pk,
        i_d3_pk,
        i_d3_rms,
        i_d3_avg,
        i_pri_start_vmin,
        i_pri_pk_vmin,
        i_pri_pk,
        i_pri_cl_pk,
        i_q1_rms,
        i_qf_rms,
        i_qr_rms,
        mag,
        r_dc_pri_ohm,
        r_dc_sec_ohm,
        p_xfmr_cu,
        p_xfmr_core,
        p_xfmr_tot,
        p_q1_cond,
        p_q1_sw,
        p_d3_reset,
        p_leak_loss,
        p_drv_pri,
        p_rect_tot,
        p_qf_single,
        p_qr_single,
        n_qf_rec,
        n_qr_rec,
        n_cs,
        r_cs_max_ohm,
        r_cs_used_ohm,
        r_reset_ct_ohm,
        p_rcs,
        p_tcs_tot,
        dv_l_up_V_us,
        dv_l_down_V_us,
        v_slope_needed_V,
        i_in_dc,
        i_cin_rms,
        c_in_min_uF: c_in_min_F * 1e6,
        c_in_rec_uF,
        esr_in_max_mohm,
        v_cin_rating,
        p_loss_full,
        eff_calc,
        comp,
        stressCurve,
        lossCurve,
        waveform: {
          isSr,
          vin_min: v_in_min,
          v_in_max,
          v_out,
          nps,
          n_pd,
          v_d3_drop,
          d: d_max_op,
          d_demag_vmin,
          d_vmax: d_min_op,
          d_demag_vmax,
          v_q1_max,
          v_d1_vmax: v_d1_piv,
          v_d2_vmax: v_d2_piv,
          i_in_dc,
          i_pri_start: i_pri_start_vmin,
          i_pri_pk: i_pri_pk_vmin,
          i_d3_pk,
          i_lo_val: i_lo_val_vmin,
          i_lo_pk: i_lo_pk_vmin
        }
      },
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

    const rect_mode = raw.rect_mode === 'sr' ? 'sr' : 'diode';
    const cs_mode = raw.cs_mode === 'ct' ? 'ct' : 'shunt';
    const v_in_nom = numOr(raw.v_in_nom, Number(((v_in_min + v_in_max) / 2.0).toFixed(1)));
    const i_out_lim = numOr(raw.i_out_lim, 0.0);
    const f_sw_khz = numOr(raw.f_sw_khz, rect_mode === 'sr' ? 250.0 : 200.0);
    const d_max_target_pct = numOr(raw.d_max_target_pct, 45.0);
    const eff_pct = numOr(raw.eff_pct, rect_mode === 'sr' ? 92.0 : 90.0);
    const n_pd = numOr(raw.n_pd, 1.0);
    const nps_override = numOr(raw.nps_override, 0.0);
    const k_ind_pct = numOr(raw.k_ind_pct, 20.0);
    const l_out_chosen_uH = numOr(raw.l_out_chosen_uH, 0.0);
    const l_mag_uH = numOr(raw.l_mag_uH, 0.0);
    const v_d_rect = numOr(raw.v_d_rect, 0.48);
    const v_d3_drop = numOr(raw.v_d3_drop, 0.7);
    const q1_rds_mohm = numOr(raw.q1_rds_mohm, 55.0);
    const q1_qg_nC = numOr(raw.q1_qg_nC, 30.0);
    const q1_coss_pF = numOr(raw.q1_coss_pF, 120.0);
    const i_drv_A = numOr(raw.i_drv_A, 1.5);
    const l_lkg_nH = numOr(raw.l_lkg_nH, 250.0);
    const margin_v_fet = numOr(raw.margin_v_fet, 1.35);
    const margin_v_sec = numOr(raw.margin_v_sec, 1.5);
    const sr_rds_mohm = numOr(raw.sr_rds_mohm, 4.0);
    const sr_qg_nC = numOr(raw.sr_qg_nC, 25.0);
    const sr_parallel = Math.max(1, Math.round(numOr(raw.sr_parallel, 2)));
    const sr_p_lim_W = numOr(raw.sr_p_lim_W, 1.25);
    const l_out_dcr_mohm = numOr(raw.l_out_dcr_mohm, 5.0);
    const delta_vout_pp = numOr(raw.delta_vout_mv, 0.0) / 1000.0;
    const r_esr_mohm = numOr(raw.r_esr_mohm, 10.0);
    const c_out_chosen_uF = numOr(raw.c_out_chosen_uF, 0.0);
    const delta_i_step = numOr(raw.delta_i_step, 0.0);
    const delta_v_os = numOr(raw.delta_v_os_mv, 0.0) / 1000.0;
    const delta_vin_pct = numOr(raw.delta_vin_pct, 5.0);
    const n_cs = numOr(raw.n_cs, 100.0);
    const v_cs_limit = numOr(raw.v_cs_limit, 0.5);
    const r_cs_mohm = numOr(raw.r_cs_mohm, 0.0);
    const slope_m = numOr(raw.slope_m, 0.5);
    const r_dc_pri_mohm = numOr(raw.r_dc_pri_mohm, 0.0);
    const r_dc_sec_mohm = numOr(raw.r_dc_sec_mohm, 0.0);
    const xfmr_p_core_W = numOr(raw.xfmr_p_core_W, 0.0);
    const opto_ctr = numOr(raw.opto_ctr, 1.5);
    const r_top_kohm = numOr(raw.r_top_kohm, 28.7);
    const f_opto_pole_khz = numOr(raw.f_opto_pole_khz, 10.0);
    const f_c_comp_khz = numOr(raw.f_c_comp_khz, 0.0);

    return {
      rect_mode,
      cs_mode,
      v_in_min,
      v_in_nom,
      v_in_max,
      v_out,
      i_out,
      i_out_lim,
      f_sw: f_sw_khz * 1000.0,
      d_max_target: d_max_target_pct / 100.0,
      eff_est: eff_pct / 100.0,
      n_pd,
      nps_override,
      k_ind_pct,
      l_out_chosen_uH,
      l_mag_uH,
      v_d_rect,
      v_d3_drop,
      q1_rds_mohm,
      q1_qg_nC,
      q1_coss_pF,
      i_drv_A,
      l_lkg_nH,
      margin_v_fet,
      margin_v_sec,
      sr_rds_mohm,
      sr_qg_nC,
      sr_parallel,
      sr_p_lim_W,
      l_out_dcr_mohm,
      delta_vout_pp,
      r_esr_mohm,
      c_out_chosen_uF,
      delta_i_step,
      delta_v_os,
      delta_vin_pct,
      n_cs,
      v_cs_limit,
      r_cs_mohm,
      slope_m,
      r_dc_pri_mohm,
      r_dc_sec_mohm,
      xfmr_p_core_W,
      opto_ctr,
      r_top_kohm,
      f_opto_pole_khz,
      core_ae_mm2: numOr(raw.core_ae_mm2, 0.0),
      core_ve_mm3: numOr(raw.core_ve_mm3, 0.0),
      b_max_T: numOr(raw.b_max_T, 0.0),
      k_u: numOr(raw.k_u, 0.0),
      f_c_comp_khz
    };
  }

  function formatViewModel(data) {
    const sf = data.SingleSwitchForward;
    const bom = data.BOM;
    const inp = data.inputs;

    const okBanner = {
      type: 'ok',
      title: `Single-Switch Forward (${sf.isSr ? 'Sync SR' : 'Diode'}) Verified`,
      message: `Np/Ns = ${sf.nps.toFixed(2)}:1, Np/Nd = ${sf.n_pd.toFixed(2)}, D = ${(sf.d_min_op * 100).toFixed(1)}%-${(sf.d_max_op * 100).toFixed(1)}% (reset td = ${(sf.d_demag_vmin * 100).toFixed(1)}%), V_Q1(pk) = ${sf.v_q1_max.toFixed(1)} V (Rec >= ${sf.v_fet_rec} V), L1 = ${sf.l_out_chosen_uH.toFixed(2)} uH, C_o = ${sf.c_out_rec_uF} uF.`
    };

    const metrics = [
      {
        title: 'XFMR & Reset Timing',
        value: `${sf.nps.toFixed(2)} : 1`,
        unit: `${(sf.d_min_op * 100).toFixed(1)}-${(sf.d_max_op * 100).toFixed(1)}%`,
        subtext: `Demag t_d = ${(sf.d_demag_vmin * 100).toFixed(1)}% | Idle ${(sf.d_idle_vmin * 100).toFixed(1)}% Ts`
      },
      {
        title: 'Q1 Switch & D3 Reset Stress',
        value: `${sf.v_q1_max.toFixed(1)} V`,
        unit: `>= ${sf.v_fet_rec} V`,
        subtext: `D3 PIV = ${sf.v_d3_piv.toFixed(1)} V | I_pri(pk) ${sf.i_pri_pk.toFixed(2)} A`
      },
      {
        title: sf.isSr ? 'Sync Rectifiers (Q_F / Q_R)' : 'Output Diodes (D1 / D2)',
        value: `${sf.v_d1_piv.toFixed(1)} / ${sf.v_d2_piv.toFixed(1)} V`,
        unit: `>= ${sf.v_sec_rec} V`,
        subtext: sf.isSr
          ? `Qty ${sf.n_qf_rec}x Q_F / ${sf.n_qr_rec}x Q_R | Loss ${sf.p_rect_tot.toFixed(2)} W`
          : `D1=(Vin+Vf)/Nd, D2=Vin/Np | Loss ${sf.p_rect_tot.toFixed(2)} W`
      },
      {
        title: 'Output Filter & Est. Eff',
        value: `${sf.l_out_chosen_uH.toFixed(2)} uH / ${sf.c_out_rec_uF} uF`,
        unit: `${(sf.eff_calc * 100).toFixed(1)}%`,
        subtext: `ESR <= ${sf.esr_out_max_mohm.toFixed(1)} mOhm | Loss ${sf.p_loss_full.toFixed(2)} W`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const coreRows = [
      rowSpec('Transformer Ratio & CCM Duty Cycle', 'Np:Ns / D', `${sf.nps.toFixed(2)}:1 | ${(sf.d_min_op * 100).toFixed(1)}%-${(sf.d_max_op * 100).toFixed(1)}%`, `Max reset limit ${(sf.d_reset_limit_min * 100).toFixed(1)}% (Np/Nd=${sf.n_pd.toFixed(2)})`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `Vin_max = ${inp.v_in_max} V`, `V_out = ${sf.v_out} V`, `Target D_max = ${(inp.d_max_target * 100).toFixed(0)}%`, `Np/Ns = ${sf.nps.toFixed(2)}`],
        formula: 'D = (V_out + V_sec_drop) * (Np/Ns) / Vin; D_reset_lim = 1 / (1 + Vin / ((Vin + V_d3)*(Np/Nd)))',
        calc: `Ideal Np/Ns = ${sf.nps_ideal.toFixed(2)} -> Used ${sf.nps.toFixed(2)}:1 | D = ${(sf.d_min_op * 100).toFixed(1)}%..${(sf.d_max_op * 100).toFixed(1)}%`
      }),
      rowSpec('Demagnetization Time t_d & Reset Margin', 't_d / t2_idle', `${(sf.d_demag_vmin * 100).toFixed(1)}% / ${(sf.d_idle_vmin * 100).toFixed(1)}% Ts`, `Total D + t_d = ${(sf.d_total_max * 100).toFixed(1)}% @ Vin(min)`, {
        params: [`Np/Nd = ${sf.n_pd.toFixed(2)}`, `V_d3 = ${sf.v_d3_drop} V`, `D_max = ${(sf.d_max_op * 100).toFixed(1)}%`],
        formula: 't_d/Ts = D * Vin / ((Vin + V_d3) * (Np/Nd)); t_idle/Ts = 1 - D - t_d/Ts',
        calc: `@Vin(min): t_d=${(sf.d_demag_vmin * 100).toFixed(1)}%, idle=${(sf.d_idle_vmin * 100).toFixed(1)}% | @Vin(max): t_d=${(sf.d_demag_vmax * 100).toFixed(1)}%`
      }),
      rowSpec('Primary MOSFET Q1 & Reset Diode D3 Stress', 'V_Q1 / V_D3', `${sf.v_q1_max.toFixed(1)} V / ${sf.v_d3_piv.toFixed(1)} V`, `Q1 >= ${sf.v_fet_rec} V | D3 >= ${sf.v_d3_rec} V`, {
        params: [`Vin(max) = ${inp.v_in_max} V`, `Np/Nd = ${sf.n_pd.toFixed(2)}`, `V_d3 = ${sf.v_d3_drop} V`, `Margin = ${inp.margin_v_fet}x`],
        formula: 'V_Q1 = Vin + (Vin + V_d3)*(Np/Nd) [= 2*Vin + V_f when Np=Nd]; V_D3 = Vin*(1 + Nd/Np)',
        calc: `V_Q1(pk) = ${sf.v_q1_max.toFixed(1)} V (-> ${sf.v_fet_rec} V) | V_D3(PIV) = ${sf.v_d3_piv.toFixed(1)} V (-> ${sf.v_d3_rec} V)`
      }),
      rowSpec('Unipolar Magnetizing & Primary Current', 'L_mag / I_pk / I_rms', `${sf.l_mag_uH.toFixed(1)} uH / ${sf.i_pri_pk.toFixed(2)} A`, `I_mag(pk) = ${sf.i_mag_pk.toFixed(2)} A | Q1 ${sf.i_q1_rms.toFixed(2)} A | D3 ${sf.i_d3_pk.toFixed(2)} A`, {
        params: [`L_mag = ${sf.l_mag_uH.toFixed(1)} uH`, `Np/Ns = ${sf.nps.toFixed(2)}`, `I_out = ${sf.i_out} A`, `dI_L1(max) = ${sf.delta_i_lo_max.toFixed(2)} A`, `f_sw = ${(inp.f_sw / 1e3).toFixed(0)} kHz`],
        formula: 'I_mag_pk = (Vin*D)/(f_sw*L_mag); I_Q1(pk) = (I_o + dI_L1/2)/N + I_mag_pk; I_D3(pk) = I_mag_pk*(Np/Nd)',
        calc: `I_mag(pk)=${sf.i_mag_pk.toFixed(2)}A, I_pri(pk)=${sf.i_pri_pk.toFixed(2)}A (CL=${sf.i_pri_cl_pk.toFixed(2)}A), I_Q1(rms)=${sf.i_q1_rms.toFixed(2)}A`
      }),
      rowSpec('Output Filter Inductor L1', 'L1 / dI / I_rms', `${sf.l_out_chosen_uH.toFixed(2)} uH / ${sf.i_lo_rms.toFixed(2)} A`, `dI = ${sf.delta_i_lo_max.toFixed(2)} A (${((sf.delta_i_lo_max / sf.i_out) * 100).toFixed(1)}%) | I_pk(lim) = ${sf.i_lo_pk_lim.toFixed(1)} A`, {
        params: [`L1(min) = ${sf.l_out_min_uH.toFixed(2)} uH`, `dI/Io = ${inp.k_ind_pct}%`, `D_min = ${(sf.d_min_op * 100).toFixed(1)}%`, `DCR = ${inp.l_out_dcr_mohm} mOhm`],
        formula: 'L1 = V_out*(1 - D_min)/(dI*f_sw); I_L1(rms) = sqrt(I_o^2 + dI^2/12)',
        calc: `Min ${sf.l_out_min_uH.toFixed(2)} uH -> Chosen ${sf.l_out_chosen_uH.toFixed(2)} uH (P_cu = ${sf.p_lout_cu.toFixed(2)} W)`
      })
    ];

    const stressRows = [
      rowSpec(sf.isSr ? 'Synchronous Rectifiers (Q_F & Q_R)' : 'Secondary Rectifiers (D1 & D2)', sf.isSr ? 'V_D1 / V_D2 / Qty' : 'V_D1 / V_D2 / Loss', `${sf.v_d1_piv.toFixed(1)} / ${sf.v_d2_piv.toFixed(1)} V`, `Sec Rec >= ${sf.v_sec_rec} V | Loss ${sf.p_rect_tot.toFixed(2)} W`, {
        params: [
          ...(sf.isSr ? [`SR R_ds = ${inp.sr_rds_mohm} mOhm`, `SR Qty = ${inp.sr_parallel}`, `P_lim = ${inp.sr_p_lim_W} W`] : [`V_f = ${inp.v_d_rect} V`]),
          `Margin_sec = ${inp.margin_v_sec}x`,
          `Np/Ns = ${sf.nps.toFixed(2)}`,
          `Np/Nd = ${sf.n_pd.toFixed(2)}`
        ],
        formula: 'V_D1 = (Vin + V_f)*(Ns/Nd) - V_f; V_D2 = Vin*(Ns/Np) - V_f',
        calc: sf.isSr ? `D1/QF=${sf.v_d1_piv.toFixed(1)}V, D2/QR=${sf.v_d2_piv.toFixed(1)}V | ${sf.n_qf_rec}x/${sf.n_qr_rec}x SR (${sf.p_rect_tot.toFixed(2)} W)` : `V_D1=${sf.v_d1_piv.toFixed(1)}V, V_D2=${sf.v_d2_piv.toFixed(1)}V | Total Diode Loss = ${sf.p_rect_tot.toFixed(2)} W`
      }),
      rowSpec('Output & Input Capacitor Banks', 'C_o / C_i', `${sf.c_out_rec_uF} uF / ${sf.c_in_rec_uF} uF`, `ESR_o <= ${sf.esr_out_max_mohm.toFixed(1)} mOhm | I_Ci(rms) = ${sf.i_cin_rms.toFixed(2)} A`, {
        params: [`C_out = ${sf.c_out_rec_uF} uF`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `dV_out = ${(sf.delta_v_out * 1000).toFixed(0)} mV`, `dI_step = ${(inp.delta_i_step > 0 ? inp.delta_i_step : sf.i_out * 0.5).toFixed(1)} A`, `dV_os = ${((inp.delta_v_os > 0 ? inp.delta_v_os : sf.v_out * 0.03) * 1000).toFixed(0)} mV`, `dV_in = ${inp.delta_vin_pct}%`],
        formula: 'C_rip = dI/(8*f*dV); C_tran = L1*dI_step^2/(V_os^2 - V_o^2); I_Ci = rms(I_in - I_Q1, I_in + I_D3, I_in)',
        calc: `C_o >= ${sf.c_out_min_uF.toFixed(0)} uF -> ${sf.c_out_rec_uF} uF/${sf.v_cout_rating}V | C_i >= ${sf.c_in_min_uF.toFixed(2)} uF -> ${sf.c_in_rec_uF} uF/${sf.v_cin_rating}V`
      }),
      rowSpec(sf.isCt ? `Current Sense XFMR (${sf.n_cs}:1) & Slope` : 'Current Sense Shunt & Slope Comp', 'R_cs / P_cs', `${sf.r_cs_used_ohm.toFixed(sf.isCt ? 2 : 3)} Ohm / ${(sf.p_tcs_tot * 1000).toFixed(0)} mW`, `I_cl=${sf.i_pri_cl_pk.toFixed(2)}A | Slope ${(sf.v_slope_needed_V * 1000).toFixed(0)} mV${sf.isCt ? ` | R_rst=${sf.r_reset_ct_ohm.toFixed(0)} Ohm` : ''}`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `N_cs = ${sf.n_cs}:1`, `Slope m = ${inp.slope_m}`, `I_lim = ${sf.i_out_lim} A`],
        formula: 'R_cs = V_cs*N_cs / I_pri(CL); dV_down/dt = V_o*R_cs / (N*L1*N_cs)',
        calc: `R_max = ${sf.r_cs_max_ohm.toFixed(3)} Ohm -> Used ${sf.r_cs_used_ohm.toFixed(3)} Ohm | P_cs = ${(sf.p_tcs_tot * 1000).toFixed(0)} mW`
      }),
      rowSpec('Transformer Core & Stage Power Loss', 'P_loss / eta', `${sf.p_loss_full.toFixed(2)} W / ${(sf.eff_calc * 100).toFixed(1)}%`, `Rect ${sf.p_rect_tot.toFixed(2)} + L1 ${sf.p_lout_cu.toFixed(2)} + T1 ${sf.p_xfmr_tot.toFixed(2)} + Q1 ${(sf.p_q1_cond + sf.p_q1_sw).toFixed(2)} + Llk/D3 ${(sf.p_leak_loss + sf.p_d3_reset).toFixed(2)} W`, {
        params: [`Ae = ${sf.mag.core.ae_mm2} mm^2`, `Ve = ${sf.mag.core.ve_mm3} mm^3`, `R_pri = ${(sf.r_dc_pri_ohm * 1000).toFixed(1)} mOhm`, `P_core = ${sf.p_xfmr_core.toFixed(2)} W`, `B_max = ${(sf.mag.b_max_mT / 1000).toFixed(2)} T`],
        formula: 'P_loss = P_rect + P_L1 + P_xfmr(core+cu) + P_Q1(cond+sw) + P_D3 + P_lkg + P_drv + P_CS',
        calc: `Total Stage Loss = ${sf.p_loss_full.toFixed(2)} W -> Est. Efficiency = ${(sf.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec('Isolated Optocoupler Type-2 Compensation', 'f_c / R_fb / C_z / C_p', `${(sf.comp.f_c_hz / 1000).toFixed(1)} kHz | ${sf.comp.r_fb_kohm.toFixed(1)}k / ${sf.comp.c_zero_nF.toFixed(0)}nF`, `PM = ${sf.comp.phase_margin_deg.toFixed(1)} deg | R_opto=${sf.comp.r_opto_ohm.toFixed(0)} Ohm | C_p=${sf.comp.c_pole_pF.toFixed(0)} pF`, {
        params: [`f_c = ${(sf.comp.f_c_hz / 1000).toFixed(1)} kHz`, `R_top = ${inp.r_top_kohm} k`, `Opto CTR = ${inp.opto_ctr}`, `f_opto = ${inp.f_opto_pole_khz} kHz`, `K = ${sf.comp.k_gain.toFixed(2)}`],
        formula: 'G_co = K * (1+s*Co*Resr)/(1+s*(Rl+Resr)*Co); optocoupler single-pole limits crossover BW',
        calc: `R_top=${sf.comp.r_top_kohm}k, R_bot=${sf.comp.r_bot_kohm.toFixed(2)}k, R_fb=${sf.comp.r_fb_kohm.toFixed(1)}k, C_z=${sf.comp.c_zero_nF.toFixed(1)}nF, C_p=${sf.comp.c_pole_pF.toFixed(0)}pF (PM=${sf.comp.phase_margin_deg.toFixed(1)} deg)`
      })
    ];

    const tabs = [
      {
        id: 'tab-sf-core',
        label: 'Turns, Reset & Q1 Stress',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-sf-stress',
        label: 'Diodes/SR, Caps & Loop',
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
        tabLabel: 'Q1 Stress & Reset vs. Vin',
        title: `Single-Switch Q1 Drain Stress (Vin + Vrst) & Duty Envelope vs. Vin`,
        badge: `Np/Ns=${sf.nps.toFixed(2)}:1 | Np/Nd=${sf.n_pd.toFixed(2)} | V_Q1(pk)=${sf.v_q1_max.toFixed(1)}V`,
        renderer: 'renderSingleSwitchForwardStressChart'
      },
      {
        key: 'currents',
        tabLabel: `Currents @ ${inp.v_in_min}V`,
        title: `Primary Q1, Reset Winding D3 (t_d) & Output Inductor L1 Currents (@ Vin_min = ${inp.v_in_min} V)`,
        badge: `I_Q1(pk)=${sf.i_pri_pk_vmin.toFixed(2)}A | I_D3(pk)=${sf.i_d3_pk.toFixed(2)}A | I_L1(pk)=${sf.i_lo_pk_vmin.toFixed(1)}A`,
        renderer: 'renderSingleSwitchForwardCurrentChart'
      },
      {
        key: 'voltages',
        tabLabel: `Voltages @ ${inp.v_in_max}V`,
        title: `3-Level Q1 Drain Voltage (t1/td/t2) & Secondary D1/D2 Blocking (@ Vin_max = ${inp.v_in_max} V)`,
        badge: `V_Q1=${sf.v_q1_max.toFixed(1)}V | V_D1=${sf.v_d1_piv.toFixed(1)}V | V_D2=${sf.v_d2_piv.toFixed(1)}V`,
        renderer: 'renderSingleSwitchForwardVoltageChart'
      },
      {
        key: 'cap-ac',
        tabLabel: 'Cap AC Currents (I_Ci / I_Co)',
        title: `Input & Output Capacitor AC Ripple Currents @ ${inp.v_in_min} V`,
        badge: `I_Ci(rms) ${sf.i_cin_rms.toFixed(2)} A | I_Co(rms) ${sf.i_cout_rms.toFixed(2)} A`,
        renderer: 'renderSingleSwitchForwardCapChart'
      },
      {
        key: 'efficiency',
        tabLabel: 'Efficiency & Loss vs. Load',
        title: `Estimated Efficiency & Power Stage Loss vs. Load (@ ${inp.v_in_nom} V)`,
        badge: `Peak Eff ~ ${Math.max(...sf.lossCurve.map(p => p.eff_pct)).toFixed(1)}% | Full ${sf.p_loss_full.toFixed(2)} W`,
        renderer: 'renderFlybackLossChart'
      },
      {
        key: 'bode',
        tabLabel: 'Control Loop Bode',
        title: `Current-Mode Output Plant & Optocoupler Type-2 Compensation Bode`,
        badge: `f_c ${(sf.comp.f_c_hz / 1000).toFixed(1)} kHz | PM ${sf.comp.phase_margin_deg.toFixed(0)} deg`,
        renderer: 'renderFlybackBodeChart'
      },
      {
        key: 'poster-waveforms',
        tabLabel: 'Poster Waveforms (6-Trace)',
        title: `Single-Switch Forward Poster Waveforms (PWM, Q1 3-Level, Np, Ns & L1 @ ${inp.v_in_min} V)`,
        badge: `D ${(sf.d_max_op * 100).toFixed(1)}% | t_d ${(sf.d_demag_vmin * 100).toFixed(1)}% | V_Q1 ${sf.v_q1_max.toFixed(0)}V`,
        renderer: 'renderPosterWaveformsChart'
      }
    ];

    const reportSections = [
      {
        heading: '1. Single-Switch Forward Converter Specifications',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Rectification & Sensing', `${sf.isSr ? 'Sync SR (Q_F/Q_R)' : 'Diode (D1/D2)'} / ${sf.isCt ? `${sf.n_cs}:1 CT` : 'Shunt'}`, '-', 'Secondary output rectification and primary current sensing'],
          ['Input Voltage Range', `${inp.v_in_min} / ${inp.v_in_nom} / ${inp.v_in_max}`, 'VDC', 'Min / Nom / Max DC input rail'],
          ['Output Power Rail', `${sf.v_out} V @ ${sf.i_out} A (${sf.p_out.toFixed(1)} W)`, 'VDC / A', `Overcurrent limit target ${sf.i_out_lim} A`],
          ['Switching Frequency & Duty', `${(inp.f_sw / 1e3).toFixed(0)} kHz | ${(sf.d_min_op * 100).toFixed(1)}% - ${(sf.d_max_op * 100).toFixed(1)}%`, 'kHz / %', `Reset ceiling ${(sf.d_reset_limit_min * 100).toFixed(1)}% for Np/Nd=${sf.n_pd.toFixed(2)}`],
          ['Reset Demagnetization', `t_d = ${(sf.d_demag_vmin * 100).toFixed(1)}% Ts (Idle ${(sf.d_idle_vmin * 100).toFixed(1)}%)`, '% Ts', 'Complete unipolar core flux reset via Nd & D3 before next cycle']
        ]
      },
      {
        heading: '2. Transformer, Reset Winding & Primary Switch Sizing',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: coreRows
      },
      {
        heading: '3. Output Rectifiers, Filter Capacitors, Losses & Loop',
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
        heading: '2.1 Duty Cycle (< 50%), Reset Winding Nd & Primary Stress',
        items: [
          {
            name: 'Turns Ratio, Conduction Duty & Demagnetization Time',
            formula: 'D = (V_out + V_drop)*(Np/Ns)/Vin; t_d/Ts = D*Vin / ((Vin + V_d3)*(Np/Nd))',
            substitution: `Vin=${inp.v_in_min}..${inp.v_in_max}V, Np/Ns=${sf.nps.toFixed(2)}, Np/Nd=${sf.n_pd.toFixed(2)}`,
            result: `D = ${(sf.d_min_op * 100).toFixed(1)}%..${(sf.d_max_op * 100).toFixed(1)}% | t_d = ${(sf.d_demag_vmin * 100).toFixed(1)}% Ts (Idle ${(sf.d_idle_vmin * 100).toFixed(1)}%)`
          },
          {
            name: 'Primary Switch & Reset Diode Voltage Stress',
            formula: 'V_Q1 = Vin + (Vin + V_d3)*(Np/Nd); V_D3 = Vin*(1 + Nd/Np)',
            substitution: `Vin(max)=${inp.v_in_max}V, V_d3=${sf.v_d3_drop}V, Np/Nd=${sf.n_pd.toFixed(2)}`,
            result: `V_Q1(pk) = ${sf.v_q1_max.toFixed(1)} V (Rec >= ${sf.v_fet_rec} V) | V_D3 = ${sf.v_d3_piv.toFixed(1)} V`
          }
        ]
      },
      {
        heading: '2.2 Secondary Rectifier Blocking, Output LC & Transient Cap',
        items: [
          {
            name: 'Secondary D1/D2 Blocking, Output Inductor & Cap Sizing',
            formula: 'V_D1 = (Vin + V_d3)*(Ns/Nd) - V_f; V_D2 = Vin*(Ns/Np) - V_f; C_tran = L1*dI_step^2/(V_os^2 - V_o^2)',
            substitution: `L1=${sf.l_out_chosen_uH.toFixed(2)}uH, dI=${sf.delta_i_lo_max.toFixed(2)}A, C_o=${sf.c_out_rec_uF}uF`,
            result: `V_D1=${sf.v_d1_piv.toFixed(1)}V, V_D2=${sf.v_d2_piv.toFixed(1)}V (Rec >= ${sf.v_sec_rec}V) | ESR <= ${sf.esr_out_max_mohm.toFixed(1)}mOhm`
          }
        ]
      },
      {
        heading: '2.3 Input Cap RMS, Losses & Type-2 Control Loop',
        items: [
          {
            name: 'Input Ripple RMS, Stage Efficiency & Opto Type-2 Network',
            formula: 'I_Ci = rms(I_in - I_Q1, I_in + I_D3, I_in); R_cs = V_cs*N_cs/I_pri(CL)',
            substitution: `I_Ci=${sf.i_cin_rms.toFixed(2)}A, P_loss=${sf.p_loss_full.toFixed(2)}W, f_c=${(sf.comp.f_c_hz / 1000).toFixed(1)}kHz`,
            result: `Eff ${(sf.eff_calc * 100).toFixed(1)}% | R_fb=${sf.comp.r_fb_kohm.toFixed(1)}k, C_z=${sf.comp.c_zero_nF.toFixed(1)}nF, C_p=${sf.comp.c_pole_pF.toFixed(0)}pF (PM=${sf.comp.phase_margin_deg.toFixed(1)} deg)`
          }
        ]
      }
    ];

    const designRules = [
      'Maintain D + t_d/Ts strictly below 100% across all line and transient conditions (D < 50% when Np = Nd) so the demagnetizing winding Nd resets the core completely every cycle.',
      'Select Q1 for V_Q1 = Vin(max) + (Vin(max) + V_d3)*(Np/Nd) [= 2*Vin + V_f when Np = Nd] plus generous margin (1.35x-1.5x) for primary leakage-inductance ringing.',
      'Ensure tight magnetic coupling between primary Np and reset winding Nd (bifilar or interleaved) to minimize turn-off spike across Q1 and keep leakage loss low.',
      'Because single-switch forward input current is pulsed, size C_i for the RMS current and add an input LC EMI filter before sensitive upstream DC buses.',
      'For output load currents above 3 A, evaluate synchronous rectification (Q_F/Q_R) to cut secondary rectifier conduction loss; for higher regulation bandwidth, consider placing the PWM controller on the secondary side to bypass the optocoupler pole.'
    ];

    const wfSf = sf.waveform;
    const dSf = wfSf.d;
    const dmSf = Math.min(0.98 - dSf, wfSf.d_demag_vmin);
    const vQ1Vmin = inp.v_in_min + (inp.v_in_min + sf.v_d3_drop) * sf.n_pd;
    const sfPoster = {
      xLabel: `Single-Switch Forward Period @ Vin(min) = ${inp.v_in_min} V (t1=${(dSf * 100).toFixed(1)}%, td=${(dmSf * 100).toFixed(1)}%)`,
      phases: [
        { t0: 0, t1: dSf, label: 't1 (Q1 ON)', color: 'rgba(29, 78, 216, 0.04)' },
        { t0: dSf, t1: dSf + dmSf, label: 'td (D3 Reset)', color: 'rgba(217, 119, 6, 0.05)' },
        { t0: dSf + dmSf, t1: 1.0, label: 't2 (Idle)' }
      ],
      channels: [
        { label: 'PWM Gate (Q1)', rangeText: `D = ${(dSf * 100).toFixed(1)}%`, color: '#b91c1c', yMin: 0, yMax: 1.15, pts: [[0, 1], [dSf, 1], [dSf, 0], [1, 0]] },
        { label: 'Q1 FET Voltage (V_DS)', rangeText: `0 -> ${vQ1Vmin.toFixed(1)} -> ${inp.v_in_min} V`, color: '#b91c1c', yMin: 0, yMax: vQ1Vmin, pts: [[0, 0], [dSf, 0], [dSf, vQ1Vmin], [dSf + dmSf, vQ1Vmin], [dSf + dmSf, inp.v_in_min], [1, inp.v_in_min]] },
        { label: 'Q1 FET Current', rangeText: `${wfSf.i_pri_start.toFixed(2)} -> ${wfSf.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfSf.i_pri_pk, pts: [[0, 0], [0, wfSf.i_pri_start], [dSf, wfSf.i_pri_pk], [dSf, 0], [1, 0]] },
        { label: 'Np Primary Current', rangeText: `0 -> ${wfSf.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfSf.i_pri_pk, pts: [[0, 0], [0, wfSf.i_pri_start], [dSf, wfSf.i_pri_pk], [dSf, 0], [1, 0]] },
        { label: 'Ns Secondary Current', rangeText: `${wfSf.i_lo_val.toFixed(1)} -> ${wfSf.i_lo_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfSf.i_lo_pk, pts: [[0, 0], [0, wfSf.i_lo_val], [dSf, wfSf.i_lo_pk], [dSf, 0], [1, 0]] },
        { label: 'L1 Inductor Current', rangeText: `${wfSf.i_lo_val.toFixed(1)} <-> ${wfSf.i_lo_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfSf.i_lo_pk, pts: [[0, wfSf.i_lo_val], [dSf, wfSf.i_lo_pk], [1, wfSf.i_lo_val]] }
      ]
    };

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'single-switch-forward',
        stressCurve: sf.stressCurve,
        lossCurve: sf.lossCurve,
        bodeCurve: sf.comp.bodeCurve,
        fcHz: sf.comp.f_c_hz,
        pmDeg: sf.comp.phase_margin_deg,
        waveform: sf.waveform,
        posterWaveforms: sfPoster,
        charts
      },
      tabs,
      bom,
      report: {
        title: `Single-Switch Forward Report: ${sf.v_out}V @ ${sf.i_out}A (${sf.p_out.toFixed(1)}W)`,
        subtitle: `Single-Switch Forward Converter w/ Nd Reset Winding (${inp.v_in_min}-${inp.v_in_max} VDC Input, ${sf.isSr ? 'Sync SR' : 'Diode'} Output)`,
        summaryLine: `Rect: ${sf.isSr ? 'Sync SR' : 'Diode'} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${sf.v_out}V @ ${sf.i_out}A | Np/Ns=${sf.nps.toFixed(2)}:1, V_Q1=${sf.v_q1_max.toFixed(1)}V`,
        filePrefix: `SingleSwitchForward_${sf.v_out}V_${sf.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'single-switch-forward',
    number: '07',
    category: 'DC/DC Isolated',
    reference: 'Tertiary Reset Winding (<50% Duty)',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 07',
    title: 'Single-Switch Forward Converter (Diode / Sync SR)',
    shortTitle: 'Single-Switch Forward',
    presetLabel: 'Load 48V->12V/10A Diode Preset',
    emptyDescription: 'Select Diode or Sync SR output rectification and enter DC input range, output rail, and duty ceiling (<50% for 1:1 reset winding Nd), or load a reference preset.',
    subtitle: 'Low-side single-switch forward with reset winding Nd & diode D3: 2*Vin + Vf switch stress, demagnetization t_d/Ts balance, 3-level Q1/D1 waveforms & Type-2 opto loop.',
    cardSpecs: [
      { label: 'Core Reset & Duty', value: 'Nd/D3 Winding | D < 50% (1:1 Reset)' },
      { label: 'Switch & Diode PIV', value: 'V_Q1 = 2*Vin+Vf | D1=(Vin+Vf)/N, D2=Vin/N' },
      { label: 'Output Stage', value: 'Diode (D1/D2) or Sync SR (> 3A) + L1/Co' },
      { label: 'Waveforms', value: '3-Level Q1/D1 (t1, td, t2), I_pri/D3/L1 & Bode' }
    ],
    inputPanels: [
      {
        title: '01 / Rectification Mode, Input Bus & Output Rail',
        badge: '100-250W Class',
        rows: [
          {
            type: 'single',
            field: {
              id: 'rect_mode',
              label: 'Secondary Rectification Topology',
              kind: 'select',
              defaultValue: 'diode',
              options: [
                { value: 'diode', label: 'Diode — Nonsynchronous Schottky Rectifiers (D1 / D2)' },
                { value: 'sr', label: 'Sync SR — High-Efficiency Synchronous MOSFETs (> 3 A)' }
              ]
            }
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
              { id: 'i_out', label: 'Max Load Current (I_out)', unit: 'A', placeholder: '10' },
              { id: 'i_out_lim', label: 'Current Limit (I_LIM)', unit: 'A', placeholder: '1.15x Auto' }
            ]
          }
        ],
        preview(raw) {
          const vo = parseFloat(raw.v_out);
          const io = parseFloat(raw.i_out);
          const rm = raw.rect_mode === 'sr' ? 'Sync SR' : 'Diode';
          if (vo > 0 && io > 0) {
            return `Mode: ${rm} | P_out = ${(vo * io).toFixed(1)} W | R_load = ${(vo / io).toFixed(3)} Ohm`;
          }
          return 'Enter V_out and I_out to preview output power and load impedance';
        }
      },
      {
        title: '02 / Frequency, Duty Ceiling (<50%) & Transformer Reset',
        badge: 'T1, Nd/D3 & L1',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'f_sw', unit: 'kHz', placeholder: '200' },
              { id: 'd_max_target_pct', label: 'Target D_max', unit: '%', placeholder: '45' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '90' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'n_pd', label: 'Reset Ratio Np/Nd', placeholder: '1.0' },
              { id: 'nps_override', label: 'Np / Ns Ratio', placeholder: 'Auto' },
              { id: 'l_mag_uH', label: 'XFMR L_mag', unit: 'uH', placeholder: 'Auto' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'k_ind_pct', label: 'L1 Ripple dI / I_out', unit: '%', placeholder: '20' },
              { id: 'l_out_chosen_uH', label: 'Selected L1', unit: 'uH', placeholder: 'Auto (E12)' },
              { id: 'v_d_rect', label: 'Sec Diode Drop V_f', unit: 'V', placeholder: '0.48', visibleWhen: r => r.rect_mode !== 'sr' },
              { id: 'sr_rds_mohm', label: 'SR R_ds(on) Hot', unit: 'mOhm', placeholder: '4.0', visibleWhen: r => r.rect_mode === 'sr' }
            ]
          }
        ],
        advanced: {
          title: '03 / Reset Diode D3, Q1 FET, C_o Transient, CS & Loop Overrides',
          subtitle: 'D3, Q1, SR Qty, C_o/C_i, Shunt/CT, Bode',
          rows: [
            {
              type: 'single',
              field: {
                id: 'cs_mode',
                label: 'Primary Current Sensing Topology',
                kind: 'select',
                defaultValue: 'shunt',
                options: [
                  { value: 'shunt', label: 'Shunt — Direct Low-Side Q1 Source Current Sense Resistor' },
                  { value: 'ct', label: 'CT — Current Sense Transformer (Low Loss, High Power)' }
                ]
              }
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'n_cs', label: 'CT Turns N_cs', unit: ':1', placeholder: '100', visibleWhen: r => r.cs_mode === 'ct' },
                { id: 'v_cs_limit', label: 'CS Threshold V_cs', unit: 'V', placeholder: '0.5' },
                { id: 'r_cs_mohm', label: 'CS Shunt / Burden', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'slope_m', label: 'Slope Factor m', placeholder: '0.5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'q1_rds_mohm', label: 'Q1 R_ds(on)', unit: 'mOhm', placeholder: '55' },
                { id: 'q1_qg_nC', label: 'Q1 Q_g', unit: 'nC', placeholder: '30' },
                { id: 'q1_coss_pF', label: 'Q1 C_oss', unit: 'pF', placeholder: '120' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'v_d3_drop', label: 'Reset Diode D3 V_f', unit: 'V', placeholder: '0.7' },
                { id: 'l_lkg_nH', label: 'XFMR Leakage L_lkg', unit: 'nH', placeholder: '250' },
                { id: 'i_drv_A', label: 'Gate Driver I_drv', unit: 'A', placeholder: '1.5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'sr_parallel', label: 'SR Parallel Qty/Leg', placeholder: '2', visibleWhen: r => r.rect_mode === 'sr' },
                { id: 'sr_p_lim_W', label: 'SR P_lim / FET', unit: 'W', placeholder: '1.25', visibleWhen: r => r.rect_mode === 'sr' },
                { id: 'sr_qg_nC', label: 'SR FET Q_g', unit: 'nC', placeholder: '25', visibleWhen: r => r.rect_mode === 'sr' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mVpp', placeholder: '1% Auto' },
                { id: 'r_esr_mohm', label: 'C_o ESR', unit: 'mOhm', placeholder: '10' },
                { id: 'c_out_chosen_uF', label: 'Selected C_o', unit: 'uF', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_i_step', label: 'Load Step Delta I', unit: 'A', placeholder: '0.5*I_out' },
                { id: 'delta_v_os_mv', label: 'Transient Overshoot', unit: 'mV', placeholder: '3% Auto' },
                { id: 'delta_vin_pct', label: 'Max V_in Ripple', unit: '%', placeholder: '5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_out_dcr_mohm', label: 'L1 Winding DCR', unit: 'mOhm', placeholder: '5' },
                { id: 'r_dc_pri_mohm', label: 'XFMR R_dc(pri)', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'r_dc_sec_mohm', label: 'XFMR R_dc(sec)', unit: 'mOhm', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'xfmr_p_core_W', label: 'XFMR Core Loss', unit: 'W', placeholder: 'Auto' },
                { id: 'margin_v_fet', label: 'Primary Margin', unit: 'x', placeholder: '1.35' },
                { id: 'margin_v_sec', label: 'Sec Rect Margin', unit: 'x', placeholder: '1.5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'opto_ctr', label: 'Opto CTR', placeholder: '1.5' },
                { id: 'r_top_kohm', label: 'FB Divider Top R_I', unit: 'kOhm', placeholder: '28.7' },
                { id: 'f_opto_pole_khz', label: 'Opto Pole Freq', unit: 'kHz', placeholder: '10' },
                { id: 'f_c_comp_khz', label: 'Crossover f_c', unit: 'kHz', placeholder: 'Auto' }
              ]
            }
          ]
        }
      }
    ],
    getPresetLabel(raw) {
      return raw?.rect_mode === 'sr'
        ? 'Load 48V->5V/25A SR Preset'
        : 'Load 48V->12V/10A Diode Preset';
    },
    getPresetValues(raw) {
      if (raw?.rect_mode === 'sr') {
        return {
          rect_mode: 'sr',
          cs_mode: 'ct',
          v_in_min: 36,
          v_in_nom: 48,
          v_in_max: 72,
          v_out: 5.0,
          i_out: 25,
          f_sw_khz: 250,
          d_max_target_pct: 45,
          eff_pct: 92,
          n_pd: 1.0,
          k_ind_pct: 20,
          sr_rds_mohm: 4.0,
          sr_parallel: 2,
          l_out_dcr_mohm: 3.0,
          r_esr_mohm: 5.0,
          n_cs: 100,
          v_cs_limit: 0.45,
          opto_ctr: 2.0
        };
      }
      return this.exampleValues;
    },
    onInputChange(changedId, raw) {
      if (changedId !== 'rect_mode') return null;
      const patch = {
        nps_override: '',
        l_out_chosen_uH: '',
        l_mag_uH: '',
        c_out_chosen_uF: '',
        r_cs_mohm: ''
      };
      if (raw.rect_mode === 'sr') {
        patch.cs_mode = 'ct';
        if (!raw.f_sw_khz || raw.f_sw_khz === '200') patch.f_sw_khz = '250';
      } else {
        patch.cs_mode = 'shunt';
        if (!raw.f_sw_khz || raw.f_sw_khz === '250') patch.f_sw_khz = '200';
      }
      return patch;
    },
    exampleValues: {
      rect_mode: 'diode',
      cs_mode: 'shunt',
      v_in_min: 36,
      v_in_nom: 48,
      v_in_max: 72,
      v_out: 12,
      i_out: 10,
      f_sw_khz: 200,
      d_max_target_pct: 45,
      eff_pct: 90,
      n_pd: 1.0,
      k_ind_pct: 20,
      v_d_rect: 0.48,
      v_d3_drop: 0.7,
      l_out_dcr_mohm: 5.0,
      r_esr_mohm: 12.0,
      v_cs_limit: 0.5,
      opto_ctr: 1.5
    },
    buildPayload,
    calculate,
    formatViewModel,
    summarizeDesign(raw, data) {
      const m = raw.rect_mode === 'sr' ? 'Sync SR' : 'Diode';
      const chips = [
        { label: `Rect: ${m}` },
        { label: `Vin: ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V` },
        { label: `Vout: ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A` }
      ];
      if (data?.SingleSwitchForward) {
        chips.push({ label: `N=${data.SingleSwitchForward.nps.toFixed(2)}:1` });
        chips.push({ label: `V_Q1=${data.SingleSwitchForward.v_q1_max.toFixed(0)}V` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.SingleSwitchForward ? data.SingleSwitchForward.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      const m = raw.rect_mode === 'sr' ? 'Sync SR' : 'Diode';
      return `Single-Switch Forward (${m}) ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    },
    draftSummaryText(raw) {
      const m = raw.rect_mode === 'sr' ? 'SR' : 'Diode';
      return `${m} ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V -> ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
