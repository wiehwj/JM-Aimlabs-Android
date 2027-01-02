# -*- coding: utf-8 -*-
import base64
import json
import os
import sys
import tempfile
import types
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
BRIDGE_DIR = ROOT / 'android' / 'app' / 'src' / 'main' / 'python'
if str(BRIDGE_DIR) not in sys.path:
    sys.path.insert(0, str(BRIDGE_DIR))

import android_bridge


_ONE_PIXEL_PNG = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk'
    '+A8AAQUBAScY42YAAAAASUVORK5CYII=')


def _fake_pil_module():
    class _ImageFile(object):
        size = (1, 1)

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def verify(self):
            return None

    image_module = types.SimpleNamespace(
        open=lambda _path: _ImageFile())
    return types.SimpleNamespace(Image=image_module)


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class AndroidBridgeSecurityTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = self.temp.name
        self.backup = (
            android_bridge._download_dir,
            android_bridge._emitter,
            android_bridge._service,
            dict(android_bridge._ZIP_LIMITS),
        )
        android_bridge._download_dir = self.root
        android_bridge._service = None
        self.emitter = _Emitter()
        android_bridge._emitter = self.emitter

    def tearDown(self):
        (android_bridge._download_dir,
         android_bridge._emitter,
         android_bridge._service,
         zip_limits) = self.backup
        android_bridge._ZIP_LIMITS.clear()
        android_bridge._ZIP_LIMITS.update(zip_limits)
        self.temp.cleanup()

    def test_public_config_redacts_oracle_agent_api_key(self):
        class _Service(object):
            config = {
                'oracle_api_base': 'https://api.example.test/v1',
                'oracle_api_model': 'model-a',
                'oracle_api_key': 'secret-value',
            }

            @staticmethod
            def oracle_agent_status():
                return {
                    'configured': True,
                    'keyStored': True,
                    'secureStorage': True,
                    'storageBackend': 'android_keystore',
                }

        android_bridge._service = _Service()
        public = android_bridge._public_config()

        self.assertNotIn('oracle_api_key', public)
        self.assertNotIn('secret-value', repr(public))
        self.assertTrue(public['oracle_api_key_set'])
        self.assertTrue(public['oracle_api_configured'])
        self.assertEqual(
            public['oracle_api_storage_backend'], 'android_keystore')

    def test_saved_config_never_contains_oracle_agent_api_key(self):
        old_path = android_bridge._config_path
        path = os.path.join(self.root, 'config.json')
        android_bridge._config_path = path
        try:
            android_bridge._save_config({
                'oracle_api_base': 'https://api.example.test/v1',
                'oracle_api_key': 'secret-value',
                'retry_times': 2,
            })
            with open(path, 'r', encoding='utf-8') as handle:
                saved = json.load(handle)
        finally:
            android_bridge._config_path = old_path
        self.assertNotIn('oracle_api_key', saved)
        self.assertNotIn('secret-value', json.dumps(saved))

    def test_oracle_model_detect_returns_only_model_metadata(self):
        class _Service(object):
            @staticmethod
            def detect_oracle_models(api_base, api_key):
                assert api_base == 'https://api.example.test/v1'
                assert api_key == 'secret-value'
                return {
                    'models': ['model-a', 'gpt-4.1-mini'],
                    'recommended': 'gpt-4.1-mini',
                    'count': 2,
                }

        android_bridge._service = _Service()
        android_bridge._do_oracle_model_detect({
            'apiBase': 'https://api.example.test/v1',
            'apiKey': 'secret-value',
        })
        event = next(
            item for item in reversed(self.emitter.events)
            if item.get('kind') == 'oracleModels')

        self.assertEqual(event['kind'], 'oracleModels')
        self.assertEqual(event['recommended'], 'gpt-4.1-mini')
        self.assertEqual(event['count'], 2)
        self.assertNotIn('secret-value', repr(event))

    def test_online_read_rejects_non_numeric_cache_ids(self):
        android_bridge._do_online_read({'id': '../../outside'})
        self.assertEqual(
            self.emitter.events[-1],
            {'kind': 'error', 'message': '无效的本子 ID'},
        )
        self.assertFalse(os.path.exists(os.path.join(self.root, '.online')))

    def test_cache_path_rejects_parent_segments(self):
        safe = android_bridge._safe_cache_directory(
            '.online', '350234', '123456')
        self.assertTrue(os.path.realpath(safe).startswith(
            os.path.realpath(self.root) + os.sep))
        for bad in ('..', '../outside', 'dir/file', 'dir\\file'):
            with self.assertRaises(RuntimeError):
                android_bridge._safe_cache_directory('.online', bad)

    def test_zip_extraction_ignores_archive_paths(self):
        archive = os.path.join(self.root, 'images.zip')
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
            z.writestr('../../outside.jpg', _ONE_PIXEL_PNG)

        with patch.dict(sys.modules, {'PIL': _fake_pil_module()}):
            images = android_bridge._extract_zip_images(archive, '350234')

        self.assertEqual(len(images), 1)
        self.assertTrue(os.path.realpath(images[0]).startswith(
            os.path.join(os.path.realpath(self.root), '.zipcache') + os.sep))
        self.assertFalse(os.path.exists(
            os.path.abspath(os.path.join(self.root, '..', 'outside.jpg'))))

    def test_zip_extraction_enforces_uncompressed_limit(self):
        android_bridge._ZIP_LIMITS['image_bytes'] = 4
        archive = os.path.join(self.root, 'large.zip')
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as z:
            z.writestr('page.jpg', _ONE_PIXEL_PNG)

        with patch.dict(sys.modules, {'PIL': _fake_pil_module()}):
            with self.assertRaisesRegex(ValueError, '大小限制'):
                android_bridge._extract_zip_images(archive, '350234')

    def test_friendly_error_never_echoes_paths_or_urls(self):
        leaked = 'https://example.invalid/private?token=x at C:\\secret\\data.db'
        message = android_bridge._friendly(RuntimeError(leaked))
        self.assertEqual(message, '操作失败，请稍后重试')
        self.assertNotIn('example.invalid', message)
        self.assertNotIn('secret', message)

    def test_friendly_error_explains_expired_login_session(self):
        class AuthExpiredException(Exception):
            pass

        message = android_bridge._friendly(
            AuthExpiredException('https://secret.example/path'))
        self.assertEqual(
            message, '登录会话已过期，请刷新会话或重新登录')

    def test_online_suffix_cannot_inject_a_path(self):
        android_bridge._service = SimpleNamespace(
            config={'image_suffix': '../../outside'})
        self.assertEqual(android_bridge._OnlinePhotoStream._suffix(None),
                         '.jpg')
        android_bridge._service.config['image_suffix'] = '.png'
        self.assertEqual(android_bridge._OnlinePhotoStream._suffix(None),
                         '.png')


class AndroidConfigurationHardeningTests(unittest.TestCase):
    def test_webview_has_csp_and_trusted_page_gate(self):
        html = (ROOT / 'android' / 'app' / 'src' / 'main' / 'assets'
                / 'index.html').read_text(encoding='utf-8')
        kotlin = (ROOT / 'android' / 'app' / 'src' / 'main' / 'java'
                  / 'com' / 'jmcomic' / 'gui' / 'MainActivity.kt').read_text(
                      encoding='utf-8')
        self.assertIn('Content-Security-Policy', html)
        self.assertIn("object-src 'none'", html)
        self.assertIn('frame-src', html)
        self.assertIn('trustedBridgePage', kotlin)
        self.assertNotIn('suppressNextStopLock', kotlin)

    def test_signing_secrets_are_not_in_tracked_build_sources(self):
        gradle = (ROOT / 'android' / 'app' / 'build.gradle').read_text(
            encoding='utf-8')
        ignore = (ROOT / '.gitignore').read_text(encoding='utf-8')
        signing_readme = (
            ROOT / 'android' / 'signing' / 'README.md'
        ).read_text(encoding='utf-8')
        self.assertNotIn("storePassword 'android'", gradle)
        self.assertNotIn("keyPassword 'android'", gradle)
        self.assertNotIn('store password: `android`', signing_readme)
        self.assertIn('android/signing/*.keystore', ignore)
        self.assertIn('android/signing/local.properties', ignore)

    def test_build_chain_hashes_downloads_and_keeps_licenses(self):
        script = (ROOT / 'android' / 'build_apk.ps1').read_text(
            encoding='utf-8')
        gradle = (ROOT / 'android' / 'app' / 'build.gradle').read_text(
            encoding='utf-8')
        settings = (ROOT / 'android' / 'settings.gradle').read_text(
            encoding='utf-8')
        self.assertIn('Get-FileHash -Algorithm SHA256', script)
        self.assertIn("Get-VerifiedSha256 $CurlCffiWheel", script)
        self.assertNotIn('maven.aliyun.com', settings)
        self.assertNotIn("'META-INF/LICENSE*'", gradle)
        self.assertNotIn("'META-INF/NOTICE*'", gradle)

    def test_dependency_locks_use_direct_pinned_files(self):
        gradle = (ROOT / 'android' / 'app' / 'build.gradle').read_text(
            encoding='utf-8')
        self.assertIn('options "--no-index", "--no-deps"', gradle)
        for abi in ('arm64-v8a', 'x86_64'):
            lock = (ROOT / 'android'
                    / ('requirements-android-{}.lock.txt'.format(abi))).read_text(
                        encoding='utf-8')
            pins = [line for line in lock.splitlines()
                    if line and not line.startswith('#')]
            self.assertTrue(pins)
            for pin in pins:
                self.assertIn('https://', pin)
                self.assertIn('#sha256=', pin)


if __name__ == '__main__':
    unittest.main()
