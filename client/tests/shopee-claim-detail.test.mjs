import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

test('a single order-linked claim shows both ordered and affected quantities', async () => {
  const vite = await createServer({
    root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    logLevel: 'silent',
    server: { middlewareMode: true },
    appType: 'custom',
  });
  try {
    const { ClaimDetail } = await vite.ssrLoadModule('/src/pages/ShopeeClaimsPage.jsx');
    const claim = {
      id: 'CS-001',
      status: 'ปิดแล้ว',
      orderRef: '261217TESTLINE',
      claimItems: [{
        orderedItem: { name: 'Sample product', orderLine: { quantity: 3 }, affectedQuantity: 1 },
        sentItem: null,
      }],
      notes: [],
      events: [],
    };
    const html = renderToString(React.createElement(ClaimDetail, { claim }));
    assert.match(html, /จำนวนที่สั่ง 3 · จำนวนที่เคลม 1/);
  } finally {
    await vite.close();
  }
});
