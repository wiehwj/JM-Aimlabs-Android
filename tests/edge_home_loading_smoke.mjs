import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9341;
const profile = mkdtempSync(join(tmpdir(), 'jm-home-loading-'));
const index = resolve('android/app/src/main/assets/index.html');
const child = spawn(edge, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-gpu',
    'about:blank',
], { windowsHide: true, stdio: 'ignore' });

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function waitFor(fn, label, timeout = 6000) {
    const until = Date.now() + timeout;
    let last;
    while (Date.now() < until) {
        try {
            const value = await fn();
            if (value) return value;
        } catch (error) {
            last = error;
        }
        await sleep(25);
    }
    throw new Error(`${label}: ${last || 'timeout'}`);
}

class Cdp {
    constructor(url) {
        this.socket = new WebSocket(url);
        this.pending = new Map();
        this.nextId = 1;
        this.ready = new Promise((resolveReady, reject) => {
            this.socket.addEventListener('open', resolveReady, { once: true });
            this.socket.addEventListener('error', reject, { once: true });
        });
        this.socket.addEventListener('message', (event) => {
            const message = JSON.parse(event.data);
            if (!message.id) return;
            const pending = this.pending.get(message.id);
            if (!pending) return;
            this.pending.delete(message.id);
            if (message.error) pending.reject(new Error(message.error.message));
            else pending.resolve(message.result || {});
        });
    }

    async send(method, params = {}) {
        await this.ready;
        const id = this.nextId++;
        return new Promise((resolveCall, reject) => {
            this.pending.set(id, { resolve: resolveCall, reject });
            this.socket.send(JSON.stringify({ id, method, params }));
        });
    }

    async evaluate(expression) {
        const result = await this.send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true,
        });
        if (result.exceptionDetails) {
            throw new Error(result.exceptionDetails.text || 'browser evaluation failed');
        }
        return result.result ? result.result.value : undefined;
    }
}

const mockBridge = `
(() => {
    window.__nativeCalls = [];
    window.__homeCalls = [];
    window.__interestCalls = [];
    window.__tagCalls = [];
    window.__autoHomeEvents = null;
    window.Android = {
        call(raw) {
            const req = JSON.parse(raw);
            window.__nativeCalls.push(req);
            if (req.action === 'home') {
                window.__homeCalls.push(req);
                if (Array.isArray(window.__autoHomeEvents)) {
                    window.__autoHomeEvents.slice().forEach(function (ev) {
                        window.jmOnEvent(JSON.stringify(ev));
                    });
                }
            } else if (req.action === 'interest') {
                window.__interestCalls.push(req);
                setTimeout(function () {
                    window.jmOnEvent(JSON.stringify({
                        kind: 'interestChanged',
                        id: req.id,
                        state: req.state || ''
                    }));
                }, 0);
            } else if (req.action === 'interestTags') {
                window.__tagCalls.push(req);
                setTimeout(function () {
                    window.jmOnEvent(JSON.stringify({
                        kind: 'interestTags',
                        id: req.id,
                        tags: ['真实标签A', '真实标签B'],
                        seq: req.seq
                    }));
                }, 25);
            }
        }
    };
})();
`;

const makeItems = (prefix, count) => Array.from({ length: count }, (_, i) => ({
    id: prefix + (i + 1),
    title: '测试推荐 ' + (i + 1),
    authors: ['作者'],
    tags: ['测试'],
    coverUrl: '',
}));

const section = (key, title, order, count = 3, extra = {}) => ({
    key, title, order, count,
    section: {
        key,
        title,
        kind: null,
        category: null,
        items: makeItems(key, count),
        ...extra,
    },
});

const day = {
    key: 'day', title: '今日热门', order: 1,
    section: {
        key: 'day', title: '今日热门', kind: 'day', category: '0',
        items: makeItems('day', 3),
    },
};
const week = {
    key: 'week', title: '本周热门', order: 2,
    section: {
        key: 'week', title: '本周热门', kind: 'week', category: '0',
        items: makeItems('week', 3),
    },
};
const forYou = {
    key: 'for_you', title: '为你推荐', order: -1,
    section: {
        key: 'for_you', title: '为你推荐', kind: null, category: null,
        items: makeItems('foryou', 9), feed: true,
    },
};
const personal = {
    key: 'personal', title: '每日推荐', order: 0,
    section: {
        key: 'personal', title: '每日推荐', kind: null, category: null,
        items: makeItems('personal', 3).map((item) => ({ ...item, tags: [] })),
    },
};

const cachedSections = [forYou.section, personal.section, day.section, week.section];
const READY = {
    kind: 'ready', ok: true, version: 'mock', messages: [], postman: 'mock',
    downloadDir: '/mock',
    config: {
        bottom_tabs: ['home', 'download', 'library', 'settings'],
        quick_icons: ['download', 'library', 'ranking', 'all'],
        reader_mode: 'both', long_scroll: true,
    },
};
const homeScreenshotDir = process.env.JM_HOME_SCREENSHOT_DIR
    ? resolve(process.env.JM_HOME_SCREENSHOT_DIR) : '';
if (homeScreenshotDir) mkdirSync(homeScreenshotDir, { recursive: true });

let cdp;

async function openPage(width, height = 844, autoHomeEvents = null) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(
            "document.readyState === 'complete' && " +
            "typeof window.jmOnEvent === 'function' && !!window.Android"),
        'Android page load',
    );
    await cdp.evaluate(`window.__autoHomeEvents = ${JSON.stringify(autoHomeEvents)};`);
}

async function sendReady() {
    await emit(READY);
    await waitFor(
        () => cdp.evaluate('window.__homeCalls.length >= 1'),
        'home request',
    );
}

async function emit(event) {
    await cdp.evaluate(`window.jmOnEvent(${JSON.stringify(JSON.stringify(event))})`);
}

async function snapshot() {
    return cdp.evaluate(`(() => {
        var body = document.getElementById('home-body');
        var head = document.querySelector('#page-home .page-head');
        var title = head ? head.querySelector('.page-title') : null;
        var refresh = document.getElementById('btn-home-refresh');
        var quick = document.getElementById('home-quick');
        var loading = body ? body.querySelector('.home-loading') : null;
        var failure = body ? body.querySelector('.home-failure') : null;
        var sections = body ? Array.from(body.querySelectorAll('.home-section')) : [];
        var lcs = loading ? getComputedStyle(loading) : null;
        var rect = function (el) {
            if (!el) return null;
            var r = el.getBoundingClientRect();
            return {
                top: r.top, right: r.right, bottom: r.bottom, left: r.left,
                width: r.width, height: r.height,
            };
        };
        var refreshStyle = refresh ? getComputedStyle(refresh) : null;
        var refreshSvg = refresh ? refresh.querySelector('svg') : null;
        var refreshSvgStyle = refreshSvg ? getComputedStyle(refreshSvg) : null;
        var refreshInfo = refresh ? {
            tag: refresh.tagName,
            id: refresh.id,
            text: refresh.textContent.trim(),
            ariaLabel: refresh.getAttribute('aria-label'),
            title: refresh.getAttribute('title'),
            radius: refreshStyle.borderRadius,
            svgCount: refresh.querySelectorAll('svg').length,
            rect: rect(refresh),
            display: refreshStyle.display,
            backdrop: refreshStyle.backdropFilter,
            webkitBackdrop: refreshStyle.getPropertyValue('-webkit-backdrop-filter'),
            background: refreshStyle.backgroundColor,
            backgroundImage: refreshStyle.backgroundImage,
            borderColor: refreshStyle.borderColor,
            boxShadow: refreshStyle.boxShadow,
            opacity: refreshStyle.opacity,
            transform: refreshStyle.transform,
            svgFilter: refreshSvgStyle ? refreshSvgStyle.filter : null,
            svgBackdropFilter: refreshSvgStyle ? refreshSvgStyle.backdropFilter : null
        } : null;
        var homeText = document.getElementById('page-home').innerText;
        var bodyText = document.body.innerText;
        var quickButtons = quick ? Array.from(quick.children).map(function (el) {
            var cs = getComputedStyle(el);
            var icon = el.querySelector('svg');
            var iconStyle = icon ? getComputedStyle(icon) : null;
            return {
                key: el.dataset.key || '',
                text: el.textContent.trim(),
                ariaLabel: el.getAttribute('aria-label'),
                title: el.getAttribute('title'),
                radius: cs.borderRadius,
                svgCount: el.querySelectorAll('svg').length,
                rect: rect(el),
                backdrop: cs.backdropFilter,
                webkitBackdrop: cs.getPropertyValue('-webkit-backdrop-filter'),
                background: cs.backgroundColor,
                backgroundImage: cs.backgroundImage,
                borderColor: cs.borderColor,
                boxShadow: cs.boxShadow,
                opacity: cs.opacity,
                svgBackdropFilter: iconStyle ? iconStyle.backdropFilter : null,
                svgFilter: iconStyle ? iconStyle.filter : null,
            };
        }) : [];
        var firstSectionTitle = document.querySelector('#home-body .home-section .home-title');
        return {
            homeBodyHtml: body ? body.innerHTML : '',
            statusPresent: !!document.getElementById('home-status'),
            anyStatusPill: document.querySelectorAll('#page-home .status-pill').length,
            homeHasDailyUpdate: homeText.includes('每日更新'),
            homeHasUpdating: homeText.includes('更新中'),
            bodyHasDailyUpdate: bodyText.includes('每日更新'),
            bodyHasUpdating: bodyText.includes('更新中'),
            header: rect(head),
            headerScrollWidth: head ? head.scrollWidth : null,
            headerClientWidth: head ? head.clientWidth : null,
            headerPaddingRight: head ? getComputedStyle(head).paddingRight : null,
            title: rect(title),
            refresh: refreshInfo,
            buttons: refreshInfo ? [refreshInfo] : [],
            headerButtonCount: head ? head.querySelectorAll('button').length : 0,
            quickButtons: quickButtons,
            quickLabelCount: quick ? quick.querySelectorAll('.quick-label').length : 0,
            quick: rect(quick),
            homeBody: rect(body),
            firstSectionTitleLeft: firstSectionTitle
                ? rect(firstSectionTitle).left : null,
            loadingCount: body ? body.querySelectorAll('.home-loading').length : 0,
            loadingText: loading ? loading.textContent : '',
            loading: rect(loading),
            loadingStyle: lcs ? {
                backdrop: lcs.backdropFilter,
                webkitBackdrop: lcs.getPropertyValue('-webkit-backdrop-filter'),
                background: lcs.backgroundColor,
                borderTopWidth: lcs.borderTopWidth,
                boxShadow: lcs.boxShadow,
                position: lcs.position,
                opacity: lcs.opacity,
            } : null,
            failureCount: body ? body.querySelectorAll('.home-failure').length : 0,
            failureText: failure ? failure.textContent : '',
            sections: sections.map(function (el) {
                return {
                    key: el.dataset.homeKey || '',
                    order: Number(el.dataset.order),
                    rect: rect(el),
                };
            }),
            childOrder: body ? Array.from(body.children).map(function (el) {
                if (el.id === 'home-loading') return 'loading';
                if (el.classList.contains('home-failure')) return 'failure';
                if (el.classList.contains('home-section')) {
                    return el.dataset.homeKey || 'section';
                }
                return el.className || el.tagName;
            }) : [],
            scrollWidth: document.documentElement.scrollWidth,
            viewportWidth: innerWidth,
            viewportHeight: innerHeight,
        };
    })()`);
}

function assertNoHeaderStatus(snap) {
    assert.equal(snap.statusPresent, false, JSON.stringify(snap));
    assert.equal(snap.anyStatusPill, 0, JSON.stringify(snap));
    assert.equal(snap.homeHasDailyUpdate, false, JSON.stringify(snap));
    assert.equal(snap.homeHasUpdating, false, JSON.stringify(snap));
    assert.equal(snap.bodyHasDailyUpdate, false, JSON.stringify(snap));
    assert.equal(snap.bodyHasUpdating, false, JSON.stringify(snap));
}
function assertLoading(snap, text) {
    assert.equal(snap.loadingCount, 1, JSON.stringify(snap));
    if (text) assert.equal(snap.loadingText, text, JSON.stringify(snap));
    assert(snap.loading, JSON.stringify(snap));
    assert(snap.loadingStyle, JSON.stringify(snap));
    assert.equal(snap.loadingStyle.backdrop, 'none', JSON.stringify(snap));
    assert.equal(snap.loadingStyle.background, 'rgba(0, 0, 0, 0)', JSON.stringify(snap));
    assert.equal(snap.loadingStyle.borderTopWidth, '0px', JSON.stringify(snap));
    assert.equal(snap.loadingStyle.boxShadow, 'none', JSON.stringify(snap));
}
function assertNoLoading(snap) {
    assert.equal(snap.loadingCount, 0, JSON.stringify(snap));
}
function assertCircleButton(button, label, size) {
    assert.equal(button.text, '', JSON.stringify(button));
    assert.equal(button.ariaLabel, label, JSON.stringify(button));
    assert.equal(button.title, label, JSON.stringify(button));
    assert.equal(button.radius, '50%', JSON.stringify(button));
    assert.equal(button.svgCount, 1, JSON.stringify(button));
    assert(button.rect.width >= 44 && button.rect.height >= 44, JSON.stringify(button));
    assert(Math.abs(button.rect.width - button.rect.height) < 0.2,
        JSON.stringify(button));
    if (size) {
        assert(Math.abs(button.rect.width - size) < 0.6 &&
            Math.abs(button.rect.height - size) < 0.6, JSON.stringify(button));
    }
}
function assertQuickButtons(snap, labels) {
    assert.equal(snap.quickButtons.length, 5, JSON.stringify(snap));
    assert.equal(snap.quickLabelCount, 0, JSON.stringify(snap));
    snap.quickButtons.forEach((button, i) =>
        assertCircleButton(button, labels[i], 46));
    const widths = snap.quickButtons.map((button) => button.rect.width);
    assert(widths.every((width) => Math.abs(width - widths[0]) < 0.2),
        JSON.stringify(snap.quickButtons));
    const compactQuick = snap.viewportWidth <= 340;
    const expectedGap = compactQuick ? 9 : 14;
    const expectedQuickWidth = compactQuick ? 266 : 286;
    const gaps = snap.quickButtons.slice(1).map((button, i) =>
        button.rect.left - snap.quickButtons[i].rect.right);
    assert(gaps.every((gap) => Math.abs(gap - expectedGap) < 0.6 &&
        Math.abs(gap - gaps[0]) < 0.8),
        JSON.stringify({ gaps, quick: snap.quickButtons }));
    const first = snap.quickButtons[0].rect;
    const last = snap.quickButtons[4].rect;
    assert(Math.abs(first.left - snap.quick.left) < 1, JSON.stringify(snap));
    assert(Math.abs(last.right - snap.quick.right) < 1, JSON.stringify(snap));
    assert(Math.abs(snap.quick.width - expectedQuickWidth) < 0.8,
        JSON.stringify(snap.quick));
    assert(snap.quick.left - snap.homeBody.left >= 10 &&
        snap.homeBody.right - snap.quick.right >= 10,
        JSON.stringify({ quick: snap.quick, body: snap.homeBody }));
    assert(Math.abs(
        (snap.quick.left + snap.quick.right) / 2 -
        (snap.homeBody.left + snap.homeBody.right) / 2) < 1,
        JSON.stringify({ quick: snap.quick, body: snap.homeBody }));
    snap.quickButtons.forEach((button) => {
        assert(button.backdrop && button.backdrop.includes('blur(22px)') &&
            button.backdrop.includes('saturate'),
            JSON.stringify(button));
        assert.equal(button.opacity, '1', JSON.stringify(button));
        assert.equal(button.svgBackdropFilter, 'none', JSON.stringify(button));
        assert.equal(button.svgFilter, 'none', JSON.stringify(button));
        for (const key of ['backdrop', 'background', 'backgroundImage',
            'borderColor', 'boxShadow']) {
            assert.equal(button[key], snap.refresh[key],
                'circle material mismatch ' + key + ' ' + JSON.stringify(button));
        }
    });
    const tops = [];
    if (snap.loading) tops.push(snap.loading.top);
    (snap.sections || []).forEach((section) => tops.push(section.rect.top));
    if (tops.length) {
        const gap = Math.min(...tops) - snap.quick.bottom;
        assert(gap >= 24 && gap <= 28,
            JSON.stringify({ gap, quick: snap.quick, tops }));
    }
}
function assertCompactHeader(snap) {
    assert.equal(snap.headerButtonCount, 0, JSON.stringify(snap));
    assert(snap.refresh, JSON.stringify(snap));
    assertCircleButton(snap.refresh, '刷新', 46);
    const titleCenter = (snap.title.top + snap.title.bottom) / 2;
    assert(Math.abs(
        (snap.refresh.rect.top + snap.refresh.rect.bottom) / 2 -
        titleCenter) < 1.5,
        JSON.stringify({ title: snap.title, refresh: snap.refresh.rect }));
    assert(snap.header.height <= 72,
        JSON.stringify({ header: snap.header, buttons: snap.buttons }));
    const rightInset = snap.header.right - snap.refresh.rect.right;
    assert(rightInset >= 14 && rightInset <= 18,
        JSON.stringify({ header: snap.header, refresh: snap.refresh.rect, rightInset }));
}

async function testHomeCardPreferences() {
    await openPage(390, 844);
    await sendReady();
    for (const item of [forYou, personal, day, week]) {
        await emit({
            kind: 'homeSection', order: item.order, section: item.section,
        });
    }
    await emit({ kind: 'homeDone', date: '2026-12-28' });
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-card').length === 18"),
        'all home cards',
    );
    await cdp.evaluate('window.__interestCalls = [];');

    const structure = await cdp.evaluate(`(() => {
        const cards = Array.from(document.querySelectorAll('#home-body .home-card'));
        return {
            titles: Array.from(document.querySelectorAll(
                '#home-body .home-section .home-title')).map((x) => x.textContent),
            cardCount: cards.length,
            dismissCount: document.querySelectorAll('.feed-dislike').length,
            nestedButtons: cards.reduce(
                (count, card) => count + card.querySelectorAll('button').length, 0),
            allExposePreference: cards.every((card) =>
                card.getAttribute('role') === 'button' &&
                card.tabIndex === 0 &&
                card.getAttribute('aria-haspopup') === 'dialog' &&
                card.getAttribute('aria-controls') === 'home-interest-sheet' &&
                (card.getAttribute('aria-label') || '').includes('长按可调整推荐偏好')),
        };
    })()`);
    assert.equal(structure.cardCount, 18, JSON.stringify(structure));
    assert.equal(structure.dismissCount, 0, JSON.stringify(structure));
    assert.equal(structure.nestedButtons, 0, JSON.stringify(structure));
    assert.equal(structure.allExposePreference, true, JSON.stringify(structure));
    assert(structure.titles.includes('为您推荐'), JSON.stringify(structure));
    assert(!structure.titles.includes('为你推荐'), JSON.stringify(structure));

    const target = await cdp.evaluate(`(() => {
        const card = document.querySelector(
            '#home-body .home-section[data-home-key="for_you"] .home-card');
        const rect = card.getBoundingClientRect();
        return {
            id: card.dataset.aid,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
        };
    })()`);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: target.x, y: target.y }],
    });
    await sleep(540);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('home-interest-sheet')" +
            ".classList.contains('is-open')"),
        'long press preference sheet',
    );
    const opened = await cdp.evaluate(`(() => {
        const like = document.getElementById('btn-home-interest-like');
        const dislike = document.getElementById('btn-home-interest-dislike');
        const close = document.getElementById('btn-home-interest-close');
        return {
            sheetHidden: document.getElementById('home-interest-sheet')
                .classList.contains('hidden'),
            text: document.getElementById('home-interest-sheet').innerText,
            targetId: document.getElementById('home-interest-work-id').textContent,
            activeId: document.activeElement && document.activeElement.id,
            likeHeight: like.getBoundingClientRect().height,
            dislikeHeight: dislike.getBoundingClientRect().height,
            closeSize: close.getBoundingClientRect().width,
            likePressed: like.getAttribute('aria-pressed'),
            dislikePressed: dislike.getAttribute('aria-pressed'),
        };
    })()`);
    assert.equal(opened.sheetHidden, false, JSON.stringify(opened));
    assert.equal(opened.targetId, 'JMforyou1', JSON.stringify(opened));
    assert(opened.text.includes('调整推荐偏好'), JSON.stringify(opened));
    assert(opened.text.includes('感兴趣'), JSON.stringify(opened));
    assert(opened.text.includes('不感兴趣'), JSON.stringify(opened));
    assert.equal(opened.activeId, 'btn-home-interest-close', JSON.stringify(opened));
    assert(opened.likeHeight >= 64 && opened.dislikeHeight >= 64,
        JSON.stringify(opened));
    assert(opened.closeSize >= 43.5, JSON.stringify(opened));
    assert.equal(opened.likePressed, 'false', JSON.stringify(opened));
    assert.equal(opened.dislikePressed, 'false', JSON.stringify(opened));

    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
    });
    await sleep(80);
    const afterRelease = await cdp.evaluate(`({
        sheetOpen: document.getElementById('home-interest-sheet')
            .classList.contains('is-open'),
        homeVisible: !document.getElementById('page-home').classList.contains('hidden'),
        detailHidden: document.getElementById('page-detail').classList.contains('hidden')
    })`);
    assert.equal(afterRelease.sheetOpen, true, JSON.stringify(afterRelease));
    assert.equal(afterRelease.homeVisible, true, JSON.stringify(afterRelease));
    assert.equal(afterRelease.detailHidden, true, JSON.stringify(afterRelease));
    if (homeScreenshotDir) {
        await sleep(380);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(homeScreenshotDir, 'android-home-preference-sheet.png'),
            Buffer.from(shot.data, 'base64'));
    }

    await cdp.evaluate(
        "document.getElementById('btn-home-interest-like').click()");
    await waitFor(
        () => cdp.evaluate(`
            window.__interestCalls.some((x) =>
                x.id === 'foryou1' && x.state === 'like') &&
            document.getElementById('home-interest-sheet').classList.contains('hidden')
        `),
        'home card interest like',
    );
    const liked = await cdp.evaluate(`({
        cardPresent: !!document.querySelector(
            '#home-body .home-card[data-aid="foryou1"]'),
        cardLiked: document.querySelector(
            '#home-body .home-card[data-aid="foryou1"]')
            ?.classList.contains('is-liked') || false
    })`);
    assert.equal(liked.cardPresent, true, JSON.stringify(liked));
    assert.equal(liked.cardLiked, true, JSON.stringify(liked));

    await cdp.evaluate(`(() => {
        const card = document.querySelector(
            '#home-body .home-section[data-home-key="personal"] .home-card');
        card.focus();
        card.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'ContextMenu', bubbles: true, cancelable: true
        }));
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('home-interest-sheet')" +
            ".classList.contains('is-open')"),
        'keyboard preference sheet',
    );
    const keyboardTarget = await cdp.evaluate(
        "document.getElementById('home-interest-work-id').textContent");
    assert.equal(keyboardTarget, 'JMpersonal1');
    await cdp.evaluate(
        "document.getElementById('btn-home-interest-dislike').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('home-interest-dislike-step')" +
            ".classList.contains('hidden')"),
        'home dislike feedback step',
    );
    await waitFor(
        () => cdp.evaluate(`
            window.__tagCalls.some((x) => x.id === 'personal1') &&
            Array.from(document.querySelectorAll(
                '#home-interest-tags .home-interest-pick'))
                .some((x) => x.textContent === '真实标签A')
        `),
        'full album tags for dislike feedback',
    );
    const feedback = await cdp.evaluate(`({
        title: document.getElementById('home-interest-sheet-title').textContent,
        mainHidden: document.getElementById('home-interest-main-step')
            .classList.contains('hidden'),
        reasons: Array.from(document.querySelectorAll(
            '#home-interest-reasons .home-interest-pick')).map((x) => x.textContent),
        tags: Array.from(document.querySelectorAll(
            '#home-interest-tags .home-interest-pick')).map((x) => x.textContent),
        calls: window.__interestCalls.filter((x) => x.id === 'personal1').length
    })`);
    assert.equal(feedback.title, '为什么不感兴趣？', JSON.stringify(feedback));
    assert.equal(feedback.mainHidden, true, JSON.stringify(feedback));
    assert(feedback.reasons.includes('画风不喜欢'), JSON.stringify(feedback));
    assert(feedback.reasons.includes('只是不想看'), JSON.stringify(feedback));
    assert(feedback.tags.includes('真实标签A'), JSON.stringify(feedback));
    assert(feedback.tags.includes('真实标签B'), JSON.stringify(feedback));
    assert.equal(feedback.calls, 0, JSON.stringify(feedback));

    await cdp.evaluate(
        "document.getElementById('btn-home-interest-dislike-back').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('home-interest-main-step')" +
            ".classList.contains('hidden')"),
        'home dislike feedback back');
    await cdp.evaluate(
        "document.getElementById('btn-home-interest-dislike').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('home-interest-dislike-step')" +
            ".classList.contains('hidden')"),
        'home dislike feedback reopened');
    await cdp.evaluate(`(() => {
        document.querySelector('#home-interest-reasons .home-interest-pick')
            .click();
        document.querySelector('#home-interest-tags .home-interest-pick').click();
    })()`);
    if (homeScreenshotDir) {
        await cdp.evaluate(
            "document.getElementById('toast').classList.remove('show')");
        await sleep(420);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(homeScreenshotDir, 'android-home-dislike-feedback.png'),
            Buffer.from(shot.data, 'base64'));
    }
    await cdp.evaluate(
        "document.getElementById('btn-home-interest-dislike-confirm').click()");
    await waitFor(
        () => cdp.evaluate(`
            window.__interestCalls.some((x) =>
                x.id === 'personal1' && x.state === 'dislike' &&
                Array.isArray(x.reasons) &&
                x.reasons.includes('画风不喜欢') &&
                Array.isArray(x.avoidTags) &&
                x.avoidTags.includes('真实标签A')) &&
            !document.querySelector(
                '#home-body .home-card[data-aid="personal1"]')
        `),
        'home card interest dislike',
    );
}

async function testInitialAndStreaming() {
    await openPage(390, 844);
    const boot = await snapshot();
    assertNoHeaderStatus(boot);
    assertLoading(boot, '正在加载每日推荐…');
    assert.deepEqual(boot.childOrder, ['loading'], JSON.stringify(boot));
    await sendReady();
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-loading').length === 1"),
        'initial home loading',
    );
    const initial = await snapshot();
    assertNoHeaderStatus(initial);
    assertLoading(initial, '正在加载每日推荐…');
    assert.equal(initial.sections.length, 0, JSON.stringify(initial));
    assert.deepEqual(initial.childOrder, ['loading'], JSON.stringify(initial));
    assertCompactHeader(initial);
    assertQuickButtons(initial,
        ['本子之神', '下载', '书架', '排行', '全部']);
    assert(initial.quick && initial.loading, JSON.stringify(initial));
    assert(initial.quick.bottom <= initial.loading.top + 0.5, JSON.stringify(initial));
    const menuAnimation = await cdp.evaluate(
        "getComputedStyle(document.querySelector('.home-loading'), '::before').animationName");
    assert.equal(menuAnimation, 'jm-home-loading-pulse', JSON.stringify({ menuAnimation }));
    await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    const reducedAnimation = await cdp.evaluate(
        "getComputedStyle(document.querySelector('.home-loading'), '::before').animationName");
    assert.equal(reducedAnimation, 'none', JSON.stringify({ reducedAnimation }));
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });

    await emit({ kind: 'homeSection', order: day.order, section: day.section });
    await emit({ kind: 'homeSection', order: week.order, section: week.section });
    await sleep(30);
    const ranking = await snapshot();
    assertNoHeaderStatus(ranking);
    assertLoading(ranking, '正在加载每日推荐…');
    assert.deepEqual(ranking.childOrder, ['loading', 'day', 'week'],
        JSON.stringify(ranking));
    assert.equal(ranking.sections.length, 2, JSON.stringify(ranking));
    assert(ranking.quick.bottom <= ranking.loading.top + 0.5, JSON.stringify(ranking));
    assert(ranking.loading.bottom <= ranking.sections[0].rect.top + 0.5,
        JSON.stringify(ranking));

    await emit({ kind: 'homeSection', order: forYou.order, section: forYou.section });
    await sleep(30);
    const forYouLoading = await snapshot();
    assertNoHeaderStatus(forYouLoading);
    assertLoading(forYouLoading, '正在加载每日推荐…');
    assert.deepEqual(forYouLoading.childOrder,
        ['for_you', 'loading', 'day', 'week'], JSON.stringify(forYouLoading));
    assert.equal(forYouLoading.sections.length, 3, JSON.stringify(forYouLoading));

    await emit({ kind: 'homeSection', order: personal.order, section: personal.section });
    await sleep(30);
    const complete = await snapshot();
    assertNoHeaderStatus(complete);
    assertNoLoading(complete);
    assert.deepEqual(complete.childOrder,
        ['for_you', 'personal', 'day', 'week'], JSON.stringify(complete));
    assert.equal(complete.sections[0].key, 'for_you', JSON.stringify(complete));
    assert.equal(complete.sections[1].key, 'personal', JSON.stringify(complete));

    await emit({ kind: 'homeDone', date: '2026-12-23' });
    await sleep(260);
    const done = await snapshot();
    assertNoHeaderStatus(done);
    assertNoLoading(done);
    assert.equal(done.failureCount, 0, JSON.stringify(done));
    assert.deepEqual(done.childOrder, complete.childOrder, JSON.stringify(done));
    assert.equal(done.sections.length, 4, JSON.stringify(done));
    if (homeScreenshotDir) {
        await sleep(160);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(homeScreenshotDir, 'android-home.png'),
            Buffer.from(shot.data, 'base64'));
        // Keep the glass header visible while scrolled for the header-glass shot.
        await cdp.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
        await cdp.evaluate(`(() => {
            const scroll = document.querySelector('#page-home .page-scroll');
            scroll.scrollTop = Math.min(260, scroll.scrollHeight - scroll.clientHeight);
        })()`);
        await sleep(180);
        const scrolled = await cdp.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(homeScreenshotDir, 'android-header-glass-home.png'),
            Buffer.from(scrolled.data, 'base64'));
        await cdp.evaluate(`(() => {
            document.querySelector('#page-home .page-scroll').scrollTop = 0;
        })()`);
        await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    }
}

async function testInstantCache() {
    await openPage(390, 844, null);
    await cdp.evaluate(`(() => {
        window.__homeLoadingAdds = 0;
        var body = document.getElementById('home-body');
        var observer = new MutationObserver(function (records) {
            records.forEach(function (record) {
                record.addedNodes.forEach(function (node) {
                    if (node.nodeType !== 1) return;
                    if (node.classList.contains('home-loading') ||
                        node.querySelector('.home-loading')) {
                        window.__homeLoadingAdds += 1;
                    }
                });
            });
        });
        observer.observe(body, { childList: true, subtree: true });
        window.__homeCacheObserver = observer;
    })()`);
    await cdp.evaluate(
        `window.__autoHomeEvents = ${JSON.stringify([{
            kind: 'home', sections: cachedSections, cached: true, stale: false,
            date: '2026-12-23',
        }])};`);
    await sendReady();
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-section').length === 4"),
        'instant cached home content',
    );
    await sleep(330);
    const snap = await snapshot();
    const adds = await cdp.evaluate('window.__homeLoadingAdds');
    assert.equal(adds, 0, JSON.stringify({ adds, snap }));
    assertNoHeaderStatus(snap);
    assertNoLoading(snap);
    assert.equal(snap.failureCount, 0, JSON.stringify(snap));
    assert.deepEqual(snap.childOrder, ['for_you', 'personal', 'day', 'week'],
        JSON.stringify(snap));
}

async function testManualRefresh() {
    await openPage(390, 844, [{
        kind: 'home', sections: cachedSections, cached: true, stale: false,
        date: '2026-12-23',
    }]);
    await sendReady();
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-section').length === 4"),
        'cached content before refresh',
    );
    await cdp.evaluate('window.__autoHomeEvents = null;');
    const beforeCalls = await cdp.evaluate('window.__homeCalls.length');
    await cdp.evaluate(`(() => {
        var button = document.getElementById('btn-home-refresh');
        button.click();
        button.click();
    })()`);
    await waitFor(
        () => cdp.evaluate(`window.__homeCalls.length > ${beforeCalls}`),
        'refresh request',
    );
    await sleep(40);
    const refreshCalls = await cdp.evaluate(
        `window.__homeCalls.filter(function (req) { return req.refresh; }).length`);
    const refreshed = await snapshot();
    assert.equal(refreshCalls, 1, JSON.stringify({ refreshCalls, refreshed }));
    assertNoHeaderStatus(refreshed);
    assertLoading(refreshed, '正在刷新每日推荐…');
    assert.equal(refreshed.sections.length, 0, JSON.stringify(refreshed));

    await emit({ kind: 'homeSection', order: day.order, section: day.section });
    await sleep(30);
    const ranking = await snapshot();
    assertNoHeaderStatus(ranking);
    assertLoading(ranking, '正在刷新每日推荐…');
    assert.deepEqual(ranking.childOrder, ['loading', 'day'], JSON.stringify(ranking));

    await emit({ kind: 'homeSection', order: forYou.order, section: forYou.section });
    await sleep(30);
    const afterForYou = await snapshot();
    assertNoHeaderStatus(afterForYou);
    assertLoading(afterForYou, '正在刷新每日推荐…');
    assert.deepEqual(afterForYou.childOrder, ['for_you', 'loading', 'day'],
        JSON.stringify(afterForYou));

    await emit({ kind: 'homeSection', order: personal.order, section: personal.section });
    await sleep(30);
    const complete = await snapshot();
    assertNoHeaderStatus(complete);
    assertNoLoading(complete);
    assert.deepEqual(complete.childOrder, ['for_you', 'personal', 'day'],
        JSON.stringify(complete));
    await emit({ kind: 'homeDone', date: '2026-12-23' });
    await sleep(250);
    const done = await snapshot();
    assertNoHeaderStatus(done);
    assertNoLoading(done);
}

async function testFailure() {
    await openPage(390, 844);
    await sendReady();
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-loading').length === 1"),
        'loading before failure',
    );
    await emit({ kind: 'homeSection', order: day.order, section: day.section });
    await sleep(30);
    await emit({ kind: 'error', message: '首页加载失败：mock' });
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-failure').length === 1"),
        'home failure state',
    );
    const failed = await snapshot();
    assertNoHeaderStatus(failed);
    assertNoLoading(failed);
    assert.equal(failed.failureCount, 1, JSON.stringify(failed));
    assert(failed.failureText.includes('首页加载失败'), JSON.stringify(failed));
    assert(failed.failureText.includes('点右上角刷新重试'), JSON.stringify(failed));
    assert.deepEqual(failed.childOrder, ['failure', 'day'], JSON.stringify(failed));

    await cdp.evaluate("document.getElementById('btn-home-refresh').click()");
    await sleep(30);
    const retry = await snapshot();
    assertNoHeaderStatus(retry);
    assertLoading(retry, '正在刷新每日推荐…');
    assert.equal(retry.failureCount, 0, JSON.stringify(retry));
    assert.equal(retry.sections.length, 0, JSON.stringify(retry));
}

async function testResponsiveHeaderAndLoading() {
    for (const width of [320, 360, 390, 412, 406]) {
        await openPage(width, 844);
        await sendReady();
        await waitFor(
            () => cdp.evaluate(
                "document.querySelectorAll('#home-body .home-loading').length === 1"),
            `loading at ${width}px`,
        );
        await emit({ kind: 'homeSection', order: day.order, section: day.section });
        await sleep(30);
        const snap = await snapshot();
        assertNoHeaderStatus(snap);
        assertLoading(snap, '正在加载每日推荐…');
        assert.equal(snap.scrollWidth <= snap.viewportWidth + 0.5, true,
            JSON.stringify({ width, scrollWidth: snap.scrollWidth, viewport: snap.viewportWidth }));
        assertQuickButtons(snap,
            ['本子之神', '下载', '书架', '排行', '全部']);
        assertCompactHeader(snap);
        if (snap.firstSectionTitleLeft !== null) {
            assert(Math.abs(snap.firstSectionTitleLeft - snap.homeBody.left) < 1,
                JSON.stringify({
                    width, titleLeft: snap.firstSectionTitleLeft,
                    body: snap.homeBody,
                }));
        }
        assert(snap.quick.bottom <= snap.loading.top + 0.5, JSON.stringify({
            width, quick: snap.quick, loading: snap.loading,
        }));
        assert(snap.loading.bottom <= snap.sections[0].rect.top + 0.5,
            JSON.stringify({ width, loading: snap.loading, first: snap.sections[0] }));
    }
}

async function testDynamicQuickIconsAreIconOnly() {
    await openPage(390, 844);
    await emit({
        ...READY,
        config: {
            ...READY.config,
            quick_icons: ['search', 'history', 'favorites', 'profile'],
        },
    });
    await waitFor(
        () => cdp.evaluate(
            "window.__homeCalls.length >= 1 && " +
            "document.querySelectorAll('#home-quick .quick-tile').length === 5 && " +
            "document.getElementById('btn-home-oracle') !== null && " +
            "document.getElementById('quick-tile-search') !== null"),
        'dynamic quick icon config');
    const snap = await snapshot();
    assertQuickButtons(snap,
        ['本子之神', '搜索', '观看记录', '收藏', '全部']);
    assert.deepEqual(
        snap.quickButtons.map((button) => button.key),
        ['oracle', 'search', 'history', 'favorites', 'all']);
    assert.equal(snap.quickLabelCount, 0, JSON.stringify(snap));
    await cdp.evaluate("document.getElementById('btn-home-oracle').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-oracle').classList.contains('hidden')"),
        'oracle quick action');
    await cdp.evaluate("window.JMNavBridge.switchTab('home')");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-home').classList.contains('hidden')"),
        'oracle quick action returns home');
}

async function testStickyRefreshOnScroll() {
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
        (() => {
            const nativeRaf = window.requestAnimationFrame.bind(window);
            window.__jmRafRequests = [];
            window.requestAnimationFrame = function (callback) {
                window.__jmRafRequests.push(performance.now());
                return nativeRaf(callback);
            };
        })();
    ` });
    await openPage(390, 844, [
        { kind: 'home', sections: cachedSections, date: '2026-12-23' },
        { kind: 'homeDone', date: '2026-12-23' },
    ]);
    await sendReady();
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-section').length === 4 && " +
            "!document.querySelector('#home-body .home-loading')"),
        'sticky refresh test home content');
    await sleep(500);

    const readRefresh = () => cdp.evaluate(`(() => {
        const button = document.getElementById('btn-home-refresh');
        const style = getComputedStyle(button);
        const matrix = new DOMMatrixReadOnly(style.transform);
        const rect = button.getBoundingClientRect();
        const scroll = document.querySelector('#page-home .page-scroll');
        const header = document.querySelector('#page-home .page-head');
        const headerRect = header.getBoundingClientRect();
        const headerMatrix = new DOMMatrixReadOnly(getComputedStyle(header).transform);
        const state = document.getElementById('page-home')._jmChromeState || null;
        const svgStyle = getComputedStyle(button.querySelector('svg'));
        return {
            scrollTop: scroll.scrollTop,
            maxScroll: scroll.scrollHeight - scroll.clientHeight,
            y: matrix.m42,
            top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left,
            cssTop: parseFloat(style.top),
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            backdrop: style.backdropFilter,
            webkitBackdrop: style.getPropertyValue('-webkit-backdrop-filter'),
            background: style.backgroundColor,
            borderColor: style.borderColor,
            opacity: style.opacity,
            inlineTransform: button.style.transform,
            inlineY: new DOMMatrixReadOnly(
                button.style.transform || 'none').m42,
            svgFilter: svgStyle.filter,
            svgBackdrop: svgStyle.backdropFilter,
            headerY: headerMatrix.m42,
            headerTop: headerRect.top,
            headerHeight: headerRect.height,
            headerCenter: headerRect.top + headerRect.height / 2,
            buttonCenter: rect.top + rect.height / 2,
            topDistance: state && state.metrics ? state.metrics.topDistance : null,
            lastTop: state ? state.lastTop : null,
            progress: state ? state.progress : null,
            targetProgress: state ? state.targetProgress : null
        };
    })()`);
    const glass = (sample) => ({
        backdrop: sample.backdrop,
        webkitBackdrop: sample.webkitBackdrop,
        background: sample.background,
        borderColor: sample.borderColor,
        opacity: sample.opacity
    });
    const assertNear = (actual, expected, tolerance, label) =>
        assert(Math.abs(actual - expected) <= tolerance,
            `${label}: ${actual} != ${expected} ± ${tolerance}`);
    const assertInViewport = (sample) => {
        assert(sample.top >= -0.2 && sample.bottom <= sample.viewportHeight + 0.2,
            JSON.stringify(sample));
        assert(sample.left >= -0.2 && sample.right <= sample.viewportWidth + 0.2,
            JSON.stringify(sample));
    };
    const assertGlass = (sample, baseline) => {
        const now = glass(sample);
        assert(now.backdrop && now.backdrop !== 'none' && now.backdrop.includes('blur'),
            JSON.stringify(now));
        assert.equal(sample.svgFilter, 'none', JSON.stringify(sample));
        assert.equal(sample.svgBackdrop, 'none', JSON.stringify(sample));
        assert.equal(sample.opacity, '1', JSON.stringify(sample));
        assert.deepEqual(now, baseline);
        assertInViewport(sample);
        if (sample.right > sample.left) {
            assertNear((sample.left + sample.right) / 2,
                sample.viewportWidth - 55, 0.5,
                'refresh center x stays fixed during press/rebound');
        }
    };

    await cdp.evaluate(`window.__jmRafRequests = [];`);
    const initial = await readRefresh();
    assert.equal(initial.scrollTop, 0);
    assert(initial.y > 2, JSON.stringify(initial));
    assert(initial.maxScroll > initial.y + 300, JSON.stringify(initial));
    assertNear(initial.top, initial.cssTop + initial.y, 0.4, 'initial top');
    assertNear(initial.right, initial.viewportWidth - 32, 0.8, 'initial right inset');
    const glassBaseline = glass(initial);
    assertGlass(initial, glassBaseline);
    const restY = initial.y;

    const atTop = await snapshot();
    assertCompactHeader(atTop);
    assertQuickButtons(atTop,
        ['本子之神', '下载', '书架', '排行', '全部']);

    const setScroll = async (value, label) => {
        const wanted = Number(value);
        await cdp.evaluate(`(() => {
            const scroll = document.querySelector('#page-home .page-scroll');
            scroll.scrollTop = ${wanted};
        })()`);
        await waitFor(async () => {
            const sample = await readRefresh();
            const expectedY = Math.max(0, restY + sample.headerY);
            return Math.abs(sample.scrollTop - wanted) < 0.6 &&
                Math.abs(sample.lastTop - wanted) < 0.6 &&
                Math.abs(sample.progress - sample.targetProgress) < 0.002 &&
                Math.abs(sample.y - expectedY) < 0.35;
        }, label + ' refresh transform');
        return readRefresh();
    };

    const midTarget = Math.max(1, Math.floor(restY * 0.5));
    await cdp.evaluate(`(() => {
        document.querySelector('#page-home .page-scroll').scrollTop = ${midTarget};
    })()`);
    await waitFor(async () => {
        const sample = await readRefresh();
        return sample.progress > 0.002 &&
            sample.targetProgress - sample.progress > 0.01 &&
            sample.y > 0.3;
    }, 'refresh moving with chrome');
    const moving = await readRefresh();
    assertNear(moving.buttonCenter, moving.headerCenter, 0.5,
        'refresh tracks header during smooth scroll');
    const mid = await setScroll(midTarget, 'mid scroll');
    assertNear(mid.y, Math.max(0, restY + mid.headerY), 0.35, 'mid transform');
    assert(mid.y > 0.3 && mid.y < restY, JSON.stringify(mid));
    assertNear(mid.buttonCenter, mid.headerCenter, 0.5,
        'refresh stays aligned with moving header');
    assertGlass(mid, glassBaseline);

    const pinTarget = Math.min(initial.maxScroll - 1, restY + 48);
    const pin = await setScroll(pinTarget, 'first pinned');
    assert(pin.y < 0.25, JSON.stringify(pin));
    assertNear(pin.top, pin.cssTop, 0.35, 'pinned top');
    assertGlass(pin, glassBaseline);

    const deepTarget = Math.min(initial.maxScroll - 1, restY + 320);
    const deep = await setScroll(deepTarget, 'deep scroll');
    assert(deep.y < 0.25, JSON.stringify(deep));
    assertNear(deep.top, pin.top, 0.35, 'deep stays pinned');
    assertGlass(deep, glassBaseline);
    await waitFor(
        () => cdp.evaluate(`(() => {
            const state = document.getElementById('page-home')._jmChromeState;
            return !!state && Math.abs(state.progress - state.targetProgress) < 0.002;
        })()`),
        'chrome deep settle');
    await sleep(180);
    const deepSettled = await readRefresh();
    assert(deepSettled.headerY < -20, JSON.stringify(deepSettled));
    assertNear(deepSettled.top, pin.top, 0.35, 'deep after header collapse');
    assertGlass(deepSettled, glassBaseline);

    const deeperTarget = Math.min(initial.maxScroll - 1, restY + 520);
    const deeper = await setScroll(deeperTarget, 'deeper scroll');
    assert(deeper.scrollTop > deepSettled.scrollTop + 50,
        JSON.stringify({ deepSettled, deeper }));
    assert(deeper.y < 0.25, JSON.stringify(deeper));
    assertNear(deeper.top, pin.top, 0.35, 'deeper stays pinned');
    assertGlass(deeper, glassBaseline);
    await waitFor(
        () => cdp.evaluate(`(() => {
            const state = document.getElementById('page-home')._jmChromeState;
            return !!state && Math.abs(state.progress - state.targetProgress) < 0.002;
        })()`),
        'chrome deeper settle');
    await cdp.evaluate('window.__jmRafRequests = [];');
    await sleep(320);
    assert.equal(
        await cdp.evaluate('window.__jmRafRequests.length'), 0,
        'chrome/refresh rAF should stop after scroll settles');

    const reverseMid = await setScroll(midTarget, 'reverse mid');
    assertNear(reverseMid.y, Math.max(0, restY + reverseMid.headerY), 0.35,
        'reverse mid transform');
    if (reverseMid.y > 0.3 && reverseMid.y < restY) {
        assertNear(reverseMid.buttonCenter, reverseMid.headerCenter, 0.5,
            'reverse refresh stays aligned with moving header');
    }
    assertGlass(reverseMid, glassBaseline);
    const backTop = await setScroll(0, 'reverse to top');
    assertNear(backTop.y, restY, 0.35, 'returns to original y');
    assertNear(backTop.top, initial.top, 0.35, 'returns to original top');
    assertGlass(backTop, glassBaseline);

    await setScroll(deepTarget, 'deep before page switch');
    await cdp.evaluate("window.JMNavBridge.switchTab('library')");
    await waitFor(
        () => cdp.evaluate("!document.getElementById('page-library').classList.contains('hidden')"),
        'library page for sticky reset');
    await waitFor(async () => Math.abs((await readRefresh()).inlineY - restY) < 0.35,
        'refresh reset while home page hidden');
    const hiddenReset = await readRefresh();
    assertNear(hiddenReset.inlineY, restY, 0.35, 'hidden home refresh reset');
    assertGlass(hiddenReset, glassBaseline);
    await cdp.evaluate("window.JMNavBridge.switchTab('home')");
    await waitFor(
        () => cdp.evaluate("!document.getElementById('page-home').classList.contains('hidden')"),
        'home page return for sticky restore');
    await waitFor(async () => {
        const sample = await readRefresh();
        return sample.scrollTop > restY + 30 && sample.y < 0.25 &&
            Math.abs(sample.top - pin.top) < 0.35;
    }, 'refresh restored pinned with preserved scroll position');
    const returned = await readRefresh();
    assertNear(returned.top, pin.top, 0.35, 'returned pinned top');
    assertGlass(returned, glassBaseline);

    await cdp.evaluate("document.documentElement.classList.add('jm-ime-open')");
    await waitFor(async () => (await readRefresh()).y > restY - 0.4,
        'IME moves refresh back to header');
    const ime = await readRefresh();
    assertNear(ime.y, restY, 0.4, 'IME reset y');
    assertGlass(ime, glassBaseline);
    await cdp.evaluate("document.documentElement.classList.remove('jm-ime-open')");
    await waitFor(async () => (await readRefresh()).y < 0.25,
        'IME release restores pinned refresh');
    const imeReleased = await readRefresh();
    assertNear(imeReleased.top, pin.top, 0.35, 'IME release pinned top');
    assertGlass(imeReleased, glassBaseline);

    await cdp.evaluate("document.getElementById('modal').classList.remove('hidden')");
    await waitFor(async () => (await readRefresh()).y > restY - 0.4,
        'modal overlay resets refresh to header');
    const modal = await readRefresh();
    assertNear(modal.y, restY, 0.4, 'modal reset y');
    assertGlass(modal, glassBaseline);
    await cdp.evaluate("document.getElementById('modal').classList.add('hidden')");
    await waitFor(async () => (await readRefresh()).y < 0.25,
        'modal close restores pinned refresh');
    const modalReleased = await readRefresh();
    assertNear(modalReleased.top, pin.top, 0.35, 'modal close pinned top');
    assertGlass(modalReleased, glassBaseline);

    await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await waitFor(async () => (await readRefresh()).y > restY - 0.4,
        'reduced motion resets refresh to header');
    const reduced = await readRefresh();
    assertNear(reduced.y, restY, 0.4, 'reduced reset y');
    assertGlass(reduced, glassBaseline);
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await waitFor(async () => (await readRefresh()).y < 0.25,
        'reduced release restores pinned refresh');
    assertGlass(await readRefresh(), glassBaseline);

    await cdp.evaluate('window.__autoHomeEvents = null;');
    const clickResult = await cdp.evaluate(`(() => {
        const scroll = document.querySelector('#page-home .page-scroll');
        const button = document.getElementById('btn-home-refresh');
        const before = scroll.scrollTop;
        const callsBefore = window.__homeCalls.filter((x) => x.refresh).length;
        button.click();
        return {
            before, after: scroll.scrollTop,
            callsBefore,
            callsAfter: window.__homeCalls.filter((x) => x.refresh).length,
            loading: !!document.querySelector('#home-body .home-loading'),
            sections: document.querySelectorAll('#home-body .home-section').length,
            tapped: button.classList.contains('is-home-icon-tapped'),
            turning: button.querySelector('svg').classList.contains('is-home-refresh-turn'),
            minHeight: document.getElementById('home-body').style.minHeight
        };
    })()`);
    assert(clickResult.before > restY + 100, JSON.stringify(clickResult));
    assert.equal(clickResult.callsAfter, clickResult.callsBefore + 1);
    assertNear(clickResult.after, clickResult.before, 0.6, 'refresh click preserves scroll at once');
    assert.equal(clickResult.loading, false, JSON.stringify(clickResult));
    assert.equal(clickResult.sections, 4, JSON.stringify(clickResult));
    assert.equal(clickResult.tapped, true, JSON.stringify(clickResult));
    assert.equal(clickResult.turning, true, JSON.stringify(clickResult));
    assert(clickResult.minHeight.length > 0, JSON.stringify(clickResult));
    await sleep(100);
    const whileLoading = await readRefresh();
    assertNear(whileLoading.scrollTop, clickResult.before, 0.8, 'refresh loading keeps scroll');
    assert(whileLoading.y < 0.25, JSON.stringify(whileLoading));
    assertGlass(whileLoading, glassBaseline);
    assert.equal(
        await cdp.evaluate("document.querySelectorAll('#home-body .home-section').length"),
        4, 'mid-scroll refresh keeps visible feed while loading');
    await sleep(600);
    assert.equal(
        await cdp.evaluate("document.querySelector('#btn-home-refresh svg')" +
            ".classList.contains('is-home-refresh-turn')"), false);
    assert.equal(
        await cdp.evaluate("document.getElementById('btn-home-refresh')" +
            ".classList.contains('is-home-icon-tapped')"), false);

    const streamed = [day, forYou, personal, week];
    for (const item of streamed) {
        await emit({ kind: 'homeSection', order: item.order, section: item.section });
        await sleep(35);
        assert.equal(
            await cdp.evaluate("document.querySelectorAll('#home-body .home-section').length"),
            4, 'streaming refresh keeps old feed until homeDone');
    }
    await emit({ kind: 'homeDone', date: '2026-12-23' });
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-section').length === 4 && " +
            "!document.querySelector('#home-body .home-loading')"),
        'refreshed home restored at anchor');
    const replaced = await snapshot();
    assert.deepEqual(replaced.childOrder, ['for_you', 'personal', 'day', 'week'],
        JSON.stringify({ order: replaced.childOrder }));
    await sleep(320);
    const afterRefresh = await readRefresh();
    assertNear(afterRefresh.scrollTop, clickResult.before, 1.2,
        'scroll preserved after refresh content returns');
    assert(afterRefresh.y < 0.25, JSON.stringify(afterRefresh));
    assertNear(afterRefresh.top, pin.top, 0.35, 'still pinned after refresh');
    assertGlass(afterRefresh, glassBaseline);
    await cdp.evaluate('window.__jmRafRequests = [];');
    await sleep(320);
    assert.equal(
        await cdp.evaluate('window.__jmRafRequests.length'), 0,
        'rAF should be idle after refresh settles');
    if (homeScreenshotDir) {
        // Capture only after the idle assertions; CDP screenshots can schedule
        // one incidental frame in the page and make the zero-rAF gate flaky.
        await setScroll(0, 'screenshot reset');
        await setScroll(midTarget, 'screenshot moving');
        await sleep(80);
        const movingShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(homeScreenshotDir, 'android-home-refresh-moving.png'),
            Buffer.from(movingShot.data, 'base64'));
        await setScroll(deepTarget, 'screenshot pinned');
        await waitFor(
            () => cdp.evaluate(`(() => {
                const state = document.getElementById('page-home')._jmChromeState;
                return !!state && Math.abs(state.progress - state.targetProgress) < 0.002;
            })()`),
            'chrome screenshot pinned settle');
        await sleep(200);
        const pinnedShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(homeScreenshotDir, 'android-home-refresh-pinned.png'),
            Buffer.from(pinnedShot.data, 'base64'));
    }
}

async function captureNarrowHomeIfRequested() {
    if (!homeScreenshotDir) return;
    await openPage(320, 844);
    await sendReady();
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#home-body .home-loading').length === 1"),
        'narrow screenshot home loading');
    for (const item of [forYou, personal, day, week]) {
        await emit({ kind: 'homeSection', order: item.order, section: item.section });
    }
    await emit({ kind: 'homeDone', date: '2026-12-23' });
    await sleep(300);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(homeScreenshotDir, 'android-home-320.png'),
        Buffer.from(shot.data, 'base64'));
}

try {
    const target = await waitFor(async () => {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        const list = await response.json();
        return list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    }, 'Edge DevTools target');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: mockBridge });

    await testInitialAndStreaming();
    await testInstantCache();
    await testManualRefresh();
    await testFailure();
    await testResponsiveHeaderAndLoading();
    await testDynamicQuickIconsAreIconOnly();
    await testStickyRefreshOnScroll();
    await testHomeCardPreferences();
    await captureNarrowHomeIfRequested();

    console.log('EDGE_HOME_LOADING_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
