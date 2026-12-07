const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const boostPfc = require('../calculators/boost_pfc.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

function makeInputs(overrides = {}) {
  return {
    vac_min: 90.0,
    vac_max: 265.0,
    vac_high_min: 180.0,
    f_line: 50.0,
    f_line_min: 47.0,
    p_out: 1000.0,
    p_out_low: 500.0,
    overload_margin: 1.10,
    t_holdup: 0.020,
    v_blk_nom: 390.0,
    eff_pfc: 0.98,
    pf: 0.99,
    f_sw_pfc: 65000.0,
    v_blk_min_holdup: 300.0,
    k_ripple_pfc: 0.30,
    pfc_line_reg_pct: 5.0,
    v_soc_min: 0.259,
    margin_v_pri: 1.5,
    c_out_chosen_uF: 0.0,
    l_bst_chosen_uH: 0.0,
    enable_metering: true,
    i_meter_max: 0.0,
    v_adc_fs: 0.900,
    pga_gain: 16.0,
    v_meter_max: 0.0,
    r_div_upper_kohm: 1200.0,
    r_div_lower_kohm: 1.0,
    ...overrides
  };
}

test('Boost PFC calculator is registered cleanly in CalculatorSuite', () => {
  const registered = suite.get('boost-pfc');
  assert.ok(registered);
  assert.equal(registered.id, 'boost-pfc');
  assert.equal(registered.number, '01');
});

test('TIDUET4A Boost PFC Eqs. (1)-(11) & Metering Eq. (52) reference parity', () => {
  const res = boostPfc.calculate(makeInputs());
  const pfc = res.PFC;

  assertNear(pfc.i_out_pfc_max, 2.82, 0.02, 'i_out_pfc_max');
  assertNear(pfc.i_in_rms_max, 6.30, 0.05, 'i_in_rms_max');
  assertNear(pfc.i_in_pk_max, 8.91, 0.05, 'i_in_pk_max');
  assertNear(pfc.i_in_avg_max, 5.67, 0.05, 'i_in_avg_max');
  assertNear(pfc.delta_i_ripple_max, 2.67, 0.05, 'delta_i_ripple_max');
  assertNear(pfc.d_max, 0.674, 0.01, 'd_max');
  assertNear(pfc.l_bst_min_uH, 561.3, 1.0, 'l_bst_min_uH');
  assert.equal(pfc.l_bst_recommended_uH, 680.0);
  assertNear(pfc.i_l_pk_max, 10.24, 0.05, 'i_l_pk_max');
  assertNear(pfc.i_ds_rms_high, 4.08, 0.05, 'i_ds_rms_high');
  assertNear(pfc.c_out_pfc_min_uF, 644.1, 2.0, 'c_out_pfc_min_uF');
  assert.equal(pfc.c_out_pfc_recommended_uF, 680);
  assert.equal(pfc.r_sense_recommended_mohm, 22);

  const meter = boostPfc.calculate(makeInputs({
    i_meter_max: 6.5,
    r_div_upper_kohm: 990.0,
    r_div_lower_kohm: 1.5
  })).Meter;
  assert.equal(meter.enabled, true);
  assertNear(meter.v_adc_rms_max_mV, 39.77, 0.05, 'Eq 52 39.77 mVrms');
  assertNear(meter.r_shunt_calc_mohm, 6.12, 0.05, 'r_shunt_calc_mohm');
  assert.equal(meter.r_shunt_recommended_mohm, 6.0);
  assertNear(meter.v_adc_pk_meas_mV, 567.0, 2.0, 'divider peak mV');
});

test('Boost PFC safety & compliance validation flags', () => {
  const lowBus = boostPfc.calculate(makeInputs({ vac_max: 265, v_blk_nom: 360 }));
  assert.ok(lowBus.validation_flags.some(f => f.title === 'PFC Bus Below Peak High-Line AC'));

  const undersizedCap = boostPfc.calculate(makeInputs({ c_out_chosen_uF: 330 }));
  assert.ok(undersizedCap.validation_flags.some(f => f.title === 'Bulk Capacitor Under-Sized'));

  const undersizedL = boostPfc.calculate(makeInputs({ l_bst_chosen_uH: 330 }));
  assert.ok(undersizedL.validation_flags.some(f => f.title === 'Boost Inductor Below Ripple Limit'));

  const meterSat = boostPfc.calculate(makeInputs({ r_div_upper_kohm: 100, r_div_lower_kohm: 1.0 }));
  assert.ok(meterSat.validation_flags.some(f => f.title === 'Meter Voltage Channel Saturation'));

  assert.throws(() => boostPfc.calculate(makeInputs({ p_out: 0 })));
  assert.throws(() => boostPfc.calculate(makeInputs({ vac_min: 240, vac_max: 110 })));
  assert.throws(() => boostPfc.calculate(makeInputs({ v_blk_nom: 390, v_blk_min_holdup: 400 })));
});

test('Boost PFC preset passes, plots scale cleanly, rows expand, and exports are valid OOXML/CSV', async () => {
  const payload = boostPfc.buildPayload({ ...boostPfc.exampleValues, overload_pct: '0' });
  assert.equal(payload.overload_margin, 1.0);

  const presetPayload = boostPfc.buildPayload(boostPfc.exampleValues);
  const data = boostPfc.calculate(presetPayload);
  assert.equal(data.validation_flags.length, 0);

  const vmOut = boostPfc.formatViewModel(data);
  assert.equal(vmOut.metrics.length, 4);
  assert.equal(vmOut.tabs.length, 3);
  assert.equal(vmOut.chart.kind, 'pfc');

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  assert.ok(Array.isArray(vmOut.chart.charts) && vmOut.chart.charts.length >= 1);

  for (const opts of [{}, { w: 1280, h: 580 }]) {
    for (const item of vmOut.chart.charts) {
      const s = { innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
      const l = { innerHTML: '' };
      chart[item.renderer](s, l, vmOut.chart, opts);
      assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN'), `Chart ${item.key} failed`);
      if (item.key === 'holdup') assert.ok(s.innerHTML.includes('Vpp'));
    }
  }

  // Single-voltage AC range (230-230 VAC) must sweep +/-15% without collapsing X axis
  const singleLine = boostPfc.formatViewModel(boostPfc.calculate(makeInputs({ vac_min: 230, vac_max: 230, p_out_low: 0 })));
  assert.ok(singleLine.chart.stressCurve[0].vac < 200 && singleLine.chart.stressCurve.at(-1).vac > 260);
  const sSingle = { innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  chart.renderPfcStressChart(sSingle, { innerHTML: '' }, singleLine.chart, {});
  assert.ok(sSingle.innerHTML.includes('<path') && !sSingle.innerHTML.includes('NaN'));

  for (const tab of vmOut.tabs) {
    assert.ok(tab.rowsHtml.includes('calc-row'));
    assert.ok(tab.rowsHtml.includes('calc-detail-row'));
  }

  const csv = exporters.generateFullReportCSV(vmOut.report);
  assert.ok(csv.includes('"1. CCM Boost PFC Specifications & Targets"'));

  const docxBlob = exporters.generateWordDocxBlob(vmOut.report);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  const docText = new TextDecoder().decode(docxBytes);
  assert.ok(docText.includes('Governing Formulas'));
  assert.ok(docText.includes('I_out(max) = (P_out * K_ovld) / V_blk'));
});
