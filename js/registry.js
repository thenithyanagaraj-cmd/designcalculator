/**
 * web/js/registry.js - Master Calculator Registry & Shared Component Standards
 * Each calculator file registers itself here via window.CalculatorSuite.register(def).
 */
(function (global) {
  const calculators = new Map();

  const STANDARD_CAPS_UF = [
    10, 22, 33, 47, 68, 100, 120, 150, 180, 220, 270, 330, 390, 470, 560,
    680, 820, 1000, 1200, 1500, 1800, 2200, 2700, 3300, 4700, 6800, 10000
  ];
  const E12_SERIES = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
  const STANDARD_RESISTORS_MOHM = [
    0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 18, 20, 21, 22, 25,
    30, 33, 40, 50, 75, 100
  ];
  const STANDARD_VOLTAGE_RATINGS = [
    10, 16, 20, 25, 35, 50, 63, 80, 100, 120, 150, 200, 250, 400, 450, 500, 600, 650, 800, 1000
  ];

  const standards = {
    findStandardCap_uF(val_uF) {
      for (const s of STANDARD_CAPS_UF) {
        if (s >= val_uF) return s;
      }
      return Math.round(val_uF * 1.15);
    },
    findStandardInductor_uH(val_uH) {
      const decade = Math.pow(10, Math.floor(Math.log10(Math.max(1.0, val_uH))));
      const unit = val_uH / decade;
      for (const val of E12_SERIES) {
        if (val / 10.0 >= unit) {
          return Number(((val / 10.0) * decade).toFixed(1));
        }
      }
      return Number((val_uH * 1.1).toFixed(1));
    },
    findStandardResistor_mohm(val_mohm) {
      let best = STANDARD_RESISTORS_MOHM[0];
      for (const s of STANDARD_RESISTORS_MOHM) {
        if (s <= val_mohm) best = s;
        else break;
      }
      return best;
    },
    findStandardVoltageRating(val_v, margin = 1.35) {
      const required = val_v * margin;
      for (const s of STANDARD_VOLTAGE_RATINGS) {
        if (s >= required) return s;
      }
      return Math.ceil(required / 50.0) * 50;
    }
  };

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function numOr(val, fallback) {
    if (val === '' || val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function formatMathUnits(text) {
    return escapeHtml(text)
      .replace(/&gt;=/g, '≥')
      .replace(/&lt;=/g, '≤')
      .replace(/\+\/-/g, '±')
      .replace(/\bmm\^2\b/g, 'mm²')
      .replace(/\bmm\^3\b/g, 'mm³')
      .replace(/\bcm\^5\b/g, 'cm⁵')
      .replace(/\bmOhm\b/g, 'mΩ')
      .replace(/\bkOhm\b/g, 'kΩ')
      .replace(/\bMOhm\b/g, 'MΩ')
      .replace(/\bOhm\b/g, 'Ω')
      .replace(/\buH\b/g, 'µH')
      .replace(/\buF\b/g, 'µF')
      .replace(/\buJ\b/g, 'µJ')
      .replace(/\bus\b/g, 'µs');
  }

  function formatMathSymbol(tok) {
    if (!tok) return '';
    if (/^\d+(?:\.\d+)?$/.test(tok)) return escapeHtml(tok);

    const greekPrefix = [
      [/^rho_?([A-Za-z0-9_()]+)?$/, (_, sub) => sub ? `<i>ρ</i><sub>${escapeHtml(sub.replace(/_/g, ','))}</sub>` : '<i>ρ</i>'],
      [/^eta_?([A-Za-z0-9_()]+)?$/, (_, sub) => sub ? `<i>η</i><sub>${escapeHtml(sub.replace(/_/g, ','))}</sub>` : '<i>η</i>'],
      [/^omega_?([A-Za-z0-9_()]+)?$/, (_, sub) => sub ? `<i>ω</i><sub>${escapeHtml(sub.replace(/_/g, ','))}</sub>` : '<i>ω</i>'],
      [/^mu_?([A-Za-z0-9_()]+)?$/, (_, sub) => sub ? `<i>μ</i><sub>${escapeHtml(sub.replace(/_/g, ','))}</sub>` : '<i>μ</i>'],
      [/^pi$/, () => '<i>π</i>'],
      [/^(?:Delta|delta)_([A-Za-z0-9_()]+)$/, (_, sub) => `Δ${formatMathSymbol(sub)}`],
      [/^d([IVB])_?([A-Za-z0-9]+)?$/, (_, v, sub) => sub ? `Δ<i>${v}</i><sub>${escapeHtml(sub.replace(/_/g, ','))}</sub>` : `Δ<i>${v}</i>`]
    ];
    for (const [re, fn] of greekPrefix) {
      const m = tok.match(re);
      if (m) return fn(...m);
    }

    // Separate base_sub1_sub2 or compact symbols like Vin, Vout, Np, Ns, Q1, D1, L1
    const uIdx = tok.indexOf('_');
    if (uIdx > 0) {
      const base = tok.slice(0, uIdx);
      const sub = tok.slice(uIdx + 1).replace(/_/g, ',');
      const stemMatch = base.match(/^(V|I|L|C|R|f|B|T)(in|out|ac|dc|ds|gs|cs|blk|cr|lr|sec|pri|mid|sw|mag|tot|os|pk|avg|rms|lim|drv|aux|cl|boot|th|ocp|isns)$/i);
      if (stemMatch && (stemMatch[1] !== 'f' || base === 'fsw')) {
        return `<i>${escapeHtml(stemMatch[1])}</i><sub>${escapeHtml(stemMatch[2].toLowerCase() + ',' + sub)}</sub>`;
      }
      const numBase = base.match(/^([A-Za-z])(\d+)$/);
      if (numBase) {
        return `<i>${escapeHtml(numBase[1])}</i><sub>${escapeHtml(numBase[2] + ',' + sub)}</sub>`;
      }
      return `<i>${escapeHtml(base)}</i><sub>${escapeHtml(sub)}</sub>`;
    }
    const compactMap = {
      Vin: '<i>V</i><sub>in</sub>',
      Vout: '<i>V</i><sub>out</sub>',
      Vdrop: '<i>V</i><sub>drop</sub>',
      Vref: '<i>V</i><sub>ref</sub>',
      Vclamp: '<i>V</i><sub>clamp</sub>',
      Vds: '<i>V</i><sub>ds</sub>',
      Vgs: '<i>V</i><sub>gs</sub>',
      Vsw: '<i>V</i><sub>sw</sub>',
      Vblk: '<i>V</i><sub>blk</sub>',
      Vac: '<i>V</i><sub>ac</sub>',
      Iout: '<i>I</i><sub>out</sub>',
      Io: '<i>I</i><sub>o</sub>',
      Iin: '<i>I</i><sub>in</sub>',
      Ipk: '<i>I</i><sub>pk</sub>',
      Ipri: '<i>I</i><sub>pri</sub>',
      Isec: '<i>I</i><sub>sec</sub>',
      Np: '<i>N</i><sub>p</sub>',
      Ns: '<i>N</i><sub>s</sub>',
      Nd: '<i>N</i><sub>d</sub>',
      Lpri: '<i>L</i><sub>pri</sub>',
      Lsec: '<i>L</i><sub>sec</sub>',
      Lm: '<i>L</i><sub>m</sub>',
      Lr: '<i>L</i><sub>r</sub>',
      Ln: '<i>L</i><sub>n</sub>',
      Qe: '<i>Q</i><sub>e</sub>',
      Mg: '<i>M</i><sub>g</sub>',
      Cr: '<i>C</i><sub>r</sub>',
      Cout: '<i>C</i><sub>out</sub>',
      Cin: '<i>C</i><sub>in</sub>',
      Resr: '<i>R</i><sub>ESR</sub>',
      Rcs: '<i>R</i><sub>cs</sub>',
      Rfb: '<i>R</i><sub>fb</sub>',
      Rtop: '<i>R</i><sub>top</sub>',
      Rbot: '<i>R</i><sub>bot</sub>',
      Rds: '<i>R</i><sub>ds(on)</sub>',
      Kg: '<i>K</i><sub>g</sub>',
      Ku: '<i>K</i><sub>u</sub>',
      Ae: '<i>A</i><sub>e</sub>',
      Ve: '<i>V</i><sub>e</sub>',
      Bmax: '<i>B</i><sub>max</sub>',
      Bpk: '<i>B</i><sub>pk</sub>',
      Bac: '<i>B</i><sub>ac</sub>',
      fsw: '<i>f</i><sub>sw</sub>',
      Ts: '<i>T</i><sub>s</sub>',
      td: '<i>t</i><sub>d</sub>',
      Ton: '<i>t</i><sub>on</sub>',
      Toff: '<i>t</i><sub>off</sub>',
      fn: '<i>f</i><sub>n</sub>',
      fp: '<i>f</i><sub>p</sub>',
      fz: '<i>f</i><sub>z</sub>',
      fc: '<i>f</i><sub>c</sub>'
    };
    if (compactMap[tok]) return compactMap[tok];
    const numSub = tok.match(/^([A-Za-z])(\d+)$/);
    if (numSub) return `<i>${numSub[1]}</i><sub>${numSub[2]}</sub>`;
    if (/^[A-Za-z]{1,2}$/.test(tok)) return `<i>${tok}</i>`;
    return escapeHtml(tok);
  }

  function stripOuterParens(expr) {
    const s = expr.trim();
    if (!s.startsWith('(') || !s.endsWith(')')) return s;
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      if (depth === 0 && i < s.length - 1) return s;
    }
    return stripOuterParens(s.slice(1, -1));
  }

  function hasOuterGroup(expr, openCh = '(', closeCh = ')') {
    const s = expr.trim();
    if (!s.startsWith(openCh) || !s.endsWith(closeCh)) return false;
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === openCh) depth++;
      else if (s[i] === closeCh) depth--;
      if (depth === 0 && i < s.length - 1) return false;
    }
    return true;
  }

  function splitTopLevel(expr, opChar) {
    const parts = [];
    let depth = 0;
    let last = 0;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (depth === 0 && ch === opChar) {
        parts.push(expr.slice(last, i).trim());
        last = i + 1;
      }
    }
    parts.push(expr.slice(last).trim());
    return parts;
  }

  function needsParensForMul(rawStr) {
    const un = stripOuterParens(rawStr);
    let depth = 0;
    for (let i = 0; i < un.length; i++) {
      const ch = un[i];
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (depth === 0 && (ch === '+' || ch === '-') && i > 0) {
        const prev = un[i - 1];
        if (!((prev === 'e' || prev === 'E') && /\d/.test(un[i + 1] || '')) && prev !== '*' && prev !== '/') {
          return true;
        }
      }
    }
    return false;
  }

  function renderMathExpr(rawExpr, fracDepth = 0) {
    let expr = stripOuterParens(rawExpr.trim());
    if (!expr) return '';

    // Prose sentences without equations (e.g. "Solve Mg(fn_min) = ... on inductive slope ...")
    const wordCount = (expr.match(/\b[a-z]{3,}\b/g) || []).length;
    if (wordCount >= 4 && !expr.includes('(') && !expr.includes('/')) {
      return `<span class="math-note">${formatMathUnits(expr)}</span>`;
    }

    // Handle top-level comparison/assignment operators first
    for (const relOp of ['>=', '<=', '=', '>', '<', '~']) {
      let depth = 0;
      for (let i = 0; i <= expr.length - relOp.length; i++) {
        const ch = expr[i];
        if (ch === '(' || ch === '[') depth++;
        else if (ch === ')' || ch === ']') depth--;
        else if (depth === 0 && expr.slice(i, i + relOp.length) === relOp) {
          if (relOp === '=' && (expr[i - 1] === '>' || expr[i - 1] === '<')) continue;
          const lhs = expr.slice(0, i).trim();
          const rhs = expr.slice(i + relOp.length).trim();
          if (lhs && rhs) {
            const sym = relOp === '>=' ? ' ≥ ' : (relOp === '<=' ? ' ≤ ' : (relOp === '~' ? ' ≈ ' : ` ${escapeHtml(relOp)} `));
            return `${renderMathExpr(lhs, fracDepth)}<span class="math-op">${sym}</span>${renderMathExpr(rhs, fracDepth)}`;
          }
        }
      }
    }

    // Handle top-level + and - (respecting +/- token and scientific notation like 1e-6)
    const addTerms = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth--;
      else if (depth === 0 && (ch === '+' || ch === '-') && i > 0) {
        if (ch === '+' && expr.slice(i, i + 3) === '+/-') {
          addTerms.push({ op: '±', text: expr.slice(start, i).trim() });
          i += 2;
          start = i + 1;
          continue;
        }
        const prev = expr[i - 1];
        if ((prev === 'e' || prev === 'E') && /\d/.test(expr[i + 1] || '')) continue;
        if (prev === '*' || prev === '/' || prev === '=') continue;
        // Skip English hyphens like "no-load" or "center-tapped"
        if (ch === '-' && /[a-z]/.test(prev) && /[a-z]/.test(expr[i + 1] || '')) continue;
        addTerms.push({ op: ch === '-' ? '−' : '+', text: expr.slice(start, i).trim() });
        start = i + 1;
      }
    }
    if (addTerms.length > 0) {
      addTerms.push({ op: '', text: expr.slice(start).trim() });
      return addTerms.map(t =>
        `${renderMathExpr(t.text, fracDepth)}${t.op ? `<span class="math-op"> ${t.op} </span>` : ''}`
      ).join('');
    }

    // Handle stacked fraction (up to 1 stacked level)
    const slashParts = splitTopLevel(expr, '/');
    if (slashParts.length === 2 && slashParts[0] && slashParts[1]) {
      const num = slashParts[0];
      const den = slashParts[1];
      const isLabelPair = /^(pk|val|min|max|typ|Q\d+|D\d+)$/i.test(num) && /^(pk|val|min|max|typ|Q\d+|D\d+)$/i.test(den);
      if (!isLabelPair && fracDepth === 0 && (den.length >= 2 || num.includes('*') || den.includes('*') || num.includes('+') || den.includes('+') || num === '1')) {
        return `<span class="math-frac"><span class="math-num">${renderMathExpr(num, 1)}</span><span class="math-den">${renderMathExpr(den, 1)}</span></span>`;
      }
      if (isLabelPair) {
        return `${escapeHtml(num)}/${escapeHtml(den)}`;
      }
      const lhsStr = hasOuterGroup(num) && needsParensForMul(num) ? `(${renderMathExpr(num, fracDepth)})` : renderMathExpr(num, fracDepth);
      const rhsStr = hasOuterGroup(den) && (den.includes('*') || den.includes('+') || den.includes('-')) ? `(${renderMathExpr(den, fracDepth)})` : renderMathExpr(den, fracDepth);
      return `${lhsStr} / ${rhsStr}`;
    } else if (slashParts.length > 2) {
      const last = slashParts.pop();
      const left = slashParts.join(' / ');
      if (fracDepth === 0) {
        return `<span class="math-frac"><span class="math-num">${renderMathExpr(left, 1)}</span><span class="math-den">${renderMathExpr(last, 1)}</span></span>`;
      }
      return `${renderMathExpr(left, fracDepth)} / ${renderMathExpr(last, fracDepth)}`;
    }

    // Handle multiplication * at top level, preserving needed parens on sums/differences!
    const mulParts = splitTopLevel(expr, '*');
    if (mulParts.length > 1) {
      return mulParts.map((p, idx) => {
        const inner = renderMathExpr(p, fracDepth);
        const wrapped = (hasOuterGroup(p) && needsParensForMul(p)) ? `(${inner})` : inner;
        const next = mulParts[idx + 1] || '';
        const sym = /^\d/.test(stripOuterParens(next)) ? ' × ' : ' · ';
        return `${wrapped}${idx < mulParts.length - 1 ? `<span class="math-mul">${sym}</span>` : ''}`;
      }).join('');
    }

    // Handle sqrt(...)
    if (/^sqrt\(/i.test(expr) && hasOuterGroup(expr.slice(4))) {
      const inner = expr.slice(5, -1);
      return `<span class="math-radic">√</span><span class="math-sqrt">${renderMathExpr(inner, fracDepth)}</span>`;
    }

    // Handle powers BASE^EXP (respecting both () and [])
    let pDepth = 0;
    let caretIdx = -1;
    for (let i = expr.length - 1; i >= 0; i--) {
      if (expr[i] === ')' || expr[i] === ']') pDepth++;
      else if (expr[i] === '(' || expr[i] === '[') pDepth--;
      else if (pDepth === 0 && expr[i] === '^') { caretIdx = i; break; }
    }
    if (caretIdx > 0) {
      const base = expr.slice(0, caretIdx).trim();
      const exp = stripOuterParens(expr.slice(caretIdx + 1).trim());
      if (hasOuterGroup(base, '[', ']')) {
        return `[${renderMathExpr(base.slice(1, -1), fracDepth)}]<sup>${escapeHtml(exp)}</sup>`;
      }
      const baseHtml = hasOuterGroup(base) ? `(${renderMathExpr(base, fracDepth)})` : renderMathExpr(base, fracDepth);
      return `${baseHtml}<sup>${escapeHtml(exp)}</sup>`;
    }

    // Function call e.g. Mg(fn), V_Q1(pk), max(a, b)
    const fnMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\(([\s\S]*)\)$/);
    if (fnMatch && hasOuterGroup(expr.slice(fnMatch[1].length))) {
      const fnName = fnMatch[1];
      const args = splitTopLevel(fnMatch[2], ',').map(a => renderMathExpr(a, fracDepth)).join(', ');
      if (/^(min|max|avg|rms|log|ln|atan|hypot|cos|sin|abs)$/i.test(fnName)) {
        return `<span class="math-fn">${escapeHtml(fnName.toLowerCase())}</span>(${args})`;
      }
      return `${formatMathSymbol(fnName)}(${args})`;
    }
    if (hasOuterGroup(expr, '[', ']')) {
      return `[${renderMathExpr(expr.slice(1, -1), fracDepth)}]`;
    }

    if (expr.includes(' ')) {
      return formatMathUnits(expr);
    }
    return formatMathSymbol(expr);
  }

  function formatFormulaMathHtml(formulaText) {
    if (!formulaText) return '';
    // Split semicolon clauses ONLY at top level (outside parentheses/brackets)
    const clauses = splitTopLevel(String(formulaText), ';').map(s => s.trim()).filter(Boolean);
    const renderedClauses = clauses.map(clause => {
      let main = clause;
      const notes = [];
      main = main.replace(/\s+\[([^\]]+)\]$/g, (_, n) => {
        if (!/[=*/^<>+]/.test(n) || /\b(if|when|where|for|unless|with|at|during)\b/i.test(n)) {
          notes.push(`[${n}]`);
          return '';
        }
        return ` [${n}]`;
      });
      const parenTail = main.match(/^([\s\S]*\S)\s+\(([^()]+)\)$/);
      if (parenTail && !/[=<>+\-*/^(,]$/.test(parenTail[1].trim())) {
        const n = parenTail[2];
        const proseWords = (n.match(/\b[a-z]{3,}\b/g) || []).length;
        if (proseWords >= 2 || /^or\s+|plateau|center-tapped|full-bridge|strictly|returned|during|output/i.test(n)) {
          notes.push(`(${n})`);
          main = parenTail[1].trim();
        }
      }

      const isPureProse = !/[=<>]/.test(main) || (main.match(/\b[a-z]{3,}\b/g) || []).length >= 4 && !main.includes('/');
      if (isPureProse) {
        return `<span class="math-note">${formatMathUnits(clause)}</span>`;
      }
      const eqHtml = renderMathExpr(main, 0);
      const noteHtml = notes.length ? ` <span class="math-note">${notes.map(formatMathUnits).join(' ')}</span>` : '';
      return `<span class="math-eq">${eqHtml}</span>${noteHtml}`;
    });
    return renderedClauses.join('<span class="math-semi">; </span>');
  }

  function formatParamPillHtml(text) {
    const s = String(text || '');
    const eqIdx = s.indexOf('=');
    if (eqIdx > 0) {
      const lhs = s.slice(0, eqIdx).trim();
      const rhs = s.slice(eqIdx + 1).trim();
      return `${formatMathSymbol(lhs)} = ${formatMathUnits(rhs)}`;
    }
    return formatMathUnits(s);
  }

  function renderExpandableRows(rows) {
    return rows.map((r, idx) => {
      const d = r.detail || {};
      const paramsHtml = (d.params || []).map(p => {
        const isObj = p && typeof p === 'object';
        const text = isObj ? (p.text || '') : p;
        const fieldAttr = isObj && p.field ? ` data-param-field="${escapeHtml(p.field)}"` : '';
        return `<span class="calc-param-pill" data-raw-pill="${escapeHtml(text)}"${fieldAttr}>${formatParamPillHtml(text)}</span>`;
      }).join('');
      const detailHtml = `
        <div class="calc-detail-box">
          ${paramsHtml ? `<div class="calc-detail-line"><span class="calc-detail-k">Parameters Considered</span><div class="calc-params-wrap">${paramsHtml}</div></div>` : ''}
          ${d.formula ? `<div class="calc-detail-line"><span class="calc-detail-k">Formula Used</span><div class="calc-formula-math">${formatFormulaMathHtml(d.formula)}</div></div>` : ''}
          ${d.calc ? `<div class="calc-detail-line"><span class="calc-detail-k">Calculated Value</span><span class="calc-sub-code">${formatMathUnits(d.calc)}</span></div>` : ''}
        </div>`;
      return `
        <tr class="calc-row" data-row-idx="${idx}" tabindex="0" aria-expanded="false">
          <td><span class="row-chevron">&#9656;</span>${formatMathUnits(r[0])}</td>
          <td class="sym-cell">${formatMathUnits(r[1])}</td>
          <td class="val-cell">${formatMathUnits(r[2])}</td>
          <td>${formatMathUnits(r[3])}</td>
        </tr>
        <tr class="calc-detail-row" style="display: none;">
          <td colspan="4">${detailHtml}</td>
        </tr>`;
    }).join('');
  }

  function renderBomExpandableRows(items) {
    return items.map(item => `
      <tr class="calc-row" tabindex="0" aria-expanded="false">
        <td><span class="row-chevron">&#9656;</span><span class="stage-tag">${escapeHtml(item.stage)}</span></td>
        <td><strong>${formatMathUnits(item.component)}</strong></td>
        <td class="val-cell">${formatMathUnits(item.calculated_stress)}</td>
        <td>${formatMathUnits(item.recommended_part)}</td>
        <td style="color: var(--text-secondary);">${formatMathUnits(item.notes)}</td>
      </tr>
      <tr class="calc-detail-row" style="display: none;">
        <td colspan="5">
          <div class="calc-detail-box">
            <div class="calc-detail-line"><span class="calc-detail-k">Calculated Stress</span><span class="calc-sub-code">${formatMathUnits(item.calculated_stress)}</span></div>
            <div class="calc-detail-line"><span class="calc-detail-k">Recommended Rating</span><code class="calc-formula-code">${formatMathUnits(item.recommended_part)}</code></div>
            <div class="calc-detail-line"><span class="calc-detail-k">Engineering Notes</span><span class="calc-sub-code">${formatMathUnits(item.notes)}</span></div>
          </div>
        </td>
      </tr>`).join('');
  }

  const FERRITE_CORES = [
    { name: 'E5.3/2.7/2', kg_cm5: 1.0108e-5, ve_mm3: 33.3, ae_mm2: 2.66, le_mm: 12.6, wa_mm2: 1.8, mlt_mm: 12.6 },
    { name: 'E6.3/2.9/2', kg_cm5: 1.9653e-5, ve_mm3: 40.6, ae_mm2: 3.3, le_mm: 12.2, wa_mm2: 2.31, mlt_mm: 12.8 },
    { name: 'E13/7/4', kg_cm5: 5.4024e-4, ve_mm3: 369, ae_mm2: 12.4, le_mm: 29.7, wa_mm2: 10.4, mlt_mm: 29.6 },
    { name: 'E16/8/5', kg_cm5: 2.0201e-3, ve_mm3: 750, ae_mm2: 20.1, le_mm: 37.6, wa_mm2: 16.5, mlt_mm: 33.0 },
    { name: 'E20/10/5', kg_cm5: 7.0732e-3, ve_mm3: 1340, ae_mm2: 31.2, le_mm: 42.8, wa_mm2: 28.12, mlt_mm: 38.7 },
    { name: 'E25/10/6', kg_cm5: 1.2858e-2, ve_mm3: 1930, ae_mm2: 39.5, le_mm: 49.0, wa_mm2: 40.46, mlt_mm: 49.1 },
    { name: 'ETD29/16/10', kg_cm5: 9.85e-2, ve_mm3: 5350, ae_mm2: 76.0, le_mm: 72.0, wa_mm2: 90.0, mlt_mm: 52.8 },
    { name: 'ETD34/17/11', kg_cm5: 1.917e-1, ve_mm3: 7630, ae_mm2: 97.1, le_mm: 78.6, wa_mm2: 123.0, mlt_mm: 60.5 },
    { name: 'ETD39/20/13', kg_cm5: 4.008e-1, ve_mm3: 11500, ae_mm2: 125.0, le_mm: 92.2, wa_mm2: 177.0, mlt_mm: 69.0 },
    { name: 'PQ40/40', kg_cm5: 1.193, ve_mm3: 20500, ae_mm2: 201.0, le_mm: 102.0, wa_mm2: 248.0, mlt_mm: 84.0 }
  ];

  // Solid bare copper wire table (area in cm^2, diameter in cm)
  const AWG_WIRE_TABLE = [
    { awg: 34, area_cm2: 0.2011e-3, dia_cm: 0.0191 },
    { awg: 33, area_cm2: 0.2554e-3, dia_cm: 0.0236 },
    { awg: 32, area_cm2: 0.3242e-3, dia_cm: 0.0241 },
    { awg: 31, area_cm2: 0.40132e-3, dia_cm: 0.0267 },
    { awg: 30, area_cm2: 0.5067e-3, dia_cm: 0.0294 },
    { awg: 29, area_cm2: 0.6470e-3, dia_cm: 0.0323 },
    { awg: 28, area_cm2: 0.8046e-3, dia_cm: 0.0356 },
    { awg: 27, area_cm2: 1.021e-3, dia_cm: 0.0394 },
    { awg: 26, area_cm2: 1.280e-3, dia_cm: 0.0439 },
    { awg: 25, area_cm2: 1.623e-3, dia_cm: 0.0488 },
    { awg: 24, area_cm2: 2.047e-3, dia_cm: 0.0549 },
    { awg: 23, area_cm2: 2.582e-3, dia_cm: 0.0615 },
    { awg: 22, area_cm2: 3.255e-3, dia_cm: 0.0686 },
    { awg: 21, area_cm2: 4.116e-3, dia_cm: 0.0767 },
    { awg: 20, area_cm2: 5.188e-3, dia_cm: 0.0859 },
    { awg: 19, area_cm2: 6.531e-3, dia_cm: 0.0960 },
    { awg: 18, area_cm2: 8.228e-3, dia_cm: 0.109 },
    { awg: 17, area_cm2: 10.39e-3, dia_cm: 0.122 },
    { awg: 16, area_cm2: 13.07e-3, dia_cm: 0.137 },
    { awg: 15, area_cm2: 16.51e-3, dia_cm: 0.153 },
    { awg: 14, area_cm2: 20.82e-3, dia_cm: 0.171 },
    { awg: 13, area_cm2: 26.26e-3, dia_cm: 0.190 },
    { awg: 12, area_cm2: 33.08e-3, dia_cm: 0.213 },
    { awg: 11, area_cm2: 41.60e-3, dia_cm: 0.238 },
    { awg: 10, area_cm2: 52.41e-3, dia_cm: 0.267 }
  ];

  function pickAwg(requiredAreaCm2) {
    for (const w of AWG_WIRE_TABLE) {
      if (w.area_cm2 >= requiredAreaCm2) return w;
    }
    return AWG_WIRE_TABLE[AWG_WIRE_TABLE.length - 1];
  }

  /**
   * Computes core geometry factor Kg, ferrite core selection, air gap,
   * primary/secondary turns, wire gauges, skin depth & 100 C winding resistance.
   */
  function designMagnetics({
    l_m_H,
    i_rms_tot,
    i_pri_rms,
    i_sec_rms,
    ns_np,
    i_pk,
    f_sw,
    b_max_T = 0.25,
    k_u = 0.5,
    p_cu_budget_W = 1.5,
    ae_mm2_override = 0,
    ve_mm3_override = 0,
    wa_mm2_override = 0,
    mlt_mm_override = 0,
    k_u_override = 0
  }) {
    const pcu25 = 1.724e-6;
    const pcu100 = 2.3e-6;
    const mu0 = 4.0 * Math.PI * 1e-7;
    const bMaxUsed = b_max_T > 0 ? b_max_T : 0.25;
    const kuUsed = k_u_override > 0 ? k_u_override : k_u;
    const irmsSafe = Math.max(1e-4, i_rms_tot);
    const kg_min_cm5 = (pcu25 * l_m_H * l_m_H * irmsSafe * irmsSafe * i_pk * i_pk * 1e8) /
      Math.max(1e-12, bMaxUsed * bMaxUsed * p_cu_budget_W * kuUsed);
    let baseCore = FERRITE_CORES[FERRITE_CORES.length - 1];
    for (const c of FERRITE_CORES) {
      if (c.kg_cm5 >= kg_min_cm5) {
        baseCore = c;
        break;
      }
    }
    const hasCustomCore = ae_mm2_override > 0 || ve_mm3_override > 0 || wa_mm2_override > 0 || mlt_mm_override > 0;
    const core = {
      ...baseCore,
      name: hasCustomCore ? `${baseCore.name} (Custom)` : baseCore.name,
      ae_mm2: ae_mm2_override > 0 ? ae_mm2_override : baseCore.ae_mm2,
      ve_mm3: ve_mm3_override > 0 ? ve_mm3_override : baseCore.ve_mm3,
      wa_mm2: wa_mm2_override > 0 ? wa_mm2_override : baseCore.wa_mm2,
      mlt_mm: mlt_mm_override > 0 ? mlt_mm_override : baseCore.mlt_mm
    };
    const ae_cm2 = core.ae_mm2 / 100.0;
    const wa_cm2 = core.wa_mm2 / 100.0;
    const mlt_cm = core.mlt_mm / 10.0;

    const l_gap_mm = ((mu0 * l_m_H * i_pk * i_pk) / (bMaxUsed * bMaxUsed * ae_cm2)) * 1e7;
    const n_pri_min = Math.max(1, Math.ceil(((l_m_H * i_pk) / (bMaxUsed * ae_cm2)) * 1e4));
    const n_pri = n_pri_min;
    const n_sec = Math.max(1, Math.round(ns_np * n_pri));

    const alpha_pri = Math.min(0.95, Math.max(0.05, i_pri_rms / irmsSafe));
    const alpha_sec = 1.0 - alpha_pri;
    const aw_pri_cm2 = (alpha_pri * kuUsed * wa_cm2) / n_pri;
    const aw_sec_cm2 = (alpha_sec * kuUsed * wa_cm2) / n_sec;

    const wirePri = pickAwg(aw_pri_cm2);
    const wireSec = pickAwg(aw_sec_cm2);
    const d_skin_cm = Math.sqrt(pcu100 / (Math.PI * mu0 * Math.max(1e3, f_sw)));

    const r_dc_pri_ohm = (pcu100 * mlt_cm * n_pri) / wirePri.area_cm2;
    const r_dc_sec_ohm = (pcu100 * mlt_cm * n_sec) / wireSec.area_cm2;
    const r_ac_pri_ohm = (wirePri.dia_cm / 2.0) < d_skin_cm ? r_dc_pri_ohm : (wirePri.dia_cm / d_skin_cm) * r_dc_pri_ohm;
    const r_ac_sec_ohm = (wireSec.dia_cm / 2.0) < d_skin_cm ? r_dc_sec_ohm : (wireSec.dia_cm / d_skin_cm) * r_dc_sec_ohm;
    const b_pk_T = ((l_m_H * i_pk) / (n_pri * ae_cm2)) * 1e4;
    const window_util = (n_pri * wirePri.area_cm2 + n_sec * wireSec.area_cm2) / wa_cm2;

    return {
      kg_min_cm5,
      core,
      isCustomCore: hasCustomCore,
      oversizedNeeded: kg_min_cm5 > FERRITE_CORES[FERRITE_CORES.length - 1].kg_cm5,
      b_max_mT: bMaxUsed * 1000.0,
      b_pk_mT: Number((b_pk_T * 1000.0).toFixed(1)),
      k_u_used: kuUsed,
      window_util,
      l_gap_mm,
      n_pri_min,
      n_pri,
      n_sec,
      alpha_pri,
      alpha_sec,
      aw_pri_cm2,
      aw_sec_cm2,
      awg_pri: wirePri.awg,
      awg_sec: wireSec.awg,
      d_skin_mm: d_skin_cm * 10.0,
      r_dc_pri_mohm: r_dc_pri_ohm * 1000.0,
      r_dc_sec_mohm: r_dc_sec_ohm * 1000.0,
      r_ac_pri_mohm: r_ac_pri_ohm * 1000.0,
      r_ac_sec_mohm: r_ac_sec_ohm * 1000.0
    };
  }

  const suite = {
    register(calcDef) {
      if (!calcDef || !calcDef.id) {
        throw new Error('Calculator definition must include an id.');
      }
      calculators.set(calcDef.id, calcDef);
    },
    get(id) {
      return calculators.get(id) || null;
    },
    list() {
      return Array.from(calculators.values());
    },
    standards,
    designMagnetics,
    escapeHtml,
    numOr,
    renderExpandableRows,
    renderBomExpandableRows
  };

  global.CalculatorSuite = suite;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = suite;
  }
})(typeof window !== 'undefined' ? window : globalThis);

