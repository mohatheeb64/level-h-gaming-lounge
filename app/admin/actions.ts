'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { authClient, configured, requireAdmin, service } from '@/lib/supabase';
import { uuid } from '@/lib/validation';
import { isPackageDuration, isPackagePlayers } from '@/lib/domain';
import { randomUUID } from 'node:crypto';
const field = (f: FormData, k: string) => String(f.get(k) || '').trim();
const errorMessages: Record<string, string> = { TOURNAMENT_UNAVAILABLE:'Both PS5s are reserved for a tournament during that time.', STALE_EXTENSION:'The session was already changed. Review the new ending time before extending again.', EXTENSION_LIMIT:'The maximum session length is six hours.', CONTROLLERS_UNAVAILABLE: 'Not enough controllers are available for the full walk-in duration. Choose fewer players or a different duration.', CAFE_CLOSED: 'The café is closed during part or all of this walk-in session.', INVALID_START: 'The booking must be within its reserved time, or the walk-in start must be within the past 24 hours.', TIME_UNAVAILABLE: 'The console is already occupied or reserved for this period.', INVALID_SESSION: 'This session is not active.', INVALID_STATUS: 'Only reservations that have not started can be cancelled.', INVALID_WALKIN: 'Choose 1, 2 or 4 players and a 30-minute to 6-hour package in 30-minute steps.', OUTSIDE_HOURS: 'The session would extend outside configured opening hours.', INVALID_PAYMENT: 'Only completed sessions can be marked paid.', INVALID_PACKAGE: 'Choose 1, 2 or 4 players and a 30-minute to 6-hour package in 30-minute steps.' };
function fail(message: string): never { redirect('/admin?error=' + encodeURIComponent(message)); }
function done(message: string): never { revalidatePath('/admin'); revalidatePath('/'); revalidatePath('/gallery'); revalidatePath('/contact'); revalidatePath('/book'); redirect('/admin?success=' + encodeURIComponent(message)); }
export async function login(f: FormData) { if (!configured())
    redirect('/admin/login?error=setup'); const p = z.object({ email: z.email().max(254), password: z.string().min(8).max(200) }).safeParse({ email: field(f, 'email'), password: String(f.get('password') || '') }); if (!p.success)
    redirect('/admin/login?error=invalid'); const db = await authClient(); const { data, error } = await db.auth.signInWithPassword(p.data); if (error || !data.user)
    redirect('/admin/login?error=invalid'); const { data: admin } = await db.from('admin_profiles').select('id').eq('id', data.user.id).maybeSingle(); if (!admin) {
    await db.auth.signOut();
    redirect('/admin/login?error=denied');
} redirect('/admin'); }
export async function logout() { if (configured()) {
    const db = await authClient();
    await db.auth.signOut();
} redirect('/admin/login'); }
const https = z.string().max(1000).refine(v => { try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password;
}
catch {
    return false;
} });
const optionalUrl = z.union([z.literal(''), https]);
const phone = z.union([z.literal(''), z.string().regex(/^\+?[0-9 ()-]{7,20}$/).refine(s => s.replace(/\D/g, '').length >= 7)]);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export async function mutate(f: FormData) {
    const { user } = await requireAdmin();
    const db = service();
    const op = field(f, 'op');
    const id = field(f, 'id');
    const idOps = ['end_early', 'extend', 'cancel', 'paid', 'unpaid', 'read', 'gallery_delete'];
    if (idOps.includes(op) && !uuid.safeParse(id).success)
        fail('Invalid record.');
    if (op === 'walkin') {
        const p = z.object({ console: z.coerce.number().refine(n => n === 1 || n === 2), joysticks: z.coerce.number().int().refine(isPackagePlayers), name: z.string().max(100), duration: z.coerce.number().int().refine(isPackageDuration) }).safeParse({ console: field(f, 'console'), joysticks: field(f, 'joysticks'), name: field(f, 'name'), duration: field(f, 'duration') });
        if (!p.success)
            fail('Check walk-in details.');
        const { error } = await db.rpc('start_walkin', { p_console: p.data.console, p_joysticks: p.data.joysticks, p_name: p.data.name, p_duration: p.data.duration });
        if (error)
            fail(errorMessages[error.message] || 'Could not start walk-in.');
        done('Walk-in session started.');
    }
    if (op === 'extend') {
        const end=field(f,'expected_end');
        if(!end||!Number.isFinite(Date.parse(end)))fail('Invalid ending time. Refresh the dashboard.');
        const {data,error}=await db.rpc('extend_session',{p_id:id,p_expected_end:end});
        if(error)fail(errorMessages[error.message]||'Could not extend the session. Check availability and the v2.7 migration.');
        done('Extended by 30 minutes. New full-session amount: LKR '+Number(data.total).toFixed(2));
    }
    if (op === 'end_early') {
        const { data, error } = await db.rpc('end_session', { p_id: id });
        if (error)
            fail(errorMessages[error.message] || 'Could not end session. Verify the v1.7 database migration.');
        const amount = Number(data);
        done('Session completed. Final amount: LKR ' + amount.toFixed(2) + '. Check payments.');
    }
    if (['cancel', 'paid', 'unpaid'].includes(op)) {
        const fn: Record<string, string> = { cancel: 'cancel_booking', paid: 'set_payment', unpaid: 'set_payment' };
        const args = op === 'paid' || op === 'unpaid' ? { p_id: id, p_paid: op === 'paid', p_actor: user.id } : { p_id: id };
        const { error } = await db.rpc(fn[op], args);
        if (error)
            fail(errorMessages[error.message] || 'Unable to update this record.');
        done('Record updated.');
    }
    if (op === 'read') {
        const { error } = await db.from('contact_messages').update({ is_read: true }).eq('id', id);
        if (error)
            fail('Could not update message.');
        done('Message marked as read.');
    }
    if (op === 'settings') {
        const p = z.object({ timezone: z.string().min(1).max(100).refine(v => { try {
                new Intl.DateTimeFormat('en', { timeZone: v });
                return v === 'UTC' || v.includes('/');
            }
            catch {
                return false;
            } }), phone, whatsapp: z.union([z.literal(''), z.string().regex(/^\+?[1-9]\d{7,14}$/)]), address: z.string().max(500), maps_url: optionalUrl, instagram_url: optionalUrl, facebook_url: optionalUrl, open_time: z.union([z.literal(''), hhmm]), close_time: z.union([z.literal(''), hhmm]) }).safeParse(Object.fromEntries(['timezone', 'phone', 'whatsapp', 'address', 'maps_url', 'instagram_url', 'facebook_url', 'open_time', 'close_time'].map(k => [k, field(f, k)])));
        if (!p.success || ((!!p.data.open_time) != (!!p.data.close_time)) || (p.data.open_time && p.data.close_time && p.data.open_time >= p.data.close_time))
            fail('Check settings. Opening and closing must be on the same day. Use valid HTTPS links and an international WhatsApp number.');
        const { error } = await db.from('cafe_settings').update(Object.fromEntries(Object.entries(p.data).map(([k, v]) => [k, v || null]))).eq('id', 1);
        if (error)
            fail('Could not save settings.');
        done('Café settings saved.');
    }
    if (op === 'gallery_delete') {
        const { data: old, error: r } = await db.from('gallery_images').select('storage_path').eq('id', id).single();
        if (r)
            fail('Image not found.');
        const { error } = await db.from('gallery_images').delete().eq('id', id);
        if (error)
            fail('Could not delete image.');
        if (old.storage_path)
            await db.storage.from('playzone-gallery').remove([old.storage_path]);
        done('Gallery image deleted.');
    }
    if (op === 'gallery_save') {
        if (id && !uuid.safeParse(id).success)
            fail('Invalid image.');
        const p = z.object({ title: z.string().min(1).max(100), alt: z.string().min(1).max(200), sort_order: z.coerce.number().int().min(0).max(10000), image_url: z.union([z.literal(''), https, z.enum(['/images/arena.svg', '/images/console.svg', '/images/controller.svg'])]) }).safeParse({ title: field(f, 'title'), alt: field(f, 'alt'), sort_order: field(f, 'sort_order'), image_url: field(f, 'image_url') });
        if (!p.success)
            fail('Check image title, alt text and URL.');
        const previous = id ? await db.from('gallery_images').select('storage_path,image_url').eq('id', id).single() : null;
        if (previous?.error)
            fail('Image not found.');
        let url = p.data.image_url || previous?.data?.image_url || '', path: string | null = previous?.data?.storage_path || null, newPath: string | null = null;
        if (url !== previous?.data?.image_url)
            path = null;
        const file = f.get('photo');
        if (file instanceof File && file.size) {
            if (file.size > 4 * 1024 * 1024)
                fail('Image must be at most 4 MB.');
            const bytes = new Uint8Array(await file.arrayBuffer());
            const mime = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg' : bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71 ? 'image/png' : String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP' ? 'image/webp' : null;
            if (!mime)
                fail('Upload a JPEG, PNG or WebP image.');
            newPath = `${randomUUID()}.${mime.split('/')[1]}`;
            const { error } = await db.storage.from('playzone-gallery').upload(newPath, bytes, { contentType: mime, upsert: false });
            if (error)
                fail('Image upload failed.');
            path = newPath;
            url = db.storage.from('playzone-gallery').getPublicUrl(newPath).data.publicUrl;
        }
        if (!url)
            fail('Upload an image or enter its HTTPS URL.');
        const record = { title: p.data.title, alt: p.data.alt, sort_order: p.data.sort_order, image_url: url, storage_path: path };
        const { error } = id ? await db.from('gallery_images').update(record).eq('id', id) : await db.from('gallery_images').insert(record);
        if (error) {
            if (newPath)
                await db.storage.from('playzone-gallery').remove([newPath]);
            fail('Could not save image.');
        }
        const old = previous?.data?.storage_path;
        if (old && old !== path)
            await db.storage.from('playzone-gallery').remove([old]);
        done('Gallery image saved.');
    }
    fail('Unknown action.');
}
