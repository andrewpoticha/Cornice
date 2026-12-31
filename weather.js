const AHEAD = 10, HOUR = 3600e3;
// Four independent national models. Their average is the forecast; their spread is the range.
const MODELS = [["gfs_seamless","GFS, United States"],["ecmwf_ifs025","ECMWF, Europe"],["icon_seamless","ICON, Germany"],["gem_seamless","GEM, Canada"]];
const SKY = ["cloud_cover","wind_speed_10m","wind_gusts_10m","wind_direction_10m","freezing_level_height"];

async function ask(params) {
  const res = await fetch("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({...params, timezone:"auto"}));
  const body = await res.json().catch(() => ({}));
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

// Snow in cm from an hour's precipitation (mm) and temperature (C). Colder snow is fluffier.
// Ratios are set for snow as measured on a stake, after settling and wind, not for loose flakes.
function snowCm(mm, t) {
  const share = Math.min(1, Math.max(0, (1.7-t)/2.2));
  const curve = [[-30,8],[-18,11],[-12,12],[-5,9],[-1,7],[2,5]];
  let ratio = t <= -30 ? 8 : 5;
  for (let i = 1; i < curve.length; i++) {
    const [a,x] = curve[i-1], [b,y] = curve[i];
    if (t > a && t <= b) ratio = x + (y-x)*(t-a)/(b-a);
  }
  return mm*ratio/10*share;
}

const mean = a => a.reduce((s,x) => s+x, 0)/a.length;

// One entry per hour, in resort-local time treated as UTC, which keeps the viewer's time zone out of it
function readHours(raw, sky) {
  const h = raw.hourly, at = new Map((sky?.hourly.time || []).map((t,i) => [t,i])), out = [];
  for (let i = 1; i < h.time.length; i++) {
    const runs = MODELS.map(([m]) => { const t = h["temperature_2m_"+m]?.[i], mm = h["precipitation_"+m]?.[i]; return t == null || mm == null ? null : {t, mm, snow:snowCm(mm,t)}; });
    const have = runs.filter(Boolean); if (!have.length) continue;
    const start = Date.parse(h.time[i-1] + "Z"), hr = new Date(start).getUTCHours(), k = at.get(h.time[i]);  // precipitation covers the hour before its timestamp
    const extra = v => k == null ? null : sky.hourly[v][k];
    out.push({start, date:new Date(start+6*HOUR).toISOString().slice(0,10), night:hr >= 18 || hr < 6,
      t:mean(have.map(r => r.t)), mm:mean(have.map(r => r.mm)), snow:mean(have.map(r => r.snow)), by:runs.map(r => r && r.snow),
      cloud:extra("cloud_cover"), wind:extra("wind_speed_10m"), gust:extra("wind_gusts_10m"), dir:extra("wind_direction_10m"), frz:extra("freezing_level_height")});
  }
  return out;
}

// Total snow over some hours: the average, each model's own total, and the lowest and highest.
// A model that stops partway through the period (they run for different lengths) gets no total.
function tally(hours) {
  const snow = hours.reduce((s,x) => s+x.snow, 0);
  const by = MODELS.map((_,m) => { const a = hours.filter(x => x.by[m] != null); return a.length && a.length >= hours.length*.9 ? a.reduce((s,x) => s+x.by[m], 0) : null; });
  const have = by.filter(v => v != null);
  return {snow, by, lo:Math.min(snow, ...have), hi:Math.max(snow, ...have)};
}

// A ski day runs 6 pm to 6 pm, so overnight snow counts toward the day you ski it.
function summarize(raw, sky, nowMs = Date.now()) {
  const hours = readHours(raw, sky), now = nowMs + raw.utc_offset_seconds*1000;
  const today = new Date(now + 6*HOUR).toISOString().slice(0,10), byDate = new Map();
  for (const x of hours) (byDate.get(x.date) || byDate.set(x.date, []).get(x.date)).push(x);
  const sum = a => a.reduce((s,x) => s+x.snow, 0);
  const day = (date,a) => ({date, hours:a, ...tally(a), night: sum(a.filter(x => x.night)), day: sum(a.filter(x => !x.night)),
    hi_t: Math.max(...a.map(x => x.t)), lo_t: Math.min(...a.map(x => x.t))});
  const all = [...byDate].filter(([,a]) => a.length >= 20).map(([date,a]) => day(date,a));
  const k = all.findIndex(d => d.date === today), days = all.slice(k, k+AHEAD);
  // ahead: the same days, but today holds only the snow still to come
  const ahead = days.map((d,i) => i ? d : day(d.date, d.hours.filter(x => x.start+HOUR > now)));
  const span = (a,b) => tally(hours.filter(x => x.start >= now+a*HOUR && x.start < now+b*HOUR));
  return {today, past: all.slice(Math.max(0,k-5), k), days, ahead, last24: span(-24,0), next24: span(0,24),
    first5: tally(ahead.slice(0,5).flatMap(d => d.hours)), next5: tally(ahead.slice(5).flatMap(d => d.hours))};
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
if (typeof module !== "undefined") module.exports = {MODELS, snowCm, summarize, readHours, tally};
