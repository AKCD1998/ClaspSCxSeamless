import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareClaimCopy } from '../src/components/shopeeClaimCopy.js';
import { groupClaimQueue, readClaimReview, stageClaimPlan, toReadyClaimTable } from '../src/components/shopeeClaimQueue.js';

const sale = { id: 'CS-900', product: 'Item A', orderRef: 'ORDER-A', kind: 'ส่งเกิน', status: 'เช็กก่อนคีย์' };
const credit = { id: 'CS-901', product: 'Item B', orderRef: 'ORDER-B', kind: 'ส่งผิดสินค้า (มีของคืน)', status: 'เช็กก่อนคีย์' };
const review = {
  version: 1, shop: 'sc-drug-store', cases: [
    { id: sale.id, product: sale.product, actions: [{ mode: 'sale', evidence: 'Sheet2 row 4', reason: 'Paid surplus' }] },
    { id: credit.id, product: credit.product, actions: [
      { mode: 'receive', evidence: 'Sheet2 row 9', reason: 'Confirm warehouse receipt' },
      { mode: 'credit', evidence: 'Sheet2 row 9', reason: 'Find original invoice' },
    ] },
  ],
};

test('groups existing claims without suggesting a sale or credit from ambiguous statuses', () => {
  const groups = groupClaimQueue([sale, credit]);
  assert.equal(groups.extra[0].claim.id, sale.id);
  assert.equal(groups.receive[0].claim.id, credit.id);
  assert.equal(groups.sale.length + groups.credit.length, 0);
});

test('review joins by exact case and product and keeps return and credit in separate groups', () => {
  const verified = readClaimReview(JSON.stringify(review));
  const groups = groupClaimQueue([sale, credit], verified);
  assert.deepEqual(groups.sale.map(row => row.claim.id), [sale.id]);
  assert.deepEqual(groups.receive.map(row => row.claim.id), [credit.id]);
  assert.deepEqual(groups.credit.map(row => row.claim.id), [credit.id]);
  assert.equal(groupClaimQueue([{ ...sale, product: 'Changed' }], verified).sale.length, 0);
  assert.equal(groupClaimQueue([{ ...sale, status: 'ปิดแล้ว' }], verified).sale.length, 0);
  assert.throws(() => readClaimReview(JSON.stringify({ ...review, cases: [review.cases[0], review.cases[0]] })));
});

test('staging an approved case twice does not duplicate rows, and a competing case stops', () => {
  const fields = { orderRef: 'ORDER-A', sourceDoc: 'DOC-A', proof: 'EVIDENCE-A', reason: 'Surplus',
    sku: 'SKU-A', unit: 'UNIT-A', quantity: '9', amount: '123.45', duplicateChecked: 'on',
    paymentChecked: 'on', itemChecked: 'on' };
  const plan = prepareClaimCopy('sale', sale, fields);
  const edit = { mode: 'sale', claimId: sale.id, orderRef: plan.orderRef, sourceDoc: plan.sourceDoc, plan };
  const first = stageClaimPlan([], edit, [sale]);
  const repeated = stageClaimPlan(first.entries, edit, [sale]);
  assert.equal(repeated.entries.length, 1);
  const table = toReadyClaimTable(repeated.entries);
  assert.deepEqual(table.rows, [
    [sale.id, 'ORDER-A', 'DOC-A', 'SKU-A', 'UNIT-A', 6, '13.72', '82.32'],
    [sale.id, 'ORDER-A', 'DOC-A', 'SKU-A', 'UNIT-A', 3, '13.71', '41.13'],
  ]);
  const duplicate = { ...sale, id: 'CS-902' };
  assert.match(stageClaimPlan(repeated.entries, { ...edit, claimId: duplicate.id }, [sale, duplicate]).error, /ซ้ำ/);
  assert.match(stageClaimPlan([], edit, [{ ...sale, status: 'ปิดแล้ว' }]).error, /ยังไม่ผ่าน/);
});

test('group column copies follow the table row order and keep split prices for the same SKU', () => {
  const fields = { orderRef: 'ORDER-A', sourceDoc: 'DOC-A', proof: 'EVIDENCE-A', reason: 'Surplus',
    sku: '000123', unit: 'UNIT-A', quantity: '9', amount: '123.45', duplicateChecked: 'on',
    paymentChecked: 'on', itemChecked: 'on' };
  const first = prepareClaimCopy('sale', sale, fields);
  const next = prepareClaimCopy('sale', credit, { ...fields, orderRef: 'ORDER-B', sourceDoc: 'DOC-B', quantity: '2', amount: '30.00' });
  const table = toReadyClaimTable([
    { claimId: sale.id, orderRef: first.orderRef, sourceDoc: first.sourceDoc, plan: first },
    { claimId: credit.id, orderRef: next.orderRef, sourceDoc: next.sourceDoc, plan: next },
  ]);
  assert.deepEqual(table.columns, {
    'รหัส IC/SKU': '000123\n000123\n000123',
    'จำนวน': '6\n3\n2',
    'ราคาต่อหน่วยรวม VAT': '13.72\n13.71\n15.00',
  });
  assert.equal(table.rows.length, 3);
  assert.match(table.tsv, /CS-901\tORDER-B\tDOC-B/);
});

test('stock and credit copy codes and quantities without passing amounts as unit prices', () => {
  const fields = { orderRef: 'ORDER-B', sourceDoc: 'DOC-B', proof: 'EVIDENCE-B', reason: 'Credit and receipt',
    sku: '000123', unit: 'UNIT-A', quantity: '2', amount: '107.00', originalAmount: '214.00',
    vat: '7.00', refundChecked: 'on', stockChecked: 'on', stockDocument: 'RETURN-TEST',
    duplicateChecked: 'on', itemChecked: 'on' };
  for (const mode of ['receive', 'credit']) {
    const plan = prepareClaimCopy(mode, credit, fields);
    const table = toReadyClaimTable([{ claimId: credit.id, orderRef: plan.orderRef, sourceDoc: plan.sourceDoc, plan }]);
    assert.deepEqual(table.columns, { 'รหัส IC/SKU': '000123', 'จำนวน': '2' });
  }
});
