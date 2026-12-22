'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { money, JOYSTICK_OPTIONS, estimate, type Joysticks } from '@/lib/domain';
import { DurationSelector } from './duration-selector';
import { useFormStatus } from 'react-dom';
export function Refresh() { const router = useRouter(); useEffect(() => { const id = setInterval(() => { if (document.visibilityState === 'visible' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName || ''))
    router.refresh(); }, 5000); return () => clearInterval(id); }, [router]); return null; }
export function WalkinDuration({consoleId}: {consoleId: number}) {
    const [duration,setDuration]=useState(60);
    const [players,setPlayers]=useState<Joysticks>(1);
    const [capacity,setCapacity]=useState<{duration:number;count:number}|null>(null);
    const [availabilityError,setAvailabilityError]=useState('');
    useEffect(()=>{
        let controller:AbortController|undefined;
        const load=()=>{controller?.abort();const request=new AbortController();controller=request;
            fetch(`/api/admin/controller-availability?console=${consoleId}&duration=${duration}`,{cache:'no-store',signal:request.signal})
                .then(async res=>{const v=await res.json();if(!res.ok)throw Error(v.error||'Availability check failed.');return v;})
                .then(v=>{if(!request.signal.aborted){setCapacity({duration,count:v.controllersAvailable});setAvailabilityError('');}})
                .catch(e=>{if(!request.signal.aborted){setCapacity(null);setAvailabilityError(e.message);}});
        };
        setCapacity(null);setAvailabilityError('');load();const timer=setInterval(load,10000);
        return ()=>{clearInterval(timer);controller?.abort();};
    },[consoleId,duration]);
    const count=capacity?.duration===duration?capacity.count:null;
    return <><div className="fields"><label>Players<select name="joysticks" value={players} onChange={e=>setPlayers(Number(e.target.value) as Joysticks)}>{JOYSTICK_OPTIONS.map(n=><option key={n} value={n} disabled={count!==null&&n>count}>{n} {n===1?'player':'players'}{count!==null&&n>count?' — unavailable':''}</option>)}</select></label><DurationSelector duration={duration} onChange={setDuration} price={m=>estimate(m,players)}/><input type="hidden" name="duration" value={duration}/></div><p role="status" className={availabilityError||count!==null&&players>count?"error":"muted"}>{availabilityError|| (count===null?"Checking shared controller availability…":players>count?`Only ${count} controllers available for this duration. Choose fewer players.`:`${count} of 6 shared controllers available for this duration.`)}</p><p>Package total: <strong>{money(estimate(duration,players))}</strong></p><p className="muted">Starts now and ends automatically after the selected duration.</p><Submit disabled={count===null||players>count||!!availabilityError}>Start walk-in</Submit></>;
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
export function Submit({ children, kind = 'small', confirm, disabled = false }: {
    children: React.ReactNode;
    kind?: string;
    confirm?: string;
    disabled?: boolean;
}) { const { pending } = useFormStatus(); return <button className={`btn ${kind}`} type="submit" disabled={pending || disabled} onClick={e => { if (confirm && !window.confirm(confirm))
    e.preventDefault(); }}>{pending ? 'Saving…' : children}</button>; }
