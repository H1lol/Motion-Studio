export interface DocumentVisibilityAction {
  pausePlayback: boolean;
  cancelWebmRecording: boolean;
}

/** Backgrounding an editor must stop active transport and abort frame-driven recording. */
export function resolveDocumentVisibilityAction(
  hidden: boolean,
  isPlaying: boolean,
  isRecording: boolean,
): DocumentVisibilityAction {
  return {
    pausePlayback: hidden && isPlaying,
    cancelWebmRecording: hidden && isRecording,
  };
}
