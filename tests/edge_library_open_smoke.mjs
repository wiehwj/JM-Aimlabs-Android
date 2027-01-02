import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9353;
const profile = mkdtempSync(join(tmpdir(), 'jm-library-open-'));
const index = resolve('android/app/src/main/assets/index.html');
const screenshotDir = process.env.JM_LIBRARY_SCREENSHOT_DIR
    ? resolve(process.env.JM_LIBRARY_SCREENSHOT_DIR) : '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });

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
    window.__cancelSeqs = [];
    window.__haptics = 0;
    const libraryItems = [
        {
            id: 'folder1', idText: 'JM10001', title: '图片文件夹本子',
            format: '图片文件夹', pageCount: 12, sizeText: '2 MB',
            dateText: '今天', hasImages: true,
            primaryName: '[JM10001] 图片文件夹本子.zip'
        },
        {
            id: 'pdf1', idText: 'JM10002', title: 'PDF 本子',
            format: 'PDF', pageCount: 30, sizeText: '5 MB',
            dateText: '今天', hasImages: false,
            primaryName: '[JM10002] PDF 本子.pdf'
        }
    ];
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
        },
        appVersion() { return '4.2.0'; },
        isReady() { return true; },
        haptic() { window.__haptics += 1; },
        cancelLibraryRender(seq) { window.__cancelSeqs.push(Number(seq) || 0); },
        isAppLockEnabled() { return false; }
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
                bottom_tabs: ['home', 'download', 'library', 'profile'],
                quick_icons: ['download', 'library', 'ranking', 'all'],
                reader_mode: 'both', long_scroll: true,
                detail_cover_long_press: true
            }
        }));
        window.JMNavBridge.switchTab('library');
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#library-list .lib-item').length === 2"),
        'library rows');

    const layout = await cdp.evaluate(`(() => {
        const rows = Array.from(document.querySelectorAll(
            '#library-list .lib-item'));
        return rows.map((row) => ({
            id: row.dataset.aid,
            height: row.getBoundingClientRect().height,
            role: row.getAttribute('role'),
            aria: row.getAttribute('aria-label'),
            actionColumns: row.querySelectorAll('.lib-actions').length
        }));
    })()`);
    assert.deepEqual(layout.map((row) => row.id), ['folder1', 'pdf1']);
    assert.equal(layout[0].role, 'button');
    assert(layout[0].aria.startsWith('打开 '), JSON.stringify(layout));
    assert(Math.abs(layout[0].height - layout[1].height) < 0.1,
        JSON.stringify(layout));
    for (const row of layout) {
        assert(Math.abs(row.height - 112) < 0.1, JSON.stringify(row));
        assert.equal(row.actionColumns, 0, JSON.stringify(row));
    }
    assert(
        await cdp.evaluate(
            "!document.querySelector('#library-list').textContent.includes('观看') && " +
            "!document.querySelector('#library-list').textContent.includes('打开') && " +
            "document.querySelectorAll('#library-list .lib-actions').length === 0"),
        'right-side actions and open/watch labels should be removed');
    if (screenshotDir) {
        const shot = await cdp.send('Page.captureScreenshot');
        writeFileSync(join(screenshotDir, 'android-library-cards.png'),
            Buffer.from(shot.data, 'base64'));
    }

    const longPressRow = async (aid) => {
        const point = await cdp.evaluate(`(() => {
            const rect = document.querySelector(
                '#library-list .lib-item[data-aid=${JSON.stringify(aid)}]'
            ).getBoundingClientRect();
            return {
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2
            };
        })()`);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: point.x, y: point.y }],
        });
        await sleep(150);
        assert.equal(
            await cdp.evaluate(
                `document.querySelector(
                    '#library-list .lib-item[data-aid=${JSON.stringify(aid)}]'
                ).classList.contains('is-long-pressing')`),
            true,
            'library long press feedback');
        await waitFor(
            () => cdp.evaluate(
                "!document.getElementById('library-action-sheet')" +
                ".classList.contains('hidden') && " +
                "document.getElementById('library-action-sheet')" +
                ".classList.contains('is-open')"),
            'library action sheet opens');
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchEnd', touchPoints: [],
        });
    };

    const viewsBeforeSheet = await cdp.evaluate(
        "window.__calls.filter((x) => x.action === 'libraryView').length");
    await longPressRow('folder1');
    const folderSheet = await cdp.evaluate(`(() => {
        const overlay = document.getElementById('library-action-sheet');
        const grid = document.getElementById('library-action-grid');
        const exportBtn = document.getElementById('btn-library-action-export');
        return {
            title: document.getElementById('library-action-title').textContent,
            meta: document.getElementById('library-action-meta').textContent,
            hidden: overlay.classList.contains('hidden'),
            aria: overlay.getAttribute('aria-hidden'),
            exportHidden: exportBtn.classList.contains('hidden'),
            columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
            haptics: window.__haptics
        };
    })()`);
    assert.equal(folderSheet.title, '图片文件夹本子', JSON.stringify(folderSheet));
    assert(folderSheet.meta.includes('JM10001'), JSON.stringify(folderSheet));
    assert.equal(folderSheet.hidden, false, JSON.stringify(folderSheet));
    assert.equal(folderSheet.aria, 'false', JSON.stringify(folderSheet));
    assert.equal(folderSheet.exportHidden, false, JSON.stringify(folderSheet));
    assert.equal(folderSheet.columns, 2, JSON.stringify(folderSheet));
    assert(folderSheet.haptics >= 1, JSON.stringify(folderSheet));
    if (screenshotDir) {
        await sleep(520);
        const shot = await cdp.send('Page.captureScreenshot');
        writeFileSync(join(screenshotDir, 'android-library-action-sheet.png'),
            Buffer.from(shot.data, 'base64'));
    }
    await cdp.evaluate(
        "document.getElementById('btn-library-action-export').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__calls.some((x) => x.action === 'libraryOpen' && " +
            "x.id === 'folder1') && " +
            "document.getElementById('library-action-sheet')" +
            ".classList.contains('hidden')"),
        'sheet export action');
    assert.equal(
        await cdp.evaluate(
            "window.__calls.filter((x) => x.action === 'libraryView').length"),
        viewsBeforeSheet,
        'sheet export must not open reader');

    await longPressRow('pdf1');
    const pdfSheet = await cdp.evaluate(`(() => {
        const grid = document.getElementById('library-action-grid');
        return {
            meta: document.getElementById('library-action-meta').textContent,
            exportHidden: document.getElementById('btn-library-action-export')
                .classList.contains('hidden'),
            columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length
        };
    })()`);
    assert(pdfSheet.meta.includes('JM10002'), JSON.stringify(pdfSheet));
    assert.equal(pdfSheet.exportHidden, true, JSON.stringify(pdfSheet));
    assert.equal(pdfSheet.columns, 1, JSON.stringify(pdfSheet));
    await cdp.evaluate(
        "document.getElementById('btn-library-action-delete').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('modal').classList.contains('hidden') && " +
            "document.getElementById('library-action-sheet')" +
            ".classList.contains('hidden')"),
        'sheet delete asks confirmation');
    assert.equal(
        await cdp.evaluate(
            "window.__calls.filter((x) => x.action === 'libraryView').length"),
        viewsBeforeSheet,
        'sheet delete must not open reader');
    await cdp.evaluate("document.getElementById('modal-cancel').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('modal').classList.contains('hidden')"),
        'delete confirmation canceled');
    await sleep(750);

    // 整行点击立即进入打开流程；操作按钮不触发整行打开。
    await cdp.evaluate(
        "document.querySelector('#library-list .lib-item[data-aid=\"folder1\"]').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__calls.some((x) => x.action === 'libraryView' && " +
            "x.id === 'folder1' && x.seq === 1) && " +
            "!document.getElementById('loading').classList.contains('hidden')"),
        'folder row opens from whole card');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('loading-cancel').classList.contains('hidden')"),
        'library cancel appears promptly',
        2000);
    await cdp.evaluate("document.getElementById('loading-cancel').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__cancelSeqs.includes(1) && " +
            "document.getElementById('loading').classList.contains('hidden')"),
        'cancel calls native render cancel');
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'pdfProgress', id: 'folder1', seq: 1, page: 1, total: 12
        }));
        window.jmOnEvent(JSON.stringify({
            kind: 'libraryImages', id: 'folder1', seq: 1,
            title: '迟到的本子', display: 'scroll', images: []
        }));
    `);
    await sleep(120);
    const afterCancel = await cdp.evaluate(`({
        loadingHidden: document.getElementById('loading').classList.contains('hidden'),
        galleryHidden: document.getElementById('gallery').classList.contains('hidden')
    })`);
    assert.equal(afterCancel.loadingHidden, true, JSON.stringify(afterCancel));
    assert.equal(afterCancel.galleryHidden, true, JSON.stringify(afterCancel));

    await cdp.evaluate(
        "document.querySelector('#library-list .lib-item[data-aid=\"pdf1\"]').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__calls.some((x) => x.action === 'libraryView' && " +
            "x.id === 'pdf1' && x.seq === 3)"),
        'PDF row opens after cancel');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('loading-cancel').classList.contains('hidden')"),
        'PDF cancel appears promptly',
        2000);
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'pdfProgress', id: 'pdf1', seq: 3, page: 7, total: 30
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('loading-text').textContent.includes('7 / 30')"),
        'PDF progress shown');
    if (screenshotDir) {
        const shot = await cdp.send('Page.captureScreenshot');
        writeFileSync(join(screenshotDir, 'android-library-pdf-progress.png'),
            Buffer.from(shot.data, 'base64'));
    }
    await cdp.evaluate("document.getElementById('loading-cancel').click()");
    await waitFor(
        () => cdp.evaluate("window.__cancelSeqs.includes(3)"),
        'PDF native cancel');
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'pdfProgress', id: 'pdf1', seq: 3, page: 8, total: 30
        }));
        window.jmOnEvent(JSON.stringify({
            kind: 'libraryImages', id: 'pdf1', seq: 3, title: 'PDF 本子',
            display: 'scroll', images: []
        }));
    `);
    await sleep(150);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('loading').classList.contains('hidden')"),
        true,
        'late PDF events must not reopen loading');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('gallery').classList.contains('hidden')"),
        true,
        'late PDF result must not open gallery');

    console.log('EDGE_LIBRARY_OPEN_SMOKE: PASS');
} finally {
    if (cdp) cdp.socket.close();
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (error) {}
}
