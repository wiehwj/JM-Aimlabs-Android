# -*- coding: utf-8 -*-
import collections
import os
import sys
import unittest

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
