import { publicData } from '@/lib/public-data';
import { Shell, SectionHead, GalleryGrid } from '@/components/site';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Gallery' };
export default async function Gallery() { const { settings, gallery } = await publicData(); return <Shell settings={settings}><section className="wrap section page-top"><SectionHead pageTitle eyebrow="THE ARENA / GALLERY" title="Inside Level H" description="Explore the setup, consoles and controllers. Concept visuals are identified until replaced by real café photos."/><GalleryGrid images={gallery}/></section></Shell>; }
