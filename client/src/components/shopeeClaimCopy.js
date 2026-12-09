export const claimCopyModes = {
  sale: 'ขายเพิ่มจากส่วนเกิน',
  issue: 'ตัดสต็อกแยก',
  receive: 'รับสินค้าคืน',
  reverse: 'กลับยอด SKU ที่ตัดผิด',
  credit: 'ใบลดหนี้',
};

export function isStockClaimMode(mode) {
  return mode === 'issue' || mode === 'receive' || mode === 'reverse';
}

function parseCents(value) {
  if (typeof value !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/u.test(value)) return null;
  const [baht, satang = ''] = value.split('.');
  return Number(baht) * 100 + Number(satang.padEnd(2, '0'));
}

const money = cents => (cents / 100).toFixed(2);

export function claimPaidSurplusRows({ sku, unit, quantity, amount }) {
  const count = Number(quantity);
  const total = parseCents(amount);
  if (!sku || !unit || !Number.isSafeInteger(count) || count < 1 || total == null || total < count) return [];
  const price = Math.floor(total / count);
  const remainder = total % count;
  return [
    ...(remainder ? [[sku, unit, remainder, money(price + 1), money(remainder * (price + 1))]] : []),
    [sku, unit, count - remainder, money(price), money((count - remainder) * price)],
  ];
}

function safeCell(value) {
  const text = String(value ?? '').trim();
  return text && !/^[=+@-]|[\u0000-\u001F\u007F]/u.test(text) ? text : '';
}

function table(headers, rows) {
  return [headers, ...rows].map(row => row.join('\t')).join('\n');
}

export function prepareClaimCopy(mode, claim, values) {
  if (!Object.hasOwn(claimCopyModes, mode)) throw new Error('เลือกประเภทงานเคลม');
  const { quantity: quantityText, duplicateChecked, itemChecked } = values;
  const caseId = safeCell(claim?.id);
  const orderRef = safeCell(values.orderRef);
  const sourceDoc = safeCell(values.sourceDoc);
  const proof = safeCell(values.proof);
  const reason = safeCell(values.reason);
  const sku = safeCell(values.sku);
  const unit = safeCell(values.unit);
  const quantity = Number(quantityText);
  const issues = [];
  if (claim?.status === 'ปิดแล้ว') issues.push('เคสปิดแล้ว ตรวจประวัติก่อนเริ่มงานเพิ่มเติม');
  if (!caseId || !orderRef || !sourceDoc) issues.push('ระบุเคส เลขออเดอร์ และเลขเอกสารอ้างอิงเดิม');
  if (claim?.orderRef && claim.orderRef !== orderRef) issues.push('เลขออเดอร์ขัดกับทะเบียนเคลม');
  if (!proof || !reason) issues.push('ระบุเหตุและเลขอ้างอิงหลักฐานของรายการนี้');
  if (!duplicateChecked || !itemChecked) issues.push('ตรวจรายการเดิมและยืนยัน SKU หน่วย POS กับจำนวนที่ต้องลงเพิ่มจริง');
  if (!sku || !unit || !/^[1-9]\d*$/u.test(quantityText || '') || !Number.isSafeInteger(quantity)) {
    issues.push('ระบุรหัส SKU หน่วย POS และจำนวนเต็มที่มากกว่า 0');
  }

  const trace = [
    ['ทะเบียนเคลม', caseId], ['ร้าน', 'SC Drug Store'], ['เลขออเดอร์', orderRef],
    [mode === 'credit' ? 'เลขใบกำกับภาษีเดิม' : 'เลขเอกสารเดิม', sourceDoc],
    ['เหตุ', reason], ['หลักฐาน', proof],
  ];
  const originalCents = parseCents(values.originalAmount);
  const amountCents = parseCents(values.amount);
  const vatCents = parseCents(values.vat);
  const stockDocument = safeCell(values.stockDocument);
  if (mode === 'sale' && (!values.paymentChecked || amountCents == null || amountCents < quantity)) {
    issues.push('ยืนยันว่ารับเงินเพิ่มแล้วและระบุยอดรวม VAT จากหลักฐาน ยอดต้องได้อย่างน้อย 1 สตางค์ต่อหน่วย');
  }
  if (mode === 'credit' && (!values.refundChecked || originalCents == null || amountCents == null
    || amountCents <= 0 || amountCents > originalCents || vatCents == null || vatCents >= amountCents)) {
    issues.push('ตรวจใบกำกับเดิม ยอดลดที่ผู้ขายรับภาระ และ VAT ตามหลักฐานบัญชี');
  }
  if (isStockClaimMode(mode) && (!stockDocument || !values.stockChecked)) {
    issues.push('ระบุประเภทเอกสารที่บัญชียืนยัน และตรวจหลักฐานการเคลื่อนไหวของคลัง');
  }
  if (issues.length) return { issues };

  const skuHeaders = ['รหัส IC/SKU', 'หน่วย POS', 'จำนวน'];
  let headers = skuHeaders;
  let rows = [[sku, unit, quantity]];
  if (mode === 'sale') {
    headers = [...skuHeaders, 'ราคาต่อหน่วยรวม VAT', 'รวม VAT'];
    rows = claimPaidSurplusRows({ sku, unit, quantity, amount: values.amount });
  } else if (mode === 'credit') {
    headers = [...skuHeaders, 'มูลค่าเดิมรวม VAT', 'มูลค่าหลังลดรวม VAT', 'ยอดลดรวม VAT', 'VAT ที่ลด'];
    rows = [[sku, unit, quantity, money(originalCents), money(originalCents - amountCents),
      money(amountCents), money(vatCents)]];
  } else {
    trace.push(['การเคลื่อนไหว', claimCopyModes[mode]]);
    trace.push(['ประเภทเอกสารคลัง', stockDocument]);
  }

  return {
    issues, headers, rows, orderRef, sourceDoc,
    context: table(['ข้อมูลอ้างอิง', 'รายละเอียด'], trace),
    tsv: table(headers, rows),
    columns: mode === 'sale' ? {
      sku: rows.map(row => row[0]).join('\n'),
      quantity: rows.map(row => row[2]).join('\n'),
      unitPrice: rows.map(row => row[3]).join('\n'),
    } : null,
  };
}
