# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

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
    def __init__(self, root):
        self.config = {'download_dir': root, 'image_suffix': '.jpg'}
        self.library = None

    def oracle_agent_status(self):
        return {}


class AndroidDownloadDirTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.old_root = os.path.join(self.temp.name, 'old-downloads')
        self.new_root = os.path.join(self.temp.name, 'new-downloads')
        self.app_files = os.path.join(self.temp.name, 'app-files')
        os.makedirs(self.old_root, exist_ok=True)
        os.makedirs(self.app_files, exist_ok=True)
        self.image_dir = os.path.join(self.old_root, '[JM100] Album')
        self.image = os.path.join(self.image_dir, '00001.jpg')
        os.makedirs(self.image_dir, exist_ok=True)
        with open(self.image, 'wb') as handle:
            handle.write(b'image')
        self.store = os.path.join(self.app_files, 'library.json')
        with open(self.store, 'w', encoding='utf-8') as handle:
            json.dump({
                'version': 1,
                'albums': {
                    '100': {
                        'id': '100',
                        'title': 'Album',
                        'paths': [self.image],
                        'export_files': [self.image],
                        'image_dirs': [self.image_dir],
                        'cover': self.image,
                        'added_at': 1,
                        'size': 5,
                    }
                },
            }, handle)
        self.service = _Service(self.old_root)
        self.service.library = JmLibrary(self.old_root, self.store)
        self.emitter = _Emitter()
        self.backup = (
            android_bridge._service, android_bridge._emitter,
            android_bridge._download_dir, android_bridge._app_files,
            android_bridge._config_path, android_bridge._relocation_active,
        )
        android_bridge._service = self.service
        android_bridge._emitter = self.emitter
        android_bridge._download_dir = self.old_root
        android_bridge._app_files = self.app_files
        android_bridge._config_path = os.path.join(
            self.app_files, 'jmcomic_gui.json')

    def tearDown(self):
        (android_bridge._service, android_bridge._emitter,
         android_bridge._download_dir, android_bridge._app_files,
         android_bridge._config_path,
         android_bridge._relocation_active) = self.backup
        self.temp.cleanup()

    def test_relocate_moves_files_and_rewrites_library_and_config(self):
        android_bridge.relocate_download_dir(self.new_root, migrate=True)

        new_image_dir = os.path.join(self.new_root, '[JM100] Album')
        new_image = os.path.join(new_image_dir, '00001.jpg')
        self.assertTrue(os.path.isfile(new_image))
        # 配置落盘前源文件必须保留；Kotlin 确认新目录持久化后再调用 finalize。
        self.assertTrue(os.path.isfile(self.image))
        self.assertTrue(os.path.exists(
            os.path.join(self.app_files, 'download_dir_relocation.json')))
        self.assertEqual(
            os.path.realpath(android_bridge._download_dir),
            os.path.realpath(self.new_root),
        )
        entry = self.service.library.get('100')
        self.assertEqual(
            [os.path.normcase(os.path.realpath(path))
             for path in entry['paths']],
            [os.path.normcase(os.path.realpath(new_image))],
        )
        self.assertEqual(
            [os.path.normcase(os.path.realpath(path))
             for path in entry['image_dirs']],
            [os.path.normcase(os.path.realpath(new_image_dir))],
        )
        with open(android_bridge._config_path, 'r', encoding='utf-8') as handle:
            saved = json.load(handle)
        self.assertEqual(
            os.path.normcase(os.path.realpath(saved['download_dir'])),
            os.path.normcase(os.path.realpath(self.new_root)),
        )
        self.assertTrue(any(
            event.get('kind') == 'downloadDirChanged'
            and event.get('migrated') is True
            for event in self.emitter.events
        ))
        self.assertTrue(
            android_bridge.finalize_download_dir_relocation())
        self.assertFalse(os.path.exists(self.image))
        self.assertFalse(os.path.exists(
            os.path.join(self.app_files, 'download_dir_relocation.json')))

    def test_library_rewrite_resolves_path_aliases(self):
        alias_root = self.old_root + '-alias'
        alias_dir = os.path.join(alias_root, '[JM100] Album')
        alias_image = os.path.join(alias_dir, '00001.jpg')
        store = os.path.join(self.app_files, 'alias-library.json')
        with open(store, 'w', encoding='utf-8') as handle:
            json.dump({
                'version': 1,
                'albums': {
                    '100': {
                        'id': '100',
                        'paths': [alias_image],
                        'export_files': [alias_image],
                        'image_dirs': [alias_dir],
                        'cover': alias_image,
                    },
                },
            }, handle)
        alias_key = os.path.normcase(os.path.abspath(alias_root))

        def fake_realpath(value):
            absolute = os.path.abspath(value)
            key = os.path.normcase(absolute)
            if key == alias_key or key.startswith(alias_key + os.sep):
                relative = os.path.relpath(absolute, alias_root)
                return os.path.join(self.old_root, relative)
            return absolute

        library = JmLibrary(self.old_root, store)
        with mock.patch('core.jm_library.os.path.realpath',
                        side_effect=fake_realpath):
            library.set_download_root(
                self.new_root, rewrite_from=self.old_root)

        with open(store, 'r', encoding='utf-8') as handle:
            entry = json.load(handle)['albums']['100']
        expected_dir = os.path.join(self.new_root, '[JM100] Album')
        expected_image = os.path.join(expected_dir, '00001.jpg')
        self.assertEqual(entry['paths'], [expected_image])
        self.assertEqual(entry['image_dirs'], [expected_dir])
        self.assertEqual(entry['cover'], expected_image)

    def test_relocate_rejects_different_existing_file_without_touching_source(self):
        target_dir = os.path.join(self.new_root, '[JM100] Album')
        target_file = os.path.join(target_dir, '00001.jpg')
        os.makedirs(target_dir, exist_ok=True)
        with open(target_file, 'wb') as handle:
            handle.write(b'DIFFERENT')

        with self.assertRaises(RuntimeError):
            android_bridge.relocate_download_dir(self.new_root, migrate=True)

        self.assertTrue(os.path.isfile(self.image))
        self.assertEqual(
            android_bridge._download_dir, self.old_root)
        with open(target_file, 'rb') as handle:
            self.assertEqual(handle.read(), b'DIFFERENT')

    def test_relocate_is_rejected_while_another_relocation_lock_is_held(self):
        self.assertTrue(android_bridge._relocation_lock.acquire(False))
        try:
            with self.assertRaises(RuntimeError):
                android_bridge.relocate_download_dir(
                    self.new_root, migrate=True)
        finally:
            android_bridge._relocation_lock.release()

    def test_failed_copy_never_publishes_partial_target_or_removes_source(self):
        def fail_copy(source, destination):
            with open(destination, 'wb') as handle:
                handle.write(b'PARTIAL')
            raise OSError('simulated copy failure')

        with mock.patch.object(android_bridge.shutil, 'copy2', fail_copy):
            with self.assertRaises(OSError):
                android_bridge.relocate_download_dir(
                    self.new_root, migrate=True)

        target_file = os.path.join(
            self.new_root, '[JM100] Album', '00001.jpg')
        self.assertTrue(os.path.isfile(self.image))
        self.assertFalse(os.path.exists(target_file))
        self.assertEqual(android_bridge._download_dir, self.old_root)

    def test_config_save_failure_preserves_previous_file(self):
        with open(android_bridge._config_path, 'w', encoding='utf-8') as handle:
            handle.write('{"download_dir":"previous"}')
        with mock.patch.object(
                android_bridge.os, 'replace',
                side_effect=OSError('simulated replace failure')):
            saved = android_bridge._save_config({'download_dir': 'new'})
        self.assertFalse(saved)
        with open(android_bridge._config_path, 'r', encoding='utf-8') as handle:
            self.assertEqual(handle.read(), '{"download_dir":"previous"}')

    def test_requests_are_blocked_while_relocation_is_active(self):
        android_bridge._relocation_active = True
        try:
            android_bridge.handle({'action': 'library'})
        finally:
            android_bridge._relocation_active = False
        event = self.emitter.events[-1]
        self.assertEqual(event['kind'], 'error')
        self.assertIn('正在迁移下载目录', event['message'])

    def test_finalize_treats_absent_old_directory_as_completed_cleanup(self):
        os.makedirs(self.new_root, exist_ok=True)
        marker = os.path.join(
            self.app_files, 'download_dir_relocation.json')
        with open(marker, 'w', encoding='utf-8') as handle:
            json.dump({'old': self.old_root, 'new': self.new_root}, handle)
        # 模拟“旧目录文件已清理完，但删除标记前进程退出”。
        for directory, _subdirs, files in os.walk(
                self.old_root, topdown=False):
            for name in files:
                os.remove(os.path.join(directory, name))
            os.rmdir(directory)
        android_bridge._download_dir = self.new_root

        self.assertTrue(
            android_bridge.finalize_download_dir_relocation())
        self.assertFalse(os.path.exists(marker))

    def test_set_config_reports_error_and_rolls_back_when_save_fails(self):
        before = dict(self.service.config)
        with mock.patch.object(
                android_bridge, '_save_config', return_value=False):
            android_bridge.handle({
                'action': 'setConfig',
                'config': {'retry_times': 7},
            })
        self.assertEqual(self.service.config, before)
        self.assertTrue(any(
            event.get('kind') == 'error'
            and '设置保存失败' in (event.get('message') or '')
            for event in self.emitter.events
        ))
        self.assertFalse(any(
            event.get('kind') == 'config'
            for event in self.emitter.events
        ))


if __name__ == '__main__':
    unittest.main()
