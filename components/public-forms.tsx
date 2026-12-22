'use client';
import Link from 'next/link';
import { useEffect, useState, useRef, type FormEvent } from 'react';
import { createClient } from '@supabase/supabase-js';
import { DurationSelector } from './duration-selector';
import { createBookingAccessToken, extractBookingAccessToken } from '@/lib/booking-access';
import { normalizeBookingPhone, phoneLookupLabel } from '@/lib/booking-phone';
import { dateInZone, estimate, money, formatTime, JOYSTICK_OPTIONS, estimateRoom, isPackageDuration, isRoomDuration, joystickLabel, type Joysticks } from '@/lib/domain';
import type { Settings } from '@/lib/public-data';
type Booking = {
    room?: boolean;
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
}) { return <div className="panel form-panel"><div className="eyebrow">BOOKING / {b.status.toUpperCase()}</div><h2>{b.console}</h2><dl className="details"><dt>Reference</dt><dd className="break-all">{b.reference}</dd><dt>Start</dt><dd>{formatTime(b.start_at, zone)}</dd><dt>End</dt><dd>{formatTime(b.end_at, zone)}</dd>{b.room ? <><dt>Package</dt><dd>Both PS5 stations · 6 shared controllers</dd></> : <><dt>Joysticks</dt><dd>{b.joysticks}</dd></>}<dt>Estimated price</dt><dd>{money(b.estimate)}</dd>{b.actual_due != null && <><dt>Final amount</dt><dd>{money(b.actual_due)} · {b.payment_status}</dd></>}</dl></div>; }
export function BookingForm({ settings: s, enabled, initial, room = false }: {
    settings: Settings;
    enabled: boolean;
    initial: Joysticks;
    room?: boolean;
}) {
    const [date, setDate] = useState(''), [time, setTime] = useState(''), [selectedDuration, setDuration] = useState(60), [joysticks, setJoysticks] = useState<Joysticks>(initial), [availability, setAvailability] = useState<{available: number; controllersAvailable: number; promoPercent:number; key: string} | null>(null), [slotError, setSlotError] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState<{
        booking: Booking;
        phone: string;
        name: string;
    } | null>(null), [revision, setRevision] = useState(0);
    const duration = selectedDuration;
    const [promoInput,setPromoInput]=useState(''), [promo,setPromo]=useState('');
    const slotKey = JSON.stringify([date,time,duration,room,revision,promo]);
    const checked = availability?.key === slotKey ? availability : null;
    const percent=checked?.promoPercent ?? 0;
    const discounted=(amount:number)=>Math.round(amount*(100-percent))/100;
    const stationBlocked = checked !== null && checked.available < (room ? 2 : 1);
    const controllerBlocked = checked !== null && checked.controllersAvailable < (room ? 6 : joysticks);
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
    useEffect(() => { setAvailability(null); setSlotError(''); if (!enabled || !date || !time || !(room ? isRoomDuration(duration) : isPackageDuration(duration)) || result)
        return; const controller = new AbortController(); const timer = setTimeout(() => { post('/api/availability', { date, time, duration, joysticks: 1, room, promo }, controller.signal).then(v => { if (!controller.signal.aborted) setAvailability({available: v.available, controllersAvailable: v.controllersAvailable, promoPercent:v.promoPercent||0, key: slotKey}); }).catch(e => { if (!controller.signal.aborted)
        setSlotError(e.message); }); }, 300); return () => { clearTimeout(timer); controller.abort(); }; }, [date, time, duration, room, enabled, revision, result, slotKey,promo]);
    async function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); if (submitting.current)
        return; submitting.current = true; setBusy(true); setError(''); const data = new FormData(e.currentTarget); try {
        const payload = { name: data.get('name'), phone: data.get('phone'), date, time, duration, joysticks, room, promo, expectedPromo:percent };
        if (!normalizeBookingPhone(payload.phone)) throw Error('Enter a valid phone number.');
        const key = JSON.stringify(payload);
        if (attempt.current?.key !== key && (!checked || stationBlocked || controllerBlocked || slotError)) throw Error('Please choose an available session before booking.');
        if (attempt.current?.key !== key)
            attempt.current = { key, token: createBookingAccessToken() };
        const v = await post('/api/booking', { ...payload, token: attempt.current!.token });
        setResult({ booking: v.booking, name: String(payload.name ?? "").trim(), phone: String(payload.phone ?? "").trim() });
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
        return <div className="split"><ConfirmationCard booking={result.booking} zone={s.timezone}/><div className="panel form-panel"><div className="eyebrow">BOOKING CONFIRMED</div><h3>{result.name ? `Thanks, ${result.name}!` : "Thanks for booking!"}</h3><p>Use the phone number you entered to check your upcoming bookings on the My booking page.</p><label>Your booking phone number<input readOnly value={result.phone}/></label><Link className="btn" href="/confirmation">My booking ↗</Link><button className="btn secondary" onClick={() => { setResult(null); attempt.current = null; setRevision(r => r + 1); }}>Make another booking</button></div></div>;
    }
    return <div className="booking-layout"><form className="panel form-panel" onSubmit={submit}><h3>Session details</h3><div className="actions compact"><Link className={`btn small ${room ? "secondary" : ""}`} href="/book">Single PS5</Link><Link className={`btn small ${room ? "" : "secondary"}`} href="/book?room=1">Entire room · Both PS5s</Link></div>{!enabled && <p className="notice" role="status">Online booking is not open yet. The café must configure its database and opening hours.</p>}<div className="fields"><label>Customer name<input required name="name" minLength={2} maxLength={100} autoComplete="name" placeholder="Your full name"/></label><label>Phone number<input required name="phone" type="tel" autoComplete="tel" minLength={7} maxLength={20} placeholder="Your contact number"/></label><label>Booking date<input type="date" required min={dateInZone(s.timezone)} value={date} onChange={e => setDate(e.target.value)}/></label><label>Starting time ({s.timezone})<input type="time" required value={time} onChange={e => setTime(e.target.value)}/></label><DurationSelector duration={duration} onChange={setDuration} room={room} disabled={busy} price={m => room ? estimateRoom(m) : estimate(m, joysticks)}/>{room ? null : <fieldset className="pz-book-options"><legend>Players per station</legend><div className="pz-option-grid">{JOYSTICK_OPTIONS.map(n => <label className="pz-option" key={n} aria-disabled={checked !== null && (checked.available < 1 || checked.controllersAvailable < n)} style={checked !== null && (checked.available < 1 || checked.controllersAvailable < n) ? {opacity: 0.65, cursor: "not-allowed"} : undefined}><input type="radio" name="joystickChoice" value={n} checked={joysticks === n} disabled={checked !== null && (checked.available < 1 || checked.controllersAvailable < n)} onChange={() => setJoysticks(n)}/><strong>{n} {n===1?"player":"players"}</strong><small>{checked !== null && (checked.available < 1 || checked.controllersAvailable < n) ? "Unavailable for this time" : money(estimate(duration,n))}</small></label>)}</div></fieldset>}</div>{room ? <p className="muted">Both PS5s and all six shared controllers are reserved together.</p> : <p className="muted">Six controllers are shared across both PS5s. Available player options depend on overlapping sessions.</p>}<label>Promotional code (optional)<input value={promoInput} maxLength={24} autoComplete="off" onChange={e=>{setPromoInput(e.target.value.toUpperCase());}} disabled={busy}/></label><div className="actions compact"><button type="button" className="btn secondary small" disabled={busy||!(/^[A-Z0-9_-]{3,24}$/.test(promoInput.trim()))} onClick={()=>{setPromo(promoInput.trim());setRevision(r=>r+1);}}>Apply code</button>{promo&&<button type="button" className="btn secondary small" disabled={busy} onClick={()=>{setPromo('');setPromoInput('');}}>Remove code</button>}</div>{promo&&<p role="status" className={percent?'success':'muted'}>{percent?`${promo}: ${percent}% off the selected session.`:slotError?`Code not applied. ${slotError}`:`Checking ${promo} for this time…`}</p>}<p className="muted">Your phone number lets you check upcoming bookings without a login. Anyone who knows it can see limited session information.</p>{error && <p className="error" role="alert">{error}</p>}<button className="btn" disabled={!enabled || busy || ((!checked || stationBlocked || controllerBlocked || !!slotError) && !attempt.current)} type="submit">{busy ? 'Reserving…' : 'Confirm booking ↗'}</button></form><aside className="panel form-panel summary"><div className="eyebrow">YOUR SESSION</div><h3>Estimated total</h3><div className="price">{money(discounted(room ? estimateRoom(duration) : estimate(duration, joysticks)))}</div>{percent>0&&<p className="success">{percent}% discount · regular total {money(room ? estimateRoom(duration) : estimate(duration, joysticks))}</p>}<p>{duration} minutes · {room ? "Both PS5 stations" : joystickLabel(joysticks)}</p><hr /><div role="status" aria-live="polite">{slotError ? <p className="error">{slotError}</p> : checked === null ? <p className="muted">{date && time && enabled ? 'Checking availability…' : 'Select a time to check both consoles.'}</p> : stationBlocked ? <p className="error">{room ? "The entire room is unavailable. Both PS5s must be free." : "Both consoles are unavailable."}</p> : controllerBlocked ? <p className="error">Only {checked.controllersAvailable} controllers are available for the full selected period. Choose fewer players or another time.</p> : <p className="success">{checked.available} of 2 consoles available · {checked.controllersAvailable} shared controllers available for this period.</p>}</div><p>{room ? "Both consoles reserved together under one booking." : "Console assigned automatically."} The summary reflects any applied promotional code. Duration and player options show standard rates. The selected package price applies for the full session; an early end is prorated from that package. Sessions start and end automatically. No online payment is collected.</p></aside></div>;
}
type PhoneBooking = { room: boolean; start_at: string; end_at: string; status: string };
export function ConfirmationForm({ zone }: { zone: string }) {
    const [phone, setPhone] = useState(''), [result, setResult] = useState<PhoneBooking[] | null>(null), [legacy, setLegacy] = useState<Booking | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const pending = useRef(false);
    async function lookup(value: string, oldLink = false) {
        if (pending.current) return;
        pending.current = true; setBusy(true); setError(''); setResult(null); setLegacy(null);
        try {
            if (oldLink) {
                const access = extractBookingAccessToken(value);
                if (!access) throw Error('Invalid private booking link. Use your phone number instead.');
                const v = await post('/api/confirmation', { token: access });
                setLegacy(v.booking);
            } else {
                const number = normalizeBookingPhone(value);
                if (!number) throw Error('Enter a valid phone number.');
                const v = await post('/api/confirmation', { phone: number });
                setResult(v.bookings);
            }
        } catch (e) { setError(e instanceof Error ? e.message : 'Lookup failed.'); }
        finally { pending.current = false; setBusy(false); }
    }
    useEffect(() => { const t = window.location.hash.slice(1); if (t) { window.history.replaceState(null,'',window.location.pathname+window.location.search); void lookup(t, true); } }, []);
    return <div className="booking-layout"><form className="panel form-panel" onSubmit={e => { e.preventDefault(); void lookup(phone); }}><h3>Find your bookings</h3><label>Phone number<input required type="tel" value={phone} onChange={e => setPhone(e.target.value)} autoComplete="tel" maxLength={24} placeholder="077 123 4567" disabled={busy}/></label><button className="btn" disabled={busy}>{busy ? 'Checking…' : 'Find my bookings'}</button><p className="muted">Enter the phone number used when booking. For completed sessions or payment details, contact café staff.</p>{error && <p role="alert" className="error">{error}</p>}</form><div aria-live="polite">{legacy && <ConfirmationCard booking={legacy} zone={zone}/>} {result !== null && (result.length === 0 ? <div className="panel form-panel"><p>No upcoming or active bookings found for this number.</p></div> : <><h3>Your sessions</h3>{result.map((b,i)=><div className="panel form-panel" key={`${b.start_at}-${i}`}><div className="eyebrow">{phoneLookupLabel(b.status)}</div><h3>{b.room?'Entire room':'Single PS5'}</h3><dl className="details"><dt>Start</dt><dd>{formatTime(b.start_at,zone)}</dd><dt>End</dt><dd>{formatTime(b.end_at,zone)}</dd></dl></div>)}</>)}</div></div>;
}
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
