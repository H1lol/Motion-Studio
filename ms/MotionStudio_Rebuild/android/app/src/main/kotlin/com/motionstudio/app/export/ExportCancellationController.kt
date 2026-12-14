package com.motionstudio.app.export

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/** One foreground native export at a time; Activity lifecycle can request a safe stop. */
class ExportCancellationController {
    class Token internal constructor(
        internal val sequence: Long,
        internal val cancelled: AtomicBoolean,
        internal val completed: CountDownLatch,
    )

    private val nextSequence = AtomicLong(0)
    private val active = AtomicReference<Token?>(null)

    fun begin(): Token? {
        val token = Token(nextSequence.incrementAndGet(), AtomicBoolean(false), CountDownLatch(1))
        return if (active.compareAndSet(null, token)) token else null
    }

    fun cancelActive(): Boolean {
        val token = active.get() ?: return false
        return token.cancelled.compareAndSet(false, true)
    }

    fun isCancelled(token: Token): Boolean = token.cancelled.get()

    /** Wait for the worker's finally/codec cleanup before nativeShutdown runs. */
    fun awaitActiveCompletion(timeoutMillis: Long): Boolean {
        val token = active.get() ?: return true
        return token.completed.await(timeoutMillis.coerceAtLeast(0), TimeUnit.MILLISECONDS)
    }

    fun finish(token: Token) {
        active.compareAndSet(token, null)
        token.completed.countDown()
    }
}
