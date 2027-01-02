import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const port = 9343;
const profile = mkdtempSync(join(tmpdir(), 'jm-cloud-profile-'));
const index = resolve('android/app/src/main/assets/index.html');
const screenshotMode = !!process.env.JM_CLOUD_SCREENSHOT_DIR;
const screenshotDir = screenshotMode
    ? resolve(process.env.JM_CLOUD_SCREENSHOT_DIR) : '';
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true });
const mockCoverSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="232" height="310" viewBox="0 0 232 310">',
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">',
    '<stop offset="0" stop-color="#263b30"/>',
    '<stop offset=".55" stop-color="#7a3d3a"/>',
    '<stop offset="1" stop-color="#1a2420"/></linearGradient></defs>',
    '<rect width="232" height="310" fill="url(#g)"/>',
    '<circle cx="180" cy="65" r="92" fill="#f1d6b0" opacity=".12"/>',
    '<rect x="20" y="20" width="192" height="270" rx="10" ',
    'fill="none" stroke="#f2eadb" stroke-opacity=".36"/>',
    '<text x="116" y="160" text-anchor="middle" font-family="serif" ',
    'font-size="72" fill="#f2eadb">JM</text>',
    '<text x="116" y="192" text-anchor="middle" font-family="serif" ',
    'font-size="16" fill="#b9e4cf" letter-spacing="3">NIGHT READ</text>',
    '</svg>'
].join('');
const mockCoverUri = 'data:image/svg+xml;base64,' +
    Buffer.from(mockCoverSvg, 'utf8').toString('base64');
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
    window.__cloudCalls = [];
    window.__held = [];
    window.__holdActions = {};
    window.__commentsFailOnce = false;
    window.__commentsFailMessage = '';
    window.__xss = 0;
    window.__haptics = 0;
    window.__downloadCoverDelay = 0;
    window.__savedConfig = null;
    window.__screenshotMode = ${screenshotMode};
    const xssSuffix = (n) => window.__screenshotMode
        ? '' : (' <img src=x onerror=window.__xss=' + n + '>');
    window.__mock = {
        auth: {
            loggedIn: true, username: '云端测试员', userId: '42',
            remember: true, passwordStored: false, persisted: true,
            secureStorage: true, storageBackend: 'android_keystore'
        },
        checked: false,
        backfilled: '',
        localFavorite: false,
        interest: '',
        lastInterest: null,
        avoidTags: ['校园', '猎奇'],
        liked: false,
        folders: [
            { id: '0', name: '全部收藏' },
            { id: '10', name: '精选' + xssSuffix(10) },
            { id: '20', name: '空夹' }
        ],
        favorites: [
            {
                id: '101', folderId: '10',
                title: '正常标题' + xssSuffix(11),
                authors: ['作者甲'], tags: ['纯爱'], category: '同人',
                categorySub: '汉化', latestEpisode: '第12话', coverUrl: ''
            },
            {
                id: '102', folderId: '10', title: '第二本',
                authors: ['作者乙'], tags: ['校园'], category: '日漫',
                categorySub: '', latestEpisode: '', coverUrl: ''
            }
        ],
        watch: [
            { id: '201', title: '云端历史一', authors: ['甲'], coverUrl: '' },
            { id: '202', title: '云端历史二', authors: ['乙'], coverUrl: '' }
        ],
        tracking: [
            { id: '301', title: '追更系列一', authors: ['丙'], coverUrl: '' },
            { id: '302', title: '追更系列二', authors: ['丁'], coverUrl: '' }
        ],
        tracked: new Set(['301', '302']),
        tags: ['纯爱' + xssSuffix(12), '校园'],
        nextFolderId: 30,
        commentSeq: 1,
        comments: [
            {
                id: 'c1', userId: '99',
                nickname: '路人' + xssSuffix(13),
                content: '第一条' + xssSuffix(14),
                time: '1 小时前', likes: 2, spoiler: false,
                replies: [{
                    id: 'c1r', userId: '42', nickname: '云端测试员',
                    content: '我的回复', time: '刚刚', likes: 0,
                    spoiler: false, replies: []
                }]
            },
            {
                id: 'c2', userId: '42', nickname: '云端测试员',
                content: '我的评论', time: '刚刚', likes: 0,
                spoiler: false, replies: []
            }
        ]
    };
    const emit = (obj) => setTimeout(() => window.jmOnEvent(JSON.stringify(obj)), 0);
    const status = () => window.__mock.auth || {
        loggedIn: false, username: '', userId: '', remember: false,
        passwordStored: false, persisted: false,
        secureStorage: true, storageBackend: 'android_keystore'
    };
    const folderRows = () => window.__mock.folders.map((folder) => ({
        ...folder,
        count: folder.id === '0'
            ? window.__mock.favorites.length
            : window.__mock.favorites.filter((it) => it.folderId === folder.id).length
    }));
    const page = (items, requested, size) => {
        const total = items.length;
        const pageCount = Math.max(1, Math.ceil(total / size));
        const p = Math.max(1, Number(requested) || 1);
        return {
            items: items.slice((p - 1) * size, p * size),
            total, page: p, pageCount
        };
    };
    const insertReply = (list, parentId, reply) => {
        for (const item of list) {
            if (String(item.id) === String(parentId)) {
                item.replies.push(reply);
                return true;
            }
            if (insertReply(item.replies || [], parentId, reply)) return true;
        }
        return false;
    };
    const removeComment = (list, id) => {
        for (let i = 0; i < list.length; i++) {
            if (String(list[i].id) === String(id)) {
                list.splice(i, 1);
                return true;
            }
            if (removeComment(list[i].replies || [], id)) return true;
        }
        return false;
    };
    const dateKey = (date) => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + d;
    };
    const compute = (req) => {
        const m = window.__mock;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        const todayKey = dateKey(today);
        const yesterdayKey = dateKey(yesterday);
        switch (req.action) {
            case 'cloudProfile':
                return {
                    userId: '42', username: '云端测试员', level: 7,
                    levelName: '墨客', coin: 128,
                    favoriteCount: m.favorites.length, favoriteMax: 999,
                    badges: ['夜读' + xssSuffix(15)]
                };
            case 'cloudDaily':
                return {
                    eventName: '每日墨签' + xssSuffix(16),
                    progress: '42%', checkedToday: m.checked, oldStep: 5,
                    record: [[
                        { date: String(yesterday.getDate()).padStart(2, '0'),
                          signed: m.backfilled === yesterdayKey },
                        { date: String(today.getDate()).padStart(2, '0'),
                          signed: m.checked }
                    ]],
                    dateArray: [yesterdayKey, todayKey],
                    dateMiss: m.backfilled ? [] : [yesterdayKey]
                };
            case 'cloudCheckin': {
                if (req.date) {
                    m.backfilled = req.date;
                    return {
                        ok: true, alreadyChecked: false, code: 0,
                        message: '补签成功'
                    };
                }
                const was = m.checked;
                m.checked = true;
                return {
                    ok: true, alreadyChecked: was, code: was ? 1 : 0,
                    message: was ? '今日已签到' : '签到成功'
                };
            }
            case 'cloudFavorites': {
                const all = req.folderId === '0'
                    ? m.favorites
                    : m.favorites.filter((it) => String(it.folderId) === String(req.folderId));
                return {
                    ...page(all, req.page, 20),
                    folderId: String(req.folderId),
                    folders: folderRows()
                };
            }
            case 'cloudFavoriteAdd': {
                const id = String(req.id);
                if (m.favorites.some((it) => String(it.id) === id)) {
                    return { error: '本子已经收藏' };
                }
                m.favorites.unshift({
                    id, folderId: String(req.folderId || '0'),
                    title: '待测本子', authors: ['作者'],
                    tags: ['测试'], category: '同人', categorySub: '汉化',
                    latestEpisode: '更新 1 话', coverUrl: ''
                });
                return {
                    ok: true, id, folderId: String(req.folderId || '0'),
                    message: '已加入云端收藏'
                };
            }
            case 'cloudFolderCreate': {
                const id = String(m.nextFolderId++);
                m.folders.push({ id, name: req.name });
                return { ok: true, name: req.name, message: '收藏夹已创建 ' + id };
            }
            case 'cloudFolderRename': {
                const folder = m.folders.find((it) => String(it.id) === String(req.folderId));
                if (!folder) return { error: '收藏夹不存在' };
                folder.name = req.name;
                return { ok: true, folderId: folder.id, name: req.name, message: '收藏夹已重命名' };
            }
            case 'cloudFolderDelete': {
                const row = folderRows().find((it) => String(it.id) === String(req.folderId));
                if (!row) return { error: '收藏夹不存在' };
                if (row.count > 0) return { error: '只能删除空收藏夹' };
                m.folders = m.folders.filter((it) => String(it.id) !== String(req.folderId));
                return { ok: true, folderId: req.folderId, message: '收藏夹已删除' };
            }
            case 'cloudFavoriteMove': {
                if (String(req.folderId) === '0') return { error: '移动目标不能为 0' };
                const favorite = m.favorites.find((it) => String(it.id) === String(req.id));
                if (!favorite) return { error: '收藏不存在' };
                favorite.folderId = String(req.folderId);
                return { ok: true, id: favorite.id, folderId: req.folderId, message: '收藏已移动' };
            }
            case 'cloudFavoriteRemove': {
                m.favorites = m.favorites.filter((it) => String(it.id) !== String(req.id));
                return { ok: true, id: req.id, folderId: req.folderId, message: '已取消云端收藏' };
            }
            case 'cloudWatch':
                return page(m.watch, req.page, 1);
            case 'cloudWatchRemove':
                m.watch = m.watch.filter((it) => String(it.id) !== String(req.id));
                return { ok: true, id: req.id, message: '已删除云端观看历史' };
            case 'cloudTracking':
                return page(m.tracking.filter((it) => m.tracked.has(String(it.id))),
                    req.page, 20);
            case 'cloudTrackingStatus':
                return { id: String(req.id), tracked: m.tracked.has(String(req.id)) };
            case 'cloudTrackingToggle': {
                const id = String(req.id);
                const was = m.tracked.has(id);
                if (was) m.tracked.delete(id); else m.tracked.add(id);
                return {
                    ok: true, id,
                    message: was ? '已取消追更（系列级）' : '已追更（系列级）'
                };
            }
            case 'cloudLike':
                m.liked = !m.liked;
                return {
                    ok: true, id: req.id, liked: m.liked,
                    message: m.liked ? '已点赞（云端）' : '已取消点赞（云端）'
                };
            case 'cloudFavoriteTags':
                return { tags: m.tags.slice() };
            case 'cloudUpdateFavoriteTags': {
                if (req.tagAction === 'add') {
                    req.tags.forEach((tag) => {
                        if (!m.tags.includes(tag)) m.tags.push(tag);
                    });
                } else if (req.tagAction === 'remove') {
                    m.tags = m.tags.filter((tag) => !req.tags.includes(tag));
                } else {
                    return { error: '未知标签操作' };
                }
                return {
                    ok: true, action: req.tagAction, tags: req.tags,
                    message: req.tagAction === 'add' ? '收藏标签已添加' : '收藏标签已移除'
                };
            }
            case 'cloudCommentAdd': {
                const item = {
                    id: 'new-' + (++m.commentSeq), userId: '42',
                    nickname: '云端测试员', content: req.comment,
                    time: '刚刚', likes: 0, spoiler: !!req.spoiler, replies: []
                };
                if (req.replyTo && insertReply(m.comments, req.replyTo, item)) {
                    // inserted below the target
                } else {
                    m.comments.unshift(item);
                }
                return {
                    ok: true, albumId: req.id, commentId: item.id,
                    message: '评论已发表'
                };
            }
            case 'cloudCommentDelete':
                removeComment(m.comments, req.commentId);
                return {
                    ok: true, commentId: req.commentId,
                    albumId: req.albumId, message: '评论已删除'
                };
            default:
                return { ok: true };
        }
    };
    const deliver = (req) => {
        let out = compute(req);
        if (out && out.error) {
            emit({ kind: 'cloudError', action: req.action, message: out.error });
        } else {
            emit({ kind: 'cloudResult', action: req.action, result: out });
        }
    };
    window.__deliverHeld = function () {
        const list = window.__held.splice(0);
        list.forEach(deliver);
    };
    window.Android = {
        call(raw) {
            const req = JSON.parse(raw);
            window.__cloudCalls.push(req);
            if (req.action === 'authStatus' || req.action === 'authRefresh') {
                emit({ kind: 'authStatus', auth: status() });
                return;
            }
            if (req.action === 'setConfig') {
                window.__savedConfig = req.config || {};
                emit({ kind: 'config', config: window.__savedConfig });
                return;
            }
            if (req.action === 'oracleModelDetect') {
                emit({
                    kind: 'oracleModels',
                    models: ['model-a', 'gpt-4.1-mini', 'deepseek-chat'],
                    recommended: 'gpt-4.1-mini',
                    count: 3
                });
                return;
            }
            if (req.action === 'authLogout') {
                window.__mock.auth = null;
                emit({ kind: 'authStatus', auth: status() });
                return;
            }
            if (req.action === 'authLogin') {
                window.__mock.auth = {
                    loggedIn: true, username: req.username || '云端测试员',
                    userId: '42', remember: !!req.remember,
                    passwordStored: !!req.savePassword,
                    persisted: !!req.remember,
                    secureStorage: true, storageBackend: 'android_keystore'
                };
                emit({ kind: 'authStatus', auth: status() });
                return;
            }
            if (req.action === 'feed') {
                emit({
                    kind: 'feed', seq: req.seq, done: true,
                    items: [{
                        id: 'f1', title: '待测本子', authors: ['作者'],
                        tags: ['测试'], coverUrl: '',
                        reason: '云端互动测试', progress: null
                    }]
                });
                return;
            }
            if (req.action === 'detail') {
                emit({
                    kind: 'detail',
                    data: {
                        id: req.id, album_id: req.id,
                        title: '待测本子' + xssSuffix(17),
                        authors: ['作者'], tags: ['测试'], coverUrl: '',
                        favorite: window.__mock.localFavorite,
                        interest: window.__mock.interest, seq: req.seq,
                        liked: window.__mock.liked,
                        comments: window.__mock.comments.length
                    }
                });
                return;
            }
            if (req.action === 'favoriteToggle') {
                window.__mock.localFavorite = !window.__mock.localFavorite;
                emit({
                    kind: 'favoriteChanged', id: req.id,
                    favorite: window.__mock.localFavorite
                });
                return;
            }
            if (req.action === 'interest') {
                window.__mock.interest = req.state || '';
                window.__mock.lastInterest = req;
                emit({
                    kind: 'interestChanged', id: req.id,
                    state: window.__mock.interest
                });
                return;
            }
            if (req.action === 'interestPreferences') {
                emit({
                    kind: 'interestPreferences',
                    operation: req.operation || 'load',
                    tags: window.__mock.avoidTags.map((tag) => ({
                        tag: tag, count: 1
                    }))
                });
                return;
            }
            if (req.action === 'interestAvoidRemove') {
                window.__mock.avoidTags = window.__mock.avoidTags.filter(
                    (tag) => tag !== req.tag);
                emit({
                    kind: 'interestPreferences', operation: 'remove',
                    tags: window.__mock.avoidTags.map((tag) => ({
                        tag: tag, count: 1
                    }))
                });
                return;
            }
            if (req.action === 'interestAvoidClear') {
                window.__mock.avoidTags = [];
                emit({
                    kind: 'interestPreferences', operation: 'clear', tags: []
                });
                return;
            }
            if (req.action === 'comments') {
                if (window.__commentsFailOnce) {
                    window.__commentsFailOnce = false;
                    emit({
                        kind: 'commentsError', seq: req.seq, id: req.id,
                        message: window.__commentsFailMessage || '评论模拟失败'
                    });
                    return;
                }
                const result = page(window.__mock.comments, req.page, 20);
                emit({
                    kind: 'comments', seq: req.seq, id: req.id,
                    page: result.page, pageCount: result.pageCount,
                    total: result.total, items: result.items
                });
                return;
            }
            if (req.action === 'pause') {
                emit({ kind: 'downloadPaused' });
                return;
            }
            if (req.action === 'resume') {
                emit({ kind: 'downloadResumed' });
                return;
            }
            if (req.action === 'cancel') {
                emit({ kind: 'downloadCancelling' });
                return;
            }
            if (req.action === 'downloadCover') {
                const done = () => emit({
                    kind: 'coverDownloaded',
                    id: String(req.id || ''),
                    path: '[JM' + req.id + '] 封面.jpg',
                    name: '[JM' + req.id + '] 封面.jpg'
                });
                if (window.__downloadCoverDelay > 0) {
                    setTimeout(done, window.__downloadCoverDelay);
                } else {
                    done();
                }
                return;
            }
            if (req.action.startsWith('cloud')) {
                if (window.__holdActions[req.action]) {
                    window.__held.push(req);
                } else {
                    deliver(req);
                }
                return;
            }
        },
        appVersion() { return '4.2.0'; },
        isReady() { return true; },
        haptic() { window.__haptics += 1; },
        isAppLockEnabled() { return false; }
    };
})();
`;

let cdp;
async function captureScreenshot(name) {
    if (!screenshotDir) return;
    const result = await cdp.send('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: false,
    });
    writeFileSync(join(screenshotDir, name), Buffer.from(result.data, 'base64'));
}
async function hideToastForScreenshot() {
    if (!screenshotMode) return;
    await cdp.evaluate(
        "document.getElementById('toast').classList.remove('show')");
    await sleep(320);
}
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
                reader_mode: 'both', long_scroll: true,
                detail_cover_long_press: true,
                oracle_api_base: 'https://api.example.test/v1',
                oracle_api_model: 'model-a',
                oracle_api_key_set: true,
                oracle_api_configured: true,
                oracle_api_secure_storage: true,
                oracle_api_storage_backend: 'android_keystore'
            }
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'authStatus')"),
        'initial auth status');
    const migrated = await cdp.evaluate(`({
        tabs: Array.from(document.querySelectorAll('#tabbar .pt-tab span'))
            .map((x) => x.textContent),
        values: Array.from(document.querySelectorAll('#tabbar .pt-tab'))
            .map((x) => x.dataset.key)
    })`);
    assert.deepEqual(migrated.tabs, ['首页', '下载', '书架', '发现', '个人']);
    assert.deepEqual(migrated.values, ['home', 'download', 'library', 'feed', 'profile']);
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'config',
            config: {
                bottom_tabs: ['home', 'download', 'library', 'profile'],
                quick_icons: ['download', 'library', 'ranking', 'all'],
                reader_mode: 'both', long_scroll: true,
                detail_cover_long_press: true
            }
        }));
    `);
    await sleep(80);
    const defaultNav = await cdp.evaluate(`Array.from(
        document.querySelectorAll('#tabbar .pt-tab')).map((x) => x.dataset.key)`);
    assert.deepEqual(defaultNav, ['home', 'download', 'library', 'feed', 'profile']);

    const click = async (selector) => {
        await cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
        await sleep(60);
    };

    const backButtonState = await cdp.evaluate(`({
        symbolViewBox: document.querySelector('#icon-return')
            .getAttribute('viewBox'),
        arrowPath: document.querySelector('#icon-return .return-arrow')
            .getAttribute('d'),
        arrowStroke: document.querySelector('#icon-return .return-arrow')
            .getAttribute('stroke'),
        buttons: Array.from(document.querySelectorAll('.nav-back-btn'))
            .map((button) => {
                const svg = button.querySelector('svg');
                const use = svg && svg.querySelector('use');
                const buttonStyle = getComputedStyle(button);
                const svgStyle = svg ? getComputedStyle(svg) : null;
                return {
                    id: button.id,
                    text: button.textContent.trim(),
                    title: button.getAttribute('title') || '',
                    aria: button.getAttribute('aria-label') || '',
                    href: use ? use.getAttribute('href') : '',
                    width: parseFloat(buttonStyle.width),
                    height: parseFloat(buttonStyle.height),
                    iconWidth: svgStyle ? parseFloat(svgStyle.width) : 0,
                    iconHeight: svgStyle ? parseFloat(svgStyle.height) : 0,
                    background: buttonStyle.backgroundColor,
                    backgroundImage: buttonStyle.backgroundImage,
                    border: buttonStyle.borderTopColor,
                    shadow: buttonStyle.boxShadow,
                    backdrop: buttonStyle.backdropFilter,
                    color: buttonStyle.color,
                    beforeContent: getComputedStyle(button, '::before').content,
                    afterContent: getComputedStyle(button, '::after').content
                };
            })
    })`);
    assert.equal(backButtonState.symbolViewBox, '0 0 24 24');
    assert.equal(backButtonState.arrowPath, 'M20 12H4M10 6 4 12l6 6');
    assert.equal(backButtonState.arrowStroke, 'currentColor');
    assert.deepEqual(backButtonState.buttons.map((button) => button.id), [
        'btn-detail-back', 'btn-fav-back', 'btn-history-back',
        'btn-oracle-back', 'btn-settings-back', 'btn-log-back',
        'btn-home-interest-dislike-back'
    ]);
    for (const button of backButtonState.buttons) {
        assert.equal(button.text, '', JSON.stringify(button));
        assert.equal(button.title, '', JSON.stringify(button));
        assert(button.aria.includes('返回'), JSON.stringify(button));
        assert.equal(button.href, '#icon-return', JSON.stringify(button));
        assert.equal(button.width, 44, JSON.stringify(button));
        assert.equal(button.height, 44, JSON.stringify(button));
        assert.equal(button.iconWidth, 30, JSON.stringify(button));
        assert.equal(button.iconHeight, 30, JSON.stringify(button));
        assert.equal(button.background, 'rgba(0, 0, 0, 0)', JSON.stringify(button));
        assert.equal(button.backgroundImage, 'none', JSON.stringify(button));
        assert.equal(button.border, 'rgba(0, 0, 0, 0)', JSON.stringify(button));
        assert.equal(button.shadow, 'none', JSON.stringify(button));
        assert.equal(button.backdrop, 'none', JSON.stringify(button));
        assert.equal(button.color, 'rgb(242, 234, 219)', JSON.stringify(button));
        assert.equal(button.beforeContent, 'none', JSON.stringify(button));
        assert.equal(button.afterContent, 'none', JSON.stringify(button));
    }

    await click('#tabbar .pt-tab[data-key="profile"]');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('profile-account-name').textContent === '云端测试员' && " +
            "document.querySelectorAll('#cloud-favorites-list .cloud-item').length === 2 && " +
            "document.getElementById('daily-state').textContent === '今日未签到'"),
        'profile cloud data');

    const profileInit = await cdp.evaluate(`({
        page: !document.getElementById('page-profile').classList.contains('hidden'),
        account: document.getElementById('account-status').textContent,
        username: document.getElementById('profile-account-name').textContent,
        level: document.getElementById('profile-level').textContent,
        coin: document.getElementById('profile-coin').textContent,
        favCount: document.getElementById('profile-favorite-count').textContent,
        daily: document.getElementById('daily-state').textContent,
        progress: document.getElementById('daily-progress').textContent,
        event: document.getElementById('daily-event-name').textContent,
        calendarDays: document.querySelectorAll(
            '#daily-calendar .daily-day:not(.placeholder)').length,
        makeupDays: document.querySelectorAll(
            '#daily-calendar .daily-day.makeup').length,
        weekdays: Array.from(document.querySelectorAll(
            '#daily-calendar .daily-weekday')).map((x) => x.textContent).join(''),
        calendarHint: document.getElementById('daily-calendar-hint').textContent,
        folders: document.querySelectorAll('#cloud-folder-list .cloud-folder-row').length,
        items: document.querySelectorAll('#cloud-favorites-list .cloud-item').length,
        xss: window.__xss,
        injectedImgs: document.querySelectorAll('#page-profile img[src="x"]').length,
        hasLiteralTitle: Array.from(document.querySelectorAll('#cloud-favorites-list .lib-title'))
            .some((x) => x.textContent.includes('<img src=x')),
        hasLiteralFolder: Array.from(document.querySelectorAll('.cloud-folder-name'))
            .some((x) => x.textContent.includes('<img src=x')),
        noFullPageBlur: getComputedStyle(document.getElementById('page-profile')
            .querySelector('.profile-scroll')).backdropFilter === 'none',
        scrollPadding: parseFloat(getComputedStyle(document.getElementById('page-profile')
            .querySelector('.page-scroll')).paddingTop)
    })`);
    assert.equal(profileInit.page, true);
    assert(profileInit.account.includes('已登录：云端测试员'));
    assert.equal(profileInit.level, '墨客');
    assert.equal(profileInit.coin, '128');
    assert.equal(profileInit.favCount, '2 / 999');
    assert.equal(profileInit.daily, '今日未签到');
    assert(profileInit.progress.includes('连续签到 5 天'));
    assert(profileInit.progress.includes('42%'));
    assert(profileInit.event.includes('每日墨签'));
    assert(profileInit.calendarDays >= 2);
    assert.equal(profileInit.makeupDays, 1);
    assert.equal(profileInit.weekdays, '一二三四五六日');
    assert(profileInit.calendarHint.includes('日历'));
    assert(profileInit.calendarHint.includes('至'));
    assert.equal(profileInit.folders, 2);
    assert.equal(profileInit.items, 2);
    assert.equal(profileInit.xss, 0);
    assert.equal(profileInit.injectedImgs, 0);
    if (!screenshotMode) {
        assert.equal(profileInit.hasLiteralTitle, true);
        assert.equal(profileInit.hasLiteralFolder, true);
    }
    assert.equal(profileInit.noFullPageBlur, true);
    assert(profileInit.scrollPadding > 20);
    const typography = await cdp.evaluate(`(() => {
        const root = document.getElementById('page-profile');
        const sizes = {};
        Array.from(root.querySelectorAll('*')).forEach((el) => {
            if (el.children.length || !(el.textContent || '').trim()) { return; }
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) { return; }
            const size = getComputedStyle(el).fontSize;
            sizes[size] = (sizes[size] || 0) + 1;
        });
        return {
            kicker: getComputedStyle(document.querySelector(
                '#profile-account-card .profile-kicker')).fontSize,
            dailyKicker: getComputedStyle(document.querySelector(
                '#profile-daily-card .profile-kicker')).fontSize,
            sizes: Object.keys(sizes).sort((a, b) => parseFloat(a) - parseFloat(b))
        };
    })()`);
    assert.equal(typography.kicker, '12px');
    assert.equal(typography.dailyKicker, '12px');
    assert(!typography.sizes.includes('11px'), JSON.stringify(typography));
    assert(typography.sizes.length <= 7, JSON.stringify(typography));

    await captureScreenshot('android-profile.png');
    await cdp.evaluate(`
        document.getElementById('profile-tabs').scrollIntoView({ block: 'start' });
    `);
    await sleep(160);
    await captureScreenshot('android-profile-cloud.png');
    await cdp.evaluate(`
        document.getElementById('page-profile').querySelector('.page-scroll').scrollTop = 0;
    `);
    await sleep(80);

    // 个人页设置入口、设置返回个人、日志返回设置、系统返回个人。
    await click('#btn-profile-settings');
    assert.equal(
        await cdp.evaluate("!document.getElementById('page-settings').classList.contains('hidden')"),
        true);
    if (screenshotMode) {
        await cdp.evaluate(`
            document.getElementById('page-settings')
                .querySelector('.page-scroll').scrollTop = 0;
        `);
        await sleep(100);
        await captureScreenshot('android-settings-back-icon.png');
    }
    const coverSettingInitial = await cdp.evaluate(`(() => {
        const checkbox = document.getElementById(
            'cfg-detail-cover-long-press');
        const wrap = document.getElementById('detail-cover-wrap');
        return {
            checked: checkbox.checked,
            ariaDisabled: wrap.getAttribute('aria-disabled'),
            tabIndex: wrap.tabIndex
        };
    })()`);
    assert.equal(coverSettingInitial.checked, true,
        JSON.stringify(coverSettingInitial));
    assert.equal(coverSettingInitial.ariaDisabled, 'false',
        JSON.stringify(coverSettingInitial));
    assert.equal(coverSettingInitial.tabIndex, 0,
        JSON.stringify(coverSettingInitial));
    const agentSettings = await cdp.evaluate(`(() => ({
        base: document.getElementById('cfg-agent-base').value,
        model: document.getElementById('cfg-agent-model').value,
        key: document.getElementById('cfg-agent-key').value,
        state: document.getElementById('cfg-agent-key-state').textContent,
    }))()`);
    assert.equal(agentSettings.base, 'https://api.example.test/v1');
    assert.equal(agentSettings.model, 'model-a');
    assert.equal(agentSettings.key, '');
    assert(agentSettings.state.includes('Agent 已就绪'),
        JSON.stringify(agentSettings));
    await cdp.evaluate(`(() => {
        document.getElementById('cfg-agent-model').value = 'unknown-model';
        document.getElementById('cfg-agent-key').value = 'ui-test-key';
        document.getElementById('btn-agent-model-detect').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(`
            document.getElementById('cfg-agent-model').value === 'gpt-4.1-mini' &&
            document.querySelectorAll('#cfg-agent-models option').length === 3 &&
            document.getElementById('cfg-agent-key-state').textContent.includes('已识别 3 个模型') &&
            !document.getElementById('btn-agent-model-detect').disabled
        `),
        'oracle agent model detection');
    await cdp.evaluate(`(() => {
        document.getElementById('btn-agent-save').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(`
            window.__savedConfig &&
            window.__savedConfig.oracle_api_key === 'ui-test-key' &&
            window.__savedConfig.oracle_api_base === 'https://api.example.test/v1' &&
            window.__savedConfig.oracle_api_model === 'gpt-4.1-mini' &&
            document.getElementById('cfg-agent-key').value === ''
        `),
        'oracle agent settings saved');
    await cdp.evaluate(`(() => {
        document.getElementById('cfg-detail-cover-long-press').checked = false;
        document.getElementById('btn-save-cfg').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(`
            window.__savedConfig &&
            window.__savedConfig.detail_cover_long_press === false &&
            document.getElementById('detail-cover-wrap')
                .getAttribute('aria-disabled') === 'true' &&
            document.getElementById('detail-cover-wrap').tabIndex === -1
        `),
        'cover long press setting disabled');
    await cdp.evaluate(`(() => {
        document.getElementById('cfg-detail-cover-long-press').checked = true;
        document.getElementById('btn-save-cfg').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(`
            window.__savedConfig.detail_cover_long_press === true &&
            document.getElementById('detail-cover-wrap')
                .getAttribute('aria-disabled') === 'false' &&
            document.getElementById('detail-cover-wrap').tabIndex === 0
        `),
        'cover long press setting enabled');
    if (screenshotMode) {
        await cdp.evaluate(`
            document.getElementById('cfg-detail-cover-long-press')
                .closest('.field').scrollIntoView({ block: 'center' });
        `);
        await sleep(160);
        await captureScreenshot('android-settings-cover-long-press.png');
    }
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#avoid-tag-list .preference-tag').length === 2"),
        'avoid tag preference list');
    const preferenceInit = await cdp.evaluate(`({
        tags: Array.from(document.querySelectorAll(
            '#avoid-tag-list .preference-tag')).map((x) => x.dataset.avoidTag),
        clearVisible: document.getElementById('btn-clear-avoid-tags')
            .classList.contains('hidden') === false
    })`);
    assert.deepEqual(preferenceInit.tags, ['校园', '猎奇']);
    assert.equal(preferenceInit.clearVisible, true);
    if (screenshotMode) {
        await cdp.evaluate(
            "document.querySelector('.preference-manager')" +
            ".scrollIntoView({block: 'center'})");
        await sleep(160);
        await captureScreenshot('android-settings-preferences.png');
    }
    await click('#avoid-tag-list .preference-tag');
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#avoid-tag-list .preference-tag').length === 1 && " +
            "!document.getElementById('avoid-tag-list').textContent.includes('校园')"),
        'avoid tag removed');
    await click('#btn-clear-avoid-tags');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('modal').classList.contains('hidden')"),
        'avoid tags clear confirm');
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('avoid-tag-list').textContent.includes('暂无已屏蔽标签') && " +
            "document.getElementById('btn-clear-avoid-tags').classList.contains('hidden')"),
        'avoid tags cleared');
    await click('#btn-settings-back');
    assert.equal(
        await cdp.evaluate("!document.getElementById('page-profile').classList.contains('hidden')"),
        true);
    await click('#btn-profile-settings');
    await click('#btn-open-log');
    assert.equal(
        await cdp.evaluate("!document.getElementById('page-log').classList.contains('hidden')"),
        true);
    await click('#btn-log-back');
    assert.equal(
        await cdp.evaluate("!document.getElementById('page-settings').classList.contains('hidden')"),
        true);
    assert.equal(await cdp.evaluate('window.jmHandleBack()'), true);
    assert.equal(
        await cdp.evaluate("!document.getElementById('page-profile').classList.contains('hidden')"),
        true);

    // 收藏夹创建：挂起请求时重复点击只发一次，完成后重新拉列表且不猜 FID。
    await cdp.evaluate(`
        window.__holdActions.cloudFolderCreate = true;
        var input = document.getElementById('cloud-folder-name');
        input.value = '新收藏夹';
        var before = window.__cloudCalls.filter((x) => x.action === 'cloudFolderCreate').length;
        var btn = document.getElementById('btn-cloud-folder-create');
        btn.click(); btn.click(); btn.click();
        window.__createBefore = before;
    `);
    await sleep(80);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudFolderCreate').length"),
        1);
    assert.equal(
        await cdp.evaluate("document.getElementById('btn-cloud-folder-create').disabled"),
        true);
    await cdp.evaluate(`
        window.__holdActions = {};
        window.__deliverHeld();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#cloud-folder-list .cloud-folder-row').length === 3 && " +
            "Array.from(document.querySelectorAll('#cloud-fav-folder option'))" +
            ".some((x) => x.textContent.includes('新收藏夹'))"),
        'folder created and refreshed');
    assert.equal(
        await cdp.evaluate("document.getElementById('cloud-folder-name').value"),
        '');

    // 重命名先弹确认，确认后才提交。
    const renameBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudFolderRename').length");
    await cdp.evaluate(`
        var row = Array.from(document.querySelectorAll('#cloud-folder-list .cloud-folder-row'))
            .find((x) => x.dataset.folderId === '20');
        row.querySelector('[data-folder-action="rename"]').click();
    `);
    await sleep(40);
    assert.equal(
        await cdp.evaluate(
            "document.querySelector('#cloud-folder-list .cloud-folder-input').maxLength"),
        40);
    await cdp.evaluate(`
        var input = document.querySelector('#cloud-folder-list .cloud-folder-input');
        input.value = '改名空夹';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#cloud-folder-list [data-folder-action="save"]').click();
    `);
    await sleep(60);
    assert.equal(await cdp.evaluate("!document.getElementById('modal').classList.contains('hidden')"), true);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudFolderRename').length"),
        renameBefore);
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'cloudFolderRename') && " +
            "Array.from(document.querySelectorAll('.cloud-folder-name'))" +
            ".some((x) => x.textContent === '改名空夹')"),
        'folder renamed');

    // 非空收藏夹不可删除；空收藏夹先确认，确认后才提交并重新拉列表。
    assert.equal(await cdp.evaluate(`(() => {
        const row = Array.from(document.querySelectorAll('#cloud-folder-list .cloud-folder-row'))
            .find((x) => x.dataset.folderId === '10');
        return row.querySelector('[data-folder-action="delete"]').disabled;
    })()`), true);
    const folderDeleteBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudFolderDelete').length");
    await cdp.evaluate(`
        var row = Array.from(document.querySelectorAll('#cloud-folder-list .cloud-folder-row'))
            .find((x) => x.dataset.folderId === '20');
        row.querySelector('[data-folder-action="delete"]').click();
    `);
    await sleep(60);
    assert.equal(await cdp.evaluate("!document.getElementById('modal').classList.contains('hidden')"), true);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudFolderDelete').length"),
        folderDeleteBefore);
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'cloudFolderDelete') && " +
            "!window.__mock.folders.some((x) => x.id === '20') && " +
            "!Array.from(document.querySelectorAll('#cloud-fav-folder option'))" +
            ".some((x) => x.textContent.includes('改名空夹'))"),
        'empty folder deleted');

    // 移动收藏：目标下拉不包含 0，完成后重新请求列表。
    await cdp.evaluate(`
        var row = Array.from(document.querySelectorAll('#cloud-favorites-list .cloud-item'))
            .find((x) => x.dataset.aid === '101');
        window.__moveTargetSelect = row.querySelector('.cloud-move-select');
        window.__moveTargetZero = Array.from(window.__moveTargetSelect.options)
            .some((x) => x.value === '0');
        window.__moveTargetSelect.value = '30';
        row.querySelector('.cloud-move-row button').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'cloudFavoriteMove') && " +
            "window.__mock.favorites.find((x) => x.id === '101').folderId === '30'"),
        'favorite moved');
    assert.equal(await cdp.evaluate('window.__moveTargetZero'), false);
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudFavorites' && " +
            "x.folderId === '0' && x.page === 1).length >= 2"),
        true);

    // 云历史分页：删掉第 2 页唯一一条后，页码回退到第 1 页并保留正确数据。
    await click('#profile-tabs [data-profile-tab="watch"]');
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#cloud-watch-list .cloud-item').length === 1 && " +
            "document.getElementById('cloud-watch-page').textContent.includes('1 / 2')"),
        'watch page 1');
    await click('#btn-cloud-watch-next');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('cloud-watch-page').textContent.includes('2 / 2') && " +
            "document.querySelector('#cloud-watch-list .cloud-item')?.dataset.aid === '202'"),
        'watch page 2');
    await cdp.evaluate(`
        var row = document.querySelector('#cloud-watch-list .cloud-item');
        Array.from(row.querySelectorAll('button')).find((x) =>
            x.textContent.includes('删除云端历史')).click();
    `);
    await sleep(50);
    assert.equal(await cdp.evaluate("!document.getElementById('modal').classList.contains('hidden')"), true);
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('cloud-watch-page').textContent.includes('1 / 1') && " +
            "document.querySelector('#cloud-watch-list .cloud-item')?.dataset.aid === '201'"),
        'watch page fallback');

    // 追更：列表来自云端，切换是系列级动作。
    await click('#profile-tabs [data-profile-tab="tracking"]');
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#cloud-tracking-list .cloud-item').length === 2"),
        'tracking list');
    await cdp.evaluate(`
        var row = Array.from(document.querySelectorAll('#cloud-tracking-list .cloud-item'))
            .find((x) => x.dataset.aid === '302');
        Array.from(row.querySelectorAll('button')).find((x) =>
            x.textContent.includes('取消追更')).click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "!window.__mock.tracked.has('302') && " +
            "window.__cloudCalls.some((x) => x.action === 'cloudTrackingToggle') && " +
            "document.querySelectorAll('#cloud-tracking-list .cloud-item').length === 1"),
        'tracking toggle');

    // 收藏标签：多标签添加、点选移除，均先防重入再刷新。
    await click('#profile-tabs [data-profile-tab="tags"]');
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#cloud-tags-list .cloud-tag').length === 2"),
        'tags list');
    await cdp.evaluate(`
        document.getElementById('cloud-tag-input').value = '新标签，第二标签, 新标签';
        document.getElementById('btn-cloud-tag-add').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'cloudUpdateFavoriteTags' && " +
            "x.tagAction === 'add') && " +
            "window.__mock.tags.includes('新标签') && window.__mock.tags.includes('第二标签')"),
        'tags added');
    assert.deepEqual(
        await cdp.evaluate(`(() => {
            const call = window.__cloudCalls.filter((x) =>
                x.action === 'cloudUpdateFavoriteTags' && x.tagAction === 'add').pop();
            return { tags: call.tags, value: document.getElementById('cloud-tag-input').value };
        })()`),
        { tags: ['新标签', '第二标签'], value: '' });
    await cdp.evaluate(`
        var chip = Array.from(document.querySelectorAll('#cloud-tags-list .cloud-tag'))
            .find((x) => x.textContent === '第二标签');
        chip.click(); chip.click(); chip.click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "!window.__mock.tags.includes('第二标签') && " +
            "window.__cloudCalls.filter((x) => x.action === 'cloudUpdateFavoriteTags' && " +
            "x.tagAction === 'remove').length === 1"),
        'tag removed once');

    // 补签：点击过去未签日期 -> 二次确认 -> 仅提交该日期，不改今天状态。
    const makeupDate = await cdp.evaluate(
        "document.querySelector('#daily-calendar .daily-day.makeup').dataset.date");
    const beforeMakeupCalls = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCheckin').length");
    await click('#daily-calendar .daily-day.makeup');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('modal').classList.contains('hidden')"),
        false);
    assert.equal(
        await cdp.evaluate(
            `document.getElementById('modal-text').textContent.includes(${JSON.stringify(makeupDate)})`),
        true);
    await cdp.evaluate("window.__holdActions.cloudCheckin = true");
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCheckin').length === " +
            (beforeMakeupCalls + 1)),
        'makeup request');
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCheckin').slice(-1)[0].date"),
        makeupDate);
    await cdp.evaluate(`
        window.__holdActions = {};
        window.__deliverHeld();
    `);
    await waitFor(
        () => cdp.evaluate(
            `window.__mock.backfilled === ${JSON.stringify(makeupDate)} && ` +
            "document.getElementById('daily-state').textContent === '今日未签到' && " +
            "document.querySelectorAll('#daily-calendar .daily-day.makeup').length === 0"),
        'makeup completed');

    // 签到：挂起时按钮禁用，完成后今日已签到，不再重复提交。
    const checkinCalls = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCheckin').length");
    await cdp.evaluate(`
        window.__holdActions.cloudCheckin = true;
        var button = document.getElementById('btn-cloud-checkin');
        button.click(); button.click();
    `);
    await sleep(60);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudCheckin').length"),
        checkinCalls + 1);
    assert.equal(
        await cdp.evaluate("document.getElementById('btn-cloud-checkin').disabled"), true);
    await cdp.evaluate(`
        window.__holdActions = {};
        window.__deliverHeld();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('daily-state').textContent === '今日已签到' && " +
            "document.getElementById('btn-cloud-checkin').textContent === '今日已签到'"),
        'checked in');
    await cdp.evaluate(`
        var button = document.getElementById('btn-cloud-checkin');
        button.click();
    `);
    await sleep(80);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudCheckin').length"),
        checkinCalls + 1);

    // 收藏列表的迟到响应：筛选已变，旧响应必须被丢弃并重拉新筛选。
    await click('#profile-tabs [data-profile-tab="favorites"]');
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#cloud-favorites-list .cloud-item').length === 2"),
        'favorites before stale');
    await cdp.evaluate(`
        window.__holdActions.cloudFavorites = true;
        var order = document.getElementById('cloud-fav-order');
        order.value = 'mp';
        order.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await waitFor(() => cdp.evaluate("window.__held.length === 1"), 'held favorites read');
    await cdp.evaluate(`
        var folder = document.getElementById('cloud-fav-folder');
        folder.value = '30';
        folder.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await sleep(80);
    assert.equal(await cdp.evaluate("window.__held.length"), 1);
    await cdp.evaluate('window.__holdActions = {}; window.__deliverHeld();');
    await waitFor(
        () => cdp.evaluate(
            "Array.from(document.querySelectorAll('#cloud-favorites-list .cloud-item'))" +
            ".every((x) => x.dataset.aid === '101') && " +
            "document.querySelectorAll('#cloud-favorites-list .cloud-item').length === 1"),
        'stale favorites ignored and new folder loaded');
    const staleCall = await cdp.evaluate(`(() => {
        const calls = window.__cloudCalls.filter((x) => x.action === 'cloudFavorites');
        return calls.slice(-2).map((x) => ({ folderId: x.folderId, orderBy: x.orderBy }));
    })()`);
    assert.deepEqual(staleCall, [
        { folderId: '0', orderBy: 'mp' },
        { folderId: '30', orderBy: 'mp' }
    ]);

    // 取消云端收藏：确认后提交并刷新列表与资料计数。
    await cdp.evaluate(`
        var folder = document.getElementById('cloud-fav-folder');
        folder.value = '0';
        folder.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#cloud-favorites-list .cloud-item').length === 2"),
        'favorites all before remove');
    await cdp.evaluate(`
        var row = Array.from(document.querySelectorAll('#cloud-favorites-list .cloud-item'))
            .find((x) => x.dataset.aid === '102');
        Array.from(row.querySelectorAll('button')).find((x) =>
            x.textContent === '取消收藏').click();
    `);
    await sleep(60);
    assert.equal(await cdp.evaluate("!document.getElementById('modal').classList.contains('hidden')"), true);
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'cloudFavoriteRemove') && " +
            "window.__mock.favorites.length === 1 && " +
            "document.querySelectorAll('#cloud-favorites-list .cloud-item').length === 1 && " +
            "document.getElementById('profile-favorite-count').textContent === '1 / 999'"),
        'favorite removed and refreshed');

    // 回到个人页继续做响应式与按钮目标检查。
    await cdp.evaluate(`
        var folder = document.getElementById('cloud-fav-folder');
        folder.value = '0';
        folder.dispatchEvent(new Event('change', { bubbles: true }));
        var order = document.getElementById('cloud-fav-order');
        order.value = 'mr';
        order.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudFavorites' && " +
            "x.folderId === '0' && x.orderBy === 'mr').length >= 2"),
        'favorites restored');

    for (const width of [320, 360, 390, 412]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width, height: 800, deviceScaleFactor: 1, mobile: true,
        });
        await sleep(100);
        const layout = await cdp.evaluate(`(() => {
            const page = document.getElementById('page-profile');
            const scroll = page.querySelector('.page-scroll');
            const visible = Array.from(page.querySelectorAll('button')).filter((button) => {
                const rect = button.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0 &&
                    getComputedStyle(button).visibility !== 'hidden';
            });
            return {
                viewport: window.innerWidth,
                docScroll: document.documentElement.scrollWidth,
                scrollWidth: scroll.scrollWidth,
                scrollClient: scroll.clientWidth,
                offenders: Array.from(page.querySelectorAll('*')).filter((el) => {
                    const rect = el.getBoundingClientRect();
                    return rect.width > 0 && rect.right > window.innerWidth + 1;
                }).slice(0, 12).map((el) => ({
                    tag: el.tagName, id: el.id, cls: el.className,
                    right: Math.round(el.getBoundingClientRect().right),
                    width: Math.round(el.getBoundingClientRect().width),
                    text: (el.textContent || '').trim().slice(0, 50)
                })),
                tooSmall: visible.filter((button) =>
                    button.getBoundingClientRect().height < 43.5)
                    .map((button) => button.id || button.textContent.trim())
            };
        })()`);
        assert(layout.docScroll <= layout.viewport + 1, JSON.stringify({ width, layout }));
        assert(layout.scrollWidth <= layout.scrollClient + 1, JSON.stringify({ width, layout }));
        assert.deepEqual(layout.tooSmall, [], JSON.stringify({ width, layout }));
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 412, height: 915, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(80);

    // 详情页：三个圆形主操作 / 更多面板 / 评论面板。
    await click('#tabbar .pt-tab[data-key="feed"]');
    await waitFor(
        () => cdp.evaluate("!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'feed card');
    await click('#feed-inner .reel-card .btn.primary');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "!document.getElementById('btn-detail-more').disabled && " +
            "document.getElementById('detail-tracking-label').textContent === '追更' && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-label')" +
            ".startsWith('点赞')"),
        'detail cloud controls');
    const detailInit = await cdp.evaluate(`(() => {
        const page = document.getElementById('page-detail');
        const circles = Array.from(page.querySelectorAll('.detail-circle-btn'));
        const read = document.getElementById('btn-detail-online').getBoundingClientRect();
        const back = document.getElementById('btn-detail-back');
        const backSvg = back.querySelector('svg');
        const backSvgRect = backSvg.getBoundingClientRect();
        const backRect = back.getBoundingClientRect();
        const quickDownload = document.getElementById(
            'btn-detail-quick-download');
        const favorite = document.getElementById('btn-detail-favorite');
        const quickDownloadStyle = getComputedStyle(quickDownload);
        const favoriteStyle = getComputedStyle(favorite);
        return {
            xss: window.__xss,
            injected: page.querySelectorAll('img[src="x"]').length,
            trackingStatusCalls: window.__cloudCalls.filter((x) =>
                x.action === 'cloudTrackingStatus').length,
            commentCalls: window.__cloudCalls.filter((x) => x.action === 'comments').length,
            circleCount: circles.length,
            circleShapes: circles.map((b) => ({
                id: b.id, w: b.getBoundingClientRect().width,
                h: b.getBoundingClientRect().height,
                radius: getComputedStyle(b).borderRadius,
                text: b.textContent.trim()
            })),
            quickGaps: circles.slice(1).map((button, index) =>
                button.getBoundingClientRect().left -
                circles[index].getBoundingClientRect().right),
            backIconOnly: back.textContent.trim() === '' &&
                !!back.querySelector('svg'),
            backGeometry: {
                rectCenterX: backSvgRect.left + backSvgRect.width / 2 -
                    (backRect.left + backRect.width / 2),
                rectCenterY: backSvgRect.top + backSvgRect.height / 2 -
                    (backRect.top + backRect.height / 2),
                width: backSvgRect.width,
                height: backSvgRect.height
            },
            topDownloadAbsent:
                !document.getElementById('btn-detail-download-status'),
            quickDownloadEnabled:
                !quickDownload.disabled,
            quickDownloadSameMaterial: [
                'color', 'backgroundColor', 'borderColor', 'backgroundImage'
            ].every((key) => quickDownloadStyle[key] === favoriteStyle[key]),
            readWide: read.width > 220 &&
                document.querySelectorAll('#page-detail .detail-read-btn').length === 1,
            legacyBlocks: page.querySelectorAll(
                '.detail-actions, .detail-interest, .detail-cloud-actions, .detail-comments').length,
            sheetHidden: document.getElementById('detail-comment-sheet').classList.contains('hidden'),
            moreEnabled: !document.getElementById('btn-detail-more').disabled,
            likeLabel: document.getElementById('btn-detail-cloud-like').getAttribute('aria-label'),
            likePressed: document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed')
        };
    })()`);
    assert.equal(detailInit.xss, 0);
    assert.equal(detailInit.injected, 0);
    assert(detailInit.trackingStatusCalls >= 1);
    assert.equal(detailInit.commentCalls, 0);
    assert.equal(detailInit.circleCount, 4);
    for (const circle of detailInit.circleShapes) {
        assert(circle.w >= 48 && Math.abs(circle.w - circle.h) <= 0.1,
            JSON.stringify(circle));
        assert.equal(circle.radius, '50%');
        assert.equal(circle.text, '');
    }
    assert(detailInit.quickGaps.every((gap) => gap >= 8),
        JSON.stringify(detailInit));
    assert.equal(detailInit.backIconOnly, true, JSON.stringify(detailInit));
    assert(Math.abs(detailInit.backGeometry.width - 30) < 0.1,
        JSON.stringify(detailInit.backGeometry));
    assert(Math.abs(detailInit.backGeometry.height - 30) < 0.1,
        JSON.stringify(detailInit.backGeometry));
    assert(Math.abs(detailInit.backGeometry.rectCenterX) < 0.2,
        JSON.stringify(detailInit.backGeometry));
    assert(Math.abs(detailInit.backGeometry.rectCenterY) < 0.2,
        JSON.stringify(detailInit.backGeometry));
    assert.equal(detailInit.topDownloadAbsent, true, JSON.stringify(detailInit));
    assert.equal(detailInit.quickDownloadEnabled, true,
        JSON.stringify(detailInit));
    assert.equal(detailInit.quickDownloadSameMaterial, true,
        JSON.stringify(detailInit));
    assert(detailInit.readWide);
    assert.equal(detailInit.legacyBlocks, 0);
    assert.equal(detailInit.sheetHidden, true);
    assert.equal(detailInit.moreEnabled, true);
    assert.equal(detailInit.likeLabel, '点赞');
    assert.equal(detailInit.likePressed, 'false');
    await cdp.evaluate(`
        var cover = document.getElementById('detail-cover');
        cover.src = ${JSON.stringify(mockCoverUri)};
        cover.classList.add('loaded');
    `);
    if (screenshotMode) {
        await sleep(120);
    }
    await hideToastForScreenshot();
    await captureScreenshot('android-detail-cloud.png');

    // 详情封面：短按不触发；长按约半秒单独保存，带震动反馈与状态提示。
    const coverPoint = await cdp.evaluate(`(() => {
        const rect = document.getElementById('detail-cover-wrap')
            .getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    const beforeCoverDownload = await cdp.evaluate(`({
        calls: window.__cloudCalls.filter((x) => x.action === 'downloadCover').length,
        haptics: window.__haptics
    })`);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: coverPoint.x, y: coverPoint.y }],
    });
    await sleep(160);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-cover-wrap')" +
            ".classList.contains('is-long-pressing')"),
        true,
        'cover press feedback');
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd', touchPoints: [],
    });
    await sleep(520);
    const afterCoverTap = await cdp.evaluate(`({
        calls: window.__cloudCalls.filter((x) => x.action === 'downloadCover').length,
        haptics: window.__haptics
    })`);
    assert.equal(afterCoverTap.calls, beforeCoverDownload.calls,
        JSON.stringify(afterCoverTap));
    assert.equal(afterCoverTap.haptics, beforeCoverDownload.haptics,
        JSON.stringify(afterCoverTap));

    await cdp.evaluate('window.__downloadCoverDelay = 240;');
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: coverPoint.x, y: coverPoint.y }],
    });
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'downloadCover').length > " +
            beforeCoverDownload.calls),
        'cover long press request',
        2000);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd', touchPoints: [],
    });
    const coverSaving = await cdp.evaluate(`(() => {
        const wrap = document.getElementById('detail-cover-wrap');
        const call = window.__cloudCalls.filter((x) =>
            x.action === 'downloadCover').pop();
        return {
            downloading: wrap.classList.contains('is-cover-downloading'),
            haptics: window.__haptics,
            id: call && call.id,
            title: call && call.title,
            overlay: getComputedStyle(wrap, '::after').content
        };
    })()`);
    assert.equal(coverSaving.downloading, true, JSON.stringify(coverSaving));
    assert.equal(coverSaving.haptics, beforeCoverDownload.haptics + 1,
        JSON.stringify(coverSaving));
    assert.equal(coverSaving.id, 'f1', JSON.stringify(coverSaving));
    assert(coverSaving.title.startsWith('待测本子'),
        JSON.stringify(coverSaving));
    assert(coverSaving.overlay.includes('正在保存封面'),
        JSON.stringify(coverSaving));
    if (screenshotMode) {
        await captureScreenshot('android-detail-cover-downloading.png');
    }
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-cover-wrap')" +
            ".classList.contains('is-cover-saved')"),
        'cover saved feedback');
    const coverSaved = await cdp.evaluate(`(() => {
        const wrap = document.getElementById('detail-cover-wrap');
        return {
            downloading: wrap.classList.contains('is-cover-downloading'),
            overlay: getComputedStyle(wrap, '::after').content
        };
    })()`);
    assert.equal(coverSaved.downloading, false, JSON.stringify(coverSaved));
    assert(coverSaved.overlay.includes('已保存'), JSON.stringify(coverSaved));
    if (screenshotMode) {
        await captureScreenshot('android-detail-cover-saved.png');
    }
    await cdp.evaluate('window.__downloadCoverDelay = 0;');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('detail-cover-wrap')" +
            ".classList.contains('is-cover-saved')"),
        'cover saved feedback settles');

    const beforeDisabledCoverPress = await cdp.evaluate(`({
        calls: window.__cloudCalls.filter((x) => x.action === 'downloadCover').length,
        haptics: window.__haptics
    })`);
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'config',
            config: { detail_cover_long_press: false }
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-cover-wrap')" +
            ".getAttribute('aria-disabled') === 'true'"),
        'cover long press disabled in detail');
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: coverPoint.x, y: coverPoint.y }],
    });
    await sleep(620);
    await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd', touchPoints: [],
    });
    await sleep(120);
    const disabledCoverPress = await cdp.evaluate(`({
        calls: window.__cloudCalls.filter((x) => x.action === 'downloadCover').length,
        haptics: window.__haptics,
        pressing: document.getElementById('detail-cover-wrap')
            .classList.contains('is-long-pressing')
    })`);
    assert.equal(disabledCoverPress.calls, beforeDisabledCoverPress.calls,
        JSON.stringify(disabledCoverPress));
    assert.equal(disabledCoverPress.haptics, beforeDisabledCoverPress.haptics,
        JSON.stringify(disabledCoverPress));
    assert.equal(disabledCoverPress.pressing, false,
        JSON.stringify(disabledCoverPress));
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({
            kind: 'config',
            config: { detail_cover_long_press: true }
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-cover-wrap')" +
            ".getAttribute('aria-disabled') === 'false'"),
        'cover long press re-enabled in detail');

    // 更多操作：页头入口、焦点与操作网格。
    await click('#btn-detail-more');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('is-open') && " +
            "!document.getElementById('detail-more-sheet').classList.contains('hidden') && " +
            "document.activeElement.id === 'btn-detail-more-close'"),
        'more sheet open');
    const moreInit = await cdp.evaluate(`({
        ariaModal: document.getElementById('detail-more-panel').getAttribute('aria-modal'),
        role: document.getElementById('detail-more-panel').getAttribute('role'),
        actions: Array.from(document.querySelectorAll(
            '#detail-more-panel .detail-more-action')).map((b) => ({
            id: b.id, label: b.textContent.trim(), icon: !!b.querySelector('svg'),
            disabled: b.disabled
        })),
        circles: document.querySelectorAll('#page-detail .detail-circle-btn').length
    })`);
    assert.equal(moreInit.ariaModal, 'true');
    assert.equal(moreInit.role, 'dialog');
    assert.equal(moreInit.actions.length, 5);
    for (const action of moreInit.actions) {
        assert(action.icon, JSON.stringify(action));
        assert(action.label.length > 0);
    }
    assert.deepEqual(
        moreInit.actions.map((action) => action.id),
        ['btn-detail-cloud-favorite', 'btn-detail-tracking',
         'btn-detail-like', 'btn-detail-dislike', 'btn-detail-download']);
    assert.equal(moreInit.circles, 4);

    await cdp.evaluate(`
        window.__holdActions.cloudFavoriteAdd = true;
        var cloudFav = document.getElementById('btn-detail-cloud-favorite');
        cloudFav.click(); cloudFav.click(); cloudFav.click();
    `);
    await sleep(60);
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudFavoriteAdd').length"),
        1);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-cloud-favorite-label').textContent"),
        '云收藏中…');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('btn-detail-cloud-favorite').disabled"),
        true);
    await cdp.evaluate('window.__holdActions = {}; window.__deliverHeld();');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-cloud-favorite-label').textContent === '已云收藏' && " +
            "document.getElementById('btn-detail-cloud-favorite').disabled && " +
            "document.getElementById('btn-detail-cloud-favorite').getAttribute('aria-pressed') === 'true' && " +
            "window.__mock.favorites.some((x) => x.id === 'f1' && x.folderId === '0')"),
        'cloud favorite added');
    const cloudFavoriteAddCall = await cdp.evaluate(`(() => {
        const call = window.__cloudCalls.filter(
            (x) => x.action === 'cloudFavoriteAdd').pop();
        return { id: call.id, folderId: call.folderId };
    })()`);
    assert.deepEqual(cloudFavoriteAddCall, { id: 'f1', folderId: '0' });
    await cdp.evaluate(
        "document.getElementById('btn-detail-cloud-favorite').click()");
    await sleep(60);
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudFavoriteAdd').length"),
        1);

    await cdp.evaluate(`
        document.getElementById('btn-detail-tracking').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-tracking-label').textContent === '已追更' && " +
            "document.getElementById('btn-detail-tracking').getAttribute('aria-pressed') === 'true' && " +
            "window.__mock.tracked.has('f1')"),
        'detail tracking on');
    await cdp.evaluate(`
        document.getElementById('btn-detail-tracking').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-tracking-label').textContent === '追更' && " +
            "document.getElementById('btn-detail-tracking').getAttribute('aria-pressed') === 'false' && " +
            "!window.__mock.tracked.has('f1')"),
        'detail tracking off');

    await cdp.evaluate(`
        document.getElementById('btn-detail-like').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-interest-like-label').textContent === '已感兴趣' && " +
            "document.getElementById('btn-detail-like').getAttribute('aria-pressed') === 'true' && " +
            "window.__mock.interest === 'like'"),
        'detail interest like');
    await cdp.evaluate(`
        document.getElementById('btn-detail-dislike').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('home-interest-sheet').classList.contains('is-open') && " +
            "document.getElementById('home-interest-sheet-title').textContent === '为什么不感兴趣？' && " +
            "window.__mock.interest === 'like'"),
        'detail dislike feedback before submit');
    const detailFeedback = await cdp.evaluate(`({
        moreOpen: document.getElementById('detail-more-sheet').classList.contains('is-open'),
        tags: Array.from(document.querySelectorAll(
            '#home-interest-tags .home-interest-pick')).map((x) => x.textContent),
        reasons: document.querySelectorAll(
            '#home-interest-reasons .home-interest-pick').length,
        submitted: window.__mock.lastInterest
    })`);
    assert.equal(detailFeedback.moreOpen, true, JSON.stringify(detailFeedback));
    assert(detailFeedback.tags.includes('测试'), JSON.stringify(detailFeedback));
    assert.equal(detailFeedback.reasons, 6, JSON.stringify(detailFeedback));
    assert.equal(detailFeedback.submitted.state, 'like');
    await cdp.evaluate(`(() => {
        document.querySelector('#home-interest-reasons .home-interest-pick').click();
        document.querySelector('#home-interest-tags .home-interest-pick').click();
        document.getElementById('btn-home-interest-dislike-confirm').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-interest-dislike-label').textContent === '已标记' && " +
            "document.getElementById('btn-detail-dislike').getAttribute('aria-pressed') === 'true' && " +
            "window.__mock.interest === 'dislike' && " +
            "document.getElementById('home-interest-sheet').classList.contains('hidden') && " +
            "window.__mock.lastInterest.reasons.includes('画风不喜欢') && " +
            "window.__mock.lastInterest.avoidTags.includes('测试')"),
        'detail interest dislike');
    await hideToastForScreenshot();
    await captureScreenshot('android-detail-more.png');

    await click('#btn-detail-more-close');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('hidden') && " +
            "document.activeElement.id === 'btn-detail-more'"),
        'more sheet closed by button');

    await click('#btn-detail-more');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('is-open')"),
        'more sheet reopened');
    await click('#detail-more-sheet .detail-sheet-scrim');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('hidden')"),
        'more sheet closed by scrim');

    await click('#btn-detail-more');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('is-open')"),
        'more sheet reopened for back');
    assert.equal(await cdp.evaluate('window.jmHandleBack()'), true);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('hidden') && " +
            "!document.getElementById('page-detail').classList.contains('hidden')"),
        'more sheet closed by back');

    // 云端点赞：服务端 liked=false 初始化，false→true；请求期间防重入。
    const likeInitial = await cdp.evaluate(`({
        pressed: document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed'),
        label: document.getElementById('btn-detail-cloud-like').getAttribute('aria-label'),
        title: document.getElementById('btn-detail-cloud-like').title,
        isLiked: document.getElementById('btn-detail-cloud-like').classList.contains('is-liked'),
        disabled: document.getElementById('btn-detail-cloud-like').disabled
    })`);
    assert.equal(likeInitial.pressed, 'false');
    assert.equal(likeInitial.label, '点赞');
    assert.equal(likeInitial.title, '点赞');
    assert.equal(likeInitial.isLiked, false);
    assert.equal(likeInitial.disabled, false);
    const likeBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudLike').length");
    await cdp.evaluate(`
        window.__holdActions.cloudLike = true;
        var likeButton = document.getElementById('btn-detail-cloud-like');
        likeButton.click(); likeButton.click(); likeButton.click();
    `);
    await sleep(60);
    const likeHold = await cdp.evaluate(`({
        calls: window.__cloudCalls.filter((x) => x.action === 'cloudLike').length,
        pressing: document.getElementById('btn-detail-cloud-like')
            .classList.contains('is-like-pressing'),
        disabled: document.getElementById('btn-detail-cloud-like').disabled,
        pressed: document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed'),
        isLiked: document.getElementById('btn-detail-cloud-like').classList.contains('is-liked'),
        label: document.getElementById('btn-detail-cloud-like').getAttribute('aria-label')
    })`);
    assert.equal(likeHold.calls, likeBefore + 1);
    assert.equal(likeHold.pressing, true);
    assert.equal(likeHold.disabled, true);
    assert.equal(likeHold.pressed, 'true');
    assert.equal(likeHold.isLiked, true);
    assert.equal(likeHold.label, '取消点赞');
    await cdp.evaluate('window.__holdActions = {}; window.__deliverHeld();');
    await waitFor(
        () => cdp.evaluate(
            "window.__mock.liked === true && " +
            "document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed') === 'true' && " +
            "!document.getElementById('btn-detail-cloud-like').disabled && " +
            "document.getElementById('btn-detail-cloud-like').classList.contains('is-like-success')"),
        'cloud liked with feedback');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-pressing') && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-success')"),
        'like animation settled');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-label')"),
        '取消点赞');
    assert.equal(
        await cdp.evaluate("document.getElementById('btn-detail-cloud-like').title"),
        '取消点赞');

    // 本地收藏：按下、成功回弹、取消回弹与防重入。
    const favoriteBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'favoriteToggle').length");
    const favoriteImmediate = await cdp.evaluate(`(() => {
        var button = document.getElementById('btn-detail-favorite');
        button.click(); button.click(); button.click();
        return {
            calls: window.__cloudCalls.filter((x) => x.action === 'favoriteToggle').length,
            pressing: button.classList.contains('is-favorite-pressing'),
            disabled: button.disabled
        };
    })()`);
    assert.equal(favoriteImmediate.calls, favoriteBefore + 1);
    assert.equal(favoriteImmediate.pressing, true);
    assert.equal(favoriteImmediate.disabled, true);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-favorite').classList.contains('fav-active') && " +
            "document.getElementById('btn-detail-favorite').getAttribute('aria-pressed') === 'true' && " +
            "window.__mock.localFavorite === true && " +
            "document.getElementById('btn-detail-favorite').classList.contains('is-favorite-success')"),
        'local favorite success animation');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('btn-detail-favorite').classList.contains('is-favorite-success') && " +
            "!document.getElementById('btn-detail-favorite').disabled"),
        'favorite success settled');
    await cdp.evaluate(`
        document.querySelector('#page-detail .page-scroll').scrollTop = 0;
    `);
    await sleep(100);
    await hideToastForScreenshot();
    await captureScreenshot('android-detail-liked.png');

    const favoriteOffBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'favoriteToggle').length");
    const favoriteOffClick = await cdp.evaluate(`(() => {
        var button = document.getElementById('btn-detail-favorite');
        button.click(); button.click();
        return {
            calls: window.__cloudCalls.filter((x) => x.action === 'favoriteToggle').length,
            pressing: button.classList.contains('is-favorite-pressing')
        };
    })()`);
    assert.equal(favoriteOffClick.calls, favoriteOffBefore + 1);
    assert.equal(favoriteOffClick.pressing, true);
    await waitFor(
        () => cdp.evaluate(
            "window.__mock.localFavorite === false && " +
            "document.getElementById('btn-detail-favorite').classList.contains('is-favorite-cancel') && " +
            "document.getElementById('btn-detail-favorite').getAttribute('aria-pressed') === 'false'"),
        'local favorite cancel animation');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('btn-detail-favorite').classList.contains('is-favorite-cancel') && " +
            "!document.getElementById('btn-detail-favorite').disabled"),
        'favorite cancel settled');

    // 云端点赞 true→false：立即回线稿、短回缩动画，双点只发一次。
    const unlikeBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudLike').length");
    const unlikeImmediate = await cdp.evaluate(`(() => {
        window.__holdActions.cloudLike = true;
        var button = document.getElementById('btn-detail-cloud-like');
        button.click(); button.click(); button.click();
        return {
            calls: window.__cloudCalls.filter((x) => x.action === 'cloudLike').length,
            canceling: button.classList.contains('is-like-canceling'),
            pressing: button.classList.contains('is-like-pressing'),
            isLiked: button.classList.contains('is-liked'),
            pressed: button.getAttribute('aria-pressed'),
            label: button.getAttribute('aria-label'),
            title: button.title,
            disabled: button.disabled
        };
    })()`);
    assert.equal(unlikeImmediate.calls, unlikeBefore + 1);
    assert.equal(unlikeImmediate.canceling, true);
    assert.equal(unlikeImmediate.pressing, false);
    assert.equal(unlikeImmediate.isLiked, false);
    assert.equal(unlikeImmediate.pressed, 'false');
    assert.equal(unlikeImmediate.label, '点赞');
    assert.equal(unlikeImmediate.title, '点赞');
    assert.equal(unlikeImmediate.disabled, true);
    await cdp.evaluate('window.__holdActions = {}; window.__deliverHeld();');
    await waitFor(
        () => cdp.evaluate(
            "window.__mock.liked === false && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-liked') && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-canceling') && " +
            "!document.getElementById('btn-detail-cloud-like').classList.contains('is-like-pressing') && " +
            "document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed') === 'false' && " +
            "!document.getElementById('btn-detail-cloud-like').disabled"),
        'cloud unliked and ready again');

    // 评论从底部面板打开，文档流中不再有评论区。
    const commentCallsBeforeOpen = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'comments').length");
    const commentImmediate = await cdp.evaluate(`(() => {
        var button = document.getElementById('btn-detail-comments');
        button.click();
        return {
            pop: button.classList.contains('is-comment-pop'),
            open: document.getElementById('detail-comment-sheet').classList.contains('is-open'),
            ariaHidden: document.getElementById('detail-comment-sheet').getAttribute('aria-hidden')
        };
    })()`);
    assert.equal(commentImmediate.pop, true);
    assert.equal(commentImmediate.open, true);
    assert.equal(commentImmediate.ariaHidden, 'false');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open') && " +
            "document.activeElement.id === 'btn-detail-comment-close' && " +
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 3"),
        'comments loaded in sheet');
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'comments').length"),
        commentCallsBeforeOpen + 1);
    const commentsInit = await cdp.evaluate(`({
        ariaModal: document.getElementById('detail-comment-panel').getAttribute('aria-modal'),
        role: document.getElementById('detail-comment-panel').getAttribute('role'),
        inert: document.querySelector('.screen').hasAttribute('inert'),
        xss: window.__xss,
        deleteButtons: document.querySelectorAll(
            '#detail-comment-list .comment-delete-btn').length,
        ownReplyDelete: !!document.querySelector(
            '#detail-comment-list .comment-item.reply .comment-delete-btn'),
        guestVisible: !document.getElementById('detail-comment-guest').classList.contains('hidden'),
        formVisible: !document.getElementById('detail-comment-form').classList.contains('hidden'),
        countText: document.getElementById('detail-comment-sheet-title').textContent
    })`);
    assert.equal(commentsInit.ariaModal, 'true');
    assert.equal(commentsInit.role, 'dialog');
    assert.equal(commentsInit.inert, true);
    assert.equal(commentsInit.xss, 0);
    assert.equal(commentsInit.deleteButtons, 2);
    assert.equal(commentsInit.ownReplyDelete, true);
    assert.equal(commentsInit.guestVisible, false);
    assert.equal(commentsInit.formVisible, true);
    assert(commentsInit.countText.includes('评论'));
    await sleep(420);
    const commentLayout = await cdp.evaluate(`(() => {
        const panel = document.getElementById('detail-comment-panel');
        const head = panel.querySelector('.detail-comment-head');
        const scroll = document.getElementById('detail-comment-scroll');
        const composer = document.getElementById('detail-comment-composer');
        const input = document.getElementById('detail-comment-input');
        const submit = document.getElementById('btn-detail-comment-submit');
        const refresh = document.getElementById('btn-detail-comments-refresh');
        const hr = head.getBoundingClientRect();
        const sr = scroll.getBoundingClientRect();
        const cr = composer.getBoundingClientRect();
        const pr = panel.getBoundingClientRect();
        const ir = input.getBoundingClientRect();
        const br = submit.getBoundingClientRect();
        const rr = refresh.getBoundingClientRect();
        const xr = document.getElementById('btn-detail-comment-close').getBoundingClientRect();
        return {
            headerButtons: Array.from(head.querySelectorAll('button'))
                .map((button) => button.id),
            refreshInScroll: scroll.contains(refresh),
            refreshInHeader: head.contains(refresh),
            refreshInActions: head.querySelector('.detail-comment-head-actions').contains(refresh),
            refreshRect: { left: rr.left, right: rr.right, top: rr.top, bottom: rr.bottom },
            closeRect: { left: xr.left, right: xr.right, top: xr.top, bottom: xr.bottom },
            composerOutsideScroll: !scroll.contains(composer),
            inputInComposer: composer.contains(input),
            submitInComposer: composer.contains(submit),
            listAboveComposer: sr.bottom <= cr.top + 1,
            headerAboveScroll: hr.bottom <= sr.top + 1,
            scrollFlexGrow: getComputedStyle(scroll).flexGrow,
            scrollIsLargest: sr.height > cr.height,
            composerInsidePanel: cr.bottom <= pr.bottom + 1,
            inputInsideComposer: ir.top >= cr.top - 1 && ir.bottom <= cr.bottom + 1,
            submitInsidePanel: br.right <= pr.right + 1 && br.bottom <= pr.bottom + 1,
            placeholder: input.getAttribute('placeholder'),
            inputRows: input.getAttribute('rows')
        };
    })()`);
    assert.deepEqual(commentLayout.headerButtons,
        ['btn-detail-comments-refresh', 'btn-detail-comment-close']);
    assert.equal(commentLayout.refreshInScroll, false);
    assert.equal(commentLayout.refreshInHeader, true);
    assert.equal(commentLayout.refreshInActions, true);
    const refreshToClose = commentLayout.closeRect.left - commentLayout.refreshRect.right;
    assert(refreshToClose >= 8 && refreshToClose <= 10, JSON.stringify({ refreshToClose, commentLayout }));
    assert(Math.abs(
        (commentLayout.refreshRect.top + commentLayout.refreshRect.bottom) / 2 -
        (commentLayout.closeRect.top + commentLayout.closeRect.bottom) / 2) < 0.6,
        JSON.stringify(commentLayout));
    assert(Math.abs(
        (commentLayout.refreshRect.bottom - commentLayout.refreshRect.top) -
        (commentLayout.closeRect.bottom - commentLayout.closeRect.top)) < 0.6,
        JSON.stringify(commentLayout));
    assert.equal(commentLayout.composerOutsideScroll, true);
    assert.equal(commentLayout.inputInComposer, true);
    assert.equal(commentLayout.submitInComposer, true);
    assert.equal(commentLayout.listAboveComposer, true);
    assert.equal(commentLayout.headerAboveScroll, true);
    assert.equal(commentLayout.scrollFlexGrow, '1');
    assert.equal(commentLayout.scrollIsLargest, true);
    assert.equal(commentLayout.composerInsidePanel, true);
    assert.equal(commentLayout.inputInsideComposer, true);
    assert.equal(commentLayout.submitInsidePanel, true);
    assert.equal(commentLayout.placeholder, '说点什么…');
    assert.equal(commentLayout.inputRows, '1');
    const autoGrow = await cdp.evaluate(`(() => {
        const input = document.getElementById('detail-comment-input');
        const before = input.getBoundingClientRect().height;
        input.value = Array(12).fill('一行测试文字').join('\\n');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const grown = input.getBoundingClientRect().height;
        const overflow = getComputedStyle(input).overflowY;
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return { before, grown, reset: input.getBoundingClientRect().height, overflow };
    })()`);
    assert(autoGrow.grown >= autoGrow.before + 30, JSON.stringify(autoGrow));
    assert(autoGrow.grown <= autoGrow.before * 4 + 22, JSON.stringify(autoGrow));
    assert.equal(autoGrow.overflow, 'auto');
    assert(Math.abs(autoGrow.reset - autoGrow.before) <= 1.2,
        JSON.stringify(autoGrow));
    const focusTrap = await cdp.evaluate(`(() => {
        const panel = document.getElementById('detail-comment-panel');
        const nodes = Array.from(panel.querySelectorAll(
            'button:not([disabled]), textarea:not([disabled])'))
            .filter((el) => el.offsetParent !== null);
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        first.focus();
        first.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Tab', shiftKey: true, bubbles: true, cancelable: true
        }));
        const backwards = document.activeElement === last;
        last.focus();
        last.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Tab', bubbles: true, cancelable: true
        }));
        return { backwards, forwards: document.activeElement === first };
    })()`);
    assert.equal(focusTrap.backwards, true);
    assert.equal(focusTrap.forwards, true);
    const fixedComposer = await cdp.evaluate(`(() => {
        const scroll = document.getElementById('detail-comment-scroll');
        const composer = document.getElementById('detail-comment-composer');
        const spacer = document.createElement('div');
        spacer.id = 'tmp-comment-scroll-spacer';
        spacer.style.height = '1200px';
        spacer.style.flex = 'none';
        scroll.appendChild(spacer);
        const before = composer.getBoundingClientRect().top;
        scroll.scrollTop = 360;
        const moved = scroll.scrollTop > 0;
        const after = composer.getBoundingClientRect().top;
        const inputInside = composer.contains(document.getElementById('detail-comment-input'));
        spacer.remove();
        scroll.scrollTop = 0;
        return { moved, before, after, inputInside };
    })()`);
    assert.equal(fixedComposer.moved, true);
    assert(Math.abs(fixedComposer.before - fixedComposer.after) < 0.6,
        JSON.stringify(fixedComposer));
    assert.equal(fixedComposer.inputInside, true);

    await cdp.evaluate(`
        document.getElementById('detail-comment-scroll').scrollTop = 0;
    `);
    await sleep(160);
    if (screenshotMode) await sleep(2300);
    await hideToastForScreenshot();
    await captureScreenshot('android-detail-comments.png');

    await cdp.evaluate(`
        var root = document.querySelector('#detail-comment-list .comment-item:not(.reply)');
        root.click();
        document.getElementById('detail-comment-input').value = '回复测试 <b>安全</b>';
        document.getElementById('detail-comment-spoiler').checked = true;
        window.__holdActions.cloudCommentAdd = true;
        var submit = document.getElementById('btn-detail-comment-submit');
        submit.click(); submit.click();
    `);
    await sleep(80);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').length"),
        1);
    assert.equal(
        await cdp.evaluate("document.getElementById('detail-comment-reply').classList.contains('hidden')"),
        false);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-comment-reply-label').textContent" +
            ".startsWith('回复 @')"), true);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-comment-composer')" +
            ".contains(document.getElementById('detail-comment-reply'))"), true);
    assert.equal(
        await cdp.evaluate("document.getElementById('btn-detail-comment-submit').disabled"), true);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('btn-detail-comment-submit').getAttribute('aria-label')"),
        '正在发表评论');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('btn-detail-comment-submit').textContent.trim()"),
        '');
    await cdp.evaluate('window.__holdActions = {}; window.__deliverHeld();');
    await waitFor(
        () => cdp.evaluate(
            "Array.from(document.querySelectorAll('#detail-comment-list .comment-body'))" +
            ".some((x) => x.textContent.includes('回复测试 <b>安全</b>')) && " +
            "document.getElementById('detail-comment-input').value === '' && " +
            "document.getElementById('detail-comment-reply').classList.contains('hidden')"),
        'reply added and refreshed');
    const addCall = await cdp.evaluate(`(() => {
        const call = window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').pop();
        return {
            id: call.id, comment: call.comment, replyTo: call.replyTo,
            spoiler: call.spoiler, xss: window.__xss,
            injected: document.querySelectorAll('#detail-comment-list img[src="x"]').length
        };
    })()`);
    assert.equal(addCall.id, 'f1');
    assert.equal(addCall.replyTo, 'c1');
    assert.equal(addCall.spoiler, true);
    assert.equal(addCall.xss, 0);
    assert.equal(addCall.injected, 0);

    const deleteBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length");
    await cdp.evaluate(`(() => {
        const target = Array.from(document.querySelectorAll('#detail-comment-list .comment-item'))
            .find((item) => item.querySelector('.comment-body') &&
                item.querySelector('.comment-body').textContent === '我的评论');
        target.querySelector('.comment-delete-btn').click();
    })()`);
    await sleep(60);
    assert.equal(
        await cdp.evaluate("!document.getElementById('modal').classList.contains('hidden')"), true);
    assert.equal(
        await cdp.evaluate("window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length"),
        deleteBefore);
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'cloudCommentDelete') && " +
            "!Array.from(document.querySelectorAll('#detail-comment-list .comment-body'))" +
            ".some((x) => x.textContent === '我的评论')"),
        'own comment deleted');

    // 关闭按钮、遮罩、Android 返回都只关闭评论面板。
    await click('#btn-detail-comment-close');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('hidden') && " +
            "document.activeElement.id === 'btn-detail-comments' && " +
            "document.getElementById('btn-detail-comments').getAttribute('aria-expanded') === 'false' && " +
            "!document.querySelector('.screen').hasAttribute('inert')"),
        'comment sheet closed by button');

    const commentCallsBeforeReopen = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'comments').length");
    await click('#btn-detail-comments');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open') && " +
            "document.activeElement.id === 'btn-detail-comment-close'"),
        'comment sheet reopened');
    await sleep(180);
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'comments').length"),
        commentCallsBeforeReopen);
    assert.equal(
        await cdp.evaluate(
            "document.querySelectorAll('#detail-comment-list .comment-item').length"),
        3);
    await click('#detail-comment-sheet .detail-sheet-scrim');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('hidden')"),
        'comment sheet closed by scrim');

    await click('#btn-detail-comments');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open')"),
        'comment sheet reopened for back');
    assert.equal(await cdp.evaluate('window.jmHandleBack()'), true);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('hidden') && " +
            "!document.getElementById('page-detail').classList.contains('hidden')"),
        'comment sheet closed by back');

    // 评论滚动区：刷新失败可重试，加载更多和空状态都留在同一条滚动列表。
    await cdp.evaluate(`
        window.__originalCommentsForPaging = window.__mock.comments;
        window.__mock.comments = Array.from({ length: 25 }, function (_, i) {
            return {
                id: 'extra-' + i, userId: '99', nickname: '读者' + i,
                content: '分页评论 ' + i, time: '刚刚', likes: 0,
                spoiler: false, replies: []
            };
        });
    `);
    await click('#btn-detail-comments');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open')"),
        'comment sheet open for refresh pagination');
    await sleep(420);
    const pagingCallsBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'comments').length");
    await cdp.evaluate(`
        window.__commentsFailOnce = true;
        document.getElementById('btn-detail-comments-refresh').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-info').textContent.includes('评论加载失败') && " +
            "document.getElementById('btn-detail-comments-refresh').getAttribute('aria-label') === '重试评论' && " +
            "document.getElementById('btn-detail-comments-refresh').classList.contains('is-error') && " +
            "!document.getElementById('btn-detail-comments-refresh').disabled"),
        'comment refresh error state');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-comment-info').textContent.includes('点击刷新重试')"),
        true);
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'comments').length"),
        pagingCallsBefore + 1);
    await click('#btn-detail-comments-refresh');
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 20 && " +
            "document.getElementById('btn-detail-comments-refresh').getAttribute('aria-label') === '刷新评论' && " +
            "!document.getElementById('btn-detail-comments-refresh').classList.contains('is-error') && " +
            "!document.getElementById('detail-comment-more-wrap').classList.contains('hidden') && " +
            "document.getElementById('detail-comment-count').textContent === '(25)'"),
        'comment refreshed page one of two');
    const afterFirstPageScroll = await cdp.evaluate(`(() => {
        const list = document.getElementById('detail-comment-list');
        const scroll = document.getElementById('detail-comment-scroll');
        const input = document.getElementById('detail-comment-input').getBoundingClientRect();
        const last = list.lastElementChild.getBoundingClientRect();
        return {
            listInsideScroll: scroll.contains(list),
            moreInsideScroll: scroll.contains(document.getElementById('btn-detail-comments-more')),
            inputFixedOutsideScroll: !scroll.contains(document.getElementById('detail-comment-input')),
            listOverflow: list.scrollHeight > scroll.clientHeight,
            inputTop: input.top,
            lastBottom: last.bottom
        };
    })()`);
    assert.equal(afterFirstPageScroll.listInsideScroll, true);
    assert.equal(afterFirstPageScroll.moreInsideScroll, true);
    assert.equal(afterFirstPageScroll.inputFixedOutsideScroll, true);
    assert.equal(afterFirstPageScroll.listOverflow, true);
    await click('#btn-detail-comments-more');
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 25 && " +
            "document.getElementById('detail-comment-info').textContent.includes('第 2 页') && " +
            "document.getElementById('detail-comment-more-wrap').classList.contains('hidden')"),
        'comment load more page two');
    const afterMoreInput = await cdp.evaluate(
        "document.getElementById('detail-comment-input').getBoundingClientRect().top");
    assert(Math.abs(afterMoreInput - afterFirstPageScroll.inputTop) < 0.6,
        JSON.stringify({ afterFirstPageScroll, afterMoreInput }));
    await cdp.evaluate(`
        window.__mock.comments = [];
        document.getElementById('btn-detail-comments-refresh').click();
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-list').textContent.includes('还没有评论。') && " +
            "document.getElementById('detail-comment-info').textContent.includes('本页 0 条')"),
        'comment empty state in scroll');
    await cdp.evaluate(
        "window.__mock.comments = window.__originalCommentsForPaging;");
    await click('#btn-detail-comment-close');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('hidden')"),
        'comment sheet closed after pagination');

    // 评论卡片：整卡回复、右下角垃圾桶、失败清洗与防重入。
    const commentMarkup = screenshotMode ? '' :
        ' <img src=x onerror=window.__xss=701>';
    const actionComments = [
        {
            id: 'root-other', userId: '99', nickname: '外部作者',
            content: '外部根评论' + commentMarkup,
            time: '刚刚', likes: 1, spoiler: false,
            replies: [
                {
                    id: 'nested-other', userId: '77', nickname: '嵌套作者',
                    content: '嵌套回复正文', time: '刚刚', likes: 0,
                    spoiler: false,
                    replies: [{
                        id: 'nested-mine', userId: '42', nickname: '云端测试员',
                        content: '我的嵌套回复', time: '刚刚', likes: 0,
                        spoiler: false, replies: []
                    }]
                },
                {
                    id: 'mine-reply', userId: '42', nickname: '云端测试员',
                    content: '我的回复', time: '刚刚', likes: 0,
                    spoiler: false, replies: []
                }
            ]
        },
        {
            id: 'root-mine', userId: '42', nickname: '云端测试员',
            content: '我的根评论', time: '刚刚', likes: 0,
            spoiler: false,
            replies: [{
                id: 'reply-to-mine', userId: '88', nickname: '回复我的人',
                content: '回复我的内容', time: '刚刚', likes: 0,
                spoiler: false, replies: []
            }]
        }
    ];
    await cdp.evaluate(`
        window.__commentActionsOriginal = window.__mock.comments;
        window.__mock.comments = ${JSON.stringify(actionComments)};
        window.__xss = 0;
    `);
    await click('#btn-detail-comments');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open')"),
        'comment sheet reopened for card actions');
    await cdp.evaluate(
        "document.getElementById('btn-detail-comments-refresh').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 6 && " +
            "!!document.querySelector('.comment-item[data-comment-id=\"root-other\"]')"),
        'action comment fixtures rendered');
    await sleep(420);
    const richInit = await cdp.evaluate(`(() => {
        const list = document.getElementById('detail-comment-list');
        const card = (id) => list.querySelector(
            '.comment-item[data-comment-id="' + id + '"]');
        const rootOther = card('root-other');
        const rootMine = card('root-mine');
        const deletes = Array.from(list.querySelectorAll('.comment-delete-btn'));
        const first = deletes[0];
        const dr = first ? first.getBoundingClientRect() : null;
        const hitExtended = !!dr && [
            [dr.left - 1, dr.top + dr.height / 2],
            [dr.right + 1, dr.top + dr.height / 2],
            [dr.left + dr.width / 2, dr.top - 1],
            [dr.left + dr.width / 2, dr.bottom + 1]
        ].some(([x, y]) => document.elementFromPoint(x, y) === first);
        const before = first ? getComputedStyle(first, '::before') : null;
        return {
            total: list.querySelectorAll('.comment-item').length,
            replyActionCount: list.querySelectorAll('.comment-action').length,
            textReplyCount: Array.from(list.querySelectorAll('button')).filter((b) =>
                ['回复', '登录后回复'].includes(b.textContent.trim())).length,
            buttonTexts: Array.from(list.querySelectorAll('button'))
                .map((b) => b.textContent.trim()),
            deleteButtons: deletes.length,
            rootRole: rootOther.getAttribute('role'),
            rootTab: rootOther.tabIndex,
            rootLabel: rootOther.getAttribute('aria-label'),
            nestedRole: card('nested-other').getAttribute('role'),
            replyToMineRole: card('reply-to-mine').getAttribute('role'),
            ownRole: rootMine.getAttribute('role'),
            ownTab: rootMine.getAttribute('tabindex'),
            ownRootDelete: !!rootMine.querySelector(
                ':scope > .comment-owner-actions > .comment-delete-btn'),
            ownNestedDelete: !!card('nested-mine').querySelector(
                ':scope > .comment-owner-actions > .comment-delete-btn'),
            otherHasDelete: !!rootOther.querySelector('.comment-delete-btn'),
            deleteAria: first ? first.getAttribute('aria-label') : '',
            deleteTitle: first ? first.title : '',
            deleteWidth: dr ? dr.width : 0,
            deleteHeight: dr ? dr.height : 0,
            hitExtended: hitExtended,
            beforeWidth: before ? before.width : '',
            beforeHeight: before ? before.height : '',
            svgCount: first ? first.querySelectorAll('svg').length : 0,
            countText: document.getElementById('detail-comment-count').textContent,
            infoText: document.getElementById('detail-comment-info').textContent,
            xss: window.__xss,
            injectedImages: list.querySelectorAll('img').length,
            literalMarkup: list.textContent.includes('<img src=x')
        };
    })()`);
    assert.equal(richInit.total, 6, JSON.stringify(richInit));
    assert.equal(richInit.replyActionCount, 0, JSON.stringify(richInit));
    assert.equal(richInit.textReplyCount, 0, JSON.stringify(richInit));
    assert.deepEqual(richInit.buttonTexts, ['', '', ''], JSON.stringify(richInit));
    assert.equal(richInit.deleteButtons, 3, JSON.stringify(richInit));
    assert.equal(richInit.rootRole, 'button', JSON.stringify(richInit));
    assert.equal(richInit.rootTab, 0, JSON.stringify(richInit));
    assert(richInit.rootLabel.includes('外部作者'), JSON.stringify(richInit));
    assert.equal(richInit.nestedRole, 'button', JSON.stringify(richInit));
    assert.equal(richInit.replyToMineRole, 'button', JSON.stringify(richInit));
    assert.equal(richInit.ownRole, null, JSON.stringify(richInit));
    assert.equal(richInit.ownTab, null, JSON.stringify(richInit));
    assert.equal(richInit.ownRootDelete, true, JSON.stringify(richInit));
    assert.equal(richInit.ownNestedDelete, true, JSON.stringify(richInit));
    assert.equal(richInit.otherHasDelete, false, JSON.stringify(richInit));
    assert.equal(richInit.deleteAria, '删除评论', JSON.stringify(richInit));
    assert.equal(richInit.deleteTitle, '删除评论', JSON.stringify(richInit));
    assert(richInit.deleteWidth >= 36 && richInit.deleteWidth <= 40 &&
        richInit.deleteHeight >= 36 && richInit.deleteHeight <= 40,
        JSON.stringify(richInit));
    assert.equal(richInit.hitExtended, true, JSON.stringify(richInit));
    assert.equal(richInit.beforeWidth, '44px', JSON.stringify(richInit));
    assert.equal(richInit.beforeHeight, '44px', JSON.stringify(richInit));
    assert.equal(richInit.svgCount, 1, JSON.stringify(richInit));
    assert.equal(richInit.countText, '(2)', JSON.stringify(richInit));
    assert(richInit.infoText.includes('共 2 条评论'), JSON.stringify(richInit));
    assert.equal(richInit.xss, 0, JSON.stringify(richInit));
    assert.equal(richInit.injectedImages, 0, JSON.stringify(richInit));
    if (!screenshotMode) assert.equal(richInit.literalMarkup, true, JSON.stringify(richInit));

    await cdp.evaluate(`document.querySelector(
        '.comment-item[data-comment-id="root-other"] .comment-body').click()`);
    await sleep(60);
    const rootReplyState = await cdp.evaluate(`(() => {
        const card = document.querySelector(
            '.comment-item[data-comment-id="root-other"]');
        return {
            hidden: document.getElementById('detail-comment-reply').classList.contains('hidden'),
            label: document.getElementById('detail-comment-reply-label').textContent,
            focus: document.activeElement.id,
            highlighted: card.classList.contains('is-replying'),
            inComposer: document.getElementById('detail-comment-composer')
                .contains(document.getElementById('detail-comment-reply'))
        };
    })()`);
    assert.equal(rootReplyState.hidden, false, JSON.stringify(rootReplyState));
    assert.equal(rootReplyState.label, '回复 @外部作者', JSON.stringify(rootReplyState));
    assert.equal(rootReplyState.focus, 'detail-comment-input', JSON.stringify(rootReplyState));
    assert.equal(rootReplyState.highlighted, true, JSON.stringify(rootReplyState));
    assert.equal(rootReplyState.inComposer, true, JSON.stringify(rootReplyState));
    if (screenshotMode) {
        await hideToastForScreenshot();
        await captureScreenshot('android-detail-comment-actions.png');
    }
    await click('#btn-detail-comment-reply-cancel');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-reply').classList.contains('hidden') && " +
            "!document.querySelector('.comment-item.is-replying')"),
        'reply target canceled');

    await cdp.evaluate(`(() => {
        const card = document.querySelector(
            '.comment-item[data-comment-id="root-other"]');
        card.focus();
        card.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter', bubbles: true, cancelable: true
        }));
    })()`);
    await sleep(60);
    assert.equal(
        await cdp.evaluate("document.getElementById('detail-comment-reply-label').textContent"),
        '回复 @外部作者');
    assert.equal(
        await cdp.evaluate("document.activeElement.id"), 'detail-comment-input');
    await cdp.evaluate(`(() => {
        const card = document.querySelector(
            '.comment-item[data-comment-id="nested-other"]');
        card.focus();
        card.dispatchEvent(new KeyboardEvent('keydown', {
            key: ' ', bubbles: true, cancelable: true
        }));
    })()`);
    await sleep(60);
    const nestedKeyboard = await cdp.evaluate(`({
        label: document.getElementById('detail-comment-reply-label').textContent,
        focus: document.activeElement.id,
        highlighted: Array.from(document.querySelectorAll('.comment-item.is-replying'))
            .map((el) => el.dataset.commentId)
    })`);
    assert.equal(nestedKeyboard.label, '回复 @嵌套作者', JSON.stringify(nestedKeyboard));
    assert.equal(nestedKeyboard.focus, 'detail-comment-input', JSON.stringify(nestedKeyboard));
    assert.deepEqual(nestedKeyboard.highlighted, ['nested-other'],
        JSON.stringify(nestedKeyboard));

    await cdp.evaluate(`document.querySelector(
        '.comment-item[data-comment-id="root-mine"] .comment-body').click()`);
    await sleep(60);
    assert.equal(
        await cdp.evaluate("document.getElementById('detail-comment-reply-label').textContent"),
        '回复 @嵌套作者', 'clicking own comment must not replace reply target');
    assert.equal(
        await cdp.evaluate("document.querySelectorAll('.comment-item.is-replying').length"), 1);
    await click('#btn-detail-comment-reply-cancel');
    await cdp.evaluate(`document.querySelector(
        '.comment-item[data-comment-id="nested-mine"] .comment-body').click()`);
    await sleep(60);
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-comment-reply').classList.contains('hidden')"),
        true, 'clicking own nested reply must not bubble to its parent');

    await cdp.evaluate(`(() => {
        const input = document.getElementById('detail-comment-input');
        input.value = '嵌套回复测试 <b>安全</b>';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('detail-comment-spoiler').checked = true;
        document.querySelector(
            '.comment-item[data-comment-id="nested-other"] .comment-body').click();
    })()`);
    await sleep(60);
    assert.equal(
        await cdp.evaluate("document.getElementById('detail-comment-reply-label').textContent"),
        '回复 @嵌套作者');
    const composerBeforeError = await cdp.evaluate(
        "document.getElementById('detail-comment-composer').getBoundingClientRect().height");
    const addCallsBeforeError = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').length");
    await cdp.evaluate(`(() => {
        window.__held = [];
        window.__holdActions.cloudCommentAdd = true;
        document.getElementById('btn-detail-comment-submit').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "window.__held.filter((x) => x.action === 'cloudCommentAdd').length === 1"),
        'held nested comment send');
    const rawCommentError =
        'HTTPSConnectionPool(host=www.example.com): url: https://www.example.com/comment?retry=0 ' +
        'HTTP 502 ResponseUnexpectedException 请求重试全部失败 Timeout /comment';
    const rawErrorEvent = {
        kind: 'cloudError', action: 'cloudCommentAdd', message: rawCommentError
    };
    await cdp.evaluate('window.jmOnEvent(JSON.stringify(' +
        JSON.stringify(rawErrorEvent) + '))');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-compose-info').textContent === " +
            "'评论发送失败，服务暂时不可用，请稍后重试' && " +
            "!document.getElementById('btn-detail-comment-submit').disabled"),
        'sanitized comment send failure');
    const failedDraft = await cdp.evaluate(`(() => {
        const input = document.getElementById('detail-comment-input');
        const spoiler = document.getElementById('detail-comment-spoiler');
        const info = document.getElementById('detail-comment-compose-info');
        const toast = document.getElementById('toast');
        const log = document.getElementById('log');
        const allText = document.body.innerText + '\\n' + toast.textContent + '\\n' + log.textContent;
        const rawParts = ['https://', 'example.com', '/comment', 'retry=0',
            'ResponseUnexpectedException', 'HTTP 502', 'HTTPSConnectionPool',
            '请求重试全部失败'];
        return {
            value: input.value,
            spoiler: spoiler.checked,
            replyHidden: document.getElementById('detail-comment-reply').classList.contains('hidden'),
            replyLabel: document.getElementById('detail-comment-reply-label').textContent,
            info: info.textContent,
            infoError: info.classList.contains('error'),
            toast: toast.textContent,
            submitDisabled: document.getElementById('btn-detail-comment-submit').disabled,
            inputDisabled: input.disabled,
            spoilerDisabled: spoiler.disabled,
            composerHeight: document.getElementById('detail-comment-composer').getBoundingClientRect().height,
            visibleCount: document.querySelectorAll('#detail-comment-list .comment-item').length,
            rawVisible: rawParts.filter((part) => allText.includes(part))
        };
    })()`);
    assert.equal(failedDraft.value, '嵌套回复测试 <b>安全</b>', JSON.stringify(failedDraft));
    assert.equal(failedDraft.spoiler, true, JSON.stringify(failedDraft));
    assert.equal(failedDraft.replyHidden, false, JSON.stringify(failedDraft));
    assert.equal(failedDraft.replyLabel, '回复 @嵌套作者', JSON.stringify(failedDraft));
    assert.equal(failedDraft.info, '评论发送失败，服务暂时不可用，请稍后重试',
        JSON.stringify(failedDraft));
    assert.equal(failedDraft.infoError, true, JSON.stringify(failedDraft));
    assert.equal(failedDraft.toast, '评论发送失败，服务暂时不可用，请稍后重试',
        JSON.stringify(failedDraft));
    assert.equal(failedDraft.submitDisabled, false, JSON.stringify(failedDraft));
    assert.equal(failedDraft.inputDisabled, false, JSON.stringify(failedDraft));
    assert.equal(failedDraft.spoilerDisabled, false, JSON.stringify(failedDraft));
    assert(failedDraft.composerHeight <= composerBeforeError + 30,
        JSON.stringify({ composerBeforeError, failedDraft }));
    assert.equal(failedDraft.visibleCount, 6, JSON.stringify(failedDraft));
    assert.deepEqual(failedDraft.rawVisible, [], JSON.stringify(failedDraft));

    await cdp.evaluate(`(() => {
        window.jmOnEvent(JSON.stringify({
            kind: 'cloudResult', action: 'cloudCommentAdd',
            result: { ok: true, message: '迟到的成功不应生效' }
        }));
        window.jmOnEvent(JSON.stringify({
            kind: 'cloudError', action: 'cloudCommentAdd',
            message: 'HTTP 504 late https://late.example.com/comment'
        }));
    })()`);
    await sleep(100);
    const afterLateCommentEvents = await cdp.evaluate(`({
        value: document.getElementById('detail-comment-input').value,
        spoiler: document.getElementById('detail-comment-spoiler').checked,
        replyHidden: document.getElementById('detail-comment-reply').classList.contains('hidden'),
        replyLabel: document.getElementById('detail-comment-reply-label').textContent,
        info: document.getElementById('detail-comment-compose-info').textContent,
        toast: document.getElementById('toast').textContent,
        submitDisabled: document.getElementById('btn-detail-comment-submit').disabled,
        visibleCount: document.querySelectorAll('#detail-comment-list .comment-item').length,
        xss: window.__xss
    })`);
    assert.equal(afterLateCommentEvents.value, '嵌套回复测试 <b>安全</b>',
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.spoiler, true, JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.replyHidden, false,
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.replyLabel, '回复 @嵌套作者',
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.info, failedDraft.info,
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.toast, failedDraft.toast,
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.submitDisabled, false,
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.visibleCount, 6,
        JSON.stringify(afterLateCommentEvents));
    assert.equal(afterLateCommentEvents.xss, 0, JSON.stringify(afterLateCommentEvents));

    await cdp.evaluate(`(() => {
        window.__held = [];
        window.__holdActions = {};
        document.getElementById('btn-detail-comment-submit').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').length > " +
            addCallsBeforeError + " && " +
            "document.getElementById('detail-comment-input').value === '' && " +
            "document.getElementById('detail-comment-reply').classList.contains('hidden') && " +
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 7"),
        'manual retry succeeds with preserved reply target');
    const retriedAdd = await cdp.evaluate(`(() => {
        const call = window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').pop();
        return {
            comment: call.comment, replyTo: call.replyTo, spoiler: call.spoiler,
            xss: window.__xss,
            injected: document.querySelectorAll('#detail-comment-list img').length,
            info: document.getElementById('detail-comment-compose-info').textContent,
            infoError: document.getElementById('detail-comment-compose-info').classList.contains('error')
        };
    })()`);
    assert.equal(retriedAdd.comment, '嵌套回复测试 <b>安全</b>', JSON.stringify(retriedAdd));
    assert.equal(retriedAdd.replyTo, 'nested-other', JSON.stringify(retriedAdd));
    assert.equal(retriedAdd.spoiler, true, JSON.stringify(retriedAdd));
    assert.equal(retriedAdd.xss, 0, JSON.stringify(retriedAdd));
    assert.equal(retriedAdd.injected, 0, JSON.stringify(retriedAdd));
    assert.equal(retriedAdd.info, '评论已发表', JSON.stringify(retriedAdd));
    assert.equal(retriedAdd.infoError, false, JSON.stringify(retriedAdd));

    const deleteCallsBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length");
    await cdp.evaluate(`document.querySelector(
        '.comment-item[data-comment-id="root-mine"] .comment-delete-btn').click()`);
    await sleep(60);
    const deleteConfirm = await cdp.evaluate(`({
        modalHidden: document.getElementById('modal').classList.contains('hidden'),
        text: document.getElementById('modal-text').textContent,
        ok: document.getElementById('modal-ok').textContent,
        cancel: document.getElementById('modal-cancel').textContent,
        replyHidden: document.getElementById('detail-comment-reply').classList.contains('hidden'),
        sheetInert: document.getElementById('detail-comment-sheet').hasAttribute('inert'),
        sheetAriaHidden: document.getElementById('detail-comment-sheet')
            .getAttribute('aria-hidden')
    })`);
    assert.equal(deleteConfirm.modalHidden, false, JSON.stringify(deleteConfirm));
    assert.equal(deleteConfirm.text, '是否删除这条评论？', JSON.stringify(deleteConfirm));
    assert.equal(deleteConfirm.ok, '删除', JSON.stringify(deleteConfirm));
    assert.equal(deleteConfirm.cancel, '取消', JSON.stringify(deleteConfirm));
    assert.equal(deleteConfirm.replyHidden, true, JSON.stringify(deleteConfirm));
    assert.equal(deleteConfirm.sheetInert, true, JSON.stringify(deleteConfirm));
    assert.equal(deleteConfirm.sheetAriaHidden, 'true', JSON.stringify(deleteConfirm));
    if (screenshotMode) {
        await hideToastForScreenshot();
        await captureScreenshot('android-detail-comment-delete.png');
    }
    await click('#modal-cancel');
    await waitFor(
        () => cdp.evaluate("document.getElementById('modal').classList.contains('hidden')"),
        'comment delete confirmation canceled');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-comment-sheet').hasAttribute('inert')"),
        false);
    assert.notEqual(
        await cdp.evaluate(
            "document.getElementById('detail-comment-sheet').getAttribute('aria-hidden')"),
        'true');
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length"),
        deleteCallsBefore);
    assert.equal(
        await cdp.evaluate("!!document.querySelector('.comment-item[data-comment-id=\"root-mine\"]')"),
        true);

    await cdp.evaluate(`(() => {
        window.__held = [];
        window.__holdActions.cloudCommentDelete = true;
        document.querySelector(
            '.comment-item[data-comment-id="root-mine"] .comment-delete-btn').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('modal').classList.contains('hidden')"),
        'comment delete confirmation shown');
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length === " +
            (deleteCallsBefore + 1) + " && window.__held.length === 1"),
        'held comment delete');
    const deleteBusy = await cdp.evaluate(`(() => {
        const buttons = Array.from(document.querySelectorAll(
            '#detail-comment-list .comment-delete-btn'));
        return {
            total: buttons.length,
            disabled: buttons.filter((b) => b.disabled).length,
            labels: buttons.map((b) => b.getAttribute('aria-label')),
            text: buttons.map((b) => b.textContent.trim())
        };
    })()`);
    assert.equal(deleteBusy.total, 4, JSON.stringify(deleteBusy));
    assert.equal(deleteBusy.disabled, 4, JSON.stringify(deleteBusy));
    assert(deleteBusy.labels.every((label) => label === '删除评论'), JSON.stringify(deleteBusy));
    assert(deleteBusy.text.every((text) => text === ''), JSON.stringify(deleteBusy));
    await cdp.evaluate(`(() => {
        const button = document.querySelector(
            '.comment-item[data-comment-id="root-mine"] .comment-delete-btn');
        button.click();
        button.click();
    })()`);
    await sleep(80);
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length"),
        deleteCallsBefore + 1, 'busy trash must not send duplicate delete');
    await cdp.evaluate('window.__deliverHeld(); window.__holdActions = {};');
    await waitFor(
        () => cdp.evaluate(
            "!document.querySelector('.comment-item[data-comment-id=\"root-mine\"]') && " +
            "document.querySelectorAll('#detail-comment-list .comment-item').length === 5 && " +
            "document.getElementById('detail-comment-compose-info').textContent === '评论已删除'"),
        'confirmed own comment deleted');
    assert.equal(
        await cdp.evaluate(
            "document.querySelectorAll('#detail-comment-list .comment-delete-btn:disabled').length"),
        0, 'delete buttons re-enabled after success');

    const deleteCallsBeforeFailure = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length");
    await cdp.evaluate(`(() => {
        window.__held = [];
        window.__holdActions.cloudCommentDelete = true;
        document.querySelector(
            '.comment-item[data-comment-id="mine-reply"] .comment-delete-btn').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('modal').classList.contains('hidden')"),
        'nested own reply delete confirmation');
    assert.equal(
        await cdp.evaluate(
            "document.getElementById('detail-comment-reply').classList.contains('hidden')"),
        true, 'trash in nested reply must not bubble to reply target');
    await click('#modal-ok');
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCommentDelete').length === " +
            (deleteCallsBeforeFailure + 1) + " && window.__held.length === 1"),
        'held failing comment delete');
    const rawDeleteError =
        'HTTP 503 Service Unavailable https://www.example.com/comment/delete?retry=0 ' +
        'ResponseUnexpectedException ConnectionTimeout';
    await cdp.evaluate('window.jmOnEvent(JSON.stringify(' + JSON.stringify({
        kind: 'cloudError', action: 'cloudCommentDelete', message: rawDeleteError
    }) + '))');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-compose-info').textContent === " +
            "'删除评论失败，服务暂时不可用，请稍后重试' && " +
            "document.querySelectorAll('#detail-comment-list .comment-delete-btn:disabled').length === 0"),
        'sanitized delete failure and recovery');
    const failedDelete = await cdp.evaluate(`(() => {
        const info = document.getElementById('detail-comment-compose-info');
        const allText = document.body.innerText + '\\n' +
            document.getElementById('toast').textContent + '\\n' +
            document.getElementById('log').textContent;
        return {
            kept: !!document.querySelector('.comment-item[data-comment-id="mine-reply"]'),
            info: info.textContent,
            infoError: info.classList.contains('error'),
            toast: document.getElementById('toast').textContent,
            busyDisabled: document.querySelectorAll(
                '#detail-comment-list .comment-delete-btn:disabled').length,
            rawVisible: ['https://', 'example.com', '/comment', 'retry=0',
                'ResponseUnexpectedException', 'HTTP 503', 'ConnectionTimeout']
                .filter((part) => allText.includes(part))
        };
    })()`);
    assert.equal(failedDelete.kept, true, JSON.stringify(failedDelete));
    assert.equal(failedDelete.info, '删除评论失败，服务暂时不可用，请稍后重试',
        JSON.stringify(failedDelete));
    assert.equal(failedDelete.infoError, true, JSON.stringify(failedDelete));
    assert.equal(failedDelete.toast, '删除评论失败，服务暂时不可用，请稍后重试',
        JSON.stringify(failedDelete));
    assert.equal(failedDelete.busyDisabled, 0, JSON.stringify(failedDelete));
    assert.deepEqual(failedDelete.rawVisible, [], JSON.stringify(failedDelete));
    await cdp.evaluate('window.__held = []; window.__holdActions = {};');

    const likePressedBeforeError = await cdp.evaluate(
        "document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed')");
    await cdp.evaluate(`(() => {
        window.__held = [];
        window.__holdActions.cloudLike = true;
        document.getElementById('btn-detail-cloud-like').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "window.__held.some((x) => x.action === 'cloudLike')"),
        'held like for generic cloud error mapping');
    const rawLikeError =
        'HTTP 504 Gateway Timeout https://www.example.com/user/like?retry=0 ' +
        'ResponseUnexpectedException 请求重试全部失败';
    await cdp.evaluate('window.jmOnEvent(JSON.stringify(' + JSON.stringify({
        kind: 'cloudError', action: 'cloudLike', message: rawLikeError
    }) + '))');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('toast').textContent === '服务暂时不可用，请稍后重试' && " +
            "!document.getElementById('btn-detail-cloud-like').disabled"),
        'generic sanitized cloud error');
    const genericCloudError = await cdp.evaluate(`(() => {
        const allText = document.body.innerText + '\\n' +
            document.getElementById('toast').textContent + '\\n' +
            document.getElementById('log').textContent;
        return {
            toast: document.getElementById('toast').textContent,
            rawVisible: ['https://', 'example.com', 'retry=0',
                'ResponseUnexpectedException', 'HTTP 504', 'Gateway Timeout',
                '请求重试全部失败'].filter((part) => allText.includes(part)),
            likeDisabled: document.getElementById('btn-detail-cloud-like').disabled,
            pressed: document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed')
        };
    })()`);
    assert.equal(genericCloudError.toast, '服务暂时不可用，请稍后重试',
        JSON.stringify(genericCloudError));
    assert.deepEqual(genericCloudError.rawVisible, [], JSON.stringify(genericCloudError));
    assert.equal(genericCloudError.likeDisabled, false, JSON.stringify(genericCloudError));
    assert.equal(genericCloudError.pressed, likePressedBeforeError,
        JSON.stringify({ likePressedBeforeError, genericCloudError }));
    await cdp.evaluate('window.__held = []; window.__holdActions = {};');

    const rawCommentsListError =
        'HTTP 502 Bad Gateway https://www.example.com/comment?retry=0 ' +
        'ResponseUnexpectedException 请求重试全部失败 ConnectionTimeout';
    await cdp.evaluate(`(() => {
        window.__commentsFailOnce = true;
        window.__commentsFailMessage = ${JSON.stringify(rawCommentsListError)};
        document.getElementById('btn-detail-comments-refresh').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-info').textContent === " +
            "'评论加载失败，服务暂时不可用，请稍后重试 · 点击刷新重试' && " +
            "document.getElementById('detail-comment-info').classList.contains('error') && " +
            "!document.getElementById('btn-detail-comments-refresh').disabled"),
        'sanitized comment list load error');
    const commentsLoadError = await cdp.evaluate(`(() => {
        const allText = document.body.innerText + '\\n' +
            document.getElementById('toast').textContent + '\\n' +
            document.getElementById('log').textContent;
        return {
            info: document.getElementById('detail-comment-info').textContent,
            rawVisible: ['https://', 'example.com', '/comment', 'retry=0',
                'ResponseUnexpectedException', 'HTTP 502', 'ConnectionTimeout',
                '请求重试全部失败'].filter((part) => allText.includes(part)),
            visibleCount: document.querySelectorAll('#detail-comment-list .comment-item').length,
            refreshLabel: document.getElementById('btn-detail-comments-refresh')
                .getAttribute('aria-label')
        };
    })()`);
    assert.equal(commentsLoadError.info,
        '评论加载失败，服务暂时不可用，请稍后重试 · 点击刷新重试',
        JSON.stringify(commentsLoadError));
    assert.deepEqual(commentsLoadError.rawVisible, [], JSON.stringify(commentsLoadError));
    assert.equal(commentsLoadError.visibleCount, 5, JSON.stringify(commentsLoadError));
    assert.equal(commentsLoadError.refreshLabel, '重试评论', JSON.stringify(commentsLoadError));
    await cdp.evaluate(`(() => {
        window.__commentsFailMessage = '';
        document.getElementById('btn-detail-comments-refresh').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('detail-comment-info').classList.contains('error') && " +
            "document.getElementById('btn-detail-comments-refresh').getAttribute('aria-label') === '刷新评论'"),
        'comment list recovered after sanitized error');

    for (const width of [320, 360, 390, 412]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
            width, height: 844, deviceScaleFactor: 1, mobile: true,
        });
        await sleep(110);
        const commentHeadLayout = await cdp.evaluate(`(() => {
            const panel = document.getElementById('detail-comment-panel');
            const head = panel.querySelector('.detail-comment-head');
            const title = head.querySelector('.detail-sheet-title');
            const actions = head.querySelector('.detail-comment-head-actions');
            const refresh = document.getElementById('btn-detail-comments-refresh');
            const close = document.getElementById('btn-detail-comment-close');
            const pr = panel.getBoundingClientRect();
            const hr = head.getBoundingClientRect();
            const tr = title.getBoundingClientRect();
            const ar = actions.getBoundingClientRect();
            const rr = refresh.getBoundingClientRect();
            const cr = close.getBoundingClientRect();
            const ts = getComputedStyle(title);
            return {
                viewport: window.innerWidth,
                docScrollWidth: document.documentElement.scrollWidth,
                panelScrollWidth: panel.scrollWidth,
                panelClientWidth: panel.clientWidth,
                headScrollWidth: head.scrollWidth,
                headClientWidth: head.clientWidth,
                titleRect: { left: tr.left, right: tr.right, top: tr.top,
                    bottom: tr.bottom, width: tr.width, height: tr.height },
                actionsRect: { left: ar.left, right: ar.right, top: ar.top,
                    bottom: ar.bottom, width: ar.width, height: ar.height },
                refreshRect: { left: rr.left, right: rr.right, top: rr.top,
                    bottom: rr.bottom, width: rr.width, height: rr.height },
                closeRect: { left: cr.left, right: cr.right, top: cr.top,
                    bottom: cr.bottom, width: cr.width, height: cr.height },
                refreshFirst: actions.firstElementChild === refresh &&
                    actions.lastElementChild === close,
                whiteSpace: ts.whiteSpace,
                lineHeight: parseFloat(ts.lineHeight),
                titleText: title.textContent.trim()
            };
        })()`);
        assert.equal(commentHeadLayout.viewport, width, JSON.stringify(commentHeadLayout));
        assert(commentHeadLayout.docScrollWidth <= width + 1,
            JSON.stringify({ width, commentHeadLayout }));
        assert(commentHeadLayout.panelScrollWidth <= commentHeadLayout.panelClientWidth + 1,
            JSON.stringify({ width, commentHeadLayout }));
        assert(commentHeadLayout.headScrollWidth <= commentHeadLayout.headClientWidth + 1,
            JSON.stringify({ width, commentHeadLayout }));
        assert.equal(commentHeadLayout.whiteSpace, 'nowrap',
            JSON.stringify({ width, commentHeadLayout }));
        assert(commentHeadLayout.titleRect.height <= commentHeadLayout.lineHeight * 1.5,
            JSON.stringify({ width, commentHeadLayout }));
        assert(commentHeadLayout.titleRect.right <= commentHeadLayout.actionsRect.left + 0.5,
            JSON.stringify({ width, commentHeadLayout }));
        assert(commentHeadLayout.refreshFirst, JSON.stringify({ width, commentHeadLayout }));
        const headFixGap = commentHeadLayout.closeRect.left - commentHeadLayout.refreshRect.right;
        assert(headFixGap >= 8 && headFixGap <= 10,
            JSON.stringify({ width, headFixGap, commentHeadLayout }));
        assert(
            Math.abs(commentHeadLayout.refreshRect.top - commentHeadLayout.closeRect.top) < 0.6 &&
            Math.abs(commentHeadLayout.refreshRect.bottom - commentHeadLayout.closeRect.bottom) < 0.6,
            JSON.stringify({ width, commentHeadLayout }));
        assert(
            Math.abs(commentHeadLayout.refreshRect.width - commentHeadLayout.closeRect.width) < 0.6 &&
            Math.abs(commentHeadLayout.refreshRect.height - commentHeadLayout.closeRect.height) < 0.6 &&
            commentHeadLayout.refreshRect.width === 44 &&
            commentHeadLayout.refreshRect.height === 44,
            JSON.stringify({ width, commentHeadLayout }));
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 412, height: 915, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await sleep(100);
    const reducedCommentMotion = await cdp.evaluate(`(() => {
        const card = document.querySelector('#detail-comment-list .comment-item.can-reply');
        const duration = getComputedStyle(card).transitionDuration;
        card.querySelector('.comment-body').click();
        return {
            duration,
            replyHidden: document.getElementById('detail-comment-reply').classList.contains('hidden'),
            label: document.getElementById('detail-comment-reply-label').textContent
        };
    })()`);
    const reducedMs = reducedCommentMotion.duration.split(',').map((part) => {
        const text = part.trim();
        const value = parseFloat(text);
        return text.endsWith('ms') ? value : value * 1000;
    });
    assert(reducedMs.every((value) => value <= 0.02), JSON.stringify(reducedCommentMotion));
    assert.equal(reducedCommentMotion.replyHidden, false, JSON.stringify(reducedCommentMotion));
    assert(reducedCommentMotion.label.startsWith('回复 @'),
        JSON.stringify(reducedCommentMotion));
    await click('#btn-detail-comment-reply-cancel');
    await cdp.send('Emulation.setEmulatedMedia', { features: [] });
    await sleep(80);

    await cdp.evaluate(`(() => {
        window.__mock.comments = window.__commentActionsOriginal;
        document.getElementById('btn-detail-comments-refresh').click();
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-list').textContent.includes('我的') && " +
            "document.getElementById('btn-detail-comments-refresh').getAttribute('aria-label') === '刷新评论'"),
        'comment action fixtures restored');

    // 详情主操作下载：球飞向底部导航，导航整体显示彩虹进度。
    await cdp.evaluate(`(() => {
        if (document.getElementById('detail-comment-sheet')
                .classList.contains('is-open')) {
            document.getElementById('btn-detail-comment-close').click();
        }
        if (document.getElementById('detail-more-sheet')
                .classList.contains('is-open')) {
            document.getElementById('btn-detail-more-close').click();
        }
    })()`);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('hidden') && " +
            "document.getElementById('detail-more-sheet').classList.contains('hidden')"),
        'detail panels closed before download motion');
    if (screenshotMode) await hideToastForScreenshot();
    const beforeQuickDownload = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'download').length");
    await cdp.evaluate(
        "document.getElementById('btn-detail-quick-download').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.some((x) => x.action === 'download') && " +
            "document.getElementById('tabbar').classList.contains('is-downloading') && " +
            "parseFloat(getComputedStyle(document.querySelector(" +
            "'#tabbar .pt-download-progress')).opacity) > 0.5"),
        'quick detail download start');
    const quickStart = await cdp.evaluate(`({
        calls: window.__cloudCalls.filter((x) => x.action === 'download').length,
        detailVisible: !document.getElementById('page-detail').classList.contains('hidden'),
        flightBalls: document.querySelectorAll('.download-flight-ball').length,
        navGlass: getComputedStyle(
            document.querySelector('#tabbar .pt-bar')).backdropFilter,
        navProgressOpacity: parseFloat(getComputedStyle(
            document.querySelector('#tabbar .pt-download-progress')).opacity)
    })`);
    assert.equal(quickStart.calls, beforeQuickDownload + 1,
        JSON.stringify(quickStart));
    assert.equal(quickStart.detailVisible, true, JSON.stringify(quickStart));
    assert.equal(quickStart.flightBalls, 1, JSON.stringify(quickStart));
    assert(quickStart.navGlass.includes('blur'), JSON.stringify(quickStart));
    assert(quickStart.navProgressOpacity > 0.5, JSON.stringify(quickStart));
    if (screenshotMode) {
        await sleep(180);
        await captureScreenshot('android-detail-download-flight.png');
    }
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({ kind: 'downloadStarted', total: 1 }));
        window.jmOnEvent(JSON.stringify({
            kind: 'imgProgress', albumId: 'f1', done: 5, total: 10,
            albumIndex: 1, albumTotal: 1
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "parseFloat(getComputedStyle(document.getElementById('tabbar'))" +
            ".getPropertyValue('--download-p')) >= 0.49 && " +
            "parseFloat(getComputedStyle(document.querySelector(" +
            "'#tabbar .pt-download-progress'), '::before').width) > 80"),
        'rainbow bottom navigation download progress');
    const navProgressVisual = await cdp.evaluate(`(() => {
        const layer = document.querySelector('#tabbar .pt-download-progress');
        const bar = document.querySelector('#tabbar .pt-bar');
        const search = document.querySelector('#tabbar .pt-search');
        const before = getComputedStyle(layer, '::before');
        const rect = layer.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        const searchRect = search.getBoundingClientRect();
        return {
            layerOpacity: getComputedStyle(layer).opacity,
            layerWidth: rect.width,
            layerZ: getComputedStyle(layer).zIndex,
            fillWidth: before.width,
            fillBackground: before.backgroundImage,
            fillOpacity: before.opacity,
            layerRight: rect.right,
            barRight: barRect.right,
            searchLeft: searchRect.left,
            afterContent: getComputedStyle(layer, '::after').content,
            fill: getComputedStyle(document.getElementById('tabbar'))
                .getPropertyValue('--download-fill').trim()
        };
    })()`);
    assert(parseFloat(navProgressVisual.layerOpacity) > 0.9,
        JSON.stringify(navProgressVisual));
    assert(parseFloat(navProgressVisual.fillWidth) > 80,
        JSON.stringify(navProgressVisual));
    assert(navProgressVisual.fillBackground.includes('linear-gradient'),
        JSON.stringify(navProgressVisual));
    assert(Math.abs(navProgressVisual.layerRight - navProgressVisual.barRight) < 1,
        JSON.stringify(navProgressVisual));
    assert(navProgressVisual.layerRight < navProgressVisual.searchLeft,
        JSON.stringify(navProgressVisual));
    assert(navProgressVisual.afterContent === 'none' ||
        navProgressVisual.afterContent === 'normal',
        JSON.stringify(navProgressVisual));
    if (screenshotMode) {
        await sleep(220);
        await captureScreenshot('android-detail-download-progress.png');
    }

    // 下载中：搜索位显示下载图标和呼吸灯；只点击搜索位才控制暂停/继续。
    await sleep(140);
    const downloadBreath = await cdp.evaluate(`(() => {
        const bar = document.getElementById('tabbar');
        const icon = bar.querySelector('.pt-action-download');
        const search = bar.querySelector('.pt-search');
        const aura = getComputedStyle(bar, '::after');
        const halo = getComputedStyle(icon, '::before');
        const iconStyle = getComputedStyle(icon);
        const searchStyle = getComputedStyle(search);
        return {
            iconAnimation: iconStyle.animationName,
            iconDuration: iconStyle.animationDuration,
            iconFilter: iconStyle.filter,
            iconWillChange: iconStyle.willChange,
            iconOpacity: parseFloat(iconStyle.opacity),
            searchAnimation: searchStyle.animationName,
            auraAnimation: aura.animationName,
            auraDuration: aura.animationDuration,
            haloAnimation: halo.animationName,
            haloDuration: halo.animationDuration,
            haloWillChange: halo.willChange,
            haloBorderStyle: halo.borderStyle
        };
    })()`);
    assert(downloadBreath.iconAnimation.includes('jm-nav-download-breathe'),
        JSON.stringify(downloadBreath));
    assert(downloadBreath.iconOpacity > 0.9, JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.iconFilter, 'none',
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.iconWillChange, 'auto',
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.searchAnimation, 'none',
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.iconDuration, '2.4s',
        JSON.stringify(downloadBreath));
    assert(downloadBreath.auraAnimation.includes('jm-nav-search-breathe'),
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.auraDuration, '2.4s',
        JSON.stringify(downloadBreath));
    assert(downloadBreath.haloAnimation.includes('jm-nav-download-halo'),
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.haloDuration, '2.4s',
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.haloWillChange, 'auto',
        JSON.stringify(downloadBreath));
    assert.equal(downloadBreath.haloBorderStyle, 'none',
        JSON.stringify(downloadBreath));

    const beforePause = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'pause').length");
    await cdp.evaluate("document.querySelector('#tabbar .pt-search').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'pause').length > " +
            beforePause + " && document.getElementById('tabbar')" +
            ".classList.contains('is-download-paused')"),
        'search button pauses download');
    await waitFor(
        () => cdp.evaluate(`(() => {
            const bar = document.getElementById('tabbar');
            const pause = bar.querySelector('.pt-action-pause');
            const cancel = bar.querySelector('.pt-download-cancel');
            const rect = cancel.getBoundingClientRect();
            return parseFloat(getComputedStyle(pause).opacity) > 0.99 &&
                parseFloat(getComputedStyle(cancel).opacity) > 0.99 &&
                rect.width >= 49.95 && rect.height >= 49.95;
        })()`),
        'download paused visual settle',
        3000,
    );
    const pausedVisual = await cdp.evaluate(`(() => {
        const bar = document.getElementById('tabbar');
        const pause = bar.querySelector('.pt-action-pause');
        const cancel = bar.querySelector('.pt-download-cancel');
        const search = bar.querySelector('.pt-search');
        const cancelRect = cancel.getBoundingClientRect();
        const searchRect = search.getBoundingClientRect();
        return {
            paused: bar.classList.contains('is-download-paused'),
            pauseOpacity: parseFloat(getComputedStyle(pause).opacity),
            cancelOpacity: parseFloat(getComputedStyle(cancel).opacity),
            cancelWidth: cancelRect.width,
            cancelHeight: cancelRect.height,
            cancelColor: getComputedStyle(cancel).color,
            cancelGap: searchRect.top - cancelRect.bottom
        };
    })()`);
    assert.equal(pausedVisual.paused, true, JSON.stringify(pausedVisual));
    assert(pausedVisual.pauseOpacity > 0.9, JSON.stringify(pausedVisual));
    assert(pausedVisual.cancelOpacity > 0.9, JSON.stringify(pausedVisual));
    assert(Math.abs(pausedVisual.cancelWidth - 50) < 0.6,
        JSON.stringify(pausedVisual));
    assert(Math.abs(pausedVisual.cancelHeight - 50) < 0.6,
        JSON.stringify(pausedVisual));
    assert.equal(pausedVisual.cancelColor, 'rgb(238, 98, 88)',
        JSON.stringify(pausedVisual));
    assert(Math.abs(pausedVisual.cancelGap - 8) < 1.5,
        JSON.stringify(pausedVisual));
    if (screenshotMode) {
        await captureScreenshot('android-detail-download-paused.png');
    }

    // 其它底栏入口仍可正常切页，不能被下载状态误当成暂停/继续。
    const beforeTabWhilePaused = await cdp.evaluate(`({
        pause: window.__cloudCalls.filter((x) => x.action === 'pause').length,
        resume: window.__cloudCalls.filter((x) => x.action === 'resume').length
    })`);
    await click('#tabbar .pt-tab[data-key="feed"]');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-feed').classList.contains('hidden') && " +
            "!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'other bottom tab remains usable while paused');
    const tabWhilePaused = await cdp.evaluate(`({
        paused: document.getElementById('tabbar')
            .classList.contains('is-download-paused'),
        pause: window.__cloudCalls.filter((x) => x.action === 'pause').length,
        resume: window.__cloudCalls.filter((x) => x.action === 'resume').length
    })`);
    assert.equal(tabWhilePaused.paused, true, JSON.stringify(tabWhilePaused));
    assert.equal(tabWhilePaused.pause, beforeTabWhilePaused.pause,
        JSON.stringify(tabWhilePaused));
    assert.equal(tabWhilePaused.resume, beforeTabWhilePaused.resume,
        JSON.stringify(tabWhilePaused));

    const beforeResume = tabWhilePaused.resume;
    await cdp.evaluate("document.querySelector('#tabbar .pt-search').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'resume').length > " +
            beforeResume + " && !document.getElementById('tabbar')" +
            ".classList.contains('is-download-paused') && " +
            "getComputedStyle(document.querySelector('#tabbar " +
            ".pt-action-download')).animationName.includes(" +
            "'jm-nav-download-breathe')"),
        'search button resumes download');
    await click('#feed-inner .reel-card .btn.primary');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden')"),
        'detail restored during active download');

    // 暂停 -> 上分裂红色取消圆；点击后取消，原搜索位直接恢复而不再报错。
    await cdp.evaluate("document.querySelector('#tabbar .pt-search').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('tabbar')" +
            ".classList.contains('is-download-paused')"),
        'download paused again for cancel');
    const beforeCancel = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cancel').length");
    await cdp.evaluate(
        "document.querySelector('#tabbar .pt-download-cancel').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cancel').length > " +
            beforeCancel + " && document.getElementById('tabbar')" +
            ".classList.contains('is-download-cancelling')"),
        'red split button cancels download');
    await sleep(260);
    const cancellingVisual = await cdp.evaluate(`(() => {
        const bar = document.getElementById('tabbar');
        return {
            cancelling: bar.classList.contains('is-download-cancelling'),
            cancelOpacity: parseFloat(getComputedStyle(
                bar.querySelector('.pt-download-cancel')).opacity)
        };
    })()`);
    assert.equal(cancellingVisual.cancelling, true,
        JSON.stringify(cancellingVisual));
    assert(cancellingVisual.cancelOpacity < 0.25,
        JSON.stringify(cancellingVisual));
    if (screenshotMode) {
        await captureScreenshot('android-detail-download-cancelling.png');
    }
    await cdp.evaluate(
        "window.jmOnEvent(JSON.stringify({kind:'downloadDone',ok:0,fail:0,cancelled:true}))");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('tabbar')" +
            ".classList.contains('is-download-finishing') && " +
            "!document.getElementById('tabbar').hasAttribute('data-download-result') && " +
            "parseFloat(getComputedStyle(document.querySelector('#tabbar " +
            ".pt-action-search')).opacity) > 0.9"),
        'cancelled download returns directly to search');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('tabbar')" +
            ".classList.contains('is-download-finishing')"),
        'cancelled download progress fades out');

    // 重新发起一次下载，继续验收原有完成勾与失败叉。
    const beforeRestart = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'download').length");
    await cdp.evaluate(
        "document.getElementById('btn-detail-quick-download').click()");
    await waitFor(
        () => cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'download').length > " +
            beforeRestart + " && document.getElementById('tabbar')" +
            ".classList.contains('is-downloading')"),
        'download restarted after cancel');
    await cdp.evaluate(
        "window.jmOnEvent(JSON.stringify({kind:'downloadStarted',total:1}))");
    await cdp.evaluate(
        "window.jmOnEvent(JSON.stringify({kind:'downloadDone',ok:1,fail:0,cancelled:false}))");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('tabbar').getAttribute('data-download-result') === 'done' && " +
            "parseFloat(getComputedStyle(document.querySelector(" +
            "'#tabbar .pt-action-done')).opacity) > 0.9"),
        'bottom navigation download check');
    const finishState = await cdp.evaluate(`(() => {
        const bar = document.getElementById('tabbar');
        const progress = bar.querySelector('.pt-download-progress');
        return {
            finishing: bar.classList.contains('is-download-finishing'),
            transition: getComputedStyle(progress).transitionDuration,
            fill: getComputedStyle(bar).getPropertyValue('--download-fill').trim()
        };
    })()`);
    assert.equal(finishState.finishing, true, JSON.stringify(finishState));
    assert(finishState.transition.includes('1.05s'), JSON.stringify(finishState));
    assert.equal(finishState.fill, '100.00%');
    if (screenshotMode) {
        await captureScreenshot('android-detail-download-check.png');
    }
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('tabbar').hasAttribute('data-download-result') && " +
            "parseFloat(getComputedStyle(document.querySelector(" +
            "'#tabbar .pt-action-search')).opacity) > 0.9"),
        'download check returns to search');

    // 更多面板也走底部导航动画；失败时搜索钮显示叉并再渐变回来。
    await click('#btn-detail-more');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('is-open')"),
        'more sheet for download');
    await click('#btn-detail-download');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-more-sheet').classList.contains('hidden') && " +
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "document.getElementById('tabbar').classList.contains('is-downloading')"),
        'download animation from more panel');
    await cdp.evaluate(`
        window.jmOnEvent(JSON.stringify({kind:'downloadStarted',total:1}));
        window.jmOnEvent(JSON.stringify({
            kind:'downloadDone',ok:0,fail:1,cancelled:false
        }));
    `);
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('tabbar').getAttribute('data-download-result') === 'error' && " +
            "parseFloat(getComputedStyle(document.querySelector(" +
            "'#tabbar .pt-action-error')).opacity) > 0.9"),
        'bottom navigation download error cross');
    if (screenshotMode) {
        await captureScreenshot('android-detail-download-error.png');
    }
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('tabbar').hasAttribute('data-download-result') && " +
            "parseFloat(getComputedStyle(document.querySelector(" +
            "'#tabbar .pt-action-search')).opacity) > 0.9"),
        'download error cross returns to search');

    // 重新进入详情：心形必须从服务端 liked=true 初始化，不能沿用上次会话。
    await cdp.evaluate("window.__mock.liked = true;");
    await click('#tabbar .pt-tab[data-key="feed"]');
    await waitFor(
        () => cdp.evaluate("!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'feed card for liked=true reload');
    await click('#feed-inner .reel-card .btn.primary');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "!document.getElementById('btn-detail-more').disabled && " +
            "document.getElementById('btn-detail-cloud-like').classList.contains('is-liked')"),
        'liked state initialized from server detail');
    const serverLikedInit = await cdp.evaluate(`({
        pressed: document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed'),
        label: document.getElementById('btn-detail-cloud-like').getAttribute('aria-label'),
        title: document.getElementById('btn-detail-cloud-like').title,
        disabled: document.getElementById('btn-detail-cloud-like').disabled,
        mockLiked: window.__mock.liked
    })`);
    assert.equal(serverLikedInit.pressed, 'true');
    assert.equal(serverLikedInit.label, '取消点赞');
    assert.equal(serverLikedInit.title, '取消点赞');
    assert.equal(serverLikedInit.disabled, false);
    assert.equal(serverLikedInit.mockLiked, true);
    await cdp.evaluate("window.__mock.liked = false;");

    // 退出登录时有一个读取迟到：不得把旧用户的收藏渲染回个人页。
    await click('#tabbar .pt-tab[data-key="profile"]');
    await waitFor(
        () => cdp.evaluate("!!document.getElementById('btn-account-logout') && " +
            "!document.getElementById('btn-account-logout').classList.contains('hidden')"),
        'logout button');
    await cdp.evaluate(`
        window.__holdActions.cloudFavorites = true;
        var order = document.getElementById('cloud-fav-order');
        order.value = 'mp';
        order.dispatchEvent(new Event('change', { bubbles: true }));
    `);
    await waitFor(() => cdp.evaluate("window.__held.length === 1"), 'held favorites before logout');
    await click('#btn-account-logout');
    await waitFor(
        () => cdp.evaluate("document.getElementById('account-status').textContent === '未登录'"),
        'logged out');
    await cdp.evaluate('window.__holdActions = {}; window.__deliverHeld();');
    await sleep(150);
    const afterLogout = await cdp.evaluate(`({
        status: document.getElementById('account-status').textContent,
        items: document.querySelectorAll('#cloud-favorites-list .cloud-item').length,
        guestHint: !document.getElementById('profile-guest-hint').classList.contains('hidden'),
        xss: window.__xss
    })`);
    assert.equal(afterLogout.status, '未登录');
    assert.equal(afterLogout.items, 0);
    assert.equal(afterLogout.guestHint, true);
    assert.equal(afterLogout.xss, 0);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    });
    await cdp.evaluate(`document.querySelector('#page-profile .page-scroll').scrollTop = 0;`);
    await sleep(200);
    const guestPager = await cdp.evaluate(`({
        favoritesHidden: document.getElementById('btn-cloud-fav-prev')
            .closest('.cloud-pager').classList.contains('hidden'),
        pageHidden: document.getElementById('cloud-fav-page')
            .closest('.cloud-pager').classList.contains('hidden'),
        pageHeight: document.getElementById('cloud-fav-page')
            .getBoundingClientRect().height
    })`);
    assert.equal(guestPager.favoritesHidden, true);
    assert.equal(guestPager.pageHidden, true);
    assert.equal(guestPager.pageHeight, 0);
    await click('#profile-tabs [data-profile-tab="watch"]');
    assert.equal(await cdp.evaluate(
        "document.getElementById('btn-cloud-watch-prev').closest('.cloud-pager')" +
        ".classList.contains('hidden')"), true);
    await click('#profile-tabs [data-profile-tab="tracking"]');
    assert.equal(await cdp.evaluate(
        "document.getElementById('btn-cloud-tracking-prev').closest('.cloud-pager')" +
        ".classList.contains('hidden')"), true);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 412, height: 915, deviceScaleFactor: 1, mobile: true,
    });
    await sleep(80);

    // 未登录：点赞仍可点并按，进入个人页登录；评论面板内也能引导登录。
    await click('#tabbar .pt-tab[data-key="feed"]');
    await waitFor(
        () => cdp.evaluate("!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'feed card after logout');
    await click('#feed-inner .reel-card .btn.primary');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "!document.getElementById('btn-detail-comments').disabled && " +
            "!document.getElementById('btn-detail-more').disabled"),
        'detail after logout');
    const guestDetail = await cdp.evaluate(`({
        likeDisabled: document.getElementById('btn-detail-cloud-like').disabled,
        likeLabel: document.getElementById('btn-detail-cloud-like').getAttribute('aria-label'),
        likePressed: document.getElementById('btn-detail-cloud-like').getAttribute('aria-pressed'),
        favoriteDisabled: document.getElementById('btn-detail-favorite').disabled,
        commentDisabled: document.getElementById('btn-detail-comments').disabled,
        cloudFavoriteText: document.getElementById('detail-cloud-favorite-label').textContent,
        cloudFavoriteDisabled: document.getElementById('btn-detail-cloud-favorite').disabled,
        trackingDisabled: document.getElementById('btn-detail-tracking').disabled
    })`);
    assert.equal(guestDetail.likeDisabled, false);
    assert.equal(guestDetail.likeLabel, '点赞');
    assert.equal(guestDetail.likePressed, 'false');
    assert.equal(guestDetail.favoriteDisabled, false);
    assert.equal(guestDetail.commentDisabled, false);
    assert.equal(guestDetail.cloudFavoriteText, '登录后云收藏');
    assert.equal(guestDetail.cloudFavoriteDisabled, true);
    assert.equal(guestDetail.trackingDisabled, true);
    await click('#btn-detail-cloud-like');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-profile').classList.contains('hidden') && " +
            "!document.getElementById('account-well').classList.contains('hidden')"),
        'guest like guided to profile login');

    await click('#tabbar .pt-tab[data-key="feed"]');
    await waitFor(
        () => cdp.evaluate("!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'feed card for guest comments');
    await click('#feed-inner .reel-card .btn.primary');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "!document.getElementById('btn-detail-comments').disabled"),
        'detail for guest comments');
    await click('#btn-detail-comments');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open') && " +
            "document.getElementById('detail-comment-list').textContent.includes('我的')"),
        'guest comment sheet');
    const guestSheet = await cdp.evaluate(`({
        guestVisible: !document.getElementById('detail-comment-guest').classList.contains('hidden'),
        formHidden: document.getElementById('detail-comment-form').classList.contains('hidden'),
        text: document.getElementById('btn-detail-comment-login').textContent
    })`);
    assert.equal(guestSheet.guestVisible, true);
    assert.equal(guestSheet.formHidden, true);
    assert.equal(guestSheet.text, '登录后评论');
    await click('#btn-detail-comment-login');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-profile').classList.contains('hidden') && " +
            "!document.getElementById('account-well').classList.contains('hidden') && " +
            "document.getElementById('detail-comment-sheet').classList.contains('hidden')"),
        'guest comment login guided to profile');

    await click('#tabbar .pt-tab[data-key="feed"]');
    await waitFor(
        () => cdp.evaluate("!!document.querySelector('#feed-inner .reel-card .btn.primary')"),
        'feed card for guest card click');
    await click('#feed-inner .reel-card .btn.primary');
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-detail').classList.contains('hidden') && " +
            "!document.getElementById('btn-detail-comments').disabled"),
        'detail for guest card click');
    await click('#btn-detail-comments');
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('detail-comment-sheet').classList.contains('is-open') && " +
            "!!document.querySelector('#detail-comment-list .comment-item.can-reply')"),
        'guest card reply target');
    const guestCardState = await cdp.evaluate(`(() => {
        const card = document.querySelector('#detail-comment-list .comment-item.can-reply');
        return {
            role: card.getAttribute('role'),
            tab: card.tabIndex,
            label: card.getAttribute('aria-label'),
            textButtons: Array.from(document.querySelectorAll('#detail-comment-list button'))
                .filter((b) => ['回复', '登录后回复'].includes(b.textContent.trim())).length,
            deleteButtons: document.querySelectorAll('#detail-comment-list .comment-delete-btn').length
        };
    })()`);
    assert.equal(guestCardState.role, 'button', JSON.stringify(guestCardState));
    assert.equal(guestCardState.tab, 0, JSON.stringify(guestCardState));
    assert(guestCardState.label.startsWith('登录后回复 @'),
        JSON.stringify(guestCardState));
    assert.equal(guestCardState.textButtons, 0, JSON.stringify(guestCardState));
    assert.equal(guestCardState.deleteButtons, 0, JSON.stringify(guestCardState));
    const guestCommentAddsBefore = await cdp.evaluate(
        "window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').length");
    await cdp.evaluate(`document.querySelector(
        '#detail-comment-list .comment-item.can-reply .comment-body').click()`);
    await waitFor(
        () => cdp.evaluate(
            "!document.getElementById('page-profile').classList.contains('hidden') && " +
            "!document.getElementById('account-well').classList.contains('hidden') && " +
            "document.getElementById('detail-comment-sheet').classList.contains('hidden')"),
        'guest card click guided to profile login');
    assert.equal(
        await cdp.evaluate(
            "window.__cloudCalls.filter((x) => x.action === 'cloudCommentAdd').length"),
        guestCommentAddsBefore, 'guest card click must not send an empty cloud request');

    console.log('EDGE_CLOUD_PROFILE_SMOKE: PASS');
} finally {
    if (cdp) {
        try { await cdp.send('Browser.close'); } catch (_) {}
    }
    child.kill();
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
