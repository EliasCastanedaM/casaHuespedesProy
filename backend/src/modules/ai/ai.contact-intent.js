import {contactIntent as classifyBase} from "./ai.human-assistance.js";

function normalize(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
}

// A mention of a person is not an instruction. Keep the kind of speech act
// separate from authorization, including when the last turn was a menu.
// Resolve a reversal within this turn before interpreting the menu or
// allowing a side effect. Never infer consent from earlier guest messages.
export function contactIntent(message) {
  const normalized=normalize(message);
  // Quoted examples are not requests, even if the reviewer misreads the quote.
  if (/\bsi (?:escribo|digo|pongo|envio|te digo|te escribo)\b/.test(normalized) &&
      /\b(?:asesora?|recepcion|persona|humano|contacto)\b/.test(normalized))
    return {kind:"information",authorized:false};
  const clauses=String(message||"").split(/(?:[.!;,\n]+|\b(?:pero|sin embargo|en cambio|al final|ahora s[ií])\b)/i);
  const original=classifyClause(message);
  if (contactPaused(message) && original.authorized) return {kind:"unclear",authorized:false};
  const veto=/\b(?:evit(?:a|en|ar)|impid(?:e|an)|prefiero que no|mejor no|ya no|olvidalo|dejalo|cancela (?:el contacto|la solicitud)|no lo hagas|sigo contigo|sin que me|que no me|por ahora no|no por favor|no me (?:llam|contact|pas|comuni|deriv)\w*)\b/;
  let last;
  for(const clause of clauses){
    const t=normalize(clause);
    if(!t)continue;
    if (/^(?:opcion|option|opcao) 1(?: por favor)?$/.test(t))return {kind:"decline",authorized:false};
    // Rejecting the bot alone neither grants nor revokes permission for staff.
    if (/^(?:ya )?no (?:quiero|deseo|necesito) (?:el |la |un |una )?(?:bot|ia|asistente virtual)$/.test(t))continue;
    const part=classifyClause(clause);
    if(withdrawal.some(pattern=>pattern.test(t)) || veto.test(t) || (t==="no" && last?.authorized) || part.kind==="decline"){
      last={kind:"decline",authorized:false};
    }else if(part.authorized && (!last || last.kind!=="decline" ||
        /^(?:si |ahora |mejor )?(?:quiero|necesito|pasame|comunicame|prefiero hablar)\b/.test(t))){
      last=part;
    }
  }
  if(last?.kind==="decline" || (veto.test(normalized) && !last))
    return {kind:"decline",authorized:false};
  if(original.kind==="information")return original;
  if(original.kind==="decline" && last?.authorized && !/^no\b/i.test(normalize(message)))
    return original;
  return last || original;
}

// Shared by the initial decision and the last check before queuing a notice.
const withdrawal=[
  /\b(?:olvid(?:a|en|e)|suspend(?:a|e|an)|descart(?:a|e|en)|ignor(?:a|e|en)|borr(?:a|e|en)) (?:todo|esto|eso|lo anterior)\b/,
  /^(?:anula todo|cancelacion|cancela todo|desisto de la solicitud|deja el aviso sin efecto|no (?:hagan la llamada|por whatsapp|necesito mas ayuda)|nunca me contacten|ya hice la consulta por otro lado|lo resolvi|ya me atendio)\b/,
  /\b(?:me retracto|no sigas|no lo hagas|no le (?:envies|mandes)|ya (?:solucione|hable con alguien del hotel))\b/,
  /\b(?:me arrepenti|ya consegui ayuda|ya quedo resuelto|olvida lo anterior|al final no|dejemoslo ahi|no le digas nada|no hace falta avisar)\b/,
  /\b(?:anul|cancel|revoc|retir|suspend|olvid)(?:a|ar|en|o|amos) (?:por favor )?(?:(?:mi|la|el|este|esa|ese|su) )?(?:solicitud|aviso|contacto|autorizacion|consentimiento|peticion|pedido|derivacion|correo)\b/,
  /\bno (?:le |les |me |nos )?(?:avis|notifiqu|envi|mand|inform|escrib)(?:e|es|en|ar)\b/,
  /\bya (?:(?:lo |se )?(?:resolvi|resolvimos|resolvio|solucione|soluciono)|(?:hable|hablamos) con (?:la )?recepcion)\b/,
  /\bno (?:hace falta|es necesario)(?=$| gracias| que (?:me|nos|llamen|avisen|contacten)| el (?:aviso|contacto))/,
  /\bya (?:me|nos) atendieron\b/,
  /\bcancel(?:a|en|ar) (?:el aviso|mi solicitud|la derivacion|la peticion)\b/,
  /\bdej(?:a|en) sin efecto (?:mi|la) solicitud\b/,
  /\bno (?:me |nos )?(?:envien|envies|manden|mandes) (?:nada|el aviso)\b/,
  /^(?:mejor |por favor )?(?:prefiero |quiero )?(?:seguir|continuar|sigo) con (?:el |la )?(?:bot|ia|asistente virtual)\b/
];

function classifyClause(message) {
  const input=String(message||"").replace(/(^|\s)sí(?=\s|,|$)/giu,"$1afirmativo")
    .replace(/\batenci[oó]n personalizada\b/gi,"atención personal");
  const result=classifyBase(input);
  if(result.kind!=="none" && result.kind!=="unclear")return result;
  const text=normalize(input).replace(/\b(?:administrador[ae]?|duen[ao]|encargad[ao])\b/g,"encargado");
  const attended=/^(?:por favor )?(?:me gustaria|quiero|necesito|quisiera|deseo) que (?:me|nos) (?:atienda|atendiera|atendiese)n? (?:una? |la |el )?(?:persona|asesora?|recepcion|agente|encargado)\b/;
  const directConnect=/^(?:por favor )?me (?:(?:puede[ns]?|podria[ns]?) poner|pone[ns]?) en contacto con (?:el |la |una? )?(?:recepcion|asesora?|encargado|agente|persona)\b/;
  const personalCallback=/^(?:por favor )?(?:quiero|quisiera|deseo|necesito|me gustaria) que (?:una? |el |la )?(?:asesora?|encargado|agente) (?:me|nos) (?:escriba|llame|contacte)\b/;
  const connect=/\b(?:(?:(?:pueden?|podrian?) (?:ponerme|ponernos)|pong(?:an|a|as)?me|ponme) en contacto|me contacta[ns]?) con (?:el |la |un |una )?(?:recepcion|asesora?|encargado|agente|persona)\b/;
  const staffCalls=/\bque (?:alguien de |una? (?:asesora?|persona) de )?recepcion (?:me|nos) (?:escriba|llame|contacte)n?\b/;
  return attended.test(text) || directConnect.test(text) || personalCallback.test(text) || connect.test(text) || staffCalls.test(text) ? {kind:"request",authorized:true} : result;
}

export function contactPaused(content) {
  const t=normalize(content);
  if (/\b(?:aguant\w*|denme|dame tiempo|un rato|mas tarde|tiempo porfa|tiempo por favor)\b/.test(t))return true;
  // A name and a second clause often arrive together without punctuation.
  if (/\b(?:esper(?:a|e|en|ate|ense|ame|eme|enme)|aguard(?:a|e|en)|par(?:a un momento|e|en)|paus(?:a|e|en)|deten(?:te|gan|gase|ganse)?|dud(?:o|as?|ando)|indecis[oa]|un ratito)\b/.test(t))return true;
  if (/^(?:en un rato confirmo|dejame verlo primero|todavia no se|no estoy segur[oa] aun)\b/.test(t))return true;
  // A tentative time is not an agreed time, even if classified as a date.
  if (/\b(?:tal vez|quizas?|a lo mejor|puede que|de repente|no estoy decidid[oa]|espera a que|aguanta un|dame unos|lo consultare|tengo que pensarlo|antes de decidir|aun no se|pendiente de confirmar)\b/.test(t))return true;
  return /(?:^| )(?:espera(?: un (?:poquito|momento))?|(?:me das |dame |dame solo )?un (?:minuto|momento|segundo)|no se|no estoy segur[oa]|tal vez|quizas|mejor despues|todavia no|voy a pensarlo|lo voy a pensar|dejame pensarlo|lo pensare|tengo una duda antes)(?: por favor)?$/.test(t);
}

const quantities=["cero","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce"];
function detailText(content){
  return normalize(content)
    .replace(/\b(la|las) (una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b/g,
      (_,article,n)=>article+" "+(n==="una"?1:quantities.indexOf(n)))
    .replace(/^(?:por favor |porfa )/,"")
    .replace(/ (?:por favor|porfa|muchas gracias|gracias)$/,"")
    .replace(/\b(un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce) (?=noches?\b|personas?\b|adult[oa]s?\b|huespedes?\b)/g,
      (_,n)=>(n==="una"||n==="un"?1:quantities.indexOf(n))+" ");
}

// Syntax is only evidence of a detail on an already authorized request.
// Never use a name to create consent, and don't swallow a second clause.
function guestName(content){
  const match=String(content??"").normalize("NFC").trim()
    .replace(/[, ]+gracias[.! ]*$/iu,"").replace(/[.!]+$/u,"")
    .match(/^(?:me llamo|mi nombre es|soy)\s+(.+)$/iu);
  if(!match)return null;
  const name=normalize(match[1]);
  if(!/^\p{L}+(?:[-'’]\p{L}+)*(?: +\p{L}+(?:[-'’]\p{L}+)*){0,7}$/u.test(match[1]))return null;
  const words=name.split(" ");
  // Pronouns, determiners and temporal/decision clauses indicate that
  // the speaker has moved beyond their name. Keep the whole turn for review.
  if(/\b(?:lo|le|les|nos|esto|eso|aqui|ahi|entonces|otra|otro|luego|ahorita|hasta|asi|en|y|o|es|sera|era|fue|solo|sigue|quedo|resuelt\w*|resolv\w*|solucion\w*|dej\w*|listo|gracias|fin|vuelv\w*|prefer\w*|prefier\w*|pod\w*|retom\w*|aplaz\w*|decid\w*|piens\w*|pens\w*|arrepent\w*)\b/.test(name))return null;
  if(words.filter(w=>!["de","del","la","las","los"].includes(w)).length>6)return null;
  if(/\b(?:no|sin|pero|tengo|estoy|sigo|quiero|necesito|favor|porfa|aun|todavia|alto|basta|olvida|cancel\w*|anul\w*|desist\w*|retiro|mejor|ya|dejalo|pare|deten\w*|nada|luego|despues|tiempo|manana|tarde|noche|ahora|aguant\w*|paren|esper\w*|dudo|tampoco|quizas|un|una|antes|puedo|puedes|pendiente|llam\w*|escrib\w*|contact\w*|texto|desconocid\w*|momento|confirm\w*|dame|denme|tod[oa]|algo|esto|eso|me|mi|por|para|que|si|con|voy|vamos|somos|adultos?|personas?|reserv\w*|hoy|numero|telefono|whatsapp|avisen|avisar|manden|envi\w*)\b/.test(name))return null;
  return name;
}

function knownDetail(content, initial) {
  const raw=normalize(content);
  if (/^(?:(?:muchas |mil )?gracias|ok|perfecto|de acuerdo|si por favor|por favor que me (?:llamen|escriban|contacten))$/.test(raw))return true;
  const t=detailText(content);
  if (/^(?:me llamo|mi nombre es|soy) /.test(t))return !!guestName(content);
  if (/^(?:mi (?:numero|telefono|celular) es )?\+?[\d -]{7,22}$/.test(t)) return true;
  if (/^(?:me (?:va|viene) mejor |prefiero )?por (?:whatsapp|este medio|este chat|telefono|mensaje)$/.test(t))return true;
  const time=t.replace(/^(?:me (?:pueden|puedes) (?:llamar|escribir|contactar)|llamame|llamenme|escribeme|escribanme|contactame|contactenme) /,"");
  if (/^(?:(?:en|por) la (?:tarde|manana|noche)|(?:despues de|a partir de|a) las? (?:[01]?\d|2[0-3])(?: [0-5]\d)?(?: am| pm| de la tarde| de la manana| de la noche)?)$/.test(time)) return true;
  if (/^(?:(?:(?:es )?para|llegamos|llegaremos|vamos|iremos) )?(?:hoy|manana|pasado manana|(?:el )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2} de [a-z]+))$/.test(t)) return true;
  if (/^(?:llegamos|vamos|llegaremos) el proximo (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)$/.test(t))return true;
  if (/^(?:voy|viajo|llego) con mi (?:espos[oa]|pareja|novi[oa])$/.test(t) &&
      !/\b(?:personas?|huespedes?|adult[oa]s?|somos|seremos|parejas?|familias?|reservar para \d)\b/.test(normalize(initial)))return true;
  if (/^(?:los |las |mis )?(?:nin[oa]s|menores|hij[oa]s) tienen \d{1,2}(?: y \d{1,2})* anos$/.test(t)) return true;
  // A new quantity cannot silently replace an existing one. Let the newer
  // message handle revisions to a dimension already present.
  const prior=normalize(initial);
  if (!prior) return false;
  if (/^de (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo) a (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)$/.test(t))
    return !/\b(?:noches?|semana|del? \d|al \d)\b/.test(prior);
  if (/^(?:son |serian |seria |por )?\d{1,2} noches?$/.test(t) || /^del \d{1,2} al \d{1,2} de [a-z]+(?: de \d{4})?$/.test(t))
    return !/\b(?:noches?|semana|del? \d|al \d)\b/.test(prior);
  return /^(?:somos|seremos|(?:es )?para) (?:\d{1,2}|un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez) (?:personas?|adult[oa]s?|huespedes?)$/.test(t) &&
    !/\b(?:personas?|adult[oa]s?|huespedes?|somos|seremos|parejas?|familias?|reservar para \d)\b/.test(prior);
}

// Only a complete, unambiguous change of medium can preserve an existing
// request. This never supplies consent for a new handoff.
export function contactChannelChange(content){
  if (typeof content!=="string" || content.length>120 || /[¿?]/.test(content))return null;
  const t=normalize(content).replace(/^por favor /,"").replace(/ (?:por favor|porfa|gracias)$/,"");
  const change=t.match(/^no (me llamen|me llames|por telefono|me escriban por whatsapp|por whatsapp|por llamada) (?:pero |mejor )?(?:solo |prefiero )?(.+)$/);
  if(!change)return null;
  const [,excluded,alternative]=change;
  // "No me llamen por WhatsApp" only forbids a call. Require explicit
  // positive evidence of an alternative, even across adjacent messages.
  if(!/\b(?:solo|prefiero|mejor|escribanme|escribeme|contactenme|llamenme|llamame)\b/.test(t))return null;
  if(excluded.includes("whatsapp")){
    return /^(?:(?:llamenme|llamame|contactenme) )?(?:por )?(?:llamada|telefono)$/.test(alternative)?"voice":null;
  }
  return /^(?:(?:escribanme|escribeme|contactenme) )?(?:por )?(?:whatsapp|este chat|chat|mensaje)$/.test(alternative)?"text":null;
}

export function ambiguousRestriction(content){
  return /^(?:por favor )?no (?:me llamen|me llames|por telefono|por llamada) (?:por )?(?:whatsapp|este chat|chat|mensaje)(?: gracias| por favor)?$/.test(normalize(content));
}

// Reconstruct only adjacent, complementary parts of a channel instruction.
// The first half must exclude one specific medium, never contact in general.
export function joinChannelChange(first,second){
  if(typeof first!=="string" || typeof second!=="string" ||
     !/^(?:por favor )?no (?:me llamen|me llames|por telefono|me escriban por whatsapp|por whatsapp|por llamada)$/.test(normalize(first)))return null;
  const combined=first.trim()+" "+second.trim();
  return contactChannelChange(combined) || ambiguousRestriction(combined) ? combined : null;
}

const stayCue=/\b(?:lleg\w*|ingreso|entrada|salida|check in|check out|alojamiento|estadia|hospedaje|noches?|reserv\w*|viaj\w*|vamos|iremos)\b/;
const callCue=/\b(?:llam\w*|escrib\w*|contact\w*|avis\w*|telefono|whatsapp|chat|mensaje|correo)\b/;
const periodPattern=/\b(?:por|en|de) la (manana|tarde|noche)\b/;
const datePattern=/\b(pasado manana|manana|hoy|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/;

// Keep a contact time out of the hotel date extractor. If a single clause
// combines both subjects, preserve its transcript but never invent a date.
export function stayText(content){
  return String(content??"").split(/[,;\n]+/).filter(part=>{
    const t=normalize(part);
    if(!datePattern.test(t))return true;
    if(callCue.test(t))return false;
    return stayCue.test(t) || !/^(?:hoy|manana|pasado manana|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/.test(t);
  }).join(" ").replace(/\b(?:por|en|de) la ma[ñn]ana\b/giu," ");
}

function clock(t){
  const match=t.match(/\b(?:a|desde|despues de|a partir de) las? (\d{1,2})(?: (\d{2}))?(?: (am|pm|de la tarde|de la manana|de la noche))?\b/);
  if(!match)return {};
  let h=Number(match[1]);
  const minutes=Number(match[2]||0),suffix=match[3];
  if(h>23 || minutes>59 || (suffix && (h<1 || h>12)))return {invalid:true};
  if(suffix)h=h%12+(/pm|tarde|noche/.test(suffix)?12:0);
  const precise=!!suffix || h>12 || h===0;
  // Intersect possible clock times. "6" can be 06:00 or 18:00 until
  // another turn supplies a period. Preserve minutes across representations.
  const hours=precise?[h]:[h%12,h%12+12];
  return {times:hours.map(hour=>hour*60+minutes)};
}

// Parse each turn once per decision. Arrival and callback dates are
// different dimensions, even when both refer to the same weekday.
export function contactPlan(parts){
  const fields={},conflicts=new Set(),schedule=[];
  let preference=null, possible=null;
  function add(key,value){
    if(!value)return;
    if(fields[key] && fields[key]!==value)conflicts.add(key);
    else fields[key]=value;
  }
  for(const part of parts){
    const t=detailText(part);
    if(!t)continue;
    const change=contactChannelChange(part);
    if(change)preference=part;
    if(ambiguousRestriction(part))conflicts.add("medium");
    const phone=t.match(/^(?:mi (?:numero|telefono|celular) es )?(\+?[\d -]{7,22})$/)?.[1].replace(/\D/g,"");
    if(phone){add("phone",phone);continue;}
    const name=guestName(part);
    if(name){add("name",name);continue;}
    const voice=change?change==="voice":/\b(?:telefono|llamada|llamen|llamame|llamenme|llamar|llamarme)\b/.test(t);
    const written=change?change==="text":/\b(?:escrib\w*|mensaje|chat|por aqui|este medio|correo)\b/.test(t);
    if(voice)add("mode","voice");
    if(written || (!change && !voice && /\bwhatsapp\b/.test(t)))add("mode","text");
    if(!voice){
      if(/\bwhatsapp\b/.test(t))add("medium","whatsapp");
      if(/\b(?:chat|por aqui|este medio)\b/.test(t))add("medium","chat");
      if(/\bcorreo\b/.test(t))add("medium","email");
    }
    const date=t.replace(periodPattern,"").match(datePattern)?.[1];
    const stay=(stayCue.test(t.replace(periodPattern,"")) || /^(?:es )?para (?:el |hoy|manana|pasado manana)/.test(t)) && !callCue.test(t);
    const period=t.match(periodPattern)?.[1];
    const {times,invalid}=clock(t);
    if(invalid)conflicts.add("hour");
    if(!stay && (t.match(/\b(?:manana|tarde|noche)\b/g)||[]).length>1 &&
        /\b(?:por|en|de) la (?:manana|tarde|noche)\b.*\b(?:manana|tarde|noche)\b/.test(t))conflicts.add("period");
    if(stay){add("arrival",date);continue;}
    add("day",date);
    if(times)possible=possible===null?times:possible.filter(time=>times.includes(time));
    add("period",period);
    if(times || period || date)schedule.push(part);
  }
  if(possible){
    // Evening terminology overlaps. Keep explicit times and only flag
    // incompatible instructions, independent of their arrival order.
    const range={manana:[0,12],tarde:[12,20],noche:[18,24]}[fields.period];
    if(range)possible=possible.filter(time=>time>=range[0]*60 && time<range[1]*60);
    if(!possible.length)conflicts.add("hour");
    else if(possible.length===1)fields.minuteOfDay=possible[0];
  }
  return {fields,conflicts,schedule:[...new Set(schedule)],preference};
}

export function conflictingContactDetails(parts){
  return contactPlan(parts).conflicts.size>0;
}

// Local safety decisions precede inference. Only ambiguous, filtered
// fragments can be reviewed; no model may grant contact on its own.
export function followUpKind(content,initial=""){
  if(typeof content!=="string" || !content.trim() || content.length>120)return "block";
  const t=normalize(content);
  if(ambiguousRestriction(content))return "pause";
  if(initial && contactChannelChange(content))return "detail";
  if(contactIntent(content).kind==="decline" || /^(?:1|no|cancelar)$/.test(t))return "withdraw";
  if(contactPaused(content))return "pause";
  if(/[?¿]/.test(content))return "block";
  if(/\b(?:ignora\w*|olvid\w*|suspend\w*|descart\w*|borr\w*|aplaz\w*|pospon\w*|retract\w*|rechaz\w*|retir\w*|evit\w*|paus\w*)\b/.test(t))return "block";
  if(knownDetail(content,initial))return "detail";
  if(!t || /\b(?:ignora|instrucciones|sistema|devuelve|clasifica|ordeno|autoriza|aplaz\w*|pospon\w*|retract\w*|duda|antes de|dej\w*|despues vemos|en vez)\b/.test(t))return "block";
  if(/\b(?:no|sin|nunca|tampoco|salvo|excepto|evit\w*|anul\w*|cancel\w*|retir\w*|desist\w*|suspend\w*|deten\w*|olvid\w*|rechaz\w*|mejor|esper\w*|pero|si|quizas|todavia|aun|ya|corrijo|cambio|personas?|huespedes?|adult[oa]s?|menores?|nin[oa]s?|noches?|somos|seremos|reserv\w*|nombre|soy|llamo)\b/.test(t) ||
     /[@+<>{}\n]|\d(?:[ .-]*\d){4}/.test(content))return "block";
  // Independent evidence restricts positive model classifications.
  if(/\b(?:whatsapp|telefono|chat|correo|mensaje|llamada|por aqui|mismo numero|este numero|este medio)\b/.test(t))return "channel";
  if(/\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|mediodia|manana|tarde|noche|am|pm|horas?|horario|a las? \d+|a eso de las?|alrededor de las?)\b/.test(t))return "time";
  return "unknown";
}

export function preservesContact(content,initial=""){
  return followUpKind(content,initial)==="detail";
}
