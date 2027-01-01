#include "ui_internal.hpp"
#include "ui_bridge.hpp"
#include "ms_image_io.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace ms {
namespace ui {

// Editor shell. Mirrors the phone layout of the Atelier web editor
// (EditorShell.tsx): top bar with Back, logo, project title and the Export
// button; a scrollable workspace tab strip; then the workspace body. Edit,
// Animation and Compositing show the quick strip, the viewer, then the
// transport bar and the dock (timeline, graph or inspector) at the bottom, as
// in Alight Motion. Nodes, 3D, Color, Audio and Script have their own layouts (ui_nodes.cpp,
// ui_stage3d.cpp, ui_color.cpp, ui_audio.cpp, ui_script.cpp). Export opens
// from the top-bar button and returns to the workspace the user came from.

namespace {

struct WsTab {
  Workspace ws;
  Icon icon;
  const char* label;
};

const WsTab kTabs[] = {
    {Workspace::Edit, Icon::Cursor, "Edit"},
    {Workspace::Animation, Icon::Activity, "Animation"},
    {Workspace::Compositing, Icon::Layers, "Compositing"},
    {Workspace::Nodes, Icon::Branch, "Nodes"},
    {Workspace::Stage3D, Icon::Cube, "3D"},
    {Workspace::Color, Icon::Palette, "Color"},
    {Workspace::Audio, Icon::Activity, "Audio"},
    {Workspace::Script, Icon::Code, "Script"},
};
constexpr int kTabCount = static_cast<int>(sizeof(kTabs) / sizeof(kTabs[0]));

bool is_viewer_workspace(Workspace ws) {
  return ws == Workspace::Edit || ws == Workspace::Animation ||
         ws == Workspace::Compositing;
}

/** Document size of the project: imported size, template or preset. */
void doc_dims(const App& app, int* rw, int* rh) {
  if (app.doc_width > 0 && app.doc_height > 0) {
    *rw = app.doc_width;
    *rh = app.doc_height;
    return;
  }
  if (app.template_id == "vertical-story" || app.template_id == "neon-glow") {
    *rw = 1080;
    *rh = 1920;
    return;
  }
  const auto& presets = new_project_presets();
  const int pi = std::max(0, std::min(app.preset, static_cast<int>(presets.size()) - 1));
  *rw = presets[static_cast<size_t>(pi)].width;
  *rh = presets[static_cast<size_t>(pi)].height;
  if (*rw <= 0 || *rh <= 0) {
    *rw = 1920;
    *rh = 1080;
  }
}

float canvas_aspect(const App& app) {
  int rw = 1920, rh = 1080;
  doc_dims(app, &rw, &rh);
  return static_cast<float>(rw) / static_cast<float>(rh);
}

/** Decodes a cutout layer image once and publishes it as a named UI image. */
std::shared_ptr<const UiImage> layer_image(App& app, const std::string& path) {
  const auto it = app.layer_images.find(path);
  if (it != app.layer_images.end()) return it->second;
  std::shared_ptr<const UiImage> img;
  ImageBuffer buf;
  if (load_image_file(path, buf).ok() && buf.valid()) {
    auto u = std::make_shared<UiImage>();
    u->width = buf.width();
    u->height = buf.height();
    const size_t row = static_cast<size_t>(u->width) * 4;
    u->rgba.resize(row * static_cast<size_t>(u->height));
    for (int y = 0; y < u->height; ++y)
      std::memcpy(u->rgba.data() + static_cast<size_t>(y) * row,
                  buf.data() + static_cast<size_t>(y) * buf.stride(), row);
    set_ui_image(path, u);
    img = u;
  }
  app.layer_images[path] = img;
  return img;
}

// ------------------------------------------------- layered image effects ---
// The cutout images are drawn over the engine frame by this UI. Their effect
// stack (Compositing workspace) is baked into a copy of the decoded image
// here, so Glow, Blur, Vignette and the rest show on cutout layers too.
// Effects that depend on the playhead (none today) would need a time key.

float clampf01(float v) { return v < 0.f ? 0.f : (v > 1.f ? 1.f : v); }

void box_blur(std::vector<float>& px, int w, int h, int radius) {
  if (radius < 1 || w < 2 || h < 2) return;
  std::vector<float> tmp(px.size());
  const float inv = 1.f / static_cast<float>(2 * radius + 1);
  for (int pass = 0; pass < 2; ++pass) {
    // Horizontal then vertical; the second pass smooths the box corners.
    for (int y = 0; y < h; ++y)
      for (int c = 0; c < 4; ++c) {
        const size_t row = static_cast<size_t>(y) * static_cast<size_t>(w) * 4;
        for (int x = 0; x < w; ++x) {
          float sum = 0.f;
          for (int k = -radius; k <= radius; ++k) {
            const int sx = std::min(w - 1, std::max(0, x + k));
            sum += px[row + static_cast<size_t>(sx) * 4 + static_cast<size_t>(c)];
          }
          tmp[row + static_cast<size_t>(x) * 4 + static_cast<size_t>(c)] = sum * inv;
        }
      }
    for (int y = 0; y < h; ++y)
      for (int x = 0; x < w; ++x) {
        const size_t di = (static_cast<size_t>(y) * static_cast<size_t>(w) + static_cast<size_t>(x)) * 4;
        for (int c = 0; c < 4; ++c) {
          float sum = 0.f;
          for (int k = -radius; k <= radius; ++k) {
            const int sy = std::min(h - 1, std::max(0, y + k));
            sum += tmp[(static_cast<size_t>(sy) * static_cast<size_t>(w) + static_cast<size_t>(x)) * 4 +
                       static_cast<size_t>(c)];
          }
          px[di + static_cast<size_t>(c)] = sum * inv;
        }
      }
  }
}

/** Runs the enabled effects of a layer over straight-alpha float RGBA pixels. */
void apply_image_effects(const std::vector<ClipEffect>& fx, std::vector<float>& px, int w, int h) {
  const size_t n = px.size() / 4;
  for (const ClipEffect& e : fx) {
    if (!e.enabled) continue;
    if (e.id == "blur") {
      box_blur(px, w, h, std::max(1, static_cast<int>(std::lround(e.p0))));
    } else if (e.id == "glow") {
      // Bright pass of the picture, blurred and added back.
      std::vector<float> glow(px.size());
      for (size_t i = 0; i < n; ++i) {
        const float lum = 0.2126f * px[i * 4] + 0.7152f * px[i * 4 + 1] + 0.0722f * px[i * 4 + 2];
        const float k = clampf01((lum - 0.45f) / 0.55f);
        glow[i * 4] = px[i * 4] * k;
        glow[i * 4 + 1] = px[i * 4 + 1] * k;
        glow[i * 4 + 2] = px[i * 4 + 2] * k;
        glow[i * 4 + 3] = px[i * 4 + 3] * k;
      }
      box_blur(glow, w, h, std::max(1, static_cast<int>(std::lround(e.p1 * 0.5f))));
      const float amt = clampf01(e.p0) * 1.6f;
      for (size_t i = 0; i < n; ++i) {
        px[i * 4] = clampf01(px[i * 4] + glow[i * 4] * amt);
        px[i * 4 + 1] = clampf01(px[i * 4 + 1] + glow[i * 4 + 1] * amt);
        px[i * 4 + 2] = clampf01(px[i * 4 + 2] + glow[i * 4 + 2] * amt);
      }
    } else if (e.id == "brightness_contrast") {
      for (size_t i = 0; i < n; ++i)
        for (int c = 0; c < 3; ++c)
          px[i * 4 + static_cast<size_t>(c)] =
              clampf01((px[i * 4 + static_cast<size_t>(c)] - 0.5f) * e.p1 + 0.5f + e.p0);
    } else if (e.id == "saturation") {
      for (size_t i = 0; i < n; ++i) {
        const float lum = 0.2126f * px[i * 4] + 0.7152f * px[i * 4 + 1] + 0.0722f * px[i * 4 + 2];
        for (int c = 0; c < 3; ++c) {
          const float v = lum + (px[i * 4 + static_cast<size_t>(c)] - lum) * e.p0;
          px[i * 4 + static_cast<size_t>(c)] = clampf01(v);
        }
      }
    } else if (e.id == "hue_shift") {
      const float a = e.p0 * 3.14159265f / 180.f;
      const float cs = std::cos(a), sn = std::sin(a);
      // Hue rotation matrix (same as the CSS hue-rotate filter).
      const float m[9] = {0.213f + cs * 0.787f - sn * 0.213f, 0.715f - cs * 0.715f - sn * 0.715f,
                          0.072f - cs * 0.072f + sn * 0.928f,
                          0.213f - cs * 0.213f + sn * 0.143f, 0.715f + cs * 0.285f + sn * 0.140f,
                          0.072f - cs * 0.072f - sn * 0.283f,
                          0.213f - cs * 0.213f - sn * 0.787f, 0.715f - cs * 0.715f + sn * 0.715f,
                          0.072f + cs * 0.928f + sn * 0.072f};
      for (size_t i = 0; i < n; ++i) {
        const float r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
        px[i * 4] = clampf01(r * m[0] + g * m[1] + b * m[2]);
        px[i * 4 + 1] = clampf01(r * m[3] + g * m[4] + b * m[5]);
        px[i * 4 + 2] = clampf01(r * m[6] + g * m[7] + b * m[8]);
      }
    } else if (e.id == "vignette") {
      const float str = clampf01(e.p0);
      const float rad = std::max(0.05f, e.p1);
      for (int y = 0; y < h; ++y)
        for (int x = 0; x < w; ++x) {
          const float nx = (x + 0.5f) / w * 2.f - 1.f, ny = (y + 0.5f) / h * 2.f - 1.f;
          const float d = std::sqrt(nx * nx + ny * ny);
          const float u = clampf01((d - rad * 0.7f) / 0.9f);
          const float f = 1.f - str * u * u * (3.f - 2.f * u);
          const size_t i = (static_cast<size_t>(y) * static_cast<size_t>(w) + static_cast<size_t>(x)) * 4;
          px[i] *= f;
          px[i + 1] *= f;
          px[i + 2] *= f;
        }
    } else if (e.id == "noise") {
      unsigned int seed = static_cast<unsigned int>(std::max(1.f, e.p1)) * 2654435761u;
      const float amt = clampf01(e.p0) * 0.35f;
      for (size_t i = 0; i < n; ++i) {
        unsigned int x = seed + static_cast<unsigned int>(i) * 747796405u;
        x ^= x >> 15;
        x *= 2246822519u;
        x ^= x >> 13;
        x *= 3266489917u;
        const float rnd = static_cast<float>((x >> 8) & 0xffff) / 32767.5f - 1.f;
        for (int c = 0; c < 3; ++c) px[i * 4 + static_cast<size_t>(c)] = clampf01(px[i * 4 + static_cast<size_t>(c)] + rnd * amt);
      }
    } else if (e.id == "pixelate") {
      const int bs = std::max(2, static_cast<int>(std::lround(e.p0)));
      for (int by = 0; by < h; by += bs)
        for (int bx = 0; bx < w; bx += bs) {
          float sum[4] = {0.f, 0.f, 0.f, 0.f};
          int cnt = 0;
          for (int y = by; y < std::min(h, by + bs); ++y)
            for (int x = bx; x < std::min(w, bx + bs); ++x) {
              const size_t i = (static_cast<size_t>(y) * static_cast<size_t>(w) + static_cast<size_t>(x)) * 4;
              for (int c = 0; c < 4; ++c) sum[c] += px[i + static_cast<size_t>(c)];
              ++cnt;
            }
          for (int c = 0; c < 4; ++c) sum[c] /= std::max(1, cnt);
          for (int y = by; y < std::min(h, by + bs); ++y)
            for (int x = bx; x < std::min(w, bx + bs); ++x) {
              const size_t i = (static_cast<size_t>(y) * static_cast<size_t>(w) + static_cast<size_t>(x)) * 4;
              for (int c = 0; c < 4; ++c) px[i + static_cast<size_t>(c)] = sum[c];
            }
        }
    }
  }
}

/** Image name to draw for a cutout layer: the baked effect copy when the
 *  layer has enabled effects, otherwise the plain decoded image name. */
std::string fx_image_name(App& app, const Layer& l) {
  std::string sig;
  for (const ClipEffect& e : l.effects) {
    if (!e.enabled) continue;
    char fb[48];
    std::snprintf(fb, sizeof(fb), "%s:%.4f:%.4f;", e.id.c_str(), e.p0, e.p1);
    sig += fb;
  }
  if (sig.empty()) return l.media_path;
  static std::unordered_map<std::string, std::string> sigs;
  const std::string out = l.media_path + "#fx";
  auto it = sigs.find(l.media_path);
  if (it != sigs.end() && it->second == sig && ui_image(out)) return out;
  const auto base = layer_image(app, l.media_path);
  if (!base || base->width <= 0 || base->height <= 0) return l.media_path;
  const int w = base->width, h = base->height;
  std::vector<float> px(static_cast<size_t>(w) * static_cast<size_t>(h) * 4);
  for (size_t i = 0; i < px.size(); ++i) px[i] = base->rgba[i] / 255.f;
  apply_image_effects(l.effects, px, w, h);
  auto outimg = std::make_shared<UiImage>();
  outimg->width = w;
  outimg->height = h;
  outimg->rgba.resize(px.size());
  for (size_t i = 0; i < px.size(); ++i)
    outimg->rgba[i] = static_cast<uint8_t>(std::lround(clampf01(px[i]) * 255.f));
  set_ui_image(out, outimg);
  if (sigs.size() > 24) sigs.clear();
  sigs[l.media_path] = sig;
  return out;
}

/** Draws the image cutout layers that are live at time `t` over the frame. */
void draw_image_layers(App& app, DrawList& dl, const Rect& canvas, float t) {
  int dw = 1920, dh = 1080;
  doc_dims(app, &dw, &dh);
  const float px = dw > 0 ? canvas.w / static_cast<float>(dw) : 1.f;
  for (int i = 0; i < static_cast<int>(app.layers.size()); ++i) {
    const Layer& l = app.layers[static_cast<size_t>(i)];
    if (l.kind != 1 || l.media_path.empty()) continue;
    if (t < l.start - 1e-4f || t > l.start + l.duration + 1e-4f) continue;
    const auto img = layer_image(app, l.media_path);
    if (!img || img->width <= 0 || img->height <= 0) continue;
    const float op = std::clamp(app.eval_prop(i, static_cast<int>(Prop::Opacity), t) / 100.f, 0.f, 1.f);
    if (op <= 0.004f) continue;
    const float sc = std::clamp(app.eval_prop(i, static_cast<int>(Prop::Scale), t) / 100.f, 0.01f, 10.f);
    const float dx = app.eval_prop(i, static_cast<int>(Prop::X), t) * px;
    const float dy = app.eval_prop(i, static_cast<int>(Prop::Y), t) * px;
    // Crop (fractions of the source image) -> visible source rectangle.
    const float cl = std::clamp(l.crop_l, 0.f, 0.45f), cr = std::clamp(l.crop_r, 0.f, 0.45f);
    const float ct = std::clamp(l.crop_t, 0.f, 0.45f), cb = std::clamp(l.crop_b, 0.f, 0.45f);
    const float uv_x = cl, uv_y = ct;
    const float uv_w = std::max(0.05f, 1.f - cl - cr);
    const float uv_h = std::max(0.05f, 1.f - ct - cb);
    const float aspect = (static_cast<float>(img->width) * uv_w) /
                         std::max(1.f, static_cast<float>(img->height) * uv_h);
    float iw = canvas.w, ih = canvas.w / aspect;
    if (ih > canvas.h) {
      ih = canvas.h;
      iw = canvas.h * aspect;
    }
    iw *= sc;
    ih *= sc;
    const float rot = app.eval_prop(i, static_cast<int>(Prop::Rotation), t);
    const Rect r{canvas.cx() + dx - iw * 0.5f, canvas.cy() + dy - ih * 0.5f, iw, ih};
    dl.push_clip(canvas);
    dl.image(r, fx_image_name(app, l), 0.f, op, rot, uv_x, uv_y, uv_w, uv_h);
    dl.pop_clip();
  }
}

void layout_viewer(App& app, DrawList& dl, const Theme& t, float w, float h, float top,
                   float body_bottom) {
  (void)h;
  // The viewer shows the engine frame for the playhead. Render it on demand
  // (after an edit, a seek, a tick or a project change).
  if (app.needs_frame || !ui_image("viewer")) app.render_viewer_frame();

  // ------------------------------------------------------------- viewer ---
  const Rect area{0, top, w, std::max(0.f, body_bottom - top)};
  dl.rect(area, t.viewer_bg);
  dl.glow(w * 0.5f, area.y + area.h * 0.32f, w * 0.72f,
          with_alpha(t.accent, t.dark ? 0.10f : 0.07f));

  const float margin = 12.f;
  const float avail_w = std::max(40.f, w - 2.f * margin);
  const float avail_h = std::max(40.f, area.h - 2.f * margin);
  const float aspect = canvas_aspect(app);
  float cw = std::min(avail_w, avail_h * aspect);
  float ch = cw / aspect;
  if (ch > avail_h) {
    ch = avail_h;
    cw = ch * aspect;
  }
  const Rect canvas{area.cx() - cw * 0.5f, area.cy() - ch * 0.5f, cw, ch};

  // The engine frame for the playhead (state bridge). The synthetic title
  // card is only the fallback while no frame is available.
  ui_shadow(dl, canvas, 14.f, t.shadow.a * 1.15f);
  dl.round_rect(canvas, 14.f, hex(0x0c0c12));
  const std::shared_ptr<const UiImage> frame = ui_image("viewer");
  if (frame && frame->width > 0) {
    dl.image(canvas, "viewer", 14.f, 1.f);
  } else {
    dl.push_clip(canvas);
    dl.glow(canvas.cx(), canvas.y + ch * 0.24f, std::max(cw, ch) * 0.55f,
            with_alpha(t.accent, 0.22f));

    const float intro_raw = std::max(0.f, std::min(1.f, (app.current_time + 0.12f) / 0.7f));
    const float intro = 1.f - (1.f - intro_raw) * (1.f - intro_raw);
    const float title_size = std::max(fs(15.f), std::min(cw * 0.075f, ch * 0.13f));
    const std::string title =
        elide(dl, app.project_title, title_size, FontRole::Bold, std::max(20.f, cw - 28.f));
    const float slide = (1.f - intro) * ch * 0.04f;
    const float ty = canvas.cy() - title_size * 0.95f + slide;
    // The composition frame is always dark, so its text uses the dark-theme ink
    // in both app themes.
    dl.text({canvas.x + 12.f, ty, cw - 24.f, title_size * 1.5f}, title, title_size,
            with_alpha(hex(0xf0f3fb), 0.30f + 0.70f * intro), FontRole::Bold, Align::Center,
            TextAnchor::Middle, 1.f, -(title_size * 0.02f));
    const float line_w = std::min(cw * 0.34f, 150.f) * (0.15f + 0.85f * intro);
    const float ly = ty + title_size * 1.22f;
    if (line_w > 1.f)
      dl.round_rect({canvas.cx() - line_w * 0.5f, ly, line_w, 3.f}, 1.5f,
                    with_alpha(t.accent, 0.9f));
    dl.pop_clip();
  }
  draw_image_layers(app, dl, canvas, app.current_time);
  dl.round_rect_stroke(canvas, 14.f, with_alpha(t.border_strong, 0.6f), 1.f);
  if (t.dark)
    dl.line(canvas.x + 14.f, canvas.y + 0.75f, canvas.right() - 14.f, canvas.y + 0.75f,
            white(0.10f), 1.f);

  // Last open / save / undo message, as a small pill at the bottom of the viewer.
  if (!app.bridge_notice.empty()) {
    const float ns = fs(10.f);
    const float nw = std::min(area.w - 24.f, dl.text_width(app.bridge_notice, ns, FontRole::Medium) + 22.f);
    const Rect nr{12.f, area.bottom() - 34.f, nw, 24.f};
    ui_glass(dl, t, nr, 10.f);
    dl.text({nr.x + 10.f, nr.y, nw - 20.f, 24.f},
            elide(dl, app.bridge_notice, ns, FontRole::Medium, nw - 20.f), ns, t.text_muted,
            FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
  }

  // Small resolution chip at the top-left of the viewer.
  int rw = 1920, rh = 1080;
  doc_dims(app, &rw, &rh);
  const std::string chip = std::to_string(rw) + " \xC3\x97 " + std::to_string(rh);
  const float chip_s = fs(10.f);
  const float chip_tw = dl.text_width(chip, chip_s, FontRole::Mono);
  const Rect chip_r{12.f, area.y + 10.f, chip_tw + 18.f, 24.f};
  ui_glass(dl, t, chip_r, 10.f);
  dl.text(chip_r, chip, chip_s, t.text_muted, FontRole::Mono, Align::Center,
          TextAnchor::Middle, 1.f);
}

// Transport bar between the viewer and the timeline dock, in the style of
// Alight Motion: a flat strip with the timecode on the left, a round Play /
// Pause button in the middle with step buttons either side, and the loop
// toggle on the right.
constexpr float kTransportH = 46.f;

void layout_transport(App& app, DrawList& dl, const Theme& t, float w, float y) {
  const float bar_h = kTransportH;
  dl.round_rect_grad_v({0, y, w, bar_h}, 0.f, mix(t.panel, t.card_top, 0.35f), t.panel);
  dl.line(0, y, w, y, t.line, 1.f);

  // Button geometry first, so the timecode only shows "/ total" when it
  // fits to the left of the step buttons.
  const float hit_y = y + (bar_h - 44.f) * 0.5f;
  const float play_d = 40.f;
  const Rect play_r{w * 0.5f - play_d * 0.5f, y + (bar_h - play_d) * 0.5f, play_d, play_d};
  const float step_d = 36.f;
  const float step_gap = 8.f;
  const float step_y = y + (bar_h - step_d) * 0.5f;
  const Rect prev_r{play_r.x - step_gap - step_d, step_y, step_d, step_d};
  const Rect next_r{play_r.right() + step_gap, step_y, step_d, step_d};
  const Rect loop_r{w - 10.f - step_d, step_y, step_d, step_d};

  // Timecode readout: current time, then "/ total" when there is room.
  const float mono = fs(10.5f);
  const float tc_h = 20.f;
  const float tc_y = y + (bar_h - tc_h) * 0.5f;
  const std::string tc = format_timecode(app.current_time, app.fps);
  const float tc_w = dl.text_width(tc, mono, FontRole::Mono);
  float lx = 14.f;
  dl.text({lx, tc_y, tc_w + 4.f, tc_h}, tc, mono, t.text, FontRole::Mono, Align::Left,
          TextAnchor::Middle, 1.f);
  lx += tc_w + 6.f;
  const std::string total = format_timecode(static_cast<float>(app.duration), app.fps);
  const float slash_w = dl.text_width("/", mono, FontRole::Mono);
  const float total_w = dl.text_width(total, mono, FontRole::Mono);
  const float readout_right = lx + slash_w + 6.f + total_w;
  if (readout_right <= prev_r.x - 8.f) {
    dl.text({lx, tc_y, slash_w + 4.f, tc_h}, "/", mono, t.text_dim, FontRole::Mono,
            Align::Left, TextAnchor::Middle, 1.f);
    lx += slash_w + 6.f;
    dl.text({lx, tc_y, total_w + 4.f, tc_h}, total, mono, t.text_dim, FontRole::Mono,
            Align::Left, TextAnchor::Middle, 1.f);
  }

  // Centre: round Play / Pause with an accent glow and a soft gradient.
  dl.glow(play_r.cx(), play_r.cy() + 2.f, play_d * 0.95f, with_alpha(t.accent, t.dark ? 0.30f : 0.20f));
  dl.round_rect_grad(play_r, play_d * 0.5f, mix(t.accent, white(), t.dark ? 0.22f : 0.06f),
                     t.accent);
  const float play_icon = 16.f;
  draw_icon(dl, app.is_playing ? Icon::Pause : Icon::Play,
            {play_r.cx() - play_icon * 0.5f, play_r.cy() - play_icon * 0.5f, play_icon,
             play_icon},
            t.accent_fg, app.is_playing ? 2.4f : 2.0f);
  app.hits.push_back({{play_r.cx() - 24.f, hit_y, 48.f, 44.f}, ActPlayToggle, 0});

  // Previous and next frame: icon buttons on a subtle round chip.
  dl.circle(prev_r.cx(), prev_r.cy(), step_d * 0.5f, t.chip);
  dl.circle(next_r.cx(), next_r.cy(), step_d * 0.5f, t.chip);
  const float step_icon = 20.f;
  draw_icon(dl, Icon::StepBack,
            {prev_r.cx() - step_icon * 0.5f, prev_r.cy() - step_icon * 0.5f, step_icon, step_icon},
            t.text, 1.9f);
  app.hits.push_back({{prev_r.x - 4.f, hit_y, step_d + 8.f, 44.f}, ActStepFrame, -1});

  draw_icon(dl, Icon::StepForward,
            {next_r.cx() - step_icon * 0.5f, next_r.cy() - step_icon * 0.5f, step_icon, step_icon},
            t.text, 1.9f);
  app.hits.push_back({{next_r.x - 4.f, hit_y, step_d + 8.f, 44.f}, ActStepFrame, 1});

  // Loop toggle on the right: round chip, accent tint when it is on.
  if (app.loop) {
    dl.circle(loop_r.cx(), loop_r.cy(), step_d * 0.5f, t.accent_soft);
    dl.ring(loop_r.cx(), loop_r.cy(), step_d * 0.5f, 1.f, with_alpha(t.accent, 0.6f));
  } else {
    dl.circle(loop_r.cx(), loop_r.cy(), step_d * 0.5f, t.chip);
  }
  const float loop_icon = 18.f;
  draw_icon(dl, Icon::Loop,
            {loop_r.cx() - loop_icon * 0.5f, loop_r.cy() - loop_icon * 0.5f, loop_icon, loop_icon},
            app.loop ? t.accent : t.text_muted, 1.8f);
  app.hits.push_back({{loop_r.x - 4.f, hit_y, step_d + 8.f, 44.f}, ActLoopToggle, 0});

  dl.line(0, y + bar_h - 0.5f, w, y + bar_h - 0.5f, t.line, 1.f);
}

// Compact preview strip shown at the top of Nodes, 3D, Color, Audio and
// Script, so the rendered frame stays visible in every pane. Tap = open Edit.
constexpr float kMiniViewerH = 104.f;

void layout_mini_viewer(App& app, DrawList& dl, const Theme& t, float w, float top) {
  if (app.needs_frame || !ui_image("viewer")) app.render_viewer_frame();
  const float strip_h = kMiniViewerH;
  dl.rect({0, top, w, strip_h}, t.viewer_bg);
  dl.line(0, top + strip_h, w, top + strip_h, t.line, 1.f);

  const float pad = 10.f;
  const float aspect = canvas_aspect(app);
  float ch = strip_h - 2.f * pad;
  float cw = ch * aspect;
  const float max_w = std::max(40.f, w * 0.46f);
  if (cw > max_w) {
    cw = max_w;
    ch = cw / aspect;
  }
  const Rect canvas{pad, top + (strip_h - ch) * 0.5f, cw, ch};

  dl.round_rect(canvas, 8.f, hex(0x0c0c12));
  const std::shared_ptr<const UiImage> frame = ui_image("viewer");
  if (frame && frame->width > 0) {
    dl.image(canvas, "viewer", 8.f, 1.f);
  } else {
    dl.text(canvas, "Preview", fs(10.f), t.text_muted, FontRole::Medium, Align::Center,
            TextAnchor::Middle, 1.f);
  }
  draw_image_layers(app, dl, canvas, app.current_time);
  dl.round_rect_stroke(canvas, 8.f, with_alpha(t.border_strong, 0.7f), 1.f);

  const float tx = canvas.right() + 12.f;
  const float tw = std::max(20.f, w - pad - tx);
  dl.text({tx, top + 18.f, tw, 14.f}, "LIVE PREVIEW", fs(9.f), t.text_muted, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, 1.0f);
  dl.text({tx, top + 32.f, tw, 24.f}, format_timecode(app.current_time, app.fps), fs(13.f),
          t.accent, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
  // The last import / open / save message replaces the hint while it shows.
  const std::string hint = app.bridge_notice.empty() ? std::string("Tap to open Edit")
                                                     : app.bridge_notice;
  dl.text({tx, top + 58.f, tw, 16.f}, elide(dl, hint, fs(9.5f), FontRole::Medium, tw), fs(9.5f),
          app.bridge_notice.empty() ? t.text_dim : t.text_muted, FontRole::Medium, Align::Left,
          TextAnchor::Middle, 1.f);

  app.hits.push_back({{0, top, w, strip_h}, ActWorkspace, static_cast<int>(Workspace::Edit)});
}

void layout_export(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.bg);
  dl.glow(w * 0.5f, top + 40.f, w * 0.8f, with_alpha(t.accent, t.dark ? 0.12f : 0.08f));

  const float cw = std::min(w - 24.f, 360.f);
  const float cx = (w - cw) * 0.5f;
  int rw = 1920, rh = 1080;
  export_dims(app, &rw, &rh);

  const float pad = 16.f;
  const float row_h = 42.f;
  int audio_layers = 0;
  for (const Layer& l : app.layers)
    if (l.kind == 2 && !l.media_path.empty() && !l.muted) ++audio_layers;
  const char* labels[5] = {"FORMAT", "RESOLUTION", "FRAME RATE", "DURATION", "AUDIO"};
  const std::string values[5] = {
      "MP4 \xC2\xB7 H.264",
      std::to_string(rw) + " \xC3\x97 " + std::to_string(rh),
      std::to_string(app.fps) + " fps",
      std::to_string(app.duration) + " s",
      audio_layers > 0 ? "AAC \xC2\xB7 " + std::to_string(audio_layers) + " layer" +
                             (audio_layers == 1 ? "" : "s")
                       : std::string("No audio layers"),
  };
  const int st = app.export_state;
  const bool running = st == static_cast<int>(ExportState::Running);
  const int total = std::max(1, app.export_frames_total);
  const int done = std::clamp(app.export_frames_done, 0, total);
  float progress = std::clamp(app.export_progress, 0.f, 1.f);
  if (running) progress = static_cast<float>(done) / static_cast<float>(total);
  const bool finished_ok = st == static_cast<int>(ExportState::Done);
  const bool failed = st == static_cast<int>(ExportState::Failed) ||
                      st == static_cast<int>(ExportState::Cancelled);
  std::string status;
  if (running) {
    status = "Rendering frame " + std::to_string(std::min(done + 1, total)) + " of " +
             std::to_string(total) + " \xC2\xB7 " +
             std::to_string(static_cast<int>(progress * 100.f)) + "%";
  } else if (finished_ok) {
    status = app.export_message.empty() ? std::string("Export complete.") : app.export_message;
  } else if (failed) {
    status = app.export_message.empty() ? std::string("Export stopped.") : app.export_message;
  } else {
    status = "Renders the composition to an MP4 video on this phone. Audio layers are mixed into the film.";
  }
  const float status_s = fs(11.5f), status_ls = 1.45f;
  const float status_w = cw - 2.f * pad;
  const float status_h = dl.text_height(status, status_s, status_w, FontRole::Body, status_ls);
  const std::string path_line = finished_ok ? app.export_path : std::string();
  const float path_s = fs(10.f);
  const float path_h =
      path_line.empty() ? 0.f : dl.text_height(path_line, path_s, status_w, FontRole::Mono, 1.3f) + 6.f;
  const bool show_bar = running || finished_ok;
  const float bar_gap = show_bar ? 14.f : 0.f;
  const float bar_h = show_bar ? 8.f : 0.f;
  const float btn_h = 44.f;
  const float btn_gap = 18.f;

  const float card_h = 18.f + 24.f + 12.f + 5.f * row_h + 14.f + status_h + path_h + bar_gap +
                       bar_h + btn_gap + btn_h + 18.f;
  const float card_y = top + std::max(14.f, (h - top - card_h) * 0.32f);
  const Rect card{cx, card_y, cw, card_h};
  dl.round_rect(card, 16.f, with_alpha(t.panel, 0.88f));
  dl.round_rect_stroke(card, 16.f, t.line_soft, 1.f);

  dl.text({card.x + pad, card.y + 18.f, card.w - 2.f * pad, 24.f}, "Export composition",
          fs(16.f), t.text, FontRole::Bold, Align::Left, TextAnchor::Middle, 1.f, -0.2f);

  float y = card.y + 18.f + 24.f + 12.f;
  for (int i = 0; i < 5; ++i) {
    if (i > 0) dl.line(card.x + pad, y, card.right() - pad, y, t.line_soft, 1.f);
    dl.text({card.x + pad, y, 110.f, row_h}, labels[i], fs(10.f), t.text_muted,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 1.0f);
    dl.text({card.x + pad + 100.f, y, card.w - 2.f * pad - 100.f, row_h}, values[i],
            fs(12.5f), t.text, FontRole::Medium, Align::Right, TextAnchor::Middle, 1.f);
    y += row_h;
  }
  y += 14.f;
  dl.line(card.x + pad, y, card.right() - pad, y, t.line, 1.f);
  y += 2.f;
  const Colour status_c = finished_ok ? t.text : (failed ? hex(0xfbbf24) : t.text_muted);
  dl.text({card.x + pad, y, status_w, status_h}, status, status_s, status_c, FontRole::Body,
          Align::Left, TextAnchor::Top, status_ls, 0.f, status_w);
  y += status_h;
  if (!path_line.empty()) {
    dl.text({card.x + pad, y + 6.f, status_w, path_h - 6.f}, path_line, path_s, t.text_dim,
            FontRole::Mono, Align::Left, TextAnchor::Top, 1.3f, 0.f, status_w);
    y += path_h;
  }
  if (show_bar) {
    y += bar_gap;
    const Rect track{card.x + pad, y, status_w, bar_h};
    dl.round_rect(track, bar_h * 0.5f, t.recess);
    const float fill_w = status_w * std::clamp(progress, 0.f, 1.f);
    if (fill_w > 1.f)
      dl.round_rect_grad({track.x, track.y, std::max(bar_h, fill_w), bar_h}, bar_h * 0.5f,
                         mix(t.accent, white(), t.dark ? 0.20f : 0.06f), t.accent);
    y += bar_h;
  }
  y += btn_gap;
  const Rect btn{card.x + pad, y, status_w, btn_h};
  if (running) {
    dl.round_rect(btn, 12.f, t.chip);
    dl.round_rect_stroke(btn, 12.f, t.line, 1.f);
    dl.text(btn, "Cancel export", fs(12.5f), t.text, FontRole::Semibold, Align::Center,
            TextAnchor::Middle, 1.f);
    app.hits.push_back({btn, ActExportCancel, 0});
  } else {
    dl.glow(btn.cx(), btn.cy() + 4.f, btn.w * 0.55f, with_alpha(t.accent, t.dark ? 0.30f : 0.20f));
    dl.round_rect_grad_v(btn, 12.f, mix(t.accent, white(), t.dark ? 0.26f : 0.10f), t.accent);
    const char* label = finished_ok ? "Export again" : "Export video";
    dl.text(btn, label, fs(12.5f), t.accent_fg, FontRole::Semibold, Align::Center,
            TextAnchor::Middle, 1.f);
    app.hits.push_back({btn, ActExportStart, 0});
  }
}

}  // namespace

void export_dims(const App& app, int* ow, int* oh) {
  int w = 1920, h = 1080;
  doc_dims(app, &w, &h);
  const int long_side = std::max(w, h);
  const int cap = 1920;
  if (long_side > cap) {
    const float k = static_cast<float>(cap) / static_cast<float>(long_side);
    w = static_cast<int>(std::lround(w * k));
    h = static_cast<int>(std::lround(h * k));
  }
  w = std::max(16, w & ~1);
  h = std::max(16, h & ~1);
  if (ow) *ow = w;
  if (oh) *oh = h;
}

void draw_export_image_layers(App& app, DrawList& dl, float t, int w, int h) {
  draw_image_layers(app, dl, Rect{0.f, 0.f, static_cast<float>(w), static_cast<float>(h)}, t);
}

void layout_editor(App& app, DrawList& dl, float w, float h) {
  const Theme t = app.light ? theme_light() : theme_dark();
  dl.rect({0, 0, w, h}, t.bg);
  dl.glow(-w * 0.1f, -30.f, w * 0.9f, with_alpha(t.accent, t.dark ? 0.12f : 0.08f));

  // ------------------------------------------------------------- top bar ---
  const float bar_h = 58.f;
  dl.round_rect_grad_v({0, 0, w, bar_h}, 0.f, mix(t.panel, t.card_top, 0.55f), t.panel);
  dl.line(0, bar_h, w, bar_h, t.line, 1.f);
  if (t.dark) dl.line(0, 0.5f, w, 0.5f, white(0.06f), 1.f);

  const Rect back{12.f, (bar_h - 34.f) * 0.5f, 34.f, 34.f};
  dl.round_rect(back, 11.f, t.chip);
  dl.round_rect_stroke(back, 11.f, t.line, 1.f);
  draw_icon(dl, Icon::ArrowLeft, back.inset(8.f), t.text, 1.8f);
  app.hits.push_back({{back.x - 4.f, (bar_h - 44.f) * 0.5f, 42.f, 44.f}, ActBackHome, 0});

  const float logo_sz = 24.f;
  const Rect logo{back.right() + 6.f, (bar_h - logo_sz) * 0.5f, logo_sz, logo_sz};
  dl.image(logo, "logo", 6.f, 1.f);

  const bool exporting = app.workspace == Workspace::Export;
  const char* exp_label = exporting ? "Close" : "Export";
  const float exp_tw = dl.text_width(exp_label, fs(12.5f), FontRole::Semibold);
  const float exp_icon = 15.f;
  const float exp_w = 12.f + exp_icon + 6.f + exp_tw + 12.f;
  const Rect exp_btn{w - 12.f - exp_w, (bar_h - 38.f) * 0.5f, exp_w, 38.f};
  dl.glow(exp_btn.cx(), exp_btn.cy() + 4.f, exp_w * 0.72f + 6.f,
          with_alpha(t.accent, t.dark ? 0.34f : 0.22f));
  dl.round_rect_grad_v(exp_btn, 12.f, mix(t.accent, white(), t.dark ? 0.26f : 0.10f), t.accent);
  dl.round_rect_stroke({exp_btn.x + 0.5f, exp_btn.y + 0.5f, exp_btn.w - 1.f, exp_btn.h - 1.f}, 11.5f,
                       white(t.dark ? 0.22f : 0.18f), 1.f);
  const float ex0 = exp_btn.x + 12.f;
  draw_icon(dl, exporting ? Icon::ArrowLeft : Icon::Download,
            {ex0, exp_btn.y + (38.f - exp_icon) * 0.5f, exp_icon, exp_icon}, t.accent_fg, 1.9f);
  dl.text({ex0 + exp_icon + 6.f, exp_btn.y, exp_tw + 6.f, 38.f}, exp_label, fs(12.5f),
          t.accent_fg, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({{exp_btn.x, (bar_h - 44.f) * 0.5f, exp_w, 44.f}, ActExport, 0});

  // Save, Undo and Settings (state bridge): square icon buttons left of Export.
  const float ib = 32.f, igap = 3.f;
  const float icon_y = (bar_h - ib) * 0.5f;
  const float hit_y = (bar_h - 44.f) * 0.5f;
  const Rect save_btn{exp_btn.x - 4.f - ib, icon_y, ib, ib};
  dl.round_rect(save_btn, 10.f, t.chip);
  dl.round_rect_stroke(save_btn, 10.f, t.line, 1.f);
  draw_icon(dl, Icon::Save, save_btn.inset(7.f), t.text_muted, 1.7f);
  app.hits.push_back({{save_btn.x - 5.f, hit_y, ib + 10.f, 44.f}, ActSave, 0});

  const Rect undo_btn{save_btn.x - igap - ib, icon_y, ib, ib};
  const bool can_undo = app.can_undo();
  dl.round_rect(undo_btn, 10.f, t.chip);
  dl.round_rect_stroke(undo_btn, 10.f, t.line, 1.f);
  draw_icon(dl, Icon::Undo, undo_btn.inset(7.f), can_undo ? t.text : t.text_dim, 1.7f);
  app.hits.push_back({{undo_btn.x - 5.f, hit_y, ib + 10.f, 44.f}, ActUndo, 0});

  // Settings: opens the Studio settings sheet (theme and info), like Home.
  const Rect gear_btn{undo_btn.x - igap - ib, icon_y, ib, ib};
  dl.round_rect(gear_btn, 10.f, t.chip);
  dl.round_rect_stroke(gear_btn, 10.f, t.line, 1.f);
  draw_icon(dl, Icon::Gear, gear_btn.inset(7.f), t.text_muted, 1.6f);
  app.hits.push_back({{gear_btn.x - 5.f, hit_y, ib + 10.f, 44.f}, ActHomeSettings, 0});

  const float title_x = logo.right() + 6.f;
  const float title_w = std::max(20.f, gear_btn.x - 7.f - title_x);
  // The dot marks unsaved edits.
  const std::string shown_title =
      app.project_dirty ? app.project_title + " \xE2\x80\xA2" : app.project_title;
  dl.text({title_x, 0, title_w, bar_h},
          elide(dl, shown_title, fs(13.5f), FontRole::Semibold, title_w), fs(13.5f),
          t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, -0.1f);

  // ------------------------------------------------ workspace tab strip ---
  const float ws_h = 46.f;
  const float ws_y = bar_h;
  app.ws_bar_rect = {0, ws_y, w, ws_h};
  dl.rect({0, ws_y, w, ws_h}, t.recess);
  dl.line(0, ws_y + ws_h, w, ws_y + ws_h, t.line, 1.f);

  struct TabGeom {
    float x, w;
  };
  TabGeom geom[kTabCount];
  const float tab_pad = 9.f, tab_gap = 6.f, tab_icon = 14.f;
  float tx = 8.f;
  for (int i = 0; i < kTabCount; ++i) {
    const float tw = tab_pad + tab_icon + 5.f +
                     dl.text_width(kTabs[i].label, fs(12.f), FontRole::Medium) + tab_pad;
    geom[i] = {tx, tw};
    tx += tw + tab_gap;
  }
  const float scroll_max = std::max(0.f, tx - tab_gap + 8.f - w);
  float scroll = std::max(0.f, std::min(app.ws_scroll, scroll_max));
  if (app.ws_show_active) {
    for (int i = 0; i < kTabCount; ++i) {
      if (kTabs[i].ws != app.workspace) continue;
      if (geom[i].x - 8.f < scroll) scroll = geom[i].x - 8.f;
      if (geom[i].x + geom[i].w + 8.f > scroll + w)
        scroll = geom[i].x + geom[i].w + 8.f - w;
    }
    app.ws_show_active = false;
  }
  scroll = std::max(0.f, std::min(scroll, scroll_max));
  app.ws_scroll = scroll;
  app.ws_scroll_max = scroll_max;

  dl.push_clip({0, ws_y, w, ws_h});
  for (int i = 0; i < kTabCount; ++i) {
    const bool active = kTabs[i].ws == app.workspace;
    const Rect r{geom[i].x - scroll, ws_y + 4.f, geom[i].w, 38.f};
    if (r.right() < -8.f || r.x > w + 8.f) continue;
    if (active) {
      // Active tab: elevated accent pill with a soft glow under it.
      ui_shadow(dl, r, 11.f, t.shadow.a * 0.8f);
      dl.glow(r.cx(), r.cy() + 3.f, r.w * 0.68f, with_alpha(t.accent, t.dark ? 0.26f : 0.16f));
      dl.round_rect_grad_v(r, 11.f, mix(t.accent, white(), t.dark ? 0.24f : 0.10f), t.accent);
    }
    const Colour fg = active ? t.accent_fg : t.text_muted;
    draw_icon(dl, kTabs[i].icon,
              {r.x + tab_pad, r.y + (r.h - tab_icon) * 0.5f, tab_icon, tab_icon}, fg,
              active ? 1.9f : 1.6f);
    dl.text({r.x + tab_pad + tab_icon + 5.f, r.y, r.w - tab_pad * 2.f - tab_icon - 5.f, r.h},
            kTabs[i].label, fs(12.f), fg, active ? FontRole::Semibold : FontRole::Medium,
            Align::Left, TextAnchor::Middle, 1.f);
    const float hx = std::max(0.f, r.x);
    const float hw = std::min(w, r.right()) - hx;
    if (hw > 16.f)
      app.hits.push_back({{hx, ws_y + 1.f, hw, 44.f}, ActWorkspace, static_cast<int>(kTabs[i].ws)});
  }
  dl.pop_clip();

  // -------------------------------------------------------------- body ----
  const float body_top = bar_h + ws_h;
  if (is_viewer_workspace(app.workspace)) {
    // Quick layer strip above the viewer, then the viewer, then the transport
    // bar, then the dock at the bottom of the screen. Edit shows the timeline
    // dock, Animation the graph editor, Compositing the effect stack of the
    // selected layer, and the inspector replaces the dock while it is open.
    const float strip_h = 42.f;
    layout_quick_strip(app, dl, t, w, body_top);
    const float view_top = body_top + strip_h;
    const float avail = std::max(0.f, h - view_top - kTransportH);
    float dock_h = 0.f;
    if (avail > 40.f) {
      dock_h = std::min(300.f, std::max(220.f, avail * 0.44f));
      dock_h = std::min(dock_h, avail * 0.62f);
    }
    const float dock_top = h - dock_h;
    const float trans_y = dock_top - kTransportH;
    layout_viewer(app, dl, t, w, h, view_top, trans_y);
    layout_transport(app, dl, t, w, trans_y);
    if (dock_h > 0.f) {
      if (app.inspector_open)
        layout_inspector(app, dl, t, w, h, dock_top, dock_h);
      else if (app.workspace == Workspace::Animation)
        layout_graph(app, dl, t, w, h, dock_top, dock_h);
      else if (app.workspace == Workspace::Compositing)
        layout_effects(app, dl, t, w, h, dock_top, dock_h);
      else {
        // Edit workspace: the Kotlin timeline overlay covers this dock area.
        app.compose_dock_rect = {0, dock_top, w, dock_h};
        dl.round_rect_grad_v({0, dock_top, w, dock_h}, 0.f, mix(t.panel, t.card_top, 0.35f),
                             t.panel);
        dl.line(0, dock_top, w, dock_top, t.line, 1.f);
      }
    }
  } else if (app.workspace == Workspace::Export) {
    layout_export(app, dl, t, w, h, body_top);
  } else if (app.workspace == Workspace::Nodes || app.workspace == Workspace::Stage3D ||
             app.workspace == Workspace::Color || app.workspace == Workspace::Audio ||
             app.workspace == Workspace::Script) {
    // Every workspace keeps the preview in view: a compact strip under the
    // tabs, then the workspace body below it.
    layout_mini_viewer(app, dl, t, w, body_top);
    const float ws_top = body_top + kMiniViewerH;
    if (app.workspace == Workspace::Nodes)
      layout_nodes(app, dl, t, w, h, ws_top);
    else if (app.workspace == Workspace::Stage3D)
      layout_stage3d(app, dl, t, w, h, ws_top);
    else if (app.workspace == Workspace::Color)
      layout_color(app, dl, t, w, h, ws_top);
    else if (app.workspace == Workspace::Audio)
      layout_audio(app, dl, t, w, h, ws_top);
    else
      layout_script(app, dl, t, w, h, ws_top);
  }
}

}  // namespace ui
}  // namespace ms
