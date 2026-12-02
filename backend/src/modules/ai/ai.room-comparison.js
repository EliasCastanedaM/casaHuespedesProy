import { bedInventory } from '../rooms/guestComposition.js';

const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const family=c=>/^familiar(?:-|$)/.test(c.slug);
const key=b=>b.known?JSON.stringify([b.double,b.oneHalf,b.single-b.oneHalf]):null;
const join=(items,en)=>items.length<2?items[0]||'':items.slice(0,-1).join(', ')+(en?' and ':' y ')+items.at(-1);

function descriptiveFacts(category,en) {
  const text=clean(category.description);
  const floorMatch=text.match(/\b(segundo|tercer|tercero|cuarto|quinto|sexto|\d+)(?:\s*[.º°])?\s+piso\b/);
  const floorNumber=floorMatch&&({segundo:2,tercer:3,tercero:3,cuarto:4,quinto:5,sexto:6}[floorMatch[1]]||Number(floorMatch[1]));
  const views=[];
  // Category descriptions may explicitly contain several unit-level views.
  // Report that variation without assigning a view to the whole category.
  if(!/\b(?:sin|no tiene|no tienen) vista\b/.test(text)) {
    if(/\bvista interior\b/.test(text))views.push(en?'interior view':'vista interior');
    if(/\bvista al mar\b/.test(text))views.push((en?'sea view':'vista al mar')+
      (/vista al mar.{0,45}segunda fila/.test(text)?(en?' from the second row':' desde segunda fila'):''));
    if(/\bvista a la calle\b/.test(text))views.push(en?'street view':'vista a la calle');
  }
  return {floor:floorNumber?(en?`floor ${floorNumber}`:`${floorNumber}.º piso`):null,
    directTerrace:/acceso directo.{0,20}terraza/.test(text)?(en?'direct access to the shared terrace':'acceso directo a la terraza compartida'):null,
    view:views.length?join(views,en)+(views.length>1?(en?', depending on the room':', según la habitación'):''):null};
}

export function describeBeds(b,en) {
  if(!b.known)return en?'bed details not confirmed':'detalle de camas no confirmado';
  const parts=[];
  if(b.double)parts.push([b.double,en?'double':'2 plazas']);
  if(b.oneHalf)parts.push([b.oneHalf,en?'one-and-a-half-size':'1½ plazas']);
  if(b.single>b.oneHalf)parts.push([b.single-b.oneHalf,en?'single':'1 plaza']);
  const total=b.double+b.single;
  if(parts.length===1) {
    const [n,size]=parts[0];
    return en?`${n} ${size} ${n===1?'bed':'beds'}`:`${n} ${n===1?'cama':'camas'} de ${size}`;
  }
  return `${total} ${en?'beds':'camas'}: `+join(parts.map(([n,size])=>en?`${n} ${size}`:`${n} de ${size}`),en);
}

// Compare confirmed differences in the requested categories, not a catalogue.
// The shown quote resolves "familiar" only when exactly one family was offered.
export function formatRoomComparison(categories,message,language='es',{quoteOptions=[]}={}) {
  const available=categories.filter(c=>c.is_active!==false),text=clean(message),en=language==='en';
  const offered=Array.isArray(quoteOptions)?quoteOptions:[];
  let selected=available.filter(c=>!family(c) && (
    (c.slug==='doble' && /\b(?:dobles?|double)\b/.test(text)) ||
    (c.slug==='triple' && /\btriples?\b/.test(text)) ||
    (c.slug==='matrimonial' && /\bmatrimonial(?! ejecutiva)\b/.test(text)) ||
    (c.slug==='matrimonial-ejecutiva' && /\bmatrimonial ejecutiva\b/.test(text)) ||
    (c.slug!=='matrimonial' && text.includes(clean(c.name)))));
  const families=available.filter(family);
  const numbered=/\bfamiliar\s*(?:1|uno|2|dos)\b/.test(text);
  if(numbered) selected.push(...families.filter(c=>c.slug==='familiar'?/\bfamiliar\s*(?:1|uno)\b/.test(text):/\bfamiliar\s*(?:2|dos)\b/.test(text)));
  else if(/\bfamiliar(?:es)?\b/.test(text)) {
    const shown=families.filter(c=>offered.some(q=>q.category_slug===c.slug));
    if(/\bfamiliares\b/.test(text))selected.push(...families);
    else if(shown.length===1)selected.push(shown[0]);
    else if(families.length===1)selected.push(families[0]);
    else if(families.length>1)return en?`Which family category would you like to compare: ${families.map(c=>c.name).join(' or ')}?`
      :`¿Qué categoría familiar deseas comparar: ${families.map(c=>c.name).join(' o ')}?`;
  }
  const quadruple=/\b(?:cuadruples?|quadruples?)\b/.test(text);
  const lacksQuadruple=quadruple&&!available.some(c=>/cuadruple|quadruple/.test(clean(c.name)));
  if(lacksQuadruple&&!selected.some(family)) {
    const alternative=families.find(c=>Number(c.capacity)>=4);
    if(alternative)selected.unshift(alternative);
  }
  selected=[...new Map(selected.map(c=>[c.slug,c])).values()].slice(0,4);
  if(!selected.length)return null;
  const beds=selected.map(bedInventory);
  const allBedsKnown=beds.every(b=>b.known);
  const bedDifference=allBedsKnown&&new Set(beds.map(key)).size>1;
  const capacityDifference=new Set(selected.map(c=>Number(c.capacity))).size>1;
  const twoDoubles=/\b(?:dos|2|two) dobles?\b|\btwo double rooms\b/.test(text);
  const capacityAsked=/\b(?:capacidad|personas|huespedes|capacity|guests|people)\b/.test(text)||twoDoubles||quadruple;
  const sizeAsked=/\b(?:metros|metraje|m2|amplia|amplias|grande|grandes|larger|bigger|square meters)\b|tamano de (?:la|las) habitacion/.test(text);
  const facts=selected.map(c=>descriptiveFacts(c,en));
  const bedsOnly=/\b(?:camas?|beds?)\b/.test(text) && !/\b(?:piso|vista|capacidad|tamano|metros|floor|view|capacity|size)\b/.test(text);
  const otherDifferences=bedsOnly?[]:['floor','view'].filter(field=>facts.every(f=>f[field])&&new Set(facts.map(f=>f[field])).size>1);
  const lines=[];
  if(lacksQuadruple)lines.push(en?'We do not list a category called Quadruple.':'No tenemos una categoría llamada Cuádruple.');
  if(sizeAsked)lines.push(en?'We do not have confirmed room measurements.':'No tenemos medidas confirmadas de las habitaciones.');
  if(otherDifferences.length) {
    lines.push(en?'The differences are:':'Las diferencias son:');
    lines.push(...selected.map((c,i)=>c.name+': '+[
      ...(bedDifference?[describeBeds(beds[i],en)]:[]),
      ...otherDifferences.map(field=>facts[i][field]),
      ...(facts[i].directTerrace?[facts[i].directTerrace]:[]),
      ...(capacityAsked?[`${en?'capacity for ':'capacidad para '}${Number(c.capacity)} ${en?'guests':'personas'}`]:[]),
    ].join('; ')+'.'));
  } else if(bedDifference||capacityAsked||selected.length===1||!allBedsKnown&&!capacityDifference) {
    if(bedDifference)lines.push(en?'The difference is in the beds:':'La diferencia está en las camas:');
    lines.push(...selected.map((c,i)=>c.name+': '+describeBeds(beds[i],en)+
      (capacityAsked?`; ${en?'capacity for ':'capacidad para '}${Number(c.capacity)} ${en?'guests':'personas'}`:'')+'.'));
  } else if(capacityDifference) {
    lines.push(allBedsKnown?(en?'The beds are the same. The difference is in capacity:':'Tienen las mismas camas. La diferencia está en la capacidad:')
      :(en?'The confirmed difference is in capacity:':'La diferencia confirmada está en la capacidad:'));
    lines.push(...selected.map(c=>`${c.name}: ${Number(c.capacity)} ${en?'guests':'personas'}.`));
  } else lines.push(en?'The registered bed arrangements are the same; we have no other confirmed difference.'
    :'Tienen las mismas camas registradas; no tenemos otra diferencia confirmada.');
  if(twoDoubles)lines.push(en?'Two double rooms keep the group in two separate rooms.'+(selected.some(family)?' A family room keeps the group together.':'')
    :'Dos dobles distribuyen al grupo en dos habitaciones.'+(selected.some(family)?' Una familiar permite alojarse juntos.':''));
  return lines.join('\n');
}
