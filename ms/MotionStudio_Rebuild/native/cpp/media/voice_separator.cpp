#include "ms_voice_separator.hpp"
#include "ms_audio_playback.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <complex>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <iterator>
#include <vector>

namespace ms {
namespace {

using cfloat = std::complex<float>;
constexpr double kPi = 3.14159265358979323846;

uint16_t rd16(const uint8_t* p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }
uint32_t rd32(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
}
void wr16(std::vector<uint8_t>& out, uint16_t v) {
  out.push_back(static_cast<uint8_t>(v & 0xff));
  out.push_back(static_cast<uint8_t>((v >> 8) & 0xff));
}
void wr32(std::vector<uint8_t>& out, uint32_t v) {
  out.push_back(static_cast<uint8_t>(v & 0xff));
  out.push_back(static_cast<uint8_t>((v >> 8) & 0xff));
  out.push_back(static_cast<uint8_t>((v >> 16) & 0xff));
  out.push_back(static_cast<uint8_t>((v >> 24) & 0xff));
}

/** In-place radix-2 Cooley-Tukey FFT. `a.size()` must be a power of two. */
void fft(std::vector<cfloat>& a, bool inverse) {
  const size_t n = a.size();
  for (size_t i = 1, j = 0; i < n; ++i) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(a[i], a[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1) {
    const double ang = 2.0 * kPi / static_cast<double>(len) * (inverse ? 1.0 : -1.0);
    const cfloat wlen(static_cast<float>(std::cos(ang)), static_cast<float>(std::sin(ang)));
    for (size_t i = 0; i < n; i += len) {
      cfloat w(1.f, 0.f);
      const size_t half = len >> 1;
      for (size_t j = 0; j < half; ++j) {
        const cfloat u = a[i + j];
        const cfloat v = a[i + j + half] * w;
        a[i + j] = u + v;
        a[i + j + half] = u - v;
        w *= wlen;
      }
    }
  }
  if (inverse) {
    const float inv = 1.f / static_cast<float>(n);
    for (cfloat& x : a) x *= inv;
  }
}

int pow2_size(int want) {
  int n = 512;
  while (n < want && n < 8192) n <<= 1;
  return n;
}

std::string dir_name(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  return slash == std::string::npos ? std::string() : path.substr(0, slash);
}

std::string file_stem(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  const std::string base = slash == std::string::npos ? path : path.substr(slash + 1);
  const size_t dot = base.find_last_of('.');
  return (dot == std::string::npos || dot == 0) ? base : base.substr(0, dot);
}

/** Median of `n` values (n <= 31). */
float median_of(const float* src, int n) {
  std::array<float, 32> tmp{};
  const int cnt = std::clamp(n, 1, 32);
  for (int i = 0; i < cnt; ++i) tmp[static_cast<size_t>(i)] = src[i];
  const int mid = cnt / 2;
  std::nth_element(tmp.begin(), tmp.begin() + mid, tmp.begin() + cnt);
  return tmp[static_cast<size_t>(mid)];
}

}  // namespace

Error read_wav_file(const std::string& path, StemAudio& out) {
  std::ifstream f(path, std::ios::binary);
  if (!f) return Error::make(ErrorCode::FileNotFound, "cannot open WAV", path);
  const std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(f)),
                                   std::istreambuf_iterator<char>());
  if (bytes.size() < 44 || std::memcmp(bytes.data(), "RIFF", 4) != 0 ||
      std::memcmp(bytes.data() + 8, "WAVE", 4) != 0)
    return Error::make(ErrorCode::FileCorrupt, "not a RIFF/WAVE file", path);

  int format = 0, channels = 0, bits = 0, rate = 0;
  size_t data_off = 0, data_size = 0;
  size_t pos = 12;
  while (pos + 8 <= bytes.size()) {
    const uint8_t* hdr = bytes.data() + pos;
    const uint32_t size = rd32(hdr + 4);
    const size_t body = pos + 8;
    if (std::memcmp(hdr, "fmt ", 4) == 0 && size >= 16 && body + 16 <= bytes.size()) {
      const uint8_t* p = bytes.data() + body;
      format = rd16(p + 0);
      channels = rd16(p + 2);
      rate = static_cast<int>(rd32(p + 4));
      bits = rd16(p + 14);
      if (format == 0xFFFE && size >= 40 && body + 26 <= bytes.size())
        format = rd16(bytes.data() + body + 24);
    } else if (std::memcmp(hdr, "data", 4) == 0) {
      data_off = body;
      data_size = std::min<size_t>(size, bytes.size() - body);
    }
    pos = body + size + (size & 1u);
  }
  if (channels <= 0 || rate <= 0 || data_size == 0)
    return Error::make(ErrorCode::FileCorrupt, "WAV has no fmt/data chunk", path);
  const bool pcm = format == 1 && (bits == 8 || bits == 16 || bits == 24 || bits == 32);
  const bool flt = format == 3 && bits == 32;
  if (!pcm && !flt)
    return Error::make(ErrorCode::NotSupported, "WAV format is not PCM/float", path);

  const int in_ch = channels;
  const int out_ch = std::min(in_ch, 2);
  const int bytes_per = bits / 8;
  const size_t frame_bytes = static_cast<size_t>(bytes_per) * static_cast<size_t>(in_ch);
  if (frame_bytes == 0) return Error::make(ErrorCode::FileCorrupt, "bad WAV frame size", path);
  const size_t frames = data_size / frame_bytes;

  out.sample_rate = rate;
  out.channels = out_ch;
  out.samples.assign(frames * static_cast<size_t>(out_ch), 0.f);
  const uint8_t* p = bytes.data() + data_off;
  for (size_t i = 0; i < frames; ++i) {
    for (int c = 0; c < out_ch; ++c) {
      const uint8_t* s = p + i * frame_bytes + static_cast<size_t>(c) * bytes_per;
      float v = 0.f;
      if (flt) {
        float fv = 0.f;
        std::memcpy(&fv, s, 4);
        v = fv;
      } else if (bits == 8) {
        v = (static_cast<int>(s[0]) - 128) / 128.f;
      } else if (bits == 16) {
        v = static_cast<float>(static_cast<int16_t>(rd16(s))) / 32768.f;
      } else if (bits == 24) {
        int32_t x = static_cast<int32_t>(s[0]) | (static_cast<int32_t>(s[1]) << 8) |
                    (static_cast<int32_t>(s[2]) << 16);
        if (x & 0x800000) x |= ~0xffffff;
        v = static_cast<float>(x) / 8388608.f;
      } else {
        v = static_cast<float>(static_cast<int32_t>(rd32(s))) / 2147483648.f;
      }
      out.samples[i * static_cast<size_t>(out_ch) + static_cast<size_t>(c)] =
          std::clamp(v, -1.f, 1.f);
    }
  }
  return Error::success();
}

Error write_wav_file(const std::string& path, const StemAudio& in) {
  if (in.channels < 1 || in.channels > 2 || in.sample_rate <= 0)
    return Error::make(ErrorCode::InvalidArgument, "bad audio format");
  const size_t frames = in.samples.size() / static_cast<size_t>(in.channels);
  const size_t data_bytes = frames * static_cast<size_t>(in.channels) * 2;
  if (data_bytes > 0xffffffffull - 64)
    return Error::make(ErrorCode::InvalidArgument, "audio too long for WAV");
  std::vector<uint8_t> out;
  out.reserve(44 + data_bytes);
  out.insert(out.end(), {'R', 'I', 'F', 'F'});
  wr32(out, static_cast<uint32_t>(36 + data_bytes));
  out.insert(out.end(), {'W', 'A', 'V', 'E', 'f', 'm', 't', ' '});
  wr32(out, 16);
  wr16(out, 1);  // PCM
  wr16(out, static_cast<uint16_t>(in.channels));
  wr32(out, static_cast<uint32_t>(in.sample_rate));
  wr32(out, static_cast<uint32_t>(in.sample_rate) * static_cast<uint32_t>(in.channels) * 2);
  wr16(out, static_cast<uint16_t>(in.channels * 2));
  wr16(out, 16);
  out.insert(out.end(), {'d', 'a', 't', 'a'});
  wr32(out, static_cast<uint32_t>(data_bytes));
  for (float s : in.samples) {
    const float c = std::clamp(s, -1.f, 1.f);
    wr16(out, static_cast<uint16_t>(static_cast<int16_t>(std::lround(c * 32767.f))));
  }
  std::ofstream f(path, std::ios::binary);
  if (!f) return Error::make(ErrorCode::FilePermission, "cannot write WAV", path);
  f.write(reinterpret_cast<const char*>(out.data()), static_cast<std::streamsize>(out.size()));
  if (!f) return Error::make(ErrorCode::FilePermission, "WAV write failed", path);
  return Error::success();
}

Error decode_audio_file(const std::string& path, StemAudio& out, double max_seconds) {
  if (path.empty()) return Error::make(ErrorCode::InvalidArgument, "empty audio path");
  // Lower-cased extension of the file name.
  std::string ext;
  {
    const size_t slash = path.find_last_of("/\\");
    const size_t dot = path.find_last_of('.');
    if (dot != std::string::npos && (slash == std::string::npos || dot > slash)) ext = path.substr(dot);
    for (char& c : ext)
      if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  }
  // WAV is read natively (no ffmpeg / MediaCodec needed). A WAV that fails the
  // native reader still falls through to the platform decoder.
  if (ext == ".wav") {
    Error we = read_wav_file(path, out);
    if (we.ok()) return we;
  }
  // MP3, M4A, AAC, FLAC, OGG and anything else the platform decoder reads.
  AudioDecoderFFmpeg dec;
  Error e = dec.open(path, 48000, 2);
  if (!e.ok()) return e;
  const double cap = std::clamp(max_seconds, 0.5, 1800.0);
  e = dec.decode_all(cap);
  if (!e.ok()) return e;
  const AudioBuffer& pcm = dec.buffer();
  if (pcm.samples.empty() || pcm.channels <= 0 || pcm.sample_rate <= 0)
    return Error::make(ErrorCode::MediaDecodeFailed, "no audio samples", path);
  out.sample_rate = pcm.sample_rate;
  out.channels = std::min(pcm.channels, 2);
  out.samples.clear();
  if (pcm.channels <= 2) {
    out.samples = pcm.samples;
  } else {
    const size_t frames = pcm.samples.size() / static_cast<size_t>(pcm.channels);
    out.samples.resize(frames * static_cast<size_t>(out.channels));
    for (size_t i = 0; i < frames; ++i)
      for (int c = 0; c < out.channels; ++c)
        out.samples[i * static_cast<size_t>(out.channels) + static_cast<size_t>(c)] =
            pcm.samples[i * static_cast<size_t>(pcm.channels) + static_cast<size_t>(c)];
  }
  return Error::success();
}

Error separate_stems(const StemAudio& in, StemAudio& vocals, StemAudio& instrumental,
                     const StemSeparationOptions& opt) {
  if (in.channels != 1 && in.channels != 2)
    return Error::make(ErrorCode::InvalidArgument, "separation needs mono or stereo audio");
  if (in.sample_rate <= 0)
    return Error::make(ErrorCode::InvalidArgument, "bad sample rate");
  const size_t n = in.samples.size() / static_cast<size_t>(in.channels);
  vocals.sample_rate = in.sample_rate;
  vocals.channels = in.channels;
  instrumental.sample_rate = in.sample_rate;
  instrumental.channels = in.channels;
  vocals.samples.assign(n * static_cast<size_t>(in.channels), 0.f);
  instrumental.samples.assign(n * static_cast<size_t>(in.channels), 0.f);
  if (n == 0) return Error::success();

  const bool mono = in.channels == 1;
  std::vector<float> left(n), right(n);
  for (size_t i = 0; i < n; ++i) {
    left[i] = in.samples[i * static_cast<size_t>(in.channels)];
    right[i] = mono ? left[i] : in.samples[i * static_cast<size_t>(in.channels) + 1];
  }

  const int N = pow2_size(opt.fft_size);
  const int hop = std::clamp(opt.hop, 1, N);
  const int B = N / 2 + 1;
  const int radius = std::clamp(opt.median_radius, 1, 15);
  const size_t pad = static_cast<size_t>(N);
  const size_t total = n + 2 * pad;
  const size_t frames = total / static_cast<size_t>(hop) + 1;
  const float ct = std::clamp(opt.center_threshold, 0.f, 0.95f);
  const float cw = std::max(0.02f, opt.center_width);

  std::vector<float> window(static_cast<size_t>(N));
  for (int j = 0; j < N; ++j)
    window[static_cast<size_t>(j)] =
        0.5f - 0.5f * static_cast<float>(std::cos(2.0 * kPi * j / static_cast<double>(N)));

  std::vector<float> mag(frames * static_cast<size_t>(B), 0.f);
  std::vector<cfloat> fl(static_cast<size_t>(N)), fr(static_cast<size_t>(N));
  auto fill_frame = [&](std::vector<cfloat>& dst, const std::vector<float>& src, size_t f) {
    const long start = static_cast<long>(f * static_cast<size_t>(hop)) - static_cast<long>(pad);
    for (int j = 0; j < N; ++j) {
      const long idx = start + j;
      const float s = (idx >= 0 && static_cast<size_t>(idx) < n)
                          ? src[static_cast<size_t>(idx)] * window[static_cast<size_t>(j)]
                          : 0.f;
      dst[static_cast<size_t>(j)] = cfloat(s, 0.f);
    }
  };

  // Pass 1: spectrum magnitude of the centre (mono sum) per frame and bin.
  for (size_t f = 0; f < frames; ++f) {
    fill_frame(fl, left, f);
    if (!mono) fill_frame(fr, right, f);
    fft(fl, false);
    if (!mono) fft(fr, false);
    float* row = mag.data() + f * static_cast<size_t>(B);
    for (int b = 0; b < B; ++b) {
      const cfloat c = mono ? fl[static_cast<size_t>(b)]
                            : 0.5f * (fl[static_cast<size_t>(b)] + fr[static_cast<size_t>(b)]);
      row[b] = std::abs(c);
    }
  }

  // Harmonic estimate: median across the `radius` frames on each side, per bin.
  std::vector<float> harm(frames * static_cast<size_t>(B), 0.f);
  {
    std::vector<float> col(frames);
    std::vector<float> win(static_cast<size_t>(2 * radius + 1));
    for (int b = 0; b < B; ++b) {
      for (size_t f = 0; f < frames; ++f) col[f] = mag[f * static_cast<size_t>(B) + b];
      for (size_t f = 0; f < frames; ++f) {
        const size_t lo = f >= static_cast<size_t>(radius) ? f - static_cast<size_t>(radius) : 0;
        const size_t hi = std::min(frames - 1, f + static_cast<size_t>(radius));
        int cnt = 0;
        for (size_t k = lo; k <= hi; ++k) win[static_cast<size_t>(cnt++)] = col[k];
        harm[f * static_cast<size_t>(B) + b] = median_of(win.data(), cnt);
      }
    }
  }

  // Percussive estimate: median across neighbouring bins of each frame. The
  // harmonic and percussive magnitudes become a soft harmonic mask, stored
  // back into `mag` (the frame's magnitude is no longer needed afterwards).
  {
    std::vector<float> row(static_cast<size_t>(B)), win(static_cast<size_t>(2 * radius + 1));
    for (size_t f = 0; f < frames; ++f) {
      const float* src = mag.data() + f * static_cast<size_t>(B);
      std::copy(src, src + B, row.begin());
      float* dst = mag.data() + f * static_cast<size_t>(B);
      for (int b = 0; b < B; ++b) {
        const int lo = std::max(0, b - radius);
        const int hi = std::min(B - 1, b + radius);
        int cnt = 0;
        for (int k = lo; k <= hi; ++k) win[static_cast<size_t>(cnt++)] = row[static_cast<size_t>(k)];
        const float p = median_of(win.data(), cnt);
        const float h = harm[f * static_cast<size_t>(B) + b];
        const float h2 = h * h;
        const float p2 = p * p;
        dst[b] = (h2 + p2) > 1e-12f ? h2 / (h2 + p2) : 0.f;
      }
    }
  }
  harm.clear();
  harm.shrink_to_fit();

  // Pass 2: apply the vocal mask (centre ratio x harmonic mask) and overlap-add.
  std::vector<float> acc_l(total, 0.f), acc_r(total, 0.f), norm(total, 0.f);
  for (size_t f = 0; f < frames; ++f) {
    fill_frame(fl, left, f);
    fill_frame(fr, right, f);
    fft(fl, false);
    fft(fr, false);
    const float* hrow = mag.data() + f * static_cast<size_t>(B);
    for (int b = 0; b < B; ++b) {
      const float h = hrow[b];
      float mask = h;
      if (!mono) {
        // Centre ratio before the bins are scaled: a centred source has L == R.
        const float c = std::abs(0.5f * (fl[static_cast<size_t>(b)] + fr[static_cast<size_t>(b)]));
        const float s = std::abs(0.5f * (fl[static_cast<size_t>(b)] - fr[static_cast<size_t>(b)]));
        const float sim = c / (c + s + 1e-9f);
        const float cm = std::clamp((sim - ct) / cw, 0.f, 1.f);
        mask = cm * (0.25f + 0.75f * h);
      }
      mask = std::clamp(mask, 0.f, 1.f);
      fl[static_cast<size_t>(b)] *= mask;
      if (!mono) fr[static_cast<size_t>(b)] *= mask;
      // The mask is real, so the negative-frequency mirror gets the same gain;
      // without this the inverse FFT sees a non-Hermitian spectrum and the
      // real part picks up phase junk.
      if (b > 0 && b < N / 2) {
        fl[static_cast<size_t>(N - b)] *= mask;
        if (!mono) fr[static_cast<size_t>(N - b)] *= mask;
      }
    }
    fft(fl, true);
    if (!mono) fft(fr, true);
    const long start = static_cast<long>(f * static_cast<size_t>(hop)) - static_cast<long>(pad);
    for (int j = 0; j < N; ++j) {
      const long idx = start + j;
      if (idx < 0 || static_cast<size_t>(idx) >= total) continue;
      const size_t i = static_cast<size_t>(idx);
      const float w = window[static_cast<size_t>(j)];
      acc_l[i] += fl[static_cast<size_t>(j)].real() * w;
      if (!mono) acc_r[i] += fr[static_cast<size_t>(j)].real() * w;
      norm[i] += w * w;
    }
  }

  // Frames are placed at their real signal index (frame start is negative
  // until the first window reaches sample 0), so sample i is read at i.
  for (size_t i = 0; i < n; ++i) {
    const size_t k = i;
    const float nv = norm[k] > 1e-6f ? 1.f / norm[k] : 0.f;
    const float vl = std::clamp(acc_l[k] * nv, -1.f, 1.f);
    if (mono) {
      vocals.samples[i] = vl;
      instrumental.samples[i] = std::clamp(in.samples[i] - vl, -1.f, 1.f);
    } else {
      const float vr = std::clamp(acc_r[k] * nv, -1.f, 1.f);
      const size_t si = i * 2;
      vocals.samples[si] = vl;
      vocals.samples[si + 1] = vr;
      instrumental.samples[si] = std::clamp(in.samples[si] - vl, -1.f, 1.f);
      instrumental.samples[si + 1] = std::clamp(in.samples[si + 1] - vr, -1.f, 1.f);
    }
  }
  return Error::success();
}

Error separate_voice_file(const std::string& input_path, const std::string& out_dir,
                          StemSeparationResult* result, const StemSeparationOptions& opt) {
  StemAudio in;
  // Native WAV read, or the platform decoder for MP3 / M4A / AAC / FLAC / OGG.
  Error e = decode_audio_file(input_path, in, 300.0);
  if (!e.ok()) return e;
  StemAudio vocals, instrumental;
  e = separate_stems(in, vocals, instrumental, opt);
  if (!e.ok()) return e;
  const std::string dir = out_dir.empty() ? dir_name(input_path) : out_dir;
  const std::string stem = file_stem(input_path);
  const std::string sep = dir.empty() ? std::string() : dir + "/";
  const std::string vpath = sep + stem + "_vocals.wav";
  const std::string ipath = sep + stem + "_instrumental.wav";
  e = write_wav_file(vpath, vocals);
  if (!e.ok()) return e;
  e = write_wav_file(ipath, instrumental);
  if (!e.ok()) return e;
  if (result) {
    result->sample_rate = in.sample_rate;
    result->channels = in.channels;
    const size_t frames = in.samples.size() / static_cast<size_t>(in.channels);
    result->seconds = static_cast<double>(frames) / static_cast<double>(in.sample_rate);
    result->vocals_path = vpath;
    result->instrumental_path = ipath;
  }
  return Error::success();
}

}  // namespace ms
