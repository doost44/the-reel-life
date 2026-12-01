"""The exhibit's local server (Charlie, Nov 30): run from the repo root with
    py rebuild/tools/serve.py            (port 8000; py rebuild/tools/serve.py 8001 for another)
It serves the repo like `py -m http.server`, with no caching, so a refresh always shows the
latest build. For test mode (exhibit.html?test, wall.html?test) it also takes POSTs under
/api/test/ and writes them into rebuild/data/tests/<session>/ and nowhere else:
    POST /api/test/start                      -> {"session": "2026-11-30_1530"}
    POST /api/test/<session>/events           body: JSON lines, appended to events.jsonl
    POST /api/test/<session>/notes            body: JSON lines, appended to notes.jsonl
    POST /api/test/<session>/shot/<name>.png  body: PNG bytes, saved as shots/<name>.png
    POST /api/test/<session>/report           writes report.md from the events and notes
"""
import datetime
import http.server
import json
import re
import secrets
import socket
import subprocess
import sys
from pathlib import Path

REBUILD = Path(__file__).resolve().parents[1]
ROOT = REBUILD.parent                       # the repo: pages are under /rebuild/
DATA = REBUILD / "data" / "tests"
PORTRAITS = REBUILD / "data" / "portraits"   # the wall's faces, for visitors' phones (Charlie, Nov 30)
PORTRAIT = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
SESSION = re.compile(r"^\d{4}-\d\d-\d\d_\d{4}(-\d{1,3})?$")
SHOT = re.compile(r"^[A-Za-z0-9_-]{1,80}\.png$")
MAX_BODY = 20 * 1024 * 1024


def session_dir(name):
    if not SESSION.match(name or ""):
        return None
    d = (DATA / name).resolve()
    return d if d.parent == DATA.resolve() and d.is_dir() else None


def new_session():
    DATA.mkdir(parents=True, exist_ok=True)
    base = datetime.datetime.now().strftime("%Y-%m-%d_%H%M")
    name, i = base, 1
    while (DATA / name).exists():
        i += 1
        name = f"{base}-{i}"
    (DATA / name / "shots").mkdir(parents=True)
    return name


def read_jsonl(path):
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            out.append(json.loads(line))
        except ValueError:
            pass
    return out


def build_commit():
    try:
        sha = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, timeout=5).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain", "--", "rebuild"], cwd=ROOT, capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return "uncommitted"
    if not sha:
        return "uncommitted"
    return f"{sha} (with uncommitted changes in rebuild/)" if dirty else sha


TAGS = {"note": "Observation", "todo": "Still to add", "bug": "Bug"}


def fmt_secs(s):
    s = max(0, round(s))
    return f"{s // 60} min {s % 60:02d} s" if s >= 60 else f"{s} s"


def write_report(d):
    events, notes = read_jsonl(d / "events.jsonl"), read_jsonl(d / "notes.jsonl")
    shots = {p.name for p in (d / "shots").glob("*.png")}
    stages = [e for e in events if e.get("type") == "stage"]
    # one block per time a stage was entered; repeated snapshots of the same stage (a new line,
    # an erase) add their line to the block they belong to
    blocks = []
    for e in stages:
        s = e.get("data") or {}
        if blocks and blocks[-1]["stage"] == s.get("stage") and e.get("n") == blocks[-1]["n"]:
            line = s.get("line")
            if line and line not in blocks[-1]["lines"]:
                blocks[-1]["lines"].append(line)
            continue
        blocks.append({"stage": s.get("stage"), "n": e.get("n"), "t": e.get("t", 0), "lines": [s["line"]] if s.get("line") else [], "snap": s})
    end = events[-1].get("t", 0) if events else 0
    if notes:
        end = max(end, max(n.get("t", 0) for n in notes))
    for i, b in enumerate(blocks):
        b["until"] = blocks[i + 1]["t"] if i + 1 < len(blocks) else end

    started = datetime.datetime.strptime(d.name[:15], "%Y-%m-%d_%H%M")
    out = [
        "# Group-run testing after Week 11, self-test", "",
        f"- Session: {d.name}",
        f"- Date and time: {started:%A %d %B %Y, %H:%M}",
        f"- Build: {build_commit()}",
        f"- Stages entered: {len(blocks)}; notes: {len(notes)}",
        "",
        "Notes are as typed during the walkthrough. Times are from the start of the session.",
        "",
    ]
    if not blocks:
        out += ["No stages were recorded.", ""]
    for b in blocks:
        n = b["n"]
        out.append(f"## {n:02d}. {b['stage']}" if isinstance(n, int) else f"## {b['stage']}")
        out.append("")
        out.append(f"- Entered at {fmt_secs(b['t'])}; time spent: {fmt_secs(b['until'] - b['t'])}")
        for line in b["lines"]:
            out.append(f"- The machine said: \"{line}\"")
        snap = b["snap"]
        if b["stage"] == "sorted" and (snap.get("verdict") or {}).get("caste"):
            out.append(f"- Verdict: {snap['verdict']['caste']}")
        if b["stage"] == "proof" and snap.get("outcome"):
            o = snap["outcome"]
            out.append(f"- Outcome: {'passed' if o.get('passed') else 'failed'}, {o.get('from')} to {o.get('to')}")
        if snap.get("endedBy"):
            out.append(f"- Ended by: {snap['endedBy']}")
        for name, label in ((f"{n:02d}-{b['stage']}.png", "Mirror"), (f"{n:02d}-{b['stage']}-wall.png", "Wall")) if isinstance(n, int) else ():
            if name in shots:
                out.append(f"- {label}: ![{label} at {b['stage']}](shots/{name})")
        here = [x for x in notes if x.get("n") == n]
        if here:
            out.append("")
            for x in here:
                out.append(f"  - [{TAGS.get(x.get('tag'), x.get('tag'))}, {fmt_secs(x.get('t', 0))}] {x.get('text', '')}")
        out.append("")
    for tag, title in (("todo", "Still to add"), ("bug", "Bugs")):
        out.append(f"## {title}")
        out.append("")
        items = [x for x in notes if x.get("tag") == tag]
        out += [f"- {x.get('text', '')} (at {x.get('stage', '?')}, {fmt_secs(x.get('t', 0))})" for x in items] or ["- None noted."]
        out.append("")
    (d / "report.md").write_text("\n".join(out), encoding="utf-8")


def lan_ip():
    """This laptop's address on its local network (no traffic is sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def is_local(self):
        return self.client_address[0] in ("127.0.0.1", "::1")

    # Phones on the Wi-Fi get the pages and a visitor's own portrait (by its unguessable id);
    # the test recordings and the rest of rebuild/data/ stay on this laptop.
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/lan":
            return self.reply(200, {"ip": lan_ip(), "port": self.server.server_address[1]})
        if not self.is_local() and path.startswith("/rebuild/data/") and not re.fullmatch(r"/rebuild/data/portraits/[A-Za-z0-9_-]{16,64}\.png", path):
            return self.reply(404, {"error": "not found"})
        return super().do_GET()

    def do_HEAD(self):
        if not self.is_local() and self.path.split("?")[0].startswith("/rebuild/data/"):
            return self.reply(404, {"error": "not found"})
        return super().do_HEAD()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        parts = self.path.split("?")[0].strip("/").split("/")
        if not self.is_local():  # only the exhibit's own browser writes
            return self.reply(403, {"error": "local only"})
        size = int(self.headers.get("Content-Length") or 0)
        if size > MAX_BODY:
            return self.reply(413, {"error": "too big"})
        body = self.rfile.read(size) if size else b""
        if parts == ["api", "portrait"]:  # a kept face, for the visitor's phone
            if body[:8] != b"\x89PNG\r\n\x1a\n":
                return self.reply(400, {"error": "not a PNG"})
            PORTRAITS.mkdir(parents=True, exist_ok=True)
            pid = secrets.token_urlsafe(18)
            (PORTRAITS / f"{pid}.png").write_bytes(body)
            return self.reply(200, {"id": pid})
        if len(parts) == 4 and parts[:2] == ["api", "portrait"] and parts[3] == "delete" and PORTRAIT.match(parts[2]):
            (PORTRAITS / f"{parts[2]}.png").unlink(missing_ok=True)  # erased with STOP
            return self.reply(200, {"ok": "deleted"})
        if parts[:2] != ["api", "test"]:
            return self.reply(404, {"error": "not found"})
        if parts[2:] == ["start"]:
            return self.reply(200, {"session": new_session()})
        if len(parts) < 4:
            return self.reply(404, {"error": "not found"})
        d = session_dir(parts[2])
        if not d:
            return self.reply(404, {"error": "no such session"})
        kind = parts[3]
        if kind in ("events", "notes") and len(parts) == 4:
            text = body.decode("utf-8", "replace")
            lines = [ln for ln in text.splitlines() if ln.strip()]
            try:
                for ln in lines:
                    json.loads(ln)  # only JSON goes in
            except ValueError:
                return self.reply(400, {"error": "not JSON lines"})
            with open(d / f"{kind}.jsonl", "a", encoding="utf-8") as f:
                f.writelines(ln + "\n" for ln in lines)
            return self.reply(200, {"ok": len(lines)})
        if kind == "shot" and len(parts) == 5 and SHOT.match(parts[4]) and body[:8] == b"\x89PNG\r\n\x1a\n":
            (d / "shots" / parts[4]).write_bytes(body)
            return self.reply(200, {"ok": parts[4]})
        if kind == "report" and len(parts) == 4:
            write_report(d)
            return self.reply(200, {"ok": "report.md"})
        return self.reply(400, {"error": "bad request"})

    def log_request(self, code="-", size="-"):
        if str(code)[:1] in "45":  # quiet unless something fails
            super().log_request(code, size)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    print(f"Serving {ROOT} on http://localhost:{port}/  (test data: {DATA})")
    print(f"  exhibit: http://localhost:{port}/rebuild/exhibit.html   wall: http://localhost:{port}/rebuild/wall.html   add ?test to record")
    print(f"  phones on this Wi-Fi reach it at http://{lan_ip()}:{port}/ (the take-home QR points there)")
    http.server.ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
