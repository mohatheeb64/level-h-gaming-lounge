'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/domain';
import { useFormStatus } from 'react-dom';
export function Refresh() { const router = useRouter(); useEffect(() => { const id = setInterval(() => { if (document.visibilityState === 'visible' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || ''))
    router.refresh(); }, 15000); return () => clearInterval(id); }, [router]); return null; }
export function LiveClock({ start, rate, cutoff }: {
    start: string;
    rate: number;
    cutoff: string | null;
}) { const [now, setNow] = useState<number | null>(null); useEffect(() => { const tick = () => setNow(Date.now()); tick(); const id = setInterval(tick, 1000); return () => clearInterval(id); }, []); if (now === null)
    return <p>Calculating session…</p>; const sec = Math.max(0, Math.floor((now - Date.parse(start)) / 1000)); const fmt = [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(n => String(n).padStart(2, '0')).join(':'); return <div className="live-clock"><strong>{fmt}</strong><span>{money(sec * rate / 3600)} estimated due</span>{cutoff && now >= Date.parse(cutoff) && <p className="error" role="status">Reserved limit reached — end session now.</p>}</div>; }
export function Submit({ children, kind = 'small', confirm }: {
    children: React.ReactNode;
    kind?: string;
    confirm?: string;
}) { const { pending } = useFormStatus(); return <button className={`btn ${kind}`} type="submit" disabled={pending} onClick={e => { if (confirm && !window.confirm(confirm))
    e.preventDefault(); }}>{pending ? 'Saving…' : children}</button>; }
