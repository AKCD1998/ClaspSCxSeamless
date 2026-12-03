export function documentRangeBounds(range, rowCount) {
  if (!range || !rowCount) return null;
  const { start, end } = range;
  const wholeDays = start.row === -1;
  return {
    firstRow: wholeDays ? 0 : Math.min(start.row, end.row),
    lastRow: wholeDays ? rowCount - 1 : Math.max(start.row, end.row),
    firstDay: Math.min(start.day, end.day),
    lastDay: Math.max(start.day, end.day),
  };
}

export function rangeIncludes(bounds, row, day) {
  return Boolean(bounds && row >= bounds.firstRow && row <= bounds.lastRow
    && day >= bounds.firstDay && day <= bounds.lastDay);
}

export function collectDocumentRange(rows, dates, bounds) {
  const documents = [];
  if (!bounds) return { documents, unavailable: 0, dates: [] };
  const seen = new Set();
  let unavailable = 0;
  const selectedDates = dates.slice(bounds.firstDay, bounds.lastDay + 1);
  for (const row of rows.slice(bounds.firstRow, bounds.lastRow + 1)) {
    for (const cell of row.cells.slice(bounds.firstDay, bounds.lastDay + 1)) {
      const evidence = cell.evidence;
      if (cell.status !== 'ingested' || !evidence?.jobId) {
        unavailable += 1;
        continue;
      }
      const identity = `${row.shopCode}:${row.reportType}:${evidence.sourceSha256 || evidence.jobId}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      documents.push({
        jobId: evidence.jobId,
        filename: evidence.sourceFilename || evidence.jobId,
        shopCode: row.shopCode,
        shopName: row.shopName,
        label: row.label,
        dateFrom: evidence.dateFrom || cell.date,
        dateTo: evidence.dateTo || cell.date,
      });
    }
  }
  return { documents, unavailable, dates: selectedDates };
}
