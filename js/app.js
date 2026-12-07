/**
 * js/app.js - Master Calculator Suite Interface Controller
 */
(function (global) {
  const suite = global.CalculatorSuite;
  const storage = global.CalculatorStorage;
  const exporters = global.CalculatorExporters;
  const chart = global.CalculatorChart;
  const esc = suite.escapeHtml;

  let activeCalc = null;
  let activeData = null;
  let activeViewModel = null;
  let activeTabId = null;
  let activeCategory = 'All';
  let historyScope = 'all';
  let authModalMode = 'login';
  let pendingAuthCallback = null;
  let draftTimer = null;
  let toastTimer = null;

  // ---------------------------------------------------------------------------
  // HUB / CATALOG
  // ---------------------------------------------------------------------------
  function renderHubFilters() {
    const container = document.getElementById('hubCategoryFilters');
    const calcs = suite.list();
    const categories = ['All', ...new Set(calcs.map(c => c.category).filter(Boolean))];
    if (categories.length <= 2) {
      container.innerHTML = '';
      return;
    }
    container.innerHTML = categories.map(cat => `
      <button type="button" class="filter-pill ${cat === activeCategory ? 'active' : ''}" data-category="${esc(cat)}">
        ${esc(cat)}
      </button>
    `).join('');
    container.querySelectorAll('.filter-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-category');
        renderHubFilters();
        renderHubCards();
      });
    });
  }

  function renderHubCards() {
    const grid = document.getElementById('hubGrid');
    const calcs = suite.list();
    const query = (document.getElementById('hubSearchInput')?.value || '').toLowerCase().trim();

    document.getElementById('hubActiveCount').textContent =
      `${calcs.length} ${calcs.length === 1 ? 'Calculator' : 'Calculators'}`;

    const filtered = calcs.filter(c => {
      const catOk = activeCategory === 'All' || c.category === activeCategory;
      const hay = `${c.title} ${c.subtitle} ${c.category} ${c.reference || ''}`.toLowerCase();
      return catOk && (!query || hay.includes(query));
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No Calculators Matched</h3>
          <p>Clear your filter or select another category.</p>
        </div>`;
      return;
    }

    grid.innerHTML = filtered.map(c => `
      <article class="calc-card" data-calc-id="${esc(c.id)}" tabindex="0">
        <div>
          <div class="calc-card-top">
            <span class="calc-card-code">CALC ${esc(c.number || '01')}</span>
            <span class="calc-card-cat">${esc(c.category || 'Power')}</span>
          </div>
          <h2 class="calc-card-title">${esc(c.title)}</h2>
          <p class="calc-card-desc">${esc(c.subtitle)}</p>
          <table class="spec-table">
            <tbody>
              ${(c.cardSpecs || []).map(s => `
                <tr><td>${esc(s.label)}</td><td>${esc(s.value)}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="calc-card-footer">
          <span class="calc-card-ref">${esc(c.reference || '')}</span>
          <button type="button" class="btn btn-primary btn-xs open-calc-btn" data-calc-id="${esc(c.id)}">
            Open &rarr;
          </button>
        </div>
      </article>
    `).join('');

    grid.querySelectorAll('.calc-card').forEach(card => {
      const id = card.getAttribute('data-calc-id');
      card.addEventListener('click', () => openCalculator(id));
      card.addEventListener('keydown', evt => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          openCalculator(id);
        }
      });
    });
    grid.querySelectorAll('.open-calc-btn').forEach(btn => {
      btn.addEventListener('click', evt => {
        evt.stopPropagation();
        openCalculator(btn.getAttribute('data-calc-id'));
      });
    });
  }

  function showHub() {
    document.getElementById('hub-view').style.display = 'block';
    document.getElementById('calculator-view').style.display = 'none';
    document.getElementById('topbarContext').textContent = 'Topology Catalog';
    if (window.location.hash !== '' && window.location.hash !== '#/' && window.location.hash !== '#hub') {
      window.location.hash = '#/';
    }
    window.scrollTo({ top: 0 });
  }

  // ---------------------------------------------------------------------------
  // DYNAMIC PARAMETER FORM
  // ---------------------------------------------------------------------------
  function renderFieldHtml(f) {
    if (f.kind === 'select') {
      const opts = (f.options || []).map(o =>
        `<option value="${esc(o.value)}" ${o.value === f.defaultValue ? 'selected' : ''}>${esc(o.label)}</option>`
      ).join('');
      return `
        <div class="field">
          <label class="field-label" for="${esc(f.id)}">
            <span>${esc(f.label)}</span>
            ${f.unit ? `<span class="unit-tag">${esc(f.unit)}</span>` : ''}
          </label>
          <select class="input-control" id="${esc(f.id)}" data-calc-input="1">${opts}</select>
        </div>`;
    }
    return `
      <div class="field" data-field-id="${esc(f.id)}">
        <label class="field-label" for="${esc(f.id)}">
          <span>${esc(f.label)}</span>
          ${f.unit ? `<span class="unit-tag">${esc(f.unit)}</span>` : ''}
        </label>
        <input type="number" step="any" class="input-control" id="${esc(f.id)}" placeholder="${esc(f.placeholder || '')}" data-calc-input="1">
      </div>`;
  }

  function renderRowHtml(row) {
    if (row.type === 'pair') {
      return `
        <div class="field">
          <label class="field-label">
            <span>${esc(row.label)}</span>
            ${row.unit ? `<span class="unit-tag">${esc(row.unit)}</span>` : ''}
          </label>
          <div class="input-grid-2">
            ${row.fields.map(f => `<input type="number" step="any" class="input-control" id="${esc(f.id)}" placeholder="${esc(f.placeholder || '')}" data-calc-input="1">`).join('')}
          </div>
        </div>`;
    }
    if (row.type === 'grid') {
      return `<div class="input-grid-${row.cols || 2}">${row.fields.map(renderFieldHtml).join('')}</div>`;
    }
    if (row.type === 'checkbox') {
      return `
        <div class="checkbox-row" data-field-id="${esc(row.id)}">
          <label for="${esc(row.id)}">${esc(row.label)}</label>
          <input type="checkbox" id="${esc(row.id)}" ${row.defaultValue !== false ? 'checked' : ''} data-calc-input="1">
        </div>`;
    }
    if (row.type === 'select' && !row.field) {
      return renderFieldHtml({ ...row, kind: 'select' });
    }
    return row.field ? renderFieldHtml(row.field) : '';
  }

  function updateConditionalFields() {
    if (!activeCalc) return;
    const raw = getRawFormState();
    const walkRows = rows => {
      (rows || []).forEach(r => {
        if (r.field && typeof r.field.visibleWhen === 'function') {
          const el = document.querySelector(`[data-field-id="${r.field.id}"]`);
          if (el) el.style.display = r.field.visibleWhen(raw) ? '' : 'none';
        }
        (r.fields || []).forEach(f => {
          if (typeof f.visibleWhen === 'function') {
            const el = document.querySelector(`[data-field-id="${f.id}"]`);
            if (el) el.style.display = f.visibleWhen(raw) ? '' : 'none';
          }
        });
      });
    };
    (activeCalc.inputPanels || []).forEach(p => {
      walkRows(p.rows);
      if (p.advanced?.rows) walkRows(p.advanced.rows);
    });
    const presetBtn = document.getElementById('btnLoadPreset');
    if (presetBtn && typeof activeCalc.getPresetLabel === 'function') {
      presetBtn.textContent = activeCalc.getPresetLabel(raw);
    }
  }

  function renderCalculatorForm(calc) {
    const mount = document.getElementById('calcFormMount');
    mount.innerHTML = (calc.inputPanels || []).map((panel, pIdx) => {
      const advHtml = panel.advanced ? `
        <details class="advanced-box">
          <summary>
            <span class="advanced-summary-left">
              <svg class="advanced-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M6 3.5L10.5 8L6 12.5" stroke-linecap="round" stroke-linejoin="round"></path>
              </svg>
              <span class="advanced-summary-text">
                <span class="advanced-summary-title">${esc(panel.advanced.title)}</span>
                ${panel.advanced.subtitle ? `<span class="unit-tag advanced-summary-sub">${esc(panel.advanced.subtitle)}</span>` : ''}
              </span>
            </span>
            <span class="advanced-summary-right">
              <span class="advanced-toggle-badge"></span>
            </span>
          </summary>
          <div class="advanced-body">
            ${panel.advanced.rows.map(renderRowHtml).join('')}
          </div>
        </details>` : '';

      const previewHtml = typeof panel.preview === 'function'
        ? `<div class="preview-strip" id="calcPreview_${pIdx}"></div>`
        : '';

      return `
        <div class="panel">
          <div class="panel-header">
            <span>${esc(panel.title)}</span>
            ${panel.badge ? `<span class="panel-meta">${esc(panel.badge)}</span>` : ''}
          </div>
          ${panel.rows.map(renderRowHtml).join('')}
          ${previewHtml}
          ${advHtml}
        </div>`;
    }).join('') + '<div id="calcConsideredOverrides" style="display:none;"></div>';

    mount.querySelectorAll('[data-calc-input="1"]').forEach(el => {
      const evtName = (el.tagName === 'SELECT' || el.type === 'checkbox') ? 'change' : 'input';
      el.addEventListener(evtName, onUserInput);
    });
  }

  function setConsideredInputValue(fieldId, valStr) {
    if (!fieldId) return;
    let el = document.getElementById(fieldId);
    if (!el) {
      const bag = document.getElementById('calcConsideredOverrides');
      if (!bag) return;
      el = document.createElement('input');
      el.type = 'hidden';
      el.id = fieldId;
      el.setAttribute('data-calc-input', '1');
      el.setAttribute('data-considered-override', '1');
      bag.appendChild(el);
    }
    el.value = valStr;
    if (el.getAttribute('data-considered-override') === '1' && (valStr === '' || valStr === null)) {
      el.remove();
    }
  }

  function clearConsideredOverrides() {
    const bag = document.getElementById('calcConsideredOverrides');
    if (bag) bag.innerHTML = '';
  }

  function resolveParamPillBinding(calcId, rawText) {
    const str = String(rawText || '').trim();
    const m = str.match(/^([^=>]+?)\s*(?:=|>=)\s*(?:\+\/-\s*|±\s*)?([+-]?\d+(?:\.\d+)?|Auto(?:\s*\([^)]+\))?)\s*(.*)$/i);
    if (!m) return null;
    const label = m[1].trim();
    const rawNum = /^Auto/i.test(m[2]) ? NaN : parseFloat(m[2]);
    const unit = /^Auto/i.test(m[2]) ? '' : m[3].trim();

    const COMMON = {
      'Ae': { field: 'core_ae_mm2', unit: 'mm^2' },
      'Ve': { field: 'core_ve_mm3', unit: 'mm^3' },
      'B_max': { field: 'b_max_T', unit: 'T', scaleIn: v => (unit === 'mT' ? v / 1000 : v), displayVal: unit === 'mT' ? rawNum / 1000 : rawNum },
      'K_u': { field: 'k_u', unit: '' },
      'R_pri': { field: 'r_dc_pri_mohm', unit: 'mOhm' },
      'P_core': { field: 'xfmr_p_core_W', unit: 'W' },
      'V_out': { field: 'v_out', unit: 'V' },
      'Vout': { field: 'v_out', unit: 'V' },
      'I_out': { field: 'i_out', unit: 'A' },
      'I_lim': { field: 'i_out_lim', unit: 'A' },
      'Vin_min': { field: 'v_in_min', unit: 'V' },
      'Vin(min)': { field: 'v_in_min', unit: 'V' },
      'Vin_nom': { field: 'v_in_nom', unit: 'V' },
      'Vin_max': { field: 'v_in_max', unit: 'V' },
      'Vin(max)': { field: 'v_in_max', unit: 'V' },
      'eta': { field: 'eff_pct', unit: '%', displayVal: unit !== '%' && rawNum <= 1 ? Number((rawNum * 100).toFixed(1)) : rawNum },
      'CTR': { field: 'opto_ctr', unit: '' },
      'Opto CTR': { field: 'opto_ctr', unit: '' },
      'f_opto': { field: 'f_opto_pole_khz', unit: 'kHz' },
      'DCR': { field: 'l_out_dcr_mohm', unit: 'mOhm' },
      'dI/Io': { field: 'k_ind_pct', unit: '%' },
      'L_mag': { field: 'l_mag_uH', unit: 'uH' },
      'L1': { field: 'l_out_chosen_uH', unit: 'uH' },
      'C_out': { field: 'c_out_chosen_uF', unit: 'uF' },
      'C_out ESR': { field: 'r_esr_mohm', unit: 'mOhm' },
      'R_esr': { field: 'r_esr_mohm', unit: 'mOhm' },
      'dV_out': { field: 'delta_vout_mv', unit: 'mV' },
      'dI_step': { field: 'delta_i_step', unit: 'A' },
      'dV_os': { field: 'delta_v_os_mv', unit: 'mV' },
      'dV_in': { field: 'delta_vin_pct', unit: '%' },
      'N_cs': { field: 'n_cs', unit: ':1', displayVal: rawNum },
      'V_cs': { field: 'v_cs_limit', unit: 'V' },
      'R_cs': { field: 'r_cs_mohm', unit: 'mOhm' },
      'Slope m': { field: 'slope_m', unit: '' },
      'V_d3': { field: 'v_d3_drop', unit: 'V' },
      'Np/Nd': { field: 'n_pd', unit: '' },
      'D_target': { field: 'd_max_target_pct', unit: '%' },
      'Target D_max': { field: 'd_max_target_pct', unit: '%' },
      'V_clamp': { field: 'v_clamp', unit: 'V' },
      'dV_c': { field: 'delta_v_clamp_mv', unit: 'mV' },
      'L_lk': { field: 'l_leak_uH', unit: 'uH' },
      'L_lkg': { field: 'l_lkg_nH', unit: 'nH' },
      'L_ext': { field: 'l_ext_nH', unit: 'nH' },
      'C_w': { field: 'c_w_pF', unit: 'pF' },
      'SR R_ds': { field: 'sr_rds_mohm', unit: 'mOhm' },
      'SR Qty': { field: 'sr_parallel', unit: '' },
      'P_lim': { field: 'sr_p_lim_W', unit: 'W' },
      'V_f': { field: 'v_d_rect', unit: 'V' },
      'Margin_sec': { field: 'margin_v_sec', unit: 'x' },
      'R_ds(on)': { field: 'rds_on_mohm', unit: 'mOhm' },
      'C_oss(0)': { field: 'c_oss_0_pF', unit: 'pF' },
      't_r': { field: 't_rise_ns', unit: 'ns' },
      't_f': { field: 't_fall_ns', unit: 'ns' },
      'V_gs': { field: 'v_gs_drive', unit: 'V' },
      'Q_g': { field: 'q_drv_nC', unit: 'nC' },
      'V_drv': { field: 'v_drv', unit: 'V' },
      'V_f(clamp)': { field: 'v_d_clamp', unit: 'V' },
      'V_f(D3/D4)': { field: 'v_d_clamp', unit: 'V' },
      'f_c': { field: 'f_c_comp_khz', unit: 'kHz' }
    };

    const BY_CALC = {
      'boost-pfc': {
        'P_out': { field: 'p_out', unit: 'W' },
        'P_high': { field: 'p_out', unit: 'W' },
        'P_low': { field: 'p_out_low', unit: 'W' },
        'eta_PFC': { field: 'eff_pfc_pct', unit: '%', displayVal: unit !== '%' && rawNum <= 1 ? Number((rawNum * 100).toFixed(1)) : rawNum },
        'PF': { field: 'pf', unit: '' },
        'Overload K_ovld': { field: 'overload_pct', unit: '%', displayVal: Number(((rawNum - 1) * 100).toFixed(1)) },
        'K_ovld': { field: 'overload_pct', unit: '%', displayVal: Number(((rawNum - 1) * 100).toFixed(1)) },
        'V_blk': { field: 'v_blk_nom', unit: 'VDC' },
        'Vac_high_min': { field: 'vac_high_min', unit: 'V' },
        'Vac_min': { field: 'vac_min', unit: 'VAC' },
        'Vac_max': { field: 'vac_max', unit: 'VAC' },
        'f_sw': { field: 'f_sw_pfc_khz', unit: 'kHz' },
        'K_ripple': { field: 'k_ripple', unit: '' },
        'Margin': { field: 'margin_v_pri', unit: 'x' },
        't_holdup': { field: 't_holdup_ms', unit: 'ms' },
        'V_holdup_min': { field: 'v_blk_min_holdup', unit: 'V' },
        'f_line': { field: 'f_line', unit: 'Hz' },
        'f_line_min': { field: 'f_line_min', unit: 'Hz' },
        'Reg': { field: 'pfc_line_reg_pct', unit: '%', displayVal: Math.abs(rawNum) },
        'C_chosen': { field: 'c_out_chosen_uF', unit: 'uF' },
        'V_soc(min)': { field: 'v_soc_min', unit: 'V' },
        'i_meter_max': { field: 'i_meter_max', unit: 'A', autoVal: () => activeData?.PFC?.i_meter_max_A ?? activeData?.PFC?.i_in_rms_max },
        'I_meter(max)': { field: 'i_meter_max', unit: 'A' },
        'V_ADC_FS(1x)': { field: 'v_adc_fs_mv', unit: 'mV' },
        'V_ADC_FS': { field: 'v_adc_fs_mv', unit: 'mV' },
        'PGA Gain': { field: 'pga_gain', unit: 'x' },
        'R_upper': { field: 'r_div_upper_kohm', unit: 'kOhm' },
        'R_lower': { field: 'r_div_lower_kohm', unit: 'kOhm' }
      },
      'hb-llc': {
        'V_in(nom)': { field: 'v_indc_nom', unit: 'V' },
        'V_inDC(max)': { field: 'v_indc_max', unit: 'V' },
        'V_inDC(min)': { field: 'v_indc_min', unit: 'V' },
        'V_holdup': { field: 'v_indc_holdup', unit: 'V' },
        'P_out': { field: 'p_out', unit: 'W' },
        'f_0(target)': { field: 'f_0_target_khz', unit: 'kHz' },
        'Ln': { field: 'l_n', unit: '' },
        'L_n': { field: 'l_n', unit: '' },
        'Qe': { field: 'q_e', unit: '' },
        'Q_e': { field: 'q_e', unit: '' },
        'eta_LLC': { field: 'eff_llc_pct', unit: '%', displayVal: unit !== '%' && rawNum <= 1 ? Number((rawNum * 100).toFixed(1)) : rawNum },
        'K_ovld': { field: 'overload_pct', unit: '%', displayVal: Number(((rawNum - 1) * 100).toFixed(1)) },
        'n': { field: 'n_override', unit: '' },
        'n_override': { field: 'n_override', unit: '', autoVal: () => activeData?.LLC?.n },
        'C_r': { field: 'c_r_selected_uF', unit: 'uF' },
        'Cr_override': { field: 'c_r_selected_uF', unit: 'uF', autoVal: () => activeData?.LLC?.c_r_selected_uF },
        'L_r': { field: 'l_r_selected_uH', unit: 'uH' },
        'Lr_override': { field: 'l_r_selected_uH', unit: 'uH', autoVal: () => activeData?.LLC?.l_r_selected_uH },
        'L_m': { field: 'l_m_selected_uH', unit: 'uH' },
        'Lm_override': { field: 'l_m_selected_uH', unit: 'uH', autoVal: () => activeData?.LLC?.l_m_selected_uH },
        'f_sw(min)': { field: 'f_sw_min_khz', unit: 'kHz' },
        'Margin_V': { field: 'margin_v_pri', unit: 'x' },
        'Margin': { field: 'margin_v_sec', unit: 'x' },
        'Margin_I': { field: 'margin_i', unit: 'x' },
        'Delta_Vout': { field: 'delta_vout_mv', unit: 'mVpp' },
        'V_start': { field: 'v_blk_start', unit: 'V' },
        'V_BLK_th': { field: 'v_blk_th', unit: 'V' },
        'P_BLK': { field: 'p_blk_sns_mw', unit: 'mW' },
        'V_ocp1': { field: 'v_ocp1', unit: 'V' },
        'C_isns': { field: 'c_isns_pf', unit: 'pF' },
        'T_D': { field: 't_dead_ns', unit: 'ns' },
        'C_zvs': { field: 'c_zvs_pf', unit: 'pF' }
      },
      'fb-llc': {
        'V_in(nom)': { field: 'v_indc_nom', unit: 'V' },
        'V_inDC(max)': { field: 'v_indc_max', unit: 'V' },
        'V_inDC(min)': { field: 'v_indc_min', unit: 'V' },
        'V_holdup': { field: 'v_indc_holdup', unit: 'V' },
        'P_out': { field: 'p_out', unit: 'W' },
        'f_0(target)': { field: 'f_0_target_khz', unit: 'kHz' },
        'Ln': { field: 'l_n', unit: '' },
        'L_n': { field: 'l_n', unit: '' },
        'Qe': { field: 'q_e', unit: '' },
        'Q_e': { field: 'q_e', unit: '' },
        'eta_LLC': { field: 'eff_llc_pct', unit: '%', displayVal: unit !== '%' && rawNum <= 1 ? Number((rawNum * 100).toFixed(1)) : rawNum },
        'K_ovld': { field: 'overload_pct', unit: '%', displayVal: Number(((rawNum - 1) * 100).toFixed(1)) },
        'n': { field: 'n_override', unit: '' },
        'n_override': { field: 'n_override', unit: '', autoVal: () => activeData?.LLC?.n },
        'C_r': { field: 'c_r_selected_uF', unit: 'uF' },
        'Cr_override': { field: 'c_r_selected_uF', unit: 'uF', autoVal: () => activeData?.LLC?.c_r_selected_uF },
        'L_r': { field: 'l_r_selected_uH', unit: 'uH' },
        'Lr_override': { field: 'l_r_selected_uH', unit: 'uH', autoVal: () => activeData?.LLC?.l_r_selected_uH },
        'L_m': { field: 'l_m_selected_uH', unit: 'uH' },
        'Lm_override': { field: 'l_m_selected_uH', unit: 'uH', autoVal: () => activeData?.LLC?.l_m_selected_uH },
        'f_sw(min)': { field: 'f_sw_min_khz', unit: 'kHz' },
        'Margin_V': { field: 'margin_v_pri', unit: 'x' },
        'Margin_sec': { field: 'margin_v_sec', unit: 'x' },
        'Margin': { field: 'margin_v_sec', unit: 'x' },
        'Margin_I': { field: 'margin_i', unit: 'x' },
        'Delta_Vout': { field: 'delta_vout_mv', unit: 'mVpp' },
        'V_start': { field: 'v_blk_start', unit: 'V' },
        'V_BLK_th': { field: 'v_blk_th', unit: 'V' },
        'P_BLK': { field: 'p_blk_sns_mw', unit: 'mW' },
        'V_ocp1': { field: 'v_ocp1', unit: 'V' },
        'C_isns': { field: 'c_isns_pf', unit: 'pF' },
        'T_D': { field: 't_dead_ns', unit: 'ns' },
        'C_zvs': { field: 'c_zvs_pf', unit: 'pF' }
      },
      'fly-buck': {
        'V_out1': { field: 'v_pri', unit: 'V' },
        'V_out2': { field: 'v_sec', unit: 'V' },
        'V_f': { field: 'v_f', unit: 'V' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'I_out1': { field: 'i_pri_out', unit: 'A' },
        'I_out2': { field: 'i_sec_out', unit: 'A' },
        'N2/N1': { field: 'ns_np_override', unit: '' },
        'Override': { field: 'ns_np_override', unit: '', autoVal: () => activeData?.FlyBuck?.ns_np },
        'L_pri': { field: 'l_m_chosen_uH', unit: 'uH' },
        'dI_tran': { field: 'delta_i_tran', unit: 'A' },
        'K_tran': { field: 'k_tran', unit: '' },
        'dV_tran': { field: 'delta_v_tran_mv', unit: 'mV' },
        'dV_out2': { field: 'delta_vsec_mv', unit: 'mVpp' },
        'Delta_Vin': { field: 'delta_vin_mv', unit: 'mVpp' },
        'I_preload': { field: 'i_preload_mA', unit: 'mA' },
        'C_j': { field: 'c_diode_junc_pF', unit: 'pF' },
        'R_snub': { field: 'r_snub_ohm', unit: 'Ohm' },
        'C_snub': { field: 'c_snub_pF', unit: 'pF' },
        'R_zener': { field: 'r_zener_ohm', unit: 'Ohm' },
        'V_ref': { field: 'v_ref_fb', unit: 'V' },
        'R_top': { field: 'r_fb_top_kohm', unit: 'kOhm' },
        'C_out1 ESR': { field: 'esr_pri_mohm', unit: 'mOhm' },
        'Margin': { field: 'margin_v', unit: 'x' },
        'V_inj': { field: 'v_inj_mv', unit: 'mV' }
      },
      'flyback': {
        'V_d': { field: 'v_d', unit: 'V' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'L_pri': { field: 'l_pri_chosen_uH', unit: 'uH' },
        'dV_out': { field: 'delta_vout_mv', unit: 'mVpp' },
        'dV_in': { field: 'delta_vin_mv', unit: 'mVpp' },
        'R_top': { field: 'r_fb_top_kohm', unit: 'kOhm' },
        'R_pu': { field: 'r_pullup_kohm', unit: 'kOhm' },
        'Margin': { field: 'margin_v_fet', unit: 'x' }
      },
      'two-switch-flyback': {
        'V_f': { field: 'v_d', unit: 'V' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'L_pri': { field: 'l_pri_chosen_uH', unit: 'uH' },
        'dV_out': { field: 'delta_vout_mv', unit: 'mVpp' },
        'dV_in': { field: 'delta_vin_mv', unit: 'mVpp' },
        'R_top': { field: 'r_fb_top_kohm', unit: 'kOhm' },
        'Margin': { field: 'margin_v_fet', unit: 'x' }
      },
      'active-clamp-forward': {
        'Margin': { field: 'margin_v_fet', unit: 'x' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'R_top': { field: 'r_top_kohm', unit: 'kOhm' }
      },
      'single-switch-forward': {
        'Margin': { field: 'margin_v_fet', unit: 'x' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'R_top': { field: 'r_top_kohm', unit: 'kOhm' }
      },
      'push-pull': {
        'V_drop': { field: 'v_d_rect', unit: 'V' },
        'Margin': { field: 'margin_v_fet', unit: 'x' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'R_top': { field: 'r_top_kohm', unit: 'kOhm' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'R_ds(on)': { field: 'q_main_rds_mohm', unit: 'mOhm' },
        'C_oss(0)': { field: 'q_main_coss_pF', unit: 'pF' },
        'Q_g': { field: 'q_main_qg_nC', unit: 'nC' },
        'dV_out': { field: 'delta_vout_mv', unit: 'mV' }
      },
      'half-bridge': {
        'V_drop': { field: 'v_d_rect', unit: 'V' },
        'Margin': { field: 'margin_v_fet', unit: 'x' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'R_top': { field: 'r_top_kohm', unit: 'kOhm' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'R_ds(on)': { field: 'q_main_rds_mohm', unit: 'mOhm' },
        'C_oss(0)': { field: 'q_main_coss_pF', unit: 'pF' },
        'Q_g': { field: 'q_main_qg_nC', unit: 'nC' },
        'dV_out': { field: 'delta_vout_mv', unit: 'mV' },
        'dI_step': { field: 'delta_i_step_pct', unit: '%' },
        'C1/C2': { field: 'c_split_chosen_uF', unit: 'uF' }
      },
      'psfb': {
        'Vin(nom)': { field: 'v_in_nom', unit: 'V' },
        'L_sh': { field: 'l_sh_uH', unit: 'uH' },
        'L_p': { field: 'l_mag_uH', unit: 'uH' },
        'L_lk': { field: 'l_lkg_uH', unit: 'uH' },
        'C_w': { field: 'c_xfmr_pF', unit: 'pF' },
        'R_ds(on)': { field: 'q_main_rds_mohm', unit: 'mOhm' },
        'C_oss(0)': { field: 'q_main_coss_pF', unit: 'pF' },
        'Q_g': { field: 'q_main_qg_nC', unit: 'nC' },
        'V_drop': { field: 'v_d_rect', unit: 'V' },
        'Margin': { field: 'margin_v_fet', unit: 'x' },
        'f_sw': { field: 'f_sw_khz', unit: 'kHz' },
        'Np/Ns': { field: 'nps_override', unit: '' },
        'R_top': { field: 'r_top_kohm', unit: 'kOhm' },
        'R_cs': { field: 'r_cs_ohm', unit: 'Ohm' },
        'dV_out': { field: 'delta_vout_mv', unit: 'mV' },
        'dI_step': { field: 'delta_i_step_pct', unit: '%' },
        'dV_os': { field: 'delta_v_os_mv', unit: 'mV' }
      }
    };

    const spec = (BY_CALC[calcId] && BY_CALC[calcId][label]) || COMMON[label];
    if (!spec) return null;
    let displayVal = spec.displayVal !== undefined ? spec.displayVal : rawNum;
    if (!Number.isFinite(displayVal) && typeof spec.autoVal === 'function') {
      const a = Number(spec.autoVal());
      displayVal = Number.isFinite(a) ? Number(a.toFixed(3)) : '';
    }
    if (displayVal === '' || !Number.isFinite(displayVal)) return null;
    const curRaw = getRawFormState()[spec.field];
    const isOverridden = curRaw !== undefined && String(curRaw).trim() !== '' &&
      document.getElementById(spec.field)?.getAttribute('data-considered-override') === '1';
    return {
      label,
      field: spec.field,
      unit: spec.unit !== undefined ? spec.unit : unit,
      val: displayVal,
      scaleIn: spec.scaleIn || (v => v),
      isOverridden
    };
  }

  function getRawFormState() {
    const state = {};
    document.querySelectorAll('#calcFormMount [data-calc-input="1"]').forEach(el => {
      state[el.id] = el.type === 'checkbox' ? Boolean(el.checked) : el.value;
    });
    return state;
  }

  function setRawFormState(state) {
    if (!state) return;
    clearConsideredOverrides();
    Object.keys(state).forEach(id => {
      let el = document.getElementById(id);
      if (!el && state[id] !== '' && state[id] !== null && state[id] !== undefined) {
        setConsideredInputValue(id, state[id]);
        return;
      }
      if (!el) return;
      if (el.type === 'checkbox') el.checked = Boolean(state[id]);
      else el.value = state[id];
    });
    updateConditionalFields();
    updatePreviews();
  }

  function updatePreviews() {
    if (!activeCalc) return;
    const raw = getRawFormState();
    (activeCalc.inputPanels || []).forEach((panel, idx) => {
      if (typeof panel.preview === 'function') {
        const el = document.getElementById(`calcPreview_${idx}`);
        if (el) el.textContent = panel.preview(raw);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // WORKBENCH & CALCULATION
  // ---------------------------------------------------------------------------
  function openCalculator(calcId, skipDraftRestore = false) {
    const calc = suite.get(calcId);
    if (!calc) {
      showHub();
      return;
    }

    activeCalc = calc;
    activeData = null;
    activeViewModel = null;
    activeTabId = null;

    document.getElementById('topbarContext').textContent = calc.shortTitle || calc.title;
    document.getElementById('calcBreadcrumb').textContent = calc.breadcrumb || calc.category;
    document.getElementById('calcTitle').textContent = calc.shortTitle || calc.title;
    const presetBtn = document.getElementById('btnLoadPreset');
    if (presetBtn) presetBtn.textContent = calc.presetLabel || 'Load Reference Preset';
    const emptyDesc = document.getElementById('emptyStateDesc');
    if (emptyDesc) {
      emptyDesc.textContent = calc.emptyDescription || 'Populate the required parameters on the left, or load the reference preset.';
    }

    renderCalculatorForm(calc);
    document.getElementById('empty-state-view').style.display = 'block';
    document.getElementById('results-view').style.display = 'none';
    document.getElementById('draftBanner').style.display = 'none';

    document.getElementById('hub-view').style.display = 'none';
    document.getElementById('calculator-view').style.display = 'block';
    updateSidebarStickyOffset();
    if (window.location.hash !== `#/calculator/${calcId}`) {
      window.location.hash = `#/calculator/${calcId}`;
    }
    window.scrollTo({ top: 0 });
    updateConditionalFields();
    updatePreviews();

    if (!skipDraftRestore) {
      checkAndRestoreDraft();
    }
  }

  function onUserInput(evt) {
    if (activeCalc && typeof activeCalc.onInputChange === 'function' && evt?.target?.id) {
      const patch = activeCalc.onInputChange(evt.target.id, getRawFormState());
      if (patch && typeof patch === 'object') {
        Object.keys(patch).forEach(k => {
          const el = document.getElementById(k);
          if (el) el.value = patch[k];
        });
      }
    }
    updateConditionalFields();
    updatePreviews();
    autoSaveDraft();
    if (!activeCalc) return;
    const payload = activeCalc.buildPayload(getRawFormState());
    if (payload) recalculate();
  }

  function recalculate() {
    if (!activeCalc) return;
    const payload = activeCalc.buildPayload(getRawFormState());
    if (!payload) {
      document.getElementById('empty-state-view').style.display = 'block';
      document.getElementById('results-view').style.display = 'none';
      return;
    }

    try {
      const data = activeCalc.calculate(payload);
      activeData = data;
      activeViewModel = activeCalc.formatViewModel(data);
    } catch (err) {
      activeData = null;
      activeViewModel = null;
      document.getElementById('results-view').style.display = 'none';
      document.getElementById('empty-state-view').style.display = 'block';
      showToast(err.message);
      return;
    }

    document.getElementById('empty-state-view').style.display = 'none';
    document.getElementById('results-view').style.display = 'block';
    renderViewModel(activeViewModel);
  }

  function renderViewModel(vm) {
    const statusLabels = { ok: 'PASS', warning: 'CHECK', danger: 'FAIL' };
    document.getElementById('validation-container').innerHTML = (vm.validation_flags || []).map(f => `
      <div class="status-banner ${esc(f.type)}">
        <span class="status-tag">${statusLabels[f.type] || 'NOTE'}</span>
        <div><strong>${esc(f.title)}:</strong> ${esc(f.message)}</div>
      </div>
    `).join('');

    document.getElementById('metricGrid').innerHTML = (vm.metrics || []).map(m => `
      <div class="kpi-cell">
        <div class="kpi-label">${esc(m.title)}</div>
        <div class="kpi-val">${esc(m.value)} <span class="kpi-unit">${esc(m.unit || '')}</span></div>
        <div class="kpi-sub">${esc(m.subtext || '')}</div>
      </div>
    `).join('');

    const c = vm.chart;
    const chartList = getChartList(c);
    const hasChart = chartList.length > 0;
    const quickGraphBtn = document.getElementById('btnQuickGraphs');
    if (quickGraphBtn) quickGraphBtn.style.display = hasChart ? 'inline-flex' : 'none';

    const baseTabs = (vm.tabs || []).slice();
    const allTabs = baseTabs.map(t => ({
      ...t,
      bodyHtml: `
        <div class="table-responsive">
          <table class="data-table">
            <thead><tr>${t.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${t.rowsHtml}</tbody>
          </table>
        </div>`
    }));

    if (hasChart) {
      allTabs.push({
        id: 'tab-graphs',
        label: `Graphs (${chartList.length})`,
        bodyHtml: `
          <div class="charts-grid-compact${chartList.length === 1 ? ' single-chart' : ''}">
            ${chartList.map((item, idx) => `
              <div class="panel chart-card" role="button" tabindex="0" onclick="openChartModal(${idx})" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openChartModal(${idx});}" title="Tap to enlarge graph">
                <div class="chart-card-head">
                  <div class="chart-card-top">
                    <span class="chart-card-title">${esc(item.title || 'Plot')}</span>
                    <span class="chart-header-right">
                      <span class="chart-action-group">
                        <button type="button" class="chart-dl-btn" onclick="event.stopPropagation(); downloadChart(${idx}, 'png')" title="Download PNG image">PNG</button>
                        <button type="button" class="chart-dl-btn" onclick="event.stopPropagation(); downloadChart(${idx}, 'svg')" title="Download vector SVG">SVG</button>
                      </span>
                      <span class="chart-expand-pill">Enlarge &nearr;</span>
                    </span>
                  </div>
                  ${item.badge ? `<div class="chart-card-meta">${esc(item.badge)}</div>` : ''}
                </div>
                <div class="chart-wrap">
                  <svg id="calcChartSvg_${idx}" width="100%" viewBox="0 0 820 350" style="display: block; max-width: 100%; height: auto;"></svg>
                </div>
                <div id="calcChartLegend_${idx}" class="chart-legend"></div>
              </div>`).join('')}
          </div>`
      });
    }

    const headerEl = document.getElementById('tabsHeader');
    const bodyEl = document.getElementById('tabsBody');
    const prevExpanded = new Set();
    bodyEl.querySelectorAll('.tab-content.active .calc-row.expanded[data-row-idx]').forEach(r => {
      prevExpanded.add(r.getAttribute('data-row-idx'));
    });
    const selectedTabId = allTabs.some(t => t.id === activeTabId) ? activeTabId : (allTabs[0]?.id || null);
    activeTabId = selectedTabId;

    headerEl.innerHTML = allTabs.map(t => `
      <button type="button" class="tab-btn ${t.id === selectedTabId ? 'active' : ''}" data-tab-id="${esc(t.id)}">${esc(t.label)}</button>
    `).join('');

    bodyEl.innerHTML = allTabs.map(t => `
      <div id="${esc(t.id)}" class="tab-content ${t.id === selectedTabId ? 'active' : ''}">${t.bodyHtml}</div>
    `).join('');

    if (hasChart) {
      chartList.forEach((item, idx) => {
        const svgEl = bodyEl.querySelector(`#calcChartSvg_${idx}`);
        const legEl = bodyEl.querySelector(`#calcChartLegend_${idx}`);
        const fn = item.renderer && chart[item.renderer];
        if (fn && svgEl) {
          fn(svgEl, legEl, c);
        }
      });
    }

    headerEl.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTabId = btn.getAttribute('data-tab-id');
        headerEl.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        bodyEl.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(activeTabId)?.classList.add('active');
      });
    });

    function toggleCalcRow(row) {
      if (!row) return;
      const detail = row.nextElementSibling;
      if (!detail || !detail.classList.contains('calc-detail-row')) return;
      const isOpen = detail.style.display !== 'none';
      detail.style.display = isOpen ? 'none' : 'table-row';
      row.classList.toggle('expanded', !isOpen);
      row.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
    }

    bodyEl.querySelectorAll('.calc-row').forEach(row => {
      row.addEventListener('click', () => toggleCalcRow(row));
      row.addEventListener('keydown', evt => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          toggleCalcRow(row);
        }
      });
    });

    if (prevExpanded.size && selectedTabId) {
      prevExpanded.forEach(idx => {
        const r = bodyEl.querySelector(`#${CSS.escape(selectedTabId)} .calc-row[data-row-idx="${idx}"]`);
        if (r) toggleCalcRow(r);
      });
    }

    if (activeCalc) {
      bodyEl.querySelectorAll('.calc-param-pill').forEach(pill => {
        const origText = pill.getAttribute('data-raw-pill') || pill.textContent.trim();
        const binding = resolveParamPillBinding(activeCalc.id, origText);
        if (!binding) return;

        pill.classList.add('editable');
        if (binding.isOverridden) pill.classList.add('overridden');
        pill.setAttribute('tabindex', '0');
        pill.setAttribute('role', 'button');
        pill.setAttribute('title', `Click to edit derated / considered ${binding.label} (updates dependent calculations)`);

        if (binding.isOverridden) {
          const rstBtn = document.createElement('button');
          rstBtn.type = 'button';
          rstBtn.className = 'pill-reset-btn';
          rstBtn.title = 'Revert override to auto';
          rstBtn.textContent = '×';
          rstBtn.addEventListener('click', evt => {
            evt.stopPropagation();
            setConsideredInputValue(binding.field, '');
            updateConditionalFields();
            updatePreviews();
            autoSaveDraft();
            recalculate();
          });
          pill.appendChild(rstBtn);
        }

        const startEdit = evt => {
          evt.stopPropagation();
          if (pill.classList.contains('editing')) return;
          pill.classList.add('editing');
          pill.innerHTML = '';

          const lbl = document.createElement('span');
          lbl.className = 'pill-edit-label';
          lbl.textContent = `${binding.label} =`;

          const inp = document.createElement('input');
          inp.type = 'number';
          inp.step = 'any';
          inp.className = 'pill-inline-input';
          inp.value = String(binding.val);

          const unitEl = document.createElement('span');
          unitEl.className = 'pill-edit-unit';
          unitEl.textContent = binding.unit;

          pill.appendChild(lbl);
          pill.appendChild(inp);
          if (binding.unit) pill.appendChild(unitEl);
          inp.focus();
          inp.select();

          let done = false;
          const finish = commit => {
            if (done) return;
            done = true;
            if (!commit) {
              recalculate();
              return;
            }
            const rawStr = inp.value.trim();
            if (rawStr === '') {
              setConsideredInputValue(binding.field, '');
            } else {
              const numVal = Number(rawStr);
              if (!Number.isFinite(numVal) || numVal <= 0) {
                showToast(`Enter a positive value for ${binding.label} or clear to revert`);
                recalculate();
                return;
              }
              setConsideredInputValue(binding.field, String(binding.scaleIn(numVal)));
            }
            if (typeof activeCalc.onInputChange === 'function') {
              const patch = activeCalc.onInputChange(binding.field, getRawFormState());
              if (patch && typeof patch === 'object') {
                Object.keys(patch).forEach(k => setConsideredInputValue(k, patch[k]));
              }
            }
            updateConditionalFields();
            updatePreviews();
            autoSaveDraft();
            recalculate();
          };

          inp.addEventListener('click', e => e.stopPropagation());
          inp.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finish(false);
            }
          });
          inp.addEventListener('blur', () => finish(true));
        };

        pill.addEventListener('click', startEdit);
        pill.addEventListener('keydown', evt => {
          if (evt.key === 'Enter' || evt.key === ' ') {
            evt.preventDefault();
            startEdit(evt);
          }
        });
      });
    }

    document.getElementById('btnExportCSV').style.display = vm.bom && vm.bom.length ? 'inline-flex' : 'none';
  }

  function clearAllInputs() {
    if (!activeCalc) return;
    document.getElementById('calcForm').reset();
    clearConsideredOverrides();
    activeData = null;
    activeViewModel = null;
    activeTabId = null;
    document.getElementById('empty-state-view').style.display = 'block';
    document.getElementById('results-view').style.display = 'none';
    document.getElementById('draftBanner').style.display = 'none';
    storage.clearDraft(activeCalc.id);
    updateConditionalFields();
    updatePreviews();
    showToast('Inputs reset');
  }

  function loadExampleData() {
    if (!activeCalc || !activeCalc.exampleValues) return;
    const currentRaw = getRawFormState();
    const values = typeof activeCalc.getPresetValues === 'function'
      ? activeCalc.getPresetValues(currentRaw)
      : activeCalc.exampleValues;
    document.getElementById('calcForm').reset();
    setRawFormState(values);
    autoSaveDraft();
    recalculate();
  }

  // ---------------------------------------------------------------------------
  // EXPORTS
  // ---------------------------------------------------------------------------
  function toggleExportMenu(evt) {
    evt.stopPropagation();
    closeAccountMenu();
    document.getElementById('exportDropdown')?.classList.toggle('open');
  }

  function closeExportMenu() {
    document.getElementById('exportDropdown')?.classList.remove('open');
  }

  function runExport(format) {
    closeExportMenu();
    if (format === 'docx') exportWordDoc();
    else if (format === 'report_csv') exportFullReportCSV();
    else if (format === 'bom_csv') exportCSV();
  }

  function exportFullReportCSV() {
    if (!activeViewModel?.report) {
      showToast('Run a calculation first before exporting');
      return;
    }
    const csv = exporters.generateFullReportCSV(activeViewModel.report);
    const fname = `${activeViewModel.report.filePrefix || 'Design_Report'}_${new Date().toISOString().slice(0, 10)}.csv`;
    exporters.downloadCSV(csv, fname);
    showToast('Exported report CSV');
  }

  async function exportWordDoc() {
    if (!activeViewModel?.report) {
      showToast('Run a calculation first before exporting');
      return;
    }
    showToast('Rendering graphs for Word report...');
    const chartImages = await renderAllChartsToPngArray(activeViewModel);
    const blob = exporters.generateWordDocxBlob(activeViewModel.report, '', '', chartImages);
    const fname = `${activeViewModel.report.filePrefix || 'Design_Report'}_${new Date().toISOString().slice(0, 10)}.docx`;
    exporters.downloadBlob(blob, fname);
    showToast(chartImages.length ? `Exported Word report (.docx) with ${chartImages.length} graphs` : 'Exported Word report (.docx)');
  }

  function exportCSV() {
    if (!activeViewModel?.bom) return;
    const csv = exporters.generateBomCSV(activeViewModel.bom);
    exporters.downloadCSV(csv, `${activeCalc.id}_BOM_${new Date().toISOString().slice(0, 10)}.csv`);
    showToast('Exported BOM CSV');
  }

  // ---------------------------------------------------------------------------
  // AUTHENTICATION & UNIFIED ACCOUNT SETTINGS
  // ---------------------------------------------------------------------------
  function updatePwMeter(inputId, meterId) {
    const meterEl = document.getElementById(meterId);
    if (!meterEl) return;
    const pw = document.getElementById(inputId)?.value || '';
    if (!pw) {
      meterEl.textContent = '';
      meterEl.className = 'pw-meter';
      return;
    }
    const classes = [
      /[a-z]/.test(pw),
      /[A-Z]/.test(pw),
      /[0-9]/.test(pw),
      /[^a-zA-Z0-9]/.test(pw)
    ].filter(Boolean).length;

    if (pw.length < 8 || classes < 3) {
      meterEl.textContent = 'Strength: Weak (need 8+ chars and 3+ of upper, lower, digit, symbol)';
      meterEl.className = 'pw-meter weak';
    } else if (pw.length >= 12 && classes === 4) {
      meterEl.textContent = 'Strength: Strong';
      meterEl.className = 'pw-meter strong';
    } else {
      meterEl.textContent = 'Strength: Fair (meets policy)';
      meterEl.className = 'pw-meter fair';
    }
  }

  function updateAuthUI() {
    const auth = storage.getAuthState();
    const signInBtn = document.getElementById('btnSignInTopbar');
    const menuWrap = document.getElementById('accountMenuWrap');
    const clearBtn = document.getElementById('btnClearAllHistory');
    const saveHint = document.getElementById('saveModalHint');
    const historyTitle = document.getElementById('historyModalTitle');
    const scopeTabs = document.getElementById('historyScopeTabs');

    if (!auth.serverMode) {
      signInBtn.style.display = 'none';
      menuWrap.style.display = 'none';
      clearBtn.style.display = 'inline-flex';
      scopeTabs.style.display = 'none';
      historyTitle.textContent = 'Saved Designs (Local)';
      saveHint.textContent = 'Stored locally in browser storage.';
      return;
    }

    clearBtn.style.display = 'none';
    historyTitle.textContent = 'Shared Team Designs';

    if (auth.user) {
      signInBtn.style.display = 'none';
      menuWrap.style.display = 'block';
      document.getElementById('accountMenuLabel').textContent = auth.user.name;
      document.getElementById('ddUserName').textContent = auth.user.name;
      document.getElementById('ddUserMeta').textContent = `${auth.user.email} · ${auth.user.role}`;
      document.getElementById('ddTeamItem').style.display = auth.user.role === 'admin' ? 'block' : 'none';
      scopeTabs.style.display = 'inline-flex';
      saveHint.textContent = `Saved to shared company SQLite repository as ${auth.user.name}.`;
    } else {
      menuWrap.style.display = 'none';
      document.getElementById('accountDropdown').classList.remove('open');
      signInBtn.style.display = 'inline-flex';
      signInBtn.textContent = auth.needsSetup ? 'Setup Admin' : 'Sign In';
      scopeTabs.style.display = 'none';
      saveHint.textContent = 'Sign in required to save to the shared company repository.';
    }
  }

  function toggleAccountMenu(evt) {
    evt.stopPropagation();
    closeExportMenu();
    document.getElementById('accountDropdown').classList.toggle('open');
  }

  function closeAccountMenu() {
    document.getElementById('accountDropdown')?.classList.remove('open');
  }

  function logoutFromMenu() {
    closeAccountMenu();
    storage.logout().then(() => {
      updateAuthUI();
      updateHistoryBadges();
      showToast('Signed out');
    });
  }

  function requireAuthThen(callback) {
    const auth = storage.getAuthState();
    if (!auth.serverMode || auth.user) {
      callback();
      return;
    }
    pendingAuthCallback = callback;
    openAuthModal();
  }

  function configureAuthModal(mode, prefillToken = '') {
    authModalMode = mode;
    document.getElementById('authErrorBox').style.display = 'none';
    document.getElementById('authForm').reset();
    document.getElementById('authInviteInfo').style.display = 'none';

    const inviteField = document.getElementById('authInviteField');
    const nameField = document.getElementById('authNameField');
    const emailField = document.getElementById('authEmailField');
    const confirmField = document.getElementById('authConfirmField');
    const switchRow = document.getElementById('authModeSwitchRow');
    const pwMeter = document.getElementById('authPwMeter');
    pwMeter.textContent = '';

    if (mode === 'setup') {
      document.getElementById('authModalTitle').textContent = 'Create Initial Admin Account';
      document.getElementById('authSubtitle').textContent = 'First-time setup: create the team admin account. Afterward you can issue private invite links for your engineers.';
      document.getElementById('authPasswordLabel').textContent = 'Private Password';
      document.getElementById('authSubmitBtn').textContent = 'Create Admin & Sign In';
      inviteField.style.display = 'none';
      nameField.style.display = 'block';
      emailField.style.display = 'block';
      confirmField.style.display = 'block';
      pwMeter.style.display = 'block';
      switchRow.style.display = 'none';
      document.getElementById('authName').required = true;
      document.getElementById('authEmail').required = true;
      document.getElementById('authPasswordConfirm').required = true;
    } else if (mode === 'invite') {
      document.getElementById('authModalTitle').textContent = 'Activate Account / Set Private Password';
      document.getElementById('authSubtitle').textContent = 'Choose your own private password. No one else (including Admin) can see or access it.';
      document.getElementById('authPasswordLabel').textContent = 'Choose Private Password';
      document.getElementById('authSubmitBtn').textContent = 'Set Password & Sign In';
      inviteField.style.display = 'block';
      nameField.style.display = 'none';
      emailField.style.display = 'none';
      confirmField.style.display = 'block';
      pwMeter.style.display = 'block';
      switchRow.style.display = 'block';
      document.getElementById('authModeSwitchBtn').textContent = 'Back to Sign In';
      document.getElementById('authName').required = false;
      document.getElementById('authEmail').required = false;
      document.getElementById('authPasswordConfirm').required = true;
      if (prefillToken) {
        document.getElementById('authInviteToken').value = prefillToken;
        onInviteTokenInput(prefillToken);
      }
    } else {
      document.getElementById('authModalTitle').textContent = 'Sign In to Team Repository';
      document.getElementById('authSubtitle').textContent = 'Sign in with your email and private password to view and save designs.';
      document.getElementById('authPasswordLabel').textContent = 'Password';
      document.getElementById('authSubmitBtn').textContent = 'Sign In';
      inviteField.style.display = 'none';
      nameField.style.display = 'none';
      emailField.style.display = 'block';
      confirmField.style.display = 'none';
      pwMeter.style.display = 'none';
      switchRow.style.display = 'block';
      document.getElementById('authModeSwitchBtn').textContent = 'Have an invite or password-reset code? Activate account ->';
      document.getElementById('authName').required = false;
      document.getElementById('authEmail').required = true;
      document.getElementById('authPasswordConfirm').required = false;
    }
  }

  function toggleAuthInviteMode() {
    configureAuthModal(authModalMode === 'invite' ? 'login' : 'invite');
  }

  async function onInviteTokenInput(token) {
    const infoEl = document.getElementById('authInviteInfo');
    const clean = String(token || '').trim();
    if (clean.length < 10) {
      infoEl.style.display = 'none';
      return;
    }
    try {
      const inv = await storage.inspectInvite(clean);
      infoEl.textContent = `${inv.kind === 'reset' ? 'Password reset' : 'Account invite'} for ${inv.name} (${inv.email}) [${inv.role}]`;
      infoEl.style.display = 'block';
    } catch (e) {
      infoEl.textContent = 'Invite code not found or expired.';
      infoEl.style.display = 'block';
    }
  }

  function openAuthModal(modeOverride = null, token = '') {
    const auth = storage.getAuthState();
    const mode = modeOverride || (auth.needsSetup ? 'setup' : 'login');
    configureAuthModal(mode, token);
    document.getElementById('authModalOverlay').classList.add('active');
    if (mode === 'setup') document.getElementById('authName').focus();
    else if (mode === 'invite') document.getElementById(token ? 'authPassword' : 'authInviteToken').focus();
    else document.getElementById('authEmail').focus();
  }

  function closeAuthModal() {
    document.getElementById('authModalOverlay').classList.remove('active');
    pendingAuthCallback = null;
  }

  async function submitAuthForm() {
    const errBox = document.getElementById('authErrorBox');
    errBox.style.display = 'none';

    const name = document.getElementById('authName').value.trim();
    const email = document.getElementById('authEmail').value.trim();
    const password = document.getElementById('authPassword').value;
    const confirmPw = document.getElementById('authPasswordConfirm').value;

    try {
      if (authModalMode === 'setup') {
        if (password !== confirmPw) throw new Error('Passwords do not match.');
        await storage.setupAdmin({ name, email, password });
      } else if (authModalMode === 'invite') {
        const token = document.getElementById('authInviteToken').value.trim();
        if (!token) throw new Error('Please paste your invite or reset code.');
        if (password !== confirmPw) throw new Error('Passwords do not match.');
        await storage.acceptInvite({ token, password });
        if (window.location.hash.includes('invite/') || window.location.hash.includes('reset/')) {
          window.location.hash = '#/';
        }
      } else {
        await storage.login({ email, password });
      }
      updateAuthUI();
      updateHistoryBadges();
      const cb = pendingAuthCallback;
      pendingAuthCallback = null;
      document.getElementById('authModalOverlay').classList.remove('active');
      showToast(`Signed in as ${storage.getAuthState().user.name}`);
      if (cb) cb();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    }
  }

  // Unified Account Settings Modal
  async function openAccountModal(tab = 'security') {
    closeAccountMenu();
    const auth = storage.getAuthState();
    if (!auth.user) return;

    document.getElementById('accountRoleBadge').textContent = auth.user.role;
    document.getElementById('accProfileName').textContent = auth.user.name;
    document.getElementById('accProfileEmail').textContent = auth.user.email;
    document.getElementById('accProfileRole').textContent = auth.user.role.toUpperCase();
    document.getElementById('accTeamTabBtn').style.display = auth.user.role === 'admin' ? 'inline-block' : 'none';

    document.getElementById('changePwErrorBox').style.display = 'none';
    document.getElementById('changePwForm').reset();
    document.getElementById('cpPwMeter').textContent = '';
    document.getElementById('teamErrorBox').style.display = 'none';
    document.getElementById('generatedInviteBox').style.display = 'none';

    document.getElementById('accountModalOverlay').classList.add('active');
    await switchAccountTab(tab);
  }

  function closeAccountModal() {
    document.getElementById('accountModalOverlay').classList.remove('active');
  }

  async function switchAccountTab(tab) {
    document.querySelectorAll('#accountModalTabs .modal-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-acc-tab') === tab);
    });
    ['security', 'sessions', 'team'].forEach(id => {
      const el = document.getElementById(`accTab_${id}`);
      if (el) el.style.display = id === tab ? 'block' : 'none';
    });
    if (tab === 'sessions') await refreshSessionsList();
    if (tab === 'team') await refreshTeamUsers();
  }

  async function submitChangePassword() {
    const errBox = document.getElementById('changePwErrorBox');
    errBox.style.display = 'none';
    const currentPassword = document.getElementById('cpCurrent').value;
    const newPassword = document.getElementById('cpNew').value;
    const confirmPw = document.getElementById('cpConfirm').value;
    try {
      if (newPassword !== confirmPw) throw new Error('New passwords do not match.');
      await storage.changeOwnPassword({ currentPassword, newPassword });
      document.getElementById('changePwForm').reset();
      document.getElementById('cpPwMeter').textContent = '';
      showToast('Password updated & other sessions signed out');
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    }
  }

  async function refreshSessionsList() {
    const tbody = document.getElementById('sessionsTbody');
    try {
      const sessions = await storage.listSessions();
      tbody.innerHTML = sessions.map(s => `
        <tr>
          <td>${esc(s.userAgent.slice(0, 48))}</td>
          <td class="mono">${esc(s.ipAddr)}</td>
          <td class="mono">${esc(new Date(s.createdAt).toLocaleString())}</td>
          <td>${s.isCurrent ? '<span class="author-badge">Current</span>' : '<span class="stage-tag">Active</span>'}</td>
        </tr>
      `).join('');
    } catch (e) {
      tbody.innerHTML = '<tr><td colspan="4" class="muted">Failed to load sessions.</td></tr>';
    }
  }

  async function revokeOtherSessions() {
    try {
      const res = await storage.revokeOtherSessions();
      await refreshSessionsList();
      showToast(`Signed out ${res.revoked || 0} other session(s)`);
    } catch (err) {
      showToast(err.message);
    }
  }

  function showGeneratedInvite(invite) {
    const base = `${window.location.origin}${window.location.pathname}`;
    const route = invite.kind === 'reset' ? 'reset' : 'invite';
    const fullLink = `${base}#/${route}/${invite.token}`;
    document.getElementById('generatedInviteLabel').textContent =
      invite.kind === 'reset'
        ? `One-Time Password Reset Link for ${invite.name}`
        : `One-Time Invite Link for ${invite.name} (${invite.email})`;
    document.getElementById('generatedInviteLink').value = fullLink;
    document.getElementById('generatedInviteCode').textContent = invite.token;
    document.getElementById('generatedInviteBox').style.display = 'block';
  }

  async function copyGeneratedInvite() {
    const val = document.getElementById('generatedInviteLink').value;
    try {
      await navigator.clipboard.writeText(val);
      showToast('Invite link copied');
    } catch (e) {
      document.getElementById('generatedInviteLink').select();
      document.execCommand('copy');
      showToast('Invite link copied');
    }
  }

  async function refreshTeamUsers() {
    const tbody = document.getElementById('teamUsersTbody');
    const invitesBody = document.getElementById('pendingInvitesTbody');
    const invitesWrap = document.getElementById('pendingInvitesWrap');
    const auth = storage.getAuthState();
    try {
      const data = await storage.listTeam();
      const users = data.users || [];
      const invites = data.invites || [];

      if (invites.length > 0) {
        invitesWrap.style.display = 'block';
        invitesBody.innerHTML = invites.map(inv => `
          <tr>
            <td><span class="stage-tag">${esc(inv.kind)}</span></td>
            <td>${esc(inv.name)}</td>
            <td class="mono">${esc(inv.email)}</td>
            <td><span class="stage-tag">${esc(inv.role)}</span></td>
            <td><button type="button" class="btn btn-xs btn-danger-outline" onclick="revokeTeamInvite('${esc(inv.tokenHash)}')">Revoke</button></td>
          </tr>
        `).join('');
      } else {
        invitesWrap.style.display = 'none';
      }

      tbody.innerHTML = users.map(u => {
        const isSelf = auth.user && auth.user.id === u.id;
        return `
          <tr>
            <td><strong>${esc(u.name)}</strong>${isSelf ? ' <span class="muted">(you)</span>' : ''}</td>
            <td class="mono">${esc(u.email)}</td>
            <td><span class="stage-tag">${esc(u.role)}</span></td>
            <td>
              <div style="display:flex; gap:6px;">
                <button type="button" class="btn btn-xs" onclick="issuePasswordReset('${esc(u.id)}')">Reset Link</button>
                ${!isSelf ? `<button type="button" class="btn btn-xs btn-danger-outline" data-user-id="${esc(u.id)}" data-user-name="${esc(u.name)}" onclick="deleteTeamUser(this.dataset.userId, this.dataset.userName)">Remove</button>` : ''}
              </div>
            </td>
          </tr>`;
      }).join('');
    } catch (err) {
      const box = document.getElementById('teamErrorBox');
      box.textContent = err.message;
      box.style.display = 'block';
    }
  }

  async function createTeamInvite() {
    const box = document.getElementById('teamErrorBox');
    box.style.display = 'none';
    try {
      const invite = await storage.createInvite({
        name: document.getElementById('newUserName').value.trim(),
        email: document.getElementById('newUserEmail').value.trim(),
        role: document.getElementById('newUserRole').value
      });
      document.getElementById('addUserForm').reset();
      showGeneratedInvite(invite);
      await refreshTeamUsers();
      showToast('Invite link generated');
    } catch (err) {
      box.textContent = err.message;
      box.style.display = 'block';
    }
  }

  async function revokeTeamInvite(tokenHash) {
    try {
      await storage.revokeInvite(tokenHash);
      await refreshTeamUsers();
      showToast('Invite revoked');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function issuePasswordReset(userId) {
    const box = document.getElementById('teamErrorBox');
    box.style.display = 'none';
    try {
      const invite = await storage.createResetInvite(userId);
      showGeneratedInvite(invite);
      await refreshTeamUsers();
      showToast('One-time password reset link generated');
    } catch (err) {
      box.textContent = err.message;
      box.style.display = 'block';
    }
  }

  async function deleteTeamUser(userId, name) {
    if (!confirm(`Remove account for ${name}? Their saved designs will also be deleted.`)) return;
    try {
      await storage.deleteUser(userId);
      await refreshTeamUsers();
      await storage.refreshDesigns();
      updateHistoryBadges();
      showToast(`Removed ${name}`);
    } catch (err) {
      alert(err.message);
    }
  }

  // ---------------------------------------------------------------------------
  // SAVED HISTORY & DRAFTS
  // ---------------------------------------------------------------------------
  function updateHistoryBadges() {
    const count = storage.getCachedDesigns().length;
    const badge = document.getElementById('historyBadge');
    const hubBadge = document.getElementById('hubHistoryBadge');
    const modalBadge = document.getElementById('historyModalCountBadge');
    if (badge) badge.textContent = count;
    if (hubBadge) hubBadge.textContent = count;
    if (modalBadge) modalBadge.textContent = `${count} Saved`;
  }

  function openSaveModal() {
    if (!activeCalc) return;
    const state = getRawFormState();
    const payload = activeCalc.buildPayload(state);
    if (!payload) {
      showToast('Enter required parameters before saving');
      return;
    }
    requireAuthThen(() => {
      const baseName = typeof activeCalc.defaultSaveName === 'function' ? activeCalc.defaultSaveName(state) : activeCalc.title;
      document.getElementById('saveDesignName').value = baseName;
      document.getElementById('saveDesignNotes').value = '';
      document.getElementById('saveModalOverlay').classList.add('active');
      document.getElementById('saveDesignName').focus();
    });
  }

  function closeSaveModal() {
    document.getElementById('saveModalOverlay').classList.remove('active');
  }

  async function confirmSaveDesign() {
    if (!activeCalc) return;
    const name = document.getElementById('saveDesignName').value.trim() || 'Untitled Design';
    const notes = document.getElementById('saveDesignNotes').value.trim();
    const state = getRawFormState();
    const summary = typeof activeCalc.summarizeDesign === 'function'
      ? activeCalc.summarizeDesign(state, activeData)
      : {};

    try {
      await storage.saveDesign({
        calcId: activeCalc.id,
        calcTitle: activeCalc.shortTitle || activeCalc.title,
        name,
        notes,
        state,
        summary
      });
      updateHistoryBadges();
      closeSaveModal();
      showToast(`Saved "${name}"`);
    } catch (err) {
      showToast(err.message);
    }
  }

  function openHistoryModal() {
    requireAuthThen(async () => {
      try {
        await storage.refreshDesigns();
      } catch (e) {}
      updateHistoryBadges();
      renderHistoryList(document.getElementById('historySearchInput')?.value || '');
      document.getElementById('historyModalOverlay').classList.add('active');
    });
  }

  function closeHistoryModal() {
    document.getElementById('historyModalOverlay').classList.remove('active');
  }

  function setHistoryScope(scope) {
    historyScope = scope;
    document.querySelectorAll('#historyScopeTabs .scope-btn').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-scope') === scope);
    });
    renderHistoryList(document.getElementById('historySearchInput')?.value || '');
  }

  function getEntryChips(item) {
    if (Array.isArray(item.summary?.chips)) return item.summary.chips;
    const chips = [];
    if (item.summary?.v_out) chips.push({ label: `Vout: ${item.summary.v_out} V` });
    if (item.summary?.p_out) chips.push({ label: `Pout: ${item.summary.p_out} W` });
    return chips;
  }

  function renderHistoryList(filterQuery = '') {
    const container = document.getElementById('historyListContainer');
    const auth = storage.getAuthState();
    let list = storage.getCachedDesigns();

    if (auth.serverMode && auth.user && historyScope === 'mine') {
      list = list.filter(item => item.authorId === auth.user.id);
    }

    const q = filterQuery.toLowerCase().trim();
    if (q) {
      list = list.filter(item => {
        const hay = `${item.name || ''} ${item.notes || ''} ${item.authorName || ''} ${item.calcTitle || ''} ${item.calcId || ''} ${item.summary?.v_out || ''} ${item.summary?.p_out || ''}`.toLowerCase();
        return hay.includes(q);
      });
    }

    if (list.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="padding: 28px 16px;">
          <h3>No Saved Designs</h3>
          <p>${q ? 'No saved designs matched your filter.' : 'Save a design snapshot from any calculator to share it with your team.'}</p>
        </div>`;
      return;
    }

    container.innerHTML = list.map(item => {
      const calcObj = suite.get(item.calcId);
      const calcLabel = item.calcTitle || calcObj?.shortTitle || item.calcId;
      const chipsHtml = getEntryChips(item).map(ch =>
        `<span class="history-chip">${esc(ch.label)}</span>`
      ).join('');

      const canDelete = !auth.serverMode || (auth.user && (auth.user.role === 'admin' || auth.user.id === item.authorId));
      const authorHtml = item.authorName ? `<span class="author-badge">by ${esc(item.authorName)}</span>` : '';

      return `
        <div class="history-item" id="item_${esc(item.id)}">
          <div class="history-item-top">
            <div>
              <div class="history-item-title">${esc(item.name)} ${authorHtml}</div>
              <div class="history-item-calc">${esc(calcLabel)}</div>
              ${item.notes ? `<div class="history-item-notes">${esc(item.notes)}</div>` : ''}
            </div>
            <span class="history-item-date">${esc(item.dateStr)}</span>
          </div>
          <div class="history-item-chips">${chipsHtml}</div>
          <div class="history-item-actions">
            <button type="button" class="btn btn-primary btn-xs" onclick="loadSavedDesign('${esc(item.id)}')">Load</button>
            <button type="button" class="btn btn-xs" onclick="exportSingleDesignCSV('${esc(item.id)}')">CSV</button>
            <button type="button" class="btn btn-xs" onclick="exportSingleDesignWord('${esc(item.id)}')">Word</button>
            <button type="button" class="btn btn-xs" onclick="exportSingleDesign('${esc(item.id)}')">JSON</button>
            ${canDelete ? `<button type="button" class="btn btn-xs btn-danger-outline" onclick="deleteSavedDesign('${esc(item.id)}')">Delete</button>` : ''}
          </div>
        </div>`;
    }).join('');
  }

  function resolveHistoryTarget(item) {
    if (suite.get(item.calcId)) return { calcId: item.calcId, state: item.state || {} };
    if (item.calcId === 'pfc-llc' || !item.calcId) {
      const s = item.state || {};
      const normalized = {
        ...s,
        v_indc_nom: s.v_indc_nom || s.v_blk_nom || '390',
        v_indc_holdup: s.v_indc_holdup || s.v_blk_min_holdup || '300',
        v_indc_min: s.v_indc_min || '310',
        v_indc_max: s.v_indc_max || '410'
      };
      const targetId = s.v_out ? 'hb-llc' : 'boost-pfc';
      return { calcId: targetId, state: normalized };
    }
    return null;
  }

  function computeReportForHistoryItem(item) {
    const resolved = resolveHistoryTarget(item);
    if (!resolved) return null;
    const calc = suite.get(resolved.calcId);
    if (!calc) return null;
    try {
      const payload = calc.buildPayload(resolved.state);
      if (!payload) return null;
      const data = calc.calculate(payload);
      return { calc, data, vm: calc.formatViewModel(data) };
    } catch (err) {
      showToast(err.message || 'Unable to compute report for saved design');
      return null;
    }
  }

  function loadSavedDesign(id) {
    const item = storage.getCachedDesigns().find(x => x.id === id);
    if (!item) return;
    let targetId = item.calcId;
    let stateToLoad = item.state || {};
    if (item.calcId === 'pfc-llc' && !suite.get('pfc-llc')) {
      const loadLlc = confirm('This legacy combined snapshot can be opened in either separated calculator.\nClick OK to load Half-Bridge LLC, or Cancel to load CCM Boost PFC.');
      targetId = loadLlc ? 'hb-llc' : 'boost-pfc';
      stateToLoad = resolveHistoryTarget({ ...item, state: stateToLoad }).state;
    }
    openCalculator(targetId, true);
    setRawFormState(stateToLoad);
    closeHistoryModal();
    recalculate();
    showToast(`Loaded "${item.name}"`);
  }

  async function deleteSavedDesign(id) {
    if (!confirm('Delete this saved design?')) return;
    try {
      await storage.deleteDesign(id);
      updateHistoryBadges();
      renderHistoryList(document.getElementById('historySearchInput')?.value || '');
      showToast('Design deleted');
    } catch (err) {
      showToast(err.message);
    }
  }

  function clearAllHistory() {
    const list = storage.getCachedDesigns();
    if (list.length === 0) return;
    if (!confirm(`Delete all ${list.length} local saved designs?`)) return;
    storage.clearLocalDesigns();
    updateHistoryBadges();
    renderHistoryList();
    showToast('History cleared');
  }

  function exportSingleDesignCSV(id) {
    const item = storage.getCachedDesigns().find(x => x.id === id);
    if (!item) return;
    const res = computeReportForHistoryItem(item);
    if (!res) return;
    const safeName = (item.name || 'Power_Supply_Report').replace(/[^a-zA-Z0-9_\-]/g, '_');
    exporters.downloadCSV(exporters.generateFullReportCSV(res.vm.report), `${safeName}.csv`);
  }

  async function exportSingleDesignWord(id) {
    const item = storage.getCachedDesigns().find(x => x.id === id);
    if (!item) return;
    const res = computeReportForHistoryItem(item);
    if (!res) return;
    const safeName = (item.name || 'Power_Supply_Report').replace(/[^a-zA-Z0-9_\-]/g, '_');
    const chartImages = await renderAllChartsToPngArray(res.vm);
    exporters.downloadBlob(exporters.generateWordDocxBlob(res.vm.report, item.name, item.notes, chartImages), `${safeName}.docx`);
  }

  function exportSingleDesign(id) {
    const item = storage.getCachedDesigns().find(x => x.id === id);
    if (!item) return;
    const safeName = (item.name || 'design').replace(/[^a-zA-Z0-9_\-]/g, '_');
    exporters.downloadBlob(new Blob([JSON.stringify(item, null, 2)], { type: 'application/json' }), `${safeName}.json`);
  }

  function exportAllHistoryCSV() {
    const list = storage.getCachedDesigns();
    if (list.length === 0) return;
    const rows = [['Calculator', 'Project Name', 'Author', 'Date Saved', 'Notes', 'Summary']];
    list.forEach(item => {
      const chipsText = getEntryChips(item).map(c => c.label).join(' | ');
      rows.push([
        item.calcTitle || item.calcId,
        item.name || 'Untitled',
        item.authorName || '',
        item.dateStr || '',
        item.notes || '',
        chipsText
      ]);
    });
    exporters.downloadCSV(exporters.toCsv(rows), `Saved_Designs_${new Date().toISOString().slice(0, 10)}.csv`);
  }

  function exportAllHistory() {
    const list = storage.getCachedDesigns();
    if (list.length === 0) return;
    exporters.downloadBlob(
      new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' }),
      `power_calculator_backup_${new Date().toISOString().slice(0, 10)}.json`
    );
  }

  function triggerImportHistory() {
    document.getElementById('historyFileInput').click();
  }

  function handleImportFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function (e) {
      try {
        const data = JSON.parse(e.target.result);
        const items = Array.isArray(data) ? data : [data];
        let importedCount = 0;
        for (const item of items) {
          if (item && item.state) {
            await storage.saveDesign({
              calcId: item.calcId || 'boost-pfc',
              calcTitle: item.calcTitle || 'CCM Boost PFC Converter',
              name: item.name || 'Imported Design',
              notes: item.notes || '',
              state: item.state,
              summary: item.summary || {}
            });
            importedCount++;
          }
        }
        updateHistoryBadges();
        renderHistoryList(document.getElementById('historySearchInput')?.value || '');
        showToast(`Imported ${importedCount} design(s)`);
      } catch (err) {
        showToast('Invalid JSON backup file');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  }

  function autoSaveDraft() {
    if (!activeCalc) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      storage.saveDraft(activeCalc.id, getRawFormState());
    }, 350);
  }

  function checkAndRestoreDraft() {
    if (!activeCalc) return;
    const state = storage.getDraft(activeCalc.id);
    if (!state) return;
    const payload = activeCalc.buildPayload(state);
    if (!payload) return;
    setRawFormState(state);
    const banner = document.getElementById('draftBanner');
    const summary = document.getElementById('draftSummary');
    if (banner && summary) {
      summary.textContent = typeof activeCalc.draftSummaryText === 'function'
        ? activeCalc.draftSummaryText(state)
        : 'Restored session';
      banner.style.display = 'flex';
    }
    recalculate();
  }

  function dismissDraft() {
    document.getElementById('draftBanner').style.display = 'none';
    if (activeCalc) storage.clearDraft(activeCalc.id);
  }

  function showToast(message) {
    const toast = document.getElementById('toastPopup');
    if (!toast) return;
    toast.textContent = message;
    toast.className = 'toast-popup show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  }

  function handleRoute() {
    const hash = window.location.hash || '';
    const inviteMatch = hash.match(/#\/?(?:invite|reset)\/([^/?#]+)/);
    if (inviteMatch && storage.getAuthState().serverMode) {
      showHub();
      openAuthModal('invite', decodeURIComponent(inviteMatch[1]));
      return;
    }
    const calcMatch = hash.match(/#\/?calculator\/([a-zA-Z0-9_-]+)/);
    if (calcMatch && suite.get(calcMatch[1])) {
      openCalculator(calcMatch[1]);
    } else {
      showHub();
    }
  }

  function getChartList(cfg) {
    if (!cfg) return [];
    if (Array.isArray(cfg.charts) && cfg.charts.length > 0) {
      return cfg.charts.filter(item => item && item.renderer && chart[item.renderer]);
    }
    if (cfg.kind === 'pfc' && cfg.stressCurve?.length) {
      const list = [{
        key: 'stress',
        tabLabel: cfg.primaryTabLabel || 'Stress vs. AC Line',
        title: cfg.title || 'Primary Plot',
        badge: cfg.badge || '',
        renderer: 'renderPfcStressChart'
      }];
      if (cfg.holdupCurve?.length) {
        list.push({
          key: 'holdup',
          tabLabel: cfg.secondaryTabLabel || 'Hold-Up vs. C_out',
          title: cfg.peakTitle || 'Secondary Plot',
          badge: cfg.peakBadge || '',
          renderer: 'renderPfcHoldupChart'
        });
      }
      return list;
    }
    if (cfg.kind === 'fly-buck' && cfg.stressCurve?.length) {
      const list = [{
        key: 'stress',
        tabLabel: cfg.primaryTabLabel || 'Stress vs. Vin',
        title: cfg.title || 'Primary Plot',
        badge: cfg.badge || '',
        renderer: 'renderFlyBuckStressChart'
      }];
      if (cfg.waveformOp) {
        list.push({
          key: 'waveforms',
          tabLabel: cfg.secondaryTabLabel || 'Waveforms',
          title: cfg.peakTitle || 'Secondary Plot',
          badge: cfg.peakBadge || '',
          renderer: 'renderFlyBuckWaveformChart'
        });
      }
      return list;
    }
    if (cfg.curve?.length) {
      const list = [{
        key: 'gain',
        tabLabel: cfg.primaryTabLabel || 'Gain Curve Mg(fn)',
        title: cfg.title || 'Primary Plot',
        badge: cfg.badge || '',
        renderer: 'renderGainChart'
      }];
      if (cfg.peakCurves?.length) {
        list.push({
          key: 'peak',
          tabLabel: cfg.secondaryTabLabel || 'Peak Gain vs. Qe',
          title: cfg.peakTitle || 'Secondary Plot',
          badge: cfg.peakBadge || '',
          renderer: 'renderPeakGainChart'
        });
      }
      return list;
    }
    return [];
  }

  let activeModalChartIdx = 0;

  function openChartModal(target = 0) {
    if (!activeViewModel?.chart) return;
    document.getElementById('chartModalOverlay').classList.add('active');
    switchChartModal(target);
  }

  function switchChartModal(target = 0) {
    const cfg = activeViewModel?.chart;
    const list = getChartList(cfg);
    if (!cfg || list.length === 0) return;

    let idx = 0;
    if (typeof target === 'number' && Number.isFinite(target)) {
      idx = Math.max(0, Math.min(list.length - 1, target));
    } else if (target === 'peak') {
      idx = Math.min(1, list.length - 1);
    } else if (typeof target === 'string' && target !== 'gain') {
      const found = list.findIndex(item => item.key === target);
      if (found >= 0) idx = found;
    }
    activeModalChartIdx = idx;

    const activeItem = list[idx];
    const tabsEl = document.getElementById('modalChartTabs');
    if (tabsEl) {
      tabsEl.innerHTML = list.map((item, i) => `
        <button type="button" class="scope-btn ${i === idx ? 'active' : ''}" onclick="switchChartModal(${i})">${esc(item.tabLabel || item.title || `Plot ${i + 1}`)}</button>
      `).join('');
    }

    document.getElementById('chartModalTitle').textContent = activeItem.title || 'Plot';
    document.getElementById('chartModalBadge').textContent = activeItem.badge || '';

    const svg = document.getElementById('modalChartSvg');
    const leg = document.getElementById('modalChartLegend');
    const fn = activeItem.renderer && chart[activeItem.renderer];
    if (fn && svg) {
      fn(svg, leg, cfg, { w: 1280, h: 580 });
    }
  }

  function buildStandaloneChartSvg(item, cfg) {
    if (typeof document === 'undefined' || !item || !item.renderer || !chart[item.renderer]) return null;
    const ns = 'http://www.w3.org/2000/svg';
    const plotW = 1280;
    const plotH = 580;
    const headerH = 44;

    const tempPlotSvg = document.createElementNS(ns, 'svg');
    const tempLeg = document.createElement('div');
    chart[item.renderer](tempPlotSvg, tempLeg, cfg, { w: plotW, h: plotH });

    const legendItems = Array.from(tempLeg.querySelectorAll('.legend-item')).map(el => {
      const swatch = el.querySelector('.legend-swatch');
      const styleStr = swatch ? (swatch.getAttribute('style') || '') : '';
      const bgMatch = styleStr.match(/background:\s*([^;]+)/i);
      const borderMatch = styleStr.match(/border-top:\s*[^;]*?\b(dashed|dotted)\s+([^;]+)/i);
      const text = (el.textContent || '').trim();
      return {
        text,
        kind: borderMatch ? borderMatch[1].toLowerCase() : 'solid',
        color: borderMatch ? borderMatch[2].trim() : (bgMatch ? bgMatch[1].trim() : '#1d4ed8')
      };
    });

    // Lay out legend rows cleanly inside 1280px width
    const rows = [];
    let curRow = [];
    let curW = 0;
    const maxRowW = plotW - 60;
    legendItems.forEach(it => {
      const estW = Math.max(100, it.text.length * 7.2 + 44);
      if (curRow.length > 0 && curW + estW > maxRowW) {
        rows.push(curRow);
        curRow = [];
        curW = 0;
      }
      curRow.push({ ...it, estW });
      curW += estW;
    });
    if (curRow.length > 0) rows.push(curRow);

    const legendH = Math.max(42, rows.length * 24 + 20);
    const totalH = headerH + plotH + legendH;

    const rootSvg = document.createElementNS(ns, 'svg');
    rootSvg.setAttribute('xmlns', ns);
    rootSvg.setAttribute('width', String(plotW));
    rootSvg.setAttribute('height', String(totalH));
    rootSvg.setAttribute('viewBox', `0 0 ${plotW} ${totalH}`);
    rootSvg.setAttribute('style', "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;");

    const bgRect = document.createElementNS(ns, 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', String(plotW));
    bgRect.setAttribute('height', String(totalH));
    bgRect.setAttribute('fill', '#ffffff');
    rootSvg.appendChild(bgRect);

    const hdrBg = document.createElementNS(ns, 'rect');
    hdrBg.setAttribute('x', '0');
    hdrBg.setAttribute('y', '0');
    hdrBg.setAttribute('width', String(plotW));
    hdrBg.setAttribute('height', String(headerH));
    hdrBg.setAttribute('fill', '#f8fafc');
    rootSvg.appendChild(hdrBg);

    const hdrLine = document.createElementNS(ns, 'line');
    hdrLine.setAttribute('x1', '0');
    hdrLine.setAttribute('y1', String(headerH));
    hdrLine.setAttribute('x2', String(plotW));
    hdrLine.setAttribute('y2', String(headerH));
    hdrLine.setAttribute('stroke', '#e2e8f0');
    hdrLine.setAttribute('stroke-width', '1');
    rootSvg.appendChild(hdrLine);

    const titleEl = document.createElementNS(ns, 'text');
    titleEl.setAttribute('x', '24');
    titleEl.setAttribute('y', '28');
    titleEl.setAttribute('fill', '#0f172a');
    titleEl.setAttribute('font-size', '15');
    titleEl.setAttribute('font-weight', '700');
    titleEl.textContent = item.title || 'Engineering Plot';
    rootSvg.appendChild(titleEl);

    if (item.badge) {
      const badgeEl = document.createElementNS(ns, 'text');
      badgeEl.setAttribute('x', String(plotW - 24));
      badgeEl.setAttribute('y', '28');
      badgeEl.setAttribute('text-anchor', 'end');
      badgeEl.setAttribute('fill', '#475569');
      badgeEl.setAttribute('font-size', '12.5');
      badgeEl.setAttribute('font-weight', '600');
      badgeEl.textContent = item.badge;
      rootSvg.appendChild(badgeEl);
    }

    const innerSvg = document.createElementNS(ns, 'svg');
    innerSvg.setAttribute('x', '0');
    innerSvg.setAttribute('y', String(headerH));
    innerSvg.setAttribute('width', String(plotW));
    innerSvg.setAttribute('height', String(plotH));
    innerSvg.setAttribute('viewBox', tempPlotSvg.getAttribute('viewBox') || `0 0 ${plotW} ${plotH}`);
    while (tempPlotSvg.firstChild) {
      innerSvg.appendChild(tempPlotSvg.firstChild);
    }
    rootSvg.appendChild(innerSvg);

    rows.forEach((row, rIdx) => {
      const rowW = row.reduce((acc, it) => acc + it.estW, 0);
      let cursorX = (plotW - rowW) / 2;
      const baseY = headerH + plotH + 22 + rIdx * 24;
      row.forEach(it => {
        if (it.kind === 'solid') {
          const sw = document.createElementNS(ns, 'rect');
          sw.setAttribute('x', cursorX.toFixed(1));
          sw.setAttribute('y', String(baseY - 6));
          sw.setAttribute('width', '16');
          sw.setAttribute('height', '3.5');
          sw.setAttribute('rx', '1');
          sw.setAttribute('fill', it.color);
          rootSvg.appendChild(sw);
        } else {
          const sw = document.createElementNS(ns, 'line');
          sw.setAttribute('x1', cursorX.toFixed(1));
          sw.setAttribute('y1', String(baseY - 4));
          sw.setAttribute('x2', (cursorX + 16).toFixed(1));
          sw.setAttribute('y2', String(baseY - 4));
          sw.setAttribute('stroke', it.color);
          sw.setAttribute('stroke-width', '2.5');
          sw.setAttribute('stroke-dasharray', it.kind === 'dotted' ? '2,3' : '5,3');
          rootSvg.appendChild(sw);
        }
        const lbl = document.createElementNS(ns, 'text');
        lbl.setAttribute('x', (cursorX + 22).toFixed(1));
        lbl.setAttribute('y', String(baseY));
        lbl.setAttribute('fill', '#334155');
        lbl.setAttribute('font-size', '12.5');
        lbl.setAttribute('font-weight', '600');
        lbl.textContent = it.text;
        rootSvg.appendChild(lbl);
        cursorX += it.estW;
      });
    });

    const svgStr = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(rootSvg);
    return { svgStr, width: plotW, height: totalH };
  }

  function svgStringToPngBytes(svgStr, width = 1280, height = 680) {
    return new Promise(resolve => {
      if (typeof Image === 'undefined' || typeof document === 'undefined' || !svgStr) {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(blob => {
            if (!blob) {
              resolve(null);
              return;
            }
            blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf))).catch(() => resolve(null));
          }, 'image/png');
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgStr);
    });
  }

  async function renderAllChartsToPngArray(vm) {
    const cfg = vm?.chart;
    const list = getChartList(cfg);
    if (!list.length) return [];
    const results = [];
    for (const item of list) {
      const built = buildStandaloneChartSvg(item, cfg);
      if (!built) continue;
      const pngBytes = await svgStringToPngBytes(built.svgStr, built.width, built.height);
      if (pngBytes && pngBytes.length > 0) {
        results.push({
          title: item.title || item.tabLabel || 'Plot',
          badge: item.badge || '',
          width: built.width,
          height: built.height,
          pngBytes
        });
      }
    }
    return results;
  }

  async function downloadChart(idx = 0, format = 'png') {
    const cfg = activeViewModel?.chart;
    const list = getChartList(cfg);
    if (!cfg || !list.length) {
      showToast('Run a calculation first before downloading graphs');
      return;
    }
    const item = list[Math.max(0, Math.min(list.length - 1, idx))];
    const built = buildStandaloneChartSvg(item, cfg);
    if (!built) return;
    const prefix = activeViewModel?.report?.filePrefix || activeCalc?.id || 'Design';
    const key = String(item.key || `graph_${idx + 1}`).replace(/[^a-zA-Z0-9_\-]/g, '_');
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (format === 'svg') {
      exporters.downloadText(built.svgStr, `${prefix}_${key}_${dateStamp}.svg`, 'image/svg+xml;charset=utf-8;');
      showToast(`Downloaded ${item.tabLabel || 'graph'} (.svg)`);
      return;
    }
    const pngBytes = await svgStringToPngBytes(built.svgStr, built.width, built.height);
    if (!pngBytes) {
      exporters.downloadText(built.svgStr, `${prefix}_${key}_${dateStamp}.svg`, 'image/svg+xml;charset=utf-8;');
      showToast('PNG rasterization unavailable; saved SVG instead');
      return;
    }
    exporters.downloadBlob(new Blob([pngBytes], { type: 'image/png' }), `${prefix}_${key}_${dateStamp}.png`);
    showToast(`Downloaded ${item.tabLabel || 'graph'} (.png)`);
  }

  function downloadModalChart(format = 'png') {
    return downloadChart(activeModalChartIdx, format);
  }

  function closeChartModal() {
    document.getElementById('chartModalOverlay')?.classList.remove('active');
  }

  global.showHub = showHub;
  global.openCalculator = openCalculator;
  global.renderHubCards = renderHubCards;
  global.clearAllInputs = clearAllInputs;
  global.loadExampleData = loadExampleData;
  global.recalculate = recalculate;
  global.openChartModal = openChartModal;
  global.switchChartModal = switchChartModal;
  global.downloadChart = downloadChart;
  global.downloadModalChart = downloadModalChart;
  global.closeChartModal = closeChartModal;
  global.toggleExportMenu = toggleExportMenu;
  global.runExport = runExport;
  global.exportFullReportCSV = exportFullReportCSV;
  global.exportWordDoc = exportWordDoc;
  global.exportCSV = exportCSV;
  global.openSaveModal = openSaveModal;
  global.closeSaveModal = closeSaveModal;
  global.confirmSaveDesign = confirmSaveDesign;
  global.openHistoryModal = openHistoryModal;
  global.closeHistoryModal = closeHistoryModal;
  global.setHistoryScope = setHistoryScope;
  global.renderHistoryList = renderHistoryList;
  global.loadSavedDesign = loadSavedDesign;
  global.deleteSavedDesign = deleteSavedDesign;
  global.clearAllHistory = clearAllHistory;
  global.exportSingleDesignCSV = exportSingleDesignCSV;
  global.exportSingleDesignWord = exportSingleDesignWord;
  global.exportSingleDesign = exportSingleDesign;
  global.exportAllHistoryCSV = exportAllHistoryCSV;
  global.exportAllHistory = exportAllHistory;
  global.triggerImportHistory = triggerImportHistory;
  global.handleImportFile = handleImportFile;
  global.dismissDraft = dismissDraft;
  global.toggleAccountMenu = toggleAccountMenu;
  global.logoutFromMenu = logoutFromMenu;
  global.openAuthModal = openAuthModal;
  global.closeAuthModal = closeAuthModal;
  global.toggleAuthInviteMode = toggleAuthInviteMode;
  global.onInviteTokenInput = onInviteTokenInput;
  global.submitAuthForm = submitAuthForm;
  global.updatePwMeter = updatePwMeter;
  global.openAccountModal = openAccountModal;
  global.closeAccountModal = closeAccountModal;
  global.switchAccountTab = switchAccountTab;
  global.submitChangePassword = submitChangePassword;
  global.revokeOtherSessions = revokeOtherSessions;
  global.createTeamInvite = createTeamInvite;
  global.revokeTeamInvite = revokeTeamInvite;
  global.issuePasswordReset = issuePasswordReset;
  global.copyGeneratedInvite = copyGeneratedInvite;
  global.deleteTeamUser = deleteTeamUser;

  function updateSidebarStickyOffset() {
    const topbar = document.querySelector('.topbar');
    const wbSticky = document.querySelector('.workbench-sticky');
    if (!topbar || !wbSticky) return;
    const h = Math.round(topbar.getBoundingClientRect().height + wbSticky.getBoundingClientRect().height + 14);
    if (h > 60) {
      document.documentElement.style.setProperty('--sidebar-top', `${h}px`);
    }
  }

  document.addEventListener('click', () => {
    closeAccountMenu();
    closeExportMenu();
  });
  document.addEventListener('keydown', evt => {
    if (evt.key === 'Escape') {
      closeChartModal();
      closeSaveModal();
      closeHistoryModal();
      closeAuthModal();
      closeAccountModal();
      closeAccountMenu();
      closeExportMenu();
    }
  });
  window.addEventListener('resize', updateSidebarStickyOffset);
  window.addEventListener('hashchange', handleRoute);
  window.addEventListener('DOMContentLoaded', async () => {
    renderHubFilters();
    renderHubCards();
    await storage.init();
    updateAuthUI();
    updateHistoryBadges();
    handleRoute();
  });
})(window);
