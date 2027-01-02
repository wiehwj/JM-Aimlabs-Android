# -*- coding: utf-8 -*-
import unittest

from core.jm_recommend import collect_interest_profile, collect_interest_terms


class RecommendProfileTest(unittest.TestCase):
    def test_profile_uses_all_local_signal_types_with_reasons(self):
        profile = collect_interest_profile(
            favorites=[{
                'title': 'Favorite title', 'tags': ['纯爱'],
                'authors': ['作者甲'],
            }],
            liked_entries=[{
                'title': 'Liked title', 'tags': ['校园'],
            }],
            history_entries=[{
                'title': 'Watched title', 'tags': ['日常'],
                'authors': ['作者乙'],
            }],
            progress_entries=[{
                'title': 'Finished', 'tags': ['完结'],
                'ratio': 1.0,
            }],
            searches=['纯爱'],
            max_terms=12,
        )

        by_term = {item['term']: item for item in profile}
        self.assertIn('纯爱', by_term)
        self.assertIn('校园', by_term)
        self.assertIn('日常', by_term)
        self.assertIn('完结', by_term)
        self.assertIn('作者乙', by_term)
        self.assertEqual(by_term['纯爱']['type'], 'tag')
        self.assertIn('收藏', by_term['纯爱']['reason'])
        self.assertGreater(by_term['纯爱']['score'],
                           by_term['日常']['score'])

    def test_legacy_interest_terms_now_use_history_tags(self):
        terms = collect_interest_terms(
            favorites=[],
            history_entries=[{
                'title': 'History', 'tags': ['历史标签'],
                'authors': ['历史作者'],
            }],
        )

        self.assertIn(('tag', '历史标签'), terms)
        self.assertIn(('site', '历史作者'), terms)

    def test_empty_profile_is_safe(self):
        self.assertEqual(collect_interest_profile(), [])

    def test_cloud_favorites_watch_and_tracking_join_interest_profile(self):
        profile = collect_interest_profile(
            cloud_favorites=[
                {'id': '1', 'title': 'Cloud Favorite',
                 'tags': ['云收藏标签'], 'authors': ['云作者']},
            ],
            cloud_history=[
                {'id': '2', 'title': 'Cloud Watch', 'tags': ['云观看标签']},
            ],
            cloud_tracking=[
                {'id': '3', 'title': 'Cloud Tracking', 'tags': ['云追更标签']},
            ],
        )
        terms = {item['term']: item['reason'] for item in profile}

        self.assertIn('云收藏标签', terms)
        self.assertIn('云观看标签', terms)
        self.assertIn('云追更标签', terms)
        self.assertIn('云收藏', terms['云收藏标签'])
        self.assertIn('云端观看', terms['云观看标签'])
        self.assertIn('云追更', terms['云追更标签'])


if __name__ == '__main__':
    unittest.main()
