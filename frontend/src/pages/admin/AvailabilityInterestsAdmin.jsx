import {useEffect,useState,useCallback} from "react";
import {useSearchParams,Link} from "react-router-dom";
import {Inbox,RefreshCw,Mail,MessageSquare,CalendarDays,Users} from "lucide-react";
import api from "../../services/api";
const states={collecting:"Nueva · faltan datos",new:"Nueva solicitud",in_attention:"En atención",converted:"Convertida en reserva",closed:"No concretada"};
const mail={pending:"Pendiente",sending:"Enviando",sent:"Aceptado por correo",failed:"Error de correo",uncertain:"Revisar entrega",cancelled:"Cancelado"};
const color={collecting:"bg-amber-100 text-amber-800",new:"bg-amber-100 text-amber-800",in_attention:"bg-blue-100 text-blue-800",converted:"bg-emerald-100 text-emerald-800",closed:"bg-slate-100 text-slate-700"};
const formatDate=v=>v?new Date(v).toLocaleString("es-PE",{timeZone:"America/Lima",dateStyle:"short",timeStyle:"short"}):"—";
export default function AvailabilityInterestsAdmin(){
 const [params,setParams]=useSearchParams();
 const id=params.get("id")||"";
 const [filter,setFilter]=useState("");
 const [rows,setRows]=useState([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(null);
 const [error,setError]=useState("");
 const [offset,setOffset]=useState(0);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{
   const r=await api.get("/admin/availability-interests",{params:{id:id||undefined,status:filter||undefined,limit:50,offset}});
   setRows(Array.isArray(r.data?.data)?r.data.data:[]);
  }catch(e){setError(e.response?.data?.message||"No se pudieron cargar las solicitudes.");}
  finally{setLoading(false);}
 },[id,filter,offset]);
 useEffect(()=>{void load();},[load]);
 async function update(row,status){
  if(status===row.status)return;
  setBusy(row.id);setError("");
  try{await api.patch("/admin/availability-interests/"+row.id,{status});await load();}
  catch(e){setError(e.response?.data?.message||"No se pudo guardar el estado.");}
  finally{setBusy(null);}
 }
 return <section className="mx-auto max-w-7xl space-y-5 p-3 md:p-5 text-slate-800">
  <header className="flex flex-wrap items-end justify-between gap-3 border-b border-[#ded4c4] pb-4">
   <div><p className="text-xs font-bold uppercase tracking-widest text-[#a77735]">Atención comercial</p>
   <h1 className="mt-1 font-serif text-3xl font-bold text-[#003647]">Solicitudes de disponibilidad</h1>
   <p className="mt-2 text-sm text-slate-600">Interés confirmado por el huésped. No crea ni bloquea habitaciones.</p></div>
   <button type="button" onClick={load} className="flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm font-semibold"><RefreshCw size={16}/> Actualizar</button>
  </header>
  <div className="flex flex-wrap items-center gap-3 bg-white p-4 border border-[#ded4c4]">
   <label className="text-sm font-medium">Estado <select className="ml-2 rounded border p-2" value={filter} onChange={e=>{setFilter(e.target.value);setOffset(0);}}><option value="">Todos</option>{Object.entries(states).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   {id&&<button className="text-sm text-blue-700 underline" onClick={()=>{setParams({});setOffset(0);}}>Ver todas las solicitudes</button>}
   <span className="ml-auto text-sm text-slate-500">{rows.length} en esta página</span>
  </div>
  {error&&<div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-800">{error}</div>}
  {loading?<p className="p-6 text-slate-500">Cargando solicitudes…</p>:!rows.length?<div className="border border-[#ded4c4] bg-white p-10 text-center"><Inbox className="mx-auto mb-3 text-[#a77735]"/><p>No hay solicitudes para este filtro.</p></div>:
  <div className="grid gap-4 xl:grid-cols-2">{rows.map(row=><article key={row.id} className="space-y-4 border border-[#ded4c4] bg-white p-5">
   <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs text-slate-500">Solicitud #{row.id} · {formatDate(row.created_at)}</p><h2 className="mt-1 font-serif text-xl font-bold text-[#003647]">{row.customer_name||"Huésped sin nombre confirmado"}</h2><p className="text-sm capitalize text-slate-600">{row.channel}</p></div>
    <span className={"rounded-full px-3 py-1 text-xs font-semibold "+color[row.status]}>{states[row.status]}</span></div>
   <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm"><div><p className="text-slate-500">Habitación</p><p className="font-semibold">{row.room_name||"Pendiente"}</p></div><div><p className="text-slate-500">Tarifa referencial</p><p className="font-semibold">{row.reference_rate?"S/ "+row.reference_rate+" / noche":"Pendiente"}</p></div>
    <div><p className="flex items-center gap-1 text-slate-500"><CalendarDays size={14}/> Fechas indicadas</p><p className="break-words">{row.dates_text||"Pendiente"}</p></div><div><p className="flex items-center gap-1 text-slate-500"><Users size={14}/> Huéspedes</p><p className="break-words">{row.guests_text||"Pendiente"}</p></div></div>
   {row.preferences_text&&<p className="text-sm"><span className="text-slate-500">Preferencias: </span>{row.preferences_text}</p>}
   <div className="border-t pt-3 text-xs flex flex-wrap gap-2 items-center"><Mail size={15}/><strong>Correo: {mail[row.notify_status]||row.notify_status}</strong>{row.notified_at&&<span>{formatDate(row.notified_at)}</span>}{row.last_error&&<span className="text-amber-800">{row.last_error}</span>}</div>
   <div className="flex flex-wrap justify-between gap-2 border-t pt-3"><Link className="flex items-center gap-1 rounded bg-[#003647] px-3 py-2 text-sm font-semibold text-white" to={"/admin/mensajes?channel="+encodeURIComponent(row.channel)+"&contact="+encodeURIComponent(row.external_user_id)}><MessageSquare size={15}/> Abrir conversación</Link>
    <label className="text-sm">Estado <select disabled={busy===row.id} value={row.status} onChange={e=>update(row,e.target.value)} className="rounded border p-2"><option value="collecting" disabled>Nueva · faltan datos</option>{Object.entries(states).filter(([k])=>k!=="collecting").map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>
  </article>)}</div>}
  <div className="flex justify-end gap-2"><button disabled={!offset||loading} onClick={()=>setOffset(Math.max(0,offset-50))} className="rounded border bg-white px-3 py-2 disabled:opacity-50">Anterior</button><button disabled={rows.length!==50||loading} onClick={()=>setOffset(offset+50)} className="rounded border bg-white px-3 py-2 disabled:opacity-50">Siguiente</button></div>
 </section>;
}
