// Tarifas aprobadas exclusivamente para el canal web. Cada noche se cobra
// según su fecha de alojamiento (check-out no se cobra).
export const WEB_SEASON = Object.freeze({
  start: "2026-12-26", end: "2027-03-15",
  rates: Object.freeze({matrimonial:160,"matrimonial-ejecutiva":180,doble:200,triple:240,familiar:280,"familiar-2":280})
});
export function webSeasonOffer(slug) {
  const amount = Object.hasOwn(WEB_SEASON.rates,slug) ? WEB_SEASON.rates[slug] : null;
  return amount == null ? null : {start:WEB_SEASON.start,end:WEB_SEASON.end,price_per_night:amount,includes_breakfast:true,includes_igv:true};
}
export function webStayQuote(slug, base, checkIn, checkOut) {
  const offer=webSeasonOffer(slug);
  const start=Date.parse(checkIn+"T00:00:00Z"), end=Date.parse(checkOut+"T00:00:00Z");
  const nights=(end-start)/86400000, regular=Number(base);
  if (!Number.isInteger(nights)||nights<1||nights>60||!Number.isFinite(regular)||regular<0) throw new Error("Estadía o tarifa inválida");
  let high=0, cents=0;
  for(let t=start;t<end;t+=86400000){
    const date=new Date(t).toISOString().slice(0,10);
    const seasonal=offer&&date>=offer.start&&date<=offer.end;
    if(seasonal)high++;
    cents+=Math.round((seasonal?offer.price_per_night:regular)*100);
  }
  return {total_amount:cents/100,price_per_night:Math.round(cents/nights)/100,seasonal_nights:high,regular_nights:nights-high,mixed_rates:high>0&&high<nights};
}
export function withWebSeasonOffer(category) {
  return {...category,web_season_offer:webSeasonOffer(category.slug)};
}
export function withWebStayQuote(category, checkIn, checkOut){
  return {...withWebSeasonOffer(category),...webStayQuote(category.slug,category.price_per_night,checkIn,checkOut)};
}
