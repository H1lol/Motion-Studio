#include "ui_internal.hpp"
#include <algorithm>
#include <vector>

namespace ms {
namespace ui {

// Script workspace: code editor + console, and the editor terminal.
//
// Row 1: icon, Script / Terminal title, and the Script | Terminal surface
// chips. Row 2: the preset chip (cycles the sample scripts), the Reset chip
// and the Run chip on the Script surface; the Clear chip on the Terminal
// surface. The Script surface stacks the code editor over the Console (log
// lines and the error banner). The Terminal surface shows the command log
// with an input row and a Run chip. Typing goes through App::type_text()
// while the code editor or the terminal input has focus.

namespace {

std::vector<std::string> split_lines(const std::string& s) {
  std::vector<std::string> out;
  std::string cur;
  for (char c : s) {
    if (c == '\n') {
      out.push_back(cur);
      cur.clear();
    } else if (c != '\r') {
      cur.push_back(c);
    }
  }
  out.push_back(cur);
  return out;
}

}  // namespace

void layout_script(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.viewer_bg);
  const bool terminal = app.script_surface == 1;

  // --------------------------------------------------------------- row 1 ---
  const float r1 = 42.f;
  dl.rect({0, top, w, r1}, t.panel);
  draw_icon(dl, terminal ? Icon::Terminal : Icon::Code, {12.f, top + 13.f, 16.f, 16.f}, t.accent,
            1.6f);
  const char* title = terminal ? "Terminal" : "Script";
  dl.text({34.f, top, 70.f, r1}, title, fs(12.f), t.text, FontRole::Semibold, Align::Left,
          TextAnchor::Middle, 1.f, -0.1f);
  const float title_w = dl.text_width(title, fs(12.f), FontRole::Semibold);
  const float sub_x = 34.f + title_w + 6.f;

  const float chip_s = fs(10.5f), chip_h = 30.f;
  const float term_w = dl.text_width("Terminal", chip_s, FontRole::Semibold) + 22.f;
  const float scr_w = dl.text_width("Script", chip_s, FontRole::Semibold) + 22.f;
  const Rect term_r{w - 10.f - term_w, top + (r1 - chip_h) * 0.5f, term_w, chip_h};
  const Rect scr_r{term_r.x - 4.f - scr_w, top + (r1 - chip_h) * 0.5f, scr_w, chip_h};
  const float sub_w = std::max(10.f, scr_r.x - 6.f - sub_x);
  dl.text({sub_x, top, sub_w, r1},
          elide(dl, terminal ? "editor commands" : "procedural", fs(9.5f), FontRole::Mono, sub_w),
          fs(9.5f), t.text_dim, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
  chip_button(dl, scr_r, "Script", chip_s, t, false, !terminal, -1);
  chip_button(dl, term_r, "Terminal", chip_s, t, false, terminal, -1);
  app.hits.push_back({{scr_r.x - 2.f, top, scr_r.w + 4.f, r1}, ActScriptSurface, 0});
  app.hits.push_back({{term_r.x - 2.f, top, term_r.w + 4.f, r1}, ActScriptSurface, 1});

  // --------------------------------------------------------------- row 2 ---
  float y = top + r1;
  const float r2 = 42.f;
  dl.rect({0, y, w, r2}, t.panel_alt);
  dl.line(0, y + r2, w, y + r2, t.line, 1.f);
  if (!terminal) {
    const float btn_h = 32.f, btn_y = y + (r2 - btn_h) * 0.5f;
    const char* run_label = "Run";
    const float run_tw = dl.text_width(run_label, fs(11.f), FontRole::Semibold);
    const float run_w = 11.f + 12.f + 5.f + run_tw + 12.f;
    const Rect run_r{w - 10.f - run_w, btn_y, run_w, btn_h};
    dl.round_rect_grad(run_r, 10.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
    draw_icon(dl, Icon::Play, {run_r.x + 11.f, run_r.cy() - 6.f, 12.f, 12.f}, t.accent_fg, 1.9f);
    dl.text({run_r.x + 11.f + 12.f + 5.f, run_r.y, run_tw + 6.f, run_r.h}, run_label, fs(11.f),
            t.accent_fg, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
    app.hits.push_back({{run_r.x - 2.f, y, run_r.w + 4.f, r2}, ActScriptRun, 0});

    const float rst_w = 32.f;
    const Rect rst_r{run_r.x - 5.f - rst_w, btn_y, rst_w, btn_h};
    dl.round_rect(rst_r, 10.f, t.chip);
    dl.round_rect_stroke(rst_r, 10.f, t.line, 1.f);
    draw_icon(dl, Icon::Refresh, rst_r.inset(9.f), t.text_muted, 1.7f);
    app.hits.push_back({{rst_r.x - 2.f, y, rst_r.w + 4.f, r2}, ActScriptReset, 0});

    const Rect pre_r{10.f, btn_y, std::max(40.f, rst_r.x - 6.f - 10.f), btn_h};
    dl.round_rect(pre_r, 10.f, t.chip);
    dl.round_rect_stroke(pre_r, 10.f, t.line, 1.f);
    dl.text({pre_r.x + 10.f, pre_r.y, pre_r.w - 20.f, pre_r.h},
            elide(dl, script_preset_title(app.script_preset), fs(10.5f), FontRole::Semibold,
                  pre_r.w - 20.f),
            fs(10.5f), t.text, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
    app.hits.push_back({pre_r, ActScriptPreset, 0});
  } else {
    dl.text({12.f, y, w - 110.f, r2}, "EDITOR COMMANDS \xC2\xB7 PROJECT-SCOPED", fs(8.5f),
            t.text_dim, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f, 0.4f);
    const float clr_w = dl.text_width("Clear", fs(10.5f), FontRole::Semibold) + 22.f;
    const Rect clr_r{w - 10.f - clr_w, y + (r2 - 30.f) * 0.5f, clr_w, 30.f};
    chip_button(dl, clr_r, "Clear", fs(10.5f), t, false, false, -1);
    app.hits.push_back({{clr_r.x - 2.f, y, clr_r.w + 4.f, r2}, ActTerminalClear, 0});
  }
  y += r2;
  const float content_top = y;
  const float content_h = std::max(0.f, h - content_top);
  app.page_rect = {0, content_top, w, content_h};
  app.page_scroll_max = 0.f;
  app.page_scroll = 0.f;

  // ------------------------------------------------------- script surface ---
  if (!terminal) {
    const std::string code = app.script_code.empty() ? script_preset_code(app.script_preset)
                                                     : app.script_code;
    const std::vector<std::string> lines = split_lines(code);
    const float console_h = std::clamp(content_h * 0.40f, 130.f, 240.f);
    const Rect edit{8.f, content_top + 8.f, w - 16.f,
                    std::max(80.f, content_h - console_h - 24.f)};
    dl.round_rect(edit, 10.f, t.bg);
    dl.round_rect_stroke(edit, 10.f,
                         app.script_focus ? with_alpha(t.accent, 0.65f) : t.line_soft, 1.f);
    dl.push_clip(edit.inset(6.f));
    const float line_h = 16.f;
    const int max_lines = std::max(1, static_cast<int>((edit.h - 12.f) / line_h));
    const int total = static_cast<int>(lines.size());
    const int first = std::max(0, total - max_lines);
    for (int k = first; k < total; ++k) {
      const float ly = edit.y + 8.f + static_cast<float>(k - first) * line_h;
      dl.text({edit.x + 6.f, ly, 20.f, line_h}, std::to_string(k + 1), fs(8.5f), t.text_dim,
              FontRole::Mono, Align::Right, TextAnchor::Middle, 1.f);
      const std::string& ln = lines[static_cast<size_t>(k)];
      const bool comment = ln.size() >= 2 && ln[0] == '/' && ln[1] == '/';
      std::string shown = ln;
      if (k == total - 1 && app.script_focus) shown += "\xE2\x96\x8C";
      const float tw = edit.w - 42.f;
      dl.text({edit.x + 32.f, ly, tw, line_h}, elide(dl, shown, fs(9.5f), FontRole::Mono, tw),
              fs(9.5f), comment ? t.text_dim : t.text, FontRole::Mono, Align::Left,
              TextAnchor::Middle, 1.f);
    }
    dl.pop_clip();
    app.hits.push_back({edit, ActScriptFocus, 0});

    // Console.
    float cy = edit.bottom() + 10.f;
    draw_icon(dl, Icon::Terminal, {12.f, cy, 12.f, 12.f}, t.accent, 1.5f);
    dl.text({28.f, cy, 80.f, 12.f}, "Console", fs(9.f), t.text_muted, FontRole::Semibold,
            Align::Left, TextAnchor::Middle, 1.f, 0.8f);
    cy += 16.f;
    if (!app.script_error.empty()) {
      const float es = fs(9.5f), ew = w - 40.f;
      const float eh = dl.text_height(app.script_error, es, ew, FontRole::Body, 1.35f);
      const Rect er{12.f, cy, w - 24.f, eh + 14.f};
      dl.round_rect(er, 8.f, with_alpha(hex(0xf43f5e), 0.12f));
      dl.round_rect_stroke(er, 8.f, with_alpha(hex(0xf43f5e), 0.8f), 1.f);
      dl.text({er.x + 8.f, er.y + 7.f, ew, eh}, app.script_error, es, hex(0xfda4af),
              FontRole::Body, Align::Left, TextAnchor::Top, 1.35f, 0.f, ew);
      cy = er.bottom() + 8.f;
    }
    const Rect logbox{12.f, cy, w - 24.f, std::max(30.f, h - 10.f - cy)};
    dl.round_rect(logbox, 8.f, t.bg);
    dl.round_rect_stroke(logbox, 8.f, t.line_soft, 1.f);
    const float lh = 15.f;
    const int fit = std::max(1, static_cast<int>((logbox.h - 12.f) / lh));
    const int ltotal = static_cast<int>(app.script_logs.size());
    const int lfirst = std::max(0, ltotal - fit);
    dl.push_clip(logbox.inset(5.f));
    for (int k = lfirst; k < ltotal; ++k) {
      const float ly = logbox.y + 7.f + static_cast<float>(k - lfirst) * lh;
      dl.text({logbox.x + 8.f, ly, 12.f, lh}, ">", fs(9.5f), t.accent, FontRole::Mono,
              Align::Left, TextAnchor::Middle, 1.f);
      const float tw = logbox.w - 30.f;
      dl.text({logbox.x + 22.f, ly, tw, lh},
              elide(dl, app.script_logs[static_cast<size_t>(k)], fs(9.5f), FontRole::Mono, tw),
              fs(9.5f), t.text_muted, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
    }
    dl.pop_clip();
    return;
  }

  // ----------------------------------------------------- terminal surface ---
  const float input_h = 44.f, hint_h = 20.f;
  const float input_y = h - 8.f - hint_h - input_h;
  const Rect input_r{10.f, input_y, w - 20.f, input_h};
  dl.text({14.f, input_r.bottom() + 2.f, w - 28.f, hint_h - 2.f},
          "Type a command, then tap Run. Enter runs it too.", fs(8.5f), t.text_dim,
          FontRole::Body, Align::Left, TextAnchor::Middle, 1.f);

  const float log_top = content_top + 8.f;
  const Rect log{10.f, log_top, w - 20.f, std::max(40.f, input_r.y - 8.f - log_top)};
  dl.round_rect(log, 10.f, t.bg);
  dl.round_rect_stroke(log, 10.f, t.line_soft, 1.f);
  const float lh = 16.f;
  const int fit = std::max(1, static_cast<int>((log.h - 12.f) / lh));
  const int total = static_cast<int>(app.term_entries.size());
  const int first = std::max(0, total - fit);
  dl.push_clip(log.inset(6.f));
  for (int k = first; k < total; ++k) {
    const TerminalEntry& e = app.term_entries[static_cast<size_t>(k)];
    const float ly = log.y + 8.f + static_cast<float>(k - first) * lh;
    const char* pfx = e.kind == 1   ? "MS \xE2\x80\xBA"
                      : e.kind == 3 ? "ERR"
                                    : "\xC2\xB7";
    const Colour pc = e.kind == 1   ? t.accent
                      : e.kind == 3 ? hex(0xfb7185)
                      : e.kind == 0 ? t.text_dim
                                    : hex(0x86efac);
    dl.text({log.x + 8.f, ly, 34.f, lh}, pfx, fs(9.f), pc, FontRole::Mono, Align::Left,
            TextAnchor::Middle, 1.f);
    const float tw = log.w - 50.f;
    dl.text({log.x + 44.f, ly, tw, lh},
            elide(dl, e.text, fs(9.5f), FontRole::Mono, tw), fs(9.5f), t.text_muted,
            FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
  }
  dl.pop_clip();

  // Input row.
  dl.round_rect(input_r, 10.f, t.panel);
  dl.round_rect_stroke(input_r, 10.f, app.term_focus ? with_alpha(t.accent, 0.65f) : t.line, 1.f);
  draw_icon(dl, Icon::ChevronRight, {input_r.x + 8.f, input_r.cy() - 7.f, 14.f, 14.f}, t.accent,
            1.8f);
  const float run_tw = dl.text_width("Run", fs(10.5f), FontRole::Semibold);
  const float run_w = run_tw + 20.f;
  const Rect run_r{input_r.right() - 6.f - run_w, input_r.y + (input_h - 32.f) * 0.5f, run_w, 32.f};
  dl.round_rect_grad(run_r, 9.f, t.accent, mix(t.accent, white(), t.dark ? 0.30f : 0.10f));
  dl.text(run_r, "Run", fs(10.5f), t.accent_fg, FontRole::Semibold, Align::Center,
          TextAnchor::Middle, 1.f);
  const float tx0 = input_r.x + 28.f;
  const float tw = std::max(20.f, run_r.x - 6.f - tx0);
  std::string shown = app.term_input;
  if (app.term_focus) shown += "\xE2\x96\x8C";
  if (shown.empty()) {
    dl.text({tx0, input_r.y, tw, input_h}, "help \xC2\xB7 layers \xC2\xB7 project", fs(10.5f),
            t.text_dim, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
  } else {
    dl.text({tx0, input_r.y, tw, input_h},
            elide(dl, shown, fs(10.5f), FontRole::Mono, tw), fs(10.5f), t.text, FontRole::Mono,
            Align::Left, TextAnchor::Middle, 1.f);
  }
  app.hits.push_back({{input_r.x, input_r.y, run_r.x - input_r.x, input_h}, ActTerminalFocus, 0});
  app.hits.push_back({{run_r.x - 2.f, input_r.y, run_r.w + 4.f, input_h}, ActTerminalRun, 0});
}

}  // namespace ui
}  // namespace ms
