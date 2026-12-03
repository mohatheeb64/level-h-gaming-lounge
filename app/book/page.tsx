import { publicData } from '@/lib/public-data';
import { Shell, SectionHead } from '@/components/site';
import { BookingForm } from '@/components/public-forms';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Book a session' };
export default async function Book({ searchParams }: {
    searchParams: Promise<{
        joysticks?: string;
    }>;
}) { const { settings, configured } = await publicData(); const q = await searchParams; return <Shell settings={settings}><section className="wrap section page-top"><SectionHead pageTitle eyebrow="RESERVE / PLAY" title="Book your gaming session." description="Choose your time and controller setup. We automatically reserve an available PS5 for the whole session."/><BookingForm settings={settings} enabled={configured && !!settings.open_time && !!settings.close_time} initial={q.joysticks === '1' ? 1 : q.joysticks === '3' ? 3 : q.joysticks === '4' ? 4 : 2}/></section></Shell>; }
