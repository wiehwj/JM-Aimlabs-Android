import assert from 'node:assert/strict';

const port = Number(process.argv[2] || 9223);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function waitFor(fn, label, timeout = 60000) {
    const until = Date.now() + timeout;
    let last;
    while (Date.now() < until) {
        try {
            const value = await fn();
            if (value) return value;
        } catch (error) {
            last = error;
        }
        await sleep(150);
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

const response = await fetch(`http://127.0.0.1:${port}/json`);
const targets = await response.json();
const target = targets.find((item) => item.title === 'JM-Aimlabs') || targets[0];
assert(target && target.webSocketDebuggerUrl, 'WebView DevTools target not found');
const cdp = new Cdp(target.webSocketDebuggerUrl);

try {
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    await waitFor(
        () => cdp.evaluate(`
            document.querySelectorAll('#tabbar .pt-tab').length === 5 &&
            document.getElementById('env-status').textContent.includes('jmcomic')
        `),
        'Python and WebView initialization',
        60000,
    );

    const initial = await cdp.evaluate(`({
        tabs: Array.from(document.querySelectorAll('#tabbar .pt-tab span')).map((x) => x.textContent),
        values: Array.from(document.querySelectorAll('#tabbar .pt-tab')).map((x) => x.dataset.key),
        env: document.getElementById('env-status').textContent,
        feedChoices: Array.from(document.querySelectorAll('#quick-0 option')).map((x) => x.value),
        bottomChoices: Array.from(document.querySelectorAll('#bottom-0 option')).map((x) => x.value)
    })`);
    assert.deepEqual(initial.values, ['home', 'download', 'library', 'feed', 'profile']);
    assert.deepEqual(initial.tabs, ['首页', '下载', '书架', '发现', '个人']);
    assert(initial.env.includes('jmcomic'));
    assert(initial.feedChoices.includes('feed'));
    assert(initial.feedChoices.includes('history'));
    assert(initial.bottomChoices.includes('history'));
    assert(!initial.bottomChoices.includes('feed'));

    await cdp.evaluate("document.querySelector('.pt-search-toggle').click()");
    await sleep(120);
    await cdp.evaluate(`
        var pill = document.getElementById('pill-search');
        pill.value = '';
        pill.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter', bubbles: true, cancelable: true
        }));
    `);
    await waitFor(
        () => cdp.evaluate(`
            !document.getElementById('page-search').classList.contains('hidden') &&
            !document.getElementById('search-discover').classList.contains('hidden')
        `),
        'home search entry opens discovery',
    );
    await sleep(200);
    const searchEntry = await cdp.evaluate(`({
        activeId: document.activeElement && document.activeElement.id,
        resultsHidden: document.getElementById('result-list').classList.contains('hidden'),
        footerHidden: document.getElementById('search-foot').classList.contains('hidden')
    })`);
    assert.equal(searchEntry.activeId, 'search-query');
    assert.equal(searchEntry.resultsHidden, true);
    assert.equal(searchEntry.footerHidden, true);

    await cdp.evaluate(`
        document.querySelector('#tabbar .pt-tab[data-key="home"]').click();
        document.querySelector('.pt-search-toggle').click();
    `);
    await sleep(120);
    await cdp.evaluate(`
        var pill = document.getElementById('pill-search');
        pill.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'Enter', bubbles: true, cancelable: true
        }));
    `);
    await sleep(150);
    assert.equal(
        await cdp.evaluate("document.getElementById('page-search').classList.contains('hidden')"),
        false,
    );
    assert.equal(
        await cdp.evaluate("document.getElementById('search-discover').classList.contains('hidden')"),
        false,
    );

    await cdp.evaluate(`
        const input = document.getElementById('search-query');
        input.value = '287058';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('btn-search').click();
    `);
    await waitFor(
        () => cdp.evaluate(`
            !document.getElementById('result-list').classList.contains('hidden') &&
            document.querySelectorAll('#result-list .list-item').length > 0
        `),
        'search request results',
        60000,
    );
    assert(
        await cdp.evaluate("document.getElementById('search-discover').classList.contains('hidden')"),
        'search results should replace discovery',
    );

    await cdp.evaluate("document.querySelector('#tabbar .pt-tab[data-key=\"feed\"]').click()");
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#feed-inner .reel-card').length >= 8"),
        'real feed batch',
        90000,
    );
    await sleep(250);
    const feed = await cdp.evaluate(`({
        cards: document.querySelectorAll('#feed-inner .reel-card').length,
        current: document.querySelectorAll('.reel-card.feed-current').length,
        stageHeight: document.getElementById('feed-stage').clientHeight,
        cardHeight: document.querySelector('#feed-inner .reel-card').getBoundingClientRect().height,
        hasOpen: !!document.querySelector('#feed-inner .reel-card .btn.primary'),
        hasLike: !!document.querySelector('#feed-inner .reel-card .feed-like'),
        hasDislike: !!document.querySelector('#feed-inner .reel-card .btn.ghost')
    })`);
    assert(feed.cards >= 8);
    assert(feed.current >= 1);
    assert(feed.stageHeight > 300);
    assert(feed.cardHeight >= feed.stageHeight - 1);
    assert(feed.hasOpen && feed.hasLike && feed.hasDislike);

    const firstId = await cdp.evaluate(
        "document.querySelector('.reel-card.feed-current')?.dataset.aid || ''");
    assert(firstId);
    await cdp.evaluate(`
        const stage = document.getElementById('feed-stage');
        stage.scrollTop = stage.clientHeight;
        stage.dispatchEvent(new Event('scroll'));
    `);
    await sleep(300);
    let secondId;
    try {
        secondId = await waitFor(
            () => cdp.evaluate(`
                (() => {
                    const active = document.querySelector('.reel-card.feed-current');
                    const id = active && active.dataset.aid;
                    return id && id !== ${JSON.stringify(firstId)} ? id : '';
                })()
            `),
            'feed scroll snap current card',
            10000,
        );
    } catch (error) {
        console.error(await cdp.evaluate(`(() => {
            const stage = document.getElementById('feed-stage');
            const cards = Array.from(document.querySelectorAll('#feed-inner .reel-card'));
            return {
                firstId: ${JSON.stringify(firstId)},
                clientHeight: stage.clientHeight,
                scrollHeight: stage.scrollHeight,
                scrollTop: stage.scrollTop,
                active: document.querySelector('.reel-card.feed-current')?.dataset.aid,
                heights: cards.slice(0, 3).map((card) => ({
                    id: card.dataset.aid,
                    top: card.offsetTop,
                    height: card.offsetHeight,
                    rectTop: card.getBoundingClientRect().top
                }))
            };
        })()`));
        throw error;
    }
    assert(secondId);
    const cardsBeforeDetail = await cdp.evaluate(
        "document.querySelectorAll('#feed-inner .reel-card').length");

    await cdp.evaluate(`
        document.querySelector('.reel-card.feed-current .btn.primary').click();
    `);
    await waitFor(
        () => cdp.evaluate("!document.getElementById('page-detail').classList.contains('hidden')"),
        'detail page opens',
    );
    await waitFor(
        () => cdp.evaluate(`
            document.getElementById('detail-title').textContent !== '正在加载本子信息…' &&
            !document.getElementById('btn-detail-favorite').disabled
        `),
        'detail data from Python bridge',
        60000,
    );
    await cdp.evaluate("document.getElementById('btn-detail-favorite').click()");
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('btn-detail-favorite').textContent === '已收藏'"),
        'favorite recorded',
        15000,
    );
    await cdp.evaluate("document.getElementById('btn-detail-back').click()");
    await sleep(150);
    const preserved = await cdp.evaluate(`({
        visible: !document.getElementById('page-feed').classList.contains('hidden'),
        cards: document.querySelectorAll('#feed-inner .reel-card').length,
        scrollTop: document.getElementById('feed-stage').scrollTop,
        activeId: document.querySelector('.reel-card.feed-current')?.dataset.aid || ''
    })`);
    assert.equal(preserved.visible, true);
    assert.equal(preserved.cards, cardsBeforeDetail);
    assert(preserved.scrollTop > 0);
    assert.equal(preserved.activeId, secondId);

    await cdp.evaluate("document.getElementById('btn-feed-history').click()");
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#history-list .history-item').length >= 1"),
        'history page from Python data',
        15000,
    );
    const history = await cdp.evaluate(`({
        visible: !document.getElementById('page-history').classList.contains('hidden'),
        firstId: document.querySelector('#history-list .history-item').dataset.aid,
        text: document.querySelector('#history-list .history-item').textContent
    })`);
    assert.equal(history.visible, true);
    assert.equal(history.firstId, secondId);
    assert(history.text.includes('JM' + secondId));

    await cdp.evaluate("document.getElementById('btn-history-clear').click()");
    const confirmText = await cdp.evaluate("document.getElementById('modal-text').textContent");
    assert(confirmText.includes('不会删除收藏'));
    assert(confirmText.includes('阅读进度'));
    assert(confirmText.includes('已下载文件'));
    await cdp.evaluate("document.getElementById('modal-ok').click()");
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#history-list .history-item').length === 0"),
        'history clear',
        10000,
    );

    await cdp.evaluate("document.querySelector('#tabbar .pt-tab[data-key=\"library\"]').click()");
    await cdp.evaluate("document.getElementById('btn-lib-favorites').click()");
    await waitFor(
        () => cdp.evaluate("document.querySelectorAll('#favorites-list .lib-item').length >= 1"),
        'favorite survives history clear',
        15000,
    );
    assert(
        await cdp.evaluate(
            "document.getElementById('favorites-list').textContent.includes('JM' + " +
            JSON.stringify(secondId) + ")"),
        'favorite remains after history clear',
    );

    await cdp.evaluate("document.querySelector('#tabbar .pt-tab[data-key=\"feed\"]').click()");
    await sleep(150);
    const beforeDislike = await cdp.evaluate(
        "document.querySelectorAll('#feed-inner .reel-card').length");
    await cdp.evaluate(`
        document.querySelector('.reel-card.feed-current .btn.ghost').click();
    `);
    await waitFor(
        () => cdp.evaluate(`
            document.querySelectorAll('#feed-inner .reel-card').length < ${beforeDislike}
        `),
        'not interested removes current card',
        10000,
    );
    const dislikeToast = await cdp.evaluate("document.getElementById('toast').textContent");
    assert(dislikeToast.includes('已减少此类推荐'));

    console.log('ANDROID_EMULATOR_SMOKE: PASS');
} finally {
    try { await cdp.send('Browser.close'); } catch (_) {}
    try { cdp.socket.close(); } catch (_) {}
}
