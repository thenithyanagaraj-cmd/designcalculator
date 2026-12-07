const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const suite = require('../js/registry.js');
global.window = { CalculatorSuite: suite };
require('../js/chart.js');
require('../js/exporters.js');
const calcDef = require('../calculators/psfb.js');

function approx(actual, expected, tol = 1e-2, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ? msg + ': ' : ''}expected ${expected} +/- ${tol}, got ${actual}`
  );
}

function makeFakeSvg() {
  const attrs = {};
  return {
    innerHTML: '',
    setAttribute(k, v) { attrs[k] = v; },
    getAttribute(k) { return attrs[k]; }
  };
}

test('psfb: registers cleanly with Calculator #10 metadata', () => {
  const registered = suite.get('psfb');
  assert.equal(registered.id, 'psfb');
  assert.equal(registered.number, '10');
  assert.equal(registered.category, 'DC/DC Isolated');
  assert.equal(typeof registered.buildPayload, 'function');
  assert.equal(typeof registered.calculate, 'function');
  assert.equal(typeof registered.formatViewModel, 'function');
});

test('psfb: 600W preset matches poster PSFB equations (D_eff, k_div, V_Q1=Vin, V_D1, 2*f_sw filter) & ZVS reference', () => {
  const payload = calcDef.buildPayload(calcDef.exampleValues);
  const res = calcDef.calculate(payload);
  const pb = res.PSFB;

  assert.equal(res.validation_flags.length, 0);
  approx(pb.p_out, 600, 0.1);
  // Inductive voltage divider k_div = L_p / (L_p + L_sh) = 1200 / (1200 + 26)
  approx(pb.k_div, 1200 / 1226, 0.001, 'inductive divider');
  // Full-bridge switch stress strictly 1x Vin
  approx(pb.v_q1_max, 410, 0.1, 'V_Q1 = Vin(max)');
  assert.equal(pb.v_fet_rec >= 550, true, 'rec FET >= 550V');

  // Poster Center-Tap D_eff = (V_out + V_f) / (Vin * k_div * Ns / Np)
  const expectedDeffMax = ((pb.v_out + pb.v_sec_drop) * pb.nps) / (pb.v_in_min * pb.k_div);
  approx(pb.d_eff_max, expectedDeffMax, 0.001, 'poster D_eff at Vin_min');
  approx(pb.d_eff_min, ((pb.v_out + pb.v_sec_drop) * pb.nps) / (pb.v_in_max * pb.k_div), 0.001, 'poster D_eff at Vin_max');
  assert.ok(pb.d_loss_vmin > 0.03 && pb.d_loss_vmin < 0.25, 'shim duty-cycle loss dD_loss in expected range');
  assert.ok(pb.d_cmd_max > pb.d_eff_max && pb.d_cmd_max < 0.96, 'D_cmd = D_eff + dD_loss < 96%');

  // Poster V_D1 = 2 * Vin * Lp/(Lp+Ls) * (Ns/Np) - V_f
  const expectedVD1 = (2.0 * pb.v_in_max * pb.k_div) / pb.nps - 0.1;
  approx(pb.v_d1_piv, expectedVD1, 0.15, 'poster CT rectifier PIV');

  // 2*f_sw = 200 kHz output filter, 1:100 CT 48.7 Ohm, realistic 600W core & integer turns
  assert.equal(pb.f_eff, 200000);
  approx(pb.l_out_chosen_uH, 2.0, 0.01);
  assert.equal(pb.c_out_rec_uF, 7500);
  approx(pb.r_cs_used_ohm, 48.7, 0.05);
  assert.ok(pb.mag.core.ae_mm2 >= 125, `600W 100kHz XFMR needs Ae >= 125 mm^2 (ETD39+), got ${pb.mag.core.name}`);
  const woundRatio = pb.mag.n_pri / pb.mag.n_sec;
  assert.ok(Math.abs(woundRatio - pb.nps) / pb.nps <= 0.025, `integer turns ${pb.mag.n_pri}:${pb.mag.n_sec} (${woundRatio.toFixed(2)}) must match Np/Ns=${pb.nps}`);

  assert.equal(pb.zvs_full_load_ok, true, 'ZVS satisfied at full 50A load');
  assert.ok(pb.e_ind_full_uJ > pb.e_zvs_req_uJ, 'inductive energy exceeds capacitive energy');
  approx(pb.e_ind_full_uJ, pb.zvsCurve[pb.zvsCurve.length - 1].e_ind_uJ, 0.05, 'table E_ind must equal ZVS chart endpoint');
  assert.ok(pb.eff_calc >= 0.935 && pb.eff_calc <= 0.970, `realistic 600W full-load eff, got ${(pb.eff_calc * 100).toFixed(2)}%`);
  assert.ok(pb.peak_eff_pct >= 94.0 && pb.peak_eff_pct <= 97.5, `realistic peak eff, got ${pb.peak_eff_pct}%`);
});

test('psfb: full-bridge secondary halves rectifier PIV and diode/VMC modes adjust accurately', () => {
  const ctDiode = calcDef.calculate(calcDef.buildPayload({
    ...calcDef.getPresetValues({ rect_mode: 'diode' }),
    nps_override: 20,
    v_d_rect: 0.6
  }));
  const fbDiode = calcDef.calculate(calcDef.buildPayload({
    ...calcDef.getPresetValues({ rect_mode: 'diode' }),
    sec_type: 'full_bridge',
    ctrl_mode: 'vmc',
    nps_override: 20,
    v_d_rect: 0.6
  }));

  // Center-Tap V_D1 = 2*Vin*k_div/N - Vf vs Full-Bridge V_D = Vin*k_div/N - Vf
  const vPriScaled = (410 * fbDiode.PSFB.k_div) / 20;
  approx(ctDiode.PSFB.v_d1_piv, 2 * vPriScaled - 0.6, 0.1);
  approx(fbDiode.PSFB.v_d1_piv, vPriScaled - 0.6, 0.1);
  assert.equal(fbDiode.PSFB.isVmc, true);
  assert.ok(fbDiode.PSFB.c_blk_rec_uF > 0, 'VMC exposes series DC-blocking cap');
});

test('psfb: validation guards flag excessive shim loss saturation & input inversion', () => {
  const highLoss = calcDef.calculate(calcDef.buildPayload({
    ...calcDef.exampleValues,
    l_sh_uH: 180,
    v_in_min: 300,
    d_eff_target_pct: 85
  }));
  assert.ok(
    highLoss.validation_flags.some(f => f.type === 'danger' && f.title.includes('Saturates')),
    'should flag duty-cycle saturation when L_sh + D_eff exceed 96%'
  );

  assert.throws(() => {
    calcDef.calculate(calcDef.buildPayload({
      ...calcDef.exampleValues,
      v_in_min: 420,
      v_in_max: 370
    }));
  }, /Vin/);
});

test('psfb: custom core Ae/Ve/B_max/K_u/P_core & onInputChange work accurately', () => {
  const base = calcDef.calculate(calcDef.buildPayload(calcDef.exampleValues)).PSFB;
  const customBig = calcDef.calculate(calcDef.buildPayload({
    ...calcDef.exampleValues,
    core_ae_mm2: 240,
    core_ve_mm3: 24000,
    b_max_T: 0.25,
    k_u: 0.45,
    xfmr_p_core_W: 2.1
  })).PSFB;
  const customTight = calcDef.calculate(calcDef.buildPayload({
    ...calcDef.exampleValues,
    core_ae_mm2: 70
  })).PSFB;

  assert.equal(customBig.mag.core.ae_mm2, 240);
  assert.equal(customBig.mag.core.ve_mm3, 24000);
  approx(customBig.p_xfmr_core, 2.1, 0.01);
  assert.ok(customBig.b_ac_T < base.b_ac_T, 'larger Ae reduces operating B_ac');
  assert.ok(customTight.mag.n_pri > base.mag.n_pri, 'smaller Ae forces higher primary turns');

  const cleared = calcDef.onInputChange('rect_mode', calcDef.exampleValues);
  assert.equal(cleared.nps_override, '');
  assert.equal(cleared.r_cs_ohm, '');
  assert.equal(calcDef.onInputChange('v_in_min', calcDef.exampleValues), null);
});

test('psfb: renders all 7 charts, formats ViewModel & exports DOCX/CSV cleanly', () => {
  const vm = calcDef.formatViewModel(calcDef.calculate(calcDef.buildPayload(calcDef.exampleValues)));
  assert.equal(vm.metrics.length, 4);
  assert.equal(vm.chart.charts.length, 7);
  assert.equal(vm.chart.posterWaveforms.channels.length, 7);

  for (const ch of vm.chart.charts) {
    const renderer = global.window.CalculatorChart[ch.renderer];
    assert.equal(typeof renderer, 'function', `renderer ${ch.renderer} must exist`);
    for (const opts of [{}, { w: 1280, h: 580 }]) {
      const svg = makeFakeSvg();
      const leg = { innerHTML: '' };
      renderer(svg, leg, vm.chart, opts);
      assert.ok(svg.innerHTML.includes('<path'), `${ch.renderer} (${opts.w || 820}) rendered SVG paths`);
    }
  }

  // Ensure no vendor/document acronyms leak into user-facing copy
  const serialized = JSON.stringify({ flags: vm.validation_flags, metrics: vm.metrics, tabs: vm.tabs, bom: vm.bom, report: vm.report });
  assert.equal(/\b(SLUA|SLUU|TIDU|UCC28950|UCC2895)\b/i.test(serialized), false, 'no vendor/document IDs in UI');
  assert.ok(!serialized.includes('undefined') && !serialized.includes('NaN'));

  const csv = global.window.CalculatorExporters.generateFullReportCSV(vm.report);
  assert.ok(csv.includes('Phase-Shifted Full-Bridge'));
  const bomCsv = global.window.CalculatorExporters.generateBomCSV(vm.bom);
  assert.ok(bomCsv.includes('Full-Bridge ZVS MOSFETs'));
  const docBlob = global.window.CalculatorExporters.generateWordDocxBlob(vm.report);
  assert.ok(docBlob && docBlob.size > 500);
});
