# -*- coding: utf-8 -*-
import collections
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

BRIDGE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge


class AndroidBridgeProtocolTest(unittest.TestCase):
    def test_old_bottom_nav_settings_maps_to_personal_without_losing_tabs(self):
        cleaned = android_bridge._clean_nav_value(
            ['home', 'download', 'library', 'settings'],
            ('home', 'download', 'ranking', 'library', 'history'),
            ('feed', 'profile'), {'settings': 'profile'})

        self.assertEqual(
            cleaned, ['home', 'download', 'library', 'feed', 'profile'])
        self.assertEqual(cleaned.count('feed'), 1)
        self.assertEqual(cleaned.count('profile'), 1)
        self.assertNotIn('settings', cleaned)

        default_cleaned = android_bridge._clean_nav_value(
            ['home', 'download', 'library', 'profile'],
            ('home', 'download', 'ranking', 'library', 'history'),
            ('feed', 'profile'), {'settings': 'profile'})
        self.assertEqual(
            default_cleaned, ['home', 'download', 'library', 'feed', 'profile'])

    def test_history_progress_payload_reuses_display_fields(self):
        self.assertEqual(
            android_bridge._history_progress_payload(
                'online', {'index': 11, 'total': 40}),
            {'index': 11, 'total': 40, 'ratio': 0.3,
             'completed': False, 'scope': 'online'})
        self.assertTrue(
            android_bridge._history_progress_payload(
                'local', {'index': 9, 'total': 10})['completed'])

    def test_for_you_section_uses_polite_home_title(self):
        section = android_bridge._home_section(
            'for_you', '为你推荐', None, None, [], feed=True)

        self.assertEqual(section['title'], '为您推荐')
        self.assertEqual(section['key'], 'for_you')
        self.assertTrue(section['feed'])

    def test_home_avoid_tags_match_case_insensitively(self):
        class UserData(object):
            def interests(self, state):
                self.state = state
                return [{'avoid_tags': ['School', '校园']}]

        userdata = UserData()
        avoid = android_bridge._home_avoid_tags(userdata)

        self.assertEqual(userdata.state, 'dislike')
        self.assertEqual(avoid, {'school', '校园'})
        self.assertTrue(android_bridge._home_item_has_avoid_tag(
            {'tags': ['SCHOOL']}, avoid))
        self.assertFalse(android_bridge._home_item_has_avoid_tag(
            {'tags': ['纯爱']}, avoid))

    def test_interest_tags_reads_full_album_detail_without_opening_it(self):
        class Service(object):
            userdata = None

            def extract_id(self, value):
                return str(value or '').replace('JM', '')

            def album_detail(self, album_id):
                self.requested = album_id
                return {'tags': ['校园', '校园', ' 纯爱 ', '']}

        service = Service()
        with patch.object(
                android_bridge, '_require_service', return_value=service), \
                patch.object(android_bridge, '_emit') as emit:
            android_bridge._do_interest_tags({'id': 'JM12345', 'seq': 7})

        self.assertEqual(service.requested, '12345')
        emit.assert_called_once_with({
            'kind': 'interestTags',
            'id': '12345',
            'tags': ['校园', '纯爱'],
            'seq': 7,
        })

    def test_download_reuses_online_photo_cache_without_refetching(self):
        with tempfile.TemporaryDirectory() as temp:
            cache = os.path.join(temp, '.online', '12345', '67890')
            os.makedirs(cache)
            first = os.path.join(cache, '00001.jpg')
            second = os.path.join(cache, '00002.jpg')
            with open(first, 'wb') as stream:
                stream.write(b'first')
            with open(second, 'wb') as stream:
                stream.write(b'second')

            class Image(object):
                def __init__(self, index):
                    self.index = index

            class Photo(list):
                album_id = '12345'
                photo_id = '67890'

            class Option(object):
                def decide_image_filepath(self, image):
                    return os.path.join(
                        temp, 'download', '001.jpg'
                        if image.index == 0 else '002.jpg')

            photo = Photo([Image(0), Image(1)])
            old_dir = android_bridge._download_dir
            android_bridge._download_dir = temp
            try:
                reused = android_bridge._seed_download_from_online_cache(
                    photo, Option())
            finally:
                android_bridge._download_dir = old_dir

            self.assertEqual(reused, 2)
            with open(os.path.join(temp, 'download', '001.jpg'), 'rb') as stream:
                self.assertEqual(stream.read(), b'first')
            with open(os.path.join(temp, 'download', '002.jpg'), 'rb') as stream:
                self.assertEqual(stream.read(), b'second')

    def test_interest_preferences_aggregate_avoid_tags(self):
        class UserData(object):
            def interests(self, state):
                self.state = state
                return [
                    {'avoid_tags': ['校园', '纯爱']},
                    {'avoid_tags': ['校园', '猎奇']},
                ]

        userdata = UserData()
        with patch.object(
                android_bridge, '_require_userdata', return_value=userdata), \
                patch.object(android_bridge, '_emit') as emit:
            android_bridge._do_interest_preferences()

        self.assertEqual(userdata.state, 'dislike')
        emit.assert_called_once_with({
            'kind': 'interestPreferences',
            'tags': [
                {'tag': '校园', 'count': 2},
                {'tag': '猎奇', 'count': 1},
                {'tag': '纯爱', 'count': 1},
            ],
            'operation': 'load',
        })

    def test_feed_pattern_takes_six_interest_three_ranking_one_explore(self):
        state = {
            'streams': {
                'interest': collections.deque(
                    {'id': 'i{}'.format(i)} for i in range(20)),
                'ranking': collections.deque(
                    {'id': 'r{}'.format(i)} for i in range(20)),
                'explore': collections.deque(
                    {'id': 'e{}'.format(i)} for i in range(20)),
            },
            'shown_ids': set(),
        }

        batch = android_bridge._feed_take_batch(state, 10)
        counts = collections.Counter(
            item['_feed_stream'] if '_feed_stream' in item else
            ('interest' if item['id'].startswith('i') else
             ('ranking' if item['id'].startswith('r') else 'explore'))
            for item in batch)

        self.assertEqual(counts, {'interest': 6, 'ranking': 3, 'explore': 1})

    def test_cold_start_jobs_mix_rankings_and_exploration(self):
        jobs = android_bridge._feed_build_jobs([], 1)
        streams = collections.Counter(job['stream'] for job in jobs)

        self.assertEqual(streams['interest'], 0)
        self.assertGreaterEqual(streams['ranking'], 2)
        self.assertEqual(streams['explore'], 1)
        self.assertEqual(
            set(job['rank'] for job in jobs if job['stream'] == 'ranking'),
            {'day', 'week'})


if __name__ == '__main__':
    unittest.main()
