# Jank Diver Gaming website

A static website for Jank Diver Gaming: videos, Peasant Cube tier lists and card search.
It has no build step and no server code. Any static host can serve it (GitHub Pages, Netlify, Cloudflare Pages).

## Run it on your computer

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. You must use a web server.

To see the full site, with the card and tier list pages, build it first and serve the result:

```bash
python3 tools/build_site.py && python3 -m http.server 8000 --directory _site
``` If you open `index.html` directly as a file, it can't load the data.

## Folder layout

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The site. |
| `buy.js` | Printings, prices and shop links. Used by the card popup and the card pages. |
| `tools/build_site.py` | Builds the published site into `_site/`, with a page for every card and tier list, the sitemap and the 404 page. |
| `.github/workflows/pages.yml` | Runs `build_site.py` and publishes the site on every push to `main`. |
| `data/site.json` | Channel name, tagline and social links. |
| `data/videos.json` | All channel videos. `tools/fetch_videos.py` adds new ones from the RSS feed. |
| `data/tierlists.json` | The list of tier lists, each with an optional YouTube link. |
| `data/tierlists/*.json` | Tier list exports from the tier list tool, unchanged. |
| `data/cards.json` | Card images and details from Scryfall. The lookup script makes this file. Do not edit it by hand. |
| `data/card-overrides.json` | Printings you choose yourself, if the script picks the wrong one. |
| `tools/fetch_cards.py` | The Scryfall lookup script. |
| `tools/fetch_videos.py` | The YouTube RSS script. |
| `docs/video-status.md` | Chart of every tier list and set review video, with what we have for each (tier list file, final image, transcript). `tools/video_status.py` makes it. |
| `docs/tierlist-images/` | Final tier list images, for lists that have no export. |
| `transcripts/` | Video transcripts. They give each card's timestamp. |

## Add a new tier list

1. Put the export in `data/tierlists/`, for example `data/tierlists/blue-2-drops.json`.
2. Add it to `data/tierlists.json`:
   ```json
   { "file": "blue-2-drops.json", "youtube": "https://www.youtube.com/watch?v=XXXXXXXXXXX" }
   ```
   You can leave `youtube` empty and add the link later. The site shows "Video link coming soon" until you do.
3. Look up the new cards:
   ```bash
   python3 tools/fetch_cards.py
   ```
   The script looks up only the cards it does not have yet. Use `--refresh` to look up all of them again.
4. Update the video chart: `python3 tools/video_status.py`.

Cards with the same grade are shown in episode order (`order`). A card can also have an optional `"rank"` (lower is better) to set its position inside its grade. The Marvel Super Heroes list uses it to keep the left-to-right order of the original tier list image.

The site uses the export's `exported` date as the episode date. To use a different date, add `"date": "2026-11-09"` to the entry in `data/tierlists.json`. You can also add `"description": "..."`.

## Add a video

After you upload, run:

```bash
python3 tools/fetch_videos.py
```

This adds the new video to `data/videos.json` from the channel RSS feed. If the video is a tier list, also put its link in the `youtube` field of that tier list in `data/tierlists.json`. The tier list page then links to the video, and card search shows a "Watch review" link.

The RSS feed has only the newest 15 videos. To add an older video, add it to `data/videos.json` by hand:

```json
{ "id": "XXXXXXXXXXX", "title": "Video title", "date": "2026-06-01", "kind": "Tier List" }
```

`kind` is one of `Tier List`, `The Jank Tank`, `Draft`, `Cube Update`, `Shorts`, `Video` or any new name you want as a filter. Add `"date_approx": true` if you do not know the exact date; the site then shows only the month.

Channel links are in `links` in `data/site.json`. The site shows a button for each link.

## Tier lists with no export

When a tier list has no export, it is rebuilt from the final tier list image (`docs/tierlist-images/`) and the transcript, and marked `"source": "image"` in `data/tierlists.json`.

- **Card names:** each card in the image is matched by its art to Scryfall images. A pool helps: a pool image with the names, or the card images in the list's Drive folder (their file names give the set and number).
- **Tiers:** always from the image.
- **+ and −:** from the card's position in its tier, left to right: the left third is +, the right third is −. A tier with one or two cards gets no + or −.
- **The transcript can change + and −** only when the hosts agree ("top of B", "bottom of C", "high C", "low A") and it matches where the card is in the image. "Top" and "bottom" mean the upper or lower part of the tier, not only the first or last card. One host's opinion that does not match the image does not change the grade.
- **Printings:** for Through the Omenpaths cards, use the Spider-Man printing.
- **Screenshots from the tier list tool itself** show + and − directly: thin divider lines split each tier into +, plain and − groups (cards flow left to right, row by row, and a divider can fall unseen at a line break), ★ marks a + card and ⊘ a − card. Use those groups instead of position.

## Card timestamps

Each card can link to the moment in the video where you talk about it. Times are in `data/timestamps/<slug>.json`, in seconds:

```json
{ "Command Subadjunct": 95, "The Duras Sisters": 3725 }
```

The list's entry in `data/tierlists.json` also needs `"timestamps": true`.

To make the file from a transcript (an .srt from YouTube Studio, or text copied from "Show transcript"):

```bash
python3 tools/timestamps_from_transcript.py star-trek-set-review transcript.srt
```

To make YouTube chapter lists from the timestamps (one file per video, ready to paste into the description), run `python3 tools/make_chapters.py`. The files and how-to are in `docs/youtube-chapters/`.

Automatic captions often spell card names wrong, so check the result and add the cards it lists as "not found" by hand. If a card's name never comes up, search the transcript for its rules text: the hosts usually read each card out loud.

## Card images

`tools/fetch_cards.py` looks up each card on Scryfall one time. It picks the **first paper printing** of each card. It skips digital-only, promo and oversized printings when it can. Visitors' browsers load the images from Scryfall's image CDN and make no API calls.

If the script picks the wrong printing, add the card to `data/card-overrides.json` and run the script again:

```json
{ "Mother of Runes": { "set": "ulg", "collector_number": "14" } }
```

## Printings and shop links

The card popup lists every paper printing of the card, with Scryfall prices. The visitor's browser gets this list from Scryfall when they open a card, and keeps it for 24 hours (Scryfall asks for this). Each printing links to its TCGplayer and Cardmarket product page.

To earn affiliate commission, put your affiliate link template in `shops` in `data/site.json`. Use `{url}` where the product URL goes. The site fills it in, URL-encoded:

```json
"shops": {
  "tcgplayer": { "affiliate": "https://partner.tcgplayer.com/c/8295067/1780961/21018?u={url}&partnerpropertyid=9208481" },
  "cardmarket": { "affiliate": "" }
}
```

Use the exact link format your affiliate program gives you. The TCGplayer link comes from Impact (TCGplayer's affiliate program): make a tracking link for any product page and replace the encoded product URL with `{url}`. With an empty `affiliate`, the links go straight to the shop with no affiliate code. When an affiliate link is set, the footer automatically adds a line that says shop links are affiliate links. The law (FTC) and the affiliate programs require this, so do not remove it.

Do not use the "purchase" links from the Scryfall API: they contain Scryfall's own affiliate code.

## Rules from the data sources

- **Scryfall:** do not crop, cover or change card images (the artist name and copyright line must stay visible). Do not use Scryfall's logo or say Scryfall supports the site. Keep the "Card images from Scryfall" credit in the footer.
- **Wizards of the Coast:** keep the Fan Content Policy line in the footer. Do not put card content behind a paywall.
- **YouTube:** show videos only with the normal YouTube player (embed). Do not download or re-upload videos.

## Look and feel

All colors and fonts are CSS variables at the top of `styles.css`. To change the accent color, edit `--accent` (and `--accent-soft`, the same color at low opacity).

## The "This or That" game (not on the site)

The first version of the ranking game is saved on the `archive/this-or-that` branch, with notes in `docs/this-or-that.md`. It needs a backend to store votes before it can come back.

## Where the site is hosted

The site is live at **https://jankdivergaming.com**. On every push to `main`, GitHub runs `.github/workflows/pages.yml`: it builds the site with `tools/build_site.py` and publishes it to GitHub Pages, in about a minute. (In **Settings → Pages**, **Source** must be **GitHub Actions**.)

The build makes these pages from the data, so they never need editing by hand:

- `/cards/<card-name>/`: one page per graded card, with every grade, the video timestamp, printings, prices and related cards. New cards, grades and timestamps appear on the next push.
- `/cards/`: all cards A to Z. `/tierlists/` and `/tierlists/<list>/`: one page per tier list.
- `/top-cards/`: every card whose most recent grade is S or A, from any tier list or set review. The page name is set in `TOP` in `tools/build_site.py`. A card graded in a one-color list stays in that color section; guild lists give Multicolor; set reviews use the color identity.
- `/cubes/` and `/cubes/<slug>/`: each cube in `data/cubes.json`, shown as a tier list of the most recent grade for each card. Cards we have not graded go in a "Not graded" row. The deploy runs `tools/fetch_cubes.py` first, so the pages follow the lists on Cube Cobra. To add a cube, add a line to `data/cubes.json` with a slug and the Cube Cobra id, then run `python3 tools/fetch_cubes.py`.

**Jail.** A card with `"jail": true` in a tier list export is "in jail": we suggest people do not run it, whatever its power. Jail belongs to that one grade, so a card is in jail when its most recent grade has it. The site draws bars over jailed cards, adds a "Jail" tag next to the grade, shows a note on the card page and on tier lists that have jailed cards, and finds them with the `is:jail` search.

**Advanced card search.** The Card Search page takes Scryfall-style searches, such as `g>=a t:creature mv<=2`. Every search uses the most recent grade of each card. The parser is in `query.js`, and the "Advanced search" help on the page lists every key. It needs the rules text, colors, power, toughness and keywords in `data/cards.json`. It also needs each card's printings by game and rarity (`prints`, such as `"ar"` for an Arena rare), so `game:arena r<=u` finds cards with an Arena printing at uncommon or lower. Run `tools/fetch_cards.py --prints` now and then, because Arena and new sets add printings. `tools/fetch_cards.py` adds these to new cards (`--details` gets them again for all cards).
- `sitemap.xml` and `robots.txt` for search engines, and `404.html` for unknown addresses.

If the build fails (for example two cards would get the same page address), GitHub shows the reason in the **Actions** tab, and the site stays as it was.

- The `CNAME` file in the repository root tells GitHub Pages the domain. Do not delete it, or the site goes back to `https://danelson128.github.io/jank-diver-site/`.
- The domain's DNS records are at Porkbun. The setup is in `docs/domain-dns-setup.txt`.
- HTTPS settings are in the repository under **Settings → Pages** (keep **Enforce HTTPS** ticked).
