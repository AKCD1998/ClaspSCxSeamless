import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildShopeeSheetPrint } from '../src/components/shopeeSheetPrint.js';

test('uses the source header fill and text, and escapes file and sheet values', () => {
  const html = buildShopeeSheetPrint({
    title: 'Business Insights', context: 'SC Drug Store', filename: '<original>.xlsx', sheetName: 'ทั้งหมด',
    rows: [['วันที่', 'ยอดขาย'], ['01-12-2026 00:00', '12,345.60'], ['<script>', 'ยอดสุทธิ']],
    rowFills: ['#808080', null, '";display:none'],
  });
  assert.match(html, /--source-fill:#808080/u);
  assert.match(html, /<thead><tr[^>]*><th scope="col">วันที่<\/th><th scope="col">ยอดขาย<\/th>/u);
  assert.match(html, /<td class="numeric">12,345\.60<\/td>/u);
  assert.match(html, /&lt;original&gt;\.xlsx/u);
  assert.match(html, /&lt;script&gt;/u);
  assert.doesNotMatch(html, /<script>|display:none/u);
});

test('uses landscape pages for wide reports and includes all columns in the panels', () => {
  const headings = Array.from({ length: 35 }, (_, index) => `หัวข้อ ${index}`);
  const values = Array.from({ length: 35 }, (_, index) => `value-${index}`);
  const html = buildShopeeSheetPrint({ filename: 'wide.xlsx', sheetName: 'ทั้งหมด', rows: [headings, values], truncated: true });
  assert.match(html, /size: A4 landscape/u);
  assert.equal(html.match(/<table /gu).length, 2);
  assert.equal(html.match(/value-0</gu).length, 2);
  assert.match(html, /value-34</u);
  assert.match(html, /ใช้ไฟล์ต้นฉบับเพื่อพิมพ์ข้อมูลครบ/u);
});
