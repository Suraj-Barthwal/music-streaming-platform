"""Warm yt-dlp worker. The desktop counterpart of the Android app's hs_ytdlp.py, and kept close to it.

yt-dlp is imported once and stays loaded, so a click never pays for a program start (about 6 s on Windows). Each thread
keeps one ready-made YoutubeDL per mode, which also keeps cookies and HTTPS connections to YouTube open between songs.

Protocol: one JSON object per line. Requests on stdin, answers on stdout.
  {"id": 1, "op": "resolve", "video": "...", "mode": "fast", "pool": "urgent", "background": false}
  {"id": 2, "op": "search", "query": "...", "limit": 20, "pool": "urgent"}      {"id": 3, "op": "mix", "video": "...", "limit": 30}
  {"op": "cancel", "target": 1}      {"op": "promote", "target": 1}      {"id": 4, "op": "renew", "session": 0}
The first line on stdout is {"ready": true, "version": "..."}.
Arguments: --ytdlp FOLDER (an updated yt-dlp to prefer), --node PROGRAM (for the slow fallback), --cookies FILE.
"""
import argparse
import json
import os
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

VIDEO_ID = re.compile(r"^[\w-]{11}$")
# m4a first: its index sits at the front of the file, so playback starts at once and seeks are cheap.
AUDIO = "bestaudio[ext=m4a]/bestaudio"

_options = argparse.Namespace(ytdlp="", node="", cookies="")
_session = 0  # number of the current anonymous YouTube session
_jar = None  # its cookies, shared by every thread
_visitor = (-1, None)  # (session, its visitor id); once known, a lookup can skip downloading the video's web page
_active = set()  # jobs running right now
_active_lock = threading.Lock()


class Cancelled(Exception):
    """The user has already moved on to another song."""


class _State:
    def __init__(self):
        self.cache, self.job = {}, None


_local = threading.local()


def _state():
    if not hasattr(_local, "state"):
        _local.state = _State()
    return _local.state


class _Job:
    """`token.cancelled` and `token.background` can be flipped by the app while the job runs."""

    def __init__(self, token):
        self.token = token

    def __enter__(self):
        _state().job = self
        with _active_lock:
            _active.add(self)

    def __exit__(self, *exc):
        _state().job = None
        with _active_lock:
            _active.discard(self)


def _checkpoint():
    """Runs before every network request: the natural place to stop, or to give way to a more urgent job."""
    job = _state().job
    if job is None:
        return
    deadline = time.monotonic() + 8
    while True:
        if job.token.cancelled:
            raise Cancelled()
        if not job.token.background or time.monotonic() > deadline:
            return
        with _active_lock:
            others = [j for j in _active if j is not job]
        if all(j.token.background for j in others):
            return
        time.sleep(0.05)


class _Quiet:
    def debug(self, msg): pass
    def info(self, msg): pass
    def warning(self, msg): print("yt-dlp warning:", msg, file=sys.stderr)
    def error(self, msg): print("yt-dlp error:", str(msg)[:300], file=sys.stderr)


def load():
    """Import everything a playback request needs, so that the first tap does not."""
    from yt_dlp.version import __version__
    _ydl("fast")
    _ydl("flat")
    return __version__


def renew_session(session):
    """Start over as a new visitor, unless another thread already did since `session`."""
    global _session
    with _active_lock:
        if session == _session:
            _session += 1
            if _jar is not None:
                _jar.clear()
    return _session


class Token:
    def __init__(self, background):
        self.cancelled, self.background = False, background


def prime(full):
    """Before the first tap: open this thread's connection to YouTube and, if `full`, do one real lookup.

    The lookup starts the anonymous session, which is the slow part of the first song. It gives way to a real tap.
    """
    _ydl("fast").urlopen("https://www.youtube.com/generate_204").read()
    if full and _visitor[0] != _session:
        resolve("jNQXAC9IVRw", "fast", Token(True))


def _ydl(mode):
    state = _state()
    cache = state.cache
    if mode in cache:
        return cache[mode]

    from yt_dlp import YoutubeDL
    from yt_dlp.extractor.youtube import YoutubeIE, YoutubeSearchIE, YoutubeTabIE

    class Client(YoutubeDL):
        def urlopen(self, req):
            _checkpoint()
            return super().urlopen(req)

    class LeanYoutubeIE(YoutubeIE):
        """Notes the visitor id and drops caption lists, which cost CPU time to process and are never used.

        If an update renames the method below, this does nothing and every lookup simply loads the web page again.
        """
        IE_NAME = "youtube"
        visitor = None

        @classmethod
        def ie_key(cls):
            return "Youtube"

        def _extract_player_responses(self, *args, **kwargs):
            result = super()._extract_player_responses(*args, **kwargs)
            try:
                for config in args:  # the web page's settings are among the arguments
                    if isinstance(config, dict):
                        self.visitor = config.get("VISITOR_DATA") or self.visitor
                for response in result[0]:
                    response.pop("captions", None)
                    self.visitor = (response.get("responseContext") or {}).get("visitorData") or self.visitor
            except Exception as e:
                print("yt-dlp changed its player responses:", e, file=sys.stderr)
            return result

    # Only what playback needs: no comments, subtitles, thumbnails, manifests, or files written to disk.
    opts = {
        "quiet": True,
        "noprogress": True,
        "logger": _Quiet(),
        "skip_download": True,
        "cachedir": False,
        "socket_timeout": 10,
        "retries": 1,
        "extractor_retries": 1,
        "js_runtimes": {},
    }
    if _options.cookies:
        opts["cookiefile"] = _options.cookies
    if mode == "flat":
        opts.update(extract_flat=True, lazy_playlist=False)
    else:
        args = {"skip": ["hls", "dash", "translated_subs"]}
        if mode == "fast":
            # The client yt-dlp itself picks when it has no JavaScript engine. Read from yt-dlp, not hard-coded, so an
            # update that changes it takes effect here too. It needs no challenge solving, which is what makes it fast.
            args["player_client"] = list(getattr(YoutubeIE, "_DEFAULT_JSLESS_CLIENTS", None) or ["default"])
        elif _options.node:
            opts["js_runtimes"] = {"node": {"path": _options.node}}  # solves YouTube's JavaScript challenges; slow
        opts.update(noplaylist=True, format=AUDIO, extractor_args={"youtube": args})

    y = Client(opts, auto_init=False)  # skip registering ~1,800 other site extractors
    # One session for all threads: YouTube treats sessions differently, so a bad one should be discovered only once.
    global _jar
    with _active_lock:
        if _jar is None:
            _jar = y.cookiejar
        else:
            y.cookiejar = _jar
    for ie in (LeanYoutubeIE, YoutubeSearchIE, YoutubeTabIE):
        y.add_info_extractor(ie(y))
    cache[mode] = y
    return y


def _reply(fn):
    try:
        return {"ok": True, **fn()}
    except BaseException as e:
        # yt-dlp wraps exceptions raised inside an extractor, so look through the chain for ours.
        cause, cancelled = e, False
        while cause is not None and not cancelled:
            cancelled = isinstance(cause, Cancelled)
            cause = cause.__cause__ or cause.__context__
        return {"ok": False, "cancelled": cancelled, "error": str(e)[:600]}


def _lookup(video_id, mode, session):
    """One yt-dlp extraction: a single request to YouTube when this session's visitor id is known, otherwise two."""
    global _visitor
    y = _ydl(mode)
    page = f"https://www.youtube.com/watch?v={video_id}"
    if mode != "fast":
        return y.extract_info(page, download=False)
    args = y.params["extractor_args"]["youtube"]
    known, visitor = _visitor
    if visitor and known == session:
        args.update(visitor_data=[visitor], player_skip=["webpage", "configs"])
        try:
            info = y.extract_info(page, download=False)
            if info.get("url"):
                return info
        except Exception:
            _checkpoint()  # raises if the job was cancelled; anything else gets the normal lookup below
        finally:
            args.pop("visitor_data", None)
            args.pop("player_skip", None)
    ie = y.get_info_extractor("Youtube")
    ie.visitor = None
    info = y.extract_info(page, download=False)
    # Only after a success, so that an unavailable video does not cost the next song its shortcut.
    _visitor = (session, ie.visitor) if ie.visitor else (-1, None)
    return info


def resolve(video_id, mode, token):
    """Direct audio address for one video. Never downloads any audio."""
    def work():
        if not VIDEO_ID.match(video_id):
            raise ValueError("invalid video id")
        t0, session = time.time(), _session
        with _Job(token):
            i = _lookup(video_id, mode, session)
        if not i.get("url"):
            raise ValueError("no usable audio address")
        m = re.search(r"[?&/]expire[=/](\d+)", i["url"])
        return {
            "url": i["url"],
            "headers": i.get("http_headers") or {},
            "expire": int(m.group(1)) if m else int(time.time()) + 1800,
            "session": session,
            "mime": "audio/mp4" if i.get("ext") in ("m4a", "mp4") else "audio/webm",
            "ms": int((time.time() - t0) * 1000),
        }
    return _reply(work)


def _tracks(info):
    out = []
    for e in info.get("entries") or []:
        if not e or not VIDEO_ID.match(str(e.get("id") or "")):
            continue
        artist = str(e.get("channel") or e.get("uploader") or "Unknown artist")
        out.append({
            "videoId": e["id"],
            "title": str(e.get("title") or "Unknown title"),
            "artist": re.sub(r" - Topic$", "", artist),
            "duration": round(e.get("duration") or 0),
            "thumbnail": f"https://i.ytimg.com/vi/{e['id']}/mqdefault.jpg",
        })
    return out


def _flat(url, limit, token):
    with _Job(token):
        y = _ydl("flat")
        y.params["playlistend"] = limit
        return {"tracks": _tracks(y.extract_info(url, download=False))[:limit]}


def search(query, limit, token):
    """List results only (flat extraction). Audio addresses are looked up later, for the song that is tapped."""
    return _reply(lambda: _flat(f"ytsearch{limit}:{query.strip()[:100]}", limit, token))


def mix(video_id, limit, token):
    """YouTube's own "more like this" Mix for a song."""
    def work():
        if not VIDEO_ID.match(video_id):
            raise ValueError("invalid video id")
        return _flat(f"https://www.youtube.com/watch?v={video_id}&list=RD{video_id}", limit, token)
    return _reply(work)


def main():
    global _options
    parser = argparse.ArgumentParser()
    for name in ("--ytdlp", "--node", "--cookies"):
        parser.add_argument(name, default="")
    _options = parser.parse_args()
    if _options.ytdlp:
        sys.path.insert(0, _options.ytdlp)

    # Keep the answers clean: anything a library prints goes to stderr instead.
    out = open(os.dup(sys.stdout.fileno()), "w", encoding="utf-8", newline="\n")
    sys.stdout = sys.stderr
    sys.stdin.reconfigure(encoding="utf-8")
    writing = threading.Lock()

    def send(message):
        with writing:
            out.write(json.dumps(message) + "\n")
            out.flush()

    t0 = time.time()
    # A request stuck on a slow network must not block the next click, and a long import must not hold up Home.
    sizes = {"urgent": 3, "prefetch": 1, "catalog": 2, "import": 2}
    pools = {name: ThreadPoolExecutor(size, name) for name, size in sizes.items()}
    try:
        version = pools["urgent"].submit(load).result()
    except BaseException as e:
        send({"ready": False, "error": str(e)[:300]})
        out.flush()
        os._exit(2)
    send({"ready": True, "version": version, "ms": int((time.time() - t0) * 1000)})

    def warm(full=False):
        try:
            load()
            prime(full)
        except Exception as e:
            print("warm-up:", str(e)[:200], file=sys.stderr)

    pools["urgent"].submit(warm, True)
    for name in ("urgent", "urgent", "prefetch"):
        pools[name].submit(warm)

    tokens = {}

    def run(r, token):
        try:
            if token.cancelled:
                answer = {"ok": False, "cancelled": True, "error": "cancelled"}
            elif r["op"] == "resolve":
                answer = resolve(r["video"], r.get("mode", "fast"), token)
            elif r["op"] == "search":
                answer = search(r["query"], r["limit"], token)
            elif r["op"] == "mix":
                answer = mix(r["video"], r["limit"], token)
            else:
                answer = {"ok": False, "error": "unknown request"}
        except BaseException as e:
            answer = {"ok": False, "error": str(e)[:300]}
        tokens.pop(r["id"], None)
        send({"id": r["id"], **answer})

    for line in sys.stdin:
        try:
            r = json.loads(line)
            if r["op"] == "cancel" or r["op"] == "promote":
                token = tokens.get(r["target"])
                if token and r["op"] == "cancel":
                    token.cancelled = True
                elif token:
                    token.background = False
            elif r["op"] == "renew":
                send({"id": r["id"], "ok": True, "session": renew_session(r["session"])})
            else:
                token = tokens[r["id"]] = Token(bool(r.get("background")))
                pools[r.get("pool", "catalog")].submit(run, r, token)
        except Exception as e:
            print("bad request:", e, file=sys.stderr)
    os._exit(0)  # the server has gone away


if __name__ == "__main__":
    main()
