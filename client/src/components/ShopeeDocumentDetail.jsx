import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchShopeeDocumentPdf,
  getShopeeDocumentDownloadUrl,
  getShopeeDocumentJob,
  getShopeeDocumentPreview,
  getShopeeDocumentSyncStatus,
} from '../services/api.js';
import { cellMeta, formatDate, formatTime } from './ShopeeDocumentSyncStatusPanel.jsx';
import { buildShopeeSheetPrint } from './shopeeSheetPrint.js';

function useDocumentRequest(load, deps) {
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult({});
    load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }); },
      (error) => { if (!controller.signal.aborted) setResult({ error: error.message || 'เปิดเอกสารไม่สำเร็จ' }); },
    );
    return () => controller.abort();
  }, [...deps, attempt]);
  return { ...result, retry: () => setAttempt((previous) => previous + 1) };
}

function DocumentAction({ children, disabled, href, icon, onClick, primary = false, newTab = false }) {
  const className = 'shopee-document-button';
  const content = <><span aria-hidden="true">{icon}</span>{children}</>;
  if (href) {
    return (
      <a className={className} data-primary={primary || undefined} href={href}
        target={newTab ? '_blank' : undefined} rel={newTab ? 'noopener noreferrer' : undefined}>
        {content}
      </a>
    );
  }
  return (
    <button className={className} data-primary={primary || undefined} disabled={disabled} onClick={onClick} type="button">
      {content}
    </button>
  );
}

function DocumentLoading({ children }) {
  return (
    <div className="shopee-document-loading" role="status" aria-live="polite" aria-atomic="true">
      <div className="shopee-document-loading-card">
        <span className="shopee-document-spinner" aria-hidden="true" />
        <strong>{children}</strong>
      </div>
    </div>
  );
}

function DocumentMessage({ children, onRetry }) {
  return (
    <div className="shopee-document-message" role={onRetry ? 'alert' : 'status'}>
      <p>{children}</p>
      {onRetry && <DocumentAction icon="↻" onClick={onRetry}>ลองอีกครั้ง</DocumentAction>}
    </div>
  );
}

function RequestStatus({ result, loading }) {
  return result.error
    ? <DocumentMessage onRetry={result.retry}>{result.error}</DocumentMessage>
    : <div className="shopee-document-wait"><DocumentLoading>{loading}</DocumentLoading></div>;
}

function PreviewPane({ archiveUrl, downloadUrl, controls, format, frameTitle, file, loading, error, retry, notice }) {
  const heading = useId();
  const [object, setObject] = useState(null);
  const [readyUrl, setReadyUrl] = useState(null);
  const frame = useRef(null);
  const url = object?.file === file ? object?.url : undefined;
  const ready = Boolean(url && readyUrl === url);
  const pending = !ready && !error && !notice;
  useEffect(() => {
    if (!file) return undefined;
    const objectUrl = URL.createObjectURL(file);
    setObject({ file, url: objectUrl });
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  function print() {
    try {
      frame.current.contentWindow.focus();
      frame.current.contentWindow.print();
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  return (
    <section className="shopee-document-viewer" aria-labelledby={heading}>
      <div className="shopee-document-toolbar">
        <div className="shopee-document-viewer-heading">
          <h2 id={heading}>พรีวิวเอกสาร</h2>
          <span className="shopee-document-format">{format}</span>
        </div>
        <div className="shopee-document-actions">
          <DocumentAction icon="↗" href={ready ? url : undefined} disabled={!ready} primary newTab>
            เปิดพรีวิวในแท็บใหม่
          </DocumentAction>
          <DocumentAction icon="↓" href={downloadUrl}>{archiveUrl ? 'ดาวน์โหลดไฟล์นี้' : 'ดาวน์โหลดต้นฉบับ'}</DocumentAction>
          {archiveUrl && <DocumentAction icon="↓" href={archiveUrl}>ดาวน์โหลด ZIP</DocumentAction>}
          <DocumentAction icon="⎙" disabled={!ready} onClick={print}>
            {format === 'Excel' ? 'พิมพ์ชีตนี้' : format === 'PDF' ? 'พิมพ์ PDF' : 'พิมพ์'}
          </DocumentAction>
        </div>
      </div>
      {controls && <div className="shopee-document-controls">{controls}</div>}
      <div className="shopee-document-preview">
        <div className="shopee-document-preview-content" aria-busy={pending}>
          {error && <DocumentMessage onRetry={retry}>{error}</DocumentMessage>}
          {notice && <DocumentMessage>{notice}</DocumentMessage>}
          {url && (
            <iframe aria-hidden={!ready || undefined} data-ready={ready} className="shopee-document-frame" key={url}
              onLoad={() => setReadyUrl(url)} ref={frame} src={url} title={frameTitle}
              sandbox={format === 'Excel' ? 'allow-same-origin allow-modals' : undefined} />
          )}
        </div>
        {pending && <DocumentLoading>{loading || 'กำลังเปิดพรีวิวเอกสาร…'}</DocumentLoading>}
      </div>
    </section>
  );
}

function PdfPreview({ jobId, member, mode, filename, controls, archiveUrl }) {
  const result = useDocumentRequest((signal) => fetchShopeeDocumentPdf(jobId, { mode, member }, signal), [jobId, mode, member]);
  return (
    <PreviewPane archiveUrl={archiveUrl} controls={controls} downloadUrl={getShopeeDocumentDownloadUrl(jobId, member)}
      error={result.error} retry={result.retry} file={result.data} format="PDF" frameTitle={`พรีวิว ${filename}`} />
  );
}

function SheetPreview({ jobId, member, filename, title, context, controls, archiveUrl }) {
  const [sheet, setSheet] = useState(0);
  const [names, setNames] = useState([]);
  const result = useDocumentRequest(async (signal) => {
    const data = await getShopeeDocumentPreview(jobId, { mode: 'sheet', member, sheet }, signal);
    if (!signal.aborted) setNames(data.sheets);
    return { ...data, sheet };
  }, [jobId, member, sheet]);
  const data = result.data?.sheet === sheet ? result.data : null;
  const sheetName = names[sheet];
  const file = useMemo(() => data?.rows.length
    ? new Blob([buildShopeeSheetPrint({ ...data, filename, sheetName, title, context })], { type: 'text/html;charset=utf-8' })
    : null, [context, data, filename, sheetName, title]);
  const selectors = controls || names.length > 0 || data?.truncated ? (
    <>
      {controls}
      {names.length > 0 && (
        <label><span>ชีต</span><select aria-label="ชีต" value={sheet} onChange={(event) => setSheet(Number(event.target.value))}>
          {names.map((name, index) => <option key={name} value={index}>{name}</option>)}
        </select></label>
      )}
      {data?.truncated && (
        <p>แสดงสูงสุด {data.limits?.rows ?? 200} แถวและ {data.limits?.columns ?? 35} คอลัมน์ต่อชีต ดาวน์โหลดไฟล์ Excel เพื่อดูและพิมพ์ข้อมูลครบ</p>
      )}
    </>
  ) : null;
  return (
    <PreviewPane archiveUrl={archiveUrl} controls={selectors} downloadUrl={getShopeeDocumentDownloadUrl(jobId, member)}
      error={result.error} retry={result.retry} file={file} format="Excel" frameTitle={`พรีวิว Excel · ${sheetName || filename}`}
      loading="กำลังโหลดพรีวิวชีต…" notice={data && !data.rows.length ? 'ชีตนี้ไม่มีข้อมูล' : undefined} />
  );
}

function ZipPreview({ jobId, title, context }) {
  const result = useDocumentRequest((signal) => getShopeeDocumentPreview(jobId, { mode: 'members' }, signal), [jobId]);
  const [member, setMember] = useState(null);
  const members = result.data?.members.filter((entry) => entry.canPreview) || [];
  const selected = members.find((entry) => entry.index === member) || members[0];
  const archiveUrl = getShopeeDocumentDownloadUrl(jobId);
  if (!selected) {
    return (
      <PreviewPane downloadUrl={archiveUrl} error={result.error} format="ZIP" loading="กำลังโหลดรายการไฟล์ใน ZIP…"
        notice={result.data ? 'ดาวน์โหลด ZIP เพื่อเปิดไฟล์ภายใน' : undefined} retry={result.retry} />
    );
  }
  const selector = (
    <label><span>ไฟล์ใน ZIP</span><select aria-label="ไฟล์ใน ZIP" value={selected.index} onChange={(event) => setMember(Number(event.target.value))}>
      {members.map((entry) => <option key={entry.index} value={entry.index}>{entry.filename}</option>)}
    </select></label>
  );
  return selected.kind === 'pdf'
    ? <PdfPreview archiveUrl={archiveUrl} controls={selector} filename={selected.filename} jobId={jobId} key={selected.index} member={selected.index} mode="pdf" />
    : <SheetPreview archiveUrl={archiveUrl} context={context} controls={selector} filename={selected.filename} jobId={jobId} key={selected.index} member={selected.index} title={title} />;
}

function DocumentHeading({ title, context, status, evidence }) {
  const meta = cellMeta({ status, evidence });
  return (
    <header className="shopee-document-heading">
      <div><h1>{title}</h1><p>{context}</p></div>
      <p className="shopee-document-state" data-state={status}>
        <span aria-hidden="true">{meta.icon}</span>{meta.label}
      </p>
    </header>
  );
}

function JobFile({ job, title, context, retry }) {
  const { jobId, sourceFilename, file } = job;
  if (job.archiveUnavailable) return <DocumentMessage onRetry={retry}>เชื่อมต่อคลังไฟล์ไม่ได้ในขณะนี้</DocumentMessage>;
  if (!file) return sourceFilename ? <DocumentMessage>มีหลักฐานการนำเข้า แต่ไม่มีไฟล์ต้นฉบับในคลังที่เว็บเข้าถึงได้</DocumentMessage> : null;
  if (file.kind === 'pdf' || file.printPdf) {
    return <PdfPreview filename={sourceFilename} jobId={jobId} mode={file.kind === 'pdf' ? 'pdf' : 'print'} />;
  }
  if (file.kind === 'sheet') return <SheetPreview context={context} filename={sourceFilename} jobId={jobId} title={title} />;
  if (file.kind === 'zip') return <ZipPreview context={context} jobId={jobId} title={title} />;
  return <DocumentAction href={getShopeeDocumentDownloadUrl(jobId)} icon="↓">ดาวน์โหลดต้นฉบับ</DocumentAction>;
}

function JobDocument({ jobId }) {
  const result = useDocumentRequest((signal) => getShopeeDocumentJob(jobId, signal), [jobId]);
  const job = result.data;
  if (!job) return <RequestStatus result={result} loading="กำลังโหลดรายละเอียดเอกสาร…" />;
  const status = job.sourceFilename ? 'ingested' : job.resultStatus;
  const dateFrom = formatDate(job.dateFrom, { long: true, year: true });
  const dateTo = formatDate(job.dateTo, { long: true, year: true });
  const title = job.reportLabel || job.reportType;
  const context = `${job.shopName} · ${dateFrom === dateTo ? dateFrom : `${dateFrom} ถึง ${dateTo}`}`;
  const fields = [
    ['ไฟล์ต้นฉบับ', job.sourceFilename],
    ['ตรวจเมื่อ', formatTime(job.observedAt)],
    [job.sourceFilename ? 'นำเข้าเมื่อ' : 'บันทึกผลเมื่อ', formatTime(job.importedAt)],
    ['Job ID', job.jobId],
    ['สถานะจาก Shopee', job.documentStatusText],
    ['เลือกย้อนหลังได้ตั้งแต่', job.earliestAvailableDate && formatDate(job.earliestAvailableDate, { long: true, year: true })],
  ];
  return (
    <>
      <DocumentHeading context={context} evidence={job} status={status} title={title} />
      <dl className="shopee-document-meta">
        {fields.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <JobFile context={context} job={job} retry={result.retry} title={title} />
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
  return (
    <DocumentHeading context={`${shopName} · ${formatDate(date, { long: true, year: true })}`}
      evidence={cell.evidence} status={cell.status} title={label} />
  );
}

export default function ShopeeDocumentDetail({ jobId, date, report, shop, snapshot, embedded = false }) {
  return (
    <div className="shopee-document-detail-page">
      {!embedded && <nav aria-label="นำทางเอกสาร">
        <Link className="shopee-document-button shopee-document-back pressable" to="/shopee/document-sync-status">
          <span aria-hidden="true">←</span>กลับหน้าสถานะ
        </Link>
      </nav>}
      <section aria-label="รายละเอียดเอกสาร Shopee" className="panel shopee-document-detail">
        {jobId ? <JobDocument jobId={jobId} key={jobId} /> : (
          <StatusDocument date={date} key={`${shop}:${report}:${date}`} report={report} shop={shop} snapshot={snapshot} />
        )}
      </section>
    </div>
  );
}
