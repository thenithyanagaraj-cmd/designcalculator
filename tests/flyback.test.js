const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const flyback = require('../calculators/flyback.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

test('Flyback calculator is registered cleanly in CalculatorSuite', () => {
  const registered = suite.get('flyback');
  assert.ok(registered);
  assert.equal(registered.id, 'flyback');
  assert.equal(registered.number, '04');
});

test('CCM Flyback (SSZTCY0) Eqs. (1)-(17) reference parity (51-57V -> 12V / 5A)', () => {
  const payload = flyback.buildPayload({ ...flyback.exampleValues, delta_vin_mv: 1500, delta_vout_mv: 120 });
  const res = flyback.calculate(payload);
  assert.equal(res.validation_flags.length, 0);
  const fb = res.Flyback;

  assert.equal(fb.mode, 'ccm');
  assertNear(fb.nps, 4.0, 0.05, 'Np/Ns 4:1');
  assertNear(fb.d_min_op, 0.467, 0.01, 'd_min at 57V Eq. 4');
  assertNear(fb.d_max_op, 0.495, 0.01, 'd_max at 51V');
  assertNear(fb.v_ds_flat, 107.0, 0.5, 'V_ds_max Eq. 5');
  assertNear(fb.v_d1_piv, 26.25, 0.25, 'VD1_piv Eq. 6');
  assertNear(fb.l_pri_limit_uH, 79.0, 2.0, 'L_min Eq. 9');
  assertNear(fb.i_pri_pk, 3.14, 0.05, 'I_pri_pk Eq. 10');
  assertNear(fb.p_rs_loss, 0.56, 0.05, 'P_Rs Eq. 11');
  assertNear(fb.c_out_min_uF, 83.0, 2.0, 'C_out_min Eq. 14');
  assertNear(fb.i_out_cap_rms, 4.95, 0.15, 'I_out_rms Eq. 15');
  assertNear(fb.c_in_min_uF, 2.07, 0.1, 'C_in_min Eq. 16');
  assertNear(fb.i_in_cap_rms, 1.24, 0.05, 'I_in_rms Eq. 17');
  assert.ok(fb.i_pri_val > 0, 'Valley remains positive in CCM full load');

  // Auto R_sense must select above 100 mOhm E12 decade values (e.g. 180 mOhm) and compute V_drop
  const autoRs = flyback.calculate(flyback.buildPayload({ ...flyback.exampleValues, r_sense_mohm: '' })).Flyback;
  assert.equal(autoRs.r_sense_used_mohm, 180);
  assert.ok(autoRs.v_drop_actual > 0.5 && autoRs.v_drop_actual < 1.5, 'Actual peak FET+Rs drop computed');

  // Calculator_Rev1p03 CCM RCD Clamp & Small-Signal parity (16-42V -> 5V/0.5A, 300kHz, Nps=2.6667, L=160uH, Llk=1uH, Vclamp=70V)
  const tiCcm = flyback.calculate(flyback.buildPayload({
    op_mode: 'ccm', v_in_min: 16, v_in_nom: 24, v_in_max: 42, v_out: 5, i_out: 0.5,
    f_sw_khz: 300, d_max_target_pct: 50, v_d: 0.3, eff_pct: 100, nps_override: 1 / 0.375,
    l_pri_chosen_uH: 160, l_leak_uH: 1.0, v_clamp: 70, r_sense_mohm: 80, r_esr_mohm: 15
  })).Flyback;
  const expectedRc = (2 * (70 - 16) * (70 - 16 - 5 * (1 / 0.375))) / (1e-6 * tiCcm.i_pri_pk * tiCcm.i_pri_pk * 300e3) / 1000;
  assertNear(tiCcm.clampMag.r_clamp_kohm, expectedRc, 0.2, 'Rev1p03 Flyback CCM R_clamp formula');
  assertNear(tiCcm.clampMag.r_clamp_kohm, 78.70, 0.5, 'Rev1p03 Flyback CCM R_clamp value');
  assert.ok(tiCcm.clampMag.p_clamp_W > 0.015 && tiCcm.clampMag.p_clamp_W < 0.03);
  assert.ok(tiCcm.comp.f_rhp_hz > 10000 && tiCcm.comp.bodeCurve.length === 49);
  assert.ok(typeof tiCcm.comp.bodeCurve[0].comp_db === 'number', 'Bode curve exposes compensator gain comp_db');

  // Selected C_out = 330 uF compensation parity with Excel Flyback_CCM_Calc (fp ~ 70.85 Hz, Rled < Rled_max)
  const tiComp = flyback.calculate(flyback.buildPayload({
    op_mode: 'ccm', v_in_min: 16, v_in_nom: 24, v_in_max: 42, v_out: 5, i_out: 0.5,
    f_sw_khz: 300, d_max_target_pct: 50, v_d: 0.3, eff_pct: 100, nps_override: 1 / 0.375,
    l_pri_chosen_uH: 160, l_leak_uH: 1.0, v_clamp: 70, r_sense_mohm: 80, r_esr_mohm: 15,
    c_out_chosen_uF: 330, f_c_comp_khz: 10
  })).Flyback;
  assertNear(tiComp.comp.f_p_hz, 70.85, 0.5, 'CCM plant pole fp @ 330uF');
  assertNear(tiComp.comp.f_z_esr_hz, 32150, 100, 'CCM ESR zero @ 330uF/15mOhm');
  assert.ok(tiComp.comp.r_led_kohm < tiComp.comp.r_led_max_kohm, 'Opto bias headroom passes @ 330uF');
  assert.ok(tiComp.comp.phase_margin_deg > 45.0, 'PM > 45 deg @ 330uF');
});

test('DCM Flyback (SSZTCW6) Eqs. (1)-(27), idle t3, boundary & ESR guards', () => {
  const dcmPayload = flyback.buildPayload({
    op_mode: 'dcm',
    v_in_min: 12,
    v_in_nom: 18,
    v_in_max: 24,
    v_out: 5,
    i_out: 2.0,
    f_sw_khz: 150,
    d_max_target_pct: 45,
    eff_pct: 88,
    v_d: 0.5,
    x_idle_pct: 20,
    delta_vout_mv: 100,
    r_esr_mohm: 4
  });
  const res = flyback.calculate(dcmPayload);
  const fb = res.Flyback;
  assert.equal(fb.mode, 'dcm');
  assert.ok(fb.t3_us > 0, 'DCM must preserve idle time t3 > 0');
  assert.ok(fb.l_pri_chosen_uH <= fb.l_pri_limit_uH, 'Auto L_pri <= L_pri_max for DCM');
  assert.ok(fb.i_pri_pk > 2.0 && fb.i_pri_rms > 0 && fb.i_sec_rms > fb.i_out);
  assert.ok(fb.v_drop_actual > 0, 'DCM computes actual I_pk*(R_on+R_sense) drop');
  assert.ok(fb.c_out_ripple_uF > 0 && fb.c_out_tran_uF > 0);
  assert.equal(res.validation_flags.length, 0);

  // High ESR must warn against ripple budget
  const highEsr = flyback.calculate(flyback.buildPayload({
    op_mode: 'dcm', v_in_min: 12, v_in_nom: 18, v_in_max: 24, v_out: 5, i_out: 2.0,
    f_sw_khz: 150, d_max_target_pct: 45, x_idle_pct: 20, delta_vout_mv: 50, r_esr_mohm: 15
  }));
  assert.ok(highEsr.validation_flags.some(f => f.title.includes('ESR Exceeds Ripple Budget')));

  // Exceeding L_pri_max must flag entering CCM
  const overL = flyback.calculate(flyback.buildPayload({
    op_mode: 'dcm',
    v_in_min: 12,
    v_in_nom: 18,
    v_in_max: 24,
    v_out: 5,
    i_out: 2.0,
    f_sw_khz: 150,
    d_max_target_pct: 45,
    eff_pct: 88,
    v_d: 0.5,
    x_idle_pct: 20,
    l_pri_chosen_uH: Math.ceil(fb.l_pri_limit_uH * 2.5)
  }));
  assert.ok(overL.validation_flags.some(f => f.title.includes('Exceeds Maximum DCM Boundary')));

  // Mode switching clears stale CCM inductance override & switches preset cleanly
  const patch = flyback.onInputChange('op_mode', { op_mode: 'dcm', f_sw_khz: '250', d_max_target_pct: '50', eff_pct: '91' });
  assert.equal(patch.l_pri_chosen_uH, '');
  assert.equal(patch.f_sw_khz, '150');
  const switchedRes = flyback.calculate(flyback.buildPayload({ ...flyback.exampleValues, ...patch, op_mode: 'dcm', delta_vout_mv: 250, r_esr_mohm: 4 }));
  assert.equal(switchedRes.Flyback.mode, 'dcm');
  assert.ok(switchedRes.Flyback.l_pri_chosen_uH < 30 && switchedRes.Flyback.t3_us > 0);
  const dcmPreset = flyback.getPresetValues({ op_mode: 'dcm' });
  assert.equal(flyback.calculate(flyback.buildPayload(dcmPreset)).validation_flags.length, 0);

  // Invalid bounds throw
  assert.throws(() => flyback.calculate(flyback.buildPayload({ v_in_min: 30, v_in_nom: 24, v_in_max: 20 })));
});

test('Flyback CCM & DCM charts, UI field binding, rows & exports are valid', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'calculators', 'flyback.js'), 'utf8');
  for (const p of flyback.inputPanels) {
    const checkRows = rows => {
      for (const r of rows) {
        if (r.id) assert.ok(src.includes('raw.' + r.id), `Missing buildPayload binding for ${r.id}`);
        if (r.type === 'single') assert.ok(r.field && r.field.id, 'Single row requires field object');
        if (r.field?.id) assert.ok(src.includes('raw.' + r.field.id), `Missing buildPayload binding for ${r.field.id}`);
        if (r.fields) for (const f of r.fields) if (f.id) assert.ok(src.includes('raw.' + f.id), `Missing buildPayload binding for ${f.id}`);
      }
    };
    checkRows(p.rows || []);
    if (p.advanced?.rows) checkRows(p.advanced.rows);
  }

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const rawMode of [
    flyback.exampleValues,
    { op_mode: 'dcm', v_in_min: 12, v_in_nom: 18, v_in_max: 24, v_out: 5, i_out: 2, f_sw_khz: 150, d_max_target_pct: 45, x_idle_pct: 20 }
  ]) {
    const vmOut = flyback.formatViewModel(flyback.calculate(flyback.buildPayload(rawMode)));
    assert.equal(vmOut.chart.charts.length, 7);
    assert.ok(vmOut.chart.charts.some(c => c.key === 'poster-waveforms'));
    assert.ok(vmOut.chart.charts.some(c => c.key === 'cap-ac'));
    assert.ok(vmOut.chart.charts.some(c => c.key === 'bode'));
    for (const opts of [{}, { w: 1280, h: 580 }]) {
      for (const ch of vmOut.chart.charts) {
        const s = { innerHTML: '', setAttribute() {} };
        chart[ch.renderer](s, { innerHTML: '' }, vmOut.chart, opts);
        assert.ok(s.innerHTML.includes('<path') && !s.innerHTML.includes('NaN') && !s.innerHTML.includes('undefined'), `Chart failed: ${ch.key}`);
      }
    }
    const dump = JSON.stringify({ metrics: vmOut.metrics, report: vmOut.report, bom: vmOut.bom, tabs: vmOut.tabs });
    for (const bad of ['SSZTCY', 'SSZTCW', 'UCC3809', 'Eq.', 'Figure', 'NaN', 'undefined', '[object Object]']) {
      assert.ok(!dump.includes(bad), `Invalid/prohibited token found in Flyback dump: ${bad}`);
    }
    const leg = { innerHTML: '' };
    const bodeSvg = { innerHTML: '', setAttribute() {} };
    chart.renderFlybackBodeChart(bodeSvg, leg, vmOut.chart, { w: 820, h: 350 });
    assert.ok(leg.innerHTML.includes('Opto Compensator') && bodeSvg.innerHTML.includes('PM='));
  }

  const ccmVm = flyback.formatViewModel(flyback.calculate(flyback.buildPayload(flyback.exampleValues)));
  assert.equal(ccmVm.report.calculations.length, 3);
  assert.ok(ccmVm.report.calculations[2].heading.includes('RCD Snubber Clamp'));
  assert.ok(ccmVm.report.calculations[2].items.length === 3);

  // Verify clamp power is included in total loss + clamp/loop guards fire when pushed out of bounds
  const ccmOut = flyback.calculate(flyback.buildPayload(flyback.exampleValues));
  assert.ok(ccmOut.Flyback.p_loss_full > ccmOut.Flyback.clampMag.p_clamp_W);
  const badClamp = flyback.calculate(flyback.buildPayload({ ...flyback.exampleValues, v_clamp: 95 }));
  assert.ok(badClamp.validation_flags.some(f => f.title.includes('Clamp Voltage Below Flat-Top')));
  const badLoop = flyback.calculate(flyback.buildPayload({ ...flyback.exampleValues, f_c_comp_khz: 35 }));
  assert.ok(badLoop.validation_flags.some(f => f.title.includes('Phase Margin') || f.title.includes('Optocoupler')));

  const csv = exporters.generateFullReportCSV(ccmVm.report);
  assert.ok(csv.includes('"1. Flyback Converter Specifications & Mode"'));

  const docxBlob = exporters.generateWordDocxBlob(ccmVm.report);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(new TextDecoder().decode(docxBytes).includes('Governing Formulas'));

  // Verify PNG chart image embedding in Word (.docx)
  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const imgDocx = exporters.generateWordDocxBlob(ccmVm.report, '', '', [
    { title: 'Switch Stress vs. Input Line', badge: 'CCM', width: 1280, height: 680, pngBytes: fakePng }
  ]);
  const imgBytes = new Uint8Array(await imgDocx.arrayBuffer());
  const imgText = new TextDecoder().decode(imgBytes);
  assert.ok(imgText.includes('word/_rels/document.xml.rels'));
  assert.ok(imgText.includes('word/media/chart1.png'));
  assert.ok(imgText.includes('rIdImg1'));
  assert.ok(imgText.includes('<w:drawing>'));
  assert.ok(imgText.includes('Simulation Waveforms'));
});
