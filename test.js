const assert = require("assert"), {MODELS, snowCm, summarize, summarizeHours, readNws, morningTotals} = require("./weather.js");
assert.equal(snowCm(10, 5), 0);
assert.equal(snowCm(10,-9), 15); assert.equal(snowCm(10,-5,"coastal"), 11); assert.equal(snowCm(10,-30), 16); assert.equal(snowCm(10,1,"coastal"), 5);
// The four models give 5, 10, 15 and 10 mm at -9 C between 7 and 8 pm local on Jan 5: night snow on ski day Jan 6
const t0 = Date.parse("2027-01-03T00:00Z"), n = 14*24, now = Date.parse("2027-01-05T20:00Z");
const time = Array.from({length:n}, (_,i) => new Date(t0+i*3600e3).toISOString().slice(0,16)), hourly = {time};
MODELS.forEach(([m],i) => {
  hourly["temperature_2m_"+m] = time.map(() => -9); const p = hourly["precipitation_"+m] = time.map(() => 0);
  p[time.indexOf("2027-01-05T20:00")] = [5,10,15,10][i];
  p[time.indexOf("2027-01-05T09:00")] = 10;                                  // already fallen today
  if (i === 2) for (let k = 7.5*24; k < n; k++) p[k] = null;                 // ICON ends early
});
const w = summarize({utc_offset_seconds:-7*3600, hourly}, null, "inland", now), r = Math.round;
assert.equal(w.today, "2027-01-05"); assert.equal(w.days.length, 10);
const d = w.days[1]; assert.equal(d.date, "2027-01-06"); assert(Math.abs(d.night-11.25) < 0.01); assert.equal(d.day, 0);
assert.deepEqual([r(d.lo), r(d.hi)], [8,23]); assert.deepEqual(w.next24.by.map(r), [8,15,23,15]);
assert(Math.abs(w.first5.snow-11.25) < 0.01); assert.equal(w.next5.by[2], null); assert.equal(w.next5.snow, 0);
assert.equal(r(w.days[0].snow), 15); assert.equal(w.ahead[0].snow, 0);
// National Weather Service: 60 mm of snow over 6 hours, half of it before 6 pm Pacific on Jan 5
const span = v => ({values:[{validTime:"2027-01-05T23:00:00+00:00/PT6H", value:v}, {validTime:"2027-01-06T05:00:00+00:00/P1DT12H", value:0}]});
const g = readNws({snowfallAmount:span(60), temperature:span(-5)}, "America/Los_Angeles", now), o = summarizeHours(g.hours, g.offset, now);
const m = morningTotals(g.hours); assert.deepEqual(Object.keys(m), ["2027-01-07"]); assert.equal(m["2027-01-07"], 0);  // only full 24-hour windows
const {scoreNws} = require("./check.js"), sc = scoreNws({a:{"2027-01-01":{"2027-01-02":5,"2027-01-04":9}}}, {a:{"2027-01-04":6}});
assert.deepEqual(sc, [{id:"a", date:"2027-01-04", est:9, lead:3, reported:6}]);
for (const sec of [0,29,31,59]) assert.equal(readNws({}, "America/Los_Angeles", now+sec*1000).offset, -8*3600);  // any second of the minute
assert.equal(g.offset, -8*3600); assert.equal(g.hours.length, 42);
assert(Math.abs(o.days[0].snow-3) < 1e-9); assert(Math.abs(o.days[1].snow-3) < 1e-9); assert.equal(o.last24.n, 0); assert.equal(o.next5.n, 0); assert(w.last24.n >= 22 && w.next5.n === 120);
// The National Weather Service counts for two thirds and widens the range
const {addNws, readHours} = require("./weather.js"), hs = readHours({hourly}, null, "inland"), hit = hs.find(x => x.date === "2027-01-06" && x.snow > 0);
const b = summarizeHours(addNws(hs, {hours:hs.map(x => ({start:x.start, snow:x === hit ? 3 : 0}))}), -7*3600, now).days[1];
assert(Math.abs(b.snow-(2*3+11.25)/3) < 0.01); assert.equal(r(b.lo), 3); assert.equal(r(b.hi), 23);
console.log("ok");
