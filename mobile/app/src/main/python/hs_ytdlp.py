"""On-device yt-dlp worker. The Android counterpart of the web server's tools/ytworker.py.

yt-dlp is imported once into the app's own process and stays loaded, so a tap never pays for a program start.
Kotlin calls the functions below from its own threads; each thread keeps one ready-made YoutubeDL per mode, which
also keeps cookies and HTTPS connections to YouTube open between songs.
"""
import importlib
import json
import re
import sys
import threading
import time

VIDEO_ID = re.compile(r"^[\w-]{11}$")
# m4a first: every Android decoder handles AAC in MP4, and its index sits at the front of the file, so seeks are cheap.
AUDIO = "bestaudio[ext=m4a]/bestaudio"

_generation = 0  # bumped after an update, so threads rebuild their YoutubeDL objects
_session = 0  # number of the current anonymous YouTube session
_jar = None  # its cookies, shared by every thread
_visitor = (-1, None)  # (session, its visitor id); once known, a lookup can skip downloading the video's web page
_active = set()  # jobs running right now
_active_lock = threading.Lock()


class Cancelled(Exception):
    """The user has already moved on to another song."""


class _State:
    """Per-thread state. Not threading.local: Java threads can lose their Python thread-locals between calls."""

    def __init__(self):
        self.cache, self.generation, self.job = {}, -1, None


_states = {}


def _state():
    return _states.setdefault(threading.get_ident(), _State())


class _Job:
    """`token` is the Kotlin YtToken: `cancelled` and `background` can be flipped by the app while the job runs."""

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
    def warning(self, msg): print("yt-dlp warning:", msg)
    def error(self, msg): print("yt-dlp error:", msg)


def activate(path):
    """Prefer an updated yt-dlp unpacked at `path` over the copy built into the APK. '' means use the built-in one."""
    global _generation, _jar, _visitor
    _jar, _visitor = None, (-1, None)  # the cookie jar's class belongs to the version being replaced
    sys.path[:] = [p for p in sys.path if "/ytdlp/" not in p]
    if path:
        sys.path.insert(0, path)
    for name in [m for m in sys.modules if m == "yt_dlp" or m.startswith(("yt_dlp.", "yt_dlp_ejs"))]:
        del sys.modules[name]
    importlib.invalidate_caches()
    _generation += 1
    return load()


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


class _BackgroundToken:
    cancelled, background = False, True


def prime(full):
    """Before the first tap: open this thread's connection to YouTube and, if `full`, do one real lookup.

    The lookup starts the anonymous session, which is the slow part of the first song. It gives way to a real tap.
    """
    _ydl("fast").urlopen("https://www.youtube.com/generate_204").read()
    if full and _visitor[0] != _session:
        resolve("jNQXAC9IVRw", "fast", _BackgroundToken())


def _register_js():
    """Let yt-dlp solve YouTube's JavaScript challenges with the QuickJS engine that ships in the app."""
    from java import jclass
    from yt_dlp.extractor.youtube.jsc._builtin.ejs import EJSBaseJCP
    from yt_dlp.extractor.youtube.jsc._registry import _jsc_providers
    from yt_dlp.extractor.youtube.jsc.provider import JsChallengeProviderError, register_provider

    if "HarmonyQuickJS" in _jsc_providers.value:
        return

    class HarmonyQuickJSJCP(EJSBaseJCP):
        PROVIDER_NAME = "harmony-quickjs"
        PROVIDER_VERSION = "1.0"
        JS_RUNTIME_NAME = "quickjs"

        def is_available(self):  # built in, so there is no external program to look for
            return self._available

        def _run_js_runtime(self, stdin):
            try:
                return jclass("com.harmonystream.mobile.yt.JsBridge").run(stdin)
            except Exception as e:
                raise JsChallengeProviderError(f"QuickJS failed: {e}") from e

    register_provider(HarmonyQuickJSJCP)


def _ydl(mode):
    state = _state()
    if state.generation != _generation:
        state.cache, state.generation = {}, _generation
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
                print("yt-dlp changed its player responses:", e)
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
    if mode == "flat":
        opts.update(extract_flat=True, lazy_playlist=False)
    else:
        args = {"skip": ["hls", "dash", "translated_subs"]}
        if mode == "fast":
            # The client yt-dlp itself picks when it has no JavaScript engine. Read from yt-dlp, not hard-coded, so an
            # update that changes it takes effect here too. It needs no challenge solving, which is what makes it fast.
            args["player_client"] = list(getattr(YoutubeIE, "_DEFAULT_JSLESS_CLIENTS", None) or ["default"])
        else:
            _register_js()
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
        return json.dumps({"ok": True, **fn()})
    except BaseException as e:
        # yt-dlp wraps exceptions raised inside an extractor, so look through the chain for ours.
        cause, cancelled = e, False
        while cause is not None and not cancelled:
            cancelled = isinstance(cause, Cancelled)
            cause = cause.__cause__ or cause.__context__
        return json.dumps({"ok": False, "cancelled": cancelled, "error": str(e)[:600]})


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
