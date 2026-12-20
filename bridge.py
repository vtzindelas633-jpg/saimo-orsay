#!/usr/bin/env python3
"""Saimo Legacy Bridge. HTTP local, limitado a uma TV e origens explícitas."""
import argparse
import hmac
import http.client
import ipaddress
import re
import secrets
import socket
import ssl
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urljoin, urlsplit

PLAYLIST_LIMIT = 2 * 1024 * 1024


class DestinationDenied(ValueError):
    pass
NETWORKS = [ipaddress.ip_network(block) for block in
            ("192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12")]


def lan(value):
    ip = ipaddress.IPv4Address(value)
    if not any(ip in network for network in NETWORKS):
        raise ValueError("Informe um IPv4 de rede privada")
    return str(ip)


def check_url(url, allowed):
    target = urlsplit(url)
    if (target.scheme not in ('http', 'https') or not target.hostname or
            target.username is not None or '\\' in url or
            any(ord(c) < 33 or ord(c) == 127 for c in url) or
            target.netloc.lower() not in allowed):
        raise DestinationDenied("Destino não permitido")
    return target


def upstream(url, allowed, byte_range):
    # Connect to the validated IP. Keep the original hostname for SNI and TLS.
    for hop in range(5):
        target = check_url(url, allowed)
        secure = target.scheme == 'https'
        port = target.port or (443 if secure else 80)
        connection = (http.client.HTTPSConnection if secure else http.client.HTTPConnection)(
            target.hostname, port, timeout=16)
        try:
            candidates = socket.getaddrinfo(target.hostname, port, type=socket.SOCK_STREAM)
            last_error = None
            for _, _, _, _, address in candidates:
                ip = ipaddress.ip_address(address[0])
                if not ip.is_global or ip.is_multicast or ip.is_reserved:
                    continue
                # http.client uses this factory before wrapping the socket in TLS.
                connection._create_connection = lambda *a, **kw: socket.create_connection(
                    (str(ip), port), timeout=16)
                try:
                    connection.connect()
                    break
                except OSError as error:
                    last_error = error
                    connection.close()
            else:
                raise last_error or OSError("Origem indisponível")
            path = target.path or '/'
            if target.query:
                path += '?' + target.query
            headers = {'Accept-Encoding': 'identity', 'Connection': 'close'}
            if byte_range:
                headers['Range'] = byte_range
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            if response.status not in (301, 302, 303, 307, 308):
                return connection, response, url
            location = response.getheader('Location')
            response.close()
            if not location:
                raise ValueError("Redirecionamento inválido")
            url = urljoin(url, location)
        except Exception:
            connection.close()
            raise
        connection.close()
    raise ValueError("Redirecionamentos demais")


def playlist(data, origin, base):
    def via_bridge(value):
        target = urljoin(origin, value)
        if urlsplit(target).scheme not in ('http', 'https'):
            raise ValueError("Esquema não suportado")
        suffix = re.search(r'\.(m3u8|mp4|ts)

    output = []
    for line in data.decode('utf-8-sig').splitlines():
        line = line.strip()
        if line.startswith('#'):
            if line.startswith(('#EXT-X-KEY:', '#EXT-X-SESSION-KEY:')) and 'METHOD=NONE' not in line:
                raise ValueError("Conteúdo protegido")
            line = re.sub(r'\bURI="([^"]+)"', lambda m: 'URI="' + via_bridge(m[1]) + '"', line)
        elif line:
            line = via_bridge(line)
        output.append(line)
    return ('\n'.join(output) + '\n').encode('utf-8')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # URLs podem conter senhas.

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if self.client_address[0] != self.server.tv or not self.server.slots.acquire(False):
            self.send_error(403 if self.client_address[0] != self.server.tv else 503)
            return
        try:
            self.forward()
        finally:
            self.server.slots.release()

    def forward(self):
        host = '-'
        sent = False
        connection = response = None
        try:
            request = urlsplit(self.path)
            expected = '/' + self.server.token + '/fetch'
            if not any(hmac.compare_digest(request.path.encode(), (expected + suffix).encode())
                       for suffix in ('', '.ts', '.mp4', '.m3u8', '.jpg', '.jpeg', '.png', '.gif')):
                raise ValueError("Rota inválida")
            urls = parse_qs(request.query, max_num_fields=1).get('url', [])
            byte_range = self.headers.get('Range')
            if len(urls) != 1 or (byte_range and not re.fullmatch(r'bytes=(?:\d+-\d*|-\d+)', byte_range)):
                raise ValueError("Pedido inválido")
            # Log only a validated hostname; never the URL, token, path or query.
            host = urlsplit(urls[0]).hostname or '-'
            if not re.fullmatch(r'[A-Za-z0-9.-]{1,253}', host):
                host = '-'
            connection, response, url = upstream(urls[0], self.server.allowed, byte_range)
            if response.status not in (200, 206):
                self.server.report(host, 'HTTP %s' % response.status)
                self.send_error(response.status if 400 <= response.status < 600 else 502)
                return
            kind = response.getheader('Content-Type', 'application/octet-stream').split(';')[0]
            if not re.fullmatch(r'[\w.+-]+/[\w.+-]+', kind) or kind.lower() in (
                    'text/html', 'image/svg+xml', 'application/javascript', 'text/javascript'):
                kind = 'application/octet-stream'
            if response.getheader('Content-Encoding', 'identity').lower() != 'identity':
                raise ValueError("Codificação não suportada")
            length = response.getheader('Content-Length', '')
            content_range = response.getheader('Content-Range', '')
            head = response.read(10) if self.command == 'GET' or 'mpegurl' in kind.lower() or urlsplit(url).path.lower().endswith('.m3u8') else b''
            if response.status == 206 and not re.fullmatch(r'bytes \d+-\d+/(?:\d+|\*)', content_range):
                raise ValueError("Content-Range inválido")
            if response.status == 200 and head.lstrip(b'\xef\xbb\xbf').startswith(b'#EXTM3U'):
                data = head + response.read(PLAYLIST_LIMIT + 1)
                if len(data) > PLAYLIST_LIMIT:
                    raise ValueError("Lista grande demais")
                # M3U de IPTV deve manter URLs de origem no armazenamento da TV.
                if b'#EXT-X-' in data:
                    head = playlist(data, url, self.server.base)
                    kind = 'application/vnd.apple.mpegurl'
                    length, content_range = str(len(head)), ''
                else:
                    head = data
            if response.status == 200 and kind == 'application/octet-stream':
                if head.startswith(b'\xff\xd8\xff'):
                    kind = 'image/jpeg'
                elif head.startswith(b'\x89PNG\r\n\x1a\n'):
                    kind = 'image/png'
                elif head.startswith((b'GIF87a', b'GIF89a')):
                    kind = 'image/gif'
            self.send_response(response.status)
            self.server.report(host, 'HTTP %s · %s' % (response.status, kind))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Security-Policy', "default-src 'none'; sandbox")
            self.send_header('Content-Type', kind)
            if length.isdecimal():
                self.send_header('Content-Length', length)
            if re.fullmatch(r'bytes \d+-\d+/(?:\d+|\*)', content_range):
                self.send_header('Content-Range', content_range)
            if response.getheader('Accept-Ranges') == 'bytes' or content_range:
                self.send_header('Accept-Ranges', 'bytes')
            self.end_headers()
            sent = True
            if self.command == 'GET':
                while head:
                    self.wfile.write(head)
                    head = response.read1(65536)
        except DestinationDenied:
            self.server.report(host, 'Destino não permitido')
            if not sent:
                self.send_error(403, 'Destino nao permitido')
        except (ValueError, UnicodeError, OSError, http.client.HTTPException) as error:
            reason = ('TLS' if isinstance(error, ssl.SSLError) else
                      'Destino ou formato recusado' if isinstance(error, ValueError) else
                      'Rede / transferência')
            self.server.report(host, reason)
            if not sent:
                self.send_error(502, 'Verifique origens, TLS e formato')
        finally:
            if response is not None:
                response.close()
            if connection is not None:
                connection.close()


class Bridge(ThreadingHTTPServer):
    def __init__(self, address, tv, allowed, token):
        self.tv, self.allowed, self.token = tv, allowed, token
        self.diagnostic = False
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address, Handler)
        self.base = 'http://%s:%d/%s' % (*self.server_address, token)

    def report(self, host, reason):
        if self.diagnostic:
            print('Bridge: %s — %s' % (host, reason), flush=True)

    def verify_request(self, request, client_address):
        request.settimeout(20)
        return client_address[0] == self.tv


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tv', type=lan, required=True, help='IPv4 da televisão')
    parser.add_argument('--ip', type=lan, help='IPv4 do celular')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--allow', required=True, nargs='+', help='hosts públicos exatos com porta se explícita')
    parser.add_argument('--token', default=secrets.token_hex(8))
    parser.add_argument('--diagnostic', action='store_true', help='erros e host, sem URL ou credenciais')
    args = parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]{12,128}', args.token) or not 1024 <= args.port <= 65535:
        parser.error('Use porta de 1024 a 65535 e código de 12 a 128 caracteres')
    if not args.ip:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect((args.tv, 80))
            args.ip = lan(sock.getsockname()[0])
    with Bridge((args.ip, args.port), args.tv, {host.lower() for host in args.allow}, args.token) as server:
        server.diagnostic = args.diagnostic
        print('Saimo Legacy Bridge • informe na TV', server.base, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
, urlsplit(target).path, re.I)
        return base + '/fetch' + (suffix.group(0).lower() if suffix else '') + '?url=' + quote(target, safe='')

    output = []
    for line in data.decode('utf-8-sig').splitlines():
        line = line.strip()
        if line.startswith('#'):
            if line.startswith(('#EXT-X-KEY:', '#EXT-X-SESSION-KEY:')) and 'METHOD=NONE' not in line:
                raise ValueError("Conteúdo protegido")
            line = re.sub(r'\bURI="([^"]+)"', lambda m: 'URI="' + via_bridge(m[1]) + '"', line)
        elif line:
            line = via_bridge(line)
        output.append(line)
    return ('\n'.join(output) + '\n').encode('utf-8')


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # URLs podem conter senhas.

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if self.client_address[0] != self.server.tv or not self.server.slots.acquire(False):
            self.send_error(403 if self.client_address[0] != self.server.tv else 503)
            return
        try:
            self.forward()
        finally:
            self.server.slots.release()

    def forward(self):
        host = '-'
        sent = False
        connection = response = None
        try:
            request = urlsplit(self.path)
            expected = '/' + self.server.token + '/fetch'
            if not any(hmac.compare_digest(request.path.encode(), (expected + suffix).encode())
                       for suffix in ('', '.ts', '.mp4', '.m3u8')):
                raise ValueError("Rota inválida")
            urls = parse_qs(request.query, max_num_fields=1).get('url', [])
            byte_range = self.headers.get('Range')
            if len(urls) != 1 or (byte_range and not re.fullmatch(r'bytes=(?:\d+-\d*|-\d+)', byte_range)):
                raise ValueError("Pedido inválido")
            # Log only a validated hostname; never the URL, token, path or query.
            host = urlsplit(urls[0]).hostname or '-'
            if not re.fullmatch(r'[A-Za-z0-9.-]{1,253}', host):
                host = '-'
            connection, response, url = upstream(urls[0], self.server.allowed, byte_range)
            if response.status not in (200, 206):
                self.server.report(host, 'HTTP %s' % response.status)
                self.send_error(response.status if 400 <= response.status < 600 else 502)
                return
            kind = response.getheader('Content-Type', 'application/octet-stream').split(';')[0]
            if not re.fullmatch(r'[\w.+-]+/[\w.+-]+', kind) or kind.lower() in (
                    'text/html', 'image/svg+xml', 'application/javascript', 'text/javascript'):
                kind = 'application/octet-stream'
            if response.getheader('Content-Encoding', 'identity').lower() != 'identity':
                raise ValueError("Codificação não suportada")
            length = response.getheader('Content-Length', '')
            content_range = response.getheader('Content-Range', '')
            head = response.read(10)
            if head.lstrip(b'\xef\xbb\xbf').startswith(b'#EXTM3U'):
                data = head + response.read(PLAYLIST_LIMIT + 1)
                if len(data) > PLAYLIST_LIMIT:
                    raise ValueError("Lista grande demais")
                # M3U de IPTV deve manter URLs de origem no armazenamento da TV.
                if b'#EXT-X-' in data:
                    head = playlist(data, url, self.server.base)
                    kind = 'application/vnd.apple.mpegurl'
                    length, content_range = str(len(head)), ''
                else:
                    head = data
            self.send_response(206 if content_range else 200)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Security-Policy', "default-src 'none'; sandbox")
            self.send_header('Content-Type', kind)
            if length.isdecimal():
                self.send_header('Content-Length', length)
            if re.fullmatch(r'bytes \d+-\d+/(?:\d+|\*)', content_range):
                self.send_header('Content-Range', content_range)
            if response.getheader('Accept-Ranges') == 'bytes' or content_range:
                self.send_header('Accept-Ranges', 'bytes')
            self.end_headers()
            sent = True
            if self.command == 'GET':
                while head:
                    self.wfile.write(head)
                    head = response.read1(65536)
        except (ValueError, UnicodeError, OSError, http.client.HTTPException) as error:
            reason = ('TLS' if isinstance(error, ssl.SSLError) else
                      'Destino ou formato recusado' if isinstance(error, ValueError) else
                      'Rede / transferência')
            self.server.report(host, reason)
            if not sent:
                self.send_error(502, 'Verifique origens, TLS e formato')
        finally:
            if response is not None:
                response.close()
            if connection is not None:
                connection.close()


class Bridge(ThreadingHTTPServer):
    def __init__(self, address, tv, allowed, token):
        self.tv, self.allowed, self.token = tv, allowed, token
        self.diagnostic = False
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address, Handler)
        self.base = 'http://%s:%d/%s' % (*self.server_address, token)

    def report(self, host, reason):
        if self.diagnostic:
            print('Bridge: %s — %s' % (host, reason), flush=True)

    def verify_request(self, request, client_address):
        request.settimeout(20)
        return client_address[0] == self.tv


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tv', type=lan, required=True, help='IPv4 da televisão')
    parser.add_argument('--ip', type=lan, help='IPv4 do celular')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--allow', required=True, nargs='+', help='hosts públicos exatos com porta se explícita')
    parser.add_argument('--token', default=secrets.token_hex(8))
    parser.add_argument('--diagnostic', action='store_true', help='erros e host, sem URL ou credenciais')
    args = parser.parse_args()
    if not re.fullmatch('[A-Za-z0-9_-]{12,128}', args.token) or not 1024 <= args.port <= 65535:
        parser.error('Use porta de 1024 a 65535 e código de 12 a 128 caracteres')
    if not args.ip:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect((args.tv, 80))
            args.ip = lan(sock.getsockname()[0])
    with Bridge((args.ip, args.port), args.tv, {host.lower() for host in args.allow}, args.token) as server:
        server.diagnostic = args.diagnostic
        print('Saimo Legacy Bridge • informe na TV', server.base, flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
