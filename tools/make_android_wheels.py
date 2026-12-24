# -*- coding: utf-8 -*-
"""
为 Android(Chaquopy) 生成本地 wheel —— 解决两个「Android 上没有原生包」的问题。

用法：
    python tools/make_android_wheels.py
产物（android/chaquopy-wheels/）：
    curl_cffi-0.16.3-py3-none-any.whl
    img2pdf-<ver>-py3-none-any.whl

--------------------------------------------------------------------
① curl_cffi  —— 纯 Python 占位包
--------------------------------------------------------------------
为什么需要：
  * jmcomic 的 __init__ 模块级导入 jm_async_client，后者模块级执行
    `from curl_cffi.requests import AsyncSession` → 没它就 import 失败。
  * pip 会解析传递依赖（jmcomic 硬依赖 curl-cffi），而 Chaquopy 的 Android
    仓库里没有 curl_cffi，也没有 Android wheel → pip 退化成源码编译并失败。

占位包行为：接口齐备（requests 转发到标准 requests 库），
标记 __is_stub__ = True 让业务层自动改用 requests 后端。

--------------------------------------------------------------------
② img2pdf  —— 重打包，去掉 pikepdf 声明依赖
--------------------------------------------------------------------
为什么需要：
  * img2pdf 的 METADATA 声明 `Requires-Dist: pikepdf`，而 pikepdf 没有
    Android 原生包 → pip 同样会尝试编译并失败。
  * 但 pikepdf 在**运行时是可选的**：img2pdf 自己有 try/except：
        try:    import pikepdf; have_pikepdf = True
        except ImportError:     have_pikepdf = False
    并内置 internal / pdfrw 引擎；jmcomic 的注释也写明
    「img2pdf 总是需要；pikepdf 仅在加密 pdf 时需要」。

所以这里**不改一行 img2pdf 代码**，只是按 Android 的实际情况重写依赖声明
（只留 Pillow），把它打成 wheel 供 Chaquopy 本地安装。

注意：img2pdf 是 LGPL-3.0 授权的第三方库，仅为你自己的应用打包使用即可。
"""

import base64
import hashlib
import io
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(HERE)
OUT_DIR = os.path.join(PROJECT_ROOT, 'android', 'chaquopy-wheels')

CURL_CFFI_VERSION = '0.16.3'
IMG2PDF_VERSION = '0.6.3'


# =====================================================================
# 公共工具
# =====================================================================
def _record_line(path, data):
    digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b'=').decode()
    return '{},sha256={},{}'.format(path, digest, len(data))


def _write_wheel(out_path, entries):
    """entries: [(relative_path, bytes)]；自动补 RECORD。"""
    dist_info = None
    for p, _ in entries:
        if p.endswith('.dist-info/METADATA'):
            dist_info = p.rsplit('/', 1)[0]
            break
    if dist_info is None:
        raise ValueError('entries must contain a *.dist-info/METADATA')

    record_path = dist_info + '/RECORD'
    lines = [_record_line(p, d) for p, d in entries]
    lines.append('{},,'.format(record_path))
    entries = entries + [(record_path, ('\n'.join(lines) + '\n').encode('utf-8'))]

    with zipfile.ZipFile(out_path, 'w', zipfile.ZIP_DEFLATED) as z:
        for path, data in entries:
            z.writestr(path, data)
    return os.path.getsize(out_path)


def _wheel_meta(dist_name, version, summary, requires, license_label=''):
    lines = [
        'Metadata-Version: 2.1',
        'Name: ' + dist_name,
        'Version: ' + version,
        'Summary: ' + summary,
    ]
    if license_label:
        lines.append('License: ' + license_label)
    for r in requires:
        lines.append('Requires-Dist: ' + r)
    return ('\n'.join(lines) + '\n').encode('utf-8')


def _license_file(*parts):
    with open(os.path.join(PROJECT_ROOT, *parts), 'rb') as stream:
        return stream.read()


WHEEL_FILE = (
    'Wheel-Version: 1.0\n'
    'Generator: jmcomic-android-wheels\n'
    'Root-Is-Purelib: true\n'
    'Tag: py3-none-any\n'
).encode('utf-8')


# =====================================================================
# ① curl_cffi 占位包
# =====================================================================
CURL_CFFI_INIT = '''# -*- coding: utf-8 -*-
"""curl_cffi 占位实现（Android / Chaquopy 专用）。

真实的 curl_cffi 提供基于 libcurl 的 Chrome TLS 指纹伪装，需要原生扩展，
Android 上没有预编译包。这里提供纯 Python 占位包，作用是：

  1. 让 `import jmcomic` 通过（jmcomic 模块级导入 curl_cffi.requests）
  2. 让 pip 依赖解析通过（jmcomic 硬依赖 curl-cffi）
  3. 明确标记 __is_stub__，业务层据此自动改用 requests 后端

注意：本包**不做** TLS 指纹伪装。遇到强 Cloudflare 拦截时成功率会下降。
"""

__version__ = "%s"
__is_stub__ = True

from . import requests  # noqa: F401,E402

__all__ = ["requests", "__version__", "__is_stub__"]
''' % CURL_CFFI_VERSION

CURL_CFFI_REQUESTS = '''# -*- coding: utf-8 -*-
# curl_cffi.requests compatibility layer backed by the standard requests package.
#
# jmcomic 2.7.15+ always uses its built-in curl_cffi postman.  Android has no
# native curl_cffi wheel, so this stub accepts the curl-specific constructor
# and request keywords and safely discards them.  TLS impersonation is NOT
# available; ordinary HTTP(S) requests still go through requests normally.

import requests as _requests
from requests import *                      # noqa: F401,F403
from requests import Response, RequestException, exceptions

__all__ = [
    'get', 'post', 'put', 'delete', 'head', 'patch', 'options', 'request',
    'Session', 'Response', 'RequestException', 'exceptions',
]

_CURL_ONLY_REQUEST_KWARGS = (
    'impersonate',
    'default_headers',
    'default_encoding',
    'curl_options',
    'curl_infos',
    'thread',
    'use_thread_local_curl',
    'base_url',
    'trust_env',
    'retry',
    'debug',
    'response_class',
    'raise_for_status',
    'cache',
    'discard_cookies',
    'curl',
)


def _clean_kwargs(kwargs):
    for key in _CURL_ONLY_REQUEST_KWARGS:
        kwargs.pop(key, None)
    return kwargs


def _apply_default_timeout(kwargs, timeout=20):
    if kwargs.get('timeout') is None:
        kwargs['timeout'] = timeout
    return kwargs


class Session(_requests.Session):
    # curl_cffi accepts session options such as impersonate/discard_cookies.
    # The real requests.Session has no constructor parameters, so ignore them.
    def __init__(self, *args, **kwargs):
        super().__init__()

    def request(self, method, url, **kwargs):
        _clean_kwargs(kwargs)
        _apply_default_timeout(kwargs)
        return super().request(method, url, **kwargs)


def request(method, url, **kwargs):
    _clean_kwargs(kwargs)
    _apply_default_timeout(kwargs)
    return _requests.request(method, url, **kwargs)


def get(url, **kwargs):
    return request('GET', url, **kwargs)


def options(url, **kwargs):
    return request('OPTIONS', url, **kwargs)


def head(url, **kwargs):
    return request('HEAD', url, **kwargs)


def post(url, data=None, json=None, **kwargs):
    return request('POST', url, data=data, json=json, **kwargs)


def put(url, data=None, **kwargs):
    return request('PUT', url, data=data, **kwargs)


def patch(url, data=None, **kwargs):
    return request('PATCH', url, data=data, **kwargs)


def delete(url, **kwargs):
    return request('DELETE', url, **kwargs)


class AsyncSession(object):
    # Android currently uses the synchronous Chaquopy bridge.
    def __init__(self, *args, **kwargs):
        raise NotImplementedError(
            "Android build does not support jmcomic async API "
            "(curl_cffi is a stub here). Use the sync API instead."
        )
'''


def build_curl_cffi_stub(out_dir):
    name = 'curl_cffi'
    out = os.path.join(out_dir, '{}-{}-py3-none-any.whl'.format(name, CURL_CFFI_VERSION))
    di = '{}-{}.dist-info'.format(name, CURL_CFFI_VERSION)
    entries = [
        (name + '/__init__.py', CURL_CFFI_INIT.encode('utf-8')),
        (name + '/requests.py', CURL_CFFI_REQUESTS.encode('utf-8')),
        (di + '/licenses/LICENSE', _license_file('LICENSE')),
        (di + '/METADATA', _wheel_meta(
            'curl-cffi', CURL_CFFI_VERSION,
            'Android stub of curl_cffi for jmcomic (no TLS impersonation)',
            ['requests'], 'MIT')),
        (di + '/WHEEL', WHEEL_FILE),
    ]
    size = _write_wheel(out, entries)
    print('[OK] {} ({} bytes)'.format(os.path.basename(out), size))
    return out


# =====================================================================
# ② img2pdf 重打包（去掉 pikepdf 依赖）
# =====================================================================
IMG2PDF_SUMMARY = 'Android repack of img2pdf without the optional pikepdf dependency'


def _img2pdf_from_installed():
    try:
        import img2pdf
    except Exception:
        local_build_copy = os.path.join(
            PROJECT_ROOT, 'android', 'app', 'build', 'python', 'pip',
            'debug', 'common', 'img2pdf.py')
        if os.path.isfile(local_build_copy):
            with open(local_build_copy, 'rb') as f:
                return f.read(), IMG2PDF_VERSION
        return None, None
    path = getattr(img2pdf, '__file__', None)
    if not path or not os.path.isfile(path):
        return None, None
    with open(path, 'rb') as f:
        data = f.read()
    version = getattr(img2pdf, '__version__', None)
    if not version:
        try:
            import importlib.metadata as md
            version = md.version('img2pdf')
        except Exception:
            version = None
    return data, version


def _img2pdf_from_pypi(version_hint=None):
    """本机没装 img2pdf 时，用 pip download 取一份（不装依赖）。"""
    tmp = tempfile.mkdtemp(prefix='img2pdf_dl_')
    try:
        spec = 'img2pdf' if not version_hint else 'img2pdf=={}'.format(version_hint)
        cmd = [sys.executable, '-m', 'pip', 'download', '--no-deps', '--only-binary=:all:',
               '--dest', tmp, spec]
        r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        if r.returncode != 0:
            print('    pip download 失败：')
            print('    ' + (r.stdout or '').strip().replace('\n', '\n    ')[:600])
            return None, None
        whl = [f for f in os.listdir(tmp) if f.endswith('.whl')]
        if not whl:
            return None, None
        with zipfile.ZipFile(os.path.join(tmp, whl[0])) as z:
            name = next((n for n in z.namelist()
                         if n == 'img2pdf.py' or n.endswith('/img2pdf.py')), None)
            if not name:
                return None, None
            data = z.read(name)
        version = version_hint
        for part in whl[0].replace('.whl', '').split('-'):
            if part[:1].isdigit():
                version = part
                break
        return data, version
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def build_img2pdf_wheel(out_dir, version_hint=None):
    print('[*] locating img2pdf source ...')
    data, version = _img2pdf_from_installed()
    if data is None:
        print('    not installed locally, downloading from PyPI ...')
        data, version = _img2pdf_from_pypi(version_hint)
    if data is None:
        print('[X] cannot locate img2pdf source; skipping')
        return None

    version = version or version_hint or IMG2PDF_VERSION
    out = os.path.join(out_dir, 'img2pdf-{}-py3-none-any.whl'.format(version))
    di = 'img2pdf-{}.dist-info'.format(version)
    entries = [
        ('img2pdf.py', data),
        (di + '/licenses/LICENSE',
         _license_file('tools', 'licenses', 'LGPL-3.0.txt')),
        (di + '/METADATA', _wheel_meta(
            'img2pdf', version, IMG2PDF_SUMMARY,
            # 只留 Pillow。pikepdf 是 img2pdf 运行时可选依赖
            # （img2pdf 内部 try/except，缺它则用 internal 引擎），
            # 而 pikepdf 没有 Android 原生包。
            ['Pillow'], 'LGPL-3.0-or-later')),
        (di + '/WHEEL', WHEEL_FILE),
    ]
    size = _write_wheel(out, entries)
    print('[OK] {} ({} bytes)  img2pdf.py={} bytes, version={}'.format(
        os.path.basename(out), size, len(data), version))
    return out


# =====================================================================
def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    print('output dir: {}'.format(OUT_DIR))
    print()
    print('[1/2] curl_cffi stub')
    build_curl_cffi_stub(OUT_DIR)
    print()
    print('[2/2] img2pdf repack')
    build_img2pdf_wheel(OUT_DIR)
    print()
    print('done. wheels:')
    for f in sorted(os.listdir(OUT_DIR)):
        if f.endswith('.whl'):
            print('   {}'.format(f))
    return 0


if __name__ == '__main__':
    sys.exit(main())
