const labelPattern = /^[a-z0-9-]{6,64}$/i;
const productPattern = /^\d{6,18}$/;

function scannerCode(input) {
  return typeof input === 'string' ? input.trim().toUpperCase() : '';
}

function matchesShippingLabel(order, code) {
  // Shipping reference values must be bound to the order by the data source.
  // Select the order first, then compare the scanner output against that evidence.
  return order.shippingLabelCodes.some(known => scannerCode(known) === code);
}

export function startPackingCheck(order) {
  const barcodes = new Set();
  const ready = order.shippingLabelCodes.length > 0
    && order.shippingLabelCodes.every(value => labelPattern.test(scannerCode(value))) && order.lines.length > 0
    && order.lines.every(line => {
      if (!productPattern.test(line.barcode) || barcodes.has(line.barcode)
        || !Number.isSafeInteger(line.quantity) || line.quantity < 1) return false;
      barcodes.add(line.barcode);
      return true;
    });
  return {
    orderKey: JSON.stringify([order.shopCode, order.orderNumber]),
    stage: ready ? 'label' : 'held',
    counts: order.lines.map(() => 0),
    result: ready ? 'scan_label' : 'order_evidence_missing',
  };
}

export function applyPackingScan(state, order, rawCode, queue = [order]) {
  if (state.orderKey !== JSON.stringify([order.shopCode, order.orderNumber])) {
    return { ...state, result: 'wrong_order' };
  }
  const code = scannerCode(rawCode);
  if (state.stage === 'label') {
    if (!labelPattern.test(code)) return { ...state, result: 'unknown_label' };
    const matches = queue.filter(candidate => matchesShippingLabel(candidate, code));
    if (matches.length === 0) return { ...state, result: 'label_not_found' };
    if (matches.length > 1) return { ...state, result: 'label_ambiguous' };
    if (matches[0].shopCode !== order.shopCode || matches[0].orderNumber !== order.orderNumber) {
      return { ...state, result: 'wrong_label', foundOrder: matches[0].orderNumber };
    }
    return { ...state, stage: 'items', result: 'label_verified' };
  }
  if (state.stage !== 'items') return state;
  const index = order.lines.findIndex(line => line.barcode === code);
  if (index === -1) return { ...state, result: 'unknown_product' };
  if (state.counts[index] >= order.lines[index].quantity) return { ...state, result: 'excess_product' };
  const counts = state.counts.map((value, item) => item === index ? value + 1 : value);
  const complete = order.lines.every((line, item) => line.quantity === counts[item]);
  return { ...state, counts, result: complete ? 'ready_to_confirm' : 'product_verified' };
}

export function confirmPackingCheck(state, order, confirmedAt) {
  if (state.orderKey !== JSON.stringify([order.shopCode, order.orderNumber])
    || state.stage !== 'items' || !state.counts.length
    || !order.lines.every((line, index) => line.quantity === state.counts[index])) return null;
  return { orderNumber: order.orderNumber, shopCode: order.shopCode, confirmedAt, counts: [...state.counts] };
}
