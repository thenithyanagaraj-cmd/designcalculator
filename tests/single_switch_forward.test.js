const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const ssf = require('../calculators/single_switch_forward.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

test('Single-Switch Forward calculator is registered cleanly as Calc 07', () => {
  const registered = suite.get('single-switch-forward');
  assert.ok(registered);
  assert.equal(registered.id, 'single-switch-forward');
  assert.equal(registered.number, '07');
});

test('Single-Switch Forward (<50% duty, Nd/D3 reset t_d, 2*Vin+Vf FET stress, D1/D2 PIV)', () => {
  const payload = ssf.buildPayload(ssf.exampleValues);
  const res = ssf.calculate(payload);
  assert.equal(res.validation_flags.length, 0);
  const r = res.SingleSwitchForward;

  // SLVAFW4 Eq. 1: D = (Vout + V_sec_drop) * N / Vin (< 0.5 for Np=Nd=1)
  assert.ok(r.d_max_op < 0.50 && r.d_max_op > 0.35, 'D_max < 50% for 1:1 reset winding');
  assertNear(r.d_max_op, ((12 + r.v_sec_drop) * r.nps) / 36, 1e-4, 'D_max');
  assertNear(r.d_min_op, ((12 + r.v_sec_drop) * r.nps) / 72, 1e-4, 'D_min');

  // Demagnetization time t_d/Ts & total cycle budget D + t_d/Ts < 1
  const expDemag = r.d_max_op * (36 / ((36 + 0.7) * 1.0));
  assertNear(r.d_demag_vmin, expDemag, 1e-4, 'Demag reset fraction t_d/Ts');
  assert.ok(r.d_total_max < 0.98 && r.d_idle_vmin > 0.05);

  // SLVAFW4 Eq. 2: V_Q1 = 2 * Vin + Vf when Np = Nd
  assertNear(r.v_q1_max, 2 * 72 + 0.7, 0.05, 'V_Q1 = 2*Vin + Vf');
  assertNear(r.v_d3_piv, 2 * 72, 0.05, 'V_D3 = 2*Vin');

  // SLVAFW4 Eqs. 3 & 4: V_D1 = (Vin+Vf)*(Ns/Nd)-Vf; V_D2 = Vin*(Ns/Np)-Vf
  assertNear(r.v_d1_piv, (72 + 0.7) / r.nps - 0.48, 0.05, 'V_D1 PIV');
  assertNear(r.v_d2_piv, 72 / r.nps - 0.48, 0.05, 'V_D2 PIV');

  // Vin_min waveform consistency & asymmetric reset ratio test
  assertNear(r.waveform.i_pri_pk, (r.waveform.i_lo_pk / r.nps) + r.i_mag_pk, 1e-4, 'Waveform peak consistency');
  const asym = ssf.calculate(ssf.buildPayload({ ...ssf.exampleValues, n_pd: 1.25 })).SingleSwitchForward;
  assertNear(asym.v_q1_max, 72 + (72 + 0.7) * 1.25, 0.1, 'Custom Np/Nd stress');
  assert.ok(asym.d_demag_vmin < r.d_demag_vmin, 'Higher Np/Nd shortens reset time');

  // Saturation guards
  assert.throws(() => ssf.calculate(ssf.buildPayload({ ...ssf.exampleValues, d_max_target_pct: 55 })));
  const satRisk = ssf.calculate(ssf.buildPayload({ ...ssf.exampleValues, nps_override: 1.5 }));
  assert.ok(satRisk.validation_flags.some(f => f.type === 'danger' && f.title.includes('Saturation')));
});

test('Single-Switch Forward Diode & SR presets, 6 charts, UI bindings, rows & exports', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'calculators', 'single_switch_forward.js'), 'utf8');
  for (const p of ssf.inputPanels) {
    const checkRows = rows => {
      for (const r of rows) {
        if (r.field?.id) assert.ok(src.includes('raw.' + r.field.id), `Missing buildPayload binding for ${r.field.id}`);
        if (r.fields) for (const f of r.fields) if (f.id) assert.ok(src.includes('raw.' + f.id), `Missing buildPayload binding for ${f.id}`);
      }
    };
    checkRows(p.rows || []);
    if (p.advanced?.rows) checkRows(p.advanced.rows);
  }

  const srPreset = ssf.getPresetValues({ rect_mode: 'sr' });
  const srRes = ssf.calculate(ssf.buildPayload(srPreset));
  assert.equal(srRes.validation_flags.length, 0);
  assert.equal(srRes.SingleSwitchForward.isSr, true);

  const patch = ssf.onInputChange('rect_mode', { rect_mode: 'sr', f_sw_khz: '200' });
  assert.equal(patch.cs_mode, 'ct');
  assert.equal(patch.f_sw_khz, '250');

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const rawMode of [ssf.exampleValues, srPreset]) {
    const vmOut = ssf.formatViewModel(ssf.calculate(ssf.buildPayload(rawMode)));
    assert.equal(vmOut.chart.charts.length, 7);
    assert.ok(vmOut.chart.charts.some(c => c.key === 'poster-waveforms'));
    assert.equal(vmOut.report.calculations.length, 3);

    const dump = JSON.stringify({ metrics: vmOut.metrics, tabs: vmOut.tabs, bom: vmOut.bom, report: vmOut.report });
    for (const bad of ['NaN', 'undefined', '[object Object]', 'Eq.', 'Figure', 'SLVAFW', 'UCC', 'TLV431', 'Texas Instruments']) {
      assert.ok(!dump.includes(bad), `Bad token ${bad} in Single-Switch Forward dump`);
    }
    assert.ok(!/\b(TI|ST)\b/.test(dump), 'Vendor acronym leaked into UI dump');

    for (const opts of [{}, { w: 1280, h: 580 }]) {
      for (const ch of vmOut.chart.charts) {
        const s = { innerHTML: '', setAttribute() {} };
        chart[ch.renderer](s, { innerHTML: '' }, vmOut.chart, opts);
        assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN') && !s.innerHTML.includes('undefined'), `Chart ${ch.key} failed`);
      }
    }
  }

  const vmDiode = ssf.formatViewModel(ssf.calculate(ssf.buildPayload(ssf.exampleValues)));
  const csv = exporters.generateFullReportCSV(vmDiode.report);
  assert.ok(csv.includes('"1. Single-Switch Forward Converter Specifications"'));

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const docxBlob = exporters.generateWordDocxBlob(vmDiode.report, '', '', [
    { title: 'Q1 Stress & Reset', badge: 'Diode', width: 1280, height: 680, pngBytes: fakePng }
  ]);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(new TextDecoder().decode(docxBytes).includes('Governing Formulas'));
});
