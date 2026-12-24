# -*- coding: utf-8 -*-
import os
import sys
import types
import unittest
import zipfile
from unittest.mock import patch

from core.jm_service import JmService


ROOT = os.path.dirname(os.path.dirname(__file__))
WHEEL = os.path.join(
    ROOT, 'android', 'chaquopy-wheels',
    'curl_cffi-0.16.3-py3-none-any.whl')
BUILD_GRADLE = os.path.join(ROOT, 'android', 'app', 'build.gradle')


class _FakeResponse(object):
    def __init__(self, kwargs=None):
        self.kwargs = dict(kwargs or {})
        self.status_code = 200


class _FakeSession(object):
    def __init__(self):
        self.kwargs = None

    def request(self, method, url, **kwargs):
        self.kwargs = dict(kwargs)
        return _FakeResponse(kwargs)

    def get(self, url, **kwargs):
        return self.request('GET', url, **kwargs)


class _FakeRequestException(Exception):
    pass


def _fake_request(method, url, **kwargs):
    return _FakeResponse(kwargs)


def _load_stub_requests():
    fake = types.ModuleType('requests')
    fake.Session = _FakeSession
    fake.Response = _FakeResponse
    fake.RequestException = _FakeRequestException
    fake.exceptions = types.SimpleNamespace(
        RequestException=_FakeRequestException)
    fake.request = _fake_request
    fake.get = _fake_request
    fake.post = _fake_request
    fake.put = _fake_request
    fake.delete = _fake_request
    fake.head = _fake_request
    fake.patch = _fake_request
    fake.options = _fake_request
    fake.__all__ = [
        'Session', 'Response', 'RequestException', 'exceptions',
        'request', 'get', 'post', 'put', 'delete', 'head', 'patch', 'options',
    ]

    with zipfile.ZipFile(WHEEL) as z:
        source = z.read('curl_cffi/requests.py').decode('utf-8')

    namespace = {}
    with patch.dict(sys.modules, {'requests': fake}):
        exec(compile(source, 'curl_cffi/requests.py', 'exec'), namespace)
    return namespace


class AndroidDependencyCompatTest(unittest.TestCase):
    def test_android_pins_jmcomic_2716_without_legacy_commonx(self):
        with open(BUILD_GRADLE, encoding='utf-8') as f:
            text = f.read()
        lock_path = os.path.join(
            os.path.dirname(BUILD_GRADLE), '..',
            'requirements-android-arm64-v8a.lock.txt')
        with open(lock_path, encoding='utf-8') as f:
            lock = f.read()
        self.assertIn('requirements-android-arm64-v8a.lock.txt',
                      text)
        self.assertIn('jmcomic==2.7.16', lock)
        self.assertNotIn('install "commonX"', text)
        self.assertNotIn('commonX', lock)

    def test_stub_session_accepts_2716_curl_options(self):
        stub = _load_stub_requests()
        session = stub['Session'](
            discard_cookies=True, impersonate='chrome', timeout=None)
        response = session.get(
            'https://example.test/', impersonate='chrome', timeout=None)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.kwargs.get('timeout'), 20)
        self.assertNotIn('impersonate', response.kwargs)
        self.assertNotIn('discard_cookies', response.kwargs)

    def test_stub_top_level_get_ignores_tls_impersonation(self):
        stub = _load_stub_requests()
        response = stub['get'](
            'https://example.test/', impersonate='chrome', timeout=None)

        self.assertEqual(response.kwargs.get('timeout'), 20)
        self.assertNotIn('impersonate', response.kwargs)

    def test_2716_internal_postmans_select_curl_session_for_stub(self):
        with patch.object(
                JmService, 'has_curl_cffi', return_value=False), \
                patch.object(
                    JmService, 'uses_internal_postmans', return_value=True):
            self.assertEqual(
                JmService.auto_postman_type(), 'curl_cffi_session')

    def test_legacy_postmans_keep_fixed_requests_backend(self):
        with patch.object(
                JmService, 'has_curl_cffi', return_value=False), \
                patch.object(
                    JmService, 'uses_internal_postmans', return_value=False), \
                patch.object(
                    JmService, 'register_fixed_requests_postman',
                    return_value='requests-session-jmfix'):
            self.assertEqual(
                JmService.auto_postman_type(), 'requests-session-jmfix')


if __name__ == '__main__':
    unittest.main()
