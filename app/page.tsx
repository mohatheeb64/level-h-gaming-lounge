import Link from 'next/link';
import { readCafeClosure } from '@/lib/closure-server';
import { ClosureNotice } from '@/components/closure-notice';
import { PACKAGE_PRICES, JOYSTICK_OPTIONS, ROOM_HOUR_PRICE } from '@/lib/domain';
import { GameLibrary } from '@/components/game-library';
import { StationCards } from '@/components/station-cards';
import { publicData, placeholders } from '@/lib/public-data';
import { Shell, SectionHead, GalleryGrid } from '@/components/site';
export const dynamic = 'force-dynamic';
const modes = {1: ['Solo', 'Your own space to get in the zone.'], 2: ['Duo', 'A friendly rivalry or a winning partnership.'], 4: ['Squad', 'Bring the whole crew into the game.']} as const;
export default async function Home() {
    const [{ settings, gallery }, { closure }] = await Promise.all([publicData(), readCafeClosure()]);
    const real = gallery.find(i => !i.image_url.startsWith('/images/'));
    const images = gallery.length ? gallery : placeholders;
    return <Shell settings={settings}>
        <ClosureNotice closure={closure} zone={settings.timezone}/>
        <section className={`lh-hero ${real ? 'lh-hero-real' : ''}`}>
            <div className="lh-hero-art" aria-hidden="true">
                {real ? <img src={real.image_url} alt="" fetchPriority="high"/> : <><span className="lh-hero-letter">H</span><div className="lh-orbit"/><img src="/images/hero-controller.svg" alt="" fetchPriority="high"/></>}
            </div>
            <div className="wrap lh-hero-inner">
                <div className="lh-hero-top"><span><span className="lh-mini-mark"/> PLAY • CHILL • LEVEL UP</span><span>THE PS5 EXPERIENCE <i> / </i> LEVEL H</span></div>
                <div className="lh-hero-copy"><div className="lh-hero-label">LEVEL H GAMING LOUNGE</div>
                    <h1>YOUR GAME<span>.</span><br/><em>YOUR LEVEL<span>.</span></em></h1>
                    <p>Leave the everyday behind. A dedicated PlayStation 5 station, your favourite games and the people you want to play with.</p>
                    <div className="actions"><Link href="/book" className="btn lh-primary">Reserve your session <span aria-hidden="true">↗</span></Link><Link href="#experience" className="lh-discover">Explore Level H <span aria-hidden="true">↓</span></Link></div>
                </div>
                <div className="lh-hero-bottom"><div><span>01 / STATIONS</span><strong>02 <small>PS5 consoles</small></strong></div><div><span>02 / PLAYERS</span><strong>1 / 2 / 4 <small>Per station</small></strong></div><div><span>03 / SESSION RATES</span><strong>{PACKAGE_PRICES[1][30]} <small>LKR / 30 min from</small></strong></div><div className="lh-art-credit">{real ? 'Level H / café photography' : 'Level H / concept artwork'} <span aria-hidden="true">✳</span></div></div>
            </div>
        </section>
        <section className="wrap section"><div className="panel form-panel"><SectionHead eyebrow="LEVEL H / EVENTS" title="Compete. Play. Save." description="See upcoming tournaments and current promotional offers."/><Link href="/events" className="btn secondary">Explore tournaments & offers ↗</Link></div></section><section className="wrap section lh-experience" id="experience">
            <div className="lh-section-label"><span>01 / THE LOUNGE</span><span>PS5 · SOLO TO SQUAD</span></div>
            <div className="lh-experience-grid"><div><SectionHead eyebrow="" title="Game time, on your terms." description="Take on a friend, team up with your squad or enjoy a session to yourself. Reserve your preferred time and we’ll take care of the station assignment."/><Link className="text-link" href="/book">Find your time ↗</Link></div><div className="lh-live"><div className="pz-station-heading"><span><span className="dot"/> LIVE STATION STATUS</span><small>Current status only</small></div><StationCards/></div></div>
        </section>
        <section className="lh-rates section" id="pricing"><div className="wrap">
            <div className="lh-section-label"><span>02 / SESSION RATES</span><span>PACKAGE PRICING</span></div>
            <div className="lh-rates-layout"><div className="lh-rates-intro"><SectionHead eyebrow="" title="Pick your players." description="Three ways to play. Choose a 30-minute or one-hour session for your PS5 station."/><div className="lh-rate-note"><span>30 MIN / SOLO</span><strong>LKR {PACKAGE_PRICES[1][30]}</strong><p>Per station</p></div><p className="lh-rate-fine">All prices in LKR. Pay at the lounge.</p></div>
                <div className="lh-package-menu"><div className="lh-package-table" role="table" aria-label="PS5 package prices"><div className="lh-package-line lh-package-heading" role="row"><span role="columnheader">Players</span><span role="columnheader">30 minutes</span><span role="columnheader">1 hour</span></div>{JOYSTICK_OPTIONS.map(n=><div role="row" className="lh-package-line" key={n}><div role="cell"><h3>{n} {n===1?'player':'players'}</h3><small>{modes[n][0]}</small></div><div role="cell"><strong>{PACKAGE_PRICES[n][30].toLocaleString('en-LK')}</strong><small>LKR</small></div><div role="cell"><strong>{PACKAGE_PRICES[n][60].toLocaleString('en-LK')}</strong><small>LKR</small></div></div>)}</div><Link className="btn lh-primary" href="/book">Reserve a PS5 ↗</Link></div>
            </div>
            <article className="lh-room-offer"><div><div className="lh-hero-label">PRIVATE GAMING / BOTH PS5 STATIONS</div><h3>Book the entire room.</h3><p>Spend time with friends and family. Reserve both PS5 stations and all six controllers for a private session of 1–6 hours.</p></div><div className="lh-room-price"><small>PER HOUR</small><strong>LKR {ROOM_HOUR_PRICE.toLocaleString('en-LK')}</strong><Link className="btn secondary" href="/book?room=1">Book entire room ↗</Link></div></article>
            <div className="lh-amenities" aria-label="Lounge amenities"><span>PS5 gaming</span><span>4K TV experience</span><span>Fully air-conditioned</span><span>Snacks available</span></div>
        </div></section>
        <GameLibrary/>
        <section className="wrap section lh-gallery"><div className="lh-section-label"><span>04 / INSIDE LEVEL H</span><span>THE SPACE & EQUIPMENT</span></div><div className="pz-section-top"><SectionHead eyebrow="" title="A place to play." description="Discover the gaming setup and equipment."/><Link className="text-link" href="/gallery">View gallery ↗</Link></div><GalleryGrid images={images.slice(0,3)}/></section>
        <section className="wrap section lh-how"><div className="lh-section-label"><span>05 / RESERVATIONS</span><span>THREE SIMPLE STEPS</span></div><SectionHead eyebrow="" title="From plan to play."/><div className="lh-how-grid">{[['01','Choose your time','Pick a date, start time and session length.'],['02','Bring your players','Choose a 1-, 2- or 4-player package and see your price.'],['03','Show up and play','We assign a PS5. Save your private confirmation link.']].map(([n,t,d])=><article key={n}><span>{n} <i aria-hidden="true">↗</i></span><h3>{t}</h3><p>{d}</p></article>)}</div></section>
        <section className="wrap section lh-end"><div className="lh-end-inner"><div><div className="lh-hero-label">PLAY • CHILL • LEVEL UP</div><h2>Make time<br/>for <em>game time.</em></h2><p>{settings.phone ? `Questions? Call ${settings.phone}.` : 'Reserve your next session or get in touch with the lounge.'}</p></div><div className="actions"><Link className="btn lh-primary" href="/book">Book your session ↗</Link><Link className="btn secondary" href="/contact">Contact us</Link></div></div></section>
    </Shell>;
}
