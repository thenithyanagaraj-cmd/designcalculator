/**
 * calculators/boost_pfc.js - Calculator #01:
 * CCM Boost PFC Stage & AC Input Power Metering
 */
(function (global) {
  const suite = global.CalculatorSuite || (typeof require !== 'undefined' ? require('../js/registry.js') : null);
  const std = suite.standards;
  const numOr = suite.numOr;

  function evaluateOperatingPoint(vac, p_stage_peak, v_blk_nom, eff_pfc, pf, k_ripple, d_ripple_factor) {
    const i_in_rms = p_stage_peak / (vac * eff_pfc * pf);
    const i_in_pk = Math.SQRT2 * i_in_rms;
    const d_i = k_ripple * i_in_pk;
    const i_l_pk = i_in_pk + d_i / 2.0;
    const factor = Math.max(0.0, 2.0 - (16.0 * Math.SQRT2 * vac) / (3.0 * Math.PI * v_blk_nom));
    const i_ds_rms = (p_stage_peak / (Math.SQRT2 * vac)) * Math.sqrt(factor);
    const factor_d = Math.max(0.0, (8.0 * Math.SQRT2 * vac) / (3.0 * Math.PI * v_blk_nom));
    const i_diode_rms = i_in_rms * Math.sqrt(factor_d);
    return { vac, i_in_rms, i_in_pk, d_i, i_l_pk, i_ds_rms, i_diode_rms, d_ripple_factor };
  }

  function generatePfcStressCurve(params) {
    const {
      vac_min,
      vac_max,
      vac_high_min,
      p_pfc_peak,
      p_low_peak,
      v_blk_nom,
      eff_pfc,
      pf,
      k_ripple,
      f_sw_pfc,
      l_bst_chosen_uH
    } = params;
    const sweepMin = (vac_max - vac_min < 2) ? vac_min * 0.85 : vac_min;
    const sweepMax = (vac_max - vac_min < 2) ? vac_max * 1.15 : vac_max;
    const hasLowDerating = p_low_peak < p_pfc_peak * 0.999 && sweepMin < vac_high_min && vac_high_min < sweepMax;
    const points = [];
    const l_bst_H = Math.max(1e-6, (l_bst_chosen_uH || 500) * 1e-6);
    const pushPoint = (vac, pActive) => {
      const pt = evaluateOperatingPoint(vac, pActive, v_blk_nom, eff_pfc, pf, k_ripple);
      const d = Math.max(0.0, (v_blk_nom - Math.SQRT2 * vac) / v_blk_nom);
      const df = d >= 0.5 ? 0.25 : Math.max(0.02, d * (1.0 - d));
      const di_target = Math.max(0.05, k_ripple * pt.i_in_pk);
      const l_min_uH = ((v_blk_nom * df) / (f_sw_pfc * di_target)) * 1e6;
      const di_actual = f_sw_pfc > 0 ? (v_blk_nom * df) / (l_bst_H * f_sw_pfc) : pt.d_i;
      points.push({
        vac: Number(vac.toFixed(2)),
        i_in_rms: Number(pt.i_in_rms.toFixed(3)),
        i_l_pk: Number(pt.i_l_pk.toFixed(3)),
        i_ds_rms: Number(pt.i_ds_rms.toFixed(3)),
        d_max_pct: Number((d * 100.0).toFixed(2)),
        l_bst_min_uH: Number(l_min_uH.toFixed(1)),
        delta_i_actual: Number(di_actual.toFixed(3))
      });
    };
    const steps = 60;
    let addedStep = false;
    for (let i = 0; i <= steps; i++) {
      const vac = sweepMin + ((sweepMax - sweepMin) * i) / steps;
      if (hasLowDerating && !addedStep && vac >= vac_high_min) {
        if (Math.abs(vac - vac_high_min) > 0.05) {
          pushPoint(vac_high_min - 0.02, p_low_peak);
          pushPoint(vac_high_min, p_pfc_peak);
        } else {
          pushPoint(vac_high_min - 0.02, p_low_peak);
        }
        addedStep = true;
      }
      const pActive = hasLowDerating && vac < vac_high_min ? p_low_peak : p_pfc_peak;
      pushPoint(vac, pActive);
    }
    return points;
  }

  function generatePfcLineCycleCurve(params) {
    const { vac_line, p_line, v_blk_nom, eff_pfc, pf, l_bst_H, f_sw_pfc } = params;
    const i_in_rms = p_line / (vac_line * eff_pfc * pf);
    const i_in_pk = Math.SQRT2 * i_in_rms;
    const v_in_pk = Math.SQRT2 * vac_line;
    const steps = 72;
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const deg = (180.0 * i) / steps;
      const rad = (Math.PI * deg) / 180.0;
      const s = Math.sin(rad);
      const v_inst = v_in_pk * s;
      const i_inst = i_in_pk * s;
      const d = Math.max(0.0, (v_blk_nom - v_inst) / v_blk_nom);
      const di = (v_inst * d) / (Math.max(1e-6, l_bst_H) * f_sw_pfc);
      points.push({
        deg: Number(deg.toFixed(1)),
        i_avg: Number(i_inst.toFixed(3)),
        i_upper: Number((i_inst + di / 2.0).toFixed(3)),
        i_lower: Number(Math.max(0.0, i_inst - di / 2.0).toFixed(3)),
        d_pct: Number((d * 100.0).toFixed(2))
      });
    }
    return points;
  }

  function generatePfcHoldupCurve(params) {
    const { p_out_rated, v_blk_nom, v_holdup_min, f_line_min_val, c_min_uF, c_chosen_uF } = params;
    const cStart = Math.max(47, c_min_uF * 0.45);
    const cEnd = Math.max(c_min_uF * 1.85, c_chosen_uF * 1.35, 330);
    const points = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const c_uF = cStart + ((cEnd - cStart) * i) / steps;
      const c_F = c_uF * 1e-6;
      const t_hold_ms = ((c_F * (v_blk_nom * v_blk_nom - v_holdup_min * v_holdup_min)) / (2.0 * p_out_rated)) * 1000.0;
      const dv_2f_pp = (2.0 * p_out_rated) / (2.0 * Math.PI * (2.0 * f_line_min_val) * v_blk_nom * c_F);
      points.push({
        c_uF: Number(c_uF.toFixed(1)),
        t_hold_ms: Number(t_hold_ms.toFixed(2)),
        dv_2f_pp: Number(dv_2f_pp.toFixed(2))
      });
    }
    return points;
  }

  function calculate(inp) {
    const validation_flags = [];

    const p_out_rated = (inp.p_out === undefined || inp.p_out === null) ? 1000.0 : inp.p_out;
    const overload = inp.overload_margin > 0 ? inp.overload_margin : 1.10;
    const p_pfc_peak = p_out_rated * overload;

    const vac_min = inp.v_ac_min > 0 ? inp.v_ac_min : (inp.vac_min > 0 ? inp.vac_min : 90.0);
    const vac_max = inp.v_ac_max > 0 ? inp.v_ac_max : (inp.vac_max > 0 ? inp.vac_max : 265.0);

    if (p_out_rated <= 0) throw new Error('Rated DC bus output power (P_out) must be greater than 0 W.');
    if (vac_min <= 0 || vac_max < vac_min) throw new Error('Invalid AC input voltage range.');
    if (inp.v_blk_nom <= 0 || inp.v_blk_min_holdup <= 0 || inp.v_blk_min_holdup >= inp.v_blk_nom) {
      throw new Error('Minimum holdup bus voltage must be between 0 V and V_blk.');
    }
    if (inp.eff_pfc <= 0 || inp.eff_pfc > 1.0) throw new Error('PFC efficiency must be between 0% and 100%.');
    if (inp.pf <= 0 || inp.pf > 1.0) throw new Error('Power factor must be between 0 and 1.0.');
    if (inp.f_sw_pfc <= 0 || inp.k_ripple_pfc <= 0) throw new Error('Switching frequency and ripple ratio must be positive.');
    if (inp.r_div_lower_kohm <= 0 || inp.r_div_upper_kohm <= 0 || inp.pga_gain <= 0 || inp.v_adc_fs <= 0) {
      throw new Error('Metering divider resistors, PGA gain, and ADC full-scale must be positive.');
    }

    let vac_high_min = 180.0;
    if (inp.vac_high_min > 0) {
      vac_high_min = Math.min(vac_max, Math.max(vac_min, inp.vac_high_min));
    } else if (vac_max <= 150.0 || vac_min >= 150.0) {
      vac_high_min = vac_min;
    } else {
      vac_high_min = Math.min(vac_max, 180.0);
    }

    const f_line_val = inp.f_line > 0 ? inp.f_line : 50.0;
    const f_line_min_val = inp.f_line_min > 0 ? inp.f_line_min : Math.max(45.0, f_line_val * 0.94);

    const p_low = inp.p_out_low > 0 ? inp.p_out_low : p_out_rated;
    const p_low_peak = p_low * overload;

    // 1. CCM Boost PFC Stage Sizing
    const i_out_pfc_max = p_pfc_peak / inp.v_blk_nom;
    const i_in_rms_high = p_pfc_peak / (vac_high_min * inp.eff_pfc * inp.pf);
    const i_in_rms_low = p_low_peak / (vac_min * inp.eff_pfc * inp.pf);
    const i_in_rms_max = Math.max(i_in_rms_high, i_in_rms_low);

    const i_in_pk_max = Math.SQRT2 * i_in_rms_max;
    const i_in_avg_max = (2.0 / Math.PI) * i_in_pk_max;
    const delta_i_ripple_max = inp.k_ripple_pfc * i_in_pk_max;

    const v_in_pk_max = Math.SQRT2 * vac_max;
    if (v_in_pk_max >= inp.v_blk_nom) {
      validation_flags.push({
        type: 'danger',
        title: 'PFC Bus Below Peak High-Line AC',
        message: `Peak high-line AC (${v_in_pk_max.toFixed(1)} V at ${vac_max} VAC) is >= V_blk (${inp.v_blk_nom.toFixed(0)} V). Boost diode conducts uncontrolled; set V_blk > ${Math.ceil(v_in_pk_max * 1.04)} VDC.`
      });
    }

    const v_in_pk_low = Math.SQRT2 * vac_min;
    const d_max = (inp.v_blk_nom - v_in_pk_low) / inp.v_blk_nom;
    if (d_max <= 0) {
      validation_flags.push({
        type: 'danger',
        title: 'Low Boost Headroom',
        message: `Peak low-line AC voltage (${v_in_pk_low.toFixed(1)} V) is >= V_blk (${inp.v_blk_nom.toFixed(0)} V).`
      });
    }

    const d_ripple_factor = d_max >= 0.5 ? 0.25 : Math.max(0.05, d_max * (1.0 - d_max));
    const l_bst_min = (inp.v_blk_nom * d_ripple_factor) / (inp.f_sw_pfc * delta_i_ripple_max);
    const l_bst_rec = std.findStandardInductor_uH(l_bst_min * 1e6);
    const l_bst_chosen_uH = inp.l_bst_chosen_uH > 0 ? inp.l_bst_chosen_uH : l_bst_rec;

    if (inp.l_bst_chosen_uH > 0 && inp.l_bst_chosen_uH < l_bst_min * 1e6) {
      validation_flags.push({
        type: 'warning',
        title: 'Boost Inductor Below Ripple Limit',
        message: `Chosen L_bst (${inp.l_bst_chosen_uH.toFixed(1)} uH) is below minimum (${(l_bst_min * 1e6).toFixed(1)} uH) for ${(inp.k_ripple_pfc * 100).toFixed(0)}% ripple target.`
      });
    }

    const i_l_pk_max = i_in_pk_max + delta_i_ripple_max / 2.0;

    const factor_high = Math.max(0.0, 2.0 - (16.0 * Math.SQRT2 * vac_high_min) / (3.0 * Math.PI * inp.v_blk_nom));
    const i_ds_rms_high = (p_pfc_peak / (Math.SQRT2 * vac_high_min)) * Math.sqrt(factor_high);
    let i_ds_rms = i_ds_rms_high;
    let i_ds_rms_low = 0.0;
    if (vac_min < vac_high_min) {
      const factor_low = Math.max(0.0, 2.0 - (16.0 * Math.SQRT2 * vac_min) / (3.0 * Math.PI * inp.v_blk_nom));
      i_ds_rms_low = (p_low_peak / (Math.SQRT2 * vac_min)) * Math.sqrt(factor_low);
      i_ds_rms = Math.max(i_ds_rms_high, i_ds_rms_low);
    }

    const v_holdup_min = inp.v_blk_min_holdup;
    const c_out_holdup = (2.0 * p_out_rated * inp.t_holdup) / (inp.v_blk_nom * inp.v_blk_nom - v_holdup_min * v_holdup_min);
    const delta_v_2f_pk = inp.v_blk_nom * 0.02;
    const c_out_ripple = (p_out_rated / inp.v_blk_nom) / (2.0 * Math.PI * (2.0 * f_line_min_val) * delta_v_2f_pk);
    const c_out_dynamic = (i_out_pfc_max * 0.5) / (2.0 * Math.PI * 15.0 * (inp.v_blk_nom * 0.077));

    const c_out_pfc_min = Math.max(c_out_holdup, c_out_ripple, c_out_dynamic);
    const c_out_pfc_rec = std.findStandardCap_uF(c_out_pfc_min * 1e6);
    const chosen_cap_uF = inp.c_out_chosen_uF > 0 ? inp.c_out_chosen_uF : c_out_pfc_rec;
    const t_holdup_actual_s = (chosen_cap_uF * 1e-6 * (inp.v_blk_nom * inp.v_blk_nom - v_holdup_min * v_holdup_min)) / (2.0 * p_out_rated);
    const holdup_pass = chosen_cap_uF >= c_out_pfc_min * 1e6;

    if (inp.c_out_chosen_uF > 0 && inp.c_out_chosen_uF < c_out_pfc_min * 1e6) {
      validation_flags.push({
        type: 'warning',
        title: 'Bulk Capacitor Under-Sized',
        message: `Chosen bulk capacitance (${inp.c_out_chosen_uF.toFixed(0)} uF) is below required minimum (${(c_out_pfc_min * 1e6).toFixed(1)} uF) for ${(inp.t_holdup * 1000).toFixed(0)} ms holdup.`
      });
    }

    const v_ripple_2f = p_out_rated / (2.0 * Math.PI * (2.0 * f_line_val) * inp.v_blk_nom * (chosen_cap_uF * 1e-6));
    const v_ripple_2f_worst = p_out_rated / (2.0 * Math.PI * (2.0 * f_line_min_val) * inp.v_blk_nom * (chosen_cap_uF * 1e-6));
    const pfc_line_reg_pct = inp.pfc_line_reg_pct > 0 ? inp.pfc_line_reg_pct : 5.0;

    if (v_ripple_2f_worst * 2.0 > inp.v_blk_nom * (pfc_line_reg_pct / 100.0)) {
      validation_flags.push({
        type: 'warning',
        title: '2f Bus Ripple Exceeds Regulation Window',
        message: `Worst-case 2f ripple (${(v_ripple_2f_worst * 2.0).toFixed(2)} Vpp) exceeds ${pfc_line_reg_pct}% V_blk budget (${((inp.v_blk_nom * pfc_line_reg_pct) / 100.0).toFixed(1)} Vpp).`
      });
    }

    const v_blk_max_reg = inp.v_blk_nom * (1.0 + pfc_line_reg_pct / 100.0);
    const v_blk_min_reg = inp.v_blk_nom * (1.0 - pfc_line_reg_pct / 100.0);

    const v_soc_min = inp.v_soc_min > 0 ? inp.v_soc_min : 0.259;
    const r_sense_max = v_soc_min / (1.10 * i_l_pk_max);
    const r_sense_rec = std.findStandardResistor_mohm(r_sense_max * 1000.0);
    const r_sense_power_W = i_ds_rms * i_ds_rms * (r_sense_rec / 1000.0);

    const v_bridge_min = Math.max(600.0, vac_max * Math.SQRT2 * 1.5);
    const i_bridge_min = i_in_avg_max;
    const v_diode_min = inp.v_blk_nom * 1.20;
    const i_diode_avg_min = i_out_pfc_max;
    const margin_v_pri = inp.margin_v_pri > 0 ? inp.margin_v_pri : 1.5;
    const mosfet_vds_min = Math.max(600.0, inp.v_blk_nom * margin_v_pri);

    const i_diode_rms_high = i_in_rms_high * Math.sqrt(Math.max(0.0, (8.0 * Math.SQRT2 * vac_high_min) / (3.0 * Math.PI * inp.v_blk_nom)));
    let i_diode_rms = i_diode_rms_high;
    if (vac_min < vac_high_min) {
      const i_diode_rms_low = i_in_rms_low * Math.sqrt(Math.max(0.0, (8.0 * Math.SQRT2 * vac_min) / (3.0 * Math.PI * inp.v_blk_nom)));
      i_diode_rms = Math.max(i_diode_rms_high, i_diode_rms_low);
    }
    const i_cbulk_rms = Math.sqrt(Math.max(0.0, i_diode_rms * i_diode_rms - i_out_pfc_max * i_out_pfc_max));

    const pfc_results = {
      p_in_max: p_pfc_peak / inp.eff_pfc,
      p_in_rated: p_out_rated / inp.eff_pfc,
      s_in_apparent: p_out_rated / (inp.eff_pfc * inp.pf),
      p_loss_est: p_out_rated / inp.eff_pfc - p_out_rated,
      p_pfc_peak,
      vac_high_min,
      i_out_pfc_max,
      i_out_pfc_nom: p_out_rated / inp.v_blk_nom,
      i_in_rms_max,
      i_in_rms_high,
      i_in_rms_low,
      i_in_pk_max,
      i_in_avg_max,
      delta_i_ripple_max,
      d_max,
      d_ripple_factor,
      l_bst_min_uH: l_bst_min * 1e6,
      l_bst_recommended_uH: l_bst_rec,
      l_bst_chosen_uH,
      i_l_pk_max,
      i_ds_rms,
      i_ds_rms_high,
      i_ds_rms_low,
      i_diode_rms,
      i_cbulk_rms,
      c_out_holdup_uF: c_out_holdup * 1e6,
      c_out_ripple_uF: c_out_ripple * 1e6,
      c_out_dynamic_uF: c_out_dynamic * 1e6,
      c_out_pfc_min_uF: c_out_pfc_min * 1e6,
      c_out_pfc_recommended_uF: c_out_pfc_rec,
      c_out_chosen_uF: chosen_cap_uF,
      t_holdup_actual_ms: t_holdup_actual_s * 1000.0,
      holdup_pass,
      v_ripple_2f_pkpk: v_ripple_2f * 2.0,
      v_ripple_2f_worst_pkpk: v_ripple_2f_worst * 2.0,
      v_blk_max_reg,
      v_blk_min_reg,
      r_sense_max_mohm: r_sense_max * 1000.0,
      r_sense_recommended_mohm: r_sense_rec,
      r_sense_power_W,
      v_bridge_min,
      i_bridge_min,
      v_diode_min,
      i_diode_avg_min,
      mosfet_vds_min
    };

    // 2. AC Input Power Metering Stage
    let meter_results = { enabled: false };
    if (inp.enable_metering) {
      const i_meter = inp.i_meter_max > 0 ? inp.i_meter_max : Math.max(1.0, Number((i_in_rms_max * 1.05).toFixed(1)));
      const v_shunt_pk_max = inp.v_adc_fs / inp.pga_gain;
      const v_adc_rms_max = v_shunt_pk_max / Math.SQRT2;
      const i_meter_pk = Math.SQRT2 * i_meter;
      const r_shunt = v_shunt_pk_max / i_meter_pk;
      const r_shunt_rec = std.findStandardResistor_mohm(r_shunt * 1000.0);
      const p_shunt = i_meter * i_meter * (r_shunt_rec / 1000.0);
      const v_shunt_rms_actual_mV = i_meter * r_shunt_rec;

      const r_up = inp.r_div_upper_kohm;
      const r_low = inp.r_div_lower_kohm;
      const div_ratio = r_low / (r_up + r_low);
      const v_meter_max = inp.v_meter_max > 0 ? inp.v_meter_max : vac_max;
      const v_adc_pk_meas = Math.SQRT2 * v_meter_max * div_ratio;

      if (v_adc_pk_meas > inp.v_adc_fs) {
        validation_flags.push({
          type: 'danger',
          title: 'Meter Voltage Channel Saturation',
          message: `Divider ADC peak (${(v_adc_pk_meas * 1000).toFixed(1)} mV at ${v_meter_max.toFixed(0)} VAC) exceeds full-scale (${(inp.v_adc_fs * 1000).toFixed(0)} mV). Increase R_upper or reduce R_lower.`
        });
      }
      if (v_shunt_rms_actual_mV > v_adc_rms_max * 1000.0 * 1.01) {
        validation_flags.push({
          type: 'warning',
          title: 'Meter Current Shunt Exceeds ADC Range',
          message: `Selected shunt voltage (${v_shunt_rms_actual_mV.toFixed(2)} mVrms) exceeds ADC limit (${(v_adc_rms_max * 1000).toFixed(2)} mVrms).`
        });
      }

      meter_results = {
        enabled: true,
        i_meter_max: i_meter,
        r_shunt_calc_mohm: r_shunt * 1000.0,
        r_shunt_recommended_mohm: r_shunt_rec,
        p_shunt_W: p_shunt,
        v_adc_fs_mV: inp.v_adc_fs * 1000.0,
        v_adc_rms_max_mV: v_adc_rms_max * 1000.0,
        v_shunt_rms_actual_mV,
        pga_gain: inp.pga_gain,
        v_adc_pk_meas_mV: v_adc_pk_meas * 1000.0,
        v_adc_max_in_mV: v_adc_pk_meas * 1000.0,
        div_ratio,
        voltage_divider_ratio: (r_up + r_low) / r_low,
        r_div_per_series_res_kohm: r_up / 3.0,
        r_shunt_footprint: '2512 package, low TCR metal alloy'
      };
    }

    // 3. BOM
    const rec_bridge_v = Math.max(600.0, Math.ceil(v_bridge_min / 100.0) * 100);
    const rec_bridge_i = Math.ceil(i_in_avg_max * 2.0);
    const rec_pfc_mos_v = Math.max(600.0, Math.ceil(mosfet_vds_min / 50.0) * 50);
    const rec_bst_diode_v = Math.ceil(v_diode_min / 50.0) * 50;
    const rec_bst_diode_i = Math.ceil(i_out_pfc_max * 2.0);
    const rec_cout_v = Math.ceil((inp.v_blk_nom * 1.15) / 50.0) * 50;

    const bom = [
      {
        stage: 'PFC',
        component: 'Bridge Rectifier (BR1)',
        calculated_stress: `V_rrm >= ${v_bridge_min.toFixed(0)} V, I_avg = ${i_in_avg_max.toFixed(2)} A`,
        recommended_part: `Bridge Rectifier (V_rrm >= ${rec_bridge_v.toFixed(0)} V, I_f >= ${rec_bridge_i} A)`,
        notes: 'Rectified AC mains average current plus surge/inrush headroom'
      },
      {
        stage: 'PFC',
        component: 'Boost Inductor (L_bst)',
        calculated_stress: `L >= ${(l_bst_min * 1e6).toFixed(1)} uH, I_pk = ${i_l_pk_max.toFixed(2)} A`,
        recommended_part: `Sendust / High-Flux Toroid ${l_bst_chosen_uH.toFixed(0)} uH (I_sat >= ${Math.ceil(i_l_pk_max * 1.2)} A)`,
        notes: `CCM operation at ${(inp.f_sw_pfc / 1000).toFixed(0)} kHz with core saturation margin`
      },
      {
        stage: 'PFC',
        component: 'PFC MOSFET (Q_pfc)',
        calculated_stress: `V_ds >= ${mosfet_vds_min.toFixed(0)} V, I_rms = ${i_ds_rms.toFixed(2)} A`,
        recommended_part: `Power MOSFET (V_ds >= ${rec_pfc_mos_v.toFixed(0)} V, low R_ds(on))`,
        notes: 'Low R_ds(on) and C_oss for hard-switched CCM boost'
      },
      {
        stage: 'PFC',
        component: 'Boost Diode (D_bst)',
        calculated_stress: `V_r >= ${v_diode_min.toFixed(0)} V, I_avg = ${i_out_pfc_max.toFixed(2)} A, I_rms = ${i_diode_rms.toFixed(2)} A`,
        recommended_part: `SiC Schottky (V_r >= ${rec_bst_diode_v.toFixed(0)} V, I_f >= ${rec_bst_diode_i} A)`,
        notes: 'Zero reverse-recovery eliminates CCM boost turn-on switching loss'
      },
      {
        stage: 'PFC',
        component: 'Bulk Output Capacitor (C_out)',
        calculated_stress: `C >= ${(c_out_pfc_min * 1e6).toFixed(1)} uF, V_dc >= ${rec_cout_v.toFixed(0)} V, I_rms = ${i_cbulk_rms.toFixed(2)} A`,
        recommended_part: `${c_out_pfc_rec.toFixed(0)} uF / ${rec_cout_v.toFixed(0)} V Electrolytic` + (inp.c_out_chosen_uF > 0 ? ` (Selected: ${chosen_cap_uF.toFixed(0)} uF)` : ''),
        notes: `${(inp.t_holdup * 1000).toFixed(0)} ms holdup down to ${v_holdup_min.toFixed(0)} VDC and 2f ripple filtering`
      },
      {
        stage: 'PFC',
        component: 'Current Sense Resistor (R_sense)',
        calculated_stress: `R <= ${(r_sense_max * 1000).toFixed(1)} mOhm, P = ${r_sense_power_W.toFixed(2)} W`,
        recommended_part: `${r_sense_rec.toFixed(0)} mOhm, 2 W - 3 W non-inductive shunt`,
        notes: 'Sized for soft overcurrent threshold at 110% of peak inductor current'
      }
    ];

    if (inp.enable_metering) {
      bom.push(
        {
          stage: 'Meter',
          component: 'AC Current Shunt (R_shunt)',
          calculated_stress: `R <= ${meter_results.r_shunt_calc_mohm.toFixed(2)} mOhm, P = ${meter_results.p_shunt_W.toFixed(2)} W`,
          recommended_part: `${meter_results.r_shunt_recommended_mohm.toFixed(0)} mOhm, 2512 low-TCR alloy`,
          notes: 'Differential sigma-delta ADC current sense shunt'
        },
        {
          stage: 'Meter',
          component: 'HV Mains Divider Ladder (R_div)',
          calculated_stress: `Ratio 1:${meter_results.voltage_divider_ratio.toFixed(0)}, V_ADC(pk) = ${meter_results.v_adc_pk_meas_mV.toFixed(1)} mV`,
          recommended_part: `3x ${meter_results.r_div_per_series_res_kohm.toFixed(0)} kOhm (1206 HV) + ${inp.r_div_lower_kohm} kOhm`,
          notes: 'Series 1206 ladder distributes mains peak voltage for creepage & clearance'
        }
      );
    }

    const stressCurve = generatePfcStressCurve({
      vac_min,
      vac_max,
      vac_high_min,
      p_pfc_peak,
      p_low_peak,
      v_blk_nom: inp.v_blk_nom,
      eff_pfc: inp.eff_pfc,
      pf: inp.pf,
      k_ripple: inp.k_ripple_pfc,
      f_sw_pfc: inp.f_sw_pfc,
      l_bst_chosen_uH
    });

    const holdupCurve = generatePfcHoldupCurve({
      p_out_rated,
      v_blk_nom: inp.v_blk_nom,
      v_holdup_min,
      f_line_min_val,
      c_min_uF: c_out_pfc_min * 1e6,
      c_chosen_uF: chosen_cap_uF
    });

    const vac_line_eval = i_in_rms_high >= i_in_rms_low ? vac_high_min : vac_min;
    const p_line_eval = i_in_rms_high >= i_in_rms_low ? p_pfc_peak : p_low_peak;
    const lineCycleCurve = generatePfcLineCycleCurve({
      vac_line: vac_line_eval,
      p_line: p_line_eval,
      v_blk_nom: inp.v_blk_nom,
      eff_pfc: inp.eff_pfc,
      pf: inp.pf,
      l_bst_H: l_bst_chosen_uH * 1e-6,
      f_sw_pfc: inp.f_sw_pfc
    });

    const resolvedInputs = {
      ...inp,
      p_out: p_out_rated,
      p_out_low: p_low,
      vac_min,
      vac_max,
      vac_high_min,
      vac_line_eval,
      f_line: f_line_val,
      f_line_min: f_line_min_val,
      v_soc_min,
      margin_v_pri,
      pfc_line_reg_pct
    };

    return {
      inputs: resolvedInputs,
      validation_flags,
      PFC: pfc_results,
      Meter: meter_results,
      BOM: bom,
      stressCurve,
      holdupCurve,
      lineCycleCurve
    };
  }

  function buildPayload(raw) {
    const p_out = parseFloat(raw.p_out);
    const vac_min = parseFloat(raw.vac_min);
    const vac_max = parseFloat(raw.vac_max);
    const v_blk_nom = parseFloat(raw.v_blk_nom);
    if (!(p_out > 0) || !(vac_min > 0) || !(vac_max > 0) || !(v_blk_nom > 0)) {
      return null;
    }

    const f_line = numOr(raw.f_line, 50.0);
    const f_line_min = numOr(raw.f_line_min, Math.max(45.0, f_line * 0.94));
    const t_holdup_ms = numOr(raw.t_holdup_ms, 20.0);
    const f_sw_pfc_khz = numOr(raw.f_sw_pfc_khz, 65.0);
    const eff_pfc_pct = numOr(raw.eff_pfc_pct, 98.0);
    const pf = numOr(raw.pf, 0.99);
    const v_blk_min_holdup = numOr(raw.v_blk_min_holdup, 300.0);
    const k_ripple = numOr(raw.k_ripple, 0.30);
    const overload_pct = numOr(raw.overload_pct, 10.0);
    const c_out_chosen_uF = numOr(raw.c_out_chosen_uF, 0.0);
    const l_bst_chosen_uH = numOr(raw.l_bst_chosen_uH, 0.0);
    const vac_high_min = numOr(raw.vac_high_min, 0.0);
    const pfc_line_reg_pct = numOr(raw.pfc_line_reg_pct, 5.0);
    const v_soc_min = numOr(raw.v_soc_min, 0.259);
    const margin_v_pri = numOr(raw.margin_v_pri, 1.5);
    const enable_metering = raw.enable_metering !== false;
    const i_meter_max = numOr(raw.i_meter_max, 0.0);
    const v_adc_fs_mv = numOr(raw.v_adc_fs_mv, 900.0);
    const pga_gain = numOr(raw.pga_gain, 16.0);
    const r_div_upper_kohm = numOr(raw.r_div_upper_kohm, 1200.0);
    const r_div_lower_kohm = numOr(raw.r_div_lower_kohm, 1.0);

    return {
      p_out,
      p_out_low: numOr(raw.p_out_low, 0.0),
      vac_min,
      vac_max,
      vac_high_min,
      f_line,
      f_line_min,
      t_holdup: t_holdup_ms / 1000.0,
      overload_margin: 1.0 + overload_pct / 100.0,
      v_blk_nom,
      f_sw_pfc: f_sw_pfc_khz * 1000.0,
      eff_pfc: eff_pfc_pct / 100.0,
      pf,
      v_blk_min_holdup,
      k_ripple_pfc: k_ripple,
      pfc_line_reg_pct,
      v_soc_min,
      margin_v_pri,
      c_out_chosen_uF,
      l_bst_chosen_uH,
      enable_metering,
      i_meter_max,
      v_adc_fs: v_adc_fs_mv / 1000.0,
      pga_gain,
      r_div_upper_kohm,
      r_div_lower_kohm
    };
  }

  function formatViewModel(data) {
    const pfc = data.PFC;
    const meter = data.Meter;
    const bom = data.BOM;
    const inp = data.inputs;

    const okBanner = {
      type: 'ok',
      title: 'PFC Stage Verified',
      message: `CCM Boost sizing satisfied: L_bst = ${pfc.l_bst_chosen_uH.toFixed(0)} uH (I_pk = ${pfc.i_l_pk_max.toFixed(2)} A), C_out = ${pfc.c_out_chosen_uF.toFixed(0)} uF (${pfc.t_holdup_actual_ms.toFixed(1)} ms holdup).`
    };

    const metrics = [
      {
        title: 'Boost Inductor (L_bst)',
        value: pfc.l_bst_chosen_uH.toFixed(0),
        unit: 'uH',
        subtext: `Min ${pfc.l_bst_min_uH.toFixed(1)} uH | I_L_pk ${pfc.i_l_pk_max.toFixed(2)} A`
      },
      {
        title: 'Bulk Capacitor (C_out)',
        value: pfc.c_out_chosen_uF.toFixed(0),
        unit: 'uF',
        subtext: `Min ${pfc.c_out_pfc_min_uF.toFixed(1)} uF | ${pfc.t_holdup_actual_ms.toFixed(1)} ms holdup`
      },
      {
        title: 'Max AC Current & Switch RMS',
        value: `${pfc.i_in_rms_max.toFixed(2)} A`,
        unit: 'RMS',
        subtext: `I_pk ${pfc.i_in_pk_max.toFixed(2)} A | Q_pfc ${pfc.i_ds_rms.toFixed(2)} A RMS`
      },
      {
        title: 'Current Sense (R_sense)',
        value: `${pfc.r_sense_recommended_mohm}`,
        unit: 'mOhm',
        subtext: `Max ${pfc.r_sense_max_mohm.toFixed(1)} mOhm | Loss ${pfc.r_sense_power_W.toFixed(2)} W`
      }
    ];

    function rowSpec(name, symbol, value, basis, detail) {
      const r = [name, symbol, value, basis];
      r.detail = detail;
      return r;
    }

    const pfcRows = [
      rowSpec('PFC Input Power & Apparent VA', 'P_in / S_in', `${pfc.p_in_rated.toFixed(1)} W / ${pfc.s_in_apparent.toFixed(1)} VA`, `eta_PFC=${(inp.eff_pfc * 100).toFixed(1)}%, PF=${inp.pf}, loss ~ ${pfc.p_loss_est.toFixed(1)} W`, {
        params: [`P_out = ${inp.p_out} W`, `eta_PFC = ${(inp.eff_pfc * 100).toFixed(1)}%`, `PF = ${inp.pf}`],
        formula: 'P_in = P_out / eta_PFC; S_in = P_in / PF',
        calc: `${inp.p_out} / ${inp.eff_pfc.toFixed(2)} = ${pfc.p_in_rated.toFixed(1)} W (${pfc.s_in_apparent.toFixed(1)} VA)`
      }),
      rowSpec('Max Average Bus Output Current', 'I_out(max)', `${pfc.i_out_pfc_max.toFixed(2)} A`, `P_pk / V_blk (${inp.v_blk_nom} V bus, nom ${pfc.i_out_pfc_nom.toFixed(2)} A)`, {
        params: [`P_out = ${inp.p_out} W`, `Overload K_ovld = ${inp.overload_margin.toFixed(2)}`, `V_blk = ${inp.v_blk_nom} VDC`],
        formula: 'I_out(max) = (P_out * K_ovld) / V_blk',
        calc: `(${inp.p_out} W * ${inp.overload_margin.toFixed(2)}) / ${inp.v_blk_nom} V = ${pfc.i_out_pfc_max.toFixed(2)} A`
      }),
      rowSpec('Max AC Input RMS Current', 'I_in_rms(max)', `${pfc.i_in_rms_max.toFixed(2)} A`, `Worst-case envelope across ${inp.vac_min} - ${inp.vac_max} VAC`, {
        params: [`Vac_high_min = ${pfc.vac_high_min} V`, `Vac_min = ${inp.vac_min} V`, `P_high = ${inp.p_out} W`, `P_low = ${inp.p_out_low} W`, `eta_PFC = ${inp.eff_pfc}`, `PF = ${inp.pf}`, `K_ovld = ${inp.overload_margin.toFixed(2)}`],
        formula: 'I_in_rms = max(P_pk / (Vac_high_min * eta * PF), P_low_pk / (Vac_min * eta * PF))',
        calc: `max(${(pfc.p_pfc_peak / (pfc.vac_high_min * inp.eff_pfc * inp.pf)).toFixed(2)} A, ${pfc.i_in_rms_low.toFixed(2)} A) = ${pfc.i_in_rms_max.toFixed(2)} A`
      }),
      rowSpec('Low-Line Input RMS Current', 'I_in_rms(low)', `${pfc.i_in_rms_low.toFixed(2)} A`, `At ${inp.vac_min} VAC, ${inp.p_out_low} W`, {
        params: [`P_low = ${inp.p_out_low} W`, `K_ovld = ${inp.overload_margin.toFixed(2)}`, `Vac_min = ${inp.vac_min} VAC`, `eta_PFC = ${inp.eff_pfc}`, `PF = ${inp.pf}`],
        formula: 'I_in_rms(low) = (P_low * K_ovld) / (Vac_min * eta_PFC * PF)',
        calc: `(${inp.p_out_low} * ${inp.overload_margin.toFixed(2)}) / (${inp.vac_min} * ${inp.eff_pfc} * ${inp.pf}) = ${pfc.i_in_rms_low.toFixed(2)} A`
      }),
      rowSpec('Max Input Peak Current', 'I_in_pk(max)', `${pfc.i_in_pk_max.toFixed(2)} A`, 'sqrt(2) * I_in_rms(max)', {
        params: [`I_in_rms(max) = ${pfc.i_in_rms_max.toFixed(2)} A`],
        formula: 'I_in_pk(max) = sqrt(2) * I_in_rms(max)',
        calc: `1.4142 * ${pfc.i_in_rms_max.toFixed(2)} A = ${pfc.i_in_pk_max.toFixed(2)} A`
      }),
      rowSpec('Max Input Average Current', 'I_in_avg(max)', `${pfc.i_in_avg_max.toFixed(2)} A`, '(2 / pi) * I_in_pk(max) for bridge sizing', {
        params: [`I_in_pk(max) = ${pfc.i_in_pk_max.toFixed(2)} A`],
        formula: 'I_in_avg(max) = (2 / pi) * I_in_pk(max)',
        calc: `0.6366 * ${pfc.i_in_pk_max.toFixed(2)} A = ${pfc.i_in_avg_max.toFixed(2)} A`
      }),
      rowSpec('Inductor Ripple Current', 'Delta I_L', `${pfc.delta_i_ripple_max.toFixed(2)} A`, `${(inp.k_ripple_pfc * 100).toFixed(0)}% of peak AC current`, {
        params: [`K_ripple = ${inp.k_ripple_pfc}`, `I_in_pk(max) = ${pfc.i_in_pk_max.toFixed(2)} A`],
        formula: 'Delta_I_L = K_ripple * I_in_pk(max)',
        calc: `${inp.k_ripple_pfc.toFixed(2)} * ${pfc.i_in_pk_max.toFixed(2)} A = ${pfc.delta_i_ripple_max.toFixed(2)} A`
      }),
      rowSpec('Maximum Duty Cycle', 'D_max', pfc.d_max.toFixed(3), `(V_blk - sqrt(2)*Vac_min) / V_blk at ${inp.vac_min} VAC`, {
        params: [`V_blk = ${inp.v_blk_nom} V`, `Vac_min = ${inp.vac_min} VAC`, `Vin_pk(low) = ${(Math.SQRT2 * inp.vac_min).toFixed(1)} V`],
        formula: 'D_max = (V_blk - sqrt(2) * Vac_min) / V_blk',
        calc: `(${inp.v_blk_nom} - ${(Math.SQRT2 * inp.vac_min).toFixed(1)}) / ${inp.v_blk_nom} = ${pfc.d_max.toFixed(3)}`
      }),
      rowSpec('Boost Inductance (Min / Chosen)', 'L_bst', `${pfc.l_bst_min_uH.toFixed(1)} uH / ${pfc.l_bst_chosen_uH.toFixed(0)} uH`, `E12 rec: ${pfc.l_bst_recommended_uH} uH @ ${(inp.f_sw_pfc / 1000).toFixed(1)} kHz`, {
        params: [`V_blk = ${inp.v_blk_nom} V`, `D_max = ${pfc.d_max.toFixed(3)}`, `D_eff = ${pfc.d_ripple_factor.toFixed(3)}`, `f_sw = ${(inp.f_sw_pfc / 1000).toFixed(1)} kHz`, `Delta_I_L = ${pfc.delta_i_ripple_max.toFixed(2)} A`],
        formula: 'L_bst >= (V_blk * D_eff) / (f_sw * Delta_I_L) [D_eff = 0.25 if D_max >= 0.5]',
        calc: `(${inp.v_blk_nom} * ${pfc.d_ripple_factor.toFixed(3)}) / (${inp.f_sw_pfc} * ${pfc.delta_i_ripple_max.toFixed(2)}) = ${pfc.l_bst_min_uH.toFixed(1)} uH -> Chosen: ${pfc.l_bst_chosen_uH} uH`
      }),
      rowSpec('Peak Inductor Current', 'I_L_pk(max)', `${pfc.i_l_pk_max.toFixed(2)} A`, 'I_in_pk + Delta I_L / 2 saturation limit', {
        params: [`I_in_pk = ${pfc.i_in_pk_max.toFixed(2)} A`, `Delta_I_L = ${pfc.delta_i_ripple_max.toFixed(2)} A`],
        formula: 'I_L_pk(max) = I_in_pk + (Delta_I_L / 2)',
        calc: `${pfc.i_in_pk_max.toFixed(2)} + (${pfc.delta_i_ripple_max.toFixed(2)} / 2) = ${pfc.i_l_pk_max.toFixed(2)} A`
      }),
      rowSpec('Boost MOSFET Rating & Stress', 'V_ds / I_ds(rms)', `>= ${pfc.mosfet_vds_min.toFixed(0)} V / ${pfc.i_ds_rms.toFixed(2)} A`, 'Worst-case high/low line CCM conduction stress', {
        params: [`Vac_high_min = ${pfc.vac_high_min} V`, `Vac_min = ${inp.vac_min} V`, `V_blk = ${inp.v_blk_nom} V`, `Margin = ${inp.margin_v_pri}x`],
        formula: 'I_ds_rms = (P_pk / (sqrt(2)*Vin)) * sqrt(2 - (16*sqrt(2)*Vin)/(3*pi*V_blk)); V_ds = max(600, 1.5*V_blk)',
        calc: `High: ${pfc.i_ds_rms_high.toFixed(2)} A, Low: ${pfc.i_ds_rms_low.toFixed(2)} A -> Worst = ${pfc.i_ds_rms.toFixed(2)} A RMS; V_ds >= ${pfc.mosfet_vds_min.toFixed(0)} V`
      }),
      rowSpec('Boost Diode & Bridge Rating', 'D_bst / BR1', `D >= ${pfc.v_diode_min.toFixed(0)} V, BR >= ${pfc.v_bridge_min.toFixed(0)} V`, `D_bst RMS = ${pfc.i_diode_rms.toFixed(2)} A, Avg = ${pfc.i_diode_avg_min.toFixed(2)} A`, {
        params: [`V_blk = ${inp.v_blk_nom} V`, `Vac_max = ${inp.vac_max} V`, `I_out(max) = ${pfc.i_out_pfc_max.toFixed(2)} A`, `I_in_avg = ${pfc.i_in_avg_max.toFixed(2)} A`],
        formula: 'V_diode >= 1.2 * V_blk; I_diode_rms = I_in_rms * sqrt(8*sqrt(2)*Vin / (3*pi*V_blk)); V_br >= max(600, 1.5*sqrt(2)*Vac_max)',
        calc: `D_bst >= ${pfc.v_diode_min.toFixed(0)} V (${pfc.i_diode_rms.toFixed(2)} A RMS); BR1 >= ${pfc.v_bridge_min.toFixed(0)} V (${pfc.i_bridge_min.toFixed(2)} A avg)`
      }),
      rowSpec('Bulk Capacitance (Min / Chosen)', 'C_out', `${pfc.c_out_pfc_min_uF.toFixed(1)} / ${pfc.c_out_chosen_uF.toFixed(0)} uF`, `Holdup: ${pfc.c_out_holdup_uF.toFixed(1)} uF | 2f ripple: ${pfc.c_out_ripple_uF.toFixed(1)} uF | Actual: ${pfc.t_holdup_actual_ms.toFixed(1)} ms`, {
        params: [`P_out = ${inp.p_out} W`, `t_holdup = ${(inp.t_holdup * 1000).toFixed(1)} ms`, `V_blk = ${inp.v_blk_nom} V`, `V_holdup_min = ${inp.v_blk_min_holdup} V`, `f_line = ${inp.f_line} Hz`],
        formula: 'C_hold = (2*P_out*t_hold)/(V_blk^2 - V_min^2); C_2f = (P_out/V_blk)/(2*pi*2*f_line * 0.02*V_blk); C_min = max(C_hold, C_2f, C_dyn)',
        calc: `max(${pfc.c_out_holdup_uF.toFixed(1)}, ${pfc.c_out_ripple_uF.toFixed(1)}, ${pfc.c_out_dynamic_uF.toFixed(1)}) = ${pfc.c_out_pfc_min_uF.toFixed(1)} uF -> Chosen: ${pfc.c_out_chosen_uF.toFixed(0)} uF (${pfc.t_holdup_actual_ms.toFixed(1)} ms holdup)`
      }),
      rowSpec('Bulk Cap Ripple & Reg Window', 'I_Cbulk / V_blk', `${pfc.i_cbulk_rms.toFixed(2)} A RMS`, `V_blk +/-${inp.pfc_line_reg_pct}%: ${pfc.v_blk_min_reg.toFixed(1)} - ${pfc.v_blk_max_reg.toFixed(1)} VDC`, {
        params: [`I_diode_rms = ${pfc.i_diode_rms.toFixed(2)} A`, `I_out(max) = ${pfc.i_out_pfc_max.toFixed(2)} A`, `V_blk = ${inp.v_blk_nom} V`, `Reg = +/-${inp.pfc_line_reg_pct}%`],
        formula: 'I_Cbulk(rms) = sqrt(I_diode_rms^2 - I_out(max)^2); V_blk_reg = V_blk * (1 +/- Reg)',
        calc: `sqrt(${pfc.i_diode_rms.toFixed(2)}^2 - ${pfc.i_out_pfc_max.toFixed(2)}^2) = ${pfc.i_cbulk_rms.toFixed(2)} A RMS; V_blk = ${pfc.v_blk_min_reg.toFixed(1)} to ${pfc.v_blk_max_reg.toFixed(1)} V`
      }),
      rowSpec('2f Line Ripple Voltage', 'Delta V_2f', `${pfc.v_ripple_2f_worst_pkpk.toFixed(2)} Vpp`, `Worst-case at f_line(min) = ${inp.f_line_min.toFixed(1)} Hz`, {
        params: [`P_out = ${inp.p_out} W`, `f_line_min = ${inp.f_line_min.toFixed(1)} Hz`, `V_blk = ${inp.v_blk_nom} V`, `C_chosen = ${pfc.c_out_chosen_uF.toFixed(0)} uF`],
        formula: 'Delta_V_2f(pk-pk) = P_out / (2 * pi * f_line_min * V_blk * C_chosen)',
        calc: `${inp.p_out} / (2 * pi * ${inp.f_line_min.toFixed(1)} * ${inp.v_blk_nom} * ${pfc.c_out_chosen_uF.toFixed(0)}uF) = ${pfc.v_ripple_2f_worst_pkpk.toFixed(2)} Vpp`
      }),
      rowSpec('Current Sense Resistor', 'R_sense / P', `${pfc.r_sense_max_mohm.toFixed(1)} mOhm max`, `Std: ${pfc.r_sense_recommended_mohm} mOhm | Loss: ${pfc.r_sense_power_W.toFixed(2)} W`, {
        params: [`V_soc(min) = ${inp.v_soc_min} V`, `I_L_pk(max) = ${pfc.i_l_pk_max.toFixed(2)} A`, `I_ds(rms) = ${pfc.i_ds_rms.toFixed(2)} A`],
        formula: 'R_sense <= V_soc(min) / (1.10 * I_L_pk); P = I_ds(rms)^2 * R_sense(std)',
        calc: `${inp.v_soc_min} / (1.10 * ${pfc.i_l_pk_max.toFixed(2)}) = ${pfc.r_sense_max_mohm.toFixed(1)} mOhm max -> Std: ${pfc.r_sense_recommended_mohm} mOhm (${pfc.r_sense_power_W.toFixed(2)} W)`
      })
    ];

    const meterRows = meter.enabled ? [
      rowSpec('Max Measurable Line Current', 'I_meter(max)', `${meter.i_meter_max.toFixed(2)} A RMS`, 'Continuous AC measurement limit', {
        params: [`I_in_rms(max) = ${pfc.i_in_rms_max.toFixed(2)} A`, `i_meter_max = ${inp.i_meter_max > 0 ? inp.i_meter_max : 'Auto (1.05x)'}`],
        formula: 'I_meter(max) = round(1.05 * I_in_rms(max)) (or custom override)',
        calc: `Rated max continuous AC meter current = ${meter.i_meter_max.toFixed(2)} A RMS`
      }),
      rowSpec('ADC Differential Input Range', 'V_FS / V_ADC(rms)', `${meter.v_adc_fs_mV.toFixed(0)} mV / ${meter.v_adc_rms_max_mV.toFixed(2)} mVrms`, `24-bit sigma-delta ADC at ${meter.pga_gain}x PGA gain`, {
        params: [`V_ADC_FS(1x) = ${meter.v_adc_fs_mV.toFixed(0)} mV`, `PGA Gain = ${meter.pga_gain}x`],
        formula: 'V_ADC(rms,max) = (V_ADC_FS / PGA_Gain) / sqrt(2)',
        calc: `(${meter.v_adc_fs_mV.toFixed(0)} mV / ${meter.pga_gain}) / 1.4142 = ${meter.v_adc_rms_max_mV.toFixed(2)} mVrms`
      }),
      rowSpec('Shunt Resistor', 'R_shunt', `${meter.r_shunt_calc_mohm.toFixed(2)} mOhm max`, `Std: ${meter.r_shunt_recommended_mohm} mOhm (${meter.v_shunt_rms_actual_mV.toFixed(2)} mVrms @ I_max)`, {
        params: [`V_ADC(rms,max) = ${meter.v_adc_rms_max_mV.toFixed(2)} mVrms`, `I_meter(max) = ${meter.i_meter_max.toFixed(2)} A`],
        formula: 'R_shunt <= V_ADC(rms,max) / I_meter(max)',
        calc: `${meter.v_adc_rms_max_mV.toFixed(2)} mVrms / ${meter.i_meter_max.toFixed(2)} A = ${meter.r_shunt_calc_mohm.toFixed(2)} mOhm -> Std: ${meter.r_shunt_recommended_mohm} mOhm (${meter.v_shunt_rms_actual_mV.toFixed(2)} mVrms)`
      }),
      rowSpec('Shunt Power Dissipation', 'P_shunt', `${meter.p_shunt_W.toFixed(3)} W`, `2512 low-TCR alloy @ ${meter.i_meter_max.toFixed(2)} A RMS`, {
        params: [`I_meter(max) = ${meter.i_meter_max.toFixed(2)} A`, `R_shunt(std) = ${meter.r_shunt_recommended_mohm} mOhm`],
        formula: 'P_shunt = I_meter(max)^2 * R_shunt(std)',
        calc: `${meter.i_meter_max.toFixed(2)}^2 * (${meter.r_shunt_recommended_mohm} / 1000) = ${meter.p_shunt_W.toFixed(3)} W`
      }),
      rowSpec('HV Voltage Divider Ladder', 'K_div / R_series', `1 : ${meter.voltage_divider_ratio.toFixed(0)} (3x ${meter.r_div_per_series_res_kohm.toFixed(0)}k)`, `Upper=${inp.r_div_upper_kohm} kOhm (3x 1206), Lower=${inp.r_div_lower_kohm} kOhm, ADC pk=${meter.v_adc_pk_meas_mV.toFixed(1)} mV`, {
        params: [`Vac_max = ${inp.vac_max} VAC`, `R_upper = ${inp.r_div_upper_kohm} kOhm`, `R_lower = ${inp.r_div_lower_kohm} kOhm`, `V_ADC_FS = ${meter.v_adc_fs_mV.toFixed(0)} mV`],
        formula: 'K_div = (R_up + R_lo)/R_lo; V_ADC(pk) = sqrt(2) * Vac_max / K_div; R_per_1206 = R_up / 3',
        calc: `K_div = ${meter.voltage_divider_ratio.toFixed(0)} (3x ${meter.r_div_per_series_res_kohm.toFixed(0)}k) -> ADC peak = ${meter.v_adc_pk_meas_mV.toFixed(1)} mV`
      })
    ] : [];

    const tabs = [
      {
        id: 'tab-pfc',
        label: 'Boost PFC Stage',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rowsHtml: suite.renderExpandableRows(pfcRows)
      },
      {
        id: 'tab-meter',
        label: 'AC Input Metering',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Design Description'],
        rowsHtml: meter.enabled
          ? suite.renderExpandableRows(meterRows)
          : '<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:20px;">AC Power Metering is disabled. Enable it in Panel 02 to size the shunt and HV divider.</td></tr>'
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
        heading: '1. CCM Boost PFC Specifications & Targets',
        headers: ['Parameter', 'Target Value', 'Unit', 'Engineering Description'],
        rows: [
          ['Rated DC Bus Power (P_out)', String(inp.p_out), 'W', 'Continuous full-load DC bus output power'],
          ['Low-Line Output Power (P_low)', String(inp.p_out_low), 'W', 'Low-line output power envelope'],
          ['AC Input Voltage Window', `${inp.vac_min} - ${inp.vac_max}`, 'VAC', 'Operating AC mains voltage range'],
          ['AC Grid Frequency (f_line)', `${inp.f_line} (min ${inp.f_line_min.toFixed(1)})`, 'Hz', 'Nominal and minimum mains frequency'],
          ['Regulated PFC Bus (V_blk)', String(inp.v_blk_nom), 'VDC', 'Target boost DC bus voltage'],
          ['Hold-Up Time', String(inp.t_holdup * 1000), 'ms', `Hold-up down to ${inp.v_blk_min_holdup} VDC`],
          ['Switching Freq / Ripple Ratio', `${(inp.f_sw_pfc / 1000).toFixed(0)} kHz / ${(inp.k_ripple_pfc * 100).toFixed(0)}%`, 'kHz / %', 'PWM switching frequency and inductor ripple target']
        ]
      },
      {
        heading: '2. CCM Boost PFC Stage Results',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Engineering Basis'],
        rows: pfcRows
      }
    ];

    if (meter.enabled) {
      reportSections.push({
        heading: '3. AC Power Metering Stage Results',
        headers: ['Parameter', 'Symbol', 'Calculated Value', 'Design Description'],
        rows: meterRows
      });
    }

    reportSections.push({
      heading: `${meter.enabled ? '4' : '3'}. Bill of Materials & Stress Summary`,
      headers: ['Stage', 'Component', 'Calculated Stress', 'Recommended Rating', 'Notes'],
      rows: bom.map(b => [b.stage, b.component, b.calculated_stress, b.recommended_part, b.notes])
    });

    const calculations = [
      {
        heading: '2.1 CCM Boost PFC Stage Calculations',
        items: [
          {
            name: 'PFC Input Power & Apparent VA',
            formula: 'P_in = P_out / eta_PFC; S_in = P_in / PF',
            substitution: `${inp.p_out} W / ${inp.eff_pfc.toFixed(2)}; P_in / ${inp.pf}`,
            result: `P_in = ${pfc.p_in_rated.toFixed(1)} W, S_in = ${pfc.s_in_apparent.toFixed(1)} VA`
          },
          {
            name: 'Max Average PFC Output Current (with Overload)',
            formula: 'I_out(max) = (P_out * K_ovld) / V_blk',
            substitution: `(${inp.p_out} W * ${inp.overload_margin.toFixed(2)}) / ${inp.v_blk_nom} V`,
            result: `${pfc.i_out_pfc_max.toFixed(2)} A`
          },
          {
            name: 'Worst-Case AC Input RMS Current',
            formula: 'I_in_rms = max(P_pk / (Vac_high_min * eta * PF), P_low_pk / (Vac_min * eta * PF))',
            substitution: `High: ${pfc.p_pfc_peak.toFixed(0)}/(${pfc.vac_high_min}*${inp.eff_pfc}*${inp.pf}); Low: ${(inp.p_out_low * inp.overload_margin).toFixed(0)}/(${inp.vac_min}*${inp.eff_pfc}*${inp.pf})`,
            result: `${pfc.i_in_rms_max.toFixed(2)} A RMS`
          },
          {
            name: 'Peak & Rectified Average Input Current',
            formula: 'I_in_pk = sqrt(2) * I_in_rms; I_in_avg = (2 / pi) * I_in_pk',
            substitution: `sqrt(2) * ${pfc.i_in_rms_max.toFixed(2)} A; (2 / pi) * ${pfc.i_in_pk_max.toFixed(2)} A`,
            result: `I_pk = ${pfc.i_in_pk_max.toFixed(2)} A, I_avg = ${pfc.i_in_avg_max.toFixed(2)} A`
          },
          {
            name: 'Inductor Ripple Current & Maximum Duty Cycle',
            formula: 'Delta_I_L = K_ripple * I_in_pk; D_max = (V_blk - sqrt(2) * Vac_min) / V_blk',
            substitution: `${inp.k_ripple_pfc.toFixed(2)} * ${pfc.i_in_pk_max.toFixed(2)} A; (${inp.v_blk_nom} - ${(Math.SQRT2 * inp.vac_min).toFixed(1)}) / ${inp.v_blk_nom}`,
            result: `Delta_I_L = ${pfc.delta_i_ripple_max.toFixed(2)} A, D_max = ${pfc.d_max.toFixed(3)}`
          },
          {
            name: 'Boost Inductance & Peak Saturation Current',
            formula: 'L_bst >= (V_blk * D_eff) / (f_sw * Delta_I_L); I_L_pk = I_in_pk + Delta_I_L / 2',
            substitution: `(${inp.v_blk_nom} * ${pfc.d_ripple_factor.toFixed(3)}) / (${(inp.f_sw_pfc / 1000).toFixed(1)}kHz * ${pfc.delta_i_ripple_max.toFixed(2)}A)`,
            result: `>= ${pfc.l_bst_min_uH.toFixed(1)} uH (Chosen: ${pfc.l_bst_chosen_uH} uH, I_pk = ${pfc.i_l_pk_max.toFixed(2)} A)`
          },
          {
            name: 'Boost MOSFET RMS Stress',
            formula: 'I_ds_rms = (P / (sqrt(2) * Vin)) * sqrt(2 - (16 * sqrt(2) * Vin) / (3 * pi * V_blk))',
            substitution: `Vin_high=${pfc.vac_high_min}V (${pfc.i_ds_rms_high.toFixed(2)}A) & Vin_low=${inp.vac_min}V (${pfc.i_ds_rms_low.toFixed(2)}A)`,
            result: `${pfc.i_ds_rms.toFixed(2)} A RMS (V_ds >= ${pfc.mosfet_vds_min.toFixed(0)} V)`
          },
          {
            name: 'Bulk Output Capacitance (Hold-Up vs. 2f Ripple)',
            formula: 'C_hold = (2 * P_out * t_hold) / (V_blk^2 - V_min^2); C_2f = (P_out / V_blk) / (2 * pi * 2f * Delta_V)',
            substitution: `Holdup: (2*${inp.p_out}*${inp.t_holdup})/(${inp.v_blk_nom}^2-${inp.v_blk_min_holdup}^2)=${pfc.c_out_holdup_uF.toFixed(1)}uF; Ripple=${pfc.c_out_ripple_uF.toFixed(1)}uF`,
            result: `Min ${pfc.c_out_pfc_min_uF.toFixed(1)} uF (Chosen: ${pfc.c_out_chosen_uF.toFixed(0)} uF -> ${pfc.t_holdup_actual_ms.toFixed(1)} ms)`
          },
          {
            name: 'Bulk Cap RMS Ripple & Worst-Case 2f Ripple',
            formula: 'I_Cbulk = sqrt(I_diode_rms^2 - I_out^2); Delta_V_2f(pp) = P_out / (2 * pi * f_min * V_blk * C)',
            substitution: `sqrt(${pfc.i_diode_rms.toFixed(2)}^2 - ${pfc.i_out_pfc_max.toFixed(2)}^2); ${inp.p_out}/(2*pi*${inp.f_line_min.toFixed(1)}*${inp.v_blk_nom}*${pfc.c_out_chosen_uF.toFixed(0)}uF)`,
            result: `${pfc.i_cbulk_rms.toFixed(2)} A RMS, Delta_V = ${pfc.v_ripple_2f_worst_pkpk.toFixed(2)} Vpp`
          },
          {
            name: 'PFC Current-Sense Resistor & Dissipation',
            formula: 'R_sense <= V_soc(min) / (1.10 * I_L_pk); P_Rsense = I_ds_rms^2 * R_sense',
            substitution: `${inp.v_soc_min} V / (1.10 * ${pfc.i_l_pk_max.toFixed(2)} A); ${pfc.i_ds_rms.toFixed(2)}^2 * ${pfc.r_sense_recommended_mohm} mOhm`,
            result: `<= ${pfc.r_sense_max_mohm.toFixed(1)} mOhm (Std: ${pfc.r_sense_recommended_mohm} mOhm, ${pfc.r_sense_power_W.toFixed(2)} W)`
          }
        ]
      }
    ];

    if (meter.enabled) {
      calculations.push({
        heading: '2.2 AC Input Power Metering Calculations',
        items: [
          {
            name: 'Sigma-Delta ADC Differential RMS Input Limit',
            formula: 'V_ADC(rms,max) = (V_FS / PGA_Gain) / sqrt(2)',
            substitution: `(${meter.v_adc_fs_mV.toFixed(0)} mV / ${meter.pga_gain}x) / sqrt(2)`,
            result: `${meter.v_adc_rms_max_mV.toFixed(2)} mVrms`
          },
          {
            name: 'Current Shunt Resistance & Power Dissipation',
            formula: 'R_shunt <= V_ADC(rms,max) / I_meter(max); P_shunt = I_meter^2 * R_shunt(std)',
            substitution: `${meter.v_adc_rms_max_mV.toFixed(2)} mVrms / ${meter.i_meter_max.toFixed(2)} A; ${meter.i_meter_max.toFixed(2)}^2 * ${meter.r_shunt_recommended_mohm} mOhm`,
            result: `<= ${meter.r_shunt_calc_mohm.toFixed(2)} mOhm (Std: ${meter.r_shunt_recommended_mohm} mOhm, ${meter.p_shunt_W.toFixed(3)} W)`
          },
          {
            name: 'High-Voltage Resistor Attenuator Ladder',
            formula: 'K_div = (R_upper + R_lower) / R_lower; V_ADC(pk) = (sqrt(2) * Vac_max) / K_div',
            substitution: `(${inp.r_div_upper_kohm}k + ${inp.r_div_lower_kohm}k) / ${inp.r_div_lower_kohm}k (3x ${meter.r_div_per_series_res_kohm.toFixed(0)}k series 1206)`,
            result: `1 : ${meter.voltage_divider_ratio.toFixed(0)} (ADC peak: ${meter.v_adc_pk_meas_mV.toFixed(1)} mV)`
          }
        ]
      });
    }

    const designRules = [
      'Ensure PFC regulated DC bus voltage exceeds sqrt(2) * Vac_max with margin to prevent uncontrolled boost diode conduction at high line.',
      'Size the boost inductor I_sat at least 20% above I_L_pk(max) under worst-case low/high line overload.',
      'Use Kelvin sense routing across both R_sense (PFC OCP) and R_shunt (Metering), isolated from high di/dt gate-drive and switch return loops.',
      'Split upper AC voltage sensing resistance across three series 1206 HV resistors to distribute mains voltage stress and maintain creepage/clearance.',
      'Use a SiC Schottky boost diode in CCM to eliminate reverse-recovery current spikes and limit EMI emissions.'
    ];

    const dPfcPk = pfc.d_max;
    const iPfcVal = Math.max(0.0, pfc.i_l_pk_max - pfc.delta_i_ripple_max);
    const pfcPoster = {
      xLabel: `Switching Period @ Peak of Vin(min) = ${(inp.vac_min * Math.SQRT2).toFixed(0)} Vpk (D=${(dPfcPk * 100).toFixed(1)}%)`,
      phases: [
        { t0: 0, t1: dPfcPk, label: 't1 (Q1 ON)', color: 'rgba(29, 78, 216, 0.04)' },
        { t0: dPfcPk, t1: 1.0, label: 't2 (D1 ON)', color: 'rgba(185, 28, 28, 0.03)' }
      ],
      channels: [
        { label: 'PWM Gate (Q1)', rangeText: `D = ${(dPfcPk * 100).toFixed(1)}%`, color: '#b91c1c', yMin: 0, yMax: 1.15, pts: [[0, 1], [dPfcPk, 1], [dPfcPk, 0], [1, 0]] },
        { label: 'Q1 FET Voltage (V_DS)', rangeText: `0 -> ${pfc.v_blk_max_reg.toFixed(0)} V`, color: '#b91c1c', yMin: 0, yMax: pfc.v_blk_max_reg, pts: [[0, 0], [dPfcPk, 0], [dPfcPk, pfc.v_blk_max_reg], [1, pfc.v_blk_max_reg]] },
        { label: 'Q1 FET Current (I_Q1)', rangeText: `${iPfcVal.toFixed(1)} -> ${pfc.i_l_pk_max.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: pfc.i_l_pk_max, pts: [[0, 0], [0, iPfcVal], [dPfcPk, pfc.i_l_pk_max], [dPfcPk, 0], [1, 0]] },
        { label: 'D1 Diode Voltage', rangeText: `-${pfc.v_blk_max_reg.toFixed(0)} -> 0 V`, color: '#b91c1c', zeroAxis: true, yMin: -pfc.v_blk_max_reg, yMax: 0, pts: [[0, -pfc.v_blk_max_reg], [dPfcPk, -pfc.v_blk_max_reg], [dPfcPk, 0], [1, 0]] },
        { label: 'D1 Diode Current', rangeText: `${pfc.i_l_pk_max.toFixed(1)} -> ${iPfcVal.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: pfc.i_l_pk_max, pts: [[0, 0], [dPfcPk, 0], [dPfcPk, pfc.i_l_pk_max], [1, iPfcVal], [1, 0]] },
        { label: 'L1 Inductor Current', rangeText: `${iPfcVal.toFixed(1)} <-> ${pfc.i_l_pk_max.toFixed(1)} A`, color: '#1d4ed8', yMin: 0, yMax: pfc.i_l_pk_max, pts: [[0, iPfcVal], [dPfcPk, pfc.i_l_pk_max], [1, iPfcVal]] }
      ]
    };

    const resolvedFlags = data.validation_flags.length ? data.validation_flags : [okBanner];

    return {
      validation_flags: resolvedFlags,
      metrics,
      chart: {
        kind: 'pfc',
        primaryTabLabel: 'Stress vs. AC Line',
        secondaryTabLabel: 'Hold-Up vs. C_out',
        title: 'CCM Boost Current Stress vs. AC Input Voltage',
        badge: `${inp.vac_min}-${inp.vac_max} VAC | ${inp.p_out} W`,
        peakTitle: 'Bus Hold-Up Time & 2f Ripple vs. Bulk Capacitance',
        peakBadge: `Min ${pfc.c_out_pfc_min_uF.toFixed(0)} uF | Chosen ${pfc.c_out_chosen_uF.toFixed(0)} uF`,
        stressCurve: data.stressCurve,
        holdupCurve: data.holdupCurve,
        lineCycleCurve: data.lineCycleCurve,
        posterWaveforms: pfcPoster,
        vacMin: inp.vac_min,
        vacMax: inp.vac_max,
        vacHighMin: pfc.vac_high_min,
        vacLineEval: inp.vac_line_eval,
        lBstChosenUf: pfc.l_bst_chosen_uH,
        iLpkMax: pfc.i_l_pk_max,
        iDsRmsMax: pfc.i_ds_rms,
        iInRmsMax: pfc.i_in_rms_max,
        tHoldupTargetMs: inp.t_holdup * 1000.0,
        cMinUf: pfc.c_out_pfc_min_uF,
        cChosenUf: pfc.c_out_chosen_uF,
        tHoldupActualMs: pfc.t_holdup_actual_ms,
        dv2fChosenVpp: pfc.v_ripple_2f_worst_pkpk,
        dv2fBudgetVpp: inp.v_blk_nom * (inp.pfc_line_reg_pct / 100.0),
        charts: [
          {
            key: 'stress',
            tabLabel: 'Stress vs. AC Line',
            title: 'CCM Boost Current Stress vs. AC Input Voltage',
            badge: `${inp.vac_min}-${inp.vac_max} VAC | ${inp.p_out} W`,
            renderer: 'renderPfcStressChart'
          },
          {
            key: 'holdup',
            tabLabel: 'Hold-Up & Ripple vs. C_out',
            title: 'Bus Hold-Up Time & 2f Ripple vs. Bulk Capacitance',
            badge: `Min ${pfc.c_out_pfc_min_uF.toFixed(0)} uF | Chosen ${pfc.c_out_chosen_uF.toFixed(0)} uF`,
            renderer: 'renderPfcHoldupChart'
          },
          {
            key: 'line-cycle',
            tabLabel: 'AC Half-Line Waveforms',
            title: `Half-Line Inductor Current Envelope & Duty (@ ${inp.vac_line_eval} VAC)`,
            badge: `L_bst = ${pfc.l_bst_chosen_uH} uH | D_max ${(pfc.d_max * 100).toFixed(1)}%`,
            renderer: 'renderPfcLineCycleChart'
          },
          {
            key: 'poster-waveforms',
            tabLabel: 'Poster Waveforms (6-Trace)',
            title: `Boost Switching Waveforms (PWM, Q1, D1 & L1 @ Peak of ${inp.vac_min} VAC)`,
            badge: `V_blk ${pfc.v_blk_max_reg.toFixed(0)} V | I_L(pk) ${pfc.i_l_pk_max.toFixed(1)} A`,
            renderer: 'renderPosterWaveformsChart'
          }
        ]
      },
      tabs,
      bom,
      report: {
        title: `CCM Boost PFC Design Report: ${inp.v_blk_nom}V Bus @ ${inp.p_out}W`,
        subtitle: 'Continuous Conduction Mode Boost PFC + AC Input Metering',
        summaryLine: `DC Bus: ${inp.v_blk_nom} VDC @ ${inp.p_out} W | AC Input: ${inp.vac_min}-${inp.vac_max} VAC (${inp.f_line} Hz) | L_bst = ${pfc.l_bst_chosen_uH} uH, C_out = ${pfc.c_out_chosen_uF} uF`,
        filePrefix: `Boost_PFC_Report_${inp.v_blk_nom}V_${inp.p_out}W`,
        validation_flags: resolvedFlags,
        metrics,
        calculations,
        designRules,
        sections: reportSections
      }
    };
  }

  const calcDef = {
    id: 'boost-pfc',
    number: '01',
    category: 'AC/DC & PFC',
    reference: 'Universal AC-DC Front-End',
    breadcrumb: 'Catalog / AC-DC & PFC / Calc 01',
    title: 'CCM Boost PFC Converter',
    shortTitle: 'CCM Boost PFC Stage',
    presetLabel: 'Load 1 kW / 390 V Preset',
    emptyDescription: 'Populate the AC mains and DC bus parameters on the left, or select Load 1 kW / 390 V Preset to inspect a universal AC-DC CCM Boost PFC baseline.',
    subtitle: 'Continuous conduction mode boost PFC pre-regulator sizing, bulk hold-up capacitor synthesis, MOSFET/diode stress, and AC power metering.',
    cardSpecs: [
      { label: 'Input Mains', value: '85 - 265 VAC (Universal)' },
      { label: 'Regulated Bus', value: '380 - 420 VDC' },
      { label: 'Stages', value: 'Boost PFC + AC Metering' },
      { label: 'Methodology', value: 'CCM Average/RMS + Hold-Up Sizing' }
    ],
    inputPanels: [
      {
        title: '01 / AC Mains & PFC Output Specifications',
        badge: 'CCM Boost',
        rows: [
          {
            type: 'pair',
            label: 'AC Input Voltage Range',
            unit: 'VAC (Min / Max)',
            fields: [
              { id: 'vac_min', placeholder: '90' },
              { id: 'vac_max', placeholder: '265' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'f_line', label: 'Line Frequency (f_line)', unit: 'Hz', placeholder: '50' },
              { id: 'v_blk_nom', label: 'Target DC Bus (V_blk)', unit: 'VDC', placeholder: '390' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'p_out', label: 'Rated Power (P_out)', unit: 'W', placeholder: '1000' },
              { id: 'p_out_low', label: 'Low-Line Power (P_low)', unit: 'W', placeholder: 'Full power if blank' }
            ]
          },
          {
            type: 'grid',
            cols: 3,
            fields: [
              { id: 't_holdup_ms', label: 'Hold-Up', unit: 'ms', placeholder: '20' },
              { id: 'f_sw_pfc_khz', label: 'PFC f_sw', unit: 'kHz', placeholder: '65' },
              { id: 'eff_pfc_pct', label: 'Eff eta_PFC', unit: '%', placeholder: '98' }
            ]
          },
          {
            type: 'single',
            field: { id: 'pf', label: 'Target Power Factor (PF)', placeholder: '0.99' }
          }
        ],
        preview(raw) {
          const v = parseFloat(raw.v_blk_nom);
          const p = parseFloat(raw.p_out);
          if (v > 0 && p > 0) {
            return `I_bus = ${(p / v).toFixed(2)} A | P_in ~ ${(p / (numOr(raw.eff_pfc_pct, 98) / 100)).toFixed(1)} W`;
          }
          return 'Enter V_blk and P_out to preview DC bus load';
        }
      },
      {
        title: '02 / Hold-Up, Ripple & Protection Limits',
        badge: 'Sizing & Sense',
        rows: [
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'v_blk_min_holdup', label: 'Holdup Min Bus', unit: 'VDC', placeholder: '300' },
              { id: 'k_ripple', label: 'Inductor Ripple (K_rip)', placeholder: '0.30' }
            ]
          },
          {
            type: 'grid',
            cols: 2,
            fields: [
              { id: 'overload_pct', label: 'Overload Margin', unit: '%', placeholder: '10' },
              { id: 'c_out_chosen_uF', label: 'Selected C_out', unit: 'uF', placeholder: 'Auto (E-cap)' }
            ]
          },
          {
            type: 'checkbox',
            id: 'enable_metering',
            label: 'Include AC Input Power Metering Stage',
            defaultValue: true
          }
        ],
        advanced: {
          title: '03 / Sense, Regulation & Metering Overrides',
          subtitle: 'L_bst, R_sense, ADC, Divider',
          rows: [
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'l_bst_chosen_uH', label: 'Selected L_bst', unit: 'uH', placeholder: 'Auto (E12)' },
                { id: 'vac_high_min', label: 'High-Line Min', unit: 'VAC', placeholder: 'Auto (180)' },
                { id: 'f_line_min', label: 'Min f_line', unit: 'Hz', placeholder: 'Auto (47)' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'pfc_line_reg_pct', label: 'Bus Reg Window', unit: '+/- %', placeholder: '5.0' },
                { id: 'v_soc_min', label: 'OCP Threshold', unit: 'V', placeholder: '0.259' },
                { id: 'margin_v_pri', label: 'MOSFET Margin', unit: 'x', placeholder: '1.5' }
              ]
            },
            {
              type: 'grid',
              cols: 3,
              fields: [
                { id: 'i_meter_max', label: 'Meter I_max', unit: 'A', placeholder: 'Auto' },
                { id: 'r_div_upper_kohm', label: 'Meter R_upper', unit: 'kOhm', placeholder: '1200' },
                { id: 'r_div_lower_kohm', label: 'Meter R_lower', unit: 'kOhm', placeholder: '1.0' }
              ]
            },
            {
              type: 'grid',
              cols: 2,
              fields: [
                { id: 'v_adc_fs_mv', label: 'ADC Full-Scale', unit: 'mV', placeholder: '900' },
                { id: 'pga_gain', label: 'ADC PGA Gain', unit: 'x', placeholder: '16' }
              ]
            }
          ]
        }
      }
    ],
    exampleValues: {
      vac_min: 90,
      vac_max: 265,
      f_line: 50,
      v_blk_nom: 390,
      p_out: 1000,
      p_out_low: 500,
      t_holdup_ms: 20,
      f_sw_pfc_khz: 65,
      eff_pfc_pct: 98,
      pf: 0.99,
      v_blk_min_holdup: 300,
      k_ripple: 0.30,
      overload_pct: 10,
      enable_metering: true
    },
    buildPayload,
    calculate,
    generatePfcStressCurve,
    generatePfcHoldupCurve,
    formatViewModel,
    summarizeDesign(raw, data) {
      const chips = [
        { label: `Vbus: ${raw.v_blk_nom || '--'} V` },
        { label: `Pout: ${raw.p_out || '--'} W` },
        { label: `Vac: ${raw.vac_min || '--'}-${raw.vac_max || '--'} VAC` }
      ];
      if (data?.PFC) {
        chips.push({ label: `Lbst: ${data.PFC.l_bst_chosen_uH.toFixed(0)} uH` });
        chips.push({ label: `Cout: ${data.PFC.c_out_chosen_uF.toFixed(0)} uF` });
      }
      return {
        v_out: raw.v_blk_nom || '--',
        p_out: raw.p_out || '--',
        vac_min: raw.vac_min || '--',
        vac_max: raw.vac_max || '--',
        chips
      };
    },
    defaultSaveName(raw) {
      return `${raw.v_blk_nom || '--'}V ${raw.p_out || '--'}W Boost PFC`;
    },
    draftSummaryText(raw) {
      return `${raw.v_blk_nom || '--'}V Bus / ${raw.p_out || '--'}W (${raw.vac_min || '--'}-${raw.vac_max || '--'} VAC)`;
    }
  };

  if (global.CalculatorSuite) {
    global.CalculatorSuite.register(calcDef);
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = calcDef;
  }
})(typeof window !== 'undefined' ? window : globalThis);
