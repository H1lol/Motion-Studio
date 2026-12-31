#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>
#include <cstdlib>

#ifndef MS_UI_FONT_DIR
#define MS_UI_FONT_DIR ""
#endif

namespace ms {
namespace ui {
namespace {

std::string g_font_dir;

const char* kFontFiles[] = {
    "inter_regular.ttf",   // Body
    "inter_medium.ttf",    // Medium
    "inter_semibold.ttf",  // Semibold
    "inter_bold.ttf",      // Bold
    "jbmono_regular.ttf",  // Mono
};

}  // namespace

void set_ui_font_dir(const std::string& dir) { g_font_dir = dir; }

const std::string& ui_font_dir() {
  static std::string resolved;
  if (!g_font_dir.empty()) {
    resolved = g_font_dir;
    return resolved;
  }
  const char* env = std::getenv("MS_UI_FONT_DIR");
  resolved = (env && *env) ? env : MS_UI_FONT_DIR;
  return resolved;
}

std::string font_path(FontRole role) {
  const std::string dir = ui_font_dir();
  if (dir.empty()) return {};
  std::string p = dir;
  if (p.back() != '/') p += '/';
  p += kFontFiles[static_cast<int>(role)];
  return p;
}

// -------------------------------------------------------------- draw list ---

void DrawList::rect(Rect r, Colour c) {
  DrawCmd d;
  d.type = CmdType::Rect;
  d.rect = r;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::round_rect(Rect r, float radius, Colour c) {
  DrawCmd d;
  d.type = CmdType::RoundRect;
  d.rect = r;
  d.radius = radius;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::round_rect_grad(Rect r, float radius, Colour left, Colour right) {
  DrawCmd d;
  d.type = CmdType::RoundRectGrad;
  d.rect = r;
  d.radius = radius;
  d.colour = left;
  d.colour2 = right;
  cmds.push_back(d);
}

void DrawList::round_rect_grad_v(Rect r, float radius, Colour top, Colour bottom) {
  DrawCmd d;
  d.type = CmdType::RoundRectGradV;
  d.rect = r;
  d.radius = radius;
  d.colour = top;
  d.colour2 = bottom;
  cmds.push_back(d);
}

void DrawList::round_rect_stroke(Rect r, float radius, Colour c, float stroke) {
  DrawCmd d;
  d.type = CmdType::RoundRectStroke;
  d.rect = r;
  d.radius = radius;
  d.stroke = stroke;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::circle(float cx, float cy, float r, Colour c) {
  DrawCmd d;
  d.type = CmdType::Circle;
  d.rect = {cx - r, cy - r, 2 * r, 2 * r};
  d.radius = r;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::ring(float cx, float cy, float r, float thickness, Colour c) {
  DrawCmd d;
  d.type = CmdType::Ring;
  d.rect = {cx - r, cy - r, 2 * r, 2 * r};
  d.radius = r;
  d.stroke = thickness;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::line(float x1, float y1, float x2, float y2, Colour c, float width) {
  DrawCmd d;
  d.type = CmdType::Line;
  d.ax = x1;
  d.ay = y1;
  d.bx = x2;
  d.by = y2;
  d.stroke = width;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::glow(float cx, float cy, float radius, Colour c) {
  DrawCmd d;
  d.type = CmdType::Glow;
  d.rect = {cx - radius, cy - radius, 2 * radius, 2 * radius};
  d.radius = radius;
  d.colour = c;
  cmds.push_back(d);
}

void DrawList::image(Rect r, const std::string& name, float radius, float opacity,
                     float rotation, float uv_x, float uv_y, float uv_w, float uv_h) {
  DrawCmd d;
  d.type = CmdType::Image;
  d.rect = r;
  d.radius = radius;
  d.image = name;
  d.colour = white(opacity);
  d.rotation = rotation;
  d.uv_x = uv_x;
  d.uv_y = uv_y;
  d.uv_w = uv_w;
  d.uv_h = uv_h;
  cmds.push_back(d);
}

void DrawList::push_clip(Rect r) {
  DrawCmd d;
  d.type = CmdType::ClipPush;
  d.rect = r;
  cmds.push_back(d);
}

void DrawList::pop_clip() {
  DrawCmd d;
  d.type = CmdType::ClipPop;
  cmds.push_back(d);
}

void DrawList::text(Rect box, const std::string& s, float size, Colour c, FontRole role,
                    Align align, TextAnchor anchor, float line_spacing, float tracking,
                    float box_width) {
  DrawCmd d;
  d.type = CmdType::Text;
  d.rect = box;
  d.text = s;
  d.size = size;
  d.colour = c;
  d.font = role;
  d.align = align;
  d.anchor = anchor;
  d.line_spacing = line_spacing;
  d.tracking = tracking;
  d.box_width = box_width;
  cmds.push_back(d);
}

float DrawList::text_width(const std::string& s, float size, FontRole role, float tracking) const {
  if (s.empty()) return 0.f;
  const std::string path = font_path(role);
  if (!path.empty()) {
    TextStyle st;
    st.font_path = path;
    st.size = std::max(1.f, size);
    st.tracking = tracking;
    TextMetrics m;
    if (measure_text(st, s, m)) return m.width;
  }
  // Fallback estimate when the font is missing (e.g. no assets in a bare build).
  size_t n = 0;
  for (unsigned char ch : s)
    if ((ch & 0xC0) != 0x80) ++n;
  return n * std::max(1.f, size) * 0.52f + tracking * (n > 0 ? static_cast<float>(n - 1) : 0.f);
}

float DrawList::text_height(const std::string& s, float size, float box_width, FontRole role,
                            float line_spacing) const {
  const std::string path = font_path(role);
  const float line_h = std::max(1.f, size) * std::max(0.4f, line_spacing);
  if (!path.empty()) {
    TextStyle st;
    st.font_path = path;
    st.size = std::max(1.f, size);
    st.line_spacing = std::max(0.4f, line_spacing);
    st.box_width = box_width;
    TextMetrics m;
    if (measure_text(st, s, m)) return m.height;
  }
  int lines = 1;
  for (char ch : s)
    if (ch == '\n') ++lines;
  if (box_width > 0.f) {
    const float est = text_width(s, size, role);
    const float each = std::max(1.f, box_width) * 0.92f;
    const int wrapped = static_cast<int>(std::ceil(est / each));
    if (wrapped > lines) lines = wrapped;
  }
  return line_h * static_cast<float>(lines);
}

std::string elide(const DrawList& dl, const std::string& text, float size, FontRole role,
                  float max_w) {
  if (dl.text_width(text, size, role) <= max_w) return text;
  const std::string dots = "\xE2\x80\xA6";  // horizontal ellipsis
  const float dots_w = dl.text_width(dots, size, role);
  if (dots_w > max_w) return {};
  std::string out = text;
  while (!out.empty()) {
    // Drop one whole UTF-8 codepoint from the end.
    size_t i = out.size() - 1;
    while (i > 0 && (static_cast<unsigned char>(out[i]) & 0xC0) == 0x80) --i;
    out.erase(i);
    if (dl.text_width(out + dots, size, role) <= max_w) return out + dots;
  }
  return dots;
}

}  // namespace ui
}  // namespace ms
