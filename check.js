// For each resort-day in reports.js: what was reported, and what each model gives for the 24 hours to 6 am. Inches.
function compare(ids, raw, reports) {
  return ids.flatMap((id,i) => { const hours = readHours(raw[i]);
    return Object.entries(reports[id]).flatMap(([date, reported]) => {
      const end = Date.parse(date+"T06:00Z"), a = hours.filter(x => x.start >= end-24*HOUR && x.start < end);
      if (a.length < 24) return [];
      const t = tally(a); return [{id, date, reported, est:t.snow/2.54, by:t.by.map(v => v == null ? null : v/2.54)}]; }); });
}
if (typeof document !== "undefined") (async () => {
  const $ = id => document.getElementById(id);
  try {
    const r0 = v => v == null ? "–" : Math.round(v), names = ["Cornice blend", ...MODELS.map(m => m[1])];
    const ids = Object.keys(REPORTS), dates = ids.flatMap(id => Object.keys(REPORTS[id])).sort();
    const past = Math.min(92, Math.ceil((Date.now()-Date.parse(dates[0]))/864e5)+2);
    const raw = await getWeather(ids.map(id => { const r = RESORTS.find(x => x.id === id); return {lat:r.lat, lon:r.lon, ft:r.mid}; }), past, 1);
    const rows = compare(ids, raw, REPORTS), add = (a,f) => a.reduce((s,x) => s+f(x), 0), pick = (x,m) => m ? x.by[m-1] : x.est;
    const score = m => { const a = rows.filter(x => pick(x,m) != null); return {pct:Math.round(100*add(a, x => pick(x,m))/add(a, x => x.reported)), miss:add(a, x => Math.abs(pick(x,m)-x.reported))/a.length}; };
    const scores = names.map((_,m) => score(m)), p = scores[0].pct-100, top = Math.max(100, ...scores.map(s => s.pct || 0));
    $("head").textContent = Math.abs(p) <= 10 ? "Estimates are close to resort reports overall" : `Estimates run ${Math.abs(p)}% ${p > 0 ? "above" : "below"} resort reports`;
    $("note").textContent = (DATA_MODE === "sample" ? "Sample weather, so these scores mean nothing. " : "") + `${rows.length} daily reports from ${ids.length} resorts, ${dates[0]} to ${dates.at(-1)}.`;
    const table = (first, list) => `<div class="scroll"><table><thead><tr><th>${first}</th><th>Reported</th><th>Cornice</th>${MODELS.map(m => `<th>${m[1].split(",")[0]}</th>`).join("")}</tr></thead><tbody>${list}</tbody></table></div>`;
    const line = (name, rep, vals) => `<tr><td>${name}</td><td><b>${r0(rep)}″</b></td>${vals.map(v => `<td>${v == null ? "–" : r0(v)+"″"}</td>`).join("")}</tr>`;
    $("out").innerHTML = `<h2>Snow estimated, as a share of snow reported</h2>${names.map((n,m) => `<div class="model"><span>${n}</span><span class="track"><i style="width:${(scores[m].pct || 0)/top*100}%"></i></span><b>${isFinite(scores[m].pct) ? scores[m].pct+"%" : "No data"}</b></div>`).join("")}<p>100% is a perfect total. Average miss for a single day: ${names.map((n,m) => `${n.split(",")[0]} ${isFinite(scores[m].miss) ? scores[m].miss.toFixed(1)+"″" : "–"}`).join(", ")}.</p>
      <h2 style="margin-top:32px">By resort</h2>${table("Resort", ids.map(id => { const a = rows.filter(x => x.id === id); return line(RESORTS.find(r => r.id === id).name, add(a, x => x.reported), names.map((_,m) => a.length && a.every(x => pick(x,m) != null) ? add(a, x => pick(x,m)) : null)); }).join(""))}
      <h2 style="margin-top:32px">By day</h2>${table("Day", rows.filter(x => x.reported || x.est >= .5).map(x => line(RESORTS.find(r => r.id === x.id).name+", "+x.date.slice(5), x.reported, names.map((_,m) => pick(x,m)))).join(""))}`;
  } catch (e) { console.error(e); $("head").textContent = "The check didn't load"; $("note").textContent = e instanceof ReferenceError ? "Your browser is holding an older copy of the app. Wait ten minutes, then reload." : e.message; }
})();
