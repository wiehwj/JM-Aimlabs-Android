# -*- coding: utf-8 -*-
import threading
import unittest
from types import SimpleNamespace

from core.jm_service import JmService


class _Auth(object):
    def status(self):
        return {'loggedIn': True, 'userId': '42', 'username': 'alice'}


class _DetailClient(object):
    def __init__(self, album, like_response=None):
        self.album = album
        self.like_response = like_response or SimpleNamespace(
            res_data={'status': 'ok'})
        self.detail_calls = []
        self.like_calls = []

    def get_album_detail(self, album_id):
        self.detail_calls.append(album_id)
        return self.album

    def like_album(self, album_id):
        self.like_calls.append(album_id)
        return self.like_response


def _album(liked):
    return SimpleNamespace(
        album_id='350234', title='Liked test', authors=['Author'],
        tags=['Tag'], likes='12', liked=liked, views='34',
        comment_count=5, page_count=10, description='',
    )


class DetailLikedTests(unittest.TestCase):
    def _service(self, album, like_response=None):
        client = _DetailClient(album, like_response)
        service = JmService.__new__(JmService)
        service.auth = _Auth()
        service._on_log = None
        service._on_event = None
        service._cloud_write_lock = threading.Lock()
        service.build_client = lambda: client
        service._auth_client = lambda: client
        return service, client

    def test_album_detail_exposes_liked_and_keeps_likes(self):
        for liked in (True, False):
            with self.subTest(liked=liked):
                service, _client = self._service(_album(liked))
                detail = service.album_detail('350234')
                self.assertIs(detail['liked'], liked)
                self.assertEqual(detail['likes'], '12')

    def test_cloud_like_keeps_structured_liked_or_type_response(self):
        service, client = self._service(_album(False), SimpleNamespace(
            res_data={'liked': False, 'type': 'unlike'}, msg='done'))
        result = service.cloud_like('JM350234')
        self.assertTrue(result['ok'])
        self.assertIs(result['liked'], False)
        self.assertEqual(result['type'], 'unlike')
        self.assertEqual(client.like_calls, ['350234'])

        service, client = self._service(_album(False), SimpleNamespace(
            res_data={'type': 'like'}))
        result = service.cloud_like('350234')
        self.assertIs(result['liked'], True)
        self.assertEqual(result['type'], 'like')
        self.assertEqual(client.like_calls, ['350234'])

    def test_cloud_like_without_state_leaves_toggle_to_client(self):
        service, _client = self._service(_album(True), SimpleNamespace(
            res_data={'status': 'ok'}))
        result = service.cloud_like('350234')
        self.assertTrue(result['ok'])
        self.assertNotIn('liked', result)
        self.assertNotIn('type', result)


if __name__ == '__main__':
    unittest.main()
