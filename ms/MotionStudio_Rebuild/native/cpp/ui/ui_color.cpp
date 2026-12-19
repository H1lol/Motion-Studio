#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>

namespace ms {
namespace ui {

// Color workspace: scopes and colour finishing.
//
// Header with the Color title and the Reset chip. A second row switches the
// scope mode (Hist, Parade, Wave, Vector). The scope card plots synthetic
// scope data derived from the grade and the playhead; below it sit the Look
// LUT cycle chip with its intensity, then the grade sliders (Exposure,
// Contrast, Saturation, Temp, Tint, Highlights, Shadows, Lift, Gain). The
// content scrolls vertically when the screen is short.

namespace {

const char* kScopeNames[4] = {"Hist", "Parade", "Wave", "Vector"};

void fit_chips(const DrawList& dl, const char* const* labels, int n, float size, float avail,
               float* widths, float& pad, float& gap) {
  pad = 11.f;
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

// Synthetic scope bins (0 .. 100) for the red, green, blue and luma channels.
// They follow the grade and the playhead so every slider changes the plot.
void scope_curves(const App& app, float* rr, float* gg, float* bb, float* ll, int n) {
  const ColorGrade& g = app.grade;
  const float bright =
      std::clamp(std::pow(2.f, g.exposure) * (1.f + (g.highlights - g.shadows) * 0.004f) *
                     (1.f + g.lift * 0.8f) * g.gain,
                 0.2f, 2.2f);
  const float con = g.contrast / 100.f;
  const float sat = g.saturation / 100.f;
  const float temp = g.temperature / 100.f;
  const float tint = g.tint / 250.f;
  const float phase = app.current_time * 0.7f + static_cast<float>(app.layers.size()) * 0.37f;
  for (int i = 0; i < n; ++i) {
    const float x = static_cast<float>(i) / static_cast<float>(std::max(1, n - 1));
    const float bell = std::exp(-((x - 0.5f) * (x - 0.5f)) / 0.045f);
    const float wobble = 0.5f + 0.5f * std::sin(x * 5.3f + phase);
    const float raw = std::clamp(bell * (0.55f + 0.25f * wobble), 0.f, 1.f);
    float l = std::clamp(((raw - 0.5f) * con + 0.5f) * bright, 0.f, 1.f);
    const float spread = 1.f + (sat - 1.f) * 0.35f;
    rr[i] = std::clamp((l + temp * 0.18f + 0.06f * (1.f - l)) * spread, 0.f, 1.f) * 100.f;
    gg[i] = std::clamp((l - tint * 0.10f) * (1.f + (sat - 1.f) * 0.10f), 0.f, 1.f) * 100.f;
    bb[i] = std::clamp((l - temp * 0.18f + 0.05f * (1.f - l)) * spread, 0.f, 1.f) * 100.f;
    ll[i] = l * 100.f;
  }
}

void draw_scope(const App& app, DrawList& dl, Rect area, int mode) {
  constexpr int N = 25;
  float rr[N], gg[N], bb[N], ll[N];
  scope_curves(app, rr, gg, bb, ll, N);
  const Rect plot = area.inset(6.f);
  auto y_of = [&](float v) {
    return plot.bottom() - std::clamp(v, 0.f, 100.f) / 100.f * plot.h;
  };
  if (mode == 0) {
    const Colour grid = white(0.08f);
    for (int k = 1; k < 4; ++k) dl.line(plot.x, y_of(k * 25.f), plot.right(), y_of(k * 25.f), grid, 1.f);
    auto curve = [&](const float* v, Colour c) {
      for (int i = 0; i + 1 < N; ++i) {
        const float x0 = plot.x + plot.w * static_cast<float>(i) / (N - 1);
        const float x1 = plot.x + plot.w * static_cast<float>(i + 1) / (N - 1);
        dl.line(x0, y_of(v[i]), x1, y_of(v[i + 1]), c, 1.6f);
      }
    };
    curve(rr, with_alpha(hex(0xf43f5e), 0.9f));
    curve(gg, with_alpha(hex(0x34d399), 0.9f));
    curve(bb, with_alpha(hex(0x60a5fa), 0.9f));
    curve(ll, white(0.9f));
  } else if (mode == 1) {
    const float group_w = plot.w / 3.f;
    const float* ch[3] = {rr, gg, bb};
    const Colour cols[3] = {hex(0xf43f5e), hex(0x34d399), hex(0x60a5fa)};
    for (int c = 0; c < 3; ++c) {
      const float gx = plot.x + static_cast<float>(c) * group_w;
      const float bw = std::max(1.5f, group_w / N - 1.f);
      for (int i = 0; i < N; ++i) {
        const float x = gx + (static_cast<float>(i) / N) * (group_w - 3.f) + 1.5f;
        const float yt = std::max(plot.y, y_of(ch[c][i]));
        dl.rect({x, yt, bw, plot.bottom() - yt}, with_alpha(cols[c], 0.85f));
      }
    }
  } else if (mode == 2) {
    for (int i = 0; i < N; ++i) {
      const float x = plot.x + (static_cast<float>(i) / (N - 1)) * (plot.w - 5.f);
      const float yc = y_of(ll[i]);
      for (int s = -4; s <= 4; ++s)
        dl.rect({x, yc + static_cast<float>(s) * 2.4f, 4.f, 2.f}, with_alpha(hex(0xa78bfa), 0.75f));
    }
  } else {
    const float cxp = plot.cx(), cyp = plot.cy();
    const float rad = std::min(plot.w, plot.h) * 0.42f;
    dl.ring(cxp, cyp, rad, 1.2f, white(0.16f));
    dl.line(cxp - rad, cyp, cxp + rad, cyp, white(0.14f), 1.f);
    dl.line(cxp, cyp - rad, cxp, cyp + rad, white(0.14f), 1.f);
    const float sat_scale = std::clamp(app.grade.saturation / 100.f, 0.f, 2.f) * 0.65f;
    const float shx = (app.grade.temperature / 50.f) * rad * 0.4f;
    const float shy = (app.grade.tint / 50.f) * rad * 0.4f;
    for (int i = 0; i < N; ++i) {
      const float px = cxp + ((rr[i] - bb[i]) / 100.f) * rad * sat_scale + shx;
      const float py = cyp - ((gg[i] - (rr[i] + bb[i]) * 0.5f) / 100.f) * rad * sat_scale + shy;
      if (px > plot.x && px < plot.right() && py > plot.y && py < plot.bottom())
        dl.circle(px, py, 2.f, with_alpha(hex(0xa78bfa), 0.85f));
    }
  }
}

}  // namespace

void layout_color(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.viewer_bg);

  // --------------------------------------------------------------- header ---
  const float bar_h = 44.f;
  dl.rect({0, top, w, bar_h}, t.panel);
  dl.line(0, top + bar_h, w, top + bar_h, t.line, 1.f);
  dl.text({14.f, top, 90.f, bar_h}, "Color", fs(12.5f), t.text, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  const float chip_s = fs(10.5f);
  const float reset_w =
      9.f + 12.f + 4.f + dl.text_width("Reset", chip_s, FontRole::Semibold) + 10.f;
  const Rect reset_r{w - 10.f - reset_w, top + (bar_h - 30.f) * 0.5f, reset_w, 30.f};
  chip_button(dl, reset_r, "Reset", chip_s, t, false, false, static_cast<int>(Icon::Refresh));
  app.hits.push_back({{reset_r.x - 4.f, top, reset_r.w + 8.f, bar_h}, ActGradeReset, 0});

  // ----------------------------------------------------------- scope modes ---
  float y = top + bar_h;
  const float row2 = 40.f;
  dl.rect({0, y, w, row2}, t.panel_alt);
  dl.line(0, y + row2, w, y + row2, t.line, 1.f);
  float widths[4] = {0, 0, 0, 0};
  float pad = 11.f, gap = 3.f;
  fit_chips(dl, kScopeNames, 4, fs(10.f), w - 20.f, widths, pad, gap);
  float total = gap * 3.f;
  for (float v : widths) total += v;
  float sx = std::max(10.f, (w - total) * 0.5f);
  for (int i = 0; i < 4; ++i) {
    const Rect r{sx, y + (row2 - 28.f) * 0.5f, widths[i], 28.f};
    const bool active = app.scope_mode == i;
    if (active) {
      dl.round_rect(r, 9.f, with_alpha(t.accent, t.dark ? 0.22f : 0.14f));
      dl.round_rect_stroke(r, 9.f, with_alpha(t.accent, 0.6f), 1.f);
    } else {
      dl.round_rect(r, 9.f, t.chip);
      dl.round_rect_stroke(r, 9.f, t.line_soft, 1.f);
    }
    dl.text(r, kScopeNames[i], fs(10.f), active ? t.accent : t.text_muted, FontRole::Semibold,
            Align::Center, TextAnchor::Middle, 1.f);
    app.hits.push_back({{r.x - 1.f, y, r.w + 2.f, row2}, ActScopeMode, i});
    sx += widths[i] + gap;
  }
  y += row2;

  // ---------------------------------------------------------- scroll area ---
  const float content_top = y;
  const float content_h = std::max(0.f, h - content_top);
  app.page_rect = {0, content_top, w, content_h};
  const float scope_h = 150.f;
  const float row_h = 40.f;
  const float total_h = 8.f + scope_h + 10.f + 42.f + 10.f * row_h + 12.f;
  app.page_scroll_max = std::max(0.f, total_h - content_h);
  app.page_scroll = std::clamp(app.page_scroll, 0.f, app.page_scroll_max);

  dl.push_clip({0, content_top, w, content_h});
  float cy = content_top + 8.f - app.page_scroll;

  // Scope card.
  const Rect sc{10.f, cy, w - 20.f, scope_h};
  dl.round_rect(sc, 10.f, hex(0x09090d));
  dl.round_rect_stroke(sc, 10.f, t.line_soft, 1.f);
  draw_scope(app, dl, sc, std::clamp(app.scope_mode, 0, 3));
  cy += scope_h + 10.f;

  // Look LUT row.
  const Rect lr{10.f, cy, w - 20.f, 40.f};
  dl.text({lr.x + 2.f, lr.y, 40.f, lr.h}, "Look", fs(10.5f), t.text_muted, FontRole::Medium,
          Align::Left, TextAnchor::Middle, 1.f);
  const Rect lut_r{lr.x + 44.f, lr.y + 4.f, lr.w - 44.f - 56.f, 32.f};
  dl.round_rect(lut_r, 9.f, t.chip);
  dl.round_rect_stroke(lut_r, 9.f, t.line, 1.f);
  dl.text(lut_r, elide(dl, look_lut_name(app.grade.lut), fs(10.5f), FontRole::Semibold, lut_r.w - 12.f),
          fs(10.5f), t.text, FontRole::Semibold, Align::Center, TextAnchor::Middle, 1.f);
  dl.text({lr.x + lr.w - 52.f, lr.y, 52.f, lr.h},
          fmt_value(app.grade.lut_intensity, 0, "%"), fs(10.f), t.accent, FontRole::Mono,
          Align::Right, TextAnchor::Middle, 1.f);
  app.hits.push_back({lut_r, ActLutCycle, 0});
  cy += 42.f + 8.f;

  // Grade sliders.
  struct GradeSlider {
    int id;
    const char* label;
    float lo, hi, step;
    int decimals;
    const char* unit;
    float* value;
  };
  const ColorGrade& g = app.grade;
  (void)g;
  const GradeSlider sliders[10] = {
      {SlGradeExposure, "Exposure", -2.f, 2.f, 0.05f, 2, " EV", const_cast<float*>(&app.grade.exposure)},
      {SlGradeContrast, "Contrast", 50.f, 150.f, 1.f, 0, "%", const_cast<float*>(&app.grade.contrast)},
      {SlGradeSaturation, "Saturation", 0.f, 200.f, 1.f, 0, "%", const_cast<float*>(&app.grade.saturation)},
      {SlGradeTemperature, "Temp", -50.f, 50.f, 1.f, 0, "", const_cast<float*>(&app.grade.temperature)},
      {SlGradeTint, "Tint", -50.f, 50.f, 1.f, 0, "", const_cast<float*>(&app.grade.tint)},
      {SlGradeHighlights, "Highlights", -50.f, 50.f, 1.f, 0, "", const_cast<float*>(&app.grade.highlights)},
      {SlGradeShadows, "Shadows", -50.f, 50.f, 1.f, 0, "", const_cast<float*>(&app.grade.shadows)},
      {SlGradeLift, "Lift", -0.25f, 0.25f, 0.01f, 2, "", const_cast<float*>(&app.grade.lift)},
      {SlGradeGain, "Gain", 0.5f, 1.5f, 0.02f, 2, "", const_cast<float*>(&app.grade.gain)},
      {SlGradeLut, "LUT Mix", 0.f, 100.f, 1.f, 0, "%", const_cast<float*>(&app.grade.lut_intensity)},
  };
  for (const GradeSlider& s : sliders) {
    const float v = *s.value;
    slider_row(app, dl, t, {10.f, cy, w - 20.f, row_h}, s.id, s.label, s.lo, s.hi, s.step, v,
               fmt_value(v, s.decimals, s.unit));
    cy += row_h;
  }
  dl.pop_clip();
}

}  // namespace ui
}  // namespace ms
