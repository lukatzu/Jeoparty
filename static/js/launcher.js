/**
 * Jeoparty — Aloitusnäkymän kopiointitoiminto (/)
 */
(function () {
    'use strict';

    const copyBtn = document.getElementById('copyLanUrlBtn');
    const urlEl = document.getElementById('lanUrlText');
    const labelEl = document.getElementById('copyBtnLabel');
    const iconDefault = document.getElementById('copyIconDefault');
    const iconDone = document.getElementById('copyIconDone');
    const qrBoxEl = document.getElementById('launcherQrBox');
    const i18n = window.JeopartyI18n;
    const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);

    // Sync initial language from server state and bind FI/EN buttons
    if (i18n) {
        fetch('/api/state?view=public', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((st) => {
                if (st?.settings?.language) {
                    i18n.setLang(st.settings.language);
                }
            })
            .catch(() => {});

        document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const lang = btn.getAttribute('data-lang-btn');
                if (!lang) return;
                i18n.setLang(lang);
                fetch('/api/host/settings', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ language: lang })
                }).catch(() => {});
            });
        });
    }

    if (!copyBtn || !urlEl || !labelEl || !iconDefault || !iconDone) return;

    if (qrBoxEl && window.JeopartyQR && typeof window.JeopartyQR.toSvg === 'function') {
        const playUrl = urlEl.textContent.trim();
        try {
            qrBoxEl.innerHTML = window.JeopartyQR.toSvg(playUrl, {
                margin: 2,
                fg: '#0F172A',
                bg: '#F3F5F9',
                ariaLabel: `QR-koodi osoitteeseen ${playUrl}`
            });
        } catch (_) {
            qrBoxEl.classList.add('hidden');
        }
    }

    let resetTimer = null;

    function showCopied() {
        labelEl.textContent = t('launcher.copied');
        iconDefault.classList.add('hidden');
        iconDone.classList.remove('hidden');
        copyBtn.classList.add('btn--copied');
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
            labelEl.textContent = t('launcher.copy_btn');
            iconDefault.classList.remove('hidden');
            iconDone.classList.add('hidden');
            copyBtn.classList.remove('btn--copied');
        }, 2200);
    }

    copyBtn.addEventListener('click', async () => {
        const text = urlEl.textContent.trim();
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                showCopied();
                return;
            }
        } catch (_) {
            // Fallback below for non-HTTPS LAN URLs
        }
        const helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        try {
            document.execCommand('copy');
            showCopied();
        } finally {
            document.body.removeChild(helper);
        }
    });
})();
