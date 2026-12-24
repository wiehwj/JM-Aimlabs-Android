import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9336;
const profile = mkdtempSync(join(tmpdir(), 'jm-migration-ui-'));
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
    window.__migrationCalls = [];
    window.__folderPicks = 0;
    const emit = (obj) => setTimeout(() => window.jmOnEvent(JSON.stringify(obj)), 0);
    window.Android = {
        requestMigrationFolder() {
            window.__folderPicks += 1;
        },
        call(raw) {
            const req = JSON.parse(raw);
            if (req.action !== 'libraryMigrate') return;
            window.__migrationCalls.push(req);
            emit({
                kind: 'library',
                items: [{
                    id: '990001', idText: '在线缓存', title: '在线缓存 JM990001',
                    authors: [], pageCount: 2, format: '在线缓存',
                    sizeText: '20 KB', dateText: '今天', coverUrl: '',
                    hasImages: true, primaryName: '', primaryUrl: ''
                }]
            });
            emit({
                kind: 'migrationDone',
                imported: 1, updated: 0, online: 1, total: 1
            });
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
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 374, height: 794, deviceScaleFactor: 3.25, mobile: true,
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: mockBridge });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(`
            document.readyState === 'complete' &&
            !!window.JMNavBridge &&
            !!document.getElementById('btn-migrate-folder')
        `),
        'migration UI ready',
    );

    await cdp.evaluate(`(() => {
        window.JMNavBridge.switchTab('library');
        window.jmOnEvent(JSON.stringify({ kind: 'library', items: [] }));
    })()`);
    await sleep(100);
    const empty = await cdp.evaluate(`({
        scan: !!document.querySelector('[data-lib-migrate="scan"]'),
        folder: !!document.querySelector('[data-lib-migrate="folder"]'),
        settings: [
            document.getElementById('btn-migrate-scan').textContent,
            document.getElementById('btn-migrate-folder').textContent
        ]
    })`);
    assert.equal(empty.scan, true);
    assert.equal(empty.folder, true);
    assert(empty.settings[0].includes('扫描'));
    assert(empty.settings[1].includes('导入'));

    await cdp.evaluate(
        "document.querySelector('[data-lib-migrate=\"scan\"]').click()"
    );
    await waitFor(
        () => cdp.evaluate('window.__migrationCalls.length === 1'),
        'current-directory migration call',
    );
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('migration-status').textContent.includes('迁移完成')"
        ),
        'migration result status',
    );
    const scanResult = await cdp.evaluate(`({
        status: document.getElementById('migration-status').textContent,
        items: document.querySelectorAll('#library-list .lib-item').length,
        disabled: document.getElementById('btn-migrate-scan').disabled
    })`);
    assert(scanResult.status.includes('新增 1 本'));
    assert(scanResult.status.includes('在线缓存 1 个'));
    assert.equal(scanResult.items, 1);
    assert.equal(scanResult.disabled, false);

    await cdp.evaluate(`(() => {
        window.jmOnEvent(JSON.stringify({ kind: 'library', items: [] }));
        document.querySelector('[data-lib-migrate="folder"]').click();
    })()`);
    assert.equal(await cdp.evaluate('window.__folderPicks'), 1);
    await cdp.evaluate(`window.jmOnEvent(JSON.stringify({
        kind: 'migrationCopyDone', ok: true,
        copiedFiles: 2, copiedBytes: 2048,
        skippedFiles: 0, conflicts: 0, failedFiles: 0
    }))`);
    await waitFor(
        () => cdp.evaluate('window.__migrationCalls.length === 2'),
        'folder migration rebuild call',
    );

    console.log('EDGE_MIGRATION_UI_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
