import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9339;
const profile = mkdtempSync(join(tmpdir(), 'jm-scroll-chrome-'));
const index = resolve('android/app/src/main/assets/index.html');
const child = spawn(edge, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--disable-extensions',
    '--disable-component-extensions-with-background-pages',
    '--disable-background-networking',
    '--disable-sync',
    '--no-default-browser-check',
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
        key: 'discover-feed',
        page: 'page-feed',
        tab: 'feed',
        target: '#feed-stage',
        feedCards: true,
    },
    {
        key: 'discover-latest',
        page: 'page-feed',
        tab: 'feed',
        feedTab: 'latest',
        target: '#feed-pane-latest .page-scroll',
    },
    {
        key: 'discover-week',
        page: 'page-feed',
        tab: 'feed',
        feedTab: 'week',
        target: '#feed-pane-week .page-scroll',
    },
    {
        key: 'discover-serial',
        page: 'page-feed',
        tab: 'feed',
        feedTab: 'serial',
        target: '#feed-pane-serial .page-scroll',
    },
    {
        key: 'home',
        page: 'page-home',
        tab: 'home',
        target: '#page-home .page-scroll',
    },
    {
        key: 'download',
        page: 'page-download',
        tab: 'download',
        target: '#page-download .page-scroll',
    },
    {
        key: 'search',
        page: 'page-search',
        tab: 'search',
        target: '#page-search .page-scroll',
    },
    {
        key: 'library',
        page: 'page-library',
        tab: 'library',
        target: '#page-library .page-scroll',
    },
    {
        key: 'settings',
        page: 'page-settings',
        tab: 'settings',
        target: '#page-settings .page-scroll',
    },
    {
        key: 'detail',
        page: 'page-detail',
        tab: 'detail',
        target: '#page-detail .page-scroll',
    },
];

const WIDTHS = [[320, 700], [360, 800], [390, 844], [412, 915]];
const CHROME_SENSITIVITY = 0.72;
const GLASS_SURFACES = [
    ['header', '#page-feed .page-head'],
    ['seg', '#feed-tabs'],
    ['filter', '#feed-pane-week .discovery-filter-bar'],
    ['footer', '#feed-pane-week .page-foot'],
    ['nav', '#tabbar .pt-bar'],
    ['search', '#tabbar .pt-search'],
];
const EXTRA_VIEWPORTS = [
    { width: 320, height: 600 },
    { width: 480, height: 800 },
];

const PROBE = `
    window.__jmScrollProbe = {
        visible: function (el) {
            return !!el && el.getClientRects().length > 0;
        },
        pickStyle: function (el) {
            var cs = getComputedStyle(el);
            return {
                background: cs.backgroundColor,
                backdrop: cs.backdropFilter,
                borderColor: cs.borderColor,
                borderWidth: cs.borderTopWidth,
                borderRadius: cs.borderRadius,
                boxShadow: cs.boxShadow,
            };
        },
        translateY: function (el) {
            var value = getComputedStyle(el).transform;
            if (!value || value === 'none') return 0;
            try { return new DOMMatrixReadOnly(value).m42; } catch (e) { return 0; }
        },
        firstContent: function (target) {
            if (target.id === 'feed-stage') {
                return target.querySelector('.reel-card');
            }
            var children = Array.prototype.slice.call(target.children);
            for (var i = 0; i < children.length; i++) {
                if (this.visible(children[i])) return children[i];
            }
            return null;
        },
        fillRows: function (targetSelector, count) {
            var target = document.querySelector(targetSelector);
            if (!target) return 0;
            Array.prototype.forEach.call(
                target.querySelectorAll('[data-jm-scroll-test]'),
                function (el) { el.remove(); });
            for (var i = 0; i < count; i++) {
                var row = document.createElement('div');
                row.dataset.jmScrollTest = '1';
                row.textContent = '滚动避让测试 ' + (i + 1);
                row.style.cssText = 'height:96px;margin:10px 0;padding:20px;' +
                    'border-radius:16px;color:#f2eadb;font-size:18px;background:' +
                    (i % 2 ? '#26382f' : '#422b23');
                if (i === count - 1) {
                    row.style.height = 'auto';
                    row.style.minHeight = '96px';
                    row.style.boxSizing = 'border-box';
                    row.style.marginBottom = '0';
                    var button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'btn primary';
                    button.textContent = '最后按钮';
                    button.style.cssText = 'margin-top:14px;height:44px;';
                    row.appendChild(document.createElement('br'));
                    row.appendChild(button);
                }
                target.appendChild(row);
            }
            target.style.scrollBehavior = 'auto';
            target.style.scrollSnapType = 'none';
            target.scrollTop = 0;
            return target.querySelectorAll('[data-jm-scroll-test]').length;
        },
        fillCards: function () {
            var inner = document.getElementById('feed-inner');
            if (!inner) return 0;
            inner.innerHTML = '';
            for (var i = 0; i < 10; i++) {
                var card = document.createElement('div');
                card.className = 'reel-card';
                card.dataset.jmScrollTest = '1';
                card.innerHTML = '<div class="feed-art" style="background:#26382f">' +
                    '<span>封面 ' + (i + 1) + '</span></div>' +
                    '<div style="min-height:42px">发现测试 ' + (i + 1) + '</div>';
                inner.appendChild(card);
            }
            var stage = document.getElementById('feed-stage');
            stage.scrollTop = 0;
            return inner.querySelectorAll('.reel-card').length;
        },
        scrollTo: function (targetSelector, value) {
            var target = document.querySelector(targetSelector);
            if (!target) return null;
            target.style.scrollBehavior = 'auto';
            target.style.scrollSnapType = 'none';
            target.scrollTop = value;
            return target.scrollTop;
        },
        waitSettled: function (pageId, expectedTarget) {
            return new Promise(function (resolve) {
                var page = document.getElementById(pageId);
                var start = performance.now();
                var targetAt = null;
                var maxLag = 0;
                function check(now) {
                    var target = parseFloat(
                        page.getAttribute('data-jm-chrome-target-progress')) || 0;
                    var shown = parseFloat(
                        page.getAttribute('data-jm-chrome-progress')) || 0;
                    var smoothing = page.hasAttribute('data-jm-chrome-smoothing');
                    if (targetAt === null &&
                            Math.abs(target - expectedTarget) < 0.02) {
                        targetAt = now;
                    }
                    if (targetAt !== null) {
                        maxLag = Math.max(maxLag, target - shown);
                    }
                    if (targetAt !== null && !smoothing &&
                            Math.abs(target - shown) <= 0.002) {
                        resolve({
                            timeout: false,
                            totalMs: now - start,
                            convergenceMs: now - targetAt,
                            maxLag: maxLag,
                            target: target,
                            shown: shown,
                            smoothing: smoothing,
                        });
                        return;
                    }
                    if (now - start > 3500) {
                        resolve({
                            timeout: true,
                            totalMs: now - start,
                            convergenceMs: targetAt === null
                                ? null : now - targetAt,
                            maxLag: maxLag,
                            target: target,
                            shown: shown,
                            smoothing: smoothing,
                        });
                        return;
                    }
                    requestAnimationFrame(check);
                }
                requestAnimationFrame(check);
            });
        },
        measure: function (pageId, targetSelector) {
            var root = document.documentElement;
            var page = document.getElementById(pageId);
            var target = page.querySelector(targetSelector);
            var head = page.querySelector(':scope > .page-head');
            var nav = document.getElementById('tabbar');
            var navBar = nav.querySelector('.pt-bar');
            var topEls = Array.prototype.slice.call(page.querySelectorAll(
                '.page-head, .seg-wrap, .search-head, .banner, ' +
                '.oracle-result-tools, .discovery-filter-bar'
            )).filter(this.visible);
            var topBottom = 0;
            topEls.forEach(function (el) {
                topBottom = Math.max(topBottom, el.getBoundingClientRect().bottom);
            });
            var filters = Array.prototype.slice.call(
                page.querySelectorAll('.discovery-filter-bar')).filter(this.visible);
            var filter = filters[0] || null;
            var footers = Array.prototype.slice.call(
                page.querySelectorAll('.page-foot')).filter(this.visible);
            var footer = footers[0] || null;
            var seg = null;
            var segEls = Array.prototype.slice.call(page.querySelectorAll('.seg'));
            for (var si = 0; si < segEls.length; si++) {
                if (this.visible(segEls[si]) && !target.contains(segEls[si])) {
                    seg = segEls[si];
                    break;
                }
            }
            var targetRect = target.getBoundingClientRect();
            var headRect = head.getBoundingClientRect();
            var host = target.closest('#feed-pane-feed .feed-stage-shell') || target;
            var navRect = nav.getBoundingClientRect();
            var navBarRect = navBar.getBoundingClientRect();
            var footerRect = footer ? footer.getBoundingClientRect() : null;
            var filterRect = filter ? filter.getBoundingClientRect() : null;
            var topRect = topEls[0] ? topEls[0].getBoundingClientRect() : null;
            var first = this.firstContent(target);
            var firstRect = first ? first.getBoundingClientRect() : null;
            var rows = Array.prototype.slice.call(
                target.querySelectorAll('[data-jm-scroll-test]'));
            var lastRow = rows.length ? rows[rows.length - 1] : null;
            var lastRect = lastRow ? lastRow.getBoundingClientRect() : null;
            var lastButton = lastRow ? lastRow.querySelector('button') : null;
            var lastButtonRect = lastButton ? lastButton.getBoundingClientRect() : null;
            var cs = getComputedStyle(target);
            var headerStyle = this.pickStyle(head);
            var navStyle = this.pickStyle(navBar);
            var footerStyle = footer ? this.pickStyle(footer) : null;
            var filterStyle = filter ? this.pickStyle(filter) : null;
            var segStyle = seg ? this.pickStyle(seg) : null;
            var gapHit = false;
            var gapHitElement = '';
            if (filter) {
                var fields = filter.querySelectorAll('.field');
                if (fields.length >= 2) {
                    var a = fields[0].getBoundingClientRect();
                    var b = fields[1].getBoundingClientRect();
                    var hit = document.elementFromPoint(
                        (a.right + b.left) / 2,
                        (a.top + a.bottom) / 2
                    );
                    gapHit = !!(hit && hit.closest &&
                        hit.closest('.discovery-filter-bar') === filter);
                    gapHitElement = hit ? (hit.className || hit.tagName) : '';
                }
            }
            return {
                active: Array.from(document.querySelectorAll('.page'))
                    .filter(function (el) { return !el.classList.contains('hidden'); })
                    .map(function (el) { return el.id; }),
                viewportWidth: innerWidth,
                viewportHeight: innerHeight,
                pageWidth: document.documentElement.scrollWidth,
                target: {
                    top: targetRect.top,
                    bottom: targetRect.bottom,
                    height: targetRect.height,
                    paddingTop: parseFloat(cs.paddingTop) || 0,
                    paddingBottom: parseFloat(cs.paddingBottom) || 0,
                    scrollPaddingTop: parseFloat(cs.scrollPaddingTop) || 0,
                    scrollPaddingBottom: parseFloat(cs.scrollPaddingBottom) || 0,
                    scrollHeight: target.scrollHeight,
                    clientHeight: target.clientHeight,
                    isolation: getComputedStyle(host).isolation,
                },
                top: {
                    maxBottom: topBottom,
                    firstTop: topRect ? topRect.top : 0,
                    headerTop: headRect.top,
                    headerBottom: headRect.bottom,
                    transforms: topEls.map(this.translateY.bind(this)),
                },
                header: {
                    top: headRect.top,
                    bottom: headRect.bottom,
                    height: headRect.height,
                    style: headerStyle,
                    transformY: this.translateY(head),
                    zIndex: getComputedStyle(head).zIndex,
                },
                seg: seg ? { style: segStyle } : null,
                filter: filter ? {
                    top: filterRect.top,
                    bottom: filterRect.bottom,
                    left: filterRect.left,
                    right: filterRect.right,
                    style: filterStyle,
                    zIndex: getComputedStyle(filter).zIndex,
                    transformY: this.translateY(filter),
                    gapHit: gapHit,
                    gapHitElement: gapHitElement,
                } : null,
                footer: footer ? {
                    top: footerRect.top,
                    bottom: footerRect.bottom,
                    height: footerRect.height,
                    position: getComputedStyle(footer).position,
                    zIndex: getComputedStyle(footer).zIndex,
                    style: footerStyle,
                    transformY: this.translateY(footer),
                    buttons: Array.from(footer.querySelectorAll('button'))
                        .map(function (button) {
                            var r = button.getBoundingClientRect();
                            return { top: r.top, bottom: r.bottom, height: r.height };
                        }),
                } : null,
                nav: {
                    top: navRect.top,
                    bottom: navRect.bottom,
                    height: navRect.height,
                    barTop: navBarRect.top,
                    barBottom: navBarRect.bottom,
                    containerPointerEvents: getComputedStyle(nav).pointerEvents,
                    barPointerEvents: getComputedStyle(navBar).pointerEvents,
                    style: navStyle,
                    transformY: this.translateY(nav),
                    visibility: getComputedStyle(nav).visibility,
                    opacity: getComputedStyle(nav).opacity,
                },
                first: firstRect ? {
                    top: firstRect.top,
                    bottom: firstRect.bottom,
                    height: firstRect.height,
                    className: first.className,
                } : null,
                last: lastRect ? {
                    top: lastRect.top,
                    bottom: lastRect.bottom,
                    button: lastButtonRect ? {
                        top: lastButtonRect.top,
                        bottom: lastButtonRect.bottom,
                    } : null,
                } : null,
                progress: parseFloat(page.getAttribute('data-jm-chrome-progress')) || 0,
                targetProgress: parseFloat(
                    page.getAttribute('data-jm-chrome-target-progress')) || 0,
                smoothing: page.hasAttribute('data-jm-chrome-smoothing'),
                topDistance: parseFloat(page.getAttribute('data-jm-top-distance')) || 0,
                bottomDistance: parseFloat(page.getAttribute('data-jm-bottom-distance')) || 0,
        };
        },
    };
`;

async function showPage(page, width, height) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 3, mobile: true,
    });
    await sleep(120);
    await cdp.evaluate(`window.JMNavBridge.switchTab(${JSON.stringify(page.tab)})`);
    await sleep(240);
    if (page.feedTab) {
        await cdp.evaluate(`
            document.querySelector(
                '#feed-tabs .seg-btn[data-feed-tab="${page.feedTab}"]'
            ).click();
        `);
        await sleep(140);
    } else if (page.page === 'page-feed') {
        await cdp.evaluate(`
            document.querySelector(
                '#feed-tabs .seg-btn[data-feed-tab="feed"]'
            ).click();
        `);
        await sleep(140);
    }
    if (page.feedCards) {
        await cdp.evaluate('window.__jmScrollProbe.fillCards()');
    } else {
        const count = await cdp.evaluate(
            `window.__jmScrollProbe.fillRows(${JSON.stringify(page.target)}, 18)`);
        assert.equal(count, 18, JSON.stringify({ page: page.key, count }));
    }
    await sleep(260);
}

async function measure(page) {
    return cdp.evaluate(
        `window.__jmScrollProbe.measure(${JSON.stringify(page.page)}, ` +
        `${JSON.stringify(page.target)})`);
}

async function waitChromeSettled(page, expectedTarget) {
    const result = await cdp.evaluate(
        `window.__jmScrollProbe.waitSettled(${JSON.stringify(page.page)}, ` +
        `${expectedTarget})`);
    assert.equal(
        result.timeout,
        false,
        JSON.stringify({ page: page.key, expectedTarget, result }),
    );
    return result;
}

function assertMaterials(data, page) {
    const header = data.header.style;
    assert.equal(data.header.zIndex, '5', JSON.stringify(data));
    assert(header.background.includes('0.56'), JSON.stringify(data));
    assert(header.backdrop.includes('blur(22px)'), JSON.stringify(data));
    assert(header.backdrop.includes('saturate(1.8)'), JSON.stringify(data));
    assert(data.nav.style.background === header.background, JSON.stringify(data));
    assert(data.nav.style.backdrop === header.backdrop, JSON.stringify(data));
    assert.equal(data.nav.containerPointerEvents, 'none', JSON.stringify(data));
    assert.equal(data.nav.barPointerEvents, 'auto', JSON.stringify(data));
    if (data.seg) {
        assert.equal(data.seg.style.background, header.background, JSON.stringify(data));
        assert.equal(data.seg.style.backdrop, header.backdrop, JSON.stringify(data));
    }
    if (data.filter) {
        assert.equal(data.filter.style.background, header.background, JSON.stringify(data));
        assert.equal(data.filter.style.backdrop, header.backdrop, JSON.stringify(data));
        assert(data.filter.style.borderRadius.includes('22px'), JSON.stringify(data));
        assert.equal(data.filter.zIndex, '4', JSON.stringify(data));
        assert(data.filter.gapHit, JSON.stringify(data));
    }
    if (data.footer) {
        assert.equal(data.footer.style.background, header.background, JSON.stringify(data));
        assert.equal(data.footer.style.backdrop, header.backdrop, JSON.stringify(data));
        assert(data.footer.style.borderRadius.includes('28px'), JSON.stringify(data));
        assert.equal(data.footer.position, 'absolute', JSON.stringify(data));
        assert.equal(data.footer.zIndex, '6', JSON.stringify(data));
    }
    assert(data.pageWidth === data.viewportWidth, JSON.stringify({
        page: page.key, width: data.viewportWidth,
        pageWidth: data.pageWidth,
    }));
    assert(data.target.isolation === 'isolate', JSON.stringify(data));
    assert(data.target.paddingTop > 0, JSON.stringify(data));
    assert(data.target.paddingBottom > 0, JSON.stringify(data));
    assert(data.first, JSON.stringify(data));
    assert(
        data.first.top >= data.top.maxBottom - 0.5,
        JSON.stringify({ page: page.key, first: data.first, top: data.top }),
    );
}

async function checkPageAtViewport(page, width, height) {
    await showPage(page, width, height);
    const top = await measure(page);
    const restingSafeTop = top.footer ? top.footer.top : top.nav.top;
    assertMaterials(top, page);
    assert.equal(top.progress, 0, JSON.stringify({ page: page.key, top }));
    assert(Math.abs(top.header.transformY) < 0.6, JSON.stringify({
        page: page.key, top,
    }));
    assert(Math.abs(top.nav.transformY) < 0.6, JSON.stringify({
        page: page.key, top,
    }));
    if (top.footer) {
        assert(top.footer.top > top.target.top, JSON.stringify({
            page: page.key, top,
        }));
        assert(top.target.bottom > top.footer.top, JSON.stringify({
            page: page.key, top,
        }));
        assert(top.footer.bottom <= top.nav.top - 8, JSON.stringify({
            page: page.key, top,
        }));
        assert(top.nav.barTop - top.footer.bottom >= 8, JSON.stringify({
            page: page.key, top,
        }));
        top.footer.buttons.forEach((button) => {
            assert(button.bottom <= top.nav.top - 8, JSON.stringify({
                page: page.key, top, button,
            }));
        });
    }
    assert(top.target.bottom > top.nav.top, JSON.stringify({
        page: page.key, top,
    }));

    if (!page.feedCards) {
        await cdp.evaluate(
            `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, 1e9)`);
        await sleep(180);
        const bottom = await measure(page);
        assert(bottom.last, JSON.stringify({ page: page.key, bottom }));
        const lastBottom = bottom.last.button
            ? bottom.last.button.bottom : bottom.last.bottom;
        assert(
            lastBottom <= restingSafeTop - 8,
            JSON.stringify({
                page: page.key, width,
                lastBottom, restingSafeTop,
                footer: bottom.footer, nav: bottom.nav,
            }),
        );
    }

    if (!page.feedCards) {
        await cdp.evaluate(
            `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, 0)`);
        await sleep(120);
        const reset = await measure(page);
        assert.equal(reset.progress, 0, JSON.stringify({ page: page.key, reset }));
    }
}

async function checkContinuousCollapse(page, width, height) {
    await showPage(page, width, height);
    const top = await measure(page);
    const reference = Math.max(1, top.topDistance, top.bottomDistance);
    const fullDistance = reference / CHROME_SENSITIVITY;
    assert(
        fullDistance > reference * 1.3 && fullDistance < reference * 1.4,
        JSON.stringify({ page: page.key, reference, fullDistance }),
    );
    assert(top.topDistance > 0 && top.bottomDistance > 0, JSON.stringify(top));
    assert.equal(top.smoothing, false, JSON.stringify(top));

    // 旧版完整收起距离现在只到约 72%，需要多滚动约 39%。
    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${reference})`);
    const scaledSettle = await waitChromeSettled(page, CHROME_SENSITIVITY);
    const scaled = await measure(page);
    assert(
        Math.abs(scaled.targetProgress - CHROME_SENSITIVITY) < 0.02,
        JSON.stringify({ page: page.key, reference, fullDistance, scaled }),
    );
    assert(
        Math.abs(scaled.progress - scaled.targetProgress) <= 0.002,
        JSON.stringify({ page: page.key, scaled }),
    );
    assert(scaled.progress > 0.65 && scaled.progress < 0.8, JSON.stringify({
        page: page.key, scaled,
    }));
    assert(scaledSettle.maxLag > 0.05, JSON.stringify({
        page: page.key, scaledSettle,
    }));
    assert(
        scaledSettle.convergenceMs > 150 && scaledSettle.convergenceMs < 350,
        JSON.stringify({ page: page.key, scaledSettle }),
    );
    assert(
        Math.abs(scaled.header.transformY + scaled.progress * scaled.topDistance) < 1,
        JSON.stringify({ page: page.key, scaled }),
    );

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance * 0.5})`);
    await waitChromeSettled(page, 0.5);
    const half = await measure(page);
    assert(half.progress > 0.48 && half.progress < 0.52, JSON.stringify({
        page: page.key, reference, half,
    }));
    assert(
        Math.abs(half.header.transformY + half.progress * half.topDistance) < 1,
        JSON.stringify({ page: page.key, half }),
    );
    if (half.filter) {
        assert(
            Math.abs(half.filter.transformY - half.header.transformY) < 0.6,
            JSON.stringify({ page: page.key, half }),
        );
    }
    assert(
        Math.abs(half.nav.transformY - half.progress * half.bottomDistance) < 1,
        JSON.stringify({ page: page.key, half }),
    );
    if (half.footer) {
        assert(
            Math.abs(half.footer.transformY - half.nav.transformY) < 0.6,
            JSON.stringify({ page: page.key, half }),
        );
    }
    assert(half.nav.top < height && half.nav.bottom > 0, JSON.stringify({
        page: page.key, half,
    }));
    assert(half.top.maxBottom > 0, JSON.stringify({ page: page.key, half }));

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance})`);
    await waitChromeSettled(page, 1);
    const full = await measure(page);
    assert(full.progress > 0.998, JSON.stringify({ page: page.key, full }));
    assert(full.targetProgress > 0.998, JSON.stringify({ page: page.key, full }));
    assert.equal(full.smoothing, false, JSON.stringify({ page: page.key, full }));
    assert(full.nav.top >= height - 1, JSON.stringify({ page: page.key, full }));
    if (full.footer) {
        assert(
            Math.abs(full.footer.transformY - full.bottomDistance) < 1,
            JSON.stringify({ page: page.key, full }),
        );
    }
    assert(full.top.maxBottom <= 0.5, JSON.stringify({ page: page.key, full }));
    await sleep(220);
    const stable = await measure(page);
    assert.equal(stable.smoothing, false, JSON.stringify({
        page: page.key, stable,
    }));
    assert(
        Math.abs(stable.header.transformY - full.header.transformY) < 0.1,
        JSON.stringify({ page: page.key, full, stable }),
    );

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance * 0.5})`);
    await waitChromeSettled(page, 0.5);
    const reverseHalf = await measure(page);
    assert(reverseHalf.progress > 0.48 && reverseHalf.progress < 0.52, JSON.stringify({
        page: page.key, reverseHalf,
    }));
    assert(reverseHalf.nav.top < height && reverseHalf.nav.bottom > 0, JSON.stringify({
        page: page.key, reverseHalf,
    }));

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, 0)`);
    await sleep(80);
    const restored = await measure(page);
    assert.equal(restored.progress, 0, JSON.stringify({ page: page.key, restored }));
    assert.equal(restored.targetProgress, 0, JSON.stringify({
        page: page.key, restored,
    }));
    assert.equal(restored.smoothing, false, JSON.stringify({
        page: page.key, restored,
    }));
    assert(Math.abs(restored.header.transformY) < 0.6, JSON.stringify({
        page: page.key, restored,
    }));
    assert(Math.abs(restored.nav.transformY) < 0.6, JSON.stringify({
        page: page.key, restored,
    }));
}

async function checkLibraryActionBar() {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
    });
    await sleep(120);
    await cdp.evaluate("window.JMNavBridge.switchTab('library')");
    await sleep(200);
    await cdp.evaluate(`window.jmOnEvent(JSON.stringify({
        kind: 'library',
        items: [{
            id: '1', idText: 'JM1', title: '书架操作栏测试',
            format: 'PDF', pageCount: 10, sizeText: '1 MB', dateText: '今天'
        }]
    }))`);
    await sleep(220);
    await cdp.evaluate("document.getElementById('btn-lib-manage').click()");
    await sleep(180);
    const count = await cdp.evaluate(
        "window.__jmScrollProbe.fillRows('#page-library .page-scroll', 18)");
    assert.equal(count, 18);
    await sleep(240);
    const page = {
        key: 'library-manage',
        page: 'page-library',
        target: '#page-library .page-scroll',
    };
    const top = await measure(page);
    assertMaterials(top, page);
    assert(top.footer, JSON.stringify(top));
    assert(top.footer.bottom <= top.nav.top - 8, JSON.stringify(top));
    const restingSafeTop = top.footer.top;
    await cdp.evaluate(
        "window.__jmScrollProbe.scrollTo('#page-library .page-scroll', 1e9)");
    await sleep(160);
    const bottom = await measure(page);
    assert(bottom.last, JSON.stringify(bottom));
    assert(
        bottom.last.button.bottom <= restingSafeTop - 8,
        JSON.stringify({ top, bottom }),
    );
    await cdp.evaluate(
        "window.__jmScrollProbe.scrollTo('#page-library .page-scroll', 0)");
    await sleep(120);
    await cdp.evaluate("document.getElementById('btn-lib-exit-manage').click()");
    await sleep(100);
}

async function oracleChromeMetrics() {
    return cdp.evaluate(`(() => {
        const page = document.getElementById('page-oracle');
        const nav = document.getElementById('tabbar');
        const navBar = nav.querySelector('.pt-bar');
        const tools = document.getElementById('oracle-result-tools');
        const composer = page.querySelector('.oracle-composer');
        const scroll = page.querySelector('.page-scroll');
        const row = page.querySelector('.oracle-input-row');
        const input = document.getElementById('oracle-input');
        const send = document.getElementById('btn-oracle-send');
        const toggle = document.getElementById('btn-oracle-results-toggle');
        function rect(el) {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return {
                top: r.top,
                bottom: r.bottom,
                height: r.height,
                width: r.width,
                display: cs.display,
                visibility: cs.visibility,
                opacity: Number(cs.opacity),
                transformY: window.__jmScrollProbe.translateY(el),
                position: cs.position,
                pointerEvents: cs.pointerEvents,
                background: cs.backgroundColor,
                backdrop: cs.backdropFilter,
                boxShadow: cs.boxShadow,
            };
        }
        function hitInside(el) {
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(
                (r.left + r.right) / 2,
                (r.top + r.bottom) / 2
            );
            return !!(hit && hit.closest &&
                hit.closest('.oracle-input-row, .oracle-result-tools'));
        }
        const rowRect = row.getBoundingClientRect();
        const gapY = rowRect.top - 14;
        const gapElement = document.elementFromPoint(innerWidth / 2, gapY);
        return {
            viewportHeight: innerHeight,
            progress: parseFloat(
                page.getAttribute('data-jm-chrome-progress')
            ) || 0,
            targetProgress: parseFloat(
                page.getAttribute('data-jm-chrome-target-progress')
            ) || 0,
            nav: rect(nav),
            navBar: rect(navBar),
            composer: rect(composer),
            row: Object.assign(rect(row), { hit: hitInside(input) }),
            input: Object.assign(rect(input), { hit: hitInside(input) }),
            send: Object.assign(rect(send), { hit: hitInside(send) }),
            tools: Object.assign(rect(tools), { hit: hitInside(toggle) }),
            scroll: rect(scroll),
            scrollTop: scroll.scrollTop,
            gapUnderComposer: !!(gapElement && gapElement.closest &&
                gapElement.closest('.page-scroll') &&
                !gapElement.closest('.oracle-composer')),
            toolsTestY: page.getAttribute('data-jm-oracle-tools-y'),
            toolsTestRest: page.getAttribute('data-jm-oracle-tools-rest'),
            toolsTestSticky: page.getAttribute('data-jm-oracle-tools-sticky-top'),
        };
    })()`);
}

async function checkOracleChrome(width, height) {
    const page = {
        key: 'oracle',
        page: 'page-oracle',
        tab: 'oracle',
        target: '#page-oracle .page-scroll',
    };
    await showPage(page, width, height);
    await cdp.evaluate(`
        document.getElementById('oracle-result-tools').classList.remove('hidden');
        document.querySelector('#page-oracle .page-scroll').style.scrollBehavior = 'auto';
    `);
    await sleep(300);

    const top = await measure(page);
    const rest = await oracleChromeMetrics();
    assert.equal(top.progress, 0, JSON.stringify({ page, top }));
    assert(rest.tools.height > 0 && rest.tools.visibility !== 'hidden',
        JSON.stringify({ page, rest }));
    assert(rest.tools.hit, JSON.stringify({ page, rest }));
    assert(rest.row.height >= 44, JSON.stringify({ page, rest }));
    assert(rest.row.hit, JSON.stringify({ page, rest }));
    assert(rest.row.bottom < rest.nav.top, JSON.stringify({ page, rest }));
    assert.equal(rest.composer.position, 'absolute', JSON.stringify({ page, rest }));
    assert.equal(rest.composer.pointerEvents, 'none', JSON.stringify({ page, rest }));
    assert.equal(rest.row.pointerEvents, 'none', JSON.stringify({ page, rest }));
    assert.equal(rest.row.background, 'rgba(0, 0, 0, 0)', JSON.stringify({
        page, rest,
    }));
    assert.equal(rest.row.backdrop, 'none', JSON.stringify({
        page, rest,
    }));
    assert.equal(rest.row.boxShadow, 'none', JSON.stringify({ page, rest }));
    assert.equal(rest.input.pointerEvents, 'auto', JSON.stringify({ page, rest }));
    assert.equal(rest.send.pointerEvents, 'auto', JSON.stringify({ page, rest }));
    assert(rest.input.hit && rest.send.hit, JSON.stringify({ page, rest }));
    assert.equal(rest.input.background, rest.navBar.background, JSON.stringify({
        page, rest,
    }));
    assert.equal(rest.input.backdrop, rest.navBar.backdrop, JSON.stringify({
        page, rest,
    }));
    assert.equal(rest.send.background, rest.navBar.background, JSON.stringify({
        page, rest,
    }));
    assert.equal(rest.send.backdrop, rest.navBar.backdrop, JSON.stringify({
        page, rest,
    }));
    assert(rest.input.backdrop.includes('blur(22px)'),
        JSON.stringify({ page, rest }));
    assert(rest.scroll.bottom >= height - 0.5, JSON.stringify({ page, rest }));

    const reference = Math.max(1, top.topDistance, top.bottomDistance);
    const fullDistance = reference / CHROME_SENSITIVITY;
    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ` +
        `${fullDistance * 0.5})`);
    await waitChromeSettled(page, 0.5);
    const half = await oracleChromeMetrics();
    assert(Math.abs(half.row.transformY - half.nav.transformY) < 1,
        JSON.stringify({ page, half }));
    assert(half.row.bottom > rest.row.bottom + 20,
        JSON.stringify({ page, rest, half }));
    assert(half.tools.top >= 7.5 && half.tools.hit,
        JSON.stringify({ page, half }));

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ` +
        `${fullDistance})`);
    await waitChromeSettled(page, 1);
    const full = await oracleChromeMetrics();
    assert(full.nav.top >= height - 1, JSON.stringify({ page, full }));
    assert(Math.abs(full.row.transformY - full.nav.transformY) < 1,
        JSON.stringify({ page, full }));
    assert(
        full.viewportHeight - full.row.bottom >= 7.5 &&
        full.viewportHeight - full.row.bottom <= 12,
        JSON.stringify({ page, full }),
    );
    assert(full.row.visibility !== 'hidden' && full.row.opacity > 0.99,
        JSON.stringify({ page, full }));
    assert(full.row.hit, JSON.stringify({ page, full }));
    assert(full.gapUnderComposer, JSON.stringify({ page, full }));
    assert(Math.abs(full.tools.top - 8) < 1.5,
        JSON.stringify({ page, rest, full }));
    assert(full.tools.height > 0 && full.tools.visibility !== 'hidden',
        JSON.stringify({ page, full }));
    assert(full.tools.hit, JSON.stringify({ page, full }));
    assert(full.toolsTestY && full.toolsTestRest && full.toolsTestSticky,
        JSON.stringify({ page, full }));

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ` +
        `${fullDistance * 0.5})`);
    await waitChromeSettled(page, 0.5);
    const reverse = await oracleChromeMetrics();
    assert(Math.abs(reverse.row.transformY - reverse.nav.transformY) < 1,
        JSON.stringify({ page, reverse }));
    assert(reverse.row.transformY < full.row.transformY - 20,
        JSON.stringify({ page, full, reverse }));
    assert(reverse.tools.top >= 7.5 && reverse.tools.top > full.tools.top,
        JSON.stringify({ page, full, reverse }));

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, 0)`);
    await sleep(100);
    const restored = await oracleChromeMetrics();
    assert.equal(restored.progress, 0, JSON.stringify({ page, restored }));
    assert(Math.abs(restored.row.transformY) < 0.6,
        JSON.stringify({ page, restored }));
    assert(Math.abs(restored.tools.top - rest.tools.top) < 1,
        JSON.stringify({ page, rest, restored }));
}

async function checkDynamicFilterHeight() {
    const page = PAGES.find((item) => item.key === 'discover-week');
    await showPage(page, 390, 844);
    const before = await measure(page);
    const oldLabel = await cdp.evaluate(`(() => {
        const label = document.querySelector(
            '#feed-pane-week .discovery-filter-bar .field > label');
        const old = label.textContent;
        label.textContent = '期数'.repeat(40);
        label.style.whiteSpace = 'normal';
        label.style.display = 'block';
        return old;
    })()`);
    await sleep(320);
    const after = await measure(page);
    assert(after.filter, JSON.stringify(after));
    assert(after.filter.bottom > before.filter.bottom + 2, JSON.stringify({
        before, after,
    }));
    assert(after.topDistance > before.topDistance + 2, JSON.stringify({
        before, after,
    }));
    assert(
        after.target.paddingTop > before.target.paddingTop + 2,
        JSON.stringify({ before, after }),
    );
    assert(
        after.first.top >= after.top.maxBottom - 0.5,
        JSON.stringify({ before, after }),
    );
    await cdp.evaluate(`
        (() => {
            const label = document.querySelector(
                '#feed-pane-week .discovery-filter-bar .field > label');
            label.textContent = ${JSON.stringify(oldLabel)};
            label.style.removeProperty('white-space');
            label.style.removeProperty('display');
        })()
    `);
    await sleep(240);
    const restored = await measure(page);
    assert(
        Math.abs(restored.filter.bottom - before.filter.bottom) < 1.5,
        JSON.stringify({ before, restored }),
    );
}

async function checkFeedSnap(width, height) {
    const page = PAGES.find((item) => item.key === 'discover-feed');
    await showPage(page, width, height);
    const base = await cdp.evaluate(`(() => {
        const stage = document.getElementById('feed-stage');
        const card = stage.querySelector('.reel-card');
        const ss = getComputedStyle(stage);
        const cs = getComputedStyle(card);
        return {
            snapType: ss.scrollSnapType,
            behavior: ss.scrollBehavior,
            stop: cs.scrollSnapStop,
            align: cs.scrollSnapAlign,
            height: card.getBoundingClientRect().height,
            scrollHeight: stage.scrollHeight,
            clientHeight: stage.clientHeight,
            paddingTop: parseFloat(ss.paddingTop) || 0,
            paddingBottom: parseFloat(ss.paddingBottom) || 0,
        };
    })()`);
    assert.equal(base.snapType, 'y mandatory', JSON.stringify(base));
    assert.equal(base.behavior, 'smooth', JSON.stringify(base));
    assert.equal(base.stop, 'normal', JSON.stringify(base));
    assert.equal(base.align, 'start', JSON.stringify(base));
    assert(Math.abs(
        base.height - (base.clientHeight - base.paddingTop - base.paddingBottom)
    ) < 1, JSON.stringify(base));

    async function place(fraction) {
        await cdp.evaluate(`(() => {
            const stage = document.getElementById('feed-stage');
            stage.scrollTop = ${fraction} * ${base.height};
        })()`);
        await sleep(900);
        return cdp.evaluate(`(() => {
            const stage = document.getElementById('feed-stage');
            return { top: stage.scrollTop, ratio: stage.scrollTop / ${base.height} };
        })()`);
    }

    const mid = await place(0.5);
    assert(
        Math.abs(mid.ratio - Math.round(mid.ratio)) < 0.01,
        JSON.stringify({ base, mid }),
    );
    const nearBoundary = await place(0.75);
    assert(Math.abs(nearBoundary.ratio - 1) < 0.01, JSON.stringify({
        base, nearBoundary,
    }));
    const aligned = await cdp.evaluate(`(() => {
        const stage = document.getElementById('feed-stage');
        const cards = stage.querySelectorAll('.reel-card');
        const card = cards[0];
        const cardHeight = card.getBoundingClientRect().height;
        const index = Math.max(0, Math.min(
            cards.length - 1, Math.round(stage.scrollTop / cardHeight)));
        const target = cards[index];
        const sr = stage.getBoundingClientRect();
        const tr = target.getBoundingClientRect();
        const cs = getComputedStyle(stage);
        return {
            index: index,
            topDelta: tr.top - sr.top,
            bottomDelta: sr.bottom - tr.bottom,
            scrollPaddingTop: parseFloat(cs.scrollPaddingTop) || 0,
            scrollPaddingBottom: parseFloat(cs.scrollPaddingBottom) || 0,
        };
    })()`);
    assert(Math.abs(aligned.topDelta - aligned.scrollPaddingTop) < 2,
        JSON.stringify({ base, aligned }));
    assert(Math.abs(aligned.bottomDelta - aligned.scrollPaddingBottom) < 2,
        JSON.stringify({ base, aligned }));
    const beyond = await place(1.6);
    assert(
        Math.abs(beyond.ratio - Math.round(beyond.ratio)) < 0.01 &&
        beyond.ratio > 1,
        JSON.stringify({ base, beyond }),
    );
    const far = await place(2.4);
    assert(
        Math.abs(far.ratio - Math.round(far.ratio)) < 0.01 &&
        far.ratio >= 2,
        JSON.stringify({ base, far }),
    );
    await cdp.evaluate(`
        document.getElementById('feed-stage').scrollTo({
            top: 0,
            behavior: 'instant'
        })
    `);
    await sleep(700);
}

async function checkChromeGlassConsistency() {
    const page = PAGES.find((item) => item.key === 'discover-week');
    await showPage(page, 390, 844);
    await cdp.evaluate(`window.__jmGlassSnapshot = function () {
        var list = ${JSON.stringify(GLASS_SURFACES)};
        var surfaces = {};
        list.forEach(function (item) {
            var el = document.querySelector(item[1]);
            if (!el) { surfaces[item[0]] = null; return; }
            var cs = getComputedStyle(el);
            surfaces[item[0]] = {
                blur: cs.backdropFilter,
                webkitBlur: cs.getPropertyValue('-webkit-backdrop-filter'),
                background: cs.backgroundColor,
                opacity: cs.opacity,
                shadow: cs.boxShadow,
                border: cs.borderColor,
                borderWidth: cs.borderWidth,
                childBlurs: Array.from(el.querySelectorAll('*')).filter(function (child) {
                    return getComputedStyle(child).backdropFilter !== 'none';
                }).length,
            };
        });
        return {
            surfaces: surfaces,
            movingAttrCount: document.querySelectorAll('[data-jm-chrome-moving]').length,
            webkitSupported: !!(window.CSS &&
                CSS.supports('-webkit-backdrop-filter', 'blur(1px)')),
        };
    }`);
    const initial = await cdp.evaluate('window.__jmGlassSnapshot()');
    function assertGlass(snapshot, label) {
        assert.equal(snapshot.movingAttrCount, 0, JSON.stringify({
            label, snapshot,
        }));
        GLASS_SURFACES.forEach(([name]) => {
            const base = initial.surfaces[name];
            const current = snapshot.surfaces[name];
            assert(current, JSON.stringify({ label, snapshot, name }));
            assert(
                current.blur && current.blur !== 'none' &&
                current.blur.includes('blur('),
                JSON.stringify({ label, snapshot, name }),
            );
            // Chromium exposes only the standard property; when the prefixed
            // property is exposed, require the same live blur value.
            if (snapshot.webkitSupported) {
                assert(
                    current.webkitBlur && current.webkitBlur !== 'none' &&
                    current.webkitBlur.includes('blur('),
                    JSON.stringify({ label, snapshot, name }),
                );
                assert.equal(
                    current.webkitBlur, base.webkitBlur,
                    JSON.stringify({ label, snapshot, name }),
                );
            }
            assert.equal(current.childBlurs, 0, JSON.stringify({
                label, snapshot, name,
            }));
            assert.equal(current.blur, base.blur, JSON.stringify({
                label, snapshot, name,
            }));
            assert.equal(current.background, base.background, JSON.stringify({
                label, snapshot, name,
            }));
            assert.equal(current.opacity, base.opacity, JSON.stringify({
                label, snapshot, name,
            }));
            assert.equal(current.shadow, base.shadow, JSON.stringify({
                label, snapshot, name,
            }));
            assert.equal(current.border, base.border, JSON.stringify({
                label, snapshot, name,
            }));
            assert.equal(current.borderWidth, base.borderWidth, JSON.stringify({
                label, snapshot, name,
            }));
        });
    }
    assertGlass(initial, 'initial');

    const top = await measure(page);
    const reference = Math.max(1, top.topDistance, top.bottomDistance);
    const fullDistance = reference / CHROME_SENSITIVITY;
    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance * 0.5})`);
    const moving = await cdp.evaluate(`new Promise(function (resolve, reject) {
        var started = performance.now();
        (function check() {
            var pageEl = document.getElementById('page-feed');
            var progress = parseFloat(
                pageEl.getAttribute('data-jm-chrome-progress')) || 0;
            if (pageEl.hasAttribute('data-jm-chrome-smoothing') && progress > 0.05) {
                resolve(window.__jmGlassSnapshot());
                return;
            }
            if (performance.now() - started > 1500) {
                reject(new Error('moving glass state missed'));
                return;
            }
            requestAnimationFrame(check);
        })();
    })`);
    assertGlass(moving, 'moving');
    await waitChromeSettled(page, 0.5);
    const half = await cdp.evaluate('window.__jmGlassSnapshot()');
    assertGlass(half, 'half');

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance})`);
    await waitChromeSettled(page, 1);
    const full = await cdp.evaluate('window.__jmGlassSnapshot()');
    assertGlass(full, 'full');

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance * 0.5})`);
    const reboundMoving = await cdp.evaluate(`new Promise(function (resolve, reject) {
        var started = performance.now();
        (function check() {
            var pageEl = document.getElementById('page-feed');
            var progress = parseFloat(
                pageEl.getAttribute('data-jm-chrome-progress')) || 0;
            if (pageEl.hasAttribute('data-jm-chrome-smoothing') &&
                    progress > 0.5 && progress < 0.95) {
                resolve(window.__jmGlassSnapshot());
                return;
            }
            if (performance.now() - started > 1500) {
                reject(new Error('rebound glass state missed'));
                return;
            }
            requestAnimationFrame(check);
        })();
    })`);
    assertGlass(reboundMoving, 'rebound-moving');
    await waitChromeSettled(page, 0.5);
    const rebound = await cdp.evaluate('window.__jmGlassSnapshot()');
    assertGlass(rebound, 'rebound');

    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, 0)`);
    await waitChromeSettled(page, 0);
    const restored = await cdp.evaluate('window.__jmGlassSnapshot()');
    assertGlass(restored, 'restored');
    await sleep(260);
    const settled = await cdp.evaluate('window.__jmGlassSnapshot()');
    assertGlass(settled, 'settled');
}

async function checkResetEvents() {
    const page = PAGES.find((item) => item.key === 'discover-week');
    await showPage(page, 390, 844);
    const top = await measure(page);
    const reference = Math.max(1, top.topDistance, top.bottomDistance);
    const fullDistance = reference / CHROME_SENSITIVITY;
    async function primeFull() {
        await cdp.evaluate(
            `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, 0)`);
        await sleep(70);
        await cdp.evaluate(
            `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${fullDistance})`);
        await waitChromeSettled(page, 1);
        const state = await measure(page);
        assert(state.progress > 0.998, JSON.stringify(state));
        assert(state.smoothing === false, JSON.stringify(state));
    }
    async function assertReset() {
        const state = await measure(page);
        assert.equal(state.progress, 0, JSON.stringify(state));
        assert.equal(state.targetProgress, 0, JSON.stringify(state));
        assert.equal(state.smoothing, false, JSON.stringify(state));
        assert.equal(
            await cdp.evaluate(
                "document.querySelectorAll('[data-jm-chrome-moving]').length"),
            0,
            'unexpected chrome motion marker',
        );
    }

    await primeFull();

    await cdp.evaluate("document.getElementById('modal').classList.remove('hidden')");
    await sleep(120);
    await assertReset();
    await cdp.evaluate("document.getElementById('modal').classList.add('hidden')");
    await sleep(80);

    await primeFull();
    await cdp.evaluate(`
        document.body.appendChild(
            Object.assign(document.createElement('div'), { className: 'picker-overlay' })
        );
    `);
    await sleep(120);
    await assertReset();
    await cdp.evaluate("document.querySelector('.picker-overlay').remove()");
    await sleep(80);

    await primeFull();
    await cdp.evaluate("document.documentElement.classList.add('jm-ime-open')");
    await sleep(120);
    await assertReset();
    await cdp.evaluate("document.documentElement.classList.remove('jm-ime-open')");
    await sleep(80);

    await primeFull();
    await cdp.evaluate("document.getElementById('tabbar').setAttribute('data-search', '')");
    await sleep(120);
    await assertReset();
    await cdp.evaluate("document.getElementById('tabbar').removeAttribute('data-search')");
    await sleep(80);

    await primeFull();
    await cdp.evaluate("window.JMNavBridge.switchTab('home')");
    await sleep(200);
    const home = await measure(PAGES.find((item) => item.key === 'home'));
    assert.equal(home.progress, 0, JSON.stringify(home));
    assert.equal(home.targetProgress, 0, JSON.stringify(home));
    assert.equal(home.smoothing, false, JSON.stringify(home));
}

async function checkReducedMotion() {
    await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await sleep(100);
    const page = PAGES.find((item) => item.key === 'discover-week');
    await showPage(page, 390, 844);
    const top = await measure(page);
    const reference = Math.max(1, top.topDistance, top.bottomDistance);
    await cdp.evaluate(
        `window.__jmScrollProbe.scrollTo(${JSON.stringify(page.target)}, ${reference})`);
    await sleep(160);
    const reduced = await measure(page);
    assert.equal(reduced.progress, 0, JSON.stringify(reduced));
    assert(Math.abs(reduced.nav.transformY) < 0.6, JSON.stringify(reduced));
    assert(Math.abs(reduced.header.transformY) < 0.6, JSON.stringify(reduced));
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await sleep(100);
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
        source: 'window.Android = { call: function () {} }; window.__jmChromeTest = true;',
    });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(
            "document.readyState === 'complete' && !!window.JMNavBridge"),
        'Android page ready',
    );
    await cdp.evaluate(PROBE);

    for (const [width, height] of WIDTHS) {
        for (const page of PAGES) {
            await checkPageAtViewport(page, width, height);
        }
    }
    for (const viewport of EXTRA_VIEWPORTS) {
        for (const key of ['discover-week', 'home']) {
            await checkPageAtViewport(
                PAGES.find((item) => item.key === key),
                viewport.width,
                viewport.height,
            );
        }
    }
    for (const [width, height] of WIDTHS) {
        await checkContinuousCollapse(
            PAGES.find((item) => item.key === 'discover-week'),
            width,
            height,
        );
    }
    await checkContinuousCollapse(
        PAGES.find((item) => item.key === 'home'),
        390,
        844,
    );
    await checkLibraryActionBar();
    for (const [width, height] of WIDTHS) {
        await checkOracleChrome(width, height);
    }
    await checkDynamicFilterHeight();
    for (const [width, height] of WIDTHS) {
        await checkFeedSnap(width, height);
    }
    await checkChromeGlassConsistency();
    await checkResetEvents();
    await checkReducedMotion();
    console.log('EDGE_SCROLL_CHROME_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
