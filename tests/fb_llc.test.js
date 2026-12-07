const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const hbLlc = require('../calculators/hb_llc.js');
const fbLlc = require('../calculators/fb_llc.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} +/- ${tol}`
  );
}

test('Full-Bridge LLC registers cleanly as Calculator #11', () => {
  const registered = suite.get('fb-llc');
  assert.ok(registered);
  assert.equal(registered.id, 'fb-llc');
  assert.equal(registered.number, '11');
  assert.equal(registered.category, 'DC/DC Isolated');
});

test('Full-Bridge LLC uses 2x Half-Bridge excitation (n = Vin/Vout), halves I_pri & has 0V DC bias on C_r', () => {
  const sharedInputs = {
    v_out: 48.0,
    p_out: 2400.0,
    v_indc_nom: 390.0,
    v_indc_min: 310.0,
    v_indc_max: 410.0,
    v_indc_holdup: 300.0,
    f_0_target: 100000.0,
    eff_llc: 0.975,
    delta_vout_pkpk: 0.20,
    rectifier_type: 'center_tapped_sr',
    l_n: 6.0,
    q_e: 0.28,
    overload_margin: 1.10,
    v_blk_start: 360.0
  };

  const hb = hbLlc.calculate({ ...sharedInputs, n_override: 0, f_sw_min: 0, c_r_selected: 0, l_r_selected: 0, l_m_selected: 0, llc_line_reg_pct: 0, cout_derating_v: 0, margin_v_pri: 1.5, margin_v_sec: 1.2, margin_i: 1.1, v_blk_th: 3.05, p_blk_sns: 0.01, v_ocp1: 0.425, c_isns: 330e-12 }).LLC;
  const fb = fbLlc.calculate(fbLlc.buildPayload({
    v_out: 48, p_out: 2400, v_indc_nom: 390, v_indc_min: 310, v_indc_max: 410, v_indc_holdup: 300,
    f_0_target_khz: 100, eff_llc_pct: 97.5, delta_vout_mv: 200, l_n: 6.0, q_e: 0.28, overload_pct: 10
  })).LLC;

  // n_FB = 390/48 ~ 8.1 vs n_HB = 195/48 ~ 4.1 -> ~2x turns ratio
  assertNear(fb.n_calc, 2.0 * hb.n_calc, 0.02, 'Full-Bridge ideal turns ratio = 2x HB');
  assertNear(fb.mg_min, 8.1 * 48 / 410, 0.01, 'FB mg_min = n*Vo/Vin_max');
  assertNear(fb.mg_max, 8.1 * 48 / 300, 0.01, 'FB mg_max = n*Vo/Vholdup');
  assert.ok(fb.i_pri_rms < hb.i_pri_rms * 0.55, 'Full-Bridge halves primary load RMS current');

  // Zero DC bias on C_r: V_Cr_valley == -V_Cr_pk, and V_Cr_rms == V_Cr_ac
  assertNear(fb.v_cr_pk, -fb.v_cr_valley, 0.05, 'C_r swings symmetrically +/-V_Cr_pk around 0 V');
  assertNear(fb.v_cr_rms, fb.v_cr_ac, 0.05, 'C_r RMS equals pure AC voltage');
  assertNear(fb.i_q1_rms, fb.i_r_rms / Math.SQRT2, 0.02, '4-FET per-switch RMS');
});

test('Full-Bridge LLC ZPA ridge, ZVS dead-time, validation guards & secondary topologies', () => {
  const preset = fbLlc.calculate(fbLlc.buildPayload(fbLlc.exampleValues));
  assert.equal(preset.validation_flags.length, 0);
  assert.ok(preset.LLC.f_zpa_kHz >= preset.LLC.f_peak_kHz, 'ZPA ridge >= gain peak');
  assert.ok(preset.LLC.f_sw_min_kHz > preset.LLC.f_zpa_kHz, 'preset operates strictly in inductive ZVS region');

  const capRisk = fbLlc.calculate(fbLlc.buildPayload({ ...fbLlc.exampleValues, f_sw_min_khz: 40 }));
  assert.ok(capRisk.validation_flags.some(f => f.title === 'Capacitive Mode (ZCS) Risk'));

  const lowDt = fbLlc.calculate(fbLlc.buildPayload({ ...fbLlc.exampleValues, t_dead_ns: 60, c_zvs_pf: 2000 }));
  assert.ok(lowDt.validation_flags.some(f => f.title.includes('Dead-Time')));

  const fbSec = fbLlc.calculate(fbLlc.buildPayload({ ...fbLlc.exampleValues, rectifier_type: 'full_bridge_diode' })).LLC;
  assertNear(fbSec.v_ds_sec_min, 1.2 * (48 + 0.5), 0.2);
  assertNear(fbSec.n_calc, 390 / (48 + 1.0), 0.01, 'FB diode rectifier uses 2*Vf path drop');

  // Infineon AN 2012-09 Section 5 Solar Micro-Inverter worked example: 250 W, 18..36 V (33 V nom) -> 400 V, Q=0.4, m=6.3 (Ln=5.3)
  const anSolar = fbLlc.calculate(fbLlc.buildPayload({
    v_out: 400, p_out: 250, v_indc_nom: 33, v_indc_min: 18, v_indc_max: 36, v_indc_holdup: 18,
    f_0_target_khz: 100, eff_llc_pct: 97.4, rectifier_type: 'full_bridge_sr', l_n: 5.3, q_e: 0.4, overload_pct: 0
  }));
  assertNear(anSolar.LLC.n, 0.0825, 0.001, 'AN 2012-09 step-up turns ratio 1:12.12');
  assertNear(anSolar.LLC.r_e, 3.53, 0.02, 'AN 2012-09 R_ac_min');
  assertNear(anSolar.LLC.f_peak_kHz, 48.9, 0.3, 'AN 2012-09 Fx_min = 0.489 -> 48.9 kHz');
  assertNear(anSolar.LLC.l_r_calc_uH, 2.25, 0.05, 'AN 2012-09 L_r');
  assertNear(anSolar.LLC.c_r_calc_uF, 1.13, 0.02, 'AN 2012-09 C_r');
  assertNear(anSolar.LLC.l_m_calc_uH, 11.91, 0.1, 'AN 2012-09 L_m');
  assertNear(anSolar.LLC.m_inf, 6.3, 1e-6, 'AN 2012-09 m = Ln + 1');
  assert.ok(anSolar.LLC.v_ds_pri_min < 100, 'LV step-up LLC must not force 600V primary FET rating');
  assert.ok(anSolar.BOM[3].recommended_part.includes('63 V'), 'Recommends 60V-class FETs per AN 2012-09');

  assert.throws(() => fbLlc.calculate(fbLlc.buildPayload({ ...fbLlc.exampleValues, v_indc_holdup: 450 })));
});

test('Full-Bridge LLC renders all 6 charts, ViewModel, pills & DOCX/CSV cleanly', async () => {
  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  const vmOut = fbLlc.formatViewModel(fbLlc.calculate(fbLlc.buildPayload(fbLlc.exampleValues)));
  assert.equal(vmOut.chart.kind, 'fb-llc');
  assert.equal(vmOut.metrics.length, 4);
  assert.equal(vmOut.chart.charts.length, 6);

  for (const opts of [{}, { w: 1280, h: 580 }]) {
    for (const ch of vmOut.chart.charts) {
      const s = { innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
      const l = { innerHTML: '' };
      chart[ch.renderer](s, l, vmOut.chart, opts);
      assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN'), `FB-LLC Chart ${ch.key} failed`);
    }
  }

  const serialized = JSON.stringify(vmOut.report) + JSON.stringify(vmOut.tabs) + JSON.stringify(vmOut.bom);
  assert.ok(!/undefined|NaN/.test(serialized));
  assert.ok(!/\b(TIDUET|SLUU|AN2450|SSZTCH)\b/i.test(serialized));
  assert.ok(!/Eq\.\s*\d|Figure\s*\d/i.test(serialized));

  const csv = exporters.generateFullReportCSV(vmOut.report);
  assert.ok(csv.includes('Full-Bridge LLC'));
  const docxBlob = exporters.generateWordDocxBlob(vmOut.report);
  const bytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
});
