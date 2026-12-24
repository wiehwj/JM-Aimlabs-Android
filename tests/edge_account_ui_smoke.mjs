import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9337;
const profile = mkdtempSync(join(tmpdir(), 'jm-account-ui-'));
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
    window.__authCalls = [];
    window.__authSession = null;
    const emit = (obj) => setTimeout(() => window.jmOnEvent(JSON.stringify(obj)), 0);
    const status = () => window.__authSession || {
        loggedIn: false, username: '', userId: '', remember: false,
        passwordStored: false, persisted: false,
        secureStorage: true, storageBackend: 'android_keystore'
    };
    window.Android = {
        call(raw) {
            const req = JSON.parse(raw);
            window.__authCalls.push(req);
            if (req.action === 'authStatus') {
                emit({ kind: 'authStatus', auth: status() });
            } else if (req.action === 'authLogin') {
                if (req.username !== 'tester' || req.password !== 'secret') {
                    emit({ kind: 'authError', message: '用户名或密码错误' });
                    return;
                }
                window.__authSession = {
                    loggedIn: true, username: 'tester', userId: '42',
                    remember: !!req.remember, passwordStored: !!req.savePassword,
                    persisted: !!req.remember,
                    secureStorage: true, storageBackend: 'android_keystore'
                };
                emit({ kind: 'authStatus', auth: status() });
            } else if (req.action === 'authRefresh') {
                emit({ kind: 'authStatus', auth: status() });
            } else if (req.action === 'authLogout') {
                window.__authSession = null;
                emit({ kind: 'authStatus', auth: status() });
            }
        },
        appVersion() { return '3.4.1'; },
        isReady() { return true; },
        isAppLockEnabled() { return false; }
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
    await waitFor(
        () => cdp.evaluate(`window.__authCalls.some((x) => x.action === 'authStatus')`),
        'initial auth status');
    await cdp.evaluate(
        "document.querySelector('#tabbar .pt-tab[data-key=\"profile\"]').click()");
    await sleep(120);

    assert.equal(
        await cdp.evaluate("document.getElementById('account-status').textContent"),
        '未登录');
    await cdp.evaluate(
        "document.getElementById('btn-profile-login-toggle').click()");
    await sleep(80);
    const accountFields = await cdp.evaluate(`(() => {
        const user = document.getElementById('account-username').getBoundingClientRect();
        const password = document.getElementById('account-password').getBoundingClientRect();
        const passwordStyle = getComputedStyle(document.getElementById('account-password'));
        return {
            userWidth: user.width,
            userHeight: user.height,
            passwordWidth: password.width,
            passwordHeight: password.height,
            passwordBorderRadius: passwordStyle.borderRadius,
            passwordBackground: passwordStyle.backgroundColor
        };
    })()`);
    assert(Math.abs(accountFields.passwordWidth - accountFields.userWidth) <= 1);
    assert(Math.abs(accountFields.passwordHeight - accountFields.userHeight) <= 1);
    assert.equal(accountFields.passwordBorderRadius, '16px');
    assert.notEqual(accountFields.passwordBackground, 'rgba(0, 0, 0, 0)');
    await cdp.evaluate(`
        var u = document.getElementById('account-username');
        var p = document.getElementById('account-password');
        u.value = 'tester';
        p.value = 'secret';
        document.getElementById('btn-account-login').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('account-status').textContent.includes('已登录：tester')"),
        'login status');

    const loginState = await cdp.evaluate(`({
        status: document.getElementById('account-status').textContent,
        password: document.getElementById('account-password').value,
        refreshVisible: !document.getElementById('btn-account-refresh').classList.contains('hidden'),
        logoutVisible: !document.getElementById('btn-account-logout').classList.contains('hidden'),
        call: window.__authCalls.find((x) => x.action === 'authLogin') || null
    })`);
    assert(loginState.status.includes('已登录：tester'));
    assert.equal(loginState.password, '');
    assert.equal(loginState.refreshVisible, true);
    assert.equal(loginState.logoutVisible, true);
    assert.equal(loginState.call.username, 'tester');
    assert.equal(loginState.call.password, 'secret');
    assert.equal(loginState.call.remember, true);
    assert.equal(loginState.call.savePassword, true);

    await cdp.evaluate("document.getElementById('btn-account-refresh').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__authCalls.filter((x) => x.action === 'authRefresh').length === 1"),
        'refresh action');
    await sleep(100);

    await cdp.evaluate("document.getElementById('btn-account-logout').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('account-status').textContent === '未登录'"),
        'logout status');

    console.log('EDGE_ACCOUNT_UI_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
