import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9344;
const profile = mkdtempSync(join(tmpdir(), 'jm-detail-motion-'));
const index = resolve('android/app/src/main/assets/index.html');
const screenshotDir = process.env.JM_DETAIL_JELLY_SCREENSHOT_DIR
    ? resolve(process.env.JM_DETAIL_JELLY_SCREENSHOT_DIR) : '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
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

async function captureJellyScreenshot(name) {
    if (!screenshotDir) return;
    const result = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(screenshotDir, name), Buffer.from(result.data, 'base64'));
}

const mockBridge = `
(() => {
    window.__calls = [];
    window.__mock = {
        favorite: false, interest: '', likes: 0, liked: false, tracked: false
    };
    window.__failLike = false;
    window.__likeErrorSeen = 0;
    const emit = (obj) => setTimeout(() => window.jmOnEvent(JSON.stringify(obj)), 0);
    const comments = [
        {
            id: 'c1', userId: '42', nickname: '测试读者', content: '第一条评论',
            time: '刚刚', likes: 1, spoiler: false, replies: []
        },
        {
            id: 'c2', userId: '42', nickname: '测试读者', content: '第二条评论',
            time: '刚刚', likes: 0, spoiler: false, replies: []
        }
    ];
    const auth = {
        loggedIn: true, username: '动效测试员', userId: '42',
        remember: true, passwordStored: false, persisted: true,
        secureStorage: true, storageBackend: 'android_keystore'
    };
    window.Android = {
        call(raw) {
            const req = JSON.parse(raw);
            window.__calls.push(req);
            if (req.action === 'authStatus' || req.action === 'authRefresh') {
                emit({ kind: 'authStatus', auth });
                return;
            }
            if (req.action === 'feed') {
                emit({
                    kind: 'feed', seq: req.seq, done: true,
                    items: [{ id: 'f1', title: '动效测试本子', authors: ['作者'],
                        tags: ['测试'], coverUrl: '', reason: '测试', progress: null }]
                });
                return;
            }
            if (req.action === 'detail') {
                emit({ kind: 'detail', data: {
                    id: 'f1', album_id: 'f1', title: '动效测试本子',
                    authors: ['作者'], tags: ['测试'], coverUrl: '',
                    favorite: window.__mock.favorite,
                    interest: window.__mock.interest,
                    liked: window.__mock.liked,
                    comments: comments.length, seq: req.seq,
                    chapters: [
                        { id: '20001', title: '第 1 话' },
                        { id: '20002', title: '第 2 话' }
                    ],
                    related: [
                        { id: '30001', title: '相关本子甲', authors: ['作者乙'],
                          coverUrl: '' },
                        { id: '30002', title: '相关本子乙', authors: ['作者丙'],
                          coverUrl: '' }
                    ]
                }});
                return;
            }
            if (req.action === 'downloadPhoto') {
                emit({ kind: 'downloadStarted', total: 1 });
                emit({ kind: 'downloadDone', ok: 1, fail: 0,
                    cancelled: false, errors: [] });
                return;
            }
            if (req.action === 'comments') {
                emit({
                    kind: 'comments', seq: req.seq, id: req.id, page: 1,
                    pageCount: 1, total: comments.length, items: comments
                });
                return;
            }
            if (req.action === 'cloudTrackingStatus') {
                emit({ kind: 'cloudResult', action: req.action,
                    result: { id: req.id, tracked: window.__mock.tracked } });
                return;
            }
            if (req.action === 'cloudLike') {
                if (window.__failLike) {
                    window.__likeErrorSeen += 1;
                    emit({ kind: 'cloudError', action: req.action, message: '点赞失败' });
                    return;
                }
                window.__mock.liked = !window.__mock.liked;
                window.__mock.likes += window.__mock.liked ? 1 : -1;
                emit({ kind: 'cloudResult', action: req.action,
                    result: {
                        ok: true, id: req.id,
                        type: window.__mock.liked ? 'like' : 'unlike',
                        message: window.__mock.liked ? '已点赞' : '已取消点赞'
                    } });
                return;
            }
            if (req.action === 'cloudTrackingToggle') {
                window.__mock.tracked = !window.__mock.tracked;
                emit({ kind: 'cloudResult', action: req.action,
                    result: { ok: true, id: req.id, message: '追更状态已更新' } });
                return;
            }
            if (req.action === 'cloudFavoriteAdd') {
                emit({ kind: 'cloudResult', action: req.action,
                    result: { ok: true, id: req.id, folderId: '0', message: '已加入云端收藏' } });
                return;
            }
            if (req.action === 'favoriteToggle') {
                window.__mock.favorite = !window.__mock.favorite;
                emit({ kind: 'favoriteChanged', id: req.id,
                    favorite: window.__mock.favorite });
                return;
            }
            if (req.action === 'interest') {
                window.__mock.interest = req.state || '';
                emit({ kind: 'interestChanged', id: req.id,
                    state: window.__mock.interest });
                return;
            }
        },
        appVersion() { return '4.2.0'; },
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
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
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
                bottom_tabs: ['home', 'download', 'library', 'profile'],
                quick_icons: ['download', 'library', 'ranking', 'all'],
                reader_mode: 'both', long_scroll: true
            }
        }));
    `);
    await waitFor(
        () => cdp.evaluate("window.__calls.some((x) => x.action === 'authStatus')"),
        'auth status');
    await cdp.evaluate(
        "document.querySelector('#tabbar .pt-tab[data-key=\"feed\"]').click()");
    await waitFor(
        () => cdp.evaluate("!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'feed card');
    await cdp.evaluate("document.querySelector('#feed-inner .reel-card .btn.primary').click()");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "!document.getElementById('btn-detail-comments').disabled"),
        'detail page');
    await sleep(120);

    const roadmap = await cdp.evaluate(`(() => {
        const chapters = document.querySelectorAll(
            '#detail-chapter-list .detail-chapter-row');
        const related = document.querySelectorAll(
            '#detail-related-list .detail-related-card');
        const firstButton = document.querySelector(
            '#detail-chapter-list .detail-chapter-download');
        const rect = firstButton ? firstButton.getBoundingClientRect() : null;
        return {
            chapters: chapters.length,
            related: related.length,
            buttonHeight: rect ? rect.height : 0,
            docOverflow: document.documentElement.scrollWidth - window.innerWidth,
            relatedScrollable: document.getElementById('detail-related-list').scrollWidth >=
                document.getElementById('detail-related-list').clientWidth
        };
    })()`);
    assert.equal(roadmap.chapters, 2);
    assert.equal(roadmap.related, 2);
    assert(roadmap.buttonHeight >= 39.5, JSON.stringify(roadmap));
    assert(roadmap.docOverflow <= 1, JSON.stringify(roadmap));
    assert.equal(roadmap.relatedScrollable, true);
    await cdp.evaluate("document.querySelector('#detail-chapter-list .detail-chapter-download').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__calls.some((x) => x.action === 'downloadPhoto' && " +
            "x.id === 'f1' && x.photoId === '20001')"),
        'single chapter download action');
    await sleep(30);
    await cdp.evaluate(
        "window.jmOnEvent(JSON.stringify({kind:'downloadStarted',total:3," +
        "remaining:2,resumed:true}))");
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('download-resume-status').classList.contains('hidden') && " +
            "document.getElementById('download-resume-text').textContent.includes('剩余 2 项')"),
        'resume status visible');
    await cdp.evaluate(
        "window.jmOnEvent(JSON.stringify({kind:'progress',index:2,total:3," +
        "remaining:1,ok:true}))");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('download-resume-text').textContent.includes('剩余 1 项')"),
        'resume status updates');
    await cdp.evaluate(
        "window.jmOnEvent(JSON.stringify({kind:'downloadDone',ok:2,fail:0," +
        "cancelled:false,errors:[]}))");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('download-resume-status').classList.contains('hidden')"),
        'resume status hides when done');

    const motion = await cdp.evaluate(`(() => {
        const style = getComputedStyle(document.documentElement);
        return ['--motion-press', '--motion-state', '--motion-success',
            '--motion-sheet', '--motion-sheet-out', '--motion-page', '--motion-dock']
            .map((name) => style.getPropertyValue(name).trim());
    })()`);
    assert.deepEqual(motion, [
        '140ms', '240ms', '420ms', '350ms', '220ms', '220ms', '520ms'
    ]);

    for (const width of [320, 360, 390, 412]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width, height: 800, deviceScaleFactor: 1, mobile: true,
        });
        await sleep(100);
        await cdp.evaluate("document.getElementById('btn-detail-more').click()");
        await waitFor(
            () => cdp.evaluate(
                "document.getElementById('detail-more-sheet').classList.contains('is-open')"),
            'more open at ' + width);
        await sleep(420);
        let layout = await cdp.evaluate(`(() => {
            const panel = document.getElementById('detail-more-panel');
            const rect = panel.getBoundingClientRect();
            const overlay = document.getElementById('detail-more-sheet');
            const overlayRect = overlay.getBoundingClientRect();
            const style = getComputedStyle(panel);
            const buttons = Array.from(panel.querySelectorAll('.detail-more-action'));
            const last = document.getElementById('btn-detail-download').getBoundingClientRect();
            return {
                viewport: window.innerWidth,
                innerHeight: window.innerHeight,
                visualHeight: window.visualViewport ? window.visualViewport.height : 0,
                overlayTop: overlayRect.top, overlayHeight: overlayRect.height,
                overlayStyleHeight: overlay.style.height,
                panelHeight: rect.height, maxHeight: style.maxHeight,
                overlayMaxHeight: getComputedStyle(overlay).maxHeight,
                docScroll: document.documentElement.scrollWidth,
                panelLeft: rect.left, panelRight: rect.right,
                panelBottom: rect.bottom, lastBottom: last.bottom,
                panelScroll: panel.scrollWidth, panelClient: panel.clientWidth,
                tooSmall: buttons.filter((b) => b.getBoundingClientRect().height < 43.5).length
            };
        })()`);
        assert(layout.docScroll <= layout.viewport + 1, JSON.stringify({ width, layout }));
        assert(layout.panelLeft >= -1 && layout.panelRight <= layout.viewport + 1,
            JSON.stringify({ width, layout }));
        assert(layout.panelBottom <= 800 + 1, JSON.stringify({ width, layout }));
        assert(layout.lastBottom <= layout.panelBottom + 1,
            JSON.stringify({ width, layout }));
        assert(layout.panelScroll <= layout.panelClient + 1,
            JSON.stringify({ width, layout }));
        assert.equal(layout.tooSmall, 0);
        await cdp.evaluate("document.getElementById('btn-detail-more-close').click()");
        await waitFor(
            () => cdp.evaluate(
                "document.getElementById('detail-more-sheet').classList.contains('hidden')"),
            'more close at ' + width);

        await cdp.evaluate("document.getElementById('btn-detail-comments').click()");
        await waitFor(
            () => cdp.evaluate(
                "document.getElementById('detail-comment-sheet').classList.contains('is-open') && " +
                "document.querySelectorAll('#detail-comment-list .comment-item').length === 2"),
            'comments open at ' + width);
        await sleep(420);
        layout = await cdp.evaluate(`(() => {
            const panel = document.getElementById('detail-comment-panel');
            const rect = panel.getBoundingClientRect();
            const scroll = document.getElementById('detail-comment-scroll');
            const controls = Array.from(panel.querySelectorAll('button, textarea'));
            return {
                viewport: window.innerWidth,
                docScroll: document.documentElement.scrollWidth,
                panelLeft: rect.left, panelRight: rect.right,
                panelBottom: rect.bottom,
                scrollWidth: scroll.scrollWidth, scrollClient: scroll.clientWidth,
                overflowControls: controls.filter((el) => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && (r.left < -1 || r.right > window.innerWidth + 1);
                }).map((el) => el.id || el.textContent.trim().slice(0, 20))
            };
        })()`);
        assert(layout.docScroll <= layout.viewport + 1, JSON.stringify({ width, layout }));
        assert(layout.panelLeft >= -1 && layout.panelRight <= layout.viewport + 1,
            JSON.stringify({ width, layout }));
        assert(layout.panelBottom <= 800 + 1, JSON.stringify({ width, layout }));
        assert(layout.scrollWidth <= layout.scrollClient + 1,
            JSON.stringify({ width, layout }));
        assert.deepEqual(layout.overflowControls, [], JSON.stringify({ width, layout }));
        await cdp.evaluate("document.getElementById('btn-detail-comment-close').click()");
        await waitFor(
            () => cdp.evaluate(
                "document.getElementById('detail-comment-sheet').classList.contains('hidden')"),
            'comments close at ' + width);
    }

    // 键盘弹出：让评论面板随 visualViewport 收缩，并把输入框滚进可见区。
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(100);
    await cdp.evaluate("document.getElementById('btn-detail-comments').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open') && " +
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 2"),
        'comment sheet before IME focus');
    await sleep(420);
    await cdp.evaluate("document.getElementById('detail-comment-input').focus()");
    await waitFor(
        () => cdp.evaluate(
            "document.activeElement.id === 'detail-comment-input' && " +
            "document.getElementById('detail-comment-sheet').classList.contains('is-open')"),
        'comment input focus');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 500, deviceScaleFactor: 1, mobile: true,
    });
    await waitFor(
        () => cdp.evaluate(
            "document.documentElement.classList.contains('jm-ime-open')"),
        'IME open state');
    await sleep(450);
    const imeLayout = await cdp.evaluate(`(() => {
        const vv = window.visualViewport;
        const input = document.getElementById('detail-comment-input').getBoundingClientRect();
        const submit = document.getElementById('btn-detail-comment-submit').getBoundingClientRect();
        const panel = document.getElementById('detail-comment-panel').getBoundingClientRect();
        const overlay = document.getElementById('detail-comment-sheet').getBoundingClientRect();
        const scroll = document.getElementById('detail-comment-scroll').getBoundingClientRect();
        const composer = document.getElementById('detail-comment-composer').getBoundingClientRect();
        return {
            viewportHeight: vv ? vv.height : window.innerHeight,
            innerHeight: window.innerHeight,
            overlayTop: overlay.top, overlayBottom: overlay.bottom,
            panelTop: panel.top, panelBottom: panel.bottom,
            inputTop: input.top, inputBottom: input.bottom,
            submitTop: submit.top, submitBottom: submit.bottom,
            scrollTop: scroll.top, scrollBottom: scroll.bottom,
            composerTop: composer.top, composerBottom: composer.bottom,
            docScroll: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth
        };
    })()`);
    assert(imeLayout.viewportHeight <= 501, JSON.stringify(imeLayout));
    assert(imeLayout.overlayBottom <= imeLayout.viewportHeight + 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.panelBottom <= imeLayout.viewportHeight + 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.scrollBottom <= imeLayout.composerTop + 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.composerBottom <= imeLayout.viewportHeight + 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.inputTop >= imeLayout.composerTop - 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.inputTop >= -1 && imeLayout.inputBottom <= imeLayout.viewportHeight + 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.submitBottom <= imeLayout.viewportHeight + 1,
        JSON.stringify(imeLayout));
    assert(imeLayout.docScroll <= imeLayout.viewportWidth + 1,
        JSON.stringify(imeLayout));

    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.evaluate(`
        document.activeElement.blur();
        document.getElementById('btn-detail-comment-close').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('hidden')"),
        'comments closed after IME');
    await sleep(300);

    // 接口报错：先进入已点赞反馈，失败后回滚到操作前，并且可以重试。
    const likeCallsBeforeFailure = await cdp.evaluate(
        "window.__calls.filter((x) => x.action === 'cloudLike').length");
    const likeFailureOptimistic = await cdp.evaluate(`(() => {
        window.__failLike = true;
        var failedLike = document.getElementById('btn-detail-cloud-like');
        failedLike.click(); failedLike.click();
        return {
            calls: window.__calls.filter((x) => x.action === 'cloudLike').length,
            pressed: failedLike.getAttribute('aria-pressed'),
            isLiked: failedLike.classList.contains('is-liked'),
            pressing: failedLike.classList.contains('is-like-pressing'),
            label: failedLike.getAttribute('aria-label'),
            disabled: failedLike.disabled
        };
    })()`);
    assert.equal(likeFailureOptimistic.calls, likeCallsBeforeFailure + 1);
    assert.equal(likeFailureOptimistic.pressed, 'true');
    assert.equal(likeFailureOptimistic.isLiked, true);
    assert.equal(likeFailureOptimistic.pressing, true);
    assert.equal(likeFailureOptimistic.label, '取消点赞');
    assert.equal(likeFailureOptimistic.disabled, true);
    await waitFor(
        () => cdp.evaluate(
            "window.__likeErrorSeen === 1 && " +
            "window.__calls.filter((x) => x.action === 'cloudLike').length === " +
            (likeCallsBeforeFailure + 1)),
        'like error event');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('btn-detail-cloud-like').disabled && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-pressing') && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-success') && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-canceling') && " +
            "window.__mock.liked === false && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-label') === '点赞' && " +
            "document.getElementById('btn-detail-cloud-like').title === '点赞' && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed') === 'false'"),
        'like error rollback');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('toast').classList.contains('show') && " +
            "document.getElementById('toast').textContent.includes('点赞失败')"),
        true);
    await cdp.evaluate("window.__failLike = false");

    assert.equal(await cdp.evaluate(
        "getComputedStyle(document.documentElement).getPropertyValue('--motion-jelly').trim()"),
    '760ms');
    const jellyShape = await cdp.evaluate(`(() => {
        return ['btn-detail-cloud-like', 'btn-detail-favorite'].map((id) => {
            const button = document.getElementById(id);
            const ring = button.querySelector('.detail-jelly-ring');
            const dots = Array.from(button.querySelectorAll('.detail-jelly-burst i'));
            const br = button.getBoundingClientRect();
            return {
                id,
                className: button.className,
                width: br.width,
                height: br.height,
                ring: !!ring,
                dots: dots.length,
                angles: dots.map((dot) => dot.style.getPropertyValue('--a').trim()),
                ringPointer: ring ? getComputedStyle(ring).pointerEvents : '',
                dotPointer: dots.length ? getComputedStyle(dots[0]).pointerEvents : '',
                iconCount: button.querySelectorAll('.detail-circle-icon svg').length,
                iconBackdrop: getComputedStyle(button.querySelector('svg')).backdropFilter
            };
        });
    })()`);
    const expectedAngles = ['0deg', '45deg', '90deg', '135deg',
        '180deg', '225deg', '270deg', '315deg'];
    for (const jelly of jellyShape) {
        assert(jelly.className.includes('detail-jelly-btn'), JSON.stringify(jelly));
        assert.equal(jelly.width, 56, JSON.stringify(jelly));
        assert.equal(jelly.height, 56, JSON.stringify(jelly));
        assert.equal(jelly.ring, true, JSON.stringify(jelly));
        assert.equal(jelly.dots, 8, JSON.stringify(jelly));
        assert.deepEqual(jelly.angles, expectedAngles, JSON.stringify(jelly));
        assert.equal(jelly.ringPointer, 'none', JSON.stringify(jelly));
        assert.equal(jelly.dotPointer, 'none', JSON.stringify(jelly));
        assert.equal(jelly.iconCount, 1, JSON.stringify(jelly));
        assert.equal(jelly.iconBackdrop, 'none', JSON.stringify(jelly));
    }

    // Real press-and-release: squash to (1.14,.82), then the spring wobbles
    // around 1 and settles. touchCancel avoids sending a like/favorite call.
    for (const id of ['btn-detail-cloud-like', 'btn-detail-favorite']) {
        await cdp.evaluate(`document.getElementById(${JSON.stringify(id)})
            .scrollIntoView({ block: 'center' })`);
        await sleep(180);
        const center = await cdp.evaluate(`(() => {
            const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();
            return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
        })()`);
        const callsBeforePress = await cdp.evaluate(
            "JSON.stringify(window.__calls.map((x) => x.action))");
        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved', x: center.x, y: center.y,
        });
        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mousePressed', x: center.x, y: center.y,
            button: 'left', buttons: 1, clickCount: 1,
        });
        await sleep(165);
        const pressed = await cdp.evaluate(`(() => {
            const b = document.getElementById(${JSON.stringify(id)});
            const st = getComputedStyle(b);
            const m = new DOMMatrixReadOnly(st.transform === 'none'
                ? 'matrix(1,0,0,1,0,0)' : st.transform);
            return {
                a: m.a, d: m.d, active: b.matches(':active'),
                background: st.backgroundColor
            };
        })()`);
        assert.equal(pressed.active, true, JSON.stringify({ id, pressed }));
        assert(Math.abs(pressed.a - 1.14) < .035 &&
            Math.abs(pressed.d - .82) < .035, JSON.stringify({ id, pressed }));
        // Drag off before releasing so :active clears without firing a click.
        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved', x: 2, y: 2, button: 'left', buttons: 1,
        });
        await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseReleased', x: 2, y: 2,
            button: 'left', buttons: 0, clickCount: 1,
        });
        const rebound = await cdp.evaluate(`new Promise((resolve) => {
            const b = document.getElementById(${JSON.stringify(id)});
            const out = [];
            const start = performance.now();
            function frame(now) {
                const t = getComputedStyle(b).transform;
                const m = new DOMMatrixReadOnly(t === 'none'
                    ? 'matrix(1,0,0,1,0,0)' : t);
                out.push({ t: now - start, a: m.a, d: m.d });
                if (now - start < 1000) {
                    requestAnimationFrame(frame);
                } else {
                    const ys = out.slice(1).map((x) => x.a);
                    resolve({
                        count: out.length,
                        max: Math.max.apply(null, ys),
                        min: Math.min.apply(null, ys),
                        last: out[out.length - 1],
                        first: out[1] || out[0]
                    });
                }
            }
            requestAnimationFrame(frame);
        })`);
        assert(rebound.count > 20, JSON.stringify({ id, rebound }));
        assert(rebound.max > 1.005 && rebound.min < .995,
            JSON.stringify({ id, rebound }));
        assert(Math.abs(rebound.last.a - 1) < .02 &&
            Math.abs(rebound.last.d - 1) < .02,
            JSON.stringify({ id, rebound }));
        assert.equal(
            await cdp.evaluate("JSON.stringify(window.__calls.map((x) => x.action))"),
            callsBeforePress, 'press cancel must not call a backend action for ' + id);
    }

    const likeBaseBackground = await cdp.evaluate(
        "getComputedStyle(document.getElementById('btn-detail-cloud-like')).backgroundColor");
    const favoriteBaseBackground = await cdp.evaluate(
        "getComputedStyle(document.getElementById('btn-detail-favorite')).backgroundColor");
    const rgb = (value) => value.replace(/\s+/g, '');

    await cdp.evaluate("document.getElementById('btn-detail-cloud-like').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "document.getElementById('btn-detail-cloud-like').classList.contains('is-like-success')"),
        'jelly like success state');
    await sleep(180);
    await captureJellyScreenshot('detail-jelly-like.png');
    await sleep(200);
    const jellyLike = await cdp.evaluate(`(() => {
        const b = document.getElementById('btn-detail-cloud-like');
        const ring = b.querySelector('.detail-jelly-ring');
        const dots = Array.from(b.querySelectorAll('.detail-jelly-burst i'));
        const bs = getComputedStyle(b);
        const is = getComputedStyle(b.querySelector('.detail-circle-icon'));
        const fs = getComputedStyle(b.querySelector('.detail-circle-icon svg'));
        return {
            background: bs.backgroundColor,
            color: bs.color,
            fill: fs.fill,
            iconPop: is.animationName,
            iconPopDuration: is.animationDuration,
            ringName: getComputedStyle(ring).animationName,
            ringDuration: getComputedStyle(ring).animationDuration,
            ringBorder: getComputedStyle(ring).borderTopColor,
            dotNames: dots.map((d) => getComputedStyle(d).animationName),
            dotDur: getComputedStyle(dots[0]).animationDuration,
            dotColors: dots.map((d) => getComputedStyle(d).backgroundColor)
        };
    })()`);
    assert.equal(rgb(jellyLike.background), 'rgb(224,139,126)', JSON.stringify(jellyLike));
    assert.equal(rgb(jellyLike.color), 'rgb(13,18,16)', JSON.stringify(jellyLike));
    assert.equal(rgb(jellyLike.fill), 'rgb(13,18,16)', JSON.stringify(jellyLike));
    assert.equal(jellyLike.iconPop, 'lj-pop', JSON.stringify(jellyLike));
    assert.equal(jellyLike.iconPopDuration, '0.7s', JSON.stringify(jellyLike));
    assert.equal(jellyLike.ringName, 'lj-ring', JSON.stringify(jellyLike));
    assert.equal(jellyLike.ringDuration, '0.6s', JSON.stringify(jellyLike));
    assert.equal(rgb(jellyLike.ringBorder), 'rgb(224,139,126)', JSON.stringify(jellyLike));
    assert(jellyLike.dotNames.every((name) => name === 'lj-fly'),
        JSON.stringify(jellyLike));
    assert.equal(jellyLike.dotDur, '0.62s', JSON.stringify(jellyLike));
    assert.equal(rgb(jellyLike.dotColors[0]), 'rgb(224,139,126)',
        JSON.stringify(jellyLike));
    assert.equal(rgb(jellyLike.dotColors[1]), 'rgb(224,183,110)',
        JSON.stringify(jellyLike));
    assert.equal(rgb(jellyLike.dotColors[2]), 'rgb(143,176,200)',
        JSON.stringify(jellyLike));
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-success') && " +
            "!document.getElementById('btn-detail-cloud-like').disabled"),
        'jelly like success animation completes');
    assert.equal(await cdp.evaluate(
        "getComputedStyle(document.querySelector('#btn-detail-cloud-like .detail-jelly-ring')).animationName"),
    'none');
    await cdp.evaluate("document.getElementById('btn-detail-cloud-like').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__mock.liked === false && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "!document.getElementById('btn-detail-cloud-like').disabled"),
        'jelly unlike returns idle');
    await sleep(380);
    assert.equal(
        await cdp.evaluate(
            "getComputedStyle(document.getElementById('btn-detail-cloud-like')).backgroundColor"),
        likeBaseBackground);

    await cdp.evaluate("document.getElementById('btn-detail-favorite').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-favorite').classList.contains('fav-active') && " +
            "document.getElementById('btn-detail-favorite').classList.contains('is-favorite-success')"),
        'jelly favorite success state');
    await sleep(180);
    await captureJellyScreenshot('detail-jelly-favorite.png');
    await sleep(200);
    const jellyFavorite = await cdp.evaluate(`(() => {
        const b = document.getElementById('btn-detail-favorite');
        const ring = b.querySelector('.detail-jelly-ring');
        const dots = Array.from(b.querySelectorAll('.detail-jelly-burst i'));
        const bs = getComputedStyle(b);
        const is = getComputedStyle(b.querySelector('.detail-circle-icon'));
        const fs = getComputedStyle(b.querySelector('.detail-circle-icon svg'));
        return {
            background: bs.backgroundColor,
            color: bs.color,
            fill: fs.fill,
            iconPop: is.animationName,
            ringName: getComputedStyle(ring).animationName,
            ringBorder: getComputedStyle(ring).borderTopColor,
            dotNames: dots.map((d) => getComputedStyle(d).animationName),
            dotColors: dots.map((d) => getComputedStyle(d).backgroundColor)
        };
    })()`);
    assert.equal(rgb(jellyFavorite.background), 'rgb(216,177,111)', JSON.stringify(jellyFavorite));
    assert.equal(rgb(jellyFavorite.color), 'rgb(13,18,16)', JSON.stringify(jellyFavorite));
    assert.equal(rgb(jellyFavorite.fill), 'rgb(13,18,16)', JSON.stringify(jellyFavorite));
    assert.equal(jellyFavorite.iconPop, 'lj-pop', JSON.stringify(jellyFavorite));
    assert.equal(jellyFavorite.ringName, 'lj-ring', JSON.stringify(jellyFavorite));
    assert.equal(rgb(jellyFavorite.ringBorder), 'rgb(216,177,111)', JSON.stringify(jellyFavorite));
    assert(jellyFavorite.dotNames.every((name) => name === 'lj-fly'),
        JSON.stringify(jellyFavorite));
    assert.equal(rgb(jellyFavorite.dotColors[0]), 'rgb(216,177,111)',
        JSON.stringify(jellyFavorite));
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('btn-detail-favorite').classList.contains('is-favorite-success') && " +
            "!document.getElementById('btn-detail-favorite').disabled"),
        'jelly favorite success animation completes');
    await cdp.evaluate("document.getElementById('btn-detail-favorite').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__mock.favorite === false && " +
            "!document.getElementById('btn-detail-favorite').classList.contains('fav-active') && " +
            "!document.getElementById('btn-detail-favorite').disabled"),
        'jelly unfavorite returns idle');
    await sleep(380);
    assert.equal(
        await cdp.evaluate(
            "getComputedStyle(document.getElementById('btn-detail-favorite')).backgroundColor"),
        favoriteBaseBackground);

    // 减少动态效果：无弹性类，状态直接切换；评论面板立即显示/关闭。
    await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await waitFor(
        () => cdp.evaluate(
            "window.matchMedia('(prefers-reduced-motion: reduce)').matches"),
        'reduced motion media');
    const baseBackground = await cdp.evaluate(
        "getComputedStyle(document.getElementById('btn-detail-cloud-like')).backgroundColor");
    const likeCallsBeforeReduced = await cdp.evaluate(
        "window.__calls.filter((x) => x.action === 'cloudLike').length");
    const reducedLike = await cdp.evaluate(`(() => {
        const button = document.getElementById('btn-detail-cloud-like');
        button.click(); button.click(); button.click();
        return {
            calls: window.__calls.filter((x) => x.action === 'cloudLike').length,
            pressing: button.classList.contains('is-like-pressing'),
            disabled: button.disabled
        };
    })()`);
    assert.equal(reducedLike.calls, likeCallsBeforeReduced + 1);
    assert.equal(reducedLike.pressing, false);
    assert.equal(reducedLike.disabled, true);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed') === 'true' && " +
            "!document.getElementById('btn-detail-cloud-like').disabled"),
        'reduced like state');
    await sleep(180);
    const reducedLikeState = await cdp.evaluate(`({
        pressing: document.getElementById('btn-detail-cloud-like')
            .classList.contains('is-like-pressing'),
        success: document.getElementById('btn-detail-cloud-like')
            .classList.contains('is-like-success'),
        background: getComputedStyle(document.getElementById('btn-detail-cloud-like')).backgroundColor
    })`);
    assert.equal(reducedLikeState.pressing, false);
    assert.equal(reducedLikeState.success, false);
    assert.notEqual(reducedLikeState.background, baseBackground);
    assert.equal(rgb(reducedLikeState.background), 'rgb(224,139,126)',
        JSON.stringify(reducedLikeState));
    const reducedJellyMotion = await cdp.evaluate(`(() => {
        const button = document.getElementById('btn-detail-cloud-like');
        button.classList.add('is-like-success');
        const ring = button.querySelector('.detail-jelly-ring');
        const dot = button.querySelector('.detail-jelly-burst i');
        const result = {
            button: getComputedStyle(button).animationName,
            icon: getComputedStyle(button.querySelector('.detail-circle-icon')).animationName,
            ring: getComputedStyle(ring).animationName,
            dot: getComputedStyle(dot).animationName,
            transform: getComputedStyle(button).transform
        };
        button.classList.remove('is-like-success');
        return result;
    })()`);
    for (const [key, value] of Object.entries(reducedJellyMotion)) {
        assert.equal(value, 'none', JSON.stringify({ key, value, reducedJellyMotion }));
    }
    const reducedUnlikeBefore = await cdp.evaluate(
        "window.__calls.filter((x) => x.action === 'cloudLike').length");
    const reducedUnlike = await cdp.evaluate(`(() => {
        const button = document.getElementById('btn-detail-cloud-like');
        button.click(); button.click();
        return {
            calls: window.__calls.filter((x) => x.action === 'cloudLike').length,
            pressing: button.classList.contains('is-like-pressing'),
            canceling: button.classList.contains('is-like-canceling'),
            success: button.classList.contains('is-like-success'),
            pressed: button.getAttribute('aria-pressed'),
            label: button.getAttribute('aria-label')
        };
    })()`);
    assert.equal(reducedUnlike.calls, reducedUnlikeBefore + 1);
    assert.equal(reducedUnlike.pressing, false);
    assert.equal(reducedUnlike.canceling, false);
    assert.equal(reducedUnlike.success, false);
    assert.equal(reducedUnlike.pressed, 'false');
    assert.equal(reducedUnlike.label, '点赞');
    await waitFor(
        () => cdp.evaluate(
            "window.__mock.liked === false && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed') === 'false' && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "!document.getElementById('btn-detail-cloud-like').disabled"),
        'reduced unlike state');
    await sleep(180);
    assert.equal(
        await cdp.evaluate(
            "getComputedStyle(document.getElementById('btn-detail-cloud-like')).backgroundColor"),
        baseBackground);

    const favoriteCallsBeforeReduced = await cdp.evaluate(
        "window.__calls.filter((x) => x.action === 'favoriteToggle').length");
    const favImmediate = await cdp.evaluate(`(() => {
        const button = document.getElementById('btn-detail-favorite');
        button.click(); button.click();
        return {
            calls: window.__calls.filter((x) => x.action === 'favoriteToggle').length,
            pressing: button.classList.contains('is-favorite-pressing')
        };
    })()`);
    assert.equal(favImmediate.calls, favoriteCallsBeforeReduced + 1);
    assert.equal(favImmediate.pressing, false);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-favorite').classList.contains('fav-active') && " +
            "document.getElementById('btn-detail-favorite').getAttribute('aria-pressed') === 'true'"),
        'reduced favorite state');
    await waitFor(
        () => cdp.evaluate(
            "getComputedStyle(document.getElementById('btn-detail-favorite'))" +
            ".backgroundColor === 'rgb(216, 177, 111)'"),
        'reduced favorite selected fill',
        3000,
    );
    assert.equal(rgb(await cdp.evaluate(
        "getComputedStyle(document.getElementById('btn-detail-favorite')).backgroundColor")),
    'rgb(216,177,111)', 'reduced-motion favorite keeps the yellow selected fill');
    assert.equal(await cdp.evaluate(
        "document.getElementById('btn-detail-favorite').classList.contains('is-favorite-success')"),
        false);
    const reducedUnfavorite = await cdp.evaluate(`(() => {
        const button = document.getElementById('btn-detail-favorite');
        button.click(); button.click();
        return {
            calls: window.__calls.filter((x) => x.action === 'favoriteToggle').length,
            pressing: button.classList.contains('is-favorite-pressing'),
            canceling: button.classList.contains('is-favorite-cancel')
        };
    })()`);
    assert.equal(reducedUnfavorite.calls, favoriteCallsBeforeReduced + 2);
    assert.equal(reducedUnfavorite.pressing, false);
    assert.equal(reducedUnfavorite.canceling, false);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-favorite').getAttribute('aria-pressed') === 'false'"),
        'reduced unfavorite state');

    const reducedSheet = await cdp.evaluate(`(() => {
        document.getElementById('btn-detail-comments').click();
        const overlay = document.getElementById('detail-comment-sheet');
        const open = !overlay.classList.contains('hidden') && overlay.classList.contains('is-open');
        const panel = document.getElementById('detail-comment-panel');
        const transition = getComputedStyle(panel).transitionDuration;
        document.getElementById('btn-detail-comment-close').click();
        return { open, hiddenAfterClose: overlay.classList.contains('hidden'), transition };
    })()`);
    assert.equal(reducedSheet.open, true);
    assert.equal(reducedSheet.hiddenAfterClose, true);
    assert.equal(reducedSheet.transition, '0s');
    assert.equal(await cdp.evaluate(
        "getComputedStyle(document.getElementById('btn-detail-cloud-like')).animationName"),
        'none');

    console.log('EDGE_DETAIL_MOTION_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
