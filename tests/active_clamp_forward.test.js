const test = require('node:test');
const assert = require('node:assert/strict');
const vmEngine = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
const exporters = require('../js/exporters.js');
const acf = require('../calculators/active_clamp_forward.js');

function assertNear(actual, expected, tol, msg) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg || 'Value'} mismatch: got ${actual}, expected ${expected} ± ${tol}`
  );
}

test('Active Clamp Forward calculator is registered cleanly as Calc 06', () => {
  const registered = suite.get('active-clamp-forward');
  assert.ok(registered);
  assert.equal(registered.id, 'active-clamp-forward');
  assert.equal(registered.number, '06');
});

test('Active Clamp Forward (>50% duty, V_CL = Vin/(1-D), C_cl resonance f_CL, ZVS & CT/SR equations)', () => {
  const payload = acf.buildPayload(acf.exampleValues);
  const res = acf.calculate(payload);
  assert.equal(res.validation_flags.length, 0);
  const r = res.ActiveClampForward;

  assert.equal(r.nps, 6);
  assert.ok(r.d_max_op > 0.50 && r.d_max_op < 0.65, 'Extended active clamp duty > 50% at 36 V');
  assertNear(r.v_cl_at_vmin, 36 / (1 - r.d_max_op), 0.1, 'V_CL = Vin/(1-D) at Vin_min');
  assertNear(r.v_cl_at_vmax, 72 / (1 - r.d_min_op), 0.1, 'V_CL = Vin/(1-D) at Vin_max');
  assert.ok(r.v_cl_min < r.v_cl_max, 'U-shaped V_CL reaches minimum inside line range');

  // Output inductor ripple, RMS = sqrt(Io^2 + dI^2/12), transient overshoot cap
  const expDi = (3.3 / (2e-6 * 250e3)) * (1 - r.d_min_op);
  assertNear(r.delta_i_lo_max, expDi, 0.05, 'dI_Lo ripple');
  assertNear(r.i_lo_rms, Math.sqrt(30 * 30 + (expDi * expDi) / 12), 0.05, 'I_Lo_rms');
  assert.ok(r.c_out_tran_uF > r.c_out_rip_uF && r.c_out_rec_uF >= 600);

  // Active clamp capacitance & double-pole f_CL > 5*f_c
  const expFcl = (1 - r.d_max_op) / (2 * Math.PI * Math.sqrt(86.25e-6 * 33e-9));
  assertNear(r.f_cl_hz, expFcl, 50, 'Clamp resonant frequency f_CL');
  assert.ok(r.comp.f_c_hz <= r.f_cl_hz / 5.0, 'Crossover stays below f_CL / 5');
  assert.ok(r.zvs_full_load_ok && r.e_ind_full_uJ > r.e_cap_zvs_uJ);
  assert.ok(r.eff_calc > 0.87 && r.eff_calc < 0.96);

  // Poster secondary diode formulas & over-duty / crossover / ZVS / SR parallel guards
  assertNear(r.v_sec_fwd_max, 72 / 6, 0.1, 'Secondary Vin/N');
  assertNear(r.v_sec_rst_max, Math.max(r.v_reset_at_vmin, r.v_reset_at_vmax) / 6, 0.1, 'Secondary Vreset/N');
  assertNear(r.waveform.i_pri_pk, (r.waveform.i_lo_pk / r.nps) + r.i_mag_pk, 1e-4, 'Vin_min waveform peak consistency');
  const par4 = acf.calculate(acf.buildPayload({ ...acf.exampleValues, sr_parallel: 4 })).ActiveClampForward;
  assert.equal(par4.n_qf_rec, r.n_qf_rec);
  assert.equal(par4.n_qr_rec, r.n_qr_rec);
  const weakZvs = acf.calculate(acf.buildPayload({ ...acf.exampleValues, l_mag_uH: 600, q_main_coss_pF: 600 }));
  assert.ok(!weakZvs.ActiveClampForward.zvs_full_load_ok && weakZvs.ActiveClampForward.l_ext_min_nH > 0);
  assert.ok(weakZvs.validation_flags.some(f => f.title.includes('ZVS')));
  assert.throws(() => acf.calculate(acf.buildPayload({ ...acf.exampleValues, d_max_target_pct: 82 })));
  const overFc = acf.calculate(acf.buildPayload({ ...acf.exampleValues, f_c_comp_khz: 25 }));
  assert.ok(overFc.validation_flags.some(f => f.title.includes('f_CL')));
});

test('Active Clamp SR & Diode presets, 6 charts, UI bindings, rows & OOXML/CSV exports', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'calculators', 'active_clamp_forward.js'), 'utf8');
  for (const p of acf.inputPanels) {
    const checkRows = rows => {
      for (const r of rows) {
        if (r.field?.id) assert.ok(src.includes('raw.' + r.field.id), `Missing buildPayload binding for ${r.field.id}`);
        if (r.fields) for (const f of r.fields) if (f.id) assert.ok(src.includes('raw.' + f.id), `Missing buildPayload binding for ${f.id}`);
      }
    };
    checkRows(p.rows || []);
    if (p.advanced?.rows) checkRows(p.advanced.rows);
  }

  const diodePreset = acf.getPresetValues({ rect_mode: 'diode' });
  const diodeRes = acf.calculate(acf.buildPayload(diodePreset));
  assert.equal(diodeRes.validation_flags.length, 0);
  assert.equal(diodeRes.ActiveClampForward.isSr, false);

  const patch = acf.onInputChange('rect_mode', { rect_mode: 'diode', f_sw_khz: '250' });
  assert.equal(patch.cs_mode, 'shunt');
  assert.equal(patch.f_sw_khz, '200');

  const sandbox = { window: {} };
  vmEngine.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'chart.js'), 'utf8'), sandbox);
  const chart = sandbox.window.CalculatorChart;

  for (const rawMode of [acf.exampleValues, diodePreset]) {
    const vmOut = acf.formatViewModel(acf.calculate(acf.buildPayload(rawMode)));
    assert.equal(vmOut.chart.charts.length, 7);
    assert.ok(vmOut.chart.charts.some(c => c.key === 'poster-waveforms'));
    assert.equal(vmOut.report.calculations.length, 3);

    const dump = JSON.stringify({ metrics: vmOut.metrics, tabs: vmOut.tabs, bom: vmOut.bom, report: vmOut.report });
    for (const bad of ['NaN', 'undefined', '[object Object]', 'Eq.', 'Figure', 'UCC289', 'SLUA', 'TLV431', 'SFH690', 'Pulse', 'Vishay', 'Texas Instruments']) {
      assert.ok(!dump.includes(bad), `Bad token ${bad} in Active Clamp dump`);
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

  const srVm = acf.formatViewModel(acf.calculate(acf.buildPayload(acf.exampleValues)));
  const csv = exporters.generateFullReportCSV(srVm.report);
  assert.ok(csv.includes('"1. Active Clamp Forward Converter Specifications"'));

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const docxBlob = exporters.generateWordDocxBlob(srVm.report, '', '', [
    { title: 'Active Clamp Stress', badge: 'SR', width: 1280, height: 680, pngBytes: fakePng }
  ]);
  const docxBytes = new Uint8Array(await docxBlob.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(new TextDecoder().decode(docxBytes).includes('Governing Formulas'));
});
