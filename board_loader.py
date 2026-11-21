"""Board JSON loader and schema validator for Biisi-Jeopardy."""

from __future__ import annotations

import json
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
