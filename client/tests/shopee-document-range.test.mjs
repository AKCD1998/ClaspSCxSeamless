import assert from 'node:assert/strict';
import test from 'node:test';
import { collectDocumentRange, documentRangeBounds, rangeIncludes } from '../src/components/shopeeDocumentRange.js';

const dates = ['2026-12-02', '2026-12-01', '2026-11-30'];

function ingested(day, jobId, sourceSha256 = jobId) {
  return { date: dates[day], status: 'ingested', evidence: { jobId, sourceSha256, sourceFilename: `${jobId}.pdf` } };
}

const rows = [
  { shopCode: 'sc', reportType: 'weekly', cells: [ingested(0, 'weekly'), ingested(1, 'weekly-copy', 'weekly'), ingested(2, 'older')] },
  { shopCode: 'dr', reportType: 'weekly', cells: [ingested(0, 'other-shop', 'weekly'), { status: 'missing' }] },
  { shopCode: 'dr', reportType: 'e-tax', cells: [{ status: 'no_file', evidence: { jobId: 'no-file' } }, ingested(1, 'invoice')] },
];

test('a reversed rectangular drag includes only the chosen rows and days', () => {
  const bounds = documentRangeBounds({ start: { row: 1, day: 1 }, end: { row: 0, day: 0 } }, rows.length);
  const selected = collectDocumentRange(rows, dates, bounds);
  assert.deepEqual(selected.dates, dates.slice(0, 2));
  assert.deepEqual(selected.documents.map(({ jobId }) => jobId), ['weekly', 'other-shop']);
  assert.equal(selected.unavailable, 1);
  assert.equal(rangeIncludes(bounds, 2, 1), false);
});

test('a date-header range selects all visible rows and excludes the no-file evidence job', () => {
  const visible = rows.slice(1);
  const bounds = documentRangeBounds({ start: { row: -1, day: 0 }, end: { row: -1, day: 1 } }, visible.length);
  const selected = collectDocumentRange(visible, dates, bounds);
  assert.deepEqual(selected.documents.map(({ jobId }) => jobId), ['other-shop', 'invoice']);
  assert.equal(selected.unavailable, 2);
});
