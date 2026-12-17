import test from "node:test";
import assert from "node:assert/strict";
import {webBookingEstimate,seasonVisible} from "../src/services/webSeasonPricing.js";
const category={price_per_night:120,web_season_offer:{start:"2026-12-26",end:"2027-03-15",price_per_night:160}};
test("booking estimate matches season boundaries and mixed-night totals",()=>{
 assert.equal(webBookingEstimate(category,"2026-12-25","2026-12-26").total_amount,120);
 assert.equal(webBookingEstimate(category,"2026-12-26","2026-12-27").total_amount,160);
 assert.equal(webBookingEstimate(category,"2027-03-15","2027-03-16").total_amount,160);
 assert.equal(webBookingEstimate(category,"2027-03-16","2027-03-17").total_amount,120);
 assert.deepEqual(webBookingEstimate(category,"2026-12-25","2026-12-28"),{total_amount:440,price_per_night:146.67,mixed_rates:true,seasonal_nights:2});
});
test("season offer is visible in advance and expires at midnight Peru time",()=>{
 assert.equal(seasonVisible(category.web_season_offer,new Date("2026-12-16T12:00:00Z")),true);
 assert.equal(seasonVisible(category.web_season_offer,new Date("2027-03-16T04:59:59Z")),true);
 assert.equal(seasonVisible(category.web_season_offer,new Date("2027-03-16T05:00:00Z")),false);
 assert.equal(seasonVisible(null),false);
});
