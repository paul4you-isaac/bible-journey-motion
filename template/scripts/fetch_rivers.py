# usage: python3 scripts/fetch_rivers.py data
# Downloads the river lines named in data/snap.json (exact OSM name:en) inside data/area.json from the Overpass API
# and saves them to data/osm/rivers.json for build_route.py.
import json, os, sys, urllib.parse, urllib.request
D = sys.argv[1]
A = json.load(open(f"{D}/area.json")); S = json.load(open(f"{D}/snap.json"))
names = sorted({l["river"] for l in S["legs"]})
bbox = f'({A["lat0"]},{A["lon0"]},{A["lat1"]},{A["lon1"]})'
esc = lambda t: t.replace("\\", "\\\\").replace('"', '\\"')
q = "[out:json][timeout:120];(" + "".join(f'way["waterway"="river"]["name:en"="{esc(n)}"]{bbox};' for n in names) + ");out geom;"
req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode(),
                             headers={"User-Agent": "bible-journey-motion/1.0"})
r = json.loads(urllib.request.urlopen(req, timeout=180).read())
os.makedirs(f"{D}/osm", exist_ok=True)
json.dump(r, open(f"{D}/osm/rivers.json", "w"))
found = {}
for e in r["elements"]:
    n = e["tags"].get("name:en", ""); found[n] = found.get(n, 0) + len(e.get("geometry", []))
print("ways", len(r["elements"]), "points by river", found)
missing = [n for n in names if n not in found]
if missing: print("! not found:", missing, "- check the OSM name:en spelling")
