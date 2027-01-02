import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9338;
const profile = mkdtempSync(join(tmpdir(), 'jm-header-glass-'));
const index = resolve('android/app/src/main/assets/index.html');
const styleSource = readFileSync(
    resolve('android/app/src/main/assets/style.css'),
    'utf8',
);
assert(
    styleSource.includes('-webkit-backdrop-filter: var(--jm-glass-blur);'),
    'missing prefixed glass declaration',
);
assert(
    styleSource.includes('backdrop-filter: var(--jm-glass-blur);'),
    'missing standard glass declaration',
);
assert(
    !styleSource.includes('data-jm-chrome-moving'),
    'must not switch glass material by motion state',
);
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

async function waitFor(fn, label, timeout = 15000) {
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

const PAGES = [
    {
        key: 'settings',
        page: 'page-settings',
        tab: 'settings',
        target: '#page-settings .page-scroll',
        fill: '#page-settings .page-scroll',
    },
    {
        key: 'home',
        page: 'page-home',
        tab: 'home',
        target: '#page-home .page-scroll',
        fill: '#home-body',
    },
    {
        key: 'download',
        page: 'page-download',
        tab: 'download',
        target: '#page-download .page-scroll',
        fill: '#page-download .page-scroll',
    },
    {
        key: 'discover',
        page: 'page-feed',
        tab: 'feed',
        target: '#feed-stage',
        feedCards: true,
    },
    {
        key: 'library',
        page: 'page-library',
        tab: 'library',
        target: '#page-library .page-scroll',
        fill: '#library-list',
    },
];

const EXTRA_PAGES = [
    {
        key: 'discover-latest',
        page: 'page-feed',
        tab: 'feed',
        feedTab: 'latest',
        target: '#feed-pane-latest .page-scroll',
        fill: '#feed-pane-latest .page-scroll',
    },
    {
        key: 'discover-week',
        page: 'page-feed',
        tab: 'feed',
        feedTab: 'week',
        target: '#feed-pane-week .page-scroll',
        fill: '#feed-pane-week .page-scroll',
    },
    {
        key: 'ranking',
        page: 'page-ranking',
        tab: 'ranking',
        target: '#page-ranking .page-scroll',
        fill: '#ranking-list',
    },
    {
        key: 'search',
        page: 'page-search',
        tab: 'search',
        target: '#page-search .page-scroll',
        fill: '#page-search .page-scroll',
    },
    {
        key: 'favorites',
        page: 'page-favorites',
        tab: 'favorites',
        target: '#page-favorites .page-scroll',
        fill: '#page-favorites .page-scroll',
    },
    {
        key: 'history',
        page: 'page-history',
        tab: 'history',
        target: '#page-history .page-scroll',
        fill: '#page-history .page-scroll',
    },
    {
        key: 'log',
        page: 'page-log',
        tab: 'log',
        target: '#page-log .page-scroll',
        fill: '#page-log .page-scroll',
    },
    {
        key: 'detail',
        page: 'page-detail',
        tab: 'detail',
        target: '#page-detail .page-scroll',
        fill: '#page-detail .page-scroll',
    },
    {
        key: 'oracle',
        page: 'page-oracle',
        tab: 'oracle',
        target: '#page-oracle .page-scroll',
        fill: '#page-oracle .page-scroll',
    },
];

const LAYOUT_HELPER = `
    window.__jmGlassProbe = {
        firstVisible: function (root) {
            if (root.id === 'feed-stage') {
                var card = root.querySelector('.reel-card');
                if (card) return card;
            }
            var children = Array.prototype.slice.call(root.children);
            for (var i = 0; i < children.length; i++) {
                var r = children[i].getBoundingClientRect();
                if (r.width > 0 && r.height > 0) return children[i];
            }
            return null;
        },
        measure: function (pageId, targetSelector) {
            var page = document.getElementById(pageId);
            var head = page.querySelector(':scope > .page-head');
            var target = page.querySelector(targetSelector);
            var nav = document.querySelector('.c-ios-pill-tabbar .pt-bar');
            var first = window.__jmGlassProbe.firstVisible(target);
            var hr = head.getBoundingClientRect();
            var tr = target.getBoundingClientRect();
            var fr = first ? first.getBoundingClientRect() : null;
            var cs = getComputedStyle(head);
            var ns = getComputedStyle(nav);
            var ts = getComputedStyle(target);
            var host = target.closest('#feed-pane-feed .feed-stage-shell') || target;
            var scrollBlurs = Array.from(target.querySelectorAll('*'))
                .map((el) => getComputedStyle(el).backdropFilter)
                .filter((v) => v && v !== 'none').length;
            return {
                page: pageId,
                active: Array.from(document.querySelectorAll('.page'))
                    .filter((el) => !el.classList.contains('hidden'))
                    .map((el) => el.id),
                header: {
                    top: hr.top, bottom: hr.bottom, height: hr.height,
                    left: hr.left, right: hr.right,
                    position: cs.position, zIndex: cs.zIndex,
                    overflow: cs.overflow, borderRadius: cs.borderRadius,
                    background: cs.backgroundColor, backdrop: cs.backdropFilter,
                },
                nav: { background: ns.backgroundColor, backdrop: ns.backdropFilter },
                childBackdrops: Array.from(head.querySelectorAll('*'))
                    .map((el) => getComputedStyle(el).backdropFilter)
                    .filter((v) => v && v !== 'none'),
                scrollBlurCount: scrollBlurs,
                target: {
                    top: tr.top, bottom: tr.bottom, height: tr.height,
                    paddingTop: parseFloat(ts.paddingTop) || 0,
                    scrollPaddingTop: parseFloat(ts.scrollPaddingTop) || 0,
                    scrollHeight: target.scrollHeight, clientHeight: target.clientHeight,
                    isolation: getComputedStyle(host).isolation,
                },
                first: fr ? { top: fr.top, bottom: fr.bottom, height: fr.height } : null,
                viewportWidth: innerWidth,
                documentWidth: document.documentElement.scrollWidth,
            };
        },
        scrollMid: function (pageId, targetSelector, position) {
            var page = document.getElementById(pageId);
            var head = page.querySelector(':scope > .page-head');
            var target = page.querySelector(targetSelector);
            var max = Math.max(0, target.scrollHeight - target.clientHeight);
            target.style.scrollBehavior = 'auto';
            target.style.scrollSnapType = 'none';
            target.scrollTop = Math.min(position, max);
            target.dispatchEvent(new Event('scroll'));
            var tr = target.getBoundingClientRect();
            var hr = head.getBoundingClientRect();
            var underlap = false;
            Array.prototype.forEach.call(target.children, function (el) {
                var r = el.getBoundingClientRect();
                if (r.width > 0 && r.height > 0 &&
                        r.top < hr.bottom && r.bottom > hr.top) {
                    underlap = true;
                }
            });
            return {
                headerTop: hr.top, headerHeight: hr.height,
                targetTop: tr.top, scrollTop: target.scrollTop,
                maxScroll: max, underlap: underlap,
                headZ: getComputedStyle(head).zIndex,
                chromeDebugAttrs: page.hasAttribute('data-jm-chrome-progress') ||
                    page.hasAttribute('data-jm-chrome-target-progress') ||
                    page.hasAttribute('data-jm-chrome-smoothing'),
                rootTopVar: document.documentElement.style.getPropertyValue(
                    '--jm-top-shift'),
                rootBottomVar: document.documentElement.style.getPropertyValue(
                    '--jm-bottom-shift'),
            };
        },
        resetScroll: function (pageId, targetSelector) {
            var page = document.getElementById(pageId);
            var target = page.querySelector(targetSelector);
            target.scrollTop = 0;
            target.style.removeProperty('scroll-snap-type');
            target.style.removeProperty('scroll-behavior');
        },
        fillRows: function (selector, count) {
            var box = document.querySelector(selector);
            if (!box) return 0;
            Array.prototype.forEach.call(
                box.querySelectorAll('[data-jm-glass-test]'),
                function (el) { el.remove(); });
            for (var i = 0; i < count; i++) {
                var row = document.createElement('div');
                row.dataset.jmGlassTest = '1';
                row.textContent = '顶栏玻璃测试 ' + (i + 1);
                row.style.cssText = 'height:96px;margin:10px 0;padding:20px;' +
                    'border-radius:16px;color:#f2eadb;font-size:18px;background:' +
                    (i % 2 ? '#26382f' : '#422b23');
                box.appendChild(row);
            }
            return box.querySelectorAll('[data-jm-glass-test]').length;
        },
        fillFeedCards: function () {
            var inner = document.getElementById('feed-inner');
            if (!inner) return 0;
            inner.innerHTML = '';
            for (var i = 0; i < 10; i++) {
                var card = document.createElement('div');
                card.className = 'reel-card';
                card.dataset.jmGlassTest = '1';
                card.innerHTML = '<div class="feed-art" style="background:#26382f">' +
                    '<span>封面 ' + (i + 1) + '</span></div>' +
                    '<div style="min-height:42px">发现测试 ' + (i + 1) + '</div>';
                inner.appendChild(card);
            }
            return inner.querySelectorAll('.reel-card').length;
        },
    };
`;

async function showPage(page, width, height) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 3, mobile: true,
    });
    await sleep(150);
    await cdp.evaluate(`window.JMNavBridge.switchTab(${JSON.stringify(page.tab)})`);
    // 页面入场与玻璃 chrome 初始化都在 220ms 动效窗口内完成；给慢帧机器
    // 留出稳定余量，避免在 transform 尚未收敛时读取布局。
    await sleep(420);
    if (page.feedTab) {
        await cdp.evaluate(`
            document.querySelector(
                '#feed-tabs .seg-btn[data-feed-tab="${page.feedTab}"]'
            ).click();
        `);
        await sleep(140);
    } else if (page.key === 'discover') {
        await cdp.evaluate(`
            document.querySelector(
                '#feed-tabs .seg-btn[data-feed-tab="feed"]'
            ).click();
        `);
        await sleep(140);
    }
    if (page.feedCards) {
        await cdp.evaluate('window.__jmGlassProbe.fillFeedCards()');
    } else if (page.fill) {
        const count = await cdp.evaluate(
            `window.__jmGlassProbe.fillRows(${JSON.stringify(page.fill)}, 16)`);
        assert(count >= 12, JSON.stringify({ page: page.key, count }));
    }
    await sleep(260);
}

async function measurePage(page) {
    const data = await cdp.evaluate(
        `window.__jmGlassProbe.measure(${JSON.stringify(page.page)}, ` +
        `${JSON.stringify(page.target)})`);
    assert.deepEqual(data.active, [page.page], JSON.stringify(data));
    assert.equal(data.viewportWidth, data.documentWidth, JSON.stringify(data));
    assert(data.header.height > 50, JSON.stringify(data));
    assert.equal(data.header.position, 'relative', JSON.stringify(data));
    assert.equal(data.header.zIndex, '5', JSON.stringify(data));
    assert.equal(data.header.overflow, 'visible', JSON.stringify(data));
    assert(data.header.borderRadius.includes('26px'), JSON.stringify(data));
    assert(data.header.backdrop !== 'none', JSON.stringify(data));
    assert(data.header.backdrop.includes('blur(22px)'), JSON.stringify(data));
    assert.equal(data.header.backdrop, data.nav.backdrop, JSON.stringify(data));
    assert.equal(data.header.background, data.nav.background, JSON.stringify(data));
    assert.deepEqual(data.childBackdrops, [], JSON.stringify(data));
    assert.equal(data.scrollBlurCount,
        page.page === 'page-home' ? 5 : 0, JSON.stringify(data));
    assert.equal(data.target.isolation, 'isolate', JSON.stringify(data));
    const targetStartsAtTop = data.target.top <= 9;
    // 有些页面在玻璃页头与滚动区之间还有分段/筛选控件；滚动区可以贴顶并
    // 通过 padding 避让，也可以自然位于这些固定控件之后，但不能压住页头。
    assert(targetStartsAtTop ||
        data.target.top >= data.header.bottom,
    JSON.stringify(data));
    assert(data.target.paddingTop > 0, JSON.stringify(data));
    if (targetStartsAtTop) {
        assert(data.target.scrollPaddingTop > 0, JSON.stringify(data));
    }
    assert(
        data.target.scrollHeight > data.target.clientHeight,
        JSON.stringify(data),
    );
    assert(data.first, JSON.stringify(data));
    assert(
        data.first.top >= data.header.bottom - 0.5,
        JSON.stringify(data),
    );
    return data;
}

async function scrollMidCheck(page) {
    const before = await cdp.evaluate(
        `window.__jmGlassProbe.measure(${JSON.stringify(page.page)}, ` +
        `${JSON.stringify(page.target)})`);
    const result = await cdp.evaluate(
        `window.__jmGlassProbe.scrollMid(${JSON.stringify(page.page)}, ` +
        `${JSON.stringify(page.target)}, 360)`);
    await sleep(160);
    const after = await cdp.evaluate(
        `window.__jmGlassProbe.scrollMid(${JSON.stringify(page.page)}, ` +
        `${JSON.stringify(page.target)}, 360)`);
    assert(result.scrollTop > 0, JSON.stringify({ page: page.key, ...result }));
    assert(result.underlap, JSON.stringify({ page: page.key, ...result }));
    // 滚动 chrome 允许页头向上收起，也允许在当前页面保持静止；但绝不能
    // 因滚动向下跳动或改变高度。
    assert(after.headerTop <= before.header.top + 0.6,
        JSON.stringify({ before, after }));
    assert.equal(after.chromeDebugAttrs, false, JSON.stringify({ before, after }));
    assert.equal(after.rootTopVar, '', JSON.stringify({ before, after }));
    assert.equal(after.rootBottomVar, '', JSON.stringify({ before, after }));
    assert(Math.abs(after.headerHeight - before.header.height) < 0.6, JSON.stringify({ before, after }));
    await cdp.evaluate(
        `window.__jmGlassProbe.resetScroll(${JSON.stringify(page.page)}, ` +
        `${JSON.stringify(page.target)})`);
    await sleep(80);
}

async function checkDynamicHeader() {
    const settings = PAGES[0];
    await showPage(settings, 390, 844);
    const before = await measurePage(settings);
    const title = await cdp.evaluate(`
        (() => {
            const el = document.querySelector('#page-settings .page-title');
            const old = el.textContent;
            el.textContent = '一个用于验证动态高度和换行的页面标题'.repeat(8);
            return old;
        })()
    `);
    await sleep(320);
    const after = await cdp.evaluate(
        `window.__jmGlassProbe.measure('page-settings', '#page-settings .page-scroll')`);
    // 当前页头对超长标题采用单行省略，不允许撑高玻璃条或推动滚动区。
    assert(after.header.height <= before.header.height + 1,
        JSON.stringify({ before, after }));
    assert(
        after.header.bottom <= after.first.top + 0.5,
        JSON.stringify({ after }),
    );
    assert(
        Math.abs(after.target.paddingTop - before.target.paddingTop) < 1.5,
        JSON.stringify({ before, after }),
    );
    const ellipsis = await cdp.evaluate(`(() => {
        const el = document.querySelector('#page-settings .page-title');
        const style = getComputedStyle(el);
        return {
            nowrap: style.whiteSpace === 'nowrap',
            overflow: style.overflow,
            textOverflow: style.textOverflow,
            clipped: el.scrollWidth > el.clientWidth
        };
    })()`);
    assert.equal(ellipsis.nowrap, true, JSON.stringify(ellipsis));
    assert.equal(ellipsis.overflow, 'hidden', JSON.stringify(ellipsis));
    assert.equal(ellipsis.textOverflow, 'ellipsis', JSON.stringify(ellipsis));
    assert.equal(ellipsis.clipped, true, JSON.stringify(ellipsis));
    await cdp.evaluate(`
        document.querySelector('#page-settings .page-title').textContent =
            ${JSON.stringify('下载设置')};
    `);
    await sleep(220);
    const restored = await cdp.evaluate(
        `window.__jmGlassProbe.measure('page-settings', '#page-settings .page-scroll')`);
    assert(
        Math.abs(restored.header.height - before.header.height) < 1,
        JSON.stringify({ before, restored }),
    );
    assert(restored?.first);
    await cdp.evaluate('window.__jmGlassProbe.resetScroll("page-settings", "#page-settings .page-scroll")');
}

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
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: 'window.Android = { call: function () {} };',
    });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(
            "document.readyState === 'complete' && !!window.JMNavBridge"),
        'Android page ready',
    );

    await cdp.evaluate(LAYOUT_HELPER);

    const widths = [[320, 700], [360, 800], [390, 844], [412, 915]];
    for (const [width, height] of widths) {
        for (const page of PAGES) {
            await showPage(page, width, height);
            await measurePage(page);
            await scrollMidCheck(page);
        }
    }

    for (const page of EXTRA_PAGES) {
        await showPage(page, 390, 844);
        await measurePage(page);
        await scrollMidCheck(page);
    }

    await checkDynamicHeader();
    console.log('EDGE_HEADER_GLASS_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
