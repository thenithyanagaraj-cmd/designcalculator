const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const pp = require('../calculators/push_pull.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} +/- ${tol}`
  );
}

test('Push-Pull calculator is registered cleanly as Calc 08', () => {
  const registered = suite.get('push-pull');
  assert.ok(registered);
  assert.equal(registered.id, 'push-pull');
  assert.equal(registered.number, '08');
});

test('Push-Pull (<50% duty, 2*Vin FET stress, 2*Vin/N PIV, 2*fsw output filter & 50/50 split)', () => {
  const payload = pp.buildPayload(pp.exampleValues);
  const res = pp.calculate(payload);
  assert.equal(res.validation_flags.length, 0);
  const r = res.PushPull;

  // Poster Duty Eq: D = 0.5 * (V_out + V_f) * (Np/Ns) / Vin (< 0.50)
  assert.ok(r.d_max_op < 0.50 && r.d_max_op > 0.35);
  assertNear(r.d_max_op, (0.5 * (12 + r.v_sec_drop) * r.nps) / 36, 1e-4, 'D_max');
  assertNear(r.d_min_op, (0.5 * (12 + r.v_sec_drop) * r.nps) / 72, 1e-4, 'D_min');

  // Poster V_Q1 = 2 * Vin & Center-Tap V_D1 = 2 * Vin * (Ns/Np) - Vf
  assertNear(r.v_q1_max, 2 * 72, 0.05, 'V_Q1 = 2*Vin');
  assertNear(r.v_d1_piv, (2 * 72) / r.nps - 0.48, 0.05, 'Center-Tap V_D1 PIV');

  // 2*fsw output inductor & capacitor sizing + 50/50 dead-time rectifier average
  assert.equal(r.f_eff, 2 * r.f_sw);
  assertNear(r.i_rect_avg, 0.5 * 15, 1e-4, 'I_D1(avg) = 0.5 * I_out');
  assertNear(r.l_out_min_uH, ((12 * (0.5 - r.d_min_op)) / (r.i_out * 0.25 * r.f_sw)) * 1e6, 0.05, 'L1_min @ 2*fsw');
  assertNear(r.c_out_rip_uF, (r.delta_i_lo_max / (16 * r.f_sw * r.delta_v_out)) * 1e6, 0.2, 'C_rip @ 2*fsw');

  // Full-Bridge secondary halves rectifier PIV to Vin/N - Vf
  const fbRes = pp.calculate(pp.buildPayload({ ...pp.exampleValues, sec_type: 'full_bridge' })).PushPull;
  assertNear(fbRes.v_d1_piv, 72 / fbRes.nps - 0.48, 0.05, 'Full-Bridge V_D1 PIV');

  // Shoot-through guards (>= 50%)
  assert.throws(() => pp.calculate(pp.buildPayload({ ...pp.exampleValues, d_max_target_pct: 52 })));
  const overlapRisk = pp.calculate(pp.buildPayload({ ...pp.exampleValues, nps_override: 4.0 }));
  assert.ok(overlapRisk.validation_flags.some(f => f.type === 'danger' && f.title.includes('Shoot-Through')));
});

test('Push-Pull Diode & SR presets, 7 charts, UI bindings, rows & exports', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'calculators', 'push_pull.js'), 'utf8');
  for (const p of pp.inputPanels) {
    const checkRows = rows => {
      for (const r of rows) {
        if (r.field?.id) assert.ok(src.includes('raw.' + r.field.id), `Missing buildPayload binding for ${r.field.id}`);
        if (r.fields) for (const f of r.fields) if (f.id) assert.ok(src.includes('raw.' + f.id), `Missing buildPayload binding for ${f.id}`);
      }
    };
    checkRows(p.rows || []);
    if (p.advanced?.rows) checkRows(p.advanced.rows);
  }

  const srPreset = pp.getPresetValues({ rect_mode: 'sr' });
  const srRes = pp.calculate(pp.buildPayload(srPreset));
  assert.equal(srRes.validation_flags.length, 0);
  assert.equal(srRes.PushPull.isSr, true);

  const patch = pp.onInputChange('rect_mode', { rect_mode: 'sr', f_sw_khz: '100' });
  assert.equal(patch.cs_mode, 'ct');
  assert.equal(patch.f_sw_khz, '125');

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const rawMode of [pp.exampleValues, srPreset]) {
    const vmOut = pp.formatViewModel(pp.calculate(pp.buildPayload(rawMode)));
    assert.equal(vmOut.metrics.length, 4);
    for (const m of vmOut.metrics) {
      assert.ok(m.title && m.value && m.subtext, `Metric missing fields: ${JSON.stringify(m)}`);
    }
    for (const t of vmOut.tabs) {
      assert.ok(!t.rowsHtml.includes('>▸<') && !t.rowsHtml.includes('undefined'), `Tab ${t.id} rendered empty or undefined cell`);
    }
    assert.equal(vmOut.chart.charts.length, 7);
    assert.ok(vmOut.chart.charts.some(c => c.key === 'poster-waveforms'));
    assert.equal(vmOut.report.calculations.length, 3);

    const dump = JSON.stringify({ metrics: vmOut.metrics, tabs: vmOut.tabs, bom: vmOut.bom, report: vmOut.report });
    for (const bad of ['NaN', 'undefined', '[object Object]', 'Eq.', 'Figure', 'SLUW', 'SLUA', 'UCC', 'TLV431', 'Texas Instruments', 'Vishay']) {
      assert.ok(!dump.includes(bad), `Bad token ${bad} in Push-Pull dump`);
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

  const vmDiode = pp.formatViewModel(pp.calculate(pp.buildPayload(pp.exampleValues)));
  const csv = exporters.generateFullReportCSV(vmDiode.report);
  assert.ok(csv.includes('"1. Push-Pull Converter Specifications"'));
  assert.ok(csv.includes('"Np/Ns & D"') && !csv.includes('undefined') && !csv.includes('",,,'));

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const docxBlob = exporters.generateWordDocxBlob(vmDiode.report, '', '', [
    { title: 'Push-Pull Poster Waveforms', badge: 'Diode', width: 1280, height: 680, pngBytes: fakePng }
  ]);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(new TextDecoder().decode(docxBytes).includes('Governing Formulas'));
});

test('Derated/custom Ae, Ve, B_max & K_u overrides propagate across Push-Pull and all magnetic stages', () => {
  const base = pp.calculate(pp.buildPayload(pp.exampleValues)).PushPull;
  const derated = pp.calculate(pp.buildPayload({
    ...pp.exampleValues,
    core_ae_mm2: 50,
    core_ve_mm3: 11000,
    b_max_T: 0.22
  }));
  const dpp = derated.PushPull;
  assert.ok(dpp.mag.core.name.includes('(Custom)'));
  assert.equal(dpp.mag.core.ae_mm2, 50);
  assert.equal(dpp.mag.core.ve_mm3, 11000);
  assert.notEqual(dpp.mag.n_pri, base.mag.n_pri);
  assert.notEqual(dpp.p_xfmr_core, base.p_xfmr_core);
  assert.notEqual(dpp.eff_calc, base.eff_calc);

  for (const file of ['fly_buck.js', 'flyback.js', 'two_switch_flyback.js', 'active_clamp_forward.js', 'single_switch_forward.js']) {
    require(`../calculators/${file}`);
  }
  for (const id of ['fly-buck', 'flyback', 'two-switch-flyback', 'active-clamp-forward', 'single-switch-forward']) {
    const calc = suite.get(id);
    const rBase = calc.calculate(calc.buildPayload(calc.exampleValues));
    const rCustom = calc.calculate(calc.buildPayload({ ...calc.exampleValues, core_ae_mm2: 28, core_ve_mm3: 9000, k_u: 0.42 }));
    const mBase = (rBase.FlyBuck || rBase.Flyback || rBase.TwoSwitchFlyback || rBase.ActiveClampForward || rBase.SingleSwitchForward);
    const mCust = (rCustom.FlyBuck || rCustom.Flyback || rCustom.TwoSwitchFlyback || rCustom.ActiveClampForward || rCustom.SingleSwitchForward);
    const magBase = mBase.mag || mBase.clampMag.mag;
    const magCust = mCust.mag || mCust.clampMag.mag;
    assert.equal(magCust.core.ae_mm2, 28, `${id} Ae override`);
    assert.equal(magCust.core.ve_mm3, 9000, `${id} Ve override`);
    assert.notEqual(magCust.l_gap_mm, magBase.l_gap_mm, `${id} Ae updates gap/flux`);
  }
});
