import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getShopeeClaim, getShopeeClaims, saveShopeeClaim } from '../services/api.js';
import './shopeeClaims.css';

const statuses = ['เปิดเคส', 'เช็กก่อนคีย์', 'รอตรวจการคีย์', 'รอลูกค้าตอบ', 'รอรับคืน', 'กำลังดำเนินการ', 'ปิดแล้ว'];
const kinds = ['ส่งผิดขนาด', 'ส่งผิดสินค้า', 'ส่งผิดรุ่น', 'ส่งเกิน', 'ส่งขาด', 'รับคืน', 'ตรวจสอบ SKU / จำนวน', 'อื่น ๆ'];
const dayFormat = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' });
const isoFormat = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Bangkok' });

function showDay(day) {
  return day ? dayFormat.format(new Date(day + 'T12:00:00+07:00')) : 'ไม่ระบุวันที่';
}

function Badge({ status }) {
  const tone = status === 'ปิดแล้ว' ? 'closed' : /รอ|เช็ก/.test(status) ? 'waiting' : 'open';
  return <span className="claims-badge" data-tone={tone}>{status}</span>;
}

function SelectOptions({ values }) {
  return values.map((value) => <option key={value}>{value}</option>);
}

function ClaimForm({ item, onClose, onSaved }) {
  const dialog = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setSaving(true);
    try {
      onSaved(await saveShopeeClaim(values, item?.id), Boolean(item));
    } catch (err) {
      setError(err.status === 400 ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง');
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className="claims-dialog" aria-labelledby="claim-form-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={handleSubmit}>
        <header>
          <h2 id="claim-form-title">{item ? 'บันทึกการจัดการ' : 'เปิดเคสใหม่'}</h2>
          {item && <p>{item.id} · {item.product}</p>}
        </header>
        <fieldset disabled={saving}>
          <label>{item ? 'วันที่ดำเนินการ' : 'วันที่เคลม'}
            <input type="date" name="date" defaultValue={isoFormat.format(new Date())} required />
          </label>
          {item ? (
            <>
              <label>เวลา (ถ้าทราบ)<input type="time" name="time" /></label>
              <label className="claims-span">เหตุการณ์<input name="title" list="claims-suggestions" maxLength={160} required /></label>
              <datalist id="claims-suggestions"><SelectOptions values={['ลูกค้าตอบแล้ว', 'รับสินค้าคืน', 'ยืนยันยอดส่งจริง', 'คีย์บิลแล้ว']} /></datalist>
              <label className="claims-span">สิ่งที่ทำหรือผลที่ได้<textarea name="result" rows={2} maxLength={3000} required /></label>
              <label className="claims-span">สถานะใหม่<select name="status"><option value="">คงเดิม · {item.status}</option><SelectOptions values={statuses} /></select></label>
              <label className="claims-span">งานถัดไป<textarea name="task" rows={2} maxLength={500} placeholder="เว้นว่างเพื่อคงงานเดิม" /></label>
            </>
          ) : (
            <>
              <label>ประเภทปัญหา<select name="kind" required><option value="">เลือกประเภท</option><SelectOptions values={kinds} /></select></label>
              <label>สินค้า<input name="product" maxLength={160} required /></label>
              <label>เลขออเดอร์ (ถ้ามี)<input name="orderRef" maxLength={80} /></label>
              <label className="claims-span">สิ่งที่เกิดขึ้น<textarea name="summary" rows={2} maxLength={3000} required /></label>
              <label className="claims-span">สถานะ<select name="status"><SelectOptions values={statuses} /></select></label>
              <label className="claims-span">งานถัดไป<input name="task" maxLength={500} required /></label>
            </>
          )}
        </fieldset>
        {error && <p role="alert" className="claims-error">{error}</p>}
        <footer>
          <button type="button" className="claims-quiet pressable" disabled={saving} onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="claims-primary pressable" disabled={saving}>
            {saving ? 'กำลังบันทึก…' : item ? 'บันทึกการจัดการ' : 'บันทึกเคสใหม่'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function ClaimDetail({ claim, onAdd }) {
  return (
    <>
      <article className="claims-card">
        <div className="claims-meta"><b>{claim.id}</b><span>{claim.kind}</span><span>วันที่เคลม {showDay(claim.date)}</span></div>
        <h2>{claim.product}</h2>
        {claim.orderRef && <p className="claims-order">เลขออเดอร์ {claim.orderRef}</p>}
        <div className="claims-next"><small>งานถัดไป</small><h3>{claim.task}</h3></div>
        <div className="claims-meta"><span>สถานะปัจจุบัน</span><Badge status={claim.status} /></div>
        <p className="claims-summary">{claim.summary}</p>
        {claim.notes.length > 0 && (
          <details className="claims-notes">
            <summary className="action-card action-card--compact">ดูรายละเอียดต้นฉบับ</summary>
            {claim.notes.map((note) => (
              <section key={note.source}>
                <b>{note.source}</b>
                <dl>{note.fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
              </section>
            ))}
          </details>
        )}
      </article>
      <section className="claims-card">
        <div className="claims-heading">
          <h2>ประวัติการจัดการ <small>{claim.events.length}</small></h2>
          <button type="button" className="claims-quiet pressable" onClick={onAdd}>+ บันทึกการจัดการ</button>
        </div>
        <ol className="claims-timeline">
          {claim.events.map((event) => (
            <li key={event.id}>
              <div className="claims-meta">{showDay(event.date)}{event.time ? ` · ${event.time} น.` : ''}{event.actor ? ` · ${event.actor}` : ''}</div>
              <h3>{event.title}</h3>
              <p>{event.result}</p>
              {event.status && <Badge status={event.status} />}
              {event.task && <p className="claims-event-task"><strong>งานถัดไป ณ ตอนนั้น</strong> · {event.task}</p>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

export default function ShopeeClaimsPage() {
  const [params, setParams] = useSearchParams();
  const [cases, setCases] = useState(null);
  const [claim, setClaim] = useState(null);
  const [form, setForm] = useState(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [version, setVersion] = useState(0);
  const [listError, setListError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [message, setMessage] = useState('');
  const detailContainer = useRef(null);

  const search = query.trim().toLocaleLowerCase('th');
  const visible = (cases || []).filter((item) =>
    (!status || item.status === status)
    && [item.id, item.product, item.orderRef, item.kind, item.summary].some((value) => value.toLocaleLowerCase('th').includes(search)));
  const active = visible.find((item) => item.id === params.get('case'))?.id || visible[0]?.id;
  const shortcut = params.get('new') === '1';

  useEffect(() => {
    const controller = new AbortController();
    setListError('');
    getShopeeClaims(controller.signal).then((data) => setCases(data.cases)).catch((err) => {
      if (err.name !== 'AbortError') setListError('โหลดทะเบียนเคสไม่สำเร็จ');
    });
    return () => controller.abort();
  }, [version]);

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    setDetailError('');
    getShopeeClaim(active, controller.signal).then(setClaim).catch((err) => {
      if (err.name !== 'AbortError') setDetailError('โหลดรายละเอียดเคสไม่สำเร็จ');
    });
    return () => controller.abort();
  }, [active, version]);

  function closeForm() {
    setForm(null);
    if (shortcut) {
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }

  function handleSaved(saved, update) {
    setCases((items) => [saved, ...(items || []).filter((item) => item.id !== saved.id)]);
    setForm(null);
    setQuery('');
    setStatus('');
    setParams({ case: saved.id }, { replace: true });
    setVersion((value) => value + 1);
    setMessage(update ? `บันทึกการจัดการ ${saved.id} แล้ว` : `เปิดเคส ${saved.id} แล้ว`);
  }

  function choose(id) {
    setParams({ case: id }, { replace: true });
    if (window.matchMedia('(max-width: 780px)').matches) {
      detailContainer.current.focus({ preventScroll: true });
      detailContainer.current.scrollIntoView({ block: 'start' });
    }
  }

  const open = cases?.filter((item) => item.status !== 'ปิดแล้ว').length;
  const retry = () => setVersion((value) => value + 1);
  return (
    <main className="shell shell-single-column claims-page">
      <header className="claims-heading claims-page-heading">
        <div><Link className="action-card claims-back" to="/shopee/inbox"><span className="action-card-arrow" aria-hidden="true">←</span>รายงานอีเมล์จาก Shopee</Link><h1>ศูนย์เคลม</h1>
          {cases && <p>{cases.length} เคสทั้งหมด · เปิดอยู่ {open} · ปิดแล้ว {cases.length - open}</p>}</div>
        <button type="button" className="claims-primary pressable" onClick={() => { setMessage(''); setForm('new'); }}>+ เปิดเคสใหม่</button>
      </header>
      <p role="status" className="claims-feedback">{message}</p>
      {listError && <p role="alert" className="claims-error">{listError} <button className="claims-quiet" onClick={retry}>ลองอีกครั้ง</button></p>}
      <div className="claims-grid">
        <section className="claims-card claims-queue" aria-label="รายการเคส">
          <h2>รายการเคส <small>{visible.length}</small></h2>
          <div className="claims-filters">
            <input type="search" aria-label="ค้นหาเคส" placeholder="ค้นหารหัสเคส สินค้า หรือออเดอร์" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="กรองตามสถานะ" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">ทุกสถานะ</option><SelectOptions values={statuses} />
            </select>
          </div>
          <div className="claims-list">
            {!cases && !listError && <p>กำลังโหลดเคส…</p>}
            {cases && !visible.length && <p>{query || status ? 'ไม่พบเคสที่ตรงกับตัวกรอง' : 'ยังไม่มีเคส'}</p>}
            {visible.map((item) => (
              <button key={item.id} type="button" className="claims-list-item" aria-current={item.id === active} onClick={() => choose(item.id)}>
                <span className="claims-heading"><b>{item.id}</b><Badge status={item.status} /></span>
                <strong>{item.product}</strong>
                <span>{item.kind}{item.orderRef ? ` · ${item.orderRef}` : ''}</span>
                <span className="claims-teaser">→ {item.task}</span>
              </button>
            ))}
          </div>
        </section>
        <div className="claims-detail" ref={detailContainer} tabIndex={-1}>
          {active && detailError ? <p className="claims-card" role="alert">{detailError} <button className="claims-quiet" onClick={retry}>ลองอีกครั้ง</button></p>
            : active && claim?.id === active ? <ClaimDetail claim={claim} onAdd={() => { setMessage(''); setForm(claim); }} />
              : <p className="claims-card">{active ? 'กำลังโหลดรายละเอียด…' : 'เลือกเคสเพื่อดูรายละเอียด'}</p>}
        </div>
      </div>
      {(form || shortcut) && <ClaimForm item={form === 'new' ? null : form} onClose={closeForm} onSaved={handleSaved} />}
    </main>
  );
}
