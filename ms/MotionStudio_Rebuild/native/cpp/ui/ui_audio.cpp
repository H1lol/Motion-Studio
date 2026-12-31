#include "ui_internal.hpp"
#include <algorithm>
#include <cmath>

namespace ms {
namespace ui {

// Audio workspace: mixer and meters.
//
// Header with the Audio title, sample rate, the peak readout and the Tone
// chip (plays a test tone so the meters and waveform move). The scrollable
// content starts with the Master card (waveform, meter, gain slider) and then
// one card per layer: Solo / Mute, meter, Gain, Pan, Fade In / Out and the
// three-band EQ. Content scrolls vertically on short screens.

namespace {

constexpr int kTrackFields = 7;  // gain, pan, fade in, fade out, eq low, mid, high

float master_level(const App& app) {
  if (!(app.is_playing || app.audio_tone)) return 0.02f;
  const float lv = 0.30f + (app.master_gain_db + 36.f) / 48.f * 0.55f +
                   0.10f * std::sin(app.current_time * 7.f);
  return std::clamp(lv, 0.02f, 1.f);
}

float track_level(const App& app, int i, bool any_solo) {
  const Layer& l = app.layers[static_cast<size_t>(i)];
  if (l.muted) return 0.f;
  float lv = master_level(app) * (0.55f + (l.audio_gain + 36.f) / 48.f * 0.45f);
  if (any_solo && !l.solo) lv *= 0.22f;
  return std::clamp(lv, 0.f, 1.f);
}

float bar_mag(const App& app, int i) {
  const bool live = app.is_playing || app.audio_tone;
  if (live)
    return std::min(1.f, std::fabs(std::sin(app.current_time * 7.f + static_cast<float>(i) * 0.45f)) *
                                0.72f + 0.12f);
  return 0.18f + std::fabs(std::sin(static_cast<float>(i) * 0.6f)) * 0.25f;
}

std::string pan_text(float pan) {
  const int p = static_cast<int>(std::lround(pan));
  if (p == 0) return "C";
  return (p < 0 ? "L" : "R") + std::to_string(std::abs(p));
}

std::string eq_text(float v) {
  const int n = static_cast<int>(std::lround(v));
  return n > 0 ? "+" + std::to_string(n) : std::to_string(n);
}

float fade_max(float duration) {
  return std::max(0.5f, std::min(3.f, std::round(duration * 50.f) / 100.f));
}

}  // namespace

void layout_audio(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.viewer_bg);

  // --------------------------------------------------------------- header ---
  const float bar_h = kWsHeaderH;
  const std::string fmt_txt = "48k \xC2\xB7 2ch";
  const float sub_x = ws_header(dl, t, w, top, Icon::Activity, "Audio", fmt_txt.c_str());

  const float chip_s = fs(10.5f), chip_h = 30.f;
  const float tone_w = 9.f + 12.f + 4.f + dl.text_width("Tone", chip_s, FontRole::Semibold) + 10.f;
  const Rect tone_r{w - 10.f - tone_w, top + (bar_h - chip_h) * 0.5f, tone_w, chip_h};
  chip_button(dl, tone_r, "Tone", chip_s, t, false, app.audio_tone,
              static_cast<int>(Icon::Activity));
  app.hits.push_back({{tone_r.x - 3.f, top, tone_r.w + 6.f, bar_h}, ActAudioTone, 0});

  // Peak readout between the title group and the Tone chip.
  const float mlevel = master_level(app);
  const float mpeak_db = mlevel > 0.001f ? 20.f * std::log10(mlevel) : -60.f;
  const std::string peak_txt =
      "PEAK " + std::to_string(static_cast<int>(std::lround(mpeak_db))) + " dBFS";
  const float peak_s = fs(9.f);
  const float peak_x = sub_x + dl.text_width(fmt_txt, fs(9.5f), FontRole::Mono) + 10.f;
  const float peak_w = std::max(10.f, tone_r.x - 8.f - peak_x);
  dl.text({peak_x, top, peak_w, bar_h},
          elide(dl, peak_txt, peak_s, FontRole::Mono, peak_w), peak_s, t.accent, FontRole::Mono,
          Align::Left, TextAnchor::Middle, 1.f);

  // ---------------------------------------------------------- scroll area ---
  const float content_top = top + bar_h;
  const float content_h = std::max(0.f, h - content_top);
  app.page_rect = {0, content_top, w, content_h};

  const int nl = static_cast<int>(app.layers.size());
  const float pad = 10.f;
  const float card_w = w - 2.f * pad;
  const float master_h = 128.f;
  const float cell_h = 34.f;
  const float track_h = 8.f + 28.f + 6.f + 6.f + 3.f * (cell_h + 4.f) + 8.f;
  // Audio layers carry a Split Vocals button under their sliders.
  const float split_extra = 40.f;
  float cards_h = 0.f;
  for (const Layer& l : app.layers)
    cards_h += track_h + (l.kind == 2 ? split_extra : 0.f) + 8.f;
  const float total_h = 8.f + master_h + 8.f + (nl == 0 ? 64.f : cards_h) + 8.f;
  app.page_scroll_max = std::max(0.f, total_h - content_h);
  app.page_scroll = std::clamp(app.page_scroll, 0.f, app.page_scroll_max);

  dl.push_clip({0, content_top, w, content_h});
  float y = content_top + 8.f - app.page_scroll;

  // --------------------------------------------------------- master card ---
  {
    const Rect mc{pad, y, card_w, master_h};
    ui_card(dl, t, mc, 14.f);
    dl.round_rect_stroke(mc, 14.f, with_alpha(t.accent, 0.65f), 1.f);
    const float ix = mc.x + 10.f, iw = mc.w - 20.f;
    dl.text({ix, mc.y + 8.f, 80.f, 20.f}, "Master", fs(11.f), t.text, FontRole::Semibold,
            Align::Left, TextAnchor::Middle, 1.f);
    const std::string gain_txt = fmt_value(app.master_gain_db, 1, " dB");
    dl.text({ix, mc.y + 8.f, iw, 20.f}, gain_txt, fs(10.f), t.accent, FontRole::Mono,
            Align::Right, TextAnchor::Middle, 1.f);
    // Waveform.
    const Rect wf{ix, mc.y + 32.f, iw, 34.f};
    dl.round_rect(wf, 8.f, hex(0x09090d));
    dl.round_rect_stroke(wf, 8.f, t.line_soft, 1.f);
    dl.push_clip(wf.inset(1.f));
    const int bars = 44;
    const float bw = wf.w / static_cast<float>(bars);
    const bool live = app.is_playing || app.audio_tone;
    const Colour bar_c = live ? hex(0xa78bfa) : (t.dark ? hex(0x4c4c63) : with_alpha(t.border_strong, 0.8f));
    for (int i = 0; i < bars; ++i) {
      const float bh = std::max(3.f, bar_mag(app, i) * (wf.h - 8.f));
      dl.rect({wf.x + static_cast<float>(i) * bw + 1.f, wf.cy() - bh * 0.5f,
               std::max(2.f, bw - 2.f), bh},
              bar_c);
    }
    dl.pop_clip();
    // Meter.
    const Rect meter{ix, wf.bottom() + 8.f, iw, 7.f};
    draw_meter(dl, t, meter, mlevel, false);
    // Gain slider.
    const float sy = meter.bottom() + 8.f;
    slider_row(app, dl, t, {ix, sy, iw, std::max(26.f, mc.bottom() - 8.f - sy)}, SlMasterGain,
               "Gain", -36.f, 12.f, 0.5f, app.master_gain_db, gain_txt);
  }
  y += master_h + 8.f;

  bool any_solo = false;
  for (const Layer& l : app.layers)
    if (l.solo) any_solo = true;

  if (nl == 0) {
    const Rect c{pad, y, card_w, 64.f};
    ui_card(dl, t, c, 14.f, false);
    dl.text({c.x + 12.f, c.y, c.w - 24.f, c.h}, "Add layers to mix gain, pan, EQ and fades.",
            fs(10.5f), t.text_muted, FontRole::Body, Align::Left, TextAnchor::Middle, 1.45f, 0.f,
            c.w - 24.f);
  }

  for (int i = 0; i < nl; ++i) {
    const Layer& l = app.layers[static_cast<size_t>(i)];
    const bool is_audio = l.kind == 2;
    const float card_h = track_h + (is_audio ? split_extra : 0.f);
    const Rect c{pad, y, card_w, card_h};
    ui_card(dl, t, c, 14.f, false);
    const float cx = c.x + 10.f, cw = c.w - 20.f;

    // Header: tag, name, Solo and Mute.
    dl.circle(cx + 3.f, c.y + 22.f, 3.2f, hex(l.tag));
    const float s_w = 30.f, s_h = 22.f;
    const Rect mute_r{c.right() - 10.f - s_w, c.y + 11.f, s_w, s_h};
    const Rect solo_r{mute_r.x - 3.f - s_w, c.y + 11.f, s_w, s_h};
    const float name_x = cx + 12.f;
    const float name_w = std::max(20.f, solo_r.x - 6.f - name_x);
    dl.text({name_x, c.y + 8.f, name_w, 28.f},
            elide(dl, l.name, fs(10.5f), FontRole::Semibold, name_w), fs(10.5f),
            l.muted ? t.text_dim : t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle,
            1.f);
    {
      if (l.solo) {
        dl.round_rect(solo_r, 7.f, with_alpha(t.accent, t.dark ? 0.22f : 0.14f));
        dl.round_rect_stroke(solo_r, 7.f, with_alpha(t.accent, 0.65f), 1.f);
      } else {
        dl.round_rect(solo_r, 7.f, t.chip);
        dl.round_rect_stroke(solo_r, 7.f, t.line, 1.f);
      }
      dl.text(solo_r, "S", fs(9.f), l.solo ? t.accent : t.text_muted, FontRole::Semibold,
              Align::Center, TextAnchor::Middle, 1.f);
      app.hits.push_back({{solo_r.x - 2.f, c.y + 4.f, s_w + 4.f, 36.f}, ActAudioSolo, i});
      const Colour rose = t.dark ? hex(0xfb7185) : hex(0xbe123c);
      if (l.muted) {
        dl.round_rect(mute_r, 7.f, with_alpha(hex(0xf43f5e), 0.18f));
        dl.round_rect_stroke(mute_r, 7.f, with_alpha(hex(0xf43f5e), 0.7f), 1.f);
      } else {
        dl.round_rect(mute_r, 7.f, t.chip);
        dl.round_rect_stroke(mute_r, 7.f, t.line, 1.f);
      }
      dl.text(mute_r, "M", fs(9.f), l.muted ? rose : t.text_muted, FontRole::Semibold,
              Align::Center, TextAnchor::Middle, 1.f);
      app.hits.push_back({{mute_r.x - 2.f, c.y + 4.f, s_w + 4.f, 36.f}, ActAudioMute, i});
    }
    // Meter.
    draw_meter(dl, t, {cx, c.y + 42.f, cw, 6.f}, track_level(app, i, any_solo), l.muted);

    // Slider cells: row 0 Gain | Pan, row 1 Fade In | Fade Out, row 2 EQ L | M | H.
    const float base = SlTrackBase + i * 10;
    const float rows_y = c.y + 8.f + 28.f + 6.f + 6.f + 4.f;
    const float two_w = (cw - 8.f) * 0.5f;
    const float three_w = (cw - 16.f) / 3.f;
    const float fm = fade_max(l.duration);
    mini_slider(app, dl, t, {cx, rows_y, two_w, cell_h}, static_cast<int>(base), "Gain",
                fmt_value(l.audio_gain, 1, ""), -36.f, 12.f, 0.5f, l.audio_gain);
    mini_slider(app, dl, t, {cx + two_w + 8.f, rows_y, two_w, cell_h}, static_cast<int>(base) + 1,
                "Pan", pan_text(l.audio_pan), -100.f, 100.f, 5.f, l.audio_pan);
    const float r1y = rows_y + cell_h + 4.f;
    mini_slider(app, dl, t, {cx, r1y, two_w, cell_h}, static_cast<int>(base) + 2, "In",
                fmt_value(l.fade_in, 1, "s"), 0.f, fm, 0.1f, l.fade_in);
    mini_slider(app, dl, t, {cx + two_w + 8.f, r1y, two_w, cell_h}, static_cast<int>(base) + 3,
                "Out", fmt_value(l.fade_out, 1, "s"), 0.f, fm, 0.1f, l.fade_out);
    const float r2y = r1y + cell_h + 4.f;
    mini_slider(app, dl, t, {cx, r2y, three_w, cell_h}, static_cast<int>(base) + 4, "L",
                eq_text(l.eq_low), -12.f, 12.f, 1.f, l.eq_low);
    mini_slider(app, dl, t, {cx + three_w + 8.f, r2y, three_w, cell_h},
                static_cast<int>(base) + 5, "M", eq_text(l.eq_mid), -12.f, 12.f, 1.f,
                l.eq_mid);
    mini_slider(app, dl, t, {cx + 2.f * (three_w + 8.f), r2y, three_w, cell_h},
                static_cast<int>(base) + 6, "H", eq_text(l.eq_high), -12.f, 12.f, 1.f,
                l.eq_high);
    if (is_audio) {
      const Rect sr{cx, r2y + cell_h + 8.f, cw, 30.f};
      dl.round_rect(sr, 9.f, with_alpha(t.accent, t.dark ? 0.20f : 0.12f));
      dl.round_rect_stroke(sr, 9.f, with_alpha(t.accent, 0.65f), 1.f);
      dl.text(sr, "Split Vocals + Music", fs(10.f), t.accent, FontRole::Semibold, Align::Center,
              TextAnchor::Middle, 1.f);
      app.hits.push_back({sr, ActAudioSplit, i});
    }
    y += card_h + 8.f;
  }
  (void)kTrackFields;
  dl.pop_clip();
}

}  // namespace ui
}  // namespace ms
