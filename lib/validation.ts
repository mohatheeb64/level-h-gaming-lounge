import { z } from 'zod';
import { isPackageDuration, isPackagePlayers } from './domain';
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const slotSchema = z.object({ date, time, duration: z.coerce.number().int().refine(isPackageDuration), joysticks: z.coerce.number().int().refine(isPackagePlayers) });
export const bookingSchema = slotSchema.extend({ name: z.string().trim().min(2).max(100), phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/).refine(s => s.replace(/\D/g, '').length >= 7) });
export const contactSchema = z.object({ name: z.string().trim().min(2).max(100), email: z.email().max(254), message: z.string().trim().min(10).max(2000) });
export const tokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const uuid = z.uuid();
