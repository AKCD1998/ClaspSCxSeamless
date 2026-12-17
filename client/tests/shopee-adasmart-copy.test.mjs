import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { copyScopeIsValid, copyDailyReconciliationIsValid, verifiedCopyColumns } from '../src/components/shopeeAdaSmartCopy.js';
const filters = { shopCode: 'sc-drug-store', startDate: '2026-09-01', endDate: '2026-09-01' };
const plan = { ...filters, status: 'ready', issues: [], targetCents: 10000, totalCents: 10000, varianceCents: 0,
  orderCount: 1, sourceLineCount: 1, rowCount: 2, merchandiseCents: 10000, supportCents: 0, sellerCents: 0,
  confirmedSales: { orderCount: 1 }, rows: [
    { sku: '630010066', quantity: 1, unitPrice: '33.34', amountCents: 3334, sources: [] },
    { sku: '630010066', quantity: 2, unitPrice: '33.33', amountCents: 6666, sources: [] },
  ] };
const rangeFilters = { ...filters, endDate: '2026-09-03' };
const rangePlan = { ...plan, ...rangeFilters, dailyReconciliation: [
  { date: '2026-09-01', status: 'ready', issueCount: 0, orderCount: 1, confirmedOrderCount: 1,
    totalCents: 10000, targetCents: 10000, cohortTotalCents: 10000, varianceCents: 0 },
  ...['2026-09-02', '2026-09-03'].map(date => ({ date, status: 'ready', issueCount: 0,
    orderCount: 0, confirmedOrderCount: 0, totalCents: 0, targetCents: 0, cohortTotalCents: 0, varianceCents: 0 })),
] };

test('copy columns contain only aligned values including repeated numeric SKU', () => {
  assert.deepEqual(verifiedCopyColumns(plan, filters), { sku: '630010066\n630010066', quantity: '1\n2', unitPrice: '33.34\n33.33' });
  assert.equal(copyScopeIsValid({ ...filters, shopCode: 'all' }), false);
});
test('stale filters, mismatch, unresolved units and malformed values prevent all copying', () => {
  assert.equal(verifiedCopyColumns(plan, { ...filters, startDate: '2026-09-02', endDate: '2026-09-02' }), null);
  for (const changed of [
    { ...plan, targetCents: 9999 }, { ...plan, status: 'review_required' },
    { ...plan, issues: [{ reason: 'unit unverified' }] }, { ...plan, rowCount: 3 },
    { ...plan, rows: [{ ...plan.rows[0], sku: '630010066\ninvalid' }] },
    { ...plan, rows: [{ ...plan.rows[0], quantity: 0 }] },
  ]) assert.equal(verifiedCopyColumns(changed, filters), null);
});

test('ranges require every BI day, correct daily amounts and order counts before copying aligned columns', () => {
  assert.equal(copyScopeIsValid(rangeFilters), true);
  assert.deepEqual(verifiedCopyColumns(rangePlan, rangeFilters), verifiedCopyColumns(plan, filters));
  for (const changed of [
    { ...rangePlan, dailyReconciliation: undefined },
    { ...rangePlan, dailyReconciliation: rangePlan.dailyReconciliation.slice(0, 2) },
    { ...rangePlan, dailyReconciliation: [...rangePlan.dailyReconciliation].reverse() },
    ...[{ targetCents: null }, { status: 'review_required' }, { varianceCents: 1 },
      { issueCount: 1 }, { confirmedOrderCount: 2 }, { totalCents: 9999 }]
      .map(change => ({ ...rangePlan, dailyReconciliation: rangePlan.dailyReconciliation.map((day, index) => index === 0 ? { ...day, ...change } : day) })),
  ]) assert.equal(verifiedCopyColumns(changed, rangeFilters), null);
  assert.equal(verifiedCopyColumns(rangePlan, { ...rangeFilters, endDate: '2026-09-02' }), null);
  assert.equal(copyScopeIsValid({ ...rangeFilters, startDate: '2026-09-04' }), false);
  assert.equal(copyScopeIsValid({ ...rangeFilters, startDate: '2026-02-30' }), false);
  assert.equal(copyDailyReconciliationIsValid({ ...rangePlan, dailyReconciliation: rangePlan.dailyReconciliation.map(day => ({ ...day, orderCount: 0, confirmedOrderCount: 0 })) }), false);
});
test('toggle preserves original table while copy mode renders independent BI amount and buttons', async () => {
  const vite = await createServer({ root: new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/u, '$1'),
    logLevel: 'silent', server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { ShopeeSalesSummaryView } = await vite.ssrLoadModule('/src/components/ShopeeSalesSummaryPanel.jsx');
    const props = { filters, summary: { products: [{ id: 'original', name: 'original product', companySkus: ['IC-003143'],
      totalQuantity: 1, orderCount: 1, orders: [] }] }, status: { state: 'success', message: 'ready' } };
    const original = renderToString(React.createElement(ShopeeSalesSummaryView, props));
    assert.match(original, /original product/u);
    const copy = renderToString(React.createElement(ShopeeSalesSummaryView, { ...props, viewMode: 'adasmart', copyPlan: plan })).replace(/<!-- -->/gu, '');
    assert.doesNotMatch(copy, /original product/u);
    assert.match(copy, /100\.00/u);
    assert.match(copy, /คัดลอกรหัส IC\/SKU/u);
    assert.match(copy, /คัดลอกจำนวนสินค้า/u);
    assert.match(copy, /คัดลอกราคาต่อหน่วย/u);
    assert.match(copy, /ดาวน์โหลดไฟล์ SR \(\.scconnect\.json\)/u);
    const allocated = renderToString(React.createElement(ShopeeSalesSummaryView, { ...props, viewMode: 'adasmart', copyPlan: {
      ...plan, allocationPolicies: [{ policyKey: 'synthetic-main-kit', approvedAt: '2026-11-01T00:00:00Z', policy: {
        type: 'bundle', method: 'primary_component_with_nominal_secondary_lines', primarySku: 'METER', components: [
          { sku: 'NEEDLES', factor: 2, weight: 0, nominalLineCentsPerSale: 10 },
          { sku: 'METER', factor: 1, weight: 1 },
        ],
      } }],
    } })).replace(/<!-- -->/gu, '');
    assert.match(allocated, /METER ×1 หน่วย POS รับยอดคงเหลือ; NEEDLES ×2 หน่วย POS รวม ฿0\.10 ต่อชุด/u);
    assert.doesNotMatch(allocated, /Dr\.Morepen: ชุด 350|เครื่อง 175\.00/u);
    const dated = renderToString(React.createElement(ShopeeSalesSummaryView, { ...props, viewMode: 'adasmart', copyPlan: {
      ...plan,businessDateCorrections:[{shopCode:filters.shopCode,orderNumber:'SYNTHETIC01',paidBusinessDate:'2026-09-02',
        businessDate:'2026-09-01',applied:true,evidence:{sources:[{sourceFilename:'synthetic-product-report.xlsx',sourceSha256:'d'.repeat(64)}]}}],
      lineFinancialEvidence:[{shopCode:filters.shopCode,orderNumber:'SYNTHETIC02',applied:true,lineFinancials:[{},{}],
        evidence:{sources:[{sourceFilename:'synthetic-line-report.xlsx',sourceSha256:'e'.repeat(64)}]}}],
    } })).replace(/<!-- -->/gu,'');
    assert.match(dated,/วันที่ตาม Business Insights/u);
    assert.match(dated,/SYNTHETIC01[\s\S]*02\/09\/2026[\s\S]*01\/09\/2026/u);
    assert.match(dated,/synthetic-product-report\.xlsx/u);
    assert.match(dated,/หลักฐานส่วนลด Shopee แยกตามสินค้า[\s\S]*SYNTHETIC02/u);
    assert.match(dated,/synthetic-line-report\.xlsx/u);
    const stale = renderToString(React.createElement(ShopeeSalesSummaryView, { ...props, viewMode: 'adasmart', copyPlan: plan, isStale: true }));
    assert.equal((stale.match(/disabled=""/gu) || []).length, 4);
    assert.match(stale, /วันที่เปลี่ยนแล้ว/u);
    assert.doesNotMatch(stale, /ดาวน์โหลดไฟล์ SR/u);
    const empty = renderToString(React.createElement(ShopeeSalesSummaryView, { ...props, viewMode: 'adasmart',
      copyPlan: { ...plan, orderCount: 0, rowCount: 0, rows: [], targetCents: 0, totalCents: 0, confirmedSales: { orderCount: 0 } } }));
    assert.match(empty, /ยืนยันว่าไม่มีออเดอร์ในวันนี้/u);
    const range = renderToString(React.createElement(ShopeeSalesSummaryView, {
      ...props, filters: rangeFilters, viewMode: 'adasmart', copyPlan: rangePlan,
    })).replace(/<!-- -->/gu, '');
    assert.match(range, /01\/09\/2026 ถึง 03\/09\/2026/u);
    assert.match(range, /ตรวจยอดรายวัน \(3 \/ 3 วันผ่าน\)/u);
    assert.match(range, /ผลตรวจยอด Business Insights รายวัน/u);
    assert.doesNotMatch(range, /วันเดียวกัน|เลือกหนึ่งร้านและวันเดียว/u);
    const missing = renderToString(React.createElement(ShopeeSalesSummaryView, {
      ...props, filters: rangeFilters, viewMode: 'adasmart', copyPlan: { ...rangePlan, status: 'review_required',
        dailyReconciliation: rangePlan.dailyReconciliation.map((day, index) => index === 1
          ? { ...day, status: 'review_required', targetCents: null, reasons: ['ขาดรายงาน BI'] } : day),
        issues: [{ date: '2026-09-02', reason: 'ข้อมูลหรือยอด Business Insights รายวันยังไม่ผ่านการตรวจ' }],
      },
    })).replace(/<!-- -->/gu, '');
    assert.match(missing, /ตรวจยอดรายวัน \(2 \/ 3 วันผ่าน\)/u);
    assert.match(missing, /วันที่ 02\/09\/2026/u);
    assert.match(missing, /ต้องตรวจ: ขาดรายงาน BI/u);
    assert.equal((missing.match(/disabled=""/gu) || []).length, 4);
    const affectedLines = [
      { orderNumber:'TEST-ORDER-A',sourceRow:12,reason:'SKU conflict',sku:'TEST-SKU' },
      { orderNumber:'TEST-ORDER-B',sourceRow:23,reason:'pack conflict' },
    ];
    const grouped = renderToString(React.createElement(ShopeeSalesSummaryView, { ...props, viewMode:'adasmart',
      copyPlan:{...plan,status:'review_required',issues:affectedLines,issueGroups:[{
        productName:'Reviewed item',variant:'One box',option:{variationId:'200'},
        reasons:['SKU conflict','pack conflict'],affectedLines,
      }]},
    })).replace(/<!-- -->/gu, '');
    assert.match(grouped,/รายการที่ต้องตรวจสอบ \(1\)/u);
    assert.match(grouped,/2 บรรทัด · รหัสตัวเลือก 200/u);
    assert.match(grouped,/TEST-ORDER-A · แถวต้นทาง 12/u);
    assert.match(grouped,/TEST-ORDER-B · แถวต้นทาง 23/u);
    assert.equal((grouped.match(/disabled=""/gu) || []).length,4);
  } finally { await vite.close(); }
});
