# -*- coding: utf-8 -*-
"""
jm_service —— 与界面无关的 jmcomic 业务内核。

设计目标
--------
把「搜索 / 详情 / 下载 / 依赖探测」这些逻辑从 Tkinter 里剥出来，
让 **Windows GUI（gui/main.py）** 和 **Android App（android/）** 共用同一份实现。

本模块**不导入 tkinter、不碰任何界面对象**，只通过回调往外抛事件：

    svc = JmService(config=..., on_log=..., on_event=...)
    items, total, pages = svc.search("+MANA", "site", 1)
    svc.download_albums(["350234"], on_album_done=...)

平台差异（都通过 config 注入，不在这里写死）
------------------------------------------
* HTTP 后端：有 curl_cffi 用它（抗 Cloudflare），没有就退到 requests-session。
  —— Android/Chaquopy 上 curl_cffi 没有预编译包，会自动降级。
* 下载目录：Android 上必须写应用私有目录，由调用方传 download_dir。
"""

import os
import re
import threading

# ----------------------------------------------------------------------
# 路径长度护栏：Android 文件名上限 255 字节
# ----------------------------------------------------------------------
_PATH_GUARD_INSTALLED = False


def _truncate_path_part(part, max_bytes=220):
    """按 UTF-8 字节截断单个路径组件，并追加短哈希防重名。

    如果组件带短扩展名（.pdf/.zip/.jpg 等），保留扩展名并把哈希
    后缀放在扩展名之前，避免把导出文件的后缀截掉。
    """
    try:
        raw = part.encode('utf-8')
    except Exception:
        return part
    if len(raw) <= max_bytes:
        return part
    import hashlib
    import os as _os
    suffix = '~' + hashlib.md5(raw).hexdigest()[:8]
    stem, ext = _os.path.splitext(part)
    if not ext or len(ext) > 8:
        stem, ext = part, ''
    budget = max(1, max_bytes - len(suffix.encode('utf-8')) - len(ext.encode('utf-8')))
    out = stem
    while out and len(out.encode('utf-8')) > budget:
        out = out[:-1]
    return (out or 'part') + suffix + ext


def install_jmcomic_path_length_guard(max_bytes=220):
    """把 jmcomic 生成的路径组件截断到文件系统安全长度。

    Android 的 ext4/F2FS/FUSE 单个文件名上限是 255 **字节**；中文/日文
    标题按 UTF-8 计算很容易超过（本子 1430330 的章节标题为 316 字节）。
    jmcomic 的 fix_windir_name 只替换 Windows 非法字符，不截断长度，
    于是 mkdir/open 抛 FileNotFoundError(2)。

    这里包装所有已加载 jmcomic 模块里的 fix_windir_name：先按原逻辑
    清理字符，再按 UTF-8 字节截断（保留 `~8位哈希` 后缀避免重名）。
    """
    global _PATH_GUARD_INSTALLED
    if _PATH_GUARD_INSTALLED:
        return
    # 必须先确保 jmcomic 已导入：否则 sys.modules 里还没有它的模块，
    # 会空打一遍并错误地把 INSTALLED 置 True，之后的下载不受保护。
    try:
        import jmcomic  # noqa: F401
    except Exception:
        return
    import re as _re
    import sys as _sys

    sep_re = _re.compile(r'([\\/])')

    def _truncate_name(name):
        if not isinstance(name, str) or not name:
            return name
        parts = sep_re.split(name)
        return ''.join(
            p if p in ('/', '\\') else _truncate_path_part(p, max_bytes)
            for p in parts
        )

    def _wrap(orig):
        def _guard(dn, *args, **kwargs):
            return _truncate_name(orig(dn, *args, **kwargs))

        _guard._jm_path_guard = True
        return _guard

    patched = 0
    for modname, mod in list(_sys.modules.items()):
        if not modname.startswith('jmcomic'):
            continue
        fn = getattr(mod, 'fix_windir_name', None)
        if callable(fn) and not getattr(fn, '_jm_path_guard', False):
            try:
                setattr(mod, 'fix_windir_name', _wrap(fn))
                patched += 1
            except Exception:
                pass
    if patched:
        _PATH_GUARD_INSTALLED = True

# 进度下载器：Android 上 core/ 会被当成源码根（顶层模块 jm_progress），
# 桌面仓库里则是 core.jm_progress；两种布局都兼容。
try:                                                      # Android / APK
    from jm_progress import make_progress_downloader, call_with_supported_kwargs
except ImportError:                                       # 仓库根目录运行
    try:
        from core.jm_progress import make_progress_downloader, call_with_supported_kwargs
    except ImportError:                                   # 极旧环境：退化为无细粒度进度
        make_progress_downloader = None
        call_with_supported_kwargs = None

try:                                                      # Android / APK
    from jm_library import JmLibrary
except ImportError:                                       # 仓库根目录运行
    try:
        from core.jm_library import JmLibrary
    except ImportError:
        JmLibrary = None

try:                                                      # Android / APK
    from jm_userdata import JmUserData
except ImportError:                                       # 仓库根目录运行
    try:
        from core.jm_userdata import JmUserData
    except ImportError:
        JmUserData = None

try:                                                      # Android / APK
    from jm_auth import JmAuthManager, JmSecretVault
except ImportError:                                       # 仓库根目录运行
    try:
        from core.jm_auth import JmAuthManager, JmSecretVault
    except ImportError:
        JmAuthManager = None
        JmSecretVault = None

try:                                                      # Android / APK
    from jm_ai_search import ai_search as _ai_search_impl
except ImportError:                                       # 仓库根目录运行
    try:
        from core.jm_ai_search import ai_search as _ai_search_impl
    except ImportError:
        _ai_search_impl = None

try:                                                      # Android / APK
    from jm_ai_agent import (
        agent_search as _ai_agent_impl,
        list_models as _ai_models_impl,
        recommend_model as _ai_recommend_model,
    )
except ImportError:                                       # 仓库根目录运行
    try:
        from core.jm_ai_agent import (
            agent_search as _ai_agent_impl,
            list_models as _ai_models_impl,
            recommend_model as _ai_recommend_model,
        )
    except ImportError:
        _ai_agent_impl = None
        _ai_models_impl = None
        _ai_recommend_model = None

__all__ = ['JmService', 'DEFAULT_CONFIG', 'build_default_config']

# 与 GUI 保持一致的默认配置
DEFAULT_CONFIG = {
    'download_dir': os.path.join(os.path.expanduser('~'), 'Downloads', 'JMComic'),
    'export_mode': 'folder',        # folder / pdf / zip / long / pdf+zip
    'image_suffix': '.jpg',
    'save_cover_file': True,        # 随本子目录保存 cover.jpg
    'metadata_comicinfo': True,     # ComicInfo.xml（Komga/Kavita/Mihon）
    'metadata_calibre': False,      # metadata.opf（Calibre）
    'client_impl': 'api',           # api / html
    'photo_thread': 2,
    'image_thread': 30,
    'retry_times': 3,
    'normalize_zh': 'zh-cn',        # zh-cn / zh-tw / none
    # Android 首页快捷图标 / 底部导航 / 阅读器（桌面端忽略）
    'bottom_tabs': ['home', 'download', 'library', 'profile'],
    'quick_icons': ['download', 'library', 'ranking', 'all'],
    'reader_mode': 'both',          # both / swipe / tap
    'long_scroll': True,            # 长图/PDF 上下滚动阅读；False 时退回切页
    'split_long': True,             # 旧版兼容：long_scroll=False 时切分长图
    'reader_layout': 'single',      # single / dual
    'reader_rtl': False,            # True 时按从右到左显示
    'reader_brightness': -1.0,      # -1 跟随系统；0.05..1.0 覆盖窗口亮度
    'reader_orientation': 'auto',   # auto / portrait / landscape
    'reader_volume_keys': True,     # 音量上=上一页，音量下=下一页
    'detail_cover_long_press': True,  # 详情页长按封面单独下载
    # 本子之神 Agent：OpenAI Chat Completions 兼容接口；Key 存安全库
    'oracle_api_base': 'https://api.openai.com/v1',
    'oracle_api_model': 'gpt-4.1-mini',
    # 导出 PDF/ZIP/长图后自动删除图片文件夹，只保留导出文件
    'delete_images_after_export': True,
}

# 搜索类型：(内部 key, 显示名)
SEARCH_TYPES = (
    ('site',  '站内搜索（关键词，推荐）'),
    ('tag',   '标签搜索（按标签名）'),
    ('ai',    'AI 搜本子（输入想看的类型）'),
    ('month', '月排行榜（无需关键词）'),
    ('week',  '周排行榜（无需关键词）'),
)


def build_default_config(home=None):
    """按平台给出一份合理的默认配置。"""
    cfg = dict(DEFAULT_CONFIG)
    if home:
        cfg['download_dir'] = os.path.join(home, 'JMComic')
    return cfg


_CLOUD_SECRET_KEY_MARKERS = (
    'password', 'passwd', 'token', 'cookie', 'secret',
    'authorization', 'jwt', 'avs', 'credential',
)


def _cloud_safe_value(value, depth=0):
    """把上游账号响应限制为可 JSON 化且不含凭据的普通数据。"""
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return value[:2000]
    if depth >= 5:
        return ''
    if isinstance(value, dict):
        out = {}
        for key, item in list(value.items())[:120]:
            name = str(key)
            lowered = name.lower().replace('_', '').replace('-', '')
            if any(marker in lowered for marker in _CLOUD_SECRET_KEY_MARKERS):
                continue
            out[name] = _cloud_safe_value(item, depth + 1)
        return out
    if isinstance(value, (list, tuple, set)):
        return [
            _cloud_safe_value(item, depth + 1)
            for item in list(value)[:240]
        ]
    raw = getattr(value, 'src_dict', None)
    if isinstance(raw, dict):
        return _cloud_safe_value(raw, depth + 1)
    return str(value)[:2000]


def _cloud_response_mapping(response):
    """兼容 API/HTML 响应对象，提取解密后的普通字典。"""
    if isinstance(response, dict):
        return response
    for attr in ('res_data', 'model_data', 'raw_data'):
        value = getattr(response, attr, None)
        if isinstance(value, dict):
            return value
        raw = getattr(value, 'src_dict', None)
        if isinstance(raw, dict):
            return raw
    json_fn = getattr(response, 'json', None)
    if callable(json_fn):
        try:
            value = json_fn()
        except Exception:
            value = None
        if isinstance(value, dict):
            return value
    return {}


def _cloud_message(response, default=''):
    """提取非敏感操作提示。"""
    for attr in ('msg', 'message'):
        value = getattr(response, attr, None)
        if value:
            return str(value)[:300]
    mapping = _cloud_response_mapping(response)
    value = mapping.get('msg') or mapping.get('message') or default
    return str(value or '')[:300]


def _cloud_like_flag(value):
    """把点赞接口可能返回的 liked/type 归一为布尔状态。"""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        text = value.strip().lower()
        if text in ('true', '1', 'yes', 'like', 'liked', 'add', 'added'):
            return True
        if text in ('false', '0', 'no', 'unlike', 'unliked',
                    'cancel', 'canceled', 'cancelled', 'remove', 'removed'):
            return False
    return None


def _cloud_like_fields(response):
    """保留点赞响应里实际返回的 liked/type（若有）。"""
    mapping = _cloud_response_mapping(response)
    fields = {}
    if isinstance(mapping, dict):
        for key in ('liked', 'type'):
            if key in mapping:
                fields[key] = _cloud_safe_value(mapping[key])
    for key in ('liked', 'type'):
        if key in fields:
            continue
        try:
            value = getattr(response, key, None)
        except Exception:
            value = None
        if value is not None:
            fields[key] = _cloud_safe_value(value)
    if 'liked' in fields:
        flag = _cloud_like_flag(fields['liked'])
        if flag is not None:
            fields['liked'] = flag
        else:
            del fields['liked']
    if 'liked' not in fields and 'type' in fields:
        flag = _cloud_like_flag(fields['type'])
        if flag is not None:
            fields['liked'] = flag
    return fields


def _cloud_text_list(value, limit=30):
    """把实体标签/作者字段归一为有上限的字符串列表。"""
    if value is None:
        return []
    if isinstance(value, str):
        raw_list = [part.strip() for part in value.split(',')]
    elif isinstance(value, (list, tuple, set)):
        raw_list = list(value)
    else:
        raw_list = [value]
    out = []
    seen = set()
    for item in raw_list:
        if isinstance(item, dict):
            item = item.get('name') or item.get('title') or item.get('tag') or ''
        text = str(item or '').strip()
        if not text or text in seen:
            continue
        seen.add(text)
        out.append(text[:120])
        if len(out) >= limit:
            break
    return out


def _cloud_finite_int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _cloud_album_id(value):
    raw = str(value or '').strip().upper()
    if raw.startswith('JM'):
        raw = raw[2:]
    if not raw or len(raw) > 24 or not raw.isdigit():
        raise ValueError('无效的本子 ID')
    return raw


def _cloud_folder_id(value, allow_zero=True):
    raw = str(value if value is not None else '0').strip()
    if not raw or len(raw) > 24 or not raw.isdigit():
        raise ValueError('无效的收藏夹 ID')
    if not allow_zero and raw == '0':
        raise ValueError('请选择具体收藏夹')
    return raw


def _cloud_folder_name(value):
    raw = str(value or '').strip()
    if not raw:
        raise ValueError('请输入收藏夹名称')
    if len(raw) > 40:
        raise ValueError('收藏夹名称不能超过 40 个字符')
    if any(ord(ch) < 32 for ch in raw):
        raise ValueError('收藏夹名称包含非法字符')
    return raw


class JmService(object):
    """jmcomic 业务门面。线程安全（内部只在调用线程上跑，不做共享可变状态）。"""

    def __init__(self, config=None, on_log=None, on_event=None,
                 library_path=None, userdata_path=None, session_path=None,
                 agent_secret_path=None):
        """
        :param config:       配置字典，缺失项用 DEFAULT_CONFIG 补齐
        :param on_log:       on_log(message, level)  —— level ∈ INFO/SUCCESS/WARN/ERROR
        :param on_event:     on_event(kind, payload) —— 进度/结果事件回调，可为 None
        :param library_path: 书架 JSON 路径；为 None 时不记录书架
        :param userdata_path: 收藏 / 阅读进度 JSON 路径；为 None 时不可用
        :param session_path: 账号登录会话安全存储路径；为 None 时不启用账号会话
        :param agent_secret_path: 本子之神模型 API Key 的安全存储路径
        """
        cfg = dict(DEFAULT_CONFIG)
        fallback_agent_key = ''
        if config:
            cfg.update({k: v for k, v in config.items() if v is not None or k == 'normalize_zh'})
            fallback_agent_key = str(cfg.pop('oracle_api_key', '') or '').strip()
        self.config = cfg
        self._on_log = on_log
        self._on_event = on_event

        self.library_path = library_path
        self.library = None
        if library_path and JmLibrary is not None:
            try:
                self.library = JmLibrary(cfg['download_dir'], library_path)
            except Exception:
                self.library = None

        self.userdata_path = userdata_path
        self.userdata = None
        if userdata_path and JmUserData is not None:
            try:
                self.userdata = JmUserData(userdata_path)
            except Exception:
                self.userdata = None

        self.session_path = session_path
        self.auth = None
        # 云写入不做自动重试；同一服务实例内再串行化，避免双击产生
        # 两个并发的新建收藏夹/签到/评论请求。
        self._cloud_write_lock = threading.Lock()
        if session_path and JmAuthManager is not None:
            try:
                self.auth = JmAuthManager(session_path)
            except Exception:
                self.auth = None
        self.agent_secret_path = agent_secret_path
        self.agent_secrets = None
        self._agent_api_key_fallback = fallback_agent_key
        if agent_secret_path and JmSecretVault is not None:
            try:
                self.agent_secrets = JmSecretVault(agent_secret_path)
            except Exception:
                self.agent_secrets = None

    # ------------------------------------------------------------------
    # 内部小工具
    # ------------------------------------------------------------------
    def _log(self, message, level='INFO'):
        if self._on_log:
            try:
                self._on_log(message, level)
            except Exception:
                pass

    def _emit(self, kind, payload=None):
        if self._on_event:
            try:
                self._on_event(kind, payload)
            except Exception:
                pass

    # ------------------------------------------------------------------
    # 本子之神 Agent 密钥（不进入普通配置 JSON / 事件）
    # ------------------------------------------------------------------
    def _oracle_api_key(self):
        if self.agent_secrets is not None:
            try:
                value = str(self.agent_secrets.load() or '').strip()
                if value:
                    return value
            except Exception:
                pass
        return str(self._agent_api_key_fallback or '').strip()

    def set_oracle_api_key(self, value):
        key = str(value or '').strip()
        if not key:
            return self.clear_oracle_api_key()
        if self.agent_secrets is not None:
            if not self.agent_secrets.save(key):
                raise RuntimeError('API Key 安全存储失败')
        else:
            self._agent_api_key_fallback = key
        return True

    def clear_oracle_api_key(self):
        self._agent_api_key_fallback = ''
        if self.agent_secrets is not None:
            self.agent_secrets.clear()
        return True

    def oracle_agent_status(self):
        key = self._oracle_api_key()
        storage = {}
        if self.agent_secrets is not None:
            try:
                storage = self.agent_secrets.status()
            except Exception:
                storage = {}
        return {
            'configured': bool(
                key and
                str(self.config.get('oracle_api_base') or '').strip() and
                str(self.config.get('oracle_api_model') or '').strip()),
            'keyStored': bool(key),
            'secureStorage': bool(storage.get('secureStorage')),
            'storageBackend': str(storage.get('storageBackend') or 'memory'),
        }

    def detect_oracle_models(self, api_base='', api_key=''):
        """读取兼容接口的模型列表，并推荐与当前输入匹配的模型。"""
        if _ai_models_impl is None:
            raise RuntimeError('模型识别模块不可用')
        base = str(
            api_base or self.config.get('oracle_api_base') or '').strip()
        key = str(api_key or self._oracle_api_key() or '').strip()
        if not base:
            raise ValueError('请先填写 API 地址')
        if not key:
            raise ValueError('请先填写 API Key')
        models = _ai_models_impl(base, key)
        current = str(self.config.get('oracle_api_model') or '').strip()
        recommended = (
            _ai_recommend_model(models, current=current)
            if _ai_recommend_model is not None else (models[0] if models else '')
        )
        return {
            'models': models,
            'recommended': recommended,
            'count': len(models),
        }

    # ------------------------------------------------------------------
    # 依赖探测 / 导入
    # ------------------------------------------------------------------
    @staticmethod
    def import_first(name_list):
        """按顺序尝试 `from jmcomic import X`，成功返回该符号，全失败返回 None。

        jmcomic 各版本符号改名频繁（JmApi→JmApiClient 等），
        不能写成一个 `from jmcomic import A, B`，否则任一缺失就整句 ImportError。
        """
        import importlib
        for name in name_list:
            try:
                mod = importlib.import_module('jmcomic')
                obj = getattr(mod, name)
                if obj is not None:
                    return obj
            except Exception:
                continue
        return None

    @staticmethod
    def has_curl_cffi():
        """是否真的具备 curl_cffi 的 Chrome TLS 指纹能力。

        注意：Android/Chaquopy 上装的是**占位包**（curl_cffi.__is_stub__ = True），
        它只是把接口转发给标准 requests，没有 impersonate 能力。
        必须把这种情况判为「不可用」，否则会选中 curl postman，
        把 impersonate='chrome' 传给 requests 而直接 TypeError。
        """
        try:
            import curl_cffi
        except Exception:
            return False

        if getattr(curl_cffi, '__is_stub__', False):
            return False

        # jmcomic 真正用到的是 curl_cffi.requests，顺带确认它可导入
        try:
            from curl_cffi.requests import Session  # noqa: F401
        except Exception:
            return False
        return True

    @staticmethod
    def install_requests_redirect_count_compat():
        """给 requests.Response 补上 curl_cffi 的 redirect_count 属性。

        背景：jmcomic 2.7.9 在 JmClientImpl.search() 和
        require_resp_success_else_raise() 里**无条件**读取
        resp.redirect_count。Android/Chaquopy 上的 curl_cffi 是占位包，
        实际返回 requests.Response，没有这个属性，于是首页榜单、日推检索
        等所有会走这两条路径的请求都会抛：

            AttributeError: 'Response' object has no attribute 'redirect_count'

        curl_cffi 的语义是「已跟随的重定向次数」，requests 对应
        len(resp.history)，补一个只读属性即可。幂等，重复调用无副作用。
        """
        try:
            import requests
        except Exception:
            return False

        resp_cls = requests.Response
        if hasattr(resp_cls, 'redirect_count'):
            return True

        def _redirect_count(self):
            try:
                return len(self.history)
            except Exception:
                return 0

        resp_cls.redirect_count = property(_redirect_count)
        return True

    _REQUESTS_TIMEOUT_FLAG = '_jm_requests_timeout_patched'

    @classmethod
    def install_requests_postman_timeout(cls, timeout=20):
        """给 requests 后端的 jmcomic 请求补一个默认 timeout。

        `common` 的 requests postman 默认不传 timeout，即 requests 的
        “无限等待”。禁漫 API 过载时会先卡 20~30 秒再返回 500，翻页请求
        迟迟不结束，界面就会停在旧的一页。补一个默认 read timeout 后，
        失败/超时会及时触发 jmcomic 的重试与换域名逻辑。

        只包装 postman 的 before_request，不改动 jmcomic 源码；调用方
        显式传入的 timeout 优先。幂等，重复调用无副作用。

        jmcomic 2.7.15+ 已移除内置 requests postman；Android 的 curl_cffi
        占位 Session 会在每个请求上补同样的默认 timeout，因此本函数在该
        路径上返回 False 是预期行为。
        """
        try:
            from common.postman.postman_impl import (
                RequestsPostman, RequestsSessionPostman)
        except Exception:
            return False

        patched = False
        for klass in (RequestsPostman, RequestsSessionPostman):
            original = getattr(klass, 'before_request', None)
            if not callable(original):
                continue
            if getattr(original, cls._REQUESTS_TIMEOUT_FLAG, False):
                continue

            def before_request(self, kwargs, _original=original,
                               _timeout=timeout):
                kwargs = _original(self, kwargs)
                try:
                    kwargs.setdefault('timeout', _timeout)
                except Exception:
                    pass
                return kwargs

            setattr(before_request, cls._REQUESTS_TIMEOUT_FLAG, True)
            klass.before_request = before_request
            patched = True
        return patched

    @classmethod
    def auto_postman_type(cls):
        """HTTP 后端选择。

        jmcomic 的 client.postman.type 支持 curl_cffi / curl_cffi_session /
        requests / requests-session（见 common.postman.postman_impl）。

        没有真实 curl_cffi 的平台（如 Android）退到 requests：
        功能不受影响，只是失去 Chrome TLS 指纹伪装。

        注意：不能直接用官方的 'requests-session'。jmcomic 在
        `JmApiClient.ensure_have_cookies()` 里执行 `self['cookies'] = dict(...)`，
        AbstractSessionPostman.__setitem__ 会把它 setattr 到 session.cookies，
        而 requests.Session.cookies 必须是 RequestsCookieJar，
        直接塞 dict 会在后续请求里炸出
        `'dict' object has no attribute 'extract_cookies'`。
        curl_cffi 的 session 能接受 dict，所以这个坑只在 requests 后端暴露。

        这里注册一个修正版实现（赋值 dict 时自动转 cookiejar）来绕开。
        """
        if cls.has_curl_cffi():
            return 'curl_cffi'
        # jmcomic 2.7.15+ 内置 Postman，只保留 curl_cffi 两种实现。Android
        # 的占位包兼容它们使用的参数，因此直接走内置 session 后端，避免
        # 触发旧 key（requests-session）的兼容警告。
        if cls.uses_internal_postmans():
            return 'curl_cffi_session'
        return cls.register_fixed_requests_postman() or 'requests-session'

    @staticmethod
    def uses_internal_postmans():
        """当前 jmcomic 是否使用自带的 ``jmcomic.common.Postmans``。"""
        try:
            import jmcomic.common as jm_common
            return callable(getattr(
                getattr(jm_common, 'Postmans', None), 'get_impl_clazz', None))
        except Exception:
            return False

    POSTMAN_KEY_FIXED = 'requests-session-jmfix'
    _STUB_POSTMAN_PATCHED = '_jmcomic_stub_new_postman_patched'
    CLIENT_IMPL_ORDER = ('api', 'html')

    # 2026-11-29 实测：www.cdnutc.cc 的 /album 返回正常（章节数正确），
    # 但 /chapter 对任何本子都返回字段齐全、images 为空的实体。
    # jmcomic 会把它当作成功请求，于是：
    #   * 在线阅读报「章节没有可显示的图片」；
    #   * 下载 0 张图也计为成功，书架没有条目。
    # 这类镜像放入隔离名单，静态候选和域名服务器下发的列表都会被过滤。
    _KNOWN_BAD_API_DOMAINS = ('www.cdnutc.cc',)
    _DOMAIN_QUARANTINE = set(_KNOWN_BAD_API_DOMAINS)
    _DOMAIN_QUARANTINE_LOCK = threading.Lock()
    _DOMAIN_PROBE_TIMEOUT = 2.0
    _DOMAIN_PROBE_CACHE_TTL = 30.0
    _DOMAIN_REACHABILITY_CACHE = {}
    _DOMAIN_REACHABILITY_LOCK = threading.Lock()
    _DOMAIN_GUARD_INSTALLED = False

    # 2026-11-17/29 从 jmcomic 官方域名服务器与逐域名实测拿到的移动端 API 域名。
    # jmcomic 内置的静态域名会过期；Android 上如果拿不到在线更新
    # （域名服务器被运营商/网络拦截），就会使用这里的顺序。
    _FALLBACK_API_DOMAINS = (
        'www.cdnutc.club',
        'www.cdnbtd.cc',
        'www.cdngwc.net',
        'www.cdngwc.club',
        'www.cdngwc.cc',
        'www.cdnhjk.net',
    )

    @classmethod
    def api_domain_quarantined(cls, domain):
        domain = str(domain or '').strip()
        if not domain:
            return False
        with cls._DOMAIN_QUARANTINE_LOCK:
            return domain in cls._DOMAIN_QUARANTINE

    @classmethod
    def quarantine_api_domain(cls, domain):
        """把实测返回空章节的镜像加入隔离名单（进程内生效）。"""
        domain = str(domain or '').strip()
        if not domain:
            return False
        with cls._DOMAIN_QUARANTINE_LOCK:
            if domain in cls._DOMAIN_QUARANTINE:
                return False
            cls._DOMAIN_QUARANTINE.add(domain)
        return True

    @classmethod
    def sanitize_api_domains(cls, domains):
        """去掉隔离域名和空项，保持原有顺序。"""
        with cls._DOMAIN_QUARANTINE_LOCK:
            quarantine = set(cls._DOMAIN_QUARANTINE)
        out = []
        for item in domains or []:
            domain = str(item or '').strip()
            if domain and domain not in quarantine:
                out.append(domain)
        return out

    @staticmethod
    def _domain_endpoint(domain):
        """把 jmcomic 域名配置转换成 ``(host, port)``。"""
        value = str(domain or '').strip()
        if not value:
            return None
        try:
            from urllib.parse import urlsplit
            parsed = urlsplit(
                value if '://' in value else 'https://' + value)
            host = parsed.hostname
            if not host:
                return None
            port = parsed.port
            if port is None:
                port = 80 if parsed.scheme == 'http' else 443
            return host, port
        except Exception:
            return None

    @classmethod
    def _probe_domain_tcp(cls, domain, timeout=None):
        """只做 DNS + TCP 建连，快速判断镜像是否当前可达。

        真实 API 请求仍由 jmcomic 完成。这里不发送 HTTP 请求，避免遇到
        Cloudflare、动态 token 或不同客户端实现时产生额外副作用；它只负责
        把当前网络下连 TCP 都建不起来的域名从首选路径移走。
        """
        import socket
        endpoint = cls._domain_endpoint(domain)
        if endpoint is None:
            return False
        try:
            value = float(
                cls._DOMAIN_PROBE_TIMEOUT if timeout is None else timeout)
        except Exception:
            value = 2.0
        try:
            with socket.create_connection(endpoint, timeout=max(0.1, value)):
                return True
        except OSError:
            return False

    @classmethod
    def _domain_reachability_batch(cls, domains, timeout=None):
        """并发探测一组域名，短时间内复用结果，避免每次建客户端都卡住。"""
        import time
        from concurrent.futures import ThreadPoolExecutor

        probe_timeout = cls._DOMAIN_PROBE_TIMEOUT if timeout is None else timeout
        try:
            probe_timeout = max(0.1, float(probe_timeout))
        except Exception:
            probe_timeout = cls._DOMAIN_PROBE_TIMEOUT

        now = time.monotonic()
        result = {}
        pending = []
        with cls._DOMAIN_REACHABILITY_LOCK:
            for domain in domains:
                cached = cls._DOMAIN_REACHABILITY_CACHE.get(domain)
                if cached and cached[0] > now:
                    result[domain] = bool(cached[1])
                elif domain not in pending:
                    pending.append(domain)

        if not pending:
            return result

        executor = ThreadPoolExecutor(
            max_workers=max(1, min(8, len(pending))))
        futures = {
            domain: executor.submit(
                cls._probe_domain_tcp, domain, probe_timeout)
            for domain in pending
        }
        deadline = now + probe_timeout + 0.25
        for domain, future in futures.items():
            remaining = max(0.0, deadline - time.monotonic())
            try:
                reachable = bool(future.result(timeout=remaining))
            except Exception:
                reachable = False
            result[domain] = reachable
            with cls._DOMAIN_REACHABILITY_LOCK:
                cls._DOMAIN_REACHABILITY_CACHE[domain] = (
                    now + cls._DOMAIN_PROBE_CACHE_TTL, reachable)
        # DNS 解析在极少数网络下可能不遵守 socket timeout。不要为了一个
        # 失联域名让初始化继续等待；后台线程会在系统返回后自行结束。
        executor.shutdown(wait=False, cancel_futures=True)
        return result

    @classmethod
    def order_api_domains_by_reachability(cls, domains, timeout=None):
        """返回 ``(排序后的域名, 是否存在可达域名)``。

        可达域名保持原有相对顺序并前置；不可达域名仍作为后备保留，这样
        即使探测时短暂断网，后续恢复网络后仍可重试。
        """
        cleaned = []
        for domain in cls.sanitize_api_domains(domains):
            if domain not in cleaned:
                cleaned.append(domain)
        if not cleaned:
            return [], False

        reachable = cls._domain_reachability_batch(cleaned, timeout=timeout)
        good = [domain for domain in cleaned if reachable.get(domain)]
        bad = [domain for domain in cleaned if not reachable.get(domain)]
        return good + bad, bool(good)

    @classmethod
    def _install_api_domain_guard(cls):
        """让 jmcomic 在线更新下来的域名列表也经过隔离过滤。

        JmApiClient.after_init() 会从域名服务器拉取新列表，然后
        update_old_api_domain() 直接覆盖客户端的 domain_list。只改
        JmModuleConfig.DOMAIN_API_LIST 拦不住服务器下发的坏镜像，所以
        在这里包装一次覆盖入口（App 与桌面都走同步客户端）。
        """
        if cls._DOMAIN_GUARD_INSTALLED:
            return
        try:
            from jmcomic.jm_client_impl import JmApiClient
        except Exception:
            try:
                from jmcomic import JmApiClient
            except Exception:
                return

        original = getattr(JmApiClient, 'update_old_api_domain', None)
        if not callable(original):
            return
        if getattr(original, '_jm_quarantine_guard', False):
            cls._DOMAIN_GUARD_INSTALLED = True
            return

        def update_old_api_domain(self, new_server_list):
            sanitized = cls.sanitize_api_domains(new_server_list or [])
            if not sanitized:
                return None
            ranked, _reachable = cls.order_api_domains_by_reachability(
                sanitized)
            if not ranked:
                return None
            return original(self, ranked)

        update_old_api_domain._jm_quarantine_guard = True
        JmApiClient.update_old_api_domain = update_old_api_domain
        cls._DOMAIN_GUARD_INSTALLED = True

    @classmethod
    def ensure_api_domain_candidates(cls):
        """并入候选域名，剔除隔离镜像，并把当前可达域名排到最前。

        返回 True 表示至少探测到一个可达域名，False 表示当前全部不可达，
        None 表示 jmcomic 尚未提供可修改的域名列表。
        """
        try:
            from jmcomic import JmModuleConfig
        except Exception:
            return None
        cls._install_api_domain_guard()
        try:
            domains = getattr(JmModuleConfig, 'DOMAIN_API_LIST', None)
            if not isinstance(domains, list):
                return None
            # 原地过滤：jmcomic 的 new_jm_client 直接引用这个 list
            domains[:] = cls.sanitize_api_domains(domains)
            for domain in reversed(cls._FALLBACK_API_DOMAINS):
                # 回退列表同样要遵守隔离名单；否则一次实测失败的镜像
                # 会在每次 make_option() 时被重新插回队首，隔离形同虚设。
                if (domain and domain not in domains and
                        not cls.api_domain_quarantined(domain)):
                    domains.insert(0, domain)
            if not domains:
                return None
            ranked, reachable = cls.order_api_domains_by_reachability(domains)
            domains[:] = ranked
            return reachable
        except Exception:
            return None

    @classmethod
    def register_fixed_requests_postman(cls):
        """把「能正确处理 dict cookies」的 requests-session 注册进组件表。

        必须同时照顾两套注册表：
          * jmcomic 2.7.9 使用外部 commonX 的 ComponentRegistry；
          * jmcomic 2.7.12 使用自带的 ``jmcomic.common.Postmans``。
        以前只注册了前者，2.7.12 上会返回一个「注册成功」的 key，但
        ``Postmans.create`` 在自己的字典里找不到它，客户端初始化直接失败
        （表现为排行榜 / 搜索 / AI 搜本子全部报错）。

        :return: 注册成功的 postman_key；两边都失败返回 None
        """
        key = cls.POSTMAN_KEY_FIXED
        registered = False

        # ---- 旧版：commonX 组件注册表（jmcomic 2.7.9 / Android） ----
        try:
            from common.base.registry import ComponentRegistry
            from common.postman.postman_api import Postman as CommonPostman
            from common.postman.postman_impl import (
                RequestsSessionPostman as CommonSessionPostman,
            )
            impls = ComponentRegistry.get_all_impl(CommonPostman)
            if key not in impls:
                class _FixedCommonPostman(CommonSessionPostman):
                    postman_key = key

                    def __setitem__(self, k, v):
                        if k == 'cookies' and not hasattr(v, 'extract_cookies'):
                            import requests
                            try:
                                v = requests.sessions.cookiejar_from_dict(
                                    dict(v or {}))
                            except Exception:
                                pass
                        return super().__setitem__(k, v)

                impls[key] = _FixedCommonPostman
            registered = True
        except Exception:
            pass

        # ---- 2.7.12：jmcomic 内置 Postmans.impl_clazz_dict ----
        try:
            import jmcomic.common as _jm_common
            JmPostmans = getattr(_jm_common, 'Postmans', None)
            JmSessionPostman = getattr(
                _jm_common, 'RequestsSessionPostman', None)
            impls = getattr(JmPostmans, 'impl_clazz_dict', None)
            if impls is not None and JmSessionPostman is not None:
                if key not in impls:
                    class _FixedJmPostman(JmSessionPostman):
                        postman_key = key

                    impls[key] = _FixedJmPostman
                registered = True
        except Exception:
            pass

        return key if registered else None

    @classmethod
    def install_stub_postman_fallback(cls):
        """把 jmcomic 内部硬编码的 curl_cffi 会话工厂替换成 requests 实现。

        背景：jmcomic 的 `JmModuleConfig.get_html_url()` /
        `get_html_domain_all()` 在没有传入 postman 时会调用
        `JmModuleConfig.new_postman(session=True)`，而该方法固定构造
        `CurlCffiSessionPostman`，并把 `impersonate='chrome'` 传给
        `curl_cffi.requests.Session`。

        Android/Chaquopy 上安装的 curl_cffi 是占位包（`__is_stub__ = True`），
        它的 `Session` 实际就是 `requests.Session`，不接受 `impersonate`，
        于是客户端初始化直接失败：

            Session.__init__() got an unexpected keyword argument 'impersonate'

        option 里的 `client.postman.type` 只能控制客户端自己的 postman，控制
        不到 jmcomic 模块级创建的这个临时 postman（html 客户端的域名探测就会
        走这条路），所以必须在模块层替换一次。仅在 curl_cffi 不可用时生效。

        jmcomic 2.7.15+ 的模块级和新客户端都统一使用
        ``jmcomic.common.Postmans``。升级后的 Android 占位包已经直接兼容其
        ``discard_cookies`` / ``impersonate`` 参数，因此该路径无需再替换
        模块方法，也无需安装已废弃的外部 commonX。

        :return: True 表示替换成功或早已替换；False 表示 jmcomic 不可导入
        """
        try:
            from jmcomic import JmModuleConfig
        except Exception:
            return False

        if getattr(JmModuleConfig, cls._STUB_POSTMAN_PATCHED, False):
            return True
        if cls.uses_internal_postmans():
            try:
                setattr(JmModuleConfig, cls._STUB_POSTMAN_PATCHED, True)
            except Exception:
                pass
            return True

        postman_key = cls.register_fixed_requests_postman() or 'requests-session'

        @classmethod
        def _new_postman(_cls, session=False, **kwargs):
            # Android 上的请求后端没有 TLS 指纹能力，impersonate 必须丢弃，
            # 否则会被 merge_kwargs 传给 requests。
            kwargs.pop('impersonate', None)
            # html 域名探测走这里；网络被阻断时不要无限等待
            kwargs.setdefault('timeout', 15)
            try:
                kwargs.setdefault('headers', JmModuleConfig.new_html_headers())
            except Exception:
                pass
            try:
                kwargs.setdefault('proxies', JmModuleConfig.DEFAULT_PROXIES)
            except Exception:
                pass

            from common import Postmans
            impl = postman_key if session else 'requests'
            try:
                return Postmans.get_impl_clazz(impl).create(**kwargs)
            except Exception:
                from common.postman.postman_impl import RequestsSessionPostman
                return RequestsSessionPostman.create(**kwargs)

        JmModuleConfig.new_postman = _new_postman
        try:
            setattr(JmModuleConfig, cls._STUB_POSTMAN_PATCHED, True)
        except Exception:
            pass
        return True

    # ------------------------------------------------------------------
    # 图像解码：Android 上 Pillow 没有 WebP，用平台解码器兜底
    # ------------------------------------------------------------------
    ANDROID_DECODER_CLASS = 'com.jmcomic.gui.ImageDecodeBridge'

    @classmethod
    def _android_decode_raw(cls, data):
        """调用 Android 平台解码器，返回 PIL.Image 或 None。

        只有 Chaquopy 环境（能 import java）且桥接类存在时才可能成功；
        桌面版一定返回 None，因此下面的补丁在桌面版是空操作。
        """
        if not data:
            return None
        try:
            from java import jclass          # Chaquopy 专属
        except Exception:
            return None

        try:
            bridge = jclass(cls.ANDROID_DECODER_CLASS)
            raw = bridge.decodeToRaw(bytes(data))
            if raw is None:
                return None
            raw = bytes(raw)
            if len(raw) < 8:
                return None
            w = int.from_bytes(raw[0:4], 'big')
            h = int.from_bytes(raw[4:8], 'big')
            need = w * h * 3
            if w <= 0 or h <= 0 or len(raw) - 8 < need:
                return None
            from PIL import Image
            return Image.frombytes('RGB', (w, h), raw[8:8 + need])
        except Exception:
            return None

    @classmethod
    def install_android_image_codec(cls):
        """给 jmcomic 的图片打开逻辑加一层「平台解码」兜底。

        背景：Chaquopy 的 Pillow 没编译 WebP（缺 PIL/_webp.so），而禁漫图片
        就是 WebP；jmcomic 的解密算法又必须用 PIL 读像素（size/crop/paste），
        所以不能简单跳过 PIL，只能让它能打开。

        做法：包一层 JmImageTool.open_image —— PIL 打不开时改用 Android
        BitmapFactory 解码成裸 RGB，再组装成 PIL.Image 交回去。

        :return: 是否安装了补丁（桌面版返回 False，行为完全不变）
        """
        if getattr(cls, '_android_codec_installed', False):
            return True
        # 先探活：桌面 / 非 Chaquopy 环境直接退出，完全不碰 jmcomic
        if not cls._has_java_bridge():
            return False

        try:
            from jmcomic import jm_toolkit
        except Exception:
            return False

        target = None
        for name in ('JmImageTool', 'JmcomicText'):
            cand = getattr(jm_toolkit, name, None)
            if cand is not None and hasattr(cand, 'open_image'):
                target = cand
                break
        if target is None:
            return False
        if getattr(target, '_jm_android_codec_patched', False):
            cls._android_codec_installed = True
            return True

        original = target.open_image.__func__

        def open_image(cls_, fp, _orig=original):
            if isinstance(fp, str):
                return _orig(cls_, fp)
            try:
                return _orig(cls_, fp)
            except Exception:
                img = JmService._android_decode_raw(fp)
                if img is None:
                    raise
                return img

        target.open_image = classmethod(open_image)
        target._jm_android_codec_patched = True
        cls._android_codec_installed = True
        return True

    @staticmethod
    def _has_java_bridge():
        """判断当前是否具备 Android 平台解码能力（Chaquopy 环境 + 桥接类存在）。"""
        try:
            from java import jclass          # Chaquopy 专属
        except Exception:
            return False
        try:
            cls_obj = jclass(JmService.ANDROID_DECODER_CLASS)
            return cls_obj is not None
        except Exception:
            return False

    def probe(self):
        """探测 jmcomic 是否可用，返回 (ok, version, messages)。"""
        version = '未知版本'
        try:
            import jmcomic  # noqa: F401
            version = getattr(jmcomic, '__version__', '已安装(版本未知)')
        except Exception as e:
            return False, version, ["未安装 jmcomic（{}）".format(e)]

        missing = [n for n in ('JmOption', 'download_album')
                   if self.import_first([n]) is None]
        if missing:
            return False, version, [
                "当前 jmcomic({}) 缺少关键符号：{}".format(version, " / ".join(missing))]

        messages = []
        if self.import_first(['Feature']) is None:
            messages.append("缺少 Feature，PDF/ZIP/长图 导出不可用")
        if not self.has_curl_cffi():
            if self.uses_internal_postmans():
                messages.append(
                    "当前环境无原生 curl_cffi TLS 指纹能力，已启用 Android 兼容请求后端")
            else:
                messages.append("未检测到 curl_cffi，已自动使用 requests 后端（不影响下载）")

        configured_impl = self._normalize_client_impl(self.config.get('client_impl'))
        # 先快速确认当前网络能否连上任一镜像。全部超时时不把网络问题误报成
        # jmcomic 依赖损坏；依赖类仍可用，所以界面应继续初始化，后续可重试。
        domain_state = self.ensure_api_domain_candidates()
        if (domain_state is False and
                self.client_class_available(configured_impl)):
            messages.append(
                "当前网络不可用或禁漫镜像均连接超时；"
                "jmcomic 依赖已就绪，联网后可重试")
            return True, version, messages
        try:
            impl, _client = self.ensure_working_client_impl(configured_impl)
        except Exception as e:
            if (self._looks_like_network_error(e) and
                    (self.client_class_available('api') or
                     self.client_class_available('html'))):
                messages.append(
                    "网络暂不可用（{}）；jmcomic 依赖已就绪，联网后可重试".format(e))
                return True, version, messages
            return False, version, ["jmcomic 客户端初始化失败：{}".format(e)]
        if impl != configured_impl:
            messages.append(
                "{} 客户端不可用，已自动切换为 {} 客户端（可在设置页保存）".format(
                    configured_impl, impl))
        return True, version, messages

    @classmethod
    def client_class_available(cls, client_impl):
        """当前已安装的 jmcomic 是否具备指定客户端实现。"""
        impl = cls._normalize_client_impl(client_impl)
        names = (['JmApiClient', 'JmApi'] if impl == 'api'
                 else ['JmHtmlClient', 'JmHtml'])
        for name in names:
            candidate = cls.import_first([name])
            if candidate is not None and hasattr(
                    candidate, 'get_album_detail'):
                return True
        return False

    @staticmethod
    def _looks_like_network_error(exc):
        """把连接/域名错误与缺依赖、API 不兼容等本地错误区分开。"""
        text = '{} {}'.format(type(exc).__name__, str(exc)).lower()
        markers = (
            'timed out', 'timeout', 'failed to establish a new connection',
            'name resolution', 'name or service not known',
            'nodename nor servname', 'no address associated',
            'temporary failure in name resolution', 'connection refused',
            'connection reset', 'unreachable',
            'software caused connection abort', 'proxyerror', 'dns',
        )
        return any(marker in text for marker in markers)

    # ------------------------------------------------------------------
    # JmOption
    # ------------------------------------------------------------------
    @staticmethod
    def normalize_retry_times(value):
        """0 是合法值（不重试），不能被 ``or 3`` 误改成 3。"""
        if value in (None, ''):
            return 3
        try:
            return max(0, int(value))
        except (TypeError, ValueError):
            return 3

    def make_option(self, extra_config=None):
        """按当前配置生成 jmcomic.JmOption（兼容 1.x 的 create_option 与 2.x 的 JmOption.default）。"""
        # jmcomic 2.7.9 无条件读取 resp.redirect_count；requests 后端没有该属性
        self.install_requests_redirect_count_compat()
        # Android 单文件名 255 字节上限：超长标题会导致下载 FileNotFoundError
        try:
            install_jmcomic_path_length_guard()
        except Exception:
            pass
        # 在线域名更新失败时仍有可用候选（Android 上尤其重要）
        self.ensure_api_domain_candidates()
        config = dict(self.config)
        if extra_config:
            config.update(extra_config)

        curl_cffi_ok = self.has_curl_cffi()
        if not curl_cffi_ok:
            # 覆盖 jmcomic 模块级 new_postman(session=True) 的硬编码 curl_cffi 会话
            self.install_stub_postman_fallback()
            # requests 后端默认不设 timeout；服务端过载时翻页会长时间卡住。
            self.install_requests_postman_timeout()

        postman_type = config.get('postman_type') or self.auto_postman_type()
        if not curl_cffi_ok and str(postman_type).startswith('curl_cffi'):
            # 配置里残留 curl 后端（桌面配置同步/手写 option）时强制降级
            postman_type = self.auto_postman_type()
        download_dir = config['download_dir']
        try:
            os.makedirs(download_dir, exist_ok=True)
        except Exception:
            pass
        retry_times = self.normalize_retry_times(config.get('retry_times'))

        option_dict = {
            'dir_rule': {'base_dir': download_dir},
            'download': {
                'image': {'suffix': config.get('image_suffix') or None},
                'cover': bool(config.get('save_cover_file')),
                'threading': {
                    'photo': int(config.get('photo_thread') or 2),
                    'image': int(config.get('image_thread') or 30),
                },
            },
            'client': {
                'impl': config.get('client_impl') or 'api',
                'retry_times': retry_times,
                'postman': {'type': postman_type},
            },
            'log': {'level': 'INFO'},
        }

        option = None
        create_option = self.import_first(['create_option'])
        if create_option is not None:
            try:
                option = create_option(option_dict=option_dict)
            except Exception:
                option = None

        if option is None:
            JmOption = self.import_first(['JmOption'])
            if JmOption is None:
                raise RuntimeError("未安装 jmcomic 或版本过旧：找不到 JmOption/create_option")
            option = JmOption.default()
            for setter in (
                lambda: setattr(option.dir_rule, 'base_dir', download_dir),
                lambda: option.download['image'].__setitem__(
                    'suffix', config.get('image_suffix') or None),
                lambda: option.download.__setitem__(
                    'cover', bool(config.get('save_cover_file'))),
                lambda: option.download['threading'].__setitem__(
                    'photo', int(config.get('photo_thread') or 2)),
                lambda: option.download['threading'].__setitem__(
                    'image', int(config.get('image_thread') or 30)),
                lambda: option.client.__setitem__(
                    'impl', config.get('client_impl') or 'api'),
                lambda: option.client.__setitem__(
                    'retry_times', retry_times),
                lambda: option.client['postman'].__setitem__('type', postman_type),
            ):
                try:
                    setter()
                except Exception:
                    pass

        # 中文转换：'不转换' 用 'none' 表示，需显式写 None 才是真的不转
        normalize_zh = config.get('normalize_zh')
        is_tw = normalize_zh == 'zh-tw'
        is_cn = normalize_zh == 'zh-cn'
        value = 'zh-tw' if is_tw else ('zh-cn' if is_cn else None)
        try:
            option.set_normalize_zh(is_tw)
        except Exception:
            pass
        try:
            option.dir_rule.normalize_zh = value
        except Exception:
            pass
        self._apply_auth_to_option(option)
        return option

    # ------------------------------------------------------------------
    # 客户端 / 详情
    # ------------------------------------------------------------------
    @classmethod
    def _normalize_client_impl(cls, client_impl):
        impl = str(client_impl or 'api').strip().lower()
        return impl if impl in cls.CLIENT_IMPL_ORDER else 'api'

    def ensure_working_client_impl(self, client_impl=None, domain_list=None):
        """返回 (可用的客户端实现名, 已实例化的 client)。

        按配置的首选 api/html 先试；初始化失败（典型：html 网页端解析
        域名时连不上 jm365.work）自动换另一个，并把可用实现写回
        self.config['client_impl']，让后续下载/搜索复用。

        传 domain_list 时只按该列表创建同一实现（用于坏镜像的逐域名
        探测），不会切换到 html，也不会把该列表写回配置。
        """
        primary = self._normalize_client_impl(
            client_impl if client_impl is not None else self.config.get('client_impl'))
        candidates = [primary] + [x for x in self.CLIENT_IMPL_ORDER if x != primary]
        if domain_list:
            candidates = [primary]
        last_err = None
        for idx, impl in enumerate(candidates):
            try:
                option = self.make_option({'client_impl': impl})
                if domain_list:
                    try:
                        client = option.new_jm_client(
                            domain_list=list(domain_list))
                    except TypeError:
                        # 极旧版本没有 domain_list 参数：退回默认列表
                        client = option.new_jm_client()
                else:
                    client = option.new_jm_client()
                self._apply_auth_to_client(client)
                if not callable(getattr(client, 'get_album_detail', None)):
                    raise RuntimeError(
                        "客户端 {} 缺少 get_album_detail（jmcomic 版本可能过旧）".format(impl))
            except Exception as e:
                last_err = e
                if idx + 1 < len(candidates):
                    self._log(
                        "{} 客户端初始化失败（{}），尝试 {} 客户端".format(
                            impl, e, candidates[idx + 1]), 'WARN')
                continue

            if impl != primary:
                self._log(
                    "{} 客户端不可用，已自动切换为 {} 客户端".format(primary, impl), 'WARN')
                try:
                    self.config['client_impl'] = impl
                except Exception:
                    pass
            return impl, client

        raise last_err if last_err is not None else RuntimeError(
            "没有可用的 jmcomic 客户端（api/html 均初始化失败）")

    def build_client(self, client_impl=None, domain_list=None):
        """创建 jmcomic 客户端（api/html 自动回退，最后回退显式类名）。"""
        impl = self._normalize_client_impl(
            client_impl if client_impl is not None else self.config.get('client_impl'))
        try:
            _impl, client = self.ensure_working_client_impl(
                client_impl, domain_list=domain_list)
            return client
        except Exception as e:
            last_err = e

        if domain_list:
            # 指定域名的探测失败就如实上报，不能退回「任意域名」的客户端
            # 再把坏镜像的数据当成成功结果。
            raise last_err if last_err is not None else RuntimeError(
                "无法用指定域名创建 jmcomic 客户端")

        names = ['JmApiClient', 'JmApi'] if impl == 'api' else ['JmHtmlClient', 'JmHtml']
        cls = self.import_first(names) or self.import_first(
            ['JmcomicClient', 'JmClient'])
        if cls is None:
            raise RuntimeError(
                "当前 jmcomic 缺少客户端类（JmApiClient/JmApi/JmHtmlClient/"
                "JmcomicClient/JmClient）：" + (str(last_err) or ""))
        try:
            client = cls()
            self._apply_auth_to_client(client)
            return client
        except Exception as e:
            raise RuntimeError("实例化 jmcomic 客户端失败：{}".format(e))

    def build_client_exact(self, client_impl):
        """严格创建指定实现，不自动切换，也不修改全局配置。"""
        impl = self._normalize_client_impl(client_impl)
        option = self.make_option({'client_impl': impl})
        try:
            client = option.new_jm_client()
        except Exception as option_error:
            names = (['JmApiClient', 'JmApi'] if impl == 'api'
                     else ['JmHtmlClient', 'JmHtml'])
            cls = self.import_first(names)
            if cls is None:
                raise RuntimeError(
                    "无法创建 {} 客户端：{}".format(impl, option_error))
            try:
                client = cls()
            except Exception as class_error:
                raise RuntimeError(
                    "无法创建 {} 客户端：{}".format(impl, class_error))
        self._apply_auth_to_client(client)
        if not callable(getattr(client, 'get_album_detail', None)):
            raise RuntimeError(
                "{} 客户端缺少 get_album_detail（jmcomic 版本可能过旧）".format(impl))
        return client

    def _apply_auth_to_option(self, option):
        if self.auth is None:
            return False
        try:
            return self.auth.apply_to_option(option)
        except Exception:
            return False

    def _apply_auth_to_client(self, client):
        if self.auth is None:
            return False
        try:
            return self.auth.apply_to_client(client)
        except Exception:
            return False

    def auth_status(self):
        if self.auth is None:
            return {
                'loggedIn': False,
                'username': '',
                'userId': '',
                'remember': False,
                'passwordStored': False,
                'persisted': False,
                'secureStorage': False,
                'storageBackend': 'disabled',
                'verifiedAt': 0,
            }
        return self.auth.status()

    def _auth_client(self):
        try:
            return self.build_client_exact('api')
        except Exception:
            return self.build_client()

    @staticmethod
    def _reset_client_auth(client):
        try:
            client['cookies'] = {}
        except Exception:
            pass
        for attr in ('_username', '_user_id', 'jwt_token'):
            try:
                setattr(client, attr, None)
            except Exception:
                pass

    def login(self, username, password, remember=True, save_password=True):
        if self.auth is None or JmAuthManager is None:
            raise RuntimeError("当前运行环境未启用账号会话存储")
        username = str(username or '').strip()
        password = str(password or '')
        if not username:
            raise ValueError("请输入用户名")
        if not password:
            raise ValueError("请输入密码")
        client = self._auth_client()
        login_fn = getattr(client, 'login', None)
        if not callable(login_fn):
            raise RuntimeError("当前 jmcomic 客户端不支持登录")
        self._reset_client_auth(client)
        try:
            login_fn(username, password)
        except Exception as e:
            message = str(e) or e.__class__.__name__
            if password:
                message = message.replace(password, '***')
            raise RuntimeError("登录失败：{}".format(message[:300])) from e

        session = JmAuthManager.capture_client_session(client, username)
        if not session.get('cookies'):
            raise RuntimeError("登录成功但未获取到有效会话 Cookie")
        status = self.auth.set_session(
            username=session.get('username') or username,
            cookies=session.get('cookies') or {},
            user_id=session.get('user_id') or '',
            jwt_token=session.get('jwt_token') or '',
            password=password if save_password else '',
            remember=remember,
            save_password=save_password,
        )
        self._log("登录成功：{}".format(
            status.get('username') or username), 'SUCCESS')
        return status

    def refresh_login(self):
        if self.auth is None:
            raise RuntimeError("当前运行环境未启用账号会话存储")
        if not self.auth.is_logged_in():
            raise RuntimeError("尚未登录")
        username = self.auth.username
        password = self.auth.password
        if username and password:
            return self.login(
                username, password,
                remember=self.auth.remember, save_password=True)

        client = self._auth_client()
        # 没有保存密码时不能只访问公开资料接口：部分 API 的旧 JWT 会让
        # /favorite 判定过期，而 /useredit 仍能返回资料。用收藏列表做
        # 只读校验，才能真实反映云收藏等受保护功能是否可用。
        favorite_validator = getattr(client, 'favorite_folder', None)
        validate_fn = favorite_validator
        if not callable(validate_fn):
            validate_fn = getattr(client, 'get_user_profile', None)
        if not callable(validate_fn):
            status = self.auth.mark_verified()
            self._log("已重新应用登录会话（当前客户端不支持资料校验）", 'INFO')
            return status
        try:
            if callable(favorite_validator):
                favorite_validator(page=1, order_by='mr', folder_id='0')
            else:
                validate_fn()
        except Exception as e:
            message = str(e) or e.__class__.__name__
            raise RuntimeError("会话已失效，请重新登录：{}".format(
                message[:300])) from e
        status = self.auth.mark_verified()
        self._log("登录会话有效，已刷新校验时间", 'SUCCESS')
        return status

    def logout(self):
        if self.auth is None:
            raise RuntimeError("当前运行环境未启用账号会话存储")
        status = self.auth.logout()
        self._log("已退出登录", 'INFO')
        return status

    # ------------------------------------------------------------------
    # 云端账号数据 / 互动
    # ------------------------------------------------------------------
    def _cloud_client(self):
        status = self.auth_status()
        if not status.get('loggedIn'):
            raise RuntimeError("请先登录账号")
        client = self._auth_client()
        return client, status

    @staticmethod
    def _cloud_callable(client, name):
        fn = getattr(client, name, None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持云端功能：{}".format(name))
        return fn

    def _cloud_write(self, client, name, *args, **kwargs):
        """串行执行账号写操作；上游方法自身负责禁止非幂等自动重试。"""
        fn = self._cloud_callable(client, name)
        lock = getattr(self, '_cloud_write_lock', None)
        if lock is None:
            lock = threading.Lock()
            self._cloud_write_lock = lock
        with lock:
            return fn(*args, **kwargs)

    @staticmethod
    def _cloud_album_entry(album_id, info):
        raw = getattr(info, 'src_dict', info)
        if not isinstance(raw, dict):
            raw = {}
        title = str(raw.get('name') or raw.get('title') or
                    ('JM' + str(album_id))).strip()
        category = raw.get('category')
        category_title = ''
        if isinstance(category, dict):
            category_title = str(category.get('title') or
                                 category.get('name') or '')
        elif category:
            category_title = str(category)
        sub = raw.get('category_sub') or raw.get('categorySub')
        sub_title = ''
        if isinstance(sub, dict):
            sub_title = str(sub.get('title') or sub.get('name') or '')
        elif sub:
            sub_title = str(sub)
        cover = raw.get('image') or raw.get('cover') or raw.get('cover_url') or ''
        return {
            'id': str(album_id),
            'title': title[:300],
            'authors': _cloud_text_list(
                raw.get('authors') if raw.get('authors') is not None
                else raw.get('author')
            ),
            'tags': _cloud_text_list(raw.get('tags')),
            'description': str(raw.get('description') or '')[:1200],
            'category': category_title[:80],
            'categorySub': sub_title[:80],
            'latestEpisode': str(
                raw.get('latest_ep') or raw.get('latestEpisode') or ''
            )[:160],
            'latestAlbumId': str(
                raw.get('latest_ep_aid') or raw.get('latestAlbumId') or ''
            )[:24],
            'seriesId': str(
                raw.get('series_id') or raw.get('seriesId') or '0'
            )[:24],
            'image': str(cover)[:1000] if isinstance(cover, str) else '',
        }

    @classmethod
    def _cloud_page_payload(cls, page_obj, requested_page=1):
        content = list(getattr(page_obj, 'content', None) or [])
        items = []
        for entry in content:
            aid = ''
            info = None
            if isinstance(entry, (tuple, list)) and len(entry) >= 2:
                aid, info = entry[0], entry[1]
            elif isinstance(entry, dict):
                info = entry
                aid = entry.get('id') or entry.get('aid') or entry.get('album_id')
            elif hasattr(entry, 'album_id'):
                info = {
                    'name': getattr(entry, 'name', ''),
                    'tags': getattr(entry, 'tags', []),
                    'image': getattr(entry, 'cover', ''),
                    'description': getattr(entry, 'description', ''),
                }
                aid = getattr(entry, 'album_id', '')
            if not aid or not str(aid).isdigit():
                continue
            items.append(cls._cloud_album_entry(str(aid), info))
        total = _cloud_finite_int(getattr(page_obj, 'total', len(items)),
                                  len(items))
        total = max(0, total)
        page_count = _cloud_finite_int(
            getattr(page_obj, 'page_count', 0), 0
        )
        if page_count <= 0 and total > 0 and items:
            page_count = (total + len(items) - 1) // len(items)
        return {
            'items': items,
            'total': total,
            'page': max(1, _cloud_finite_int(requested_page, 1)),
            'pageCount': max(0, page_count),
        }

    @staticmethod
    def _cloud_folders(page_obj):
        folders = []
        seen = set()
        for raw in list(getattr(page_obj, 'folder_list', None) or []):
            data = getattr(raw, 'src_dict', raw)
            if not isinstance(data, dict):
                continue
            fid = str(data.get('FID') or data.get('fid') or
                      data.get('id') or '').strip()
            if not fid or fid in seen:
                continue
            seen.add(fid)
            folders.append({
                'id': fid[:24],
                'name': str(data.get('name') or data.get('title') or
                            ('收藏夹 ' + fid))[:80],
                'count': max(0, _cloud_finite_int(
                    data.get('count') if data.get('count') is not None
                    else data.get('total'), 0
                )),
            })
        return folders

    def cloud_profile(self):
        """读取当前登录用户资料，并剔除所有凭据字段。"""
        client, status = self._cloud_client()
        fn = self._cloud_callable(client, 'get_user_profile')
        user_id = str(status.get('userId') or '').strip()
        response = fn(user_id=user_id) if user_id else fn()
        raw = _cloud_response_mapping(response)
        safe = _cloud_safe_value(raw)
        if not isinstance(safe, dict):
            safe = {}
        badges = []
        for item in list(raw.get('badges') or [])[:20]:
            if isinstance(item, dict):
                item = item.get('name') or item.get('title') or ''
            text = str(item or '').strip()
            if text:
                badges.append(text[:80])
        return {
            'userId': str(raw.get('uid') or raw.get('user_id') or
                          user_id or '')[:24],
            'username': str(raw.get('username') or
                            status.get('username') or '')[:120],
            'avatar': str(raw.get('photo') or raw.get('avatar') or '')[:1000],
            'level': _cloud_finite_int(raw.get('level'), 0),
            'levelName': str(raw.get('level_name') or
                             raw.get('levelName') or '')[:80],
            'exp': str(raw.get('exp') or '')[:40],
            'expPercent': _cloud_finite_int(
                raw.get('expPercent') if raw.get('expPercent') is not None
                else raw.get('exp_percent'), 0
            ),
            'coin': _cloud_finite_int(
                raw.get('coin') if raw.get('coin') is not None
                else raw.get('jcoin'), 0
            ),
            'favoriteCount': _cloud_finite_int(
                raw.get('album_favorites') or raw.get('favoriteCount'), 0
            ),
            'favoriteMax': _cloud_finite_int(
                raw.get('album_favorites_max') or
                raw.get('favoriteMax'), 0
            ),
            'badges': badges,
            'details': safe,
        }

    def cloud_favorites(self, page=1, folder_id='0', order_by='mr'):
        """读取服务端收藏夹列表与本子分页。"""
        page = max(1, _cloud_finite_int(page, 1))
        folder_id = _cloud_folder_id(folder_id, allow_zero=True)
        order_by = str(order_by or 'mr')
        if order_by not in ('mr', 'mp'):
            raise ValueError("不支持的收藏排序")
        client, _status = self._cloud_client()
        fn = self._cloud_callable(client, 'favorite_folder')
        try:
            page_obj = fn(page=page, order_by=order_by, folder_id=folder_id)
        except Exception as e:
            if e.__class__.__name__ != 'AuthExpiredException':
                raise
            # 2.7.17 的移动端 /favorite 会把仍可用的会话判成 auth_fail。
            # 登录 Cookie 仍可访问网页端受保护列表，自动用同一会话只读回退。
            self._log(
                "移动端收藏接口判定会话过期，改用网页端只读收藏列表",
                'WARN')
            fallback = self.build_client_exact('html')
            fallback_fn = self._cloud_callable(
                fallback, 'favorite_folder')
            page_obj = fallback_fn(
                page=page, order_by=order_by, folder_id=folder_id)
        payload = self._cloud_page_payload(page_obj, page)
        payload['folderId'] = folder_id
        payload['folders'] = self._cloud_folders(page_obj)
        return payload

    def cloud_favorite_add(self, album_id, folder_id='0'):
        album_id = _cloud_album_id(album_id)
        folder_id = _cloud_folder_id(folder_id, allow_zero=True)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'add_favorite_album', album_id, folder_id=folder_id
        )
        message = _cloud_message(response, '已加入云端收藏')
        self._log("已加入云端收藏：JM{}".format(album_id), 'SUCCESS')
        return {'ok': True, 'id': album_id, 'folderId': folder_id,
                'message': message}

    def cloud_favorite_remove(self, album_id, folder_id='0'):
        album_id = _cloud_album_id(album_id)
        folder_id = _cloud_folder_id(folder_id, allow_zero=True)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'delete_favorite_album', album_id, folder_id=folder_id
        )
        message = _cloud_message(response, '已从云端收藏移除')
        self._log("已取消云端收藏：JM{}".format(album_id), 'INFO')
        return {'ok': True, 'id': album_id, 'folderId': folder_id,
                'message': message}

    def cloud_favorite_move(self, album_id, folder_id):
        album_id = _cloud_album_id(album_id)
        folder_id = _cloud_folder_id(folder_id, allow_zero=False)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'move_favorite_album', album_id, folder_id
        )
        message = _cloud_message(response, '已移动收藏夹')
        return {'ok': True, 'id': album_id, 'folderId': folder_id,
                'message': message}

    def cloud_folder_create(self, folder_name):
        name = _cloud_folder_name(folder_name)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'create_favorite_folder', name
        )
        return {'ok': True, 'name': name,
                'message': _cloud_message(response, '收藏夹已创建')}

    def cloud_folder_rename(self, folder_id, folder_name):
        folder_id = _cloud_folder_id(folder_id, allow_zero=False)
        name = _cloud_folder_name(folder_name)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'rename_favorite_folder', folder_id, name
        )
        return {'ok': True, 'folderId': folder_id, 'name': name,
                'message': _cloud_message(response, '收藏夹已重命名')}

    def cloud_folder_delete(self, folder_id):
        folder_id = _cloud_folder_id(folder_id, allow_zero=False)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'delete_favorite_folder', folder_id
        )
        return {'ok': True, 'folderId': folder_id,
                'message': _cloud_message(response, '收藏夹已删除')}

    def cloud_watch_history(self, page=1):
        page = max(1, _cloud_finite_int(page, 1))
        client, _status = self._cloud_client()
        fn = self._cloud_callable(client, 'watch_list')
        page_obj = fn(page=page)
        return self._cloud_page_payload(page_obj, page)

    def cloud_watch_remove(self, album_id):
        album_id = _cloud_album_id(album_id)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'delete_watch_list', album_id
        )
        return {'ok': True, 'id': album_id,
                'message': _cloud_message(response, '已从云端观看历史移除')}

    def cloud_tracking(self, page=1):
        page = max(1, _cloud_finite_int(page, 1))
        client, _status = self._cloud_client()
        fn = self._cloud_callable(client, 'album_tracking')
        page_obj = fn(page=page)
        return self._cloud_page_payload(page_obj, page)

    def cloud_tracking_status(self, album_id):
        album_id = _cloud_album_id(album_id)
        client, _status = self._cloud_client()
        fn = self._cloud_callable(client, 'is_album_tracked')
        return {'id': album_id, 'tracked': bool(fn(album_id))}

    def cloud_tracking_toggle(self, album_id):
        album_id = _cloud_album_id(album_id)
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'toggle_album_tracking', album_id
        )
        return {'ok': True, 'id': album_id,
                'message': _cloud_message(response, '追更状态已更新')}

    def cloud_like(self, album_id):
        album_id = _cloud_album_id(album_id)
        client, _status = self._cloud_client()
        response = self._cloud_write(client, 'like_album', album_id)
        result = {'ok': True, 'id': album_id,
                  'message': _cloud_message(response, '点赞状态已更新')}
        try:
            result.update(_cloud_like_fields(response))
        except Exception:
            # 响应缺少结构化的 liked/type 时，前端在成功后按反向状态切换。
            pass
        return result

    def cloud_favorite_tags(self):
        client, _status = self._cloud_client()
        fn = self._cloud_callable(client, 'get_favorite_tags')
        return {'tags': _cloud_text_list(fn(), limit=80)}

    def cloud_update_favorite_tags(self, tags, action='add'):
        action = str(action or '').strip().lower()
        if action not in ('add', 'remove'):
            raise ValueError("标签操作仅支持 add 或 remove")
        cleaned = _cloud_text_list(tags, limit=30)
        if not cleaned:
            raise ValueError("请输入收藏标签")
        if any(len(item) > 40 for item in cleaned):
            raise ValueError("单个收藏标签不能超过 40 个字符")
        if sum(len(item) for item in cleaned) > 500:
            raise ValueError("一次提交的收藏标签总长度过长")
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'update_favorite_tags', cleaned, action=action
        )
        return {'ok': True, 'action': action, 'tags': cleaned,
                'message': _cloud_message(
                    response,
                    '收藏标签已添加' if action == 'add' else '收藏标签已移除'
                )}

    def cloud_daily(self):
        """读取每日签到活动与日历状态。"""
        client, status = self._cloud_client()
        fn = self._cloud_callable(client, 'get_daily')
        user_id = str(status.get('userId') or '').strip()
        response = fn(user_id=user_id) if user_id else fn()
        raw = _cloud_response_mapping(response)
        safe = _cloud_safe_value(raw)
        if not isinstance(safe, dict):
            safe = {}
        record = raw.get('record')
        checked = str(raw.get('error') or '').lower() in (
            'finished', 'done', 'checked', 'signed'
        )
        if isinstance(record, list):
            from datetime import datetime
            today = str(datetime.now().day).zfill(2)
            for week in record:
                if not isinstance(week, list):
                    continue
                for day in week:
                    if not isinstance(day, dict):
                        continue
                    date_text = str(day.get('date') or '').zfill(2)
                    if date_text == today and day.get('signed') is True:
                        checked = True
        return {
            'dailyId': str(raw.get('daily_id') or raw.get('dailyId') or '')[:32],
            'eventName': str(raw.get('event_name') or
                             raw.get('eventName') or '')[:120],
            'progress': str(raw.get('currentProgress') or
                            raw.get('progress') or '')[:40],
            'checkedToday': bool(checked),
            'oldStep': _cloud_finite_int(
                raw.get('oldStep') if raw.get('oldStep') is not None
                else raw.get('step'), 0
            ),
            'threeDaysCoin': str(raw.get('three_days_coin') or '')[:40],
            'threeDaysExp': str(raw.get('three_days_exp') or '')[:40],
            'sevenDaysCoin': str(raw.get('seven_days_coin') or '')[:40],
            'sevenDaysExp': str(raw.get('seven_days_exp') or '')[:40],
            'record': _cloud_safe_value(record or []),
            'dateArray': _cloud_safe_value(
                raw.get('dateArray') or raw.get('date_array') or []
            ),
            'dateMiss': _cloud_safe_value(
                raw.get('dateMiss') or raw.get('date_miss') or []
            ),
            'background': str(
                raw.get('background_phone') or raw.get('mb_img') or
                raw.get('background_pc') or raw.get('pc_img') or ''
            )[:1000],
            'details': safe,
        }

    def cloud_checkin(self, date=None):
        """执行每日签到；date 仅用于上游支持的补签。"""
        date_text = str(date or '').strip()
        if date_text and not re.fullmatch(r'\d{4}-\d{2}-\d{2}', date_text):
            raise ValueError("补签日期格式应为 YYYY-MM-DD")
        client, status = self._cloud_client()
        kwargs = {}
        user_id = str(status.get('userId') or '').strip()
        if user_id:
            kwargs['user_id'] = user_id
        if date_text:
            kwargs['date'] = date_text
        response = self._cloud_write(
            client, 'daily_checkin', **kwargs
        )
        code = _cloud_finite_int(getattr(response, 'code', None), -1)
        if code < 0:
            code = _cloud_finite_int(getattr(response, 'status', None), 0)
        already = code == 1
        message = _cloud_message(
            response, '今日已签到' if already else '签到成功'
        )
        self._log("每日签到：{}".format(message), 'INFO')
        return {
            'ok': code in (0, 1),
            'alreadyChecked': already,
            'code': code,
            'message': message,
        }

    def cloud_comment_add(self, album_id, comment, reply_to=None,
                          spoiler=False):
        album_id = _cloud_album_id(album_id)
        text = str(comment or '').strip()
        if not text:
            raise ValueError("请输入评论内容")
        if len(text) > 2000:
            raise ValueError("评论内容不能超过 2000 个字符")
        reply_id = ''
        if reply_to not in (None, ''):
            reply_id = str(reply_to).strip()
            if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', reply_id):
                raise ValueError("无效的回复评论 ID")
        client, _status = self._cloud_client()
        kwargs = {'status': 'true' if spoiler else 'false'}
        if reply_id:
            kwargs['comment_id'] = reply_id
        response = self._cloud_write(
            client, 'album_comment', album_id, text, **kwargs
        )
        mapping = _cloud_response_mapping(response)
        cid = str(getattr(response, 'cid', '') or
                  mapping.get('CID') or mapping.get('cid') or '')[:64]
        return {
            'ok': True,
            'albumId': album_id,
            'commentId': cid,
            'message': _cloud_message(
                response, '回复已发送' if reply_id else '评论已发送'
            ),
        }

    def cloud_comment_delete(self, comment_id, album_id=None):
        cid = str(comment_id or '').strip()
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', cid):
            raise ValueError("无效的评论 ID")
        aid = _cloud_album_id(album_id) if album_id not in (None, '') else None
        client, _status = self._cloud_client()
        response = self._cloud_write(
            client, 'delete_comment', cid, album_id=aid
        )
        return {
            'ok': True,
            'commentId': cid,
            'albumId': aid or '',
            'message': _cloud_message(response, '评论已删除'),
        }

    @staticmethod
    def _client_domain_list(client):
        try:
            domains = client.get_domain_list()
        except Exception:
            return []
        return [str(d).strip() for d in (domains or []) if str(d).strip()]

    def get_photo_detail_with_failover(self, client, photo_id,
                                       initial_photo=None, candidates=None,
                                       max_probe_domains=5, on_log=None):
        """获取章节详情；遇到「合法响应但 0 张图」的镜像时自动换域名。

        2026-11-29 实测 www.cdnutc.cc：/album 正常、/chapter 返回的实体
        字段齐全但 images 为空。jmcomic 会把它视为成功，导致在线阅读
        全部失败、下载 0 页也「成功」。这里把这类域名隔离，并用其它
        候选域名重新取一次。

        :param client:         当前 jmcomic 客户端
        :param photo_id:       章节 ID
        :param initial_photo:  已取到的章节详情（避免重复请求）
        :param candidates:     额外的候选域名（默认取客户端域名列表）
        :param max_probe_domains: 最多探测多少个域名（防止长时间等待）
        :param on_log:         on_log(message, level) 日志回调
        :return: (client, photo_detail, used_domain)
                 全部失败时 used_domain 为 None，photo_detail 为首次结果。
        """
        def page_count(photo):
            try:
                return len(getattr(photo, 'page_arr', None) or [])
            except Exception:
                return 0

        def log(message, level='WARN'):
            if on_log is not None:
                try:
                    on_log(message, level)
                except Exception:
                    pass

        def fetch_with(c):
            try:
                return c.get_photo_detail(photo_id, fetch_album=False)
            except TypeError:
                return c.get_photo_detail(photo_id)

        photo = initial_photo
        if photo is None:
            photo = fetch_with(client)
        if page_count(photo) > 0:
            return client, photo, None

        ordered = []
        for source in (candidates, self._client_domain_list(client)):
            for domain in self.sanitize_api_domains(source or []):
                if domain not in ordered:
                    ordered.append(domain)

        empty_domains = []
        for domain in ordered[:max(0, int(max_probe_domains or 0))]:
            if self.api_domain_quarantined(domain):
                continue
            try:
                probe_client = self.build_client(
                    client_impl=getattr(client, 'client_key', None),
                    domain_list=[domain])
                probe = fetch_with(probe_client)
            except Exception as e:
                log("在线阅读：镜像 {} 尝试失败：{}".format(domain, e))
                continue
            if page_count(probe) > 0:
                for bad in empty_domains:
                    self.quarantine_api_domain(bad)
                if empty_domains:
                    log("在线阅读：已隔离返回空章节的镜像：{}".format(
                        '、'.join(empty_domains)))
                log("在线阅读：已切换到可用镜像 {}".format(domain))
                return probe_client, probe, domain
            empty_domains.append(domain)
            log("在线阅读：镜像 {} 返回 0 张图片，已隔离".format(domain))

        for bad in empty_domains:
            self.quarantine_api_domain(bad)
        return client, photo, None

    @staticmethod
    def _tag_text(item):
        """标签/人物/作品实体 → 可读文本。"""
        if item is None:
            return ''
        if isinstance(item, str):
            return item
        for attr in ('text', 'name', 'title', 'value', 'tag', 'label'):
            v = getattr(item, attr, None)
            if isinstance(v, str) and v:
                return v
        s = str(item)
        if '(' in s and s.endswith(')'):
            inner = s[s.index('(') + 1:-1]
            if '=' in inner:
                inner = inner.split('=', 1)[1]
            return inner.strip().strip('\'"')
        return s

    def album_detail(self, book_id):
        """查询本子详情，返回结构化 dict（界面自行渲染）。"""
        client = self.build_client()
        album = None
        first_err = None
        # 顺序按「最可能可用」排；fetch_detail_entity 在部分版本需要额外参数，
        # 用 TypeError 单独跳过，并且保留**第一个**错误（更接近真实原因）。
        for name in ('get_album_detail', 'album_detail', 'get_album',
                     'query_album', 'get_album_detail_by_id', 'fetch_detail_entity'):
            fn = getattr(client, name, None)
            if not callable(fn):
                continue
            try:
                album = fn(str(book_id))
                if album is not None:
                    break
            except TypeError:
                continue
            except Exception as e:
                if first_err is None:
                    first_err = e
                continue
        if album is None and first_err is not None:
            raise first_err
        if album is None:
            raise RuntimeError("客户端返回空结果（ID 可能无效或网络异常）")

        def any_of(*attrs):
            for a in attrs:
                v = getattr(album, a, None)
                if v not in (None, '', [], {}):
                    return v
            return None

        # jmcomic 的 authors 列表才是作者；authoroname/oname 是作品名，
        # alias_cn/alias_en 在新版本里是方法，不能直接 str()。
        authors = []
        authors_attr = getattr(album, 'authors', None)
        if isinstance(authors_attr, (list, tuple)) and authors_attr:
            authors.extend(str(x) for x in authors_attr if x)
        else:
            primary = getattr(album, 'author', None)
            if primary:
                authors.append(str(primary))
        if not authors:
            for k in ('author_str', 'alias_cn', 'alias_en'):
                v = getattr(album, k, None)
                if callable(v):
                    try:
                        v = v()
                    except Exception:
                        v = None
                if v:
                    authors.append(str(v))
        title_text = str(any_of('title', 'name') or '')
        seen, uniq_authors = set(), []
        for a in authors:
            a = str(a or '').strip()
            if (not a or a in seen or a.startswith('<bound method')
                    or a == title_text):
                continue
            seen.add(a)
            uniq_authors.append(a)

        def texts(val, limit=30):
            if not val:
                return []
            if isinstance(val, (list, tuple)):
                out = [self._tag_text(x) for x in val]
            else:
                out = [self._tag_text(val)]
            return [t for t in out if t][:limit]

        chapters = []
        for attr in ('distinct_episode', 'episodes', 'episode_list', 'chapters',
                     'chapter_list', 'photo_list'):
            v = getattr(album, attr, None)
            if callable(v):
                try:
                    v = v()
                except Exception:
                    v = None
            if isinstance(v, (list, tuple)) and v:
                for ch in v:
                    chapters.append({
                        'id': str(getattr(ch, 'photo_id', None)
                                  or getattr(ch, 'id', None) or ''),
                        'title': (getattr(ch, 'title', None) or getattr(ch, 'name', None)
                                  or getattr(ch, 'oname', None) or str(ch)),
                    })
                break

        related = []
        raw_related = any_of(
            'related_list', 'related_comics', 'related', 'recommendations')
        if callable(raw_related):
            try:
                raw_related = raw_related()
            except Exception:
                raw_related = []
        if isinstance(raw_related, (list, tuple)):
            for item in raw_related:
                if isinstance(item, dict):
                    rid = item.get('id') or item.get('album_id')
                    rname = item.get('name') or item.get('title') or ''
                    rauthor = item.get('author') or item.get('authors') or ''
                else:
                    rid = getattr(item, 'id', None) or getattr(
                        item, 'album_id', None)
                    rname = getattr(item, 'name', None) or getattr(
                        item, 'title', None) or ''
                    rauthor = getattr(item, 'author', None) or getattr(
                        item, 'authors', None) or ''
                rid = re.sub(r'\D', '', str(rid or ''))
                if not rid or rid == str(book_id):
                    continue
                if isinstance(rauthor, (list, tuple)):
                    rauthors = [str(a) for a in rauthor if a][:3]
                elif rauthor:
                    rauthors = [str(rauthor)]
                else:
                    rauthors = []
                related.append({
                    'id': rid,
                    'title': str(rname or ('JM' + rid)),
                    'authors': rauthors,
                })
                if len(related) >= 12:
                    break

        return {
            'album_id': str(any_of('album_id', 'id') or book_id),
            'title': str(any_of('title', 'name') or ''),
            'link': str(any_of('album_url', 'url', 'link') or ''),
            'authors': uniq_authors[:10],
            'pub_date': str(any_of('pub_date', 'publish_date', 'created_at') or ''),
            'update_date': str(any_of('update_date', 'updated_at') or ''),
            'page_count': any_of('page_count', 'pageCount', 'count'),
            'views': any_of('views', 'view_count', 'total_views'),
            'likes': any_of('likes', 'like_count', 'liked_count'),
            'liked': bool(any_of('liked', 'is_liked')),
            'comments': any_of('comment_count', 'comments_count', 'total_comments'),
            'series': any_of('series', 'series_str'),
            'tags': texts(any_of('tags', 'tag')),
            'characters': texts(any_of('characters', 'character_list')),
            'works': texts(any_of('works', 'work_list')),
            'description': str(any_of('description', 'desc') or ''),
            'chapters': chapters,
            'related': related,
        }

    # ------------------------------------------------------------------
    # 评论区（只读）
    # ------------------------------------------------------------------
    @classmethod
    def _comment_entry(cls, comment, depth=0):
        """把 JmAlbumComment 统一成可 JSON 化的 dict；回复只展开两层。"""
        if comment is None:
            return None

        def pick(*names):
            for name in names:
                value = getattr(comment, name, None)
                if value not in (None, ''):
                    return value
            return None

        replies = []
        if depth < 2:
            for reply in getattr(comment, 'replies', []) or []:
                item = cls._comment_entry(reply, depth + 1)
                if item is not None:
                    replies.append(item)
        likes = pick('likes')
        try:
            likes = int(likes) if likes is not None else None
        except (TypeError, ValueError):
            likes = None
        return {
            'id': str(pick('comment_id', 'id') or ''),
            'userId': str(pick('user_id', 'uid', 'userid') or ''),
            'nickname': str(pick('nickname', 'username') or '匿名'),
            'content': str(pick('content') or ''),
            'time': str(pick('created_at', 'addtime') or ''),
            'likes': likes,
            'spoiler': bool(pick('is_spoiler') or False),
            'replies': replies[:8],
        }

    def album_comments(self, book_id, page=1, need_total=False):
        """读取本子评论一页（只读，不发表）。

        :return: (items, page_count, total)
                 items 每项含 id/nickname/content/time/likes/replies；
                 page_count / total 在客户端不提供时为 None。
        """
        client = self.build_client()
        page = max(1, int(page or 1))
        fn = getattr(client, 'album_pagination', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持读取评论")
        try:
            page_obj = fn(str(book_id), page=page, need_total=need_total)
        except TypeError:
            page_obj = fn(str(book_id), page=page)

        items = []
        try:
            iterator = iter(page_obj)
        except TypeError:
            iterator = iter(getattr(page_obj, 'content', []) or [])
        for comment in iterator:
            entry = self._comment_entry(comment)
            if entry is not None and entry['content']:
                items.append(entry)
        return (items, getattr(page_obj, 'page_count', None),
                getattr(page_obj, 'total', None))

    # ------------------------------------------------------------------
    # 搜索
    # ------------------------------------------------------------------
    @staticmethod
    def parse_search_item(item):
        """把搜索结果条目统一成 (album_id, title)。"""
        if isinstance(item, (tuple, list)):
            if not item:
                return ('', '')
            aid = item[0]
            title = item[1] if len(item) > 1 else ''
            return (str(aid), str(title))
        if isinstance(item, (str, int)):
            return (str(item).strip(), '')
        aid = getattr(item, 'album_id', None) or getattr(item, 'id', None)
        title = getattr(item, 'title', None) or getattr(item, 'name', None)
        return (str(aid) if aid is not None else '', str(title) if title else '')

    # 搜索筛选参数白名单（对应禁漫网页的 o / t 参数与分类）
    #   order: mr 最新 / old 最旧 / tf 点赞 / mv 观看 / mp 图片数 / md 评论数 / tr 评分
    #   time : a 全部 / w 本周 / m 本月 / t 今日
    SEARCH_ORDERS = ('mr', 'old', 'tf', 'mv', 'mp', 'md', 'tr')
    SEARCH_TIMES = ('a', 'w', 'm', 't')
    SEARCH_CATEGORIES = ('0', 'doujin', 'single', 'short', 'another',
                         'hanman', 'meiman', 'another_cosplay',
                         'doujin_cosplay', '3D', 'english_site')
    SEARCH_SUBCATEGORIES = {
        '0': (),
        'doujin': ('CG', 'chinese', 'japanese', 'no_mosaic', 'coloring'),
        'short': ('chinese', 'japanese', 'no_mosaic', 'coloring'),
        'single': ('chinese', 'japanese', 'youth', 'no_mosaic', 'coloring'),
        'another': ('other', '3d', 'cosplay'),
        'hanman': ('chinese',),
        'meiman': ('18scan', 'manhwa', 'comic', 'other', 'irodori', 'fakku'),
        'another_cosplay': (),
        'doujin_cosplay': (),
        '3D': (),
        'english_site': (),
    }

    @classmethod
    def normalize_search_filters(cls, order_by=None, time=None, category=None):
        """把界面传来的筛选值收敛到站点支持的集合，非法值回退默认。"""
        order_by = str(order_by or 'mr').strip().lower()
        time = str(time or 'a').strip().lower()
        category = str(category or '0').strip()
        if order_by not in cls.SEARCH_ORDERS:
            order_by = 'mr'
        if time not in cls.SEARCH_TIMES:
            time = 'a'
        if category not in cls.SEARCH_CATEGORIES:
            category = '0'
        return order_by, time, category

    @classmethod
    def normalize_sub_category(cls, category, sub_category):
        """按主分类收敛副分类，保留上游要求的原始大小写。"""
        allowed = cls.SEARCH_SUBCATEGORIES.get(str(category or '0'), ())
        raw = str(sub_category or '').strip()
        if not raw:
            return None
        for value in allowed:
            if value.lower() == raw.lower():
                return value
        return None

    @classmethod
    def normalize_search_date(cls, year=None, month=None):
        """校验精确年月；没有年份时忽略月份，与上游接口语义一致。"""
        if year in (None, ''):
            return None, None
        try:
            year = int(year)
        except (TypeError, ValueError):
            return None, None
        if year < 1900 or year > 2100:
            return None, None
        if month in (None, ''):
            return year, None
        try:
            month = int(month)
        except (TypeError, ValueError):
            return year, None
        if month < 1 or month > 12:
            return year, None
        return year, month

    def _search_page(self, client, query, stype, page,
                     order_by='mr', time='a', category='0',
                     sub_category=None, year=None, month=None):
        """按类型与筛选条件取回一页搜索结果。

        旧版 jmcomic 的 search_site 签名可能不接受 order/time/category，
        这里依据函数签名只传入它支持的筛选参数。这样既兼容旧客户端，
        又不会把客户端内部抛出的 TypeError 误判成签名不兼容而静默丢筛选。
        """
        if stype == 'month':
            return client.month_ranking(page)
        if stype == 'week':
            return client.week_ranking(page)
        fn_names = {'site': 'search_site', 'tag': 'search_tag',
                    'author': 'search_author'}
        fn = getattr(client, fn_names.get(stype, 'search_site'), None)
        if not callable(fn):
            raise RuntimeError(
                "当前 jmcomic 版本不支持搜索类型：{}".format(stype))
        full_kwargs = {
            'order_by': order_by, 'time': time, 'category': category,
            'sub_category': sub_category, 'year': year, 'month': month,
        }
        import inspect
        try:
            signature = inspect.signature(fn)
        except (TypeError, ValueError):
            signature = None

        if signature is not None:
            params = signature.parameters
            accepts_any = any(
                p.kind == inspect.Parameter.VAR_KEYWORD
                for p in params.values())
            if not accepts_any:
                full_kwargs = {
                    key: value for key, value in full_kwargs.items()
                    if key in params and params[key].kind in (
                        inspect.Parameter.POSITIONAL_OR_KEYWORD,
                        inspect.Parameter.KEYWORD_ONLY,
                    )
                }
            return fn(query, page=page, **full_kwargs)

        # 少数 C 扩展/包装对象不支持 signature 检查。仅在 CPython 明确报告
        # 关键字绑定不匹配时逐级回退；客户端内部 TypeError 继续向上抛出。
        attempts = [full_kwargs]
        base = {k: v for k, v in full_kwargs.items()
                if k in ('order_by', 'time', 'category')}
        if base != full_kwargs:
            attempts.append(base)
        attempts.append({})
        last_error = None
        for kwargs in attempts:
            try:
                return fn(query, page=page, **kwargs)
            except TypeError as e:
                text = str(e)
                if ('unexpected keyword argument' not in text and
                        'got multiple values for keyword argument' not in text):
                    raise
                last_error = e
        if last_error is not None:
            raise last_error

    @staticmethod
    def _search_requires_html(stype, time, category, sub_category):
        """API 搜索会忽略分类、副分类和旧时间范围，这些筛选必须走网页端。"""
        return (stype in ('site', 'tag', 'author') and
                (category != '0' or bool(sub_category) or time != 'a'))

    @staticmethod
    def _html_search_category(category, sub_category):
        """把移动端现行分类写法映射为 HTML 搜索接受的路径参数。"""
        if category == 'another_cosplay':
            return 'another', 'cosplay'
        return category, sub_category

    def _build_search_client(self, stype, time, category, sub_category):
        if not self._search_requires_html(
                stype, time, category, sub_category):
            return self.build_client()
        try:
            client = self.build_client_exact('html')
        except Exception as e:
            raise RuntimeError(
                "当前搜索的分类、副分类或时间范围筛选需要 HTML 网页端客户端，"
                "但 HTML 客户端初始化失败：{}".format(e))
        self._log(
            "当前筛选需要网页端搜索，已自动使用 html 客户端", 'INFO')
        return client

    def search(self, query, stype='site', page=1,
               order_by='mr', time='a', category='0',
               sub_category=None, year=None, month=None):
        """执行搜索，返回 (items, total, page_count)；items = [(album_id, title), ...]。"""
        page = max(1, int(page or 1))
        order_by, time, category = self.normalize_search_filters(
            order_by, time, category)
        sub_category = self.normalize_sub_category(category, sub_category)
        year, month = self.normalize_search_date(year, month)
        client = self._build_search_client(
            stype, time, category, sub_category)
        html_category, html_sub_category = self._html_search_category(
            category, sub_category)
        page_obj = self._search_page(
            client, query, stype, page, order_by, time, html_category,
            sub_category=html_sub_category, year=year, month=month)

        total = getattr(page_obj, 'total', None)
        page_count = getattr(page_obj, 'page_count', None)

        items = []
        for meth in ('iter_id_title', 'iter_id_title_tag'):
            fn = getattr(page_obj, meth, None)
            if not callable(fn):
                continue
            try:
                for it in fn():
                    pid, title = self.parse_search_item(it)
                    if pid:
                        items.append((pid, title))
            except Exception:
                items = []
                continue
            if items:
                break
        if not items:
            try:
                for it in page_obj:
                    pid, title = self.parse_search_item(it)
                    if pid:
                        items.append((pid, title))
            except Exception:
                pass
        return items, total, page_count

    # ------------------------------------------------------------------
    # 搜索 / 排行榜（带封面用的结构化条目）
    # ------------------------------------------------------------------
    @classmethod
    def _entry_from_item(cls, item):
        """把 jmcomic 搜索/排行榜条目统一成 {'id','title','tags'}。"""
        tags = []
        if isinstance(item, dict):
            aid = item.get('album_id') or item.get('id') or ''
            title = item.get('title') or item.get('name') or ''
            tags = item.get('tags') or []
        elif isinstance(item, (tuple, list)):
            aid = item[0] if item else ''
            title = item[1] if len(item) > 1 else ''
            tags = item[2] if len(item) > 2 else []
        elif isinstance(item, (str, int)):
            aid, title = str(item).strip(), ''
        else:
            aid = getattr(item, 'album_id', None) or getattr(item, 'id', None)
            title = getattr(item, 'title', None) or getattr(item, 'name', None)
            tags = getattr(item, 'tags', None) or []
        if isinstance(tags, (list, tuple)):
            tag_list = [cls._tag_text(t) for t in tags if t is not None]
        elif tags:
            tag_list = [cls._tag_text(tags)]
        else:
            tag_list = []
        return {
            'id': str(aid).strip() if aid is not None else '',
            'title': str(title or ''),
            'tags': tag_list,
        }

    @classmethod
    def collect_entries(cls, page_obj):
        """从搜索/排行榜 page 提取 [{'id','title','tags'}, ...]。"""
        items = []
        for meth in ('iter_id_title_tag', 'iter_id_title'):
            fn = getattr(page_obj, meth, None)
            if not callable(fn):
                continue
            try:
                for it in fn():
                    entry = cls._entry_from_item(it)
                    if entry['id']:
                        items.append(entry)
            except Exception:
                items = []
                continue
            if items:
                break
        if not items:
            try:
                for it in page_obj:
                    entry = cls._entry_from_item(it)
                    if entry['id']:
                        items.append(entry)
            except Exception:
                pass
        return items

    def search_entries(self, query, stype='site', page=1,
                       order_by='mr', time='a', category='0',
                       sub_category=None, year=None, month=None):
        """搜索并返回带标签的结构化条目；Android 端用它渲染封面列表。

        stype 额外支持 ``author``：按作者名搜索其全部作品。
        """
        page = max(1, int(page or 1))
        order_by, time, category = self.normalize_search_filters(
            order_by, time, category)
        sub_category = self.normalize_sub_category(category, sub_category)
        year, month = self.normalize_search_date(year, month)
        client = self._build_search_client(
            stype, time, category, sub_category)
        html_category, html_sub_category = self._html_search_category(
            category, sub_category)
        page_obj = self._search_page(
            client, query, stype, page, order_by, time, html_category,
            sub_category=html_sub_category, year=year, month=month)
        return (self.collect_entries(page_obj),
                getattr(page_obj, 'total', None),
                getattr(page_obj, 'page_count', None))

    @classmethod
    def _discovery_result(cls, page_obj):
        return (cls.collect_entries(page_obj),
                getattr(page_obj, 'total', None),
                getattr(page_obj, 'page_count', None))

    @staticmethod
    def _safe_discovery_token(value, default=None, max_len=48):
        raw = str(value or '').strip()
        if raw and len(raw) <= max_len and re.match(r'^[A-Za-z0-9_-]+$', raw):
            return raw
        return default

    def latest_entries(self, page=1):
        """最新更新；返回与搜索/排行榜一致的结构化条目。"""
        client = self.build_client()
        fn = getattr(client, 'latest', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持最新更新")
        page = max(1, int(page or 1))
        return self._discovery_result(fn(page))

    def random_recommend_entries(self):
        """移动端随机推荐；不支持时由调用方决定是否使用本地随机榜单兜底。"""
        client = self.build_client()
        fn = getattr(client, 'random_recommend', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持随机推荐")
        return self._discovery_result(fn())

    def hot_tags(self):
        """获取上游实时热门搜索标签。"""
        client = self.build_client()
        fn = getattr(client, 'hot_tags', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持热门标签")
        values = fn() or []
        return [str(value).strip() for value in values if str(value).strip()]

    def week_catalog(self):
        """获取“每周必看”的历史期数和分栏目录。"""
        client = self.build_client()
        fn = getattr(client, 'get_week', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持每周必看")
        raw = fn() or {}
        categories = []
        for item in raw.get('categories') or []:
            if not isinstance(item, dict):
                continue
            categories.append({
                'id': str(item.get('id') or ''),
                'title': str(item.get('title') or ''),
                'time': str(item.get('time') or ''),
            })
        types = []
        for item in raw.get('type') or []:
            if not isinstance(item, dict):
                continue
            types.append({
                'id': str(item.get('id') or ''),
                'title': str(item.get('title') or ''),
            })
        return {'categories': categories, 'type': types}

    def week_entries(self, category_id=None, week_type='manga', page=1):
        """获取某一期“每周必看”的本子列表。"""
        client = self.build_client()
        fn = getattr(client, 'week_filter', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持每周必看")
        category_id = self._safe_discovery_token(category_id)
        week_type = self._safe_discovery_token(
            week_type or 'manga', default='manga')
        page = max(1, int(page or 1))
        page_obj = fn(
            category_id=category_id, week_type=week_type, page=page)
        return self._discovery_result(page_obj)

    def serialization_entries(self, date='0', ser_type='all', page=1):
        """获取每周连载更新。

        date: ``0`` 已完结，``1``~``7`` 周一至周日；
        ser_type: ``all`` / ``manga`` / ``hanman``。
        """
        client = self.build_client()
        fn = getattr(client, 'serialization', None)
        if not callable(fn):
            raise RuntimeError("当前 jmcomic 版本不支持连载更新")
        date = str(date if date is not None else '0').strip()
        if date not in ('0', '1', '2', '3', '4', '5', '6', '7'):
            date = '0'
        ser_type = str(ser_type or 'all').strip().lower()
        if ser_type not in ('all', 'manga', 'hanman'):
            ser_type = 'all'
        page = max(1, int(page or 1))
        page_obj = fn(date=date, ser_type=ser_type, page=page)
        return self._discovery_result(page_obj)

    def ai_search_entries(self, query, page=1):
        """AI 语义搜索：自然语言类型描述 → 多查询合并排序。

        返回 (items, total, page_count, plan)；items 为
        ``{'id','title','tags'}`` 列表，plan 含联想词与执行信息，
        供界面展示「AI 联想 → 标签:巨乳 / 关键词:…」。

        可靠性兜底（Android 实测）：
          * 首选客户端的所有多查询都报错时，换另一种客户端实现（api/html）
            再试一次；
          * 仍失败则退回普通站内搜索（整串 + 拆词逐项），并让
            ``plan['errors']`` 带回真实错误，界面不会再只显示「无结果」。
        """
        if _ai_search_impl is None:
            raise RuntimeError("AI 搜索模块不可用（jm_ai_search 未加载）")
        query = str(query or '').strip()
        if not query:
            raise ValueError("请输入想看的类型描述")

        api_base = str(self.config.get('oracle_api_base') or '').strip()
        api_model = str(self.config.get('oracle_api_model') or '').strip()
        api_key = self._oracle_api_key()
        agent_configured = bool(
            _ai_agent_impl is not None and api_base and api_model and api_key)
        agent_error = ''
        primary = self._normalize_client_impl(self.config.get('client_impl'))
        attempts = [primary, 'html' if primary == 'api' else 'api']
        plan = None
        items, total, page_count = [], 0, 0
        last_err = None

        for impl in attempts:
            try:
                client = self.build_client(impl)
                if agent_configured:
                    try:
                        items, total, page_count, plan = _ai_agent_impl(
                            client, query, page=page,
                            api_base=api_base, model=api_model, api_key=api_key)
                        if items:
                            return items, total, page_count, plan
                    except Exception as e:
                        message = str(e).replace(api_key, '***')
                        agent_error = (
                            '模型 Agent 调用失败，已改用本地严格检索：' + message)
                items, total, page_count, plan = _ai_search_impl(
                    client, query, page=page)
                if isinstance(plan, dict):
                    plan['mode'] = 'local'
                    plan['agent_configured'] = agent_configured
                    if agent_error:
                        plan['agent_error'] = agent_error
                if items:
                    return items, total, page_count, plan
                # 所有查询都成功但确实没结果：这是真的搜不到，不需要换客户端
                if not (plan or {}).get('errors'):
                    return items, total, page_count, plan
            except Exception as e:
                last_err = e
                continue

        fallback_plan = plan if isinstance(plan, dict) else {}
        fallback_plan['mode'] = fallback_plan.get('mode') or 'fallback'
        fallback_plan['agent_configured'] = agent_configured
        if agent_error:
            fallback_plan['agent_error'] = agent_error
        errors = fallback_plan.setdefault('errors', [])
        if last_err is not None:
            errors.append(str(last_err))
        cleaned = str(fallback_plan.get('cleaned') or query)
        terms = [cleaned] + list(fallback_plan.get('tokens') or [])
        seen = set()
        for term in terms:
            term = str(term or '').strip()
            if not term or term in seen:
                continue
            seen.add(term)
            try:
                fitems, ftotal, fpages = self.search_entries(
                    term, 'site', page)
            except Exception as e:
                errors.append('{}: {}'.format(term, e))
                continue
            if fitems:
                fallback_plan['fallback'] = 'site:{}'.format(term)
                return fitems, ftotal, fpages, fallback_plan
        return items, total, page_count, fallback_plan

    def ranking(self, kind='month', category='0', page=1):
        """日榜/周榜/月榜，返回结构化条目。"""
        client = self.build_client()
        kind = (kind or 'month').strip().lower()
        if kind not in ('day', 'week', 'month'):
            kind = 'month'
        category = str(category or '0')
        page = max(1, int(page or 1))
        fn = getattr(client, kind + '_ranking', None)
        if not callable(fn):
            raise RuntimeError(
                "当前 jmcomic 版本不支持 {} 排行榜".format(kind))
        try:
            page_obj = fn(page, category)
        except TypeError:
            # 旧版本可能不接受 category 参数
            page_obj = fn(page)
        return (self.collect_entries(page_obj),
                getattr(page_obj, 'total', None),
                getattr(page_obj, 'page_count', None))

    # ------------------------------------------------------------------
    # 下载
    # ------------------------------------------------------------------
    def resolve_export_feature(self, mode_str=None, delete_original=False):
        """解析保存格式，返回 (Feature 或 None, 人类可读模式名)。

        :param delete_original: 导出成功后是否删除原图（只作用于最后一个
                                导出 Feature，保证 pdf+zip 这类组合里先导出
                                完所有格式再删图片）。
        """
        mode = (mode_str or self.config.get('export_mode') or 'folder').strip().split()[0].lower()
        metadata_targets = []
        if self.config.get('metadata_comicinfo'):
            metadata_targets.append('comicinfo')
        if self.config.get('metadata_calibre'):
            metadata_targets.append('calibre')
        if mode in ('folder', '', 'none') and not metadata_targets:
            return None, '图片文件夹'

        Feature = self.import_first(['Feature'])
        if Feature is None:
            raise RuntimeError("当前 jmcomic 不支持 Feature 导出，请升级 jmcomic")

        mapping = {
            'pdf':  ('export_pdf', 'PDF', ['img2pdf']),
            'zip':  ('export_zip', 'ZIP', []),
            'long': ('export_long_img', '长图', ['PIL']),
        }
        feats, labels, missing = [], [], []
        if mode not in ('folder', '', 'none'):
            for part in mode.split('+'):
                entry = mapping.get(part)
                if not entry:
                    continue
                attr, label, deps = entry
                labels.append(label)
                for dep in deps:
                    try:
                        __import__(dep)
                    except Exception:
                        hint = {
                            'img2pdf': 'pip install img2pdf',
                            'PIL': 'pip install pillow'
                        }
                        missing.append("{} 需要 {}（{}）".format(
                            label, dep, hint.get(dep, '')))
                if not hasattr(Feature, attr):
                    raise RuntimeError(
                        "当前 jmcomic 缺少 Feature.{}，请升级 jmcomic".format(attr))
                feats.append(getattr(Feature, attr))

        if missing:
            raise RuntimeError("缺少依赖：\n" + "\n".join("  - " + m for m in missing))

        # 只让最后一个导出 Feature 删除原图：
        # pdf+zip 时先出 PDF（保留图片）→ 再出 ZIP → 最后删图片。
        if delete_original and feats:
            try:
                feats[-1] = feats[-1](delete_original_file=True)
            except Exception:
                pass

        if metadata_targets:
            if not hasattr(Feature, 'export_metadata'):
                raise RuntimeError(
                    "当前 jmcomic 缺少 Feature.export_metadata，请升级到 2.7.17")
            meta_label = []
            if 'comicinfo' in metadata_targets:
                meta_label.append('ComicInfo')
            if 'calibre' in metadata_targets:
                meta_label.append('Calibre')
            feats.append(Feature.export_metadata(targets=metadata_targets))
            labels.append('元数据（{}）'.format(' + '.join(meta_label)))

        if not feats:
            return None, '图片文件夹'

        merged = feats[0]
        for f in feats[1:]:
            merged = merged + f
        return merged, '+'.join(labels)

    def make_download_control(self):
        """创建 jmcomic.DownloadControl（优雅取消）；旧版返回 None。"""
        cls = self.import_first(['DownloadControl'])
        if cls is None:
            return None
        try:
            return cls()
        except Exception:
            return None

    @staticmethod
    def task_context(control):
        """把下载放进 jmcomic 任务上下文（带取消控制器）；旧版用 nullcontext。"""
        import contextlib
        ctx = JmService.import_first(['jm_task_context'])
        if control is not None and ctx is not None:
            try:
                return ctx(control=control)
            except Exception:
                return contextlib.nullcontext()
        return contextlib.nullcontext()

    @staticmethod
    def is_cancel_exception(exc):
        cls = JmService.import_first(['DownloadCancelledException'])
        return cls is not None and isinstance(exc, cls)

    def prepare_download(self, config=None):
        """构建一次下载环境：返回 (download_album_fn, option, extra_feat, fmt_label)。

        批量下载时只建一次，避免每个 ID 重复初始化。
        """
        try:
            from jmcomic import download_album
        except Exception as e:
            raise RuntimeError("未安装 jmcomic：{}".format(e))

        cfg = dict(self.config)
        if config:
            cfg.update(config)
        try:
            impl, _client = self.ensure_working_client_impl(cfg.get('client_impl'))
            cfg['client_impl'] = impl
        except Exception as e:
            raise RuntimeError("jmcomic 客户端初始化失败：{}".format(e))
        extra_feat, fmt_label = self.resolve_export_feature(
            cfg.get('export_mode'),
            delete_original=bool(cfg.get('delete_images_after_export')),
        )
        option = self.make_option(cfg)
        self._log("保存格式：{}".format(fmt_label))
        self._emit('info', "保存格式：{}".format(fmt_label))
        return download_album, option, extra_feat, fmt_label, cfg

    def download_one(self, album_id, download_album, option, extra_feat, fmt_label, cfg,
                     progress_cb=None, album_index=0, album_total=0,
                     seed_photo_cache=None, pause_gate=None, capture_out=None):
        """下载单个本子；失败抛异常（供批量循环统计成败）。

        :param progress_cb: 图片级进度回调（payload 见 jm_progress 模块）；
                            为 None 或当前 jmcomic 不支持时退化为整本完成才更新。
        :param album_index: 本子在本次批量任务中的序号（从 1 开始），透传给进度事件。
        :param album_total: 本次批量任务的本子总数。
        """
        aid = str(album_id)
        last_err = None
        done = False
        result = None
        capture = capture_out if isinstance(capture_out, dict) else {}
        export_mode = (cfg.get('export_mode') or 'folder').strip().split()[0].lower()
        cleanup = bool(cfg.get('delete_images_after_export')) and export_mode != 'folder'

        # —— 构造带进度回调的 downloader 类（jmcomic 会用它实例化下载器）——
        # 即使不显示图片级进度，只要开启了书架，也需要 downloader 来捕获
        # album 实体和章节目录（用于记录/删除）。
        downloader = None
        if (progress_cb is not None or self.library is not None) \
                and make_progress_downloader is not None:
            def _progress(payload, _cb=progress_cb, _i=album_index, _n=album_total):
                if _cb is None:
                    return
                data = dict(payload)
                data['album_index'] = _i
                data['album_total'] = _n
                _cb(data)
            try:
                downloader = make_progress_downloader(
                    _progress, capture=capture, cleanup_empty_dirs=cleanup,
                    seed_photo_cache=seed_photo_cache, pause_gate=pause_gate)
            except Exception:
                downloader = None
        if progress_cb is not None and downloader is None \
                and not getattr(self, '_progress_warned', False):
            self._progress_warned = True
            self._log("当前 jmcomic 不支持图片级进度，进度条将按整本更新", 'WARN')

        if call_with_supported_kwargs is not None:
            # 按 jmcomic 版本实际支持的参数裁剪（旧版可能没有 downloader/extra）
            kwargs = {'option': option}
            if extra_feat is not None:
                kwargs['extra'] = extra_feat
            if downloader is not None:
                kwargs['downloader'] = downloader
            try:
                result, used = call_with_supported_kwargs(download_album, (aid,), kwargs)
                done = True
                if extra_feat is not None and 'extra' not in used:
                    self._log("当前 jmcomic 不接受 extra 参数，已跳过 {} 导出，"
                              "仅保存图片文件夹".format(fmt_label), 'WARN')
                if downloader is not None and 'downloader' not in used:
                    self._log("当前 jmcomic 不支持细粒度进度，"
                              "进度条将按整本更新", 'WARN')
            except Exception as e:
                last_err = e
        else:
            # 极旧版本：没有签名探测能力，沿用原来的调用方式
            try:
                if extra_feat is not None:
                    try:
                        result = download_album(aid, option=option, extra=extra_feat)
                        done = True
                    except TypeError:
                        result = download_album(aid, option=option)
                        done = True
                else:
                    result = download_album(aid, option=option)
                    done = True
            except Exception as e:
                last_err = e

        if not done:
            # 兜底：直接走 option.download_album（2.x 上更稳）
            fn2 = getattr(option, 'download_album', None)
            if callable(fn2):
                try:
                    if call_with_supported_kwargs is not None:
                        kwargs2 = {}
                        if extra_feat is not None:
                            kwargs2['extra'] = extra_feat
                        if downloader is not None:
                            kwargs2['downloader'] = downloader
                        result, _ = call_with_supported_kwargs(fn2, (aid,), kwargs2)
                    else:
                        if extra_feat is not None:
                            try:
                                result = fn2(aid, extra=extra_feat)
                            except TypeError:
                                result = fn2(aid)
                        else:
                            result = fn2(aid)
                    done = True
                except Exception as e2:
                    if last_err is None:
                        last_err = e2
        if not done:
            raise last_err or RuntimeError("本子 {} 下载失败".format(aid))
        # 坏镜像会返回「合法但 0 页」的章节：jmcomic 不抛异常，下载器也
        # 不会有任何产物，UI 却显示「下载成功」、书架没有条目。这里按实际
        # 产物判定，0 张图一律记为失败，避免假成功。
        produced = self._download_produced_files(result, capture)
        if produced is False:
            raise RuntimeError(
                "本子 {} 没有下载到任何图片：章节接口返回了空数据"
                "（通常是镜像站异常，请重试或切换网络后重新下载）".format(aid))
        self._record_library(aid, result, capture, cfg)
        self._emit('album_done', {'album_id': aid, 'save_dir': cfg.get('download_dir')})

    def download_photo_one(self, album_id, photo_id, option, extra_feat,
                           fmt_label, cfg, progress_cb=None,
                           album_index=0, album_total=0,
                           album_title='', photo_title='',
                           seed_photo_cache=None, pause_gate=None,
                           capture_out=None):
        """只下载一个章节，并按本子 ID 合并进本地书架。"""
        aid = str(album_id)
        pid = str(photo_id)
        try:
            from jmcomic import download_photo
        except Exception as e:
            raise RuntimeError("未安装 jmcomic：{}".format(e))

        export_mode = (cfg.get('export_mode') or 'folder').strip().split()[0].lower()
        cleanup = (bool(cfg.get('delete_images_after_export')) and
                   export_mode != 'folder')
        capture = capture_out if isinstance(capture_out, dict) else {}
        downloader = None
        if progress_cb is not None and make_progress_downloader is not None:
            def _progress(payload):
                data = dict(payload)
                data['album_index'] = album_index
                data['album_total'] = album_total
                progress_cb(data)

            downloader = make_progress_downloader(
                _progress, capture=capture, cleanup_empty_dirs=cleanup,
                seed_photo_cache=seed_photo_cache, pause_gate=pause_gate)

        kwargs = {'option': option}
        if extra_feat is not None:
            kwargs['extra'] = extra_feat
        if downloader is not None:
            kwargs['downloader'] = downloader
        done = False
        result = None
        last_err = None
        if call_with_supported_kwargs is not None:
            try:
                result, used = call_with_supported_kwargs(
                    download_photo, (pid,), kwargs)
                done = True
                if extra_feat is not None and 'extra' not in used:
                    self._log("当前 jmcomic 不接受 extra 参数，已跳过章节导出", 'WARN')
            except Exception as e:
                last_err = e
        if not done:
            fn2 = getattr(option, 'download_photo', None)
            if callable(fn2):
                try:
                    if call_with_supported_kwargs is not None:
                        kwargs2 = {}
                        if extra_feat is not None:
                            kwargs2['extra'] = extra_feat
                        if downloader is not None:
                            kwargs2['downloader'] = downloader
                        result, _ = call_with_supported_kwargs(
                            fn2, (pid,), kwargs2)
                    else:
                        result = fn2(pid, extra=extra_feat) \
                            if extra_feat is not None else fn2(pid)
                    done = True
                except Exception as e:
                    if last_err is None:
                        last_err = e
        if not done:
            raise last_err or RuntimeError("章节 {} 下载失败".format(pid))

        produced = self._download_produced_files(result, capture)
        if produced is False:
            raise RuntimeError(
                "章节 {} 没有下载到任何图片：章节接口返回了空数据".format(pid))
        self._record_library(
            aid, result, capture, cfg,
            title=album_title, page_count=0, merge=True)
        self._emit('photo_done', {
            'album_id': aid, 'photo_id': pid,
            'title': photo_title,
            'save_dir': cfg.get('download_dir'),
        })

    @staticmethod
    def _download_produced_files(result, capture):
        """判断一次下载是否真的产生了文件。

        :return True=有产物；False=确认无产物；None=旧版 jmcomic 无法判断
        """
        image_files = []
        export_files = []
        manifest = getattr(result, 'manifest', None)
        if manifest is not None:
            try:
                raw_exports = getattr(
                    manifest, 'export_filepath_dict', None) or {}
                for files in raw_exports.values():
                    if isinstance(files, (list, tuple)):
                        export_files.extend(files)
                    elif files:
                        export_files.append(files)
            except Exception:
                pass
            try:
                image_files.extend(
                    getattr(manifest, 'image_filepath_list', None) or [])
            except Exception:
                pass
            if image_files or export_files:
                return True

            # manifest 明确为空时，再扫一遍进度回调捕获的章节目录，
            # 防止旧版 manifest 字段不完整造成误判。
            dirs = list((capture or {}).get('photo_dirs') or [])
            for d in dirs:
                try:
                    for _dp, _dn, fns in os.walk(d):
                        if fns:
                            return True
                except Exception:
                    continue
            return False

        # 没有 manifest：只能依据进度回调捕获的章节目录
        dirs = list((capture or {}).get('photo_dirs') or [])
        if not dirs:
            return None
        for d in dirs:
            try:
                for _dp, _dn, fns in os.walk(d):
                    if fns:
                        return True
            except Exception:
                continue
        return False

    def _record_library(self, album_id, result, capture, cfg,
                        title='', authors=None, page_count=0, merge=False):
        """下载成功后写入书架（失败不影响下载结果）。"""
        if self.library is None:
            return
        export_mode = (cfg.get('export_mode') or 'folder').strip().split()[0].lower()
        try:
            entry = self.library.record_download(
                album_id,
                download_result=result,
                export_mode=export_mode,
                cleanup=bool(cfg.get('delete_images_after_export'))
                        and export_mode != 'folder',
                album=(capture or {}).get('album'),
                photo_dirs=(capture or {}).get('photo_dirs'),
                title=title,
                authors=authors,
                page_count=page_count,
                merge=merge,
            )
            if entry is not None:
                self._emit('library_changed', {'album_id': str(album_id)})
        except Exception as e:
            self._log("更新书架失败：{}".format(e), 'WARN')

    def _emit_img_progress(self, payload):
        """图片级进度 → 'img_progress' 事件（由 download_one 的 downloader 回调）。"""
        self._emit('img_progress', payload)

    def download_albums(self, ids, config=None, control=None, should_stop=None):
        """批量下载。

        :param ids:         本子 ID 列表
        :param control:     make_download_control() 的返回值，可为 None
        :param should_stop: 可调用对象，返回 True 表示要求停止
        :return: {'ok': n, 'fail': n, 'cancelled': bool, 'errors': [(id, err), ...]}
        """
        download_album, option, extra_feat, fmt_label, cfg = self.prepare_download(config)
        result = {'ok': 0, 'fail': 0, 'cancelled': False, 'errors': []}
        total = len(ids)
        with self.task_context(control):
            for i, aid in enumerate(ids, 1):
                if should_stop is not None and should_stop():
                    result['cancelled'] = True
                    break
                try:
                    self.download_one(aid, download_album, option, extra_feat,
                                      fmt_label, cfg,
                                      progress_cb=self._emit_img_progress,
                                      album_index=i, album_total=total)
                    result['ok'] += 1
                    self._emit('progress', {'index': i, 'total': total,
                                            'album_id': str(aid), 'ok': True,
                                            'ok_count': result['ok'],
                                            'fail_count': result['fail']})
                except Exception as e:
                    if self.is_cancel_exception(e):
                        result['cancelled'] = True
                        break
                    result['fail'] += 1
                    result['errors'].append((str(aid), str(e)))
                    self._emit('progress', {'index': i, 'total': total,
                                            'album_id': str(aid), 'ok': False,
                                            'ok_count': result['ok'],
                                            'fail_count': result['fail']})
                    self._log("本子 {} 下载失败：{}".format(aid, e), 'ERROR')
        self._emit('done', result)
        return result

    # ------------------------------------------------------------------
    # 便捷方法
    # ------------------------------------------------------------------
    @staticmethod
    def parse_ids(text):
        """从任意文本中提取 5 位以上数字作为本子 ID（去重保序）。"""
        ids = re.findall(r'\d{5,}', text or '')
        seen, out = set(), []
        for i in ids:
            if i not in seen:
                seen.add(i)
                out.append(i)
        return out

    @staticmethod
    def extract_id(text):
        ids = JmService.parse_ids(text)
        return ids[0] if ids else None
