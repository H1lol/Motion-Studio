#pragma once
/**
 * Voice / music separation (stem splitter) for audio clips.
 *
 * Two classic source-separation cues, no neural network:
 *  - Stereo placement: a lead vocal is almost always in the centre (L == R),
 *    while music spreads to the sides. The centre ratio per time-frequency bin
 *    picks the centre source.
 *  - Harmonic vs percussive: a median filter across time keeps steady tones
 *    (the voice), a median filter across frequency keeps drum hits and noise.
 *    Their ratio is a soft harmonic mask.
 * The two masks multiply into a vocal mask; the instrumental stem is
 * `original - vocals`, so the two stems always add back to the input.
 *
 * Mono clips have no stereo cue, so the harmonic mask alone drives the split
 * (vocals stem = harmonic part, instrumental = percussive part).
 */
#include "ms_error.hpp"
#include <string>
#include <vector>

namespace ms {

struct StemSeparationOptions {
  int fft_size = 2048;         // power of two, 512 .. 8192
  int hop = 512;               // samples between frames
  int median_radius = 7;       // frames / bins on each side of the median filter
  float center_threshold = 0.55f;  // centre ratio where a bin starts to count as centre
  float center_width = 0.30f;      // width of the ramp above the threshold
};

/** Interleaved float PCM, -1 .. 1. */
struct StemAudio {
  int sample_rate = 48000;
  int channels = 2;
  std::vector<float> samples;
};

/** Runs the separation on decoded PCM (1 or 2 channels). */
Error separate_stems(const StemAudio& in, StemAudio& vocals, StemAudio& instrumental,
                     const StemSeparationOptions& opt = StemSeparationOptions{});

/** Reads a RIFF/WAVE file (PCM 8/16/24/32, 32-bit float, extensible). */
Error read_wav_file(const std::string& path, StemAudio& out);

/**
 * Decodes an audio file into float PCM. WAV is read natively; MP3, M4A, AAC,
 * FLAC, OGG and other containers go through the platform decoder (MediaCodec
 * on Android, ffmpeg on the desktop). `max_seconds` caps the decoded length.
 */
Error decode_audio_file(const std::string& path, StemAudio& out, double max_seconds = 300.0);

/** Writes 16-bit PCM RIFF/WAVE. */
Error write_wav_file(const std::string& path, const StemAudio& in);

struct StemSeparationResult {
  int sample_rate = 0;
  int channels = 0;
  double seconds = 0.0;
  std::string vocals_path;
  std::string instrumental_path;
};

/**
 * Splits an audio file (WAV, MP3, M4A, AAC, FLAC, OGG) into
 * `<stem>_vocals.wav` and `<stem>_instrumental.wav` in `out_dir` (next to the
 * input when `out_dir` is empty).
 */
Error separate_voice_file(const std::string& input_path, const std::string& out_dir,
                          StemSeparationResult* result,
                          const StemSeparationOptions& opt = StemSeparationOptions{});

}  // namespace ms
