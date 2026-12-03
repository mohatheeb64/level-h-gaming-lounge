import { body, guard, json } from '@/lib/api';
import { contactSchema } from '@/lib/validation';
import { service } from '@/lib/supabase';
export async function POST(req: Request) { try {
    const g = await guard(req, 'contact', 5);
    if (g)
        return g;
    const p = contactSchema.safeParse(await body(req));
    if (!p.success)
        return json({ error: 'Check your name, email and message.' }, 400);
    const { error } = await service().from('contact_messages').insert(p.data);
    return error ? json({ error: 'Message could not be saved. Try again.' }, 503) : json({ ok: true }, 201);
}
catch {
    return json({ error: 'Invalid request or service unavailable.' }, 400);
} }
