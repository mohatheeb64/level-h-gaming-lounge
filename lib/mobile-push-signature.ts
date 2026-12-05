import { createHmac, timingSafeEqual } from 'node:crypto';
export function verifyDispatch(ts: string, signature: string, secret: string) {
    if (!/^\d{10}$/.test(ts) || !/^[a-f0-9]{64}$/.test(signature) || Math.abs(Date.now()/1000 - Number(ts)) > 90) return false;
    const expected = createHmac('sha256', secret).update('levelh-mobile-v1:' + ts).digest();
    return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
