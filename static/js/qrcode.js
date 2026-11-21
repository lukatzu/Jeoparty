/**
 * Biisi-Jeopardy — Offline ISO/IEC 18004 QR Code SVG Generator
 * Zero external dependencies. Byte mode (UTF-8), Error Correction Level M (V1-V8).
 */
(function (global) {
    'use strict';

    // [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCoords]
    var VERSION_SPECS_M = [
        null,
        [26, 10, 1, 16, 0, 0, []],
        [44, 16, 1, 28, 0, 0, [6, 18]],
        [70, 26, 1, 44, 0, 0, [6, 22]],
        [100, 18, 2, 32, 0, 0, [6, 26]],
        [134, 24, 2, 43, 0, 0, [6, 30]],
        [172, 16, 4, 27, 0, 0, [6, 34]],
        [196, 18, 4, 31, 0, 0, [6, 22, 38]],
        [242, 22, 2, 38, 2, 39, [6, 24, 42]]
    ];

    // GF(256) primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
    var GF_EXP = new Array(512);
    var GF_LOG = new Array(256);
    (function initGalois() {
        var x = 1;
        for (var i = 0; i < 255; i++) {
            GF_EXP[i] = x;
            GF_LOG[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11D;
        }
        for (var j = 255; j < 512; j++) {
            GF_EXP[j] = GF_EXP[j - 255];
        }
        GF_LOG[0] = 0;
    })();

    function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function rsGeneratorPoly(ecCount) {
        var poly = [1];
        for (var i = 0; i < ecCount; i++) {
            var next = new Array(poly.length + 1).fill(0);
            var root = GF_EXP[i];
            for (var j = 0; j < poly.length; j++) {
                next[j] ^= poly[j];
                next[j + 1] ^= gfMul(poly[j], root);
            }
            poly = next;
        }
        return poly;
    }

    function rsEncode(data, ecCount) {
        var gen = rsGeneratorPoly(ecCount);
        var buf = new Array(data.length + ecCount).fill(0);
        for (var i = 0; i < data.length; i++) buf[i] = data[i];
        for (var k = 0; k < data.length; k++) {
            var coef = buf[k];
            if (coef !== 0) {
                for (var g = 0; g < gen.length; g++) {
                    buf[k + g] ^= gfMul(gen[g], coef);
                }
            }
        }
        return buf.slice(data.length);
    }

    function utf8Bytes(str) {
        if (typeof TextEncoder !== 'undefined') {
            return Array.from(new TextEncoder().encode(String(str || '')));
        }
        var out = [];
        var encoded = unescape(encodeURIComponent(String(str || '')));
        for (var i = 0; i < encoded.length; i++) {
            out.push(encoded.charCodeAt(i) & 0xFF);
        }
        return out;
    }

    function selectVersion(byteLen) {
        for (var v = 1; v < VERSION_SPECS_M.length; v++) {
            var spec = VERSION_SPECS_M[v];
            var totalDataCodewords = spec[2] * spec[3] + spec[4] * spec[5];
            // Byte mode overhead: 4-bit mode + 8-bit count (v <= 9) + 4-bit terminator = 2 bytes max before char data
            var capacityBits = totalDataCodewords * 8;
            var neededBits = 4 + 8 + byteLen * 8;
            if (neededBits <= capacityBits) {
                return v;
            }
        }
        return -1;
    }

    function buildCodewords(bytes, version) {
        var spec = VERSION_SPECS_M[version];
        var ecPerBlock = spec[1];
        var g1Blocks = spec[2];
        var g1Data = spec[3];
        var g2Blocks = spec[4];
        var g2Data = spec[5];
        var totalData = g1Blocks * g1Data + g2Blocks * g2Data;

        var bits = [];
        function pushBits(val, count) {
            for (var b = count - 1; b >= 0; b--) {
                bits.push((val >>> b) & 1);
            }
        }

        // Byte mode = 0100, char count = 8 bits for versions 1-9
        pushBits(0x4, 4);
        pushBits(bytes.length, 8);
        for (var i = 0; i < bytes.length; i++) {
            pushBits(bytes[i], 8);
        }

        // Terminator (up to 4 zeros)
        var maxBits = totalData * 8;
        var termLen = Math.min(4, maxBits - bits.length);
        pushBits(0, termLen);

        // Byte alignment
        while (bits.length % 8 !== 0) bits.push(0);

        // Data bytes
        var dataCodewords = [];
        for (var idx = 0; idx < bits.length; idx += 8) {
            var byteVal = 0;
            for (var bit = 0; bit < 8; bit++) {
                byteVal = (byteVal << 1) | bits[idx + bit];
            }
            dataCodewords.push(byteVal);
        }

        // Pad codewords alternating 0xEC and 0x11
        var padIndex = 0;
        while (dataCodewords.length < totalData) {
            dataCodewords.push(padIndex % 2 === 0 ? 0xEC : 0x11);
            padIndex++;
        }

        // Split into RS blocks
        var dataBlocks = [];
        var ecBlocks = [];
        var offset = 0;
        for (var b1 = 0; b1 < g1Blocks; b1++) {
            var blk1 = dataCodewords.slice(offset, offset + g1Data);
            offset += g1Data;
            dataBlocks.push(blk1);
            ecBlocks.push(rsEncode(blk1, ecPerBlock));
        }
        for (var b2 = 0; b2 < g2Blocks; b2++) {
            var blk2 = dataCodewords.slice(offset, offset + g2Data);
            offset += g2Data;
            dataBlocks.push(blk2);
            ecBlocks.push(rsEncode(blk2, ecPerBlock));
        }

        // Interleave data and EC codewords
        var finalBytes = [];
        var maxDataLen = Math.max(g1Data, g2Data);
        for (var d = 0; d < maxDataLen; d++) {
            for (var blkIdx = 0; blkIdx < dataBlocks.length; blkIdx++) {
                if (d < dataBlocks[blkIdx].length) {
                    finalBytes.push(dataBlocks[blkIdx][d]);
                }
            }
        }
        for (var e = 0; e < ecPerBlock; e++) {
            for (var ecIdx = 0; ecIdx < ecBlocks.length; ecIdx++) {
                finalBytes.push(ecBlocks[ecIdx][e]);
            }
        }

        return finalBytes;
    }

    function createMatrix(size) {
        var modules = new Array(size);
        var reserved = new Array(size);
        for (var r = 0; r < size; r++) {
            modules[r] = new Array(size).fill(false);
            reserved[r] = new Array(size).fill(false);
        }
        return { size: size, modules: modules, reserved: reserved };
    }

    function setFuncModule(m, r, c, dark) {
        if (r < 0 || c < 0 || r >= m.size || c >= m.size) return;
        m.modules[r][c] = Boolean(dark);
        m.reserved[r][c] = true;
    }

    function drawFinder(m, top, left) {
        for (var dr = -1; dr <= 7; dr++) {
            for (var dc = -1; dc <= 7; dc++) {
                var r = top + dr;
                var c = left + dc;
                if (r < 0 || c < 0 || r >= m.size || c >= m.size) continue;
                var dark = (
                    (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
                    (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
                    (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
                );
                setFuncModule(m, r, c, dark);
            }
        }
    }

    function drawAlignment(m, centerR, centerC) {
        for (var dr = -2; dr <= 2; dr++) {
            for (var dc = -2; dc <= 2; dc++) {
                var dist = Math.max(Math.abs(dr), Math.abs(dc));
                setFuncModule(m, centerR + dr, centerC + dc, dist !== 1);
            }
        }
    }

    function drawFunctionPatterns(m, version) {
        var n = m.size;
        drawFinder(m, 0, 0);
        drawFinder(m, 0, n - 7);
        drawFinder(m, n - 7, 0);

        // Timing patterns
        for (var i = 8; i < n - 8; i++) {
            var bit = i % 2 === 0;
            if (!m.reserved[6][i]) setFuncModule(m, 6, i, bit);
            if (!m.reserved[i][6]) setFuncModule(m, i, 6, bit);
        }

        // Alignment patterns
        var coords = VERSION_SPECS_M[version][6];
        for (var rIdx = 0; rIdx < coords.length; rIdx++) {
            for (var cIdx = 0; cIdx < coords.length; cIdx++) {
                var cr = coords[rIdx];
                var cc = coords[cIdx];
                if (m.reserved[cr][cc]) continue;
                drawAlignment(m, cr, cc);
            }
        }

        // Dark module & reserve format strips
        setFuncModule(m, n - 8, 8, true);
        for (var f = 0; f < 9; f++) {
            if (f !== 6) {
                m.reserved[8][f] = true;
                m.reserved[f][8] = true;
            }
        }
        for (var k = 0; k < 8; k++) {
            m.reserved[8][n - 1 - k] = true;
            if (k < 7) m.reserved[n - 1 - k][8] = true;
        }

        // Version info (version >= 7)
        if (version >= 7) {
            var vBits = version << 12;
            var rem = vBits;
            for (var s = 5; s >= 0; s--) {
                if ((rem >>> (s + 12)) & 1) {
                    rem ^= 0x1F25 << s;
                }
            }
            var encodedVer = vBits | (rem & 0xFFF);
            for (var idx = 0; idx < 18; idx++) {
                var darkBit = ((encodedVer >>> idx) & 1) === 1;
                var row = Math.floor(idx / 3);
                var col = n - 11 + (idx % 3);
                setFuncModule(m, row, col, darkBit);
                setFuncModule(m, col, row, darkBit);
            }
        }
    }

    function placeDataCodewords(m, codewords) {
        var n = m.size;
        var bitIdx = 0;
        var totalBits = codewords.length * 8;
        var dir = -1;

        for (var col = n - 1; col >= 1; col -= 2) {
            if (col === 6) col--;
            for (var step = 0; step < n; step++) {
                var r = dir === -1 ? (n - 1 - step) : step;
                for (var dx = 0; dx < 2; dx++) {
                    var c = col - dx;
                    if (!m.reserved[r][c]) {
                        var dark = false;
                        if (bitIdx < totalBits) {
                            var cw = codewords[bitIdx >>> 3];
                            dark = ((cw >>> (7 - (bitIdx & 7))) & 1) === 1;
                            bitIdx++;
                        }
                        m.modules[r][c] = dark;
                    }
                }
            }
            dir = -dir;
        }
    }

    function maskMatches(mask, r, c) {
        switch (mask) {
            case 0: return (r + c) % 2 === 0;
            case 1: return r % 2 === 0;
            case 2: return c % 3 === 0;
            case 3: return (r + c) % 3 === 0;
            case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
            case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
            case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
            case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
            default: return false;
        }
    }

    function applyFormatInfo(m, maskPattern) {
        // EC Level M = 00
        var data = (0x0 << 3) | (maskPattern & 0x7);
        var rem = data << 10;
        for (var s = 4; s >= 0; s--) {
            if ((rem >>> (s + 10)) & 1) {
                rem ^= 0x537 << s;
            }
        }
        var formatBits = ((data << 10) | (rem & 0x3FF)) ^ 0x5412;
        var n = m.size;

        for (var i = 0; i < 15; i++) {
            var bit = ((formatBits >>> i) & 1) === 1;
            // Vertical
            if (i < 6) {
                m.modules[i][8] = bit;
            } else if (i < 8) {
                m.modules[i + 1][8] = bit;
            } else {
                m.modules[n - 15 + i][8] = bit;
            }
            // Horizontal
            if (i < 8) {
                m.modules[8][n - 1 - i] = bit;
            } else if (i < 9) {
                m.modules[8][15 - i] = bit;
            } else {
                m.modules[8][14 - i] = bit;
            }
        }
    }

    function evaluatePenalty(modules) {
        var n = modules.length;
        var penalty = 0;

        // Rule 1: adjacent modules in row/col
        for (var r = 0; r < n; r++) {
            var runColor = modules[r][0];
            var runLen = 1;
            for (var c = 1; c < n; c++) {
                if (modules[r][c] === runColor) {
                    runLen++;
                } else {
                    if (runLen >= 5) penalty += 3 + (runLen - 5);
                    runColor = modules[r][c];
                    runLen = 1;
                }
            }
            if (runLen >= 5) penalty += 3 + (runLen - 5);
        }
        for (var c2 = 0; c2 < n; c2++) {
            var runColor2 = modules[0][c2];
            var runLen2 = 1;
            for (var r2 = 1; r2 < n; r2++) {
                if (modules[r2][c2] === runColor2) {
                    runLen2++;
                } else {
                    if (runLen2 >= 5) penalty += 3 + (runLen2 - 5);
                    runColor2 = modules[r2][c2];
                    runLen2 = 1;
                }
            }
            if (runLen2 >= 5) penalty += 3 + (runLen2 - 5);
        }

        // Rule 2: 2x2 blocks
        for (var r3 = 0; r3 < n - 1; r3++) {
            for (var c3 = 0; c3 < n - 1; c3++) {
                var val = modules[r3][c3];
                if (val === modules[r3][c3 + 1] && val === modules[r3 + 1][c3] && val === modules[r3 + 1][c3 + 1]) {
                    penalty += 3;
                }
            }
        }

        // Rule 3: finder-like 1:1:3:1:1 patterns
        for (var r4 = 0; r4 < n; r4++) {
            for (var c4 = 0; c4 <= n - 11; c4++) {
                var row = modules[r4];
                if (
                    (row[c4] && !row[c4 + 1] && row[c4 + 2] && row[c4 + 3] && row[c4 + 4] && !row[c4 + 5] && row[c4 + 6] && !row[c4 + 7] && !row[c4 + 8] && !row[c4 + 9] && !row[c4 + 10]) ||
                    (!row[c4] && !row[c4 + 1] && !row[c4 + 2] && !row[c4 + 3] && row[c4 + 4] && !row[c4 + 5] && row[c4 + 6] && row[c4 + 7] && row[c4 + 8] && !row[c4 + 9] && row[c4 + 10])
                ) {
                    penalty += 40;
                }
            }
        }
        for (var c5 = 0; c5 < n; c5++) {
            for (var r5 = 0; r5 <= n - 11; r5++) {
                if (
                    (modules[r5][c5] && !modules[r5 + 1][c5] && modules[r5 + 2][c5] && modules[r5 + 3][c5] && modules[r5 + 4][c5] && !modules[r5 + 5][c5] && modules[r5 + 6][c5] && !modules[r5 + 7][c5] && !modules[r5 + 8][c5] && !modules[r5 + 9][c5] && !modules[r5 + 10][c5]) ||
                    (!modules[r5][c5] && !modules[r5 + 1][c5] && !modules[r5 + 2][c5] && !modules[r5 + 3][c5] && modules[r5 + 4][c5] && !modules[r5 + 5][c5] && modules[r5 + 6][c5] && modules[r5 + 7][c5] && modules[r5 + 8][c5] && !modules[r5 + 9][c5] && modules[r5 + 10][c5])
                ) {
                    penalty += 40;
                }
            }
        }

        // Rule 4: dark ratio balance
        var darkCount = 0;
        for (var r6 = 0; r6 < n; r6++) {
            for (var c6 = 0; c6 < n; c6++) {
                if (modules[r6][c6]) darkCount++;
            }
        }
        var k = Math.floor(Math.abs(darkCount * 100 / (n * n) - 50) / 5);
        penalty += k * 10;

        return penalty;
    }

    function encodeMatrix(text) {
        var bytes = utf8Bytes(text);
        var version = selectVersion(bytes.length);
        if (version < 1) {
            throw new Error('QR code input too long');
        }
        var size = version * 4 + 17;
        var base = createMatrix(size);
        drawFunctionPatterns(base, version);
        var codewords = buildCodewords(bytes, version);
        placeDataCodewords(base, codewords);

        var bestMask = 0;
        var bestPenalty = Infinity;
        var bestModules = null;

        for (var mask = 0; mask < 8; mask++) {
            var clone = base.modules.map(function (row) { return row.slice(); });
            for (var r = 0; r < size; r++) {
                for (var c = 0; c < size; c++) {
                    if (!base.reserved[r][c] && maskMatches(mask, r, c)) {
                        clone[r][c] = !clone[r][c];
                    }
                }
            }
            var temp = { size: size, modules: clone, reserved: base.reserved };
            applyFormatInfo(temp, mask);
            var pen = evaluatePenalty(clone);
            if (pen < bestPenalty) {
                bestPenalty = pen;
                bestMask = mask;
                bestModules = clone;
            }
        }

        return { size: size, version: version, mask: bestMask, modules: bestModules };
    }

    function toSvg(text, options) {
        var opts = options || {};
        var quiet = typeof opts.margin === 'number' ? opts.margin : 2;
        var fg = opts.fg || '#0F172A';
        var bg = opts.bg || '#F3F5F9';
        var ariaLabel = opts.ariaLabel || ('QR-koodi: ' + String(text || ''));
        var qr = encodeMatrix(text);
        var totalSize = qr.size + quiet * 2;

        var pathParts = [];
        for (var r = 0; r < qr.size; r++) {
            for (var c = 0; c < qr.size; c++) {
                if (qr.modules[r][c]) {
                    pathParts.push('M' + (c + quiet) + ',' + (r + quiet) + 'h1v1h-1z');
                }
            }
        }

        var safeLabel = String(ariaLabel).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });

        return (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
            totalSize + ' ' + totalSize +
            '" shape-rendering="crispEdges" role="img" aria-label="' + safeLabel + '">' +
            '<rect width="100%" height="100%" fill="' + bg + '"/>' +
            '<path d="' + pathParts.join('') + '" fill="' + fg + '"/>' +
            '</svg>'
        );
    }

    global.BiisiQR = {
        encodeMatrix: encodeMatrix,
        toSvg: toSvg
    };
})(typeof window !== 'undefined' ? window : globalThis);
