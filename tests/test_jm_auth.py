# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import unittest

from core.jm_auth import (
    JmAuthManager,
    _DpapiStore,
    _RestrictedFileStore,
)
from core.jm_service import JmService

BRIDGE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge


class _MemoryStore(object):
    secure = True
    name = 'test_secure_memory'

    def __init__(self):
        self.data = None

    def save(self, text):
        self.data = text
        return True

    def load(self):
        return self.data

    def clear(self):
        self.data = None


class _FakeClient(object):
    def __init__(self):
        self.cookies = {}
        self.login_calls = []
        self.fail_message = ''

    def __getitem__(self, key):
        if key == 'cookies':
            return self.cookies
        raise KeyError(key)

    def __setitem__(self, key, value):
        if key == 'cookies':
            self.cookies = dict(value or {})
        else:
            raise KeyError(key)

    def login(self, username, password):
        self.login_calls.append((username, password))
        if self.fail_message:
            raise RuntimeError(self.fail_message)
        self.cookies = {'AVS': 'session-cookie', 'uid': '42'}
        self._username = username
        self._user_id = '42'
        self.jwt_token = 'jwt-token-value'
        return object()


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class _AuthBridgeService(object):
    def __init__(self):
        self.auth = {'loggedIn': False, 'username': ''}
        self.calls = []

    def auth_status(self):
        return dict(self.auth)

    def login(self, username, password, remember=True, save_password=True):
        self.calls.append(('login', username, password, remember, save_password))
        if username == 'bad':
            raise RuntimeError('用户名或密码错误')
        self.auth = {
            'loggedIn': True, 'username': username,
            'remember': remember, 'passwordStored': save_password,
            'secureStorage': True,
        }
        return dict(self.auth)

    def refresh_login(self):
        self.calls.append(('refresh',))
        return dict(self.auth)

    def logout(self):
        self.calls.append(('logout',))
        self.auth = {'loggedIn': False, 'username': ''}
        return dict(self.auth)


class JmAuthTest(unittest.TestCase):
    def test_session_roundtrip_and_client_application(self):
        store = _MemoryStore()
        manager = JmAuthManager('unused', store=store, auto_load=False)
        status = manager.set_session(
            'alice', {'AVS': 'secret-cookie', 'uid': '42'},
            user_id='42', jwt_token='secret-jwt', password='secret-pass',
            remember=True, save_password=True)

        self.assertTrue(status['loggedIn'])
        self.assertTrue(status['passwordStored'])
        self.assertTrue(status['secureStorage'])
        serialized = json.dumps(status, ensure_ascii=False)
        for secret in ('secret-cookie', 'secret-jwt', 'secret-pass'):
            self.assertNotIn(secret, serialized)

        client = _FakeClient()
        self.assertTrue(manager.apply_to_client(client))
        self.assertEqual(client.cookies['AVS'], 'secret-cookie')
        self.assertEqual(client._user_id, '42')
        self.assertEqual(client.jwt_token, 'secret-jwt')

        restored = JmAuthManager('unused', store=store)
        self.assertTrue(restored.is_logged_in())
        self.assertEqual(restored.username, 'alice')
        self.assertEqual(restored.password, 'secret-pass')
        self.assertEqual(restored.status()['userId'], '42')

        cleared = restored.logout()
        self.assertFalse(cleared['loggedIn'])
        self.assertIsNone(store.data)
        self.assertFalse(restored.apply_to_client(_FakeClient()))

    def test_restricted_store_never_persists_password(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'session.json')
            manager = JmAuthManager(
                path, store=_RestrictedFileStore(path), auto_load=False)
            manager.set_session(
                'alice', {'AVS': 'cookie-value'}, password='password-value',
                remember=True, save_password=True)
            with open(path, 'r', encoding='utf-8') as f:
                raw = f.read()

            self.assertNotIn('password-value', raw)
            restored = JmAuthManager(
                path, store=_RestrictedFileStore(path))
            self.assertTrue(restored.is_logged_in())
            self.assertEqual(restored.password, '')
            self.assertFalse(restored.status()['passwordStored'])

    @unittest.skipUnless(os.name == 'nt', 'Windows DPAPI only')
    def test_windows_dpapi_store_is_encrypted_and_restorable(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'session.bin')
            store = _DpapiStore(path)
            manager = JmAuthManager(path, store=store, auto_load=False)
            manager.set_session(
                'alice', {'AVS': 'cookie-secret'},
                password='password-secret', remember=True)

            with open(path, 'rb') as f:
                raw = f.read()
            self.assertNotIn(b'password-secret', raw)
            self.assertNotIn(b'cookie-secret', raw)
            restored = JmAuthManager(path, store=_DpapiStore(path))
            self.assertTrue(restored.is_logged_in())
            self.assertEqual(restored.username, 'alice')
            self.assertEqual(restored.password, 'password-secret')

    def test_service_login_refresh_logout_and_password_sanitizing(self):
        store = _MemoryStore()
        manager = JmAuthManager('unused', store=store, auto_load=False)
        service = JmService(config={'download_dir': tempfile.gettempdir()})
        service.auth = manager
        client = _FakeClient()
        service.build_client_exact = lambda impl: client
        service.build_client = lambda *args, **kwargs: client

        status = service.login(
            'alice', 'secret-pass', remember=True, save_password=True)
        self.assertTrue(status['loggedIn'])
        self.assertEqual(status['username'], 'alice')
        self.assertEqual(status['userId'], '42')
        self.assertEqual(len(client.login_calls), 1)

        refreshed = service.refresh_login()
        self.assertTrue(refreshed['loggedIn'])
        self.assertEqual(len(client.login_calls), 2)
        self.assertEqual(client.login_calls[-1], ('alice', 'secret-pass'))

        client.fail_message = 'bad password secret-pass'
        with self.assertRaises(RuntimeError) as ctx:
            service.login('alice', 'secret-pass')
        self.assertNotIn('secret-pass', str(ctx.exception))

        out = service.logout()
        self.assertFalse(out['loggedIn'])

class AuthBridgeTest(unittest.TestCase):
    def setUp(self):
        self.emitter = _Emitter()
        self.service = _AuthBridgeService()
        self.backup = (
            android_bridge._service,
            android_bridge._emitter,
        )
        android_bridge._service = self.service
        android_bridge._emitter = self.emitter

    def tearDown(self):
        android_bridge._service, android_bridge._emitter = self.backup

    def _last(self, kind):
        for event in reversed(self.emitter.events):
            if event.get('kind') == kind:
                return event
        self.fail('missing event {}'.format(kind))

    def test_status_login_refresh_logout_actions(self):
        android_bridge.handle({'action': 'authStatus'})
        self.assertFalse(self._last('authStatus')['auth']['loggedIn'])

        android_bridge.handle({
            'action': 'authLogin',
            'username': 'alice',
            'password': 'pw',
            'remember': True,
            'savePassword': True,
        })
        status = self._last('authStatus')['auth']
        self.assertTrue(status['loggedIn'])
        self.assertEqual(status['username'], 'alice')
        self.assertEqual(
            self.service.calls[-1],
            ('login', 'alice', 'pw', True, True))

        android_bridge.handle({'action': 'authRefresh'})
        self.assertEqual(self.service.calls[-1], ('refresh',))

        android_bridge.handle({'action': 'authLogout'})
        self.assertFalse(self._last('authStatus')['auth']['loggedIn'])
        self.assertEqual(self.service.calls[-1], ('logout',))

    def test_login_error_uses_auth_error_event(self):
        android_bridge.handle({
            'action': 'authLogin',
            'username': 'bad',
            'password': 'pw',
        })
        event = self._last('authError')
        self.assertIn('用户名或密码错误', event['message'])


if __name__ == '__main__':
    unittest.main()
