#!/data/data/com.termux/files/usr/bin/bash
# Execute com bash no Termux, a partir do kit extraído.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
if [[ ! -f Saimo-Orsay-v1.1.0.zip && -f ../dist/Saimo-Orsay-v1.1.0.zip ]]; then
    cd ../dist
fi
if [[ ! -f sync.py || ! -f Saimo-Orsay-v1.1.0.zip || ! -f KIT.sha256 ]]; then
    echo 'Extraia o kit completo Saimo-Termux-v1.1.0.zip antes de executar.' >&2
    exit 1
fi
sha256sum -c KIT.sha256
if ! command -v python3 >/dev/null; then
    if ! command -v pkg >/dev/null; then
        echo 'Instale o Python 3 e repita a operação.' >&2
        exit 1
    fi
    pkg install -y python
fi
exec python3 sync.py "$@"
