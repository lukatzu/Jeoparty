/**
 * Jeoparty Realtime Client
 * Shared SSE + BroadcastChannel leader-elected state sync & API helpers.
 */
(function (global) {
    'use strict';

    var HEARTBEAT_MS = 1500;
    var STALE_LEADER_MS = 3500;
    var RECONNECT_BASE_MS = 1000;
    var RECONNECT_MAX_MS = 8000;
    var TEAM_COLORS = [
        '#E8C568', '#68B5E8', '#E57A84', '#5CC29F',
        '#AD8CE8', '#E89B68', '#64C4BC', '#E38AB8'
    ];

    function normalizeBase(raw) {
        if (typeof raw !== 'string') return '';
        var trimmed = raw.trim();
        if (!trimmed) return '';
        return trimmed.replace(/\/+$/, '');
    }

    function safeStorageGet(key) {
        try {
            return global.localStorage ? global.localStorage.getItem(key) : null;
        } catch (_err) {
            return null;
        }
    }

    function safeStorageSet(key, value) {
        try {
            if (!global.localStorage) return false;
            global.localStorage.setItem(key, value);
            return true;
        } catch (_err) {
            return false;
        }
    }

    function safeStorageRemove(key) {
        try {
            if (global.localStorage) {
                global.localStorage.removeItem(key);
            }
        } catch (_err) {
            // Ignore storage errors in private/restricted modes
        }
    }

    function getApiBase() {
        if (typeof global.JEOPARTY_API_BASE === 'string' && global.JEOPARTY_API_BASE.trim()) {
            return normalizeBase(global.JEOPARTY_API_BASE);
        }

        try {
            if (global.location && global.location.search) {
                var params = new URLSearchParams(global.location.search);
                var paramBase = params.get('api');
                if (paramBase && paramBase.trim()) {
                    return normalizeBase(paramBase);
                }
            }
        } catch (_err) {
            // Ignore URL parsing issues
        }

        var stored = safeStorageGet('jeoparty_api_base');
        if (stored && stored.trim()) {
            return normalizeBase(stored);
        }

        return '';
    }

    function buildUrl(path) {
        var base = getApiBase();
        var cleanPath = path.charAt(0) === '/' ? path : '/' + path;
        return base + cleanPath;
    }

    async function apiFetch(path, options) {
        var opts = options || {};
        var headers = Object.assign({}, opts.headers || {});
        var hasBody = opts.body !== undefined && opts.body !== null;
        var isFormData = typeof FormData !== 'undefined' && opts.body instanceof FormData;

        if (hasBody && !isFormData) {
            var hasContentType = Object.keys(headers).some(function (k) {
                return k.toLowerCase() === 'content-type';
            });
            if (!hasContentType) {
                headers['Content-Type'] = 'application/json';
            }
        }

        var timeoutMs = Number(opts.timeoutMs);
        var fetchOpts = Object.assign({}, opts, { headers: headers });
        delete fetchOpts.timeoutMs;

        var controller = null;
        var timeoutId = null;
        if (Number.isFinite(timeoutMs) && timeoutMs > 0 && typeof AbortController === 'function' && !fetchOpts.signal) {
            controller = new AbortController();
            fetchOpts.signal = controller.signal;
            timeoutId = setTimeout(function () {
                controller.abort();
            }, timeoutMs);
        }

        try {
            var res = await fetch(buildUrl(path), fetchOpts);
            var text = await res.text();
            var parsed = null;

            if (text) {
                try {
                    parsed = JSON.parse(text);
                } catch (_parseErr) {
                    parsed = { message: text };
                }
            }

            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return Object.assign({ ok: res.ok, status: res.status }, parsed);
            }
            return { ok: res.ok, status: res.status, data: parsed };
        } catch (err) {
            var timedOut = Boolean(controller && controller.signal.aborted);
            return {
                ok: false,
                status: 0,
                error: timedOut
                    ? 'Pyyntö aikakatkaistiin. Tarkista verkkoyhteys ja yritä uudelleen.'
                    : (err && err.message ? err.message : 'Verkkovirhe')
            };
        } finally {
            if (timeoutId) clearTimeout(timeoutId);
        }
    }

    function parseServerTimeMs(val) {
        if (val === null || val === undefined || val === '') return null;
        if (typeof val === 'number') {
            if (!Number.isFinite(val)) return null;
            return val > 1e12 ? val : val * 1000;
        }
        if (typeof val === 'string') {
            var trimmed = val.trim();
            if (!trimmed) return null;
            if (/^\d+(\.\d+)?$/.test(trimmed)) {
                var num = Number(trimmed);
                return num > 1e12 ? num : num * 1000;
            }
            var parsed = Date.parse(trimmed);
            return Number.isFinite(parsed) ? parsed : null;
        }
        return null;
    }

    async function requestJson(path, method, payload, options) {
        var opts = options || {};
        var fetchOpts = { method: method || 'POST' };
        if (payload !== undefined) {
            fetchOpts.body = JSON.stringify(payload);
        }
        if (opts.timeoutMs) {
            fetchOpts.timeoutMs = opts.timeoutMs;
        }
        var result = await apiFetch(path, fetchOpts);
        if (result && result.ok === false) {
            var allowRejected = Boolean(opts.allowRejected) && result.accepted !== undefined && result.status !== 0;
            if (!allowRejected) {
                throw new Error(result.error || result.message || 'Pyynnön suoritus epäonnistui. Tarkista yhteys palvelimeen ja yritä uudelleen.');
            }
        }
        return result;
    }

    function generateTabId() {
        if (global.crypto && typeof global.crypto.randomUUID === 'function') {
            return global.crypto.randomUUID();
        }
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }

    function connect(config) {
        var cfg = config || {};
        var view = cfg.view || 'public';
        var onState = typeof cfg.onState === 'function' ? cfg.onState : function () {};
        var onStatus = typeof cfg.onStatus === 'function' ? cfg.onStatus : function () {};

        var tabId = generateTabId();
        var channelName = 'jeoparty-rt-' + view;
        var leaderKey = 'jeoparty_rt_leader_' + view;

        var supportsBC = typeof global.BroadcastChannel === 'function';
        var storageWritable = safeStorageSet('__jeoparty_rt_probe__', '1');
        if (storageWritable) {
            safeStorageRemove('__jeoparty_rt_probe__');
        }
        var useLeaderElection = supportsBC && storageWritable;

        var channel = null;
        var es = null;
        var closed = false;
        var isLeader = !useLeaderElection;
        var currentStatus = navigator.onLine === false ? 'offline' : 'reconnecting';
        var latestVersion = -1;
        var latestServerTimeMs = 0;
        var latestStateSnapshot = null;
        var clockOffsetMs = 0;
        var reconnectAttempt = 0;
        var reconnectTimer = null;
        var heartbeatTimer = null;
        var fetchSeq = 0;
        var initialConnectDone = false;

        function emitStatus(nextStatus, broadcast) {
            if (closed) return;
            if (nextStatus !== currentStatus) {
                currentStatus = nextStatus;
                onStatus(currentStatus);
            }
            if (broadcast && isLeader && channel) {
                try {
                    channel.postMessage({ type: 'status', status: currentStatus, from: tabId });
                } catch (_err) {
                    // Ignore closed channel errors
                }
            }
        }

        function updateClockOffset(snapshot, rttMs) {
            var serverMs = parseServerTimeMs(snapshot && snapshot.server_now);
            if (!Number.isFinite(serverMs)) return;
            var halfRtt = Number.isFinite(rttMs) && rttMs >= 0 && rttMs < 2000 ? rttMs / 2 : 0;
            var sampleOffset = serverMs - (Date.now() - halfRtt);
            clockOffsetMs = sampleOffset;
        }

        function acceptSnapshot(snapshot, meta) {
            if (closed || !snapshot || typeof snapshot !== 'object') return false;

            var m = meta || {};
            var serverMs = parseServerTimeMs(snapshot.server_now);
            var incomingVer = typeof snapshot.version === 'number' && Number.isFinite(snapshot.version)
                ? snapshot.version
                : null;

            if (incomingVer !== null && latestVersion >= 0) {
                if (incomingVer === latestVersion) {
                    if (Number.isFinite(serverMs)) {
                        updateClockOffset(snapshot, m.rttMs);
                    }
                    return false;
                }
                if (incomingVer < latestVersion) {
                    var serverRestarted =
                        Number.isFinite(serverMs) &&
                        latestServerTimeMs > 0 &&
                        serverMs > latestServerTimeMs + 3000 &&
                        incomingVer <= 5;
                    if (!serverRestarted) {
                        return false;
                    }
                }
            }

            if (incomingVer !== null) {
                latestVersion = incomingVer;
            }
            if (Number.isFinite(serverMs)) {
                latestServerTimeMs = serverMs;
                updateClockOffset(snapshot, m.rttMs);
            }
            latestStateSnapshot = snapshot;

            if (m.fromLeader && typeof m.clockOffsetMs === 'number' && Number.isFinite(m.clockOffsetMs)) {
                clockOffsetMs = m.clockOffsetMs;
            }

            onState(snapshot, {
                clockOffsetMs: clockOffsetMs,
                source: m.source || 'unknown'
            });

            if (isLeader && channel && !m.fromLeader) {
                try {
                    channel.postMessage({
                        type: 'state',
                        payload: snapshot,
                        clockOffsetMs: clockOffsetMs,
                        status: currentStatus,
                        from: tabId
                    });
                } catch (_err) {
                    // Ignore broadcast errors
                }
            }
            return true;
        }

        async function fetchStateSnapshot() {
            if (closed) return;
            if (navigator.onLine === false) {
                emitStatus('offline', true);
                return;
            }

            var mySeq = ++fetchSeq;
            var reqStart = Date.now();
            var res = await apiFetch('/api/state?view=' + encodeURIComponent(view), {
                method: 'GET',
                cache: 'no-store'
            });
            if (closed || mySeq < fetchSeq) return;

            var rttMs = Date.now() - reqStart;
            if (!res.ok) {
                if (navigator.onLine === false) {
                    emitStatus('offline', true);
                } else if (res.status === 0) {
                    emitStatus('reconnecting', true);
                }
                return;
            }

            // Strip synthetic apiFetch wrapper keys only when passing raw state if needed,
            // or extract clean state object.
            var snapshot = Object.assign({}, res);
            delete snapshot.ok;
            delete snapshot.status;

            if (snapshot.phase !== undefined || snapshot.version !== undefined) {
                acceptSnapshot(snapshot, { source: 'http', rttMs: rttMs });
            }
            if (!isLeader && currentStatus !== 'connected') {
                // Initial state succeeded; keep status aligned with leader or connected
                emitStatus('connected', false);
            }
        }

        function closeEventSource() {
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            if (es) {
                try {
                    es.close();
                } catch (_err) {
                    // Ignore close error
                }
                es = null;
            }
        }

        function scheduleReconnect() {
            if (closed || !isLeader || reconnectTimer) return;
            if (navigator.onLine === false) {
                emitStatus('offline', true);
                return;
            }
            var delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * Math.pow(2, reconnectAttempt));
            reconnectAttempt += 1;
            reconnectTimer = setTimeout(function () {
                reconnectTimer = null;
                if (!closed && isLeader) {
                    openEventSource();
                    fetchStateSnapshot();
                }
            }, delay);
        }

        function openEventSource() {
            if (closed || !isLeader) return;
            if (navigator.onLine === false) {
                emitStatus('offline', true);
                return;
            }
            closeEventSource();

            var streamUrl = buildUrl('/api/stream?view=' + encodeURIComponent(view));
            try {
                es = new EventSource(streamUrl);
            } catch (_err) {
                emitStatus('reconnecting', true);
                scheduleReconnect();
                return;
            }

            es.onopen = function () {
                if (closed || !isLeader) return;
                reconnectAttempt = 0;
                emitStatus('connected', true);
            };

            function handleSseData(evt) {
                if (closed || !evt || !evt.data) return;
                try {
                    var parsed = JSON.parse(evt.data);
                    if (parsed && typeof parsed === 'object') {
                        emitStatus('connected', true);
                        acceptSnapshot(parsed, { source: 'sse' });
                    }
                } catch (_err) {
                    // Ignore malformed SSE payload
                }
            }

            es.addEventListener('state', handleSseData);
            es.onmessage = function (evt) {
                if (evt && evt.data && evt.data.charAt(0) === '{') {
                    handleSseData(evt);
                }
            };

            es.onerror = function () {
                if (closed || !isLeader) return;
                if (navigator.onLine === false) {
                    emitStatus('offline', true);
                    closeEventSource();
                    return;
                }
                emitStatus('reconnecting', true);
                if (es && es.readyState === EventSource.CLOSED) {
                    closeEventSource();
                    scheduleReconnect();
                }
            };
        }

        function readLeaderRecord() {
            var raw = safeStorageGet(leaderKey);
            if (!raw) return null;
            try {
                var parsed = JSON.parse(raw);
                if (parsed && typeof parsed.id === 'string' && typeof parsed.ts === 'number') {
                    return parsed;
                }
            } catch (_err) {
                return null;
            }
            return null;
        }

        function writeLeaderRecord() {
            return safeStorageSet(leaderKey, JSON.stringify({ id: tabId, ts: Date.now() }));
        }

        function becomeLeader() {
            if (closed) return;
            isLeader = true;
            writeLeaderRecord();
            if (channel) {
                try {
                    channel.postMessage({ type: 'leader-hello', id: tabId, ts: Date.now() });
                } catch (_err) {
                    // Ignore
                }
            }
            openEventSource();
            if (initialConnectDone) {
                fetchStateSnapshot();
            }
        }

        function stepDownLeader() {
            if (!isLeader) return;
            isLeader = false;
            closeEventSource();
            var rec = readLeaderRecord();
            if (rec && rec.id === tabId) {
                safeStorageRemove(leaderKey);
            }
        }

        function evaluateLeadership() {
            if (closed || !useLeaderElection) return;
            var now = Date.now();
            var rec = readLeaderRecord();

            if (isLeader) {
                if (rec && rec.id !== tabId && (now - rec.ts) < STALE_LEADER_MS && rec.id < tabId) {
                    stepDownLeader();
                    return;
                }
                writeLeaderRecord();
                if (!es && navigator.onLine !== false) {
                    openEventSource();
                }
                if (channel) {
                    try {
                        channel.postMessage({
                            type: 'heartbeat',
                            id: tabId,
                            status: currentStatus
                        });
                    } catch (_err) {
                        // Ignore
                    }
                }
                return;
            }

            if (!rec || (now - rec.ts) > STALE_LEADER_MS) {
                becomeLeader();
            }
        }

        if (useLeaderElection) {
            channel = new BroadcastChannel(channelName);
            channel.onmessage = function (evt) {
                if (closed || !evt || !evt.data) return;
                var msg = evt.data;
                if (msg.from === tabId || msg.id === tabId) return;

                if (msg.type === 'state' && msg.payload) {
                    if (msg.status) {
                        emitStatus(msg.status, false);
                    }
                    acceptSnapshot(msg.payload, {
                        fromLeader: true,
                        clockOffsetMs: msg.clockOffsetMs,
                        source: 'broadcast'
                    });
                } else if (msg.type === 'status' && msg.status) {
                    if (!isLeader) {
                        emitStatus(msg.status, false);
                    }
                } else if (msg.type === 'heartbeat') {
                    if (!isLeader && msg.status) {
                        emitStatus(msg.status, false);
                    } else if (isLeader && msg.id && msg.id < tabId) {
                        stepDownLeader();
                    }
                } else if (msg.type === 'leader-hello') {
                    if (isLeader && msg.id && msg.id < tabId) {
                        stepDownLeader();
                    }
                } else if (msg.type === 'hello') {
                    if (isLeader && channel) {
                        try {
                            channel.postMessage({ type: 'status', status: currentStatus, from: tabId });
                            if (latestStateSnapshot) {
                                channel.postMessage({
                                    type: 'state',
                                    payload: latestStateSnapshot,
                                    clockOffsetMs: clockOffsetMs,
                                    status: currentStatus,
                                    from: tabId
                                });
                            }
                        } catch (_err) {
                            // Ignore
                        }
                    }
                } else if (msg.type === 'leader-bye') {
                    if (!isLeader) {
                        setTimeout(evaluateLeadership, 40);
                    }
                }
            };

            evaluateLeadership();
            if (!isLeader) {
                try {
                    channel.postMessage({ type: 'hello', from: tabId });
                } catch (_err) {
                    // Ignore
                }
            }
            heartbeatTimer = setInterval(evaluateLeadership, HEARTBEAT_MS);
        } else {
            openEventSource();
        }

        function handleVisibilityChange() {
            if (closed) return;
            if (document.visibilityState === 'visible') {
                fetchStateSnapshot();
                if (useLeaderElection) {
                    evaluateLeadership();
                }
                if (isLeader && (!es || es.readyState === EventSource.CLOSED) && navigator.onLine !== false) {
                    openEventSource();
                }
            }
        }

        function handleOnline() {
            if (closed) return;
            emitStatus('reconnecting', true);
            fetchStateSnapshot();
            if (isLeader) {
                reconnectAttempt = 0;
                openEventSource();
            }
        }

        function handleOffline() {
            if (closed) return;
            emitStatus('offline', true);
            if (isLeader) {
                closeEventSource();
            }
        }

        function handleStorage(evt) {
            if (closed || !useLeaderElection) return;
            if (evt && evt.key === leaderKey && !evt.newValue && !isLeader) {
                evaluateLeadership();
            }
        }

        function handlePageLeave() {
            if (isLeader && useLeaderElection) {
                var rec = readLeaderRecord();
                if (rec && rec.id === tabId) {
                    safeStorageRemove(leaderKey);
                }
                if (channel) {
                    try {
                        channel.postMessage({ type: 'leader-bye', id: tabId });
                    } catch (_err) {
                        // Ignore
                    }
                }
            }
        }

        document.addEventListener('visibilitychange', handleVisibilityChange);
        global.addEventListener('online', handleOnline);
        global.addEventListener('offline', handleOffline);
        global.addEventListener('storage', handleStorage);
        global.addEventListener('pagehide', handlePageLeave);
        global.addEventListener('beforeunload', handlePageLeave);

        // Emit initial status & perform immediate snapshot fetch
        onStatus(currentStatus);
        fetchStateSnapshot();
        initialConnectDone = true;

        return {
            refresh: fetchStateSnapshot,
            getClockOffsetMs: function () {
                return clockOffsetMs;
            },
            isLeader: function () {
                return isLeader;
            },
            close: function () {
                if (closed) return;
                handlePageLeave();
                closed = true;
                if (heartbeatTimer) {
                    clearInterval(heartbeatTimer);
                    heartbeatTimer = null;
                }
                closeEventSource();
                if (channel) {
                    try {
                        channel.close();
                    } catch (_err) {
                        // Ignore
                    }
                    channel = null;
                }
                document.removeEventListener('visibilitychange', handleVisibilityChange);
                global.removeEventListener('online', handleOnline);
                global.removeEventListener('offline', handleOffline);
                global.removeEventListener('storage', handleStorage);
                global.removeEventListener('pagehide', handlePageLeave);
                global.removeEventListener('beforeunload', handlePageLeave);
            }
        };
    }

    global.JeopartyRealtime = {
        TEAM_COLORS: TEAM_COLORS,
        getApiBase: getApiBase,
        apiFetch: apiFetch,
        requestJson: requestJson,
        parseServerTimeMs: parseServerTimeMs,
        connect: connect
    };
})(window);
