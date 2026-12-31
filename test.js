const assert = require("assert"), {snowCm, summarize} = require("./weather.js");
assert.equal(snowCm(10, 5), 0);
assert(Math.abs(snowCm(10,-12)-17) < 1e-9); assert(Math.abs(snowCm(10,-5)-13) < 1e-9);
// 10 mm at -12 C between 7 and 8 pm local on Jan 5 is 17 cm of night snow on ski day Jan 6
const t0 = Date.parse("2026-12-29T00:00Z"), n = 19*24, off = -7*3600;
const time = Array.from({length:n}, (_,i) => new Date(t0+i*3600e3).toISOString().slice(0,16)), fill = v => time.map(() => v);
const precipitation = fill(0); precipitation[time.indexOf("2027-01-05T20:00")] = 10;
const w = summarize({utc_offset_seconds:off, hourly:{time, precipitation, temperature_2m:fill(-12), cloud_cover:fill(0), wind_speed_10m:fill(0), wind_gusts_10m:fill(0), wind_direction_10m:fill(0), freezing_level_height:fill(0)}}, Date.parse("2027-01-05T20:00Z"));
assert.equal(w.today, "2027-01-05"); assert.equal(w.days.length, 10); assert.equal(w.past.length, 5);
const d = w.days[1]; assert.equal(d.date, "2027-01-06"); assert.equal(Math.round(d.night), 17); assert.equal(d.day, 0);
assert.equal(Math.round(w.next24), 17); assert.equal(w.last24, 0); assert.equal(Math.round(w.first5), 17);
// Snow that fell earlier today shows in the day's total but not in the forecast
precipitation[time.indexOf("2027-01-05T09:00")] = 10;
const w2 = summarize({utc_offset_seconds:off, hourly:{time, precipitation, temperature_2m:fill(-12), cloud_cover:fill(0), wind_speed_10m:fill(0), wind_gusts_10m:fill(0), wind_direction_10m:fill(0), freezing_level_height:fill(0)}}, Date.parse("2027-01-05T20:00Z"));
assert.equal(Math.round(w2.days[0].snow), 17); assert.equal(w2.ahead[0].snow, 0); assert.equal(Math.round(w2.first5), 17);
console.log("ok");
