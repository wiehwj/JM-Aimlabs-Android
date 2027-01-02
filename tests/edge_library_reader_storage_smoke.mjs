import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9361;
const profile = mkdtempSync(join(tmpdir(), 'jm-library-reader-storage-'));
const index = resolve('android/app/src/main/assets/index.html');

const child = spawn(edge, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
], { stdio: 'ignore' });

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
        await sleep(60);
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
            throw new Error(result.exceptionDetails.text || 'evaluate failed');
        }
        return result.result ? result.result.value : undefined;
    }
}

const mockBridge = `
(() => {
    window.__calls = [];
    window.__readerSessions = [];
    window.__savedConfigs = [];
    window.__cleanupRequests = [];
    window.__libraryOpenSeq = 0;
    const libraryItems = [
        {
            id: '101', idText: 'JM101', title: '星海校园',
            authors: ['作者甲'], tags: ['校园', '恋爱'],
            format: '图片文件夹', formatKey: 'folder',
            pageCount: 20, size: 1200, sizeText: '1.2 KB',
            dateText: '今天', addedAt: 300, updatedAt: 300,
            favorite: true, readStatus: 'reading',
            progress: { ratio: 0.5, completed: false, updatedAt: 500 },
            hasImages: true, primaryName: ''
        },
        {
            id: '102', idText: 'JM102', title: '大篇幅 PDF',
            authors: ['作者乙'], tags: ['剧情'],
            format: 'PDF', formatKey: 'pdf',
            pageCount: 80, size: 9000, sizeText: '9 KB',
            dateText: '昨天', addedAt: 200, updatedAt: 200,
            favorite: false, readStatus: 'unread', progress: null,
            hasImages: false, primaryName: '[JM102]大篇幅.pdf'
        },
        {
            id: '103', idText: 'JM103', title: '已读 ZIP',
            authors: [], tags: ['短篇'],
            format: 'ZIP', formatKey: 'zip',
            pageCount: 12, size: 2400, sizeText: '2.4 KB',
            dateText: '本周', addedAt: 100, updatedAt: 100,
            favorite: false, readStatus: 'completed',
            progress: { ratio: 1, completed: true, updatedAt: 450 },
            hasImages: false, primaryName: '[JM103]已读.zip'
        }
    ];
    const storageReport = {
        kind: 'storageReport',
        downloadBytes: 12600,
        cacheBytes: 2048,
        totalBytes: 14648,
        deviceTotalBytes: 100000,
        deviceFreeBytes: 50000,
        categories: [
            { key: 'images', label: '漫画图片', bytes: 1200, files: 1 },
            { key: 'pdf', label: 'PDF 文件', bytes: 9000, files: 1 },
            { key: 'zip', label: 'ZIP 文件', bytes: 2400, files: 1 },
            { key: 'onlineCache', label: '在线阅读缓存',
              bytes: 2048, files: 3 }
        ],
        candidates: [
            {
                id: 'duplicate:1', kind: 'duplicate',
                title: '重复文件 · 副本.pdf',
                detail: '与 [JM102]大篇幅.pdf 内容完全相同；将保留该文件',
                bytes: 9000, files: 1
            },
            {
                id: 'cache:1', kind: 'cache',
                title: 'ZIP 解包缓存 · old',
                detail: '.zipcache/old · 不在当前书架引用中',
                bytes: 2048, files: 3
            }
        ],
        candidateCount: 2,
        candidateBytes: 11048,
        truncated: false
    };
    const emit = (event) => window.jmOnEvent(JSON.stringify(event));
    window.Android = {
        call(raw) {
            const req = JSON.parse(raw);
            window.__calls.push(req);
            if (req.action === 'authStatus' || req.action === 'authRefresh') {
                emit({ kind: 'authStatus', auth: {
                    loggedIn: false, username: '', userId: '',
                    remember: false, passwordStored: false,
                    persisted: false, secureStorage: true
                }});
                return;
            }
            if (req.action === 'library') {
                emit({ kind: 'library', items: libraryItems });
                return;
            }
            if (req.action === 'libraryView') {
                window.__libraryOpenSeq = Number(req.seq) || 0;
                return;
            }
            if (req.action === 'storageReport') {
                emit(storageReport);
                return;
            }
            if (req.action === 'storageCleanup') {
                window.__cleanupRequests.push(req);
                emit({
                    kind: 'storageCleaned',
                    freed: 11048,
                    deleted: ['副本.pdf', '.zipcache/old'],
                    failures: [],
                    message: '已清理 2 项，释放 10.8 KB'
                });
                return;
            }
            if (req.action === 'setConfig') {
                window.__savedConfigs.push(req.config || {});
                return;
            }
        },
        appVersion() { return '4.2.0'; },
        isReady() { return true; },
        haptic() {},
        cancelLibraryRender() {},
        isAppLockEnabled() { return false; },
        setReaderSession(active, brightness, orientation, volumeKeys) {
            window.__readerSessions.push({
                active: !!active,
                brightness: Number(brightness),
                orientation: String(orientation),
                volumeKeys: !!volumeKeys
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
        return list.find((item) =>
            item.type === 'page' && item.webSocketDebuggerUrl);
    }, 'Edge DevTools target');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: mockBridge,
    });
    await cdp.send('Page.navigate', { url: pathToFileURL(index).href });
    await waitFor(
        () => cdp.evaluate(
            "document.readyState === 'complete' && " +
            "typeof window.jmOnEvent === 'function'"),
        'Android page load');
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'ready', ok: true, version: 'mock', messages: [],
            postman: 'mock', downloadDir: '/mock', config: {
                bottom_tabs: ['home', 'download', 'library', 'feed', 'profile'],
                quick_icons: ['download', 'library', 'ranking', 'all'],
                reader_mode: 'both', long_scroll: true,
                reader_layout: 'single', reader_rtl: false,
                reader_brightness: -1, reader_orientation: 'auto',
                reader_volume_keys: true, detail_cover_long_press: true
            }
        }));
        window.JMNavBridge.switchTab('library');
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#library-list .lib-item').length === 3"),
        'library rows');

    await cdp.evaluate(`(() => {
        const input = document.getElementById('lib-search');
        input.value = '校园';
        input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#library-list .lib-item').length === 1 && " +
            "document.querySelector('#library-list .lib-title').textContent === '星海校园'"),
        'library text search');
    await cdp.evaluate("document.getElementById('btn-lib-clear-search').click()");
    await cdp.evaluate(
        "document.querySelector('[data-lib-status=\"reading\"]').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#library-list .lib-item').length === 1"),
        'reading status filter');
    await cdp.evaluate(
        "document.querySelector('[data-lib-status=\"all\"]').click()");
    await cdp.evaluate(`(() => {
        const select = document.getElementById('lib-format');
        select.value = 'pdf';
        select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#library-list .lib-item').length === 1 && " +
            "document.querySelector('#library-list .lib-title').textContent === '大篇幅 PDF'"),
        'library format filter');
    await cdp.evaluate(`(() => {
        const select = document.getElementById('lib-format');
        select.value = 'all';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        const sort = document.getElementById('lib-sort');
        sort.value = 'size';
        sort.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelector('#library-list .lib-title').textContent === '大篇幅 PDF'"),
        'library size sort');

    await cdp.evaluate("window.JMNavBridge.switchTab('settings')");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-settings').classList.contains('hidden')"),
        'settings page');
    await cdp.evaluate("document.getElementById('btn-storage-report').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#storage-candidates .storage-candidate').length === 2"),
        'storage report render');
    assert.equal(
        await cdp.evaluate(
            "document.querySelectorAll('#storage-categories .storage-category').length"),
        4,
        'storage categories');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 320, height: 720, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(120);
    assert.equal(
        await cdp.evaluate(`
            document.documentElement.scrollWidth <= window.innerWidth + 1 &&
            document.getElementById('storage-report').getBoundingClientRect().right <=
                window.innerWidth + 1
        `),
        true,
        'storage report fits 320px viewport');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(120);
    await cdp.evaluate(`(() => {
        const first = document.querySelector(
            '#storage-candidates .storage-candidate input');
        first.click();
        document.getElementById('btn-storage-clean').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('modal').classList.contains('hidden')"),
        'storage cleanup confirmation');
    await cdp.evaluate("document.getElementById('modal-ok').click()");
    await waitFor(
        () => cdp.evaluate("window.__cleanupRequests.length === 1"),
        'storage cleanup call');
    const cleanup = await cdp.evaluate("window.__cleanupRequests[0]");
    assert.deepEqual(cleanup.ids, ['duplicate:1']);

    await cdp.evaluate("window.JMNavBridge.switchTab('library')");
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#library-list .lib-item').length === 3"),
        'library before reader');
    await cdp.evaluate(`
        document.querySelector(
            '#library-list .lib-item[data-aid="101"]').click();
    `);
    await waitFor(
        () => cdp.evaluate("window.__libraryOpenSeq > 0"),
        'library read request');
    const openSeq = await cdp.evaluate("window.__libraryOpenSeq");
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'libraryImages', id: '101', seq: ${openSeq},
            title: '星海校园', display: 'paged',
            images: [
                { url: 'p1.jpg', name: '第 1 页' },
                { url: 'p2.jpg', name: '第 2 页' },
                { url: 'p3.jpg', name: '第 3 页' },
                { url: 'p4.jpg', name: '第 4 页' }
            ]
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('gallery').classList.contains('hidden')"),
        'reader opened');
    assert.equal(
        await cdp.evaluate(
            "window.__readerSessions.at(-1).active"),
        true,
        'reader session becomes active');

    await cdp.evaluate("document.getElementById('gallery-settings-open').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('reader-settings-sheet').classList.contains('hidden')"),
        'reader settings opened');
    await cdp.evaluate(`(() => {
        document.querySelector('[data-reader-layout="dual"]').click();
        document.querySelector('[data-reader-rtl="true"]').click();
        document.querySelector('[data-reader-orientation="landscape"]').click();
        const brightness = document.getElementById('reader-brightness');
        brightness.value = '35';
        brightness.dispatchEvent(new Event('input', { bubbles: true }));
        const volume = document.getElementById('reader-volume-keys');
        volume.checked = false;
        volume.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(
        () => cdp.evaluate(`
            document.getElementById('gallery-pages').classList.contains('dual') &&
            document.getElementById('gallery-pages').classList.contains('rtl') &&
            document.getElementById('gallery-ind').textContent.includes('1–2')
        `),
        'dual RTL reader layout');
    const readerVisual = await cdp.evaluate(`(() => {
        const first = document.getElementById('gallery-img');
        const second = document.getElementById('gallery-img-b');
        const last = window.__readerSessions.at(-1);
        return {
            firstColumn: getComputedStyle(first).gridColumnStart,
            secondColumn: getComputedStyle(second).gridColumnStart,
            last
        };
    })()`);
    assert.equal(readerVisual.firstColumn, '2');
    assert.equal(readerVisual.secondColumn, '1');
    assert.deepEqual(readerVisual.last, {
        active: true,
        brightness: 0.35,
        orientation: 'landscape',
        volumeKeys: false
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 320, height: 720, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(120);
    assert.equal(
        await cdp.evaluate(`
            document.getElementById('reader-settings-panel').scrollWidth <=
                document.getElementById('reader-settings-panel').clientWidth + 1
        `),
        true,
        'reader settings fit 320px viewport');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(120);
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({ kind: 'readerKey', action: 'next' }));
    `);
    assert.equal(
        await cdp.evaluate("document.getElementById('gallery-ind').textContent.startsWith('1–2')"),
        true,
        'volume key ignored while settings sheet is open');
    await cdp.evaluate("document.getElementById('reader-settings-close').click()");
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({ kind: 'readerKey', action: 'next' }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('gallery-ind').textContent.startsWith('3–4')"),
        'volume key next page');
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({ kind: 'readerKey', action: 'previous' }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('gallery-ind').textContent.startsWith('1–2')"),
        'volume key previous page');
    await cdp.evaluate("document.getElementById('gallery-close').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('gallery').classList.contains('hidden')"),
        'reader closed');
    assert.equal(
        await cdp.evaluate("window.__readerSessions.at(-1).active"),
        false,
        'reader session restores native controls');
    const saved = await cdp.evaluate("window.__savedConfigs.at(-1)");
    assert.equal(saved.reader_layout, 'dual');
    assert.equal(saved.reader_rtl, true);
    assert.equal(saved.reader_orientation, 'landscape');
    assert.equal(saved.reader_volume_keys, false);
    assert(Math.abs(saved.reader_brightness - 0.35) < 0.001);
    assert.equal(
        await cdp.evaluate(
            "document.documentElement.scrollWidth <= window.innerWidth + 1"),
        true,
        'no horizontal overflow');

    console.log('EDGE_LIBRARY_READER_STORAGE_SMOKE: PASS');
} finally {
    if (cdp) cdp.socket.close();
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (error) {}
}
