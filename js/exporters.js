/**
 * web/js/exporters.js - Generic CSV, Markdown, and Word (.docx) Exporters
 * Driven by each calculator's viewModel.report structure so new calculators
 * automatically inherit all 4 export formats.
 */
(function (global) {
  function csvCell(val) {
    return `"${String(val == null ? '' : val).replace(/"/g, '""')}"`;
  }

  function toCsv(rows) {
    return rows.map(r => r.map(csvCell).join(',')).join('\n');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadText(textContent, filename, mime = 'text/plain;charset=utf-8;') {
    const blob = new Blob([textContent], { type: mime });
    downloadBlob(blob, filename);
  }

  function downloadCSV(csvContent, filename) {
    const blob = new Blob(['\ufeff', csvContent], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
  }

  function createZipUint8Array(files) {
    const enc = new TextEncoder();
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c >>> 0;
    }
    function crc32(bytes) {
      let crc = 0 ^ (-1);
      for (let i = 0; i < bytes.length; i++) {
        crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xFF];
      }
      return (crc ^ (-1)) >>> 0;
    }

    const entries = files.map(f => {
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const nameBytes = enc.encode(f.name);
      return { name: f.name, nameBytes, data, crc: crc32(data), size: data.length };
    });

    let totalSize = 22;
    entries.forEach(e => {
      totalSize += 30 + e.nameBytes.length + e.size + 46 + e.nameBytes.length;
    });

    const buf = new Uint8Array(totalSize);
    const view = new DataView(buf.buffer);
    let offset = 0;

    entries.forEach(e => {
      e.offset = offset;
      view.setUint32(offset, 0x04034b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 0x0800, true);
      view.setUint32(offset + 14, e.crc, true);
      view.setUint32(offset + 18, e.size, true);
      view.setUint32(offset + 22, e.size, true);
      view.setUint16(offset + 26, e.nameBytes.length, true);
      offset += 30;
      buf.set(e.nameBytes, offset);
      offset += e.nameBytes.length;
      buf.set(e.data, offset);
      offset += e.data.length;
    });

    const cdOffset = offset;
    entries.forEach(e => {
      view.setUint32(offset, 0x02014b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 20, true);
      view.setUint16(offset + 8, 0x0800, true);
      view.setUint32(offset + 16, e.crc, true);
      view.setUint32(offset + 20, e.size, true);
      view.setUint32(offset + 24, e.size, true);
      view.setUint16(offset + 28, e.nameBytes.length, true);
      view.setUint32(offset + 42, e.offset, true);
      offset += 46;
      buf.set(e.nameBytes, offset);
      offset += e.nameBytes.length;
    });
    const cdSize = offset - cdOffset;

    view.setUint32(offset, 0x06054b50, true);
    view.setUint16(offset + 8, entries.length, true);
    view.setUint16(offset + 10, entries.length, true);
    view.setUint32(offset + 12, cdSize, true);
    view.setUint32(offset + 16, cdOffset, true);

    return buf;
  }

  function escapeXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function generateWordDocxBlob(report, title = '', notes = '', chartImages = []) {
    const docTitle = title || report.title;
    const dateStr = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    const validCharts = (Array.isArray(chartImages) ? chartImages : [])
      .filter(img => img && img.pngBytes && img.pngBytes.length > 0);

    function p(text, opts = {}) {
      const rPr = ['<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>'];
      if (opts.bold) rPr.push('<w:b/>');
      if (opts.italic) rPr.push('<w:i/>');
      if (opts.size) rPr.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
      if (opts.color) rPr.push(`<w:color w:val="${opts.color}"/>`);
      const pPr = [];
      if (opts.spaceBefore || opts.spaceAfter) {
        pPr.push(`<w:spacing ${opts.spaceBefore ? `w:before="${opts.spaceBefore}"` : ''} ${opts.spaceAfter ? `w:after="${opts.spaceAfter}"` : ''}/>`);
      }
      if (opts.keepNext) pPr.push('<w:keepNext/>');
      return '<w:p>' + (pPr.length ? '<w:pPr>' + pPr.join('') + '</w:pPr>' : '') +
        '<w:r><w:rPr>' + rPr.join('') + '</w:rPr>' +
        '<w:t xml:space="preserve">' + escapeXml(text) + '</w:t></w:r></w:p>';
    }

    function table(headers, rows) {
      let t = '<w:tbl><w:tblPr>' +
        '<w:tblW w:w="5000" w:type="pct"/>' +
        '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>' +
        '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="94A3B8"/>' +
        '<w:left w:val="none"/><w:right w:val="none"/>' +
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>' +
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="F1F5F9"/>' +
        '</w:tblBorders>' +
        '<w:tblCellMar>' +
        '<w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/>' +
        '<w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/>' +
        '</w:tblCellMar>' +
        '</w:tblPr>';

      t += '<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>';
      headers.forEach(h => {
        t += '<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="1E293B"/></w:tcPr>' +
          '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r>' +
          '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:b/><w:sz w:val="18"/><w:color w:val="FFFFFF"/></w:rPr>' +
          '<w:t xml:space="preserve">' + escapeXml(h) + '</w:t></w:r></w:p></w:tc>';
      });
      t += '</w:tr>';

      rows.forEach((r, idx) => {
        const bg = idx % 2 === 1 ? ' fill="F8FAFC"' : '';
        t += '<w:tr><w:trPr><w:cantSplit/></w:trPr>';
        r.forEach((cell, cIdx) => {
          const isBold = cIdx === 0 || cIdx === 2;
          const color = cIdx === 2 ? '0F172A' : (cIdx === r.length - 1 ? '475569' : '1E293B');
          t += '<w:tc>' + (bg ? `<w:tcPr><w:shd w:val="clear" w:color="auto"${bg}/></w:tcPr>` : '') +
            '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:rPr>' +
            '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
            (isBold ? '<w:b/>' : '') + `<w:sz w:val="18"/><w:color w:val="${color}"/></w:rPr>` +
            '<w:t xml:space="preserve">' + escapeXml(cell) + '</w:t></w:r></w:p></w:tc>';
        });
        t += '</w:tr>';
      });
      return t + '</w:tbl>';
    }

    let body = '';
    body += p(docTitle, { bold: true, size: 34, color: 'B91C1C', spaceAfter: 60 });
    body += p(report.subtitle || '', { italic: true, size: 20, color: '475569', spaceAfter: 100 });
    body += p(`Generated: ${dateStr}   |   ${report.summaryLine || ''}`, { size: 18, color: '334155', spaceAfter: notes ? 60 : 140 });
    if (notes) body += p(`Engineering Notes: ${notes}`, { italic: true, size: 18, color: '475569', spaceAfter: 140 });

    if (Array.isArray(report.validation_flags) && report.validation_flags.length) {
      const badgeMap = { ok: '[PASS]', warning: '[CHECK]', danger: '[FAIL]' };
      const colorMap = { ok: '15803D', warning: 'B45309', danger: 'B91C1C' };
      body += p('Design Verification Status', { bold: true, size: 22, color: '0F172A', spaceBefore: 120, spaceAfter: 60, keepNext: true });
      report.validation_flags.forEach(f => {
        const tag = badgeMap[f.type] || '[NOTE]';
        const col = colorMap[f.type] || '334155';
        body += p(`${tag} ${f.title}: ${f.message}`, { bold: f.type !== 'ok', size: 18, color: col, spaceAfter: 50 });
      });
    }

    if (Array.isArray(report.metrics) && report.metrics.length) {
      body += p('Key Hardware Sizing Summary', { bold: true, size: 22, color: '0F172A', spaceBefore: 160, spaceAfter: 70, keepNext: true });
      body += table(
        ['Key Component / Stage', 'Target Sizing', 'Design Envelope Notes'],
        report.metrics.map(m => [m.title, `${m.value} ${m.unit || ''}`.trim(), m.subtext || ''])
      );
    }

    const specsSec = (report.sections || []).find(s => s.heading.startsWith('1.'));
    if (specsSec) {
      body += p(specsSec.heading, { bold: true, size: 24, color: '0F172A', spaceBefore: 220, spaceAfter: 80, keepNext: true });
      body += table(specsSec.headers, specsSec.rows);
    }

    if (Array.isArray(report.calculations) && report.calculations.length) {
      body += p('2. Governing Formulas & Step-by-Step Design Calculations', { bold: true, size: 24, color: '0F172A', spaceBefore: 240, spaceAfter: 80, keepNext: true });
      report.calculations.forEach(chap => {
        body += p(chap.heading, { bold: true, size: 21, color: '1E293B', spaceBefore: 160, spaceAfter: 60, keepNext: true });
        body += table(
          ['Design Quantity', 'Governing Formula', 'Substituted Calculation', 'Calculated Result'],
          (chap.items || []).map(it => [it.name, it.formula, it.substitution, it.result])
        );
      });
    }

    const secOffset = Array.isArray(report.calculations) && report.calculations.length ? 1 : 0;
    let maxSecNum = 1 + secOffset;
    (report.sections || []).forEach(sec => {
      if (sec.heading.startsWith('1.')) return;
      const cleanTitle = secOffset ? sec.heading.replace(/^(\d+)\./, (_, num) => {
        const nextNum = Number(num) + 1;
        if (nextNum > maxSecNum) maxSecNum = nextNum;
        return `${nextNum}.`;
      }) : sec.heading;
      const match = cleanTitle.match(/^(\d+)\./);
      if (match) maxSecNum = Math.max(maxSecNum, Number(match[1]));
      body += p(cleanTitle, { bold: true, size: 24, color: '0F172A', spaceBefore: 240, spaceAfter: 80, keepNext: true });
      body += table(sec.headers, sec.rows);
    });

    const mediaFiles = [];
    const docRels = [];
    if (validCharts.length > 0) {
      body += p(`${maxSecNum + 1}. Simulation Waveforms & Engineering Plots`, {
        bold: true,
        size: 24,
        color: '0F172A',
        spaceBefore: 240,
        spaceAfter: 90,
        keepNext: true
      });
      validCharts.forEach((img, idx) => {
        const imgIndex = idx + 1;
        const rId = `rIdImg${imgIndex}`;
        const mediaName = `chart${imgIndex}.png`;
        mediaFiles.push({ name: `word/media/${mediaName}`, data: img.pngBytes });
        docRels.push(
          `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/>`
        );

        const capText = img.badge ? `${imgIndex}. ${img.title} (${img.badge})` : `${imgIndex}. ${img.title}`;
        body += p(capText, { bold: true, size: 19, color: '1E293B', spaceBefore: 140, spaceAfter: 40, keepNext: true });

        const imgW = Number(img.width) > 0 ? Number(img.width) : 1280;
        const imgH = Number(img.height) > 0 ? Number(img.height) : 680;
        const cx = 5852160; // 6.4 inches at 914400 EMU/in
        const cy = Math.round(cx * (imgH / imgW));
        body += '<w:p><w:pPr><w:spacing w:before="20" w:after="140"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:noProof/></w:rPr>' +
          '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
          `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>` +
          `<wp:docPr id="${imgIndex}" name="Picture ${imgIndex}"/>` +
          '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
          '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
          '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
          '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
          `<pic:nvPicPr><pic:cNvPr id="${imgIndex}" name="${mediaName}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1" noChangeArrowheads="1"/></pic:cNvPicPr></pic:nvPicPr>` +
          `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
          `<pic:spPr bwMode="auto"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
          '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
      });
    }

    if (Array.isArray(report.designRules) && report.designRules.length) {
      body += p('Engineering Design Rules & Layout Checkpoints', { bold: true, size: 22, color: '0F172A', spaceBefore: 220, spaceAfter: 70, keepNext: true });
      report.designRules.forEach((rule, idx) => {
        body += p(`${idx + 1}. ${rule}`, { size: 18, color: '334155', spaceAfter: 50 });
      });
    }

    const sectPr = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>' +
      '<w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>';

    const docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>' +
      body + sectPr + '</w:body></w:document>';

    const zipEntries = [
      {
        name: '[Content_Types].xml',
        data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Default Extension="png" ContentType="image/png"/>' +
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
      },
      {
        name: '_rels/.rels',
        data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
      },
      { name: 'word/document.xml', data: docXml }
    ];

    if (docRels.length > 0) {
      zipEntries.push({
        name: 'word/_rels/document.xml.rels',
        data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          docRels.join('') + '</Relationships>'
      });
      mediaFiles.forEach(mf => zipEntries.push(mf));
    }

    const u8 = createZipUint8Array(zipEntries);

    return new Blob([u8], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  function generateFullReportCSV(report) {
    const rows = [
      [report.title || 'Power Electronics Design Report', report.subtitle || ''],
      ['Summary', report.summaryLine || ''],
      []
    ];
    report.sections.forEach(sec => {
      rows.push([sec.heading]);
      if (sec.headers && sec.headers.length) rows.push(sec.headers);
      sec.rows.forEach(r => rows.push(r));
      rows.push([]);
    });
    return toCsv(rows);
  }

  function generateBomCSV(bom) {
    const rows = [['Stage', 'Component', 'Calculated Stress', 'Recommended Part', 'Notes']];
    (bom || []).forEach(b => {
      rows.push([b.stage, b.component, b.calculated_stress, b.recommended_part, b.notes]);
    });
    return toCsv(rows);
  }

  const api = {
    downloadCSV,
    downloadText,
    downloadBlob,
    generateWordDocxBlob,
    generateFullReportCSV,
    generateBomCSV,
    toCsv
  };

  global.CalculatorExporters = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);

