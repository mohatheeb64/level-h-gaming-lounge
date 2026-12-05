'use client';
import { useEffect, useState } from 'react';

type Reply = { publicKey?: string; enabled?: boolean; sent?: boolean; error?: string };
const api = '/api/admin/mobile-push';
function supported() { return typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
function decodeKey(value: string): Uint8Array<ArrayBuffer> {
    const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
    const key = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i);
    return key;
}
async function readReply(res: Response): Promise<Reply> {
    const body = await res.json() as Reply;
    if (!res.ok) throw new Error(body.error || 'Mobile notification service unavailable.');
    return body;
}
async function post(op: string, sub: PushSubscription) {
    return readReply(await fetch(api, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, subscription: sub.toJSON() }) }));
}
async function registration() {
    await navigator.serviceWorker.register('/levelh-push-sw.js', { scope: '/', updateViaCache: 'none' });
    return navigator.serviceWorker.ready;
}
function errorText(e: unknown) { return e instanceof Error ? e.message : 'Mobile notification action failed.'; }

export function MobilePush() {
    const [available, setAvailable] = useState(false);
    const [enabled, setEnabled] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [checked, setChecked] = useState(false);
    useEffect(() => {
        let live = true;
        if (!supported()) { setChecked(true); return; }
        setAvailable(true);
        void (async () => {
            try {
                const reg = await navigator.serviceWorker.getRegistration('/');
                const sub = await reg?.pushManager.getSubscription();
                if (sub) {
                    const result = await post('status', sub);
                    if (live) setEnabled(!!result.enabled && Notification.permission === 'granted');
                }
            } catch (e) { if (live) setMessage(errorText(e)); }
            finally { if (live) setChecked(true); }
        })();
        return () => { live = false; };
    }, []);
    async function enable() {
        setBusy(true); setMessage('');
        try {
            // Permission must be requested directly from a user click.
            const permission = await Notification.requestPermission();
            if (permission !== 'granted') throw new Error('Allow notifications in Chrome site settings and try again.');
            const cfg = await readReply(await fetch(api, { cache: 'no-store' }));
            if (!cfg.publicKey) throw new Error('Mobile push keys are missing.');
            const key = decodeKey(cfg.publicKey);
            const reg = await registration();
            let sub = await reg.pushManager.getSubscription();
            const oldKey = sub?.options.applicationServerKey;
            if (sub && (!oldKey || new Uint8Array(oldKey).length !== key.length || !new Uint8Array(oldKey).every((v, i) => v === key[i]))) {
                await sub.unsubscribe(); sub = null;
            }
            if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
            await post('enable', sub);
            setEnabled(true); setMessage('Mobile alerts enabled on this phone. Send a test notification next.');
        } catch (e) { setMessage(errorText(e)); }
        finally { setBusy(false); }
    }
    async function action(op: 'test' | 'disable') {
        setBusy(true); setMessage('');
        try {
            const reg = await navigator.serviceWorker.getRegistration('/');
            const sub = await reg?.pushManager.getSubscription();
            if (!sub) { setEnabled(false); throw new Error('No subscription found. Enable alerts again.'); }
            if (op === 'test') { await post('test', sub); setMessage('Test sent to the notification provider. Check your phone.'); }
            else { await post('disable', sub); setEnabled(false); await sub.unsubscribe(); setMessage('Mobile alerts disabled on this phone.'); }
        } catch (e) { setMessage(errorText(e)); }
        finally { setBusy(false); }
    }
    return <div className="panel form-panel" style={{ marginBottom: 16 }}>
        <div className="row-between"><div><h3>Mobile push notifications</h3><p className="muted">Session endings and new online reservations — even when this dashboard is closed.</p></div><span className={`tag ${enabled ? 'available' : ''}`}>{!checked ? 'Checking' : enabled ? 'ON' : 'OFF'}</span></div>
        {available ? <div className="actions compact">
            {!enabled && <button type="button" className="btn secondary small" disabled={busy || !checked} onClick={() => void enable()}>Enable mobile alerts</button>}
            {enabled && <><button type="button" className="btn secondary small" disabled={busy} onClick={() => void action('test')}>Test phone notification</button><button type="button" className="btn secondary small" disabled={busy} onClick={() => void action('disable')}>Disable on this phone</button></>}
        </div> : <p className="muted">Open the published HTTPS website in Chrome on Android to enable alerts.</p>}
        {message && <p role="status" className="notice">{message}</p>}
        <p className="muted">In Chrome, use ⋮ → Add to Home screen (or Install app). Android controls notification sound, silent mode and background delivery. Disable alerts before sharing or signing out of a shared device. Alerts contain no customer details.</p>
    </div>;
}
