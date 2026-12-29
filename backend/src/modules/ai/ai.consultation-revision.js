import {referencedQuotedOption} from "./ai.quote-choice.js";
import {describeParty,planParty} from "./ai.party.js";
import {withAssistantEmoji} from "./ai.presentation.js";
import {stayEstimate} from "./ai.stay-estimate.js";
import {approvedLimits,exceedsLimit,pastArrivalQuestion,specialStay} from "./ai.special-stay.js";

const question="¿Qué opción quieres recalcular con ese cambio de noches? Responde 1 o 2. 😊";
const sharing="Esta opción requiere compartir cama con menores de 5 años. ¿Están de acuerdo en compartirla para la nueva estadía?";
const refresh="Para actualizar el cálculo, ¿me confirmas la habitación, las fechas y quiénes viajan, con las edades de los menores?";
const info=reply=>({reply,deterministic:true,responseId:null,mode:"consultation_information"});
const role=m=>m?.author ?? m?.role;
const normalized=s=>String(s).normalize("NFD").replace(/[\u0300-\u036f¿?¡!.,]/g,"").toLowerCase().trim();
const day=86400000;

function duration(message) {
  const text=normalized(message).replace(/\s+/g," ").replace(/ por favor$/,"");
  const extra=text.match(/^(?:y )?(?:(?:agrega|suma|anade|aumenta)(?:me)? |otras? )(?:(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete) )?noches?(?: mas| adicionales?)?$/);
  if(extra && (extra[1] || /\botra noche\b/.test(text))){
    const n=Number(extra[1])||["","una","dos","tres","cuatro","cinco","seis","siete"].indexOf(extra[1]||"una");
    return n>0 ? {n,add:true} : null;
  }
  const match=text.replace(/ adicionales?$/," mas").match(/^(?:y |mejor |si fueran |por |para )*(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete) noches?( mas)?$/);
  if(!match)return null;
  const n=Number(match[1])||["","una","dos","tres","cuatro","cinco","seis","siete"].indexOf(match[1]);
  return n>0 ? {n,add:Boolean(match[2])} : null;
}

// Recover only the immediately preceding server quote, never prices typed
// by guests. A selection must be adjacent to our own clarification.
function selection(message,history) {
  if(role(history.at(-1))!=="assistant")return null;
  let change=duration(message);
  if(change)return {change,raw:history.at(-1).content};
  if(history.at(-1).content!==question || !["user","client"].includes(role(history.at(-2))) ||
      role(history.at(-3))!=="assistant")return null;
  change=duration(history.at(-2).content);
  if(!change)return null;
  const pick=normalized(message).match(/^(?:la )?(?:opcion )?(1|2|primera|segunda|recomendada|alternativa)(?: opcion)?(?: por favor)?$/);
  if(!pick){
    const name=normalized(message).replace(/^(?:prefiero |elijo |quiero )?(?:la )?/,"").replace(/ por favor$/,"");
    if(!/^(?:triple|doble|matrimonial(?: ejecutiva)?|familiar(?: [12])?)$/.test(name))return null;
    return {change,raw:history.at(-3).content,name};
  }
  return {change,raw:history.at(-3).content,index:["1","primera","recomendada"].includes(pick[1])?0:1};
}

function roomOptions(raw,dates,rates) {
  const options=[];
  for(const line of raw.split("\n")){
    const [name,quantity]=line.split(" · ");
    const rate=rates.find(r=>r.name===name);
    if(rate)options.push({slug:rate.slug,rooms:quantity?Number(quantity.split(" ")[0]):1});
  }
  if(!options.length || stayEstimate({...dates,options},"es",rates)!==raw)return null;
  return options;
}

function groupOptions(raw,dates,catalog,policies) {
  const first=raw.split("\n\n")[1];
  if(!first)return null;
  const rooms=[...first.matchAll(/\(adultos: (\d+)(?:, edades: (\d+(?:, \d+)*))?/g)];
  if(!rooms.length)return null;
  const adults=rooms.reduce((n,r)=>n+Number(r[1]),0);
  const ages=rooms.flatMap(r=>r[2]?r[2].split(", ").map(Number):[]);
  // Never infer pet count from a historical fee. A tariff change would
  // silently change the number of pets. Legacy quotes must be refreshed.
  const pets=Number(first.match(/Mascotas \(sujeto a autorización\) × (\d+) · /)?.[1]||0);
  const facts={...dates,adults,ages,pets};
  // Require a complete round trip against today's catalog, including the
  // distribution of children, supplements and any sharing conditions.
  // A selected option is stored in delivered assistant history, scoped to
  // this chat. Rebuild it from current policies even after a process restart.
  if(!raw.includes("\n\n2. Alternativa\n")){
    const names=first.split("\n").filter(line=>line.includes(" (adultos:"))
      .map(line=>line.replace(/^(?:1\.|\+) /,"").split(" (adultos:")[0]);
    const requested=names.map(name=>catalog.find(c=>c.name===name)?.slug);
    if(requested.length!==rooms.length || requested.some(x=>!x))return null;
    const state={...facts,requested,roomCount:requested.length,
      shareYoung:first.includes("Compartiendo cama con sus padres") || false,
      parentsShare:first.includes("dos padres comparten")};
    const key=[...requested].sort().join("+");
    for(const separateBeds of [false,true]){
      const plan=planParty({...state,separateBeds},catalog,policies);
      const match=plan.plans?.find(p=>p.key===key && !p.conditional);
      if(!match)continue;
      const rendered=describeParty({...plan,plans:[match]});
      if(raw===rendered || raw===withAssistantEmoji(rendered))
        return {facts:{...state,separateBeds},plans:[match]};
    }
    return null;
  }
  const unmatched=raw.startsWith("La preferencia indicada");
  const preferences=unmatched ? catalog.map(r=>[r.slug]) : [[],...catalog.filter(r=>first.includes(r.name+" (adultos:")).map(r=>[r.slug])];
  for(const requested of preferences)for(const separateBeds of [false,true]){
    const plan=planParty({...facts,separateBeds,requested},catalog,policies);
    const rendered=describeParty(plan);
    if(plan.plans?.length===2 && (raw===rendered || raw===withAssistantEmoji(rendered)))
      return {facts:{...facts,separateBeds},plans:plan.plans};
  }
  return null;
}

export function quoteChoice({message,history,lang,today,catalog,rates,policies}) {
  if(lang!=="es")return null;
  const pending=role(history.at(-1))==="assistant" && history.at(-1).content===withAssistantEmoji(sharing)
    && ["client","user"].includes(role(history.at(-2)));
  const accept=pending && /^(?:si(?: por favor)?|(?:si )?(?:acepto|aceptamos|de acuerdo)(?: compartir cama)?)$/.test(normalized(message));
  const decline=pending && /^(?:no|no gracias|no acepto|sin compartir cama)$/.test(normalized(message));
  const turn=accept || decline ? selection(history.at(-2).content,history.slice(0,-2)) : selection(message,history);
  if(!turn?.raw)return null;
  const {raw,change}=turn;
  let index=turn.index;
  const group=/^(?:Opciones de alojamiento|La preferencia indicada no cubre al grupo)/.test(raw)
    && raw.includes("\n\n1. ");
  const room=raw.startsWith("Estimado de alojamiento · ");
  if(!group&&!room)return null;
  const range=raw.split("\n")[0].match(/(\d\d\/\d\d\/\d{4}) – (\d\d\/\d\d\/\d{4})/);
  if(!range)return info(refresh);
  const [arrival,departure]=range.slice(1).map(d=>d.split("/").reverse().join("-"));
  const dates={arrival,departure};
  const limits=approvedLimits(policies);
  const options=room && roomOptions(raw,dates,rates);
  const party=group && groupOptions(raw,dates,catalog,policies);
  if(!party&&!options)return info(refresh);
  const end=Date.parse(change.add?departure:arrival)+change.n*day;
  const revised={...(party?.facts || dates),departure:new Date(end).toISOString().slice(0,10)};
  if(exceedsLimit(revised,limits))return specialStay(lang);
  const past=pastArrivalQuestion(arrival,today,lang);
  if(past)return info(past);
  if(room && limits.maxGuests)return info("¿Cuántos adultos y menores viajan? Indícame las edades de los menores para revisar la estadía ampliada.");
  if(turn.name){
    const choices=party ? party.plans.map(p=>p.rooms) : options.map(r=>[r]);
    const matches=choices.flatMap((rooms,i)=>referencedQuotedOption(turn.name,
      [...new Set(rooms.map(r=>r.slug))].map(category_slug=>({category_slug}))) ? [i] : []);
    if(matches.length!==1)return info(question);
    index=matches[0];
  }
  if(party && party.plans.length===1 && index==null)index=0;
  if(index==null && (party || options.length===2))return info(question);
  if(room){
    if(options.length>2)return info("¿Qué categoría de habitación quieres recalcular?");
    const result=stayEstimate({...revised,options:[options[index??0]]},lang,rates);
    return {...info(result),estimated:true};
  }
  const chosen=party.plans[index];
  if(!chosen || ((accept || decline) && !chosen.conditional))return info(refresh);
  if(decline)return info(describeParty(planParty({...revised,shareYoung:false},catalog,policies)));
  if(chosen.conditional && !accept)return info(sharing);
  const requested=chosen.rooms.map(r=>r.slug);
  const updated=planParty({...revised,shareYoung:accept||revised.shareYoung,requested,roomCount:requested.length},catalog,policies);
  const matching=updated.plans?.find(p=>p.key===chosen.key&&!p.conditional);
  if(!matching)return info(refresh);
  return {...info(describeParty({...updated,plans:[matching]})),estimated:true};
}
