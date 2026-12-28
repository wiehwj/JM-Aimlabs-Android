# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch


ROOT = os.path.dirname(os.path.dirname(__file__))
BRIDGE_DIR = os.path.join(
    ROOT, 'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

import android_bridge
from core import jm_progress


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class _DownloadControl(object):
    def __init__(self):
        self.reasons = []

    def cancel(self, reason):
        self.reasons.append(reason)


class _FakeDownloaderBase(object):
    def __init__(self, option):
        self.option = option
        self.cancelled = False

    def before_album(self, album):
        pass

    def before_photo(self, photo):
        pass

    def before_image(self, image, img_save_path):
        pass

    def after_image(self, image, img_save_path):
        pass

    def after_photo(self, photo):
        pass

    def after_album(self, album):
        pass

    def raise_if_cancelled(self):
        if self.cancelled:
            raise RuntimeError('cancelled')


class DownloadPauseCancelTests(unittest.TestCase):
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
        android_bridge._download_dir = os.path.join(self.root, 'downloads')
        os.makedirs(android_bridge._download_dir)
        android_bridge._service = None
        android_bridge._emitter = _Emitter()
        android_bridge._state = {
            'running': False, 'cancel': False, 'paused': False,
            'control': None, 'thread': None,
            'persist_on_stop': False, 'task': None,
        }

    def tearDown(self):
        (android_bridge._app_files,
         android_bridge._download_dir,
         android_bridge._service,
         android_bridge._emitter,
         state) = self.backup
        android_bridge._state = state
        self.temp.cleanup()

    def test_pause_and_resume_emit_state_events(self):
        android_bridge._state['running'] = True

        android_bridge._do_pause()

        self.assertTrue(android_bridge._state['paused'])
        self.assertIn({'kind': 'downloadPaused'},
                      android_bridge._emitter.events)

        android_bridge._do_resume()

        self.assertFalse(android_bridge._state['paused'])
        self.assertIn({'kind': 'downloadResumed'},
                      android_bridge._emitter.events)

    def test_cancel_releases_pause_and_calls_download_control(self):
        control = _DownloadControl()
        android_bridge._state.update({
            'running': True,
            'paused': True,
            'persist_on_stop': True,
            'control': control,
        })

        android_bridge._do_cancel()

        self.assertTrue(android_bridge._state['cancel'])
        self.assertFalse(android_bridge._state['paused'])
        self.assertFalse(android_bridge._state['persist_on_stop'])
        self.assertEqual(len(control.reasons), 1)
        self.assertIn({'kind': 'downloadCancelling'},
                      android_bridge._emitter.events)

    def test_pause_gate_blocks_until_resume_or_cancel(self):
        android_bridge._state['running'] = True
        for release_field in ('paused', 'cancel'):
            android_bridge._state['paused'] = True
            android_bridge._state['cancel'] = False
            done = threading.Event()

            thread = threading.Thread(
                target=lambda: (
                    android_bridge._download_pause_gate(),
                    done.set(),
                ),
                daemon=True,
            )
            thread.start()
            time.sleep(0.12)
            self.assertFalse(done.is_set(),
                             'pause gate returned before release')

            if release_field == 'paused':
                android_bridge._state['paused'] = False
            else:
                android_bridge._state['cancel'] = True
                android_bridge._state['paused'] = False

            thread.join(1.0)
            self.assertTrue(done.is_set(),
                            'pause gate did not release after %s' %
                            release_field)

    def test_progress_downloader_snapshots_and_pauses_at_export_boundaries(self):
        album_dir = os.path.join(android_bridge._download_dir, 'album')
        photo_dir = os.path.join(album_dir, 'chapter')
        os.makedirs(photo_dir)
        old_image = os.path.join(photo_dir, 'old.jpg')
        with open(old_image, 'wb') as stream:
            stream.write(b'old')
        new_image = os.path.join(photo_dir, 'new.jpg')

        class _Album(list):
            def __init__(self):
                super().__init__([object()])
                self.id = '350234'
                self.name = 'Book'
                self.page_count = 1
                self.save_path = album_dir

        class _Photo(object):
            def __init__(self, album):
                self.from_album = album
                self.id = '350235'
                self.name = 'Chapter 1'
                self.index = 1
                self.save_path = photo_dir

            def __len__(self):
                return 1

        option = SimpleNamespace(
            dir_rule=SimpleNamespace(
                decide_image_save_dir=lambda _album, _photo: photo_dir))
        album = _Album()
        photo = _Photo(album)
        capture = {}
        gate_calls = []

        with patch.object(
                jm_progress, '_import_jm_downloader',
                return_value=_FakeDownloaderBase):
            downloader_cls = jm_progress.make_progress_downloader(
                lambda _payload: None,
                throttle=0,
                capture=capture,
                pause_gate=lambda: gate_calls.append('gate'),
            )

        downloader = downloader_cls(option)
        downloader.before_album(album)
        downloader.before_photo(photo)
        with open(new_image, 'wb') as stream:
            stream.write(b'new')
        downloader.before_photo(photo)
        downloader.before_image(object(), new_image)
        downloader.after_image(object(), new_image)
        downloader.after_photo(photo)
        downloader.after_album(album)

        self.assertIn(
            android_bridge._real_cache_path(photo_dir),
            capture['_cleanup_roots'])
        self.assertIn(
            android_bridge._real_cache_path(old_image),
            capture['_initial_paths'])
        self.assertNotIn(
            android_bridge._real_cache_path(new_image),
            capture['_initial_paths'])
        self.assertGreaterEqual(len(gate_calls), 8)

        downloader.cancelled = True
        with self.assertRaises(RuntimeError):
            downloader.after_album(album)

    def test_cleanup_deletes_only_new_current_item_files(self):
        downloads = android_bridge._download_dir
        album = os.path.join(downloads, '[JM350234] Book')
        chapter = os.path.join(album, 'chapter-1')
        os.makedirs(chapter)
        old_image = os.path.join(album, 'old.jpg')
        existing_pdf = os.path.join(downloads, '[JM350234] Book.pdf')
        online_image = os.path.join(
            downloads, '.online', '350234', '00001.jpg')
        cover_cache = os.path.join(downloads, '.covers', '350234.jpg')
        protected_dir = os.path.join(downloads, 'protected')
        for path in (old_image, existing_pdf, online_image, cover_cache):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, 'wb') as stream:
                stream.write(b'old')
        os.makedirs(protected_dir)
        protected_image = os.path.join(protected_dir, 'keep.jpg')
        with open(protected_image, 'wb') as stream:
            stream.write(b'keep')

        baseline = android_bridge._snapshot_download_root_entries()
        initial = {
            android_bridge._real_cache_path(album),
            android_bridge._real_cache_path(chapter),
            android_bridge._real_cache_path(old_image),
        }

        new_chapter = os.path.join(album, 'chapter-2')
        new_image = os.path.join(new_chapter, '00001.jpg')
        new_cover = os.path.join(album, 'cover.jpg')
        new_metadata = os.path.join(album, 'ComicInfo.xml')
        new_pdf = os.path.join(downloads, '[JM350234] Book-new.pdf')
        for path in (new_image, new_cover, new_metadata, new_pdf):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, 'wb') as stream:
                stream.write(b'new')

        downloader = SimpleNamespace(
            manifest_dict={
                'album': SimpleNamespace(
                    image_filepath_list=[
                        new_image, old_image, online_image, cover_cache],
                    export_filepath_dict={
                        'pdf': [new_pdf, existing_pdf],
                    },
                ),
            },
            metadata_filepath_dict={
                'photo': [new_metadata],
            },
        )
        capture = {
            '_baseline_download_paths': baseline,
            '_initial_paths': initial,
            '_cleanup_roots': [android_bridge._real_cache_path(album)],
            '_image_paths': [new_image, protected_image],
            '_downloader': downloader,
        }
        cover_probe = {
            'is_file': os.path.isfile(new_cover),
            'is_link': os.path.islink(new_cover),
            'in_initial': android_bridge._real_cache_path(new_cover) in initial,
            'in_baseline': android_bridge._real_cache_path(new_cover) in baseline,
            'relative': android_bridge._rel_to_download(new_cover),
            'protected': android_bridge._cache_path_protected(
                new_cover,
                {android_bridge._real_cache_path(protected_dir)}),
        }
        remove_errors = []
        real_remove = os.remove

        def remove_with_probe(path):
            try:
                return real_remove(path)
            except Exception as error:
                remove_errors.append(
                    (os.path.basename(path), type(error).__name__, str(error)))
                raise

        with patch.object(
                android_bridge, '_library_referenced_paths',
                return_value={
                    android_bridge._real_cache_path(protected_dir),
                }), patch.object(
                    android_bridge.os, 'remove', side_effect=remove_with_probe):
            removed = android_bridge._cleanup_cancelled_download_artifacts(
                capture)

        new_files = {
            'image': new_image,
            'cover': new_cover,
            'metadata': new_metadata,
            'pdf': new_pdf,
        }
        remaining = [
            name for name, path in new_files.items()
            if os.path.exists(path)
        ]
        self.assertEqual(
            removed, 4,
            'removed=%r remaining=%r cover=%r remove_errors=%r' % (
                removed, remaining, cover_probe, remove_errors))
        self.assertFalse(os.path.exists(new_image))
        self.assertFalse(os.path.exists(new_cover))
        self.assertFalse(os.path.exists(new_metadata))
        self.assertFalse(os.path.exists(new_pdf))
        self.assertFalse(os.path.exists(new_chapter))
        self.assertTrue(os.path.exists(old_image))
        self.assertTrue(os.path.exists(existing_pdf))
        self.assertTrue(os.path.exists(online_image))
        self.assertTrue(os.path.exists(cover_cache))
        self.assertTrue(os.path.exists(protected_image))


if __name__ == '__main__':
    unittest.main()
