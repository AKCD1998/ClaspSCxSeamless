import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPackingScan, confirmPackingCheck, startPackingCheck } from '../src/utils/shopeePackingCheck.js';

const order = {
  orderNumber: 'TEST-100',
  shopCode: 'sc-drug-store',
  shippingLabelCodes: ['SPX-TEST-100'],
  lines: [
    { barcode: '0990000000011', quantity: 10 },
    { barcode: '0990000000028', quantity: 1 },
  ],
};
const other = { ...order, orderNumber: 'TEST-200', shippingLabelCodes: ['JNT-TEST-200'] };
const timestamp = '2026-12-17T03:30:00.000Z';

test('binds the label to the independently selected order and holds missing or ambiguous references', () => {
  const state = startPackingCheck(order);
  const scan = (code, queue = [order, other]) => applyPackingScan(state, order, code, queue);
  assert.equal(scan('JNT-TEST-200').foundOrder, other.orderNumber);
  assert.equal(scan('JNT-TEST-200').stage, 'label');
  assert.equal(scan('SPX-TEST-900').result, 'label_not_found');
  assert.equal(scan('TEST-100').result, 'label_not_found');
  assert.equal(scan(order.shippingLabelCodes[0], [order, { ...order, shopCode: 'dr-morepen' }]).result, 'label_ambiguous');
  assert.equal(applyPackingScan(state, other, other.shippingLabelCodes[0]).result, 'wrong_order');
  assert.equal(scan('  spx-test-100\r\n').stage, 'items');
});

test('counts one carton per scan and refuses early confirmation, unknown products and excess scans', () => {
  const initial = startPackingCheck(order);
  assert.equal(confirmPackingCheck(initial, order, timestamp), null);
  const verified = applyPackingScan(initial, order, order.shippingLabelCodes[0]);
  assert.equal(confirmPackingCheck(verified, order, timestamp), null);
  const unknown = applyPackingScan(verified, order, '0000000000000');
  assert.equal(unknown.result, 'unknown_product');
  assert.deepEqual(unknown.counts, [0, 0]);
  let state = verified;
  for (let index = 0; index < 10; index++) {
    state = applyPackingScan(state, order, order.lines[0].barcode);
    assert.deepEqual(state.counts, [index + 1, 0]);
  }
  const rejected = applyPackingScan(state, order, order.lines[0].barcode);
  assert.equal(rejected.result, 'excess_product');
  assert.deepEqual(rejected.counts, [10, 0]);
  assert.equal(confirmPackingCheck(rejected, order, timestamp), null);
  state = applyPackingScan(rejected, order, order.lines[1].barcode);
  assert.equal(state.result, 'ready_to_confirm');
  assert.deepEqual(confirmPackingCheck(state, order, timestamp), {
    orderNumber: order.orderNumber, shopCode: order.shopCode, counts: [10, 1], confirmedAt: timestamp,
  });
});

test('holds orders with no label evidence, invalid quantity, or conflicting product barcodes', () => {
  for (const invalid of [
    { ...order, shippingLabelCodes: [] },
    { ...order, lines: [{ ...order.lines[0], quantity: 0 }] },
    { ...order, lines: [order.lines[0], order.lines[0]] },
    { ...order, lines: [{ ...order.lines[0], barcode: '' }] },
  ]) {
    const held = startPackingCheck(invalid);
    assert.equal(held.stage, 'held');
    assert.equal(applyPackingScan(held, invalid, 'SPX-TEST-100'), held);
    assert.equal(confirmPackingCheck(held, invalid, timestamp), null);
  }
});
