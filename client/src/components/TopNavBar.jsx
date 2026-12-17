import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

export const SHOPEE_DOCUMENT_STATUS = {
  to: '/shopee/document-sync-status', end: false, label: 'สถานะเอกสาร Shopee',
};
export const SHOPEE_CLAIMS = { to: '/shopee/claims', end: false, label: 'ศูนย์เคลม' };
export const SHOPEE_PACKING = { to: '/shopee/packing', end: false, label: 'ตรวจแพ็กออเดอร์' };

export const NAV_GROUPS = [
  {
    key: 'seamless',
    label: 'Seamless X GAS',
    basePath: '/',
    items: [
      { to: '/', end: true, label: 'อัปโหลด Seamless X GAS' },
      { to: '/history', end: false, label: 'ประวัติ' },
    ],
  },
  {
    key: 'shopee',
    label: 'Shopee',
    basePath: '/shopee',
    items: [
      { to: '/shopee/upload', end: false, label: 'อัปโหลดยอดขาย' },
      { to: '/shopee/inbox', end: false, label: 'รายงานอีเมล์จาก Shopee' },
      SHOPEE_CLAIMS,
      { to: '/shopee/orders', end: false, label: 'ไทม์ไลน์คำสั่งซื้อ' },
      SHOPEE_PACKING,
      { to: '/shopee/sales-summary', end: false, label: 'สรุปยอดขายสินค้า' },
      SHOPEE_DOCUMENT_STATUS,
      { to: '/accounting/print-bundle', end: false, label: 'ชุดเอกสารบัญชี/ปริ้น' },
      { to: '/shopee/history', end: false, label: 'ประวัติ' },
    ],
  },
  {
    key: 'pharmcare',
    label: 'Pharm Care',
    basePath: '/pharmcare',
    items: [
      { to: '/pharmcare/upload', end: false, label: 'อัปโหลดข้อมูล Pharm Care' },
      { to: '/pharmcare/inbox', end: false, label: 'รายงานอีเมล์จาก Pharm Care' },
      { to: '/pharmcare/history', end: false, label: 'ประวัติ' },
    ],
  },
];

function isGroupActive(group, pathname) {
  if (group.basePath === '/') {
    return pathname === '/' || pathname === '/history';
  }

  return pathname.startsWith(group.basePath)
    || (group.key === 'shopee' && pathname.startsWith('/accounting'));
}

export default function TopNavBar({ onLogout, colorMode = 'light', onToggleColorMode, shopeeScoped = false }) {
  const [openGroupKey, setOpenGroupKey] = useState('');
  const containerRef = useRef(null);
  const location = useLocation();

  useEffect(() => {
    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpenGroupKey('');
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setOpenGroupKey('');
  }, [location.pathname]);

  return (
    <header className="top-navbar">
      <div className="top-navbar-inner">
        <div className="top-navbar-brand">
          <span className="top-navbar-logo">SC</span>
          <div className="top-navbar-brand-text">
            <span className="top-navbar-brand-title">ระบบจัดการเอกสารหน้าร้าน-บัญชี</span>
            <span className="top-navbar-brand-subtitle">Excel Formatter</span>
          </div>
        </div>

        <nav className="top-navbar-nav" aria-label="เมนูหลัก" ref={containerRef}>
          {shopeeScoped ? [SHOPEE_DOCUMENT_STATUS, SHOPEE_CLAIMS].map(({ to, label }) => (
            <NavLink className="top-navbar-link" key={to} to={to}>{label}</NavLink>
          )) : NAV_GROUPS.map((group) => {
            const isActive = isGroupActive(group, location.pathname);
            const isOpen = openGroupKey === group.key;

            return (
              <div className="top-navbar-dropdown" key={group.key}>
                <button
                  className="top-navbar-link top-navbar-dropdown-trigger"
                  aria-expanded={isOpen}
                  aria-haspopup="true"
                  data-active={isActive}
                  type="button"
                  onClick={() => setOpenGroupKey((value) => (value === group.key ? '' : group.key))}
                >
                  {group.label}
                  <span className="top-navbar-dropdown-caret" aria-hidden="true">
                    ▾
                  </span>
                </button>

                {isOpen ? (
                  <div className="top-navbar-dropdown-menu" role="menu">
                    {group.items.map((item) => (
                      <NavLink
                        className="top-navbar-dropdown-item"
                        end={item.end}
                        key={item.to}
                        role="menuitem"
                        to={item.to}
                      >
                        {item.label}
                      </NavLink>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        <div className="top-navbar-actions">
          {onToggleColorMode ? (
            <button
              aria-label={colorMode === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
              className="top-navbar-theme-toggle"
              onClick={onToggleColorMode}
              type="button"
            >
              {colorMode === 'dark' ? '☀️ โหมดสว่าง' : '🌙 โหมดมืด'}
            </button>
          ) : null}
          {onLogout ? (
            <button className="top-navbar-logout" onClick={onLogout} type="button">
              ออกจากระบบ
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
