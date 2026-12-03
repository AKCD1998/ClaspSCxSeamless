import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString as render } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, '..');
let vite;

function renderToString(element) {
  return render(React.createElement(MemoryRouter, { initialEntries: ['/shopee/document-sync-status'] }, element));
}

test.before(async () => {
  vite = await createServer({ root: clientRoot, logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
});

test.after(async () => { if (vite) await vite.close(); });

const cells = [
  { date: '2026-09-09', status: 'ingested', evidence: {
    dateFrom: '2026-09-09', dateTo: '2026-09-09',
    importedAt: '2026-09-10T02:10:00.000Z', observedAt: '2026-09-10T02:00:00.000Z',
    jobId: 'sc-bi-test', sourceFilename: 'sales_overview_20260909-20260909.xlsx', sourceSha256: 'a'.repeat(64),
  } },
  { date: '2026-09-08', status: 'missing' },
];

const row = {
  cadence: 'daily', expectedCount: 2, ingestedCount: 1, label: 'Business Insights — ภาพรวมยอดขาย',
  latestCoveredDate: '2026-09-09', latestImportedAt: '2026-09-10T02:10:00.000Z',
  missingCount: 1, reportType: 'business-insights', status: 'incomplete', cells,
};

const data = {
  asOfDate: '2026-09-09', days: 14, dates: ['2026-09-09', '2026-09-08'],
  shops: [
    { shopCode: 'sc-drug-store', shopName: 'SC Drug Store', incompleteRowCount: 1,
      latestImportedAt: '2026-09-10T02:10:00.000Z', rows: [row] },
    { shopCode: 'dr-morepen', shopName: 'DR.Morepen', incompleteRowCount: 0,
      latestImportedAt: '2026-09-10T02:15:00.000Z', rows: [{ ...row, status: 'complete', missingCount: 0,
        ingestedCount: 2, cells: cells.map((cell) => ({ ...cell, status: 'ingested', evidence: cells[0].evidence })) }] },
  ],
};

test('renders shop-document-date grid with exact sync meanings and evidence', async () => {
  const { ShopeeDocumentSyncStatusView } = await vite.ssrLoadModule('/src/components/ShopeeDocumentSyncStatusPanel.jsx');
  const html = renderToString(React.createElement(ShopeeDocumentSyncStatusView, {
    data, days: 14, error: '', groupFilter: 'all', isLoading: false,
    onDaysChange: () => {}, onGroupFilterChange: () => {}, onRefresh: () => {},
    onShopFilterChange: () => {}, shopFilter: 'all',
  }));
  assert.match(html, /แสดงไฟล์ที่นำเข้าแล้ว/u);
  assert.match(html, /SC Drug Store/u);
  assert.match(html, /DR\.Morepen/u);
  assert.match(html, /Business Insights — ภาพรวมยอดขาย/u);
  assert.match(html, /ดาวน์โหลดและนำเข้าแล้ว/u);
  assert.match(html, /ยังไม่มีข้อมูลในเว็บ/u);
  assert.match(html, /sales_overview_20260909-20260909\.xlsx/u);
  assert.match(html, /ขาด 1 วัน/u);
  assert.match(html, /href="\/shopee\/document-sync-status\?job=sc-bi-test"/u);
  assert.match(html, /shop=sc-drug-store&amp;report=business-insights&amp;date=2026-09-08/u);
});

test('verified empty e-Tax dates show observation provenance without inventing a file', async () => {
  const { ShopeeDocumentSyncStatusView } = await vite.ssrLoadModule('/src/components/ShopeeDocumentSyncStatusPanel.jsx');
  const empty = { ...row, reportType: 'etax-receipt-invoice', noFileCount: 1, status: 'complete',
    cells: [{ date: '2026-09-09', status: 'no_file', evidence: {
      jobId: 'dr-etax-empty-test', observedAt: '2026-09-10T02:00:00Z', importedAt: '2026-09-10T02:01:00Z',
    } }] };
  const html = renderToString(React.createElement(ShopeeDocumentSyncStatusView, {
    data: { ...data, shops: [{ ...data.shops[0], rows: [empty] }] }, days: 14, groupFilter: 'all', shopFilter: 'all',
  }));
  assert.match(html, /ตรวจแล้ว: Shopee ไม่มีเอกสารวันที่นี้/u);
  assert.match(html, /ตรวจครบ · ไม่มีเอกสาร 1 วัน/u);
  assert.match(html, /dr-etax-empty-test/u);
  assert.match(html, /href="\/shopee\/document-sync-status\?job=dr-etax-empty-test"/u);
  assert.doesNotMatch(html, /ไฟล์: undefined|SHA-256: undefined/u);
});
test('verified e-Tax not-ready dates are pending instead of failed and show Shopee status', async () => {
  const { ShopeeDocumentSyncStatusView } = await vite.ssrLoadModule('/src/components/ShopeeDocumentSyncStatusPanel.jsx');
  const notReady = { ...row, reportType: 'etax-receipt-invoice', notReadyCount: 1, pendingCount: 1,
    missingCount: 0, status: 'not_ready', cells: [{ date: '2026-09-09', status: 'not_ready', evidence: {
      jobId: 'dr-etax-not-ready-test', reasonCode: 'SHOPEE_ETAX_DOCUMENT_NOT_READY',
      documentStatusText: 'กำลังดำเนินการ', observedAt: '2026-09-10T02:00:00Z', importedAt: '2026-09-10T02:01:00Z',
    } }] };
  const html = renderToString(React.createElement(ShopeeDocumentSyncStatusView, {
    data: { ...data, shops: [{ ...data.shops[0], incompleteRowCount: 0, pendingRowCount: 1, rows: [notReady] }] },
    days: 14, groupFilter: 'all', shopFilter: 'all',
  }));
  assert.match(html, /ตรวจแล้ว: Shopee มีรายการ แต่เอกสารยังไม่พร้อมดาวน์โหลด/u);
  assert.match(html, /รอ Shopee ออกเอกสาร 1 วัน/u);
  assert.match(html, /สถานะจาก Shopee: กำลังดำเนินการ/u);
  assert.match(html, /dr-etax-not-ready-test/u);
  assert.doesNotMatch(html, /ไฟล์: undefined|SHA-256: undefined/u);
});
test('outside-window evidence has its own label and bound without changing generic unavailable', async () => {
  const { ShopeeDocumentSyncStatusView } = await vite.ssrLoadModule('/src/components/ShopeeDocumentSyncStatusPanel.jsx');
  const windowRow = { ...row, reportType: 'etax-receipt-invoice', outsideWindowCount: 1, status: 'complete',
    cells: [{ date: '2026-09-09', status: 'unavailable', evidence: {
      jobId: 'outside-window-test', reasonCode: 'SHOPEE_ETAX_DATE_OUTSIDE_AVAILABLE_WINDOW', earliestAvailableDate: '2026-09-10',
      observedAt: '2026-09-10T02:00:00Z', importedAt: '2026-09-10T02:01:00Z',
    } }] };
  const html = renderToString(React.createElement(ShopeeDocumentSyncStatusView, {
    data: { ...data, shops: [{ ...data.shops[0], rows: [windowRow, { ...row, reportType: 'income-pending', status: 'unavailable',
      cells: [{ date: '2026-09-09', status: 'unavailable' }] }] }] }, days: 14, groupFilter: 'all', shopFilter: 'all',
  }));
  assert.match(html, /ตรวจแล้ว: Shopee ไม่เปิดให้เลือกวันที่นี้ \(นอกช่วงย้อนหลัง\)/u);
  assert.match(html, /ตรวจครบ · นอกช่วงย้อนหลัง 1 วัน/u);
  assert.match(html, /เลือกย้อนหลังได้ตั้งแต่:/u);
  assert.match(html, /outside-window-test/u);
  assert.match(html, /Shopee ยังไม่เปิดให้ดาวน์โหลด/u);
  assert.doesNotMatch(html, /ไฟล์: undefined|SHA-256: undefined/u);
});

test('shows not-due and Shopee-unavailable states without calling them failures', async () => {
  const { ShopeeDocumentSyncStatusView } = await vite.ssrLoadModule('/src/components/ShopeeDocumentSyncStatusPanel.jsx');
  const weeklyRows = [{ ...row, cadence: 'weekly', reportType: 'financial-statement', label: 'รายงานการเงิน',
    cells: [{ date: '2026-09-09', status: 'not_due' }], status: 'not_due', expectedCount: 0, missingCount: 0 },
  { ...row, cadence: 'weekly', reportType: 'income-pending', label: 'รายละเอียดรายรับของฉัน — รอดำเนินการ',
    cells: [{ date: '2026-09-09', status: 'unavailable' }], status: 'unavailable', expectedCount: 0, missingCount: 0 }];
  const html = renderToString(React.createElement(ShopeeDocumentSyncStatusView, {
    data: { ...data, dates: ['2026-09-09'], shops: [{ ...data.shops[0], rows: weeklyRows }] },
    days: 14, error: '', groupFilter: 'weekly', isLoading: false,
    onDaysChange: () => {}, onGroupFilterChange: () => {}, onRefresh: () => {},
    onShopFilterChange: () => {}, shopFilter: 'all',
  }));
  assert.match(html, /ยังไม่ถึงรอบที่ Shopee ออกรายงาน/u);
  assert.match(html, /Shopee ยังไม่เปิดให้ดาวน์โหลด/u);
  assert.doesNotMatch(html, /ทำงานล้มเหลว/u);
});

test('shows waiting and processing states before the daily SLA instead of a red failure', async () => {
  const { ShopeeDocumentSyncStatusView } = await vite.ssrLoadModule('/src/components/ShopeeDocumentSyncStatusPanel.jsx');
  const pendingRows = [
    { ...row, status: 'waiting', scheduleTime: '09:15', missingCount: 0, pendingCount: 1,
      cells: [{ date: '2026-09-09', status: 'waiting' }] },
    { ...row, reportType: 'orders', status: 'processing', missingCount: 0, pendingCount: 1,
      cells: [{ date: '2026-09-09', status: 'processing' }] },
  ];
  const html = renderToString(React.createElement(ShopeeDocumentSyncStatusView, {
    data: { ...data, dailyScheduleTime: '09:15', dailySlaTime: '11:00', dates: ['2026-09-09'],
      shops: [{ ...data.shops[0], incompleteRowCount: 0, pendingRowCount: 2, rows: pendingRows }] },
    days: 14, error: '', groupFilter: 'all', isLoading: false,
    onDaysChange: () => {}, onGroupFilterChange: () => {}, onRefresh: () => {},
    onShopFilterChange: () => {}, shopFilter: 'all',
  }));
  assert.match(html, /รอรอบดาวน์โหลดตามเวลาของร้าน/u);
  assert.match(html, /อยู่ในรอบดาวน์โหลดหรือนำเข้า/u);
  assert.match(html, /จะแสดงว่าขาดเมื่อเลย 11:00 น\./u);
});
