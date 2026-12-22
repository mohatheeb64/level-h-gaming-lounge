'use client';
import { useEffect, useRef, useState } from 'react';
import { observeCompletions, type SessionCompletion } from '@/lib/session-alerts';

// Exactly three short beeps per notification, even when both consoles finish together.
function chime(ctx: AudioContext, from = ctx.currentTime + 0.02) {
    for (let i = 0; i < 3; i++) {
        const t = from + i * 0.26;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.24, t + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.onended = () => { osc.disconnect(); gain.disconnect(); };
        osc.start(t);
        osc.stop(t + 0.22);
    }
    return from + 0.85;
}

export function SessionEndAlert() {
    const audio = useRef<AudioContext | null>(null);
    const seen = useRef<Set<string> | null>(null);
    const nextTone = useRef(0);
    const [enabled, setEnabled] = useState(false);
    const [connecting, setConnecting] = useState(false);
    const [connection, setConnection] = useState<'off' | 'connecting' | 'ready' | 'retry' | 'denied'>('off');
    const [audioWarning, setAudioWarning] = useState('');
    const [latest, setLatest] = useState<SessionCompletion[]>([]);

    useEffect(() => () => {
        const ctx = audio.current;
        audio.current = null;
        if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    }, []);

    async function enableOrTest() {
        setConnecting(true);
        try {
            let ctx = audio.current;
            if (!ctx || ctx.state === 'closed') {
                ctx = new AudioContext();
                audio.current = ctx;
                nextTone.current = 0;
                ctx.onstatechange = () => {
                    if (ctx && audio.current === ctx) setAudioWarning(ctx.state === 'running' ? '' : 'Sound is paused by the browser. Click Test sound to resume.');
                };
            }
            await ctx.resume();
            if (audio.current !== ctx) return;
            if (ctx.state !== 'running') throw new Error('Sound is not available');
            nextTone.current = chime(ctx, Math.max(ctx.currentTime + 0.02, nextTone.current));
            setAudioWarning('');
            if (!enabled) {
                seen.current = null;
                setLatest([]);
                setConnection('connecting');
                setEnabled(true);
            }
        } catch {
            setAudioWarning('Could not play sound. Check your browser audio settings and click again.');
        } finally { setConnecting(false); }
    }

    function disable() {
        setEnabled(false);
        setConnection('off');
        setAudioWarning('');
        seen.current = null;
        const ctx = audio.current;
        audio.current = null;
        if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
        nextTone.current = 0;
    }

    useEffect(() => {
        if (!enabled) return;
        let stopped = false;
        let denied = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const controller = new AbortController();
        async function poll() {
            try {
                const res = await fetch('/api/admin/session-alerts', { cache: 'no-store', signal: controller.signal });
                if (stopped) return;
                if (res.status === 401 || res.status === 403) {
                    denied = true;
                    setConnection('denied');
                    return;
                }
                if (!res.ok) throw new Error('Alert connection failed');
                const data = await res.json() as { completions: SessionCompletion[] };
                if (stopped) return;
                if (!Array.isArray(data.completions)) throw new Error('Unexpected alert response');
                const result = observeCompletions(seen.current, data.completions);
                seen.current = result.seen;
                setConnection('ready');
                if (result.fresh.length) {
                    setLatest(result.fresh);
                    const ctx = audio.current;
                    if (ctx?.state === 'running') {
                        nextTone.current = chime(ctx, Math.max(ctx.currentTime + 0.02, nextTone.current));
                    } else {
                        setAudioWarning('A session ended, but sound was blocked. Click Test sound to resume.');
                    }
                }
            } catch {
                if (!stopped) setConnection('retry');
            } finally {
                if (!stopped && !denied) timer = setTimeout(poll, 5000);
            }
        }
        void poll();
        return () => { stopped = true; controller.abort(); if (timer !== undefined) clearTimeout(timer); };
    }, [enabled]);

    const label = connection === 'ready' ? 'Sound alerts enabled' : connection === 'connecting' ? 'Connecting to session alerts…' : connection === 'retry' ? 'Alert connection interrupted — retrying…' : connection === 'denied' ? 'Admin access expired — sign in again' : 'Sound alerts are off';
    return <div className="panel form-panel" style={{marginBottom: 16}}>
        <div className="row-between"><div><h3>Session-end sound</h3><p className="muted" role="status">{label}</p></div><span className={`tag ${enabled && connection === 'ready' && !audioWarning ? 'available' : ''}`}>{enabled && connection === 'ready' && !audioWarning ? 'ON' : 'OFF / paused'}</span></div>
        <div className="actions compact">
            <button type="button" className="btn secondary small" disabled={connecting} onClick={() => void enableOrTest()}>{connecting ? 'Enabling…' : enabled ? 'Test sound' : 'Enable sound alerts'}</button>
            {enabled && <button type="button" className="btn secondary small" onClick={disable}>Mute alerts</button>}
        </div>
        <p className="muted">Plays exactly three short beeps for a completion notification, even if both consoles finish together. Keep this dashboard open and your speakers on. Enable again after reloading.</p>
        {audioWarning && <p className="error" role="alert">{audioWarning}</p>}
        {latest.length > 0 && <div className="notice" role="status"><strong>Session ended — {latest.map(x => x.console_id === 0 ? "Entire room" : `PS5 ${x.console_id}`).join(', ')}</strong><p>Session completed. Check Bookings &amp; payments.</p><button type="button" className="btn secondary small" onClick={() => setLatest([])}>Dismiss</button></div>}
    </div>;
}
