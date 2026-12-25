"""Generate a local Chrome override outside docs. No network access."""
from pathlib import Path
from hashlib import sha256
from base64 import b64encode

here = Path(__file__).resolve().parent
docs = here.parent / "docs"
host = "https://rozliczenia-auth-633020025193.europe-central2.run.app"
config = (docs / "backend-config.js").read_text()
assert host in config
session = (docs / "session-store.js").read_text()
assert session.count("rozliczenia-private-v2") == 1
session = session.replace("rozliczenia-private-v2", "rozliczenia-probe-v1")
js = config + "\n" + session + "\n" + (here / "probe.js").read_text()
digest = b64encode(sha256(js.encode()).digest()).decode()
print(f"""<!doctype html>
<html lang="pl"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src {host}; script-src 'sha256-{digest}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>Rozliczenia • próba lokalna</title>
<style>body{{font:18px/1.5 system-ui;margin:8vh auto;max-width:36rem;padding:1rem;color:#143942}}
button,input{{font:inherit;padding:.5rem;margin:.4rem 0}}button{{cursor:pointer}}</style>
<h1>Rozliczenia • próba lokalna</h1>
<p>Tylko metadane Dysku i Kalendarza. Parowanie zastąpi wspólne upoważnienie Google i doda urządzenie. Zakres zgody obejmuje też zapis.</p>
<button id="check">Sprawdź dostęp bez parowania</button>
<p id="result" role="status">Najpierw sprawdź dostęp.</p>
<div id="setup" hidden>
<label>Kod konfiguracji <input type="password" autocomplete="off" id="secret"></label>
<button id="start">Rozpocznij parowanie</button></div>
<div id="finish" hidden>
<a id="google" target="_blank" rel="noopener noreferrer">Otwórz Google</a><br>
<label>Kod jednorazowy <input type="password" autocomplete="off" id="once"></label>
<button id="confirmPair">Zastąp upoważnienie i sprawdź dostęp</button></div>
<script>{js}</script></html>""")
