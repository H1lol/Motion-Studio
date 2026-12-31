#pragma once
/**
 * Beat markers: finds the beat grid of an audio clip.
 *
 * The onset strength comes from the rise of the short-time energy envelope.
 * An autocorrelation of that envelope finds the beat period (tempo), a phase
 * scan over one period finds the first beat, and each predicted beat snaps to
 * a nearby onset peak when there is one. Works for WAV and for the compressed
 * formats the platform decoder reads (MP3, M4A, AAC, FLAC, OGG).
 */
#include "ms_error.hpp"
#include "ms_voice_separator.hpp"
#include <vector>

namespace ms {

struct BeatDetectOptions {
  float min_bpm = 60.f;       // slowest tempo searched
  float max_bpm = 200.f;      // fastest tempo searched
  float sensitivity = 1.35f;  // onset threshold, times the mean onset strength
  float snap_window = 0.12f;  // fraction of a beat period a beat may snap to an onset
};

struct BeatDetectResult {
  double bpm = 0.0;            // estimated tempo
  std::vector<double> beats;   // beat times in seconds, ascending
};

/** Marks the beats of decoded PCM (1 or 2 channels). */
Error detect_beats(const StemAudio& audio, BeatDetectResult* out,
                   const BeatDetectOptions& opt = BeatDetectOptions{});

/** Decodes `path` and marks its beats (see decode_audio_file). */
Error detect_beats_file(const std::string& path, BeatDetectResult* out,
                        const BeatDetectOptions& opt = BeatDetectOptions{});

}  // namespace ms
