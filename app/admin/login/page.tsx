import { Logo } from '@/components/site';
import { login } from '../actions';
export const metadata = { title: 'Staff login', robots: { index: false, follow: false } };
export default async function Login({ searchParams }: {
    searchParams: Promise<{
        error?: string;
    }>;
}) { const { error } = await searchParams; const messages: Record<string, string> = { setup: 'Supabase is not configured. Follow the project setup guide.', invalid: 'Incorrect email or password.', denied: 'This account is not authorized as café staff.' }; return <main className="login-page"><div className="panel form-panel login-card"><Logo /><div className="eyebrow">SECURE STAFF ACCESS</div><h1>Welcome back.</h1><p>Sign in to manage Level H.</p><form action={login} className="form-panel plain"><label>Email<input type="email" name="email" required autoComplete="username"/></label><label>Password<input type="password" name="password" required minLength={8} autoComplete="current-password"/></label>{error && <p className="error" role="alert">{messages[error] || 'Sign-in failed.'}</p>}<button className="btn">Sign in ↗</button></form></div></main>; }
