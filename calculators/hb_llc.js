/**
 * calculators/hb_llc.js - Calculator #02:
 * Half-Bridge LLC Resonant DC-DC Converter
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function fhaGain(fn, l_n, q_e) {
    const term1 = 1.0 + (1.0 / l_n) * (1.0 - 1.0 / (fn * fn));
    const term2 = q_e * (fn - 1.0 / fn);
    return 1.0 / Math.sqrt(term1 * term1 + term2 * term2);
  }

  function fhaNoLoadGain(fn, l_n) {
    const denom = Math.abs(1.0 + (1.0 / l_n) * (1.0 - 1.0 / (fn * fn)));
    if (denom < 1e-4) return 4.0;
    return Math.min(4.0, 1.0 / denom);
  }

  function zpaFnBoundary(l_n, q_e) {
    const lam = 1.0 / Math.max(0.2, l_n);
    const q2 = q_e * q_e;
    if (q2 <= 1e-8) return 1.0 / Math.sqrt(1.0 + l_n);
    const a = q2 - lam * (1.0 + lam);
    const disc = a * a + 4.0 * q2 * lam * lam;
    return Math.sqrt(Math.max(1e-4, (a + Math.sqrt(disc)) / (2.0 * q2)));
  }

  function zpaGainRidge(fn, l_n) {
    const lam = 1.0 / Math.max(0.2, l_n);
    const rad = fn * fn * (1.0 + lam) - lam;
    if (rad <= 1e-6) return 4.0;
    return Math.min(4.0, fn / Math.sqrt(rad));
  }

  function generateLLCGainCurve(l_n = 8.0, q_e = 0.24, fn_min = 0.25, fn_max = 2.5, steps = 225) {
    const curve = [];
    const step_size = (fn_max - fn_min) / steps;
    for (let i = 0; i <= steps; i++) {
      const fn = fn_min + i * step_size;
      if (fn <= 0) continue;
      curve.push({
        fn: Number(fn.toFixed(4)),
        gain: Number(fhaGain(fn, l_n, q_e).toFixed(4)),
        noLoadGain: Number(fhaNoLoadGain(fn, l_n).toFixed(4)),
        zpaGain: Number(zpaGainRidge(fn, l_n).toFixed(4))
      });
    }
    return curve;
  }

  function findPeakBelowResonance(l_n, q_e) {
    const fnFloor = Math.max(0.05, Math.min(0.20, 0.65 / Math.sqrt(1.0 + l_n)));
    let bestFn = 0.5;
    let bestGain = 0;
    const samples = 200;
    for (let i = 0; i <= samples; i++) {
      const fn = fnFloor + ((1.0 - fnFloor) * i) / samples;
      const g = fhaGain(fn, l_n, q_e);
      if (g > bestGain) {
        bestGain = g;
        bestFn = fn;
      }
    }
    let lo = Math.max(fnFloor, bestFn - 0.02);
    let hi = Math.min(1.0, bestFn + 0.02);
    const phi = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 40; i++) {
      const m1 = hi - phi * (hi - lo);
      const m2 = lo + phi * (hi - lo);
      if (fhaGain(m1, l_n, q_e) < fhaGain(m2, l_n, q_e)) lo = m1;
      else hi = m2;
    }
    const fnPeak = (lo + hi) / 2;
    return { fn: fnPeak, gain: fhaGain(fnPeak, l_n, q_e) };
  }

  function generateLLCPeakCurves(activeLn = 8.0, activeQe = 0.24) {
    const standardLn = [2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9];
    const hasCustom = activeLn > 0 && !standardLn.some(v => Math.abs(v - activeLn) < 0.05);
    const list = hasCustom ? [...standardLn, Number(activeLn.toFixed(2))].sort((a, b) => a - b) : standardLn;
    const qeStart = (activeQe > 0 && activeQe < 0.05) ? Math.max(0.01, Number((activeQe * 0.5).toFixed(3))) : 0.05;
    const qeMax = activeQe > 1.50 ? Math.ceil((activeQe * 1.15) / 0.3) * 0.3 : 1.50;
    return list.map(ln => {
      const points = [];
      for (let qe = qeStart; qe <= qeMax + 1e-6; qe += 0.015) {
        const pk = findPeakBelowResonance(ln, qe);
        points.push({ qe: Number(qe.toFixed(3)), peakGain: Number(pk.gain.toFixed(4)) });
      }
      return {
        ln,
        isActive: activeLn > 0 && Math.abs(ln - activeLn) < 0.05,
        isCustom: hasCustom && Math.abs(ln - Number(activeLn.toFixed(2))) < 1e-6,
        points
      };
    });
  }

  function solveFnMin(l_n, q_e, mgTarget, peak) {
    if (peak.gain <= mgTarget) return peak.fn;
    if (mgTarget <= 1.0) return 1.0;
    let lo = peak.fn;
    let hi = 1.0;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (fhaGain(mid, l_n, q_e) >= mgTarget) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function solveFnMax(l_n, q_e, mgMin) {
    const minAsymptote = 1.0 / (1.0 + 1.0 / l_n);
    if (mgMin >= 1.0) return 1.0;
    if (mgMin <= minAsymptote + 1e-4) return 2.5;
    let lo = 1.0;
    let hi = 3.5;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (fhaGain(mid, l_n, q_e) > mgMin) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  function calculate(inp) {
    const validation_flags = [];

    const p_out_rated = (inp.p_out === undefined || inp.p_out === null) ? 1000.0 : inp.p_out;
    const overload = inp.overload_margin > 0 ? inp.overload_margin : 1.10;
    const v_indc_nom = inp.v_indc_nom > 0 ? inp.v_indc_nom : (inp.v_blk_nom > 0 ? inp.v_blk_nom : 390.0);

    if (inp.v_out <= 0) throw new Error('Output voltage (V_out) must be greater than 0 V.');
    if (p_out_rated <= 0) throw new Error('Rated output power (P_out) must be greater than 0 W.');
    if (v_indc_nom <= 0) throw new Error('Nominal DC input voltage must be greater than 0 V.');
    if (inp.l_n <= 0 || inp.q_e <= 0 || inp.f_0_target <= 0) {
      throw new Error('Resonant parameters (L_n, Q_e, f_0) must be positive.');
    }

    const v_indc_min = inp.v_indc_min > 0 ? inp.v_indc_min : v_indc_nom * (310.0 / 390.0);
    const v_indc_max = inp.v_indc_max > 0 ? inp.v_indc_max : v_indc_nom * (410.0 / 390.0);
    const v_holdup_dc = inp.v_indc_holdup > 0 ? inp.v_indc_holdup : (inp.v_blk_min_holdup > 0 ? inp.v_blk_min_holdup : 300.0);

    if (v_indc_max <= 0 || v_holdup_dc <= 0 || v_holdup_dc >= v_indc_max) {
      throw new Error('Invalid LLC DC input bounds (holdup voltage must be below V_inDC(max)).');
    }
    if (v_indc_min > v_indc_max) {
      throw new Error('V_inDC(min) cannot exceed V_inDC(max).');
    }

    const llc_line_reg_pct = inp.llc_line_reg_pct > 0 ? inp.llc_line_reg_pct : 0.0;
    const isFullBridgeSec = Boolean(inp.rectifier_type && inp.rectifier_type.includes('full_bridge'));
    const v_f_diode = inp.rectifier_type && inp.rectifier_type.includes('diode') ? 0.5 : 0.0;
    const v_f = isFullBridgeSec ? 2.0 * v_f_diode : v_f_diode;
    const v_out_eff = inp.v_out + v_f;

    const n_calc = (v_indc_nom / 2.0) / v_out_eff;
    const autoN = n_calc < 0.5
      ? Math.max(0.01, Number(n_calc.toFixed(4)))
      : (n_calc < 2.0 ? Math.max(0.1, Number(n_calc.toFixed(2))) : Number(n_calc.toFixed(1)));
    const n = inp.n_override > 0 ? inp.n_override : autoN;

    const v_out_eff_min = (inp.v_out_min > 0 ? inp.v_out_min : inp.v_out * (1.0 - llc_line_reg_pct / 100.0)) + v_f;
    const v_out_eff_max = (inp.v_out_max > 0 ? inp.v_out_max : inp.v_out * (1.0 + llc_line_reg_pct / 100.0)) + v_f;
    const v_out_max_stress = (inp.v_out_max > 0 ? inp.v_out_max : (llc_line_reg_pct > 0 ? inp.v_out * (1.0 + llc_line_reg_pct / 100.0) : inp.v_out)) + v_f_diode;

    const mg_min = n * (v_out_eff_min / (v_indc_max / 2.0));
    const mg_max = n * (v_out_eff_max / (v_holdup_dc / 2.0));
    const mg_normal_min = n * (v_out_eff / (v_indc_min / 2.0));

    const i_out_llc = p_out_rated / inp.v_out;
    const r_load = inp.v_out / i_out_llc;
    const r_e = (8.0 * (n * n) / (Math.PI * Math.PI)) * r_load;

    const c_r_calc = 1.0 / (2.0 * Math.PI * inp.q_e * inp.f_0_target * r_e);
    const c_r = inp.c_r_selected > 0 ? inp.c_r_selected : c_r_calc;

    const l_r_calc = 1.0 / (Math.pow(2.0 * Math.PI * inp.f_0_target, 2) * c_r);
    const l_r = inp.l_r_selected > 0 ? inp.l_r_selected : l_r_calc;

    const l_m_calc = inp.l_n * l_r;
    const l_m = inp.l_m_selected > 0 ? inp.l_m_selected : l_m_calc;

    const f_0_actual = 1.0 / (2.0 * Math.PI * Math.sqrt(l_r * c_r));
    const l_n_actual = l_m / l_r;
    const z_0 = Math.sqrt(l_r / c_r);
    const q_e_actual = z_0 / r_e;

    const peak = findPeakBelowResonance(l_n_actual, q_e_actual);
    const peak_attainable_gain = Number(peak.gain.toFixed(4));
    const mg_no_load_inf = l_n_actual / (l_n_actual + 1.0);

    if (peak.gain < mg_max - 0.05) {
      validation_flags.push({
        type: 'danger',
        title: 'Peak Resonant Gain Insufficient',
        message: `FHA peak gain (${peak.gain.toFixed(3)}) is below required Mg_max (${mg_max.toFixed(3)}) at ${v_holdup_dc.toFixed(0)} V holdup. Reduce Q_e or L_n.`
      });
    } else if (peak.gain < mg_max) {
      validation_flags.push({
        type: 'warning',
        title: 'Marginal FHA Peak Gain',
        message: `FHA peak gain (${peak.gain.toFixed(3)}) is slightly below Mg_max (${mg_max.toFixed(3)}). FHA underestimates sub-resonant boost; verify holdup margin in time-domain or lower Q_e/L_n.`
      });
    }

    if (mg_no_load_inf > mg_min) {
      validation_flags.push({
        type: 'warning',
        title: 'No-Load Gain Above Mg_min',
        message: `High-frequency no-load asymptote Ln/(Ln+1) = ${mg_no_load_inf.toFixed(3)} exceeds Mg_min (${mg_min.toFixed(3)}). Controller burst-mode is required at light/no load.`
      });
    }

    const fn_min_solved = solveFnMin(l_n_actual, q_e_actual, mg_max, peak);
    const fn_max_solved = solveFnMax(l_n_actual, q_e_actual, mg_min);

    const f_peak_hz = peak.fn * f_0_actual;
    const fn_zpa = zpaFnBoundary(l_n_actual, q_e_actual);
    const f_zpa_hz = fn_zpa * f_0_actual;
    const f_min_solved_hz = fn_min_solved * f_0_actual;
    const f_min_calc = inp.f_sw_min > 0 ? inp.f_sw_min : f_min_solved_hz;
    const f_max_calc = fn_max_solved * f_0_actual;
    const zvs_margin_pct = (f_min_calc / f_zpa_hz - 1.0) * 100.0;

    // Inductive/Capacitive ZVS Boundary & Dead-Time Midpoint Charge (C_zvs = 2*C_oss + C_stray)
    const t_dead_ns = inp.t_dead_ns > 0 ? inp.t_dead_ns : 270.0;
    const c_zvs_pf = inp.c_zvs_pf > 0 ? inp.c_zvs_pf : 350.0;
    const t_dead_s = t_dead_ns * 1e-9;
    const c_zvs_F = c_zvs_pf * 1e-12;
    const lam_act = 1.0 / l_n_actual;
    const q_zvs1 = 0.95 * (lam_act / Math.max(1.01, mg_max)) * Math.sqrt(1.0 / lam_act + (mg_max * mg_max) / Math.max(0.02, mg_max * mg_max - 1.0));
    const q_zvs2 = (2.0 / Math.PI) * ((lam_act * fn_max_solved) / Math.max(0.01, (lam_act + 1.0) * fn_max_solved * fn_max_solved - lam_act)) * (t_dead_s / Math.max(1e-12, r_e * c_zvs_F));
    const n_integ_phys = n * Math.sqrt(1.0 + lam_act);

    const curveFnMin = peak.fn < 0.28 ? Math.max(0.08, Number((peak.fn * 0.72).toFixed(2))) : 0.25;
    const curveFnMax = Math.max(2.5, Math.min(3.5, Math.ceil(Math.max(fn_max_solved * 1.12, f_min_calc / f_0_actual) * 5) / 5));
    const gain_curve = generateLLCGainCurve(l_n_actual, q_e_actual, curveFnMin, curveFnMax, Math.round((curveFnMax - curveFnMin) * 100));
    const peak_curves = generateLLCPeakCurves(l_n_actual, q_e_actual);

    if (f_min_calc < f_peak_hz * 0.999) {
      validation_flags.push({
        type: 'danger',
        title: 'Capacitive Mode (ZCS) Risk',
        message: `f_sw(min) (${(f_min_calc / 1000).toFixed(1)} kHz) is below peak-gain ZCS boundary (${(f_peak_hz / 1000).toFixed(1)} kHz). Lower Q_e or L_n to stay inductive (ZVS).`
      });
    } else if (f_min_calc < f_zpa_hz * 0.999) {
      validation_flags.push({
        type: 'warning',
        title: 'Below Zero-Phase-Angle (ZPA) ZVS Boundary',
        message: `f_sw(min) (${(f_min_calc / 1000).toFixed(1)} kHz) exceeds gain peak (${(f_peak_hz / 1000).toFixed(1)} kHz) but lies slightly left of true inductive ridge f_ZPA (${(f_zpa_hz / 1000).toFixed(1)} kHz).`
      });
    }

    if (f_min_calc < 35000.0) {
      validation_flags.push({
        type: 'warning',
        title: 'fsw(min) Below Controller Minimum',
        message: `Operating f_sw(min) (${(f_min_calc / 1000).toFixed(1)} kHz) is below the 35 kHz controller minimum.`
      });
    }
    if (f_max_calc > 1000000.0) {
      validation_flags.push({
        type: 'warning',
        title: 'fsw(max) Exceeds 1 MHz Limit',
        message: `Calculated f_sw(max) (${(f_max_calc / 1000).toFixed(1)} kHz) exceeds 1 MHz maximum switching frequency.`
      });
    }

    const i_pri_rms = (Math.PI / (2.0 * Math.SQRT2)) * ((i_out_llc * overload) / n);
    const i_m_rms = (Math.SQRT2 * n * v_out_eff) / (Math.PI * Math.PI * f_min_calc * l_m);
    const i_r_rms = Math.sqrt(i_pri_rms * i_pri_rms + i_m_rms * i_m_rms);

    // Tank current & V_Cr frequency sweep across [f_sw_min .. f_sw_max]
    const fSweepLo = Math.max(10000.0, f_min_calc * 0.88);
    const fSweepHi = Math.max(f_max_calc * 1.10, f_0_actual * 1.25);
    const current_sweep = [];
    for (let i = 0; i <= 50; i++) {
      const fsw = fSweepLo + ((fSweepHi - fSweepLo) * i) / 50;
      const im = (Math.SQRT2 * n * v_out_eff) / (Math.PI * Math.PI * fsw * l_m);
      const ir = Math.sqrt(i_pri_rms * i_pri_rms + im * im);
      const vcr_ac = ir / (2.0 * Math.PI * fsw * c_r);
      current_sweep.push({
        f_kHz: Number((fsw / 1000.0).toFixed(2)),
        i_pri_rms: Number(i_pri_rms.toFixed(3)),
        i_m_rms: Number(im.toFixed(3)),
        i_r_rms: Number(ir.toFixed(3)),
        v_cr_ac: Number(vcr_ac.toFixed(1))
      });
    }

    const i_sec_rms = n * i_pri_rms;
    let i_ws_rms, i_savg, v_ds_sec_min;
    const margin_v_sec = inp.margin_v_sec > 0 ? inp.margin_v_sec : 1.2;
    if (inp.rectifier_type && inp.rectifier_type.includes('full_bridge')) {
      i_ws_rms = i_sec_rms;
      i_savg = (Math.SQRT2 * i_sec_rms) / Math.PI;
      v_ds_sec_min = margin_v_sec * v_out_max_stress;
    } else {
      i_ws_rms = i_sec_rms / Math.SQRT2;
      i_savg = (Math.SQRT2 * i_sec_rms) / Math.PI;
      v_ds_sec_min = margin_v_sec * (2.0 * v_out_max_stress);
    }

    const v_lr_ac = 2.0 * Math.PI * f_min_calc * l_r * i_r_rms;
    const v_cr_ac = i_r_rms / (2.0 * Math.PI * f_min_calc * c_r);
    const v_cr_pk = v_indc_max / 2.0 + Math.SQRT2 * v_cr_ac;
    const v_cr_valley = v_indc_max / 2.0 - Math.SQRT2 * v_cr_ac;
    const v_cr_rms = Math.sqrt(Math.pow(v_indc_max / 2.0, 2) + Math.pow(v_cr_ac, 2));

    const margin_v_pri = inp.margin_v_pri > 0 ? inp.margin_v_pri : 1.5;
    const margin_i = inp.margin_i > 0 ? inp.margin_i : 1.1;
    const v_ds_pri_min = margin_v_pri * v_indc_max;
    const i_d_pri_min = margin_i * i_r_rms;
    const i_d_sec_min = i_savg;
    const m_inf = l_n_actual + 1.0;
    const delta_skin_mm = 66.1 / Math.sqrt(Math.max(1.0, f_0_actual));

    const i_rect_pk = (Math.PI / 2.0) * i_out_llc;
    const i_rect_rms = (Math.PI / (2.0 * Math.SQRT2)) * i_out_llc;
    const i_cout_rms = Math.sqrt(Math.max(0.0, i_rect_rms * i_rect_rms - i_out_llc * i_out_llc));
    const delta_vout_pkpk = inp.delta_vout_pkpk > 0 ? inp.delta_vout_pkpk : Number((inp.v_out * 0.005).toFixed(3));
    const esr_max = delta_vout_pkpk / i_rect_pk;

    const v_start_actual = inp.v_blk_start > 0 ? inp.v_blk_start : v_indc_nom * (360.0 / 390.0);
    const v_blk_th = inp.v_blk_th > 0 ? inp.v_blk_th : 3.05;
    const p_blk_sns = inp.p_blk_sns > 0 ? inp.p_blk_sns : 0.010;
    const k_blk = v_start_actual / v_blk_th;
    const r_blk_total = Math.pow(v_indc_nom, 2) / p_blk_sns;
    const r_blk_lower = r_blk_total / k_blk;
    const r_blk_upper = r_blk_total - r_blk_lower;

    const eff_llc_val = inp.eff_llc > 0 ? inp.eff_llc : 0.97;
    const v_ocp1 = inp.v_ocp1 > 0 ? inp.v_ocp1 : 0.425;
    const c_isns = inp.c_isns > 0 ? inp.c_isns : 330e-12;
    const v_isns_fl = v_ocp1 / 1.416667;
    const k_isns = v_isns_fl / (p_out_rated / (eff_llc_val * v_indc_nom));
    const r_isns = (k_isns * c_r) / c_isns;

    const cout_v_rating = inp.cout_derating_v > 0 ? inp.cout_derating_v : std.findStandardVoltageRating(inp.v_out, 1.35);

    const p_in_llc = p_out_rated / eff_llc_val;
    const p_loss_llc = p_in_llc - p_out_rated;

    // Dead-Time Midpoint ZVS Charge Check & Load-Sweep Efficiency Curve
    const i_zvs_req = (c_zvs_F * v_indc_max) / Math.max(1e-8, t_dead_s);
    const i_m_pk_noload = (v_indc_max / 2.0) / Math.max(1.0, 4.0 * f_max_calc * l_m);
    const zvs_deadtime_ok = i_m_pk_noload >= i_zvs_req * 0.95;
    if (!zvs_deadtime_ok) {
      validation_flags.push({
        type: 'warning',
        title: 'Insufficient Dead-Time Charge at Light/No Load',
        message: `Magnetizing peak at f_max (${i_m_pk_noload.toFixed(2)} A) is below C_zvs*Vin/T_D (${i_zvs_req.toFixed(2)} A). Increase T_D dead-time or lower L_m/C_zvs for full-range ZVS.`
      });
    }

    const r_dc_loss_est = p_loss_llc * 0.62 / Math.max(0.05, i_out_llc * i_out_llc);
    const p_core_drv_est = p_loss_llc * 0.38;
    const loss_curve = [];
    for (let i = 1; i <= 20; i++) {
      const i_ld = (i_out_llc * i) / 20;
      const p_ld = inp.v_out * i_ld;
      const p_cu_ld = i_ld * i_ld * r_dc_loss_est;
      const p_fix_ld = p_core_drv_est * (0.65 + 0.35 * (i / 20));
      const p_tot = p_cu_ld + p_fix_ld;
      loss_curve.push({
        i_out: Number(i_ld.toFixed(2)),
        p_loss: Number(p_tot.toFixed(2)),
        eff_pct: Number(((p_ld / (p_ld + p_tot)) * 100.0).toFixed(2))
      });
    }

    const llc_results = {
      rectifier_type: inp.rectifier_type,
      p_in_llc,
      p_loss_llc,
      n_calc,
      n,
      n_integ_phys,
      mg_min,
      mg_normal_min,
      mg_max,
      mg_no_load_inf,
      peak_attainable_gain,
      fn_min_op: f_min_calc / f_0_actual,
      fn_max_op: f_max_calc / f_0_actual,
      f_peak_kHz: f_peak_hz / 1000.0,
      f_zpa_kHz: f_zpa_hz / 1000.0,
      q_zvs1,
      q_zvs2,
      t_dead_ns,
      c_zvs_pf,
      i_zvs_req,
      i_m_pk_noload,
      zvs_deadtime_ok,
      zvs_margin_pct,
      f_sw_min_kHz: f_min_calc / 1000.0,
      f_sw_max_kHz: f_max_calc / 1000.0,
      f_sw_min_pass: f_min_calc >= 35000.0 && f_min_calc >= f_peak_hz * 0.999,
      v_out_min_reg: inp.v_out * (1.0 - llc_line_reg_pct / 100.0),
      v_out_max_reg: inp.v_out * (1.0 + llc_line_reg_pct / 100.0),
      i_out_llc,
      r_load,
      r_e,
      c_r_calc_uF: c_r_calc * 1e6,
      c_r_selected_uF: c_r * 1e6,
      l_r_calc_uH: l_r_calc * 1e6,
      l_r_selected_uH: l_r * 1e6,
      l_m_calc_uH: l_m_calc * 1e6,
      l_m_selected_uH: l_m * 1e6,
      f_0_actual_kHz: f_0_actual / 1000.0,
      q_e_actual,
      l_n_actual,
      m_inf,
      delta_skin_mm,
      z_0,
      i_pri_rms,
      i_m_rms,
      i_r_rms,
      i_sec_rms,
      i_ws_rms,
      i_savg,
      v_lr_ac,
      v_cr_ac,
      v_cr_pk,
      v_cr_valley,
      v_cr_rms,
      v_ds_pri_min,
      i_d_pri_min,
      v_ds_sec_min,
      i_d_sec_min,
      i_rect_pk,
      i_rect_rms,
      i_cout_rms,
      esr_max_mohm: esr_max * 1000.0,
      cout_derating_v: cout_v_rating,
      c_sec_voltage_rating: cout_v_rating,
      k_blk,
      v_start_actual_V: v_start_actual,
      r_blk_total_Mohm: r_blk_total / 1e6,
      r_blk_lower_kohm: r_blk_lower / 1e3,
      r_blk_upper_Mohm: r_blk_upper / 1e6,
      v_isns_fl,
      k_isns,
      r_isns,
      r_isns_ohm: r_isns
    };

    const rec_cr_v = Math.max(100.0, Math.ceil((v_cr_pk * 1.3) / 50.0) * 50);
    const rec_pri_mos_v = std.findStandardVoltageRating(v_ds_pri_min, 1.0);
    const rec_sec_mos_v = std.findStandardVoltageRating(v_ds_sec_min, 1.15);

    const bom = [
      {
        stage: 'LLC',
        component: 'Resonant Inductor (L_r)',
        calculated_stress: `L_r = ${(l_r * 1e6).toFixed(l_r * 1e6 < 10 ? 2 : 1)} uH, I_rms = ${i_r_rms.toFixed(2)} A, V_ac = ${v_lr_ac.toFixed(1)} V`,
        recommended_part: `${(l_r * 1e6).toFixed(l_r * 1e6 < 10 ? 2 : 1)} uH gapped ferrite (Litz >= ${Math.ceil(i_r_rms * 1.2)} A, strand <= ${(2 * delta_skin_mm).toFixed(2)} mm)`,
        notes: `High-frequency AC resonant tank inductor (skin depth delta = ${delta_skin_mm.toFixed(2)} mm @ ${(f_0_actual / 1000).toFixed(0)} kHz)`
      },
      {
        stage: 'LLC',
        component: 'Resonant Capacitor (C_r)',
        calculated_stress: `C_r = ${(c_r * 1e6).toFixed(3)} uF, I_rms = ${i_r_rms.toFixed(2)} A, V_pk = ${v_cr_pk.toFixed(1)} V`,
        recommended_part: `${(c_r * 1e6).toFixed(3)} uF / ${rec_cr_v.toFixed(0)} V Polypropylene (MKP/FKP)`,
        notes: 'Low-DF polypropylene film rated for peak resonant voltage and dv/dt'
      },
      {
        stage: 'LLC',
        component: 'Power Transformer (T1)',
        calculated_stress: `n = ${n.toFixed(1)}:1, L_m = ${(l_m * 1e6).toFixed(0)} uH, P = ${p_out_rated.toFixed(0)} W`,
        recommended_part: `Ferrite Core (PQ35/35 or ETD44 class for ${p_out_rated.toFixed(0)} W)`,
        notes: `Reinforced isolation, secondary: ${(inp.rectifier_type || '').replace(/_/g, ' ')}`
      },
      {
        stage: 'LLC',
        component: 'Primary MOSFETs (Half-Bridge)',
        calculated_stress: `V_ds >= ${v_ds_pri_min.toFixed(0)} V, I_d >= ${i_d_pri_min.toFixed(2)} A`,
        recommended_part: `Half-Bridge MOSFETs (V_ds >= ${rec_pri_mos_v.toFixed(0)} V)`,
        notes: 'Low C_oss and fast body diode for ZVS turn-on'
      },
      {
        stage: 'LLC',
        component: 'Secondary Rectifiers',
        calculated_stress: `V_ds >= ${v_ds_sec_min.toFixed(1)} V, I_d >= ${i_d_sec_min.toFixed(2)} A`,
        recommended_part: `Secondary SR / Diodes (V_r >= ${rec_sec_mos_v.toFixed(0)} V)`,
        notes: 'Low conduction loss secondary rectification stage'
      },
      {
        stage: 'LLC',
        component: 'LLC Output Capacitors',
        calculated_stress: `I_ripple = ${i_cout_rms.toFixed(2)} A RMS, ESR <= ${(esr_max * 1000).toFixed(2)} mOhm`,
        recommended_part: `Low-ESR Polymer / Electrolytic bank (V_dc >= ${cout_v_rating.toFixed(0)} V)`,
        notes: `High-frequency ripple filtering for <= ${(delta_vout_pkpk * 1000).toFixed(0)} mV pk-pk`
      },
      {
        stage: 'LLC',
        component: 'BLK Pin Divider Network',
        calculated_stress: `R_upper = ${(r_blk_upper / 1e6).toFixed(2)} MOhm, R_lower = ${(r_blk_lower / 1e3).toFixed(1)} kOhm`,
        recommended_part: `Upper: ${(r_blk_upper / 1e6).toFixed(2)} MOhm, Lower: ${(r_blk_lower / 1e3).toFixed(1)} kOhm`,
        notes: `Brown-in threshold at ${v_start_actual.toFixed(0)} VDC (${(p_blk_sns * 1000).toFixed(0)} mW divider loss)`
      },
      {
        stage: 'LLC',
        component: 'ISNS Sense Resistor (R_isns)',
        calculated_stress: `R = ${r_isns.toFixed(1)} Ohm, C_isns = ${(c_isns * 1e12).toFixed(0)} pF`,
        recommended_part: `${Math.round(r_isns)} Ohm, 1% precision resistor`,
        notes: 'Capacitive-divider sense network setting OCP threshold'
      },
      {
        stage: 'LLC',
        component: 'Auxiliary Bias Supply',
        calculated_stress: 'V_in = 100 - 450 VDC, P_bias ~ 15 - 20 W',
        recommended_part: 'Isolated Flyback Auxiliary Converter (12V / 15V rails)',
        notes: 'Controller and gate-driver bias rail'
      }
    ];

    const resolvedInputs = {
      ...inp,
      p_out: p_out_rated,
      v_indc_nom,
      v_indc_min,
      v_indc_max,
      v_indc_holdup: v_holdup_dc,
      delta_vout_pkpk,
      v_blk_start: v_start_actual,
      v_blk_th,
      p_blk_sns,
      v_ocp1,
      c_isns,
      eff_llc: eff_llc_val,
      margin_v_pri,
      margin_v_sec,
      margin_i,
      llc_line_reg_pct
    };

      return {
        inputs: resolvedInputs,
        validation_flags,
        LLC: llc_results,
        BOM: bom,
        gain_curve,
        peak_curves,
        current_sweep,
        loss_curve
      };
    }

  function buildPayload(raw) {
    const v_out = parseFloat(raw.v_out);
    const p_out = parseFloat(raw.p_out);
    const v_indc_nom = parseFloat(raw.v_indc_nom);
    if (!(v_out > 0) || !(p_out > 0) || !(v_indc_nom > 0)) {
      return null;
    }

    const v_indc_holdup = numOr(raw.v_indc_holdup, Math.round(v_indc_nom * (300.0 / 390.0)));
    const v_indc_min = numOr(raw.v_indc_min, 0.0);
    const v_indc_max = numOr(raw.v_indc_max, 0.0);
    const f_0_target_khz = numOr(raw.f_0_target_khz, 100.0);
    const delta_vout_mv = numOr(raw.delta_vout_mv, 0.0);
    const eff_llc_pct = numOr(raw.eff_llc_pct, 97.0);
    const rectifier_type = raw.rectifier_type || 'center_tapped_sr';
    const l_n = numOr(raw.l_n, 8.0);
    const q_e = numOr(raw.q_e, 0.24);
    const overload_pct = numOr(raw.overload_pct, 10.0);
    const v_blk_start = numOr(raw.v_blk_start, 0.0);

    const n_override = numOr(raw.n_override, 0.0);
    const f_sw_min_khz = numOr(raw.f_sw_min_khz, 0.0);
    const c_r_selected_uF = numOr(raw.c_r_selected_uF, 0.0);
    const l_r_selected_uH = numOr(raw.l_r_selected_uH, 0.0);
    const l_m_selected_uH = numOr(raw.l_m_selected_uH, 0.0);
    const llc_line_reg_pct = numOr(raw.llc_line_reg_pct, 0.0);
    const cout_derating_v = numOr(raw.cout_derating_v, 0.0);
    const margin_v_pri = numOr(raw.margin_v_pri, 1.5);
    const margin_v_sec = numOr(raw.margin_v_sec, 1.2);
    const margin_i = numOr(raw.margin_i, 1.1);
    const v_blk_th = numOr(raw.v_blk_th, 3.05);
    const p_blk_sns_mw = numOr(raw.p_blk_sns_mw, 10.0);
    const v_ocp1 = numOr(raw.v_ocp1, 0.425);
    const c_isns_pf = numOr(raw.c_isns_pf, 330.0);
    const t_dead_ns = numOr(raw.t_dead_ns, 270.0);
    const c_zvs_pf = numOr(raw.c_zvs_pf, 350.0);

    return {
      v_out,
      p_out,
      v_indc_nom,
      v_indc_min,
      v_indc_max,
      v_indc_holdup,
      v_out_min: numOr(raw.v_out_min, 0.0),
      v_out_max: numOr(raw.v_out_max, 0.0),
      f_0_target: f_0_target_khz * 1000.0,
      delta_vout_pkpk: delta_vout_mv / 1000.0,
      eff_llc: eff_llc_pct / 100.0,
      rectifier_type,
      l_n,
      q_e,
      overload_margin: 1.0 + overload_pct / 100.0,
      v_blk_start,
      n_override,
      f_sw_min: f_sw_min_khz * 1000.0,
      c_r_selected: c_r_selected_uF * 1e-6,
      l_r_selected: l_r_selected_uH * 1e-6,
      l_m_selected: l_m_selected_uH * 1e-6,
      llc_line_reg_pct,
      cout_derating_v,
      margin_v_pri,
      margin_v_sec,
      margin_i,
      v_blk_th,
      p_blk_sns: p_blk_sns_mw / 1000.0,
      v_ocp1,
      c_isns: c_isns_pf * 1e-12,
      t_dead_ns,
      c_zvs_pf
    };
  }

  function formatViewModel(data) {
    const llc = data.LLC;
    const bom = data.BOM;
    const inp = data.inputs;

    const okBanner = {
      type: 'ok',
      title: 'LLC Stage Verified',
      message: `FHA peak gain (${llc.peak_attainable_gain.toFixed(3)}) satisfies required Mg_max (${llc.mg_max.toFixed(3)}) across ${llc.f_sw_min_kHz.toFixed(1)} - ${llc.f_sw_max_kHz.toFixed(1)} kHz (+${llc.zvs_margin_pct.toFixed(1)}% ZVS margin).`
    };

    const isFullBridgeSec = inp.rectifier_type && inp.rectifier_type.includes('full_bridge');
    const vfDiode = inp.rectifier_type && inp.rectifier_type.includes('diode') ? 0.5 : 0.0;
    const vfUsed = isFullBridgeSec ? 2.0 * vfDiode : vfDiode;
    const nFmt = llc.n < 1 ? `${llc.n.toFixed(4)}:1 (1:${(1 / llc.n).toFixed(2)})` : `${llc.n.toFixed(2)}:1`;
    const lrFmt = llc.l_r_selected_uH < 10 ? llc.l_r_selected_uH.toFixed(2) : llc.l_r_selected_uH.toFixed(1);
    const lrCalcFmt = llc.l_r_calc_uH < 10 ? llc.l_r_calc_uH.toFixed(2) : llc.l_r_calc_uH.toFixed(1);
    const lmFmt = llc.l_m_selected_uH < 100 ? llc.l_m_selected_uH.toFixed(2) : llc.l_m_selected_uH.toFixed(0);
    const lmCalcFmt = llc.l_m_calc_uH < 100 ? llc.l_m_calc_uH.toFixed(2) : llc.l_m_calc_uH.toFixed(0);

    const metrics = [
      {
        title: 'Resonant Tank (f_0)',
        value: llc.f_0_actual_kHz.toFixed(1),
        unit: 'kHz',
        subtext: `Lr ${lrFmt} uH | Cr ${llc.c_r_selected_uF.toFixed(3)} uF | Lm ${lmFmt} uH`
      },
      {
        title: 'Turns Ratio (n)',
        value: nFmt,
        unit: '',
        subtext: `Ideal ${llc.n_calc.toFixed(4)}:1 | R_E ${llc.r_e.toFixed(2)} Ohm`
      },
      {
        title: 'Switching Window',
        value: `${llc.f_sw_min_kHz.toFixed(1)} - ${llc.f_sw_max_kHz.toFixed(1)}`,
        unit: 'kHz',
        subtext: `ZCS peak ${llc.f_peak_kHz.toFixed(1)} kHz | Mg ${llc.mg_min.toFixed(2)} - ${llc.mg_max.toFixed(2)}`
      },
      {
        title: 'Resonant & Sec RMS',
        value: `${llc.i_r_rms.toFixed(2)} / ${llc.i_sec_rms.toFixed(2)}`,
        unit: 'A',
        subtext: `V_Cr(pk) ${llc.v_cr_pk.toFixed(0)} V | ESR <= ${llc.esr_max_mohm.toFixed(2)} mOhm`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const tankRows = [
      rowSpec('Transformer Turns Ratio', 'n / n_t', nFmt, `Ideal ${llc.n_calc.toFixed(4)} | Integrated n_t = ${llc.n_integ_phys.toFixed(2)}:1`, {
        params: [`V_in(nom) = ${inp.v_indc_nom} V`, `V_out = ${inp.v_out} V`, `${isFullBridgeSec ? '2x ' : ''}Rectifier Vf = ${vfUsed.toFixed(1)} V`, `n_override = ${inp.n_override > 0 ? inp.n_override : 'Auto'}`],
        formula: isFullBridgeSec ? 'n_ideal = (V_in(nom) / 2) / (V_out + 2*V_f); n_t = n * sqrt(1 + 1/L_n)' : 'n_ideal = (V_in(nom) / 2) / (V_out + V_f); n_t = n * sqrt(1 + 1/L_n)',
        calc: `(${inp.v_indc_nom} / 2) / (${inp.v_out} + ${vfUsed.toFixed(1)}) = ${llc.n_calc.toFixed(4)} -> Used ${nFmt} (integrated APR n_t = ${llc.n_integ_phys.toFixed(2)}:1)`
      }),
      rowSpec('Gain Window (Min / Normal / Max)', 'M_g', `${llc.mg_min.toFixed(3)} / ${llc.mg_normal_min.toFixed(3)} / ${llc.mg_max.toFixed(3)}`, `${inp.v_indc_max.toFixed(0)}V -> ${inp.v_indc_min.toFixed(0)}V -> ${inp.v_indc_holdup.toFixed(0)}V`, {
        params: [`n = ${llc.n.toFixed(4)}`, `V_out = ${inp.v_out} V`, `V_inDC(max) = ${inp.v_indc_max.toFixed(0)} V`, `V_inDC(min) = ${inp.v_indc_min.toFixed(0)} V`, `V_holdup = ${inp.v_indc_holdup.toFixed(0)} V`],
        formula: 'Mg = n * V_out / (V_inDC / 2)',
        calc: `Min @ ${inp.v_indc_max.toFixed(0)}V: ${llc.mg_min.toFixed(3)} | Norm @ ${inp.v_indc_min.toFixed(0)}V: ${llc.mg_normal_min.toFixed(3)} | Max @ ${inp.v_indc_holdup.toFixed(0)}V: ${llc.mg_max.toFixed(3)}`
      }),
      rowSpec('FHA Peak / No-Load Floor Gain', 'M_g(pk) / M_nl', `${llc.peak_attainable_gain.toFixed(3)} / ${llc.mg_no_load_inf.toFixed(3)}`, `Ln=${llc.l_n_actual.toFixed(2)} (m=${llc.m_inf.toFixed(2)}), Qe=${llc.q_e_actual.toFixed(3)}`, {
        params: [`Ln = ${llc.l_n_actual.toFixed(2)}`, `m = (Lr+Lm)/Lr = ${llc.m_inf.toFixed(2)}`, `Qe = ${llc.q_e_actual.toFixed(3)}`, `f_peak = ${llc.f_peak_kHz.toFixed(1)} kHz`],
        formula: 'Mg(fn) = 1 / sqrt([1 + (1/Ln)*(1 - 1/fn^2)]^2 + [Qe*(fn - 1/fn)]^2); m = Ln + 1',
        calc: `Sub-resonant peak M_peak = ${llc.peak_attainable_gain.toFixed(3)} @ Fx=${(llc.f_peak_kHz / llc.f_0_actual_kHz).toFixed(3)} (Req: ${llc.mg_max.toFixed(3)}); No-load floor = ${llc.mg_no_load_inf.toFixed(3)}`
      }),
      rowSpec('Reflected AC Load Resistance', 'R_E', `${llc.r_e.toFixed(2)} Ohm`, `(8 * n^2 / pi^2) * R_load (R_load=${llc.r_load.toFixed(2)} Ohm)`, {
        params: [`n = ${llc.n.toFixed(4)}`, `V_out = ${inp.v_out} V`, `P_out = ${inp.p_out} W`, `I_out = ${llc.i_out_llc.toFixed(2)} A`, `R_load = ${llc.r_load.toFixed(2)} Ohm`],
        formula: 'R_load = V_out^2 / P_out; R_E = (8 * n^2 / pi^2) * R_load',
        calc: `(8 * ${llc.n.toFixed(4)}^2 / 9.8696) * ${llc.r_load.toFixed(2)} Ohm = ${llc.r_e.toFixed(2)} Ohm`
      }),
      rowSpec('Resonant Capacitor', 'C_r', `${llc.c_r_selected_uF.toFixed(3)} uF`, `Calculated ideal: ${llc.c_r_calc_uF.toFixed(3)} uF`, {
        params: [`Q_e = ${inp.q_e}`, `f_0(target) = ${(inp.f_0_target / 1000).toFixed(1)} kHz`, `R_E = ${llc.r_e.toFixed(2)} Ohm`, `Cr_override = ${inp.c_r_selected > 0 ? (inp.c_r_selected * 1e6).toFixed(3) + ' uF' : 'Auto'}`],
        formula: 'C_r = 1 / (2 * pi * Q_e * f_0 * R_E)',
        calc: `1 / (2 * pi * ${inp.q_e} * ${inp.f_0_target} * ${llc.r_e.toFixed(2)}) = ${llc.c_r_calc_uF.toFixed(3)} uF -> Selected: ${llc.c_r_selected_uF.toFixed(3)} uF`
      }),
      rowSpec('Resonant Inductor', 'L_r', `${lrFmt} uH`, `Ideal: ${lrCalcFmt} uH | Skin delta=${llc.delta_skin_mm.toFixed(2)} mm`, {
        params: [`f_0(target) = ${(inp.f_0_target / 1000).toFixed(1)} kHz`, `C_r = ${llc.c_r_selected_uF.toFixed(3)} uF`, `delta_Cu = ${llc.delta_skin_mm.toFixed(2)} mm (strand <= ${(2 * llc.delta_skin_mm).toFixed(2)} mm)`],
        formula: 'L_r = 1 / ((2 * pi * f_0)^2 * C_r); delta = 66.1 / sqrt(f_0)',
        calc: `Ideal ${lrCalcFmt} uH -> Selected ${lrFmt} uH | Copper skin depth ${llc.delta_skin_mm.toFixed(2)} mm`
      }),
      rowSpec('Magnetizing Inductance', 'L_m', `${lmFmt} uH`, `Ideal: ${lmCalcFmt} uH (Ln=${llc.l_n_actual.toFixed(2)}, m=${llc.m_inf.toFixed(2)})`, {
        params: [`L_n = ${inp.l_n}`, `m = ${llc.m_inf.toFixed(2)}`, `L_r = ${lrFmt} uH`, `Lm_override = ${inp.l_m_selected > 0 ? (inp.l_m_selected * 1e6).toFixed(2) + ' uH' : 'Auto'}`],
        formula: 'L_m = L_n * L_r = (m - 1) * L_r',
        calc: `${inp.l_n} * ${lrFmt} uH = ${lmCalcFmt} uH -> Selected: ${lmFmt} uH`
      }),
      rowSpec('Natural Resonant Frequency & Z_0', 'f_0 / Z_0', `${llc.f_0_actual_kHz.toFixed(1)} kHz / ${llc.z_0.toFixed(2)} Ohm`, `Actual Ln=${llc.l_n_actual.toFixed(2)}, Qe=${llc.q_e_actual.toFixed(3)}`, {
        params: [`L_r = ${llc.l_r_selected_uH.toFixed(1)} uH`, `C_r = ${llc.c_r_selected_uF.toFixed(3)} uF`, `L_m = ${llc.l_m_selected_uH.toFixed(0)} uH`],
        formula: 'f_0 = 1 / (2 * pi * sqrt(L_r * C_r)); Z_0 = sqrt(L_r / C_r); Q_e = Z_0 / R_E',
        calc: `f_0 = ${llc.f_0_actual_kHz.toFixed(1)} kHz | Z_0 = ${llc.z_0.toFixed(2)} Ohm | Q_e = ${llc.q_e_actual.toFixed(3)}`
      }),
      rowSpec('Switching Window & ZPA ZVS Boundary', 'f_sw(min..max)', `${llc.f_sw_min_kHz.toFixed(1)} - ${llc.f_sw_max_kHz.toFixed(1)} kHz`, `f_ZPA = ${llc.f_zpa_kHz.toFixed(1)} kHz (Peak ${llc.f_peak_kHz.toFixed(1)} kHz) | +${llc.zvs_margin_pct.toFixed(1)}% ZVS`, {
        params: [`f_0 = ${llc.f_0_actual_kHz.toFixed(1)} kHz`, `Mg_max = ${llc.mg_max.toFixed(3)}`, `Mg_min = ${llc.mg_min.toFixed(3)}`, `Ln = ${llc.l_n_actual.toFixed(2)}`, `Qe = ${llc.q_e_actual.toFixed(3)}`],
        formula: 'Solve Mg(fn_min) = Mg_max above inductive ZPA ridge f_ZPA and Mg(fn_max) = Mg_min above resonance',
        calc: `Peak @ ${llc.f_peak_kHz.toFixed(1)} kHz | ZPA @ ${llc.f_zpa_kHz.toFixed(1)} kHz | f_sw = ${llc.f_sw_min_kHz.toFixed(1)} - ${llc.f_sw_max_kHz.toFixed(1)} kHz`
      }),
      rowSpec('Dead-Time Midpoint ZVS Charge', 'I_m(nl) / I_zvs', `${llc.i_m_pk_noload.toFixed(2)} A / ${llc.i_zvs_req.toFixed(2)} A`, `${llc.zvs_deadtime_ok ? 'ZVS OK' : 'Low Charge'} @ T_D=${llc.t_dead_ns.toFixed(0)}ns | Q_zvs <= ${Math.min(llc.q_zvs1, llc.q_zvs2).toFixed(2)}`, {
        params: [`T_D = ${llc.t_dead_ns.toFixed(0)} ns`, `C_zvs = ${llc.c_zvs_pf.toFixed(0)} pF`, `V_inDC(max) = ${inp.v_indc_max.toFixed(0)} V`, `L_m = ${llc.l_m_selected_uH.toFixed(0)} uH`],
        formula: 'I_zvs >= C_zvs * V_inDC(max) / T_D; Q_e <= min(Q_zvs1, Q_zvs2)',
        calc: `I_m(f_max) = ${llc.i_m_pk_noload.toFixed(2)} A vs Req ${llc.i_zvs_req.toFixed(2)} A | Q_zvs1=${llc.q_zvs1.toFixed(2)}, Q_zvs2=${llc.q_zvs2.toFixed(2)}`
      })
    ];

    const stressRows = [
      rowSpec('LLC Stage Input Power & Loss', 'P_in / P_loss', `${llc.p_in_llc.toFixed(1)} W / ${llc.p_loss_llc.toFixed(1)} W`, `At ${(inp.eff_llc * 100).toFixed(1)}% target efficiency`, {
        params: [`P_out = ${inp.p_out} W`, `eta_LLC = ${(inp.eff_llc * 100).toFixed(1)}%`],
        formula: 'P_in = P_out / eta_LLC; P_loss = P_in - P_out',
        calc: `${inp.p_out} / ${inp.eff_llc.toFixed(2)} = ${llc.p_in_llc.toFixed(1)} W (loss ${llc.p_loss_llc.toFixed(1)} W)`
      }),
      rowSpec('Primary Load & Magnetizing RMS', 'I_pri / I_m', `${llc.i_pri_rms.toFixed(2)} A / ${llc.i_m_rms.toFixed(2)} A`, `At f_sw(min) = ${llc.f_sw_min_kHz.toFixed(1)} kHz`, {
        params: [`I_out = ${llc.i_out_llc.toFixed(2)} A`, `K_ovld = ${inp.overload_margin.toFixed(2)}`, `n = ${llc.n.toFixed(2)}`, `f_sw(min) = ${llc.f_sw_min_kHz.toFixed(1)} kHz`, `L_m = ${llc.l_m_selected_uH.toFixed(0)} uH`],
        formula: 'I_pri = (pi/(2*sqrt(2))) * (I_out*K_ovld/n); I_m = (sqrt(2)*n*V_out_eff) / (pi^2 * f_sw(min) * L_m)',
        calc: `I_pri = ${llc.i_pri_rms.toFixed(2)} A; I_m = ${llc.i_m_rms.toFixed(2)} A`
      }),
      rowSpec('Primary Resonant RMS Current', 'I_r(rms)', `${llc.i_r_rms.toFixed(2)} A`, 'sqrt(I_pri^2 + I_m^2), transformer primary rating', {
        params: [`I_pri = ${llc.i_pri_rms.toFixed(2)} A`, `I_m = ${llc.i_m_rms.toFixed(2)} A`],
        formula: 'I_r(rms) = sqrt(I_pri^2 + I_m^2)',
        calc: `sqrt(${llc.i_pri_rms.toFixed(2)}^2 + ${llc.i_m_rms.toFixed(2)}^2) = ${llc.i_r_rms.toFixed(2)} A`
      }),
      rowSpec('Secondary Total & Winding RMS', 'I_sec / I_ws', `${llc.i_sec_rms.toFixed(2)} A / ${llc.i_ws_rms.toFixed(2)} A`, `${(inp.rectifier_type || '').replace(/_/g, ' ')}`, {
        params: [`n = ${llc.n.toFixed(2)}`, `I_pri = ${llc.i_pri_rms.toFixed(2)} A`, `Topology = ${(inp.rectifier_type || '').replace(/_/g, ' ')}`],
        formula: isFullBridgeSec ? 'I_sec = n * I_pri; I_ws = I_sec (single full-bridge winding)' : 'I_sec = n * I_pri; I_ws = I_sec / sqrt(2) (center-tapped dual winding)',
        calc: `${llc.n.toFixed(2)} * ${llc.i_pri_rms.toFixed(2)} = ${llc.i_sec_rms.toFixed(2)} A total -> I_ws = ${llc.i_ws_rms.toFixed(2)} A RMS`
      }),
      rowSpec('Secondary Average Current', 'I_savg', `${llc.i_savg.toFixed(2)} A`, 'Half-wave average per rectifier device', {
        params: [`I_sec = ${llc.i_sec_rms.toFixed(2)} A`],
        formula: 'I_savg = (sqrt(2) * I_sec) / pi',
        calc: `(1.4142 * ${llc.i_sec_rms.toFixed(2)}) / pi = ${llc.i_savg.toFixed(2)} A per switch`
      }),
      rowSpec('Resonant Inductor AC Voltage', 'V_Lr(ac)', `${llc.v_lr_ac.toFixed(1)} V`, '2*pi*f_sw(min)*L_r*I_r', {
        params: [`f_sw(min) = ${llc.f_sw_min_kHz.toFixed(1)} kHz`, `L_r = ${llc.l_r_selected_uH.toFixed(1)} uH`, `I_r = ${llc.i_r_rms.toFixed(2)} A`],
        formula: 'V_Lr(ac) = 2 * pi * f_sw(min) * L_r * I_r',
        calc: `2 * pi * ${llc.f_sw_min_kHz.toFixed(1)}kHz * ${llc.l_r_selected_uH.toFixed(1)}uH * ${llc.i_r_rms.toFixed(2)}A = ${llc.v_lr_ac.toFixed(1)} V`
      }),
      rowSpec('Resonant Cap Voltage (Peak / Valley)', 'V_Cr(pk / val)', `${llc.v_cr_pk.toFixed(1)} V / ${llc.v_cr_valley.toFixed(1)} V`, `AC = ${llc.v_cr_ac.toFixed(1)} V, RMS = ${llc.v_cr_rms.toFixed(1)} V`, {
        params: [`V_inDC(max) = ${inp.v_indc_max.toFixed(0)} V`, `f_sw(min) = ${llc.f_sw_min_kHz.toFixed(1)} kHz`, `C_r = ${llc.c_r_selected_uF.toFixed(3)} uF`, `I_r = ${llc.i_r_rms.toFixed(2)} A`],
        formula: 'V_Cr_ac = I_r/(2*pi*f_min*C_r); V_Cr(pk/val) = V_inDC_max/2 +/- sqrt(2)*V_Cr_ac; V_Cr_rms = sqrt((V_in/2)^2 + V_Cr_ac^2)',
        calc: `${(inp.v_indc_max / 2).toFixed(1)} +/- 1.4142*${llc.v_cr_ac.toFixed(1)} -> Peak ${llc.v_cr_pk.toFixed(1)} V, Valley ${llc.v_cr_valley.toFixed(1)} V, RMS ${llc.v_cr_rms.toFixed(1)} V`
      }),
      rowSpec('Primary MOSFET Rating', 'V_ds / I_d', `>= ${llc.v_ds_pri_min.toFixed(0)} V / ${llc.i_d_pri_min.toFixed(2)} A`, `${inp.margin_v_pri}x V_inDC(max) (2x I_rms & 2x FET/pri-Cu loss vs FB)`, {
        params: [`V_inDC(max) = ${inp.v_indc_max.toFixed(0)} V`, `I_r(rms) = ${llc.i_r_rms.toFixed(2)} A`, `Margin_V = ${inp.margin_v_pri}x`, `Margin_I = ${inp.margin_i}x`],
        formula: 'V_ds_pri >= Margin_V * V_inDC(max); I_d_pri >= Margin_I * I_r(rms)',
        calc: `${inp.margin_v_pri} * ${inp.v_indc_max.toFixed(0)} = ${llc.v_ds_pri_min.toFixed(0)} V; ${inp.margin_i} * ${llc.i_r_rms.toFixed(2)} = ${llc.i_d_pri_min.toFixed(2)} A`
      }),
      rowSpec('Secondary Rectifier Rating', 'V_ds / I_d', `>= ${llc.v_ds_sec_min.toFixed(1)} V / ${llc.i_d_sec_min.toFixed(2)} A`, `${inp.margin_v_sec}x PIV (${isFullBridgeSec ? 'FB: 1x PIV, 2x Vf, 0.5x sec-Cu' : 'CT: 2x PIV, 0.5x Vf, 2x sec-Cu'})`, {
        params: [`V_out = ${inp.v_out} V`, `Topology = ${(inp.rectifier_type || '').replace(/_/g, ' ')}`, `I_savg = ${llc.i_savg.toFixed(2)} A`, `Margin = ${inp.margin_v_sec}x`],
        formula: isFullBridgeSec ? 'V_ds_sec >= Margin * V_out; I_d_sec >= I_savg' : 'V_ds_sec >= Margin * (2 * V_out); I_d_sec >= I_savg',
        calc: `${isFullBridgeSec ? inp.margin_v_sec + ' * ' + inp.v_out : inp.margin_v_sec + ' * 2 * ' + inp.v_out} = ${llc.v_ds_sec_min.toFixed(1)} V; I_d >= ${llc.i_d_sec_min.toFixed(2)} A`
      }),
      rowSpec('Output Cap Ripple & ESR / V_dc', 'I_Cout / ESR', `${llc.i_cout_rms.toFixed(2)} A / <= ${llc.esr_max_mohm.toFixed(2)} mOhm`, `I_RECT=${llc.i_rect_rms.toFixed(2)} A, V_dc >= ${llc.c_sec_voltage_rating} V for <= ${(inp.delta_vout_pkpk * 1000).toFixed(0)} mVpp`, {
        params: [`I_out = ${llc.i_out_llc.toFixed(2)} A`, `Delta_Vout = ${(inp.delta_vout_pkpk * 1000).toFixed(0)} mVpp`, `V_out = ${inp.v_out} V`],
        formula: 'I_RECT = (pi/(2*sqrt(2)))*I_out; I_Cout = sqrt(I_RECT^2 - I_out^2); ESR_max = Delta_Vout / ((pi/2)*I_out)',
        calc: `I_RECT=${llc.i_rect_rms.toFixed(2)}A -> I_Cout=${llc.i_cout_rms.toFixed(2)}A; ESR <= ${(inp.delta_vout_pkpk * 1000).toFixed(0)}mV / ${llc.i_rect_pk.toFixed(2)}A = ${llc.esr_max_mohm.toFixed(2)} mOhm (Cap >= ${llc.c_sec_voltage_rating}V)`
      }),
      rowSpec('Brown-In / BLK Divider', 'K_BLK / R_up / R_lo', `${llc.k_blk.toFixed(0)} / ${llc.r_blk_upper_Mohm.toFixed(2)}M / ${llc.r_blk_lower_kohm.toFixed(1)}k`, `Brown-in @ ${inp.v_blk_start.toFixed(0)} V, R_total=${llc.r_blk_total_Mohm.toFixed(2)} MOhm, ${(inp.p_blk_sns * 1000).toFixed(0)} mW`, {
        params: [`V_start = ${inp.v_blk_start.toFixed(0)} V`, `V_BLK_th = ${inp.v_blk_th} V`, `V_in(nom) = ${inp.v_indc_nom} V`, `P_BLK = ${(inp.p_blk_sns * 1000).toFixed(0)} mW`],
        formula: 'K_BLK = V_start / V_BLK_th; R_tot = V_in(nom)^2 / P_BLK; R_lo = R_tot / K_BLK; R_up = R_tot - R_lo',
        calc: `K_BLK=${llc.k_blk.toFixed(1)}, R_tot=${llc.r_blk_total_Mohm.toFixed(2)}MOhm -> R_up=${llc.r_blk_upper_Mohm.toFixed(2)}MOhm, R_lo=${llc.r_blk_lower_kohm.toFixed(1)}kOhm`
      }),
      rowSpec('Current Sense Network (ISNS)', 'V_fl / K / R_isns', `${llc.v_isns_fl.toFixed(2)} V / ${llc.k_isns.toFixed(2)} / ${llc.r_isns.toFixed(1)} Ohm`, `C_isns = ${(inp.c_isns * 1e12).toFixed(0)} pF, V_ocp1 = ${inp.v_ocp1} V`, {
        params: [`V_ocp1 = ${inp.v_ocp1} V`, `P_out = ${inp.p_out} W`, `eta_LLC = ${inp.eff_llc}`, `V_in(nom) = ${inp.v_indc_nom} V`, `C_r = ${llc.c_r_selected_uF.toFixed(3)} uF`, `C_isns = ${(inp.c_isns * 1e12).toFixed(0)} pF`],
        formula: 'K_isns = V_isns_fl / (P_out / (eta_LLC * V_in(nom))); R_isns = (K_isns * C_r) / C_isns',
        calc: `V_fl=${llc.v_isns_fl.toFixed(2)}V -> K_isns=${llc.k_isns.toFixed(3)} Ohm -> R_isns=${llc.r_isns.toFixed(1)} Ohm`
      })
    ];

    const tabs = [
      {
        id: 'tab-tank',
        label: 'Resonant Tank & Gain',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(tankRows)
      },
      {
        id: 'tab-stress',
        label: 'Component Stress & Protection',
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
        heading: '1. Half-Bridge LLC Specifications & Targets',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Output Voltage (V_out)', String(inp.v_out), 'VDC', 'Regulated secondary DC output rail'],
          ['Rated Output Power (P_out)', String(inp.p_out), 'W', 'Continuous full-load output power'],
          ['DC Bus Nominal / Holdup', `${inp.v_indc_nom} / ${inp.v_indc_holdup}`, 'VDC', 'Nominal operating bus and holdup brownout floor'],
          ['DC Bus Operating Window', `${inp.v_indc_min.toFixed(0)} - ${inp.v_indc_max.toFixed(0)}`, 'VDC', 'Steady-state minimum and maximum input bus'],
          ['Target Resonant Frequency (f_0)', String(inp.f_0_target / 1000), 'kHz', 'Series resonant frequency of L_r and C_r'],
          ['Tank Ratios (L_n / Q_e)', `${inp.l_n} / ${inp.q_e}`, '-', 'Selected magnetizing ratio and loaded quality factor'],
          ['Secondary Rectifier', (inp.rectifier_type || '').replace(/_/g, ' '), '-', 'Secondary synchronous / diode bridge topology']
        ]
      },
      {
        heading: '2. Resonant Tank & Gain Synthesis Results',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: tankRows
      },
      {
        heading: '3. Component Stress, Output Filter & Protection Results',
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
        heading: '2.1 Resonant Tank & FHA Gain Synthesis Calculations',
        items: [
          {
            name: 'Transformer Turns Ratio',
            formula: isFullBridgeSec ? 'n = (V_in(nom) / 2) / (V_out + 2*V_f)' : 'n = (V_in(nom) / 2) / (V_out + V_f)',
            substitution: `(${inp.v_indc_nom} V / 2) / (${inp.v_out} V + ${vfUsed.toFixed(1)} V) = ${llc.n_calc.toFixed(4)}`,
            result: `n = ${nFmt}`
          },
          {
            name: 'Required Voltage Gain Window (Mg_min .. Mg_max)',
            formula: 'Mg_min = n * V_out / (V_inDC_max / 2); Mg_max = n * V_out / (V_holdup / 2)',
            substitution: `${llc.n.toFixed(2)} * ${inp.v_out} / (${inp.v_indc_max.toFixed(0)}/2); ${llc.n.toFixed(2)} * ${inp.v_out} / (${inp.v_indc_holdup.toFixed(0)}/2)`,
            result: `Mg_min = ${llc.mg_min.toFixed(3)}, Mg_max = ${llc.mg_max.toFixed(3)} (No-load floor: ${llc.mg_no_load_inf.toFixed(3)})`
          },
          {
            name: 'Reflected Equivalent AC Load Resistance',
            formula: 'R_E = (8 * n^2 / pi^2) * (V_out / I_out)',
            substitution: `(8 * ${llc.n.toFixed(2)}^2 / pi^2) * (${inp.v_out} V / ${llc.i_out_llc.toFixed(2)} A)`,
            result: `${llc.r_e.toFixed(2)} Ohm`
          },
          {
            name: 'Resonant Tank Component Synthesis',
            formula: 'C_r = 1 / (2*pi*Q_e*f0*R_E); L_r = 1 / ((2*pi*f0)^2 * C_r); L_m = L_n * L_r',
            substitution: `Ideal: Cr=${llc.c_r_calc_uF.toFixed(3)}uF, Lr=${llc.l_r_calc_uH.toFixed(1)}uH, Lm=${llc.l_m_calc_uH.toFixed(0)}uH | Selected f0=1/(2*pi*sqrt(Lr*Cr))`,
            result: `Cr=${llc.c_r_selected_uF.toFixed(3)} uF, Lr=${llc.l_r_selected_uH.toFixed(1)} uH, Lm=${llc.l_m_selected_uH.toFixed(0)} uH (f0=${llc.f_0_actual_kHz.toFixed(1)} kHz)`
          },
          {
            name: 'FHA Gain Verification & Switching Frequency Envelope',
            formula: 'Mg(fn) = 1 / sqrt([1 + (1/Ln)(1 - 1/fn^2)]^2 + [Qe(fn - 1/fn)]^2)',
            substitution: `Solved with Ln=${llc.l_n_actual.toFixed(2)}, Qe=${llc.q_e_actual.toFixed(3)}: M_peak=${llc.peak_attainable_gain.toFixed(3)} @ ${llc.f_peak_kHz.toFixed(1)} kHz`,
            result: `f_sw = ${llc.f_sw_min_kHz.toFixed(1)} - ${llc.f_sw_max_kHz.toFixed(1)} kHz (+${llc.zvs_margin_pct.toFixed(1)}% ZVS margin)`
          }
        ]
      },
      {
        heading: '2.2 Current/Voltage Stress, Output Filter & Protection Calculations',
        items: [
          {
            name: 'Primary Load, Magnetizing & Resonant RMS Currents',
            formula: 'I_pri = (pi/2*sqrt(2))*(I_out*K_ovld/n); I_m = (sqrt(2)*n*V_out)/(pi^2*f_min*L_m); I_r = sqrt(I_pri^2+I_m^2)',
            substitution: `I_pri=${llc.i_pri_rms.toFixed(2)} A; I_m=${llc.i_m_rms.toFixed(2)} A @ ${llc.f_sw_min_kHz.toFixed(1)} kHz`,
            result: `I_r(rms) = ${llc.i_r_rms.toFixed(2)} A`
          },
          {
            name: 'Secondary Winding & Rectifier Device Currents',
            formula: isFullBridgeSec ? 'I_sec = n*I_pri; I_ws = I_sec (Full-Bridge); I_savg = (sqrt(2)*I_sec)/pi' : 'I_sec = n*I_pri; I_ws = I_sec/sqrt(2) (Center-Tapped); I_savg = (sqrt(2)*I_sec)/pi',
            substitution: `${llc.n.toFixed(2)} * ${llc.i_pri_rms.toFixed(2)} A = ${llc.i_sec_rms.toFixed(2)} A`,
            result: `I_ws = ${llc.i_ws_rms.toFixed(2)} A RMS, I_savg = ${llc.i_savg.toFixed(2)} A`
          },
          {
            name: 'Resonant Inductor & Capacitor Voltage Stress',
            formula: 'V_Lr = 2*pi*f_min*L_r*I_r; V_Cr_ac = I_r/(2*pi*f_min*C_r); V_Cr_pk = V_in_max/2 + sqrt(2)*V_Cr_ac',
            substitution: `V_in_max/2=${(inp.v_indc_max / 2).toFixed(1)} V, V_Cr_ac=${llc.v_cr_ac.toFixed(1)} V, V_Cr_rms=${llc.v_cr_rms.toFixed(1)} V`,
            result: `V_Lr=${llc.v_lr_ac.toFixed(1)} V, V_Cr(pk)=${llc.v_cr_pk.toFixed(1)} V (Valley: ${llc.v_cr_valley.toFixed(1)} V)`
          },
          {
            name: 'Primary & Secondary Semiconductor Stress Margins',
            formula: isFullBridgeSec ? 'V_pri >= Margin_V*V_in_max, I_pri >= Margin_I*I_r; V_sec >= Margin_S*V_out' : 'V_pri >= Margin_V*V_in_max, I_pri >= Margin_I*I_r; V_sec >= Margin_S*2*V_out',
            substitution: `${inp.margin_v_pri} * ${inp.v_indc_max.toFixed(0)} V = ${llc.v_ds_pri_min.toFixed(0)} V; Secondary I_avg = ${llc.i_d_sec_min.toFixed(2)} A`,
            result: `Pri >= ${llc.v_ds_pri_min.toFixed(0)} V / ${llc.i_d_pri_min.toFixed(2)} A; Sec >= ${llc.v_ds_sec_min.toFixed(1)} V / ${llc.i_d_sec_min.toFixed(2)} A`
          },
          {
            name: 'LLC Output Capacitor Bank & Max ESR',
            formula: 'I_RECT = (pi/2*sqrt(2))*I_out; I_Cout = sqrt(I_RECT^2 - I_out^2); ESR_max = Delta_Vout / ((pi/2)*I_out)',
            substitution: `I_RECT=${llc.i_rect_rms.toFixed(2)} A; Delta_Vout=${(inp.delta_vout_pkpk * 1000).toFixed(0)} mVpp / ${llc.i_rect_pk.toFixed(2)} A_pk`,
            result: `I_Cout = ${llc.i_cout_rms.toFixed(2)} A RMS, ESR <= ${llc.esr_max_mohm.toFixed(2)} mOhm (>= ${llc.c_sec_voltage_rating} V)`
          },
          {
            name: 'Brown-In Divider & Current-Sense (ISNS) Network',
            formula: 'K_BLK = V_start/V_BLK_th; R_tot = V_in^2/P_BLK; R_isns = (V_isns_fl / (P_out/(eta*V_in))) * C_r / C_isns',
            substitution: `K_BLK=${llc.k_blk.toFixed(0)}, R_tot=${llc.r_blk_total_Mohm.toFixed(2)}MOhm; K_ISNS=${llc.k_isns.toFixed(3)} Ohm`,
            result: `R_up=${llc.r_blk_upper_Mohm.toFixed(2)} MOhm, R_lo=${llc.r_blk_lower_kohm.toFixed(1)} kOhm; R_isns=${llc.r_isns.toFixed(1)} Ohm`
          }
        ]
      }
    ];

    const designRules = [
      'Maintain minimum ZVS operating frequency above the sub-resonant peak-gain boundary (f_sw(min) > f_peak) across full load and hold-up brownout.',
      'Ensure high-frequency no-load gain Ln / (Ln + 1) stays below Mg_min or enable burst-mode regulation to prevent output overvoltage at light load.',
      'Select a low-loss polypropylene film (MKP/FKP) resonant capacitor C_r rated above V_Cr(pk) with margin for RMS ripple heating.',
      'Parallel LLC output capacitors symmetrically on the PCB with matched impedance paths so high-frequency rectifier ripple current shares evenly.',
      'Keep the high dv/dt half-bridge switch node compact and shield the ISNS capacitive divider traces from switch-node coupling.'
    ];

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    const iPriPk = llc.i_pri_rms * Math.SQRT2;
    const iMPk = llc.i_m_rms * Math.sqrt(3.0);
    const iRpk = Math.max(llc.i_r_rms * Math.SQRT2, iPriPk + iMPk * 0.5);
    const vLrPk = llc.v_lr_ac * Math.SQRT2;
    const vD1SecMax = (isFullBridgeSec ? 1.0 : 2.0) * (inp.v_out + vfDiode);
    const q1CurPts = [];
    const vLrPts = [];
    const iLrPts = [];
    const iNpLoadPts = [];
    const iNsPts = [];
    for (let i = 0; i <= 48; i++) {
      const ph = i / 48;
      const imVal = ph <= 0.5 ? (-iMPk + 4.0 * iMPk * ph) : (iMPk - 4.0 * iMPk * (ph - 0.5));
      const iload = iPriPk * Math.sin(2.0 * Math.PI * ph);
      const ir = imVal + iload;
      const isec = ph <= 0.5 ? llc.i_rect_pk * Math.sin((ph / 0.5) * Math.PI) : 0;
      q1CurPts.push([ph, ph <= 0.5 ? ir : 0]);
      iLrPts.push([ph, ir]);
      vLrPts.push([ph, vLrPk * Math.cos(2.0 * Math.PI * ph)]);
      iNpLoadPts.push([ph, iload]);
      iNsPts.push([ph, isec]);
    }
    const trueIrPk = Math.max(...iLrPts.map(p => Math.abs(p[1])), 0.1);
    const llcPoster = {
      xLabel: `LLC Resonant Period @ f_sw(min) = ${llc.f_sw_min_kHz.toFixed(1)} kHz (50% Duty)`,
      phases: [
        { t0: 0, t1: 0.5, label: 't1 (Q1 ON)', color: 'rgba(29, 78, 216, 0.04)' },
        { t0: 0.5, t1: 1.0, label: 't2 (Q2 ON)', color: 'rgba(185, 28, 28, 0.03)' }
      ],
      channels: [
        { label: 'Q1 FET Voltage (V_DS)', rangeText: `0 -> ${inp.v_indc_max.toFixed(0)} V`, color: '#b91c1c', yMin: 0, yMax: inp.v_indc_max, pts: [[0, 0], [0.5, 0], [0.5, inp.v_indc_max], [1, inp.v_indc_max]] },
        { label: 'Q1 FET Current (I_Q1)', rangeText: `-${iMPk.toFixed(1)} -> ${trueIrPk.toFixed(1)} A`, color: '#1d4ed8', zeroAxis: true, yMin: -iMPk * 1.2, yMax: trueIrPk, pts: q1CurPts },
        { label: 'Lr Inductor Voltage (V_Lr)', rangeText: `+/-${vLrPk.toFixed(0)} V`, color: '#b91c1c', zeroAxis: true, yMin: -vLrPk, yMax: vLrPk, pts: vLrPts },
        { label: 'Lr Resonant Current (I_r)', rangeText: `+/-${trueIrPk.toFixed(1)} A`, color: '#1d4ed8', zeroAxis: true, yMin: -trueIrPk, yMax: trueIrPk, pts: iLrPts },
        { label: 'Np Primary Reflected I', rangeText: `+/-${iPriPk.toFixed(1)} A`, color: '#1d4ed8', zeroAxis: true, yMin: -iPriPk, yMax: iPriPk, pts: iNpLoadPts },
        { label: 'Ns & D1 Diode Current', rangeText: `0 -> ${llc.i_rect_pk.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: llc.i_rect_pk, pts: iNsPts },
        { label: 'D1 Diode Voltage', rangeText: `0 / -${vD1SecMax.toFixed(0)} V`, color: '#b91c1c', zeroAxis: true, yMin: -vD1SecMax, yMax: 0.1 * vD1SecMax, pts: [[0, 0], [0.5, 0], [0.5, -vD1SecMax], [1, -vD1SecMax]] }
      ]
    };

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'llc',
        primaryTabLabel: 'Gain Curve Mg(fn)',
        secondaryTabLabel: 'Peak Gain vs. Qe',
        title: 'LLC Resonant Voltage Gain vs. Frequency — Mg(fn)',
        peakTitle: 'Attainable Peak Gain vs. Quality Factor — Mg(peak) by Ln',
        badge: `Ln = ${llc.l_n_actual.toFixed(2)} | Qe = ${llc.q_e_actual.toFixed(3)}`,
        peakBadge: `Active Ln = ${llc.l_n_actual.toFixed(2)} | Qe = ${llc.q_e_actual.toFixed(3)}`,
        curve: data.gain_curve,
        peakCurves: data.peak_curves,
        posterWaveforms: llcPoster,
        l_n: llc.l_n_actual,
        q_e: llc.q_e_actual,
        mgMin: llc.mg_min,
        mgMax: llc.mg_max,
        mgNoLoadInf: llc.mg_no_load_inf,
        fnPeak: llc.f_peak_kHz / llc.f_0_actual_kHz,
        gainPeak: llc.peak_attainable_gain,
        fPeakKhz: llc.f_peak_kHz,
        fnMinOp: llc.fn_min_op,
        fnMaxOp: llc.fn_max_op,
        fswMinKhz: llc.f_sw_min_kHz,
        fswMaxKhz: llc.f_sw_max_kHz,
        f0Khz: llc.f_0_actual_kHz,
        gainAtFnMin: fhaGain(llc.fn_min_op, llc.l_n_actual, llc.q_e_actual),
        gainAtFnMax: fhaGain(llc.fn_max_op, llc.l_n_actual, llc.q_e_actual),
        currentSweep: data.current_sweep,
        lossCurve: data.loss_curve,
        iPriRms: llc.i_pri_rms,
        iMRms: llc.i_m_rms,
        iRRms: llc.i_r_rms,
        iOutPeak: llc.i_rect_pk,
        rectifierType: inp.rectifier_type,
        charts: [
          {
            key: 'gain',
            tabLabel: 'Gain Curve Mg(fn)',
            title: 'LLC Resonant Voltage Gain vs. Frequency — Mg(fn)',
            badge: `Ln = ${llc.l_n_actual.toFixed(2)} | Qe = ${llc.q_e_actual.toFixed(3)}`,
            renderer: 'renderGainChart'
          },
          {
            key: 'peak',
            tabLabel: 'Peak Gain vs. Qe',
            title: 'Attainable Peak Gain vs. Quality Factor — Mg(peak) by Ln',
            badge: `Active Ln = ${llc.l_n_actual.toFixed(2)} | Qe = ${llc.q_e_actual.toFixed(3)}`,
            renderer: 'renderPeakGainChart'
          },
          {
            key: 'currents',
            tabLabel: 'Tank Currents & V_Cr(f)',
            title: 'Resonant Tank Currents & Capacitor AC Stress vs. Frequency',
            badge: `I_r = ${llc.i_r_rms.toFixed(2)} A | V_Cr(ac) = ${llc.v_cr_ac.toFixed(0)} V`,
            renderer: 'renderLlcCurrentSweepChart'
          },
          {
            key: 'waveforms',
            tabLabel: `Waveforms @ ${llc.f_sw_min_kHz.toFixed(1)} kHz`,
            title: `Resonant Tank & Secondary Rectifier Waveforms (@ f_sw(min) = ${llc.f_sw_min_kHz.toFixed(1)} kHz)`,
            badge: `I_r(pk) = ${(llc.i_r_rms * Math.SQRT2).toFixed(1)} A | I_rect(pk) = ${llc.i_rect_pk.toFixed(1)} A`,
            renderer: 'renderLlcWaveformChart'
          },
          {
            key: 'poster-waveforms',
            tabLabel: 'Poster Waveforms (7-Trace)',
            title: `LLC Half-Bridge Switching Waveforms (Q1, Lr, Np, Ns & D1 @ ${llc.f_sw_min_kHz.toFixed(1)} kHz)`,
            badge: `V_in ${inp.v_indc_max}V | I_r(pk) ${trueIrPk.toFixed(1)}A | V_D1 ${vD1SecMax.toFixed(0)}V`,
            renderer: 'renderPosterWaveformsChart'
          },
          {
            key: 'loss',
            tabLabel: 'Efficiency Curve',
            title: 'Half-Bridge LLC Efficiency & Total Power Loss vs. Load Current',
            badge: `${(inp.eff_llc * 100).toFixed(1)}% Target`,
            renderer: 'renderFlybackLossChart'
          }
        ]
      },
      tabs,
      bom,
      report: {
        title: `Half-Bridge LLC Design Report: ${inp.v_out}V @ ${inp.p_out}W`,
        subtitle: `Isolated Half-Bridge LLC Resonant DC-DC Converter (${inp.v_indc_nom}V Bus)`,
        summaryLine: `Output: ${inp.v_out} VDC @ ${inp.p_out} W (${llc.i_out_llc.toFixed(2)} A) | Input Bus: ${inp.v_indc_holdup}-${inp.v_indc_max} VDC | n = ${llc.n.toFixed(2)}:1, f_0 = ${llc.f_0_actual_kHz.toFixed(1)} kHz`,
        filePrefix: `Half_Bridge_LLC_Report_${inp.v_out}V_${inp.p_out}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'hb-llc',
    number: '02',
    category: 'DC/DC Isolated',
    reference: 'Resonant Half-Bridge Topology',
    breadcrumb: 'Catalog / DC-DC Isolated / Calc 02',
    title: 'Half-Bridge LLC Resonant Converter',
    shortTitle: 'Half-Bridge LLC Converter',
    presetLabel: 'Load 1 kW / 54 V Preset',
    emptyDescription: 'Populate the DC input bus and output specifications on the left, or select Load 1 kW / 54 V Preset to inspect a 390 V DC-to-54 V Half-Bridge LLC design baseline.',
    subtitle: 'First Harmonic Approximation (FHA) gain synthesis, resonant tank sizing (Lr, Cr, Lm), ZVS/ZCS envelope verification, and semiconductor/filter stress.',
    cardSpecs: [
      { label: 'DC Input Bus', value: '300 - 410 VDC (Nom 390V)' },
      { label: 'Output Range', value: '12V - 54V+ DC (100W - 3kW+)' },
      { label: 'Secondary', value: 'Center-Tapped / Full-Bridge' },
      { label: 'Methodology', value: 'FHA Gain + Peak Qe Curves' }
    ],
    inputPanels: [
      {
        title: '01 / DC Input & Output Specifications',
        badge: 'Half-Bridge LLC',
        rows: [
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_out', label: 'Output Voltage (V_out)', unit: 'VDC', placeholder: '54' },
              { id: 'p_out', label: 'Rated Power (P_out)', unit: 'W', placeholder: '1000' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_indc_nom', label: 'Nominal Bus (V_in(nom))', unit: 'VDC', placeholder: '390' },
              { id: 'v_indc_holdup', label: 'Holdup Min (V_holdup)', unit: 'VDC', placeholder: '300' }
            ]
          },
          {
            type: 'pair',
            label: 'Steady-State DC Bus Window',
            unit: 'VDC (Min / Max)',
            fields: [
              { id: 'v_indc_min', placeholder: '310' },
              { id: 'v_indc_max', placeholder: '410' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 'f_0_target_khz', label: 'Resonant f_0', unit: 'kHz', placeholder: '100' },
              { id: 'eff_llc_pct', label: 'Eff eta_LLC', unit: '%', placeholder: '97' },
              { id: 'delta_vout_mv', label: 'Max Ripple', unit: 'mVpp', placeholder: '200' }
            ]
          },
          {
            type: 'single',
            field: {
              id: 'rectifier_type',
              label: 'Secondary Rectifier Topology',
              kind: 'select',
              defaultValue: 'center_tapped_sr',
              options: [
                { value: 'center_tapped_sr', label: 'Center-Tapped with Synchronous Rectification' },
                { value: 'center_tapped_diode', label: 'Center-Tapped with Schottky Diodes' },
                { value: 'full_bridge_sr', label: 'Full-Bridge with Synchronous Rectification' },
                { value: 'full_bridge_diode', label: 'Full-Bridge with Schottky Diodes' }
              ]
            }
          }
        ],
        preview(raw) {
          const v = parseFloat(raw.v_out);
          const p = parseFloat(raw.p_out);
          const vin = parseFloat(raw.v_indc_nom);
          if (v > 0 && p > 0) {
            const extra = vin > 0 ? ` | n ~ ${((vin / 2) / v).toFixed(2)}:1` : '';
            return `I_out = ${(p / v).toFixed(2)} A | R_load = ${((v * v) / p).toFixed(2)} Ohm${extra}`;
          }
          return 'Enter V_out, P_out, and V_in(nom) to preview load & turns ratio';
        }
      },
      {
        title: '02 / Resonant Tank & Protection Window',
        badge: 'FHA Tank',
        rows: [
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'l_n', label: 'Inductance Ratio (L_n)', placeholder: '8.0' },
              { id: 'q_e', label: 'Quality Factor (Q_e)', placeholder: '0.24' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'overload_pct', label: 'Overload Margin', unit: '%', placeholder: '10' },
              { id: 'v_blk_start', label: 'Brown-In (V_start)', unit: 'VDC', placeholder: 'Auto (360)' }
            ]
          }
        ],
        advanced: {
          title: '03 / Tank Component, Sense & Derating Overrides',
          subtitle: 'n, f_sw, Lr/Cr/Lm, ISNS',
          rows: [
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'n_override', label: 'Turns Ratio (n)', placeholder: 'Auto' },
                { id: 'f_sw_min_khz', label: 'f_sw(min) Override', unit: 'kHz', placeholder: 'Auto' },
                { id: 'llc_line_reg_pct', label: 'V_out Tolerance', unit: '+/- %', placeholder: '0 (optional)' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_r_selected_uH', label: 'Selected L_r', unit: 'uH', placeholder: 'Auto' },
                { id: 'c_r_selected_uF', label: 'Selected C_r', unit: 'uF', placeholder: 'Auto' },
                { id: 'l_m_selected_uH', label: 'Selected L_m', unit: 'uH', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'margin_v_pri', label: 'Pri V_ds Margin', unit: 'x', placeholder: '1.5' },
                { id: 'margin_v_sec', label: 'Sec V_ds Margin', unit: 'x', placeholder: '1.2' },
                { id: 'cout_derating_v', label: 'C_out Rated V', unit: 'V', placeholder: 'Auto' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'v_blk_th', label: 'BLK Threshold', unit: 'V', placeholder: '3.05' },
                { id: 'v_ocp1', label: 'ISNS V_OCP1', unit: 'V', placeholder: '0.425' },
                { id: 'c_isns_pf', label: 'C_isns Cap', unit: 'pF', placeholder: '330' }
              ]
            },
            {
              type: 'grid',
              cols: 2,
              fields: [
                { id: 't_dead_ns', label: 'Dead-Time T_D', unit: 'ns', placeholder: '270' },
                { id: 'c_zvs_pf', label: 'Switch Node C_zvs', unit: 'pF', placeholder: '350' }
              ]
            }
          ]
        }
      }
    ],
    exampleValues: {
      v_out: 54,
      p_out: 1000,
      v_indc_nom: 390,
      v_indc_holdup: 300,
      v_indc_min: 310,
      v_indc_max: 410,
      f_0_target_khz: 100,
      eff_llc_pct: 97,
      delta_vout_mv: 200,
      rectifier_type: 'center_tapped_sr',
      l_n: 8.0,
      q_e: 0.24,
      overload_pct: 10
    },
    buildPayload,
    calculate,
    generateLLCGainCurve,
    generateLLCPeakCurves,
    formatViewModel,
    summarizeDesign(raw, data) {
      const chips = [
        { label: `Vout: ${raw.v_out || '--'} V` },
        { label: `Pout: ${raw.p_out || '--'} W` },
        { label: `Vin: ${raw.v_indc_nom || '--'} VDC` }
      ];
      if (data?.LLC) {
        chips.push({ label: `n: ${data.LLC.n.toFixed(2)}:1` });
        chips.push({ label: `Lr: ${data.LLC.l_r_selected_uH.toFixed(1)} uH` });
        chips.push({ label: `Cr: ${data.LLC.c_r_selected_uF.toFixed(3)} uF` });
      }
      return {
        v_out: raw.v_out || '--',
        p_out: raw.p_out || '--',
        chips
      };
    },
    defaultSaveName(raw) {
      return `${raw.v_out || '--'}V ${raw.p_out || '--'}W HB LLC`;
    },
    draftSummaryText(raw) {
      return `${raw.v_out || '--'}V / ${raw.p_out || '--'}W (${raw.v_indc_nom || '--'} VDC bus)`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
