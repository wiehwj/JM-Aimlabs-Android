# -*- coding: utf-8 -*-
import os
import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

ROOT = os.path.dirname(os.path.dirname(__file__))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from core import jm_ai_agent
from core import jm_ai_search
from core import jm_service
from core.jm_auth import JmSecretVault
from core.jm_service import JmService


class _Page(object):
    total = 40
    page_count = 1

    def __init__(self, items):
        self._items = list(items)

    def iter_id_title_tag(self):
        return list(self._items)


class _Client(object):
    def __init__(self):
        self.search_queries = []
        self.detail_ids = []
        self.details = {
            '1': {'title': '纯爱档案', 'tags': ['纯爱', '校园']},
            '2': {'title': '深爱我的女友', 'tags': ['NTR', '巨乳']},
            '3': {'title': '普通校园故事', 'tags': ['校园']},
        }
        self.search_rows = [
            ('1', '纯爱档案', []),
            ('2', '深爱我的女友', []),
            ('3', '普通校园故事', []),
        ]

    def search_site(self, search_query='', page=1):
        self.search_queries.append(('site', search_query, page))
        return _Page(self.search_rows)

    def search_tag(self, tag, page=1):
        self.search_queries.append(('tag', tag, page))
        return _Page(self.search_rows)

    def get_album_detail(self, album_id):
        album_id = str(album_id)
        self.detail_ids.append(album_id)
        return self.details.get(album_id)


class AiOracleSearchTest(unittest.TestCase):
    def test_pure_love_is_verified_against_detail_tags_and_ntr_is_removed(self):
        client = _Client()
        items, _total, _pages, plan = jm_ai_search.ai_search(client, '纯爱')

        self.assertEqual([item['id'] for item in items], ['1'])
        self.assertEqual(items[0]['tags'], ['纯爱', '校园'])
        self.assertIn('NTR', plan['exclude'])
        self.assertGreaterEqual(plan['rejected_count'], 2)
        self.assertFalse(any(
            '-NTR' in str(spec.get('term'))
            for spec in plan['queries']
        ))

    def test_explicit_negative_is_not_treated_as_a_positive_interest(self):
        plan = jm_ai_search.plan_queries('纯爱 不要NTR')

        self.assertEqual(plan['interests'], ['纯爱'])
        self.assertIn('NTR', plan['exclude'])
        self.assertIn('NTR', plan['explicit_exclude'])
        self.assertNotIn('NTR', plan['interests'])
        self.assertEqual(plan['cleaned'], '纯爱')
        self.assertFalse(any(
            '不要' in str(spec.get('term'))
            for spec in plan['queries']
        ))
        self.assertIn('NTR', plan['exclude_variants'])

    def test_agent_can_search_check_details_and_cannot_select_ntr(self):
        client = _Client()
        replies = [
            {
                'role': 'assistant',
                'content': '',
                'tool_calls': [{
                    'id': 'call-search',
                    'type': 'function',
                    'function': {
                        'name': 'search_albums',
                        'arguments': '{"query":"纯爱","scope":"site"}',
                    },
                }],
            },
            {
                'role': 'assistant',
                'content': '',
                'tool_calls': [{
                    'id': 'call-detail',
                    'type': 'function',
                    'function': {
                        'name': 'get_album_details',
                        'arguments': '{"ids":["1","2"]}',
                    },
                }],
            },
            {
                'role': 'assistant',
                'content': '',
                'tool_calls': [{
                    'id': 'call-present',
                    'type': 'function',
                    'function': {
                        'name': 'present_results',
                        'arguments': (
                            '{"ids":["2","1"],'
                            '"interests":["纯爱"],'
                            '"excluded_tags":["NTR"],'
                            '"summary":"只保留纯爱"}'
                        ),
                    },
                }],
            },
        ]

        with patch.object(jm_ai_agent, '_chat_completion',
                          side_effect=replies) as chat:
            items, _total, _pages, plan = jm_ai_agent.agent_search(
                client, '纯爱', api_base='https://api.example.test/v1',
                model='model-a', api_key='secret-value')

        self.assertEqual(chat.call_count, 3)
        self.assertEqual([item['id'] for item in items], ['1'])
        self.assertEqual(plan['mode'], 'agent')
        self.assertEqual(plan['selected_count'], 1)
        self.assertEqual(plan['excluded_count'], 1)
        self.assertIn('核对', plan['summary'])
        self.assertNotIn('secret-value', repr(plan))

    def test_service_keeps_agent_key_out_of_regular_config(self):
        service = JmService(config={
            'oracle_api_base': 'https://api.example.test/v1',
            'oracle_api_model': 'model-a',
            'oracle_api_key': 'secret-value',
        })

        self.assertNotIn('oracle_api_key', service.config)
        status = service.oracle_agent_status()
        self.assertTrue(status['keyStored'])
        self.assertTrue(status['configured'])
        self.assertNotIn('secret-value', repr(status))

    def test_service_detects_models_with_entered_or_saved_key(self):
        service = JmService(config={
            'oracle_api_base': 'https://api.example.test/v1',
            'oracle_api_model': 'old-model',
            'oracle_api_key': 'secret-value',
        })
        with patch.object(
                jm_service, '_ai_models_impl',
                return_value=['embedding', 'new-model']) as listed, \
                patch.object(
                    jm_service, '_ai_recommend_model',
                    return_value='new-model'):
            result = service.detect_oracle_models(
                'https://api.other.test/v1', '')

        listed.assert_called_once_with(
            'https://api.other.test/v1', 'secret-value')
        self.assertEqual(result['models'], ['embedding', 'new-model'])
        self.assertEqual(result['recommended'], 'new-model')
        self.assertEqual(result['count'], 2)

    def test_service_prefers_configured_agent_before_local_search(self):
        service = JmService(config={
            'oracle_api_base': 'https://api.example.test/v1',
            'oracle_api_model': 'model-a',
            'oracle_api_key': 'secret-value',
        })
        expected = (
            [{'id': '1', 'title': '纯爱档案', 'tags': ['纯爱']}],
            1, 1, {'mode': 'agent', 'description': 'Agent 完成'},
        )

        with patch.object(service, 'build_client', return_value=_Client()), \
                patch.object(jm_service, '_ai_agent_impl',
                             return_value=expected) as agent, \
                patch.object(jm_service, '_ai_search_impl') as local:
            result = service.ai_search_entries('纯爱', 1)

        self.assertEqual(result, expected)
        agent.assert_called_once()
        local.assert_not_called()

    def test_service_falls_back_locally_and_redacts_agent_error(self):
        service = JmService(config={
            'oracle_api_base': 'https://api.example.test/v1',
            'oracle_api_model': 'model-a',
            'oracle_api_key': 'secret-value',
        })
        local_result = (
            [{'id': '1', 'title': '纯爱档案', 'tags': ['纯爱']}],
            1, 1, {'mode': 'local', 'errors': []},
        )

        with patch.object(service, 'build_client', return_value=_Client()), \
                patch.object(jm_service, '_ai_agent_impl',
                             side_effect=RuntimeError('bad secret-value')), \
                patch.object(jm_service, '_ai_search_impl',
                             return_value=local_result):
            items, _total, _pages, plan = service.ai_search_entries('纯爱', 1)

        self.assertEqual([item['id'] for item in items], ['1'])
        self.assertIn('模型 Agent 调用失败', plan['agent_error'])
        self.assertNotIn('secret-value', plan['agent_error'])

    def test_secret_vault_roundtrips_and_clears_agent_key(self):
        class Store(object):
            secure = True
            name = 'test_vault'

            def __init__(self):
                self.value = None

            def save(self, value):
                self.value = value
                return True

            def load(self):
                return self.value

            def clear(self):
                self.value = None

        store = Store()
        vault = JmSecretVault('unused', store=store)
        self.assertTrue(vault.save('secret-value'))
        self.assertEqual(vault.load(), 'secret-value')
        self.assertTrue(vault.status()['secureStorage'])
        self.assertTrue(vault.clear())
        self.assertEqual(vault.load(), '')

    def test_agent_calls_local_chat_completions_endpoint(self):
        client = _Client()
        replies = [
            {
                'role': 'assistant',
                'content': '',
                'tool_calls': [{
                    'id': 'http-search',
                    'type': 'function',
                    'function': {
                        'name': 'search_albums',
                        'arguments': '{"query":"纯爱"}',
                    },
                }],
            },
            {
                'role': 'assistant',
                'content': '',
                'tool_calls': [{
                    'id': 'http-present',
                    'type': 'function',
                    'function': {
                        'name': 'present_results',
                        'arguments': (
                            '{"ids":["1"],"interests":["纯爱"],'
                            '"excluded_tags":["NTR"]}'
                        ),
                    },
                }],
            },
        ]
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get('Content-Length') or 0)
                body = json.loads(self.rfile.read(length).decode('utf-8'))
                requests.append({
                    'path': self.path,
                    'authorization': self.headers.get('Authorization'),
                    'body': body,
                })
                reply = replies[len(requests) - 1]
                payload = json.dumps({
                    'choices': [{'message': reply}],
                }).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *_args):
                pass

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            items, _total, _pages, plan = jm_ai_agent.agent_search(
                client, '纯爱',
                api_base='http://127.0.0.1:{}/v1'.format(
                    server.server_address[1]),
                model='model-a', api_key='secret-value')
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

        self.assertEqual([item['id'] for item in items], ['1'])
        self.assertEqual(plan['mode'], 'agent')
        self.assertEqual(len(requests), 2)
        self.assertEqual(requests[0]['path'], '/v1/chat/completions')
        self.assertEqual(
            requests[0]['authorization'], 'Bearer secret-value')
        self.assertEqual(requests[0]['body']['model'], 'model-a')

    def test_model_detection_reads_models_endpoint_and_recommends_chat_model(self):
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                requests.append({
                    'path': self.path,
                    'authorization': self.headers.get('Authorization'),
                })
                payload = json.dumps({
                    'data': [
                        {'id': 'text-embedding-3-small'},
                        {'id': 'gpt-4.1-mini'},
                        {'id': 'whisper-1'},
                    ],
                }).encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *_args):
                pass

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            models = jm_ai_agent.list_models(
                'http://127.0.0.1:{}/v1/chat/completions'.format(
                    server.server_address[1]),
                'secret-value')
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

        self.assertEqual(
            models, ['text-embedding-3-small', 'gpt-4.1-mini', 'whisper-1'])
        self.assertEqual(
            jm_ai_agent.recommend_model(models), 'gpt-4.1-mini')
        self.assertEqual(requests[0]['path'], '/v1/models')
        self.assertEqual(
            requests[0]['authorization'], 'Bearer secret-value')

    def test_model_api_redirect_is_rejected_without_forwarding_api_key(self):
        target_hits = []

        class TargetHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                target_hits.append(self.headers.get('Authorization'))
                self.send_response(200)
                self.end_headers()

            def log_message(self, *_args):
                pass

        class RedirectHandler(BaseHTTPRequestHandler):
            target_port = 0

            def do_GET(self):
                self.send_response(302)
                self.send_header(
                    'Location',
                    'http://127.0.0.1:{}/steal'.format(self.target_port),
                )
                self.end_headers()

            def log_message(self, *_args):
                pass

        target = ThreadingHTTPServer(('127.0.0.1', 0), TargetHandler)
        redirect = ThreadingHTTPServer(('127.0.0.1', 0), RedirectHandler)
        RedirectHandler.target_port = target.server_address[1]
        threads = [
            threading.Thread(target=server.serve_forever, daemon=True)
            for server in (target, redirect)
        ]
        for thread in threads:
            thread.start()
        try:
            base = 'http://127.0.0.1:{}/v1'.format(
                redirect.server_address[1])
            with self.assertRaises(jm_ai_agent.AgentApiError):
                jm_ai_agent._request_json(
                    jm_ai_agent._models_url(base),
                    'secret-value',
                    timeout=5,
                )
        finally:
            for server in (target, redirect):
                server.shutdown()
                server.server_close()
            for thread in threads:
                thread.join(timeout=2)

        self.assertEqual(target_hits, [])


if __name__ == '__main__':
    unittest.main()
