# -*- coding: utf-8 -*-
import json
import os
import sys
import unittest
from unittest.mock import patch

from core.jm_service import JmService

BRIDGE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge


class _Page(object):
    def __init__(self, items, total=None, page_count=None):
        self.items = list(items)
        self.total = len(self.items) if total is None else total
        self.page_count = 1 if page_count is None else page_count

    def iter_id_title_tag(self):
        for item in self.items:
            yield item


class _Client(object):
    def __init__(self):
        self.calls = []

    def search_site(self, query, **kwargs):
        self.calls.append(('search_site', query, kwargs))
        return _Page([
            ('101', 'Search result', ['tag-a']),
        ], total=21, page_count=3)

    def latest(self, page):
        self.calls.append(('latest', page))
        return _Page([{'id': '201', 'title': 'Latest'}])

    def random_recommend(self):
        self.calls.append(('random_recommend',))
        return _Page([{'id': '202', 'title': 'Random'}])

    def hot_tags(self):
        self.calls.append(('hot_tags',))
        return ['纯爱', ' ', '校园']

    def get_week(self):
        self.calls.append(('get_week',))
        return {
            'categories': [{'id': '42', 'title': '第42期', 'time': '本周'}],
            'type': [{'id': 'manga', 'title': '日漫'}],
        }

    def week_filter(self, category_id=None, week_type='manga', page=1):
        self.calls.append(
            ('week_filter', category_id, week_type, page))
        return _Page([{'id': '301', 'title': 'Weekly'}], page_count=2)

    def serialization(self, date='0', ser_type='all', page=1):
        self.calls.append(('serialization', date, ser_type, page))
        return _Page([{'id': '401', 'title': 'Serial'}])


class DiscoveryFiltersTest(unittest.TestCase):
    def setUp(self):
        self.client = _Client()
        self.html_client = _Client()
        self.service = JmService()
        self.service.build_client = lambda *args, **kwargs: self.client
        self.service.build_client_exact = (
            lambda impl: self.html_client if impl == 'html' else self.client)

    def test_search_passes_full_filter_set_to_upstream_client(self):
        items, total, page_count = self.service.search_entries(
            'MANA', 'site', 2,
            order_by='old', time='a', category='doujin',
            sub_category='chinese', year=2025, month=1)

        self.assertEqual(
            self.html_client.calls[0],
            ('search_site', 'MANA', {
                'page': 2, 'order_by': 'old', 'time': 'a',
                'category': 'doujin',
                'sub_category': 'chinese', 'year': 2025, 'month': 1,
            }))
        self.assertEqual(items, [
            {'id': '101', 'title': 'Search result', 'tags': ['tag-a']},
        ])
        self.assertEqual((total, page_count), (21, 3))
        self.assertEqual(self.client.calls, [])

    def test_old_search_signature_receives_only_supported_filters(self):
        class _OldClient(object):
            def __init__(self):
                self.kwargs = None

            def search_site(self, query, page=1, order_by='mr',
                            time='a', category='0'):
                self.kwargs = {
                    'page': page, 'order_by': order_by,
                    'time': time, 'category': category,
                }
                return _Page([('1', 'Old', [])])

        client = _OldClient()
        self.service._search_page(
            client, 'q', 'site', 3, order_by='old', time='mv',
            category='doujin', sub_category='chinese',
            year=2026, month=12)

        self.assertEqual(client.kwargs, {
            'page': 3, 'order_by': 'old', 'time': 'mv',
            'category': 'doujin',
        })

    def test_internal_typeerror_is_not_retried_without_filters(self):
        class _BrokenClient(object):
            def __init__(self):
                self.calls = 0

            def search_site(self, query, page=1, **kwargs):
                self.calls += 1
                raise TypeError('internal client bug')

        client = _BrokenClient()
        with self.assertRaisesRegex(TypeError, 'internal client bug'):
            self.service._search_page(
                client, 'q', 'site', 1, order_by='old',
                category='doujin', sub_category='chinese',
                year=2026, month=12)

        self.assertEqual(client.calls, 1)

    def test_api_only_filters_stay_on_configured_api_client(self):
        self.service.search_entries(
            'MANA', 'site', 1, order_by='old',
            category='0', year=2026, month=11)

        self.assertEqual(len(self.client.calls), 1)
        self.assertEqual(self.html_client.calls, [])

    def test_time_range_filter_uses_html_client(self):
        self.service.search_entries(
            'MANA', 'site', 1, order_by='tf', time='w', category='0')

        self.assertEqual(len(self.html_client.calls), 1)
        self.assertEqual(
            self.html_client.calls[0][2]['time'], 'w')
        self.assertEqual(self.client.calls, [])

    def test_mobile_cosplay_category_maps_to_html_pair(self):
        self.service.search_entries(
            'MANA', 'site', 1, category='another_cosplay')

        self.assertEqual(
            self.html_client.calls[0][2]['category'], 'another')
        self.assertEqual(
            self.html_client.calls[0][2]['sub_category'], 'cosplay')

    def test_html_filter_failure_never_falls_back_to_unfiltered_api(self):
        def fail_exact(_impl):
            raise RuntimeError('html unavailable')

        self.service.build_client_exact = fail_exact
        with self.assertRaisesRegex(RuntimeError, '需要 HTML 网页端客户端'):
            self.service.search_entries(
                'MANA', 'site', 1, category='doujin',
                sub_category='chinese')

        self.assertEqual(self.client.calls, [])

    def test_filter_normalization_preserves_upstream_subcategory_case(self):
        self.assertEqual(
            self.service.normalize_sub_category('doujin', 'cg'), 'CG')
        self.assertIsNone(
            self.service.normalize_sub_category('hanman', 'cosplay'))
        self.assertEqual(
            self.service.normalize_search_filters('old', 'a', 'meiman'),
            ('old', 'a', 'meiman'))
        self.assertEqual(
            self.service.normalize_search_filters('bad', 'x', 'bad'),
            ('mr', 'a', '0'))

    def test_search_date_validation_matches_upstream_semantics(self):
        self.assertEqual(
            self.service.normalize_search_date('2026', '12'), (2026, 12))
        self.assertEqual(
            self.service.normalize_search_date(2026, 13), (2026, None))
        self.assertEqual(
            self.service.normalize_search_date(None, 12), (None, None))
        self.assertEqual(
            self.service.normalize_search_date('bad', 1), (None, None))

    def test_latest_random_and_hot_tags(self):
        items, total, pages = self.service.latest_entries(3)
        self.assertEqual(self.client.calls[-1], ('latest', 3))
        self.assertEqual(items[0]['id'], '201')
        self.assertEqual((total, pages), (1, 1))

        items, _, _ = self.service.random_recommend_entries()
        self.assertEqual(items[0]['id'], '202')

        tags = self.service.hot_tags()
        self.assertEqual(tags, ['纯爱', '校园'])

    def test_week_catalog_and_entries(self):
        catalog = self.service.week_catalog()
        self.assertEqual(catalog['categories'][0]['id'], '42')
        self.assertEqual(catalog['type'][0]['id'], 'manga')

        items, total, pages = self.service.week_entries(
            category_id='42', week_type='manga', page=1)
        self.assertEqual(
            self.client.calls[-1], ('week_filter', '42', 'manga', 1))
        self.assertEqual(items[0]['title'], 'Weekly')
        self.assertEqual((total, pages), (1, 2))

    def test_week_entries_reject_unsafe_tokens(self):
        self.service.week_entries(
            category_id='../bad', week_type='bad type!', page=1)
        self.assertEqual(
            self.client.calls[-1],
            ('week_filter', None, 'manga', 1))

    def test_serialization_normalizes_date_type_and_page(self):
        self.service.serialization_entries(
            date='6', ser_type='HANMAN', page=2)
        self.assertEqual(
            self.client.calls[-1], ('serialization', '6', 'hanman', 2))

        self.service.serialization_entries(
            date='99', ser_type='bad', page=0)
        self.assertEqual(
            self.client.calls[-1], ('serialization', '0', 'all', 1))

    def test_android_bridge_dispatches_p1_read_only_actions(self):
        events = []

        class Emitter(object):
            def emit(self, raw):
                events.append(json.loads(raw))

        class BridgeService(object):
            def week_catalog(self):
                return {
                    'categories': [{'id': '42', 'title': '第42期'}],
                    'type': [{'id': 'manga', 'title': '日漫'}],
                }

            def hot_tags(self):
                return ['纯爱', '校园']

        service = BridgeService()
        with patch.object(android_bridge, '_service', service), \
                patch.object(android_bridge, '_emitter', Emitter()):
            android_bridge.handle({'action': 'weekCatalog', 'seq': 7})
            android_bridge.handle({'action': 'hotTags', 'seq': 8})

        self.assertEqual(events[0]['kind'], 'weekCatalog')
        self.assertEqual(events[0]['seq'], 7)
        self.assertEqual(events[0]['categories'][0]['id'], '42')
        self.assertEqual(events[1], {
            'kind': 'hotTags', 'tags': ['纯爱', '校园'], 'seq': 8,
        })


if __name__ == '__main__':
    unittest.main()
