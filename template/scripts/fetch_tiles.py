import math, os, sys, io, concurrent.futures as cf, urllib.request
from PIL import Image
# usage: fetch_tiles.py <data-dir>            reads <data-dir>/area.json {lat0, lat1, lon0, lon1, demZoom, satZoom}
#        fetch_tiles.py <data-dir> LAT0 LAT1 LON0 LON1 DEMZOOM SATZOOM   (SATZOOM = DEMZOOM + 1)
import json
OUT = sys.argv[1]
if len(sys.argv) > 2:
    LAT0, LAT1, LON0, LON1 = map(float, sys.argv[2:6]); DZ, SZ = int(sys.argv[6]), int(sys.argv[7])
else:
    A = json.load(open(os.path.join(OUT, "area.json")))
    LAT0, LAT1, LON0, LON1, DZ, SZ = A["lat0"], A["lat1"], A["lon0"], A["lon1"], A["demZoom"], A["satZoom"]
assert SZ == DZ + 1, "satellite zoom must be DEM zoom + 1 (the renderer expects a 2x satellite mosaic)"
def tx(lon, z): return (lon + 180) / 360 * 2**z
def ty(lat, z):
    r = math.radians(lat); return (1 - math.log(math.tan(r) + 1/math.cos(r)) / math.pi) / 2 * 2**z
def good(path):
    try:
        with Image.open(path) as im: im.verify()
        return True
    except Exception:
        return False
def fetch(url, path):
    if os.path.exists(path) and good(path): return          # cached tile
    req = urllib.request.Request(url, headers={"User-Agent": "bible-journey-motion/1.0"})
    data = urllib.request.urlopen(req, timeout=30).read()
    tmp = path + ".part"; open(tmp, "wb").write(data)
    if not good(tmp): os.remove(tmp); raise RuntimeError(f"not an image: {url}")
    os.replace(tmp, path)                                   # never leave a half-written tile behind
def mosaic(name, z, url_t, ext, align=None):
    x0, x1 = int(tx(LON0, z)), int(tx(LON1, z))
    y0, y1 = int(ty(LAT1, z)), int(ty(LAT0, z))
    if align:  # cover exactly the DEM tile range at a finer zoom
        f = 2 ** (z - align[0]); x0, y0 = align[1] * f, align[2] * f; x1, y1 = (align[3] + 1) * f - 1, (align[4] + 1) * f - 1
    d = os.path.join(OUT, "tiles", f"{name}{z}"); os.makedirs(d, exist_ok=True)
    jobs = []
    with cf.ThreadPoolExecutor(8) as ex:
        for x in range(x0, x1+1):
            for y in range(y0, y1+1):
                jobs.append(ex.submit(fetch, url_t.format(z=z, x=x, y=y), f"{d}/{x}_{y}.{ext}"))
        for j in jobs: j.result()
    W, H = (x1-x0+1)*256, (y1-y0+1)*256
    img = Image.new("RGB", (W, H))
    for x in range(x0, x1+1):
        for y in range(y0, y1+1):
            img.paste(Image.open(f"{d}/{x}_{y}.{ext}").convert("RGB"), ((x-x0)*256, (y-y0)*256))
    print(name, z, "tiles", len(jobs), "size", W, H, "x0y0", x0, y0)
    return img, x0, y0, x1, y1
dem, dx0, dy0, dx1, dy1 = mosaic("dem", DZ, "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", "png")
sat, sx0, sy0, _, _ = mosaic("sat", SZ, "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", "jpg", align=(DZ, dx0, dy0, dx1, dy1))
dem.save(os.path.join(OUT, "dem.png")); sat.save(os.path.join(OUT, "sat.jpg"), quality=90)
import json; json.dump({"dem": {"z": DZ, "x0": dx0, "y0": dy0, "w": dem.width, "h": dem.height},
           "sat": {"z": SZ, "x0": sx0, "y0": sy0, "w": sat.width, "h": sat.height}}, open(os.path.join(OUT, "mosaic.json"), "w"))
