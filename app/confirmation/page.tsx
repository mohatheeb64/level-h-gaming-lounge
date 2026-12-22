import { publicData } from '@/lib/public-data';
import { Shell, SectionHead } from '@/components/site';
import { ConfirmationForm } from '@/components/public-forms';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'My booking' };
export default async function Confirmation() { const { settings } = await publicData(); return <Shell settings={settings}><section className="wrap section page-top"><SectionHead pageTitle eyebrow="BOOKING LOOKUP" title="Your booking." description="Enter the phone number used when booking to check your upcoming sessions."/><ConfirmationForm zone={settings.timezone}/></section></Shell>; }
