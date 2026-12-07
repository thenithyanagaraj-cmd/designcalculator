const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const hbLlc = require('../calculators/hb_llc.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

function makeInputs(overrides = {}) {
  return {
    v_out: 54.0,
    p_out: 1000.0,
    v_indc_nom: 390.0,
    v_indc_min: 310.0,
    v_indc_max: 410.0,
    v_indc_holdup: 300.0,
    v_out_min: 0.0,
    v_out_max: 0.0,
    f_0_target: 100000.0,
    eff_llc: 0.97,
    delta_vout_pkpk: 0.0,
    rectifier_type: 'center_tapped_sr',
    l_n: 9.0,
    q_e: 0.31,
    overload_margin: 1.10,
    v_blk_start: 360.0,
    n_override: 0.0,
    f_sw_min: 0.0,
    c_r_selected: 0.0,
    l_r_selected: 0.0,
    l_m_selected: 0.0,
    llc_line_reg_pct: 0.0,
    cout_derating_v: 0.0,
    margin_v_pri: 1.5,
    margin_v_sec: 1.2,
    margin_i: 1.1,
    v_blk_th: 3.05,
    p_blk_sns: 0.010,
    v_ocp1: 0.425,
    c_isns: 330e-12,
    ...overrides
  };
}

test('Half-Bridge LLC calculator is registered cleanly in CalculatorSuite', () => {
  const registered = suite.get('hb-llc');
  assert.ok(registered);
  assert.equal(registered.id, 'hb-llc');
  assert.equal(registered.number, '02');
});

test('TIDUET4A Half-Bridge LLC Eqs. (12)-(51) reference parity', () => {
  const llc = hbLlc.calculate(makeInputs({
    n_override: 3.6,
    c_r_selected: 0.164e-6,
    l_r_selected: 16e-6,
    l_m_selected: 144e-6,
    f_sw_min: 44200.0,
    delta_vout_pkpk: 0.20
  })).LLC;

  assert.equal(llc.n, 3.6);
  assertNear(llc.mg_min, 0.948, 0.01, 'mg_min');
  assertNear(llc.mg_max, 1.296, 0.01, 'mg_max');
  assertNear(llc.r_e, 30.63, 0.1, 'r_e');
  assertNear(llc.f_0_actual_kHz, 98.3, 0.5, 'f_0_actual_kHz');
  assertNear(llc.i_pri_rms, 6.286, 0.05, 'i_pri_rms');
  assertNear(llc.i_r_rms, 7.658, 0.05, 'i_r_rms');
  assertNear(llc.i_sec_rms, 22.63, 0.05, 'i_sec_rms');
  assertNear(llc.i_ws_rms, 16.0, 0.1, 'i_ws_rms');
  assertNear(llc.i_savg, 10.185, 0.05, 'i_savg');
  assertNear(llc.v_cr_pk, 442.7, 1.0, 'v_cr_pk');
  assertNear(llc.esr_max_mohm, 6.875, 0.05, 'esr_max_mohm');
  assertNear(llc.k_blk, 118.0, 0.5, 'k_blk');
});

test('Rectifier topologies, dynamic operating points, and input validation guards', () => {
  const ct = hbLlc.calculate(makeInputs({ rectifier_type: 'center_tapped_sr', v_out: 54.0 }));
  assertNear(ct.LLC.v_ds_sec_min, 129.6, 0.5);

  const fb = hbLlc.calculate(makeInputs({ rectifier_type: 'full_bridge_sr', v_out: 54.0 }));
  assertNear(fb.LLC.v_ds_sec_min, 64.8, 0.5);

  const fbDiode = hbLlc.calculate(makeInputs({ rectifier_type: 'full_bridge_diode', v_out: 54.0 }));
  assertNear(fbDiode.LLC.n_calc, (390 / 2) / (54 + 1.0), 0.01, 'FB diode drops 2*Vf in loop');
  assertNear(fbDiode.LLC.m_inf, fbDiode.LLC.l_n_actual + 1.0, 1e-6, 'Infineon m = Ln + 1');
  assertNear(fbDiode.LLC.delta_skin_mm, 0.209, 0.01, '100 kHz copper skin depth ~ 0.21 mm');

  const res48 = hbLlc.calculate(makeInputs({ v_out: 48.0, p_out: 800.0, f_0_target: 110000.0 }));
  assertNear(res48.LLC.n, 4.1, 0.2);
  assertNear(res48.LLC.f_0_actual_kHz, 110.0, 0.1);

  assert.throws(() => hbLlc.calculate(makeInputs({ v_out: 0 })));
  assert.throws(() => hbLlc.calculate(makeInputs({ v_indc_max: 390, v_indc_holdup: 400 })));
  assert.throws(() => hbLlc.calculate(makeInputs({ v_indc_min: 430, v_indc_max: 410 })));
});

test('LLC FHA gain curves, Peak Gain vs Qe curves, ZCS & No-Load rule checks', () => {
  const preset = hbLlc.calculate(hbLlc.buildPayload(hbLlc.exampleValues));
  assert.equal(preset.validation_flags.length, 0);
  assert.ok(preset.LLC.peak_attainable_gain >= preset.LLC.mg_max);

  const zcs = hbLlc.calculate(makeInputs({ l_n: 8.0, q_e: 0.24, f_sw_min: 30000 }));
  assert.ok(zcs.LLC.f_peak_kHz > 30.0);
  assert.ok(zcs.validation_flags.some(f => f.title === 'Capacitive Mode (ZCS) Risk'));

  const highLn = hbLlc.calculate(makeInputs({ l_n: 20.0, q_e: 0.15 }));
  assert.ok(highLn.validation_flags.some(f => f.title === 'No-Load Gain Above Mg_min'));
  assert.ok(highLn.LLC.f_peak_kHz < 25.0, 'High Ln peak below fn=0.25 must be found accurately');

  const regTol = hbLlc.calculate(makeInputs({ n_override: 3.6, llc_line_reg_pct: 2.0 }));
  assert.ok(regTol.LLC.mg_max > 1.31 && regTol.LLC.mg_min < 0.94);

  // AN2450 Section 2 & 3 checks: ZPA ridge > peak gain, no-load dead-time ZVS charge, integrated turns ratio
  assert.ok(preset.LLC.f_zpa_kHz >= preset.LLC.f_peak_kHz, 'ZPA ridge frequency must lie >= gain peak');
  assert.ok(preset.LLC.n_integ_phys > preset.LLC.n, 'integrated magnetics n_t = n*sqrt(1+1/Ln) > n');
  const poorDt = hbLlc.calculate(makeInputs({ c_zvs_pf: 2000, t_dead_ns: 60 }));
  assert.ok(poorDt.validation_flags.some(f => f.title.includes('Dead-Time')), 'should flag insufficient light-load ZVS charge');

  const curves = hbLlc.generateLLCPeakCurves(8.0);
  assert.equal(curves.length, 11);
  assert.ok(curves.find(c => c.ln === 8 && c.isActive));
});

test('LLC extreme charts scale at zoom size and rows/exports omit raw datasheet jargon', async () => {
  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  const cases = [
    hbLlc.buildPayload(hbLlc.exampleValues),
    makeInputs({ v_indc_max: 420, v_indc_holdup: 210, l_n: 2.5, q_e: 0.12 }),
    makeInputs({ l_n: 6.0, q_e: 1.75 }),
    makeInputs({ l_n: 12.0, q_e: 0.18, v_out: 24, p_out: 600 })
  ];

  for (const inp of cases) {
    const res = hbLlc.calculate(inp);
    const vmOut = hbLlc.formatViewModel(res);
    assert.equal(vmOut.chart.kind, 'llc');
    assert.ok(Array.isArray(vmOut.chart.charts) && vmOut.chart.charts.length >= 1);
    for (const opts of [{}, { w: 1280, h: 580 }]) {
      for (const item of vmOut.chart.charts) {
        const s = { innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
        const l = { innerHTML: '' };
        chart[item.renderer](s, l, vmOut.chart, opts);
        assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN'), `LLC Chart ${item.key} failed`);
      }
    }

    for (const tab of vmOut.tabs) {
      assert.ok(tab.rowsHtml.includes('calc-row'));
      assert.ok(tab.rowsHtml.includes('calc-detail-row'));
    }

    const reportText = JSON.stringify(vmOut.report) + JSON.stringify(vmOut.tabs);
    assert.ok(!/Eq\.\s*\d/i.test(reportText));
    assert.ok(!/Figure\s*\d/i.test(reportText));
    assert.ok(!/TIDUET/i.test(reportText));
  }

  const presetVm = hbLlc.formatViewModel(hbLlc.calculate(hbLlc.buildPayload(hbLlc.exampleValues)));
  const docxBlob = exporters.generateWordDocxBlob(presetVm.report);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  const docText = new TextDecoder().decode(docxBytes);
  assert.ok(docText.includes('Governing Formulas'));
  assert.ok(docText.includes('n = (V_in(nom) / 2) / (V_out + V_f)'));
});
