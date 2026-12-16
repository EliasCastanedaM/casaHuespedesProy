
import {useState} from 'react';
import {Link} from 'react-router-dom';
import api from '../../services/api.js';
import './ChpGestion.css';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const initial=()=>({source:'presencial',check_in:today(),check_out:'',room_id:'',full_name:'',phone:'',adults:1,children:0,child_ages:[],total_amount:'',received:0,payment_method:'',external_reference:'',special_requests:'',request_id:crypto.randomUUID()});
export default function ChpGestion(){
 const [form,setForm]=useState(initial),[rooms,setRooms]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(null),[review,setReview]=useState(false);
 const change=(k,v)=>{setReview(false);setForm(p=>({...p,[k]:v,...(['check_in','check_out'].includes(k)?{room_id:''}:{})}));if(['check_in','check_out'].includes(k))setRooms([]);};
 const search=async()=>{setBusy(true);setError('');setRooms([]);setForm(p=>({...p,room_id:''}));try{const r=await api.get('/bookings/manual/rooms',{params:{check_in:form.check_in,check_out:form.check_out}});setRooms(r.data.data);if(!r.data.data.length)setError('No hay habitaciones libres para esas fechas.');}catch(e){setError(e.response?.data?.message||'No pudimos consultar. Reintenta.');}finally{setBusy(false);}};
 const save=async()=>{setBusy(true);setError('');try{const r=await api.post('/bookings/manual',form);setSaved(r.data.data);}catch(e){setError(e.response?.data?.message||'No pudimos confirmar. Reintenta sin cambiar los datos.');}finally{setBusy(false);}};
 return <main className="chp-gestion"><header><h1>CHP Reservas</h1><p>Casa Huéspedes Pimentel</p><Link to="/admin/dashboard">Panel administrativo</Link></header>
 <section className="chp-actions"><Link to="/admin/calendario">Ver calendario</Link><Link to="/admin/reservas">Mis reservas</Link><Link to="/admin/solicitudes-disponibilidad">Solicitudes</Link></section>
 {saved?<section aria-live="polite"><h2>Reserva registrada</h2><p>Código: {saved.booking_code}</p><button onClick={()=>{setSaved(null);setForm(initial());setRooms([]);setReview(false);}}>Nueva reserva</button></section>:
 <form onSubmit={e=>{e.preventDefault();if(!review)setReview(true);else save();}}>
 <h2>Nueva reserva</h2><fieldset disabled={busy||review}><label>Origen<select value={form.source} onChange={e=>change('source',e.target.value)}>{[['presencial','Presencial'],['booking','Booking.com'],['airbnb','Airbnb'],['web','Página web'],['whatsapp','WhatsApp'],['instagram','Instagram'],['facebook','Facebook'],['otro','Otro']].map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
 <label>Llegada<input required type="date" value={form.check_in} onChange={e=>change('check_in',e.target.value)}/></label><label>Salida<input required type="date" min={form.check_in} value={form.check_out} onChange={e=>change('check_out',e.target.value)}/></label>
 <button type="button" disabled={busy||!form.check_out||form.check_out<=form.check_in} onClick={search}>Buscar habitaciones libres</button>
 <label>Habitación<select required value={form.room_id} onChange={e=>change('room_id',e.target.value)}><option value="">Seleccionar habitación</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.room_number} — {r.room_type} — {r.floor_label}</option>)}</select></label>
 <label>Nombre del huésped<input required maxLength={160} value={form.full_name} onChange={e=>change('full_name',e.target.value)}/></label><label>Teléfono (opcional)<input type="tel" value={form.phone} onChange={e=>change('phone',e.target.value)}/></label>
 <label>Adultos<input required type="number" min="1" max="30" value={form.adults} onChange={e=>change('adults',Number(e.target.value))}/></label><label>Niños<input type="number" min="0" max="10" value={form.children} onChange={e=>{const n=Math.max(0,Math.min(10,Number(e.target.value)||0));setForm(p=>({...p,children:n,child_ages:Array.from({length:n},(_,i)=>p.child_ages[i]??'')}));}}/></label>
 {form.child_ages.map((a,i)=><label key={i}>Edad del niño {i+1}<input required type="number" min="0" max="17" value={a} onChange={e=>change('child_ages',form.child_ages.map((v,j)=>j===i?(e.target.value===''?'':Number(e.target.value)):v))}/></label>)}
 <label>Importe total (S/)<input required type="number" min="0.01" step="0.01" value={form.total_amount} onChange={e=>change('total_amount',e.target.value)}/></label><label>Adelanto (S/)<input type="number" min="0" step="0.01" max={form.total_amount||undefined} value={form.received} onChange={e=>change('received',e.target.value)}/></label><label>Forma de pago<input value={form.payment_method} onChange={e=>change('payment_method',e.target.value)}/></label><label>Código externo (opcional)<input value={form.external_reference} onChange={e=>change('external_reference',e.target.value)}/></label></fieldset>
 {review&&<section><h2>Revisar antes de confirmar</h2><p>{form.full_name} · {form.check_in} al {form.check_out}</p><p>Habitación {rooms.find(r=>String(r.id)===String(form.room_id))?.room_number} · S/ {form.total_amount}</p><button type="button" disabled={busy} onClick={()=>setReview(false)}>Corregir datos</button></section>}
 {error&&<p role="alert" className="chp-error">{error}</p>}<button type="submit" disabled={busy||!form.room_id}>{busy?'Procesando…':review?'Confirmar reserva':'Revisar reserva'}</button></form>}
 <p>Las reservas solo bloquean nuestro inventario. Booking y Airbnb deben actualizarse manualmente.</p></main>;
}
