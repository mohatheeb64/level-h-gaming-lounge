import { readCafeClosure } from '@/lib/closure-server';
import { ClosureNotice } from '@/components/closure-notice';
import { publicData } from '@/lib/public-data';
import { Shell, SectionHead } from '@/components/site';
import { BookingForm } from '@/components/public-forms';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Book a session' };
export default async function Book({ searchParams }: {
    searchParams: Promise<{
        joysticks?: string;
        room?: string;
    }>;
}) { const [{ settings, configured }, { closure, available }] = await Promise.all([publicData(), readCafeClosure()]); const q = await searchParams; const room = q.room === "1"; return <Shell settings={settings}><ClosureNotice closure={closure} zone={settings.timezone} booking/><section className="wrap section page-top"><SectionHead pageTitle eyebrow="RESERVE / PLAY" title={room ? "Book the entire gaming room." : "Book your gaming session."} description={room ? "Reserve both PS5 stations and all six shared controllers for 1–6 hours, in 30-minute steps." : "Choose your time and controller setup. We automatically reserve an available PS5 for the whole session."}/><BookingForm key={room ? "room" : "station"} room={room} settings={settings} enabled={available && configured && !!settings.open_time && !!settings.close_time} initial={q.joysticks === '1' ? 1 : q.joysticks === '4' ? 4 : 2}/></section></Shell>; }
