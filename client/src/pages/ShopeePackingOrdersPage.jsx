import { useEffect, useState } from 'react';
import ShopeePackingCheckPage from './ShopeePackingCheckPage.jsx';
import {
  getShopeePackingOrder, getShopeePackingOrders, refreshShopeePackingReferences,
  saveShopeePackingCheck, verifyShopeePackingLabel,
} from '../services/api.js';

export default function ShopeePackingOrdersPage({ canRefresh = false }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ page: 1, orderNumber: '' });
  const [response, setResponse] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState({ busy: false, message: '', error: false });

  useEffect(() => {
    const controller = new AbortController();
    setResponse(null);
    setError('');
    getShopeePackingOrders(filter, controller.signal).then(setResponse).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, [filter]);

  async function recordResult({ orderNumber, ...check }) {
    const receipt = await saveShopeePackingCheck(orderNumber, check);
    setResponse(current => current ? {
      ...current, orders: current.orders.map(order => order.orderNumber !== orderNumber ? order : {
        ...order, [check.kind === 'pack' ? 'checkedAt' : 'trialAt']: receipt.checkedAt,
      }),
    } : current);
    return receipt;
  }

  async function refreshLatestReport() {
    setRefresh({ busy: true, message: '', error: false });
    try {
      const result = await refreshShopeePackingReferences();
      setRefresh({ busy: false, message: `อัปเดตคิวจาก All Orders แล้ว · เพิ่มข้อมูล ${result.added} ออเดอร์`, error: false });
      setFilter(current => ({ ...current }));
    } catch (failure) {
      setRefresh({ busy: false, message: failure.message, error: true });
    }
  }

  return (
    <ShopeePackingCheckPage orders={response?.orders ?? []} openOrder={getShopeePackingOrder}
      verifyLabel={verifyShopeePackingLabel} recordResult={recordResult} queueControls={
        <>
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
          {canRefresh && <button type="button" className="packing-quiet" disabled={refresh.busy}
            onClick={refreshLatestReport}>{refresh.busy ? 'กำลังตรวจรายงาน' : 'โหลดเลขติดตามจากรายงานล่าสุด'}</button>}
          {refresh.message && <p role={refresh.error ? 'alert' : 'status'}>{refresh.message}</p>}
          {error && <p role="alert">{error}</p>}
          {!response && !error && <p role="status">กำลังโหลดคิวแพ็ก</p>}
          {response?.orders.length === 0 && <p>ไม่พบออเดอร์ในคิวแพ็ก</p>}
          {response && (filter.page > 1 || response.hasMore) &&
            <div className="packing-actions">
              <button type="button" disabled={filter.page === 1}
                onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>ก่อนหน้า</button>
              <button type="button" disabled={!response.hasMore}
                onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>ถัดไป</button>
            </div>}
        </>
      } />
  );
}
