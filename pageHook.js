// JumboMail Player - page hook (runs in the page's MAIN world at document_start)
//
// גיבוי למקרה ש-JumboMail ישנו שוב את ה-API: מעבירים ל-content script עותק של
// תשובות ה-JSON שהאתר עצמו מקבל מ-api.jumbomail.me, כדי שהתוסף יוכל לחלץ מהן את
// רשימת הקבצים גם אם ה-endpoint שהוא קורא אליו הפסיק לעבוד.
// לא משנה שום בקשה ולא שולח שום מידע החוצה - רק postMessage בתוך אותו דף.
(function () {
    'use strict';
    if (window.__jmpHookInstalled) return;
    window.__jmpHookInstalled = true;

    const isApi = (url) => {
        try {
            const u = new URL(url, location.href);
            return u.hostname === 'api.jumbomail.me' && /\/mails\//i.test(u.pathname);
        } catch (e) {
            return false;
        }
    };
    const forward = (url, text) => {
        if (!text || text.length > 5 * 1024 * 1024) return;
        let data;
        try { data = JSON.parse(text); } catch (e) { return; }
        window.postMessage({ __jmp: 'api', url: String(url), data }, location.origin);
    };

    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
        window.fetch = function (input, init) {
            const url = typeof input === 'string' ? input : (input && input.url) || '';
            const p = origFetch.apply(this, arguments);
            if (isApi(url)) {
                p.then((res) => {
                    const ct = res.headers.get('content-type') || '';
                    if (!/json/i.test(ct)) return;
                    res.clone().text().then((text) => forward(url, text)).catch(() => {});
                }).catch(() => {});
            }
            return p;
        };
    }

    const origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
        this.__jmpUrl = url;
        return origOpen.apply(this, arguments);
    };
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
        if (isApi(this.__jmpUrl)) {
            this.addEventListener('load', () => {
                try {
                    if (this.responseType === '' || this.responseType === 'text') forward(this.__jmpUrl, this.responseText);
                    else if (this.responseType === 'json') forward(this.__jmpUrl, JSON.stringify(this.response));
                } catch (e) { /* ignore */ }
            });
        }
        return origSend.apply(this, arguments);
    };
})();
