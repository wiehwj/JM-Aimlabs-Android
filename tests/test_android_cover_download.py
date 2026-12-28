# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch


ROOT = os.path.dirname(os.path.dirname(__file__))
BRIDGE_DIR = os.path.join(
    ROOT, 'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge
from core.jm_service import build_default_config


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class AndroidCoverDownloadTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = self.temp.name
        self.backup = (
            android_bridge._app_files,
            android_bridge._download_dir,
            android_bridge._emitter,
            android_bridge._service,
            android_bridge._config_path,
        )
        android_bridge._app_files = self.root
        android_bridge._download_dir = self.root
        android_bridge._emitter = _Emitter()
        android_bridge._service = None
        android_bridge._config_path = os.path.join(
            self.root, 'jmcomic_gui.json')

    def tearDown(self):
        (android_bridge._app_files,
         android_bridge._download_dir,
         android_bridge._emitter,
         android_bridge._service,
         android_bridge._config_path) = self.backup
        self.temp.cleanup()

    def _cache_cover(self, aid='350234', ext='.png'):
        cache = os.path.join(self.root, android_bridge._COVER_DIR_NAME)
        os.makedirs(cache, exist_ok=True)
        path = os.path.join(cache, aid + ext)
        data = b'\x89PNG\r\n\x1a\n' + b'x' * 700
        with open(path, 'wb') as stream:
            stream.write(data)
        return path, data

    def test_download_cover_copies_cached_image_with_safe_visible_name(self):
        _source, data = self._cache_cover()

        android_bridge.handle({
            'action': 'downloadCover',
            'id': '350234',
            'title': '../A/B:*? "标题"\n第二行',
        })

        done = [event for event in android_bridge._emitter.events
                if event.get('kind') == 'coverDownloaded']
        self.assertEqual(len(done), 1)
        name = done[0]['name']
        self.assertIn('[JM350234]', name)
        self.assertIn('标题 第二行', name)
        self.assertTrue(name.endswith('封面.png'))
        self.assertNotIn('/', name)
        self.assertNotIn('\\', name)
        self.assertNotIn('..', name)
        self.assertEqual(done[0]['path'], name)
        target = os.path.join(self.root, name)
        self.assertTrue(os.path.isfile(target))
        with open(target, 'rb') as stream:
            self.assertEqual(stream.read(), data)

    def test_download_cover_rejects_invalid_id_and_unsafe_cache_source(self):
        android_bridge.handle({
            'action': 'downloadCover',
            'id': '../350234',
            'title': 'test',
        })
        error = android_bridge._emitter.events[-1]
        self.assertEqual(error['kind'], 'coverDownloadError')
        self.assertEqual(
            [name for name in os.listdir(self.root) if name.endswith('.png')],
            [],
        )

        android_bridge._emitter.events[:] = []
        with patch.object(
                android_bridge, '_fetch_cover', return_value='../outside.jpg'):
            android_bridge.handle({
                'action': 'downloadCover',
                'id': '350234',
                'title': 'test',
            })
        error = [
            event for event in android_bridge._emitter.events
            if event.get('kind') == 'coverDownloadError'
        ]
        self.assertEqual(len(error), 1)

    def test_download_cover_reports_missing_source(self):
        with patch.object(android_bridge, '_fetch_cover', return_value=''):
            android_bridge.handle({
                'action': 'downloadCover',
                'id': '1502328',
                'title': '无封面测试',
            })

        errors = [
            event for event in android_bridge._emitter.events
            if event.get('kind') == 'coverDownloadError'
        ]
        self.assertEqual(errors, [{
            'kind': 'coverDownloadError',
            'id': '1502328',
            'message': '封面下载失败，请稍后重试',
        }])

    def test_detail_cover_long_press_setting_defaults_on_and_persists(self):
        cfg = build_default_config(self.root)
        self.assertTrue(cfg['detail_cover_long_press'])
        android_bridge._service = SimpleNamespace(config=cfg)

        android_bridge.handle({
            'action': 'setConfig',
            'config': {'detail_cover_long_press': False},
        })
        self.assertFalse(cfg['detail_cover_long_press'])
        self.assertFalse(
            android_bridge._load_config()['detail_cover_long_press'])

        android_bridge.handle({
            'action': 'setConfig',
            'config': {'detail_cover_long_press': True},
        })
        self.assertTrue(cfg['detail_cover_long_press'])


if __name__ == '__main__':
    unittest.main()
