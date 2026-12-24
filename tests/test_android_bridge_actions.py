# -*- coding: utf-8 -*-
import collections
import json
import os
import sys
import tempfile
import unittest

from core.jm_userdata import JmUserData

BRIDGE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class _Library(object):
    def entries(self, prune=False):
        return []

    def get(self, album_id):
        return None


class _FakeService(object):
    def __init__(self, userdata):
        self.userdata = userdata
        self.library = _Library()
        self.search_calls = []
        self.ranking_calls = []
        self._serial = 0

    def extract_id(self, raw):
        digits = ''.join(ch for ch in str(raw or '') if ch.isdigit())
        return digits or None

    def _next_id(self, prefix):
        self._serial += 1
        return prefix + str(self._serial)

    def search_entries(self, term, stype='site', page=1, **_kwargs):
        self.search_calls.append((term, stype, page))
        items = []
        for index in range(8):
            items.append({
                'id': self._next_id('q'),
                'title': '{} 结果 {} {}'.format(term, page, index),
                'tags': [term],
            })
        return items, 80, 8

    def ranking(self, kind='week', category='0', page=1):
        self.ranking_calls.append((kind, category, page))
        items = []
        for index in range(8):
            items.append({
                'id': self._next_id('r'),
                'title': '{} {} {} {}'.format(
                    kind, category, page, index),
                'tags': ['热门'],
            })
        return items, 80, 8


class AndroidBridgeActionsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.temp.name, 'jmcomic_userdata.json')
        self.userdata = JmUserData(self.path)
        self.service = _FakeService(self.userdata)
        self.emitter = _Emitter()
        self.backup = (
            android_bridge._service, android_bridge._emitter,
            android_bridge._download_dir, android_bridge._app_files,
            android_bridge._feed_state, android_bridge._feed_latest_seq,
            android_bridge._feed_change_version, android_bridge._emit_covers,
        )
        android_bridge._service = self.service
        android_bridge._emitter = self.emitter
        android_bridge._download_dir = os.path.join(self.temp.name, 'downloads')
        android_bridge._app_files = self.temp.name
        os.makedirs(android_bridge._download_dir, exist_ok=True)
        android_bridge._feed_state = {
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
            'built_version': -1,
            'round': 0,
            'exhausted': False,
        }
        android_bridge._feed_latest_seq = -1
        android_bridge._feed_change_version = 0
        android_bridge._emit_covers = lambda _items: None

    def tearDown(self):
        (android_bridge._service, android_bridge._emitter,
         android_bridge._download_dir, android_bridge._app_files,
         android_bridge._feed_state, android_bridge._feed_latest_seq,
         android_bridge._feed_change_version,
         android_bridge._emit_covers) = self.backup
        self.temp.cleanup()

    def _last_event(self, kind):
        for event in reversed(self.emitter.events):
            if event.get('kind') == kind:
                return event
        self.fail('missing event: {}'.format(kind))

    def test_history_actions_emit_camel_case_items_and_preserve_other_data(self):
        self.userdata.add_favorite('10', title='Favorite')
        self.userdata.set_progress(
            'online:10', index=11, total=40, title='Watched')
        self.userdata.record_history(
            '10', title='Watched', authors=['A'], tags=['T'])

        android_bridge.handle({'action': 'history', 'limit': 100})
        event = self._last_event('history')
        self.assertEqual(event['items'][0]['id'], '10')
        self.assertEqual(event['items'][0]['viewedAt'],
                         self.userdata.history()[0]['viewed_at'])
        self.assertEqual(event['items'][0]['progress']['ratio'], 0.3)
        self.assertEqual(event['items'][0]['progress']['scope'], 'online')

        android_bridge.handle({'action': 'historyRemove', 'id': '10'})
        self.assertTrue(self._last_event('historyRemoved')['ok'])
        self.assertFalse(self.userdata.remove_history('10'))

        self.userdata.record_history('10', title='Watched')
        android_bridge.handle({'action': 'historyClear'})
        self.assertEqual(self._last_event('historyCleared')['count'], 1)
        self.assertTrue(self.userdata.is_favorite('10'))
        self.assertIsNotNone(self.userdata.get_progress('online:10'))

    def test_feed_uses_watch_tags_excludes_history_and_mixes_sources(self):
        self.userdata.add_favorite(
            'fav', title='Favorite', tags=['收藏标签'])
        self.userdata.set_interest(
            'like-id', 'like', title='Liked', tags=['兴趣标签'])
        self.userdata.record_history(
            'seen-id', title='Already watched', authors=['作者'],
            tags=['观看标签'])
        self.userdata.set_interest(
            'blocked-id', 'dislike', title='Blocked', tags=['屏蔽'])

        android_bridge.handle({
            'action': 'feed', 'reset': True, 'seq': 1})
        event = self._last_event('feed')
        self.assertEqual(event['seq'], 1)
        self.assertLessEqual(len(event['items']), 10)
        self.assertTrue(event['items'])
        ids = set(item['id'] for item in event['items'])
        self.assertNotIn('seen-id', ids)
        self.assertNotIn('blocked-id', ids)
        self.assertTrue(any('观看标签' in call[0]
                            for call in self.service.search_calls))
        reasons = [item['reason'] for item in event['items']]
        self.assertTrue(any('收藏' in reason for reason in reasons))
        self.assertTrue(any('热门' in reason or reason == '换换口味'
                            for reason in reasons))

    def test_feed_cold_start_still_returns_a_batch(self):
        android_bridge.handle({
            'action': 'feed', 'reset': True, 'seq': 1})
        event = self._last_event('feed')
        self.assertEqual(len(event['items']), 10)
        self.assertTrue(event['items'])
        self.assertTrue(all(item['reason'] for item in event['items']))


if __name__ == '__main__':
    unittest.main()
