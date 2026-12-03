import Link from 'next/link';
import { RATE, JOYSTICK_OPTIONS, joystickLabel } from '@/lib/domain';
import { StationCards } from '@/components/station-cards';
import { publicData } from '@/lib/public-data';
import { Shell, SectionHead, GalleryGrid, GamepadIcon } from '@/components/site';
export const dynamic = 'force-dynamic';
const modes = {1: ['Solo', 'One player. All the focus.'], 2: ['Duo', 'Go head-to-head with a friend.'], 3: ['Trio', 'Bring your closest teammates.'], 4: ['Squad', 'Get the whole crew together.']} as const;
export default async function Home() {
    const { settings, gallery } = await publicData();
    const real = gallery.find(i => !i.image_url.startsWith('/images/'));
    return <Shell settings={settings}>
        <section className="pz-hero">
            <div className="wrap pz-hero-grid">
                <div className="pz-hero-copy">
                    <div className="pz-kicker"><span className="pz-slash"/> LEVEL H / GAMING LOUNGE <span className="pz-kicker-line"/></div>
                    <h1>PLAY<span className="lh-pink">.</span><br/> CHILL<span className="lh-blue">.</span><br/> <span className="lh-level-up">LEVEL UP.</span></h1>
                    <p>Your local PS5 gaming lounge. Switch off from the everyday, grab a controller and bring your crew.</p>
                    <div className="actions"><Link className="btn" href="/book">Reserve a session <span aria-hidden>↗</span></Link><Link className="pz-quiet-link" href="/#experience">Discover the lounge <span aria-hidden>↓</span></Link></div>
                    <div className="pz-hero-facts"><span><strong>02</strong> PS5 stations</span><span><strong>01–04</strong> Controllers / station</span><span><strong>{RATE[1]}</strong> LKR / hour from</span></div>
                </div>
                <div className={`pz-hero-visual ${real ? 'pz-real-photo' : ''}`}>
                    <div className="pz-visual-top"><span>LEVEL H / PLAYER LOUNGE</span><span>PLAY • CHILL • LEVEL UP</span></div>
                    {real ? <img className="pz-hero-image" src={real.image_url} alt={real.alt} fetchPriority="high"/> : <><span className="pz-art-type" aria-hidden>H</span><img className="pz-hero-image" src="/images/hero-controller.svg" alt="Stylized black controller with magenta and electric blue lighting" fetchPriority="high"/></>}
                    <div className="pz-visual-bottom"><span><span className="dot"/> PS5 GAMING</span><small>{real ? 'Café photography' : 'Brand illustration'}</small></div>
                </div>
            </div>
        </section>
        <div className="pz-service-band"><div className="wrap"><span><GamepadIcon/> PlayStation 5</span><span><i aria-hidden>✳</i> 1–4 players</span><span><i aria-hidden>◷</i> Exact-time billing</span><span><i aria-hidden>↗</i> Online reservations</span></div></div>
        <section className="wrap section pz-experience" id="experience">
            <div className="pz-section-top"><SectionHead eyebrow="01 / THE EXPERIENCE" title="Two stations. Endless possibilities." description="A space for friendly rivalries, shared victories and a little escape from the everyday."/><Link className="text-link" href="/book">Find your time <span aria-hidden>↗</span></Link></div>
            <div className="pz-station-heading"><span><span className="dot"/> LIVE STATION STATUS</span><small>Current status, not future availability</small></div>
            <StationCards/>
        </section>
        <section className="section pricing" id="pricing"><div className="wrap">
            <div className="pz-section-top"><SectionHead eyebrow="02 / SESSION RATES" title="Choose your player count." description="One station. Four ways to play. Final billing is based on actual game time, not rounded hours."/><span className="pz-unit-note">LKR / PER STATION / HOUR</span></div>
            <div className="pricing-grid">{JOYSTICK_OPTIONS.map(n => <article key={n} className={`panel price-card ${n === 4 ? 'featured' : ''}`}>
                <div className="pz-price-top"><span>0{n} / MODE</span><GamepadIcon/></div><div className="pz-mode"><h3>{modes[n][0]}</h3><span>{joystickLabel(n)}</span></div>
                <div className="price"><small>LKR</small> {RATE[n]}<small> / hr</small></div><p>{modes[n][1]}</p><div className="pz-price-includes"><span>✓ Dedicated PS5 station</span><span>✓ Exact-time billing</span></div><Link className={`btn ${n === 4 ? '' : 'secondary'}`} href={`/book?joysticks=${n}`}>Book {modes[n][0]} <span aria-hidden>↗</span></Link>
            </article>)}</div>
        </div></section>
        <section className="wrap section pz-steps"><SectionHead eyebrow="03 / HOW IT WORKS" title="From booking to game on."/><div className="pz-steps-grid">{[['01','Choose your time','Select your preferred date, starting time and duration.'],['02','Pick your crew','Choose one to four controllers. Your estimate updates as you go.'],['03','Show up and play','We automatically assign a PS5. Keep your private booking link handy.']].map(([num,title,desc])=><article key={num}><span>{num} <i aria-hidden>↗</i></span><h3>{title}</h3><p>{desc}</p></article>)}</div></section>
        <section className="wrap section pz-gallery-section"><div className="pz-section-top"><SectionHead eyebrow="04 / THE SPACE" title="A closer look." description="Discover the Level H setup and gaming equipment."/><Link className="text-link" href="/gallery">Explore the gallery ↗</Link></div><GalleryGrid images={gallery.slice(0,3)}/></section>
        <section className="wrap section pz-community"><div className="pz-kicker"><span className="pz-slash"/> 05 / THE COMMUNITY</div><h2>Your next high score starts here.</h2><p>Follow Level H on Facebook for updates from the lounge.</p></section>
        <section className="wrap section pz-last"><div className="cta panel"><div><div className="eyebrow">THE NEXT ROUND IS YOURS</div><h2>Ready to level up<span>.</span></h2><p>{settings.phone ? `Questions? Call ${settings.phone}.` : 'Book your next session or get in touch with the café.'}</p></div><div className="actions"><Link className="btn" href="/book">Reserve your session ↗</Link><Link className="btn secondary" href="/contact">Contact us</Link></div></div></section>
    </Shell>;
}
