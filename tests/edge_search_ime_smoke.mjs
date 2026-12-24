import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9334;
const profile = mkdtempSync(join(tmpdir(), 'jm-search-ime-'));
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
        width: 412, height: 915, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: 'window.Android = { call: function () {} };',
    });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(`
            document.readyState === 'complete' &&
            !!document.querySelector('.pt-search-toggle') &&
            !!document.getElementById('pill-search')
        `),
        'bottom search ready',
    );

    await cdp.evaluate("document.querySelector('.pt-search-toggle').click()");
    await sleep(250);
    const focused = await cdp.evaluate(`({
        open: document.getElementById('tabbar').hasAttribute('data-search'),
        activeId: document.activeElement && document.activeElement.id
    })`);
    assert.equal(focused.open, true);
    assert.equal(focused.activeId, 'pill-search');

    // adjustResize 在真机上通过缩小视口表现键盘弹出。
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 412, height: 500, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(180);
    const searchIme = await cdp.evaluate(`(() => {
        const nav = document.getElementById('tabbar');
        const style = getComputedStyle(nav);
        return {
            imeOpen: document.documentElement.classList.contains('jm-ime-open'),
            open: nav.hasAttribute('data-search'),
            activeId: document.activeElement && document.activeElement.id,
            visibility: style.visibility,
            opacity: style.opacity,
            pointerEvents: style.pointerEvents
        };
    })()`);
    assert.equal(searchIme.imeOpen, true);
    assert.equal(searchIme.open, true);
    assert.equal(searchIme.activeId, 'pill-search');
    assert.equal(searchIme.visibility, 'visible');
    assert.equal(searchIme.opacity, '1');
    assert.equal(searchIme.pointerEvents, 'auto');

    const nonSearchIme = await cdp.evaluate(`(() => {
        const nav = document.getElementById('tabbar');
        nav.removeAttribute('data-search');
        const style = getComputedStyle(nav);
        return {
            visibility: style.visibility,
            opacity: style.opacity,
            pointerEvents: style.pointerEvents
        };
    })()`);
    assert.equal(nonSearchIme.visibility, 'hidden');
    assert.equal(nonSearchIme.opacity, '0');
    assert.equal(nonSearchIme.pointerEvents, 'none');

    console.log('EDGE_SEARCH_IME_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
