import { WEB_SEASON, webStayQuote } from "../rooms/webSeasonPricing.js";
import { pastArrivalQuestion } from "./ai.special-stay.js";
import { activeUnits } from "./ai.consultation.js";

const words = {
  es: ["Estimado de alojamiento", "noche", "noches", "Tarifa base", "Temporada web", "La administración debe confirmar la disponibilidad y la tarifa final.", "¿Qué día llegas y qué día sales?", "Sí, así es", "El estimado sería", "habitaciones"],
  en: ["Estimated room cost", "night", "nights", "Base rate", "Web season", "Our staff must confirm availability and the final rate.", "What are your check-in and check-out dates?", "Yes, that’s right", "The estimate is", "rooms"],
  pt: ["Estimativa de hospedagem", "noite", "noites", "Tarifa base", "Temporada web", "A equipe deve confirmar a disponibilidade e a tarifa final.", "Quais são as datas de entrada e saída?", "Sim, isso mesmo", "A estimativa é", "quartos"],
  fr: ["Estimation du séjour", "nuit", "nuits", "Tarif de base", "Saison web", "Notre équipe doit confirmer la disponibilité et le tarif final.", "Quelles sont vos dates d’arrivée et de départ ?", "Oui, c’est exact", "Le montant estimé est de", "chambres"]
};

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(day+"T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === day;
}
const shortDate = day => day.split("-").reverse().join("/");
const money = n => "S/ " + n;
const nightsText = (n,w) => n+" "+w[n===1?1:2];

// The model extracts the stay only. Rates, date boundaries and totals come
// exclusively from the published catalog. Alternatives are never added together.
export function stayEstimate(stay, lang="es",rates=[]) {
  if (!stay?.options?.length) return null;
  const w=words[lang] || words.es;
  const {arrival, departure, nights} = stay;
  const dated=Boolean(arrival || departure);
  if (dated && (!validDay(arrival) || !validDay(departure))) return w[6];
  const count=dated ? (Date.parse(departure)-Date.parse(arrival))/86400000 : nights;
  if (!Number.isInteger(count) || count<1 || count>60) return w[6];
  const lines=[];
  for(const {slug, rooms} of stay.options.slice(0,rates.length)) {
    const category=rates.find(r=>r.slug===slug);
    if(!category || !Number.isInteger(rooms) || rooms<1 || rooms>activeUnits(category)) {
      return ({es:"Esa combinación requiere revisión. ¿Deseas que un asesor te ayude con otras opciones?",
        en:"Would you like an advisor to review other room options?",
        pt:"Deseja que um atendente avalie outras opções?",
        fr:"Souhaitez-vous examiner d’autres options avec un conseiller ?"})[lang] || w[5];
    }
    const base=category.night, seasonal=WEB_SEASON.rates[slug];
    const name=category.name+(rooms>1?" · "+rooms+" "+w[9]:"");
    const part=(n,price)=>nightsText(n,w)+" × "+money(price)+(rooms>1?" × "+rooms:"");
    if(dated) {
      const q=webStayQuote(slug,base,arrival,departure);
      const terms=[];
      if(q.regular_nights) terms.push(part(q.regular_nights,base));
      if(q.seasonal_nights) terms.push(part(q.seasonal_nights,seasonal));
      lines.push(name+"\n"+terms.join(" + ")+" = "+money(q.total_amount*rooms));
    } else {
      lines.push(name+"\n"+w[3]+": "+part(count,base)+" = "+money(count*base*rooms)+
        "\n"+w[4]+" ("+shortDate(WEB_SEASON.start)+" – "+shortDate(WEB_SEASON.end)+"): "+part(count,seasonal)+" = "+money(count*seasonal*rooms));
    }
  }
  const dates=dated?" · "+shortDate(arrival)+" – "+shortDate(departure):"";
  return w[0]+dates+" 😊\n"+lines.join("\n\n")+"\n\n"+w[5]+(dated?"":" "+w[6]);
}

// Resolve a bare amount against the immediately preceding, unambiguous quote.
// Ignore amounts from guests as pricing inputs, including incorrect guesses.
export function amountFollowUp(message,history,lang="es",rates=[],today){
  const t=String(message).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/,00(?=\D|$)/g,".00").replace(/[¿?¡!,]/g," ").replace(/\s+/g," ").trim();
  const match=t.match(/^(?:(?:o\s*sea|entonces|en total|seria[n]?|son|sale|so|that is|entao|donc|seriam|total|de)\s+)*(?:s\/\.?\s*)?(\d{2,6})(?:\.00)?(?:\s+soles)?(?:\s+en total)?\s*\.?$/);
  const last=history?.at(-1);
  if((last?.author ?? last?.role)!=="assistant")return null;
  const w=words[lang] || words.es;
  const prefix=w[7]+" 😊\n";
  const raw=last.content || "";
  const reply=raw.startsWith(prefix)?raw.slice(prefix.length):raw;
  const duration=t.match(/^(?:y |mejor |serian |en realidad |son |por |para |si fueran |si son |si fuera |si es |solo )*(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete) noches?( mas)?\.?$/);
  const range=t.match(/^(?:mejor |seria |en realidad |cambio )?del? (\d{1,2}\/\d{1,2}\/\d{4}) al? (\d{1,2}\/\d{1,2}\/\d{4})\.?$/);
  const repeat=/^(?:y )?(?:cuanto (?:me )?(?:saldria|seria|sale|es|cuesta)|cuanto|total|el total)(?: en total)?$/.test(t);
  if(!match && !duration && !range && !repeat)return null;
  const categories=rates.filter(r=>reply.includes(r.name));
  if(categories.length!==1)return null;
  const category=categories[0];
  const dates=reply.match(/(\d{2}\/\d{2}\/\d{4}) – (\d{2}\/\d{2}\/\d{4})/);
  let total, details;
  if(dates && reply.startsWith(w[0]+" · ") && (reply.match(/ = S\//g)||[]).length===1){
    const [start,end]=dates.slice(1).map(v=>v.split("/").reverse().join("-"));
    if(!validDay(start)||!validDay(end))return null;
    const rooms=Number(reply.match(/ · (\d+) (?:habitaciones|rooms|quartos|chambres)/)?.[1]||1);
    const exact=stayEstimate({arrival:start,departure:end,options:[{slug:category.slug,rooms}]},lang,rates);
    if(!exact || !reply.startsWith(exact))return null;
    const options=[{slug:category.slug,rooms}];
    if(range){
      const [arrival,departure]=range.slice(1).map(v=>v.split("/").reverse().map(n=>n.padStart(2,"0")).join("-"));
      return pastArrivalQuestion(arrival,today,lang) || stayEstimate({arrival,departure,options},lang,rates);
    }
    const past=pastArrivalQuestion(start,today,lang);
    if(past)return past;
    if(duration){
      const n=Number(duration[1])||["","una","dos","tres","cuatro","cinco","seis","siete"].indexOf(duration[1]);
      if(n<1 || n>60)return null;
      const departure=new Date(Date.parse(duration[2]?end:start)+n*86400000).toISOString().slice(0,10);
      return stayEstimate({arrival:start,departure,options},lang,rates);
    }
    total=Number(exact.split("\n")[2]?.split(" = S/ ")[1]);
    return match && Number(match[1])===total?prefix+exact:exact;
  }else{
    if(!match && !repeat)return null;
    const nightly=reply.match(/S\/\s*(\d+)(?:\.00)? por noche\b/i);
    const nights=reply.match(/\b(\d+) noches?\b/i);
    if(!nightly || !nights || (reply.match(/S\//g)||[]).length!==1 ||
       (reply.match(/\b\d+ noches?\b/gi)||[]).length!==1 || /habitaciones|descuento|suplemento|adicional|por persona/i.test(reply))return null;
    const rate=Number(nightly[1]), n=Number(nights[1]);
    if(n<1||n>60||![category.night,WEB_SEASON.rates[category.slug]].includes(rate))return null;
    total=rate*n;
    details=nightsText(n,w)+" × "+money(rate)+" = "+money(total);
  }
  if(!total)return null;
  return (Number(match?.[1])===total?w[7]+" 😊":w[0])+" · "+category.name+"\n"+details+"\n\n"+w[5];
}
