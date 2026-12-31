#include "ms_beat.hpp"
#include <algorithm>
#include <cmath>
#include <cstdint>

namespace ms {

Error detect_beats(const StemAudio& in, BeatDetectResult* out, const BeatDetectOptions& opt) {
  if (out) *out = BeatDetectResult{};
  if (in.channels < 1 || in.channels > 2 || in.sample_rate <= 0)
    return Error::make(ErrorCode::InvalidArgument, "beat detection needs mono or stereo audio");
  const size_t n = in.samples.size() / static_cast<size_t>(in.channels);
  if (n < static_cast<size_t>(in.sample_rate) / 4)
    return Error::make(ErrorCode::InvalidArgument, "audio is too short for beat detection");

  const double sr = static_cast<double>(in.sample_rate);
  const double dur = static_cast<double>(n) / sr;
  const int step = std::max(1, in.sample_rate / 100);  // 10 ms frames
  const int win = step * 2;
  const size_t frames = n / static_cast<size_t>(step);
  if (frames < 8) return Error::make(ErrorCode::InvalidArgument, "audio is too short");
  const double dt = static_cast<double>(step) / sr;

  // Monophonic energy envelope (RMS per frame).
  std::vector<float> env(frames, 0.f);
  for (size_t f = 0; f < frames; ++f) {
    const size_t start = f * static_cast<size_t>(step);
    double sum = 0.0;
    for (int j = 0; j < win; ++j) {
      const size_t i = start + static_cast<size_t>(j);
      if (i >= n) break;
      float v = 0.f;
      for (int c = 0; c < in.channels; ++c) v += in.samples[i * static_cast<size_t>(in.channels) + c];
      v /= static_cast<float>(in.channels);
      sum += static_cast<double>(v) * v;
    }
    env[f] = static_cast<float>(std::sqrt(sum / std::max(1, std::min<int>(win, static_cast<int>(n - start)))));
  }

  // Onset strength: positive rise of the log energy, with the local mean removed.
  std::vector<float> onset(frames, 0.f);
  float prev = 0.f;
  for (size_t f = 0; f < frames; ++f) {
    const float cur = std::log1p(20.f * env[f]);
    onset[f] = std::max(0.f, cur - prev);
    prev = cur;
  }
  const int mean_w = std::max(3, static_cast<int>(std::lround(0.4 / dt)));
  {
    std::vector<float> out_onset(frames, 0.f);
    double run = 0.0;
    for (size_t f = 0; f < frames; ++f) {
      run += onset[f];
      if (f >= static_cast<size_t>(mean_w)) run -= onset[f - static_cast<size_t>(mean_w)];
      const double mean = run / static_cast<double>(std::min<size_t>(frames, f + 1));
      out_onset[f] = static_cast<float>(std::max(0.0, static_cast<double>(onset[f]) - mean));
    }
    onset.swap(out_onset);
  }
  float max_o = 0.f, sum_o = 0.f;
  for (float v : onset) {
    max_o = std::max(max_o, v);
    sum_o += v;
  }
  if (max_o <= 1e-6f) return Error::make(ErrorCode::InvalidArgument, "no beat found in the audio");
  const float mean_o = sum_o / static_cast<float>(frames);

  // Autocorrelation of the onset envelope over the searched tempo range.
  const int lag_min = std::max(2, static_cast<int>(std::ceil((60.0 / std::clamp(opt.max_bpm, 30.f, 300.f)) / dt)));
  const int lag_max = std::min<int>(static_cast<int>(frames) / 2,
                                    static_cast<int>(std::floor((60.0 / std::clamp(opt.min_bpm, 20.f, 300.f)) / dt)));
  if (lag_max <= lag_min) return Error::make(ErrorCode::InvalidArgument, "audio is too short for the tempo range");
  int best_lag = -1;
  double best_score = -1.0;
  for (int lag = lag_min; lag <= lag_max; ++lag) {
    double acc = 0.0;
    const size_t count = frames - static_cast<size_t>(lag);
    for (size_t f = 0; f + static_cast<size_t>(lag) < frames; ++f)
      acc += static_cast<double>(onset[f]) * onset[f + static_cast<size_t>(lag)];
    double score = acc / static_cast<double>(std::max<size_t>(1, count));
    // Mild preference for tempo near 120 BPM so half/double tempo do not win.
    const double bpm = 60.0 / (static_cast<double>(lag) * dt);
    const double d = (bpm - 120.0) / 50.0;
    score *= 0.85 + 0.15 * std::exp(-0.5 * d * d);
    if (score > best_score) {
      best_score = score;
      best_lag = lag;
    }
  }
  if (best_lag <= 0 || best_score <= 1e-9)
    return Error::make(ErrorCode::InvalidArgument, "no clear beat in the audio");

  const double period = static_cast<double>(best_lag) * dt;
  // Phase scan: offset in [0, period) whose grid hits the strongest onsets.
  int best_off = 0;
  double best_phase = -1.0;
  for (int off = 0; off < best_lag; ++off) {
    double s = 0.0;
    for (int k = 0;; ++k) {
      const size_t idx = static_cast<size_t>(off) + static_cast<size_t>(k) * static_cast<size_t>(best_lag);
      if (idx >= frames) break;
      s += onset[idx];
    }
    if (s > best_phase) {
      best_phase = s;
      best_off = off;
    }
  }

  // Beat times: the grid, snapped to a nearby onset peak when one is strong
  // enough. Beats that fall past the end of the audio are dropped.
  const float thr = std::min(max_o * 0.25f, std::max(mean_o * std::clamp(opt.sensitivity, 0.5f, 5.f), 1e-4f));
  const int snap = std::max(1, static_cast<int>(std::lround(static_cast<double>(best_lag) *
                                                            std::clamp(opt.snap_window, 0.f, 0.3f))));
  BeatDetectResult res;
  res.bpm = 60.0 / period;
  double last = -1.0;
  for (int k = 0;; ++k) {
    const long grid = static_cast<long>(best_off) + static_cast<long>(k) * best_lag;
    const double t = static_cast<double>(grid) * dt;
    if (t >= dur - 0.5 * dt) break;
    const long lo = std::max<long>(0, grid - snap);
    const long hi = std::min<long>(static_cast<long>(frames) - 1, grid + snap);
    long peak = -1;
    float peak_v = 0.f;
    for (long i = lo; i <= hi; ++i) {
      if (onset[static_cast<size_t>(i)] > peak_v) {
        peak_v = onset[static_cast<size_t>(i)];
        peak = i;
      }
    }
    double bt = (peak >= 0 && peak_v >= thr) ? static_cast<double>(peak) * dt : t;
    bt = std::clamp(bt, 0.0, dur);
    if (last < 0.0 || bt - last > period * 0.4) {
      res.beats.push_back(bt);
      last = bt;
    }
  }
  if (res.beats.empty()) return Error::make(ErrorCode::InvalidArgument, "no beat in range");
  if (out) *out = std::move(res);
  return Error::success();
}

Error detect_beats_file(const std::string& path, BeatDetectResult* out,
                        const BeatDetectOptions& opt) {
  StemAudio pcm;
  Error e = decode_audio_file(path, pcm, 600.0);
  if (!e.ok()) return e;
  return detect_beats(pcm, out, opt);
}

}  // namespace ms
