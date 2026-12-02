#!/usr/bin/env python3
"""Write docs/video-status.md: every Peasant tier list and set review video, newest
last, with what we have for it.

It reads only files in the repository, so run it after any change:

    python3 tools/video_status.py

Columns:
  Tier list data   "Export" (from the tier list tool), "From image" (rebuilt from the
                   final tier list image; "source": "image" in data/tierlists.json) or "—".
  Final image      docs/tierlist-images/<slug>*.webp|png|jpg
  Transcript       transcripts/<slug>.txt (its first line is the video link)
  On site          link to the tier list page, when the list is on the site.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "docs" / "video-status.md"
SITE = "https://jankdivergaming.com"

# Set reviews from before the hosts used the tier list format. They have no final
# tier list (the TMNT review, Ep. 62, was the first one done as a tier list).
NO_TIER_LIST = {"hmvqJwEivMk", "A4oVTPfYkzk", "daG6nj58RV8", "H5SIqLJxcAI"}

# Tier list videos that are not part of the main series. They do not go on the site.
NOT_IN_SERIES = {
    "BqVkrNvyd94": "Not in the series: a joke tier list.",
    "-Yvo3_Z_DOg": "Not in the series: made with a looser method.",
    "wpplCIZ4LWA": "Not in the series: made with a looser method.",
}


def video_id(url):
    m = re.search(r"(?:v=|youtu\.be/|shorts/)([\w-]{11})", url or "")
    return m.group(1) if m else ""


def is_review_video(v):
    if v.get("kind") == "Tier List":
        return True
    # Peasant set reviews (the mainline "Cube Review" episodes are not Peasant).
    return "PEASANT" in v["title"] and "Review" in v["title"]


def main():
    videos = [v for v in json.loads((DATA / "videos.json").read_text()) if is_review_video(v)]
    lists = json.loads((DATA / "tierlists.json").read_text())

    by_video = {}  # video id -> slug
    entry = {}     # slug -> tierlists.json entry
    for e in lists:
        slug = e["file"].removesuffix(".json")
        entry[slug] = e
        if video_id(e.get("youtube")):
            by_video[video_id(e["youtube"])] = slug
    transcripts = {}
    for t in sorted((ROOT / "transcripts").glob("*.txt")):
        first = t.read_text(encoding="utf-8", errors="replace").split("\n", 1)[0]
        transcripts[t.stem] = video_id(first)
        by_video.setdefault(video_id(first), t.stem)
    images = {}
    for p in sorted((ROOT / "docs" / "tierlist-images").glob("*")):
        if p.suffix.lower() in (".webp", ".png", ".jpg", ".jpeg"):
            images.setdefault(re.sub(r"-pool$", "", p.stem), []).append(p.name)

    rows, needs_image, needs_transcript = [], [], []
    for v in sorted(videos, key=lambda v: v["date"]):
        slug = by_video.get(v["id"], "")
        e = entry.get(slug)
        if e:
            data = "From image" if e.get("source") == "image" else "Export"
        else:
            data = "—"
        imgs = images.get(slug, [])
        img = ", ".join(f"[{n}](tierlist-images/{n})" for n in imgs) or "—"
        tr = f"[{slug}.txt](../transcripts/{slug}.txt)" if slug in transcripts else "—"
        site = f"[page]({SITE}/tierlists/{slug}/)" if e else "—"
        date = v["date"][:7] if v.get("date_approx") else v["date"]
        title = re.sub(r"\s*\|\|?\s*", " · ", v["title"])
        note = ""
        if v["id"] in NO_TIER_LIST:
            note = "No tier list: review from before the tier list format."
        elif v["id"] in NOT_IN_SERIES:
            note = NOT_IN_SERIES[v["id"]]
        elif not e:
            if not imgs:
                note = "Needs the final tier list image."
                needs_image.append(title)
            if slug not in transcripts:
                note += (" " if note else "") + "Needs the transcript."
                needs_transcript.append(title)
        rows.append(f"| {date}{' ~' if v.get('date_approx') else ''} | [{title}](https://youtu.be/{v['id']}) "
                    f"| {data} | {img} | {tr} | {site} | {note} |")

    on_site = sum(1 for v in videos if by_video.get(v["id"]) in entry)
    lines = [
        "# Tier list and set review videos",
        "",
        "Every Peasant tier list and set review video, oldest first, with what we have for it.",
        "`tools/video_status.py` makes this file from the repository. Do not edit it by hand.",
        "",
        f"**{len(videos)} videos. {on_site} on the site. {len(needs_image)} need the final tier list image. "
        f"{len(needs_transcript)} {'needs' if len(needs_transcript) == 1 else 'need'} a transcript.**",
        "",
        "- **Tier list data:** *Export* is the file from the tier list tool. *From image* means the grades were "
        "rebuilt from the final tier list image.",
        "- **Final image:** a screenshot of the finished tier list, kept in `docs/tierlist-images/`.",
        "- **Transcript:** the video transcript, kept in `transcripts/`. It gives each card's timestamp.",
        "- A date with **~** is approximate (month only).",
        "",
        "| Date | Video | Tier list data | Final image | Transcript | On site | Notes |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        *rows,
        "",
    ]
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}: {len(videos)} videos, {on_site} on the site, "
          f"{len(needs_image)} need an image, {len(needs_transcript)} need a transcript.")


if __name__ == "__main__":
    main()
