"""Long-running yt-dlp worker.

Reads one JSON request per line on stdin: {"id": 1, "args": [...yt-dlp command-line arguments...]}
Writes one JSON reply per line on stdout: {"id": 1, "ok": true, "out": "..."} or {"id": 1, "ok": false, "error": "..."}

It takes the same arguments as the yt-dlp command, so the server can swap it in without changes.
The point: yt-dlp is imported once, so each request skips the program start-up (about 3 s on Windows).
"""
import json
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

# Keep the protocol channel clean: anything printed by libraries goes to stderr instead.
proto = open(sys.stdout.fileno(), "w", encoding="utf-8", closefd=False)
sys.stdout = sys.stderr
sys.stdin.reconfigure(encoding="utf-8")

try:
    from yt_dlp import YoutubeDL, parse_options
except Exception as e:  # not installed
    sys.stderr.write(f"yt_dlp is not available: {e}\n")
    sys.exit(2)

lock = threading.Lock()


def reply(obj):
    with lock:
        proto.write(json.dumps(obj) + "\n")
        proto.flush()


def handle(req):
    try:
        parsed = parse_options(req["args"])
        opts = parsed.ydl_opts
        dump = bool(opts.get("forcejson") or opts.get("dump_single_json"))
        opts.update(forcejson=False, dump_single_json=False, quiet=True, no_warnings=True)  # we produce the output ourselves
        out = ""
        with YoutubeDL(opts) as ydl:
            if dump:
                lines = []
                for url in parsed.urls:
                    info = ydl.extract_info(url, download=False)
                    items = info.get("entries") if info and info.get("_type") == "playlist" else [info]
                    lines += [json.dumps(ydl.sanitize_info(i)) for i in (items or []) if i]
                out = "\n".join(lines)
            else:
                ydl.download(parsed.urls)
        reply({"id": req["id"], "ok": True, "out": out})
    except BaseException as e:  # includes yt-dlp's DownloadError
        reply({"id": req["id"], "ok": False, "error": str(e)[:2000]})


pool = ThreadPoolExecutor(max_workers=4)
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        pool.submit(handle, json.loads(line))
    except Exception as e:
        sys.stderr.write(f"bad request: {e}\n")
os._exit(0)  # stdin closed: the server has gone away
