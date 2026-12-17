import { useEffect, useState } from 'react';
import { getShopeeClaimOrderEvidence, previewShopeeClaimReview } from '../services/api.js';

const money = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const creditSchemas = new Set(['sc-connect-004-credit-note/v1', 'sc-connect-004-return-credit-note/v1']);
const surplusSchemas = new Set(['sc-connect-004-over-shipment/v1', 'sc-connect-004-over-shipment/v2']);
const importLimit = 60 * 1024;

function Field({ name, label, decimal, numeric, ...props }) {
  return <label>{label}<input name={'review-' + name} inputMode={decimal ? 'decimal' : numeric ? 'numeric' : undefined}
    maxLength={200} {...props} /></label>;
}

function ReadbackSummary({ review }) {
  const { source, original, physical, actual } = review;
  return <ul className="claims-review-facts">
    <li>All Orders {source.sourceFilename} · แถว {source.line.row} · {source.orderNumber}</li>
    <li>ใบเดิม {original.documentNumber} · บรรทัด {original.sequence} · {original.sku} · หน่วย {original.unit}</li>
    <li>หลักฐานใบเดิม {original.evidenceRef} · ผูกออเดอร์ {original.allocationRef}</li>
    <li>ส่ง {physical.shipped} · ลูกค้าเก็บ {physical.kept} · คลังรับคืน {physical.returned} หน่วย {physical.unit}{physical.warehouse ? ' · คลัง ' + physical.warehouse : ''}</li>
    <li>หลักฐานส่ง {physical.shipmentRef} · ลูกค้าเก็บ {physical.keptRef} · รับคืน {physical.returnRef}</li>
    <li>ยอดเงินจริง {money.format(actual.grossCents / 100)} บาท · {actual.evidenceRef}
      {actual.vatCents != null ? ' · VAT ' + money.format(actual.vatCents / 100) + ' บาท' : ''}</li>
    {original.appliedQuantity != null && <li>เคยลง {original.appliedQuantity} หน่วย · ยอด {money.format(original.appliedGrossCents / 100)} บาท</li>}
    {original.usedOrder && <li>ใบลดหนี้เดิมของออเดอร์ {money.format(original.usedOrder.grossCents / 100)} บาท · VAT {money.format(original.usedOrder.vatCents / 100)} บาท</li>}
  </ul>;
}

export function ClaimReviewSummary({ review }) {
  return <>
    <b>{review.sourceType} · {review.rows.length ? money.format(review.totalCents / 100) + ' บาท' : 'ไม่มีรายการต้องลงเพิ่ม'}</b>
    {review.creditType === 6 && <p>จำนวน 1 ใน Excel หมายถึงหนึ่งรายการลดมูลค่า</p>}
    <details className="claims-review-source">
      <summary>หลักฐานที่ใช้คำนวณ</summary>
      <ReadbackSummary review={review} />
    </details>
  </>;
}

function collectReview(form, mode, evidence, file, originalSequence, returnQuantity) {
  const data = new FormData(form);
  const read = (key) => data.get('review-' + key) ?? '';
  const physical = {
    sku: read('sent-sku'), unit: read('sent-unit'), shipmentRef: read('shipment'),
    shipped: read('shipped'), kept: read('kept'), keptRef: read('kept-proof'),
    returned: returnQuantity, returnRef: read('return-proof'), warehouse: read('warehouse'),
  };
  const original = {
    documentNumber: read('document'), sequence: read('document-line'), sku: read('document-sku'), unit: read('document-unit'),
    evidenceRef: read('document-proof'), allocationRef: read('allocation-proof'),
    orderedPosQuantity: read('order-pos-quantity'), posUnitsPerPack: read('factor'),
    appliedQuantity: read('already-quantity'), appliedGross: read('already-gross'), quantityBasis: read('quantity-basis'),
    appliedSku: file?.facts?.sku ?? physical.sku, appliedUnit: file?.facts?.unitCode ?? physical.unit,
  };
  return {
    mode, orderRef: read('order'), sourceRow: read('source-row'), sourceHash: evidence?.sourceHash,
    physical, grossBaht: read('gross'), moneyRef: read('money-proof'), confirmed: read('confirmed') === 'on',
    ...(mode === 'credit' ? { creditSource: file, creditSequence: originalSequence, creditType: read('credit-type'),
      vatBaht: read('vat'), returnLine: read('return-line') } : { original, stockPrice: read('stock-price') }),
  };
}

function originalFromImport(file, sequence) {
  if (surplusSchemas.has(file?.schemaVersion)) {
    const { facts } = file;
    const old = facts.adaReadback || {};
    return {
      documentNumber: old.originalDocumentRef, sku: facts.sku, unit: facts.unitCode, evidenceRef: old.evidenceRef,
      orderedPosQuantity: old.originalQuantity, posUnitsPerPack: facts.originalProductPrice?.posUnitsPerSaleUnit,
      appliedQuantity: old.excessQuantity, appliedGross: old.excessAmountCents == null ? '' : (old.excessAmountCents / 100).toFixed(2),
      quantityBasis: old.quantityBasis,
    };
  }
  const line = file?.readback?.originalLines?.find(row => String(row.originalLine.sequence) === sequence);
  return {
    documentNumber: file?.readback?.originalDocumentNumber, sku: line?.originalLine.sku, unit: line?.originalLine.unitCode,
    evidenceRef: file?.readback?.evidenceRef, allocationRef: line?.orderAllocation?.evidenceRef,
    orderedPosQuantity: line?.orderAllocation?.quantity,
  };
}

export default function ClaimReviewFields({ claim, onPrepared }) {
  const [mode, setMode] = useState('');
  const [orderRef, setOrderRef] = useState(claim.orderRef || '');
  const [evidence, setEvidence] = useState(null);
  const [lookup, setLookup] = useState(null);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [file, setFile] = useState(null);
  const [fileVersion, setFileVersion] = useState(0);
  const [originalSequence, setOriginalSequence] = useState('');
  const [returned, setReturned] = useState('');
  const [creditType, setCreditType] = useState('');
  const [gross, setGross] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const isCredit = mode === 'credit';
  const needsStockPrice = !isCredit && (mode === 'swap' || !Number(gross));
  const stockFields = originalFromImport(file, originalSequence);
  const originalLines = file?.readback?.originalLines ?? [];
  const invalidate = () => { setPreview(null); onPrepared(null); };

  useEffect(() => {
    const ref = mode && (lookup?.orderRef || claim.orderRef);
    if (!ref) return undefined;
    const controller = new AbortController();
    setLoadingOrder(true);
    getShopeeClaimOrderEvidence(claim.id, ref, controller.signal).then((result) => {
      if (!controller.signal.aborted) setEvidence(result);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingOrder(false);
    });
    return () => controller.abort();
  }, [claim.id, claim.orderRef, lookup, mode]);

  async function loadReadback(event) {
    const attachment = event.target.files?.[0];
    event.target.value = '';
    if (!attachment) return;
    invalidate();
    setFile(null);
    setOriginalSequence('');
    setFileVersion((value) => value + 1);
    setError('');
    try {
      if (attachment.size > importLimit) throw new Error('ไฟล์หลักฐานต้องมีขนาดไม่เกิน 60 KB');
      const json = JSON.parse(await attachment.text());
      const asCredit = creditSchemas.has(json?.schemaVersion);
      const asSurplus = surplusSchemas.has(json?.schemaVersion);
      if ((isCredit ? !asCredit : !asCredit && !asSurplus) || json.branchCode !== '004' || json.shopCode !== 'sc-drug-store') {
        throw new Error('เลือกไฟล์หลักฐาน Connector 004 ของ SC Drug Store ที่ตรงกับงานนี้');
      }
      const source = asCredit ? json : json.facts;
      if (source?.caseId !== claim.id || source?.orderNumber !== orderRef.trim().toUpperCase()) {
        throw new Error('เลขเคสหรือออเดอร์ในไฟล์ขัดกับที่เลือก');
      }
      if (asCredit && (!Array.isArray(json.readback?.originalLines) || !json.readback.originalLines.length
        || json.readback.originalLines.some(row => !row?.originalLine || !Number.isInteger(row.originalLine.sequence)))) {
        throw new Error('ไม่พบบรรทัดใบเดิมในไฟล์อ่านกลับ');
      }
      setFile(json);
      if (asCredit && json.readback.originalLines.length === 1) setOriginalSequence(String(json.readback.originalLines[0].originalLine.sequence));
    } catch (err) { setError(err instanceof SyntaxError ? 'ไฟล์หลักฐาน JSON อ่านไม่ได้' : err.message); }
  }

  async function check(event) {
    setError('');
    invalidate();
    const input = collectReview(event.currentTarget.form, mode, evidence, file, originalSequence, returned);
    setWorking(true);
    try {
      const plan = await previewShopeeClaimReview(claim.id, input);
      setPreview(plan);
      onPrepared(input);
    } catch (err) { setError(err.message); }
    finally { setWorking(false); }
  }

  return <section className="claims-span claims-review" onChange={invalidate} aria-label="หลักฐานสำหรับ Excel">
    <label>เตรียม Excel จากผลเคลม
      <select name="review-mode" value={mode} disabled={working} onChange={(event) => {
        setMode(event.target.value); setError(''); setFile(null); setOriginalSequence(''); setLoadingOrder(false);
      }}>
        <option value="">บันทึกการจัดการทั่วไป</option>
        <option value="swap">ส่งสลับ · ตัด SKU ที่ลูกค้าเก็บ</option>
        <option value="overage">ส่งเกิน · ตรวจยอดเพิ่ม</option>
        <option value="credit">ส่งสลับ · ใบลดหนี้</option>
      </select>
    </label>
    {mode && <fieldset className="claims-review-fields" disabled={working}>
      <Field name="order" label="เลขออเดอร์ Shopee" value={orderRef} readOnly={Boolean(claim.orderRef)}
        onChange={(event) => {
          setOrderRef(event.target.value); setEvidence(null); setLookup(null); setLoadingOrder(false);
          setFile(null); setOriginalSequence(''); setFileVersion((value) => value + 1);
        }} />
      <button type="button" className="claims-quiet" disabled={!orderRef.trim() || loadingOrder} onClick={() => {
        invalidate(); setEvidence(null); setError('');
        setLookup({ orderRef });
      }}>{loadingOrder ? 'กำลังดึง All Orders…' : 'ดึง All Orders'}</button>
      {evidence && evidence.orderNumber === orderRef.trim().toUpperCase() && <label className="claims-span">บรรทัด All Orders · {evidence.sourceFilename}
        <select name="review-source-row" defaultValue="" key={evidence.sourceHash}>
          <option value="">เลือกบรรทัดที่เคลม</option>
          {evidence.lines.filter(line => line.row != null).map(line => <option key={line.row} value={line.row}>
            {line.row} · {line.name}{line.option ? ' · ' + line.option : ''} · {line.quantity} แพ็ก
            {line.skuReference ? ' · ' + line.skuReference : ''}{line.netSale == null ? '' : ' · สุทธิ ฿' + money.format(line.netSale)}
          </option>)}
        </select>
      </label>}
      <div className="claims-span claims-review-source">
        <label>ไฟล์หลักฐานใบเดิมจาก Connector (.json)
          <input type="file" accept=".json,application/json" disabled={!orderRef.trim()} onChange={loadReadback} />
        </label>
        {file && <p>อ่านหลักฐาน {file.originalDocumentNumber || file.facts?.adaReadback?.originalDocumentRef} แล้ว</p>}
        {!isCredit && !file && <small>กรอกผลที่อ่านจากใบเดิมและประวัติ AdaSmart ได้ในช่องด้านล่าง</small>}
        {originalLines.length > 0 && <label>บรรทัดในใบ SR เดิม
          <select value={originalSequence} onChange={(event) => setOriginalSequence(event.target.value)}>
            <option value="">เลือกบรรทัดใบเดิม</option>
            {originalLines.map(row => <option key={row.originalLine.sequence} value={row.originalLine.sequence}>
              {row.originalLine.sequence} · {row.originalLine.sku} · หน่วย {row.originalLine.unitCode}
            </option>)}
          </select>
        </label>}
      </div>
      {!isCredit && <details className="claims-span claims-review-source" open>
        <summary>ใบเดิมและยอดที่ลงไปแล้ว</summary>
        <div className="claims-review-group" key={fileVersion + ':' + originalSequence}>
        <Field name="document" label="เลขใบ SR เดิม" defaultValue={stockFields.documentNumber} />
        <Field name="document-line" label="ลำดับบรรทัดในใบเดิม" numeric defaultValue={originalSequence} />
        <Field name="document-sku" label="SKU ในใบเดิม" defaultValue={stockFields.sku} />
        <Field name="document-unit" label="รหัสหน่วย POS ในใบเดิม" defaultValue={stockFields.unit} />
        <Field name="document-proof" label="หลักฐานใบเดิมและประวัติที่เคยลง" defaultValue={stockFields.evidenceRef} />
        <Field name="allocation-proof" label="หลักฐานที่ผูกใบเดิมกับออเดอร์" defaultValue={stockFields.allocationRef} />
        <Field name="order-pos-quantity" label="จำนวนที่ผูกกับออเดอร์ในหน่วย POS" numeric defaultValue={stockFields.orderedPosQuantity} />
        <Field name="factor" label="จำนวนหน่วย POS ต่อแพ็ก Shopee" numeric defaultValue={stockFields.posUnitsPerPack} />
        <label className="claims-span">ตรวจยอดที่เคยลงจาก
          <select name="review-quantity-basis" defaultValue={stockFields.quantityBasis || ''}>
            <option value="">เลือกหลักฐาน</option>
            <option value="stock_movement">รายการเคลื่อนไหวคลัง</option>
            <option value="sales_document">รายการขายเพิ่ม</option>
          </select>
        </label>
        <Field name="already-quantity" label="จำนวน SKU ที่ส่งจริงที่ลงเพิ่มแล้ว" numeric defaultValue={stockFields.appliedQuantity} />
        <Field name="already-gross" label="ยอดเงินส่วนที่ลงแล้ว (บาท)" decimal defaultValue={stockFields.appliedGross} />
        </div>
      </details>}
      <h3 className="claims-span">สิ่งที่ส่ง ลูกค้าเก็บ และคลังรับคืน</h3>
      <Field name="shipment" label="เลขพัสดุหรืออ้างอิงเหตุการณ์ส่ง" />
      <Field name="sent-sku" label="SKU ที่ส่งจริง" defaultValue={
        claim.claimItems?.length > 1 ? '' : claim.sentItem?.companyCode ?? ''
      } />
      <Field name="sent-unit" label="รหัสหน่วย POS ที่ส่งจริง" />
      <Field name="shipped" label="จำนวนที่ส่งจริง" numeric />
      <Field name="kept" label="จำนวนที่ลูกค้าเก็บ" numeric />
      <Field name="kept-proof" label="อ้างอิงหลักฐานว่าลูกค้าเก็บ" />
      <Field name="returned" label="จำนวนที่คลังรับจริง" numeric value={returned} onChange={(event) => setReturned(event.target.value)} />
      <Field name="return-proof" label={Number(returned) > 0 ? 'เลขใบรับคืนหรือหลักฐานรับจริง' : 'หลักฐานยืนยันว่าไม่มีรับคืน'} />
      {Number(returned) > 0 && <Field name="warehouse" label="คลังที่รับคืน" />}
      <h3 className="claims-span">ยอดเงินจริง</h3>
      <Field name="gross" label={isCredit ? 'ยอดลดรวม VAT (บาท)' : 'ยอดที่ลูกค้าจ่ายเพิ่มจริง (บาท)'} decimal
        value={gross} onChange={(event) => setGross(event.target.value)} />
      <Field name="money-proof" label="หลักฐานยืนยันยอดเงินจริงหรือยอด 0" />
      {needsStockPrice && <Field name="stock-price" label="ราคาต่อหน่วยที่บัญชียืนยันสำหรับงานคลัง" decimal />}
      {isCredit && <>
        <Field name="vat" label="VAT ที่ลด (บาท)" decimal />
        <label>ประเภทใบลดหนี้
          <select name="review-credit-type" value={creditType} onChange={(event) => setCreditType(event.target.value)}>
            <option value="">เลือกชนิดที่บัญชียืนยัน</option>
            <option value="5">ชนิด 5 · รับสินค้าตามใบเดิมคืน</option>
            <option value="6">ชนิด 6 · ลดเฉพาะมูลค่า</option>
          </select>
        </label>
        {creditType === '5' && <Field name="return-line" label="ลำดับแถวในใบรับคืน" numeric />}
      </>}
      <label className="claims-span claims-review-confirm">
        <input name="review-confirmed" type="checkbox" />
        ยืนยันหลักฐานหน่วย จำนวนที่ส่งและรับจริง ยอดเงินจริง และประวัติที่เคยลงใน AdaSmart
      </label>
      <button type="button" className="claims-quiet" disabled={working || loadingOrder || evidence?.orderNumber !== orderRef.trim().toUpperCase()} onClick={check}>
        {working ? 'กำลังตรวจ…' : 'ตรวจผลก่อนบันทึก'}
      </button>
    </fieldset>}
    {error && <p role="alert" className="claims-error">{error}</p>}
    {preview && <div role="status"><ClaimReviewSummary review={preview} /></div>}
  </section>;
}
