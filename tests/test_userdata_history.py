# -*- coding: utf-8 -*-
import json
import os
import tempfile
import threading
import unittest
from unittest.mock import patch

from core.jm_userdata import JmUserData


class UserDataHistoryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.temp.name, 'jmcomic_userdata.json')
        self.store = JmUserData(self.path)

    def tearDown(self):
        self.temp.cleanup()

    def test_dislike_feedback_persists_reasons_and_avoid_tags(self):
        state = self.store.set_interest(
            '12345', 'dislike', title='Example',
            tags=['校园', '画风测试'],
            reasons=['画风不喜欢', '画风不喜欢'],
            avoid_tags=['校园', '校园'])

        self.assertEqual(state, 'dislike')
        entry = self.store.interests('dislike')[0]
        self.assertEqual(entry['reasons'], ['画风不喜欢'])
        self.assertEqual(entry['avoid_tags'], ['校园'])

        self.store.set_interest('12345', 'dislike', title='Updated')
        preserved = self.store.interests('dislike')[0]
        self.assertEqual(preserved['title'], 'Updated')
        self.assertEqual(preserved['reasons'], ['画风不喜欢'])
        self.assertEqual(preserved['avoid_tags'], ['校园'])

    def test_avoid_tags_can_be_removed_and_cleared(self):
        self.store.set_interest(
            '1', 'dislike', avoid_tags=['校园', '猎奇'])
        self.store.set_interest(
            '2', 'dislike', avoid_tags=['校园', '纯爱'])

        self.assertEqual(self.store.remove_avoid_tag('校园'), 2)
        entries = {entry['id']: entry
                   for entry in self.store.interests('dislike')}
        self.assertEqual(entries['1']['avoid_tags'], ['猎奇'])
        self.assertEqual(entries['2']['avoid_tags'], ['纯爱'])

        self.assertEqual(self.store.clear_avoid_tags(), 2)
        self.assertTrue(all(
            entry['avoid_tags'] == []
            for entry in self.store.interests('dislike')))

    def test_upsert_deduplicates_moves_first_and_preserves_empty_metadata(self):
        with patch('core.jm_userdata.time.time',
                   side_effect=[100.0, 150.0, 200.0]):
            self.store.record_history(
                '11', title='First', authors=['A'], tags=['tag'],
                cover='covers/11.jpg', source='detail')
            self.store.record_history('22', title='Second')
            updated = self.store.record_history(
                '11', title='', authors=[], tags=None, cover='', source='')

        items = self.store.history()
        self.assertEqual([item['id'] for item in items], ['11', '22'])
        self.assertEqual(updated['title'], 'First')
        self.assertEqual(items[0]['authors'], ['A'])
        self.assertEqual(items[0]['tags'], ['tag'])
        self.assertEqual(items[0]['cover'], 'covers/11.jpg')
        self.assertEqual(items[0]['source'], 'detail')

    def test_history_is_sorted_by_viewed_at_and_limit_applies(self):
        with patch('core.jm_userdata.time.time', side_effect=[10.0, 30.0, 20.0]):
            self.store.record_history('1', title='One')
            self.store.record_history('2', title='Two')
            self.store.record_history('3', title='Three')

        self.assertEqual(
            [item['id'] for item in self.store.history()], ['2', '3', '1'])
        self.assertEqual(
            [item['id'] for item in self.store.history(limit=2)], ['2', '3'])

    def test_history_caps_at_three_hundred_and_drops_oldest(self):
        with patch('core.jm_userdata.time.time', side_effect=range(1, 306)):
            for index in range(1, 306):
                self.store.record_history(str(index), title=str(index))

        items = self.store.history()
        self.assertEqual(len(items), 300)
        self.assertEqual(items[0]['id'], '305')
        self.assertEqual(items[-1]['id'], '6')

    def test_remove_history_only_removes_requested_item(self):
        self.store.record_history('1', title='One')
        self.store.record_history('2', title='Two')

        self.assertTrue(self.store.remove_history('1'))
        self.assertFalse(self.store.remove_history('404'))
        self.assertEqual([item['id'] for item in self.store.history()], ['2'])

    def test_clear_history_preserves_other_userdata(self):
        self.store.add_favorite(
            '1', title='Fav', authors=['A'], tags=['T'], cover='fav.jpg')
        self.store.set_progress(
            'online:1', index=2, total=10, title='Fav')
        self.store.set_interest('1', 'like', title='Fav', tags=['T'])
        self.store.add_search_history('query')
        self.store.record_history('1', title='Watched')

        self.assertEqual(self.store.clear_history(), 1)

        self.assertEqual(len(self.store.history()), 0)
        self.assertTrue(self.store.is_favorite('1'))
        self.assertIsNotNone(self.store.get_progress('online:1'))
        self.assertEqual(self.store.get_interest('1'), 'like')
        self.assertEqual(self.store.search_history(), ['query'])

    def test_missing_and_corrupt_files_return_empty_history(self):
        self.assertEqual(self.store.history(), [])
        with open(self.path, 'w', encoding='utf-8') as f:
            f.write('{broken')
        self.assertEqual(self.store.history(), [])

    def test_old_version_file_is_migrated_without_losing_fields(self):
        old = {
            'version': 2,
            'favorites': {'1': {'id': '1', 'title': 'Old'}},
            'progress': {'online:1': {'album_id': '1', 'index': 1, 'total': 4}},
            'interests': {},
            'searches': ['old'],
        }
        with open(self.path, 'w', encoding='utf-8') as f:
            json.dump(old, f)

        self.assertEqual(self.store.history(), [])
        self.store.record_history('2', title='New')

        self.assertTrue(self.store.is_favorite('1'))
        self.assertIsNotNone(self.store.get_progress('online:1'))
        with open(self.path, 'r', encoding='utf-8') as f:
            saved = json.load(f)
        self.assertEqual(saved['version'], 3)
        self.assertIn('2', saved['history'])

    def test_concurrent_toggle_favorite_is_atomic(self):
        barrier = threading.Barrier(2)
        results = []

        def worker():
            barrier.wait()
            results.append(self.store.toggle_favorite('99', title='Race'))

        threads = [threading.Thread(target=worker) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=5)

        self.assertEqual(sorted(results), [False, True])
        self.assertFalse(self.store.is_favorite('99'))


if __name__ == '__main__':
    unittest.main()
