import test from "node:test";
import assert from "node:assert/strict";
import {webSeasonOffer,webStayQuote} from "../src/modules/rooms/webSeasonPricing.js";
test("approved web tariffs cover all categories",()=>{
 for(const [slug,amount] of Object.entries({matrimonial:160,"matrimonial-ejecutiva":180,doble:200,triple:240,familiar:280,"familiar-2":280})){
   assert.equal(webSeasonOffer(slug).price_per_night,amount);
   assert.equal(webStayQuote(slug,100,"2026-12-26","2026-12-27").total_amount,amount);
 }
 assert.equal(webSeasonOffer("other"),null);
});
test("first and last season nights; regular tariff outside",()=>{
 assert.equal(webStayQuote("matrimonial",120,"2026-12-25","2026-12-26").total_amount,120);
 assert.equal(webStayQuote("matrimonial",120,"2027-03-15","2027-03-16").total_amount,160);
 assert.equal(webStayQuote("matrimonial",120,"2027-03-16","2027-03-17").total_amount,120);
});
test("mixed stays sum per night without rounding the total",()=>{
 const quote=webStayQuote("matrimonial",120,"2026-12-25","2026-12-28");
 assert.deepEqual(quote,{total_amount:440,price_per_night:146.67,seasonal_nights:2,regular_nights:1,mixed_rates:true});
 assert.equal(webStayQuote("triple",190,"2027-03-14","2027-03-17").total_amount,670);
});
