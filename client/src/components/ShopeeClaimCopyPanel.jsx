import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getShopeeClaims } from '../services/api.js';
import { claimCopyModes, claimPaidSurplusRows, isStockClaimMode, prepareClaimCopy } from './shopeeClaimCopy.js';
import { claimQueueLabels, groupClaimQueue, readClaimReview, stageClaimPlan, toReadyClaimTable } from './shopeeClaimQueue.js';

const guidance = {
  sale: 'เตรียมบิลขายเพิ่มเฉพาะจำนวนที่ลูกค้าจ่ายเพิ่มและเก็บไว้ ใช้ยอดรับเพิ่มรวม VAT จากหลักฐาน',
  issue: 'เตรียมยอดของให้ฟรี ของสูญหาย หรือ SKU ที่ส่งออกจริง ใช้จำนวนที่ยังไม่ได้ลงใน AdaSmart',
  receive: 'เตรียมยอดรับคืนจากหลักฐานคลัง ตรวจสินค้า หน่วย จำนวน สภาพ และปลายทางที่รับเข้าจริง',
  reverse: 'กลับยอด SKU ที่ตัดผิดได้เฉพาะที่พบรายการตัดเดิม ใช้หลักฐานการลงผิดและประเภทเอกสารที่บัญชียืนยัน',
  credit: 'ตรวจใบกำกับภาษีเดิมและเหตุที่ทำให้มูลค่าขายลดลง ใช้ยอดและ VAT ของส่วนที่ผู้ขายรับภาระ ยืนยันผลต่อคลังแยกต่างหาก',
};

function Field({ name, label, ...props }) {
  return <label className="history-filter-field">
    <span>{label}</span>
    <input name={name} required maxLength={120} {...props} />
  </label>;
}

function ClaimCopyResult({ plan }) {
  const [feedback, setFeedback] = useState(null);

  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({ message: 'คัดลอกแล้ว' });
    } catch {
      setFeedback({ message: 'เลือกข้อความด้านล่างแล้วกด Ctrl+C', manual: value });
    }
  }

  return <section aria-label="ตัวอย่างรายการสำหรับคีย์">
    <div className="history-table-wrap">
      <table className="history-table">
        <thead><tr>{plan.headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
        <tbody>{plan.rows.map(row => <tr key={row.join('|')}>
          {row.map((cell, index) => <td key={plan.headers[index]}>{cell}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="shopee-copy-context">
      {plan.columns && <>
        <button type="button" className="secondary" onClick={() => copy(plan.columns.sku)}>คัดลอกรหัส</button>
        <button type="button" className="secondary" onClick={() => copy(plan.columns.quantity)}>คัดลอกจำนวน</button>
        <button type="button" className="secondary" onClick={() => copy(plan.columns.unitPrice)}>คัดลอกราคา</button>
      </>}
      <button type="button" className="secondary" onClick={() => copy(plan.tsv)}>คัดลอกตาราง</button>
      <button type="button" className="secondary" onClick={() => copy(plan.context)}>คัดลอกเลขอ้างอิงและเหตุ</button>
    </div>
    {feedback && <p role="status">{feedback.message}</p>}
    {feedback?.manual && <textarea aria-label="ข้อความสำหรับคัดลอก" readOnly
      value={feedback.manual} rows={5} onFocus={event => event.target.select()} />}
    <p>ร่างสำหรับคีย์ด้วยมือ หลังคีย์แล้วให้บันทึกเลขเอกสาร AdaSmart ในทะเบียนเคลม</p>
  </section>;
}

function ClaimCopyForm({ claim, mode, action, onStage }) {
  const [plan, setPlan] = useState(null);
  const [stageError, setStageError] = useState('');

  function handleSubmit(event) {
    event.preventDefault();
    setPlan(prepareClaimCopy(mode, claim, Object.fromEntries(new FormData(event.currentTarget))));
  }

  const sale = mode === 'sale';
  const credit = mode === 'credit';
  const stock = isStockClaimMode(mode);

  return <>
    <p>{guidance[mode]}</p>
    <form aria-label={claimCopyModes[mode]} onSubmit={handleSubmit}
      onChange={() => { setPlan(null); setStageError(''); }}>
      <div className="shopee-claim-copy-fields">
        <Field name="orderRef" label="เลขออเดอร์ Shopee" defaultValue={claim.orderRef} readOnly={Boolean(claim.orderRef)} />
        <Field name="sourceDoc" label={credit ? 'เลขใบกำกับภาษีเดิม' : 'เลขเอกสารเดิมที่ตรวจแล้ว'} />
        <Field name="proof" label={credit ? 'อ้างอิงรายการคืนเงิน / เหตุลดราคา' : 'อ้างอิงหลักฐานรับเงินหรือรายการคลัง'} />
        <Field name="reason" label="รายละเอียดเหตุและรายการที่ปรับ" />
        <Field name="sku" label="รหัส IC/SKU" defaultValue={action?.sku} />
        <Field name="unit" label="รหัสหรือชื่อหน่วย POS" defaultValue={action?.unit} />
        <Field name="quantity" label="จำนวนในหน่วย POS" inputMode="numeric" defaultValue={action?.quantity} />
        {stock && <Field name="stockDocument" label="ประเภทเอกสารคลังที่บัญชียืนยัน" />}
        {sale && <Field name="amount" label="ยอดรับเพิ่มรวม VAT (บาท)" inputMode="decimal" defaultValue={action?.amount} />}
        {credit && <>
          <Field name="originalAmount" label="มูลค่าเดิมของรายการรวม VAT (บาท)" inputMode="decimal" />
          <Field name="amount" label="ยอดลดรวม VAT (บาท)" inputMode="decimal" />
          <Field name="vat" label="VAT ที่ลดตามหลักฐานบัญชี (บาท)" inputMode="decimal" />
        </>}
      </div>
      <div className="shopee-claim-copy-checks">
        <label><input type="checkbox" name="itemChecked" /> ตรวจออเดอร์ของ SC Drug Store, SKU, หน่วย และจำนวนกับ POS 004 แล้ว</label>
        <label><input type="checkbox" name="duplicateChecked" /> ตรวจเอกสาร AdaSmart และทะเบียนเคลมแล้วว่ายังไม่ได้คีย์ส่วนนี้</label>
        {sale && <label><input type="checkbox" name="paymentChecked" /> ยืนยันยอดที่ลูกค้าจ่ายเพิ่มและจำนวนส่วนเกินที่ลูกค้าเก็บ</label>}
        {credit && <label><input type="checkbox" name="refundChecked" /> กระทบใบเดิมและตรวจยอดลดที่ผู้ขายรับภาระกับบัญชีแล้ว</label>}
        {stock && <label><input type="checkbox" name="stockChecked" /> ยืนยันหลักฐานคลังและประเภทการเคลื่อนไหวที่บัญชีให้บันทึก</label>}
      </div>
      <button type="submit">ตรวจและแสดงตารางคัดลอก</button>
    </form>
    {plan?.issues.length > 0 && <div className="shopee-copy-issues" role="alert">
      <h4>รอตรวจหลักฐาน</h4>
      <ul>{plan.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
    </div>}
    {stageError && <p role="alert">{stageError}</p>}
    {plan && !plan.issues.length && <>
      <ClaimRowsTable headers={plan.headers} rows={plan.rows} />
      <button type="button" onClick={() => {
        const error = onStage(plan);
        if (error) setStageError(error);
      }}>เพิ่มเข้าตารางพร้อมคัดลอก</button>
    </>}
  </>;
}

const reviewStorageKey = 'seamless.shopee.claim-review.004';

function restoreReview() {
  try {
    return readClaimReview(localStorage.getItem(reviewStorageKey));
  } catch {
    return null;
  }
}

const readyCopyLabels = {
  'รหัส IC/SKU': 'คัดลอกรหัส IC/SKU',
  'จำนวน': 'คัดลอกจำนวนสินค้า',
  'ราคาต่อหน่วยรวม VAT': 'คัดลอกราคาต่อหน่วย',
};

function ClaimRowsTable({ headers, rows, copyLabels, onCopy, copying = false, copiedColumn }) {
  const visibleColumns = headers.map((header, index) => ({ header, index }));
  if (copyLabels) visibleColumns.sort((left, right) =>
    Number(Boolean(copyLabels[right.header])) - Number(Boolean(copyLabels[left.header])));
  return <div className="history-table-wrap">
    <table className={copyLabels ? 'history-table shopee-copy-table' : 'history-table'}>
      <thead><tr>{visibleColumns.map(({ header }) => <th scope="col" key={header}>
        <span>{header}</span>
        {copyLabels?.[header] && <button type="button" className="secondary" aria-label={copyLabels[header]}
          disabled={!onCopy || copying} data-copy-state={copiedColumn === header ? 'copied' : undefined}
          onClick={() => onCopy(header)}>
          {copiedColumn === header ? '✓ คัดลอกแล้ว' : copyLabels[header]}
        </button>}
      </th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>
        {visibleColumns.map(column => <td key={column.header}>{row[column.index]}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function ReadyClaimGroup({ entries, onRemove }) {
  const [feedback, setFeedback] = useState(null);
  const [copying, setCopying] = useState(false);
  const copyBusy = useRef(false);
  const table = toReadyClaimTable(entries);

  async function copyReady(column) {
    const value = column ? table.columns[column] : table.tsv;
    if (!value || copyBusy.current) return;
    copyBusy.current = true;
    setCopying(true);
    try {
      await navigator.clipboard.writeText(value);
      setFeedback({
        copiedColumn: column,
        message: column ? `คัดลอก${column}แล้ว · ${table.rows.length} แถว` : 'คัดลอกตารางพร้อมเลขอ้างอิงแล้ว',
      });
    } catch {
      setFeedback({ message: 'เลือกข้อความด้านล่างแล้วกด Ctrl+C', manual: value, label: column || 'ตารางพร้อมเลขอ้างอิง' });
    } finally {
      copyBusy.current = false;
      setCopying(false);
    }
  }

  return <div className="shopee-claim-ready">
    <h5>พร้อมคัดลอก {table.rows.length} แถว</h5>
    <ClaimRowsTable headers={table.headers} rows={table.rows} copyLabels={readyCopyLabels}
      onCopy={copyReady} copying={copying} copiedColumn={feedback?.copiedColumn} />
    <button type="button" className="secondary" disabled={copying} onClick={() => copyReady()}>คัดลอกกลุ่มพร้อมเลขอ้างอิง</button>
    {feedback && <p role="status">{feedback.message}</p>}
    {feedback?.manual && <textarea aria-label={feedback.label} readOnly value={feedback.manual}
      rows={5} onFocus={event => event.target.select()} />}
    {entries.map(entry => <details key={entry.itemKey}>
      <summary>ชุดคีย์ {entry.claimId} · {entry.sourceDoc}</summary>
      <ClaimCopyResult plan={entry.plan} />
      <button type="button" className="secondary" onClick={() => onRemove(entry.itemKey)}>นำออกจากตาราง</button>
    </details>)}
  </div>;
}

function PendingClaimTable({ mode, items, onEdit, showCopyHeads }) {
  const rows = items.flatMap(({ claim, action }) => {
    const priceRows = mode === 'sale' ? claimPaidSurplusRows(action) : [];
    const drafts = priceRows.length ? priceRows : [[action.sku, action.unit, action.quantity, null, action.amount]];
    return drafts.map(([sku, unit, quantity, price, amount], index) => [
      claim.id, claim.product, sku || '—', [quantity, unit].filter(Boolean).join(' · ') || '—',
      price || '—', amount || '—', action.evidence || 'ทะเบียนเคลม', action.reason,
      index > 0 ? null : mode === 'original'
      ? <Link target="_blank" rel="noreferrer" to={'/shopee/claims?case=' + encodeURIComponent(claim.id)}>เปิดเคส</Link>
        : <button type="button" className="secondary" onClick={() => onEdit(claim, action)}>ตรวจรายการ</button>,
    ]);
  });
  const copyLabels = showCopyHeads ? {
    SKU: readyCopyLabels['รหัส IC/SKU'],
    'จำนวน / หน่วย': readyCopyLabels['จำนวน'],
    ...(mode === 'sale' ? { 'ราคาต่อหน่วย': readyCopyLabels['ราคาต่อหน่วยรวม VAT'] } : {}),
  } : null;
  return <ClaimRowsTable headers={['เคส', 'สินค้า', 'SKU', 'จำนวน / หน่วย', 'ราคาต่อหน่วย', 'ยอด (บาท)',
    'ที่มา', 'สิ่งที่ต้องตรวจ', 'จัดการ']} rows={rows} copyLabels={copyLabels} />;
}

export default function ShopeeClaimCopyPanel() {
  const [registry, setRegistry] = useState({ cases: null, error: false });
  const [review, setReview] = useState(restoreReview);
  const [fileStatus, setFileStatus] = useState(null);
  const [editing, setEditing] = useState(null);
  const [staged, setStaged] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    getShopeeClaims(controller.signal).then(({ cases }) => {
      if (!controller.signal.aborted) setRegistry({ cases, error: false });
    }).catch(() => {
      if (!controller.signal.aborted) setRegistry({ cases: [], error: true });
    });
    return () => controller.abort();
  }, []);

  async function loadReview(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 1000000) throw new Error('ชุดตรวจเคลมต้องมีขนาดไม่เกิน 1 MB');
      const parsed = readClaimReview(await file.text());
      const caseIndex = new Map(registry.cases.map(item => [item.id, item.product]));
      if (parsed.cases.some(item => caseIndex.get(item.id) !== item.product)) {
        throw new Error('รหัสเคสหรือสินค้าในไฟล์ไม่ตรงกับทะเบียนเคลม');
      }
      setReview(parsed);
      setEditing(null);
      setStaged([]);
      try {
        localStorage.setItem(reviewStorageKey, JSON.stringify(parsed));
        setFileStatus({ message: 'โหลดหลักฐานแล้ว · เก็บในเบราว์เซอร์นี้' });
      } catch {
        setFileStatus({ message: 'โหลดหลักฐานแล้ว · ใช้ได้ระหว่างเปิดหน้านี้' });
      }
    } catch (error) {
      setFileStatus({ error: true, message: error instanceof SyntaxError ? 'อ่าน JSON ไม่สำเร็จ' : error.message });
    }
  }

  function clearReview() {
    try { localStorage.removeItem(reviewStorageKey); } catch { /* Keep the in-memory reset available. */ }
    setReview(null);
    setEditing(null);
    setStaged([]);
    setFileStatus(null);
  }

  function startEdit(claim, action) {
    const mode = Object.hasOwn(claimCopyModes, action.mode) ? action.mode : '';
    setEditing({ claim, action, mode });
  }

  function addPlan(plan) {
    const updated = stageClaimPlan(staged, { mode: editing.mode, claimId: editing.claim.id,
      orderRef: plan.orderRef, sourceDoc: plan.sourceDoc, plan }, registry.cases);
    if (updated.error) return updated.error;
    setStaged(updated.entries);
    setEditing(null);
    return '';
  }

  const groups = groupClaimQueue(registry.cases || [], review);
  const closed = registry.cases?.filter(claim => claim.status === 'ปิดแล้ว') || [];
  const activeGroups = Object.keys(groups).filter(mode => groups[mode].length
    || ['sale', 'issue', 'receive', 'credit'].includes(mode) || staged.some(entry => entry.mode === mode));

  return <section className="shopee-adasmart-copy" aria-label="คัดลอกงานเคลม SC Drug Store">
    <h3>ตารางคีย์งานเคลม · SC Drug Store</h3>
    <p>เคสจัดกลุ่มตามเอกสารที่ต้องคีย์ คัดลอกได้เมื่อยืนยันเลขอ้างอิงและตรวจยอดเดิมแล้ว</p>
    {registry.error && <p role="alert">โหลดทะเบียนเคลมไม่สำเร็จ ลองสลับกลับมาที่โหมดนี้อีกครั้ง</p>}
    {registry.cases == null && <p role="status">กำลังโหลดทะเบียนเคลม…</p>}
    {registry.cases?.length === 0 && !registry.error && <p>ยังไม่มีรายการในทะเบียนเคลม</p>}
    {registry.cases?.length > 0 && <>
      <div className="shopee-copy-context">
        <label className="history-filter-field"><span>เปิดไฟล์สรุปหลักฐานเคลม (JSON)</span>
          <input type="file" accept=".json,application/json" onChange={loadReview} />
        </label>
        {review && <button type="button" className="secondary" onClick={clearReview}>ล้างไฟล์สรุป</button>}
        {review && <span>หลักฐานจากไฟล์ {review.cases.length} เคส</span>}
      </div>
      {fileStatus && <p role={fileStatus.error ? 'alert' : 'status'}>{fileStatus.message}</p>}
      {activeGroups.map(group => {
        const entries = staged.filter(entry => entry.mode === group);
        const pending = groups[group].filter(({ claim, action }) =>
          !entries.some(entry => entry.claimId === claim.id && entry.mode === action.mode));
        const isEditingGroup = editing?.action.mode === group;
        return <section key={group} className="shopee-claim-queue-group" aria-label={claimQueueLabels[group]}>
          <h4>{claimQueueLabels[group]}</h4>
          {group === 'receive' && <p>รับเข้าตามจำนวนที่คลังตรวจรับจริง</p>}
          {group === 'credit' && <p>แยกตามใบกำกับเดิมและยอดลดที่ยืนยันแล้ว</p>}
          {entries.length > 0 && <ReadyClaimGroup key={JSON.stringify(entries.map(entry => [entry.itemKey, entry.plan.tsv]))}
            entries={entries} onRemove={key => setStaged(current => current.filter(entry => entry.itemKey !== key))} />}
          {pending.length > 0 ? <PendingClaimTable mode={group} items={pending} onEdit={startEdit}
            showCopyHeads={!entries.length && Object.hasOwn(claimCopyModes, group)} />
            : !entries.length && <p>ยังไม่มีรายการพร้อมคีย์ในกลุ่มนี้</p>}
          {isEditingGroup && <div className="shopee-claim-ready">
            <h5>ตรวจ {editing.claim.id} · {editing.claim.product}</h5>
            <div className="shopee-copy-context">
              <Link target="_blank" rel="noreferrer" to={'/shopee/claims?case=' + encodeURIComponent(editing.claim.id)}>เปิดหลักฐานและประวัติเคส</Link>
              <button type="button" className="secondary" onClick={() => setEditing(null)}>ปิดการตรวจ</button>
            </div>
            {!Object.hasOwn(claimCopyModes, group) && <label className="history-filter-field">
              <span>ประเภทเอกสารที่จะคีย์</span>
              <select value={editing.mode} onChange={event => setEditing({ ...editing, mode: event.target.value })}>
                <option value="">เลือกตามผลตรวจ</option>
                {Object.entries(claimCopyModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>}
            {editing.mode && <ClaimCopyForm key={editing.claim.id + ':' + editing.mode} claim={editing.claim}
              mode={editing.mode} action={editing.action} onStage={addPlan} />}
          </div>}
        </section>;
      })}
      {closed.length > 0 && <details>
        <summary>ปิดเคสแล้ว {closed.length} เคส</summary>
        <PendingClaimTable mode="original" items={closed.map(claim => ({
          claim, action: { reason: claim.task || 'ดูประวัติในทะเบียน' },
        }))} />
      </details>}
    </>}
  </section>;
}
