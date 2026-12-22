import { closureState, type CafeClosure } from '@/lib/closure-domain';
import { formatTime } from '@/lib/domain';
import Link from 'next/link';
export function ClosureNotice({ closure, zone, booking = false }: { closure: CafeClosure | null; zone: string; booking?: boolean }) {
    const state = closureState(closure);
    if (!closure || state === 'open') return null;
    return <section className="wrap" style={{paddingTop: 16, paddingBottom: 16}} aria-label="Café closure notice"><div className="notice" style={{borderColor:'#a77837',background:'#2c2118',color:'#ffdfad',padding:18}} role="status">
        <div className="eyebrow">LEVEL H / SERVICE ANNOUNCEMENT</div>
        <h2 style={{fontSize:'1.35rem',margin:'6px 0'}}>{state === 'closed' ? "We're temporarily closed" : 'Upcoming temporary closure'}</h2>
        <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{closure.reason}</p>
        {state === 'scheduled' && <p>Closing: {formatTime(closure.start_at,zone)}</p>}
        <p>Bookings that overlap this closure are unavailable. {closure.end_at ? 'You can reserve sessions outside the closure period, within normal opening hours.' : 'Please check back for updates.'}</p>
        {!booking && <Link href="/book" className="btn secondary small">Check other dates</Link>}
    </div></section>;
}
