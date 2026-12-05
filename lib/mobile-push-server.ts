import 'server-only';
import * as webpush from 'web-push';
import type { DeviceSubscription } from './mobile-push-domain';
export function pushSettings() {
    const publicKey = process.env.LEVELH_VAPID_PUBLIC_KEY;
    const privateKey = process.env.LEVELH_VAPID_PRIVATE_KEY;
    const secret = process.env.LEVELH_PUSH_DISPATCH_SECRET;
    if (!publicKey || !privateKey || !secret || !/^[a-f0-9]{64}$/.test(secret)) return null;
    return { publicKey, privateKey, secret, subject: 'https://level-h-gaming-lounge-hlb5.netlify.app' };
}
export { verifyDispatch } from './mobile-push-signature';
export async function sendMobilePush(subscription: DeviceSubscription, payload: unknown) {
    const cfg = pushSettings(); if (!cfg) throw new Error('Push is not configured');
    return webpush.sendNotification(subscription, JSON.stringify(payload), { vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey }, TTL: 300, urgency: 'high', timeout: 6000 });
}
export function pushErrorStatus(e: unknown) { return typeof e === 'object' && e !== null && 'statusCode' in e && typeof e.statusCode === 'number' ? e.statusCode : 0; }
