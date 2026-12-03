const MAX_COLUMNS_PER_PAGE = 18;
const NUMERIC = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/u;

function escapeHtml(value = '') {
  return String(value ?? '').replace(/[&<>"']/gu, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function headerIndex(rows, fills) {
  const formatted = fills.slice(0, 12).findIndex((fill) => /^#[A-F0-9]{6}$/iu.test(fill || '') && fill.toUpperCase() !== '#FFFFFF');
  if (formatted !== -1) return formatted;
  return rows.slice(0, 12).findIndex((row) => {
    const populated = row.filter(Boolean);
    return populated.length >= 2 && populated.length >= row.length * .6 && populated.every((cell) => /\p{L}/u.test(cell));
  });
}

function styleForFill(fill) {
  if (!/^#[A-F0-9]{6}$/iu.test(fill || '')) return '';
  const [red, green, blue] = fill.slice(1).match(/../gu).map((value) => Number.parseInt(value, 16));
  const brightness = (red * 299 + green * 587 + blue * 114) / 1000;
  return ` style="--source-fill:${fill};--source-text:${brightness < 128 ? '#fff' : '#171717'}"`;
}

function columnGroups(count) {
  const groups = [];
  for (let start = 0; start < count; ) {
    const columns = start ? [0] : [];
    const end = Math.min(start + MAX_COLUMNS_PER_PAGE - columns.length, count);
    for (let column = start; column < end; column += 1) columns.push(column);
    groups.push(columns);
    start = end;
  }
  return groups;
}

function worksheetMarkup({ title, context, filename, sheetName, rows, rowFills = [], truncated }) {
  const header = headerIndex(rows, rowFills);
  const groups = columnGroups(Math.max(...rows.map((row) => row.length), 0));
  const landscape = groups.some((group) => group.length > 8);
  const tables = groups.map((columns, group) => {
    function renderRow(row, index) {
      const fill = styleForFill(rowFills[index]);
      const tag = index === header ? 'th' : 'td';
      const cells = columns.map((column) => {
        const value = row[column] ?? '';
        const attributes = tag === 'th' ? ' scope="col"' : NUMERIC.test(value) ? ' class="numeric"' : '';
        return `<${tag}${attributes}>${escapeHtml(value)}</${tag}>`;
      }).join('');
      return `<tr${fill}>${cells}</tr>`;
    }
    const sheetRows = rows.map(renderRow);
    const firstRows = header >= 0 ? `<thead>${sheetRows.slice(0, header + 1).join('')}</thead>` : '';
    const groupNote = groups.length > 1 ? `<p class="columns">ชุดคอลัมน์ ${group + 1} / ${groups.length}</p>` : '';
    return `<section>${groupNote}<table style="--columns:${columns.length}"${columns.length > 8 ? ' class="wide"' : ''}>
      <colgroup>${columns.map(() => '<col>').join('')}</colgroup>
      ${firstRows}<tbody>${sheetRows.slice(header + 1).join('')}</tbody></table></section>`;
  }).join('');
  return { landscape, html: `<header><h1>${escapeHtml(title || sheetName)}</h1>
    <p>${escapeHtml([context, `ชีต ${sheetName}`].filter(Boolean).join(' · '))}</p>
    <p class="file">${escapeHtml(filename)}</p>
    ${truncated ? '<p class="notice">เอกสารนี้แสดงตามขอบเขตพรีวิว กรุณาใช้ไฟล์ต้นฉบับเพื่อพิมพ์ข้อมูลครบ</p>' : ''}</header>
    ${tables}` };
}

const sheetStyles = `
      :root { color-scheme: light; color: #252525; background: #fff; }
      body { margin: 0; padding: 20px; font: 12px/1.35 Arial, Tahoma, sans-serif; }
      header { border-top: 3px solid #ee4d2d; margin-bottom: 12px; padding-top: 10px; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      p { margin: 0 0 4px; }
      .file, .columns { color: #555; font-size: .92em; overflow-wrap: anywhere; }
      .notice { margin-top: 6px; }
      section + section { margin-top: 20px; }
      table { width: 100%; min-width: calc(var(--columns) * 66px); border-collapse: collapse; table-layout: fixed; }
      .wide col:first-child { width: 12%; }
      th, td { border: 1px solid #bcbcbc; padding: 4px; overflow-wrap: anywhere; vertical-align: middle; }
      th { font-weight: 700; text-align: center; background: #ffefe8; }
      tr[style] > * { background: var(--source-fill); color: var(--source-text); }
      th { border-bottom: 2px solid #828282; }
      .numeric { text-align: right; font-variant-numeric: tabular-nums; }
      @media print {
        :root { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
        body { padding: 0; font-size: 8.5pt; line-height: 1.25; }
        header { break-after: avoid; }
        h1 { font-size: 15pt; }
        section + section { break-before: page; margin-top: 0; }
        table { min-width: 0; }
        th { padding: 1.5pt 2.5pt; }
        td { padding: 1pt 2.5pt; }
        tr { break-inside: avoid; }
      }`;

function printHtml(title, contents, pageStyles, withImages = false) {
  const imagePolicy = withImages ? '; img-src blob:' : '';
  return `<!doctype html><html lang="th"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'${imagePolicy}">
    <title>${escapeHtml(title)}</title><style>${sheetStyles}${pageStyles}</style></head>
    <body>${contents}</body></html>`;
}

export function buildShopeeSheetPrint(data) {
  const { html, landscape } = worksheetMarkup(data);
  return printHtml(`${data.sheetName} · ${data.filename}`, html, `@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }`);
}

export function batchSheetChapter(data) {
  const { html, landscape } = worksheetMarkup(data);
  return `<article class="batch-part ${landscape ? 'batch-landscape' : 'batch-portrait'}">${html}</article>`;
}

export function batchPdfChapter(url, filename, page, landscape) {
  return `<article class="batch-part batch-pdf ${landscape ? 'batch-landscape' : 'batch-portrait'}">
    <img src="${escapeHtml(url)}" alt="${escapeHtml(`${filename} · หน้า ${page}`)}"></article>`;
}

export function buildShopeeBatchPrint(chapters) {
  return printHtml('ชุดเอกสาร Shopee', chapters.join(''), `
    @page batchTall { size: A4 portrait; margin: 10mm; }
    @page batchWide { size: A4 landscape; margin: 10mm; }
    .batch-part + .batch-part { margin-top: 24px; }
    .batch-pdf img { display: block; margin: 0 auto; max-width: 100%; }
    @media print {
      .batch-part + .batch-part { break-before: page; margin-top: 0; }
      .batch-portrait { page: batchTall; }
      .batch-landscape { page: batchWide; }
      .batch-pdf { break-inside: avoid; }
      .batch-pdf img { max-width: 100%; max-height: 275mm; object-fit: contain; }
      .batch-pdf.batch-landscape img { max-height: 188mm; }
    }`, true);
}
