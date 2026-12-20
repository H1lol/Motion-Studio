#include "ui_internal.hpp"
#include <map>
#include <memory>

namespace ms {
namespace ui {
namespace {

std::vector<uint8_t> base64_decode(const char* s) {
  static const int8_t table[256] = {
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 62, -1, -1, -1, 63,
      52, 53, 54, 55, 56, 57, 58, 59, 60, 61, -1, -1, -1, -1, -1, -1,
      -1,  0,  1,  2,  3,  4,  5,  6,  7,  8,  9, 10, 11, 12, 13, 14,
      15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, -1, -1, -1, -1, -1,
      -1, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
      41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
      -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1,
  };
  std::vector<uint8_t> out;
  if (!s) return out;
  uint32_t acc = 0;
  int bits = 0;
  for (const char* p = s; *p; ++p) {
    const int8_t v = table[static_cast<unsigned char>(*p)];
    if (v < 0) continue;
    acc = (acc << 6) | static_cast<uint32_t>(v);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push_back(static_cast<uint8_t>((acc >> bits) & 0xff));
    }
  }
  return out;
}

/** Halves an RGBA image with a 2x2 box average (or a 1x2 / 2x1 edge case). */
void halve(const uint8_t* src, int w, int h, std::vector<uint8_t>& dst, int& dw, int& dh) {
  dw = w > 1 ? w / 2 : 1;
  dh = h > 1 ? h / 2 : 1;
  dst.assign(static_cast<size_t>(dw) * dh * 4, 0);
  const int sx = w / dw >= 2 ? 2 : 1, sy = h / dh >= 2 ? 2 : 1;
  for (int y = 0; y < dh; ++y) {
    for (int x = 0; x < dw; ++x) {
      int r = 0, g = 0, b = 0, a = 0, n = 0;
      for (int j = 0; j < sy; ++j) {
        const int yy = std::min(h - 1, y * sy + j);
        for (int i = 0; i < sx; ++i) {
          const int xx = std::min(w - 1, x * sx + i);
          const uint8_t* p = src + (static_cast<size_t>(yy) * w + xx) * 4;
          r += p[0];
          g += p[1];
          b += p[2];
          a += p[3];
          ++n;
        }
      }
      uint8_t* q = dst.data() + (static_cast<size_t>(y) * dw + x) * 4;
      q[0] = static_cast<uint8_t>((r + n / 2) / n);
      q[1] = static_cast<uint8_t>((g + n / 2) / n);
      q[2] = static_cast<uint8_t>((b + n / 2) / n);
      q[3] = static_cast<uint8_t>((a + n / 2) / n);
    }
  }
}

std::shared_ptr<const UiImage> build_logo() {
  auto img = std::make_shared<UiImage>();
  img->width = kBrandLogoWidth;
  img->height = kBrandLogoHeight;
  img->rgba = base64_decode(kBrandLogoRgbaBase64);
  if (img->rgba.size() != static_cast<size_t>(img->width) * img->height * 4) {
    img->rgba.clear();
    img->width = img->height = 0;
    return img;
  }
  // Mip chain, so a 32 dp draw scales cleanly from the 128 px source.
  const uint8_t* prev = img->rgba.data();
  int pw = img->width, ph = img->height;
  while (pw > 1 || ph > 1) {
    UiImage::Mip m;
    halve(prev, pw, ph, m.rgba, m.w, m.h);
    prev = m.rgba.data();
    pw = m.w;
    ph = m.h;
    img->mips.push_back(std::move(m));
  }
  return img;
}

std::map<std::string, std::shared_ptr<const UiImage>>& image_cache() {
  static std::map<std::string, std::shared_ptr<const UiImage>> cache;
  return cache;
}

}  // namespace

std::shared_ptr<const UiImage> ui_image(const std::string& name) {
  auto& cache = image_cache();
  auto it = cache.find(name);
  if (it != cache.end()) return it->second;
  std::shared_ptr<const UiImage> img;
  if (name == "logo") img = build_logo();
  cache.emplace(name, img);
  return img;
}

void set_ui_image(const std::string& name, std::shared_ptr<const UiImage> img) {
  image_cache()[name] = std::move(img);
}

}  // namespace ui
}  // namespace ms
