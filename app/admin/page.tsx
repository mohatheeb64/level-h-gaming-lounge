import Link from 'next/link';
import { requireAdmin, service } from '@/lib/supabase';
import { formatTime, money, joystickLabel } from '@/lib/domain';
import { Logo } from '@/components/site';
import { LiveClock, Refresh, Submit, WalkinDuration } from '@/components/admin-live';
import { SessionEndAlert } from '@/components/session-end-alert';
import { MobilePush } from '@/components/mobile-push';
import { mutate, logout } from './actions';
import type { Settings, Gallery } from '@/lib/public-data';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Management dashboard', manifest: '/mobile/manifest.webmanifest', robots: { index: false, follow: false } };
type Booking = {
    id: string;
    reference: string;
    console_id: number;
    source: string;
    customer_name: string | null;
    phone: string | null;
    start_at: string;
    end_at: string | null;
    joysticks: number;
    hourly_rate: number;
    status: string;
};
type Session = {
    id: string;
    booking_id: string;
    console_id: number;
    started_at: string;
    ended_at: string | null;
    total_due: number | null;
};
type Payment = {
    session_id: string;
    amount: number;
    status: string;
    paid_at: string | null;
};
type Msg = {
    id: string;
    name: string;
    email: string;
    message: string;
    is_read: boolean;
    created_at: string;
};
type Report = {
    today: number;
    week: number;
    month: number;
    one: number;
    two: number;
    three: number;
    four: number;
    unpaid: number;
    completed: number;
};
function Action({ op, id, children, confirm }: {
    op: string;
    id: string;
    children: React.ReactNode;
    confirm?: string;
}) { return <form action={mutate}><input type="hidden" name="op" value={op}/><input type="hidden" name="id" value={id}/><Submit kind={`small ${op === 'cancel' || op === 'gallery_delete' || op === 'end_early' ? 'danger' : 'secondary'}`} confirm={confirm}>{children}</Submit></form>; }
function ImageForm({ image }: {
    image?: Gallery;
}) { return <form action={mutate} className="panel form-panel"><input type="hidden" name="op" value="gallery_save"/><input type="hidden" name="id" value={image?.id || ''}/>{image && <img className="admin-thumb" src={image.image_url} alt={image.alt}/>}<label>Title<input name="title" required maxLength={100} defaultValue={image?.title}/></label><label>Alt text<input name="alt" required maxLength={200} defaultValue={image?.alt}/></label><label>Display order<input name="sort_order" type="number" min={0} max={10000} defaultValue={image?.sort_order || 0}/></label><label>Image URL (optional)<input name="image_url" defaultValue={image?.image_url || ''} placeholder="https://…"/></label><label>Upload image (JPEG, PNG, WebP; max 4 MB)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"/></label><Submit>{image ? 'Save image' : 'Add image'}</Submit></form>; }
export default async function Admin({ searchParams }: {
    searchParams: Promise<{
        status?: string;
        page?: string;
        messagePage?: string;
        error?: string;
        success?: string;
    }>;
}) {
    const { db, user } = await requireAdmin();
    const reconciled = await service().rpc('sync_timed_sessions');
    if (reconciled.error) return <main className="wrap section"><h1>Session automation unavailable</h1><p className="error">Check the timed-session migration and database job before operating the consoles.</p><Link href="/admin">Try again</Link></main>;
    const q = await searchParams;
    const statuses = ['all', 'upcoming', 'reserved', 'active', 'completed', 'cancelled'];
    const filter = statuses.includes(q.status || '') ? q.status! : 'all';
    const page = Math.max(1, Math.min(100000, Number(q.page) || 1) | 0), mp = Math.max(1, Math.min(100000, Number(q.messagePage) || 1) | 0);
    const now = new Date();
    let query = db.from('bookings').select('id,reference,console_id,source,customer_name,phone,start_at,end_at,joysticks,hourly_rate,status', { count: 'exact' }).order('start_at', { ascending: false }).range((page - 1) * 25, page * 25 - 1);
    if (filter === 'upcoming')
        query = query.eq('status', 'reserved').gte('start_at', now.toISOString());
    else if (filter !== 'all')
        query = query.eq('status', filter);
    const [settings, active, reserved, history, gallery, messages, report] = await Promise.all([db.from('cafe_settings').select('*').eq('id', 1).single(), db.from('gaming_sessions').select('*,bookings(id,customer_name,phone,source,joysticks,hourly_rate,end_at)').is('ended_at', null), Promise.all([1, 2].map(n => db.from('bookings').select('id,reference,console_id,source,customer_name,phone,start_at,end_at,joysticks,hourly_rate,status').eq('console_id', n).eq('status', 'reserved').gt('end_at', now.toISOString()).order('start_at').limit(1))).then(results => ({ data: results.flatMap(x => x.data || []), error: results.find(x => x.error)?.error || null })), query, db.from('gallery_images').select('*').order('sort_order'), db.from('contact_messages').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range((mp - 1) * 20, mp * 20 - 1), service().rpc('revenue_report')]);
    if ([settings, active, reserved, history, gallery, messages, report].some(x => x.error))
        return <main className="wrap section"><h1>Dashboard unavailable</h1><p className="error">The database could not be read. Verify the schema, permissions and environment variables.</p><Link className="btn" href="/admin">Try again</Link></main>;
    const s = settings.data as Settings, zone = s.timezone, rows = (history.data || []) as Booking[], next = (reserved.data || []) as Booking[], sessions = (active.data || []) as unknown as (Session & {
        bookings: Pick<Booking, 'id' | 'customer_name' | 'phone' | 'source' | 'joysticks' | 'hourly_rate' | 'end_at'>;
    })[], g = (gallery.data || []) as Gallery[], msgs = (messages.data || []) as Msg[], r = report.data as Report;
    const ids = rows.map(b => b.id);
    const sessionResult = ids.length ? await db.from('gaming_sessions').select('id,booking_id,console_id,started_at,ended_at,total_due,payments(session_id,amount,status,paid_at)').in('booking_id', ids) : { data: [], error: null };
    if (sessionResult.error)
        return <main className="wrap section"><p className="error">Session records could not be read.</p><Link href="/admin">Try again</Link></main>;
    const sessionMap = new Map((sessionResult.data || []).map((x) => [x.booking_id, x as unknown as Session & {
            payments: Payment | Payment[] | null;
        }]));
    return <div className="admin-shell"><Refresh /><aside className="admin-sidebar"><Logo /><div className="eyebrow">WORKSPACE</div><a href="#overview">◈ Overview</a><a href="#consoles">◉ Console control</a><a href="#bookings">▤ Bookings & payments</a><Link href="/admin/reports">▥ Financial reports</Link><a href="#gallery">▧ Gallery</a><a href="#messages">✉ Contact inbox</a><a href="#settings">⚙ Settings</a><Link href="/">↗ Public website</Link><form action={logout}><button className="btn secondary small">Sign out</button></form></aside><main className="admin-main"><div className="admin-top"><div><div className="eyebrow">LEVEL H / MANAGEMENT</div><h1>Command center</h1><p>{user.email} · {zone}</p></div><span className="tag"><span className="dot"/> Database connected</span></div>{q.error && <p role="alert" className="error notice">{q.error.slice(0, 250)}</p>}{q.success && <p role="status" className="success notice">{q.success.slice(0, 250)}</p>}
    <section id="overview" className="admin-section"><h2>Revenue overview</h2><p className="muted">Collected payments, based on the café’s local date. Week starts Monday.</p><div className="metric-grid">{[['Today', money(r.today)], ['This week', money(r.week)], ['This month', money(r.month)], ['Unpaid balance', money(r.unpaid)], ['Completed sessions', r.completed], ['1 joystick · all time', money(r.one)], ['2 joysticks · all time', money(r.two)], ['3 joysticks · all time', money(r.three)], ['4 joysticks · all time', money(r.four)]].map(([label, value]) => <article className="panel metric" key={label}><p>{label}</p><strong>{value}</strong></article>)}</div></section>
    <section id="consoles" className="admin-section"><h2>Console control</h2><SessionEndAlert/><MobilePush/><div className="station-grid">{[1, 2].map(n => { const a = sessions.find(x => x.console_id === n), up = next.find(x => x.console_id === n), current = up && Date.parse(up.start_at) <= now.getTime() ? up : null; return <article className="panel form-panel" key={n}><div className="row-between"><h3>PS5 {n}</h3><span className={`tag ${a ? 'busy' : current ? 'reserved' : 'available'}`}>{a ? 'Occupied' : current ? 'Reserved' : 'Available'}</span></div>{a ? <><p>{a.bookings.customer_name || 'Walk-in guest'} · {joystickLabel(a.bookings.joysticks)}</p><p className="muted">Started {formatTime(a.started_at, zone)}</p><LiveClock start={a.started_at} rate={Number(a.bookings.hourly_rate)} cutoff={a.bookings.end_at}/>{a.bookings.end_at && <p>Reserved until {formatTime(a.bookings.end_at, zone)}</p>}<p className="muted">Ends automatically at the scheduled time.</p><Action op="end_early" id={a.id} confirm="End this session now? The final bill will be based on actual play time and the console will be released.">End session now</Action></> : current ? <><p>{current.customer_name} · {current.phone}</p><p>{formatTime(current.start_at, zone)} – {formatTime(current.end_at, zone)}</p><p className="muted">Starting automatically. Refresh if needed.</p></> : <form action={mutate} className="form-panel plain"><input type="hidden" name="op" value="walkin"/><input type="hidden" name="console" value={n}/><label>Customer name (optional)<input name="name" maxLength={100}/></label><WalkinDuration/><p className="muted">Starts now and ends automatically after the selected duration.</p><Submit>Start walk-in</Submit></form>}{up && !current && <p className="notice">Next reservation: {formatTime(up.start_at, zone)}. Walk-ins must finish before this time.</p>}</article>; })}</div></section>
    <section id="bookings" className="admin-section"><h2>Bookings & payments</h2><div className="tabs">{statuses.map(x => <Link key={x} href={`/admin?status=${x}#bookings`} className={x === filter ? 'selected' : ''}>{x}</Link>)}</div><div className="panel table-scroll"><table><thead><tr><th>Customer / booking</th><th>Station / time</th><th>Controllers</th><th>Status</th><th>Amount / payment</th><th>Actions</th></tr></thead><tbody>{rows.map(b => { const ses = sessionMap.get(b.id), payment = Array.isArray(ses?.payments) ? ses.payments[0] : ses?.payments; return <tr key={b.id}><td><strong>{b.customer_name || 'Walk-in guest'}</strong><small>{b.phone || 'No phone'}</small><small className="break-all">{b.reference}</small><small>{b.source}</small></td><td>PS5 {b.console_id}<small>{formatTime(b.start_at, zone)}</small><small>to {formatTime(b.end_at, zone)}</small>{ses?.ended_at && <small>Session ended: {formatTime(ses.ended_at, zone)}</small>}</td><td>{b.joysticks}</td><td><span className="tag">{b.status}</span></td><td>{ses?.total_due != null ? money(ses.total_due) : b.end_at ? `${money(Number(b.hourly_rate) * (Date.parse(b.end_at) - Date.parse(b.start_at)) / 3600000)} est.` : '—'}{payment && <small>{payment.status}{payment.paid_at ? ' · ' + formatTime(payment.paid_at, zone) : ''}</small>}</td><td><div className="actions compact">{b.status === 'reserved' && Date.parse(b.start_at) > now.getTime() && <Action op="cancel" id={b.id} confirm="Cancel this reservation?">Cancel</Action>}{b.status === 'active' && <small>Auto-end scheduled</small>}{payment && <Action op={payment.status === 'paid' ? 'unpaid' : 'paid'} id={payment.session_id} confirm={payment.status === 'paid' ? 'Reverse the paid status?' : undefined}>{payment.status === 'paid' ? 'Mark unpaid' : 'Mark paid'}</Action>}</div></td></tr>; })}{!rows.length && <tr><td colSpan={6}>No bookings found.</td></tr>}</tbody></table></div><div className="actions compact">{page > 1 && <Link className="btn secondary small" href={`/admin?status=${filter}&page=${page - 1}#bookings`}>Previous</Link>}<span>Page {page} · {history.count || 0} records</span>{(history.count || 0) > page * 25 && <Link className="btn secondary small" href={`/admin?status=${filter}&page=${page + 1}#bookings`}>Next</Link>}</div></section>
    <section id="gallery" className="admin-section"><h2>Gallery management</h2><p className="muted">Replace concept artwork with actual café photographs. Upload or supply a trusted HTTPS image URL.</p><div className="admin-gallery"><ImageForm />{g.map(i => <div key={i.id} className="gallery-edit"><ImageForm image={i}/><Action op="gallery_delete" id={i.id} confirm="Delete this gallery image?">Delete image</Action></div>)}</div></section>
    <section id="messages" className="admin-section"><h2>Contact inbox</h2><div className="message-grid">{msgs.map(m => <article className="panel form-panel" key={m.id}><div className="row-between"><strong>{m.name}</strong><span className="tag">{m.is_read ? 'Read' : 'New'}</span></div><small>{m.email} · {formatTime(m.created_at, zone)}</small><p className="message-body">{m.message}</p>{!m.is_read && <Action op="read" id={m.id}>Mark as read</Action>}</article>)}{!msgs.length && <p>No messages yet.</p>}</div><div className="actions compact">{mp > 1 && <Link className="btn secondary small" href={`/admin?messagePage=${mp - 1}#messages`}>Previous</Link>}<span>Page {mp} · {messages.count || 0} messages</span>{(messages.count || 0) > mp * 20 && <Link className="btn secondary small" href={`/admin?messagePage=${mp + 1}#messages`}>Next</Link>}</div></section>
    <section id="settings" className="admin-section"><h2>Café settings</h2><form action={mutate} className="panel form-panel"><input type="hidden" name="op" value="settings"/><div className="fields">{([['timezone', 'Timezone (IANA)'], ['phone', 'Phone number'], ['whatsapp', 'WhatsApp international number'], ['address', 'Street address'], ['maps_url', 'Google Maps URL'], ['instagram_url', 'Instagram URL'], ['facebook_url', 'Facebook URL']] as const).map(([k, label]) => <label key={k}>{label}<input name={k} defaultValue={s[k] || ''}/></label>)}<label>Opening time<input name="open_time" type="time" defaultValue={s.open_time?.slice(0, 5) || ''}/></label><label>Closing time<input name="close_time" type="time" defaultValue={s.close_time?.slice(0, 5) || ''}/></label></div><p className="muted">Same daily hours. Leave both times blank to pause new online bookings. Existing bookings are unchanged.</p><Submit>Save café settings</Submit></form></section></main></div>;
}
