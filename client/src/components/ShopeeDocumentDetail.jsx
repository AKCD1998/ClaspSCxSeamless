import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchShopeeDocumentPdf,
  getShopeeDocumentDownloadUrl,
  getShopeeDocumentJob,
  getShopeeDocumentPreview,
  getShopeeDocumentSyncStatus,
} from '../services/api.js';
import { cellMeta, formatDate, formatTime } from './ShopeeDocumentSyncStatusPanel.jsx';

function useDocumentRequest(load, deps) {
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult({});
    load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }); },
      (error) => { if (!controller.signal.aborted) setResult({ error: error.message }); },
    );
    return () => controller.abort();
  }, [...deps, attempt]);
  return { ...result, retry: () => setAttempt((previous) => previous + 1) };
}

function RequestStatus({ result, loading = 'กำลังโหลดเอกสาร…' }) {
  if (!result.error) return <p role="status">{loading}</p>;
  return (
    <div>
      <p className="status" data-state="error" role="alert">{result.error}</p>
      <button className="secondary" onClick={result.retry} type="button">ลองอีกครั้ง</button>
    </div>
  );
}

function PdfPreview({ jobId, member, mode, filename }) {
  const [ready, setReady] = useState(false);
  const [url, setUrl] = useState('');
  const frame = useRef(null);
  const result = useDocumentRequest((signal) => fetchShopeeDocumentPdf(jobId, { mode, member }, signal), [jobId, mode, member]);
  useEffect(() => {
    if (!result.data) return undefined;
    const objectUrl = URL.createObjectURL(result.data);
    setReady(false);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [result.data]);

  function printPdf() {
    try {
      frame.current.contentWindow.print();
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  if (!result.data || !url) return <RequestStatus result={result} />;
  return (
    <>
      <div className="shopee-document-actions">
        <button className="secondary" disabled={!ready} onClick={printPdf} type="button">พิมพ์ PDF</button>
        <a href={url} rel="noreferrer" target="_blank">เปิด PDF ในแท็บใหม่</a>
      </div>
      <iframe className="shopee-document-pdf" onLoad={() => setReady(true)} ref={frame} src={url} title={`พรีวิว ${filename}`} />
    </>
  );
}

function SheetGrid({ filename, rows, sheetName }) {
  return (
    <section aria-label="พรีวิว Excel" className="shopee-document-sheet" tabIndex={0}>
      <p className="shopee-document-print-heading">{filename} · {sheetName}</p>
      <table><tbody>{rows.map((row, rowIndex) => (
        <tr key={rowIndex}>{row.map((value, columnIndex) => <td key={columnIndex}>{value}</td>)}</tr>
      ))}</tbody></table>
    </section>
  );
}

function SheetPreview({ jobId, member, filename }) {
  const [sheet, setSheet] = useState(0);
  const [names, setNames] = useState([]);
  const result = useDocumentRequest(async (signal) => {
    const data = await getShopeeDocumentPreview(jobId, { mode: 'sheet', member, sheet }, signal);
    if (!signal.aborted) setNames(data.sheets);
    return { ...data, sheet };
  }, [jobId, member, sheet]);
  const data = result.data?.sheet === sheet ? result.data : null;
  return (
    <>
      <div className="shopee-document-actions">
        {names.length > 0 && <label>ชีต <select value={sheet} onChange={(event) => setSheet(Number(event.target.value))}>
          {names.map((name, index) => <option key={name} value={index}>{name}</option>)}
        </select></label>}
        {data?.rows.length > 0 && <button className="secondary" onClick={() => window.print()} type="button">พิมพ์ตารางพรีวิว</button>}
      </div>
      {!data ? <RequestStatus result={result} /> : data.rows.length ? (
        <>
          {data.truncated && <p>แสดงสูงสุด 200 แถวและ 35 คอลัมน์ต่อชีต ดาวน์โหลดไฟล์ Excel เพื่อดูและพิมพ์ข้อมูลครบ</p>}
          <SheetGrid filename={filename} rows={data.rows} sheetName={names[sheet]} />
        </>
      ) : <p>ชีตนี้ไม่มีข้อมูล</p>}
    </>
  );
}

function ZipPreview({ jobId }) {
  const result = useDocumentRequest((signal) => getShopeeDocumentPreview(jobId, { mode: 'members' }, signal), [jobId]);
  const [member, setMember] = useState(null);
  if (!result.data) return <RequestStatus result={result} />;
  const members = result.data.members.filter((entry) => entry.canPreview);
  const selected = members.find((entry) => entry.index === member) || members[0];
  if (!selected) return <p>ดาวน์โหลด ZIP เพื่อเปิดไฟล์ภายใน</p>;
  return (
    <>
      <div className="shopee-document-actions">
        <label>ไฟล์ใน ZIP <select value={selected.index} onChange={(event) => setMember(Number(event.target.value))}>
          {members.map((entry) => <option key={entry.index} value={entry.index}>{entry.filename}</option>)}
        </select></label>
        <a href={getShopeeDocumentDownloadUrl(jobId, selected.index)}>ดาวน์โหลดไฟล์นี้</a>
      </div>
      {selected.kind === 'pdf' ? (
        <PdfPreview filename={selected.filename} jobId={jobId} key={selected.index} member={selected.index} mode="pdf" />
      ) : <SheetPreview filename={selected.filename} jobId={jobId} key={selected.index} member={selected.index} />}
    </>
  );
}

function JobDocument({ jobId }) {
  const result = useDocumentRequest((signal) => getShopeeDocumentJob(jobId, signal), [jobId]);
  const job = result.data;
  if (!job) return <RequestStatus result={result} loading="กำลังโหลดสถานะงาน…" />;
  const status = job.sourceFilename ? 'ingested' : job.resultStatus;
  const meta = cellMeta({ status, evidence: job });
  const dateFrom = formatDate(job.dateFrom, { long: true, year: true });
  const dateTo = formatDate(job.dateTo, { long: true, year: true });
  return (
    <>
      <h2>{job.reportLabel || job.reportType}</h2>
      <p>{job.shopName} · {dateFrom === dateTo ? dateFrom : `${dateFrom} ถึง ${dateTo}`}</p>
      <p role="status">{meta.icon} {meta.label}</p>
      <dl className="shopee-document-meta">
        {job.sourceFilename && <div><dt>ไฟล์ต้นฉบับ</dt><dd>{job.sourceFilename}</dd></div>}
        <div><dt>ตรวจเมื่อ</dt><dd>{formatTime(job.observedAt)}</dd></div>
        <div><dt>{job.sourceFilename ? 'นำเข้าเมื่อ' : 'บันทึกผลเมื่อ'}</dt><dd>{formatTime(job.importedAt)}</dd></div>
        {job.documentStatusText && <div><dt>สถานะจาก Shopee</dt><dd>{job.documentStatusText}</dd></div>}
        {job.earliestAvailableDate && <div><dt>เลือกย้อนหลังได้ตั้งแต่</dt><dd>{formatDate(job.earliestAvailableDate, { long: true, year: true })}</dd></div>}
        <div><dt>Job ID</dt><dd>{job.jobId}</dd></div>
      </dl>
      {job.file ? (
        <>
          <div className="shopee-document-actions">
            <a href={getShopeeDocumentDownloadUrl(jobId)}>ดาวน์โหลดต้นฉบับ</a>
          </div>
          {(job.file.kind === 'pdf' || job.file.printPdf) && (
            <PdfPreview filename={job.sourceFilename} jobId={jobId} mode={job.file.kind === 'pdf' ? 'pdf' : 'print'} />
          )}
          {job.file.kind === 'sheet' && !job.file.printPdf && <SheetPreview filename={job.sourceFilename} jobId={jobId} />}
          {job.file.kind === 'zip' && <ZipPreview jobId={jobId} />}
        </>
      ) : job.archiveUnavailable ? (
        <>
          <p role="status">เชื่อมต่อคลังไฟล์ไม่ได้ในขณะนี้</p>
          <button className="secondary" onClick={result.retry} type="button">ลองอีกครั้ง</button>
        </>
      ) : job.sourceFilename ? <p>มีหลักฐานการนำเข้า แต่ไม่มีไฟล์ต้นฉบับในคลังที่เว็บเข้าถึงได้</p> : null}
    </>
  );
}

function StatusDocument({ date, report, shop, snapshot }) {
  const result = useDocumentRequest(async (signal) => {
    if (snapshot?.cell) return snapshot;
    const data = await getShopeeDocumentSyncStatus(90, signal);
    const store = data.shops.find((item) => item.shopCode === shop);
    const row = store?.rows.find((item) => item.reportType === report);
    const cell = row?.cells.find((item) => item.date === date);
    if (!cell) throw new Error('ไม่พบสถานะของรายงานในช่วงวันที่นี้');
    return { cell, label: row.label, shopName: store.shopName };
  }, [date, report, shop, snapshot]);
  if (!result.data) return <RequestStatus result={result} loading="กำลังโหลดสถานะงาน…" />;
  const { cell, label, shopName } = result.data;
  if (cell.evidence?.jobId) return <JobDocument jobId={cell.evidence.jobId} key={cell.evidence.jobId} />;
  const meta = cellMeta(cell);
  return <><h2>{label}</h2><p>{shopName} · {formatDate(date, { long: true, year: true })}</p><p>{meta.icon} {meta.label}</p></>;
}

export default function ShopeeDocumentDetail({ jobId, date, report, shop, snapshot }) {
  return (
    <section className="panel shopee-document-detail">
      <Link to="/shopee/document-sync-status">← กลับไปตารางสถานะ</Link>
      {jobId ? <JobDocument jobId={jobId} key={jobId} /> : (
        <StatusDocument date={date} key={`${shop}:${report}:${date}`} report={report} shop={shop} snapshot={snapshot} />
      )}
    </section>
  );
}
