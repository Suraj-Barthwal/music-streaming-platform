package com.harmonystream.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;
import java.io.File;
import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;

/** Runs yt-dlp on the phone (youtubedl-android). The web app calls it through the "Engine" plugin. */
@CapacitorPlugin(name = "Engine")
public class EnginePlugin extends Plugin {
    private static final ExecutorService POOL = Executors.newFixedThreadPool(4);
    private static final Object LOCK = new Object();
    private static boolean ready = false;
    private static final long CACHE_LIMIT = 600L * 1024 * 1024;

    @Override
    public void load() {
        // Unpack Python and yt-dlp in the background so the first search does not wait for it.
        POOL.execute(() -> {
            try {
                ensureInit();
            } catch (Exception ignored) {
            }
        });
    }

    private void ensureInit() throws Exception {
        synchronized (LOCK) {
            if (ready) return;
            YoutubeDL.getInstance().init(getContext().getApplicationContext());
            ready = true;
        }
    }

    private static String message(Throwable e) {
        Throwable t = e instanceof InvocationTargetException && e.getCause() != null ? e.getCause() : e;
        return t.getMessage() == null ? t.toString() : t.getMessage();
    }

    /** exec({ url, options: ["--dump-json", "--format=..."] }) -> { out } : the same thing the server's yt-dlp call did. */
    @PluginMethod
    public void exec(final PluginCall call) {
        final String url = call.getString("url");
        final JSONArray options = call.getArray("options");
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }
        POOL.execute(() -> {
            try {
                ensureInit();
                YoutubeDLRequest request = new YoutubeDLRequest(url);
                if (options != null) {
                    for (int i = 0; i < options.length(); i++) request.addOption(options.getString(i));
                }
                YoutubeDLResponse response = YoutubeDL.getInstance().execute(request);
                JSObject ret = new JSObject();
                ret.put("out", response.getOut());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(message(e));
            }
        });
    }

    private File audioDir() throws IOException {
        File dir = new File(getContext().getApplicationContext().getFilesDir(), "audio");
        if (!dir.isDirectory() && !dir.mkdirs() && !dir.isDirectory()) throw new IOException("cannot create audio folder");
        return dir;
    }

    /** A finished download of this song, if one is already in the folder (partial files are ignored). */
    private static File find(File dir, String id) {
        File[] files = dir.listFiles();
        if (files == null) return null;
        for (File f : files) {
            String n = f.getName();
            if (!n.startsWith(id + ".")) continue;
            if (n.endsWith(".part") || n.endsWith(".ytdl") || n.endsWith(".temp")) continue;
            if (f.length() > 0) return f;
        }
        return null;
    }

    /** Keeps the downloaded songs under CACHE_LIMIT by deleting the least recently used ones. */
    private static void evict(File dir, File keep) {
        File[] files = dir.listFiles();
        if (files == null) return;
        long total = 0;
        for (File f : files) total += f.length();
        if (total <= CACHE_LIMIT) return;
        Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File f : files) {
            if (total <= CACHE_LIMIT) break;
            if (f.equals(keep)) continue;
            long size = f.length();
            if (f.delete()) total -= size;
        }
    }

    /** download({ videoId }) -> { path } : saves the song into the app's storage (or reuses it) for the player to open. */
    @PluginMethod
    public void download(final PluginCall call) {
        final String id = call.getString("videoId");
        if (id == null || !id.matches("[\\w-]{11}")) {
            call.reject("invalid video id");
            return;
        }
        POOL.execute(() -> {
            try {
                ensureInit();
                File dir = audioDir();
                File file = find(dir, id);
                if (file == null) {
                    // Some YouTube clients need a JavaScript runtime or a token that the phone does not have, and
                    // their audio address answers "403 Forbidden". Try the ones that work without, then the default.
                    String[] clients = { "youtube:player_client=android_vr", "youtube:player_client=tv", null };
                    StringBuilder errors = new StringBuilder();
                    for (String client : clients) {
                        try {
                            YoutubeDLRequest request = new YoutubeDLRequest("https://www.youtube.com/watch?v=" + id);
                            request.addOption("--format=bestaudio[ext=m4a]/bestaudio");
                            request.addOption("--no-playlist");
                            request.addOption("--no-warnings");
                            request.addOption("--retries=1");
                            request.addOption("--fragment-retries=1");
                            if (client != null) request.addOption("--extractor-args=" + client);
                            request.addOption("--output=" + dir.getAbsolutePath() + "/%(id)s.%(ext)s");
                            YoutubeDL.getInstance().execute(request);
                            file = find(dir, id);
                            if (file != null) break;
                            errors.append("[").append(client).append("] no file saved; ");
                        } catch (Exception e) {
                            String m = message(e).trim();
                            if (m.length() > 200) m = m.substring(0, 200);
                            errors.append("[").append(client).append("] ").append(m).append("; ");
                        }
                    }
                    if (file == null) throw new IOException(errors.toString());
                }
                file.setLastModified(System.currentTimeMillis());
                evict(dir, file);
                JSObject ret = new JSObject();
                ret.put("path", file.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(message(e));
            }
        });
    }

    /** The "stable" update channel. The library models it as an enum or as Kotlin objects, so look for either. */
    private static Object pickChannel(Class<?> type) {
        try {
            Object[] constants = type.getEnumConstants();
            if (constants != null && constants.length > 0) {
                for (Object c : constants) if (c.toString().toUpperCase().contains("STABLE")) return c;
                return constants[0];
            }
            for (java.lang.reflect.Field f : type.getFields()) {
                if (!java.lang.reflect.Modifier.isStatic(f.getModifiers())) continue;
                if (!type.isAssignableFrom(f.getType())) continue;
                if (f.getName().toUpperCase().contains("STABLE")) return f.get(null);
            }
            for (Class<?> nested : type.getDeclaredClasses()) {
                if (!nested.getSimpleName().toUpperCase().contains("STABLE")) continue;
                try {
                    return nested.getField("INSTANCE").get(null);
                } catch (Exception ignored) {
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /** Updates yt-dlp itself. Looked up by name so it works with either spelling of the update channel. */
    @PluginMethod
    public void update(final PluginCall call) {
        POOL.execute(() -> {
            try {
                ensureInit();
                YoutubeDL yt = YoutubeDL.getInstance();
                for (Method m : YoutubeDL.class.getMethods()) {
                    if (!m.getName().equals("updateYoutubeDL")) continue;
                    Class<?>[] types = m.getParameterTypes();
                    Object[] args = new Object[types.length];
                    boolean usable = types.length >= 1;
                    if (usable) args[0] = getContext().getApplicationContext();
                    for (int i = 1; usable && i < types.length; i++) {
                        args[i] = pickChannel(types[i]);
                        if (args[i] == null) usable = false;
                    }
                    if (!usable) continue;
                    Object result = m.invoke(yt, args);
                    JSObject ret = new JSObject();
                    ret.put("status", String.valueOf(result));
                    call.resolve(ret);
                    return;
                }
                call.reject("update is not available in this version of the library");
            } catch (Exception e) {
                call.reject(message(e));
            }
        });
    }
}
