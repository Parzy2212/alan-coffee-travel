"""Makes public/lao-provinces.geojson, the light province shapes the travel map draws, from public/lao_admin1.geojson.

A border shared by two provinces is thinned once and used by both, so no gaps or overlaps appear.
The full file stays for lib/laos-border.ts, which needs the exact border.   python scripts/make-province-map.py
"""
import json
from collections import defaultdict
from pathlib import Path

PUBLIC = Path(__file__).resolve().parent.parent / "public"
TOLERANCE = 0.0015  # degrees, about 160 m: half a pixel at the zoom the map opens with
KEEP = ("adm1_name", "adm1_name1")


def thin(line):
    """Douglas-Peucker, without recursion: the longest borders have thousands of points."""
    keep, todo = {0, len(line) - 1}, [(0, len(line) - 1)]
    while todo:
        a, b = todo.pop()
        (x1, y1), (x2, y2) = line[a], line[b]
        dx, dy = x2 - x1, y2 - y1
        length = dx * dx + dy * dy
        far, at = 0, None
        for i in range(a + 1, b):
            x, y = line[i]
            t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / length)) if length else 0
            off = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if off > far:
                far, at = off, i
        if at is not None and far > TOLERANCE**2:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [line[i] for i in sorted(keep)]


def rings(geometry):
    c = geometry["coordinates"]
    return [r for poly in ([c] if geometry["type"] == "Polygon" else c) for r in poly]


def main():
    full = json.loads((PUBLIC / "lao_admin1.geojson").read_text(encoding="utf-8"))
    near = defaultdict(set)
    for f in full["features"]:
        for ring in rings(f["geometry"]):
            pts = [tuple(p[:2]) for p in ring[:-1]]
            for i, p in enumerate(pts):
                near[p] |= {pts[i - 1], pts[(i + 1) % len(pts)]}
    # a point where borders meet has more than two neighbours: it stays, and lines are cut there
    corner = {p for p, n in near.items() if len(n) != 2}

    def light(ring):
        pts = [tuple(p[:2]) for p in ring[:-1]]
        cuts = [i for i, p in enumerate(pts) if p in corner]
        if len(cuts) < 2:  # an island: cut at two points that do not depend on where the ring starts
            first = pts.index(min(pts))
            cuts = sorted({first, pts.index(max(pts))} | set(cuts))
        out = []
        for a, b in zip(cuts, cuts[1:] + [cuts[0] + len(pts)]):
            line = [pts[i % len(pts)] for i in range(a, b + 1)]
            back = line[::-1] < line  # both provinces must thin the line in the same direction
            line = thin(line[::-1] if back else line)
            out += (line[::-1] if back else line)[:-1]
        return [[round(x, 4), round(y, 4)] for x, y in out + out[:1]]

    features = []
    for f in full["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        polys = [[r for r in map(light, poly) if len(r) >= 4] for poly in polys]
        polys = [p for p in polys if p]
        features.append({
            "type": "Feature",
            "properties": {k: f["properties"][k] for k in KEEP},
            "geometry": {"type": "Polygon", "coordinates": polys[0]} if len(polys) == 1 else {"type": "MultiPolygon", "coordinates": polys},
        })
    out = PUBLIC / "lao-provinces.geojson"
    out.write_text(json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8", newline="\n")
    print(f"{out.name}: {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
