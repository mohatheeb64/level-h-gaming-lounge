'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { money, DURATION_OPTIONS, JOYSTICK_OPTIONS, estimate, type Joysticks } from '@/lib/domain';
import { useFormStatus } from 'react-dom';
export function Refresh() { const router = useRouter(); useEffect(() => { const id = setInterval(() => { if (document.visibilityState === 'visible' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || ''))
    router.refresh(); }, 5000); return () => clearInterval(id); }, [router]); return null; }
export function WalkinDuration() {
    const [duration,setDuration]=useState<30|60>(60);
    const [players,setPlayers]=useState<Joysticks>(1);
    return <><div className="fields"><label>Players<select name="joysticks" value={players} onChange={e=>setPlayers(Number(e.target.value) as Joysticks)}>{JOYSTICK_OPTIONS.map(n=><option key={n} value={n}>{n} {n===1?'player':'players'}</option>)}</select></label><label>Duration<select name="duration" value={duration} onChange={e=>setDuration(Number(e.target.value) as 30|60)}>{DURATION_OPTIONS.map(m=><option key={m} value={m}>{m===30?'30 minutes':'1 hour'}</option>)}</select></label></div><p>Package total: <strong>{money(estimate(duration,players))}</strong></p></>;
}
export function LiveClock({ start, rate, cutoff }: { start: string; rate: number; cutoff: string | null; }) {
    const [now,setNow]=useState<number|null>(null); const router=useRouter();
    useEffect(()=>{const tick=()=>setNow(Date.now());tick();const id=setInterval(tick,1000);return()=>clearInterval(id);},[]);
    const ended=now!==null && cutoff!==null && now>=Date.parse(cutoff);
    useEffect(()=>{if(ended)router.refresh();},[ended,router]);
    if(now===null)return <p>Calculating session…</p>;
    const startMs=Date.parse(start), endMs=cutoff?Date.parse(cutoff):now;
    const sec=Math.max(0,Math.floor((Math.min(now,endMs)-startMs)/1000));
    const remaining=Math.max(0,Math.ceil((endMs-now)/1000));
    const fmt=(n:number)=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');
    const due=ended?rate*(endMs-startMs)/3600000:rate*sec/3600;
    return <div className="live-clock"><strong>{fmt(remaining)}</strong><span>Time remaining · {money(due)} {ended?'final due':'estimated accrued'}</span><small>Elapsed: {fmt(sec)}</small>{ended&&<p className="success" role="status">Time is up — finalizing automatically.</p>}</div>;
}
export function Submit({ children, kind = 'small', confirm }: {
    children: React.ReactNode;
    kind?: string;
    confirm?: string;
}) { const { pending } = useFormStatus(); return <button className={`btn ${kind}`} type="submit" disabled={pending} onClick={e => { if (confirm && !window.confirm(confirm))
    e.preventDefault(); }}>{pending ? 'Saving…' : children}</button>; }
