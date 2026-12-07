const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const flyBuck = require('../calculators/fly_buck.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

function makeInputs(overrides = {}) {
  return {
    v_in_min: 10.0,
    v_in_nom: 24.0,
    v_in_max: 36.0,
    v_pri: 5.0,
    i_pri_out: 0.5,
    v_sec: 3.3,
    i_sec_out: 0.5,
    f_sw: 400000.0,
    k_ripple: 0.40,
    eff_est: 0.88,
    v_f: 1.0,
    ns_np_override: 1.0,
    l_m_chosen_uH: 22.0,
    delta_vsec_pp: 0.033,
    delta_vpri_pp: 0.05,
    delta_vin_pp: 0.48,
    margin_v: 1.35,
    rds_on_mohm: 60.0,
    delta_i_tran: 0.5,
    delta_v_tran: 0.020,
    k_tran: 0.5,
    esr_pri_mohm: 5.0,
    i_preload_mA: 5.0,
    leakage_pct: 1.0,
    c_diode_junc_pF: 5.0,
    r_snub_ohm: 200.0,
    c_snub_pF: 200.0,
    i_sc_limit: 2.4,
    i_lneg_limit: 1.7,
    ...overrides
  };
}

test('Fly-Buck calculator is registered cleanly in CalculatorSuite', () => {
  const registered = suite.get('fly-buck');
  assert.ok(registered);
  assert.equal(registered.id, 'fly-buck');
  assert.equal(registered.number, '03');
});

test('SNVA790A reference benchmark parity across Eqs. (1)-(45)', () => {
  const res = flyBuck.calculate(makeInputs());
  const fb = res.FlyBuck;

  // Eqs. (14)-(15): N2/N1 ideal = 0.86; using 1:1 gives V_out2 = 4.0 V (or with Vf=1.7V -> 3.3V)
  assertNear(fb.ns_np_ideal, 0.86, 0.005, 'ns_np_ideal');
  assertNear(fb.d_min, 5.0 / 36.0, 0.002, 'd_min');
  assertNear(fb.d_max, 0.5, 0.002, 'd_max');
  // Eq. (6) & Eq. (17)-(20)
  assertNear(fb.i_lm_dc, 1.0, 0.01, 'i_lm_dc');
  assertNear(fb.l_m_min_uH, 26.9, 0.5, 'l_m_min_uH');
  assertNear(fb.delta_i_lm_max, 0.489, 0.005, 'delta_i_lm_max');
  assertNear(fb.i_pri_pospk, 1.244, 0.005, 'i_pri_pospk Eq 19');
  assertNear(fb.i_pri_negpk, -0.744, 0.005, 'i_pri_negpk Eq 20');
  // Eqs. (24)-(25) & DC-free piecewise AC capacitor RMS (invariant across I_out1)
  assertNear(fb.c_pri_tran_uF, 97.66, 0.5, 'c_pri_tran_uF Eq 24');
  assertNear(fb.esr_pri_max_mohm, 32.0, 0.2, 'esr_pri_max_mohm Eq 25');
  assertNear(fb.i_pri_cout_rms, 0.575, 0.005, 'i_pri_cout_rms (DC-free AC RMS)');
  const highPriRes = flyBuck.calculate(makeInputs({ i_pri_out: 5.0 }));
  assertNear(highPriRes.FlyBuck.i_pri_cout_rms, fb.i_pri_cout_rms, 0.002, 'i_pri_cout_rms invariant to DC I_out1');
  assert.ok(highPriRes.FlyBuck.i_q2_rms > 4.5, 'i_q2_rms captures worst-case Vin_max (D_min) conduction');
  assert.ok(!highPriRes.validation_flags.some(f => f.title.includes('Negative Sink Current Limit Exceeded')));
  // Eqs. (33) & (35) & (39): Rectifier reverse voltage, secondary cap, RMS
  assertNear(fb.v_d1_stress, 35.0, 1.0, 'v_d1_stress Eq 33');
  assertNear(fb.c_sec_min_uF, 18.9, 0.2, 'c_sec_min_uF Eq 35');
  assertNear(fb.i_csec_rms, 0.645, 0.005, 'i_csec_rms Eq 39');
  // Eqs. (41)-(45): Snubber tank, power, leakage delay & FB divider
  assertNear(fb.f_tank_MHz, 151.7, 2.0, 'f_tank_MHz Eq 41');
  assertNear(fb.p_snub_mW, 98.0, 8.0, 'p_snub_mW Eq 45');
  assert.ok(fb.t_lk_ns > 50 && fb.t_off_eff_ns < fb.t_off_min_ns);
  assertNear(fb.r_fb_bot_kohm, 25.0, 0.2, 'Primary FB lower resistor (5V @ 1V ref)');
  assert.ok(fb.p_cu_loss > 0 && fb.v_sec_loaded < fb.v_sec_actual);
  assert.ok(fb.c_r_nF > 0 && fb.r_r_kohm > 0, 'COT ripple injection Cr/Rr computed');
  assert.ok(fb.mag.core && fb.mag.n_pri >= 1 && fb.mag.l_gap_mm > 0, 'Magnetics core/turns/gap computed');
  assert.ok(Array.isArray(fb.lossCurve) && fb.lossCurve.length > 10, 'Line-sweep efficiency & loss curve computed');

  // Calculator_Rev1p03 COT Ripple Injection parity (16V->8V Pri, 300kHz, Rtop=6.04k, Vref=2V -> Cr=5.27 nF)
  const cotCheck = flyBuck.calculate(makeInputs({
    v_in_min: 16, v_in_nom: 24, v_in_max: 42, v_pri: 8, i_pri_out: 0,
    v_sec: 5, i_sec_out: 0.5, f_sw: 300000, v_ref_fb: 2.0, r_fb_top_kohm: 6.04, v_inj_mv: 50
  })).FlyBuck;
  assertNear(cotCheck.r_fb_bot_kohm, 2.013, 0.02, 'Rev1p03 Fly-Buck R_bot');
  assertNear(cotCheck.c_r_nF, 5.27, 0.05, 'Rev1p03 Fly-Buck Cr');
});

test('Fly-Buck 0 A primary load, IC current-limit checks & physical bounds', () => {
  const payloadZeroPri = flyBuck.buildPayload({
    ...flyBuck.exampleValues,
    i_pri_out: '0'
  });
  assert.equal(payloadZeroPri.i_pri_out, 0.0);
  const zeroPriRes = flyBuck.calculate(payloadZeroPri);
  assert.ok(zeroPriRes.FlyBuck.i_lm_dc > 0);

  const hsTrip = flyBuck.calculate(makeInputs({ i_sc_limit: 1.0 }));
  assert.ok(hsTrip.validation_flags.some(f => f.title === 'High-Side Current Limit Exceeded'));

  const lsTrip = flyBuck.calculate(makeInputs({ i_lneg_limit: 0.5 }));
  assert.ok(lsTrip.validation_flags.some(f => f.title === 'Low-Side Negative Sink Current Limit Exceeded'));

  const highDuty = flyBuck.calculate(makeInputs({ v_in_min: 7.0, v_in_nom: 12.0, v_in_max: 24.0, v_pri: 5.0 }));
  assert.ok(highDuty.validation_flags.some(f => f.title.includes('Excessive Maximum Duty Cycle')));

  assert.throws(() => flyBuck.calculate(makeInputs({ v_pri: 12.0, v_in_min: 10.0 })));
  assert.throws(() => flyBuck.calculate(makeInputs({ v_in_min: 30, v_in_nom: 24, v_in_max: 36 })));
});

test('Fly-Buck preset passes, stress & waveform SVG plots scale, rows expand, and exports are valid', async () => {
  const payload = flyBuck.buildPayload(flyBuck.exampleValues);
  const data = flyBuck.calculate(payload);
  assert.equal(data.validation_flags.length, 0);

  // Verify scalar efficiency/loss matches unified lossCurve at nominal Vin
  const vNom = data.inputs.v_in_nom;
  const lc = data.FlyBuck.lossCurve;
  const hiIdx = Math.max(1, lc.findIndex(pt => pt.vin >= vNom));
  const p0 = lc[hiIdx - 1];
  const p1 = lc[hiIdx];
  const frac = (vNom - p0.vin) / Math.max(1e-6, p1.vin - p0.vin);
  const pLossAtNom = p0.p_loss + frac * (p1.p_loss - p0.p_loss);
  assertNear(data.FlyBuck.p_loss_est, pLossAtNom, 0.01, 'Fly-Buck scalar loss matches lossCurve at Vin_nom');

  const vmOut = flyBuck.formatViewModel(data);
  assert.equal(vmOut.metrics.length, 4);
  assert.equal(vmOut.tabs.length, 3);
  assert.equal(vmOut.report.calculations.length, 3);
  assert.ok(vmOut.report.calculations[2].heading.includes('COT Ripple Injection'));
  assert.equal(vmOut.chart.kind, 'fly-buck');
  assert.equal(vmOut.chart.charts.length, 6);
  assert.ok(vmOut.chart.charts.some(c => c.key === 'poster-waveforms'));
  assert.ok(vmOut.chart.charts.some(c => c.key === 'efficiency'));

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const opts of [{}, { w: 1280, h: 580 }]) {
    for (const item of vmOut.chart.charts) {
      const s = { innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
      chart[item.renderer](s, { innerHTML: '' }, vmOut.chart, opts);
      assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN'), `Fly-Buck Chart ${item.key} failed`);
      if (item.key === 'waveforms') assert.ok(s.innerHTML.includes('-I_pk'));
    }
  }

  for (const tab of vmOut.tabs) {
    assert.ok(tab.rowsHtml.includes('calc-row'));
    assert.ok(tab.rowsHtml.includes('calc-detail-row'));
  }

  const csv = exporters.generateFullReportCSV(vmOut.report);
  assert.ok(csv.includes('"1. Isolated Fly-Buck Specifications & Targets"'));

  const docxBlob = exporters.generateWordDocxBlob(vmOut.report);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  const docText = new TextDecoder().decode(docxBytes);
  assert.ok(docText.includes('Governing Formulas'));
  assert.ok(docText.includes('N2 / N1 = (V_out2 + V_f) / V_out1'));

  const vmDump = JSON.stringify({ metrics: vmOut.metrics, tabs: vmOut.tabs, bom: vmOut.bom, report: vmOut.report });
  for (const bad of ['NaN', 'undefined', '[object Object]']) {
    assert.ok(!vmDump.includes(bad), `Fly-Buck rendered view model contains ${bad}`);
  }
});
