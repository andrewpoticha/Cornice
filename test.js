const assert = require("assert"), {MODELS, snowCm, summarize} = require("./weather.js");
assert.equal(snowCm(10, 5), 0);
assert(Math.abs(snowCm(10,-12)-12) < 1e-9); assert(Math.abs(snowCm(10,-5)-9) < 1e-9);
// The four models give 5, 10, 15 and 10 mm at -12 C between 7 and 8 pm local on Jan 5: night snow on ski day Jan 6
const t0 = Date.parse("2027-01-03T00:00Z"), n = 14*24, now = Date.parse("2027-01-05T20:00Z");
const time = Array.from({length:n}, (_,i) => new Date(t0+i*3600e3).toISOString().slice(0,16)), hourly = {time};
MODELS.forEach(([m],i) => {
  hourly["temperature_2m_"+m] = time.map(() => -12); const p = hourly["precipitation_"+m] = time.map(() => 0);
  p[time.indexOf("2027-01-05T20:00")] = [5,10,15,10][i];
  p[time.indexOf("2027-01-05T09:00")] = 10;                                  // already fallen today
  if (i === 2) for (let k = 7.5*24; k < n; k++) p[k] = null;                 // ICON ends early
});
const w = summarize({utc_offset_seconds:-7*3600, hourly}, null, now), r = Math.round;
assert.equal(w.today, "2027-01-05"); assert.equal(w.days.length, 10);
const d = w.days[1]; assert.equal(d.date, "2027-01-06"); assert.equal(r(d.night), 12); assert.equal(d.day, 0);
assert.deepEqual([r(d.lo), r(d.snow), r(d.hi)], [6,12,18]); assert.deepEqual(w.next24.by.map(r), [6,12,18,12]);
assert.equal(r(w.first5.snow), 12); assert.equal(w.next5.by[2], null); assert.equal(w.next5.snow, 0);
assert.equal(r(w.days[0].snow), 12); assert.equal(w.ahead[0].snow, 0);
console.log("ok");
