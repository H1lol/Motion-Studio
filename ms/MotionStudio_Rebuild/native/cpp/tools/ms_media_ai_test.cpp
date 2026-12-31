// Regression tests for the media tools: image file I/O, background removal
// (cutout) and voice / music stem separation.
#include "ms_bg_remove.hpp"
#include "ms_beat.hpp"
#include "ms_ffmpeg_io.hpp"
#include "ms_image_io.hpp"
#include "ms_ui.hpp"
#include "ms_voice_separator.hpp"
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <string>
#include <vector>

using namespace ms;

static int g_failures = 0;
#define CHECK(cond, msg)                                        \
  do {                                                          \
    if (!(cond)) {                                              \
      std::printf("FAIL: %s (%s:%d)\n", msg, __FILE__, __LINE__); \
      ++g_failures;                                             \
    }                                                           \
  } while (0)

static std::string temp_path(const char* name) {
  const char* dir = std::getenv("TMPDIR");
  std::string base = (dir && *dir) ? dir : "/tmp";
  if (!base.empty() && base.back() == '/') base.pop_back();
  return base + "/ms_media_ai_" + name;
}

static std::vector<float> g_c, g_m;  // references for the separation test

static double correlation(const std::vector<float>& a, const std::vector<float>& b) {
  double ab = 0, aa = 0, bb = 0;
  const size_t n = std::min(a.size(), b.size());
  for (size_t i = 0; i < n; ++i) {
    ab += static_cast<double>(a[i]) * b[i];
    aa += static_cast<double>(a[i]) * a[i];
    bb += static_cast<double>(b[i]) * b[i];
  }
  return (aa > 1e-12 && bb > 1e-12) ? ab / std::sqrt(aa * bb) : 0.0;
}

static std::vector<float> channel(const StemAudio& a, int ch) {
  std::vector<float> out(a.samples.size() / static_cast<size_t>(a.channels));
  for (size_t i = 0; i < out.size(); ++i)
    out[i] = a.samples[i * static_cast<size_t>(a.channels) + static_cast<size_t>(ch)];
  return out;
}

static void test_cutout() {
  const int W = 96, H = 72;
  ImageBuffer img(W, H, PixelFormat::RGBA8, ColorSpace::sRGB);
  CHECK(img.valid(), "image allocated");
  const int bg[3] = {204, 209, 217};
  const int fg[3] = {200, 45, 30};
  const double cx = W * 0.5, cy = H * 0.5, radius = 20.0;
  for (int y = 0; y < H; ++y) {
    uint8_t* row = img.data() + static_cast<size_t>(y) * img.stride();
    for (int x = 0; x < W; ++x) {
      const double dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const bool inside = dx * dx + dy * dy <= radius * radius;
      const int noise = ((x * 7 + y * 13) % 7) - 3;  // small deterministic texture
      for (int c = 0; c < 3; ++c) {
        const int base = inside ? fg[c] : bg[c];
        row[x * 4 + c] = static_cast<uint8_t>(std::max(0, std::min(255, base + (inside ? 0 : noise))));
      }
      row[x * 4 + 3] = 255;
    }
  }
  // A background-coloured square in the middle of the subject: it is not
  // connected to the border, so it must stay opaque.
  for (int y = H / 2 - 3; y < H / 2 + 3; ++y)
    for (int x = W / 2 - 3; x < W / 2 + 3; ++x) {
      uint8_t* p = img.data() + static_cast<size_t>(y) * img.stride() + x * 4;
      p[0] = static_cast<uint8_t>(bg[0]);
      p[1] = static_cast<uint8_t>(bg[1]);
      p[2] = static_cast<uint8_t>(bg[2]);
    }

  ImageBuffer cut;
  Error e = remove_background(img, cut);
  CHECK(e.ok(), "remove_background succeeds");
  if (!e.ok()) return;
  CHECK(cut.width() == W && cut.height() == H, "cutout keeps the size");
  auto alpha_at = [&](int x, int y) {
    return cut.data()[static_cast<size_t>(y) * cut.stride() + static_cast<size_t>(x) * 4 + 3];
  };
  CHECK(alpha_at(0, 0) == 0, "corner background is transparent");
  CHECK(alpha_at(W - 1, H - 1) == 0, "far corner background is transparent");
  CHECK(alpha_at(W / 2, H / 2) == 255, "subject centre stays opaque");
  CHECK(alpha_at(static_cast<int>(cx) + 12, static_cast<int>(cy)) == 255,
        "subject pixel stays opaque");
  {
    // The inner background-coloured square is still part of the subject.
    const uint8_t a = cut.data()[static_cast<size_t>(H / 2) * cut.stride() +
                                 static_cast<size_t>(W / 2 - 5) * 4 + 3];
    CHECK(a == 255, "unconnected background colour inside the subject is kept");
  }
  {
    // Subject colour survives untouched.
    const uint8_t* p = cut.data() + static_cast<size_t>(H / 2) * cut.stride() +
                       static_cast<size_t>(W / 2 - 12) * 4;
    CHECK(p[0] == fg[0] && p[1] == fg[1] && p[2] == fg[2], "subject colour is unchanged");
  }

  // PNG round trip keeps the alpha channel.
  const std::string png = temp_path("cutout.png");
  CHECK(save_png_file(png, cut).ok(), "save cutout PNG");
  ImageBuffer back;
  CHECK(load_image_file(png, back).ok(), "load cutout PNG");
  if (back.valid()) {
    CHECK(back.width() == W && back.height() == H, "PNG size round trip");
    CHECK(back.data()[3] == 0, "PNG keeps transparent alpha");
    CHECK(back.data()[static_cast<size_t>(H / 2) * back.stride() +
                       static_cast<size_t>(W / 2) * 4 + 3] == 255,
          "PNG keeps opaque alpha");
  }
  std::remove(png.c_str());

  // An empty buffer is rejected, not crashed on.
  ImageBuffer empty, out;
  CHECK(!remove_background(empty, out).ok(), "empty image is rejected");
}

static void test_separation() {
  const int sr = 32000;
  const size_t n = 32000;
  g_c.resize(n);
  g_m.resize(n);
  StemAudio mix;
  mix.sample_rate = sr;
  mix.channels = 2;
  mix.samples.resize(n * 2);
  const double two_pi = 6.28318530717958647692;
  for (size_t i = 0; i < n; ++i) {
    const double t = static_cast<double>(i) / sr;
    g_c[i] = static_cast<float>(0.40 * std::sin(two_pi * 440.0 * t) +
                                0.18 * std::sin(two_pi * 880.0 * t));
    g_m[i] = static_cast<float>(0.30 * std::sin(two_pi * 220.0 * t) +
                                0.20 * std::sin(two_pi * 330.0 * t));
    mix.samples[i * 2] = g_c[i] + g_m[i];
    mix.samples[i * 2 + 1] = g_c[i] - g_m[i];
  }

  StemAudio vocals, instrumental;
  StemSeparationOptions opt;
  Error e = separate_stems(mix, vocals, instrumental, opt);
  CHECK(e.ok(), "separate_stems succeeds");
  if (!e.ok()) return;
  CHECK(vocals.channels == 2 && instrumental.channels == 2, "stems keep stereo");

  const std::vector<float> vl = channel(vocals, 0), vr = channel(vocals, 1);
  const std::vector<float> il = channel(instrumental, 0), ir = channel(instrumental, 1);
  const double vc = correlation(vl, g_c), vm = correlation(vl, g_m);
  const double im = correlation(il, g_m), ic = correlation(il, g_c);
  std::printf("stems: vocal~center %.3f vocal~music %.3f inst~music %.3f inst~center %.3f\n",
              vc, vm, im, ic);
  CHECK(vc > 0.85, "vocals stem follows the centre source");
  CHECK(std::fabs(vm) < 0.15, "vocals stem rejects the side-panned music");
  CHECK(im > 0.85, "instrumental stem follows the side-panned music");
  CHECK(std::fabs(ic) < 0.15, "instrumental stem rejects the centre source");
  CHECK(correlation(vl, vr) > 0.99, "centre source stays centred in the vocals stem");

  // The two stems add back to the input (perfect reconstruction).
  double worst = 0.0;
  for (size_t i = 0; i < mix.samples.size(); ++i)
    worst = std::max(worst, std::fabs(static_cast<double>(vocals.samples[i]) +
                                      instrumental.samples[i] - mix.samples[i]));
  CHECK(worst < 1e-4, "vocals + instrumental reconstruct the input");

  // Mono: no stereo cue, split must still be finite and add back to the input.
  StemAudio mono;
  mono.sample_rate = sr;
  mono.channels = 1;
  mono.samples.resize(n);
  for (size_t i = 0; i < n; ++i) mono.samples[i] = g_c[i] + g_m[i];
  StemAudio mv, mi;
  CHECK(separate_stems(mono, mv, mi, opt).ok(), "mono separation succeeds");
  if (mv.samples.size() == n && mi.samples.size() == n) {
    double energy = 0, voc_energy = 0;
    worst = 0.0;
    for (size_t i = 0; i < n; ++i) {
      CHECK(std::isfinite(mv.samples[i]) && std::isfinite(mi.samples[i]), "mono stem is finite");
      energy += static_cast<double>(mono.samples[i]) * mono.samples[i];
      voc_energy += static_cast<double>(mv.samples[i]) * mv.samples[i];
      worst = std::max(worst, std::fabs(static_cast<double>(mv.samples[i] + mi.samples[i] -
                                                           mono.samples[i])));
    }
    CHECK(worst < 1e-4, "mono stems reconstruct the input");
    CHECK(voc_energy > energy * 0.05 && voc_energy < energy * 1.20,
          "mono harmonic mask keeps a sensible share of the energy");
  }

  // WAV round trip + file wrapper writes both stems next to the input.
  const std::string wav = temp_path("mix.wav");
  CHECK(write_wav_file(wav, mix).ok(), "write mix WAV");
  StemAudio reread;
  CHECK(read_wav_file(wav, reread).ok(), "read mix WAV");
  CHECK(reread.sample_rate == sr && reread.channels == 2 && reread.samples.size() == mix.samples.size(),
        "WAV round trip shape");
  double werr = 0.0;
  for (size_t i = 0; i < std::min(reread.samples.size(), mix.samples.size()); ++i)
    werr = std::max(werr, std::fabs(static_cast<double>(reread.samples[i]) - mix.samples[i]));
  CHECK(werr < 2e-4, "WAV round trip samples");

  StemSeparationResult res;
  CHECK(separate_voice_file(wav, "", &res).ok(), "separate_voice_file succeeds");
  CHECK(res.channels == 2 && res.sample_rate == sr, "file result format");
  CHECK(std::fabs(res.seconds - 1.0) < 1e-3, "file result duration");
  CHECK(res.vocals_path.size() > 7 &&
            res.vocals_path.substr(res.vocals_path.size() - 11) == "_vocals.wav",
        "vocals stem name");
  CHECK(res.instrumental_path.size() > 17 &&
            res.instrumental_path.substr(res.instrumental_path.size() - 17) == "_instrumental.wav",
        "instrumental stem name");
  StemAudio fv, fi;
  CHECK(read_wav_file(res.vocals_path, fv).ok(), "vocals stem file is readable");
  CHECK(read_wav_file(res.instrumental_path, fi).ok(), "instrumental stem file is readable");
  std::remove(wav.c_str());
  std::remove(res.vocals_path.c_str());
  std::remove(res.instrumental_path.c_str());
}

static void test_image_rotation_crop() {
  // 4x1 strip: red, green, blue, blue.
  auto img = std::make_shared<ms::ui::UiImage>();
  img->width = 4;
  img->height = 1;
  img->rgba.resize(16);
  static const uint8_t kPx[4][3] = {{255, 0, 0}, {0, 255, 0}, {0, 0, 255}, {0, 0, 255}};
  for (int i = 0; i < 4; ++i) {
    img->rgba[i * 4 + 0] = kPx[i][0];
    img->rgba[i * 4 + 1] = kPx[i][1];
    img->rgba[i * 4 + 2] = kPx[i][2];
    img->rgba[i * 4 + 3] = 255;
  }
  ms::ui::set_ui_image("t_strip", img);

  // Turned 90 degrees clockwise inside a 20 x 8 box centred on a 20 x 20 frame:
  // the left (red) end goes to the top, the right (blue) end to the bottom.
  {
    ms::ui::DrawList dl;
    dl.image({0.f, 6.f, 20.f, 8.f}, "t_strip", 0.f, 1.f, 90.f);
    ImageBuffer target(20, 20, PixelFormat::RGBA8, ColorSpace::sRGB);
    target.clear(0.f, 0.f, 0.f, 1.f);
    ms::ui::render_software(dl, target);
    auto at = [&](int x, int y, int c) {
      return target.data()[static_cast<size_t>(y) * target.stride() + static_cast<size_t>(x) * 4 + c];
    };
    CHECK(at(10, 0, 0) > 150 && at(10, 0, 2) < 80, "rotated image top is the red end");
    CHECK(at(10, 19, 2) > 150 && at(10, 19, 0) < 80, "rotated image bottom is the blue end");
    CHECK(at(2, 10, 0) < 40 && at(2, 10, 2) < 40, "rotated image leaves the sides empty");
  }

  // Crop: uv 0.25 .. 0.75 shows the green .. blue part only.
  {
    ms::ui::DrawList dl;
    dl.image({0.f, 0.f, 20.f, 4.f}, "t_strip", 0.f, 1.f, 0.f, 0.25f, 0.f, 0.5f, 1.f);
    ImageBuffer target(20, 4, PixelFormat::RGBA8, ColorSpace::sRGB);
    target.clear(0.f, 0.f, 0.f, 1.f);
    ms::ui::render_software(dl, target);
    auto at = [&](int x, int y, int c) {
      return target.data()[static_cast<size_t>(y) * target.stride() + static_cast<size_t>(x) * 4 + c];
    };
    CHECK(at(6, 2, 1) > 150 && at(6, 2, 0) < 80 && at(6, 2, 2) < 80, "crop left sample is green");
    CHECK(at(14, 2, 2) > 150 && at(14, 2, 0) < 80, "crop right sample is blue");
    CHECK(at(0, 2, 0) < 140, "crop hides the red end");
  }
}

static void test_beats() {
  const int sr = 32000;
  const size_t n = static_cast<size_t>(sr) * 4;
  const double two_pi = 6.28318530717958647692;
  StemAudio clicks;
  clicks.sample_rate = sr;
  clicks.channels = 1;
  clicks.samples.assign(n, 0.f);
  // 120 BPM: a short decaying 900 Hz click every 0.5 s over a quiet 110 Hz hum.
  for (int k = 0; k < 8; ++k) {
    const size_t at = static_cast<size_t>(k * 0.5 * sr);
    for (size_t j = 0; j < static_cast<size_t>(sr / 33) && at + j < n; ++j) {
      const double t = static_cast<double>(j) / sr;
      clicks.samples[at + j] +=
          static_cast<float>(0.8 * std::exp(-t * 90.0) * std::sin(two_pi * 900.0 * t));
    }
  }
  for (size_t i = 0; i < n; ++i)
    clicks.samples[i] += static_cast<float>(0.02 * std::sin(two_pi * 110.0 * i / sr));

  BeatDetectResult res;
  Error e = detect_beats(clicks, &res);
  CHECK(e.ok(), "detect_beats finds the click track");
  std::printf("beats: bpm %.1f count %zu\n", res.bpm, res.beats.size());
  CHECK(std::fabs(res.bpm - 120.0) < 4.0, "120 BPM click track tempo");
  CHECK(res.beats.size() >= 7 && res.beats.size() <= 9, "beat count on a 4 s click track");
  double worst = 0.0;
  for (double b : res.beats) {
    const double k = std::round(b / 0.5);
    worst = std::max(worst, std::fabs(b - k * 0.5));
  }
  CHECK(worst < 0.05, "beats land on the clicks");

  StemAudio silent;
  silent.sample_rate = sr;
  silent.channels = 1;
  silent.samples.assign(n, 0.f);
  BeatDetectResult none;
  CHECK(!detect_beats(silent, &none).ok(), "silence has no beats");
}

static void test_compressed_formats() {
  if (!ffmpeg_available()) {
    std::printf("compressed formats: ffmpeg not available, skipped\n");
    return;
  }
  const int sr = 16000;
  const size_t n = 16000;
  const double two_pi = 6.28318530717958647692;
  const std::string wav = temp_path("fmt_mix.wav");
  {
    StemAudio mix;
    mix.sample_rate = sr;
    mix.channels = 2;
    mix.samples.resize(n * 2);
    for (size_t i = 0; i < n; ++i) {
      const double t = static_cast<double>(i) / sr;
      const float c = static_cast<float>(0.40 * std::sin(two_pi * 440.0 * t));
      const float m = static_cast<float>(0.30 * std::sin(two_pi * 220.0 * t));
      mix.samples[i * 2] = c + m;
      mix.samples[i * 2 + 1] = c - m;
    }
    CHECK(write_wav_file(wav, mix).ok(), "write format test WAV");
  }
  struct Fmt {
    const char* ext;
    const char* args;
  };
  static const Fmt kFmts[] = {{"flac", "-c:a flac"},
                              {"ogg", "-c:a libvorbis"},
                              {"mp3", "-c:a libmp3lame -b:a 128k"},
                              {"m4a", "-c:a aac -b:a 128k"}};
  for (const Fmt& f : kFmts) {
    const std::string out = temp_path((std::string("fmt_mix.") + f.ext).c_str());
    const std::string cmd = "ffmpeg -y -v error -i \"" + wav + "\" " + f.args + " \"" + out +
                            "\" 2>/dev/null";
    if (std::system(cmd.c_str()) != 0) {
      std::printf("compressed formats: no encoder for %s, skipped\n", f.ext);
      continue;
    }
    const std::string tag = std::string("format ") + f.ext;
    StemAudio dec;
    Error e = decode_audio_file(out, dec);
    CHECK(e.ok(), (tag + " decodes").c_str());
    if (e.ok()) CHECK(dec.sample_rate > 0 && dec.channels >= 1 && dec.samples.size() > 1000,
                      (tag + " has PCM").c_str());
    StemSeparationResult r;
    e = separate_voice_file(out, "", &r);
    CHECK(e.ok(), (tag + " stem split works").c_str());
    if (e.ok()) {
      StemAudio v;
      CHECK(read_wav_file(r.vocals_path, v).ok(), (tag + " vocals stem is a WAV").c_str());
      std::remove(r.vocals_path.c_str());
      std::remove(r.instrumental_path.c_str());
    }
    if (f.ext[0] == 'o') {  // beats from a compressed file too
      BeatDetectResult b;
      CHECK(detect_beats_file(out, &b).ok(), "beats detect from OGG");
      CHECK(b.beats.size() >= 1, "OGG beat list is not empty");
    }
    std::remove(out.c_str());
  }
  std::remove(wav.c_str());
}

int main() {
  test_cutout();
  test_separation();
  test_image_rotation_crop();
  test_beats();
  test_compressed_formats();
  if (g_failures == 0) {
    std::printf("ms_media_ai_test: all checks passed\n");
    return 0;
  }
  std::printf("ms_media_ai_test: %d check(s) failed\n", g_failures);
  return 1;
}
