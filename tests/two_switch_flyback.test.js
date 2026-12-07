const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const twoSw = require('../calculators/two_switch_flyback.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

test('Two-Switch Flyback calculator is registered cleanly as Calc 05', () => {
  const registered = suite.get('two-switch-flyback');
  assert.ok(registered);
  assert.equal(registered.id, 'two-switch-flyback');
  assert.equal(registered.number, '05');
});

test('Poster equations, dual-switch stress, D3/D4 clamp recovery & <50% duty guard', () => {
  const payload = twoSw.buildPayload(twoSw.exampleValues);
  const res = twoSw.calculate(payload);
  assert.equal(res.validation_flags.length, 0);
  const fb = res.TwoSwitchFlyback;

  // Poster D = [(Vout+Vf)*(Np/Ns)] / [Vin + (Vout+Vf)*(Np/Ns)] < 50%
  const expectedDmax = ((24 + 0.55) * fb.nps) / (360 + (24 + 0.55) * fb.nps);
  assertNear(fb.d_max_op, expectedDmax, 1e-4, 'Poster CCM D_max equation');
  assert.ok(fb.d_max_op < 0.50, 'D_max strictly below 50%');

  // V_Q1 = V_Q2 = [Vin + (Vout+Vf)*(Np/Ns)] / 2; Clamp ceiling = Vin_max + Vf_clamp
  const expectedVqPlat = (410 + (24 + 0.55) * fb.nps) / 2.0;
  assertNear(fb.v_q_plat_max, expectedVqPlat, 0.1, 'V_Q1 plateau equation');
  assertNear(fb.v_q_clamp, 410.9, 0.1, 'D3/D4 clamp ceiling at Vin_max + Vf_clamp');
  assert.ok(fb.v_q_plat_max < fb.v_q_clamp, 'Series plateau stays below Vin_max + Vf_clamp ceiling');

  // V_D1 = Vout + Vin*(Ns/Np)
  assertNear(fb.v_d1_piv, 24 + 410 / fb.nps, 0.1, 'V_D1 PIV equation');
  assertNear(fb.stressCurve[0].v_q_clamp, fb.stressCurve[0].vin + 0.9, 0.05, 'CCM stressCurve v_q_clamp includes Vf_clamp');
  assert.ok(fb.clampMag.p_lk_recovered_W > 0 && fb.clampMag.t_lk_ns > 0);
  assert.ok(fb.p_loss_full > 0 && fb.eff_calc > 0.85 && fb.eff_calc < 0.99);

  // Guard: D_max target >= 50% throws, and nps_override pushing D >= 50% warns
  assert.throws(() => twoSw.calculate(twoSw.buildPayload({ ...twoSw.exampleValues, d_max_target_pct: 52 })));
  const overDuty = twoSw.calculate(twoSw.buildPayload({ ...twoSw.exampleValues, nps_override: 16 }));
  assert.ok(overDuty.validation_flags.some(f => f.title.includes('Duty Cycle >= 50%')));
});

test('Two-Switch DCM & QR modes, clean charts, UI bindings, rows & exports', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'calculators', 'two_switch_flyback.js'), 'utf8');
  for (const p of twoSw.inputPanels) {
    const checkRows = rows => {
      for (const r of rows) {
        if (r.field?.id) assert.ok(src.includes('raw.' + r.field.id), `Missing buildPayload binding for ${r.field.id}`);
        if (r.fields) for (const f of r.fields) if (f.id) assert.ok(src.includes('raw.' + f.id), `Missing buildPayload binding for ${f.id}`);
      }
    };
    checkRows(p.rows || []);
    if (p.advanced?.rows) checkRows(p.advanced.rows);
  }

  const dcmPreset = twoSw.getPresetValues({ op_mode: 'dcm' });
  const dcmRes = twoSw.calculate(twoSw.buildPayload(dcmPreset));
  assert.equal(dcmRes.validation_flags.length, 0);
  assert.equal(dcmRes.TwoSwitchFlyback.mode, 'dcm');
  assert.ok(dcmRes.TwoSwitchFlyback.t3_us > 0 && dcmRes.TwoSwitchFlyback.d_max_op < 0.50);

  const qrPreset = twoSw.getPresetValues({ op_mode: 'qr' });
  const qrRes = twoSw.calculate(twoSw.buildPayload(qrPreset));
  assert.equal(qrRes.validation_flags.length, 0);
  const qrfb = qrRes.TwoSwitchFlyback;
  assert.equal(qrfb.mode, 'qr');
  assert.ok(qrfb.f_r_hz > 100e3 && qrfb.f_sw_min_op < qrfb.f_sw_max_op);
  assert.ok(qrfb.d_max_op < 0.50 && qrfb.t3_us > 0);
  assert.ok(qrfb.esr_in_max_mohm > 0 && qrfb.p_fet_drv > 0 && qrfb.i_in_dc > 0);
  assertNear(qrfb.v_q_clamp, 1200.9, 0.1, 'QR clamp ceiling at Vin_max + Vf_clamp');
  assertNear(qrfb.v_d1_piv, 48 + 1200 / qrfb.nps, 0.1, 'QR D1 PIV uses turns ratio without Vf inflation error');
  assert.ok(qrfb.p_loss_vin_max > qrfb.p_fet_coss && qrfb.eff_vin_max > 0.85, 'QR evaluates high-line switching & Coss losses');

  const patchDcm = twoSw.onInputChange('op_mode', { op_mode: 'dcm', f_sw_khz: '100', d_max_target_pct: '42', eff_pct: '92' });
  assert.equal(patchDcm.l_pri_chosen_uH, '');
  assert.equal(patchDcm.f_sw_khz, '80');
  const patchQr = twoSw.onInputChange('op_mode', { op_mode: 'qr', f_sw_khz: '100', d_max_target_pct: '42', eff_pct: '92' });
  assert.equal(patchQr.f_sw_khz, '30');

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const rawMode of [twoSw.exampleValues, dcmPreset, qrPreset]) {
    const vmOut = twoSw.formatViewModel(twoSw.calculate(twoSw.buildPayload(rawMode)));
    assert.equal(vmOut.chart.charts.length, 7);
    assert.ok(vmOut.chart.charts.some(c => c.key === 'poster-waveforms'));
    assert.equal(vmOut.report.calculations.length, 3);

    const dump = JSON.stringify({ metrics: vmOut.metrics, tabs: vmOut.tabs, bom: vmOut.bom, report: vmOut.report });
    for (const bad of ['NaN', 'undefined', '[object Object]', 'Eq.', 'Figure', 'LM5015', 'L6565', 'SNVA716', 'AN5287', 'STMicro', 'Texas Instruments']) {
      assert.ok(!dump.includes(bad), `Bad token ${bad} in Two-Switch dump`);
    }
    assert.ok(!/\b(TI|ST)\b/.test(dump), 'Vendor acronym leaked into UI dump');

    for (const opts of [{}, { w: 1280, h: 580 }]) {
      for (const ch of vmOut.chart.charts) {
        const s = { innerHTML: '', setAttribute() {} };
        chart[ch.renderer](s, { innerHTML: '' }, vmOut.chart, opts);
        assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN') && !s.innerHTML.includes('undefined'), `Chart ${ch.key} failed`);
        if (rawMode.op_mode === 'qr' && ch.key === 'voltages') {
          assert.ok(s.innerHTML.includes('Valley'), 'QR voltage chart must show resonant Valley annotation');
        }
        if (rawMode.op_mode === 'qr' && ch.key === 'currents') {
          assert.ok(s.innerHTML.includes('rgba(217, 119, 6, 0.06)'), 'QR current chart must shade valley idle period t3');
        }
      }
    }
  }

  const ccmVm = twoSw.formatViewModel(twoSw.calculate(twoSw.buildPayload(twoSw.exampleValues)));
  const csv = exporters.generateFullReportCSV(ccmVm.report);
  assert.ok(csv.includes('"1. Two-Switch Flyback Specifications & Clamp Envelope"'));

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const docxBlob = exporters.generateWordDocxBlob(ccmVm.report, '', '', [
    { title: 'Q1/Q2 Voltage', badge: 'CCM', width: 1280, height: 680, pngBytes: fakePng }
  ]);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(new TextDecoder().decode(docxBytes).includes('Governing Formulas'));
});
