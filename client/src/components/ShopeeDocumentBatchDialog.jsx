import { useEffect, useId, useRef, useState } from 'react';
import ShopeeDocumentDetail from './ShopeeDocumentDetail.jsx';
import { downloadShopeeDocumentBatch, prepareShopeePrintBatch } from './shopeeDocumentBatch.js';

const MODES = {
  preview: 'เปิดพรีวิวชุด',
  download: 'ดาวน์โหลด ZIP',
  print: 'พิมพ์ชุด',
};

function PreviewQueue({ documents }) {
  const [index, setIndex] = useState(0);
  const document = documents[index];
  return (
    <div className="shopee-batch-preview">
      <nav aria-label="เอกสารในชุด" className="shopee-batch-queue">
        {documents.map((item, position) => (
          <button aria-pressed={position === index} key={item.jobId} onClick={() => setIndex(position)} type="button">
            <strong>{item.label}</strong>
            <span>{item.shopName} · {item.filename}</span>
          </button>
        ))}
      </nav>
      <ShopeeDocumentDetail embedded jobId={document.jobId} key={document.jobId} />
    </div>
  );
}

function BatchOutput({ allSheets, documents, mode }) {
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState({ done: 0 });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loadedUrl, setLoadedUrl] = useState('');
  const frameRef = useRef(null);
  const downloadRef = useRef(null);
  const startedDownload = useRef('');
  const isPrint = mode === 'print';

  useEffect(() => {
    const controller = new AbortController();
    let url;
    let dispose;
    const prepare = isPrint ? prepareShopeePrintBatch : downloadShopeeDocumentBatch;
    prepare(documents, controller.signal, setProgress, allSheets).then((output) => {
      if (controller.signal.aborted) {
        output.dispose?.();
        return;
      }
      dispose = output.dispose;
      url = output.file ? URL.createObjectURL(output.file) : undefined;
      setResult({ included: output.included, issues: output.issues, url });
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message || 'เตรียมเอกสารชุดนี้ไม่สำเร็จ');
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      dispose?.();
    };
  }, [allSheets, attempt, documents, isPrint]);

  useEffect(() => {
    if (!isPrint && result?.url && startedDownload.current !== result.url) {
      startedDownload.current = result.url;
      downloadRef.current?.click();
    }
  }, [isPrint, result]);

  function retry() {
    setError('');
    setResult(null);
    setLoadedUrl('');
    setProgress({ done: 0 });
    setAttempt((value) => value + 1);
  }

  function print() {
    const preview = frameRef.current?.contentWindow;
    preview?.focus();
    preview?.print();
  }

  if (error) return (
    <div className="shopee-batch-output">
      <p className="status" data-state="error" role="alert">{error}</p>
      <button className="shopee-sync-action" onClick={retry} type="button">ลองอีกครั้ง</button>
    </div>
  );
  if (!result) return (
    <div className="shopee-batch-progress" role="status">
      <strong>กำลังเตรียมเอกสารชุดนี้</strong>
      <progress aria-label="ความคืบหน้าการเตรียมเอกสาร" max={documents.length} value={progress.done} />
      <span>เอกสารที่ {Math.min(progress.done + 1, documents.length)} จาก {documents.length}</span>
      {progress.filename && <small>{progress.filename}</small>}
    </div>
  );

  return (
    <div className="shopee-batch-output">
      <div className="shopee-batch-output-heading">
        <div>
          <strong aria-live="polite">{result.included ? `พร้อม${isPrint ? 'พิมพ์' : 'ดาวน์โหลด'} ${result.included} จาก ${documents.length} เอกสาร`
            : `ไม่มีเอกสารที่${isPrint ? 'พิมพ์' : 'ดาวน์โหลด'}ได้ในชุดนี้`}</strong>
          {isPrint && result.url && <p>Excel {allSheets ? 'ทุกชีต' : 'ชีตแรกของแต่ละไฟล์'} · PDF ทุกหน้า</p>}
        </div>
        {result.url && (isPrint ? (
          <button className="shopee-sync-action" data-primary disabled={loadedUrl !== result.url} onClick={print} type="button">พิมพ์ชุดนี้</button>
        ) : (
          <a className="shopee-sync-action" data-primary download="Shopee-documents.zip" href={result.url} ref={downloadRef}>บันทึกไฟล์ ZIP</a>
        ))}
        {!result.url && <button className="shopee-sync-action" onClick={retry} type="button">ลองอีกครั้ง</button>}
      </div>
      {result.issues.length > 0 && (
        <details className="shopee-batch-issues" open={!result.included || undefined}>
          <summary>ข้อสังเกต {result.issues.length} รายการ</summary>
          <ul>{result.issues.map((issue, index) => <li key={`${index}:${issue}`}>{issue}</li>)}</ul>
        </details>
      )}
      {isPrint && result.url && (
        <iframe className="shopee-batch-print-frame" onLoad={() => setLoadedUrl(result.url)} ref={frameRef}
          sandbox="allow-same-origin allow-modals" src={result.url} title="พรีวิวการพิมพ์เอกสารชุดนี้" />
      )}
    </div>
  );
}

export default function ShopeeDocumentBatchDialog({ mode, documents, dateLabel, onClose }) {
  const [active, setActive] = useState(mode);
  const [allSheets, setAllSheets] = useState(false);
  const dialogRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog aria-labelledby={titleId} className="shopee-batch-dialog" onClose={onClose} ref={dialogRef}>
      <header className="shopee-batch-header">
        <div>
          <h2 id={titleId}>เอกสารที่เลือก</h2>
          <p>{dateLabel} · {documents.length} เอกสาร</p>
        </div>
        <button className="shopee-sync-action" onClick={() => dialogRef.current.close()} type="button">ปิด</button>
      </header>
      <div aria-label="การจัดการเอกสารชุดนี้" className="shopee-batch-modes" role="group">
        {Object.entries(MODES).map(([key, label]) => (
          <button aria-pressed={key === active} className="shopee-sync-action" key={key} onClick={() => setActive(key)} type="button">{label}</button>
        ))}
      </div>
      {active === 'print' && documents.some(({ filename }) => /\.(xlsx?|zip)$/iu.test(filename)) && (
        <label className="shopee-batch-print-choice">
          <input checked={allSheets} onChange={(event) => setAllSheets(event.target.checked)} type="checkbox" /> พิมพ์ทุกชีตของ Excel
        </label>
      )}
      {active === 'preview' ? <PreviewQueue documents={documents} /> : (
        <BatchOutput allSheets={allSheets} documents={documents} key={`${active}:${allSheets}`} mode={active} />
      )}
    </dialog>
  );
}
