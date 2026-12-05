import Link from 'next/link';
import { GAMES } from '@/lib/game-library';
import { GamepadIcon, SectionHead } from '@/components/site';
import styles from './game-library.module.css';

export function GameLibrary() {
  return <section className={`wrap section ${styles.library}`} id="games" aria-labelledby="game-library-title">
    <div className="lh-section-label"><span>03 / THE GAME LIBRARY</span><span>PLAYSTATION 5</span></div>
    <div className={styles.heading}>
      <div id="game-library-title"><SectionHead eyebrow="" title="Find your next game." description="Explore the Level H game library and plan your next session."/></div>
      <Link className="text-link" href="/book">Book standard PS5 time ↗</Link>
    </div>
    {GAMES.length ? <ul className={styles.grid} aria-label="Games at Level H">
      {GAMES.map((game) => <li key={game.id} className={`${styles.card} ${game.specialHourlyRate ? styles.special : ''}`}>
        <div className={styles.art}>
          {game.cover ? <img src={game.cover} alt="" loading="lazy" decoding="async"/> : <div className={styles.placeholder} aria-hidden="true"><GamepadIcon/></div>}
          {game.specialHourlyRate && <span className={styles.specialBadge}>SPECIAL RATE</span>}
        </div>
        <div className={styles.info}><span className={styles.genre}>{game.genre}</span><h3>{game.title}</h3>{game.mode && <p>{game.mode}</p>}
          {game.specialHourlyRate && <div className={styles.offer}>
            <div className={styles.offerPrice}>LKR {game.specialHourlyRate.toLocaleString('en-LK')} <span>/ hour</span></div>
            <p>Discount rates for sessions over 1 hour — enquire for details.</p>
            <Link className={styles.offerLink} href="/contact">Enquire &amp; book ↗</Link>
          </div>}
        </div>
      </li>)}
    </ul> : <div className={styles.empty}>
      <div className={styles.emptyIcon}><GamepadIcon/></div><div><h3>Game library coming soon.</h3><p>Our full game list is being prepared. Contact the lounge to confirm a specific title before booking.</p></div><Link href="/contact" className="btn secondary">Ask us ↗</Link>
    </div>}
    {GAMES.length > 0 && <p className={styles.note}>Standard PS5 rates apply to regular bookings. GTA VI has a separate hourly rate; contact the lounge to arrange a GTA VI session and confirm availability.</p>}
  </section>;
}
