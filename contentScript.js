// JumboMail Player - ניגון רציף של קבצי אודיו ווידאו מגלריית JumboMail
(function () {
    'use strict';

    const API = 'https://api.jumbomail.me';
    const PER_PAGE = 100;

    // וודא שהדף הוא דף gallery של JumboMail
    const match = window.location.href.match(/gallery\/([A-Za-z0-9=]+)/);
    if (!match) return;
    const mailId = match[1];

    // ---------- שפה ----------
    // לפי שפת הממשק של כרום; עברית אם היא מוגדרת, אחרת אנגלית (ברירת מחדל)
    const STRINGS = {
        en: {
            playAll: 'Play all',
            playAllTitle: 'Play all media files (JumboMail Player)',
            loading: 'Loading…',
            play: 'Play',
            playNamed: 'Play: {0}',
            playlist: 'Playlist',
            close: 'Close (Esc)',
            resize: 'Smaller / larger',
            fullscreen: 'Full screen player (with playlist)',
            prev: 'Previous',
            prevTitle: 'Previous (Shift+←)',
            next: 'Next',
            nextTitle: 'Next (Shift+→)',
            speed: 'Playback speed',
            shuffle: 'Shuffle',
            autoplay: 'Autoplay',
            autoplayTitle: 'Go to the next file when this one ends',
            download: 'Download',
            downloadTitle: 'Download the current file',
            hint: 'Shortcuts: Space - play/pause · ←/→ - 10 seconds · Shift+←/→ - previous/next file · F - full screen · M - mute · Esc - close',
            search: 'Search files…',
            countFiltered: '{0} of {1} files',
            countAll: '{0} media files',
            loadError: 'Could not load this file. Try again or skip to the next one.',
            playError: 'The browser cannot play this file. You can download it with the "Download" button.',
            downloadError: 'Download failed, please try again.',
            filesError: 'Could not get the files. Please try again later.',
            noMedia: 'No audio or video files were found.',
            playThis: 'Play this file'
        },
        he: {
            playAll: 'נגן הכל',
            playAllTitle: 'ניגון כל קבצי המדיה (JumboMail Player)',
            loading: 'טוען…',
            play: 'ניגון',
            playNamed: 'ניגון: {0}',
            playlist: 'רשימת השמעה',
            close: 'סגירה (Esc)',
            resize: 'הקטנה / הגדלה',
            fullscreen: 'מסך מלא לנגן (כולל הרשימה)',
            prev: 'הקודם',
            prevTitle: 'הקודם (Shift+←)',
            next: 'הבא',
            nextTitle: 'הבא (Shift+→)',
            speed: 'מהירות ניגון',
            shuffle: 'ערבוב',
            autoplay: 'ניגון רציף',
            autoplayTitle: 'מעבר אוטומטי לקובץ הבא בסיום',
            download: 'הורדה',
            downloadTitle: 'הורדת הקובץ הנוכחי',
            hint: 'קיצורים: רווח - ניגון/השהיה · ←/→ - 10 שניות · Shift+←/→ - קובץ קודם/הבא · F - מסך מלא · M - השתקה · Esc - סגירה',
            search: 'חיפוש בקבצים…',
            countFiltered: '{0} מתוך {1} קבצים',
            countAll: '{0} קבצי מדיה',
            loadError: 'לא ניתן לטעון את הקובץ. נסה שוב או עבור לקובץ הבא.',
            playError: 'הדפדפן לא מצליח לנגן את הקובץ הזה. אפשר להוריד אותו בכפתור "הורדה".',
            downloadError: 'ההורדה נכשלה, נסה שוב.',
            filesError: 'אירעה שגיאה בעת קבלת הקבצים. אנא נסה שוב מאוחר יותר.',
            noMedia: 'לא נמצאו קבצי אודיו או וידאו.',
            playThis: 'נגן את הקובץ הזה'
        }
    };
    const detectLang = () => {
        let ui = '';
        try {
            if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage) ui = chrome.i18n.getUILanguage();
        } catch (e) { /* ignore */ }
        if (!ui) ui = navigator.language || 'en';
        const base = ui.toLowerCase().split(/[-_]/)[0];
        if (base === 'he' || base === 'iw') return 'he';
        return STRINGS[base] ? base : 'en';
    };
    const LANG = detectLang();
    const DIR = LANG === 'he' ? 'rtl' : 'ltr';
    const t = (key, ...args) => {
        const str = (STRINGS[LANG] && STRINGS[LANG][key]) || STRINGS.en[key] || key;
        return str.replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? args[i] : m));
    };

    // ---------- מצב ----------
    let playlist = [];          // [{id, name, type, ext, size, previewSrc}]
    let currentIndex = -1;
    let filesLoaded = false;
    let loadingFiles = null;
    let pictureInPicture = false;
    let isFullScreen = false;
    let mediaEl = null;
    let requestToken = 0;       // מונע מרוץ בין בקשות כשמדלגים מהר
    const urlCache = new Map(); // fileId -> {url, time}
    const URL_TTL = 30 * 60 * 1000;

    // ---------- אחסון ----------
    const store = {
        get(key, def) {
            try {
                const v = localStorage.getItem('jmp:' + key);
                return v === null ? def : JSON.parse(v);
            } catch (e) { return def; }
        },
        set(key, val) {
            try { localStorage.setItem('jmp:' + key, JSON.stringify(val)); } catch (e) { /* ignore */ }
        }
    };
    // תאימות לאחור לעוצמת השמע מהגרסה הקודמת
    const legacyVolume = parseFloat(localStorage.getItem('mediaVolume'));
    const settings = {
        volume: store.get('volume', isNaN(legacyVolume) ? 1 : legacyVolume),
        rate: store.get('rate', 1),
        autoplayNext: store.get('autoplayNext', true),
        shuffle: store.get('shuffle', false)
    };
    const saveSetting = (k, v) => { settings[k] = v; store.set(k, v); };
    const positionKey = (id) => 'pos:' + mailId + ':' + id;

    // ---------- עזרים ----------
    const el = (tag, props = {}, children = []) => {
        const node = document.createElement(tag);
        Object.entries(props).forEach(([k, v]) => {
            if (k === 'class') node.className = v;
            else if (k === 'text') node.textContent = v;
            else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
            else node.setAttribute(k, v);
        });
        children.forEach((c) => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
        return node;
    };
    const formatSize = (bytes) => {
        if (!bytes) return '';
        const units = ['B', 'KB', 'MB', 'GB'];
        let i = 0, n = bytes;
        while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
        return n.toFixed(i ? 1 : 0) + ' ' + units[i];
    };
    const stripExt = (name) => name.replace(/\.[^.]+$/, '');
    const ICONS = {
        play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
        next: '<svg viewBox="0 0 24 24"><path d="M6 18l8.5-6L6 6v12zm10-12v12h2V6h-2z"/></svg>',
        prev: '<svg viewBox="0 0 24 24"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>',
        close: '<svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
        download: '<svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg>',
        shuffle: '<svg viewBox="0 0 24 24"><path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>',
        list: '<svg viewBox="0 0 24 24"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z"/></svg>',
        video: '<svg viewBox="0 0 24 24"><path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/></svg>',
        resize: '<svg viewBox="0 0 24 24"><path d="M19 12h-2v3h-3v2h5v-5zM7 9h3V7H5v5h2V9zm14-6H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16.01H3V4.99h18v14.02z"/></svg>',
        fullscreen: '<svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>',
        audio: '<svg viewBox="0 0 24 24"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>'
    };
    const icon = (name) => {
        const span = el('span', { class: 'jmp-icon' });
        span.innerHTML = ICONS[name];
        return span;
    };

    // ---------- גיבוי: קבצים מתוך תשובות ה-API שהאתר עצמו קיבל (pageHook.js) ----------
    const MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|3gp|mp3|m4a|aac|wav|ogg|oga|opus|flac|wma)$/i;
    const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|wma)$/i;
    const harvested = new Map(); // id -> file
    const harvest = (data, depth = 0) => {
        if (!data || typeof data !== 'object' || depth > 8) return;
        if (Array.isArray(data)) { data.forEach((x) => harvest(x, depth + 1)); return; }
        const name = data.Name || data.name || data.fileName || data.FileName || data.title;
        const id = data.id ?? data.Id ?? data.fileId ?? data.FileId ?? data.encryptedFileId;
        if (typeof name === 'string' && MEDIA_EXT.test(name) && id !== undefined && id !== null && typeof id !== 'object') {
            if (!harvested.has(String(id))) {
                harvested.set(String(id), toFile(data, id));
            }
        }
        Object.entries(data).forEach(([k, v]) => {
            if (v && typeof v === 'object') {
                // מבנה של מפה {"<id>": {...}} כמו ב-ReactGetMailFiles
                if (!Array.isArray(v) && /^\d+$/.test(k) && (v.Name || v.name) && v.id === undefined && v.Id === undefined) harvest({ ...v, id: k }, depth + 1);
                else harvest(v, depth + 1);
            }
        });
    };
    window.addEventListener('message', (e) => {
        if (e.source !== window || !e.data || e.data.__jmp !== 'api') return;
        const before = harvested.size;
        try { harvest(e.data.data); } catch (err) { /* ignore */ }
        if (harvested.size > before && !filesLoaded) loadFiles();
    });

    // ---------- API ----------
    // JumboMail מחליפים API מדי פעם. מנסים כמה מקורות לפי הסדר, והראשון שמחזיר קבצים מנצח:
    //   1. ReactGetGalleryFiles (ה-API החדש, דצמבר 2026)  2. ReactGetMailFiles (הישן)
    //   3. מה שנאסף מתשובות ה-API שהאתר עצמו קיבל (pageHook.js)
    const postJson = async (fn, body) => {
        const response = await fetch(API + '/Mails/' + fn, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        if (!response.ok) throw new Error(fn + ' failed (' + response.status + ')');
        return response.json();
    };
    const toFile = (f, id) => {
        const name = f.Name || f.name || f.fileName || f.FileName || '';
        const ext = (f.Extention || f.extension || f.Extension || name.split('.').pop() || '').toLowerCase();
        let type = String(f.Type || f.type || '');
        if (/audio/i.test(type)) type = 'Audio';
        else if (/video/i.test(type)) type = 'Video';
        else if (AUDIO_EXT.test(name)) type = 'Audio';
        else if (MEDIA_EXT.test(name)) type = 'Video';
        return { id: String(id ?? f.id ?? f.Id ?? f.fileId), name, type, ext, size: f.Size ?? f.size, previewSrc: f.PreviewSrc || f.previewSrc || null };
    };
    const SOURCES = [
        {
            name: 'ReactGetGalleryFiles',
            page: async (page) => {
                const data = await postJson('ReactGetGalleryFiles', {
                    encryptedMailId: mailId, isCollection: false, folderId: null,
                    page, perPage: PER_PAGE, sortBy: 'name', sortAsc: true
                });
                if (!data || !Array.isArray(data.items)) throw new Error('unexpected response');
                return data.items.map((f) => toFile(f));
            }
        },
        {
            name: 'ReactGetMailFiles',
            page: async (page) => {
                const data = await postJson('ReactGetMailFiles', {
                    encryptedMailId: mailId, page, perPage: PER_PAGE, sortAsc: true, sortBy: 'Name',
                    folderId: null, password: null, search: '', contributorsFilter: [], foldersStructured: false
                });
                if (!data || typeof data.files !== 'object' || data.files === null) throw new Error('unexpected response');
                return Object.entries(data.files).map(([id, f]) => toFile(f, id));
            }
        }
    ];
    const fetchAllFrom = async (source) => {
        const all = [];
        for (let page = 1; page <= 50; page++) {
            const items = await source.page(page);
            all.push(...items);
            if (items.length < PER_PAGE) break;
        }
        return all;
    };

    const loadFiles = () => {
        if (filesLoaded) return Promise.resolve(true);
        if (loadingFiles) return loadingFiles;
        loadingFiles = (async () => {
            let all = null;
            for (const source of SOURCES) {
                try {
                    const files = await fetchAllFrom(source);
                    if (files.length) { all = files; break; }
                } catch (error) {
                    console.warn('JumboMail Player: ' + source.name + ': ' + (error.message || error));
                }
            }
            if (!all && harvested.size) all = [...harvested.values()];
            if (!all) return false;
            const seenIds = new Set();
            playlist = all
                .filter((f) => (f.type === 'Audio' || f.type === 'Video') && !seenIds.has(f.id) && seenIds.add(f.id))
                .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
            filesLoaded = true;
            return true;
        })().catch((error) => {
            console.error('JumboMail Player:', error);
            return false;
        }).finally(() => { loadingFiles = null; });
        return loadingFiles;
    };

    // הקישור של api.jumbomail.me/Mails/DownloadFile כבר לא מתנגן ישירות בנגן (MEDIA_ERR 4),
    // אבל הוא מפנה (redirect) לקישור CDN שכן מתנגן - לכן מבררים את הכתובת הסופית
    // שלב 1: דרך ה-service worker (לא כפוף ל-CORS; פותר "קובץ שנוגן פעם אחת לא מתנגן שוב")
    const resolveViaBackground = (url) => new Promise((resolve) => {
        try {
            if (!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id)) return resolve(null);
            chrome.runtime.sendMessage({ type: 'jmp:resolveMediaUrl', url }, (response) => {
                if (chrome.runtime.lastError || !response || !response.url) return resolve(null);
                resolve(response.url);
            });
        } catch (e) {
            resolve(null);
        }
    });

    const resolveMediaUrl = async (url) => {
        const viaBackground = await resolveViaBackground(url);
        if (viaBackground) return viaBackground;
        // שלב 2 (גיבוי): fetch רגיל מהדף - עובד רק כשה-CDN מחזיר כותרות CORS
        try {
            const controller = new AbortController();
            const response = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: controller.signal });
            const finalUrl = response.url;
            controller.abort();
            if (response.ok && finalUrl) return finalUrl;
        } catch (error) {
            console.warn('לא ניתן לברר את כתובת המדיה הסופית:', error);
        }
        return url;
    };

    const fetchDownloadLink = async (fileId) => {
        const response = await fetch(API + '/mails/ReactGetDownloadLink', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                folderPathId: null,
                encryptedMailId: mailId,
                fileList: fileId,
                downloadType: 'multi',
                password: null,
                isCollection: false,
                culture: 'en',
                isProxySuccess: true,
                uid: null
            })
        });
        if (!response.ok) throw new Error('Failed to fetch download link (' + response.status + ')');
        return (await response.text()).trim().replace(/^"|"$/g, '');
    };

    const getMediaUrl = async (file) => {
        const cached = urlCache.get(file.id);
        if (cached && Date.now() - cached.time < URL_TTL) return cached.url;
        let url = null;
        if (file.type === 'Audio' && file.previewSrc) {
            url = file.previewSrc;
        } else {
            url = await resolveMediaUrl(await fetchDownloadLink(file.id));
        }
        urlCache.set(file.id, { url, time: Date.now() });
        return url;
    };

    // ---------- עיצוב ----------
    const injectStyles = () => {
        if (document.getElementById('jmp-styles')) return;
        const style = el('style', { id: 'jmp-styles' });
        style.textContent = `
        .jmp-overlay {
            position: fixed; inset: 0; z-index: 2147483000;
            display: none; align-items: center; justify-content: center;
            background: rgba(8, 12, 20, .72); backdrop-filter: blur(6px);
            font-family: Rubik, Roboto, Arial, sans-serif;
            animation: jmp-fade .18s ease-out;
        }
        .jmp-overlay.jmp-open { display: flex; }
        /* האתר כופה direction על אלמנטים - קובעים במפורש לפי שפת הנגן */
        .jmp-overlay[dir="ltr"], .jmp-overlay[dir="ltr"] * { direction: ltr; }
        .jmp-overlay[dir="rtl"], .jmp-overlay[dir="rtl"] * { direction: rtl; }
        .jmp-item-name { unicode-bidi: plaintext; }
        .jmp-title { unicode-bidi: plaintext; text-align: start; }
        .jmp-overlay[dir] .jmp-item-size, .jmp-overlay[dir] .jmp-counter, .jmp-overlay[dir] video { direction: ltr; }
        @keyframes jmp-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes jmp-pop { from { transform: translateY(12px) scale(.98); opacity: 0; } to { transform: none; opacity: 1; } }
        .jmp-card {
            display: flex; width: min(1700px, 96vw); height: 94vh;
            transition: width .2s ease, height .2s ease;
            background: #151a24; color: #e8ecf3; border-radius: 16px; overflow: hidden;
            box-shadow: 0 24px 80px rgba(0,0,0,.55), 0 0 0 1px rgba(255,255,255,.06);
            animation: jmp-pop .22s ease-out;
        }
        .jmp-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
        .jmp-header {
            display: flex; align-items: center; gap: 10px; padding: 14px 18px;
            border-bottom: 1px solid rgba(255,255,255,.07);
        }
        .jmp-title { flex: 1; min-width: 0; font-size: 16px; font-weight: 600;
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .jmp-counter { font-size: 12px; color: #8a94a8; white-space: nowrap; }
        .jmp-stage {
            position: relative; background: #000; display: flex; align-items: center; justify-content: center;
            min-height: 0; flex: 1 1 auto; overflow: hidden;
        }
        .jmp-stage video { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
        /* מצב קומפקטי */
        .jmp-card.jmp-compact { width: min(1000px, 94vw); height: min(680px, 90vh); }
        /* מסך מלא לכל הנגן (כולל רשימת ההשמעה) */
        .jmp-card:fullscreen { width: 100vw; height: 100vh; border-radius: 0; }
        .jmp-card:fullscreen .jmp-hint { display: none; }
        .jmp-stage.jmp-audio { background: linear-gradient(135deg, #1d2a3f, #0f141d); flex-direction: column; padding: 28px 20px; }
        .jmp-stage audio { width: 100%; max-width: 560px; }
        .jmp-audio-art {
            width: 120px; height: 120px; border-radius: 50%; margin-bottom: 20px;
            background: radial-gradient(circle at 30% 30%, #2ec4d6, #0e7c8c);
            display: flex; align-items: center; justify-content: center;
            box-shadow: 0 10px 40px rgba(46,196,214,.35);
        }
        .jmp-audio-art .jmp-icon svg { width: 54px; height: 54px; fill: #fff; }
        .jmp-stage.jmp-playing .jmp-audio-art { animation: jmp-pulse 2.4s ease-in-out infinite; }
        @keyframes jmp-pulse { 50% { transform: scale(1.06); } }
        .jmp-loader {
            position: absolute; inset: 0; display: none; align-items: center; justify-content: center;
            background: rgba(0,0,0,.35);
        }
        .jmp-stage.jmp-loading .jmp-loader { display: flex; }
        .jmp-loader::after {
            content: ''; width: 44px; height: 44px; border-radius: 50%;
            border: 4px solid rgba(255,255,255,.15); border-top-color: #2ec4d6;
            animation: jmp-spin .8s linear infinite;
        }
        @keyframes jmp-spin { to { transform: rotate(360deg); } }
        .jmp-error { position: absolute; inset: auto 0 50% 0; transform: translateY(50%); margin: 0 auto; max-width: 420px; color: #ffb4b4; font-size: 14px; padding: 14px 18px; text-align: center; background: rgba(40,12,16,.85); border-radius: 12px; }
        .jmp-controls {
            display: flex; align-items: center; gap: 8px; padding: 12px 18px; flex-wrap: wrap;
            border-top: 1px solid rgba(255,255,255,.07);
        }
        .jmp-spacer { flex: 1; }
        .jmp-btn {
            display: inline-flex; align-items: center; justify-content: center; gap: 6px;
            height: 36px; min-width: 36px; padding: 0 12px; border-radius: 10px; border: 0;
            background: rgba(255,255,255,.07); color: #e8ecf3; font: inherit; font-size: 13px;
            cursor: pointer; transition: background .15s, color .15s, transform .1s;
        }
        .jmp-btn:hover:not(:disabled) { background: rgba(255,255,255,.14); }
        .jmp-btn:active:not(:disabled) { transform: scale(.96); }
        .jmp-btn:disabled { opacity: .35; cursor: default; }
        .jmp-btn.jmp-icon-only { padding: 0; width: 36px; }
        .jmp-btn.jmp-active { background: rgba(46,196,214,.2); color: #5ad8e8; }
        .jmp-btn.jmp-primary { background: #2ec4d6; color: #07262b; font-weight: 600; }
        .jmp-btn.jmp-primary:hover:not(:disabled) { background: #4fd3e2; }
        .jmp-icon { display: inline-flex; }
        .jmp-overlay[dir="rtl"] .jmp-controls .jmp-icon svg { transform: scaleX(-1); }
        .jmp-icon svg { width: 20px; height: 20px; fill: currentColor; }
        .jmp-select {
            height: 36px; border-radius: 10px; border: 0; padding: 0 8px;
            background: rgba(255,255,255,.07); color: #e8ecf3; font: inherit; font-size: 13px; cursor: pointer;
        }
        .jmp-select option { background: #151a24; }
        .jmp-toggle { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #b8c1d3; cursor: pointer; user-select: none; }
        .jmp-toggle input { accent-color: #2ec4d6; width: 15px; height: 15px; cursor: pointer; }
        .jmp-hint { font-size: 11px; color: #6c768a; padding: 0 18px 12px; }
        .jmp-side {
            width: 300px; flex: 0 0 300px; display: flex; flex-direction: column;
            background: #10141c; border-inline-start: 1px solid rgba(255,255,255,.07);
        }
        .jmp-card.jmp-no-list .jmp-side { display: none; }
        .jmp-side-head { padding: 14px 16px 10px; font-size: 13px; color: #8a94a8; display: flex; flex-direction: column; gap: 8px; }
        .jmp-search {
            height: 34px; border-radius: 9px; border: 1px solid rgba(255,255,255,.08); padding: 0 10px;
            background: rgba(255,255,255,.04); color: #e8ecf3; font: inherit; font-size: 13px; outline: none;
        }
        .jmp-search:focus { border-color: #2ec4d6; }
        .jmp-list { position: relative; overscroll-behavior: contain; list-style: none; margin: 0; padding: 0 8px 10px; overflow-y: auto; flex: 1; }
        .jmp-list::-webkit-scrollbar { width: 8px; }
        .jmp-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }
        .jmp-item {
            display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px;
            cursor: pointer; font-size: 13px; color: #c9d1e0; transition: background .12s;
        }
        .jmp-item:hover { background: rgba(255,255,255,.06); }
        .jmp-item.jmp-current { background: rgba(46,196,214,.16); color: #fff; }
        .jmp-item .jmp-icon svg { width: 18px; height: 18px; fill: #6c768a; }
        .jmp-item.jmp-current .jmp-icon svg { fill: #2ec4d6; }
        .jmp-item-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .jmp-item-size { font-size: 11px; color: #6c768a; white-space: nowrap; direction: ltr; unicode-bidi: isolate; }
        .jmp-counter { direction: ltr; unicode-bidi: isolate; }
        .jmp-item.jmp-seen .jmp-item-name { color: #8a94a8; }
        @media (max-width: 760px) {
            .jmp-card, .jmp-card.jmp-compact { flex-direction: column; width: 100vw; height: 100vh; border-radius: 0; }
            .jmp-stage { flex: 0 0 auto; aspect-ratio: 16 / 9; }
            .jmp-side { width: auto; flex: 0 0 auto; max-height: 34vh; border-inline-start: 0; border-top: 1px solid rgba(255,255,255,.07); }
            .jmp-hint { display: none; }
        }
        /* כפתור "נגן הכל" - עיצוב עצמאי, לא תלוי ב-CSS של האתר */
        .jmp-playall {
            display: inline-flex; align-items: center; justify-content: center; gap: 6px;
            height: 40px; padding: 0 18px; margin-inline-end: 8px; border: 0; border-radius: 999px;
            background: #2ec4d6; color: #07262b; font: 600 14px Rubik, Roboto, Arial, sans-serif;
            cursor: pointer; white-space: nowrap; flex: 0 0 auto; box-sizing: border-box;
            box-shadow: 0 2px 8px rgba(46,196,214,.35); transition: background .15s, transform .1s;
        }
        .jmp-playall:hover:not(:disabled) { background: #4fd3e2; }
        .jmp-playall:active:not(:disabled) { transform: scale(.97); }
        .jmp-playall:disabled { opacity: .7; cursor: progress; }
        .jmp-playall .jmp-icon svg { width: 18px; height: 18px; fill: currentColor; }
        .jmp-playall.jmp-fab {
            position: fixed; z-index: 2147482000; bottom: 24px; inset-inline-start: 24px; height: 48px; padding: 0 22px;
            box-shadow: 0 8px 28px rgba(0,0,0,.3);
        }
        .jmp-viewer-play {
            position: fixed; z-index: 2147482500; left: 50%; bottom: 12%; transform: translateX(-50%);
            display: inline-flex; align-items: center; gap: 8px; height: 52px; padding: 0 26px; border: 0; border-radius: 999px;
            background: #2ec4d6; color: #07262b; font: 600 16px Rubik, Roboto, Arial, sans-serif; cursor: pointer;
            box-shadow: 0 10px 34px rgba(0,0,0,.45);
        }
        .jmp-viewer-play:hover { background: #4fd3e2; }
        .jmp-viewer-play .jmp-icon svg { width: 22px; height: 22px; fill: currentColor; }
        /* כפתור ניגון על כל כרטיס קובץ בגלריה */
        .jmp-card-play {
            position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
            width: 56px; height: 56px; border-radius: 50%; border: 0; padding: 0; z-index: 5;
            display: flex; align-items: center; justify-content: center; cursor: pointer;
            background: rgba(21, 26, 36, .78); color: #fff;
            box-shadow: 0 6px 20px rgba(0,0,0,.35), 0 0 0 2px rgba(255,255,255,.85);
            transition: transform .15s ease, background .15s ease;
        }
        .jmp-card-play svg { width: 30px; height: 30px; fill: currentColor; margin-left: 3px; }
        .jmp-card-play:hover { background: #2ec4d6; transform: translate(-50%, -50%) scale(1.1); }
        .jmp-card-play.jmp-now { background: #2ec4d6; }
        .jmp-card-play.jmp-small { width: 40px; height: 40px; }
        .jmp-card-play.jmp-small svg { width: 22px; height: 22px; }
        `;
        document.head.appendChild(style);
    };

    // ---------- בניית הנגן ----------
    const ui = {};

    const buildModal = () => {
        if (ui.overlay) return;
        injectStyles();

        ui.title = el('div', { class: 'jmp-title' });
        ui.counter = el('div', { class: 'jmp-counter' });
        ui.listToggle = el('button', { class: 'jmp-btn jmp-icon-only', title: t('playlist') }, [icon('list')]);
        ui.close = el('button', { class: 'jmp-btn jmp-icon-only', title: t('close') }, [icon('close')]);
        ui.sizeToggle = el('button', { class: 'jmp-btn jmp-icon-only', title: t('resize') }, [icon('resize')]);
        ui.fullToggle = el('button', { class: 'jmp-btn jmp-icon-only', title: t('fullscreen') }, [icon('fullscreen')]);
        const header = el('div', { class: 'jmp-header' }, [ui.title, ui.counter, ui.listToggle, ui.sizeToggle, ui.fullToggle, ui.close]);

        ui.stage = el('div', { class: 'jmp-stage' });
        ui.loader = el('div', { class: 'jmp-loader' });

        ui.prev = el('button', { class: 'jmp-btn', title: t('prevTitle') }, [icon('prev'), t('prev')]);
        ui.next = el('button', { class: 'jmp-btn jmp-primary', title: t('nextTitle') }, [t('next'), icon('next')]);
        ui.rate = el('select', { class: 'jmp-select', title: t('speed') });
        [0.75, 1, 1.25, 1.5, 1.75, 2].forEach((r) => {
            const opt = el('option', { value: String(r), text: r + 'x' });
            if (r === settings.rate) opt.selected = true;
            ui.rate.appendChild(opt);
        });
        ui.shuffle = el('button', { class: 'jmp-btn jmp-icon-only' + (settings.shuffle ? ' jmp-active' : ''), title: t('shuffle') }, [icon('shuffle')]);
        ui.autoplay = el('input', { type: 'checkbox' });
        ui.autoplay.checked = settings.autoplayNext;
        const autoplayLabel = el('label', { class: 'jmp-toggle', title: t('autoplayTitle') }, [ui.autoplay, t('autoplay')]);
        ui.download = el('button', { class: 'jmp-btn', title: t('downloadTitle') }, [icon('download'), t('download')]);
        const controls = el('div', { class: 'jmp-controls' }, [
            ui.prev, ui.next, el('div', { class: 'jmp-spacer' }), autoplayLabel, ui.shuffle, ui.rate, ui.download
        ]);
        const hint = el('div', { class: 'jmp-hint', text: t('hint') });

        const main = el('div', { class: 'jmp-main' }, [header, ui.stage, controls, hint]);

        ui.search = el('input', { class: 'jmp-search', type: 'search', placeholder: t('search') });
        ui.listCount = el('div');
        ui.list = el('ul', { class: 'jmp-list' });
        const side = el('div', { class: 'jmp-side' }, [el('div', { class: 'jmp-side-head' }, [ui.listCount, ui.search]), ui.list]);

        ui.card = el('div', {
            class: 'jmp-card' + (store.get('hideList', false) ? ' jmp-no-list' : '') + (store.get('compact', false) ? ' jmp-compact' : '')
        }, [main, side]);
        ui.overlay = el('div', { class: 'jmp-overlay', id: 'jmpOverlay', dir: DIR, lang: LANG }, [ui.card]);
        document.body.appendChild(ui.overlay);

        // אירועים
        ui.overlay.addEventListener('click', (e) => { if (e.target === ui.overlay) closeModal(); });
        // חוסמים גלילה של הדף שמאחורי הנגן (חוץ מרשימת ההשמעה)
        const blockScroll = (e) => { if (!e.target.closest('.jmp-list')) e.preventDefault(); };
        ui.overlay.addEventListener('wheel', blockScroll, { passive: false });
        ui.overlay.addEventListener('touchmove', blockScroll, { passive: false });
        ui.close.addEventListener('click', closeModal);
        ui.prev.addEventListener('click', playPrev);
        ui.next.addEventListener('click', () => playNext(false));
        ui.listToggle.addEventListener('click', () => {
            const hidden = ui.card.classList.toggle('jmp-no-list');
            store.set('hideList', hidden);
        });
        ui.sizeToggle.addEventListener('click', () => {
            store.set('compact', ui.card.classList.toggle('jmp-compact'));
        });
        ui.fullToggle.addEventListener('click', () => {
            if (document.fullscreenElement) document.exitFullscreen();
            else ui.card.requestFullscreen().catch(() => { /* ignore */ });
        });
        ui.rate.addEventListener('change', () => {
            saveSetting('rate', parseFloat(ui.rate.value));
            if (mediaEl) mediaEl.playbackRate = settings.rate;
        });
        ui.shuffle.addEventListener('click', () => {
            saveSetting('shuffle', !settings.shuffle);
            ui.shuffle.classList.toggle('jmp-active', settings.shuffle);
            updateNav();
        });
        ui.autoplay.addEventListener('change', () => saveSetting('autoplayNext', ui.autoplay.checked));
        ui.download.addEventListener('click', downloadCurrent);
        ui.search.addEventListener('input', renderList);
        document.addEventListener('keydown', onKeyDown, true);
    };

    const renderList = () => {
        const q = (ui.search.value || '').trim().toLowerCase();
        ui.list.innerHTML = '';
        const seen = store.get('seen:' + mailId, []);
        let shown = 0;
        playlist.forEach((file, i) => {
            if (q && !file.name.toLowerCase().includes(q)) return;
            shown++;
            const li = el('li', {
                class: 'jmp-item' + (i === currentIndex ? ' jmp-current' : '') + (seen.includes(file.id) ? ' jmp-seen' : ''),
                title: file.name
            }, [
                icon(file.type === 'Video' ? 'video' : 'audio'),
                el('span', { class: 'jmp-item-name', text: stripExt(file.name) }),
                el('span', { class: 'jmp-item-size', text: formatSize(file.size) })
            ]);
            li.addEventListener('click', () => playIndex(i));
            ui.list.appendChild(li);
        });
        ui.listCount.textContent = q ? t('countFiltered', shown, playlist.length) : t('countAll', playlist.length);
        const current = ui.list.querySelector('.jmp-current');
        if (current) {
            // גלילה של הרשימה בלבד (scrollIntoView היה גולל גם את הדף שמאחור)
            const top = current.offsetTop, bottom = top + current.offsetHeight;
            if (top < ui.list.scrollTop) ui.list.scrollTop = top - 8;
            else if (bottom > ui.list.scrollTop + ui.list.clientHeight) ui.list.scrollTop = bottom - ui.list.clientHeight + 8;
        }
    };

    const markSeen = (id) => {
        const key = 'seen:' + mailId;
        const seen = store.get(key, []);
        if (!seen.includes(id)) { seen.push(id); store.set(key, seen.slice(-2000)); }
    };

    // ---------- ניווט ----------
    const nextIndex = () => {
        if (!playlist.length) return -1;
        if (settings.shuffle && playlist.length > 1) {
            let i;
            do { i = Math.floor(Math.random() * playlist.length); } while (i === currentIndex);
            return i;
        }
        return currentIndex + 1 < playlist.length ? currentIndex + 1 : -1;
    };
    const prevIndex = () => (currentIndex - 1 >= 0 ? currentIndex - 1 : -1);
    const hasNext = () => settings.shuffle ? playlist.length > 1 : currentIndex + 1 < playlist.length;
    const hasPrev = () => currentIndex > 0;

    function playNext(fromEnded) {
        if (fromEnded === true && !settings.autoplayNext) return;
        const i = nextIndex();
        if (i >= 0) playIndex(i);
    }
    function playPrev() {
        const i = prevIndex();
        if (i >= 0) playIndex(i);
    }

    const updateNav = () => {
        ui.next.disabled = !hasNext();
        ui.prev.disabled = !hasPrev();
        if ('mediaSession' in navigator) {
            navigator.mediaSession.setActionHandler('nexttrack', hasNext() ? () => playNext(false) : null);
            navigator.mediaSession.setActionHandler('previoustrack', hasPrev() ? playPrev : null);
        }
    };

    // ---------- ניגון ----------
    const savePosition = () => {
        if (!mediaEl || currentIndex < 0) return;
        const file = playlist[currentIndex];
        const t = mediaEl.currentTime, d = mediaEl.duration;
        if (!isFinite(d) || d < 60) return; // שומרים מיקום רק לקבצים ארוכים
        if (t > 5 && t < d - 10) store.set(positionKey(file.id), Math.floor(t));
        else store.set(positionKey(file.id), 0);
    };

    const stopMedia = () => {
        if (!mediaEl) return;
        savePosition();
        mediaEl.pause();
        mediaEl.removeAttribute('src');
        mediaEl.load();
        mediaEl = null;
    };

    async function playIndex(i) {
        const file = playlist[i];
        if (!file) return;
        buildModal();
        openModal();
        stopMedia();

        currentIndex = i;
        store.set('last:' + mailId, file.id);
        const token = ++requestToken;

        ui.title.textContent = stripExt(file.name);
        ui.title.title = file.name;
        ui.counter.textContent = `${i + 1} / ${playlist.length}`;
        ui.stage.innerHTML = '';
        ui.stage.className = 'jmp-stage jmp-loading' + (file.type === 'Audio' ? ' jmp-audio' : '');
        ui.stage.appendChild(ui.loader);
        updateNav();
        renderList();
        markNowPlayingCard();

        let src;
        try {
            src = await getMediaUrl(file);
        } catch (error) {
            console.error('שגיאה בקבלת קישור למדיה:', error);
        }
        if (token !== requestToken) return; // המשתמש כבר עבר לקובץ אחר
        if (!src) {
            ui.stage.classList.remove('jmp-loading');
            ui.stage.appendChild(el('div', { class: 'jmp-error', text: t('loadError') }));
            return;
        }
        mountMedia(file, src);
    }

    const mountMedia = (file, src) => {
        const isVideo = file.type === 'Video';
        const media = document.createElement(isVideo ? 'video' : 'audio');
        media.controls = true;
        media.autoplay = true;
        media.preload = 'auto';
        media.playsInline = true;
        media.title = file.name;
        media.volume = Math.min(1, Math.max(0, settings.volume));
        media.muted = store.get('muted', false);

        if (!isVideo) {
            const art = el('div', { class: 'jmp-audio-art' }, [icon('audio')]);
            ui.stage.appendChild(art);
        }
        ui.stage.appendChild(media);
        mediaEl = media;

        media.addEventListener('volumechange', () => {
            saveSetting('volume', media.volume);
            store.set('muted', media.muted);
        });
        media.addEventListener('loadedmetadata', () => {
            media.playbackRate = settings.rate;
            const pos = store.get(positionKey(file.id), 0);
            if (pos && isFinite(media.duration) && pos < media.duration - 10) media.currentTime = pos;
            if (isVideo && isFullScreen && media.requestFullscreen) {
                media.requestFullscreen().catch(() => { /* דורש מחווה של המשתמש */ });
            }
        });
        media.addEventListener('canplay', () => ui.stage.classList.remove('jmp-loading'), { once: true });
        media.addEventListener('waiting', () => ui.stage.classList.add('jmp-loading'));
        media.addEventListener('playing', () => {
            ui.stage.classList.remove('jmp-loading');
            ui.stage.classList.add('jmp-playing');
            ui.stage.querySelectorAll('.jmp-error').forEach((n) => n.remove());
            markSeen(file.id);
            if (pictureInPicture && isVideo && !document.pictureInPictureElement) {
                media.requestPictureInPicture().catch(() => { /* ignore */ });
            }
        });
        media.addEventListener('pause', () => { ui.stage.classList.remove('jmp-playing'); savePosition(); });
        media.addEventListener('enterpictureinpicture', () => { pictureInPicture = true; });
        media.addEventListener('leavepictureinpicture', () => { pictureInPicture = false; });
        media.addEventListener('ended', () => {
            store.set(positionKey(file.id), 0);
            playNext(true);
        });
        media.addEventListener('error', () => {
            // ייתכן שהקישור פג תוקף - ננסה פעם אחת עם קישור חדש
            if (!media.dataset.retried && urlCache.has(file.id)) {
                urlCache.delete(file.id);
                const token = ++requestToken;
                getMediaUrl(file).then((fresh) => {
                    if (token !== requestToken || mediaEl !== media) return;
                    media.dataset.retried = '1';
                    ui.stage.classList.add('jmp-loading');
                    media.src = fresh;
                }).catch(() => { /* ignore */ });
                return;
            }
            ui.stage.classList.remove('jmp-loading');
            ui.stage.appendChild(el('div', { class: 'jmp-error', text: t('playError') }));
        });

        media.src = src;

        if ('mediaSession' in navigator) {
            try {
                navigator.mediaSession.metadata = new MediaMetadata({ title: stripExt(file.name), artist: 'JumboMail' });
            } catch (e) { /* ignore */ }
        }
    };

    const downloadCurrent = async () => {
        const file = playlist[currentIndex];
        if (!file) return;
        try {
            const link = await fetchDownloadLink(file.id);
            const a = el('a', { href: link, download: file.name });
            document.body.appendChild(a);
            a.click();
            a.remove();
        } catch (error) {
            console.error('שגיאה בהורדה:', error);
            alert(t('downloadError'));
        }
    };

    // ---------- פתיחה / סגירה ----------
    let savedScroll = null;
    const openModal = () => {
        ui.overlay.classList.add('jmp-open');
        // הדף נגלל על ה-body; שינוי overflow מאפס את הגלילה, לכן רק שומרים מיקום
        if (!savedScroll) {
            savedScroll = [document.scrollingElement, document.body, ...document.querySelectorAll('div, main, section')]
                .filter((n) => n && n.scrollTop > 0 && !(ui.overlay && ui.overlay.contains(n)))
                .map((n) => [n, n.scrollTop]);
        }
    };

    function closeModal() {
        if (!ui.overlay) return;
        ++requestToken;
        stopMedia();
        ui.overlay.classList.remove('jmp-open');
        if (savedScroll) { savedScroll.forEach(([n, top]) => { if (n.scrollTop !== top) n.scrollTop = top; }); savedScroll = null; }
        if (document.fullscreenElement === ui.card) document.exitFullscreen().catch(() => {});
        markNowPlayingCard();
        if ('mediaSession' in navigator) {
            navigator.mediaSession.setActionHandler('nexttrack', null);
            navigator.mediaSession.setActionHandler('previoustrack', null);
        }
    }

    document.addEventListener('fullscreenchange', () => {
        if (document.fullscreenElement) isFullScreen = document.fullscreenElement === mediaEl;
        else if (mediaEl) isFullScreen = false;
    });

    function onKeyDown(e) {
        if (!ui.overlay || !ui.overlay.classList.contains('jmp-open')) return;
        const tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
            if (e.key === 'Escape') e.target.blur();
            return;
        }
        let handled = true;
        switch (e.key) {
            case 'Escape': closeModal(); break;
            case ' ':
            case 'k':
                if (mediaEl) mediaEl.paused ? mediaEl.play() : mediaEl.pause();
                break;
            case 'ArrowRight':
                if (e.shiftKey) playNext(false);
                else if (mediaEl) mediaEl.currentTime = Math.min(mediaEl.duration || 0, mediaEl.currentTime + 10);
                break;
            case 'ArrowLeft':
                if (e.shiftKey) playPrev();
                else if (mediaEl) mediaEl.currentTime = Math.max(0, mediaEl.currentTime - 10);
                break;
            case 'ArrowUp':
                if (mediaEl) mediaEl.volume = Math.min(1, mediaEl.volume + 0.1);
                break;
            case 'ArrowDown':
                if (mediaEl) mediaEl.volume = Math.max(0, mediaEl.volume - 0.1);
                break;
            case 'm': case 'M':
                if (mediaEl) mediaEl.muted = !mediaEl.muted;
                break;
            case 'f': case 'F':
                if (mediaEl && mediaEl.tagName === 'VIDEO') {
                    document.fullscreenElement ? document.exitFullscreen() : mediaEl.requestFullscreen();
                }
                break;
            case 'n': case 'N': playNext(false); break;
            case 'p': case 'P': playPrev(); break;
            default: handled = false;
        }
        if (handled) { e.preventDefault(); e.stopPropagation(); }
    }

    window.addEventListener('beforeunload', savePosition);

    // ---------- כפתור "נגן הכל" ----------
    let busy = false;
    const onPlayClick = async (btn) => {
        if (busy) return;
        busy = true;
        btn.disabled = true;
        const label = btn.querySelector('.jmp-label');
        const oldText = label ? label.textContent : '';
        if (label) label.textContent = t('loading');
        try {
            const ok = await loadFiles();
            if (!ok) { alert(t('filesError')); return; }
            if (!playlist.length) { alert(t('noMedia')); return; }
            // ממשיכים מהקובץ האחרון שנוגן במייל הזה
            const lastId = store.get('last:' + mailId, null);
            let start = currentIndex >= 0 ? currentIndex : playlist.findIndex((f) => f.id === lastId);
            if (start < 0) start = 0;
            playIndex(start);
        } finally {
            busy = false;
            btn.disabled = false;
            if (label) label.textContent = oldText;
        }
    };

    // ======================================================================
    // זיהוי אלמנטים בדף בלי להסתמך על שמות class.
    // JumboMail מחליפים את מבנה הדף מדי פעם (בדצמבר 2026 עברו ל-CSS Modules עם
    // שמות class אקראיים), לכן מזהים לפי מה שהמשתמש רואה: טקסט, תפקיד, ושמות קבצים.
    // ======================================================================

    const isOurs = (node) => !!(node && node.closest && node.closest('#jmpOverlay, .jmp-ui'));
    const isVisible = (node) => {
        if (!node || !node.getBoundingClientRect) return false;
        const r = node.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return false;
        const s = getComputedStyle(node);
        return s.visibility !== 'hidden' && s.display !== 'none' && parseFloat(s.opacity || '1') > 0.05;
    };
    const cleanName = (s) => (s || '').replace(/[‎‏‪-‮⁦-⁩]/g, '')
        .replace(/''|״|[“”]/g, '"').replace(/[׳‘’]/g, "'").replace(/\s+/g, ' ').trim();
    const nameIndex = () => {
        const map = new Map();
        playlist.forEach((f, i) => {
            const n = cleanName(f.name);
            if (!map.has(n)) map.set(n, i);
            const noExt = stripExt(n);
            if (noExt && !map.has(noExt)) map.set(noExt, i);
        });
        return map;
    };

    // חלון קופץ = אב עם position:fixed שמכסה את רוב המסך
    const isInOverlayLayer = (node) => {
        for (let n = node; n && n !== document.body; n = n.parentElement) {
            if (getComputedStyle(n).position !== 'fixed') continue;
            const r = n.getBoundingClientRect();
            if (r.width > window.innerWidth * 0.6 && r.height > window.innerHeight * 0.6) return 1;
        }
        return 0;
    };

    // --- מציאת כפתור ההורדה הראשי של המייל (לפי טקסט / aria / title) ---
    const DOWNLOAD_WORDS = /^(download( all)?|הורדה|הורד(ה)? הכל|הורד|télécharger|descargar|herunterladen|скачать)$/i;
    const findDownloadAnchor = () => {
        const names = nameIndex();
        const candidates = [...document.querySelectorAll('button, a, [role="button"]')].filter((b) => {
            if (isOurs(b) || !isVisible(b)) return false;
            const label = cleanName(b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || '');
            if (!DOWNLOAD_WORDS.test(label)) return false;
            // לא כפתור הורדה של קובץ בודד: אסור שבסביבה הקרובה יופיע שם של קובץ
            const box = b.parentElement && b.parentElement.parentElement;
            const text = cleanName(box ? box.innerText : '');
            for (const n of names.keys()) if (n.length > 3 && text.includes(n)) return false;
            return true;
        });
        // מעדיפים כפתור שלא נמצא בחלון קופץ (כמו הצפייה בקובץ של האתר), ואז את הגבוה ביותר
        candidates.sort((a, b) => (isInOverlayLayer(a) - isInOverlayLayer(b)) ||
            (a.getBoundingClientRect().top - b.getBoundingClientRect().top));
        return candidates[0] || null;
    };

    const makePlayAllButton = (floating) => {
        const btn = el('button', {
            id: 'jmPlayAllButton',
            type: 'button',
            class: 'jmp-ui jmp-playall' + (floating ? ' jmp-fab' : ''),
            title: t('playAllTitle'),
            dir: DIR
        }, [icon('play'), el('span', { class: 'jmp-label', text: t('playAll') })]);
        ['pointerdown', 'mousedown', 'mouseup', 'touchstart'].forEach((ev) => btn.addEventListener(ev, (e) => e.stopPropagation()));
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            onPlayClick(btn);
        });
        return btn;
    };

    const startedAt = Date.now();
    const addPlayButton = () => {
        injectStyles();
        const existing = document.getElementById('jmPlayAllButton');
        const anchor = findDownloadAnchor();
        if (anchor) {
            // יש סרגל פעולות - הכפתור צמוד לכפתור ההורדה
            if (existing && !existing.classList.contains('jmp-fab') && existing.nextElementSibling === anchor) return;
            if (existing) existing.remove();
            const btn = makePlayAllButton(false);
            const h = anchor.getBoundingClientRect().height;
            if (h >= 24 && h <= 64) btn.style.height = Math.round(h) + 'px';
            anchor.parentElement.insertBefore(btn, anchor);
            return;
        }
        if (existing) {
            if (existing.isConnected) return;
        }
        // לא נמצא סרגל פעולות (אחרי כמה שניות) - כפתור צף שתמיד עובד
        if (Date.now() - startedAt > 3500 && !document.getElementById('jmPlayAllButton')) {
            document.body.appendChild(makePlayAllButton(true));
        }
    };

    // --- כפתור ניגון על כל כרטיס קובץ: מוצאים את שם הקובץ בטקסט של הדף ---
    const playByIndex = async (i) => {
        const ok = await loadFiles();
        if (!ok) { alert(t('filesError')); return; }
        if (playlist[i]) playIndex(i);
    };

    const isInFixedLayer = (node) => {
        for (let n = node; n && n !== document.body; n = n.parentElement) {
            const pos = getComputedStyle(n).position;
            if (pos === 'fixed') return true;
        }
        return false;
    };

    // עולים מאלמנט הטקסט עד ה"כרטיס": האב הגדול ביותר שעדיין מכיל רק את הקובץ הזה
    const findCardFor = (textEl, names, ownName) => {
        const vw = window.innerWidth, vh = window.innerHeight;
        let card = null;
        for (let n = textEl; n && n !== document.body; n = n.parentElement) {
            const r = n.getBoundingClientRect();
            // לא עולים לקונטיינרים של הדף כולו (בתצוגת רשימה השורות רחבות, לכן הגבול העיקרי הוא גובה)
            if (r.height > Math.min(vh * 0.6, 520) || r.width >= vw * 0.99) break;
            const playAll = document.getElementById('jmPlayAllButton');
            if (playAll && n.contains(playAll)) break;
            const text = cleanName(n.innerText || '');
            let other = false;
            for (const nm of names.keys()) {
                if (nm !== ownName && stripExt(nm) !== stripExt(ownName) && nm.length > 3 && text.includes(nm)) { other = true; break; }
            }
            if (other) break;
            card = n;
        }
        if (!card) return null;
        const r = card.getBoundingClientRect();
        return r.width >= 90 && r.height >= 40 ? card : null;
    };

    const addCardButtons = () => {
        if (!filesLoaded || !playlist.length) return;
        injectStyles();
        const names = nameIndex();
        const seen = new Set();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
            acceptNode: (node) => {
                const p = node.parentElement;
                if (!p || isOurs(p) || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
                return names.has(cleanName(node.nodeValue)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
            }
        });
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const name = cleanName(node.nodeValue);
            const index = names.get(name);
            const textEl = node.parentElement;
            const marked = textEl.closest('[data-jmp-card]');
            if (marked && marked.dataset.jmpCard === String(index) && marked.querySelector(':scope > .jmp-card-play')) { seen.add(marked); continue; }
            if (!isVisible(textEl) || isInFixedLayer(textEl)) continue; // לא בתוך חלונות קופצים (כמו הצפייה של האתר)
            const card = findCardFor(textEl, names, name);
            if (!card || seen.has(card)) continue;
            seen.add(card);
            let btn = card.querySelector(':scope > .jmp-card-play');
            if (btn && btn.dataset.index === String(index)) continue;
            if (!btn) {
                btn = el('button', { type: 'button', class: 'jmp-ui jmp-card-play' }, [icon('play')]);
                ['pointerdown', 'mousedown', 'mouseup', 'touchstart'].forEach((ev) => btn.addEventListener(ev, (e) => e.stopPropagation()));
                btn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    playByIndex(Number(btn.dataset.index));
                });
                if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
                card.appendChild(btn);
            }
            // ממקמים במרכז אזור התמונה (מעל שורת השם)
            const cr = card.getBoundingClientRect(), tr = textEl.getBoundingClientRect();
            const wide = cr.width > cr.height * 2.2; // תצוגת רשימה: התמונה לצד השם
            btn.classList.toggle('jmp-small', wide || cr.height < 110);
            if (wide) {
                // מחפשים את התמונה הממוזערת: האלמנט הגדול ביותר בכרטיס שנמצא לצד השם
                let thumb = null, best = 0;
                card.querySelectorAll('*').forEach((c) => {
                    if (isOurs(c)) return;
                    const r = c.getBoundingClientRect();
                    if (r.width < 50 || r.height < 36) return;
                    if (r.right > tr.left + 2 && r.left < tr.right - 2) return; // חופף לשם
                    const area = r.width * r.height;
                    if (area > best && r.width < cr.width * 0.5) { best = area; thumb = r; }
                });
                if (thumb) {
                    btn.style.left = Math.round(thumb.left - cr.left + thumb.width / 2) + 'px';
                    btn.style.top = Math.round(thumb.top - cr.top + thumb.height / 2) + 'px';
                } else {
                    const gapStart = tr.left - cr.left, gapEnd = cr.right - tr.right;
                    const x = gapStart >= gapEnd ? gapStart / 2 : cr.width - gapEnd / 2;
                    btn.style.left = Math.round(Math.max(24, Math.min(cr.width - 24, x))) + 'px';
                    btn.style.top = Math.round(cr.height / 2) + 'px';
                }
            } else {
                const thumbBottom = tr.top > cr.top + 40 ? tr.top - cr.top : cr.height;
                btn.style.left = '50%';
                btn.style.top = Math.max(28, Math.round(thumbBottom / 2)) + 'px';
            }
            btn.dataset.index = String(index);
            card.dataset.jmpCard = String(index);
            btn.title = t('playNamed', playlist[index].name);
        }
        markNowPlayingCard();
    };

    const markNowPlayingCard = () => {
        const open = !!(ui.overlay && ui.overlay.classList.contains('jmp-open'));
        document.querySelectorAll('.jmp-card-play').forEach((b) =>
            b.classList.toggle('jmp-now', open && Number(b.dataset.index) === currentIndex));
        updateViewerButton();
    };

    // --- תצוגת הקובץ של האתר עצמו (/gallery/<mail>/<fileId>) - "אין תצוגה מקדימה" ---
    const viewerFileId = () => {
        const m = location.pathname.match(/gallery\/[A-Za-z0-9=]+\/([A-Za-z0-9_-]+)/);
        return m ? m[1] : null;
    };
    const updateViewerButton = () => {
        const id = viewerFileId();
        const i = id && filesLoaded ? playlist.findIndex((f) => String(f.id) === id) : -1;
        let btn = document.getElementById('jmpViewerPlay');
        const playerOpen = ui.overlay && ui.overlay.classList.contains('jmp-open');
        if (i < 0 || playerOpen) { if (btn) btn.remove(); return; }
        if (btn && btn.dataset.index === String(i)) return;
        if (!btn) {
            btn = el('button', { id: 'jmpViewerPlay', type: 'button', class: 'jmp-ui jmp-viewer-play', dir: DIR }, [icon('play'), el('span', { text: t('playThis') })]);
            ['pointerdown', 'mousedown', 'mouseup', 'touchstart'].forEach((ev) => btn.addEventListener(ev, (e) => e.stopPropagation()));
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                playByIndex(Number(btn.dataset.index));
            });
            document.body.appendChild(btn);
        }
        btn.dataset.index = String(i);
        btn.title = t('playNamed', playlist[i].name);
    };

    // טוענים את רשימת הקבצים ברקע כדי לדעת על אילו כרטיסים לשים כפתור ניגון
    loadFiles().then(() => { addCardButtons(); updateViewerButton(); });

    // האתר מרנדר מחדש ומחליף כתובות (SPA) - ממשיכים לעקוב ומחזירים את הכפתורים אם נעלמו
    let scheduled = false;
    const refresh = () => {
        if (scheduled) return;
        scheduled = true;
        setTimeout(() => {
            scheduled = false;
            try {
                addPlayButton();
                addCardButtons();
                updateViewerButton();
            } catch (e) {
                console.warn('JumboMail Player:', e);
            }
        }, 150);
    };
    refresh();
    new MutationObserver((mutations) => {
        // מתעלמים משינויים שהתוסף עצמו עשה
        if (mutations.every((m) => isOurs(m.target))) return;
        refresh();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener('popstate', refresh);
    window.addEventListener('resize', refresh);
    setInterval(refresh, 2000); // רשת ביטחון לשינויי כתובת ב-pushState
})();
