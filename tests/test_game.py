"""Comprehensive unit & integration test suite for Jeoparty."""

from __future__ import annotations

import json
import re
import sys
import tempfile
import threading
import time
import unittest
import wave
from pathlib import Path
from typing import Any
from unittest import mock

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import app as app_mod
from app import create_app
from board_loader import build_default_starter_board, load_board
from game_engine import GameEngine

DEFAULT_BOARD_PATH = PROJECT_ROOT / "data" / "board.json"


def _write_silent_wav(path: Path, duration_sec: int = 210, sample_rate: int = 8000) -> None:
    """Write a compact valid PCM WAV header/file with the given duration in seconds."""
    path.parent.mkdir(parents=True, exist_ok=True)
    num_frames = duration_sec * sample_rate
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(1)
        wf.setframerate(sample_rate)
        # Write 1-second chunks of silence (0x80 for 8-bit unsigned PCM)
        chunk = b"\x80" * sample_rate
        for _ in range(duration_sec):
            wf.writeframesraw(chunk)


def _make_default_fixture_board() -> dict[str, Any]:
    """Build a deterministic 5x5 fixture board independent of local user data/board.json."""
    fixture_wav = "music/Arctic Monkeys - AM/01 - Do I Wanna Know_.wav"
    cats = [
        (
            "am",
            "AM",
            [
                ("am_100", 100, "Arctic Monkeys", "Do I Wanna Know?", 2013, "Hypnoottinen bassokitarariffi", False),
                ("am_200", 200, "Arctic Monkeys", "R U Mine?", 2013, "Raskas kitarariffi", False),
                ("am_300", 300, "Arctic Monkeys", "Why'd You Only Call Me When You're High?", 2013, "Öinen puhelu", True),
                ("am_400", 400, "Arctic Monkeys", "Arabella", 2013, "Sabbath-henkinen kertosäe", False),
                ("am_500", 500, "Arctic Monkeys", "Snap Out of It", 2013, "Pianovetoinen groove", False),
            ],
        ),
        (
            "fwn",
            "FAVOURITE WORST NIGHTMARE",
            [
                ("fwn_100", 100, "Arctic Monkeys", "Fluorescent Adolescent", 2007, "Nostalginen melodia", False),
                ("fwn_200", 200, "Arctic Monkeys", "505", 2007, "Urkuriffi ja kasvava loppu", False),
                ("fwn_300", 300, "Arctic Monkeys", "Brianstorm", 2007, "Nopeat rummut", False),
                ("fwn_400", 400, "Arctic Monkeys", "Teddy Picker", 2007, "Lyhyt ja napakka", False),
                ("fwn_500", 500, "Arctic Monkeys", "Balaclava", 2007, "Sähäkkä kitarariffi", False),
            ],
        ),
        (
            "car",
            "THE CAR",
            [
                ("car_100", 100, "Arctic Monkeys", "There'd Better Be a Mirrorball", 2022, "Elokuvamainen jousisovitus", False),
                ("car_200", 200, "Arctic Monkeys", "I Ain't Quite Where I Think I Am", 2022, "Funk-kitara", False),
                ("car_300", 300, "Arctic Monkeys", "Sculptures of Anything Goes", 2022, "Tumma syntetisaattori", False),
                ("car_400", 400, "Arctic Monkeys", "Body Paint", 2022, "Pianoballadi ja kitarasoolo", True),
                ("car_500", 500, "Arctic Monkeys", "Big Ideas", 2022, "Orkestraalinen", False),
            ],
        ),
        (
            "humbug",
            "HUMBUG",
            [
                ("hb_100", 100, "Arctic Monkeys", "Crying Lightning", 2009, "Psykedeelinen riffi", False),
                ("hb_200", 200, "Arctic Monkeys", "Cornerstone", 2009, "Tarinankerrontaa", False),
                ("hb_300", 300, "Arctic Monkeys", "My Propeller", 2009, "Avausraita", False),
                ("hb_400", 400, "Arctic Monkeys", "Pretty Visitors", 2009, "Urut ja tempo", False),
                ("hb_500", 500, "Arctic Monkeys", "Secret Door", 2009, "Melodinen loppu", False),
            ],
        ),
        (
            "wp",
            "DEBUT",
            [
                ("wp_100", 100, "Arctic Monkeys", "I Bet You Look Good on the Dancefloor", 2006, "Läpimurtohitti", False),
                ("wp_200", 200, "Arctic Monkeys", "Mardy Bum", 2006, "Yhteislaulu", False),
                ("wp_300", 300, "Arctic Monkeys", "Fake Tales of San Francisco", 2006, "Kitaraveto", False),
                ("wp_400", 400, "Arctic Monkeys", "When the Sun Goes Down", 2006, "Rauhallinen alku", False),
                ("wp_500", 500, "Arctic Monkeys", "A Certain Romance", 2006, "Päätösraita", False),
            ],
        ),
    ]
    categories = []
    for cat_id, cat_name, rows in cats:
        clues = []
        for cid, val, artist, title, year, hint, is_dd in rows:
            clues.append(
                {
                    "id": cid,
                    "value": val,
                    "artist": artist,
                    "title": title,
                    "year": year,
                    "hint": hint,
                    "daily_double": is_dd,
                    "audio": {
                        "type": "file",
                        "src": fixture_wav,
                        "start_sec": 0,
                        "end_sec": None,
                    },
                }
            )
        categories.append({"id": cat_id, "name": cat_name, "clues": clues})
    return {
        "title": "JEOPARTY",
        "subtitle": "Testilauta",
        "categories": categories,
    }


def _make_sample_board(
    num_categories: int = 3,
    clues_per_category: int = 4,
    *,
    unsorted: bool = False,
    daily_doubles: set[str] | None = None,
) -> dict[str, Any]:
    """Build a valid board JSON dictionary for isolated temporary-file tests."""
    dd_ids = daily_doubles or set()
    categories = []
    for c_idx in range(num_categories):
        clues = []
        indices = list(range(clues_per_category, 0, -1)) if unsorted else list(range(1, clues_per_category + 1))
        for r_idx in indices:
            val = r_idx * 100
            cid = f"cat{c_idx}_{val}"
            clues.append(
                {
                    "id": cid,
                    "value": val,
                    "artist": f"Artist {c_idx}-{val}",
                    "title": f"Song {c_idx}-{val}",
                    "year": 1990 + c_idx + r_idx,
                    "hint": f"Hint for {cid}",
                    "daily_double": cid in dd_ids,
                    "audio": {
                        "type": "demo",
                        "src": "",
                        "start_sec": 0,
                        "end_sec": 25,
                        "demo_pattern": c_idx * 10 + r_idx,
                    },
                }
            )
        categories.append(
            {
                "id": f"cat{c_idx}",
                "name": f"Category {c_idx}",
                "clues": clues,
            }
        )
    return {
        "title": "TESTI-JEOPARTY",
        "subtitle": "Automaattitestaus",
        "categories": categories,
    }


class JeopartyTestBase(unittest.TestCase):
    """Base fixture creating isolated temporary board, audio, and state files per test."""

    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self.tmpdir.name)
        self.board_path = self.tmp_path / "board.json"
        self.board_path.write_text(
            json.dumps(_make_default_fixture_board(), ensure_ascii=False),
            encoding="utf-8",
        )
        self.fixture_wav_path = self.tmp_path / "music" / "Arctic Monkeys - AM" / "01 - Do I Wanna Know_.wav"
        _write_silent_wav(self.fixture_wav_path, duration_sec=210, sample_rate=8000)
        self.state_path = self.tmp_path / "state.json"
        self.dl_index_path = self.tmp_path / "download_index.json"

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def make_engine(self, board_path: Path | None = None) -> GameEngine:
        return GameEngine(board_path or self.board_path, self.state_path, media_dir=self.tmp_path)

    def make_client(self, board_path: Path | None = None):
        app = create_app(
            board_path=board_path or self.board_path,
            state_path=self.state_path,
            download_index_path=self.dl_index_path,
            media_dir=self.tmp_path,
        )
        app.config["TESTING"] = True
        return app, app.test_client()


class TestBoardLoader(JeopartyTestBase):
    """1. Board loading, sorting, Daily Doubles, dynamic sizing, and schema validation."""

    def test_default_board_5x5_with_two_daily_doubles(self) -> None:
        starter = build_default_starter_board()
        self.assertEqual(starter["title"], "JEOPARTY")
        self.assertEqual(starter["max_clue_value"], 500)
        self.assertEqual(len(starter["categories"]), 5)
        starter_dds = [c["id"] for cat in starter["categories"] for c in cat["clues"] if c["daily_double"]]
        self.assertEqual(len(starter_dds), 2)

        board = load_board(self.board_path)
        self.assertEqual(board["title"], "JEOPARTY")
        self.assertEqual(board["max_clue_value"], 500)
        self.assertEqual(len(board["categories"]), 5)

        dd_clues = []
        for cat in board["categories"]:
            self.assertEqual(len(cat["clues"]), 5)
            values = [c["value"] for c in cat["clues"]]
            self.assertEqual(values, [100, 200, 300, 400, 500])
            for clue in cat["clues"]:
                if clue["daily_double"]:
                    dd_clues.append(clue["id"])

        self.assertEqual(len(dd_clues), 2)
        self.assertEqual(set(dd_clues), {"am_300", "car_400"})

        for cat in board["categories"]:
            for clue in cat["clues"]:
                if clue["audio"]["type"] != "demo":
                    self.assertIsNone(
                        clue["audio"]["end_sec"],
                        f"Expected full-track end_sec=None for {clue['id']}",
                    )
                    audio_file = self.tmp_path / clue["audio"]["src"].lstrip("/")
                    self.assertTrue(
                        audio_file.is_file(),
                        f"Missing audio file for {clue['id']}: {audio_file}",
                    )

        # Verify explicit end_sec=null preservation and file default end_sec=None
        custom_audio_board = self.tmp_path / "audio_end_sec.json"
        custom_audio_board.write_text(
            json.dumps(
                {
                    "categories": [
                        {
                            "id": "c1",
                            "name": "Test",
                            "clues": [
                                {
                                    "id": "file_omitted",
                                    "value": 100,
                                    "audio": {"type": "file", "src": "a.wav"},
                                },
                                {
                                    "id": "demo_null",
                                    "value": 200,
                                    "audio": {"type": "demo", "end_sec": None},
                                },
                                {
                                    "id": "demo_omitted",
                                    "value": 300,
                                    "audio": {"type": "demo"},
                                },
                            ],
                        }
                    ]
                }
            ),
            encoding="utf-8",
        )
        loaded_audio = load_board(custom_audio_board)
        clues_by_id = {c["id"]: c for c in loaded_audio["categories"][0]["clues"]}
        self.assertIsNone(clues_by_id["file_omitted"]["audio"]["end_sec"])
        self.assertIsNone(clues_by_id["demo_null"]["audio"]["end_sec"])
        self.assertEqual(clues_by_id["demo_omitted"]["audio"]["end_sec"], 30)

    def test_sorting_and_dynamic_sizing_support(self) -> None:
        custom_board_path = self.tmp_path / "custom_board.json"
        payload = _make_sample_board(3, 6, unsorted=True, daily_doubles={"cat1_600"})
        custom_board_path.write_text(json.dumps(payload), encoding="utf-8")

        board = load_board(custom_board_path)
        self.assertEqual(len(board["categories"]), 3)
        self.assertEqual(board["max_clue_value"], 600)
        for cat in board["categories"]:
            values = [c["value"] for c in cat["clues"]]
            self.assertEqual(values, [100, 200, 300, 400, 500, 600])

        engine = self.make_engine(custom_board_path)
        state = engine.get_state("host")
        self.assertEqual(state["max_clue_value"], 600)
        self.assertEqual(len(state["categories"]), 3)
        self.assertEqual(len(state["categories"][0]["clues"]), 6)

    def test_invalid_schema_rejection(self) -> None:
        bad_cases: list[Any] = [
            [],  # root not dict
            {"title": "Empty", "categories": []},  # empty categories
            {"title": "Bad cat", "categories": [{"id": "", "name": "A", "clues": []}]},
            {
                "categories": [
                    {"id": "dup", "name": "A", "clues": [{"id": "c1", "value": 100}]},
                    {"id": "dup", "name": "B", "clues": [{"id": "c2", "value": 100}]},
                ]
            },  # duplicate category id
            {
                "categories": [
                    {
                        "id": "cat1",
                        "name": "A",
                        "clues": [
                            {"id": "same", "value": 100},
                            {"id": "same", "value": 200},
                        ],
                    }
                ]
            },  # duplicate clue id
            {
                "categories": [
                    {"id": "cat1", "name": "A", "clues": [{"id": "c1", "value": -100}]}
                ]
            },  # negative value
            {
                "categories": [
                    {"id": "cat1", "name": "A", "clues": [{"id": "c1", "value": True}]}
                ]
            },  # boolean value
            {
                "categories": [
                    {
                        "id": "cat1",
                        "name": "A",
                        "clues": [{"id": "c1", "value": 100, "daily_double": "yes"}],
                    }
                ]
            },  # non-bool daily_double
            {
                "categories": [
                    {
                        "id": "cat1",
                        "name": "A",
                        "clues": [{"id": "c1", "value": 100, "audio": {"start_sec": -1}}],
                    }
                ]
            },  # negative audio start_sec
        ]

        for idx, bad_payload in enumerate(bad_cases):
            bad_path = self.tmp_path / f"bad_{idx}.json"
            bad_path.write_text(json.dumps(bad_payload), encoding="utf-8")
            with self.subTest(case=idx):
                with self.assertRaises(ValueError):
                    load_board(bad_path)

        malformed = self.tmp_path / "malformed.json"
        malformed.write_text("{not valid json", encoding="utf-8")
        with self.assertRaises(ValueError):
            load_board(malformed)

        with self.assertRaises(ValueError):
            load_board(self.tmp_path / "missing.json")


class TestAntiSpoiler(JeopartyTestBase):
    """2. Anti-spoiler guarantees for /api/state and /api/stream across public vs host views."""

    SECRET_STRINGS = [
        "505",
        "Fluorescent Adolescent",
        "Do I Wanna Know?",
        "Hypnoottinen bassokitarariffi",
        "Why'd You Only Call Me When You're High?",
        "Body Paint",
        "01 - Do I Wanna Know_.wav",
        ".wav",
    ]

    def _assert_no_spoilers_in_public_board(self, state: dict[str, Any]) -> None:
        for cat in state["categories"]:
            for clue in cat["clues"]:
                self.assertEqual(set(clue.keys()), {"id", "value", "played"})
                self.assertNotIn("artist", clue)
                self.assertNotIn("title", clue)
                self.assertNotIn("year", clue)
                self.assertNotIn("hint", clue)
                self.assertNotIn("daily_double", clue)

    def test_public_vs_host_state_and_sse_stream_spoilers(self) -> None:
        _, client = self.make_client()

        client.post("/api/teams", json={"name": "Kultakurkut"})
        client.post("/api/host/phase", json={"phase": "board"})

        # Board phase: default view=public must strip metadata; view=host includes it
        pub_resp = client.get("/api/state?view=public")
        self.assertEqual(pub_resp.status_code, 200)
        pub_state = pub_resp.get_json()
        self._assert_no_spoilers_in_public_board(pub_state)
        raw_pub_text = json.dumps(
            {
                "categories": pub_state["categories"],
                "active_clue": pub_state["active_clue"],
                "audio_state": pub_state["audio_state"],
                "events": [e.get("message") for e in pub_state.get("events", [])],
            },
            ensure_ascii=False,
        )
        for secret in self.SECRET_STRINGS:
            self.assertNotIn(secret, raw_pub_text)

        # Default omitted view parameter must also default to public
        default_resp = client.get("/api/state")
        self._assert_no_spoilers_in_public_board(default_resp.get_json())

        # Host view contains full board metadata & daily_double flags
        host_state = client.get("/api/state?view=host").get_json()
        host_clues = {c["id"]: c for cat in host_state["categories"] for c in cat["clues"]}
        self.assertEqual(host_clues["am_100"]["artist"], "Arctic Monkeys")
        self.assertEqual(host_clues["am_100"]["title"], "Do I Wanna Know?")
        self.assertTrue(host_clues["am_300"]["daily_double"])
        self.assertFalse(host_clues["am_100"]["daily_double"])

        # Select an unrevealed clue and inspect both /api/state and /api/stream
        client.post("/api/host/select-clue", json={"clue_id": "am_100"})

        pub_clue_state = client.get("/api/state?view=public").get_json()
        pub_ac = pub_clue_state["active_clue"]
        self.assertIsNotNone(pub_ac)
        self.assertNotIn("artist", pub_ac)
        self.assertNotIn("title", pub_ac)
        self.assertNotIn("year", pub_ac)
        self.assertNotIn("hint", pub_ac)
        self.assertNotIn("reveal", pub_ac)
        self.assertEqual(pub_ac["audio"]["src"], "/api/audio/am_100")

        # SSE /api/stream?view=public first event must also enforce anti-spoiler
        stream_resp = client.get("/api/stream?view=public", buffered=False)
        self.assertEqual(stream_resp.status_code, 200)
        try:
            first_chunk = next(stream_resp.response).decode("utf-8")
        finally:
            stream_resp.close()
        self.assertIn("event: state", first_chunk)
        data_line = [ln for ln in first_chunk.splitlines() if ln.startswith("data: ")][0]
        sse_state = json.loads(data_line[len("data: "):])
        self._assert_no_spoilers_in_public_board(sse_state)
        self.assertNotIn("artist", sse_state["active_clue"])
        self.assertNotIn("title", sse_state["active_clue"])
        self.assertNotIn("reveal", sse_state["active_clue"])
        self.assertEqual(sse_state["active_clue"]["audio"]["src"], "/api/audio/am_100")

        # Host view DOES contain active_clue artist/title/year/hint before reveal
        host_clue_state = client.get("/api/state?view=host").get_json()
        host_ac = host_clue_state["active_clue"]
        self.assertEqual(host_ac["artist"], "Arctic Monkeys")
        self.assertEqual(host_ac["title"], "Do I Wanna Know?")
        self.assertEqual(host_ac["year"], 2013)
        self.assertIn("bassokitarariffi", host_ac["hint"])

        # After reveal, public view exposes reveal.artist and reveal.title
        client.post("/api/host/reveal", json={})
        revealed_pub = client.get("/api/state?view=public").get_json()
        self._assert_no_spoilers_in_public_board(revealed_pub)
        rev = revealed_pub["active_clue"]["reveal"]
        self.assertEqual(rev["artist"], "Arctic Monkeys")
        self.assertEqual(rev["title"], "Do I Wanna Know?")
        self.assertEqual(rev["year"], 2013)
        self.assertIn("bassokitarariffi", rev["hint"])


class TestTeamsAndControl(JeopartyTestBase):
    """3. Team registration, duplicates, reconnect, PATCH edit, board control, DELETE."""

    def test_team_lifecycle_and_api(self) -> None:
        _, client = self.make_client()

        # Register Team 1
        r1 = client.post("/api/teams", json={"name": "Kultakurkut", "color": "#ff00aa"})
        self.assertEqual(r1.status_code, 200)
        t1 = r1.get_json()["team"]
        self.assertEqual(t1["name"], "Kultakurkut")
        self.assertEqual(t1["color"], "#FF00AA")
        self.assertEqual(r1.get_json()["state"]["board_control_team_id"], t1["id"])

        # Case-insensitive duplicate rejection
        dup = client.post("/api/teams", json={"name": "  kultakurkut "})
        self.assertEqual(dup.status_code, 400)
        self.assertFalse(dup.get_json()["ok"])

        # Register Team 2
        r2 = client.post("/api/teams", json={"name": "Basistit"})
        self.assertEqual(r2.status_code, 200)
        t2 = r2.get_json()["team"]
        self.assertNotEqual(t1["id"], t2["id"])

        # Reconnect by reconnect_id preserves id and updates optional color
        rec = client.post(
            "/api/teams",
            json={"name": "IgnoredName", "color": "#112233", "reconnect_id": t1["id"]},
        )
        self.assertEqual(rec.status_code, 200)
        t1_rec = rec.get_json()["team"]
        self.assertEqual(t1_rec["id"], t1["id"])
        self.assertEqual(t1_rec["name"], "Kultakurkut")
        self.assertEqual(t1_rec["color"], "#112233")

        # Host PATCH edit: name, color, score, score_delta
        patch_res = client.patch(
            f"/api/host/team/{t1['id']}",
            json={"name": "Kultaiset", "color": "#00FFCC", "score": 300},
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.get_json()["team"]["name"], "Kultaiset")
        self.assertEqual(patch_res.get_json()["team"]["score"], 300)

        delta_res = client.patch(
            f"/api/host/team/{t1['id']}",
            json={"score_delta": -100},
        )
        self.assertEqual(delta_res.status_code, 200)
        self.assertEqual(delta_res.get_json()["team"]["score"], 200)

        # Duplicate name rejected on PATCH too
        bad_patch = client.patch(
            f"/api/host/team/{t2['id']}",
            json={"name": "KULTAISET"},
        )
        self.assertEqual(bad_patch.status_code, 400)

        # Board control transfer
        ctrl_res = client.post("/api/host/board-control", json={"team_id": t2["id"]})
        self.assertEqual(ctrl_res.status_code, 200)
        self.assertEqual(ctrl_res.get_json()["state"]["board_control_team_id"], t2["id"])

        # Delete controlling team transfers board control cleanly to remaining team
        del_res = client.delete(f"/api/host/team/{t2['id']}")
        self.assertEqual(del_res.status_code, 200)
        state_after_del = del_res.get_json()["state"]
        self.assertEqual(len(state_after_del["teams"]), 1)
        self.assertEqual(state_after_del["board_control_team_id"], t1["id"])

    def test_http_buzz_tv_ready_cancel_clear_and_finished_ties(self) -> None:
        _, client = self.make_client()

        for route in ("/", "/tv", "/host", "/play"):
            resp = client.get(route)
            self.assertEqual(resp.status_code, 200)

        ready_res = client.post("/api/tv/ready", json={"ready": True})
        self.assertEqual(ready_res.status_code, 200)
        self.assertTrue(ready_res.get_json()["tv_audio_ready"])

        t1 = client.post("/api/teams", json={"name": "One"}).get_json()["team"]
        t2 = client.post("/api/teams", json={"name": "Two"}).get_json()["team"]
        client.post("/api/host/phase", json={"phase": "board"})
        client.post("/api/host/select-clue", json={"clue_id": "am_100"})
        client.post("/api/host/buzzers", json={"open": True})

        # Missing team_id -> 400
        self.assertEqual(client.post("/api/buzz", json={}).status_code, 400)
        # First buzz -> 200; second simultaneous/late buzz -> 409
        self.assertEqual(client.post("/api/buzz", json={"team_id": t1["id"]}).status_code, 200)
        late = client.post("/api/buzz", json={"team_id": t2["id"]})
        self.assertEqual(late.status_code, 409)
        self.assertEqual(late.get_json()["reason"], "already_buzzed")

        # Clear buzz without penalty and cancel clue without marking played
        self.assertEqual(client.post("/api/host/clear-buzz", json={}).status_code, 200)
        self.assertEqual(client.post("/api/host/cancel-clue", json={}).status_code, 200)
        st = client.get("/api/state?view=host").get_json()
        self.assertEqual(st["phase"], "board")
        self.assertEqual(st["played_clue_ids"], [])

        # Tie score ranking on finished phase
        client.patch(f"/api/host/team/{t1['id']}", json={"score": 300})
        client.patch(f"/api/host/team/{t2['id']}", json={"score": 300})
        fin = client.post("/api/host/phase", json={"phase": "finished"}).get_json()["state"]
        self.assertEqual([t["rank"] for t in fin["teams"]], [1, 1])


class TestBuzzerConcurrencyAndScoring(JeopartyTestBase):
    """4-7. Buzzer race condition, full/wrong/half scoring, steals, and lockouts."""

    def test_concurrent_buzzer_race_8_threads(self) -> None:
        engine = self.make_engine()
        teams = [engine.register_team(f"Team {i}") for i in range(8)]
        engine.set_phase("board")
        engine.select_clue("am_100")
        engine.control_audio("play")

        barrier = threading.Barrier(8)
        results: list[dict[str, Any]] = []
        results_lock = threading.Lock()

        def worker(tid: str) -> None:
            barrier.wait()
            res = engine.buzz(tid)
            with results_lock:
                results.append(res)

        threads = [threading.Thread(target=worker, args=(t["id"],)) for t in teams]
        for th in threads:
            th.start()
        for th in threads:
            th.join(timeout=5)

        self.assertEqual(len(results), 8)
        accepted = [r for r in results if r.get("accepted") is True]
        rejected = [r for r in results if r.get("accepted") is False]

        self.assertEqual(len(accepted), 1)
        self.assertEqual(len(rejected), 7)

        winner_name = accepted[0]["team"]["name"]
        for rej in rejected:
            self.assertEqual(rej["reason"], "already_buzzed")
            self.assertGreaterEqual(rej["delta_ms"], 1)
            self.assertEqual(rej["winner_team_name"], winner_name)

        state = engine.get_state("host")
        self.assertEqual(state["audio_state"]["status"], "paused")
        self.assertEqual(state["active_clue"]["status"], "buzzed")
        self.assertFalse(state["active_clue"]["buzzers_open"])
        self.assertEqual(state["active_clue"]["buzzed_team_id"], accepted[0]["team"]["id"])

    def test_full_scoring_control_transfer_reveal_and_played_marking(self) -> None:
        engine = self.make_engine()
        t1 = engine.register_team("Alpha")
        t2 = engine.register_team("Beta")
        self.assertEqual(engine.get_state()["board_control_team_id"], t1["id"])

        engine.set_phase("board")
        engine.select_clue("fwn_300")
        engine.control_audio("play")

        buzz_res = engine.buzz(t2["id"])
        self.assertTrue(buzz_res["accepted"])

        engine.judge("full")
        pub_state = engine.get_state("public")

        t2_view = next(t for t in pub_state["teams"] if t["id"] == t2["id"])
        self.assertEqual(t2_view["score"], 300)
        self.assertEqual(pub_state["board_control_team_id"], t2["id"])
        self.assertEqual(pub_state["active_clue"]["status"], "revealed")
        self.assertEqual(pub_state["active_clue"]["reveal"]["artist"], "Arctic Monkeys")
        self.assertEqual(pub_state["active_clue"]["reveal"]["title"], "Brianstorm")
        self.assertIn("fwn_300", pub_state["played_clue_ids"])
        self.assertEqual(pub_state["audio_state"]["status"], "paused")

        # Cannot re-select an already played clue
        engine.back_to_board()
        with self.assertRaises(ValueError):
            engine.select_clue("fwn_300")

    def test_wrong_answer_penalty_toggle_lockout_and_steal(self) -> None:
        engine = self.make_engine()
        t1 = engine.register_team("Alpha")
        t2 = engine.register_team("Beta")
        engine.set_phase("board")

        # Case A: negative_penalty=True (default)
        engine.select_clue("am_200")
        engine.control_audio("play")
        self.assertTrue(engine.buzz(t1["id"])["accepted"])

        engine.judge("wrong")
        st = engine.get_state("host")
        t1_score = next(t["score"] for t in st["teams"] if t["id"] == t1["id"])
        self.assertEqual(t1_score, -200)
        self.assertIn(t1["id"], st["active_clue"]["locked_out_team_ids"])
        self.assertEqual(st["active_clue"]["status"], "awaiting_resume")

        # Locked-out Team 1 cannot buzz before or after resume_steal
        self.assertEqual(engine.buzz(t1["id"])["reason"], "locked_out")
        engine.resume_steal()
        self.assertEqual(engine.buzz(t1["id"])["reason"], "locked_out")

        # Team 2 steals and wins full points
        self.assertTrue(engine.buzz(t2["id"])["accepted"])
        engine.judge("full")
        st = engine.get_state("host")
        t2_score = next(t["score"] for t in st["teams"] if t["id"] == t2["id"])
        self.assertEqual(t2_score, 200)
        self.assertEqual(st["board_control_team_id"], t2["id"])
        engine.back_to_board()

        # Case B: negative_penalty=False -> 0 penalty on wrong answer
        engine.update_settings(negative_penalty=False)
        engine.select_clue("am_100")
        engine.control_audio("play")
        self.assertTrue(engine.buzz(t1["id"])["accepted"])
        engine.judge("wrong")
        st_no_pen = engine.get_state("host")
        t1_score_after = next(t["score"] for t in st_no_pen["teams"] if t["id"] == t1["id"])
        self.assertEqual(t1_score_after, -200)  # unchanged
        self.assertEqual(st_no_pen["active_clue"]["last_judgment"]["points_delta"], 0)
        self.assertIn(t1["id"], st_no_pen["active_clue"]["locked_out_team_ids"])

    def test_half_scoring_steal_sum_and_immediate_reveal(self) -> None:
        engine = self.make_engine()
        t1 = engine.register_team("Alpha")
        t2 = engine.register_team("Beta")
        engine.set_phase("board")

        # Part A: Half (+50%) -> resume_steal -> Team 2 gets full (remaining 50%)
        engine.select_clue("fwn_500")
        engine.control_audio("play")
        self.assertTrue(engine.buzz(t1["id"])["accepted"])
        engine.judge("half")

        mid = engine.get_state("host")
        self.assertEqual(next(t["score"] for t in mid["teams"] if t["id"] == t1["id"]), 250)
        self.assertTrue(mid["active_clue"]["half_awarded"])
        self.assertEqual(mid["active_clue"]["remaining_points"], 250)
        self.assertIn(t1["id"], mid["active_clue"]["locked_out_team_ids"])
        self.assertEqual(mid["active_clue"]["status"], "awaiting_resume")

        engine.resume_steal()
        self.assertEqual(engine.buzz(t1["id"])["reason"], "locked_out")
        self.assertTrue(engine.buzz(t2["id"])["accepted"])

        # Cannot award half twice on the same clue
        with self.assertRaises(ValueError):
            engine.judge("half")

        engine.judge("full")
        done = engine.get_state("host")
        t1_s = next(t["score"] for t in done["teams"] if t["id"] == t1["id"])
        t2_s = next(t["score"] for t in done["teams"] if t["id"] == t2["id"])
        self.assertEqual(t1_s, 250)
        self.assertEqual(t2_s, 250)
        self.assertEqual(t1_s + t2_s, 500)
        self.assertEqual(done["board_control_team_id"], t2["id"])
        engine.back_to_board()

        # Part B: Host clicks reveal immediately after half
        engine.select_clue("fwn_400")
        engine.control_audio("play")
        self.assertTrue(engine.buzz(t1["id"])["accepted"])
        engine.judge("half")
        # Team 2 still had board control before reveal; reveal transfers control to half-winner (Team 1)
        engine.reveal_clue()

        rev_pub = engine.get_state("public")
        self.assertEqual(rev_pub["active_clue"]["status"], "revealed")
        self.assertIn("fwn_400", rev_pub["played_clue_ids"])
        self.assertEqual(rev_pub["board_control_team_id"], t1["id"])
        self.assertEqual(rev_pub["active_clue"]["reveal"]["artist"], "Arctic Monkeys")
        self.assertEqual(rev_pub["active_clue"]["reveal"]["title"], "Teddy Picker")
        self.assertEqual(next(t["score"] for t in rev_pub["teams"] if t["id"] == t1["id"]), 450)


class TestDailyDoublePersistenceAndReset(JeopartyTestBase):
    """8-10. Daily Double, Persistence across restarts, Reset, and Reload Board."""

    def test_daily_double_bounds_blocking_timer_and_judgments(self) -> None:
        engine = self.make_engine()
        t1 = engine.register_team("Alpha")
        t2 = engine.register_team("Beta")

        # Give Team 1 a negative score to verify DD still allows up to max_clue_value (500)
        engine.update_team(t1["id"], score=-300)
        engine.set_phase("board")
        engine.select_clue("am_300")  # Daily Double

        st = engine.get_state("host")
        ac = st["active_clue"]
        self.assertTrue(ac["is_daily_double"])
        self.assertEqual(ac["status"], "daily_double_wager")
        self.assertEqual(ac["daily_double_team_id"], t1["id"])
        self.assertEqual(ac["wager_min"], 100)
        self.assertEqual(ac["wager_max"], 500)
        self.assertEqual(st["sfx_event"]["type"], "daily_double")

        # Non-DD and DD teams cannot buzz, and buzzers cannot be opened manually
        self.assertEqual(engine.buzz(t2["id"])["reason"], "daily_double")
        self.assertEqual(engine.buzz(t1["id"])["reason"], "daily_double")
        with self.assertRaises(ValueError):
            engine.set_buzzers_open(True)

        # Wager bounds validation
        for bad_wager in (99, 501, 0, -100, True, "abc"):
            with self.assertRaises(ValueError):
                engine.set_daily_double_wager(bad_wager)  # type: ignore[arg-type]

        # Valid wager + timer + full judgment
        engine.set_daily_double_wager(450)
        engine.start_daily_double_timer()
        st_timer = engine.get_state("host")
        self.assertIsNotNone(st_timer["active_clue"]["answer_deadline"])
        self.assertGreater(st_timer["active_clue"]["answer_deadline"], time.time())

        engine.judge("full")
        after_full = engine.get_state("host")
        self.assertEqual(next(t["score"] for t in after_full["teams"] if t["id"] == t1["id"]), 150)  # -300 + 450
        self.assertEqual(after_full["active_clue"]["status"], "revealed")
        self.assertIn("am_300", after_full["played_clue_ids"])
        engine.back_to_board()

        # Second DD clue: Team 1 has score 900 (> max_clue_value 500), test half and wrong on DD
        engine.update_team(t1["id"], score=900)
        engine.select_clue("car_400")  # Daily Double
        st2 = engine.get_state("host")
        self.assertEqual(st2["active_clue"]["wager_max"], 900)
        with self.assertRaises(ValueError):
            engine.set_daily_double_wager(901)
        engine.set_daily_double_wager(800, team_id=t1["id"])
        engine.judge("half")
        after_half = engine.get_state("host")
        self.assertEqual(next(t["score"] for t in after_half["teams"] if t["id"] == t1["id"]), 1300)  # 900 + 400
        self.assertEqual(after_half["active_clue"]["status"], "revealed")
        engine.back_to_board()

        # Verify DD wrong judgment on a custom board DD clue
        dd_board = self.tmp_path / "dd_board.json"
        dd_board.write_text(json.dumps(_make_sample_board(2, 3, daily_doubles={"cat0_200"})), encoding="utf-8")
        dd_state = self.tmp_path / "dd_state.json"
        eng2 = GameEngine(dd_board, dd_state)
        ta = eng2.register_team("Solo")
        eng2.update_team(ta["id"], score=400)
        eng2.set_phase("board")
        eng2.select_clue("cat0_200")
        eng2.set_daily_double_wager(250)
        eng2.judge("wrong")
        s_wrong = eng2.get_state("host")
        self.assertEqual(s_wrong["teams"][0]["score"], 150)
        self.assertEqual(s_wrong["active_clue"]["status"], "revealed")
        self.assertIn("cat0_200", s_wrong["played_clue_ids"])

    def test_persistence_across_engine_restart(self) -> None:
        eng1 = self.make_engine()
        t1 = eng1.register_team("Kultakurkut", color="#FFCC00")
        t2 = eng1.register_team("Hopeat", color="#38BDF8")
        eng1.set_tv_audio_ready(True)
        eng1.update_settings(negative_penalty=False, answer_timer_sec=17)
        eng1.set_phase("board")
        eng1.select_clue("am_200")
        eng1.control_audio("volume", volume=0.45)
        eng1.control_audio("play")
        eng1.buzz(t2["id"])
        eng1.judge("full")
        eng1.back_to_board()
        eng1.update_team(t1["id"], score=150)

        # Fresh engine instance reading only from state_path
        eng2 = GameEngine(self.board_path, self.state_path)
        st = eng2.get_state("host")

        self.assertEqual(st["phase"], "board")
        self.assertTrue(st["tv_audio_ready"])
        self.assertEqual(st["settings"], {"negative_penalty": False, "answer_timer_sec": 17, "language": "fi"})
        self.assertEqual(st["played_clue_ids"], ["am_200"])
        self.assertEqual(st["board_control_team_id"], t2["id"])
        self.assertAlmostEqual(st["audio_state"]["volume"], 0.45, places=2)
        scores = {t["id"]: t["score"] for t in st["teams"]}
        self.assertEqual(scores, {t1["id"]: 150, t2["id"]: 200})

    def test_reset_game_keep_and_clear_teams_and_reload_board(self) -> None:
        engine = self.make_engine()
        t1 = engine.register_team("Alpha")
        t2 = engine.register_team("Beta")
        engine.set_phase("board")
        engine.select_clue("am_100")
        engine.control_audio("play")
        engine.buzz(t2["id"])
        engine.judge("full")
        engine.back_to_board()

        # Reset keeping teams: scores zeroed, played clues cleared, phase -> lobby
        engine.reset_game(keep_teams=True)
        st_keep = engine.get_state("host")
        self.assertEqual(st_keep["phase"], "lobby")
        self.assertEqual(st_keep["played_clue_ids"], [])
        self.assertIsNone(st_keep["active_clue"])
        self.assertEqual(st_keep["audio_state"]["status"], "stopped")
        self.assertEqual(len(st_keep["teams"]), 2)
        self.assertTrue(all(t["score"] == 0 for t in st_keep["teams"]))
        self.assertEqual(st_keep["board_control_team_id"], t1["id"])

        # Play a clue, then reset clearing teams
        engine.set_phase("board")
        engine.select_clue("am_200")
        engine.control_audio("play")
        engine.buzz(t1["id"])
        engine.judge("full")
        engine.reset_game(keep_teams=False)
        st_clear = engine.get_state("host")
        self.assertEqual(st_clear["phase"], "lobby")
        self.assertEqual(st_clear["teams"], [])
        self.assertIsNone(st_clear["board_control_team_id"])
        self.assertEqual(st_clear["played_clue_ids"], [])

        # reload_board(): updates clue metadata and removes stale active/played clue IDs
        engine.register_team("Gamma")
        engine.set_phase("board")
        engine.select_clue("am_100")
        engine.reveal_clue()
        engine.back_to_board()
        engine.select_clue("am_200")

        updated_board = _make_sample_board(2, 2)
        updated_board["title"] = "UUSI LAUTA"
        updated_board["categories"][0]["clues"][0]["id"] = "am_100"
        updated_board["categories"][0]["clues"][0]["artist"] = "Updated Artist"
        # am_200 is intentionally omitted to verify safe active clue cleanup
        self.board_path.write_text(json.dumps(updated_board), encoding="utf-8")

        engine.reload_board()
        st_reloaded = engine.get_state("host")
        self.assertEqual(st_reloaded["board_title"], "UUSI LAUTA")
        self.assertEqual(st_reloaded["played_clue_ids"], ["am_100"])
        self.assertEqual(st_reloaded["phase"], "board")
        self.assertIsNone(st_reloaded["active_clue"])
        self.assertEqual(st_reloaded["categories"][0]["clues"][0]["artist"], "Updated Artist")


class TestAudioStreaming(JeopartyTestBase):
    """11. Spoiler-free local WAV audio streaming, Range requests, path traversal, and action tracking."""

    def test_audio_streaming_gate_range_traversal_and_actions(self) -> None:
        _, client = self.make_client()
        client.post("/api/teams", json={"name": "Monkeys"})
        client.post("/api/host/phase", json={"phase": "board"})

        # Before clue is active or played -> 403 anti-spoiler
        blocked = client.get("/api/audio/am_100")
        self.assertEqual(blocked.status_code, 403)
        blocked.close()

        # Host preview parameter bypasses active gate safely
        preview_resp = client.get("/api/audio/am_100?preview=host", headers={"Range": "bytes=0-15"})
        self.assertEqual(preview_resp.status_code, 206)
        preview_data = preview_resp.get_data()
        preview_resp.close()
        self.assertTrue(preview_data.startswith(b"RIFF"))

        # Select clue and play -> public view masks local .wav filename to /api/audio/am_100
        client.post("/api/host/select-clue", json={"clue_id": "am_100"})
        play_resp = client.post("/api/host/audio", json={"action": "play"})
        self.assertEqual(play_resp.status_code, 200)
        self.assertEqual(play_resp.get_json()["state"]["audio_state"]["action"], "play")

        pub_state = client.get("/api/state?view=public").get_json()
        self.assertEqual(pub_state["active_clue"]["audio"]["src"], "/api/audio/am_100")
        self.assertEqual(pub_state["audio_state"]["audio"]["src"], "/api/audio/am_100")
        self.assertNotIn(".wav", json.dumps(pub_state))

        # HTTP Range request on active clue returns 206 Partial Content + valid WAV header
        wav_resp = client.get("/api/audio/am_100", headers={"Range": "bytes=0-43"})
        self.assertEqual(wav_resp.status_code, 206)
        self.assertEqual(wav_resp.headers.get("Accept-Ranges"), "bytes")
        self.assertTrue(
            wav_resp.mimetype.startswith("audio/"),
            f"Unexpected mimetype: {wav_resp.mimetype}",
        )
        wav_header = wav_resp.get_data()
        wav_resp.close()
        self.assertEqual(len(wav_header), 44)
        self.assertEqual(wav_header[:4], b"RIFF")
        self.assertEqual(wav_header[8:12], b"WAVE")

        # Pause -> restart action tracking (ensures restart from paused reports action='restart')
        pause_resp = client.post("/api/host/audio", json={"action": "pause"})
        self.assertEqual(pause_resp.get_json()["state"]["audio_state"]["action"], "pause")
        restart_resp = client.post("/api/host/audio", json={"action": "restart"})
        restart_audio = restart_resp.get_json()["state"]["audio_state"]
        self.assertEqual(restart_audio["action"], "restart")
        self.assertEqual(restart_audio["status"], "playing")
        self.assertIsNotNone(restart_audio["duration_sec"])
        self.assertGreater(restart_audio["duration_sec"], 200)

        # Quick skip (+15s, -10s) and direct seek track logical position_sec cleanly
        client.post("/api/host/audio", json={"action": "pause"})
        seek_resp = client.post("/api/host/audio", json={"action": "seek", "seek_sec": 30})
        self.assertEqual(seek_resp.status_code, 200)
        seek_audio = seek_resp.get_json()["state"]["audio_state"]
        self.assertEqual(seek_audio["action"], "seek")
        self.assertAlmostEqual(seek_audio["position_sec"], 30.0, places=2)

        fwd_resp = client.post("/api/host/audio", json={"action": "skip", "delta_sec": 15})
        self.assertEqual(fwd_resp.status_code, 200)
        fwd_audio = fwd_resp.get_json()["state"]["audio_state"]
        self.assertEqual(fwd_audio["action"], "seek")
        self.assertAlmostEqual(fwd_audio["position_sec"], 45.0, places=2)

        back_resp = client.post("/api/host/audio", json={"action": "skip", "delta_sec": -10})
        self.assertEqual(back_resp.status_code, 200)
        self.assertAlmostEqual(back_resp.get_json()["state"]["audio_state"]["position_sec"], 35.0, places=2)

        # Host preview endpoint serves WAV bytes and rejects traversal
        host_preview = client.get(
            "/api/host/preview-audio?src=music/Arctic%20Monkeys%20-%20AM/01%20-%20Do%20I%20Wanna%20Know_.wav",
            headers={"Range": "bytes=0-15"},
        )
        self.assertEqual(host_preview.status_code, 206)
        preview_bytes = host_preview.get_data()
        host_preview.close()
        self.assertTrue(preview_bytes.startswith(b"RIFF"))

        bad_preview = client.get("/api/host/preview-audio?src=../app.py")
        self.assertEqual(bad_preview.status_code, 404)
        bad_preview.close()

        # Path traversal attempt is rejected with 404
        traversal_board = _make_sample_board(1, 1)
        traversal_board["categories"][0]["clues"][0]["audio"] = {
            "type": "file",
            "src": "../haluatko-insinooriksi/app.py",
            "start_sec": 0,
            "end_sec": 30,
        }
        trav_path = self.tmp_path / "trav_board.json"
        trav_path.write_text(json.dumps(traversal_board), encoding="utf-8")
        _, trav_client = self.make_client(board_path=trav_path)
        trav_client.post("/api/host/phase", json={"phase": "board"})
        trav_client.post("/api/host/select-clue", json={"clue_id": "cat0_100"})
        trav_resp = trav_client.get("/api/audio/cat0_100")
        self.assertEqual(trav_resp.status_code, 404)
        trav_resp.close()

    def test_moved_audio_file_fallback_ambiguity_and_traversal_safety(self) -> None:
        media_root = self.tmp_path / "moved_media"
        folder_a = media_root / "music" / "FolderA"
        folder_b = media_root / "music" / "FolderB"
        folder_c = media_root / "music" / "FolderC"
        folder_a.mkdir(parents=True)
        folder_b.mkdir(parents=True)
        folder_c.mkdir(parents=True)

        # Create a tiny valid CBR MP3 and move it from FolderA -> FolderB while board still points to FolderA
        frame = bytes([0xFF, 0xFB, 0x90, 0x00]) + (b"\x00" * (417 - 4))
        moved_file = folder_b / "Moved - Track.mp3"
        moved_file.write_bytes(frame * 50)

        board_data = _make_sample_board(1, 1)
        board_data["categories"][0]["clues"][0]["audio"] = {
            "type": "file",
            "src": "music/FolderA/Moved - Track.mp3",
            "start_sec": 0,
            "end_sec": None,
        }
        moved_board = self.tmp_path / "moved_board.json"
        moved_board.write_text(json.dumps(board_data), encoding="utf-8")
        engine = GameEngine(moved_board, self.tmp_path / "moved_state.json", media_dir=media_root)

        # Resolves moved file for preview, duration probe, and active clue playback
        resolved_preview = engine.resolve_preview_audio_path("music/FolderA/Moved - Track.mp3", media_root)
        self.assertEqual(resolved_preview, moved_file.resolve())

        dur = engine._resolve_clue_duration_locked(board_data["categories"][0]["clues"][0]["audio"])
        self.assertIsNotNone(dur)
        self.assertGreater(dur, 1.0)

        engine.set_phase("board")
        engine.select_clue("cat0_100")
        resolved_clue = engine.resolve_clue_audio_path("cat0_100", media_root)
        self.assertEqual(resolved_clue, moved_file.resolve())
        st = engine.get_state("host")
        self.assertIsNotNone(st["audio_state"]["duration_sec"])

        # Ambiguous duplicates across two subfolders must fail rather than guessing
        (folder_b / "Dup.mp3").write_bytes(frame * 10)
        (folder_c / "Dup.mp3").write_bytes(frame * 10)
        with self.assertRaises(FileNotFoundError):
            engine.resolve_preview_audio_path("music/FolderA/Dup.mp3", media_root)

        # Path traversal must raise ValueError and never fall back to music/ search
        with self.assertRaises(ValueError):
            engine.resolve_preview_audio_path("../Moved - Track.mp3", media_root)
        with self.assertRaises(ValueError):
            engine.resolve_preview_audio_path("music/../../Moved - Track.mp3", media_root)


class TestBoardEditorAndAudioScanner(JeopartyTestBase):
    """12. In-browser board editor API, local audio folder scanner, and metadata parsing."""

    def test_audio_scanner_and_board_config_persistence(self) -> None:
        _, client = self.make_client()

        scan_resp = client.get("/api/host/audio-files")
        self.assertEqual(scan_resp.status_code, 200)
        scan_data = scan_resp.get_json()
        self.assertTrue(scan_data["ok"])
        files = scan_data["files"]
        self.assertGreaterEqual(len(files), 1)

        do_i = next(
            (f for f in files if f["filename"] == "01 - Do I Wanna Know_.wav"),
            None,
        )
        self.assertIsNotNone(do_i)
        self.assertEqual(do_i["guessed_artist"], "Arctic Monkeys")
        self.assertEqual(do_i["guessed_title"], "Do I Wanna Know?")
        self.assertGreater(do_i["duration_sec"], 200)

        # Category subfolder must not override "Artist - Title" in the filename
        cat_track = self.tmp_path / "music" / "2010 Pop" / "Avicii - Wake Me Up.wav"
        _write_silent_wav(cat_track, duration_sec=5, sample_rate=8000)
        cat_plain = self.tmp_path / "music" / "Leffat" / "Cornfield Chase.wav"
        _write_silent_wav(cat_plain, duration_sec=5, sample_rate=8000)
        rescan = client.get("/api/host/audio-files").get_json()["files"]
        avicii = next((f for f in rescan if f["filename"] == "Avicii - Wake Me Up.wav"), None)
        self.assertIsNotNone(avicii)
        self.assertEqual(avicii["guessed_artist"], "Avicii")
        self.assertEqual(avicii["guessed_title"], "Wake Me Up")
        cornfield = next((f for f in rescan if f["filename"] == "Cornfield Chase.wav"), None)
        self.assertIsNotNone(cornfield)
        self.assertEqual(cornfield["guessed_artist"], "")
        self.assertEqual(cornfield["guessed_title"], "Cornfield Chase")

        cfg_resp = client.get("/api/host/board-config")
        self.assertEqual(cfg_resp.status_code, 200)
        cfg_data = cfg_resp.get_json()
        self.assertTrue(cfg_data["ok"])
        self.assertEqual(len(cfg_data["board"]["categories"]), 5)

        updated_board = _make_sample_board(2, 2, daily_doubles={"cat0_100"})
        updated_board["title"] = "OMA MUSAVISA"
        updated_board["categories"][0]["clues"][0]["artist"] = "Arctic Monkeys"
        updated_board["categories"][0]["clues"][0]["title"] = "Do I Wanna Know?"
        updated_board["categories"][0]["clues"][0]["audio"] = {
            "type": "file",
            "src": do_i["path"],
            "start_sec": 15,
            "end_sec": None,
        }

        save_resp = client.post("/api/host/board-config", json={"board": updated_board})
        self.assertEqual(save_resp.status_code, 200)
        save_data = save_resp.get_json()
        self.assertTrue(save_data["ok"])
        self.assertEqual(save_data["state"]["board_title"], "OMA MUSAVISA")
        self.assertEqual(len(save_data["state"]["categories"]), 2)

        # Persisted on disk and survives reload
        reloaded = load_board(self.board_path)
        self.assertEqual(reloaded["title"], "OMA MUSAVISA")
        self.assertEqual(reloaded["categories"][0]["clues"][0]["audio"]["start_sec"], 15)

        # Reject invalid board edits without corrupting board.json
        bad_resp = client.post("/api/host/board-config", json={"board": {"title": "Bad", "categories": []}})
        self.assertEqual(bad_resp.status_code, 400)
        self.assertFalse(bad_resp.get_json()["ok"])

        # Auto-generate board endpoint creates a valid 5-category draft from music/
        gen_resp = client.post("/api/host/generate-board", json={})
        self.assertEqual(gen_resp.status_code, 200)
        gen_data = gen_resp.get_json()
        self.assertTrue(gen_data["ok"])
        self.assertGreaterEqual(len(gen_data["board"]["categories"]), 1)

    def test_auto_create_music_dir_and_board_json_on_startup(self) -> None:
        fresh_root = self.tmp_path / "fresh_clone"
        fresh_root.mkdir()
        missing_board = fresh_root / "data" / "board.json"
        missing_state = fresh_root / "data" / "state.json"

        # Empty media_dir (no music files): auto-creates music/, data/, and starter 5x5 demo board.json
        engine_empty = GameEngine(missing_board, missing_state, media_dir=fresh_root)
        self.assertTrue((fresh_root / "music").is_dir())
        self.assertTrue(missing_board.is_file())
        st_empty = engine_empty.get_state("host")
        self.assertEqual(len(st_empty["categories"]), 5)
        self.assertEqual(sum(len(c["clues"]) for c in st_empty["categories"]), 25)

        # Populated media_dir with no board.json: auto-creates board.json wired to music/
        populated_root = self.tmp_path / "populated_media"
        for idx in range(5):
            _write_silent_wav(
                populated_root / "music" / f"Cat{idx}" / f"Artist {idx} - Song {idx}.wav",
                duration_sec=2,
                sample_rate=8000,
            )
        populated_board = populated_root / "data" / "board.json"
        populated_state = populated_root / "data" / "state.json"
        engine_music = GameEngine(populated_board, populated_state, media_dir=populated_root)
        self.assertTrue(populated_board.is_file())
        st_music = engine_music.get_state("host")
        self.assertEqual(len(st_music["categories"]), 5)
        first_src = st_music["categories"][0]["clues"][0]["audio"]["src"]
        self.assertTrue(first_src.startswith("music/"))


class TestUiChecklistAndSecurity(JeopartyTestBase):
    """12. Pre-launch security headers, semantic HTML, script hygiene, and JS/DOM ID integrity."""

    def test_security_headers_semantic_html_and_dom_ids(self) -> None:
        _, client = self.make_client()

        page_specs = [
            ("/", "launcher.js", set(), True),
            ("/tv", "tv.js", set(), True),
            ("/host", "host.js", {"goToPodiumBtn"}, False),
            ("/play", "play.js", set(), False),
        ]

        for route, js_filename, dynamic_ids, expects_qr in page_specs:
            with self.subTest(route=route):
                resp = client.get(route)
                self.assertEqual(resp.status_code, 200)
                self.assertEqual(resp.headers.get("X-Content-Type-Options"), "nosniff")
                self.assertEqual(resp.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin")
                self.assertEqual(resp.headers.get("X-Frame-Options"), "SAMEORIGIN")

                csp = resp.headers.get("Content-Security-Policy", "")
                self.assertIn("script-src 'self'", csp)
                self.assertNotIn("'unsafe-inline'", csp.split("script-src")[1].split(";")[0])

                html = resp.get_data(as_text=True)
                self.assertEqual(len(re.findall(r"<h1\b", html)), 1, f"{route} must have single <h1>")
                self.assertEqual(len(re.findall(r"<main\b", html)), 1, f"{route} must have single <main>")
                self.assertNotIn("user-scalable=no", html)
                if expects_qr:
                    self.assertIn("/static/js/qrcode.js", html)

                # Zero inline <script> bodies & zero external CDN <link>/<script>
                for attrs, body in re.findall(r"<script\b([^>]*)>(.*?)</script>", html, flags=re.DOTALL):
                    self.assertIn("src=", attrs, f"{route} contains inline <script>")
                    self.assertIn("defer", attrs, f"{route} script missing defer: {attrs}")
                    self.assertEqual(body.strip(), "")
                    self.assertNotIn("http://", attrs)
                    self.assertNotIn("https://", attrs)

                for href in re.findall(r"<link\b[^>]*href=[\"']([^\"']+)[\"']", html):
                    self.assertFalse(href.startswith(("http://", "https://")), f"External link in {route}: {href}")

                html_ids = set(re.findall(r'\bid=["\']([^"\']+)["\']', html))
                js_src = (PROJECT_ROOT / "static" / "js" / js_filename).read_text(encoding="utf-8")
                js_ids = set(re.findall(r"(?:document\.getElementById|\$)\(['\"]([^'\"]+)['\"]\)", js_src))
                missing = js_ids - html_ids - dynamic_ids
                self.assertEqual(missing, set(), f"Missing DOM IDs for {js_filename} in {route}: {missing}")


class TestMediaDownloaderAndMp3(JeopartyTestBase):
    """13. URL validation, YouTube metadata cleanup, MP3 duration probing, and download endpoints."""

    def test_validate_media_url_and_metadata_cleanup(self) -> None:
        from media_downloader import clean_youtube_metadata, sanitize_segment, validate_media_url

        self.assertEqual(
            validate_media_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        )
        for bad_url in [
            "",
            "file:///etc/passwd",
            "ftp://example.com/song.mp3",
            "http://localhost:5000/test",
            "http://127.0.0.1:8080/a",
            "http://192.168.1.10/song",
            "https://mybox.local/music",
        ]:
            with self.subTest(bad_url=bad_url):
                with self.assertRaises(ValueError):
                    validate_media_url(bad_url)

        self.assertEqual(sanitize_segment("Rock / Pop: *Hits*.."), "Rock Pop Hits")

        meta1 = clean_youtube_metadata(
            {
                "id": "abc123",
                "title": "Arctic Monkeys - Do I Wanna Know? (Official Video) [4K Remastered]",
                "uploader": "ArcticMonkeysVEVO",
                "release_date": "20130619",
                "duration": 272.4,
            }
        )
        self.assertEqual(meta1["artist"], "Arctic Monkeys")
        self.assertEqual(meta1["title"], "Do I Wanna Know?")
        self.assertEqual(meta1["year"], 2013)
        self.assertEqual(meta1["duration_sec"], 272.4)

        meta2 = clean_youtube_metadata(
            {
                "id": "xyz789",
                "artist": "PMMP",
                "track": "Rusketusraidat (Live at Tavastia)",
                "uploader": "PMMP - Topic",
                "upload_date": "20200501",
                "duration": 185,
            }
        )
        self.assertEqual(meta2["artist"], "PMMP")
        self.assertEqual(meta2["title"], "Rusketusraidat")
        self.assertEqual(meta2["year"], 2020)

    def test_probe_mp3_duration_sec_cbr(self) -> None:
        from game_engine import _probe_audio_duration_sec

        # Synthesize MPEG-1 Layer III 128 kbps 44100 Hz CBR frames: header 0xFF 0xFB 0x90 0x00 (417 bytes/frame, ~26.12 ms/frame)
        # 100 frames => 41,700 bytes => ~2.61 s
        frame_header = bytes([0xFF, 0xFB, 0x90, 0x00])
        frame = frame_header + (b"\x00" * (417 - 4))
        id3 = b"ID3\x03\x00\x00\x00\x00\x00\x0a" + (b"\x00" * 10)
        mp3_path = self.tmp_path / "sample.mp3"
        mp3_path.write_bytes(id3 + (frame * 100))

        dur = _probe_audio_duration_sec(mp3_path)
        self.assertIsNotNone(dur)
        self.assertAlmostEqual(dur, 2.61, delta=0.1)

    def test_search_playlist_download_reuse_duration_limit_and_batch_job(self) -> None:
        from media_downloader import MediaDownloader

        isolated_root = self.tmp_path / "media_sandbox"
        isolated_dl = MediaDownloader(isolated_root, index_path=self.dl_index_path)

        class FakeYDL:
            def __init__(self, opts):
                self.opts = opts

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def extract_info(self, target, download=False):
                if target.startswith("ytsearch"):
                    return {
                        "entries": [
                            {
                                "id": "vid_001",
                                "url": "https://www.youtube.com/watch?v=vid_001",
                                "title": "Leevi and the Leavings - Teuvo, maanteiden kuningas (Official Audio)",
                                "uploader": "Leevi - Topic",
                                "duration": 248,
                            },
                            {
                                "id": "vid_long",
                                "url": "https://www.youtube.com/watch?v=vid_long",
                                "title": "Long Mix",
                                "duration": 1800,
                            },
                        ]
                    }
                if "list=" in target:
                    return {
                        "title": "Suomirock-klassikot",
                        "entries": [
                            {
                                "id": "vid_001",
                                "title": "Leevi and the Leavings - Teuvo, maanteiden kuningas",
                                "duration": 248,
                            },
                            {
                                "id": "vid_002",
                                "title": "Eppu Normaali - Murheellisten laulujen maa",
                                "duration": 265,
                            },
                        ],
                    }
                if "vid_long" in target:
                    return {"id": "vid_long", "title": "Long Mix", "duration": 1200}
                if "vid_002" in target:
                    return {
                        "id": "vid_002",
                        "title": "Eppu Normaali - Murheellisten laulujen maa",
                        "release_year": 1982,
                        "duration": 265,
                        "extractor_key": "Youtube",
                    }
                return {
                    "id": "vid_001",
                    "title": "Leevi and the Leavings - Teuvo, maanteiden kuningas",
                    "release_year": 1988,
                    "duration": 248,
                    "extractor_key": "Youtube",
                }

            def download(self, urls):
                outtmpl = self.opts["outtmpl"]
                mp3_file = Path(outtmpl.replace(".%(ext)s", ".mp3"))
                mp3_file.write_bytes(bytes([0xFF, 0xFB, 0x90, 0x00]) + b"\x00" * 512)

        fake_mod = type("FakeYtDlpModule", (), {"YoutubeDL": FakeYDL})

        with (
            mock.patch("media_downloader._import_yt_dlp", return_value=fake_mod),
            mock.patch("media_downloader.resolve_ffmpeg_location", return_value="ffmpeg"),
            mock.patch("app.MediaDownloader", return_value=isolated_dl),
        ):
            _, client = self.make_client()

            st = client.get("/api/host/media/status").get_json()
            self.assertTrue(st["ok"])
            self.assertTrue(st["available"])

            sr = client.get("/api/host/media/search?q=teuvo").get_json()
            self.assertTrue(sr["ok"])
            self.assertEqual(len(sr["results"]), 2)
            self.assertEqual(sr["results"][0]["clean_title"], "Teuvo, maanteiden kuningas")
            self.assertTrue(sr["results"][1]["too_long"])

            # Single download
            dl1 = client.post(
                "/api/host/media/download",
                json={"url": "https://www.youtube.com/watch?v=vid_001", "category_name": "Suomirock"},
            )
            self.assertEqual(dl1.status_code, 200)
            t1 = dl1.get_json()["track"]
            self.assertEqual(t1["path"], "music/Suomirock/Leevi and the Leavings - Teuvo, maanteiden kuningas.mp3")
            self.assertFalse(t1["reused"])
            self.assertTrue((isolated_root / t1["path"]).is_file())

            # Duplicate download reuses existing MP3 without re-downloading
            dl2 = client.post(
                "/api/host/media/download",
                json={"url": "https://www.youtube.com/watch?v=vid_001", "category_name": "Suomirock"},
            )
            self.assertEqual(dl2.status_code, 200)
            self.assertTrue(dl2.get_json()["track"]["reused"])

            # Exceeding max duration fails cleanly with 400
            too_long = client.post(
                "/api/host/media/download",
                json={"url": "https://www.youtube.com/watch?v=vid_long", "category_name": "Suomirock"},
            )
            self.assertEqual(too_long.status_code, 400)

            # Playlist inspect marks vid_001 already downloaded
            pl = client.post(
                "/api/host/media/playlist-inspect",
                json={"url": "https://www.youtube.com/playlist?list=PLTEST123"},
            ).get_json()
            self.assertTrue(pl["ok"])
            self.assertEqual(pl["playlist_title"], "Suomirock-klassikot")
            self.assertTrue(pl["items"][0]["already_downloaded"])
            self.assertFalse(pl["items"][1]["already_downloaded"])

            # Batch download job completes
            batch = client.post(
                "/api/host/media/batch-download",
                json={
                    "category_name": "Suomirock-klassikot",
                    "target_mode": "new",
                    "items": [{"url": it["url"], "title": it["title"]} for it in pl["items"]],
                },
            )
            self.assertEqual(batch.status_code, 202)
            job_id = batch.get_json()["job"]["id"]

            final_job = None
            for _ in range(40):
                poll = client.get(f"/api/host/media/jobs/{job_id}").get_json()
                if poll["job"]["status"] != "running":
                    final_job = poll["job"]
                    break
                time.sleep(0.05)

            self.assertIsNotNone(final_job)
            self.assertEqual(final_job["status"], "done")
            self.assertEqual(final_job["succeeded"], 2)

            # Moving downloaded track to another subfolder updates index and reuses it
            src_mp3 = isolated_root / t1["path"]
            moved_dir = isolated_root / "music" / "UusiKansio"
            moved_dir.mkdir(parents=True, exist_ok=True)
            moved_mp3 = moved_dir / src_mp3.name
            src_mp3.replace(moved_mp3)

            dl_moved = client.post(
                "/api/host/media/download",
                json={"url": "https://www.youtube.com/watch?v=vid_001", "category_name": "Suomirock"},
            )
            self.assertEqual(dl_moved.status_code, 200)
            reused_track = dl_moved.get_json()["track"]
            self.assertTrue(reused_track["reused"])
            self.assertEqual(reused_track["path"], f"music/UusiKansio/{src_mp3.name}")
            self.assertEqual(reused_track["folder"], "UusiKansio")

            pl_after_move = client.post(
                "/api/host/media/playlist-inspect",
                json={"url": "https://www.youtube.com/playlist?list=PLTEST123"},
            ).get_json()
            self.assertTrue(pl_after_move["items"][0]["already_downloaded"])
            self.assertEqual(pl_after_move["items"][0]["existing_path"], f"music/UusiKansio/{src_mp3.name}")


class TestSavedBoards(JeopartyTestBase):
    """Multi-board named save/load/list/delete workflow and path safety."""

    def test_save_list_load_overwrite_and_delete_multiple_boards(self) -> None:
        _, client = self.make_client()

        # Initially empty library
        empty_resp = client.get("/api/host/boards")
        self.assertEqual(empty_resp.status_code, 200)
        self.assertEqual(empty_resp.get_json()["boards"], [])

        # Save active board as first named preset
        s1 = client.post("/api/host/boards", json={"name": "Perjantai-ilta"})
        self.assertEqual(s1.status_code, 200)
        s1_data = s1.get_json()
        self.assertTrue(s1_data["ok"])
        self.assertEqual(s1_data["saved"]["name"], "Perjantai-ilta")
        id1 = s1_data["saved"]["id"]

        # Save a second distinct board payload
        board_b = _make_sample_board(2, 3)
        board_b["title"] = "ROCK-SPECIAL"
        s2 = client.post("/api/host/boards", json={"name": "Rock Special", "board": board_b})
        self.assertEqual(s2.status_code, 200)
        s2_data = s2.get_json()
        self.assertEqual(s2_data["saved"]["name"], "Rock Special")
        self.assertEqual(s2_data["saved"]["category_count"], 2)
        self.assertEqual(s2_data["saved"]["clue_count"], 6)
        id2 = s2_data["saved"]["id"]
        self.assertNotEqual(id1, id2)

        # List returns both boards
        listed = client.get("/api/host/boards").get_json()["boards"]
        self.assertEqual(len(listed), 2)
        self.assertEqual({b["id"] for b in listed}, {id1, id2})

        # Fetch saved board for editing without changing active game
        get_b = client.get(f"/api/host/boards/{id2}")
        self.assertEqual(get_b.status_code, 200)
        self.assertEqual(get_b.get_json()["saved"]["board"]["title"], "ROCK-SPECIAL")
        self.assertNotEqual(client.get("/api/state?view=host").get_json()["board_title"], "ROCK-SPECIAL")

        # Load saved board into active game (updates board.json & live state)
        load_resp = client.post(f"/api/host/boards/{id2}/load", json={})
        self.assertEqual(load_resp.status_code, 200)
        load_data = load_resp.get_json()
        self.assertTrue(load_data["ok"])
        self.assertEqual(load_data["state"]["board_title"], "ROCK-SPECIAL")
        self.assertEqual(len(load_data["state"]["categories"]), 2)
        self.assertEqual(load_board(self.board_path)["title"], "ROCK-SPECIAL")

        # Overwrite existing save with the same name keeps same ID and updates content
        board_b_v2 = _make_sample_board(3, 2)
        board_b_v2["title"] = "ROCK-SPECIAL V2"
        s2_over = client.post("/api/host/boards", json={"name": "rock special", "board": board_b_v2})
        self.assertEqual(s2_over.status_code, 200)
        self.assertEqual(s2_over.get_json()["saved"]["id"], id2)
        self.assertEqual(s2_over.get_json()["saved"]["title"], "ROCK-SPECIAL V2")
        self.assertEqual(len(s2_over.get_json()["boards"]), 2)

        # Delete saved board
        del_resp = client.delete(f"/api/host/boards/{id1}")
        self.assertEqual(del_resp.status_code, 200)
        remaining = del_resp.get_json()["boards"]
        self.assertEqual([b["id"] for b in remaining], [id2])

        # Loading deleted or missing board returns 404
        missing_resp = client.post(f"/api/host/boards/{id1}/load", json={})
        self.assertEqual(missing_resp.status_code, 404)

    def test_saved_boards_validation_and_path_safety(self) -> None:
        app, client = self.make_client()
        engine = app.config["ENGINE"]

        # Empty name rejected
        bad_name = client.post("/api/host/boards", json={"name": "   "})
        self.assertEqual(bad_name.status_code, 400)

        # Invalid board_id / path traversal rejected
        for bad_id in ("..board", "a/b", "foo.json", "bad id!"):
            with self.assertRaises(ValueError):
                engine.get_saved_board(bad_id)
            with self.assertRaises(ValueError):
                engine.load_saved_board(bad_id)
            with self.assertRaises(ValueError):
                engine.delete_saved_board(bad_id)

        bad_api = client.get("/api/host/boards/foo.json")
        self.assertEqual(bad_api.status_code, 400)

    def test_language_setting_sync_validation_and_persistence(self) -> None:
        _, client = self.make_client()

        # Default language is fi
        st0 = client.get("/api/state?view=public").get_json()
        self.assertEqual(st0["settings"]["language"], "fi")

        # Switch to English via host settings API
        resp_en = client.post("/api/host/settings", json={"language": "en"})
        self.assertEqual(resp_en.status_code, 200)
        self.assertEqual(resp_en.get_json()["state"]["settings"]["language"], "en")

        # Invalid language rejected
        resp_bad = client.post("/api/host/settings", json={"language": "sv"})
        self.assertEqual(resp_bad.status_code, 400)

        # Persists across engine restart
        restarted = self.make_engine()
        self.assertEqual(restarted.get_state("public")["settings"]["language"], "en")


if __name__ == "__main__":
    unittest.main()
