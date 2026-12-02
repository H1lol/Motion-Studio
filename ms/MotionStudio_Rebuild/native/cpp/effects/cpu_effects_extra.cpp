#include "ms_cpu_effects.hpp"
#include <algorithm>
#include <cmath>
#include <cstring>
#include <vector>

namespace ms {
namespace {

inline float luma709(float r, float g, float b) {
  return 0.2126f * r + 0.7152f * g + 0.0722f * b;
}

inline uint8_t to8(float v) {
  return static_cast<uint8_t>(std::clamp(v, 0.f, 1.f) * 255.f + 0.5f);
}

// Rec.709-ish chroma components (scaled, not full range).
inline void rgb_to_cbcr(float r, float g, float b, float& cb, float& cr) {
  cb = -0.1146f * r - 0.3854f * g + 0.5000f * b;
  cr =  0.5000f * r - 0.4542f * g - 0.0458f * b;
}

} // namespace

Error cpu_invert(const ImageBuffer& in, ImageBuffer& out) {
  if (!in.data()) return Error::make(ErrorCode::InvalidArgument, "empty");
  out.allocate(in.width(), in.height(), PixelFormat::RGBA8);
  const uint8_t* s = in.data();
  uint8_t* d = out.data();
  int n = in.width() * in.height();
  for (int i = 0; i < n; ++i) {
    d[0] = 255 - s[0]; d[1] = 255 - s[1]; d[2] = 255 - s[2]; d[3] = s[3];
    s += 4; d += 4;
  }
  return Error::success();
}

Error cpu_threshold(const ImageBuffer& in, ImageBuffer& out, float level) {
  if (!in.data()) return Error::make(ErrorCode::InvalidArgument, "empty");
  out.allocate(in.width(), in.height(), PixelFormat::RGBA8);
  level = std::clamp(level, 0.f, 1.f);
  const uint8_t* s = in.data();
  uint8_t* d = out.data();
  int n = in.width() * in.height();
  for (int i = 0; i < n; ++i) {
    float y = luma709(s[0] / 255.f, s[1] / 255.f, s[2] / 255.f);
    uint8_t v = y >= level ? 255 : 0;
    d[0] = d[1] = d[2] = v; d[3] = s[3];
    s += 4; d += 4;
  }
  return Error::success();
}

// Legacy thin wrapper kept for older projects that store chromakey_simple.
Error cpu_chromakey_simple(const ImageBuffer& in, ImageBuffer& out,
                           float kr, float kg, float kb, float tol) {
  return cpu_chromakey(in, out, kr, kg, kb, tol, 0.08f, 0.55f, 0.0f);
}

/**
 * Production-style chroma key on CPU.
 *
 * Key colour is measured in Cb/Cr so brightness shifts on the screen do not
 * punch holes in the subject. Softness feathers the matte; spill pulls residual
 * key colour toward neutral on the kept pixels so green/blue fringes die.
 * despill_balance 0 = green bias, 1 = blue bias, 0.5 = automatic from the key.
 */
Error cpu_chromakey(const ImageBuffer& in, ImageBuffer& out,
                    float kr, float kg, float kb,
                    float tolerance, float softness,
                    float spill, float despill_balance) {
  if (!in.data() || in.width() <= 0 || in.height() <= 0)
    return Error::make(ErrorCode::InvalidArgument, "empty");
  out.allocate(in.width(), in.height(), PixelFormat::RGBA8);
  if (!out.data()) return Error::make(ErrorCode::OutOfMemory, "alloc");

  tolerance = std::max(tolerance, 0.001f);
  softness  = std::max(softness, 0.f);
  spill     = std::clamp(spill, 0.f, 1.f);
  despill_balance = std::clamp(despill_balance, 0.f, 1.f);

  float key_cb = 0.f, key_cr = 0.f;
  rgb_to_cbcr(kr, kg, kb, key_cb, key_cr);

  // Auto despill axis: which channel dominated the key colour.
  const float key_max = std::max(kr, std::max(kg, kb));
  const float green_w = key_max > 1e-6f ? kg / key_max : 0.f;
  const float blue_w  = key_max > 1e-6f ? kb / key_max : 0.f;
  const float auto_blue = (green_w + blue_w) > 1e-6f
                              ? blue_w / (green_w + blue_w)
                              : 0.5f;
  const float blue_bias = despill_balance * 0.5f + auto_blue * 0.5f;

  const int n = in.width() * in.height();
  const uint8_t* s = in.data();
  uint8_t* d = out.data();

  const float outer = tolerance + softness;

  for (int i = 0; i < n; ++i) {
    const float r = s[0] / 255.f;
    const float g = s[1] / 255.f;
    const float b = s[2] / 255.f;
    const float src_a = s[3] / 255.f;

    float cb = 0.f, cr = 0.f;
    rgb_to_cbcr(r, g, b, cb, cr);
    const float dist = std::sqrt((cb - key_cb) * (cb - key_cb) +
                                 (cr - key_cr) * (cr - key_cr));

    // Matte: 0 = fully keyed out, 1 = fully kept.
    float matte;
    if (dist <= tolerance) {
      matte = 0.f;
    } else if (dist >= outer) {
      matte = 1.f;
    } else {
      // Smoothstep the transition band so the edge is not a hard ridge.
      const float t = (dist - tolerance) / std::max(softness, 1e-6f);
      matte = t * t * (3.f - 2.f * t);
    }

    float out_r = r, out_g = g, out_b = b;

    // Spill suppression on kept / partial pixels.
    if (spill > 0.f && matte > 0.f) {
      const float avg_rb = 0.5f * (r + b);
      const float avg_rg = 0.5f * (r + g);
      if (g > avg_rb) {
        const float killed = avg_rb + (g - avg_rb) * (1.f - spill * (1.f - blue_bias));
        out_g = g * (1.f - spill * matte) + killed * (spill * matte);
      }
      if (b > avg_rg) {
        const float killed = avg_rg + (b - avg_rg) * (1.f - spill * blue_bias);
        out_b = b * (1.f - spill * matte) + killed * (spill * matte);
      }
    }

    const float a = matte * src_a;
    d[0] = to8(out_r);
    d[1] = to8(out_g);
    d[2] = to8(out_b);
    d[3] = to8(a);
    s += 4; d += 4;
  }
  return Error::success();
}

/**
 * Unsharp mask: high-pass from a blurred copy, added back with amount.
 * Radius is in pixels; threshold skips micro-contrast so noise is not amplified.
 */
Error cpu_unsharp_mask(const ImageBuffer& in, ImageBuffer& out,
                       float amount, float radius, float threshold) {
  if (!in.data() || in.width() <= 0 || in.height() <= 0)
    return Error::make(ErrorCode::InvalidArgument, "empty");
  out.allocate(in.width(), in.height(), PixelFormat::RGBA8);
  if (!out.data()) return Error::make(ErrorCode::OutOfMemory, "alloc");

  amount = std::clamp(amount, 0.f, 4.f);
  radius = std::max(radius, 0.f);
  threshold = std::clamp(threshold, 0.f, 1.f);

  if (amount <= 0.f || radius <= 0.f) {
    std::memcpy(out.data(), in.data(),
                static_cast<size_t>(in.width()) * in.height() * 4);
    return Error::success();
  }

  ImageBuffer blurred;
  Error e = cpu_gaussian_blur(in, blurred, radius);
  if (!e.ok()) return e;

  const int n = in.width() * in.height();
  const uint8_t* s = in.data();
  const uint8_t* b = blurred.data();
  uint8_t* d = out.data();
  const float thr = threshold * 255.f;

  for (int i = 0; i < n; ++i) {
    for (int c = 0; c < 3; ++c) {
      const float diff = static_cast<float>(s[c]) - static_cast<float>(b[c]);
      if (std::fabs(diff) < thr) {
        d[c] = s[c];
      } else {
        d[c] = to8((s[c] + diff * amount) / 255.f);
      }
    }
    d[3] = s[3];
    s += 4; b += 4; d += 4;
  }
  return Error::success();
}

/**
 * Poster-edge: soft posterize combined with a light edge overlay.
 * Useful for motion-graphic stylisation without a full node graph.
 */
Error cpu_poster_edge(const ImageBuffer& in, ImageBuffer& out,
                      int levels, float edge_amount, float mix) {
  if (!in.data() || in.width() <= 0 || in.height() <= 0)
    return Error::make(ErrorCode::InvalidArgument, "empty");

  ImageBuffer poster;
  Error e = cpu_posterize(in, poster, levels);
  if (!e.ok()) return e;

  ImageBuffer edges;
  e = cpu_edge_detect(in, edges, std::max(edge_amount, 0.f));
  if (!e.ok()) return e;

  out.allocate(in.width(), in.height(), PixelFormat::RGBA8);
  if (!out.data()) return Error::make(ErrorCode::OutOfMemory, "alloc");

  mix = std::clamp(mix, 0.f, 1.f);
  const int n = in.width() * in.height();
  const uint8_t* src = in.data();
  const uint8_t* p = poster.data();
  const uint8_t* ed = edges.data();
  uint8_t* d = out.data();

  for (int i = 0; i < n; ++i) {
    const float edge = ed[0] / 255.f;
    for (int c = 0; c < 3; ++c) {
      float v = p[c] / 255.f * (1.f - edge * 0.85f);
      float blended = (1.f - mix) * (src[c] / 255.f) + mix * v;
      d[c] = to8(blended);
    }
    d[3] = src[3];
    src += 4; p += 4; ed += 4; d += 4;
  }
  return Error::success();
}

} // namespace ms
