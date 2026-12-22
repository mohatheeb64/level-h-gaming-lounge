'use client';
import {useState,useRef,type FormEvent} from 'react';
export function TournamentRegister({id}:{id:string}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[reference,setReference]=useState('');const submitting=useRef(false);
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(submitting.current)return;submitting.current=true;setBusy(true);setMessage('');const f=new FormData(e.currentTarget);try{const r=await fetch('/api/tournaments/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,name:f.get('name'),phone:f.get('phone')})});const v=await r.json();if(!r.ok)throw Error(v.error||'Registration failed.');setReference(v.reference);}catch(err){setMessage(err instanceof Error?err.message:'Registration failed.');}finally{submitting.current=false;setBusy(false);}}
 if(reference)return <p className="success notice" role="status">Registered! Save your reference: <span className="break-all">{reference}</span>. Entry fees are payable at the café.</p>;
 return <form className="form-panel plain" onSubmit={submit}><label>Your name<input name="name" required minLength={2} maxLength={100} autoComplete="name"/></label><label>Phone number<input name="phone" required type="tel" minLength={7} maxLength={20} autoComplete="tel"/></label><p className="muted">Your details are shared only with café staff to manage your registration.</p>{message&&<p className="error" role="alert">{message}</p>}<button className="btn" disabled={busy}>{busy?'Registering…':'Register for tournament'}</button></form>;
}
