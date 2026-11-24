/**
 * Jeoparty Web Audio API + HTML5 Audio Engine
 * Handles audio unlocking, synthesized TV game-show SFX, real audio clip playback,
 * deterministic 25-pattern musical demo synthesizer, and live visualizer levels.
 */
(function (global) {
    'use strict';

    var ctx = null;
    var compressor = null;
    var masterGain = null;
    var sfxGain = null;
    var musicGain = null;
    var analyser = null;
    var freqData = null;
    var noiseBuffer = null;

    var unlocked = false;
    var currentVolume = 0.85;

    // HTML5 Audio element for real audio files
    var audioEl = null;
    var mediaSource = null;
    var mediaSourceAttached = false;
    var loadedSrc = '';
    var pendingSeekSec = null;
    var pendingPlay = false;
    var activeEndSec = null;
    var activeStartSec = 0;
    var ignoreEndBoundary = false;
    var endWatchTimer = null;

    // Command deduplication state
    var lastAudioState = null;
    var lastCommandId = null;
    var lastClueId = null;
    var lastStatus = 'stopped';
    var lastSeekSec = null;

    // Demo synth sequencer state
    var demoState = {
        pattern: 0,
        playing: false,
        stepIndex: 0,
        nextNoteTime: 0,
        timerId: null,
        preset: null,
        maxSteps: null
    };

    // Visualizer smoothing state
    var prevLevels = [];
    var synthPeakBeat = 0;

    function clamp(val, min, max) {
        return Math.min(max, Math.max(min, val));
    }

    function toNonNegNumber(val, fallback) {
        var n = Number(val);
        return Number.isFinite(n) && n >= 0 ? n : fallback;
    }

    function ensureAudioElement() {
        if (audioEl) return audioEl;
        audioEl = document.createElement('audio');
        audioEl.preload = 'auto';
        audioEl.playsInline = true;

        audioEl.addEventListener('loadedmetadata', function () {
            if (pendingSeekSec !== null) {
                try {
                    var maxDur = Number.isFinite(audioEl.duration) ? Math.max(0, audioEl.duration - 0.05) : pendingSeekSec;
                    audioEl.currentTime = clamp(pendingSeekSec, 0, maxDur);
                } catch (_err) {
                    // Ignore seek errors on unready streams
                }
                pendingSeekSec = null;
            }
            if (pendingPlay) {
                attemptPlayAudioEl();
            }
        });

        audioEl.addEventListener('timeupdate', checkAudioEndBoundary);
        audioEl.addEventListener('ended', function () {
            pendingPlay = false;
            stopEndWatcher();
        });
        audioEl.addEventListener('error', function () {
            pendingPlay = false;
            stopEndWatcher();
            if (loadedSrc) {
                console.warn('JeopartyAudio: failed to load audio', loadedSrc);
            }
        });

        return audioEl;
    }

    function checkAudioEndBoundary() {
        if (!audioEl || activeEndSec === null || ignoreEndBoundary) return;
        if (!audioEl.paused && audioEl.currentTime >= activeEndSec) {
            audioEl.pause();
            pendingPlay = false;
            stopEndWatcher();
        }
    }

    function startEndWatcher() {
        stopEndWatcher();
        if (activeEndSec === null || ignoreEndBoundary) return;
        endWatchTimer = setInterval(checkAudioEndBoundary, 50);
    }

    function stopEndWatcher() {
        if (endWatchTimer) {
            clearInterval(endWatchTimer);
            endWatchTimer = null;
        }
    }

    function isSameOriginUrl(urlStr) {
        try {
            var resolved = new URL(urlStr, global.location.href);
            return resolved.origin === global.location.origin;
        } catch (_err) {
            return false;
        }
    }

    function resolveMediaSrc(rawSrc) {
        if (!rawSrc || typeof rawSrc !== 'string') return '';
        var s = rawSrc.trim();
        if (!s) return '';
        if (s.charAt(0) === '/' && global.JeopartyRealtime && typeof global.JeopartyRealtime.getApiBase === 'function') {
            var base = global.JeopartyRealtime.getApiBase();
            if (base) return base + s;
        }
        return s;
    }

    function ensureContext() {
        if (ctx) return ctx;
        var AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;

        ctx = new AudioCtx();

        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.16;

        masterGain = ctx.createGain();
        masterGain.gain.value = 0.92;

        sfxGain = ctx.createGain();
        sfxGain.gain.value = 0.95;

        musicGain = ctx.createGain();
        musicGain.gain.value = currentVolume;

        analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        freqData = new Uint8Array(analyser.frequencyBinCount);

        sfxGain.connect(masterGain);
        musicGain.connect(analyser);
        analyser.connect(masterGain);
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);

        // Pre-generate short white noise buffer for percussion & shimmer SFX
        var sampleRate = ctx.sampleRate;
        var len = Math.floor(sampleRate * 0.5);
        noiseBuffer = ctx.createBuffer(1, len, sampleRate);
        var data = noiseBuffer.getChannelData(0);
        for (var i = 0; i < len; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        return ctx;
    }

    function maybeAttachMediaElementSource(srcUrl) {
        if (!ctx || !audioEl || mediaSourceAttached) return;
        if (!isSameOriginUrl(srcUrl)) return;
        try {
            mediaSource = ctx.createMediaElementSource(audioEl);
            mediaSource.connect(musicGain);
            mediaSourceAttached = true;
            audioEl.volume = 1.0;
        } catch (_err) {
            mediaSourceAttached = false;
        }
    }

    function applyMusicVolume(vol) {
        currentVolume = clamp(typeof vol === 'number' && Number.isFinite(vol) ? vol : 0.85, 0, 1);
        if (musicGain && ctx) {
            try {
                musicGain.gain.setTargetAtTime(currentVolume, ctx.currentTime, 0.025);
            } catch (_err) {
                musicGain.gain.value = currentVolume;
            }
        }
        if (audioEl) {
            audioEl.volume = mediaSourceAttached ? 1.0 : currentVolume;
        }
    }

    function attemptPlayAudioEl() {
        if (!audioEl || !loadedSrc) return;
        pendingPlay = false;
        if (mediaSourceAttached) {
            audioEl.volume = 1.0;
        } else {
            audioEl.volume = currentVolume;
        }
        var promise = audioEl.play();
        if (promise && typeof promise.catch === 'function') {
            promise.catch(function () {
                // Browser autoplay policy blocked before user gesture; will retry on unlock()
                pendingPlay = true;
            });
        }
        startEndWatcher();
    }

    async function unlock() {
        var ac = ensureContext();
        ensureAudioElement();

        if (!ac) {
            unlocked = true;
            return true;
        }

        if (ac.state === 'suspended') {
            try {
                await ac.resume();
            } catch (_err) {
                // Continue even if resume warns
            }
        }

        // Play tiny silent buffer + gentle sub-noticeable unlock pulse to wake HDMI/hardware audio
        try {
            var buf = ac.createBuffer(1, 1, 22050);
            var src = ac.createBufferSource();
            src.buffer = buf;
            src.connect(masterGain);
            src.start(0);

            var now = ac.currentTime;
            var osc = ac.createOscillator();
            var g = ac.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(528, now);
            g.gain.setValueAtTime(0.0001, now);
            g.gain.exponentialRampToValueAtTime(0.012, now + 0.015);
            g.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
            osc.connect(g);
            g.connect(sfxGain);
            osc.start(now);
            osc.stop(now + 0.09);
        } catch (_err) {
            // Ignore unlock tone failures
        }

        unlocked = ac.state === 'running' || unlocked;
        if (ac.state === 'running') {
            unlocked = true;
        }

        // If playback was requested prior to unlock, resume now
        if (lastAudioState && lastAudioState.status === 'playing') {
            if (demoState.playing && !demoState.timerId) {
                startDemoScheduler();
            } else if (pendingPlay && loadedSrc) {
                maybeAttachMediaElementSource(loadedSrc);
                attemptPlayAudioEl();
            }
        }

        return unlocked;
    }

    function isUnlocked() {
        return Boolean(unlocked);
    }

    /* ======================================================================
       Synthesized Game-Show SFX Library
       ====================================================================== */

    function scheduleTone(opts) {
        if (!ctx || !sfxGain) return;
        var now = opts.time !== undefined ? opts.time : ctx.currentTime;
        var dur = opts.duration || 0.2;
        var osc = ctx.createOscillator();
        var g = ctx.createGain();
        var targetNode = g;

        osc.type = opts.type || 'triangle';
        osc.frequency.setValueAtTime(opts.freq, now);
        if (opts.freqEnd && opts.freqEnd !== opts.freq) {
            if (opts.expFreq) {
                osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), now + dur);
            } else {
                osc.frequency.linearRampToValueAtTime(opts.freqEnd, now + dur);
            }
        }

        var peak = opts.gain !== undefined ? opts.gain : 0.25;
        var attack = opts.attack !== undefined ? opts.attack : 0.008;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        if (opts.filterFreq) {
            var filter = ctx.createBiquadFilter();
            filter.type = opts.filterType || 'lowpass';
            filter.frequency.setValueAtTime(opts.filterFreq, now);
            osc.connect(filter);
            filter.connect(g);
        } else {
            osc.connect(targetNode);
        }

        g.connect(sfxGain);
        osc.start(now);
        osc.stop(now + dur + 0.02);
    }

    function scheduleNoiseBurst(time, duration, filterFreq, q, gainAmt) {
        if (!ctx || !noiseBuffer || !sfxGain) return;
        var src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        var filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(filterFreq, time);
        filter.Q.setValueAtTime(q || 2, time);

        var g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime(gainAmt, time + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, time + duration);

        src.connect(filter);
        filter.connect(g);
        g.connect(sfxGain);
        src.start(time);
        src.stop(time + duration + 0.02);
    }

    function playSfx(type) {
        var ac = ensureContext();
        if (!ac) return;
        if (ac.state === 'suspended') {
            ac.resume().catch(function () {});
        }

        var t = ac.currentTime + 0.01;
        switch (type) {
            case 'buzz': {
                // Punchy double game-show buzzer chord
                var hits = [0, 0.075];
                hits.forEach(function (offset, idx) {
                    var mult = idx === 0 ? 1 : 1.05946;
                    scheduleTone({ time: t + offset, freq: 330 * mult, type: 'sawtooth', filterFreq: 1900, duration: 0.14, gain: 0.2 });
                    scheduleTone({ time: t + offset, freq: 495 * mult, type: 'triangle', duration: 0.16, gain: 0.24 });
                    scheduleTone({ time: t + offset, freq: 660 * mult, type: 'sine', duration: 0.18, gain: 0.16 });
                });
                break;
            }
            case 'correct': {
                // Bright ascending major triad arpeggio (C5 - E5 - G5 - C6)
                var notes = [523.25, 659.25, 783.99, 1046.5];
                notes.forEach(function (f, idx) {
                    var at = t + idx * 0.07;
                    var dur = idx === notes.length - 1 ? 0.55 : 0.24;
                    scheduleTone({ time: at, freq: f, type: 'triangle', duration: dur, gain: 0.24 });
                    scheduleTone({ time: at, freq: f * 2, type: 'sine', duration: dur * 0.8, gain: 0.09 });
                });
                break;
            }
            case 'half': {
                // Upbeat two-tone partial ding (G5 -> B5)
                scheduleTone({ time: t, freq: 783.99, type: 'triangle', duration: 0.22, gain: 0.22 });
                scheduleTone({ time: t + 0.09, freq: 987.77, type: 'sine', duration: 0.42, gain: 0.24 });
                scheduleTone({ time: t + 0.09, freq: 1975.53, type: 'sine', duration: 0.3, gain: 0.07 });
                break;
            }
            case 'wrong': {
                // Classic low descending wrong-answer buzz
                var steps = [
                    { at: 0, freq: 165, dur: 0.2 },
                    { at: 0.16, freq: 146.83, dur: 0.2 },
                    { at: 0.32, freq: 123.47, dur: 0.42 }
                ];
                steps.forEach(function (s) {
                    scheduleTone({ time: t + s.at, freq: s.freq, type: 'sawtooth', filterFreq: 680, duration: s.dur, gain: 0.22 });
                    scheduleTone({ time: t + s.at, freq: s.freq * 1.015, type: 'square', filterFreq: 520, duration: s.dur, gain: 0.12 });
                });
                break;
            }
            case 'tick': {
                // Crisp countdown blip
                scheduleTone({ time: t, freq: 1320, freqEnd: 880, expFreq: true, type: 'sine', duration: 0.065, attack: 0.002, gain: 0.22 });
                scheduleTone({ time: t, freq: 2640, type: 'triangle', duration: 0.035, attack: 0.002, gain: 0.08 });
                break;
            }
            case 'timeout': {
                // Dramatic low double-horn
                scheduleTone({ time: t, freq: 116.54, type: 'sawtooth', filterFreq: 750, duration: 0.24, gain: 0.22 });
                scheduleTone({ time: t, freq: 174.61, type: 'sawtooth', filterFreq: 850, duration: 0.24, gain: 0.16 });
                scheduleTone({ time: t + 0.25, freq: 98.0, type: 'sawtooth', filterFreq: 640, duration: 0.52, gain: 0.24 });
                scheduleTone({ time: t + 0.25, freq: 146.83, type: 'sawtooth', filterFreq: 760, duration: 0.52, gain: 0.18 });
                break;
            }
            case 'daily_double': {
                // Iconic shimmering laser / fanfare sweep
                scheduleTone({ time: t, freq: 280, freqEnd: 1760, expFreq: true, type: 'sawtooth', filterFreq: 3200, duration: 0.28, gain: 0.18 });
                var shimmer = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
                shimmer.forEach(function (f, idx) {
                    var at = t + 0.08 + idx * 0.055;
                    scheduleTone({ time: at, freq: f, type: 'triangle', duration: 0.45, gain: 0.18 });
                    scheduleTone({ time: at, freq: f * 1.5, type: 'sine', duration: 0.35, gain: 0.08 });
                });
                scheduleNoiseBurst(t + 0.05, 0.22, 4200, 1.8, 0.08);
                break;
            }
            case 'reveal': {
                // Crisp stage shimmer
                var chord = [392.0, 493.88, 587.33, 739.99, 987.77];
                chord.forEach(function (f, idx) {
                    var at = t + idx * 0.045;
                    scheduleTone({ time: at, freq: f, type: 'sine', duration: 0.48, gain: 0.15 });
                    scheduleTone({ time: at, freq: f * 2, type: 'triangle', duration: 0.32, gain: 0.06 });
                });
                scheduleNoiseBurst(t, 0.16, 5600, 1.5, 0.045);
                break;
            }
            case 'fanfare': {
                // Celebratory 5-note victory fanfare (C5 - C5 - G5 - A5 - C6)
                var motif = [
                    { at: 0, freq: 523.25, dur: 0.14 },
                    { at: 0.14, freq: 523.25, dur: 0.14 },
                    { at: 0.28, freq: 783.99, dur: 0.18 },
                    { at: 0.46, freq: 880.0, dur: 0.2 },
                    { at: 0.66, freq: 1046.5, dur: 0.85 }
                ];
                motif.forEach(function (m, idx) {
                    scheduleTone({ time: t + m.at, freq: m.freq, type: 'triangle', duration: m.dur, gain: 0.24 });
                    scheduleTone({ time: t + m.at, freq: m.freq * 0.5, type: 'sawtooth', filterFreq: 1600, duration: m.dur, gain: 0.14 });
                    if (idx === motif.length - 1) {
                        scheduleTone({ time: t + m.at, freq: 659.25, type: 'triangle', duration: 0.85, gain: 0.14 });
                        scheduleTone({ time: t + m.at, freq: 783.99, type: 'triangle', duration: 0.85, gain: 0.14 });
                    }
                });
                break;
            }
            default:
                break;
        }
    }

    /* ======================================================================
       Built-in 25-Pattern Musical Web Audio Demo Synthesizer
       ====================================================================== */

    var SCALES = [
        [0, 2, 4, 7, 9, 12, 14, 16],       // Major pentatonic (bright pop)
        [0, 3, 5, 7, 10, 12, 15, 17],      // Minor pentatonic (funk/rock)
        [0, 2, 3, 5, 7, 9, 10, 12],        // Dorian (disco/synthwave)
        [0, 2, 4, 5, 7, 9, 10, 12],        // Mixolydian (classic anthem)
        [0, 2, 3, 5, 7, 8, 10, 12]         // Natural minor (dramatic electro)
    ];

    var PROGRESSIONS = [
        [0, 4, 3, 2],
        [0, 3, 4, 0],
        [0, 2, 5, 4],
        [0, 5, 3, 4],
        [0, 1, 3, 4]
    ];

    var ROOT_MIDIS = [48, 50, 51, 53, 55, 56, 58, 57, 52, 49, 54, 59];
    var BPMS = [96, 108, 118, 126, 134, 90, 114, 122, 140, 102];
    var LEAD_WAVES = ['triangle', 'sawtooth', 'sine', 'square'];

    function midiToFreq(midi) {
        return 440 * Math.pow(2, (midi - 69) / 12);
    }

    function createDemoPreset(patternIndex) {
        var p = Math.abs(Math.floor(Number(patternIndex) || 0));
        var root = ROOT_MIDIS[(p * 5 + 3) % ROOT_MIDIS.length];
        var scale = SCALES[p % SCALES.length];
        var prog = PROGRESSIONS[(Math.floor(p / 5) + p) % PROGRESSIONS.length];
        var bpm = BPMS[(p * 3) % BPMS.length];
        var leadWave = LEAD_WAVES[p % LEAD_WAVES.length];
        var grooveStyle = p % 4;

        // Deterministic catchy 16-step melody motif (null = rest)
        var melody = [];
        var bass = [];
        var seed = (p + 1) * 2654435761;
        for (var i = 0; i < 16; i++) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            var hit = (i % 2 === 0) || ((seed % 10) > 4);
            if (hit) {
                var degIdx = (seed >>> 4) % scale.length;
                melody.push(degIdx);
            } else {
                melody.push(null);
            }

            // Bass groove pattern
            if (grooveStyle === 0) {
                bass.push(i % 2 === 0 ? 0 : null);
            } else if (grooveStyle === 1) {
                bass.push(i % 4 === 0 ? 0 : (i % 4 === 2 ? 12 : null));
            } else if (grooveStyle === 2) {
                bass.push((i % 4 === 0 || i % 4 === 3) ? 0 : (i % 4 === 2 ? 7 : null));
            } else {
                bass.push(i % 2 === 0 ? (i % 4 === 2 ? 12 : 0) : null);
            }
        }

        // 16th-note step duration (16 steps = 1 bar of 4/4, or 8th-notes: let's use 8th-notes so 4 chords span 32 steps = 4 bars)
        var stepDur = 60 / bpm / 2;

        return {
            pattern: p,
            root: root,
            scale: scale,
            prog: prog,
            bpm: bpm,
            stepDur: stepDur,
            leadWave: leadWave,
            grooveStyle: grooveStyle,
            melody: melody,
            bass: bass
        };
    }

    function playDemoStep(preset, stepIdx, when) {
        if (!ctx || !musicGain) return;
        var bar = Math.floor(stepIdx / 8) % preset.prog.length;
        var stepInBar = stepIdx % 8;
        var step16 = stepIdx % 16;
        var chordDegree = preset.prog[bar];
        var chordOffset = preset.scale[chordDegree % preset.scale.length];
        var chordRootMidi = preset.root + chordOffset;

        // Beat indicator for visualizer fallback
        if (stepInBar % 2 === 0) {
            synthPeakBeat = 1.0;
        }

        // 1. Chord pad stab on beat 1 & beat 3 (and syncopated hit for disco/funk)
        if (stepInBar === 0 || stepInBar === 4 || (preset.grooveStyle === 2 && stepInBar === 3)) {
            var third = preset.scale[(chordDegree + 2) % preset.scale.length] - chordOffset;
            var fifth = preset.scale[(chordDegree + 4) % preset.scale.length] - chordOffset;
            var triad = [chordRootMidi + 12, chordRootMidi + 12 + (third > 0 ? third : 4), chordRootMidi + 12 + (fifth > 0 ? fifth : 7)];
            var stabDur = stepInBar === 0 ? preset.stepDur * 2.4 : preset.stepDur * 1.4;

            triad.forEach(function (midi) {
                var osc = ctx.createOscillator();
                var filt = ctx.createBiquadFilter();
                var g = ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(midiToFreq(midi), when);
                filt.type = 'lowpass';
                filt.frequency.setValueAtTime(1400, when);
                filt.frequency.exponentialRampToValueAtTime(520, when + stabDur);

                g.gain.setValueAtTime(0.0001, when);
                g.gain.linearRampToValueAtTime(0.055, when + 0.015);
                g.gain.exponentialRampToValueAtTime(0.0001, when + stabDur);

                osc.connect(filt);
                filt.connect(g);
                g.connect(musicGain);
                osc.start(when);
                osc.stop(when + stabDur + 0.02);
            });
        }

        // 2. Bass line
        var bassShift = preset.bass[step16];
        if (bassShift !== null) {
            var bassOsc = ctx.createOscillator();
            var bassFilt = ctx.createBiquadFilter();
            var bassGain = ctx.createGain();
            var bassDur = preset.stepDur * 0.85;
            bassOsc.type = preset.grooveStyle % 2 === 0 ? 'triangle' : 'sawtooth';
            bassOsc.frequency.setValueAtTime(midiToFreq(chordRootMidi - 12 + bassShift), when);
            bassFilt.type = 'lowpass';
            bassFilt.frequency.setValueAtTime(520, when);

            bassGain.gain.setValueAtTime(0.0001, when);
            bassGain.gain.linearRampToValueAtTime(0.18, when + 0.01);
            bassGain.gain.exponentialRampToValueAtTime(0.0001, when + bassDur);

            bassOsc.connect(bassFilt);
            bassFilt.connect(bassGain);
            bassGain.connect(musicGain);
            bassOsc.start(when);
            bassOsc.stop(when + bassDur + 0.02);
        }

        // 3. Lead synth melody
        var melDeg = preset.melody[step16];
        if (melDeg !== null) {
            var leadMidi = preset.root + 24 + preset.scale[(melDeg + chordDegree) % preset.scale.length];
            var leadOsc = ctx.createOscillator();
            var leadFilt = ctx.createBiquadFilter();
            var leadGain = ctx.createGain();
            var leadDur = preset.stepDur * 0.9;

            leadOsc.type = preset.leadWave;
            leadOsc.frequency.setValueAtTime(midiToFreq(leadMidi), when);
            leadFilt.type = 'lowpass';
            leadFilt.frequency.setValueAtTime(2400, when);

            leadGain.gain.setValueAtTime(0.0001, when);
            leadGain.gain.linearRampToValueAtTime(0.12, when + 0.012);
            leadGain.gain.exponentialRampToValueAtTime(0.0001, when + leadDur);

            leadOsc.connect(leadFilt);
            leadFilt.connect(leadGain);
            leadGain.connect(musicGain);
            leadOsc.start(when);
            leadOsc.stop(when + leadDur + 0.02);
        }

        // 4. Subtle drums (kick on 0,4; snare on 2,6; hat on off-beats)
        if (stepInBar === 0 || stepInBar === 4) {
            var kickOsc = ctx.createOscillator();
            var kickGain = ctx.createGain();
            kickOsc.type = 'sine';
            kickOsc.frequency.setValueAtTime(135, when);
            kickOsc.frequency.exponentialRampToValueAtTime(42, when + 0.11);
            kickGain.gain.setValueAtTime(0.24, when);
            kickGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.14);
            kickOsc.connect(kickGain);
            kickGain.connect(musicGain);
            kickOsc.start(when);
            kickOsc.stop(when + 0.16);
        }
        if ((stepInBar === 2 || stepInBar === 6) && noiseBuffer) {
            var snr = ctx.createBufferSource();
            snr.buffer = noiseBuffer;
            var snrFilt = ctx.createBiquadFilter();
            snrFilt.type = 'highpass';
            snrFilt.frequency.setValueAtTime(1200, when);
            var snrGain = ctx.createGain();
            snrGain.gain.setValueAtTime(0.09, when);
            snrGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.09);
            snr.connect(snrFilt);
            snrFilt.connect(snrGain);
            snrGain.connect(musicGain);
            snr.start(when);
            snr.stop(when + 0.11);
        } else if (stepInBar % 2 === 1 && noiseBuffer) {
            var hat = ctx.createBufferSource();
            hat.buffer = noiseBuffer;
            var hatFilt = ctx.createBiquadFilter();
            hatFilt.type = 'highpass';
            hatFilt.frequency.setValueAtTime(5500, when);
            var hatGain = ctx.createGain();
            hatGain.gain.setValueAtTime(0.035, when);
            hatGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
            hat.connect(hatFilt);
            hatFilt.connect(hatGain);
            hatGain.connect(musicGain);
            hat.start(when);
            hat.stop(when + 0.05);
        }
    }

    function stopDemoScheduler(resetSteps) {
        demoState.playing = false;
        if (demoState.timerId) {
            clearInterval(demoState.timerId);
            demoState.timerId = null;
        }
        if (resetSteps) {
            demoState.stepIndex = 0;
        }
    }

    function startDemoScheduler() {
        var ac = ensureContext();
        if (!ac || !demoState.preset) return;
        if (ac.state === 'suspended') {
            ac.resume().catch(function () {});
        }
        if (demoState.timerId) {
            clearInterval(demoState.timerId);
            demoState.timerId = null;
        }

        demoState.playing = true;
        demoState.nextNoteTime = ac.currentTime + 0.04;

        demoState.timerId = setInterval(function () {
            if (!demoState.playing || !ctx) return;
            if (ctx.state === 'suspended') return;

            if (demoState.nextNoteTime < ctx.currentTime - 0.15) {
                demoState.nextNoteTime = ctx.currentTime + 0.02;
            }
            var lookAhead = ctx.currentTime + 0.12;
            while (demoState.nextNoteTime < lookAhead) {
                if (demoState.maxSteps !== null && demoState.stepIndex >= demoState.maxSteps) {
                    stopDemoScheduler(false);
                    return;
                }
                playDemoStep(demoState.preset, demoState.stepIndex, demoState.nextNoteTime);
                demoState.nextNoteTime += demoState.preset.stepDur;
                demoState.stepIndex += 1;
            }
        }, 25);
    }

    /* ======================================================================
       Unified Audio State Sync (Real Audio + Demo Synth)
       ====================================================================== */

    function stopRealAudio(seekToStart) {
        pendingPlay = false;
        stopEndWatcher();
        if (audioEl) {
            audioEl.pause();
            if (seekToStart && loadedSrc && audioEl.readyState >= 1) {
                try {
                    audioEl.currentTime = activeStartSec;
                } catch (_err) {
                    // Ignore seek errors
                }
            }
        }
    }

    function syncAudioState(audioState) {
        if (!audioState || typeof audioState !== 'object') {
            lastAudioState = null;
            lastStatus = 'stopped';
            stopRealAudio(true);
            stopDemoScheduler(true);
            return;
        }

        lastAudioState = audioState;
        var prevVolume = currentVolume;
        applyMusicVolume(audioState.volume);
        var volumeChanged = Math.abs(currentVolume - prevVolume) > 0.0001;

        var cmdId = audioState.command_id !== undefined ? audioState.command_id : null;
        var clueId = audioState.clue_id !== undefined ? audioState.clue_id : null;
        var status = audioState.status || 'stopped';
        var seekSec = (audioState.seek_sec !== null && audioState.seek_sec !== undefined && Number.isFinite(Number(audioState.seek_sec)))
            ? Math.max(0, Number(audioState.seek_sec))
            : null;

        // Deduplicate on command_id while always applying live volume above
        if (
            cmdId !== null &&
            cmdId === lastCommandId &&
            status === lastStatus &&
            seekSec === lastSeekSec
        ) {
            return;
        }

        var prevCommandId = lastCommandId;
        var prevStatus = lastStatus;
        var prevClueId = lastClueId;
        var prevSeekSec = lastSeekSec;

        lastCommandId = cmdId;
        lastClueId = clueId;
        lastStatus = status;
        lastSeekSec = seekSec;

        var meta = audioState.audio || {};
        var resolvedSrc = resolveMediaSrc(meta.src);
        var isRealAudio = Boolean(resolvedSrc) && meta.type !== 'demo';
        var startSec = toNonNegNumber(meta.start_sec, 0);
        var endSec = (meta.end_sec !== null && meta.end_sec !== undefined && Number.isFinite(Number(meta.end_sec)))
            ? Math.max(startSec + 0.1, Number(meta.end_sec))
            : null;
        var seekChanged = seekSec !== null && seekSec !== prevSeekSec;
        var isNewClue = clueId !== prevClueId;
        var action = audioState.action || '';
        var isExplicitRestart = action === 'restart';
        var isExplicitSeek = action === 'seek';
        var isRestartWhilePlaying = isExplicitRestart || (
            !action &&
            cmdId !== null &&
            cmdId !== prevCommandId &&
            prevStatus === 'playing' &&
            status === 'playing' &&
            !isNewClue &&
            !volumeChanged
        );

        if (isRealAudio) {
            stopDemoScheduler(true);
            ensureAudioElement();
            if (ctx) {
                maybeAttachMediaElementSource(resolvedSrc);
            }

            var isNewTrack = resolvedSrc !== loadedSrc;
            activeStartSec = startSec;
            activeEndSec = endSec;

            if (isNewTrack) {
                loadedSrc = resolvedSrc;
                audioEl.pause();
                audioEl.crossOrigin = isSameOriginUrl(resolvedSrc) ? null : 'anonymous';
                audioEl.src = resolvedSrc;
                audioEl.load();
            }

            if (isNewTrack || isNewClue || status === 'stopped' || isExplicitRestart) {
                ignoreEndBoundary = false;
            }

            var targetSeek = seekSec !== null ? seekSec : startSec;
            if (isExplicitSeek) {
                ignoreEndBoundary = Boolean(activeEndSec !== null && targetSeek >= activeEndSec - 0.08);
            }

            if (status === 'playing') {
                var shouldSeek = isNewTrack || isNewClue || prevStatus === 'stopped' || seekChanged || isRestartWhilePlaying || isExplicitRestart || isExplicitSeek;
                if (!shouldSeek && audioEl.ended) {
                    shouldSeek = true;
                    targetSeek = startSec;
                } else if (!shouldSeek && audioEl.paused && activeEndSec !== null && audioEl.currentTime >= activeEndSec - 0.08) {
                    ignoreEndBoundary = true;
                }
                if (!shouldSeek && audioEl.currentTime < startSec) {
                    shouldSeek = true;
                    targetSeek = startSec;
                }

                if (shouldSeek) {
                    if (audioEl.readyState >= 1) {
                        try {
                            audioEl.currentTime = targetSeek;
                            pendingSeekSec = null;
                        } catch (_err) {
                            pendingSeekSec = targetSeek;
                        }
                    } else {
                        pendingSeekSec = targetSeek;
                    }
                }

                if (audioEl.readyState >= 1 && pendingSeekSec === null) {
                    attemptPlayAudioEl();
                } else {
                    pendingPlay = true;
                }
            } else if (status === 'paused') {
                pendingPlay = false;
                stopEndWatcher();
                audioEl.pause();
                if (seekChanged || isExplicitSeek) {
                    if (audioEl.readyState >= 1) {
                        try {
                            audioEl.currentTime = targetSeek;
                            pendingSeekSec = null;
                        } catch (_err) {
                            pendingSeekSec = targetSeek;
                        }
                    } else {
                        pendingSeekSec = targetSeek;
                    }
                }
            } else {
                // stopped
                stopRealAudio(true);
                pendingSeekSec = startSec;
            }
            return;
        }

        // Demo synth mode
        stopRealAudio(false);

        var pattern = Math.abs(Math.floor(Number(meta.demo_pattern !== undefined ? meta.demo_pattern : 0) || 0));
        var isNewPattern = !demoState.preset || demoState.pattern !== pattern || isNewClue;
        if (isNewPattern) {
            demoState.pattern = pattern;
            demoState.preset = createDemoPreset(pattern);
            demoState.stepIndex = 0;
        }

        if (endSec !== null && endSec > startSec && demoState.preset) {
            demoState.maxSteps = Math.max(4, Math.round((endSec - startSec) / demoState.preset.stepDur));
        } else {
            demoState.maxSteps = null;
        }

        if (status === 'playing') {
            if (isNewPattern || prevStatus === 'stopped' || seekChanged || isRestartWhilePlaying || isExplicitRestart || isExplicitSeek) {
                var offsetSec = seekSec !== null ? Math.max(0, seekSec - startSec) : 0;
                demoState.stepIndex = demoState.preset
                    ? Math.floor(offsetSec / demoState.preset.stepDur)
                    : 0;
            } else if (!isNewPattern && demoState.maxSteps !== null && demoState.stepIndex >= demoState.maxSteps && !isExplicitRestart) {
                demoState.maxSteps = null;
            }
            startDemoScheduler();
        } else if (status === 'paused') {
            stopDemoScheduler(false);
            if ((seekChanged || isExplicitSeek) && demoState.preset) {
                var pausedOffset = Math.max(0, seekSec - startSec);
                demoState.stepIndex = Math.floor(pausedOffset / demoState.preset.stepDur);
            }
        } else {
            stopDemoScheduler(true);
        }
    }

    /* ======================================================================
       Visualizer Levels (0.08 .. 1.0)
       ====================================================================== */

    function isMusicActive() {
        if (lastStatus !== 'playing') return false;
        if (demoState.playing) return true;
        if (audioEl && !audioEl.paused && !audioEl.ended) return true;
        return false;
    }

    function getVisualizerLevels(count) {
        var barCount = Math.max(1, Math.floor(count || 24));
        if (prevLevels.length !== barCount) {
            prevLevels = new Array(barCount);
            for (var k = 0; k < barCount; k++) {
                prevLevels[k] = 0.08;
            }
        }

        var playing = isMusicActive();
        var usedAnalyser = false;
        var targets = new Array(barCount);

        if (playing && analyser && freqData && ctx && ctx.state === 'running') {
            analyser.getByteFrequencyData(freqData);
            var sum = 0;
            for (var b = 0; b < freqData.length; b++) {
                sum += freqData[b];
            }

            if (sum > 8) {
                usedAnalyser = true;
                var usableBins = Math.max(barCount, Math.floor(freqData.length * 0.72));
                for (var i = 0; i < barCount; i++) {
                    var normIdx = i / (barCount - 1 || 1);
                    var binIdx = Math.min(usableBins - 1, Math.floor(Math.pow(normIdx, 1.15) * (usableBins - 1)));
                    var raw = freqData[binIdx] / 255;
                    // Boost treble slightly for balanced TV bar silhouette
                    var eqBoost = 0.85 + normIdx * 0.45;
                    targets[i] = clamp(0.08 + raw * eqBoost * 0.92, 0.08, 1.0);
                }
            }
        }

        if (!usedAnalyser) {
            if (playing) {
                var t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
                var bpm = demoState.preset ? demoState.preset.bpm : 120;
                var beatPhase = t * (bpm / 60) * Math.PI;
                synthPeakBeat *= 0.92;

                for (var j = 0; j < barCount; j++) {
                    var pos = j / (barCount - 1 || 1);
                    var centerWeight = 1 - Math.abs(pos - 0.5) * 0.55;
                    var waveA = Math.abs(Math.sin(beatPhase + j * 0.42));
                    var waveB = Math.abs(Math.cos(beatPhase * 0.5 - j * 0.27));
                    var energy = (waveA * 0.55 + waveB * 0.35 + synthPeakBeat * 0.25) * centerWeight;
                    targets[j] = clamp(0.12 + energy * 0.82 * clamp(currentVolume + 0.25, 0.3, 1), 0.08, 1.0);
                }
            } else {
                for (var m = 0; m < barCount; m++) {
                    targets[m] = 0.08;
                }
            }
        }

        // Smooth attack & decay
        for (var n = 0; n < barCount; n++) {
            var cur = prevLevels[n];
            var nxt = targets[n];
            var rate = nxt > cur ? 0.45 : 0.22;
            prevLevels[n] = clamp(cur + (nxt - cur) * rate, 0.08, 1.0);
        }

        return prevLevels.slice();
    }

    global.JeopartyAudio = {
        unlock: unlock,
        isUnlocked: isUnlocked,
        playSfx: playSfx,
        syncAudioState: syncAudioState,
        getVisualizerLevels: getVisualizerLevels
    };
})(window);
