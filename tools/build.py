"""Gera o widget, kit Termux e arquivos individuais da release."""
import hashlib
import json
from pathlib import Path
import struct
import tempfile
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from sync import PACKAGE, WIDGET_ID, TITLE, manifest

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
DIST = ROOT / "dist"
VERSION = json.loads((ROOT / "package.json").read_text())["version"]
KIT = f"Saimo-Termux-v{VERSION}.zip"
# O instalador gera outro manifesto com o endereço local.
EXAMPLE_IP = "192.168.0.2"


def verify(condition, description):
    if not condition:
        raise ValueError(description)


def validate_app():
    config = ET.parse(APP / "config.xml").getroot()
    ns = "{http://www.samsung.com/}"
    verify(config.tag == ns + "widget", "Namespace inválido")
    expected = {"ver": VERSION, "widgetid": WIDGET_ID, "widgetname": TITLE,
                "type": "user", "fullwidget": "y", "width": "1280", "height": "720"}
    for name, value in expected.items():
        verify(config.findtext(ns + name) == value, f"config.xml inválido: {name}")
    verify(PACKAGE == f"Saimo-Orsay-v{VERSION}.zip", "Versão do instalador incorreta")
    info = (APP / "widget.info").read_text().splitlines()
    verify("Screen Resolution = 1280x720" in info, "widget.info incompatível")
    for tag, dimensions in {"icon": (192, 192), "ThumbIcon": (106, 87), "BigThumbIcon": (115, 95),
                            "ListIcon": (85, 70), "BigListIcon": (95, 78)}.items():
        png = (APP / config.findtext(ns + tag)).read_bytes()
        verify(png[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", png[16:24]) == dimensions, tag)
    for name in ("index.html", "LICENSE-Saimo.txt", "js/core.js", "js/catalog.js",
                 "js/ui.js", "js/player.js", "js/main.js"):
        verify((APP / name).stat().st_size, f"{name} vazio")


def archive(destination, files):
    with ZipFile(destination, "w", allowZip64=False) as output:
        for name, data in sorted(files.items()):
            # Data fixa e nomes ASCII simples para descompactadores antigos.
            verify(name.isascii() and not name.startswith("/") and ".." not in name.split("/"), name)
            info = ZipInfo(name, (2026, 1, 1, 0, 0, 0, 0))
            info.external_attr = (0o100755 if name.endswith(".sh") else 0o100644) << 16
            output.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(destination) as output:
        verify(output.testzip() is None, "CRC inválido")


def checksums(folder):
    return "".join(f"{hashlib.sha256(f.read_bytes()).hexdigest()}  {f.name}\n"
                   for f in sorted(folder.iterdir())).encode("ascii")


def build(folder):
    validate_app()
    files = {}
    for file in APP.rglob("*"):
        verify(not file.is_symlink(), str(file))
        if not file.is_file():
            continue
        name = file.relative_to(APP).as_posix()
        verify(file.suffix in (".png", ".jpg", ".jpeg", ".css", ".js", ".xml", ".html", ".info", ".txt")
               and not any(p.startswith(".") for p in file.relative_to(APP).parts), f"Arquivo inesperado: {name}")
        files[name] = file.read_bytes()
    widget = folder / PACKAGE
    archive(widget, files)
    size = widget.stat().st_size
    listing = manifest(EXAMPLE_IP, size)
    check = ET.fromstring(listing).find("list/widget/compression")
    verify(check.attrib == {"type": "zip", "size": str(size)}, "Manifesto inválido")
    (folder / "widgetlist.xml").write_bytes(listing)
    for name in ("tools/instalar.sh", "tools/sync.py", "bridge.py", "docs/INSTALACAO.md",
                 "docs/BRIDGE.md", "app/config.xml", "app/icon.png", "LICENSE"):
        src = ROOT / name
        (folder / src.name).write_bytes(src.read_bytes())
    (folder / "KIT.sha256").write_bytes(checksums(folder))
    archive(folder / KIT, {f.name: f.read_bytes() for f in folder.iterdir()})
    archive(folder / f"Saimo-USB-v{VERSION}.zip", {"SaimoOrsay/" + name: data for name, data in files.items()})
    (folder / "SHA256SUMS").write_bytes(checksums(folder))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir=ROOT) as stage:
        build(Path(stage))
        DIST.mkdir(exist_ok=True)
        # Não incluir em uma release arquivos antigos ou colocados em dist pelo usuário.
        extra = {p.name for p in DIST.iterdir()} - {p.name for p in Path(stage).iterdir()}
        verify(not extra, f"Retire os arquivos extras de dist antes de publicar: {extra}")
        for asset in Path(stage).iterdir():
            asset.replace(DIST / asset.name)
    print((DIST / "SHA256SUMS").read_text(), end="")
