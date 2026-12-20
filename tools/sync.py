"""Servidor HTTP de sincronização Orsay. Serve somente o pacote e a lista."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path
import socket
import sys
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile

PACKAGE = "Saimo-Orsay-v1.1.0.zip"
WIDGET_ID = "SaimoOrsay"
TITLE = "Saimo Orsay"
DOWNLOAD = "/Widget/SaimoOrsay.zip"
LAN = [IPv4Network(cidr) for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]


def lan_ip(value):
    ip = IPv4Address(value)
    if not any(ip in network for network in LAN):
        raise ValueError("Informe um IPv4 da rede local (10.x, 172.16–31.x ou 192.168.x).")
    return str(ip)


def detect_ip():
    # connect UDP escolhe a rota padrão sem transmitir dados.
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.connect(("192.0.2.1", 80))
        return lan_ip(sock.getsockname()[0])


def manifest(ip, length):
    root = ET.Element("rsp", stat="ok")
    item = ET.SubElement(ET.SubElement(root, "list"), "widget", id=WIDGET_ID)
    ET.SubElement(item, "title").text = TITLE
    ET.SubElement(item, "compression", type="zip", size=str(length))
    ET.SubElement(item, "description").text = "Saimo TV para Samsung Orsay"
    ET.SubElement(item, "download").text = f"http://{lan_ip(ip)}{DOWNLOAD}"
    return b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="utf-8") + b"\n"


def export_files(folder, ip, package):
    path = folder / DOWNLOAD.lstrip("/")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(package)
    (folder / "widgetlist.xml").write_bytes(manifest(ip, len(package)))


class SyncHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(15)
        super().setup()

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        entry = self.server.files.get(self.path.split("?", 1)[0])
        if not entry:
            self.send_error(404)
            return
        mime, content = entry
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command == "GET":
            self.wfile.write(content)


def make_server(address, ip, package):
    listing = manifest(ip, len(package))
    server = ThreadingHTTPServer(address, SyncHandler)
    server.files = {
        "/widgetlist.xml": ("text/xml", listing),
        DOWNLOAD: ("application/zip", package),
        "/SaimoOrsay.zip": ("application/zip", package),
    }
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ip", help="IPv4 Wi-Fi do celular ou, com --export, do servidor")
    parser.add_argument("--export", type=Path, metavar="PASTA", help="Preparar arquivos para outro servidor HTTP na porta 80")
    parser.add_argument("--relay", metavar="IP", help="IPv4 de um proxy HTTP local já configurado de 80 para 9080")
    args = parser.parse_args()
    if args.export and (args.relay or not args.ip):
        parser.error("--export requer --ip do servidor e não aceita --relay")
    folder = Path(__file__).resolve().parent
    if not (folder / PACKAGE).is_file() and folder.name == "tools":
        folder = folder.parent / "dist"
    archive = folder / PACKAGE
    try:
        ip = lan_ip(args.ip) if args.ip else detect_ip()
        public_ip = lan_ip(args.relay) if args.relay else ip
        with ZipFile(archive) as widget:
            if not {"index.html", "config.xml"}.issubset(widget.namelist()) or widget.testzip():
                raise BadZipFile("ZIP incompleto")
        package = archive.read_bytes()
        if args.export:
            export_files(args.export, ip, package)
            print(f"Copie o conteúdo de {args.export} para a raiz HTTP de {ip}, porta 80.")
            return
        port = 9080 if args.relay else 80
        with make_server((ip, port), public_ip, package) as server:
            print(f"Servidor em {ip}:{port}. Para parar, use Ctrl+C.")
            print(f"Na TV, insira somente {public_ip} e inicie a sincronização.")
            print(f"Confira http://{public_ip}/widgetlist.xml na rede local.", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, BadZipFile) as exc:
        print(f"Falha na sincronização: {exc}", file=sys.stderr)
        if isinstance(exc, PermissionError):
            print("O Android pode bloquear a porta 80. Veja as alternativas --export ou --relay em INSTALACAO.md.", file=sys.stderr)
        print("Confira o ZIP, a rede Wi-Fi e --ip. O Smart Hub exige a porta HTTP 80.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
