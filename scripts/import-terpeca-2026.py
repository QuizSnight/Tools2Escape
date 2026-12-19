"""Import the published TERPECA winner cards, never nominations. Python standard library only."""
import argparse
import datetime
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
import unicodedata
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
COUNTRIES = {
    "austria": "Österreich", "belgium": "Belgien", "canada": "Kanada",
    "czech republic": "Tschechien", "czechia": "Tschechien", "denmark": "Dänemark",
    "france": "Frankreich", "germany": "Deutschland", "greece": "Griechenland",
    "hungary": "Ungarn", "italy": "Italien", "netherlands": "Niederlande",
    "poland": "Polen", "portugal": "Portugal", "spain": "Spanien", "sweden": "Schweden",
    "switzerland": "Schweiz", "the netherlands": "Niederlande",
    "united kingdom": "Vereinigtes Königreich", "uk": "Vereinigtes Königreich",
    "united states": "USA", "united states of america": "USA", "us": "USA",
    "finland": "Finnland", "norway": "Norwegen", "romania": "Rumänien",
    "australia": "Australien", "south korea": "Südkorea", "new zealand": "Neuseeland",
    "argentina": "Argentinien", "brazil": "Brasilien", "china": "China",
    "chinese mainland": "China", "japan": "Japan", "malaysia": "Malaysia", "israel": "Israel", "singapore": "Singapur",
    "bulgaria": "Bulgarien", "croatia": "Kroatien", "estonia": "Estland",
    "latvia": "Lettland", "lithuania": "Litauen", "slovakia": "Slowakei",
    "slovenia": "Slowenien", "turkey": "Türkei", "cyprus": "Zypern", "malta": "Malta",
}

def clean(value):
    return " ".join(value.split())

def key(value):
    return re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()).strip("-")

class Winners(HTMLParser):
    def __init__(self):
        super().__init__()
        self.cards = []
        self.card = None
        self.fields = []
        self.heading = []
        self.capture_h1 = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        cls = attrs.get("class", "").split()
        if tag == "h1":
            self.capture_h1 = True
        if tag == "article" and "winner-card" in cls and "country-pick" not in cls:
            self.card = {"rank": [], "title": [], "byline": [], "facts": [], "website": ""}
            return
        if self.card is None:
            return
        for field in ("rank", "title", "byline", "facts"):
            if f"winner-{field}" in cls:
                self.fields.append((tag, field, []))
        if tag == "a" and any(item[1] == "title" for item in self.fields):
            self.card["website"] = attrs.get("href", "")

    def handle_endtag(self, tag):
        if tag == "h1":
            self.capture_h1 = False
        if self.card is None:
            return
        if self.fields and self.fields[-1][0] == tag:
            _, field, text = self.fields.pop()
            self.card[field].append(clean("".join(text)))
        if tag == "article":
            self.cards.append(self.card)
            self.card, self.fields = None, []

    def handle_data(self, data):
        if self.capture_h1:
            self.heading.append(data)
        for _, _, text in self.fields:
            text.append(data)

def validate(html, year, page_url, historic_rooms):
    parser = Winners()
    parser.feed(html)
    if f"{year} Top Room Winners" not in clean("".join(parser.heading)):
        raise ValueError(f"{year} official winners not published (heading does not match)")
    ranked = [card for card in parser.cards if card["rank"] != ["NR"]]
    if len(ranked) != 100:
        raise ValueError(f"Expected 100 ranked winner cards, received {len(ranked)}")
    places = {}
    for room in historic_rooms:
        coords = room.get("coords")
        if isinstance(coords, list) and len(coords) == 2 and room.get("city") and room.get("country"):
            lat, lon = coords
            if type(lat) in (float, int) and type(lon) in (float, int) and -90 <= lat <= 90 and -180 <= lon <= 180:
                places.setdefault((key(room["city"]), key(room["country"])), coords)
    rooms, identities = [], set()
    for expected, card in enumerate(ranked, 1):
        if card["rank"] != [str(expected)] or len(card["title"]) != 1 or len(card["byline"]) != 1:
            raise ValueError(f"Missing, duplicate, or unexpected winner fields at rank {expected}")
        title = re.sub(r"^\d+\s*[-–—]\s*", "", card["title"][0], count=1)
        fields = re.split(r"\s+[·•]\s+", card["byline"][0], maxsplit=1)
        if len(fields) != 2:
            raise ValueError(f"Unexpected byline at rank {expected}")
        provider, place = fields
        location = [s.strip() for s in place.split(",")]
        if len(location) < 2 or not (title and provider and location[0] and location[-1]):
            raise ValueError(f"Incomplete winner fields at rank {expected}")
        city, published_country = location[0], location[-1]
        country = COUNTRIES.get(published_country.lower(), published_country)
        # One ranked experience can be offered in multiple countries. Keep the
        # complete published place rather than putting the first city in the last country.
        if len(location) > 2 and " / " in location[1]:
            first_country = location[1].split(" / ", 1)[0].lower()
            if first_country in COUNTRIES:
                city = ", ".join(location[:-1])
                country = f"{COUNTRIES[first_country]} / {country}"
        identity = (key(title), key(provider), key(city), key(country))
        if identity in identities:
            raise ValueError(f"Duplicate room identity at rank {expected}")
        identities.add(identity)
        facts = " | ".join(card["facts"])
        duration = re.search(r"\b(\d+)\s+Minutes?\b", facts, flags=re.I)
        scare = next(((n, label) for n, label in [(0, "No horror"), (2, "Spooky but not scary"),
                      (3, "Passively scary"), (5, "Actively scary")] if label.lower() in facts.lower()), (None, ""))
        website = card["website"]
        parsed = urlparse(website)
        if parsed.scheme not in ("https", "http") or not parsed.hostname or parsed.username or parsed.password:
            website = ""
        rooms.append({
            "id": f"terpeca-{year}-{key(title) or 'room'}-{expected}", "source": "terpeca",
            "rank": expected, "year": year, "title": title, "provider": provider,
            "city": city, "country": country, "region": country,
            "coords": places.get((key(city), key(country))),
            "duration": int(duration.group(1)) if duration else None,
            "scare": scare[0], "scareScale": 5, "scareLabel": scare[1],
            "website": website, "detailUrl": page_url, "sourceUrl": page_url,
        })
    return rooms

def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--check-2025", action="store_true", help="Exercise the importer against the archived official 2025 results, never write.")
    options = args.parse_args()
    year = 2025 if options.check_2025 else 2026
    url = f"https://terpeca.com/results/{year}"
    current = (ROOT / "src" / "planning-data.js").read_text(encoding="utf-8-sig")
    historic = json.loads(current.split("=", 1)[1].strip().rstrip(";"))
    request = Request(url, headers={"User-Agent": "Tools2Escape planning catalog updater", "Cache-Control": "no-cache"})
    with urlopen(request, timeout=30) as response:
        resolved = urlparse(response.geturl())
        if resolved.scheme != "https" or resolved.hostname != "terpeca.com":
            raise ValueError("Winner input must be from terpeca.com")
        raw = response.read(5_000_001)
        if len(raw) > 5_000_000:
            raise ValueError("Unexpected results page size")
    rooms = validate(raw.decode("utf-8"), year, url, historic["terpeca"] + historic["escaperoomers"])
    with_coords = sum(room["coords"] is not None for room in rooms)
    print(f"{year}: {len(rooms)} ranks verified, {with_coords} historical city coordinate matches.")
    if not options.check_2025:
        now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
        output = ROOT / "src" / "planning-terpeca-2026.js"
        output.write_text(f"// Imported from {url}\nwindow.T2E_TERPECA_2026_UPDATED_AT = {json.dumps(now)};\nwindow.T2E_TERPECA_2026 = "
                          + json.dumps(rooms, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")

if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as exc:
        sys.exit(str(exc))

