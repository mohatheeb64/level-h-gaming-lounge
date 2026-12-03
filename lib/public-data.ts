import 'server-only';
import { configured, service } from './supabase';
export type Settings = {
    timezone: string;
    phone: string | null;
    whatsapp: string | null;
    address: string | null;
    maps_url: string | null;
    open_time: string | null;
    close_time: string | null;
    instagram_url: string | null;
    facebook_url: string | null;
};
export type Gallery = {
    id: string;
    title: string;
    image_url: string;
    alt: string;
    sort_order: number;
    storage_path?: string | null;
};
export const fallback: Settings = { timezone: 'Asia/Colombo', phone: null, whatsapp: null, address: null, maps_url: null, open_time: null, close_time: null, instagram_url: null, facebook_url: null };
export const placeholders: Gallery[] = [{ id: 'p1', title: 'The arena', image_url: '/images/arena.svg', alt: 'Illustration of a neon gaming lounge', sort_order: 0 }, { id: 'p2', title: 'Next-gen console', image_url: '/images/console.svg', alt: 'Illustration of a white gaming console', sort_order: 1 }, { id: 'p3', title: 'Squad ready', image_url: '/images/controller.svg', alt: 'Illustration of a gaming controller', sort_order: 2 }];
export async function publicData() { if (!configured())
    return { settings: fallback, gallery: placeholders, configured: false }; try {
    const db = service();
    const [s, g] = await Promise.all([db.from('cafe_settings').select('timezone,phone,whatsapp,address,maps_url,open_time,close_time,instagram_url,facebook_url').eq('id', 1).single(), db.from('gallery_images').select('id,title,image_url,alt,sort_order').order('sort_order')]);
    if (s.error || g.error)
        throw Error('Read failed');
    return { settings: s.data as Settings, gallery: g.data as Gallery[], configured: true };
}
catch {
    return { settings: fallback, gallery: placeholders, configured: false };
} }
