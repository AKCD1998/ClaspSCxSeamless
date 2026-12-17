import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchShopeeClaimReviewExcel, getShopeeClaim, getShopeeClaims, saveShopeeClaim, searchShopeeClaimsByCustomerName, updateShopeeClaimDetails } from '../services/api.js';
import ClaimProductPicker from '../components/ClaimProductPicker.jsx';
import ClaimOrderProducts, { orderLineLabel } from '../components/ClaimOrderProducts.jsx';
import ClaimReviewFields, { ClaimReviewSummary } from '../components/ClaimReviewFields.jsx';
import { getClaimItems } from '../components/shopeeClaimItems.js';
import { matchesShopeeClaimSearch } from './shopeeClaimSearch.js';
import './shopeeClaims.css';

const statuses = ['เปิดเคส', 'เช็กก่อนคีย์', 'รอตรวจการคีย์', 'รอลูกค้าตอบ', 'รอรับคืน', 'กำลังดำเนินการ', 'ปิดแล้ว'];
const kinds = ['ส่งผิดขนาด', 'ส่งผิดสินค้า', 'ส่งผิดรุ่น', 'ส่งเกิน', 'ส่งขาด', 'รับคืน', 'ตรวจสอบ SKU / จำนวน', 'อื่น ๆ'];
const wrongItemKinds = new Set(['ส่งผิดขนาด', 'ส่งผิดสินค้า', 'ส่งผิดรุ่น']);
const dayFormat = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' });
const isoFormat = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Bangkok' });
const bahtFormat = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formLabels = {
  new: { title: 'เปิดเคสใหม่', submit: 'บันทึกเคสใหม่', success: 'เปิดเคส' },
  event: { title: 'บันทึกการจัดการ', submit: 'บันทึกการจัดการ', success: 'บันทึกการจัดการ' },
  edit: { title: 'แก้ไขเคส', submit: 'บันทึกการแก้ไข', success: 'แก้ไขเคส' },
};

function showDay(day) {
  return day ? dayFormat.format(new Date(day + 'T12:00:00+07:00')) : 'ไม่ระบุวันที่';
}

function showCost(cents) {
  return cents == null ? 'ยังไม่บันทึก' : `${bahtFormat.format(cents / 100)} บาท`;
}

function Badge({ status }) {
  const tone = status === 'ปิดแล้ว' ? 'closed' : /รอ|เช็ก/.test(status) ? 'waiting' : 'open';
  return <span className="claims-badge" data-tone={tone}>{status}</span>;
}

function SelectOptions({ values }) {
  return values.map((value) => <option key={value}>{value}</option>);
}

const emptyProduct = { name: '' };

function snapshot(product) {
  if (!product?.name?.trim()) return null;
  const { name, companyCode = '', barcode = '', packaging = '', orderLine, affectedQuantity } = product;
  const item = { name: name.trim(), companyCode, barcode, packaging: packaging.trim() };
  if (orderLine) {
    item.orderLine = orderLine;
    if (affectedQuantity != null && affectedQuantity !== '') item.affectedQuantity = Number(affectedQuantity);
  }
  return item;
}

function snapshotItems(items, showSent) {
  return items.map(({ orderedItem, sentItem }) => ({
    orderedItem: snapshot(orderedItem),
    sentItem: showSent ? snapshot(sentItem) : null,
  }));
}

function claimProductTitle(item) {
  const items = getClaimItems(item);
  const firstProduct = items[0].orderedItem.name;
  return items.length === 1 ? firstProduct : `${firstProduct} + อีก ${items.length - 1} รายการ`;
}

function ClaimForm({ mode, item, onClose, onSaved }) {
  const dialog = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('');
  const [preparedReview, setPreparedReview] = useState(null);
  const editing = mode === 'edit';
  const addingEvent = mode === 'event';
  const initialCustomer = editing ? item.customerName || '' : '';
  const initialItems = editing ? getClaimItems(item) : [{ orderedItem: emptyProduct, sentItem: null }];
  const [customerName, setCustomerName] = useState(initialCustomer);
  const [orderRef, setOrderRef] = useState('');
  const [items, setItems] = useState(() => initialItems.map((row, key) => ({ ...row, key })));
  const nextItemKey = useRef(initialItems.length);
  const orderNumber = orderRef.trim().toUpperCase();
  const selectedOrderLines = new Set(items.map(({ orderedItem }) => orderedItem.orderLine?.index));
  const showSent = editing || wrongItemKinds.has(kind);
  const claimItems = snapshotItems(items, showSent);
  const changes = {};
  if (editing) {
    if (customerName.trim() !== initialCustomer) changes.customerName = customerName.trim();
    if (JSON.stringify(claimItems) !== JSON.stringify(snapshotItems(initialItems, true))) changes.claimItems = claimItems;
  }
  const canSave = !saving && (!editing || Object.keys(changes).length > 0);

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  function addProduct() {
    const key = nextItemKey.current++;
    setItems((current) => [...current, { key, orderedItem: emptyProduct, sentItem: null }]);
  }

  function changeOrderRef(value) {
    setOrderRef(value);
    if (value.trim().toUpperCase() === orderNumber || !items.some(({ orderedItem }) => orderedItem.orderLine)) return;
    const key = nextItemKey.current++;
    setItems((current) => {
      const manualItems = current.filter(({ orderedItem }) => !orderedItem.orderLine);
      return manualItems.length ? manualItems : [{ key, orderedItem: emptyProduct, sentItem: null }];
    });
  }

  function removeProduct(key) {
    const emptyKey = nextItemKey.current++;
    setItems((current) => {
      const rest = current.filter((row) => row.key !== key);
      return rest.length ? rest : [{ key: emptyKey, orderedItem: emptyProduct, sentItem: null }];
    });
  }

  function toggleOrderProduct(product) {
    const existing = items.find(({ orderedItem }) => orderedItem.orderLine?.index === product.orderLine.index);
    if (existing) return removeProduct(existing.key);
    const key = nextItemKey.current++;
    setItems((current) => {
      if (current.length === 1 && !current[0].orderedItem.name.trim() && !current[0].sentItem?.name?.trim()) {
        return [{ key, orderedItem: product, sentItem: null }];
      }
      return [...current, { key, orderedItem: product, sentItem: null }];
    });
  }

  function updateProduct(key, field, product) {
    setItems((current) => current.map((row) => row.key === key ? { ...row, [field]: product } : row));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canSave) return;
    if (!addingEvent && claimItems.some(({ orderedItem }) => !orderedItem)) {
      setError('กรุณาระบุสินค้าที่ลูกค้าสั่งทุกรายการ');
      return;
    }
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (addingEvent && values['review-mode']) {
      if (!preparedReview) {
        setError('ตรวจผลและยืนยันหลักฐานก่อนบันทึกสำหรับ Excel');
        return;
      }
      values.review = preparedReview;
    }
    for (const key of Object.keys(values)) {
      if (key.startsWith('review-')) delete values[key];
    }
    if (mode === 'new') values.claimItems = claimItems;
    setError('');
    setSaving(true);
    try {
      const saved = editing
        ? await updateShopeeClaimDetails(item.id, changes)
        : await saveShopeeClaim(values, item?.id);
      onSaved(saved, mode);
    } catch (err) {
      setError([400, 404, 409].includes(err.status) ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง');
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} className={addingEvent ? 'claims-dialog claims-event-dialog' : 'claims-dialog'} aria-labelledby="claim-form-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <form onSubmit={handleSubmit}>
        <header>
          <h2 id="claim-form-title">{formLabels[mode].title}</h2>
          {item && <p>{item.id} · {claimProductTitle(item)}</p>}
        </header>
        <fieldset disabled={saving}>
          {!editing && <label>{addingEvent ? 'วันที่ดำเนินการ' : 'วันที่เคลม'}
            <input type="date" name="date" defaultValue={isoFormat.format(new Date())} required />
          </label>}
          {addingEvent ? (
            <>
              <label>เวลา (ถ้าทราบ)<input type="time" name="time" /></label>
              <label className="claims-span">เหตุการณ์<input name="title" list="claims-suggestions" maxLength={160} required /></label>
              <datalist id="claims-suggestions"><SelectOptions values={['ลูกค้าตอบแล้ว', 'รับสินค้าคืน', 'ยืนยันยอดส่งจริง', 'คีย์บิลแล้ว']} /></datalist>
              <label className="claims-span">สิ่งที่ทำหรือผลที่ได้<textarea name="result" rows={2} maxLength={3000} required /></label>
              <label className="claims-span">สถานะใหม่<select name="status"><option value="">คงเดิม · {item.status}</option><SelectOptions values={statuses} /></select></label>
              <label className="claims-span">งานถัดไป<textarea name="task" rows={2} maxLength={500} placeholder="เว้นว่างเพื่อคงงานเดิม" /></label>
              <ClaimReviewFields claim={item} onPrepared={setPreparedReview} />
            </>
          ) : (
            <>
              {!editing && <label>ประเภทปัญหา<select name="kind" value={kind} onChange={(event) => setKind(event.target.value)} required><option value="">เลือกประเภท</option><SelectOptions values={kinds} /></select></label>}
              <label className={editing ? 'claims-span' : undefined}>ชื่อลูกค้า (ถ้ามี)
                <input name="customerName" maxLength={160} autoComplete="off" value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
              </label>
              {!editing && <>
                <label>เลขออเดอร์ (ถ้ามี)
                  <input name="orderRef" maxLength={80} autoComplete="off" value={orderRef}
                    onChange={(event) => changeOrderRef(event.target.value)} />
                </label>
                <ClaimOrderProducts key={orderNumber} orderRef={orderNumber} selected={selectedOrderLines} onToggle={toggleOrderProduct} />
              </>}
              <div className="claims-span claims-item-list">
                {items.map(({ key, orderedItem, sentItem }, index) => (
                  <div key={key} role="group" aria-label={`สินค้าที่เคลม รายการที่ ${index + 1}`} className="claims-product-fields" data-paired={showSent}>
                    {(items.length > 1 || orderedItem.orderLine) && <div className="claims-heading claims-span">
                      <span>รายการที่ {index + 1}</span>
                      <button type="button" className="claims-quiet claims-copy-product" aria-label={`ลบสินค้ารายการที่ ${index + 1}`}
                        onClick={() => removeProduct(key)}>ลบสินค้า</button>
                    </div>}
                    {orderedItem.orderLine
                      ? <div className="claims-selected-product">
                          <dl className="claims-product-summary">
                            <ProductSnapshot label="สินค้าที่ลูกค้าสั่ง" product={orderedItem} showAffected={false} />
                          </dl>
                          <label>จำนวนที่เคลม
                            <input type="number" inputMode="numeric" min="1" max={Number.MAX_SAFE_INTEGER} step="1"
                              required={!editing || initialItems[key]?.orderedItem.affectedQuantity != null}
                              value={orderedItem.affectedQuantity ?? ''}
                              onChange={(event) => updateProduct(key, 'orderedItem', {
                                ...orderedItem, affectedQuantity: event.target.value,
                              })} />
                          </label>
                        </div>
                      : <ClaimProductPicker label="สินค้าที่ลูกค้าสั่ง" value={orderedItem}
                          onChange={(product) => updateProduct(key, 'orderedItem', product)} required />}
                    {showSent && <div className="claims-sent-fields">
                      <ClaimProductPicker label="สินค้าที่ส่งจริง (ถ้าทราบ)" value={sentItem || emptyProduct}
                        onChange={(product) => updateProduct(key, 'sentItem', product)} />
                      {orderedItem.companyCode && !sentItem?.name &&
                        <button type="button" className="claims-quiet claims-copy-product"
                          onClick={() => updateProduct(key, 'sentItem', { ...orderedItem, packaging: '' })}>
                          ใช้สินค้าเดิม เลือกแพ็กใหม่
                        </button>}
                    </div>}
                  </div>
                ))}
                <button type="button" className="claims-quiet claims-copy-product" onClick={addProduct}>+ เพิ่มสินค้าในเคส</button>
              </div>
              {!editing && <>
                <label className="claims-span">สิ่งที่เกิดขึ้น<textarea name="summary" rows={2} maxLength={3000} required /></label>
                <label className="claims-span">สถานะ<select name="status"><SelectOptions values={statuses} /></select></label>
                <label className="claims-span">งานถัดไป<input name="task" maxLength={500} required /></label>
              </>}
            </>
          )}
          {!editing && <label className="claims-span">{addingEvent ? 'ค่าใช้จ่ายเพิ่มครั้งนี้ (บาท)' : 'ค่าใช้จ่ายในการจัดการ (บาท)'}
            <input name="costBaht" type="number" inputMode="decimal" min="0" max="9999999.99" step="0.01"
              aria-describedby="claim-cost-hint" />
            <small id="claim-cost-hint">
              {addingEvent ? 'ใส่เฉพาะค่าใช้จ่ายที่เพิ่มในครั้งนี้ เช่น ค่าส่งชดเชย' : 'เช่น ค่าส่งชดเชยหรือค่ารับคืน'} · เว้นว่างถ้ายังไม่ทราบ ใส่ 0 ถ้าไม่มีค่าใช้จ่าย
            </small>
          </label>}
        </fieldset>
        {error && <p role="alert" className="claims-error">{error}</p>}
        <footer>
          <button type="button" className="claims-quiet pressable" disabled={saving} onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="claims-primary pressable" disabled={!canSave}>
            {saving ? 'กำลังบันทึก…' : formLabels[mode].submit}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

function ProductSnapshot({ label, product, showAffected = true }) {
  const facts = [
    product.orderLine && orderLineLabel(product.orderLine),
    showAffected && product.orderLine && `จำนวนที่เคลม ${product.affectedQuantity ?? 'ยังไม่ระบุ'}`,
    product.companyCode, product.barcode, product.packaging,
  ].filter(Boolean);
  return <div><dt>{label}</dt><dd>{product.name}{facts.length > 0 && <small>{facts.join(' · ')}</small>}</dd></div>;
}

function SavedClaimReview({ claimId, event }) {
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  async function download() {
    setError('');
    setDownloading(true);
    try {
      const blob = await fetchShopeeClaimReviewExcel(claimId, event.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${claimId}-review-${event.id}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch (err) { setError(err.message); }
    finally { setDownloading(false); }
  }

  return <div className="claims-review-export">
    <ClaimReviewSummary review={event.review} />
    {event.review.rows.length > 0 && <button type="button" className="claims-quiet pressable" onClick={download} disabled={downloading}>
      {downloading ? 'กำลังเตรียม Excel…' : 'ดาวน์โหลด Excel 3 คอลัมน์'}
    </button>}
    {error && <p role="alert" className="claims-error">{error}</p>}
  </div>;
}

export function ClaimDetail({ claim, onAdd, onEdit }) {
  const items = getClaimItems(claim);
  return (
    <>
      <article className="claims-card">
        <div className="claims-heading">
          <div className="claims-meta"><b>{claim.id}</b><span>{claim.kind}</span><span>วันที่เคลม {showDay(claim.date)}</span></div>
          <button type="button" className="claims-quiet pressable" onClick={onEdit}>แก้ไขเคส</button>
        </div>
        <h2>{claimProductTitle(claim)}</h2>
        {claim.customerName && <p className="claims-order">ลูกค้า {claim.customerName}</p>}
        {claim.orderRef && <p className="claims-order">เลขออเดอร์ {claim.orderRef}</p>}
        {items.map(({ orderedItem, sentItem }, index) => (
          (items.length > 1 || orderedItem.orderLine || orderedItem.companyCode || orderedItem.barcode || orderedItem.packaging || sentItem) &&
            <dl key={index} className="claims-product-summary">
              <ProductSnapshot label={items.length > 1 ? `สินค้าที่ลูกค้าสั่ง · รายการที่ ${index + 1}` : 'สินค้าที่ลูกค้าสั่ง'} product={orderedItem} />
              {sentItem && <ProductSnapshot label="สินค้าที่ส่งจริง" product={sentItem} />}
            </dl>
        ))}
        <div className="claims-next"><small>งานถัดไป</small><h3>{claim.task}</h3></div>
        <div className="claims-meta"><span>สถานะปัจจุบัน</span><Badge status={claim.status} /></div>
        <p className="claims-cost"><span>ค่าใช้จ่ายรวมของเคส</span> <strong>{showCost(claim.handlingCostCents)}</strong></p>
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
              {event.handlingCostCents != null && <p className="claims-event-cost">ค่าใช้จ่ายครั้งนี้ {showCost(event.handlingCostCents)}</p>}
              {event.status && <Badge status={event.status} />}
              {event.task && <p className="claims-event-task"><strong>งานถัดไป ณ ตอนนั้น</strong> · {event.task}</p>}
              {event.review && <SavedClaimReview claimId={claim.id} event={event} />}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

export default function ShopeeClaimsPage({ backLink = { to: '/shopee/inbox', label: 'รายงานอีเมล์จาก Shopee' } }) {
  const [params, setParams] = useSearchParams();
  const [cases, setCases] = useState(null);
  const [claim, setClaim] = useState(null);
  const [form, setForm] = useState(null);
  const [query, setQuery] = useState('');
  const [customerLookup, setCustomerLookup] = useState(null);
  const [status, setStatus] = useState('');
  const [version, setVersion] = useState(0);
  const [listError, setListError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [message, setMessage] = useState('');
  const detailContainer = useRef(null);

  const search = query.trim().toLocaleLowerCase('th');
  const nameQuery = search.length <= 160 ? search : '';
  const nameResult = nameQuery && customerLookup?.query === nameQuery ? customerLookup : null;
  const searchingName = nameQuery && !nameResult;
  const matchesFilters = (item) => (!status || item.status === status)
    && matchesShopeeClaimSearch(item, search, nameResult?.ids);
  const visible = (cases || []).filter(matchesFilters);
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
    if (!nameQuery) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await searchShopeeClaimsByCustomerName(nameQuery, controller.signal);
        if (!controller.signal.aborted) setCustomerLookup({ query: nameQuery, ids: new Set(data.caseIds) });
      } catch {
        if (!controller.signal.aborted) setCustomerLookup({ query: nameQuery, failed: true });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [nameQuery, version]);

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

  function openForm(mode, item) {
    setMessage('');
    setForm({ mode, item });
  }

  function handleSaved(saved, mode) {
    setCases((items) => [saved, ...(items || []).filter((item) => item.id !== saved.id)]);
    setForm(null);
    if (mode !== 'edit' || !matchesFilters(saved)) {
      setQuery('');
      setStatus('');
    }
    setParams({ case: saved.id }, { replace: true });
    setVersion((value) => value + 1);
    setMessage(`${formLabels[mode].success} ${saved.id} แล้ว`);
  }

  function choose(id) {
    setParams({ case: id }, { replace: true });
    if (window.matchMedia('(max-width: 780px)').matches) {
      detailContainer.current.focus({ preventScroll: true });
      detailContainer.current.scrollIntoView({ block: 'start' });
    }
  }

  const open = cases?.filter((item) => item.status !== 'ปิดแล้ว').length;
  const recordedCosts = visible.filter((item) => item.handlingCostCents != null);
  const visibleCost = recordedCosts.length ? recordedCosts.reduce((sum, item) => sum + item.handlingCostCents, 0) : null;
  const retry = () => setVersion((value) => value + 1);
  return (
    <main className="shell shell-single-column claims-page">
      <header className="claims-heading claims-page-heading">
        <div><Link className="action-card claims-back" to={backLink.to}><span className="action-card-arrow" aria-hidden="true">←</span>{backLink.label}</Link><h1>ศูนย์เคลม</h1>
          {cases && <p>{cases.length} เคสทั้งหมด · เปิดอยู่ {open} · ปิดแล้ว {cases.length - open}</p>}</div>
        <button type="button" className="claims-primary pressable" onClick={() => openForm('new')}>+ เปิดเคสใหม่</button>
      </header>
      <p role="status" className="claims-feedback">{message}</p>
      {listError && <p role="alert" className="claims-error">{listError} <button className="claims-quiet" onClick={retry}>ลองอีกครั้ง</button></p>}
      <div className="claims-grid">
        <section className="claims-card claims-queue" aria-label="รายการเคส">
          <h2>รายการเคส <small>{visible.length}</small></h2>
          <div className="claims-filters">
            <input type="search" aria-label="ค้นหาเคส" placeholder="รหัสเคส ชื่อลูกค้า สินค้า IC บาร์โค้ด หรือออเดอร์" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="กรองตามสถานะ" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">ทุกสถานะ</option><SelectOptions values={statuses} />
            </select>
          </div>
          {nameResult?.failed && <p role="status" className="claims-error">
            ค้นหาชื่อลูกค้าไม่สำเร็จ <button className="claims-quiet" onClick={retry}>ลองอีกครั้ง</button>
          </p>}
          {visible.length > 0 && <p className="claims-cost-overview">
            ค่าใช้จ่ายรวมในรายการนี้ <strong>{showCost(visibleCost)}</strong>
            {recordedCosts.length > 0 && <small>บันทึกแล้ว {recordedCosts.length}/{visible.length} เคส</small>}
          </p>}
          <div className="claims-list">
            {!cases && !listError && <p>กำลังโหลดเคส…</p>}
            {cases && !visible.length && !nameResult?.failed && <p>{
              searchingName ? 'กำลังค้นหาชื่อลูกค้า…' : query || status ? 'ไม่พบเคสที่ตรงกับตัวกรอง' : 'ยังไม่มีเคส'
            }</p>}
            {visible.map((item) => (
              <button key={item.id} type="button" className="claims-list-item" aria-current={item.id === active} onClick={() => choose(item.id)}>
                <span className="claims-heading"><b>{item.id}</b><Badge status={item.status} /></span>
                <strong>{claimProductTitle(item)}</strong>
                <span>{item.kind}{item.orderRef ? ` · ${item.orderRef}` : ''}</span>
                <span className="claims-teaser">→ {item.task}</span>
              </button>
            ))}
          </div>
        </section>
        <div className="claims-detail" ref={detailContainer} tabIndex={-1}>
          {active && detailError ? <p className="claims-card" role="alert">{detailError} <button className="claims-quiet" onClick={retry}>ลองอีกครั้ง</button></p>
            : active && claim?.id === active ? <ClaimDetail claim={claim} onAdd={() => openForm('event', claim)} onEdit={() => openForm('edit', claim)} />
              : <p className="claims-card">{active ? 'กำลังโหลดรายละเอียด…' : 'เลือกเคสเพื่อดูรายละเอียด'}</p>}
        </div>
      </div>
      {(form || shortcut) && <ClaimForm mode={form?.mode || 'new'} item={form?.item} onClose={closeForm} onSaved={handleSaved} />}
    </main>
  );
}
