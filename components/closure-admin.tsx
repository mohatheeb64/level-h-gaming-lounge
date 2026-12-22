'use client';
import { useActionState, useState } from 'react';
import { manageClosure, type ClosureResult } from '@/app/admin/closure-actions';
import { closureState, type CafeClosure } from '@/lib/closure-domain';
import { formatTime } from '@/lib/domain';
const initial: ClosureResult = { message:'', count:0, conflicts:[], ok:false };
export function ClosureAdmin({ closure, zone, available }: { closure: CafeClosure | null; zone: string; available: boolean }) {
    const [state, action, pending] = useActionState(manageClosure, initial);
    const [startMode,setStartMode] = useState('now');
    const [endMode,setEndMode] = useState('manual');
    const [start,setStart] = useState(''), [end,setEnd] = useState(''), [reason,setReason] = useState('');
    const status = closureState(closure);
    return <section id="closure" className="admin-section"><h2>Café status & closures</h2>
        {!available ? <p className="error">Closure controls unavailable. Apply the v2.5 SQL migration and refresh.</p> : <article className="panel form-panel">
        <div className="row-between"><h3>{status === 'closed' ? 'Temporarily closed' : status === 'scheduled' ? 'Closure scheduled' : 'No temporary closure'}</h3><span className={`tag ${status==='closed'?'busy':status==='scheduled'?'reserved':'available'}`}>{status==='open'?'NORMAL HOURS':status.toUpperCase()}</span></div>
        {closure && status !== 'open' && <div className="notice"><p>{closure.reason}</p><p>From {formatTime(closure.start_at,zone)} · {closure.end_at ? `Until ${formatTime(closure.end_at,zone)}` : 'Until manually reopened'}</p><form action={action}><button className="btn secondary small" name="mode" value="reopen" type="submit" disabled={pending} onClick={e=>{if(!window.confirm('Remove the closure? Normal opening hours will apply.'))e.preventDefault();}}>{status==='scheduled'?'Cancel scheduled closure':'Reopen café'}</button></form></div>}
        <form action={action} className="form-panel plain">
            <p className="muted">One temporary closure at a time. Saving a new period replaces the existing closure. Times use {zone}. Normal daily hours still apply after reopening.</p>
            <label>Closure starts<select name="start_mode" value={startMode} onChange={e=>setStartMode(e.target.value)}><option value="now">Close now</option><option value="scheduled">Schedule a closure</option></select></label>
            {startMode==='scheduled' && <label>Closing date and time<input name="start" type="datetime-local" value={start} onChange={e=>setStart(e.target.value)} required/></label>}
            <label>Reopening<select name="end_mode" value={endMode} onChange={e=>setEndMode(e.target.value)}><option value="manual">Reopen manually</option><option value="scheduled">Automatically reopen</option></select></label>
            {endMode==='scheduled' && <label>Reopening date and time<input name="end" type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)} required/></label>}
            <label>Public announcement<textarea name="reason" value={reason} onChange={e=>setReason(e.target.value)} required maxLength={300} rows={3} placeholder="We are temporarily closed for maintenance. Sorry for the inconvenience."/></label>
            <p className="muted">New online and walk-in bookings cannot overlap the closure. Existing reservations and payments are never automatically cancelled or deleted.</p>
            <div className="actions compact"><button type="submit" className="btn secondary" name="mode" value="preview" disabled={pending}>Check affected bookings</button><button type="submit" className="btn" name="mode" value="save" disabled={pending} onClick={e=>{if(!window.confirm('Save this closure and publish the announcement? Any overlapping reservations will prevent saving.'))e.preventDefault();}}>{pending?'Checking…':'Save closure'}</button></div>
        </form>
        {state.message && <p role="status" className={state.ok?'success notice':'error notice'}>{state.message}</p>}
        {state.conflicts.length>0 && <div className="table-scroll"><table><thead><tr><th>Reservation</th><th>Time</th><th>Status</th></tr></thead><tbody>{state.conflicts.map(c=><tr key={c.reference}><td>{c.customer_name || 'Walk-in'}<small>{c.reference}</small><small>{c.room?'Entire room':`PS5 ${c.console_id}`}</small></td><td>{formatTime(c.start_at,zone)}<small>to {formatTime(c.end_at,zone)}</small></td><td>{c.status}</td></tr>)}</tbody></table>{state.count>state.conflicts.length && <p>Showing first {state.conflicts.length} of {state.count} conflicts.</p>}<a href="#bookings">Review bookings & payments</a></div>}
        </article>}
    </section>;
}
