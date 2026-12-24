# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from core.jm_library import JmLibrary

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


class _Service(object):
    def __init__(self, library):
        self.library = library


class AndroidCacheCleanupTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = os.path.join(self.temp.name, 'JMComic')
        self.store = os.path.join(self.temp.name, 'jmcomic_library.json')
        os.makedirs(self.root)
        self.lib = JmLibrary(self.root, self.store)
        self.emitter = _Emitter()
        self.backup = (
            android_bridge._service,
            android_bridge._emitter,
            android_bridge._download_dir,
            android_bridge._app_files,
        )
        android_bridge._service = _Service(self.lib)
        android_bridge._emitter = self.emitter
        android_bridge._download_dir = self.root
        android_bridge._app_files = self.temp.name

    def tearDown(self):
        (android_bridge._service, android_bridge._emitter,
         android_bridge._download_dir,
         android_bridge._app_files) = self.backup
        self.temp.cleanup()

    def _touch(self, rel, data=b'x'):
        path = os.path.join(self.root, *rel.split('/'))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(data)
        return path

    def _last_event(self, kind):
        for event in reversed(self.emitter.events):
            if event.get('kind') == kind:
                return event
        self.fail('missing event: {}'.format(kind))

    def test_startup_cleanup_keeps_online_cache_referenced_by_shelf(self):
        online = self._touch(
            '.online/990001/990001/00001.webp', b'webp')
        stale = self._touch('.zipcache/stale/00001.bin', b'old')
        self.lib.import_legacy()

        old = time.time() - 8 * 86400
        os.utime(os.path.join(self.root, '.online', '990001'),
                 (old, old))
        os.utime(os.path.join(self.root, '.zipcache', 'stale'),
                 (old, old))

        android_bridge._clean_reader_caches(max_age_days=7)

        self.assertTrue(os.path.exists(online))
        self.assertFalse(os.path.exists(stale))

    def test_clear_cache_protects_shelf_online_and_reports_actual_bytes(self):
        protected = self._touch(
            '.online/990001/990001/00001.webp', b'keep')
        self.lib.import_legacy()
        unprotected = self._touch(
            '.online/880002/00001.webp', b'drop')
        self._touch('.covers/cover.jpg', b'cover')

        before, _online = android_bridge._cache_sizes()
        android_bridge._do_clear_cache()
        after, _online_after = android_bridge._cache_sizes()

        event = self._last_event('cacheCleared')
        self.assertTrue(os.path.exists(protected))
        self.assertFalse(os.path.exists(unprotected))
        self.assertEqual(event['bytes'], before - after)
        self.assertGreater(event['bytes'], 0)

    def test_clear_cache_does_not_claim_bytes_when_delete_fails(self):
        self._touch('.covers/sub/cover.jpg', b'cover')
        with patch('android_bridge.shutil.rmtree',
                   side_effect=PermissionError('busy')):
            android_bridge._do_clear_cache()

        event = self._last_event('cacheCleared')
        self.assertEqual(event['bytes'], 0)
        self.assertTrue(os.path.exists(
            os.path.join(self.root, '.covers', 'sub', 'cover.jpg')))

    def test_nested_chapter_counts_map_to_flat_page(self):
        self._touch(
            '[JM123456]嵌套章节目录/第1章/00001.jpg', b'1')
        self._touch(
            '[JM123456]嵌套章节目录/第1章/00002.jpg', b'2')
        self._touch(
            '[JM123456]嵌套章节目录/第2章/00001.jpg', b'3')
        self.lib.import_legacy()

        self.assertEqual(
            android_bridge._chapter_image_counts('123456'), [2, 1])
        mapped = android_bridge._online_to_local_progress(
            '123456', {'chapter': 1, 'index': 1})
        self.assertEqual(mapped['index'], 3)
        self.assertEqual(mapped['chapter'], 0)


if __name__ == '__main__':
    unittest.main()
