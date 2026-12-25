package com.harmonystream.mobile.yt

import com.dokar.quickjs.QuickJs
import com.dokar.quickjs.evaluate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException

/** Runs yt-dlp's challenge-solver script. Called from Python (hs_ytdlp.py); keep the class and method names. */
object JsBridge {
    private const val PRELUDE = "var __out=[];var console={log:function(){__out.push(Array.prototype.join.call(arguments,' '))},error:function(){},warn:function(){}};\n"

    @JvmStatic
    fun run(script: String): String {
        val result = CompletableFuture<String>()
        // The solver parses YouTube's whole player script recursively, which needs far more stack than a normal thread has.
        Thread(null, {
            try {
                result.complete(runBlocking {
                    val js = QuickJs.create(Dispatchers.Unconfined)
                    try {
                        js.maxStackSize = 12L * 1024 * 1024
                        js.evaluate<String>("$PRELUDE$script\n;__out.join('\\n')")
                    } finally {
                        js.close()
                    }
                })
            } catch (e: Throwable) {
                result.completeExceptionally(e)
            }
        }, "quickjs", 16L * 1024 * 1024).start()
        try {
            return result.get()
        } catch (e: ExecutionException) {
            throw RuntimeException(e.cause?.message ?: "script failed", e.cause)
        }
    }
}
