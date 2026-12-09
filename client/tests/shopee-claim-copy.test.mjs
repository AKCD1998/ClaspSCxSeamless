import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareClaimCopy } from '../src/components/shopeeClaimCopy.js';

const claim = { id: 'CS-TEST-1', product: 'สินค้าทดสอบ' };
const confirmed = {
  orderRef: 'ORDER-TEST-1', sourceDoc: 'SR-TEST-1', proof: 'PAYMENT-TEST-1',
  reason: 'ส่วนเกิน', sku: 'SKU-TEST-1', unit: 'UNIT-TEST', quantity: '9',
  amount: '123.45', itemChecked: 'on', duplicateChecked: 'on', paymentChecked: 'on',
};

test('paid surplus preserves both prices and the exact total', () => {
  const result = prepareClaimCopy('sale', claim, confirmed);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.rows, [
    ['SKU-TEST-1', 'UNIT-TEST', 6, '13.72', '82.32'],
    ['SKU-TEST-1', 'UNIT-TEST', 3, '13.71', '41.13'],
  ]);
  assert.deepEqual(result.columns, {
    sku: 'SKU-TEST-1\nSKU-TEST-1', quantity: '6\n3', unitPrice: '13.72\n13.71',
  });
});

test('holds unlinked or conflicting orders, closed cases and unchecked duplicates', () => {
  const variants = [
    prepareClaimCopy('sale', claim, { ...confirmed, sourceDoc: '' }),
    prepareClaimCopy('sale', { ...claim, orderRef: 'OTHER' }, confirmed),
    prepareClaimCopy('sale', { ...claim, status: 'ปิดแล้ว' }, confirmed),
    prepareClaimCopy('sale', claim, { ...confirmed, duplicateChecked: undefined }),
    prepareClaimCopy('sale', claim, { ...confirmed, proof: '=formula()' }),
  ];
  for (const plan of variants) {
    assert.ok(plan.issues.length > 0);
    assert.equal(plan.tsv, undefined);
  }
});

test('stock issue, receipt, and correction require movement evidence and carry no price', () => {
  const evidence = { ...confirmed, quantity: '8', reason: 'เกิน 1 กล่อง', amount: '37.00',
    stockDocument: 'TEST-ของให้ฟรี', stockChecked: 'on' };
  const issue = prepareClaimCopy('issue', claim, evidence);
  assert.deepEqual(issue.rows, [['SKU-TEST-1', 'UNIT-TEST', 8]]);
  assert.equal(issue.columns, null);
  assert.doesNotMatch(issue.tsv, /37\.00/);
  assert.match(issue.context, /ตัดสต็อกแยก/);
  assert.ok(prepareClaimCopy('receive', claim, { ...evidence, stockChecked: undefined }).issues.length);
  assert.match(prepareClaimCopy('receive', claim, evidence).context, /รับสินค้าคืน/);
  assert.match(prepareClaimCopy('reverse', claim, evidence).context, /กลับยอด SKU ที่ตัดผิด/);
});

test('credit uses the verified refund and VAT without creating stock instructions', () => {
  const evidence = {
    ...confirmed, sourceDoc: 'TAX-TEST-1', amount: '107.00', originalAmount: '214.00',
    vat: '7.00', refundChecked: 'on', quantity: '1',
  };
  assert.ok(prepareClaimCopy('credit', claim, { ...evidence, refundChecked: undefined }).issues.length);
  assert.ok(prepareClaimCopy('credit', claim, { ...evidence, amount: '215.00' }).issues.length);
  assert.ok(prepareClaimCopy('credit', claim, { ...evidence, vat: '' }).issues.length);
  const credit = prepareClaimCopy('credit', claim, evidence);
  assert.deepEqual(credit.rows, [['SKU-TEST-1', 'UNIT-TEST', 1, '214.00', '107.00', '107.00', '7.00']]);
  assert.equal(credit.columns, null);
  assert.match(credit.context, /เลขใบกำกับภาษีเดิม\tTAX-TEST-1/);
  assert.doesNotMatch(credit.context, /รับสินค้าคืน|การเคลื่อนไหว/);
});
