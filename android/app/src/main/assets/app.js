/* =====================================================================
   JM-Aimlabs · Android 前端逻辑
   - 与原生层通信：Android.call(jsonString)
   - 事件入口：window.jmOnEvent(jsonString)   ← Kotlin/Python 回推
   - 交互模型：列表行单击进详情；翻页固定在页面底部；日志独立页面
   ===================================================================== */
(function () {
    'use strict';

    var $ = function (id) { return document.getElementById(id); };

    // 搜索 / 排行榜状态
    var searchState = {
        page: 1, items: [], ids: [], pageCount: 0, loading: false, seq: 0,
        type: 'site', order: 'mr', time: 'a', category: '0',
        subCategory: '', year: '', month: '', active: false
    };
    var searchSeq = 0;
    var discoverState = { loaded: false, loading: false, hotSeq: 0, hotLoading: false };
    var rankingState = {
        kind: 'month', category: '0', page: 1, items: [], ids: [],
        pageCount: 0, loaded: false, loading: false, seq: 0
    };
    var coverCache = {};   // album_id -> ".covers/xxx.jpg"
    var downloadState = {
        total: 0, running: false, ready: false, doneMax: {},
        mode: 'single', resumed: false, remaining: 0, paused: false
    };
    var libraryState = {
        items: [], pendingDelete: null, pendingBatch: null,
        manage: false, checked: {}, openPending: false, openId: '',
        openSeq: 0, actionItem: null, sheetOpen: false,
        sheetReturnFocus: null, sheetTimer: 0, sheetOpenedAt: 0
    };
    var libraryFilterState = {
        query: '', status: 'all', format: 'all', sort: 'recent'
    };
    var storageState = {
        report: null, checked: {}, busy: false, loaded: false
    };
    var folderBrowserState = {
        open: false, relativePath: '', parentPath: '', path: '', entries: []
    };
    var downloadDirBusy = false;
    var migrationState = { busy: false };
    var favoritesState = { items: [] };
    var historyState = {
        items: [], loading: false, loaded: false, error: ''
    };
    var feedState = {
        items: [], loading: false, seq: 0, done: false, initialized: false,
        activeId: '', activeKey: '', observer: null, pendingReset: false,
        scrollTop: 0, keySeq: 0,
        interest: {}, suppressInterestToast: {}
    };
    var FEED_MAX_CARDS = 80;
    var feedHubState = {
        tab: 'feed',
        latest: {
            items: [], ids: [], page: 1, pageCount: 0,
            loading: false, loaded: false, seq: 0
        },
        week: {
            catalogLoaded: false, catalogLoading: false, catalogSeq: 0,
            categories: [], types: [],
            categoryId: '', weekType: 'manga',
            items: [], ids: [], page: 1, pageCount: 0,
            loading: false, loaded: false, seq: 0
        },
        serial: {
            date: '0', serType: 'all',
            items: [], ids: [], page: 1, pageCount: 0,
            loading: false, loaded: false, seq: 0
        }
    };
    var FEED_HUB_LABELS = {
        latest: '最新更新', week: '每周必看', serial: '每周连载'
    };
    // 搜索副分类：按主分类收敛；值与 jmcomic 上游接口保持一致。
    var SEARCH_SUBCATEGORY_OPTIONS = {
        '0': [],
        'doujin': [['CG', 'CG'], ['chinese', '汉化'], ['japanese', '日语'],
                   ['no_mosaic', '去码'], ['coloring', '上色']],
        'single': [['chinese', '汉化'], ['japanese', '日语'], ['youth', '青年漫'],
                   ['no_mosaic', '去码'], ['coloring', '上色']],
        'short': [['chinese', '汉化'], ['japanese', '日语'],
                  ['no_mosaic', '去码'], ['coloring', '上色']],
        'hanman': [['chinese', '汉化']],
        'meiman': [['18scan', '18Scan'], ['manhwa', 'Manhwa'],
                   ['comic', 'Comic'], ['other', '其他'],
                   ['irodori', 'Irodori'], ['fakku', 'Fakku']],
        'another': [['other', '其他漫画'], ['3d', '3D'], ['cosplay', 'Cosplay']],
        'another_cosplay': [],
        'doujin_cosplay': [],
        '3D': [],
        'english_site': []
    };
    var oracleState = {
        busy: false, items: [], resultCount: 0, resultsCollapsed: false,
        thinkEl: null, thinkTimer: null, thinkStart: 0,
        apiConfigured: false, apiKeyStored: false
    };
    var detailState = {
        id: '', fromTab: 'ranking', data: null, favorite: false, seq: 0,
        interest: '', favoriteBusy: false, favoritePendingId: '',
        cloud: { tracked: false, known: false, liked: false,
                 cloudFavoriteAdded: false, error: false,
                 replyTo: '', replyName: '' },
        comments: { page: 0, items: [], loading: false, requested: false,
                    reloadQueued: false, error: false },
        sheet: { commentOpen: false, moreOpen: false,
                 commentReturnFocus: null, moreReturnFocus: null }
    };
    var detailSeq = 0;
    var detailCoverDownload = {
        busy: false, albumId: '', timer: 0, cancelPress: null,
        longPressEnabled: true
    };
    var activeTab = 'home';
    var previousTab = null;   // 供收藏 / 日志页的「← 返回」使用
    var homeState = {
        loaded: false, loading: false, sections: [], replaceOnNext: false,
        date: '', seen: {}, loadingText: '正在加载每日推荐…', loadingTimer: 0,
        refreshAnchor: null, refreshHold: false, refreshSections: []
    };
    var galleryState = {
        images: [], index: 0,
        pages: [], totalPages: 0, pageErrors: {}, requestedPages: {},
        seq: 0,
        display: 'paged', firstLoaded: false,
        online: false, albumId: '', photoIndex: 0, photoCount: 0,
        scope: 'local', progress: null, progressApplied: false,
        pendingScrollRatio: null, saveTimer: null, scrollTimer: null,
        pendingJumpIndex: null, jumpTimer: null, pageErrorLogCount: 0,
        restoreUntil: 0, programmaticScrollAt: 0
    };
    var readerSettingsState = {
        open: false, returnFocus: null, openTimer: 0, inertState: []
    };
    var readerSettingsPersistTimer = 0;
    var onlineSeq = 0;
    var pickerState = { overlay: null };
    var modalConfirmAction = null;   // 通用确认弹窗的 OK 回调（如「不感兴趣」）
    var modalReturnFocus = null;
    var folderReturnFocus = null;
    var inertReturnState = [];
    var homeInterestState = {
        open: false, item: null, returnFocus: null, closeTimer: 0,
        openedAt: 0, step: 'main', tagsSeq: 0,
        tagsLoading: false, tagsError: '', origin: 'home'
    };
    // ------------------------------------------------------------------
    // 功能图标 / 可自定义导航
    // ------------------------------------------------------------------
    var ICONS = {
        home: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4V5zm16 0h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6V5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
        download: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4v10.2M7.8 9.8 12 14l4.2-4.2M4 20h16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        search: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.7"/><path d="m16 16 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        ranking: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 20h16M7 20v-9M12 20V4M17 20v-12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        library: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 4h4v16H4zM10 6h4v14h-4zM16 5l4 1-2.5 14-4-1z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        profile: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="3.2" stroke="currentColor" stroke-width="1.7"/><path d="M5.5 20c.6-3.5 3.1-5.3 6.5-5.3s5.9 1.8 6.5 5.3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
        settings: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h9.2M18.8 7H20M4 17h1.2M10.8 17H20" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="16" cy="7" r="2.4" stroke="currentColor" stroke-width="1.7"/><circle cx="8" cy="17" r="2.4" stroke="currentColor" stroke-width="1.7"/></svg>',
        log: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 11.5h6M9 15h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        favorites: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4V4z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        history: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.2" stroke="currentColor" stroke-width="1.7"/><path d="M12 7.5v5l3.2 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        feed: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 11.5a8 8 0 0 1-8 8H5l2.2-3A8 8 0 1 1 21 11.5z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        oracle: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="10.2" r="6.1" stroke="currentColor" stroke-width="1.7"/><path d="M5.5 17.4h13M8.2 20h7.6M9.2 16.3c.8.8 1.7 1.2 2.8 1.2s2-.4 2.8-1.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.3 9.9c1.8-2.9 4.7-4.4 7.5-5.1M12 6.8l.7 1.7 1.8.6-1.8.6-.7 1.7-.7-1.7-1.8-.6 1.8-.6.7-1.7Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        all: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" stroke="currentColor" stroke-width="1.7"/></svg>'
    };
    var FEATURES = {
        home: { label: '首页', icon: ICONS.home },
        download: { label: '下载', icon: ICONS.download },
        search: { label: '搜索', icon: ICONS.search },
        ranking: { label: '排行', icon: ICONS.ranking },
        library: { label: '书架', icon: ICONS.library },
        favorites: { label: '收藏', icon: ICONS.favorites },
        history: { label: '观看记录', icon: ICONS.history },
        feed: { label: '发现', icon: ICONS.feed },
        oracle: { label: '本子之神', icon: ICONS.oracle },
        profile: { label: '个人', icon: ICONS.profile },
        settings: { label: '设置', icon: ICONS.settings },
        log: { label: '日志', icon: ICONS.log },
        all: { label: '全部', icon: ICONS.all }
    };
    var ALL_PAGES = ['home', 'oracle', 'download', 'search', 'ranking',
                     'library', 'favorites', 'history', 'feed', 'log',
                     'profile', 'settings'];
    var BOTTOM_CHOICES = ['home', 'download', 'ranking', 'library',
                          'favorites', 'oracle', 'log', 'history'];
    var QUICK_CHOICES = ['home', 'download', 'search', 'ranking',
                         'library', 'favorites', 'history', 'feed',
                         'oracle', 'log', 'profile', 'settings'];
    var navConfig = {
        bottom: ['home', 'download', 'library', 'feed', 'profile'],
        quick: ['download', 'library', 'ranking', 'all'],
        readerMode: 'both',
        longScroll: true,
        readerLayout: 'single',
        readerRtl: false,
        readerBrightness: -1,
        readerOrientation: 'auto',
        readerVolumeKeys: true
    };

    function sanitizeNavList(list, choices, fixed, aliases) {
        var out = [];
        (list || []).forEach(function (x) {
            x = String(x);
            if (aliases && Object.prototype.hasOwnProperty.call(aliases, x)) {
                x = aliases[x];
            }
            if (choices.indexOf(x) >= 0 && out.indexOf(x) < 0) { out.push(x); }
        });
        out = out.slice(0, 3);
        var fixedList = Array.isArray(fixed) ? fixed : [fixed];
        fixedList.forEach(function (item) {
            if (out.indexOf(item) < 0) { out.push(item); }
        });
        return out;
    }

    function bottomNavItems() {
        return navConfig.bottom.map(function (key) {
            var feature = FEATURES[key] || { label: key, icon: '' };
            return { key: key, label: feature.label, icon: feature.icon };
        });
    }

    function renderBottomNav() {
        // 液态底栏由 app.js 末尾的独立 IIFE 接管；这里只负责在配置变化时
        // 把最新项目交给它重绘。首次启动时它先渲染，随后本函数再同步配置。
        if (window.JMPillNav) {
            window.JMPillNav.render(bottomNavItems(), activeTab);
        }
    }

    function updateBottomNavActive() {
        if (window.JMPillNav) {
            window.JMPillNav.setActive(activeTab);
        }
    }

    function homeQuickKeys() {
        var rest = (navConfig.quick || []).filter(function (key) {
            return key !== 'oracle';
        });
        ['download', 'library', 'ranking', 'all'].forEach(function (key) {
            if (rest.length < 4 && rest.indexOf(key) < 0) { rest.push(key); }
        });
        return ['oracle'].concat(rest.slice(0, 4));
    }

    function renderQuickIcons() {
        var dock = $('home-quick');
        if (!dock) { return; }
        dock.innerHTML = '';
        homeQuickKeys().forEach(function (key) {
            var feature = FEATURES[key] || { label: key, icon: '' };
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'quick-tile';
            btn.id = key === 'oracle' ? 'btn-home-oracle' : 'quick-tile-' + key;
            btn.dataset.key = key;
            btn.setAttribute('aria-label', feature.label);
            btn.title = feature.label;
            btn.innerHTML = feature.icon || '';
            btn.addEventListener('click', function () {
                playHomeIconTap(btn, false);
                if (key === 'all') {
                    openAllPrograms();
                } else if (key === 'oracle') {
                    switchTab('oracle');
                    var input = $('oracle-input');
                    if (input) { input.focus(); }
                } else {
                    switchTab(key);
                }
            });
            dock.appendChild(btn);
        });
    }

    function playHomeIconTap(button, spin) {
        if (!button) { return; }
        playDetailAnimation(button, 'is-home-icon-tapped',
            detailMotionDuration('--motion-state', 240));
        if (spin) {
            var icon = button.querySelector('svg');
            if (icon) {
                playDetailAnimation(icon, 'is-home-refresh-turn',
                    detailMotionDuration('--motion-dock', 520));
            }
        }
    }

    function syncNavSettings() {
        ['quick-0', 'quick-1', 'quick-2'].forEach(function (id, i) {
            var el = $(id);
            if (el) { el.value = navConfig.quick[i] || ''; }
        });
        ['bottom-0', 'bottom-1', 'bottom-2'].forEach(function (id, i) {
            var el = $(id);
            if (el) { el.value = navConfig.bottom[i] || ''; }
        });
        var rm = $('cfg-reader-mode');
        if (rm) { rm.value = navConfig.readerMode; }
        var ls = $('cfg-long-scroll');
        if (ls) { ls.checked = !!navConfig.longScroll; }
        syncReaderSettingsControls();
        refreshAllPickers();
    }

    function openAllPrograms() {
        closePicker();
        var overlay = document.createElement('div');
        overlay.className = 'picker-overlay';
        var sheet = document.createElement('div');
        sheet.className = 'picker-sheet';
        var head = document.createElement('div');
        head.className = 'picker-sheet-head';
        var title = document.createElement('div');
        title.className = 'picker-title';
        title.textContent = '全部功能';
        var close = document.createElement('button');
        close.type = 'button';
        close.className = 'picker-close';
        close.innerHTML = PICKER_CLOSE;
        close.addEventListener('click', closePicker);
        head.appendChild(title);
        head.appendChild(close);
        sheet.appendChild(head);
        ALL_PAGES.forEach(function (key) {
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'picker-row';
            row.style.justifyContent = 'flex-start';
            var ic = document.createElement('span');
            ic.className = 'quick-icon';
            ic.style.marginRight = '10px';
            ic.innerHTML = ICONS[key];
            var text = document.createElement('span');
            text.textContent = FEATURES[key].label;
            row.appendChild(ic);
            row.appendChild(text);
            row.addEventListener('click', function () {
                closePicker();
                switchTab(key);
            });
            sheet.appendChild(row);
        });
        overlay.appendChild(sheet);
        document.body.appendChild(overlay);
        pickerState.overlay = overlay;
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) { closePicker(); }
        });
    }

    var loadingTimer = null;
    var loadingStart = 0;
    var loadingBase = '';
    var loadingCancel = null;        // 当前加载操作的取消回调
    var loadingCancelTimer = null;   // 超过 10 秒才显示「取消」按钮
    var LOADING_CANCEL_DELAY = 10000;

    function showLoading(text, options) {
        var el = $('loading');
        if (!el) { return; }
        var newSession = el.classList.contains('hidden') || !loadingTimer;
        loadingBase = text || '正在加载…';
        var t = $('loading-text');
        if (t) { t.textContent = loadingBase; }
        el.classList.remove('hidden');
        if (newSession) {
            loadingCancel = (options && options.onCancel) || null;
            var cancelBtn = $('loading-cancel');
            if (cancelBtn) {
                cancelBtn.textContent =
                    (options && options.cancelLabel) || '取消';
                cancelBtn.classList.add('hidden');
            }
            if (loadingCancelTimer) { clearTimeout(loadingCancelTimer); }
            var cancelDelay = options && options.cancelDelay !== undefined
                ? Math.max(0, Number(options.cancelDelay) || 0)
                : LOADING_CANCEL_DELAY;
            loadingCancelTimer = setTimeout(function () {
                loadingCancelTimer = null;
                var box = $('loading');
                var btn = $('loading-cancel');
                if (box && !box.classList.contains('hidden') && btn) {
                    btn.classList.remove('hidden');
                }
            }, cancelDelay);
        }
        if (!loadingTimer) {
            loadingStart = Date.now();
            loadingTimer = setInterval(function () {
                var sec = Math.floor((Date.now() - loadingStart) / 1000);
                var tt = $('loading-text');
                if (tt) {
                    tt.textContent = loadingBase +
                        (sec >= 2 ? '（已用 ' + sec + ' 秒）' : '');
                }
            }, 1000);
        }
    }

    function hideLoading() {
        var el = $('loading');
        if (el) { el.classList.add('hidden'); }
        if (loadingTimer) { clearInterval(loadingTimer); loadingTimer = null; }
        if (loadingCancelTimer) {
            clearTimeout(loadingCancelTimer);
            loadingCancelTimer = null;
        }
        var cancelBtn = $('loading-cancel');
        if (cancelBtn) { cancelBtn.classList.add('hidden'); }
        loadingCancel = null;
        loadingBase = '';
    }

    // 加载超过 10 秒后出现的「取消」按钮：先收起遮罩，再执行各操作的取消回调
    (function wireLoadingCancel() {
        var btn = $('loading-cancel');
        if (!btn) { return; }
        btn.addEventListener('click', function () {
            var cb = loadingCancel;
            hideLoading();
            if (cb) {
                try { cb(); } catch (e) { log('取消操作失败：' + e, 'ERROR'); }
            } else {
                toast('已取消');
            }
        });
    })();

    function showGalleryLoading(text) {
        var el = $('gallery-loading');
        if (!el) { return; }
        var t = $('gallery-loading-text');
        if (t) { t.textContent = text || '正在加载图片…'; }
        el.classList.remove('hidden');
    }

    function hideGalleryLoading() {
        var el = $('gallery-loading');
        if (el) { el.classList.add('hidden'); }
    }

    function showGalleryRetry(show) {
        var btn = $('gallery-retry');
        if (btn) { btn.classList.toggle('hidden', !show); }
    }

    function onReadProgress(ev) {
        var total = Number(ev.total) || 0;
        var done = Number(ev.done) || 0;
        if (total > 0) {
            showLoading('正在下载章节… ' +
                Math.min(done, total) + ' / ' + total + ' 页');
        }
    }

    function onPdfProgress(ev) {
        if (!libraryState.openPending) { return; }
        if (libraryState.openId && ev && ev.id !== undefined &&
                String(ev.id) !== String(libraryState.openId)) {
            return;
        }
        if (ev && ev.seq !== undefined && Number(ev.seq) > 0 &&
                Number(ev.seq) !== Number(libraryState.openSeq)) {
            return;
        }
        var total = Number(ev.total) || 0;
        var page = Number(ev.page) || 0;
        if (total > 0) {
            showLoading('正在渲染 PDF… ' + page + ' / ' + total + ' 页');
        }
    }

    function fmtBytes(n) {
        n = Number(n) || 0;
        if (n >= 1048576) { return (n / 1048576).toFixed(1) + ' MB'; }
        if (n >= 1024) { return Math.round(n / 1024) + ' KB'; }
        return n + ' B';
    }

    function refreshCacheInfo() {
        callNative({ action: 'cacheInfo' });
    }

    function onCacheInfo(ev) {
        var el = $('cache-size');
        if (!el) { return; }
        el.textContent = '阅读缓存：' + fmtBytes(ev.bytes) +
            '（在线阅读 ' + fmtBytes(ev.onlineBytes) + '）';
    }

    function onCacheCleared(ev) {
        var btn = $('btn-clear-cache');
        if (btn) { btn.disabled = false; }
        var el = $('cache-size');
        if (el) { el.textContent = '已清除 ' + fmtBytes(ev.bytes) + ' 阅读缓存'; }
        toast('已清除 ' + fmtBytes(ev.bytes) + ' 阅读缓存');
        refreshCacheInfo();
    }

    function storageCandidateIds() {
        var report = storageState.report;
        return ((report && report.candidates) || []).map(function (item) {
            return String(item.id || '');
        }).filter(Boolean);
    }

    function storageSelectedIds() {
        return storageCandidateIds().filter(function (id) {
            return !!storageState.checked[id];
        });
    }

    function storageSelectedBytes() {
        var wanted = {};
        storageSelectedIds().forEach(function (id) { wanted[id] = true; });
        return ((storageState.report && storageState.report.candidates) || [])
            .reduce(function (total, item) {
                return total + (wanted[String(item.id || '')] ?
                    (Number(item.bytes) || 0) : 0);
            }, 0);
    }

    function refreshStorageSelectionUI() {
        var ids = storageCandidateIds();
        var selected = storageSelectedIds();
        var clean = $('btn-storage-clean');
        if (clean) {
            clean.disabled = storageState.busy || selected.length === 0;
            clean.textContent = selected.length ?
                ('清理选中（' + selected.length + ' 项 · ' +
                    fmtBytes(storageSelectedBytes()) + '）') :
                '清理选中';
        }
        var selectAll = $('btn-storage-select-all');
        if (selectAll) {
            selectAll.disabled = storageState.busy || ids.length === 0;
            selectAll.textContent = ids.length && selected.length === ids.length ?
                '取消全选' : '全选';
        }
        Array.prototype.forEach.call(
            document.querySelectorAll('#storage-candidates .storage-candidate'),
            function (row) {
                var id = row.dataset.candidateId || '';
                var on = !!storageState.checked[id];
                row.classList.toggle('checked', on);
                var input = row.querySelector('input[type="checkbox"]');
                if (input) { input.checked = on; }
            }
        );
    }

    function renderStorageReport(report) {
        storageState.report = report || null;
        storageState.loaded = true;
        var valid = {};
        storageCandidateIds().forEach(function (id) { valid[id] = true; });
        Object.keys(storageState.checked).forEach(function (id) {
            if (!valid[id]) { delete storageState.checked[id]; }
        });
        var box = $('storage-report');
        if (!box) { return; }
        if (!report) {
            box.classList.add('hidden');
            return;
        }
        box.classList.remove('hidden');
        var disk = $('storage-disk-summary');
        if (disk) {
            var parts = [
                '下载内容 ' + fmtBytes(report.downloadBytes),
                '封面与阅读缓存 ' + fmtBytes(report.cacheBytes),
                '合计 ' + fmtBytes(report.totalBytes)
            ];
            if (Number(report.deviceFreeBytes) > 0) {
                parts.push('设备剩余 ' + fmtBytes(report.deviceFreeBytes));
            }
            disk.textContent = parts.join(' · ');
        }
        var categories = $('storage-categories');
        if (categories) {
            categories.innerHTML = '';
            (report.categories || []).forEach(function (item) {
                if (!(Number(item.bytes) > 0 || Number(item.files) > 0)) {
                    return;
                }
                var card = document.createElement('div');
                card.className = 'storage-category';
                var label = document.createElement('span');
                label.textContent = item.label || item.key || '其他';
                var size = document.createElement('strong');
                size.textContent = fmtBytes(item.bytes);
                var count = document.createElement('small');
                count.textContent = (Number(item.files) || 0) + ' 个文件';
                card.appendChild(label);
                card.appendChild(size);
                card.appendChild(count);
                categories.appendChild(card);
            });
            if (!categories.children.length) {
                var empty = document.createElement('div');
                empty.className = 'storage-empty';
                empty.textContent = '当前下载目录没有可统计的文件。';
                categories.appendChild(empty);
            }
        }
        var summary = $('storage-candidate-summary');
        if (summary) {
            var count = Number(report.candidateCount) || 0;
            summary.textContent = count ?
                ('发现 ' + count + ' 项，预计可释放 ' +
                    fmtBytes(report.candidateBytes) +
                    (report.truncated ? '；列表仅显示前 240 项' : '')) :
                '没有发现精确重复文件或未被书架引用的孤立缓存';
        }
        var list = $('storage-candidates');
        if (list) {
            list.innerHTML = '';
            (report.candidates || []).forEach(function (item) {
                var id = String(item.id || '');
                var row = document.createElement('label');
                row.className = 'storage-candidate';
                row.dataset.candidateId = id;
                var input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = !!storageState.checked[id];
                input.addEventListener('change', function () {
                    if (this.checked) {
                        storageState.checked[id] = true;
                    } else {
                        delete storageState.checked[id];
                    }
                    refreshStorageSelectionUI();
                });
                var main = document.createElement('span');
                main.className = 'storage-candidate-main';
                var title = document.createElement('span');
                title.className = 'storage-candidate-title';
                title.textContent = item.title || '可清理项目';
                var detail = document.createElement('span');
                detail.className = 'storage-candidate-detail';
                detail.textContent = item.detail || '';
                main.appendChild(title);
                main.appendChild(detail);
                var size = document.createElement('span');
                size.className = 'storage-candidate-size';
                size.textContent = fmtBytes(item.bytes);
                row.appendChild(input);
                row.appendChild(main);
                row.appendChild(size);
                list.appendChild(row);
            });
            if (!list.children.length) {
                var none = document.createElement('div');
                none.className = 'storage-empty';
                none.textContent = '当前没有可清理的重复文件或孤立缓存。';
                list.appendChild(none);
            }
        }
        refreshStorageSelectionUI();
    }

    function requestStorageReport() {
        if (storageState.busy) { return; }
        storageState.busy = true;
        var button = $('btn-storage-report');
        if (button) {
            button.disabled = true;
            button.textContent = '正在分析存储…';
        }
        callNative({ action: 'storageReport' });
    }

    function setStorageBusy(busy) {
        storageState.busy = !!busy;
        var button = $('btn-storage-report');
        if (button) {
            button.disabled = !!busy;
            button.textContent = busy ? '正在分析存储…' : '重新分析存储与重复项';
        }
        refreshStorageSelectionUI();
    }

    function onStorageReport(ev) {
        setStorageBusy(false);
        renderStorageReport(ev);
    }

    function onStorageError(ev) {
        setStorageBusy(false);
        var summary = $('storage-candidate-summary');
        if (summary) {
            summary.textContent = (ev && ev.message) || '存储操作失败';
        }
        toast((ev && ev.message) || '存储操作失败');
    }

    function toggleAllStorageCandidates() {
        var ids = storageCandidateIds();
        if (!ids.length) { return; }
        var selected = storageSelectedIds();
        if (selected.length === ids.length) {
            storageState.checked = {};
        } else {
            ids.forEach(function (id) { storageState.checked[id] = true; });
        }
        refreshStorageSelectionUI();
    }

    function askStorageCleanup() {
        if (storageState.busy) { return; }
        var ids = storageSelectedIds();
        if (!ids.length) { toast('请先勾选要清理的项目'); return; }
        showConfirm(
            '确定清理选中的 ' + ids.length + ' 项吗？\n\n' +
            '预计释放 ' + fmtBytes(storageSelectedBytes()) + '。\n' +
            '重复文件会至少保留一份，仍被书架引用的文件不会被删除。',
            '确认清理',
            function () {
                setStorageBusy(true);
                callNative({ action: 'storageCleanup', ids: ids });
            },
            true
        );
    }

    function onStorageCleaned(ev) {
        setStorageBusy(false);
        storageState.checked = {};
        var message = (ev && ev.message) || '存储清理完成';
        toast(message);
        if (ev && ev.failures && ev.failures.length) {
            log(message + '：' + ev.failures.join('；'), 'WARN');
        }
        requestStorageReport();
    }

    function openSearchPage(query, autoSubmit) {
        var q = String(query == null ? '' : query).trim();
        var oldSeq = searchState.seq;
        searchState.seq = ++searchSeq;
        if (searchState.loading) {
            callNative({ action: 'cancelSearch', seq: oldSeq });
            finishSearchBusy();
        }
        // 首页搜索框只是入口：进入发现页，不提交查询。
        searchState.active = false;
        searchState.items = [];
        searchState.ids = [];
        searchState.page = 1;
        searchState.pageCount = 0;
        var sq = $('search-query');
        if (sq && q) { sq.value = q; }
        switchTab('search');
        showSearchDiscover(true);
        if (autoSubmit && q) {
            startSearch(1);
        } else if (sq) {
            setTimeout(function () {
                try { sq.focus(); } catch (e) {}
            }, 0);
        }
    }

    // 从首页 / 作者 / 标签跳转过来的一次性搜索：填好输入框与类型后直接搜。
    function runQuickSearch(type, query) {
        query = String(query || '').trim();
        if (!query) { toast(type === 'author' ? '作者名为空' : '关键词为空'); return; }
        var sq = $('search-query');
        if (sq) { sq.value = query; }
        setSearchType(type || 'site');
        switchTab('search');
        startSearch(1);
    }

    // ------------------------------------------------------------------
    // 观看记录
    // ------------------------------------------------------------------
    function padTwo(n) {
        return (Number(n) < 10 ? '0' : '') + Number(n);
    }

    function historyProgressText(progress) {
        if (!progress) { return ''; }
        if (progress.completed) { return '已读完'; }
        var total = Number(progress.total) || 0;
        var index = Number(progress.index) || 0;
        if (total > 0) {
            return '第 ' + Math.min(total, index + 1) + ' / ' + total + ' 页';
        }
        var ratio = Number(progress.ratio) || 0;
        return ratio > 0 ? Math.round(ratio * 100) + '%' : '';
    }

    function formatHistoryTime(ts) {
        var value = Number(ts) || 0;
        if (!value) { return '时间未知'; }
        if (value < 100000000000) { value *= 1000; }
        var d = new Date(value);
        if (isNaN(d.getTime())) { return '时间未知'; }
        var now = new Date();
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        var diff = Math.round((today.getTime() - day.getTime()) / 86400000);
        var hm = padTwo(d.getHours()) + ':' + padTwo(d.getMinutes());
        if (diff === 0) { return '今天 ' + hm; }
        if (diff === 1) { return '昨天 ' + hm; }
        return d.getFullYear() + '-' + padTwo(d.getMonth() + 1) + '-' +
            padTwo(d.getDate()) + ' ' + hm;
    }

    function refreshHistory() {
        if (historyState.loading) { return; }
        historyState.loading = true;
        historyState.error = '';
        var info = $('history-info');
        if (info) { info.textContent = '正在读取观看记录…'; }
        if (!historyState.loaded) {
            var box = $('history-list');
            if (box) {
                box.innerHTML =
                    '<div class="empty">正在读取观看记录…</div>';
            }
        }
        callNative({ action: 'history', limit: 100 });
    }

    function renderHistory() {
        var box = $('history-list');
        var info = $('history-info');
        if (!box) { return; }
        box.innerHTML = '';
        var items = historyState.items || [];
        if (info) {
            info.textContent = historyState.error ||
                ('共 ' + items.length + ' 条观看记录 · 最近观看在前');
        }
        var clearBtn = $('btn-history-clear');
        if (clearBtn) { clearBtn.disabled = !items.length; }
        if (historyState.error) {
            var failed = document.createElement('div');
            failed.className = 'empty';
            failed.textContent = '观看记录读取失败：' + historyState.error;
            var retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn small soft';
            retry.style.marginTop = '12px';
            retry.textContent = '重试';
            retry.addEventListener('click', function () {
                historyState.loaded = false;
                refreshHistory();
            });
            failed.appendChild(document.createElement('br'));
            failed.appendChild(retry);
            box.appendChild(failed);
            return;
        }
        if (!items.length) {
            box.innerHTML = '<div class="empty">' +
                '还没有观看记录。打开任意本子详情或开始阅读后，记录会自动保存在这里。' +
                '</div>';
            return;
        }
        items.forEach(function (it) {
            var aid = String(it.id || '');
            var row = document.createElement('div');
            row.className = 'list-item history-item';
            row.dataset.aid = aid;
            row.tabIndex = 0;
            row.setAttribute('role', 'button');
            row.setAttribute('aria-label', '打开 ' + (it.title || ('JM' + aid)));
            row.appendChild(makeCover(it));

            var main = document.createElement('div');
            main.className = 'history-main';
            var title = document.createElement('div');
            title.className = 'history-title';
            title.textContent = it.title || ('JM' + aid);
            var meta = document.createElement('div');
            meta.className = 'history-meta';
            var metaBits = ['JM' + aid];
            if (it.authors && it.authors.length) {
                metaBits.push(it.authors.slice(0, 2).join(' / '));
            }
            meta.textContent = metaBits.join(' · ');
            main.appendChild(title);
            main.appendChild(meta);
            if (it.tags && it.tags.length) {
                var tags = document.createElement('div');
                tags.className = 'history-tags';
                tags.textContent = it.tags.slice(0, 4).join(' / ');
                main.appendChild(tags);
            }
            var foot = document.createElement('div');
            foot.className = 'history-foot';
            var progressText = historyProgressText(it.progress);
            if (progressText) {
                var progress = document.createElement('span');
                progress.className = 'history-progress' +
                    (it.progress && it.progress.completed ? ' completed' : '');
                progress.textContent = progressText;
                foot.appendChild(progress);
            }
            var time = document.createElement('span');
            time.className = 'history-time';
            time.textContent = formatHistoryTime(it.viewedAt);
            foot.appendChild(time);
            main.appendChild(foot);
            row.appendChild(main);

            var del = document.createElement('button');
            del.type = 'button';
            del.className = 'btn small ghost history-delete';
            del.textContent = '删除';
            del.setAttribute('aria-label',
                '从观看记录删除 ' + (it.title || ('JM' + aid)));
            del.addEventListener('click', function (e) {
                e.stopPropagation();
                callNative({ action: 'historyRemove', id: aid });
            });
            row.appendChild(del);

            row.addEventListener('click', function () { openDetail(aid); });
            row.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openDetail(aid);
                }
            });
            box.appendChild(row);
        });
    }

    function onHistory(ev) {
        historyState.loading = false;
        historyState.loaded = true;
        historyState.error = (ev && ev.error) || '';
        historyState.items = (ev && ev.items) || [];
        renderHistory();
    }

    function onHistoryRemoved(ev) {
        var aid = String((ev && ev.id) || '');
        if (ev && ev.ok) {
            historyState.items = historyState.items.filter(function (it) {
                return String(it.id) !== aid;
            });
            renderHistory();
            toast('已删除这条观看记录');
        } else {
            toast('记录已经不存在');
        }
    }

    function onHistoryCleared(ev) {
        historyState.loading = false;
        historyState.loaded = true;
        historyState.items = [];
        renderHistory();
        toast('已清空 ' + (Number(ev && ev.count) || 0) + ' 条观看记录');
    }

    function askHistoryClear() {
        if (!historyState.items.length) { return; }
        openConfirm(
            '确定清空全部观看记录吗？\n\n' +
            '只清除观看记录，不会删除收藏、阅读进度、兴趣标记或已下载文件。',
            '清空记录',
            function () { callNative({ action: 'historyClear' }); }
        );
    }

    // ------------------------------------------------------------------
    // 发现推荐流
    // ------------------------------------------------------------------
    function feedProgressText(progress) {
        return historyProgressText(progress);
    }

    function setFeedMessage(title, copy, withRetry) {
        var inner = $('feed-inner');
        if (!inner) { return; }
        inner.innerHTML = '';
        var box = document.createElement('div');
        box.className = 'feed-state';
        var titleEl = document.createElement('div');
        titleEl.className = 'feed-state-title';
        titleEl.textContent = title;
        var copyEl = document.createElement('div');
        copyEl.className = 'feed-state-copy';
        copyEl.textContent = copy;
        box.appendChild(titleEl);
        box.appendChild(copyEl);
        if (withRetry) {
            var retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn primary';
            retry.textContent = '重试';
            retry.addEventListener('click', function () { loadFeed(true); });
            box.appendChild(retry);
        }
        inner.appendChild(box);
    }

    function disconnectFeedObserver() {
        if (feedState.observer) {
            try { feedState.observer.disconnect(); } catch (e) {}
            feedState.observer = null;
        }
    }

    function feedCoverRel(it) {
        return (it && it.coverUrl) || coverCache[String((it && it.id) || '')] || '';
    }

    function preloadFeedCovers(index) {
        var start = Math.max(0, Number(index) || 0);
        for (var i = start + 1; i <= start + 3 && i < feedState.items.length; i++) {
            var rel = feedCoverRel(feedState.items[i]);
            if (!rel) { continue; }
            try {
                var img = new Image();
                img.decoding = 'async';
                img.src = LIB_BASE + rel;
            } catch (e) {}
        }
    }

    function updateFeedInterestButtons(id, state) {
        var aid = String(id || '');
        Array.prototype.forEach.call(
            document.querySelectorAll('.feed-like[data-aid="' + aid + '"]'),
            function (btn) {
                btn.classList.toggle('liked', state === 'like');
                btn.setAttribute('aria-pressed', state === 'like' ? 'true' : 'false');
                btn.textContent = state === 'like' ? '已感兴趣' : '感兴趣';
            });
    }

    function activateFeedCard(id, key) {
        var aid = String(id || '');
        if (!aid) { return; }
        var feedKey = String(key || '');
        feedState.activeId = aid;
        feedState.activeKey = feedKey;
        Array.prototype.forEach.call(
            document.querySelectorAll('#feed-inner .reel-card'),
            function (card) {
                card.classList.toggle('feed-current',
                    String(card.dataset.aid) === aid &&
                    (!feedKey || String(card.dataset.feedKey) === feedKey));
            });
        var index = -1;
        for (var i = 0; i < feedState.items.length; i++) {
            if (feedKey) {
                if (String(feedState.items[i].feedKey) === feedKey) {
                    index = i;
                    break;
                }
            } else if (String(feedState.items[i].id) === aid) {
                index = i;
                break;
            }
        }
        if (index >= 0) {
            preloadFeedCovers(index);
            if (index >= feedState.items.length - 3 &&
                    !feedState.done && feedState.initialized) {
                loadFeed(false);
            }
        }
    }

    function scanFeedViewport() {
        var stage = $('feed-stage');
        if (!stage || $('page-feed').classList.contains('hidden') ||
                feedHubState.tab !== 'feed') { return; }
        feedState.scrollTop = stage.scrollTop;
        var cards = stage.querySelectorAll('.reel-card');
        if (!cards.length) { return; }
        var stageRect = stage.getBoundingClientRect();
        var center = stageRect.top + stageRect.height * 0.48;
        var best = null;
        var bestDistance = Infinity;
        Array.prototype.forEach.call(cards, function (card) {
            var rect = card.getBoundingClientRect();
            var distance = Math.abs((rect.top + rect.height / 2) - center);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = card;
            }
        });
        if (best) {
            activateFeedCard(best.dataset.aid, best.dataset.feedKey);
        }
    }

    function ensureFeedObserver() {
        if (feedState.observer) { return; }
        var stage = $('feed-stage');
        if (!stage || typeof window.IntersectionObserver !== 'function') {
            scanFeedViewport();
            return;
        }
        feedState.observer = new IntersectionObserver(function (entries) {
            var best = null;
            var bestRatio = 0;
            entries.forEach(function (entry) {
                var ratio = Number(entry.intersectionRatio) || 0;
                if (entry.isIntersecting && ratio > bestRatio) {
                    bestRatio = ratio;
                    best = entry.target;
                }
            });
            if (best && bestRatio >= 0.5) {
                activateFeedCard(
                    best.dataset.aid, best.dataset.feedKey);
            }
        }, { root: stage, threshold: [0.25, 0.5, 0.7, 0.9] });
        Array.prototype.forEach.call(
            stage.querySelectorAll('.reel-card'), function (card) {
                feedState.observer.observe(card);
            });
    }

    function makeReelCard(it) {
        var aid = String(it.id || '');
        var card = document.createElement('article');
        card.className = 'reel-card';
        card.dataset.aid = aid;

        var art = document.createElement('div');
        art.className = 'feed-art';
        var cover = document.createElement('div');
        cover.className = 'feed-cover';
        var ph = document.createElement('span');
        ph.textContent = 'JM';
        cover.appendChild(ph);
        var img = document.createElement('img');
        img.alt = (it.title || ('JM' + aid)) + ' 封面';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.dataset.coverAid = aid;
        img.onload = function () {
            img.classList.add('loaded');
            ph.style.display = 'none';
        };
        img.onerror = function () { img.classList.remove('loaded'); };
        var rel = feedCoverRel(it);
        if (rel) { img.src = LIB_BASE + rel; }
        cover.appendChild(img);
        art.appendChild(cover);
        card.appendChild(art);

        var copy = document.createElement('div');
        copy.className = 'feed-copy';
        var idEl = document.createElement('div');
        idEl.className = 'feed-id';
        idEl.textContent = 'JM' + aid;
        var title = document.createElement('h2');
        title.className = 'feed-title';
        title.textContent = it.title || ('JM' + aid);
        copy.appendChild(idEl);
        copy.appendChild(title);
        if (it.authors && it.authors.length) {
            var authors = document.createElement('div');
            authors.className = 'feed-authors';
            authors.textContent = '作者 ' + it.authors.slice(0, 3).join(' / ');
            copy.appendChild(authors);
        }
        var tags = (it.tags || []).slice(0, 4);
        if (tags.length) {
            var tagBox = document.createElement('div');
            tagBox.className = 'feed-tags';
            tags.forEach(function (tag) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'feed-tag';
                btn.textContent = tag;
                btn.setAttribute('aria-label', '搜索标签 ' + tag);
                btn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    runQuickSearch('tag', tag);
                });
                tagBox.appendChild(btn);
            });
            copy.appendChild(tagBox);
        }
        if (it.reason) {
            var reason = document.createElement('div');
            reason.className = 'feed-reason';
            reason.textContent = it.reason;
            copy.appendChild(reason);
        }
        var progressText = feedProgressText(it.progress);
        if (progressText) {
            var progress = document.createElement('span');
            progress.className = 'feed-progress';
            progress.textContent = progressText;
            copy.appendChild(progress);
        }

        var actions = document.createElement('div');
        actions.className = 'feed-actions';
        var open = document.createElement('button');
        open.type = 'button';
        open.className = 'btn primary grow';
        open.textContent = '查看本子';
        open.addEventListener('click', function (e) {
            e.stopPropagation();
            openDetail(aid);
        });
        var like = document.createElement('button');
        like.type = 'button';
        like.className = 'btn soft feed-like';
        like.dataset.aid = aid;
        var liked = feedState.interest[aid] === 'like';
        like.classList.toggle('liked', liked);
        like.setAttribute('aria-pressed', liked ? 'true' : 'false');
        like.textContent = liked ? '已感兴趣' : '感兴趣';
        like.addEventListener('click', function (e) {
            e.stopPropagation();
            var next = feedState.interest[aid] === 'like' ? '' : 'like';
            feedState.interest[aid] = next;
            updateFeedInterestButtons(aid, next);
            setInterest(it, next);
        });
        var dislike = document.createElement('button');
        dislike.type = 'button';
        dislike.className = 'btn ghost';
        dislike.textContent = '不感兴趣';
        dislike.setAttribute('aria-label', '不感兴趣并看下一本');
        dislike.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            openHomeInterestSheet(it, dislike, 'dislike', 'feed');
        });
        actions.appendChild(open);
        actions.appendChild(like);
        actions.appendChild(dislike);
        copy.appendChild(actions);
        card.appendChild(copy);

        card.addEventListener('touchstart', function (e) {
            card._touchStartY = e.touches && e.touches[0] ?
                e.touches[0].clientY : 0;
            card._dragged = false;
        }, { passive: true });
        card.addEventListener('touchmove', function (e) {
            if (!e.touches || !e.touches[0]) { return; }
            if (Math.abs(e.touches[0].clientY - (card._touchStartY || 0)) > 10) {
                card._dragged = true;
            }
        }, { passive: true });
        card.addEventListener('click', function (e) {
            if (card._dragged) {
                card._dragged = false;
                return;
            }
            if (e.target && e.target.closest &&
                    e.target.closest('button')) { return; }
            openDetail(aid);
        });
        return card;
    }

    function appendFeedEnd() {
        var inner = $('feed-inner');
        if (!inner || inner.querySelector('.feed-end')) { return; }
        var end = document.createElement('div');
        end.className = 'feed-end';
        var title = document.createElement('div');
        title.className = 'feed-end-title';
        title.textContent = feedState.items.length ? '这一批看完啦' : '暂时没有更多推荐';
        var copy = document.createElement('div');
        copy.className = 'feed-end-copy';
        copy.textContent = feedState.items.length
            ? '推荐会继续参考你的收藏、兴趣与观看记录。'
            : '可以稍后换一批，或先看几本喜欢的内容让推荐更准确。';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn primary';
        btn.textContent = '换一批';
        btn.addEventListener('click', function () { loadFeed(true); });
        end.appendChild(title);
        end.appendChild(copy);
        end.appendChild(btn);
        inner.appendChild(end);
    }

    function trimFeedCards() {
        var inner = $('feed-inner');
        if (!inner) { return; }
        var stage = $('feed-stage');
        var removedHeight = 0;
        while (feedState.items.length > FEED_MAX_CARDS) {
            var old = feedState.items.shift();
            var cards = inner.querySelectorAll('.reel-card');
            var remove = null;
            if (old && old.feedKey) {
                remove = inner.querySelector(
                    '.reel-card[data-feed-key="' + old.feedKey + '"]');
            }
            if (!remove && cards.length) { remove = cards[0]; }
            if (remove) {
                if (feedState.observer) {
                    try { feedState.observer.unobserve(remove); } catch (e) {}
                }
                removedHeight += remove.getBoundingClientRect().height;
                remove.remove();
            }
        }
        if (stage && removedHeight && stage.scrollTop > 0) {
            // 删除顶部旧卡片时同步回退滚动坐标，避免用户在看第 80 张时
            // 突然被带到新追加的第 90 张。
            stage.scrollTo({
                top: Math.max(0, stage.scrollTop - removedHeight),
                behavior: 'instant'
            });
        }
    }

    function appendFeedItems(items, allowReplay) {
        var inner = $('feed-inner');
        if (!inner) { return; }
        var have = {};
        if (!allowReplay) {
            feedState.items.forEach(function (it) {
                have[String(it.id)] = true;
            });
        }
        var inBatch = {};
        var added = 0;
        (items || []).forEach(function (it) {
            var aid = String((it && it.id) || '');
            if (!aid || have[aid] || inBatch[aid]) { return; }
            have[aid] = true;
            inBatch[aid] = true;
            var item = {};
            Object.keys(it).forEach(function (key) { item[key] = it[key]; });
            item.id = aid;
            feedState.keySeq += 1;
            item.feedKey = String(feedState.keySeq);
            feedState.items.push(item);
            if (item.coverUrl) { coverCache[aid] = item.coverUrl; }
            var card = makeReelCard(item);
            card.dataset.feedKey = item.feedKey;
            inner.appendChild(card);
            if (feedState.observer) { feedState.observer.observe(card); }
            added += 1;
        });
        trimFeedCards();
        if (added && !feedState.observer) {
            ensureFeedObserver();
        }
    }

    function dismissFeedCard(id) {
        var aid = String(id || '');
        var card = null;
        Array.prototype.forEach.call(
            document.querySelectorAll('#feed-inner .reel-card'), function (el) {
                if (String(el.dataset.aid) === aid) { card = el; }
            });
        var stage = $('feed-stage');
        if (card) {
            if (stage && card.offsetTop < stage.scrollTop) {
                stage.scrollTop = Math.max(
                    0, stage.scrollTop - card.offsetHeight);
            }
            Array.prototype.forEach.call(
                document.querySelectorAll('#feed-inner .reel-card'),
                function (el) {
                    if (String(el.dataset.aid) !== aid) { return; }
                    if (feedState.observer) {
                        try { feedState.observer.unobserve(el); } catch (e) {}
                    }
                    el.remove();
                }
            );
        }
        feedState.items = feedState.items.filter(function (it) {
            return String(it.id) !== aid;
        });
        if (feedState.activeId === aid) {
            feedState.activeId = '';
            feedState.activeKey = '';
        }
        setTimeout(function () {
            if (activeTab !== 'feed') { return; }
            var cards = document.querySelectorAll('#feed-inner .reel-card');
            if (!cards.length) {
                if (!feedState.done && feedState.initialized) {
                    loadFeed(false);
                } else if (feedState.done) {
                    appendFeedEnd();
                }
                return;
            }
            scanFeedViewport();
        }, 20);
    }

    function showFeedHintOnce() {
        var key = 'jm_aimlabs_feed_hint_seen_v1';
        try {
            if (window.localStorage && localStorage.getItem(key)) { return; }
            if (window.localStorage) { localStorage.setItem(key, '1'); }
        } catch (e) {}
        var hint = $('feed-hint');
        if (!hint) { return; }
        hint.classList.remove('hidden');
        setTimeout(function () { hint.classList.add('hidden'); }, 4500);
    }

    function loadFeed(reset) {
        if (!downloadState.ready) {
            if (reset || !feedState.items.length) {
                setFeedMessage(
                    '正在等待本地服务',
                    '初始化完成后会自动加载；不会影响底部的其他页面。',
                    false
                );
            }
            return;
        }
        if (!reset && (feedState.loading || feedState.done ||
                !feedState.initialized)) {
            return;
        }
        var stage = $('feed-stage');
        if (reset) {
            disconnectFeedObserver();
            feedState.items = [];
            feedState.done = false;
            feedState.activeId = '';
            feedState.activeKey = '';
            feedState.pendingReset = true;
            feedState.scrollTop = 0;
            if (stage) { stage.scrollTop = 0; }
            setFeedMessage(
                '正在准备发现内容…',
                '正在根据这台设备上的收藏、兴趣与观看记录挑选下一批。',
                false
            );
        }
        feedState.loading = true;
        feedState.seq += 1;
        callNative({
            action: 'feed', reset: !!reset, seq: feedState.seq
        });
    }

    function onFeed(ev) {
        if (!ev || Number(ev.seq) !== Number(feedState.seq)) { return; }
        feedState.loading = false;
        feedState.initialized = true;
        feedState.pendingReset = false;
        var inner = $('feed-inner');
        if (inner) {
            var stateBox = inner.querySelector('.feed-state');
            if (stateBox) { stateBox.remove(); }
        }
        appendFeedItems(ev.items || [], !!ev.recycled);
        if (ev.done) {
            feedState.done = true;
            appendFeedEnd();
        }
        if (feedState.items.length) {
            showFeedHintOnce();
            setTimeout(function () {
                if (activeTab === 'feed' && feedHubState.tab === 'feed') {
                    scanFeedViewport();
                }
            }, 30);
        } else if (ev.done && !$('feed-inner').querySelector('.feed-end')) {
            appendFeedEnd();
        }
    }

    function onFeedError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedState.seq)) { return; }
        feedState.loading = false;
        var message = (ev && ev.message) || '推荐加载失败，请检查网络后重试';
        if (!feedState.items.length) {
            setFeedMessage('发现暂时打不开', message, true);
        } else {
            toast(message);
        }
    }


    // 书架图片由 Kotlin 的 shouldInterceptRequest 从下载目录直接读取
    var LIB_BASE = 'https://jmcomic.local/';

    var CHEVRON =
        '<svg class="chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.6" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg>';

    // ------------------------------------------------------------------
    // 与原生层通信
    // ------------------------------------------------------------------
    function callNative(obj) {
        var payload = JSON.stringify(obj);
        if (window.Android && typeof window.Android.call === 'function') {
            window.Android.call(payload);
        } else {
            log('未检测到 Android 原生桥（用浏览器打开时属正常现象）', 'WARN');
        }
    }
    window.JMDownloadCommand = {
        pause: function () { callNative({ action: 'pause' }); },
        resume: function () { callNative({ action: 'resume' }); },
        cancel: function () { callNative({ action: 'cancel' }); }
    };

    // ------------------------------------------------------------------
    // UI 小工具
    // ------------------------------------------------------------------
    function log(message, level) {
        level = (level || 'INFO').toUpperCase();
        var el = $('log');
        if (!el) { return; }
        var t = new Date();
        var pad = function (n) { return (n < 10 ? '0' : '') + n; };
        var ts = pad(t.getHours()) + ':' + pad(t.getMinutes()) + ':' + pad(t.getSeconds());
        var line = document.createElement('div');
        line.className = 'log-' + level.toLowerCase();
        line.textContent = '[' + ts + '] [' + level + '] ' + message;
        el.appendChild(line);
        el.scrollTop = el.scrollHeight;
        while (el.childNodes.length > 400) { el.removeChild(el.firstChild); }
    }

    var toastTimer = null;
    function toast(msg) {
        var el = $('toast');
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
    }

    function setStatus(text, kind) {
        var el = $('status');
        if (!el) { return; }
        el.textContent = text;
        el.className = 'status-pill ' + (kind || 'info');
    }

    function appVersionText() {
        try {
            if (window.Android && typeof window.Android.appVersion === 'function') {
                return String(window.Android.appVersion() || '');
            }
        } catch (e) { }
        return '';
    }

    function showBanner(text) {
        var el = $('banner');
        if (!el) { return; }
        if (text) { el.textContent = text; el.classList.add('show'); }
        else { el.classList.remove('show'); }
    }

    // ------------------------------------------------------------------
    // 主题化下拉：替代 Android 原生 select 的灰色单选框弹窗
    // ------------------------------------------------------------------
    var PICKER_CHEVRON =
        '<svg class="picker-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.6" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var PICKER_CLOSE =
        '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" ' +
        'stroke-linecap="round"/></svg>';

    function closePicker() {
        if (pickerState.overlay) {
            try { pickerState.overlay.remove(); } catch (e) { }
            pickerState.overlay = null;
        }
    }

    function refreshAllPickers() {
        Array.prototype.forEach.call(document.querySelectorAll('select'), function (sel) {
            if (typeof sel._pickerRefresh === 'function') {
                try { sel._pickerRefresh(); } catch (e) { }
            }
        });
    }

    function pickerTitleFor(sel) {
        if (sel.id === 'ranking-category') { return '选择分类'; }
        var field = sel.closest ? sel.closest('.field') : null;
        var label = field ? field.querySelector('label') : null;
        return label ? label.textContent.trim() : '请选择';
    }

    function openPicker(sel, trigger, refresh) {
        closePicker();
        var overlay = document.createElement('div');
        overlay.className = 'picker-overlay';
        var sheet = document.createElement('div');
        sheet.className = 'picker-sheet';
        sheet.setAttribute('role', 'listbox');

        var head = document.createElement('div');
        head.className = 'picker-sheet-head';
        var title = document.createElement('div');
        title.className = 'picker-title';
        title.textContent = pickerTitleFor(sel);
        var close = document.createElement('button');
        close.type = 'button';
        close.className = 'picker-close';
        close.setAttribute('aria-label', '关闭');
        close.innerHTML = PICKER_CLOSE;
        close.addEventListener('click', closePicker);
        head.appendChild(title);
        head.appendChild(close);
        sheet.appendChild(head);

        Array.prototype.forEach.call(sel.options, function (opt) {
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'picker-row' + (opt.selected ? ' selected' : '');
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
            var text = document.createElement('span');
            text.textContent = opt.textContent;
            row.appendChild(text);
            if (opt.selected) {
                var dot = document.createElement('span');
                dot.className = 'picker-dot';
                row.appendChild(dot);
            }
            row.addEventListener('click', function () {
                sel.value = opt.value;
                try {
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                } catch (e) {
                    var ev = document.createEvent('Event');
                    ev.initEvent('change', true, true);
                    sel.dispatchEvent(ev);
                }
                refresh();
                closePicker();
            });
            sheet.appendChild(row);
        });

        overlay.appendChild(sheet);
        document.body.appendChild(overlay);
        pickerState.overlay = overlay;
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay) { closePicker(); }
        });
        trigger.setAttribute('aria-expanded', 'true');
    }

    function setupThemedSelect(sel, extraClass) {
        if (!sel || sel.dataset.themedPicker === '1') { return; }
        sel.dataset.themedPicker = '1';
        sel.classList.add('native-select-hidden');
        var trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'picker-trigger' + (extraClass ? ' ' + extraClass : '');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        var label = document.createElement('span');
        label.className = 'picker-label';
        var chev = document.createElement('span');
        chev.innerHTML = PICKER_CHEVRON;
        trigger.appendChild(label);
        trigger.appendChild(chev);
        sel.parentNode.insertBefore(trigger, sel.nextSibling);
        function refresh() {
            var opt = sel.options[sel.selectedIndex];
            label.textContent = opt ? opt.textContent : '';
            trigger.setAttribute('aria-label',
                pickerTitleFor(sel) + '：' + (opt ? opt.textContent : ''));
            trigger.disabled = !!sel.disabled;
        }
        sel._pickerRefresh = refresh;
        refresh();
        trigger.addEventListener('click', function () { openPicker(sel, trigger, refresh); });
    }

    function setupAllPickers() {
        Array.prototype.forEach.call(document.querySelectorAll('select'), function (sel) {
            var extra = sel.id === 'ranking-category' ? 'seg-trigger' : '';
            setupThemedSelect(sel, extra);
        });
    }

    // ------------------------------------------------------------------
    // 首页推荐
    // ------------------------------------------------------------------
    var HOME_LOADING_DELAY = 180;

    function cancelHomeLoadingTimer() {
        if (homeState.loadingTimer) {
            clearTimeout(homeState.loadingTimer);
            homeState.loadingTimer = 0;
        }
    }

    function removeHomeLoading() {
        cancelHomeLoadingTimer();
        var nodes = document.querySelectorAll('#home-body .home-loading');
        Array.prototype.forEach.call(nodes, function (el) {
            if (el.parentNode) { el.parentNode.removeChild(el); }
        });
    }

    function removeHomeFailure() {
        var body = $('home-body');
        if (!body) { return; }
        Array.prototype.forEach.call(
            body.querySelectorAll('.home-failure'),
            function (el) { el.remove(); }
        );
    }

    // 首页始终只有一个内容区占位：榜单先到时放在最前，for_you 到达后
    // 移到它后面；personal（每日推荐）到达后立即移除，绝不恢复页头状态。
    function updateHomeLoading() {
        var body = $('home-body');
        if (!body) { return; }
        if (!homeState.loading || homeState.seen.personal) {
            removeHomeLoading();
            return;
        }
        var el = $('home-loading');
        if (!el) {
            removeHomeLoading();
            el = document.createElement('div');
            el.id = 'home-loading';
            el.className = 'home-loading';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            body.appendChild(el);
        }
        if (el.textContent !== homeState.loadingText) {
            el.textContent = homeState.loadingText;
        }
        removeHomeFailure();
        var forYou = body.querySelector(
            '.home-section[data-home-key="for_you"]');
        if (forYou && forYou.parentNode === body) {
            if (forYou.nextElementSibling !== el) {
                forYou.insertAdjacentElement('afterend', el);
            }
            return;
        }
        var first = body.querySelector('.home-section');
        if (first) {
            if (first.parentNode === body && el.nextElementSibling !== first) {
                body.insertBefore(el, first);
            }
        } else if (el.parentNode !== body || body.lastElementChild !== el) {
            body.appendChild(el);
        }
    }

    function scheduleHomeLoading() {
        cancelHomeLoadingTimer();
        homeState.loadingTimer = setTimeout(function () {
            homeState.loadingTimer = 0;
            if (homeState.loading) { updateHomeLoading(); }
        }, HOME_LOADING_DELAY);
    }

    function showHomeFailure() {
        homeState.loading = false;
        homeState.refreshHold = false;
        homeState.refreshSections = [];
        removeHomeLoading();
        var body = $('home-body');
        if (!body) { return; }
        removeHomeFailure();
        var el = document.createElement('div');
        el.className = 'home-failure';
        el.setAttribute('role', 'alert');
        el.textContent = '首页加载失败，点右上角刷新重试';
        var first = body.querySelector('.home-section');
        if (first) { body.insertBefore(el, first); }
        else { body.appendChild(el); }
        releaseHomeRefreshAnchorIfIdle();
    }

    function todayKey() {
        var d = new Date();
        var pad = function (n) { return (n < 10 ? '0' : '') + n; };
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' +
            pad(d.getDate());
    }

    function captureHomeRefreshAnchor() {
        var body = $('home-body');
        var page = $('page-home');
        var scroll = page && page.querySelector('.page-scroll');
        if (!body || !scroll || activeTab !== 'home' || scroll.scrollTop <= 0) {
            return;
        }
        homeState.refreshAnchor = {
            scrollEl: scroll,
            scrollTop: scroll.scrollTop
        };
        var oldHeight = body.offsetHeight;
        if (oldHeight > 0) { body.style.minHeight = oldHeight + 'px'; }
    }

    function releaseHomeRefreshAnchorIfIdle() {
        var anchor = homeState.refreshAnchor;
        if (!anchor || homeState.loading) { return; }
        homeState.refreshAnchor = null;
        var body = $('home-body');
        if (body) { body.style.removeProperty('min-height'); }
        var scroll = anchor.scrollEl;
        if (!scroll || scroll !== document.querySelector(
                '#page-home .page-scroll')) { return; }
        var maxTop = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
        scroll.scrollTop = Math.min(anchor.scrollTop, maxTop);
    }

    function loadHome(force) {
        var body = $('home-body');
        if (!downloadState.ready) {
            if (body) {
                body.innerHTML = '<div class="empty">等待 jmcomic 初始化…</div>';
            }
            return;
        }
        if (homeState.loading) { return; }
        cancelHomeLoadingTimer();
        homeState.loading = true;
        homeState.replaceOnNext = false;
        homeState.refreshHold = false;
        homeState.refreshSections = [];
        homeState.loadingText = force
            ? '正在刷新每日推荐…' : '正在加载每日推荐…';
        var homeScroll = force
            ? document.querySelector('#page-home .page-scroll') : null;
        var keepContent = !!(force && activeTab === 'home' && homeScroll &&
            homeScroll.scrollTop > 0 && body &&
            body.querySelector('.home-section'));
        if (force || !homeState.loaded) {
            if (force) { captureHomeRefreshAnchor(); }
            homeState.loaded = false;
            if (keepContent) {
                // Mid-scroll refresh buffers streaming sections and swaps the
                // visible feed only when homeDone supplies the complete set.
                homeState.refreshHold = true;
            } else {
                homeState.seen = {};
                homeState.sections = [];
            }
            if (body && !keepContent) {
                var keepLoading = force ? null : $('home-loading');
                if (keepLoading) {
                    Array.prototype.slice.call(body.children).forEach(
                        function (child) {
                            if (child !== keepLoading) { child.remove(); }
                        }
                    );
                } else {
                    body.innerHTML = '';
                }
            }
        }
        removeHomeFailure();
        if (keepContent) {
            // The refresh circle's rotation is the feedback; do not replace
            // the mid-scroll feed with a top loading row.
        } else if (force || $('home-loading')) {
            updateHomeLoading();
        } else {
            // 完整缓存通常在同一次活跃请求里立即返回：先等一小段，
            // 缓存命中时就不会先闪一帧加载提示。
            scheduleHomeLoading();
        }
        callNative(force ? { action: 'home', refresh: true }
                         : { action: 'home' });
    }

    function setInterest(item, state, feedback) {
        var id = item && (item.id || item.album_id);
        if (!id) { return; }
        var request = {
            action: 'interest', id: String(id), state: state,
            title: item.title || '',
            tags: item.tags || [],
            authors: item.authors || []
        };
        if (feedback) {
            request.reasons = Array.isArray(feedback.reasons)
                ? feedback.reasons.slice(0, 6) : [];
            request.avoidTags = Array.isArray(feedback.avoidTags)
                ? feedback.avoidTags.slice(0, 12) : [];
        }
        callNative(request);
    }

    function updateHomeInterestSheet() {
        var item = homeInterestState.item || {};
        var id = String(item.id || '');
        var title = $('home-interest-work-title');
        var meta = $('home-interest-work-id');
        var cover = $('home-interest-cover');
        if (title) { title.textContent = item.title || ('JM' + id); }
        if (meta) { meta.textContent = 'JM' + id; }
        if (cover) {
            var rel = item.coverUrl || coverCache[id] || '';
            cover.classList.remove('loaded');
            cover.onload = function () { cover.classList.add('loaded'); };
            cover.onerror = function () {
                cover.classList.remove('loaded');
                cover.removeAttribute('src');
            };
            if (rel) { cover.src = LIB_BASE + rel; }
            else { cover.removeAttribute('src'); }
        }
        var current = id === String(detailState.id)
            ? (detailState.interest || '') : (feedState.interest[id] || '');
        var like = $('btn-home-interest-like');
        var dislike = $('btn-home-interest-dislike');
        if (like) {
            like.setAttribute('aria-pressed',
                current === 'like' ? 'true' : 'false');
            like.setAttribute('aria-label', current === 'like'
                ? '已感兴趣，再按一次可取消'
                : '感兴趣，之后会多推荐类似内容');
        }
        if (dislike) {
            dislike.setAttribute('aria-pressed',
                current === 'dislike' ? 'true' : 'false');
        }
    }

    function clearHomeInterestPicks(container) {
        if (!container) { return; }
        Array.prototype.forEach.call(
            container.querySelectorAll('.home-interest-pick'),
            function (button) {
                button.setAttribute('aria-pressed', 'false');
            });
    }

    function renderHomeInterestTags() {
        var container = $('home-interest-tags');
        if (!container) { return; }
        var confirm = $('btn-home-interest-dislike-confirm');
        container.innerHTML = '';
        if (confirm) { confirm.disabled = !!homeInterestState.tagsLoading; }
        if (homeInterestState.tagsLoading) {
            var loading = document.createElement('p');
            loading.className = 'home-interest-picks-empty';
            loading.textContent = '正在读取作品标签…';
            container.appendChild(loading);
            return;
        }
        if (homeInterestState.tagsError) {
            var failed = document.createElement('div');
            failed.className =
                'home-interest-picks-empty home-interest-tags-status';
            var failureText = document.createElement('span');
            failureText.textContent = '标签读取失败，仍可直接确认不感兴趣。';
            var retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn small soft';
            retry.textContent = '重试';
            retry.addEventListener('click', requestHomeInterestTags);
            failed.appendChild(failureText);
            failed.appendChild(retry);
            container.appendChild(failed);
            return;
        }
        var item = homeInterestState.item || {};
        var tags = [];
        var seen = {};
        (item.tags || []).forEach(function (raw) {
            var tag = String(raw || '').trim();
            var key = tag.toLowerCase();
            if (!tag || seen[key]) { return; }
            seen[key] = true;
            tags.push(tag);
        });
        tags = tags.slice(0, 12);
        if (!tags.length) {
            var empty = document.createElement('p');
            empty.className = 'home-interest-picks-empty';
            empty.textContent = '这本没有可选择的标签，仍可直接确认不感兴趣。';
            container.appendChild(empty);
            return;
        }
        tags.forEach(function (tag) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'home-interest-pick';
            button.dataset.tag = tag;
            button.setAttribute('aria-pressed', 'false');
            button.textContent = tag;
            container.appendChild(button);
        });
    }

    function requestHomeInterestTags() {
        var item = homeInterestState.item;
        if (!homeInterestState.open || !item || !item.id) { return; }
        homeInterestState.tagsSeq += 1;
        var seq = homeInterestState.tagsSeq;
        homeInterestState.tagsLoading = true;
        homeInterestState.tagsError = '';
        if (homeInterestState.step === 'dislike') {
            renderHomeInterestTags();
        }
        callNative({
            action: 'interestTags',
            id: String(item.id),
            seq: seq
        });
    }

    function onInterestTags(ev) {
        if (!homeInterestState.open || !homeInterestState.item) { return; }
        var seq = Number(ev && ev.seq);
        if (seq && seq !== homeInterestState.tagsSeq) { return; }
        var id = String((ev && ev.id) || '');
        if (id !== String(homeInterestState.item.id)) { return; }
        homeInterestState.tagsLoading = false;
        if (ev && ev.error) {
            homeInterestState.tagsError = String(ev.error);
        } else {
            homeInterestState.tagsError = '';
            homeInterestState.item.tags = Array.isArray(ev && ev.tags)
                ? ev.tags.map(function (tag) {
                    return String(tag || '').trim();
                }).filter(function (tag) { return !!tag; }) : [];
        }
        if (homeInterestState.step === 'dislike') {
            renderHomeInterestTags();
        }
    }

    function showHomeInterestStep(step) {
        var feedback = step === 'dislike';
        homeInterestState.step = feedback ? 'dislike' : 'main';
        var title = $('home-interest-sheet-title');
        var mainStep = $('home-interest-main-step');
        var feedbackStep = $('home-interest-dislike-step');
        if (title) {
            title.textContent = feedback
                ? '为什么不感兴趣？' : '调整推荐偏好';
        }
        if (mainStep) { mainStep.classList.toggle('hidden', feedback); }
        if (feedbackStep) {
            feedbackStep.classList.toggle('hidden', !feedback);
        }
        if (feedback) {
            clearHomeInterestPicks($('home-interest-reasons'));
            renderHomeInterestTags();
            var first = $('home-interest-reasons') &&
                $('home-interest-reasons').querySelector('.home-interest-pick');
            if (first) {
                try { first.focus({ preventScroll: true }); }
                catch (e) { try { first.focus(); } catch (e2) {} }
            }
        } else {
            var dislike = $('btn-home-interest-dislike');
            if (dislike) {
                try { dislike.focus({ preventScroll: true }); }
                catch (e) { try { dislike.focus(); } catch (e2) {} }
            }
        }
    }

    function openHomeInterestSheet(item, trigger, initialStep, origin) {
        var id = item && (item.id || item.album_id);
        if (!id) { return; }
        if (homeInterestState.open &&
                String(homeInterestState.item && homeInterestState.item.id) ===
                String(id)) {
            return;
        }
        if (homeInterestState.open) { closeHomeInterestSheet(false, true); }
        var overlay = $('home-interest-sheet');
        if (!overlay) { return; }
        homeInterestState.open = true;
        homeInterestState.openedAt = Date.now();
        homeInterestState.item = {
            id: String(id),
            title: item.title || ('JM' + id),
            tags: Array.isArray(item.tags) ? item.tags.slice() : [],
            authors: Array.isArray(item.authors) ? item.authors.slice() : [],
            coverUrl: item.coverUrl || coverCache[String(id)] || ''
        };
        homeInterestState.returnFocus = trigger || null;
        homeInterestState.origin = origin || (
            trigger && trigger.closest &&
                trigger.closest('#feed-inner') ? 'feed'
                : (trigger && trigger.closest &&
                    trigger.closest('#detail-more-sheet') ? 'detail' : 'home')
        );
        homeInterestState.tagsLoading = false;
        homeInterestState.tagsError = '';
        updateHomeInterestSheet();
        showHomeInterestStep(initialStep === 'dislike' ? 'dislike' : 'main');
        if (!homeInterestState.item.tags.length) {
            requestHomeInterestTags();
        }
        overlay.classList.remove('hidden');
        overlay.setAttribute('aria-hidden', 'false');
        syncDetailSheetViewport();
        void overlay.offsetWidth;
        overlay.classList.add('is-open');
        setDetailScreenInert(true);
        focusDetailSheetClose('btn-home-interest-close');
    }

    function closeHomeInterestSheet(restoreFocus, immediate) {
        if (!homeInterestState.open) { return false; }
        homeInterestState.open = false;
        homeInterestState.tagsSeq += 1;
        homeInterestState.tagsLoading = false;
        homeInterestState.tagsError = '';
        var overlay = $('home-interest-sheet');
        var focusTarget = homeInterestState.returnFocus;
        homeInterestState.returnFocus = null;
        if (overlay) { overlay.classList.remove('is-open'); }
        if (homeInterestState.closeTimer) {
            clearTimeout(homeInterestState.closeTimer);
            homeInterestState.closeTimer = 0;
        }
        var finish = function () {
            homeInterestState.closeTimer = 0;
            if (homeInterestState.open) { return; }
            if (overlay) {
                overlay.classList.add('hidden');
                overlay.setAttribute('aria-hidden', 'true');
            }
            homeInterestState.item = null;
            homeInterestState.openedAt = 0;
            homeInterestState.step = 'main';
            if (!detailState.sheet.commentOpen &&
                    !detailState.sheet.moreOpen) {
                setDetailScreenInert(false);
            }
            if (restoreFocus && focusTarget &&
                    document.documentElement.contains(focusTarget) &&
                    focusTarget.focus) {
                try { focusTarget.focus({ preventScroll: true }); }
                catch (e) { try { focusTarget.focus(); } catch (e2) {} }
            }
        };
        if (immediate || detailMotionReduced()) {
            finish();
            return true;
        }
        homeInterestState.closeTimer = setTimeout(function () {
            finish();
        }, detailMotionDuration('--motion-sheet-out', 220) + 20);
        return true;
    }

    function chooseHomeInterest(nextState) {
        var item = homeInterestState.item;
        if (!item) { return; }
        if (nextState === 'dislike') {
            showHomeInterestStep('dislike');
            return;
        }
        var id = String(item.id || '');
        var current = feedState.interest[id] || '';
        var next = current === nextState ? '' : nextState;
        closeHomeInterestSheet(next === 'like', false);
        setInterest(item, next);
    }

    function confirmHomeDislike() {
        var item = homeInterestState.item;
        if (!item) { return; }
        var origin = homeInterestState.origin;
        var reasons = [];
        Array.prototype.forEach.call(
            document.querySelectorAll(
                '#home-interest-reasons .home-interest-pick[aria-pressed="true"]'),
            function (button) { reasons.push(button.textContent.trim()); });
        var avoidTags = [];
        Array.prototype.forEach.call(
            document.querySelectorAll(
                '#home-interest-tags .home-interest-pick[aria-pressed="true"]'),
            function (button) { avoidTags.push(button.dataset.tag || ''); });
        closeHomeInterestSheet(false, false);
        setInterest(item, 'dislike', {
            reasons: reasons,
            avoidTags: avoidTags.filter(function (tag) { return !!tag; })
        });
        if (origin === 'feed') { dismissFeedCard(item.id); }
    }

    function makeHomeCover(it) {
        var cover = document.createElement('div');
        cover.className = 'home-cover';
        var ph = document.createElement('span');
        ph.textContent = 'JM';
        cover.appendChild(ph);
        var img = document.createElement('img');
        img.alt = '';
        img.draggable = false;
        img.loading = 'lazy';
        img.dataset.coverAid = String(it.id || '');
        img.onload = function () {
            img.classList.add('loaded');
            ph.style.display = 'none';
        };
        img.onerror = function () {
            img.classList.remove('loaded');
            ph.style.display = '';
        };
        var rel = it.coverUrl || coverCache[String(it.id || '')];
        if (rel) { img.src = LIB_BASE + rel; }
        cover.appendChild(img);
        return cover;
    }

    function bindHomeCardPress(card, it) {
        var pressTimer = 0;
        var visualTimer = 0;
        var startX = 0;
        var startY = 0;
        var lastLongPressAt = 0;
        var clearPress = function () {
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; }
            if (visualTimer) { clearTimeout(visualTimer); visualTimer = 0; }
            card.classList.remove('is-long-pressing');
        };
        var trigger = function () {
            pressTimer = 0;
            if (visualTimer) { clearTimeout(visualTimer); visualTimer = 0; }
            card.classList.remove('is-long-pressing');
            if (!card.isConnected || homeInterestState.open) { return; }
            lastLongPressAt = Date.now();
            openHomeInterestSheet(it, card);
        };
        card.addEventListener('pointerdown', function (ev) {
            if (ev.button !== 0 || homeInterestState.open) { return; }
            clearPress();
            startX = ev.clientX;
            startY = ev.clientY;
            visualTimer = setTimeout(function () {
                visualTimer = 0;
                card.classList.add('is-long-pressing');
            }, 120);
            pressTimer = setTimeout(trigger, 480);
        });
        card.addEventListener('pointermove', function (ev) {
            if (!pressTimer) { return; }
            if (Math.abs(ev.clientX - startX) > 12 ||
                    Math.abs(ev.clientY - startY) > 12) {
                clearPress();
            }
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
            card.addEventListener(name, clearPress);
        });
        card.addEventListener('contextmenu', function (ev) {
            ev.preventDefault();
            clearPress();
            if (homeInterestState.open) { return; }
            lastLongPressAt = Date.now();
            openHomeInterestSheet(it, card);
        });
        card.addEventListener('click', function (ev) {
            if (homeInterestState.open ||
                    Date.now() - lastLongPressAt < 700) {
                ev.preventDefault();
                return;
            }
            openDetail(it.id);
        });
        card.addEventListener('keydown', function (ev) {
            if (ev.key === 'ContextMenu' ||
                    (ev.shiftKey && ev.key === 'F10')) {
                ev.preventDefault();
                openHomeInterestSheet(it, card);
                return;
            }
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                openDetail(it.id);
            }
        });
    }

    function makeHomeCard(it) {
        // 首页所有推荐卡统一为整卡进入详情，长按或右键调整推荐偏好。
        var card = document.createElement('div');
        card.className = 'home-card';
        card.dataset.aid = String(it.id || '');
        card.setAttribute('role', 'button');
        card.setAttribute('aria-haspopup', 'dialog');
        card.setAttribute('aria-controls', 'home-interest-sheet');
        card.tabIndex = 0;
        var label = it.title || ('JM' + it.id);
        card.setAttribute('aria-label',
            label + '，长按可调整推荐偏好');
        var id = String(it.id || '');
        if (feedState.interest[id] === 'like') {
            card.classList.add('is-liked');
        }
        var cover = makeHomeCover(it);
        var title = document.createElement('div');
        title.className = 'home-card-title';
        title.textContent = label;
        var meta = document.createElement('div');
        meta.className = 'home-card-meta';
        meta.textContent = 'JM' + it.id;
        card.appendChild(cover);
        card.appendChild(title);
        card.appendChild(meta);
        bindHomeCardPress(card, it);
        return card;
    }

    function makeHomeSection(sec) {
        var feed = !!sec.feed;
        var items = (sec.items || []).slice(0, feed ? 9 : 3);
        if (!items.length) { return null; }
        var wrap = document.createElement('section');
        wrap.className = 'home-section' + (feed ? ' home-feed' : '');
        wrap.dataset.homeKey = sec.key || '';
        var head = document.createElement('div');
        head.className = 'home-head';
        var h = document.createElement('h2');
        h.className = 'home-title';
        h.textContent = sec.key === 'for_you'
            ? '为您推荐' : (sec.title || '');
        head.appendChild(h);
        if (sec.kind) {
            var all = document.createElement('button');
            all.type = 'button';
            all.className = 'btn small ghost';
            all.textContent = '查看全部';
            all.addEventListener('click', function () {
                homeViewAll(sec.kind, sec.category);
            });
            head.appendChild(all);
        }
        wrap.appendChild(head);

        var row = document.createElement('div');
        row.className = 'home-row home-grid';
        items.forEach(function (it) {
            row.appendChild(makeHomeCard(it));
        });
        wrap.appendChild(row);
        return wrap;
    }

    function renderHomeSections(sections, append) {
        var body = $('home-body');
        if (!body) { return 0; }
        if (!append) {
            body.innerHTML = '';
            homeState.sections = [];
            homeState.seen = {};
        }
        var shown = 0;
        var base = append ? body.querySelectorAll('.home-section').length : 0;
        (sections || []).forEach(function (sec, idx) {
            if (sec && sec.key) { homeState.seen[sec.key] = true; }
            var el = makeHomeSection(sec);
            if (el) {
                el.dataset.order = String(base + idx);
                body.appendChild(el);
                homeState.sections.push(sec);
                shown++;
            }
        });
        if (!append && !shown) {
            body.innerHTML = '<div class="empty">暂无推荐内容，点右上角刷新重试</div>';
        }
        return shown;
    }

    function onHome(ev) {
        if (homeState.refreshHold) {
            homeState.refreshHold = false;
            homeState.refreshSections = [];
        }
        cancelHomeLoadingTimer();
        homeState.loaded = true;
        if (ev.date) { homeState.date = ev.date; }
        renderHomeSections(ev.sections || [], false);
        homeState.replaceOnNext = !!ev.stale;
        if (ev.cached && !ev.stale) {
            homeState.loading = false;
            removeHomeLoading();
        } else if (ev.cached && ev.stale) {
            // 有可读的旧缓存时先连续展示内容；第一块新数据开始替换时
            // 再出现刷新占位，不额外制造一次加载闪烁。
            homeState.loading = true;
            removeHomeLoading();
        } else if (ev.partial) {
            homeState.loading = true;
            updateHomeLoading();
        } else {
            homeState.loading = false;
            removeHomeLoading();
        }
        releaseHomeRefreshAnchorIfIdle();
    }

    function insertHomeSection(sec, order) {
        var body = $('home-body');
        if (!body) { return; }
        if (homeState.refreshHold) {
            homeState.refreshSections.push({ order: order, sec: sec });
            return;
        }
        if (homeState.replaceOnNext) {
            body.innerHTML = '';
            homeState.sections = [];
            homeState.seen = {};
            homeState.replaceOnNext = false;
        }
        var empty = body.querySelector('.empty');
        if (empty) { empty.remove(); }
        var failure = body.querySelector('.home-failure');
        if (failure) { failure.remove(); }
        var el = makeHomeSection(sec);
        if (sec && sec.key) { homeState.seen[sec.key] = true; }
        if (el) {
            el.dataset.order = String(order);
            var before = null;
            Array.prototype.forEach.call(body.children, function (child) {
                if (!child.classList ||
                    !child.classList.contains('home-section')) {
                    return;
                }
                var o = Number(child.dataset.order);
                if (!isFinite(o)) { o = 100; }
                if (before === null && o > order) { before = child; }
            });
            if (before) { body.insertBefore(el, before); }
            else { body.appendChild(el); }
            homeState.sections.push(sec);
        }
        homeState.loaded = true;
        homeState.loading = true;
        updateHomeLoading();
    }

    function onHomeSection(ev) {
        if (!ev || !ev.section) { return; }
        var order = Number(ev.order);
        insertHomeSection(ev.section, isFinite(order) ? order : 100);
    }

    function onHomeDone(ev) {
        homeState.loading = false;
        homeState.loaded = true;
        homeState.replaceOnNext = false;
        if (ev && ev.date) { homeState.date = ev.date; }
        removeHomeLoading();
        if (homeState.refreshHold) {
            homeState.refreshHold = false;
            var pending = homeState.refreshSections || [];
            homeState.refreshSections = [];
            if (pending.length) {
                pending.sort(function (a, b) { return a.order - b.order; });
                renderHomeSections(pending.map(function (item) {
                    return item.sec;
                }), false);
            }
        }
        var body = $('home-body');
        if (body && !body.querySelector('.home-section') &&
                !body.querySelector('.home-failure')) {
            body.innerHTML = '<div class="empty">暂无推荐内容，点右上角刷新重试</div>';
        }
        releaseHomeRefreshAnchorIfIdle();
    }

    function onHomeMore(ev) {
        renderHomeSections(ev.sections || [], true);
        homeState.loading = false;
        removeHomeLoading();
        releaseHomeRefreshAnchorIfIdle();
    }

    function homeViewAll(kind, category) {
        rankingState.kind = kind || 'month';
        rankingState.category = String(category || '0');
        rankingState.loaded = false;
        Array.prototype.forEach.call(
            document.querySelectorAll('#ranking-kinds .seg-btn'),
            function (b) {
                b.classList.toggle('active', b.dataset.kind === rankingState.kind);
            }
        );
        var sel = $('ranking-category');
        if (sel) {
            sel.value = rankingState.category;
            refreshAllPickers();
        }
        // 先发起请求再切页：switchTab 看到 loading=true 就不会重复加载。
        loadRanking(1);
        switchTab('ranking');
    }

    // ------------------------------------------------------------------
    // 启动密码设置
    // ------------------------------------------------------------------
    function refreshAppLockState() {
        var cb = $('cfg-applock');
        if (!cb) { return; }
        var btn = $('btn-applock-change');
        if (!(window.Android &&
              typeof window.Android.isAppLockEnabled === 'function')) {
            cb.checked = false;
            cb.disabled = true;
            if (btn) { btn.classList.add('hidden'); }
            return;
        }
        var enabled = false;
        try { enabled = !!window.Android.isAppLockEnabled(); } catch (e) { }
        cb.checked = enabled;
        cb.disabled = false;
        if (btn) { btn.classList.toggle('hidden', !enabled); }
    }

    function onAppLock(ev) {
        var enabled = !!ev.enabled;
        var cb = $('cfg-applock');
        var btn = $('btn-applock-change');
        if (cb) { cb.checked = enabled; cb.disabled = false; }
        if (btn) { btn.classList.toggle('hidden', !enabled); }
        toast(enabled ? '启动密码已开启' : '启动密码已关闭');
    }

    // ------------------------------------------------------------------
    // 账号登录
    // ------------------------------------------------------------------
    var authState = {
        busy: false, pendingAction: '', loaded: false, status: null,
        loggedIn: false, userId: '', username: '', epoch: 0
    };
    var cloudState = {
        inflight: {}, want: {}, tab: 'favorites', loginOpen: false,
        message: '',
        profile: { data: null, loaded: false, error: '' },
        daily: { data: null, loaded: false, error: '' },
        favorites: { items: [], folders: [], page: 1, pageCount: 0,
                     total: 0, folderId: '0', orderBy: 'mr', loaded: false,
                     error: '', editFolderId: '', editFolderName: '' },
        watch: { items: [], page: 1, pageCount: 0, total: 0,
                 loaded: false, error: '' },
        tracking: { items: [], page: 1, pageCount: 0, total: 0,
                    loaded: false, error: '' },
        tags: { items: [], loaded: false, error: '' }
    };

    function setAuthBusy(busy) {
        authState.busy = !!busy;
        ['btn-account-login', 'btn-account-refresh', 'btn-account-logout']
            .forEach(function (id) {
                var btn = $(id);
                if (btn) { btn.disabled = authState.busy; }
            });
        var loginBtn = $('btn-account-login');
        if (loginBtn) {
            loginBtn.textContent = authState.busy ? '处理中…' : '登录';
        }
    }

    function renderAuthStatus(auth) {
        var statusEl = $('account-status');
        var hintEl = $('account-storage-hint');
        var remember = $('account-remember');
        var refreshBtn = $('btn-account-refresh');
        var logoutBtn = $('btn-account-logout');
        var loggedIn = !!(auth && auth.loggedIn);
        authState.loaded = true;
        authState.status = auth || null;
        authState.loggedIn = loggedIn;
        authState.userId = loggedIn ? String(auth.userId || '') : '';
        authState.username = loggedIn ? String(auth.username || '') : '';
        if (loggedIn) { cloudState.loginOpen = false; }
        if (statusEl) {
            statusEl.textContent = loggedIn
                ? ('已登录：' + (auth.username || auth.userId || '账号'))
                : '未登录';
        }
        if (hintEl) {
            var backend = auth && auth.secureStorage ? '系统安全存储' : '本地受限存储';
            var stored = !!(auth && auth.persisted);
            var sessionText = stored
                ? ('会话已保存（' + backend + '）')
                : '本次会话有效（不会持久保存）';
            var renewText = auth && auth.passwordStored
                ? (stored ? '，可自动续登' : '，本次运行内可自动续登')
                : '，续登需重新输入密码';
            hintEl.textContent = loggedIn
                ? (sessionText + renewText)
                : '使用系统安全存储保存会话；勾选时同时保存密码用于自动续登。';
        }
        if (refreshBtn) { refreshBtn.classList.toggle('hidden', !loggedIn); }
        if (logoutBtn) { logoutBtn.classList.toggle('hidden', !loggedIn); }
        if (remember && loggedIn) { remember.checked = !!auth.remember; }
        setAuthBusy(false);
        renderProfileAccount();
        renderDetailCloudAccess();
    }

    function refreshAuthStatus() {
        callNative({ action: 'authStatus' });
    }

    function onAuthStatus(ev) {
        var action = authState.pendingAction;
        authState.pendingAction = '';
        var auth = (ev && ev.auth) || {};
        var wasLogged = authState.loggedIn;
        var oldUserId = authState.userId;
        var nextLogged = !!auth.loggedIn;
        var nextUserId = nextLogged ? String(auth.userId || '') : '';
        if (!nextLogged || !wasLogged || nextUserId !== oldUserId) {
            clearCloudStateForAuth();
        }
        authState.epoch += 1;
        renderAuthStatus(auth);
        if (action === 'login') { toast('登录成功'); }
        else if (action === 'refresh') { toast('登录会话有效'); }
        else if (action === 'logout') { toast('已退出登录'); }
        if (activeTab === 'profile') {
            if (authState.loggedIn) { loadProfileCloudData(); }
            else { renderProfilePage(); }
        } else if (authState.loggedIn && activeTab === 'detail') {
            loadDetailTrackingStatus();
        }
    }

    function onAuthError(ev) {
        authState.pendingAction = '';
        setAuthBusy(false);
        var message = (ev && ev.message) || '账号操作失败';
        var statusEl = $('account-status');
        if (statusEl) { statusEl.textContent = '操作失败：' + message; }
        toast(message);
    }

    // ------------------------------------------------------------------
    // 云端账号 / 个人页
    // ------------------------------------------------------------------
    function clearCloudStateForAuth() {
        cloudState.profile = { data: null, loaded: false, error: '' };
        cloudState.daily = { data: null, loaded: false, error: '' };
        cloudState.favorites = {
            items: [], folders: [], page: 1, pageCount: 0, total: 0,
            folderId: '0', orderBy: 'mr', loaded: false, error: '',
            editFolderId: '', editFolderName: ''
        };
        cloudState.watch = { items: [], page: 1, pageCount: 0,
                             total: 0, loaded: false, error: '' };
        cloudState.tracking = { items: [], page: 1, pageCount: 0,
                                total: 0, loaded: false, error: '' };
        cloudState.tags = { items: [], loaded: false, error: '' };
        cloudState.want = {};
        cloudState.loginOpen = false;
        cloudState.message = '';
        cloudState.messageError = false;
        detailState.cloud = {
            tracked: false, known: false, liked: false,
            cloudFavoriteAdded: false, error: false,
            replyTo: '', replyName: ''
        };
        var input = $('detail-comment-input');
        if (input) { input.value = ''; }
        var spy = $('detail-comment-spoiler');
        if (spy) { spy.checked = false; }
        var tagInput = $('cloud-tag-input');
        if (tagInput) { tagInput.value = ''; }
    }

    function cloudBusy(action) {
        return !!cloudState.inflight[action];
    }

    function cloudBegin(action, payload, ctx, queue) {
        if (!authState.loggedIn) { return false; }
        if (cloudState.inflight[action]) {
            if (queue) { cloudState.want[action] = true; }
            return false;
        }
        var req = { action: action };
        Object.keys(payload || {}).forEach(function (key) {
            if (payload[key] !== undefined && payload[key] !== null) {
                req[key] = payload[key];
            }
        });
        var context = ctx || {};
        context.epoch = authState.epoch;
        cloudState.inflight[action] = { ctx: context };
        callNative(req);
        return true;
    }

    function cloudReloadFor(action) {
        if (action === 'cloudProfile') { loadCloudProfile(); }
        else if (action === 'cloudDaily') { loadCloudDaily(); }
        else if (action === 'cloudFavorites') { loadCloudFavorites(); }
        else if (action === 'cloudWatch') { loadCloudWatch(); }
        else if (action === 'cloudTracking') { loadCloudTracking(); }
        else if (action === 'cloudFavoriteTags') { loadCloudFavoriteTags(); }
        else if (action === 'cloudTrackingStatus') { loadDetailTrackingStatus(); }
    }

    function refreshCloudViews() {
        if (activeTab === 'profile') { renderProfilePage(); }
        renderDetailCloudAccess();
    }

    function setProfileMessage(text, isError) {
        cloudState.message = text || '';
        cloudState.messageError = !!isError;
        var el = $('profile-message');
        if (!el) { return; }
        el.textContent = cloudState.message;
        el.classList.toggle('hidden', !cloudState.message);
        el.classList.toggle('error', !!isError);
    }

    function setCloudInfo(id, text, isError) {
        var el = $(id);
        if (!el) { return; }
        el.textContent = text || '';
        el.classList.toggle('error', !!isError);
    }

    function setCloudPagerVisible(prevButton, visible) {
        if (!prevButton || !prevButton.parentNode) { return; }
        prevButton.parentNode.classList.toggle('hidden', !visible);
    }

    function setOptionList(select, entries, selected) {
        if (!select) { return; }
        select.textContent = '';
        entries.forEach(function (entry) {
            var option = document.createElement('option');
            option.value = entry.value;
            option.textContent = entry.label;
            select.appendChild(option);
        });
        var has = Array.prototype.some.call(select.options, function (option) {
            return option.value === String(selected);
        });
        select.value = has ? String(selected) : (entries[0] ? entries[0].value : '');
        if (typeof select._pickerRefresh === 'function') { select._pickerRefresh(); }
    }

    function renderProfileAccount() {
        var logged = authState.loggedIn;
        var data = cloudState.profile.data || null;
        var nameEl = $('profile-account-name');
        if (nameEl) {
            nameEl.textContent = logged
                ? ((data && data.username) || authState.username || '已登录')
                : '未登录';
        }
        var hint = $('profile-guest-hint');
        if (hint) { hint.classList.toggle('hidden', logged); }
        var entry = $('profile-login-entry');
        if (entry) { entry.classList.toggle('hidden', logged); }
        var toggle = $('btn-profile-login-toggle');
        if (toggle) {
            toggle.textContent = cloudState.loginOpen ? '收起登录' : '登录云端账号';
            toggle.setAttribute('aria-expanded', cloudState.loginOpen ? 'true' : 'false');
        }
        var well = $('account-well');
        if (well) {
            well.classList.toggle('hidden', logged || !cloudState.loginOpen);
        }
        var summary = $('profile-account-summary');
        if (summary) { summary.classList.toggle('hidden', !logged); }
        var levelEl = $('profile-level');
        var coinEl = $('profile-coin');
        var favEl = $('profile-favorite-count');
        var uidEl = $('profile-user-id');
        var metaEl = $('profile-account-meta');
        var badgesEl = $('profile-badges');
        if (!logged) {
            if (levelEl) { levelEl.textContent = '—'; }
            if (coinEl) { coinEl.textContent = '—'; }
            if (favEl) { favEl.textContent = '—'; }
            if (uidEl) { uidEl.textContent = '—'; }
            if (metaEl) { metaEl.textContent = ''; }
            if (badgesEl) { badgesEl.textContent = ''; badgesEl.classList.add('hidden'); }
        } else {
            if (levelEl) {
                levelEl.textContent = data
                    ? (data.levelName || (data.level ? 'Lv ' + data.level : '—'))
                    : '—';
            }
            if (coinEl) {
                coinEl.textContent = data ? String(data.coin == null ? 0 : data.coin) : '—';
            }
            if (favEl) {
                if (data) {
                    var max = Number(data.favoriteMax) || 0;
                    favEl.textContent = String(Number(data.favoriteCount) || 0) +
                        (max > 0 ? ' / ' + max : '');
                } else { favEl.textContent = '—'; }
            }
            if (uidEl) {
                uidEl.textContent = data
                    ? String(data.userId || authState.userId || '—')
                    : String(authState.userId || '—');
            }
            if (metaEl) {
                metaEl.textContent = data
                    ? (data.levelName || '已连接云端账号')
                    : '正在连接云端账号…';
            }
            if (badgesEl) {
                badgesEl.textContent = '';
                var badges = data && Array.isArray(data.badges) ? data.badges : [];
                badges.forEach(function (badge) {
                    var text = String(badge == null ? '' : badge).trim();
                    if (!text) { return; }
                    var chip = document.createElement('span');
                    chip.className = 'chip';
                    chip.textContent = text;
                    badgesEl.appendChild(chip);
                });
                badgesEl.classList.toggle('hidden', !badges.length);
            }
        }
        var info = $('profile-data-info');
        if (info) {
            var infoText = '';
            var infoErr = false;
            if (logged) {
                if (cloudState.profile.error) {
                    infoText = '资料加载失败：' + cloudState.profile.error;
                    infoErr = true;
                } else if (cloudBusy('cloudProfile')) {
                    infoText = '正在读取账号资料…';
                } else if (cloudState.profile.loaded) {
                    infoText = '云端资料已同步。';
                }
            }
            info.textContent = infoText;
            info.classList.toggle('hidden', !infoText);
            info.classList.toggle('error', infoErr);
        }
        var refresh = $('btn-account-refresh');
        var logout = $('btn-account-logout');
        if (refresh) { refresh.classList.toggle('hidden', !logged); }
        if (logout) { logout.classList.toggle('hidden', !logged); }
    }

    function localDateKey(date) {
        var y = date.getFullYear();
        var m = String(date.getMonth() + 1).padStart(2, '0');
        var d = String(date.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + d;
    }

    function dateFromLocalKey(value) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) { return null; }
        var bits = String(value).split('-').map(Number);
        var date = new Date(bits[0], bits[1] - 1, bits[2]);
        return localDateKey(date) === value ? date : null;
    }

    function closestMonthDate(day, today) {
        var candidates = [-1, 0, 1].map(function (offset) {
            var date = new Date(today.getFullYear(), today.getMonth() + offset,
                Math.max(1, Math.min(31, day)));
            if (date.getDate() !== day) { return null; }
            return date;
        }).filter(Boolean);
        candidates.sort(function (a, b) {
            return Math.abs(a - today) - Math.abs(b - today);
        });
        return candidates[0] || null;
    }

    function dailyCalendarEntries(data, today) {
        var entries = {};
        var todayKey = localDateKey(today);
        var signedWords = ['signed', 'done', 'checked', '1', 'true', 'yes'];

        function add(date, state) {
            if (!date) { return; }
            var key = localDateKey(date);
            var old = entries[key] || { key: key, date: date, signed: false };
            old.date = date;
            old.signed = !!(old.signed || state.signed);
            old.bonus = !!(old.bonus || state.bonus);
            entries[key] = old;
        }

        function walkRecord(value) {
            if (Array.isArray(value)) {
                value.forEach(walkRecord);
                return;
            }
            if (!value || typeof value !== 'object') { return; }
            var rawDate = value.date || value.day || value.date_text;
            var full = dateFromLocalKey(rawDate);
            if (!full && /^\d{1,2}$/.test(String(rawDate || ''))) {
                full = closestMonthDate(Number(rawDate), today);
            }
            if (full) {
                var signed = value.signed === true || value.signed === 1 ||
                    value.signed === '1' ||
                    signedWords.indexOf(String(value.state || '').toLowerCase()) >= 0;
                add(full, {
                    signed: signed,
                    bonus: value.bonus === true || value.bonus === 1
                });
            }
        }

        function walkDates(value, signed) {
            if (Array.isArray(value)) {
                value.forEach(function (item) { walkDates(item, signed); });
                return;
            }
            if (value && typeof value === 'object') {
                var raw = value.date || value.day || value.date_text;
                walkDates(raw, signed || value.signed === true);
                return;
            }
            var full = dateFromLocalKey(value);
            if (!full && /^\d{1,2}$/.test(String(value || ''))) {
                full = closestMonthDate(Number(value), today);
            }
            if (full) { add(full, { signed: !!signed }); }
        }

        walkRecord(data && data.record);
        walkDates(data && data.dateArray, false);
        walkDates(data && data.dateMiss, false);
        if (!entries[todayKey]) {
            add(today, { signed: !!(data && data.checkedToday) });
        }
        return Object.keys(entries).map(function (key) {
            return entries[key];
        }).sort(function (a, b) {
            return a.date - b.date;
        });
    }

    function renderDailyCalendar(data, logged) {
        var box = $('daily-calendar');
        var hint = $('daily-calendar-hint');
        if (!box) { return; }
        box.textContent = '';
        if (hint) { hint.textContent = ''; }
        if (!logged || !data) {
            box.classList.add('hidden');
            return;
        }
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var todayKey = localDateKey(today);
        var entries = dailyCalendarEntries(data, today);
        entries = entries.slice(-21);
        if (!entries.length) {
            box.classList.add('hidden');
            return;
        }
        box.classList.remove('hidden');
        ['一', '二', '三', '四', '五', '六', '日'].forEach(function (label) {
            var weekday = document.createElement('span');
            weekday.className = 'daily-weekday';
            weekday.textContent = label;
            weekday.setAttribute('aria-hidden', 'true');
            box.appendChild(weekday);
        });
        var firstWeekday = (entries[0].date.getDay() + 6) % 7;
        for (var blank = 0; blank < firstWeekday; blank += 1) {
            var spacer = document.createElement('span');
            spacer.className = 'daily-day placeholder';
            spacer.setAttribute('aria-hidden', 'true');
            box.appendChild(spacer);
        }
        entries.forEach(function (entry) {
            var key = entry.key;
            var isToday = key === todayKey;
            var canMakeup = !entry.signed && !isToday &&
                entry.date.getTime() < today.getTime();
            var cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'daily-day';
            cell.setAttribute('role', 'gridcell');
            cell.dataset.date = key;
            if (entry.signed) { cell.classList.add('signed'); }
            if (canMakeup) { cell.classList.add('makeup'); }
            if (isToday) { cell.classList.add('is-today'); }
            var day = document.createElement('strong');
            day.textContent = String(entry.date.getDate());
            var state = document.createElement('small');
            state.textContent = entry.signed ? (entry.bonus ? '奖励' : '已签')
                : (isToday ? '今天' : (canMakeup ? '补签' : '未到'));
            cell.appendChild(day);
            cell.appendChild(state);
            cell.setAttribute('aria-label', key + ' ' +
                (entry.signed ? '已签到' : (canMakeup ? '可补签' : '未签到')));
            cell.disabled = !canMakeup || cloudBusy('cloudCheckin');
            if (canMakeup && !cloudBusy('cloudCheckin')) {
                cell.addEventListener('click', function () {
                    openConfirm('确认补签 ' + key + ' 吗？补签会同步到云端且只提交一次。',
                        '确认补签', function () {
                            sendCloudCheckin(key);
                        });
                });
            }
            box.appendChild(cell);
        });
        if (hint) {
            hint.textContent = '日历 ' + entries[0].key + ' 至 ' +
                entries[entries.length - 1].key +
                ' · 点击过去未签日期可补签。';
        }
    }

    function renderDailyCard() {
        var logged = authState.loggedIn;
        var data = cloudState.daily.data || null;
        var nameEl = $('daily-event-name');
        var stateEl = $('daily-state');
        var progress = $('daily-progress');
        var info = $('daily-info');
        var btn = $('btn-cloud-checkin');
        renderDailyCalendar(data, logged);
        if (nameEl) {
            nameEl.textContent = data && data.eventName ? data.eventName : '每日签到';
        }
        if (!logged) {
            if (stateEl) { stateEl.textContent = '未登录'; }
            if (progress) { progress.textContent = ''; }
            if (info) {
                info.textContent = '登录后查看签到进度。';
                info.classList.remove('error');
            }
            if (btn) { btn.disabled = true; btn.textContent = '登录后签到'; }
            return;
        }
        if (!data) {
            if (stateEl) { stateEl.textContent = cloudBusy('cloudDaily') ? '读取中…' : '待加载'; }
            if (progress) { progress.textContent = ''; }
            if (info) {
                info.textContent = cloudState.daily.error
                    ? '签到信息加载失败：' + cloudState.daily.error
                    : (cloudBusy('cloudDaily') ? '正在加载签到信息…' : '正在准备签到信息…');
                info.classList.toggle('error', !!cloudState.daily.error);
            }
            if (btn) { btn.disabled = true; btn.textContent = '签到'; }
            return;
        }
        var checked = !!data.checkedToday;
        if (stateEl) { stateEl.textContent = checked ? '今日已签到' : '今日未签到'; }
        if (progress) {
            var parts = [];
            if (data.oldStep !== undefined && data.oldStep !== null) {
                parts.push('连续签到 ' + data.oldStep + ' 天');
            }
            if (data.progress) { parts.push('活动进度 ' + data.progress); }
            progress.textContent = parts.join(' · ');
        }
        if (info) {
            var dailyErr = cloudState.daily.error || '';
            info.textContent = dailyErr
                ? dailyErr
                : (checked ? '今日签到已完成。' : '签到只提交一次，不会自动重试。');
            info.classList.toggle('error', !!dailyErr);
        }
        if (btn) {
            var checking = cloudBusy('cloudCheckin');
            btn.disabled = checked || checking;
            btn.textContent = checking ? '签到中…'
                : (checked ? '今日已签到' : '签到');
        }
    }

    function renderProfileTabs() {
        Array.prototype.forEach.call(
            document.querySelectorAll('#profile-tabs .profile-tab'),
            function (btn) {
                var active = btn.dataset.profileTab === cloudState.tab;
                btn.classList.toggle('active', active);
                btn.setAttribute('aria-selected', active ? 'true' : 'false');
            }
        );
        ['favorites', 'watch', 'tracking', 'tags'].forEach(function (key) {
            var pane = $('profile-pane-' + key);
            if (pane) { pane.classList.toggle('hidden', key !== cloudState.tab); }
        });
    }

    function renderCloudFolders() {
        var box = $('cloud-folder-list');
        if (!box) { return; }
        box.textContent = '';
        var st = cloudState.favorites;
        if (!authState.loggedIn) { return; }
        var folders = (st.folders || []).filter(function (folder) {
            return String(folder.id || '') !== '0' && String(folder.id || '') !== '';
        });
        if (!folders.length) {
            var none = document.createElement('p');
            none.className = 'hint cloud-pane-empty';
            none.textContent = '还没有自定义收藏夹。';
            box.appendChild(none);
            return;
        }
        var busy = cloudBusy('cloudFolderCreate') ||
            cloudBusy('cloudFolderRename') ||
            cloudBusy('cloudFolderDelete');
        folders.forEach(function (folder) {
            var row = document.createElement('div');
            row.className = 'cloud-folder-row';
            row.dataset.folderId = String(folder.id || '');
            var main = document.createElement('div');
            main.className = 'cloud-folder-main';
            if (st.editFolderId === String(folder.id)) {
                var input = document.createElement('input');
                input.className = 'cloud-folder-input';
                input.type = 'text';
                input.maxLength = 40;
                input.value = st.editFolderName || '';
                input.setAttribute('aria-label', '收藏夹名称');
                input.disabled = busy;
                input.addEventListener('input', function () {
                    st.editFolderName = input.value;
                });
                main.appendChild(input);
                var save = document.createElement('button');
                save.type = 'button';
                save.className = 'btn soft';
                save.dataset.folderAction = 'save';
                save.dataset.folderId = String(folder.id);
                save.textContent = busy ? '保存中…' : '保存';
                save.disabled = busy;
                save.addEventListener('click', function () {
                    var name = (input.value || '').trim();
                    st.editFolderName = name;
                    if (!name) { toast('请输入收藏夹名称'); input.focus(); return; }
                    if (name === String(folder.name || '')) {
                        st.editFolderId = '';
                        st.editFolderName = '';
                        renderCloudFavorites();
                        return;
                    }
                    openConfirm('将收藏夹「' + String(folder.name || '') +
                        '」重命名为「' + name + '」？', '重命名',
                        function () { sendCloudFolderRename(folder.id, name); });
                });
                var cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'btn ghost';
                cancel.dataset.folderAction = 'cancel';
                cancel.dataset.folderId = String(folder.id);
                cancel.textContent = '取消';
                cancel.disabled = busy;
                cancel.addEventListener('click', function () {
                    st.editFolderId = '';
                    st.editFolderName = '';
                    renderCloudFavorites();
                });
                main.appendChild(save);
                main.appendChild(cancel);
                setTimeout(function () { try { input.focus(); } catch (e) {} }, 0);
            } else {
                var name = document.createElement('span');
                name.className = 'cloud-folder-name';
                name.textContent = String(folder.name || '收藏夹');
                main.appendChild(name);
                var count = document.createElement('span');
                count.className = 'cloud-folder-count';
                count.textContent = String(Number(folder.count) || 0) + ' 本';
                main.appendChild(count);
                var actions = document.createElement('div');
                actions.className = 'cloud-folder-actions';
                var rename = document.createElement('button');
                rename.type = 'button';
                rename.className = 'btn ghost';
                rename.dataset.folderAction = 'rename';
                rename.dataset.folderId = String(folder.id);
                rename.textContent = '重命名';
                rename.disabled = busy;
                rename.addEventListener('click', function () {
                    st.editFolderId = String(folder.id);
                    st.editFolderName = String(folder.name || '');
                    renderCloudFavorites();
                });
                var del = document.createElement('button');
                del.type = 'button';
                del.className = 'btn danger';
                del.dataset.folderAction = 'delete';
                del.dataset.folderId = String(folder.id);
                del.textContent = '删除';
                del.disabled = busy || (Number(folder.count) || 0) > 0;
                if ((Number(folder.count) || 0) > 0) {
                    del.title = '仅可删除空收藏夹';
                }
                del.addEventListener('click', function () {
                    if ((Number(folder.count) || 0) > 0) { return; }
                    openConfirm('确定删除空收藏夹「' +
                        String(folder.name || '') + '」？', '删除',
                        function () { sendCloudFolderDelete(folder.id); });
                });
                actions.appendChild(rename);
                actions.appendChild(del);
                row.appendChild(main);
                row.appendChild(actions);
                box.appendChild(row);
                return;
            }
            row.appendChild(main);
            box.appendChild(row);
        });
    }

    function makeCloudCover(it) {
        var wrap = document.createElement('div');
        wrap.className = 'lib-cover-wrap';
        var ph = document.createElement('span');
        ph.textContent = 'JM';
        wrap.appendChild(ph);
        var img = document.createElement('img');
        img.alt = '';
        img.className = 'lib-cover';
        img.dataset.coverAid = String(it.id || '');
        img.onload = function () {
            img.classList.add('loaded');
            ph.style.display = 'none';
        };
        img.onerror = function () {
            img.classList.remove('loaded');
            ph.style.display = '';
        };
        var rel = it.coverUrl || coverCache[String(it.id || '')];
        if (rel) { img.src = LIB_BASE + rel; }
        wrap.appendChild(img);
        return wrap;
    }

    function cloudText(value) {
        return String(value == null ? '' : value);
    }

    function makeCloudItem(it, mode) {
        var item = it || {};
        var id = String(item.id || '');
        var row = document.createElement('div');
        row.className = 'lib-item cloud-item';
        row.dataset.aid = id;
        row.appendChild(makeCloudCover(item));
        var main = document.createElement('div');
        main.className = 'lib-main';
        var title = document.createElement('div');
        title.className = 'lib-title';
        title.textContent = cloudText(item.title) || ('JM' + id);
        main.appendChild(title);
        var authors = Array.isArray(item.authors) ? item.authors : [];
        if (authors.length) {
            var authorLine = document.createElement('div');
            authorLine.className = 'lib-meta';
            authorLine.textContent = authors.map(cloudText).join('、');
            main.appendChild(authorLine);
        }
        var metaBits = ['JM' + id];
        [item.category, item.categorySub].forEach(function (value) {
            if (value) { metaBits.push(cloudText(value)); }
        });
        if (item.latestEpisode) { metaBits.push('更新 ' + cloudText(item.latestEpisode)); }
        var meta = document.createElement('div');
        meta.className = 'lib-meta';
        meta.textContent = metaBits.join(' · ');
        main.appendChild(meta);

        function actionButton(text, handler, busyAction, disabled) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn ghost';
            button.textContent = text;
            button.disabled = !!(disabled || (busyAction && cloudBusy(busyAction)));
            button.addEventListener('click', function () {
                if (button.disabled) { return; }
                handler(button);
            });
            return button;
        }
        var actions = document.createElement('div');
        actions.className = 'cloud-item-actions';
        actions.appendChild(actionButton('详情', function () { openDetail(id); }));
        actions.appendChild(actionButton('下载', function () {
            downloadCloudItem(id);
        }, null, !downloadState.ready));
        if (mode === 'favorites') {
            actions.appendChild(actionButton('取消收藏', function () {
                openConfirm('取消云端收藏「' + cloudText(item.title) + '」？',
                    '取消收藏', function () {
                        sendCloudFavoriteRemove(id, cloudState.favorites.folderId);
                    });
            }, 'cloudFavoriteRemove'));
            var moveRow = document.createElement('div');
            moveRow.className = 'cloud-move-row';
            var select = document.createElement('select');
            select.className = 'cloud-move-select';
            select.setAttribute('aria-label', '移动收藏到收藏夹');
            var placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = '移动到具体收藏夹…';
            select.appendChild(placeholder);
            var folders = (cloudState.favorites.folders || []).filter(function (f) {
                return String(f.id || '') !== '0' && String(f.id || '') !== '';
            });
            folders.forEach(function (folder) {
                var option = document.createElement('option');
                option.value = String(folder.id);
                option.textContent = cloudText(folder.name) || ('收藏夹 ' + folder.id);
                select.appendChild(option);
            });
            select.disabled = !folders.length || cloudBusy('cloudFavoriteMove');
            var move = actionButton('移动', function () {
                var fid = String(select.value || '');
                if (!fid || fid === '0') {
                    toast('请选择具体收藏夹');
                    return;
                }
                sendCloudFavoriteMove(id, fid);
            }, 'cloudFavoriteMove', !folders.length);
            moveRow.appendChild(select);
            moveRow.appendChild(move);
            actions.appendChild(moveRow);
        } else if (mode === 'watch') {
            actions.appendChild(actionButton('删除云端历史', function () {
                openConfirm('删除这条云端观看历史「' + cloudText(item.title) + '」？',
                    '删除', function () { sendCloudWatchRemove(id); });
            }, 'cloudWatchRemove'));
        } else if (mode === 'tracking') {
            actions.appendChild(actionButton('取消追更', function () {
                sendCloudTrackingToggle(id, 'tracking', true);
            }, 'cloudTrackingToggle'));
        }
        main.appendChild(actions);
        row.appendChild(main);
        return row;
    }

    function downloadCloudItem(id) {
        if (!id) { return; }
        switchTab('download');
        callNative({ action: 'download', ids: [String(id)] });
    }

    function renderCloudFavorites() {
        var st = cloudState.favorites;
        var logged = authState.loggedIn;
        var folderSel = $('cloud-fav-folder');
        var orderSel = $('cloud-fav-order');
        if (folderSel) {
            var entries = [{ value: '0', label: '全部收藏' }];
            (st.folders || []).forEach(function (folder) {
                if (String(folder.id || '') === '0' || !folder.id) { return; }
                entries.push({
                    value: String(folder.id),
                    label: (cloudText(folder.name) || ('收藏夹 ' + folder.id)) +
                        '（' + (Number(folder.count) || 0) + '）'
                });
            });
            setOptionList(folderSel, entries, st.folderId);
            folderSel.disabled = !logged;
            st.folderId = folderSel.value || '0';
        }
        if (orderSel) {
            orderSel.value = st.orderBy === 'mp' ? 'mp' : 'mr';
            orderSel.disabled = !logged;
            if (typeof orderSel._pickerRefresh === 'function') {
                orderSel._pickerRefresh();
            }
        }
        var folderInput = $('cloud-folder-name');
        var createBtn = $('btn-cloud-folder-create');
        var folderBusy = cloudBusy('cloudFolderCreate') ||
            cloudBusy('cloudFolderRename') || cloudBusy('cloudFolderDelete');
        if (folderInput) { folderInput.disabled = !logged || folderBusy; }
        if (createBtn) {
            createBtn.disabled = !logged || folderBusy;
            createBtn.textContent = cloudBusy('cloudFolderCreate')
                ? '创建中…' : '新建收藏夹';
        }
        renderCloudFolders();
        var list = $('cloud-favorites-list');
        if (list) {
            list.textContent = '';
            if (logged && st.items.length) {
                st.items.forEach(function (item) {
                    list.appendChild(makeCloudItem(item, 'favorites'));
                });
            }
        }
        var info = $('cloud-favorites-info');
        if (!logged) {
            setCloudInfo('cloud-favorites-info', '登录后可查看云收藏。', false);
        } else if (st.error) {
            setCloudInfo('cloud-favorites-info',
                '云收藏加载失败：' + st.error, true);
        } else if (cloudBusy('cloudFavorites') && !st.loaded) {
            setCloudInfo('cloud-favorites-info', '正在加载云收藏…', false);
        } else if (st.loaded && !st.items.length) {
            setCloudInfo('cloud-favorites-info',
                st.folderId === '0' ? '云端收藏为空。' : '这个收藏夹里还没有收藏。', false);
        } else if (st.loaded) {
            setCloudInfo('cloud-favorites-info',
                '共 ' + (Number(st.total) || st.items.length) + ' 条 · 第 ' +
                st.page + ' / ' + Math.max(1, st.pageCount) + ' 页', false);
        } else {
            setCloudInfo('cloud-favorites-info', '正在准备云收藏…', false);
        }
        var page = $('cloud-fav-page');
        if (page) {
            page.textContent = '第 ' + Math.max(1, st.page) + ' / ' +
                Math.max(1, st.pageCount) + ' 页';
        }
        var prev = $('btn-cloud-fav-prev');
        var next = $('btn-cloud-fav-next');
        setCloudPagerVisible(prev, logged);
        if (prev) { prev.disabled = !logged || cloudBusy('cloudFavorites') || st.page <= 1; }
        if (next) {
            next.disabled = !logged || cloudBusy('cloudFavorites') ||
                st.page >= Math.max(1, st.pageCount);
        }
    }

    function renderCloudWatch() {
        var st = cloudState.watch;
        var logged = authState.loggedIn;
        var list = $('cloud-watch-list');
        if (list) {
            list.textContent = '';
            if (logged && st.items.length) {
                st.items.forEach(function (item) {
                    list.appendChild(makeCloudItem(item, 'watch'));
                });
            }
        }
        if (!logged) {
            setCloudInfo('cloud-watch-info', '登录后可查看云端观看历史。', false);
        } else if (st.error) {
            setCloudInfo('cloud-watch-info', '云端观看历史加载失败：' + st.error, true);
        } else if (cloudBusy('cloudWatch') && !st.loaded) {
            setCloudInfo('cloud-watch-info', '正在加载云端观看历史…', false);
        } else if (st.loaded && !st.items.length) {
            setCloudInfo('cloud-watch-info', '云端观看历史为空。', false);
        } else if (st.loaded) {
            setCloudInfo('cloud-watch-info',
                '共 ' + (Number(st.total) || st.items.length) + ' 条 · 第 ' +
                st.page + ' / ' + Math.max(1, st.pageCount) + ' 页', false);
        } else {
            setCloudInfo('cloud-watch-info', '正在准备云端观看历史…', false);
        }
        var page = $('cloud-watch-page');
        if (page) {
            page.textContent = '第 ' + Math.max(1, st.page) + ' / ' +
                Math.max(1, st.pageCount) + ' 页';
        }
        var prev = $('btn-cloud-watch-prev');
        var next = $('btn-cloud-watch-next');
        setCloudPagerVisible(prev, logged);
        if (prev) { prev.disabled = !logged || cloudBusy('cloudWatch') || st.page <= 1; }
        if (next) {
            next.disabled = !logged || cloudBusy('cloudWatch') ||
                st.page >= Math.max(1, st.pageCount);
        }
    }

    function renderCloudTracking() {
        var st = cloudState.tracking;
        var logged = authState.loggedIn;
        var list = $('cloud-tracking-list');
        if (list) {
            list.textContent = '';
            if (logged && st.items.length) {
                st.items.forEach(function (item) {
                    list.appendChild(makeCloudItem(item, 'tracking'));
                });
            }
        }
        if (!logged) {
            setCloudInfo('cloud-tracking-info', '登录后可查看追更列表。', false);
        } else if (st.error) {
            setCloudInfo('cloud-tracking-info', '追更列表加载失败：' + st.error, true);
        } else if (cloudBusy('cloudTracking') && !st.loaded) {
            setCloudInfo('cloud-tracking-info', '正在加载追更列表…', false);
        } else if (st.loaded && !st.items.length) {
            setCloudInfo('cloud-tracking-info', '还没有追更的系列。', false);
        } else if (st.loaded) {
            setCloudInfo('cloud-tracking-info',
                '共 ' + (Number(st.total) || st.items.length) + ' 条 · 第 ' +
                st.page + ' / ' + Math.max(1, st.pageCount) + ' 页', false);
        } else {
            setCloudInfo('cloud-tracking-info', '正在准备追更列表…', false);
        }
        var page = $('cloud-tracking-page');
        if (page) {
            page.textContent = '第 ' + Math.max(1, st.page) + ' / ' +
                Math.max(1, st.pageCount) + ' 页';
        }
        var prev = $('btn-cloud-tracking-prev');
        var next = $('btn-cloud-tracking-next');
        setCloudPagerVisible(prev, logged);
        if (prev) { prev.disabled = !logged || cloudBusy('cloudTracking') || st.page <= 1; }
        if (next) {
            next.disabled = !logged || cloudBusy('cloudTracking') ||
                st.page >= Math.max(1, st.pageCount);
        }
    }

    function renderCloudTags() {
        var st = cloudState.tags;
        var logged = authState.loggedIn;
        var busy = cloudBusy('cloudUpdateFavoriteTags');
        var list = $('cloud-tags-list');
        if (list) {
            list.textContent = '';
            if (logged && st.items.length) {
                st.items.forEach(function (tag) {
                    var chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'chip cloud-tag';
                    chip.textContent = cloudText(tag);
                    chip.title = '点击移除标签';
                    chip.setAttribute('aria-label', '移除标签 ' + cloudText(tag));
                    chip.disabled = busy;
                    chip.addEventListener('click', function () {
                        sendCloudFavoriteTagRemove(tag);
                    });
                    list.appendChild(chip);
                });
            }
        }
        if (!logged) {
            setCloudInfo('cloud-tags-info', '登录后可管理收藏标签。', false);
        } else if (st.error) {
            setCloudInfo('cloud-tags-info', '收藏标签加载失败：' + st.error, true);
        } else if (busy) {
            setCloudInfo('cloud-tags-info', '正在同步收藏标签…', false);
        } else if (cloudBusy('cloudFavoriteTags') && !st.loaded) {
            setCloudInfo('cloud-tags-info', '正在加载收藏标签…', false);
        } else if (st.loaded && !st.items.length) {
            setCloudInfo('cloud-tags-info', '还没有收藏标签。', false);
        } else if (st.loaded) {
            setCloudInfo('cloud-tags-info',
                '共 ' + st.items.length + ' 个标签；点击标签可移除。', false);
        } else {
            setCloudInfo('cloud-tags-info', '正在准备收藏标签…', false);
        }
        var input = $('cloud-tag-input');
        var add = $('btn-cloud-tag-add');
        if (input) { input.disabled = !logged || busy; }
        if (add) {
            add.disabled = !logged || busy;
            add.textContent = busy ? '同步中…' : '添加标签';
        }
    }

    function renderProfilePage() {
        setProfileMessage(cloudState.message, cloudState.messageError);
        renderProfileAccount();
        renderDailyCard();
        renderProfileTabs();
        if (cloudState.tab === 'favorites') { renderCloudFavorites(); }
        else if (cloudState.tab === 'watch') { renderCloudWatch(); }
        else if (cloudState.tab === 'tracking') { renderCloudTracking(); }
        else if (cloudState.tab === 'tags') { renderCloudTags(); }
    }

    function loadCloudProfile() {
        var st = cloudState.profile;
        if (!authState.loggedIn) { renderProfileAccount(); return; }
        st.error = '';
        cloudBegin('cloudProfile', {}, {}, true);
        renderProfileAccount();
    }

    function loadCloudDaily() {
        var st = cloudState.daily;
        if (!authState.loggedIn) { renderDailyCard(); return; }
        st.error = '';
        cloudBegin('cloudDaily', {}, {}, true);
        renderDailyCard();
    }

    function loadCloudFavorites() {
        var st = cloudState.favorites;
        if (!authState.loggedIn) { renderCloudFavorites(); return; }
        st.error = '';
        cloudBegin('cloudFavorites', {
            page: st.page, folderId: st.folderId, orderBy: st.orderBy
        }, {
            page: st.page, folderId: st.folderId, orderBy: st.orderBy
        }, true);
        renderCloudFavorites();
    }

    function loadCloudWatch() {
        var st = cloudState.watch;
        if (!authState.loggedIn) { renderCloudWatch(); return; }
        st.error = '';
        cloudBegin('cloudWatch', { page: st.page }, { page: st.page }, true);
        renderCloudWatch();
    }

    function loadCloudTracking() {
        var st = cloudState.tracking;
        if (!authState.loggedIn) { renderCloudTracking(); return; }
        st.error = '';
        cloudBegin('cloudTracking', { page: st.page }, { page: st.page }, true);
        renderCloudTracking();
    }

    function loadCloudFavoriteTags() {
        var st = cloudState.tags;
        if (!authState.loggedIn) { renderCloudTags(); return; }
        st.error = '';
        cloudBegin('cloudFavoriteTags', {}, {}, true);
        renderCloudTags();
    }

    function loadProfileTabData() {
        if (cloudState.tab === 'favorites') { loadCloudFavorites(); }
        else if (cloudState.tab === 'watch') { loadCloudWatch(); }
        else if (cloudState.tab === 'tracking') { loadCloudTracking(); }
        else if (cloudState.tab === 'tags') { loadCloudFavoriteTags(); }
    }

    function loadProfileCloudData() {
        if (!authState.loggedIn) { renderProfilePage(); return; }
        loadCloudProfile();
        loadCloudDaily();
        loadProfileTabData();
    }

    function enterProfilePage() {
        if (!authState.loaded) { refreshAuthStatus(); }
        renderProfilePage();
        if (authState.loggedIn) { loadProfileCloudData(); }
    }

    function setProfileTab(tab) {
        if (['favorites', 'watch', 'tracking', 'tags'].indexOf(tab) < 0) { return; }
        cloudState.tab = tab;
        renderProfileTabs();
        if (authState.loggedIn) { loadProfileTabData(); }
        else { renderProfilePage(); }
    }

    function sendCloudFolderCreate() {
        if (!authState.loggedIn || cloudBusy('cloudFolderCreate')) { return; }
        var input = $('cloud-folder-name');
        var name = input ? (input.value || '').trim() : '';
        if (!name) { toast('请输入收藏夹名称'); if (input) { input.focus(); } return; }
        cloudState.message = ''; cloudState.messageError = false;
        if (!cloudBegin('cloudFolderCreate', { name: name }, { name: name }, false)) {
            return;
        }
        renderCloudFavorites();
    }

    function sendCloudFolderRename(folderId, name) {
        if (!authState.loggedIn || cloudBusy('cloudFolderRename')) { return; }
        var clean = String(name || '').trim();
        if (!clean) { toast('请输入收藏夹名称'); return; }
        if (!cloudBegin('cloudFolderRename', {
            folderId: folderId, name: clean
        }, { folderId: String(folderId), name: clean }, false)) { return; }
        renderCloudFavorites();
    }

    function sendCloudFolderDelete(folderId) {
        if (!authState.loggedIn || cloudBusy('cloudFolderDelete')) { return; }
        if (!cloudBegin('cloudFolderDelete', { folderId: folderId },
            { folderId: String(folderId) }, false)) { return; }
        renderCloudFavorites();
    }

    function sendCloudFavoriteRemove(id, folderId) {
        if (!authState.loggedIn || cloudBusy('cloudFavoriteRemove')) { return; }
        if (!cloudBegin('cloudFavoriteRemove', {
            id: String(id), folderId: String(folderId || '0')
        }, { id: String(id), folderId: String(folderId || '0') }, false)) { return; }
        renderCloudFavorites();
    }

    function sendCloudFavoriteMove(id, folderId) {
        if (!authState.loggedIn || cloudBusy('cloudFavoriteMove')) { return; }
        var target = String(folderId || '');
        if (!target || target === '0') { toast('请选择具体收藏夹'); return; }
        if (!cloudBegin('cloudFavoriteMove', {
            id: String(id), folderId: target
        }, { id: String(id), folderId: target }, false)) { return; }
        renderCloudFavorites();
    }

    function sendCloudWatchRemove(id) {
        if (!authState.loggedIn || cloudBusy('cloudWatchRemove')) { return; }
        if (!cloudBegin('cloudWatchRemove', { id: String(id) },
            { id: String(id) }, false)) { return; }
        renderCloudWatch();
    }

    function sendCloudTrackingToggle(id, origin, wasTracked) {
        if (!authState.loggedIn || cloudBusy('cloudTrackingToggle')) { return; }
        if (!cloudBegin('cloudTrackingToggle', { id: String(id) },
            { id: String(id), origin: origin || 'tracking',
              wasTracked: !!wasTracked }, false)) { return; }
        if (origin === 'tracking') { renderCloudTracking(); }
        else { renderDetailCloudAccess(); }
    }

    function sendCloudCheckin(date) {
        if (!authState.loggedIn || cloudBusy('cloudCheckin')) { return; }
        var data = cloudState.daily.data || {};
        date = typeof date === 'string' ? date.trim() : '';
        if (!date && data.checkedToday) { renderDailyCard(); return; }
        cloudState.daily.error = '';
        var payload = date ? { date: date } : {};
        var ctx = date ? { date: date } : { today: true };
        if (!cloudBegin('cloudCheckin', payload, ctx, false)) { return; }
        renderDailyCard();
    }

    function sendCloudFavoriteTagAdd() {
        if (!authState.loggedIn || cloudBusy('cloudUpdateFavoriteTags')) { return; }
        var input = $('cloud-tag-input');
        var raw = input ? (input.value || '') : '';
        var tags = raw.split(/[,，\n]+/).map(function (part) {
            return part.trim();
        }).filter(Boolean);
        var unique = [];
        tags.forEach(function (tag) { if (unique.indexOf(tag) < 0) { unique.push(tag); } });
        if (!unique.length) { toast('请输入收藏标签'); if (input) { input.focus(); } return; }
        cloudState.tags.error = '';
        if (!cloudBegin('cloudUpdateFavoriteTags', {
            tags: unique, tagAction: 'add'
        }, { mode: 'add', tags: unique }, false)) { return; }
        renderCloudTags();
    }

    function sendCloudFavoriteTagRemove(tag) {
        if (!authState.loggedIn || cloudBusy('cloudUpdateFavoriteTags')) { return; }
        var value = String(tag == null ? '' : tag);
        if (!value) { return; }
        cloudState.tags.error = '';
        if (!cloudBegin('cloudUpdateFavoriteTags', {
            tags: [value], tagAction: 'remove'
        }, { mode: 'remove', tags: [value] }, false)) { return; }
        renderCloudTags();
    }

    function cloudContextMatches(action, ctx) {
        if (!ctx || ctx.epoch !== authState.epoch) { return false; }
        if (action === 'cloudFavorites') {
            var fs = cloudState.favorites;
            return String(ctx.folderId) === String(fs.folderId) &&
                String(ctx.orderBy) === String(fs.orderBy) &&
                Number(ctx.page) === Number(fs.page);
        }
        if (action === 'cloudWatch') {
            return Number(ctx.page) === Number(cloudState.watch.page);
        }
        if (action === 'cloudTracking') {
            return Number(ctx.page) === Number(cloudState.tracking.page);
        }
        if (action === 'cloudTrackingStatus') {
            return String(ctx.id || '') === String(detailState.id || '');
        }
        return true;
    }

    function detailLikeFlag(value) {
        if (typeof value === 'boolean') { return value; }
        if (typeof value === 'number' && (value === 0 || value === 1)) {
            return value === 1;
        }
        if (typeof value === 'string') {
            var text = value.trim().toLowerCase();
            if (['true', '1', 'yes', 'like', 'liked', 'add', 'added']
                    .indexOf(text) >= 0) { return true; }
            if (['false', '0', 'no', 'unlike', 'unliked', 'cancel',
                 'canceled', 'cancelled', 'remove', 'removed']
                    .indexOf(text) >= 0) { return false; }
        }
        return null;
    }

    function detailLikeResultState(result) {
        if (!result) { return null; }
        if (Object.prototype.hasOwnProperty.call(result, 'liked')) {
            var likedFlag = detailLikeFlag(result.liked);
            if (likedFlag !== null) { return likedFlag; }
        }
        if (Object.prototype.hasOwnProperty.call(result, 'type')) {
            var typeFlag = detailLikeFlag(result.type);
            if (typeFlag !== null) { return typeFlag; }
        }
        return null;
    }

    function handleCloudResult(action, result, ctx) {
        result = result || {};
        var st;
        switch (action) {
            case 'cloudProfile':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.profile.data = result;
                cloudState.profile.loaded = true;
                cloudState.profile.error = '';
                break;
            case 'cloudDaily':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.daily.data = result;
                cloudState.daily.loaded = true;
                cloudState.daily.error = '';
                break;
            case 'cloudFavorites':
                if (!cloudContextMatches(action, ctx)) { return; }
                st = cloudState.favorites;
                st.items = Array.isArray(result.items) ? result.items : [];
                st.folders = Array.isArray(result.folders) ? result.folders : [];
                st.total = Number(result.total) || 0;
                st.pageCount = Number(result.pageCount) || 0;
                st.page = Math.max(1, Number(result.page) || Number(ctx.page) || 1);
                st.loaded = true;
                st.error = '';
                if (!st.items.length && st.page > 1) {
                    st.page = Math.max(1, Math.min(st.page - 1, st.pageCount || st.page - 1));
                    loadCloudFavorites();
                }
                break;
            case 'cloudWatch':
                if (!cloudContextMatches(action, ctx)) { return; }
                st = cloudState.watch;
                st.items = Array.isArray(result.items) ? result.items : [];
                st.total = Number(result.total) || 0;
                st.pageCount = Number(result.pageCount) || 0;
                st.page = Math.max(1, Number(result.page) || Number(ctx.page) || 1);
                st.loaded = true;
                st.error = '';
                if (!st.items.length && st.page > 1) {
                    st.page = Math.max(1, Math.min(st.page - 1, st.pageCount || st.page - 1));
                    loadCloudWatch();
                }
                break;
            case 'cloudTracking':
                if (!cloudContextMatches(action, ctx)) { return; }
                st = cloudState.tracking;
                st.items = Array.isArray(result.items) ? result.items : [];
                st.total = Number(result.total) || 0;
                st.pageCount = Number(result.pageCount) || 0;
                st.page = Math.max(1, Number(result.page) || Number(ctx.page) || 1);
                st.loaded = true;
                st.error = '';
                if (!st.items.length && st.page > 1) {
                    st.page = Math.max(1, Math.min(st.page - 1, st.pageCount || st.page - 1));
                    loadCloudTracking();
                }
                break;
            case 'cloudFavoriteTags':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.tags.items = Array.isArray(result.tags) ? result.tags : [];
                cloudState.tags.loaded = true;
                cloudState.tags.error = '';
                break;
            case 'cloudCheckin':
                if (!cloudContextMatches(action, ctx)) { return; }
                var daily = cloudState.daily.data || {};
                var todayKey = localDateKey(new Date());
                if (!ctx.date || ctx.date === todayKey) {
                    daily.checkedToday = true;
                }
                cloudState.daily.data = daily;
                cloudState.daily.loaded = true;
                cloudState.daily.error = '';
                var checkMsg = result.message ||
                    (ctx.date ? '补签成功'
                        : (result.alreadyChecked ? '今日已签到' : '签到成功'));
                setProfileMessage(checkMsg, false);
                toast(checkMsg);
                loadCloudDaily();
                loadCloudProfile();
                break;
            case 'cloudFolderCreate':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '已新建收藏夹';
                cloudState.messageError = false;
                toast(cloudState.message);
                var folderName = $('cloud-folder-name');
                if (folderName) { folderName.value = ''; }
                cloudState.favorites.editFolderId = '';
                cloudState.favorites.editFolderName = '';
                loadCloudFavorites();
                break;
            case 'cloudFolderRename':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '收藏夹已重命名';
                cloudState.messageError = false;
                toast(cloudState.message);
                cloudState.favorites.editFolderId = '';
                cloudState.favorites.editFolderName = '';
                loadCloudFavorites();
                break;
            case 'cloudFolderDelete':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '空收藏夹已删除';
                cloudState.messageError = false;
                toast(cloudState.message);
                if (String(cloudState.favorites.folderId) === String(ctx.folderId)) {
                    cloudState.favorites.folderId = '0';
                    cloudState.favorites.page = 1;
                }
                if (String(cloudState.favorites.editFolderId) === String(ctx.folderId)) {
                    cloudState.favorites.editFolderId = '';
                    cloudState.favorites.editFolderName = '';
                }
                loadCloudFavorites();
                break;
            case 'cloudFavoriteRemove':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '已取消云端收藏';
                cloudState.messageError = false;
                toast(cloudState.message);
                loadCloudFavorites();
                loadCloudProfile();
                break;
            case 'cloudFavoriteMove':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '收藏已移动';
                cloudState.messageError = false;
                toast(cloudState.message);
                loadCloudFavorites();
                break;
            case 'cloudWatchRemove':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '已删除云端观看历史';
                cloudState.messageError = false;
                toast(cloudState.message);
                loadCloudWatch();
                break;
            case 'cloudTrackingToggle':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message || '追更状态已更新';
                cloudState.messageError = false;
                toast(cloudState.message);
                if (ctx.origin === 'detail') {
                    if (detailState.id === ctx.id) {
                        detailState.cloud.tracked = !ctx.wasTracked;
                        detailState.cloud.known = true;
                        detailState.cloud.error = false;
                    }
                } else {
                    loadCloudTracking();
                }
                break;
            case 'cloudTrackingStatus':
                if (!cloudContextMatches(action, ctx)) { return; }
                detailState.cloud.tracked = !!result.tracked;
                detailState.cloud.known = true;
                detailState.cloud.error = false;
                break;
            case 'cloudFavoriteAdd':
                if (!cloudContextMatches(action, ctx)) { return; }
                if (detailState.id === ctx.id) {
                    detailState.cloud.cloudFavoriteAdded = true;
                }
                cloudState.favorites.loaded = false;
                cloudState.profile.loaded = false;
                if (activeTab === 'profile') {
                    loadCloudFavorites();
                    loadCloudProfile();
                }
                toast(result.message || '已加入云端收藏');
                break;
            case 'cloudLike':
                if (!cloudContextMatches(action, ctx)) { return; }
                var likeAfter = detailLikeResultState(result);
                if (likeAfter === null) {
                    likeAfter = !ctx.wasLiked;
                }
                if (detailState.id === ctx.id) {
                    detailState.cloud.liked = !!likeAfter;
                    if (likeAfter) {
                        playDetailAnimation($('btn-detail-cloud-like'),
                            'is-like-success',
                            detailMotionDuration('--motion-jelly', 760));
                    } else {
                        clearDetailAnimation($('btn-detail-cloud-like'),
                            'is-like-success');
                    }
                }
                var likeMessage = result.message;
                if (!likeMessage || likeMessage === '已点赞' ||
                        likeMessage === '点赞状态已更新') {
                    likeMessage = likeAfter ? '已点赞' : '已取消点赞';
                }
                toast(likeMessage);
                break;
            case 'cloudUpdateFavoriteTags':
                if (!cloudContextMatches(action, ctx)) { return; }
                cloudState.message = result.message ||
                    (ctx.mode === 'add' ? '收藏标签已添加' : '已移除收藏标签');
                cloudState.messageError = false;
                toast(cloudState.message);
                if (ctx.mode === 'add') {
                    var tagInput = $('cloud-tag-input');
                    if (tagInput) { tagInput.value = ''; }
                }
                loadCloudFavoriteTags();
                break;
            case 'cloudCommentAdd':
                if (!cloudContextMatches(action, ctx)) { return; }
                if (detailState.id === ctx.id) {
                    var commentInput = $('detail-comment-input');
                    if (commentInput) {
                        commentInput.value = '';
                        syncDetailCommentInputHeight();
                    }
                    detailState.cloud.replyTo = '';
                    detailState.cloud.replyName = '';
                    var spoiler = $('detail-comment-spoiler');
                    if (spoiler) { spoiler.checked = false; }
                    var composeInfo = $('detail-comment-compose-info');
                    if (composeInfo) {
                        composeInfo.textContent = result.message || '评论已发表';
                        composeInfo.classList.remove('error');
                    }
                    queueDetailCommentsReload();
                }
                toast(result.message || '评论已发表');
                break;
            case 'cloudCommentDelete':
                if (!cloudContextMatches(action, ctx)) { return; }
                if (detailState.id === ctx.albumId) {
                    var delInfo = $('detail-comment-compose-info');
                    if (delInfo) {
                        delInfo.textContent = result.message || '评论已删除';
                        delInfo.classList.remove('error');
                    }
                    queueDetailCommentsReload();
                }
                toast(result.message || '评论已删除');
                break;
            default:
                break;
        }
    }

    function cloudErrorIsServiceUnavailable(message) {
        var text = String(message || '');
        if (!text) { return false; }
        if (/\b(?:502|503|504)\b/.test(text)) { return true; }
        if (/ResponseUnexpectedException|请求重试.*失败|重试.*全部.*失败/i.test(text)) {
            return true;
        }
        if (/connection|connect\s*timeout|read\s*timeout|timeout|timed[\s-]*out/i.test(text)) {
            return true;
        }
        if (/连接|超时|服务暂(?:时)?不可用|service\s+unavailable|bad\s+gateway|gateway\s+time-?out|网络(?:异常|错误|不可用)/i.test(text)) {
            return true;
        }
        return false;
    }

    function friendlyCloudError(action, message) {
        var transient = cloudErrorIsServiceUnavailable(message);
        if (action === 'cloudCommentAdd') {
            return transient
                ? '评论发送失败，服务暂时不可用，请稍后重试'
                : '评论发送失败，请稍后重试';
        }
        if (action === 'cloudCommentDelete') {
            return transient
                ? '删除评论失败，服务暂时不可用，请稍后重试'
                : '删除评论失败，请稍后重试';
        }
        if (action === 'comments') {
            return transient
                ? '评论加载失败，服务暂时不可用，请稍后重试'
                : '评论加载失败，请稍后重试';
        }
        if (transient) { return '服务暂时不可用，请稍后重试'; }
        var raw = String(message || '').trim();
        if (/^[\u4e00-\u9fffA-Za-z0-9，。！？、：；（）() \-]{1,40}$/.test(raw) &&
                !/https?|www\.|\.com|\/|\\|retry|exception|error|timeout|connection|http/i.test(raw)) {
            return raw;
        }
        return '操作失败，请稍后重试';
    }

    function handleCloudError(action, message, ctx) {
        var msg = friendlyCloudError(action, message);
        cloudState.message = msg;
        cloudState.messageError = true;
        switch (action) {
            case 'cloudProfile': cloudState.profile.error = msg; break;
            case 'cloudDaily': cloudState.daily.error = msg; break;
            case 'cloudCheckin': cloudState.daily.error = msg; break;
            case 'cloudFavorites': cloudState.favorites.error = msg; break;
            case 'cloudWatch': cloudState.watch.error = msg; break;
            case 'cloudTracking': cloudState.tracking.error = msg; break;
            case 'cloudFavoriteTags': cloudState.tags.error = msg; break;
            case 'cloudTrackingStatus':
                detailState.cloud.error = true;
                detailState.cloud.known = false;
                break;
            case 'cloudLike':
                var likeButton = $('btn-detail-cloud-like');
                clearDetailAnimation(likeButton, 'is-like-success');
                clearDetailAnimation(likeButton, 'is-like-pressing');
                clearDetailAnimation(likeButton, 'is-like-canceling');
                if (ctx && ctx.wasLiked !== undefined &&
                        String(ctx.id || '') === String(detailState.id || '')) {
                    detailState.cloud.liked = !!ctx.wasLiked;
                }
                break;
            case 'cloudCommentAdd':
            case 'cloudCommentDelete':
                var composeInfo = $('detail-comment-compose-info');
                if (composeInfo) {
                    composeInfo.textContent = msg;
                    composeInfo.classList.add('error');
                }
                break;
            default:
                break;
        }
        toast(msg);
    }

    function onCloudResult(ev) {
        var action = ev && ev.action;
        var task = action ? cloudState.inflight[action] : null;
        if (!task) { return; }
        delete cloudState.inflight[action];
        if (cloudState.want[action]) {
            delete cloudState.want[action];
            cloudReloadFor(action);
            refreshCloudViews();
            return;
        }
        if (task.ctx.epoch === authState.epoch && authState.loggedIn) {
            handleCloudResult(action, ev.result || {}, task.ctx);
        }
        refreshCloudViews();
    }

    function onCloudError(ev) {
        var action = ev && ev.action;
        var task = action ? cloudState.inflight[action] : null;
        if (!task) { return; }
        delete cloudState.inflight[action];
        if (cloudState.want[action]) {
            delete cloudState.want[action];
            if (authState.loggedIn) { cloudReloadFor(action); }
            refreshCloudViews();
            return;
        }
        if (task.ctx.epoch === authState.epoch && authState.loggedIn) {
            handleCloudError(action, (ev && ev.message) || '云端操作失败', task.ctx);
        }
        refreshCloudViews();
    }

    function setSearchChrome(visible) {
        // 搜索页的翻页条 / 下载本页只在有结果后出现，避免空页面占一大块空间
        var foot = $('search-foot');
        if (foot) { foot.classList.toggle('hidden', !visible); }
        var btn = $('btn-dl-page-search');
        if (btn) { btn.classList.toggle('hidden', !visible); }
    }

    // ---- 搜索类型 / 筛选 chips ----
    function setSearchType(type) {
        searchState.type = ['site', 'tag', 'author', 'ai'].indexOf(type) >= 0
            ? type : 'site';
        Array.prototype.forEach.call(
            document.querySelectorAll('#search-types .chip'),
            function (b) {
                b.classList.toggle('active', b.dataset.type === searchState.type);
            });
        var filters = $('search-filters');
        if (filters) {
            filters.classList.toggle(
                'hidden', searchState.type === 'ai' || !searchState.active);
        }
    }

    function setSelectDisabled(sel, disabled) {
        if (!sel) { return; }
        sel.disabled = !!disabled;
        var trigger = sel.nextElementSibling;
        if (trigger && trigger.classList &&
                trigger.classList.contains('picker-trigger')) {
            trigger.disabled = !!disabled;
        }
        if (typeof sel._pickerRefresh === 'function') {
            try { sel._pickerRefresh(); } catch (e) { }
        }
    }

    function populateSearchSubcategories(reset) {
        var sel = $('search-subcategory');
        if (!sel) { return; }
        var category = String(searchState.category || '0');
        var options = SEARCH_SUBCATEGORY_OPTIONS[category] || [];
        var current = reset ? '' : (searchState.subCategory || sel.value || '');
        var html = '<option value="">全部副分类</option>';
        options.forEach(function (item) {
            html += '<option value="' + item[0] + '">' + item[1] + '</option>';
        });
        sel.innerHTML = html;
        var allowed = options.some(function (item) {
            return item[0] === current;
        });
        sel.value = allowed ? current : '';
        searchState.subCategory = sel.value;
        setSelectDisabled(sel, !options.length);
        if (typeof sel._pickerRefresh === 'function') {
            try { sel._pickerRefresh(); } catch (e) { }
        }
    }

    function syncSearchFilterChips() {
        Array.prototype.forEach.call(
            document.querySelectorAll('#search-orders .chip'),
            function (b) {
                b.classList.toggle(
                    'active',
                    b.dataset.order === searchState.order &&
                    b.dataset.time === searchState.time);
            });
        var cat = $('search-category');
        if (cat) {
            cat.value = String(searchState.category || '0');
            if (cat.value === '') { cat.value = '0'; }
        }
        populateSearchSubcategories(false);
        var year = $('search-year');
        var month = $('search-month');
        if (year) { year.value = searchState.year ? String(searchState.year) : ''; }
        if (month) { month.value = searchState.month ? String(searchState.month) : ''; }
        if (month) {
            if (!searchState.year) {
                searchState.month = '';
                month.value = '';
            }
            setSelectDisabled(month, !searchState.year);
        }
        refreshAllPickers();
    }

    function initSearchFilterOptions() {
        var year = $('search-year');
        if (year) {
            var current = new Date().getFullYear();
            var yhtml = '<option value="">全部年份</option>';
            for (var y = current; y >= 2000; y--) {
                yhtml += '<option value="' + y + '">' + y + ' 年</option>';
            }
            year.innerHTML = yhtml;
        }
        var month = $('search-month');
        if (month) {
            var mhtml = '<option value="">全部月份</option>';
            for (var m = 1; m <= 12; m++) {
                mhtml += '<option value="' + m + '">' + m + ' 月</option>';
            }
            month.innerHTML = mhtml;
        }
        populateSearchSubcategories(true);
        syncSearchFilterChips();
    }

    function applySearchFilters(submit) {
        syncSearchFilterChips();
        if (submit === false) {
            if (searchState.active) {
                var filterInfo = $('search-info');
                if (filterInfo) {
                    filterInfo.classList.remove('hidden');
                    filterInfo.textContent = '筛选已更新，点【搜索】重新检索';
                }
            }
            return;
        }
        if (searchState.loading) { return; }
        if (searchState.active && searchState.type !== 'ai' &&
                ($('search-query') ? $('search-query').value : '').trim()) {
            startSearch(1);
        }
    }

    // ---- 搜索发现页：热搜 / 最近搜索 / 大家都在看 ----
    function showSearchDiscover(show) {
        var discover = $('search-discover');
        var info = $('search-info');
        var list = $('result-list');
        var filters = $('search-filters');
        if (discover) { discover.classList.toggle('hidden', !show); }
        if (info) { info.classList.toggle('hidden', show); }
        if (list) { list.classList.toggle('hidden', show); }
        if (filters) {
            filters.classList.toggle(
                'hidden', show || searchState.type === 'ai');
        }
        setSearchChrome(!show && searchState.items.length > 0);
        if (show && !discoverState.loaded && !discoverState.loading) {
            loadDiscover(false);
        }
    }

    function loadDiscover(force) {
        if (discoverState.loading) { return; }
        var hot = $('discover-hot');
        var items = $('discover-items');
        if (!downloadState.ready) {
            if (hot) {
                hot.innerHTML = '<div class="empty">等待 jmcomic 初始化…</div>';
            }
            if (items) {
                items.innerHTML = '<div class="empty">等待 jmcomic 初始化…</div>';
            }
            return;
        }
        discoverState.loading = true;
        if (hot) {
            hot.innerHTML = '<div class="empty">正在加载热门标签…</div>';
        }
        if (items) {
            items.innerHTML = '<div class="empty">正在加载推荐…</div>';
        }
        callNative({ action: 'discover', refresh: !!force });
    }

    function renderDiscoverRecent(recent) {
        var block = $('discover-recent-block');
        var box = $('discover-recent');
        if (!block || !box) { return; }
        box.innerHTML = '';
        recent = recent || [];
        block.classList.toggle('hidden', !recent.length);
        recent.forEach(function (term) {
            var chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'chip tiny';
            chip.textContent = term;
            chip.addEventListener('click', function () {
                runQuickSearch('site', term);
            });
            box.appendChild(chip);
        });
    }

    function renderDiscoverHot(hot) {
        var box = $('discover-hot');
        if (!box) { return; }
        box.innerHTML = '';
        hot = hot || [];
        if (!hot.length) {
            box.innerHTML = '<div class="empty">暂无热门标签</div>';
            return;
        }
        hot.forEach(function (tag, idx) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'hot-item';
            var rank = document.createElement('span');
            rank.className = 'hot-rank r' + Math.min(3, idx + 1);
            rank.textContent = String(idx + 1).padStart(2, '0');
            var text = document.createElement('span');
            text.className = 'hot-tag';
            text.textContent = tag;
            var go = document.createElement('span');
            go.className = 'hot-go';
            go.textContent = '标签';
            btn.appendChild(rank);
            btn.appendChild(text);
            btn.appendChild(go);
            btn.addEventListener('click', function () {
                runQuickSearch('tag', tag);
            });
            box.appendChild(btn);
        });
    }

    function renderDiscover(ev) {
        discoverState.loading = false;
        discoverState.loaded = true;
        renderDiscoverRecent(ev.recent || []);
        renderDiscoverHot(ev.hot || []);
        var box = $('discover-items');
        if (!box) { return; }
        box.innerHTML = '';
        var items = ev.items || [];
        if (!items.length) {
            box.innerHTML = '<div class="empty">暂无推荐，点右上角刷新重试</div>';
            return;
        }
        items.forEach(function (it, idx) {
            box.appendChild(makeResultRow(it, idx, null));
        });
    }

    function onHotTags(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(discoverState.hotSeq)) {
            return;
        }
        discoverState.hotLoading = false;
        renderDiscoverHot((ev && ev.tags) || []);
        log('官方热门标签已更新', 'INFO');
    }

    function onHotTagsError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(discoverState.hotSeq)) {
            return;
        }
        discoverState.hotLoading = false;
        var msg = (ev && ev.message) || '官方热门标签加载失败';
        var box = $('discover-hot');
        if (box && !box.querySelector('.hot-item')) {
            box.innerHTML = '';
            var empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = msg;
            box.appendChild(empty);
        }
        log('官方热门标签加载失败：' + msg, 'ERROR');
        toast(msg);
    }

    function onSearchHistoryCleared() {
        renderDiscoverRecent([]);
        toast('已清空最近搜索');
    }

    function setSearchFilterControlsBusy(busy) {
        Array.prototype.forEach.call(
            document.querySelectorAll('#search-orders .chip'),
            function (b) { b.disabled = !!busy; });
        var category = $('search-category');
        var year = $('search-year');
        if (category) { setSelectDisabled(category, !!busy); }
        if (year) { setSelectDisabled(year, !!busy); }
        var sub = $('search-subcategory');
        if (sub) {
            var options = SEARCH_SUBCATEGORY_OPTIONS[
                searchState.category || '0'] || [];
            setSelectDisabled(sub, !!busy || !options.length);
        }
        var month = $('search-month');
        if (month) {
            setSelectDisabled(month, !!busy || !searchState.year);
        }
    }

    function setSearchBusy(busy, infoText) {
        // 搜索请求期间：按钮变「搜索中…」并禁用，信息行立刻给出反馈。
        // 之前只有 setStatus（状态条在下载页上），搜索页完全看不出是否在搜。
        searchState.loading = !!busy;
        var btn = $('btn-search');
        if (btn) {
            if (busy) {
                if (!btn.dataset.idleText) {
                    btn.dataset.idleText = btn.textContent || '开始搜索';
                }
                btn.textContent = '搜索中…';
                btn.disabled = true;
            } else {
                if (btn.dataset.idleText) {
                    btn.textContent = btn.dataset.idleText;
                }
                btn.disabled = !downloadState.ready || downloadState.running;
            }
        }
        if (busy) {
            // 翻页请求期间锁住上一页 / 下一页，避免连点造成并发页码。
            ['btn-prev', 'btn-next', 'btn-dl-page-search'].forEach(function (id) {
                var el = $(id);
                if (el) { el.disabled = true; }
            });
        }
        setSearchFilterControlsBusy(busy);
        var info = $('search-info');
        if (info && infoText) { info.textContent = infoText; }
    }

    function finishSearchBusy() {
        hideLoading();
        setSearchBusy(false);
    }

    function sameIdList(left, right) {
        if (!left || !right || left.length !== right.length) { return false; }
        for (var i = 0; i < left.length; i++) {
            if (String(left[i]) !== String(right[i])) { return false; }
        }
        return true;
    }

    function updateSearchPager() {
        // 页码控件永远只显示「已经渲染出来的那一页」。
        // 请求在途时保持上一页的页码，成功后由 onSearchResult 推进。
        var page = searchState.page || 1;
        var ind = $('search-page-ind');
        if (ind) { ind.textContent = '第 ' + page + ' 页'; }
        var prev = $('btn-prev');
        if (prev) {
            prev.disabled = searchState.loading || page <= 1;
        }
        var next = $('btn-next');
        if (next) {
            next.disabled = searchState.loading ||
                !searchState.ids.length ||
                (searchState.pageCount > 0 && page >= searchState.pageCount);
        }
        var dl = $('btn-dl-page-search');
        if (dl) {
            dl.disabled = searchState.loading || !searchState.ids.length;
        }
    }

    function restoreSearchPager() {
        // 搜索失败 / 取消：把页码退回上一次成功渲染的页，列表保持原样，
        // 避免「页码变成第 2 页、作品还是第 1 页」的假象。
        if (!searchState.active) {
            showSearchDiscover(true);
            return;
        }
        setSearchChrome(searchState.items.length > 0);
        updateSearchPager();
    }

    function startSearch(page) {
        if (searchState.loading) { return; }
        var type = searchState.type;
        var query = ($('search-query') ? $('search-query').value : '').trim();
        if (!query) {
            toast(type === 'ai' ? '请输入想看的类型描述' : '请输入搜索关键词');
            return;
        }
        page = Math.max(1, parseInt(page, 10) || 1);
        searchState.active = true;
        setStatus('搜索中', 'info');
        showSearchDiscover(false);
        // 已有结果时保留翻页条（按钮会被锁定），让用户看到当前页；
        // 首次搜索才收起，避免空页面占位。
        setSearchChrome(searchState.items.length > 0);
        var filterText = type === 'ai' ? '' :
            ('，排序=' + searchState.order + '/' + searchState.time +
             '，分类=' + searchState.category +
             (searchState.subCategory ? '/' + searchState.subCategory : '') +
             (searchState.year ?
                 '，日期=' + searchState.year +
                 (searchState.month ? '-' + searchState.month : '') : ''));
        log('开始搜索：类型=' + type + '，关键词=' + query +
            filterText + '，页码=' + page);
        var busyText = type === 'ai'
            ? 'AI 正在拆分关键词并搜索…（可能需要十几秒）'
            : '正在加载第 ' + page + ' 页…';
        searchState.seq = ++searchSeq;
        setSearchBusy(true, busyText);
        updateSearchPager();   // loading=true：翻页按钮锁定，页码保持上一页
        showLoading(busyText, {
            cancelLabel: '取消搜索',
            onCancel: cancelSearchWait
        });
        callNative({
            action: 'search', query: query, type: type, page: page,
            order: searchState.order, time: searchState.time,
            category: searchState.category,
            subCategory: searchState.subCategory || null,
            year: searchState.year ? parseInt(searchState.year, 10) : null,
            month: searchState.month ? parseInt(searchState.month, 10) : null,
            seq: searchState.seq
        });
    }

    function cancelSearchWait() {
        if (!searchState.loading) { return; }
        var seq = searchState.seq;
        searchState.seq = ++searchSeq;   // 迟到结果全部作废
        callNative({ action: 'cancelSearch', seq: seq });
        finishSearchBusy();
        restoreSearchPager();
        var info = $('search-info');
        if (info) {
            info.textContent = '已取消搜索，当前仍显示第 ' +
                (searchState.page || 1) + ' 页';
        }
        setStatus('已取消', 'warn');
        log('已取消搜索', 'WARN');
        toast('已取消搜索');
    }

    function onSearchError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(searchState.seq)) {
            return;   // 过期/已取消的搜索错误
        }
        var msg = (ev && ev.message) || '搜索失败，请稍后重试';
        finishSearchBusy();
        restoreSearchPager();
        var info = $('search-info');
        if (info) {
            info.classList.remove('hidden');
            info.textContent = searchState.items.length
                ? msg + '（当前仍显示第 ' + (searchState.page || 1) + ' 页）'
                : msg;
        }
        if (!searchState.items.length) {
            var box = $('result-list');
            if (box) {
                box.classList.remove('hidden');
                box.innerHTML = '<div class="empty">搜索失败，请重试</div>';
            }
        }
        setStatus('搜索失败', 'error');
        log('搜索失败：' + msg, 'ERROR');
        toast(msg);
    }

    function setActionsEnabled(enabled) {
        ['btn-search',
         'btn-dl-page-search', 'btn-ranking-download',
         'btn-detail-download', 'btn-detail-quick-download',
         'btn-detail-online']
            .forEach(function (id) {
                var el = $(id);
                if (el) { el.disabled = !enabled; }
            });
        // 圆环是唯一的下载取消入口：下载进行中必须可点，不能被全局禁用。
        var ringBtn = $('btn-download-ring');
        if (ringBtn) {
            ringBtn.disabled = !enabled && !downloadState.running;
        }
        // 详情页的「下载本子」依赖已查到的 ID
        updateDetailDownloadBtn();
        syncFeedHubChrome();
        // 搜索请求期间 / 下载期间不要被其它 ready 事件重新启用
        if (searchState.loading || downloadState.running) {
            var searchBtn = $('btn-search');
            if (searchBtn) { searchBtn.disabled = true; }
        }
    }

    // ------------------------------------------------------------------
    // Tab 切换
    // ------------------------------------------------------------------
    var pageReduceQuery = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    // 页面切换：只动画 opacity / transform，交给合成器；不使用模糊。
    function animatePageIn(page) {
        if (!page || !page.animate) { return; }
        if (pageReduceQuery && pageReduceQuery.matches) { return; }
        if (page.getAnimations) {
            page.getAnimations().forEach(function (anim) {
                if (anim.id === 'jm-page-in') { anim.cancel(); }
            });
        }
        var anim = page.animate(
            [
                { opacity: 0, transform: 'translate3d(0, 8px, 0)' },
                { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ],
            {
                duration: detailMotionDuration('--motion-page', 220),
                easing: (getComputedStyle(document.documentElement)
                    .getPropertyValue('--motion-spring-soft') || '').trim() ||
                    'cubic-bezier(.16, 1, .3, 1)',
                fill: 'both',
                id: 'jm-page-in'
            }
        );
        anim.onfinish = function () { anim.cancel(); };
    }

    var PAGES = ['home', 'oracle', 'download', 'search', 'ranking', 'detail',
                 'library', 'favorites', 'history', 'feed', 'profile',
                 'settings', 'log'];

    function switchTab(name) {
        var pageChanged = activeTab !== name;
        if (activeTab === 'detail' && name !== 'detail') {
            closeDetailSheetsImmediate();
        }
        if (activeTab === 'feed' && name !== 'feed') {
            var leavingStage = $('feed-stage');
            if (leavingStage) { feedState.scrollTop = leavingStage.scrollTop; }
        }
        if (activeTab && activeTab !== name) { previousTab = activeTab; }
        activeTab = name;
        PAGES.forEach(function (n) {
            $('page-' + n).classList.toggle('hidden', n !== name);
        });
        updateBottomNavActive();
        if (pageChanged) { animatePageIn($('page-' + name)); }
        if (name === 'search') {
            // 有结果看结果，没有结果看发现页（热搜 / 最近 / 推荐）
            if (searchState.active) { showSearchDiscover(false); }
            else { showSearchDiscover(true); }
        }
        if (name === 'library') { refreshLibrary(); }
        if (name === 'favorites') { refreshFavorites(); }
        if (name === 'history') { refreshHistory(); }
        if (name === 'feed') {
            ensureFeedHubTab();
        }
        if (name === 'home' && !homeState.loading) {
            if (!homeState.loaded) {
                loadHome();
            } else if (homeState.date && homeState.date !== todayKey()) {
                // 跨天后回到首页：强制刷新，保证日推按当天重算
                loadHome(true);
            }
        }
        if (name === 'ranking' && !rankingState.loaded && !rankingState.loading) {
            loadRanking(1);
        }
        if (name === 'profile') { enterProfilePage(); }
        if (name === 'settings') {
            refreshCacheInfo();
            loadInterestPreferences();
        }
    }

    function goBack(fallback) {
        var target = previousTab;
        if (!target || target === activeTab || target === 'detail') {
            target = fallback;
        }
        switchTab(target);
    }

    // ------------------------------------------------------------------
    // 事件入口（原生层调用）
    // ------------------------------------------------------------------
    window.jmOnEvent = function (raw) {
        var ev;
        try { ev = JSON.parse(raw); } catch (e) { log('事件解析失败: ' + raw, 'ERROR'); return; }

        switch (ev.kind) {
            case 'ready':      onReady(ev); break;
            case 'log':        log(ev.message, ev.level); break;
            case 'config':     applyConfig(ev.config); break;
            case 'downloadDirChanging': onDownloadDirChanging(ev); break;
            case 'downloadDirChanged': onDownloadDirChanged(ev); break;
            case 'downloadDirError': onDownloadDirError(ev); break;
            case 'downloadDirCancelled': onDownloadDirCancelled(); break;
            case 'downloadDirBusy': onDownloadDirBusy(ev); break;
            case 'downloadDirWarning': onDownloadDirWarning(ev); break;
            case 'downloadFolderBrowser': onDownloadFolderBrowser(ev); break;
            case 'downloadFolderError': onDownloadFolderError(ev); break;
            case 'search':     onSearchResult(ev); break;
            case 'searchError': onSearchError(ev); break;
            case 'discover':   renderDiscover(ev); break;
            case 'hotTags':    onHotTags(ev); break;
            case 'hotTagsError': onHotTagsError(ev); break;
            case 'searchHistoryCleared': onSearchHistoryCleared(); break;
            case 'ranking':    onRanking(ev); break;
            case 'rankingError': onRankingError(ev); break;
            case 'latest':     onLatest(ev); break;
            case 'latestError': onLatestError(ev); break;
            case 'weekCatalog': onWeekCatalog(ev); break;
            case 'weekCatalogError': onWeekCatalogError(ev); break;
            case 'week':       onWeek(ev); break;
            case 'weekError':  onWeekError(ev); break;
            case 'serialization': onSerialization(ev); break;
            case 'serializationError': onSerializationError(ev); break;
            case 'covers':     applyCovers(ev.covers); break;
            case 'detail':     onDetail(ev.data); break;
            case 'comments':   onComments(ev); break;
            case 'commentsError': onCommentsError(ev); break;
            case 'interestChanged': onInterestChanged(ev); break;
            case 'interestTags': onInterestTags(ev); break;
            case 'interestPreferences': renderInterestPreferences(ev); break;
            case 'imgProgress': onImgProgress(ev); break;
            case 'progress':   onProgress(ev); break;
            case 'downloadStarted': onDownloadStarted(ev); break;
            case 'downloadPaused': onDownloadPaused(ev); break;
            case 'downloadResumed': onDownloadResumed(ev); break;
            case 'downloadCancelling': onDownloadCancelling(ev); break;
            case 'downloadDone':    onDownloadDone(ev); break;
            case 'coverDownloaded': onCoverDownloaded(ev); break;
            case 'coverDownloadError': onCoverDownloadError(ev); break;
            case 'library':     onLibrary(ev); break;
            case 'migrationProgress': onMigrationProgress(ev); break;
            case 'migrationCopyDone': onMigrationCopyDone(ev); break;
            case 'migrationDone': onMigrationDone(ev); break;
            case 'favorites':   onFavorites(ev); break;
            case 'history':     onHistory(ev); break;
            case 'historyRemoved': onHistoryRemoved(ev); break;
            case 'historyCleared': onHistoryCleared(ev); break;
            case 'feed':        onFeed(ev); break;
            case 'feedError':   onFeedError(ev); break;
            case 'oracle':      onOracle(ev); break;
            case 'oracleModels': onOracleModels(ev); break;
            case 'oracleModelDetectError':
                onOracleModelDetectError(ev); break;
            case 'favoriteChanged': onFavoriteChanged(ev); break;
            case 'readerProgress': onReaderProgress(ev); break;
            case 'libraryDeletedMany': onLibraryDeletedMany(ev); break;
            case 'libraryImages': onLibraryImages(ev); break;
            case 'onlineImages': onOnlineImages(ev); break;
            case 'onlinePage': onOnlinePage(ev); break;
            case 'onlinePageError': onOnlinePageError(ev); break;
            case 'onlineDone': onOnlineDone(ev); break;
            case 'onlineError': onOnlineError(ev); break;
            case 'readProgress': onReadProgress(ev); break;
            case 'pdfProgress': onPdfProgress(ev); break;
            case 'cacheInfo':   onCacheInfo(ev); break;
            case 'cacheCleared': onCacheCleared(ev); break;
            case 'storageReport': onStorageReport(ev); break;
            case 'storageCleaned': onStorageCleaned(ev); break;
            case 'storageError': onStorageError(ev); break;
            case 'readerKey':
                readerStepFromVolume(ev.action === 'previous' ? -1 : 1);
                break;
            case 'home':       onHome(ev); break;
            case 'homeSection': onHomeSection(ev); break;
            case 'homeDone':   onHomeDone(ev); break;
            case 'homeMore':   onHomeMore(ev); break;
            case 'appLock':    onAppLock(ev); break;
            case 'authStatus': onAuthStatus(ev); break;
            case 'authError':  onAuthError(ev); break;
            case 'cloudResult': onCloudResult(ev); break;
            case 'cloudError':  onCloudError(ev); break;
            case 'libraryDeleted': onLibraryDeleted(ev); break;
            case 'libraryChanged':
                if (!$('page-library').classList.contains('hidden')) {
                    refreshLibrary();
                }
                break;
            case 'openFile':
                if (libraryState.openPending) {
                    libraryState.openPending = false;
                    libraryState.openId = '';
                    libraryState.openSeq = (libraryState.openSeq || 0) + 1;
                    hideLoading();
                }
                break;   // 由 Kotlin 层处理（调用系统应用）
            case 'renderPdf':   log('正在渲染 PDF…'); break;
            case 'fatal':      onFatal(ev); break;
            case 'error':
                if (libraryState.openPending) {
                    libraryState.openPending = false;
                    libraryState.openId = '';
                    libraryState.openSeq = (libraryState.openSeq || 0) + 1;
                    hideLoading();
                    setStatus('打开失败', 'error');
                    toast(ev.message || '打开本子失败');
                    break;
                }
                if (detailState.favoriteBusy) {
                    resetDetailFavoritePending();
                }
                if (migrationState.busy) {
                    onMigrationError(ev.message || '迁移失败');
                    break;
                }
                if (storageState.busy) {
                    onStorageError(ev);
                    break;
                }
                if (searchState.loading) {
                    onSearchError(ev);
                    break;
                }
                hideLoading();
                if (oracleState.busy) { onOracleError(ev.message || '未知错误'); }
                log(ev.message, 'ERROR');
                toast(ev.message);
                if (galleryState.online) { setGalleryChapterButton(); }
                if (homeState.loading) {
                    showHomeFailure();
                }
                break;
            default:           log('未知事件: ' + ev.kind, 'WARN');
        }
    };

    function onFatal(ev) {
        hideLoading();
        cancelHomeLoadingTimer();
        downloadState.ready = false;
        downloadState.running = false;
        rankingState.loading = false;
        homeState.loading = false;
        homeState.refreshHold = false;
        homeState.refreshSections = [];
        historyState.loading = false;
        feedState.loading = false;
        feedHubState.latest.loading = false;
        feedHubState.week.loading = false;
        feedHubState.week.catalogLoading = false;
        feedHubState.serial.loading = false;
        var homeBody = $('home-body');
        if (homeBody) {
            homeBody.innerHTML = '<div class="empty">初始化失败，无法加载推荐</div>';
        }
        releaseHomeRefreshAnchorIfIdle();
        setStatus('初始化失败', 'error');
        showBanner('Python 初始化失败，下载功能不可用。\n详细信息见【日志】页。');
        setActionsEnabled(false);
        String(ev.message || '').split('\n').forEach(function (line) {
            log(line, 'ERROR');
        });
    }

    function onReady(ev) {
        downloadState.ready = !!ev.ok;
        if (ev.ok) {
            var appVer = appVersionText();
            var appLabel = appVer ? 'JM-Aimlabs ' + appVer : 'JM-Aimlabs';
            setStatus('就绪', 'success');
            showBanner('');
            setActionsEnabled(true);
            log(appLabel + ' · jmcomic 就绪，版本=' + ev.version +
                '，HTTP 后端=' + (ev.postman || '?'), 'SUCCESS');
            var msgs = ev.messages || [];
            msgs.forEach(function (m) { log(m, 'WARN'); });
            $('env-status').textContent = appLabel + ' · jmcomic ' + ev.version +
                '（HTTP 后端：' + (ev.postman || '?') + '）';
        } else {
            setStatus('依赖不可用', 'error');
            showBanner('未检测到可用的 jmcomic，下载 / 搜索 / 查询已禁用。\n原因：' +
                (ev.messages || []).join('；'));
            setActionsEnabled(false);
            (ev.messages || []).forEach(function (m) { log(m, 'ERROR'); });
            $('env-status').textContent = 'jmcomic 不可用';
        }
        if (ev.config) { applyConfig(ev.config); }
        if (ev.downloadDir) { $('cfg-dir').value = ev.downloadDir; }
        if (downloadState.ready && !homeState.loaded) { loadHome(); }
        if (downloadState.ready &&
                !$('page-feed').classList.contains('hidden')) {
            ensureFeedHubTab();
        }
        if (downloadState.ready &&
                !$('page-search').classList.contains('hidden') &&
                !discoverState.loaded) {
            loadDiscover(false);
        }
        if (!$('page-ranking').classList.contains('hidden') && !rankingState.loaded) {
            loadRanking(1);
        }
        refreshAuthStatus();
    }

    function renderInterestPreferences(ev) {
        var box = $('avoid-tag-list');
        var clear = $('btn-clear-avoid-tags');
        if (!box) { return; }
        var tags = Array.isArray(ev && ev.tags) ? ev.tags : [];
        if (ev && (ev.operation === 'remove' || ev.operation === 'clear')) {
            homeState.loaded = false;
        }
        box.innerHTML = '';
        if (clear) { clear.classList.toggle('hidden', !tags.length); }
        if (!tags.length) {
            var empty = document.createElement('span');
            empty.className = 'hint';
            empty.textContent = '暂无已屏蔽标签';
            box.appendChild(empty);
            return;
        }
        tags.forEach(function (entry) {
            var tag = String((entry && entry.tag) || '').trim();
            if (!tag) { return; }
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'preference-tag';
            button.dataset.avoidTag = tag;
            button.setAttribute('aria-label', '恢复推荐标签 ' + tag);
            var label = document.createElement('span');
            label.textContent = tag;
            var remove = document.createElement('span');
            remove.className = 'preference-tag-remove';
            remove.setAttribute('aria-hidden', 'true');
            remove.textContent = '×';
            button.appendChild(label);
            if (Number(entry && entry.count) > 1) {
                var count = document.createElement('small');
                count.textContent = String(entry.count);
                button.appendChild(count);
            }
            button.appendChild(remove);
            box.appendChild(button);
        });
    }

    function loadInterestPreferences() {
        callNative({ action: 'interestPreferences' });
    }

    function setDownloadDirPickerBusy(busy) {
        downloadDirBusy = !!busy;
        var button = $('btn-choose-dir');
        if (button) {
            button.disabled = !!busy;
            button.textContent = busy ? '正在切换…' : '选择目录';
        }
        var openButton = $('btn-lib-open-dir');
        if (openButton) { openButton.disabled = !!busy; }
    }

    function onDownloadDirChanging(ev) {
        setDownloadDirPickerBusy(true);
        toast((ev && ev.message) || '正在切换下载目录…');
    }

    function onDownloadDirChanged(ev) {
        setDownloadDirPickerBusy(false);
        if (ev && ev.path) { $('cfg-dir').value = ev.path; }
        var banner = $('banner');
        if (banner && banner.textContent.includes('原下载目录当前无法访问')) {
            showBanner('');
        }
        toast(ev && ev.migrated
            ? '下载目录已切换，已有内容已迁移'
            : '下载目录已切换');
    }

    function onDownloadDirError(ev) {
        setDownloadDirPickerBusy(false);
        var message = (ev && ev.message) || '更改下载目录失败';
        log('更改下载目录失败：' + message, 'ERROR');
        toast(message);
    }

    function onDownloadDirCancelled() {
        setDownloadDirPickerBusy(false);
    }

    function onDownloadDirBusy(ev) {
        setDownloadDirPickerBusy(true);
        toast((ev && ev.message) || '正在迁移已有下载，请稍候');
    }

    function onDownloadDirWarning(ev) {
        var message = (ev && ev.message) ||
            '原下载目录当前无法访问，已临时使用应用专属目录。';
        showBanner(message);
        log(message, 'WARN');
        toast(message);
    }

    function formatFolderSize(bytes) {
        var size = Math.max(0, Number(bytes) || 0);
        if (size >= 1073741824) {
            return (size / 1073741824).toFixed(2) + ' GB';
        }
        if (size >= 1048576) {
            return (size / 1048576).toFixed(1) + ' MB';
        }
        if (size >= 1024) {
            return Math.round(size / 1024) + ' KB';
        }
        return size + ' B';
    }

    function closeDownloadFolderBrowser() {
        var wasOpen = folderBrowserState.open;
        folderBrowserState.open = false;
        folderBrowserState.relativePath = '';
        folderBrowserState.parentPath = '';
        folderBrowserState.path = '';
        folderBrowserState.entries = [];
        $('folder-browser').classList.add('hidden');
        $('folder-browser').setAttribute('aria-hidden', 'true');
        $('folder-list').innerHTML = '';
        if (wasOpen) {
            setMainContentInert(false);
            var restore = folderReturnFocus;
            folderReturnFocus = null;
            if (restore && restore.focus) {
                try { restore.focus({ preventScroll: true }); }
                catch (e) { try { restore.focus(); } catch (e2) {} }
            }
        }
    }

    function handleDownloadFolderBack() {
        if (!folderBrowserState.open) { return false; }
        if (folderBrowserState.relativePath) {
            if (window.Android &&
                    typeof window.Android.browseDownloadFolder === 'function') {
                window.Android.browseDownloadFolder(
                    folderBrowserState.parentPath || '');
            }
        } else {
            closeDownloadFolderBrowser();
        }
        return true;
    }

    function openDownloadFolderEntry(entry) {
        if (!entry || !entry.relativePath) { return; }
        if (entry.directory) {
            if (window.Android &&
                    typeof window.Android.browseDownloadFolder === 'function') {
                window.Android.browseDownloadFolder(entry.relativePath);
            } else {
                toast('当前环境无法继续浏览子目录');
            }
            return;
        }
        if (window.Android &&
                typeof window.Android.openDownloadFile === 'function') {
            window.Android.openDownloadFile(entry.relativePath);
        } else {
            toast('当前环境无法打开该文件');
        }
    }

    function onDownloadFolderBrowser(ev) {
        var entries = Array.isArray(ev && ev.entries) ? ev.entries : [];
        if (!folderBrowserState.open) {
            folderReturnFocus = document.activeElement;
            setMainContentInert(true);
        }
        folderBrowserState.open = true;
        folderBrowserState.relativePath =
            String((ev && ev.relativePath) || '');
        folderBrowserState.parentPath =
            String((ev && ev.parentPath) || '');
        folderBrowserState.path = String((ev && ev.path) || '');
        folderBrowserState.entries = entries;
        $('folder-path').textContent =
            folderBrowserState.path || '下载目录';
        $('folder-count').textContent = entries.length
            ? entries.length + ' 项'
            : '空目录';
        var list = $('folder-list');
        list.innerHTML = '';
        if (!entries.length) {
            var empty = document.createElement('div');
            empty.className = 'empty folder-empty';
            empty.textContent = '这个文件夹是空的';
            list.appendChild(empty);
        }
        entries.forEach(function (entry) {
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'folder-entry';
            var icon = document.createElement('span');
            icon.className = 'folder-entry-icon';
            icon.innerHTML = entry.directory
                ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3.8 6.5h6l1.8 2h8.6v9.8a1.4 1.4 0 0 1-1.4 1.4H5.2a1.4 1.4 0 0 1-1.4-1.4V6.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
            var main = document.createElement('span');
            main.className = 'folder-entry-main';
            var name = document.createElement('span');
            name.className = 'folder-entry-name';
            name.textContent = entry.name || '';
            var meta = document.createElement('span');
            meta.className = 'folder-entry-meta';
            meta.textContent = entry.directory
                ? '文件夹'
                : formatFolderSize(entry.size);
            main.appendChild(name);
            main.appendChild(meta);
            row.appendChild(icon);
            row.appendChild(main);
            row.addEventListener('click', function () {
                openDownloadFolderEntry(entry);
            });
            list.appendChild(row);
        });
        $('folder-browser').setAttribute('aria-hidden', 'false');
        $('folder-browser').classList.remove('hidden');
        focusWhenVisible($('btn-folder-back'));
    }

    function onDownloadFolderError(ev) {
        closeDownloadFolderBrowser();
        toast((ev && ev.message) || '下载目录不存在或不可访问');
    }

    function askOpenDownloadFolder() {
        if (downloadDirBusy) {
            toast('正在迁移已有下载，请稍候');
            return;
        }
        var path = ($('cfg-dir') && $('cfg-dir').value) || '当前下载目录';
        var message = '前往下载文件夹？\n\n即将前往：\n' + path;
        if (/\/Android\/data\/|\/data\/user\//.test(path)) {
            var match = path.match(/^(.*?)\/Android\/data\//);
            var publicPath = (match && match[1]
                ? match[1]
                : '/storage/emulated/0') + '/Download/JMComic';
            message = '前往下载文件夹？\n\n' +
                '当前文件夹在应用专属目录，系统文件管理器无法进入。\n\n' +
                '点击“前往”后，将把已有内容迁移到：\n' + publicPath +
                '\n\n首次操作需允许“所有文件访问”，完成后直接打开系统文件管理器。';
        }
        showConfirm(
            message,
            '前往',
            function () {
                if (window.Android &&
                        typeof window.Android.openDownloadFolder === 'function') {
                    window.Android.openDownloadFolder();
                } else {
                    callNative({ action: 'openDir' });
                }
            },
            false,
            $('btn-lib-open-dir')
        );
    }

    function applyConfig(cfg) {
        if (!cfg) { return; }
        if (cfg.download_dir) { $('cfg-dir').value = cfg.download_dir; }
        if (cfg.export_mode)  { $('cfg-export').value = cfg.export_mode; }
        if (cfg.image_suffix) { $('cfg-suffix').value = cfg.image_suffix; }
        if (cfg.save_cover_file !== undefined) {
            $('cfg-save-cover').checked = !!cfg.save_cover_file;
        }
        if (cfg.detail_cover_long_press !== undefined) {
            $('cfg-detail-cover-long-press').checked =
                !!cfg.detail_cover_long_press;
            setDetailCoverLongPressEnabled(!!cfg.detail_cover_long_press);
        }
        if (cfg.metadata_comicinfo !== undefined) {
            $('cfg-meta-comicinfo').checked = !!cfg.metadata_comicinfo;
        }
        if (cfg.metadata_calibre !== undefined) {
            $('cfg-meta-calibre').checked = !!cfg.metadata_calibre;
        }
        if (cfg.client_impl)  { $('cfg-client').value = cfg.client_impl; }
        if (cfg.delete_images_after_export !== undefined) {
            $('cfg-cleanup').checked = !!cfg.delete_images_after_export;
        }
        if (cfg.normalize_zh) {
            $('cfg-zh').value = (cfg.normalize_zh === 'none' || cfg.normalize_zh === '') ?
                'none' : cfg.normalize_zh;
        }
        if (cfg.retry_times !== undefined) { $('cfg-retry').value = cfg.retry_times; }
        if (cfg.photo_thread !== undefined) { $('cfg-photo').value = cfg.photo_thread; }
        if (cfg.image_thread !== undefined) { $('cfg-image').value = cfg.image_thread; }
        if (cfg.oracle_api_base !== undefined) {
            $('cfg-agent-base').value = cfg.oracle_api_base || '';
        }
        if (cfg.oracle_api_model !== undefined) {
            $('cfg-agent-model').value = cfg.oracle_api_model || '';
        }
        if (cfg.oracle_api_key_set !== undefined) {
            var agentKeySet = !!cfg.oracle_api_key_set;
            oracleState.apiKeyStored = agentKeySet;
            oracleState.apiConfigured = !!cfg.oracle_api_configured;
            var agentState = $('cfg-agent-key-state');
            if (agentState) {
                if (oracleState.apiConfigured) {
                    agentState.textContent = 'Agent 已就绪；API Key 已保存在本机安全存储。';
                } else if (agentKeySet) {
                    agentState.textContent = 'API Key 已保存；填写 API 地址和模型后启用 Agent。';
                } else {
                    agentState.textContent = '尚未保存 API Key；当前使用本地严格检索。';
                }
            }
            $('cfg-agent-key').value = '';
            var detectBtn = $('btn-agent-model-detect');
            if (detectBtn) {
                detectBtn.disabled = false;
                detectBtn.textContent = '识别模型';
            }
        }
        if (Array.isArray(cfg.bottom_tabs)) {
            navConfig.bottom = sanitizeNavList(
                cfg.bottom_tabs, BOTTOM_CHOICES, ['feed', 'profile'],
                { settings: 'profile' });
            renderBottomNav();
        }
        if (Array.isArray(cfg.quick_icons)) {
            navConfig.quick = sanitizeNavList(
                cfg.quick_icons, QUICK_CHOICES, 'all');
            renderQuickIcons();
        }
        if (cfg.reader_mode) {
            var rm = String(cfg.reader_mode);
            navConfig.readerMode =
                (rm === 'swipe' || rm === 'tap') ? rm : 'both';
        }
        if (cfg.long_scroll !== undefined) {
            navConfig.longScroll = !!cfg.long_scroll;
        } else if (cfg.split_long !== undefined) {
            // 旧配置：没有 long_scroll 时默认启用上下滚动阅读
            navConfig.longScroll = true;
        }
        if (!readerSettingsPersistTimer) {
            if (cfg.reader_layout !== undefined) {
                navConfig.readerLayout =
                    String(cfg.reader_layout) === 'dual' ? 'dual' : 'single';
            }
            if (cfg.reader_rtl !== undefined) {
                navConfig.readerRtl = !!cfg.reader_rtl;
            }
            if (cfg.reader_brightness !== undefined) {
                var brightness = Number(cfg.reader_brightness);
                navConfig.readerBrightness =
                    (!isFinite(brightness) || brightness < 0) ?
                        -1 : Math.max(0.05, Math.min(1, brightness));
            }
            if (cfg.reader_orientation !== undefined) {
                var orientation = String(cfg.reader_orientation || 'auto');
                navConfig.readerOrientation =
                    (orientation === 'portrait' || orientation === 'landscape') ?
                        orientation : 'auto';
            }
            if (cfg.reader_volume_keys !== undefined) {
                navConfig.readerVolumeKeys = !!cfg.reader_volume_keys;
            }
        }
        syncNavSettings();
        if (!$('gallery').classList.contains('hidden') &&
                galleryState.display !== 'scroll') {
            galleryState.index = galleryAlignIndex(galleryState.index);
            renderGallery();
        }
        // 程序化改 value 不会触发 change：同步所有主题化下拉的显示文本
        refreshAllPickers();
    }

    function setAgentModelDetectBusy(busy) {
        var button = $('btn-agent-model-detect');
        if (!button) { return; }
        button.disabled = !!busy;
        button.textContent = busy ? '正在识别…' : '识别模型';
    }

    function onOracleModels(ev) {
        setAgentModelDetectBusy(false);
        var models = Array.isArray(ev.models) ? ev.models.filter(function (item) {
            return !!String(item || '').trim();
        }) : [];
        var datalist = $('cfg-agent-models');
        if (datalist) {
            datalist.innerHTML = '';
            models.forEach(function (name) {
                var option = document.createElement('option');
                option.value = String(name);
                datalist.appendChild(option);
            });
        }
        var input = $('cfg-agent-model');
        var current = input ? input.value.trim() : '';
        var chosen = models.indexOf(current) >= 0 ? current :
            (ev.recommended || models[0] || '');
        if (input && chosen) { input.value = chosen; }
        $('cfg-agent-key-state').textContent = models.length ?
            ('已识别 ' + models.length + ' 个模型；当前选择：' + (chosen || '未选择')) :
            '接口未返回可用模型，请手动填写。';
    }

    function onOracleModelDetectError(ev) {
        setAgentModelDetectBusy(false);
        $('cfg-agent-key-state').textContent =
            '模型识别失败：' + String((ev && ev.message) || '未知错误');
    }

    // ------------------------------------------------------------------
    // 封面 / 结果行（搜索与排行榜共用）
    // ------------------------------------------------------------------
    function makeCover(it) {
        var box = document.createElement('div');
        box.className = 'result-cover';
        var ph = document.createElement('span');
        ph.textContent = 'JM';
        box.appendChild(ph);
        var img = document.createElement('img');
        img.alt = '';
        img.dataset.coverAid = String(it.id || '');
        img.onload = function () {
            img.classList.add('loaded');
            ph.style.display = 'none';
        };
        img.onerror = function () { img.classList.remove('loaded'); };
        box.appendChild(img);
        var rel = it.coverUrl || coverCache[String(it.id || '')];
        if (rel) { img.src = LIB_BASE + rel; }
        return box;
    }

    function makeResultRow(it, idx, rankText) {
        var row = document.createElement('div');
        row.className = 'list-item';
        if (rankText !== null && rankText !== undefined) {
            var rank = document.createElement('span');
            rank.className = 'rank-badge r' + Math.min(3, idx + 1);
            rank.textContent = rankText;
            row.appendChild(rank);
        }
        row.appendChild(makeCover(it));
        var main = document.createElement('div');
        main.className = 'result-main';
        var title = document.createElement('div');
        title.className = 'result-title';
        title.textContent = it.title || ('JM' + it.id);
        var meta = document.createElement('div');
        meta.className = 'result-meta';
        var bits = ['JM' + it.id];
        if (it.tags && it.tags.length) {
            bits.push(it.tags.slice(0, 6).join(' / '));
        }
        meta.textContent = bits.join(' · ');
        main.appendChild(title);
        main.appendChild(meta);
        row.appendChild(main);
        row.insertAdjacentHTML('beforeend', CHEVRON);
        row.addEventListener('click', function () { openDetail(it.id); });
        return row;
    }

    function applyCovers(covers) {
        if (!covers) { return; }
        Object.keys(covers).forEach(function (aid) {
            var rel = covers[aid];
            if (!rel) { return; }
            var key = String(aid);
            coverCache[key] = rel;
            // 把封面地址写回状态：进入/退出管理模式会重新渲染书架，
            // 如果只更新 DOM，下一次渲染又会变回无封面的占位图。
            libraryState.items.forEach(function (it) {
                if (String(it.id) === key && !it.coverUrl) { it.coverUrl = rel; }
            });
            favoritesState.items.forEach(function (it) {
                if (String(it.id) === key && !it.coverUrl) { it.coverUrl = rel; }
            });
            historyState.items.forEach(function (it) {
                if (String(it.id) === key && !it.coverUrl) { it.coverUrl = rel; }
            });
            feedState.items.forEach(function (it) {
                if (String(it.id) === key && !it.coverUrl) { it.coverUrl = rel; }
            });
        [feedHubState.latest.items, feedHubState.week.items,
         feedHubState.serial.items].forEach(function (items) {
            (items || []).forEach(function (it) {
                if (String(it.id) === key && !it.coverUrl) {
                    it.coverUrl = rel;
                }
            });
        });
        [cloudState.favorites.items, cloudState.watch.items,
         cloudState.tracking.items].forEach(function (items) {
            (items || []).forEach(function (it) {
                if (String(it.id) === key && !it.coverUrl) {
                    it.coverUrl = rel;
                }
            });
        });
        var imgs = document.querySelectorAll(
                'img[data-cover-aid="' + String(aid) + '"]');
            Array.prototype.forEach.call(imgs, function (img) {
                img.classList.remove('loaded');
                img.src = LIB_BASE + rel + '?t=' + Date.now();
            });
        });
    }

    // ------------------------------------------------------------------
    // 详情（列表行单击 → 详情页）
    // ------------------------------------------------------------------
    function openDetail(id) {
        closeDetailSheetsImmediate();
        // 记录来源页，详情页左上角返回 / 系统返回都回到这里
        if (activeTab && activeTab !== 'detail') {
            detailState.fromTab = activeTab;
        } else if (!detailState.fromTab) {
            detailState.fromTab = 'download';
        }
        detailState.id = String(id || '');
        resetDetailCoverDownload();
        detailState.data = null;
        detailState.favorite = false;
        detailState.interest = '';
        detailState.favoriteBusy = false;
        detailState.favoritePendingId = '';
        detailState.comments = { page: 0, items: [], loading: false,
                                 requested: false, reloadQueued: false,
                                 error: false };
        detailState.cloud = { tracked: false, known: false, liked: false,
                              cloudFavoriteAdded: false, error: false,
                              replyTo: '', replyName: '' };
        detailState.seq = ++detailSeq;
        resetDetailActionAnimations();
        renderDetailCloudAccess();
        // 立即清掉上一本的封面/文字，避免加载期间还显示上一个本子
        var coverWrap = $('detail-cover-wrap');
        var coverImg = $('detail-cover');
        if (coverWrap && coverImg) {
            coverWrap.classList.remove('hidden');
            coverImg.classList.remove('loaded');
            coverImg.dataset.coverAid = String(id || '');
            coverImg.removeAttribute('src');
        }
        var detailText = $('detail-text');
        if (detailText) { detailText.textContent = ''; }
        var titleEl = $('detail-title');
        if (titleEl) { titleEl.textContent = '正在加载本子信息…'; }
        var metaEl = $('detail-meta');
        if (metaEl) { metaEl.textContent = ''; }
        ['detail-authors', 'detail-tags'].forEach(function (key) {
            var el = $(key);
            if (el) { el.innerHTML = ''; }
        });
        var descEl = $('detail-desc');
        if (descEl) {
            descEl.classList.add('hidden');
            descEl.textContent = '';
        }
        ['detail-chapters-wrap', 'detail-related-wrap'].forEach(function (id) {
            var section = $(id);
            if (section) { section.classList.add('hidden'); }
        });
        ['detail-chapter-list', 'detail-related-list'].forEach(function (id) {
            var list = $(id);
            if (list) { list.textContent = ''; }
        });
        var chaptersSummary = $('detail-chapters-summary');
        if (chaptersSummary) { chaptersSummary.textContent = ''; }
        var more = $('detail-more');
        if (more) { more.classList.add('hidden'); }
        var countEl = $('detail-comment-count');
        if (countEl) { countEl.textContent = ''; }
        var listEl = $('detail-comment-list');
        if (listEl) {
            listEl.textContent = '';
        }
        var commentInput = $('detail-comment-input');
        if (commentInput) { commentInput.value = ''; }
        var commentSpoiler = $('detail-comment-spoiler');
        if (commentSpoiler) { commentSpoiler.checked = false; }
        var commentComposeInfo = $('detail-comment-compose-info');
        if (commentComposeInfo) {
            commentComposeInfo.textContent = '';
            commentComposeInfo.classList.remove('error');
        }
        syncDetailCommentInputHeight();
        var moreWrap = $('detail-comment-more-wrap');
        if (moreWrap) { moreWrap.classList.add('hidden'); }
        setDetailCommentRefreshState('刷新评论', true, false, false);
        var cbtn = $('btn-detail-comments');
        if (cbtn) {
            cbtn.disabled = true;
            cbtn.setAttribute('aria-expanded', 'false');
            cbtn.setAttribute('aria-label', '打开评论');
        }
        var moreBtn = $('btn-detail-more');
        if (moreBtn) {
            moreBtn.disabled = true;
            moreBtn.setAttribute('aria-expanded', 'false');
        }
        var cinfo = $('detail-comment-info');
        if (cinfo) { cinfo.textContent = ''; }
        var commentScroll = $('detail-comment-scroll');
        if (commentScroll) { commentScroll.scrollTop = 0; }
        updateDetailInterestButtons();
        switchTab('detail');
        updateDetailDownloadBtn();
        setStatus('查询中', 'info');
        showLoading('正在查询详情…', {
            cancelLabel: '取消加载',
            onCancel: cancelDetailWait
        });
        callNative({ action: 'detail', id: detailState.id, seq: detailState.seq });
    }

    function cancelDetailWait() {
        detailState.seq = ++detailSeq;   // 作废本次请求的迟到结果
        var detailText = $('detail-text');
        if (detailText) { detailText.textContent = '已取消加载详情'; }
        setStatus('已取消', 'warn');
        log('已取消详情加载', 'WARN');
        toast('已取消加载');
    }

    // 系统返回键：先关阅读器/弹窗，再从详情回到来源页，其他页回下载页；
    // 最后才允许 Kotlin 退出 Activity。
    window.jmHandleBack = function () {
        try {
            if (pickerState.overlay) {
                closePicker();
                return true;
            }
            if (readerSettingsState.open) {
                closeReaderSettings(true);
                return true;
            }
            if (!$('gallery').classList.contains('hidden')) {
                closeGallery();
                return true;
            }
            if (libraryState.sheetOpen) {
                closeLibraryActionSheet(false, true);
                return true;
            }
            if (folderBrowserState.open) {
                handleDownloadFolderBack();
                return true;
            }
            if (!$('modal').classList.contains('hidden')) {
                libraryState.pendingDelete = null;
                libraryState.pendingBatch = null;
                closeConfirm();
                return true;
            }
            if (homeInterestState.open) {
                if (homeInterestState.step === 'dislike') {
                    showHomeInterestStep('main');
                } else {
                    closeHomeInterestSheet(true, false);
                }
                return true;
            }
            if (detailState.sheet.commentOpen) {
                closeDetailCommentSheet(true, false);
                return true;
            }
            if (detailState.sheet.moreOpen) {
                closeDetailMorePanel(true, false);
                return true;
            }
            if (activeTab === 'search' && searchState.active) {
                // 退出结果视图，回到热搜 / 最近搜索 / 推荐
                searchState.active = false;
                showSearchDiscover(true);
                return true;
            }
            if (activeTab === 'search') {
                goBack('home');
                return true;
            }
            if (activeTab === 'detail') {
                switchTab(detailState.fromTab || 'download');
                return true;
            }
            if (activeTab === 'favorites') {
                goBack('library');
                return true;
            }
            if (activeTab === 'history') {
                goBack('feed');
                return true;
            }
            if (activeTab === 'feed') {
                if (feedHubState.tab !== 'feed') {
                    setFeedHubTab('feed');
                } else {
                    goBack('home');
                }
                return true;
            }
            if (activeTab === 'log') {
                goBack('settings');
                return true;
            }
            if (activeTab === 'settings') {
                switchTab('profile');
                return true;
            }
            if (activeTab === 'oracle') {
                switchTab('home');
                return true;
            }
            if (activeTab && activeTab !== 'download') {
                switchTab('download');
                return true;
            }
        } catch (e) {
            // fall through → 让原生层退出
        }
        return false;
    };

    function updateDetailDownloadBtn() {
        // 下载进行中时 setActionsEnabled(false) 会禁用详情按钮，但它随后
        // 会调用本函数；这里必须把 running 也算进去，否则按钮会被重新启用。
        var enabled = !!(downloadState.ready && detailState.id &&
                         !downloadState.running);
        var btn = $('btn-detail-download');
        if (btn) { btn.disabled = !enabled; }
        var quick = $('btn-detail-quick-download');
        if (quick) { quick.disabled = !enabled; }
        var online = $('btn-detail-online');
        if (online) { online.disabled = !enabled; }
        Array.prototype.forEach.call(
            document.querySelectorAll('.detail-chapter-download'),
            function (chapterButton) {
                chapterButton.disabled = !enabled ||
                    !chapterButton.dataset.photoId;
            });
        updateDetailFavoriteBtn();
    }

    function updateDetailFavoriteBtn() {
        var btn = $('btn-detail-favorite');
        if (!btn) { return; }
        var hasId = !!detailState.id;
        var animating = btn.classList.contains('is-favorite-pressing') ||
            btn.classList.contains('is-favorite-success') ||
            btn.classList.contains('is-favorite-cancel');
        btn.disabled = !hasId || detailState.favoriteBusy || animating;
        btn.classList.toggle('fav-active', !!detailState.favorite);
        btn.setAttribute('aria-pressed', detailState.favorite ? 'true' : 'false');
        btn.setAttribute('aria-label', detailState.favorite
            ? '本地收藏，已收藏' : '本地收藏，未收藏');
        btn.title = detailState.favorite ? '取消本地收藏' : '本地收藏';
    }

    // ------------------------------------------------------------------
    // 搜索
    // ------------------------------------------------------------------
    function onSearchResult(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(searchState.seq)) {
            return;   // 已取消/过期的搜索，不要再改界面
        }
        var oldPage = searchState.page || 1;
        var oldIds = (searchState.ids || []).slice();
        var nextItems = ev.items || [];
        var nextIds = nextItems.map(function (it) { return it.id; });
        var requestedPage = Math.max(1, parseInt(ev.page, 10) || 1);
        // 某些接口在总页数未知时会把越界页折叠回第 1 页。连续两页返回
        // 完全相同的作品列表时，把它视为末页，绝不能用请求页码冒充实际页。
        if (oldIds.length && requestedPage > oldPage &&
                sameIdList(oldIds, nextIds) &&
                !(ev.pageCount > 0 && requestedPage <= ev.pageCount)) {
            finishSearchBusy();
            searchState.pageCount = oldPage;
            updateSearchPager();
            var lastInfo = $('search-info');
            if (lastInfo) {
                lastInfo.classList.remove('hidden');
                lastInfo.textContent =
                    '已经是最后一页，当前仍显示第 ' + oldPage + ' 页';
            }
            setStatus('已经是最后一页', 'warn');
            log('服务器重复返回第 ' + oldPage + ' 页，已停止翻页', 'WARN');
            toast('已经是最后一页');
            return;
        }
        finishSearchBusy();
        searchState.items = nextItems;
        searchState.ids = nextIds;
        searchState.page = requestedPage;
        searchState.pageCount = ev.pageCount || 0;
        if (ev.searchType) { setSearchType(ev.searchType); }
        if (ev.order) { searchState.order = ev.order; }
        if (ev.time) { searchState.time = ev.time; }
        if (ev.category !== undefined) {
            searchState.category = String(ev.category);
        }
        if (ev.subCategory !== undefined) {
            searchState.subCategory = ev.subCategory || '';
        }
        if (ev.year !== undefined) {
            searchState.year = (ev.year === null || ev.year === undefined) ?
                '' : String(ev.year);
        }
        if (ev.month !== undefined) {
            searchState.month = (ev.month === null || ev.month === undefined) ?
                '' : String(ev.month);
        }
        populateSearchSubcategories(false);
        syncSearchFilterChips();
        searchState.active = true;
        discoverState.loaded = false;   // 最近搜索已变化，下次回发现页重拉
        showSearchDiscover(false);
        updateSearchPager();

        var box = $('result-list');
        box.innerHTML = '';
        box.classList.remove('hidden');
        var infoEl = $('search-info');
        if (infoEl) { infoEl.classList.remove('hidden'); }
        setSearchChrome(searchState.items.length > 0);

        if (!searchState.items.length) {
            var emptyMsg = '没有搜索到结果（换个关键词或页码试试）';
            if (ev.ai && ev.ai.description) {
                emptyMsg += ' · ' + ev.ai.description;
            }
            if (infoEl) { infoEl.textContent = emptyMsg; }
            box.innerHTML = '<div class="empty">暂无结果</div>';
            setStatus('无结果', 'warn');
            return;
        }

        var info = '第 ' + searchState.page + ' 页 · 本页 ' +
            searchState.items.length + ' 条';
        if (ev.total) { info += ' · 共 ' + ev.total + ' 条'; }
        if (ev.query) { info = '「' + ev.query + '」 ' + info; }
        if (ev.ai && ev.ai.description) {
            info += ' · ' + ev.ai.description;
        }
        if (infoEl) { infoEl.textContent = info; }
        if (ev.ai) {
            log(ev.ai.description || 'AI 搜索完成', 'INFO');
        }

        searchState.items.forEach(function (it, idx) {
            box.appendChild(makeResultRow(it, idx, null));
        });

        setStatus('搜索完成', 'success');
        log('搜索完成：本页 ' + searchState.items.length +
            ' 条（第 ' + searchState.page + ' 页）', 'SUCCESS');
    }

    // ------------------------------------------------------------------
    // 排行榜（懂车帝式列表：名次 + 封面 + 信息，单击进详情）
    // ------------------------------------------------------------------
    function loadRanking(page) {
        if (!downloadState.ready) {
            $('ranking-info').textContent = '等待 jmcomic 初始化…';
            return;
        }
        // 不阻止并发：切换日/周/月或分类时用 seq 作废旧请求，最新请求胜出。
        // 旧代码在 loading 时直接 return，切换后的标签会配上旧榜单的数据。
        var p = Math.max(1, parseInt(page, 10) || 1);
        rankingState.loading = true;
        rankingState.seq = (rankingState.seq || 0) + 1;
        $('ranking-info').textContent = '正在加载排行榜…';
        $('btn-ranking-prev').disabled = true;
        $('btn-ranking-next').disabled = true;
        $('btn-ranking-download').disabled = true;
        callNative({
            action: 'ranking', kind: rankingState.kind,
            category: rankingState.category, page: p,
            seq: rankingState.seq
        });
    }

    function onRanking(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(rankingState.seq)) {
            return;   // 已被更新的日/周/月或分类请求取代
        }
        var oldPage = rankingState.page || 1;
        var oldIds = (rankingState.ids || []).slice();
        var nextItems = ev.items || [];
        var nextIds = nextItems.map(function (it) { return it.id; });
        var requestedPage = Math.max(1, parseInt(ev.page, 10) || 1);
        if (oldIds.length && requestedPage > oldPage &&
                sameIdList(oldIds, nextIds) &&
                !(ev.pageCount > 0 && requestedPage <= ev.pageCount)) {
            rankingState.loading = false;
            rankingState.pageCount = oldPage;
            $('ranking-info').textContent =
                '已经是最后一页，当前仍显示第 ' + oldPage + ' 页';
            $('ranking-page-ind').textContent = '第 ' + oldPage + ' 页';
            $('btn-ranking-prev').disabled = oldPage <= 1;
            $('btn-ranking-next').disabled = true;
            $('btn-ranking-download').disabled = !rankingState.ids.length;
            setStatus('已经是最后一页', 'warn');
            log('排行榜重复返回第 ' + oldPage + ' 页，已停止翻页', 'WARN');
            toast('已经是最后一页');
            return;
        }
        rankingState.loading = false;
        rankingState.loaded = true;
        if (ev.rankingKind) { rankingState.kind = String(ev.rankingKind); }
        if (ev.category !== undefined) {
            rankingState.category = String(ev.category);
        }
        rankingState.items = nextItems;
        rankingState.ids = nextIds;
        rankingState.page = requestedPage;
        rankingState.pageCount = ev.pageCount || 0;

        var box = $('ranking-list');
        box.innerHTML = '';
        if (!rankingState.items.length) {
            box.innerHTML = '<div class="empty">暂无榜单数据</div>';
        } else {
            rankingState.items.forEach(function (it, idx) {
                box.appendChild(makeResultRow(
                    it, idx,
                    String(idx + 1).padStart(2, '0')));
            });
        }

        var info = '第 ' + rankingState.page + ' 页 · 本页 ' +
            rankingState.items.length + ' 条';
        if (ev.total) { info += ' · 共 ' + ev.total + ' 条'; }
        $('ranking-info').textContent = info;
        $('ranking-page-ind').textContent = '第 ' + rankingState.page + ' 页';
        $('btn-ranking-prev').disabled = rankingState.page <= 1;
        $('btn-ranking-next').disabled = rankingState.pageCount > 0 &&
            rankingState.page >= rankingState.pageCount;
        $('btn-ranking-download').disabled = !rankingState.ids.length;
        setStatus('排行榜已加载', 'success');
        log('排行榜已加载：' + rankingState.kind + '，第 ' +
            rankingState.page + ' 页，' + rankingState.items.length + ' 条', 'SUCCESS');
    }

    function onRankingError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(rankingState.seq)) {
            return;   // 旧请求的错误，忽略
        }
        rankingState.loading = false;
        var msg = (ev && ev.message) || '排行榜加载失败';
        var hasItems = rankingState.items.length > 0;
        var page = rankingState.page || 1;
        var info = $('ranking-info');
        if (info) {
            info.textContent = hasItems
                ? msg + '（当前仍显示第 ' + page + ' 页）'
                : msg + '（点日/周/月或分类重试）';
        }
        // 失败时不推进页码：按钮继续对应上一次成功渲染的那一页。
        $('ranking-page-ind').textContent = '第 ' + page + ' 页';
        $('btn-ranking-prev').disabled = !hasItems || page <= 1;
        $('btn-ranking-next').disabled = !hasItems ||
            (rankingState.pageCount > 0 && page >= rankingState.pageCount);
        $('btn-ranking-download').disabled = !hasItems;
        setStatus('排行榜加载失败', 'error');
        log('排行榜加载失败：' + msg, 'ERROR');
    }

    // ------------------------------------------------------------------
    // 发现子页：最新更新 / 每周必看 / 每周连载
    // ------------------------------------------------------------------
    function feedHubInfo(tab, text) {
        var el = $(tab + '-info');
        if (el) { el.textContent = text; }
    }

    function feedHubSetEmpty(tab, text) {
        var box = $(tab + '-list');
        if (!box) { return; }
        box.innerHTML = '';
        var empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = text;
        box.appendChild(empty);
    }

    function feedHubRenderList(tab, items) {
        var box = $(tab + '-list');
        if (!box) { return; }
        box.innerHTML = '';
        if (!items.length) {
            feedHubSetEmpty(tab, '暂无内容');
            return;
        }
        items.forEach(function (it, idx) {
            box.appendChild(makeResultRow(it, idx, null));
        });
    }

    function feedHubActiveIds() {
        var tab = feedHubState.tab;
        if (tab === 'feed') { return []; }
        var st = feedHubState[tab];
        return st && st.ids ? st.ids.slice() : [];
    }

    function syncFeedHubChrome() {
        var isFeed = feedHubState.tab === 'feed';
        var hist = $('btn-feed-history');
        if (hist) { hist.classList.toggle('hidden', !isFeed); }
        var refresh = $('btn-feed-refresh');
        if (refresh) { refresh.textContent = isFeed ? '换一批' : '刷新'; }
        var dl = $('btn-feed-download');
        if (dl) {
            dl.classList.toggle('hidden', isFeed);
            dl.disabled = isFeed || !downloadState.ready ||
                downloadState.running || !feedHubActiveIds().length;
        }
    }

    function updateFeedHubPager(tab) {
        var st = feedHubState[tab];
        if (!st) { return; }
        var page = st.page || 1;
        var ind = $(tab + '-page-ind');
        if (ind) { ind.textContent = '第 ' + page + ' 页'; }
        var prev = $('btn-' + tab + '-prev');
        if (prev) { prev.disabled = st.loading || page <= 1; }
        var next = $('btn-' + tab + '-next');
        if (next) {
            next.disabled = st.loading || !st.ids.length ||
                (st.pageCount > 0 && page >= st.pageCount);
        }
        syncFeedHubChrome();
    }

    function feedHubShowWaiting(tab) {
        if (downloadState.ready) { return false; }
        feedHubInfo(tab, '等待 jmcomic 初始化…');
        feedHubSetEmpty(tab, '等待 jmcomic 初始化…');
        updateFeedHubPager(tab);
        return true;
    }

    function feedHubLoading(tab, text) {
        var st = feedHubState[tab];
        if (!st) { return; }
        feedHubInfo(tab, text);
        if (!st.items.length) {
            feedHubSetEmpty(tab, text);
        }
        updateFeedHubPager(tab);
    }

    function feedHubOnSuccess(tab, ev) {
        var st = feedHubState[tab];
        var items = ev.items || [];
        st.items = items;
        st.ids = items.map(function (it) { return it.id; });
        st.page = Math.max(1, parseInt(ev.page, 10) || st.page || 1);
        st.pageCount = ev.pageCount || 0;
        st.loading = false;
        st.loaded = true;
        feedHubRenderList(tab, items);
        var info = '第 ' + st.page + ' 页 · 本页 ' + items.length + ' 条';
        if (ev.total) { info += ' · 共 ' + ev.total + ' 条'; }
        feedHubInfo(tab, FEED_HUB_LABELS[tab] + ' · ' + info);
        updateFeedHubPager(tab);
        if (!items.length) {
            setStatus('暂无内容', 'warn');
        } else {
            setStatus(FEED_HUB_LABELS[tab] + '已加载', 'success');
        }
        log(FEED_HUB_LABELS[tab] + '已加载：第 ' + st.page + ' 页，' +
            items.length + ' 条', 'SUCCESS');
    }

    function feedHubOnError(tab, ev) {
        var st = feedHubState[tab];
        st.loading = false;
        var msg = (ev && ev.message) ||
            (FEED_HUB_LABELS[tab] + '加载失败');
        var hasItems = st.items.length > 0;
        feedHubInfo(tab, hasItems
            ? msg + '（当前仍显示第 ' + st.page + ' 页）'
            : msg + '（点右上角刷新重试）');
        if (!hasItems) {
            feedHubSetEmpty(tab, '加载失败，点右上角刷新重试');
        }
        updateFeedHubPager(tab);
        setStatus(FEED_HUB_LABELS[tab] + '加载失败', 'error');
        log(FEED_HUB_LABELS[tab] + '加载失败：' + msg, 'ERROR');
        if (feedHubState.tab === tab) { toast(msg); }
    }

    function loadLatest(page) {
        if (feedHubShowWaiting('latest')) { return; }
        var st = feedHubState.latest;
        var p = Math.max(1, parseInt(page, 10) || 1);
        st.seq = (st.seq || 0) + 1;
        st.loading = true;
        feedHubLoading('latest', '正在加载最新更新…');
        callNative({ action: 'latest', page: p, seq: st.seq });
    }

    function onLatest(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedHubState.latest.seq)) {
            return;
        }
        feedHubOnSuccess('latest', ev);
    }

    function onLatestError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedHubState.latest.seq)) {
            return;
        }
        feedHubOnError('latest', ev);
    }

    function setSelectOptions(sel, options) {
        if (!sel) { return; }
        sel.innerHTML = '';
        (options || []).forEach(function (item) {
            var opt = document.createElement('option');
            opt.value = String(item.value);
            opt.textContent = item.label;
            sel.appendChild(opt);
        });
    }

    function weekCategoryLabel(item) {
        var title = String(item.title || '').trim();
        var time = String(item.time || '').trim();
        if (title && time && title !== time) {
            return title + ' · ' + time;
        }
        return title || time || ('第 ' + item.id + ' 期');
    }

    function loadWeekCatalog(force) {
        var st = feedHubState.week;
        if (st.catalogLoading) { return; }
        if (!force && st.catalogLoaded) {
            if (!st.loading && !st.loaded) { loadWeek(1); }
            return;
        }
        if (feedHubShowWaiting('week')) { return; }
        st.catalogLoading = true;
        st.catalogSeq = (st.catalogSeq || 0) + 1;
        feedHubLoading('week', '正在加载每周必看目录…');
        setSelectDisabled($('week-category'), true);
        setSelectDisabled($('week-type'), true);
        callNative({ action: 'weekCatalog', seq: st.catalogSeq });
    }

    function onWeekCatalog(ev) {
        var st = feedHubState.week;
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(st.catalogSeq)) {
            return;
        }
        st.catalogLoading = false;
        st.catalogLoaded = true;
        var categories = (ev.categories || []).filter(function (item) {
            return item && item.id;
        });
        var types = (ev.types || []).filter(function (item) {
            return item && item.id;
        });
        if (!types.length) {
            types = [{ id: 'manga', title: '日漫' }];
        }
        st.categories = categories;
        st.types = types;
        if (!categories.length) {
            feedHubInfo('week', '暂无可用的每周必看期数');
            feedHubSetEmpty('week', '暂无可用的每周必看期数');
            setSelectDisabled($('week-category'), true);
            setSelectDisabled($('week-type'), true);
            updateFeedHubPager('week');
            return;
        }
        var hasCat = categories.some(function (item) {
            return String(item.id) === String(st.categoryId);
        });
        var hasType = types.some(function (item) {
            return String(item.id) === String(st.weekType);
        });
        if (!hasCat) { st.categoryId = String(categories[0].id); }
        if (!hasType) { st.weekType = String(types[0].id); }
        setSelectOptions($('week-category'), categories.map(function (item) {
            return { value: String(item.id), label: weekCategoryLabel(item) };
        }));
        setSelectOptions($('week-type'), types.map(function (item) {
            return { value: String(item.id), label: item.title || item.id };
        }));
        if ($('week-category')) { $('week-category').value = st.categoryId; }
        if ($('week-type')) { $('week-type').value = st.weekType; }
        setSelectDisabled($('week-category'), false);
        setSelectDisabled($('week-type'), false);
        refreshAllPickers();
        loadWeek(1);
    }

    function onWeekCatalogError(ev) {
        var st = feedHubState.week;
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(st.catalogSeq)) {
            return;
        }
        st.catalogLoading = false;
        var msg = (ev && ev.message) || '每周必看目录加载失败';
        feedHubInfo('week', msg + '（点右上角刷新重试）');
        feedHubSetEmpty('week', '加载失败，点右上角刷新重试');
        updateFeedHubPager('week');
        setStatus('每周必看目录加载失败', 'error');
        log('每周必看目录加载失败：' + msg, 'ERROR');
        if (feedHubState.tab === 'week') { toast(msg); }
    }

    function loadWeek(page) {
        var st = feedHubState.week;
        if (!st.catalogLoaded) {
            loadWeekCatalog(false);
            return;
        }
        if (!st.categoryId) {
            feedHubInfo('week', '请选择期数');
            return;
        }
        if (feedHubShowWaiting('week')) { return; }
        var p = Math.max(1, parseInt(page, 10) || 1);
        st.seq = (st.seq || 0) + 1;
        st.loading = true;
        feedHubLoading('week', '正在加载每周必看…');
        callNative({
            action: 'week', categoryId: st.categoryId,
            weekType: st.weekType, page: p, seq: st.seq
        });
    }

    function onWeek(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedHubState.week.seq)) {
            return;
        }
        if (ev && ev.categoryId !== undefined) {
            feedHubState.week.categoryId = String(ev.categoryId || '');
        }
        if (ev && ev.weekType !== undefined) {
            feedHubState.week.weekType = String(ev.weekType || 'manga');
        }
        feedHubOnSuccess('week', ev);
    }

    function onWeekError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedHubState.week.seq)) {
            return;
        }
        feedHubOnError('week', ev);
    }

    function loadSerialization(page) {
        if (feedHubShowWaiting('serial')) { return; }
        var st = feedHubState.serial;
        var date = $('serial-date');
        var type = $('serial-type');
        st.date = date && date.value ? date.value : '0';
        st.serType = type && type.value ? type.value : 'all';
        var p = Math.max(1, parseInt(page, 10) || 1);
        st.seq = (st.seq || 0) + 1;
        st.loading = true;
        feedHubLoading('serial', '正在加载每周连载…');
        callNative({
            action: 'serialization', date: st.date,
            serType: st.serType, page: p, seq: st.seq
        });
    }

    function onSerialization(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedHubState.serial.seq)) {
            return;
        }
        if (ev && ev.date !== undefined) {
            feedHubState.serial.date = String(ev.date || '0');
        }
        if (ev && ev.serType !== undefined) {
            feedHubState.serial.serType = String(ev.serType || 'all');
        }
        feedHubOnSuccess('serial', ev);
    }

    function onSerializationError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(feedHubState.serial.seq)) {
            return;
        }
        feedHubOnError('serial', ev);
    }

    function ensureFeedHubTab() {
        syncFeedHubChrome();
        var tab = feedHubState.tab;
        if (tab === 'feed') {
            if (!downloadState.ready) { return; }
            if (!feedState.initialized && !feedState.loading) {
                loadFeed(true);
            } else if (feedState.initialized) {
                setTimeout(function () {
                    if (activeTab === 'feed' && feedHubState.tab === 'feed') {
                        var stage = $('feed-stage');
                        if (stage && feedState.scrollTop > 0) {
                            stage.scrollTop = feedState.scrollTop;
                        }
                        scanFeedViewport();
                    }
                }, 0);
            }
            return;
        }
        if (tab === 'latest') {
            var latest = feedHubState.latest;
            if (!latest.loaded && !latest.loading) { loadLatest(1); }
        } else if (tab === 'week') {
            var week = feedHubState.week;
            if (!week.catalogLoaded && !week.catalogLoading) {
                loadWeekCatalog(false);
            } else if (week.catalogLoaded && !week.loaded && !week.loading) {
                loadWeek(1);
            }
        } else if (tab === 'serial') {
            var serial = feedHubState.serial;
            if (!serial.loaded && !serial.loading) { loadSerialization(1); }
        }
    }

    function setFeedHubTab(tab) {
        if (['feed', 'latest', 'week', 'serial'].indexOf(tab) < 0) {
            tab = 'feed';
        }
        if (feedHubState.tab === tab) { return; }
        feedHubState.tab = tab;
        Array.prototype.forEach.call(
            document.querySelectorAll('#feed-tabs .seg-btn'),
            function (btn) {
                var on = btn.dataset.feedTab === tab;
                btn.classList.toggle('active', on);
                btn.setAttribute('aria-selected', on ? 'true' : 'false');
            });
        ['feed', 'latest', 'week', 'serial'].forEach(function (key) {
            var pane = $('feed-pane-' + key);
            if (pane) { pane.classList.toggle('hidden', key !== tab); }
        });
        syncFeedHubChrome();
        ensureFeedHubTab();
    }

    function refreshFeedHubTab() {
        var tab = feedHubState.tab;
        if (tab === 'feed') {
            loadFeed(true);
        } else if (tab === 'latest') {
            loadLatest(1);
        } else if (tab === 'week') {
            if (feedHubState.week.catalogLoaded) { loadWeek(1); }
            else { loadWeekCatalog(true); }
        } else if (tab === 'serial') {
            loadSerialization(1);
        }
    }

    // ------------------------------------------------------------------
    // 详情事件渲染
    // ------------------------------------------------------------------
    function renderDetailChips(containerId, values, type) {
        var box = $(containerId);
        if (!box) { return; }
        box.innerHTML = '';
        values = (values || []).filter(function (v) { return v; });
        if (!values.length) {
            var dash = document.createElement('span');
            dash.className = 'detail-link-empty';
            dash.textContent = '—';
            box.appendChild(dash);
            return;
        }
        values.slice(0, 16).forEach(function (value) {
            var chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'chip tiny link-chip';
            chip.textContent = value;
            chip.title = type === 'author' ? '查看该作者的全部作品'
                                           : '按该标签搜索';
            chip.addEventListener('click', function () {
                runQuickSearch(type, value);
            });
            box.appendChild(chip);
        });
    }

    function updateDetailInterestButtons() {
        var like = $('btn-detail-like');
        var dislike = $('btn-detail-dislike');
        var likeLabel = $('detail-interest-like-label');
        var dislikeLabel = $('detail-interest-dislike-label');
        var has = !!(detailState.id && detailState.data);
        var state = detailState.interest || '';
        if (like) {
            like.disabled = !has;
            like.classList.toggle('active', state === 'like');
            like.setAttribute('aria-pressed', state === 'like' ? 'true' : 'false');
            like.setAttribute('aria-label', state === 'like'
                ? '感兴趣，已标记' : '感兴趣，未标记');
        }
        if (likeLabel) {
            likeLabel.textContent = state === 'like' ? '已感兴趣' : '感兴趣';
        }
        if (dislike) {
            dislike.disabled = !has;
            dislike.classList.toggle('active', state === 'dislike');
            dislike.setAttribute('aria-pressed', state === 'dislike' ? 'true' : 'false');
            dislike.setAttribute('aria-label', state === 'dislike'
                ? '不感兴趣，已标记' : '不感兴趣，未标记');
        }
        if (dislikeLabel) {
            dislikeLabel.textContent = state === 'dislike' ? '已标记' : '不感兴趣';
        }
    }

    function renderDetailChapters(chapters) {
        var wrap = $('detail-chapters-wrap');
        var box = $('detail-chapter-list');
        var summary = $('detail-chapters-summary');
        if (!wrap || !box) { return; }
        box.textContent = '';
        chapters = Array.isArray(chapters) ? chapters.filter(function (ch) {
            return ch && (ch.title || ch.id);
        }) : [];
        wrap.classList.toggle('hidden', !chapters.length);
        if (summary) {
            summary.textContent = chapters.length
                ? (chapters.length > 120
                    ? '显示前 120 / 共 ' + chapters.length + ' 章'
                    : '共 ' + chapters.length + ' 章')
                : '';
        }
        chapters.slice(0, 120).forEach(function (chapter, index) {
            var row = document.createElement('div');
            row.className = 'detail-chapter-row';
            var number = document.createElement('span');
            number.className = 'detail-chapter-index';
            number.textContent = String(index + 1);
            var title = document.createElement('span');
            title.className = 'detail-chapter-title';
            title.textContent = chapter.title || ('章节 ' + (index + 1));
            title.title = title.textContent;
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'detail-chapter-download';
            button.textContent = '下载本章';
            button.dataset.photoId = String(chapter.id || '');
            button.disabled = !chapter.id || !downloadState.ready ||
                downloadState.running;
            button.setAttribute('aria-label',
                '下载章节：' + title.textContent);
            if (!chapter.id) {
                button.title = '当前详情没有返回该章节 ID，暂时无法单独下载';
            }
            button.addEventListener('click', function () {
                if (button.disabled || !detailState.id) { return; }
                callNative({
                    action: 'downloadPhoto',
                    id: detailState.id,
                    photoId: String(chapter.id),
                    title: chapter.title || '',
                    albumTitle: (detailState.data &&
                        detailState.data.title) || ''
                });
                toast('已加入单章下载任务');
            });
            row.appendChild(number);
            row.appendChild(title);
            row.appendChild(button);
            box.appendChild(row);
        });
    }

    function renderDetailRelated(items) {
        var wrap = $('detail-related-wrap');
        var box = $('detail-related-list');
        if (!wrap || !box) { return; }
        box.textContent = '';
        items = Array.isArray(items) ? items.filter(function (item) {
            return item && item.id;
        }) : [];
        wrap.classList.toggle('hidden', !items.length);
        items.forEach(function (item) {
            var aid = String(item.id || '');
            var card = document.createElement('button');
            card.type = 'button';
            card.className = 'detail-related-card';
            card.setAttribute('aria-label',
                '查看相关推荐：' + (item.title || ('JM' + aid)));
            var cover = document.createElement('span');
            cover.className = 'detail-related-cover';
            var placeholder = document.createElement('span');
            placeholder.textContent = 'JM';
            cover.appendChild(placeholder);
            var img = document.createElement('img');
            img.alt = '';
            img.loading = 'lazy';
            img.dataset.coverAid = aid;
            img.onload = function () { img.classList.add('loaded'); };
            img.onerror = function () { img.classList.remove('loaded'); };
            var rel = item.coverUrl || coverCache[aid];
            if (rel) { img.src = LIB_BASE + rel; }
            cover.appendChild(img);
            var title = document.createElement('span');
            title.className = 'detail-related-title';
            title.textContent = item.title || ('JM' + aid);
            card.appendChild(cover);
            card.appendChild(title);
            var authors = Array.isArray(item.authors)
                ? item.authors.filter(Boolean) : [];
            if (authors.length) {
                var author = document.createElement('span');
                author.className = 'detail-related-author';
                author.textContent = authors.join('、');
                card.appendChild(author);
            }
            card.addEventListener('click', function () {
                if (downloadState.running || !aid) { return; }
                openDetail(aid);
            });
            box.appendChild(card);
        });
    }

    function onDetail(d) {
        if (d && d.seq !== undefined &&
                Number(d.seq) !== Number(detailState.seq)) {
            return;   // 已取消/过期的详情
        }
        hideLoading();
        detailState.id = String(d.album_id || '');
        detailState.data = d || null;
        detailState.favorite = !!(d && d.favorite);
        detailState.interest = (d && d.interest) || '';
        detailState.cloud.liked = !!(d && d.liked);
        updateDetailDownloadBtn();
        updateDetailInterestButtons();

        var titleEl = $('detail-title');
        if (titleEl) {
            titleEl.textContent = d.title || ('JM' + (d.album_id || ''));
        }
        var meta = ['JM' + (d.album_id || '')];
        if (d.page_count !== null && d.page_count !== undefined) {
            meta.push('共 ' + d.page_count + ' 页');
        }
        if (Number(d.views) > 0) {
            meta.push('观看 ' + d.views);
        }
        if (Number(d.likes) > 0) {
            meta.push('点赞 ' + d.likes);
        }
        if (d.comments !== null && d.comments !== undefined) {
            meta.push('评论 ' + d.comments);
        }
        if (d.pub_date) { meta.push(d.pub_date); }
        var metaEl = $('detail-meta');
        if (metaEl) { metaEl.textContent = meta.join(' · '); }

        renderDetailChips('detail-authors', d.authors, 'author');
        renderDetailChips('detail-tags', d.tags, 'tag');
        renderDetailChapters(d.chapters || []);
        renderDetailRelated(d.related || []);

        var descEl = $('detail-desc');
        if (descEl) {
            var description = String(d.description || '').trim();
            descEl.textContent = description.length > 300
                ? description.slice(0, 300) + '……' : description;
            descEl.classList.toggle('hidden', !description);
        }

        var countEl = $('detail-comment-count');
        if (countEl) {
            countEl.textContent = (d.comments !== null && d.comments !== undefined)
                ? '(' + d.comments + ')' : '';
        }
        var cbtn = $('btn-detail-comments');
        if (cbtn) {
            cbtn.disabled = false;
            cbtn.setAttribute('aria-label',
                '打开评论' + (d.comments ? '，共 ' + d.comments + ' 条' : ''));
        }
        var moreBtn = $('btn-detail-more');
        if (moreBtn) { moreBtn.disabled = false; }

        // 其余信息收进「更多信息与章节」，主界面保持清爽
        var L = [];
        if (d.link) { L.push('链接：' + d.link); }
        if (d.update_date) { L.push('更新日期：' + d.update_date); }
        if (d.series) { L.push('系列：' + d.series); }
        if (d.characters && d.characters.length) {
            L.push('人物：' + d.characters.join('、'));
        }
        if (d.works && d.works.length) {
            L.push('作品：' + d.works.join('、'));
        }
        var more = $('detail-more');
        if (more) {
            more.classList.toggle('hidden', !L.length);
            if (!L.length) { more.open = false; }
        }
        var detailText = $('detail-text');
        if (detailText) { detailText.textContent = L.join('\n'); }

        var coverAid = String(d.album_id || '');
        var coverWrap = $('detail-cover-wrap');
        var coverImg = $('detail-cover');
        if (coverWrap && coverImg) {
            coverWrap.classList.remove('hidden');
            coverImg.dataset.coverAid = coverAid;
            coverImg.classList.remove('loaded');
            coverImg.onload = function () { coverImg.classList.add('loaded'); };
            coverImg.onerror = function () { coverImg.classList.remove('loaded'); };
            var coverRel = d.coverUrl || coverCache[coverAid];
            if (coverRel) { coverImg.src = LIB_BASE + coverRel; }
            else { coverImg.removeAttribute('src'); }
        }
        setStatus('查询完成', 'success');
        log('查询详情成功：ID=' + d.album_id, 'SUCCESS');
        if (!authState.loaded) { refreshAuthStatus(); }
        if (authState.loggedIn) {
            loadDetailTrackingStatus();
        } else {
            detailState.cloud.known = false;
            detailState.cloud.error = false;
            renderDetailCloudAccess();
        }
    }

    function resetDetailCoverDownload() {
        if (detailCoverDownload.timer) {
            clearTimeout(detailCoverDownload.timer);
            detailCoverDownload.timer = 0;
        }
        if (typeof detailCoverDownload.cancelPress === 'function') {
            detailCoverDownload.cancelPress();
        }
        detailCoverDownload.busy = false;
        detailCoverDownload.albumId = '';
        var wrap = $('detail-cover-wrap');
        if (wrap) {
            wrap.classList.remove('is-long-pressing', 'is-cover-downloading',
                'is-cover-saved', 'is-cover-error');
        }
    }

    function setDetailCoverLongPressEnabled(enabled) {
        detailCoverDownload.longPressEnabled = !!enabled;
        var wrap = $('detail-cover-wrap');
        if (!wrap) { return; }
        wrap.setAttribute(
            'aria-disabled',
            detailCoverDownload.longPressEnabled ? 'false' : 'true');
        wrap.tabIndex = detailCoverDownload.longPressEnabled ? 0 : -1;
        if (!detailCoverDownload.longPressEnabled &&
                typeof detailCoverDownload.cancelPress === 'function') {
            detailCoverDownload.cancelPress();
        }
    }

    function beginDetailCoverDownload() {
        var aid = String(detailState.id || '');
        if (!detailCoverDownload.longPressEnabled ||
                !aid || !detailState.data || detailCoverDownload.busy) {
            return false;
        }
        if (!window.Android || typeof window.Android.call !== 'function') {
            toast('当前环境不支持下载封面');
            return false;
        }
        var wrap = $('detail-cover-wrap');
        if (detailCoverDownload.timer) {
            clearTimeout(detailCoverDownload.timer);
            detailCoverDownload.timer = 0;
        }
        detailCoverDownload.busy = true;
        detailCoverDownload.albumId = aid;
        if (wrap) {
            wrap.classList.remove('is-long-pressing', 'is-cover-saved',
                'is-cover-error');
            wrap.classList.add('is-cover-downloading');
        }
        if (typeof window.Android.haptic === 'function') {
            try { window.Android.haptic(); } catch (e) {}
        }
        callNative({
            action: 'downloadCover',
            id: aid,
            title: (detailState.data && detailState.data.title) || ''
        });
        return true;
    }

    function settleDetailCoverDownload(kind, ev) {
        var wrap = $('detail-cover-wrap');
        var id = String((ev && ev.id) || '');
        if (!wrap || id !== String(detailState.id || '')) { return; }
        if (detailCoverDownload.timer) {
            clearTimeout(detailCoverDownload.timer);
            detailCoverDownload.timer = 0;
        }
        detailCoverDownload.busy = false;
        detailCoverDownload.albumId = '';
        wrap.classList.remove('is-long-pressing', 'is-cover-downloading',
            'is-cover-saved', 'is-cover-error');
        wrap.classList.add(kind === 'saved' ? 'is-cover-saved' : 'is-cover-error');
        detailCoverDownload.timer = setTimeout(function () {
            detailCoverDownload.timer = 0;
            wrap.classList.remove('is-cover-saved', 'is-cover-error');
        }, kind === 'saved' ? 1250 : 1600);
    }

    function onCoverDownloaded(ev) {
        settleDetailCoverDownload('saved', ev);
        toast('封面已保存到下载目录');
        log('封面已保存：' + ((ev && (ev.name || ev.id)) || ''), 'SUCCESS');
    }

    function onCoverDownloadError(ev) {
        settleDetailCoverDownload('error', ev);
        var message = (ev && ev.message) || '封面下载失败，请稍后重试';
        toast(message);
        log(message, 'ERROR');
    }

    function bindDetailCoverLongPress() {
        var wrap = $('detail-cover-wrap');
        if (!wrap || wrap.dataset.longPressReady === '1') { return; }
        wrap.dataset.longPressReady = '1';
        var pressTimer = 0;
        var visualTimer = 0;
        var startX = 0;
        var startY = 0;
        var lastTriggerAt = 0;

        var clearPress = function () {
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; }
            if (visualTimer) { clearTimeout(visualTimer); visualTimer = 0; }
            wrap.classList.remove('is-long-pressing');
        };
        detailCoverDownload.cancelPress = clearPress;

        var canStart = function (ev) {
            return detailCoverDownload.longPressEnabled &&
                ev && ev.button === 0 && detailState.data &&
                detailState.id && !detailCoverDownload.busy;
        };
        var trigger = function () {
            pressTimer = 0;
            if (visualTimer) { clearTimeout(visualTimer); visualTimer = 0; }
            wrap.classList.remove('is-long-pressing');
            if (!detailCoverDownload.longPressEnabled ||
                    !detailState.data || !detailState.id ||
                    detailCoverDownload.busy) {
                return;
            }
            if (Date.now() - lastTriggerAt < 700) { return; }
            lastTriggerAt = Date.now();
            beginDetailCoverDownload();
        };

        wrap.addEventListener('pointerdown', function (ev) {
            if (!canStart(ev)) { return; }
            clearPress();
            startX = ev.clientX;
            startY = ev.clientY;
            visualTimer = setTimeout(function () {
                visualTimer = 0;
                if (!detailCoverDownload.busy) {
                    wrap.classList.add('is-long-pressing');
                }
            }, 120);
            pressTimer = setTimeout(trigger, 520);
        });
        wrap.addEventListener('pointermove', function (ev) {
            if (!pressTimer) { return; }
            if (Math.abs(ev.clientX - startX) > 12 ||
                    Math.abs(ev.clientY - startY) > 12) {
                clearPress();
            }
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
            wrap.addEventListener(name, clearPress);
        });
        wrap.addEventListener('contextmenu', function (ev) {
            ev.preventDefault();
            clearPress();
            trigger();
        });
        wrap.addEventListener('click', function (ev) {
            if (Date.now() - lastTriggerAt < 700) {
                ev.preventDefault();
            }
        });
        wrap.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ' ||
                    ev.key === 'ContextMenu' ||
                    (ev.shiftKey && ev.key === 'F10')) {
                ev.preventDefault();
                trigger();
            }
        });
    }

    // ---- 评论 / 云端互动 ----
    function goToProfileLogin() {
        cloudState.loginOpen = true;
        switchTab('profile');
        renderProfileAccount();
        setTimeout(function () {
            var input = $('account-username');
            if (input) { try { input.focus(); } catch (e) {} }
        }, 0);
    }

    function loadDetailTrackingStatus() {
        if (!authState.loggedIn || !detailState.id) {
            detailState.cloud.known = false;
            detailState.cloud.error = false;
            renderDetailCloudAccess();
            return;
        }
        detailState.cloud.error = false;
        cloudBegin('cloudTrackingStatus', { id: detailState.id },
            { id: detailState.id }, true);
        renderDetailCloudAccess();
    }

    function renderDetailCloudAccess() {
        var logged = authState.loggedIn;
        var cloudFavorite = $('btn-detail-cloud-favorite');
        var cloudFavoriteAdded = !!detailState.cloud.cloudFavoriteAdded;
        if (cloudFavorite) {
            var favoriteBusy = cloudBusy('cloudFavoriteAdd');
            cloudFavorite.disabled = !logged || !detailState.id ||
                favoriteBusy || cloudFavoriteAdded;
            cloudFavorite.classList.toggle('active', cloudFavoriteAdded);
            cloudFavorite.setAttribute('aria-pressed',
                cloudFavoriteAdded ? 'true' : 'false');
            cloudFavorite.setAttribute('aria-label', cloudFavoriteAdded
                ? '云收藏，已加入默认收藏夹'
                : (logged ? '云收藏，加入默认收藏夹' : '云收藏，登录后可用'));
        }
        var cloudFavoriteLabel = $('detail-cloud-favorite-label');
        if (cloudFavoriteLabel) {
            cloudFavoriteLabel.textContent = !logged ? '登录后云收藏'
                : (cloudFavoriteAdded ? '已云收藏'
                    : (cloudBusy('cloudFavoriteAdd') ? '云收藏中…' : '云收藏'));
        }
        var like = $('btn-detail-cloud-like');
        if (like) {
            var likeBusy = cloudBusy('cloudLike');
            like.disabled = !detailState.id || likeBusy;
            like.classList.toggle('active', detailState.cloud.liked);
            like.classList.toggle('is-liked', detailState.cloud.liked);
            like.setAttribute('aria-pressed',
                detailState.cloud.liked ? 'true' : 'false');
            like.setAttribute('aria-label',
                detailState.cloud.liked ? '取消点赞' : '点赞');
            like.title = detailState.cloud.liked ? '取消点赞' : '点赞';
        }
        var track = $('btn-detail-tracking');
        if (track) {
            var trackBusy = cloudBusy('cloudTrackingToggle');
            var statusBusy = cloudBusy('cloudTrackingStatus');
            track.disabled = !logged || !detailState.id || trackBusy ||
                statusBusy || detailState.cloud.error;
            track.classList.toggle('active', !!detailState.cloud.tracked);
            track.setAttribute('aria-pressed',
                detailState.cloud.tracked ? 'true' : 'false');
            track.setAttribute('aria-label', logged
                ? ('追更，系列级，' + (detailState.cloud.tracked ? '已追更' : '未追更'))
                : '追更，系列级，登录后可用');
        }
        var trackLabel = $('detail-tracking-label');
        if (trackLabel) {
            if (!logged) { trackLabel.textContent = '登录后追更'; }
            else if (detailState.cloud.error) { trackLabel.textContent = '状态不可用'; }
            else if (cloudBusy('cloudTrackingStatus')) { trackLabel.textContent = '读取中…'; }
            else if (cloudBusy('cloudTrackingToggle')) { trackLabel.textContent = '更新中…'; }
            else if (!detailState.cloud.known) { trackLabel.textContent = '读取中…'; }
            else { trackLabel.textContent = detailState.cloud.tracked ? '已追更' : '追更'; }
        }
        var cloudInfo = $('detail-cloud-info');
        if (cloudInfo) {
            cloudInfo.textContent = logged
                ? '云端互动会同步到账号。'
                : '登录后可同步云端互动。';
        }
        var guest = $('detail-comment-guest');
        if (guest) { guest.classList.toggle('hidden', logged); }
        var form = $('detail-comment-form');
        if (form) { form.classList.toggle('hidden', !logged); }
        var reply = $('detail-comment-reply');
        if (reply) {
            reply.classList.toggle('hidden', !logged || !detailState.cloud.replyTo);
        }
        var replyLabel = $('detail-comment-reply-label');
        if (replyLabel) {
            replyLabel.textContent = detailState.cloud.replyName
                ? ('回复 @' + detailState.cloud.replyName) : '';
        }
        var submit = $('btn-detail-comment-submit');
        if (submit) {
            var commentBusy = cloudBusy('cloudCommentAdd');
            submit.disabled = !logged || commentBusy;
            submit.classList.toggle('is-busy', commentBusy);
            submit.setAttribute('aria-label',
                commentBusy ? '正在发表评论' : '发表评论');
            submit.title = commentBusy ? '正在发表评论' : '发表评论';
        }
        var input = $('detail-comment-input');
        if (input) { input.disabled = !logged || cloudBusy('cloudCommentAdd'); }
        var spoiler = $('detail-comment-spoiler');
        if (spoiler) { spoiler.disabled = !logged || cloudBusy('cloudCommentAdd'); }
        var cancel = $('btn-detail-comment-reply-cancel');
        if (cancel) { cancel.disabled = !logged || cloudBusy('cloudCommentAdd'); }
        if (!logged) {
            var info = $('detail-comment-compose-info');
            if (info) {
                info.textContent = '';
                info.classList.remove('error');
            }
        }
        syncDetailCommentInputHeight();
        syncCommentDeleteButtons();
        syncCommentReplyHighlight();
    }

    var detailAnimTimers = {};
    var detailSheetCloseTimers = {};

    function detailMotionDuration(token, fallback) {
        var value = getComputedStyle(document.documentElement)
            .getPropertyValue(token).trim();
        var number = parseFloat(value);
        if (!isFinite(number)) { return fallback; }
        if (/ms$/i.test(value)) { return number; }
        if (/s$/i.test(value)) { return number * 1000; }
        return fallback;
    }

    function detailMotionReduced() {
        return !!(pageReduceQuery && pageReduceQuery.matches);
    }

    function clearDetailAnimation(button, cls) {
        if (!button) { return; }
        var key = (button.id || 'detail') + ':' + cls;
        if (detailAnimTimers[key]) {
            clearTimeout(detailAnimTimers[key]);
            delete detailAnimTimers[key];
        }
        button.classList.remove(cls);
    }

    function playDetailAnimation(button, cls, duration, onDone) {
        if (!button) {
            if (typeof onDone === 'function') { onDone(); }
            return;
        }
        if (detailMotionReduced()) {
            if (typeof onDone === 'function') { onDone(); }
            return;
        }
        clearDetailAnimation(button, cls);
        void button.offsetWidth;
        button.classList.add(cls);
        var key = (button.id || 'detail') + ':' + cls;
        detailAnimTimers[key] = setTimeout(function () {
            delete detailAnimTimers[key];
            button.classList.remove(cls);
            if (typeof onDone === 'function') { onDone(); }
        }, Math.max(1, Number(duration) || 0) + 30);
    }

    function resetDetailActionAnimations() {
        var like = $('btn-detail-cloud-like');
        var favorite = $('btn-detail-favorite');
        var comments = $('btn-detail-comments');
        clearDetailAnimation(like, 'is-like-pressing');
        clearDetailAnimation(like, 'is-like-canceling');
        clearDetailAnimation(like, 'is-like-success');
        clearDetailAnimation(favorite, 'is-favorite-pressing');
        clearDetailAnimation(favorite, 'is-favorite-success');
        clearDetailAnimation(favorite, 'is-favorite-cancel');
        clearDetailAnimation(comments, 'is-comment-pop');
    }

    function sendDetailFavoriteToggle() {
        if (!detailState.id) { toast('请先查询本子详情'); return; }
        var button = $('btn-detail-favorite');
        if (!button || button.disabled || detailState.favoriteBusy) { return; }
        var d = detailState.data || {};
        detailState.favoriteBusy = true;
        detailState.favoritePendingId = detailState.id;
        playDetailAnimation(button, 'is-favorite-pressing',
            detailMotionDuration('--motion-press', 140), function () {
                updateDetailFavoriteBtn();
            });
        updateDetailFavoriteBtn();
        callNative({
            action: 'favoriteToggle',
            id: detailState.id,
            title: d.title || '',
            authors: d.authors || [],
            tags: d.tags || []
        });
    }

    function resetDetailFavoritePending() {
        if (!detailState.favoriteBusy) { return; }
        detailState.favoriteBusy = false;
        detailState.favoritePendingId = '';
        clearDetailAnimation($('btn-detail-favorite'), 'is-favorite-pressing');
        updateDetailFavoriteBtn();
    }

    function setDetailScreenInert(active) {
        var screen = document.querySelector('.screen');
        if (!screen) { return; }
        if (active) { screen.setAttribute('inert', ''); }
        else { screen.removeAttribute('inert'); }
    }

    function syncDetailSheetViewport() {
        var overlays = document.querySelectorAll(
            '.detail-sheet-overlay:not(.hidden)');
        var vv = window.visualViewport;
        Array.prototype.forEach.call(overlays, function (overlay) {
            if (vv && vv.height) {
                overlay.style.top = (vv.offsetTop || 0) + 'px';
                overlay.style.height = vv.height + 'px';
                overlay.style.bottom = 'auto';
            }
        });
    }

    function ensureDetailCommentInputVisible() {
        if (!detailState.sheet.commentOpen) { return; }
        syncDetailSheetViewport();
    }

    function syncDetailCommentInputHeight() {
        var input = $('detail-comment-input');
        var form = $('detail-comment-form');
        if (!input) { return; }
        if (!form || form.classList.contains('hidden')) {
            input.style.height = '';
            input.style.overflowY = '';
            return;
        }
        var style = getComputedStyle(input);
        var line = parseFloat(style.lineHeight) || 20;
        var padding = (parseFloat(style.paddingTop) || 0) +
            (parseFloat(style.paddingBottom) || 0);
        var border = (parseFloat(style.borderTopWidth) || 0) +
            (parseFloat(style.borderBottomWidth) || 0);
        var minHeight = Math.max(44, line + padding + border);
        var maxHeight = line * 4 + padding + border;
        input.style.height = 'auto';
        var contentHeight = Math.max(input.scrollHeight, minHeight);
        var next = Math.min(contentHeight, maxHeight);
        input.style.height = next + 'px';
        input.style.overflowY = input.scrollHeight > maxHeight + 1
            ? 'auto' : 'hidden';
    }

    function scheduleDetailCommentInputVisible() {
        [0, 80, 220, 400].forEach(function (delay) {
            setTimeout(ensureDetailCommentInputVisible, delay);
        });
    }

    function focusDetailSheetClose(id) {
        setTimeout(function () {
            var button = $(id);
            if (!button) { return; }
            try { button.focus({ preventScroll: true }); }
            catch (e) { try { button.focus(); } catch (e2) {} }
        }, 0);
    }

    function openDetailCommentSheet(trigger) {
        if (!detailState.id) { toast('请先查询本子详情'); return; }
        if (detailState.sheet.commentOpen) { return; }
        if (detailState.sheet.moreOpen) { closeDetailMorePanel(false, true); }
        var overlay = $('detail-comment-sheet');
        if (!overlay) { return; }
        detailState.sheet.commentOpen = true;
        detailState.sheet.commentReturnFocus = trigger || $('btn-detail-comments');
        overlay.classList.remove('hidden');
        overlay.setAttribute('aria-hidden', 'false');
        syncDetailSheetViewport();
        syncDetailCommentInputHeight();
        void overlay.offsetWidth;
        overlay.classList.add('is-open');
        setDetailScreenInert(true);
        var circle = $('btn-detail-comments');
        if (circle) { circle.setAttribute('aria-expanded', 'true'); }
        focusDetailSheetClose('btn-detail-comment-close');
        var state = detailState.comments;
        if ((!state.requested || state.error) && !state.loading) {
            requestComments(1);
        }
    }

    function closeDetailCommentSheet(restoreFocus, immediate) {
        if (!detailState.sheet.commentOpen) { return false; }
        detailState.sheet.commentOpen = false;
        var overlay = $('detail-comment-sheet');
        var focusTarget = detailState.sheet.commentReturnFocus;
        detailState.sheet.commentReturnFocus = null;
        var circle = $('btn-detail-comments');
        if (circle) { circle.setAttribute('aria-expanded', 'false'); }
        if (overlay) { overlay.classList.remove('is-open'); }
        var key = 'comment';
        if (detailSheetCloseTimers[key]) {
            clearTimeout(detailSheetCloseTimers[key]);
            delete detailSheetCloseTimers[key];
        }
        var finish = function () {
            if (detailState.sheet.commentOpen) { return; }
            if (overlay) {
                overlay.classList.add('hidden');
                overlay.setAttribute('aria-hidden', 'true');
            }
            if (!detailState.sheet.moreOpen) { setDetailScreenInert(false); }
            if (restoreFocus && focusTarget && focusTarget.focus) {
                try { focusTarget.focus({ preventScroll: true }); }
                catch (e) { try { focusTarget.focus(); } catch (e2) {} }
            }
        };
        if (immediate || detailMotionReduced()) { finish(); return true; }
        detailSheetCloseTimers[key] = setTimeout(function () {
            delete detailSheetCloseTimers[key];
            finish();
        }, detailMotionDuration('--motion-sheet-out', 220) + 20);
        return true;
    }

    function openDetailMorePanel(trigger) {
        if (!detailState.id) { toast('请先查询本子详情'); return; }
        if (detailState.sheet.moreOpen) { return; }
        if (detailState.sheet.commentOpen) { closeDetailCommentSheet(false, true); }
        var overlay = $('detail-more-sheet');
        if (!overlay) { return; }
        detailState.sheet.moreOpen = true;
        detailState.sheet.moreReturnFocus = trigger || $('btn-detail-more');
        renderDetailCloudAccess();
        updateDetailInterestButtons();
        updateDetailDownloadBtn();
        overlay.classList.remove('hidden');
        overlay.setAttribute('aria-hidden', 'false');
        syncDetailSheetViewport();
        void overlay.offsetWidth;
        overlay.classList.add('is-open');
        setDetailScreenInert(true);
        var more = $('btn-detail-more');
        if (more) { more.setAttribute('aria-expanded', 'true'); }
        focusDetailSheetClose('btn-detail-more-close');
    }

    function closeDetailMorePanel(restoreFocus, immediate) {
        if (!detailState.sheet.moreOpen) { return false; }
        detailState.sheet.moreOpen = false;
        var overlay = $('detail-more-sheet');
        var focusTarget = detailState.sheet.moreReturnFocus;
        detailState.sheet.moreReturnFocus = null;
        var more = $('btn-detail-more');
        if (more) { more.setAttribute('aria-expanded', 'false'); }
        if (overlay) { overlay.classList.remove('is-open'); }
        var key = 'more';
        if (detailSheetCloseTimers[key]) {
            clearTimeout(detailSheetCloseTimers[key]);
            delete detailSheetCloseTimers[key];
        }
        var finish = function () {
            if (detailState.sheet.moreOpen) { return; }
            if (overlay) {
                overlay.classList.add('hidden');
                overlay.setAttribute('aria-hidden', 'true');
            }
            if (!detailState.sheet.commentOpen) { setDetailScreenInert(false); }
            if (restoreFocus && focusTarget && focusTarget.focus) {
                try { focusTarget.focus({ preventScroll: true }); }
                catch (e) { try { focusTarget.focus(); } catch (e2) {} }
            }
        };
        if (immediate || detailMotionReduced()) { finish(); return true; }
        detailSheetCloseTimers[key] = setTimeout(function () {
            delete detailSheetCloseTimers[key];
            finish();
        }, detailMotionDuration('--motion-sheet-out', 220) + 20);
        return true;
    }

    function closeDetailSheetsImmediate() {
        if (detailState.sheet.commentOpen) {
            closeDetailCommentSheet(false, true);
        }
        if (detailState.sheet.moreOpen) {
            closeDetailMorePanel(false, true);
        }
    }

    function trapDialogFocus(container, ev) {
        if (ev.key !== 'Tab' || !container) { return false; }
        var nodes = Array.prototype.filter.call(
            container.querySelectorAll(
                'button:not([disabled]), input:not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), ' +
                '[tabindex]:not([tabindex="-1"])'),
            function (el) {
                return el.getClientRects().length > 0 ||
                    el === document.activeElement;
            });
        if (!nodes.length) {
            ev.preventDefault();
            try { container.focus(); } catch (e) {}
            return true;
        }
        var first = nodes[0];
        var last = nodes[nodes.length - 1];
        var active = document.activeElement;
        if (ev.shiftKey &&
            (active === first || !container.contains(active))) {
            ev.preventDefault();
            last.focus();
            return true;
        }
        if (!ev.shiftKey &&
            (active === last || !container.contains(active))) {
            ev.preventDefault();
            first.focus();
            return true;
        }
        return false;
    }

    function onDetailSheetKeydown(ev) {
        if (readerSettingsState.open) {
            if (ev.key === 'Escape') {
                closeReaderSettings(true);
            } else {
                trapDialogFocus($('reader-settings-panel'), ev);
            }
            ev.preventDefault();
            return;
        }
        if (!$('modal').classList.contains('hidden')) {
            if (ev.key === 'Escape') {
                closeConfirm();
            } else {
                trapDialogFocus($('modal-box'), ev);
            }
            ev.preventDefault();
            return;
        }
        if (folderBrowserState.open) {
            if (ev.key === 'Escape') {
                handleDownloadFolderBack();
            } else {
                trapDialogFocus($('folder-browser'), ev);
            }
            ev.preventDefault();
            return;
        }
        var homeInterestOpen = homeInterestState.open;
        if (!homeInterestOpen && !detailState.sheet.commentOpen &&
                !detailState.sheet.moreOpen) {
            return;
        }
        if (!$('modal').classList.contains('hidden') || pickerState.overlay ||
                !$('gallery').classList.contains('hidden')) {
            return;
        }
        if (ev.key === 'Escape') {
            if (homeInterestOpen) {
                if (homeInterestState.step === 'dislike') {
                    showHomeInterestStep('main');
                } else {
                    closeHomeInterestSheet(true, false);
                }
            } else if (detailState.sheet.commentOpen) {
                closeDetailCommentSheet(true, false);
            } else if (detailState.sheet.moreOpen) {
                closeDetailMorePanel(true, false);
            }
            ev.preventDefault();
            return;
        }
        if (ev.key !== 'Tab') { return; }
        var panel = $(homeInterestOpen
            ? 'home-interest-panel'
            : (detailState.sheet.commentOpen
                ? 'detail-comment-panel' : 'detail-more-panel'));
        if (!panel) { return; }
        var nodes = Array.prototype.filter.call(
            panel.querySelectorAll(
                'button:not([disabled]), textarea:not([disabled]), ' +
                'input:not([disabled]), select:not([disabled]), ' +
                'a[href], [tabindex]:not([tabindex="-1"])'),
            function (el) { return el.offsetParent !== null; });
        if (!nodes.length) { return; }
        var first = nodes[0];
        var last = nodes[nodes.length - 1];
        var active = document.activeElement;
        if (!panel.contains(active)) {
            ev.preventDefault();
            (ev.shiftKey ? last : first).focus();
        } else if (ev.shiftKey && active === first) {
            ev.preventDefault();
            last.focus();
        } else if (!ev.shiftKey && active === last) {
            ev.preventDefault();
            first.focus();
        }
    }

    function syncCommentDeleteButtons() {
        var busy = cloudBusy('cloudCommentDelete');
        Array.prototype.forEach.call(
            document.querySelectorAll('#detail-comment-list .comment-delete-btn'),
            function (button) {
                button.disabled = busy;
                button.setAttribute('aria-busy', busy ? 'true' : 'false');
            }
        );
    }

    function syncCommentReplyHighlight() {
        var target = authState.loggedIn
            ? String(detailState.cloud.replyTo || '') : '';
        Array.prototype.forEach.call(
            document.querySelectorAll(
                '#detail-comment-list .comment-item[data-comment-id]'),
            function (card) {
                card.classList.toggle('is-replying',
                    !!target && card.dataset.commentId === target);
            }
        );
    }

    function sendCloudFavoriteAdd() {
        if (!authState.loggedIn) { goToProfileLogin(); return; }
        if (!detailState.id || cloudBusy('cloudFavoriteAdd') ||
                detailState.cloud.cloudFavoriteAdded) {
            return;
        }
        if (!cloudBegin('cloudFavoriteAdd', {
            id: detailState.id,
            folderId: '0'
        }, { id: detailState.id }, false)) { return; }
        renderDetailCloudAccess();
    }

    function sendCloudLike() {
        if (!authState.loggedIn) { goToProfileLogin(); return; }
        var like = $('btn-detail-cloud-like');
        if (!detailState.id || cloudBusy('cloudLike') ||
                !like || like.disabled) {
            return;
        }
        var wasLiked = !!detailState.cloud.liked;
        var nextLiked = !wasLiked;
        if (!cloudBegin('cloudLike', { id: detailState.id },
            { id: detailState.id, wasLiked: wasLiked }, false)) { return; }
        detailState.cloud.liked = nextLiked;
        clearDetailAnimation(like, 'is-like-pressing');
        clearDetailAnimation(like, 'is-like-canceling');
        clearDetailAnimation(like, 'is-like-success');
        playDetailAnimation(like,
            nextLiked ? 'is-like-pressing' : 'is-like-canceling',
            detailMotionDuration(
                nextLiked ? '--motion-success' : '--motion-state',
                nextLiked ? 420 : 240),
            function () { renderDetailCloudAccess(); });
        renderDetailCloudAccess();
    }

    function sendDetailTrackingToggle() {
        if (!authState.loggedIn) { goToProfileLogin(); return; }
        if (!detailState.id || !detailState.cloud.known ||
                detailState.cloud.error || cloudBusy('cloudTrackingToggle')) {
            return;
        }
        var was = !!detailState.cloud.tracked;
        if (!cloudBegin('cloudTrackingToggle', { id: detailState.id },
            { id: detailState.id, origin: 'detail', wasTracked: was }, false)) {
            return;
        }
        renderDetailCloudAccess();
    }

    function sendCloudCommentAdd() {
        if (!authState.loggedIn) { goToProfileLogin(); return; }
        if (!detailState.id || cloudBusy('cloudCommentAdd')) { return; }
        var input = $('detail-comment-input');
        var comment = input ? (input.value || '').trim() : '';
        if (!comment) {
            toast('请输入评论内容');
            if (input) { input.focus(); }
            return;
        }
        var spoilerEl = $('detail-comment-spoiler');
        var replyTo = detailState.cloud.replyTo || '';
        var info = $('detail-comment-compose-info');
        if (info) {
            info.textContent = '正在发表评论…';
            info.classList.remove('error');
        }
        if (!cloudBegin('cloudCommentAdd', {
            id: detailState.id, comment: comment,
            replyTo: replyTo || undefined,
            spoiler: !!(spoilerEl && spoilerEl.checked)
        }, {
            id: detailState.id, comment: comment, replyTo: replyTo
        }, false)) { return; }
        renderDetailCloudAccess();
    }

    function sendCloudCommentDelete(commentId) {
        if (!authState.loggedIn || !detailState.id ||
                cloudBusy('cloudCommentDelete')) { return; }
        if (!cloudBegin('cloudCommentDelete', {
            commentId: String(commentId), albumId: detailState.id
        }, { commentId: String(commentId), albumId: detailState.id }, false)) {
            return;
        }
        syncCommentDeleteButtons();
    }

    function queueDetailCommentsReload() {
        var state = detailState.comments;
        if (state.loading) { state.reloadQueued = true; return; }
        requestComments(1);
    }

    function isOwnComment(comment) {
        return !!(authState.loggedIn && authState.userId &&
            String(comment.userId || '') === String(authState.userId));
    }

    function beginCommentReply(comment) {
        if (!comment || !comment.id) { return; }
        if (!authState.loggedIn) { goToProfileLogin(); return; }
        detailState.cloud.replyTo = String(comment.id);
        detailState.cloud.replyName = String(comment.nickname || '匿名');
        renderDetailCloudAccess();
        var input = $('detail-comment-input');
        if (input) {
            try { input.focus(); } catch (e) {}
            scheduleDetailCommentInputVisible();
        }
    }

    function renderCommentItem(comment, depth) {
        var thread = document.createElement('div');
        thread.className = 'comment-thread';
        var wrap = document.createElement('div');
        wrap.className = 'comment-item' + (depth ? ' reply' : '');
        if (comment.id) { wrap.dataset.commentId = String(comment.id); }
        var head = document.createElement('div');
        head.className = 'comment-head';
        var who = document.createElement('span');
        who.className = 'comment-who';
        who.textContent = comment.nickname || '匿名';
        var time = document.createElement('span');
        time.className = 'comment-time';
        time.textContent = comment.time || '';
        head.appendChild(who);
        head.appendChild(time);
        if (comment.likes) {
            var like = document.createElement('span');
            like.className = 'comment-like';
        like.textContent = '赞 ' + comment.likes;
            head.appendChild(like);
        }
        var body = document.createElement('div');
        body.className = 'comment-body';
        body.textContent = comment.content || '';
        if (comment.spoiler) {
            body.classList.add('spoiler');
            var tag = document.createElement('span');
            tag.className = 'spoiler-tag';
            tag.textContent = '剧透';
            body.insertBefore(tag, body.firstChild);
        }
        wrap.appendChild(head);
        wrap.appendChild(body);
        var mine = isOwnComment(comment);
        if (!mine && comment.id) {
            wrap.classList.add('can-reply');
            wrap.tabIndex = 0;
            wrap.setAttribute('role', 'button');
            wrap.setAttribute('aria-label',
                (authState.loggedIn ? '回复 @' : '登录后回复 @') +
                String(comment.nickname || '匿名'));
            wrap.addEventListener('click', function (ev) {
                if (!ev.target || !wrap.contains(ev.target)) { return; }
                if (ev.target.closest &&
                        ev.target.closest('button, a, summary, input, ' +
                            'textarea, select, [data-comment-no-reply]')) {
                    return;
                }
                beginCommentReply(comment);
            });
            wrap.addEventListener('keydown', function (ev) {
                if (ev.target !== wrap) { return; }
                if (ev.key === 'Enter' || ev.key === ' ' ||
                        ev.key === 'Spacebar') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    beginCommentReply(comment);
                }
            });
        }
        if (mine) {
            var actions = document.createElement('div');
            actions.className = 'comment-owner-actions';
            var deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'comment-delete-btn';
            deleteBtn.setAttribute('aria-label', '删除评论');
            deleteBtn.title = '删除评论';
            deleteBtn.innerHTML =
                '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
                '<path d="M4.5 7h15M9.5 7V4.8h5V7M7.2 7l.8 12.1h8L16.8 7' +
                'M10 10.5v5.5M14 10.5v5.5" stroke="currentColor" ' +
                'stroke-width="1.7" stroke-linecap="round" ' +
                'stroke-linejoin="round"/></svg>';
            deleteBtn.disabled = cloudBusy('cloudCommentDelete');
            deleteBtn.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                if (cloudBusy('cloudCommentDelete')) { return; }
                openConfirm('是否删除这条评论？', '删除', function () {
                    sendCloudCommentDelete(comment.id);
                });
            });
            actions.appendChild(deleteBtn);
            wrap.appendChild(actions);
        }
        thread.appendChild(wrap);
        var replies = comment.replies || [];
        if (replies.length) {
            var replyList = document.createElement('div');
            replyList.className = 'comment-replies';
            replies.forEach(function (reply) {
                replyList.appendChild(
                    renderCommentItem(reply, (depth || 0) + 1));
            });
            thread.appendChild(replyList);
        }
        return thread;
    }

    function setDetailCommentRefreshState(label, disabled, loading, error) {
        var refresh = $('btn-detail-comments-refresh');
        if (!refresh) { return; }
        refresh.disabled = !!disabled;
        refresh.setAttribute('aria-label', label);
        refresh.title = label;
        refresh.classList.toggle('is-loading', !!loading);
        refresh.classList.toggle('is-error', !!error);
    }

    function requestComments(page) {
        if (!detailState.id) { return; }
        var state = detailState.comments;
        if (state.loading) {
            if (Number(page) === 1) { state.reloadQueued = true; }
            return;
        }
        state.loading = true;
        state.error = false;
        setDetailCommentRefreshState('正在刷新评论', true, true, false);
        var more = $('btn-detail-comments-more');
        if (more) { more.disabled = true; more.textContent = '加载中…'; }
        var info = $('detail-comment-info');
        if (info) {
            info.textContent = '正在加载评论…';
            info.classList.remove('error');
        }
        callNative({
            action: 'comments', id: detailState.id,
            page: page, seq: detailState.seq
        });
    }

    function commentsPageCount() {
        var d = detailState.data || {};
        var total = Number(d.comments);
        return total > 0 ? Math.ceil(total / 10) : 0;
    }

    function onComments(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(detailState.seq)) {
            return;   // 已切到别的本子
        }
        if (ev && ev.id && String(ev.id) !== String(detailState.id)) {
            return;
        }
        var state = detailState.comments;
        state.loading = false;
        state.requested = true;
        state.error = false;
        state.page = ev.page || 1;
        var items = ev.items || [];
        if (state.page === 1) { state.items = []; }
        state.items = state.items.concat(items);

        var box = $('detail-comment-list');
        if (box) {
            // 每次都从 state.items 重建，分页追加后不能把旧节点重复挂回列表。
            box.innerHTML = '';
            if (!state.items.length) {
                box.innerHTML = '<p class="hint">还没有评论。</p>';
            } else {
                state.items.forEach(function (comment) {
                    box.appendChild(renderCommentItem(comment, 0));
                });
            }
        }
        syncCommentReplyHighlight();
        var pageCount = Number(ev.pageCount) || commentsPageCount();
        var hasMore = pageCount > 0 ? state.page < pageCount
                                    : items.length >= 10;
        var moreWrap = $('detail-comment-more-wrap');
        if (moreWrap) {
            moreWrap.classList.toggle('hidden', !hasMore);
        }
        var more = $('btn-detail-comments-more');
        if (more) { more.disabled = false; more.textContent = '加载更多评论'; }
        setDetailCommentRefreshState('刷新评论', false, false, false);
        var info = $('detail-comment-info');
        if (info) {
            var total = ev.total !== undefined
                ? ev.total : (detailState.data || {}).comments;
            info.textContent = '第 ' + state.page + ' 页 · 本页 ' +
                items.length + ' 条' +
                (total ? ' · 共 ' + total + ' 条评论' : '') +
                '';
            info.classList.remove('error');
            var count = $('detail-comment-count');
            if (count && total !== undefined && total !== null) {
                count.textContent = '(' + total + ')';
            }
        }
        if (state.reloadQueued) {
            state.reloadQueued = false;
            requestComments(1);
        }
    }

    function onCommentsError(ev) {
        if (ev && ev.seq !== undefined &&
                Number(ev.seq) !== Number(detailState.seq)) {
            return;
        }
        var state = detailState.comments;
        state.loading = false;
        state.error = true;
        setDetailCommentRefreshState('重试评论', false, false, true);
        var more = $('btn-detail-comments-more');
        if (more) { more.disabled = false; more.textContent = '加载更多评论'; }
        var info = $('detail-comment-info');
        if (info) {
            info.textContent = friendlyCloudError(
                'comments', ev && ev.message) + ' · 点击刷新重试';
            info.classList.add('error');
        }
        if (state.reloadQueued) {
            state.reloadQueued = false;
            requestComments(1);
        }
    }

    function onInterestChanged(ev) {
        var id = String((ev && ev.id) || '');
        if (!id) { return; }
        var state = (ev && ev.state) || '';
        var suppressFeedToast = !!feedState.suppressInterestToast[id];
        delete feedState.suppressInterestToast[id];
        feedState.interest[id] = state;
        updateFeedInterestButtons(id, state);
        Array.prototype.forEach.call(
            document.querySelectorAll('.home-card[data-aid="' + id + '"]'),
            function (card) {
                card.classList.toggle('is-liked', state === 'like');
            });
        if (homeInterestState.open &&
                String(homeInterestState.item &&
                    homeInterestState.item.id) === id) {
            if (state === 'dislike') {
                closeHomeInterestSheet(false, true);
            } else {
                updateHomeInterestSheet();
            }
        }
        if (id === String(detailState.id)) {
            detailState.interest = state;
            updateDetailInterestButtons();
        }
        if (state === 'dislike') {
            // 立刻从当前首页里摘掉这张卡片
            Array.prototype.forEach.call(
                document.querySelectorAll(
                    '.home-card[data-aid="' + id + '"]'),
                function (card) {
                    var section = card.closest('.home-section');
                    card.remove();
                    if (section && !section.querySelector('.home-card')) {
                        section.remove();
                    }
                });
            if (!suppressFeedToast) { toast('已减少此类推荐'); }
        } else if (state === 'like') {
            toast('已记录兴趣，推荐会更多同类');
        } else {
            if (!suppressFeedToast) { toast('已清除兴趣标记'); }
        }
        // 下次进入首页按新的兴趣信号重新加载（缓存已由原生层处理）
        homeState.loaded = false;
    }

    // ------------------------------------------------------------------
    // 下载进度
    // ------------------------------------------------------------------
    function flyDownloadBall(source) {
        var target = document.querySelector(
            '#tabbar .pt-tab[data-key="download"]') ||
            document.querySelector('#tabbar .pt-search');
        if (!source || !target || detailMotionReduced()) {
            if (target && target.animate) {
                target.animate([
                    { transform: 'scale(1)' },
                    { transform: 'scale(1.12)' },
                    { transform: 'scale(1)' }
                ], { duration: 260, easing: 'ease-out' });
            }
            return;
        }
        var sr = source.getBoundingClientRect();
        var tr = target.getBoundingClientRect();
        if (!sr.width || !tr.width) { return; }
        var ball = document.createElement('span');
        ball.className = 'download-flight-ball';
        ball.setAttribute('aria-hidden', 'true');
        var sx = sr.left + sr.width / 2 - 12;
        var sy = sr.top + sr.height / 2 - 12;
        var dx = tr.left + tr.width / 2 - (sr.left + sr.width / 2);
        var dy = tr.top + tr.height / 2 - (sr.top + sr.height / 2);
        ball.style.left = sx + 'px';
        ball.style.top = sy + 'px';
        document.body.appendChild(ball);
        var lift = Math.max(42, Math.min(92, Math.abs(dx) * 0.16));
        var animation = ball.animate([
            { transform: 'translate3d(0,0,0) scale(.42)', opacity: 0 },
            { transform: 'translate3d(' + (dx * .08) + 'px,' +
                (-lift * .25) + 'px,0) scale(1.08)', opacity: 1, offset: .16 },
            { transform: 'translate3d(' + (dx * .56) + 'px,' +
                (-lift + dy * .24) + 'px,0) scale(1.3)', opacity: 1, offset: .56 },
            { transform: 'translate3d(' + (dx * .9) + 'px,' +
                (dy * .72) + 'px,0) scale(.72)', opacity: 1, offset: .84 },
            { transform: 'translate3d(' + dx + 'px,' + dy +
                'px,0) scale(.18)', opacity: 0 }
        ], {
            duration: detailMotionDuration('--motion-dock', 520),
            easing: 'cubic-bezier(.22,.72,.2,1)',
            fill: 'both'
        });
        animation.finished.then(function () {
            ball.remove();
            if (target.animate) {
                target.animate([
                    { transform: 'scale(1)', color: 'var(--color-muted)' },
                    { transform: 'scale(1.18)', color: 'var(--color-primary)' },
                    { transform: 'scale(1)', color: 'var(--color-primary)' }
                ], { duration: 360, easing: 'ease-out' });
            }
        }).catch(function () { ball.remove(); });
    }

    function startDetailDownload(source) {
        if (!detailState.id) { toast('请先查询本子详情'); return; }
        if (downloadState.running) {
            switchTab('download');
            return;
        }
        if (window.JMPillDownload && window.JMPillDownload.begin) {
            window.JMPillDownload.begin();
        }
        flyDownloadBall(source);
        callNative({ action: 'download', ids: [detailState.id] });
    }

    function setProgress(value, maximum) {
        maximum = Math.max(1, maximum || 1);
        var pct = Math.max(0, Math.min(100, Math.round(value * 100 / maximum)));
        if (window.JMDownloadRing && window.JMDownloadRing.progress) {
            window.JMDownloadRing.progress(pct);
        }
        if (window.JMPillDownload && window.JMPillDownload.progress) {
            window.JMPillDownload.progress(pct);
        }
    }

    function setDownloadResumeStatus(text) {
        var box = $('download-resume-status');
        var label = $('download-resume-text');
        if (!box || !label) { return; }
        if (!text) {
            box.classList.add('hidden');
            label.textContent = '';
            return;
        }
        label.textContent = text;
        box.classList.remove('hidden');
    }

    function onDownloadStarted(ev) {
        downloadState.total = ev.total || 0;
        downloadState.running = true;
        downloadState.paused = false;
        downloadState.resumed = !!ev.resumed;
        downloadState.remaining = Math.max(0,
            Number(ev.remaining) || downloadState.total);
        downloadState.doneMax = {};
        setProgress(0, downloadState.total * 100);
        if (window.JMDownloadRing && window.JMDownloadRing.begin) {
            window.JMDownloadRing.begin();
        }
        if (window.JMPillDownload && window.JMPillDownload.begin) {
            window.JMPillDownload.begin();
        }
        setStatus(downloadState.resumed ? '恢复下载' : '下载中', 'info');
        if (downloadState.resumed) {
            setDownloadResumeStatus(
                '已恢复上次任务，剩余 ' + downloadState.remaining + ' 项');
            toast('已恢复上次未完成的下载任务');
        } else {
            setDownloadResumeStatus('');
        }
        setActionsEnabled(false);
    }

    function onDownloadPaused() {
        downloadState.paused = true;
        setStatus('已暂停', 'warn');
        if (window.JMPillDownload && window.JMPillDownload.pause) {
            window.JMPillDownload.pause();
        }
    }

    function onDownloadResumed() {
        downloadState.paused = false;
        setStatus('下载中', 'info');
        if (window.JMPillDownload && window.JMPillDownload.resume) {
            window.JMPillDownload.resume();
        }
    }

    function onImgProgress(ev) {
        var done = Math.max(0, Number(ev.done) || 0);
        var total = Math.max(0, Number(ev.total) || 0);
        var ai = Math.max(0, Number(ev.albumIndex) || 0);
        var at = Math.max(0, Number(ev.albumTotal) || 0);
        var aidKey = String(ev.albumId || '');
        var prevDone = downloadState.doneMax.hasOwnProperty(aidKey) ?
            downloadState.doneMax[aidKey] : -1;
        if (done < prevDone) { done = prevDone; }
        else { downloadState.doneMax[aidKey] = done; }
        var pct = total > 0 ? Math.min(100, Math.round(done * 100 / total)) : 0;

        if (at > 0 && ai > 0) {
            setProgress((ai - 1) * 100 + pct, at * 100);
        } else {
            setProgress(pct, 100);
        }

        if (at > 1 && ai > 0) {
            setStatus('批量下载中 ' + ai + '/' + at, 'info');
        }
        if (downloadState.resumed) {
            var current = ev.title || ev.photoTitle ||
                (ev.albumId ? ('JM' + ev.albumId) : '');
            setDownloadResumeStatus(current
                ? ('正在恢复 ' + current + ' · 剩余 ' +
                    downloadState.remaining + ' 项')
                : ('已恢复上次任务，剩余 ' +
                    downloadState.remaining + ' 项'));
        }
    }

    function onProgress(ev) {
        if (ev && ev.remaining !== undefined) {
            downloadState.remaining = Math.max(0,
                Number(ev.remaining) || 0);
        }
        setProgress(ev.index * 100, ev.total * 100);
        if (downloadState.resumed) {
            setDownloadResumeStatus(downloadState.remaining > 0
                ? ('已恢复上次任务，剩余 ' +
                    downloadState.remaining + ' 项')
                : '正在收尾恢复任务…');
        }
    }

    function onDownloadCancelling() {
        setStatus('取消中', 'warn');
        if (window.JMPillDownload && window.JMPillDownload.cancelling) {
            window.JMPillDownload.cancelling();
        }
    }

    function onDownloadDone(ev) {
        downloadState.running = false;
        downloadState.paused = false;
        downloadState.resumed = false;
        downloadState.remaining = 0;
        setDownloadResumeStatus('');
        setActionsEnabled(downloadState.ready);
        if (ev.cancelled) {
            setStatus('已取消', 'warn');
        } else {
            if (downloadState.total > 0) {
                var max = downloadState.total * 100;
                setProgress(max, max);
            }
            if (ev.ok === 0 && ev.fail > 0) {
                setStatus('下载失败', 'error');
            } else if (ev.fail > 0) {
                setStatus('完成（部分失败）', 'warn');
            } else {
                setStatus('任务完成', 'success');
            }
        }
        var ringOkay = !ev.cancelled && (Number(ev.fail) || 0) === 0;
        if (window.JMDownloadRing && window.JMDownloadRing.finish) {
            window.JMDownloadRing.finish(ringOkay);
        }
        if (window.JMPillDownload && window.JMPillDownload.finish) {
            window.JMPillDownload.finish(ringOkay, !!ev.cancelled);
        }
        (ev.errors || []).forEach(function (e) {
            log('本子 ' + e.id + ' 下载失败：' + e.message, 'ERROR');
        });
    }

    function startSingleDownload() {
        var raw = $('single-id').value.trim();
        var m = raw.match(/\d{5,}/);
        if (!m) { toast('请输入有效的本子ID（5位以上数字）'); return false; }
        callNative({ action: 'download', ids: [m[0]] });
        return true;
    }

    function startBatchDownload() {
        var text = $('batch-ids').value || '';
        var ids = [], seen = {};
        (text.match(/\d{5,}/g) || []).forEach(function (i) {
            if (!seen[i]) { seen[i] = 1; ids.push(i); }
        });
        if (!ids.length) { toast('批量内容为空，或格式不正确'); return false; }
        callNative({ action: 'download', ids: ids });
        return true;
    }

    function startPrimaryDownload() {
        if (!downloadState.ready) { toast('等待 jmcomic 初始化…'); return false; }
        if (downloadState.running) { toast('正在下载中'); return false; }
        if (downloadState.mode === 'batch') {
            return startBatchDownload();
        }
        return startSingleDownload();
    }

    function setDownloadMode(mode) {
        downloadState.mode = mode === 'batch' ? 'batch' : 'single';
        var singleBtn = $('dl-mode-single');
        var batchBtn = $('dl-mode-batch');
        if (singleBtn) {
            singleBtn.classList.toggle('active', downloadState.mode === 'single');
            singleBtn.setAttribute('aria-selected',
                downloadState.mode === 'single' ? 'true' : 'false');
        }
        if (batchBtn) {
            batchBtn.classList.toggle('active', downloadState.mode === 'batch');
            batchBtn.setAttribute('aria-selected',
                downloadState.mode === 'batch' ? 'true' : 'false');
        }
        var singlePane = $('dl-pane-single');
        var batchPane = $('dl-pane-batch');
        if (singlePane) {
            singlePane.classList.toggle('hidden', downloadState.mode !== 'single');
        }
        if (batchPane) {
            batchPane.classList.toggle('hidden', downloadState.mode !== 'batch');
        }
    }

    // ------------------------------------------------------------------
    // 书架
    // ------------------------------------------------------------------
    function updateMigrationStatus(text) {
        var el = $('migration-status');
        if (el) { el.textContent = text; }
    }

    function setMigrationBusy(busy) {
        migrationState.busy = !!busy;
        ['btn-migrate-scan', 'btn-migrate-folder'].forEach(function (id) {
            var btn = $(id);
            if (btn) { btn.disabled = !!busy; }
        });
        Array.prototype.forEach.call(
            document.querySelectorAll('[data-lib-migrate]'),
            function (btn) { btn.disabled = !!busy; }
        );
    }

    function migrateLibrary(mode) {
        if (migrationState.busy) { return; }
        if (mode === 'folder') {
            if (!window.Android ||
                    typeof window.Android.requestMigrationFolder !== 'function') {
                toast('当前环境不支持系统目录选择');
                return;
            }
            setMigrationBusy(true);
            updateMigrationStatus('请在系统页面选择存放旧数据的文件夹…');
            try {
                window.Android.requestMigrationFolder();
            } catch (e) {
                onMigrationError('无法打开目录选择器：' + e);
            }
            return;
        }
        setMigrationBusy(true);
        updateMigrationStatus('正在扫描 PDF、图片目录与 .online 缓存…');
        callNative({ action: 'libraryMigrate' });
    }

    function onMigrationProgress(ev) {
        updateMigrationStatus(ev.message || '正在迁移旧数据…');
    }

    function onMigrationCopyDone(ev) {
        if (!ev.ok) {
            setMigrationBusy(false);
            if (ev.cancelled) {
                updateMigrationStatus('已取消迁移，当前书架未改变');
            } else {
                var message = ev.message || '复制旧数据失败';
                updateMigrationStatus(message);
                toast(message);
            }
            return;
        }
        var text = '已复制 ' + (ev.copiedFiles || 0) + ' 个文件（' +
            fmtBytes(ev.copiedBytes || 0) + '）';
        if (ev.skippedFiles) { text += '，跳过 ' + ev.skippedFiles + ' 个'; }
        if (ev.failedFiles) { text += '，失败 ' + ev.failedFiles + ' 个'; }
        updateMigrationStatus(text + '，正在重建书架…');
        callNative({ action: 'libraryMigrate' });
    }

    function onMigrationDone(ev) {
        setMigrationBusy(false);
        var imported = Number(ev.imported) || 0;
        var updated = Number(ev.updated) || 0;
        var online = Number(ev.online) || 0;
        var total = Number(ev.total) || 0;
        var text = '迁移完成：新增 ' + imported + ' 本，补全 ' + updated +
            ' 本，发现在线缓存 ' + online + ' 个；书架共 ' + total + ' 本';
        updateMigrationStatus(text);
        toast('书架迁移完成：新增 ' + imported + ' 本');
    }

    function onMigrationError(message) {
        setMigrationBusy(false);
        updateMigrationStatus(message);
        toast(message);
    }

    function refreshLibrary() {
        callNative({ action: 'library' });
    }

    function libMetaText(it) {
        var parts = [it.idText || ('JM' + it.id)];
        if (it.authors && it.authors.length) {
            parts.push(it.authors.slice(0, 2).join(' / '));
        }
        if (it.format) { parts.push(it.format); }
        var readStatus = it.readStatus ||
            (it.progress && it.progress.completed ? 'completed' :
                (it.progress ? 'reading' : 'unread'));
        if (readStatus === 'completed') {
            parts.push('已读完');
        } else if (readStatus === 'reading' && it.progress) {
            parts.push('读至 ' +
                Math.round(Math.max(0, Math.min(1,
                    Number(it.progress.ratio) || 0)) * 100) + '%');
        }
        if (it.pageCount) { parts.push(it.pageCount + ' 页'); }
        if (it.sizeText) { parts.push(it.sizeText); }
        if (it.dateText) { parts.push(it.dateText); }
        return parts.join(' · ');
    }

    function libraryFormatKey(it) {
        if (it && it.formatKey) { return String(it.formatKey); }
        var label = String((it && it.format) || '').toLowerCase();
        if (label.indexOf('pdf') >= 0 && label.indexOf('zip') >= 0) {
            return 'pdf+zip';
        }
        if (label.indexOf('pdf') >= 0) { return 'pdf'; }
        if (label.indexOf('zip') >= 0) { return 'zip'; }
        if (label.indexOf('长图') >= 0) { return 'long'; }
        if (label.indexOf('缓存') >= 0) { return 'online'; }
        if (label.indexOf('文件夹') >= 0) { return 'folder'; }
        return 'other';
    }

    function libraryReadStatus(it) {
        if (it && it.readStatus) { return String(it.readStatus); }
        if (it && it.progress) {
            return it.progress.completed ? 'completed' : 'reading';
        }
        return 'unread';
    }

    function libraryFilterActive() {
        return !!(libraryFilterState.query ||
            libraryFilterState.status !== 'all' ||
            libraryFilterState.format !== 'all' ||
            libraryFilterState.sort !== 'recent');
    }

    function libraryFilteredItems() {
        var tokens = String(libraryFilterState.query || '')
            .toLowerCase().split(/\s+/).filter(Boolean);
        var items = (libraryState.items || []).filter(function (it) {
            var haystack = [
                it.id, it.idText, it.title,
                (it.authors || []).join(' '),
                (it.tags || []).join(' '),
                it.format
            ].join(' ').toLowerCase();
            if (!tokens.every(function (token) {
                return haystack.indexOf(token) >= 0;
            })) {
                return false;
            }
            var status = libraryReadStatus(it);
            if (libraryFilterState.status === 'unread' && status !== 'unread') {
                return false;
            }
            if (libraryFilterState.status === 'reading' && status !== 'reading') {
                return false;
            }
            if (libraryFilterState.status === 'completed' &&
                    status !== 'completed') {
                return false;
            }
            if (libraryFilterState.status === 'favorite' && !it.favorite) {
                return false;
            }
            if (libraryFilterState.format !== 'all' &&
                    libraryFormatKey(it) !== libraryFilterState.format) {
                return false;
            }
            return true;
        });
        items.sort(function (left, right) {
            var a, b;
            if (libraryFilterState.sort === 'lastRead') {
                a = Number(left.progress && left.progress.updatedAt) || 0;
                b = Number(right.progress && right.progress.updatedAt) || 0;
                if (b !== a) { return b - a; }
            } else if (libraryFilterState.sort === 'title') {
                a = String(left.title || left.id || '');
                b = String(right.title || right.id || '');
                return a.localeCompare(b, 'zh-CN', { numeric: true });
            } else if (libraryFilterState.sort === 'size') {
                a = Number(left.size) || 0;
                b = Number(right.size) || 0;
                if (b !== a) { return b - a; }
            } else if (libraryFilterState.sort === 'progress') {
                a = Number(left.progress && left.progress.ratio) || 0;
                b = Number(right.progress && right.progress.ratio) || 0;
                if (b !== a) { return b - a; }
            }
            a = Number(left.addedAt) || 0;
            b = Number(right.addedAt) || 0;
            return b - a;
        });
        return items;
    }

    function resetLibraryFilters() {
        libraryFilterState.query = '';
        libraryFilterState.status = 'all';
        libraryFilterState.format = 'all';
        libraryFilterState.sort = 'recent';
        var search = $('lib-search');
        if (search) { search.value = ''; }
        var format = $('lib-format');
        if (format) {
            format.value = 'all';
            if (typeof format._pickerRefresh === 'function') {
                format._pickerRefresh();
            }
        }
        var sort = $('lib-sort');
        if (sort) {
            sort.value = 'recent';
            if (typeof sort._pickerRefresh === 'function') {
                sort._pickerRefresh();
            }
        }
        Array.prototype.forEach.call(
            document.querySelectorAll('#lib-status-filters [data-lib-status]'),
            function (button) {
                button.classList.toggle('active',
                    button.dataset.libStatus === 'all');
            }
        );
    }

    function libPlaceholder() {
        var d = document.createElement('div');
        d.className = 'lib-cover placeholder';
        d.textContent = 'JM';
        return d;
    }

    function openLibraryItem(it) {
        if (!it || !it.id || libraryState.manage ||
                libraryState.openPending) {
            return;
        }
        var id = String(it.id);
        libraryState.openSeq = (libraryState.openSeq || 0) + 1;
        libraryState.openPending = true;
        libraryState.openId = id;
        showLoading('正在打开…', {
            cancelLabel: '取消打开',
            cancelDelay: 450,
            onCancel: cancelLibraryWait
        });
        callNative({
            action: 'libraryView',
            id: it.id,
            seq: libraryState.openSeq
        });
    }

    function syncLibraryActionSheet() {
        var it = libraryState.actionItem;
        if (!it) { return; }
        var title = $('library-action-title');
        var meta = $('library-action-meta');
        var exportBtn = $('btn-library-action-export');
        var grid = $('library-action-grid');
        if (title) title.textContent = it.title || ('JM' + it.id);
        if (meta) meta.textContent = libMetaText(it);
        var canExport = !!(it.hasImages && it.primaryName);
        if (exportBtn) exportBtn.classList.toggle('hidden', !canExport);
        if (grid) grid.classList.toggle('is-single', !canExport);
    }

    function openLibraryActionSheet(it, trigger) {
        if (!it || libraryState.manage) { return; }
        var overlay = $('library-action-sheet');
        if (!overlay) { return; }
        if (libraryState.sheetOpen) {
            closeLibraryActionSheet(true, false);
        }
        if (libraryState.sheetTimer) {
            clearTimeout(libraryState.sheetTimer);
            libraryState.sheetTimer = 0;
        }
        libraryState.actionItem = it;
        libraryState.sheetOpen = true;
        libraryState.sheetOpenedAt = Date.now();
        libraryState.sheetReturnFocus = trigger || null;
        syncLibraryActionSheet();
        overlay.classList.remove('hidden');
        overlay.setAttribute('aria-hidden', 'false');
        requestAnimationFrame(function () {
            if (libraryState.sheetOpen) { overlay.classList.add('is-open'); }
        });
        var close = $('btn-library-action-close');
        if (close) {
            setTimeout(function () {
                if (!libraryState.sheetOpen) { return; }
                try { close.focus({ preventScroll: true }); }
                catch (e) { try { close.focus(); } catch (e2) {} }
            }, 0);
        }
    }

    function closeLibraryActionSheet(immediate, restoreFocus) {
        var overlay = $('library-action-sheet');
        if (!overlay || (!libraryState.sheetOpen &&
                overlay.classList.contains('hidden'))) {
            return;
        }
        libraryState.sheetOpen = false;
        overlay.classList.remove('is-open');
        overlay.setAttribute('aria-hidden', 'true');
        if (libraryState.sheetTimer) {
            clearTimeout(libraryState.sheetTimer);
            libraryState.sheetTimer = 0;
        }
        var finish = function () {
            libraryState.sheetTimer = 0;
            if (libraryState.sheetOpen) { return; }
            overlay.classList.add('hidden');
            var returnFocus = libraryState.sheetReturnFocus;
            libraryState.sheetReturnFocus = null;
            libraryState.actionItem = null;
            if (restoreFocus !== false && returnFocus &&
                    returnFocus.isConnected && returnFocus.focus) {
                try { returnFocus.focus({ preventScroll: true }); }
                catch (e) { try { returnFocus.focus(); } catch (e2) {} }
            }
        };
        if (immediate) {
            finish();
        } else {
            libraryState.sheetTimer = setTimeout(finish, 260);
        }
    }

    function bindLibraryCardPress(row, it) {
        var pressTimer = 0;
        var visualTimer = 0;
        var startX = 0;
        var startY = 0;
        var lastLongPressAt = 0;
        var clearPress = function () {
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; }
            if (visualTimer) { clearTimeout(visualTimer); visualTimer = 0; }
            row.classList.remove('is-long-pressing');
        };
        var trigger = function () {
            pressTimer = 0;
            if (visualTimer) { clearTimeout(visualTimer); visualTimer = 0; }
            row.classList.remove('is-long-pressing');
            if (libraryState.manage || !row.isConnected ||
                    libraryState.sheetOpen ||
                    Date.now() - lastLongPressAt < 700) {
                return;
            }
            lastLongPressAt = Date.now();
            if (window.Android &&
                    typeof window.Android.haptic === 'function') {
                try { window.Android.haptic(); } catch (e) {}
            }
            openLibraryActionSheet(it, row);
        };

        row.addEventListener('pointerdown', function (ev) {
            if (ev.button !== 0 || libraryState.manage) { return; }
            clearPress();
            startX = ev.clientX;
            startY = ev.clientY;
            visualTimer = setTimeout(function () {
                visualTimer = 0;
                if (!libraryState.sheetOpen && !libraryState.manage) {
                    row.classList.add('is-long-pressing');
                }
            }, 120);
            pressTimer = setTimeout(trigger, 520);
        });
        row.addEventListener('pointermove', function (ev) {
            if (!pressTimer) { return; }
            if (Math.abs(ev.clientX - startX) > 12 ||
                    Math.abs(ev.clientY - startY) > 12) {
                clearPress();
            }
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
            row.addEventListener(name, clearPress);
        });
        row.addEventListener('contextmenu', function (ev) {
            ev.preventDefault();
            clearPress();
            if (libraryState.manage) { return; }
            trigger();
        });
        row.addEventListener('click', function (ev) {
            if (libraryState.manage) {
                toggleLibraryChecked(String(it.id), !libraryState.checked[it.id]);
                return;
            }
            if (libraryState.sheetOpen ||
                    Date.now() - lastLongPressAt < 700) {
                ev.preventDefault();
                return;
            }
            openLibraryItem(it);
        });
        row.addEventListener('keydown', function (ev) {
            if (libraryState.manage) { return; }
            if (ev.key === 'ContextMenu' ||
                    (ev.shiftKey && ev.key === 'F10')) {
                ev.preventDefault();
                openLibraryActionSheet(it, row);
                return;
            }
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                openLibraryItem(it);
            }
        });
    }

    function onLibrary(ev) {
        closeLibraryActionSheet(true, false);
        libraryState.items = ev.items || [];
        libraryState.items.forEach(function (it) {
            if (!it.coverUrl) {
                var rel = coverCache[String(it.id)];
                if (rel) { it.coverUrl = rel; }
            }
        });
        var ids = {};
        libraryState.items.forEach(function (it) { ids[String(it.id)] = true; });
        Object.keys(libraryState.checked).forEach(function (aid) {
            if (!ids[aid]) { delete libraryState.checked[aid]; }
        });
        var box = $('library-list');
        box.innerHTML = '';

        if (!libraryState.items.length) {
            box.innerHTML = '<div class="empty">' +
                '<div>暂无已下载的本子。下载完成后会自动出现在这里。</div>' +
                '<div class="empty-actions">' +
                '<button type="button" class="btn small primary" ' +
                'data-lib-migrate="scan">扫描当前目录</button>' +
                '<button type="button" class="btn small soft" ' +
                'data-lib-migrate="folder">从系统目录导入</button>' +
                '</div></div>';
            $('lib-info').textContent = '共 0 个本子';
            setMigrationBusy(migrationState.busy);
            refreshLibManageBar();
            return;
        }
        var visibleItems = libraryFilteredItems();
        var filtering = libraryFilterActive();
        $('lib-info').textContent = (filtering ?
            ('显示 ' + visibleItems.length + ' / 共 ' +
                libraryState.items.length + ' 个本子') :
            ('共 ' + libraryState.items.length + ' 个本子')) +
            (libraryState.manage ? ' · 点选要删除的本子' : '');
        refreshLibManageBar();

        if (!visibleItems.length) {
            box.innerHTML = '<div class="empty">' +
                '<div>没有符合当前条件的本子。</div>' +
                '<div class="empty-actions">' +
                '<button type="button" class="btn small soft" ' +
                'data-lib-reset-filters="true">重置筛选</button>' +
                '</div></div>';
            return;
        }

        visibleItems.forEach(function (it) {
            var row = document.createElement('div');
            row.className = 'lib-item';
            var aid = String(it.id || '');
            row.dataset.aid = aid;
            if (libraryState.manage) {
                row.classList.add('lib-manage');
                if (libraryState.checked[aid]) { row.classList.add('checked'); }
                var check = document.createElement('label');
                check.className = 'lib-check';
                if (libraryState.checked[aid]) {
                    check.classList.add('checked');
                }
                var cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = !!libraryState.checked[aid];
                cb.addEventListener('click', function (e) { e.stopPropagation(); });
                cb.addEventListener('change', function () {
                    toggleLibraryChecked(aid, cb.checked);
                });
                check.addEventListener('click', function (e) {
                    e.stopPropagation();
                });
                check.appendChild(cb);
                row.appendChild(check);
            }

            // 固定结构的封面容器：统一走 libCoverWrap。
            // 它会同时查 item.coverUrl 和 coverCache，所以进入/退出
            // 批量管理、重新渲染书架时不会把已经下载好的封面弄丢。
            row.appendChild(libCoverWrap(it));

            var main = document.createElement('div');
            main.className = 'lib-main';
            var title = document.createElement('div');
            title.className = 'lib-title';
            title.textContent = it.title || ('JM' + it.id);
            var meta = document.createElement('div');
            meta.className = 'lib-meta';
            meta.textContent = libMetaText(it);
            main.appendChild(title);
            main.appendChild(meta);
            row.appendChild(main);

            // 普通模式：整张本子卡片都可点击打开；管理模式：整行点击 = 勾选
            if (!libraryState.manage) {
                row.classList.add('lib-openable');
                row.tabIndex = 0;
                row.setAttribute('role', 'button');
                row.setAttribute('aria-label',
                    '打开 ' + (it.title || ('JM' + it.id)));
            }
            bindLibraryCardPress(row, it);

            box.appendChild(row);
        });
    }

    function setMainContentInert(active) {
        if (active) {
            if (inertReturnState.length) { return; }
            var seen = [];
            [
                document.querySelector('main.screen'),
                $('tabbar'), $('gallery'), $('library-action-sheet'),
                $('detail-more-sheet'), $('home-interest-sheet'),
                $('detail-comment-sheet'), $('loading')
            ].forEach(function (el) {
                if (!el || seen.indexOf(el) >= 0) { return; }
                seen.push(el);
                inertReturnState.push({
                    el: el,
                    hadInert: el.hasAttribute('inert'),
                    ariaHidden: el.getAttribute('aria-hidden')
                });
                el.setAttribute('inert', '');
                el.setAttribute('aria-hidden', 'true');
            });
            return;
        }
        inertReturnState.forEach(function (item) {
            if (!item.hadInert) { item.el.removeAttribute('inert'); }
            if (item.ariaHidden === null) {
                item.el.removeAttribute('aria-hidden');
            } else {
                item.el.setAttribute('aria-hidden', item.ariaHidden);
            }
        });
        inertReturnState = [];
    }

    function focusWhenVisible(target) {
        if (!target) { return; }
        setTimeout(function () {
            try { target.focus({ preventScroll: true }); }
            catch (e) { try { target.focus(); } catch (e2) {} }
        }, 0);
    }

    function showConfirm(text, okLabel, onOk, danger, returnFocus) {
        modalConfirmAction = typeof onOk === 'function' ? onOk : null;
        var ok = $('modal-ok');
        if (ok) {
            ok.textContent = okLabel || '确定';
            ok.className = danger ? 'btn danger' : 'btn primary';
        }
        $('modal-text').textContent = text;
        var modal = $('modal');
        if (modal.classList.contains('hidden')) {
            modalReturnFocus = returnFocus || document.activeElement;
            setMainContentInert(true);
        }
        modal.setAttribute('aria-hidden', 'false');
        modal.classList.remove('hidden');
        focusWhenVisible($('modal-box') || ok);
    }

    function openConfirm(text, okLabel, onOk) {
        showConfirm(text, okLabel, onOk, false);
    }

    function closeConfirm() {
        var wasOpen = !$('modal').classList.contains('hidden');
        modalConfirmAction = null;
        var ok = $('modal-ok');
        if (ok) {
            ok.textContent = '确定删除';
            ok.className = 'btn danger';
        }
        $('modal').setAttribute('aria-hidden', 'true');
        $('modal').classList.add('hidden');
        if (wasOpen) {
            setMainContentInert(false);
            var restore = modalReturnFocus;
            modalReturnFocus = null;
            if (restore && restore.focus) {
                try { restore.focus({ preventScroll: true }); }
                catch (e) { try { restore.focus(); } catch (e2) {} }
            }
        }
    }

    function askLibraryDelete(it) {
        libraryState.pendingDelete = it;
        showConfirm(
            '确定删除「' + (it.title || (it.idText || it.id)) + '」吗？\n\n' +
            (it.idText || ('本子 ' + it.id)) +
            ' 对应的文件/文件夹会从磁盘删除，且不可恢复。',
            '确定删除', null, true
        );
    }

    function onLibraryDeleted(ev) {
        toast(ev.message || (ev.ok ? '已删除' : '删除失败'));
        refreshLibrary();
    }

    // ---- 书架批量管理 ----
    function toggleLibraryChecked(aid, checked) {
        aid = String(aid);
        if (checked) {
            libraryState.checked[aid] = true;
        } else {
            delete libraryState.checked[aid];
        }
        var rows = document.querySelectorAll('#library-list .lib-item');
        Array.prototype.forEach.call(rows, function (row) {
            if (row.dataset.aid === aid) {
                row.classList.toggle('checked', !!checked);
                var cb = row.querySelector('input[type="checkbox"]');
                if (cb) { cb.checked = !!checked; }
                var mark = row.querySelector('.lib-check');
                if (mark) { mark.classList.toggle('checked', !!checked); }
            }
        });
        refreshLibManageBar();
    }

    function refreshLibManageBar() {
        var bar = $('lib-batch-bar');
        if (!bar) { return; }
        bar.classList.toggle('hidden', !libraryState.manage);
        var btn = $('btn-lib-manage');
        if (btn) {
            btn.textContent = '管理';
            btn.classList.toggle('hidden', !!libraryState.manage);
        }
        var count = Object.keys(libraryState.checked).length;
        var countEl = $('lib-selected-count');
        if (countEl) { countEl.textContent = '已选 ' + count; }
        var delBtn = $('btn-lib-delete-selected');
        if (delBtn) { delBtn.disabled = count === 0; }
        var allBtn = $('btn-lib-select-all');
        if (allBtn) {
            var visible = libraryFilteredItems();
            var visibleSelected = visible.filter(function (it) {
                return !!libraryState.checked[String(it.id)];
            }).length;
            var all = visible.length > 0 &&
                visibleSelected === visible.length;
            allBtn.textContent = all ? '取消全选' : '全选';
        }
    }

    function toggleLibraryManage() {
        libraryState.manage = !libraryState.manage;
        libraryState.checked = {};
        $('lib-batch-bar').classList.toggle('hidden', !libraryState.manage);
        refreshLibManageBar();
        onLibrary({ items: libraryState.items });
    }

    function selectAllLibrary() {
        var visible = libraryFilteredItems();
        var visibleSelected = visible.filter(function (it) {
            return !!libraryState.checked[String(it.id)];
        }).length;
        if (visible.length && visibleSelected === visible.length) {
            libraryState.checked = {};
        } else {
            libraryState.checked = {};
            visible.forEach(function (it) {
                libraryState.checked[String(it.id)] = true;
            });
        }
        onLibrary({ items: libraryState.items });
    }

    function deleteSelectedLibrary() {
        var ids = Object.keys(libraryState.checked);
        if (!ids.length) { return; }
        libraryState.pendingBatch = ids;
        showConfirm(
            '确定删除选中的 ' + ids.length + ' 个本子吗？\n\n' +
            '每个本子对应的文件/文件夹都会从磁盘删除，且不可恢复。',
            '确定删除', null, true
        );
    }

    function onLibraryDeletedMany(ev) {
        toast(ev.message || '批量删除完成');
        libraryState.manage = false;
        libraryState.checked = {};
        libraryState.pendingBatch = null;
        refreshLibManageBar();
        refreshLibrary();
    }

    // ------------------------------------------------------------------
    // 收藏
    // ------------------------------------------------------------------
    function refreshFavorites() {
        callNative({ action: 'favorites' });
    }

    function libCoverWrap(it) {
        var wrap = document.createElement('div');
        wrap.className = 'lib-cover-wrap';
        var ph = document.createElement('span');
        ph.textContent = 'JM';
        wrap.appendChild(ph);
        var img = document.createElement('img');
        img.className = 'lib-cover';
        img.loading = 'lazy';
        img.dataset.coverAid = String(it.id || '');
        img.onload = function () {
            img.classList.add('loaded');
            ph.style.display = 'none';
        };
        img.onerror = function () {
            img.classList.remove('loaded');
            ph.style.display = '';
        };
        var rel = it.coverUrl || coverCache[String(it.id || '')];
        if (rel) { img.src = LIB_BASE + rel; }
        wrap.appendChild(img);
        return wrap;
    }

    function onFavorites(ev) {
        favoritesState.items = ev.items || [];
        favoritesState.items.forEach(function (it) {
            if (!it.coverUrl) {
                var rel = coverCache[String(it.id)];
                if (rel) { it.coverUrl = rel; }
            }
        });
        var box = $('favorites-list');
        if (!box) { return; }
        box.innerHTML = '';
        $('fav-info').textContent = '共 ' + favoritesState.items.length + ' 个收藏';

        if (!favoritesState.items.length) {
        box.innerHTML = '<div class="empty">还没有收藏。进入本子详情后点「收藏」即可加入这里。</div>';
            return;
        }

        favoritesState.items.forEach(function (it) {
            var row = document.createElement('div');
            row.className = 'lib-item';
            row.appendChild(libCoverWrap(it));

            var main = document.createElement('div');
            main.className = 'lib-main';
            var title = document.createElement('div');
            title.className = 'lib-title';
            title.textContent = it.title || ('JM' + it.id);
            var meta = document.createElement('div');
            meta.className = 'lib-meta';
            var bits = ['JM' + it.id];
            if (it.tags && it.tags.length) { bits.push(it.tags.slice(0, 4).join(' / ')); }
            if (it.dateText) { bits.push(it.dateText); }
            meta.textContent = bits.join(' · ');
            main.appendChild(title);
            main.appendChild(meta);
            row.appendChild(main);

            var actions = document.createElement('div');
            actions.className = 'lib-actions';
            var detailBtn = document.createElement('button');
            detailBtn.className = 'btn small soft';
            detailBtn.textContent = '详情';
            detailBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                openDetail(it.id);
            });
            var removeBtn = document.createElement('button');
            removeBtn.className = 'btn small danger';
            removeBtn.textContent = '取消';
            removeBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                callNative({ action: 'favoriteRemove', id: it.id });
            });
            actions.appendChild(detailBtn);
            actions.appendChild(removeBtn);
            row.appendChild(actions);

            row.addEventListener('click', function (e) {
                if (e.target === row || e.target === main ||
                    e.target === title || e.target === meta) {
                    openDetail(it.id);
                }
            });
            box.appendChild(row);
        });
    }

    function onFavoriteChanged(ev) {
        var id = String(ev.id || '');
        var button = $('btn-detail-favorite');
        if (detailState.favoriteBusy &&
                id === String(detailState.favoritePendingId || '')) {
            detailState.favoriteBusy = false;
            detailState.favoritePendingId = '';
        }
        if (id === String(detailState.id || '')) {
            detailState.favorite = !!ev.favorite;
            if (button) {
                clearDetailAnimation(button, 'is-favorite-pressing');
            }
            updateDetailFavoriteBtn();
            if (button) {
                if (ev.favorite) {
                    playDetailAnimation(button, 'is-favorite-success',
                        detailMotionDuration('--motion-jelly', 760),
                        updateDetailFavoriteBtn);
                } else if (ev.removed !== false) {
                    playDetailAnimation(button, 'is-favorite-cancel',
                        detailMotionDuration('--motion-state', 240),
                        updateDetailFavoriteBtn);
                }
                updateDetailFavoriteBtn();
            }
        }
        if (ev.removed === false && ev.favorite === false) {
            toast('收藏中没有这个本子');
        } else {
            toast(ev.favorite ? '已收藏' : '已取消收藏');
        }
        if (!$('page-favorites').classList.contains('hidden')) {
            refreshFavorites();
        }
    }

    // ------------------------------------------------------------------
    // 本子之神（独立 AI 对话页）
    // ------------------------------------------------------------------
    function appendOracle(who, message, kind) {
        var box = $('oracle-chat');
        if (!box) { return; }
        var msg = document.createElement('div');
        msg.className = 'oracle-msg ' + (kind || 'ai');
        var head = document.createElement('div');
        head.className = 'who';
        head.textContent = who;
        var body = document.createElement('div');
        body.className = 'body';
        body.textContent = message;
        msg.appendChild(head);
        msg.appendChild(body);
        box.appendChild(msg);
        var scroll = document.querySelector('#page-oracle .page-scroll');
        if (scroll) { scroll.scrollTop = scroll.scrollHeight; }
    }

    function setOracleSuggestions(visible) {
        var box = $('oracle-suggestions');
        if (box) { box.classList.toggle('hidden', !visible); }
    }

    function oracleReason(message) {
        var text = String(message || '未知原因');
        var low = text.toLowerCase();
        if (low.indexOf('resolve') >= 0 || low.indexOf('getaddrinfo') >= 0 ||
            low.indexOf('dns') >= 0 || low.indexOf('curl: (6)') >= 0) {
            return '网卡 / DNS 解析失败';
        }
        if (low.indexOf('timeout') >= 0 || low.indexOf('timed out') >= 0) {
            return '网络超时';
        }
        if (low.indexOf('connect') >= 0) { return '网络连接失败'; }
        if (low.indexOf('500') >= 0 || low.indexOf('502') >= 0 ||
            low.indexOf('503') >= 0) {
            return '站点服务器异常';
        }
        return text.length > 120 ? text.slice(0, 120) + '…' : text;
    }

    function oracleElapsed() {
        return Math.max(0, Math.floor(
            (Date.now() - (oracleState.thinkStart || Date.now())) / 1000));
    }

    function oracleThinkingTick() {
        var el = oracleState.thinkEl;
        if (!el) { return; }
        var text = el.querySelector('.think-text');
        if (!text) { return; }
        var secs = oracleElapsed();
        var dots = ['…', '……', '………'][secs % 3];
        text.textContent = '本子之神正在搜索并核对标签' + dots + '  ' + secs + 's';
    }

    function oracleThinkingStart() {
        oracleThinkingStop();
        var box = $('oracle-chat');
        if (!box) { return; }
        var row = document.createElement('div');
        row.className = 'oracle-thinking';
        var spinner = document.createElement('span');
        spinner.className = 'spinner';
        spinner.setAttribute('aria-hidden', 'true');
        var text = document.createElement('span');
        text.className = 'think-text';
        row.appendChild(spinner);
        row.appendChild(text);
        box.appendChild(row);
        oracleState.thinkEl = row;
        oracleState.thinkStart = Date.now();
        oracleState.thinkTimer = setInterval(oracleThinkingTick, 500);
        oracleThinkingTick();
        var scroll = document.querySelector('#page-oracle .page-scroll');
        if (scroll) { scroll.scrollTop = scroll.scrollHeight; }
    }

    function oracleThinkingStop() {
        if (oracleState.thinkTimer) {
            clearInterval(oracleState.thinkTimer);
            oracleState.thinkTimer = null;
        }
    }

    function oracleThinkingFinish(items, errors) {
        oracleThinkingStop();
        var el = oracleState.thinkEl;
        if (!el) { return; }
        var text = el.querySelector('.think-text');
        var secs = oracleElapsed();
        el.classList.remove('done', 'error');
        if (items && items.length) {
            el.classList.add('done');
            if (text) {
                text.textContent = '塔台：已找到 ' + items.length +
                    ' 本（用时 ' + secs + 's）';
            }
        } else if (errors && errors.length) {
            el.classList.add('error');
            if (text) {
                text.textContent = '坠机了：' + oracleReason(errors[0]) +
                    '（用时 ' + secs + 's）';
            }
        } else {
            el.classList.add('done');
            if (text) {
                text.textContent = '塔台：没有找到符合条件的航班（用时 ' +
                    secs + 's）';
            }
        }
        oracleState.thinkEl = null;
    }

    function updateOracleResultTools() {
        var tools = $('oracle-result-tools');
        if (tools) {
            tools.classList.toggle('hidden', !oracleState.resultCount);
        }
        var btn = $('btn-oracle-results-toggle');
        if (btn) {
            btn.textContent = oracleState.resultsCollapsed ?
                ('展开结果 (' + oracleState.resultCount + ')') : '折叠结果';
        }
        var box = $('oracle-results');
        if (box) {
            box.classList.toggle('hidden', !!oracleState.resultsCollapsed);
        }
    }

    function toggleOracleResults() {
        if (!oracleState.resultCount) { return; }
        oracleState.resultsCollapsed = !oracleState.resultsCollapsed;
        updateOracleResultTools();
    }

    function oracleBackToTop() {
        var scroll = document.querySelector('#page-oracle .page-scroll');
        if (!scroll) { return; }
        try {
            scroll.scrollTo({top: 0, behavior: 'smooth'});
        } catch (e) {
            scroll.scrollTop = 0;
        }
    }

    function askOracle() {
        if (oracleState.busy) { return; }
        if (!downloadState.ready) {
            toast('等待 jmcomic 初始化…');
            return;
        }
        var input = $('oracle-input');
        var query = ((input && input.value) || '').trim();
        if (!query) {
            toast('请输入想看的类型');
            return;
        }
        oracleState.busy = true;
        setOracleSuggestions(false);
        $('btn-oracle-send').disabled = true;
        $('oracle-status').textContent = oracleState.apiConfigured ?
            'Agent 规划中…' : '正在翻书…';
        $('oracle-status').className = 'status-pill info';
        setStatus('本子之神检索中', 'info');
        appendOracle('你', query, 'user');
        input.value = '';
        oracleThinkingStart();
        callNative({ action: 'oracle', query: query });
    }

    function onOracle(ev) {
        oracleState.busy = false;
        $('btn-oracle-send').disabled = false;
        var plan = ev.ai || {};
        var items = ev.items || [];
        oracleState.items = items;
        var reply = [];
        if (plan.interests && plan.interests.length) {
            reply.push('我识别到：' + plan.interests.join('、') + '。');
        }
        if (plan.agent_error) { reply.push(String(plan.agent_error)); }
        if (plan.description) { reply.push(plan.description); }
        var hadErrors = !!(plan.errors && plan.errors.length);
        oracleThinkingFinish(items, hadErrors ? plan.errors : null);
        if (items.length) {
            reply.push('找到 ' + items.length + ' 本相关本子，已按相关度排好。');
        } else if (hadErrors) {
            // 客户端初始化 / 域名 / 网络失败：明确告诉用户是检索失败，
            // 不要伪装成「没有找到相关本子」。
            reply.push('检索失败：' + plan.errors[0]);
            reply.push('检查网络后重试；若持续失败，可在设置里打开运行日志。');
        } else {
            reply.push('没有找到相关本子。换一种说法，或补上作者 / 作品名 / 更具体的标签。');
        }
        appendOracle('本子之神', reply.join('\n'),
                     items.length ? 'ai' : 'error');
        var box = $('oracle-results');
        box.innerHTML = '';
        items.forEach(function (it, idx) {
            box.appendChild(makeResultRow(it, idx, null));
        });
        $('oracle-info').textContent = items.length ?
            '找到 ' + items.length + ' 本 · 已按相关度排序' :
            (hadErrors ? '检索失败，请查看运行日志' : '暂无结果');
        $('oracle-status').textContent = items.length ? '回答完成' :
            (hadErrors ? '检索失败' : '暂无结果');
        $('oracle-status').className = 'status-pill ' +
            (items.length ? 'success' : (hadErrors ? 'error' : 'warn'));
        setStatus(items.length ? '本子之神已找到结果' :
                  (hadErrors ? '本子之神检索失败' : '暂无结果'),
                  items.length ? 'success' : (hadErrors ? 'error' : 'warn'));
        setOracleSuggestions(!items.length);
        oracleState.resultCount = items.length;
        oracleState.resultsCollapsed = false;
        updateOracleResultTools();
        // 有多条结果时，把结果区起点滚到视口顶部，避免用户还要手动往下找。
        // 工具条在滚动区外，不参与这里的滚动锚点。
        if (items.length) {
            var info = $('oracle-info');
            if (info && typeof info.scrollIntoView === 'function') {
                info.scrollIntoView({block: 'start'});
            }
        }
        if (ev.query) { log('本子之神：' + ev.query + ' → ' + items.length + ' 本', 'INFO'); }
        if (hadErrors) {
            plan.errors.slice(0, 2).forEach(function (err) {
                log('本子之神检索错误：' + err, 'WARN');
            });
        }
    }

    function onOracleError(message) {
        oracleState.busy = false;
        $('btn-oracle-send').disabled = false;
        oracleThinkingFinish([], [message]);
        $('oracle-status').textContent = '翻书失败';
        $('oracle-status').className = 'status-pill error';
        appendOracle('本子之神', '翻书失败：' + message, 'error');
        setOracleSuggestions(true);
        setStatus('本子之神检索失败', 'error');
    }

    function clearOracle() {
        oracleThinkingStop();
        oracleState.thinkEl = null;
        oracleState.resultCount = 0;
        oracleState.resultsCollapsed = false;
        var box = $('oracle-chat');
        if (box) { box.innerHTML = ''; }
        var results = $('oracle-results');
        if (results) { results.innerHTML = ''; }
        updateOracleResultTools();
        oracleState.items = [];
        $('oracle-info').textContent = '描述你想看的类型，本子之神会联想关键词和标签。';
        $('oracle-status').textContent = '等待提问';
        $('oracle-status').className = 'status-pill info';
        setOracleSuggestions(true);
        appendOracle('本子之神', '对话已清空。告诉我你想看什么类型？', 'ai');
    }

    // ------------------------------------------------------------------
    // 内置阅读器（整页覆盖层 + 上一页/下一页）
    // ------------------------------------------------------------------
    function syncReaderSettingsControls() {
        Array.prototype.forEach.call(
            document.querySelectorAll('[data-reader-layout]'),
            function (button) {
                var active = button.dataset.readerLayout ===
                    navConfig.readerLayout;
                button.classList.toggle('active', active);
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
        );
        Array.prototype.forEach.call(
            document.querySelectorAll('[data-reader-rtl]'),
            function (button) {
                var active = (button.dataset.readerRtl === 'true') ===
                    !!navConfig.readerRtl;
                button.classList.toggle('active', active);
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
        );
        Array.prototype.forEach.call(
            document.querySelectorAll('[data-reader-orientation]'),
            function (button) {
                var active = button.dataset.readerOrientation ===
                    navConfig.readerOrientation;
                button.classList.toggle('active', active);
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
            }
        );
        var brightness = Number(navConfig.readerBrightness);
        var manual = isFinite(brightness) && brightness >= 0;
        var slider = $('reader-brightness');
        if (slider) {
            slider.value = String(manual ?
                Math.max(5, Math.min(100, Math.round(brightness * 100))) : 70);
        }
        var value = $('reader-brightness-value');
        if (value) {
            value.textContent = manual ?
                ('当前 ' + Math.round(brightness * 100) + '%') : '跟随系统';
        }
        var systemButton = $('btn-reader-brightness-system');
        if (systemButton) {
            systemButton.setAttribute('aria-pressed', manual ? 'false' : 'true');
            systemButton.classList.toggle('active', !manual);
        }
        var volume = $('reader-volume-keys');
        if (volume) { volume.checked = !!navConfig.readerVolumeKeys; }
    }

    function readerSettingsPayload() {
        return {
            reader_layout: navConfig.readerLayout,
            reader_rtl: !!navConfig.readerRtl,
            reader_brightness: Number(navConfig.readerBrightness),
            reader_orientation: navConfig.readerOrientation,
            reader_volume_keys: !!navConfig.readerVolumeKeys
        };
    }

    function schedulePersistReaderSettings() {
        clearTimeout(readerSettingsPersistTimer);
        readerSettingsPersistTimer = setTimeout(function () {
            readerSettingsPersistTimer = 0;
            callNative({
                action: 'setConfig',
                config: readerSettingsPayload()
            });
        }, 320);
    }

    function flushPersistReaderSettings() {
        if (!readerSettingsPersistTimer) { return; }
        clearTimeout(readerSettingsPersistTimer);
        readerSettingsPersistTimer = 0;
        callNative({
            action: 'setConfig',
            config: readerSettingsPayload()
        });
    }

    function applyNativeReaderSession(active) {
        if (!(window.Android &&
                typeof window.Android.setReaderSession === 'function')) {
            return;
        }
        try {
            window.Android.setReaderSession(
                !!active,
                Number(navConfig.readerBrightness),
                String(navConfig.readerOrientation || 'auto'),
                !!navConfig.readerVolumeKeys
            );
        } catch (e) {}
    }

    function setReaderBackgroundInert(active) {
        if (active) {
            if (readerSettingsState.inertState.length) { return; }
            [
                document.querySelector('.gallery-bar'),
                document.querySelector('.gallery-stage'),
                document.querySelector('.gallery-jumpbar'),
                document.querySelector('.gallery-foot')
            ].forEach(function (el) {
                if (!el) { return; }
                readerSettingsState.inertState.push({
                    el: el,
                    hadInert: el.hasAttribute('inert'),
                    ariaHidden: el.getAttribute('aria-hidden')
                });
                el.setAttribute('inert', '');
                el.setAttribute('aria-hidden', 'true');
            });
            return;
        }
        readerSettingsState.inertState.forEach(function (item) {
            if (!item.hadInert) { item.el.removeAttribute('inert'); }
            if (item.ariaHidden === null) {
                item.el.removeAttribute('aria-hidden');
            } else {
                item.el.setAttribute('aria-hidden', item.ariaHidden);
            }
        });
        readerSettingsState.inertState = [];
    }

    function openReaderSettings(trigger) {
        if ($('gallery').classList.contains('hidden')) { return; }
        var sheet = $('reader-settings-sheet');
        if (!sheet) { return; }
        syncReaderSettingsControls();
        readerSettingsState.open = true;
        readerSettingsState.returnFocus = trigger || $('gallery-settings-open');
        sheet.classList.remove('hidden');
        sheet.setAttribute('aria-hidden', 'false');
        var openButton = $('gallery-settings-open');
        if (openButton) { openButton.setAttribute('aria-expanded', 'true'); }
        setReaderBackgroundInert(true);
        focusWhenVisible($('reader-settings-close') ||
            $('reader-settings-panel'));
    }

    function closeReaderSettings(restoreFocus) {
        var sheet = $('reader-settings-sheet');
        if (!sheet) { return; }
        flushPersistReaderSettings();
        readerSettingsState.open = false;
        sheet.classList.add('hidden');
        sheet.setAttribute('aria-hidden', 'true');
        var openButton = $('gallery-settings-open');
        if (openButton) { openButton.setAttribute('aria-expanded', 'false'); }
        setReaderBackgroundInert(false);
        if (restoreFocus !== false) {
            var target = readerSettingsState.returnFocus || openButton;
            readerSettingsState.returnFocus = null;
            if (target && target.isConnected) {
                focusWhenVisible(target);
            }
        } else {
            readerSettingsState.returnFocus = null;
        }
    }

    function galleryUsesDualPage() {
        return galleryState.display !== 'scroll' &&
            navConfig.readerLayout === 'dual';
    }

    function galleryPageSpan() {
        return galleryUsesDualPage() ? 2 : 1;
    }

    function galleryAlignIndex(raw) {
        var total = Math.max(0, Number(galleryState.totalPages) || 0);
        var index = Math.max(0, Number(raw) || 0);
        if (total) { index = Math.min(total - 1, index); }
        if (galleryUsesDualPage()) {
            index -= index % 2;
        }
        return Math.max(0, index);
    }

    function readerStepFromVolume(delta) {
        if ($('gallery').classList.contains('hidden') ||
                readerSettingsState.open) {
            return;
        }
        if (galleryState.display === 'scroll') {
            var box = $('gallery-scroll');
            if (!box) { return; }
            var top = Math.max(0, Math.min(
                box.scrollHeight - box.clientHeight,
                box.scrollTop + delta * box.clientHeight * 0.86));
            if (typeof box.scrollTo === 'function') {
                box.scrollTo({ top: top, behavior: 'smooth' });
            } else {
                box.scrollTop = top;
            }
            return;
        }
        galleryStep(delta);
    }

    function galleryAlbumKey(id) {
        var s = String(id || '');
        var m = s.match(/\[JM(\d+)\]/i) || s.match(/^JM(\d+)$/i);
        return m ? m[1] : s;
    }

    function galleryPageAt(i) {
        return (galleryState.pages && galleryState.pages[i]) || null;
    }

    function galleryLoadedCount() {
        var pages = galleryState.pages || [];
        var n = 0;
        for (var i = 0; i < pages.length; i++) {
            if (pages[i]) { n++; }
        }
        return n;
    }

    function galleryIndicatorText() {
        var total = galleryState.totalPages || 0;
        if (galleryState.display === 'scroll') {
            var s = '共 ' + total + ' 页 · 上下滑动';
            if (galleryState.online) {
                s += ' · 已加载 ' + galleryLoadedCount() + '/' + total;
            }
            return s;
        }
        var dual = galleryUsesDualPage() && galleryState.index + 1 < total;
        var text = dual ?
            ((galleryState.index + 1) + '–' + (galleryState.index + 2) +
                ' / ' + total) :
            ((galleryState.index + 1) + ' / ' + total);
        if (galleryState.online) {
            text += ' · 已加载 ' + galleryLoadedCount() + '/' + total;
        }
        return text;
    }

    function galleryRequestPage(i) {
        if (!galleryState.online) { return; }
        i = Number(i);
        if (!isFinite(i) || i < 0 || i >= galleryState.totalPages) { return; }
        if (galleryPageAt(i)) { return; }
        var key = 'p' + i;
        if (galleryState.requestedPages[key]) { return; }
        galleryState.requestedPages[key] = true;
        callNative({
            action: 'onlinePageRequest',
            seq: onlineSeq,
            pageIndex: i
        });
    }

    function galleryClearStage(text) {
        var img = $('gallery-img');
        if (img) {
            img.classList.add('hidden');
            img.removeAttribute('src');
        }
        var imgB = $('gallery-img-b');
        if (imgB) {
            imgB.classList.add('hidden');
            imgB.removeAttribute('src');
        }
        var box = $('gallery-scroll');
        if (box) {
            box.classList.add('hidden');
            box.innerHTML = '';
        }
        var stage = document.querySelector('.gallery-stage');
        if (stage) { stage.classList.remove('scroll-mode'); }
        var pages = $('gallery-pages');
        if (pages) {
            pages.classList.remove('dual', 'rtl');
            pages.classList.add('single');
        }
        $('gallery-ind').textContent = '正在加载…';
        $('gallery-prev').classList.add('hidden');
        $('gallery-next').classList.add('hidden');
        showGalleryRetry(false);
        galleryUpdateJumpUI();
        setGalleryChapterButton();
        showGalleryLoading(text || '正在加载…');
    }

    function cancelLibraryWait() {
        var cancelledId = libraryState.openId;
        var cancelledSeq = libraryState.openSeq;
        libraryState.openPending = false;
        libraryState.openId = '';
        libraryState.openSeq = (libraryState.openSeq || 0) + 1;
        if (window.Android &&
                typeof window.Android.cancelLibraryRender === 'function') {
            try {
                window.Android.cancelLibraryRender(Number(cancelledSeq) || 0);
            } catch (e) {}
        }
        hideLoading();
        setStatus('已取消', 'warn');
        log('已取消打开本子' +
            (cancelledId ? '：' + cancelledId : ''), 'WARN');
        toast('已取消打开');
    }

    function onLibraryImages(ev) {
        if (!libraryState.openPending) {
            log('忽略已取消的打开请求', 'WARN');
            return;
        }
        if (libraryState.openId && ev && ev.id !== undefined &&
                String(ev.id) !== String(libraryState.openId)) {
            return;
        }
        if (ev && ev.seq !== undefined && Number(ev.seq) > 0 &&
                Number(ev.seq) !== Number(libraryState.openSeq)) {
            return;
        }
        libraryState.openPending = false;
        libraryState.openId = '';
        hideLoading();
        showGalleryRetry(false);
        galleryState.online = false;
        galleryState.scope = 'local';
        galleryState.albumId = galleryAlbumKey(ev.id);
        galleryState.photoIndex = 0;
        galleryState.photoCount = 0;
        galleryState.images = ev.images || [];
        galleryState.pages = galleryState.images.slice();
        galleryState.totalPages = galleryState.pages.length;
        galleryState.pageErrors = {};
        galleryState.requestedPages = {};
        galleryState.index = 0;
        if (!galleryState.totalPages) {
            toast('没有可显示的图片');
            return;
        }
        $('gallery-title').textContent = ev.title || ('本子 ' + ev.id);
        openGalleryView(ev.display, ev.progress);
        // PDF 等由 Kotlin 渲染的条目不会带 progress，主动查询一次
        if (!ev.progress && galleryState.albumId) {
            callNative({ action: 'readerProgressGet', id: galleryState.albumId,
                         scope: 'local' });
        }
    }

    function openGalleryView(display, progress) {
        galleryState.display = display === 'scroll' ? 'scroll' : 'paged';
        galleryState.firstLoaded = false;
        galleryState.progress = progress || null;
        galleryState.progressApplied = false;
        galleryState.pendingScrollRatio = null;
        galleryState.pendingJumpIndex = null;
        galleryState.pageErrorLogCount = 0;
        galleryState.restoreUntil = 0;
        galleryState.index = 0;
        var total = galleryState.totalPages || 0;
        var loadingText = galleryState.display === 'scroll' ?
            '正在加载图片…' : '正在加载第 1 页…';
        if (progress) {
            var idx = Math.max(0, Number(progress.index) || 0);
            idx = galleryAlignIndex(idx);
            if (galleryState.display !== 'scroll' && idx > 0 && idx < total) {
                galleryState.index = idx;
                loadingText = galleryUsesDualPage() ?
                    ('正在恢复到第 ' + (idx + 1) + '–' +
                        Math.min(total, idx + 2) + ' 页…') :
                    ('正在恢复到第 ' + (idx + 1) + ' 页…');
            }
            if (galleryState.display === 'scroll') {
                var ratio = Number(progress.scrollRatio);
                // 旧进度 / 在线阅读的翻页进度没有 scrollRatio：
                // 用页码比例兜底，长图打开时也能落到上次的位置。
                if (!isFinite(ratio) && total > 1) {
                    idx = Math.min(idx, total - 1);
                    ratio = idx / (total - 1);
                }
                if (isFinite(ratio)) {
                    galleryState.pendingScrollRatio =
                        Math.max(0, Math.min(1, ratio));
                    // 8 秒恢复窗口：长图/PDF 的页面陆续加载时持续校准，
                    // 超过窗口或用户主动滑动就停止。
                    galleryState.restoreUntil = Date.now() + 8000;
                    loadingText = idx > 0 ?
                        ('正在恢复到第 ' + (idx + 1) + ' 页…') : loadingText;
                }
            }
            galleryState.progressApplied = true;
        }
        $('gallery').classList.remove('hidden');
        applyNativeReaderSession(true);
        showGalleryLoading(loadingText);
        renderGallery();
    }

    function onOnlineImages(ev) {
        if (ev && ev.seq !== undefined && Number(ev.seq) !== onlineSeq) { return; }
        hideLoading();
        galleryState.online = true;
        galleryState.scope = 'online';
        galleryState.albumId = galleryAlbumKey(ev.id);
        galleryState.photoIndex = Math.max(0, Number(ev.photoIndex) || 0);
        galleryState.photoCount = Math.max(0, Number(ev.photoCount) || 0);
        galleryState.seq = Number(ev.seq) || onlineSeq;
        galleryState.totalPages = Math.max(0,
            Number(ev.totalPages) || (ev.images || []).length);
        galleryState.pages = new Array(galleryState.totalPages);
        galleryState.pageErrors = {};
        galleryState.requestedPages = {};
        galleryState.pageErrorLogCount = 0;
        galleryState.pendingJumpIndex = null;
        showGalleryRetry(false);
        (ev.images || []).forEach(function (item, pos) {
            var idx = Number(item.pageIndex);
            if (!isFinite(idx)) { idx = pos; }
            if (idx >= 0 && idx < galleryState.totalPages) {
                galleryState.pages[idx] = item;
            }
        });
        galleryState.images = [];
        if (!galleryState.totalPages) {
            galleryClearStage('没有可显示的图片');
            toast('没有可显示的图片');
            return;
        }
        var title = ev.title || ('本子 ' + ev.id);
        if (ev.chapterTitle) { title += ' · ' + ev.chapterTitle; }
        $('gallery-title').textContent = title;
        openGalleryView(ev.display || 'paged', ev.progress);
        if (ev.resumed) {
            toast('已继续上次阅读：第 ' + (galleryState.photoIndex + 1) + ' 章');
        }
        setStatus('在线阅读', 'success');
    }

    function onReaderProgress(ev) {
        if (!ev || !ev.progress) { return; }
        if ($('gallery').classList.contains('hidden')) { return; }
        if (String(ev.scope || '') !== galleryState.scope) { return; }
        if (galleryAlbumKey(ev.id) !== galleryState.albumId) { return; }
        if (galleryState.progressApplied) { return; }
        galleryState.progress = ev.progress;
        applyGalleryProgress(ev.progress, true);
    }

    function applyGalleryProgress(progress, announce) {
        if (!progress || !galleryState.totalPages) { return; }
        var idx = Math.max(0, Number(progress.index) || 0);
        if (galleryState.display === 'scroll') {
            var total = galleryState.totalPages || 0;
            var ratio = Number(progress.scrollRatio);
            if (!isFinite(ratio) && total > 1) {
                ratio = Math.min(idx, total - 1) / (total - 1);
            }
            if (isFinite(ratio)) {
                galleryState.pendingScrollRatio =
                    Math.max(0, Math.min(1, ratio));
                galleryState.restoreUntil = Date.now() + 8000;
                retryApplyScrollRatio(0);
            }
        } else if (idx > 0 && idx < galleryState.totalPages) {
            galleryState.index = galleryAlignIndex(idx);
            renderGallery();
        }
        galleryState.progressApplied = true;
        if (announce && !progress.completed) {
            toast('已恢复上次阅读进度：第 ' + (idx + 1) + ' 页');
        }
    }

    function applyPendingScrollRatio(keep) {
        var box = $('gallery-scroll');
        var ratio = galleryState.pendingScrollRatio;
        if (!box || ratio === null || ratio === undefined) { return false; }
        var max = Math.max(0, box.scrollHeight - box.clientHeight);
        if (max <= 0) { return false; }
        galleryState.programmaticScrollAt = Date.now();
        box.scrollTop = ratio * max;
        if (!keep) { galleryState.pendingScrollRatio = null; }
        galleryScrollRequestVisible();
        return true;
    }

    function retryApplyScrollRatio(attempt) {
        attempt = Math.max(0, Number(attempt) || 0);
        if (galleryState.pendingScrollRatio === null ||
            galleryState.pendingScrollRatio === undefined) {
            return;
        }
        // 用户在恢复窗口内自己滑动了：立即停止抢滚动条。
        if (galleryState.restoreUntil &&
            Date.now() > galleryState.restoreUntil) {
            galleryState.pendingScrollRatio = null;
            return;
        }
        // 图片是懒加载的：内容高度会随图片陆续加载而增长，恢复窗口内
        // 持续按比例校准；窗口结束或重试上限后交还给用户。
        applyPendingScrollRatio(true);
        if (attempt < 30) {
            setTimeout(function () {
                retryApplyScrollRatio(attempt + 1);
            }, 250);
        } else {
            galleryState.pendingScrollRatio = null;
        }
    }

    function setGalleryChapterButton() {
        var prev = $('gallery-chapter-prev');
        var next = $('gallery-chapter-next');
        if (prev) {
            var showPrev = galleryState.online && galleryState.photoCount > 0 &&
                galleryState.photoIndex > 0;
            prev.classList.toggle('hidden', !showPrev);
            prev.disabled = false;
            prev.textContent = '上一章' +
                (galleryState.photoCount > 0 ?
                    '（' + galleryState.photoIndex + '/' +
                    galleryState.photoCount + '）' : '');
        }
        if (next) {
            var show = galleryState.online && galleryState.photoCount > 0 &&
                galleryState.photoIndex < galleryState.photoCount - 1;
            next.classList.toggle('hidden', !show);
            next.disabled = false;
            next.textContent = '下一章' +
                (galleryState.photoCount > 0 ?
                    '（' + (galleryState.photoIndex + 2) + '/' +
                    galleryState.photoCount + '）' : '');
        }
    }

    function finishGalleryFirstLoad() {
        if (galleryState.firstLoaded) { return; }
        galleryState.firstLoaded = true;
        hideGalleryLoading();
        retryApplyScrollRatio(0);
    }

    function onOnlinePage(ev) {
        if (!ev || Number(ev.seq) !== onlineSeq) { return; }
        var idx = Number(ev.pageIndex);
        if (!isFinite(idx) || idx < 0 || idx >= galleryState.totalPages) {
            return;
        }
        galleryState.pages[idx] = ev.image;
        delete galleryState.pageErrors[idx];
        delete galleryState.requestedPages['p' + idx];
        if (galleryState.display === 'scroll') {
            applyGalleryScrollPage(idx, ev.image);
            return;
        }
        if (idx === galleryState.index ||
                (galleryUsesDualPage() &&
                    idx === galleryState.index + 1)) {
            renderGallery();
        } else {
            $('gallery-ind').textContent = galleryIndicatorText();
        }
    }

    function onOnlinePageError(ev) {
        if (!ev || Number(ev.seq) !== onlineSeq) { return; }
        var idx = Number(ev.pageIndex);
        if (!isFinite(idx)) { return; }
        var msg = ev.message || '加载失败';
        delete galleryState.requestedPages['p' + idx];
        galleryState.pageErrors[idx] = msg;
        // 页级失败也写进 App 日志（最多 3 条，避免整章失败时刷屏）。
        if (galleryState.pageErrorLogCount < 3) {
            galleryState.pageErrorLogCount++;
            log('在线阅读：第 ' + (idx + 1) + ' 页加载失败：' + msg, 'ERROR');
        }
        if (galleryState.display === 'scroll') {
            var box = $('gallery-scroll');
            var ph = box &&
                box.querySelector('[data-page-index="' + idx + '"]');
            if (ph) {
                ph.textContent = '第 ' + (idx + 1) + ' 页加载失败：' +
                    msg + '（点按重试）';
                ph.classList.add('error');
            }
        } else if (idx === galleryState.index) {
            showGalleryLoading('第 ' + (idx + 1) + ' 页加载失败：' +
                msg + '（点按画面重试）');
        } else if (galleryUsesDualPage() &&
                idx === galleryState.index + 1) {
            var imgB = $('gallery-img-b');
            if (imgB) {
                imgB.classList.add('hidden');
                imgB.removeAttribute('src');
            }
        }
        $('gallery-ind').textContent = galleryIndicatorText();
    }

    function onOnlineDone(ev) {
        if (!ev || Number(ev.seq) !== onlineSeq) { return; }
        $('gallery-ind').textContent = galleryIndicatorText();
        if (Number(ev.failed) > 0) {
            toast('有 ' + ev.failed + ' 页加载失败，点按失败页可重试');
            log('在线阅读：' + ev.failed + ' 页加载失败（可点按失败页重试）',
                'WARN');
        }
    }

    function onOnlineError(ev) {
        if (ev && ev.seq !== undefined && Number(ev.seq) !== onlineSeq) {
            return;
        }
        hideLoading();
        var msg = (ev && ev.message) || '在线阅读失败';
        // 早期只弹 toast 不写日志，用户到日志页什么都看不到。
        log(msg, 'ERROR');
        showGalleryLoading(msg + '\n可点「重试」重新加载本章');
        showGalleryRetry(true);
        $('gallery-ind').textContent = '加载失败';
        setStatus('在线阅读失败', 'error');
        toast(msg);
    }

    // ---- 阅读进度保存 ----
    function scheduleSaveProgress() {
        if (!galleryState.albumId) { return; }
        clearTimeout(galleryState.saveTimer);
        galleryState.saveTimer = setTimeout(saveProgressNow, 450);
    }

    function saveProgressNow() {
        clearTimeout(galleryState.saveTimer);
        galleryState.saveTimer = null;
        if (!galleryState.albumId || !galleryState.totalPages) { return; }
        // 用户已经开始操作：迟到的 readerProgress 事件不再回跳
        galleryState.progressApplied = true;
        var box = $('gallery-scroll');
        var ratio = null;
        if (galleryState.display === 'scroll' && box) {
            var max = Math.max(1, box.scrollHeight - box.clientHeight);
            ratio = Math.max(0, Math.min(1, box.scrollTop / max));
        }
        var total = galleryState.totalPages;
        var index = galleryState.index;
        if (galleryState.display === 'scroll' && ratio !== null && total > 1) {
            index = Math.round(ratio * (total - 1));
        } else if (galleryUsesDualPage() &&
                index + galleryPageSpan() >= total) {
            index = Math.max(0, total - 1);
        }
        callNative({
            action: 'readerProgressSave',
            id: galleryState.albumId,
            scope: galleryState.scope,
            index: index,
            total: total,
            chapter: galleryState.online ? galleryState.photoIndex : 0,
            chapterTotal: galleryState.online ? galleryState.photoCount : 0,
            mode: galleryState.display,
            scrollRatio: ratio,
            title: $('gallery-title').textContent || ''
        });
    }

    function preloadGallery(i) {
        if (i < 0 || i >= galleryState.totalPages) { return; }
        var item = galleryPageAt(i);
        if (!item) {
            if (galleryState.online) { galleryRequestPage(i); }
            return;
        }
        var im = new Image();
        im.src = LIB_BASE + item.url;
    }

    function galleryPageImageLoaded() {
        hideGalleryLoading();
        finishGalleryFirstLoad();
    }

    function renderGallery() {
        if (!galleryState.totalPages) {
            galleryClearStage(galleryState.online ?
                '正在加载章节信息…' : '正在加载…');
            return;
        }
        if (galleryState.display === 'scroll') {
            renderGalleryScroll();
            return;
        }
        var stage = document.querySelector('.gallery-stage');
        var scroll = $('gallery-scroll');
        if (stage) { stage.classList.remove('scroll-mode'); }
        if (scroll) { scroll.classList.add('hidden'); scroll.innerHTML = ''; }
        var pagesBox = $('gallery-pages');
        var img = $('gallery-img');
        var imgB = $('gallery-img-b');
        var dual = galleryUsesDualPage();
        if (pagesBox) {
            pagesBox.classList.toggle('dual', dual);
            pagesBox.classList.toggle('single', !dual);
            pagesBox.classList.toggle('rtl', !!navConfig.readerRtl);
        }
        if (!img) { return; }
        var total = galleryState.totalPages;
        var item = galleryPageAt(galleryState.index);
        if (!item) {
            img.classList.add('hidden');
            img.removeAttribute('src');
            showGalleryLoading(galleryState.online ?
                ('正在加载第 ' + (galleryState.index + 1) + ' / ' +
                 total + ' 页…') : '正在加载图片…');
            if (galleryState.online) { galleryRequestPage(galleryState.index); }
        } else {
            img.classList.remove('hidden');
            if (galleryState.online) {
                img.onload = galleryPageImageLoaded;
                img.onerror = galleryPageImageLoaded;
            } else if (!galleryState.firstLoaded) {
                img.onload = finishGalleryFirstLoad;
                img.onerror = finishGalleryFirstLoad;
            } else {
                img.onload = null;
                img.onerror = null;
            }
            img.alt = item.name || '';
            img.src = LIB_BASE + item.url;
        }
        var secondIndex = dual && galleryState.index + 1 < total ?
            galleryState.index + 1 : -1;
        var secondItem = secondIndex >= 0 ? galleryPageAt(secondIndex) : null;
        if (imgB) {
            if (secondIndex < 0) {
                imgB.classList.add('hidden');
                imgB.removeAttribute('src');
                imgB.onload = null;
                imgB.onerror = null;
            } else if (!secondItem) {
                imgB.classList.add('hidden');
                imgB.removeAttribute('src');
                imgB.onload = null;
                imgB.onerror = null;
                if (galleryState.online) {
                    galleryRequestPage(secondIndex);
                }
            } else {
                imgB.classList.remove('hidden');
                imgB.onload = null;
                imgB.onerror = null;
                imgB.alt = secondItem.name || ('第 ' + (secondIndex + 1) + ' 页');
                imgB.src = LIB_BASE + secondItem.url;
            }
        }
        $('gallery-ind').textContent = galleryIndicatorText();
        $('gallery-prev').classList.remove('hidden');
        $('gallery-next').classList.remove('hidden');
        $('gallery-prev').disabled = galleryState.index <= 0;
        $('gallery-next').disabled =
            galleryState.index + galleryPageSpan() >= total;
        var span = galleryPageSpan();
        preloadGallery(galleryState.index + span);
        preloadGallery(galleryState.index + span + 1);
        preloadGallery(galleryState.index - 1);
        preloadGallery(galleryState.index - 2);
        setGalleryChapterButton();
        galleryUpdateJumpUI();
    }

    function galleryScrollImage(index, item) {
        var im = document.createElement('img');
        im.className = 'gallery-scroll-img';
        im.setAttribute('data-page-index', String(index));
        im.loading = index < 2 ? 'eager' : 'lazy';
        im.alt = item.name || ('第 ' + (index + 1) + ' 页');
        if (!galleryState.firstLoaded) {
            im.addEventListener('load', finishGalleryFirstLoad);
            im.addEventListener('error', finishGalleryFirstLoad);
        }
        // 每张图加载都会改变内容高度；恢复窗口内重新校准比例。
        im.addEventListener('load', function () {
            if (galleryState.pendingScrollRatio !== null &&
                galleryState.pendingScrollRatio !== undefined &&
                (!galleryState.restoreUntil ||
                 Date.now() <= galleryState.restoreUntil)) {
                applyPendingScrollRatio(true);
            }
        });
        im.src = LIB_BASE + item.url;
        return im;
    }

    function renderGalleryScroll() {
        var stage = document.querySelector('.gallery-stage');
        var img = $('gallery-img');
        var box = $('gallery-scroll');
        if (stage) { stage.classList.add('scroll-mode'); }
        if (img) { img.classList.add('hidden'); img.removeAttribute('src'); }
        if (!box) { return; }
        box.classList.remove('hidden');
        box.innerHTML = '';
        var total = galleryState.totalPages;
        for (var i = 0; i < total; i++) {
            var item = galleryPageAt(i);
            if (item) {
                box.appendChild(galleryScrollImage(i, item));
            } else {
                var ph = document.createElement('div');
                ph.className = 'gallery-scroll-placeholder';
                ph.setAttribute('data-page-index', String(i));
                ph.textContent = '第 ' + (i + 1) + ' / ' + total +
                    ' 页 · 加载中…';
                box.appendChild(ph);
            }
        }
        if (galleryState.pendingScrollRatio === null) {
            box.scrollTop = 0;
        } else {
            retryApplyScrollRatio(0);
        }
        $('gallery-ind').textContent = galleryIndicatorText();
        $('gallery-prev').classList.add('hidden');
        $('gallery-next').classList.add('hidden');
        setGalleryChapterButton();
        galleryUpdateJumpUI();
        galleryScrollRequestVisible();
    }

    function applyGalleryScrollPage(index, item) {
        var box = $('gallery-scroll');
        if (!box) { return; }
        var old = box.querySelector('[data-page-index="' + index + '"]');
        if (!old) { return; }
        old.parentNode.replaceChild(galleryScrollImage(index, item), old);
        $('gallery-ind').textContent = galleryIndicatorText();
        // 跳页目标页从占位块换成真图后高度变化，立刻重新校准。
        if (galleryState.pendingJumpIndex === index) {
            galleryScrollToIndex(index);
        }
    }

    function galleryVisibleIndex() {
        var box = $('gallery-scroll');
        if (!box) { return galleryState.index; }
        var rect = box.getBoundingClientRect();
        var children = box.children;
        for (var i = 0; i < children.length; i++) {
            var r = children[i].getBoundingClientRect();
            if (r.bottom > rect.top + 2) { return i; }
        }
        return Math.max(0, children.length - 1);
    }

    function galleryScrollRequestVisible() {
        if (!galleryState.online || galleryState.display !== 'scroll') { return; }
        var box = $('gallery-scroll');
        if (!box) { return; }
        var rect = box.getBoundingClientRect();
        var children = box.children;
        for (var i = 0; i < children.length; i++) {
            var r = children[i].getBoundingClientRect();
            if (r.bottom >= rect.top) {
                if (!galleryPageAt(i)) { galleryRequestPage(i); }
                if (i + 1 < galleryState.totalPages &&
                    !galleryPageAt(i + 1)) {
                    galleryRequestPage(i + 1);
                }
                break;
            }
        }
    }

    function galleryStep(delta) {
        var total = galleryState.totalPages;
        var span = galleryPageSpan();
        var next = galleryAlignIndex(galleryState.index + delta * span);
        if (next < 0 || next >= total) { return; }
        if (next === galleryState.index) { return; }
        galleryState.index = next;
        galleryState.pendingJumpIndex = null;
        clearTimeout(galleryState.jumpTimer);
        galleryState.jumpTimer = null;
        renderGallery();
        scheduleSaveProgress();
    }

    // ---- 快速跳页：翻页模式直接切到目标页，滚动模式定位到对应图片 ----
    function galleryUpdateJumpUI() {
        var total = galleryState.totalPages || 0;
        var totalEl = $('gallery-jump-total');
        if (totalEl) {
            totalEl.textContent = '/ ' + total + ' 页';
        }
        var input = $('gallery-jump-input');
        if (input) {
            input.max = String(Math.max(1, total));
            // 用户正在输入时不要覆盖输入框
            if (document.activeElement !== input) {
                input.value = total ? String(galleryState.index + 1) : '';
            }
        }
    }

    function galleryScrollToIndex(index) {
        var box = $('gallery-scroll');
        if (!box) { return false; }
        var el = box.querySelector('[data-page-index="' + index + '"]');
        if (!el) { return false; }
        var boxRect = box.getBoundingClientRect();
        var elRect = el.getBoundingClientRect();
        var top = box.scrollTop + (elRect.top - boxRect.top);
        if (Math.abs(box.scrollTop - top) > 2) {
            galleryState.programmaticScrollAt = Date.now();
            box.scrollTop = top;
        }
        return true;
    }

    function retryScrollToIndex(index, attempt) {
        if (galleryState.pendingJumpIndex !== index) { return; }
        clearTimeout(galleryState.jumpTimer);
        galleryState.jumpTimer = null;
        galleryScrollToIndex(index);
        // 图片按需加载，占位块换成真图后高度会变；短时间内持续校准。
        if (attempt < 12) {
            galleryState.jumpTimer = setTimeout(function () {
                retryScrollToIndex(index, attempt + 1);
            }, 250);
        } else {
            galleryState.pendingJumpIndex = null;
        }
    }

    function galleryJumpToPage(raw) {
        var total = galleryState.totalPages || 0;
        if (!total) {
            toast('还没有可跳转的页面');
            return;
        }
        var page = parseInt(raw, 10);
        if (!isFinite(page)) {
            toast('请输入页码');
            return;
        }
        if (page < 1 || page > total) {
            page = Math.max(1, Math.min(total, page));
            toast('页码超出范围，已跳到第 ' + page + ' 页');
        }
        var idx = galleryAlignIndex(page - 1);
        galleryState.index = idx;
        if (galleryState.display === 'scroll') {
            // 手动跳页优先于打开时的进度校准
            galleryState.pendingScrollRatio = null;
            galleryState.restoreUntil = 0;
            var box = $('gallery-scroll');
            if (box) {
                var el = box.querySelector(
                    '[data-page-index="' + idx + '"]');
                if (!el) {
                    // 兜底：没有占位块时按比例估算
                    var max = Math.max(1, box.scrollHeight - box.clientHeight);
                    box.scrollTop = total > 1 ?
                        (idx / (total - 1)) * max : 0;
                }
            }
            if (galleryState.online) { galleryRequestPage(idx); }
            galleryState.pendingJumpIndex = idx;
            retryScrollToIndex(idx, 0);
            galleryScrollRequestVisible();
            scheduleSaveProgress();
            $('gallery-ind').textContent = galleryIndicatorText();
        } else {
            if (galleryState.online) { galleryRequestPage(idx); }
            renderGallery();
            scheduleSaveProgress();
        }
        var input = $('gallery-jump-input');
        if (input) { input.blur(); }
        galleryUpdateJumpUI();
    }

    function closeGallery() {
        var wasOnline = galleryState.online;
        var oldSeq = galleryState.seq || onlineSeq;
        closeReaderSettings(false);
        applyNativeReaderSession(false);
        saveProgressNow();
        clearTimeout(galleryState.saveTimer);
        clearTimeout(galleryState.scrollTimer);
        clearTimeout(galleryState.jumpTimer);
        galleryState.saveTimer = null;
        galleryState.scrollTimer = null;
        galleryState.jumpTimer = null;
        galleryState.pendingJumpIndex = null;
        galleryState.pageErrorLogCount = 0;
        showGalleryRetry(false);
        $('gallery').classList.add('hidden');
        $('gallery-img').removeAttribute('src');
        var imgB = $('gallery-img-b');
        if (imgB) {
            imgB.classList.add('hidden');
            imgB.removeAttribute('src');
            imgB.onload = null;
            imgB.onerror = null;
        }
        var pagesBox = $('gallery-pages');
        if (pagesBox) {
            pagesBox.classList.remove('dual', 'rtl');
            pagesBox.classList.add('single');
        }
        var box = $('gallery-scroll');
        if (box) {
            box.innerHTML = '';
            box.classList.add('hidden');
            box.scrollTop = 0;
        }
        var stage = document.querySelector('.gallery-stage');
        if (stage) { stage.classList.remove('scroll-mode'); }
        hideGalleryLoading();
        galleryState.images = [];
        galleryState.pages = [];
        galleryState.totalPages = 0;
        galleryState.pageErrors = {};
        galleryState.requestedPages = {};
        galleryState.seq = 0;
        galleryState.display = 'paged';
        galleryState.firstLoaded = false;
        galleryState.online = false;
        galleryState.albumId = '';
        galleryState.photoIndex = 0;
        galleryState.photoCount = 0;
        galleryState.scope = 'local';
        galleryState.progress = null;
        galleryState.progressApplied = false;
        galleryState.pendingScrollRatio = null;
        if (wasOnline) {
            onlineSeq++;
            callNative({ action: 'onlineCancel', seq: oldSeq });
        }
        setGalleryChapterButton();
    }

    (function setupGalleryGestures() {
        var stage = document.querySelector('.gallery-stage');
        if (!stage) { return; }
        var start = null;
        stage.addEventListener('touchstart', function (e) {
            if (galleryState.display === 'scroll') { start = null; return; }
            if (e.touches.length !== 1) { start = null; return; }
            start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }, { passive: true });
        stage.addEventListener('touchend', function (e) {
            if (galleryState.display === 'scroll') { start = null; return; }
            if (!start) { return; }
            var t = e.changedTouches[0];
            var dx = t.clientX - start.x;
            var dy = t.clientY - start.y;
            var mode = navConfig.readerMode || 'both';
            var failedIndex = galleryState.online ?
                galleryState.index : -1;
            if (galleryState.online &&
                    !galleryState.pageErrors[failedIndex] &&
                    galleryUsesDualPage() &&
                    galleryState.pageErrors[galleryState.index + 1]) {
                failedIndex = galleryState.index + 1;
            }
            if (galleryState.online &&
                failedIndex >= 0 &&
                galleryState.pageErrors[failedIndex] &&
                Math.abs(dx) < 12 && Math.abs(dy) < 12) {
                delete galleryState.pageErrors[failedIndex];
                delete galleryState.requestedPages['p' + failedIndex];
                galleryRequestPage(failedIndex);
                start = null;
                return;
            }
            if (mode !== 'tap' && Math.abs(dx) > 40 &&
                Math.abs(dx) > Math.abs(dy)) {
                var forward = dx < 0 ? 1 : -1;
                if (navConfig.readerRtl) { forward = -forward; }
                galleryStep(forward);
            } else if (mode !== 'swipe' &&
                       Math.abs(dx) < 12 && Math.abs(dy) < 12) {
                var w = stage.clientWidth || stage.offsetWidth || 1;
                var tapForward = start.x >= w / 2 ? 1 : -1;
                if (navConfig.readerRtl) { tapForward = -tapForward; }
                galleryStep(tapForward);
            }
            start = null;
        }, { passive: true });
    })();

    // 长图 / PDF 滚动阅读：滚动停止后记录比例，并把当前可见页提到下载队首
    (function setupGalleryScrollProgress() {
        var box = $('gallery-scroll');
        if (!box) { return; }
        box.addEventListener('scroll', function () {
            if (galleryState.display !== 'scroll') { return; }
            // 用户在恢复窗口内主动滑动：放弃进度校准，不再抢滚动条。
            var programmatic = Date.now() -
                (galleryState.programmaticScrollAt || 0) < 400;
            if (!programmatic) {
                galleryState.pendingScrollRatio = null;
                galleryState.restoreUntil = 0;
            }
            clearTimeout(galleryState.scrollTimer);
            galleryState.scrollTimer = setTimeout(function () {
                galleryScrollRequestVisible();
                if (galleryState.display === 'scroll') {
                    galleryState.index = galleryVisibleIndex();
                    galleryUpdateJumpUI();
                }
                scheduleSaveProgress();
            }, 400);
        }, { passive: true });
        box.addEventListener('click', function (e) {
            var el = e.target;
            if (!el || !el.getAttribute) { return; }
            var idx = el.getAttribute('data-page-index');
            if (idx === null || idx === undefined) { return; }
            idx = Number(idx);
            if (galleryState.online && !galleryPageAt(idx)) {
                galleryRequestPage(idx);
            }
        }, { passive: true });
    })();

    // ------------------------------------------------------------------
    // 按钮绑定
    // ------------------------------------------------------------------
    $('dl-mode-single').addEventListener('click', function () {
        setDownloadMode('single');
    });
    $('dl-mode-batch').addEventListener('click', function () {
        setDownloadMode('batch');
    });

    $('btn-clear-batch').addEventListener('click', function () { $('batch-ids').value = ''; });
    $('btn-detail-back').addEventListener('click', function () {
        switchTab(detailState.fromTab || 'download');
    });

    $('btn-detail-download').addEventListener('click', function () {
        startDetailDownload(this);
        closeDetailMorePanel(false, true);
    });
    $('btn-detail-quick-download').addEventListener('click', function () {
        startDetailDownload(this);
    });

    $('btn-detail-favorite').addEventListener(
        'click', sendDetailFavoriteToggle);

    function beginOnlineRead(photoIndex, resume, loadingText) {
        var aid = galleryState.albumId ||
            (detailState.id ? galleryAlbumKey(detailState.id) : '');
        if (!aid) { return; }
        onlineSeq++;
        galleryState.seq = onlineSeq;
        galleryState.online = true;
        galleryState.scope = 'online';
        galleryState.albumId = aid;
        galleryState.photoIndex = Math.max(0, Number(photoIndex) || 0);
        galleryState.photoCount = 0;
        galleryState.pages = [];
        galleryState.totalPages = 0;
        galleryState.pageErrors = {};
        galleryState.requestedPages = {};
        galleryState.index = 0;
        galleryState.display = 'paged';
        galleryState.firstLoaded = false;
        galleryState.progress = null;
        galleryState.progressApplied = false;
        galleryState.pendingScrollRatio = null;
        galleryState.pendingJumpIndex = null;
        galleryState.pageErrorLogCount = 0;
        showGalleryRetry(false);
        $('gallery-title').textContent =
            (detailState.data && detailState.data.title) || aid;
        galleryClearStage(loadingText || '正在加载章节信息…');
        $('gallery').classList.remove('hidden');
        applyNativeReaderSession(true);
        setGalleryChapterButton();
        setStatus('加载中', 'info');
        callNative({
            action: 'onlineRead',
            id: aid,
            photoIndex: galleryState.photoIndex,
            resume: !!resume,
            seq: onlineSeq
        });
    }

    $('btn-detail-online').addEventListener('click', function () {
        if (!detailState.id) { toast('请先查询本子详情'); return; }
        beginOnlineRead(0, true, '正在加载章节信息…');
    });

    $('gallery-chapter-prev').addEventListener('click', function () {
        if (!galleryState.online || !galleryState.albumId) { return; }
        var prev = galleryState.photoIndex - 1;
        if (prev < 0) { return; }
        saveProgressNow();
        this.disabled = true;
        beginOnlineRead(prev, false, '正在加载上一章…');
    });

    $('gallery-chapter-next').addEventListener('click', function () {
        if (!galleryState.online || !galleryState.albumId) { return; }
        var next = galleryState.photoIndex + 1;
        if (next >= galleryState.photoCount) { return; }
        saveProgressNow();
        this.disabled = true;
        beginOnlineRead(next, false, '正在加载下一章…');
    });

    $('btn-search').addEventListener('click', function () {
        startSearch(1);
    });

    $('search-query').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            startSearch(1);
        }
    });
    $('search-query').addEventListener('input', function () {
        // 清空输入框 → 回到发现页（热搜 / 最近 / 推荐）
        if (!this.value.trim() && !searchState.loading &&
                searchState.active) {
            searchState.active = false;
            searchState.items = [];
            searchState.ids = [];
            searchState.page = 1;
            searchState.pageCount = 0;
            showSearchDiscover(true);
        }
    });

    Array.prototype.forEach.call(
        document.querySelectorAll('#search-types .chip'),
        function (btn) {
            btn.addEventListener('click', function () {
                setSearchType(btn.dataset.type);
                if (searchState.active &&
                        ($('search-query').value || '').trim()) {
                    startSearch(1);
                }
            });
        });

    Array.prototype.forEach.call(
        document.querySelectorAll('#search-orders .chip'),
        function (btn) {
            btn.addEventListener('click', function () {
                searchState.order = btn.dataset.order || 'mr';
                searchState.time = btn.dataset.time || 'a';
                applySearchFilters(true);
            });
        });

    $('search-category').addEventListener('change', function () {
        searchState.category = this.value || '0';
        searchState.subCategory = '';
        populateSearchSubcategories(true);
        applySearchFilters(false);
    });

    $('search-subcategory').addEventListener('change', function () {
        searchState.subCategory = this.value || '';
        applySearchFilters(false);
    });

    $('search-year').addEventListener('change', function () {
        searchState.year = this.value || '';
        if (!searchState.year) {
            searchState.month = '';
            var month = $('search-month');
            if (month) { month.value = ''; }
        }
        applySearchFilters(false);
    });

    $('search-month').addEventListener('change', function () {
        searchState.month = this.value || '';
        applySearchFilters(false);
    });

    $('btn-clear-recent').addEventListener('click', function () {
        callNative({ action: 'clearSearchHistory' });
    });

    $('btn-discover-refresh').addEventListener('click', function () {
        loadDiscover(true);
    });

    $('btn-hot-refresh').addEventListener('click', function () {
        if (!downloadState.ready) {
            toast('等待 jmcomic 初始化…');
            return;
        }
        discoverState.hotLoading = true;
        discoverState.hotSeq = (discoverState.hotSeq || 0) + 1;
        var hot = $('discover-hot');
        if (hot) {
            hot.innerHTML = '<div class="empty">正在加载官方热门标签…</div>';
        }
        callNative({ action: 'hotTags', seq: discoverState.hotSeq });
    });

    $('btn-prev').addEventListener('click', function () {
        if (searchState.loading) { return; }
        var cur = searchState.page || 1;
        startSearch(Math.max(1, cur - 1));
    });

    $('btn-next').addEventListener('click', function () {
        if (searchState.loading) { return; }
        var cur = searchState.page || 1;
        if (searchState.pageCount > 0 && cur >= searchState.pageCount) {
            toast('已经是最后一页');
            return;
        }
        startSearch(cur + 1);
    });

    // 详情页：感兴趣 / 不感兴趣 / 评论
    $('btn-detail-like').addEventListener('click', function () {
        var d = detailState.data || {};
        if (!detailState.id) { return; }
        var next = detailState.interest === 'like' ? '' : 'like';
        setInterest({
            id: detailState.id, title: d.title || '',
            tags: d.tags || [], authors: d.authors || []
        }, next);
    });

    $('btn-detail-dislike').addEventListener('click', function () {
        var d = detailState.data || {};
        if (!detailState.id) { return; }
        var item = {
            id: detailState.id, title: d.title || '',
            tags: d.tags || [], authors: d.authors || [],
            coverUrl: d.coverUrl || ''
        };
        if (detailState.interest === 'dislike') {
            setInterest(item, '');
            return;
        }
        openHomeInterestSheet(item, this, 'dislike', 'detail');
    });

    $('btn-detail-comments').addEventListener('click', function () {
        if (!detailState.id || this.disabled) { return; }
        playDetailAnimation(this, 'is-comment-pop',
            detailMotionDuration('--motion-state', 240));
        openDetailCommentSheet(this);
    });

    $('btn-detail-comments-more').addEventListener('click', function () {
        var state = detailState.comments;
        requestComments((state.page || 0) + 1);
    });
    $('btn-detail-comments-refresh').addEventListener('click', function () {
        if (!detailState.id || this.disabled) { return; }
        requestComments(1);
    });
    $('btn-detail-comment-close').addEventListener('click', function () {
        closeDetailCommentSheet(true, false);
    });
    $('btn-detail-more').addEventListener('click', function () {
        if (this.disabled) { return; }
        openDetailMorePanel(this);
    });
    $('btn-detail-more-close').addEventListener('click', function () {
        closeDetailMorePanel(true, false);
    });
    $('btn-home-interest-like').addEventListener('click', function () {
        chooseHomeInterest('like');
    });
    $('btn-home-interest-dislike').addEventListener('click', function () {
        chooseHomeInterest('dislike');
    });
    $('btn-home-interest-dislike-back').addEventListener('click', function () {
        showHomeInterestStep('main');
    });
    $('btn-home-interest-dislike-confirm').addEventListener('click', function () {
        confirmHomeDislike();
    });
    $('home-interest-reasons').addEventListener('click', function (ev) {
        var button = ev.target.closest &&
            ev.target.closest('.home-interest-pick');
        if (!button || !this.contains(button)) { return; }
        button.setAttribute('aria-pressed',
            button.getAttribute('aria-pressed') === 'true'
                ? 'false' : 'true');
    });
    $('home-interest-tags').addEventListener('click', function (ev) {
        var button = ev.target.closest &&
            ev.target.closest('.home-interest-pick');
        if (!button || !this.contains(button)) { return; }
        button.setAttribute('aria-pressed',
            button.getAttribute('aria-pressed') === 'true'
                ? 'false' : 'true');
    });
    $('btn-home-interest-close').addEventListener('click', function () {
        closeHomeInterestSheet(true, false);
    });
    $('btn-home-interest-cancel').addEventListener('click', function () {
        closeHomeInterestSheet(true, false);
    });
    Array.prototype.forEach.call(
        document.querySelectorAll('.detail-sheet-overlay'),
        function (overlay) {
            overlay.addEventListener('click', function (ev) {
                if (ev.target.closest && ev.target.closest('.detail-sheet')) {
                    return;
                }
                if (overlay.id === 'detail-comment-sheet') {
                    closeDetailCommentSheet(true, false);
                } else if (overlay.id === 'home-interest-sheet') {
                    if (Date.now() - homeInterestState.openedAt < 650) {
                        return;
                    }
                    closeHomeInterestSheet(true, false);
                } else {
                    closeDetailMorePanel(true, false);
                }
            });
        }
    );
    document.addEventListener('keydown', onDetailSheetKeydown);
    document.addEventListener('focusin', function (ev) {
        if (ev.target && ev.target.closest &&
                ev.target.closest('#detail-comment-panel')) {
            scheduleDetailCommentInputVisible();
        }
    });
    window.addEventListener('resize', function () {
        syncDetailSheetViewport();
        syncDetailCommentInputHeight();
        if (detailState.sheet.commentOpen) {
            scheduleDetailCommentInputVisible();
        }
    });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', function () {
            syncDetailSheetViewport();
            if (detailState.sheet.commentOpen) {
                scheduleDetailCommentInputVisible();
            }
        });
        window.visualViewport.addEventListener(
            'scroll', syncDetailSheetViewport);
    }

    $('btn-dl-page-search').addEventListener('click', function () {
        if (!searchState.ids.length) { toast('本页没有可下载的结果'); return; }
        switchTab('download');
        callNative({ action: 'download', ids: searchState.ids.slice() });
    });

    // 排行榜
    Array.prototype.forEach.call(
        document.querySelectorAll('#ranking-kinds .seg-btn'), function (btn) {
        btn.addEventListener('click', function () {
            rankingState.kind = btn.dataset.kind;
            Array.prototype.forEach.call(
                document.querySelectorAll('#ranking-kinds .seg-btn'), function (b) {
                b.classList.toggle('active', b === btn);
            });
            loadRanking(1);
        });
    });

    $('ranking-category').addEventListener('change', function () {
        rankingState.category = this.value;
        loadRanking(1);
    });

    $('btn-ranking-prev').addEventListener('click', function () {
        if (rankingState.page > 1) { loadRanking(rankingState.page - 1); }
    });

    $('btn-ranking-next').addEventListener('click', function () {
        if (rankingState.pageCount > 0 && rankingState.page >= rankingState.pageCount) {
            toast('已经是最后一页');
            return;
        }
        loadRanking(rankingState.page + 1);
    });

    $('btn-ranking-download').addEventListener('click', function () {
        if (!rankingState.ids.length) { toast('本页没有可下载的榜单结果'); return; }
        switchTab('download');
        callNative({ action: 'download', ids: rankingState.ids.slice() });
    });

    $('btn-save-nav').addEventListener('click', function () {
        $('btn-save-cfg').click();
    });

    var clearCacheBtn = $('btn-clear-cache');
    if (clearCacheBtn) {
        clearCacheBtn.addEventListener('click', function () {
            this.disabled = true;
            callNative({ action: 'clearCache' });
            var el = $('cache-size');
            if (el) { el.textContent = '正在清除缓存…'; }
        });
    }
    $('btn-storage-report').addEventListener('click', requestStorageReport);
    $('btn-storage-select-all').addEventListener(
        'click', toggleAllStorageCandidates);
    $('btn-storage-clean').addEventListener('click', askStorageCleanup);

    $('cfg-applock').addEventListener('change', function () {
        var want = this.checked;
        if (!(window.Android &&
              typeof window.Android.requestAppLockSetup === 'function')) {
            this.checked = !want;
            toast('当前环境不支持启动密码');
            return;
        }
        this.disabled = true;
        if (want) {
            window.Android.requestAppLockSetup();
        } else {
            window.Android.requestAppLockDisable();
        }
    });

    $('btn-applock-change').addEventListener('click', function () {
        if (window.Android &&
            typeof window.Android.requestAppLockChange === 'function') {
            window.Android.requestAppLockChange();
        }
    });

    var accountLoginBtn = $('btn-account-login');
    if (accountLoginBtn) {
        accountLoginBtn.addEventListener('click', function () {
            if (authState.busy) { return; }
            var username = ($('account-username').value || '').trim();
            var password = $('account-password').value || '';
            if (!username) { toast('请输入用户名'); return; }
            if (!password) { toast('请输入密码'); return; }
            var remember = !!$('account-remember').checked;
            authState.pendingAction = 'login';
            setAuthBusy(true);
            $('account-status').textContent = '正在登录…';
            callNative({
                action: 'authLogin',
                username: username,
                password: password,
                remember: remember,
                savePassword: remember
            });
            $('account-password').value = '';
        });
    }
    var accountRefreshBtn = $('btn-account-refresh');
    if (accountRefreshBtn) {
        accountRefreshBtn.addEventListener('click', function () {
            if (authState.busy) { return; }
            authState.pendingAction = 'refresh';
            setAuthBusy(true);
            $('account-status').textContent = '正在刷新登录会话…';
            callNative({ action: 'authRefresh' });
        });
    }
    var accountLogoutBtn = $('btn-account-logout');
    if (accountLogoutBtn) {
        accountLogoutBtn.addEventListener('click', function () {
            if (authState.busy) { return; }
            authState.pendingAction = 'logout';
            setAuthBusy(true);
            $('account-status').textContent = '正在退出登录…';
            callNative({ action: 'authLogout' });
        });
    }

    $('btn-profile-settings').addEventListener('click', function () {
        switchTab('settings');
    });
    $('btn-settings-back').addEventListener('click', function () {
        switchTab('profile');
    });
    $('btn-settings-profile').addEventListener('click', function () {
        switchTab('profile');
    });
    $('btn-profile-login-toggle').addEventListener('click', function () {
        cloudState.loginOpen = !cloudState.loginOpen;
        renderProfileAccount();
        if (cloudState.loginOpen) {
            setTimeout(function () {
                var input = $('account-username');
                if (input) { try { input.focus(); } catch (e) {} }
            }, 0);
        }
    });
    Array.prototype.forEach.call(
        document.querySelectorAll('#profile-tabs .profile-tab'),
        function (btn) {
            btn.addEventListener('click', function () {
                setProfileTab(btn.dataset.profileTab);
            });
        }
    );
    $('cloud-fav-folder').addEventListener('change', function () {
        var st = cloudState.favorites;
        st.folderId = this.value || '0';
        st.page = 1;
        st.items = [];
        st.loaded = false;
        st.error = '';
        loadCloudFavorites();
    });
    $('cloud-fav-order').addEventListener('change', function () {
        var st = cloudState.favorites;
        st.orderBy = this.value === 'mp' ? 'mp' : 'mr';
        st.page = 1;
        st.items = [];
        st.loaded = false;
        st.error = '';
        loadCloudFavorites();
    });
    $('btn-cloud-folder-create').addEventListener('click', sendCloudFolderCreate);
    $('cloud-folder-name').addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            sendCloudFolderCreate();
        }
    });
    $('btn-cloud-fav-prev').addEventListener('click', function () {
        var st = cloudState.favorites;
        if (cloudBusy('cloudFavorites') || st.page <= 1) { return; }
        st.page -= 1;
        st.items = [];
        st.loaded = false;
        loadCloudFavorites();
    });
    $('btn-cloud-fav-next').addEventListener('click', function () {
        var st = cloudState.favorites;
        if (cloudBusy('cloudFavorites') || st.page >= Math.max(1, st.pageCount)) {
            return;
        }
        st.page += 1;
        st.items = [];
        st.loaded = false;
        loadCloudFavorites();
    });
    $('btn-cloud-watch-prev').addEventListener('click', function () {
        var st = cloudState.watch;
        if (cloudBusy('cloudWatch') || st.page <= 1) { return; }
        st.page -= 1;
        st.items = [];
        st.loaded = false;
        loadCloudWatch();
    });
    $('btn-cloud-watch-next').addEventListener('click', function () {
        var st = cloudState.watch;
        if (cloudBusy('cloudWatch') || st.page >= Math.max(1, st.pageCount)) {
            return;
        }
        st.page += 1;
        st.items = [];
        st.loaded = false;
        loadCloudWatch();
    });
    $('btn-cloud-tracking-prev').addEventListener('click', function () {
        var st = cloudState.tracking;
        if (cloudBusy('cloudTracking') || st.page <= 1) { return; }
        st.page -= 1;
        st.items = [];
        st.loaded = false;
        loadCloudTracking();
    });
    $('btn-cloud-tracking-next').addEventListener('click', function () {
        var st = cloudState.tracking;
        if (cloudBusy('cloudTracking') || st.page >= Math.max(1, st.pageCount)) {
            return;
        }
        st.page += 1;
        st.items = [];
        st.loaded = false;
        loadCloudTracking();
    });
    $('btn-cloud-tag-add').addEventListener('click', sendCloudFavoriteTagAdd);
    $('cloud-tag-input').addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            sendCloudFavoriteTagAdd();
        }
    });
    $('btn-cloud-checkin').addEventListener('click', sendCloudCheckin);
    $('btn-detail-cloud-favorite').addEventListener(
        'click', sendCloudFavoriteAdd);
    $('btn-detail-cloud-like').addEventListener('click', sendCloudLike);
    $('btn-detail-tracking').addEventListener('click', sendDetailTrackingToggle);
    $('btn-detail-comment-login').addEventListener('click', goToProfileLogin);
    $('btn-detail-comment-submit').addEventListener('click', sendCloudCommentAdd);
    $('btn-detail-comment-reply-cancel').addEventListener('click', function () {
        detailState.cloud.replyTo = '';
        detailState.cloud.replyName = '';
        renderDetailCloudAccess();
    });
    $('detail-comment-input').addEventListener('keydown', function (ev) {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
            ev.preventDefault();
            sendCloudCommentAdd();
        }
    });
    $('detail-comment-input').addEventListener(
        'input', syncDetailCommentInputHeight);

    $('avoid-tag-list').addEventListener('click', function (ev) {
        var button = ev.target.closest &&
            ev.target.closest('.preference-tag');
        if (!button || !this.contains(button)) { return; }
        var tag = button.dataset.avoidTag || '';
        if (tag) {
            callNative({ action: 'interestAvoidRemove', tag: tag });
        }
    });
    $('btn-clear-avoid-tags').addEventListener('click', function () {
        openConfirm(
            '恢复全部已屏蔽标签？\n\n首页之后会重新纳入这些标签的推荐。',
            '全部恢复',
            function () {
                callNative({ action: 'interestAvoidClear' });
            }
        );
    });

    function saveSettingsForm() {
        var config = {
            export_mode: $('cfg-export').value,
            image_suffix: $('cfg-suffix').value,
            save_cover_file: $('cfg-save-cover').checked,
            detail_cover_long_press:
                $('cfg-detail-cover-long-press').checked,
            metadata_comicinfo: $('cfg-meta-comicinfo').checked,
            metadata_calibre: $('cfg-meta-calibre').checked,
            client_impl: $('cfg-client').value,
            normalize_zh: $('cfg-zh').value,
            retry_times: parseInt($('cfg-retry').value, 10) || 0,
            photo_thread: parseInt($('cfg-photo').value, 10) || 2,
            image_thread: parseInt($('cfg-image').value, 10) || 30,
            delete_images_after_export: $('cfg-cleanup').checked,
            bottom_tabs: ['bottom-0', 'bottom-1', 'bottom-2']
                .map(function (id) { return $(id).value; })
                .filter(Boolean),
            quick_icons: ['quick-0', 'quick-1', 'quick-2']
                .map(function (id) { return $(id).value; })
                .filter(Boolean).concat('all'),
            reader_mode: $('cfg-reader-mode').value,
            long_scroll: $('cfg-long-scroll').checked,
            oracle_api_base: ($('cfg-agent-base').value || '').trim(),
            oracle_api_model: ($('cfg-agent-model').value || '').trim()
        };
        var agentKey = ($('cfg-agent-key').value || '').trim();
        if (agentKey) { config.oracle_api_key = agentKey; }
        callNative({ action: 'setConfig', config: config });
        $('cfg-agent-key').value = '';
        toast('设置已保存');
    }

    $('btn-save-cfg').addEventListener('click', saveSettingsForm);
    $('btn-agent-save').addEventListener('click', saveSettingsForm);

    $('btn-agent-model-detect').addEventListener('click', function () {
        var apiBase = ($('cfg-agent-base').value || '').trim();
        var apiKey = ($('cfg-agent-key').value || '').trim();
        if (!apiBase) {
            $('cfg-agent-key-state').textContent = '请先填写 API 地址。';
            $('cfg-agent-base').focus();
            return;
        }
        if (!apiKey && !oracleState.apiKeyStored) {
            $('cfg-agent-key-state').textContent = '请先填写 API Key。';
            $('cfg-agent-key').focus();
            return;
        }
        setAgentModelDetectBusy(true);
        $('cfg-agent-key-state').textContent = '正在读取接口模型列表…';
        var request = { action: 'oracleModelDetect', apiBase: apiBase };
        if (apiKey) { request.apiKey = apiKey; }
        callNative(request);
    });

    $('btn-agent-key-clear').addEventListener('click', function () {
        openConfirm(
            '清除本子之神 Agent 的 API Key？\n\n清除后会回到本地严格检索。',
            '清除 API Key',
            function () {
                callNative({ action: 'oracleApiKeyClear' });
            }
        );
    });

    // 书架 / 目录 / 收藏 / 批量管理
    $('btn-lib-refresh').addEventListener('click', refreshLibrary);
    $('btn-lib-manage').addEventListener('click', toggleLibraryManage);
    $('lib-search').addEventListener('input', function () {
        libraryFilterState.query = this.value || '';
        if (libraryState.manage) {
            libraryState.checked = {};
            refreshLibManageBar();
        }
        onLibrary({ items: libraryState.items });
    });
    $('btn-lib-clear-search').addEventListener('click', function () {
        $('lib-search').value = '';
        libraryFilterState.query = '';
        if (libraryState.manage) {
            libraryState.checked = {};
            refreshLibManageBar();
        }
        onLibrary({ items: libraryState.items });
        try { $('lib-search').focus(); } catch (e) {}
    });
    $('lib-status-filters').addEventListener('click', function (ev) {
        var button = ev.target && ev.target.closest
            ? ev.target.closest('[data-lib-status]') : null;
        if (!button) { return; }
        libraryFilterState.status = button.dataset.libStatus || 'all';
        Array.prototype.forEach.call(
            this.querySelectorAll('[data-lib-status]'),
            function (item) {
                item.classList.toggle('active', item === button);
            }
        );
        if (libraryState.manage) {
            libraryState.checked = {};
            refreshLibManageBar();
        }
        onLibrary({ items: libraryState.items });
    });
    $('lib-format').addEventListener('change', function () {
        libraryFilterState.format = this.value || 'all';
        if (libraryState.manage) {
            libraryState.checked = {};
            refreshLibManageBar();
        }
        onLibrary({ items: libraryState.items });
    });
    $('lib-sort').addEventListener('change', function () {
        libraryFilterState.sort = this.value || 'recent';
        onLibrary({ items: libraryState.items });
    });
    $('btn-migrate-scan').addEventListener('click', function () {
        migrateLibrary('scan');
    });
    $('btn-migrate-folder').addEventListener('click', function () {
        migrateLibrary('folder');
    });
    $('library-list').addEventListener('click', function (ev) {
        var reset = ev.target && ev.target.closest
            ? ev.target.closest('[data-lib-reset-filters]') : null;
        if (reset) {
            ev.preventDefault();
            resetLibraryFilters();
            libraryState.checked = {};
            refreshLibManageBar();
            onLibrary({ items: libraryState.items });
            return;
        }
        var trigger = ev.target && ev.target.closest
            ? ev.target.closest('[data-lib-migrate]') : null;
        if (!trigger) { return; }
        ev.preventDefault();
        migrateLibrary(trigger.dataset.libMigrate || 'scan');
    });
    $('btn-lib-favorites').addEventListener('click', function () {
        switchTab('favorites');
    });
    $('btn-library-action-close').addEventListener('click', function () {
        closeLibraryActionSheet(false, true);
    });
    $('library-action-scrim').addEventListener('click', function () {
        if (Date.now() - libraryState.sheetOpenedAt < 500) { return; }
        closeLibraryActionSheet(false, true);
    });
    $('btn-library-action-export').addEventListener('click', function () {
        var it = libraryState.actionItem;
        closeLibraryActionSheet(true, false);
        if (it) {
            callNative({ action: 'libraryOpen', id: it.id });
        }
    });
    $('btn-library-action-delete').addEventListener('click', function () {
        var it = libraryState.actionItem;
        closeLibraryActionSheet(true, false);
        if (it) { askLibraryDelete(it); }
    });
    $('btn-lib-select-all').addEventListener('click', selectAllLibrary);
    $('btn-lib-delete-selected').addEventListener('click', deleteSelectedLibrary);
    $('btn-lib-exit-manage').addEventListener('click', toggleLibraryManage);
    $('btn-fav-refresh').addEventListener('click', refreshFavorites);
    $('btn-fav-back').addEventListener('click', function () {
        goBack('library');
    });
    $('btn-history-back').addEventListener('click', function () {
        goBack('feed');
    });
    $('btn-history-clear').addEventListener('click', askHistoryClear);
    $('btn-feed-history').addEventListener('click', function () {
        switchTab('history');
    });
    $('btn-feed-refresh').addEventListener('click', function () {
        refreshFeedHubTab();
    });
    Array.prototype.forEach.call(
        document.querySelectorAll('#feed-tabs .seg-btn'),
        function (btn) {
            btn.addEventListener('click', function () {
                setFeedHubTab(btn.dataset.feedTab);
            });
        });
    $('btn-feed-download').addEventListener('click', function () {
        var ids = feedHubActiveIds();
        if (!ids.length) { toast('本页没有可下载的结果'); return; }
        switchTab('download');
        callNative({ action: 'download', ids: ids });
    });
    $('week-category').addEventListener('change', function () {
        feedHubState.week.categoryId = this.value || '';
        loadWeek(1);
    });
    $('week-type').addEventListener('change', function () {
        feedHubState.week.weekType = this.value || 'manga';
        loadWeek(1);
    });
    $('serial-date').addEventListener('change', function () {
        feedHubState.serial.date = this.value || '0';
        loadSerialization(1);
    });
    $('serial-type').addEventListener('change', function () {
        feedHubState.serial.serType = this.value || 'all';
        loadSerialization(1);
    });
    $('btn-latest-prev').addEventListener('click', function () {
        var st = feedHubState.latest;
        if (st.page > 1) { loadLatest(st.page - 1); }
    });
    $('btn-latest-next').addEventListener('click', function () {
        var st = feedHubState.latest;
        if (st.pageCount > 0 && st.page >= st.pageCount) {
            toast('已经是最后一页');
            return;
        }
        loadLatest(st.page + 1);
    });
    $('btn-week-prev').addEventListener('click', function () {
        var st = feedHubState.week;
        if (st.page > 1) { loadWeek(st.page - 1); }
    });
    $('btn-week-next').addEventListener('click', function () {
        var st = feedHubState.week;
        if (st.pageCount > 0 && st.page >= st.pageCount) {
            toast('已经是最后一页');
            return;
        }
        loadWeek(st.page + 1);
    });
    $('btn-serial-prev').addEventListener('click', function () {
        var st = feedHubState.serial;
        if (st.page > 1) { loadSerialization(st.page - 1); }
    });
    $('btn-serial-next').addEventListener('click', function () {
        var st = feedHubState.serial;
        if (st.pageCount > 0 && st.page >= st.pageCount) {
            toast('已经是最后一页');
            return;
        }
        loadSerialization(st.page + 1);
    });
    $('feed-stage').addEventListener('scroll', function () {
        if (typeof window.IntersectionObserver === 'function') { return; }
        if (this._feedScanQueued) { return; }
        this._feedScanQueued = true;
        var stage = this;
        window.requestAnimationFrame(function () {
            stage._feedScanQueued = false;
            scanFeedViewport();
        });
    }, { passive: true });
    $('btn-lib-open-dir').addEventListener('click', askOpenDownloadFolder);
    $('btn-folder-back').addEventListener('click', handleDownloadFolderBack);
    $('btn-choose-dir').addEventListener('click', function () {
        if (window.Android &&
                typeof window.Android.chooseDownloadFolder === 'function') {
            setDownloadDirPickerBusy(true);
            window.Android.chooseDownloadFolder();
        } else {
            toast('当前环境不支持系统目录选择');
        }
    });

    // 阅读器
    $('gallery-close').addEventListener('click', closeGallery);
    $('gallery-settings-open').addEventListener('click', function () {
        openReaderSettings(this);
    });
    $('reader-settings-close').addEventListener('click', function () {
        closeReaderSettings(true);
    });
    $('reader-settings-scrim').addEventListener('click', function () {
        closeReaderSettings(true);
    });
    $('reader-layout-options').addEventListener('click', function (ev) {
        var button = ev.target && ev.target.closest
            ? ev.target.closest('[data-reader-layout]') : null;
        if (!button) { return; }
        navConfig.readerLayout =
            button.dataset.readerLayout === 'dual' ? 'dual' : 'single';
        galleryState.index = galleryAlignIndex(galleryState.index);
        syncReaderSettingsControls();
        if (!$('gallery').classList.contains('hidden')) {
            renderGallery();
        }
        applyNativeReaderSession(true);
        schedulePersistReaderSettings();
        scheduleSaveProgress();
    });
    $('reader-direction-options').addEventListener('click', function (ev) {
        var button = ev.target && ev.target.closest
            ? ev.target.closest('[data-reader-rtl]') : null;
        if (!button) { return; }
        navConfig.readerRtl = button.dataset.readerRtl === 'true';
        syncReaderSettingsControls();
        if (!$('gallery').classList.contains('hidden')) {
            renderGallery();
        }
        schedulePersistReaderSettings();
    });
    $('reader-orientation-options').addEventListener('click', function (ev) {
        var button = ev.target && ev.target.closest
            ? ev.target.closest('[data-reader-orientation]') : null;
        if (!button) { return; }
        var orientation = button.dataset.readerOrientation || 'auto';
        navConfig.readerOrientation =
            (orientation === 'portrait' || orientation === 'landscape') ?
                orientation : 'auto';
        syncReaderSettingsControls();
        applyNativeReaderSession(true);
        schedulePersistReaderSettings();
    });
    $('reader-brightness').addEventListener('input', function () {
        navConfig.readerBrightness =
            Math.max(0.05, Math.min(1, Number(this.value) / 100));
        syncReaderSettingsControls();
        applyNativeReaderSession(true);
        schedulePersistReaderSettings();
    });
    $('btn-reader-brightness-system').addEventListener('click', function () {
        navConfig.readerBrightness = -1;
        syncReaderSettingsControls();
        applyNativeReaderSession(true);
        schedulePersistReaderSettings();
        toast('阅读亮度已改为跟随系统');
    });
    $('reader-volume-keys').addEventListener('change', function () {
        navConfig.readerVolumeKeys = !!this.checked;
        applyNativeReaderSession(true);
        schedulePersistReaderSettings();
    });
    $('gallery-prev').addEventListener('click', function () { galleryStep(-1); });
    $('gallery-next').addEventListener('click', function () { galleryStep(1); });
    $('btn-gallery-jump').addEventListener('click', function () {
        galleryJumpToPage($('gallery-jump-input').value);
    });
    $('gallery-jump-input').addEventListener('focus', function () {
        this.select();
    });
    $('gallery-jump-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            galleryJumpToPage(this.value);
        }
    });
    $('gallery-retry').addEventListener('click', function () {
        if (!galleryState.online || !galleryState.albumId) { return; }
        showGalleryRetry(false);
        beginOnlineRead(galleryState.photoIndex, false, '正在重新加载…');
    });

    // 弹窗
    $('modal-cancel').addEventListener('click', function () {
        libraryState.pendingDelete = null;
        libraryState.pendingBatch = null;
        closeConfirm();
    });
    $('modal-ok').addEventListener('click', function () {
        var action = modalConfirmAction;
        var it = libraryState.pendingDelete;
        var batch = libraryState.pendingBatch;
        libraryState.pendingDelete = null;
        libraryState.pendingBatch = null;
        closeConfirm();
        if (action) {
            action();
            return;
        }
        if (batch && batch.length) {
            callNative({ action: 'libraryDeleteMany', ids: batch });
        } else if (it) {
            callNative({ action: 'libraryDelete', id: it.id });
        }
    });

    // 本子之神
    $('btn-oracle-send').addEventListener('click', askOracle);
    $('oracle-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            askOracle();
        }
    });
    $('btn-oracle-clear').addEventListener('click', clearOracle);
    $('btn-oracle-results-toggle').addEventListener('click', toggleOracleResults);
    $('btn-oracle-top').addEventListener('click', oracleBackToTop);
    $('btn-oracle-back').addEventListener('click', function () {
        switchTab('home');
    });
$('btn-home-refresh').addEventListener('click', function () {
    playHomeIconTap(this, true);
    if (!downloadState.ready) { toast('等待 jmcomic 初始化…'); return; }
    loadHome(true);
});

    $('btn-probe').addEventListener('click', function () { callNative({ action: 'probe' }); });
    $('btn-open-log').addEventListener('click', function () { switchTab('log'); });
    $('btn-log-back').addEventListener('click', function () {
        goBack('settings');
    });
    $('btn-clear-log').addEventListener('click', function () { $('log').innerHTML = ''; });

    // 本子之神的快捷提问：点一下直接发起检索，把空白区变成可用的起点。
    Array.prototype.forEach.call(
        document.querySelectorAll('.oracle-chip'),
        function (chip) {
            chip.addEventListener('click', function () {
                var input = $('oracle-input');
                if (input) { input.value = chip.dataset.query || ''; }
                askOracle();
            });
        });

    // 液态底栏（app.js 末尾的独立 IIFE）只通过这个桥读写导航状态，
    // 不复制主应用的 activeTab / navConfig。
    window.JMNavBridge = {
        items: bottomNavItems,
        active: function () { return activeTab; },
        switchTab: function (key) { switchTab(key); },
        search: function (query) {
            openSearchPage(query, !!String(query == null ? '' : query).trim());
        }
    };
    window.JMDownloadRingBridge = {
        start: startPrimaryDownload,
        cancel: function () { callNative({ action: 'cancel' }); }
    };
    bindDetailCoverLongPress();

    // ------------------------------------------------------------------
    // 启动
    // ------------------------------------------------------------------
    setActionsEnabled(false);
    setSearchChrome(false);
    initSearchFilterOptions();
    setupAllPickers();
    renderBottomNav();
    renderQuickIcons();
    syncNavSettings();
    refreshAppLockState();
    log('界面已加载，正在等待 Python 初始化…');
})();

/* =====================================================================
   液态底栏（iOS Liquid Pill）· Android 适配
   来源：dsh-design-studio/assets/motion/ios-pill-tabbar.html 的 data-comp。
   只负责底栏 DOM、镜头弹簧与搜索条的展开/收起；导航状态来自
   window.JMNavBridge（app.js 主逻辑提供的唯一桥）。
   ===================================================================== */
(function () {
    'use strict';

    var bridge = window.JMNavBridge;
    var el = document.getElementById('tabbar');
    if (!bridge || !el) { return; }

    var reduceQuery = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    var items = [];
    var tabs = [];
    var row = null, lens = null, bar = null, search = null, toggle = null, q = null;
    var progressLayer = null, cancelDownloadBtn = null;
    var downloadIconTimer = 0, downloadResetTimer = 0;
    var W = 57.5, cur = 0, L = 0, R = 57.5, vl = 0, vr = 0, tl = 0, tr = 57.5;
    var kl = 300, kr = 300, raf = 0, last = 0;
    var searchOpen = false;
    var activeKey = '';

    function reduceMotion() {
        return !!(reduceQuery && reduceQuery.matches);
    }

    function findIndex(key) {
        for (var i = 0; i < items.length; i++) {
            if (items[i].key === key) { return i; }
        }
        return -1;
    }

    function applySelected(index) {
        tabs.forEach(function (tab, k) {
            var on = k === index;
            tab.setAttribute('aria-selected', on ? 'true' : 'false');
            tab.tabIndex = on ? 0 : -1;
        });
    }

    function clearSelection() {
        tabs.forEach(function (tab) {
            tab.setAttribute('aria-selected', 'false');
            tab.tabIndex = -1;
        });
        // 没有选中项时仍保留一个 Tab 落点，键盘用户可以用方向键继续浏览。
        if (tabs[cur]) { tabs[cur].tabIndex = 0; }
    }

    function clearFallback() {
        tabs.forEach(function (tab) { tab.removeAttribute('data-pt-fallback'); });
    }

    function paint() {
        if (!lens) { return; }
        lens.style.width = Math.max(0, R - L).toFixed(2) + 'px';
        lens.style.transform = 'translateX(' + L.toFixed(2) + 'px) scaleY(' +
            (1 - Math.min(.1, Math.max(0, R - L - W) / 360)).toFixed(4) + ')';
    }

    function halt() {
        if (raf) {
            cancelAnimationFrame(raf);
            raf = 0;
        }
        L = tl; R = tr; vl = 0; vr = 0;
        paint();
    }

    function step(now) {
        if (reduceMotion()) { return halt(); }
        var dt = last ? Math.min(.017, (now - last) / 2e3) : .008;
        last = now;
        for (var n = 0; n < 2; n++) {
            vl += (-kl * (L - tl) - 1.48 * Math.sqrt(kl) * vl) * dt;
            L += vl * dt;
            vr += (-kr * (R - tr) - 1.48 * Math.sqrt(kr) * vr) * dt;
            R += vr * dt;
        }
        if (Math.abs(L - tl) + Math.abs(R - tr) + Math.abs(vl) + Math.abs(vr) < .04) {
            return halt();
        }
        raf = requestAnimationFrame(step);
        paint();
    }

    function pop(svg) {
        if (!svg || reduceMotion() || typeof svg.animate !== 'function') { return; }
        var token = getComputedStyle(document.documentElement)
            .getPropertyValue('--motion-success').trim();
        var duration = /ms$/i.test(token) ? parseFloat(token) : 460;
        svg.animate(
            [{ scale: '1' }, { scale: '.82' }, { scale: '1.12' }, { scale: '1' }],
            { duration: duration || 460, easing: 'ease-out' }
        );
    }

    function setDownloadPercent(value) {
        var pct = Math.max(0, Math.min(100, Number(value) || 0));
        el.style.setProperty('--download-p', (pct / 100).toFixed(4));
        el.style.setProperty('--download-fill', pct.toFixed(2) + '%');
    }

    function clearDownloadTimers() {
        if (downloadIconTimer) {
            clearTimeout(downloadIconTimer);
            downloadIconTimer = 0;
        }
        if (downloadResetTimer) {
            clearTimeout(downloadResetTimer);
            downloadResetTimer = 0;
        }
    }

    function beginDownloadVisual() {
        clearDownloadTimers();
        if (searchOpen) { setSearchMode(false, false); }
        el.classList.remove('is-download-finishing', 'is-download-paused',
            'is-download-cancelling');
        el.classList.add('is-downloading');
        el.removeAttribute('data-download-result');
        setDownloadPercent(0);
    }

    function progressDownloadVisual(pct) {
        if (!el.classList.contains('is-downloading')) {
            beginDownloadVisual();
        }
        setDownloadPercent(pct);
    }

    function pauseDownloadVisual() {
        if (!el.classList.contains('is-downloading')) { return; }
        el.classList.remove('is-download-cancelling');
        el.classList.add('is-download-paused');
    }

    function resumeDownloadVisual() {
        el.classList.remove('is-download-paused', 'is-download-cancelling');
    }

    function cancelDownloadVisual() {
        if (!el.classList.contains('is-downloading')) { return; }
        el.classList.add('is-download-paused', 'is-download-cancelling');
    }

    function finishDownloadVisual(ok, cancelled) {
        clearDownloadTimers();
        el.classList.remove('is-downloading', 'is-download-paused',
            'is-download-cancelling');
        el.classList.add('is-download-finishing');
        if (cancelled) {
            el.removeAttribute('data-download-result');
            if (toggle) { toggle.setAttribute('aria-label', '搜索'); }
        } else {
            el.setAttribute('data-download-result', ok ? 'done' : 'error');
            if (toggle) {
                toggle.setAttribute('aria-label', ok ? '下载完成' : '下载失败');
            }
        }
        if (ok && !cancelled) { setDownloadPercent(100); }
        downloadIconTimer = setTimeout(function () {
            downloadIconTimer = 0;
            el.removeAttribute('data-download-result');
            if (toggle) {
                toggle.setAttribute('aria-label',
                    searchOpen ? '收起搜索' : '搜索');
            }
        }, 920);
        downloadResetTimer = setTimeout(function () {
            downloadResetTimer = 0;
            el.classList.remove('is-download-finishing');
            setDownloadPercent(0);
        }, 1420);
    }

    function measure() {
        var n = tabs.length || 1;
        var width = row ? row.clientWidth : 0;
        W = width > 0 ? width / n : 57.5;
        tl = cur * W;
        tr = tl + W;
    }

    function searchRowTransform() {
        // 胶囊收成 50px 圆时，把当前选中项的图标移到圆的中心。
        return 'translateX(' + (22 - W / 2 - cur * W).toFixed(2) + 'px)';
    }

    function setSearchMode(on, focusInput) {
        if (!el || !q) { return; }
        if (on === searchOpen) {
            if (on && focusInput) {
                try { q.focus(); } catch (e) {}
            }
            return;
        }
        if (on) {
            halt();
            searchOpen = true;
            el.setAttribute('data-search', '');
            if (toggle) {
                toggle.setAttribute('aria-expanded', 'true');
                toggle.setAttribute('aria-label', '收起搜索');
            }
            tabs.forEach(function (tab) { tab.tabIndex = -1; });
            clearFallback();
            if (el.classList.contains('pt-no-tab') && tabs[cur]) {
                tabs[cur].setAttribute('data-pt-fallback', '');
            }
            q.tabIndex = 0;
            row.style.transform = searchRowTransform();
            if (focusInput) {
                // 等宽度展开的 CSS 过渡起跑后再聚焦，避免 Android 键盘先弹。
                setTimeout(function () {
                    if (!searchOpen) { return; }
                    try {
                        q.focus();
                    } catch (e) {}
                }, 60);
            }
        } else {
            searchOpen = false;
            el.removeAttribute('data-search');
            if (toggle) {
                toggle.setAttribute('aria-expanded', 'false');
                toggle.setAttribute('aria-label', '搜索');
            }
            q.tabIndex = -1;
            try { q.blur(); } catch (e) {}
            row.style.transform = '';
            clearFallback();
            if (el.classList.contains('pt-no-tab')) {
                clearSelection();
            } else {
                applySelected(cur);
            }
        }
    }

    function setActive(name, animate) {
        if (searchOpen) { setSearchMode(false, false); }
        var index = findIndex(name);
        if (index < 0) {
            clearSelection();
            clearFallback();
            el.classList.add('pt-no-tab');
            el.classList.toggle('has-search-current', name === 'search');
            return;
        }
        el.classList.remove('pt-no-tab');
        el.classList.remove('has-search-current');
        clearFallback();
        if (index === cur) {
            activeKey = name;
            applySelected(cur);
            return;
        }
        var dir = index > cur ? 1 : -1;
        cur = index;
        tl = cur * W;
        tr = tl + W;
        el.style.setProperty('--i', cur);
        activeKey = name;
        applySelected(cur);

        if (animate === false || reduceMotion()) {
            return halt();
        }
        // 前缘强弹簧、后缘弱弹簧：先拉长再收拢，过冲控制在 5% 以内。
        kl = dir > 0 ? 210 : 460;
        kr = dir > 0 ? 460 : 210;
        pop(tabs[cur] ? tabs[cur].querySelector('svg') : null);
        if (!raf) {
            last = 0;
            raf = requestAnimationFrame(step);
        }
    }

    function onSearchKeyDown(ev) {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            var query = q ? q.value.trim() : '';
            setSearchMode(false, false);
            if (q) { q.value = ''; }
            bridge.search(query);
        } else if (ev.key === 'Escape') {
            ev.preventDefault();
            setSearchMode(false, false);
        }
    }

    function render(nextItems, activeName) {
        halt();
        el.innerHTML = '';
        el.removeAttribute('data-search');
        el.removeAttribute('data-download-result');
        el.classList.remove('is-downloading', 'is-download-finishing',
            'is-download-paused', 'is-download-cancelling');
        setDownloadPercent(0);
        searchOpen = false;
        items = (nextItems || []).slice();
        tabs = [];

        var dock = document.createElement('div');
        dock.className = 'pt-dock';

        progressLayer = document.createElement('span');
        progressLayer.className = 'pt-download-progress';
        progressLayer.setAttribute('aria-hidden', 'true');
        cancelDownloadBtn = document.createElement('button');
        cancelDownloadBtn.type = 'button';
        cancelDownloadBtn.className = 'pt-download-cancel';
        cancelDownloadBtn.setAttribute('aria-label', '取消下载');
        cancelDownloadBtn.innerHTML =
            '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                '<path d="m6 6 12 12M18 6 6 18"/></svg>';

        bar = document.createElement('div');
        bar.className = 'pt-bar';
        bar.setAttribute('role', 'tablist');
        bar.setAttribute('aria-label', '主导航');

        row = document.createElement('div');
        row.className = 'pt-row';
        lens = document.createElement('span');
        lens.className = 'pt-lens';
        lens.setAttribute('aria-hidden', 'true');
        row.appendChild(lens);

        items.forEach(function (item) {
            var tab = document.createElement('button');
            tab.type = 'button';
            tab.className = 'pt-tab';
            tab.setAttribute('role', 'tab');
            tab.setAttribute('data-key', item.key);
            tab.setAttribute('aria-selected', 'false');
            tab.tabIndex = -1;
            tab.innerHTML = (item.icon || '') + '<span></span>';
            var label = tab.querySelector('span');
            if (label) { label.textContent = item.label || item.key; }
            row.appendChild(tab);
            tabs.push(tab);
        });
        bar.appendChild(row);

        search = document.createElement('div');
        search.className = 'pt-search';
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'pt-search-toggle';
        toggle.setAttribute('aria-label', '搜索');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML =
            '<span class="pt-action-icon pt-action-search">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                    '<circle cx="11" cy="11" r="6.5"/>' +
                    '<path d="m16 16 4 4"/></svg></span>' +
            '<span class="pt-action-icon pt-action-download">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="M12 4v10.2M7.8 9.8 12 14l4.2-4.2"/>' +
                    '<path d="M5 20h14"/></svg></span>' +
            '<span class="pt-action-icon pt-action-pause">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="M9 6v12M15 6v12"/></svg></span>' +
            '<span class="pt-action-icon pt-action-done">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="m5.5 12.5 4 4 9-9"/></svg></span>' +
            '<span class="pt-action-icon pt-action-error">' +
                '<svg viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="m6 6 12 12M18 6 6 18"/></svg></span>';
        q = document.createElement('input');
        q.type = 'search';
        q.className = 'pt-q';
        q.id = 'pill-search';
        q.placeholder = '搜索本子、作者、标签…';
        q.setAttribute('aria-label', '搜索本子、作者、标签');
        q.setAttribute('autocomplete', 'off');
        q.setAttribute('enterkeyhint', 'search');
        q.tabIndex = -1;
        q.addEventListener('keydown', onSearchKeyDown);
        search.appendChild(toggle);
        search.appendChild(q);

        dock.appendChild(bar);
        dock.appendChild(search);
        el.appendChild(progressLayer);
        el.appendChild(cancelDownloadBtn);
        el.appendChild(dock);

        var index = findIndex(activeName);
        index = findIndex(activeKey);
        if (index < 0 || index >= items.length) { index = 0; }
        cur = Math.max(0, index);
        activeKey = items[cur] ? items[cur].key : '';
        measure();
        L = tl; R = tr; vl = 0; vr = 0;
        kl = 300; kr = 300; raf = 0; last = 0;
        el.style.setProperty('--i', cur);
        paint();
        setActive(activeName, false);
    }

    function onResize() {
        if (!row) { return; }
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        measure();
        L = tl; R = tr; vl = 0; vr = 0;
        paint();
        if (searchOpen) {
            row.style.transform = searchRowTransform();
        }
    }

    el.addEventListener('click', function (ev) {
        var target = ev.target;
        if (!target || !target.closest) { return; }

        var cancelBtn = target.closest('.pt-download-cancel');
        if (cancelBtn) {
            cancelDownloadVisual();
            if (window.JMDownloadCommand &&
                    window.JMDownloadCommand.cancel) {
                window.JMDownloadCommand.cancel();
            }
            return;
        }
        var searchTarget = target.closest('.pt-search') ||
            target.closest('.pt-search-toggle');
        if (searchTarget && el.classList.contains('is-downloading')) {
            var paused = el.classList.contains('is-download-paused');
            if (paused) {
                resumeDownloadVisual();
                if (window.JMDownloadCommand &&
                        window.JMDownloadCommand.resume) {
                    window.JMDownloadCommand.resume();
                }
            } else {
                pauseDownloadVisual();
                if (window.JMDownloadCommand &&
                        window.JMDownloadCommand.pause) {
                    window.JMDownloadCommand.pause();
                }
            }
            return;
        }
        var toggleBtn = target.closest('.pt-search-toggle');
        if (toggleBtn) {
            setSearchMode(!searchOpen, !searchOpen);
            return;
        }
        if (target.closest('.pt-search')) {
            if (!searchOpen) {
                setSearchMode(true, true);
            } else if (q) {
                try { q.focus(); } catch (e) {}
            }
            return;
        }
        if (searchOpen) {
            if (target.closest('.pt-bar')) { setSearchMode(false, false); }
            return;
        }
        var tab = target.closest('.pt-tab');
        if (tab) {
            var key = tab.getAttribute('data-key');
            if (key) { bridge.switchTab(key); }
        }
    });

    el.addEventListener('keydown', function (ev) {
        if (searchOpen) { return; }
        var target = ev.target;
        if (!target || !target.closest || !target.closest('.pt-tab')) { return; }
        var d = ev.key === 'ArrowRight' ? 1 : (ev.key === 'ArrowLeft' ? -1 : 0);
        if (!d || !tabs.length) { return; }
        ev.preventDefault();
        var next = (cur + d + tabs.length) % tabs.length;
        var nextKey = items[next] && items[next].key;
        if (nextKey) { bridge.switchTab(nextKey); }
        if (tabs[next]) {
            try { tabs[next].focus(); } catch (e) {}
        }
    });

    if (reduceQuery) {
        var onReduceChange = function () {
            if (reduceQuery.matches) { halt(); }
        };
        if (reduceQuery.addEventListener) {
            reduceQuery.addEventListener('change', onReduceChange);
        } else if (reduceQuery.addListener) {
            reduceQuery.addListener(onReduceChange);
        }
    }

    window.addEventListener('resize', onResize);
    window.JMPillNav = {
        render: function (nextItems, activeName) {
            render(nextItems, activeName);
        },
        setActive: function (name, animate) {
            setActive(name, animate);
        }
    };
    window.JMPillDownload = {
        begin: beginDownloadVisual,
        progress: progressDownloadVisual,
        pause: pauseDownloadVisual,
        resume: resumeDownloadVisual,
        cancelling: cancelDownloadVisual,
        finish: finishDownloadVisual
    };

    render(bridge.items(), bridge.active());
})();

/* =====================================================================
   进度下载（Download Ring）· 真实下载进度版
   来源：dsh-design-studio/assets/motion/download-ring.html 的 data-comp。
   组件本体由真实 downloadStarted / imgProgress / downloadDone 事件驱动；
   点击空闲胶囊会启动当前输入框里待下载的单本或批量任务。
   ===================================================================== */
(function () {
    'use strict';

    var el = document.querySelector('.c-download-ring');
    if (!el) { return; }
    var btn = el.querySelector('.dr-btn');
    if (!btn) { return; }

    var state = 'idle';   // idle / load / done
    var resetTimer = 0;
    var cancelling = false;

    function setP(value) {
        var p = Math.max(0, Math.min(1, Number(value) || 0));
        el.style.setProperty('--dr-p', p.toFixed(4));
    }

    function clearResetTimer() {
        if (resetTimer) {
            clearTimeout(resetTimer);
            resetTimer = 0;
        }
    }

    function reset() {
        clearResetTimer();
        state = 'idle';
        cancelling = false;
        el.classList.remove('is-load', 'is-done', 'is-press');
        setP(0);
        btn.setAttribute('aria-label', '下载');
        btn.removeAttribute('aria-disabled');
    }

    function begin() {
        if (state === 'load') { return; }
        clearResetTimer();
        cancelling = false;
        el.classList.remove('is-done');
        el.classList.add('is-load');
        setP(0);
        state = 'load';
        btn.setAttribute('aria-label', '取消下载');
        btn.removeAttribute('aria-disabled');
    }

    function progress(pct) {
        if (state !== 'load') { return; }
        setP((Number(pct) || 0) / 100);
    }

    function finish(ok) {
        clearResetTimer();
        cancelling = false;
        if (state !== 'load') { return; }
        if (!ok) {
            reset();
            return;
        }
        setP(1);
        el.classList.remove('is-load');
        el.classList.add('is-done');
        state = 'done';
        btn.setAttribute('aria-label', '已完成');
        resetTimer = setTimeout(reset, 1180);
    }

    btn.addEventListener('click', function () {
        if (state === 'idle') {
            var bridge = window.JMDownloadRingBridge;
            if (!bridge || typeof bridge.start !== 'function') { return; }
            if (bridge.start()) {
                // 原生 downloadStarted 到达前先收圆，按压反馈不等待 IPC 往返。
                begin();
            }
            return;
        }
        if (state !== 'load' || cancelling) { return; }
        cancelling = true;
        btn.setAttribute('aria-label', '取消中…');
        var cancelBridge = window.JMDownloadRingBridge;
        if (cancelBridge && typeof cancelBridge.cancel === 'function') {
            cancelBridge.cancel();
        } else {
            cancelling = false;
            btn.setAttribute('aria-label', '取消下载');
        }
    });

    window.JMDownloadRing = {
        begin: begin,
        progress: progress,
        finish: finish,
        reset: reset
    };
    reset();
})();

/* =====================================================================
   输入法感知底栏

   Android 的 adjustResize 会把 WebView 视口缩到键盘上方，fixed bottom 导航
   因而跟着顶起来。这里只在可编辑控件聚焦且视口明显变矮时隐藏底栏，失焦或
   键盘收起后立即恢复；横竖屏宽度变化会重建基准高度，避免误判。
   ===================================================================== */
(function () {
    'use strict';

    var root = document.documentElement;
    var vv = window.visualViewport;
    var baselineWidth = window.innerWidth || 0;
    var baselineHeight = 0;
    var timers = [];

    function viewportHeight() {
        var inner = Number(window.innerHeight) || 0;
        var visual = vv ? (Number(vv.height) || 0) : 0;
        if (inner > 0 && visual > 0) { return Math.min(inner, visual); }
        return inner || visual;
    }

    function isEditable(node) {
        if (!node || node.nodeType !== 1) { return false; }
        var tag = String(node.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA') { return !node.disabled && !node.readOnly; }
        if (node.isContentEditable) { return true; }
        if (tag !== 'INPUT') { return false; }
        var type = String(node.type || 'text').toLowerCase();
        return ['text', 'search', 'number', 'password', 'email', 'url', 'tel']
            .indexOf(type) >= 0 && !node.disabled && !node.readOnly;
    }

    function sync() {
        var width = window.innerWidth || 0;
        var height = viewportHeight();
        var focused = isEditable(document.activeElement);
        var open = root.classList.contains('jm-ime-open');

        if (width !== baselineWidth) {
            baselineWidth = width;
            baselineHeight = height;
        } else if (!focused && !open) {
            baselineHeight = height;
        } else if (!baselineHeight || height > baselineHeight) {
            baselineHeight = height;
        }

        var imeOpen = focused && baselineHeight > 0 &&
            baselineHeight - height >= 120;
        root.classList.toggle('jm-ime-open', imeOpen);
    }

    function scheduleSync() {
        timers.forEach(clearTimeout);
        timers = [0, 60, 180, 360].map(function (delay) {
            return setTimeout(sync, delay);
        });
    }

    baselineWidth = window.innerWidth || baselineWidth;
    baselineHeight = viewportHeight();
    document.addEventListener('focusin', scheduleSync, true);
    document.addEventListener('focusout', scheduleSync, true);
    window.addEventListener('resize', sync);
    if (vv) { vv.addEventListener('resize', sync); }
    sync();
})();

/* =====================================================================
   悬浮玻璃顶栏、页脚避让与上下导航滚动联动

   页头/分段/筛选作为顶部控制组留在文档流中，真正滚动的内容层向上拉到
   页面顶部，再用 padding-top 留出顶部安全高度；滚动时内容从玻璃后方
   经过。页脚分页/操作条改为悬浮玻璃层，滚动容器再按实际底部 chrome
   高度补 padding-bottom，最后内容能完整滚出所有底部悬浮层。

   垂直滚动增量以约 72% 灵敏度累计目标 progress，顶部控制组和主底栏用
   同一个轻微阻尼后的显示 progress 连续收起；反向滚动连续回弹，回顶归零。
   阻尼直接更新移动元素的 transform；玻璃表面在静止、滚动、阻尼、半收起、
   完全收起和回弹时始终使用同一 backdrop-filter。生产热循环不写调试属性；
   停止后收敛并结束 rAF。高度变化通过 ResizeObserver 重算；页面、发现分段、搜索/弹层/
   输入法和窗口变化会立即复位或重算。不在滚动回调中读取或写入布局尺寸。
   ===================================================================== */
(function () {
    'use strict';

    var HEAD_GAP = 10;
    var BOTTOM_GAP = 12;
    var REVERSE_DEADZONE = 1.5;
    var CHROME_SENSITIVITY = 0.72;
    var CHROME_SMOOTH_TAU = 35;
    var CHROME_SMOOTH_EPSILON = 0.002;
    var CHROME_TOP_SELECTOR = '.page-head, .seg-wrap, .search-head, .banner, ' +
        '.discovery-filter-bar';
    var BOTTOM_CHROME_SELECTOR = '.page-foot, .oracle-input-row';
    var ORACLE_TOOLS_STICKY_TOP = 8;
    var chromeTestMode = !!window.__jmChromeTest;
    var pageEls = Array.prototype.slice.call(document.querySelectorAll('.page'));
    if (!pageEls.length) { return; }

    var root = document.documentElement;
    var tabbar = document.getElementById('tabbar');
    var modalEl = document.getElementById('modal');
    var galleryEl = document.getElementById('gallery');
    var loadingEl = document.getElementById('loading');
    var reduceQuery = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var homePage = document.getElementById('page-home');
    var homeRefreshBtn = document.getElementById('btn-home-refresh');
    var homeRefreshMetrics = null;
    var homeRefreshLastY = null;
    var oraclePage = document.getElementById('page-oracle');
    var oracleResultTools = oraclePage
        ? oraclePage.querySelector('.oracle-result-tools') : null;
    var oracleToolsMetrics = null;
    var oracleToolsLastY = null;
    var scheduled = [];
    var frame = 0;
    var scrollQueue = [];
    var scrollFrame = 0;
    var smoothFrame = 0;
    var smoothLast = 0;
    var smoothPage = null;
    var activePage = document.querySelector('.page:not(.hidden)');
    var modalOpen = !!(modalEl && !modalEl.classList.contains('hidden'));
    var galleryOpen = !!(galleryEl && !galleryEl.classList.contains('hidden'));
    var loadingOpen = !!(loadingEl && !loadingEl.classList.contains('hidden'));
    var pickerOpen = !!document.querySelector('.picker-overlay');
    var imeOpen = root.classList.contains('jm-ime-open');
    var suspended = modalOpen || galleryOpen || loadingOpen ||
        pickerOpen || imeOpen;
    var raf = window.requestAnimationFrame
        ? window.requestAnimationFrame.bind(window)
        : function (callback) { return setTimeout(callback, 16); };
    var caf = window.cancelAnimationFrame
        ? window.cancelAnimationFrame.bind(window)
        : function (id) { clearTimeout(id); };

    function isVisible(el) {
        return !!el && el.getClientRects().length > 0;
    }

    function isBottomChromeVisible(el) {
        if (!isVisible(el)) { return false; }
        var cs = window.getComputedStyle(el);
        return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.001;
    }

    function pageFor(el) {
        return el && el.closest ? el.closest('.page') : null;
    }

    function stateFor(page) {
        if (!page._jmChromeState) {
            page._jmChromeState = {
                progress: 0,
                targetProgress: 0,
                dir: 0,
                dirAccum: 0,
                target: null,
                metrics: null,
                topEls: [],
                bottomEls: [],
                restoreHomePinned: false
            };
        }
        return page._jmChromeState;
    }

    function prefersReducedMotion() {
        return !!(reduceQuery && reduceQuery.matches);
    }

    function removeChromeTransform(el) {
        if (el) { el.style.removeProperty('transform'); }
    }

    function measureHomeRefresh(page) {
        if (page !== homePage || !homeRefreshBtn) { return; }
        var head = page.querySelector('.page-head');
        if (!head) { return; }
        var stickyTop = parseFloat(getComputedStyle(homeRefreshBtn).top);
        if (!isFinite(stickyTop)) { stickyTop = 8; }
        var buttonHeight = homeRefreshBtn.offsetHeight || 46;
        homeRefreshMetrics = {
            // offsetTop/offsetHeight ignore the page-entry WAAPI transform on
            // .page, so measuring during a tab transition still finds the
            // settled header position. No layout reads happen in the scroll rAF.
            restY: Math.max(0, head.offsetTop + page.offsetTop +
                (head.offsetHeight - buttonHeight) / 2 - stickyTop)
        };
    }

    function updateHomeRefreshForPage(page) {
        if (!homeRefreshBtn || !homeRefreshMetrics) { return; }
        var restY = homeRefreshMetrics.restY;
        var y = restY;
        if (page === homePage && page === activePage &&
                !suspended && !prefersReducedMotion()) {
            var chrome = stateFor(page);
            var topDistance = chrome.metrics
                ? Number(chrome.metrics.topDistance) || 0 : 0;
            if (chrome.target && topDistance > 0) {
                // 与页头使用同一个缓动 progress，避免刷新圆钮先于页头移动。
                y = Math.max(0, restY - chrome.progress * topDistance);
            }
        }
        y = Math.round(y * 100) / 100;
        if (homeRefreshLastY === y) { return; }
        homeRefreshLastY = y;
        homeRefreshBtn.style.transform =
            'translate3d(0,' + y.toFixed(2) + 'px,0)';
        if (chromeTestMode && homePage) {
            homePage.setAttribute('data-jm-home-refresh-y', y.toFixed(2));
            homePage.setAttribute('data-jm-home-refresh-rest', restY.toFixed(2));
        }
    }

    function measureOracleResultTools(page) {
        if (!oracleResultTools) { return; }
        if (page !== oraclePage || !isVisible(oracleResultTools)) {
            oracleToolsMetrics = null;
            oracleToolsLastY = null;
            removeChromeTransform(oracleResultTools);
            return;
        }
        oracleToolsLastY = null;
        oracleToolsMetrics = {
            // WebView 已经按系统栏 inset 留过边，8px 与首页刷新圆钮的顶部
            // 安全距离一致。offsetTop 不受页面入场 WAAPI transform 影响。
            restY: Math.max(0, oracleResultTools.offsetTop + page.offsetTop),
            stickyTop: ORACLE_TOOLS_STICKY_TOP
        };
    }

    function updateOracleResultToolsForPage(page) {
        if (!oracleResultTools || !oracleToolsMetrics) { return; }
        var restY = oracleToolsMetrics.restY;
        var y = 0;
        if (page === oraclePage && page === activePage &&
                !suspended && !prefersReducedMotion()) {
            var chrome = stateFor(page);
            var topDistance = chrome.metrics
                ? Number(chrome.metrics.topDistance) || 0 : 0;
            if (chrome.target && topDistance > 0) {
                y = Math.max(
                    oracleToolsMetrics.stickyTop - restY,
                    -chrome.progress * topDistance
                );
                y = Math.min(0, y);
            }
        }
        y = Math.round(y * 100) / 100;
        if (oracleToolsLastY === y) { return; }
        oracleToolsLastY = y;
        if (y) {
            oracleResultTools.style.transform =
                'translate3d(0,' + y.toFixed(2) + 'px,0)';
        } else {
            removeChromeTransform(oracleResultTools);
        }
        if (chromeTestMode && oraclePage) {
            oraclePage.setAttribute('data-jm-oracle-tools-y', y.toFixed(2));
            oraclePage.setAttribute(
                'data-jm-oracle-tools-rest',
                restY.toFixed(2)
            );
            oraclePage.setAttribute(
                'data-jm-oracle-tools-sticky-top',
                oracleToolsMetrics.stickyTop.toFixed(2)
            );
        }
    }

    function refreshChromeElements(page) {
        var st = stateFor(page);
        (st.topEls || []).forEach(removeChromeTransform);
        (st.bottomEls || []).forEach(removeChromeTransform);
        st.topEls = Array.prototype.slice.call(
            page.querySelectorAll(CHROME_TOP_SELECTOR)
        );
        st.bottomEls = Array.prototype.slice.call(
            page.querySelectorAll(BOTTOM_CHROME_SELECTOR)
        );
        st.topEls.forEach(removeChromeTransform);
        st.bottomEls.forEach(removeChromeTransform);
        if (page === oraclePage) {
            removeChromeTransform(oracleResultTools);
        }
        if (tabbar) { removeChromeTransform(tabbar); }
    }

    function targetsFor(page) {
        var targets = [];
        Array.prototype.forEach.call(page.querySelectorAll('.page-scroll'), function (el) {
            targets.push({ target: el, host: el });
        });
        // 发现页推荐流用 #feed-stage 滚动；把它的外壳一起上移，
        // 滚动区高度才能覆盖页头，而不是在底部留下空带。
        var stage = page.querySelector('#feed-stage');
        if (stage) {
            targets.push({
                target: stage,
                host: stage.closest ? (stage.closest('.feed-stage-shell') || stage) : stage
            });
        }
        return targets;
    }

    function clearTarget(item) {
        item.target.style.removeProperty('padding-top');
        item.target.style.removeProperty('padding-bottom');
        item.target.style.removeProperty('scroll-padding-top');
        item.target.style.removeProperty('scroll-padding-bottom');
        item.host.style.removeProperty('margin-top');
        item.target._jmScrollMetrics = null;
    }

    function bottomChromeFor(page) {
        var els = [];
        if (tabbar && isBottomChromeVisible(tabbar)) { els.push(tabbar); }
        Array.prototype.forEach.call(
            page.querySelectorAll(BOTTOM_CHROME_SELECTOR),
            function (el) {
                if (isBottomChromeVisible(el)) { els.push(el); }
            }
        );
        return els;
    }

    function applyChromeState(page) {
        if (!page || page !== activePage) { return; }
        var st = stateFor(page);
        var metrics = st.metrics || null;
        var topDistance = metrics ? metrics.topDistance : 0;
        var bottomDistance = metrics ? metrics.bottomDistance : 0;
        var progress = (prefersReducedMotion() || suspended) ? 0 : st.progress;
        var topShift = -progress * topDistance;
        var bottomShift = progress * bottomDistance;
        var topTransform = topShift
            ? 'translate3d(0,' + topShift + 'px,0)' : '';
        var bottomTransform = bottomShift
            ? 'translate3d(0,' + bottomShift + 'px,0)' : '';
        (st.topEls || []).forEach(function (el) {
            if (topTransform) { el.style.transform = topTransform; }
            else { el.style.removeProperty('transform'); }
        });
        (st.bottomEls || []).forEach(function (el) {
            if (bottomTransform) { el.style.transform = bottomTransform; }
            else { el.style.removeProperty('transform'); }
        });
        if (tabbar) {
            if (bottomShift) {
                tabbar.style.transform =
                    'translateX(-50%) ' + bottomTransform;
            } else {
                tabbar.style.removeProperty('transform');
            }
        }
        updateHomeRefreshForPage(page);
        updateOracleResultToolsForPage(page);
        if (chromeTestMode) {
            page.setAttribute('data-jm-chrome-progress', progress.toFixed(3));
            page.setAttribute(
                'data-jm-chrome-target-progress',
                st.targetProgress.toFixed(3)
            );
        }
    }

    function startChromeSmoothing(page) {
        if (!page || page !== activePage || smoothFrame) { return; }
        if (prefersReducedMotion() || suspended) { return; }
        smoothPage = page;
        smoothLast = 0;
        if (chromeTestMode) {
            page.setAttribute('data-jm-chrome-smoothing', '1');
        }
        smoothFrame = raf(stepChromeSmoothing);
    }

    function cancelChromeSmoothing() {
        if (smoothFrame) {
            caf(smoothFrame);
            smoothFrame = 0;
        }
        smoothLast = 0;
        if (smoothPage) {
            if (chromeTestMode) {
                smoothPage.removeAttribute('data-jm-chrome-smoothing');
            }
            smoothPage = null;
        }
    }

    function stepChromeSmoothing(now) {
        smoothFrame = 0;
        if (typeof now !== 'number') {
            now = window.performance && window.performance.now
                ? window.performance.now() : Date.now();
        }
        var page = activePage;
        if (!page) {
            cancelChromeSmoothing();
            return;
        }
        if (prefersReducedMotion() || suspended) {
            var suspendedState = stateFor(page);
            suspendedState.progress = 0;
            suspendedState.targetProgress = 0;
            cancelChromeSmoothing();
            applyChromeState(page);
            return;
        }
        var st = stateFor(page);
        var dt = smoothLast ? Math.min(50, Math.max(1, now - smoothLast)) : 16.7;
        smoothLast = now;
        var diff = st.targetProgress - st.progress;
        if (Math.abs(diff) <= CHROME_SMOOTH_EPSILON) {
            if (st.progress !== st.targetProgress) {
                st.progress = st.targetProgress;
                applyChromeState(page);
            }
            cancelChromeSmoothing();
            return;
        }
        var k = 1 - Math.exp(-dt / CHROME_SMOOTH_TAU);
        st.progress += diff * k;
        if (Math.abs(st.targetProgress - st.progress) <= CHROME_SMOOTH_EPSILON) {
            st.progress = st.targetProgress;
        }
        applyChromeState(page);
        smoothFrame = raf(stepChromeSmoothing);
    }

    function resetChrome(page) {
        if (!page) { return; }
        var st = stateFor(page);
        st.progress = 0;
        st.targetProgress = 0;
        st.dir = 0;
        st.dirAccum = 0;
        if (st.target) { st.lastTop = st.target.scrollTop; }
        if (smoothPage === page || page === activePage) {
            cancelChromeSmoothing();
        }
        applyChromeState(page);
    }

    function syncActivePage() {
        var next = document.querySelector('.page:not(.hidden)');
        if (next === activePage) { return; }
        if (activePage) { resetChrome(activePage); }
        activePage = next;
        if (activePage) {
            var st = stateFor(activePage);
            st.target = null;
            st.metrics = null;
            st.restoreHomePinned = activePage === homePage;
            resetChrome(activePage);
            schedulePage(activePage);
        } else {
            if (tabbar) {
                removeChromeTransform(tabbar);
            }
        }
        updateHomeRefreshForPage(activePage);
    }

    function layoutPage(page) {
        if (!page || page.classList.contains('hidden')) { return; }
        var isActive = page === activePage;
        // 测量期间先清除位移，避免把上一帧的 transform 算进安全距离。
        if (isActive) { refreshChromeElements(page); }
        if (isActive) {
            measureHomeRefresh(page);
            measureOracleResultTools(page);
        }
        var items = targetsFor(page);
        // 先去回自己写入的内联值，才能按正常文档流测量当前顶栏高度。
        items.forEach(clearTarget);
        var visible = items.filter(function (item) {
            return isVisible(item.target);
        });
        if (!visible.length) {
            var emptyState = stateFor(page);
            emptyState.target = null;
            emptyState.metrics = null;
            emptyState.progress = 0;
            emptyState.targetProgress = 0;
            emptyState.dir = 0;
            emptyState.dirAccum = 0;
            if (isActive) {
                cancelChromeSmoothing();
            }
            if (isActive) { applyChromeState(page); }
            if (isActive) { updateHomeRefreshForPage(page); }
            return;
        }

        // 读取一次布局，确保所有 clearTarget 已生效。
        var pageRect = page.getBoundingClientRect();
        var viewportHeight = window.innerHeight || pageRect.height || 1;
        var offsets = visible.map(function (item) {
            var targetRect = item.target.getBoundingClientRect();
            return Math.max(0, targetRect.top - pageRect.top);
        });
        var navVisible = !!(tabbar && isBottomChromeVisible(tabbar));
        var navTop = navVisible ? tabbar.getBoundingClientRect().top : viewportHeight;
        var navDistance = navVisible
            ? Math.max(0, viewportHeight - navTop) : 0;
        var bottomEls = isActive ? bottomChromeFor(page) : [];
        var safeTop = viewportHeight;
        if (bottomEls.length) {
            safeTop = Math.min.apply(null, bottomEls.map(function (el) {
                return el.getBoundingClientRect().top;
            }));
        }

        visible.forEach(function (item, index) {
            var offset = offsets[index];
            if (!(offset > 0)) { return; }
            item.host.style.marginTop = (-offset) + 'px';
            item.target.style.paddingTop = (offset + HEAD_GAP) + 'px';
            // 对发现页 scroll-snap、列表 scrollIntoView / 表单聚焦同样有效。
            item.target.style.scrollPaddingTop = (offset + HEAD_GAP) + 'px';
        });

        // 顶部 margin/padding 生效后再量 target 的最终底边，计算底部避让。
        visible.forEach(function (item, index) {
            var offset = offsets[index];
            var targetRect = item.target.getBoundingClientRect();
            var bottomSafe = BOTTOM_GAP;
            if (bottomEls.length && targetRect.bottom > safeTop) {
                bottomSafe = Math.max(
                    BOTTOM_GAP,
                    targetRect.bottom - safeTop + BOTTOM_GAP
                );
            }
            item.target.style.paddingBottom = bottomSafe + 'px';
            item.target.style.scrollPaddingBottom = bottomSafe + 'px';
            item.target._jmScrollMetrics = {
                topDistance: offset,
                bottomDistance: navDistance,
                reference: Math.max(
                    1,
                    offset,
                    navDistance
                ),
                bottomSafe: bottomSafe
            };
        });

        if (isActive) {
            var st = stateFor(page);
            var primary = null;
            visible.forEach(function (item) {
                if (item.target === st.target) { primary = item; }
            });
            if (!primary) { primary = visible[0]; }
            if (st.target !== primary.target) {
                st.progress = 0;
                st.targetProgress = 0;
                st.dir = 0;
                st.dirAccum = 0;
                st.target = primary.target;
                if (isActive) { cancelChromeSmoothing(); }
            }
            if (page === homePage && st.restoreHomePinned) {
                st.restoreHomePinned = false;
                if (primary.target.scrollTop > 0) {
                    st.progress = 1;
                    st.targetProgress = 1;
                    st.dir = 1;
                    st.dirAccum = 0;
                }
            }
            st.metrics = primary.target._jmScrollMetrics;
            st.lastTop = primary.target.scrollTop;
            page.setAttribute(
                'data-jm-top-distance',
                st.metrics.topDistance.toFixed(1)
            );
            page.setAttribute(
                'data-jm-bottom-distance',
                st.metrics.bottomDistance.toFixed(1)
            );
            applyChromeState(page);
            updateHomeRefreshForPage(page);
        }
    }

    function schedulePage(page) {
        if (!page) { return; }
        if (scheduled.indexOf(page) < 0) { scheduled.push(page); }
        if (frame) { return; }
        frame = raf(function () {
            frame = 0;
            var batch = scheduled;
            scheduled = [];
            batch.forEach(layoutPage);
        });
    }

    function scheduleAll() {
        pageEls.forEach(schedulePage);
    }

    function processScrollTarget(target) {
        var page = pageFor(target);
        if (!page || page.classList.contains('hidden')) { return; }
        if (page !== activePage) { syncActivePage(); }
        if (!activePage || page !== activePage) { return; }
        updateHomeRefreshForPage(page);
        if (suspended || prefersReducedMotion()) {
            resetChrome(page);
            return;
        }
        var st = stateFor(page);
        var metrics = target._jmScrollMetrics;
        if (!metrics) {
            schedulePage(page);
            return;
        }
        var top = target.scrollTop;
        if (st.target !== target) {
            st.target = target;
            st.metrics = metrics;
            st.progress = 0;
            st.targetProgress = 0;
            st.dir = 0;
            st.dirAccum = 0;
            st.lastTop = top;
            cancelChromeSmoothing();
        }
        if (top <= 0.5) {
            st.progress = 0;
            st.targetProgress = 0;
            st.dir = 0;
            st.dirAccum = 0;
            st.lastTop = top;
            st.metrics = metrics;
            cancelChromeSmoothing();
            applyChromeState(page);
            return;
        }
        var delta = top - st.lastTop;
        st.lastTop = top;
        st.metrics = metrics;
        if (!delta) { return; }

        var sign = delta > 0 ? 1 : -1;
        var moved = delta;
        if (st.dir && sign !== st.dir) {
            st.dirAccum += delta;
            if (Math.abs(st.dirAccum) < REVERSE_DEADZONE) { return; }
            moved = st.dirAccum;
            st.dirAccum = 0;
            st.dir = sign;
        } else {
            st.dir = sign;
            st.dirAccum = 0;
        }

        var reference = metrics.reference > 0 ? metrics.reference : 1;
        var previousTarget = st.targetProgress;
        st.targetProgress = Math.max(
            0,
            Math.min(
                1,
                st.targetProgress +
                    moved / (reference / CHROME_SENSITIVITY)
            )
        );
        if (st.targetProgress !== previousTarget) {
            startChromeSmoothing(page);
        }
    }

    function flushScrollQueue() {
        scrollFrame = 0;
        var queue = scrollQueue;
        scrollQueue = [];
        queue.forEach(processScrollTarget);
    }

    function onChromeScroll(event) {
        var target = event.currentTarget;
        if (scrollQueue.indexOf(target) < 0) { scrollQueue.push(target); }
        if (scrollFrame) { return; }
        scrollFrame = raf(flushScrollQueue);
    }

    if (typeof window.ResizeObserver === 'function') {
        var observed = [];
        pageEls.forEach(function (page) {
            observed.push(page);
            Array.prototype.forEach.call(
                page.querySelectorAll(
                    '.page-head, .seg-wrap, .search-head, .banner, ' +
                    '.oracle-result-tools, .discovery-filter-bar, ' +
                    '.feed-pane, .page-foot, .oracle-input-row'
                ),
                function (el) { observed.push(el); }
            );
        });
        var resizeObserver = new window.ResizeObserver(function (entries) {
            entries.forEach(function (entry) {
                var page = entry.target.closest
                    ? entry.target.closest('.page') : null;
                schedulePage(page);
            });
        });
        observed.forEach(function (el) { resizeObserver.observe(el); });
    }

    if (typeof window.MutationObserver === 'function') {
        var mutationObserver = new window.MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                var page = pageFor(mutation.target);
                if (!page) { return; }
                var target = mutation.target;
                if (target.classList && target.classList.contains('feed-pane')) {
                    resetChrome(page);
                } else if (target.classList && target.classList.contains('page')) {
                    syncActivePage();
                }
                schedulePage(page);
            });
        });
        pageEls.concat(Array.prototype.slice.call(document.querySelectorAll(
            '.feed-pane, .page-foot, .banner, .oracle-result-tools'
        ))).forEach(function (el) {
            mutationObserver.observe(el, {
                attributes: true,
                attributeFilter: ['class']
            });
        });
    }

    function syncSuspendedState() {
        var next = modalOpen || galleryOpen || loadingOpen ||
            pickerOpen || imeOpen;
        if (next === suspended) { return; }
        suspended = next;
        if (activePage) { resetChrome(activePage); }
        if (!next && activePage === homePage) {
            stateFor(activePage).restoreHomePinned = true;
        }
        updateHomeRefreshForPage(activePage);
        scheduleAll();
    }

    if (typeof window.MutationObserver === 'function') {
        if (modalEl) {
            new window.MutationObserver(function () {
                var next = !modalEl.classList.contains('hidden');
                if (next === modalOpen) { return; }
                modalOpen = next;
                syncSuspendedState();
            }).observe(modalEl, {
                attributes: true,
                attributeFilter: ['class']
            });
        }
        if (galleryEl) {
            new window.MutationObserver(function () {
                var next = !galleryEl.classList.contains('hidden');
                if (next === galleryOpen) { return; }
                galleryOpen = next;
                syncSuspendedState();
            }).observe(galleryEl, {
                attributes: true,
                attributeFilter: ['class']
            });
        }
        if (loadingEl) {
            new window.MutationObserver(function () {
                var next = !loadingEl.classList.contains('hidden');
                if (next === loadingOpen) { return; }
                loadingOpen = next;
                syncSuspendedState();
            }).observe(loadingEl, {
                attributes: true,
                attributeFilter: ['class']
            });
        }
        new window.MutationObserver(function () {
            var next = root.classList.contains('jm-ime-open');
            if (next === imeOpen) { return; }
            imeOpen = next;
            syncSuspendedState();
        }).observe(root, {
            attributes: true,
            attributeFilter: ['class']
        });
        new window.MutationObserver(function () {
            var next = !!document.querySelector('.picker-overlay');
            if (next === pickerOpen) { return; }
            pickerOpen = next;
            syncSuspendedState();
        }).observe(document.body, {
            childList: true
        });
        if (tabbar) {
            new window.MutationObserver(function () {
                if (activePage) { resetChrome(activePage); }
            }).observe(tabbar, {
                attributes: true,
                attributeFilter: ['data-search']
            });
        }
    }

    Array.prototype.forEach.call(
        document.querySelectorAll('.page-scroll, #feed-stage'),
        function (el) {
            el.addEventListener('scroll', onChromeScroll, { passive: true });
        }
    );

    if (reduceQuery) {
        var onReduceChange = function () {
            if (activePage) {
                resetChrome(activePage);
                if (!prefersReducedMotion() && activePage === homePage) {
                    stateFor(activePage).restoreHomePinned = true;
                }
                updateHomeRefreshForPage(activePage);
            }
            scheduleAll();
        };
        if (reduceQuery.addEventListener) {
            reduceQuery.addEventListener('change', onReduceChange);
        } else if (reduceQuery.addListener) {
            reduceQuery.addListener(onReduceChange);
        }
    }

    window.addEventListener('resize', scheduleAll);
    window.addEventListener('load', scheduleAll);
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', scheduleAll);
    }
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(scheduleAll, function () {});
    }
    scheduleAll();
})();
