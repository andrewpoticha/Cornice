"""Adds resort-reported 24-hour snowfall (inches) to reports.js, read from OnTheSnow's public resort pages.
Run: python3 tools/pull-reports.py YYYY-MM-DD   (today's date at the resorts)"""
import datetime as dt, html, json, re, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
PAGES = {"mammoth":"california/mammoth-mountain-ski-area","palisades-tahoe":"california/squaw-valley-usa","kirkwood":"california/kirkwood",
 "heavenly":"california/heavenly-mountain-resort","alta":"utah/alta-ski-area","snowbird":"utah/snowbird","jackson-hole":"wyoming/jackson-hole",
 "vail":"colorado/vail","wolf-creek":"colorado/wolf-creek-ski-area","mt-bachelor":"oregon/mt-bachelor"}
today = dt.date.fromisoformat(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "reports.js"
old = json.loads(re.search(r"= (\{.*\});", out.read_text(), re.S)[1]) if out.exists() else {}

def read(item):
    rid, path = item
    req = urllib.request.Request(f"https://www.onthesnow.com/{path}/skireport", headers={"User-Agent":"Mozilla/5.0"})
    page = urllib.request.urlopen(req, timeout=25).read().decode("utf-8", "ignore")
    text = html.unescape(re.sub(r"<[^>]+>", "|", re.sub(r"<(script|style)\b.*?</\1>", " ", page, flags=re.S)))
    cells = [c.strip() for c in text.split("|") if c.strip()]
    if not any("Updated today" in c for c in cells): return rid, None, "not updated today"
    inches = lambda c: int(m[1]) if (m := re.fullmatch(r'(\d+)["″]', c)) else None
    i = cells.index("Snow history"); week = inches(cells[cells.index("Last 7 days", i)+1])
    j = next(k for k in range(i, len(cells)) if cells[k].startswith("· Select a day")) + 1
    days, value = {}, 0
    while cells[j] != "Today":
        if (v := inches(cells[j])) is not None: value = v
        elif cells[j].isdigit():
            day = next(today - dt.timedelta(n) for n in range(1, 9) if (today - dt.timedelta(n)).day == int(cells[j]))
            days[day.isoformat()] = value; value = 0
        j += 1
    # a forecast for today sits just before "Today", so today's report comes from the 24-hour figure
    fresh = next((inches(cells[k-1]) for k,c in enumerate(cells) if c.startswith("new snow in 24")), None)
    if fresh is not None: days[today.isoformat()] = fresh
    return rid, days, f"week {week}, sum {sum(days.values())}"

def safe(item):
    try: return read(item)
    except Exception as e: return item[0], None, repr(e)
for rid, days, note in ThreadPoolExecutor(4).map(safe, PAGES.items()):
    print(rid, note, days)
    if days: old[rid] = {**old.get(rid, {}), **days}
out.write_text("// Inches of new snow each resort reported that morning, via OnTheSnow. Updated by tools/pull-reports.py\nconst REPORTS = "
    + json.dumps({k: dict(sorted(v.items())) for k,v in old.items()}, indent=0).replace("\n\"20", " \"20").replace("\n}", "}") + ";\n")
