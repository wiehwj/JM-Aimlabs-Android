# -*- coding: utf-8 -*-
import sys
import types
import unittest
from unittest.mock import patch

from core.jm_service import JmService


class InitializationNetworkTest(unittest.TestCase):
    def setUp(self):
        with JmService._DOMAIN_REACHABILITY_LOCK:
            JmService._DOMAIN_REACHABILITY_CACHE.clear()

    def tearDown(self):
        with JmService._DOMAIN_REACHABILITY_LOCK:
            JmService._DOMAIN_REACHABILITY_CACHE.clear()

    def test_reachable_domains_are_ranked_first_without_reordering_peers(self):
        checks = {
            'slow.test': False,
            'good-a.test': True,
            'good-b.test': True,
            'dead.test': False,
        }
        with patch.object(
                JmService, '_probe_domain_tcp',
                side_effect=lambda domain, timeout=None: checks[domain]):
            ordered, reachable = JmService.order_api_domains_by_reachability(
                ['slow.test', 'good-a.test', 'dead.test', 'good-b.test'],
                timeout=0.05)

        self.assertTrue(reachable)
        self.assertEqual(
            ordered,
            ['good-a.test', 'good-b.test', 'slow.test', 'dead.test'])

    def test_all_unreachable_domains_keep_original_order(self):
        with patch.object(
                JmService, '_probe_domain_tcp', return_value=False):
            ordered, reachable = JmService.order_api_domains_by_reachability(
                ['one.test', 'two.test'], timeout=0.05)

        self.assertFalse(reachable)
        self.assertEqual(ordered, ['one.test', 'two.test'])

    def test_probe_keeps_dependencies_ready_when_all_domains_time_out(self):
        fake_jmcomic = types.ModuleType('jmcomic')
        fake_jmcomic.__version__ = 'test-version'
        fake_jmcomic.JmOption = object
        fake_jmcomic.download_album = object
        fake_jmcomic.Feature = object
        service = JmService()

        with patch.dict(sys.modules, {'jmcomic': fake_jmcomic}), \
                patch.object(
                    JmService, 'ensure_api_domain_candidates',
                    return_value=False), \
                patch.object(
                    JmService, 'client_class_available', return_value=True), \
                patch.object(
                    service, 'ensure_working_client_impl',
                    side_effect=AssertionError('should not wait for client init')):
            ok, version, messages = service.probe()

        self.assertTrue(ok)
        self.assertEqual(version, 'test-version')
        self.assertIn('联网后可重试', ' '.join(messages))

    def test_probe_treats_client_connection_failure_as_network_warning(self):
        fake_jmcomic = types.ModuleType('jmcomic')
        fake_jmcomic.__version__ = 'test-version'
        fake_jmcomic.JmOption = object
        fake_jmcomic.download_album = object
        fake_jmcomic.Feature = object
        service = JmService()

        with patch.dict(sys.modules, {'jmcomic': fake_jmcomic}), \
                patch.object(
                    JmService, 'ensure_api_domain_candidates',
                    return_value=True), \
                patch.object(
                    JmService, 'client_class_available', return_value=True), \
                patch.object(
                    service, 'ensure_working_client_impl',
                    side_effect=ConnectionError(
                        'Connection to mirror timed out')):
            ok, _version, messages = service.probe()

        self.assertTrue(ok)
        self.assertIn('网络暂不可用', ' '.join(messages))


if __name__ == '__main__':
    unittest.main()
