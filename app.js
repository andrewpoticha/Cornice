{
const $ = s => document.querySelector(s), app = $("#app"), KEY = "cornice.v1";
const S = {unit:"in", favs:[], alertCm:15.24, region:"", sort:"first5", q:"", onlyFavs:false};
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
const esc = s => String(s).replace(/[&<>"']/g, c => "&#"+c.charCodeAt(0)+";");
const metric = () => S.unit === "cm";
const amount = cm => { const v = metric() ? cm : cm/2.54; return v < 0.1 ? "0" : v < 0.95 ? "<1" : String(Math.round(v)); };
const snow = cm => amount(cm) + (metric() ? " cm" : "″");
const range = w => { if (!w.n) return "–"; const a = amount(w.lo), b = amount(w.hi), u = metric() ? " cm" : "″"; return a === b ? a+u : (a === "<1" ? "0" : a)+"–"+b+u; };
const whole1 = w => w.n ? snow(w.snow) : "–";
const spread = w => w.n && amount(w.lo) !== amount(w.hi) ? `<small>${range(w)}</small>` : "";
const temp = c => Math.round(metric() ? c : c*1.8+32) + "°";
const wind = k => k == null ? "–" : Math.round(metric() ? k : k/1.609);
const windUnit = () => metric() ? "km/h" : "mph";
const high = m => m == null ? "–" : metric() ? (Math.round(m/50)*50).toLocaleString()+" m" : (Math.round(m*3.281/100)*100).toLocaleString()+" ft";
const elev = ft => metric() ? Math.round(ft*0.3048).toLocaleString()+" m" : ft.toLocaleString()+" ft";
const date = (d, o) => new Date(d+"T00:00Z").toLocaleDateString("en-US", {timeZone:"UTC", ...o});
const dow = d => date(d, {weekday:"short"}), num = d => date(d, {day:"numeric"}), full = d => date(d, {weekday:"long", month:"short", day:"numeric"});
const step = cm => { const v = cm/2.54; return v < 0.1 ? 0 : v < 1 ? 1 : v < 3 ? 2 : v < 6 ? 3 : v < 12 ? 4 : 5; };
// Compare rounded values, so a cell that reads 6 counts when the threshold reads 6
const whole = cm => Math.round(metric() ? cm : cm/2.54), pow = cm => whole(cm) >= whole(S.alertCm);
const pressed = b => `aria-pressed="${!!b}"`;

// Keep the forecast made each day on this phone, so check.html can score it once the snow has fallen
function keepForecast() {
  if (DATA_MODE === "sample") return;
  try {
    const own = JSON.parse(localStorage.getItem("cornice.forecasts")) || {};
    for (const r of board) {
      const issued = new Date(Date.now()+r.w.offset*1000).toISOString().slice(0,10), mine = own[r.id] ||= {};
      mine[issued] ||= Object.fromEntries(Object.entries(morningTotals(r.w.days.flatMap(d => d.hours))).filter(([d]) => d > issued).slice(0,7).map(([d,cm]) => [d, +(cm/2.54).toFixed(1)]));
      for (const old of Object.keys(mine).sort().slice(0,-30)) delete mine[old];
    }
    localStorage.setItem("cornice.forecasts", JSON.stringify(own));
  } catch (e) { console.warn("Forecast not kept", e); }
}

let board = null, boardAt = 0, mapDay = "", detail = {}, level = "mid", picked = "", backup = false, noNws = false;
const STALE = 30*60e3;

async function loadBoard() {
  if (board && !noNws && Date.now()-boardAt < STALE) return;
  const nwsAsked = RESORTS.map(r => getNws(r.id).catch(() => null));
  try {
    const raw = await getWeather(RESORTS.map(r => ({lat:r.lat, lon:r.lon, ft:r.mid})));
    const late = new Promise(ok => setTimeout(ok, 8000, null)), nws = await Promise.all(nwsAsked.map(p => Promise.race([p, late])));
    board = RESORTS.map((r,i) => ({...r, w:summarizeHours(addNws(readHours(raw[i], null, r.climate), nws[i]), raw[i].utc_offset_seconds)})); backup = false;
    noNws = DATA_MODE !== "sample" && nws.filter(Boolean).length < Object.keys(NWS_GRIDS).length*.9; if (!noNws) keepForecast();
  } catch (e) {
    // Open-Meteo is down or over its limit: fall back to the National Weather Service for US resorts
    const got = await Promise.all(RESORTS.map((r,i) => nwsAsked[i].then(n => n && {...r, mid:n.ft, w:summarizeHours(n.hours, n.offset)})));
    board = got.filter(r => r?.w.days.length); if (!board.length) { board = null; throw e; } backup = true;
  }
  boardAt = Date.now();
}
async function loadDetail(r) {
  if (detail.id === r.id && Date.now()-detail.at < STALE) return;
  const nwsAsked = getNws(r.id).catch(() => null), warnAsked = NWS_GRIDS[r.id] ? getWarnings(r).catch(() => null) : [];
  let main, failure;
  try { main = await Promise.all([getWeather(["base","mid","summit"].map(k => ({lat:r.lat, lon:r.lon, ft:r[k]})), 7), getSky({lat:r.lat, lon:r.lon, ft:r.mid}, 7)]); } catch (e) { failure = e; }
  const nws = await nwsAsked, warnings = await warnAsked, own = nws && summarizeHours(nws.hours, nws.offset);
  if (!main) {
    if (!own?.days.length) throw failure;
    detail = {id:r.id, at:Date.now(), backup:true, nws:own, ft:nws.ft, warnings, base:own, mid:own, summit:own}; return;
  }
  const [raw, sky] = main, sets = raw.map(x => readHours(x, sky, r.climate));
  const at = i => summarizeHours(addNws(sets[i], nws, sets[1]), raw[i].utc_offset_seconds);
  detail = {id:r.id, at:Date.now(), nws:own, ft:nws?.ft, warnings, base:at(0), mid:at(1), summit:at(2)};
}

const dates = () => { const first = board.map(r => r.w.today).sort()[0]; return Array.from({length:10}, (_,i) => new Date(Date.parse(first)+i*864e5).toISOString().slice(0,10)); };
const on = (r, d) => r.w.ahead.find(x => x.date === d);
const shown = r => mapDay ? on(r, mapDay)?.snow || 0 : r.w.first5.snow;

// Map zoom: view.z is the scale over the fitted map, view.x and view.y its offset in pixels
const view = {z:1, x:0, y:0, max:1, groups:[]};
function zoomAt(f, cx, cy) {
  const z = Math.min(view.max, Math.max(1, view.z*f)), r = z/view.z;
  view.x = cx-(cx-view.x)*r; view.y = cy-(cy-view.y)*r; view.z = z; drawMap();
}
// Zoom until the resorts in a bubble come apart
function openCluster(g) {
  const xs = g.members.map(d => d.x), ys = g.members.map(d => d.y), svg = $("#map"), W = svg.clientWidth, H = svg.clientHeight-60;  // clear of the buttons
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const f = Math.min(view.max/view.z, Math.max(2, Math.min(W*.5/Math.max(1, x1-x0), H*.5/Math.max(1, y1-y0))));
  view.x = W/2-((x0+x1)/2-view.x)*f; view.y = H/2-((y0+y1)/2-view.y)*f; view.z *= f; drawMap();
}
function mapGestures(svg) {
  const down = new Map(); let moved = 0;
  const spot = e => { const b = svg.getBoundingClientRect(); return [e.clientX-b.left, e.clientY-b.top]; };
  svg.addEventListener("pointerdown", e => { if (!down.size) moved = 0; down.set(e.pointerId, spot(e)); });
  addEventListener("pointermove", e => {
    if (!down.has(e.pointerId) || !svg.isConnected) return;
    const before = [...down.values()], was = down.get(e.pointerId), now = spot(e); down.set(e.pointerId, now);
    moved += Math.hypot(now[0]-was[0], now[1]-was[1]);
    if (down.size === 2) {
      const after = [...down.values()], gap = p => Math.hypot(p[0][0]-p[1][0], p[0][1]-p[1][1]), mid = p => [(p[0][0]+p[1][0])/2, (p[0][1]+p[1][1])/2], a = mid(before), b = mid(after);
      view.x += b[0]-a[0]; view.y += b[1]-a[1]; zoomAt(gap(after)/Math.max(1, gap(before)), b[0], b[1]);
    } else if (down.size === 1 && view.z > 1.01 && moved > 5) { view.x += now[0]-was[0]; view.y += now[1]-was[1]; drawMap(); }
  }, {signal:gone.signal});
  for (const n of ["pointerup","pointercancel"]) addEventListener(n, e => down.delete(e.pointerId), {signal:gone.signal});
  svg.addEventListener("touchmove", e => { if (e.touches.length > 1 || view.z > 1.01) e.preventDefault(); }, {passive:false});
  svg.addEventListener("wheel", e => { if (e.ctrlKey) { e.preventDefault(); zoomAt(Math.exp(-e.deltaY/100), ...spot(e)); } }, {passive:false});
  svg.addEventListener("dblclick", e => { if (!e.target.closest(".dot")) zoomAt(2.2, ...spot(e)); });
  svg.addEventListener("dragstart", e => e.preventDefault());
  svg.addEventListener("click", e => {
    const dot = e.target.closest(".dot"), g = dot && view.groups[dot.dataset.g];
    if (moved > 8) e.preventDefault();
    else if (g?.members.length > 1 && view.z < view.max*.99) { e.preventDefault(); tip.hidden = true; openCluster(g); }
  });
}
let gone = new AbortController();

function drawMap() {
  const svg = $("#map"); if (!svg) return;
  const W = svg.clientWidth, H = svg.clientHeight, list = board.filter(r => !S.region || r.region === S.region);
  const pts = list.map(r => project(r.lon, r.lat)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k0 = Math.min((W-50)/Math.max(x1-x0,30), (H-70)/Math.max(y1-y0,30));
  view.max = Math.max(1, 170/k0); view.z = Math.min(view.max, Math.max(1, view.z));
  view.x = Math.min(0, Math.max(W*(1-view.z), view.x)); view.y = Math.min(0, Math.max(H*(1-view.z), view.y));
  const k = k0*view.z, tx = (W/2-k0*(x0+x1)/2)*view.z+view.x, ty = (H/2-k0*(y0+y1)/2)*view.z+view.y;
  const R = 14, dots = list.map((r,i) => ({r, x:pts[i][0]*k+tx, y:pts[i][1]*k+ty, v:shown(r)})).sort((a,b) => b.v-a.v);
  // Each bubble is the snowiest resort left plus every resort it would overlap
  const groups = []; view.groups = groups;
  for (const d of dots) { const g = groups.find(g => Math.hypot(g.x-d.x, g.y-d.y) < 2*R+2); if (g) g.members.push(d); else groups.push({...d, members:[d]}); }
  const seen = groups.map((g,i) => ({...g, i})).filter(g => g.x > -R && g.x < W+R && g.y > -R && g.y < H+R), taken = [], labels = [];
  for (const g of seen) {
    const text = g.r.name.replace(/^(Mammoth|Copper|Crystal) Mountain$/, "$1") + (g.members.length > 1 ? " +"+(g.members.length-1) : ""), w = text.length*7.2+4, mid = Math.min(W-w-2, Math.max(2, g.x-w/2));
    for (const [x,y] of [[g.x+R+4, g.y-10], [g.x-R-4-w, g.y-10], [mid, g.y-R-21], [mid, g.y+R+1]]) {
      if (x < 2 || x+w > W-2 || y < 0 || y+20 > H || (x+w > W-190 && y+20 > H-60)) continue;
      if (taken.some(t => x < t[0]+t[2] && t[0] < x+w && y < t[1]+20 && t[1] < y+20)) continue;
      if (seen.some(o => o.i !== g.i && o.x+R > x && o.x-R < x+w && o.y+R > y && o.y-R < y+20)) continue;
      taken.push([x,y,w]); labels.push(`<text x="${x.toFixed(1)}" y="${(y+15).toFixed(1)}">${esc(text)}</text>`); break;
    }
  }
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  if (!$("#land")) svg.innerHTML = `<g id="land">${MAP.land.map(d => `<path class="land" d="${d}"/>`).join("")}<path class="border" d="${MAP.borders}"/></g><g id="dots"></g>`;
  $("#land").setAttribute("transform", `translate(${tx} ${ty}) scale(${k})`);
  svg.style.touchAction = view.z > 1.01 ? "none" : "pan-y"; $("#zin").disabled = view.z >= view.max*.99; $("#zout").disabled = $("#zall").disabled = view.z <= 1.01;
  $("#dots").innerHTML = seen.map(g => { const more = g.members.length-1, x = g.x.toFixed(1), y = g.y.toFixed(1), when = mapDay ? full(mapDay) : "over five days";
    return `<a class="dot ${mapDay && pow(g.v) ? "pow" : ""} ${step(g.v) ? "" : "dry"}" href="#${g.r.id}" data-g="${g.i}" aria-label="${esc(g.r.name)}, ${snow(g.v)}${more ? `, and ${more} nearby. Zoom in` : ""}" data-tip="${esc(g.r.name)}\n${snow(g.v)} ${when}${more ? `\n${more} more nearby` : ""}"><circle cx="${x}" cy="${y}" r="22" class="hit"/><circle cx="${x}" cy="${y}" r="${R}"/><text x="${x}" y="${(g.y+5).toFixed(1)}">${amount(g.v)}</text></a>`; }).join("") + labels.join("");
}

function drawRows() {
  const ds = dates(), q = S.q.trim().toLowerCase();
  const list = board.filter(r => (!S.region || r.region === S.region) && (!S.onlyFavs || S.favs.includes(r.id)) && (!q || (r.name+" "+r.place).toLowerCase().includes(q)));
  list.sort((a,b) => S.sort === "name" ? a.name.localeCompare(b.name) : b.w[S.sort].snow-a.w[S.sort].snow);
  const col = {first5:"Days 1–5", next5:"Days 6–10", next24:"Next 24 h", last24:"Last 24 h", name:"Days 1–5"}[S.sort], key = S.sort === "name" ? "first5" : S.sort;
  $("#rows").innerHTML = list.length ? `<div class="grid head"><span class="x"></span><span class="x"></span>${ds.map(d => `<span><b>${dow(d)}</b>${num(d)}</span>`).join("")}<span class="x">${col}</span></div>`
    + list.map(r => `<div class="grid r"><button class="star" id="star-${r.id}" data-fav="${r.id}" ${pressed(S.favs.includes(r.id))} aria-label="Favorite ${esc(r.name)}">${S.favs.includes(r.id) ? "★" : "☆"}</button><a class="nm" href="#${r.id}">${esc(r.name)}<small>${r.place}, ${elev(r.mid)}</small></a>`
      + ds.map(d => { const x = on(r,d); return x ? `<span class="c s${step(x.snow)} ${pow(x.snow) ? "pow" : ""}" data-tip="${esc(r.name)}, ${full(d)}\n${snow(x.snow)}, range ${range(x)}\n${snow(x.night)} night, ${snow(x.day)} day\n${temp(x.lo_t)} to ${temp(x.hi_t)}">${amount(x.snow)}</span>` : `<span class="c s0">–</span>`; }).join("")
      + `<span class="tot" aria-label="${col} ${whole1(r.w[key])}, range ${range(r.w[key])}">${whole1(r.w[key])}${spread(r.w[key])}</span></div>`).join("")
    : `<p class="empty">${S.onlyFavs && !S.favs.length ? "No favorites yet. Tap the star beside a resort to add it." : "No resorts match. Clear the search or pick another region."}</p>`;
}

function drawFavs() {
  const list = S.favs.map(id => board.find(r => r.id === id)).filter(Boolean);
  $("#favs").innerHTML = list.length ? `<h2>Your favorites, next five days</h2>${list.map(r => `<a class="fav" href="#${r.id}"><span class="who">${esc(r.name)}</span><b>${whole1(r.w.first5)}</b><span class="next">${r.w.ahead.slice(0,5).map(d => `<span class="c s${step(d.snow)} ${pow(d.snow) ? "pow" : ""}"><small>${d.date === r.w.today ? "Today" : dow(d.date)}</small>${amount(d.snow)}</span>`).join("")}</span></a>`).join("")}`
    : `<p>Tap the star beside a resort to keep it here.</p>`;
}

let powderOpen = false;
function drawAlerts() {
  const favs = S.favs.length ? board.filter(r => S.favs.includes(r.id)) : board;
  const hits = favs.flatMap(r => r.w.ahead.filter(d => pow(d.snow)).map(d => ({r,d}))).sort((a,b) => a.d.date.localeCompare(b.d.date) || b.d.snow-a.d.snow);
  const first = hits[0], where = S.favs.length ? "at your favorites" : "at all resorts";
  $("#alerts").innerHTML = `<details ${powderOpen ? "open" : ""}><summary id="powder">${first ? `${hits.length} powder day${hits.length > 1 ? "s" : ""} ${where}, next ${dow(first.d.date)} ${num(first.d.date)}` : `No ${snow(S.alertCm)} days ${where}`}</summary><div class="inside"><span class="step">Powder day means <button id="less" data-alert="-1" aria-label="Lower the powder threshold">−</button><output>${snow(S.alertCm)}</output><button id="more" data-alert="1" aria-label="Raise the powder threshold">+</button></span>`
    + (hits.length ? hits.slice(0,5).map(({r,d}) => `<a href="#${r.id}">${esc(r.name)}, ${dow(d.date)} ${num(d.date)}: ${snow(d.snow)}</a>`).join("") + (hits.length > 5 ? `<span>and ${hits.length-5} more</span>` : "") : "") + `</div></details>`;
  $("#alerts details").ontoggle = e => powderOpen = e.target.open;
}

function drawBoard() {
  const top = [...board].sort((a,b) => b.w.first5.snow-a.w.first5.snow)[0], ds = dates(), regions = [...new Set(board.map(r => r.region))];
  if (S.region && !regions.includes(S.region)) S.region = "";
  if (mapDay && !ds.includes(mapDay)) mapDay = "";
  const opt = (v,t,s) => `<option value="${esc(v)}" ${v === s ? "selected" : ""}>${esc(t)}</option>`;
  app.innerHTML = `<section class="band blue favs" id="favs" aria-label="Your favorites"></section><section class="band blue hero"><h1>${top.w.first5.snow < 2.54 ? "A dry five days across the map" : `${esc(top.name)} leads the next five days with ${snow(top.w.first5.snow)}`}</h1>
    <div class="row"><div class="seg days" role="group" aria-label="Map period"><button data-day="" ${pressed(!mapDay)}>5 days</button>${ds.map(d => `<button data-day="${d}" ${pressed(d === mapDay)}>${dow(d)} ${num(d)}</button>`).join("")}</div></div>
    <div class="mapbox"><svg id="map" class="map" role="group" aria-label="Map of forecast snowfall by resort"></svg><div class="zoom"><button id="zin" data-zoom="2.2" aria-label="Zoom in">+</button><button id="zout" data-zoom="0.4545" aria-label="Zoom out">−</button><button id="zall" data-zoom="0">Show all</button></div></div></section>
    <section class="band alerts" id="alerts" aria-label="Powder alerts"></section>
    <section class="band"><h2>Ten-day snowfall</h2><p>${backup ? "National Weather Service forecasts" : "Cautious mid-mountain estimates"}, in ${metric() ? "centimeters" : "inches"}.</p><details class="how"><summary>How these numbers work</summary><p>Each day counts snow from 6 pm the evening before to 6 pm. Today counts only what is still to come. ${backup ? "Forecasts are from the National Weather Service, at the elevation shown." : "Estimates lean low: US resorts follow the National Weather Service first, then four weather models. Small print shows the full range of forecasts."}</p></details>
    <div class="tools"><label>Find a resort<input id="q" type="search" value="${esc(S.q)}" autocomplete="off"></label><label>Region<select id="region">${opt("","All regions",S.region)}${regions.map(r => opt(r,r,S.region)).join("")}</select></label>
    <label>Sort by<select id="sort">${[["first5","Snow, days 1–5"],["next5","Snow, days 6–10"],["next24","Snow, next 24 hours"],["last24","Snow, last 24 hours"],["name","Name"]].map(o => opt(...o,S.sort)).join("")}</select></label><button id="only" ${pressed(S.onlyFavs)}>★ Favorites</button></div>
    <div id="rows"></div><div class="key" aria-label="Color key">${(metric() ? ["0","<2.5","2.5–8","8–15","15–30","30+"] : ["0","<1","1–3","3–6","6–12","12+"]).map((t,i) => `<span class="s${i}">${t}</span>`).join("")}</div></section>`;
  gone.abort(); gone = new AbortController(); mapGestures($("#map"));
  drawFavs(); drawAlerts(); drawRows(); drawMap(); sizer.disconnect(); sizer.observe($("#map"));
}

const sizer = new ResizeObserver(() => drawMap());

// Best morning: new snow in the 24 hours to 9 am, marked down for strong wind that morning.
function bestMorning(w) {
  const now = w.days.flatMap(d => d.hours), all = [...w.past, ...w.days].flatMap(d => d.hours);
  return w.days.slice(1).map(d => {
    const nine = Date.parse(d.date+"T09:00Z"), fresh = all.filter(x => x.start >= nine-864e5 && x.start < nine).reduce((s,x) => s+x.snow, 0);
    const gust = Math.max(0, ...now.filter(x => x.start >= nine && x.start < nine+4*HOUR).map(x => x.gust || 0));
    return {date:d.date, fresh, gust, score:fresh*(gust > 90 ? .5 : gust > 65 ? .75 : 1)};
  }).sort((a,b) => b.score-a.score)[0];
}

const sky = a => { const mm = a.reduce((s,x) => s+x.mm, 0), cm = a.reduce((s,x) => s+x.snow, 0), t = a.reduce((s,x) => s+x.t, 0)/a.length, c = a.reduce((s,x) => s+(x.cloud || 0), 0)/a.length;
  return mm > 0.2 ? (t > 1.7 ? "Rain" : t > 0.2 ? "Mixed" : cm > 5 ? "Heavy snow" : "Snow") : c > 75 ? "Cloudy" : c > 35 ? "Part cloud" : "Clear"; };

function drawDetail(r) {
  const w = detail[level], all = [...w.past, ...w.days];
  if (!all.some(d => d.date === picked)) picked = (w.ahead.find(d => d.snow >= 2.54) || w.ahead[0]).date;  // open on the next day with snow
  const peak = Math.max(5, ...all.flatMap(d => [d.night, d.day])), best = bestMorning(w), sel = all.find(d => d.date === picked) || all[0], blocks = [];
  for (let i = 0; i < sel.hours.length; i += 3) blocks.push(sel.hours.slice(i,i+3));
  const hr = x => new Date(x.start).toLocaleTimeString("en-US", {timeZone:"UTC", hour:"numeric"});
  // The National Weather Service row appears only when it covers all five days
  const five = !detail.backup && detail.nws?.ahead.length >= 5 ? detail.nws.first5.snow : null;
  const lines = [...MODELS.map(([,name],m) => [name, w.first5.by[m]]), ...(five == null ? [] : [["National Weather Service", five]])];
  const official = d => { const o = !detail.backup && detail.nws?.ahead.find(x => x.date === d.date); return o ? `<p>National Weather Service: ${snow(o.snow)}${d.date === w.today ? " still to come" : ""} at ${elev(detail.ft)}.</p>` : ""; };
  const bar = v => `<i style="height:${v < .1 ? 0 : Math.max(2, v/peak*100)}%"></i>`, fav = S.favs.includes(r.id);
  app.innerHTML = `<section class="band blue top"><a class="back" href="#board">All resorts</a><div class="row"><h1>${esc(r.name)}, ${r.place}</h1><button class="star" id="star-${r.id}" style="color:#fff" data-fav="${r.id}" ${pressed(fav)}>${fav ? "★ Favorite" : "☆ Add favorite"}</button></div>
    <div class="row" style="margin-top:10px"><div class="seg" role="group" aria-label="Elevation">${detail.backup ? `<span>Forecast for ${elev(detail.ft)}</span>` : ["base","mid","summit"].map(k => `<button data-level="${k}" ${pressed(k === level)}>${{base:"Base",mid:"Mid",summit:"Summit"}[k]} ${elev(r[k])}</button>`).join("")}</div></div>
    <div class="stats">${[["Next five days","first5"],["Next 24 hours","next24"],["Days 6–10","next5"],["Last 24 hours","last24"]].map(([t,k]) => `<div><b class="big">${whole1(w[k])}</b><span>${t}${w[k].n && amount(w[k].lo) !== amount(w[k].hi) ? `<br>Range ${range(w[k])}` : ""}</span></div>`).join("")}</div>
    <p class="best">${best && best.fresh >= 2.54 ? `Best morning: ${full(best.date)}, with ${snow(best.fresh)} new by 9 am and gusts to ${wind(best.gust)} ${windUnit()}.` : "No morning in the forecast has more than a dusting of new snow."}</p></section>
    ${detail.warnings?.length ? `<section class="band alerts" aria-label="Official warnings">${detail.warnings.map(a => `<a href="https://forecast.weather.gov/MapClick.php?lat=${r.lat}&lon=${r.lon}">${esc(a.event)}${a.ends ? ` until ${esc(new Date(a.ends).toLocaleString("en-US", {timeZone:NWS_GRIDS[r.id][4], weekday:"short", month:"short", day:"numeric", hour:"numeric"}))}` : ""}</a>`).join("")}</section>` : ""}
    ${detail.warnings === null ? `<section class="band" style="padding-bottom:0"><p>Official warnings couldn't be loaded. Check <a href="https://www.weather.gov">weather.gov</a>.</p></section>` : ""}
    <section class="band"><h2>Snow by night and day</h2><div class="legend"><span><i style="background:var(--night)"></i>Night, 6 pm to 6 am</span><span><i style="background:var(--day)"></i>Day, 6 am to 6 pm</span><span>Faded: past days</span></div>
    <div class="bars" style="--n:${all.length}">${all.map(d => `<button id="d-${d.date}" data-pick="${d.date}" class="${d.date < w.today ? "past" : ""}" ${pressed(d === sel)} aria-label="${full(d.date)}: ${snow(d.night)} night, ${snow(d.day)} day" data-tip="${full(d.date)}\nNight ${snow(d.night)}, day ${snow(d.day)}\nRange ${range(d)}\n${temp(d.lo_t)} to ${temp(d.hi_t)}"><b>${step(d.snow) ? amount(d.snow) : ""}</b><span class="pair">${bar(d.night)}${bar(d.day)}</span>${d.date === w.today ? "<strong>Now</strong>" : innerWidth < 760 ? dow(d.date)[0] : dow(d.date)}<br>${num(d.date)}</button>`).join("")}</div></section>
    <section class="band" style="padding-top:0"><h2>${full(sel.date)}: ${snow(sel.snow)}</h2>${official(sel)}<div class="scroll"><table><thead><tr><th>From</th><th>Sky</th><th>Snow</th><th>Temp</th><th>Wind, gust (${windUnit()})</th><th>Freezing level</th></tr></thead><tbody>${blocks.map(b => { const m = b[1] || b[0]; return `<tr><td>${hr(b[0])}</td><td>${sky(b)}</td><td><b>${snow(b.reduce((s,x) => s+x.snow, 0))}</b></td><td>${temp(m.t)}</td><td>${m.dir == null ? "" : ["N","NE","E","SE","S","SW","W","NW"][Math.round(m.dir/45)%8]} ${wind(m.wind)}, ${wind(Math.max(...b.map(x => x.gust || 0)))}</td><td>${high(m.frz)}</td></tr>`; }).join("")}</tbody></table></div></section>
    ${detail.backup ? "" : `<section class="band" style="padding-top:0"><h2>What each forecast says for days 1–5</h2>${lines.map(([name,v]) => { return `<div class="model"><span>${name}</span><span class="track"><i style="width:${v == null ? 0 : v/Math.max(2.54, ...lines.map(l => l[1] || 0))*100}%"></i></span><b>${v == null ? "No data" : snow(v)}</b></div>`; }).join("")}<p>The closer they agree, the more you can trust the total.${five ? ` The National Weather Service forecast is for ${elev(detail.ft)} and is adjusted by its forecasters, so it counts for two thirds of our estimate.` : ""} Models lean toward the lowest.</p></section>`}`;
}

let turn = 0;
async function show() {
  const mine = ++turn, r = RESORTS.find(x => x.id === location.hash.slice(1)); 
  document.querySelectorAll("[data-unit]").forEach(b => b.setAttribute("aria-pressed", b.dataset.unit === S.unit));
  $("#notice").hidden = DATA_MODE !== "sample"; const say = $("#notice"); say.textContent = "Sample weather, invented for this demo. Don't plan a trip with it.";
  try {
    if (r ? detail.id !== r.id : !board) app.innerHTML = `<section class="band blue"><h1>Loading ${r ? esc(r.name) : "forecasts"}…</h1></section>`;
    await (r ? loadDetail(r) : loadBoard());
    if (mine === turn) { r ? drawDetail(r) : drawBoard();
      if (r ? detail.backup : backup) { say.hidden = false; say.textContent = "Our main weather source isn't answering. Showing National Weather Service forecasts" + (r ? "." : " for US resorts only.") + " They cover up to seven days."; }
      else if (r ? NWS_GRIDS[r.id] && !detail.nws && DATA_MODE !== "sample" : noNws) { say.hidden = false; say.textContent = "The National Weather Service is slow to answer, so " + (r ? "this estimate uses" : "some estimates use") + " the four models only. Reload to try again."; } }
  } catch (e) {
    console.error(e);
    if (mine === turn) app.innerHTML = `<section class="band blue"><h1>The forecast didn't load</h1><p style="margin:14px 0">${esc(e.message)}</p><div class="seg"><button data-retry aria-pressed="true">Try again</button></div></section>`;
  }
}
// Redraw in place, keeping keyboard focus on the control that was used
function redraw(sel) { show().then(() => sel && $(sel)?.focus({preventScroll:true})); }

document.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.unit) { S.unit = d.unit; save(); redraw("#"+b.id); }
  else if (d.fav) { S.favs = S.favs.includes(d.fav) ? S.favs.filter(x => x !== d.fav) : [...S.favs, d.fav]; save(); if ($("#rows")) { drawRows(); drawAlerts(); drawFavs(); $("#"+b.id)?.focus({preventScroll:true}); } else redraw("#"+b.id); }
  else if (d.alert) { const u = metric() ? 5 : 2.54, n = Math.round(S.alertCm/u)+(+d.alert); S.alertCm = Math.min(76.2, Math.max(u, n*u)); save(); drawAlerts(); drawRows(); drawFavs(); drawMap(); $("#"+b.id).focus(); }
  else if ("day" in d) { mapDay = d.day; document.querySelectorAll("[data-day]").forEach(x => x.setAttribute("aria-pressed", x === b)); drawMap(); }
  else if (d.zoom) { const m = $("#map"); if (+d.zoom) zoomAt(+d.zoom, m.clientWidth/2, m.clientHeight/2); else { view.z = 1; drawMap(); } }
  else if (d.level) { level = d.level; redraw(`[data-level=${level}]`); }
  else if (d.pick) { picked = d.pick; redraw("#"+b.id); }
  else if (b.id === "only") { S.onlyFavs = !S.onlyFavs; save(); b.setAttribute("aria-pressed", S.onlyFavs); drawRows(); }
  else if ("retry" in d) show();
});
document.addEventListener("input", e => {
  const id = e.target.id; if (!["q","region","sort"].includes(id)) return;
  S[id] = e.target.value; save(); drawRows(); if (id === "region") { view.z = 1; drawMap(); }
});

const tip = document.body.appendChild(Object.assign(document.createElement("div"), {id:"tip", hidden:true}));
function hint(e) {
  const t = e.target.closest?.("[data-tip]"); tip.hidden = !t; if (!t) return;
  tip.textContent = t.dataset.tip; const b = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth-w-8, b.left+b.width/2-w/2))+"px"; tip.style.top = (b.top-h-6 > 4 ? b.top-h-6 : b.bottom+6)+"px";
}
document.addEventListener("pointerover", hint); document.addEventListener("focusin", hint); document.addEventListener("scroll", () => tip.hidden = true, true);
addEventListener("hashchange", () => { picked = ""; tip.hidden = true; scrollTo(0,0); show(); });
show();
}
