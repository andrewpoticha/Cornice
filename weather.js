const AHEAD = 10, HOUR = 3600e3;
// Four independent national models. See lean() and addNws() for how they become one cautious number.
const MODELS = [["gfs_seamless","GFS, United States"],["ecmwf_ifs025","ECMWF, Europe"],["icon_seamless","ICON, Germany"],["gem_seamless","GEM, Canada"]];
const SKY = ["cloud_cover","wind_speed_10m","wind_gusts_10m","wind_direction_10m","freezing_level_height"];

// Fetch that gives up after 20 seconds, with errors a person can act on
async function load(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
  try { const res = await fetch(url, {signal:stop.signal}); return {ok:res.ok, status:res.status, body:await res.json().catch(() => ({}))}; }
  catch { throw new Error(stop.signal.aborted ? "The weather service took too long to answer. Try again in a minute." : "The weather service could not be reached. Check your connection, then try again."); }
  finally { clearTimeout(timer); }
}
async function ask(params) {
  const res = await load("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({...params, timezone:"auto"}));
  const body = res.body;
  if (!res.ok) throw new Error(body.reason || "The weather service answered with error " + res.status);
  return Array.isArray(body) ? body : [body];
}
// points: [{lat, lon, ft}] -> one response per point, holding temperature and precipitation from every model.
// Two past days plus twelve ahead is the longest span that counts as a single request against the free limit.
async function getWeather(points, past = 2, ahead = AHEAD+2) {
  if (DATA_MODE === "sample") return points.map(p => sampleResponse(p, past, ahead));
  const list = f => points.map(f).join(",");
  return ask({latitude:list(p => p.lat), longitude:list(p => p.lon), elevation:list(p => Math.round(p.ft*0.3048)),
    hourly:"temperature_2m,precipitation", models:MODELS.map(m => m[0]).join(","), past_days:past, forecast_days:ahead});
}
// Cloud, wind and freezing level for one place, from Open-Meteo's own choice of model
async function getSky(p, past, ahead = AHEAD+2) {
  if (DATA_MODE === "sample") return sampleResponse(p, past, ahead);
  return (await ask({latitude:p.lat, longitude:p.lon, hourly:SKY.join(","), past_days:past, forecast_days:ahead}))[0];
}

// Snow in cm from an hour's precipitation (mm) and temperature (C). Colder snow is fluffier, and at any
// temperature inland snow is fluffier than coastal snow. Fitted to the National Weather Service's snow and
// water forecasts for 44 US resorts on 2026-12-31 (365 six-hour periods). The East had no snow in that sample.
const CLIMATES = {
  inland: {ratio:[[-18,16],[-9,15],[-5,13.5],[-1,11]], rain:3.5, mix:3.5},
  coastal: {ratio:[[-18,14],[-9,12],[-5,11],[-1,10]], rain:2.5, mix:3}
};
function snowCm(mm, t, climate = "inland") {
  const {ratio:c, rain, mix} = CLIMATES[climate], share = Math.min(1, Math.max(0, (rain-t)/mix));
  const i = c.findIndex(p => t <= p[0]);
  const r = i === 0 ? c[0][1] : i < 0 ? c.at(-1)[1] : c[i-1][1] + (c[i][1]-c[i-1][1])*(t-c[i-1][0])/(c[i][0]-c[i-1][0]);
  return mm*r/10*share;
}

const mean = a => a.reduce((s,x) => s+x, 0)/a.length;

const stamp = start => { const hr = new Date(start).getUTCHours(); return {start, date:new Date(start+6*HOUR).toISOString().slice(0,10), night:hr >= 18 || hr < 6}; };

// One entry per hour, in resort-local time treated as UTC, which keeps the viewer's time zone out of it
function readHours(raw, sky, climate) {
  const h = raw.hourly, at = new Map((sky?.hourly.time || []).map((t,i) => [t,i])), out = [];
  for (let i = 1; i < h.time.length; i++) {
    const runs = MODELS.map(([m]) => { const t = h["temperature_2m_"+m]?.[i], mm = h["precipitation_"+m]?.[i]; return t == null || mm == null ? null : {t, mm, snow:snowCm(mm,t,climate)}; });
    const have = runs.filter(Boolean); if (!have.length) continue;
    const start = Date.parse(h.time[i-1] + "Z"), k = at.get(h.time[i]);  // precipitation covers the hour before its timestamp
    const extra = v => k == null ? null : sky.hourly[v][k];
    out.push({...stamp(start),
      t:mean(have.map(r => r.t)), mm:mean(have.map(r => r.mm)), snow:mean(have.map(r => r.snow)), by:runs.map(r => r && r.snow),
      cloud:extra("cloud_cover"), wind:extra("wind_speed_10m"), gust:extra("wind_gusts_10m"), dir:extra("wind_direction_10m"), frz:extra("freezing_level_height")});
  }
  return lean(out);
}

// Lean low: each ski day counts halfway between the average model and the lowest one
function lean(hours) {
  const days = new Map();
  for (const x of hours) (days.get(x.date) || days.set(x.date, []).get(x.date)).push(x);
  for (const a of days.values()) { const {snow, lo} = tally(a); if (snow > 0) for (const x of a) x.snow *= (snow+lo)/2/snow; }
  return hours;
}
// Where the National Weather Service has a forecast it counts for two thirds. It covers one elevation, so for
// another one (hours) it is scaled by how the models differ from the matching elevation (mid), day by day.
function addNws(hours, nws, mid = hours) {
  if (!nws) return hours;
  const at = new Map(nws.hours.map(x => [x.start, x.snow])), total = a => a.reduce((m,x) => m.set(x.date, (m.get(x.date) || 0)+x.snow), new Map());
  const here = total(hours), there = total(mid);
  return hours.map(x => { if (!at.has(x.start)) return x;
    const scale = mid === hours || !(there.get(x.date) > 0.5) ? 1 : Math.min(2, here.get(x.date)/there.get(x.date)), n = at.get(x.start)*scale;
    return {...x, nws:n, snow:(2*n+x.snow)/3}; });
}

// National Weather Service forecast, adjusted by local forecasters. US only, one elevation per resort, three to seven days.
async function getNws(id) {
  if (DATA_MODE === "sample" || !NWS_GRIDS[id]) return null;
  const [office,x,y,ft,zone] = NWS_GRIDS[id], res = await load(`https://api.weather.gov/gridpoints/${office}/${x},${y}`);
  if (!res.ok) throw new Error("The National Weather Service answered with error " + res.status);
  return {ft, ...readNws(res.body.properties, zone)};
}
async function getWarnings(p) {
  if (DATA_MODE === "sample") return [];
  const res = await load(`https://api.weather.gov/alerts/active?point=${p.lat},${p.lon}`);
  return res.ok ? res.body.features.map(f => ({event:f.properties.event, ends:f.properties.ends || f.properties.expires})) : [];
}
function readNws(g, zone, nowMs = Date.now()) {
  const local = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone:zone, hourCycle:"h23", year:"numeric", month:"numeric", day:"numeric", hour:"numeric", minute:"numeric"}).formatToParts(nowMs).map(p => [p.type, +p.value]));
  const offset = Math.round((Date.UTC(local.year, local.month-1, local.day, local.hour, local.minute)-Math.floor(nowMs/60e3)*60e3)/60e3)*60;
  // Values cover spans such as 2026-12-31T12:00:00+00:00/PT6H. Amounts are spread evenly over their span.
  const spread = (key, amount) => { const out = new Map();
    for (const {validTime, value} of g[key]?.values || []) {
      const [from, span] = validTime.split("/"), m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(span), n = (m[1] || 0)*24 + +(m[2] || 0);
      if (value != null) for (let i = 0; i < n; i++) out.set(Date.parse(from)+i*HOUR, amount ? value/n : value);
    } return out; };
  const snow = spread("snowfallAmount", true), mm = spread("quantitativePrecipitation", true), t = spread("temperature");
  const [cloud,wind,gust,dir] = ["skyCover","windSpeed","windGust","windDirection"].map(k => spread(k));
  const hours = [...snow].filter(([at]) => t.has(at)).sort((a,b) => a[0]-b[0]).map(([at,v]) => ({...stamp(at+offset*1000), t:t.get(at), mm:mm.get(at) || 0, snow:v/10, by:MODELS.map(() => null),
    cloud:cloud.get(at) ?? null, wind:wind.get(at) ?? null, gust:gust.get(at) ?? null, dir:dir.get(at) ?? null, frz:null}));
  return {hours, offset};
}

// Snow in cm over the 24 hours to 6 am, the way resorts report it, for each date with all 24 hours present
function morningTotals(hours) {
  const out = {};
  for (const x of hours) { const d = new Date(x.start+18*HOUR).toISOString().slice(0,10); (out[d] ||= [0,0])[0] += x.snow; out[d][1]++; }
  return Object.fromEntries(Object.entries(out).filter(([,v]) => v[1] === 24).map(([d,v]) => [d,v[0]]));
}

// Total snow over some hours: the estimate, each model's own total, and the lowest and highest.
// A model that stops partway through the period (they run for different lengths) gets no total.
function tally(hours) {
  const snow = hours.reduce((s,x) => s+x.snow, 0);
  const by = MODELS.map((_,m) => { const a = hours.filter(x => x.by[m] != null); return a.length && a.length >= hours.length*.9 ? a.reduce((s,x) => s+x.by[m], 0) : null; });
  const covered = hours.filter(x => x.nws != null), have = by.filter(v => v != null);
  if (covered.length && covered.length >= hours.length*.9) have.push(covered.reduce((s,x) => s+x.nws, 0));
  return {n:hours.length, snow, by, lo:Math.min(snow, ...have), hi:Math.max(snow, ...have)};
}

// A ski day runs 6 pm to 6 pm, so overnight snow counts toward the day you ski it.
const summarize = (raw, sky, climate, nowMs) => summarizeHours(readHours(raw, sky, climate), raw.utc_offset_seconds, nowMs);
function summarizeHours(hours, offset, nowMs = Date.now()) {
  const now = nowMs + offset*1000;
  const today = new Date(now + 6*HOUR).toISOString().slice(0,10), byDate = new Map();
  for (const x of hours) (byDate.get(x.date) || byDate.set(x.date, []).get(x.date)).push(x);
  const sum = a => a.reduce((s,x) => s+x.snow, 0);
  const day = (date,a) => ({date, hours:a, ...tally(a), night: sum(a.filter(x => x.night)), day: sum(a.filter(x => !x.night)),
    hi_t: Math.max(...a.map(x => x.t)), lo_t: Math.min(...a.map(x => x.t))});
  const all = [...byDate].filter(([date,a]) => a.length >= 20 || date === today).map(([date,a]) => day(date,a));
  const k = all.findIndex(d => d.date === today), days = all.slice(k, k+AHEAD);
  // ahead: the same days, but today holds only the snow still to come
  const ahead = days.map((d,i) => i ? d : day(d.date, d.hours.filter(x => x.start+HOUR > now)));
  const span = (a,b) => tally(hours.filter(x => x.start >= now+a*HOUR && x.start < now+b*HOUR));
  // A period with hours missing counts as no data, not as a low total
  const whole = (t, least) => t.n >= least ? t : {...tally([]), n:0};
  return {today, offset, past: all.slice(Math.max(0,k-5), k), days, ahead, last24: whole(span(-24,0), 22), next24: span(0,24),
    first5: tally(ahead.slice(0,5).flatMap(d => d.hours)), next5: whole(tally(ahead.slice(5).flatMap(d => d.hours)), 110)};
}

// Invented but plausible weather in the same shape as the live response: four storms crossing from the west.
function sampleResponse({lat, lon, ft}, past, ahead) {
  const zone = lon > -90 ? -5 : lon > -114.5 ? -7 : -8, off = zone*3600;
  const day0 = Math.floor((Date.now()+off*1000)/(24*HOUR))*24*HOUR;
  const storms = [[-90,47,4,1.5],[-8,42,4,2.3],[62,48.5,4.5,2],[118,39,4,2.6],[180,46,6,1.3]];
  const hourly = {time: []}, put = (k,v) => (hourly[k] ||= []).push(+v.toFixed(2));
  const km = ft*0.0003048;
  for (let i = -past*24; i < ahead*24; i++) {
    const local = day0 + i*HOUR; let mm = 0, near = 0;
    storms.forEach(([t0,la,w,amp],s) => {
      const center = -124 + (i-t0)*0.75, x = (lon-center)/4.5, y = (lat-la)/w;
      const g = Math.exp(-(x**2)-(y**2)); near += g;
      const ripple = 0.55+0.45*Math.sin(i*1.3+lat*9+s)*Math.sin(i*0.37+lon*7);
      mm += amp*g*ripple*(0.75+0.35*Math.sin(lat*31+lon*17));
    });
    if (mm < 0.05) mm = 0;
    const hr = new Date(local).getUTCHours();
    const sea = 11-(lat-40)*0.6-(lon > -90 ? 11 : 0)+2.5*Math.sin(i/40+lat);
    const t = sea-6*km+3*Math.cos((hr-15)/24*2*Math.PI)-3*Math.min(1,near), wind = 10+4*km+22*Math.min(1,near)+4*Math.sin(i/5+lon);
    hourly.time.push(new Date(local).toISOString().slice(0,16));
    MODELS.forEach(([m],n) => { put("temperature_2m_"+m, t+n*0.4-0.6); put("precipitation_"+m, mm*[1.05,.85,.7,1.4][n]*(1+.25*Math.sin(i/30+n*2+lat))); });
    [Math.min(100, 15+near*160), wind, wind*1.6, (250+50*Math.sin(i/30)+360)%360, Math.max(0,sea/6*1000)].forEach((v,j) => put(SKY[j], v));
  }
  return {utc_offset_seconds: off, hourly};
}
if (typeof module !== "undefined") module.exports = {MODELS, snowCm, summarize, summarizeHours, readHours, addNws, readNws, morningTotals, tally};
