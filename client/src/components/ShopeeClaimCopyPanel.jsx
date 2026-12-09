import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getShopeeClaims } from '../services/api.js';
import { claimCopyModes, isStockClaimMode, prepareClaimCopy } from './shopeeClaimCopy.js';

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

function ClaimCopyForm({ claim, mode }) {
  const [plan, setPlan] = useState(null);

  function handleSubmit(event) {
    event.preventDefault();
    setPlan(prepareClaimCopy(mode, claim, Object.fromEntries(new FormData(event.currentTarget))));
  }

  const sale = mode === 'sale';
  const credit = mode === 'credit';
  const stock = isStockClaimMode(mode);

  return <>
    <p>{guidance[mode]}</p>
    <form aria-label={claimCopyModes[mode]} onSubmit={handleSubmit} onChange={() => setPlan(null)}>
      <div className="shopee-claim-copy-fields">
        <Field name="orderRef" label="เลขออเดอร์ Shopee" defaultValue={claim.orderRef} readOnly={Boolean(claim.orderRef)} />
        <Field name="sourceDoc" label={credit ? 'เลขใบกำกับภาษีเดิม' : 'เลขเอกสารเดิมที่ตรวจแล้ว'} />
        <Field name="proof" label={credit ? 'อ้างอิงรายการคืนเงิน / เหตุลดราคา' : 'อ้างอิงหลักฐานรับเงินหรือรายการคลัง'} />
        <Field name="reason" label="รายละเอียดเหตุและรายการที่ปรับ" />
        <Field name="sku" label="รหัส IC/SKU" />
        <Field name="unit" label="รหัสหรือชื่อหน่วย POS" />
        <Field name="quantity" label="จำนวนในหน่วย POS" inputMode="numeric" />
        {stock && <Field name="stockDocument" label="ประเภทเอกสารคลังที่บัญชียืนยัน" />}
        {sale && <Field name="amount" label="ยอดรับเพิ่มรวม VAT (บาท)" inputMode="decimal" />}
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
    {plan && !plan.issues.length && <ClaimCopyResult plan={plan} />}
  </>;
}

export default function ShopeeClaimCopyPanel() {
  const [registry, setRegistry] = useState({ cases: null, error: false });
  const [caseId, setCaseId] = useState('');
  const [mode, setMode] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    getShopeeClaims(controller.signal).then(({ cases }) => {
      if (!controller.signal.aborted) setRegistry({ cases, error: false });
    }).catch(() => {
      if (!controller.signal.aborted) setRegistry({ cases: [], error: true });
    });
    return () => controller.abort();
  }, []);

  const claim = registry.cases?.find(item => item.id === caseId);

  return <section className="shopee-adasmart-copy" aria-label="คัดลอกงานเคลม SC Drug Store">
    <h3>คัดลอกงานเคลม · SC Drug Store</h3>
    <p>เลือกเคสจากทะเบียนและตรวจเป็นรายออเดอร์ งานเคลมใช้เอกสารแยกจากยอดขายที่กระทบ Business Insights</p>
    {registry.error && <p role="alert">โหลดทะเบียนเคลมไม่สำเร็จ ลองสลับกลับมาที่โหมดนี้อีกครั้ง</p>}
    {registry.cases == null && <p role="status">กำลังโหลดทะเบียนเคลม…</p>}
    {registry.cases?.length > 0 && <div className="shopee-claim-copy-fields">
      <label className="history-filter-field"><span>เคส</span>
        <select value={caseId} onChange={event => { setCaseId(event.target.value); setMode(''); }}>
          <option value="">เลือกเคส</option>
          {registry.cases.map(item => <option key={item.id} value={item.id}>{item.id} · {item.product}</option>)}
        </select>
      </label>
      {claim && <label className="history-filter-field"><span>ประเภทงาน</span>
        <select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="">ตรวจเคส / ใช้ยอดออเดอร์เดิม</option>
          {Object.entries(claimCopyModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>}
    </div>}
    {registry.cases?.length === 0 && !registry.error && <p>ยังไม่มีรายการในทะเบียนเคลม</p>}
    {claim && <>
      <p><strong>{claim.kind} · {claim.status}</strong> · {claim.task}</p>
      <Link to={'/shopee/claims?case=' + encodeURIComponent(claim.id)}>เปิดหลักฐานและประวัติเคส</Link>
      {!mode && <p>ถ้าส่งชดเชยให้ครบตามที่สั่ง ให้ใช้ยอดออเดอร์เดิม ถ้ายังขาดหลักฐานให้พักไว้</p>}
      {mode && <ClaimCopyForm key={claim.id + ':' + mode} claim={claim} mode={mode} />}
    </>}
  </section>;
}
