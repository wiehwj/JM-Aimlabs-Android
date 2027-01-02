# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import unittest
from types import SimpleNamespace

from core.jm_library import JmLibrary
from core.jm_service import build_default_config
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


class _Service(object):
    def __init__(self, root, library, userdata):
        self.library = library
        self.userdata = userdata
        self.config = build_default_config(root)

    @staticmethod
    def oracle_agent_status():
        return {
            'keyStored': False,
            'configured': False,
            'secureStorage': False,
            'storageBackend': 'test',
        }


class AndroidStorageLibraryToolsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = os.path.join(self.temp.name, 'JMComic')
        os.makedirs(self.root)
        self.library = JmLibrary(
            self.root, os.path.join(self.temp.name, 'library.json'))
        self.userdata = JmUserData(
            os.path.join(self.temp.name, 'userdata.json'))
        self.service = _Service(self.root, self.library, self.userdata)
        self.emitter = _Emitter()
        self.backup = (
            android_bridge._service,
            android_bridge._emitter,
            android_bridge._download_dir,
            android_bridge._app_files,
            android_bridge._config_path,
            android_bridge._emit_covers,
        )
        android_bridge._service = self.service
        android_bridge._emitter = self.emitter
        android_bridge._download_dir = self.root
        android_bridge._app_files = self.temp.name
        android_bridge._config_path = os.path.join(
            self.temp.name, 'config.json')
        android_bridge._emit_covers = lambda _items: None

    def tearDown(self):
        (android_bridge._service,
         android_bridge._emitter,
         android_bridge._download_dir,
         android_bridge._app_files,
         android_bridge._config_path,
         android_bridge._emit_covers) = self.backup
        self.temp.cleanup()

    def _touch(self, rel, data=b'x'):
        path = os.path.join(self.root, *rel.split('/'))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as handle:
            handle.write(data)
        return path

    def _last_event(self, kind):
        for event in reversed(self.emitter.events):
            if event.get('kind') == kind:
                return event
        self.fail('missing event: {}'.format(kind))

    def test_library_items_include_search_and_reading_metadata(self):
        image = self._touch('[JM101]星海/00001.jpg', b'cover')
        self.library.import_legacy()
        self.userdata.add_favorite(
            '101', title='星海', authors=['作者甲'],
            tags=['校园', '恋爱'])
        self.userdata.set_progress(
            'local:101', index=5, total=10, title='星海')

        android_bridge.handle({'action': 'library'})
        item = self._last_event('library')['items'][0]

        self.assertEqual(item['authors'], ['作者甲'])
        self.assertEqual(set(item['tags']), {'校园', '恋爱'})
        self.assertEqual(item['formatKey'], 'folder')
        self.assertEqual(item['readStatus'], 'reading')
        self.assertTrue(item['favorite'])
        self.assertGreaterEqual(item['size'], os.path.getsize(image))
        self.assertAlmostEqual(item['progress']['ratio'], 0.6)
        self.assertGreater(item['progress']['updatedAt'], 0)

    def test_new_download_records_tags_from_album_metadata(self):
        image_dir = os.path.join(self.root, '[JM109]标签测试')
        os.makedirs(image_dir)
        with open(os.path.join(image_dir, '00001.jpg'), 'wb') as handle:
            handle.write(b'cover')
        album = SimpleNamespace(
            name='标签测试',
            authors=['作者丙'],
            tags=[
                '纯爱',
                SimpleNamespace(name='校园'),
                {'title': '剧情'},
            ],
            page_count=12,
            save_path=image_dir,
        )

        entry = self.library.record_download(
            '109', export_mode='folder', album=album,
            photo_dirs=[image_dir])

        self.assertEqual(entry['authors'], ['作者丙'])
        self.assertEqual(entry['tags'], ['纯爱', '校园', '剧情'])

    def test_storage_report_previews_duplicate_and_orphan_cache_only(self):
        protected = self._touch(
            '[JM100]保留.pdf', b'same-content')
        duplicate = self._touch('重复副本.pdf', b'same-content')
        referenced_cache = self._touch(
            '.online/220/00001.webp', b'online-page')
        orphan_cache = self._touch(
            '.zipcache/orphan/00001.bin', b'orphan-cache')
        self.library.import_legacy()

        android_bridge.handle({'action': 'storageReport'})
        report = self._last_event('storageReport')
        candidates = report['candidates']
        candidate_text = '\n'.join(
            item['title'] + ' ' + item['detail'] for item in candidates)

        self.assertTrue(os.path.exists(protected))
        self.assertTrue(os.path.exists(duplicate))
        self.assertTrue(os.path.exists(referenced_cache))
        self.assertTrue(os.path.exists(orphan_cache))
        self.assertIn('重复副本.pdf', candidate_text)
        self.assertIn('保留.pdf', candidate_text)
        self.assertIn('.zipcache/orphan', candidate_text)
        self.assertNotIn('标题 保留.pdf', candidate_text)
        self.assertNotIn('.online/220', candidate_text)
        self.assertGreater(report['downloadBytes'], 0)
        self.assertGreater(report['cacheBytes'], 0)
        self.assertEqual(
            {item['kind'] for item in candidates},
            {'duplicate', 'cache'})

    def test_storage_cleanup_rechecks_candidates_and_removes_selected_only(self):
        protected = self._touch(
            '[JM100]保留.pdf', b'same-content')
        duplicate = self._touch('重复副本.pdf', b'same-content')
        orphan_cache = self._touch(
            '.zipcache/orphan/00001.bin', b'orphan-cache')
        unrelated = self._touch('用户文件.pdf', b'keep-me')
        self.library.import_legacy()
        android_bridge.handle({'action': 'storageReport'})
        report = self._last_event('storageReport')
        ids = [item['id'] for item in report['candidates']]

        android_bridge.handle({
            'action': 'storageCleanup',
            'ids': ids,
        })
        event = self._last_event('storageCleaned')

        self.assertFalse(os.path.exists(duplicate))
        self.assertFalse(os.path.exists(orphan_cache))
        self.assertTrue(os.path.exists(protected))
        self.assertTrue(os.path.exists(unrelated))
        self.assertGreater(event['freed'], 0)
        self.assertFalse(event['failures'])
        self.assertEqual(len(event['deleted']), 2)

    def test_storage_cleanup_rejects_changed_or_unknown_ids(self):
        duplicate = self._touch(
            '[JM100]保留.pdf', b'same-content')
        extra = self._touch('副本.pdf', b'same-content')
        self.library.import_legacy()
        android_bridge.handle({'action': 'storageReport'})
        report = self._last_event('storageReport')
        duplicate_id = next(
            item['id'] for item in report['candidates']
            if item['kind'] == 'duplicate')
        os.remove(extra)

        android_bridge.handle({
            'action': 'storageCleanup',
            'ids': [duplicate_id, '../../outside'],
        })
        event = self._last_event('storageCleaned')

        self.assertTrue(os.path.exists(duplicate))
        self.assertEqual(event['deleted'], [])
        self.assertEqual(event['freed'], 0)
        self.assertEqual(len(event['failures']), 2)

    def test_storage_cleanup_refuses_to_run_during_active_download(self):
        self._touch('a.pdf', b'same')
        self._touch('b.pdf', b'same')
        android_bridge.handle({'action': 'storageReport'})
        report = self._last_event('storageReport')
        old_running = android_bridge._state.get('running')
        android_bridge._state['running'] = True
        try:
            android_bridge.handle({
                'action': 'storageCleanup',
                'ids': [report['candidates'][0]['id']],
            })
        finally:
            android_bridge._state['running'] = old_running

        error = self._last_event('storageError')
        self.assertIn('下载任务仍在进行', error['message'])
        self.assertTrue(os.path.exists(os.path.join(self.root, 'a.pdf')))
        self.assertTrue(os.path.exists(os.path.join(self.root, 'b.pdf')))

    def test_reader_config_is_validated_before_persisting(self):
        android_bridge.handle({
            'action': 'setConfig',
            'config': {
                'reader_layout': 'dual',
                'reader_rtl': True,
                'reader_brightness': 0.42,
                'reader_orientation': 'landscape',
                'reader_volume_keys': False,
            },
        })

        self.assertEqual(self.service.config['reader_layout'], 'dual')
        self.assertTrue(self.service.config['reader_rtl'])
        self.assertAlmostEqual(
            self.service.config['reader_brightness'], 0.42)
        self.assertEqual(
            self.service.config['reader_orientation'], 'landscape')
        self.assertFalse(self.service.config['reader_volume_keys'])
        self.assertEqual(
            self._last_event('config')['config']['reader_layout'], 'dual')

        android_bridge.handle({
            'action': 'setConfig',
            'config': {
                'reader_layout': 'bad',
                'reader_brightness': 9,
                'reader_orientation': 'sideways',
            },
        })
        self.assertEqual(self.service.config['reader_layout'], 'single')
        self.assertEqual(self.service.config['reader_brightness'], 1.0)
        self.assertEqual(self.service.config['reader_orientation'], 'auto')


if __name__ == '__main__':
    unittest.main()
