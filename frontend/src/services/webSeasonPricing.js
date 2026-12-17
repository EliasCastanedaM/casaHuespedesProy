// Consume el calendario publicado por el servidor, sin duplicar los precios.
export function seasonVisible(offer, now=new Date()){
  const today = new Intl.DateTimeFormat("en-CA",{timeZone:"America/Lima",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const get=type=>today.find(p=>p.type===type)?.value;
  return Boolean(offer && [get("year"),get("month"),get("day")].join("-")<=offer.end);
}
export const seasonLabel="26 de diciembre de 2026 al 15 de marzo de 2027";
export function webBookingEstimate(category, checkIn, checkOut){
  if(!category)return {total_amount:0,price_per_night:0,mixed_rates:false,seasonal_nights:0};
  const offer=category.web_season_offer, regular=Number(category.price_per_night||0);
  const start=Date.parse(checkIn+"T00:00:00Z"), end=Date.parse(checkOut+"T00:00:00Z"), nights=(end-start)/86400000;
  if(!Number.isInteger(nights)||nights<1||nights>60)return {total_amount:0,price_per_night:regular,mixed_rates:false,seasonal_nights:0};
  let high=0,cents=0;
  for(let t=start;t<end;t+=86400000){
    const date=new Date(t).toISOString().slice(0,10);
    const seasonal=offer&&date>=offer.start&&date<=offer.end;
    if(seasonal)high++;
    cents+=Math.round((seasonal?Number(offer.price_per_night):regular)*100);
  }
  return {total_amount:cents/100,price_per_night:Math.round(cents/nights)/100,mixed_rates:high>0&&high<nights,seasonal_nights:high};
}
