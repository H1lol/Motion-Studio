#include "ms_bg_remove.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace ms {
namespace {

struct Rgb {
  float r = 0.f, g = 0.f, b = 0.f;
};

float dist2(const Rgb& a, const Rgb& b) {
  const float dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
  return dr * dr + dg * dg + db * db;
}

Rgb pixel_at(const ImageBuffer& img, int x, int y) {
  const uint8_t* p = img.data() + static_cast<size_t>(y) * img.stride() +
                     static_cast<size_t>(x) * 4;
  return {p[0] / 255.f, p[1] / 255.f, p[2] / 255.f};
}

/** Learns up to `k` background colours from the border band of the image. */
std::vector<Rgb> border_palette(const ImageBuffer& img, int band, int k) {
  const int W = img.width(), H = img.height();
  std::vector<Rgb> samples;
  const int step = std::max(1, std::min(W, H) / 128);
  auto add = [&](int x, int y) { samples.push_back(pixel_at(img, x, y)); };
  for (int y = 0; y < H; y += step) {
    const bool edge_row = y < band || y >= H - band;
    if (edge_row) {
      for (int x = 0; x < W; x += step) add(x, y);
    } else {
      for (int d = 0; d < band; d += std::max(1, step)) {
        add(std::min(d, W - 1), y);
        add(std::max(W - 1 - d, 0), y);
      }
    }
  }
  if (samples.empty()) return {};
  k = std::clamp(k, 1, static_cast<int>(samples.size()));

  // Deterministic k-means: centres start at evenly spaced samples.
  std::vector<Rgb> centres(static_cast<size_t>(k));
  for (int i = 0; i < k; ++i)
    centres[static_cast<size_t>(i)] = samples[static_cast<size_t>(i * samples.size() / k)];
  std::vector<int> owner(samples.size(), 0);
  for (int iter = 0; iter < 8; ++iter) {
    std::vector<Rgb> sum(static_cast<size_t>(k));
    std::vector<int> count(static_cast<size_t>(k), 0);
    for (size_t s = 0; s < samples.size(); ++s) {
      int best = 0;
      float bd = 1e30f;
      for (int c = 0; c < k; ++c) {
        const float d = dist2(samples[s], centres[static_cast<size_t>(c)]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      owner[s] = best;
      Rgb& acc = sum[static_cast<size_t>(best)];
      acc.r += samples[s].r;
      acc.g += samples[s].g;
      acc.b += samples[s].b;
      count[static_cast<size_t>(best)]++;
    }
    bool moved = false;
    for (int c = 0; c < k; ++c) {
      if (count[static_cast<size_t>(c)] == 0) continue;
      const float inv = 1.f / static_cast<float>(count[static_cast<size_t>(c)]);
      Rgb next{sum[static_cast<size_t>(c)].r * inv, sum[static_cast<size_t>(c)].g * inv,
               sum[static_cast<size_t>(c)].b * inv};
      if (dist2(next, centres[static_cast<size_t>(c)]) > 1e-12f) moved = true;
      centres[static_cast<size_t>(c)] = next;
    }
    if (!moved) break;
  }
  return centres;
}

}  // namespace

Error remove_background(const ImageBuffer& in, ImageBuffer& out,
                        const BgRemoveOptions& opt) {
  if (!in.valid()) return Error::make(ErrorCode::InvalidArgument, "empty image");
  if (in.format() != PixelFormat::RGBA8)
    return Error::make(ErrorCode::NotSupported, "background removal needs RGBA8");
  const int W = in.width(), H = in.height();
  const size_t n = static_cast<size_t>(W) * static_cast<size_t>(H);

  const int band = std::clamp(static_cast<int>(std::lround(std::min(W, H) * opt.border_fraction)),
                              1, std::max(1, std::min(W, H) / 4));
  const std::vector<Rgb> palette = border_palette(in, band, opt.clusters);
  if (palette.empty()) return Error::make(ErrorCode::InvalidArgument, "no border samples");

  const float tol = std::clamp(opt.tolerance, 0.01f, 1.0f);
  const float soft = std::clamp(opt.softness, 0.0f, tol * 0.9f);
  const float low = tol - soft;

  // Distance of every pixel to the nearest background colour (normalised so
  // that 0 = exact background colour and 1 = 1.0 in every channel).
  std::vector<float> alpha(n, 1.f);
  auto colour_dist = [&](size_t i) {
    const uint8_t* p = in.data() + (i / static_cast<size_t>(W)) * in.stride() +
                       (i % static_cast<size_t>(W)) * 4;
    const Rgb c{p[0] / 255.f, p[1] / 255.f, p[2] / 255.f};
    float best = 1e30f;
    for (const Rgb& bg : palette) best = std::min(best, dist2(c, bg));
    return std::sqrt(best);
  };

  // Flood fill: background candidates that touch the border through other
  // candidates are removed. Unconnected matching pixels inside the subject
  // stay opaque.
  std::vector<uint8_t> seen(n, 0);
  std::vector<size_t> stack;
  stack.reserve(n / 8 + 16);
  auto push_if_bg = [&](int x, int y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const size_t i = static_cast<size_t>(y) * static_cast<size_t>(W) + static_cast<size_t>(x);
    if (seen[i]) return;
    const float d = colour_dist(i);
    if (d > tol) return;
    seen[i] = 1;
    alpha[i] = soft > 1e-5f ? std::clamp((d - low) / soft, 0.f, 1.f) : 0.f;
    stack.push_back(i);
  };
  for (int x = 0; x < W; ++x) {
    push_if_bg(x, 0);
    push_if_bg(x, H - 1);
  }
  for (int y = 0; y < H; ++y) {
    push_if_bg(0, y);
    push_if_bg(W - 1, y);
  }
  while (!stack.empty()) {
    const size_t i = stack.back();
    stack.pop_back();
    const int x = static_cast<int>(i % static_cast<size_t>(W));
    const int y = static_cast<int>(i / static_cast<size_t>(W));
    push_if_bg(x - 1, y);
    push_if_bg(x + 1, y);
    push_if_bg(x, y - 1);
    push_if_bg(x, y + 1);
  }

  // Feather: separable box blur of the alpha matte. Zeros stay zero and ones
  // stay one away from the edge, so only the silhouette softens.
  const int r = std::clamp(opt.feather, 0, 12);
  if (r > 0) {
    std::vector<float> tmp(n, 0.f);
    const float inv = 1.f / static_cast<float>(2 * r + 1);
    for (int y = 0; y < H; ++y) {
      float sum = 0.f;
      for (int x = -r; x <= r; ++x) sum += alpha[static_cast<size_t>(y) * W + std::clamp(x, 0, W - 1)];
      for (int x = 0; x < W; ++x) {
        tmp[static_cast<size_t>(y) * W + x] = sum * inv;
        sum += alpha[static_cast<size_t>(y) * W + std::min(W - 1, x + r + 1)];
        sum -= alpha[static_cast<size_t>(y) * W + std::max(0, x - r)];
      }
    }
    for (int x = 0; x < W; ++x) {
      float sum = 0.f;
      for (int y = -r; y <= r; ++y) sum += tmp[static_cast<size_t>(std::clamp(y, 0, H - 1)) * W + x];
      for (int y = 0; y < H; ++y) {
        alpha[static_cast<size_t>(y) * W + x] = sum * inv;
        sum += tmp[static_cast<size_t>(std::min(H - 1, y + r + 1)) * W + x];
        sum -= tmp[static_cast<size_t>(std::max(0, y - r)) * W + x];
      }
    }
  }

  if (!out.allocate(W, H, PixelFormat::RGBA8, ColorSpace::sRGB))
    return Error::make(ErrorCode::OutOfMemory, "cutout buffer");
  for (int y = 0; y < H; ++y) {
    const uint8_t* src = in.data() + static_cast<size_t>(y) * in.stride();
    uint8_t* dst = out.data() + static_cast<size_t>(y) * out.stride();
    for (int x = 0; x < W; ++x) {
      const size_t i = static_cast<size_t>(y) * W + x;
      dst[x * 4 + 0] = src[x * 4 + 0];
      dst[x * 4 + 1] = src[x * 4 + 1];
      dst[x * 4 + 2] = src[x * 4 + 2];
      const float a = alpha[i] * (static_cast<float>(src[x * 4 + 3]) / 255.f);
      dst[x * 4 + 3] = static_cast<uint8_t>(std::lround(std::clamp(a, 0.f, 1.f) * 255.f));
    }
  }
  return Error::success();
}

}  // namespace ms
