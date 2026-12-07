const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const hb = require('../calculators/half_bridge.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} +/- ${tol}`
  );
}

test('Half-Bridge calculator is registered cleanly as Calc 09', () => {
  const registered = suite.get('half-bridge');
  assert.ok(registered);
  assert.equal(registered.id, 'half-bridge');
  assert.equal(registered.number, '09');
});

test('Half-Bridge (<50% duty, V_Q1 = Vin, V_D1 = Vin/N - Vf, C1/C2 split caps & 2*fsw filter)', () => {
  const payload = hb.buildPayload(hb.exampleValues);
  const res = hb.calculate(payload);
  assert.equal(res.validation_flags.length, 0);
  const r = res.HalfBridge;

  // Poster Duty Eq: D = (V_out + V_f) * (Np/Ns) / Vin (< 0.50)
  assert.ok(r.d_max_op < 0.50 && r.d_max_op > 0.35);
  assertNear(r.d_max_op, ((24 + r.v_sec_drop) * r.nps) / 310, 1e-4, 'D_max');
  assertNear(r.d_min_op, ((24 + r.v_sec_drop) * r.nps) / 410, 1e-4, 'D_min');

  // Poster V_Q1 = Vin & Center-Tap V_D1 = Vin * (Ns/Np) - Vf (half of Push-Pull!)
  assertNear(r.v_q1_max, 410, 0.05, 'V_Q1 = Vin');
  assertNear(r.v_q1_mid_vmax, 205, 0.05, 'Split Midpoint = Vin/2');
  assertNear(r.v_d1_piv, 410 / r.nps - 0.65, 0.05, 'Center-Tap V_D1 PIV');

  // 2*fsw output filter, 50/50 rectifier split, AN108 skin depth & split divider C1/C2
  assert.equal(r.f_eff, 2 * r.f_sw);
  assertNear(r.i_rect_avg, 0.5 * 20, 1e-4, 'I_D1(avg) = 0.5 * I_out');
  assertNear(r.l_out_min_uH, ((r.v_freewheel * (0.5 - r.d_min_op)) / (r.i_out * 0.25 * r.f_sw)) * 1e6, 0.05, 'L1_min @ 2*fsw');
  assertNear(r.c_out_rip_uF, (r.delta_i_lo_max / (16 * r.f_sw * r.delta_v_out)) * 1e6, 0.2, 'C_rip @ 2*fsw');
  assertNear(r.i_csplit_rms, 0.5 * r.i_pri_bus_rms, 1e-4, 'I_Csplit(rms) = 0.5 * I_Np(rms)');
  assertNear(r.skin_depth_mm, (6.62 / Math.sqrt(100000)) * 10, 0.01, 'AN108 Skin Depth');

  // Full-Bridge secondary halves rectifier PIV to 0.5*Vin/N - Vf
  const fbRes = hb.calculate(hb.buildPayload({ ...hb.exampleValues, sec_type: 'full_bridge' })).HalfBridge;
  assertNear(fbRes.v_d1_piv, (0.5 * 410) / fbRes.nps - 0.65, 0.05, 'Full-Bridge V_D1 PIV');

  // Shoot-through guards (>= 50%)
  assert.throws(() => hb.calculate(hb.buildPayload({ ...hb.exampleValues, d_max_target_pct: 52 })));
  const overlapRisk = hb.calculate(hb.buildPayload({ ...hb.exampleValues, nps_override: 8.5 }));
  assert.ok(overlapRisk.validation_flags.some(f => f.type === 'danger' && f.title.includes('Shoot-Through')));
});

test('Half-Bridge Diode & SR presets, 7 charts, UI bindings, custom core overrides & exports', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'calculators', 'half_bridge.js'), 'utf8');
  for (const p of hb.inputPanels) {
    const checkRows = rows => {
      for (const r of rows) {
        if (r.field?.id) assert.ok(src.includes('raw.' + r.field.id), `Missing buildPayload binding for ${r.field.id}`);
        if (r.fields) for (const f of r.fields) if (f.id) assert.ok(src.includes('raw.' + f.id), `Missing buildPayload binding for ${f.id}`);
      }
    };
    checkRows(p.rows || []);
    if (p.advanced?.rows) checkRows(p.advanced.rows);
  }

  const srPreset = hb.getPresetValues({ rect_mode: 'sr' });
  const srRes = hb.calculate(hb.buildPayload(srPreset));
  assert.equal(srRes.validation_flags.length, 0);
  assert.equal(srRes.HalfBridge.isSr, true);

  const patch = hb.onInputChange('rect_mode', { rect_mode: 'sr', f_sw_khz: '100' });
  assert.equal(patch.cs_mode, 'ct');
  assert.equal(patch.f_sw_khz, '120');

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const rawMode of [hb.exampleValues, srPreset]) {
    const vmOut = hb.formatViewModel(hb.calculate(hb.buildPayload(rawMode)));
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
      assert.ok(!dump.includes(bad), `Bad token ${bad} in Half-Bridge dump`);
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

  // Custom Ae, Ve, B_max, c_split_chosen_uF override check
  const base = hb.calculate(hb.buildPayload(hb.exampleValues)).HalfBridge;
  const derated = hb.calculate(hb.buildPayload({
    ...hb.exampleValues,
    core_ae_mm2: 60,
    core_ve_mm3: 14000,
    b_max_T: 0.20,
    c_split_chosen_uF: 47
  })).HalfBridge;
  assert.ok(derated.mag.core.name.includes('(Custom)'));
  assert.equal(derated.mag.core.ae_mm2, 60);
  assert.equal(derated.mag.core.ve_mm3, 14000);
  assert.equal(derated.c_split_rec_uF, 47);
  assert.notEqual(derated.dv_mid_actual_V, base.dv_mid_actual_V);
  assert.notEqual(derated.p_xfmr_core, base.p_xfmr_core);

  const vmDiode = hb.formatViewModel(hb.calculate(hb.buildPayload(hb.exampleValues)));
  const csv = exporters.generateFullReportCSV(vmDiode.report);
  assert.ok(csv.includes('"1. Half-Bridge Specifications & Topology"'));
  assert.ok(csv.includes('"Np/Ns & D"') && !csv.includes('undefined') && !csv.includes('",,,'));

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const docxBlob = exporters.generateWordDocxBlob(vmDiode.report, '', '', [
    { title: 'Half-Bridge Poster Waveforms', badge: 'Diode', width: 1280, height: 680, pngBytes: fakePng }
  ]);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(new TextDecoder().decode(docxBytes).includes('Governing Formulas'));
});
