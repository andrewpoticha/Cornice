const PAST_DAYS = 6, AHEAD = 10, HOUR = 3600e3;
const VARS = ["temperature_2m","precipitation","cloud_cover","wind_speed_10m","wind_gusts_10m","wind_direction_10m","freezing_level_height"];

// points: [{lat, lon, ft}] -> one Open-Meteo response object per point
async function getWeather(points) {
  if (DATA_MODE === "sample") return points.map(sampleResponse);
  const list = f => points.map(f).join(",");
  const url = "https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
    latitude: list(p => p.lat), longitude: list(p => p.lon), elevation: list(p => Math.round(p.ft*0.3048)),
    hourly: VARS.join(","), past_days: PAST_DAYS+1, forecast_days: AHEAD+2, timezone: "auto"});
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.reason || "The weather service answered with error " + res.status);
  return Array.isArray(body) ? body : [body];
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

// A ski day runs 6 pm to 6 pm, so overnight snow counts toward the day you ski it.
// Resort-local times are handled as if they were UTC, which keeps the viewer's time zone out of it.
function summarize(raw, nowMs = Date.now()) {
  const h = raw.hourly, now = nowMs + raw.utc_offset_seconds*1000;
  const hours = [];
  for (let i = 1; i < h.time.length; i++) {
    if (h.temperature_2m[i] == null || h.precipitation[i] == null) continue;
    const start = Date.parse(h.time[i-1] + "Z");  // precipitation covers the hour before its timestamp
    const ski = new Date(start + 6*HOUR), hr = new Date(start).getUTCHours();
    hours.push({start, date: ski.toISOString().slice(0,10), night: hr >= 18 || hr < 6,
      mm: h.precipitation[i], t: h.temperature_2m[i], snow: snowCm(h.precipitation[i], h.temperature_2m[i]),
      cloud: h.cloud_cover[i], wind: h.wind_speed_10m[i], gust: h.wind_gusts_10m[i],
      dir: h.wind_direction_10m[i], frz: h.freezing_level_height[i]});
  }
  const today = new Date(now + 6*HOUR).toISOString().slice(0,10);
  const byDate = new Map();
  for (const x of hours) (byDate.get(x.date) || byDate.set(x.date, []).get(x.date)).push(x);
  const sum = a => a.reduce((s,x) => s+x.snow, 0);
  const day = (date,a) => ({date, hours:a,
    snow: sum(a), night: sum(a.filter(x => x.night)), day: sum(a.filter(x => !x.night)),
    hi: Math.max(...a.map(x => x.t)), lo: Math.min(...a.map(x => x.t)),
    gust: Math.max(0, ...a.filter(x => !x.night).map(x => x.gust || 0))});
  const all = [...byDate].filter(([,a]) => a.length >= 20).map(([date,a]) => day(date,a));
  const k = all.findIndex(d => d.date === today), days = all.slice(k, k+AHEAD);
  // ahead: the same days, but today holds only the snow still to come
  const ahead = days.map((d,i) => i ? d : day(d.date, d.hours.filter(x => x.start+HOUR > now)));
  const span = (a,b) => sum(hours.filter(x => x.start >= now+a*HOUR && x.start < now+b*HOUR));
  return {today, past: all.slice(Math.max(0,k-5), k), days, ahead, last24: span(-24,0), next24: span(0,24),
    first5: ahead.slice(0,5).reduce((s,d) => s+d.snow, 0), next5: days.slice(5).reduce((s,d) => s+d.snow, 0)};
}

// Invented but plausible weather in the same shape as the live response: four storms crossing from the west.
function sampleResponse({lat, lon, ft}) {
  const zone = lon > -90 ? -5 : lon > -114.5 ? -7 : -8, off = zone*3600;
  const day0 = Math.floor((Date.now()+off*1000)/(24*HOUR))*24*HOUR;
  const storms = [[-90,47,4,1.5],[-8,42,4,2.3],[62,48.5,4.5,2],[118,39,4,2.6],[180,46,6,1.3]];
  const hourly = {time: []}; VARS.forEach(v => hourly[v] = []);
  const km = ft*0.0003048;
  for (let i = -(PAST_DAYS+1)*24; i < (AHEAD+2)*24; i++) {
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
    [t, mm, Math.min(100, 15+near*160), wind, wind*1.6, (250+50*Math.sin(i/30)+360)%360, Math.max(0,sea/6*1000)]
      .forEach((v,j) => hourly[VARS[j]].push(+v.toFixed(2)));
  }
  return {utc_offset_seconds: off, hourly};
}
if (typeof module !== "undefined") module.exports = {snowCm, summarize};
