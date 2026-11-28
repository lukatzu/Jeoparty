/**
 * Jeoparty — Juontajan ohjauspaneeli (/host)
 */
(function () {
    'use strict';

    const t = (key, vars) => (window.JeopartyI18n ? window.JeopartyI18n.t(key, vars) : key);
    let teamColors = (window.JeopartyRealtime && window.JeopartyRealtime.TEAM_COLORS) || ['#E8C568'];

    function getStatusLabel(status) {
        const keyMap = {
            daily_double_wager: 'host.status_daily_double_wager',
            ready: 'host.status_ready',
            playing: 'host.status_playing',
            buzzed: 'host.status_buzzed',
            awaiting_resume: 'host.status_awaiting_resume',
            revealed: 'host.status_revealed'
        };
        return keyMap[status] ? t(keyMap[status]) : status;
    }

    function getResultLabel(result) {
        const keyMap = {
            full: 'host.result_full',
            half: 'host.result_half',
            wrong: 'host.result_wrong'
        };
        return keyMap[result] ? t(keyMap[result]) : (result || '');
    }

    let currentState = null;
    let clockOffsetMs = 0;
    let selectedNewColor = teamColors[0];
    let selectedEditColor = teamColors[0];
    let lastWagerClueId = null;
    let lastBoardSignature = '';
    let lastTeamsSignature = '';
    let lastEventsSignature = '';
    let isDraggingVolume = false;
    let isDraggingSeek = false;
    let volumeThrottleTimer = null;
    let toastTimer = null;
    let timerInterval = null;
    let pendingConfirmAction = null;

    let editorDraftBoard = null;
    let editorAudioFiles = [];
    let editorSavedBoards = [];
    let editorSelectedCatIdx = 0;
    let editorSelectedClueIdx = 0;
    let editorPrevSrc = '';
    let playlistPreviewItems = [];
    let playlistJobPollTimer = null;
    let activeBatchJobId = null;

    // Cached DOM references
    const els = {
        connStatusPill: document.getElementById('connStatusPill'),
        connStatusText: document.getElementById('connStatusText'),
        tvAudioPill: document.getElementById('tvAudioPill'),
        tvAudioText: document.getElementById('tvAudioText'),
        phaseBtns: Array.from(document.querySelectorAll('.phase-btn')),
        openBoardEditorBtn: document.getElementById('openBoardEditorBtn'),
        reloadBoardBtn: document.getElementById('reloadBoardBtn'),
        openResetModalBtn: document.getElementById('openResetModalBtn'),
        hostToast: document.getElementById('hostToast'),

        phaseLobby: document.getElementById('phaseLobby'),
        phaseBoard: document.getElementById('phaseBoard'),
        phaseClue: document.getElementById('phaseClue'),
        phaseFinished: document.getElementById('phaseFinished'),

        lobbyBoardTitle: document.getElementById('lobbyBoardTitle'),
        lobbyBoardSubtitle: document.getElementById('lobbyBoardSubtitle'),
        lobbyTeamCount: document.getElementById('lobbyTeamCount'),
        lobbyAudioReady: document.getElementById('lobbyAudioReady'),
        lobbyClueCount: document.getElementById('lobbyClueCount'),
        lobbyTeamsGrid: document.getElementById('lobbyTeamsGrid'),
        startGameBtn: document.getElementById('startGameBtn'),

        boardStatusBanner: document.getElementById('boardStatusBanner'),
        mirrorBoard: document.getElementById('mirrorBoard'),

        clueCategoryBadge: document.getElementById('clueCategoryBadge'),
        clueValueBadge: document.getElementById('clueValueBadge'),
        clueDdBadge: document.getElementById('clueDdBadge'),
        clueHalfBadge: document.getElementById('clueHalfBadge'),
        clueStatusBadge: document.getElementById('clueStatusBadge'),
        clueSpoilerTitle: document.getElementById('clueSpoilerTitle'),
        clueSpoilerYear: document.getElementById('clueSpoilerYear'),
        clueSpoilerHint: document.getElementById('clueSpoilerHint'),

        ddWagerPanel: document.getElementById('ddWagerPanel'),
        ddWagerRangeText: document.getElementById('ddWagerRangeText'),
        ddTeamSelect: document.getElementById('ddTeamSelect'),
        ddWagerInput: document.getElementById('ddWagerInput'),
        ddPresetMinBtn: document.getElementById('ddPresetMinBtn'),
        ddPresetHalfBtn: document.getElementById('ddPresetHalfBtn'),
        ddPresetMaxBtn: document.getElementById('ddPresetMaxBtn'),
        lockWagerBtn: document.getElementById('lockWagerBtn'),

        audioStateBadge: document.getElementById('audioStateBadge'),
        audioStateText: document.getElementById('audioStateText'),
        audioPlayBtn: document.getElementById('audioPlayBtn'),
        audioPauseBtn: document.getElementById('audioPauseBtn'),
        audioRestartBtn: document.getElementById('audioRestartBtn'),
        audioStopBtn: document.getElementById('audioStopBtn'),
        audioTimeCurrent: document.getElementById('audioTimeCurrent'),
        audioTimeDuration: document.getElementById('audioTimeDuration'),
        audioSeekSlider: document.getElementById('audioSeekSlider'),
        audioSkipBackBtn: document.getElementById('audioSkipBackBtn'),
        audioSkipFwdBtn: document.getElementById('audioSkipFwdBtn'),
        audioSkipFwd30Btn: document.getElementById('audioSkipFwd30Btn'),
        audioVolumeSlider: document.getElementById('audioVolumeSlider'),
        audioVolumePct: document.getElementById('audioVolumePct'),
        ddTimerActionWrap: document.getElementById('ddTimerActionWrap'),
        ddStartTimerBtn: document.getElementById('ddStartTimerBtn'),

        buzzersStateBadge: document.getElementById('buzzersStateBadge'),
        toggleBuzzersBtn: document.getElementById('toggleBuzzersBtn'),
        clearBuzzBtn: document.getElementById('clearBuzzBtn'),
        buzzerEligibilityNote: document.getElementById('buzzerEligibilityNote'),

        judgingPanel: document.getElementById('judgingPanel'),
        answeringTeamDot: document.getElementById('answeringTeamDot'),
        answeringTeamName: document.getElementById('answeringTeamName'),
        hostTimerValue: document.getElementById('hostTimerValue'),
        hostTimerBar: document.getElementById('hostTimerBar'),
        judgeFullBtn: document.getElementById('judgeFullBtn'),
        judgeFullDelta: document.getElementById('judgeFullDelta'),
        judgeHalfBtn: document.getElementById('judgeHalfBtn'),
        judgeHalfDelta: document.getElementById('judgeHalfDelta'),
        judgeWrongBtn: document.getElementById('judgeWrongBtn'),
        judgeWrongDelta: document.getElementById('judgeWrongDelta'),

        awaitingResumePanel: document.getElementById('awaitingResumePanel'),
        lastJudgmentText: document.getElementById('lastJudgmentText'),
        unlockedCountBadge: document.getElementById('unlockedCountBadge'),
        resumeStealBtn: document.getElementById('resumeStealBtn'),
        resumeRevealBtn: document.getElementById('resumeRevealBtn'),

        revealClueBtn: document.getElementById('revealClueBtn'),
        cancelClueBtn: document.getElementById('cancelClueBtn'),
        backToBoardBtn: document.getElementById('backToBoardBtn'),

        finishedRankingsList: document.getElementById('finishedRankingsList'),
        finishedBackBoardBtn: document.getElementById('finishedBackBoardBtn'),
        finishedNewGameBtn: document.getElementById('finishedNewGameBtn'),

        sidebarTeamCount: document.getElementById('sidebarTeamCount'),
        addTeamForm: document.getElementById('addTeamForm'),
        newTeamNameInput: document.getElementById('newTeamNameInput'),
        newTeamSwatches: document.getElementById('newTeamSwatches'),
        teamsList: document.getElementById('teamsList'),

        negativePenaltyToggle: document.getElementById('negativePenaltyToggle'),
        answerTimerInput: document.getElementById('answerTimerInput'),
        eventLogList: document.getElementById('eventLogList'),

        resetModal: document.getElementById('resetModal'),
        resetKeepTeamsBtn: document.getElementById('resetKeepTeamsBtn'),
        resetClearTeamsBtn: document.getElementById('resetClearTeamsBtn'),
        closeResetModalBtn: document.getElementById('closeResetModalBtn'),

        editTeamModal: document.getElementById('editTeamModal'),
        editTeamForm: document.getElementById('editTeamForm'),
        editTeamIdInput: document.getElementById('editTeamIdInput'),
        editTeamNameInput: document.getElementById('editTeamNameInput'),
        editTeamScoreInput: document.getElementById('editTeamScoreInput'),
        editTeamSwatches: document.getElementById('editTeamSwatches'),
        closeEditTeamModalBtn: document.getElementById('closeEditTeamModalBtn'),

        confirmModal: document.getElementById('confirmModal'),
        confirmModalTitle: document.getElementById('confirmModalTitle'),
        confirmModalDesc: document.getElementById('confirmModalDesc'),
        confirmCancelBtn: document.getElementById('confirmCancelBtn'),
        confirmOkBtn: document.getElementById('confirmOkBtn'),

        boardEditorModal: document.getElementById('boardEditorModal'),
        editorAudioFileCount: document.getElementById('editorAudioFileCount'),
        editorAutoGenerateBtn: document.getElementById('editorAutoGenerateBtn'),
        rescanAudioFilesBtn: document.getElementById('rescanAudioFilesBtn'),
        closeBoardEditorBtn: document.getElementById('closeBoardEditorBtn'),
        editorBoardTitleInput: document.getElementById('editorBoardTitleInput'),
        editorBoardSubtitleInput: document.getElementById('editorBoardSubtitleInput'),
        editorAddCategoryBtn: document.getElementById('editorAddCategoryBtn'),
        editorAddRowBtn: document.getElementById('editorAddRowBtn'),
        editorOpenSavedBoardsBtn: document.getElementById('editorOpenSavedBoardsBtn'),
        editorSavedBoardsPanel: document.getElementById('editorSavedBoardsPanel'),
        closeSavedBoardsPanelBtn: document.getElementById('closeSavedBoardsPanelBtn'),
        savedBoardNameInput: document.getElementById('savedBoardNameInput'),
        saveNamedBoardBtn: document.getElementById('saveNamedBoardBtn'),
        savedBoardsList: document.getElementById('savedBoardsList'),
        editorOpenPlaylistImportBtn: document.getElementById('editorOpenPlaylistImportBtn'),
        editorPlaylistPanel: document.getElementById('editorPlaylistPanel'),
        playlistUrlInput: document.getElementById('playlistUrlInput'),
        playlistInspectBtn: document.getElementById('playlistInspectBtn'),
        closePlaylistPanelBtn: document.getElementById('closePlaylistPanelBtn'),
        playlistImportStatus: document.getElementById('playlistImportStatus'),
        playlistPreviewWrap: document.getElementById('playlistPreviewWrap'),
        playlistCategoryNameInput: document.getElementById('playlistCategoryNameInput'),
        playlistTargetModeSelect: document.getElementById('playlistTargetModeSelect'),
        playlistSelectFirst5Btn: document.getElementById('playlistSelectFirst5Btn'),
        playlistRandom5Btn: document.getElementById('playlistRandom5Btn'),
        playlistClearSelBtn: document.getElementById('playlistClearSelBtn'),
        playlistItemsList: document.getElementById('playlistItemsList'),
        playlistProgressWrap: document.getElementById('playlistProgressWrap'),
        playlistProgressFill: document.getElementById('playlistProgressFill'),
        playlistProgressText: document.getElementById('playlistProgressText'),
        playlistStartDownloadBtn: document.getElementById('playlistStartDownloadBtn'),
        playlistCancelDownloadBtn: document.getElementById('playlistCancelDownloadBtn'),
        editorGridContainer: document.getElementById('editorGridContainer'),
        editorClueForm: document.getElementById('editorClueForm'),
        editorSelectedClueLabel: document.getElementById('editorSelectedClueLabel'),
        editorDeleteClueBtn: document.getElementById('editorDeleteClueBtn'),
        editorClueAudioFileSelect: document.getElementById('editorClueAudioFileSelect'),
        editorAutofillMetaBtn: document.getElementById('editorAutofillMetaBtn'),
        editorWebQueryInput: document.getElementById('editorWebQueryInput'),
        editorWebSearchBtn: document.getElementById('editorWebSearchBtn'),
        editorWebDownloadBtn: document.getElementById('editorWebDownloadBtn'),
        editorWebFetchStatus: document.getElementById('editorWebFetchStatus'),
        editorWebResultsList: document.getElementById('editorWebResultsList'),
        editorClueValueInput: document.getElementById('editorClueValueInput'),
        editorClueDdCheckbox: document.getElementById('editorClueDdCheckbox'),
        editorClueArtistInput: document.getElementById('editorClueArtistInput'),
        editorClueTitleInput: document.getElementById('editorClueTitleInput'),
        editorClueYearInput: document.getElementById('editorClueYearInput'),
        editorClueStartSecInput: document.getElementById('editorClueStartSecInput'),
        editorClueEndSecInput: document.getElementById('editorClueEndSecInput'),
        editorClueHintInput: document.getElementById('editorClueHintInput'),
        editorPreviewAudio: document.getElementById('editorPreviewAudio'),
        editorSetStartFromPreviewBtn: document.getElementById('editorSetStartFromPreviewBtn'),
        cancelBoardEditorBtn: document.getElementById('cancelBoardEditorBtn'),
        saveBoardEditorBtn: document.getElementById('saveBoardEditorBtn')
    };

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function parseTimestampMs(val) {
        return window.JeopartyRealtime && typeof window.JeopartyRealtime.parseServerTimeMs === 'function'
            ? window.JeopartyRealtime.parseServerTimeMs(val)
            : null;
    }

    function showToast(message, variant = 'info') {
        clearTimeout(toastTimer);
        els.hostToast.textContent = message;
        els.hostToast.className = `host-toast host-toast--${variant}`;
        toastTimer = setTimeout(() => {
            els.hostToast.classList.add('hidden');
        }, 3600);
    }

    async function apiRequest(path, method = 'POST', payload = undefined, { applyResponseState = true, timeoutMs = undefined } = {}) {
        const result = await window.JeopartyRealtime.requestJson(path, method, payload, timeoutMs ? { timeoutMs } : undefined);
        if (applyResponseState && result?.state) {
            applyState(result.state);
        }
        return result;
    }

    async function runAction(fn, successMsg = '') {
        try {
            const res = await fn();
            if (successMsg) showToast(successMsg, 'success');
            return res;
        } catch (err) {
            showToast(err?.message || 'Yhteysvirhe palvelimeen. Tarkista lähiverkko ja yritä uudelleen.', 'error');
            return null;
        }
    }

    function syncSelectedSwatch(container, selectedColor) {
        const norm = String(selectedColor || '').toLowerCase();
        container.querySelectorAll('.swatch-btn').forEach((btn) => {
            const active = btn.dataset.color.toLowerCase() === norm;
            btn.classList.toggle('is-selected', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function renderSwatches(container, selectedColor, onSelect) {
        container._onSelectColor = onSelect;
        const colorsKey = teamColors.join(',');
        if (container._colorsKey !== colorsKey) {
            container._colorsKey = colorsKey;
            container.innerHTML = teamColors.map((color) => `
                <button
                    type="button"
                    class="swatch-btn"
                    data-color="${color}"
                    style="--swatch-color: ${color};"
                    aria-label="Väri ${color}"
                    aria-pressed="false"
                ></button>
            `).join('');

            if (!container._swatchBound) {
                container._swatchBound = true;
                container.addEventListener('click', (e) => {
                    const btn = e.target.closest('.swatch-btn');
                    if (!btn) return;
                    const chosen = btn.dataset.color;
                    syncSelectedSwatch(container, chosen);
                    if (typeof container._onSelectColor === 'function') {
                        container._onSelectColor(chosen);
                    }
                });
            }
        }
        syncSelectedSwatch(container, selectedColor);
    }

    function updateConnectionStatus(status) {
        let isConnected = false;
        if (status === true) {
            isConnected = true;
        } else if (typeof status === 'string') {
            isConnected = ['connected', 'open', 'live', 'sse', 'polling', 'ok'].includes(status.toLowerCase());
        } else if (status && typeof status === 'object') {
            isConnected = Boolean(status.connected) || ['connected', 'open', 'live'].includes(String(status.state || status.status || '').toLowerCase());
        }

        els.connStatusPill.className = `pill ${isConnected ? 'pill--ok' : 'pill--warn'}`;
        els.connStatusText.textContent = isConnected ? t('host.conn_ok') : t('host.conn_wait');
    }

    function openModal(modalEl) {
        modalEl.classList.remove('hidden');
    }

    function closeModal(modalEl) {
        modalEl.classList.add('hidden');
    }

    function openConfirmModal(title, desc, okLabel, onConfirm) {
        els.confirmModalTitle.textContent = title;
        els.confirmModalDesc.textContent = desc;
        els.confirmOkBtn.textContent = okLabel;
        pendingConfirmAction = onConfirm;
        openModal(els.confirmModal);
    }

    function formatLastJudgment(lj) {
        if (!lj) return '';
        if (typeof lj === 'string') return lj;
        if (lj.message) return lj.message;
        const team = lj.team_name || t('common.team_fallback');
        const resLabel = getResultLabel(lj.result);
        const delta = lj.points_delta ?? lj.delta ?? lj.points;
        const deltaStr = typeof delta === 'number' ? ` (${delta > 0 ? '+' : ''}${delta} p)` : '';
        return `${team}: ${resLabel}${deltaStr}`;
    }

    function getTeamById(state, teamId) {
        if (!teamId || !state?.teams) return null;
        return state.teams.find((t) => t.id === teamId) || null;
    }

    function getEligibleTeams(state, activeClue) {
        const teams = state?.teams || [];
        if (!activeClue) return teams;
        const locked = new Set(activeClue.locked_out_team_ids || []);
        return teams.filter((t) => !locked.has(t.id) && t.id !== activeClue.half_awarded_team_id);
    }

    function renderHeader(state) {
        const audioReady = Boolean(state.tv_audio_ready);
        els.tvAudioPill.className = `pill ${audioReady ? 'pill--ok' : 'pill--warn'}`;
        els.tvAudioText.textContent = audioReady ? t('host.tv_audio_ok') : t('host.tv_audio_warn');

        els.phaseBtns.forEach((btn) => {
            const targetPhase = btn.dataset.phase;
            const isCurrent = state.phase === targetPhase;
            btn.classList.toggle('is-active', isCurrent);
            btn.disabled = state.phase === 'clue' && targetPhase !== state.phase;
        });
    }

    function renderLobby(state) {
        const categories = state.categories || [];
        const totalClues = categories.reduce((sum, cat) => sum + (cat.clues?.length || 0), 0);
        const teams = state.teams || [];

        els.lobbyBoardTitle.textContent = state.board_title || 'Jeoparty';
        els.lobbyBoardSubtitle.textContent = state.board_subtitle || t('host.lobby_default_sub');
        els.lobbyTeamCount.textContent = teams.length === 1
            ? t('host.teams_count_one')
            : t('host.teams_count_many', { n: teams.length });
        els.lobbyAudioReady.textContent = state.tv_audio_ready ? t('host.audio_ready_val') : t('host.audio_warn_val');
        els.lobbyAudioReady.className = `readiness-item__value ${state.tv_audio_ready ? 'text-green' : 'text-amber'}`;
        els.lobbyClueCount.textContent = t('host.clues_count_val', { clues: totalClues, cats: categories.length });

        if (teams.length === 0) {
            els.lobbyTeamsGrid.innerHTML = `<p class="empty-state">${t('host.lobby_teams_empty')}</p>`;
            return;
        }

        els.lobbyTeamsGrid.innerHTML = teams.map((team) => `
            <div class="lobby-team-chip" style="--team-color: ${escapeHtml(team.color || '#E8C568')};">
                <span class="team-dot" style="background-color: ${escapeHtml(team.color || '#E8C568')};"></span>
                <span class="lobby-team-chip__name">${escapeHtml(team.name)}</span>
                <span class="lobby-team-chip__score">${escapeHtml(t('common.points_short', { n: team.score }))}</span>
            </div>
        `).join('');
    }

    function renderBoard(state) {
        const categories = state.categories || [];
        const boardSig = JSON.stringify({
            ctrl: state.board_control_team_id || null,
            cats: categories.map((c) => [
                c.id,
                c.name,
                (c.clues || []).map((cl) => [cl.id, cl.value, Boolean(cl.played), cl.daily_double, cl.artist, cl.title])
            ])
        });
        if (boardSig === lastBoardSignature) return;
        lastBoardSignature = boardSig;

        let totalClues = 0;
        let remainingClues = 0;

        categories.forEach((cat) => {
            (cat.clues || []).forEach((clue) => {
                totalClues += 1;
                if (!clue.played) remainingClues += 1;
            });
        });

        const controlTeam = getTeamById(state, state.board_control_team_id);
        const turnHtml = controlTeam
            ? `<span class="board-turn-pill"><span class="team-dot" style="background-color:${escapeHtml(controlTeam.color)}"></span>${escapeHtml(t('host.board_turn'))} <strong>${escapeHtml(controlTeam.name)}</strong></span>`
            : `<span class="muted-text">${escapeHtml(t('host.board_pick_tile'))}</span>`;

        if (totalClues > 0 && remainingClues === 0) {
            els.boardStatusBanner.className = 'board-banner board-banner--complete';
            els.boardStatusBanner.innerHTML = `
                <div>
                    <strong>${escapeHtml(t('host.board_all_played', { total: totalClues }))}</strong>
                    <span class="muted-text">${escapeHtml(t('host.board_ready_podium'))}</span>
                </div>
                <button type="button" id="goToPodiumBtn" class="btn btn--gold">
                    ${escapeHtml(t('host.board_go_podium'))}
                </button>
            `;
            document.getElementById('goToPodiumBtn')?.addEventListener('click', () => {
                runAction(() => apiRequest('/api/host/phase', 'POST', { phase: 'finished' }));
            });
        } else {
            els.boardStatusBanner.className = 'board-banner';
            els.boardStatusBanner.innerHTML = `
                <div class="board-banner__left">
                    <span class="badge badge--blue">${escapeHtml(t('host.board_remaining', { rem: remainingClues, total: totalClues }))}</span>
                    ${turnHtml}
                </div>
                <span class="muted-text">${escapeHtml(t('host.board_click_hint'))}</span>
            `;
        }

        if (categories.length === 0) {
            els.mirrorBoard.style.gridTemplateColumns = '1fr';
            els.mirrorBoard.innerHTML = `<div class="panel-card empty-state">${escapeHtml(t('host.board_empty'))}</div>`;
            return;
        }

        els.mirrorBoard.style.gridTemplateColumns = `repeat(${categories.length}, minmax(140px, 1fr))`;
        els.mirrorBoard.innerHTML = categories.map((cat) => {
            const cluesHtml = (cat.clues || []).map((clue) => {
                const isPlayed = Boolean(clue.played);
                const isDd = Boolean(clue.daily_double);
                const songLabel = [clue.artist, clue.title].filter(Boolean).join(' — ') || 'Tuntematon kappale';
                return `
                    <button
                        type="button"
                        class="mirror-tile ${isPlayed ? 'is-played' : ''} ${isDd ? 'is-dd' : ''}"
                        data-clue-id="${escapeHtml(clue.id)}"
                        ${isPlayed ? 'disabled' : ''}
                    >
                        <div class="mirror-tile__top">
                            <span class="mirror-tile__value">${clue.value}</span>
                            ${isDd ? '<span class="mirror-tile__dd">TUPLAPOTTI</span>' : ''}
                            ${isPlayed ? '<span class="mirror-tile__check" aria-label="Pelattu">✓</span>' : ''}
                        </div>
                        <div class="mirror-tile__song">${escapeHtml(songLabel)}</div>
                    </button>
                `;
            }).join('');

            return `
                <div class="mirror-col">
                    <div class="mirror-cat-header">${escapeHtml(cat.name)}</div>
                    <div class="mirror-col__tiles">${cluesHtml}</div>
                </div>
            `;
        }).join('');

        els.mirrorBoard.querySelectorAll('.mirror-tile:not([disabled])').forEach((tile) => {
            tile.addEventListener('click', () => {
                const clueId = tile.dataset.clueId;
                runAction(() => apiRequest('/api/host/select-clue', 'POST', { clue_id: clueId }));
            });
        });
    }

    function renderClue(state) {
        const ac = state.active_clue;
        if (!ac) return;

        const isDd = Boolean(ac.is_daily_double);
        const status = ac.status || 'ready';
        const baseStake = isDd && ac.wager ? Number(ac.wager) : Number(ac.value || 0);
        const remainingPoints = ac.remaining_points != null ? Number(ac.remaining_points) : baseStake;

        // Spoiler Card
        els.clueCategoryBadge.textContent = ac.category_name || 'Kategoria';
        els.clueValueBadge.textContent = isDd && ac.wager ? `Panos: ${ac.wager} p (arvo ${ac.value})` : `${ac.value} p`;
        els.clueDdBadge.classList.toggle('hidden', !isDd);

        if (ac.half_awarded) {
            els.clueHalfBadge.textContent = t('host.half_badge', { pts: remainingPoints });
            els.clueHalfBadge.classList.remove('hidden');
        } else {
            els.clueHalfBadge.classList.add('hidden');
        }

        els.clueStatusBadge.textContent = getStatusLabel(status);
        els.clueStatusBadge.className = `clue-state-pill clue-state-pill--${status}`;

        const spoilerSong = [ac.artist, ac.title].filter(Boolean).join(' — ') || t('common.unknown_song');
        els.clueSpoilerTitle.textContent = spoilerSong;

        if (ac.year) {
            els.clueSpoilerYear.textContent = t('common.year_label', { year: ac.year });
            els.clueSpoilerYear.classList.remove('hidden');
        } else {
            els.clueSpoilerYear.classList.add('hidden');
        }

        if (ac.hint) {
            els.clueSpoilerHint.textContent = t('common.hint_label', { hint: ac.hint });
            els.clueSpoilerHint.classList.remove('hidden');
        } else {
            els.clueSpoilerHint.classList.add('hidden');
        }

        // Tuplapotti Wager Panel
        const showWager = isDd && status === 'daily_double_wager';
        els.ddWagerPanel.classList.toggle('hidden', !showWager);
        if (showWager) {
            const teams = state.teams || [];
            const defaultTeamId = ac.daily_double_team_id || state.board_control_team_id || (teams[0]?.id || '');

            if (document.activeElement !== els.ddTeamSelect) {
                const prevTeam = els.ddTeamSelect.value;
                els.ddTeamSelect.innerHTML = teams.length
                    ? teams.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${t.score} p)</option>`).join('')
                    : '<option value="">Ei tiimejä</option>';

                if (lastWagerClueId !== ac.clue_id) {
                    els.ddTeamSelect.value = defaultTeamId;
                } else if (prevTeam && teams.some((t) => t.id === prevTeam)) {
                    els.ddTeamSelect.value = prevTeam;
                } else {
                    els.ddTeamSelect.value = defaultTeamId;
                }
            }

            const bounds = getDdWagerBounds(state, els.ddTeamSelect.value);
            els.ddWagerRangeText.textContent = `${bounds.min} – ${bounds.max} p`;
            els.ddWagerInput.min = String(bounds.min);
            els.ddWagerInput.max = String(bounds.max);

            if (lastWagerClueId !== ac.clue_id && document.activeElement !== els.ddWagerInput) {
                const initialWager = ac.wager ? Number(ac.wager) : Math.min(bounds.max, Math.max(bounds.min, Number(ac.value || bounds.min)));
                els.ddWagerInput.value = String(initialWager);
            }
            lastWagerClueId = ac.clue_id;
        } else {
            lastWagerClueId = null;
        }

        // TV Audio Remote
        const audio = state.audio_state || {};
        const audioStatus = audio.status || 'stopped';
        if (audioStatus === 'playing') {
            els.audioStateBadge.className = 'audio-pill audio-pill--playing';
            els.audioStateText.textContent = t('host.audio_playing');
        } else if (audioStatus === 'paused') {
            els.audioStateBadge.className = 'audio-pill audio-pill--paused';
            els.audioStateText.textContent = t('host.audio_paused');
        } else {
            els.audioStateBadge.className = 'audio-pill audio-pill--stopped';
            els.audioStateText.textContent = t('host.audio_stopped');
        }

        if (!isDraggingVolume && document.activeElement !== els.audioVolumeSlider) {
            const rawVol = audio.volume != null ? Number(audio.volume) : 0.8;
            const pct = rawVol > 1 ? Math.round(rawVol) : Math.round(rawVol * 100);
            const clamped = Math.max(0, Math.min(100, pct));
            els.audioVolumeSlider.value = String(clamped);
            els.audioVolumePct.textContent = `${clamped}%`;
        }

        const showDdTimerBtn = isDd && status !== 'daily_double_wager' && status !== 'revealed';
        els.ddTimerActionWrap.classList.toggle('hidden', !showDdTimerBtn);
        updateHostAudioProgress();

        // Buzzer Controls
        const buzzersOpen = Boolean(ac.buzzers_open);
        els.buzzersStateBadge.textContent = buzzersOpen ? t('host.buzzers_open') : t('host.buzzers_locked');
        els.buzzersStateBadge.className = `badge ${buzzersOpen ? 'badge--green' : 'badge--muted'}`;

        els.toggleBuzzersBtn.textContent = buzzersOpen ? t('host.buzzers_lock_btn') : t('host.buzzers_open_btn');
        els.toggleBuzzersBtn.className = `btn btn--lg btn--full ${buzzersOpen ? 'btn--amber' : 'btn--green'}`;
        els.toggleBuzzersBtn.disabled = isDd || status === 'buzzed' || status === 'revealed';

        els.clearBuzzBtn.classList.toggle('hidden', status !== 'buzzed');

        const eligibleTeams = getEligibleTeams(state, ac);
        if (isDd) {
            els.buzzerEligibilityNote.textContent = t('host.buzzers_dd_note');
        } else {
            els.buzzerEligibilityNote.textContent = t('host.buzzers_eligible_note', { ok: eligibleTeams.length, total: (state.teams || []).length });
        }

        // Judging Panel
        const showJudging = status === 'buzzed' || (isDd && status !== 'daily_double_wager' && status !== 'revealed');
        els.judgingPanel.classList.toggle('hidden', !showJudging);
        if (showJudging) {
            const activeTeamId = ac.buzzed_team_id || ac.daily_double_team_id || state.board_control_team_id;
            const teamObj = getTeamById(state, activeTeamId);
            const teamName = ac.buzzed_team_name || teamObj?.name || 'Vastaava tiimi';
            const teamColor = ac.buzzed_team_color || teamObj?.color || '#E8C568';

            els.answeringTeamDot.style.backgroundColor = teamColor;
            els.answeringTeamName.textContent = teamName;

            const fullDelta = remainingPoints;
            const halfDelta = Math.floor(baseStake / 2);
            const hasPenalty = Boolean(state.settings?.negative_penalty);
            const wrongDelta = hasPenalty ? -remainingPoints : 0;

            els.judgeFullDelta.textContent = `+${fullDelta} p`;
            els.judgeHalfDelta.textContent = `+${halfDelta} p`;
            els.judgeWrongDelta.textContent = wrongDelta < 0 ? `${wrongDelta} p` : '0 p';
            els.judgeHalfBtn.disabled = Boolean(ac.half_awarded);
            updateHostCountdown();
        }

        // Awaiting Resume Panel
        const showResume = status === 'awaiting_resume';
        els.awaitingResumePanel.classList.toggle('hidden', !showResume);
        if (showResume) {
            els.lastJudgmentText.textContent = formatLastJudgment(ac.last_judgment);
            els.unlockedCountBadge.textContent = eligibleTeams.length === 1
                ? t('host.steal_left_one')
                : t('host.steal_left_many', { n: eligibleTeams.length });
            els.resumeStealBtn.disabled = eligibleTeams.length === 0;
        }

        // Clue Footer
        const isRevealed = status === 'revealed';
        els.revealClueBtn.disabled = isRevealed;
        els.cancelClueBtn.disabled = isRevealed || Boolean(ac.half_awarded);
        els.backToBoardBtn.classList.toggle('hidden', !isRevealed);
    }

    function renderFinished(state) {
        const teams = [...(state.teams || [])].sort((a, b) => {
            if (a.rank != null && b.rank != null && a.rank !== b.rank) return a.rank - b.rank;
            return (b.score || 0) - (a.score || 0);
        });

        if (teams.length === 0) {
            els.finishedRankingsList.innerHTML = '<p class="empty-state">Ei tiimejä lopputuloksissa.</p>';
            return;
        }

        els.finishedRankingsList.innerHTML = teams.map((team, idx) => {
            const rank = team.rank ?? (idx + 1);
            const medalClass = rank === 1 ? 'podium-row--gold' : rank === 2 ? 'podium-row--silver' : rank === 3 ? 'podium-row--bronze' : '';
            return `
                <div class="podium-row ${medalClass}">
                    <div class="podium-row__rank">#${rank}</div>
                    <span class="team-dot team-dot--lg" style="background-color: ${escapeHtml(team.color || '#E8C568')};"></span>
                    <div class="podium-row__name">${escapeHtml(team.name)}</div>
                    <div class="podium-row__score">${team.score} p</div>
                </div>
            `;
        }).join('');
    }

    function renderTeamsSidebar(state) {
        const teams = state.teams || [];
        const ac = state.active_clue;
        const lockedIds = new Set(ac?.locked_out_team_ids || []);
        const answeringTeamId = ac && (ac.status === 'buzzed' || (ac.is_daily_double && ac.status !== 'daily_double_wager' && ac.status !== 'revealed'))
            ? (ac.buzzed_team_id || ac.daily_double_team_id)
            : null;

        const teamsSig = JSON.stringify({
            phase: state.phase,
            ctrl: state.board_control_team_id || null,
            ans: answeringTeamId,
            halfId: ac?.half_awarded_team_id || null,
            locked: [...lockedIds],
            teams: teams.map((t) => [t.id, t.name, t.color, t.score])
        });
        if (teamsSig === lastTeamsSignature) return;
        lastTeamsSignature = teamsSig;

        els.sidebarTeamCount.textContent = String(teams.length);

        if (teams.length === 0) {
            els.teamsList.innerHTML = `<p class="empty-state">${escapeHtml(t('host.teams_empty'))}</p>`;
            return;
        }

        els.teamsList.innerHTML = teams.map((team) => {
            const hasTurn = state.board_control_team_id === team.id;
            const isAnswering = state.phase === 'clue' && answeringTeamId === team.id;
            const isLocked = state.phase === 'clue' && (lockedIds.has(team.id) || ac?.half_awarded_team_id === team.id);
            const teamColor = team.color || '#E8C568';

            return `
                <article class="team-item ${isAnswering ? 'is-answering' : ''}" data-team-id="${escapeHtml(team.id)}">
                    <div class="team-item__top">
                        <div class="team-item__identity">
                            <span class="team-dot" style="background-color: ${escapeHtml(teamColor)};"></span>
                            <span class="team-item__name" title="${escapeHtml(team.name)}">${escapeHtml(team.name)}</span>
                        </div>
                        <span class="team-item__score">${team.score} p</span>
                    </div>

                    <div class="team-item__badges">
                        ${isAnswering ? `<span class="mini-tag mini-tag--green">${escapeHtml(t('host.tag_answering'))}</span>` : ''}
                        ${isLocked ? `<span class="mini-tag mini-tag--red">${escapeHtml(t('host.tag_locked'))}</span>` : ''}
                        ${hasTurn ? `<span class="mini-tag mini-tag--gold">${escapeHtml(t('host.tag_turn'))}</span>` : ''}
                    </div>

                    <div class="team-item__controls">
                        <div class="score-nudges">
                            <button type="button" class="nudge-btn" data-action="nudge" data-delta="-100" title="Vähennä 100 pistettä">-100</button>
                            <button type="button" class="nudge-btn" data-action="nudge" data-delta="100" title="Lisää 100 pistettä">+100</button>
                        </div>
                        <div class="team-icon-actions">
                            <button
                                type="button"
                                class="icon-btn ${hasTurn ? 'is-active-crown' : ''}"
                                data-action="turn"
                                title="Aseta pelivuoro (Vuoro)"
                                aria-label="Aseta vuoro tiimille ${escapeHtml(team.name)}"
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="M3 17l2-9 4.5 4L12 5l2.5 7L19 8l2 9H3z"></path>
                                    <line x1="3" y1="20" x2="21" y2="20"></line>
                                </svg>
                            </button>
                            <button
                                type="button"
                                class="icon-btn"
                                data-action="edit"
                                title="Muokkaa tiimiä"
                                aria-label="Muokkaa tiimiä ${escapeHtml(team.name)}"
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                                </svg>
                            </button>
                            <button
                                type="button"
                                class="icon-btn icon-btn--danger"
                                data-action="delete"
                                title="Poista tiimi"
                                aria-label="Poista tiimi ${escapeHtml(team.name)}"
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                    <polyline points="3 6 5 6 21 6"></polyline>
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                </svg>
                            </button>
                        </div>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderSettings(state) {
        const settings = state.settings || {};
        if (document.activeElement !== els.negativePenaltyToggle) {
            els.negativePenaltyToggle.checked = Boolean(settings.negative_penalty);
        }
        if (document.activeElement !== els.answerTimerInput && settings.answer_timer_sec != null) {
            els.answerTimerInput.value = String(settings.answer_timer_sec);
        }
    }

    function formatEventTime(rawTime) {
        const ms = parseTimestampMs(rawTime);
        if (ms !== null) {
            return new Date(ms).toLocaleTimeString('fi-FI', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            });
        }
        return String(rawTime || '');
    }

    function getDdWagerBounds(state, teamId) {
        const ac = state?.active_clue;
        const selectedTeam = getTeamById(state, teamId);
        const maxBoardVal = Number(state?.max_clue_value || ac?.wager_max || 500);
        if (selectedTeam) {
            const maxVal = Math.max(Number(selectedTeam.score || 0), maxBoardVal);
            const minVal = maxVal >= 100 ? 100 : Math.min(100, maxVal);
            return { min: minVal, max: maxVal };
        }
        const minVal = Number(ac?.wager_min ?? 100);
        const maxVal = Number(ac?.wager_max ?? Math.max(minVal, maxBoardVal));
        return { min: minVal, max: maxVal };
    }

    function renderEventLog(state) {
        const events = state.events || [];
        const sig = events.length ? `${events.length}:${events[0]?.id}:${events[events.length - 1]?.id}` : '0';
        if (sig === lastEventsSignature) return;
        lastEventsSignature = sig;

        if (events.length === 0) {
            els.eventLogList.innerHTML = `<li class="event-log__empty">${escapeHtml(t('host.event_log_empty'))}</li>`;
            return;
        }

        // Backend already prepends newest events at index 0
        els.eventLogList.innerHTML = events.map((ev) => `
            <li class="event-log__item">
                <span class="event-log__time">${escapeHtml(formatEventTime(ev.time))}</span>
                ${ev.tag ? `<span class="event-log__tag">${escapeHtml(ev.tag)}</span>` : ''}
                <span class="event-log__msg">${escapeHtml(ev.message || '')}</span>
            </li>
        `).join('');
    }

    function updateHostCountdown() {
        const state = currentState;
        const ac = state?.active_clue;
        if (!state || state.phase !== 'clue' || !ac) return;

        const deadlineMs = parseTimestampMs(ac.answer_deadline);
        const totalSec = Math.max(1, Number(state.settings?.answer_timer_sec || 10));

        if (!deadlineMs) {
            els.hostTimerValue.textContent = ac.is_daily_double ? 'Odottaa kelloa' : `${totalSec.toFixed(0)} s`;
            els.hostTimerBar.style.width = '100%';
            els.hostTimerBar.classList.remove('is-urgent');
            return;
        }

        const nowServerMs = Date.now() + clockOffsetMs;
        const remainingMs = Math.max(0, deadlineMs - nowServerMs);
        const remainingSec = remainingMs / 1000;
        const pct = Math.max(0, Math.min(100, (remainingSec / totalSec) * 100));

        els.hostTimerValue.textContent = `${remainingSec.toFixed(1)} s`;
        els.hostTimerBar.style.width = `${pct.toFixed(1)}%`;
        els.hostTimerBar.classList.toggle('is-urgent', remainingSec <= 3 && remainingSec > 0);
    }

    function formatTimeMMSS(seconds) {
        if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds)) || Number(seconds) < 0) {
            return '--:--';
        }
        const total = Math.floor(Number(seconds));
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${mins}:${String(secs).padStart(2, '0')}`;
    }

    function getLiveAudioPositionSec(state) {
        const audio = state?.audio_state;
        if (!audio) return 0;
        let pos = Number(audio.position_sec ?? audio.seek_sec ?? 0);
        if (!Number.isFinite(pos) || pos < 0) pos = 0;

        if (audio.status === 'playing' && audio.started_at !== null && audio.started_at !== undefined) {
            const startedMs = parseTimestampMs(audio.started_at);
            if (startedMs !== null) {
                const nowServerMs = Date.now() + clockOffsetMs;
                pos += Math.max(0, (nowServerMs - startedMs) / 1000);
            }
        }
        const dur = audio.duration_sec !== null && audio.duration_sec !== undefined ? Number(audio.duration_sec) : null;
        if (dur !== null && Number.isFinite(dur) && dur > 0) {
            pos = Math.min(dur, pos);
        }
        return Math.max(0, pos);
    }

    function updateHostAudioProgress() {
        const state = currentState;
        const ac = state?.active_clue;
        if (!state || state.phase !== 'clue' || !ac) return;

        const audio = state.audio_state || {};
        const dur = audio.duration_sec !== null && audio.duration_sec !== undefined ? Number(audio.duration_sec) : null;
        const livePos = getLiveAudioPositionSec(state);

        if (!isDraggingSeek) {
            els.audioTimeCurrent.textContent = formatTimeMMSS(livePos);
        }
        els.audioTimeDuration.textContent = (dur && Number.isFinite(dur) && dur > 0) ? formatTimeMMSS(dur) : '--:--';

        const disabled = ac.status === 'daily_double_wager' || ac.status === 'revealed';
        els.audioSkipBackBtn.disabled = disabled;
        els.audioSkipFwdBtn.disabled = disabled;
        els.audioSkipFwd30Btn.disabled = disabled;
        els.audioSeekSlider.disabled = disabled;

        if (!isDraggingSeek && document.activeElement !== els.audioSeekSlider) {
            const maxVal = (dur && Number.isFinite(dur) && dur > 0) ? Math.ceil(dur) : Math.max(180, Math.ceil(livePos + 30));
            els.audioSeekSlider.max = String(maxVal);
            els.audioSeekSlider.value = String(Math.min(maxVal, livePos).toFixed(1));
        }
    }

    /* ======================================================================
       Board & Song Editor Modal (/host)
       ====================================================================== */

    function makeSlugId(raw, fallback) {
        const cleaned = String(raw || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
        return cleaned || fallback;
    }

    function getUniqueId(existingSet, base) {
        if (!existingSet.has(base)) {
            existingSet.add(base);
            return base;
        }
        let idx = 2;
        while (existingSet.has(`${base}_${idx}`)) idx += 1;
        const unique = `${base}_${idx}`;
        existingSet.add(unique);
        return unique;
    }

    function getSelectedEditorClue() {
        const cats = editorDraftBoard?.categories || [];
        if (!cats.length) return { cat: null, clue: null };
        if (editorSelectedCatIdx >= cats.length) editorSelectedCatIdx = cats.length - 1;
        if (editorSelectedCatIdx < 0) editorSelectedCatIdx = 0;
        const cat = cats[editorSelectedCatIdx];
        const clues = cat?.clues || [];
        if (!clues.length) return { cat, clue: null };
        if (editorSelectedClueIdx >= clues.length) editorSelectedClueIdx = clues.length - 1;
        if (editorSelectedClueIdx < 0) editorSelectedClueIdx = 0;
        return { cat, clue: clues[editorSelectedClueIdx] };
    }

    function updateEditorPreviewPlayer(clue) {
        if (!els.editorPreviewAudio) return;
        const isFile = clue?.audio?.type !== 'demo' && Boolean(clue?.audio?.src);
        const targetUrl = isFile ? `/api/host/preview-audio?src=${encodeURIComponent(clue.audio.src)}` : '';
        if (!isFile) {
            els.editorPreviewAudio.pause();
            els.editorPreviewAudio.removeAttribute('src');
            els.editorPreviewAudio.load();
            els.editorSetStartFromPreviewBtn.disabled = true;
            return;
        }
        els.editorSetStartFromPreviewBtn.disabled = false;
        if (els.editorPreviewAudio.getAttribute('data-preview-src') !== clue.audio.src) {
            els.editorPreviewAudio.pause();
            els.editorPreviewAudio.setAttribute('data-preview-src', clue.audio.src);
            els.editorPreviewAudio.src = targetUrl;
            els.editorPreviewAudio.load();
        }
    }

    function renderEditorAudioOptions(selectedType, selectedSrc) {
        const groups = new Map();
        editorAudioFiles.forEach((f) => {
            const folder = f.folder || 'Juuri';
            if (!groups.has(folder)) groups.set(folder, []);
            groups.get(folder).push(f);
        });

        let html = `<option value="__demo__">${escapeHtml(t('editor.demo_option'))}</option>`;
        const normalizedSrc = selectedSrc || '';
        const hasKnownSrc = selectedType !== 'demo' && normalizedSrc && editorAudioFiles.some((f) => f.path === normalizedSrc);
        if (selectedType !== 'demo' && normalizedSrc && !hasKnownSrc) {
            html += `<option value="${escapeHtml(normalizedSrc)}">Nykyinen polku: ${escapeHtml(normalizedSrc)}</option>`;
        }

        groups.forEach((files, folder) => {
            html += `<optgroup label="${escapeHtml(folder)}">`;
            files.forEach((f) => {
                const durLabel = f.duration_sec ? ` (${formatTimeMMSS(f.duration_sec)})` : '';
                html += `<option value="${escapeHtml(f.path)}">${escapeHtml(f.filename)}${escapeHtml(durLabel)}</option>`;
            });
            html += '</optgroup>';
        });

        els.editorClueAudioFileSelect.innerHTML = html;
        els.editorClueAudioFileSelect.value = (selectedType === 'demo' || !normalizedSrc) ? '__demo__' : normalizedSrc;
        els.editorAudioFileCount.textContent = t('editor.files_count', { n: editorAudioFiles.length });
    }

    function renderEditorGrid() {
        const cats = editorDraftBoard?.categories || [];
        if (!cats.length) {
            els.editorGridContainer.innerHTML = '<p class="empty-state">Ei kategorioita. Lisää kategoria yläpuolelta.</p>';
            return;
        }

        const gridHtml = cats.map((cat, cIdx) => {
            const tilesHtml = (cat.clues || []).map((clue, rIdx) => {
                const isSelected = cIdx === editorSelectedCatIdx && rIdx === editorSelectedClueIdx;
                const songLabel = [clue.artist, clue.title].filter(Boolean).join(' — ') || 'Ei kappaletta';
                const isDemo = clue.audio?.type === 'demo' || !clue.audio?.src;
                return `
                    <button
                        type="button"
                        class="editor-tile-btn ${isSelected ? 'is-selected' : ''}"
                        data-cat-idx="${cIdx}"
                        data-clue-idx="${rIdx}"
                    >
                        <div class="editor-tile-btn__top">
                            <span class="editor-tile-btn__val">${clue.value}</span>
                            ${clue.daily_double ? '<span class="mini-tag mini-tag--gold">TP</span>' : ''}
                            ${isDemo ? '<span class="mini-tag">DEMO</span>' : ''}
                        </div>
                        <div class="editor-tile-btn__song">${escapeHtml(songLabel)}</div>
                    </button>
                `;
            }).join('');

            return `
                <div class="editor-col" data-cat-idx="${cIdx}">
                    <div class="editor-cat-box">
                        <input
                            type="text"
                            class="editor-cat-input"
                            data-cat-idx="${cIdx}"
                            value="${escapeHtml(cat.name)}"
                            aria-label="Kategorian ${cIdx + 1} nimi"
                        >
                        <button
                            type="button"
                            class="editor-cat-del"
                            data-cat-idx="${cIdx}"
                            title="Poista kategoria"
                            aria-label="Poista kategoria ${escapeHtml(cat.name)}"
                            ${cats.length <= 1 ? 'disabled' : ''}
                        >×</button>
                    </div>
                    <div class="editor-col__tiles">${tilesHtml}</div>
                </div>
            `;
        }).join('');

        els.editorGridContainer.innerHTML = `<div class="editor-grid" style="--editor-cols: ${cats.length};">${gridHtml}</div>`;
    }

    function populateEditorInspector() {
        const { cat, clue } = getSelectedEditorClue();
        if (!cat || !clue) {
            els.editorSelectedClueLabel.textContent = 'Ei laattaa valittuna';
            els.editorDeleteClueBtn.disabled = true;
            return;
        }

        els.editorSelectedClueLabel.textContent = `${cat.name} • ${clue.value} p`;
        els.editorDeleteClueBtn.disabled = (cat.clues || []).length <= 1;

        const audio = clue.audio || { type: 'demo', src: '', start_sec: 0, end_sec: null };
        editorPrevSrc = audio.src || '';
        renderEditorAudioOptions(audio.type || 'demo', audio.src || '');

        els.editorClueValueInput.value = String(clue.value ?? 100);
        els.editorClueDdCheckbox.checked = Boolean(clue.daily_double);
        els.editorClueArtistInput.value = clue.artist || '';
        els.editorClueTitleInput.value = clue.title || '';
        els.editorClueYearInput.value = clue.year != null ? String(clue.year) : '';
        els.editorClueStartSecInput.value = String(audio.start_sec ?? 0);
        els.editorClueEndSecInput.value = audio.end_sec != null ? String(audio.end_sec) : '';
        els.editorClueHintInput.value = clue.hint || '';

        updateEditorPreviewPlayer(clue);
    }

    function setWebFetchStatus(message, variant = '') {
        if (!els.editorWebFetchStatus) return;
        if (!message) {
            els.editorWebFetchStatus.className = 'editor-web-status hidden';
            els.editorWebFetchStatus.textContent = '';
            return;
        }
        els.editorWebFetchStatus.textContent = message;
        els.editorWebFetchStatus.className = `editor-web-status ${variant === 'err' ? 'is-err' : (variant === 'ok' ? 'is-ok' : '')}`;
    }

    function setPlaylistStatus(message, variant = '') {
        if (!els.playlistImportStatus) return;
        if (!message) {
            els.playlistImportStatus.className = 'editor-web-status hidden';
            els.playlistImportStatus.textContent = '';
            return;
        }
        els.playlistImportStatus.textContent = message;
        els.playlistImportStatus.className = `editor-web-status ${variant === 'err' ? 'is-err' : (variant === 'ok' ? 'is-ok' : '')}`;
    }

    function stopPlaylistPoll() {
        if (playlistJobPollTimer) {
            clearInterval(playlistJobPollTimer);
            playlistJobPollTimer = null;
        }
    }

    function applyDownloadedTrackToSelectedClue(track, updatedFiles) {
        if (Array.isArray(updatedFiles)) {
            editorAudioFiles = updatedFiles;
        }
        const { clue } = getSelectedEditorClue();
        if (!clue || !track) return;

        clue.audio = {
            type: 'file',
            src: track.path,
            start_sec: 0,
            end_sec: null
        };
        if (track.artist) clue.artist = track.artist;
        if (track.title) clue.title = track.title;
        if (track.year != null && Number.isFinite(Number(track.year))) {
            clue.year = parseInt(track.year, 10);
        }

        renderEditorGrid();
        populateEditorInspector();
        showToast(
            track.reused
                ? `Käytettiin olemassa olevaa MP3-tiedostoa: ${track.filename}`
                : `Ladattiin MP3: ${track.filename}`,
            'success'
        );
    }

    async function downloadWebTrackToSelectedClue(url) {
        const cleanedUrl = String(url || '').trim();
        if (!cleanedUrl) {
            showToast('Syötä tai valitse ensin kelvollinen osoite.', 'error');
            return;
        }
        const { cat } = getSelectedEditorClue();
        const categoryName = (cat?.name || '').trim() || 'Ladatut';
        setWebFetchStatus('Ladataan ja muunnetaan MP3:ksi...');
        if (els.editorWebSearchBtn) els.editorWebSearchBtn.disabled = true;
        if (els.editorWebDownloadBtn) els.editorWebDownloadBtn.disabled = true;
        try {
            const data = await apiRequest(
                '/api/host/media/download',
                'POST',
                { url: cleanedUrl, category_name: categoryName },
                { applyResponseState: false, timeoutMs: 120000 }
            );
            applyDownloadedTrackToSelectedClue(data.track, data.files);
            setWebFetchStatus(`Valmis: ${data.track.filename}`, 'ok');
            if (els.editorWebResultsList) {
                els.editorWebResultsList.classList.add('hidden');
            }
        } catch (err) {
            setWebFetchStatus(err.message || 'Lataus epäonnistui.', 'err');
            showToast(err.message || 'MP3-lataus epäonnistui.', 'error');
        } finally {
            if (els.editorWebSearchBtn) els.editorWebSearchBtn.disabled = false;
            if (els.editorWebDownloadBtn) els.editorWebDownloadBtn.disabled = false;
        }
    }

    async function searchWebTracks(query) {
        const q = String(query || '').trim();
        if (!q) {
            showToast('Kirjoita ensin hakusana (esim. artisti ja kappale).', 'info');
            return;
        }
        setWebFetchStatus('Haetaan YouTubesta...');
        if (els.editorWebResultsList) {
            els.editorWebResultsList.classList.add('hidden');
            els.editorWebResultsList.innerHTML = '';
        }
        if (els.editorWebSearchBtn) els.editorWebSearchBtn.disabled = true;
        if (els.editorWebDownloadBtn) els.editorWebDownloadBtn.disabled = true;
        try {
            const data = await apiRequest(
                `/api/host/media/search?q=${encodeURIComponent(q)}&limit=8`,
                'GET',
                undefined,
                { applyResponseState: false, timeoutMs: 30000 }
            );
            const results = data.results || [];
            if (!results.length) {
                setWebFetchStatus('Ei hakutuloksia.', 'err');
                return;
            }
            setWebFetchStatus(`Löytyi ${results.length} tulosta — napsauta ladataksesi MP3.`);
            if (els.editorWebResultsList) {
                els.editorWebResultsList.innerHTML = results.map((r) => `
                    <button
                        type="button"
                        class="editor-web-result-btn"
                        data-url="${escapeHtml(r.url)}"
                        ${r.too_long ? 'disabled title="Yli 15 min videota ei voi ladata"' : ''}
                    >
                        <div class="editor-web-result__main">
                            <span class="editor-web-result__title">${escapeHtml(r.clean_title || r.title)}</span>
                            <span class="editor-web-result__meta">${escapeHtml(r.artist || r.uploader || '')}</span>
                        </div>
                        <span class="editor-web-result__dur">${r.duration_sec ? escapeHtml(formatTimeMMSS(r.duration_sec)) : '--:--'}</span>
                    </button>
                `).join('');
                els.editorWebResultsList.classList.remove('hidden');
            }
        } catch (err) {
            setWebFetchStatus(err.message || 'Haku epäonnistui.', 'err');
            showToast(err.message || 'Haku epäonnistui.', 'error');
        } finally {
            if (els.editorWebSearchBtn) els.editorWebSearchBtn.disabled = false;
            if (els.editorWebDownloadBtn) els.editorWebDownloadBtn.disabled = false;
        }
    }

    function updatePlaylistStartButtonLabel() {
        if (!els.playlistStartDownloadBtn || !els.playlistItemsList) return;
        const checkedCount = els.playlistItemsList.querySelectorAll('input[type="checkbox"]:checked').length;
        els.playlistStartDownloadBtn.textContent = `Lataa valitut (${checkedCount} MP3)`;
        els.playlistStartDownloadBtn.disabled = checkedCount === 0 || Boolean(activeBatchJobId);
    }

    function renderPlaylistItems(selectedIndices) {
        if (!els.playlistItemsList) return;
        const selSet = new Set(selectedIndices || []);
        els.playlistItemsList.innerHTML = playlistPreviewItems.map((item, idx) => {
            const disabledAttr = item.too_long ? 'disabled' : '';
            const checkedAttr = (!item.too_long && selSet.has(idx)) ? 'checked' : '';
            const durTxt = item.duration_sec ? formatTimeMMSS(item.duration_sec) : '--:--';
            const tagTxt = item.too_long ? ' (>15m)' : (item.already_downloaded ? ' (ladattu)' : '');
            return `
                <label class="playlist-item-row">
                    <span class="playlist-item-row__left">
                        <input type="checkbox" data-pl-idx="${idx}" ${checkedAttr} ${disabledAttr}>
                        <span class="playlist-item-row__title">${escapeHtml(`${item.artist} — ${item.clean_title}`)}</span>
                    </span>
                    <span class="playlist-item-row__right">${escapeHtml(durTxt + tagTxt)}</span>
                </label>
            `;
        }).join('');
        updatePlaylistStartButtonLabel();
    }

    function selectFirstNPlaylistItems(count) {
        const picked = [];
        for (let i = 0; i < playlistPreviewItems.length && picked.length < count; i += 1) {
            if (!playlistPreviewItems[i].too_long) picked.push(i);
        }
        renderPlaylistItems(picked);
    }

    function applyBatchResultsToBoard(job, updatedFiles) {
        if (Array.isArray(updatedFiles)) {
            editorAudioFiles = updatedFiles;
        }
        const results = job?.results || [];
        if (!editorDraftBoard || !results.length) return;

        const clues = results.map((track, idx) => ({
            id: `${makeSlugId(job.category_name || 'kat', 'pl')}_${Date.now().toString(36)}_${idx}`,
            value: (idx + 1) * 100,
            artist: track.artist || 'Tuntematon artisti',
            title: track.title || track.filename || 'Kappale',
            year: track.year != null ? track.year : null,
            hint: '',
            daily_double: false,
            audio: {
                type: 'file',
                src: track.path,
                start_sec: 0,
                end_sec: null
            }
        }));

        if (job.target_mode === 'current' && editorDraftBoard.categories[editorSelectedCatIdx]) {
            editorDraftBoard.categories[editorSelectedCatIdx].clues = clues;
            editorSelectedClueIdx = 0;
        } else {
            editorDraftBoard.categories.push({
                id: '',
                name: job.category_name || 'Ladatut',
                clues
            });
            editorSelectedCatIdx = editorDraftBoard.categories.length - 1;
            editorSelectedClueIdx = 0;
        }

        renderEditorGrid();
        populateEditorInspector();
    }

    function buildCleanEditorBoard() {
        if (!editorDraftBoard) return null;
        const catIds = new Set();
        const clueIds = new Set();
        return {
            title: (editorDraftBoard.title || '').trim() || 'JEOPARTY',
            subtitle: (editorDraftBoard.subtitle || '').trim(),
            categories: editorDraftBoard.categories.map((cat, cIdx) => {
                const catName = (cat.name || '').trim() || `Kategoria ${cIdx + 1}`;
                const catId = getUniqueId(catIds, cat.id || makeSlugId(catName, `kat_${cIdx + 1}`));
                return {
                    id: catId,
                    name: catName,
                    clues: (cat.clues || []).map((cl, rIdx) => {
                        const clueId = getUniqueId(clueIds, cl.id || `${catId}_${cl.value || (rIdx + 1) * 100}`);
                        return {
                            ...cl,
                            id: clueId,
                            value: Math.max(1, parseInt(cl.value, 10) || 100),
                            year: (cl.year != null && Number.isFinite(Number(cl.year))) ? parseInt(cl.year, 10) : null
                        };
                    })
                };
            })
        };
    }

    function formatSavedBoardDate(tsSec) {
        const ms = parseTimestampMs(tsSec);
        if (ms === null) return '';
        return new Date(ms).toLocaleString('fi-FI', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    function renderSavedBoardsList() {
        if (els.editorOpenSavedBoardsBtn) {
            const count = editorSavedBoards.length;
            els.editorOpenSavedBoardsBtn.textContent = count > 0
                ? t('editor.saved_boards_btn_count', { n: count })
                : t('editor.saved_boards_btn');
        }
        if (!els.savedBoardsList) return;
        if (!editorSavedBoards.length) {
            els.savedBoardsList.innerHTML = `<p class="empty-state">${escapeHtml(t('editor.saved_empty'))}</p>`;
            return;
        }
        els.savedBoardsList.innerHTML = editorSavedBoards.map((item) => {
            const dateStr = formatSavedBoardDate(item.saved_at);
            const metaText = t('editor.saved_meta', { cats: item.category_count || 0, clues: item.clue_count || 0 })
                + (dateStr ? ` • ${dateStr}` : '');
            return `
                <div class="saved-board-row" data-board-id="${escapeHtml(item.id)}" data-board-name="${escapeHtml(item.name)}">
                    <div class="saved-board-row__info">
                        <span class="saved-board-row__name">${escapeHtml(item.name)}</span>
                        <span class="saved-board-row__meta">${escapeHtml(metaText)}</span>
                    </div>
                    <div class="saved-board-row__actions">
                        <button type="button" class="btn btn--ghost btn--sm" data-saved-action="edit">${escapeHtml(t('editor.saved_edit_btn'))}</button>
                        <button type="button" class="btn btn--primary btn--sm" data-saved-action="load">${escapeHtml(t('editor.saved_load_btn'))}</button>
                        <button type="button" class="btn btn--danger-outline btn--sm" data-saved-action="delete">${escapeHtml(t('editor.saved_delete_btn'))}</button>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function refreshSavedBoardsList() {
        const data = await apiRequest('/api/host/boards', 'GET', undefined, { applyResponseState: false });
        editorSavedBoards = Array.isArray(data.boards) ? data.boards : [];
        renderSavedBoardsList();
    }

    function openBoardEditor() {
        runAction(async () => {
            const [data, savedData] = await Promise.all([
                apiRequest('/api/host/board-config', 'GET', undefined, { applyResponseState: false }),
                apiRequest('/api/host/boards', 'GET', undefined, { applyResponseState: false }).catch(() => ({ boards: [] }))
            ]);
            editorDraftBoard = data.board;
            editorAudioFiles = data.files || [];
            editorSavedBoards = Array.isArray(savedData.boards) ? savedData.boards : [];
            editorSelectedCatIdx = 0;
            editorSelectedClueIdx = 0;

            setWebFetchStatus('');
            setPlaylistStatus('');
            if (els.editorWebResultsList) els.editorWebResultsList.classList.add('hidden');
            if (els.editorPlaylistPanel) els.editorPlaylistPanel.classList.add('hidden');
            if (els.editorSavedBoardsPanel) els.editorSavedBoardsPanel.classList.add('hidden');
            if (els.playlistPreviewWrap) els.playlistPreviewWrap.classList.add('hidden');
            els.editorBoardTitleInput.value = editorDraftBoard.title || 'JEOPARTY';
            els.editorBoardSubtitleInput.value = editorDraftBoard.subtitle || '';
            if (els.savedBoardNameInput) els.savedBoardNameInput.value = '';
            renderSavedBoardsList();
            renderEditorGrid();
            populateEditorInspector();
            openModal(els.boardEditorModal);
        });
    }

    function closeBoardEditor() {
        stopPlaylistPoll();
        if (activeBatchJobId) {
            activeBatchJobId = null;
            els.playlistCancelDownloadBtn?.classList.add('hidden');
            updatePlaylistStartButtonLabel();
        }
        if (els.editorPreviewAudio) {
            els.editorPreviewAudio.pause();
        }
        closeModal(els.boardEditorModal);
    }

    function applyState(state, meta) {
        if (!state) return;
        currentState = state;

        if (window.JeopartyI18n && state.settings?.language) {
            if (window.JeopartyI18n.getLang() !== state.settings.language) {
                lastBoardSignature = '';
                lastTeamsSignature = '';
                lastEventsSignature = '';
            }
            window.JeopartyI18n.setLang(state.settings.language);
        }

        if (Array.isArray(state.team_colors) && state.team_colors.length) {
            const incomingKey = state.team_colors.join(',');
            if (incomingKey !== teamColors.join(',')) {
                teamColors = state.team_colors.slice();
                renderSwatches(els.newTeamSwatches, selectedNewColor, (color) => {
                    selectedNewColor = color;
                });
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

        renderHeader(state);

        const phase = state.phase || 'lobby';
        els.phaseLobby.classList.toggle('hidden', phase !== 'lobby');
        els.phaseBoard.classList.toggle('hidden', phase !== 'board');
        els.phaseClue.classList.toggle('hidden', phase !== 'clue');
        els.phaseFinished.classList.toggle('hidden', phase !== 'finished');

        if (phase === 'lobby') renderLobby(state);
        if (phase === 'board') renderBoard(state);
        if (phase === 'clue') {
            renderClue(state);
        } else {
            lastWagerClueId = null;
        }
        if (phase === 'finished') renderFinished(state);

        renderTeamsSidebar(state);
        renderSettings(state);
        renderEventLog(state);
    }

    function bindEvents() {
        // Phase buttons & Start game
        els.phaseBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const phase = btn.dataset.phase;
                runAction(() => apiRequest('/api/host/phase', 'POST', { phase }));
            });
        });

        els.startGameBtn.addEventListener('click', () => {
            runAction(() => apiRequest('/api/host/phase', 'POST', { phase: 'board' }));
        });

        els.finishedBackBoardBtn.addEventListener('click', () => {
            runAction(() => apiRequest('/api/host/phase', 'POST', { phase: 'board' }));
        });

        els.finishedNewGameBtn.addEventListener('click', () => {
            openModal(els.resetModal);
        });

        // Header utility buttons
        els.openBoardEditorBtn.addEventListener('click', openBoardEditor);
        els.reloadBoardBtn.addEventListener('click', () => {
            runAction(() => apiRequest('/api/host/reload-board', 'POST', {}), t('editor.toast_reloaded'));
        });

        els.openResetModalBtn.addEventListener('click', () => {
            openModal(els.resetModal);
        });

        // Reset modal actions
        els.closeResetModalBtn.addEventListener('click', () => closeModal(els.resetModal));
        els.resetKeepTeamsBtn.addEventListener('click', async () => {
            closeModal(els.resetModal);
            await runAction(() => apiRequest('/api/host/reset', 'POST', { keep_teams: true }), 'Pisteet ja pelilauta nollattu.');
        });
        els.resetClearTeamsBtn.addEventListener('click', async () => {
            closeModal(els.resetModal);
            await runAction(() => apiRequest('/api/host/reset', 'POST', { keep_teams: false }), 'Peli ja tiimit tyhjennetty.');
        });

        // Tuplapotti wager controls
        els.ddTeamSelect.addEventListener('change', () => {
            if (!currentState?.active_clue) return;
            const bounds = getDdWagerBounds(currentState, els.ddTeamSelect.value);
            els.ddWagerRangeText.textContent = `${bounds.min} – ${bounds.max} p`;
            els.ddWagerInput.min = String(bounds.min);
            els.ddWagerInput.max = String(bounds.max);
        });

        els.ddPresetMinBtn.addEventListener('click', () => {
            if (!currentState?.active_clue) return;
            const bounds = getDdWagerBounds(currentState, els.ddTeamSelect.value);
            els.ddWagerInput.value = String(bounds.min);
        });
        els.ddPresetHalfBtn.addEventListener('click', () => {
            if (!currentState?.active_clue) return;
            const bounds = getDdWagerBounds(currentState, els.ddTeamSelect.value);
            const halfVal = Math.max(bounds.min, Math.min(bounds.max, Math.round(bounds.max * 0.5)));
            els.ddWagerInput.value = String(halfVal);
        });
        els.ddPresetMaxBtn.addEventListener('click', () => {
            if (!currentState?.active_clue) return;
            const bounds = getDdWagerBounds(currentState, els.ddTeamSelect.value);
            els.ddWagerInput.value = String(bounds.max);
        });

        els.lockWagerBtn.addEventListener('click', () => {
            const bounds = getDdWagerBounds(currentState, els.ddTeamSelect.value);
            const raw = parseInt(els.ddWagerInput.value, 10);
            if (!Number.isFinite(raw) || raw < bounds.min || raw > bounds.max) {
                showToast(`Panoksen täytyy olla välillä ${bounds.min}–${bounds.max} p.`, 'error');
                return;
            }
            const payload = { wager: raw };
            if (els.ddTeamSelect.value) {
                payload.team_id = els.ddTeamSelect.value;
            }
            runAction(() => apiRequest('/api/host/daily-double-wager', 'POST', payload));
        });

        // TV Audio Remote
        els.audioPlayBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'play' })));
        els.audioPauseBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'pause' })));
        els.audioRestartBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'restart' })));
        els.audioStopBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'stop' })));
        els.audioSkipBackBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'skip', delta_sec: -10 })));
        els.audioSkipFwdBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'skip', delta_sec: 15 })));
        els.audioSkipFwd30Btn.addEventListener('click', () => runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'skip', delta_sec: 30 })));

        els.audioSeekSlider.addEventListener('pointerdown', () => { isDraggingSeek = true; });
        els.audioSeekSlider.addEventListener('input', () => {
            isDraggingSeek = true;
            els.audioTimeCurrent.textContent = formatTimeMMSS(Number(els.audioSeekSlider.value));
        });
        els.audioSeekSlider.addEventListener('change', () => {
            isDraggingSeek = false;
            const targetSec = Number(els.audioSeekSlider.value);
            if (Number.isFinite(targetSec) && targetSec >= 0) {
                runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'seek', seek_sec: targetSec }));
            }
        });

        const sendVolume = (sliderVal) => {
            const volFloat = Number((Math.max(0, Math.min(100, Number(sliderVal))) / 100).toFixed(2));
            runAction(() => apiRequest('/api/host/audio', 'POST', { action: 'volume', volume: volFloat }));
        };

        els.audioVolumeSlider.addEventListener('pointerdown', () => { isDraggingVolume = true; });
        window.addEventListener('pointerup', () => {
            isDraggingVolume = false;
            isDraggingSeek = false;
        });

        els.audioVolumeSlider.addEventListener('input', () => {
            isDraggingVolume = true;
            const val = Number(els.audioVolumeSlider.value);
            els.audioVolumePct.textContent = `${val}%`;
            if (!volumeThrottleTimer) {
                volumeThrottleTimer = setTimeout(() => {
                    volumeThrottleTimer = null;
                    sendVolume(els.audioVolumeSlider.value);
                }, 140);
            }
        });

        els.audioVolumeSlider.addEventListener('change', () => {
            isDraggingVolume = false;
            clearTimeout(volumeThrottleTimer);
            volumeThrottleTimer = null;
            sendVolume(els.audioVolumeSlider.value);
        });

        els.ddStartTimerBtn.addEventListener('click', () => {
            runAction(() => apiRequest('/api/host/daily-double-timer', 'POST', {}));
        });

        // Buzzer Controls
        els.toggleBuzzersBtn.addEventListener('click', () => {
            const currentlyOpen = Boolean(currentState?.active_clue?.buzzers_open);
            runAction(() => apiRequest('/api/host/buzzers', 'POST', { open: !currentlyOpen }));
        });
        els.clearBuzzBtn.addEventListener('click', () => {
            runAction(() => apiRequest('/api/host/clear-buzz', 'POST', {}));
        });

        // Judging
        els.judgeFullBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/judge', 'POST', { result: 'full' })));
        els.judgeHalfBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/judge', 'POST', { result: 'half' })));
        els.judgeWrongBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/judge', 'POST', { result: 'wrong' })));

        // Awaiting Resume
        els.resumeStealBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/resume-steal', 'POST', {})));
        els.resumeRevealBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/reveal', 'POST', {})));

        // Clue Footer
        els.revealClueBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/reveal', 'POST', {})));
        els.cancelClueBtn.addEventListener('click', () => {
            const ac = currentState?.active_clue;
            const hasAttempts = (ac?.locked_out_team_ids?.length || 0) > 0 || ac?.status === 'buzzed';
            if (hasAttempts) {
                openConfirmModal(
                    'Peruuta laatta',
                    'Laatalla on jo aktiivisia tai lukittuja vastauksia. Haluatko varmasti palauttaa laatan pelaamattomaksi?',
                    'Peruuta laatta',
                    () => runAction(() => apiRequest('/api/host/cancel-clue', 'POST', {}))
                );
                return;
            }
            runAction(() => apiRequest('/api/host/cancel-clue', 'POST', {}));
        });
        els.backToBoardBtn.addEventListener('click', () => runAction(() => apiRequest('/api/host/back-to-board', 'POST', {})));

        // Add team form
        renderSwatches(els.newTeamSwatches, selectedNewColor, (color) => {
            selectedNewColor = color;
        });

        els.addTeamForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = els.newTeamNameInput.value.trim();
            if (!name) {
                showToast('Anna tiimille nimi.', 'error');
                return;
            }
            const res = await runAction(() => apiRequest('/api/teams', 'POST', {
                name,
                color: selectedNewColor
            }, { applyResponseState: false }));
            if (res) {
                if (window.JeopartyRealtime && typeof window.JeopartyRealtime.refresh === 'function') {
                    window.JeopartyRealtime.refresh();
                }
                els.newTeamNameInput.value = '';
                // Advance default swatch to next unused color for convenience
                const usedColors = new Set((currentState?.teams || []).map((t) => String(t.color || '').toLowerCase()));
                if (res.team?.color) {
                    usedColors.add(String(res.team.color).toLowerCase());
                }
                const nextColor = teamColors.find((c) => !usedColors.has(c.toLowerCase())) || teamColors[(teamColors.indexOf(selectedNewColor) + 1) % teamColors.length];
                selectedNewColor = nextColor;
                syncSelectedSwatch(els.newTeamSwatches, selectedNewColor);
            }
        });

        // Delegated Team List Actions
        els.teamsList.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-action]');
            if (!btn) return;
            const card = btn.closest('.team-item');
            const teamId = card?.dataset.teamId;
            if (!teamId) return;
            const action = btn.dataset.action;
            const team = getTeamById(currentState, teamId);

            if (action === 'nudge') {
                const delta = parseInt(btn.dataset.delta, 10);
                runAction(() => apiRequest(`/api/host/team/${encodeURIComponent(teamId)}`, 'PATCH', { score_delta: delta }));
            } else if (action === 'turn') {
                runAction(() => apiRequest('/api/host/board-control', 'POST', { team_id: teamId }));
            } else if (action === 'edit' && team) {
                els.editTeamIdInput.value = team.id;
                els.editTeamNameInput.value = team.name;
                els.editTeamScoreInput.value = String(team.score ?? 0);
                selectedEditColor = team.color || teamColors[0];
                renderSwatches(els.editTeamSwatches, selectedEditColor, (color) => {
                    selectedEditColor = color;
                });
                openModal(els.editTeamModal);
            } else if (action === 'delete') {
                openConfirmModal(
                    'Poista tiimi',
                    `Haluatko varmasti poistaa tiimin "${team?.name || ''}" pelistä?`,
                    'Poista tiimi',
                    () => runAction(() => apiRequest(`/api/host/team/${encodeURIComponent(teamId)}`, 'DELETE'))
                );
            }
        });

        // Edit Team Modal
        els.closeEditTeamModalBtn.addEventListener('click', () => closeModal(els.editTeamModal));
        els.editTeamForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const teamId = els.editTeamIdInput.value;
            const name = els.editTeamNameInput.value.trim();
            const score = parseInt(els.editTeamScoreInput.value, 10);
            if (!name || !Number.isFinite(score)) {
                showToast('Tarkista tiimin nimi ja pistemäärä.', 'error');
                return;
            }
            const res = await runAction(() => apiRequest(`/api/host/team/${encodeURIComponent(teamId)}`, 'PATCH', {
                name,
                color: selectedEditColor,
                score
            }), 'Tiimin tiedot päivitetty.');
            if (res) closeModal(els.editTeamModal);
        });

        // Confirm Modal
        els.confirmCancelBtn.addEventListener('click', () => {
            pendingConfirmAction = null;
            closeModal(els.confirmModal);
        });
        els.confirmOkBtn.addEventListener('click', async () => {
            const action = pendingConfirmAction;
            pendingConfirmAction = null;
            closeModal(els.confirmModal);
            if (action) await action();
        });

        // Close modals on backdrop click or Escape key
        [els.resetModal, els.editTeamModal, els.confirmModal].forEach((modal) => {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) closeModal(modal);
            });
        });
        els.boardEditorModal.addEventListener('click', (e) => {
            if (e.target === els.boardEditorModal) closeBoardEditor();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (!els.confirmModal.classList.contains('hidden')) {
                    pendingConfirmAction = null;
                    closeModal(els.confirmModal);
                    return;
                }
                closeModal(els.resetModal);
                closeModal(els.editTeamModal);
                if (!els.boardEditorModal.classList.contains('hidden')) {
                    closeBoardEditor();
                }
            }
        });

        // Board & Song Editor Events
        els.editorClueForm.addEventListener('submit', (e) => e.preventDefault());
        els.closeBoardEditorBtn.addEventListener('click', closeBoardEditor);
        els.cancelBoardEditorBtn.addEventListener('click', closeBoardEditor);

        els.editorAutoGenerateBtn.addEventListener('click', () => {
            runAction(async () => {
                const data = await apiRequest('/api/host/generate-board', 'POST', {}, { applyResponseState: false });
                editorDraftBoard = data.board;
                editorAudioFiles = data.files || [];
                editorSelectedCatIdx = 0;
                editorSelectedClueIdx = 0;
                els.editorBoardTitleInput.value = editorDraftBoard.title || 'JEOPARTY';
                els.editorBoardSubtitleInput.value = editorDraftBoard.subtitle || '';
                renderEditorGrid();
                populateEditorInspector();
            }, 'Pelilauta luotu musiikkikansion pohjalta — tarkista ja paina Tallenna!');
        });

        els.rescanAudioFilesBtn.addEventListener('click', () => {
            runAction(async () => {
                const data = await apiRequest('/api/host/audio-files', 'GET', undefined, { applyResponseState: false });
                editorAudioFiles = data.files || [];
                const { clue } = getSelectedEditorClue();
                renderEditorAudioOptions(clue?.audio?.type || 'demo', clue?.audio?.src || '');
            }, 'Äänikansiot skannattu uudelleen.');
        });

        els.editorBoardTitleInput.addEventListener('input', () => {
            if (editorDraftBoard) editorDraftBoard.title = els.editorBoardTitleInput.value;
        });
        els.editorBoardSubtitleInput.addEventListener('input', () => {
            if (editorDraftBoard) editorDraftBoard.subtitle = els.editorBoardSubtitleInput.value;
        });

        els.editorAddCategoryBtn.addEventListener('click', () => {
            if (!editorDraftBoard) return;
            const catIds = new Set(editorDraftBoard.categories.map((c) => c.id));
            const clueIds = new Set(editorDraftBoard.categories.flatMap((c) => c.clues.map((cl) => cl.id)));
            const templateValues = editorDraftBoard.categories[0]?.clues.map((c) => c.value) || [100, 200, 300, 400, 500];
            const catNum = editorDraftBoard.categories.length + 1;
            const catId = getUniqueId(catIds, `kat_${catNum}`);

            const newClues = templateValues.map((val, rIdx) => ({
                id: getUniqueId(clueIds, `${catId}_${val}`),
                value: val,
                artist: '',
                title: '',
                year: null,
                hint: '',
                daily_double: false,
                audio: {
                    type: 'demo',
                    src: '',
                    start_sec: 0,
                    end_sec: 30,
                    demo_pattern: (catNum * 5 + rIdx) % 25
                }
            }));
            editorDraftBoard.categories.push({
                id: catId,
                name: `Kategoria ${catNum}`,
                clues: newClues
            });
            editorSelectedCatIdx = editorDraftBoard.categories.length - 1;
            editorSelectedClueIdx = 0;
            renderEditorGrid();
            populateEditorInspector();
        });

        els.editorAddRowBtn.addEventListener('click', () => {
            if (!editorDraftBoard || !editorDraftBoard.categories.length) return;
            const clueIds = new Set(editorDraftBoard.categories.flatMap((c) => c.clues.map((cl) => cl.id)));
            const allMax = editorDraftBoard.categories.flatMap((c) => c.clues.map((cl) => Number(cl.value || 0)));
            const nextVal = (allMax.length ? Math.max(...allMax) : 0) + 100;

            editorDraftBoard.categories.forEach((cat, cIdx) => {
                cat.clues.push({
                    id: getUniqueId(clueIds, `${cat.id}_${nextVal}`),
                    value: nextVal,
                    artist: '',
                    title: '',
                    year: null,
                    hint: '',
                    daily_double: false,
                    audio: {
                        type: 'demo',
                        src: '',
                        start_sec: 0,
                        end_sec: 30,
                        demo_pattern: (cIdx * 5 + cat.clues.length) % 25
                    }
                });
            });
            renderEditorGrid();
            populateEditorInspector();
        });

        els.editorGridContainer.addEventListener('click', (e) => {
            if (!editorDraftBoard) return;
            const delCatBtn = e.target.closest('.editor-cat-del');
            if (delCatBtn) {
                const cIdx = parseInt(delCatBtn.dataset.catIdx, 10);
                if (editorDraftBoard.categories.length <= 1) return;
                editorDraftBoard.categories.splice(cIdx, 1);
                if (editorSelectedCatIdx >= editorDraftBoard.categories.length) {
                    editorSelectedCatIdx = editorDraftBoard.categories.length - 1;
                }
                editorSelectedClueIdx = 0;
                renderEditorGrid();
                populateEditorInspector();
                return;
            }
            const tileBtn = e.target.closest('.editor-tile-btn');
            if (tileBtn) {
                editorSelectedCatIdx = parseInt(tileBtn.dataset.catIdx, 10);
                editorSelectedClueIdx = parseInt(tileBtn.dataset.clueIdx, 10);
                renderEditorGrid();
                populateEditorInspector();
            }
        });

        els.editorGridContainer.addEventListener('input', (e) => {
            const catInput = e.target.closest('.editor-cat-input');
            if (!catInput || !editorDraftBoard) return;
            const cIdx = parseInt(catInput.dataset.catIdx, 10);
            if (editorDraftBoard.categories[cIdx]) {
                editorDraftBoard.categories[cIdx].name = catInput.value;
                if (cIdx === editorSelectedCatIdx) {
                    const { clue } = getSelectedEditorClue();
                    if (clue) els.editorSelectedClueLabel.textContent = `${catInput.value || 'Kategoria'} • ${clue.value} p`;
                }
            }
        });

        els.editorDeleteClueBtn.addEventListener('click', () => {
            const { cat } = getSelectedEditorClue();
            if (!cat || cat.clues.length <= 1) return;
            cat.clues.splice(editorSelectedClueIdx, 1);
            if (editorSelectedClueIdx >= cat.clues.length) {
                editorSelectedClueIdx = cat.clues.length - 1;
            }
            renderEditorGrid();
            populateEditorInspector();
        });

        els.editorClueAudioFileSelect.addEventListener('change', () => {
            const { clue } = getSelectedEditorClue();
            if (!clue) return;
            const selected = els.editorClueAudioFileSelect.value;
            const prevFile = editorAudioFiles.find((f) => f.path === editorPrevSrc);
            if (selected === '__demo__') {
                clue.audio = { ...(clue.audio || {}), type: 'demo', src: '' };
                editorPrevSrc = '';
            } else {
                clue.audio = { ...(clue.audio || {}), type: 'file', src: selected, end_sec: null };
                els.editorClueEndSecInput.value = '';
                const nextFile = editorAudioFiles.find((f) => f.path === selected);
                if (nextFile) {
                    const curArtist = (clue.artist || '').trim();
                    const curTitle = (clue.title || '').trim();
                    const artistEmptyOrAuto = !curArtist || (prevFile && curArtist === (prevFile.guessed_artist || ''));
                    const titleEmptyOrAuto = !curTitle || (prevFile && curTitle === (prevFile.guessed_title || '')) || /^Demo\b/i.test(curTitle);
                    if (artistEmptyOrAuto) {
                        clue.artist = nextFile.guessed_artist || '';
                        els.editorClueArtistInput.value = clue.artist;
                    }
                    if (titleEmptyOrAuto && nextFile.guessed_title) {
                        clue.title = nextFile.guessed_title;
                        els.editorClueTitleInput.value = nextFile.guessed_title;
                    }
                }
                editorPrevSrc = selected;
            }
            updateEditorPreviewPlayer(clue);
            renderEditorGrid();
        });

        els.editorAutofillMetaBtn.addEventListener('click', () => {
            const { clue } = getSelectedEditorClue();
            if (!clue) return;
            const selected = els.editorClueAudioFileSelect.value;
            const fileObj = editorAudioFiles.find((f) => f.path === selected);
            if (!fileObj) {
                showToast('Valitse ensin paikallinen äänitiedosto.', 'info');
                return;
            }
            clue.artist = fileObj.guessed_artist || clue.artist || '';
            clue.title = fileObj.guessed_title || clue.title || '';
            els.editorClueArtistInput.value = clue.artist;
            els.editorClueTitleInput.value = clue.title;
            renderEditorGrid();
        });

        // Web / YouTube single-track search & download
        els.editorWebSearchBtn?.addEventListener('click', () => {
            searchWebTracks(els.editorWebQueryInput?.value || '');
        });

        els.editorWebDownloadBtn?.addEventListener('click', () => {
            const raw = (els.editorWebQueryInput?.value || '').trim();
            if (/^https?:\/\//i.test(raw)) {
                downloadWebTrackToSelectedClue(raw);
            } else {
                searchWebTracks(raw);
            }
        });

        els.editorWebQueryInput?.addEventListener('keydown', (ev) => {
            if (ev.key !== 'Enter') return;
            ev.preventDefault();
            const raw = els.editorWebQueryInput.value.trim();
            if (/^https?:\/\//i.test(raw)) {
                downloadWebTrackToSelectedClue(raw);
            } else {
                searchWebTracks(raw);
            }
        });

        els.editorWebResultsList?.addEventListener('click', (ev) => {
            const btn = ev.target.closest('.editor-web-result-btn');
            if (!btn || btn.disabled) return;
            downloadWebTrackToSelectedClue(btn.dataset.url || '');
        });

        // Saved boards library panel events
        els.editorOpenSavedBoardsBtn?.addEventListener('click', () => {
            const willShow = els.editorSavedBoardsPanel?.classList.contains('hidden');
            els.editorSavedBoardsPanel?.classList.toggle('hidden', !willShow);
            if (willShow) {
                els.editorPlaylistPanel?.classList.add('hidden');
                refreshSavedBoardsList().catch(() => {});
                if (els.savedBoardNameInput && !els.savedBoardNameInput.value.trim()) {
                    const draftTitle = (editorDraftBoard?.title || '').trim();
                    if (draftTitle && draftTitle.toUpperCase() !== 'JEOPARTY') {
                        els.savedBoardNameInput.value = draftTitle;
                    }
                }
                els.savedBoardNameInput?.focus();
            }
        });

        els.closeSavedBoardsPanelBtn?.addEventListener('click', () => {
            els.editorSavedBoardsPanel?.classList.add('hidden');
        });

        const handleSaveNamedBoard = () => {
            const name = (els.savedBoardNameInput?.value || '').trim();
            if (!name) {
                showToast(t('editor.toast_enter_save_name'), 'error');
                els.savedBoardNameInput?.focus();
                return;
            }
            const cleanBoard = buildCleanEditorBoard();
            if (!cleanBoard) return;
            runAction(async () => {
                const res = await apiRequest('/api/host/boards', 'POST', { name, board: cleanBoard });
                editorSavedBoards = Array.isArray(res.boards) ? res.boards : editorSavedBoards;
                renderSavedBoardsList();
                if (els.savedBoardNameInput) els.savedBoardNameInput.value = '';
            }, t('editor.toast_named_saved', { name }));
        };

        els.saveNamedBoardBtn?.addEventListener('click', handleSaveNamedBoard);
        els.savedBoardNameInput?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                handleSaveNamedBoard();
            }
        });

        els.savedBoardsList?.addEventListener('click', (ev) => {
            const btn = ev.target.closest('button[data-saved-action]');
            if (!btn) return;
            const row = btn.closest('.saved-board-row');
            const boardId = row?.dataset.boardId;
            const boardName = row?.dataset.boardName || boardId || '';
            if (!boardId) return;
            const action = btn.dataset.savedAction;

            if (action === 'edit') {
                runAction(async () => {
                    const res = await apiRequest(`/api/host/boards/${encodeURIComponent(boardId)}`, 'GET', undefined, { applyResponseState: false });
                    editorDraftBoard = res.saved.board;
                    editorSelectedCatIdx = 0;
                    editorSelectedClueIdx = 0;
                    els.editorBoardTitleInput.value = editorDraftBoard.title || 'JEOPARTY';
                    els.editorBoardSubtitleInput.value = editorDraftBoard.subtitle || '';
                    if (els.savedBoardNameInput) els.savedBoardNameInput.value = res.saved.name || boardName;
                    renderEditorGrid();
                    populateEditorInspector();
                }, t('editor.toast_named_edit', { name: boardName }));
            } else if (action === 'load') {
                runAction(async () => {
                    const res = await apiRequest(`/api/host/boards/${encodeURIComponent(boardId)}/load`, 'POST', {});
                    editorDraftBoard = res.loaded.board;
                    editorSavedBoards = Array.isArray(res.boards) ? res.boards : editorSavedBoards;
                    editorSelectedCatIdx = 0;
                    editorSelectedClueIdx = 0;
                    els.editorBoardTitleInput.value = editorDraftBoard.title || 'JEOPARTY';
                    els.editorBoardSubtitleInput.value = editorDraftBoard.subtitle || '';
                    renderSavedBoardsList();
                    renderEditorGrid();
                    populateEditorInspector();
                }, t('editor.toast_named_loaded', { name: boardName }));
            } else if (action === 'delete') {
                openConfirmModal(
                    t('editor.confirm_delete_saved_title'),
                    t('editor.confirm_delete_saved_desc', { name: boardName }),
                    t('editor.confirm_delete_saved_ok'),
                    () => runAction(async () => {
                        const res = await apiRequest(`/api/host/boards/${encodeURIComponent(boardId)}`, 'DELETE');
                        editorSavedBoards = Array.isArray(res.boards) ? res.boards : [];
                        renderSavedBoardsList();
                    }, t('editor.toast_named_deleted', { name: boardName }))
                );
            }
        });

        // Playlist importer events
        els.editorOpenPlaylistImportBtn?.addEventListener('click', () => {
            const willShow = els.editorPlaylistPanel?.classList.contains('hidden');
            els.editorPlaylistPanel?.classList.toggle('hidden', !willShow);
            if (willShow) {
                els.editorSavedBoardsPanel?.classList.add('hidden');
                els.playlistUrlInput?.focus();
            }
        });

        els.closePlaylistPanelBtn?.addEventListener('click', () => {
            els.editorPlaylistPanel?.classList.add('hidden');
        });

        els.playlistInspectBtn?.addEventListener('click', async () => {
            const url = (els.playlistUrlInput?.value || '').trim();
            if (!url) {
                showToast('Liitä ensin soittolistan osoite.', 'info');
                return;
            }
            setPlaylistStatus('Luetaan soittolistaa...');
            els.playlistPreviewWrap?.classList.add('hidden');
            if (els.playlistInspectBtn) els.playlistInspectBtn.disabled = true;
            try {
                const data = await apiRequest(
                    '/api/host/media/playlist-inspect',
                    'POST',
                    { url },
                    { applyResponseState: false, timeoutMs: 35000 }
                );
                playlistPreviewItems = data.items || [];
                if (els.playlistCategoryNameInput) {
                    els.playlistCategoryNameInput.value = data.playlist_title || 'YouTube-lista';
                }
                selectFirstNPlaylistItems(5);
                els.playlistPreviewWrap?.classList.remove('hidden');
                setPlaylistStatus(`Löytyi ${playlistPreviewItems.length} kappaletta (valitse enintään 25).`, 'ok');
            } catch (err) {
                setPlaylistStatus(err.message || 'Soittolistan luku epäonnistui.', 'err');
                showToast(err.message || 'Soittolistan luku epäonnistui.', 'error');
            } finally {
                if (els.playlistInspectBtn) els.playlistInspectBtn.disabled = false;
            }
        });

        els.playlistItemsList?.addEventListener('change', updatePlaylistStartButtonLabel);
        els.playlistSelectFirst5Btn?.addEventListener('click', () => selectFirstNPlaylistItems(5));
        els.playlistRandom5Btn?.addEventListener('click', () => {
            const validIndices = playlistPreviewItems
                .map((item, idx) => (item.too_long ? -1 : idx))
                .filter((idx) => idx >= 0);
            for (let i = validIndices.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = validIndices[i];
                validIndices[i] = validIndices[j];
                validIndices[j] = tmp;
            }
            renderPlaylistItems(validIndices.slice(0, 5));
        });
        els.playlistClearSelBtn?.addEventListener('click', () => renderPlaylistItems([]));

        els.playlistStartDownloadBtn?.addEventListener('click', async () => {
            if (activeBatchJobId || !els.playlistItemsList) return;
            const checkedBoxes = Array.from(els.playlistItemsList.querySelectorAll('input[type="checkbox"]:checked'));
            const items = checkedBoxes.map((cb) => {
                const idx = parseInt(cb.dataset.plIdx, 10);
                const item = playlistPreviewItems[idx];
                return item ? { url: item.url, title: `${item.artist} — ${item.clean_title}` } : null;
            }).filter(Boolean);
            if (!items.length) {
                showToast('Valitse vähintään yksi kappale.', 'info');
                return;
            }
            if (items.length > 25) {
                showToast('Enintään 25 kappaletta erässä.', 'error');
                return;
            }

            const categoryName = (els.playlistCategoryNameInput?.value || '').trim() || 'Ladatut';
            const targetMode = els.playlistTargetModeSelect?.value || 'new';

            try {
                const startResp = await apiRequest(
                    '/api/host/media/batch-download',
                    'POST',
                    { items, category_name: categoryName, target_mode: targetMode },
                    { applyResponseState: false }
                );
                const job = startResp.job;
                activeBatchJobId = job.id;
                updatePlaylistStartButtonLabel();
                els.playlistProgressWrap?.classList.remove('hidden');
                els.playlistCancelDownloadBtn?.classList.remove('hidden');
                if (els.playlistProgressFill) els.playlistProgressFill.style.width = '4%';
                if (els.playlistProgressText) {
                    els.playlistProgressText.textContent = `0 / ${job.total}: ${job.current_title || ''}`;
                }

                stopPlaylistPoll();
                playlistJobPollTimer = setInterval(async () => {
                    if (!activeBatchJobId) {
                        stopPlaylistPoll();
                        return;
                    }
                    try {
                        const poll = await apiRequest(
                            `/api/host/media/jobs/${encodeURIComponent(activeBatchJobId)}`,
                            'GET',
                            undefined,
                            { applyResponseState: false }
                        );
                        const curJob = poll.job;
                        const pct = curJob.total ? Math.round((curJob.completed / curJob.total) * 100) : 0;
                        if (els.playlistProgressFill) els.playlistProgressFill.style.width = `${Math.max(4, pct)}%`;
                        if (els.playlistProgressText) {
                            els.playlistProgressText.textContent = `${curJob.completed} / ${curJob.total} (${curJob.succeeded} onnistui): ${curJob.current_title || ''}`;
                        }
                        if (curJob.status !== 'running') {
                            stopPlaylistPoll();
                            activeBatchJobId = null;
                            els.playlistCancelDownloadBtn?.classList.add('hidden');
                            updatePlaylistStartButtonLabel();
                            applyBatchResultsToBoard(curJob, poll.files);
                            const errMsg = curJob.failed ? ` (${curJob.failed} epäonnistui)` : '';
                            setPlaylistStatus(`Valmis: ${curJob.succeeded} kappaletta tuotu${errMsg}.`, curJob.succeeded ? 'ok' : 'err');
                            showToast(`Soittolista tuotu: ${curJob.succeeded} MP3-kappaletta${errMsg}.`, curJob.succeeded ? 'success' : 'error');
                            if (!curJob.failed && curJob.status === 'done') {
                                els.editorPlaylistPanel?.classList.add('hidden');
                            }
                        }
                    } catch (_err) {
                        // Continue polling transiently
                    }
                }, 600);
            } catch (err) {
                showToast(err.message || 'Erälatauksen käynnistys epäonnistui.', 'error');
            }
        });

        els.playlistCancelDownloadBtn?.addEventListener('click', async () => {
            if (!activeBatchJobId) return;
            await apiRequest(`/api/host/media/jobs/${encodeURIComponent(activeBatchJobId)}/cancel`, 'POST', {}, { applyResponseState: false }).catch(() => {});
            setPlaylistStatus('Peruutetaan...');
        });

        const syncClueField = (fn, { resort = false } = {}) => {
            const { cat, clue } = getSelectedEditorClue();
            if (!cat || !clue) return;
            fn(clue);
            if (resort) {
                const targetId = clue.id;
                cat.clues.sort((a, b) => Number(a.value || 0) - Number(b.value || 0));
                editorSelectedClueIdx = Math.max(0, cat.clues.findIndex((c) => c.id === targetId));
            }
            els.editorSelectedClueLabel.textContent = `${cat.name} • ${clue.value} p`;
            renderEditorGrid();
        };

        els.editorClueValueInput.addEventListener('change', () => {
            const v = parseInt(els.editorClueValueInput.value, 10);
            if (Number.isFinite(v) && v > 0) {
                syncClueField((c) => { c.value = v; }, { resort: true });
            }
        });
        els.editorClueDdCheckbox.addEventListener('change', () => {
            syncClueField((c) => { c.daily_double = els.editorClueDdCheckbox.checked; });
        });
        els.editorClueArtistInput.addEventListener('input', () => {
            syncClueField((c) => { c.artist = els.editorClueArtistInput.value; });
        });
        els.editorClueTitleInput.addEventListener('input', () => {
            syncClueField((c) => { c.title = els.editorClueTitleInput.value; });
        });
        els.editorClueYearInput.addEventListener('input', () => {
            const raw = els.editorClueYearInput.value.trim();
            syncClueField((c) => {
                c.year = raw === '' ? null : parseInt(raw, 10);
            });
        });
        els.editorClueHintInput.addEventListener('input', () => {
            syncClueField((c) => { c.hint = els.editorClueHintInput.value; });
        });
        els.editorClueStartSecInput.addEventListener('input', () => {
            const v = Number(els.editorClueStartSecInput.value);
            syncClueField((c) => {
                c.audio = { ...(c.audio || {}), start_sec: (Number.isFinite(v) && v >= 0) ? v : 0 };
            });
        });
        els.editorClueEndSecInput.addEventListener('input', () => {
            const raw = els.editorClueEndSecInput.value.trim();
            const v = Number(raw);
            syncClueField((c) => {
                c.audio = { ...(c.audio || {}), end_sec: (raw !== '' && Number.isFinite(v) && v >= 0) ? v : null };
            });
        });

        els.editorSetStartFromPreviewBtn.addEventListener('click', () => {
            const { clue } = getSelectedEditorClue();
            if (!clue || !els.editorPreviewAudio) return;
            const curSec = Math.floor(els.editorPreviewAudio.currentTime || 0);
            els.editorClueStartSecInput.value = String(curSec);
            clue.audio = { ...(clue.audio || {}), start_sec: curSec };
            showToast(`Alkuhetkeksi asetettu ${formatTimeMMSS(curSec)} (${curSec} s).`, 'info');
        });

        els.saveBoardEditorBtn.addEventListener('click', () => {
            const cleanBoard = buildCleanEditorBoard();
            if (!cleanBoard) return;

            runAction(async () => {
                await apiRequest('/api/host/board-config', 'POST', { board: cleanBoard });
                closeBoardEditor();
            }, t('editor.toast_saved'));
        });

        // Settings
        document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const lang = btn.getAttribute('data-lang-btn');
                if (!lang) return;
                if (window.JeopartyI18n) {
                    lastBoardSignature = '';
                    lastTeamsSignature = '';
                    lastEventsSignature = '';
                    window.JeopartyI18n.setLang(lang);
                    if (currentState) applyState(currentState);
                    if (editorDraftBoard) renderSavedBoardsList();
                }
                runAction(() => apiRequest('/api/host/settings', 'POST', { language: lang }));
            });
        });

        els.negativePenaltyToggle.addEventListener('change', () => {
            runAction(() => apiRequest('/api/host/settings', 'POST', {
                negative_penalty: els.negativePenaltyToggle.checked
            }));
        });

        els.answerTimerInput.addEventListener('change', () => {
            const raw = parseInt(els.answerTimerInput.value, 10);
            const clamped = Math.max(3, Math.min(60, Number.isFinite(raw) ? raw : 10));
            els.answerTimerInput.value = String(clamped);
            runAction(() => apiRequest('/api/host/settings', 'POST', {
                answer_timer_sec: clamped
            }));
        });
    }

    function init() {
        bindEvents();
        timerInterval = setInterval(() => {
            updateHostCountdown();
            updateHostAudioProgress();
        }, 100);

        if (window.JeopartyRealtime && typeof window.JeopartyRealtime.connect === 'function') {
            window.JeopartyRealtime.connect({
                view: 'host',
                onState: (state, meta) => {
                    updateConnectionStatus('connected');
                    applyState(state, meta);
                },
                onStatus: (status) => {
                    updateConnectionStatus(status);
                }
            });
        } else {
            showToast('JeopartyRealtime-moduulia ei löydy (/static/js/realtime.js).', 'error');
        }
    }

    init();
})();
