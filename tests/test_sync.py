"""Verificação local do protocolo de download Orsay sem uma TV física."""
from http.client import HTTPConnection
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import sync
import build


class TestSync(unittest.TestCase):
    def test_detect_wifi_ip(self):
        with patch("sync.socket.socket") as factory:
            sock = factory.return_value.__enter__.return_value
            sock.getsockname.return_value = ("172.16.25.3", 4343)
            self.assertEqual(sync.detect_ip(), "172.16.25.3")
            sock.connect.assert_called_once()
            sock.send.assert_not_called()
            sock.sendto.assert_not_called()

    def test_wrong_ip(self):
        for ip in ("192.0.2.1", "127.0.0.1", "0.0.0.0", "172.35.1.1", "192.168.1.2:8080", "192.168.1.2/"):
            with self.assertRaises(ValueError):
                sync.manifest(ip, 50)

    def test_http(self):
        sample = b"ZIP payload"
        with sync.make_server(("127.0.0.1", 0), "10.0.1.6", sample) as server:
            thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
            thread.start()
            try:
                client = HTTPConnection(*server.server_address, timeout=3)
                client.request("GET", "/widgetlist.xml?ts=3")
                response = client.getresponse()
                self.assertEqual(response.status, 200)
                manifest = ET.fromstring(response.read())
                self.assertEqual(manifest.attrib, {"stat": "ok"})
                widget = manifest.find("list/widget")
                self.assertEqual(widget.get("id"), "SaimoOrsay")
                download = urlsplit(widget.findtext("download"))
                self.assertEqual((download.scheme, download.netloc), ("http", "10.0.1.6"))
                client.request("HEAD", download.path)
                response = client.getresponse()
                self.assertEqual(response.getheader("Content-Length"), str(len(sample)))
                self.assertEqual(response.read(), b"")
                client.request("GET", download.path)
                data = client.getresponse().read()
                self.assertEqual(widget.find("compression").get("size"), str(len(data)))
                self.assertEqual(data, sample)
                for path in ("/", "/../sync.py", "/config.xml", "/bridge.py"):
                    client.request("GET", path)
                    response = client.getresponse()
                    self.assertEqual(response.status, 404)
                    response.read()
                client.close()
            finally:
                server.shutdown()
                thread.join(3)

    def test_install_kit(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            build.build(root)
            kit = root / "kit"
            with ZipFile(root / build.KIT) as archive:
                archive.extractall(kit)
            with ZipFile(kit / sync.PACKAGE) as widget:
                self.assertIn("config.xml", widget.namelist())
                self.assertIn("index.html", widget.namelist())
                self.assertFalse(any(name.endswith((".py", ".wgt")) for name in widget.namelist()))
            args = ["bash", kit / "instalar.sh", "--export", root / "http", "--ip", "192.168.1.9"]
            subprocess.run(args, check=True, capture_output=True)
            address = ET.parse(root / "http/widgetlist.xml").findtext("list/widget/download")
            self.assertEqual(address, "http://192.168.1.9/Widget/SaimoOrsay.zip")
            self.assertEqual((root / "http/Widget/SaimoOrsay.zip").read_bytes(), (kit / sync.PACKAGE).read_bytes())
            (kit / sync.PACKAGE).write_bytes(b"corrupted")
            self.assertNotEqual(subprocess.run(args, capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
