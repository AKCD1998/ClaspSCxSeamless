import { useEffect, useState } from 'react';
import { getShopeeClaimOrderProducts } from '../services/api.js';

export function orderLineLabel({ option, skuReference, quantity }) {
  return [option, skuReference && `SKU ร้าน ${skuReference}`, `จำนวนที่สั่ง ${quantity}`].filter(Boolean).join(' · ');
}

export default function ClaimOrderProducts({ orderRef, selected, onToggle }) {
  const [lookup, setLookup] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const validOrder = /^[A-Z0-9]{8,40}$/.test(orderRef);

  useEffect(() => {
    if (!validOrder) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const order = await getShopeeClaimOrderProducts(orderRef, controller.signal);
        if (!controller.signal.aborted) setLookup({ order });
      } catch (error) {
        if (!controller.signal.aborted) setLookup({ error });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [orderRef, validOrder, attempt]);

  if (!orderRef) return null;
  if (!validOrder) return <small className="claims-span">กรอกเลขออเดอร์ Shopee ให้ครบเพื่อค้นหาสินค้า</small>;
  if (!lookup) return <p className="claims-span" role="status">กำลังค้นหาสินค้าในออเดอร์…</p>;
  if (lookup.error) {
    return (
      <div className="claims-span" role="status">
        <p>{lookup.error.status === 409 ? lookup.error.message : 'ค้นหาออเดอร์ไม่ได้ตอนนี้'}</p>
        {lookup.error.status !== 409 && <button type="button" className="claims-quiet claims-copy-product"
          onClick={() => { setLookup(null); setAttempt((value) => value + 1); }}>ลองค้นหาอีกครั้ง</button>}
      </div>
    );
  }
  const { shopName, products } = lookup.order;
  if (!products.length) {
    return <p className="claims-span" role="status">ไม่พบสินค้าใน All Orders ที่นำเข้าแล้ว กรอกสินค้าเองได้</p>;
  }
  return (
    <section className="claims-span claims-order-products" aria-labelledby="claim-order-products-title">
      <div className="claims-heading">
        <h3 id="claim-order-products-title">เลือกสินค้าที่ได้รับผลกระทบ</h3>
        <small>{shopName} · {products.length} รายการ</small>
      </div>
      <ul>
        {products.map((product) => (
          <li key={product.orderLine.index}>
            <label>
              <input type="checkbox" checked={selected.has(product.orderLine.index)} onChange={() => onToggle(product)} />
              <span>{product.name}<small>{orderLineLabel(product.orderLine)}</small></span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
