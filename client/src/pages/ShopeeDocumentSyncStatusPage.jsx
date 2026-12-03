import { useLocation, useSearchParams } from 'react-router-dom';
import Hero from '../components/Hero.jsx';
import ShopeeDocumentSyncStatusPanel from '../components/ShopeeDocumentSyncStatusPanel.jsx';
import ShopeeDocumentDetail from '../components/ShopeeDocumentDetail.jsx';

export default function ShopeeDocumentSyncStatusPage() {
  const { state } = useLocation();
  const [params] = useSearchParams();
  const jobId = params.get('job');
  const shop = params.get('shop');
  const report = params.get('report');
  const date = params.get('date');
  const showDetail = jobId || (shop && report && date);
  return (
    <main className="shell shell-single-column shopee-document-sync-shell">
      {!showDetail && <Hero
        title="สถานะเอกสาร Shopee"
        intro="ตรวจสถานะรายงานของแต่ละร้าน แล้วกดไอคอนเพื่อเปิดเอกสารหรือดูผลตรวจ"
      />}
      {showDetail ? (
        <ShopeeDocumentDetail date={date} jobId={jobId} report={report} shop={shop} snapshot={state} />
      ) : <ShopeeDocumentSyncStatusPanel />}
    </main>
  );
}
