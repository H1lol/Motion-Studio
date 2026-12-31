#include "ms_ui.hpp"
#include <algorithm>
#include <cmath>

namespace ms {
namespace ui {
namespace {

inline float clamp01(float v) { return v < 0.f ? 0.f : (v > 1.f ? 1.f : v); }

inline void blend(uint8_t* p, float r, float g, float b, float cov) {
  if (cov <= 0.f) return;
  if (cov >= 1.f) {
    // Fully opaque pixel: the over-operator reduces to the source colour. Same
    // rounding as the general path, without the divisions and alpha reads.
    p[0] = static_cast<uint8_t>(std::lround(clamp01(r) * 255.f));
    p[1] = static_cast<uint8_t>(std::lround(clamp01(g) * 255.f));
    p[2] = static_cast<uint8_t>(std::lround(clamp01(b) * 255.f));
    p[3] = 255;
    return;
  }
  const float da = p[3] / 255.f;
  const float oa = cov + da * (1.f - cov);
  if (oa <= 0.f) return;
  auto ch = [&](int i, float s) {
    const float d = p[i] / 255.f;
    float o = (s * cov + d * da * (1.f - cov)) / oa;
    o = o < 0.f ? 0.f : (o > 1.f ? 1.f : o);
    p[i] = static_cast<uint8_t>(std::lround(o * 255.f));
  };
  ch(0, r);
  ch(1, g);
  ch(2, b);
  p[3] = static_cast<uint8_t>(std::lround(clamp01(oa) * 255.f));
}

/** Signed distance to a rounded box centred at the origin. */
inline float sd_round_box(float px, float py, float hw, float hh, float r) {
  r = std::min(r, std::min(hw, hh));
  const float qx = std::fabs(px) - (hw - r);
  const float qy = std::fabs(py) - (hh - r);
  const float ax = std::max(qx, 0.f), ay = std::max(qy, 0.f);
  return std::sqrt(ax * ax + ay * ay) + std::min(std::max(qx, qy), 0.f) - r;
}

struct Target {
  ImageBuffer& img;
  int iw = 0, ih = 0;
  size_t stride = 0;
  Rect clip{};

  uint8_t* px(int x, int y) {
    return img.data() + static_cast<size_t>(y) * stride + static_cast<size_t>(x) * 4;
  }
  bool visible(int x, int y) const {
    return x >= 0 && y >= 0 && x < iw && y < ih && clip.contains(x + 0.5f, y + 0.5f);
  }
  void bounds(Rect r, int& x0, int& y0, int& x1, int& y1) const {
    const float l = std::max(r.x, clip.x), t = std::max(r.y, clip.y);
    const float rr = std::min(r.right(), clip.right()), bb = std::min(r.bottom(), clip.bottom());
    x0 = std::max(0, static_cast<int>(std::floor(l)));
    y0 = std::max(0, static_cast<int>(std::floor(t)));
    x1 = std::min(iw, static_cast<int>(std::ceil(rr)));
    y1 = std::min(ih, static_cast<int>(std::ceil(bb)));
  }
};

void paint_rect(const DrawCmd& c, Target& tg) {
  int x0, y0, x1, y1;
  tg.bounds(c.rect, x0, y0, x1, y1);
  for (int y = y0; y < y1; ++y)
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, c.colour.a);
    }
}

// `gradient`: 0 = flat fill, 1 = left to right, 2 = top to bottom.
void paint_round_rect(const DrawCmd& c, Target& tg, int gradient) {
  int x0, y0, x1, y1;
  tg.bounds(c.rect, x0, y0, x1, y1);
  const float hw = c.rect.w * 0.5f, hh = c.rect.h * 0.5f;
  const float cx = c.rect.cx(), cy = c.rect.cy();
  const float inv_w = c.rect.w > 0.f ? 1.f / c.rect.w : 0.f;
  const float inv_h = c.rect.h > 0.f ? 1.f / c.rect.h : 0.f;
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      const float sd = sd_round_box(x + 0.5f - cx, y + 0.5f - cy, hw, hh, c.radius);
      const float cov = clamp01(0.5f - sd);
      if (cov <= 0.f) continue;
      if (gradient != 0) {
        const float t = gradient == 1 ? clamp01((x + 0.5f - c.rect.x) * inv_w)
                                      : clamp01((y + 0.5f - c.rect.y) * inv_h);
        blend(tg.px(x, y), c.colour.r + (c.colour2.r - c.colour.r) * t,
              c.colour.g + (c.colour2.g - c.colour.g) * t,
              c.colour.b + (c.colour2.b - c.colour.b) * t, cov * c.colour.a);
      } else {
        blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, cov * c.colour.a);
      }
    }
  }
}

void paint_round_rect_stroke(const DrawCmd& c, Target& tg) {
  int x0, y0, x1, y1;
  tg.bounds(c.rect.inset(-c.stroke), x0, y0, x1, y1);
  const float hw = c.rect.w * 0.5f, hh = c.rect.h * 0.5f;
  const float cx = c.rect.cx(), cy = c.rect.cy();
  const float half = std::max(0.5f, c.stroke) * 0.5f;
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      const float sd = sd_round_box(x + 0.5f - cx, y + 0.5f - cy, hw, hh, c.radius);
      const float d = std::fabs(sd + half) - half;
      const float cov = clamp01(0.5f - d);
      if (cov <= 0.f) continue;
      blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, cov * c.colour.a);
    }
  }
}

void paint_circle(const DrawCmd& c, Target& tg) {
  int x0, y0, x1, y1;
  tg.bounds(c.rect, x0, y0, x1, y1);
  const float cx = c.rect.cx(), cy = c.rect.cy();
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      const float dx = x + 0.5f - cx, dy = y + 0.5f - cy;
      const float cov = clamp01(0.5f - (std::sqrt(dx * dx + dy * dy) - c.radius));
      if (cov <= 0.f) continue;
      blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, cov * c.colour.a);
    }
  }
}

void paint_ring(const DrawCmd& c, Target& tg) {
  int x0, y0, x1, y1;
  tg.bounds(c.rect.inset(-c.stroke), x0, y0, x1, y1);
  const float cx = c.rect.cx(), cy = c.rect.cy();
  const float half = std::max(0.5f, c.stroke) * 0.5f;
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      const float dx = x + 0.5f - cx, dy = y + 0.5f - cy;
      const float d = std::fabs(std::sqrt(dx * dx + dy * dy) - c.radius) - half;
      const float cov = clamp01(0.5f - d);
      if (cov <= 0.f) continue;
      blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, cov * c.colour.a);
    }
  }
}

void paint_line(const DrawCmd& c, Target& tg) {
  const float half = std::max(0.5f, c.stroke) * 0.5f;
  const Rect box{std::min(c.ax, c.bx) - half - 1.f, std::min(c.ay, c.by) - half - 1.f,
                 std::fabs(c.bx - c.ax) + 2.f * half + 2.f,
                 std::fabs(c.by - c.ay) + 2.f * half + 2.f};
  int x0, y0, x1, y1;
  tg.bounds(box, x0, y0, x1, y1);
  const float vx = c.bx - c.ax, vy = c.by - c.ay;
  const float len2 = std::max(1e-6f, vx * vx + vy * vy);
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      const float px = x + 0.5f - c.ax, py = y + 0.5f - c.ay;
      const float t = clamp01((px * vx + py * vy) / len2);
      const float dx = px - vx * t, dy = py - vy * t;
      const float cov = clamp01(0.5f - (std::sqrt(dx * dx + dy * dy) - half));
      if (cov <= 0.f) continue;
      blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, cov * c.colour.a);
    }
  }
}

void paint_glow(const DrawCmd& c, Target& tg) {
  int x0, y0, x1, y1;
  tg.bounds(c.rect, x0, y0, x1, y1);
  const float cx = c.rect.cx(), cy = c.rect.cy();
  const float r = std::max(1.f, c.radius);
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      const float dx = x + 0.5f - cx, dy = y + 0.5f - cy;
      const float d = std::sqrt(dx * dx + dy * dy);
      if (d >= r) continue;
      const float t = 1.f - d / r;
      blend(tg.px(x, y), c.colour.r, c.colour.g, c.colour.b, c.colour.a * t * t);
    }
  }
}

void paint_text(const DrawCmd& c, Target& tg) {
  const std::string path = font_path(c.font);
  if (path.empty() || c.text.empty()) return;
  TextStyle st;
  st.font_path = path;
  st.size = std::max(1.f, c.size);
  st.r = c.colour.r;
  st.g = c.colour.g;
  st.b = c.colour.b;
  st.a = c.colour.a;
  st.align = c.align == Align::Center ? TextAlign::Center
             : (c.align == Align::Right ? TextAlign::Right : TextAlign::Left);
  st.anchor = c.anchor;
  st.line_spacing = std::max(0.4f, c.line_spacing);
  st.tracking = c.tracking;
  st.box_width = c.box_width;

  TextMetrics m;
  if (!measure_text(st, c.text, m)) return;
  const float block_w = c.box_width > 0.f ? c.box_width : m.width;
  float tw_f = 1.f, ox = c.rect.x;
  if (c.align == Align::Center) {
    tw_f = std::max(1.f, std::ceil(c.rect.w));
  } else {
    tw_f = std::ceil(block_w) + 1.f;
    if (c.align == Align::Right) ox = c.rect.right() - block_w;
  }
  const float th_f = std::max(1.f, std::ceil(c.rect.h > 0.f ? c.rect.h : m.height));
  const int tw = static_cast<int>(tw_f), th = static_cast<int>(th_f);

  ImageBuffer tile;
  if (!tile.allocate(tw, th, PixelFormat::RGBA8)) return;
  tile.clear(0.f, 0.f, 0.f, 0.f);
  if (!render_text(tile, tw, th, st, c.text, 1.0).ok()) return;

  const int oxi = static_cast<int>(std::floor(ox));
  const int oyi = static_cast<int>(std::floor(c.rect.y));
  const uint8_t* td = tile.data();
  const size_t ts = tile.stride();
  for (int y = 0; y < th; ++y) {
    const int dy = oyi + y;
    if (dy < 0 || dy >= tg.ih) continue;
    const uint8_t* row = td + static_cast<size_t>(y) * ts;
    for (int x = 0; x < tw; ++x) {
      const int dx = oxi + x;
      if (!tg.visible(dx, dy)) continue;
      const uint8_t* s = row + static_cast<size_t>(x) * 4;
      if (s[3] == 0) continue;
      blend(tg.px(dx, dy), s[0] / 255.f, s[1] / 255.f, s[2] / 255.f, s[3] / 255.f);
    }
  }
}

void paint_image(const DrawCmd& c, Target& tg) {
  const std::shared_ptr<const UiImage> img = ui_image(c.image);
  if (!img || img->width <= 0 || img->height <= 0 || c.rect.w <= 0.f || c.rect.h <= 0.f) return;
  const float hw = c.rect.w * 0.5f, hh = c.rect.h * 0.5f;
  const float cx = c.rect.cx(), cy = c.rect.cy();
  const float opacity = c.colour.a;
  const float uvx = std::clamp(c.uv_x, 0.f, 1.f), uvy = std::clamp(c.uv_y, 0.f, 1.f);
  const float uvw = std::clamp(c.uv_w, 0.001f, 1.f - uvx);
  const float uvh = std::clamp(c.uv_h, 0.001f, 1.f - uvy);
  const bool rotated = std::fabs(c.rotation) > 1e-3f;
  const bool cropped = uvx > 1e-4f || uvy > 1e-4f || uvw < 1.f - 1e-4f || uvh < 1.f - 1e-4f;

  // Pick the largest mip that still covers the on-screen size (plain full
  // images only; rotated or cropped draws sample level 0).
  int mw = img->width, mh = img->height;
  const uint8_t* sp = img->rgba.data();
  if (!rotated && !cropped) {
    for (const UiImage::Mip& m : img->mips) {
      if (m.w < c.rect.w || m.h < c.rect.h) break;
      mw = m.w;
      mh = m.h;
      sp = m.rgba.data();
    }
  }

  // Bounds of the (rotated) quad on screen.
  Rect box = c.rect;
  float cs = 1.f, sn = 0.f;
  if (rotated) {
    const float rad = c.rotation * 3.14159265358979f / 180.f;
    cs = std::cos(rad);
    sn = std::sin(rad);
    const float ew = std::fabs(hw * cs) + std::fabs(hh * sn);
    const float eh = std::fabs(hw * sn) + std::fabs(hh * cs);
    box = {cx - ew, cy - eh, ew * 2.f, eh * 2.f};
  }
  int x0, y0, x1, y1;
  tg.bounds(box, x0, y0, x1, y1);
  for (int y = y0; y < y1; ++y) {
    for (int x = x0; x < x1; ++x) {
      if (!tg.visible(x, y)) continue;
      float lx = x + 0.5f - cx, ly = y + 0.5f - cy;
      if (rotated) {
        // Inverse of the clockwise screen rotation (y points down).
        const float rx = lx * cs + ly * sn;
        const float ry = -lx * sn + ly * cs;
        lx = rx;
        ly = ry;
      }
      if (std::fabs(lx) >= hw || std::fabs(ly) >= hh) continue;
      const float cov = clamp01(0.5f - sd_round_box(lx, ly, hw, hh, c.radius));
      if (cov <= 0.f) continue;
      // Position inside the visible source rectangle -> source pixel.
      const float nx = (lx + hw) / c.rect.w;
      const float ny = (ly + hh) / c.rect.h;
      const float u = std::min(std::max((uvx + nx * uvw) * mw - 0.5f, 0.f), static_cast<float>(mw - 1));
      const float v = std::min(std::max((uvy + ny * uvh) * mh - 0.5f, 0.f), static_cast<float>(mh - 1));
      const int ux = static_cast<int>(u), vy = static_cast<int>(v);
      const int ux1 = std::min(ux + 1, mw - 1), vy1 = std::min(vy + 1, mh - 1);
      const float fx = u - ux, fy = v - vy;
      const uint8_t* p00 = sp + (static_cast<size_t>(vy) * mw + ux) * 4;
      const uint8_t* p10 = sp + (static_cast<size_t>(vy) * mw + ux1) * 4;
      const uint8_t* p01 = sp + (static_cast<size_t>(vy1) * mw + ux) * 4;
      const uint8_t* p11 = sp + (static_cast<size_t>(vy1) * mw + ux1) * 4;
      float rgba[4];
      for (int k = 0; k < 4; ++k) {
        const float top = p00[k] + (p10[k] - p00[k]) * fx;
        const float bot = p01[k] + (p11[k] - p01[k]) * fx;
        rgba[k] = (top + (bot - top) * fy) / 255.f;
      }
      blend(tg.px(x, y), rgba[0], rgba[1], rgba[2], rgba[3] * cov * opacity);
    }
  }
}

}  // namespace

void render_software(const DrawList& list, ImageBuffer& target) {
  if (!target.valid() || target.format() != PixelFormat::RGBA8) return;
  Target tg{target};
  tg.iw = target.width();
  tg.ih = target.height();
  tg.stride = target.stride();
  tg.clip = {0.f, 0.f, static_cast<float>(tg.iw), static_cast<float>(tg.ih)};
  std::vector<Rect> stack;
  stack.push_back(tg.clip);

  for (const DrawCmd& c : list.cmds) {
    switch (c.type) {
      case CmdType::Rect:
        paint_rect(c, tg);
        break;
      case CmdType::RoundRect:
        paint_round_rect(c, tg, 0);
        break;
      case CmdType::RoundRectGrad:
        paint_round_rect(c, tg, 1);
        break;
      case CmdType::RoundRectGradV:
        paint_round_rect(c, tg, 2);
        break;
      case CmdType::RoundRectStroke:
        paint_round_rect_stroke(c, tg);
        break;
      case CmdType::Circle:
        paint_circle(c, tg);
        break;
      case CmdType::Ring:
        paint_ring(c, tg);
        break;
      case CmdType::Line:
        paint_line(c, tg);
        break;
      case CmdType::Glow:
        paint_glow(c, tg);
        break;
      case CmdType::Text:
        paint_text(c, tg);
        break;
      case CmdType::Image:
        paint_image(c, tg);
        break;
      case CmdType::ClipPush: {
        const Rect& cur = stack.back();
        const float l = std::max(cur.x, c.rect.x), t = std::max(cur.y, c.rect.y);
        const float r = std::min(cur.right(), c.rect.right());
        const float b = std::min(cur.bottom(), c.rect.bottom());
        stack.push_back({l, t, std::max(0.f, r - l), std::max(0.f, b - t)});
        tg.clip = stack.back();
        break;
      }
      case CmdType::ClipPop:
        if (stack.size() > 1) stack.pop_back();
        tg.clip = stack.back();
        break;
    }
  }
}

}  // namespace ui
}  // namespace ms
