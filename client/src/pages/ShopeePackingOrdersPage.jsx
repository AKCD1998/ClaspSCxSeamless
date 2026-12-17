import { useEffect, useState } from 'react';
import ShopeePackingCheckPage from './ShopeePackingCheckPage.jsx';
import {
  getShopeePackingChecks, getShopeePackingOrder, getShopeePackingOrders, refreshShopeePackingReferences,
  saveShopeePackingCheck, uploadShopeePackingSnapshot, verifyShopeePackingLabel,
} from '../services/api.js';

export default function ShopeePackingOrdersPage({ canRefresh = false }) {
  const [view, setView] = useState('queue');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ page: 1, orderNumber: '' });
  const [response, setResponse] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState({ busy: false, message: '', error: false });

  useEffect(() => {
    const controller = new AbortController();
    setResponse(null);
    setError('');
    const load = view === 'queue' ? getShopeePackingOrders : getShopeePackingChecks;
    load(filter, controller.signal).then(result => {
      if (!controller.signal.aborted) setResponse(result);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [filter, view]);

  async function recordResult({ orderNumber, ...check }) {
    const receipt = await saveShopeePackingCheck(orderNumber, check);
    setResponse(current => current?.orders ? {
      ...current, orders: current.orders.map(order => order.orderNumber !== orderNumber ? order : {
        ...order, [check.kind === 'pack' ? 'checkedAt' : 'trialAt']: receipt.checkedAt,
      }),
    } : current);
    return receipt;
  }

  async function refreshQueue(load, messageFor) {
    setRefresh({ busy: true, message: '', error: false });
    try {
      const result = await load();
      setRefresh({ busy: false, message: messageFor(result), error: false });
      setFilter(current => ({ ...current }));
    } catch (failure) {
      setRefresh({ busy: false, message: failure.message, error: true });
    }
  }

  function intradayMessage(result) {
    return result.duplicate ? 'ไฟล์รอบนี้อยู่ในคิวแพ็กแล้ว'
      : `บันทึก All Orders รอบระหว่างวันแล้ว · รอแพ็ก ${result.queued} ออเดอร์ · มีเลขติดตาม ${result.tracked} ออเดอร์`;
  }

  function submitIntraday(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    return refreshQueue(
      () => uploadShopeePackingSnapshot(fields.get('file'), fields.get('observedAt') + '+07:00'),
      intradayMessage,
    );
  }

  const controls = (
    <>
      <div className="packing-actions">
        <button type="button" className="packing-quiet" aria-pressed={view === 'queue'}
          onClick={() => { setView('queue'); setFilter({ ...filter, page: 1 }); }}>คิวแพ็ก</button>
        <button type="button" className="packing-quiet" aria-pressed={view === 'history'}
          onClick={() => { setView('history'); setFilter({ ...filter, page: 1 }); }}>ผลที่บันทึก</button>
      </div>
      <form className="packing-form" onSubmit={event => {
        event.preventDefault();
        setFilter({ page: 1, orderNumber: search.trim().toUpperCase() });
      }}>
        <label htmlFor="packing-search">หมายเลขคำสั่งซื้อ</label>
        <div className="packing-input-row">
          <input id="packing-search" value={search} onChange={event => setSearch(event.target.value)} maxLength={40} />
          <button type="submit">ค้นหา</button>
        </div>
      </form>
      {view === 'queue' && canRefresh && <button type="button" className="packing-quiet" disabled={refresh.busy}
        onClick={() => refreshQueue(refreshShopeePackingReferences,
          result => `อัปเดตคิวจาก All Orders แล้ว · เพิ่มข้อมูล ${result.added} ออเดอร์`)}>
        {refresh.busy ? 'กำลังตรวจรายงาน' : 'โหลดเลขติดตามจากรายงานล่าสุด'}
      </button>}
      {view === 'queue' && canRefresh && (
        <details className="packing-codes">
          <summary>เพิ่ม All Orders รอบระหว่างวัน</summary>
          <form className="packing-form" onSubmit={submitIntraday}>
            <label htmlFor="packing-file">ไฟล์ Order.all ต้นฉบับของ SC Drug Store</label>
            <input id="packing-file" name="file" type="file" accept=".zip,.xlsx" required disabled={refresh.busy}
              onChange={event => {
                const file = event.target.files[0];
                if (file) event.currentTarget.form.elements.observedAt.value =
                  new Date(file.lastModified + 7 * 3600_000).toISOString().slice(0, 19);
              }} />
            <label htmlFor="packing-observed">วันที่และเวลาออกรายงาน (เวลาไทย)</label>
            <input id="packing-observed" name="observedAt" type="datetime-local" step="1" required disabled={refresh.busy} />
            <button type="submit" disabled={refresh.busy}>อัปเดตคิวแพ็ก</button>
          </form>
        </details>
      )}
      {view === 'queue' && refresh.message && <p role={refresh.error ? 'alert' : 'status'}>{refresh.message}</p>}
      {error && <p role="alert">{error}</p>}
      {!response && !error && <p role="status">กำลังโหลดข้อมูล</p>}
      {response?.orders?.length === 0 && <p>ไม่พบออเดอร์ในคิวแพ็ก</p>}
      {response?.checks?.length === 0 && <p>ไม่พบผลตรวจที่บันทึกไว้</p>}
      {response && (filter.page > 1 || response.hasMore) &&
        <div className="packing-actions">
          <button type="button" disabled={filter.page === 1}
            onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>ก่อนหน้า</button>
          <button type="button" disabled={!response.hasMore}
            onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>ถัดไป</button>
        </div>}
    </>
  );

  return view === 'queue' ? (
    <ShopeePackingCheckPage orders={response?.orders ?? []} openOrder={getShopeePackingOrder}
      verifyLabel={verifyShopeePackingLabel} recordResult={recordResult} queueControls={controls} />
  ) : (
    <main className="packing-check shell shell-single-column">
      <header className="packing-title"><h1>ผลตรวจแพ็ก Shopee</h1><p>SC Drug Store</p></header>
      <div className="packing-grid">
        <aside className="panel packing-queue">{controls}</aside>
        <section className="panel packing-station" aria-label="ผลตรวจที่บันทึกไว้">
          {response?.checks?.map(check => (
            <details className="packing-codes" key={`${check.orderNumber}:${check.kind}`}>
              <summary>{check.orderNumber} · {check.kind === 'pack' ? 'ตรวจแพ็กครบแล้ว' : 'ทดลองใบปะหน้า'}</summary>
              <p>{new Date(check.checkedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} · {check.checkedBy}
                {check.intraday && ' · All Orders รอบระหว่างวัน'}</p>
              {check.kind === 'pack' && <ul className="packing-lines">{check.lines.map(line => (
                <li key={`${line.sku}:${line.unit}`}><strong>{line.sku}</strong><span>{line.count} {line.unit}</span></li>
              ))}</ul>}
            </details>
          ))}
        </section>
      </div>
    </main>
  );
}
