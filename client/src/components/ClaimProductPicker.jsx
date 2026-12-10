import { useEffect, useId, useState } from 'react';
import { searchShopeeClaimProducts } from '../services/api.js';

const emptyResults = { query: '', products: [], error: false };

export default function ClaimProductPicker({ label, value, onChange, required = false }) {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const [results, setResults] = useState(emptyResults);
  const [manualPack, setManualPack] = useState(false);
  const [savedCatalogItem, setSavedCatalogItem] = useState(null);
  const { companyCode, packages } = value;
  const query = value.name.trim();
  const searching = focused && !value.companyCode && query.length >= 2;
  const products = searching && results.query === query ? results.products : [];
  const waiting = searching && results.query !== query;
  const optionsId = id + '-options';

  useEffect(() => {
    if (!searching) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await searchShopeeClaimProducts(query, controller.signal);
        if (!controller.signal.aborted) setResults({ query, products: response.products, error: false });
      } catch {
        if (!controller.signal.aborted) setResults({ query, products: [], error: true });
      }
    }, 275);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching]);

  useEffect(() => {
    if (!companyCode || packages) return undefined;
    const controller = new AbortController();
    searchShopeeClaimProducts(companyCode, controller.signal)
      .then(({ products }) => {
        if (!controller.signal.aborted) setSavedCatalogItem(products.find((product) => product.companyCode === companyCode));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [companyCode, packages]);

  function choose(product) {
    onChange({ ...product, packaging: '' });
    setManualPack(false);
    setFocused(false);
    setActive(-1);
  }

  function navigate(event) {
    if (event.key === 'Escape' && searching) {
      event.preventDefault();
      event.stopPropagation();
      setFocused(false);
      setActive(-1);
    } else if (products.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? (active + 1) % products.length : active <= 0 ? products.length - 1 : active - 1;
      setActive(next);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && searching && (active >= 0 || waiting || products.length)) {
      event.preventDefault();
      if (products.length) choose(products[active >= 0 ? active : 0]);
    }
  }

  const catalogPacks = packages || (savedCatalogItem?.companyCode === companyCode ? savedCatalogItem?.packages : null);
  const packs = catalogPacks?.length
    ? [...new Set([...catalogPacks, value.packaging].filter(Boolean))]
    : [];
  return (
    <div className="claims-product-picker">
      <label htmlFor={id}>{label}</label>
      <input
        id={id} role="combobox" aria-autocomplete="list" aria-expanded={searching}
        aria-controls={searching ? optionsId : undefined}
        aria-activedescendant={products[active] ? `${id}-option-${active}` : undefined}
        autoComplete="off" maxLength={240} required={required}
        placeholder="ชื่อสินค้า · บาร์โค้ด · รหัส IC"
        value={value.name}
        onChange={(event) => {
          onChange({ name: event.target.value });
          setFocused(true);
          setActive(-1);
          setManualPack(false);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); setActive(-1); }}
        onKeyDown={navigate}
      />
      {searching && (
        <div className="claims-product-results">
          <ul id={optionsId} role="listbox" aria-label={label}>
            {products.map((product, index) => (
              <li key={product.companyCode} id={`${id}-option-${index}`} role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(product)}>
                <strong>{product.name}</strong>
                <small>{[product.companyCode, product.barcode, product.unit].filter(Boolean).join(' · ')}</small>
              </li>
            ))}
          </ul>
          {!products.length && <p role="status">{waiting ? 'กำลังค้นหาสินค้า…' : results.error
            ? 'ค้นหาไม่ได้ตอนนี้ กรอกสินค้าตามฉลากได้'
            : 'ไม่พบสินค้า กรอกสินค้าตามฉลากได้'}</p>}
        </div>
      )}
      {value.companyCode && <p className="claims-product-meta">{[value.companyCode, value.barcode, value.unit].filter(Boolean).join(' · ')}</p>}
      {value.name.trim() && (packs.length && !manualPack ? (
        <label>แพ็ก / หน่วย
          <select value={value.packaging || ''} onChange={(event) => {
            setManualPack(event.target.value === '__manual');
            onChange({ ...value, packaging: event.target.value === '__manual' ? '' : event.target.value });
          }}>
            <option value="">เลือกแพ็กหรือหน่วย (ถ้าทราบ)</option>
            {packs.map((pack) => <option key={pack}>{pack}</option>)}
            <option value="__manual">ระบุแพ็กเอง</option>
          </select>
        </label>
      ) : (
        <label>แพ็ก / หน่วย (ถ้าทราบ)
          <input value={value.packaging || ''} placeholder="เช่น 1 กล่อง 12 ซอง" maxLength={120}
            onChange={(event) => {
              setManualPack(true);
              onChange({ ...value, packaging: event.target.value });
            }} />
        </label>
      ))}
    </div>
  );
}
