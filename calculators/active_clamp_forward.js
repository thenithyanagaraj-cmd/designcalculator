/**
 * calculators/active_clamp_forward.js - Calculator #06:
 * Active Clamp Forward Isolated Converter (Self-Driven Sync SR & Diode Modes)
 * Covers Duty > 50% Active Clamp Reset, U-curve V_CL(Vin), Clamp Resonance f_CL,
 * ZVS Energy/Timing Balance, Output LC/Transient, Current Sense Transformer vs Shunt,
 * Coupled Bootstrap Bias, Self-Driven SR / Diode Losses & Optocoupler Type-2 Compensation.
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function findCap_uF_belowZeroOrStd(val_uF) {
    return std.findStandardCap_uF(val_uF);
  }

  function findStandardCap_nF(min_nF) {
    const std_nF = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82, 100, 120, 150, 180, 220, 330, 470, 680, 1000];
    for (const c of std_nF) {
      if (c >= min_nF * 0.99) return c;
    }
    return Math.ceil(min_nF / 100) * 100;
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

  function findStandardInductorSmall_uH(min_uH) {
    const stdVals = [0.47, 0.68, 1.0, 1.2, 1.5, 1.8, 2.0, 2.2, 2.7, 3.3, 4.7, 5.6, 6.8, 8.2, 10, 12, 15, 18, 22, 27, 33, 47, 68, 82, 100, 120, 150, 180, 220, 330, 470, 680, 1000];
    for (const v of stdVals) {
      if (v >= min_uH * 0.98) return v;
    }
    return std.findStandardInductor_uH(min_uH);
  }

  function calculateControlLoop(ctx) {
    const {
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm,
      l_mag_H, c_cl_F, r_dc_pri_ohm, d_max_op,
      c_out_F, r_esr_mohm, opto_ctr = 2.0, opto_vf = 1.3,
      r_fb_top_kohm = 28.7, v_ref_comp = 1.25, r_pullup_kohm = 2.0,
      v_pullup = 5.0, v_opto_sup = 4.5, f_opto_pole_khz = 10.0, f_c_override_khz = 0.0
    } = ctx;

    const r_load = v_out / i_out;
    const r_esr = Math.max(1e-4, r_esr_mohm / 1000.0);
    // DC control-to-output gain K = (N * N_cs * V_out) / (I_out * R_cs * 5)
    const k_gain = (nps * n_cs * v_out) / (i_out * Math.max(1e-3, r_cs_ohm) * 5.0);

    const w_p_filt = 1.0 / ((r_load + r_esr) * c_out_F);
    const f_p_filt_hz = w_p_filt / (2.0 * Math.PI);
    const w_z_esr = 1.0 / (r_esr * c_out_F);
    const f_z_esr_hz = w_z_esr / (2.0 * Math.PI);

    // Active clamp double pole at worst-case D_max: f_cl = (1 - D_max) / (2*pi*sqrt(L_mag * C_cl))
    const c_eff_cl = c_cl_F / Math.pow(Math.max(0.1, 1.0 - d_max_op), 2);
    const w_cl_res = 1.0 / Math.sqrt(Math.max(1e-18, l_mag_H * c_eff_cl));
    const f_cl_hz = w_cl_res / (2.0 * Math.PI);

    const f_opto_pole_hz = Math.max(1000.0, f_opto_pole_khz * 1000.0);
    const f_c_rec_hz = Math.max(800.0, Math.min(f_cl_hz / 5.5, f_sw / 25.0, f_z_esr_hz * 0.4));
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
      const gfNum = [1.0, w * c_out_F * r_esr];
      const gfDen = [1.0, w * (r_load + r_esr) * c_out_F];
      const gf = cDiv(gfNum, gfDen);
      // Normalized G_cl(s) with winding damping R_dc_pri
      const q_damp = Math.max(1.0, (w_cl_res * l_mag_H) / Math.max(0.005, r_dc_pri_ohm));
      const wnRatio = fHz / Math.max(100.0, f_cl_hz);
      const gclDen = [1.0 - wnRatio * wnRatio, wnRatio / Math.min(8.0, q_damp)];
      const gcl = cDiv([1.0, 0.0], gclDen);
      const tot = cMul([k_gain, 0.0], cMul(gf, gcl));
      const mag = Math.hypot(tot[0], tot[1]);
      const phaseDeg = (Math.atan2(tot[1], tot[0]) * 180.0) / Math.PI;
      return { mag, magDb: 20.0 * Math.log10(Math.max(1e-6, mag)), phaseDeg };
    }

    const r_pullup_ohm = r_pullup_kohm * 1000.0;
    const plFc = evalPlant(f_c_hz);

    const f_zero_hz = Math.max(50.0, Math.min(f_p_filt_hz, f_c_hz / 4.0));
    const f_pole_hz = Math.max(f_c_hz * 3.0, Math.min(f_z_esr_hz, f_sw * 0.5));

    const r_top_ohm = r_fb_top_kohm * 1000.0;
    const r_bot_kohm = v_out > v_ref_comp ? (r_fb_top_kohm * v_ref_comp) / (v_out - v_ref_comp) : 0.0;

    // Type-2 error amplifier gain at midband ~ R_fb / R_top (via opto bias resistor R_opto)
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
      // Type-2 EA Z_f = (1/(s*Cz) + R_fb) || (1/(s*Cp)) over R_top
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
      f_cl_hz,
      f_opto_pole_hz,
      f_c_rec_hz,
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
    if (inp.d_max_target <= 0.10 || inp.d_max_target >= 0.78) {
      throw new Error('Active Clamp target D_max must be between 10% and 78% (strictly < 80% for flux reset).');
    }
    if (!(inp.k_ind_pct > 0) || !(inp.i_drv_A > 0)) {
      throw new Error('Inductor ripple target (%) and gate driver current I_drv must be positive.');
    }

    const isSr = inp.rect_mode === 'sr';
    const isCt = inp.cs_mode === 'ct';
    const v_in_min = inp.v_in_min;
    const v_in_nom = inp.v_in_nom;
    const v_in_max = inp.v_in_max;
    const v_out = inp.v_out;
    const i_out = inp.i_out;
    const i_out_lim = inp.i_out_lim > i_out ? inp.i_out_lim : Number((i_out * 1.1).toFixed(2));
    const p_out = v_out * i_out;
    const f_sw = inp.f_sw;
    const eff = inp.eff_est;
    const d_target = inp.d_max_target;
    const dead_frac = inp.t_dead_pct / 100.0;

    if (d_target <= dead_frac + 0.05) {
      throw new Error('Target D_max must exceed switching dead/transition interval.');
    }

    // Secondary effective forward drop for accurate closed-loop duty prediction
    const sr_r_eff_ohm = (inp.sr_rds_mohm / 1000.0) / Math.max(1, inp.sr_parallel);
    const v_sec_drop = isSr
      ? i_out * (sr_r_eff_ohm + inp.l_out_dcr_mohm / 1000.0)
      : inp.v_d_rect + i_out * (inp.l_out_dcr_mohm / 1000.0);
    const v_out_eff = v_out + v_sec_drop;

    // 1. Turns Ratio Np/Ns: Vs_min = Vout / (D_max - dead_frac); N = Vin_min / Vs_min
    const v_s_min_target = v_out / (d_target - dead_frac);
    const nps_ideal = v_in_min / v_s_min_target;
    const nps = inp.nps_override > 0
      ? inp.nps_override
      : (nps_ideal >= 2.0 ? Math.max(1.0, Math.floor(nps_ideal)) : Math.max(0.25, Number(nps_ideal.toFixed(2))));

    const calcDutyAtVin = vin => Math.min(0.85, (v_out_eff * nps) / vin);
    const d_max_op = calcDutyAtVin(v_in_min);
    const d_nom_op = calcDutyAtVin(v_in_nom);
    const d_min_op = calcDutyAtVin(v_in_max);

    if (d_max_op >= 0.72) {
      validation_flags.push({
        type: 'danger',
        title: 'Excessive Active Clamp Duty Cycle (>= 72%)',
        message: `Operating D_max = ${(d_max_op * 100).toFixed(1)}% at ${v_in_min} V compresses off-time reset, driving extreme clamp voltage V_CL = ${(v_in_min / (1 - d_max_op)).toFixed(0)} V. Lower Np/Ns.`
      });
    } else if (d_max_op > d_target + 0.03) {
      validation_flags.push({
        type: 'warning',
        title: 'Operating Duty Exceeds Programmed Duty Clamp Target',
        message: `Calculated D_max = ${(d_max_op * 100).toFixed(1)}% exceeds target ${(d_target * 100).toFixed(0)}% at Vin_min = ${v_in_min} V. Raise target D_max clamp or reduce Np/Ns.`
      });
    }

    // 2. Output Inductor (SLUA535A Eqs. 1-5)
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
    // Exact RMS integral: sqrt(I_o^2 + dI_Lo^2 / 12)
    const i_lo_rms = Math.sqrt(i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0);
    const p_lout_cu = i_lo_rms * i_lo_rms * (inp.l_out_dcr_mohm / 1000.0);

    if (delta_i_lo_max > i_out * 0.65) {
      validation_flags.push({
        type: 'warning',
        title: 'High Output Inductor Ripple Current (> 65% I_out)',
        message: `Peak-to-peak inductor ripple dI_Lo = ${delta_i_lo_max.toFixed(2)} A (${((delta_i_lo_max / i_out) * 100).toFixed(0)}% of load). Increase L_o above ${(l_out_min_H * 1e6).toFixed(2)} uH.`
      });
    }

    // 3. Output Capacitor (Ripple + ESR + Inductive Load-Step Overshoot)
    const delta_v_out = inp.delta_vout_pp > 0 ? inp.delta_vout_pp : Number((v_out * 0.01).toFixed(4));
    const c_out_rip_F = delta_i_lo_max / (8.0 * f_sw * delta_v_out);
    const esr_out_max_mohm = (delta_v_out / Math.max(0.05, delta_i_lo_max)) * 1000.0;

    const delta_i_step = inp.delta_i_step > 0 ? inp.delta_i_step : i_out * 0.5;
    const delta_v_os = inp.delta_v_os > 0 ? inp.delta_v_os : v_out * 0.03;
    const v_os_pk = v_out + delta_v_os;
    const c_out_tran_F = (l_out_H * delta_i_step * delta_i_step) / (v_os_pk * v_os_pk - v_out * v_out);
    const c_out_min_F = Math.max(c_out_rip_F, c_out_tran_F);
    const c_out_std_uF = findCap_uF_belowZeroOrStd(c_out_min_F * 1e6);
    const c_out_rec_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_std_uF;
    const i_cout_rms = delta_i_lo_max / Math.sqrt(12.0);
    const v_cout_rating = std.findStandardVoltageRating(v_out, 1.5);

    if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < c_out_rip_F * 1e6 * 0.98) {
      validation_flags.push({
        type: 'warning',
        title: 'Selected Output Capacitance Below Ripple Minimum',
        message: `Selected C_out (${inp.c_out_chosen_uF} uF) < capacitive ripple floor ${(c_out_rip_F * 1e6).toFixed(1)} uF for ${(delta_v_out * 1000).toFixed(1)} mVpp.`
      });
    }
    if (inp.r_esr_mohm > esr_out_max_mohm * 1.15) {
      validation_flags.push({
        type: 'warning',
        title: 'Output Capacitor ESR Exceeds Ripple Budget',
        message: `Assumed C_out ESR (${inp.r_esr_mohm.toFixed(1)} mOhm) yields ${(delta_i_lo_max * inp.r_esr_mohm).toFixed(1)} mVpp > ${(delta_v_out * 1000).toFixed(1)} mVpp target (need <= ${esr_out_max_mohm.toFixed(1)} mOhm).`
      });
    }

    // 4. Active Clamp Stress Curve V_CL(Vin), V_RESET(Vin) & Secondary Blocking / Gate Window
    const stressCurve = [];
    const sweepMin = v_in_max - v_in_min < 1.0 ? v_in_min * 0.85 : v_in_min;
    const sweepMax = v_in_max - v_in_min < 1.0 ? v_in_max * 1.15 : v_in_max;
    for (let i = 0; i <= 50; i++) {
      const vin = sweepMin + ((sweepMax - sweepMin) * i) / 50;
      const d = calcDutyAtVin(vin);
      const v_cl = vin / Math.max(0.10, 1.0 - d);
      const v_reset = v_cl - vin;
      stressCurve.push({
        vin: Number(vin.toFixed(2)),
        d_pct: Number((d * 100.0).toFixed(2)),
        v_cl: Number(v_cl.toFixed(2)),
        v_reset: Number(v_reset.toFixed(2))
      });
    }

    const v_cl_at_vmin = v_in_min / Math.max(0.10, 1.0 - d_max_op);
    const v_cl_at_vmax = v_in_max / Math.max(0.10, 1.0 - d_min_op);
    const v_cl_max = Math.max(...stressCurve.map(p => p.v_cl));
    const v_cl_min = Math.min(...stressCurve.map(p => p.v_cl));
    const v_reset_at_vmin = v_cl_at_vmin - v_in_min;
    const v_reset_at_vmax = v_cl_at_vmax - v_in_max;

    // Poster & SLUA535A secondary voltages:
    // Forward blocking D1/QF = V_GS(QR) = V_reset / nps; Freewheel blocking D2/QR = V_GS(QF) = Vin / nps
    const v_sec_fwd_max = Math.max(v_in_max, v_in_min) / nps; // D2 PIV / QF Vgs(max) = Vin_max / N
    const v_sec_fwd_min = v_in_min / nps;
    const v_sec_rst_max = Math.max(v_reset_at_vmin, v_reset_at_vmax) / nps; // D1 PIV / QR Vgs(max) = Vreset_max / N
    const v_sec_rst_min = Math.min(v_reset_at_vmin, v_reset_at_vmax) / nps;

    const v_fet_rec = std.findStandardVoltageRating(v_cl_max, inp.margin_v_fet);
    const v_sec_piv = Math.max(v_sec_fwd_max, v_sec_rst_max);
    const v_sec_rec = std.findStandardVoltageRating(v_sec_piv, inp.margin_v_sec);

    if (isSr) {
      if (v_sec_fwd_min < 4.5 || v_sec_rst_min < 4.2) {
        validation_flags.push({
          type: 'warning',
          title: 'Low Self-Driven Sync Rectifier Gate Drive (< 4.5 V)',
          message: `Minimum secondary drive reaches V_GS(QF)=${v_sec_fwd_min.toFixed(1)} V / V_GS(QR)=${v_sec_rst_min.toFixed(1)} V across line extremes. Verify logic-level FETs or switch to control-driven SR.`
        });
      }
      if (v_sec_fwd_max > 18.0 || v_sec_rst_max > 18.0) {
        validation_flags.push({
          type: 'warning',
          title: 'Self-Driven SR Gate Overvoltage Risk (> 18 V)',
          message: `Peak secondary winding swing hits ${v_sec_piv.toFixed(1)} V, approaching +/-20 V MOSFET V_GS limits. Clamp SR gates or use Diode / Control-Driven mode.`
        });
      }
    }

    // 5. Magnetizing Inductance, Active Clamp Capacitor & Core Sizing (SLUA535A Eqs. 33-52)
    const i_pri_reflected_avg = i_out / nps;
    const l_mag_auto_uH = std.findStandardInductor_uH(((v_in_min * d_max_op) / (f_sw * Math.max(0.25, 0.20 * i_pri_reflected_avg))) * 1e6);
    const l_mag_uH = inp.l_mag_uH > 0 ? inp.l_mag_uH : l_mag_auto_uH;
    const l_mag_H = l_mag_uH * 1e-6;

    const i_mag_pp = (v_in_min * d_max_op) / (f_sw * l_mag_H);
    const i_mag_pk = i_mag_pp / 2.0; // balanced around zero
    // Vin_min operating point values for current waveforms
    const i_lo_val_vmin = Math.max(0.0, i_out - delta_i_lo_min / 2.0);
    const i_lo_pk_vmin = i_out + delta_i_lo_min / 2.0;
    const i_pri_val = Math.max(0.0, (i_lo_val_vmin / nps) - i_mag_pk);
    const i_pri_pk_vmin = (i_lo_pk_vmin / nps) + i_mag_pk;
    // Worst-case peak primary and current-limit threshold across line (using max output inductor ripple)
    const i_pri_pk = ((i_out + delta_i_lo_max / 2.0) / nps) + i_mag_pk;
    const i_pri_cl_pk = ((i_out_lim + delta_i_lo_max / 2.0) / nps) + i_mag_pk;

    // Exact RMS integral over switching period:
    const i_pri_ped = i_out / nps;
    const d_slope_pri = (delta_i_lo_min / nps) + i_mag_pp;
    const i_qmain_rms = Math.sqrt(d_max_op * (i_pri_ped * i_pri_ped + (d_slope_pri * d_slope_pri) / 12.0));
    const i_qaux_rms = i_mag_pk * Math.sqrt((1.0 - d_max_op) / 3.0);
    const i_pri_rms = Math.sqrt(i_qmain_rms * i_qmain_rms + i_qaux_rms * i_qaux_rms);

    // Secondary RMS currents (worst case QF at D_max, QR at D_min)
    const i_qf_rms = Math.sqrt(d_max_op * (i_out * i_out + (delta_i_lo_min * delta_i_lo_min) / 12.0));
    const i_qr_rms = Math.sqrt((1.0 - d_min_op) * (i_out * i_out + (delta_i_lo_max * delta_i_lo_max) / 12.0));
    const i_sec_rms = i_qf_rms;

    // Clamp Capacitor (SLUA535A Eq. 50: C_cl > 10 * (1-D_min)^2 / (L_mag * (2*pi*f_sw)^2))
    const c_cl_min_F = 10.0 * Math.pow(1.0 - d_min_op, 2) / (l_mag_H * Math.pow(2.0 * Math.PI * f_sw, 2));
    const c_cl_rec_nF = findStandardCap_nF(c_cl_min_F * 1e9);
    const c_cl_chosen_nF = inp.c_cl_chosen_nF > 0 ? inp.c_cl_chosen_nF : c_cl_rec_nF;
    const c_cl_F = c_cl_chosen_nF * 1e-9;
    const v_ccl_rating = std.findStandardVoltageRating(v_cl_max, 1.5);
    const f_cl_hz = (1.0 - d_max_op) / (2.0 * Math.PI * Math.sqrt(l_mag_H * c_cl_F));

    if (inp.c_cl_chosen_nF > 0 && inp.c_cl_chosen_nF < c_cl_min_F * 1e9 * 0.90) {
      validation_flags.push({
        type: 'warning',
        title: 'Active Clamp Capacitance Below 10x Off-Time Criteria',
        message: `Chosen C_cl (${c_cl_chosen_nF} nF) < ${(c_cl_min_F * 1e9).toFixed(1)} nF; high clamp ripple voltage increases Q_MAIN/Q_AUX peak stress.`
      });
    }

    // Core Magnetics Sizing via shared designMagnetics
    const mag = suite.designMagnetics({
      l_m_H: l_mag_H,
      i_rms_tot: i_pri_rms + i_sec_rms / nps,
      i_pri_rms,
      i_sec_rms,
      ns_np: 1.0 / nps,
      i_pk: Math.max(i_mag_pk, i_pri_pk * 0.5),
      f_sw,
      b_max_T: inp.b_max_T > 0 ? inp.b_max_T : 0.25,
      ae_mm2_override: inp.core_ae_mm2,
      ve_mm3_override: inp.core_ve_mm3,
      k_u_override: inp.k_u
    });
    const r_dc_pri_ohm = inp.r_dc_pri_mohm > 0 ? inp.r_dc_pri_mohm / 1000.0 : mag.r_dc_pri_mohm / 1000.0;
    const r_dc_sec_ohm = inp.r_dc_sec_mohm > 0 ? inp.r_dc_sec_mohm / 1000.0 : mag.r_dc_sec_mohm / 1000.0;
    const p_xfmr_cu = i_pri_rms * i_pri_rms * r_dc_pri_ohm + i_sec_rms * i_sec_rms * r_dc_sec_ohm;
    const b_ac_T = Math.max(0.01, (v_in_nom * d_nom_op) / (2 * Math.max(1, mag.n_pri) * (mag.core.ae_mm2 * 1e-6) * f_sw));
    const p_core_est_W = 0.045 * Math.pow(f_sw / 100e3, 1.45) * Math.pow(b_ac_T / 0.1, 2.5) * (mag.core.ve_mm3 / 1000.0);
    const p_xfmr_core = inp.xfmr_p_core_W > 0 ? inp.xfmr_p_core_W : p_core_est_W;
    const p_xfmr_tot = p_xfmr_cu + p_xfmr_core;
    if (b_ac_T > 0.28 || mag.b_pk_mT > 320) {
      validation_flags.push({
        type: 'warning',
        title: 'Transformer Core Flux Saturation Margin Tight',
        message: `Flux swing dB = ${b_ac_T.toFixed(3)} T (B_pk = ${mag.b_pk_mT} mT) with Ae = ${mag.core.ae_mm2} mm^2 exceeds 0.28 T ferrite target.`
      });
    }

    // 6. ZVS Transition Analysis (SLUA303 Eqs. 66-78)
    const l_lkg_H = inp.l_lkg_nH * 1e-9;
    const l_ext_H = inp.l_ext_nH * 1e-9;
    const l_res_H = l_mag_H + l_lkg_H + l_ext_H;
    const c_oss_sec_eq_F = isSr ? (inp.sr_coss_pF * 1e-12 * inp.sr_parallel) / (nps * nps) : 0.0;
    const c_res_F = (4.0 / 3.0) * (inp.q_main_coss_pF * 1e-12 + inp.q_aux_coss_pF * 1e-12 + c_oss_sec_eq_F) + inp.c_w_pF * 1e-12;
    const e_cap_zvs_uJ = 0.5 * c_res_F * Math.pow(v_in_max + v_cl_max, 2) * 1e6;
    const e_ind_full_uJ = (0.5 * l_mag_H * i_mag_pk * i_mag_pk + 0.5 * (l_lkg_H + l_ext_H) * Math.pow(i_out / nps, 2)) * 1e6;
    const i_mag_zvs_noload = Math.sqrt((c_res_F * Math.pow(v_in_max + v_cl_max, 2)) / l_mag_H);
    const omega_r = Math.PI / Math.sqrt(l_res_H * c_res_F);
    const t_delay_opt_ns = (Math.PI / (2.0 * omega_r)) * 1e9;
    const zvs_full_load_ok = e_ind_full_uJ >= e_cap_zvs_uJ;
    const zvs_noload_ok = i_mag_pk >= i_mag_zvs_noload * 0.85;
    const l_ext_min_nH = zvs_full_load_ok
      ? 0.0
      : Math.max(0.0, (((c_res_F * Math.pow(v_in_max + v_cl_max, 2) - l_mag_H * i_mag_pk * i_mag_pk) / Math.pow(Math.max(0.1, i_out / nps), 2)) - l_lkg_H) * 1e9);

    if (!zvs_full_load_ok) {
      validation_flags.push({
        type: 'warning',
        title: 'Insufficient Inductive Energy for Full-Load ZVS',
        message: `E_ind (${e_ind_full_uJ.toFixed(1)} uJ) < E_cap (${e_cap_zvs_uJ.toFixed(1)} uJ). Add >= ${l_ext_min_nH.toFixed(0)} nH external resonant L_ext or reduce L_mag to recover Q_MAIN ZVS.`
      });
    }

    // 7. Primary Switch, Aux Clamp & Secondary Rectifier Losses
    const p_qmain_cond = i_qmain_rms * i_qmain_rms * (inp.q_main_rds_mohm / 1000.0);
    // Partial turn-on loss only when ZVS is incomplete + capacitive discharge if hard-switched + gate drive
    const zvsOverlapFrac = zvs_full_load_ok ? 0.15 : 0.65;
    const p_qmain_sw = ((v_cl_at_vmin * zvsOverlapFrac * (i_pri_pk - i_mag_pk) * f_sw * (inp.q_main_qg_nC * 1e-9)) / (2.0 * inp.i_drv_A)) +
      0.5 * (inp.q_main_coss_pF * 1e-12 + inp.q_aux_coss_pF * 1e-12) * v_cl_at_vmin * v_cl_at_vmin * f_sw * (zvs_noload_ok ? 0.25 : 1.0);
    const p_qaux_cond = i_qaux_rms * i_qaux_rms * (inp.q_aux_rds_mohm / 1000.0);
    const p_drv_pri = (inp.q_main_qg_nC + inp.q_aux_qg_nC) * 1e-9 * 12.0 * f_sw;
    const r_aux_drv_kohm = 1.0;
    const c_aux_drv_uF = (100.0 / (r_aux_drv_kohm * 1000.0 * f_sw)) * 1e6;

    let p_rect_tot = 0.0;
    let p_rect_noncond = 0.0;
    let p_qf_single = 0.0;
    let p_qr_single = 0.0;
    let n_qf_rec = 1;
    let n_qr_rec = 1;
    if (isSr) {
      const nPar = Math.max(1, inp.sr_parallel);
      const t_r_qf = ((inp.sr_qg_nC * 1e-9) * 3.0) / Math.max(1.0, v_sec_fwd_min);
      const p_sw_qf_total = Math.max(v_sec_rst_max, 2.0) * i_lo_val_vmin * t_r_qf * f_sw * 0.5;
      const p_bd_qf_total = 1.0 * i_qf_rms * f_sw * 50e-9;
      const p_bd_qr_total = 1.0 * i_qr_rms * f_sw * 150e-9;

      p_qf_single = (p_sw_qf_total + p_bd_qf_total) / nPar + Math.pow(i_qf_rms / nPar, 2) * (inp.sr_rds_mohm / 1000.0);
      p_qr_single = p_bd_qr_total / nPar + Math.pow(i_qr_rms / nPar, 2) * (inp.sr_rds_mohm / 1000.0);

      // Find minimum parallel FET count so per-FET loss stays <= thermal limit (independent of guessed nPar)
      const calcQfPerFet = k => (p_sw_qf_total + p_bd_qf_total) / k + Math.pow(i_qf_rms / k, 2) * (inp.sr_rds_mohm / 1000.0);
      const calcQrPerFet = k => p_bd_qr_total / k + Math.pow(i_qr_rms / k, 2) * (inp.sr_rds_mohm / 1000.0);
      while (n_qf_rec < 8 && calcQfPerFet(n_qf_rec) > inp.sr_p_lim_W) n_qf_rec += 1;
      while (n_qr_rec < 8 && calcQrPerFet(n_qr_rec) > inp.sr_p_lim_W) n_qr_rec += 1;

      p_rect_noncond = p_sw_qf_total + p_bd_qf_total + p_bd_qr_total;
      p_rect_tot = (p_qf_single + p_qr_single) * nPar;
    } else {
      // Passive diodes D1 (conducts D) & D2 (conducts 1-D)
      p_rect_tot = i_out * inp.v_d_rect;
    }

    // 8. Current Sensing (CT 100:1 vs Primary Shunt) & Slope Comp
    const n_cs = isCt ? Math.max(10, inp.n_cs) : 1;
    const i_cs_cl_pk = i_pri_cl_pk / n_cs;
    const r_cs_max_ohm = inp.v_cs_limit / Math.max(1e-3, i_cs_cl_pk);
    const r_cs_used_ohm = inp.r_cs_mohm > 0
      ? inp.r_cs_mohm / 1000.0
      : (isCt ? Number((r_cs_max_ohm * 0.98).toFixed(2)) : findStandardSenseMohm(r_cs_max_ohm * 1000.0 * 0.90) / 1000.0);
    const p_rcs = Math.pow(i_pri_rms / n_cs, 2) * r_cs_used_ohm;
    const p_tcs_tot = isCt
      ? p_rcs + Math.pow(i_pri_rms, 2) * 0.006 + Math.pow(i_pri_rms / n_cs, 2) * 5.5 + 0.6 * (i_pri_rms / n_cs)
      : p_rcs;
    const r_reset_ct_ohm = isCt
      ? ((inp.v_cs_limit + 0.6) * d_max_op * n_cs) / Math.max(0.05, (1.0 - d_max_op) * i_mag_pp)
      : 0.0;

    // Slope Compensation ramp dVL/dt referred to CS pin (SLUA535A Eqs. 113-116)
    const dv_l_dt_V_us = ((v_in_min / nps - v_out) * r_cs_used_ohm) / (nps * (l_out_H * 1e6) * n_cs);
    const v_slope_needed_V = (d_max_op / (f_sw * 1e-6)) * inp.slope_m * Math.max(0.001, dv_l_dt_V_us);

    // 9. Input Capacitor (active-clamp bipolar magnetizing current during 1-D has zero DC offset)
    const i_in_dc = p_out / (eff * v_in_min);
    const delta_v_in = Math.max(0.1, v_in_min * (inp.delta_vin_pct / 100.0));
    const integ_on = (Math.pow(i_in_dc - i_pri_ped, 2) + Math.pow(d_slope_pri, 2) / 12.0) * d_max_op;
    const integ_off = (i_in_dc * i_in_dc + (i_mag_pp * i_mag_pp) / 12.0) * (1.0 - d_max_op);
    const i_cin_rms = Math.sqrt(integ_on + integ_off);
    const q_in_on = Math.max(1e-8, Math.abs(i_pri_ped - i_in_dc) * (d_max_op / f_sw));
    const c_in_min_F = q_in_on / delta_v_in;
    const c_in_rec_uF = Math.max(2.2, Number((c_in_min_F * 1e6 * 1.5).toFixed(1)));
    const esr_in_max_mohm = (delta_v_in / Math.max(0.1, i_pri_pk + i_mag_pk)) * 1000.0;
    const v_cin_rating = std.findStandardVoltageRating(v_in_max, 1.35);

    // 10. Coupled Bootstrap Bias Winding (startup UVLO 12.5 V)
    const n_boot = Math.max(1, Math.round((13.0 + 0.5) / v_out));
    const v_boot = n_boot * v_out - 0.5;
    const c_boot_min_nF = (500e-6 * (1.0 - d_min_op) / (f_sw * Math.max(0.2, Math.abs(v_boot - 12.5)))) * 1e9;

    // 11. Full Power Loss & Load Efficiency Sweep
    const p_loss_full = p_lout_cu + p_rect_tot + p_xfmr_tot + p_qmain_cond + p_qmain_sw + p_qaux_cond + p_drv_pri + p_tcs_tot;
    const eff_calc = p_out / (p_out + p_loss_full);

    const lossCurve = [];
    const srParCount = Math.max(1, inp.sr_parallel);
    const delta_i_lo_nom = (v_out / (l_out_H * f_sw)) * (1.0 - d_nom_op);
    const d_slope_nom = (delta_i_lo_nom / nps) + i_mag_pp;
    const v_cl_nom = v_in_nom / Math.max(0.10, 1.0 - d_nom_op);
    const p_coss_nom_base = 0.5 * (inp.q_main_coss_pF * 1e-12 + inp.q_aux_coss_pF * 1e-12) * v_cl_nom * v_cl_nom * f_sw;
    for (let i = 1; i <= 20; i++) {
      const frac = i / 20;
      const i_ld = Math.max(0.2, i_out * frac);
      const p_ld = v_out * i_ld;
      const l_cu = (i_ld * i_ld + (delta_i_lo_nom * delta_i_lo_nom) / 12.0) * (inp.l_out_dcr_mohm / 1000.0);
      const qm_rms = Math.sqrt(d_nom_op * (Math.pow(i_ld / nps, 2) + (d_slope_nom * d_slope_nom) / 12.0));
      const p_qm_coss = p_coss_nom_base * (frac < 0.35 && !zvs_noload_ok ? 1.0 : 0.25);
      const qm_tot = qm_rms * qm_rms * (inp.q_main_rds_mohm / 1000.0) + p_qmain_sw * frac + p_qm_coss + p_qaux_cond;
      const sr_l = isSr
        ? (i_ld * i_ld + (delta_i_lo_nom * delta_i_lo_nom) / 12.0) * ((inp.sr_rds_mohm / 1000.0) / srParCount) + p_rect_noncond * frac
        : i_ld * inp.v_d_rect;
      const xf_l = p_xfmr_core + qm_rms * qm_rms * r_dc_pri_ohm + (i_ld * i_ld * d_nom_op) * r_dc_sec_ohm;
      const cs_l = isCt
        ? Math.pow(qm_rms / n_cs, 2) * (r_cs_used_ohm + 5.5) + qm_rms * qm_rms * 0.006 + 0.6 * (qm_rms / n_cs)
        : qm_rms * qm_rms * r_cs_used_ohm;
      const p_tot = l_cu + qm_tot + sr_l + xf_l + p_drv_pri + cs_l;
      lossCurve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    // 12. Control Loop & Clamp Resonance Bode
    const comp = calculateControlLoop({
      v_out, i_out, f_sw, nps, n_cs, r_cs_ohm: r_cs_used_ohm,
      l_mag_H, c_cl_F, r_dc_pri_ohm, d_max_op,
      c_out_F: c_out_rec_uF * 1e-6, r_esr_mohm: inp.r_esr_mohm,
      opto_ctr: inp.opto_ctr, r_fb_top_kohm: inp.r_top_kohm,
      f_opto_pole_khz: inp.f_opto_pole_khz, f_c_override_khz: inp.f_c_comp_khz
    });

    if (comp.f_c_hz > comp.f_cl_hz / 3.5) {
      validation_flags.push({
        type: 'warning',
        title: 'Crossover Approaching Active Clamp Double-Pole f_CL',
        message: `Crossover f_c (${(comp.f_c_hz / 1000).toFixed(1)} kHz) exceeds f_CL/3.5 (${(comp.f_cl_hz / 3500).toFixed(1)} kHz). Lower f_c <= f_CL/5 or reduce C_cl*L_mag product to preserve loop stability.`
      });
    }
    if (comp.phase_margin_deg < 42.0) {
      validation_flags.push({
        type: 'warning',
        title: 'Low Loop Phase Margin (< 42 deg)',
        message: `Estimated phase margin is ${comp.phase_margin_deg.toFixed(1)} deg at f_c=${(comp.f_c_hz / 1000).toFixed(1)} kHz. Reduce f_c or verify opto pole.`
      });
    }

    const bom = [
      {
        stage: 'Transformer',
        component: 'Active Clamp Power Transformer (T1)',
        calculated_stress: `Np/Ns = ${nps.toFixed(2)}:1, L_mag = ${l_mag_uH.toFixed(1)} uH, I_pk = ${i_pri_pk.toFixed(2)} A`,
        recommended_part: `${mag.core.name} / Planar Core (${mag.n_pri}:${mag.n_sec}T, I_sat >= ${Math.ceil(i_pri_cl_pk * 1.25)} A)`,
        notes: `Flux reset via V_RESET = ${v_reset_at_vmin.toFixed(1)} V; copper + core loss = ${p_xfmr_tot.toFixed(2)} W`
      },
      {
        stage: 'Primary',
        component: 'Main Switching MOSFET (Q_MAIN)',
        calculated_stress: `V_CL(max) = ${v_cl_max.toFixed(1)} V, I_rms = ${i_qmain_rms.toFixed(2)} A, I_pk = ${i_pri_pk.toFixed(2)} A`,
        recommended_part: `N-Ch MOSFET (V_ds >= ${v_fet_rec} V, R_ds <= ${inp.q_main_rds_mohm} mOhm)`,
        notes: `${zvs_full_load_ok ? 'ZVS turn-on achieved at full load' : 'Partial ZVS'}; turn-off clamped smoothly into C_cl`
      },
      {
        stage: 'Primary',
        component: 'Active Clamp P-Ch MOSFET (Q_AUX)',
        calculated_stress: `V_CL(max) = ${v_cl_max.toFixed(1)} V, I_rms = ${i_qaux_rms.toFixed(2)} A (I_mag = +/-${i_mag_pk.toFixed(2)} A)`,
        recommended_part: `P-Ch MOSFET (V_ds >= ${v_fet_rec} V, low Q_g <= ${inp.q_aux_qg_nC} nC) + 1k/${c_aux_drv_uF.toFixed(2)}uF gate shifter`,
        notes: 'Carries magnetizing reset current only; prioritizes low Q_g over R_ds(on)'
      },
      {
        stage: 'Primary',
        component: 'Active Clamp Capacitor (C_CL)',
        calculated_stress: `C >= ${(c_cl_min_F * 1e9).toFixed(1)} nF, V_CL(max) = ${v_cl_max.toFixed(1)} V, f_CL(min) = ${(f_cl_hz / 1000).toFixed(1)} kHz`,
        recommended_part: `${c_cl_chosen_nF} nF / ${v_ccl_rating} V C0G/X7R Film or MLCC`,
        notes: 'Keep close to Q_AUX & T1 primary dot for low-inductance reset loop'
      },
      {
        stage: 'Secondary',
        component: isSr ? 'Self-Driven Sync Rectifiers (Q_F & Q_R)' : 'Forward & Freewheel Diodes (D1, D2)',
        calculated_stress: isSr
          ? `V_gs(QF) ${v_sec_fwd_min.toFixed(1)}-${v_sec_fwd_max.toFixed(1)} V, V_gs(QR) ${v_sec_rst_min.toFixed(1)}-${v_sec_rst_max.toFixed(1)} V, I_rms ${i_qr_rms.toFixed(1)} A`
          : `V_PIV(D1/D2) = ${v_sec_rst_max.toFixed(1)} / ${v_sec_fwd_max.toFixed(1)} V, I_lo_pk = ${i_lo_pk.toFixed(1)} A`,
        recommended_part: isSr
          ? `${n_qf_rec}x Q_F + ${n_qr_rec}x Q_R N-Ch (V_ds >= ${v_sec_rec} V, <= ${inp.sr_rds_mohm} mOhm)`
          : `2x Schottky Rectifier (V_rrm >= ${v_sec_rec} V, I_f >= ${Math.ceil(i_out * 1.5)} A)`,
        notes: isSr ? `Estimated total SR loss = ${p_rect_tot.toFixed(2)} W` : `Estimated diode loss = ${p_rect_tot.toFixed(2)} W`
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Inductor (L_O)',
        calculated_stress: `L >= ${(l_out_min_H * 1e6).toFixed(2)} uH, dI = ${delta_i_lo_max.toFixed(2)} A, I_pk(lim) = ${i_lo_pk_lim.toFixed(1)} A`,
        recommended_part: `${l_out_chosen_uH.toFixed(2)} uH Power Inductor (I_rms >= ${Math.ceil(i_lo_rms)} A, I_sat >= ${Math.ceil(i_lo_pk_lim * 1.15)} A, DCR <= ${inp.l_out_dcr_mohm} mOhm)`,
        notes: n_boot > 1 ? `Optional 1:${n_boot} coupled aux winding gives ~${v_boot.toFixed(1)} V bootstrap bias` : 'Low-DCR planar or shielded ferrite choke'
      },
      {
        stage: 'Secondary',
        component: 'Output Filter Capacitor Bank (C_out)',
        calculated_stress: `C >= ${(c_out_min_F * 1e6).toFixed(0)} uF (Tran ${(c_out_tran_F * 1e6).toFixed(0)} uF), ESR <= ${esr_out_max_mohm.toFixed(1)} mOhm`,
        recommended_part: `${c_out_rec_uF} uF / ${v_cout_rating} V Low-ESR Polymer + MLCC`,
        notes: `Transient cap sized for ${delta_i_step.toFixed(1)} A step <= ${(delta_v_os * 1000).toFixed(0)} mV overshoot`
      },
      {
        stage: 'Primary',
        component: isCt ? `Current Sense XFMR (${n_cs}:1) + Burden R_cs` : 'Current Sense Shunt (R_cs)',
        calculated_stress: `I_pri(CL) = ${i_pri_cl_pk.toFixed(2)} A -> R_cs = ${(r_cs_used_ohm * (isCt ? 1 : 1000)).toFixed(isCt ? 2 : 0)} ${isCt ? 'Ohm' : 'mOhm'}, Loss = ${(p_tcs_tot * 1000).toFixed(0)} mW`,
        recommended_part: isCt
          ? `${n_cs}:1 CS XFMR + ${r_cs_used_ohm.toFixed(2)} Ohm burden + ${r_reset_ct_ohm.toFixed(0)} Ohm reset`
          : `${(r_cs_used_ohm * 1000).toFixed(0)} mOhm Low-ESL Shunt (>= ${Math.max(0.5, Number((p_tcs_tot * 2).toFixed(1)))} W)`,
        notes: `Peak threshold ${inp.v_cs_limit} V; slope ramp dV_L/dt = ${(dv_l_dt_V_us * 1000).toFixed(1)} mV/us`
      },
      {
        stage: 'Primary',
        component: 'Input Filter Capacitor Bank (C_in)',
        calculated_stress: `C >= ${(c_in_min_F * 1e6).toFixed(2)} uF, I_Cin(rms) = ${i_cin_rms.toFixed(2)} A, ESR <= ${esr_in_max_mohm.toFixed(0)} mOhm`,
        recommended_part: `${c_in_rec_uF} uF / ${v_cin_rating} V Low-ESR X7R MLCC Bank`,
        notes: 'Includes active-clamp reset magnetizing current during 1-D'
      }
    ];

    return {
      inputs: inp,
      validation_flags,
      ActiveClampForward: {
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
        v_cl_at_vmin,
        v_cl_at_vmax,
        v_cl_max,
        v_cl_min,
        v_reset_at_vmin,
        v_reset_at_vmax,
        v_sec_fwd_min,
        v_sec_fwd_max,
        v_sec_rst_min,
        v_sec_rst_max,
        v_fet_rec,
        v_sec_rec,
        l_mag_uH,
        i_mag_pp,
        i_mag_pk,
        i_pri_val,
        i_pri_pk,
        i_pri_cl_pk,
        i_qmain_rms,
        i_qaux_rms,
        i_pri_rms,
        i_qf_rms,
        i_qr_rms,
        c_cl_min_nF: c_cl_min_F * 1e9,
        c_cl_chosen_nF,
        v_ccl_rating,
        f_cl_hz,
        mag,
        r_dc_pri_ohm,
        r_dc_sec_ohm,
        p_xfmr_cu,
        p_xfmr_core,
        p_xfmr_tot,
        l_res_uH: l_res_H * 1e6,
        c_res_pF: c_res_F * 1e12,
        e_cap_zvs_uJ,
        e_ind_full_uJ,
        i_mag_zvs_noload,
        t_delay_opt_ns,
        zvs_full_load_ok,
        zvs_noload_ok,
        l_ext_min_nH,
        p_qmain_cond,
        p_qmain_sw,
        p_qaux_cond,
        p_drv_pri,
        c_aux_drv_uF,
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
        dv_l_dt_V_us,
        v_slope_needed_V,
        i_in_dc,
        i_cin_rms,
        c_in_min_uF: c_in_min_F * 1e6,
        c_in_rec_uF,
        esr_in_max_mohm,
        v_cin_rating,
        n_boot,
        v_boot,
        c_boot_min_nF,
        p_loss_full,
        eff_calc,
        comp,
        stressCurve,
        lossCurve,
        waveform: {
          isSr,
          vin: v_in_min,
          v_in_max,
          v_out,
          nps,
          d: d_max_op,
          d_vmax: d_min_op,
          v_cl_at_vmax,
          v_sec_fwd_vmax: v_in_max / nps,
          v_sec_rst_vmax: v_reset_at_vmax / nps,
          i_in_dc,
          i_mag_pk,
          i_pri_val,
          i_pri_pk: i_pri_pk_vmin,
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

    const rect_mode = raw.rect_mode === 'diode' ? 'diode' : 'sr';
    const cs_mode = raw.cs_mode === 'shunt' ? 'shunt' : 'ct';
    const v_in_nom = numOr(raw.v_in_nom, Number(((v_in_min + v_in_max) / 2.0).toFixed(1)));
    const i_out_lim = numOr(raw.i_out_lim, 0.0);
    const f_sw_khz = numOr(raw.f_sw_khz, rect_mode === 'diode' ? 200.0 : 250.0);
    const d_max_target_pct = numOr(raw.d_max_target_pct, 60.0);
    const eff_pct = numOr(raw.eff_pct, rect_mode === 'diode' ? 88.0 : 90.0);
    const k_ind_pct = numOr(raw.k_ind_pct, 16.0);
    const t_dead_pct = numOr(raw.t_dead_pct, 3.0);
    const nps_override = numOr(raw.nps_override, 0.0);
    const l_out_chosen_uH = numOr(raw.l_out_chosen_uH, 0.0);
    const l_mag_uH = numOr(raw.l_mag_uH, 0.0);
    const c_cl_chosen_nF = numOr(raw.c_cl_chosen_nF, 0.0);
    const l_lkg_nH = numOr(raw.l_lkg_nH, 190.0);
    const l_ext_nH = numOr(raw.l_ext_nH, 0.0);
    const c_w_pF = numOr(raw.c_w_pF, 90.0);
    const q_main_rds_mohm = numOr(raw.q_main_rds_mohm, 41.0);
    const q_main_qg_nC = numOr(raw.q_main_qg_nC, 35.0);
    const q_main_coss_pF = numOr(raw.q_main_coss_pF, 150.0);
    const q_aux_rds_mohm = numOr(raw.q_aux_rds_mohm, 240.0);
    const q_aux_qg_nC = numOr(raw.q_aux_qg_nC, 35.0);
    const q_aux_coss_pF = numOr(raw.q_aux_coss_pF, 30.0);
    const i_drv_A = numOr(raw.i_drv_A, 2.0);
    const margin_v_fet = numOr(raw.margin_v_fet, 1.35);
    const margin_v_sec = numOr(raw.margin_v_sec, 1.5);
    const sr_rds_mohm = numOr(raw.sr_rds_mohm, 3.3);
    const sr_qg_nC = numOr(raw.sr_qg_nC, 33.0);
    const sr_coss_pF = numOr(raw.sr_coss_pF, 1200.0);
    const sr_parallel = Math.max(1, Math.round(numOr(raw.sr_parallel, 2)));
    const sr_p_lim_W = numOr(raw.sr_p_lim_W, 1.25);
    const v_d_rect = numOr(raw.v_d_rect, 0.45);
    const l_out_dcr_mohm = numOr(raw.l_out_dcr_mohm, 2.5);
    const delta_vout_pp = numOr(raw.delta_vout_mv, 0.0) / 1000.0;
    const r_esr_mohm = numOr(raw.r_esr_mohm, 5.0);
    const c_out_chosen_uF = numOr(raw.c_out_chosen_uF, 0.0);
    const delta_i_step = numOr(raw.delta_i_step, 0.0);
    const delta_v_os = numOr(raw.delta_v_os_mv, 0.0) / 1000.0;
    const delta_vin_pct = numOr(raw.delta_vin_pct, 5.0);
    const n_cs = numOr(raw.n_cs, 100.0);
    const v_cs_limit = numOr(raw.v_cs_limit, 0.43);
    const r_cs_mohm = numOr(raw.r_cs_mohm, 0.0);
    const slope_m = numOr(raw.slope_m, 0.75);
    const r_dc_pri_mohm = numOr(raw.r_dc_pri_mohm, 0.0);
    const r_dc_sec_mohm = numOr(raw.r_dc_sec_mohm, 0.0);
    const xfmr_p_core_W = numOr(raw.xfmr_p_core_W, 0.0);
    const opto_ctr = numOr(raw.opto_ctr, 2.0);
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
      k_ind_pct,
      t_dead_pct,
      nps_override,
      l_out_chosen_uH,
      l_mag_uH,
      c_cl_chosen_nF,
      l_lkg_nH,
      l_ext_nH,
      c_w_pF,
      q_main_rds_mohm,
      q_main_qg_nC,
      q_main_coss_pF,
      q_aux_rds_mohm,
      q_aux_qg_nC,
      q_aux_coss_pF,
      i_drv_A,
      margin_v_fet,
      margin_v_sec,
      sr_rds_mohm,
      sr_qg_nC,
      sr_coss_pF,
      sr_parallel,
      sr_p_lim_W,
      v_d_rect,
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
      f_c_comp_khz,
      core_ae_mm2: numOr(raw.core_ae_mm2, 0.0),
      core_ve_mm3: numOr(raw.core_ve_mm3, 0.0),
      b_max_T: numOr(raw.b_max_T, 0.0),
      k_u: numOr(raw.k_u, 0.0)
    };
  }

  function formatViewModel(data) {
    const af = data.ActiveClampForward;
    const bom = data.BOM;
    const inp = data.inputs;

    const okBanner = {
      type: 'ok',
      title: `Active Clamp Forward (${af.isSr ? 'Sync SR' : 'Diode'}) Verified`,
      message: `Np/Ns = ${af.nps.toFixed(2)}:1, D = ${(af.d_min_op * 100).toFixed(1)}%-${(af.d_max_op * 100).toFixed(1)}%, V_CL(max) = ${af.v_cl_max.toFixed(1)} V (Rec >= ${af.v_fet_rec} V), L_o = ${af.l_out_chosen_uH.toFixed(2)} uH, C_cl = ${af.c_cl_chosen_nF} nF (f_CL = ${(af.f_cl_hz / 1000).toFixed(1)} kHz), ${af.zvs_full_load_ok ? 'ZVS OK' : 'Partial ZVS'}.`
    };

    const metrics = [
      {
        title: 'XFMR & Active Duty',
        value: `${af.nps.toFixed(2)} : 1`,
        unit: `${(af.d_min_op * 100).toFixed(1)}-${(af.d_max_op * 100).toFixed(1)}%`,
        subtext: `L_mag = ${af.l_mag_uH.toFixed(1)} uH | I_mag +/-${af.i_mag_pk.toFixed(2)} A`
      },
      {
        title: 'Clamp & Q_MAIN / Q_AUX Stress',
        value: `${af.v_cl_max.toFixed(1)} V`,
        unit: `>= ${af.v_fet_rec} V`,
        subtext: `C_cl = ${af.c_cl_chosen_nF} nF | f_CL ${(af.f_cl_hz / 1000).toFixed(1)} kHz | ${af.zvs_full_load_ok ? 'ZVS OK' : 'Partial ZVS'}`
      },
      {
        title: af.isSr ? 'Sync Rectifiers (Q_F / Q_R)' : 'Output Diodes (D1 / D2)',
        value: af.isSr ? `${af.n_qf_rec}x / ${af.n_qr_rec}x` : `${af.v_sec_fwd_max.toFixed(1)} V`,
        unit: `>= ${af.v_sec_rec} V`,
        subtext: af.isSr
          ? `Vgs(QF) ${af.v_sec_fwd_min.toFixed(1)}-${af.v_sec_fwd_max.toFixed(1)}V | I_QR ${af.i_qr_rms.toFixed(1)}A`
          : `V_D1(rst) ${af.v_sec_rst_max.toFixed(1)} V | Loss ${af.p_rect_tot.toFixed(2)} W`
      },
      {
        title: 'Output Stage & Est. Eff',
        value: `${af.l_out_chosen_uH.toFixed(2)} uH / ${af.c_out_rec_uF} uF`,
        unit: `${(af.eff_calc * 100).toFixed(1)}%`,
        subtext: `ESR <= ${af.esr_out_max_mohm.toFixed(1)} mOhm | Loss ${af.p_loss_full.toFixed(2)} W`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const coreRows = [
      rowSpec('Transformer Turns Ratio & Operating Duty', 'Np:Ns / D', `${af.nps.toFixed(2)}:1 | ${(af.d_min_op * 100).toFixed(1)}%-${(af.d_max_op * 100).toFixed(1)}%`, `V_s_min >= ${(af.v_in_min / af.nps).toFixed(2)} V (allows ${inp.t_dead_pct}% dead-time)`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `Vin_max = ${inp.v_in_max} V`, `Vout = ${af.v_out} V`, `D_target = ${(inp.d_max_target * 100).toFixed(0)}%`, `Np/Ns = ${af.nps.toFixed(2)}`],
        formula: 'V_s(min) = V_out / (D_max - t_dead/Ts); Np/Ns = Vin_min / V_s(min); D(Vin) = Vout_eff*(Np/Ns) / Vin',
        calc: `Ideal Np/Ns = ${af.nps_ideal.toFixed(2)} -> Used ${af.nps.toFixed(2)}:1 | D_max = ${(af.d_max_op * 100).toFixed(1)}%, D_min = ${(af.d_min_op * 100).toFixed(1)}%`
      }),
      rowSpec('Active Clamp Voltage & Reset Envelope', 'V_CL / V_RESET', `${af.v_cl_min.toFixed(1)}..${af.v_cl_max.toFixed(1)} V`, `V_reset = ${af.v_reset_at_vmax.toFixed(1)}..${af.v_reset_at_vmin.toFixed(1)} V | FET >= ${af.v_fet_rec} V`, {
        params: [`Vin_min = ${inp.v_in_min} V`, `Vin_max = ${inp.v_in_max} V`, `Margin = ${inp.margin_v_fet}x`, `D_max = ${af.d_max_op.toFixed(3)}`],
        formula: 'V_CL = Vin / (1 - D); V_RESET = Vin * D / (1 - D) [U-shaped over line extremes]',
        calc: `@Vin(min): V_CL=${af.v_cl_at_vmin.toFixed(1)}V, V_rst=${af.v_reset_at_vmin.toFixed(1)}V | @Vin(max): V_CL=${af.v_cl_at_vmax.toFixed(1)}V, V_rst=${af.v_reset_at_vmax.toFixed(1)}V`
      }),
      rowSpec('Active Clamp Capacitor & Resonance f_CL', 'C_cl / f_CL', `${af.c_cl_chosen_nF} nF / ${(af.f_cl_hz / 1000).toFixed(1)} kHz`, `Min >= ${af.c_cl_min_nF.toFixed(1)} nF (${af.v_ccl_rating} V) | Gate shifter 1k/${af.c_aux_drv_uF.toFixed(2)} uF`, {
        params: [`L_mag = ${af.l_mag_uH.toFixed(1)} uH`, `D_min = ${af.d_min_op.toFixed(3)}`, `D_max = ${af.d_max_op.toFixed(3)}`, `f_sw = ${(f_swK(inp)).toFixed(0)} kHz`],
        formula: 'C_cl > 10*(1-D_min)^2 / (L_mag*(2*pi*f_sw)^2); f_CL = (1 - D_max) / (2*pi*sqrt(L_mag * C_cl))',
        calc: `C_cl >= ${af.c_cl_min_nF.toFixed(1)} nF -> ${af.c_cl_chosen_nF} nF/${af.v_ccl_rating}V | f_CL(min) = ${(af.f_cl_hz / 1000).toFixed(1)} kHz`
      }),
      rowSpec('Primary Magnetizing & Switch RMS Currents', 'I_pri(pk) / I_rms', `${af.i_pri_pk.toFixed(2)} A / ${af.i_pri_rms.toFixed(2)} A`, `Q_MAIN ${af.i_qmain_rms.toFixed(2)} A | Q_AUX ${af.i_qaux_rms.toFixed(2)} A | I_mag +/-${af.i_mag_pk.toFixed(2)} A`, {
        params: [`L_mag = ${af.l_mag_uH.toFixed(1)} uH`, `Np/Ns = ${af.nps.toFixed(2)}`, `I_out = ${af.i_out} A`, `dI_Lo = ${af.delta_i_lo_min.toFixed(2)} A`],
        formula: 'I_mag_pp = Vin*D/(f_sw*L_mag); I_pri_pk = (I_o + dI_Lo/2)/N + I_mag_pp/2; I_aux_rms = (I_mag/2)*sqrt((1-D)/3)',
        calc: `I_pk=${af.i_pri_pk.toFixed(2)}A (CL ${af.i_pri_cl_pk.toFixed(2)}A) | Q_MAIN=${af.i_qmain_rms.toFixed(2)}A, Q_AUX=${af.i_qaux_rms.toFixed(2)}A`
      }),
      rowSpec('ZVS Transition Energy & Dead-Time Margin', 'E_ind / E_cap / t_del', `${af.e_ind_full_uJ.toFixed(1)} / ${af.e_cap_zvs_uJ.toFixed(1)} uJ`, `${af.zvs_full_load_ok ? 'Full-load ZVS met' : `Add >= ${af.l_ext_min_nH.toFixed(0)} nH L_ext`} | t_del ~ ${af.t_delay_opt_ns.toFixed(0)} ns`, {
        params: [`L_mag = ${af.l_mag_uH.toFixed(1)} uH`, `L_lkg = ${inp.l_lkg_nH} nH`, `L_ext = ${inp.l_ext_nH} nH`, `C_w = ${inp.c_w_pF} pF`, `L_res = ${af.l_res_uH.toFixed(1)} uH`, `C_res = ${af.c_res_pF.toFixed(0)} pF`, `I_mag(0-load min) = ${af.i_mag_zvs_noload.toFixed(2)} A`],
        formula: 'E_ind = 0.5*L_m*(I_m/2)^2 + 0.5*(L_lk+L_ext)*(I_o/N)^2 > 0.5*C_R*(Vin+V_CL)^2; t_del = 0.5*sqrt(L_R*C_R)',
        calc: `Full load: ${af.e_ind_full_uJ.toFixed(1)} uJ vs ${af.e_cap_zvs_uJ.toFixed(1)} uJ req | No-load ZVS ${af.zvs_noload_ok ? 'OK' : 'partial'} (${af.i_mag_pk.toFixed(2)}A vs ${af.i_mag_zvs_noload.toFixed(2)}A)`
      }),
      rowSpec('Output Inductor & Coupled Bootstrap Bias', 'L_O / I_rms / V_boot', `${af.l_out_chosen_uH.toFixed(2)} uH / ${af.i_lo_rms.toFixed(2)} A`, `dI = ${af.delta_i_lo_max.toFixed(2)} A (${((af.delta_i_lo_max / af.i_out) * 100).toFixed(1)}%) | Bias ~ ${af.v_boot.toFixed(1)} V (1:${af.n_boot})`, {
        params: [`L_min = ${af.l_out_min_uH.toFixed(2)} uH`, `dI/Io = ${inp.k_ind_pct}%`, `I_out = ${af.i_out} A`, `I_lim = ${af.i_out_lim} A`, `DCR = ${inp.l_out_dcr_mohm} mOhm`],
        formula: 'L_O = V_out*(1-D_min)/(dI*f_sw); I_Lo_rms = sqrt(I_o^2 + dI^2/12); V_boot = N_boot*V_out - 0.5 V',
        calc: `Min ${af.l_out_min_uH.toFixed(2)} uH -> Chosen ${af.l_out_chosen_uH.toFixed(2)} uH (I_pk_lim=${af.i_lo_pk_lim.toFixed(1)}A, P_cu=${af.p_lout_cu.toFixed(2)}W, C_boot>=${af.c_boot_min_nF.toFixed(1)}nF)`
      })
    ];

    const stressRows = [
      rowSpec(af.isSr ? 'Synchronous Rectifiers (Q_F & Q_R)' : 'Secondary Rectifiers (D1 & D2)', af.isSr ? 'V_gs / I_rms / Qty' : 'V_PIV / P_rect', af.isSr ? `${af.v_sec_fwd_min.toFixed(1)}-${af.v_sec_fwd_max.toFixed(1)}V | ${af.n_qf_rec}x/${af.n_qr_rec}x` : `${af.v_sec_fwd_max.toFixed(1)} / ${af.v_sec_rst_max.toFixed(1)} V`, af.isSr ? `Q_F ${af.i_qf_rms.toFixed(1)} A, Q_R ${af.i_qr_rms.toFixed(1)} A (${af.p_rect_tot.toFixed(2)} W)` : `D2=${af.v_sec_fwd_max.toFixed(1)}V (Vin/N), D1=${af.v_sec_rst_max.toFixed(1)}V (Vrst/N)`, {
        params: [
          ...(af.isSr ? [`SR R_ds = ${inp.sr_rds_mohm} mOhm`, `SR Qty = ${inp.sr_parallel}`, `P_lim = ${inp.sr_p_lim_W} W`] : [`V_f = ${inp.v_d_rect} V`]),
          `Margin_sec = ${inp.margin_v_sec}x`,
          `Vin/N = ${af.v_sec_fwd_min.toFixed(1)}..${af.v_sec_fwd_max.toFixed(1)} V`,
          `Sec Rec >= ${af.v_sec_rec} V`
        ],
        formula: af.isSr ? 'I_QF = I_o*sqrt(D_max); I_QR = I_o*sqrt(1-D_min); qty >= P_fet / P_lim' : 'V_D2 = Vin/N; V_D1 = (Vin/N)*(D/(1-D)); P_rect = I_out * V_d',
        calc: af.isSr ? `Q_F=${af.p_qf_single.toFixed(2)}W/FET (${af.n_qf_rec}x rec), Q_R=${af.p_qr_single.toFixed(2)}W/FET (${af.n_qr_rec}x rec)` : `Total Diode Loss = ${af.p_rect_tot.toFixed(2)} W -> Rec >= ${af.v_sec_rec} V`
      }),
      rowSpec('Output & Input Capacitor Banks', 'C_out / C_in', `${af.c_out_rec_uF} uF / ${af.c_in_rec_uF} uF`, `ESR_out <= ${af.esr_out_max_mohm.toFixed(1)} mOhm (${af.i_cout_rms.toFixed(2)} A) | I_Cin = ${af.i_cin_rms.toFixed(2)} A`, {
        params: [`C_out = ${af.c_out_rec_uF} uF`, `C_out ESR = ${inp.r_esr_mohm} mOhm`, `dV_out = ${(af.delta_v_out * 1000).toFixed(0)} mV`, `dI_step = ${(inp.delta_i_step > 0 ? inp.delta_i_step : af.i_out * 0.5).toFixed(1)} A`, `dV_os = ${((inp.delta_v_os > 0 ? inp.delta_v_os : af.v_out * 0.03) * 1000).toFixed(0)} mV`, `dV_in = ${inp.delta_vin_pct}%`],
        formula: 'C_rip = dI/(8*f*dV); C_tran = L_o*dI_step^2/(V_os^2 - V_o^2); I_Cin = rms(I_in - I_pri(D,1-D))',
        calc: `C_out >= ${af.c_out_min_uF.toFixed(0)} uF -> ${af.c_out_rec_uF} uF/${af.v_cout_rating}V | C_in >= ${af.c_in_min_uF.toFixed(2)} uF -> ${af.c_in_rec_uF} uF/${af.v_cin_rating}V`
      }),
      rowSpec(af.isCt ? `Current Sense XFMR (${af.n_cs}:1) & Slope` : 'Current Sense Shunt & Slope Comp', 'R_cs / P_cs / m', `${af.r_cs_used_ohm.toFixed(af.isCt ? 2 : 3)} Ohm / ${(af.p_tcs_tot * 1000).toFixed(0)} mW`, `I_cl=${af.i_pri_cl_pk.toFixed(2)}A | dV_L/dt=${(af.dv_l_dt_V_us * 1000).toFixed(1)} mV/us${af.isCt ? ` | R_rst=${af.r_reset_ct_ohm.toFixed(0)} Ohm` : ''}`, {
        params: [`V_cs = ${inp.v_cs_limit} V`, `N_cs = ${af.n_cs}:1`, `Slope m = ${inp.slope_m}`, `I_lim = ${af.i_out_lim} A`],
        formula: 'R_cs = V_cs*N_cs / I_pri(CL); dV_L/dt = ((Vin_min/N - V_out)*R_cs)/(N*L_o*N_cs)',
        calc: `R_max = ${af.r_cs_max_ohm.toFixed(3)} Ohm -> Used ${af.r_cs_used_ohm.toFixed(3)} Ohm | Slope ramp ${(af.v_slope_needed_V * 1000).toFixed(0)} mV`
      }),
      rowSpec('Transformer Core & Power Stage Losses', 'P_loss / eta', `${af.p_loss_full.toFixed(2)} W / ${(af.eff_calc * 100).toFixed(1)}%`, `Rect ${af.p_rect_tot.toFixed(2)} + L_o ${af.p_lout_cu.toFixed(2)} + XFMR ${af.p_xfmr_tot.toFixed(2)} + Q_M ${(af.p_qmain_cond + af.p_qmain_sw).toFixed(2)} + Q_A ${(af.p_qaux_cond + af.p_drv_pri).toFixed(2)} W`, {
        params: [`Ae = ${af.mag.core.ae_mm2} mm^2`, `Ve = ${af.mag.core.ve_mm3} mm^3`, `R_pri = ${(af.r_dc_pri_ohm * 1000).toFixed(1)} mOhm`, `P_core = ${af.p_xfmr_core.toFixed(2)} W`, `B_max = ${(af.mag.b_max_mT / 1000).toFixed(2)} T`],
        formula: 'P_loss = P_rect + P_Lout + P_xfmr(core+cu) + P_Qmain + P_Qaux + P_drv + P_CS',
        calc: `Total Stage Loss = ${af.p_loss_full.toFixed(2)} W -> Est. Efficiency = ${(af.eff_calc * 100).toFixed(1)}%`
      }),
      rowSpec('Feedback Plant & Type-2 Opto Compensation', 'f_c / R_fb / C_z / C_p', `${(af.comp.f_c_hz / 1000).toFixed(1)} kHz | ${af.comp.r_fb_kohm.toFixed(1)}k / ${af.comp.c_zero_nF.toFixed(0)}nF`, `PM = ${af.comp.phase_margin_deg.toFixed(1)} deg | R_opto=${af.comp.r_opto_ohm.toFixed(0)} Ohm | f_CL=${(af.comp.f_cl_hz / 1000).toFixed(1)} kHz`, {
        params: [`f_c = ${(af.comp.f_c_hz / 1000).toFixed(1)} kHz`, `R_top = ${inp.r_top_kohm} k`, `Opto CTR = ${inp.opto_ctr}`, `f_opto = ${inp.f_opto_pole_khz} kHz`, `K = ${af.comp.k_gain.toFixed(2)}`, `f_p(RC) = ${af.comp.f_p_filt_hz.toFixed(0)} Hz`],
        formula: 'G_co = K * (1+s*Co*Resr)/(1+s*(Rl+Resr)*Co) * G_cl(s); crossover f_c <= f_CL / 5',
        calc: `R_top=${af.comp.r_top_kohm}k, R_bot=${af.comp.r_bot_kohm.toFixed(2)}k, R_fb=${af.comp.r_fb_kohm.toFixed(1)}k, C_z=${af.comp.c_zero_nF.toFixed(1)}nF, C_p=${af.comp.c_pole_pF.toFixed(0)}pF -> PM=${af.comp.phase_margin_deg.toFixed(1)} deg`
      })
    ];

    const tabs = [
      {
        id: 'tab-acf-core',
        label: 'Clamp, XFMR & ZVS',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(coreRows)
      },
      {
        id: 'tab-acf-stress',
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
        tabLabel: 'Clamp V_CL & Duty vs. Vin',
        title: `Active Clamp V_CL = Vin/(1-D), Reset V_RESET & Duty Cycle vs. Vin`,
        badge: `Np/Ns = ${af.nps.toFixed(2)}:1 | V_CL(max) = ${af.v_cl_max.toFixed(1)} V`,
        renderer: 'renderActiveClampStressChart'
      },
      {
        key: 'currents',
        tabLabel: `Currents @ ${inp.v_in_min}V`,
        title: `Primary, Bipolar Magnetizing & Output Inductor Currents (@ Vin_min = ${inp.v_in_min} V)`,
        badge: `I_pri(pk)=${af.i_pri_pk.toFixed(2)}A | I_mag=+/-${af.i_mag_pk.toFixed(2)}A | I_Lo(pk)=${af.i_lo_pk.toFixed(1)}A`,
        renderer: 'renderActiveClampCurrentChart'
      },
      {
        key: 'voltages',
        tabLabel: `Voltages @ ${inp.v_in_max}V`,
        title: `Q_MAIN Drain (V_CL) & Secondary Rectifier Blocking / SR Drive (@ Vin_max = ${inp.v_in_max} V)`,
        badge: `V_CL = ${af.v_cl_at_vmax.toFixed(1)} V | Sec Vin/N = ${(inp.v_in_max / af.nps).toFixed(1)} V`,
        renderer: 'renderActiveClampVoltageChart'
      },
      {
        key: 'cap-ac',
        tabLabel: 'Cap AC Currents (I_CIN / I_COUT)',
        title: `Input & Output Capacitor AC Ripple Currents @ ${inp.v_in_min} V`,
        badge: `I_CIN(rms) ${af.i_cin_rms.toFixed(2)} A | I_COUT(rms) ${af.i_cout_rms.toFixed(2)} A`,
        renderer: 'renderActiveClampCapChart'
      },
      {
        key: 'efficiency',
        tabLabel: 'Efficiency & Loss vs. Load',
        title: `Estimated Efficiency & Power Stage Loss vs. Load (@ ${inp.v_in_nom} V)`,
        badge: `Peak Eff ~ ${Math.max(...af.lossCurve.map(p => p.eff_pct)).toFixed(1)}% | Full ${af.p_loss_full.toFixed(2)} W`,
        renderer: 'renderFlybackLossChart'
      },
      {
        key: 'bode',
        tabLabel: 'Control Loop Bode (w/ f_CL)',
        title: `Active Clamp Control-to-Output Plant (w/ f_CL = ${(af.comp.f_cl_hz / 1000).toFixed(1)} kHz) & Type-2 Loop`,
        badge: `f_c ${(af.comp.f_c_hz / 1000).toFixed(1)} kHz (<= f_CL/5) | PM ${af.comp.phase_margin_deg.toFixed(0)} deg`,
        renderer: 'renderFlybackBodeChart'
      },
      {
        key: 'poster-waveforms',
        tabLabel: 'Poster Waveforms (6-Trace)',
        title: `Active Clamp Forward Poster Waveforms (PWM, Q_MAIN, Np, Ns & L_O @ ${inp.v_in_min} V)`,
        badge: `D ${(af.d_max_op * 100).toFixed(1)}% | V_CL ${af.v_cl_at_vmin.toFixed(1)}V | I_Lo ${af.waveform.i_lo_pk.toFixed(1)}A`,
        renderer: 'renderPosterWaveformsChart'
      }
    ];

    const reportSections = [
      {
        heading: '1. Active Clamp Forward Converter Specifications',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Rectification & Sensing', `${af.isSr ? 'Self-Driven Sync SR (Q_F/Q_R)' : 'Diode (D1/D2)'} / ${af.isCt ? `${af.n_cs}:1 CT` : 'Shunt'}`, '-', 'Secondary output rectification and primary current sensing'],
          ['Input Voltage Range', `${inp.v_in_min} / ${inp.v_in_nom} / ${inp.v_in_max}`, 'VDC', 'Min / Nom / Max DC input rail'],
          ['Output Power Rail', `${af.v_out} V @ ${af.i_out} A (${af.p_out.toFixed(1)} W)`, 'VDC / A', `Overcurrent limit target ${af.i_out_lim} A`],
          ['Switching Frequency & Duty', `${f_swK(inp).toFixed(0)} kHz | ${(af.d_min_op * 100).toFixed(1)}% - ${(af.d_max_op * 100).toFixed(1)}%`, 'kHz / %', 'Active clamp supports duty cycle > 50% without transformer saturation'],
          ['Primary Clamp Resonance', `${(af.comp.f_cl_hz / 1000).toFixed(1)} kHz (f_c = ${(af.comp.f_c_hz / 1000).toFixed(1)} kHz)`, 'kHz', 'Crossover set below active clamp double-pole f_CL / 5']
        ]
      },
      {
        heading: '2. Transformer, Active Clamp & ZVS Transition Sizing',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: coreRows
      },
      {
        heading: '3. Rectifiers, Filter Capacitors, Losses & Control Loop',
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
        heading: '2.1 Duty Cycle (> 50%), Active Clamp Voltage & C_CL Resonance',
        items: [
          {
            name: 'Turns Ratio & Extended Duty Cycle',
            formula: 'Np/Ns = Vin_min * (D_max - k_dead) / Vout_eff; D(Vin) = Vout_eff*(Np/Ns) / Vin',
            substitution: `Vin=${inp.v_in_min}..${inp.v_in_max}V, Vout_eff=${af.v_out + af.v_sec_drop > 0 ? (af.v_out + af.v_sec_drop).toFixed(2) : af.v_out}V`,
            result: `Np/Ns = ${af.nps.toFixed(2)}:1 | D = ${(af.d_min_op * 100).toFixed(1)}%..${(af.d_max_op * 100).toFixed(1)}%`
          },
          {
            name: 'Clamp Stress, Clamp Cap & f_CL Double Pole',
            formula: 'V_CL = Vin / (1 - D); C_cl > 10*(1-D_min)^2 / (L_mag*(2*pi*f_sw)^2); f_CL = (1-D_max)/(2*pi*sqrt(L_mag*C_cl))',
            substitution: `L_mag=${af.l_mag_uH.toFixed(1)}uH, C_cl=${af.c_cl_chosen_nF}nF`,
            result: `V_CL(max)=${af.v_cl_max.toFixed(1)}V (Rec >= ${af.v_fet_rec}V) | f_CL=${(af.f_cl_hz / 1000).toFixed(1)}kHz`
          }
        ]
      },
      {
        heading: '2.2 Output Filter, Magnetizing ZVS & Semiconductor Stress',
        items: [
          {
            name: 'Output Inductor, Transient Cap & Secondary Stress',
            formula: 'L_o = V_out*(1-D_min)/(dI*f_sw); C_tran = L_o*dI_step^2/(V_os^2 - V_o^2); V_D1 = V_reset/N; V_D2 = Vin/N',
            substitution: `L_o=${af.l_out_chosen_uH.toFixed(2)}uH, dI=${af.delta_i_lo_max.toFixed(2)}A, C_out=${af.c_out_rec_uF}uF`,
            result: `V_sec(fwd)=${af.v_sec_fwd_max.toFixed(1)}V, V_sec(rst)=${af.v_sec_rst_max.toFixed(1)}V | ESR <= ${af.esr_out_max_mohm.toFixed(1)}mOhm`
          },
          {
            name: 'ZVS Transition Energy & Stage Losses',
            formula: 'E_ind = 0.5*L_m*(I_m/2)^2 + 0.5*(L_lk+L_ext)*(I_o/N)^2 > 0.5*C_R*(Vin+V_CL)^2; t_del = 0.5*sqrt(L_R*C_R)',
            substitution: `L_R=${af.l_res_uH.toFixed(1)}uH, C_R=${af.c_res_pF.toFixed(0)}pF, I_mag=+/-${af.i_mag_pk.toFixed(2)}A`,
            result: `E_ind=${af.e_ind_full_uJ.toFixed(1)}uJ vs E_cap=${af.e_cap_zvs_uJ.toFixed(1)}uJ | Total Loss=${af.p_loss_full.toFixed(2)}W (Eff ${(af.eff_calc * 100).toFixed(1)}%)`
          }
        ]
      },
      {
        heading: '2.3 Current Sensing, Slope Compensation & Type-2 Loop',
        items: [
          {
            name: 'Current Sense Burden & Slope Ramp + Opto Type-2 Network',
            formula: 'R_cs = V_cs*N_cs/I_pri(CL); f_c <= f_CL/5; R_fb = R_top / |G_co*G_opto(fc)|',
            substitution: `N_cs=${af.n_cs}:1, R_cs=${af.r_cs_used_ohm.toFixed(3)}Ohm, f_c=${(af.comp.f_c_hz / 1000).toFixed(1)}kHz`,
            result: `R_top=${af.comp.r_top_kohm}k, R_bot=${af.comp.r_bot_kohm.toFixed(2)}k, R_fb=${af.comp.r_fb_kohm.toFixed(1)}k, C_z=${af.comp.c_zero_nF.toFixed(1)}nF, C_p=${af.comp.c_pole_pF.toFixed(0)}pF (PM=${af.comp.phase_margin_deg.toFixed(1)} deg)`
          }
        ]
      }
    ];

    const designRules = [
      'Enforce a hard programmed maximum duty clamp (< 70-75%) on the controller so sudden line/load transients cannot walk V_CL = Vin/(1-D) into primary FET avalanche.',
      'Design voltage-loop crossover strictly below f_CL / 5 where f_CL = (1-D_max)/(2*pi*sqrt(L_mag*C_cl)) to avoid instability from the active-clamp magnetizing double pole.',
      'Select clamp P-channel Q_AUX for low gate charge Q_g rather than ultra-low R_ds(on), since it conducts only the small bipolar magnetizing reset current.',
      'When using self-driven synchronous rectifiers (Q_F, Q_R), restrict input line span (~2:1) so gate drive V_in/N and V_reset/N remains between threshold enhancement and +/-20 V V_GS limits.',
      'Prefer a current sense transformer (e.g. 100:1) over a series primary shunt on high-current low-voltage designs to avoid a ~1-2% efficiency penalty in R_cs dissipation.'
    ];

    const wfAc = af.waveform;
    const dAc = wfAc.d;
    const acPoster = {
      xLabel: `Active Clamp Forward Period @ Vin(min) = ${inp.v_in_min} V (D=${(dAc * 100).toFixed(1)}%)`,
      phases: [
        { t0: 0, t1: dAc, label: 't1 (Q_MAIN ON)', color: 'rgba(29, 78, 216, 0.04)' },
        { t0: dAc, t1: 1.0, label: 't2 (Active Clamp 1-D)', color: 'rgba(124, 58, 237, 0.04)' }
      ],
      channels: [
        { label: 'PWM Gate (Q_MAIN)', rangeText: `D = ${(dAc * 100).toFixed(1)}%`, color: '#b91c1c', yMin: 0, yMax: 1.15, pts: [[0, 1], [dAc, 1], [dAc, 0], [1, 0]] },
        { label: 'Q_MAIN Voltage (V_DS)', rangeText: `0 -> V_CL ${af.v_cl_at_vmin.toFixed(1)} V`, color: '#b91c1c', yMin: 0, yMax: af.v_cl_at_vmin, pts: [[0, 0], [dAc, 0], [dAc, af.v_cl_at_vmin], [1, af.v_cl_at_vmin]] },
        { label: 'Q_MAIN FET Current', rangeText: `${wfAc.i_pri_val.toFixed(2)} -> ${wfAc.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', yMin: 0, yMax: wfAc.i_pri_pk, pts: [[0, 0], [0, wfAc.i_pri_val], [dAc, wfAc.i_pri_pk], [dAc, 0], [1, 0]] },
        { label: 'Np Primary Current', rangeText: `-${wfAc.i_mag_pk.toFixed(2)} <-> ${wfAc.i_pri_pk.toFixed(2)} A`, color: '#1d4ed8', zeroAxis: true, yMin: -wfAc.i_mag_pk * 1.35, yMax: wfAc.i_pri_pk, pts: [[0, -wfAc.i_mag_pk], [0, wfAc.i_pri_val], [dAc, wfAc.i_pri_pk], [dAc, wfAc.i_mag_pk], [1, -wfAc.i_mag_pk]] },
        { label: 'Ns Secondary Current', rangeText: `${wfAc.i_lo_val.toFixed(1)} -> ${wfAc.i_lo_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfAc.i_lo_pk, pts: [[0, 0], [0, wfAc.i_lo_val], [dAc, wfAc.i_lo_pk], [dAc, 0], [1, 0]] },
        { label: 'L_O Inductor Current', rangeText: `${wfAc.i_lo_val.toFixed(1)} <-> ${wfAc.i_lo_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: wfAc.i_lo_pk, pts: [[0, wfAc.i_lo_val], [dAc, wfAc.i_lo_pk], [1, wfAc.i_lo_val]] }
      ]
    };

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'active-clamp-forward',
        stressCurve: af.stressCurve,
        lossCurve: af.lossCurve,
        bodeCurve: af.comp.bodeCurve,
        fcHz: af.comp.f_c_hz,
        pmDeg: af.comp.phase_margin_deg,
        waveform: af.waveform,
        posterWaveforms: acPoster,
        charts
      },
      tabs,
      bom,
      report: {
        title: `Active Clamp Forward Report: ${af.v_out}V @ ${af.i_out}A (${af.p_out.toFixed(1)}W)`,
        subtitle: `Active Clamp Current-Mode Forward Converter (${inp.v_in_min}-${inp.v_in_max} VDC Input, ${af.isSr ? 'Self-Driven SR' : 'Diode'} Output)`,
        summaryLine: `Rect: ${af.isSr ? 'Sync SR' : 'Diode'} | Input: ${inp.v_in_min}-${inp.v_in_max} VDC | Out: ${af.v_out}V @ ${af.i_out}A | Np/Ns=${af.nps.toFixed(2)}:1, V_CL=${af.v_cl_max.toFixed(1)}V`,
        filePrefix: `ActiveClampForward_${af.v_out}V_${af.p_out.toFixed(0)}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  function f_swK(inp) {
    return inp.f_sw / 1000.0;
  }

  const calcDef = {
    id: 'active-clamp-forward',
    number: '06',
    category: 'DC/DC Isolated',
    reference: 'Active Clamp Reset (>50% Duty + ZVS)',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 06',
    title: 'Active Clamp Forward Converter (Sync SR / Diode)',
    shortTitle: 'Active Clamp Forward',
    presetLabel: 'Load 48V->3.3V/30A SR Preset',
    emptyDescription: 'Select Sync SR or Diode output rectification and enter DC input range, output rail, and duty clamp target (supports D > 50%), or load a reference preset.',
    subtitle: 'Active-clamped single-ended forward with non-dissipative magnetizing reset: U-curve V_CL = Vin/(1-D), C_cl resonance f_CL, ZVS energy balance & Type-2 loop synthesis.',
    cardSpecs: [
      { label: 'Duty & Clamp', value: 'Up to 65-70% Duty | V_CL = Vin/(1-D)' },
      { label: 'Rectification', value: 'Self-Driven Sync SR (QF/QR) or Diode' },
      { label: 'ZVS & Sense', value: 'ZVS L_R/C_R Balance & 100:1 CT / Shunt' },
      { label: 'Waveforms', value: 'V_CL(Vin), I_pri/I_mag, V_sec & f_CL Bode' }
    ],
    inputPanels: [
      {
        title: '01 / Rectification Mode, Input Bus & Output Rail',
        badge: 'Active Clamp',
        rows: [
          {
            type: 'single',
            field: {
              id: 'rect_mode',
              label: 'Secondary Rectification Mode',
              kind: 'select',
              defaultValue: 'sr',
              options: [
                { value: 'sr', label: 'Sync SR — Self-Driven MOSFETs (Q_F / Q_R, High Current)' },
                { value: 'diode', label: 'Diode — Passive Schottky Rectifiers (D1 / D2)' }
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
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '3.3' },
              { id: 'i_out', label: 'Max Load Current (I_out)', unit: 'A', placeholder: '30' },
              { id: 'i_out_lim', label: 'Current Limit (I_LIM)', unit: 'A', placeholder: '1.1x Auto' }
            ]
          }
        ],
        preview(raw) {
          const vo = parseFloat(raw.v_out);
          const io = parseFloat(raw.i_out);
          const rm = raw.rect_mode === 'diode' ? 'Diode' : 'Sync SR';
          if (vo > 0 && io > 0) {
            return `Mode: ${rm} | P_out = ${(vo * io).toFixed(1)} W | R_load = ${(vo / io).toFixed(3)} Ohm`;
          }
          return 'Enter V_out and I_out to preview output power and load impedance';
        }
      },
      {
        title: '02 / Frequency, Active Duty (>50%) & Magnetic Bounds',
        badge: 'T1, C_cl & L_O',
        rows: [
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_sw_khz', label: 'f_sw', unit: 'kHz', placeholder: '250' },
              { id: 'd_max_target_pct', label: 'Target D_max', unit: '%', placeholder: '60' },
              { id: 'eff_pct', label: 'Est. Eff', unit: '%', placeholder: '90' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'k_ind_pct', label: 'L_O Ripple dI / I_out', unit: '%', placeholder: '16' },
              { id: 'l_out_chosen_uH', label: 'Selected L_O', unit: 'uH', placeholder: 'Auto (E12)' },
              { id: 'l_mag_uH', label: 'XFMR L_mag', unit: 'uH', placeholder: 'Auto' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'nps_override', label: 'Np / Ns Ratio', placeholder: 'Auto' },
              { id: 'c_cl_chosen_nF', label: 'Clamp Cap C_cl', unit: 'nF', placeholder: 'Auto' },
              { id: 't_dead_pct', label: 'Resonant Dead-Time', unit: '% Ts', placeholder: '3' }
            ]
          }
        ],
        advanced: {
          title: '03 / ZVS Parasitics, FETs, Rectifiers, CS & Loop Overrides',
          subtitle: 'Q_MAIN/Q_AUX, SR/D1-D2, C_out, CT/Shunt, Bode',
          rows: [
            {
              type: 'single',
              field: {
                id: 'cs_mode',
                label: 'Primary Current Sensing Topology',
                kind: 'select',
                defaultValue: 'ct',
                options: [
                  { value: 'ct', label: 'CT — Current Sense Transformer (Low Loss, High Current)' },
                  { value: 'shunt', label: 'Shunt — Direct Source Current Sense Resistor' }
                ]
              }
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'n_cs', label: 'CT Turns N_cs', unit: ':1', placeholder: '100', visibleWhen: r => r.cs_mode !== 'shunt' },
                { id: 'v_cs_limit', label: 'CS Threshold V_cs', unit: 'V', placeholder: '0.43' },
                { id: 'r_cs_mohm', label: 'CS Burden / Shunt', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'slope_m', label: 'Slope Factor m', placeholder: '0.75' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'q_main_rds_mohm', label: 'Q_MAIN R_ds(on)', unit: 'mOhm', placeholder: '41' },
                { id: 'q_main_qg_nC', label: 'Q_MAIN Q_g', unit: 'nC', placeholder: '35' },
                { id: 'q_main_coss_pF', label: 'Q_MAIN C_oss(eff)', unit: 'pF', placeholder: '150' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'q_aux_rds_mohm', label: 'Q_AUX R_ds(on)', unit: 'mOhm', placeholder: '240' },
                { id: 'q_aux_qg_nC', label: 'Q_AUX Q_g', unit: 'nC', placeholder: '35' },
                { id: 'q_aux_coss_pF', label: 'Q_AUX C_oss', unit: 'pF', placeholder: '30' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_lkg_nH', label: 'XFMR L_lkg', unit: 'nH', placeholder: '190' },
                { id: 'l_ext_nH', label: 'External ZVS L_ext', unit: 'nH', placeholder: '0' },
                { id: 'c_w_pF', label: 'Winding Cap C_w', unit: 'pF', placeholder: '90' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'sr_rds_mohm', label: 'SR R_ds(on) Hot', unit: 'mOhm', placeholder: '3.3', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'sr_parallel', label: 'SR Parallel Qty/Leg', placeholder: '2', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'sr_p_lim_W', label: 'SR P_lim / FET', unit: 'W', placeholder: '1.25', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'v_d_rect', label: 'Diode Drop V_f', unit: 'V', placeholder: '0.45', visibleWhen: r => r.rect_mode === 'diode' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'sr_qg_nC', label: 'SR FET Q_g', unit: 'nC', placeholder: '33', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'sr_coss_pF', label: 'SR C_oss', unit: 'pF', placeholder: '1200', visibleWhen: r => r.rect_mode !== 'diode' },
                { id: 'i_drv_A', label: 'Primary Driver I_drv', unit: 'A', placeholder: '2.0' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'delta_vout_mv', label: 'Max V_out Ripple', unit: 'mVpp', placeholder: '1% Auto' },
                { id: 'r_esr_mohm', label: 'C_out ESR', unit: 'mOhm', placeholder: '5' },
                { id: 'c_out_chosen_uF', label: 'Selected C_out', unit: 'uF', placeholder: 'Auto' }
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
                { id: 'l_out_dcr_mohm', label: 'L_O Winding DCR', unit: 'mOhm', placeholder: '2.5' },
                { id: 'r_dc_pri_mohm', label: 'XFMR R_dc(pri)', unit: 'mOhm', placeholder: 'Auto' },
                { id: 'r_dc_sec_mohm', label: 'XFMR R_dc(sec)', unit: 'mOhm', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'xfmr_p_core_W', label: 'XFMR Core Loss', unit: 'W', placeholder: 'Auto' },
                { id: 'margin_v_fet', label: 'Primary FET Margin', unit: 'x', placeholder: '1.35' },
                { id: 'margin_v_sec', label: 'Sec Rect Margin', unit: 'x', placeholder: '1.5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'opto_ctr', label: 'Opto CTR', placeholder: '2.0' },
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
      return raw?.rect_mode === 'diode'
        ? 'Load 48V->12V/8A Diode Preset'
        : 'Load 48V->3.3V/30A SR Preset';
    },
    getPresetValues(raw) {
      if (raw?.rect_mode === 'diode') {
        return {
          rect_mode: 'diode',
          cs_mode: 'shunt',
          v_in_min: 36,
          v_in_nom: 48,
          v_in_max: 72,
          v_out: 12,
          i_out: 8,
          f_sw_khz: 200,
          d_max_target_pct: 60,
          eff_pct: 90,
          k_ind_pct: 20,
          v_d_rect: 0.45,
          l_out_dcr_mohm: 6.0,
          r_esr_mohm: 8.0,
          delta_vout_mv: 120,
          v_cs_limit: 0.75,
          opto_ctr: 1.5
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
        c_cl_chosen_nF: '',
        c_out_chosen_uF: '',
        r_cs_mohm: ''
      };
      if (raw.rect_mode === 'diode') {
        patch.cs_mode = 'shunt';
        if (!raw.f_sw_khz || raw.f_sw_khz === '250') patch.f_sw_khz = '200';
      } else {
        patch.cs_mode = 'ct';
        if (!raw.f_sw_khz || raw.f_sw_khz === '200') patch.f_sw_khz = '250';
      }
      return patch;
    },
    exampleValues: {
      rect_mode: 'sr',
      cs_mode: 'ct',
      v_in_min: 36,
      v_in_nom: 48,
      v_in_max: 72,
      v_out: 3.3,
      i_out: 30,
      i_out_lim: 32,
      f_sw_khz: 250,
      d_max_target_pct: 60,
      eff_pct: 90,
      l_out_chosen_uH: 2.0,
      l_mag_uH: 86.25,
      c_cl_chosen_nF: 33,
      n_cs: 100,
      v_cs_limit: 0.43,
      sr_rds_mohm: 3.3,
      sr_parallel: 2,
      r_esr_mohm: 5.0
    },
    buildPayload,
    calculate,
    formatViewModel,
    summarizeDesign(raw, data) {
      const m = raw.rect_mode === 'diode' ? 'Diode' : 'Sync SR';
      const chips = [
        { label: `Rect: ${m}` },
        { label: `Vin: ${raw.v_in_min || '--'}-${raw.v_in_max || '--'}V` },
        { label: `Vout: ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A` }
      ];
      if (data?.ActiveClampForward) {
        chips.push({ label: `N=${data.ActiveClampForward.nps.toFixed(1)}:1` });
        chips.push({ label: `V_CL=${data.ActiveClampForward.v_cl_max.toFixed(0)}V` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: data?.ActiveClampForward ? data.ActiveClampForward.p_out.toFixed(1) : '--',
        chips
      };
    },
    defaultSaveName(raw) {
      const m = raw.rect_mode === 'diode' ? 'Diode' : 'Sync SR';
      return `Active Clamp Forward (${m}) ${raw.v_out || '--'}V @ ${raw.i_out || '--'}A`;
    },
    draftSummaryText(raw) {
      const m = raw.rect_mode === 'diode' ? 'Diode' : 'SR';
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
