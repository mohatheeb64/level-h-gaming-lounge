import type { ReactNode } from 'react';
import { DeveloperCredit } from '@/components/developer-credit';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <>
    {children}
    <footer className="report-no-print print:hidden" style={{ borderTop: '1px solid var(--line, #2b2b40)', background: 'var(--bg, #0b0b14)', padding: '16px 20px', textAlign: 'center', color: 'var(--muted, #a3a3b8)', fontSize: 12 }}>
      <p>© {new Date().getFullYear()} Level H Gaming Lounge. All rights reserved.</p>
      <DeveloperCredit/>
    </footer>
  </>;
}
