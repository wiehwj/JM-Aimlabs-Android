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


class _Emitter(object):
    def __init__(self):
        self.events = []

    def emit(self, raw):
        self.events.append(json.loads(raw))


class AndroidLibraryOpenTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = self.temp.name
        self.backup = (
            android_bridge._download_dir,
            android_bridge._emitter,
        )
        android_bridge._download_dir = self.root
        android_bridge._emitter = _Emitter()

    def tearDown(self):
        (android_bridge._download_dir,
         android_bridge._emitter) = self.backup
        self.temp.cleanup()

    def test_pdf_open_forwards_request_sequence_to_native_renderer(self):
        pdf = os.path.join(self.root, '[JM350234] test.pdf')
        with open(pdf, 'wb') as stream:
            stream.write(b'%PDF-1.4\n')
        entry = {
            'id': '350234',
            'title': 'PDF test',
            'page_count': 3,
        }
        library = SimpleNamespace(
            get=lambda aid: entry if str(aid) == '350234' else None,
            image_files=lambda _aid: [],
            primary_file=lambda _aid: pdf,
        )
        service = SimpleNamespace(
            config={'long_scroll': True, 'split_long': True},
            userdata=None,
        )

        with patch.object(android_bridge, '_require_library',
                          return_value=library), \
                patch.object(android_bridge, '_require_service',
                             return_value=service), \
                patch.object(android_bridge, '_remember_library_history'):
            android_bridge._do_library_view({
                'id': '350234',
                'seq': 7,
            })

        self.assertEqual(android_bridge._emitter.events[-1], {
            'kind': 'renderPdf',
            'path': '[JM350234] test.pdf',
            'title': 'PDF test',
            'id': '350234',
            'display': 'scroll',
            'progress': None,
            'seq': 7,
        })


if __name__ == '__main__':
    unittest.main()
