// New reservations use advertised packages; historical rows retain their own stored rates.
export const PACKAGE_PRICES = { 1: {30:350,60:500}, 2: {30:450,60:700}, 4: {30:650,60:1000} } as const;
export const RATE = { 1: 500, 2: 700, 4: 1000 } as const;
export type Joysticks = keyof typeof PACKAGE_PRICES;
export const JOYSTICK_OPTIONS = [1, 2, 4] as const satisfies readonly Joysticks[];
export const DURATION_OPTIONS = [30, 60] as const;
export const ROOM_HOUR_PRICE = 1500;
export function isPackageDuration(n:number):n is 30|60 {return n===30||n===60;}
export function isPackagePlayers(n:number):n is Joysticks {return n===1||n===2||n===4;}
export const joystickLabel = (n: number) => `${n} joystick${n === 1 ? "" : "s"}`;
export const money = (amount: number | string) => `LKR ${Number(amount).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function estimate(minutes: number, joysticks: Joysticks) { if(!isPackageDuration(minutes)||!isPackagePlayers(joysticks)) throw new Error("Unsupported package"); return PACKAGE_PRICES[joysticks][minutes]; }
export function overlaps(a: number, b: number, c: number, d: number) { return a < d && c < b; }
export function dateInZone(zone: string, now = new Date()) { return localInput(zone, now).slice(0, 10); }
export function formatTime(value: string | null, zone: string) { return value ? new Intl.DateTimeFormat('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Open ended'; }
export function localInput(zone: string, now = new Date()) { const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now); const p = Object.fromEntries(parts.map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; }
