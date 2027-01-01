package app.absentmotion

import androidx.compose.runtime.snapshots.Snapshot

internal fun <T> globalState(make: () -> T): T = Snapshot.global { Snapshot.withMutableSnapshot(make) }

internal fun <T> stateReadableFromOpenSnapshots(value: T) = globalState { androidx.compose.runtime.mutableStateOf(value) }
