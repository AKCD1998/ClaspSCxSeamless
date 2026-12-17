import { useRef, useState } from 'react';
import { applyPackingScan, confirmPackingCheck, startPackingCheck } from '../utils/shopeePackingCheck.js';
import './shopeePackingCheck.css';

const messages = {
  scan_label: ['neutral', 'สแกนบาร์โค้ดบนใบปะหน้า'],
  order_evidence_missing: ['error', 'พักงาน · ข้อมูลใบปะหน้าหรือบาร์โค้ดสินค้าไม่ครบ'],
  unknown_label: ['error', 'อ่านรหัสใบปะหน้าไม่ได้ · สแกนใหม่'],
  label_not_found: ['error', 'ไม่พบรหัสใบปะหน้าในคิวแพ็ก · พักงานและตรวจข้อมูล'],
  label_ambiguous: ['error', 'รหัสใบปะหน้าตรงกับหลายออเดอร์ · พักงานเพื่อตรวจสอบ'],
  wrong_label: ['error', 'ใบปะหน้าไม่ตรงกับออเดอร์ที่เลือก'],
  wrong_order: ['error', 'ออเดอร์ที่เลือกเปลี่ยนไป · เริ่มตรวจใหม่'],
  label_verified: ['success', 'ใบปะหน้าถูกต้อง · เริ่มสแกนสินค้า'],
  unknown_product: ['error', 'สินค้าไม่อยู่ในออเดอร์หรือไม่รู้จักบาร์โค้ด'],
  excess_product: ['error', 'สแกนเกินจำนวน · ไม่นับเพิ่ม'],
  product_verified: ['success', 'สินค้าตรง · นับเพิ่ม 1 กล่อง'],
  ready_to_confirm: ['success', 'สแกนครบทุกรายการ · ยืนยันผลได้'],
  label_verified_hold: ['neutral', 'ใบปะหน้าถูกต้อง · รอยืนยันหน่วยและบาร์โค้ดสินค้าก่อนตรวจแพ็ก'],
  already_checked: ['success', 'ออเดอร์นี้บันทึกว่าตรวจแพ็กครบแล้ว'],
};

function playError(audioRef) {
  if (typeof window.AudioContext !== 'function') return;
  try {
    const context = audioRef.current ?? new window.AudioContext();
    audioRef.current = context;
    if (context.state === 'suspended') void context.resume().catch(() => {});
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = 290;
    volume.gain.value = 0.06;
    tone.connect(volume).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.18);
  } catch {
    // The visual and screen reader alerts still work without browser audio.
  }
}

export default function ShopeePackingCheckPage({ orders, recordResult, openOrder, verifyLabel, queueControls }) {
  const live = Boolean(openOrder);
  const [order, setOrder] = useState(null);
  const [check, setCheck] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [saveError, setSaveError] = useState('');
  const [busy, setBusy] = useState(false);
  const scannerRef = useRef(null);
  const audioRef = useRef(null);
  const pending = useRef(false);
  const scanEvidence = useRef({ label: '', scans: [] });
  const refocusScan = () => requestAnimationFrame(() => scannerRef.current?.focus());

  async function selectOrder(next) {
    if (pending.current) return;
    setSaveError('');
    pending.current = true;
    setBusy(true);
    try {
      const detail = live ? await openOrder(next.orderNumber) : next;
      const selected = { ...detail, lines: detail.lines ?? [], shippingLabelCodes: detail.shippingLabelCodes ?? [] };
      const initial = startPackingCheck(selected);
      scanEvidence.current = { label: '', scans: [] };
      setOrder(selected);
      setCheck(live && selected.trackingAvailable ? { ...initial, stage: 'label', result: 'scan_label' } : initial);
      setReceipt(null);
    } catch (error) {
      setSaveError(error.message);
    } finally {
      pending.current = false;
      setBusy(false);
      refocusScan();
    }
  }

  async function scan(event) {
    event.preventDefault();
    if (pending.current) return;
    const field = scannerRef.current;
    const code = field.value;
    field.value = '';
    setSaveError('');
    if (live && check.stage === 'label') {
      pending.current = true;
      setBusy(true);
      try {
        await verifyLabel(order.orderNumber, code);
        scanEvidence.current.label = code;
        setCheck({ ...check, stage: 'items', result: order.checkedAt ? 'already_checked'
          : order.lines.length ? 'label_verified' : 'label_verified_hold' });
      } catch (error) {
        playError(audioRef);
        setSaveError(error.message);
      } finally {
        pending.current = false;
        setBusy(false);
        refocusScan();
      }
      return;
    }
    const result = applyPackingScan(check, order, code, orders);
    if (messages[result.result][0] === 'error') playError(audioRef);
    if (live && result.counts !== check.counts) scanEvidence.current.scans.push(code.trim());
    setCheck(result);
    field.focus();
  }

  async function confirm(kind) {
    if (pending.current) return;
    const result = kind === 'pack' ? confirmPackingCheck(check, order, new Date().toISOString())
      : scanEvidence.current.label ? { orderNumber: order.orderNumber } : null;
    if (!result) return;
    pending.current = true;
    setBusy(true);
    try {
      const saved = await recordResult(live ? { orderNumber: result.orderNumber, kind,
        version: kind === 'label_trial' ? order.labelVersion : order.version,
        label: scanEvidence.current.label, ...(kind === 'pack' ? { scans: scanEvidence.current.scans } : {}),
      } : result);
      setReceipt(saved ?? result);
      setSaveError('');
    } catch (error) {
      setSaveError(error.message || 'บันทึกผลไม่ได้ · ลองกดยืนยันอีกครั้ง');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const quantity = order?.lines.reduce((total, line) => total + line.quantity, 0) ?? 0;
  const scanned = check?.counts.reduce((total, value) => total + value, 0) ?? 0;
  const [tone, feedback] = check ? messages[check.result] : ['neutral', 'เลือกออเดอร์จากคิวแพ็กก่อนสแกน'];
  const showScanner = check && !receipt && (check.stage === 'label'
    || check.stage === 'items' && order.lines.length > 0 && !order.checkedAt);
  const showTrial = live && check?.stage === 'items' && !receipt && Boolean(scanEvidence.current.label);

  return (
    <main className="packing-check shell shell-single-column">
      <header className="packing-title">
        <h1>ตรวจแพ็กออเดอร์ Shopee</h1>
        <p>{live ? 'SC Drug Store · ตรวจใบปะหน้าก่อนสแกนสินค้าทีละหน่วย' : 'โหมดทดลอง · ใช้ออเดอร์ตัวอย่าง'}</p>
      </header>
      <div className="packing-grid">
        <aside className="panel packing-queue" aria-labelledby="packing-queue-title">
          <h2 id="packing-queue-title">คิวแพ็ก</h2>
          {queueControls}
          {orders.map(candidate => (
            <button key={JSON.stringify([candidate.shopCode, candidate.orderNumber])} type="button"
              className="packing-order" onClick={() => selectOrder(candidate)}
              aria-pressed={order?.orderNumber === candidate.orderNumber}
              disabled={busy || order?.orderNumber === candidate.orderNumber}>
              <strong>{candidate.orderNumber}</strong>
              <span>{live ? candidate.checkedAt ? 'ตรวจแพ็กครบแล้ว' : candidate.trackingAvailable
                ? candidate.trialAt ? 'ทดลองใบปะหน้าแล้ว · รอตรวจแพ็ก' : 'รอตรวจแพ็ก'
                : 'รอเลขติดตามพัสดุ' : `${candidate.shopName} · ${candidate.lines.reduce((sum, line) => sum + line.quantity, 0)} กล่อง`}</span>
            </button>
          ))}
        </aside>
        <section className="panel packing-station" aria-labelledby="packing-station-title">
          <h2 id="packing-station-title">{order ? order.orderNumber : 'สถานีตรวจแพ็ก'}</h2>
          {receipt ? (
            <div className="packing-feedback" data-tone="success" role="status">
              <strong>{receipt.kind === 'label_trial' ? 'บันทึกผลทดลองใบปะหน้าแล้ว' : live ? 'บันทึกผลตรวจแพ็กแล้ว' : 'บันทึกผลทดลองแล้ว'}</strong>
              {receipt.kind === 'label_trial' ? <p>ยืนยันเลขติดตามพัสดุ · ออเดอร์ยังอยู่ในคิวตรวจแพ็ก</p>
                : <p>ห่อสินค้า แล้วส่งต่อให้คนแพ็กปิดกล่อง</p>}
              {receipt.checkedAt && <small>{new Date(receipt.checkedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}</small>}
            </div>
          ) : (
            <div className="packing-feedback" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
              {feedback}
              {check?.result === 'wrong_label' && <small>ใบที่สแกนเป็นของ {check.foundOrder} · ตรวจแล้วสแกนใบใหม่</small>}
            </div>
          )}
          {showScanner && (
            <form className="packing-form" onSubmit={scan}>
              <label htmlFor="packing-scan">{check.stage === 'label' ? 'บาร์โค้ดใบปะหน้า' : 'บาร์โค้ดสินค้า · 1 หน่วยต่อ 1 ครั้ง'}</label>
              <div className="packing-input-row">
                <input id="packing-scan" ref={scannerRef} autoComplete="off" maxLength={64} required spellCheck={false} disabled={busy} />
                <button type="submit" disabled={busy}>ตรวจรหัส</button>
              </div>
            </form>
          )}
          {order && (
            <>
              {live && order.observedAt && <p>ข้อมูล All Orders{order.intraday ? ' รอบระหว่างวัน' : ''} ณ {new Date(order.observedAt)
                .toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}</p>}
              {live && order.trialAt && !receipt && <p>บันทึกผลทดลองใบปะหน้าเมื่อ {new Date(order.trialAt)
                .toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}</p>}
              <header className="packing-progress">
                <h3>รายการสินค้า</h3>
                {quantity > 0 && <strong>{scanned} / {quantity} {live ? 'หน่วย' : 'กล่อง'}</strong>}
              </header>
              {quantity > 0 && <progress max={quantity} value={scanned} aria-label="จำนวนหน่วยที่ตรวจแล้ว" />}
              <ul className="packing-lines">
                {order.lines.map((line, index) => (
                  <li key={line.sku}>
                    <span><strong>{line.name}</strong><small>{line.sku}{line.variant ? ' · ' + line.variant : ''}</small></span>
                    <strong>{check.counts[index]} / {line.quantity} {line.unit}</strong>
                  </li>
                ))}
              </ul>
              {live && !quantity && order.sourceLines?.length > 0 && (
                <ul className="packing-lines">{order.sourceLines.map((line, index) => (
                  <li key={index}><span>{line.name}<small>{line.variant}</small></span><strong>{line.quantity} ตามออเดอร์</strong></li>
                ))}</ul>
              )}
              {check.stage === 'items' && !receipt && (
                <div className="packing-actions">
                  <button type="button" className="packing-quiet" disabled={busy} onClick={() => selectOrder(order)}>เริ่มตรวจใบนี้ใหม่</button>
                  {showTrial && <button type="button" className="packing-quiet" disabled={busy}
                    onClick={() => confirm('label_trial')}>บันทึกผลทดลองใบปะหน้า</button>}
                  {quantity > 0 && !order.checkedAt && <button type="button" disabled={busy || scanned !== quantity}
                    onClick={() => confirm('pack')}>ยืนยันว่าตรวจครบ</button>}
                </div>
              )}
              {!live && !receipt && (
                <details className="packing-codes">
                  <summary>รหัสสำหรับทดลองสแกน</summary>
                  <p>ใบปะหน้า <code>{order.shippingLabelCodes.join(' · ')}</code></p>
                  {order.lines.map(line => <p key={line.sku}>{line.name} <code>{line.barcode}</code></p>)}
                </details>
              )}
            </>
          )}
          {saveError && <div className="packing-feedback" data-tone="error" role="alert">{saveError}</div>}
        </section>
      </div>
    </main>
  );
}
