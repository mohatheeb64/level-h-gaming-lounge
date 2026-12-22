'use client';
import { DURATION_STEP, MAX_DURATION, durationLabel, money } from '@/lib/domain';
export function DurationSelector({duration,onChange,room=false,disabled=false,price}:{duration:number;onChange:(n:number)=>void;room?:boolean;disabled?:boolean;price:(n:number)=>number}) {
 const min=room?60:30;
 return <fieldset className="pz-book-options" disabled={disabled} style={{minWidth:0}}><legend>Session duration</legend>
 <div style={{display:'grid',gridTemplateColumns:'48px minmax(0,1fr) 48px',alignItems:'center',gap:8,padding:12,border:'1px solid rgba(148,163,184,.35)',borderRadius:12}}>
 <button type="button" className="btn secondary" aria-label="Decrease duration by 30 minutes" disabled={disabled||duration<=min} onClick={()=>onChange(Math.max(min,duration-DURATION_STEP))} style={{width:48,minWidth:0,padding:0,minHeight:48,fontSize:24}}>−</button>
 <div aria-live="polite" aria-atomic="true" style={{textAlign:'center',minWidth:0}}><strong style={{fontSize:'1.2rem',display:'block'}}>{durationLabel(duration)}</strong><small>{money(price(duration))}</small></div>
 <button type="button" className="btn secondary" aria-label="Increase duration by 30 minutes" disabled={disabled||duration>=MAX_DURATION} onClick={()=>onChange(Math.min(MAX_DURATION,duration+DURATION_STEP))} style={{width:48,minWidth:0,padding:0,minHeight:48,fontSize:24}}>+</button>
 </div>
 <small>Adjust in 30-minute steps · {room?'1 hour':'30 min'} minimum · 6 hours maximum{room?' · Both PS5s':''}</small></fieldset>;
}
