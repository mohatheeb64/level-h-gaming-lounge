export type CafeClosure = { start_at: string; end_at: string | null; reason: string };
export type ClosureState = 'open' | 'scheduled' | 'closed';
export function closureState(c: CafeClosure | null, now = Date.now()): ClosureState {
    if (!c || (c.end_at !== null && Date.parse(c.end_at) <= now)) return 'open';
    return Date.parse(c.start_at) > now ? 'scheduled' : 'closed';
}
export function overlapsClosure(c: CafeClosure | null, start: string, end: string): boolean {
    return !!c && Date.parse(start) < (c.end_at === null ? Infinity : Date.parse(c.end_at)) && Date.parse(end) > Date.parse(c.start_at);
}
