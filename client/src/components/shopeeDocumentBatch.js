import { fetchShopeeDocumentOriginal, fetchShopeeDocumentPdf, getShopeeDocumentPreview } from '../services/api.js';
import { batchPdfChapter, batchSheetChapter, buildShopeeBatchPrint } from './shopeeSheetPrint.js';

const MAX_ZIP_BYTES = 200 * 1024 * 1024;
const MAX_PRINT_BYTES = 96 * 1024 * 1024;
const DOCUMENT_CONCURRENCY = 3;

async function* documentGroups(documents, signal, progress, prepare) {
  let done = 0;
  for (let start = 0; start < documents.length; start += DOCUMENT_CONCURRENCY) {
    signal.throwIfAborted();
    progress({ done, filename: documents[start].filename });
    // Let the active group finish before the caller disposes shared resources.
    const group = await Promise.allSettled(documents.slice(start, start + DOCUMENT_CONCURRENCY).map(async (document) => {
      const result = await prepare(document, (filename) => progress({ done, filename }));
      progress({ done: ++done, filename: document.filename });
      return result;
    }));
    signal.throwIfAborted();
    const failed = group.find(({ status }) => status === 'rejected');
    if (failed) throw failed.reason;
    yield group.map(({ value }) => value);
  }
}

function archiveSegment(name) {
  const safe = String(name).replace(/[<>:"/\\|?*\x00-\x1f]/gu, '-').replace(/^[. ]+|[. ]+$/gu, '').slice(0, 180);
  return safe || 'document';
}

function checkAccess(error, signal) {
  signal.throwIfAborted();
  if ([401, 403].includes(error.status)) throw error;
}

function documentName(document) {
  return `${document.shopName} · ${document.filename}`;
}

export async function downloadShopeeDocumentBatch(documents, signal, progress) {
  const { Zip, ZipPassThrough, strToU8 } = await import('fflate');
  const issues = [];
  const chunks = [];
  let bytes = 0;
  let included = 0;
  let zipError;
  const archive = new Zip((error, chunk) => {
    if (error) zipError = error;
    else chunks.push(chunk);
  });
  function append(name, content) {
    const entry = new ZipPassThrough(name);
    archive.add(entry);
    entry.push(content, true);
  }
  async function load(document) {
    try {
      return { document, original: await fetchShopeeDocumentOriginal(document.jobId, signal) };
    } catch (error) {
      checkAccess(error, signal);
      return { issue: `${documentName(document)} — ${error.message}` };
    }
  }
  try {
    for await (const group of documentGroups(documents, signal, progress, load)) {
      for (const { document, original, issue } of group) {
        if (issue) {
          issues.push(issue);
          continue;
        }
        bytes += original.size;
        if (bytes > MAX_ZIP_BYTES) throw new Error('ไฟล์ชุดนี้มีขนาดเกิน 200 MB กรุณาแบ่งช่วงวันที่แล้วดาวน์โหลดทีละชุด');
        const source = new Uint8Array(await original.arrayBuffer());
        signal.throwIfAborted();
        append(`${archiveSegment(document.shopCode)}/${archiveSegment(document.jobId)}/${archiveSegment(document.filename)}`, source);
        included += 1;
      }
    }
    if (!included) return { issues, included };
    if (issues.length) append('รายการที่ดาวน์โหลดไม่ได้.txt', strToU8(`\uFEFF${issues.join('\r\n')}`));
    archive.end();
    if (zipError) throw zipError;
    return { file: new Blob(chunks, { type: 'application/zip' }), included, issues };
  } finally {
    archive.terminate();
  }
}

function printableKind(filename) {
  if (/\.pdf$/iu.test(filename)) return 'pdf';
  if (/\.xlsx?$/iu.test(filename)) return 'sheet';
  return undefined;
}

export async function prepareShopeePrintBatch(documents, signal, progress, allSheets = false) {
  const imageUrls = new Set();
  const dispose = () => {
    imageUrls.forEach((url) => URL.revokeObjectURL(url));
    imageUrls.clear();
  };
  let usedBytes = 0;
  const sizeError = new Error('พรีวิวชุดนี้ใหญ่เกินกว่าที่เบราว์เซอร์จะจัดพิมพ์พร้อมกัน กรุณาเลือกช่วงวันที่สั้นลง');
  const reserve = (bytes) => {
    if (usedBytes + bytes > MAX_PRINT_BYTES) throw sizeError;
    usedBytes += bytes;
  };

  async function addWorkbook(document, part, { chapters, issues }) {
    const options = { mode: 'sheet', member: part.index };
    const first = await getShopeeDocumentPreview(document.jobId, { ...options, sheet: 0 }, signal);
    const count = allSheets ? first.sheets.length : 1;
    const context = `${document.shopName} · ${document.dateFrom}${document.dateTo !== document.dateFrom ? ` ถึง ${document.dateTo}` : ''}`;
    for (let index = 0; index < count; index += 1) {
      const sheetName = first.sheets[index];
      const name = `${part.filename} · ${sheetName}`;
      try {
        const sheet = index ? await getShopeeDocumentPreview(document.jobId, { ...options, sheet: index }, signal) : first;
        if (!sheet.rows.length) {
          issues.push(`${name} — ชีตนี้ไม่มีข้อมูล`);
          continue;
        }
        const html = batchSheetChapter({ ...sheet, sheetName, filename: part.filename, title: document.label, context });
        reserve(html.length * 3);
        chapters.push(html);
        if (sheet.truncated) issues.push(`${name} — พิมพ์ตามขอบเขตพรีวิวของชีตนี้`);
      } catch (error) {
        checkAccess(error, signal);
        if (error === sizeError) throw error;
        issues.push(`${name} — ${error.message}`);
      }
    }
  }

  async function addPart(document, part, output) {
    const pages = [];
    let imageBytes = 0;
    try {
      if (part.kind === 'pdf') {
        const blob = await fetchShopeeDocumentPdf(document.jobId, { mode: 'pdf', member: part.index }, signal);
        const { renderShopeePdfPages } = await import('./shopeeDocumentPdfPages.js');
        await renderShopeePdfPages(blob, signal, (image, page, landscape) => {
          reserve(image.size);
          imageBytes += image.size;
          const url = URL.createObjectURL(image);
          imageUrls.add(url);
          pages.push({ url, html: batchPdfChapter(url, part.filename, page, landscape) });
        });
        output.chapters.push(...pages.map(({ html }) => html));
      } else await addWorkbook(document, part, output);
    } catch (error) {
      checkAccess(error, signal);
      if (error === sizeError) throw error;
      usedBytes -= imageBytes;
      for (const { url } of pages) {
        imageUrls.delete(url);
        URL.revokeObjectURL(url);
      }
      output.issues.push(`${document.shopName} · ${part.filename} — ${error.message}`);
    }
  }

  async function prepareDocument(document, report) {
    const output = { issues: [], chapters: [] };
    if (/\.zip$/iu.test(document.filename)) {
      let members;
      try {
        ({ members } = await getShopeeDocumentPreview(document.jobId, { mode: 'members' }, signal));
      } catch (error) {
        checkAccess(error, signal);
        output.issues.push(`${documentName(document)} — ${error.message}`);
        return output;
      }
      for (const part of members) {
        if (part.canPreview) {
          report(part.filename);
          await addPart(document, part, output);
        } else output.issues.push(`${document.shopName} · ${part.filename} — ไฟล์ใน ZIP เปิดพิมพ์ไม่ได้`);
      }
      if (!members.length) output.issues.push(`${documentName(document)} — ไม่มีไฟล์สำหรับพิมพ์ใน ZIP`);
    } else {
      const kind = printableKind(document.filename);
      if (kind) await addPart(document, { kind, filename: document.filename }, output);
      else output.issues.push(`${documentName(document)} — รูปแบบไฟล์นี้เปิดพิมพ์ไม่ได้`);
    }
    return output;
  }

  try {
    const chapters = [];
    const issues = [];
    let included = 0;
    for await (const group of documentGroups(documents, signal, progress, prepareDocument)) {
      for (const document of group) {
        if (document.chapters.length) included += 1;
        chapters.push(...document.chapters);
        issues.push(...document.issues);
      }
    }
    const file = included ? new Blob([buildShopeeBatchPrint(chapters)], { type: 'text/html;charset=utf-8' }) : null;
    return { file, included, issues, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
