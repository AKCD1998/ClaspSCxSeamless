function resolveDefaultApiBaseUrl() {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api`;
  }

  return 'http://localhost:3001/api';
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || resolveDefaultApiBaseUrl()).replace(/\/+$/, '');

async function parseJsonResponse(response) {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error('Backend returned an unreadable response.');
  }
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    // The backend now (usually) lives on a different origin than this client (a separate
    // Render static site, sharing the backend's already-paid web service instead of a second
    // one). Browser-native HTTP Basic Auth is only attached to cross-origin requests when
    // credentials are explicitly included — the fetch default ('same-origin') would silently
    // drop it, making protected Seamless calls (/api/app/*, /api/files/*, /api/workbooks/*,
    // /api/bootstrap) return 401 forever after the login prompt. The backend's CORS config
    // already allows credentials for known origins (CORS_ORIGIN env var), so this is safe.
    credentials: 'include',
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {}),
    },
  });
  const payload = await parseJsonResponse(response);

  if (!response.ok) {
    const message =
      payload?.error?.message ||
      payload?.failures?.[0]?.message ||
      payload?.message ||
      `Request failed with HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.code = payload?.error?.code || payload?.failures?.[0]?.code;
    error.details = payload?.error?.details || payload?.failures?.[0]?.details;
    throw error;
  }

  return payload;
}

function appendOptional(formData, key, value) {
  if (value !== null && typeof value !== 'undefined' && value !== '') {
    formData.append(key, String(value));
  }
}

export function getApiBaseUrl() {
  return API_BASE_URL;
}

export async function getBootstrap() {
  return requestJson('/bootstrap');
}

// Authenticated sessions include a role such as 'admin', 'user' or 'shopee_documents'.
export async function getSession() {
  return requestJson('/app/session');
}

export async function login(username, password) {
  return requestJson('/app/session/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function logout() {
  return requestJson('/app/session/logout', { method: 'POST' });
}

export async function processWorkbookPayload(payload) {
  const file = payload?.file;

  if (!(file instanceof File)) {
    throw new Error('Workbook upload requires a browser File object.');
  }

  const formData = new FormData();
  formData.append('file', file, file.name);
  appendOptional(formData, 'formatterMode', payload.formatterMode);
  appendOptional(formData, 'shopCode', payload.shopCode);
  appendOptional(formData, 'previewWorkbookId', payload.previewSpreadsheetId || payload.previewWorkbookId);
  appendOptional(formData, 'batchId', payload.batchId);
  appendOptional(formData, 'batchFileCount', payload.batchFileCount);

  const response = await requestJson('/workbooks/process', {
    method: 'POST',
    body: formData,
  });

  if (response?.successes?.length) {
    return response.successes[0];
  }

  if (response?.failures?.length) {
    throw new Error(response.failures[0].message || 'Workbook processing failed.');
  }

  throw new Error('Workbook processing returned no result.');
}

export async function uploadAccountingOriginals(shopFiles) {
  const form = new FormData();
  for (const shop of ['sc-drug-store', 'dr-morepen']) {
    for (const file of shopFiles[shop] || []) form.append(shop, file, file.name);
  }
  return requestJson('/app/accounting-print-bundles', { method: 'POST', body: form });
}
export function listAccountingPrintBatches() {
  return requestJson('/app/accounting-print-bundles');
}
export function listAccountingIncomeOrders(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return requestJson(`/app/accounting-print-bundles/income-orders${query ? `?${query}` : ''}`);
}
export function getAccountingIncomeOrdersPreview(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return requestJson(
    `/app/accounting-print-bundles/income-orders/preview${query ? `?${query}` : ''}`,
  );
}
export async function getAccountingIncomeOrdersExcel(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  const response = await fetch(
    `${API_BASE_URL}/app/accounting-print-bundles/income-orders/export.xlsx${query ? `?${query}` : ''}`,
    { credentials: 'include' },
  );
  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload?.error?.message || payload?.message || message;
    } catch (error) {
      // Keep the HTTP status when the error response is not JSON.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return {
    blob: await response.blob(),
    filename: `shopee-income-accounting${filters.shopCode ? `-${filters.shopCode}` : ''}-${filters.dateFrom}-to-${filters.dateTo}.xlsx`,
  };
}
export function getAccountingPrintBatch(id) {
  return requestJson('/app/accounting-print-bundles/' + encodeURIComponent(id));
}
export function approveAccountingPrintBatch(id, digest) {
  return requestJson('/app/accounting-print-bundles/' + encodeURIComponent(id) + '/approve', {
    method: 'POST', body: JSON.stringify({ digest }),
  });
}
export function resolveAccountingPrintBatch(id, body) {
  return requestJson('/app/accounting-print-bundles/' + encodeURIComponent(id) + '/resolve', {
    method: 'POST', body: JSON.stringify(body),
  });
}
export function accountingFileUrl(relativePath) {
  return API_BASE_URL + relativePath;
}

export async function fetchProcessingHistory(filters = {}) {
  const params = new URLSearchParams();

  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  const payload = await requestJson(`/app/processing-records${query ? `?${query}` : ''}`);

  return payload?.records || [];
}

export async function markProcessingHistoryPrinted(id, printedBy = '') {
  return requestJson(`/app/processing-records/${encodeURIComponent(id)}/mark-printed`, {
    method: 'POST',
    body: JSON.stringify({ printedBy }),
  });
}

export async function markProcessingHistoryUnprinted(id) {
  return requestJson(`/app/processing-records/${encodeURIComponent(id)}/mark-unprinted`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function requestProcessingHistoryPrint(id, options = {}) {
  return requestJson(`/app/processing-records/${encodeURIComponent(id)}/request-print`, {
    method: 'POST',
    body: JSON.stringify({
      requestedBy: options.requestedBy || '',
      reason: options.reason || '',
    }),
  });
}

export async function listProcessingRecords(params = {}) {
  return fetchProcessingHistory(params);
}

export async function sendGeneratedFileEmail(fileId, options = {}) {
  return requestJson(`/files/${encodeURIComponent(fileId)}/send-email`, {
    method: 'POST',
    body: JSON.stringify({ to: options.to || '' }),
  });
}

export async function getShopeeEmailInbox(filters = {}) {
  const params = new URLSearchParams();

  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  return requestJson(`/app/shopee/inbox${query ? `?${query}` : ''}`);
}

export function getShopeeClaims(signal) {
  return requestJson('/app/shopee/claims', { signal });
}

export function searchShopeeClaimsByCustomerName(query, signal) {
  return requestJson('/app/shopee/claims/customer-name-search', {
    method: 'POST', body: JSON.stringify({ query }), signal,
  });
}

export function getShopeeClaim(id, signal) {
  return requestJson(`/app/shopee/claims/${encodeURIComponent(id)}`, { signal });
}

export function searchShopeeClaimProducts(q, signal) {
  return requestJson(`/app/shopee/claims/products?${new URLSearchParams({ q })}`, { signal });
}

export function getShopeeClaimOrderProducts(orderRef, signal) {
  return requestJson(`/app/shopee/claims/order-products?${new URLSearchParams({ orderRef })}`, { signal });
}

export function saveShopeeClaim(values, id) {
  const path = id ? `/app/shopee/claims/${encodeURIComponent(id)}/events` : '/app/shopee/claims';
  return requestJson(path, { method: 'POST', body: JSON.stringify(values) });
}

export function getShopeeClaimOrderEvidence(id, orderRef, signal) {
  const query = new URLSearchParams({ orderRef });
  return requestJson(`/app/shopee/claims/${encodeURIComponent(id)}/order-evidence?${query}`, { signal });
}

export function previewShopeeClaimReview(id, review) {
  return requestJson(`/app/shopee/claims/${encodeURIComponent(id)}/review-preview`, {
    method: 'POST', body: JSON.stringify(review),
  });
}

export async function fetchShopeeClaimReviewExcel(id, eventId) {
  const base = `${API_BASE_URL}/app/shopee/claims/${encodeURIComponent(id)}/events/${encodeURIComponent(eventId)}`;
  const response = await fetch(`${base}/review.xlsx`, { credentials: 'include' });
  if (!response.ok) {
    const payload = await parseJsonResponse(response);
    throw new Error(payload?.error?.message || 'ดาวน์โหลด Excel ไม่สำเร็จ');
  }
  return response.blob();
}

export function updateShopeeClaimDetails(id, changes) {
  return requestJson(`/app/shopee/claims/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: JSON.stringify(changes),
  });
}

export async function getShopeeOrders(filters = {}) {
  const params = new URLSearchParams();

  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  return requestJson(`/app/shopee/orders${query ? `?${query}` : ''}`);
}

const packingOrders = '/app/shopee/packing/orders';
const packingOrder = orderNumber => `${packingOrders}/${encodeURIComponent(orderNumber)}`;

export function getShopeePackingOrders({ page, orderNumber }, signal) {
  return requestJson(`${packingOrders}?${new URLSearchParams({ page, orderNumber })}`, { signal });
}

export function getShopeePackingChecks({ page, orderNumber }, signal) {
  return requestJson(`/app/shopee/packing/checks?${new URLSearchParams({ page, orderNumber })}`, { signal });
}

export function getShopeePackingOrder(orderNumber) {
  return requestJson(packingOrder(orderNumber));
}

export function verifyShopeePackingLabel(orderNumber, label) {
  return requestJson(packingOrder(orderNumber) + '/label', { method: 'POST', body: JSON.stringify({ label }) });
}

export function saveShopeePackingCheck(orderNumber, check) {
  return requestJson(packingOrder(orderNumber) + '/check', { method: 'POST', body: JSON.stringify(check) });
}

export function refreshShopeePackingReferences() {
  return requestJson('/app/shopee/packing/refresh', { method: 'POST' });
}

export function uploadShopeePackingSnapshot(file, observedAt) {
  const form = new FormData();
  form.append('file', file);
  form.append('observedAt', observedAt);
  return requestJson('/app/shopee/packing/intraday', { method: 'POST', body: form });
}

export async function getShopeeOrder(orderNumber, options = {}) {
  const params = new URLSearchParams();
  if (options.shopCode) params.set('shopCode', options.shopCode);
  const query = params.toString();
  return requestJson(
    `/app/shopee/orders/${encodeURIComponent(orderNumber)}${query ? `?${query}` : ''}`,
  );
}

export async function getShopeeFinancialVisibility() {
  return requestJson('/app/shopee/orders/financial-visibility');
}

export async function updateShopeeFinancialVisibility(settings) {
  return requestJson('/app/shopee/orders/financial-visibility', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function getShopeeAccountingCycleStatus() {
  return requestJson('/app/shopee/accounting-cycle');
}

export async function getShopeeSalesSummary(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });
  const query = params.toString();
  return requestJson(`/app/shopee/orders/sales-summary${query ? `?${query}` : ''}`);
}

export async function getShopeeAdaSmartCopy(filters = {}) {
  const params = new URLSearchParams(filters);
  return requestJson(`/app/shopee/orders/sales-summary/adasmart-copy?${params.toString()}`);
}

export async function getShopeeDocumentSyncStatus(days = 14, signal) {
  const params = new URLSearchParams({ days: String(days) });
  return requestJson(`/app/shopee/document-sync-status?${params.toString()}`, { signal });
}

function shopeeDocumentPath(jobId) {
  return `/app/shopee/document-sync-status/jobs/${encodeURIComponent(jobId)}`;
}

export function getShopeeDocumentJob(jobId, signal) {
  return requestJson(`${shopeeDocumentPath(jobId)}?preview=1`, { signal });
}

function shopeeDocumentFilePath(jobId, fields) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value != null) params.set(key, value);
  }
  return `${shopeeDocumentPath(jobId)}/file?${params}`;
}

export function getShopeeDocumentPreview(jobId, fields, signal) {
  return requestJson(shopeeDocumentFilePath(jobId, fields), { signal });
}

export function getShopeeDocumentDownloadUrl(jobId, member) {
  return `${API_BASE_URL}${shopeeDocumentFilePath(jobId, { member, mode: 'download' })}`;
}

async function readShopeeDocumentFile(response, message) {
  if (response.ok) return response.blob();
  const payload = await response.json().catch(() => null);
  const error = new Error(payload?.error?.message || message);
  error.status = response.status;
  throw error;
}

export async function fetchShopeeDocumentOriginal(jobId, signal) {
  const response = await fetch(getShopeeDocumentDownloadUrl(jobId), { credentials: 'include', signal });
  return readShopeeDocumentFile(response, 'ดาวน์โหลดไฟล์ต้นฉบับไม่สำเร็จ');
}

export async function fetchShopeeDocumentPdf(jobId, { mode, member }, signal) {
  const response = await fetch(`${API_BASE_URL}${shopeeDocumentFilePath(jobId, { mode, member })}`, {
    credentials: 'include', signal,
  });
  if (response.ok && !response.headers.get('content-type')?.startsWith('application/pdf')) {
    throw new Error('เปิดพรีวิว PDF ไม่สำเร็จ');
  }
  return readShopeeDocumentFile(response, 'เปิดพรีวิว PDF ไม่สำเร็จ');
}

export async function getShopeeSalesSummaryExcel(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });
  const query = params.toString();
  const response = await fetch(
    `${API_BASE_URL}/app/shopee/orders/sales-summary/export${query ? `?${query}` : ''}`,
    { credentials: 'include' },
  );

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload?.error?.message || payload?.message || message;
    } catch (error) {
      // Keep the HTTP status when the error response is not JSON.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  const startDate = filters.startDate || 'unknown-date';
  const endDate = filters.endDate || startDate;
  const shopCode = filters.shopCode || 'all';
  return {
    blob: await response.blob(),
    filename: `shopee-sales-${shopCode}-${startDate}-to-${endDate}.xlsx`,
  };
}

export async function createAdaSmartValidationPreview(processingRecordId) {
  return requestJson('/app/shopee/adasmart/validation-preview', {
    method: 'POST',
    body: JSON.stringify({ processingRecordId }),
  });
}

export async function confirmAdaSmartDryRunQueue(processingRecordId, planDigest) {
  return requestJson('/app/shopee/adasmart/confirm', {
    method: 'POST',
    body: JSON.stringify({ processingRecordId, planDigest }),
  });
}

export async function syncShopeeOrders(options = {}) {
  return requestJson('/app/shopee/orders/sync', {
    method: 'POST',
    body: JSON.stringify({
      ...(options.cursor ? { cursor: options.cursor } : {}),
      limit: options.limit || 25,
      ...(options.shopCode ? { shopCode: options.shopCode } : {}),
    }),
  });
}

export async function getShopeeLegacyReconciliations(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });
  const query = params.toString();
  return requestJson(
    `/app/shopee/orders/legacy-reconciliation${query ? `?${query}` : ''}`,
  );
}

export async function getShopeeLegacyApplyPlan() {
  return requestJson('/app/shopee/orders/legacy-reconciliation/apply-plan');
}

export async function applyShopeeLegacyTimeline(planDigest) {
  return requestJson('/app/shopee/orders/legacy-reconciliation/apply', {
    method: 'POST',
    body: JSON.stringify({ planDigest }),
  });
}

export async function reviewShopeeLegacyOrder(orderNumber, shopCode) {
  return requestJson(
    `/app/shopee/orders/legacy-reconciliation/${encodeURIComponent(orderNumber)}`,
    {
      method: 'POST',
      body: JSON.stringify({ shopCode }),
    },
  );
}

export async function getPharmcareInbox(filters = {}) {
  const params = new URLSearchParams();

  Object.entries(filters || {}).forEach(([key, value]) => {
    if (value !== null && typeof value !== 'undefined' && value !== '') {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  return requestJson(`/app/pharmcare/inbox${query ? `?${query}` : ''}`);
}

export async function getPharmcareMessage(id) {
  return requestJson(`/app/pharmcare/messages/${encodeURIComponent(id)}`);
}

// Absolute URL for the authenticated download proxy — used as a plain <a href> so the browser
// handles the file save; the browser already carries the same session cookie/Basic Auth
// credentials it uses for the rest of this app on a direct navigation to the same origin.
export function getPharmcareAttachmentDownloadUrl(attachmentId) {
  return `${API_BASE_URL}/app/pharmcare/attachments/${encodeURIComponent(attachmentId)}/download`;
}

// Fetches an attachment's binary for in-app preview. The download endpoint sets
// Content-Disposition: attachment, which forces a save dialog on normal navigation — fetching
// via fetch() instead lets the caller hand the blob to an <iframe> object URL without the file
// ever being written to disk.
export async function fetchPharmcareAttachmentBlob(attachmentId) {
  const response = await fetch(getPharmcareAttachmentDownloadUrl(attachmentId), {
    credentials: 'include',
  });

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const payload = await response.json();
      message = payload?.error?.message || payload?.message || message;
    } catch (error) {
      // Not a JSON error body — keep the HTTP status message.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return response.blob();
}
