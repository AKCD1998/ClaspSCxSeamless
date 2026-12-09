import { Link } from 'react-router-dom';
import Hero from '../components/Hero.jsx';
import ShopeeEmailInboxPanel from '../components/ShopeeEmailInboxPanel.jsx';

export default function ShopeeReportsPage() {
  return (
    <main className="shell shell-single-column">
      <Hero
        title="รายงานอีเมล์จาก Shopee"
        intro="ติดตามอีเมลคำสั่งซื้อ การจัดส่ง การยกเลิก สินค้าหมด และความปลอดภัยจาก Shopee แบบอ่านอย่างเดียว"
      >
        <div className="claims-inbox-links">
          <Link className="action-card" to="/shopee/claims">ศูนย์เคลม</Link>
          <Link className="action-card action-card--primary" to="/shopee/claims?new=1">+ เปิดเคสใหม่</Link>
        </div>
      </Hero>
      <ShopeeEmailInboxPanel />
    </main>
  );
}
