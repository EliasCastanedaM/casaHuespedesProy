const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[¿?¡!.,;:]/g,' ').replace(/\s+/g,' ').trim();

// A bounded read request, never a guest correction. Unknown clauses continue
// through the request planner so a summary cannot swallow a service question.
export function staySummaryFields(message) {
  const text=clean(message), fields={};
  let rest=text.replace(/^(?:y |entonces |ahora |por favor |dime |recuerdame |me recuerdas )+/,'');
  const count=/\b(?:cuantas personas somos(?: en total)?|cuantos (?:huespedes|adultos|personas) (?:somos|serian|hay)(?: en total)?|cuantas personas serian(?: en total)?|how many (?:people|guests) are (?:we|there))\b/;
  const dates=/\b(?:(?:para )?que fechas(?: (?:son|tenemos|reservamos))?|(?:cuales son )?(?:las |nuestras )?fechas(?: de (?:la )?(?:estadia|reserva))?|cuando (?:entramos|salimos)|what (?:are our |are the )?dates)\b/;
  if(count.test(rest)){fields.guests=true;rest=rest.replace(count,' ');}
  if(dates.test(rest)){fields.dates=true;rest=rest.replace(dates,' ');}
  rest=rest.replace(/\b(?:y|and|por favor|please)\b/g,'').trim();
  return Object.keys(fields).length && !rest ? fields : null;
}

export function formatStaySummary(state={},fields={guests:true,dates:true},language='es') {
  const en=language==='en',parts=[];
  if(fields.guests) {
    const total=state.total_guests;
    if(Number.isInteger(total)&&total>0) {
      const people=[];
      if(Number.isInteger(state.adults))people.push(`${state.adults} ${en?(state.adults===1?'adult':'adults'):(state.adults===1?'adulto':'adultos')}`);
      if(Number.isInteger(state.children))people.push(state.children===0?(en?'no children':'sin niños'):`${state.children} ${en?(state.children===1?'child':'children'):(state.children===1?'niño':'niños')}`);
      parts.push(en?`${total} guests in total${people.length?': '+people.join(' and '):''}.`
        :`${total} huéspedes en total${people.length?': '+people.join(' y '):''}.`);
    } else parts.push(en?'The number of guests is not confirmed yet.':'La cantidad de huéspedes todavía está pendiente de confirmar.');
  }
  if(fields.dates) {
    const date=value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T12:00:00Z'))
      ? new Intl.DateTimeFormat(en?'en-GB':language,{day:'numeric',month:'long',year:'numeric',timeZone:'America/Lima'}).format(new Date(value+'T12:00:00Z')) : null;
    const from=date(state.check_in),to=date(state.check_out);
    parts.push(`${en?'Check-in':'Entrada'}: ${from || (en?'pending':'pendiente')}. ${en?'Check-out':'Salida'}: ${to || (en?'pending':'pendiente')}.`);
    if(from&&to&&state.check_out>state.check_in) {
      const nights=Math.round((Date.parse(state.check_out)-Date.parse(state.check_in))/86400000);
      parts.push(`${nights} ${en?(nights===1?'night':'nights'):(nights===1?'noche':'noches')}.`);
    }
  }
  return parts.join(' ');
}
