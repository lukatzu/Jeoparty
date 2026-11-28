"""Thread-safe Jeoparty game engine, state machine, persistence, and SSE pub-sub."""

from __future__ import annotations

import copy
import json
import os
import queue
import re
import threading
import time
import uuid
import wave
from pathlib import Path
from typing import Any

from board_loader import (
    build_board_from_scanned_files,
    load_board,
    serialize_board_for_disk,
    validate_board_data,
)

TEAM_COLORS: list[str] = [
    "#E8C568",
    "#68B5E8",
    "#E57A84",
    "#5CC29F",
    "#AD8CE8",
    "#E89B68",
    "#64C4BC",
    "#E38AB8",
]

VALID_PHASES = ("lobby", "board", "clue", "finished")
HOST_SET_PHASES = ("lobby", "board", "finished")
VALID_AUDIO_ACTIONS = ("play", "pause", "stop", "restart", "volume", "seek", "skip")
VALID_JUDGMENTS = ("full", "half", "wrong")
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
MAX_EVENTS = 60
ALLOWED_AUDIO_EXTENSIONS: set[str] = {".wav", ".mp3", ".ogg", ".m4a", ".flac", ".aac", ".opus", ".webm"}
EXCLUDED_SCAN_DIRS: set[str] = {".git", "__pycache__", "node_modules", ".venv", "venv", "tests", "static", "templates", "data"}


def _parse_int(value: Any, error_msg: str) -> int:
    """Parse an integer value while rejecting booleans and non-integer values."""
    if value is None or isinstance(value, bool):
        raise ValueError(error_msg)
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if value.is_integer():
            return int(value)
        raise ValueError(error_msg)
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            raise ValueError(error_msg)
        try:
            return int(stripped)
        except ValueError as exc:
            raise ValueError(error_msg) from exc
    raise ValueError(error_msg)


def _parse_float(value: Any, error_msg: str) -> float:
    """Parse a finite floating-point number while rejecting booleans."""
    if value is None or isinstance(value, bool):
        raise ValueError(error_msg)
    try:
        parsed = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(error_msg) from exc
    if parsed != parsed or parsed in (float("inf"), float("-inf")):
        raise ValueError(error_msg)
    return parsed


_MP3_SAMPLE_RATES: dict[int, tuple[int, int, int]] = {
    3: (44100, 48000, 32000),  # MPEG-1
    2: (22050, 24000, 16000),  # MPEG-2
    0: (11025, 12000, 8000),   # MPEG-2.5
}
_MP3_BITRATES_V1_L3 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0)
_MP3_BITRATES_V2_L3 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0)


def _probe_mp3_duration_sec(file_path: Path) -> float | None:
    """Measure MP3 duration (VBR Xing/VBRI or CBR) using pure Python frame headers."""
    try:
        file_size = file_path.stat().st_size
        with file_path.open("rb") as fh:
            head = fh.read(65536)
    except OSError:
        return None

    if len(head) < 4:
        return None

    tag_offset = 0
    if head[:3] == b"ID3" and len(head) >= 10:
        b6, b7, b8, b9 = head[6], head[7], head[8], head[9]
        if (b6 | b7 | b8 | b9) < 0x80:
            tag_size = (b6 << 21) | (b7 << 14) | (b8 << 7) | b9
            has_footer = bool(head[5] & 0x10)
            tag_offset = 10 + tag_size + (10 if has_footer else 0)
            if tag_offset > len(head):
                try:
                    with file_path.open("rb") as fh:
                        fh.seek(tag_offset)
                        head = fh.read(16384)
                except OSError:
                    return None
                search_start = 0
            else:
                search_start = tag_offset
        else:
            search_start = 0
    else:
        search_start = 0

    scan_end = min(len(head) - 4, search_start + 16384)
    for idx in range(search_start, scan_end + 1):
        if head[idx] != 0xFF or (head[idx + 1] & 0xE0) != 0xE0:
            continue
        b1, b2, b3 = head[idx + 1], head[idx + 2], head[idx + 3]
        ver = (b1 >> 3) & 0x03
        layer = (b1 >> 1) & 0x03
        bitrate_idx = (b2 >> 4) & 0x0F
        sr_idx = (b2 >> 2) & 0x03
        if ver == 1 or layer != 1 or bitrate_idx in (0, 15) or sr_idx == 3:
            continue

        sample_rate = _MP3_SAMPLE_RATES[ver][sr_idx]
        bitrate_kbps = _MP3_BITRATES_V1_L3[bitrate_idx] if ver == 3 else _MP3_BITRATES_V2_L3[bitrate_idx]
        if bitrate_kbps <= 0 or sample_rate <= 0:
            continue

        samples_per_frame = 1152 if ver == 3 else 576
        channel_mode = (b3 >> 6) & 0x03
        is_mono = channel_mode == 3
        side_info_len = (17 if is_mono else 32) if ver == 3 else (9 if is_mono else 17)
        xing_pos = idx + 4 + side_info_len
        if xing_pos + 12 <= len(head) and head[xing_pos : xing_pos + 4] in (b"Xing", b"Info"):
            flags = int.from_bytes(head[xing_pos + 4 : xing_pos + 8], "big")
            if flags & 0x01:
                frames = int.from_bytes(head[xing_pos + 8 : xing_pos + 12], "big")
                if frames > 0:
                    return round((frames * samples_per_frame) / float(sample_rate), 2)

        vbri_pos = idx + 36
        if vbri_pos + 18 <= len(head) and head[vbri_pos : vbri_pos + 4] == b"VBRI":
            frames = int.from_bytes(head[vbri_pos + 14 : vbri_pos + 18], "big")
            if frames > 0:
                return round((frames * samples_per_frame) / float(sample_rate), 2)

        audio_bytes = max(0, file_size - tag_offset)
        if audio_bytes > 0:
            return round((audio_bytes * 8.0) / (bitrate_kbps * 1000.0), 2)

    return None


def _probe_audio_duration_sec(file_path: Path) -> float | None:
    """Measure audio file duration in seconds for supported local formats (WAV, MP3)."""
    if not file_path.is_file():
        return None
    suffix = file_path.suffix.lower()
    if suffix == ".mp3":
        return _probe_mp3_duration_sec(file_path)
    if suffix != ".wav":
        return None
    try:
        with wave.open(str(file_path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate > 0 and frames > 0:
                return round(frames / float(rate), 2)
    except Exception:
        return None
    return None


def _parse_audio_filename_metadata(folder: str, stem: str) -> tuple[str, str, str]:
    """Infer artist, album, and song title from a folder name and track stem."""
    guessed_artist = ""
    guessed_album = ""
    clean_folder = folder.strip()
    if clean_folder and clean_folder != ".":
        leaf_folder = clean_folder.split("/")[-1].strip()
        if " - " in leaf_folder:
            artist_part, album_part = leaf_folder.split(" - ", 1)
            guessed_artist = artist_part.strip()
            guessed_album = album_part.strip()

    clean_stem = re.sub(r"^\d+\s*[-._]+\s*", "", stem.strip())
    split_match = re.split(r"\s+[-–—]\s+", clean_stem, maxsplit=1)
    if len(split_match) == 2 and split_match[0].strip() and split_match[1].strip():
        guessed_artist = split_match[0].strip()
        clean_stem = split_match[1].strip()
    elif guessed_artist and clean_stem.lower().startswith(f"{guessed_artist.lower()} - "):
        clean_stem = clean_stem[len(guessed_artist) + 3 :].strip()

    if clean_stem.endswith("_"):
        clean_stem = re.sub(r"_+$", "?", clean_stem)
    if " " not in clean_stem and "_" in clean_stem:
        clean_stem = clean_stem.replace("_", " ")
    guessed_title = re.sub(r"\s{2,}", " ", clean_stem).strip() or stem.strip()
    return guessed_artist, guessed_album, guessed_title


class GameEngine:
    """In-memory game engine with RLock thread safety, atomic JSON persistence, and SSE pub-sub."""

    def __init__(self, board_path: Path, state_path: Path, media_dir: Path | None = None) -> None:
        """Initialize the game engine, load the board, and restore saved state if present."""
        self._board_path = Path(board_path)
        self._boards_dir = self._board_path.parent / "boards"
        self._state_path = Path(state_path)
        self._media_dir = Path(media_dir).resolve() if media_dir is not None else Path(__file__).resolve().parent
        (self._media_dir / "music").mkdir(parents=True, exist_ok=True)
        self._board_path.parent.mkdir(parents=True, exist_ok=True)

        self._lock = threading.RLock()
        self._duration_cache: dict[str, tuple[int, float | None]] = {}
        self._subscribers: dict[str, set[queue.Queue[str]]] = {
            "public": set(),
            "host": set(),
        }

        if not self._board_path.exists():
            self._auto_create_board_file()

        self._board: dict[str, Any] = load_board(self._board_path)
        self._clue_index: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
        self._rebuild_clue_index()

        self._version: int = 1
        self._updated_at: float = time.time()
        self._phase: str = "lobby"
        self._tv_audio_ready: bool = False
        self._settings: dict[str, Any] = {
            "negative_penalty": True,
            "answer_timer_sec": 10,
        }
        self._teams: list[dict[str, Any]] = []
        self._board_control_team_id: str | None = None
        self._played_clue_ids: list[str] = []
        self._active_clue: dict[str, Any] | None = None
        self._audio_state: dict[str, Any] = {
            "command_id": 0,
            "action": "stop",
            "clue_id": None,
            "status": "stopped",
            "volume": 0.8,
            "seek_sec": 0.0,
            "position_sec": 0.0,
            "started_at": None,
            "duration_sec": None,
            "audio": None,
        }
        self._sfx_counter: int = 0
        self._sfx_event: dict[str, Any] | None = None
        self._event_counter: int = 0
        self._events: list[dict[str, Any]] = []

        with self._lock:
            self._load_locked()

    def _rebuild_clue_index(self) -> None:
        """Build a fast lookup map of clue_id -> (category, clue)."""
        index: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
        for category in self._board["categories"]:
            for clue in category["clues"]:
                index[clue["id"]] = (category, clue)
        self._clue_index = index

    # ------------------------------------------------------------------
    # SSE pub-sub
    # ------------------------------------------------------------------

    def subscribe(self, view: str = "public") -> queue.Queue[str]:
        """Subscribe a client queue to serialized state updates for the given view."""
        norm_view = "host" if view == "host" else "public"
        q: queue.Queue[str] = queue.Queue(maxsize=32)
        with self._lock:
            self._subscribers[norm_view].add(q)
        return q

    def unsubscribe(self, view: str, q: queue.Queue[str]) -> None:
        """Remove a client queue from the given view's subscribers."""
        norm_view = "host" if view == "host" else "public"
        with self._lock:
            self._subscribers[norm_view].discard(q)

    def _broadcast(self) -> None:
        """Serialize public/host state once per active view and push to subscribers."""
        with self._lock:
            for view in ("public", "host"):
                subscribers = list(self._subscribers[view])
                if not subscribers:
                    continue
                payload = json.dumps(self.get_state(view=view), ensure_ascii=False)
                for q in subscribers:
                    try:
                        q.put_nowait(payload)
                    except queue.Full:
                        try:
                            q.get_nowait()
                        except queue.Empty:
                            pass
                        try:
                            q.put_nowait(payload)
                        except queue.Full:
                            pass

    # ------------------------------------------------------------------
    # Disk persistence
    # ------------------------------------------------------------------

    def _save_locked(self) -> None:
        """Atomically persist current game state to state_path."""
        self._state_path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = self._state_path.with_suffix(".tmp")
        snapshot = {
            "version": self._version,
            "updated_at": self._updated_at,
            "phase": self._phase,
            "tv_audio_ready": self._tv_audio_ready,
            "settings": copy.deepcopy(self._settings),
            "teams": copy.deepcopy(self._teams),
            "board_control_team_id": self._board_control_team_id,
            "played_clue_ids": list(self._played_clue_ids),
            "active_clue": copy.deepcopy(self._active_clue),
            "audio_state": copy.deepcopy(self._audio_state),
            "sfx_counter": self._sfx_counter,
            "event_counter": self._event_counter,
            "events": copy.deepcopy(self._events),
        }
        with temp_path.open("w", encoding="utf-8") as handle:
            json.dump(snapshot, handle, ensure_ascii=False, indent=2)
            handle.flush()
        os.replace(temp_path, self._state_path)

    def _load_locked(self) -> None:
        """Restore persisted state from disk if present and valid."""
        if not self._state_path.exists():
            return
        try:
            raw_text = self._state_path.read_text(encoding="utf-8")
            data = json.loads(raw_text)
        except (OSError, json.JSONDecodeError):
            return
        if not isinstance(data, dict):
            return

        version = data.get("version")
        if isinstance(version, int) and not isinstance(version, bool) and version >= 1:
            self._version = version

        updated_at = data.get("updated_at")
        if isinstance(updated_at, (int, float)) and not isinstance(updated_at, bool):
            self._updated_at = float(updated_at)

        phase = data.get("phase")
        if phase in VALID_PHASES:
            self._phase = phase

        if isinstance(data.get("tv_audio_ready"), bool):
            self._tv_audio_ready = data["tv_audio_ready"]

        raw_settings = data.get("settings")
        if isinstance(raw_settings, dict):
            if isinstance(raw_settings.get("negative_penalty"), bool):
                self._settings["negative_penalty"] = raw_settings["negative_penalty"]
            timer_val = raw_settings.get("answer_timer_sec")
            if isinstance(timer_val, int) and not isinstance(timer_val, bool):
                self._settings["answer_timer_sec"] = max(3, min(60, timer_val))

        raw_teams = data.get("teams")
        restored_teams: list[dict[str, Any]] = []
        seen_team_ids: set[str] = set()
        if isinstance(raw_teams, list):
            for idx, item in enumerate(raw_teams):
                if not isinstance(item, dict):
                    continue
                tid = item.get("id")
                name = item.get("name")
                if not isinstance(tid, str) or not tid or tid in seen_team_ids:
                    continue
                if not isinstance(name, str) or not name.strip():
                    continue
                color = item.get("color")
                if not isinstance(color, str) or not HEX_COLOR_RE.match(color):
                    color = TEAM_COLORS[idx % len(TEAM_COLORS)]
                score = item.get("score", 0)
                if isinstance(score, bool) or not isinstance(score, int):
                    score = 0
                created_at = item.get("created_at")
                if isinstance(created_at, bool) or not isinstance(created_at, (int, float)):
                    created_at = time.time() + idx * 0.001
                seen_team_ids.add(tid)
                restored_teams.append(
                    {
                        "id": tid,
                        "name": name.strip()[:32],
                        "color": color.upper(),
                        "score": score,
                        "created_at": float(created_at),
                    }
                )
        self._teams = restored_teams

        ctrl_id = data.get("board_control_team_id")
        if isinstance(ctrl_id, str) and ctrl_id in seen_team_ids:
            self._board_control_team_id = ctrl_id
        else:
            self._board_control_team_id = self._teams[0]["id"] if self._teams else None

        raw_played = data.get("played_clue_ids")
        played: list[str] = []
        seen_played: set[str] = set()
        if isinstance(raw_played, list):
            for cid in raw_played:
                if isinstance(cid, str) and cid in self._clue_index and cid not in seen_played:
                    seen_played.add(cid)
                    played.append(cid)
        self._played_clue_ids = played

        sfx_counter = data.get("sfx_counter")
        if isinstance(sfx_counter, int) and not isinstance(sfx_counter, bool) and sfx_counter >= 0:
            self._sfx_counter = sfx_counter

        raw_events = data.get("events")
        restored_events: list[dict[str, Any]] = []
        if isinstance(raw_events, list):
            for evt in raw_events[:MAX_EVENTS]:
                if isinstance(evt, dict) and {"id", "time", "type", "message", "tag"} <= evt.keys():
                    restored_events.append(
                        {
                            "id": evt["id"],
                            "time": evt["time"],
                            "type": str(evt["type"]),
                            "message": str(evt["message"]),
                            "tag": str(evt["tag"]),
                        }
                    )
        self._events = restored_events
        event_counter = data.get("event_counter")
        if isinstance(event_counter, int) and not isinstance(event_counter, bool) and event_counter >= 0:
            self._event_counter = event_counter
        else:
            numeric_ids = [e["id"] for e in self._events if isinstance(e.get("id"), int)]
            self._event_counter = max(numeric_ids, default=len(self._events))

        raw_audio_state = data.get("audio_state")
        if isinstance(raw_audio_state, dict):
            cmd_id = raw_audio_state.get("command_id")
            if isinstance(cmd_id, int) and not isinstance(cmd_id, bool) and cmd_id >= 0:
                self._audio_state["command_id"] = cmd_id
            vol = raw_audio_state.get("volume")
            if isinstance(vol, (int, float)) and not isinstance(vol, bool):
                self._audio_state["volume"] = max(0.0, min(1.0, float(vol)))

        raw_active = data.get("active_clue")
        if self._phase == "clue":
            if isinstance(raw_active, dict) and isinstance(raw_active.get("clue_id"), str):
                cid = raw_active["clue_id"]
                if cid in self._clue_index:
                    self._active_clue = self._restore_active_clue_locked(raw_active, cid, seen_team_ids)
                else:
                    self._phase = "board"
                    self._active_clue = None
            else:
                self._phase = "board"
                self._active_clue = None
        else:
            self._active_clue = None

    def _restore_active_clue_locked(
        self, raw_active: dict[str, Any], clue_id: str, valid_team_ids: set[str]
    ) -> dict[str, Any]:
        """Rebuild a safe active_clue dictionary using current board metadata."""
        category, clue = self._clue_index[clue_id]
        is_dd = bool(clue.get("daily_double"))
        max_val = int(self._board["max_clue_value"])

        dd_team_id = raw_active.get("daily_double_team_id")
        if not isinstance(dd_team_id, str) or dd_team_id not in valid_team_ids:
            dd_team_id = self._board_control_team_id if is_dd else None
        dd_team = self._find_team_locked(dd_team_id) if dd_team_id else None
        ctrl_score = dd_team["score"] if dd_team else 0
        wager_max = max(ctrl_score, max_val)
        wager_min = min(100, wager_max)

        wager = raw_active.get("wager")
        if isinstance(wager, bool) or not isinstance(wager, int):
            wager = None

        status = raw_active.get("status")
        valid_statuses = ("daily_double_wager", "ready", "playing", "buzzed", "awaiting_resume", "revealed")
        if status not in valid_statuses:
            status = "daily_double_wager" if is_dd and wager is None else "ready"

        buzzed_team_id = raw_active.get("buzzed_team_id")
        buzzed_team = self._find_team_locked(buzzed_team_id) if isinstance(buzzed_team_id, str) else None
        if not buzzed_team:
            buzzed_team_id = None
            buzzed_team_name = None
            buzzed_team_color = None
            buzzed_at = None
            answer_deadline = None
            if status == "buzzed":
                status = "ready"
        else:
            buzzed_team_name = buzzed_team["name"]
            buzzed_team_color = buzzed_team["color"]
            raw_bt = raw_active.get("buzzed_at")
            buzzed_at = float(raw_bt) if isinstance(raw_bt, (int, float)) and not isinstance(raw_bt, bool) else None
            raw_dl = raw_active.get("answer_deadline")
            answer_deadline = float(raw_dl) if isinstance(raw_dl, (int, float)) and not isinstance(raw_dl, bool) else None

        locked_out = [
            tid for tid in raw_active.get("locked_out_team_ids", [])
            if isinstance(tid, str) and tid in valid_team_ids
        ]

        half_awarded = bool(raw_active.get("half_awarded", False))
        half_team_id = raw_active.get("half_awarded_team_id")
        if not isinstance(half_team_id, str) or half_team_id not in valid_team_ids:
            half_team_id = None
        half_pts = raw_active.get("half_points_awarded", 0)
        if isinstance(half_pts, bool) or not isinstance(half_pts, int):
            half_pts = 0
        rem_pts = raw_active.get("remaining_points", wager if (is_dd and wager is not None) else clue["value"])
        if isinstance(rem_pts, bool) or not isinstance(rem_pts, int):
            rem_pts = wager if (is_dd and wager is not None) else clue["value"]

        last_judgment = raw_active.get("last_judgment")
        if not isinstance(last_judgment, dict):
            last_judgment = None

        return {
            "clue_id": clue["id"],
            "category_id": category["id"],
            "category_name": category["name"],
            "value": clue["value"],
            "artist": clue["artist"],
            "title": clue["title"],
            "year": clue["year"],
            "hint": clue["hint"],
            "is_daily_double": is_dd,
            "wager": wager,
            "wager_min": wager_min,
            "wager_max": wager_max,
            "daily_double_team_id": dd_team_id if is_dd else None,
            "status": status,
            "buzzers_open": bool(raw_active.get("buzzers_open", False)) and not is_dd and status not in ("buzzed", "revealed"),
            "buzzed_team_id": buzzed_team_id,
            "buzzed_team_name": buzzed_team_name,
            "buzzed_team_color": buzzed_team_color,
            "buzzed_at": buzzed_at,
            "answer_deadline": answer_deadline,
            "locked_out_team_ids": locked_out,
            "half_awarded": half_awarded,
            "half_awarded_team_id": half_team_id,
            "half_points_awarded": half_pts,
            "remaining_points": rem_pts,
            "last_judgment": copy.deepcopy(last_judgment),
            "audio": copy.deepcopy(clue["audio"]),
        }

    # ------------------------------------------------------------------
    # Internal helpers (must hold self._lock)
    # ------------------------------------------------------------------

    def _find_team_locked(self, team_id: str | None) -> dict[str, Any] | None:
        """Find a team dictionary by its ID."""
        if not team_id:
            return None
        for team in self._teams:
            if team["id"] == team_id:
                return team
        return None

    def _compute_ranks_locked(self) -> dict[str, int]:
        """Compute competition ranks (ties share rank) ordered by descending score."""
        ordered = sorted(self._teams, key=lambda t: (-t["score"], t["created_at"]))
        ranks: dict[str, int] = {}
        prev_score: int | None = None
        current_rank = 0
        for idx, team in enumerate(ordered, start=1):
            if prev_score is None or team["score"] != prev_score:
                current_rank = idx
                prev_score = team["score"]
            ranks[team["id"]] = current_rank
        return ranks

    def _team_view_locked(self, team: dict[str, Any], ranks: dict[str, int] | None = None) -> dict[str, Any]:
        """Return a serialized copy of a team including its current rank."""
        rank_map = ranks if ranks is not None else self._compute_ranks_locked()
        return {
            "id": team["id"],
            "name": team["name"],
            "color": team["color"],
            "score": team["score"],
            "rank": rank_map.get(team["id"], 1),
            "created_at": team["created_at"],
        }

    def _next_unused_color_locked(self) -> str:
        """Select the next unused color from TEAM_COLORS, wrapping cleanly if all are taken."""
        used = {team["color"].upper() for team in self._teams}
        for color in TEAM_COLORS:
            if color.upper() not in used:
                return color
        return TEAM_COLORS[len(self._teams) % len(TEAM_COLORS)]

    def _validate_team_name_locked(self, name: Any, exclude_team_id: str | None = None) -> str:
        """Validate and normalize a team name (1..32 chars, unique case-insensitively)."""
        if not isinstance(name, str):
            clean = ""
        else:
            clean = name.strip()
        if not clean:
            raise ValueError("Team name cannot be empty.")
        if len(clean) > 32:
            raise ValueError("Team name must be at most 32 characters.")
        lowered = clean.casefold()
        for existing in self._teams:
            if existing["id"] != exclude_team_id and existing["name"].casefold() == lowered:
                raise ValueError("A team with that name is already in the game.")
        return clean

    def _log_event_locked(self, event_type: str, message: str, tag: str = "info") -> None:
        """Prepend an event entry to the rolling 60-item event log."""
        self._event_counter += 1
        self._events.insert(
            0,
            {
                "id": self._event_counter,
                "time": time.time(),
                "type": event_type,
                "message": message,
                "tag": tag,
            },
        )
        del self._events[MAX_EVENTS:]

    def _emit_sfx_locked(self, sfx_type: str) -> None:
        """Emit a monotonically numbered SFX trigger for the TV display."""
        self._sfx_counter += 1
        self._sfx_event = {"id": self._sfx_counter, "type": sfx_type}

    @staticmethod
    def _resolve_audio_candidate(base_dir: Path, raw_src: str) -> Path:
        """Resolve a relative audio path against base_dir or base_dir/music safely.

        Falls back to searching subfolders under base_dir/music by filename if the
        exact stored path no longer exists (e.g. after a track is moved between
        category folders), provided the match is unique.
        """
        resolved_base = Path(base_dir).resolve()
        rel_path = raw_src.strip().lstrip("/")
        search_paths = [resolved_base / rel_path]
        if not rel_path.lower().startswith("music/"):
            search_paths.append(resolved_base / "music" / rel_path)

        for raw_candidate in search_paths:
            candidate = raw_candidate.resolve()
            if not candidate.is_relative_to(resolved_base):
                raise ValueError("Invalid audio path.")
            if candidate.suffix.lower() in ALLOWED_AUDIO_EXTENSIONS and candidate.is_file():
                return candidate

        target_name = Path(rel_path.replace("\\", "/")).name
        music_dir = (resolved_base / "music").resolve()
        if (
            target_name
            and target_name not in (".", "..")
            and Path(target_name).suffix.lower() in ALLOWED_AUDIO_EXTENSIONS
            and music_dir.is_relative_to(resolved_base)
            and music_dir.is_dir()
        ):
            target_cf = target_name.casefold()
            matches: list[Path] = []
            for current_root, dir_names, file_names in os.walk(music_dir):
                dir_names[:] = sorted(
                    d for d in dir_names
                    if not d.startswith(".") and d.lower() not in EXCLUDED_SCAN_DIRS
                )
                root_path = Path(current_root)
                for fname in sorted(file_names):
                    if fname.casefold() != target_cf:
                        continue
                    candidate = (root_path / fname).resolve()
                    if candidate.is_relative_to(music_dir) and candidate.is_file():
                        matches.append(candidate)

            if len(matches) == 1:
                return matches[0]
            if len(matches) > 1:
                exact = [m for m in matches if m.name == target_name]
                if len(exact) == 1:
                    return exact[0]

        raise FileNotFoundError("Audio file not found on disk.")

    def _get_cached_duration(self, file_path: Path) -> float | None:
        """Return cached WAV duration for file_path, refreshing when mtime changes."""
        try:
            mtime = file_path.stat().st_mtime_ns
        except OSError:
            return None
        key = str(file_path)
        cached = self._duration_cache.get(key)
        if cached is not None and cached[0] == mtime:
            return cached[1]
        dur = _probe_audio_duration_sec(file_path)
        self._duration_cache[key] = (mtime, dur)
        return dur

    def _resolve_clue_duration_locked(self, audio: dict[str, Any] | None) -> float | None:
        """Resolve clue playback duration in seconds using WAV headers or demo end_sec."""
        if not audio:
            return None
        if audio.get("type") == "demo" or not audio.get("src"):
            end_val = audio.get("end_sec")
            return float(end_val) if isinstance(end_val, (int, float)) and end_val > 0 else 30.0

        raw_src = str(audio.get("src") or "").strip()
        if not raw_src or raw_src.startswith(("http://", "https://")):
            return None

        for root in (self._media_dir, self._board_path.resolve().parent.parent):
            try:
                candidate = self._resolve_audio_candidate(root, raw_src)
            except (FileNotFoundError, ValueError):
                continue
            return self._get_cached_duration(candidate)
        return None

    def _current_audio_position_locked(self, now: float | None = None) -> float:
        """Compute current logical audio position in seconds."""
        pos = float(self._audio_state.get("position_sec") or 0.0)
        if self._audio_state.get("status") == "playing" and self._audio_state.get("started_at") is not None:
            ts = time.time() if now is None else now
            pos += max(0.0, ts - float(self._audio_state["started_at"]))
        dur = self._audio_state.get("duration_sec")
        if isinstance(dur, (int, float)) and dur > 0:
            pos = min(float(dur), pos)
        return round(max(0.0, pos), 3)

    def _stop_audio_locked(self) -> None:
        """Reset audio playback state to stopped and advance command_id."""
        self._audio_state["command_id"] += 1
        self._audio_state["action"] = "stop"
        self._audio_state["status"] = "stopped"
        self._audio_state["clue_id"] = None
        self._audio_state["audio"] = None
        self._audio_state["seek_sec"] = 0.0
        self._audio_state["position_sec"] = 0.0
        self._audio_state["started_at"] = None
        self._audio_state["duration_sec"] = None

    def _pause_audio_locked(self) -> None:
        """Pause audio playback at current logical position and advance command_id."""
        pos = self._current_audio_position_locked()
        self._audio_state["position_sec"] = pos
        self._audio_state["seek_sec"] = pos
        self._audio_state["started_at"] = None
        self._audio_state["command_id"] += 1
        self._audio_state["action"] = "pause"
        self._audio_state["status"] = "paused"

    def _mark_clue_played_locked(self, clue_id: str) -> None:
        """Record a clue ID as played if not already marked."""
        if clue_id not in self._played_clue_ids:
            self._played_clue_ids.append(clue_id)

    def _commit_locked(self) -> None:
        """Bump version/timestamp, persist atomically, and broadcast to SSE clients."""
        self._version += 1
        self._updated_at = time.time()
        self._save_locked()
        self._broadcast()

    def _recalc_dd_bounds_locked(self, active: dict[str, Any], team: dict[str, Any] | None) -> None:
        """Update Daily Double wager bounds based on the target team's score."""
        score = team["score"] if team else 0
        wager_max = max(score, int(self._board["max_clue_value"]))
        wager_min = 100 if wager_max >= 100 else min(100, wager_max)
        active["wager_max"] = wager_max
        active["wager_min"] = wager_min

    # ------------------------------------------------------------------
    # State projection
    # ------------------------------------------------------------------

    def _project_audio_locked(
        self,
        clue_id: str | None,
        audio: dict[str, Any] | None,
        is_host: bool,
    ) -> dict[str, Any] | None:
        """Return a safe audio projection, masking local file paths in public view."""
        if audio is None:
            return None
        projected = copy.deepcopy(audio)
        if not is_host and clue_id and projected.get("type") != "demo":
            raw_src = str(projected.get("src") or "").strip()
            if raw_src and not raw_src.startswith(("http://", "https://")):
                projected["src"] = f"/api/audio/{clue_id}"
        return projected

    def _project_active_clue_locked(self, is_host: bool) -> dict[str, Any] | None:
        """Project active_clue for public or host view, enforcing anti-spoiler rules."""
        ac = self._active_clue
        if ac is None:
            return None

        projected: dict[str, Any] = {
            "clue_id": ac["clue_id"],
            "category_id": ac["category_id"],
            "category_name": ac["category_name"],
            "value": ac["value"],
            "is_daily_double": ac["is_daily_double"],
            "wager": ac["wager"],
            "wager_min": ac["wager_min"],
            "wager_max": ac["wager_max"],
            "daily_double_team_id": ac["daily_double_team_id"],
            "status": ac["status"],
            "buzzers_open": ac["buzzers_open"],
            "buzzed_team_id": ac["buzzed_team_id"],
            "buzzed_team_name": ac["buzzed_team_name"],
            "buzzed_team_color": ac["buzzed_team_color"],
            "buzzed_at": ac["buzzed_at"],
            "answer_deadline": ac["answer_deadline"],
            "locked_out_team_ids": list(ac["locked_out_team_ids"]),
            "half_awarded": ac["half_awarded"],
            "half_awarded_team_id": ac["half_awarded_team_id"],
            "half_points_awarded": ac["half_points_awarded"],
            "remaining_points": ac["remaining_points"],
            "last_judgment": copy.deepcopy(ac["last_judgment"]),
            "audio": self._project_audio_locked(ac["clue_id"], ac["audio"], is_host),
        }

        reveal_payload = {
            "artist": ac["artist"],
            "title": ac["title"],
            "year": ac["year"],
            "hint": ac["hint"],
        }

        if is_host:
            projected["artist"] = ac["artist"]
            projected["title"] = ac["title"]
            projected["year"] = ac["year"]
            projected["hint"] = ac["hint"]
            if ac["status"] == "revealed":
                projected["reveal"] = reveal_payload
        else:
            # CRITICAL ANTI-SPOILER: never expose song metadata in public view until revealed.
            if ac["status"] == "revealed":
                projected["reveal"] = reveal_payload

        return projected

    def get_state(self, view: str = "public") -> dict[str, Any]:
        """Return a thread-safe state snapshot projected for 'public' or 'host' view."""
        is_host = view == "host"
        with self._lock:
            ranks = self._compute_ranks_locked()
            ordered_teams = sorted(self._teams, key=lambda t: (-t["score"], t["created_at"]))
            teams_out = [self._team_view_locked(team, ranks) for team in ordered_teams]

            played_set = set(self._played_clue_ids)
            categories_out: list[dict[str, Any]] = []
            for cat in self._board["categories"]:
                clues_out: list[dict[str, Any]] = []
                for clue in cat["clues"]:
                    if is_host:
                        clues_out.append(
                            {
                                "id": clue["id"],
                                "value": clue["value"],
                                "played": clue["id"] in played_set,
                                "artist": clue["artist"],
                                "title": clue["title"],
                                "year": clue["year"],
                                "hint": clue["hint"],
                                "daily_double": clue["daily_double"],
                                "audio": copy.deepcopy(clue["audio"]),
                            }
                        )
                    else:
                        # CRITICAL ANTI-SPOILER: public board clues must only expose id, value, played.
                        clues_out.append(
                            {
                                "id": clue["id"],
                                "value": clue["value"],
                                "played": clue["id"] in played_set,
                            }
                        )
                categories_out.append(
                    {
                        "id": cat["id"],
                        "name": cat["name"],
                        "clues": clues_out,
                    }
                )

            audio_state_out = copy.deepcopy(self._audio_state)
            audio_state_out["audio"] = self._project_audio_locked(
                self._audio_state.get("clue_id"),
                self._audio_state.get("audio"),
                is_host,
            )

            return {
                "version": self._version,
                "updated_at": self._updated_at,
                "server_now": time.time(),
                "phase": self._phase,
                "board_title": self._board["title"],
                "board_subtitle": self._board["subtitle"],
                "max_clue_value": self._board["max_clue_value"],
                "tv_audio_ready": self._tv_audio_ready,
                "settings": copy.deepcopy(self._settings),
                "team_colors": list(TEAM_COLORS),
                "teams": teams_out,
                "board_control_team_id": self._board_control_team_id,
                "played_clue_ids": list(self._played_clue_ids),
                "categories": categories_out,
                "active_clue": self._project_active_clue_locked(is_host),
                "audio_state": audio_state_out,
                "sfx_event": copy.deepcopy(self._sfx_event),
                "events": copy.deepcopy(self._events),
            }

    def resolve_clue_audio_path(
        self,
        clue_id: str,
        base_dir: Path,
        allow_unplayed: bool = False,
    ) -> Path:
        """Resolve and authorize a local audio file path for a clue without leaking filenames."""
        with self._lock:
            if clue_id not in self._clue_index:
                raise FileNotFoundError("Clue not found.")
            is_active = self._active_clue is not None and self._active_clue["clue_id"] == clue_id
            is_played = clue_id in self._played_clue_ids
            if not allow_unplayed and not is_active and not is_played:
                raise PermissionError("Audio file is not available yet.")

            _, clue = self._clue_index[clue_id]
            audio = clue.get("audio") or {}
            raw_src = str(audio.get("src") or "").strip()
            if audio.get("type") == "demo" or not raw_src:
                raise FileNotFoundError("This clue does not have an audio file.")

        return self._resolve_audio_candidate(base_dir, raw_src)

    def resolve_preview_audio_path(self, rel_src: str, base_dir: Path) -> Path:
        """Resolve an arbitrary local audio file path safely for host editor preview."""
        if not isinstance(rel_src, str) or not rel_src.strip():
            raise FileNotFoundError("Audio file path is missing.")
        return self._resolve_audio_candidate(base_dir, rel_src)

    def scan_audio_files(self, base_dir: Path) -> list[dict[str, Any]]:
        """Recursively scan base_dir for supported local audio files and extract metadata guesses."""
        resolved_base = Path(base_dir).resolve()
        results: list[dict[str, Any]] = []

        for current_root, dir_names, file_names in os.walk(resolved_base):
            dir_names[:] = sorted(
                d for d in dir_names
                if not d.startswith(".") and d.lower() not in EXCLUDED_SCAN_DIRS
            )
            root_path = Path(current_root)
            for fname in sorted(file_names):
                file_path = root_path / fname
                if file_path.suffix.lower() not in ALLOWED_AUDIO_EXTENSIONS:
                    continue
                rel_path = file_path.relative_to(resolved_base).as_posix()
                rel_parent = file_path.parent.relative_to(resolved_base).as_posix()
                folder_label = "" if rel_parent == "." else rel_parent
                guessed_artist, guessed_album, guessed_title = _parse_audio_filename_metadata(
                    folder_label,
                    file_path.stem,
                )
                dur = self._get_cached_duration(file_path)
                results.append(
                    {
                        "path": rel_path,
                        "folder": folder_label or "Root",
                        "filename": file_path.name,
                        "guessed_artist": guessed_artist,
                        "guessed_album": guessed_album,
                        "guessed_title": guessed_title,
                        "duration_sec": dur,
                    }
                )

        results.sort(key=lambda item: (item["folder"].casefold(), item["filename"].casefold()))
        return results

    def _auto_create_board_file(self) -> None:
        """Create an initial board.json automatically from music/ files or the built-in starter."""
        scanned = self.scan_audio_files(self._media_dir)
        generated = serialize_board_for_disk(build_board_from_scanned_files(scanned))
        self._board_path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = self._board_path.with_suffix(".tmp")
        with temp_path.open("w", encoding="utf-8") as handle:
            json.dump(generated, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
        os.replace(temp_path, self._board_path)

    def generate_board_draft(
        self,
        base_dir: Path,
        scanned_files: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Ensure music/ exists and generate a board draft from local tracks or demo starter."""
        resolved_base = Path(base_dir).resolve()
        (resolved_base / "music").mkdir(parents=True, exist_ok=True)
        scanned = scanned_files if scanned_files is not None else self.scan_audio_files(resolved_base)
        return copy.deepcopy(serialize_board_for_disk(build_board_from_scanned_files(scanned)))

    def get_board_config(self) -> dict[str, Any]:
        """Return a deep copy of the editable board configuration."""
        with self._lock:
            return copy.deepcopy(serialize_board_for_disk(self._board))

    def save_board_config(self, raw_board: Any) -> dict[str, Any]:
        """Validate, atomically save to board.json, and live-reload the board."""
        normalized = validate_board_data(raw_board)
        disk_payload = serialize_board_for_disk(normalized)

        with self._lock:
            self._board_path.parent.mkdir(parents=True, exist_ok=True)
            temp_path = self._board_path.with_suffix(".tmp")
            with temp_path.open("w", encoding="utf-8") as handle:
                json.dump(disk_payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
            os.replace(temp_path, self._board_path)

            self._board = normalized
            self._reconcile_board_locked("BOARD_SAVED", "Game board saved and updated.")
            return copy.deepcopy(disk_payload)

    @staticmethod
    def _slugify_board_id(raw: str) -> str:
        """Convert an arbitrary board save name into a safe filesystem slug."""
        cleaned = re.sub(r"[^a-z0-9_-]+", "_", raw.casefold()).strip("_-")
        return cleaned[:64] or "board"

    def _resolve_saved_board_path(self, board_id: str) -> tuple[str, Path]:
        """Validate a saved board ID and resolve its JSON path safely under self._boards_dir."""
        if not isinstance(board_id, str):
            raise ValueError("Invalid saved board ID.")
        clean_id = board_id.strip()
        if not clean_id or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", clean_id):
            raise ValueError("Invalid saved board ID.")
        boards_root = self._boards_dir.resolve()
        candidate = (boards_root / f"{clean_id}.json").resolve()
        if not candidate.is_relative_to(boards_root):
            raise ValueError("Invalid saved board path.")
        return clean_id, candidate

    @staticmethod
    def _read_saved_board_file(path: Path) -> dict[str, Any]:
        """Read and validate a saved board file (wrapped or plain board JSON)."""
        raw_text = path.read_text(encoding="utf-8")
        data = json.loads(raw_text)
        if not isinstance(data, dict):
            raise ValueError("Invalid saved board format.")

        if "board" in data and isinstance(data["board"], dict):
            board_obj = validate_board_data(data["board"])
            name = str(data.get("name") or board_obj["title"] or path.stem).strip() or path.stem
            raw_saved_at = data.get("saved_at")
            saved_at = float(raw_saved_at) if isinstance(raw_saved_at, (int, float)) else path.stat().st_mtime
            board_id = str(data.get("id") or path.stem).strip() or path.stem
        else:
            board_obj = validate_board_data(data)
            name = str(board_obj["title"] or path.stem).strip() or path.stem
            saved_at = path.stat().st_mtime
            board_id = path.stem

        return {
            "id": board_id,
            "name": name,
            "saved_at": saved_at,
            "board": board_obj,
        }

    @staticmethod
    def _saved_board_meta(record: dict[str, Any]) -> dict[str, Any]:
        """Build a lightweight summary dict for a saved board record."""
        board = record["board"]
        categories = board.get("categories") or []
        clue_count = sum(len(cat.get("clues") or []) for cat in categories)
        return {
            "id": record["id"],
            "name": record["name"],
            "title": board.get("title", "JEOPARTY"),
            "subtitle": board.get("subtitle", ""),
            "category_count": len(categories),
            "clue_count": clue_count,
            "saved_at": record["saved_at"],
        }

    def list_saved_boards(self) -> list[dict[str, Any]]:
        """List all valid saved boards in self._boards_dir, newest first."""
        with self._lock:
            if not self._boards_dir.is_dir():
                return []
            items: list[dict[str, Any]] = []
            for path in sorted(self._boards_dir.glob("*.json")):
                if not path.is_file():
                    continue
                try:
                    record = self._read_saved_board_file(path)
                except (OSError, ValueError, json.JSONDecodeError):
                    continue
                record["id"] = path.stem
                items.append(self._saved_board_meta(record))
            items.sort(key=lambda item: float(item.get("saved_at") or 0.0), reverse=True)
            return items

    def save_named_board(
        self,
        name: str,
        raw_board: Any | None = None,
        board_id: str | None = None,
    ) -> dict[str, Any]:
        """Validate and atomically save a named board preset into self._boards_dir."""
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Please enter a name for the saved board.")
        clean_name = name.strip()[:64]

        with self._lock:
            if raw_board is not None:
                normalized = validate_board_data(raw_board)
            else:
                normalized = validate_board_data(serialize_board_for_disk(self._board))

            self._boards_dir.mkdir(parents=True, exist_ok=True)

            if board_id is not None and str(board_id).strip():
                resolved_id, target_path = self._resolve_saved_board_path(str(board_id))
            else:
                base_id = self._slugify_board_id(clean_name)
                resolved_id = base_id
                suffix = 2
                while True:
                    candidate_id, candidate_path = self._resolve_saved_board_path(resolved_id)
                    if not candidate_path.exists():
                        resolved_id, target_path = candidate_id, candidate_path
                        break
                    try:
                        existing = self._read_saved_board_file(candidate_path)
                        if existing["name"].casefold() == clean_name.casefold():
                            resolved_id, target_path = candidate_id, candidate_path
                            break
                    except (OSError, ValueError, json.JSONDecodeError):
                        pass
                    resolved_id = f"{base_id[:58]}_{suffix}"
                    suffix += 1

            saved_at = time.time()
            disk_board = serialize_board_for_disk(normalized)
            payload = {
                "id": resolved_id,
                "name": clean_name,
                "saved_at": saved_at,
                "board": disk_board,
            }

            temp_path = target_path.with_suffix(".tmp")
            with temp_path.open("w", encoding="utf-8") as handle:
                json.dump(payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
            os.replace(temp_path, target_path)

            self._log_event_locked("BOARD_ARCHIVED", f"Saved board '{clean_name}' to library.", "info")
            self._commit_locked()
            return self._saved_board_meta(
                {
                    "id": resolved_id,
                    "name": clean_name,
                    "saved_at": saved_at,
                    "board": normalized,
                }
            )

    def get_saved_board(self, board_id: str) -> dict[str, Any]:
        """Return a saved board's metadata and editable board configuration."""
        with self._lock:
            resolved_id, path = self._resolve_saved_board_path(board_id)
            if not path.is_file():
                raise FileNotFoundError("Saved board not found.")
            record = self._read_saved_board_file(path)
            return {
                "id": resolved_id,
                "name": record["name"],
                "saved_at": record["saved_at"],
                "board": copy.deepcopy(serialize_board_for_disk(record["board"])),
            }

    def load_saved_board(self, board_id: str) -> dict[str, Any]:
        """Activate a saved board by writing it to board.json and live-reloading."""
        with self._lock:
            resolved_id, path = self._resolve_saved_board_path(board_id)
            if not path.is_file():
                raise FileNotFoundError("Saved board not found.")
            record = self._read_saved_board_file(path)
            normalized = record["board"]
            disk_payload = serialize_board_for_disk(normalized)

            self._board_path.parent.mkdir(parents=True, exist_ok=True)
            temp_path = self._board_path.with_suffix(".tmp")
            with temp_path.open("w", encoding="utf-8") as handle:
                json.dump(disk_payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
            os.replace(temp_path, self._board_path)

            self._board = normalized
            self._reconcile_board_locked(
                "BOARD_SWITCHED",
                f"Loaded saved board '{record['name']}' as active board.",
            )
            return {
                "id": resolved_id,
                "name": record["name"],
                "saved_at": record["saved_at"],
                "board": copy.deepcopy(disk_payload),
            }

    def delete_saved_board(self, board_id: str) -> None:
        """Delete a saved board from self._boards_dir."""
        with self._lock:
            _, path = self._resolve_saved_board_path(board_id)
            if not path.is_file():
                raise FileNotFoundError("Saved board not found.")
            try:
                record = self._read_saved_board_file(path)
                label = record["name"]
            except (OSError, ValueError, json.JSONDecodeError):
                label = path.stem
            path.unlink()
            self._log_event_locked("BOARD_DELETED", f"Deleted saved board '{label}'.", "info")
            self._commit_locked()

    @staticmethod
    def _slugify_board_id(raw: str) -> str:
        """Convert an arbitrary board save name into a safe filesystem slug."""
        cleaned = re.sub(r"[^a-z0-9_-]+", "_", raw.casefold()).strip("_-")
        return cleaned[:64] or "board"

    def _resolve_saved_board_path(self, board_id: str) -> tuple[str, Path]:
        """Validate a saved board ID and resolve its JSON path safely under self._boards_dir."""
        if not isinstance(board_id, str):
            raise ValueError("Invalid saved board ID.")
        clean_id = board_id.strip()
        if not clean_id or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", clean_id):
            raise ValueError("Invalid saved board ID.")
        boards_root = self._boards_dir.resolve()
        candidate = (boards_root / f"{clean_id}.json").resolve()
        if not candidate.is_relative_to(boards_root):
            raise ValueError("Invalid saved board path.")
        return clean_id, candidate

    @staticmethod
    def _read_saved_board_file(path: Path) -> dict[str, Any]:
        """Read and validate a saved board file (wrapped or plain board JSON)."""
        raw_text = path.read_text(encoding="utf-8")
        data = json.loads(raw_text)
        if not isinstance(data, dict):
            raise ValueError("Invalid saved board format.")

        if "board" in data and isinstance(data["board"], dict):
            board_obj = validate_board_data(data["board"])
            name = str(data.get("name") or board_obj["title"] or path.stem).strip() or path.stem
            raw_saved_at = data.get("saved_at")
            saved_at = float(raw_saved_at) if isinstance(raw_saved_at, (int, float)) else path.stat().st_mtime
            board_id = str(data.get("id") or path.stem).strip() or path.stem
        else:
            board_obj = validate_board_data(data)
            name = str(board_obj["title"] or path.stem).strip() or path.stem
            saved_at = path.stat().st_mtime
            board_id = path.stem

        return {
            "id": board_id,
            "name": name,
            "saved_at": saved_at,
            "board": board_obj,
        }

    @staticmethod
    def _saved_board_meta(record: dict[str, Any]) -> dict[str, Any]:
        """Build a lightweight summary dict for a saved board record."""
        board = record["board"]
        categories = board.get("categories") or []
        clue_count = sum(len(cat.get("clues") or []) for cat in categories)
        return {
            "id": record["id"],
            "name": record["name"],
            "title": board.get("title", "JEOPARTY"),
            "subtitle": board.get("subtitle", ""),
            "category_count": len(categories),
            "clue_count": clue_count,
            "saved_at": record["saved_at"],
        }

    def list_saved_boards(self) -> list[dict[str, Any]]:
        """List all valid saved boards in self._boards_dir, newest first."""
        with self._lock:
            if not self._boards_dir.is_dir():
                return []
            items: list[dict[str, Any]] = []
            for path in sorted(self._boards_dir.glob("*.json")):
                if not path.is_file():
                    continue
                try:
                    record = self._read_saved_board_file(path)
                except (OSError, ValueError, json.JSONDecodeError):
                    continue
                record["id"] = path.stem
                items.append(self._saved_board_meta(record))
            items.sort(key=lambda item: float(item.get("saved_at") or 0.0), reverse=True)
            return items

    def save_named_board(
        self,
        name: str,
        raw_board: Any | None = None,
        board_id: str | None = None,
    ) -> dict[str, Any]:
        """Validate and atomically save a named board preset into self._boards_dir."""
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Please enter a name for the saved board.")
        clean_name = name.strip()[:64]

        with self._lock:
            if raw_board is not None:
                normalized = validate_board_data(raw_board)
            else:
                normalized = validate_board_data(serialize_board_for_disk(self._board))

            self._boards_dir.mkdir(parents=True, exist_ok=True)

            if board_id is not None and str(board_id).strip():
                resolved_id, target_path = self._resolve_saved_board_path(str(board_id))
            else:
                base_id = self._slugify_board_id(clean_name)
                resolved_id = base_id
                suffix = 2
                while True:
                    candidate_id, candidate_path = self._resolve_saved_board_path(resolved_id)
                    if not candidate_path.exists():
                        resolved_id, target_path = candidate_id, candidate_path
                        break
                    try:
                        existing = self._read_saved_board_file(candidate_path)
                        if existing["name"].casefold() == clean_name.casefold():
                            resolved_id, target_path = candidate_id, candidate_path
                            break
                    except (OSError, ValueError, json.JSONDecodeError):
                        pass
                    resolved_id = f"{base_id[:58]}_{suffix}"
                    suffix += 1

            saved_at = time.time()
            disk_board = serialize_board_for_disk(normalized)
            payload = {
                "id": resolved_id,
                "name": clean_name,
                "saved_at": saved_at,
                "board": disk_board,
            }

            temp_path = target_path.with_suffix(".tmp")
            with temp_path.open("w", encoding="utf-8") as handle:
                json.dump(payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
            os.replace(temp_path, target_path)

            self._log_event_locked("BOARD_ARCHIVED", f"Saved board '{clean_name}' to library.", "info")
            self._commit_locked()
            return self._saved_board_meta(
                {
                    "id": resolved_id,
                    "name": clean_name,
                    "saved_at": saved_at,
                    "board": normalized,
                }
            )

    def get_saved_board(self, board_id: str) -> dict[str, Any]:
        """Return a saved board's metadata and editable board configuration."""
        with self._lock:
            resolved_id, path = self._resolve_saved_board_path(board_id)
            if not path.is_file():
                raise FileNotFoundError("Saved board not found.")
            record = self._read_saved_board_file(path)
            return {
                "id": resolved_id,
                "name": record["name"],
                "saved_at": record["saved_at"],
                "board": copy.deepcopy(serialize_board_for_disk(record["board"])),
            }

    def load_saved_board(self, board_id: str) -> dict[str, Any]:
        """Activate a saved board by writing it to board.json and live-reloading."""
        with self._lock:
            resolved_id, path = self._resolve_saved_board_path(board_id)
            if not path.is_file():
                raise FileNotFoundError("Saved board not found.")
            record = self._read_saved_board_file(path)
            normalized = record["board"]
            disk_payload = serialize_board_for_disk(normalized)

            self._board_path.parent.mkdir(parents=True, exist_ok=True)
            temp_path = self._board_path.with_suffix(".tmp")
            with temp_path.open("w", encoding="utf-8") as handle:
                json.dump(disk_payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
                handle.flush()
            os.replace(temp_path, self._board_path)

            self._board = normalized
            self._reconcile_board_locked(
                "BOARD_SWITCHED",
                f"Loaded saved board '{record['name']}' as active board.",
            )
            return {
                "id": resolved_id,
                "name": record["name"],
                "saved_at": record["saved_at"],
                "board": copy.deepcopy(disk_payload),
            }

    def delete_saved_board(self, board_id: str) -> None:
        """Delete a saved board from self._boards_dir."""
        with self._lock:
            _, path = self._resolve_saved_board_path(board_id)
            if not path.is_file():
                raise FileNotFoundError("Saved board not found.")
            try:
                record = self._read_saved_board_file(path)
                label = record["name"]
            except (OSError, ValueError, json.JSONDecodeError):
                label = path.stem
            path.unlink()
            self._log_event_locked("BOARD_DELETED", f"Deleted saved board '{label}'.", "info")
            self._commit_locked()

    # ------------------------------------------------------------------
    # State machine mutations
    # ------------------------------------------------------------------

    def register_team(
        self,
        name: str,
        color: str | None = None,
        reconnect_id: str | None = None,
    ) -> dict[str, Any]:
        """Register a new team or reconnect an existing team by reconnect_id."""
        with self._lock:
            clean_name = name.strip() if isinstance(name, str) else ""
            if not clean_name:
                raise ValueError("Team name cannot be empty.")
            if len(clean_name) > 32:
                raise ValueError("Team name must be at most 32 characters.")

            if reconnect_id:
                existing = self._find_team_locked(reconnect_id)
                if existing is not None:
                    changed = False
                    if isinstance(color, str) and HEX_COLOR_RE.match(color.strip()):
                        new_color = color.strip().upper()
                        if existing["color"] != new_color:
                            existing["color"] = new_color
                            if self._active_clue and self._active_clue["buzzed_team_id"] == existing["id"]:
                                self._active_clue["buzzed_team_color"] = new_color
                            changed = True
                    if changed:
                        self._commit_locked()
                    return self._team_view_locked(existing)

            self._validate_team_name_locked(clean_name)

            if isinstance(color, str) and HEX_COLOR_RE.match(color.strip()):
                chosen_color = color.strip().upper()
            else:
                chosen_color = self._next_unused_color_locked()

            team = {
                "id": uuid.uuid4().hex[:12],
                "name": clean_name,
                "color": chosen_color,
                "score": 0,
                "created_at": time.time(),
            }
            self._teams.append(team)
            if self._board_control_team_id is None:
                self._board_control_team_id = team["id"]

            self._log_event_locked("TEAM_JOINED", f"Team '{clean_name}' joined the game.", "team")
            self._commit_locked()
            return self._team_view_locked(team)

    def update_team(
        self,
        team_id: str,
        name: str | None = None,
        color: str | None = None,
        score: int | None = None,
        score_delta: int | None = None,
    ) -> dict[str, Any]:
        """Update a team's name, color, absolute score, or score delta."""
        with self._lock:
            team = self._find_team_locked(team_id)
            if team is None:
                raise ValueError("Team not found.")

            changes: list[str] = []
            if name is not None:
                clean_name = self._validate_team_name_locked(name, exclude_team_id=team_id)
                if clean_name != team["name"]:
                    team["name"] = clean_name
                    if self._active_clue and self._active_clue["buzzed_team_id"] == team_id:
                        self._active_clue["buzzed_team_name"] = clean_name
                    changes.append(f"name -> {clean_name}")

            if color is not None:
                if not isinstance(color, str) or not HEX_COLOR_RE.match(color.strip()):
                    raise ValueError("Invalid color code.")
                new_color = color.strip().upper()
                if new_color != team["color"]:
                    team["color"] = new_color
                    if self._active_clue and self._active_clue["buzzed_team_id"] == team_id:
                        self._active_clue["buzzed_team_color"] = new_color
                    changes.append(f"color -> {new_color}")

            if score is not None:
                parsed_score = _parse_int(score, "Score must be an integer.")
                team["score"] = parsed_score
                changes.append(f"score = {parsed_score}")
            elif score_delta is not None:
                parsed_delta = _parse_int(score_delta, "Score adjustment must be an integer.")
                team["score"] += parsed_delta
                sign = "+" if parsed_delta >= 0 else ""
                changes.append(f"score {sign}{parsed_delta} -> {team['score']}")

            if (
                self._active_clue
                and self._active_clue["is_daily_double"]
                and self._active_clue["daily_double_team_id"] == team_id
                and self._active_clue["status"] == "daily_double_wager"
            ):
                self._recalc_dd_bounds_locked(self._active_clue, team)

            detail = ", ".join(changes) if changes else "no changes"
            self._log_event_locked("TEAM_UPDATED", f"{team['name']}: {detail}.", "team")
            self._commit_locked()
            return self._team_view_locked(team)

    def delete_team(self, team_id: str) -> None:
        """Remove a team from the game and cleanly update board control and active clue refs."""
        with self._lock:
            team = self._find_team_locked(team_id)
            if team is None:
                raise ValueError("Team not found.")
            removed_name = team["name"]
            self._teams = [t for t in self._teams if t["id"] != team_id]

            if self._board_control_team_id == team_id:
                self._board_control_team_id = self._teams[0]["id"] if self._teams else None

            if self._active_clue is not None:
                ac = self._active_clue
                if ac["buzzed_team_id"] == team_id:
                    ac["buzzed_team_id"] = None
                    ac["buzzed_team_name"] = None
                    ac["buzzed_team_color"] = None
                    ac["buzzed_at"] = None
                    ac["answer_deadline"] = None
                    if ac["status"] == "buzzed":
                        ac["status"] = "ready"
                        ac["buzzers_open"] = False
                if ac["daily_double_team_id"] == team_id:
                    ac["daily_double_team_id"] = self._board_control_team_id
                    ctrl_team = self._find_team_locked(self._board_control_team_id)
                    self._recalc_dd_bounds_locked(ac, ctrl_team)
                if team_id in ac["locked_out_team_ids"]:
                    ac["locked_out_team_ids"] = [tid for tid in ac["locked_out_team_ids"] if tid != team_id]
                if ac["half_awarded_team_id"] == team_id:
                    ac["half_awarded_team_id"] = None

            self._log_event_locked("TEAM_REMOVED", f"Team '{removed_name}' was removed from the game.", "team")
            self._commit_locked()

    def set_board_control(self, team_id: str | None) -> None:
        """Assign board control to an existing team or clear it (None)."""
        with self._lock:
            if team_id is not None:
                team = self._find_team_locked(team_id)
                if team is None:
                    raise ValueError("Team not found.")
                msg = f"Board control given to '{team['name']}'."
            else:
                msg = "Board control cleared."
            self._board_control_team_id = team_id
            self._log_event_locked("CONTROL_CHANGED", msg, "info")
            self._commit_locked()

    def update_settings(
        self,
        negative_penalty: bool | None = None,
        answer_timer_sec: int | None = None,
    ) -> None:
        """Update configurable host game rules."""
        with self._lock:
            if negative_penalty is not None:
                if not isinstance(negative_penalty, bool):
                    raise ValueError("Negative penalty setting must be a boolean.")
                self._settings["negative_penalty"] = negative_penalty

            if answer_timer_sec is not None:
                timer = _parse_int(answer_timer_sec, "Answer timer must be an integer between 3 and 60.")
                if not 3 <= timer <= 60:
                    raise ValueError("Answer timer must be 3–60 seconds.")
                self._settings["answer_timer_sec"] = timer

            penalty_txt = "on" if self._settings["negative_penalty"] else "off"
            self._log_event_locked(
                "SETTINGS",
                f"Settings updated: negative penalty {penalty_txt}, answer timer {self._settings['answer_timer_sec']} s.",
                "info",
            )
            self._commit_locked()

    def set_tv_audio_ready(self, ready: bool) -> bool:
        """Record whether the TV browser has unlocked Web Audio / media playback."""
        with self._lock:
            self._tv_audio_ready = bool(ready)
            self._commit_locked()
            return self._tv_audio_ready

    def set_phase(self, phase: str) -> None:
        """Transition game phase to 'lobby', 'board', or 'finished'."""
        with self._lock:
            if phase not in HOST_SET_PHASES:
                raise ValueError("Invalid game phase.")
            self._active_clue = None
            self._stop_audio_locked()
            self._phase = phase
            if phase == "finished":
                self._emit_sfx_locked("fanfare")
            labels = {
                "lobby": "Lobby",
                "board": "Game Board",
                "finished": "Final Podium",
            }
            self._log_event_locked("PHASE", f"Game phase changed to: {labels[phase]}.", "info")
            self._commit_locked()

    def select_clue(self, clue_id: str) -> None:
        """Activate a clue from the board and prepare standard or Daily Double flow."""
        with self._lock:
            if self._phase not in ("board", "clue"):
                raise ValueError("A clue can only be selected during the board or clue phase.")
            if not isinstance(clue_id, str) or clue_id not in self._clue_index:
                raise ValueError("Clue not found on the board.")
            if clue_id in self._played_clue_ids:
                raise ValueError("This clue has already been played.")

            category, clue = self._clue_index[clue_id]
            self._stop_audio_locked()
            clue_start_sec = float(clue["audio"].get("start_sec", 0) or 0)
            self._audio_state["clue_id"] = clue["id"]
            self._audio_state["audio"] = copy.deepcopy(clue["audio"])
            self._audio_state["position_sec"] = clue_start_sec
            self._audio_state["seek_sec"] = clue_start_sec
            self._audio_state["duration_sec"] = self._resolve_clue_duration_locked(clue["audio"])

            controlling_team = self._find_team_locked(self._board_control_team_id)
            if controlling_team is None and self._teams:
                controlling_team = self._teams[0]
            controlling_id = controlling_team["id"] if controlling_team else None
            controlling_score = controlling_team["score"] if controlling_team else 0

            is_dd = bool(clue.get("daily_double"))
            wager_max = max(controlling_score, int(self._board["max_clue_value"]))
            wager_min = 100 if wager_max >= 100 else min(100, wager_max)

            self._active_clue = {
                "clue_id": clue["id"],
                "category_id": category["id"],
                "category_name": category["name"],
                "value": clue["value"],
                "artist": clue["artist"],
                "title": clue["title"],
                "year": clue["year"],
                "hint": clue["hint"],
                "is_daily_double": is_dd,
                "wager": None,
                "wager_min": wager_min,
                "wager_max": wager_max,
                "daily_double_team_id": controlling_id if is_dd else None,
                "status": "daily_double_wager" if is_dd else "ready",
                "buzzers_open": False,
                "buzzed_team_id": None,
                "buzzed_team_name": None,
                "buzzed_team_color": None,
                "buzzed_at": None,
                "answer_deadline": None,
                "locked_out_team_ids": [],
                "half_awarded": False,
                "half_awarded_team_id": None,
                "half_points_awarded": 0,
                "remaining_points": clue["value"],
                "last_judgment": None,
                "audio": copy.deepcopy(clue["audio"]),
            }

            if is_dd:
                self._emit_sfx_locked("daily_double")
            self._phase = "clue"
            dd_suffix = " — DAILY DOUBLE!" if is_dd else ""
            self._log_event_locked(
                "CLUE_SELECTED",
                f"Selected {category['name']} ({clue['value']} pts){dd_suffix}",
                "clue",
            )
            self._commit_locked()

    def cancel_clue(self) -> None:
        """Cancel the current clue and return to the board without marking it played."""
        with self._lock:
            if self._phase != "clue" or self._active_clue is None:
                raise ValueError("No active clue to cancel.")
            cat_name = self._active_clue["category_name"]
            val = self._active_clue["value"]
            self._stop_audio_locked()
            self._active_clue = None
            self._phase = "board"
            self._log_event_locked("CLUE_CANCELLED", f"Clue {cat_name} ({val} pts) cancelled.", "warn")
            self._commit_locked()

    def set_daily_double_wager(self, wager: int, team_id: str | None = None) -> None:
        """Set the Daily Double wager (and optionally the wagering team)."""
        with self._lock:
            ac = self._active_clue
            if ac is None or not ac["is_daily_double"] or ac["status"] not in ("daily_double_wager", "ready"):
                raise ValueError("Cannot set Daily Double wager in the current state.")

            if team_id is not None and str(team_id).strip():
                team = self._find_team_locked(str(team_id).strip())
                if team is None:
                    raise ValueError("Team not found.")
                ac["daily_double_team_id"] = team["id"]
                self._board_control_team_id = team["id"]
                self._recalc_dd_bounds_locked(ac, team)
            else:
                team = self._find_team_locked(ac["daily_double_team_id"])
                if team is None:
                    team = self._find_team_locked(self._board_control_team_id) or (self._teams[0] if self._teams else None)
                    if team is None:
                        raise ValueError("There are no teams in the game for Daily Double.")
                    ac["daily_double_team_id"] = team["id"]
                    self._board_control_team_id = team["id"]
                    self._recalc_dd_bounds_locked(ac, team)

            wager_val = _parse_int(wager, "Wager must be an integer.")
            if not ac["wager_min"] <= wager_val <= ac["wager_max"]:
                raise ValueError(f"Wager must be between {ac['wager_min']} and {ac['wager_max']}.")

            ac["wager"] = wager_val
            ac["remaining_points"] = wager_val
            ac["buzzed_team_id"] = team["id"]
            ac["buzzed_team_name"] = team["name"]
            ac["buzzed_team_color"] = team["color"]
            ac["status"] = "ready"

            self._log_event_locked(
                "DAILY_DOUBLE_WAGER",
                f"{team['name']} set Daily Double wager: {wager_val} pts.",
                "clue",
            )
            self._commit_locked()

    def start_daily_double_timer(self) -> None:
        """Start the answer countdown timer for the active Daily Double clue."""
        with self._lock:
            ac = self._active_clue
            if ac is None or not ac["is_daily_double"] or ac["status"] == "revealed":
                raise ValueError("Cannot start Daily Double timer in the current state.")
            ac["answer_deadline"] = time.time() + self._settings["answer_timer_sec"]
            self._commit_locked()

    def control_audio(
        self,
        action: str,
        volume: float | None = None,
        seek_sec: float | None = None,
        delta_sec: float | None = None,
    ) -> None:
        """Control TV audio playback (play, pause, stop, restart, volume, seek, skip)."""
        with self._lock:
            if action not in VALID_AUDIO_ACTIONS:
                raise ValueError("Unknown audio action.")

            now = time.time()

            if action == "volume":
                parsed_vol = _parse_float(volume, "Volume must be a number between 0.0 and 1.0.")
                self._audio_state["volume"] = max(0.0, min(1.0, parsed_vol))
                self._audio_state["command_id"] += 1
                self._audio_state["action"] = action
            elif action == "seek":
                parsed_seek = max(0.0, _parse_float(seek_sec, "Seek position must be a non-negative number."))
                dur = self._audio_state.get("duration_sec")
                if isinstance(dur, (int, float)) and dur > 0:
                    parsed_seek = min(float(dur), parsed_seek)
                parsed_seek = round(parsed_seek, 3)
                self._audio_state["position_sec"] = parsed_seek
                self._audio_state["seek_sec"] = parsed_seek
                self._audio_state["started_at"] = now if self._audio_state["status"] == "playing" else None
                self._audio_state["command_id"] += 1
                self._audio_state["action"] = action
            elif action == "skip":
                parsed_delta = _parse_float(delta_sec, "Skip delta must be a number.")
                ac = self._active_clue
                if ac is not None and self._audio_state["clue_id"] != ac["clue_id"]:
                    self._audio_state["clue_id"] = ac["clue_id"]
                    self._audio_state["audio"] = copy.deepcopy(ac["audio"])
                    self._audio_state["duration_sec"] = self._resolve_clue_duration_locked(ac["audio"])
                    self._audio_state["position_sec"] = float(ac["audio"].get("start_sec", 0) or 0)
                elif ac is None and self._audio_state["clue_id"] is None:
                    raise ValueError("No active clue to seek.")

                cur_pos = self._current_audio_position_locked(now)
                new_pos = max(0.0, cur_pos + parsed_delta)
                dur = self._audio_state.get("duration_sec")
                if isinstance(dur, (int, float)) and dur > 0:
                    new_pos = min(max(0.0, float(dur) - 0.25), new_pos)
                new_pos = round(new_pos, 3)

                self._audio_state["position_sec"] = new_pos
                self._audio_state["seek_sec"] = new_pos
                self._audio_state["started_at"] = now if self._audio_state["status"] == "playing" else None
                self._audio_state["command_id"] += 1
                self._audio_state["action"] = "seek"
            elif action == "pause":
                if seek_sec is not None:
                    parsed_pause_seek = round(max(0.0, _parse_float(seek_sec, "Invalid seconds value.")), 3)
                    self._audio_state["position_sec"] = parsed_pause_seek
                    self._audio_state["seek_sec"] = parsed_pause_seek
                    self._audio_state["started_at"] = None
                    self._audio_state["command_id"] += 1
                    self._audio_state["action"] = action
                    self._audio_state["status"] = "paused"
                else:
                    self._pause_audio_locked()
            elif action == "stop":
                self._stop_audio_locked()
            else:
                # "play" or "restart"
                ac = self._active_clue
                if ac is None:
                    raise ValueError("No active clue to play.")
                start_sec = float(ac["audio"].get("start_sec", 0) or 0)
                dur = self._resolve_clue_duration_locked(ac["audio"])
                is_new_clue = self._audio_state["clue_id"] != ac["clue_id"]
                if action == "restart" or is_new_clue or self._audio_state["status"] == "stopped":
                    next_pos = start_sec
                elif seek_sec is not None:
                    next_pos = max(0.0, _parse_float(seek_sec, "Invalid seconds value."))
                else:
                    next_pos = self._current_audio_position_locked(now)

                next_pos = round(next_pos, 3)
                self._audio_state["position_sec"] = next_pos
                self._audio_state["seek_sec"] = next_pos
                self._audio_state["started_at"] = now
                self._audio_state["duration_sec"] = dur
                self._audio_state["command_id"] += 1
                self._audio_state["action"] = action
                self._audio_state["clue_id"] = ac["clue_id"]
                self._audio_state["audio"] = copy.deepcopy(ac["audio"])
                self._audio_state["status"] = "playing"

                if ac["status"] in ("ready", "awaiting_resume"):
                    ac["status"] = "playing"
                    if not ac["is_daily_double"]:
                        ac["buzzers_open"] = True

            self._commit_locked()

    def set_buzzers_open(self, open_flag: bool) -> None:
        """Manually open or close buzzers for a standard active clue."""
        with self._lock:
            ac = self._active_clue
            if ac is None:
                raise ValueError("No active clue.")
            if ac["is_daily_double"]:
                raise ValueError("Buzzers are not open to other teams during a Daily Double.")
            if ac["status"] in ("buzzed", "revealed"):
                raise ValueError("Cannot change buzzers in this state.")

            is_open = bool(open_flag)
            ac["buzzers_open"] = is_open
            if is_open and ac["status"] in ("ready", "awaiting_resume"):
                ac["status"] = "playing"
            self._commit_locked()

    def buzz(self, team_id: str) -> dict[str, Any]:
        """Process a player buzzer press atomically under the engine lock."""
        with self._lock:
            if self._phase != "clue" or self._active_clue is None:
                return {"ok": False, "accepted": False, "reason": "no_active_clue"}

            ac = self._active_clue
            if ac["is_daily_double"]:
                return {"ok": False, "accepted": False, "reason": "daily_double"}

            team = self._find_team_locked(team_id)
            if team is None:
                return {"ok": False, "accepted": False, "reason": "unknown_team"}

            if team_id in ac["locked_out_team_ids"]:
                return {"ok": False, "accepted": False, "reason": "locked_out"}

            if ac["status"] == "buzzed":
                buzzed_at = ac["buzzed_at"] or time.time()
                delta_ms = max(1, int(round((time.time() - buzzed_at) * 1000)))
                return {
                    "ok": False,
                    "accepted": False,
                    "reason": "already_buzzed",
                    "delta_ms": delta_ms,
                    "winner_team_name": ac["buzzed_team_name"],
                }

            if not ac["buzzers_open"] or ac["status"] == "revealed":
                return {"ok": False, "accepted": False, "reason": "buzzers_closed"}

            now = time.time()
            ac["status"] = "buzzed"
            ac["buzzers_open"] = False
            ac["buzzed_team_id"] = team["id"]
            ac["buzzed_team_name"] = team["name"]
            ac["buzzed_team_color"] = team["color"]
            ac["buzzed_at"] = now
            ac["answer_deadline"] = now + self._settings["answer_timer_sec"]

            self._pause_audio_locked()
            self._emit_sfx_locked("buzz")
            self._log_event_locked("BUZZ", f"{team['name']} buzzed in!", "buzz")
            self._commit_locked()
            return {
                "ok": True,
                "accepted": True,
                "team": self._team_view_locked(team),
            }

    def clear_buzz(self) -> None:
        """Clear an accidental buzz without locking out the team or changing scores."""
        with self._lock:
            ac = self._active_clue
            if ac is None or ac["is_daily_double"] or ac["status"] != "buzzed":
                raise ValueError("No buzz to reset.")
            team_name = ac["buzzed_team_name"] or "Team"
            ac["buzzed_team_id"] = None
            ac["buzzed_team_name"] = None
            ac["buzzed_team_color"] = None
            ac["buzzed_at"] = None
            ac["answer_deadline"] = None
            ac["status"] = "ready"
            ac["buzzers_open"] = False
            self._log_event_locked("BUZZ_RESET", f"Cleared buzz for '{team_name}'.", "warn")
            self._commit_locked()

    def judge(self, result: str) -> None:
        """Judge an active answer as 'full', 'half', or 'wrong' and update scores/flow."""
        with self._lock:
            ac = self._active_clue
            if ac is None:
                raise ValueError("No active clue to judge.")
            if result not in VALID_JUDGMENTS:
                raise ValueError("Invalid judgment.")
            if ac["status"] == "revealed":
                raise ValueError("This clue's answer has already been revealed.")

            if ac["is_daily_double"]:
                if ac["wager"] is None or ac["status"] == "daily_double_wager":
                    raise ValueError("Daily Double wager must be set before judging.")
                target_team_id = ac["daily_double_team_id"]
            else:
                if ac["status"] != "buzzed" or not ac["buzzed_team_id"]:
                    raise ValueError("No team has buzzed in.")
                target_team_id = ac["buzzed_team_id"]

            team = self._find_team_locked(target_team_id)
            if team is None:
                raise ValueError("Team to judge not found.")

            effective_value = ac["wager"] if ac["is_daily_double"] else ac["value"]

            if result == "full":
                pts = ac["remaining_points"]
                team["score"] += pts
                self._board_control_team_id = target_team_id
                ac["last_judgment"] = {
                    "result": "full",
                    "team_id": target_team_id,
                    "team_name": team["name"],
                    "points_delta": pts,
                }
                ac["buzzers_open"] = False
                ac["answer_deadline"] = None
                ac["status"] = "revealed"
                self._mark_clue_played_locked(ac["clue_id"])
                self._pause_audio_locked()
                self._emit_sfx_locked("correct")
                self._log_event_locked("JUDGMENT", f"{team['name']} answered correctly (+{pts} pts)!", "success")

            elif result == "half":
                if ac["half_awarded"]:
                    raise ValueError("Half points have already been awarded for this clue.")
                half_pts = effective_value // 2
                team["score"] += half_pts
                ac["half_awarded"] = True
                ac["half_awarded_team_id"] = target_team_id
                ac["half_points_awarded"] = half_pts
                ac["remaining_points"] = effective_value - half_pts
                if target_team_id not in ac["locked_out_team_ids"]:
                    ac["locked_out_team_ids"].append(target_team_id)

                ac["buzzed_team_id"] = None
                ac["buzzed_team_name"] = None
                ac["buzzed_team_color"] = None
                ac["buzzed_at"] = None
                ac["answer_deadline"] = None
                ac["buzzers_open"] = False
                ac["last_judgment"] = {
                    "result": "half",
                    "team_id": target_team_id,
                    "team_name": team["name"],
                    "points_delta": half_pts,
                }
                self._emit_sfx_locked("half")
                self._log_event_locked(
                    "TUOMIO",
                    f"{team['name']} sai puolikkaat pisteet (+{half_pts} p).",
                    "info",
                )

                no_eligible_left = all(t["id"] in ac["locked_out_team_ids"] for t in self._teams)
                if ac["is_daily_double"] or no_eligible_left:
                    self._board_control_team_id = target_team_id
                    ac["status"] = "revealed"
                    self._mark_clue_played_locked(ac["clue_id"])
                    self._pause_audio_locked()
                else:
                    ac["status"] = "awaiting_resume"

            else:  # result == "wrong"
                penalty = ac["remaining_points"] if self._settings["negative_penalty"] else 0
                team["score"] -= penalty
                if target_team_id not in ac["locked_out_team_ids"]:
                    ac["locked_out_team_ids"].append(target_team_id)

                ac["buzzed_team_id"] = None
                ac["buzzed_team_name"] = None
                ac["buzzed_team_color"] = None
                ac["buzzed_at"] = None
                ac["answer_deadline"] = None
                ac["buzzers_open"] = False
                ac["last_judgment"] = {
                    "result": "wrong",
                    "team_id": target_team_id,
                    "team_name": team["name"],
                    "points_delta": -penalty,
                }
                self._emit_sfx_locked("wrong")
                penalty_txt = f"-{penalty} pts" if penalty > 0 else "0 pts"
                self._log_event_locked("JUDGMENT", f"{team['name']} answered incorrectly ({penalty_txt}).", "error")

                if ac["is_daily_double"]:
                    ac["status"] = "revealed"
                    self._mark_clue_played_locked(ac["clue_id"])
                    self._pause_audio_locked()
                else:
                    ac["status"] = "awaiting_resume"

            self._commit_locked()

    def resume_steal(self) -> None:
        """Resume audio playback and reopen buzzers for remaining eligible teams."""
        with self._lock:
            ac = self._active_clue
            if ac is None or ac["status"] != "awaiting_resume" or ac["is_daily_double"]:
                raise ValueError("Cannot open steal in this state.")
            has_eligible = any(t["id"] not in ac["locked_out_team_ids"] for t in self._teams)
            if not has_eligible:
                raise ValueError("All teams are locked out — reveal the answer.")

            ac["status"] = "playing"
            ac["buzzers_open"] = True
            self._audio_state["command_id"] += 1
            self._audio_state["action"] = "play"
            self._audio_state["status"] = "playing"
            self._audio_state["clue_id"] = ac["clue_id"]
            self._audio_state["audio"] = copy.deepcopy(ac["audio"])
            self._audio_state["started_at"] = time.time()
            self._audio_state["duration_sec"] = self._resolve_clue_duration_locked(ac["audio"])
            self._audio_state["seek_sec"] = self._audio_state["position_sec"]

            self._log_event_locked("STEAL_OPENED", "Music resumes — steal attempt opened!", "clue")
            self._commit_locked()

    def reveal_clue(self) -> None:
        """Reveal the active clue answer, pause audio, and mark the clue as played."""
        with self._lock:
            ac = self._active_clue
            if ac is None:
                raise ValueError("No active clue to reveal.")

            ac["status"] = "revealed"
            ac["buzzers_open"] = False
            ac["answer_deadline"] = None

            if (
                ac["half_awarded"]
                and ac["half_awarded_team_id"]
                and (not ac["last_judgment"] or ac["last_judgment"]["result"] != "full")
            ):
                if self._find_team_locked(ac["half_awarded_team_id"]) is not None:
                    self._board_control_team_id = ac["half_awarded_team_id"]

            self._mark_clue_played_locked(ac["clue_id"])
            self._pause_audio_locked()
            self._emit_sfx_locked("reveal")
            self._log_event_locked(
                "ANSWER_REVEALED",
                f"Answer revealed: {ac['artist']} – {ac['title']}.",
                "clue",
            )
            self._commit_locked()

    def back_to_board(self) -> None:
        """Clear active clue, stop audio, and return to the game board."""
        with self._lock:
            self._stop_audio_locked()
            self._active_clue = None
            self._phase = "board"
            self._log_event_locked("RETURNED_TO_BOARD", "Returned to the game board.", "info")
            self._commit_locked()

    def reset_game(self, keep_teams: bool = True) -> None:
        """Reset game progress to lobby, optionally preserving teams with zeroed scores."""
        with self._lock:
            self._played_clue_ids = []
            self._active_clue = None
            self._stop_audio_locked()
            self._phase = "lobby"
            self._sfx_event = None

            if keep_teams:
                for team in self._teams:
                    team["score"] = 0
                self._board_control_team_id = self._teams[0]["id"] if self._teams else None
                msg = "Game reset (teams kept)."
            else:
                self._teams = []
                self._board_control_team_id = None
                msg = "Game and teams reset."

            self._log_event_locked("GAME_RESET", msg, "info")
            self._commit_locked()

    def _reconcile_board_locked(self, event_type: str, event_msg: str) -> None:
        """Reconcile clue index, played clues, active clue, and commit after board update."""
        self._rebuild_clue_index()
        self._played_clue_ids = [cid for cid in self._played_clue_ids if cid in self._clue_index]

        if self._active_clue is not None:
            cid = self._active_clue["clue_id"]
            if cid not in self._clue_index:
                self._active_clue = None
                self._stop_audio_locked()
                if self._phase == "clue":
                    self._phase = "board"
            else:
                category, clue = self._clue_index[cid]
                self._active_clue["category_id"] = category["id"]
                self._active_clue["category_name"] = category["name"]
                self._active_clue["value"] = clue["value"]
                self._active_clue["artist"] = clue["artist"]
                self._active_clue["title"] = clue["title"]
                self._active_clue["year"] = clue["year"]
                self._active_clue["hint"] = clue["hint"]
                self._active_clue["is_daily_double"] = bool(clue.get("daily_double"))
                self._active_clue["audio"] = copy.deepcopy(clue["audio"])
                if self._audio_state["clue_id"] == cid:
                    self._audio_state["audio"] = copy.deepcopy(clue["audio"])
                    self._audio_state["duration_sec"] = self._resolve_clue_duration_locked(clue["audio"])

        self._log_event_locked(event_type, event_msg, "info")
        self._commit_locked()

    def reload_board(self) -> None:
        """Reload board.json from disk and reconcile played/active clue state."""
        with self._lock:
            self._board = load_board(self._board_path)
            self._reconcile_board_locked("BOARD_RELOADED", "Game board reloaded from file.")
