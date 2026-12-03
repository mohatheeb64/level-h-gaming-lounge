import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
export function configured() { return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY); }
export function service() { const url = process.env.NEXT_PUBLIC_SUPABASE_URL; const key = process.env.SUPABASE_SERVICE_ROLE_KEY; if (!url || !key)
    throw new Error('Database not configured'); return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }); }
export async function authClient() { const jar = await cookies(); return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { cookies: { getAll: () => jar.getAll(), setAll(values) { try {
            values.forEach(({ name, value, options }) => jar.set(name, value, options));
        }
        catch { /* Server component: proxy refreshes cookies. */ } } } }); }
export async function requireAdmin() { if (!configured())
    redirect('/admin/login?error=setup'); const db = await authClient(); const { data: { user } } = await db.auth.getUser(); if (!user)
    redirect('/admin/login'); const { data, error } = await db.from('admin_profiles').select('id').eq('id', user.id).maybeSingle(); if (error || !data)
    redirect('/admin/login?error=denied'); return { db, user }; }
