/**
 * js/chart.js - Engineering SVG Plotters with Adaptive Scaling & Zoom Support
 */
(function (global) {
  const HALO = 'paint-order:stroke; stroke:#ffffff; stroke-width:4px; stroke-linejoin:round;';

  function niceStep(span, targetTicks = 7) {
    const raw = span / Math.max(2, targetTicks);
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, raw))));
    const norm = raw / mag;
    if (norm <= 1.2) return 1 * mag;
    if (norm <= 2.2) return 2 * mag;
    if (norm <= 2.8) return 2.5 * mag;
    if (norm <= 5.5) return 5 * mag;
    return 10 * mag;
  }

  function renderGainChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.curve || chartConfig.curve.length === 0) return;

    const curve = chartConfig.curve;
    const mgMin = chartConfig.mgMin;
    const mgMax = chartConfig.mgMax;

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const fnMin = curve[0].fn;
    const fnMax = curve[curve.length - 1].fn;
    const minDataGain = Math.min(
      ...curve.map(p => p.gain),
      mgMin * 0.85,
      chartConfig.mgNoLoadInf ? chartConfig.mgNoLoadInf * 0.88 : 0.4,
      0.25
    );
    const maxDataGain = Math.min(
      10.0,
      Math.max(...curve.map(p => p.gain), (chartConfig.gainPeak || 1.5) * 1.12, mgMax * 1.18, 1.6)
    );

    const yStep = maxDataGain <= 2.2 ? 0.2 : (maxDataGain <= 3.6 ? 0.4 : niceStep(maxDataGain - 0.2, 6));
    const minGain = Math.max(0.0, Math.floor(minDataGain / yStep) * yStep);
    const maxGain = Math.ceil(maxDataGain / yStep) * yStep;

    const xSpan = Math.max(0.1, fnMax - fnMin);
    const xStep = xSpan <= 2.4 ? 0.2 : (xSpan <= 3.6 ? 0.4 : 0.5);

    const scaleX = fn => padL + ((Math.min(fnMax, Math.max(fnMin, fn)) - fnMin) / xSpan) * plotW;
    const scaleY = g => padT + (1.0 - (Math.min(maxGain, Math.max(minGain, g)) - minGain) / (maxGain - minGain)) * plotH;

    const xTicks = [];
    const xStart = Math.ceil(fnMin / xStep) * xStep;
    for (let x = xStart; x <= fnMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(2)));
    }
    if (!xTicks.some(t => Math.abs(t - 1.0) < 1e-4) && 1.0 >= fnMin && 1.0 <= fnMax) {
      xTicks.push(1.0);
      xTicks.sort((a, b) => a - b);
    }

    const yTicks = [];
    for (let y = minGain + yStep; y <= maxGain + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(2)));
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        const isRes = Math.abs(v - 1.0) < 1e-6;
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="${isRes ? '#9ca3af' : '#eef2f6'}" stroke-width="${isRes ? '1.3' : '1'}" ${isRes ? 'stroke-dasharray="3,3"' : ''}/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isUnity = Math.abs(v - 1.0) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isUnity ? '#cbd5e1' : '#eef2f6'}" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    let zcsShadeHtml = '';
    if (chartConfig.fnPeak && chartConfig.fnPeak > fnMin) {
      const xPeak = scaleX(Math.min(fnMax, chartConfig.fnPeak));
      const shadeW = Math.max(0, xPeak - padL);
      if (shadeW > 6) {
        const zcsText = shadeW >= 72 ? 'ZCS Zone' : (shadeW >= 28 ? 'ZCS' : '');
        zcsShadeHtml =
          `<rect x="${padL}" y="${padT}" width="${shadeW.toFixed(1)}" height="${plotH}" fill="rgba(185, 28, 28, 0.055)"/>` +
          `<line x1="${xPeak.toFixed(1)}" y1="${padT}" x2="${xPeak.toFixed(1)}" y2="${padT + plotH}" stroke="#dc2626" stroke-width="1.1" stroke-dasharray="2,3" opacity="0.7"/>` +
          (zcsText ? `<text x="${(padL + shadeW / 2).toFixed(1)}" y="${padT + plotH - 12}" text-anchor="middle" fill="#b91c1c" font-size="${fs}" font-weight="600" style="${HALO}">${zcsText}</text>` : '');
      }
    }

    let pathD = '';
    let mainPen = false;
    curve.forEach((pt, idx) => {
      if (pt.gain > maxGain) {
        if (mainPen && idx > 0 && curve[idx - 1].gain <= maxGain) {
          const prev = curve[idx - 1];
          const t = (maxGain - prev.gain) / (pt.gain - prev.gain);
          const fnCross = prev.fn + t * (pt.fn - prev.fn);
          pathD += `L${scaleX(fnCross).toFixed(1)},${scaleY(maxGain).toFixed(1)}`;
        }
        mainPen = false;
        return;
      }
      if (!mainPen && idx > 0 && curve[idx - 1].gain > maxGain) {
        const prev = curve[idx - 1];
        const t = (maxGain - prev.gain) / (pt.gain - prev.gain);
        const fnCross = prev.fn + t * (pt.fn - prev.fn);
        pathD += `M${scaleX(fnCross).toFixed(1)},${scaleY(maxGain).toFixed(1)}`;
        mainPen = true;
      }
      const x = scaleX(pt.fn);
      const y = scaleY(pt.gain);
      pathD += (mainPen ? 'L' : 'M') + `${x.toFixed(1)},${y.toFixed(1)}`;
      mainPen = true;
    });

    // Plot only inductive branch of No-Load Gain (fn > fn_pole) with top-axis border clipping
    let noLoadPathD = '';
    const fnPole = chartConfig.l_n ? (1.0 / Math.sqrt(1.0 + chartConfig.l_n)) : 0.316;
    const nlPts = curve.filter(pt => typeof pt.noLoadGain === 'number' && pt.fn > fnPole * 1.02);
    let nlPen = false;
    nlPts.forEach((pt, idx) => {
      if (pt.noLoadGain > maxGain) {
        nlPen = false;
        return;
      }
      if (!nlPen && idx > 0 && nlPts[idx - 1].noLoadGain > maxGain) {
        const prev = nlPts[idx - 1];
        const t = (maxGain - prev.noLoadGain) / (pt.noLoadGain - prev.noLoadGain);
        const fnCross = prev.fn + t * (pt.fn - prev.fn);
        noLoadPathD += `M${scaleX(fnCross).toFixed(1)},${scaleY(maxGain).toFixed(1)}`;
        nlPen = true;
      }
      const x = scaleX(pt.fn);
      const y = scaleY(pt.noLoadGain);
      noLoadPathD += (nlPen ? 'L' : 'M') + `${x.toFixed(1)},${y.toFixed(1)}`;
      nlPen = true;
    });

    // Plot ZPA inductive-capacitive ridge M_Z(fn) when provided
    let zpaPathD = '';
    const zpaPts = curve.filter(pt => typeof pt.zpaGain === 'number' && pt.fn > fnPole * 1.02 && pt.fn <= 1.02);
    let zpaPen = false;
    zpaPts.forEach((pt, idx) => {
      if (pt.zpaGain > maxGain) {
        zpaPen = false;
        return;
      }
      if (!zpaPen && idx > 0 && zpaPts[idx - 1].zpaGain > maxGain) {
        const prev = zpaPts[idx - 1];
        const t = (maxGain - prev.zpaGain) / (pt.zpaGain - prev.zpaGain);
        const fnCross = prev.fn + t * (pt.fn - prev.fn);
        zpaPathD += `M${scaleX(fnCross).toFixed(1)},${scaleY(maxGain).toFixed(1)}`;
        zpaPen = true;
      }
      zpaPathD += (zpaPen ? 'L' : 'M') + `${scaleX(pt.fn).toFixed(1)},${scaleY(pt.zpaGain).toFixed(1)}`;
      zpaPen = true;
    });

    const yMgMax = scaleY(mgMax);
    const yMgMaxLbl = Math.min(padT + plotH - 4, Math.max(padT + 10, yMgMax + 3.5));
    const yMgMin = scaleY(mgMin);
    const mgClose = Math.abs(yMgMax - yMgMin) < 16;
    const clampR = y => Math.min(padT + plotH - 4, Math.max(padT + 10, y));
    const yMgMaxLabel = clampR(mgClose ? Math.min(yMgMax, yMgMin) - 5 : yMgMax + 3.5);
    const yMgMinLabel = clampR(mgClose ? Math.max(yMgMax, yMgMin) + 12 : yMgMin + 3.5);

    let markersHtml = '';
    const peakX = (chartConfig.fnPeak && chartConfig.fnPeak >= fnMin && chartConfig.fnPeak <= fnMax) ? scaleX(chartConfig.fnPeak) : null;
    const minX = (chartConfig.fnMinOp && chartConfig.fnMinOp >= fnMin && chartConfig.fnMinOp <= fnMax) ? scaleX(chartConfig.fnMinOp) : null;

    if (minX !== null) {
      const my = scaleY(chartConfig.gainAtFnMin ?? mgMax);
      const flip = minX > padL + plotW - 150;
      const ly = my < padT + 26 ? my + 18 : my - 11;
      markersHtml +=
        `<circle cx="${minX.toFixed(1)}" cy="${my.toFixed(1)}" r="4.8" fill="#b91c1c" stroke="#ffffff" stroke-width="1.6"/>` +
        `<text x="${(flip ? minX - 9 : minX + 9).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${flip ? 'end' : 'start'}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">fsw(min) ${chartConfig.fswMinKhz.toFixed(1)} kHz</text>`;
    }
    if (chartConfig.fnMaxOp && chartConfig.fnMaxOp >= fnMin && chartConfig.fnMaxOp <= fnMax) {
      const mx = scaleX(chartConfig.fnMaxOp);
      const my = scaleY(chartConfig.gainAtFnMax ?? mgMin);
      const flip = mx > padL + plotW - 155;
      // Place above-right in open whitespace above downward-sloping curves
      const ly = Math.max(padT + 14, my - 11);
      markersHtml +=
        `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.8" fill="#15803d" stroke="#ffffff" stroke-width="1.6"/>` +
        `<text x="${(flip ? mx - 9 : mx + 9).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${flip ? 'end' : 'start'}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">fsw(max) ${chartConfig.fswMaxKhz.toFixed(1)} kHz</text>`;
    }
    if (peakX !== null && chartConfig.gainPeak) {
      const py = scaleY(chartConfig.gainPeak);
      const nearMinRight = minX !== null && (minX - peakX) < 115;
      const flipPeakLeft = nearMinRight && (peakX - padL > 75);
      const pkAnchor = flipPeakLeft ? 'end' : 'start';
      const pkTextX = flipPeakLeft ? peakX - 8 : peakX + 8;
      const pkTextY = Math.max(padT + 15, py < padT + 22 ? py + 15 : py - 7);
      markersHtml +=
        `<circle cx="${peakX.toFixed(1)}" cy="${py.toFixed(1)}" r="4.2" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.5"/>` +
        `<text x="${pkTextX.toFixed(1)}" y="${pkTextY.toFixed(1)}" text-anchor="${pkAnchor}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">Peak ${chartConfig.gainPeak.toFixed(2)}</text>`;
    }

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${zcsShadeHtml}
      ${gridHtml}
      ${noLoadPathD ? `<path d="${noLoadPathD}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2 : 1.7}" stroke-dasharray="5,3"/>` : ''}
      ${zpaPathD ? `<path d="${zpaPathD}" fill="none" stroke="#d97706" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="3,3"/>` : ''}
      <line x1="${padL}" y1="${yMgMax.toFixed(1)}" x2="${padL + plotW}" y2="${yMgMax.toFixed(1)}" stroke="#b91c1c" stroke-width="1.4" stroke-dasharray="4,4"/>
      <text x="${padL + plotW + 8}" y="${yMgMaxLabel.toFixed(1)}" text-anchor="start" fill="#b91c1c" font-size="${fs}" font-weight="700">Mg_max ${mgMax.toFixed(3)}</text>
      <line x1="${padL}" y1="${yMgMin.toFixed(1)}" x2="${padL + plotW}" y2="${yMgMin.toFixed(1)}" stroke="#15803d" stroke-width="1.4" stroke-dasharray="4,4"/>
      <text x="${padL + plotW + 8}" y="${yMgMinLabel.toFixed(1)}" text-anchor="start" fill="#15803d" font-size="${fs}" font-weight="700">Mg_min ${mgMin.toFixed(3)}</text>
      <path d="${pathD}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.8 : 2.4}"/>
      ${markersHtml}
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Frequency fn = fsw / f0</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Voltage Gain Mg</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Loaded Gain Mg(fn)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>No-Load Gain (Qe = 0)</span>
        ${zpaPathD ? '<span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #d97706;"></span>Inductive ZVS Ridge M_Z(fn)</span>' : ''}
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #b91c1c;"></span>Mg_max (${mgMax.toFixed(3)})</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>Mg_min (${mgMin.toFixed(3)})</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #dc2626;"></span>ZCS Boundary (Peak)</span>
      `;
    }
  }

  function renderPeakGainChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.peakCurves || chartConfig.peakCurves.length === 0) return;

    const peakCurves = chartConfig.peakCurves;
    const mgMax = chartConfig.mgMax;
    const activeLn = chartConfig.l_n;
    const activeQe = chartConfig.q_e;
    const activePeak = chartConfig.gainPeak;

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const firstQe = peakCurves[0].points[0]?.qe ?? 0.05;
    const qeMin = (activeQe > 0 && activeQe < 0.15) ? Math.min(0.05, firstQe) : 0.15;
    const qeMax = activeQe > 1.50 ? Math.ceil(activeQe / 0.3) * 0.3 : 1.50;
    const gainMin = 1.0;
    const rawGainMax = Math.max(3.0, mgMax * 1.15, (activePeak <= 10.0 ? activePeak * 1.12 : 3.0));
    const yStep = rawGainMax <= 3.2 ? 0.2 : (rawGainMax <= 4.5 ? 0.4 : niceStep(rawGainMax - gainMin, 7));
    const gainMax = rawGainMax <= 3.0 ? 3.0 : Math.ceil((rawGainMax - gainMin) / yStep) * yStep + gainMin;

    const scaleX = qe => padL + ((Math.min(qeMax, Math.max(qeMin, qe)) - qeMin) / (qeMax - qeMin)) * plotW;
    const scaleY = g => padT + (1.0 - (Math.min(gainMax, Math.max(gainMin, g)) - gainMin) / (gainMax - gainMin)) * plotH;

    const xTicks = [];
    const xStep = (qeMax - qeMin) <= 1.5 ? 0.15 : niceStep(qeMax - qeMin, 8);
    for (let x = qeMin; x <= qeMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(2)));
    }
    const yTicks = [];
    for (let y = gainMin; y <= gainMax + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(2)));
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(2)}</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const palette = [
      '#0284c7', '#dc2626', '#16a34a', '#9333ea',
      '#0891b2', '#ea580c', '#4f46e5', '#65a30d',
      '#b45309', '#1d4ed8', '#334155', '#0f766e'
    ];

    const curvePathsHtml = peakCurves.map((c, idx) => {
      const color = c.isActive ? '#1d4ed8' : palette[idx % palette.length];
      let d = '';
      let penDown = false;
      const pts = c.points.filter(p => p.qe >= qeMin - 1e-6 && p.qe <= qeMax + 1e-6);
      pts.forEach((pt, pIdx) => {
        if (pt.peakGain > gainMax) {
          penDown = false;
          return;
        }
        if (!penDown && pIdx > 0 && pts[pIdx - 1].peakGain > gainMax) {
          const prev = pts[pIdx - 1];
          const t = (gainMax - prev.peakGain) / (pt.peakGain - prev.peakGain);
          const qeCross = prev.qe + t * (pt.qe - prev.qe);
          d += `M${scaleX(qeCross).toFixed(1)},${scaleY(gainMax).toFixed(1)}`;
          penDown = true;
        }
        const x = scaleX(pt.qe);
        const y = scaleY(pt.peakGain);
        d += (penDown ? 'L' : 'M') + `${x.toFixed(1)},${y.toFixed(1)}`;
        penDown = true;
      });
      const sw = c.isActive ? (isLarge ? '3' : '2.6') : (isLarge ? '1.5' : '1.3');
      const op = c.isActive ? '1' : '0.72';
      const dash = (!c.isActive && c.ln % 1 !== 0) ? 'stroke-dasharray="4,3"' : '';
      return d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}" opacity="${op}" ${dash}/>` : '';
    }).join('');

    const yMgMax = scaleY(mgMax);
    const yMgMaxLbl = Math.min(padT + plotH - 4, Math.max(padT + 10, yMgMax + 3.5));
    let activeMarkerHtml = '';
    if (activeQe > 0 && activePeak >= gainMin) {
      const mx = scaleX(activeQe);
      const my = scaleY(Math.min(gainMax, activePeak));
      const pass = activePeak >= mgMax;
      const dotColor = pass ? '#15803d' : '#b91c1c';
      const flipX = mx > padL + plotW - 190;
      const pushDown = my < padT + 26;
      activeMarkerHtml =
        `<line x1="${mx.toFixed(1)}" y1="${padT}" x2="${mx.toFixed(1)}" y2="${padT + plotH}" stroke="${dotColor}" stroke-width="1.1" stroke-dasharray="2,3" opacity="0.65"/>` +
        `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="5.2" fill="${dotColor}" stroke="#ffffff" stroke-width="1.7"/>` +
        `<text x="${(flipX ? mx - 10 : mx + 10).toFixed(1)}" y="${(pushDown ? my + 18 : my - 9).toFixed(1)}" text-anchor="${flipX ? 'end' : 'start'}" fill="${dotColor}" font-size="${fs}" font-weight="700" style="${HALO}">Ln=${activeLn.toFixed(1)}, Qe=${activeQe.toFixed(2)} (Mg_pk=${activePeak.toFixed(2)})</text>`;
    }

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      ${curvePathsHtml}
      <line x1="${padL}" y1="${yMgMax.toFixed(1)}" x2="${padL + plotW}" y2="${yMgMax.toFixed(1)}" stroke="#ea580c" stroke-width="1.6" stroke-dasharray="5,4"/>
      <text x="${padL + plotW + 8}" y="${yMgMaxLbl.toFixed(1)}" text-anchor="start" fill="#ea580c" font-size="${fs}" font-weight="700">Mg_max ${mgMax.toFixed(3)}</text>
      ${activeMarkerHtml}
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Quality Factor (Qe)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Attainable Peak Gain Mg(peak)</text>
    `;

    if (legendEl) {
      const sampleLabels = peakCurves.map((c, idx) => {
        const color = c.isActive ? '#1d4ed8' : palette[idx % palette.length];
        const dash = (!c.isActive && c.ln % 1 !== 0) ? 'border-top: 1.8px dashed ' + color : 'background: ' + color;
        const label = c.isActive ? `<strong>Ln = ${c.ln} (Active)</strong>` : `Ln = ${c.ln}`;
        return `<span class="legend-item"><span class="legend-swatch" style="${dash};"></span>${label}</span>`;
      }).join('');
      legendEl.innerHTML = sampleLabels +
        `<span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #ea580c;"></span>Required Mg_max</span>`;
    }
  }

  function renderPfcStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.stressCurve || chartConfig.stressCurve.length === 0) return;

    const curve = chartConfig.stressCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vac;
    const xMax = curve[curve.length - 1].vac;
    const xSpan = Math.max(1, xMax - xMin);
    const maxI = Math.max(...curve.map(p => p.i_l_pk), chartConfig.iLpkMax || 0, 1.0);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.12) / yStep) * yStep;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleY = iVal => padT + (1.0 - Math.min(yMax, Math.max(0, iVal)) / yMax) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(1)));
    }
    const yTicks = [];
    for (let y = yStep; y <= yMax + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(2)));
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const buildPath = key => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vac).toFixed(1)},${scaleY(p[key]).toFixed(1)}`
    ).join('');

    const pkPt = curve.reduce((best, pt) => (pt.i_l_pk > best.i_l_pk ? pt : best), curve[0]);
    const dsPt = curve.reduce((best, pt) => (pt.i_ds_rms > best.i_ds_rms ? pt : best), curve[0]);
    const yLimLpk = scaleY(chartConfig.iLpkMax);

    let highMinLine = '';
    if (chartConfig.vacHighMin > xMin + 5 && chartConfig.vacHighMin < xMax - 5) {
      const hx = scaleX(chartConfig.vacHighMin).toFixed(1);
      highMinLine =
        `<line x1="${hx}" y1="${padT}" x2="${hx}" y2="${padT + plotH}" stroke="#9ca3af" stroke-width="1.2" stroke-dasharray="3,3"/>` +
        `<text x="${Number(hx) + 6}" y="${padT + plotH - 10}" fill="#4b5563" font-size="${fs}" font-weight="600" style="${HALO}">High-line ${chartConfig.vacHighMin.toFixed(0)}V</text>`;
    }

    const pkX = scaleX(pkPt.vac);
    const pkY = scaleY(pkPt.i_l_pk);
    const dsX = scaleX(dsPt.vac);
    const dsY = scaleY(dsPt.i_ds_rms);
    const pkFlip = pkX > padL + plotW - 150;
    const dsFlip = dsX > padL + plotW - 150;
    const yLimLbl = Math.min(padT + plotH - 4, Math.max(padT + 10, yLimLpk + 3.5));

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      ${highMinLine}
      <line x1="${padL}" y1="${yLimLpk.toFixed(1)}" x2="${padL + plotW}" y2="${yLimLpk.toFixed(1)}" stroke="#b91c1c" stroke-width="1.3" stroke-dasharray="4,4"/>
      <text x="${padL + plotW + 8}" y="${yLimLbl.toFixed(1)}" text-anchor="start" fill="#b91c1c" font-size="${fs}" font-weight="700">I_L_pk ${chartConfig.iLpkMax.toFixed(2)}A</text>
      <path d="${buildPath('i_l_pk')}" fill="none" stroke="#b91c1c" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('i_in_rms')}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <path d="${buildPath('i_ds_rms')}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}" stroke-dasharray="5,3"/>
      <circle cx="${pkX.toFixed(1)}" cy="${pkY.toFixed(1)}" r="4.6" fill="#b91c1c" stroke="#ffffff" stroke-width="1.5"/>
      <text x="${(pkFlip ? pkX - 9 : pkX + 9).toFixed(1)}" y="${Math.max(padT + 14, pkY - 9).toFixed(1)}" text-anchor="${pkFlip ? 'end' : 'start'}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">I_L_pk ${pkPt.i_l_pk.toFixed(2)} A @ ${pkPt.vac.toFixed(0)}V</text>
      <circle cx="${dsX.toFixed(1)}" cy="${dsY.toFixed(1)}" r="4.6" fill="#15803d" stroke="#ffffff" stroke-width="1.5"/>
      <text x="${(dsFlip ? dsX - 9 : dsX + 9).toFixed(1)}" y="${Math.min(padT + plotH - 8, dsY + 17).toFixed(1)}" text-anchor="${dsFlip ? 'end' : 'start'}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_ds_rms ${dsPt.i_ds_rms.toFixed(2)} A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">AC Mains Input Voltage (VAC RMS)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Inductor &amp; Switch Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>Peak Inductor I_L_pk</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Input AC RMS I_in_rms</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>MOSFET RMS I_ds_rms</span>
      `;
    }
  }

  function renderPfcHoldupChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.holdupCurve || chartConfig.holdupCurve.length === 0) return;

    const curve = chartConfig.holdupCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const cMinAxis = curve[0].c_uF;
    const cMaxAxis = curve[curve.length - 1].c_uF;
    const xSpan = Math.max(1, cMaxAxis - cMinAxis);
    const maxT = Math.max(...curve.map(p => p.t_hold_ms), chartConfig.tHoldupTargetMs * 1.2, 10);
    const yStep = niceStep(maxT, 6);
    const yMax = Math.ceil(maxT / yStep) * yStep;

    const rawMaxDv = Math.max(...curve.map(p => p.dv_2f_pp), chartConfig.dv2fBudgetVpp * 1.1, 10);
    const dvStep = niceStep(rawMaxDv, 5);
    const maxDv = Math.ceil(rawMaxDv / dvStep) * dvStep;
    const scaleX = c => padL + ((Math.min(cMaxAxis, Math.max(cMinAxis, c)) - cMinAxis) / xSpan) * plotW;
    const scaleY = t => padT + (1.0 - Math.min(yMax, Math.max(0, t)) / yMax) * plotH;
    const scaleDv = dv => padT + (1.0 - Math.min(maxDv, Math.max(0, dv)) / maxDv) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(cMinAxis / xStep) * xStep; x <= cMaxAxis + 1e-6; x += xStep) {
      xTicks.push(Math.round(x));
    }
    const yTicks = [];
    for (let y = yStep; y <= yMax + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(1)));
    }
    const dvTicks = [];
    for (let dv = dvStep; dv <= maxDv + 1e-6; dv += dvStep) {
      dvTicks.push(Number(dv.toFixed(1)));
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v}</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...dvTicks.map(v => {
        const y = scaleDv(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#ea580c" font-size="${fs}">${v.toFixed(0)} Vpp</text>`;
      })
    ].join('');

    const holdPath = curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.c_uF).toFixed(1)},${scaleY(p.t_hold_ms).toFixed(1)}`
    ).join('');
    const ripplePath = curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.c_uF).toFixed(1)},${scaleDv(p.dv_2f_pp).toFixed(1)}`
    ).join('');

    const yTarget = scaleY(chartConfig.tHoldupTargetMs);
    const xMinReq = scaleX(chartConfig.cMinUf);
    const cx = scaleX(chartConfig.cChosenUf);
    const cy = scaleY(chartConfig.tHoldupActualMs);
    const pass = chartConfig.cChosenUf >= chartConfig.cMinUf * 0.999;
    const dotCol = pass ? '#15803d' : '#b91c1c';
    const flip = cx > padL + plotW - 190;

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <line x1="${padL}" y1="${yTarget.toFixed(1)}" x2="${padL + plotW}" y2="${yTarget.toFixed(1)}" stroke="#b91c1c" stroke-width="1.3" stroke-dasharray="4,4"/>
      <text x="${padL + 8}" y="${Math.max(padT + 14, yTarget - 6).toFixed(1)}" text-anchor="start" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">Target ${chartConfig.tHoldupTargetMs.toFixed(0)} ms</text>
      <line x1="${xMinReq.toFixed(1)}" y1="${padT}" x2="${xMinReq.toFixed(1)}" y2="${padT + plotH}" stroke="#6b7280" stroke-width="1.2" stroke-dasharray="3,3"/>
      <text x="${(xMinReq + 6).toFixed(1)}" y="${padT + 15}" fill="#4b5563" font-size="${fs}" font-weight="600" style="${HALO}">C_min ${chartConfig.cMinUf.toFixed(0)} uF</text>
      <path d="${holdPath}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.3}"/>
      <path d="${ripplePath}" fill="none" stroke="#ea580c" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="5,3"/>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.0" fill="${dotCol}" stroke="#ffffff" stroke-width="1.6"/>
      <text x="${(flip ? cx - 9 : cx + 9).toFixed(1)}" y="${Math.max(padT + 14, cy - 10).toFixed(1)}" text-anchor="${flip ? 'end' : 'start'}" fill="${dotCol}" font-size="${fs}" font-weight="700" style="${HALO}">${chartConfig.cChosenUf.toFixed(0)} uF (${chartConfig.tHoldupActualMs.toFixed(1)} ms | ${chartConfig.dv2fChosenVpp.toFixed(1)} Vpp)</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Bulk Output Capacitance C_out (uF)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Hold-Up Time (ms)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#ea580c" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">2f Ripple (Vpp)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Hold-Up Time (Left Axis, ms)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #ea580c;"></span>2f Peak-Peak Ripple (Right Axis, Vpp)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #b91c1c;"></span>Target ${chartConfig.tHoldupTargetMs.toFixed(0)} ms</span>
      `;
    }
  }

  function renderFlyBuckStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.stressCurve || chartConfig.stressCurve.length === 0) return;

    const curve = chartConfig.stressCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vin;
    const xMax = curve[curve.length - 1].vin;
    const xSpan = Math.max(0.5, xMax - xMin);
    const maxI = Math.max(...curve.map(p => Math.max(p.i_pri_pospk, p.i_pri_sink_mag || 0, p.i_d1_pk)), 0.5);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.12) / yStep) * yStep;

    const maxD = Math.max(60, Math.ceil(Math.max(...curve.map(p => p.d_pct), 55) / 10) * 10);
    const dStep = maxD <= 60 ? 15 : 20;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleY = iVal => padT + (1.0 - Math.min(yMax, Math.max(0, iVal)) / yMax) * plotH;
    const scaleD = d => padT + (1.0 - Math.min(maxD, Math.max(0, d)) / maxD) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(1)));
    }
    const yTicks = [];
    for (let y = yStep; y <= yMax + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(2)));
    }
    const dTicks = [];
    for (let d = dStep; d <= maxD + 1e-6; d += dStep) {
      dTicks.push(d);
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      }),
      ...dTicks.map(d => {
        const y = scaleD(d).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${d}%</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');

    const posPeakPt = curve.reduce((b, pt) => (pt.i_pri_pospk > b.i_pri_pospk ? pt : b), curve[0]);
    const negPeakPt = curve.reduce((b, pt) => ((pt.i_pri_sink_mag || 0) > (b.i_pri_sink_mag || 0) ? pt : b), curve[0]);
    const yD50 = scaleD(50);
    const posRightEdge = scaleX(posPeakPt.vin) > padL + plotW - 140;
    const negRightEdge = scaleX(negPeakPt.vin) > padL + plotW - 140;
    const sinkMag = negPeakPt.i_pri_sink_mag || 0;

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <line x1="${padL}" y1="${yD50.toFixed(1)}" x2="${padL + plotW}" y2="${yD50.toFixed(1)}" stroke="#9ca3af" stroke-width="1.1" stroke-dasharray="3,3"/>
      <text x="${padL + plotW - 8}" y="${Math.max(padT + 14, yD50 - 5).toFixed(1)}" text-anchor="end" fill="#6b7280" font-size="${fs}" style="${HALO}">50% Max Duty Guideline</text>
      <path d="${buildPath('i_pri_pospk', scaleY)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('i_pri_sink_mag', scaleY)}" fill="none" stroke="#b91c1c" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <path d="${buildPath('i_d1_pk', scaleY)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}" stroke-dasharray="5,3"/>
      <path d="${buildPath('d_pct', scaleD)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="2,3"/>
      <circle cx="${scaleX(posPeakPt.vin).toFixed(1)}" cy="${scaleY(posPeakPt.i_pri_pospk).toFixed(1)}" r="4.6" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.5"/>
      <text x="${(posRightEdge ? scaleX(posPeakPt.vin) - 8 : scaleX(posPeakPt.vin) + 8).toFixed(1)}" y="${Math.max(padT + 14, scaleY(posPeakPt.i_pri_pospk) - 8).toFixed(1)}" text-anchor="${posRightEdge ? 'end' : 'start'}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">+I_pk ${posPeakPt.i_pri_pospk.toFixed(2)}A</text>
      <circle cx="${scaleX(negPeakPt.vin).toFixed(1)}" cy="${scaleY(sinkMag).toFixed(1)}" r="4.5" fill="#b91c1c" stroke="#ffffff" stroke-width="1.5"/>
      <text x="${(negRightEdge ? scaleX(negPeakPt.vin) - 8 : scaleX(negPeakPt.vin) + 8).toFixed(1)}" y="${(sinkMag < yMax * 0.12 ? Math.max(padT + 14, scaleY(sinkMag) - 8) : Math.min(padT + plotH - 8, scaleY(sinkMag) + 16)).toFixed(1)}" text-anchor="${negRightEdge ? 'end' : 'start'}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">${sinkMag > 0 ? `|-I_pk| ${sinkMag.toFixed(2)}A` : 'No LS Sink (0.00A)'}</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">DC Input Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Peak Current Magnitude (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Duty Cycle D (%)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary +I_pk</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>LS Sink Current max(0, -I_negpk)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>Secondary Diode I_D1_pk</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Duty Cycle D (Right Axis)</span>
      `;
    }
  }

  function renderFlyBuckWaveformChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveformOp) return;

    const op = chartConfig.waveformOp;
    const d = op.d;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxI = Math.max(op.i_pri_pospk, op.i_d1_pk, 0.5);
    const minI = Math.min(0, op.i_lm_val, op.i_pri_negpk);
    const yStep = niceStep(maxI - minI, 6);
    const yMin = Math.floor((minI * 1.15) / yStep) * yStep;
    const yMax = Math.ceil((maxI * 1.15) / yStep) * yStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = iVal => padT + (1.0 - (Math.min(yMax, Math.max(yMin, iVal)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) {
        yTicks.push(Number(y.toFixed(2)));
      }
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + d);
      const rectW = x1 - x0;
      const qLabel = rectW >= 40 ? 'Q1 ON' : (rectW >= 20 ? 'Q1' : '');
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${rectW.toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` +
             (qLabel ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">${qLabel}</text>` : '');
    }).join('');

    // Magnetizing current I_m across 2 switching cycles
    const lmPts = [
      [0, op.i_lm_val], [d, op.i_pri_pospk],
      [1, op.i_lm_val], [1 + d, op.i_pri_pospk],
      [2, op.i_lm_val]
    ];
    const lmPath = lmPts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');

    // Primary winding current I_pri (follows I_m during Q1 ON, ramps to I_pri_negpk across Q2 ON)
    const priPts = [
      [0, op.i_lm_val], [d, op.i_pri_pospk], [1.0, op.i_pri_negpk],
      [1.0, op.i_lm_val], [1 + d, op.i_pri_pospk], [2.0, op.i_pri_negpk]
    ];
    const priPath = priPts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');

    // Secondary diode current I_D1 (ramps from 0 at Q1 turn-off across 1 - D)
    const d1Pts = [
      [0, 0], [d, 0], [1.0, op.i_d1_pk], [1.0, 0],
      [1 + d, 0], [2.0, op.i_d1_pk], [2.0, 0]
    ];
    const d1Path = d1Pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    const posX = d > 0.35 ? scaleX(d) - 6 : scaleX(d) + 8;
    const posAnchor = d > 0.35 ? 'end' : 'start';
    const d1LabelY = Math.max(padT + 26, scaleY(op.i_d1_pk) - 8);
    let negLabelY = Math.min(padT + plotH - 6, Math.max(padT + 14, scaleY(op.i_pri_negpk) - 8));
    if (Math.abs(negLabelY - d1LabelY) < 18) {
      negLabelY = Math.min(padT + plotH - 6, scaleY(op.i_pri_negpk) + 15);
    }

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${lmPath}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="4,3"/>
      <path d="${priPath}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${d1Path}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <circle cx="${scaleX(d).toFixed(1)}" cy="${scaleY(op.i_pri_pospk).toFixed(1)}" r="4.2" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${posX.toFixed(1)}" y="${Math.max(padT + 26, scaleY(op.i_pri_pospk) - 8).toFixed(1)}" text-anchor="${posAnchor}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">+I_pk ${op.i_pri_pospk.toFixed(2)}A</text>
      <circle cx="${scaleX(1.0).toFixed(1)}" cy="${scaleY(op.i_pri_negpk).toFixed(1)}" r="4.2" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(1.0) + 8).toFixed(1)}" y="${negLabelY.toFixed(1)}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">-I_pk ${op.i_pri_negpk.toFixed(2)}A</text>
      <circle cx="${scaleX(1.0).toFixed(1)}" cy="${scaleY(op.i_d1_pk).toFixed(1)}" r="4.2" fill="#15803d" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(1.0) + 8).toFixed(1)}" y="${d1LabelY.toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_D1(pk) ${op.i_d1_pk.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Winding Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Winding I_pri(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #9ca3af;"></span>Magnetizing I_m(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Diode I_D1(t)</span>
      `;
    }
  }

  function renderFlyBuckCapCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.minOp) return;

    const op = chartConfig.minOp;
    const d = op.d;
    const nsNp = chartConfig.nsNp || 1.0;
    const iSec = chartConfig.iSecOut || 0.5;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    // AC currents at worst-case Vin(min):
    // Primary cap i_C1(t): y_ac -> x_ac during D, then x_ac -> z_ac during 1-D
    const xAc = nsNp * iSec + op.delta_i_lm / 2.0;
    const yAc = nsNp * iSec - op.delta_i_lm / 2.0;
    const zAc = op.i_pri_negpk - (chartConfig.iPriOut || 0);
    // Secondary cap i_C2(t): -I_out2 during D, then -I_out2 -> (I_D1_pk - I_out2) during 1-D
    const a2 = -iSec;
    const b2 = op.i_d1_pk - iSec;

    const maxI = Math.max(xAc, b2, op.i_pri_pospk, 0.4);
    const minI = Math.min(zAc, a2, op.i_pri_negpk, -0.3);
    const yStep = niceStep(maxI - minI, 6);
    const yMin = Math.floor((minI * 1.18) / yStep) * yStep;
    const yMax = Math.ceil((maxI * 1.18) / yStep) * yStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = v => padT + (1.0 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) {
        yTicks.push(Number(y.toFixed(2)));
      }
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + d);
      const rectW = x1 - x0;
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${rectW.toFixed(1)}" height="${plotH}" fill="rgba(185, 28, 28, 0.04)"/>` +
             (rectW >= 40 ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#b91c1c" font-size="${fs}" font-weight="600" style="${HALO}">Q1 ON</text>` : '');
    }).join('');

    const c1Pts = [
      [0, yAc], [d, xAc], [1.0, zAc], [1.0, yAc],
      [1 + d, xAc], [2.0, zAc]
    ];
    const c2Pts = [
      [0, a2], [d, a2], [1.0, b2], [1.0, a2],
      [1 + d, a2], [2.0, b2]
    ];
    const priPts = [
      [0, op.i_lm_val], [d, op.i_pri_pospk], [1.0, op.i_pri_negpk], [1.0, op.i_lm_val],
      [1 + d, op.i_pri_pospk], [2.0, op.i_pri_negpk]
    ];
    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toPath(priPts)}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="4,3"/>
      <path d="${toPath(c1Pts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${toPath(c2Pts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <circle cx="${scaleX(1.0).toFixed(1)}" cy="${scaleY(op.i_pri_negpk).toFixed(1)}" r="4.2" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(1.0) + 8).toFixed(1)}" y="${(Math.abs(scaleY(op.i_pri_negpk) - scaleY(b2)) < 18 ? Math.min(padT + plotH - 6, scaleY(op.i_pri_negpk) + 18) : Math.min(padT + plotH - 6, Math.max(padT + 14, scaleY(op.i_pri_negpk) + 14))).toFixed(1)}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">I_pri(-pk) ${op.i_pri_negpk.toFixed(2)}A</text>
      <circle cx="${scaleX(1.0).toFixed(1)}" cy="${scaleY(b2).toFixed(1)}" r="4.2" fill="#15803d" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(1.0) + 8).toFixed(1)}" y="${Math.max(padT + 24, scaleY(b2) - 8).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">i_C2(pk) +${b2.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Capacitor AC / Winding Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Cap i_C1(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Cap i_C2(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #9ca3af;"></span>Primary Winding I_pri(t)</span>
      `;
    }
  }

  function renderFlyBuckVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.maxOp) return;

    const op = chartConfig.maxOp;
    const d = op.d;
    const vIn = chartConfig.vInMax || op.vin;
    const vPri = chartConfig.vPri || 5.0;
    const vDiodeBlock = chartConfig.vD1Stress || (vIn - vPri);
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxV = Math.max(vIn, vDiodeBlock, 10.0);
    const minV = Math.min(-vPri, -2.0);
    const yStep = niceStep(maxV - minV, 6);
    const yMin = Math.floor((minV * 1.15) / yStep) * yStep;
    const yMax = Math.ceil((maxV * 1.12) / yStep) * yStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = v => padT + (1.0 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) {
        yTicks.push(Number(y.toFixed(1)));
      }
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}V</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + d);
      const rectW = x1 - x0;
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${rectW.toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>`;
    }).join('');

    // Step waveforms across 2 switching cycles at Vin(max)
    const stepWave = (vOn, vOff) => [
      [0, vOff], [0, vOn], [d, vOn], [d, vOff], [1.0, vOff],
      [1.0, vOn], [1 + d, vOn], [1 + d, vOff], [2.0, vOff]
    ].map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');

    const vSwPath = stepWave(vIn, 0);
    const vPriPath = stepWave(vIn - vPri, -vPri);
    const vDiodePath = stepWave(vDiodeBlock, 0);
    const yVdLbl = Math.max(padT + 14, scaleY(vDiodeBlock) - 5);
    let yVswLbl = Math.max(padT + 26, scaleY(vIn) + 12);
    if (Math.abs(yVdLbl - yVswLbl) < 16) {
      yVswLbl = yVdLbl + 16;
    }

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${vSwPath}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${vPriPath}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="3,2"/>
      <path d="${vDiodePath}" fill="none" stroke="#b91c1c" stroke-width="${isLarge ? 2.4 : 2.0}" stroke-dasharray="6,3"/>
      <text x="${(scaleX(d) + 8).toFixed(1)}" y="${yVdLbl.toFixed(1)}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">V_D1 ${vDiodeBlock.toFixed(1)}V</text>
      <text x="${(scaleX(1 + d) + 8).toFixed(1)}" y="${yVswLbl.toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_sw ${vIn.toFixed(0)}V</text>
      <text x="${scaleX(0.55).toFixed(1)}" y="${Math.min(padT + plotH - 6, scaleY(-vPri) + 14).toFixed(1)}" fill="#7c3aed" font-size="${fs}" font-weight="700" style="${HALO}">V_pri -${vPri.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Node &amp; Winding Voltage (V)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Switch Node V_sw(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>Primary Winding V_pri(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>Diode Reverse Voltage V_D(t)</span>
      `;
    }
  }

  function renderPfcLineCycleChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.lineCycleCurve || chartConfig.lineCycleCurve.length === 0) return;

    const curve = chartConfig.lineCycleCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxI = Math.max(...curve.map(p => p.i_upper), 1.0);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.12) / yStep) * yStep;
    const scaleX = deg => padL + (deg / 180.0) * plotW;
    const scaleY = v => padT + (1.0 - Math.min(yMax, Math.max(0, v)) / yMax) * plotH;
    const scaleD = d => padT + (1.0 - Math.min(100, Math.max(0, d)) / 100.0) * plotH;

    const gridHtml = [
      ...[0, 30, 60, 90, 120, 150, 180].map(deg => {
        const x = scaleX(deg).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${deg} deg</text>`;
      }),
      ...Array.from({ length: Math.floor(yMax / yStep) }, (_, i) => Number(((i + 1) * yStep).toFixed(2))).map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      }),
      ...[25, 50, 75, 100].map(d => {
        const y = scaleD(d).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${d}%</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.deg).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');

    const envArea = [
      ...curve.map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(p.deg).toFixed(1)},${scaleY(p.i_upper).toFixed(1)}`),
      ...curve.slice().reverse().map(p => `L${scaleX(p.deg).toFixed(1)},${scaleY(p.i_lower).toFixed(1)}`),
      'Z'
    ].join('');

    const pkPt = curve.reduce((b, pt) => (pt.i_upper > b.i_upper ? pt : b), curve[0]);

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${envArea}" fill="rgba(29, 78, 216, 0.14)" stroke="none"/>
      <path d="${buildPath('i_upper', scaleY)}" fill="none" stroke="#93c5fd" stroke-width="1.3"/>
      <path d="${buildPath('i_lower', scaleY)}" fill="none" stroke="#93c5fd" stroke-width="1.3"/>
      <path d="${buildPath('i_avg', scaleY)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${buildPath('d_pct', scaleD)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="4,3"/>
      <circle cx="${scaleX(pkPt.deg).toFixed(1)}" cy="${scaleY(pkPt.i_upper).toFixed(1)}" r="4.4" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(pkPt.deg) + 8).toFixed(1)}" y="${Math.max(padT + 14, scaleY(pkPt.i_upper) - 7).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_pk ${pkPt.i_upper.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Rectified AC Line Half-Cycle Phase Angle (deg)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Inductor Current (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Boost Duty Cycle D (%)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Sinusoidal I_in(theta)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: rgba(29,78,216,0.28);"></span>HF Inductor Ripple Envelope</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>Instantaneous Duty D(theta)</span>
      `;
    }
  }

  function renderLlcCurrentSweepChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.currentSweep || chartConfig.currentSweep.length === 0) return;

    const curve = chartConfig.currentSweep;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].f_kHz;
    const xMax = curve[curve.length - 1].f_kHz;
    const xSpan = Math.max(5, xMax - xMin);
    const maxI = Math.max(...curve.map(p => p.i_r_rms), 1.0);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.12) / yStep) * yStep;
    const maxV = Math.max(...curve.map(p => p.v_cr_ac), 20.0);
    const vStep = niceStep(maxV * 1.15, 5);
    const vMax = Math.ceil((maxV * 1.12) / vStep) * vStep;

    const scaleX = f => padL + ((f - xMin) / xSpan) * plotW;
    const scaleY = i => padT + (1.0 - Math.min(yMax, Math.max(0, i)) / yMax) * plotH;
    const scaleV = v => padT + (1.0 - Math.min(vMax, Math.max(0, v)) / vMax) * plotH;

    const xStep = niceStep(xSpan, 6);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(0)));
    }
    const yTicks = [];
    for (let y = yStep; y <= yMax + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(1)));
    }
    const vTicks = [];
    for (let v = vStep; v <= vMax + 1e-6; v += vStep) {
      vTicks.push(Number(v.toFixed(0)));
    }

    const gridHtml = [
      ...xTicks.map(f => {
        const x = scaleX(f).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${f} kHz</text>`;
      }),
      ...yTicks.map(i => {
        const y = scaleY(i).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${i.toFixed(1)}</text>`;
      }),
      ...vTicks.map(v => {
        const y = scaleV(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${v}V</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.f_kHz).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');

    const fMinLine = chartConfig.fswMinKhz >= xMin && chartConfig.fswMinKhz <= xMax ? scaleX(chartConfig.fswMinKhz) : null;
    const f0Line = chartConfig.f0Khz >= xMin && chartConfig.f0Khz <= xMax ? scaleX(chartConfig.f0Khz) : null;
    const fMinAnchor = fMinLine !== null && fMinLine > padL + plotW - 75 ? 'end' : 'start';
    const f0Anchor = f0Line !== null && f0Line > padL + plotW - 75 ? 'end' : 'start';

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      ${fMinLine !== null ? `<line x1="${fMinLine.toFixed(1)}" y1="${padT}" x2="${fMinLine.toFixed(1)}" y2="${padT + plotH}" stroke="#b91c1c" stroke-width="1.2" stroke-dasharray="3,3"/><text x="${(fMinAnchor === 'end' ? fMinLine - 6 : fMinLine + 6).toFixed(1)}" y="${padT + 15}" text-anchor="${fMinAnchor}" fill="#b91c1c" font-size="${fs}" font-weight="600" style="${HALO}">f_sw(min)</text>` : ''}
      ${f0Line !== null ? `<line x1="${f0Line.toFixed(1)}" y1="${padT}" x2="${f0Line.toFixed(1)}" y2="${padT + plotH}" stroke="#9ca3af" stroke-width="1.2" stroke-dasharray="3,3"/><text x="${(f0Anchor === 'end' ? f0Line - 6 : f0Line + 6).toFixed(1)}" y="${padT + 30}" text-anchor="${f0Anchor}" fill="#6b7280" font-size="${fs}" font-weight="600" style="${HALO}">f_0</text>` : ''}
      <path d="${buildPath('i_r_rms', scaleY)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('i_pri_rms', scaleY)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${buildPath('i_m_rms', scaleY)}" fill="none" stroke="#b91c1c" stroke-width="${isLarge ? 2.2 : 1.9}"/>
      <path d="${buildPath('v_cr_ac', scaleV)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="2,3"/>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Switching Frequency f_sw (kHz)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary RMS Current (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Resonant Cap AC V_Cr (Vrms)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Resonant Tank I_r(rms)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>Load-Transfer I_pri(rms)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>Magnetizing I_m(rms)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Capacitor AC V_Cr (Right Axis)</span>
      `;
    }
  }

  function renderLlcWaveformChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !(chartConfig.iRRms > 0)) return;

    const iPriPk = (chartConfig.iPriRms || 0) * Math.SQRT2;
    const iMPk = (chartConfig.iMRms || 0) * Math.sqrt(3.0);
    const iOutPk = chartConfig.iOutPeak || 10.0;
    const samples = 120;
    const rawIr = [];
    const rawIm = [];
    const rawSr1 = [];
    const rawSr2 = [];
    let trueIrMax = Math.max(iMPk, 1.0);
    for (let i = 0; i <= samples; i++) {
      const cyc = (2.0 * i) / samples;
      const frac = cyc % 1.0;
      const imVal = frac <= 0.5 ? (-iMPk + 4.0 * iMPk * frac) : (iMPk - 4.0 * iMPk * (frac - 0.5));
      const ipriVal = iPriPk * Math.sin(2.0 * Math.PI * cyc);
      const irVal = imVal + ipriVal;
      trueIrMax = Math.max(trueIrMax, Math.abs(irVal));
      const s = Math.sin(2.0 * Math.PI * cyc);
      rawIr.push([cyc, irVal]);
      rawIm.push([cyc, imVal]);
      rawSr1.push([cyc, s > 0 ? iOutPk * s : 0]);
      rawSr2.push([cyc, s < 0 ? iOutPk * (-s) : 0]);
    }
    const peakIrSample = rawIr.reduce((b, pt) => (pt[1] > b[1] ? pt : b), rawIr[0]);

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const priMax = trueIrMax;
    const yPriStep = niceStep(priMax * 2.2, 6);
    const yPriMin = -Math.ceil((priMax * 1.15) / yPriStep) * yPriStep;
    const yPriMax = Math.ceil((priMax * 1.15) / yPriStep) * yPriStep;
    const secMax = Math.max(iOutPk, 1.0);
    const ySecStep = niceStep(secMax * 1.15, 5);
    const ySecMax = Math.ceil((secMax * 1.12) / ySecStep) * ySecStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = v => padT + (1.0 - (v - yPriMin) / (yPriMax - yPriMin)) * plotH;
    const scaleSec = v => padT + (1.0 - Math.min(ySecMax, Math.max(0, v)) / ySecMax) * plotH;

    const yPriTicks = [];
    for (let y = yPriMin; y <= yPriMax + 1e-6; y += yPriStep) {
      if (Math.abs(y) < 1e-6 || (y > yPriMin + 1e-6 && y < yPriMax - 1e-6)) {
        yPriTicks.push(Number(y.toFixed(1)));
      }
    }
    const ySecTicks = [];
    for (let y = ySecStep; y <= ySecMax + 1e-6; y += ySecStep) {
      ySecTicks.push(Number(y.toFixed(1)));
    }

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yPriTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      }),
      ...ySecTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)} A</text>`;
      })
    ].join('');

    const toPriPath = arr => arr.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSecPath = arr => arr.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toPriPath(rawIm)}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="4,3"/>
      <path d="${toPriPath(rawIr)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${toSecPath(rawSr1)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.1 : 1.8}"/>
      <path d="${toSecPath(rawSr2)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="4,2"/>
      <circle cx="${scaleX(peakIrSample[0]).toFixed(1)}" cy="${scalePri(peakIrSample[1]).toFixed(1)}" r="4.0" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.3"/>
      <text x="${scaleX(peakIrSample[0]).toFixed(1)}" y="${Math.max(padT + 14, scalePri(peakIrSample[1]) - 8).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_r(pk) ${peakIrSample[1].toFixed(1)}A</text>
      <text x="${scaleX(1.75).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(iOutPk) - 6).toFixed(1)}" text-anchor="middle" fill="#7c3aed" font-size="${fs}" font-weight="700" style="${HALO}">I_rect(pk) ${iOutPk.toFixed(1)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary Tank / Magnetizing (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Secondary Rectifier Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Resonant Tank I_r(t) = I_m + I_pri</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #9ca3af;"></span>Magnetizing I_m(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>SR1 / Rect Half-Wave 1</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>SR2 / Rect Half-Wave 2 (Right Axis)</span>
      `;
    }
  }

  function renderFlybackStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.stressCurve || chartConfig.stressCurve.length === 0) return;

    const curve = chartConfig.stressCurve;
    const isDcm = Boolean(chartConfig.isDcm);
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vin;
    const xMax = curve[curve.length - 1].vin;
    const xSpan = Math.max(0.5, xMax - xMin);
    const maxI = Math.max(...curve.map(p => Math.max(p.i_pri_pk, p.i_sec_pk)), 0.5);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.12) / yStep) * yStep;
    const maxPct = Math.max(60, Math.ceil(Math.max(...curve.map(p => Math.max(p.d_pct, p.t3_pct || 0)), 50) / 10) * 10);
    const pStep = maxPct <= 60 ? 15 : 20;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleY = i => padT + (1.0 - Math.min(yMax, Math.max(0, i)) / yMax) * plotH;
    const scaleP = p => padT + (1.0 - Math.min(maxPct, Math.max(0, p)) / maxPct) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(1)));
    }
    const yTicks = [];
    for (let y = yStep; y <= yMax + 1e-6; y += yStep) {
      yTicks.push(Number(y.toFixed(2)));
    }
    const pTicks = [];
    for (let p = pStep; p <= maxPct + 1e-6; p += pStep) {
      pTicks.push(p);
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      }),
      ...pTicks.map(p => {
        const y = scaleP(p).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${p}%</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${scaler(p[key] || 0).toFixed(1)}`
    ).join('');
    const pkPri = curve.reduce((b, pt) => (pt.i_pri_pk > b.i_pri_pk ? pt : b), curve[0]);
    const pkSec = curve.reduce((b, pt) => (pt.i_sec_pk > b.i_sec_pk ? pt : b), curve[0]);
    const priRight = scaleX(pkPri.vin) > padL + plotW - 140;
    const secRight = scaleX(pkSec.vin) > padL + plotW - 140;

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${buildPath('i_sec_pk', scaleY)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${buildPath('i_pri_pk', scaleY)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${buildPath('d_pct', scaleP)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="3,3"/>
      ${isDcm ? `<path d="${buildPath('t3_pct', scaleP)}" fill="none" stroke="#d97706" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="5,3"/>` : ''}
      <circle cx="${scaleX(pkSec.vin).toFixed(1)}" cy="${scaleY(pkSec.i_sec_pk).toFixed(1)}" r="4.4" fill="#15803d" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(secRight ? scaleX(pkSec.vin) - 8 : scaleX(pkSec.vin) + 8).toFixed(1)}" y="${Math.max(padT + 14, scaleY(pkSec.i_sec_pk) - 8).toFixed(1)}" text-anchor="${secRight ? 'end' : 'start'}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_D1(pk) ${pkSec.i_sec_pk.toFixed(2)}A</text>
      <circle cx="${scaleX(pkPri.vin).toFixed(1)}" cy="${scaleY(pkPri.i_pri_pk).toFixed(1)}" r="4.4" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(priRight ? scaleX(pkPri.vin) - 8 : scaleX(pkPri.vin) + 8).toFixed(1)}" y="${Math.min(padT + plotH - 8, scaleY(pkPri.i_pri_pk) + 15).toFixed(1)}" text-anchor="${priRight ? 'end' : 'start'}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_pri(pk) ${pkPri.i_pri_pk.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">DC Input Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Peak Current (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Duty / Idle Time (% Ts)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Peak I_pri(pk)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Diode I_D1(pk)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Duty Cycle D (Right Axis)</span>
        ${isDcm ? '<span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #d97706;"></span>Idle Margin t3 / Ts (Right Axis)</span>' : ''}
      `;
    }
  }

  function renderFlybackCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const t1 = wf.t1Frac;
    const t12 = Math.min(1.0, wf.t1Frac + wf.t2Frac);
    const hasIdle = wf.mode === 'dcm' && wf.t3Frac > 0.01;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxI = Math.max(wf.i_pri_pk, wf.i_sec_pk, 0.5);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.15) / yStep) * yStep;
    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = i => padT + (1.0 - Math.min(yMax, Math.max(0, i)) / yMax) * plotH;

    const yTicks = [];
    for (let y = 0; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || y < yMax - 1e-6) yTicks.push(Number(y.toFixed(2)));
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + t1);
      const idleRect = hasIdle
        ? `<rect x="${scaleX(k + t12).toFixed(1)}" y="${padT}" width="${(scaleX(k + 1.0) - scaleX(k + t12)).toFixed(1)}" height="${plotH}" fill="rgba(217, 119, 6, 0.06)"/>`
        : '';
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` +
             idleRect +
             (x1 - x0 >= 32 ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">t1</text>` : '');
    }).join('');

    const priPts = [
      [0, 0], [0, wf.i_pri_val], [t1, wf.i_pri_pk], [t1, 0],
      [1.0, 0], [1.0, wf.i_pri_val], [1.0 + t1, wf.i_pri_pk], [1.0 + t1, 0], [2.0, 0]
    ];
    const secPts = [
      [0, 0], [t1, 0], [t1, wf.i_sec_pk], [t12, wf.i_sec_val], ...(hasIdle ? [[t12, 0], [1.0, 0]] : [[1.0, 0]]),
      [1.0 + t1, 0], [1.0 + t1, wf.i_sec_pk], [1.0 + t12, wf.i_sec_val], ...(hasIdle ? [[1.0 + t12, 0], [2.0, 0]] : [[2.0, 0]])
    ];
    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    const ySecLbl = Math.max(padT + 14, scaleY(wf.i_sec_pk) - 8);
    let yPriLbl = Math.max(padT + 26, scaleY(wf.i_pri_pk) - 8);
    if (Math.abs(ySecLbl - yPriLbl) < 18) yPriLbl = Math.min(padT + plotH - 8, scaleY(wf.i_pri_pk) + 15);

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toPath(priPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${toPath(secPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <circle cx="${scaleX(t1).toFixed(1)}" cy="${scaleY(wf.i_pri_pk).toFixed(1)}" r="4.2" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(t1) - 6).toFixed(1)}" y="${yPriLbl.toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_pri(pk) ${wf.i_pri_pk.toFixed(2)}A</text>
      <circle cx="${scaleX(t1).toFixed(1)}" cy="${scaleY(wf.i_sec_pk).toFixed(1)}" r="4.2" fill="#15803d" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(t1) + 8).toFixed(1)}" y="${ySecLbl.toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_D1(pk) ${wf.i_sec_pk.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Winding Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary FET Current I_FET(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Diode I_D1(t)</span>
        ${hasIdle ? '<span class="legend-item"><span class="legend-swatch" style="background: rgba(217,119,6,0.35);"></span>DCM Idle Period t3</span>' : ''}
      `;
    }
  }

  function renderFlybackVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const vIn = chartConfig.vInMax || wf.vin;
    const vFetFlat = vIn + wf.nps * (wf.v_out + wf.v_d);
    const vSwOff = wf.v_out + wf.v_d;
    const vSwOn = -vIn / wf.nps;
    const t1 = wf.t1Frac;
    const t12 = Math.min(1.0, wf.t1Frac + wf.t2Frac);
    const hasIdle = wf.mode === 'dcm' && wf.t3Frac > 0.01;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxV = Math.max(vFetFlat, 20.0);
    const minV = Math.min(vSwOn, -5.0);
    const yStep = niceStep(maxV - minV, 6);
    const yMin = Math.floor((minV * 1.15) / yStep) * yStep;
    const yMax = Math.ceil((maxV * 1.12) / yStep) * yStep;
    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = v => padT + (1.0 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) yTicks.push(Number(y.toFixed(0)));
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v}V</text>`;
      })
    ].join('');

    const cycFet = k => hasIdle
      ? [[k, 0], [k + t1, 0], [k + t1, vFetFlat], [k + t12, vFetFlat], [k + t12, vIn], [k + 1.0, vIn], [k + 1.0, 0]]
      : [[k, 0], [k + t1, 0], [k + t1, vFetFlat], [k + 1.0, vFetFlat], [k + 1.0, 0]];
    const cycSw = k => hasIdle
      ? [[k, vSwOn], [k + t1, vSwOn], [k + t1, vSwOff], [k + t12, vSwOff], [k + t12, 0], [k + 1.0, 0], [k + 1.0, vSwOn]]
      : [[k, vSwOn], [k + t1, vSwOn], [k + t1, vSwOff], [k + 1.0, vSwOff], [k + 1.0, vSwOn]];
    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    const fetPts = [...cycFet(0), ...cycFet(1).slice(1)];
    const swPts = [...cycSw(0), ...cycSw(1).slice(1)];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <line x1="${padL}" y1="${scaleY(vIn).toFixed(1)}" x2="${padL + plotW}" y2="${scaleY(vIn).toFixed(1)}" stroke="#9ca3af" stroke-width="1.0" stroke-dasharray="3,3"/>
      <path d="${toPath(fetPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${toPath(swPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <text x="${scaleX(t1 + 0.04).toFixed(1)}" y="${Math.max(padT + 14, scaleY(vFetFlat) - 6).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_ds(flat) ${vFetFlat.toFixed(0)}V</text>
      <text x="${scaleX(0.18).toFixed(1)}" y="${Math.min(padT + plotH - 6, scaleY(vSwOn) + 14).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">V_SW ${vSwOn.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Switch &amp; Winding Voltage (V)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Q1 Drain V_FET(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>Secondary Winding V_SW(t)</span>
      `;
    }
  }

  function renderFlybackLossChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.lossCurve || chartConfig.lossCurve.length === 0) return;

    const curve = chartConfig.lossCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = 0.0;
    const xMax = Math.max(...curve.map(p => p.i_out), 1.0);
    const minEff = Math.max(50, Math.floor(Math.min(...curve.map(p => p.eff_pct), 80) / 5) * 5);
    const maxEff = 100;
    const maxLoss = Math.max(...curve.map(p => p.p_loss), 1.0);
    const lStep = niceStep(maxLoss * 1.15, 5);
    const lMax = Math.ceil((maxLoss * 1.12) / lStep) * lStep;

    const scaleX = i => padL + (i / xMax) * plotW;
    const scaleEff = e => padT + (1.0 - (Math.min(maxEff, Math.max(minEff, e)) - minEff) / (maxEff - minEff)) * plotH;
    const scaleL = l => padT + (1.0 - Math.min(lMax, Math.max(0, l)) / lMax) * plotH;

    const xStep = niceStep(xMax, 7);
    const gridHtml = [
      ...Array.from({ length: Math.floor(xMax / xStep) + 1 }, (_, idx) => Number((idx * xStep).toFixed(2))).map(xVal => {
        const x = scaleX(xVal).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${xVal.toFixed(1)}</text>`;
      }),
      ...Array.from({ length: Math.floor((maxEff - minEff) / 5) + 1 }, (_, idx) => minEff + idx * 5).map(e => {
        const y = scaleEff(e).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${e}%</text>`;
      }),
      ...Array.from({ length: Math.floor(lMax / lStep) }, (_, idx) => Number(((idx + 1) * lStep).toFixed(1))).map(l => {
        const y = scaleL(l).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${l} W</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.i_out).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');
    const pkEff = curve.reduce((b, pt) => (pt.eff_pct > b.eff_pct ? pt : b), curve[0]);

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${buildPath('eff_pct', scaleEff)}" fill="none" stroke="#b91c1c" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('p_loss', scaleL)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <circle cx="${scaleX(pkEff.i_out).toFixed(1)}" cy="${scaleEff(pkEff.eff_pct).toFixed(1)}" r="4.4" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${scaleX(pkEff.i_out).toFixed(1)}" y="${Math.max(padT + 14, scaleEff(pkEff.eff_pct) - 8).toFixed(1)}" text-anchor="middle" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">Peak ${pkEff.eff_pct.toFixed(1)}%</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Output Load Current I_out (A)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Efficiency (%)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Total Power Loss (W)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>Estimated Efficiency (%)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Total Converter Power Loss (Right Axis)</span>
      `;
    }
  }

  function renderFlybackCapCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const t1 = wf.t1Frac;
    const t12 = Math.min(1.0, wf.t1Frac + wf.t2Frac);
    const hasIdle = (wf.mode === 'dcm' || wf.mode === 'qr') && wf.t3Frac > 0.01;
    const isQr = wf.mode === 'qr';
    const iInAvg = Number.isFinite(wf.i_in_avg) ? wf.i_in_avg : 0.5 * (wf.i_pri_val + wf.i_pri_pk) * t1;
    const iOut = Number.isFinite(wf.i_out) ? wf.i_out : Math.max(0.1, 0.5 * (wf.i_sec_val + wf.i_sec_pk) * wf.t2Frac);

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const cycCin = k => [
      [k, iInAvg],
      [k, iInAvg - wf.i_pri_val],
      [k + t1, iInAvg - wf.i_pri_pk],
      [k + t1, iInAvg],
      [k + 1.0, iInAvg]
    ];
    const cycCout = k => hasIdle
      ? [
          [k, -iOut], [k + t1, -iOut],
          [k + t1, wf.i_sec_pk - iOut], [k + t12, wf.i_sec_val - iOut],
          [k + t12, -iOut], [k + 1.0, -iOut]
        ]
      : [
          [k, -iOut], [k + t1, -iOut],
          [k + t1, wf.i_sec_pk - iOut], [k + 1.0, wf.i_sec_val - iOut],
          [k + 1.0, -iOut]
        ];

    const cinPts = [...cycCin(0), ...cycCin(1).slice(1)];
    const coutPts = [...cycCout(0), ...cycCout(1).slice(1)];
    const allY = [...cinPts, ...coutPts].map(p => p[1]);
    const rawMin = Math.min(...allY, -0.5);
    const rawMax = Math.max(...allY, 0.5);
    const yStep = niceStep(rawMax - rawMin, 6);
    const yMin = Math.floor((rawMin * 1.15) / yStep) * yStep;
    const yMax = Math.ceil((rawMax * 1.12) / yStep) * yStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = val => padT + (1.0 - (Math.min(yMax, Math.max(yMin, val)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) {
        yTicks.push(Number(y.toFixed(2)));
      }
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + t1);
      const idleRect = hasIdle
        ? `<rect x="${scaleX(k + t12).toFixed(1)}" y="${padT}" width="${(scaleX(k + 1.0) - scaleX(k + t12)).toFixed(1)}" height="${plotH}" fill="rgba(217, 119, 6, 0.06)"/>`
        : '';
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` + idleRect;
    }).join('');

    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    const iCoutPk = wf.i_sec_pk - iOut;
    const iCinPkNeg = iInAvg - wf.i_pri_pk;

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toPath(cinPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <path d="${toPath(coutPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <text x="${(scaleX(t1) + 8).toFixed(1)}" y="${Math.max(padT + 14, scaleY(iCoutPk) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_COUT(+) ${iCoutPk.toFixed(2)}A</text>
      <text x="${(scaleX(t1) - 6).toFixed(1)}" y="${Math.min(padT + plotH - 6, scaleY(iCinPkNeg) + 14).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_CIN(-) ${iCinPkNeg.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Capacitor AC Ripple Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Input Cap AC I_CIN(t) = I_in - I_Q1</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Cap AC I_COUT(t) = I_D1 - I_out</span>
        ${hasIdle ? `<span class="legend-item"><span class="legend-swatch" style="background: rgba(217,119,6,0.35);"></span>${isQr ? 'QR Valley Period t3' : 'DCM Idle Period t3'}</span>` : ''}
      `;
    }
  }

  function renderFlyBuckLossChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.lossCurve || chartConfig.lossCurve.length === 0) return;

    const curve = chartConfig.lossCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vin;
    const xMax = curve[curve.length - 1].vin;
    const xSpan = Math.max(0.5, xMax - xMin);
    const minEff = Math.max(50, Math.floor(Math.min(...curve.map(p => p.eff_pct), 80) / 5) * 5);
    const maxEff = 100;
    const maxLoss = Math.max(...curve.map(p => p.p_loss), 0.5);
    const lStep = niceStep(maxLoss * 1.15, 5);
    const lMax = Math.ceil((maxLoss * 1.12) / lStep) * lStep;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleEff = e => padT + (1.0 - (Math.min(maxEff, Math.max(minEff, e)) - minEff) / (maxEff - minEff)) * plotH;
    const scaleL = l => padT + (1.0 - Math.min(lMax, Math.max(0, l)) / lMax) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(1)));
    }
    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...Array.from({ length: Math.floor((maxEff - minEff) / 5) + 1 }, (_, idx) => minEff + idx * 5).map(e => {
        const y = scaleEff(e).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${e}%</text>`;
      }),
      ...Array.from({ length: Math.floor(lMax / lStep) }, (_, idx) => Number(((idx + 1) * lStep).toFixed(2))).map(l => {
        const y = scaleL(l).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${l} W</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');
    const pkEff = curve.reduce((b, pt) => (pt.eff_pct > b.eff_pct ? pt : b), curve[0]);

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${buildPath('eff_pct', scaleEff)}" fill="none" stroke="#b91c1c" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('p_loss', scaleL)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <circle cx="${scaleX(pkEff.vin).toFixed(1)}" cy="${scaleEff(pkEff.eff_pct).toFixed(1)}" r="4.4" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${scaleX(pkEff.vin).toFixed(1)}" y="${Math.max(padT + 14, scaleEff(pkEff.eff_pct) - 8).toFixed(1)}" text-anchor="middle" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">Peak ${pkEff.eff_pct.toFixed(1)}%</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">DC Input Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Efficiency (%)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Total Power Loss (W)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>Estimated Efficiency (%)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Total Converter Power Loss (Right Axis)</span>
      `;
    }
  }

  function renderFlybackBodeChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.bodeCurve || chartConfig.bodeCurve.length === 0) return;

    const curve = chartConfig.bodeCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const fMin = Math.max(1, curve[0].f_hz);
    const fMax = Math.max(fMin * 10, curve[curve.length - 1].f_hz);
    const logMin = Math.log10(fMin);
    const logMax = Math.log10(fMax);
    const logSpan = Math.max(0.5, logMax - logMin);

    const allDb = [...curve.map(p => p.loop_db), ...curve.map(p => p.plant_db), ...curve.map(p => p.comp_db ?? p.loop_db), 0];
    const gMin = Math.max(-80, Math.floor((Math.min(...allDb) - 5) / 20) * 20);
    const gMax = Math.min(120, Math.ceil((Math.max(...allDb) + 5) / 20) * 20);
    const gSpan = Math.max(20, gMax - gMin);

    const allDeg = [...curve.map(p => p.loop_deg), 0, 90];
    const pMin = Math.min(-90, Math.floor((Math.min(...allDeg) - 10) / 45) * 45);
    const pMax = Math.max(180, Math.ceil((Math.max(...allDeg) + 10) / 45) * 45);
    const pSpan = Math.max(90, pMax - pMin);

    const scaleX = f => padL + ((Math.log10(Math.max(fMin, f)) - logMin) / logSpan) * plotW;
    const scaleG = g => padT + (1.0 - (Math.min(gMax, Math.max(gMin, g)) - gMin) / gSpan) * plotH;
    const scaleP = p => padT + (1.0 - (Math.min(pMax, Math.max(pMin, p)) - pMin) / pSpan) * plotH;

    const decTicks = [];
    for (let exp = Math.ceil(logMin); exp <= Math.floor(logMax); exp++) {
      decTicks.push(Math.pow(10, exp));
    }
    const gStep = gSpan <= 80 ? 20 : 40;
    const gTicks = [];
    for (let g = gMin; g <= gMax + 1e-6; g += gStep) gTicks.push(g);
    const pTicks = [];
    for (let p = pMin; p <= pMax + 1e-6; p += 45) pTicks.push(p);

    const fmtHz = f => (f >= 1000 ? `${(f / 1000).toFixed(f % 1000 === 0 ? 0 : 1)}k` : `${f}`);
    const gridHtml = [
      ...decTicks.map(f => {
        const x = scaleX(f).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${fmtHz(f)}</text>`;
      }),
      ...gTicks.map(g => {
        const y = scaleG(g).toFixed(1);
        const isZero = Math.abs(g) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}" ${isZero ? 'stroke-dasharray="4,3"' : ''}/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${g} dB</text>`;
      }),
      ...pTicks.map(p => {
        const y = scaleP(p).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${p}&deg;</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.f_hz).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');

    const hasComp = typeof curve[0].comp_db === 'number';
    const fc = chartConfig.fcHz || 0;
    const pm = Number.isFinite(chartConfig.pmDeg) ? chartConfig.pmDeg : 0;
    const fcLine = fc >= fMin && fc <= fMax ? scaleX(fc) : null;
    const fcFlip = fcLine !== null && fcLine > padL + plotW - 145;
    const yZeroP = scaleP(0);

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      ${yZeroP >= padT && yZeroP <= padT + plotH ? `<line x1="${padL}" y1="${yZeroP.toFixed(1)}" x2="${padL + plotW}" y2="${yZeroP.toFixed(1)}" stroke="#86efac" stroke-width="1.1" stroke-dasharray="2,3"/>` : ''}
      ${hasComp ? `<path d="${buildPath('comp_db', scaleG)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 1.9 : 1.6}" stroke-dasharray="2,3"/>` : ''}
      <path d="${buildPath('plant_db', scaleG)}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.9 : 1.6}" stroke-dasharray="4,3"/>
      <path d="${buildPath('loop_db', scaleG)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('loop_deg', scaleP)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}"/>
      ${fcLine !== null ? `<line x1="${fcLine.toFixed(1)}" y1="${padT}" x2="${fcLine.toFixed(1)}" y2="${padT + plotH}" stroke="#b91c1c" stroke-width="1.2" stroke-dasharray="3,3"/><circle cx="${fcLine.toFixed(1)}" cy="${scaleG(0).toFixed(1)}" r="4.0" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.3"/><circle cx="${fcLine.toFixed(1)}" cy="${scaleP(pm).toFixed(1)}" r="4.0" fill="#15803d" stroke="#ffffff" stroke-width="1.3"/><text x="${(fcFlip ? fcLine - 6 : fcLine + 6).toFixed(1)}" y="${Math.max(padT + 15, scaleG(0) - 8).toFixed(1)}" text-anchor="${fcFlip ? 'end' : 'start'}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">f_c=${(fc / 1000).toFixed(1)}kHz (PM=${pm.toFixed(0)}&deg;)</text>` : ''}
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Frequency (Hz, Log Scale)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Loop Magnitude (dB)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Open-Loop Phase / Margin (deg)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Voltage Loop T(f) Gain (dB)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #9ca3af;"></span>Modulator Plant G_ps(f) (dB)</span>
        ${hasComp ? '<span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Opto Compensator G_c(f) (dB)</span>' : ''}
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Phase Margin (Right Axis)</span>
      `;
    }
  }

  function renderTwoSwitchCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const t1 = wf.t1Frac;
    const tLk = Math.max(0.025, Math.min(0.18, wf.tLkFrac || 0.04));
    const t12 = Math.min(1.0, wf.t1Frac + wf.t2Frac);
    const hasIdle = (wf.mode === 'dcm' || wf.mode === 'qr') && wf.t3Frac > 0.01;
    const isQr = wf.mode === 'qr';
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxI = Math.max(wf.i_pri_pk, wf.i_sec_pk, 0.5);
    const yStep = niceStep(maxI * 1.15, 6);
    const yMax = Math.ceil((maxI * 1.15) / yStep) * yStep;
    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = i => padT + (1.0 - Math.min(yMax, Math.max(0, i)) / yMax) * plotH;

    const yTicks = [];
    for (let y = 0; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || y < yMax - 1e-6) yTicks.push(Number(y.toFixed(2)));
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + t1);
      const idleRect = hasIdle
        ? `<rect x="${scaleX(k + t12).toFixed(1)}" y="${padT}" width="${(scaleX(k + 1.0) - scaleX(k + t12)).toFixed(1)}" height="${plotH}" fill="rgba(217, 119, 6, 0.06)"/>`
        : '';
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` +
             idleRect +
             (x1 - x0 >= 36 ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">Q1,Q2 ON</text>` : '');
    }).join('');

    const priPts = [
      [0, 0], [0, wf.i_pri_val], [t1, wf.i_pri_pk], [t1, 0],
      [1.0, 0], [1.0, wf.i_pri_val], [1.0 + t1, wf.i_pri_pk], [1.0 + t1, 0], [2.0, 0]
    ];
    const d34Pts = [
      [0, 0], [t1, 0], [t1, wf.i_pri_pk], [Math.min(0.98, t1 + tLk), 0],
      [1.0 + t1, 0], [1.0 + t1, wf.i_pri_pk], [Math.min(1.98, 1.0 + t1 + tLk), 0], [2.0, 0]
    ];
    const secPts = [
      [0, 0], [t1, 0], [t1, wf.i_sec_pk], [t12, wf.i_sec_val], ...(hasIdle ? [[t12, 0], [1.0, 0]] : [[1.0, 0]]),
      [1.0 + t1, 0], [1.0 + t1, wf.i_sec_pk], [1.0 + t12, wf.i_sec_val], ...(hasIdle ? [[1.0 + t12, 0], [2.0, 0]] : [[2.0, 0]])
    ];
    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    const ySecLbl = Math.max(padT + 14, scaleY(wf.i_sec_pk) - 8);
    let yPriLbl = Math.max(padT + 26, scaleY(wf.i_pri_pk) - 8);
    if (Math.abs(ySecLbl - yPriLbl) < 18) yPriLbl = Math.min(padT + plotH - 8, scaleY(wf.i_pri_pk) + 15);

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toPath(priPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${toPath(d34Pts)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="3,2"/>
      <path d="${toPath(secPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <circle cx="${scaleX(t1).toFixed(1)}" cy="${scaleY(wf.i_pri_pk).toFixed(1)}" r="4.2" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(t1) - 6).toFixed(1)}" y="${yPriLbl.toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_Q1/Q2(pk) ${wf.i_pri_pk.toFixed(2)}A</text>
      <circle cx="${scaleX(t1).toFixed(1)}" cy="${scaleY(wf.i_sec_pk).toFixed(1)}" r="4.2" fill="#15803d" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(t1) + 8).toFixed(1)}" y="${ySecLbl.toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_D1(pk) ${wf.i_sec_pk.toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Winding &amp; Clamp Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary FETs I_Q1/Q2(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>Clamp Diodes I_D3/D4(t) Reset</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Diode I_D1(t)</span>
        ${hasIdle ? `<span class="legend-item"><span class="legend-swatch" style="background: rgba(217,119,6,0.35);"></span>${isQr ? 'QR Valley Interval t3' : 'DCM Idle Interval t3'}</span>` : ''}
      `;
    }
  }

  function renderTwoSwitchVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const vIn = chartConfig.vInMax || wf.v_in_max || wf.vin;
    const vRefl = wf.v_refl || wf.nps * (wf.v_out + wf.v_d);
    const vClampPk = wf.v_q_clamp || vIn;
    const vQPlat = wf.v_q_plat_max || (vIn + vRefl) / 2.0;
    const vMid = vIn / 2.0;
    const vAmp = Math.max(0.0, vQPlat - vMid);
    const vD1Block = chartConfig.vD1Piv || (wf.v_out + vIn / wf.nps);
    const t1 = wf.t1Frac;
    const tLk = Math.max(0.025, Math.min(0.14, wf.tLkFrac || 0.04));
    const t1Lk = Math.min(0.95, t1 + tLk);
    const t12 = Math.min(0.98, wf.t1Frac + wf.t2Frac);
    const isResIdle = (wf.mode === 'dcm' || wf.mode === 'qr') && wf.t3Frac > 0.01;
    const isQr = wf.mode === 'qr';

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const yPriStep = niceStep(Math.max(vClampPk, vQPlat, 50) * 1.15, 6);
    const yPriMax = Math.ceil((Math.max(vClampPk, vQPlat) * 1.12) / yPriStep) * yPriStep;
    const ySecStep = niceStep(Math.max(vD1Block, 10) * 1.15, 5);
    const ySecMax = Math.ceil((Math.max(vD1Block, 10) * 1.12) / ySecStep) * ySecStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = v => padT + (1.0 - Math.min(yPriMax, Math.max(0, v)) / yPriMax) * plotH;
    const scaleSec = v => padT + (1.0 - Math.min(ySecMax, Math.max(0, v)) / ySecMax) * plotH;

    const priTicks = [];
    for (let y = 0; y <= yPriMax + 1e-6; y += yPriStep) {
      if (y < yPriMax - 1e-6) priTicks.push(Number(y.toFixed(0)));
    }
    const secTicks = [];
    for (let y = ySecStep; y <= ySecMax + 1e-6; y += ySecStep) {
      secTicks.push(Number(y.toFixed(0)));
    }

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...priTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v}V</text>`;
      }),
      ...secTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v}V</text>`;
      })
    ].join('');

    const buildResonantIdle = k => {
      const span = Math.max(0.02, 1.0 - t12);
      const pts = [];
      const steps = 16;
      const halfCycles = isQr ? 1.0 : Math.max(3.0, Math.round(span / 0.045));
      for (let i = 1; i <= steps; i++) {
        const frac = i / steps;
        const damp = isQr ? 1.0 : Math.exp(-1.1 * frac);
        const val = Math.max(0.0, vMid + vAmp * damp * Math.cos(Math.PI * halfCycles * frac));
        pts.push([k + t12 + frac * span, val]);
      }
      return pts;
    };

    const cycQ = k => isResIdle
      ? [
          [k, 0], [k + t1, 0], [k + t1, vClampPk], [k + Math.min(t12, t1Lk), vClampPk],
          [k + Math.min(t12, t1Lk), vQPlat], [k + t12, vQPlat],
          ...buildResonantIdle(k),
          [k + 1.0, 0]
        ]
      : [[k, 0], [k + t1, 0], [k + t1, vClampPk], [k + t1Lk, vClampPk], [k + t1Lk, vQPlat], [k + 1.0, vQPlat], [k + 1.0, 0]];
    const cycD1 = k => isResIdle
      ? [[k, vD1Block], [k + t1, vD1Block], [k + t1, 0], [k + t12, 0], [k + t12, wf.v_out], [k + 1.0, wf.v_out], [k + 1.0, vD1Block]]
      : [[k, vD1Block], [k + t1, vD1Block], [k + t1, 0], [k + 1.0, 0], [k + 1.0, vD1Block]];
    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');
    const qPts = [...cycQ(0), ...cycQ(1).slice(1)];
    const d1Pts = [...cycD1(0), ...cycD1(1).slice(1)];
    const idleLbl = isQr
      ? `Valley ${Math.max(0, vMid - vAmp).toFixed(0)}V`
      : `Vin/2 = ${vMid.toFixed(0)}V`;

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <line x1="${padL}" y1="${scalePri(vClampPk).toFixed(1)}" x2="${padL + plotW}" y2="${scalePri(vClampPk).toFixed(1)}" stroke="#b91c1c" stroke-width="1.1" stroke-dasharray="3,3"/>
      <text x="${padL + plotW - 6}" y="${Math.max(padT + 14, scalePri(vClampPk) - 5).toFixed(1)}" text-anchor="end" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">D3/D4 Clamp Ceiling = ${vClampPk.toFixed(0)}V</text>
      <path d="${toSec(d1Pts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${toPri(qPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <text x="${scaleX(t1Lk + 0.03).toFixed(1)}" y="${Math.min(padT + plotH - 8, scalePri(vQPlat) + 15).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_Q1/Q2(plat) ${vQPlat.toFixed(0)}V</text>
      ${isResIdle ? `<text x="${scaleX((t12 + 1.0) / 2).toFixed(1)}" y="${Math.min(padT + plotH - 8, scalePri(Math.max(0, vMid - vAmp * 0.5)) + 16).toFixed(1)}" text-anchor="middle" fill="#7c3aed" font-size="${fs}" font-weight="600" style="${HALO}">${idleLbl}</text>` : ''}
      <text x="${scaleX(0.05).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(vD1Block) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">D1 V_PIV ${vD1Block.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Q1 / Q2 Drain Voltage (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Secondary Diode V_D1 (V)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Q1/Q2 Drain V_ds(t)${isResIdle ? ' (w/ LC Valley Ring)' : ''}</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>Output Diode V_D1(t) (Right Axis)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #b91c1c;"></span>D3/D4 Clamp Ceiling (Vin + Vf)</span>
      `;
    }
  }

  function renderActiveClampStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.stressCurve || chartConfig.stressCurve.length === 0) return;

    const curve = chartConfig.stressCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vin;
    const xMax = curve[curve.length - 1].vin;
    const xSpan = Math.max(0.5, xMax - xMin);
    const maxV = Math.max(...curve.map(p => Math.max(p.v_cl, p.v_reset, p.vin)), 40);
    const vStep = niceStep(maxV * 1.15, 6);
    const vMax = Math.ceil((maxV * 1.12) / vStep) * vStep;
    const maxD = Math.max(70, Math.ceil(Math.max(...curve.map(p => p.d_pct), 60) / 10) * 10);
    const dStep = maxD <= 80 ? 15 : 20;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleV = v => padT + (1.0 - Math.min(vMax, Math.max(0, v)) / vMax) * plotH;
    const scaleD = d => padT + (1.0 - Math.min(maxD, Math.max(0, d)) / maxD) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) {
      xTicks.push(Number(x.toFixed(1)));
    }
    const vTicks = [];
    for (let v = vStep; v <= vMax + 1e-6; v += vStep) vTicks.push(Number(v.toFixed(0)));
    const dTicks = [];
    for (let d = dStep; d <= maxD + 1e-6; d += dStep) dTicks.push(d);

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...vTicks.map(v => {
        const y = scaleV(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v}V</text>`;
      }),
      ...dTicks.map(d => {
        const y = scaleD(d).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${d}%</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');
    const pkCl = curve.reduce((b, pt) => (pt.v_cl > b.v_cl ? pt : b), curve[0]);
    const minCl = curve.reduce((b, pt) => (pt.v_cl < b.v_cl ? pt : b), curve[0]);
    const pkRight = scaleX(pkCl.vin) > padL + plotW - 140;

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${buildPath('vin', scaleV)}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="4,3"/>
      <path d="${buildPath('v_reset', scaleV)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.3 : 2.0}"/>
      <path d="${buildPath('v_cl', scaleV)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('d_pct', scaleD)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="3,3"/>
      <circle cx="${scaleX(pkCl.vin).toFixed(1)}" cy="${scaleV(pkCl.v_cl).toFixed(1)}" r="4.3" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(pkRight ? scaleX(pkCl.vin) - 8 : scaleX(pkCl.vin) + 8).toFixed(1)}" y="${Math.max(padT + 14, scaleV(pkCl.v_cl) - 7).toFixed(1)}" text-anchor="${pkRight ? 'end' : 'start'}" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">V_CL(max) ${pkCl.v_cl.toFixed(1)}V</text>
      <circle cx="${scaleX(minCl.vin).toFixed(1)}" cy="${scaleV(minCl.v_cl).toFixed(1)}" r="3.6" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.2"/>
      <text x="${scaleX(minCl.vin).toFixed(1)}" y="${Math.min(padT + plotH - 6, scaleV(minCl.v_cl) + 15).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">Min ${minCl.v_cl.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">DC Input Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Clamp, Reset &amp; FET Voltage (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Duty Cycle D (%)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Clamp &amp; Q_MAIN/Q_AUX Stress V_CL = Vin/(1-D)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Transformer Reset V_RESET = Vin*D/(1-D)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #9ca3af;"></span>Input Line Vin</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Duty Cycle D (Right Axis)</span>
      `;
    }
  }

  function renderActiveClampCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = wf.d;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxPri = Math.max(wf.i_pri_pk, wf.i_mag_pk, 1.0);
    const minPri = Math.min(-wf.i_mag_pk * 1.15, -0.5);
    const pStep = niceStep(maxPri - minPri, 6);
    const yPriMin = Math.floor((minPri * 1.1) / pStep) * pStep;
    const yPriMax = Math.ceil((maxPri * 1.15) / pStep) * pStep;

    const maxSec = Math.max(wf.i_lo_pk, wf.i_lo_val, 1.0);
    const sStep = niceStep(maxSec * 1.15, 5);
    const ySecMax = Math.ceil((maxSec * 1.12) / sStep) * sStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = i => padT + (1.0 - (Math.min(yPriMax, Math.max(yPriMin, i)) - yPriMin) / (yPriMax - yPriMin)) * plotH;
    const scaleSec = i => padT + (1.0 - Math.min(ySecMax, Math.max(0, i)) / ySecMax) * plotH;

    const pTicks = [];
    for (let y = yPriMin; y <= yPriMax + 1e-6; y += pStep) {
      if (Math.abs(y) < 1e-6 || (y > yPriMin + 1e-6 && y < yPriMax - 1e-6)) pTicks.push(Number(y.toFixed(2)));
    }
    const sTicks = [];
    for (let y = sStep; y <= ySecMax + 1e-6; y += sStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(1)}</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}A</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + d);
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` +
             (x1 - x0 >= 38 ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">Q_MAIN (D)</text>` : '');
    }).join('');

    const cycPri = k => [
      [k, -wf.i_mag_pk],
      [k, wf.i_pri_val],
      [k + d, wf.i_pri_pk],
      [k + d, wf.i_mag_pk],
      [k + 1.0, -wf.i_mag_pk]
    ];
    const cycMag = k => [[k, -wf.i_mag_pk], [k + d, wf.i_mag_pk], [k + 1.0, -wf.i_mag_pk]];
    const cycLo = k => [[k, wf.i_lo_val], [k + d, wf.i_lo_pk], [k + 1.0, wf.i_lo_val]];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');
    const priPts = [...cycPri(0), ...cycPri(1).slice(1)];
    const magPts = [...cycMag(0), ...cycMag(1).slice(1)];
    const loPts = [...cycLo(0), ...cycLo(1).slice(1)];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toSec(loPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.3 : 2.0}"/>
      <path d="${toPri(magPts)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.0 : 1.7}" stroke-dasharray="4,2"/>
      <path d="${toPri(priPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <circle cx="${scaleX(d).toFixed(1)}" cy="${scalePri(wf.i_pri_pk).toFixed(1)}" r="4.1" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.3"/>
      <text x="${(scaleX(d) - 6).toFixed(1)}" y="${Math.max(padT + 14, scalePri(wf.i_pri_pk) - 7).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_pri(pk) ${wf.i_pri_pk.toFixed(2)}A</text>
      <text x="${scaleX(d + 0.04).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(wf.i_lo_pk) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_Lo(pk) ${wf.i_lo_pk.toFixed(1)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary &amp; Magnetizing Current (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Output Inductor Current I_Lo (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Transformer I_pri(t) (Q_MAIN during D, Q_AUX during 1-D)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>Magnetizing I_mag(t) (&plusmn;${wf.i_mag_pk.toFixed(2)} A)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Inductor I_Lo(t) (Right Axis)</span>
      `;
    }
  }

  function renderActiveClampVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = wf.d_vmax;
    const vCl = wf.v_cl_at_vmax;
    const vFwdSec = wf.v_sec_fwd_vmax;
    const vRstSec = wf.v_sec_rst_vmax;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const yPriStep = niceStep(Math.max(vCl, 20) * 1.15, 6);
    const yPriMax = Math.ceil((vCl * 1.12) / yPriStep) * yPriStep;
    const maxSec = Math.max(vFwdSec, vRstSec, 5);
    const ySecStep = niceStep(maxSec * 1.15, 5);
    const ySecMax = Math.ceil((maxSec * 1.15) / ySecStep) * ySecStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = v => padT + (1.0 - Math.min(yPriMax, Math.max(0, v)) / yPriMax) * plotH;
    const scaleSec = v => padT + (1.0 - Math.min(ySecMax, Math.max(0, v)) / ySecMax) * plotH;

    const pTicks = [];
    for (let y = 0; y <= yPriMax + 1e-6; y += yPriStep) {
      if (y < yPriMax - 1e-6) pTicks.push(Number(y.toFixed(0)));
    }
    const sTicks = [];
    for (let y = ySecStep; y <= ySecMax + 1e-6; y += ySecStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v}V</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}V</text>`;
      })
    ].join('');

    const dt = 0.025;
    const cycQ = k => [
      [k, 0], [k + d, 0], [k + d + dt, vCl], [k + 1.0 - dt, vCl], [k + 1.0, 0]
    ];
    const cycRectFwd = k => [[k, 0], [k + d, 0], [k + d + dt, vRstSec], [k + 1.0 - dt, vRstSec], [k + 1.0, 0]];
    const cycRectRev = k => [[k, vFwdSec], [k + d, vFwdSec], [k + d + dt, 0], [k + 1.0 - dt, 0], [k + 1.0, vFwdSec]];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');
    const qPts = [...cycQ(0), ...cycQ(1).slice(1)];
    const fPts = [...cycRectFwd(0), ...cycRectFwd(1).slice(1)];
    const rPts = [...cycRectRev(0), ...cycRectRev(1).slice(1)];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toSec(rPts)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.0 : 1.7}" stroke-dasharray="4,2"/>
      <path d="${toSec(fPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${toPri(qPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <text x="${scaleX(d + dt + 0.04).toFixed(1)}" y="${Math.max(padT + 14, scalePri(vCl) - 6).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_DS(Q_MAIN) ${vCl.toFixed(1)}V</text>
      <text x="${scaleX(0.04).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(vFwdSec) - 6).toFixed(1)}" fill="#7c3aed" font-size="${fs}" font-weight="700" style="${HALO}">V_sec(Vin/N) ${vFwdSec.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary FET V_DS / Clamp V_CL (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Secondary Rectifier Voltage (V)</text>
    `;

    if (legendEl) {
      const fwdLbl = wf.isSr ? 'Q_F Off / Q_R Gate V_sec(reset)' : 'Forward Rectifier D1 Blocking V_reset/N';
      const revLbl = wf.isSr ? 'Q_R Off / Q_F Gate Vin/N' : 'Freewheel Diode D2 Blocking Vin/N';
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Q_MAIN Drain V_ds(t) (= V_CL during 1-D)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>${fwdLbl}</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>${revLbl}</span>
      `;
    }
  }

  function renderActiveClampCapChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = wf.d;
    const iIn = wf.i_in_dc;
    const halfDiLo = (wf.i_lo_pk - wf.i_lo_val) / 2.0;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    // Note sign convention: i_C(in) = I_in - I_pri (discharging C_in during D; recharged by I_in - (-I_mag) during 1-D)
    const cycCin = k => [
      [k, iIn + wf.i_mag_pk],
      [k, iIn - wf.i_pri_val],
      [k + d, iIn - wf.i_pri_pk],
      [k + d, iIn - wf.i_mag_pk],
      [k + 1.0, iIn + wf.i_mag_pk]
    ];
    const cycCout = k => [[k, -halfDiLo], [k + d, halfDiLo], [k + 1.0, -halfDiLo]];

    const cinPts = [...cycCin(0), ...cycCin(1).slice(1)];
    const coutPts = [...cycCout(0), ...cycCout(1).slice(1)];
    const allY = [...cinPts, ...coutPts].map(p => p[1]);
    const yStep = niceStep(Math.max(...allY) - Math.min(...allY), 6);
    const yMin = Math.floor((Math.min(...allY) * 1.15) / yStep) * yStep;
    const yMax = Math.ceil((Math.max(...allY) * 1.15) / yStep) * yStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = val => padT + (1.0 - (Math.min(yMax, Math.max(yMin, val)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) yTicks.push(Number(y.toFixed(2)));
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toPath(cinPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <path d="${toPath(coutPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}"/>
      <text x="${scaleX(d).toFixed(1)}" y="${Math.max(padT + 14, scaleY(halfDiLo) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_COUT(pk) +${halfDiLo.toFixed(2)}A</text>
      <text x="${scaleX(d).toFixed(1)}" y="${Math.min(padT + plotH - 6, scaleY(iIn - wf.i_pri_pk) + 14).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_CIN(-) ${(iIn - wf.i_pri_pk).toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Capacitor AC Ripple Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Input Cap AC I_CIN(t) = I_in - I_pri(t)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Cap AC I_COUT(t) (&Delta;I_Lo triangular)</span>
      `;
    }
  }

  function renderSingleSwitchForwardStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.stressCurve || chartConfig.stressCurve.length === 0) return;

    const curve = chartConfig.stressCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vin;
    const xMax = curve[curve.length - 1].vin;
    const xSpan = Math.max(0.5, xMax - xMin);
    const maxV = Math.max(...curve.map(p => Math.max(p.v_q1_pk, p.v_pri_rst, p.vin)), 40);
    const vStep = niceStep(maxV * 1.15, 6);
    const vMax = Math.ceil((maxV * 1.12) / vStep) * vStep;
    const maxD = 100;
    const dStep = 20;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleV = v => padT + (1.0 - Math.min(vMax, Math.max(0, v)) / vMax) * plotH;
    const scaleD = d => padT + (1.0 - Math.min(maxD, Math.max(0, d)) / maxD) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) xTicks.push(Number(x.toFixed(1)));
    const vTicks = [];
    for (let v = vStep; v <= vMax + 1e-6; v += vStep) vTicks.push(Number(v.toFixed(0)));
    const dTicks = [20, 40, 60, 80, 100];

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...vTicks.map(v => {
        const y = scaleV(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v}V</text>`;
      }),
      ...dTicks.map(d => {
        const y = scaleD(d).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${d}%</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');
    const pkQ1 = curve[curve.length - 1];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <line x1="${padL}" y1="${scaleD(50).toFixed(1)}" x2="${padL + plotW}" y2="${scaleD(50).toFixed(1)}" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="5,4"/>
      <text x="${padL + 6}" y="${(scaleD(50) - 5).toFixed(1)}" fill="#dc2626" font-size="${fs}" font-weight="600" style="${HALO}">50% 1:1 Reset Ceiling</text>
      <path d="${buildPath('vin', scaleV)}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="4,3"/>
      <path d="${buildPath('v_pri_rst', scaleV)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.1 : 1.8}"/>
      <path d="${buildPath('v_q1_pk', scaleV)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('d_tot_pct', scaleD)}" fill="none" stroke="#9333ea" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="5,3"/>
      <path d="${buildPath('d_pct', scaleD)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="2,2"/>
      <circle cx="${scaleX(pkQ1.vin).toFixed(1)}" cy="${scaleV(pkQ1.v_q1_pk).toFixed(1)}" r="4.3" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(pkQ1.vin) - 8).toFixed(1)}" y="${Math.max(padT + 14, scaleV(pkQ1.v_q1_pk) - 7).toFixed(1)}" text-anchor="end" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">V_Q1(max) ${pkQ1.v_q1_pk.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">DC Input Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Q1 Off-Stress &amp; Reset Voltage (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Duty / Reset Cycle (%)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Q1 Peak Stress V_Q1 = Vin + (Vin+Vd3)*(Np/Nd)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Reflected Reset Voltage</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Conduction Duty D (Right Axis)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #9333ea;"></span>Total D + Demag t_d/Ts (Must Stay &lt; 100%)</span>
      `;
    }
  }

  function renderSingleSwitchForwardCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = wf.d;
    const dm = Math.min(0.99 - d, wf.d_demag_vmin);
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxPri = Math.max(wf.i_pri_pk, wf.i_d3_pk, 1.0);
    const pStep = niceStep(maxPri * 1.15, 5);
    const yPriMax = Math.ceil((maxPri * 1.15) / pStep) * pStep;
    const maxSec = Math.max(wf.i_lo_pk, wf.i_lo_val, 1.0);
    const sStep = niceStep(maxSec * 1.15, 5);
    const ySecMax = Math.ceil((maxSec * 1.15) / sStep) * sStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = i => padT + (1.0 - Math.min(yPriMax, Math.max(0, i)) / yPriMax) * plotH;
    const scaleSec = i => padT + (1.0 - Math.min(ySecMax, Math.max(0, i)) / ySecMax) * plotH;

    const pTicks = [];
    for (let y = 0; y <= yPriMax + 1e-6; y += pStep) {
      if (y < yPriMax - 1e-6) pTicks.push(Number(y.toFixed(1)));
    }
    const sTicks = [];
    for (let y = sStep; y <= ySecMax + 1e-6; y += sStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(1)}A</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}A</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + d);
      const x2 = scaleX(k + d + dm);
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` +
             `<rect x="${x1.toFixed(1)}" y="${padT}" width="${(x2 - x1).toFixed(1)}" height="${plotH}" fill="rgba(217, 119, 6, 0.06)"/>` +
             (x1 - x0 >= 32 ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">t1 (Q1)</text>` : '') +
             (x2 - x1 >= 32 ? `<text x="${((x1 + x2) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#b45309" font-size="${fs}" font-weight="600" style="${HALO}">td (D3)</text>` : '');
    }).join('');

    const cycQ1 = k => [[k, 0], [k, wf.i_pri_start], [k + d, wf.i_pri_pk], [k + d, 0], [k + 1.0, 0]];
    const cycD3 = k => [[k, 0], [k + d, 0], [k + d, wf.i_d3_pk], [k + d + dm, 0], [k + 1.0, 0]];
    const cycLo = k => [[k, wf.i_lo_val], [k + d, wf.i_lo_pk], [k + 1.0, wf.i_lo_val]];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');
    const q1Pts = [...cycQ1(0), ...cycQ1(1).slice(1)];
    const d3Pts = [...cycD3(0), ...cycD3(1).slice(1)];
    const loPts = [...cycLo(0), ...cycLo(1).slice(1)];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toSec(loPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.3 : 2.0}"/>
      <path d="${toPri(d3Pts)}" fill="none" stroke="#d97706" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="4,2"/>
      <path d="${toPri(q1Pts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <circle cx="${scaleX(d).toFixed(1)}" cy="${scalePri(wf.i_pri_pk).toFixed(1)}" r="4.1" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.3"/>
      <text x="${(scaleX(d) - 6).toFixed(1)}" y="${Math.max(padT + 14, scalePri(wf.i_pri_pk) - 7).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_Q1(pk) ${wf.i_pri_pk.toFixed(2)}A</text>
      <text x="${scaleX(d + 0.04).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(wf.i_lo_pk) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_L1(pk) ${wf.i_lo_pk.toFixed(1)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary Q1 &amp; Reset D3 Current (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Output Inductor Current I_L1 (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Switch I_Q1(t) (t1 Power Transfer)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #d97706;"></span>Reset Diode I_D3(t) (t_d Demagnetization to 0 A)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Inductor I_L1(t) (Right Axis)</span>
      `;
    }
  }

  function renderSingleSwitchForwardVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = wf.d_vmax;
    const dm = Math.min(0.95 - d, wf.d_demag_vmax);
    const vInMax = wf.v_in_max;
    const vQ1Pk = wf.v_q1_max;
    const vD1Pk = wf.v_d1_vmax;
    const vD2Pk = wf.v_d2_vmax;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const yPriStep = niceStep(Math.max(vQ1Pk, 20) * 1.15, 6);
    const yPriMax = Math.ceil((vQ1Pk * 1.12) / yPriStep) * yPriStep;
    const maxSec = Math.max(vD1Pk, vD2Pk, 5);
    const ySecStep = niceStep(maxSec * 1.15, 5);
    const ySecMax = Math.ceil((maxSec * 1.15) / ySecStep) * ySecStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = v => padT + (1.0 - Math.min(yPriMax, Math.max(0, v)) / yPriMax) * plotH;
    const scaleSec = v => padT + (1.0 - Math.min(ySecMax, Math.max(0, v)) / ySecMax) * plotH;

    const pTicks = [];
    for (let y = 0; y <= yPriMax + 1e-6; y += yPriStep) {
      if (y < yPriMax - 1e-6) pTicks.push(Number(y.toFixed(0)));
    }
    const sTicks = [];
    for (let y = ySecStep; y <= ySecMax + 1e-6; y += ySecStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v}V</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}V</text>`;
      })
    ].join('');

    const dt = 0.015;
    // 3-level Q1 drain waveform: 0 during t1 [0, d], V_Q1(pk) during t_d [d, d+dm], Vin(max) during idle [d+dm, 1]
    const cycQ1 = k => [
      [k, 0], [k + d, 0], [k + d + dt, vQ1Pk], [k + d + dm, vQ1Pk],
      [k + d + dm + dt, vInMax], [k + 1.0 - dt, vInMax], [k + 1.0, 0]
    ];
    // D1 forward rectifier blocks during reset t_d, 0 during t1 and idle
    const cycD1 = k => [
      [k, 0], [k + d, 0], [k + d + dt, vD1Pk], [k + d + dm, vD1Pk],
      [k + d + dm + dt, 0], [k + 1.0, 0]
    ];
    // D2 freewheel diode blocks Vin/N during t1 [0, d], 0 during off-time
    const cycD2 = k => [[k, vD2Pk], [k + d, vD2Pk], [k + d + dt, 0], [k + 1.0 - dt, 0], [k + 1.0, vD2Pk]];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');
    const q1Pts = [...cycQ1(0), ...cycQ1(1).slice(1)];
    const d1Pts = [...cycD1(0), ...cycD1(1).slice(1)];
    const d2Pts = [...cycD2(0), ...cycD2(1).slice(1)];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toSec(d2Pts)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.0 : 1.7}" stroke-dasharray="4,2"/>
      <path d="${toSec(d1Pts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${toPri(q1Pts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <text x="${scaleX(d + dm * 0.5).toFixed(1)}" y="${Math.max(padT + 14, scalePri(vQ1Pk) - 6).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_Q1(td) ${vQ1Pk.toFixed(1)}V</text>
      <text x="${scaleX(d + dm + 0.05).toFixed(1)}" y="${Math.max(padT + 14, scalePri(vInMax) - 6).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">Idle Vin ${vInMax.toFixed(0)}V</text>
      <text x="${scaleX(0.03).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(vD2Pk) - 6).toFixed(1)}" fill="#7c3aed" font-size="${fs}" font-weight="700" style="${HALO}">D2 Block ${vD2Pk.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary FET Q1 V_DS (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Secondary D1 / D2 Blocking (V)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Q1 Drain V_ds(t) (0 during t1, 2*Vin+Vf in t_d, Vin in idle)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>${wf.isSr ? 'Forward SR Q_F Off-Stress (t_d)' : 'Rectifier D1 Blocking (Vin+Vf)*(Ns/Nd)-Vf'}</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>${wf.isSr ? 'Freewheel SR Q_R Off-Stress (t1)' : 'Freewheel D2 Blocking Vin*(Ns/Np)-Vf'}</span>
      `;
    }
  }

  function renderSingleSwitchForwardCapChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = wf.d;
    const dm = Math.min(0.99 - d, wf.d_demag_vmin);
    const iIn = wf.i_in_dc;
    const halfDi = (wf.i_lo_pk - wf.i_lo_val) / 2.0;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const cycCin = k => [
      [k, iIn], [k, iIn - wf.i_pri_start], [k + d, iIn - wf.i_pri_pk],
      [k + d, iIn + wf.i_d3_pk], [k + d + dm, iIn], [k + 1.0, iIn]
    ];
    const cycCout = k => [[k, -halfDi], [k + d, halfDi], [k + 1.0, -halfDi]];

    const cinPts = [...cycCin(0), ...cycCin(1).slice(1)];
    const coutPts = [...cycCout(0), ...cycCout(1).slice(1)];
    const allY = [...cinPts, ...coutPts].map(p => p[1]);
    const yStep = niceStep(Math.max(...allY) - Math.min(...allY), 6);
    const yMin = Math.floor((Math.min(...allY) * 1.15) / yStep) * yStep;
    const yMax = Math.ceil((Math.max(...allY) * 1.15) / yStep) * yStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = val => padT + (1.0 - (Math.min(yMax, Math.max(yMin, val)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) {
      if (Math.abs(y) < 1e-6 || (y > yMin + 1e-6 && y < yMax - 1e-6)) yTicks.push(Number(y.toFixed(2)));
    }
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}</text>`;
      })
    ].join('');

    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toPath(cinPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <path d="${toPath(coutPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}"/>
      <text x="${scaleX(d).toFixed(1)}" y="${Math.max(padT + 14, scaleY(halfDi) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_Co(pk) +${halfDi.toFixed(2)}A</text>
      <text x="${scaleX(d).toFixed(1)}" y="${Math.min(padT + plotH - 6, scaleY(iIn - wf.i_pri_pk) + 14).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_Ci(-) ${(iIn - wf.i_pri_pk).toFixed(2)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Capacitor AC Ripple Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Input Cap AC I_Ci(t) (Pulsed Q1 + Demag D3 Return)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Cap AC I_Co(t) (&Delta;I_L1 triangular)</span>
      `;
    }
  }

  function renderPosterWaveformsChart(svgEl, legendEl, chartConfig, opts = {}) {
    const pw = chartConfig && chartConfig.posterWaveforms;
    if (!svgEl || !pw || !Array.isArray(pw.channels) || pw.channels.length === 0) return;

    const channels = pw.channels;
    const nCh = channels.length;
    const w = opts.w || 820;
    const h = opts.h || (nCh >= 7 ? 560 : 500);
    const isLarge = w >= 1000;
    const padL = isLarge ? 215 : 185;
    const padR = isLarge ? 32 : 24;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 38 : 34;
    const plotW = w - padL - padR;
    const rowGap = isLarge ? 9 : 7;
    const totalAvailH = h - padT - padB;
    const rowH = Math.max(36, (totalAvailH - rowGap * (nCh - 1)) / nCh);
    const lblFs = isLarge ? '11.5' : '10';
    const tagFs = isLarge ? '10.5' : '9.2';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const scaleX = cyc => padL + (Math.min(2.0, Math.max(0.0, cyc)) / 2.0) * plotW;

    const phases = Array.isArray(pw.phases) ? pw.phases : [];
    const bandHtml = [];
    const guideHtml = [];
    for (let k = 0; k < 2; k++) {
      phases.forEach(ph => {
        const x0 = scaleX(k + ph.t0);
        const x1 = scaleX(k + ph.t1);
        const bw = Math.max(0, x1 - x0);
        if (ph.color && bw > 0.5) {
          bandHtml.push(`<rect x="${x0.toFixed(1)}" y="${padT}" width="${bw.toFixed(1)}" height="${totalAvailH.toFixed(1)}" fill="${ph.color}"/>`);
        }
        if (k + ph.t0 > 1e-6 && k + ph.t0 < 2.0 - 1e-6) {
          guideHtml.push(`<line x1="${x0.toFixed(1)}" y1="${padT}" x2="${x0.toFixed(1)}" y2="${(padT + totalAvailH).toFixed(1)}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="3,3"/>`);
        }
        if (ph.label && bw >= 24) {
          bandHtml.push(`<text x="${((x0 + x1) / 2).toFixed(1)}" y="${(padT - 8).toFixed(1)}" text-anchor="middle" fill="#475569" font-size="${tagFs}" font-weight="700">${ph.label}</text>`);
        }
      });
    }
    // Cycle boundary at t = 1.0 Ts
    guideHtml.push(`<line x1="${scaleX(1.0).toFixed(1)}" y1="${padT}" x2="${scaleX(1.0).toFixed(1)}" y2="${(padT + totalAvailH).toFixed(1)}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4,3"/>`);

    const rowsHtml = channels.map((ch, idx) => {
      const topY = padT + idx * (rowH + rowGap);
      const innerPad = Math.max(4, rowH * 0.14);
      const innerH = rowH - innerPad * 2;
      const rawPts = Array.isArray(ch.pts) ? ch.pts : [];
      const maxX = rawPts.length ? rawPts[rawPts.length - 1][0] : 1.0;
      const pts2 = maxX <= 1.01
        ? [...rawPts, ...rawPts.map(p => [p[0] + 1.0, p[1]])]
        : rawPts;

      const vals = pts2.map(p => p[1]).filter(Number.isFinite);
      const yMin = Number.isFinite(ch.yMin) ? ch.yMin : Math.min(0, ...vals);
      const yMax = Number.isFinite(ch.yMax) ? ch.yMax : Math.max(1, ...vals);
      const ySpan = Math.max(1e-6, yMax - yMin);
      const mapY = v => (topY + rowH - innerPad) - ((Math.min(yMax, Math.max(yMin, v)) - yMin) / ySpan) * innerH;

      const zeroY = mapY(0);
      const zeroLine = ch.zeroAxis && zeroY >= topY + 2 && zeroY <= topY + rowH - 2
        ? `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${(padL + plotW).toFixed(1)}" y2="${zeroY.toFixed(1)}" stroke="#94a3b8" stroke-width="1"/>`
        : '';

      const dPath = pts2.map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(p[0]).toFixed(1)},${mapY(p[1]).toFixed(1)}`).join('');
      const color = ch.color || '#1d4ed8';
      const labelY = topY + rowH * 0.42;
      const tagY = topY + rowH * 0.72;

      return `
        <rect x="${padL}" y="${topY.toFixed(1)}" width="${plotW}" height="${rowH.toFixed(1)}" fill="none" stroke="#e2e8f0" stroke-width="1"/>
        ${zeroLine}
        <text x="${padL - 10}" y="${labelY.toFixed(1)}" text-anchor="end" fill="#0f172a" font-size="${lblFs}" font-weight="700">${ch.label}</text>
        <text x="${padL - 10}" y="${tagY.toFixed(1)}" text-anchor="end" fill="${color}" font-size="${tagFs}" font-weight="600">${ch.rangeText || ''}</text>
        <path d="${dPath}" fill="none" stroke="${color}" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-linejoin="round"/>
      `;
    }).join('');

    const xTicks = [0, 0.5, 1.0, 1.5, 2.0].map(t =>
      `<text x="${scaleX(t).toFixed(1)}" y="${(padT + totalAvailH + 14).toFixed(1)}" text-anchor="middle" fill="#4b5563" font-size="${tagFs}">${t.toFixed(1)} Ts</text>`
    ).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${totalAvailH.toFixed(1)}" fill="#ffffff"/>
      ${bandHtml.join('')}
      ${guideHtml.join('')}
      ${rowsHtml}
      ${xTicks}
      <text x="${padL + plotW / 2}" y="${h - 6}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 12.5 : 10.5}" font-weight="600">${pw.xLabel || 'Normalized Switching Period (2 Cycles: t / Ts)'}</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #b91c1c;"></span>Switch / PWM / Diode Blocking Voltages</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>MOSFET, Winding &amp; Output Inductor Currents</span>
      `;
    }
  }

  function renderPushPullStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.stressCurve || chartConfig.stressCurve.length === 0) return;

    const curve = chartConfig.stressCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = curve[0].vin;
    const xMax = curve[curve.length - 1].vin;
    const xSpan = Math.max(0.5, xMax - xMin);
    const maxV = Math.max(...curve.map(p => Math.max(p.v_q1_pk, p.v_d1_pk, p.vin)), 40);
    const vStep = niceStep(maxV * 1.15, 6);
    const vMax = Math.ceil((maxV * 1.12) / vStep) * vStep;
    const maxD = 60;

    const scaleX = v => padL + ((v - xMin) / xSpan) * plotW;
    const scaleV = v => padT + (1.0 - Math.min(vMax, Math.max(0, v)) / vMax) * plotH;
    const scaleD = d => padT + (1.0 - Math.min(maxD, Math.max(0, d)) / maxD) * plotH;

    const xStep = niceStep(xSpan, 7);
    const xTicks = [];
    for (let x = Math.ceil(xMin / xStep) * xStep; x <= xMax + 1e-6; x += xStep) xTicks.push(Number(x.toFixed(1)));
    const vTicks = [];
    for (let v = vStep; v <= vMax + 1e-6; v += vStep) vTicks.push(Number(v.toFixed(0)));
    const dTicks = [10, 20, 30, 40, 50, 60];

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}</text>`;
      }),
      ...vTicks.map(v => {
        const y = scaleV(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v}V</text>`;
      }),
      ...dTicks.map(d => {
        const y = scaleD(d).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#7c3aed" font-size="${fs}">${d}%</text>`;
      })
    ].join('');

    const buildPath = (key, scaler) => curve.map((p, idx) =>
      `${idx === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${scaler(p[key]).toFixed(1)}`
    ).join('');
    const pkQ1 = curve[curve.length - 1];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <line x1="${padL}" y1="${scaleD(50).toFixed(1)}" x2="${padL + plotW}" y2="${scaleD(50).toFixed(1)}" stroke="#dc2626" stroke-width="1.3" stroke-dasharray="5,4"/>
      <text x="${padL + 6}" y="${(scaleD(50) - 5).toFixed(1)}" fill="#dc2626" font-size="${fs}" font-weight="600" style="${HALO}">50% Shoot-Through Ceiling</text>
      <path d="${buildPath('vin', scaleV)}" fill="none" stroke="#9ca3af" stroke-width="${isLarge ? 1.8 : 1.5}" stroke-dasharray="4,3"/>
      <path d="${buildPath('v_d1_pk', scaleV)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.1 : 1.8}"/>
      <path d="${buildPath('v_q1_pk', scaleV)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <path d="${buildPath('d_pct', scaleD)}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="3,2"/>
      <circle cx="${scaleX(pkQ1.vin).toFixed(1)}" cy="${scaleV(pkQ1.v_q1_pk).toFixed(1)}" r="4.3" fill="#b91c1c" stroke="#ffffff" stroke-width="1.4"/>
      <text x="${(scaleX(pkQ1.vin) - 8).toFixed(1)}" y="${Math.max(padT + 14, scaleV(pkQ1.v_q1_pk) - 7).toFixed(1)}" text-anchor="end" fill="#b91c1c" font-size="${fs}" font-weight="700" style="${HALO}">V_Q1(max) ${pkQ1.v_q1_pk.toFixed(0)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">DC Input Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary &amp; Rectifier Blocking Voltage (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#7c3aed" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Per-Switch Duty D (%)</text>
    `;

    if (legendEl) {
      const fetLabel = chartConfig.fetLabel || 'Primary FET Q1/Q2 Stress V_Q1 = 2*Vin';
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>${fetLabel}</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Rectifier PIV V_D1</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dotted #7c3aed;"></span>Per-Switch Duty D (Right Axis, &lt; 50%)</span>
      `;
    }
  }

  function renderPushPullCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = Math.min(0.49, Math.max(0.02, wf.d));
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const maxPri = Math.max(wf.i_pri_pk, 1.0);
    const pStep = niceStep(maxPri * 1.15, 5);
    const yPriMax = Math.ceil((maxPri * 1.15) / pStep) * pStep;
    const maxSec = Math.max(wf.i_lo_pk, wf.i_lo_val, 1.0);
    const sStep = niceStep(maxSec * 1.15, 5);
    const ySecMax = Math.ceil((maxSec * 1.15) / sStep) * sStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = i => padT + (1.0 - Math.min(yPriMax, Math.max(0, i)) / yPriMax) * plotH;
    const scaleSec = i => padT + (1.0 - Math.min(ySecMax, Math.max(0, i)) / ySecMax) * plotH;

    const pTicks = [];
    for (let y = 0; y <= yPriMax + 1e-6; y += pStep) {
      if (y < yPriMax - 1e-6) pTicks.push(Number(y.toFixed(1)));
    }
    const sTicks = [];
    for (let y = sStep; y <= ySecMax + 1e-6; y += sStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(1)}A</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}A</text>`;
      })
    ].join('');

    const shadeHtml = [0, 1].map(k => {
      const x0 = scaleX(k);
      const x1 = scaleX(k + d);
      const x2 = scaleX(k + 0.5);
      const x3 = scaleX(k + 0.5 + d);
      return `<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" fill="rgba(29, 78, 216, 0.045)"/>` +
             `<rect x="${x2.toFixed(1)}" y="${padT}" width="${(x3 - x2).toFixed(1)}" height="${plotH}" fill="rgba(124, 58, 237, 0.045)"/>` +
             (x1 - x0 >= 28 ? `<text x="${((x0 + x1) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">Q1 (t1)</text>` : '') +
             (x3 - x2 >= 28 ? `<text x="${((x2 + x3) / 2).toFixed(1)}" y="${padT + 15}" text-anchor="middle" fill="#7c3aed" font-size="${fs}" font-weight="600" style="${HALO}">Q2</text>` : '');
    }).join('');

    const cycQ1 = k => [[k, 0], [k, wf.i_pri_val], [k + d, wf.i_pri_pk], [k + d, 0], [k + 1.0, 0]];
    const cycQ2 = k => [[k, 0], [k + 0.5, 0], [k + 0.5, wf.i_pri_val], [k + 0.5 + d, wf.i_pri_pk], [k + 0.5 + d, 0], [k + 1.0, 0]];
    const cycLo = k => [[k, wf.i_lo_val], [k + d, wf.i_lo_pk], [k + 0.5, wf.i_lo_val], [k + 0.5 + d, wf.i_lo_pk], [k + 1.0, wf.i_lo_val]];
    const cycNs2 = k => wf.isFullBridge
      ? [[k, 0], [k, wf.i_lo_val], [k + d, wf.i_lo_pk], [k + d, 0], [k + 1.0, 0]]
      : [
          [k, 0.5 * wf.i_lo_val], [k, wf.i_lo_val], [k + d, wf.i_lo_pk],
          [k + d, 0.5 * wf.i_lo_pk], [k + 0.5, 0.5 * wf.i_lo_val], [k + 0.5, 0],
          [k + 0.5 + d, 0], [k + 0.5 + d, 0.5 * wf.i_lo_pk], [k + 1.0, 0.5 * wf.i_lo_val]
        ];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${shadeHtml}
      ${gridHtml}
      <path d="${toSec([...cycLo(0), ...cycLo(1).slice(1)])}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.3 : 2.0}"/>
      <path d="${toSec([...cycNs2(0), ...cycNs2(1).slice(1)])}" fill="none" stroke="#7c3aed" stroke-width="${isLarge ? 2.0 : 1.7}" stroke-dasharray="4,2"/>
      <path d="${toPri([...cycQ2(0), ...cycQ2(1).slice(1)])}" fill="none" stroke="#d97706" stroke-width="${isLarge ? 2.0 : 1.7}" stroke-dasharray="5,3"/>
      <path d="${toPri([...cycQ1(0), ...cycQ1(1).slice(1)])}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <circle cx="${scaleX(d).toFixed(1)}" cy="${scalePri(wf.i_pri_pk).toFixed(1)}" r="4.1" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.3"/>
      <text x="${(scaleX(d) + 6).toFixed(1)}" y="${Math.max(padT + 14, scalePri(wf.i_pri_pk) - 6).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_Q1(pk) ${wf.i_pri_pk.toFixed(2)}A</text>
      <text x="${scaleX(0.5 + d + 0.03).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(wf.i_lo_pk) - 6).toFixed(1)}" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">I_L1(pk) ${wf.i_lo_pk.toFixed(1)}A (2*fsw)</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary Q1 &amp; Q2 Current (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Inductor I_L1 &amp; Ns2 Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Switch I_Q1(t) (t1)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #d97706;"></span>Primary Switch I_Q2(t) (180 deg shifted)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>2*f_sw Inductor I_L1(t) (Right Axis)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #7c3aed;"></span>${wf.isFullBridge ? 'Secondary Bridge Leg I_Ns(t)' : 'Ns2 Winding Split (100% / 50% / 0% / 50%)'}</span>
      `;
    }
  }

  function renderPushPullVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = Math.min(0.49, Math.max(0.02, wf.d_vmax));
    const vInMax = wf.v_in_max;
    const vQ1Pk = wf.v_q1_vmax;
    const vD1Pk = wf.v_d1_vmax;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const yPriStep = niceStep(Math.max(vQ1Pk, 20) * 1.15, 6);
    const yPriMax = Math.ceil((vQ1Pk * 1.12) / yPriStep) * yPriStep;
    const ySecStep = niceStep(Math.max(vD1Pk, 5) * 1.15, 5);
    const ySecMax = Math.ceil((Math.max(vD1Pk, 5) * 1.15) / ySecStep) * ySecStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = v => padT + (1.0 - Math.min(yPriMax, Math.max(0, v)) / yPriMax) * plotH;
    const scaleSec = v => padT + (1.0 - Math.min(ySecMax, Math.max(0, v)) / ySecMax) * plotH;

    const pTicks = [];
    for (let y = 0; y <= yPriMax + 1e-6; y += yPriStep) {
      if (y < yPriMax - 1e-6) pTicks.push(Number(y.toFixed(0)));
    }
    const sTicks = [];
    for (let y = ySecStep; y <= ySecMax + 1e-6; y += ySecStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v}V</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}V</text>`;
      })
    ].join('');

    const dt = 0.012;
    const vMid = Number.isFinite(wf.v_mid) ? wf.v_mid : vInMax;
    const pkTag = wf.pkTag || '2*Vin';
    const deadTag = wf.deadTag || 'Dead Vin';
    const cycQ1 = k => [
      [k, 0], [k + d, 0], [k + d + dt, vMid], [k + 0.5, vMid],
      [k + 0.5 + dt, vQ1Pk], [k + 0.5 + d, vQ1Pk], [k + 0.5 + d + dt, vMid], [k + 1.0 - dt, vMid], [k + 1.0, 0]
    ];
    const cycD1 = k => [
      [k, 0], [k + 0.5, 0], [k + 0.5 + dt, vD1Pk], [k + 0.5 + d, vD1Pk], [k + 0.5 + d + dt, 0], [k + 1.0, 0]
    ];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toSec([...cycD1(0), ...cycD1(1).slice(1)])}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${toPri([...cycQ1(0), ...cycQ1(1).slice(1)])}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <text x="${scaleX(0.5 + d * 0.5).toFixed(1)}" y="${Math.max(padT + 14, scalePri(vQ1Pk) - 6).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">${pkTag} ${vQ1Pk.toFixed(0)}V</text>
      <text x="${scaleX(d + 0.04).toFixed(1)}" y="${Math.max(padT + 14, scalePri(vMid) - 6).toFixed(1)}" fill="#1d4ed8" font-size="${fs}" font-weight="600" style="${HALO}">${deadTag} ${vMid.toFixed(0)}V</text>
      <text x="${scaleX(1.5 + d * 0.5).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(vD1Pk) - 6).toFixed(1)}" text-anchor="middle" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">V_D1 ${vD1Pk.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary FET Q1 V_DS (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Secondary Rectifier Blocking (V)</text>
    `;

    if (legendEl) {
      const fetLeg = wf.fetLeg || 'Q1 Drain V_ds(t) (0 in t1, Vin in t2, 2*Vin during Q2)';
      const recLeg = wf.recLeg || (wf.isFullBridge ? 'Bridge Diode PIV Vin*(Ns/Np)-Vf' : 'Rectifier D1 PIV 2*Vin*(Ns/Np)-Vf');
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>${fetLeg}</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>${recLeg}</span>
      `;
    }
  }

  function renderPushPullCapChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const d = Math.min(0.49, Math.max(0.02, wf.d));
    const iIn = wf.i_in_dc;
    const halfDi = (wf.i_lo_pk - wf.i_lo_val) / 2.0;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const cycCin = wf.isHalfBridge
      ? k => [
          [k, 0], [k, 0.5 * wf.i_pri_val], [k + d, 0.5 * wf.i_pri_pk], [k + d, 0],
          [k + 0.5, 0], [k + 0.5, -0.5 * wf.i_pri_val], [k + 0.5 + d, -0.5 * wf.i_pri_pk], [k + 0.5 + d, 0], [k + 1.0, 0]
        ]
      : k => [
          [k, iIn], [k, iIn - wf.i_pri_val], [k + d, iIn - wf.i_pri_pk], [k + d, iIn],
          [k + 0.5, iIn], [k + 0.5, iIn - wf.i_pri_val], [k + 0.5 + d, iIn - wf.i_pri_pk], [k + 0.5 + d, iIn], [k + 1.0, iIn]
        ];
    const cycCout = k => [[k, -halfDi], [k + d, halfDi], [k + 0.5, -halfDi], [k + 0.5 + d, halfDi], [k + 1.0, -halfDi]];

    const cinPts = [...cycCin(0), ...cycCin(1).slice(1)];
    const coutPts = [...cycCout(0), ...cycCout(1).slice(1)];
    const allY = [...cinPts, ...coutPts].map(p => p[1]);
    const ySpanRaw = Math.max(1.0, Math.max(...allY) - Math.min(...allY));
    const yStep = niceStep(ySpanRaw, 6);
    const yMin = Math.floor((Math.min(...allY) * 1.15) / yStep) * yStep;
    const yMax = Math.max(yMin + yStep, Math.ceil((Math.max(...allY) * 1.15) / yStep) * yStep);

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scaleY = val => padT + (1.0 - (Math.min(yMax, Math.max(yMin, val)) - yMin) / (yMax - yMin)) * plotH;

    const yTicks = [];
    for (let y = yMin; y <= yMax + 1e-6; y += yStep) yTicks.push(Number(y.toFixed(2)));
    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}A</text>`;
      })
    ].join('');

    const toPath = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleY(pt[1]).toFixed(1)}`).join('');
    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toPath(coutPts)}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.3 : 2.0}"/>
      <path d="${toPath(cinPts)}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(min) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">2*f_sw Capacitor AC Ripple Current (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>${wf.isHalfBridge ? 'Split Bus Cap I_C1(t) = +/-0.5*I_pri(t) (@ f_sw)' : 'Input Cap AC I_CIN(t) = I_in - I_pri(t) (@ 2*f_sw)'}</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Cap AC I_COUT(t) (@ 2*f_sw)</span>
      `;
    }
  }

  function renderPsfbStressChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !Array.isArray(chartConfig.stressCurve) || !chartConfig.stressCurve.length) return;

    const pts = chartConfig.stressCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 124 : 108;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = pts[0].vin;
    const xMax = Math.max(xMin + 1e-6, pts[pts.length - 1].vin);
    const maxV = Math.max(...pts.map(p => Math.max(p.v_q1_pk || 0, p.v_d1_pk || 0)), 20);
    const vStep = niceStep(maxV * 1.15, 6);
    const vMax = Math.ceil((maxV * 1.12) / vStep) * vStep;

    const maxD = Math.max(...pts.map(p => Math.max(p.d_cmd_pct || 0, p.d_eff_pct || 0)), 50);
    const dMax = maxD > 100 ? 120 : 100;

    const scaleX = v => padL + ((v - xMin) / (xMax - xMin)) * plotW;
    const scaleV = v => padT + (1.0 - Math.min(vMax, Math.max(0, v)) / vMax) * plotH;
    const scaleD = d => padT + (1.0 - Math.min(dMax, Math.max(0, d)) / dMax) * plotH;

    const xTicks = [];
    for (let i = 0; i <= 5; i++) xTicks.push(xMin + ((xMax - xMin) * i) / 5);
    const vTicks = [];
    for (let y = 0; y <= vMax + 1e-6; y += vStep) {
      if (y < vMax - 1e-6) vTicks.push(Number(y.toFixed(1)));
    }
    const dStep = dMax === 120 ? 30 : 25;
    const dTicks = [];
    for (let d = 0; d <= dMax; d += dStep) dTicks.push(d);

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(0)}V</text>`;
      }),
      ...vTicks.map(v => {
        const y = scaleV(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(0)}V</text>`;
      }),
      ...dTicks.map(d => {
        const y = scaleD(d).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#dc2626" font-size="${fs}">${d}%</text>`;
      })
    ].join('');

    const pathOf = (yFn) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(p.vin).toFixed(1)},${yFn(p).toFixed(1)}`).join('');
    const first = pts[0];
    const last = pts[pts.length - 1];

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${pathOf(p => scaleV(p.v_q1_pk))}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.5 : 2.1}"/>
      <path d="${pathOf(p => scaleV(p.v_d1_pk))}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}"/>
      <path d="${pathOf(p => scaleD(p.d_eff_pct))}" fill="none" stroke="#d97706" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${pathOf(p => scaleD(p.d_cmd_pct))}" fill="none" stroke="#dc2626" stroke-width="${isLarge ? 2.4 : 2.0}"/>
      <text x="${scaleX(last.vin) - 4}" y="${Math.max(padT + 14, scaleV(last.v_q1_pk) - 6).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_Q1=${last.v_q1_pk.toFixed(0)}V</text>
      <text x="${scaleX(last.vin) - 4}" y="${Math.max(padT + 14, scaleV(last.v_d1_pk) - 6).toFixed(1)}" text-anchor="end" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">V_D1=${last.v_d1_pk.toFixed(1)}V</text>
      <text x="${scaleX(first.vin) + 6}" y="${Math.max(padT + 14, scaleD(first.d_cmd_pct) - 6).toFixed(1)}" text-anchor="start" fill="#dc2626" font-size="${fs}" font-weight="700" style="${HALO}">D_cmd=${first.d_cmd_pct.toFixed(1)}%</text>
      <text x="${scaleX(first.vin) + 6}" y="${Math.min(padT + plotH - 6, scaleD(first.d_eff_pct) + 14).toFixed(1)}" text-anchor="start" fill="#d97706" font-size="${fs}" font-weight="700" style="${HALO}">D_eff=${first.d_eff_pct.toFixed(1)}%</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Input DC Bus Voltage Vin (V)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Peak Blocking Stress (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#dc2626" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Phase-Shift Duty (%)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary FET V_Q1..Q4 = Vin</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Secondary Rectifier V_D1 PIV</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #d97706;"></span>Effective Duty D_eff (%)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #dc2626;"></span>Commanded Duty D_cmd = D_eff + dD_loss (%)</span>
      `;
    }
  }

  function renderPsfbZvsChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !Array.isArray(chartConfig.zvsCurve) || !chartConfig.zvsCurve.length) return;

    const pts = chartConfig.zvsCurve;
    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 42 : 34;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const xMin = pts[0].i_out;
    const xMax = Math.max(xMin + 1e-6, pts[pts.length - 1].i_out);
    const maxE = Math.max(...pts.map(p => Math.max(p.e_ind_uJ || 0, p.e_zvs_uJ || 0)), 10);
    const yStep = niceStep(maxE * 1.15, 6);
    const yMax = Math.ceil((maxE * 1.12) / yStep) * yStep;

    const scaleX = iVal => padL + ((iVal - xMin) / (xMax - xMin)) * plotW;
    const scaleY = eVal => padT + (1.0 - Math.min(yMax, Math.max(0, eVal)) / yMax) * plotH;

    const xTicks = [];
    for (let i = 0; i <= 5; i++) xTicks.push(xMin + ((xMax - xMin) * i) / 5);
    const yTicks = [];
    for (let y = 0; y <= yMax + 1e-6; y += yStep) {
      if (y < yMax - 1e-6) yTicks.push(Number(y.toFixed(1)));
    }

    const gridHtml = [
      ...xTicks.map(v => {
        const x = scaleX(v).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${v.toFixed(1)}A</text>`;
      }),
      ...yTicks.map(v => {
        const y = scaleY(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(0)}uJ</text>`;
      })
    ].join('');

    const pathOf = (yFn) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${scaleX(p.i_out).toFixed(1)},${yFn(p).toFixed(1)}`).join('');
    const eReq = pts[0].e_zvs_uJ || 0;
    const xThresh = Number.isFinite(chartConfig.i_out_zvs_thresh)
      ? chartConfig.i_out_zvs_thresh
      : (pts.find(p => p.e_ind_uJ >= p.e_zvs_uJ) || {}).i_out;
    const last = pts[pts.length - 1];

    const markerHtml = (Number.isFinite(xThresh) && xThresh >= xMin && xThresh <= xMax) ? (() => {
      const cx = scaleX(xThresh).toFixed(1);
      const cy = scaleY(eReq).toFixed(1);
      return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="#15803d" stroke="#ffffff" stroke-width="1.5"/>` +
             `<text x="${cx}" y="${Math.max(padT + 14, Number(cy) - 10).toFixed(1)}" text-anchor="middle" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">ZVS > ${xThresh.toFixed(1)}A</text>`;
    })() : '';

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${pathOf(p => scaleY(p.e_zvs_uJ))}" fill="none" stroke="#dc2626" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="6,4"/>
      <path d="${pathOf(p => scaleY(p.e_ind_uJ))}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      ${markerHtml}
      <text x="${scaleX(last.i_out) - 4}" y="${Math.max(padT + 14, scaleY(last.e_ind_uJ) - 7).toFixed(1)}" text-anchor="end" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">E_ind=${last.e_ind_uJ.toFixed(1)}uJ</text>
      <text x="${padL + 8}" y="${Math.max(padT + 14, scaleY(eReq) - 6).toFixed(1)}" text-anchor="start" fill="#dc2626" font-size="${fs}" font-weight="700" style="${HALO}">E_ZVS=${eReq.toFixed(1)}uJ</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Output Load Current I_out (A)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Inductive &amp; Capacitive ZVS Energy (uJ)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Available Shim Energy E_ind = 0.5*(L_sh+L_lk)*I_pri^2 (uJ)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #dc2626;"></span>Required Leg Energy E_ZVS = 0.5*(2*C_oss+C_w)*Vin^2 (uJ)</span>
      `;
    }
  }

  function renderPsfbCurrentChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const tPh = Math.min(0.46, Math.max(0.03, wf.t_ph || 0.1));
    const iPriPk = Math.max(0.2, wf.i_pri_pk || 1);
    const iPriMin = Math.max(0.1, wf.i_pri_min || iPriPk * 0.8);
    const iPriNeg = Math.min(-0.1, wf.i_pri_neg || -iPriMin * 0.7);
    const iCirc = Math.max(0.1, wf.i_pri_circ || iPriMin * 0.9);
    const iLoVal = Math.max(0, wf.i_lo_val || 1);
    const iLoPk = Math.max(iLoVal + 0.2, wf.i_lo_pk || 2);

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 128 : 112;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const yPriStep = niceStep(iPriPk * 2.3, 6);
    const yPriBound = Math.ceil((iPriPk * 1.15) / yPriStep) * yPriStep;
    const yLoStep = niceStep(iLoPk * 1.15, 5);
    const yLoMax = Math.ceil((iLoPk * 1.12) / yLoStep) * yLoStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = iVal => padT + (1.0 - (Math.min(yPriBound, Math.max(-yPriBound, iVal)) + yPriBound) / (2 * yPriBound)) * plotH;
    const scaleLo = iVal => padT + (1.0 - Math.min(yLoMax, Math.max(0, iVal)) / yLoMax) * plotH;

    const pTicks = [];
    for (let y = -yPriBound + yPriStep; y <= yPriBound - 1e-6; y += yPriStep) pTicks.push(Number(y.toFixed(1)));
    const sTicks = [];
    for (let y = 0; y <= yLoMax + 1e-6; y += yLoStep) {
      if (y < yLoMax - 1e-6) sTicks.push(Number(y.toFixed(1)));
    }

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v.toFixed(1)}A</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleLo(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}A</text>`;
      })
    ].join('');

    const dt = 0.01;
    const cycQ1 = k => [
      [k, iPriNeg], [k + tPh, iPriNeg * 0.9], [k + tPh + dt, iPriMin], [k + 0.5, iPriPk],
      [k + 0.5 + dt, 0], [k + 1.0 - dt, 0], [k + 1.0, iPriNeg]
    ];
    const cycNp = k => [
      [k, -iCirc], [k + tPh, -iCirc * 0.85], [k + tPh + dt, iPriMin], [k + 0.5, iPriPk],
      [k + 0.5 + dt, iCirc], [k + 0.5 + tPh, iCirc * 0.85], [k + 0.5 + tPh + dt, -iPriMin], [k + 1.0, -iPriPk]
    ];
    const cycLo = k => [
      [k, iLoPk], [k + tPh, iLoVal], [k + 0.5, iLoPk], [k + 0.5 + tPh, iLoVal], [k + 1.0, iLoPk]
    ];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toLo = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleLo(pt[1]).toFixed(1)}`).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toLo([...cycLo(0), ...cycLo(1).slice(1)])}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}"/>
      <path d="${toPri([...cycNp(0), ...cycNp(1).slice(1)])}" fill="none" stroke="#dc2626" stroke-width="${isLarge ? 2.1 : 1.8}" stroke-dasharray="5,3"/>
      <path d="${toPri([...cycQ1(0), ...cycQ1(1).slice(1)])}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <text x="${scaleX(0.5).toFixed(1)}" y="${Math.max(padT + 14, scalePri(iPriPk) - 6).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">I_pri(pk)=${iPriPk.toFixed(2)}A</text>
      <text x="${scaleX(tPh * 0.5).toFixed(1)}" y="${Math.max(padT + 14, scalePri(iPriNeg * 0.45) + 4).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">ZVS</text>
      <text x="${scaleX(1.75).toFixed(1)}" y="${Math.max(padT + 14, scaleLo(iLoPk) - 6).toFixed(1)}" text-anchor="middle" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">L1 ${iLoVal.toFixed(1)}-${iLoPk.toFixed(1)}A</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary I_Q1 &amp; Bipolar I_Np (A)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Output Choke I_L1 @ 2*f_sw (A)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary FET I_Q1(t) (Negative ZVS Transition Current)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #dc2626;"></span>Bipolar Transformer I_Np(t) (Circulating during t_ph)</span>
        <span class="legend-item"><span class="legend-swatch" style="background: #15803d;"></span>Output Inductor I_L1(t) (@ 2*f_sw)</span>
      `;
    }
  }

  function renderPsfbVoltageChart(svgEl, legendEl, chartConfig, opts = {}) {
    if (!svgEl || !chartConfig || !chartConfig.waveform) return;

    const wf = chartConfig.waveform;
    const tPh = Math.min(0.46, Math.max(0.03, wf.t_ph || 0.1));
    const vInMax = Math.max(10, wf.v_q1_max || wf.v_in_max || 410);
    const vD1Pk = Math.max(2, wf.v_d1_vmax || 20);

    const w = opts.w || 820;
    const h = opts.h || 350;
    const isLarge = w >= 1000;
    const padL = isLarge ? 70 : 62;
    const padR = isLarge ? 132 : 116;
    const padT = isLarge ? 30 : 26;
    const padB = isLarge ? 52 : 46;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const fs = isLarge ? '12' : '10.5';

    svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const yPriStep = niceStep(vInMax * 2.3, 6);
    const yPriBound = Math.ceil((vInMax * 1.15) / yPriStep) * yPriStep;
    const ySecStep = niceStep(vD1Pk * 1.45, 4);
    const ySecMax = Math.ceil((vD1Pk * 1.45) / ySecStep) * ySecStep;

    const scaleX = cyc => padL + (cyc / 2.0) * plotW;
    const scalePri = v => padT + (1.0 - (Math.min(yPriBound, Math.max(-yPriBound, v)) + yPriBound) / (2 * yPriBound)) * plotH;
    const scaleSec = v => scalePri(0) - (Math.min(ySecMax, Math.max(0, v)) / ySecMax) * (plotH * 0.48);

    const pTicks = [];
    for (let y = -yPriBound + yPriStep; y <= yPriBound - 1e-6; y += yPriStep) pTicks.push(Number(y.toFixed(0)));
    const sTicks = [0];
    for (let y = ySecStep; y <= ySecMax + 1e-6; y += ySecStep) sTicks.push(Number(y.toFixed(1)));

    const gridHtml = [
      ...[0, 0.5, 1.0, 1.5, 2.0].map(t => {
        const x = scaleX(t).toFixed(1);
        return `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#eef2f6" stroke-width="1"/>` +
               `<text x="${x}" y="${padT + plotH + (isLarge ? 20 : 17)}" text-anchor="middle" fill="#4b5563" font-size="${fs}">${t.toFixed(1)} Ts</text>`;
      }),
      ...pTicks.map(v => {
        const y = scalePri(v).toFixed(1);
        const isZero = Math.abs(v) < 1e-6;
        return `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="${isZero ? '#9ca3af' : '#eef2f6'}" stroke-width="${isZero ? '1.3' : '1'}"/>` +
               `<text x="${padL - 9}" y="${Number(y) + 4}" text-anchor="end" fill="#1d4ed8" font-size="${fs}">${v}V</text>`;
      }),
      ...sTicks.map(v => {
        const y = scaleSec(v).toFixed(1);
        return `<text x="${padL + plotW + 8}" y="${Number(y) + 4}" text-anchor="start" fill="#15803d" font-size="${fs}">${v.toFixed(1)}V</text>`;
      })
    ].join('');

    const dt = 0.01;
    const cycVab = k => [
      [k, 0], [k + tPh, 0], [k + tPh + dt, vInMax], [k + 0.5, vInMax],
      [k + 0.5 + dt, 0], [k + 0.5 + tPh, 0], [k + 0.5 + tPh + dt, -vInMax], [k + 1.0, -vInMax], [k + 1.0 + dt, 0]
    ];
    const cycQ1 = k => [
      [k, 0], [k + 0.5, 0], [k + 0.5 + dt, vInMax], [k + 1.0 - dt, vInMax], [k + 1.0, 0]
    ];
    const cycD1 = k => [
      [k, 0], [k + 0.5 + tPh, 0], [k + 0.5 + tPh + dt, vD1Pk], [k + 1.0 - dt, vD1Pk], [k + 1.0, 0]
    ];

    const toPri = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scalePri(pt[1]).toFixed(1)}`).join('');
    const toSec = pts => pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${scaleX(pt[0]).toFixed(1)},${scaleSec(pt[1]).toFixed(1)}`).join('');

    svgEl.innerHTML = `
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#ffffff" stroke="#d1d5db" stroke-width="1"/>
      ${gridHtml}
      <path d="${toSec([...cycD1(0), ...cycD1(1).slice(1)])}" fill="none" stroke="#15803d" stroke-width="${isLarge ? 2.2 : 1.9}" stroke-dasharray="5,3"/>
      <path d="${toPri([...cycQ1(0), ...cycQ1(1).slice(1)])}" fill="none" stroke="#d97706" stroke-width="${isLarge ? 2.0 : 1.7}" stroke-dasharray="3,3"/>
      <path d="${toPri([...cycVab(0).slice(0, -1), ...cycVab(1).slice(0, -1)])}" fill="none" stroke="#1d4ed8" stroke-width="${isLarge ? 2.6 : 2.2}"/>
      <text x="${scaleX(0.25 + tPh * 0.5).toFixed(1)}" y="${Math.max(padT + 14, scalePri(vInMax) - 6).toFixed(1)}" text-anchor="middle" fill="#1d4ed8" font-size="${fs}" font-weight="700" style="${HALO}">V_AB=+/-${vInMax.toFixed(0)}V</text>
      <text x="${scaleX(0.75 + tPh * 0.5).toFixed(1)}" y="${Math.max(padT + 14, scaleSec(vD1Pk) - 6).toFixed(1)}" text-anchor="middle" fill="#15803d" font-size="${fs}" font-weight="700" style="${HALO}">V_D1=${vD1Pk.toFixed(1)}V</text>
      <text x="${padL + plotW / 2}" y="${h - 9}" text-anchor="middle" fill="#374151" font-size="${isLarge ? 13 : 11}" font-weight="600">Normalized Switching Period @ Vin(max) (t / Ts)</text>
      <text x="${isLarge ? 19 : 16}" y="${padT + plotH / 2}" text-anchor="middle" fill="#1d4ed8" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(-90 ${isLarge ? 19 : 16} ${padT + plotH / 2})">Primary Bridge V_AB &amp; Q1 V_DS (V)</text>
      <text x="${w - (isLarge ? 19 : 16)}" y="${padT + plotH / 2}" text-anchor="middle" fill="#15803d" font-size="${isLarge ? 13 : 11}" font-weight="600" transform="rotate(90 ${w - (isLarge ? 19 : 16)} ${padT + plotH / 2})">Secondary Rectifier PIV (V)</text>
    `;

    if (legendEl) {
      legendEl.innerHTML = `
        <span class="legend-item"><span class="legend-swatch" style="background: #1d4ed8;"></span>Primary Bridge V_AB(t) (+/-Vin active, 0 during t_ph)</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #d97706;"></span>50% Leg Q1 V_DS(t) = 0 / Vin</span>
        <span class="legend-item"><span class="legend-swatch" style="border-top: 2px dashed #15803d;"></span>${wf.isFullBridge ? 'Bridge Diode PIV Vin*k_div*(Ns/Np)-Vf' : 'Rectifier D1 PIV 2*Vin*k_div*(Ns/Np)-Vf'}</span>
      `;
    }
  }

  global.CalculatorChart = {
    renderGainChart,
    renderPeakGainChart,
    renderPfcStressChart,
    renderPfcHoldupChart,
    renderPfcLineCycleChart,
    renderLlcCurrentSweepChart,
    renderLlcWaveformChart,
    renderFlyBuckStressChart,
    renderFlyBuckWaveformChart,
    renderFlyBuckCapCurrentChart,
    renderFlyBuckVoltageChart,
    renderFlyBuckLossChart,
    renderFlybackStressChart,
    renderFlybackCurrentChart,
    renderFlybackVoltageChart,
    renderFlybackCapCurrentChart,
    renderFlybackLossChart,
    renderFlybackBodeChart,
    renderTwoSwitchCurrentChart,
    renderTwoSwitchVoltageChart,
    renderActiveClampStressChart,
    renderActiveClampCurrentChart,
    renderActiveClampVoltageChart,
    renderActiveClampCapChart,
    renderSingleSwitchForwardStressChart,
    renderSingleSwitchForwardCurrentChart,
    renderSingleSwitchForwardVoltageChart,
    renderSingleSwitchForwardCapChart,
    renderPushPullStressChart,
    renderPushPullCurrentChart,
    renderPushPullVoltageChart,
    renderPushPullCapChart,
    renderPosterWaveformsChart,
    renderPsfbStressChart,
    renderPsfbZvsChart,
    renderPsfbCurrentChart,
    renderPsfbVoltageChart
  };
})(window);
