#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>

namespace ms {
namespace ui {

// 3D workspace: stage viewport and material panel.
//
// Row 1 has the title and the Reset chip. Row 2 has the four shading chips
// (Wireframe, Solid, Material, Rendered). The viewport paints a perspective
// grid and one projected shape per layer (plane card, studio rig, torus knot,
// heightfield, particle cloud); the selected layer gets corner brackets and
// the shapes respond to the inspector transform values, Z depth and orbit.
// The layer chip strip selects the layer; the panel holds the geometry cycle
// and the sliders (Z depth, Rotate X/Y, Roughness, Metalness, Camera FOV,
// Orbit Y).

namespace {

const char* kShadeNames[4] = {"Wireframe", "Solid", "Material", "Rendered"};
const char* kGeomNames[6] = {"Plane Card", "Studio Rig", "Torus Knot", "Heightfield",
                             "Particles", "Imported Mesh"};

void fit_chips(const DrawList& dl, const char* const* labels, int n, float size, float avail,
               float* widths, float& pad, float& gap) {
  pad = 9.f;
  gap = 3.f;
  float total = 0.f;
  for (int pass = 0; pass < 4; ++pass) {
    total = gap * static_cast<float>(n - 1);
    for (int i = 0; i < n; ++i) {
      widths[i] = pad * 2.f + dl.text_width(labels[i], size, FontRole::Semibold);
      total += widths[i];
    }
    if (total <= avail) return;
    pad = std::max(4.f, pad - 2.f);
    gap = std::max(2.f, gap - 1.f);
  }
  if (total > avail && total > 0.f) {
    const float k = avail / total;
    for (int i = 0; i < n; ++i) widths[i] *= k;
    gap *= k;
  }
}

struct StageShape {
  float ox, oy, sc;
  Rect bounds;
};

StageShape project_layer(const App& app, int i, const Rect& vp, float horizon) {
  const Layer& l = app.layers[static_cast<size_t>(i)];
  const float lx = app.eval_prop(i, static_cast<int>(Prop::X), app.current_time);
  const float ly = app.eval_prop(i, static_cast<int>(Prop::Y), app.current_time);
  const float ls = app.eval_prop(i, static_cast<int>(Prop::Scale), app.current_time);
  const float sc = std::clamp(ls / 100.f, 0.25f, 2.2f) * std::max(0.3f, 1.f - l.z / 900.f);
  StageShape s;
  s.sc = sc;
  s.ox = vp.cx() + lx * 0.10f + (app.orbit_yaw - 28.f) * 0.8f + l.rot_y * 0.6f -
         static_cast<float>(i) * 8.f;
  s.oy = horizon - vp.h * 0.05f + ly * 0.08f - l.z * 0.06f + static_cast<float>(i) * 10.f +
         (app.orbit_pitch - 18.f) * 0.8f + l.rot_x * 0.3f;
  s.bounds = {s.ox - 54.f * sc, s.oy - 42.f * sc, 108.f * sc, 84.f * sc};
  return s;
}

}  // namespace

void layout_stage3d(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.viewer_bg);

  // --------------------------------------------------------------- row 1 ---
  const float r1 = 40.f;
  dl.rect({0, top, w, r1}, t.panel);
  draw_icon(dl, Icon::Cube, {12.f, top + 12.f, 16.f, 16.f}, t.accent, 1.6f);
  dl.text({34.f, top, 130.f, r1}, "3D Stage", fs(12.f), t.text, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  const float chip_s = fs(10.5f);
  const float reset_w =
      9.f + 12.f + 4.f + dl.text_width("Reset", chip_s, FontRole::Semibold) + 10.f;
  const Rect reset_r{w - 10.f - reset_w, top + (r1 - 28.f) * 0.5f, reset_w, 28.f};
  chip_button(dl, reset_r, "Reset", chip_s, t, false, false, static_cast<int>(Icon::Refresh));
  app.hits.push_back({{reset_r.x - 4.f, top, reset_r.w + 8.f, r1}, ActStageReset, 0});

  // --------------------------------------------------------------- row 2 ---
  float y = top + r1;
  const float r2 = 40.f;
  dl.rect({0, y, w, r2}, t.panel_alt);
  dl.line(0, y + r2, w, y + r2, t.line, 1.f);
  const float sh_s = fs(10.f);
  float sh_w[4] = {0, 0, 0, 0};
  float spad = 9.f, sgap = 3.f;
  fit_chips(dl, kShadeNames, 4, sh_s, w - 16.f, sh_w, spad, sgap);
  float total = sgap * 3.f;
  for (float v : sh_w) total += v;
  float sx = std::max(8.f, (w - total) * 0.5f);
  for (int i = 0; i < 4; ++i) {
    const Rect r{sx, y + (r2 - 28.f) * 0.5f, sh_w[i], 28.f};
    const bool active = app.shading_mode == i;
    if (active) {
      dl.round_rect_grad(r, 9.f, t.accent, mix(t.accent, white(), t.dark ? 0.26f : 0.10f));
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line_soft, 1.f);
    }
    dl.text(r, elide(dl, kShadeNames[i], sh_s, FontRole::Semibold, r.w - 6.f), sh_s,
            active ? t.accent_fg : t.text_muted, FontRole::Semibold, Align::Center,
            TextAnchor::Middle, 1.f);
    app.hits.push_back({{r.x - 1.f, y, r.w + 2.f, r2}, ActShading, i});
    sx += sh_w[i] + sgap;
  }
  y += r2;

  // ------------------------------------------------------------ viewport ----
  const float body_h = std::max(0.f, h - y);
  const float strip_h = 38.f;
  float panel_h = std::clamp(body_h * 0.48f, 230.f, 360.f);
  if (body_h - panel_h - strip_h < 120.f)
    panel_h = std::max(170.f, body_h - strip_h - 120.f);
  const float panel_top = h - panel_h;
  const float strip_top = panel_top - strip_h;
  const Rect vp{8.f, y + 6.f, w - 16.f, std::max(60.f, strip_top - y - 10.f)};
  const float horizon = vp.y + vp.h * 0.46f;

  dl.round_rect(vp, 12.f, hex(0x0c0c12));
  dl.push_clip(vp);
  dl.glow(vp.cx(), vp.y + vp.h * 0.34f, vp.w * 0.75f, with_alpha(t.accent, 0.18f));
  // Perspective floor grid, shifted by the orbit yaw.
  const float vpx = vp.cx() + app.orbit_yaw * 1.4f;
  dl.line(vp.x, horizon, vp.right(), horizon, with_alpha(t.accent, 0.30f), 1.f);
  for (int i = -5; i <= 5; ++i) {
    const float bx = vpx + static_cast<float>(i) * vp.w * 0.20f;
    dl.line(vpx, horizon, bx, vp.bottom(), with_alpha(t.accent, 0.13f), 1.f);
  }
  for (int i = 1; i <= 5; ++i) {
    const float f = static_cast<float>(i) / 5.f;
    const float gy = horizon + (vp.bottom() - horizon) * f * f;
    dl.line(vp.x, gy, vp.right(), gy, with_alpha(t.accent, 0.10f), 1.f);
  }
  // Navigation gizmo (top right): pivot ring with three coloured axis balls.
  {
    const float gx = vp.right() - 32.f, gy = vp.y + 34.f;
    const float yaw = app.orbit_yaw * 0.02f;
    dl.ring(gx, gy, 19.f, 1.f, white(0.14f));
    struct AxisEnd {
      float ax, ay;
      Colour c;
      const char* label;
    };
    const AxisEnd axes[3] = {
        {std::cos(yaw) * 15.f, -15.f, hex(0x10b981), "Y"},
        {15.f, std::sin(yaw) * 6.f, hex(0xf43f5e), "X"},
        {-std::cos(yaw) * 13.f, 10.f, hex(0x60a5fa), "Z"},
    };
    for (const AxisEnd& a : axes)
      dl.line(gx, gy, gx + a.ax, gy + a.ay, with_alpha(a.c, 0.85f), 1.4f);
    for (const AxisEnd& a : axes) {
      const float ex = gx + a.ax, ey = gy + a.ay;
      dl.circle(gx, gy, 2.2f, white(0.55f));
      dl.circle(ex, ey, 6.4f, a.c);
      dl.text({ex - 8.f, ey - 6.2f, 16.f, 12.4f}, a.label, fs(6.5f), hex(0x0b0f18),
              FontRole::Bold, Align::Center, TextAnchor::Middle, 1.f);
    }
  }
  // Viewport label (top left): view name and the active shading mode.
  {
    const std::string vlabel = std::string("User Perspective \xC2\xB7 ") +
                               kShadeNames[std::clamp(app.shading_mode, 0, 3)];
    const float ls = fs(8.5f);
    const float lw = dl.text_width(vlabel, ls, FontRole::Medium);
    const Rect lp{vp.x + 8.f, vp.y + 8.f, lw + 16.f, 20.f};
    dl.round_rect(lp, 7.f, with_alpha(t.panel, 0.72f));
    dl.round_rect_stroke(lp, 7.f, t.line_soft, 1.f);
    dl.text(lp, vlabel, ls, t.text_muted, FontRole::Medium, Align::Center, TextAnchor::Middle,
            1.f);
  }

  const int nl = static_cast<int>(app.layers.size());
  if (nl == 0) {
    dl.text({vp.x + 16.f, vp.y, vp.w - 32.f, vp.h}, "No layers to stage", fs(11.f), t.text_muted,
            FontRole::Medium, Align::Center, TextAnchor::Middle, 1.f);
  }
  for (int i = 0; i < nl; ++i) {
    const Layer& l = app.layers[static_cast<size_t>(i)];
    const StageShape s = project_layer(app, i, vp, horizon);
    const bool sel = i == app.selected_layer;
    const Colour tag = hex(l.tag);
    const Colour stroke = sel ? t.accent : with_alpha(tag, 0.9f);
    const float sw = sel ? 2.f : 1.f;
    if (s.bounds.right() < vp.x || s.bounds.x > vp.right()) continue;
    switch (l.geometry) {
      case 1: {  // studio rig: ring + core
        dl.ring(s.ox, s.oy, 30.f * s.sc, std::max(2.f, 4.f * s.sc), tag);
        dl.circle(s.ox, s.oy, 10.f * s.sc, hex(0x38bdf8));
        if (sel) dl.ring(s.ox, s.oy, 37.f * s.sc, 1.5f, t.accent);
        break;
      }
      case 2: {  // torus knot: two rings
        dl.ring(s.ox, s.oy, 28.f * s.sc, std::max(2.5f, 5.f * s.sc), tag);
        dl.ring(s.ox, s.oy, 12.f * s.sc, std::max(1.5f, 3.f * s.sc),
                mix(tag, white(), 0.35f));
        if (sel) dl.ring(s.ox, s.oy, 36.f * s.sc, 1.5f, t.accent);
        break;
      }
      case 3: {  // heightfield: wavy grid
        const float hw = 44.f * s.sc, hh = 26.f * s.sc;
        for (int r = 0; r <= 4; ++r) {
          const float fy = s.oy - hh + static_cast<float>(r) * hh * 0.5f;
          const float wave = std::sin(static_cast<float>(r) * 1.7f + l.rot_y * 0.03f) * 5.f * s.sc;
          dl.line(s.ox - hw, fy + wave, s.ox + hw, fy - wave, with_alpha(tag, 0.85f), 1.3f);
        }
        for (int c = 0; c <= 5; ++c) {
          const float fx = s.ox - hw + static_cast<float>(c) * hw * 0.4f;
          const float wave = std::sin(static_cast<float>(c) * 1.3f + l.rot_x * 0.03f) * 4.f * s.sc;
          dl.line(fx + wave, s.oy - hh, fx - wave, s.oy + hh, with_alpha(tag, 0.55f), 1.f);
        }
        break;
      }
      case 4: {  // particle cloud
        for (int k = 0; k < 14; ++k) {
          const float a = static_cast<float>(k) * 0.52f + l.rot_y * 0.03f;
          const float rr = (20.f + static_cast<float>(k % 4) * 9.f) * s.sc;
          dl.circle(s.ox + std::cos(a) * rr, s.oy + std::sin(a) * rr * 0.55f, 2.4f,
                    mix(tag, white(), 0.5f));
        }
        break;
      }
      case 5: {  // imported mesh: wireframe box from the mesh bounds
        const float ex = std::fabs(l.mesh_max[0] - l.mesh_min[0]);
        const float ey = std::fabs(l.mesh_max[1] - l.mesh_min[1]);
        const float ez = std::fabs(l.mesh_max[2] - l.mesh_min[2]);
        const float big = std::max(0.001f, std::max(ex, std::max(ey, ez)));
        const float bw = std::clamp(ex / big, 0.25f, 1.f) * 66.f * s.sc;
        const float bh = std::clamp(ey / big, 0.25f, 1.f) * 66.f * s.sc;
        const float depth = std::clamp(ez / big, 0.15f, 1.f);
        const float dx = (10.f + 8.f * depth) * s.sc;
        const float dy = -(6.f + 6.f * depth) * s.sc;
        const Rect front{s.ox - bw * 0.5f, s.oy - bh * 0.5f - dy * 0.5f, bw, bh};
        const Rect back{front.x + dx, front.y + dy, bw, bh};
        const Colour edge = with_alpha(tag, 0.55f);
        dl.round_rect(back, 2.f, with_alpha(tag, 0.10f));
        dl.round_rect_stroke(back, 2.f, edge, 1.f);
        dl.line(front.x, front.y, back.x, back.y, edge, 1.f);
        dl.line(front.right(), front.y, back.right(), back.y, edge, 1.f);
        dl.line(front.x, front.bottom(), back.x, back.bottom(), edge, 1.f);
        dl.line(front.right(), front.bottom(), back.right(), back.bottom(), edge, 1.f);
        dl.round_rect(front, 2.f, with_alpha(tag, 0.16f));
        dl.round_rect_stroke(front, 2.f, sel ? t.accent : with_alpha(tag, 0.95f), sw + 0.4f);
        const std::string info = std::to_string(l.mesh_vertices) + " verts";
        dl.text({s.ox - 60.f * s.sc, front.bottom() + 3.f, 120.f * s.sc, 16.f},
                elide(dl, info, fs(8.5f), FontRole::Mono, 120.f * s.sc), fs(8.5f),
                with_alpha(hex(0xf0f3fb), 0.82f), FontRole::Mono, Align::Center,
                TextAnchor::Middle, 1.f);
        break;
      }
      default: {  // plane card with the layer name
        const Rect card{s.ox - 46.f * s.sc, s.oy - 24.f * s.sc, 92.f * s.sc, 48.f * s.sc};
        dl.round_rect(card, 8.f, mix(hex(0x111725), tag, 0.55f));
        dl.round_rect_stroke(card, 8.f, stroke, sw);
        const float ts = std::clamp(9.5f * s.sc, 8.f, 13.f);
        dl.text(card, elide(dl, l.name, ts, FontRole::Semibold, card.w - 10.f), ts,
                with_alpha(hex(0xf0f3fb), 0.95f), FontRole::Semibold, Align::Center,
                TextAnchor::Middle, 1.f);
        break;
      }
    }
    if (sel && l.geometry != 0) {
      // Selection brackets around the projected shape.
      const float bx0 = s.bounds.x + 8.f, by0 = s.bounds.y + 8.f;
      const float bx1 = s.bounds.right() - 8.f, by1 = s.bounds.bottom() - 8.f;
      const float len = std::min(14.f, std::min(bx1 - bx0, by1 - by0) * 0.3f);
      dl.line(bx0, by0, bx0 + len, by0, t.accent, 1.8f);
      dl.line(bx0, by0, bx0, by0 + len, t.accent, 1.8f);
      dl.line(bx1, by0, bx1 - len, by0, t.accent, 1.8f);
      dl.line(bx1, by0, bx1, by0 + len, t.accent, 1.8f);
      dl.line(bx0, by1, bx0 + len, by1, t.accent, 1.8f);
      dl.line(bx0, by1, bx0, by1 - len, t.accent, 1.8f);
      dl.line(bx1, by1, bx1 - len, by1, t.accent, 1.8f);
      dl.line(bx1, by1, bx1, by1 - len, t.accent, 1.8f);
    }
    // Hit region: the shape box clipped to the viewport.
    const float hx0 = std::clamp(s.bounds.x, vp.x, vp.right());
    const float hy0 = std::clamp(s.bounds.y, vp.y, vp.bottom());
    const float hx1 = std::clamp(s.bounds.right(), vp.x, vp.right());
    const float hy1 = std::clamp(s.bounds.bottom(), vp.y, vp.bottom());
    if (hx1 - hx0 > 16.f && hy1 - hy0 > 16.f)
      app.hits.push_back({{hx0, hy0, hx1 - hx0, hy1 - hy0}, ActLayerSelect, i});
  }
  dl.pop_clip();
  dl.round_rect_stroke(vp, 12.f, with_alpha(t.border_strong, 0.7f), 1.f);

  // --------------------------------------------------------- layer strip ----
  dl.rect({0, strip_top, w, strip_h}, t.panel_alt);
  dl.line(0, strip_top, w, strip_top, t.line_soft, 1.f);
  dl.line(0, strip_top + strip_h, w, strip_top + strip_h, t.line, 1.f);
  float lx = 10.f;
  if (nl == 0) {
    dl.text({12.f, strip_top, w - 24.f, strip_h}, "No layers", fs(10.f), t.text_dim,
            FontRole::Body, Align::Left, TextAnchor::Middle, 1.f);
  }
  for (int i = 0; i < nl && i < 16; ++i) {
    const Layer& l = app.layers[static_cast<size_t>(i)];
    const float ts = fs(10.f);
    const float name_w = std::min(78.f, dl.text_width(l.name, ts, FontRole::Semibold));
    const float cw = 8.f + 6.f + 4.f + name_w + 9.f;
    if (lx + cw > w - 6.f) break;
    const Rect r{lx, strip_top + 5.f, cw, 28.f};
    const bool sel = i == app.selected_layer;
    if (sel) {
      dl.round_rect(r, 9.f, with_alpha(t.accent, t.dark ? 0.20f : 0.14f));
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, 0.6f), 1.f);
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line_soft, 1.f);
    }
    dl.circle(r.x + 11.f, r.cy(), 3.f, hex(l.tag));
    dl.text({r.x + 18.f, r.y, name_w + 1.f, r.h},
            elide(dl, l.name, ts, FontRole::Semibold, name_w), ts,
            sel ? t.text : t.text_muted, FontRole::Semibold, Align::Left, TextAnchor::Middle,
            1.f);
    app.hits.push_back({{r.x, strip_top, r.w, strip_h}, ActLayerSelect, i});
    lx += cw + 6.f;
  }

  // --------------------------------------------------------------- panel ----
  dl.rect({0, panel_top, w, panel_h}, t.panel);
  dl.line(0, panel_top, w, panel_top, t.line, 1.f);
  float py = panel_top + 8.f;
  dl.text({14.f, py, w - 28.f, 18.f}, "3D STAGE & MATERIAL", fs(9.5f), t.text_muted,
          FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 1.0f);
  py += 22.f;

  const bool has_layer =
      app.selected_layer >= 0 && app.selected_layer < static_cast<int>(app.layers.size());
  if (!has_layer) {
    dl.text({14.f, py, w - 28.f, std::max(0.f, panel_top + panel_h - py - 8.f)},
            "Select a layer to stage it.", fs(10.5f), t.text_muted, FontRole::Body,
            Align::Center, TextAnchor::Middle, 1.f);
    return;
  }

  // Geometry cycle row.
  {
    Layer& layer = app.layers[static_cast<size_t>(app.selected_layer)];
    const Rect row{10.f, py, w - 20.f, 36.f};
    dl.text({row.x, row.y, 76.f, row.h}, "Geometry", fs(10.5f), t.text_muted, FontRole::Medium,
            Align::Left, TextAnchor::Middle, 1.f);
    const Rect cr{row.x + 78.f, row.y + 3.f, row.w - 78.f, 30.f};
    dl.round_rect(cr, 9.f, t.chip);
    dl.round_rect_stroke(cr, 9.f, t.line, 1.f);
    const int gi = std::clamp(layer.geometry, 0, 5);
    dl.text(cr, elide(dl, kGeomNames[gi], fs(10.f), FontRole::Semibold, cr.w - 10.f), fs(10.f),
            t.text, FontRole::Semibold, Align::Center, TextAnchor::Middle, 1.f);
    app.hits.push_back({row, ActGeomCycle, 0});
    py += 38.f;
  }

  struct StageSlider {
    int id;
    const char* label;
    float lo, hi, step;
    int decimals;
    const char* unit;
  };
  static const StageSlider kSliders[7] = {
      {SlStageZ, "Z Depth", -400.f, 400.f, 10.f, 0, " px"},
      {SlStageRotX, "Rotate X", -90.f, 90.f, 1.f, 0, "\xC2\xB0"},
      {SlStageRotY, "Rotate Y", -90.f, 90.f, 1.f, 0, "\xC2\xB0"},
      {SlStageRough, "Roughness", 0.f, 1.f, 0.05f, 2, ""},
      {SlStageMetal, "Metalness", 0.f, 1.f, 0.05f, 2, ""},
      {SlStageFov, "Camera FOV", 20.f, 90.f, 1.f, 0, "\xC2\xB0"},
      {SlStageOrbit, "Orbit Y", -90.f, 90.f, 1.f, 0, "\xC2\xB0"},
  };
  const float avail = std::max(40.f, panel_top + panel_h - py - 6.f);
  const float row_h = std::clamp(avail / 7.f, 22.f, 38.f);
  const Layer& layer = app.layers[static_cast<size_t>(app.selected_layer)];
  for (const StageSlider& s : kSliders) {
    float v = 0.f;
    switch (s.id) {
      case SlStageZ:
        v = layer.z;
        break;
      case SlStageRotX:
        v = layer.rot_x;
        break;
      case SlStageRotY:
        v = layer.rot_y;
        break;
      case SlStageRough:
        v = layer.roughness;
        break;
      case SlStageMetal:
        v = layer.metalness;
        break;
      case SlStageFov:
        v = static_cast<float>(app.camera_fov);
        break;
      default:
        v = app.orbit_yaw;
        break;
    }
    slider_row(app, dl, t, {10.f, py, w - 20.f, row_h}, s.id, s.label, s.lo, s.hi, s.step, v,
               fmt_value(v, s.decimals, s.unit));
    py += row_h;
  }
}

}  // namespace ui
}  // namespace ms
