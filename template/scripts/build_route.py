import math, json, sys, os
import numpy as np
from PIL import Image
D = sys.argv[1]
M = json.load(open(f"{D}/mosaic.json"))
dem = np.asarray(Image.open(f"{D}/dem.png").convert("RGB")).astype(np.float64)
H = dem[...,0]*256 + dem[...,1] + dem[...,2]/256 - 32768
Z = M["dem"]["z"]
def px(lat, lon, z=Z):
    r = math.radians(lat)
    x = (lon+180)/360*2**z; y = (1-math.log(math.tan(r)+1/math.cos(r))/math.pi)/2*2**z
    return (x - M["dem"]["x0"])*256, (y - M["dem"]["y0"])*256
def elev(x, y):
    x0, y0 = int(x), int(y); fx, fy = x-x0, y-y0
    h = H[y0:y0+2, x0:x0+2]
    return (h[0,0]*(1-fx)*(1-fy)+h[0,1]*fx*(1-fy)+h[1,0]*(1-fx)*fy+h[1,1]*fx*fy)
# data/waypoints.json: [[lat, lon, stop-name or null, km or null], ...]; named stops carry the official km
W = [tuple(w) for w in json.load(open(f"{D}/waypoints.json"))]
# densify with Catmull-Rom in pixel space
P = np.array([px(a,b) for a,b,_,_ in W])
pts, src = [], []
for i in range(len(P)-1):
    p0, p1, p2, p3 = P[max(i-1,0)], P[i], P[i+1], P[min(i+2,len(P)-1)]
    n = max(4, int(np.linalg.norm(p2-p1)/0.5))
    for k in range(n):
        t = k/n
        q = 0.5*((2*p1)+(-p0+p2)*t+(2*p0-5*p1+4*p2-p3)*t*t+(-p0+3*p1-3*p2+p3)*t**3)
        pts.append(q); src.append(i+t)
pts.append(P[-1]); src.append(len(P)-1)
pts = np.array(pts); src = np.array(src)
# optional: snap legs of the route to OSM river lines (data/snap.json + data/osm/rivers.json from fetch_rivers.py)
#   {"snapPx": 22, "smooth": 9, "legs": [{"from": "<stop>", "to": "<stop>", "river": "<OSM name:en>"}]}
#   Only points inside a leg change; the line eases in over 0.15 waypoint after a leg starts and out after it ends.
snap_path, riv_path = f"{D}/snap.json", f"{D}/osm/rivers.json"
if os.path.exists(snap_path) and os.path.exists(riv_path):
    SN = json.load(open(snap_path)); R_ = json.load(open(riv_path))
    rp = {}
    for e in R_["elements"]:
        nm = e["tags"].get("name:en", "")
        rp.setdefault(nm, []).extend(px(g["lat"], g["lon"]) for g in e["geometry"])
    rp = {k: np.array(v) for k, v in rp.items()}
    at = {w[2]: i for i, w in enumerate(W) if w[2]}
    for l in SN["legs"]:
        if l["river"] not in rp: sys.exit(f"river '{l['river']}' not in {riv_path}; run fetch_rivers.py (found: {sorted(rp)})")
        if l["from"] not in at or l["to"] not in at: sys.exit(f"snap leg {l['from']} -> {l['to']}: both must be stop names in waypoints.json")
    legs = [(at[l["from"]], at[l["to"]], rp[l["river"]]) for l in SN["legs"]]
    lim = SN.get("snapPx", 22) ** 2
    snapped = pts.copy()
    for j in range(len(pts)):
        leg = next((c for a_, b_, c in legs if a_ <= src[j] <= b_), None)
        if leg is None: continue
        d2 = ((leg - pts[j]) ** 2).sum(1); k = d2.argmin()
        if d2[k] < lim: snapped[j] = leg[k]
    # smooth so the walk follows the valley rather than every meander
    w = SN.get("smooth", 9); ker = np.ones(2 * w + 1) / (2 * w + 1)
    sm = np.stack([np.convolve(np.pad(snapped[:, c], (w, w), mode="edge"), ker, mode="valid") for c in range(2)], 1)
    spans = []                                   # legs that touch (one ends where the next starts) form one stretch
    for a_, b_, _ in sorted(legs, key=lambda x: x[0]):
        if spans and a_ <= spans[-1][1]: spans[-1][1] = max(spans[-1][1], b_)
        else: spans.append([a_, b_])
    blend = np.zeros(len(pts))
    for a_, b_ in spans:
        blend = np.maximum(blend, np.clip((src - a_) / 0.15, 0, 1) * np.clip(1 - (src - b_) / 0.15, 0, 1))
    blend = blend[:, None]
    pts = pts * (1 - blend) + sm * blend
    pts[-1] = P[-1]
    print("snapped legs:", [l["river"] for l in SN["legs"]])
seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts,axis=0),axis=1))]
# map polyline length to official km piecewise between stops
stops = [(i,W[i][2],W[i][3]) for i in range(len(W)) if W[i][2]]
km = np.zeros(len(pts))
for (ia,_,ka),(ib,_,kb) in zip(stops, stops[1:]):
    m = (src>=ia)&(src<=ib)
    s = seg[m]; km[m] = ka + (s-s[0])/(s[-1]-s[0])*(kb-ka)
el = np.array([elev(x,y) for x,y in pts])
# light smoothing of profile (~300 m window)
k = 5; el_s = np.convolve(np.pad(el,(k,k),mode="edge"), np.ones(2*k+1)/(2*k+1), mode="valid")
out = {"pts": pts.round(2).tolist(), "km": km.round(3).tolist(), "el": el_s.round(1).tolist(),
       "stops": [{"name": n, "km": kk, "idx": int(np.argmin(np.abs(src-i))), "el": round(float(el_s[int(np.argmin(np.abs(src-i)))]))} for i,n,kk in stops],
       "demSize": [M["dem"]["w"], M["dem"]["h"]], "mPerPx": 156543.03*math.cos(math.radians(sum(w[0] for w in W)/len(W)))/2**Z}
json.dump(out, open(f"{D}/route.json","w"), ensure_ascii=False)
print("points", len(pts), "elev min/max", el_s.min().round(), el_s.max().round(), "mPerPx", round(out["mPerPx"],1))
for s in out["stops"]: print(s)
