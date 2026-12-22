'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
type Station = {
    id: number;
    status: 'available' | 'occupied' | 'reserved' | 'closed';
};
export function StationCards() { const [stations, setStations] = useState<Station[]>([]); useEffect(() => { let alive = true; let controller: AbortController | undefined; async function update() { controller?.abort(); controller = new AbortController(); const current = controller; try {
    const response = await fetch('/api/status', { cache: 'no-store', signal: current.signal });
    if (!response.ok)
        throw Error();
    const data = await response.json();
    if (alive && !current.signal.aborted)
        setStations(data.stations || []);
}
catch {
    if (alive && !current.signal.aborted)
        setStations([]);
} } void update(); const timer = setInterval(() => void update(), 15000); const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; let cleanup = () => { }; if (url && key) {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const ch = db.channel('home-status').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'availability_revision' }, () => void update()).subscribe();
    cleanup = () => { void db.removeChannel(ch); };
} return () => { alive = false; controller?.abort(); clearInterval(timer); cleanup(); }; }, []); return <div className="station-grid">{[1, 2].map(n => { const status = stations.find(x => x.id === n)?.status; return <article className="panel station" key={n}><img src="/images/console.svg" alt="PS5 console concept illustration"/><div className="row-between"><h3>PS5 {n}</h3><span className={`tag ${status === 'occupied' || status === 'closed' ? 'busy' : status || ''}`}>{status ? `${status[0].toUpperCase()}${status.slice(1)} now` : 'Status unavailable'}</span></div><p>Auto assigned · Up to four joysticks. <small>Concept illustration.</small></p></article>; })}</div>; }
