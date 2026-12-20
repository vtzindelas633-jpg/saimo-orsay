"""Exercise the LAN server without accessing any TV or outside media."""
import http.client
import io
import threading
import unittest
from unittest.mock import patch, Mock
from urllib.parse import quote
import bridge


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.server = bridge.Bridge(('127.0.0.1', 0), '127.0.0.1', {'test.invalid'}, 'mytestbridge')
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def request(self, route, headers=None, method='GET'):
        client = http.client.HTTPConnection(*self.server.server_address, timeout=3)
        try:
            client.request(method, route, headers=headers or {})
            response = client.getresponse()
            return response.status, response.getheaders(), response.read()
        finally:
            client.close()

    def test_scope(self):
        for target in ('file:///etc/', 'http://test.invalid@private/', 'https://test.invalid:8080/',
                       'https://other.invalid/', 'http://test.invalid/\n'):
            with self.assertRaises(ValueError):
                bridge.check_url(target, self.server.allowed)
        with patch('socket.getaddrinfo', return_value=[(None, None, None, None, ('127.0.0.1', 80))]):
            with self.assertRaises(OSError):
                bridge.upstream('http://test.invalid/', self.server.allowed, '')
        with patch('bridge.upstream') as upstream:
            self.assertEqual(self.request('/other/fetch?url=x')[0], 502)
            self.assertEqual(self.request('/mytestbridge/fetch?url=x&url=y')[0], 502)
            upstream.assert_not_called()

    def fetch(self, content, path, status, headers=None, req=None):
        response = io.BytesIO(content)
        response.status = status
        response.getheader = dict({'Content-Length': str(len(content))}, **(headers or {})).get
        target = 'https://test.invalid/live/' + path
        with patch('bridge.upstream', return_value=(Mock(), response, target)) as upstream:
            result = self.request('/mytestbridge/fetch.' + path.split('.')[-1] +
                                  '?url=' + quote(target, safe=''), req)
            upstream.assert_called_once_with(target, self.server.allowed, (req or {}).get('Range'))
            return result

    def test_diagnostic_default_off(self):
        self.assertFalse(self.server.diagnostic)
        with patch('builtins.print') as output:
            self.server.report('test.invalid', 'TLS')
            output.assert_not_called()
            self.server.diagnostic = True
            self.server.report('test.invalid', 'TLS')
            output.assert_called_once()

    def test_hls(self):
        playlist = b'#EXTM3U\n#EXT-X-VERSION:5\n#EXT-X-MAP:URI="../init.mp4"\n#EXTINF:5,\nx.ts?k=7&j=9\n'
        code, headers, data = self.fetch(playlist, 'index.m3u8', 200)
        self.assertEqual(code, 200)
        self.assertEqual(dict(headers)['Content-Length'], str(len(data)))
        self.assertIn(b'%2Flive%2Fx.ts%3Fk%3D7%26j%3D9', data)
        self.assertIn(b'test.invalid%2Finit.mp4', data)
        self.assertIn(self.server.base.encode(), data)
        self.assertIn(b'/fetch.ts?url=', data)
        self.assertEqual(self.fetch(b'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\n', 'i.m3u8', 200)[0], 502)

    def test_image_mime_and_head(self):
        png = b'\x89PNG\r\n\x1a\n' + b'example'
        code, headers, body = self.fetch(png, 'poster.png', 200)
        self.assertEqual((code, body), (200, png))
        self.assertEqual(dict(headers)['Content-Type'], 'image/png')
        response = io.BytesIO(b'video')
        response.status = 200
        response.getheader = {'Content-Length':'5', 'Content-Type':'video/mp4'}.get
        target = 'https://test.invalid/video.mp4'
        with patch('bridge.upstream', return_value=(Mock(), response, target)):
            code, headers, body = self.request('/mytestbridge/fetch.mp4?url=' + quote(target, safe=''), method='HEAD')
            self.assertEqual((code, body), (200, b''))
            self.assertEqual(dict(headers)['Content-Length'], '5')
            self.assertEqual(response.tell() if not response.closed else 0, 0)

    def test_denied_origin_has_cors(self):
        code, headers, _ = self.request('/mytestbridge/fetch?url=' + quote('https://other.invalid/', safe=''))
        self.assertEqual(code, 403)
        self.assertEqual(dict(headers)['Access-Control-Allow-Origin'], '*')

    def test_local_video_isolated(self):
        route = '/mytestbridge/test.mp4'
        with patch('bridge.upstream') as upstream:
            self.assertEqual(self.request(route)[0], 404)
            self.server.test_data = b'0123456789'
            code, headers, body = self.request(route, {'Range':'bytes=2-5'})
            self.assertEqual((code, body), (206, b'2345'))
            self.assertEqual(dict(headers)['Content-Range'], 'bytes 2-5/10')
            self.assertEqual(self.request(route, {'Range':'bytes=20-'})[0], 416)
            self.assertEqual(self.request(route, method='HEAD')[2], b'')
            upstream.assert_not_called()

    def test_range(self):
        content = bytes(range(256)) * 500
        code, headers, body = self.fetch(content, 'test.mp4', 206,
                                        {'Content-Range': 'bytes 8-128007/128008'}, {'Range': 'bytes=8-'})
        self.assertEqual((code, body), (206, content))
        self.assertEqual(dict(headers)['Content-Range'], 'bytes 8-128007/128008')
