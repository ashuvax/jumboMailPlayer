// JumboMail Player - service worker
//
// למה צריך את זה: קישור ההורדה של JumboMail (api.jumbomail.me/Mails/DownloadFile)
// לא מתנגן ישירות בנגן, ולכן צריך לברר לאיזה קישור CDN הוא מפנה.
// מ-content script זה דורש CORS, אבל CloudFront של JumboMail שומר במטמון תשובה
// בלי כותרות CORS אחרי שקובץ נוגן פעם אחת - ואז קובץ שכבר נוגן לא מצליח להתנגן שוב.
// בקשה מה-service worker (עם הרשאת host) לא כפופה ל-CORS, אז היא תמיד עובדת.

const isJumboMailUrl = (value) => {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && (url.hostname === 'api.jumbomail.me' || url.hostname === 'cdn-a1.jumbomail.me');
    } catch (e) {
        return false;
    }
};

const resolveMediaUrl = async (url) => {
    if (!isJumboMailUrl(url)) throw new Error('Not a JumboMail URL');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(url, {
            headers: { Range: 'bytes=0-0' },
            credentials: 'omit',
            cache: 'no-store',
            signal: controller.signal
        });
        const finalUrl = response.url;
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return finalUrl;
    } finally {
        clearTimeout(timer);
        controller.abort(); // לא צריך את גוף התשובה
    }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'jmp:resolveMediaUrl') return false;
    resolveMediaUrl(message.url)
        .then((url) => sendResponse({ url }))
        .catch((error) => sendResponse({ error: String(error && error.message || error) }));
    return true; // תשובה אסינכרונית
});
