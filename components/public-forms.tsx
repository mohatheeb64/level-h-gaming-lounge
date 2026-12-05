'use client';
import { useEffect, useState, useRef, type FormEvent } from 'react';
import { createClient } from '@supabase/supabase-js';
import { dateInZone, estimate, money, formatTime, JOYSTICK_OPTIONS, DURATION_OPTIONS, isPackageDuration, joystickLabel, type Joysticks } from '@/lib/domain';
import type { Settings } from '@/lib/public-data';
type Booking = {
    reference: string;
    console: string;
    start_at: string;
    end_at: string;
    joysticks: number;
    status: string;
    estimate: number;
    actual_due?: number | null;
    payment_status?: string | null;
};
async function post(path: string, data: unknown, signal?: AbortSignal) { const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), cache: 'no-store', signal }); const out = await res.json(); if (!res.ok)
    throw Error(out.error || 'Request failed.'); return out; }
function ConfirmationCard({ booking: b, zone }: {
    booking: Booking;
    zone: string;
}) { return <div className="panel form-panel"><div className="eyebrow">BOOKING / {b.status.toUpperCase()}</div><h2>{b.console}</h2><dl className="details"><dt>Reference</dt><dd className="break-all">{b.reference}</dd><dt>Start</dt><dd>{formatTime(b.start_at, zone)}</dd><dt>End</dt><dd>{formatTime(b.end_at, zone)}</dd><dt>Joysticks</dt><dd>{b.joysticks}</dd><dt>Estimated price</dt><dd>{money(b.estimate)}</dd>{b.actual_due != null && <><dt>Final amount</dt><dd>{money(b.actual_due)} · {b.payment_status}</dd></>}</dl></div>; }
export function BookingForm({ settings: s, enabled, initial }: {
    settings: Settings;
    enabled: boolean;
    initial: Joysticks;
}) {
    const [date, setDate] = useState(''), [time, setTime] = useState(''), [duration, setDuration] = useState(60), [joysticks, setJoysticks] = useState<Joysticks>(initial), [availability, setAvailability] = useState<number | null>(null), [slotError, setSlotError] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<{
        booking: Booking;
        token: string;
    } | null>(null), [copy, setCopy] = useState(''), [revision, setRevision] = useState(0);
    const submitting = useRef(false), attempt = useRef<{
        key: string;
        token: string;
    } | null>(null);
    useEffect(() => setDate(dateInZone(s.timezone)), [s.timezone]);
    useEffect(() => { if (!enabled)
        return; const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; let cleanup = () => { }; if (url && key) {
        const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const ch = db.channel('public-availability').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'availability_revision' }, () => setRevision(r => r + 1)).subscribe();
        cleanup = () => { void db.removeChannel(ch); };
    } const interval = setInterval(() => setRevision(r => r + 1), 15000); const focus = () => setRevision(r => r + 1); window.addEventListener('focus', focus); return () => { cleanup(); clearInterval(interval); window.removeEventListener('focus', focus); }; }, [enabled]);
    useEffect(() => { setAvailability(null); setSlotError(''); if (!enabled || !date || !time || !isPackageDuration(duration) || result)
        return; const controller = new AbortController(); const timer = setTimeout(() => { post('/api/availability', { date, time, duration, joysticks }, controller.signal).then(v => setAvailability(v.available)).catch(e => { if (!controller.signal.aborted)
        setSlotError(e.message); }); }, 300); return () => { clearTimeout(timer); controller.abort(); }; }, [date, time, duration, joysticks, enabled, revision, result]);
    async function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); if (submitting.current)
        return; submitting.current = true; setBusy(true); setError(''); const data = new FormData(e.currentTarget); try {
        const payload = { name: data.get('name'), phone: data.get('phone'), date, time, duration, joysticks };
        const key = JSON.stringify(payload);
        if (attempt.current?.key !== key)
            attempt.current = { key, token: Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('') };
        const v = await post('/api/booking', { ...payload, token: attempt.current!.token });
        setResult(v);
    }
    catch (e) {
        setError(e instanceof Error ? e.message : 'Booking failed.');
        setRevision(r => r + 1);
    }
    finally {
        setBusy(false);
        submitting.current = false;
    } }
    if (result) {
        const link = typeof window !== 'undefined' ? `${window.location.origin}/confirmation#${result.token}` : `/confirmation#${result.token}`;
        return <div className="split"><ConfirmationCard booking={result.booking} zone={s.timezone}/><div className="panel form-panel"><h3>Save your private booking link</h3><p>Anyone with this link can view this booking. Keep it private. No account is needed.</p><input readOnly value={link} aria-label="Private booking link" onFocus={e => e.target.select()}/><button className="btn" onClick={async () => { try {
            await navigator.clipboard.writeText(link);
            setCopy('Copied.');
        }
        catch {
            setCopy('Select and copy the link manually.');
        } }}>Copy private link</button><p role="status">{copy}</p><button className="btn secondary" onClick={() => { setResult(null); attempt.current = null; setCopy(''); setRevision(r => r + 1); }}>Make another booking</button></div></div>;
    }
    return <div className="booking-layout"><form className="panel form-panel" onSubmit={submit}><h3>Session details</h3>{!enabled && <p className="notice" role="status">Online booking is not open yet. The café must configure its database and opening hours.</p>}<div className="fields"><label>Customer name<input required name="name" minLength={2} maxLength={100} autoComplete="name" placeholder="Your full name"/></label><label>Phone number<input required name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={20} placeholder="Your contact number"/></label><label>Booking date<input type="date" required min={dateInZone(s.timezone)} value={date} onChange={e => setDate(e.target.value)}/></label><label>Starting time ({s.timezone})<input type="time" required value={time} onChange={e => setTime(e.target.value)}/></label><label>Duration<select required value={duration} onChange={e => setDuration(Number(e.target.value))}>{DURATION_OPTIONS.map(m=><option key={m} value={m}>{m===30?"30 minutes":"1 hour"}</option>)}</select></label><fieldset className="pz-book-options"><legend>Players per station</legend><div className="pz-option-grid">{JOYSTICK_OPTIONS.map(n => <label className="pz-option" key={n}><input type="radio" name="joystickChoice" value={n} checked={joysticks === n} onChange={() => setJoysticks(n)}/><strong>{n} {n===1?"player":"players"}</strong><small>{money(estimate(duration,n))}</small></label>)}</div></fieldset></div><p className="muted">Your phone number is only used by café staff to manage your reservation.</p>{error && <p className="error" role="alert">{error}</p>}<button className="btn" disabled={!enabled || busy || (availability === 0 && !attempt.current)} type="submit">{busy ? 'Reserving…' : 'Confirm booking ↗'}</button></form><aside className="panel form-panel summary"><div className="eyebrow">YOUR SESSION</div><h3>Estimated total</h3><div className="price">{money(estimate(duration, joysticks))}</div><p>{duration} minutes · {joystickLabel(joysticks)}</p><hr /><div role="status" aria-live="polite">{slotError ? <p className="error">{slotError}</p> : availability === null ? <p className="muted">{date && time && enabled ? 'Checking availability…' : 'Select a time to check both consoles.'}</p> : availability === 0 ? <p className="error">Both consoles are unavailable.</p> : <p className="success">{availability} of 2 consoles available for this period.</p>}</div><p>Console assigned automatically. The selected package price applies for the full session; an early end is prorated from that package. Sessions start and end automatically. No online payment is collected.</p></aside></div>;
}
export function ConfirmationForm({ zone }: {
    zone: string;
}) { const [token, setToken] = useState(''), [result, setResult] = useState<Booking | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false); async function lookup(value: string) { setBusy(true); setError(''); setResult(null); try {
    const v = await post('/api/confirmation', { token: value.trim() });
    setResult(v.booking);
}
catch (e) {
    setError(e instanceof Error ? e.message : 'Lookup failed.');
}
finally {
    setBusy(false);
} } useEffect(() => { const t = window.location.hash.slice(1); if (t) {
    setToken(t);
    void lookup(t);
} }, []); return <div className="booking-layout"><form className="panel form-panel" onSubmit={e => { e.preventDefault(); void lookup(token); }}><label>Private access code<input required value={token} onChange={e => setToken(e.target.value)} autoComplete="off" spellCheck={false} minLength={64} maxLength={64}/></label><button className="btn" disabled={busy}>{busy ? 'Checking…' : 'View booking'}</button>{error && <p role="alert" className="error">{error}</p>}</form>{result && <ConfirmationCard booking={result} zone={zone}/>}</div>; }
export function ContactForm({ enabled }: {
    enabled: boolean;
}) { const [busy, setBusy] = useState(false), [status, setStatus] = useState(''), [failed, setFailed] = useState(false); async function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const form = e.currentTarget; setBusy(true); setStatus(''); try {
    await post('/api/contact', Object.fromEntries(new FormData(form)));
    setFailed(false);
    setStatus('Your message has been saved for café staff.');
    form.reset();
}
catch (e) {
    setFailed(true);
    setStatus(e instanceof Error ? e.message : 'Message failed.');
}
finally {
    setBusy(false);
} } return <form className="panel form-panel" onSubmit={submit}><h3>Send a message</h3><label>Name<input name="name" required minLength={2} maxLength={100}/></label><label>Email<input name="email" type="email" required maxLength={254}/></label><label>Message<textarea name="message" required minLength={10} maxLength={2000} rows={5}/></label><button className="btn" disabled={!enabled || busy}>{busy ? 'Sending…' : 'Send message ↗'}</button>{!enabled && <p className="notice">Contact service is not configured yet.</p>}{status && <p className={failed ? 'error' : 'success'} role="status">{status}</p>}</form>; }
