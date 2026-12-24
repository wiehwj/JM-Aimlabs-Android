# -*- coding: utf-8 -*-
import contextlib
import json
import os
import sys
import tempfile
import types
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from core.jm_library import JmLibrary
from core.jm_service import JmService


ROOT = os.path.dirname(os.path.dirname(__file__))
BRIDGE_DIR = os.path.join(
    ROOT, 'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class _DownloadService(object):
    def __init__(self):
        self.albums = []
        self.photos = []

    def prepare_download(self):
        return lambda _aid: None, object(), None, '图片文件夹', {
            'download_dir': _DownloadService.download_dir,
            'export_mode': 'folder',
            'delete_images_after_export': False,
        }

    @staticmethod
    def task_context(control):
        return contextlib.nullcontext()

    @staticmethod
    def is_cancel_exception(_exc):
        return False

    @staticmethod
    def _emit_img_progress(_payload):
        pass

    def download_one(self, album_id, *_args, **_kwargs):
        self.albums.append(str(album_id))

    def download_photo_one(self, album_id, photo_id, *_args, **kwargs):
        self.photos.append((
            str(album_id), str(photo_id), kwargs.get('album_title')))


class AndroidRoadmapFeatureTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = self.temp.name
        self.backup = (
            android_bridge._app_files,
            android_bridge._download_dir,
            android_bridge._service,
            android_bridge._emitter,
            dict(android_bridge._state),
        )
        android_bridge._app_files = self.root
        android_bridge._download_dir = self.root
        android_bridge._emitter = _Emitter()
        android_bridge._service = None
        android_bridge._state = {
            'running': False, 'cancel': False, 'control': None,
            'thread': None, 'persist_on_stop': False, 'task': None,
        }

    def tearDown(self):
        (android_bridge._app_files,
         android_bridge._download_dir,
         android_bridge._service,
         android_bridge._emitter,
         state) = self.backup
        android_bridge._state = state
        self.temp.cleanup()

    def test_detail_exposes_sanitized_related_recommendations(self):
        album = SimpleNamespace(
            album_id='350234', title='当前本子', name='当前本子',
            authors=['作者'], tags=['标签'], episodes=[
                SimpleNamespace(photo_id='350235', title='第 1 话')],
            related_list=[
                {'id': '../350999', 'name': '推荐甲', 'author': '作者甲'},
                {'id': '350234', 'name': '自己'},
                {'id': '351000', 'title': '推荐乙',
                 'authors': ['作者乙', '作者丙']},
            ],
        )
        service = JmService.__new__(JmService)
        service.build_client = lambda: SimpleNamespace(
            get_album_detail=lambda _aid: album)

        data = service.album_detail('350234')

        self.assertEqual(data['chapters'], [
            {'id': '350235', 'title': '第 1 话'}])
        self.assertEqual(data['related'], [
            {'id': '350999', 'title': '推荐甲', 'authors': ['作者甲']},
            {'id': '351000', 'title': '推荐乙',
             'authors': ['作者乙', '作者丙']},
        ])

    def test_photo_download_records_and_merges_library_entry(self):
        downloads = os.path.join(self.root, 'downloads')
        image_dir = os.path.join(downloads, '[JM350234] 本子', '第1话')
        os.makedirs(image_dir)
        image = os.path.join(image_dir, '00001.jpg')
        with open(image, 'wb') as stream:
            stream.write(b'image')
        library = JmLibrary(
            downloads, os.path.join(self.root, 'library.json'))
        old_dir = os.path.join(downloads, '[JM350234] 本子', '第0话')
        os.makedirs(old_dir)
        with open(os.path.join(old_dir, '00001.jpg'), 'wb') as stream:
            stream.write(b'old')
        library.record_download(
            '350234', export_mode='folder', photo_dirs=[old_dir],
            title='整本标题')
        service = JmService.__new__(JmService)
        service.library = library
        service._log = lambda *_args: None
        emitted = []
        service._emit = lambda kind, payload: emitted.append((kind, payload))
        calls = []
        result = SimpleNamespace(manifest=SimpleNamespace(
            image_filepath_list=[image], export_filepath_dict={}))

        def fake_download(photo_id, option=None, downloader=None, extra=None):
            calls.append((photo_id, option, downloader, extra))
            return result

        fake_module = types.SimpleNamespace(download_photo=fake_download)
        cfg = {
            'download_dir': downloads,
            'export_mode': 'folder',
            'delete_images_after_export': False,
        }
        with patch.dict(sys.modules, {'jmcomic': fake_module}):
            service.download_photo_one(
                '350234', '350235', object(), None, '图片文件夹', cfg,
                album_title='整本标题', photo_title='第 1 话')

        self.assertEqual(calls[0][0], '350235')
        self.assertEqual(emitted[-1][0], 'photo_done')
        entry = library.get('350234')
        self.assertEqual(entry['title'], '整本标题')
        self.assertIn(image_dir, entry['paths'])
        self.assertIn(old_dir, entry['paths'])

    def test_persisted_task_keeps_completed_items_and_rejects_bad_ids(self):
        task = {
            'items': [
                {'kind': 'album', 'id': '350234',
                 'status': 'completed'},
                {'kind': 'photo', 'id': '350234', 'photoId': '350235',
                 'title': '第 1 话', 'status': 'pending'},
                {'kind': 'album', 'id': '../350999',
                 'status': 'pending'},
            ],
        }
        self.assertTrue(android_bridge._write_download_task(task))

        loaded = android_bridge._load_download_task()

        self.assertEqual(len(loaded['items']), 2)
        self.assertEqual(loaded['items'][0]['status'], 'completed')
        self.assertEqual(loaded['items'][1]['photoId'], '350235')

    def test_worker_skips_completed_album_and_runs_photo(self):
        service = _DownloadService()
        _DownloadService.download_dir = self.root
        android_bridge._service = service
        android_bridge._state['running'] = True
        android_bridge._state['control'] = object()
        task = {
            'version': 1,
            'createdAt': 1,
            'items': [
                {'kind': 'album', 'id': '10001',
                 'status': 'completed'},
                {'kind': 'album', 'id': '10002',
                 'status': 'pending'},
                {'kind': 'photo', 'id': '10002', 'photoId': '20002',
                 'title': '第 2 话', 'albumTitle': '整本',
                 'status': 'pending'},
            ],
        }

        android_bridge._download_task_worker(task)

        self.assertEqual(service.albums, ['10002'])
        self.assertEqual(service.photos, [
            ('10002', '20002', '整本')])
        done = [e for e in android_bridge._emitter.events
                if e.get('kind') == 'downloadDone'][-1]
        self.assertEqual((done['ok'], done['fail'], done['cancelled']),
                         (2, 0, False))
        self.assertFalse(os.path.exists(
            os.path.join(self.root, android_bridge._DOWNLOAD_TASK_FILE)))

    def test_restore_emits_resumed_task_without_replaying_completed_item(self):
        android_bridge._write_download_task({
            'items': [
                {'kind': 'album', 'id': '10001',
                 'status': 'completed'},
                {'kind': 'album', 'id': '10002',
                 'status': 'pending'},
            ],
        })
        android_bridge._service = SimpleNamespace(
            make_download_control=lambda: object())

        class _FakeThread(object):
            def __init__(self, **_kwargs):
                self.started = False

            def start(self):
                self.started = True

        with patch('android_bridge.threading.Thread', _FakeThread):
            android_bridge._restore_download_task()

        started = android_bridge._emitter.events[0]
        self.assertEqual(started, {
            'kind': 'downloadStarted',
            'total': 2,
            'remaining': 1,
            'resumed': True,
        })
        self.assertTrue(android_bridge._state['running'])
        self.assertTrue(android_bridge._state['thread'].started)

    def test_shutdown_stop_keeps_task_for_next_start(self):
        service = _DownloadService()
        _DownloadService.download_dir = self.root
        android_bridge._service = service
        android_bridge._state['running'] = True
        android_bridge._state['cancel'] = True
        android_bridge._state['persist_on_stop'] = True
        android_bridge._state['control'] = object()
        task = {
            'version': 1,
            'createdAt': 1,
            'items': [{
                'kind': 'album', 'id': '10001', 'status': 'pending',
            }],
        }
        android_bridge._write_download_task(task)

        android_bridge._download_task_worker(task)

        self.assertTrue(os.path.isfile(os.path.join(
            self.root, android_bridge._DOWNLOAD_TASK_FILE)))
        self.assertEqual(
            android_bridge._load_download_task()['items'][0]['status'],
            'pending',
        )
        self.assertEqual(service.albums, [])

    def test_download_photo_rejects_non_numeric_chapter_id(self):
        android_bridge._service = SimpleNamespace(
            extract_id=lambda value: '350234')
        android_bridge._do_download_photo({
            'id': '350234', 'photoId': '../bad',
        })
        self.assertEqual(android_bridge._emitter.events[-1], {
            'kind': 'error', 'message': '该章节缺少可下载的 ID'})


if __name__ == '__main__':
    unittest.main()
