import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesShopeeClaimSearch } from '../src/pages/shopeeClaimSearch.js';

const claim = {
  id: 'CS-024', product: 'น้ำเกลือ', orderRef: '261211ORDER12', kind: 'ส่งผิดรุ่น', summary: 'ส่งผิดขนาด',
  orderedItem: { name: 'น้ำเกลือ A', companyCode: 'IC-006010', barcode: '8851000000123', packaging: 'หนึ่งขวด' },
  sentItem: { name: 'น้ำเกลือ B', companyCode: '630020295', barcode: '8851000000456', packaging: 'สองขวด' },
};

for (const [label, query] of [
  ['case ID', 'cs-024'], ['ordered SKU', 'ic-006010'], ['sent SKU', '630020295'],
  ['ordered barcode', '8851000000123'], ['sent barcode', '8851000000456'],
  ['order number', '261211order12'], ['product', 'น้ำเกลือ'], ['packaging', 'สองขวด'],
  ['kind', 'ส่งผิดรุ่น'], ['summary', 'ส่งผิดขนาด'],
]) {
  test(`the shared search still finds ${label} without a customer name match`, () => {
    assert.equal(matchesShopeeClaimSearch(claim, query, new Set()), true);
  });
}

test('includes only the customer matches returned by the server', () => {
  assert.equal(matchesShopeeClaimSearch(claim, 'ใจดี', new Set(['CS-024'])), true);
  assert.equal(matchesShopeeClaimSearch(claim, 'ใจดี', new Set(['CS-025'])), false);
});

test('an empty search includes legacy cases even without a customer name', () => {
  assert.equal(matchesShopeeClaimSearch(claim, ''), true);
});

test('search finds ordered and sent products after the first item in a claim', () => {
  const multi = { ...claim, claimItems: [
    { orderedItem: claim.orderedItem, sentItem: claim.sentItem },
    { orderedItem: { name: 'สินค้ารายการสอง', companyCode: 'IC-006022' },
      sentItem: { name: 'สินค้าทดแทน', barcode: '8851000000789', packaging: 'แพ็กสามชิ้น' } },
  ] };
  for (const query of ['สินค้ารายการสอง', 'ic-006022', '8851000000789', 'แพ็กสามชิ้น']) {
    assert.equal(matchesShopeeClaimSearch(multi, query), true);
  }
});
