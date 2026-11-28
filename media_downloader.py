"""YouTube & web audio search, playlist inspection, and MP3 download helper for Jeoparty."""

from __future__ import annotations

import copy
import ipaddress
import json
import os
import re
import shutil
import threading
import time
import urllib.parse
import uuid
from pathlib import Path
from typing import Any

MAX_DURATION_SEC = 900
MAX_PLAYLIST_PREVIEW_ITEMS = 100
MAX_BATCH_ITEMS = 25
MP3_BITRATE_KBPS = "192"
JOB_TTL_SECONDS = 3600

_NOISE_TAG_RE = re.compile(
    r"\s*[\(\[]"
    r"(?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|"
    r"lyric\s*video|lyrics?|audio|visualizer|hd|hq|4k(?:\s*remaster(?:ed)?)?|"
    r"remaster(?:ed)?(?:\s*\d{4})?|explicit|clean(?:\s*version)?|"
    r"radio\s*edit|live(?:\s*at\s*[^)\]]+)?|full\s*song)"
    r"[^\)\]]*[\)\]]",
    re.IGNORECASE,
)
_PIPE_NOISE_RE = re.compile(r"\s*\|\s*(?:official|lyrics|hd|4k).*$", re.IGNORECASE)
_TOPIC_SUFFIX_RE = re.compile(r"\s*-\s*topic$", re.IGNORECASE)
_VEVO_SUFFIX_RE = re.compile(r"vevo$", re.IGNORECASE)
_ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def _clean_error_text(exc: BaseException) -> str:
    """Strip ANSI escape codes and excess whitespace from yt-dlp error strings."""
    return _ANSI_ESCAPE_RE.sub("", str(exc)).strip()


def validate_media_url(raw_url: str) -> str:
    """Validate that raw_url is a public http/https URL (rejecting local/private/non-HTTP)."""
    if not isinstance(raw_url, str) or not raw_url.strip():
        raise ValueError("URL-osoite puuttuu.")
    cleaned = raw_url.strip()
    if any(ord(ch) < 32 for ch in cleaned):
        raise ValueError("Virheellinen URL-osoite.")

    parsed = urllib.parse.urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        raise ValueError("Vain http:// ja https:// -osoitteet ovat sallittuja.")

    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("URL-osoitteesta puuttuu palvelimen nimi.")
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        raise ValueError("Paikalliset verkko-osoitteet eivät ole sallittuja.")

    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        ip_obj = None

    if ip_obj is not None and (
        ip_obj.is_loopback
        or ip_obj.is_private
        or ip_obj.is_link_local
        or ip_obj.is_reserved
        or ip_obj.is_multicast
        or ip_obj.is_unspecified
    ):
        raise ValueError("Paikalliset tai yksityiset IP-osoitteet eivät ole sallittuja.")

    return cleaned


def sanitize_segment(raw: str, fallback: str = "Ladatut", max_len: int = 90) -> str:
    """Sanitize a filename or single folder segment safely for Windows and POSIX."""
    if not isinstance(raw, str):
        return fallback
    cleaned = "".join(" " if ord(ch) < 32 or ch in '<>:"/\\|?*' else ch for ch in raw)
    cleaned = cleaned.replace("..", " ")
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip(" .")
    if not cleaned or cleaned in (".", ".."):
        return fallback
    return cleaned


def _strip_title_noise(text: str) -> str:
    prev = None
    cur = text.strip()
    while cur != prev:
        prev = cur
        cur = _NOISE_TAG_RE.sub("", cur).strip()
    cur = _PIPE_NOISE_RE.sub("", cur).strip()
    return re.sub(r"\s+", " ", cur).strip(" -")


def _clean_uploader(raw: str) -> str:
    text = _TOPIC_SUFFIX_RE.sub("", (raw or "").strip()).strip()
    if text and len(text) > 4 and _VEVO_SUFFIX_RE.search(text):
        stripped = _VEVO_SUFFIX_RE.sub("", text).strip(" -_")
        if stripped:
            text = stripped
    return text


def _extract_year(info: dict[str, Any]) -> int | None:
    for key in ("release_year",):
        val = info.get(key)
        if isinstance(val, int) and 1900 <= val <= 2099:
            return val
        if isinstance(val, str) and val.strip().isdigit():
            y = int(val.strip())
            if 1900 <= y <= 2099:
                return y
    for key in ("release_date", "upload_date"):
        val = info.get(key)
        if isinstance(val, str) and len(val.strip()) >= 4 and val.strip()[:4].isdigit():
            y = int(val.strip()[:4])
            if 1900 <= y <= 2099:
                return y
    return None


def clean_youtube_metadata(info: dict[str, Any]) -> dict[str, Any]:
    """Extract and clean artist, song title, year, and duration from yt-dlp info dict."""
    raw_title = str(info.get("title") or info.get("fulltitle") or "").strip()
    raw_artist = str(info.get("artist") or info.get("creator") or "").strip()
    raw_track = str(info.get("track") or "").strip()
    uploader = _clean_uploader(str(info.get("uploader") or info.get("channel") or ""))

    cleaned_title = _strip_title_noise(raw_title)
    artist = ""
    title = ""

    if raw_artist and raw_track:
        artist = raw_artist
        title = _strip_title_noise(raw_track) or raw_track
    else:
        split_match = re.split(r"\s+[-–—]\s+", cleaned_title, maxsplit=1)
        if len(split_match) == 2 and split_match[0].strip() and split_match[1].strip():
            artist = split_match[0].strip()
            title = split_match[1].strip()
        else:
            artist = raw_artist or uploader or "Tuntematon artisti"
            title = cleaned_title or raw_title or "Tuntematon kappale"

    raw_dur = info.get("duration")
    duration_sec: float | None = None
    if isinstance(raw_dur, (int, float)) and not isinstance(raw_dur, bool) and raw_dur > 0:
        duration_sec = round(float(raw_dur), 2)

    video_id = str(info.get("id") or "").strip()
    extractor = str(info.get("extractor_key") or info.get("extractor") or "web").strip().lower()
    webpage_url = str(info.get("webpage_url") or info.get("url") or "").strip()

    return {
        "artist": artist,
        "title": title,
        "year": _extract_year(info),
        "duration_sec": duration_sec,
        "raw_title": raw_title,
        "uploader": uploader,
        "video_id": video_id,
        "extractor": extractor,
        "webpage_url": webpage_url,
    }


def resolve_ffmpeg_location() -> str | None:
    """Locate ffmpeg binary from system PATH or bundled imageio-ffmpeg package."""
    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg

        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and Path(exe).is_file():
            return str(exe)
    except Exception:
        return None
    return None


def _import_yt_dlp():
    import yt_dlp

    return yt_dlp


class MediaDownloader:
    """Thread-safe search, playlist inspection, MP3 downloader, and batch job runner."""

    def __init__(self, media_dir: Path | str, index_path: Path | str | None = None) -> None:
        self._media_dir = Path(media_dir).resolve()
        self._music_dir = (self._media_dir / "music").resolve()
        self._music_dir.mkdir(parents=True, exist_ok=True)
        self._index_path = (
            Path(index_path).resolve()
            if index_path is not None
            else (self._media_dir / "data" / "download_index.json").resolve()
        )
        self._lock = threading.RLock()
        self._index: dict[str, dict[str, Any]] = {}
        self._jobs: dict[str, dict[str, Any]] = {}
        self._load_index()

    def get_capabilities(self) -> dict[str, Any]:
        """Report whether yt-dlp and ffmpeg are installed and configured limits."""
        try:
            _import_yt_dlp()
            yt_ok = True
        except ImportError:
            yt_ok = False
        ff_ok = resolve_ffmpeg_location() is not None
        return {
            "available": bool(yt_ok and ff_ok),
            "yt_dlp_installed": yt_ok,
            "ffmpeg_available": ff_ok,
            "max_duration_sec": MAX_DURATION_SEC,
            "max_batch_items": MAX_BATCH_ITEMS,
        }

    def search(self, query: str, limit: int = 8) -> list[dict[str, Any]]:
        """Search YouTube via yt-dlp ytsearch without downloading."""
        cleaned = (query or "").strip()
        if not cleaned:
            raise ValueError("Hakusana puuttuu.")
        clamped_limit = max(1, min(15, int(limit)))
        yt_dlp = _import_yt_dlp()

        opts = {
            "quiet": True,
            "no_warnings": True,
            "no_color": True,
            "extract_flat": True,
            "skip_download": True,
            "socket_timeout": 15,
            "ignoreerrors": True,
        }
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                res = ydl.extract_info(f"ytsearch{clamped_limit}:{cleaned}", download=False)
        except Exception as exc:
            raise RuntimeError(f"Haku epäonnistui: {_clean_error_text(exc)}") from exc

        entries = (res or {}).get("entries") or []
        out: list[dict[str, Any]] = []
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            vid = str(entry.get("id") or "").strip()
            raw_url = str(entry.get("webpage_url") or entry.get("url") or "").strip()
            if not raw_url and vid:
                raw_url = f"https://www.youtube.com/watch?v={vid}"
            if raw_url and not raw_url.startswith(("http://", "https://")) and vid:
                raw_url = f"https://www.youtube.com/watch?v={vid}"
            if not raw_url:
                continue

            meta = clean_youtube_metadata(entry)
            dur = meta["duration_sec"]
            too_long = bool(dur is not None and dur > MAX_DURATION_SEC)
            out.append(
                {
                    "id": vid or raw_url,
                    "url": raw_url,
                    "title": meta["raw_title"] or f"{meta['artist']} - {meta['title']}",
                    "artist": meta["artist"],
                    "clean_title": meta["title"],
                    "year": meta["year"],
                    "uploader": meta["uploader"],
                    "duration_sec": dur,
                    "too_long": too_long,
                }
            )
        return out

    def inspect_playlist(self, url: str, max_items: int = MAX_PLAYLIST_PREVIEW_ITEMS) -> dict[str, Any]:
        """Inspect a YouTube/web playlist URL and return selectable entries without downloading."""
        valid_url = validate_media_url(url)
        clamped_max = max(1, min(MAX_PLAYLIST_PREVIEW_ITEMS, int(max_items)))
        yt_dlp = _import_yt_dlp()

        opts = {
            "quiet": True,
            "no_warnings": True,
            "no_color": True,
            "extract_flat": "in_playlist",
            "skip_download": True,
            "playlistend": clamped_max,
            "socket_timeout": 15,
            "ignoreerrors": True,
        }
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(valid_url, download=False)
        except Exception as exc:
            raise RuntimeError(f"Soittolistan lukeminen epäonnistui: {_clean_error_text(exc)}") from exc

        if not isinstance(info, dict):
            raise ValueError("Soittolistan tietoja ei voitu lukea.")

        entries = info.get("entries")
        if not entries:
            # Single video URL pasted into playlist box: expose it as 1-item list
            meta = clean_youtube_metadata(info)
            entries = [info]
            playlist_title = meta["artist"] or "Tuotu lista"
        else:
            playlist_title = str(info.get("title") or "YouTube-soittolista").strip()

        items: list[dict[str, Any]] = []
        with self._lock:
            idx_snapshot = copy.deepcopy(self._index)

        for raw_entry in entries:
            if not isinstance(raw_entry, dict):
                continue
            vid = str(raw_entry.get("id") or "").strip()
            item_url = str(raw_entry.get("webpage_url") or raw_entry.get("url") or "").strip()
            if vid and not item_url.startswith(("http://", "https://")):
                item_url = f"https://www.youtube.com/watch?v={vid}"
            if not item_url:
                continue

            meta = clean_youtube_metadata(raw_entry)
            dur = meta["duration_sec"]
            too_long = bool(dur is not None and dur > MAX_DURATION_SEC)

            extractor = meta["extractor"] or "youtube"
            existing_entry = idx_snapshot.get(f"{extractor}:{vid}") or idx_snapshot.get(f"youtube:{vid}")
            existing_path: str | None = None
            if isinstance(existing_entry, dict) and existing_entry.get("path"):
                found = self._resolve_indexed_file(str(existing_entry["path"]))
                if found is not None:
                    existing_path = found.relative_to(self._media_dir).as_posix()

            items.append(
                {
                    "id": vid or item_url,
                    "url": item_url,
                    "title": meta["raw_title"] or f"{meta['artist']} - {meta['title']}",
                    "artist": meta["artist"],
                    "clean_title": meta["title"],
                    "year": meta["year"],
                    "duration_sec": dur,
                    "too_long": too_long,
                    "already_downloaded": bool(existing_path),
                    "existing_path": existing_path,
                }
            )

        if not items:
            raise ValueError("Soittolistalta ei löytynyt ladattavia kappaleita.")

        return {
            "playlist_title": sanitize_segment(playlist_title, fallback="YouTube-lista", max_len=60),
            "total_count": len(items),
            "items": items,
        }

    def download_track(self, url: str, category_name: str = "Ladatut") -> dict[str, Any]:
        """Download audio from a URL into music/<Category>/<Artist> - <Title>.mp3 (192 kbps)."""
        valid_url = validate_media_url(url)
        ffmpeg_exe = resolve_ffmpeg_location()
        if not ffmpeg_exe:
            raise RuntimeError(
                "FFmpeg puuttuu — asenna riippuvuudet komennolla 'pip install -r requirements.txt'."
            )

        yt_dlp = _import_yt_dlp()
        folder_name = sanitize_segment(category_name, fallback="Ladatut", max_len=60)
        target_dir = (self._music_dir / folder_name).resolve()
        if not target_dir.is_relative_to(self._music_dir):
            raise ValueError("Virheellinen kohdekansio.")

        probe_opts = {
            "quiet": True,
            "no_warnings": True,
            "no_color": True,
            "noplaylist": True,
            "skip_download": True,
            "socket_timeout": 20,
        }
        try:
            with yt_dlp.YoutubeDL(probe_opts) as ydl:
                info = ydl.extract_info(valid_url, download=False)
        except Exception as exc:
            raise RuntimeError(f"Kappaleen tietojen haku epäonnistui: {_clean_error_text(exc)}") from exc

        if not isinstance(info, dict):
            raise ValueError("Kappaleen tietoja ei saatu osoitteesta.")
        if info.get("entries"):
            first = next((e for e in info["entries"] if isinstance(e, dict)), None)
            if first is None:
                raise ValueError("Kappaleen tietoja ei saatu soittolistalta.")
            info = first

        if info.get("is_live"):
            raise ValueError("Suoratoistolähetyksiä (live stream) ei voi ladata.")

        meta = clean_youtube_metadata(info)
        if meta["duration_sec"] is not None and meta["duration_sec"] > MAX_DURATION_SEC:
            raise ValueError(
                f"Kappale on liian pitkä ({int(meta['duration_sec'])} s; enimmäispituus on {MAX_DURATION_SEC // 60} min)."
            )

        index_key = f"{meta['extractor']}:{meta['video_id']}" if meta["video_id"] else ""

        safe_artist = sanitize_segment(meta["artist"], fallback="Tuntematon artisti", max_len=65)
        safe_title = sanitize_segment(meta["title"], fallback=meta["video_id"] or "Kappale", max_len=75)
        stem = sanitize_segment(f"{safe_artist} - {safe_title}", fallback="Kappale", max_len=140)
        target_mp3 = (target_dir / f"{stem}.mp3").resolve()
        if not target_mp3.is_relative_to(self._music_dir):
            raise ValueError("Virheellinen tiedostopolku.")

        # Reuse duplicate by video ID or exact existing MP3 target
        with self._lock:
            if index_key and index_key in self._index:
                existing = self._index[index_key]
                existing_file = self._resolve_indexed_file(str(existing.get("path") or ""))
                if existing_file is not None:
                    rel = existing_file.relative_to(self._media_dir).as_posix()
                    if existing.get("path") != rel:
                        existing["path"] = rel
                        self._save_index_locked()
                    return {
                        "path": rel,
                        "filename": existing_file.name,
                        "folder": existing_file.parent.name,
                        "artist": existing.get("artist") or meta["artist"],
                        "title": existing.get("title") or meta["title"],
                        "year": existing.get("year") if existing.get("year") is not None else meta["year"],
                        "duration_sec": existing.get("duration_sec") or meta["duration_sec"],
                        "reused": True,
                        "video_id": meta["video_id"],
                    }

            if target_mp3.is_file():
                rel = target_mp3.relative_to(self._media_dir).as_posix()
                record = {
                    "path": rel,
                    "artist": meta["artist"],
                    "title": meta["title"],
                    "year": meta["year"],
                    "duration_sec": meta["duration_sec"],
                    "url": valid_url,
                }
                if index_key:
                    self._index[index_key] = record
                    self._save_index_locked()
                return {
                    "path": rel,
                    "filename": target_mp3.name,
                    "folder": folder_name,
                    "artist": meta["artist"],
                    "title": meta["title"],
                    "year": meta["year"],
                    "duration_sec": meta["duration_sec"],
                    "reused": True,
                    "video_id": meta["video_id"],
                }

        target_dir.mkdir(parents=True, exist_ok=True)
        temp_token = uuid.uuid4().hex[:10]
        outtmpl = str(target_dir / f".tmp_{temp_token}.%(ext)s")
        expected_temp_mp3 = (target_dir / f".tmp_{temp_token}.mp3").resolve()

        dl_opts = {
            "quiet": True,
            "no_warnings": True,
            "no_color": True,
            "noplaylist": True,
            "format": "bestaudio/best",
            "outtmpl": outtmpl,
            "ffmpeg_location": ffmpeg_exe,
            "socket_timeout": 20,
            "retries": 2,
            "postprocessors": [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": MP3_BITRATE_KBPS,
                }
            ],
        }
        try:
            with yt_dlp.YoutubeDL(dl_opts) as ydl:
                ydl.download([valid_url])
        except Exception as exc:
            self._cleanup_temp_files(target_dir, temp_token)
            raise RuntimeError(f"Äänen lataus tai muunnos epäonnistui: {_clean_error_text(exc)}") from exc

        if not expected_temp_mp3.is_file():
            self._cleanup_temp_files(target_dir, temp_token)
            raise RuntimeError("MP3-muunnos ei tuottanut kohdetiedostoa.")

        os.replace(expected_temp_mp3, target_mp3)
        self._cleanup_temp_files(target_dir, temp_token)

        rel_path = target_mp3.relative_to(self._media_dir).as_posix()
        record = {
            "path": rel_path,
            "artist": meta["artist"],
            "title": meta["title"],
            "year": meta["year"],
            "duration_sec": meta["duration_sec"],
            "url": valid_url,
        }
        with self._lock:
            if index_key:
                self._index[index_key] = record
                self._save_index_locked()

        return {
            "path": rel_path,
            "filename": target_mp3.name,
            "folder": folder_name,
            "artist": meta["artist"],
            "title": meta["title"],
            "year": meta["year"],
            "duration_sec": meta["duration_sec"],
            "reused": False,
            "video_id": meta["video_id"],
        }

    def start_batch_job(
        self,
        items: list[dict[str, Any]],
        category_name: str,
        target_mode: str = "new",
    ) -> dict[str, Any]:
        """Start a sequential background download job for up to MAX_BATCH_ITEMS tracks."""
        if not isinstance(items, list) or not items:
            raise ValueError("Valitse vähintään yksi kappale ladattavaksi.")
        if len(items) > MAX_BATCH_ITEMS:
            raise ValueError(f"Erässä voi ladata enintään {MAX_BATCH_ITEMS} kappaletta kerrallaan.")
        cleaned_items: list[dict[str, Any]] = []
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                raise ValueError(f"Virheellinen rivi {idx + 1}.")
            raw_url = str(item.get("url") or "").strip()
            valid_url = validate_media_url(raw_url)
            cleaned_items.append(
                {
                    "url": valid_url,
                    "title": str(item.get("title") or raw_url).strip(),
                }
            )

        clean_cat = sanitize_segment(category_name, fallback="Ladatut", max_len=60)
        norm_mode = "current" if target_mode == "current" else "new"
        job_id = uuid.uuid4().hex[:12]

        with self._lock:
            self._prune_jobs_locked()
            job = {
                "id": job_id,
                "status": "running",
                "category_name": clean_cat,
                "target_mode": norm_mode,
                "total": len(cleaned_items),
                "completed": 0,
                "succeeded": 0,
                "failed": 0,
                "current_title": cleaned_items[0]["title"],
                "results": [],
                "errors": [],
                "cancelled": False,
                "created_at": time.time(),
            }
            self._jobs[job_id] = job
            snapshot = copy.deepcopy(job)

        worker = threading.Thread(
            target=self._run_batch_job,
            args=(job_id, cleaned_items, clean_cat),
            daemon=True,
        )
        worker.start()
        return snapshot

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        """Return a snapshot of a batch download job by ID."""
        with self._lock:
            job = self._jobs.get((job_id or "").strip())
            return copy.deepcopy(job) if job is not None else None

    def cancel_job(self, job_id: str) -> dict[str, Any] | None:
        """Request cancellation of a running batch download job."""
        with self._lock:
            job = self._jobs.get((job_id or "").strip())
            if job is None:
                return None
            job["cancelled"] = True
            return copy.deepcopy(job)

    def _run_batch_job(self, job_id: str, items: list[dict[str, Any]], category_name: str) -> None:
        for item in items:
            with self._lock:
                job = self._jobs.get(job_id)
                if job is None or job["cancelled"]:
                    if job is not None:
                        job["status"] = "cancelled"
                    return
                job["current_title"] = item["title"]

            try:
                res = self.download_track(item["url"], category_name=category_name)
                with self._lock:
                    job = self._jobs.get(job_id)
                    if job is None:
                        return
                    job["results"].append(res)
                    job["succeeded"] += 1
                    job["completed"] += 1
            except Exception as exc:
                with self._lock:
                    job = self._jobs.get(job_id)
                    if job is None:
                        return
                    job["errors"].append({"url": item["url"], "title": item["title"], "error": str(exc)})
                    job["failed"] += 1
                    job["completed"] += 1

        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return
            if job["cancelled"]:
                job["status"] = "cancelled"
            elif job["succeeded"] == 0 and job["failed"] > 0:
                job["status"] = "error"
            else:
                job["status"] = "done"

    def _resolve_indexed_file(self, raw_rel_path: str) -> Path | None:
        """Resolve an indexed MP3 path under music/, falling back by filename if moved."""
        clean = (raw_rel_path or "").strip().lstrip("/\\")
        if not clean:
            return None
        candidate = (self._media_dir / clean).resolve()
        if not candidate.is_relative_to(self._music_dir):
            return None
        if candidate.is_file():
            return candidate

        target_name = Path(clean.replace("\\", "/")).name
        if not target_name or target_name in (".", "..") or not self._music_dir.is_dir():
            return None

        target_cf = target_name.casefold()
        matches: list[Path] = []
        for current_root, dir_names, file_names in os.walk(self._music_dir):
            dir_names[:] = sorted(d for d in dir_names if not d.startswith("."))
            root_path = Path(current_root)
            for fname in sorted(file_names):
                if fname.casefold() != target_cf:
                    continue
                resolved = (root_path / fname).resolve()
                if resolved.is_relative_to(self._music_dir) and resolved.is_file():
                    matches.append(resolved)

        if len(matches) == 1:
            return matches[0]
        if len(matches) > 1:
            exact = [m for m in matches if m.name == target_name]
            if len(exact) == 1:
                return exact[0]
        return None

    def _cleanup_temp_files(self, folder: Path, temp_token: str) -> None:
        prefix = f".tmp_{temp_token}"
        try:
            for child in folder.iterdir():
                if child.name.startswith(prefix) and child.is_file():
                    child.unlink()
        except OSError:
            pass

    def _prune_jobs_locked(self) -> None:
        cutoff = time.time() - JOB_TTL_SECONDS
        stale = [
            jid
            for jid, job in self._jobs.items()
            if job.get("status") != "running" and float(job.get("created_at") or 0) < cutoff
        ]
        for jid in stale:
            self._jobs.pop(jid, None)

    def _load_index(self) -> None:
        if not self._index_path.is_file():
            return
        try:
            raw = json.loads(self._index_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return
        if isinstance(raw, dict):
            self._index = raw

    def _save_index_locked(self) -> None:
        self._index_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._index_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._index, indent=2, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self._index_path)
