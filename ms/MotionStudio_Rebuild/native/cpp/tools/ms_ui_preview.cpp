// Desktop preview harness for the native C++ UI (not shipped).
//
//   ms_ui_preview --width 390 --height 844 --out /tmp/ui.rgba
//                 [--fonts DIR] [--light] [--screen home|editor]
//                 [--sheet newproject|settings] [--title TEXT]
//                 [--ws edit|animation|compositing|nodes|3d|color|audio|script|export]
//                 [--time SECONDS] [--playing]
//                 [--layer N] [--prop x|y|scale|rotation|opacity] [--key N]
//                 [--inspector] [--menu N] (clip long-press menu on layer N)
//                 [--scope 0..3] [--preset N] [--surface 0|1]
//                 [--tap X,Y ...] [--type TEXT] [--backspaces N]
//                 [--open FILE] [--save FILE] [--undo N]  (state bridge)
//                 [--density D]  (render through the Android shell path:
//                                 ui/ui_shell.cpp at device density D)
//
// Writes width*height*4 raw RGBA bytes (shell mode: the shell frame size). Convert with
//   python3 native/python/tools/rgba_to_png.py /tmp/ui.rgba W H out.png
#include "ms_ui.hpp"
#include "ms_ui_shell.hpp"
#include "../ui/ui_internal.hpp"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <string>
#include <utility>
#include <vector>

using namespace ms;
using namespace ms::ui;

int main(int argc, char** argv) {
  int width = 390, height = 844;
  std::string out = "/tmp/ms_ui.rgba";
  std::string fonts;
  std::string type_text;
  int backspaces = 0;
  int surface_cli = -1;
  int preset_cli = -1;
  std::string save_path;
  int undo_count = 0;
  bool inspector = false;
  int menu_layer = -1;
  float density_cli = 0.f;
  std::vector<std::pair<float, float>> taps;
  Shell shell;
  App& app = shell.app;

  for (int i = 1; i < argc; ++i) {
    const std::string a = argv[i];
    auto next = [&]() -> std::string { return i + 1 < argc ? argv[++i] : ""; };
    if (a == "--width" || a == "-w") {
      width = std::atoi(next().c_str());
    } else if (a == "--height" || a == "-h") {
      height = std::atoi(next().c_str());
    } else if (a == "--out") {
      out = next();
    } else if (a == "--fonts") {
      fonts = next();
    } else if (a == "--light") {
      app.light = true;
    } else if (a == "--screen") {
      const std::string s = next();
      app.screen = (s == "editor") ? Screen::Editor : Screen::Home;
    } else if (a == "--sheet") {
      const std::string s = next();
      if (s == "newproject" || s == "new-project" || s == "new")
        app.sheet = Sheet::NewProject;
      else if (s == "settings")
        app.sheet = Sheet::Settings;
      else if (s == "plugins")
        app.sheet = Sheet::Plugins;
    } else if (a == "--title") {
      app.project_title = next();
    } else if (a == "--ws") {
      const std::string s = next();
      static const char* names[] = {"edit", "animation", "compositing", "nodes",
                                    "3d",   "color",     "audio",       "script",
                                    "export"};
      for (int k = 0; k < 9; ++k)
        if (s == names[k]) app.workspace = static_cast<Workspace>(k);
    } else if (a == "--time") {
      app.current_time = std::stof(next());
    } else if (a == "--playing") {
      app.is_playing = true;
    } else if (a == "--layer") {
      app.selected_layer = std::atoi(next().c_str());
    } else if (a == "--key") {
      app.selected_key = std::atoi(next().c_str());
    } else if (a == "--inspector") {
      inspector = true;
    } else if (a == "--menu") {
      menu_layer = std::atoi(next().c_str());
    } else if (a == "--scope") {
      app.scope_mode = std::atoi(next().c_str());
    } else if (a == "--preset") {
      preset_cli = std::atoi(next().c_str());
    } else if (a == "--surface") {
      surface_cli = std::atoi(next().c_str());
    } else if (a == "--prop") {
      const std::string s = next();
      static const char* pn[] = {"x", "y", "scale", "rotation", "opacity"};
      int found = -1;
      for (int k = 0; k < 5; ++k)
        if (s == pn[k]) found = k;
      app.graph_prop = found >= 0 ? found : std::atoi(s.c_str());
    } else if (a == "--type") {
      type_text = next();
    } else if (a == "--backspaces") {
      backspaces = std::atoi(next().c_str());
    } else if (a == "--open") {
      app.open_project(next());
    } else if (a == "--save") {
      save_path = next();
    } else if (a == "--undo") {
      undo_count = std::atoi(next().c_str());
    } else if (a == "--density") {
      density_cli = std::stof(next());
    } else if (a == "--snap") {
      app.tl_snap = next() != "off";
    } else if (a == "--guide") {
      app.tl_snap_time = std::stof(next());
      app.tl_snap_active = true;
    } else if (a == "--tap") {
      const std::string s = next();
      const size_t comma = s.find(',');
      if (comma != std::string::npos)
        taps.emplace_back(std::stof(s.substr(0, comma)), std::stof(s.substr(comma + 1)));
    }
  }
  if (!fonts.empty()) set_ui_font_dir(fonts);
  if (surface_cli >= 0) app.script_surface = surface_cli;
  if (preset_cli >= 0) {
    app.script_preset = preset_cli;
    app.script_code = script_preset_code(app.script_preset);
  }

  DrawList list;
  // The inspector opens before the taps, so a tap list can focus its text
  // field and the typed text lands in the layer.
  if (inspector) app.dispatch(ActInspectorToggle);
  app.layout(list, static_cast<float>(width), static_cast<float>(height));
  for (const auto& t : taps) {
    app.layout(list, static_cast<float>(width), static_cast<float>(height));
    app.pointer_down(t.first, t.second);
    app.layout(list, static_cast<float>(width), static_cast<float>(height));
    app.pointer_up(t.first, t.second);
  }
  if (!type_text.empty()) app.type_text(type_text);
  for (int i = 0; i < backspaces; ++i) app.key_backspace();
  app.layout(list, static_cast<float>(width), static_cast<float>(height));
  for (int i = 0; i < undo_count; ++i) app.undo();
  if (!save_path.empty()) app.save_project(save_path);
  app.layout(list, static_cast<float>(width), static_cast<float>(height));
  // Open the clip long-press menu the same way a finger does: hold the clip
  // for half a second (tick advances the hold timer) and lift.
  if (menu_layer >= 0 && menu_layer < static_cast<int>(app.layers.size()) &&
      app.tl_pps > 0.f) {
    const Layer& layer = app.layers[static_cast<size_t>(menu_layer)];
    const float x = app.tl_origin_x + (layer.start + layer.duration * 0.5f) * app.tl_pps;
    const float y = app.tl_row_y + (static_cast<float>(menu_layer) + 0.5f) * app.tl_row_h;
    app.pointer_down(x, y);
    app.tick(0.5f);
    app.pointer_up(x, y);
    app.layout(list, static_cast<float>(width), static_cast<float>(height));
  }

  int out_w = width, out_h = height;
  const uint8_t* pixels = nullptr;
  size_t stride = 0;
  ImageBuffer img;
  double shell_ms = -1.0;
  if (density_cli > 0.f) {
    // Android shell path: bounded frame raster at the device density.
    shell_resize(shell, static_cast<int>(std::lround(width * density_cli)),
                 static_cast<int>(std::lround(height * density_cli)), density_cli);
    const auto t0 = std::chrono::steady_clock::now();
    const bool ok = shell_render(shell);
    shell_ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    if (!ok || !shell.frame.valid()) {
      std::fprintf(stderr, "shell render failed\n");
      return 1;
    }
    out_w = shell.frame_w;
    out_h = shell.frame_h;
    pixels = shell.frame.data();
    stride = shell.frame.stride();
  } else {
    if (!img.allocate(width, height, PixelFormat::RGBA8)) {
      std::fprintf(stderr, "cannot allocate %dx%d\n", width, height);
      return 1;
    }
    img.clear(0.f, 0.f, 0.f, 1.f);
    render_software(list, img);
    pixels = img.data();
    stride = img.stride();
  }

  FILE* f = std::fopen(out.c_str(), "wb");
  if (!f) {
    std::fprintf(stderr, "cannot write %s\n", out.c_str());
    return 1;
  }
  for (int y = 0; y < out_h; ++y)
    std::fwrite(pixels + static_cast<size_t>(y) * stride, 1,
                static_cast<size_t>(out_w) * 4, f);
  std::fclose(f);
  if (shell_ms >= 0.0) {
    // Separate timing: the pure draw-list raster (no layout, no engine frame).
    DrawList sc;
    scale_draw_list(shell.list, shell.render_scale, sc);
    ImageBuffer probe;
    probe.allocate(shell.frame_w, shell.frame_h, PixelFormat::RGBA8);
    const auto r0 = std::chrono::steady_clock::now();
    render_software(sc, probe);
    const double raster_ms =
        std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - r0).count();
    std::printf("shell: scale=%.3f frame=%dx%d total=%.1fms raster=%.1fms cmds=%zu\n",
                static_cast<double>(shell.render_scale), out_w, out_h, shell_ms, raster_ms,
                sc.cmds.size());
    // Per command-type cost of the raster (kept in the tool: it is how the
    // Android shell raster budget was chosen).
    double by_type[12] = {0};
    int count[12] = {0};
    for (const DrawCmd& c : sc.cmds) {
      DrawList one;
      one.cmds.push_back(c);
      const auto c0 = std::chrono::steady_clock::now();
      render_software(one, probe);
      by_type[static_cast<int>(c.type)] +=
          std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - c0).count();
      ++count[static_cast<int>(c.type)];
    }
    std::printf("shell cost: rect=%.0f(%d) rrect=%.0f(%d) rrectstroke=%.0f(%d) circle=%.0f(%d) ring=%.0f(%d) line=%.0f(%d) text=%.0f(%d) image=%.0f(%d)\n",
                by_type[0], count[0], by_type[1] + by_type[2], count[1] + count[2],
                by_type[3], count[3], by_type[4], count[4], by_type[5], count[5],
                by_type[6], count[6], by_type[8], count[8], by_type[9], count[9]);
  }

  const std::shared_ptr<const UiImage> frame = ui_image("viewer");
  std::printf("screen=%d sheet=%d theme=%s commands=%zu hits=%zu title=\"%s\" name=\"%s\" inspector=%d menu=%d ws=%d scope=%d preset=%d surface=%d scroll=%.0f/%.0f layers=%zu viewer=%dx%d dirty=%d path=\"%s\" notice=\"%s\" -> %s (%dx%d)\n",
              static_cast<int>(app.screen), static_cast<int>(app.sheet),
              app.light ? "light" : "dark", list.cmds.size(), app.hits.size(),
              app.project_title.c_str(), app.project_name.c_str(), app.inspector_open ? 1 : 0,
              app.clip_menu_layer, static_cast<int>(app.workspace), app.scope_mode,
              app.script_preset, app.script_surface, static_cast<double>(app.page_scroll),
              static_cast<double>(app.page_scroll_max), app.layers.size(),
              frame ? frame->width : 0, frame ? frame->height : 0, app.project_dirty ? 1 : 0,
              app.project_path.c_str(), app.bridge_notice.c_str(), out.c_str(), out_w, out_h);
  return 0;
}
