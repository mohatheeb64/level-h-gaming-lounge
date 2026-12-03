import type { Metadata } from 'next';
import './globals.css';
import './public-design.css';
export const metadata: Metadata = { icons: { icon: "/images/level-h-mark.svg" }, title: { default: 'Level H Gaming Lounge | PS5 Sessions', template: '%s | Level H Gaming Lounge' }, description: 'Play • Chill • Level Up. Book your next PlayStation 5 session at Level H Gaming Lounge.' };
export default function RootLayout({ children }: {
    children: React.ReactNode;
}) { return <html lang="en"><body>{children}</body></html>; }
