import { claimCopyModes } from './shopeeClaimCopy.js';

export const claimQueueLabels = {
  sale: 'คีย์ขายเพิ่ม',
  issue: 'ตัดสต็อกเพิ่ม',
  receive: 'คืนสินค้าเข้าร้าน',
  credit: 'ออกใบลดหนี้',
  reverse: 'กลับยอด SKU ที่ตัดผิด',
  extra: 'ตรวจส่วนเกินก่อนคีย์เพิ่ม',
  original: 'ใช้ยอดออเดอร์เดิม',
  review: 'รอตรวจเคส',
};

const validText = (value, max) => typeof value === 'string' && value.trim().length > 0
  && value.length <= max && !/[\u0000-\u001F\u007F]/u.test(value);

export function readClaimReview(raw) {
  const review = JSON.parse(raw);
  if (review?.version !== 1 || review.shop !== 'sc-drug-store'
    || !Array.isArray(review.cases) || review.cases.length > 1000 || !review.cases.length) {
    throw new Error('ไฟล์ต้องเป็นชุดตรวจเคลม SC Drug Store');
  }
  const seen = new Set();
  for (const item of review.cases) {
    if (!/^CS-\d{3,10}$/u.test(item?.id) || seen.has(item.id) || !validText(item.product, 160)
      || !Array.isArray(item.actions) || !item.actions.length || item.actions.length > 6) {
      throw new Error('ตรวจรหัสเคส สินค้า และรายการซ้ำในไฟล์');
    }
    seen.add(item.id);
    const modes = new Set();
    for (const action of item.actions) {
      if (!Object.hasOwn(claimQueueLabels, action?.mode) || modes.has(action.mode)
        || !validText(action.evidence, 120) || !validText(action.reason, 500)
        || ['sku', 'unit', 'quantity', 'amount'].some(field => action[field] != null && !validText(action[field], 120))) {
        throw new Error('ตรวจประเภทงานและหลักฐานใน ' + item.id);
      }
      modes.add(action.mode);
    }
  }
  return {
    version: 1, shop: 'sc-drug-store',
    cases: review.cases.map(({ id, product, actions }) => ({
      id, product, actions: actions.map(({ mode, evidence, reason, sku, unit, quantity, amount }) =>
        ({ mode, evidence, reason, sku, unit, quantity, amount })),
    })),
  };
}

function unreviewedAction(claim) {
  const kind = claim.kind || '';
  if (kind === 'ส่งเกิน' || kind.startsWith('ส่งเกิน (')) return 'extra';
  if (kind === 'รับคืน' || kind.includes('(มีของคืน)') || claim.status === 'รอรับคืน') return 'receive';
  if (kind === 'ส่งขาด') return 'original';
  if (kind === 'ส่งขาด (สูญหาย)') return 'issue';
  return 'review';
}

export function groupClaimQueue(cases, review) {
  const indexed = new Map((review?.cases || []).map(item => [item.id, item]));
  const groups = Object.fromEntries(Object.keys(claimQueueLabels).map(key => [key, []]));
  for (const claim of cases) {
    if (claim.status === 'ปิดแล้ว') continue;
    const item = indexed.get(claim.id);
    const actions = item?.product === claim.product ? item.actions : [{
      mode: unreviewedAction(claim), reason: claim.task || 'เปิดทะเบียนเพื่อดูหลักฐาน',
    }];
    for (const action of actions) groups[action.mode].push({ claim, action });
  }
  return groups;
}

export function stageClaimPlan(previous, edited, liveCases) {
  const { mode, claimId, orderRef, sourceDoc, plan } = edited;
  if (!Object.hasOwn(claimCopyModes, mode) || !liveCases.some(claim =>
    claim.id === claimId && claim.status !== 'ปิดแล้ว' && (!claim.orderRef || claim.orderRef === orderRef))
    || plan.issues.length || !plan.rows.length) return { error: 'รายการนี้ยังไม่ผ่านการตรวจหลักฐาน' };
  const [row] = plan.rows;
  const itemKey = JSON.stringify([mode, orderRef, sourceDoc, row[0], row[1]]);
  if (previous.some(existing => existing.itemKey === itemKey && existing.claimId !== claimId)) {
    return { error: 'ออเดอร์ เอกสาร และสินค้านี้ซ้ำกับอีกเคสในตาราง ตรวจทะเบียนก่อนคัดลอก' };
  }
  return { entries: [...previous.filter(existing => existing.itemKey !== itemKey), { ...edited, itemKey }] };
}

export function toReadyClaimTable(entries) {
  if (!entries.length) return null;
  const headers = ['เคส', 'ออเดอร์', 'เอกสารอ้างอิง', ...entries[0].plan.headers];
  const rows = entries.flatMap(({ claimId, orderRef, sourceDoc, plan }) =>
    plan.rows.map(row => [claimId, orderRef, sourceDoc, ...row]));
  const columns = {};
  for (const header of ['รหัส IC/SKU', 'จำนวน', 'ราคาต่อหน่วยรวม VAT']) {
    const index = headers.indexOf(header);
    if (index !== -1) columns[header] = rows.map(row => String(row[index])).join('\n');
  }
  return { headers, rows, columns, tsv: [headers, ...rows].map(row => row.join('\t')).join('\n') };
}
