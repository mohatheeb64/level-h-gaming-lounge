export const RATE = { 1: 500, 2: 600, 3: 700, 4: 800 } as const;
export type Joysticks = keyof typeof RATE;
export const JOYSTICK_OPTIONS = [1, 2, 3, 4] as const satisfies readonly Joysticks[];
export const joystickLabel = (n: number) => `${n} joystick${n === 1 ? "" : "s"}`;
export const money = (amount: number | string) => `LKR ${Number(amount).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function estimate(minutes: number, joysticks: Joysticks) { return Math.round(RATE[joysticks] * minutes / 60 * 100) / 100; }
export function overlaps(a: number, b: number, c: number, d: number) { return a < d && c < b; }
export function dateInZone(zone: string, now = new Date()) { return localInput(zone, now).slice(0, 10); }
export function formatTime(value: string | null, zone: string) { return value ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Open ended'; }
export function localInput(zone: string, now = new Date()) { const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now); const p = Object.fromEntries(parts.map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
