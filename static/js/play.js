/**
 * Jeoparty — Tiimin painike (/play)
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'jeoparty_team';
    const t = (key, vars) => (window.JeopartyI18n ? window.JeopartyI18n.t(key, vars) : key);
    let teamColors = (window.JeopartyRealtime && window.JeopartyRealtime.TEAM_COLORS) || ['#E8C568'];

    const ICONS = {
        wait: '<svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>',
        music: '<svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>',
        buzzReady: '<svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>',
        mic: '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line></svg>',
        lock: '<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
        star: '<svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>',
        half: '<svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 3v18"></path><path d="M12 8h5"></path><path d="M12 12h6.5"></path><path d="M12 16h5"></path></svg>'
    };

    let currentState = null;
    let savedTeam = loadSavedTeam();
    let pendingReconnectId = savedTeam?.team_id || null;
    let selectedColor = savedTeam?.team_color || teamColors[0];
    let clockOffsetMs = 0;
    let buzzInFlight = false;
    let canBuzzNow = false;
    let lateBuzzDeltaMs = null;
    let activeClueTrackerId = null;
    let clueStartScore = null;
    let toastTimer = null;

    const els = {
        playToast: document.getElementById('playToast'),
        joinScreen: document.getElementById('joinScreen'),
        joinForm: document.getElementById('joinForm'),
        joinNameInput: document.getElementById('joinNameInput'),
        joinColorSwatches: document.getElementById('joinColorSwatches'),
        joinErrorMsg: document.getElementById('joinErrorMsg'),
        joinSubmitBtn: document.getElementById('joinSubmitBtn'),

        buzzerScreen: document.getElementById('buzzerScreen'),
        hudConnPill: document.getElementById('hudConnPill'),
        hudConnDot: document.getElementById('hudConnDot'),
        hudConnText: document.getElementById('hudConnText'),
        hudTeamDot: document.getElementById('hudTeamDot'),
        hudTeamName: document.getElementById('hudTeamName'),
        hudTurnBadge: document.getElementById('hudTurnBadge'),
        hudScorePill: document.getElementById('hudScorePill'),
        leaveTeamBtn: document.getElementById('leaveTeamBtn'),

        clueContextStrip: document.getElementById('clueContextStrip'),
        clueContextCategory: document.getElementById('clueContextCategory'),
        clueContextValue: document.getElementById('clueContextValue'),
        clueContextSteal: document.getElementById('clueContextSteal'),

        lateReactionBadge: document.getElementById('lateReactionBadge'),
        mainBuzzerBtn: document.getElementById('mainBuzzerBtn'),
        buzzerIconWrap: document.getElementById('buzzerIconWrap'),
        buzzerMainText: document.getElementById('buzzerMainText'),
        buzzerSubText: document.getElementById('buzzerSubText'),
        buzzerCountdownWrap: document.getElementById('buzzerCountdownWrap'),
        buzzerCountdownBar: document.getElementById('buzzerCountdownBar'),
        buzzerCountdownSec: document.getElementById('buzzerCountdownSec'),

        playRevealCard: document.getElementById('playRevealCard'),
        playRevealSong: document.getElementById('playRevealSong'),
        playRevealYear: document.getElementById('playRevealYear'),
        playRevealOutcome: document.getElementById('playRevealOutcome'),

        playFinishedCard: document.getElementById('playFinishedCard'),
        playFinalRank: document.getElementById('playFinalRank'),
        playFinalTeamName: document.getElementById('playFinalTeamName'),
        playFinalScore: document.getElementById('playFinalScore'),
        playFinalSub: document.getElementById('playFinalSub'),

        leaveConfirmModal: document.getElementById('leaveConfirmModal'),
        cancelLeaveBtn: document.getElementById('cancelLeaveBtn'),
        confirmLeaveBtn: document.getElementById('confirmLeaveBtn')
    };

    function loadSavedTeam() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (parsed && parsed.team_id) return parsed;
        } catch (_) {
            // Ignore corrupted storage
        }
        return null;
    }

    function saveTeam(team) {
        savedTeam = {
            team_id: team.id,
            team_name: team.name,
            team_color: team.color || teamColors[0]
        };
        pendingReconnectId = team.id;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(savedTeam));
        } catch (_) {
            // Ignore private mode quota error
        }
    }

    function clearSavedTeam() {
        savedTeam = null;
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch (_) {
            // Ignore
        }
    }

    function parseTimestampMs(val) {
        return window.JeopartyRealtime && typeof window.JeopartyRealtime.parseServerTimeMs === 'function'
            ? window.JeopartyRealtime.parseServerTimeMs(val)
            : null;
    }

    function showToast(message, variant = 'info') {
        clearTimeout(toastTimer);
        els.playToast.textContent = message;
        els.playToast.className = `play-toast play-toast--${variant}`;
        toastTimer = setTimeout(() => {
            els.playToast.classList.add('hidden');
        }, 3500);
    }

    function showJoinError(message) {
        if (!message) {
            els.joinErrorMsg.textContent = '';
            els.joinErrorMsg.classList.add('hidden');
            return;
        }
        els.joinErrorMsg.textContent = message;
        els.joinErrorMsg.classList.remove('hidden');
    }

    async function apiRequest(path, method = 'POST', payload = undefined, { allowRejected = false } = {}) {
        return window.JeopartyRealtime.requestJson(path, method, payload, { allowRejected });
    }

    function syncJoinSwatches() {
        const norm = String(selectedColor || '').toLowerCase();
        els.joinColorSwatches.querySelectorAll('.swatch-btn').forEach((btn) => {
            const active = btn.dataset.color.toLowerCase() === norm;
            btn.classList.toggle('is-selected', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function renderJoinSwatches() {
        const colorsKey = teamColors.join(',');
        if (els.joinColorSwatches._colorsKey !== colorsKey) {
            els.joinColorSwatches._colorsKey = colorsKey;
            els.joinColorSwatches.innerHTML = teamColors.map((color) => `
                <button
                    type="button"
                    class="swatch-btn swatch-btn--lg"
                    data-color="${color}"
                    style="--swatch-color: ${color};"
                    aria-label="Väri ${color}"
                    aria-pressed="false"
                ></button>
            `).join('');

            if (!els.joinColorSwatches._swatchBound) {
                els.joinColorSwatches._swatchBound = true;
                els.joinColorSwatches.addEventListener('click', (e) => {
                    const btn = e.target.closest('.swatch-btn');
                    if (!btn) return;
                    selectedColor = btn.dataset.color;
                    syncJoinSwatches();
                });
            }
        }
        syncJoinSwatches();
    }

    function showJoinScreen(prefillName = '', prefillColor = '') {
        if (prefillName && !els.joinNameInput.value) {
            els.joinNameInput.value = prefillName;
        }
        if (prefillColor) {
            selectedColor = prefillColor;
            renderJoinSwatches();
        }
        els.joinScreen.classList.remove('hidden');
        els.buzzerScreen.classList.add('hidden');
    }

    function showBuzzerScreen() {
        els.joinScreen.classList.add('hidden');
        els.buzzerScreen.classList.remove('hidden');
    }

    function updateConnectionDot(status) {
        let isConnected = false;
        if (status === true) {
            isConnected = true;
        } else if (typeof status === 'string') {
            isConnected = ['connected', 'open', 'live', 'sse', 'polling', 'ok'].includes(status.toLowerCase());
        } else if (status && typeof status === 'object') {
            isConnected = Boolean(status.connected) || ['connected', 'open', 'live'].includes(String(status.state || status.status || '').toLowerCase());
        }
        els.hudConnDot.className = `hud-conn-dot ${isConnected ? 'is-connected' : 'is-connecting'}`;
        if (els.hudConnText) {
            els.hudConnText.textContent = isConnected ? t('play.conn_live') : t('play.conn_connecting');
        }
        if (els.hudConnPill) {
            els.hudConnPill.title = isConnected ? 'Yhdistetty peliin' : 'Yhdistetään peliin...';
        }
    }

    function setBuzzerAppearance({ modifier, disabled, iconHtml, title, sub = '', showCountdown = false, myColor = '#E8C568' }) {
        canBuzzNow = !disabled;
        els.mainBuzzerBtn.className = `tactile-buzzer ${modifier}`;
        els.mainBuzzerBtn.style.setProperty('--my-team-color', myColor);
        els.mainBuzzerBtn.disabled = disabled;
        els.buzzerIconWrap.innerHTML = iconHtml;
        els.buzzerMainText.textContent = title;
        els.buzzerSubText.textContent = sub;
        els.buzzerSubText.classList.toggle('hidden', !sub);
        els.buzzerCountdownWrap.classList.toggle('hidden', !showCountdown);
    }

    function updateCountdownBar() {
        const state = currentState;
        const ac = state?.active_clue;
        if (!state || state.phase !== 'clue' || !ac || els.buzzerCountdownWrap.classList.contains('hidden')) {
            return;
        }

        const deadlineMs = parseTimestampMs(ac.answer_deadline);
        const totalSec = Math.max(1, Number(state.settings?.answer_timer_sec || 10));

        if (!deadlineMs) {
            els.buzzerCountdownBar.style.width = '100%';
            els.buzzerCountdownSec.textContent = `${totalSec.toFixed(0)} s`;
            return;
        }

        const remainingMs = Math.max(0, deadlineMs - (Date.now() + clockOffsetMs));
        const remainingSec = remainingMs / 1000;
        const pct = Math.max(0, Math.min(100, (remainingSec / totalSec) * 100));
        els.buzzerCountdownBar.style.width = `${pct.toFixed(1)}%`;
        els.buzzerCountdownSec.textContent = `${remainingSec.toFixed(1)} s`;
    }

    function renderTeamHud(state, myTeam) {
        const teamColor = myTeam.color || '#E8C568';
        els.hudTeamDot.style.backgroundColor = teamColor;
        els.hudTeamName.textContent = myTeam.name;
        els.hudScorePill.textContent = t('common.points_short', { n: myTeam.score });
        els.hudTurnBadge.classList.toggle('hidden', state.board_control_team_id !== myTeam.id);
    }

    function renderPlayView(state, myTeam) {
        renderTeamHud(state, myTeam);
        const phase = state.phase || 'lobby';
        const ac = state.active_clue;

        // Track clue changes & initial score for outcome delta on reveal
        if (phase === 'clue' && ac) {
            if (activeClueTrackerId !== ac.clue_id) {
                activeClueTrackerId = ac.clue_id;
                clueStartScore = myTeam.score;
                lateBuzzDeltaMs = null;
            }
            if (ac.status !== 'buzzed') {
                lateBuzzDeltaMs = null;
            }
        } else {
            activeClueTrackerId = null;
            clueStartScore = null;
            lateBuzzDeltaMs = null;
        }

        // Context strip during clue
        if (phase === 'clue' && ac) {
            els.clueContextStrip.classList.remove('hidden');
            els.clueContextCategory.textContent = ac.category_name || t('common.category_fallback');
            const valueLabel = ac.is_daily_double && ac.wager
                ? t('play.wager_badge', { wager: ac.wager })
                : t('common.points_short', { n: ac.value });
            els.clueContextValue.textContent = valueLabel;
            if (ac.half_awarded && ac.remaining_points != null) {
                els.clueContextSteal.textContent = t('play.steal_badge', { pts: ac.remaining_points });
                els.clueContextSteal.classList.remove('hidden');
            } else {
                els.clueContextSteal.classList.add('hidden');
            }
        } else {
            els.clueContextStrip.classList.add('hidden');
        }

        // Toggle major stage cards
        const isFinished = phase === 'finished';
        const isRevealed = phase === 'clue' && ac && ac.status === 'revealed';

        els.mainBuzzerBtn.classList.toggle('hidden', isFinished || isRevealed);
        els.playRevealCard.classList.toggle('hidden', !isRevealed);
        els.playFinishedCard.classList.toggle('hidden', !isFinished);

        // Late buzz badge visibility
        const showLateBadge = phase === 'clue' && ac?.status === 'buzzed' && ac.buzzed_team_id !== myTeam.id && lateBuzzDeltaMs != null;
        els.lateReactionBadge.classList.toggle('hidden', !showLateBadge);
        if (showLateBadge) {
            els.lateReactionBadge.textContent = t('play.late_badge', { ms: lateBuzzDeltaMs });
        }

        if (isFinished) {
            const teams = [...(state.teams || [])].sort((a, b) => {
                if (a.rank != null && b.rank != null && a.rank !== b.rank) return a.rank - b.rank;
                return (b.score || 0) - (a.score || 0);
            });
            const idx = teams.findIndex((tItem) => tItem.id === myTeam.id);
            const rank = myTeam.rank ?? (idx >= 0 ? idx + 1 : 1);

            els.playFinalRank.textContent = `#${rank}`;
            els.playFinalRank.className = `play-finished-card__rank ${rank === 1 ? 'is-gold' : rank === 2 ? 'is-silver' : rank === 3 ? 'is-bronze' : ''}`;
            els.playFinalTeamName.textContent = myTeam.name;
            els.playFinalScore.textContent = t('play.finished_score', { score: myTeam.score });
            els.playFinalSub.textContent = rank === 1
                ? t('play.finished_winner')
                : t('play.finished_rank', { rank, total: teams.length });
            return;
        }

        if (isRevealed) {
            const rev = ac.reveal || ac;
            const artist = rev.artist || ac.artist || '';
            const title = rev.title || ac.title || '';
            const year = rev.year || ac.year || '';
            els.playRevealSong.textContent = [artist, title].filter(Boolean).join(' — ') || t('play.reveal_fallback');
            if (year) {
                els.playRevealYear.textContent = t('common.year_label', { year });
                els.playRevealYear.classList.remove('hidden');
            } else {
                els.playRevealYear.classList.add('hidden');
            }

            const delta = clueStartScore != null ? myTeam.score - clueStartScore : 0;
            if (delta > 0) {
                els.playRevealOutcome.className = 'play-reveal-card__outcome is-gain';
                els.playRevealOutcome.textContent = t('play.reveal_gain', { delta });
            } else if (delta < 0) {
                els.playRevealOutcome.className = 'play-reveal-card__outcome is-loss';
                els.playRevealOutcome.textContent = t('play.reveal_loss', { delta });
            } else {
                els.playRevealOutcome.className = 'play-reveal-card__outcome is-neutral';
                els.playRevealOutcome.textContent = t('play.reveal_neutral');
            }
            return;
        }

        if (phase === 'lobby' || phase === 'board') {
            canBuzzNow = false;
            const sub = phase === 'lobby'
                ? t('play.wait_lobby')
                : state.board_control_team_id === myTeam.id
                    ? t('play.wait_my_turn')
                    : t('play.wait_other_turn');
            setBuzzerAppearance({
                modifier: 'buzzer--waiting',
                disabled: true,
                iconHtml: ICONS.wait,
                title: t('play.wait_title'),
                sub
            });
            return;
        }

        if (phase === 'clue' && ac) {
            const lockedOut = (ac.locked_out_team_ids || []).includes(myTeam.id);

            if (ac.is_daily_double) {
                if (ac.daily_double_team_id === myTeam.id) {
                    const hasDeadline = Boolean(ac.answer_deadline);
                    const wagerText = ac.wager ? t('play.dd_wager_set', { wager: ac.wager }) : t('play.dd_wager_setting');
                    setBuzzerAppearance({
                        modifier: 'buzzer--daily-double-me',
                        disabled: true,
                        iconHtml: ICONS.star,
                        title: t('play.dd_my_title'),
                        sub: wagerText,
                        showCountdown: hasDeadline,
                        myColor: myTeam.color
                    });
                    updateCountdownBar();
                } else {
                    const ddTeam = (state.teams || []).find((tItem) => tItem.id === ac.daily_double_team_id);
                    const ddName = ddTeam?.name || t('common.team_fallback');
                    setBuzzerAppearance({
                        modifier: 'buzzer--daily-double-other',
                        disabled: true,
                        iconHtml: ICONS.star,
                        title: t('play.dd_other_title'),
                        sub: t('play.dd_other_sub', { team: ddName })
                    });
                }
                return;
            }

            if (ac.status === 'buzzed' && ac.buzzed_team_id === myTeam.id) {
                setBuzzerAppearance({
                    modifier: 'buzzer--buzzed-me',
                    disabled: true,
                    iconHtml: ICONS.mic,
                    title: t('play.buzzed_me_title'),
                    sub: t('play.buzzed_me_sub'),
                    showCountdown: true,
                    myColor: myTeam.color
                });
                updateCountdownBar();
                return;
            }

            if (lockedOut || ac.half_awarded_team_id === myTeam.id) {
                if (ac.half_awarded_team_id === myTeam.id) {
                    setBuzzerAppearance({
                        modifier: 'buzzer--half-awarded',
                        disabled: true,
                        iconHtml: ICONS.half,
                        title: t('play.half_title'),
                        sub: ac.status === 'buzzed' && ac.buzzed_team_name ? t('play.other_answering', { team: ac.buzzed_team_name }) : t('play.half_wait')
                    });
                } else {
                    setBuzzerAppearance({
                        modifier: 'buzzer--locked-out',
                        disabled: true,
                        iconHtml: ICONS.lock,
                        title: t('play.locked_title'),
                        sub: ac.status === 'buzzed' && ac.buzzed_team_name ? t('play.other_answering', { team: ac.buzzed_team_name }) : t('play.locked_sub')
                    });
                }
                return;
            }

            if (ac.status === 'buzzed') {
                const winnerName = ac.buzzed_team_name || t('common.team_fallback');
                setBuzzerAppearance({
                    modifier: 'buzzer--buzzed-other',
                    disabled: true,
                    iconHtml: ICONS.mic,
                    title: t('play.buzzed_other_title', { team: winnerName }),
                    sub: t('play.buzzed_other_sub')
                });
                return;
            }

            if (ac.buzzers_open) {
                const isSteal = Boolean(ac.half_awarded) || (ac.locked_out_team_ids?.length || 0) > 0;
                setBuzzerAppearance({
                    modifier: 'buzzer--ready',
                    disabled: false,
                    iconHtml: ICONS.buzzReady,
                    title: isSteal ? t('play.buzz_steal_title') : t('play.buzz_ready_title'),
                    sub: ac.half_awarded && ac.remaining_points != null
                        ? t('play.buzz_steal_sub', { pts: ac.remaining_points })
                        : t('play.buzz_ready_sub')
                });
                return;
            }

            setBuzzerAppearance({
                modifier: 'buzzer--locked-listen',
                disabled: true,
                iconHtml: ICONS.music,
                title: t('play.buzz_locked_title'),
                sub: ac.status === 'awaiting_resume' ? t('play.buzz_resume_sub') : t('play.buzz_locked_sub')
            });
        }
    }

    function applyState(state, meta) {
        if (!state) return;
        currentState = state;
        if (window.JeopartyI18n && state.settings?.language) {
            window.JeopartyI18n.setLang(state.settings.language);
        }

        if (Array.isArray(state.team_colors) && state.team_colors.length) {
            const incomingKey = state.team_colors.join(',');
            if (incomingKey !== teamColors.join(',')) {
                teamColors = state.team_colors.slice();
                renderJoinSwatches();
            }
        }

        if (meta && typeof meta.clockOffsetMs === 'number' && Number.isFinite(meta.clockOffsetMs)) {
            clockOffsetMs = meta.clockOffsetMs;
        } else {
            const serverNowMs = parseTimestampMs(state.server_now);
            if (serverNowMs !== null) {
                clockOffsetMs = serverNowMs - Date.now();
            }
        }

        if (!savedTeam?.team_id) {
            showJoinScreen();
            return;
        }

        const myTeam = (state.teams || []).find((t) => t.id === savedTeam.team_id);
        if (!myTeam) {
            const oldName = savedTeam.team_name;
            const oldColor = savedTeam.team_color;
            clearSavedTeam();
            showJoinScreen(oldName, oldColor);
            showToast('Sinut palautettiin tiimin valintaan', 'warn');
            return;
        }

        if (myTeam.name !== savedTeam.team_name || myTeam.color !== savedTeam.team_color) {
            saveTeam(myTeam);
        }

        showBuzzerScreen();
        renderPlayView(state, myTeam);
    }

    async function handleBuzzTrigger() {
        if (!canBuzzNow || buzzInFlight || !savedTeam?.team_id) return;
        buzzInFlight = true;
        els.mainBuzzerBtn.classList.add('is-pressed');
        try {
            if (typeof navigator.vibrate === 'function') {
                navigator.vibrate(50);
            }
        } catch (_) {
            // Ignore vibration restrictions
        }

        try {
            const res = await apiRequest('/api/buzz', 'POST', { team_id: savedTeam.team_id }, { allowRejected: true });
            if (res && res.accepted === false) {
                if (res.delta_ms != null) {
                    lateBuzzDeltaMs = Math.max(1, Math.round(res.delta_ms));
                } else if (res.error) {
                    showToast(res.error, 'warn');
                }
            }
            if (res && res.state) {
                applyState(res.state);
            }
        } catch (err) {
            showToast(err?.message || 'Painallus ei mennyt perille. Tarkista Wi-Fi-yhteys ja yritä uudelleen.', 'error');
        } finally {
            buzzInFlight = false;
            setTimeout(() => els.mainBuzzerBtn.classList.remove('is-pressed'), 140);
        }
    }

    function bindEvents() {
        renderJoinSwatches();

        els.joinForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            showJoinError('');
            const name = els.joinNameInput.value.trim();
            if (!name) {
                showJoinError('Syötä tiimille nimi ennen liittymistä.');
                els.joinNameInput.focus();
                return;
            }
            if (name.length > 32) {
                showJoinError('Tiimin nimi voi olla enintään 32 merkkiä.');
                return;
            }

            els.joinSubmitBtn.disabled = true;
            els.joinSubmitBtn.textContent = 'LIITYTÄÄN...';
            try {
                const payload = {
                    name,
                    color: selectedColor
                };
                if (pendingReconnectId) {
                    payload.reconnect_id = pendingReconnectId;
                }
                const res = await apiRequest('/api/teams', 'POST', payload);
                if (res?.team) {
                    saveTeam(res.team);
                    if (res.state) {
                        applyState(res.state);
                    } else if (currentState) {
                        applyState(currentState);
                    } else {
                        showBuzzerScreen();
                    }
                }
            } catch (err) {
                showJoinError(err?.message || 'Liittyminen epäonnistui. Kokeile toista nimeä.');
            } finally {
                els.joinSubmitBtn.disabled = false;
                els.joinSubmitBtn.textContent = 'LIITY PELIIN!';
            }
        });

        els.mainBuzzerBtn.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            e.preventDefault();
            handleBuzzTrigger();
        });

        els.mainBuzzerBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleBuzzTrigger();
            }
        });

        els.leaveTeamBtn.addEventListener('click', () => {
            els.leaveConfirmModal.classList.remove('hidden');
        });

        els.cancelLeaveBtn.addEventListener('click', () => {
            els.leaveConfirmModal.classList.add('hidden');
        });

        els.confirmLeaveBtn.addEventListener('click', () => {
            els.leaveConfirmModal.classList.add('hidden');
            pendingReconnectId = null;
            clearSavedTeam();
            els.joinNameInput.value = '';
            showJoinError('');
            showJoinScreen();
        });

        els.leaveConfirmModal.addEventListener('click', (e) => {
            if (e.target === els.leaveConfirmModal) {
                els.leaveConfirmModal.classList.add('hidden');
            }
        });
    }

    function init() {
        bindEvents();

        if (savedTeam?.team_id) {
            showBuzzerScreen();
            els.hudTeamDot.style.backgroundColor = savedTeam.team_color || '#E8C568';
            els.hudTeamName.textContent = savedTeam.team_name || 'Tiimi';
            setBuzzerAppearance({
                modifier: 'buzzer--waiting',
                disabled: true,
                iconHtml: ICONS.wait,
                title: 'YHDISTETÄÄN PELIIN...',
                sub: 'Haetaan pelin tilannetta'
            });
        } else {
            showJoinScreen();
        }

        setInterval(updateCountdownBar, 60);

        if (window.JeopartyRealtime && typeof window.JeopartyRealtime.connect === 'function') {
            window.JeopartyRealtime.connect({
                view: 'public',
                onState: (state, meta) => {
                    updateConnectionDot('connected');
                    applyState(state, meta);
                },
                onStatus: (status) => {
                    updateConnectionDot(status);
                }
            });
        } else {
            showToast('JeopartyRealtime-moduulia ei löydy.', 'error');
        }
    }

    init();
})();
