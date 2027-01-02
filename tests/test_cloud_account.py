# -*- coding: utf-8 -*-
import json
import os
import sys
import threading
import unittest
from datetime import datetime
from types import SimpleNamespace

from core.jm_service import JmService

BRIDGE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge


class _FakeAuth(object):
    def __init__(self, logged_in=True):
        self.logged_in = logged_in
        self.calls = []

    def status(self):
        return {
            'loggedIn': self.logged_in,
            'username': 'alice' if self.logged_in else '',
            'userId': '42' if self.logged_in else '',
            'remember': True,
            'passwordStored': False,
            'persisted': True,
            'secureStorage': True,
            'storageBackend': 'test',
        }

    def logout(self):
        self.logged_in = False
        self.calls.append('logout')
        return self.status()


class _Page(object):
    def __init__(self, content=None, total=0, folders=None):
        self.content = list(content or [])
        self.total = total
        self.page_count = 1 if self.content else 0
        self.folder_list = list(folders or [])


class _FakeCloudClient(object):
    def __init__(self):
        self.calls = []

    def get_user_profile(self, user_id=None):
        self.calls.append(('profile', user_id))
        return {
            'uid': '42',
            'username': 'alice',
            'photo': '/avatar/a.png',
            'level': '7',
            'level_name': 'Lv7',
            'exp': '120',
            'expPercent': '66',
            'coin': '88',
            'album_favorites': '3',
            'album_favorites_max': '500',
            'badges': [{'name': '签到'}],
            'password': 'secret-password',
            'jwtToken': 'secret-jwt',
            'cookies': {'AVS': 'secret-cookie'},
            'nested': {'token': 'secret-token', 'safe': 'visible'},
        }

    def favorite_folder(self, page=1, order_by='mr', folder_id='0'):
        self.calls.append(('favorites', page, order_by, folder_id))
        return _Page(
            [(
                '350234',
                {
                    'name': '测试收藏',
                    'author': ['作者甲', '作者乙'],
                    'tags': ['标签一', '标签二'],
                    'description': '简介',
                    'category': {'title': '同人'},
                    'category_sub': {'title': '汉化'},
                    'image': '/media/cover.jpg',
                    'latest_ep': '第 3 话',
                    'latest_ep_aid': '350235',
                },
            )],
            total=1,
            folders=[
                {'FID': '10', 'name': '默认', 'count': '2'},
                {'FID': '0', 'name': '全部'},
            ],
        )

    def add_favorite_album(self, album_id, folder_id='0',
                           rollback_when_mismatch=True):
        self.calls.append(('favorite-add', album_id, folder_id,
                           rollback_when_mismatch))
        return SimpleNamespace(res_data={'msg': 'added'})

    def delete_favorite_album(self, album_id, folder_id='0',
                              rollback_when_mismatch=True):
        self.calls.append(('favorite-remove', album_id, folder_id,
                           rollback_when_mismatch))
        return SimpleNamespace(res_data={'msg': 'removed'})

    def move_favorite_album(self, album_id, folder_id):
        self.calls.append(('favorite-move', album_id, folder_id))
        return SimpleNamespace(res_data={'msg': 'moved'})

    def create_favorite_folder(self, folder_name):
        self.calls.append(('folder-create', folder_name))
        return SimpleNamespace(res_data={'msg': 'created'})

    def rename_favorite_folder(self, folder_id, folder_name):
        self.calls.append(('folder-rename', folder_id, folder_name))
        return SimpleNamespace(res_data={'msg': 'renamed'})

    def delete_favorite_folder(self, folder_id):
        self.calls.append(('folder-delete', folder_id))
        return SimpleNamespace(res_data={'msg': 'deleted'})

    def watch_list(self, page=1):
        self.calls.append(('watch', page))
        return _Page(
            [('100', {'name': '观看记录', 'author': '作者', 'tags': ['A']})],
            total=1,
        )

    def delete_watch_list(self, album_id):
        self.calls.append(('watch-remove', album_id))
        return SimpleNamespace(res_data={'status': 'ok'})

    def album_tracking(self, page=1):
        self.calls.append(('tracking', page))
        return _Page(
            [('200', {'name': '连载', 'series_id': '9'})],
            total=1,
        )

    def is_album_tracked(self, album_id):
        self.calls.append(('tracking-status', album_id))
        return True

    def toggle_album_tracking(self, album_id):
        self.calls.append(('tracking-toggle', album_id))
        return SimpleNamespace(res_data={'status': 'ok'})

    def like_album(self, album_id):
        self.calls.append(('like', album_id))
        return SimpleNamespace(res_data={'status': 'ok'})

    def get_favorite_tags(self):
        self.calls.append(('tags',))
        return ['中文', '彩色', '中文']

    def update_favorite_tags(self, tags, action='add'):
        self.calls.append(('tags-update', list(tags), action))
        return SimpleNamespace(res_data={'status': 'ok'})

    def get_daily(self, user_id=None):
        self.calls.append(('daily', user_id))
        today = datetime.now().strftime('%d')
        return SimpleNamespace(res_data={
            'daily_id': '72',
            'event_name': '每日签到',
            'currentProgress': '14.3%',
            'oldStep': 3,
            'record': [[{'date': today, 'signed': True, 'bonus': False}]],
            'password': 'must-not-leak',
        })

    def daily_checkin(self, **kwargs):
        self.calls.append(('checkin', dict(kwargs)))
        return SimpleNamespace(code=0, msg='Jcoin:10 EXP:10', res_data={})

    def album_comment(self, album_id, comment, **kwargs):
        self.calls.append(('comment-add', album_id, comment, dict(kwargs)))
        return SimpleNamespace(cid='cid-9', msg='ok', res_data={})

    def delete_comment(self, comment_id, album_id=None):
        self.calls.append(('comment-delete', comment_id, album_id))
        return SimpleNamespace(res_data={'status': 'ok'})


class AuthExpiredException(Exception):
    pass


class _ExpiredFavoriteApiClient(_FakeCloudClient):
    def favorite_folder(self, page=1, order_by='mr', folder_id='0'):
        self.calls.append(('favorite-expired', page, order_by, folder_id))
        raise AuthExpiredException('未登录或登录状态已失效')


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class CloudAccountServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = _FakeCloudClient()
        self.service = JmService.__new__(JmService)
        self.service.auth = _FakeAuth(True)
        self.service._on_log = None
        self.service._on_event = None
        self.service._cloud_write_lock = threading.Lock()
        self.service._auth_client = lambda: self.client

    def test_profile_redacts_credentials_and_normalizes_fields(self):
        profile = self.service.cloud_profile()
        self.assertEqual(profile['userId'], '42')
        self.assertEqual(profile['username'], 'alice')
        self.assertEqual(profile['favoriteCount'], 3)
        self.assertEqual(profile['badges'], ['签到'])
        details = profile['details']
        self.assertEqual(details['nested']['safe'], 'visible')
        for secret in ('secret-password', 'secret-jwt', 'secret-cookie',
                       'secret-token'):
            self.assertNotIn(secret, json.dumps(details, ensure_ascii=False))
        self.assertNotIn('password', details)
        self.assertNotIn('cookies', details)

    def test_cloud_requires_login(self):
        self.service.auth = _FakeAuth(False)
        with self.assertRaisesRegex(RuntimeError, '请先登录'):
            self.service.cloud_profile()

    def test_favorites_page_and_folder_mutations(self):
        page = self.service.cloud_favorites(2, '10', 'mp')
        self.assertEqual(page['page'], 2)
        self.assertEqual(page['folderId'], '10')
        self.assertEqual(page['items'][0]['id'], '350234')
        self.assertEqual(page['items'][0]['authors'], ['作者甲', '作者乙'])
        self.assertEqual(page['items'][0]['categorySub'], '汉化')
        self.assertEqual(page['folders'][0], {
            'id': '10', 'name': '默认', 'count': 2,
        })

        self.assertTrue(self.service.cloud_favorite_add('JM350234', '10')['ok'])
        self.assertTrue(self.service.cloud_favorite_remove('350234')['ok'])
        self.assertTrue(
            self.service.cloud_favorite_move('350234', '10')['ok'])
        self.assertTrue(self.service.cloud_folder_create(' 新收藏夹 ')['ok'])
        self.assertTrue(
            self.service.cloud_folder_rename('10', '重命名')['ok'])
        self.assertTrue(self.service.cloud_folder_delete('10')['ok'])
        self.assertIn(('favorite-add', '350234', '10', True),
                      self.client.calls)
        self.assertIn(('folder-create', '新收藏夹'), self.client.calls)

    def test_expired_api_favorite_falls_back_to_html_read_only(self):
        api_client = _ExpiredFavoriteApiClient()
        html_client = _FakeCloudClient()
        self.service._auth_client = lambda: api_client
        self.service.build_client_exact = lambda impl: (
            html_client if impl == 'html' else api_client)

        page = self.service.cloud_favorites(1, '0', 'mr')

        self.assertEqual(page['items'][0]['id'], '350234')
        self.assertEqual(page['folders'][0]['id'], '10')
        self.assertIn(('favorite-expired', 1, 'mr', '0'),
                      api_client.calls)
        self.assertIn(('favorites', 1, 'mr', '0'), html_client.calls)

    def test_refresh_without_saved_password_rejects_expired_favorite_token(self):
        class _NoPasswordAuth(object):
            username = 'alice'
            password = ''
            remember = True

            def is_logged_in(self):
                return True

            def mark_verified(self):
                raise AssertionError('expired token must not be marked verified')

        api_client = _ExpiredFavoriteApiClient()
        self.service.auth = _NoPasswordAuth()
        self.service._auth_client = lambda: api_client

        with self.assertRaisesRegex(RuntimeError, '会话已失效'):
            self.service.refresh_login()

    def test_watch_tracking_like_and_tags(self):
        watch = self.service.cloud_watch_history(2)
        tracking = self.service.cloud_tracking(3)
        self.assertEqual(watch['items'][0]['title'], '观看记录')
        self.assertEqual(tracking['items'][0]['seriesId'], '9')
        self.assertTrue(self.service.cloud_watch_remove('100')['ok'])
        self.assertTrue(self.service.cloud_tracking_status('200')['tracked'])
        self.assertTrue(self.service.cloud_tracking_toggle('200')['ok'])
        self.assertTrue(self.service.cloud_like('350234')['ok'])
        self.assertEqual(
            self.service.cloud_favorite_tags()['tags'], ['中文', '彩色'])
        updated = self.service.cloud_update_favorite_tags(
            '中文, 黑白', 'remove')
        self.assertEqual(updated['tags'], ['中文', '黑白'])
        self.assertIn(('tags-update', ['中文', '黑白'], 'remove'),
                      self.client.calls)

    def test_daily_and_checkin(self):
        daily = self.service.cloud_daily()
        self.assertEqual(daily['dailyId'], '72')
        self.assertTrue(daily['checkedToday'])
        self.assertNotIn('must-not-leak',
                         json.dumps(daily, ensure_ascii=False))
        result = self.service.cloud_checkin('2026-12-23')
        self.assertTrue(result['ok'])
        self.assertFalse(result['alreadyChecked'])
        self.assertIn(('checkin', {
            'user_id': '42', 'date': '2026-12-23',
        }), self.client.calls)
        with self.assertRaisesRegex(ValueError, 'YYYY-MM-DD'):
            self.service.cloud_checkin('2026/12/23')

    def test_comment_write_and_delete(self):
        comment = SimpleNamespace(
            comment_id='cid-2', user_id='42', nickname='alice',
            content='我的评论', created_at='2026-12-23', likes='3',
            is_spoiler=False, replies=[],
        )
        entry = self.service._comment_entry(comment)
        self.assertEqual(entry['userId'], '42')
        added = self.service.cloud_comment_add(
            '350234', '测试评论', reply_to='cid-1', spoiler=True)
        self.assertTrue(added['ok'])
        self.assertEqual(added['commentId'], 'cid-9')
        self.assertIn((
            'comment-add', '350234', '测试评论',
            {'status': 'true', 'comment_id': 'cid-1'},
        ), self.client.calls)
        deleted = self.service.cloud_comment_delete('cid-9', '350234')
        self.assertTrue(deleted['ok'])
        self.assertIn(('comment-delete', 'cid-9', '350234'),
                      self.client.calls)


class CloudBridgeTests(unittest.TestCase):
    def setUp(self):
        self.emitter = _Emitter()
        self.backup = (android_bridge._service, android_bridge._emitter,
                       android_bridge._download_dir)
        self.client = _FakeCloudClient()
        self.service = JmService.__new__(JmService)
        self.service.auth = _FakeAuth(True)
        self.service._on_log = None
        self.service._on_event = None
        self.service._cloud_write_lock = threading.Lock()
        self.service._auth_client = lambda: self.client
        android_bridge._service = self.service
        android_bridge._emitter = self.emitter
        android_bridge._download_dir = None

    def tearDown(self):
        (android_bridge._service, android_bridge._emitter,
         android_bridge._download_dir) = self.backup

    def test_dispatch_emits_cloud_result_and_error(self):
        android_bridge.handle({
            'action': 'cloudTrackingStatus',
            'id': '200',
        })
        self.assertEqual(self.emitter.events[-1], {
            'kind': 'cloudResult',
            'action': 'cloudTrackingStatus',
            'result': {'id': '200', 'tracked': True},
        })

        android_bridge.handle({
            'action': 'cloudFavoriteMove',
            'id': '200',
            'folderId': '0',
        })
        self.assertEqual(self.emitter.events[-1]['kind'], 'cloudError')
        self.assertEqual(
            self.emitter.events[-1]['action'], 'cloudFavoriteMove')
        self.assertIn('具体收藏夹', self.emitter.events[-1]['message'])


if __name__ == '__main__':
    unittest.main()
