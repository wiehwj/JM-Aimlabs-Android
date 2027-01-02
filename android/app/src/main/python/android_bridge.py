# -*- coding: utf-8 -*-
"""
android_bridge —— Chaquopy 桥接层。

职责：
  1. 持有唯一的 JmService 实例（业务内核）
  2. 接收 JS 发来的 action，分发到内核，结果通过 emitter.emit(json) 回推
  3. 处理 Android 特有的路径 / 生命周期问题

与界面完全解耦：本文件只认 JSON 字符串，不关心 HTML/CSS 长什么样。

事件协议（Python → JS，统一走 window.jmOnEvent(json)）
----------------------------------------------------
    {"kind": "ready",    "version": "...", "ok": true,  "messages": [...]}
    {"kind": "log",      "level": "INFO", "message": "..."}
    {"kind": "search",   "items": [{"id","title","tags","coverUrl"},...],
                         "total": n, "pageCount": n, "page": n, "query": "..."}
    {"kind": "ranking",  "items": [{"id","title","tags","coverUrl"},...],
                         "total": n, "pageCount": n, "page": n,
                         "rankingKind": "day|week|month", "category": "0"}
    {"kind": "latest",   "items": [...], "total": n, "pageCount": n, "page": n}
    {"kind": "weekCatalog", "categories": [...], "types": [...]}
    {"kind": "week",     "items": [...], "categoryId": "...",
                         "weekType": "manga", "page": n}
    {"kind": "serialization", "items": [...], "date": "0|1..7",
                             "serType": "all|manga|hanman", "page": n}
    {"kind": "hotTags",  "tags": ["...", ...]}
    {"kind": "covers",   "covers": {"350234": ".covers/350234.jpg", ...}}
    {"kind": "detail",   "data": {...}}
    {"kind": "progress", "index": i, "total": n, "albumId": "...", "ok": true,
                         "okCount": n, "failCount": n}
    {"kind": "imgProgress", "phase": "image", "albumId": "...", "done": 12,
                         "total": 234, "photoIndex": 3, "photoCount": 10,
                         "albumIndex": 1, "albumTotal": 2}
    {"kind": "downloadStarted", "total": n}
    {"kind": "downloadPaused"}
    {"kind": "downloadResumed"}
    {"kind": "downloadCancelling"}
    {"kind": "downloadDone",    "ok": n, "fail": n, "cancelled": bool}
    {"kind": "coverDownloaded", "id": "350234", "path": "...", "name": "..."}
    {"kind": "coverDownloadError", "id": "350234", "message": "..."}
    {"kind": "library",        "items": [...]}
    {"kind": "migrationDone",  "imported": n, "updated": n,
                               "online": n, "total": n}
    {"kind": "libraryImages",  "id": "...", "seq": n, "title": "...",
                              "images": [...], "progress": {...}}
    {"kind": "onlineImages",   "seq": n, "id": "...", "title": "...",
                              "photoIndex": 0, "photoCount": 5,
                              "totalPages": 24, "display": "paged|scroll",
                              "images": [{"url","name","pageIndex"}, ...],
                              "progress": {...}, "resumed": bool}
    {"kind": "onlinePage",     "seq": n, "pageIndex": i,
                              "image": {"url","name"},
                              "loaded": n, "failed": n, "total": n}
    {"kind": "onlinePageError","seq": n, "pageIndex": i, "message": "...",
                              "loaded": n, "failed": n, "total": n}
    {"kind": "onlineDone",     "seq": n, "loaded": n, "failed": n,
                              "total": n}
    {"kind": "onlineError",    "seq": n, "message": "..."}
    {"kind": "libraryDeleted", "id": "...", "ok": true, "message": "..."}
    {"kind": "libraryDeletedMany", "deleted": [...], "failures": [...],
                                   "message": "..."}
    {"kind": "libraryChanged"}
    {"kind": "favorites",      "items": [...]}
    {"kind": "favoriteChanged","id": "...", "favorite": true, "item": {...}}
    {"kind": "history",        "items": [{"id","title","authors","tags",
                                         "coverUrl","viewedAt","progress"}, ...]}
    {"kind": "historyRemoved", "id": "...", "ok": true}
    {"kind": "historyCleared", "count": n}
    {"kind": "feed",           "items": [...], "seq": n, "done": bool,
                               "recycled": bool}
    {"kind": "feedError",      "seq": n, "message": "..."}
    {"kind": "downloadDirChanging", "path": "/...", "message": "..."}
    {"kind": "downloadDirChanged",  "path": "/...", "migrated": bool}
    {"kind": "downloadDirError",    "message": "..."}
    {"kind": "downloadDirCancelled"}
    {"kind": "downloadDirBusy",     "message": "..."}
    {"kind": "readerProgress", "key": "local:123", "progress": {...}}
    {"kind": "openFile",       "path": "相对下载目录的路径"}
    {"kind": "config",   "config": {...}}
    {"kind": "authStatus", "auth": {"loggedIn": bool, "username": "...",
                                     "userId": "...", "remember": bool,
                                     "passwordStored": bool, "secureStorage": bool}}
    {"kind": "authError", "message": "..."}
    {"kind": "cloudResult", "action": "cloudFavorites", "result": {...}}
    {"kind": "cloudError",  "action": "cloudFavorites", "message": "..."}
    {"kind": "storageReport", "downloadBytes": n, "cacheBytes": n,
     "totalBytes": n, "categories": [...], "candidates": [...]}
    {"kind": "storageCleaned", "freed": n, "deleted": [...],
     "failures": [...], "message": "..."}
    {"kind": "storageError", "message": "..."}
    {"kind": "error",    "message": "..."}

请求协议（JS → Python）
-----------------------
    {"action": "probe"}
    {"action": "getConfig"}
    {"action": "setConfig", "config": {...}}
    {"action": "authStatus"}
    {"action": "authLogin", "username": "...", "password": "...",
     "remember": true, "savePassword": true}
    {"action": "authRefresh"}
    {"action": "authLogout"}
    {"action": "cloudProfile|cloudDaily|cloudFavorites|cloudWatch|cloudTracking"}
    {"action": "cloudCheckin", "date": null}
    {"action": "cloudFavoriteAdd|cloudFavoriteRemove",
     "id": "350234", "folderId": "0"}
    {"action": "cloudFavoriteMove", "id": "350234", "folderId": "123"}
    {"action": "cloudFolderCreate", "name": "收藏夹名"}
    {"action": "cloudFolderRename", "folderId": "123", "name": "新名称"}
    {"action": "cloudFolderDelete", "folderId": "123"}
    {"action": "cloudWatchRemove", "id": "350234"}
    {"action": "cloudTrackingStatus|cloudTrackingToggle|cloudLike", "id": "350234"}
    {"action": "cloudFavoriteTags"}
    {"action": "cloudUpdateFavoriteTags", "tags": ["..."], "tagAction": "add"}
    {"action": "cloudCommentAdd", "id": "350234", "comment": "...",
     "replyTo": null, "spoiler": false}
    {"action": "cloudCommentDelete", "commentId": "...", "albumId": "350234"}
    {"action": "search",    "query": "...", "type": "site|tag|author|ai",
     "page": 1, "order": "mr|old|tf|mv|mp|md|tr", "time": "a|w|m|t",
     "category": "0", "subCategory": "chinese|CG|...", "year": 2026, "month": 12}
    {"action": "ranking",   "kind": "day|week|month", "category": "0", "page": 1}
    {"action": "latest",    "page": 1}
    {"action": "weekCatalog"}
    {"action": "week",      "categoryId": "...", "weekType": "manga", "page": 1}
    {"action": "serialization", "date": "0|1..7",
     "serType": "all|manga|hanman", "page": 1}
    {"action": "hotTags"}
    {"action": "detail",    "id": "350234"}
    {"action": "download",  "ids": ["350234", ...]}
    {"action": "downloadPhoto", "id": "350234", "photoId": "350235",
     "title": "第 1 话", "albumTitle": "..."}
    {"action": "downloadCover", "id": "350234", "title": "本子标题"}
    {"action": "pause"}
    {"action": "resume"}
    {"action": "cancel"}
    {"action": "openDir"}
    {"action": "library"}
    {"action": "libraryMigrate"}
    {"action": "libraryView",   "id": "350234", "seq": 1}
    {"action": "libraryOpen",   "id": "350234"}
    {"action": "libraryDelete", "id": "350234"}
    {"action": "libraryDeleteMany", "ids": ["350234", "350235"]}
    {"action": "oracle", "query": "描述想看的类型"}
    {"action": "favorites"}
    {"action": "favoriteToggle", "id": "350234", "title": "...",
     "authors": [...], "tags": [...]}
    {"action": "favoriteRemove", "id": "350234"}
    {"action": "readerProgressGet", "id": "350234", "scope": "local|online"}
    {"action": "readerProgressSave", "id": "350234", "scope": "local|online",
     "index": 3, "total": 20, "chapter": 0, "chapterTotal": 5,
     "mode": "paged|scroll", "scrollRatio": 0.42}
    {"action": "storageReport"}
    {"action": "storageCleanup", "ids": ["duplicate:...", "cache:..."]}
    {"action": "onlineRead", "id": "350234", "photoIndex": 0,
     "resume": true, "seq": n}
    {"action": "onlinePageRequest", "seq": n, "pageIndex": 4}
    {"action": "onlineCancel", "seq": n}
    {"action": "history", "limit": 100}
    {"action": "historyRemove", "id": "350234"}
    {"action": "historyClear"}
    {"action": "feed", "reset": true, "seq": 1}
"""

import collections
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import tempfile
import threading
import time
import traceback
import urllib.request
from urllib.parse import quote

# ----------------------------------------------------------------------
# 业务内核的导入
#
# 注意 Android(Chaquopy) 的模块布局：
#   app/build.gradle 里用的是 chaquopy.sourceSets.srcDir("../../core")，
#   它把 **core 目录本身** 当作 Python 源码根，所以 core/jm_service.py
#   在 APK 里被摊平成**顶层模块** `jm_service`，而不是 `core.jm_service`。
#
# 之前这里写死了 `from core.jm_service import ...`，在真机上直接
# ModuleNotFoundError: No module named 'core'，表现就是
# 「Python 初始化失败」。所以这里做两种布局的兼容导入。
# ----------------------------------------------------------------------
try:
    from jm_service import JmService, build_default_config, SEARCH_TYPES  # Android / APK
except ImportError:                                                      # 仓库根目录运行
    from core.jm_service import JmService, build_default_config, SEARCH_TYPES

try:
    from jm_userdata import progress_key as _progress_key            # Android / APK
except ImportError:                                                   # 仓库根目录运行
    try:
        from core.jm_userdata import progress_key as _progress_key
    except ImportError:
        def _progress_key(scope, album_id):
            return '{}:{}'.format(scope, album_id)

try:
    from jm_ai_search import describe_plan as _describe_plan          # Android / APK
except ImportError:                                                   # 仓库根目录运行
    try:
        from core.jm_ai_search import describe_plan as _describe_plan
    except ImportError:
        _describe_plan = None

try:
    import jm_recommend as _recommend                                 # Android / APK
except ImportError:                                                   # 仓库根目录运行
    try:
        import core.jm_recommend as _recommend
    except ImportError:
        _recommend = None

# --- 模块级单例 ---------------------------------------------------------
_service = None
_emitter = None
_download_dir = None
_app_files = None
_lock = threading.Lock()
_relocation_lock = threading.Lock()
_storage_lock = threading.Lock()
_relocation_active = False
_RELOCATION_MARKER_FILE = 'download_dir_relocation.json'

_state = {
    'running': False,       # 是否有下载在进行
    'cancel': False,        # 用户是否点了取消
    'paused': False,        # 用户是否暂停；恢复后继续同一任务
    'control': None,        # jmcomic DownloadControl
    'thread': None,
    'persist_on_stop': False,
    'task': None,
}
_config_path = None

# 在线阅读流：同一时间只保留一个章节的下载流。
# JS 每次请求带 seq，Python 原样回传；新请求会停掉旧流，迟到的页事件由 JS 丢弃。
_online_lock = threading.Lock()
_online_state = None        # {'seq': n, 'stop': Event, 'stream': _OnlinePhotoStream}
_online_seq_counter = 0


# ----------------------------------------------------------------------
# 输出辅助
# ----------------------------------------------------------------------
def _emit(obj):
    """把事件推回 JS。任何异常都不能影响业务线程。"""
    if _emitter is None:
        return
    try:
        _emitter.emit(json.dumps(obj, ensure_ascii=False))
    except Exception:
        pass


def _log(message, level='INFO'):
    _emit({'kind': 'log', 'level': level, 'message': message})


def _on_event(kind, payload=None):
    """JmService 的事件回调 —— 转成 JS 事件。"""
    if kind == 'info':
        _emit({'kind': 'log', 'level': 'INFO', 'message': str(payload)})
    elif kind == 'progress':
        p = payload or {}
        _emit({
            'kind': 'progress',
            'index': p.get('index'), 'total': p.get('total'),
            'albumId': p.get('album_id'), 'ok': p.get('ok'),
            'okCount': p.get('ok_count'), 'failCount': p.get('fail_count'),
        })
    elif kind == 'img_progress':
        # 图片级进度：下载过程中持续更新进度条，而不是整本结束才跳 100%
        p = payload or {}
        _emit({
            'kind': 'imgProgress',
            'phase': p.get('phase'),
            'albumId': p.get('album_id'), 'title': p.get('title'),
            'done': p.get('done'), 'total': p.get('total'),
            'photoIndex': p.get('photo_index'), 'photoCount': p.get('photo_count'),
            'photoTitle': p.get('photo_title'),
            'albumIndex': p.get('album_index'), 'albumTotal': p.get('album_total'),
        })
    elif kind == 'done':
        p = payload or {}
        _emit({
            'kind': 'downloadDone',
            'ok': p.get('ok', 0), 'fail': p.get('fail', 0),
            'cancelled': p.get('cancelled', False),
            'errors': [{'id': i, 'message': m} for i, m in p.get('errors', [])],
        })
    elif kind == 'library_changed':
        _mark_feed_dirty()
        _emit({'kind': 'libraryChanged'})


# ----------------------------------------------------------------------
# 配置持久化（应用私有目录，卸载即清）
# ----------------------------------------------------------------------
def _load_config():
    cfg = build_default_config(home=_download_dir)
    try:
        with open(_config_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        if isinstance(data, dict):
            for k, v in data.items():
                if k == 'oracle_api_key':
                    continue
                if v is not None or k == 'normalize_zh':
                    cfg[k] = v
    except Exception:
        pass
    cfg['download_dir'] = _download_dir   # Android 上目录不可随意改，强制固定
    # Android 的 Pillow 没有 WebP **编码**器，写 .webp 一定失败，兜底成 .jpg
    if (cfg.get('image_suffix') or '').lower() == '.webp':
        cfg['image_suffix'] = '.jpg'
    # v3.1 新默认：下载 / 书架 / 排行（第 4 个固定「全部」）
    if cfg.get('quick_icons') == ['download', 'ranking', 'library', 'all']:
        cfg['quick_icons'] = ['download', 'library', 'ranking', 'all']
    cfg['bottom_tabs'] = _clean_nav_value(
        cfg.get('bottom_tabs'),
        ('home', 'download', 'ranking', 'library', 'favorites',
         'oracle', 'log', 'history'),
        ('feed', 'profile'), {'settings': 'profile'})
    cfg['quick_icons'] = _clean_nav_value(
        cfg.get('quick_icons'),
        ('home', 'download', 'search', 'ranking', 'library',
         'favorites', 'history', 'feed', 'oracle', 'log', 'profile',
         'settings'),
        'all')
    return cfg


def _save_config(cfg):
    tmp = ''
    try:
        safe = dict(cfg or {})
        safe.pop('oracle_api_key', None)
        folder = os.path.dirname(os.path.abspath(_config_path))
        if folder:
            os.makedirs(folder, exist_ok=True)
        tmp = '{}.tmp.{}.{}'.format(
            _config_path, os.getpid(), threading.get_ident())
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(safe, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, _config_path)
        return True
    except Exception as e:
        _log("保存设置失败：{}".format(e), 'WARN')
        try:
            if tmp and os.path.exists(tmp):
                os.remove(tmp)
        except Exception:
            pass
        return False


def _public_config(cfg=None):
    """发给 WebView 的配置投影：永远不包含模型 API Key。"""
    data = dict(cfg if isinstance(cfg, dict) else _service.config)
    data.pop('oracle_api_key', None)
    if _service is not None:
        try:
            status = _service.oracle_agent_status()
        except Exception:
            status = {}
        data['oracle_api_key_set'] = bool(status.get('keyStored'))
        data['oracle_api_configured'] = bool(status.get('configured'))
        data['oracle_api_secure_storage'] = bool(
            status.get('secureStorage'))
        data['oracle_api_storage_backend'] = str(
            status.get('storageBackend') or 'memory')
        for key in (
                'oracle_api_key', 'api_key', 'authorization'):
            data.pop(key, None)
    else:
        data['oracle_api_key_set'] = False
        data['oracle_api_configured'] = False
    return data


_DOWNLOAD_TASK_VERSION = 1
_DOWNLOAD_TASK_FILE = 'download_task.json'


def _download_task_path():
    base = _app_files or _download_dir
    return os.path.join(base, _DOWNLOAD_TASK_FILE) if base else ''


def _clean_download_task(task):
    if not isinstance(task, dict):
        return None
    items = []
    seen = set()
    for raw in (task.get('items') or [])[:500]:
        if not isinstance(raw, dict):
            continue
        kind = str(raw.get('kind') or 'album').strip().lower()
        if kind not in ('album', 'photo'):
            continue
        album_id = str(raw.get('id') or '').strip()
        if not re.fullmatch(r'[0-9]{1,32}', album_id):
            continue
        photo_id = ''
        if kind == 'photo':
            photo_id = str(raw.get('photoId') or '').strip()
            if not re.fullmatch(r'[0-9]{1,32}', photo_id):
                continue
        key = (kind, album_id, photo_id)
        if key in seen:
            continue
        seen.add(key)
        status = str(raw.get('status') or 'pending').lower()
        items.append({
            'kind': kind,
            'id': album_id,
            'photoId': photo_id,
            'title': str(raw.get('title') or '')[:200],
            'albumTitle': str(raw.get('albumTitle') or '')[:200],
            'status': 'completed' if status == 'completed' else 'pending',
        })
    if not items:
        return None
    try:
        created_at = float(task.get('createdAt') or time.time())
    except Exception:
        created_at = time.time()
    return {
        'version': _DOWNLOAD_TASK_VERSION,
        'createdAt': created_at,
        'items': items,
    }


def _write_download_task(task):
    path = _download_task_path()
    clean = _clean_download_task(task)
    if not path or clean is None:
        return False
    tmp = path + '.tmp'
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(clean, f, ensure_ascii=False, separators=(',', ':'))
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        os.replace(tmp, path)
        return True
    except Exception as e:
        _log("保存续传任务失败：{}".format(e), 'WARN')
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except Exception:
            pass
        return False


def _load_download_task():
    path = _download_task_path()
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return _clean_download_task(json.load(f))
    except Exception as e:
        _log("读取续传任务失败：{}".format(e), 'WARN')
        return None


def _remove_download_task():
    path = _download_task_path()
    if not path:
        return
    try:
        if os.path.exists(path):
            os.remove(path)
    except Exception:
        pass


def _clean_nav_value(value, choices, fixed, aliases=None):
    result = []
    for item in value or []:
        item = str(item)
        if aliases and item in aliases:
            item = aliases[item]
        if item in choices and item not in result:
            result.append(item)
    result = result[:3]
    fixed_items = list(fixed) if isinstance(fixed, (list, tuple)) else [fixed]
    for item in fixed_items:
        if item not in result:
            result.append(item)
    return result


# ----------------------------------------------------------------------
# 生命周期
# ----------------------------------------------------------------------
def init(emitter, download_dir, app_files_dir):
    """由 MainActivity 调用一次。

    整个流程包在 try 里：**任何异常都通过 emitter 回传到 App 日志**，
    否则真机上只能看到一句「Python 初始化失败」，无从排查。
    """
    global _emitter, _download_dir, _app_files, _config_path, _service

    # 先把 emitter 装好，后面出错才有通道把原因发出去
    _emitter = emitter

    try:
        _download_dir = download_dir
        _app_files = app_files_dir
        _config_path = os.path.join(app_files_dir, 'jmcomic_gui.json')

        try:
            os.makedirs(_download_dir, exist_ok=True)
        except Exception:
            pass

        cfg = _load_config()

        # Android 上 Pillow 没编译 WebP，而禁漫图片就是 WebP。
        # 先装上「平台解码兜底」，否则下载会在解密阶段全部失败：
        #   UnidentifiedImageError: cannot identify image file
        try:
            patched = JmService.install_android_image_codec()
            _log("图像解码兜底（Android BitmapFactory）：{}".format(
                '已启用' if patched else '未启用（桌面环境不需要）'))
        except Exception as e:
            _log("安装图像解码兜底失败：{}".format(e), 'WARN')

        _service = JmService(
            config=cfg, on_log=_log, on_event=_on_event,
            library_path=os.path.join(app_files_dir, 'jmcomic_library.json'),
            userdata_path=os.path.join(app_files_dir, 'jmcomic_userdata.json'),
            session_path=os.path.join(app_files_dir, 'jmcomic_session.vault'),
            agent_secret_path=os.path.join(
                app_files_dir, 'jmcomic_agent_api.vault'),
        )

        # 上次迁移在“新配置已落盘、旧副本尚未清理”之间被系统终止时，
        # 启动阶段继续校验并清理；若启动目录仍是旧值则不会删除任何文件。
        try:
            marker = _read_relocation_marker()
            if marker and os.path.realpath(marker.get('new') or '') == \
                    os.path.realpath(_download_dir or ''):
                finalize_download_dir_relocation()
        except Exception as e:
            _log("恢复上次目录迁移清理失败：{}".format(e), 'WARN')

        # 先登记旧下载和 .online 缓存，再清理阅读缓存；否则迁移来的
        # 在线阅读目录在首次启动时就可能被当作过期缓存删除。
        try:
            if getattr(_service, 'library', None) is not None:
                _service.library.import_legacy()
        except Exception as e:
            _log("启动扫描旧数据失败：{}".format(e), 'WARN')
        _clean_reader_caches()

        ok, version, messages = _service.probe()
        _emit({
            'kind': 'ready',
            'ok': ok,
            'version': version,
            'messages': messages,
            'postman': _service.auto_postman_type(),
            'downloadDir': _download_dir,
            'config': _public_config(cfg),
        })
        for m in messages:
            _log(m, 'WARN')
        _restore_download_task()
    except Exception:
        detail = traceback.format_exc()
        _emit({
            'kind': 'fatal',
            'message': 'Python 初始化异常：\n' + detail,
        })
        raise


def shutdown():
    """Activity 销毁时调用：标记取消并尽量中断正在下载的图片。"""
    try:
        _stop_online_stream()
    except Exception:
        pass
    # Activity 正常退出时保留任务，下次初始化自动继续；用户主动点取消仍会
    # 删除任务文件，二者必须区分。
    _state['persist_on_stop'] = True
    _state['cancel'] = True
    _state['paused'] = False
    control = _state.get('control')
    if control is not None:
        try:
            # 只设 cancel 标志的话，单本下载要等整本结束才会停；
            # DownloadControl 能把正在等待的图片请求也一起中断。
            control.cancel("应用退出，下载已取消")
        except Exception:
            pass


def _same_file_content(left, right, chunk_size=1024 * 1024):
    """按大小 + SHA-256 比较两个普通文件；失败或任一异常均视为不同。"""
    try:
        left_stat = os.stat(left)
        right_stat = os.stat(right)
        if (not os.path.isfile(left) or not os.path.isfile(right) or
                left_stat.st_size != right_stat.st_size):
            return False
        left_hash = hashlib.sha256()
        right_hash = hashlib.sha256()
        with open(left, 'rb') as lf, open(right, 'rb') as rf:
            while True:
                left_chunk = lf.read(chunk_size)
                right_chunk = rf.read(chunk_size)
                if not left_chunk and not right_chunk:
                    break
                if left_chunk != right_chunk:
                    return False
                left_hash.update(left_chunk)
                right_hash.update(right_chunk)
        return left_hash.digest() == right_hash.digest()
    except Exception:
        return False


def _rollback_staged_copies(copied):
    """只删除本次新建且仍与源文件一致的副本，源目录始终保留。"""
    for source, destination in reversed(copied or []):
        try:
            if (os.path.isfile(destination) and
                    _same_file_content(source, destination)):
                os.remove(destination)
        except Exception:
            pass


def _stage_migration(source, target):
    """预检后复制到临时文件并校验，返回本次新建的 (源,目标) 列表。

    此函数不修改、不删除源目录；调用方只有在配置与书架落盘成功后才允许
    清理源文件，因此复制失败、进程中断或重试都不会丢掉唯一完好副本。
    """
    planned = []
    total_bytes = 0
    for directory, dirs, files in os.walk(source):
        dirs.sort()
        files.sort()
        for name in dirs:
            if os.path.islink(os.path.join(directory, name)):
                raise RuntimeError("迁移目录包含符号链接，已停止")
        relative_dir = os.path.relpath(directory, source)
        target_dir = target if relative_dir == '.' else os.path.join(
            target, relative_dir)
        if os.path.lexists(target_dir) and not os.path.isdir(target_dir):
            raise RuntimeError("目标目录存在同名文件，无法迁移：{}".format(
                relative_dir[:100]))
        for name in files:
            src = os.path.join(directory, name)
            if os.path.islink(src) or not os.path.isfile(src):
                raise RuntimeError("迁移目录包含不支持的链接或特殊文件")
            rel = os.path.relpath(src, source)
            dst = os.path.join(target, rel)
            if os.path.lexists(dst):
                if os.path.islink(dst) or not os.path.isfile(dst):
                    raise RuntimeError("目标目录存在同名文件夹或链接：{}".format(
                        rel[:100]))
                if not _same_file_content(src, dst):
                    raise RuntimeError(
                        "目标目录已有内容不同的同名文件：{}".format(rel[:100]))
                continue
            size = os.path.getsize(src)
            planned.append((src, dst, rel, size))
            total_bytes += size

    os.makedirs(target, exist_ok=True)
    if planned:
        free = shutil.disk_usage(target).free
        margin = 32 * 1024 * 1024
        if free < total_bytes + margin:
            raise RuntimeError(
                "目标空间不足：需要约 {:.1f} MB，可用 {:.1f} MB".format(
                    (total_bytes + margin) / 1048576.0,
                    free / 1048576.0))

    copied = []
    for index, (src, dst, rel, _size) in enumerate(planned, 1):
        parent = os.path.dirname(dst)
        os.makedirs(parent, exist_ok=True)
        tmp = os.path.join(
            parent, '.jm-migrating-{}-{}-{}.tmp'.format(
                os.getpid(), threading.get_ident(), index))
        try:
            if os.path.lexists(tmp):
                os.remove(tmp)
            shutil.copy2(src, tmp)
            with open(tmp, 'rb+') as probe:
                os.fsync(probe.fileno())
            if not _same_file_content(src, tmp):
                raise RuntimeError("迁移副本校验失败：{}".format(rel[:100]))
            if os.path.lexists(dst):
                if (not os.path.islink(dst) and os.path.isfile(dst) and
                        _same_file_content(src, dst)):
                    os.remove(tmp)
                    continue
                raise RuntimeError("迁移期间目标出现同名文件：{}".format(
                    rel[:100]))
            os.replace(tmp, dst)
            copied.append((src, dst))
        except Exception:
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except Exception:
                pass
            _rollback_staged_copies(copied)
            raise
    return copied


def _relocation_marker_path():
    if not _app_files:
        return ''
    return os.path.join(_app_files, _RELOCATION_MARKER_FILE)


def _write_relocation_marker(old_dir, new_dir):
    path = _relocation_marker_path()
    if not path:
        return False
    tmp = '{}.tmp.{}.{}'.format(path, os.getpid(), threading.get_ident())
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump({'old': old_dir, 'new': new_dir}, f,
                      ensure_ascii=False, separators=(',', ':'))
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        return True
    except Exception as e:
        _log("写入目录迁移标记失败：{}".format(e), 'WARN')
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except Exception:
            pass
        return False


def _read_relocation_marker():
    path = _relocation_marker_path()
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        if (isinstance(data, dict) and os.path.isabs(str(data.get('old') or ''))
                and os.path.isabs(str(data.get('new') or ''))):
            return data
    except Exception:
        pass
    return None


def _remove_relocation_marker():
    path = _relocation_marker_path()
    if path:
        try:
            if os.path.exists(path):
                os.remove(path)
        except Exception:
            pass


def _cleanup_migrated_source(old_dir, new_dir):
    """在源文件均与已验证目标一致时删除旧副本；有差异则保留。"""
    old_real = os.path.realpath(os.path.abspath(old_dir))
    new_real = os.path.realpath(os.path.abspath(new_dir))
    if (not old_real or not new_real or old_real == new_real or
            new_real.startswith(old_real + os.sep) or
            old_real.startswith(new_real + os.sep)):
        return False
    # 清理完文件后、删除迁移标记前进程退出时，旧目录已经不存在。
    # 此时应视为清理完成，否则残留标记会永久阻塞后续迁移。
    if not os.path.exists(old_real):
        return True
    if not os.path.isdir(old_real):
        return False
    leftovers = []
    for directory, dirs, files in os.walk(old_real):
        dirs.sort()
        files.sort()
        for name in files:
            src = os.path.join(directory, name)
            rel = os.path.relpath(src, old_real)
            dst = os.path.join(new_real, rel)
            if (not os.path.islink(src) and os.path.isfile(src) and
                    os.path.isfile(dst) and _same_file_content(src, dst)):
                try:
                    os.remove(src)
                    continue
                except Exception:
                    pass
            leftovers.append(rel)
    for directory, _dirs, _files in os.walk(old_real, topdown=False):
        try:
            os.rmdir(directory)
        except OSError:
            pass
    if leftovers:
        _log("目录迁移完成，但有 {} 个旧文件未清理（内容已变化或删除失败）".format(
            len(leftovers)), 'WARN')
        return False
    return True


def finalize_download_dir_relocation():
    """由 Kotlin 在持久化新目录后调用，安全清理迁移源目录。"""
    global _relocation_active
    if not _relocation_lock.acquire(blocking=False):
        return False
    _relocation_active = True
    try:
        marker = _read_relocation_marker()
        if not marker:
            return False
        old_dir = os.path.realpath(os.path.abspath(marker['old']))
        new_dir = os.path.realpath(os.path.abspath(marker['new']))
        current = os.path.realpath(os.path.abspath(_download_dir)) \
            if _download_dir else ''
        if current != new_dir:
            return False
        cleaned = _cleanup_migrated_source(old_dir, new_dir)
        if cleaned:
            _remove_relocation_marker()
            _log("旧下载目录副本已校验并清理", 'INFO')
        return cleaned
    finally:
        _relocation_active = False
        _relocation_lock.release()


def relocate_download_dir(path, migrate=True):
    """切换 Android 下载目录，供 Kotlin 目录选择器调用。

    可在同一后台调用中移动既有下载、封面和在线缓存；成功后同步 Python
    全局目录、JmService、书架 JSON 与持久化设置。
    """
    global _download_dir, _relocation_active
    if not _relocation_lock.acquire(blocking=False):
        raise RuntimeError("已有下载目录迁移正在进行，请稍候")
    _relocation_active = True
    copied = []
    config_state = [None]
    try:
        return _relocate_download_dir_locked(
            path, migrate, copied, config_state)
    finally:
        _relocation_active = False
        _relocation_lock.release()


def _relocate_download_dir_locked(path, migrate, copied, config_state):
    global _download_dir
    raw = str(path or '').strip()
    if not raw:
        raise ValueError("下载目录不能为空")
    if not os.path.isabs(raw):
        raise ValueError("下载目录必须使用本机绝对路径")
    new_dir = os.path.realpath(os.path.abspath(raw))
    with _lock:
        if _state.get('running'):
            raise RuntimeError("下载进行中，请完成或取消后再更改下载目录")
        with _online_lock:
            if _online_state is not None:
                raise RuntimeError("在线阅读进行中，请关闭阅读器后再更改下载目录")

    old_dir = os.path.realpath(os.path.abspath(_download_dir)) \
        if _download_dir else ''
    pending = _read_relocation_marker()
    if pending and old_dir:
        pending_new = os.path.realpath(os.path.abspath(pending['new']))
        if pending_new == old_dir:
            if _cleanup_migrated_source(pending['old'], pending_new):
                _remove_relocation_marker()
            else:
                raise RuntimeError(
                    "上次迁移的旧副本仍有差异文件，请先处理后再切换目录")
        else:
            # 配置尚未真正切到新目录时，旧目录就是唯一有效副本，不能清理。
            _remove_relocation_marker()
    if old_dir and new_dir != old_dir:
        if (new_dir.startswith(old_dir + os.sep) or
                old_dir.startswith(new_dir + os.sep)):
            raise ValueError("新旧下载目录不能互相包含，请选择独立文件夹")

    os.makedirs(new_dir, exist_ok=True)
    probe = os.path.join(new_dir, '.jm_write_test_{}'.format(os.getpid()))
    try:
        with open(probe, 'wb') as f:
            f.write(b'ok')
    finally:
        try:
            if os.path.exists(probe):
                os.remove(probe)
        except Exception:
            pass

    if new_dir == old_dir:
        _emit({'kind': 'downloadDirChanged', 'path': new_dir,
               'migrated': False})
        return

    _emit({
        'kind': 'downloadDirChanging',
        'path': new_dir,
        'message': '正在迁移已有下载…' if migrate else '正在切换下载目录…',
    })
    svc = _service
    marker_written = False
    try:
        if migrate and old_dir and os.path.isdir(old_dir):
            copied[:] = _stage_migration(old_dir, new_dir)
        if migrate and old_dir:
            marker_written = _write_relocation_marker(old_dir, new_dir)
            if not marker_written:
                raise RuntimeError("无法保存迁移恢复标记，已保留源目录")

        if svc is not None:
            config_state[0] = svc.config.get('download_dir')
            svc.config['download_dir'] = new_dir
            lib = getattr(svc, 'library', None)
            if lib is not None:
                lib.set_download_root(
                    new_dir, rewrite_from=old_dir if migrate else None)
        if _config_path:
            saved = _save_config(svc.config if svc is not None else {
                'download_dir': new_dir,
            })
            if not saved:
                raise RuntimeError("保存下载目录配置失败")
    except Exception:
        if svc is not None:
            svc.config['download_dir'] = (
                config_state[0] or old_dir or _download_dir)
            lib = getattr(svc, 'library', None)
            if lib is not None:
                try:
                    lib.set_download_root(
                        old_dir or _download_dir,
                        rewrite_from=new_dir if migrate else None)
                except Exception:
                    pass
        _rollback_staged_copies(copied)
        if marker_written:
            _remove_relocation_marker()
        raise

    _download_dir = new_dir
    _emit({
        'kind': 'downloadDirChanged',
        'path': new_dir,
        'migrated': bool(migrate and old_dir),
    })
    _emit({'kind': 'config', 'config': _public_config()})
    _emit({'kind': 'libraryChanged'})
    _log("下载目录已切换：{}".format(new_dir), 'SUCCESS')
    return new_dir


# ----------------------------------------------------------------------
# 请求分发
# ----------------------------------------------------------------------
_CLOUD_ACTIONS = frozenset((
    'cloudProfile', 'cloudDaily', 'cloudCheckin',
    'cloudFavorites', 'cloudFavoriteAdd', 'cloudFavoriteRemove',
    'cloudFavoriteMove', 'cloudFolderCreate', 'cloudFolderRename',
    'cloudFolderDelete', 'cloudWatch', 'cloudWatchRemove',
    'cloudTracking', 'cloudTrackingStatus', 'cloudTrackingToggle',
    'cloudLike', 'cloudFavoriteTags', 'cloudUpdateFavoriteTags',
    'cloudCommentAdd', 'cloudCommentDelete',
))


def handle(payload):
    """JS 请求入口。可以是 JSON 字符串或 dict。"""
    try:
        req = json.loads(payload) if isinstance(payload, (str, bytes)) else dict(payload)
    except Exception as e:
        _emit({'kind': 'error', 'message': '请求解析失败：{}'.format(e)})
        return

    action = req.get('action')
    if _relocation_active and action not in ('getConfig', 'authStatus'):
        _emit({'kind': 'error', 'message': '正在迁移下载目录，请稍候再试'})
        return
    try:
        if action == 'probe':
            _do_probe()
        elif action == 'getConfig':
            _emit({'kind': 'config', 'config': _public_config()})
        elif action == 'setConfig':
            _do_set_config(req.get('config') or {})
        elif action == 'oracleModelDetect':
            _do_oracle_model_detect(req)
        elif action == 'oracleApiKeyClear':
            _do_oracle_api_key_clear()
        elif action == 'authStatus':
            _do_auth_status()
        elif action == 'authLogin':
            _do_auth_login(req)
        elif action == 'authRefresh':
            _do_auth_refresh()
        elif action == 'authLogout':
            _do_auth_logout()
        elif action == 'search':
            _do_search(req)
        elif action == 'cancelSearch':
            _do_cancel_search(req)
        elif action == 'ranking':
            _do_ranking(req)
        elif action == 'latest':
            _do_latest(req)
        elif action == 'weekCatalog':
            _do_week_catalog(req)
        elif action == 'week':
            _do_week(req)
        elif action == 'serialization':
            _do_serialization(req)
        elif action == 'hotTags':
            _do_hot_tags(req)
        elif action == 'detail':
            _do_detail(req)
        elif action == 'comments':
            _do_comments(req)
        elif action == 'interestTags':
            _do_interest_tags(req)
        elif action == 'interest':
            _do_interest(req)
        elif action == 'interestPreferences':
            _do_interest_preferences()
        elif action == 'interestAvoidRemove':
            _do_interest_avoid_remove(req)
        elif action == 'interestAvoidClear':
            _do_interest_avoid_clear()
        elif action == 'discover':
            _do_discover(req)
        elif action == 'saveSearch':
            _do_save_search(req)
        elif action == 'clearSearchHistory':
            _do_clear_search_history()
        elif action == 'download':
            _do_download(req)
        elif action == 'downloadPhoto':
            _do_download_photo(req)
        elif action == 'downloadCover':
            _do_download_cover(req)
        elif action == 'cancel':
            _do_cancel()
        elif action == 'pause':
            _do_pause()
        elif action == 'resume':
            _do_resume()
        elif action == 'openDir':
            _emit({'kind': 'log', 'level': 'INFO',
                   'message': '下载目录：{}'.format(_download_dir)})
        elif action == 'library':
            _do_library()
        elif action == 'libraryMigrate':
            _do_library_migrate()
        elif action == 'libraryView':
            _do_library_view(req)
        elif action == 'onlineRead':
            _do_online_read(req)
        elif action == 'onlinePageRequest':
            _do_online_page_request(req)
        elif action == 'onlineCancel':
            _do_online_cancel(req)
        elif action == 'home':
            _do_home(req)
        elif action == 'libraryOpen':
            _do_library_open(req)
        elif action == 'libraryDelete':
            _do_library_delete(req)
        elif action == 'libraryDeleteMany':
            _do_library_delete_many(req)
        elif action == 'oracle':
            _do_oracle(req)
        elif action == 'favorites':
            _do_favorites(req)
        elif action == 'favoriteToggle':
            _do_favorite_toggle(req)
        elif action == 'favoriteRemove':
            _do_favorite_remove(req)
        elif action == 'readerProgressGet':
            _do_reader_progress_get(req)
        elif action == 'readerProgressSave':
            _do_reader_progress_save(req)
        elif action == 'cacheInfo':
            _do_cache_info(req)
        elif action == 'clearCache':
            _do_clear_cache(req)
        elif action == 'storageReport':
            _do_storage_report(req)
        elif action == 'storageCleanup':
            _do_storage_cleanup(req)
        elif action == 'history':
            _do_history(req)
        elif action == 'historyRemove':
            _do_history_remove(req)
        elif action == 'historyClear':
            _do_history_clear(req)
        elif action == 'feed':
            _do_feed(req)
        elif action in _CLOUD_ACTIONS:
            _do_cloud(action, req)
        else:
            _emit({'kind': 'error', 'message': '未知操作：{}'.format(action)})
    except Exception as e:
        _emit({'kind': 'error', 'message': _friendly(e)})


def _friendly(exc):
    """Return a short UI-safe message without URLs, paths, or exception dumps."""
    msg = str(exc) or ''
    low = msg.lower()
    if 'jmcomic' in low and ('未安装' in msg or '缺少' in msg or 'jmoption' in low):
        return "jmcomic 依赖不可用（Android 版请重新安装 APK）"
    if (exc.__class__.__name__ == 'AuthExpiredException' or
            '登录状态已失效' in msg or '未登录或登录' in msg):
        return '登录会话已过期，请刷新会话或重新登录'
    if isinstance(exc, (TimeoutError,)):
        return '请求超时，请检查网络后重试'
    if any(word in low for word in (
            'timeout', 'timed out', 'read time out')):
        return '请求超时，请检查网络后重试'
    if any(word in low for word in (
            'certificate verify failed', 'certificate',
            'tls', 'ssl: wrong_version')):
        return '网络安全校验失败，请稍后重试'
    if any(word in low for word in (
            '502', '503', '504', 'bad gateway',
            'service unavailable', 'gateway timeout')):
        return '服务暂不可用，请稍后重试'
    if isinstance(exc, PermissionError) or any(word in low for word in (
            'permission denied', 'access is denied', 'operation not permitted')):
        return '没有权限访问请求的内容'
    if isinstance(exc, FileNotFoundError) or 'no such file' in low:
        return '相关文件不存在或已被移除'
    if any(word in low for word in (
            'connection refused', 'connection reset', 'connection aborted',
            'failed to establish a new connection', 'name resolution',
            'network is unreachable', 'proxyerror', 'bad status line')):
        return '网络连接失败，请检查网络后重试'
    if any(word in low for word in (
            'jsondecodeerror', 'expecting value', 'unexpected end of json',
            'not valid json', 'unmarshal')):
        return '返回数据格式异常，请稍后重试'
    if isinstance(exc, ValueError) and msg in (
            '缺少本子 ID', '无效的本子 ID', '缓存路径无效',
            '缓存目录位置不安全', '缓存路径越过了安全目录'):
        return msg
    # Preserve short, purpose-written Chinese validation messages while
    # rejecting raw transport, path, JSON, and traceback text.
    if (0 < len(msg) <= 160 and
            '\n' not in msg and '\r' not in msg and
            re.search(r'[\u4e00-\u9fff]', msg) and
            not any(token in low for token in (
                'http:', 'https:', 'www.', 'traceback', 'exception',
                'errno', 'retry', 'timeout', 'ssl', '.py', '.java',
                '://')) and
            not any(char in msg for char in ('/', '\\', '?', '#', '@', '='))):
        return msg
    return '操作失败，请稍后重试'


def _require_service():
    if _service is None:
        raise RuntimeError("jmcomic 尚未初始化")
    return _service


def _require_userdata():
    svc = _require_service()
    data = getattr(svc, 'userdata', None)
    if data is None:
        raise RuntimeError("收藏 / 阅读进度存储不可用（jm_userdata 未加载）")
    return data


def _get_progress(scope, album_id):
    """读取进度；失败时返回 None（进度问题不应影响阅读/收藏）。"""
    try:
        return _require_userdata().get_progress(
            _progress_key(scope, album_id))
    except Exception:
        return None


def _progress_updated_at(progress):
    try:
        return float((progress or {}).get('updated_at') or 0)
    except Exception:
        return 0.0


def _pick_progress(album_id, preferred_scope='local'):
    """返回 local / online 两个作用域里最近写入的阅读进度。

    早期版本把进度按「在线阅读 / 本地阅读」分成两个键，导致在线看完再打开
    下载好的本子会从第 1 页开始。进度本质属于本子而不是打开方式，所以按
    updated_at 取最新的一份，preferred_scope 只用于时间相同时的排序。
    """
    scopes = ('local', 'online')
    if preferred_scope not in scopes:
        preferred_scope = 'local'
    found = []
    for scope in scopes:
        progress = _get_progress(scope, album_id)
        if progress:
            found.append((scope, progress))
    if not found:
        return None, None
    if len(found) == 1:
        return found[0]
    found.sort(
        key=lambda item: (
            _progress_updated_at(item[1]),
            item[0] == preferred_scope,
        ),
        reverse=True,
    )
    return found[0]


def _pick_progress_from_map(album_id, progress_map, preferred_scope='local'):
    """同 _pick_progress，但复用一次读出的 progress_map。"""
    scopes = ('local', 'online')
    if preferred_scope not in scopes:
        preferred_scope = 'local'
    found = []
    for scope in scopes:
        progress = (progress_map or {}).get(_progress_key(scope, album_id))
        if isinstance(progress, dict):
            found.append((scope, progress))
    if not found:
        return None, None
    if len(found) == 1:
        return found[0]
    found.sort(
        key=lambda item: (
            _progress_updated_at(item[1]),
            item[0] == preferred_scope,
        ),
        reverse=True,
    )
    return found[0]


def _chapter_image_counts(album_id):
    """书架条目里每个章节叶子目录的图片数量（用于把章节页映射到整本页）。

    旧数据既可能是 ``image_dirs=[章1, 章2]``，也可能是
    ``image_dirs=[本子根目录]``，根目录下再嵌套 ``章1/图``、``章2/图``。
    这里递归找到真正直接含图片的叶子目录，避免嵌套目录被统计成 0。
    """
    try:
        entry = _require_library().get(album_id)
    except Exception:
        entry = None
    counts = []
    seen = set()

    def visit(path):
        try:
            real = os.path.normcase(os.path.realpath(path))
        except Exception:
            real = path
        if real in seen:
            return
        seen.add(real)
        try:
            names = sorted(os.listdir(path))
        except Exception:
            return
        direct = 0
        subdirs = []
        for name in names:
            full = os.path.join(path, name)
            try:
                if os.path.isfile(full):
                    if name.lower().endswith(_IMAGE_EXTS):
                        direct += 1
                elif os.path.isdir(full):
                    subdirs.append(full)
            except OSError:
                continue
        if direct:
            counts.append(direct)
            return
        for child in subdirs:
            visit(child)

    for directory in (entry or {}).get('image_dirs') or []:
        visit(directory)
    return counts


def _online_to_local_progress(album_id, progress):
    """把「第 N 章第 M 页」换算成本地整本阅读的扁平页码。"""
    if not progress:
        return None
    item = dict(progress)
    try:
        chapter = max(0, int(item.get('chapter') or 0))
    except Exception:
        chapter = 0
    try:
        index = max(0, int(item.get('index') or 0))
    except Exception:
        index = 0
    if chapter > 0:
        counts = _chapter_image_counts(album_id)
        if counts and chapter < len(counts):
            index += sum(counts[:chapter])
    item['index'] = index
    item['chapter'] = 0
    item['chapter_total'] = 0
    return item


def _local_to_online_progress(progress, chapter_total=0):
    """本地整本进度 → 在线章节进度（在线从第 1 章开始恢复）。"""
    if not progress:
        return None
    item = dict(progress)
    item['chapter'] = 0
    item['chapter_total'] = int(chapter_total or 0)
    try:
        index = max(0, int(item.get('index') or 0))
    except Exception:
        index = 0
    if chapter_total and index >= chapter_total:
        index = chapter_total - 1
    item['index'] = index
    return item


def _progress_for_display(album_id, scope, display, total):
    """读取当前本子的最新进度，并转换成指定阅读模式可直接使用的形式。"""
    source_scope, progress = _pick_progress(album_id, scope)
    if not progress:
        return None
    if source_scope == 'online' and scope == 'local':
        progress = _online_to_local_progress(album_id, progress)
    elif source_scope == 'local' and scope == 'online':
        progress = _local_to_online_progress(progress, total)
    item = dict(progress or {})
    item['source_scope'] = source_scope
    item['mode'] = display
    requested_total = max(0, int(total or 0))
    try:
        item_total = max(0, int(item.get('total') or 0))
    except Exception:
        item_total = 0
    effective_total = requested_total or item_total
    try:
        index = max(0, int(item.get('index') or 0))
    except Exception:
        index = 0
    # 只有调用方知道真实页数时才截断；PDF 等未知页数的场景保留换算后的
    # 整本页码，避免把章节页码当成整本页码截掉。
    if requested_total and index >= requested_total:
        index = requested_total - 1
    item['index'] = index
    if effective_total:
        item['total'] = effective_total
    if display == 'scroll':
        # 当页数已知时由 index 反推比例：在线章节比例/旧保存比例都可能
        # 对应另一套页数，直接复用会落到错误位置。
        ratio = None
        if requested_total > 1:
            ratio = index / float(requested_total - 1)
        if ratio is None:
            try:
                ratio = float(item.get('scrollRatio'))
            except (TypeError, ValueError):
                ratio = None
        if ratio is not None:
            item['scrollRatio'] = max(0.0, min(1.0, ratio))
    else:
        item['scrollRatio'] = None
    return item


def _do_probe():
    svc = _require_service()
    ok, version, messages = svc.probe()
    _emit({'kind': 'ready', 'ok': ok, 'version': version,
           'messages': messages, 'postman': svc.auto_postman_type(),
           'downloadDir': _download_dir, 'config': _public_config()})


def _do_auth_status():
    svc = _require_service()
    _emit({'kind': 'authStatus', 'auth': svc.auth_status()})


def _do_auth_login(req):
    svc = _require_service()
    remember = bool(req.get('remember', True))
    save_password = bool(req.get('savePassword', remember))
    try:
        status = svc.login(
            req.get('username') or '',
            req.get('password') or '',
            remember=remember,
            save_password=save_password,
        )
        _mark_feed_dirty(cloud=True)
        _emit({'kind': 'authStatus', 'auth': status})
    except Exception as e:
        _emit({'kind': 'authError', 'message': _friendly(e)})


def _do_auth_refresh():
    svc = _require_service()
    try:
        status = svc.refresh_login()
        _mark_feed_dirty(cloud=True)
        _emit({'kind': 'authStatus', 'auth': status})
    except Exception as e:
        _emit({'kind': 'authError', 'message': _friendly(e)})


def _do_auth_logout():
    svc = _require_service()
    try:
        status = svc.logout()
        _mark_feed_dirty(cloud=True)
        _emit({'kind': 'authStatus', 'auth': status})
    except Exception as e:
        _emit({'kind': 'authError', 'message': _friendly(e)})


def _cloud_attach_result_covers(result):
    """云列表复用 Android 本地封面缓存，缺少时后台补抓。"""
    if not isinstance(result, dict):
        return
    items = result.get('items')
    if not isinstance(items, list):
        return
    missing = []
    for item in items:
        if not isinstance(item, dict):
            continue
        aid = str(item.get('id') or '').strip()
        if not aid:
            continue
        rel = _cover_rel(aid)
        if rel:
            item['coverUrl'] = rel
        elif not item.get('coverUrl'):
            missing.append(item)
    if missing:
        threading.Thread(
            target=_emit_covers, args=(missing,), daemon=True
        ).start()


def _do_cloud(action, req):
    svc = _require_service()
    try:
        if action == 'cloudProfile':
            result = svc.cloud_profile()
        elif action == 'cloudDaily':
            result = svc.cloud_daily()
        elif action == 'cloudCheckin':
            result = svc.cloud_checkin(req.get('date'))
        elif action == 'cloudFavorites':
            result = svc.cloud_favorites(
                req.get('page') or 1,
                req.get('folderId') or '0',
                req.get('orderBy') or 'mr',
            )
            _cloud_attach_result_covers(result)
        elif action == 'cloudFavoriteAdd':
            result = svc.cloud_favorite_add(
                req.get('id'), req.get('folderId') or '0'
            )
        elif action == 'cloudFavoriteRemove':
            result = svc.cloud_favorite_remove(
                req.get('id'), req.get('folderId') or '0'
            )
        elif action == 'cloudFavoriteMove':
            result = svc.cloud_favorite_move(
                req.get('id'), req.get('folderId')
            )
        elif action == 'cloudFolderCreate':
            result = svc.cloud_folder_create(req.get('name'))
        elif action == 'cloudFolderRename':
            result = svc.cloud_folder_rename(
                req.get('folderId'), req.get('name')
            )
        elif action == 'cloudFolderDelete':
            result = svc.cloud_folder_delete(req.get('folderId'))
        elif action == 'cloudWatch':
            result = svc.cloud_watch_history(req.get('page') or 1)
            _cloud_attach_result_covers(result)
        elif action == 'cloudWatchRemove':
            result = svc.cloud_watch_remove(req.get('id'))
        elif action == 'cloudTracking':
            result = svc.cloud_tracking(req.get('page') or 1)
            _cloud_attach_result_covers(result)
        elif action == 'cloudTrackingStatus':
            result = svc.cloud_tracking_status(req.get('id'))
        elif action == 'cloudTrackingToggle':
            result = svc.cloud_tracking_toggle(req.get('id'))
        elif action == 'cloudLike':
            result = svc.cloud_like(req.get('id'))
        elif action == 'cloudFavoriteTags':
            result = svc.cloud_favorite_tags()
        elif action == 'cloudUpdateFavoriteTags':
            result = svc.cloud_update_favorite_tags(
                req.get('tags'), req.get('tagAction') or 'add'
            )
        elif action == 'cloudCommentAdd':
            result = svc.cloud_comment_add(
                req.get('id'), req.get('comment'),
                reply_to=req.get('replyTo'),
                spoiler=bool(req.get('spoiler')),
            )
        elif action == 'cloudCommentDelete':
            result = svc.cloud_comment_delete(
                req.get('commentId'), req.get('albumId')
            )
        else:
            raise RuntimeError("未知云端操作：{}".format(action))
        if action in (
                'cloudFavoriteAdd', 'cloudFavoriteRemove',
                'cloudFavoriteMove', 'cloudFolderDelete',
                'cloudWatchRemove', 'cloudTrackingToggle'):
            _mark_feed_dirty(cloud=True)
        _emit({'kind': 'cloudResult', 'action': action, 'result': result})
    except Exception as e:
        # 不记录响应正文或账号字段，只记录 action 与异常类型，便于定位
        # 云端 API 字段变化导致的 KeyError / TypeError。
        _log("云端操作 {} 失败（{}）".format(
            action, e.__class__.__name__), 'ERROR')
        _emit({
            'kind': 'cloudError',
            'action': action,
            'message': _friendly(e),
        })


def _do_set_config(new_cfg):
    svc = _require_service()
    previous_config = dict(svc.config)
    allowed = ('export_mode', 'image_suffix', 'save_cover_file',
               'metadata_comicinfo', 'metadata_calibre', 'client_impl',
               'photo_thread', 'image_thread', 'retry_times', 'normalize_zh',
               'delete_images_after_export',
               'bottom_tabs', 'quick_icons', 'reader_mode',
               'long_scroll', 'split_long', 'reader_layout', 'reader_rtl',
               'reader_brightness', 'reader_orientation',
               'reader_volume_keys', 'detail_cover_long_press',
               'oracle_api_base', 'oracle_api_model')
    for k in allowed:
        if k in new_cfg and new_cfg[k] is not None or (k == 'normalize_zh' and k in new_cfg):
            if k in ('delete_images_after_export',
                     'detail_cover_long_press', 'reader_rtl',
                     'reader_volume_keys'):
                svc.config[k] = bool(new_cfg[k])
            else:
                svc.config[k] = new_cfg[k]

    if 'bottom_tabs' in new_cfg:
        svc.config['bottom_tabs'] = _clean_nav_value(
            new_cfg.get('bottom_tabs'),
            ('home', 'download', 'ranking', 'library', 'favorites',
             'oracle', 'log', 'history'), ('feed', 'profile'),
            {'settings': 'profile'})
    if 'quick_icons' in new_cfg:
        svc.config['quick_icons'] = _clean_nav_value(
            new_cfg.get('quick_icons'),
            ('home', 'download', 'search', 'ranking', 'library',
             'favorites', 'oracle', 'log', 'profile', 'settings', 'feed',
             'history'), 'all')
    if 'reader_mode' in new_cfg:
        rm = str(new_cfg.get('reader_mode') or 'both')
        svc.config['reader_mode'] = rm if rm in ('both', 'swipe', 'tap') else 'both'
    if 'long_scroll' in new_cfg:
        svc.config['long_scroll'] = bool(new_cfg.get('long_scroll'))
    if 'split_long' in new_cfg:
        svc.config['split_long'] = bool(new_cfg.get('split_long'))
    if 'reader_layout' in new_cfg:
        layout = str(new_cfg.get('reader_layout') or 'single').lower()
        svc.config['reader_layout'] = layout if layout in ('single', 'dual') else 'single'
    if 'reader_rtl' in new_cfg:
        svc.config['reader_rtl'] = bool(new_cfg.get('reader_rtl'))
    if 'reader_volume_keys' in new_cfg:
        svc.config['reader_volume_keys'] = bool(
            new_cfg.get('reader_volume_keys'))
    if 'reader_brightness' in new_cfg:
        try:
            brightness = float(new_cfg.get('reader_brightness'))
        except Exception:
            brightness = -1.0
        svc.config['reader_brightness'] = (
            -1.0 if brightness < 0 else max(0.05, min(1.0, brightness)))
    if 'reader_orientation' in new_cfg:
        orientation = str(
            new_cfg.get('reader_orientation') or 'auto').lower()
        if orientation not in ('auto', 'portrait', 'landscape'):
            orientation = 'auto'
        svc.config['reader_orientation'] = orientation
    if 'oracle_api_base' in new_cfg:
        svc.config['oracle_api_base'] = str(
            new_cfg.get('oracle_api_base') or '').strip()[:500]
    if 'oracle_api_model' in new_cfg:
        svc.config['oracle_api_model'] = str(
            new_cfg.get('oracle_api_model') or '').strip()[:200]
    if 'oracle_api_key' in new_cfg:
        key = str(new_cfg.get('oracle_api_key') or '').strip()
        if key:
            svc.set_oracle_api_key(key)

    svc.config['download_dir'] = _download_dir
    # 同上：Android 的 Pillow 没有 WebP 编码器
    if (svc.config.get('image_suffix') or '').lower() == '.webp':
        svc.config['image_suffix'] = '.jpg'
        _log("图片格式 .webp 在 Android 上不可用（Pillow 无 WebP 编码器），已改为 .jpg", 'WARN')
    if not _save_config(svc.config):
        svc.config.clear()
        svc.config.update(previous_config)
        message = '设置保存失败，请检查存储空间或应用目录权限'
        _emit({'kind': 'error', 'message': message})
        _log(message, 'ERROR')
        return
    _emit({'kind': 'config', 'config': _public_config()})
    _log("设置已保存", 'SUCCESS')


def _do_oracle_api_key_clear():
    svc = _require_service()
    svc.clear_oracle_api_key()
    _emit({'kind': 'config', 'config': _public_config()})
    _log("本子之神 Agent API Key 已清除", 'SUCCESS')


def _do_oracle_model_detect(req):
    svc = _require_service()
    api_base = str(req.get('apiBase') or '').strip()
    api_key = str(req.get('apiKey') or '').strip()
    try:
        result = svc.detect_oracle_models(api_base, api_key)
        _emit({
            'kind': 'oracleModels',
            'models': result.get('models') or [],
            'recommended': result.get('recommended') or '',
            'count': int(result.get('count') or 0),
        })
        _log("本子之神 Agent 已识别 {} 个模型".format(
            result.get('count') or 0), 'SUCCESS')
    except Exception as e:
        _emit({'kind': 'oracleModelDetectError', 'message': _friendly(e)})


_search_lock = threading.Lock()
_search_state = None        # {'seq': n, 'stop': Event}


def _do_cancel_search(req):
    global _search_state
    try:
        seq = int(req.get('seq') or 0)
    except Exception:
        seq = 0
    with _search_lock:
        state = _search_state
        if state is None:
            return
        if seq and int(state.get('seq') or 0) != seq:
            return
        try:
            state['stop'].set()
        except Exception:
            pass
        _search_state = None


def _do_search(req):
    global _search_state
    try:
        seq = int(req.get('seq') or 0)
    except Exception:
        seq = 0
    stop = threading.Event()
    with _search_lock:
        old = _search_state
        if old is not None:
            try:
                old['stop'].set()
            except Exception:
                pass
        _search_state = {'seq': seq, 'stop': stop}

    def canceled():
        if stop.is_set():
            return True
        with _search_lock:
            cur = _search_state
        if cur is None:
            return True
        try:
            return int(cur.get('seq') or 0) != seq
        except Exception:
            return True

    try:
        svc = _require_service()
        query = (req.get('query') or '').strip()
        stype = (req.get('type') or 'site').strip().lower()
        if stype not in ('site', 'tag', 'author', 'ai'):
            stype = 'site'
        page = max(1, int(req.get('page') or 1))
        order_by, time_key, category = svc.normalize_search_filters(
            req.get('order'), req.get('time'), req.get('category'))
        sub_category = svc.normalize_sub_category(
            category, req.get('subCategory') or req.get('sub_category'))
        year, month = svc.normalize_search_date(
            req.get('year'), req.get('month'))
        ai_plan = None

        if stype == 'ai':
            if not query:
                _emit({'kind': 'searchError', 'seq': seq,
                       'message': '请输入想看的类型描述'})
                return
            items, total, page_count, ai_plan = svc.ai_search_entries(query, page)
            # 给前端一行可读的联想说明；同时保留结构化 queries 便于调试
            desc = _describe_plan(ai_plan) if _describe_plan else ''
            if desc:
                ai_plan['description'] = desc
            if ai_plan.get('errors'):
                _log("AI 搜索部分查询失败：{}".format(
                    '；'.join(ai_plan['errors'][:2])), 'WARN')
            _log("AI 搜索：{} → 合并 {} 条结果".format(
                desc or query, len(items)), 'INFO')
        else:
            # search_entries 返回 {'id','title','tags'}；封面走本地缓存后由 JS 填充。
            items, total, page_count = svc.search_entries(
                query, stype, page,
                order_by=order_by, time=time_key, category=category,
                sub_category=sub_category, year=year, month=month)

        if canceled():
            _log("搜索已取消，丢弃迟到结果（seq={}）".format(seq), 'WARN')
            return
        if query:
            try:
                ud = getattr(svc, 'userdata', None)
                if ud is not None and stype != 'ai':
                    ud.add_search_history(query)
                    _mark_feed_dirty()
            except Exception:
                pass
        for it in items:
            it['coverUrl'] = _cover_rel(it.get('id'))
        payload = {
            'kind': 'search',
            'items': items,
            'total': total, 'pageCount': page_count, 'page': page,
            'query': query, 'searchType': stype,
            'order': order_by, 'time': time_key, 'category': category,
            'subCategory': sub_category, 'year': year, 'month': month,
            'seq': seq,
        }
        if ai_plan is not None:
            payload['ai'] = ai_plan
        _emit(payload)
        if any(not it.get('coverUrl') for it in items) and not canceled():
            threading.Thread(target=_emit_covers, args=(items,), daemon=True).start()
    except Exception as e:
        if canceled():
            _log("搜索已取消，忽略异常：{}".format(e), 'WARN')
        else:
            _emit({'kind': 'searchError', 'seq': seq,
                   'message': _friendly(e)})
    finally:
        with _search_lock:
            cur = _search_state
            if cur is not None and int(cur.get('seq') or 0) == seq:
                _search_state = None


_HOME_CATEGORIES = (
    ('doujin', '同人'),
    ('single', '单本'),
    ('short', '短篇'),
    ('hanman', '韩漫'),
    ('meiman', '美漫'),
    ('doujin_cosplay', 'Cosplay'),
    ('3D', '3D'),
    ('another', '其他'),
)
_HOME_CACHE = {'date': None, 'sections': None}


def _home_rank(svc, kind, category, page=1, limit=3):
    try:
        items, _total, _pages = svc.ranking(kind, category, page)
        return items[:limit]
    except Exception as e:
        _log("首页榜单加载失败（{} / {}）：{}".format(kind, category, e), 'WARN')
        return []


def _home_cache_path():
    base = _app_files or _download_dir
    if not base:
        return None
    return os.path.join(base, 'home_cache.json')


def _read_home_cache():
    path = _home_cache_path()
    if not path or not os.path.isfile(path):
        return None, None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        # schema 5：新增「为你推荐」板块，旧缓存作废重拉
        if int(data.get('schema') or 0) < 5:
            return None, None
        sections = data.get('sections') or []
        if not isinstance(sections, list) or not sections:
            return None, None
        return data.get('date'), sections
    except Exception:
        return None, None


def _write_home_cache(date, sections):
    path = _home_cache_path()
    if not path:
        return
    try:
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump({'schema': 5, 'date': date, 'sections': sections},
                      f, ensure_ascii=False)
        os.replace(tmp, path)
    except Exception:
        pass


def _home_section(key, title, kind, category, items, **extra):
    if key == 'for_you':
        title = '为您推荐'
    section = {'key': key, 'title': title, 'kind': kind,
               'category': category, 'items': items}
    section.update(extra)
    return section


def _home_attach_covers(sections):
    items = []
    for sec in sections:
        items.extend(sec.get('items') or [])
    for it in items:
        # 每次都从磁盘刷新：上一轮后台下载完成的封面，这一轮要能直接命中
        rel = _cover_rel(it.get('id'))
        if rel:
            it['coverUrl'] = rel
    missing = [it for it in items if not it.get('coverUrl')]
    if missing:
        try:
            _emit_covers(missing)
        except Exception:
            pass
    return sections


def _home_cover_path(aid, timeout=4):
    """日推去重用的封面路径：优先用缓存，缺图时短超时补下。"""
    rel = _cover_rel(aid)
    if not rel:
        try:
            rel = _fetch_cover(aid, timeout=timeout)
        except Exception:
            rel = ''
    if not rel:
        return None
    return os.path.join(_download_dir, rel)


def _home_prefetch_covers(ids, timeout=4):
    """并发预取日推候选封面，供 dHash 识别同图不同语言版本。"""
    ids = [str(x) for x in (ids or []) if str(x)][:18]
    memo = {}
    if not ids:
        return memo

    def job(aid):
        try:
            path = _home_cover_path(aid, timeout=timeout)
        except Exception:
            path = None
        if path:
            memo[aid] = path

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(job, ids))
    return memo


def _home_library_entries(svc):
    try:
        return svc.library.entries(prune=True) if svc.library else []
    except Exception:
        return []


def _home_downloaded_fingerprints(svc):
    """已下载作品的 ID / 标题键 / 官方封面哈希。

    书架里保存的 cover 是第一页图片，不是官方封面；这里用 `.covers/`
    的官方封面缓存算 dHash，才能挡住「同一本子的不同语言版本」——
    它们的 ID 和标题可能都不一样，但封面是同一张图。
    """
    entries = _home_library_entries(svc)
    if _recommend is None:
        return {'ids': {str(e.get('id')) for e in entries if e.get('id')},
                'titles': set(), 'hashes': []}
    recent = sorted(entries, key=lambda e: e.get('added_at') or 0,
                    reverse=True)[:18]
    ids = [str(e.get('id')) for e in recent if e.get('id')]
    memo = _home_prefetch_covers(ids, timeout=3)
    return _recommend.fingerprint_sets(
        entries, cover_path=lambda aid: memo.get(str(aid)))


def _home_history_entries(svc):
    """最近观看（阅读进度）对应的条目元数据，用于兴趣提取。"""
    ud = getattr(svc, 'userdata', None)
    if ud is None:
        return []
    try:
        progress = ud.progress_map()
    except Exception:
        return []
    recent = sorted(progress.values(),
                    key=lambda p: p.get('updated_at') or 0,
                    reverse=True)[:40]
    lib_map = {str(e.get('id')): e for e in _home_library_entries(svc)}
    out = []
    for item in recent:
        # 只把「认真看过」的本子当作兴趣信号：进度必须 > 50%
        try:
            ratio = (_recommend.progress_ratio(item)
                     if _recommend is not None else 0.0)
        except Exception:
            ratio = 0.0
        if ratio <= 0.5:
            continue
        aid = str(item.get('album_id') or '')
        if not aid:
            continue
        entry = lib_map.get(aid)
        if entry is not None:
            out.append(entry)
        else:
            out.append({'id': aid, 'title': item.get('title') or ''})
    return out


def _home_avoid_tags(userdata):
    """汇总用户主动勾选“不感兴趣”的标签，统一做大小写无关匹配。"""
    if userdata is None:
        return set()
    try:
        entries = userdata.interests('dislike')
    except Exception:
        return set()
    blocked = set()
    for entry in entries or []:
        for raw in entry.get('avoid_tags') or []:
            tag = str(raw or '').strip().lower()
            if tag:
                blocked.add(tag)
    return blocked


def _home_item_has_avoid_tag(item, avoid_tags):
    if not avoid_tags or not isinstance(item, dict):
        return False
    return any(
        str(tag or '').strip().lower() in avoid_tags
        for tag in (item.get('tags') or [])
    )


def _home_personal_pool(svc):
    """用收藏/感兴趣标签、作者 + 观看历史作者/标题做站内搜索，得到兴趣候选池。"""
    if _recommend is None:
        return []
    ud = getattr(svc, 'userdata', None)
    favorites = []
    if ud is not None:
        try:
            favorites = ud.favorites()
            # 「感兴趣」是比收藏更轻的信号，同样参与兴趣词提取
            liked = ud.interests('like')
            if liked:
                # 「感兴趣」只取标签做兴趣词：站点作者字段可能混入用户
                # 上传的恶搞别名，直接拿去搜索会污染推荐。
                favorites = list(favorites) + [
                    {'id': e.get('id'), 'title': e.get('title'),
                     'tags': e.get('tags') or [],
                     'authors': []}
                    for e in liked
                ]
        except Exception:
            favorites = []
    history = _home_history_entries(svc)
    terms = _recommend.collect_interest_terms(favorites, history)
    if not terms:
        return []

    def job(stype, term):
        try:
            items, _total, _pages = svc.search_entries(term, stype, 1)
            return items
        except Exception as e:
            _log("日推兴趣检索失败（{} / {}）：{}".format(stype, term, e),
                 'WARN')
            return []

    pool = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        for items in ex.map(lambda t: job(t[0], t[1]), terms[:4]):
            pool.extend(items or [])
    avoid_tags = _home_avoid_tags(ud)
    if avoid_tags:
        pool = [entry for entry in pool
                if not _home_item_has_avoid_tag(entry, avoid_tags)]
    return pool


def _home_daily(svc, pool, top_ids, personal_pool=None, exclude_ids=None):
    """按日期种子生成日推。

    * 兴趣池（收藏/观看历史搜索结果）优先，榜单池补足；
    * 排除已下载作品（ID + 标题 + 封面哈希，含不同语言版本）；
    * 排除上一轮日推，保证每天打开有变化。
    """
    if _recommend is None:
        return [e for e in (pool or []) if str(e.get('id')) not in top_ids][:3]
    seed = _recommend.daily_seed()
    downloaded = _home_downloaded_fingerprints(svc)
    prev_ids = {str(x) for x in (exclude_ids or []) if str(x)}
    disliked = set()
    ud = getattr(svc, 'userdata', None)
    if ud is not None:
        try:
            disliked = ud.disliked_ids()
        except Exception:
            disliked = set()
    avoid_tags = _home_avoid_tags(ud)
    if avoid_tags:
        personal_pool = [entry for entry in (personal_pool or [])
                         if not _home_item_has_avoid_tag(entry, avoid_tags)]
        pool = [entry for entry in (pool or [])
                if not _home_item_has_avoid_tag(entry, avoid_tags)]
    # 日推排除已下载与「不感兴趣」；兴趣词只来自收藏与「进度 > 50%」的观看历史。
    blocked_ids = (set(top_ids or set()) | prev_ids | disliked |
                   set(downloaded['ids']))
    blocked_titles = set(downloaded['titles'])
    blocked_hashes = list(downloaded['hashes'])

    # 为兴趣池和榜单池的候选预取封面
    seen, cand_ids = set(), []
    for source in (personal_pool or [], pool or []):
        for e in source:
            aid = str(e.get('id') or '')
            if not aid or aid in seen or aid in blocked_ids:
                continue
            if _home_item_has_avoid_tag(e, avoid_tags):
                continue
            seen.add(aid)
            cand_ids.append(aid)
            if len(cand_ids) >= 18:
                break
        if len(cand_ids) >= 18:
            break
    memo = _home_prefetch_covers(cand_ids)

    def _cover(aid):
        return memo.get(str(aid))

    personal = _recommend.pick_daily(
        personal_pool or [], limit=3, seed=seed,
        downloaded_ids=downloaded['ids'], exclude_ids=blocked_ids,
        exclude_titles=blocked_titles, exclude_hashes=blocked_hashes,
        cover_path=_cover, threshold=6, max_candidates=18)
    personal_fp = _recommend.fingerprint_sets(
        personal, cover_path=_cover)

    need = 3 - len(personal)
    extra = []
    if need > 0:
        extra = _recommend.pick_daily(
            pool or [], limit=need, seed=seed,
            downloaded_ids=downloaded['ids'],
            exclude_ids=blocked_ids | personal_fp['ids'],
            exclude_titles=blocked_titles | personal_fp['titles'],
            exclude_hashes=blocked_hashes + personal_fp['hashes'],
            cover_path=_cover, threshold=6, max_candidates=18)

    items = list(personal) + list(extra)
    if len(items) < 3:
        # 兴趣池与榜单池都太小：退回榜单，但仍排除已下载
        items = _recommend.pick_daily(
            pool or [], limit=3, seed=seed,
            downloaded_ids=downloaded['ids'], exclude_ids=top_ids or set(),
            exclude_titles=downloaded['titles'],
            exclude_hashes=downloaded['hashes'],
            cover_path=_cover, threshold=6, max_candidates=18)
    return items


def _home_for_you(svc, personal_pool, pool, exclude_ids=None, limit=9):
    """「为你推荐」综合推荐：兴趣池占 2/3，榜单池补足 1/3。

    * 排除「不感兴趣」、已下载（含同封面不同语言版本）、已感兴趣过的本子；
    * 排除其它板块已展示的 ID，避免首页重复；
    * 按日期种子打乱，同一天内稳定、跨天换一批。
    """
    import random
    if _recommend is None:
        return []
    ud = getattr(svc, 'userdata', None)
    liked_entries, disliked = [], set()
    if ud is not None:
        try:
            liked_entries = ud.interests('like')
            disliked = ud.disliked_ids()
        except Exception:
            pass
    avoid_tags = _home_avoid_tags(ud)
    liked_ids = {str(e.get('id')) for e in liked_entries if e.get('id')}
    downloaded = _home_downloaded_fingerprints(svc)
    blocked_ids = (set(str(x) for x in (exclude_ids or [])) |
                   set(downloaded.get('ids') or set()) |
                   disliked | liked_ids)
    blocked_titles = set(downloaded.get('titles') or set())

    def usable(items):
        out = []
        for entry in items or []:
            aid = str(entry.get('id') or '')
            if not aid or aid in blocked_ids:
                continue
            if _home_item_has_avoid_tag(entry, avoid_tags):
                continue
            key = _recommend.title_key(entry.get('title'))
            if key and key in blocked_titles:
                continue
            blocked_ids.add(aid)
            if key:
                blocked_titles.add(key)
            out.append(entry)
        return out

    interest_pool = usable(personal_pool)
    discovery_pool = usable(pool)
    rnd = random.Random(_recommend.daily_seed() + 17)
    rnd.shuffle(interest_pool)
    rnd.shuffle(discovery_pool)

    take_interest = min(len(interest_pool), max(3, (limit * 2) // 3))
    items = interest_pool[:take_interest]
    items += discovery_pool[:max(0, limit - len(items))]
    if len(items) < limit:
        items += interest_pool[take_interest:
                               take_interest + (limit - len(items))]
    return items[:limit]


_HOME_TOP_DEFS = (
    ('personal', '每日推荐', None, None),
    ('day', '今日热门', 'day', '0'),
    ('week', '本周热门', 'week', '0'),
    ('month', '本月热门', 'month', '0'),
    ('random', '随便看看', None, None),
)


def _home_top_sections(svc, on_section=None, exclude_ids=None):
    """榜单 + 随便看看 + 每日推荐并发；日推按日期轮换并去重。"""
    import random
    import time as _time
    seed = _recommend.daily_seed() if _recommend is not None else int(
        _time.strftime('%Y%m%d'))
    rnd = random.Random(seed)
    cat = rnd.choice(_HOME_CATEGORIES)[0]
    rand_page = rnd.randint(1, 4)
    daily_cat = rnd.choice(_HOME_CATEGORIES)[0]
    daily_page_a = rnd.randint(1, 5)
    daily_page_b = rnd.randint(1, 5)
    results = {}
    emitted = set()

    def _resolve(key):
        if key == 'personal':
            return results.get('personal')
        if key == 'random':
            return results.get('random') or results.get('day') or []
        return results.get(key)

    def _flush():
        if on_section is None:
            return
        for order, (key, title, kind, category) in enumerate(_HOME_TOP_DEFS):
            if key in emitted:
                continue
            items = _resolve(key)
            if items is None:
                continue
            emitted.add(key)
            on_section(order, _home_section(
                key, title, kind, category, items))

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futures = {
            ex.submit(_home_rank, svc, kind, '0', 1): kind
            for kind in ('day', 'week', 'month')
        }
        futures[ex.submit(
            _home_rank, svc, 'month', cat, rand_page, 3)] = 'random'
        futures[ex.submit(
            _home_rank, svc, 'month', daily_cat, daily_page_a, 10)] = 'daily_a'
        futures[ex.submit(
            _home_rank, svc, 'day', '0', daily_page_b, 10)] = 'daily_b'
        futures[ex.submit(_home_personal_pool, svc)] = 'personal_pool'
        for fut in concurrent.futures.as_completed(futures):
            key = futures[fut]
            try:
                results[key] = fut.result()
            except Exception:
                results[key] = []
            _flush()

    top_ids = set()
    for key in ('day', 'week', 'month', 'random'):
        for e in results.get(key) or []:
            if e.get('id'):
                top_ids.add(str(e.get('id')))

    pool = []
    for key in ('daily_a', 'daily_b', 'day', 'week', 'month', 'random'):
        pool.extend(results.get(key) or [])
    personal = _home_daily(
        svc, pool, top_ids,
        personal_pool=results.get('personal_pool') or [],
        exclude_ids=exclude_ids or [])
    if not personal:
        personal = (results.get('month') or [])[:3]

    random_items = results.get('random') or results.get('day') or []
    disliked = set()
    ud = getattr(svc, 'userdata', None)
    if ud is not None:
        try:
            disliked = ud.disliked_ids()
        except Exception:
            disliked = set()
    random_items = [e for e in random_items
                    if str(e.get('id')) not in disliked]

    # 「为你推荐」：兴趣池 2/3 + 榜单池 1/3；排除其它板块与已感兴趣的本子
    exclude_for_you = {str(x) for x in (exclude_ids or [])}
    exclude_for_you |= top_ids
    exclude_for_you |= {str(e.get('id')) for e in personal if e.get('id')}
    for_you = _home_for_you(
        svc, results.get('personal_pool') or [], pool,
        exclude_ids=exclude_for_you, limit=9)
    for_you_section = _home_section(
        'for_you', '为您推荐', None, None, for_you, feed=True)
    if for_you and on_section is not None:
        # 晚到但排在最前：前端按 order 插入，-1 始终位于每日推荐之上
        on_section(-1, for_you_section)

    sections = [
        for_you_section,
        _home_section('personal', '每日推荐', None, None, personal),
        _home_section('day', '今日热门', 'day', '0', results.get('day') or []),
        _home_section('week', '本周热门', 'week', '0', results.get('week') or []),
        _home_section('month', '本月热门', 'month', '0', results.get('month') or []),
        _home_section('random', '随便看看', None, None, random_items),
    ]
    results['personal'] = personal
    _flush()
    if _recommend is not None:
        sections = _recommend.dedupe_sections(sections)
    return sections


def _home_category_sections(svc, on_section=None):
    label_map = dict(_HOME_CATEGORIES)
    order_map = {cat: 5 + i
                 for i, (cat, _label) in enumerate(_HOME_CATEGORIES)}
    results = {}
    emitted = set()

    def cat_job(cat):
        return cat, _home_rank(svc, 'month', cat, 1)

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futures = [ex.submit(cat_job, cat)
                   for cat, _label in _HOME_CATEGORIES]
        for fut in concurrent.futures.as_completed(futures):
            try:
                cat, items = fut.result()
            except Exception:
                continue
            results[cat] = items
            if on_section is not None and cat not in emitted:
                emitted.add(cat)
                on_section(order_map[cat], _home_section(
                    'cat_' + cat, label_map[cat] + '推荐',
                    'month', cat, items))
    return [{
        'key': 'cat_' + cat,
        'title': label + '推荐',
        'kind': 'month',
        'category': cat,
        'items': results.get(cat) or [],
    } for cat, label in _HOME_CATEGORIES]


def _do_home(req=None):
    """首页：缓存先秒开；每个板块一拉完就单独推送，全部完成后落当天缓存。"""
    svc = _require_service()
    import time as _time
    today = _time.strftime('%Y-%m-%d')
    force = bool(req and req.get('refresh'))

    # 即使 force 刷新，也读一次旧缓存取「上一轮日推」ID，保证刷新后内容会变
    prev_date, prev_sections = _read_home_cache()
    cached_date, cached_sections = (None, None) if force else (
        prev_date, prev_sections)
    if cached_sections:
        # 缓存里的 coverUrl 可能为空：先按磁盘现状补一遍，再后台补缺
        cached_sections = _home_attach_covers(cached_sections)
        _emit({'kind': 'home', 'sections': cached_sections, 'cached': True,
               'stale': cached_date != today, 'date': cached_date})
        if cached_date == today:
            return

    try:
        _log("正在更新首页推荐…")

        def _on_top(order, sec):
            # 板块一到就开始下载本板块 3 张封面，不等其他板块
            sec = _home_attach_covers([sec])[0]
            _emit({'kind': 'homeSection', 'order': order, 'section': sec})

        def _on_cat(order, sec):
            sec = _home_attach_covers([sec])[0]
            _emit({'kind': 'homeSection', 'order': order, 'section': sec})

        prev_daily_ids = []
        for sec in prev_sections or cached_sections or []:
            if sec.get('key') == 'personal':
                prev_daily_ids = [
                    str(e.get('id')) for e in sec.get('items') or []
                    if e.get('id')]
                break
        top = _home_top_sections(svc, _on_top,
                                 exclude_ids=prev_daily_ids)
        categories = _home_category_sections(svc, _on_cat)
        full = _home_attach_covers(top + categories)
        _write_home_cache(today, full)
        _emit({'kind': 'homeDone', 'date': today})
    except Exception as e:
        _emit({'kind': 'error', 'message': '首页加载失败：{}'.format(e)})


def _do_ranking(req):
    try:
        seq = int(req.get('seq') or 0)
    except Exception:
        seq = 0
    try:
        svc = _require_service()
        kind = (req.get('kind') or 'month').strip().lower()
        category = str(req.get('category') or '0')
        page = int(req.get('page') or 1)
        items, total, page_count = svc.ranking(kind, category, page)
        for it in items:
            it['coverUrl'] = _cover_rel(it.get('id'))
        _emit({
            'kind': 'ranking',
            'items': items, 'total': total, 'pageCount': page_count,
            'page': page, 'rankingKind': kind, 'category': category,
            'seq': seq,
        })
        if any(not it.get('coverUrl') for it in items):
            threading.Thread(target=_emit_covers, args=(items,), daemon=True).start()
    except Exception as e:
        # 带 seq 的专用错误：前端可只处理最新请求的失败，并保持旧页码/旧列表。
        _emit({
            'kind': 'rankingError',
            'seq': seq,
            'message': _friendly(e),
        })


def _seq_from_request(req):
    try:
        return int((req or {}).get('seq') or 0)
    except Exception:
        return 0


def _emit_discovery_entries(kind, items, total, page_count, extra=None):
    items = list(items or [])
    for it in items:
        it['coverUrl'] = _cover_rel(it.get('id'))
    payload = {
        'kind': kind,
        'items': items,
        'total': total,
        'pageCount': page_count,
    }
    payload.update(extra or {})
    _emit(payload)
    if any(not it.get('coverUrl') for it in items):
        threading.Thread(target=_emit_covers, args=(items,), daemon=True).start()


def _do_latest(req):
    seq = _seq_from_request(req)
    try:
        svc = _require_service()
        page = max(1, int((req or {}).get('page') or 1))
        items, total, page_count = svc.latest_entries(page)
        _emit_discovery_entries(
            'latest', items, total, page_count,
            {'page': page, 'seq': seq})
    except Exception as e:
        _emit({'kind': 'latestError', 'seq': seq, 'message': _friendly(e)})


def _do_week_catalog(req):
    seq = _seq_from_request(req)
    try:
        catalog = _require_service().week_catalog()
        _emit({
            'kind': 'weekCatalog',
            'categories': catalog.get('categories') or [],
            'types': catalog.get('type') or [],
            'seq': seq,
        })
    except Exception as e:
        _emit({'kind': 'weekCatalogError', 'seq': seq, 'message': _friendly(e)})


def _do_week(req):
    seq = _seq_from_request(req)
    try:
        svc = _require_service()
        req = req or {}
        category_id = req.get('categoryId') or req.get('category')
        week_type = req.get('weekType') or req.get('type') or 'manga'
        page = max(1, int(req.get('page') or 1))
        items, total, page_count = svc.week_entries(
            category_id=category_id, week_type=week_type, page=page)
        _emit_discovery_entries(
            'week', items, total, page_count,
            {'categoryId': category_id or '', 'weekType': week_type,
             'page': page, 'seq': seq})
    except Exception as e:
        _emit({'kind': 'weekError', 'seq': seq, 'message': _friendly(e)})


def _do_serialization(req):
    seq = _seq_from_request(req)
    try:
        svc = _require_service()
        req = req or {}
        page = max(1, int(req.get('page') or 1))
        date = str(req.get('date') if req.get('date') is not None else '0')
        ser_type = req.get('serType') or req.get('ser_type') or 'all'
        items, total, page_count = svc.serialization_entries(
            date=date, ser_type=ser_type, page=page)
        _emit_discovery_entries(
            'serialization', items, total, page_count,
            {'date': date, 'serType': ser_type, 'page': page, 'seq': seq})
    except Exception as e:
        _emit({'kind': 'serializationError', 'seq': seq,
               'message': _friendly(e)})


def _do_hot_tags(req):
    seq = _seq_from_request(req)
    try:
        tags = _require_service().hot_tags()
        _emit({'kind': 'hotTags', 'tags': tags, 'seq': seq})
    except Exception as e:
        _emit({'kind': 'hotTagsError', 'seq': seq, 'message': _friendly(e)})


def _do_detail(req):
    svc = _require_service()
    album_id = svc.extract_id(str(req.get('id') or ''))
    if not album_id:
        _emit({'kind': 'error', 'message': '请输入有效的本子 ID（5 位以上数字）'})
        return
    data = svc.album_detail(album_id)
    try:
        seq = int(req.get('seq') or 0)
    except Exception:
        seq = 0
    if seq:
        data['seq'] = seq   # 前端用它丢弃「已取消」的迟到详情
    cover_rel = _cover_rel(album_id)
    data['coverUrl'] = cover_rel
    cover_items = []
    if not cover_rel:
        cover_items.append({'id': album_id, 'coverUrl': ''})
    for item in data.get('related') or []:
        related_id = str(item.get('id') or '')
        rel = _cover_rel(related_id)
        item['coverUrl'] = rel
        if not rel:
            cover_items.append({'id': related_id, 'coverUrl': ''})
    cover_path = ''
    if cover_rel and _download_dir:
        cover_path = os.path.join(_download_dir, cover_rel)
    _remember_history(
        svc, album_id,
        title=data.get('title') or '',
        authors=data.get('authors') or [],
        tags=data.get('tags') or [],
        cover=cover_path,
        source='detail',
    )
    try:
        ud = getattr(svc, 'userdata', None)
        data['favorite'] = bool(ud.is_favorite(album_id)) if ud else False
        data['interest'] = ud.get_interest(album_id) if ud else ''
    except Exception:
        data['favorite'] = False
        data['interest'] = ''
    _emit({'kind': 'detail', 'data': data})
    if cover_items:
        threading.Thread(
            target=_emit_covers,
            args=(cover_items,),
            daemon=True,
        ).start()


def _do_interest_tags(req):
    """为首页长按偏好面板读取作品的完整标签，不打开详情也不记观看历史。"""
    req = req or {}
    seq = _seq_from_request(req)
    album_id = ''
    try:
        svc = _require_service()
        album_id = svc.extract_id(str(req.get('id') or ''))
        if not album_id:
            raise ValueError('请输入有效的本子 ID（5 位以上数字）')
        data = svc.album_detail(album_id) or {}
        tags = []
        seen = set()
        for raw in data.get('tags') or []:
            tag = str(raw or '').strip()
            key = tag.lower()
            if not tag or key in seen:
                continue
            seen.add(key)
            tags.append(tag)
            if len(tags) >= 32:
                break
        _emit({
            'kind': 'interestTags',
            'id': album_id,
            'tags': tags,
            'seq': seq,
        })
    except Exception as e:
        _emit({
            'kind': 'interestTags',
            'id': album_id,
            'tags': [],
            'seq': seq,
            'error': _friendly(e),
        })


def _do_comments(req):
    """详情页评论区：只读取，不发表。"""
    seq = 0
    album_id = ''
    try:
        svc = _require_service()
        seq = int(req.get('seq') or 0)
        album_id = svc.extract_id(str(req.get('id') or ''))
        if not album_id:
            raise ValueError('请输入有效的本子 ID（5 位以上数字）')
        page = max(1, int(req.get('page') or 1))
        items, page_count, total = svc.album_comments(album_id, page)
        _emit({
            'kind': 'comments',
            'id': album_id,
            'page': page,
            'pageCount': page_count,
            'total': total,
            'items': items,
            'seq': seq,
        })
    except Exception as e:
        _emit({'kind': 'commentsError', 'id': album_id,
               'seq': seq, 'message': _friendly(e)})


def _purge_home_cache_id(album_id):
    """把「不感兴趣」的本子从当天首页缓存里移除，下次进入首页立即消失。"""
    aid = str(album_id or '')
    path = _home_cache_path()
    if not aid or not path or not os.path.isfile(path):
        return
    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        sections = data.get('sections') or []
        changed = False
        for sec in sections:
            items = sec.get('items') or []
            kept = [it for it in items if str(it.get('id')) != aid]
            if len(kept) != len(items):
                sec['items'] = kept
                changed = True
        if changed:
            _write_home_cache(data.get('date') or '', sections)
    except Exception:
        pass


def _clear_home_cache_file():
    path = _home_cache_path()
    if not path or not os.path.isfile(path):
        return False
    try:
        os.remove(path)
        return True
    except Exception:
        return False


def _do_interest(req):
    """感兴趣 / 不感兴趣：写入本地信号，并让首页推荐在下次进入时重算。"""
    svc = _require_service()
    ud = _require_userdata()
    album_id = svc.extract_id(str(req.get('id') or ''))
    if not album_id:
        _emit({'kind': 'error', 'message': '请输入有效的本子 ID（5 位以上数字）'})
        return
    interest_args = {}
    if 'reasons' in req:
        interest_args['reasons'] = req.get('reasons') or []
    if 'avoidTags' in req:
        interest_args['avoid_tags'] = req.get('avoidTags') or []
    state = ud.set_interest(
        album_id, req.get('state'),
        title=req.get('title') or '',
        tags=req.get('tags') or [],
        authors=req.get('authors') or [],
        **interest_args
    )
    _mark_feed_dirty()
    if state == 'dislike':
        if interest_args.get('avoid_tags'):
            # 选了标签偏好时必须让缓存整体失效，下一次首页才能按标签重算。
            path = _home_cache_path()
            if path and os.path.isfile(path):
                try:
                    os.remove(path)
                except Exception:
                    pass
        else:
            # 未选标签时只摘掉当前这一本，其他缓存结果继续复用。
            _purge_home_cache_id(album_id)
    elif state == 'like':
        # 感兴趣改变权重：废弃当天缓存，下次进入首页按新信号重新生成
        path = _home_cache_path()
        if path and os.path.isfile(path):
            try:
                os.remove(path)
            except Exception:
                pass
    _emit({'kind': 'interestChanged', 'id': album_id, 'state': state})
    _log('兴趣标记：JM{} → {}'.format(
        album_id, '感兴趣' if state == 'like' else
        ('不感兴趣' if state == 'dislike' else '已清除')), 'INFO')


def _do_interest_preferences(operation=''):
    data = _require_userdata()
    grouped = {}
    for entry in data.interests('dislike'):
        for raw in entry.get('avoid_tags') or []:
            tag = str(raw or '').strip()
            if not tag:
                continue
            key = tag.lower()
            record = grouped.setdefault(key, {'tag': tag, 'count': 0})
            record['count'] += 1
    tags = sorted(grouped.values(), key=lambda item: (-item['count'],
                                                       item['tag'].lower()))
    _emit({
        'kind': 'interestPreferences',
        'tags': tags,
        'operation': operation or 'load',
    })


def _do_interest_avoid_remove(req):
    tag = str((req or {}).get('tag') or '').strip()
    changed = _require_userdata().remove_avoid_tag(tag) if tag else 0
    if changed:
        _mark_feed_dirty()
        _clear_home_cache_file()
    _do_interest_preferences('remove')
    if changed:
        _log("已恢复推荐标签：{}".format(tag), 'SUCCESS')


def _do_interest_avoid_clear():
    changed = _require_userdata().clear_avoid_tags()
    if changed:
        _mark_feed_dirty()
        _clear_home_cache_file()
    _do_interest_preferences('clear')
    if changed:
        _log("已恢复全部推荐标签（{} 条记录）".format(changed), 'SUCCESS')


# ----------------------------------------------------------------------
# 搜索发现页：热搜 / 最近搜索 / 大家都在看
# ----------------------------------------------------------------------
_DISCOVER_FALLBACK_HOT = (
    '纯爱', '巨乳', '人妻', '制服', '校园', 'NTR',
    '全彩', '韩漫', '百合', '中出', '丝袜', '泳装',
)


def _discover_cache_path():
    base = _app_files or _download_dir
    if not base:
        return None
    return os.path.join(base, 'search_discover.json')


def _discover_read_cache():
    path = _discover_cache_path()
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        if int(data.get('schema') or 0) < 2:
            return None
        return data
    except Exception:
        return None


def _discover_write_cache(today, hot, items):
    path = _discover_cache_path()
    if not path:
        return
    try:
        tmp = path + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump({'schema': 2, 'date': today, 'hot': hot, 'items': items},
                      f, ensure_ascii=False)
        os.replace(tmp, path)
    except Exception:
        pass


def _discover_build(svc):
    """用当日/本月榜单的真实标签统计热搜，用日榜前十做「大家都在看」。"""
    from collections import Counter
    tag_counter = Counter()
    items = []
    hot = []
    try:
        hot = svc.hot_tags()[:12]
    except Exception as e:
        _log("官方热门标签加载失败：{}".format(e), 'WARN')
    try:
        day_items, _t, _p = svc.ranking('day', '0', 1)
    except Exception as e:
        _log("热搜榜加载失败：{}".format(e), 'WARN')
        day_items = []
    try:
        month_items, _t, _p = svc.ranking('month', '0', 1)
    except Exception as e:
        _log("热搜月榜加载失败：{}".format(e), 'WARN')
        month_items = []
    items = (day_items or month_items or [])[:10]
    if not hot:
        for source in (day_items, month_items):
            for entry in source or []:
                for tag in entry.get('tags') or []:
                    tag = str(tag or '').strip()
                    if tag:
                        tag_counter[tag] += 1
        hot = [tag for tag, _count in tag_counter.most_common(12)]
    if not hot and items:
        # 移动 API 的搜索/榜单结果不带标签；从今日榜单前 5 本的详情里
        # 取真实标签统计热搜（并发、每日缓存，只在首次打开搜索页时拉取）。
        hot = _discover_tags_from_details(
            svc, [e.get('id') for e in items if e.get('id')])
    if not hot:
        hot = list(_DISCOVER_FALLBACK_HOT)
    return hot, items


def _discover_tags_from_details(svc, ids):
    from collections import Counter
    counter = Counter()

    def job(aid):
        try:
            return svc.album_detail(aid).get('tags') or []
        except Exception as e:
            _log("热搜标签加载失败（{}）：{}".format(aid, e), 'WARN')
            return []

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        for tags in ex.map(job, [str(x) for x in (ids or [])[:5]]):
            for tag in tags:
                tag = str(tag or '').strip()
                if tag:
                    counter[tag] += 1
    return [tag for tag, _count in counter.most_common(12)]


def _do_discover(req):
    import time as _time
    svc = _require_service()
    today = _time.strftime('%Y-%m-%d')
    force = bool(req and req.get('refresh'))
    cached = None if force else _discover_read_cache()
    if cached and cached.get('date') == today:
        hot = cached.get('hot') or []
        items = cached.get('items') or []
    else:
        hot, items = _discover_build(svc)
        _discover_write_cache(today, hot, items)
    items = _home_attach_covers([{'items': list(items)}])[0]['items']
    recent = []
    try:
        ud = getattr(svc, 'userdata', None)
        if ud is not None:
            recent = ud.search_history(8)
    except Exception:
        recent = []
    _emit({'kind': 'discover', 'hot': hot, 'recent': recent,
           'items': items, 'cached': bool(cached)})


def _do_save_search(req):
    svc = _require_service()
    term = str(req.get('query') or '').strip()
    if not term:
        return
    try:
        ud = getattr(svc, 'userdata', None)
        if ud is not None:
            ud.add_search_history(term)
    except Exception:
        pass


def _do_clear_search_history():
    svc = _require_service()
    try:
        ud = getattr(svc, 'userdata', None)
        if ud is not None:
            ud.clear_search_history()
            _mark_feed_dirty()
    except Exception:
        pass
    _emit({'kind': 'searchHistoryCleared'})


# ----------------------------------------------------------------------
# 封面缓存：搜索 / 排行榜 / 详情共用
#
# 禁漫封面图床需要 Referer/UA，WebView 直接 <img src> 会被拦；
# 这里用 Python 先下到下载目录 .covers/，再由 Kotlin 的
# jmcomic.local 文件服务喂给 WebView。
# ----------------------------------------------------------------------
_COVER_DIR_NAME = '.covers'
_ZIP_CACHE_DIR_NAME = '.zipcache'
_PDF_CACHE_DIR_NAME = '.pdfcache'
_ONLINE_CACHE_DIR_NAME = '.online'
_SPLIT_CACHE_DIR_NAME = '.splitcache'
_ZIP_LIMITS = {
    'entries': 10000,
    'images': 2000,
    'image_bytes': 128 * 1024 * 1024,
    'total_bytes': 512 * 1024 * 1024,
}
_IMAGE_LIMITS = {
    'width': 32768,
    'height': 32768,
    'pixels': 64 * 1024 * 1024,
}
_COVER_HEADERS = {
    'User-Agent': ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                   'AppleWebKit/537.36 (KHTML, like Gecko) '
                   'Chrome/124.0 Safari/537.36'),
    'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    'Referer': 'https://18comic.vip/',
}


def _ascii_numeric_id(value):
    text = str(value or '').strip()
    return text if re.fullmatch(r'[0-9]{1,32}', text) else ''


def _safe_cache_directory(cache_name, *parts):
    """Create a cache directory and prove every final path stays below it."""
    if not _download_dir:
        raise RuntimeError('下载目录尚未初始化')
    download_root = os.path.realpath(os.path.abspath(_download_dir))
    root = os.path.abspath(os.path.join(download_root, cache_name))
    try:
        inside_download = (
            os.path.commonpath((download_root, root)) == download_root)
    except ValueError:
        inside_download = False
    if not inside_download or os.path.islink(root):
        raise RuntimeError('缓存目录位置不安全')
    os.makedirs(root, exist_ok=True)
    root_real = os.path.realpath(root)
    try:
        inside_download = (
            os.path.commonpath((download_root, root_real)) == download_root)
    except ValueError:
        inside_download = False
    if not inside_download:
        raise RuntimeError('缓存目录位置不安全')

    target = root_real
    for part in parts:
        name = str(part or '')
        if (not name or name in ('.', '..') or '/' in name or
                '\\' in name):
            raise RuntimeError('缓存路径无效')
        target = os.path.join(target, name)
        if os.path.islink(target):
            raise RuntimeError('缓存路径包含不安全的链接')
    target = os.path.realpath(os.path.abspath(target))
    try:
        inside_root = os.path.commonpath((root_real, target)) == root_real
    except ValueError:
        inside_root = False
    if not inside_root:
        raise RuntimeError('缓存路径越过了安全目录')
    os.makedirs(target, exist_ok=True)
    return target


def _cover_cache_dir():
    root = _download_dir
    if not root:
        return None
    path = os.path.join(root, _COVER_DIR_NAME)
    try:
        os.makedirs(path, exist_ok=True)
        return path
    except Exception:
        return None


def _cover_urls(aid):
    aid = re.sub(r'\D', '', str(aid or '')) or str(aid)
    domains = []
    try:
        from jmcomic import JmModuleConfig
        domains.extend(list(getattr(JmModuleConfig, 'DOMAIN_IMAGE_LIST', []) or []))
    except Exception:
        pass
    for d in ('cdn-msp.jmapiproxy1.cc', 'cdn-msp.jmapiproxy2.cc',
              'cdn-msp2.jmapiproxy2.cc', 'cdn-msp3.jmapiproxy2.cc'):
        if d not in domains:
            domains.append(d)
    seen = set()
    for domain in domains:
        domain = str(domain or '').strip()
        if not domain or domain in seen:
            continue
        seen.add(domain)
        base = domain if domain.startswith('http') else 'https://' + domain
        yield '{}/media/albums/{}{}.jpg'.format(
            base.rstrip('/'), aid, '_3x4')


def _cover_headers():
    headers = dict(_COVER_HEADERS)
    try:
        from jmcomic import JmModuleConfig
        extra = JmModuleConfig.new_html_headers()
        if isinstance(extra, dict):
            for k, v in extra.items():
                if v is not None:
                    headers.setdefault(k, v)
    except Exception:
        pass
    return headers


def _image_ext(data):
    if data[:3] == b'\xff\xd8\xff':
        return '.jpg'
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return '.png'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return '.webp'
    if data[:6] in (b'GIF87a', b'GIF89a'):
        return '.gif'
    return ''


def _cover_rel(aid):
    """返回已缓存封面的相对下载目录路径；没有则返回空串。"""
    aid = re.sub(r'\D', '', str(aid or '')) or str(aid)
    cache = _cover_cache_dir()
    if not cache:
        return ''
    for ext in ('.jpg', '.png', '.webp', '.gif'):
        name = aid + ext
        path = os.path.join(cache, name)
        try:
            if os.path.isfile(path) and os.path.getsize(path) > 512:
                return _COVER_DIR_NAME + '/' + name
        except OSError:
            pass
    return ''


def _fetch_cover(aid, timeout=6):
    aid = re.sub(r'\D', '', str(aid or '')) or str(aid)
    cached = _cover_rel(aid)
    if cached:
        return cached
    cache = _cover_cache_dir()
    if not cache:
        return ''
    headers = _cover_headers()
    for url in _cover_urls(aid):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = resp.read(4 * 1024 * 1024)
            if len(data) < 512:
                continue
            ext = _image_ext(data)
            if not ext:
                continue
            name = aid + ext
            path = os.path.join(cache, name)
            tmp = path + '.tmp'
            if _relocation_active:
                return ''
            with open(tmp, 'wb') as f:
                f.write(data)
            os.replace(tmp, path)
            return _COVER_DIR_NAME + '/' + name
        except Exception:
            continue
    return ''


def _trim_utf8_label(text, max_bytes=150):
    value = str(text or '')
    while value and len(value.encode('utf-8')) > max_bytes:
        value = value[:-1]
    return value.rstrip(' .')


def _cover_download_filename(aid, title, ext):
    clean = re.sub(r'[\x00-\x1f\x7f]+', ' ', str(title or ''))
    clean = re.sub(r'[\\/:*?"<>|]+', ' ', clean)
    clean = re.sub(r'\s+', ' ', clean).strip(' .')
    clean = _trim_utf8_label(clean, 130)
    label = '[JM{}] {} 封面'.format(aid, clean) if clean \
        else '[JM{}] 封面'.format(aid)
    return _trim_utf8_label(label, 190) + ext


def _do_download_cover(req=None):
    """把详情页封面另存到下载目录，不改书架或整本下载文件。"""
    req = req if isinstance(req, dict) else {}
    raw_id = str(req.get('id') or '').strip()
    match = re.fullmatch(r'(?:JM)?(\d{1,32})', raw_id, re.I)
    aid = match.group(1) if match else ''
    if not aid:
        _emit({'kind': 'coverDownloadError', 'id': raw_id,
               'message': '无效的本子 ID，无法下载封面'})
        return
    if not _download_dir:
        _emit({'kind': 'coverDownloadError', 'id': aid,
               'message': '下载目录不可用'})
        return
    try:
        cached = _fetch_cover(aid, timeout=8)
        cached_rel = _rel_to_download(
            os.path.join(_download_dir, *str(cached or '').split('/')))
        if not cached_rel or not cached_rel.startswith(_COVER_DIR_NAME + '/'):
            raise RuntimeError('封面源文件不可用')
        source = os.path.join(_download_dir, *cached_rel.split('/'))
        if not os.path.isfile(source) or os.path.getsize(source) <= 0:
            raise RuntimeError('封面源文件为空')
        ext = os.path.splitext(cached_rel)[1].lower()
        if ext not in _IMAGE_EXTS:
            ext = '.jpg'
        filename = _cover_download_filename(
            aid, req.get('title') or '', ext)
        dest = os.path.join(_download_dir, filename)
        if not _rel_to_download(dest):
            raise RuntimeError('封面路径越过下载目录')
        tmp = dest + '.tmp'
        try:
            shutil.copyfile(source, tmp)
            os.replace(tmp, dest)
        finally:
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except Exception:
                pass
        rel = _rel_to_download(dest)
        _emit({
            'kind': 'coverDownloaded',
            'id': aid,
            'path': rel,
            'name': filename,
        })
        _log("封面已保存：{}".format(filename), 'SUCCESS')
    except Exception as e:
        _emit({'kind': 'coverDownloadError', 'id': aid,
               'message': '封面下载失败，请稍后重试'})
        _log("封面下载失败：{}".format(_friendly(e)), 'WARN')


_COVER_POOL = None
_COVER_POOL_LOCK = threading.Lock()
_COVER_INFLIGHT = set()
_COVER_INFLIGHT_LOCK = threading.Lock()


def _cover_pool():
    """全局封面线程池：所有板块共用，避免每次请求都新建一个池。"""
    global _COVER_POOL
    if _COVER_POOL is None:
        with _COVER_POOL_LOCK:
            if _COVER_POOL is None:
                _COVER_POOL = concurrent.futures.ThreadPoolExecutor(
                    max_workers=8, thread_name_prefix='jm-cover')
    return _COVER_POOL


def _cover_done(aid, fut):
    with _COVER_INFLIGHT_LOCK:
        _COVER_INFLIGHT.discard(aid)
    try:
        rel = fut.result()
    except Exception:
        rel = ''
    if rel:
        # 下载完一张就推一张，前端立即换图，不再等整批
        _emit({'kind': 'covers', 'covers': {aid: rel}})


def _emit_covers(items):
    """后台补齐封面；同一 ID 正在下载时不重复排队。"""
    if _relocation_active:
        return
    ids = []
    seen = set()
    for it in items:
        aid = re.sub(r'\D', '', str(it.get('id') or '')) or str(it.get('id') or '')
        if aid and not it.get('coverUrl') and aid not in seen:
            seen.add(aid)
            ids.append(aid)
    if not ids:
        return
    pending = []
    with _COVER_INFLIGHT_LOCK:
        for aid in ids:
            if aid in _COVER_INFLIGHT:
                continue
            _COVER_INFLIGHT.add(aid)
            pending.append(aid)
    for aid in pending:
        fut = _cover_pool().submit(_fetch_cover, aid)
        fut.add_done_callback(lambda f, a=aid: _cover_done(a, f))


# ----------------------------------------------------------------------
# 书架
# ----------------------------------------------------------------------
_IMAGE_EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp')


def _require_library():
    svc = _require_service()
    lib = getattr(svc, 'library', None)
    if lib is None:
        raise RuntimeError("书架不可用（jm_library 未加载或未初始化）")
    return lib


def _rel_to_download(path):
    """绝对路径 → 下载目录内的相对路径（正斜杠）；越界返回 None。"""
    if not path:
        return None
    try:
        root = os.path.abspath(_download_dir)
        p = os.path.abspath(path)
        rel = os.path.relpath(p, root)
    except Exception:
        return None
    if rel == os.pardir or rel.startswith(os.pardir + os.sep):
        return None
    return rel.replace(os.sep, '/')


def _url_of(path):
    rel = _rel_to_download(path)
    return quote(rel, safe='/') if rel else ''


def _format_label(entry):
    if entry.get('online_cache') and not entry.get('export_files'):
        return '图片缓存'
    mode = (entry.get('export_mode') or 'folder').lower()
    if mode == 'folder':
        return '图片文件夹'
    return {
        'pdf': 'PDF', 'zip': 'ZIP', 'long': '长图', 'pdf+zip': 'PDF + ZIP',
    }.get(mode, mode.upper())


def _format_key(entry):
    if entry.get('online_cache') and not entry.get('export_files'):
        return 'online'
    mode = (entry.get('export_mode') or 'folder').lower()
    if mode in ('folder', 'pdf', 'zip', 'long', 'pdf+zip'):
        return mode
    return 'other'


def _clean_library_list(value):
    if value is None:
        return []
    if isinstance(value, str):
        values = [value]
    elif isinstance(value, (list, tuple, set)):
        values = list(value)
    else:
        values = []
    out = []
    for raw in values:
        text = str(raw or '').strip()
        if text and text not in out:
            out.append(text)
    return out


def _library_progress_payload(progress, scope=''):
    if not isinstance(progress, dict):
        return None
    try:
        total = max(0, int(progress.get('total') or 0))
        index = max(0, int(progress.get('index') or 0))
        chapter = max(0, int(progress.get('chapter') or 0))
        chapter_total = max(0, int(progress.get('chapter_total') or 0))
        updated_at = float(progress.get('updated_at') or 0)
    except Exception:
        total, index, chapter, chapter_total, updated_at = 0, 0, 0, 0, 0.0
    ratio = 0.0
    if _recommend is not None:
        try:
            ratio = float(_recommend.progress_ratio(progress))
        except Exception:
            ratio = 0.0
    elif total > 0:
        ratio = max(0.0, min(1.0, index / float(total)))
    ratio = max(0.0, min(1.0, ratio))
    completed = bool(progress.get('completed') or ratio >= 0.999)
    return {
        'scope': scope or '',
        'index': index,
        'total': total,
        'chapter': chapter,
        'chapterTotal': chapter_total,
        'ratio': ratio,
        'completed': completed,
        'updatedAt': updated_at,
    }


def _first_image_cover(entry):
    """条目没有封面记录时（旧下载 / 导入的旧文件），用第一章图兜底。"""
    for d in entry.get('image_dirs') or []:
        if not os.path.isdir(d):
            continue
        try:
            for fn in sorted(os.listdir(d)):
                if fn.lower().endswith(_IMAGE_EXTS):
                    return os.path.join(d, fn)
        except Exception:
            continue
    for f in entry.get('export_files') or []:
        if f.lower().endswith(_IMAGE_EXTS) and os.path.isfile(f):
            return f
    return None


def _library_item(entry):
    export_files = entry.get('export_files') or []
    # 主要导出文件：PDF/ZIP 优先
    primary = ''
    for ext in ('.pdf', '.zip'):
        for f in export_files:
            if f.lower().endswith(ext):
                primary = f
                break
        if primary:
            break
    if not primary and export_files:
        primary = export_files[0]
    has_images = bool(entry.get('image_dirs')) or any(
        f.lower().endswith(_IMAGE_EXTS) for f in export_files)
    # 封面：优先条目里记录的封面；记录的文件被删/移走时也要回退到
    # 第一章图，否则书架会一直显示占位块。
    cover = entry.get('cover')
    if cover and (not os.path.isfile(cover) or not _rel_to_download(cover)):
        cover = None
    if not cover:
        cover = _first_image_cover(entry)
    if entry.get('online_cache') and not export_files:
        id_text = '在线缓存'
    elif entry.get('legacy'):
        id_text = '旧下载'
    else:
        id_text = 'JM' + str(entry.get('id') or '')
    return {
        'id': str(entry.get('id') or ''),
        'idText': id_text,
        'title': entry.get('title') or '',
        'authors': _clean_library_list(entry.get('authors')),
        'tags': _clean_library_list(entry.get('tags')),
        'pageCount': int(entry.get('page_count') or 0),
        'format': _format_label(entry),
        'formatKey': _format_key(entry),
        'onlineCache': bool(entry.get('online_cache')),
        'size': max(0, int(entry.get('size') or 0)),
        'sizeText': entry.get('size_text') or '',
        'dateText': entry.get('date_text') or '',
        'addedAt': float(entry.get('added_at') or 0),
        'updatedAt': float(entry.get('updated_at') or 0),
        'coverUrl': _url_of(cover),
        'hasImages': has_images,
        'primaryName': os.path.basename(primary) if primary else '',
        'primaryUrl': _url_of(primary) if primary else '',
    }


def _do_library(import_legacy=True, migration_stats=None):
    lib = _require_library()
    if import_legacy:
        try:
            # 首次打开时导入书架功能出现之前已经下载的文件
            lib.import_legacy()
        except Exception as e:
            _log("导入旧下载失败：{}".format(e), 'WARN')
    entries = [
        entry for entry in lib.entries(prune=True)
        if any(_rel_to_download(path) is not None
               for path in (entry.get('paths') or []))
    ]
    favorite_map = {}
    history_map = {}
    progress_map = {}
    try:
        ud = getattr(_service, 'userdata', None)
        if ud is not None:
            favorite_map = {
                str(item.get('id') or ''): item
                for item in (ud.favorites() or [])
                if str(item.get('id') or '')
            }
            history_map = {
                str(item.get('id') or ''): item
                for item in (ud.history() or [])
                if str(item.get('id') or '')
            }
            progress_map = ud.progress_map() or {}
    except Exception:
        pass
    items = []
    for entry in entries:
        item = _library_item(entry)
        aid = str(item.get('id') or '')
        favorite = favorite_map.get(aid) or {}
        history = history_map.get(aid) or {}
        tags = _clean_library_list(item.get('tags'))
        for source in (favorite, history):
            for tag in _clean_library_list(source.get('tags')):
                if tag not in tags:
                    tags.append(tag)
        item['tags'] = tags
        if not item.get('authors'):
            authors = _clean_library_list(favorite.get('authors'))
            if not authors:
                authors = _clean_library_list(history.get('authors'))
            item['authors'] = authors
        if not item.get('title') or item.get('title') == '(未知标题)':
            item['title'] = (
                str(favorite.get('title') or history.get('title') or '').strip()
                or item.get('title') or ('JM' + aid)
            )
        item['favorite'] = bool(favorite)
        scope, progress = _pick_progress_from_map(
            aid, progress_map, 'local')
        payload = _library_progress_payload(progress, scope)
        item['progress'] = payload
        if not payload:
            item['readStatus'] = 'unread'
        elif payload.get('completed'):
            item['readStatus'] = 'completed'
        else:
            item['readStatus'] = 'reading'
        items.append(item)
    items.sort(key=lambda it: it.get('addedAt') or 0, reverse=True)
    _emit({'kind': 'library', 'items': items})
    _log("书架：共 {} 个本子".format(len(items)))
    # 本地没有封面的条目（旧下载 / 只保留 PDF 的条目）在线补一次；
    # 下载到 .covers/ 后通过 covers 事件回填到书架缩略图。
    if any(not it.get('coverUrl') for it in items):
        try:
            threading.Thread(target=_emit_covers, args=(items,),
                             daemon=True).start()
        except Exception:
            pass
    if migration_stats is not None:
        _emit({
            'kind': 'migrationDone',
            'imported': int(migration_stats.get('imported') or 0),
            'updated': int(migration_stats.get('updated') or 0),
            'online': int(migration_stats.get('online') or 0),
            'total': int(migration_stats.get('total') or len(items)),
        })


def _do_library_migrate():
    """扫描当前下载目录和在线缓存，重建/补全书架索引。"""
    lib = _require_library()
    try:
        stats = lib.import_legacy() or {}
    except Exception as e:
        _emit({'kind': 'error',
               'message': '迁移扫描失败：{}'.format(e)})
        return
    _log("迁移扫描完成：新增 {}，补全 {}，发现在线缓存 {}，书架共 {}".format(
        stats.get('imported', 0), stats.get('updated', 0),
        stats.get('online', 0), stats.get('total', 0)))
    _do_library(import_legacy=False, migration_stats=stats)


_READER_CACHE_DIRS = (_ZIP_CACHE_DIR_NAME, _PDF_CACHE_DIR_NAME,
                      _ONLINE_CACHE_DIR_NAME, _SPLIT_CACHE_DIR_NAME)


def _real_cache_path(path):
    try:
        return os.path.normcase(os.path.realpath(path))
    except Exception:
        return os.path.normcase(os.path.abspath(path))


def _library_referenced_paths():
    """返回书架条目实际引用的路径，用于阻止缓存清理误删用户内容。"""
    if not _download_dir:
        return set()
    try:
        entries = _require_library().entries(prune=False)
    except Exception:
        return set()
    protected = set()
    for entry in entries or []:
        for field in ('paths', 'image_dirs', 'export_files'):
            for raw in entry.get(field) or []:
                if raw:
                    protected.add(_real_cache_path(raw))
    return protected


def _cache_path_protected(path, protected):
    """路径与任一受保护路径相同、互为父子时都视为受保护。"""
    if not protected:
        return False
    real = _real_cache_path(path)
    for item in protected:
        if (real == item or real.startswith(item + os.sep) or
                item.startswith(real + os.sep)):
            return True
    return False


def _dir_size(path):
    total = 0
    if not os.path.isdir(path):
        return 0
    for dp, _dn, fn in os.walk(path):
        for f in fn:
            try:
                total += os.path.getsize(os.path.join(dp, f))
            except OSError:
                pass
    return total


def _cache_sizes():
    total = 0
    online = 0
    if not _download_dir:
        return 0, 0
    for name in _READER_CACHE_DIRS:
        size = _dir_size(os.path.join(_download_dir, name))
        total += size
        if name == _ONLINE_CACHE_DIR_NAME:
            online = size
    return total, online


def _do_cache_info(req=None):
    total, online = _cache_sizes()
    _emit({'kind': 'cacheInfo', 'bytes': total, 'onlineBytes': online})


def _do_clear_cache(req=None):
    if not _download_dir:
        _emit({'kind': 'cacheCleared', 'bytes': 0})
        return
    before, _online_before = _cache_sizes()
    protected = _library_referenced_paths()
    for name in _READER_CACHE_DIRS:
        path = os.path.join(_download_dir, name)
        if not os.path.isdir(path):
            continue
        try:
            children = list(os.listdir(path))
        except Exception:
            continue
        for child in children:
            target = os.path.join(path, child)
            if _cache_path_protected(target, protected):
                continue
            try:
                if os.path.isdir(target):
                    shutil.rmtree(target)
                elif os.path.isfile(target):
                    os.remove(target)
            except Exception:
                pass
        try:
            os.rmdir(path)
        except OSError:
            pass
    after, _online_after = _cache_sizes()
    freed = max(0, before - after)
    _emit({'kind': 'cacheCleared', 'bytes': freed})
    _log("已清除阅读缓存：{:.1f} MB".format(freed / 1048576.0), 'SUCCESS')


_STORAGE_CACHE_CATEGORIES = (
    (_COVER_DIR_NAME, 'cover', '封面缓存'),
    (_ONLINE_CACHE_DIR_NAME, 'onlineCache', '在线阅读缓存'),
    (_ZIP_CACHE_DIR_NAME, 'zipCache', 'ZIP 解包缓存'),
    (_PDF_CACHE_DIR_NAME, 'pdfCache', 'PDF 渲染缓存'),
    (_SPLIT_CACHE_DIR_NAME, 'splitCache', '长图切片缓存'),
)
_STORAGE_VISIBLE_CATEGORIES = (
    ('images', '漫画图片'),
    ('pdf', 'PDF 文件'),
    ('zip', 'ZIP 文件'),
    ('other', '其他文件'),
)
_STORAGE_CANDIDATE_LIMIT = 240


def _storage_path_stats(path):
    """返回路径内普通文件的数量和字节数；跳过符号链接。"""
    total = 0
    count = 0
    try:
        if os.path.islink(path):
            return 0, 0
        if os.path.isfile(path):
            return max(0, os.path.getsize(path)), 1
        if not os.path.isdir(path):
            return 0, 0
        for dp, dns, fns in os.walk(path, followlinks=False):
            dns[:] = [d for d in dns if not os.path.islink(os.path.join(dp, d))]
            for name in fns:
                full = os.path.join(dp, name)
                if os.path.islink(full):
                    continue
                try:
                    total += os.path.getsize(full)
                    count += 1
                except OSError:
                    pass
    except OSError:
        return total, count
    return total, count


def _storage_hash_file(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def _storage_candidate_id(kind, relative):
    value = '{}:{}'.format(kind, relative).encode('utf-8', 'replace')
    return '{}:{}'.format(kind, hashlib.sha1(value).hexdigest()[:20])


def _storage_relative(root, path):
    try:
        rel = os.path.relpath(os.path.abspath(path), os.path.abspath(root))
    except Exception:
        return ''
    if rel == os.pardir or rel.startswith(os.pardir + os.sep):
        return ''
    return rel.replace(os.sep, '/')


def _storage_target_safe(root, path):
    """确认目标仍是下载根内、非根本身、非符号链接的普通路径。"""
    try:
        root_real = os.path.realpath(root)
        target_real = os.path.realpath(path)
    except Exception:
        return False
    if target_real == root_real or not target_real.startswith(root_real + os.sep):
        return False
    if os.path.islink(path):
        return False
    return os.path.isfile(path) or os.path.isdir(path)


def _storage_scan():
    """扫描下载区、缓存和可安全清理的精确重复文件。

    返回 ``(公开报告, 候选内部映射)``。删除时不会信任 JS 传来的路径，
    只接受本函数生成的候选 ID，并在真正删除前重新扫描和校验。
    """
    root = os.path.abspath(_download_dir or '')
    totals = collections.OrderedDict(
        (key, {'key': key, 'label': label, 'bytes': 0, 'files': 0})
        for key, label in _STORAGE_VISIBLE_CATEGORIES
    )
    cache_totals = collections.OrderedDict(
        (key, {'key': key, 'label': label, 'bytes': 0, 'files': 0})
        for _name, key, label in _STORAGE_CACHE_CATEGORIES
    )
    public_candidates = []
    private_candidates = {}
    visible_files = []
    protected = _library_referenced_paths()

    cache_names = {item[0] for item in _STORAGE_CACHE_CATEGORIES}
    if root and os.path.isdir(root):
        for dp, dns, fns in os.walk(root, followlinks=False):
            if os.path.abspath(dp) == root:
                dns[:] = sorted(
                    d for d in dns
                    if d not in cache_names and not d.startswith('.')
                    and not os.path.islink(os.path.join(dp, d))
                )
            else:
                dns[:] = sorted(
                    d for d in dns
                    if not d.startswith('.')
                    and not os.path.islink(os.path.join(dp, d))
                )
            for name in sorted(fns):
                full = os.path.join(dp, name)
                if os.path.islink(full) or not os.path.isfile(full):
                    continue
                try:
                    size = max(0, os.path.getsize(full))
                except OSError:
                    continue
                ext = os.path.splitext(name)[1].lower()
                if ext in _IMAGE_EXTS:
                    bucket = 'images'
                elif ext == '.pdf':
                    bucket = 'pdf'
                elif ext == '.zip':
                    bucket = 'zip'
                else:
                    bucket = 'other'
                totals[bucket]['bytes'] += size
                totals[bucket]['files'] += 1
                if size > 0:
                    visible_files.append((full, size))

        for directory, key, label in _STORAGE_CACHE_CATEGORIES:
            base = os.path.join(root, directory)
            size, count = _storage_path_stats(base)
            cache_totals[key]['bytes'] = size
            cache_totals[key]['files'] = count
            if not os.path.isdir(base):
                continue
            try:
                children = sorted(os.listdir(base))
            except OSError:
                continue
            for child in children:
                target = os.path.join(base, child)
                if not _storage_target_safe(root, target):
                    continue
                if _cache_path_protected(target, protected):
                    continue
                child_bytes, child_files = _storage_path_stats(target)
                if child_files <= 0 or not _storage_relative(root, target):
                    continue
                relative = _storage_relative(root, target)
                cid = _storage_candidate_id('cache', relative)
                title = '{} · {}'.format(label, child)
                detail = '{} · 不在当前书架引用中'.format(relative)
                public_candidates.append({
                    'id': cid,
                    'kind': 'cache',
                    'title': title,
                    'detail': detail,
                    'bytes': child_bytes,
                    'files': child_files,
                })
                private_candidates[cid] = {
                    'kind': 'cache',
                    'path': target,
                    'relative': relative,
                    'bytes': child_bytes,
                }

        # 只对大小相同的可见文件计算 SHA-256，避免分析整套漫画时无谓读取所有页。
        by_size = collections.defaultdict(list)
        for path, size in visible_files:
            by_size[size].append(path)
        duplicate_groups = []
        for size, paths in by_size.items():
            if len(paths) < 2:
                continue
            by_hash = collections.defaultdict(list)
            for path in paths:
                try:
                    digest = _storage_hash_file(path)
                except Exception:
                    continue
                by_hash[digest].append(path)
            for digest, same in by_hash.items():
                if len(same) >= 2:
                    duplicate_groups.append((size, digest, sorted(same)))

        for size, digest, files in duplicate_groups:
            protected_files = [
                path for path in files
                if _cache_path_protected(path, protected)
            ]
            if protected_files:
                keeper = protected_files[0]
                deletable = [
                    path for path in files
                    if path != keeper and
                    not _cache_path_protected(path, protected)
                ]
            else:
                keeper = files[0]
                deletable = files[1:]
            if not deletable:
                continue
            keeper_rel = _storage_relative(root, keeper)
            for target in deletable:
                if not _storage_target_safe(root, target):
                    continue
                target_rel = _storage_relative(root, target)
                if not target_rel or target_rel == keeper_rel:
                    continue
                cid = _storage_candidate_id(
                    'duplicate', '{}|{}'.format(target_rel, keeper_rel))
                public_candidates.append({
                    'id': cid,
                    'kind': 'duplicate',
                    'title': '重复文件 · {}'.format(os.path.basename(target)),
                    'detail': '与 {} 内容完全相同；将保留该文件'.format(keeper_rel),
                    'bytes': size,
                    'files': 1,
                })
                private_candidates[cid] = {
                    'kind': 'duplicate',
                    'path': target,
                    'relative': target_rel,
                    'bytes': size,
                    'keeper': keeper,
                    'keeperRelative': keeper_rel,
                    'hash': digest,
                }

    public_candidates.sort(
        key=lambda item: (
            0 if item.get('kind') == 'duplicate' else 1,
            -int(item.get('bytes') or 0),
        )
    )
    truncated = len(public_candidates) > _STORAGE_CANDIDATE_LIMIT
    public_candidates = public_candidates[:_STORAGE_CANDIDATE_LIMIT]
    allowed_ids = {item['id'] for item in public_candidates}
    private_candidates = {
        key: value for key, value in private_candidates.items()
        if key in allowed_ids
    }

    visible_total = sum(item['bytes'] for item in totals.values())
    cache_total = sum(item['bytes'] for item in cache_totals.values())
    category_items = list(totals.values()) + list(cache_totals.values())
    device_total = 0
    device_free = 0
    if root and os.path.isdir(root):
        try:
            usage = shutil.disk_usage(root)
            device_total = int(usage.total)
            device_free = int(usage.free)
        except Exception:
            pass
    report = {
        'kind': 'storageReport',
        'downloadBytes': visible_total,
        'cacheBytes': cache_total,
        'totalBytes': visible_total + cache_total,
        'deviceTotalBytes': device_total,
        'deviceFreeBytes': device_free,
        'categories': category_items,
        'candidates': public_candidates,
        'candidateCount': len(public_candidates),
        'candidateBytes': sum(item['bytes'] for item in public_candidates),
        'truncated': truncated,
    }
    return report, private_candidates


def _do_storage_report(req=None):
    try:
        with _storage_lock:
            report, _private = _storage_scan()
        _emit(report)
    except Exception as e:
        _emit({
            'kind': 'storageError',
            'message': '存储分析失败：{}'.format(_friendly(e)),
        })


def _do_storage_cleanup(req):
    raw_ids = req.get('ids') if isinstance(req, dict) else []
    if not isinstance(raw_ids, list):
        raw_ids = []
    ids = []
    for value in raw_ids[:300]:
        value = str(value or '').strip()
        if value and value not in ids:
            ids.append(value)
    if not ids:
        _emit({
            'kind': 'storageCleaned',
            'freed': 0,
            'deleted': [],
            'failures': [],
            'message': '没有选中可清理的项目',
        })
        return
    with _lock:
        download_running = bool(_state.get('running'))
    if download_running:
        _emit({
            'kind': 'storageError',
            'message': '下载任务仍在进行，请完成或取消下载后再清理',
        })
        return

    root = os.path.abspath(_download_dir or '')
    freed = 0
    deleted = []
    failures = []
    try:
        with _storage_lock:
            _report, candidates = _storage_scan()
            if not root or not os.path.isdir(root):
                raise RuntimeError('下载目录不可访问')
            protected = _library_referenced_paths()
            for cid in ids:
                item = candidates.get(cid)
                if not item:
                    failures.append('项目已变化，请重新分析存储')
                    continue
                target = item.get('path') or ''
                relative = item.get('relative') or (
                    _storage_relative(root, target) or '未命名文件')
                if not _storage_target_safe(root, target):
                    failures.append('{}（路径已变化）'.format(relative))
                    continue
                if _cache_path_protected(target, protected):
                    failures.append('{}（仍被书架引用）'.format(relative))
                    continue
                if item.get('kind') == 'duplicate':
                    keeper = item.get('keeper') or ''
                    expected_hash = item.get('hash') or ''
                    try:
                        if not _storage_target_safe(root, keeper):
                            raise RuntimeError('保留副本已不存在')
                        if _storage_hash_file(target) != expected_hash:
                            raise RuntimeError('待删文件内容已变化')
                        if _storage_hash_file(keeper) != expected_hash:
                            raise RuntimeError('保留副本内容已变化')
                    except Exception as e:
                        failures.append('{}（{}）'.format(
                            relative, _friendly(e)))
                        continue
                before_bytes, _before_files = _storage_path_stats(target)
                try:
                    if os.path.isdir(target):
                        shutil.rmtree(target)
                    else:
                        os.remove(target)
                    if os.path.exists(target):
                        raise RuntimeError('文件仍被占用')
                except Exception as e:
                    failures.append('{}（{}）'.format(relative, _friendly(e)))
                    continue
                freed += before_bytes
                deleted.append(relative)
    except Exception as e:
        _emit({
            'kind': 'storageError',
            'message': '清理失败：{}'.format(_friendly(e)),
        })
        return

    if deleted:
        message = '已清理 {} 项，释放 {}'.format(
            len(deleted), _library_format_size(freed))
    else:
        message = '没有文件被删除'
    if failures:
        message += '；{} 项未处理'.format(len(failures))
    _emit({
        'kind': 'storageCleaned',
        'freed': freed,
        'deleted': deleted,
        'failures': failures[:20],
        'message': message,
    })
    _log(message, 'SUCCESS' if deleted else 'INFO')


def _library_format_size(num):
    try:
        value = float(num)
    except Exception:
        return '0 B'
    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
        if value < 1024 or unit == 'TB':
            if unit == 'B':
                return '{} B'.format(int(value))
            return '{:.1f} {}'.format(value, unit)
        value /= 1024.0


def _clean_reader_caches(max_age_days=7):
    """清理阅读缓存（ZIP 解包 / PDF 渲染 / 在线阅读），避免无限增长。"""
    try:
        import time as _time
        cutoff = _time.time() - max_age_days * 86400
        protected = _library_referenced_paths()
        for name in (_ZIP_CACHE_DIR_NAME, _PDF_CACHE_DIR_NAME,
                     _ONLINE_CACHE_DIR_NAME, _SPLIT_CACHE_DIR_NAME):
            base = os.path.join(_download_dir, name)
            if not os.path.isdir(base):
                continue
            for child in os.listdir(base):
                p = os.path.join(base, child)
                if _cache_path_protected(p, protected):
                    continue
                try:
                    if os.path.getmtime(p) < cutoff:
                        import shutil
                        shutil.rmtree(p, ignore_errors=True)
                except Exception:
                    continue
    except Exception:
        pass


def _extract_zip_images(zip_path, aid):
    """把 ZIP 内图片有界地解到 .zipcache，返回本地绝对路径列表。"""
    import zipfile
    import hashlib
    safe_aid = re.sub(r'[^0-9A-Za-z_-]', '_', str(aid or ''))[:48]
    if not safe_aid:
        safe_aid = 'local'
    try:
        stamp = '{}|{}|{}'.format(zip_path, os.path.getsize(zip_path),
                                  os.path.getmtime(zip_path))
    except Exception:
        stamp = zip_path
    tag = hashlib.md5(stamp.encode('utf-8')).hexdigest()[:10]
    out_name = '{}_{}'.format(safe_aid, tag)
    out_dir = _safe_cache_directory(_ZIP_CACHE_DIR_NAME, out_name)

    existing = []
    if os.path.isdir(out_dir):
        for fn in sorted(os.listdir(out_dir)):
            p = os.path.join(out_dir, fn)
            if (not os.path.islink(p) and os.path.isfile(p) and
                    fn.lower().endswith(_IMAGE_EXTS)):
                existing.append(p)
    if existing:
        return existing

    cache_root = _safe_cache_directory(_ZIP_CACHE_DIR_NAME)
    staging = tempfile.mkdtemp(prefix='.extract-', dir=cache_root)
    extracted = []
    total_bytes = 0
    image_count = 0
    try:
        with zipfile.ZipFile(zip_path) as z:
            entries = z.infolist()
            if len(entries) > _ZIP_LIMITS['entries']:
                raise ValueError('ZIP 文件条目过多')
            for info in entries:
                name = info.filename.replace('\\', '/')
                if name.endswith('/'):
                    continue
                ext = os.path.splitext(name)[1].lower()
                if ext not in _IMAGE_EXTS:
                    continue
                image_count += 1
                if image_count > _ZIP_LIMITS['images']:
                    raise ValueError('ZIP 内图片数量超过限制')
                if info.flag_bits & 0x1:
                    raise ValueError('不支持加密的图片 ZIP')
                if info.compress_type not in (
                        zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                    raise ValueError('ZIP 使用了不受支持的压缩方式')
                if (info.file_size < 0 or
                        info.file_size > _ZIP_LIMITS['image_bytes'] or
                        total_bytes + info.file_size >
                        _ZIP_LIMITS['total_bytes']):
                    raise ValueError('ZIP 图片内容超过安全大小限制')

                dst = os.path.join(staging, '{:04d}{}'.format(
                    image_count, ext))
                copied = 0
                with z.open(info) as src, open(dst, 'wb') as fd:
                    while True:
                        remaining = min(
                            _ZIP_LIMITS['image_bytes'] - copied,
                            _ZIP_LIMITS['total_bytes'] - total_bytes,
                        )
                        if remaining <= 0:
                            raise ValueError('ZIP 图片内容超过安全大小限制')
                        chunk = src.read(min(1024 * 256, remaining + 1))
                        if not chunk:
                            break
                        copied += len(chunk)
                        total_bytes += len(chunk)
                        if (copied > _ZIP_LIMITS['image_bytes'] or
                                total_bytes > _ZIP_LIMITS['total_bytes']):
                            raise ValueError('ZIP 图片内容超过安全大小限制')
                        fd.write(chunk)

                # Header validation avoids handing decompression bombs to the
                # WebView image decoder.
                from PIL import Image
                try:
                    with Image.open(dst) as im:
                        width, height = im.size
                        if (width <= 0 or height <= 0 or
                                width > _IMAGE_LIMITS['width'] or
                                height > _IMAGE_LIMITS['height'] or
                                width * height > _IMAGE_LIMITS['pixels']):
                            raise ValueError('ZIP 内图片尺寸超过限制')
                        im.verify()
                except ValueError:
                    raise
                except Exception:
                    raise ValueError('ZIP 内包含损坏或不支持的图片')
                extracted.append(dst)

        if not extracted:
            raise ValueError('ZIP 内没有图片')
        # Publish only after every entry has passed size and image checks.
        if os.path.lexists(out_dir):
            if os.path.islink(out_dir) or not os.path.isdir(out_dir):
                raise RuntimeError('缓存路径包含不安全的链接')
            shutil.rmtree(out_dir)
        os.replace(staging, out_dir)
        staging = ''
        return [os.path.join(out_dir, os.path.basename(path))
                for path in extracted]
    finally:
        if staging and os.path.isdir(staging):
            shutil.rmtree(staging, ignore_errors=True)


def _split_long_image(path, out_dir):
    """把超长条图切成屏幕大小的单页（写入 out_dir）；普通页原样返回。"""
    try:
        from PIL import Image
        with Image.open(path) as im:
            w, h = im.size
        if h <= w * 2.2:
            return [path]
        import hashlib
        chunk_h = max(1, int(w * 1.7))
        base = os.path.splitext(os.path.basename(path))[0][:36]
        tag = hashlib.md5(
            (path + '|' + str(os.path.getmtime(path))).encode('utf-8')
        ).hexdigest()[:8]
        out = []
        with Image.open(path) as im:
            im = im.convert('RGB')
            count = (h + chunk_h - 1) // chunk_h
            for i in range(count):
                top = i * chunk_h
                bottom = min(h, top + chunk_h)
                crop = im.crop((0, top, w, bottom))
                p = os.path.join(out_dir, '{}__{}_p{:02d}.jpg'.format(
                    base, tag, i + 1))
                crop.save(p, quality=90)
                out.append(p)
        return out or [path]
    except Exception:
        return [path]



def _reader_images(images, split_long=True):
    if not split_long:
        return list(images)
    out_dir = os.path.join(_download_dir, _SPLIT_CACHE_DIR_NAME)
    try:
        os.makedirs(out_dir, exist_ok=True)
    except Exception:
        out_dir = _download_dir
    out = []
    for p in images:
        out.extend(_split_long_image(p, out_dir))
    return out


_LONG_IMAGE_RATIO = 2.2


def _has_long_image(images):
    """任一图片高度超过宽度 2.2 倍即视为长条图（只读文件头，成本很低）。"""
    try:
        from PIL import Image
    except Exception:
        return False
    for p in images:
        try:
            with Image.open(p) as im:
                w, h = im.size
            if w and h > w * _LONG_IMAGE_RATIO:
                return True
        except Exception:
            continue
    return False


def _reader_plan(images, svc):
    """返回 (图片列表, 显示方式)。

    长图 → 原图 + scroll：前端连续上下滑动，符合看长图/PDF 的习惯；
    普通逐页图片 → paged。只有用户关掉 long_scroll 时才沿用旧的长图切页。
    """
    images = list(images)
    long_scroll = bool(svc.config.get('long_scroll', True))
    if long_scroll and _has_long_image(images):
        return images, 'scroll'
    if not long_scroll and svc.config.get('split_long', True):
        return _reader_images(images, True), 'paged'
    return images, 'paged'


def _image_payload(paths):
    payload = []
    for p in paths:
        url = _url_of(p)
        if url:
            payload.append({'url': url, 'name': os.path.basename(p)})
    return payload



def _online_photo_images(base_dir):
    """列出在线阅读缓存目录中的图片（按文件名排序）。"""
    images = []
    if os.path.isdir(base_dir):
        for dp, _dn, fn in os.walk(base_dir):
            for f in fn:
                if f.lower().endswith(_IMAGE_EXTS):
                    images.append(os.path.join(dp, f))
    images.sort()
    return images


def _online_page_index(filename):
    """从缓存文件名解析页码（00001.webp → 0）；解析失败返回 None。"""
    m = re.match(r'^0*(\d+)', os.path.basename(filename))
    if not m:
        return None
    try:
        return int(m.group(1)) - 1
    except Exception:
        return None


def _online_album_images(album_id):
    """列出某本子在线缓存的全部图片（按章节目录 + 页码排序，去重）。

    旧版本可能给同一页留下 .webp 和 .jpg 两份文件；这里按
    (章节目录, 页码) 去重，避免把重复文件误判成「整本已缓存」。
    """
    base = os.path.join(_download_dir, _ONLINE_CACHE_DIR_NAME,
                        str(album_id))
    files = _online_photo_images(base)
    files.sort(key=lambda p: (
        0 if p.lower().endswith(('.jpg', '.jpeg', '.png')) else 1, p))
    by_page = {}
    for path in files:
        index = _online_page_index(path)
        if index is None:
            continue
        key = (os.path.dirname(path), index)
        if key not in by_page:
            by_page[key] = path

    def sort_key(item):
        chapter = os.path.basename(item[0][0])
        try:
            chapter_key = (0, int(chapter))
        except (TypeError, ValueError):
            chapter_key = (1, chapter)
        return chapter_key, item[0][1]

    ordered = sorted(by_page.items(), key=sort_key)
    return [path for _key, path in ordered]


def _seed_download_from_online_cache(photo, option, save_dir=None):
    """把在线阅读缓存复制到 jmcomic 的正式下载路径。

    jmcomic 默认按目标文件是否已存在跳过网络下载。复制成功后再交给原
    downloader，既能复用已看过的图片，也继续生成 PDF/ZIP、封面与元数据。
    """
    if photo is None or option is None or not _download_dir:
        return 0
    aid = _ascii_numeric_id(getattr(photo, 'album_id', ''))
    pid = _ascii_numeric_id(getattr(photo, 'photo_id', ''))
    if not aid or not pid:
        return 0
    cache_dir = os.path.join(
        _download_dir, _ONLINE_CACHE_DIR_NAME, aid, pid)
    cached = _online_photo_images(cache_dir)
    if not cached:
        return 0
    by_index = {}
    for path in cached:
        index = _online_page_index(path)
        if index is not None:
            by_index.setdefault(index, []).append(path)
    if not by_index and len(cached):
        # 旧缓存文件名不符合页码约定时，仅在总数吻合时按排序复用。
        try:
            if len(cached) == len(photo):
                by_index = {i: [path] for i, path in enumerate(cached)}
        except Exception:
            by_index = {}
    reused = 0
    try:
        images = list(photo)
    except Exception:
        images = []
    for index, image in enumerate(images):
        candidates = by_index.get(index) or []
        if not candidates:
            continue
        try:
            destination = option.decide_image_filepath(image)
        except Exception:
            continue
        if not destination:
            continue
        if os.path.isfile(destination) and os.path.getsize(destination) > 0:
            reused += 1
            continue
        dst_ext = os.path.splitext(destination)[1].lower()
        source = None
        for candidate in candidates:
            src_ext = os.path.splitext(candidate)[1].lower()
            same = src_ext == dst_ext or {
                src_ext, dst_ext
            } == {'.jpg', '.jpeg'}
            if same and os.path.isfile(candidate):
                source = candidate
                break
        if not source:
            continue
        try:
            os.makedirs(os.path.dirname(destination), exist_ok=True)
            shutil.copy2(source, destination)
            reused += 1
        except Exception:
            continue
    if reused:
        _log("复用在线阅读缓存：JM{} 章节 {} 共 {} 页".format(
            aid, pid, reused), 'INFO')
    return reused


class _OnlinePhotoStream:
    """在线章节逐页下载器：写入 .online 缓存，并增量推送 onlinePage 事件。

    下载线程只做文件 I/O 和 _emit（Kotlin 会切回主线程），不碰 UI 对象。
    同一章节的下载流由 seq 标识；新请求/关闭画廊会 set 掉 stop 事件。
    """

    def __init__(self, client, photo, base_dir, seq, stop_event, workers=2):
        self.client = client
        self.photo = photo
        self.base = base_dir
        self.seq = int(seq or 0)
        self.stop = stop_event
        page_arr = getattr(photo, 'page_arr', None) or []
        self.total = len(page_arr)
        if self.total <= 0:
            raise RuntimeError('章节没有可显示的图片')
        self._lock = threading.Lock()
        self._cv = threading.Condition(self._lock)
        self._paths = {}
        self._errors = {}
        self._queue = collections.deque()
        self._scheduled = set()
        self._inflight = set()
        self._threads = []
        self._workers = max(1, min(int(workers or 2), 4))
        self._done_emitted = False
        self._error_logs = 0
        self._scan_cache()

    def _scan_cache(self):
        files = _online_photo_images(self.base)
        # 同一页若残留多种格式（旧版 .webp + 新版 .jpg），优先可编码格式。
        files.sort(key=lambda p: (
            0 if p.lower().endswith(('.jpg', '.jpeg', '.png')) else 1, p))
        by_index = {}
        for p in files:
            idx = _online_page_index(p)
            if idx is not None and 0 <= idx < self.total and idx not in by_index:
                by_index[idx] = p
        # 旧缓存可能不是 00001 这种命名：数量刚好对得上时按排序兜底
        if not by_index and files and len(files) == self.total:
            for idx, p in enumerate(files):
                by_index[idx] = p
        with self._lock:
            self._paths.update(by_index)

    def ready_pages(self):
        with self._lock:
            return sorted(self._paths.items())

    @staticmethod
    def _suffix(image):
        """在线缓存图片的扩展名：跟随下载配置，绝不用 .webp。

        Android(Chaquopy) 的 Pillow 没有 WebP 编码器；原图 URL 是 .webp 时，
        旧逻辑会按源后缀把解密后的图保存成 .webp，必然失败，最后被包装成
        「章节图片下载失败，请检查网络后重试」——看起来像网络错误，日志里
        又什么都没有。这里统一改走用户配置的格式（.jpg/.png/.gif）。
        """
        configured = ''
        try:
            configured = str(_service.config.get('image_suffix') or '')
        except Exception:
            configured = ''
        suffix = configured or '.jpg'
        if not suffix.startswith('.'):
            suffix = '.' + suffix
        suffix = suffix.lower()
        if suffix == '.webp':
            suffix = '.jpg'
        # The suffix becomes part of a filename. Never let a config value
        # inject separators or arbitrary extensions into the cache path.
        return suffix if suffix in _IMAGE_EXTS else '.jpg'

    def _download_one(self, index):
        image = self.photo.create_image_detail(index)
        path = os.path.join(
            self.base, '{:05d}{}'.format(index + 1, self._suffix(image)))
        try:
            self.client.download_by_image_detail(image, path,
                                                 decode_image=True)
        except Exception:
            # 兜底：配置里若是当前 Pillow 不支持的编码格式，改用 jpg 再存一次。
            fallback = os.path.join(
                self.base, '{:05d}.jpg'.format(index + 1))
            if os.path.abspath(fallback) == os.path.abspath(path):
                raise
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except Exception:
                pass
            self.client.download_by_image_detail(image, fallback,
                                                 decode_image=True)
            path = fallback
        if not os.path.isfile(path) or os.path.getsize(path) <= 0:
            raise RuntimeError('图片下载失败或文件为空')
        return path

    def download_now(self, index):
        """同步下载一页（首屏用），结果记入 paths/errors。"""
        try:
            index = int(index)
        except Exception:
            return None
        if index < 0 or index >= self.total:
            return None
        with self._lock:
            existing = self._paths.get(index)
        if existing and os.path.isfile(existing):
            return existing
        error = None
        path = None
        for attempt in range(2):
            if self.stop.is_set():
                break
            try:
                path = self._download_one(index)
                error = None
                break
            except Exception as e:
                error = e
                path = None
                if self.stop.is_set():
                    break
                time.sleep(0.35 * (attempt + 1))
        with self._lock:
            if error is None and path:
                self._paths[index] = path
                self._errors.pop(index, None)
            elif error is not None:
                self._errors[index] = str(error) or '加载失败'
        if error is not None:
            raise error
        return path

    def start(self, priority=0):
        try:
            priority = int(priority)
        except Exception:
            priority = 0
        order = []
        if 0 <= priority < self.total:
            order.append(priority)
        order.extend(i for i in range(self.total) if i != priority)
        with self._cv:
            if self.stop.is_set():
                return
            for i in order:
                if i in self._paths or i in self._scheduled:
                    continue
                self._queue.append(i)
                self._scheduled.add(i)
            self._cv.notify_all()
            all_ready = len(self._paths) >= self.total
        if all_ready:
            with self._cv:
                if not self._done_emitted:
                    self._done_emitted = True
                    _emit({'kind': 'onlineDone', 'seq': self.seq,
                           'loaded': len(self._paths), 'failed': 0,
                           'total': self.total})
            return
        for i in range(self._workers):
            t = threading.Thread(
                target=self._worker,
                name='jm-online-{}'.format(i + 1), daemon=True)
            t.start()
            self._threads.append(t)

    def request(self, index):
        """把某页提到队首；失败页也会清除错误后重试。"""
        try:
            index = int(index)
        except Exception:
            return
        with self._cv:
            if self.stop.is_set():
                return
            if index < 0 or index >= self.total:
                return
            if index in self._paths or index in self._inflight:
                return
            self._errors.pop(index, None)
            if index in self._scheduled:
                try:
                    self._queue.remove(index)
                except ValueError:
                    pass
            else:
                self._scheduled.add(index)
            self._queue.appendleft(index)
            self._cv.notify()
        self._ensure_worker()

    def _ensure_worker(self):
        """所有 worker 都退出后，重试请求要能重新拉一个起来。"""
        with self._cv:
            if self.stop.is_set():
                return
            if any(t.is_alive() for t in self._threads):
                return
            t = threading.Thread(
                target=self._worker,
                name='jm-online-retry', daemon=True)
            t.start()
            self._threads.append(t)

    def cancel(self):
        try:
            self.stop.set()
        except Exception:
            pass
        with self._cv:
            self._cv.notify_all()

    def _worker(self):
        while True:
            with self._cv:
                while not self._queue and not self.stop.is_set():
                    self._cv.wait(0.5)
                if self.stop.is_set():
                    return
                index = self._queue.popleft()
                self._inflight.add(index)
            error = None
            path = None
            for attempt in range(2):
                if self.stop.is_set():
                    break
                try:
                    with self._lock:
                        existing = self._paths.get(index)
                    if existing and os.path.isfile(existing):
                        path = existing
                    else:
                        path = self._download_one(index)
                    error = None
                    break
                except Exception as e:
                    error = e
                    path = None
                    if self.stop.is_set():
                        break
                    time.sleep(0.4 * (attempt + 1))
            with self._cv:
                self._inflight.discard(index)
                if error is None and path:
                    self._paths[index] = path
                    self._errors.pop(index, None)
                elif not self.stop.is_set():
                    self._errors[index] = (
                        str(error) if error is not None else '加载失败')
                loaded = len(self._paths)
                failed = len(self._errors)
                done = (loaded + failed) >= self.total
                emit_done = done and not self._done_emitted
                if emit_done:
                    self._done_emitted = True
                    self._cv.notify_all()
                # 页级失败也要进 App 日志：只弹一次 toast 的话，用户回到
                # 日志页完全看不到失败原因。
                log_error = None
                if error is not None and self._error_logs < 3:
                    self._error_logs += 1
                    log_error = error
            if log_error is not None:
                _log("在线阅读：第 {} 页加载失败：{}: {}".format(
                    index + 1, log_error.__class__.__name__, log_error),
                    'WARN')
            if self.stop.is_set():
                return
            if error is None and path:
                url = _url_of(path)
                if url:
                    _emit({
                        'kind': 'onlinePage',
                        'seq': self.seq,
                        'pageIndex': index,
                        'image': {'url': url,
                                  'name': os.path.basename(path)},
                        'loaded': loaded, 'failed': failed,
                        'total': self.total,
                    })
                else:
                    _emit({
                        'kind': 'onlinePageError',
                        'seq': self.seq,
                        'pageIndex': index,
                        'message': '图片路径不在下载目录内',
                        'loaded': loaded, 'failed': failed,
                        'total': self.total,
                    })
            else:
                _emit({
                    'kind': 'onlinePageError',
                    'seq': self.seq,
                    'pageIndex': index,
                    'message': (str(error) if error is not None
                                else '加载失败'),
                    'loaded': loaded, 'failed': failed,
                    'total': self.total,
                })
            if emit_done:
                _emit({'kind': 'onlineDone', 'seq': self.seq,
                       'loaded': loaded, 'failed': failed,
                       'total': self.total})
                # 不 return：保持 worker 等待，失败页仍可通过 request() 重试
                continue


def _stop_online_stream(seq=None):
    """停掉当前在线阅读流；seq 为空表示无条件停。"""
    global _online_state
    with _online_lock:
        state = _online_state
        if state is not None and (
                seq is None or int(seq) == int(state.get('seq') or 0)):
            _online_state = None
        else:
            state = None
    if state is not None:
        try:
            state['stop'].set()
        except Exception:
            pass
        stream = state.get('stream')
        if stream is not None:
            try:
                stream.cancel()
            except Exception:
                pass


def _online_photo_detail(client, photo_id):
    """取章节详情；不重复拉整本 album，减少一次网络请求和失败面。"""
    try:
        return client.get_photo_detail(photo_id, fetch_album=False)
    except TypeError:
        # 老版本 jmcomic 没有 fetch_album 参数
        return client.get_photo_detail(photo_id)


def _retry_online(desc, func, attempts=2, delay=0.6):
    """在线读书的元数据请求重试：失败原因写进 App 日志，最后一并抛出。"""
    attempts = max(1, int(attempts or 1))
    last_error = None
    for attempt in range(attempts):
        try:
            return func()
        except Exception as e:
            last_error = e
            if attempt + 1 < attempts:
                _log("在线阅读：{}失败（{}/{}），{:.1f}s 后重试：{}: {}".format(
                    desc, attempt + 1, attempts, delay,
                    e.__class__.__name__, e), 'WARN')
                time.sleep(delay)
            else:
                _log("在线阅读：{}失败：{}: {}".format(
                    desc, e.__class__.__name__, e), 'WARN')
    raise last_error


def _do_online_read(req):
    """在线阅读：立即建立画廊数据，逐页下载并增量推送。"""
    global _online_state, _online_seq_counter
    aid = str(req.get('id') or '').strip()
    if not aid:
        _emit({'kind': 'error', 'message': '缺少本子 ID'})
        return
    aid = _ascii_numeric_id(aid)
    if not aid:
        _emit({'kind': 'error', 'message': '无效的本子 ID'})
        return
    try:
        seq = int(req.get('seq') or 0)
    except Exception:
        seq = 0
    if seq <= 0:
        with _online_lock:
            _online_seq_counter += 1
            seq = _online_seq_counter

    # 新请求先停掉上一章的流；迟到的页事件会因 seq 不匹配被前端丢弃。
    _stop_online_stream()
    # 元数据请求期间就登记 stop，用户这时关掉画廊也能取消。
    stop = threading.Event()
    with _online_lock:
        _online_state = {'seq': seq, 'stop': stop, 'stream': None}

    try:
        photo_index = max(0, int(req.get('photoIndex') or 0))
    except Exception:
        photo_index = 0
    resume = bool(req.get('resume'))
    source_scope = None
    saved_progress = None
    if resume:
        # 在线看完后下载、或先本地后又在线看：取最新的一份进度。
        source_scope, saved_progress = _pick_progress(aid, 'online')
    resumed = False
    _log("在线阅读：请求 JM{}（第 {} 章，resume={}）".format(
        aid, photo_index + 1, 'yes' if resume else 'no'))

    try:
        svc = _require_service()
        _remember_history(
            svc, aid,
            title=req.get('title') or req.get('albumTitle') or '',
            authors=req.get('authors') or [],
            tags=req.get('tags') or [],
            source='online',
        )
        client = _retry_online('初始化 jmcomic 客户端', svc.build_client)
        album = _retry_online(
            '获取本子详情', lambda: client.get_album_detail(aid))
        photos = list(album)
        if not photos:
            raise RuntimeError('该本子没有章节')
        local_chapter = None
        if resume and saved_progress:
            if source_scope == 'online':
                try:
                    saved_chapter = int(saved_progress.get('chapter') or 0)
                except Exception:
                    saved_chapter = 0
                if 0 <= saved_chapter < len(photos):
                    photo_index = saved_chapter
                    try:
                        resumed = (saved_chapter > 0 or
                                   int(saved_progress.get('index') or 0) > 0)
                    except Exception:
                        resumed = saved_chapter > 0
            else:
                # 本地整本是按章节顺序摊平的。用书架里每个章节目录的
                # 图片数量把整本页码换算回「第几章第几页」，在线恢复
                # 多章节本子时才不会从第 1 章开头开始。
                try:
                    flat_index = max(
                        0, int(saved_progress.get('index') or 0))
                except Exception:
                    flat_index = 0
                counts = _chapter_image_counts(aid)
                if counts and flat_index > 0:
                    offset = 0
                    for chapter_no, count in enumerate(counts):
                        if count <= 0:
                            continue
                        if flat_index < offset + count:
                            local_chapter = chapter_no
                            saved_progress = dict(saved_progress)
                            saved_progress['index'] = flat_index - offset
                            break
                        offset += count
                if local_chapter is not None and local_chapter < len(photos):
                    photo_index = local_chapter
                try:
                    resumed = flat_index > 0
                except Exception:
                    resumed = False
        if photo_index >= len(photos):
            photo_index = len(photos) - 1

        photo = photos[photo_index]
        photo_id = str(getattr(photo, 'photo_id', '') or photo_index)
        photo_id = _ascii_numeric_id(photo_id)
        if not photo_id:
            raise ValueError('章节 ID 无效，无法建立阅读缓存')
        base = _safe_cache_directory(
            _ONLINE_CACHE_DIR_NAME, aid, photo_id)
        photo_detail = _retry_online(
            '获取章节详情',
            lambda: _online_photo_detail(client, photo_id))
        total = len(getattr(photo_detail, 'page_arr', None) or [])
        if total <= 0:
            # 有些镜像（2026-11-29 实测 www.cdnutc.cc）会返回字段齐全、
            # images 为空的章节，jmcomic 视为成功；先把坏镜像隔离再换域名。
            _log("在线阅读：章节详情为 0 页，尝试切换镜像域名", 'WARN')
            client, photo_detail, used_domain = \
                svc.get_photo_detail_with_failover(
                    client, photo_id, initial_photo=photo_detail,
                    on_log=lambda msg, level='WARN': _log(msg, level))
            total = len(getattr(photo_detail, 'page_arr', None) or [])
            if total > 0 and used_domain:
                _log("在线阅读：已切换镜像 {}".format(used_domain), 'INFO')
        if total <= 0:
            raise RuntimeError(
                '章节没有可显示的图片（所有镜像都返回空章节，请稍后重试）')

        # 只有进度属于当前章节时才回传给前端，否则会把上一章的页码
        # 应用到新章节上（表现为切章后莫名跳到第 N 页）。本地整本进度
        # 没有章节概念，只在恢复第 1 章时使用。
        progress = None
        if resume and saved_progress:
            if source_scope == 'online':
                try:
                    progress_chapter = int(
                        saved_progress.get('chapter') or 0)
                except Exception:
                    progress_chapter = 0
                if progress_chapter == photo_index:
                    progress = dict(saved_progress)
                    progress['source_scope'] = 'online'
            elif local_chapter == photo_index or (
                    local_chapter is None and photo_index == 0):
                progress = _local_to_online_progress(saved_progress, total)
                if progress is not None:
                    progress['chapter'] = photo_index
                    progress['source_scope'] = 'local'

        start_index = 0
        if progress is not None:
            try:
                start_index = max(0, int(progress.get('index') or 0))
            except Exception:
                start_index = 0
            if start_index >= total:
                start_index = total - 1
            progress['index'] = start_index
            progress['chapter_total'] = total

        _log("在线阅读：JM{} 第 {}/{} 章，共 {} 页".format(
            aid, photo_index + 1, len(photos), total))

        stream = _OnlinePhotoStream(client, photo_detail, base, seq, stop)
        # 把 pending 状态换成真正的 stream；若已被新请求接管则放弃。
        with _online_lock:
            current = _online_state
            taken_over = (current is not None and
                          int(current.get('seq') or 0) != seq)
            if not taken_over:
                _online_state = {
                    'seq': seq, 'stop': stop, 'stream': stream,
                }
        if taken_over:
            try:
                stream.cancel()
            except Exception:
                pass
            return
        if stop.is_set():
            _stop_online_stream(seq)
            return

        # 首屏必须有一页能显示：优先同步下载要恢复的那页，失败再试第一页。
        # 两个都失败时把真实异常带出来，不再统一甩给「网络」。
        ready = dict(stream.ready_pages())
        first_errors = []
        if start_index not in ready:
            try:
                stream.download_now(start_index)
            except Exception as e:
                first_errors.append('第 {} 页：{}: {}'.format(
                    start_index + 1, e.__class__.__name__, e))
                if start_index != 0:
                    try:
                        stream.download_now(0)
                    except Exception as e2:
                        first_errors.append('第 1 页：{}: {}'.format(
                            e2.__class__.__name__, e2))
        ready = dict(stream.ready_pages())
        if stop.is_set():
            _stop_online_stream(seq)
            return
        if not ready:
            detail = '；'.join(first_errors) if first_errors else '未知原因'
            raise RuntimeError('章节图片下载失败（{}）'.format(detail))
        if first_errors:
            _log("在线阅读：首屏部分页加载失败：{}".format(
                '；'.join(first_errors)), 'WARN')

        display = 'paged'
        try:
            first_path = ready.get(start_index) or ready[sorted(ready)[0]]
            if bool(svc.config.get('long_scroll', True)) and \
                    _has_long_image([first_path]):
                display = 'scroll'
        except Exception:
            display = 'paged'

        # 同一份进度要按实际显示方式调整：滚动模式靠 scrollRatio 定位，
        # 翻页模式靠 index。在线阅读进度此前只存了 index，长图滚动时会
        # 从顶部开始；这里补一个比例。
        if progress is not None:
            progress['mode'] = display
            if display == 'scroll':
                try:
                    ratio = float(progress.get('scrollRatio'))
                except (TypeError, ValueError):
                    ratio = None
                if ratio is None and total > 1:
                    ratio = start_index / float(total - 1)
                if ratio is not None:
                    progress['scrollRatio'] = max(0.0, min(1.0, ratio))
            else:
                progress['scrollRatio'] = None

        images = []
        for idx in sorted(ready):
            url = _url_of(ready[idx])
            if url:
                images.append({
                    'url': url,
                    'name': os.path.basename(ready[idx]),
                    'pageIndex': idx,
                })
        if not images:
            raise RuntimeError('章节图片不在下载目录内')

        if stop.is_set():
            _stop_online_stream(seq)
            return
        _emit({
            'kind': 'onlineImages',
            'seq': seq,
            'id': aid,
            'title': str(getattr(album, 'title', '') or aid),
            'chapterTitle': str(getattr(photo_detail, 'name', '') or ''),
            'photoIndex': photo_index,
            'photoCount': len(photos),
            'display': display,
            'totalPages': total,
            'images': images,
            'progress': progress,
            'resumed': resumed,
        })
        _log("在线阅读：{} 第 {}/{} 章，共 {} 页，首屏就绪（已缓存 {} 页）".format(
            aid, photo_index + 1, len(photos), total, len(ready)))
        stream.start(priority=start_index)
    except Exception as e:
        _stop_online_stream(seq)
        try:
            _log("在线阅读失败：{}: {}\n{}".format(
                e.__class__.__name__, e, traceback.format_exc()), 'ERROR')
        except Exception:
            pass
        _emit({
            'kind': 'onlineError',
            'seq': seq,
            'message': '在线阅读失败：{}'.format(e),
            'detail': str(e),
        })


def _do_online_page_request(req):
    """前端翻到未下载页时，把该页提到下载队首。"""
    try:
        seq = int(req.get('seq') or 0)
        page_index = int(req.get('pageIndex') or 0)
    except Exception:
        return
    with _online_lock:
        state = _online_state
        if state is None:
            return
        if seq and int(state.get('seq') or 0) != seq:
            return
        stream = state.get('stream')
    if stream is not None:
        stream.request(page_index)


def _do_online_cancel(req):
    """关闭画廊 / 切走时停掉后台逐页下载。"""
    try:
        seq = int(req.get('seq') or 0)
    except Exception:
        seq = 0
    _stop_online_stream(seq or None)


def _do_library_view(req):
    lib = _require_library()
    svc = _require_service()
    aid = str(req.get('id') or '')
    try:
        request_seq = int(req.get('seq') or 0)
    except Exception:
        request_seq = 0
    entry = lib.get(aid)
    if entry is None:
        _emit({'kind': 'error', 'message': '书架中没有这个本子：{}'.format(aid)})
        return

    images = lib.image_files(aid)
    if images:
        images, display = _reader_plan(images, svc)
        # 在线看完再下载时，进度只存在于 online 作用域；这里按本子合并，
        # 打开本地本子也能回到上次看过的页（在线章节页会换算成整本页码）。
        progress = _progress_for_display(aid, 'local', display, len(images))
        payload = _image_payload(images)
        if payload:
            _remember_library_history(entry)
            _emit({'kind': 'libraryImages', 'id': aid,
                   'title': entry.get('title') or aid,
                   'display': display, 'images': payload,
                   'progress': progress, 'seq': request_seq})
            return

    primary = lib.primary_file(aid)
    if primary:
        ext = os.path.splitext(primary)[1].lower()
        url = _url_of(primary)
        if ext in _IMAGE_EXTS and url:
            parts, display = _reader_plan([primary], svc)
            progress = _progress_for_display(aid, 'local', display,
                                             len(parts))
            payload = _image_payload(parts)
            if payload:
                _remember_library_history(entry)
                _emit({'kind': 'libraryImages', 'id': aid,
                       'title': entry.get('title') or aid,
                       'display': display, 'images': payload,
                       'progress': progress, 'seq': request_seq})
                return
        rel = _rel_to_download(primary)
        if rel:
            title = entry.get('title') or aid
            if ext == '.zip':
                # 手机端不再交给 WPS：解包到 .zipcache，内置画廊阅读
                _log("正在解包 ZIP：{}".format(os.path.basename(primary)))
                try:
                    zip_images = _extract_zip_images(primary, aid)
                except Exception as e:
                    _emit({'kind': 'error',
                           'message': 'ZIP 解包失败：{}'.format(e)})
                    return
                zip_images, display = _reader_plan(zip_images, svc)
                progress = _progress_for_display(aid, 'local', display,
                                                 len(zip_images))
                payload = _image_payload(zip_images)
                if not payload:
                    _emit({'kind': 'error', 'message': 'ZIP 内没有图片'})
                    return
                _remember_library_history(entry)
                _emit({'kind': 'libraryImages', 'id': aid,
                       'title': title, 'display': display,
                       'images': payload, 'progress': progress,
                       'seq': request_seq})
                return
            if ext == '.pdf':
                # 在线阅读已经把这本子的图片缓存在 .online 里。如果缓存完整，
                # 直接按图片打开，跳过 PDF → PNG 的整本渲染（用户在线看完
                # 再下载后，不必再看一次「正在渲染 PDF…」）。
                try:
                    pdf_total = int(entry.get('page_count') or 0)
                except Exception:
                    pdf_total = 0
                cached_images = _online_album_images(aid)
                if pdf_total > 0 and len(cached_images) >= pdf_total:
                    cached_images, display = _reader_plan(cached_images, svc)
                    cached_progress = _progress_for_display(
                        aid, 'local', display, len(cached_images))
                    payload = _image_payload(cached_images)
                    if payload:
                        _remember_library_history(entry)
                        _log("在线阅读缓存已完整（{} 页），跳过 PDF 渲染：{}".format(
                            len(cached_images), os.path.basename(primary)))
                        _emit({'kind': 'libraryImages', 'id': aid,
                               'title': title, 'display': display,
                               'images': payload,
                               'progress': cached_progress,
                               'seq': request_seq})
                        return
                # Kotlin PdfRenderer 渲染成逐页 PNG 后回推 libraryImages。
                # 进度一并透传：早期版本在这里丢掉了 progress，PDF 永远从
                # 第 1 页开始，看起来就像「重新渲染」。
                progress = _progress_for_display(
                    aid, 'local', 'scroll', pdf_total)
                _remember_library_history(entry)
                _log("正在渲染 PDF：{}".format(os.path.basename(primary)))
                _emit({'kind': 'renderPdf', 'path': rel, 'title': title,
                       'id': aid, 'display': 'scroll',
                       'progress': progress, 'seq': request_seq})
                return
            # 其他格式仍交给系统（如 7z，当前构建不支持）
            _remember_library_history(entry)
            _emit({'kind': 'openFile', 'path': rel})
            return

    _emit({'kind': 'error', 'message': '本子 {} 没有可观看的文件'.format(aid)})


def _do_library_open(req):
    """用系统应用打开条目的主要导出文件（PDF/ZIP/长图）。"""
    lib = _require_library()
    aid = str(req.get('id') or '')
    primary = lib.primary_file(aid)
    if not primary:
        _emit({'kind': 'error', 'message': '本子 {} 没有导出文件'.format(aid)})
        return
    rel = _rel_to_download(primary)
    if not rel:
        _emit({'kind': 'error', 'message': '文件不在下载目录内，无法打开'})
        return
    try:
        _remember_library_history(lib.get(aid) or {'id': aid})
    except Exception:
        pass
    _emit({'kind': 'openFile', 'path': rel})


def _do_library_delete(req):
    lib = _require_library()
    aid = str(req.get('id') or '')
    ok, message = lib.delete(aid)
    _emit({'kind': 'libraryDeleted', 'id': aid, 'ok': ok, 'message': message})
    _log(message, 'SUCCESS' if ok else 'ERROR')
    if ok:
        _mark_feed_dirty()
        _emit({'kind': 'libraryChanged'})


def _do_library_delete_many(req):
    """书架批量管理：一次删除多个本子并回推汇总结果。"""
    lib = _require_library()
    ids = req.get('ids') or []
    deleted, failures, message = lib.delete_many(ids)
    _emit({
        'kind': 'libraryDeletedMany',
        'deleted': deleted,
        'failures': failures,
        'message': message,
    })
    level = 'SUCCESS' if deleted and not failures else ('WARN' if deleted else 'ERROR')
    _log(message, level)
    if deleted:
        _mark_feed_dirty()
        _emit({'kind': 'libraryChanged'})


# ----------------------------------------------------------------------
# 本子之神（独立 AI 界面）
# ----------------------------------------------------------------------
def _do_oracle(req):
    svc = _require_service()
    query = str(req.get('query') or '').strip()
    if not query:
        _emit({'kind': 'error', 'message': '请输入想看的类型描述'})
        return
    try:
        items, total, page_count, plan = svc.ai_search_entries(query, 1)
        if _describe_plan is not None:
            desc = _describe_plan(plan)
            if desc:
                plan['description'] = desc
        for it in items:
            it['coverUrl'] = _cover_rel(it.get('id'))
        _emit({
            'kind': 'oracle',
            'query': query,
            'items': items,
            'total': total,
            'pageCount': page_count,
            'ai': plan,
        })
        if any(not it.get('coverUrl') for it in items):
            threading.Thread(target=_emit_covers, args=(items,),
                             daemon=True).start()
        _log("本子之神：{} → {} 本".format(query, len(items)),
             'SUCCESS' if items else 'WARN')
    except Exception as e:
        _emit({'kind': 'error',
               'message': '本子之神检索失败：{}'.format(e)})


# ----------------------------------------------------------------------
# 收藏
# ----------------------------------------------------------------------
def _remember_history(svc, album_id, title='', authors=None, tags=None,
                      cover='', source=''):
    """写入观看记录；记录失败只记日志，不影响详情或阅读。"""
    try:
        ud = getattr(svc, 'userdata', None)
        if ud is None:
            return
        ud.record_history(
            album_id, title=title, authors=authors, tags=tags,
            cover=cover, source=source)
        _mark_feed_dirty()
    except Exception as e:
        _log("写入观看记录失败：{}".format(e), 'WARN')


def _remember_library_history(entry):
    try:
        svc = _require_service()
        entry = entry or {}
        _remember_history(
            svc, entry.get('id') or '',
            title=entry.get('title') or '',
            authors=entry.get('authors') or [],
            tags=entry.get('tags') or [],
            cover=entry.get('cover') or '',
            source='library',
        )
    except Exception as e:
        _log("写入书架观看记录失败：{}".format(e), 'WARN')


def _history_progress_payload(scope, progress):
    if not isinstance(progress, dict):
        return None
    try:
        index = max(0, int(progress.get('index') or 0))
    except Exception:
        index = 0
    try:
        total = max(0, int(progress.get('total') or 0))
    except Exception:
        total = 0
    if _recommend is not None:
        try:
            ratio = float(_recommend.progress_ratio(progress))
        except Exception:
            ratio = 0.0
    else:
        ratio = ((index + 1.0) / total) if total > 0 else 0.0
    ratio = max(0.0, min(1.0, ratio))
    return {
        'index': index,
        'total': total,
        'ratio': round(ratio, 4),
        'completed': bool(progress.get('completed') or ratio >= 0.999),
        'scope': scope,
    }


def _history_item(entry, progress_map=None):
    item = dict(entry or {})
    aid = str(item.get('id') or '').strip()
    cover_url = _cover_rel(aid) if aid else ''
    if not cover_url and item.get('cover'):
        cover_url = _url_of(item.get('cover'))
    try:
        viewed_at = float(item.get('viewed_at') or 0)
    except Exception:
        viewed_at = 0.0
    scope, progress = _pick_progress_from_map(
        aid, progress_map or {}, 'local') if aid else (None, None)
    return {
        'id': aid,
        'title': item.get('title') or ('JM' + aid if aid else ''),
        'authors': list(item.get('authors') or []),
        'tags': list(item.get('tags') or []),
        'coverUrl': cover_url,
        'source': item.get('source') or '',
        'viewedAt': viewed_at,
        'progress': _history_progress_payload(scope, progress),
    }


def _do_history(req=None):
    error = ''
    try:
        data = _require_userdata()
        raw_limit = (req or {}).get('limit')
        limit = 100 if raw_limit is None else max(0, int(raw_limit))
        limit = min(limit, getattr(data, 'HISTORY_LIMIT', 300))
        progress_map = data.progress_map()
        items = [
            _history_item(entry, progress_map)
            for entry in data.history(limit=limit)
            if str(entry.get('id') or '').strip()
        ]
    except Exception as e:
        error = _friendly(e)
        _log("读取观看记录失败：{}".format(e), 'WARN')
        items = []
    _emit({'kind': 'history', 'items': items, 'error': error})
    missing = [it for it in items if not it.get('coverUrl')]
    if missing:
        threading.Thread(target=_emit_covers, args=(missing,),
                         daemon=True).start()


def _do_history_remove(req):
    aid = ''
    ok = False
    try:
        data = _require_userdata()
        svc = _require_service()
        aid = svc.extract_id(str((req or {}).get('id') or '')) or \
            str((req or {}).get('id') or '').strip()
        ok = bool(data.remove_history(aid)) if aid else False
        if ok:
            _mark_feed_dirty()
    except Exception as e:
        _log("删除观看记录失败：{}".format(e), 'WARN')
    _emit({'kind': 'historyRemoved', 'id': aid, 'ok': ok})


def _do_history_clear(req=None):
    count = 0
    try:
        data = _require_userdata()
        count = int(data.clear_history() or 0)
        _mark_feed_dirty()
    except Exception as e:
        _log("清空观看记录失败：{}".format(e), 'WARN')
    _emit({'kind': 'historyCleared', 'count': count})


# ----------------------------------------------------------------------
# 发现推荐流：兴趣池 60% / 榜单池 30% / 探索池 10%
# ----------------------------------------------------------------------
_FEED_PATTERN = (
    'interest', 'ranking', 'interest', 'explore',
    'interest', 'ranking', 'interest', 'interest',
    'ranking', 'interest',
)
_feed_work_lock = threading.Lock()
_feed_meta_lock = threading.Lock()
_feed_change_version = 0
_feed_latest_seq = -1
_FEED_CLOUD_TTL = 15 * 60
_FEED_CLOUD_RETRY = 60
_FEED_POOL_LIMIT = 1200
_feed_state = {
    'streams': {
        'interest': collections.deque(),
        'ranking': collections.deque(),
        'explore': collections.deque(),
    },
    'seen_ids': set(),
    'seen_titles': set(),
    'seen_hashes': [],
    'shown_ids': set(),
    'hash_cache': {},
    'pool': {},
    'built_version': -1,
    'round': 0,
    'exhausted': False,
    'empty_rounds': 0,
    'recycles': 0,
    'recycled': False,
    'cloud_dirty': True,
    'cloud_cache': {},
}


def _mark_feed_dirty(cloud=False):
    """本地兴趣信号变化后，下一次拉取时重建候选池。"""
    global _feed_change_version
    with _feed_meta_lock:
        _feed_change_version += 1
    if cloud:
        try:
            _feed_state['cloud_dirty'] = True
        except Exception:
            pass


def _feed_title_key(title):
    if _recommend is not None:
        try:
            return _recommend.title_key(title)
        except Exception:
            pass
    return re.sub(r'\s+', '', str(title or '').strip().lower())


def _feed_progress_ratio(progress):
    if _recommend is not None:
        try:
            return float(_recommend.progress_ratio(progress))
        except Exception:
            pass
    try:
        total = int((progress or {}).get('total') or 0)
        index = int((progress or {}).get('index') or 0)
        return max(0.0, min(1.0, (index + 1.0) / total)) if total else 0.0
    except Exception:
        return 0.0


def _feed_cover_hash(aid, cache=None):
    if _recommend is None:
        return None
    aid = str(aid or '')
    if cache is not None and aid in cache:
        return cache[aid]
    digest = None
    rel = _cover_rel(aid)
    if rel and _download_dir:
        try:
            digest = _recommend.dhash(os.path.join(_download_dir, rel))
        except Exception:
            digest = None
    if cache is not None:
        cache[aid] = digest
    return digest


def _feed_cloud_data(svc, state, force=False):
    """读取账号的云收藏、观看历史和追更，短时缓存避免翻页时重复请求。"""
    empty = {
        'favorites': [], 'history': [], 'tracking': [], 'loggedIn': False,
    }
    try:
        status = svc.auth_status()
    except Exception:
        status = {}
    if not isinstance(status, dict) or not status.get('loggedIn'):
        state['cloud_cache'] = {}
        state['cloud_dirty'] = False
        return empty

    cache_key = '{}:{}'.format(
        str(status.get('userId') or '').strip(),
        str(status.get('username') or '').strip().lower(),
    )
    now = time.time()
    cached = state.get('cloud_cache')
    def cache_ttl(entry):
        return _FEED_CLOUD_TTL if entry.get('complete') \
            else _FEED_CLOUD_RETRY
    if (not force and not state.get('cloud_dirty') and
            isinstance(cached, dict) and cached.get('key') == cache_key and
            now - float(cached.get('loaded_at') or 0) < cache_ttl(cached)):
        data = cached.get('data')
        if isinstance(data, dict):
            return data

    def load(source, fn, *args, **kwargs):
        try:
            result = fn(*args, **kwargs)
            if isinstance(result, dict):
                return [
                    dict(item) for item in (result.get('items') or [])
                    if isinstance(item, dict)
                ], True
        except Exception as e:
            _log("发现页读取{}失败（{}）".format(
                source, e.__class__.__name__), 'WARN')
        return [], False

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        fav_future = ex.submit(
            lambda: (
                load('云收藏', svc.cloud_favorites, page=1,
                     folder_id='0', order_by='mr'),
                load('云收藏', svc.cloud_favorites, page=2,
                     folder_id='0', order_by='mr'))
        )
        watch_future = ex.submit(
            lambda: load('云观看历史', svc.cloud_watch_history, page=1)
        )
        tracking_future = ex.submit(
            lambda: load('云端追更', svc.cloud_tracking, page=1)
        )
        fav_one, fav_two = fav_future.result()
        history, history_ok = watch_future.result()
        tracking, tracking_ok = tracking_future.result()
    favorites = list(fav_one[0]) + list(fav_two[0])
    complete = bool(
        fav_one[1] and fav_two[1] and history_ok and tracking_ok)

    # 同一本子可能位于多个收藏夹/分页，保留第一份。
    def unique(items):
        seen = set()
        out = []
        for item in items:
            aid = str(item.get('id') or '').strip()
            if not aid or aid in seen:
                continue
            seen.add(aid)
            out.append(item)
        return out

    data = {
        'favorites': unique(favorites),
        'history': unique(history),
        'tracking': unique(tracking),
        'loggedIn': True,
    }
    state['cloud_cache'] = {
        'key': cache_key,
        'loaded_at': now,
        'data': data,
        'complete': complete,
    }
    state['cloud_dirty'] = False
    return data


def _feed_profile_context(svc, state, force_cloud=False):
    ud = getattr(svc, 'userdata', None)
    favorites = []
    liked = []
    history = []
    searches = []
    disliked = set()
    progress_map = {}
    if ud is not None:
        try:
            favorites = ud.favorites()
            liked = ud.interests('like')
            history = ud.history(limit=80)
            searches = ud.search_history(10)
            disliked = ud.disliked_ids()
            progress_map = ud.progress_map()
        except Exception as e:
            _log("发现页读取本地兴趣失败：{}".format(e), 'WARN')

    cloud = _feed_cloud_data(svc, state, force=force_cloud)
    cloud_favorites = cloud.get('favorites') or []
    cloud_history = cloud.get('history') or []
    cloud_tracking = cloud.get('tracking') or []

    metadata = {}
    for source in (history, favorites, liked, cloud_favorites,
                   cloud_history, cloud_tracking):
        for entry in source or []:
            aid = str(entry.get('id') or '').strip()
            if aid and aid not in metadata:
                metadata[aid] = entry
    for entry in _home_library_entries(svc):
        aid = str(entry.get('id') or '').strip()
        if aid and aid not in metadata:
            metadata[aid] = entry

    progress_entries = []
    for key, progress in (progress_map or {}).items():
        if not isinstance(progress, dict):
            continue
        aid = str(progress.get('album_id') or '')
        if not aid and ':' in str(key):
            aid = str(key).split(':', 1)[1]
        ratio = _feed_progress_ratio(progress)
        if ratio < 0.45:
            continue
        item = dict(metadata.get(aid) or {'id': aid})
        item['ratio'] = ratio
        progress_entries.append(item)

    profile = []
    if _recommend is not None:
        try:
            profile = _recommend.collect_interest_profile(
                favorites=favorites,
                history_entries=history,
                liked_entries=liked,
                progress_entries=progress_entries,
                searches=searches,
                max_terms=8,
                cloud_favorites=cloud_favorites,
                cloud_history=cloud_history,
                cloud_tracking=cloud_tracking,
            )
        except Exception as e:
            _log("发现页兴趣画像生成失败：{}".format(e), 'WARN')
    if not profile:
        # 模块缺失或画像异常时的最小兜底，仍只使用本地标签，不发未知请求。
        seen = set()
        for entry in list(liked) + list(history):
            for tag in entry.get('tags') or []:
                tag = str(tag or '').strip()
                if tag and tag.lower() not in seen:
                    seen.add(tag.lower())
                    profile.append({
                        'type': 'tag', 'term': tag,
                        'reason': '最近常看「{}」'.format(tag),
                        'score': 1,
                    })
            if len(profile) >= 6:
                break

    critical_ids = set(str(x) for x in disliked if str(x))
    critical_ids.update(
        str(entry.get('id')) for entry in history
        if str(entry.get('id') or '').strip())
    for source in (favorites, liked, cloud_favorites,
                   cloud_history, cloud_tracking):
        critical_ids.update(
            str(entry.get('id')) for entry in source
            if str(entry.get('id') or '').strip())
    critical_titles = set(
        _feed_title_key(entry.get('title')) for entry in history
        if _feed_title_key(entry.get('title')))
    critical_hashes = []
    for entry in history:
        digest = _feed_cover_hash(entry.get('id'), state['hash_cache'])
        if digest is not None:
            critical_hashes.append(digest)
    return {
        'profile': profile,
        'critical_ids': critical_ids,
        'critical_titles': critical_titles,
        'critical_hashes': critical_hashes,
        'progress_map': progress_map,
        'cloud': cloud,
    }


def _feed_execute_job(svc, job):
    kind = job.get('op')
    reason = job.get('reason') or ''
    try:
        if kind == 'search':
            items, _total, _pages = svc.search_entries(
                job.get('term') or '', job.get('type') or 'site',
                job.get('page') or 1)
        elif kind == 'latest':
            items, _total, _pages = svc.latest_entries(
                job.get('page') or 1)
        elif kind == 'serialization':
            items, _total, _pages = svc.serialization_entries(
                job.get('date') or '0',
                job.get('serType') or 'all',
                job.get('page') or 1)
        elif kind == 'random':
            items, _total, _pages = svc.random_recommend_entries()
        else:
            items, _total, _pages = svc.ranking(
                job.get('rank') or 'week',
                job.get('category') or '0',
                job.get('page') or 1)
        return {
            'stream': job.get('stream') or 'ranking',
            'reason': reason,
            'items': list(items or []),
            'error': None,
        }
    except Exception as e:
        _log("发现页候选加载失败（{}）：{}".format(
            reason or kind or '来源', e), 'WARN')
        return None


def _feed_build_jobs(profile, round_no):
    round_no = max(1, int(round_no or 1))
    jobs = []
    # 每个兴趣词都向前翻页；不能永远在 1~3 页里打转，否则几十张后必然耗尽。
    for index, term in enumerate((profile or [])[:5]):
        stype = term.get('type') or 'site'
        if stype not in ('tag', 'author', 'site'):
            stype = 'site'
        jobs.append({
            'stream': 'interest',
            'op': 'search',
            'type': stype,
            'term': term.get('term') or '',
            'page': 1 + round_no + index,
            'reason': term.get('reason') or '因为你最近的观看偏好',
        })

    categories = [scan[0] for scan in _HOME_CATEGORIES]
    category_offset = (round_no - 1) % max(1, len(categories))
    day_category = categories[category_offset]
    week_category = categories[(category_offset + 2) % len(categories)]
    page_no = 1 + (round_no - 1) // max(1, len(categories))
    rank_specs = [
        ('day', day_category, page_no, '今日热门'),
        ('week', week_category, page_no, '本周热门'),
    ]
    if profile and round_no % 2 == 0:
        rank_specs.append((
            'month', categories[(category_offset + 1) % len(categories)],
            page_no, '本月热门'))
    for rank, category, page, reason in rank_specs:
        jobs.append({
            'stream': 'ranking', 'op': 'ranking', 'rank': rank,
            'category': category, 'page': page, 'reason': reason,
        })

    # 探索池轮换随机推荐、最新更新、连载和排行；随机推荐每次都会从服务端
    # 重新抽取，是候选池耗尽后仍能持续供给的关键兜底。
    explore_slot = (round_no - 1) % 4
    if explore_slot == 0:
        jobs.append({
            'stream': 'explore', 'op': 'random',
            'reason': '随机发现',
        })
    elif explore_slot == 1:
        jobs.append({
            'stream': 'explore', 'op': 'latest',
            'page': max(1, round_no // 4 + 1),
            'reason': '看看最近更新',
        })
    elif explore_slot == 2:
        jobs.append({
            'stream': 'explore', 'op': 'serialization',
            'date': str(round_no % 8),
            'serType': ('all', 'manga', 'hanman')[
                (round_no // 2) % 3
            ],
            'page': max(1, round_no // 12 + 1),
            'reason': '连载更新发现',
        })
    else:
        jobs.append({
            'stream': 'explore', 'op': 'ranking',
            'rank': ('day', 'week', 'month')[(round_no // 4) % 3],
            'category': categories[
                (category_offset + round_no) % len(categories)
            ],
            'page': max(2, page_no),
            'reason': '换换口味',
        })
    return jobs


def _feed_accept_entries(state, raw_items, stream_name, reason,
                         critical_ids, critical_titles, critical_hashes,
                         downloaded, allow_downloaded=False):
    accepted = 0
    downloaded_ids = set(downloaded.get('ids') or set())
    downloaded_titles = set(downloaded.get('titles') or set())
    downloaded_hashes = list(downloaded.get('hashes') or [])
    for raw in raw_items or []:
        if not isinstance(raw, dict):
            continue
        aid = str(raw.get('id') or '').strip()
        if not aid:
            continue
        title = str(raw.get('title') or '').strip()
        title_key = _feed_title_key(title)
        if aid in state['seen_ids'] or aid in critical_ids:
            continue
        if title_key and (
                title_key in state['seen_titles'] or
                title_key in critical_titles):
            continue
        if not allow_downloaded:
            if aid in downloaded_ids:
                continue
            if title_key and title_key in downloaded_titles:
                continue

        digest = _feed_cover_hash(aid, state['hash_cache'])
        blocked_hashes = list(critical_hashes)
        blocked_hashes.extend(state['seen_hashes'])
        if not allow_downloaded:
            blocked_hashes.extend(downloaded_hashes)
        if digest is not None and _recommend is not None:
            duplicate = False
            for old in blocked_hashes:
                try:
                    if _recommend.hamming(digest, old) <= 6:
                        duplicate = True
                        break
                except Exception:
                    continue
            if duplicate:
                continue

        item = dict(raw)
        item['_feed_reason'] = raw.get('_job_reason') or reason
        item['_feed_stream'] = stream_name
        state['streams'][stream_name].append(item)
        state['seen_ids'].add(aid)
        if title_key:
            state['seen_titles'].add(title_key)
        if digest is not None:
            state['seen_hashes'].append(digest)
        pool = state.setdefault('pool', {})
        if len(pool) < _FEED_POOL_LIMIT or aid in pool:
            pool[aid] = dict(item)
        accepted += 1
    return accepted


def _feed_interleave_results(results):
    """把同一来源流中多个检索/榜单结果按名次交替排列。

    否则第一个兴趣词的一整页会占满前六张，用户看不到其他兴趣与榜单来源
    交替出现。各结果列表本身不改动，只复制条目并附带来源理由。
    """
    grouped = {}
    for result in results:
        grouped.setdefault(result.get('stream') or 'ranking', []).append(result)
    out = {}
    for stream, entries in grouped.items():
        lists = []
        for result in entries:
            lists.append([
                dict(item, _job_reason=result.get('reason') or '')
                for item in result.get('items') or []
                if isinstance(item, dict)
            ])
        merged = []
        longest = max([len(items) for items in lists] or [0])
        for index in range(longest):
            for items in lists:
                if index < len(items):
                    merged.append(items[index])
        out[stream] = merged
    return out


def _feed_build_more(svc, state, force_cloud=False):
    state['round'] += 1
    context = _feed_profile_context(svc, state, force_cloud=force_cloud)
    jobs = _feed_build_jobs(context.get('profile') or [], state['round'])
    if not jobs:
        return 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(lambda job: _feed_execute_job(svc, job), jobs))
    successful = [result for result in results if result is not None]
    if not successful:
        raise RuntimeError('推荐来源暂时都不可用，请检查网络后重试')

    downloaded = _home_downloaded_fingerprints(svc)
    grouped = _feed_interleave_results(successful)
    added = 0
    for stream in ('interest', 'ranking', 'explore'):
        entries = grouped.get(stream) or []
        if not entries:
            continue
        added += _feed_accept_entries(
            state, entries, stream, '',
            context['critical_ids'], context['critical_titles'],
            context['critical_hashes'], downloaded, allow_downloaded=False)
    if added < 18:
        # 池子不足时只放宽「已下载」限制；不感兴趣、刚看过的本子和已排队条目
        # 仍严格排除，避免为了凑数重复推荐。
        for stream in ('interest', 'ranking', 'explore'):
            entries = grouped.get(stream) or []
            if not entries:
                continue
            added += _feed_accept_entries(
                state, entries, stream, '',
                context['critical_ids'], context['critical_titles'],
                context['critical_hashes'], downloaded, allow_downloaded=True)
    return added


def _feed_recycle(state):
    """允许候选重新进入队列；不变量是历史与“不感兴趣”仍由画像严格排除。"""
    state['seen_ids'].clear()
    state['seen_titles'].clear()
    state['seen_hashes'] = []
    state['shown_ids'].clear()
    state['empty_rounds'] = 0
    state['exhausted'] = False
    state['recycles'] = int(state.get('recycles') or 0) + 1
    state['recycled'] = True


def _feed_replay_reservoir(state, limit=40):
    """远端暂时没有新结果时，从已确认的候选池重新洗牌补给。"""
    import random
    pool = list((state.get('pool') or {}).values())
    if not pool:
        return 0
    random.SystemRandom().shuffle(pool)
    added = 0
    for raw in pool[:max(1, int(limit or 1))]:
        item = dict(raw)
        stream = item.get('_feed_stream')
        if stream not in state['streams']:
            stream = 'explore'
        state['streams'][stream].append(item)
        added += 1
    if added:
        state['recycled'] = True
        state['exhausted'] = False
    return added


def _feed_take_batch(state, limit=10):
    kinds = list(_FEED_PATTERN)
    out = []
    pos = 0
    while len(out) < limit and kinds:
        wanted = kinds[pos % len(kinds)]
        pos += 1
        fallback = [wanted, 'ranking', 'explore', 'interest']
        picked = None
        for name in fallback:
            queue = state['streams'].get(name)
            if not queue:
                continue
            item = queue.popleft()
            aid = str(item.get('id') or '')
            if not aid or aid in state['shown_ids']:
                continue
            picked = item
            break
        if picked is not None:
            state['shown_ids'].add(str(picked.get('id') or ''))
            out.append(picked)
            continue
        if not any(state['streams'].get(name) for name in fallback):
            break
    return out


def _feed_payload_item(raw, progress_map):
    aid = str(raw.get('id') or '').strip()
    cover = _cover_rel(aid)
    scope, progress = _pick_progress_from_map(aid, progress_map or {})
    return {
        'id': aid,
        'title': raw.get('title') or ('JM' + aid),
        'authors': list(raw.get('authors') or []),
        'tags': list(raw.get('tags') or []),
        'coverUrl': cover,
        'reason': raw.get('_feed_reason') or '为你挑选',
        'progress': _history_progress_payload(scope, progress),
    }


def _do_feed(req):
    global _feed_latest_seq
    try:
        seq = int((req or {}).get('seq') or 0)
    except Exception:
        seq = 0
    reset = bool((req or {}).get('reset'))

    # seq 只用于丢弃迟到的 UI 响应；reset 请求可以开启 JS 重载后的新序列。
    with _feed_meta_lock:
        if not reset and seq and seq < _feed_latest_seq:
            return
        if seq:
            _feed_latest_seq = seq
        version = _feed_change_version

    with _feed_work_lock:
        with _feed_meta_lock:
            if not reset and seq and seq < _feed_latest_seq:
                return
            version = max(version, _feed_change_version)
        state = _feed_state
        try:
            state['recycled'] = False
            if reset:
                if state.get('exhausted'):
                    # 一轮真正耗尽后，用户主动点「换一批」才允许重新循环。
                    state['seen_ids'].clear()
                    state['seen_titles'].clear()
                    state['seen_hashes'] = []
                    state['shown_ids'].clear()
                if state.get('built_version') != version:
                    state['pool'] = {}
                for queue in state['streams'].values():
                    queue.clear()
                state['exhausted'] = False
                state['built_version'] = version
            elif state.get('built_version') != version:
                for queue in state['streams'].values():
                    queue.clear()
                # 偏好/观看记录变化后，旧 reservoir 可能包含刚被屏蔽的内容。
                # 丢弃它并从新画像重新建立，避免循环补给绕过最新反馈。
                state['pool'] = {}
                state['exhausted'] = False
                state['built_version'] = version
                state['empty_rounds'] = 0

            svc = _require_service()
            total_queued = sum(len(q) for q in state['streams'].values())
            attempts = 0
            # 单轮没有新条目不代表全局耗尽：继续换页、换来源。连续两轮都
            # 为空才安全循环，避免推荐流在二十多张后过早出现“看完”。
            while total_queued < 40 and attempts < 4:
                added = _feed_build_more(
                    svc, state, force_cloud=bool(reset and attempts == 0))
                attempts += 1
                if added > 0:
                    state['empty_rounds'] = 0
                else:
                    state['empty_rounds'] = int(
                        state.get('empty_rounds') or 0) + 1
                    if state['empty_rounds'] >= 2:
                        _feed_recycle(state)
                        # 条件允许递归进行较浅的候选重建。下一轮从新页/随机源
                        # 再取；如果仍为空，结束后直接用本地 reservoir 补给。
                total_queued = sum(len(q) for q in state['streams'].values())

            if total_queued == 0:
                _feed_replay_reservoir(state)
                total_queued = sum(
                    len(q) for q in state['streams'].values())

            batch = _feed_take_batch(state, 10)
            remaining = sum(len(q) for q in state['streams'].values())
            # 推荐流是连续信息流，只有所有远端来源都不可用且本地 reservoir
            # 为空时才结束；正常轮转会在同一个响应里自动循环补给。
            done = bool(not batch and not state.get('pool'))
            try:
                ud = getattr(svc, 'userdata', None)
                progress_map = ud.progress_map() if ud is not None else {}
            except Exception:
                progress_map = {}
            items = [_feed_payload_item(item, progress_map) for item in batch]
            _emit({
                'kind': 'feed', 'items': items, 'seq': seq, 'done': done,
                'recycled': bool(state.get('recycled')),
            })
            missing = [it for it in items if not it.get('coverUrl')]
            if missing:
                threading.Thread(target=_emit_covers, args=(missing,),
                                 daemon=True).start()
        except Exception as e:
            _emit({
                'kind': 'feedError', 'seq': seq,
                'message': _friendly(e) or '推荐加载失败，请重试',
            })


def _favorite_item(entry):
    """把收藏条目转成前端可直接渲染的结构（含封面 URL）。"""
    item = dict(entry or {})
    aid = str(item.get('id') or '').strip()
    item['id'] = aid
    cover = str(item.get('cover') or '')
    cover_url = ''
    if cover and os.path.isfile(cover):
        cover_url = _url_of(cover)
    if not cover_url:
        cover_url = _cover_rel(aid)
    item['coverUrl'] = cover_url
    item['dateText'] = item.get('date_text') or ''
    return item


def _do_favorites(req=None):
    data = _require_userdata()
    items = [_favorite_item(e) for e in data.favorites()]
    _emit({'kind': 'favorites', 'items': items})
    _log("收藏：共 {} 个本子".format(len(items)))
    if any(not it.get('coverUrl') for it in items):
        threading.Thread(target=_emit_covers, args=(items,), daemon=True).start()


def _favorite_id(req):
    svc = _require_service()
    raw = str(req.get('id') or '').strip()
    aid = ''
    try:
        aid = svc.extract_id(raw)
    except Exception:
        aid = ''
    return str(aid or raw).strip()


def _do_favorite_toggle(req):
    data = _require_userdata()
    aid = _favorite_id(req)
    if not aid:
        _emit({'kind': 'error', 'message': '缺少本子 ID'})
        return
    cover = ''
    cached = _cover_rel(aid)
    if cached:
        cover = os.path.join(_download_dir, cached)
    now_favorite = data.toggle_favorite(
        aid,
        title=req.get('title') or '',
        authors=req.get('authors') or [],
        tags=req.get('tags') or [],
        cover=cover,
    )
    _mark_feed_dirty()
    entry = data.get_favorite(aid)
    _emit({
        'kind': 'favoriteChanged',
        'id': aid,
        'favorite': bool(now_favorite),
        'item': _favorite_item(entry) if entry else None,
    })
    _log(("已收藏 JM{}".format(aid)) if now_favorite
         else ("已取消收藏 JM{}".format(aid)),
         'SUCCESS')
    if now_favorite:
        try:
            threading.Thread(
                target=_emit_covers,
                args=([{'id': aid, 'coverUrl': _cover_rel(aid)}],),
                daemon=True).start()
        except Exception:
            pass


def _do_favorite_remove(req):
    data = _require_userdata()
    aid = _favorite_id(req)
    ok = data.remove_favorite(aid) if aid else False
    if ok:
        _mark_feed_dirty()
    _emit({
        'kind': 'favoriteChanged',
        'id': aid,
        'favorite': False,
        'removed': bool(ok),
    })
    _log(("已取消收藏 JM{}".format(aid)) if ok else "收藏中没有这个本子",
         'SUCCESS' if ok else 'WARN')


# ----------------------------------------------------------------------
# 阅读进度
# ----------------------------------------------------------------------
def _progress_id(req):
    return _favorite_id(req)


def _do_reader_progress_get(req):
    aid = _progress_id(req)
    if not aid:
        return
    scope = str(req.get('scope') or 'local').strip().lower()
    key = _progress_key(scope, aid)
    source_scope, progress = _pick_progress(aid, scope)
    if progress:
        if source_scope == 'online' and scope == 'local':
            progress = _online_to_local_progress(aid, progress)
        elif source_scope == 'local' and scope == 'online':
            progress = _local_to_online_progress(progress)
        progress = dict(progress)
        progress['source_scope'] = source_scope
    _emit({
        'kind': 'readerProgress',
        'key': key,
        'id': aid,
        'scope': scope,
        'progress': progress,
    })


def _do_reader_progress_save(req):
    aid = _progress_id(req)
    if not aid:
        return
    data = _require_userdata()
    scope = str(req.get('scope') or 'local').strip().lower()
    key = _progress_key(scope, aid)
    try:
        index = int(req.get('index') or 0)
        total = int(req.get('total') or 0)
        chapter = int(req.get('chapter') or 0)
        chapter_total = int(req.get('chapterTotal') or 0)
        ratio = req.get('scrollRatio')
        ratio = float(ratio) if ratio is not None else None
    except Exception:
        return
    data.set_progress(
        key, index=index, total=total, chapter=chapter,
        chapter_total=chapter_total, title=req.get('title') or '',
        mode=req.get('mode') or 'paged',
        scrollRatio=ratio,
    )


def _download_item_label(item):
    if item.get('kind') == 'photo':
        return item.get('title') or ('章节 ' + str(item.get('photoId') or ''))
    return 'JM' + str(item.get('id') or '')


def _download_pause_gate():
    """在工作线程入口阻塞暂停；取消或恢复后立即放行。"""
    while True:
        with _lock:
            paused = bool(_state.get('paused'))
            cancelled = bool(_state.get('cancel'))
        if not paused or cancelled:
            return
        time.sleep(0.06)


def _snapshot_download_root_entries():
    """记录下载目录顶层原有条目，取消时用于保护同名旧导出。"""
    baseline = set()
    if not _download_dir:
        return baseline
    try:
        for name in os.listdir(_download_dir):
            baseline.add(_real_cache_path(os.path.join(_download_dir, name)))
    except Exception:
        pass
    return baseline


def _cleanup_cancelled_download_artifacts(capture):
    """只删除当前未完成项本次新增的产物，保留旧文件、缓存和书架内容。"""
    if not isinstance(capture, dict) or not _download_dir:
        return 0
    try:
        real_download_root = os.path.realpath(_download_dir)
    except Exception:
        real_download_root = os.path.abspath(_download_dir)
    protected = _library_referenced_paths()
    initial = set()
    for raw in capture.get('_initial_paths') or []:
        if raw:
            initial.add(_real_cache_path(raw))
    baseline = set()
    for raw in capture.get('_baseline_download_paths') or []:
        if raw:
            baseline.add(_real_cache_path(raw))
    if not baseline:
        baseline = _snapshot_download_root_entries()

    candidates = {}

    def add_candidate(path, skip_existing=True):
        if not path:
            return
        raw = str(path)
        real = _real_cache_path(raw)
        if skip_existing and (real in initial or real in baseline):
            return
        rel = _rel_to_download(raw)
        if rel is None:
            try:
                rel = os.path.relpath(
                    os.path.realpath(raw), real_download_root)
            except Exception:
                return
            if (rel == os.pardir or
                    rel.startswith(os.pardir + os.sep) or
                    os.path.isabs(rel)):
                return
            rel = rel.replace(os.sep, '/')
        if not rel:
            return
        parts = rel.replace('\\', '/').split('/')
        if (not parts or parts[0] in _READER_CACHE_DIRS or
                parts[0] in (_COVER_DIR_NAME, '.covers')):
            return
        if _cache_path_protected(raw, protected):
            return
        candidates[real] = raw

    for raw in capture.get('_image_paths') or []:
        add_candidate(raw)
    downloader = capture.get('_downloader')
    for manifest in (getattr(downloader, 'manifest_dict', None) or {}).values():
        for files in (getattr(manifest, 'export_filepath_dict', None) or {}).values():
            if isinstance(files, (list, tuple)):
                for path in files:
                    add_candidate(path)
            elif files:
                add_candidate(files)
        for path in (getattr(manifest, 'image_filepath_list', None) or []):
            add_candidate(path)
    metadata = getattr(downloader, 'metadata_filepath_dict', None) or {}
    for files in metadata.values():
        for path in files or []:
            add_candidate(path)

    download_root_key = _real_cache_path(real_download_root)
    root_paths = {}
    for raw in capture.get('_cleanup_roots') or []:
        if not raw:
            continue
        root = os.path.realpath(str(raw))
        root_key = _real_cache_path(root)
        if (root_key == download_root_key or
                not root_key.startswith(download_root_key + os.sep) or
                not os.path.isdir(root) or root_key in root_paths):
            continue
        root_paths[root_key] = root
        try:
            for current, _dirs, files in os.walk(root):
                for name in files:
                    add_candidate(os.path.join(current, name))
        except Exception:
            continue

    removed = 0
    for path in sorted(candidates.values(),
                       key=lambda value: len(value), reverse=True):
        if not os.path.isfile(path) or os.path.islink(path):
            continue
        try:
            os.remove(path)
            removed += 1
        except Exception:
            continue

    for root in sorted(root_paths.values(), key=len, reverse=True):
        if not os.path.isdir(root):
            continue
        try:
            for current, _dirs, _files in os.walk(root, topdown=False):
                real = _real_cache_path(current)
                if (real in initial or
                        _cache_path_protected(current, protected)):
                    continue
                try:
                    if not os.listdir(current):
                        os.rmdir(current)
                except OSError:
                    pass
        except Exception:
            pass
    return removed


def _start_download_task(task, resumed=False):
    """启动一个可恢复任务；返回 False 表示已有别的任务在运行。"""
    svc = _require_service()
    task = _clean_download_task(task)
    if task is None or not any(
            item.get('status') != 'completed' for item in task['items']):
        _remove_download_task()
        return False

    with _lock:
        if _state['running']:
            if not resumed:
                _emit({'kind': 'error', 'message': '已有下载任务在进行中'})
            return False
        try:
            control = svc.make_download_control()
        except Exception:
            _state['running'] = False
            _state['control'] = None
            raise
        _state['running'] = True
        _state['cancel'] = False
        _state['paused'] = False
        _state['persist_on_stop'] = False
        _state['control'] = control
        _state['task'] = task

    _write_download_task(task)
    total = len(task['items'])
    pending = sum(item.get('status') != 'completed'
                  for item in task['items'])
    _emit({
        'kind': 'downloadStarted',
        'total': total,
        'remaining': pending,
        'resumed': bool(resumed),
    })
    if resumed:
        _log("恢复上次下载任务，剩余 {} 项".format(pending))
    else:
        _log("开始下载 {} 项，任务会在应用退出后保留".format(total))

    t = threading.Thread(
        target=_download_task_worker,
        args=(task,),
        name='jm-download-task',
        daemon=True)
    _state['thread'] = t
    t.start()
    return True


def _download_task_worker(task):
    svc = _require_service()
    control = _state.get('control')
    items = task['items']
    total = len(items)
    initial_pending = sum(item.get('status') != 'completed'
                          for item in items)
    result = {
        'ok': 0,
        'fail': 0,
        'cancelled': False,
        'errors': [],
    }
    active_capture = None
    try:
        download_album, option, extra_feat, fmt_label, cfg = \
            svc.prepare_download()
        with svc.task_context(control):
            for index, item in enumerate(items, 1):
                if item.get('status') == 'completed':
                    continue
                _download_pause_gate()
                if _state.get('cancel'):
                    result['cancelled'] = True
                    break
                item['status'] = 'pending'
                _write_download_task(task)
                label = _download_item_label(item)
                active_capture = {
                    '_baseline_download_paths':
                        _snapshot_download_root_entries(),
                }
                try:
                    if item.get('kind') == 'photo':
                        svc.download_photo_one(
                            item['id'], item['photoId'],
                            option, extra_feat, fmt_label, cfg,
                            progress_cb=svc._emit_img_progress,
                            album_index=index,
                            album_total=total,
                            album_title=item.get('albumTitle') or '',
                            photo_title=item.get('title') or '',
                            seed_photo_cache=_seed_download_from_online_cache,
                            pause_gate=_download_pause_gate,
                            capture_out=active_capture,
                        )
                    else:
                        svc.download_one(
                            item['id'],
                            download_album, option, extra_feat, fmt_label, cfg,
                            progress_cb=svc._emit_img_progress,
                            album_index=index,
                            album_total=total,
                            seed_photo_cache=_seed_download_from_online_cache,
                            pause_gate=_download_pause_gate,
                            capture_out=active_capture,
                        )
                    item['status'] = 'completed'
                    active_capture = None
                    result['ok'] += 1
                    _write_download_task(task)
                    _emit({
                        'kind': 'progress',
                        'index': index,
                        'total': total,
                        'albumId': item['id'],
                        'ok': True,
                        'okCount': result['ok'],
                        'failCount': result['fail'],
                        'remaining': max(0, initial_pending
                                         - result['ok'] - result['fail']),
                    })
                except Exception as e:
                    if (_state.get('cancel') or
                            svc.is_cancel_exception(e)):
                        result['cancelled'] = True
                        break
                    result['fail'] += 1
                    message = _friendly(e)
                    result['errors'].append({
                        'id': item['photoId'] if item.get('kind') == 'photo'
                              else item['id'],
                        'message': message,
                    })
                    _emit({
                        'kind': 'progress',
                        'index': index,
                        'total': total,
                        'albumId': item['id'],
                        'ok': False,
                        'okCount': result['ok'],
                        'failCount': result['fail'],
                        'remaining': max(0, initial_pending
                                         - result['ok'] - result['fail']),
                    })
                    _log("{} 下载失败：{}".format(label, message), 'ERROR')

        if result['cancelled']:
            if _state.get('persist_on_stop'):
                _write_download_task(task)
                _log("应用退出，下载任务已保留，下次启动继续")
            else:
                _cleanup_cancelled_download_artifacts(active_capture)
                _remove_download_task()
                _log("下载任务已取消并移除")
        else:
            # 正常结束（包括部分失败）不再自动循环重试；用户可重新发起，
            # 已完成项仍留在磁盘并被 jmcomic 缓存判定跳过。
            _remove_download_task()
    except Exception as e:
        if _state.get('cancel'):
            result['cancelled'] = True
            if _state.get('persist_on_stop'):
                _write_download_task(task)
                _log("应用退出，下载任务已保留，下次启动继续")
            else:
                _cleanup_cancelled_download_artifacts(active_capture)
                _remove_download_task()
                _log("下载任务已取消并移除")
        else:
            message = _friendly(e)
            pending = sum(item.get('status') != 'completed' for item in items)
            result['fail'] += pending
            failed_id = next((
                item.get('photoId') if item.get('kind') == 'photo'
                else item.get('id')
                for item in items if item.get('status') != 'completed'
            ), '')
            result['errors'].append({'id': failed_id, 'message': message})
            _emit({'kind': 'error', 'message': message})
            _remove_download_task()
    finally:
        _emit({
            'kind': 'downloadDone',
            'ok': result['ok'],
            'fail': result['fail'],
            'cancelled': result['cancelled'],
            'errors': result['errors'],
        })
        _state['running'] = False
        _state['cancel'] = False
        _state['paused'] = False
        _state['persist_on_stop'] = False
        _state['control'] = None
        _state['task'] = None


def _restore_download_task():
    task = _load_download_task()
    if task is None:
        return
    try:
        _start_download_task(task, resumed=True)
    except Exception as e:
        _log("恢复下载任务失败：{}".format(_friendly(e)), 'WARN')


def _do_download(req):
    # 去重保序：同一本子重复提交没有意义（JS 侧也会去重，这里再兜一层）
    ids = list(dict.fromkeys(
        str(x) for x in (req.get('ids') or []) if str(x).strip()))
    ids = [x for x in ids if re.fullmatch(r'[0-9]{1,32}', x)]
    if not ids:
        _emit({'kind': 'error', 'message': '没有可下载的 ID'})
        return
    task = {
        'version': _DOWNLOAD_TASK_VERSION,
        'createdAt': time.time(),
        'items': [{
            'kind': 'album',
            'id': aid,
            'photoId': '',
            'title': '',
            'albumTitle': '',
            'status': 'pending',
        } for aid in ids],
    }
    _start_download_task(task, resumed=False)


def _do_download_photo(req):
    svc = _require_service()
    album_id = svc.extract_id(str(req.get('id') or ''))
    photo_id = str(req.get('photoId') or req.get('photo_id') or '').strip()
    if not album_id or not re.fullmatch(r'[0-9]{1,32}', album_id):
        _emit({'kind': 'error', 'message': '无效的本子 ID'})
        return
    if not re.fullmatch(r'[0-9]{1,32}', photo_id):
        _emit({'kind': 'error', 'message': '该章节缺少可下载的 ID'})
        return
    task = {
        'version': _DOWNLOAD_TASK_VERSION,
        'createdAt': time.time(),
        'items': [{
            'kind': 'photo',
            'id': album_id,
            'photoId': photo_id,
            'title': str(req.get('title') or '')[:200],
            'albumTitle': str(
                req.get('albumTitle') or req.get('album_title') or ''
            )[:200],
            'status': 'pending',
        }],
    }
    _start_download_task(task, resumed=False)


def _do_cancel():
    with _lock:
        if not _state['running']:
            return
        _state['cancel'] = True
        _state['paused'] = False
        _state['persist_on_stop'] = False
        control = _state['control']
    # 先告诉 JS「已收到取消」：下载线程要等当前图片/章节收尾，
    # 这段时间 UI 应该显示「取消中」而不是继续显示「取消」按钮可点。
    _emit({'kind': 'downloadCancelling'})
    if control is not None:
        try:
            control.cancel("用户取消下载")
        except Exception:
            pass
    _log("已请求取消下载", 'WARN')


def _do_pause():
    with _lock:
        if not _state['running'] or _state['cancel']:
            return
        _state['paused'] = True
    _emit({'kind': 'downloadPaused'})
    _log("下载已暂停", 'INFO')


def _do_resume():
    with _lock:
        if not _state['running'] or _state['cancel']:
            return
        _state['paused'] = False
    _emit({'kind': 'downloadResumed'})
    _log("下载已继续", 'INFO')
