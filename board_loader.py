"""Board JSON loader and schema validator for Biisi-Jeopardy."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any


def _require_non_empty_str(value: Any, field_label: str) -> str:
    """Validate that a value is a non-empty string after stripping."""
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Kentän '{field_label}' tulee olla tyhjäksi jättämätön merkkijono.")
    return value.strip()


def _normalize_audio(raw_audio: Any, clue_id: str, default_pattern: int) -> dict[str, Any]:
    """Normalize and validate the optional clue audio configuration."""
    if raw_audio is None:
        audio_map: dict[str, Any] = {}
    elif isinstance(raw_audio, dict):
        audio_map = raw_audio
    else:
        raise ValueError(f"Kappaleen '{clue_id}' kenttä 'audio' on virheellinen.")

    audio_type = audio_map.get("type")
    if audio_type is None or audio_type == "":
        audio_type = "demo"
    elif not isinstance(audio_type, str):
        raise ValueError(f"Kappaleen '{clue_id}' kenttä 'audio.type' on virheellinen.")

    src = audio_map.get("src")
    if src is None:
        src = ""
    elif not isinstance(src, str):
        raise ValueError(f"Kappaleen '{clue_id}' kenttä 'audio.src' on virheellinen.")

    start_sec = audio_map.get("start_sec", 0)
    if start_sec is None:
        start_sec = 0
    if isinstance(start_sec, bool) or not isinstance(start_sec, (int, float)) or start_sec < 0:
        raise ValueError(f"Kappaleen '{clue_id}' kenttä 'audio.start_sec' on virheellinen.")

    if "end_sec" in audio_map:
        end_sec = audio_map.get("end_sec")
    else:
        end_sec = 30 if audio_type.strip() == "demo" else None
    if end_sec is not None:
        if isinstance(end_sec, bool) or not isinstance(end_sec, (int, float)) or end_sec < 0:
            raise ValueError(f"Kappaleen '{clue_id}' kenttä 'audio.end_sec' on virheellinen.")

    demo_pattern = audio_map.get("demo_pattern", default_pattern)
    if demo_pattern is None:
        demo_pattern = default_pattern
    if isinstance(demo_pattern, bool) or not isinstance(demo_pattern, int) or demo_pattern < 0:
        raise ValueError(f"Kappaleen '{clue_id}' kenttä 'audio.demo_pattern' on virheellinen.")

    return {
        "type": audio_type.strip(),
        "src": src.strip(),
        "start_sec": start_sec,
        "end_sec": end_sec,
        "demo_pattern": demo_pattern,
    }


def _normalize_clue(raw_clue: Any, cat_id: str, seen_clue_ids: set[str], idx: int) -> dict[str, Any]:
    """Validate and normalize a single clue object."""
    if not isinstance(raw_clue, dict):
        raise ValueError(f"Kategorian '{cat_id}' kappale ei ole JSON-objekti.")

    clue_id = _require_non_empty_str(raw_clue.get("id"), f"categories[{cat_id}].clues[].id")
    if clue_id in seen_clue_ids:
        raise ValueError(f"Kappaleen tunnus '{clue_id}' ei ole yksilöllinen.")
    seen_clue_ids.add(clue_id)

    value = raw_clue.get("value")
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise ValueError(f"Kappaleen '{clue_id}' kentän 'value' tulee olla positiivinen kokonaisluku.")

    artist = raw_clue.get("artist")
    if artist is None:
        artist = ""
    elif not isinstance(artist, str):
        raise ValueError(f"Kappaleen '{clue_id}' kentän 'artist' tulee olla merkkijono.")

    title = raw_clue.get("title")
    if title is None:
        title = ""
    elif not isinstance(title, str):
        raise ValueError(f"Kappaleen '{clue_id}' kentän 'title' tulee olla merkkijono.")

    year = raw_clue.get("year")
    if year is not None and (isinstance(year, bool) or not isinstance(year, int)):
        raise ValueError(f"Kappaleen '{clue_id}' kentän 'year' tulee olla kokonaisluku tai null.")

    hint = raw_clue.get("hint")
    if hint is None:
        hint = ""
    elif not isinstance(hint, str):
        raise ValueError(f"Kappaleen '{clue_id}' kentän 'hint' tulee olla merkkijono.")

    daily_double = raw_clue.get("daily_double", False)
    if daily_double is None:
        daily_double = False
    elif not isinstance(daily_double, bool):
        raise ValueError(f"Kappaleen '{clue_id}' kentän 'daily_double' tulee olla totuusarvo.")

    audio = _normalize_audio(raw_clue.get("audio"), clue_id, idx)

    return {
        "id": clue_id,
        "value": value,
        "artist": artist.strip(),
        "title": title.strip(),
        "year": year,
        "hint": hint.strip(),
        "daily_double": daily_double,
        "audio": audio,
    }


def validate_board_data(data: Any) -> dict[str, Any]:
    """Validate and normalize an in-memory Biisi-Jeopardy board dictionary."""
    if not isinstance(data, dict):
        raise ValueError("Pelilaudan juurielementin tulee olla JSON-objekti.")

    raw_title = data.get("title", "BIISI-JEOPARDY")
    if raw_title is None:
        title = "BIISI-JEOPARDY"
    elif isinstance(raw_title, str):
        title = raw_title.strip() or "BIISI-JEOPARDY"
    else:
        raise ValueError("Kentän 'title' tulee olla merkkijono.")

    raw_subtitle = data.get("subtitle", "")
    if raw_subtitle is None:
        subtitle = ""
    elif isinstance(raw_subtitle, str):
        subtitle = raw_subtitle.strip()
    else:
        raise ValueError("Kentän 'subtitle' tulee olla merkkijono.")

    raw_categories = data.get("categories")
    if not isinstance(raw_categories, list) or not raw_categories:
        raise ValueError("Kentän 'categories' tulee olla ei-tyhjä lista.")

    seen_category_ids: set[str] = set()
    seen_clue_ids: set[str] = set()
    categories: list[dict[str, Any]] = []
    clue_index = 0
    all_values: list[int] = []

    for raw_cat in raw_categories:
        if not isinstance(raw_cat, dict):
            raise ValueError("Jokaisen kategorian tulee olla JSON-objekti.")

        cat_id = _require_non_empty_str(raw_cat.get("id"), "categories[].id")
        if cat_id in seen_category_ids:
            raise ValueError(f"Kategorian tunnus '{cat_id}' ei ole yksilöllinen.")
        seen_category_ids.add(cat_id)

        cat_name = _require_non_empty_str(raw_cat.get("name"), f"categories[{cat_id}].name")

        raw_clues = raw_cat.get("clues")
        if not isinstance(raw_clues, list) or not raw_clues:
            raise ValueError(f"Kategorian '{cat_id}' kentän 'clues' tulee olla ei-tyhjä lista.")

        normalized_clues: list[dict[str, Any]] = []
        for raw_clue in raw_clues:
            clue = _normalize_clue(raw_clue, cat_id, seen_clue_ids, clue_index)
            normalized_clues.append(clue)
            all_values.append(clue["value"])
            clue_index += 1

        normalized_clues.sort(key=lambda item: item["value"])
        categories.append(
            {
                "id": cat_id,
                "name": cat_name,
                "clues": normalized_clues,
            }
        )

    max_clue_value = max(all_values, default=500)
    return {
        "title": title,
        "subtitle": subtitle,
        "max_clue_value": max_clue_value,
        "categories": categories,
    }


def serialize_board_for_disk(board: dict[str, Any]) -> dict[str, Any]:
    """Return a clean board dictionary suitable for persisting to board.json."""
    return {
        "title": board["title"],
        "subtitle": board["subtitle"],
        "categories": board["categories"],
    }


def build_default_starter_board() -> dict[str, Any]:
    """Build a valid 5x5 built-in synth starter board when no local music files exist yet."""
    starter_categories = [
        (
            "suomipop",
            "SUOMIPOPIN KLASSIKOT",
            [
                ("Leevi and the Leavings", "Pohjois-Karjala", 1988, "Gösta Sundqvistin ikivihreä vuodelta 1988."),
                ("J. Karjalainen", "Sankarit", 1992, "Kultajuhlien tunnusbiisi."),
                ("Ultra Bra", "Sinä lähdit pois", 1997, "Torvisektiolla alkava läpimurtohitti."),
                ("Tehosekoitin", "Asfaltti polttaa", 1999, "Kesäinen rockyhtyeen klassikko."),
                ("PMMP", "Rusketusraidat", 2003, "Paulan ja Miran debyyttisingle."),
            ],
        ),
        (
            "ysari",
            "90-LUVUN HITIT",
            [
                ("Haddaway", "What Is Love", 1993, "Eurodance-klassikko."),
                ("Oasis", "Wonderwall", 1995, "Brittipopin kulmakivi."),
                ("Darude", "Sandstorm", 1999, "Maailmankuulu suomalainen trance-hitti."),
                ("Nirvana", "Smells Like Teen Spirit", 1991, "Grunge-aikakauden avausraita."),
                ("Robbie Williams", "Angels", 1997, "Yhteislauluballadi."),
            ],
        ),
        (
            "kasari",
            "80-LUVUN LEGENDAT",
            [
                ("a-ha", "Take On Me", 1985, "Korkea falsetti ja syntikkakoukku."),
                ("Queen", "I Want to Break Free", 1984, "Synavetoinen klassikko."),
                ("Toto", "Africa", 1982, "Ikoninen rumpukomppi ja kertosäe."),
                ("Eurythmics", "Sweet Dreams (Are Made of This)", 1983, "Hypnoottinen bassosyntikka."),
                ("Bon Jovi", "Livin' on a Prayer", 1986, "Talkbox-kitara ja areenrock."),
            ],
        ),
        (
            "rock",
            "ROCK & INDIE",
            [
                ("Arctic Monkeys", "Do I Wanna Know?", 2013, "Raskas, hidas kitarariffi."),
                ("The Killers", "Mr. Brightside", 2003, "Indiediskojen ikisuosikki."),
                ("Queen", "Don't Stop Me Now", 1978, "Pianolla käynnistyvä energiapommi."),
                ("The White Stripes", "Seven Nation Army", 2003, "Yksinkertainen ja tarttuva riffi."),
                ("Muse", "Supermassive Black Hole", 2006, "Säröinen funk-rock-riffi."),
            ],
        ),
        (
            "elokuvat",
            "ELOKUVA- & TV-SÄVELET",
            [
                ("Celine Dion", "My Heart Will Go On", 1997, "Titanic-elokuvan tunnari."),
                ("Survivor", "Eye of the Tiger", 1982, "Rocky III -nyrkkeilyhitti."),
                ("Ray Parker Jr.", "Ghostbusters", 1984, "Who you gonna call?"),
                ("Kenny Loggins", "Danger Zone", 1986, "Top Gun -hävittäjäklassikko."),
                ("Whitney Houston", "I Will Always Love You", 1992, "The Bodyguard -soundtrack."),
            ],
        ),
    ]

    categories: list[dict[str, Any]] = []
    pattern = 0
    for c_idx, (cat_id, cat_name, songs) in enumerate(starter_categories):
        clues = []
        for r_idx, (artist, title, year, hint) in enumerate(songs):
            val = (r_idx + 1) * 100
            clues.append(
                {
                    "id": f"{cat_id}_{val}",
                    "value": val,
                    "artist": artist,
                    "title": title,
                    "year": year,
                    "hint": hint,
                    "daily_double": (c_idx == 1 and r_idx == 2) or (c_idx == 3 and r_idx == 3),
                    "audio": {
                        "type": "demo",
                        "src": "",
                        "start_sec": 0,
                        "end_sec": 30,
                        "demo_pattern": pattern,
                    },
                }
            )
            pattern += 1
        categories.append({"id": cat_id, "name": cat_name, "clues": clues})

    return validate_board_data(
        {
            "title": "BIISI-JEOPARDY",
            "subtitle": "Lisää omia kappaleita music/-kansioon ja muokkaa lautaa!",
            "categories": categories,
        }
    )


def _slugify_id(raw: str, fallback: str) -> str:
    """Build a compact lowercase ASCII identifier from an arbitrary label."""
    ascii_only = re.sub(r"[^a-z0-9]+", "_", raw.casefold()).strip("_")
    return ascii_only[:24] or fallback


def build_board_from_scanned_files(
    files: list[dict[str, Any]],
    title: str = "BIISI-JEOPARDY",
) -> dict[str, Any]:
    """Generate a valid normalized board from scanned music/ files, or demo board if empty."""
    if not files:
        return build_default_starter_board()

    grouped: dict[str, list[dict[str, Any]]] = {}
    for entry in files:
        folder = str(entry.get("folder") or "Musiikki")
        label = folder[len("music/") :] if folder.lower().startswith("music/") else folder
        if label.casefold() in {"juuri", "music", ""}:
            label = "Kappaleet"
        grouped.setdefault(label, []).append(entry)

    category_buckets: list[tuple[str, list[dict[str, Any]]]] = []
    used_paths: set[str] = set()

    for label in sorted(grouped.keys(), key=str.casefold):
        if len(category_buckets) >= 5:
            break
        tracks = [t for t in grouped[label] if t["path"] not in used_paths][:5]
        if tracks:
            for t in tracks:
                used_paths.add(t["path"])
            category_buckets.append((label, tracks))

    if len(category_buckets) < 5:
        leftover = [f for f in files if f["path"] not in used_paths]
        extra_idx = 1
        while len(category_buckets) < 5 and leftover:
            chunk = leftover[:5]
            leftover = leftover[5:]
            for t in chunk:
                used_paths.add(t["path"])
            label = f"LISÄRAIDAT {extra_idx}"
            category_buckets.append((label, chunk))
            extra_idx += 1

    seen_cat_ids: set[str] = set()
    seen_clue_ids: set[str] = set()
    categories: list[dict[str, Any]] = []
    total_clues = sum(len(tracks) for _, tracks in category_buckets)
    dd_targets: set[tuple[int, int]] = set()
    if total_clues >= 10 and len(category_buckets) >= 2:
        dd_targets.add((0 if len(category_buckets) < 2 else 1, min(2, len(category_buckets[min(1, len(category_buckets) - 1)][1]) - 1)))
        last_c = len(category_buckets) - 1
        dd_targets.add((last_c, min(3, len(category_buckets[last_c][1]) - 1)))

    pattern_idx = 0
    for c_idx, (cat_label, tracks) in enumerate(category_buckets):
        base_cat_id = _slugify_id(cat_label, f"kat_{c_idx + 1}")
        cat_id = base_cat_id
        suffix = 2
        while cat_id in seen_cat_ids:
            cat_id = f"{base_cat_id}_{suffix}"
            suffix += 1
        seen_cat_ids.add(cat_id)

        clues = []
        for r_idx, track in enumerate(tracks):
            val = (r_idx + 1) * 100
            base_cid = f"{cat_id}_{val}"
            cid = base_cid
            c_suf = 2
            while cid in seen_clue_ids:
                cid = f"{base_cid}_{c_suf}"
                c_suf += 1
            seen_clue_ids.add(cid)

            clues.append(
                {
                    "id": cid,
                    "value": val,
                    "artist": str(track.get("guessed_artist") or "Tuntematon artisti"),
                    "title": str(track.get("guessed_title") or track.get("filename") or "Kappale"),
                    "year": None,
                    "hint": "",
                    "daily_double": (c_idx, r_idx) in dd_targets,
                    "audio": {
                        "type": "file",
                        "src": track["path"],
                        "start_sec": 0,
                        "end_sec": None,
                        "demo_pattern": pattern_idx % 25,
                    },
                }
            )
            pattern_idx += 1

        categories.append(
            {
                "id": cat_id,
                "name": cat_label.upper(),
                "clues": clues,
            }
        )

    return validate_board_data(
        {
            "title": title,
            "subtitle": "Arvaa kappale ja esittäjä!",
            "categories": categories,
        }
    )


def load_board(board_path: Path) -> dict[str, Any]:
    """Load, validate, and normalize a Biisi-Jeopardy board JSON file."""
    path = Path(board_path)
    try:
        raw_text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ValueError(f"Pelilaudan tiedostoa '{path}' ei voitu lukea: {exc}") from exc

    try:
        data = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Pelilaudan JSON-muoto on virheellinen: {exc}") from exc

    return validate_board_data(data)
