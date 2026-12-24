# -*- coding: utf-8 -*-
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

from core.jm_library import JmLibrary

BRIDGE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(__file__)),
    'android', 'app', 'src', 'main', 'python')
if BRIDGE_DIR not in sys.path:
    sys.path.insert(0, BRIDGE_DIR)

from android_bridge import _library_item


class LibraryMigrationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = os.path.join(self.temp.name, 'JMComic')
        self.store = os.path.join(self.temp.name, 'jmcomic_library.json')
        os.makedirs(self.root)
        self.lib = JmLibrary(self.root, self.store)

    def tearDown(self):
        self.temp.cleanup()

    def _touch(self, rel, data=b'x'):
        path = os.path.join(self.root, *rel.split('/'))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(data)
        return path

    def test_recursive_pdf_and_online_cache_merge_by_album_id(self):
        pdf = self._touch(
            'JMComic_old/[JM1210824]迁移测试.pdf', b'%PDF-1.4')
        online = self._touch(
            'JMComic_old/.online/1210824/1210824/00001.jpg', b'jpg1')
        self._touch(
            'JMComic_old/.online/1210824/1210824/00002.jpg', b'jpg2')
        self._touch('JMComic_old/.covers/1210824.jpg', b'cover')

        stats = self.lib.import_legacy()
        entries = self.lib.entries()

        self.assertEqual(stats['imported'], 1)
        self.assertEqual(stats['online'], 1)
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry['id'], '1210824')
        self.assertEqual(entry['title'], '迁移测试')
        self.assertEqual(entry['export_files'], [pdf])
        self.assertEqual(len(entry['image_dirs']), 1)
        self.assertTrue(entry['online_cache'])
        # PDF 的整本页数不能拿局部在线缓存数覆盖。
        self.assertEqual(entry['page_count'], 0)
        images = self.lib.image_files('1210824')
        self.assertIn(online, images)
        self.assertEqual(len(images), 2)

    def test_online_cache_only_becomes_a_readable_shelf_entry(self):
        self._touch('.online/990001/990001/00001.webp', b'webp1')
        self._touch('.online/990001/990001/00002.webp', b'webp2')

        stats = self.lib.import_legacy()
        entry = self.lib.get('990001')

        self.assertEqual(stats['imported'], 1)
        self.assertEqual(stats['online'], 1)
        self.assertIsNotNone(entry)
        self.assertTrue(entry['online_cache'])
        self.assertEqual(entry['title'], '在线缓存 JM990001')
        self.assertEqual(entry['page_count'], 2)
        self.assertEqual(len(self.lib.image_files('990001')), 2)
        item = _library_item(entry)
        self.assertEqual(item['idText'], '在线缓存')
        self.assertEqual(item['format'], '图片缓存')

    def test_nested_jm_folder_and_legacy_image_folder_are_imported(self):
        self._touch(
            'JMComic_old/[JM770001]图片本/001/00001.jpg', b'img1')
        self._touch(
            'JMComic_old/[JM770001]图片本/001/00002.jpg', b'img2')
        self._touch(
            '旧版无车号本/章节/00001.jpg', b'legacy')

        stats = self.lib.import_legacy()
        ids = {entry['id'] for entry in self.lib.entries()}

        self.assertEqual(stats['imported'], 2)
        self.assertIn('770001', ids)
        self.assertIn('legacy:旧版无车号本', ids)
        self.assertEqual(len(self.lib.image_files('770001')), 2)
        self.assertEqual(len(self.lib.image_files('legacy:旧版无车号本')), 1)

    def test_import_is_idempotent(self):
        self._touch('[JM880001]幂等测试.pdf', b'%PDF')
        self._touch('.online/880001/880001/00001.jpg', b'jpg')

        first = self.lib.import_legacy()
        second = self.lib.import_legacy()
        entries = self.lib.entries()

        self.assertEqual(first['imported'], 1)
        self.assertEqual(second['imported'], 0)
        self.assertEqual(second['updated'], 0)
        self.assertEqual(len(entries), 1)
        self.assertEqual(len(entries[0]['export_files']), 1)
        self.assertEqual(len(entries[0]['image_dirs']), 1)

    def test_untagged_folder_with_same_title_merges_into_pdf(self):
        self._touch('[JM1482910]同名旧本.pdf', b'%PDF')
        folder = self._touch('同名旧本/章节/00001.jpg', b'jpg')

        stats = self.lib.import_legacy()
        entries = self.lib.entries()

        self.assertEqual(stats['imported'], 1)
        self.assertEqual(stats['updated'], 1)
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]['id'], '1482910')
        self.assertIn(
            os.path.dirname(os.path.dirname(folder)),
            entries[0]['image_dirs'])

    def test_existing_duplicate_legacy_entry_is_removed_on_rescan(self):
        pdf = self._touch('[JM1482910]同名旧本.pdf', b'%PDF')
        folder = self._touch('同名旧本/章节/00001.jpg', b'jpg')
        folder_root = os.path.dirname(os.path.dirname(folder))
        self.lib._write({
            'version': 1,
            'albums': {
                '1482910': {
                    'id': '1482910', 'title': '同名旧本',
                    'paths': [pdf], 'export_files': [pdf],
                    'image_dirs': [], 'size': 4, 'added_at': 1,
                    'updated_at': 1, 'export_mode': 'pdf',
                },
                'legacy:同名旧本': {
                    'id': 'legacy:同名旧本', 'title': '同名旧本',
                    'paths': [folder_root], 'export_files': [],
                    'image_dirs': [folder_root], 'size': 4,
                    'added_at': 1, 'updated_at': 1,
                    'export_mode': 'folder', 'legacy': True,
                },
            },
        })

        self.lib.import_legacy()
        entries = self.lib.entries()

        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]['id'], '1482910')
        self.assertIn(folder_root, entries[0]['image_dirs'])

    def test_delete_failure_keeps_shelf_entry_for_retry(self):
        self._touch('[JM930001]删除失败/第1章/00001.jpg', b'jpg')
        self.lib.import_legacy()

        with patch('core.jm_library.shutil.rmtree',
                   side_effect=PermissionError('busy')):
            ok, message = self.lib.delete('930001')

        self.assertFalse(ok)
        self.assertIn('书架条目已保留', message)
        self.assertIsNotNone(self.lib.get('930001'))

    def test_batch_delete_failure_keeps_only_failed_entry(self):
        self._touch('[JM930002]保留/第1章/00001.jpg', b'jpg')
        self._touch('[JM930003]可删/第1章/00001.jpg', b'jpg')
        self.lib.import_legacy()

        real_rmtree = __import__('shutil').rmtree
        targets = self.lib.get('930002')['paths']

        def fake_rmtree(path, *args, **kwargs):
            if any(str(path) == str(p) for p in targets):
                raise PermissionError('busy')
            return real_rmtree(path, *args, **kwargs)

        with patch('core.jm_library.shutil.rmtree', side_effect=fake_rmtree):
            deleted, failures, _message = self.lib.delete_many(
                ['930002', '930003'])

        self.assertEqual(deleted, ['930003'])
        self.assertEqual(len(failures), 1)
        self.assertIsNotNone(self.lib.get('930002'))
        self.assertIsNone(self.lib.get('930003'))


if __name__ == '__main__':
    unittest.main()
