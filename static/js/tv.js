/**
 * Jeoparty TV Showcase Controller
 * Drives the 4 TV phases (lobby, board, clue, finished), persistent scoreboard,
 * audio unlock flow, 60fps visualizer, clock-synced countdown timer, and SFX dedupe.
 */
(function (global) {
    'use strict';

    var VISUALIZER_BAR_COUNT = 24;

    function t(key, vars) {
        return global.JeopartyI18n ? global.JeopartyI18n.t(key, vars) : key;
    }

    function getPhaseLabel(phase) {
        var map = {
            lobby: 'tv.phase_lobby',
            board: 'tv.phase_board',
            clue: 'tv.phase_clue',
            finished: 'tv.phase_finished'
        };
        return map[phase] ? t(map[phase]) : String(phase || '').toUpperCase();
    }

    // Cached DOM elements
    var dom = {};

    // Runtime state
    var currentState = null;
    var clockOffsetMs = 0;
    var hasReceivedInitialState = false;
    var lastSfxEventId = null;
    var lastPhase = null;
    var lastClueId = null;
    var lastTimeoutSfx = { clueId: null, at: 0 };

    // Render signatures to avoid unnecessary DOM thrashing
    var sigLobby = '';
    var sigBoard = '';
    var sigFinished = '';
    var sigScoreboard = '';

    // Countdown tracking per buzz
    var countdownTracker = {
        buzzKey: null,
        deadlineMs: NaN,
        totalMs: 10000,
        lastShownSec: null,
        firedTicks: {},
        firedTimeout: false
    };

    // Visualizer bar elements
    var vizBars = [];

    function $(id) {
        return document.getElementById(id);
    }

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function safeColor(color) {
        if (typeof color !== 'string') return '#E8C568';
        var c = color.trim();
        if (/^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
        if (/^(rgb|hsl)a?\([0-9.,%\s]+\)$/.test(c)) return c;
        if (/^[a-zA-Z]{3,20}$/.test(c)) return c;
        return '#E8C568';
    }

    function parseServerTimeMs(val) {
        return global.JeopartyRealtime && typeof global.JeopartyRealtime.parseServerTimeMs === 'function'
            ? global.JeopartyRealtime.parseServerTimeMs(val)
            : null;
    }

    function formatNumber(n) {
        var num = Math.round(Number(n) || 0);
        try {
            var loc = global.JeopartyI18n ? global.JeopartyI18n.formatLocale() : 'fi-FI';
            return num.toLocaleString(loc);
        } catch (_err) {
            return String(num);
        }
    }

    function formatPoints(n) {
        return t('common.points_short', { n: formatNumber(n) });
    }

    function formatSignedPoints(delta) {
        var num = Math.round(Number(delta) || 0);
        var sign = num > 0 ? '+' : '';
        return t('common.points_short', { n: sign + formatNumber(num) });
    }

    function createCrownSvg() {
        var svgNS = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        var path = document.createElementNS(svgNS, 'path');
        path.setAttribute('d', 'M3 17l2-9 4.5 4L12 5l2.5 7L19 8l2 9H3z');
        var base = document.createElementNS(svgNS, 'line');
        base.setAttribute('x1', '3');
        base.setAttribute('y1', '20');
        base.setAttribute('x2', '21');
        base.setAttribute('y2', '20');
        svg.appendChild(path);
        svg.appendChild(base);
        return svg;
    }

    function cacheDom() {
        dom.unlockOverlay = $('unlock-overlay');
        dom.unlockBtn = $('unlock-btn');
        dom.unlockStatus = $('unlock-status');

        dom.phaseBadge = $('phase-badge');
        dom.headerBoardTitle = $('header-board-title');
        dom.syncPill = $('sync-pill');
        dom.syncLabel = $('sync-label');
        dom.audioPill = $('audio-pill');
        dom.audioIconMuted = $('audio-icon-muted');
        dom.audioIconReady = $('audio-icon-ready');
        dom.audioLabel = $('audio-label');
        dom.fullscreenBtn = $('fullscreen-btn');
        dom.fsIconEnter = $('fs-icon-enter');
        dom.fsIconExit = $('fs-icon-exit');

        dom.viewLobby = $('view-lobby');
        dom.viewBoard = $('view-board');
        dom.viewClue = $('view-clue');
        dom.viewFinished = $('view-finished');

        dom.lobbyTitle = $('lobby-title');
        dom.lobbySubtitle = $('lobby-subtitle');
        dom.joinUrl = $('join-url');
        dom.joinQrBox = $('join-qr-box');
        dom.lobbyTeamCount = $('lobby-team-count');
        dom.lobbyTeams = $('lobby-teams');

        dom.jeopardyBoard = $('jeopardy-board');

        dom.clueStageCard = $('clue-stage-card');
        dom.clueCategoryPill = $('clue-category-pill');
        dom.clueValuePill = $('clue-value-pill');
        dom.clueHalfPill = $('clue-half-pill');
        dom.clueStateDd = $('clue-state-dd');
        dom.ddTeamBadge = $('dd-team-badge');
        dom.ddWagerRange = $('dd-wager-range');
        dom.clueStateAudio = $('clue-state-audio');
        dom.visualizerBars = $('visualizer-bars');
        dom.clueStatusPill = $('clue-status-pill');
        dom.clueSubBanner = $('clue-sub-banner');
        dom.clueStateBuzzed = $('clue-state-buzzed');
        dom.buzzedSpotlight = $('buzzed-spotlight');
        dom.buzzedTeamTitle = $('buzzed-team-title');
        dom.countdownDigits = $('countdown-digits');
        dom.countdownBarFill = $('countdown-bar-fill');
        dom.clueStateRevealed = $('clue-state-revealed');
        dom.revealJudgmentBadge = $('reveal-judgment-badge');
        dom.revealArtist = $('reveal-artist');
        dom.revealTitle = $('reveal-title');
        dom.revealMeta = $('reveal-meta');
        dom.revealYear = $('reveal-year');
        dom.revealHint = $('reveal-hint');

        dom.podiumGrid = $('podium-grid');
        dom.rankingList = $('ranking-list');

        dom.scoreboardBar = $('scoreboard-bar');
        dom.scoreboardTeams = $('scoreboard-teams');
    }

    function initVisualizerBars() {
        if (!dom.visualizerBars) return;
        dom.visualizerBars.textContent = '';
        vizBars = [];
        for (var i = 0; i < VISUALIZER_BAR_COUNT; i++) {
            var bar = el('div', 'viz-bar');
            dom.visualizerBars.appendChild(bar);
            vizBars.push(bar);
        }
    }

    function initJoinUrl() {
        if (!dom.joinUrl) return;
        var lanIp = (dom.joinUrl.getAttribute('data-lan-ip') || '').trim();
        var port = (dom.joinUrl.getAttribute('data-port') || '').trim();
        var playUrl = (lanIp && port && lanIp.indexOf('{{') === -1 && port.indexOf('{{') === -1)
            ? ('http://' + lanIp + ':' + port + '/play')
            : (global.location.origin + '/play');
        dom.joinUrl.textContent = playUrl;

        if (dom.joinQrBox && global.JeopartyQR && typeof global.JeopartyQR.toSvg === 'function') {
            try {
                dom.joinQrBox.innerHTML = global.JeopartyQR.toSvg(playUrl, {
                    margin: 2,
                    fg: '#0F172A',
                    bg: '#F3F5F9',
                    ariaLabel: 'QR-koodi osoitteeseen ' + playUrl
                });
            } catch (_err) {
                dom.joinQrBox.classList.add('hidden');
            }
        }
    }

    /* ======================================================================
       Audio Unlock & Broadcast Bar Controls
       ====================================================================== */

    function updateAudioIndicator() {
        var ready = global.JeopartyAudio && global.JeopartyAudio.isUnlocked();
        if (!dom.audioPill) return;
        dom.audioPill.classList.toggle('is-ready', Boolean(ready));
        dom.audioPill.classList.toggle('is-muted', !ready);
        if (dom.audioIconMuted) dom.audioIconMuted.classList.toggle('hidden', Boolean(ready));
        if (dom.audioIconReady) dom.audioIconReady.classList.toggle('hidden', !ready);
        if (dom.audioLabel) {
            dom.audioLabel.textContent = ready ? t('tv.audio_ready') : t('tv.audio_muted');
        }
    }

    async function handleUnlockClick() {
        if (!dom.unlockBtn) return;
        dom.unlockBtn.disabled = true;
        if (dom.unlockStatus) dom.unlockStatus.textContent = t('tv.unlock_starting');

        try {
            if (global.JeopartyAudio) {
                await global.JeopartyAudio.unlock();
                global.JeopartyAudio.playSfx('reveal');
            }
            updateAudioIndicator();

            if (global.JeopartyRealtime) {
                await global.JeopartyRealtime.apiFetch('/api/tv/ready', {
                    method: 'POST',
                    body: JSON.stringify({ ready: true })
                });
            }

            if (dom.unlockOverlay) {
                dom.unlockOverlay.classList.add('is-closing');
                setTimeout(function () {
                    if (dom.unlockOverlay) {
                        dom.unlockOverlay.classList.add('hidden');
                    }
                }, 360);
            }
        } catch (_err) {
            if (dom.unlockStatus) {
                dom.unlockStatus.textContent = t('tv.unlock_retry');
            }
            dom.unlockBtn.disabled = false;
        }
    }

    async function handleHeaderAudioClick() {
        if (!global.JeopartyAudio) return;
        await global.JeopartyAudio.unlock();
        updateAudioIndicator();
        if (global.JeopartyRealtime) {
            global.JeopartyRealtime.apiFetch('/api/tv/ready', {
                method: 'POST',
                body: JSON.stringify({ ready: true })
            });
        }
    }

    function updateFullscreenUi() {
        var isFs = Boolean(document.fullscreenElement);
        if (dom.fullscreenBtn) {
            dom.fullscreenBtn.setAttribute('aria-pressed', isFs ? 'true' : 'false');
        }
        if (dom.fsIconEnter) dom.fsIconEnter.classList.toggle('hidden', isFs);
        if (dom.fsIconExit) dom.fsIconExit.classList.toggle('hidden', !isFs);
    }

    function toggleFullscreen() {
        if (!document.fullscreenElement) {
            var target = document.documentElement;
            if (target && typeof target.requestFullscreen === 'function') {
                target.requestFullscreen().catch(function () {});
            }
        } else if (typeof document.exitFullscreen === 'function') {
            document.exitFullscreen().catch(function () {});
        }
    }

    function handleKeyDown(evt) {
        if (!evt || evt.ctrlKey || evt.metaKey || evt.altKey) return;
        var tag = evt.target && evt.target.tagName ? evt.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (evt.key === 'f' || evt.key === 'F') {
            evt.preventDefault();
            toggleFullscreen();
        }
    }

    function updateSyncStatus(status) {
        if (!dom.syncPill || !dom.syncLabel) return;
        dom.syncPill.classList.remove('status-connected', 'status-reconnecting', 'status-offline');
        if (status === 'connected') {
            dom.syncPill.classList.add('status-connected');
            dom.syncLabel.textContent = t('tv.sync_live');
        } else if (status === 'offline') {
            dom.syncPill.classList.add('status-offline');
            dom.syncLabel.textContent = t('tv.sync_offline');
        } else {
            dom.syncPill.classList.add('status-reconnecting');
            dom.syncLabel.textContent = t('tv.sync_reconnecting');
        }
    }

    /* ======================================================================
       Phase & Component Renderers
       ====================================================================== */

    function renderBroadcastHeader(state) {
        var phase = state.phase || 'lobby';
        if (dom.phaseBadge) {
            dom.phaseBadge.textContent = getPhaseLabel(phase);
        }
        if (dom.headerBoardTitle) {
            var title = (state.board_title || '').trim();
            if (title && title.toLowerCase() !== 'jeoparty') {
                dom.headerBoardTitle.textContent = title;
                dom.headerBoardTitle.classList.remove('hidden');
            } else {
                dom.headerBoardTitle.classList.add('hidden');
            }
        }
        updateAudioIndicator();
    }

    function renderLobby(state) {
        if (dom.lobbyTitle) {
            dom.lobbyTitle.textContent = (state.board_title && state.board_title.trim()) || 'JEOPARTY';
        }
        if (dom.lobbySubtitle) {
            dom.lobbySubtitle.textContent =
                (state.board_subtitle && state.board_subtitle.trim()) ||
                t('tv.lobby_default_sub');
        }

        var teams = Array.isArray(state.teams) ? state.teams : [];
        if (dom.lobbyTeamCount) {
            dom.lobbyTeamCount.textContent =
                teams.length === 1 ? t('tv.team_count_one') : t('tv.team_count_many', { n: teams.length });
        }

        var nextSig = JSON.stringify(teams.map(function (tItem) {
            return [tItem.id, tItem.name, tItem.color, tItem.score];
        }));
        if (nextSig === sigLobby) return;
        sigLobby = nextSig;

        if (!dom.lobbyTeams) return;
        dom.lobbyTeams.textContent = '';

        if (teams.length === 0) {
            var empty = el(
                'div',
                'lobby-empty-card',
                t('tv.lobby_empty')
            );
            dom.lobbyTeams.appendChild(empty);
            return;
        }

        teams.forEach(function (team) {
            var card = el('div', 'lobby-team-card');
            card.style.setProperty('--team-color', safeColor(team.color));
            var name = el('div', 'lobby-team-name', team.name || t('common.team_fallback'));
            var badgeText = team.score ? formatPoints(team.score) : t('tv.team_ready');
            var badge = el('span', 'lobby-team-badge', badgeText);
            card.appendChild(name);
            card.appendChild(badge);
            dom.lobbyTeams.appendChild(card);
        });
    }

    function renderBoard(state) {
        var categories = Array.isArray(state.categories) ? state.categories : [];
        var playedIds = Array.isArray(state.played_clue_ids) ? state.played_clue_ids : [];

        var nextSig = JSON.stringify({
            cats: categories.map(function (c) {
                return {
                    id: c.id,
                    name: c.name,
                    clues: (c.clues || []).map(function (cl) {
                        return [cl.id, cl.value, Boolean(cl.played)];
                    })
                };
            }),
            played: playedIds
        });
        if (nextSig === sigBoard) return;
        sigBoard = nextSig;

        if (!dom.jeopardyBoard) return;
        dom.jeopardyBoard.style.setProperty('--cols', String(Math.max(1, categories.length)));
        dom.jeopardyBoard.textContent = '';

        var playedMap = {};
        playedIds.forEach(function (id) {
            playedMap[id] = true;
        });

        categories.forEach(function (cat) {
            var col = el('div', 'board-column');
            var header = el('div', 'category-header');
            var title = el('div', 'category-title', cat.name || 'Kategoria');
            header.appendChild(title);
            col.appendChild(header);

            var clues = Array.isArray(cat.clues) ? cat.clues : [];
            clues.forEach(function (clue) {
                var isPlayed = Boolean(clue.played || playedMap[clue.id]);
                var tile = el('div', isPlayed ? 'clue-tile is-played' : 'clue-tile');
                var val = el('span', 'clue-tile-value', formatNumber(clue.value));
                tile.appendChild(val);
                col.appendChild(tile);
            });

            dom.jeopardyBoard.appendChild(col);
        });
    }

    function findTeamById(teams, id) {
        if (!id || !Array.isArray(teams)) return null;
        for (var i = 0; i < teams.length; i++) {
            if (teams[i].id === id) return teams[i];
        }
        return null;
    }

    function formatJudgmentSummary(j) {
        if (!j) return '';
        var teamName = j.team_name || t('common.team_fallback');
        var delta = formatSignedPoints(j.points_delta);
        if (j.result === 'full') return t('tv.judge_full', { team: teamName, delta: delta });
        if (j.result === 'half') return t('tv.judge_half', { team: teamName, delta: delta });
        return t('tv.judge_wrong', { team: teamName, delta: delta });
    }

    function renderClue(state, isInitialSnapshot) {
        var clue = state.active_clue;
        if (!clue) return;

        // Re-trigger zoom animation smoothly on newly opened clue
        if (clue.clue_id !== lastClueId || lastPhase !== 'clue') {
            lastClueId = clue.clue_id;
            if (dom.clueStageCard) {
                dom.clueStageCard.style.animation = 'none';
                void dom.clueStageCard.offsetWidth;
                dom.clueStageCard.style.animation = '';
            }
        }

        // Top Pills
        if (dom.clueCategoryPill) {
            dom.clueCategoryPill.textContent = clue.category_name || 'KATEGORIA';
        }
        if (dom.clueValuePill) {
            if (clue.is_daily_double) {
                if (clue.status === 'daily_double_wager' || clue.wager === null || clue.wager === undefined) {
                    dom.clueValuePill.textContent = t('tv.dd_short_pill');
                } else {
                    dom.clueValuePill.textContent = t('tv.dd_wager_pill', { wager: formatNumber(clue.wager) });
                }
            } else {
                dom.clueValuePill.textContent = formatPoints(clue.value);
            }
        }
        if (dom.clueHalfPill) {
            if (clue.half_awarded) {
                var rem = clue.remaining_points !== undefined && clue.remaining_points !== null
                    ? clue.remaining_points
                    : Math.round((clue.wager || clue.value || 0) / 2);
                dom.clueHalfPill.textContent = t('tv.half_pill', { pts: formatNumber(rem) });
                dom.clueHalfPill.classList.remove('hidden');
            } else {
                dom.clueHalfPill.classList.add('hidden');
            }
        }

        // Hide all substates initially
        dom.clueStateDd.classList.add('hidden');
        dom.clueStateAudio.classList.add('hidden');
        dom.clueStateBuzzed.classList.add('hidden');
        dom.clueStateRevealed.classList.add('hidden');

        var status = clue.status || 'ready';

        if (status === 'daily_double_wager') {
            dom.clueStateDd.classList.remove('hidden');
            var ddTeam = findTeamById(state.teams, clue.daily_double_team_id);
            if (dom.ddTeamBadge) {
                dom.ddTeamBadge.textContent = '';
                var ddColor = ddTeam ? safeColor(ddTeam.color) : '#E8C568';
                dom.ddTeamBadge.style.setProperty('--team-color', ddColor);
                dom.ddTeamBadge.appendChild(el('span', 'dd-team-dot'));
                dom.ddTeamBadge.appendChild(el('span', '', ddTeam ? ddTeam.name : 'Vuorossa oleva tiimi'));
            }
            if (dom.ddWagerRange) {
                if (clue.wager_min !== undefined && clue.wager_max !== undefined) {
                    dom.ddWagerRange.textContent = t('tv.dd_wager_range', {
                        min: formatNumber(clue.wager_min),
                        max: formatNumber(clue.wager_max)
                    });
                    dom.ddWagerRange.classList.remove('hidden');
                } else {
                    dom.ddWagerRange.classList.add('hidden');
                }
            }
            resetCountdownTracker();
            return;
        }

        if (status === 'ready' || status === 'playing' || status === 'awaiting_resume') {
            dom.clueStateAudio.classList.remove('hidden');
            if (dom.clueStatusPill) {
                dom.clueStatusPill.classList.remove('is-open', 'is-locked', 'is-steal');
                if (status === 'awaiting_resume') {
                    dom.clueStatusPill.textContent = t('tv.status_steal_ready');
                    dom.clueStatusPill.classList.add('is-steal');
                } else if (clue.buzzers_open) {
                    dom.clueStatusPill.textContent = t('tv.status_listen');
                    dom.clueStatusPill.classList.add('is-open');
                } else {
                    dom.clueStatusPill.textContent = t('tv.status_wait_host');
                    dom.clueStatusPill.classList.add('is-locked');
                }
            }
            if (dom.clueSubBanner) {
                if (clue.last_judgment && (status === 'awaiting_resume' || clue.half_awarded)) {
                    dom.clueSubBanner.textContent = formatJudgmentSummary(clue.last_judgment);
                    dom.clueSubBanner.classList.remove('hidden');
                } else {
                    dom.clueSubBanner.classList.add('hidden');
                }
            }
            resetCountdownTracker();
            return;
        }

        if (status === 'buzzed') {
            dom.clueStateBuzzed.classList.remove('hidden');
            var teamColor = safeColor(clue.buzzed_team_color);
            if (dom.buzzedSpotlight) {
                dom.buzzedSpotlight.style.setProperty('--team-color', teamColor);
            }
            if (dom.buzzedTeamTitle) {
                dom.buzzedTeamTitle.textContent = t('tv.buzzed_team', { team: clue.buzzed_team_name || t('common.team_fallback') });
            }

            var buzzKey = [
                clue.clue_id || '',
                clue.buzzed_team_id || '',
                clue.buzzed_at || '',
                clue.answer_deadline || ''
            ].join(':');

            var deadlineMs = parseServerTimeMs(clue.answer_deadline);
            var buzzedAtMs = parseServerTimeMs(clue.buzzed_at);
            var defaultSec = Number(state.settings && state.settings.answer_timer_sec) || 10;
            var totalMs = (Number.isFinite(buzzedAtMs) && Number.isFinite(deadlineMs) && deadlineMs > buzzedAtMs)
                ? (deadlineMs - buzzedAtMs)
                : defaultSec * 1000;

            if (countdownTracker.buzzKey !== buzzKey) {
                countdownTracker.buzzKey = buzzKey;
                countdownTracker.deadlineMs = deadlineMs;
                countdownTracker.totalMs = Math.max(1000, totalMs);
                countdownTracker.lastShownSec = null;
                countdownTracker.firedTicks = {};
                countdownTracker.firedTimeout = false;

                // Prevent stale timeout honk when refreshing page on an already-expired buzz
                if (isInitialSnapshot && Number.isFinite(deadlineMs) && (deadlineMs - (Date.now() + clockOffsetMs)) <= 0) {
                    countdownTracker.firedTimeout = true;
                    countdownTracker.firedTicks[3] = true;
                    countdownTracker.firedTicks[2] = true;
                    countdownTracker.firedTicks[1] = true;
                }
            } else {
                countdownTracker.deadlineMs = deadlineMs;
                countdownTracker.totalMs = Math.max(1000, totalMs);
            }
            updateCountdownFrame();
            return;
        }

        if (status === 'revealed') {
            dom.clueStateRevealed.classList.remove('hidden');
            var reveal = clue.reveal || {};
            if (dom.revealArtist) dom.revealArtist.textContent = reveal.artist || 'Tuntematon artisti';
            if (dom.revealTitle) dom.revealTitle.textContent = reveal.title || 'Tuntematon kappale';

            var hasYear = reveal.year !== undefined && reveal.year !== null && String(reveal.year).trim() !== '';
            var hasHint = reveal.hint !== undefined && reveal.hint !== null && String(reveal.hint).trim() !== '';

            if (dom.revealYear) {
                if (hasYear) {
                    dom.revealYear.textContent = String(reveal.year);
                    dom.revealYear.classList.remove('hidden');
                } else {
                    dom.revealYear.classList.add('hidden');
                }
            }
            if (dom.revealHint) {
                if (hasHint) {
                    dom.revealHint.textContent = String(reveal.hint);
                    dom.revealHint.classList.remove('hidden');
                } else {
                    dom.revealHint.classList.add('hidden');
                }
            }
            if (dom.revealMeta) {
                dom.revealMeta.classList.toggle('hidden', !hasYear && !hasHint);
            }

            if (dom.revealJudgmentBadge) {
                dom.revealJudgmentBadge.classList.remove('is-full', 'is-half', 'is-wrong', 'hidden');
                if (clue.last_judgment) {
                    var j = clue.last_judgment;
                    dom.revealJudgmentBadge.textContent = formatJudgmentSummary(j);
                    if (j.result === 'full') {
                        dom.revealJudgmentBadge.classList.add('is-full');
                    } else if (j.result === 'half') {
                        dom.revealJudgmentBadge.classList.add('is-half');
                    } else {
                        dom.revealJudgmentBadge.classList.add('is-wrong');
                    }
                } else {
                    dom.revealJudgmentBadge.classList.add('hidden');
                }
            }
            resetCountdownTracker();
        }
    }

    function resetCountdownTracker() {
        countdownTracker.buzzKey = null;
        countdownTracker.deadlineMs = NaN;
        countdownTracker.lastShownSec = null;
        countdownTracker.firedTicks = {};
        countdownTracker.firedTimeout = false;
    }

    function updateCountdownFrame() {
        if (!currentState || currentState.phase !== 'clue') return;
        var clue = currentState.active_clue;
        if (!clue || clue.status !== 'buzzed') return;
        if (!Number.isFinite(countdownTracker.deadlineMs)) return;

        var estNowMs = Date.now() + clockOffsetMs;
        var remMs = Math.max(0, countdownTracker.deadlineMs - estNowMs);
        var displaySec = remMs <= 0 ? 0 : Math.ceil(remMs / 1000);
        var ratio = Math.min(1, Math.max(0, remMs / countdownTracker.totalMs));
        var isUrgent = displaySec <= 3;

        if (dom.countdownDigits && countdownTracker.lastShownSec !== displaySec) {
            dom.countdownDigits.textContent = String(displaySec);
            dom.countdownDigits.classList.toggle('is-urgent', isUrgent);
            countdownTracker.lastShownSec = displaySec;
        }

        if (dom.countdownBarFill) {
            dom.countdownBarFill.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
            dom.countdownBarFill.classList.toggle('is-urgent', isUrgent);
        }

        // Countdown audio cues: tick at 3, 2, 1; timeout once at 0
        if (remMs > 0 && (displaySec === 3 || displaySec === 2 || displaySec === 1)) {
            if (!countdownTracker.firedTicks[displaySec]) {
                countdownTracker.firedTicks[displaySec] = true;
                if (global.JeopartyAudio) {
                    global.JeopartyAudio.playSfx('tick');
                }
            }
        } else if (remMs <= 0 && !countdownTracker.firedTimeout) {
            countdownTracker.firedTimeout = true;
            lastTimeoutSfx = { clueId: clue.clue_id || null, at: Date.now() };
            if (global.JeopartyAudio) {
                global.JeopartyAudio.playSfx('timeout');
            }
        }
    }

    function renderFinished(state) {
        var teams = Array.isArray(state.teams) ? state.teams.slice() : [];
        teams.sort(function (a, b) {
            var ra = typeof a.rank === 'number' ? a.rank : 9999;
            var rb = typeof b.rank === 'number' ? b.rank : 9999;
            if (ra !== rb) return ra - rb;
            return (Number(b.score) || 0) - (Number(a.score) || 0);
        });

        var nextSig = JSON.stringify(teams.map(function (t) {
            return [t.id, t.name, t.color, t.score, t.rank];
        }));
        if (nextSig === sigFinished) return;
        sigFinished = nextSig;

        if (dom.podiumGrid) {
            dom.podiumGrid.textContent = '';
            var topThree = teams.slice(0, 3);
            topThree.forEach(function (team, idx) {
                var pos = idx + 1;
                var slot = el('div', 'podium-slot rank-' + pos);
                slot.style.setProperty('--team-color', safeColor(team.color));

                var info = el('div', 'podium-team-info');
                info.appendChild(el('div', 'podium-team-name', team.name || 'Tiimi'));
                var scoreClass = Number(team.score) < 0 ? 'podium-team-score is-negative' : 'podium-team-score';
                info.appendChild(el('div', scoreClass, formatPoints(team.score)));

                var pedestal = el('div', 'podium-pedestal');
                pedestal.appendChild(el('div', 'podium-rank-num', '#' + pos));

                slot.appendChild(info);
                slot.appendChild(pedestal);
                dom.podiumGrid.appendChild(slot);
            });
        }

        if (dom.rankingList) {
            dom.rankingList.textContent = '';
            teams.forEach(function (team, idx) {
                var rank = typeof team.rank === 'number' ? team.rank : idx + 1;
                var row = el('div', 'ranking-row');
                var left = el('div', 'ranking-row-left');
                left.appendChild(el('span', 'ranking-pos', rank + '.'));
                var dot = el('span', 'ranking-color-dot');
                dot.style.setProperty('--team-color', safeColor(team.color));
                left.appendChild(dot);
                left.appendChild(el('span', 'ranking-name', team.name || 'Tiimi'));

                var scoreCls = Number(team.score) < 0 ? 'ranking-score is-negative' : 'ranking-score';
                var right = el('span', scoreCls, formatPoints(team.score));

                row.appendChild(left);
                row.appendChild(right);
                dom.rankingList.appendChild(row);
            });
        }
    }

    function renderScoreboard(state) {
        var phase = state.phase || 'lobby';
        var showBar = phase === 'board' || phase === 'clue';
        if (!dom.scoreboardBar) return;

        dom.scoreboardBar.classList.toggle('hidden', !showBar);
        if (!showBar) return;

        var teams = Array.isArray(state.teams) ? state.teams : [];
        var clue = phase === 'clue' ? state.active_clue : null;
        var lockedOutIds = clue && Array.isArray(clue.locked_out_team_ids) ? clue.locked_out_team_ids : [];
        var answeringId = null;
        if (clue) {
            if (clue.status === 'buzzed') answeringId = clue.buzzed_team_id;
            else if (clue.status === 'daily_double_wager') answeringId = clue.daily_double_team_id;
        }
        var controlId = state.board_control_team_id || null;

        var nextSig = JSON.stringify({
            teams: teams.map(function (t) {
                return [t.id, t.name, t.color, t.score];
            }),
            controlId: controlId,
            answeringId: answeringId,
            lockedOutIds: lockedOutIds
        });
        if (nextSig === sigScoreboard) return;
        sigScoreboard = nextSig;

        if (!dom.scoreboardTeams) return;
        dom.scoreboardTeams.textContent = '';

        var lockedMap = {};
        lockedOutIds.forEach(function (id) {
            lockedMap[id] = true;
        });

        teams.forEach(function (team) {
            var isLocked = Boolean(lockedMap[team.id]);
            var isAnswering = Boolean(answeringId && team.id === answeringId);
            var hasControl = Boolean(controlId && team.id === controlId);

            var cardClasses = ['score-card'];
            if (isLocked) cardClasses.push('is-locked-out');
            if (isAnswering) cardClasses.push('is-answering');
            if (hasControl) cardClasses.push('has-control');

            var card = el('div', cardClasses.join(' '));
            card.style.setProperty('--team-color', safeColor(team.color));

            var top = el('div', 'score-card-top');
            top.appendChild(el('div', 'score-team-name', team.name || 'Tiimi'));

            var badges = el('div', 'score-badges');
            if (hasControl) {
                var crown = el('span', 'control-crown');
                crown.title = 'Pelilaudan hallinta';
                crown.appendChild(createCrownSvg());
                badges.appendChild(crown);
            }
            if (isLocked) {
                var lock = el('span', 'lockout-x', 'X');
                lock.title = 'Lukittu tältä kierrokselta';
                badges.appendChild(lock);
            }
            if (badges.childNodes.length > 0) {
                top.appendChild(badges);
            }

            var scoreNum = Number(team.score) || 0;
            var val = el('div', scoreNum < 0 ? 'score-value is-negative' : 'score-value', formatPoints(scoreNum));

            card.appendChild(top);
            card.appendChild(val);
            dom.scoreboardTeams.appendChild(card);
        });
    }

    function handleSfxEvent(state, isInitialSnapshot) {
        var evt = state.sfx_event;
        if (!evt || !evt.id) return;

        if (isInitialSnapshot) {
            // Never replay pre-existing SFX on initial page load / refresh
            lastSfxEventId = evt.id;
            return;
        }

        if (evt.id === lastSfxEventId) return;
        lastSfxEventId = evt.id;

        if (evt.type === 'timeout') {
            var clueId = state.active_clue ? state.active_clue.clue_id : null;
            if (lastTimeoutSfx.clueId === clueId && (Date.now() - lastTimeoutSfx.at) < 1800) {
                return;
            }
        }

        if (global.JeopartyAudio && evt.type) {
            global.JeopartyAudio.playSfx(evt.type);
        }
    }

    function renderState(state, meta) {
        if (!state || typeof state !== 'object') return;
        currentState = state;
        if (global.JeopartyI18n && state.settings && state.settings.language) {
            if (global.JeopartyI18n.getLang() !== state.settings.language) {
                sigLobby = '';
                sigBoard = '';
                sigFinished = '';
                sigScoreboard = '';
            }
            global.JeopartyI18n.setLang(state.settings.language);
        }
        if (meta && typeof meta.clockOffsetMs === 'number' && Number.isFinite(meta.clockOffsetMs)) {
            clockOffsetMs = meta.clockOffsetMs;
        }

        var isInitialSnapshot = !hasReceivedInitialState;
        hasReceivedInitialState = true;

        var phase = state.phase || 'lobby';

        renderBroadcastHeader(state);

        if (dom.viewLobby) dom.viewLobby.classList.toggle('hidden', phase !== 'lobby');
        if (dom.viewBoard) dom.viewBoard.classList.toggle('hidden', phase !== 'board');
        if (dom.viewClue) dom.viewClue.classList.toggle('hidden', phase !== 'clue');
        if (dom.viewFinished) dom.viewFinished.classList.toggle('hidden', phase !== 'finished');

        if (phase === 'lobby') {
            renderLobby(state);
            resetCountdownTracker();
        } else if (phase === 'board') {
            renderBoard(state);
            resetCountdownTracker();
        } else if (phase === 'clue') {
            renderClue(state, isInitialSnapshot);
        } else if (phase === 'finished') {
            renderFinished(state);
            resetCountdownTracker();
        }

        renderScoreboard(state);
        lastPhase = phase;
        if (phase === 'clue') {
            startAnimationLoop();
        } else {
            stopAnimationLoop();
        }

        // Audio & SFX synchronization
        handleSfxEvent(state, isInitialSnapshot);
        if (global.JeopartyAudio) {
            global.JeopartyAudio.syncAudioState(state.audio_state || null);
        }
    }

    /* ======================================================================
       60fps Animation Loop (Visualizer + Countdown — active in clue phase)
       ====================================================================== */

    var animFrameId = null;

    function animationFrameLoop() {
        animFrameId = null;
        if (!currentState || currentState.phase !== 'clue' || !currentState.active_clue) {
            return;
        }
        var st = currentState.active_clue.status;
        if (st === 'ready' || st === 'playing' || st === 'awaiting_resume') {
            if (global.JeopartyAudio && vizBars.length > 0) {
                var levels = global.JeopartyAudio.getVisualizerLevels(vizBars.length);
                for (var i = 0; i < vizBars.length; i++) {
                    vizBars[i].style.transform = 'scaleY(' + levels[i].toFixed(3) + ')';
                }
            }
        } else if (st === 'buzzed') {
            updateCountdownFrame();
        }
        animFrameId = global.requestAnimationFrame(animationFrameLoop);
    }

    function startAnimationLoop() {
        if (animFrameId === null) {
            animFrameId = global.requestAnimationFrame(animationFrameLoop);
        }
    }

    function stopAnimationLoop() {
        if (animFrameId !== null) {
            global.cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
    }

    /* ======================================================================
       Bootstrap
       ====================================================================== */

    function init() {
        cacheDom();
        initVisualizerBars();
        initJoinUrl();
        updateAudioIndicator();
        updateFullscreenUi();

        if (dom.unlockBtn) {
            dom.unlockBtn.addEventListener('click', handleUnlockClick);
        }
        if (dom.audioPill) {
            dom.audioPill.addEventListener('click', handleHeaderAudioClick);
        }
        if (dom.fullscreenBtn) {
            dom.fullscreenBtn.addEventListener('click', toggleFullscreen);
        }

        document.addEventListener('fullscreenchange', updateFullscreenUi);
        document.addEventListener('keydown', handleKeyDown);

        if (global.JeopartyRealtime && typeof global.JeopartyRealtime.connect === 'function') {
            global.JeopartyRealtime.connect({
                view: 'public',
                onState: renderState,
                onStatus: updateSyncStatus
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})(window);
