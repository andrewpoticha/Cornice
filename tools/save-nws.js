// Saves today's National Weather Service snow forecast for the resorts in reports.js, so it can be scored later.
// Each figure is inches over the 24 hours to 6 am on the target date. Run: node tools/save-nws.js
const fs = require("fs"), path = require("path"), {execFile} = require("child_process");
const {NWS_GRIDS} = require("../nws-grids.js"), {readNws, morningTotals} = require("../weather.js");
const file = path.join(__dirname,"../forecasts.js"), read = (f,name) => fs.existsSync(f) ? new Function(fs.readFileSync(f,"utf8")+";return "+name)() : {};
const REPORTS = read(path.join(__dirname,"../reports.js"), "REPORTS"), saved = read(file, "FORECASTS");
const get = u => new Promise((ok,no) => execFile("curl", ["-sSf","--retry","2","-m","20","-A","cornice-snow-forecast",u], {maxBuffer:5e7}, (e,o) => e ? no(e) : ok(JSON.parse(o).properties)));
(async () => {
  await Promise.all(Object.keys(REPORTS).filter(id => NWS_GRIDS[id]).map(async id => {
    const [office,x,y,,zone] = NWS_GRIDS[id];
    try {
      const g = await get(`https://api.weather.gov/gridpoints/${office}/${x},${y}`), {hours, offset} = readNws(g, zone);
      const issued = new Date(Date.now()+offset*1000).toISOString().slice(0,10);
      if (Date.now()-Date.parse(g.updateTime) > 864e5) throw new Error("forecast is more than a day old");
      const days = Object.fromEntries(Object.entries(morningTotals(hours)).filter(([d]) => d > issued).map(([d,cm]) => [d, +(cm/2.54).toFixed(1)]));
      if (!Object.keys(days).length) throw new Error("no complete days");
      (saved[id] ||= {})[issued] ||= days;   // the first forecast saved each day is kept
      console.log(id, issued, JSON.stringify(saved[id][issued]));
    } catch (e) { console.log(id, "FAILED", e.message.trim().split("\n").pop()); }
  }));
  const body = Object.keys(REPORTS).filter(id => saved[id]).map(id => `${JSON.stringify(id)}: {\n${Object.keys(saved[id]).sort().map(d => `  "${d}": ${JSON.stringify(saved[id][d])}`).join(",\n")}\n}`).join(",\n");
  fs.writeFileSync(file, `// National Weather Service snow forecasts in inches, by day issued and then by morning. Saved by tools/save-nws.js\nconst FORECASTS = {\n${body}\n};\n`);
})();
