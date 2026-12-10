import { useCallback, useEffect, useMemo, useState } from 'react';
import { getShopeeDocumentSyncStatus } from '../services/api.js';
import ShopeeDocumentBatchDialog from './ShopeeDocumentBatchDialog.jsx';
import { collectDocumentRange, documentRangeBounds, rangeIncludes } from './shopeeDocumentRange.js';
import { useShopeeDocumentRange } from './useShopeeDocumentRange.js';

const SHOP_OPTIONS = [
  ['all', 'ทุกร้าน'],
  ['sc-drug-store', 'SC Drug Store'],
  ['dr-morepen', 'DR.Morepen'],
];

const GROUP_OPTIONS = [
  ['all', 'เอกสารทั้งหมด'],
  ['daily', 'รายงานรายวัน/ย้อนหลัง'],
  ['weekly', 'เอกสารรอบการเงินรายสัปดาห์'],
];

const STATUS_META = {
  ingested: { icon: '✅', label: 'ดาวน์โหลดและนำเข้าแล้ว' },
  no_file: { icon: '○', label: 'ตรวจแล้ว: Shopee ไม่มีเอกสารวันที่นี้' },
  not_ready: { icon: '⏳', label: 'ตรวจแล้ว: Shopee มีรายการ แต่เอกสารยังไม่พร้อมดาวน์โหลด' },
  missing: { icon: '❌', label: 'ยังไม่มีข้อมูลในเว็บ' },
  waiting: { icon: '🕘', label: 'รอรอบดาวน์โหลดตามเวลาของร้าน' },
  processing: { icon: '🔄', label: 'อยู่ในรอบดาวน์โหลดหรือนำเข้า' },
  not_due: { icon: '💤', label: 'ยังไม่ถึงรอบที่ Shopee ออกรายงาน' },
  unavailable: { icon: '⚪', label: 'Shopee ยังไม่เปิดให้ดาวน์โหลด' },
};
const OUTSIDE_WINDOW_META = { icon: '◷', label: 'ตรวจแล้ว: Shopee ไม่เปิดให้เลือกวันที่นี้ (นอกช่วงย้อนหลัง)' };
const DOWNLOADED_META = { icon: '⬇', label: 'ดาวน์โหลดแล้ว · รอนำเข้า' };
export function cellMeta(cell) {
  if (cell.evidence?.resultStatus === 'downloaded') return DOWNLOADED_META;
  return cell.status === 'unavailable' && cell.evidence?.reasonCode === 'SHOPEE_ETAX_DATE_OUTSIDE_AVAILABLE_WINDOW'
    ? OUTSIDE_WINDOW_META : STATUS_META[cell.status] || STATUS_META.missing;
}

export function formatDate(value, options = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value || '')) return '-';
  const date = new Date(`${value}T00:00:00.000Z`);
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: options.long ? 'short' : 'numeric',
    ...(options.year ? { year: 'numeric' } : {}),
    timeZone: 'Asia/Bangkok',
  }).format(date);
}

export function formatTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(date);
}

function rowStatusLabel(row) {
  if (row.status === 'complete') return row.outsideWindowCount
    ? `ตรวจครบ · นอกช่วงย้อนหลัง ${row.outsideWindowCount} วัน${row.noFileCount ? ` · ไม่มีเอกสาร ${row.noFileCount} วัน` : ''}`
    : row.noFileCount ? `ตรวจครบ · ไม่มีเอกสาร ${row.noFileCount} วัน` : 'ครบ';
  if (row.status === 'waiting') return `รอรอบ ${row.scheduleTime || ''} น.`;
  if (row.status === 'processing') return 'กำลังดาวน์โหลด/นำเข้า';
  if (row.status === 'not_ready') return `รอ Shopee ออกเอกสาร ${row.notReadyCount || 0} วัน`;
  if (row.status === 'unavailable') return 'Shopee ยังไม่เปิดให้ดาวน์โหลด';
  if (row.status === 'not_due') return 'ยังไม่ถึงรอบ';
  return `ขาด ${row.missingCount} วัน`;
}

function evidenceTitle(cell) {
  const meta = cellMeta(cell);
  if (!cell.evidence) return `${formatDate(cell.date, { long: true, year: true })}: ${meta.label}`;
  if (cell.status === 'no_file' || cell.status === 'not_ready' || (cell.status === 'unavailable' && cell.evidence.reasonCode === 'SHOPEE_ETAX_DATE_OUTSIDE_AVAILABLE_WINDOW')) return [
    `${formatDate(cell.date, { long: true, year: true })}: ${meta.label}`,
    `ตรวจเมื่อ: ${formatTime(cell.evidence.observedAt)}`,
    `บันทึกหลักฐาน: ${formatTime(cell.evidence.importedAt)}`,
    `งาน: ${cell.evidence.jobId}`,
    ...(cell.evidence.documentStatusText ? [`สถานะจาก Shopee: ${cell.evidence.documentStatusText}`] : []),
    ...(cell.evidence.earliestAvailableDate ? [`เลือกย้อนหลังได้ตั้งแต่: ${formatDate(cell.evidence.earliestAvailableDate, { long: true, year: true })}`] : []),
  ].join('\n');
  return [
    `${formatDate(cell.date, { long: true, year: true })}: ${meta.label}`,
    `ไฟล์: ${cell.evidence.sourceFilename}`,
    `ครอบคลุม: ${cell.evidence.dateFrom} ถึง ${cell.evidence.dateTo}`,
    ...(/^parentskudetail\./iu.test(cell.evidence.sourceFilename || '')
      ? [`ดาวน์โหลด: ${formatTime(cell.evidence.observedAt)}`] : []),
    ...(cell.evidence.resultStatus === 'downloaded' ? [] : [`นำเข้า: ${formatTime(cell.evidence.importedAt)}`]),
    `SHA-256: ${cell.evidence.sourceSha256}`,
  ].join('\n');
}

function StatusCell({ cell, row, rowIndex, dayIndex, selected }) {
  const meta = cellMeta(cell);
  const label = `${row.shopName} ${row.label} ${formatDate(cell.date, { long: true, year: true })} ${meta.label}`;
  return (
    <td className="shopee-sync-cell" data-range-day={dayIndex} data-range-row={rowIndex}
      data-range-selected={selected || undefined} data-state={cell.status} title={evidenceTitle(cell)}>
      <button aria-label={label} aria-pressed={selected} className="shopee-sync-cell-button" type="button">{meta.icon}</button>
    </td>
  );
}

export function ShopeeDocumentSyncStatusView({
  data,
  days,
  error,
  groupFilter,
  isLoading,
  onDaysChange,
  onGroupFilterChange,
  onRefresh,
  onShopFilterChange,
  shopFilter,
}) {
  const visibleRows = useMemo(() => (data?.shops || []).flatMap((shop) => (
    shop.rows
      .filter((row) => shopFilter === 'all' || shop.shopCode === shopFilter)
      .filter((row) => groupFilter === 'all'
        || (groupFilter === 'weekly' ? row.cadence === 'weekly' : row.cadence !== 'weekly'))
      .map((row) => ({ ...row, shopCode: shop.shopCode, shopName: shop.shopName }))
  )), [data, groupFilter, shopFilter]);
  const selection = useShopeeDocumentRange();
  const { range, selecting, awaitingEnd, clearRange } = selection;
  const [batch, setBatch] = useState(null);
  useEffect(() => { clearRange(); }, [clearRange, data?.asOfDate, days, groupFilter, shopFilter]);
  const bounds = useMemo(() => documentRangeBounds(range, visibleRows.length), [range, visibleRows.length]);
  const { documents, unavailable, dates } = useMemo(
    () => collectDocumentRange(visibleRows, data?.dates || [], bounds), [bounds, data, visibleRows],
  );
  const singleCell = bounds && range.start.row >= 0 && bounds.firstRow === bounds.lastRow && dates.length === 1
    ? visibleRows[bounds.firstRow]?.cells[bounds.firstDay] : null;
  const unavailableLabel = singleCell && !documents.length
    ? cellMeta(singleCell).label : unavailable ? `ไม่มีไฟล์หรือยังไม่พร้อม ${unavailable} ช่อง` : '';
  const dateLabel = dates.length > 1
    ? `${formatDate(dates.at(-1), { long: true, year: true })} – ${formatDate(dates[0], { long: true, year: true })}`
    : formatDate(dates[0], { long: true, year: true });
  const openBatch = (mode) => setBatch({ mode, documents, dateLabel });

  return (
    <section className="panel shopee-sync-panel">
      <div className="shopee-sync-heading">
        <div>
          <p className="panel-eyebrow">ประวัติการดาวน์โหลดและนำเข้า</p>
          <p className="panel-copy">
            แสดงไฟล์ที่นำเข้าแล้ว และวันที่ตรวจจาก Shopee แล้วว่าไม่มีเอกสาร
          </p>
        </div>
        <div className="shopee-sync-asof">
          <span>ข้อมูลล่าสุดที่ควรมี</span>
          <strong>{data ? formatDate(data.asOfDate, { long: true, year: true }) : '-'}</strong>
        </div>
      </div>

      <div className="shopee-sync-toolbar">
        <label>
          <span>ร้าน</span>
          <select onChange={(event) => onShopFilterChange(event.target.value)} value={shopFilter}>
            {SHOP_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <span>ประเภทเอกสาร</span>
          <select onChange={(event) => onGroupFilterChange(event.target.value)} value={groupFilter}>
            {GROUP_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <span>ย้อนหลัง</span>
          <select onChange={(event) => onDaysChange(Number(event.target.value))} value={days}>
            {[14, 31, 90].map((value) => <option key={value} value={value}>{value} วัน</option>)}
          </select>
        </label>
        <button className="secondary" disabled={isLoading} onClick={onRefresh} type="button">
          {isLoading ? 'กำลังตรวจ...' : '🔄 รีเฟรช'}
        </button>
      </div>

      {error ? <p className="status" data-state="error" role="alert">{error}</p> : null}

      {data ? (
        <>
          <div className="shopee-sync-shop-cards">
            {data.shops.map((shop) => (
              <article key={shop.shopCode} data-state={shop.incompleteRowCount ? 'incomplete' : shop.pendingRowCount ? 'processing' : 'complete'}>
                <div>
                  <span>{shop.shopName}</span>
                  <strong>{shop.incompleteRowCount
                    ? `ยังขาด ${shop.incompleteRowCount} ประเภท`
                    : shop.pendingRowCount
                      ? `อยู่ในรอบทำงาน ${shop.pendingRowCount} ประเภท`
                      : shop.rows.some((item) => item.outsideWindowCount)
                        ? 'ตรวจครบ · มีวันนอกช่วงย้อนหลัง'
                        : 'ข้อมูลครบตามรอบ'}</strong>
                </div>
                <small>หลักฐานล่าสุด {formatTime(shop.latestImportedAt)}</small>
              </article>
            ))}
          </div>

          <div className="shopee-sync-range-bar" data-active={Boolean(bounds) || selecting}>
            <div className="shopee-sync-range-controls">
              <button aria-pressed={selecting} className="shopee-sync-action" onClick={selection.toggleSelecting} type="button">
                {selecting ? 'ออกจากโหมดเลือกช่วง' : 'เลือกช่วงวันที่'}
              </button>
              <p id="shopee-sync-scroll-hint">
                {selecting ? (awaitingEnd ? 'เลือกวันหรือช่องปลายช่วง' : 'เลือกวันหรือช่องเริ่มต้น แล้วเลือกปลายช่วง')
                  : 'คลิกช่องเพื่อเลือกเอกสารเดียว หรือลากที่หัววันที่หรือในตารางเพื่อเลือกหลายเอกสาร'}
              </p>
            </div>
            <div className="shopee-sync-range-result">
              <div aria-live="polite" className="shopee-sync-range-summary">
                <strong>{bounds ? `${documents.length} เอกสาร` : 'ยังไม่ได้เลือกช่วง'}</strong>
                {bounds && <span>{dateLabel}{unavailableLabel ? ` · ${unavailableLabel}` : ''}</span>}
              </div>
              <div className="shopee-sync-range-actions">
                <button className="shopee-sync-action" data-primary disabled={!documents.length} onClick={() => openBatch('preview')} type="button">เปิดพรีวิวชุด</button>
                <button className="shopee-sync-action" disabled={!documents.length} onClick={() => openBatch('download')} type="button">ดาวน์โหลด ZIP</button>
                <button className="shopee-sync-action" disabled={!documents.length} onClick={() => openBatch('print')} type="button">พิมพ์ชุด</button>
                <button className="shopee-sync-action" disabled={!bounds} onClick={clearRange} type="button">ล้างการเลือก</button>
              </div>
            </div>
          </div>
          <div
            aria-describedby="shopee-sync-scroll-hint"
            aria-label="ตารางสถานะเอกสาร Shopee"
            className="shopee-sync-table-wrap"
            data-selecting={selecting || undefined}
            onClickCapture={selection.onClickCapture}
            onKeyDown={(event) => { if (event.key === 'Escape' && range) clearRange(); }}
            onPointerDown={selection.onPointerDown}
            ref={selection.tableRef}
            role="region"
            tabIndex={0}
          >
            <table className="shopee-sync-table">
              <thead>
                <tr>
                  <th>ร้าน / เอกสาร</th>
                  <th>สรุป</th>
                  {data.dates.map((date, dayIndex) => {
                    const selected = bounds?.firstRow === 0 && bounds.lastRow === visibleRows.length - 1
                      && rangeIncludes(bounds, 0, dayIndex);
                    return (
                      <th data-range-day={dayIndex} data-range-row={-1} data-range-selected={selected || undefined} key={date} scope="col">
                        <button aria-label={`เลือกวันที่ ${formatDate(date, { long: true, year: true })} ทุกแถว`}
                          aria-pressed={Boolean(selected)} className="shopee-sync-date-button" type="button">{formatDate(date)}</button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rowIndex) => (
                  <tr key={`${row.shopCode}:${row.reportType}`}>
                    <th scope="row">
                      <span>{row.shopName}</span>
                      <strong>{row.label}</strong>
                    </th>
                    <td className="shopee-sync-row-summary" data-state={row.status}>
                      <strong>{rowStatusLabel(row)}</strong>
                      <small>{row.latestCoveredDate ? `ถึง ${formatDate(row.latestCoveredDate, { long: true })}` : 'ยังไม่มีไฟล์'}</small>
                    </td>
                    {row.cells.map((cell, dayIndex) => (
                      <StatusCell cell={cell} dayIndex={dayIndex} key={cell.date} row={row} rowIndex={rowIndex}
                        selected={rangeIncludes(bounds, rowIndex, dayIndex)} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="shopee-sync-legend" aria-label="คำอธิบายสถานะ">
            {Object.entries(STATUS_META).map(([key, meta]) => (
              <span key={key}><b>{meta.icon}</b> {meta.label}</span>
            ))}
            <span><b>{DOWNLOADED_META.icon}</b> {DOWNLOADED_META.label}</span>
            <span><b>{OUTSIDE_WINDOW_META.icon}</b> {OUTSIDE_WINDOW_META.label}</span>
          </div>
          <p className="shopee-sync-note">
            เลือกช่องแล้วใช้ปุ่มพรีวิว ดาวน์โหลด หรือพิมพ์เหนือตาราง
            {data.dailyScheduleTime && data.dailySlaTime
              ? ` · รายงานรายวันเริ่มเวลา ${data.dailyScheduleTime} น. และจะแสดงว่าขาดเมื่อเลย ${data.dailySlaTime} น.`
              : ''}
          </p>
          {batch && <ShopeeDocumentBatchDialog {...batch} onClose={() => setBatch(null)} />}
        </>
      ) : null}
    </section>
  );
}

export default function ShopeeDocumentSyncStatusPanel() {
  const [data, setData] = useState(null);
  const [days, setDays] = useState(14);
  const [shopFilter, setShopFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      setData(await getShopeeDocumentSyncStatus(days));
    } catch (loadError) {
      setError(loadError.message || 'โหลดสถานะเอกสาร Shopee ไม่สำเร็จ');
    } finally {
      setIsLoading(false);
    }
  }, [days]);

  useEffect(() => { load(); }, [load]);

  return (
    <ShopeeDocumentSyncStatusView
      data={data}
      days={days}
      error={error}
      groupFilter={groupFilter}
      isLoading={isLoading}
      onDaysChange={setDays}
      onGroupFilterChange={setGroupFilter}
      onRefresh={load}
      onShopFilterChange={setShopFilter}
      shopFilter={shopFilter}
    />
  );
}
