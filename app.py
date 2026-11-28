"""Flask application factory, page routes, SSE streaming, and REST API for Jeoparty."""

from __future__ import annotations

import json
import os
import queue
import socket
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

from flask import Flask, Response, jsonify, render_template, request, send_file, stream_with_context

from game_engine import GameEngine
from media_downloader import MediaDownloader

BASE_DIR = Path(__file__).resolve().parent


def get_lan_ip() -> str:
    """Discover the host machine's active LAN IPv4 address with safe fallbacks."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        if ip:
            return str(ip)
    except OSError:
        pass
    finally:
        sock.close()

    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        pass
    return "127.0.0.1"


def _json_body() -> dict[str, Any]:
    """Parse the incoming JSON request body into a dictionary."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _resolve_port(app: Flask) -> int:
    """Determine the active HTTP port from the request host header or configuration."""
    if ":" in request.host:
        _, _, raw_port = request.host.rpartition(":")
        try:
            return int(raw_port)
        except ValueError:
            pass
    return int(app.config.get("PORT", os.environ.get("PORT", 5000)))


def _run_host_mutation(
    engine: GameEngine,
    action: Callable[[], dict[str, Any] | None],
) -> tuple[Response, int]:
    """Execute a host mutation and return standardized host-state JSON or 400 error."""
    try:
        extra = action()
    except (ValueError, KeyError, TypeError) as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    payload: dict[str, Any] = {"ok": True}
    if extra:
        payload.update(extra)
    payload["state"] = engine.get_state("host")
    return jsonify(payload), 200


def create_app(
    board_path: Path | str | None = None,
    state_path: Path | str | None = None,
    download_index_path: Path | str | None = None,
    media_dir: Path | str | None = None,
) -> Flask:
    """Create and configure the Jeoparty Flask application."""
    resolved_media_dir = Path(media_dir).resolve() if media_dir is not None else BASE_DIR
    resolved_board = Path(board_path) if board_path is not None else BASE_DIR / "data" / "board.json"
    resolved_state = Path(state_path) if state_path is not None else BASE_DIR / "data" / "state.json"
    resolved_download_index = (
        Path(download_index_path) if download_index_path is not None else BASE_DIR / "data" / "download_index.json"
    )

    app = Flask(
        __name__,
        template_folder=str(BASE_DIR / "templates"),
        static_folder=str(BASE_DIR / "static"),
    )
    app.json.ensure_ascii = False
    app.config["PORT"] = int(os.environ.get("PORT", 5000))

    engine = GameEngine(resolved_board, resolved_state, media_dir=resolved_media_dir)
    downloader = MediaDownloader(resolved_media_dir, index_path=resolved_download_index)
    app.config["ENGINE"] = engine
    app.config["DOWNLOADER"] = downloader

    @app.after_request
    def _add_response_headers(response: Response) -> Response:
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PATCH, DELETE, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; "
            "media-src 'self' blob:; "
            "font-src 'self'; "
            "connect-src 'self' http: https:; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "frame-ancestors 'self'"
        )
        return response

    @app.route("/api/<path:_subpath>", methods=["OPTIONS"])
    def _api_options(_subpath: str) -> tuple[str, int]:
        return "", 204

    # ------------------------------------------------------------------
    # Page routes
    # ------------------------------------------------------------------

    @app.get("/")
    def page_index() -> str:
        return render_template("index.html", lan_ip=get_lan_ip(), port=_resolve_port(app))

    @app.get("/tv")
    def page_tv() -> str:
        return render_template("tv.html", lan_ip=get_lan_ip(), port=_resolve_port(app))

    @app.get("/host")
    def page_host() -> str:
        return render_template("host.html")

    @app.get("/play")
    def page_play() -> str:
        return render_template("play.html")

    @app.get("/favicon.ico")
    def page_favicon() -> tuple[str, int]:
        return "", 204

    # ------------------------------------------------------------------
    # Public & SSE API routes
    # ------------------------------------------------------------------

    @app.get("/api/state")
    def api_state() -> Response:
        view = request.args.get("view", "public")
        return jsonify(engine.get_state(view=view))

    @app.get("/api/stream")
    def api_stream() -> Response:
        view = "host" if request.args.get("view") == "host" else "public"

        def event_stream() -> Iterator[str]:
            client_queue = engine.subscribe(view=view)
            try:
                initial_payload = json.dumps(engine.get_state(view=view), ensure_ascii=False)
                yield f"event: state\ndata: {initial_payload}\n\n"
                while True:
                    try:
                        payload = client_queue.get(timeout=12)
                        yield f"event: state\ndata: {payload}\n\n"
                    except queue.Empty:
                        yield ": keepalive\n\n"
            finally:
                engine.unsubscribe(view, client_queue)

        return Response(
            stream_with_context(event_stream()),
            mimetype="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    @app.post("/api/teams")
    def api_register_team() -> tuple[Response, int]:
        data = _json_body()
        try:
            team = engine.register_team(
                name=data.get("name", ""),
                color=data.get("color"),
                reconnect_id=data.get("reconnect_id"),
            )
        except (ValueError, KeyError, TypeError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        return jsonify({"ok": True, "team": team, "state": engine.get_state("public")}), 200

    @app.post("/api/buzz")
    def api_buzz() -> tuple[Response, int]:
        data = _json_body()
        team_id = data.get("team_id")
        if not isinstance(team_id, str) or not team_id.strip():
            return (
                jsonify(
                    {
                        "ok": False,
                        "accepted": False,
                        "reason": "missing_team_id",
                        "error": "team_id puuttuu.",
                    }
                ),
                400,
            )

        result = engine.buzz(team_id.strip())
        result["state"] = engine.get_state("public")
        status_code = 200 if result.get("accepted") else 409
        return jsonify(result), status_code

    @app.post("/api/tv/ready")
    def api_tv_ready() -> Response:
        data = _json_body()
        ready_flag = bool(data.get("ready", True))
        actual = engine.set_tv_audio_ready(ready_flag)
        return jsonify(
            {
                "ok": True,
                "tv_audio_ready": actual,
                "state": engine.get_state("public"),
            }
        )

    @app.get("/api/audio/<clue_id>")
    def api_clue_audio(clue_id: str) -> Response | tuple[Response, int]:
        allow_unplayed = request.args.get("preview") == "host"
        try:
            audio_path = engine.resolve_clue_audio_path(
                clue_id,
                resolved_media_dir,
                allow_unplayed=allow_unplayed,
            )
        except PermissionError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 403
        except (FileNotFoundError, ValueError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        return send_file(audio_path, conditional=True)

    # ------------------------------------------------------------------
    # Host API routes
    # ------------------------------------------------------------------

    @app.post("/api/host/phase")
    def api_host_phase() -> tuple[Response, int]:
        data = _json_body()
        return _run_host_mutation(engine, lambda: engine.set_phase(data.get("phase", "")))

    @app.post("/api/host/select-clue")
    def api_host_select_clue() -> tuple[Response, int]:
        data = _json_body()
        return _run_host_mutation(engine, lambda: engine.select_clue(data.get("clue_id", "")))

    @app.post("/api/host/cancel-clue")
    def api_host_cancel_clue() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.cancel_clue)

    @app.post("/api/host/daily-double-wager")
    def api_host_daily_double_wager() -> tuple[Response, int]:
        data = _json_body()
        return _run_host_mutation(
            engine,
            lambda: engine.set_daily_double_wager(data.get("wager"), team_id=data.get("team_id")),
        )

    @app.post("/api/host/daily-double-timer")
    def api_host_daily_double_timer() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.start_daily_double_timer)

    @app.post("/api/host/audio")
    def api_host_audio() -> tuple[Response, int]:
        data = _json_body()
        return _run_host_mutation(
            engine,
            lambda: engine.control_audio(
                action=data.get("action", ""),
                volume=data.get("volume"),
                seek_sec=data.get("seek_sec"),
                delta_sec=data.get("delta_sec"),
            ),
        )

    @app.post("/api/host/buzzers")
    def api_host_buzzers() -> tuple[Response, int]:
        data = _json_body()

        def _mutate() -> None:
            if "open" not in data:
                raise KeyError("Kenttä 'open' puuttuu.")
            engine.set_buzzers_open(bool(data["open"]))

        return _run_host_mutation(engine, _mutate)

    @app.post("/api/host/clear-buzz")
    def api_host_clear_buzz() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.clear_buzz)

    @app.post("/api/host/judge")
    def api_host_judge() -> tuple[Response, int]:
        data = _json_body()
        return _run_host_mutation(engine, lambda: engine.judge(data.get("result", "")))

    @app.post("/api/host/resume-steal")
    def api_host_resume_steal() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.resume_steal)

    @app.post("/api/host/reveal")
    def api_host_reveal() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.reveal_clue)

    @app.post("/api/host/back-to-board")
    def api_host_back_to_board() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.back_to_board)

    @app.patch("/api/host/team/<team_id>")
    def api_host_update_team(team_id: str) -> tuple[Response, int]:
        data = _json_body()

        def _mutate() -> dict[str, Any]:
            team = engine.update_team(
                team_id=team_id,
                name=data.get("name"),
                color=data.get("color"),
                score=data.get("score"),
                score_delta=data.get("score_delta"),
            )
            return {"team": team}

        return _run_host_mutation(engine, _mutate)

    @app.delete("/api/host/team/<team_id>")
    def api_host_delete_team(team_id: str) -> tuple[Response, int]:
        return _run_host_mutation(engine, lambda: engine.delete_team(team_id))

    @app.post("/api/host/board-control")
    def api_host_board_control() -> tuple[Response, int]:
        data = _json_body()

        def _mutate() -> None:
            if "team_id" not in data:
                raise KeyError("Kenttä 'team_id' puuttuu.")
            engine.set_board_control(data["team_id"])

        return _run_host_mutation(engine, _mutate)

    @app.post("/api/host/settings")
    def api_host_settings() -> tuple[Response, int]:
        data = _json_body()
        return _run_host_mutation(
            engine,
            lambda: engine.update_settings(
                negative_penalty=data.get("negative_penalty"),
                answer_timer_sec=data.get("answer_timer_sec"),
                language=data.get("language"),
            ),
        )

    @app.post("/api/host/reset")
    def api_host_reset() -> tuple[Response, int]:
        data = _json_body()
        keep_teams = bool(data["keep_teams"]) if "keep_teams" in data else True
        return _run_host_mutation(engine, lambda: engine.reset_game(keep_teams=keep_teams))

    @app.post("/api/host/reload-board")
    def api_host_reload_board() -> tuple[Response, int]:
        return _run_host_mutation(engine, engine.reload_board)

    @app.get("/api/host/audio-files")
    def api_host_audio_files() -> Response:
        return jsonify({"ok": True, "files": engine.scan_audio_files(resolved_media_dir)})

    @app.get("/api/host/preview-audio")
    def api_host_preview_audio() -> Response | tuple[Response, int]:
        src = request.args.get("src", "")
        try:
            audio_path = engine.resolve_preview_audio_path(src, resolved_media_dir)
        except (FileNotFoundError, ValueError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        return send_file(audio_path, conditional=True)

    @app.get("/api/host/board-config")
    def api_host_get_board_config() -> Response:
        return jsonify(
            {
                "ok": True,
                "board": engine.get_board_config(),
                "files": engine.scan_audio_files(resolved_media_dir),
            }
        )

    @app.post("/api/host/board-config")
    def api_host_save_board_config() -> tuple[Response, int]:
        data = _json_body()
        raw_board = data.get("board", data)
        return _run_host_mutation(engine, lambda: {"board": engine.save_board_config(raw_board)})

    @app.get("/api/host/boards")
    def api_host_list_saved_boards() -> Response:
        return jsonify({"ok": True, "boards": engine.list_saved_boards()})

    @app.post("/api/host/boards")
    def api_host_save_named_board() -> tuple[Response, int]:
        data = _json_body()
        name = data.get("name", "")
        raw_board = data.get("board")
        board_id = data.get("id")
        return _run_host_mutation(
            engine,
            lambda: {
                "saved": engine.save_named_board(name=name, raw_board=raw_board, board_id=board_id),
                "boards": engine.list_saved_boards(),
            },
        )

    @app.get("/api/host/boards/<board_id>")
    def api_host_get_saved_board(board_id: str) -> tuple[Response, int]:
        try:
            saved = engine.get_saved_board(board_id)
        except FileNotFoundError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        return jsonify({"ok": True, "saved": saved}), 200

    @app.post("/api/host/boards/<board_id>/load")
    def api_host_load_saved_board(board_id: str) -> tuple[Response, int]:
        try:
            loaded = engine.load_saved_board(board_id)
        except FileNotFoundError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        return (
            jsonify(
                {
                    "ok": True,
                    "loaded": loaded,
                    "boards": engine.list_saved_boards(),
                    "state": engine.get_state("host"),
                }
            ),
            200,
        )

    @app.delete("/api/host/boards/<board_id>")
    def api_host_delete_saved_board(board_id: str) -> tuple[Response, int]:
        try:
            engine.delete_saved_board(board_id)
        except FileNotFoundError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 404
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        return (
            jsonify(
                {
                    "ok": True,
                    "boards": engine.list_saved_boards(),
                    "state": engine.get_state("host"),
                }
            ),
            200,
        )

    @app.post("/api/host/generate-board")
    def api_host_generate_board() -> Response:
        scanned = engine.scan_audio_files(resolved_media_dir)
        return jsonify(
            {
                "ok": True,
                "board": engine.generate_board_draft(resolved_media_dir, scanned_files=scanned),
                "files": scanned,
            }
        )

    @app.get("/api/host/media/status")
    def api_host_media_status() -> Response:
        return jsonify({"ok": True, **downloader.get_capabilities()})

    @app.get("/api/host/media/search")
    def api_host_media_search() -> tuple[Response, int]:
        query = request.args.get("q", "")
        try:
            limit = int(request.args.get("limit", 8))
        except (TypeError, ValueError):
            limit = 8
        try:
            results = downloader.search(query, limit=limit)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        except RuntimeError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 502
        return jsonify({"ok": True, "results": results}), 200

    @app.post("/api/host/media/playlist-inspect")
    def api_host_media_playlist_inspect() -> tuple[Response, int]:
        data = _json_body()
        raw_url = str(data.get("url") or "")
        try:
            info = downloader.inspect_playlist(raw_url)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        except RuntimeError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 502
        return jsonify({"ok": True, **info}), 200

    @app.post("/api/host/media/download")
    def api_host_media_download() -> tuple[Response, int]:
        data = _json_body()
        raw_url = str(data.get("url") or "")
        category_name = str(data.get("category_name") or "Ladatut")
        try:
            track = downloader.download_track(raw_url, category_name=category_name)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        except RuntimeError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 502
        files = engine.scan_audio_files(resolved_media_dir)
        return jsonify({"ok": True, "track": track, "files": files}), 200

    @app.post("/api/host/media/batch-download")
    def api_host_media_batch_download() -> tuple[Response, int]:
        data = _json_body()
        items = data.get("items")
        category_name = str(data.get("category_name") or "Ladatut")
        target_mode = str(data.get("target_mode") or "new")
        try:
            job = downloader.start_batch_job(items=items, category_name=category_name, target_mode=target_mode)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        return jsonify({"ok": True, "job": job}), 202

    @app.get("/api/host/media/jobs/<job_id>")
    def api_host_media_job_status(job_id: str) -> tuple[Response, int]:
        job = downloader.get_job(job_id)
        if job is None:
            return jsonify({"ok": False, "error": "Lataustyötä ei löydy."}), 404
        payload: dict[str, Any] = {"ok": True, "job": job}
        if job.get("status") != "running":
            payload["files"] = engine.scan_audio_files(resolved_media_dir)
        return jsonify(payload), 200

    @app.post("/api/host/media/jobs/<job_id>/cancel")
    def api_host_media_job_cancel(job_id: str) -> tuple[Response, int]:
        job = downloader.cancel_job(job_id)
        if job is None:
            return jsonify({"ok": False, "error": "Lataustyötä ei löydy."}), 404
        return jsonify({"ok": True, "job": job}), 200

    return app


app = create_app()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.config["PORT"] = port
    lan_ip = get_lan_ip()
    print("\n=== JEOPARTY KÄYNNISSÄ ===")
    print(f"Aloitussivu (LAN): http://{lan_ip}:{port}/")
    print(f"TV-näyttö:         http://{lan_ip}:{port}/tv")
    print(f"Juontaja:          http://{lan_ip}:{port}/host")
    print(f"Pelaajat:          http://{lan_ip}:{port}/play")
    print(f"Paikallinen:       http://127.0.0.1:{port}/\n")
    app.run(host="0.0.0.0", port=port, threaded=True, debug=False)
