#!/usr/bin/env python3
"""Save the main board of each cube in data/cubes.json to data/cubes/<slug>.json.

    python3 tools/fetch_cubes.py

The deploy workflow also runs this before each build, so the cube pages follow the
lists on Cube Cobra. If Cube Cobra cannot be reached, the saved files are kept.
"""
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
API = "https://cubecobra.com/cube/api/cubeJSON/{}"


def fetch(cube_id):
    req = urllib.request.Request(API.format(cube_id), headers={"User-Agent": "JankDiverGamingSite/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def main():
    failed = 0
    for m in json.loads((DATA / "cubes.json").read_text()):
        try:
            d = fetch(m["cubecobra"])
        except Exception as e:  # keep the saved file
            print(f"{m['slug']}: could not fetch from Cube Cobra ({e}); keeping the saved list.", file=sys.stderr)
            failed += 1
            continue
        cards = []
        for c in d["cards"]["mainboard"]:
            x = c.get("details") or {}
            if not x.get("name"):
                continue
            cards.append({
                "name": x["name"],
                "scryfall_id": c.get("cardID", ""),
                "color_identity": x.get("color_identity") or [],
                "type": x.get("type", ""),
                "cmc": x.get("cmc", 0),
                "scryfall_uri": (x.get("scryfall_uri") or "").split("?")[0],
            })
        out = {
            "name": d.get("name", m["slug"]),
            "cubecobra": m["cubecobra"],
            "url": f"https://cubecobra.com/cube/list/{m['cubecobra']}",
            "fetched": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "updated": datetime.fromtimestamp((d.get("dateLastUpdated") or d.get("date") or 0) / 1000, timezone.utc).strftime("%Y-%m-%d"),
            "image_id": (d.get("image") or {}).get("id", ""),
            "image_artist": (d.get("image") or {}).get("artist", ""),
            "cards": cards,
        }
        (DATA / "cubes" / f"{m['slug']}.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
        print(f"{m['slug']}: {out['name']}, {len(cards)} cards.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
