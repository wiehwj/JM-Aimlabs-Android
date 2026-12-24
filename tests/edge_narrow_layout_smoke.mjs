import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9335;
const profile = mkdtempSync(join(tmpdir(), 'jm-narrow-layout-'));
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
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 374, height: 794, deviceScaleFactor: 3.25, mobile: true,
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: 'window.Android = { call: function () {} };',
    });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(`
            document.readyState === 'complete' &&
            !!document.querySelector('#page-home .page-head') &&
            !!window.JMNavBridge
        `),
        'Android page ready',
    );

    const home = await cdp.evaluate(`(() => {
        const box = (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        const head = document.querySelector('#page-home .page-head');
        const title = head.querySelector('.page-title');
        const refresh = document.getElementById('btn-home-refresh');
        const quick = document.querySelector('#home-quick');
        const scroll = document.querySelector('#page-home .page-scroll');
        const body = document.getElementById('home-body');
        return {
            head: box(head),
            title: box(title),
            refresh: box(refresh),
            headerButtonCount: head.querySelectorAll('button').length,
            quick: box(quick),
            quickButtons: Array.from(quick.children).map(box),
            body: box(body),
            scroll: {
                ...box(scroll),
                clientWidth: scroll.clientWidth,
                offsetWidth: scroll.offsetWidth
            }
        };
    })()`);
    assert(home.head.height <= 72, JSON.stringify(home));
    assert.equal(home.headerButtonCount, 0, JSON.stringify(home));
    assert(
        Math.abs(
            (home.title.y + home.title.height / 2) -
            (home.refresh.y + home.refresh.height / 2),
        ) < 2,
        JSON.stringify(home),
    );
    assert(home.refresh.width >= 45.5 && home.refresh.width <= 46.5,
        JSON.stringify(home.refresh));
    assert(home.refresh.height >= 45.5 && home.refresh.height <= 46.5,
        JSON.stringify(home.refresh));
    const refreshRightInset =
        (home.head.x + home.head.width) - (home.refresh.x + home.refresh.width);
    assert(refreshRightInset >= 14 && refreshRightInset <= 18,
        JSON.stringify({ refreshRightInset, refresh: home.refresh, head: home.head }));
    assert(home.quickButtons.length === 5,
        JSON.stringify(home.quickButtons));
    assert(home.quickButtons.every((button) =>
        button.width >= 45.5 && button.width <= 46.5 &&
        button.height >= 45.5 && button.height <= 46.5),
        JSON.stringify(home.quickButtons));
    assert(home.quick.width >= 260 && home.quick.width <= 280,
        JSON.stringify(home.quick));
    assert(home.quick.x - home.body.x >= 10 &&
        home.body.x + home.body.width - (home.quick.x + home.quick.width) >= 10,
        JSON.stringify({ quick: home.quick, body: home.body }));
    assert(
        Math.abs(
            (home.quick.x + home.quick.width / 2) -
            (home.body.x + home.body.width / 2)) < 1,
        JSON.stringify({ quick: home.quick, body: home.body }),
    );

    await cdp.evaluate(`(() => {
        window.JMNavBridge.switchTab('library');
        window.jmOnEvent(JSON.stringify({
            kind: 'library',
            items: [{
                id: '1', idText: 'JM1', title: '测试书目',
                format: 'PDF', pageCount: 10, sizeText: '1 MB',
                dateText: '今天'
            }]
        }));
        document.getElementById('btn-lib-manage').click();
    })()`);
    await sleep(220);

    const manage = await cdp.evaluate(`(() => {
        const box = (el) => {
            const r = el.getBoundingClientRect();
            return {
                x: r.x, y: r.y, width: r.width, height: r.height,
                clientWidth: el.clientWidth, scrollWidth: el.scrollWidth
            };
        };
        const bar = document.getElementById('lib-batch-bar');
        const nav = document.getElementById('tabbar');
        const manageBtn = document.getElementById('btn-lib-manage');
        const page = document.querySelector('#page-library');
        const head = page.querySelector('.page-head');
        const list = document.getElementById('library-list');
        const scroll = page.querySelector('.page-scroll');
        return {
            bar: box(bar),
            nav: box(nav),
            head: box(head),
            list: box(list),
            scroll: {
                ...box(scroll),
                clientWidth: scroll.clientWidth,
                offsetWidth: scroll.offsetWidth
            },
            buttons: Array.from(bar.querySelectorAll('.btn')).map((button) => ({
                ...box(button),
                text: button.textContent,
                whiteSpace: getComputedStyle(button).whiteSpace
            })),
            manageDisplay: getComputedStyle(manageBtn).display,
            pageWidth: document.documentElement.scrollWidth,
            viewportWidth: innerWidth
        };
    })()`);
    assert.equal(manage.manageDisplay, 'none', JSON.stringify(manage));
    assert(manage.bar.height <= 70, JSON.stringify(manage));
    assert(manage.nav.y - (manage.bar.y + manage.bar.height) >= 10, JSON.stringify(manage));
    assert.equal(manage.pageWidth, manage.viewportWidth, JSON.stringify(manage));
    assert(
        Math.abs((manage.list.x + manage.list.width) - (manage.head.x + manage.head.width)) < 1,
        JSON.stringify(manage),
    );
    assert(
        Math.abs(manage.list.x - manage.head.x) < 1,
        JSON.stringify(manage),
    );
    assert(
        manage.buttons.every((button) =>
            button.height <= 45 && button.whiteSpace === 'nowrap'),
        JSON.stringify(manage),
    );

    await cdp.evaluate("document.getElementById('btn-lib-select-all').click()");
    await sleep(100);
    const allSelected = await cdp.evaluate(`(() => {
        const bar = document.getElementById('lib-batch-bar');
        const nav = document.getElementById('tabbar');
        const r = bar.getBoundingClientRect();
        return {
            text: document.getElementById('btn-lib-select-all').textContent,
            barHeight: r.height,
            barScrollWidth: bar.scrollWidth,
            barClientWidth: bar.clientWidth,
            pageWidth: document.documentElement.scrollWidth,
            viewportWidth: innerWidth,
            gap: nav.getBoundingClientRect().y - r.bottom
        };
    })()`);
    assert.equal(allSelected.text, '取消全选');
    assert(allSelected.barHeight <= 70, JSON.stringify(allSelected));
    assert(allSelected.barScrollWidth <= allSelected.barClientWidth, JSON.stringify(allSelected));
    assert.equal(allSelected.pageWidth, allSelected.viewportWidth, JSON.stringify(allSelected));
    assert(allSelected.gap >= 10, JSON.stringify(allSelected));

    // 320px 是仍支持的最窄常见逻辑宽度：批量栏也不能被文字撑破。
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 320, height: 700, deviceScaleFactor: 3, mobile: true,
    });
    await sleep(160);
    const narrow = await cdp.evaluate(`(() => {
        const bar = document.getElementById('lib-batch-bar');
        return {
            height: bar.getBoundingClientRect().height,
            barWidth: bar.clientWidth,
            barScrollWidth: bar.scrollWidth,
            pageWidth: document.documentElement.scrollWidth,
            viewportWidth: innerWidth
        };
    })()`);
    assert(narrow.height <= 70, JSON.stringify(narrow));
    assert(narrow.barScrollWidth <= narrow.barWidth, JSON.stringify(narrow));
    assert.equal(narrow.pageWidth, narrow.viewportWidth, JSON.stringify(narrow));

    console.log('EDGE_NARROW_LAYOUT_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
