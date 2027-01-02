import assert from 'node:assert/strict';

const port = Number(process.argv[2] || 9223);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function waitFor(fn, label, timeout = 90000) {
    const until = Date.now() + timeout;
    let last;
    while (Date.now() < until) {
        try {
            const value = await fn();
            if (value) return value;
        } catch (error) {
            last = error;
        }
        await sleep(180);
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
            throw new Error(result.exceptionDetails.text || 'evaluation failed');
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
    await waitFor(
        () => cdp.evaluate(
            "document.getElementById('env-status')?.textContent.includes('jmcomic')"),
        'Python and WebView initialization',
    );
    await cdp.evaluate(
        "document.querySelector('#tabbar .pt-tab[data-key=\"feed\"]').click()"
    );
    await waitFor(
        () => cdp.evaluate(
            "document.querySelectorAll('#feed-inner .reel-card').length >= 10"),
        'first real recommendation batch',
    );

    const initial = await cdp.evaluate(
        "document.querySelectorAll('#feed-inner .reel-card').length");
    let current = initial;
    for (let round = 0; round < 4; round += 1) {
        const before = await cdp.evaluate(`(() => {
            const cards = document.querySelectorAll('#feed-inner .reel-card');
            return {
                count: cards.length,
                first: cards[0]?.dataset.feedKey || '',
                last: cards[cards.length - 1]?.dataset.feedKey || ''
            };
        })()`);
        await cdp.evaluate(`(() => {
            const stage = document.getElementById('feed-stage');
            stage.scrollTo({ top: stage.scrollHeight, behavior: 'instant' });
            stage.dispatchEvent(new Event('scroll'));
        })()`);
        const after = await waitFor(
            () => cdp.evaluate(`(() => {
                const cards = document.querySelectorAll(
                    '#feed-inner .reel-card');
                const count = cards.length;
                const first = cards[0]?.dataset.feedKey || '';
                const last = cards[cards.length - 1]?.dataset.feedKey || '';
                return count > ${before.count} ||
                    first !== ${JSON.stringify(before.first)} ||
                    last !== ${JSON.stringify(before.last)}
                    ? { count, first, last }
                    : null;
            })()`),
            `recommendation batch ${round + 2}`,
        );
        current = after.count;
        assert(
            await cdp.evaluate(
                "!document.querySelector('#feed-inner .feed-end')"),
            'infinite feed must not show an end state',
        );
    }

    assert(
        current >= Math.min(80, initial + 40),
        JSON.stringify({ initial, current }),
    );
    console.log(
        `ANDROID_FEED_INFINITE_SMOKE: PASS (${initial} -> ${current} cards)`
    );
} finally {
    try { cdp.socket.close(); } catch (_) {}
}
