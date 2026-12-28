import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9333;
const profile = mkdtempSync(join(tmpdir(), 'jm-edge-smoke-'));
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

async function waitFor(fn, label, timeout = 10000) {
    const until = Date.now() + timeout;
    let last;
    while (Date.now() < until) {
        try {
            const value = await fn();
            if (value) return value;
        } catch (error) {
            last = error;
        }
        await sleep(100);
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
    (function trackPreloadedImages() {
        const NativeImage = window.Image;
        window.__preloadSrcs = [];
        function TrackedImage(width, height) {
            const img = width === undefined
                ? new NativeImage()
                : new NativeImage(width, height);
            Object.defineProperty(img, 'src', {
                configurable: true,
                enumerable: true,
                get: function () { return this.getAttribute('src') || ''; },
                set: function (value) {
                    window.__preloadSrcs.push(String(value));
                    this.setAttribute('src', value);
                }
            });
            return img;
        }
        TrackedImage.prototype = NativeImage.prototype;
        window.Image = TrackedImage;
    })();
    window.__nativeCalls = [];
    window.__feedRound = 0;
    window.__mockHistory = [];
    const items = (prefix, offset) => {
        const out = [];
        for (let i = 0; i < 10; i++) {
            const n = offset + i + 1;
            out.push({
                id: prefix + n,
                title: '推荐标题 ' + n,
                authors: ['作者' + n],
                tags: ['纯爱', '校园', '标签三', '标签四', '标签五'],
                coverUrl: 'covers/feed-' + prefix + n + '.jpg',
                reason: i % 2 ? '本周热门' : '因为你喜欢「纯爱」',
                progress: i === 0 ? { index: 2, total: 10, ratio: 0.3, completed: false } : null
            });
        }
        return out;
    };
    const feedBatch = (round) => items(round === 0 ? 'f' : 'g', round * 10);
    const emit = (obj) => setTimeout(() => window.jmOnEvent(JSON.stringify(obj)), 0);
    window.Android = {
        call(raw) {
            const req = JSON.parse(raw);
            window.__nativeCalls.push(req);
            const action = req.action;
            if (action === 'home') {
                emit({ kind: 'home', sections: [], cached: true, stale: false, date: '2026-12-18' });
                emit({ kind: 'homeDone', date: '2026-12-18' });
            } else if (action === 'discover') {
                emit({ kind: 'discover', hot: ['纯爱', '校园'], recent: ['测试'], items: [] });
            } else if (action === 'feed') {
                if (req.reset) window.__feedRound = 0;
                const round = window.__feedRound;
                emit({ kind: 'feed', items: feedBatch(round), seq: req.seq, done: round >= 1 });
                if (!req.reset) window.__feedRound += 1;
            } else if (action === 'detail') {
                const title = '推荐标题 ' + String(req.id).slice(1);
                emit({ kind: 'detail', data: {
                    id: req.id, title: title, authors: ['作者'], tags: ['纯爱'],
                    coverUrl: '', favorite: false, interest: '', seq: req.seq
                }});
                window.__mockHistory = window.__mockHistory.filter((x) => x.id !== req.id);
                window.__mockHistory.unshift({
                    id: req.id, title: title, authors: ['作者'], tags: ['纯爱'],
                    coverUrl: '', viewedAt: 1766000000,
                    progress: { index: 2, total: 10, ratio: 0.3, completed: false, scope: 'online' }
                });
            } else if (action === 'interest') {
                emit({ kind: 'interestChanged', id: req.id, state: req.state || '' });
            } else if (action === 'history') {
                emit({ kind: 'history', items: window.__mockHistory.slice(), error: '' });
            } else if (action === 'historyRemove') {
                window.__mockHistory = window.__mockHistory.filter((x) => String(x.id) !== String(req.id));
                emit({ kind: 'historyRemoved', id: req.id, ok: true });
            } else if (action === 'historyClear') {
                const count = window.__mockHistory.length;
                window.__mockHistory = [];
                emit({ kind: 'historyCleared', count: count });
            }
        }
    };
})();
`;

let cdp;
try {
    const target = await waitFor(async () => {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        const list = await response.json();
        return list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    }, 'Edge DevTools target');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urls: ['*jmcomic.local*'] });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 412, height: 915, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: mockBridge });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(
            "document.readyState === 'complete' && typeof window.jmOnEvent === 'function'"),
        'Android page load');

    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'ready', ok: true, version: 'mock', messages: [], postman: 'mock',
            downloadDir: '/mock', config: {
                bottom_tabs: ['home', 'download', 'library', 'settings'],
                quick_icons: ['download', 'library', 'ranking', 'all'],
                reader_mode: 'both', long_scroll: true
            }
        }));
    `);
    await sleep(150);

    const nav = await cdp.evaluate(`({
        tabs: Array.from(document.querySelectorAll('#tabbar .pt-tab span')).map((x) => x.textContent),
        values: Array.from(document.querySelectorAll('#tabbar .pt-tab')).map((x) => x.dataset.key),
        feedOptions: Array.from(document.querySelectorAll('#quick-0 option')).map((x) => x.value),
        bottomOptions: Array.from(document.querySelectorAll('#bottom-0 option')).map((x) => x.value)
    })`);
    assert.deepEqual(nav.tabs, ['首页', '下载', '书架', '发现', '个人']);
    assert.deepEqual(nav.values, ['home', 'download', 'library', 'feed', 'profile']);
    assert(nav.feedOptions.includes('feed'));
    assert(nav.feedOptions.includes('history'));
    assert(nav.bottomOptions.includes('history'));
    assert(!nav.bottomOptions.includes('feed'));
    assert(!nav.bottomOptions.includes('profile'));

    await cdp.evaluate(`
        window.__nativeCalls = [];
        document.querySelector('.pt-search-toggle').click();
    `);
    await sleep(120);
    await cdp.evaluate(`
        var pill = document.getElementById('pill-search');
        pill.value = '';
        pill.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter', bubbles: true, cancelable: true
        }));
    `);
    await sleep(120);
    const searchEntry = await cdp.evaluate(`({
        searchVisible: !document.getElementById('page-search').classList.contains('hidden'),
        discoverVisible: !document.getElementById('search-discover').classList.contains('hidden'),
        activeId: document.activeElement && document.activeElement.id,
        sentSearch: window.__nativeCalls.some((x) => x.action === 'search')
    })`);
    assert.equal(searchEntry.searchVisible, true);
    assert.equal(searchEntry.discoverVisible, true);
    assert.equal(searchEntry.activeId, 'search-query');
    assert.equal(searchEntry.sentSearch, false);
    const searchShape = await cdp.evaluate(`(() => {
        const button = document.getElementById('btn-search');
        const bar = button.closest('.search-bar');
        const buttonRect = button.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        return {
            buttonHeight: buttonRect.height,
            buttonRadius: parseFloat(getComputedStyle(button).borderTopLeftRadius),
            barHeight: barRect.height,
            barRadius: parseFloat(getComputedStyle(bar).borderTopLeftRadius)
        };
    })()`);
    assert(
        searchShape.buttonRadius >= searchShape.buttonHeight / 2,
        JSON.stringify(searchShape),
    );
    assert(
        searchShape.barRadius >= searchShape.barHeight / 2,
        JSON.stringify(searchShape),
    );

    await cdp.evaluate(`
        document.querySelector('#tabbar .pt-tab[data-key="home"]').click();
        document.querySelector('#tabbar .pt-tab[data-key="feed"]').click();
    `);
    try {
        await waitFor(
            () => cdp.evaluate("document.querySelectorAll('#feed-inner .reel-card').length === 10"),
            'feed cards');
    } catch (error) {
        console.error(await cdp.evaluate(`({
            hidden: document.getElementById('page-feed').classList.contains('hidden'),
            cards: document.querySelectorAll('#feed-inner .reel-card').length,
            text: document.getElementById('feed-inner').textContent,
            calls: window.__nativeCalls
        })`));
        throw error;
    }
    await sleep(150);
    const feed = await cdp.evaluate(`({
        cards: document.querySelectorAll('#feed-inner .reel-card').length,
        current: document.querySelectorAll('.reel-card.feed-current').length,
        height: document.getElementById('feed-stage').clientHeight,
        paddingTop: parseFloat(getComputedStyle(
            document.getElementById('feed-stage')).paddingTop),
        paddingBottom: parseFloat(getComputedStyle(
            document.getElementById('feed-stage')).paddingBottom),
        firstHeight: document.querySelector('#feed-inner .reel-card').getBoundingClientRect().height,
        actions: Array.from(document.querySelectorAll('#feed-inner .reel-card')[0]
            .querySelectorAll('button'))
            .map((x) => x.textContent)
    })`);
    assert.equal(feed.cards, 10);
    assert(feed.current >= 1);
    assert(feed.height > 300);
    assert(feed.paddingTop > 120, JSON.stringify(feed));
    // 页头玻璃悬浮后，首张推荐卡从页头/分段条下方开始，也要给底部
    // 悬浮导航留出空间；卡片高度 = 滚动区客户高度 - 上下安全间距。
    assert(
        feed.firstHeight >= feed.height - feed.paddingTop - feed.paddingBottom - 1,
        JSON.stringify(feed),
    );
    assert(feed.actions.includes('查看本子'), JSON.stringify(feed));
    assert(feed.actions.includes('感兴趣'));
    assert(feed.actions.includes('不感兴趣'));

    await waitFor(
        () => cdp.evaluate(
            "window.__preloadSrcs.filter((s) => s.includes('/covers/feed-f')).length >= 3"),
        'feed cover preloads');
    const initialPreloads = await cdp.evaluate(`(() => {
        const current = document.querySelector('.reel-card.feed-current');
        const n = current ? parseInt(current.dataset.aid.slice(1), 10) : 0;
        return {
            current: current ? current.dataset.aid : '',
            srcs: window.__preloadSrcs.filter((s) => s.includes('/covers/feed-f')),
            expected: [1, 2, 3].map((offset) =>
                'https://jmcomic.local/covers/feed-f' + (n + offset) + '.jpg')
        };
    })()`);
    assert(initialPreloads.current, JSON.stringify(initialPreloads));
    initialPreloads.expected.forEach((src) => {
        assert(initialPreloads.srcs.includes(src), JSON.stringify(initialPreloads));
    });

    await cdp.evaluate(`
        document.querySelector('#feed-inner .reel-card .btn.primary').click();
    `);
    await waitFor(
        () => cdp.evaluate("!document.getElementById('page-detail').classList.contains('hidden')"),
        'detail page');
    await cdp.evaluate("document.getElementById('btn-detail-back').click()");
    await sleep(120);
    const preserved = await cdp.evaluate(`({
        feedVisible: !document.getElementById('page-feed').classList.contains('hidden'),
        cards: document.querySelectorAll('#feed-inner .reel-card').length
    })`);
    assert.equal(preserved.feedVisible, true);
    assert.equal(preserved.cards, 10);

    await cdp.evaluate("document.getElementById('btn-feed-history').click()");
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#history-list .history-item').length === 1"),
        'history row');
    const history = await cdp.evaluate(`({
        visible: !document.getElementById('page-history').classList.contains('hidden'),
        text: document.querySelector('#history-list .history-item').textContent
    })`);
    assert.equal(history.visible, true);
    assert(history.text.includes('纯爱'));

    await cdp.evaluate("document.getElementById('btn-history-clear').click()");
    const modalText = await cdp.evaluate("document.getElementById('modal-text').textContent");
    assert(modalText.includes('不会删除收藏'));
    await cdp.evaluate("document.getElementById('modal-ok').click()");
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#history-list .history-item').length === 0"),
        'history cleared');

    await cdp.evaluate(`
        document.getElementById('btn-history-back').click();
        var stage = document.getElementById('feed-stage');
        stage.scrollTop = stage.clientHeight;
        stage.dispatchEvent(new Event('scroll'));
    `);
    await sleep(250);
    const secondCurrent = await cdp.evaluate(
        "document.querySelector('.reel-card.feed-current')?.dataset.aid || ''");
    assert.equal(secondCurrent, 'f2');

    await cdp.evaluate(`
        var stage = document.getElementById('feed-stage');
        var cards = stage.querySelectorAll('.reel-card');
        var cardHeight = cards[0].getBoundingClientRect().height;
        stage.scrollTo({ top: cardHeight * 3, behavior: 'instant' });
        stage.dispatchEvent(new Event('scroll'));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelector('.reel-card.feed-current')?.dataset.aid === 'f4'"),
        'fast card activation');
    await waitFor(
        () => cdp.evaluate(
            "window.__preloadSrcs.includes('https://jmcomic.local/covers/feed-f5.jpg')"),
        'feed preload after fast jump');

    await cdp.evaluate(`
        var stage = document.getElementById('feed-stage');
        stage.scrollTop = stage.scrollHeight;
        stage.dispatchEvent(new Event('scroll'));
    `);
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#feed-inner .reel-card').length >= 20"),
        'feed prefetch');
    const endState = await cdp.evaluate(`({
        cards: document.querySelectorAll('#feed-inner .reel-card').length,
        end: !!document.querySelector('#feed-inner .feed-end')
    })`);
    assert.equal(endState.cards, 20);
    assert.equal(endState.end, true);

    const beforeDislike = await cdp.evaluate(
        "document.querySelectorAll('#feed-inner .reel-card').length");
    await cdp.evaluate(`
        var current = document.querySelector('.reel-card.feed-current');
        current.querySelector('.btn.ghost').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('home-interest-sheet').classList.contains('is-open') && " +
            "document.getElementById('home-interest-sheet-title').textContent === '为什么不感兴趣？'"),
        'discover dislike feedback');
    const discoverFeedback = await cdp.evaluate(`({
        cards: document.querySelectorAll('#feed-inner .reel-card').length,
        submitted: window.__nativeCalls.some((x) =>
            x.action === 'interest' && x.state === 'dislike')
    })`);
    assert.equal(discoverFeedback.cards, beforeDislike, JSON.stringify(discoverFeedback));
    assert.equal(discoverFeedback.submitted, false, JSON.stringify(discoverFeedback));
    await cdp.evaluate(`(() => {
        document.querySelector('#home-interest-reasons .home-interest-pick').click();
        document.querySelector('#home-interest-tags .home-interest-pick').click();
        document.getElementById('btn-home-interest-dislike-confirm').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(`
            document.querySelectorAll('#feed-inner .reel-card').length < ${beforeDislike}
        `),
        'discover card removed after feedback',
    );
    const dislike = await cdp.evaluate(`({
        cards: document.querySelectorAll('#feed-inner .reel-card').length,
        call: window.__nativeCalls.some((x) =>
            x.action === 'interest' && x.state === 'dislike' &&
            x.reasons.length > 0 && x.avoidTags.length > 0),
        toast: document.getElementById('toast').textContent
    })`);
    assert(dislike.cards < beforeDislike);
    assert.equal(dislike.call, true);
    assert(dislike.toast.includes('已减少此类推荐'));

    // `scroll-snap-stop: normal` lets a fast fling cross cards; mandatory
    // still has to land on a complete card and activate that card.
    let fastSwipe = null;
    for (let attempt = 0; attempt < 3 && !fastSwipe; attempt++) {
        await cdp.evaluate(`
            document.getElementById('feed-stage').scrollTo({
                top: 0,
                behavior: 'instant'
            })
        `);
        await sleep(1100);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: 200, y: 850 }],
        });
        for (const y of [710, 570, 430, 290, 150, 10]) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: 200, y }],
            });
        }
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchEnd',
            touchPoints: [],
        });
        await sleep(2200);
        const state = await cdp.evaluate(`(() => {
            const stage = document.getElementById('feed-stage');
            const card = stage.querySelector('.reel-card');
            const current = document.querySelector('.reel-card.feed-current');
            const sr = stage.getBoundingClientRect();
            let visible = 0;
            if (current) {
                const cr = current.getBoundingClientRect();
                visible = Math.max(
                    0, Math.min(cr.bottom, sr.bottom) - Math.max(cr.top, sr.top)
                ) / cr.height;
            }
            return {
                top: stage.scrollTop,
                ratio: stage.scrollTop / card.getBoundingClientRect().height,
                current: current ? current.dataset.aid : '',
                visible: visible,
            };
        })()`);
        if (state.ratio > 1 &&
                Math.abs(state.ratio - Math.round(state.ratio)) < 0.02 &&
                state.current && state.visible > 0.5) {
            fastSwipe = state;
        }
    }
    assert(fastSwipe, 'fast swipe did not cross a card');
    assert(fastSwipe.ratio > 1, JSON.stringify(fastSwipe));
    assert(fastSwipe.current, JSON.stringify(fastSwipe));
    assert(fastSwipe.visible > 0.5, JSON.stringify(fastSwipe));

    console.log('EDGE_WEBVIEW_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
