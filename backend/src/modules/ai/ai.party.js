import {withAssistantEmoji} from "./ai.presentation.js";
import {approvedLimits, exceedsLimit} from "./ai.special-stay.js";
import {categoryBedPlan,guestComposition} from "../rooms/guestComposition.js";
import { REFERENCE_RATES, activeUnits } from "./ai.consultation.js";
import { WEB_SEASON } from "../rooms/webSeasonPricing.js";

// Only supplied by server code. The model extracts facts, never money or policy.
const day = 86400000;
const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0,10)===s;
const iso = t => new Date(t).toISOString().slice(0,10);

export function planParty(stay, catalog, rules={}) {
  const {adults,ages,separateBeds=false,requested=[],arrival,departure,nights,roomCount}=stay;
  if (exceedsLimit(stay,approvedLimits(rules))) return {ask:"special"};
  if (!Number.isInteger(adults)||adults<1||!Array.isArray(ages)) return {ask:"party"};
  const people=adults+ages.length;
  const dated=!!(arrival||departure);
  if (dated && (!valid(arrival)||!valid(departure))) return {ask:"dates"};
  const length=dated?(Date.parse(departure)-Date.parse(arrival))/day:nights;
  if (length!=null && (!Number.isInteger(length)||length<1)) return {ask:"dates"};
  // The MVP figures 8/5 are examples. No commercial limit without approval.
  if (people>rules.maxGuests || length>rules.maxNights) return {ask:"special"};
  if (ages.some(a=>!Number.isInteger(a)||a<0||a>17)) return {ask:"ages"};
  if (people>32 || length>366 || roomCount>adults || (roomCount!=null && (!Number.isInteger(roomCount)||roomCount<1))) return {ask:"split"};
  const days=dated?Array.from({length},(_,i)=>iso(Date.parse(arrival)+i*day)):[];
  if(!catalog.length)return {ask:"policy"};
  const verified=key=>rules[key]?.review_status==="verified"?rules[key].config:null;
  const child=verified("ninos_5_8"),free=verified("ninos_0_4"),older=verified("ninos_9_mas");
  const pets=stay.pets??0, pet=verified("mascotas");
  if(!Number.isInteger(pets)||pets<0||pets>20)return {ask:"split"};
  if(ages.some(a=>a<=4)&&(!free?.no_charge_when_using_existing_beds||free.max_age!==4) ||
     ages.some(a=>a>=5&&a<=8)&&(!(child?.amount_pen>=0)||child.min_age!==5||child.max_age!==8||child.charge_frequency!=="child_per_night") ||
     ages.some(a=>a>=9)&&(!older?.adult_rate_confirmed||older.min_age!==9) ||
     pets&&(!(pet?.amount_pen>=0)||pet.charge_frequency!=="pet_per_night"))return {ask:"policy"};
  const fees=ages.filter(a=>a>=5&&a<=8).length*(child?.amount_pen||0);
  const petCost=pets*(pet?.amount_pen||0);
  const wanted=new Set(requested);
  const rank=(a,b)=>a.penalty-b.penalty || a.rooms.length-b.rooms.length || a.cents-b.cents || a.extra-b.extra;
  const ordered=[...ages].sort((a,b)=>b-a);
  const options=new Map();
  // Only adult-accompanied rooms. Use actual bed descriptions and approved
  // occupancy amounts. No calls to the inventory or booking services.
  function choices(adultCount,from,to){
    const key=[adultCount,from,to].join("/");
    if(options.has(key))return options.get(key);
    const state={adults:adultCount,children:to-from,child_ages:ordered.slice(from,to),
      family_bed_arrangement_confirmed:stay.parentsShare===true,
      bed_preference:separateBeds?"separate":null,young_children_share_bed:!separateBeds&&stay.shareYoung===true};
    const party=guestComposition(state), rows=[];
    for(const row of catalog){
      const ref=REFERENCE_RATES.find(r=>r.slug===row.slug);
      if(!ref || !activeUnits(row))continue;
      if("price_per_night" in row && !(Number.isFinite(row.price_per_night) && row.price_per_night>0))continue;
      const layout=categoryBedPlan(row,state,{allowAssumedSharing:false});
      if(!layout.fits||!layout.beds.known||layout.required_places>row.capacity+Number(layout.parents_share_one_half_bed))continue;
      const base = party.pricedAdults === row.capacity && "price_per_night" in row
        ? row.price_per_night : row.occupancy_rates?.[party.pricedAdults];
      const seasonal=WEB_SEASON.rates[ref.slug];
      const nightly=days.length?days.map(d=>d>=WEB_SEASON.start&&d<=WEB_SEASON.end?seasonal:base):[base];
      if(nightly.some(n=>!Number.isFinite(n)||n<=0))continue;
      const cents=nightly.reduce((a,n)=>a+Math.round(n*100),0)*(dated?1:(length||1));
      rows.push({slug:ref.slug,name:row.name || ref.name,units:activeUnits(row),count:party.total,adults:adultCount,ages:state.child_ages,
        cents,beds:layout.beds.double+layout.beds.single,nightly,shared:layout.shared_children,parentsShare:layout.parents_share_one_half_bed,
        extra:row.capacity-party.pricedAdults});
    }
    options.set(key,rows);
    return rows;
  }
  let states=new Map([["0/0",[{rooms:[],a:0,k:0,cents:Math.round((fees+petCost)*100)*(length||1),penalty:0,extra:0}]]]);
  const plans=[];
  for(let n=1;n<=Math.min(adults,roomCount||adults);n++){
    const next=new Map();
    for(const paths of states.values())for(const path of paths){
      for(let a=1;a<=Math.min(5,adults-path.a);a++){
        for(let k=path.k;k<=Math.min(ordered.length,path.k+8);k++){
          if(path.a+a===adults&&k!==ordered.length)continue;
          for(const o of choices(a,path.k,k)){
            // Check before pruning so impossible options cannot displace valid ones.
            if (path.rooms.filter(r => r.slug === o.slug).length >= o.units) continue;
            const total=(path.a+a)+"/"+k;
            const candidate={rooms:[...path.rooms,o],a:path.a+a,k,cents:path.cents+o.cents,
              penalty:path.penalty+Number(wanted.size>0&&!wanted.has(o.slug)),extra:path.extra+o.extra};
            const bucket=next.get(total)||[];
            const key=candidate.rooms.map(r=>r.slug).sort().join("+");
            const existing=bucket.findIndex(p=>p.key===key);
            if(existing>=0&&rank(candidate,bucket[existing])>=0)continue;
            if(existing>=0)bucket.splice(existing,1);
            bucket.push({...candidate,key});
            next.set(total,bucket.sort(rank).slice(0,3));
          }
        }
      }
    }
    states=next;
    if(!roomCount||roomCount===n)plans.push(...(states.get(adults+"/"+ages.length)||[]));
    if(!roomCount&&plans.some(p=>!p.penalty)&&(plans.length>=2||wanted.size===1))break;
  }
  plans.sort(rank);
  if(!plans.length)return {ask:"split"};
  const best=plans[0];
  const remaining=plans.slice(1).filter(p=>!wanted.size||best.penalty||!p.penalty);
  // Show a different bed layout for two guests when possible.
  let alternative=(!wanted.size && people===2 && !separateBeds &&
      remaining.find(p=>p.key==="doble")) ||
      remaining.sort((a,b)=>a.penalty-b.penalty||a.cents-b.cents||rank(a,b))[0];
  // A conditional comparison is not permission to use a shared bed.
  if(!separateBeds && stay.shareYoung==null && ages.some(age=>age<=4)){
    const shared=planParty({...stay,shareYoung:true},catalog,rules).plans?.[0];
    if(shared && shared.cents<best.cents && shared.rooms.some(r=>r.shared)){
      alternative={...shared,conditional:true};
    }
  }
  return {plans:[best,alternative].filter(Boolean),people,length,dated,arrival,departure,
    children:ages.length,fees,pets,petCost,web:days.some(d=>d>=WEB_SEASON.start&&d<=WEB_SEASON.end),unmatched:best.penalty>0};
}

const copy={
 es:["¿Cuántos adultos y niños viajan?","¿Qué edad tiene cada menor? Incluye a los bebés.","¿Qué día llegas y qué día sales?","¿Cómo prefieres distribuir al grupo entre habitaciones?","Para una propuesta personalizada, indícanos el nombre, contacto, fechas y composición del grupo.","Opciones de alojamiento","personas","camas","por noche","noches","Estimado con tarifa web","Estimado base","Una plaza por persona, sin aplicar descuentos ni cargos infantiles pendientes.","La preferencia indicada no cubre al grupo. Otras opciones","La disponibilidad se confirma por separado."],
 en:["How many adults and children?","How old is each child, including babies?","What are your arrival and departure dates?","How would you split the group between rooms?","For a custom proposal please provide a name, contact, dates and group details.","Room options","guests","beds","per night","nights","Estimate including web rates","Base estimate","One place per guest. No unconfirmed child charges or discounts included.","Other options to fit your group","Availability is confirmed separately."],
 pt:["Quantos adultos e crianças?","Qual a idade de cada criança, incluindo bebês?","Quais são as datas de entrada e saída?","Como prefere dividir o grupo entre quartos?","Para uma proposta personalizada, informe nome, contato, datas e grupo.","Opções de hospedagem","pessoas","camas","por noite","noites","Estimativa com tarifa web","Estimativa base","Uma vaga por pessoa, sem descontos ou taxas infantis não confirmados.","Outras opções para o grupo","A disponibilidade é confirmada separadamente."],
 fr:["Combien d’adultes et d’enfants ?","Quel âge a chaque enfant, bébés compris ?","Quelles sont les dates d’arrivée et de départ ?","Comment répartir le groupe entre les chambres ?","Pour une offre personnalisée, précisez le nom, les coordonnées, les dates et le groupe.","Options de séjour","personnes","lits","par nuit","nuits","Estimation avec tarif web","Estimation de base","Une place par personne, sans remise ni supplément enfant non confirmé.","Autres options pour votre groupe","Disponibilité à confirmer séparément."]
};
export function describeParty(plan,lang="es"){
  const w=copy[lang]||copy.es;
  const labels=({
    es:["Niños de 5 a 8","Mascotas (sujeto a autorización)","Compartiendo cama con sus padres","Falta validar la tarifa aplicable. ¿Deseas revisar las opciones con el equipo?","adultos","edades"],
    en:["Children aged 5–8","Pets (subject to approval)","Sharing a parent’s bed","The applicable rate needs review. Would you like help?","adults","ages"],
    pt:["Crianças de 5 a 8","Animais (sujeito a aprovação)","Dividindo cama com os pais","A tarifa precisa de validação. Deseja ajuda?","adultos","idades"],
    fr:["Enfants de 5 à 8 ans","Animaux (sous réserve)","Lit partagé avec les parents","Le tarif doit être vérifié. Souhaitez-vous de l’aide ?","adultes","âges"]
  })[lang]||[];
  const parents=({es:"dos padres comparten una cama de 1½ plazas",en:"parents share a 1½ bed",pt:"pais compartilham uma cama de 1½ praça",fr:"les parents partagent un lit d’une place et demie"})[lang];
  if(plan.ask==="policy")return labels[3];
  if(plan.ask)return w[["party","ages","dates","split","special"].indexOf(plan.ask)];
  const dates=plan.dated?" · "+[plan.arrival,plan.departure].map(d=>d.split("-").reverse().join("/")).join(" – "):"";
  const heading=w[plan.unmatched?13:5]+" · "+w[6]+": "+plan.people+dates;
  const lines=plan.plans.map(({rooms,cents,conditional},i)=>{
    const parts=rooms.map(r=>{
      const counts=new Map();
      for(const n of r.nightly)counts.set(n,(counts.get(n)||0)+(plan.dated?1:(plan.length||1)));
      const breakdown=[...counts].map(([n,k])=>k+" × S/ "+n).join(" + ");
      return r.name+" ("+labels[4]+": "+r.adults+(r.ages.length?", "+labels[5]+": "+r.ages.join(", "):"")+(r.parentsShare?" · "+parents: "")+(r.shared?" · "+labels[2]+" × "+r.shared:"")+", "+w[7]+": "+r.beds+") · "+breakdown;
    });
    for(const [idx,fee] of [plan.fees,plan.petCost].entries())if(fee)parts.push(labels[idx]+(idx===1?" × "+plan.pets:"")+" · "+(plan.length||1)+" × S/ "+fee);
    const condition=conditional?({
      es:"Solo si aceptan compartir cama con los menores de 5 años",
      en:"Only if you agree to share a bed with children under 5",
      pt:"Somente se aceitarem compartilhar a cama com menores de 5 anos",
      fr:"Uniquement si vous acceptez de partager un lit avec les moins de 5 ans"
    })[lang]+"\n":"";
    const option=lang==="es" && plan.plans.length>1 ? (i===0?"Opción recomendada":"Alternativa")+"\n" : "";
    return (i+1)+". "+option+condition+parts.join("\n+ ")+"\n"+w[plan.web?10:11]+" S/ "+cents/100+(plan.length?"":" "+w[8]);
  });
  return [heading,...lines,plan.dated?w[14]:w[2]].filter(Boolean).join("\n\n");
}

// Recreate a single adult-only estimate from trusted catalog data. Any change
// in price or ambiguity falls back to full interpretation of the conversation.
// Reconstruct only a single, unambiguous adult quote from our own last
// turn. Never trust an amount or an edited copy supplied by a guest.
export function partyRevision(message, history, catalog, lang="es"){
  if(lang!=="es")return null;
  const last=history.at(-1);
  if((last?.author??last?.role)!=="assistant")return null;
  const prefix="Sí, así es 😊\n";
  const previous=String(last.content||"").replace(/^Sí, así es 😊\n/,"");
  const match=previous.match(/^Opciones de alojamiento · personas: (\d+) · (\d\d\/\d\d\/\d{4}) – (\d\d\/\d\d\/\d{4})\n\n1\. (.+?) \(adultos: (\d+), camas:/);
  if(!match||match[1]!==match[5])return null;
  const ref=catalog.find(r=>(r.name || REFERENCE_RATES.find(x=>x.slug===r.slug)?.name)===match[4]);
  if(!ref)return null;
  const [arrival,departure]=match.slice(2,4).map(v=>v.split("/").reverse().join("-"));
  const facts={adults:Number(match[1]),ages:[],arrival,departure,requested:[ref.slug],roomCount:1};
  const plan=planParty(facts,catalog);
  if(plan.plans?.length!==1)return null;
  const exact=describeParty(plan);
  if(previous!==exact && previous!==withAssistantEmoji(exact))return null;
  const text=message.normalize("NFD").replace(/[\u0300-\u036f¿?¡!]/g,"").toLowerCase().trim();
  const amount=text.match(/^(?:(?:o\s*sea|entonces|en total|serian?|sale|son|total)\s+)*(?:s\/\s*)?(\d{2,6})(?:[.,]00)?(?: soles)?(?: en total)?[.]?$/);
  if(amount)return {stay:facts,prefix:Number(amount[1])*100===plan.plans[0].cents?prefix:""};
  const change=text.match(/^(?:y |mejor |si fueran |por |para )*(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete) noches?( mas)?$/);
  if(!change)return null;
  const n=Number(change[1])||["","una","dos","tres","cuatro","cinco","seis","siete"].indexOf(change[1]);
  if(n<1)return null;
  return {stay:{...facts,departure:iso(Date.parse(change[2]?departure:arrival)+n*day)},prefix:""};
}

export function partyFollowUp(message, history, catalog, lang="es"){
  const revision=partyRevision(message,history,catalog,lang);
  return revision ? revision.prefix+describeParty(planParty(revision.stay,catalog),lang) : null;
}

// Narrow, self-contained Spanish price questions can be solved even during
// model outages. Never infer an omitted year, age, room preference or charge.
export function explicitFamilyStay(message){
  const clean=String(message).normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[¿?¡!,.:;]/g," ").replace(/\s+/g," ").trim();
  const numeric=clean.replace(/\b(un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/g,
    word=>word==="una"?1:["","un","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce"].indexOf(word));
  const m=numeric.match(/^(?:hola )?(?:somos |para )?(\d{1,2}) adultos?(?: y (\d{1,2}) (?:ninos?|menores?|hijos?) de (\d{1,2}(?: y \d{1,2})?)(?: anos?)?)? del (\d{1,2}) al (\d{1,2}) de ([a-z]+) (?:de |del )?(\d{4}) (?:que (?:combinacion de habitaciones|opcion conviene|habitacion recomiendan) y )?cuanto (?:en total|cuesta|sale|saldria|me saldria|seria|seria en total)$/);
  if(!m)return null;
  const ages=m[3]?m[3].split(" y ").map(Number):[];
  const month="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ").indexOf(m[6])+1;
  if(!month||!Number(m[1])||ages.length!==Number(m[2]||0)||ages.some(age=>age>17))return null;
  const date=d=>m[7]+"-"+String(month).padStart(2,"0")+"-"+d.padStart(2,"0");
  const arrival=date(m[4]),departure=date(m[5]);
  if(!valid(arrival)||!valid(departure)||arrival>=departure)return null;
  return {adults:Number(m[1]),ages,arrival,departure};
}
