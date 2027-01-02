# -*- coding: utf-8 -*-
"""账号登录会话与安全存储。

设计约束：

* 密码、Cookie、JWT 不写入普通 ``jmcomic_gui.json``；
* Windows 使用 DPAPI，Android 使用 Android Keystore 加密；
* 仅在没有系统安全存储的平台上退化为 0600 权限的本地文件，并且该平台
  不落盘密码；
* 对外状态接口永远不返回密码、Cookie 或 JWT。
"""

import json
import os
import sys
import threading
import time


SESSION_VERSION = 1


def _clean_cookies(raw):
    if hasattr(raw, 'src_dict'):
        raw = raw.src_dict
    if not isinstance(raw, dict):
        return {}
    cookies = {}
    for key, value in raw.items():
        key = str(key or '').strip()
        if not key or value is None:
            continue
        cookies[key] = str(value)
    return cookies


def _write_atomic(path, data, binary=False):
    folder = os.path.dirname(os.path.abspath(path))
    if folder:
        os.makedirs(folder, exist_ok=True)
    tmp = '{}.tmp.{}.{}'.format(path, os.getpid(), threading.get_ident())
    mode = 'wb' if binary else 'w'
    kwargs = {} if binary else {'encoding': 'utf-8'}
    try:
        with open(tmp, mode, **kwargs) as f:
            f.write(data)
        try:
            os.chmod(tmp, 0o600)
        except Exception:
            pass
        os.replace(tmp, path)
        return True
    except Exception:
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except Exception:
            pass
        return False


class _RestrictedFileStore(object):
    secure = False
    name = 'restricted_file'

    def __init__(self, path):
        self.path = path

    def save(self, text):
        return _write_atomic(self.path, text, binary=False)

    def load(self):
        try:
            with open(self.path, 'r', encoding='utf-8') as f:
                return f.read()
        except Exception:
            return None

    def clear(self):
        try:
            if os.path.exists(self.path):
                os.remove(self.path)
        except Exception:
            pass


def _dpapi_call(data, protect):
    """调用 Windows DPAPI 加密或解密字节串。"""
    import ctypes
    from ctypes import wintypes

    class _DataBlob(ctypes.Structure):
        _fields_ = [
            ('cbData', wintypes.DWORD),
            ('pbData', ctypes.POINTER(ctypes.c_char)),
        ]

    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    crypt32.CryptProtectData.argtypes = [
        ctypes.POINTER(_DataBlob), wintypes.LPCWSTR,
        ctypes.POINTER(_DataBlob), ctypes.c_void_p, ctypes.c_void_p,
        wintypes.DWORD, ctypes.POINTER(_DataBlob),
    ]
    crypt32.CryptProtectData.restype = wintypes.BOOL
    crypt32.CryptUnprotectData.argtypes = [
        ctypes.POINTER(_DataBlob), ctypes.POINTER(wintypes.LPWSTR),
        ctypes.POINTER(_DataBlob), ctypes.c_void_p, ctypes.c_void_p,
        wintypes.DWORD, ctypes.POINTER(_DataBlob),
    ]
    crypt32.CryptUnprotectData.restype = wintypes.BOOL
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p

    raw = bytes(data or b'')
    buffer = ctypes.create_string_buffer(raw, len(raw))
    in_blob = _DataBlob(len(raw), ctypes.cast(
        buffer, ctypes.POINTER(ctypes.c_char)))
    entropy = b'JM-Aimlabs-session-v1'
    entropy_buffer = ctypes.create_string_buffer(entropy, len(entropy))
    entropy_blob = _DataBlob(len(entropy), ctypes.cast(
        entropy_buffer, ctypes.POINTER(ctypes.c_char)))
    out_blob = _DataBlob()
    flags = 0x01  # CRYPTPROTECT_UI_FORBIDDEN

    if protect:
        ok = crypt32.CryptProtectData(
            ctypes.byref(in_blob), None, ctypes.byref(entropy_blob),
            None, None, flags, ctypes.byref(out_blob))
    else:
        ok = crypt32.CryptUnprotectData(
            ctypes.byref(in_blob), None, ctypes.byref(entropy_blob),
            None, None, flags, ctypes.byref(out_blob))
    if not ok:
        raise OSError('Windows DPAPI 操作失败')
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


class _DpapiStore(object):
    secure = True
    name = 'windows_dpapi'

    def __init__(self, path):
        self.path = path

    def save(self, text):
        try:
            blob = _dpapi_call(text.encode('utf-8'), protect=True)
            return _write_atomic(self.path, blob, binary=True)
        except Exception:
            return False

    def load(self):
        try:
            with open(self.path, 'rb') as f:
                blob = f.read()
            return _dpapi_call(blob, protect=False).decode('utf-8')
        except Exception:
            return None

    def clear(self):
        try:
            if os.path.exists(self.path):
                os.remove(self.path)
        except Exception:
            pass


class _AndroidKeystoreStore(object):
    secure = True
    name = 'android_keystore'

    def __init__(self, path, vault_cls):
        self.dir_path = os.path.dirname(os.path.abspath(path))
        self.file_name = os.path.basename(path)
        self.vault_cls = vault_cls

    def save(self, text):
        try:
            os.makedirs(self.dir_path, exist_ok=True)
            return bool(self.vault_cls.save(
                self.dir_path, self.file_name, str(text)))
        except Exception:
            return False

    def load(self):
        try:
            value = self.vault_cls.load(self.dir_path, self.file_name)
            return str(value) if value is not None else None
        except Exception:
            return None

    def clear(self):
        try:
            self.vault_cls.clear(self.dir_path, self.file_name)
        except Exception:
            pass


def _default_store(path):
    try:
        from java import jclass  # type: ignore
    except Exception:
        jclass = None
    if jclass is not None:
        try:
            vault_cls = jclass('com.jmcomic.gui.SessionVault')
            return _AndroidKeystoreStore(path, vault_cls)
        except Exception:
            pass
    if os.name == 'nt' or sys.platform == 'win32':
        return _DpapiStore(path)
    return _RestrictedFileStore(path)


class JmSecretVault(object):
    """保存单个本机密钥（例如模型 API Key），不进入普通 JSON 设置。"""

    def __init__(self, path, store=None):
        self.path = path
        self._lock = threading.RLock()
        self._store = store if store is not None else _default_store(path)

    def load(self):
        with self._lock:
            return self._store.load() or ''

    def save(self, value):
        text = str(value or '').strip()
        if not text:
            return self.clear()
        with self._lock:
            return bool(self._store.save(text))

    def clear(self):
        with self._lock:
            self._store.clear()
            return True

    def status(self):
        with self._lock:
            return {
                'secureStorage': bool(getattr(self._store, 'secure', False)),
                'storageBackend': getattr(self._store, 'name', 'file'),
            }


class JmAuthManager(object):
    """线程安全地维护账号会话，并通过安全存储持久化。"""

    def __init__(self, store_path, store=None, auto_load=True):
        self._lock = threading.RLock()
        self._store = store if store is not None else _default_store(store_path)
        self._state = self._empty_state()
        if auto_load:
            self.restore()

    @staticmethod
    def _empty_state():
        return {
            'username': '',
            'user_id': '',
            'cookies': {},
            'jwt_token': '',
            'password': '',
            'remember': False,
            'persisted': False,
            'verified_at': 0,
        }

    @property
    def username(self):
        with self._lock:
            return self._state.get('username') or ''

    @property
    def password(self):
        with self._lock:
            return self._state.get('password') or ''

    @property
    def remember(self):
        with self._lock:
            return bool(self._state.get('remember'))

    def is_logged_in(self):
        with self._lock:
            return bool(self._state.get('cookies'))

    def restore(self):
        raw = self._store.load()
        if not raw:
            return False
        try:
            data = json.loads(raw)
        except Exception:
            return False
        if not isinstance(data, dict):
            return False
        cookies = _clean_cookies(data.get('cookies'))
        if not cookies:
            return False
        with self._lock:
            self._state = {
                'username': str(data.get('username') or ''),
                'user_id': str(data.get('user_id') or ''),
                'cookies': cookies,
                'jwt_token': str(data.get('jwt_token') or ''),
                'password': (str(data.get('password') or '')
                             if getattr(self._store, 'secure', False) else ''),
                'remember': True,
                'persisted': True,
                'verified_at': int(data.get('verified_at') or 0),
            }
        return True

    def status(self):
        with self._lock:
            return {
                'loggedIn': bool(self._state.get('cookies')),
                'username': self._state.get('username') or '',
                'userId': self._state.get('user_id') or '',
                'remember': bool(self._state.get('remember')),
                'passwordStored': bool(self._state.get('password')),
                'persisted': bool(self._state.get('persisted')),
                'secureStorage': bool(getattr(self._store, 'secure', False)),
                'storageBackend': getattr(self._store, 'name', 'file'),
                'verifiedAt': int(self._state.get('verified_at') or 0),
            }

    def _payload(self):
        cookies = dict(self._state.get('cookies') or {})
        password = ''
        if getattr(self._store, 'secure', False):
            password = self._state.get('password') or ''
        return {
            'version': SESSION_VERSION,
            'username': self._state.get('username') or '',
            'user_id': self._state.get('user_id') or '',
            'cookies': cookies,
            'jwt_token': self._state.get('jwt_token') or '',
            'password': password,
            'verified_at': int(self._state.get('verified_at') or 0),
        }

    def _persist_locked(self):
        if not self._state.get('remember'):
            self._store.clear()
            self._state['persisted'] = False
            return True
        ok = self._store.save(json.dumps(
            self._payload(), ensure_ascii=False, separators=(',', ':')))
        self._state['persisted'] = bool(ok)
        return bool(ok)

    def set_session(self, username, cookies, user_id='', jwt_token='',
                    password='', remember=True, save_password=True):
        cookies = _clean_cookies(cookies)
        if not cookies:
            raise ValueError('登录响应未返回有效会话')
        username = str(username or '').strip()
        remember = bool(remember)
        password = str(password or '') if save_password else ''
        with self._lock:
            self._state = {
                'username': username,
                'user_id': str(user_id or ''),
                'cookies': cookies,
                'jwt_token': str(jwt_token or ''),
                'password': password,
                'remember': remember,
                'persisted': False,
                'verified_at': int(time.time()),
            }
            self._persist_locked()
            return self.status()

    def mark_verified(self):
        with self._lock:
            if not self._state.get('cookies'):
                return self.status()
            self._state['verified_at'] = int(time.time())
            self._persist_locked()
            return self.status()

    def logout(self):
        with self._lock:
            self._state = self._empty_state()
            self._store.clear()
            return self.status()

    @staticmethod
    def _set_attr(obj, key, value):
        try:
            obj[key] = value
            return True
        except Exception:
            pass
        try:
            setattr(obj, key, value)
            return True
        except Exception:
            return False

    def apply_to_client(self, client):
        with self._lock:
            cookies = dict(self._state.get('cookies') or {})
            if not cookies:
                return False
            self._set_attr(client, 'cookies', cookies)
            username = self._state.get('username') or ''
            user_id = self._state.get('user_id') or ''
            jwt_token = self._state.get('jwt_token') or ''
            for attr, value in (
                    ('_username', username),
                    ('_user_id', user_id or None),
                    ('jwt_token', jwt_token or None)):
                try:
                    setattr(client, attr, value)
                except Exception:
                    pass
            return True

    def apply_to_option(self, option):
        with self._lock:
            cookies = dict(self._state.get('cookies') or {})
            if not cookies:
                return False
            auth = getattr(option, 'auth', None)
            if auth is None:
                return False
            self._set_attr(auth, 'cookies', cookies)
            username = self._state.get('username') or ''
            user_id = self._state.get('user_id') or ''
            jwt_token = self._state.get('jwt_token') or ''
            for key, value in (
                    ('username', username),
                    ('user_id', user_id or None),
                    ('jwt_token', jwt_token or None)):
                if value:
                    self._set_attr(auth, key, value)
            return True

    @staticmethod
    def capture_client_session(client, username=''):
        raw_cookies = None
        try:
            raw_cookies = client['cookies']
        except Exception:
            try:
                raw_cookies = client.get_meta_data('cookies')
            except Exception:
                raw_cookies = None
        cookies = _clean_cookies(raw_cookies)
        return {
            'username': str(getattr(client, '_username', None) or username or ''),
            'user_id': str(getattr(client, '_user_id', None) or ''),
            'jwt_token': str(getattr(client, 'jwt_token', None) or ''),
            'cookies': cookies,
        }
