package com.motionstudio.app.export

import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExportCancellationControllerTest {
    @Test
    fun onlyOneExportCanOwnTheNativeEngine() {
        val controller = ExportCancellationController()
        val first = controller.begin()
        assertNotNull(first)
        assertNull(controller.begin())
        controller.finish(first!!)
        val next = controller.begin()
        assertNotNull(next)
        controller.finish(next!!)
    }

    @Test
    fun backgroundCancellationIsVisibleToTheEncoderToken() {
        val controller = ExportCancellationController()
        val token = controller.begin()!!
        assertFalse(controller.isCancelled(token))
        assertTrue(controller.cancelActive())
        assertTrue(controller.isCancelled(token))
        controller.finish(token)
    }

    @Test
    fun cancellationIsIdempotentAndFinishingReleasesTheSlot() {
        val controller = ExportCancellationController()
        val token = controller.begin()!!
        assertTrue(controller.cancelActive())
        assertFalse(controller.cancelActive())
        controller.finish(token)
        val next = controller.begin()
        assertNotNull(next)
        controller.finish(next!!)
    }

    @Test
    fun aFinishedTokenCannotCancelANewerExport() {
        val controller = ExportCancellationController()
        val oldToken = controller.begin()!!
        controller.finish(oldToken)
        val newToken = controller.begin()!!
        assertFalse(controller.isCancelled(newToken))
        assertTrue(controller.cancelActive())
        assertTrue(controller.isCancelled(newToken))
        controller.finish(newToken)
    }

    @Test
    fun teardownCanWaitForTheEncoderCleanupSignal() {
        val controller = ExportCancellationController()
        val token = controller.begin()!!
        assertFalse(controller.awaitActiveCompletion(1))
        controller.finish(token)
        assertTrue(controller.awaitActiveCompletion(1))
    }
}
