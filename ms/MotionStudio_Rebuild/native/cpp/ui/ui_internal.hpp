#pragma once
/** Internal helpers shared by the native UI translation units. */
#include "ms_ui.hpp"

namespace ms {
namespace ui {

enum class Icon : uint8_t {
  Gear,
  Folder,
  Upload,
  Search,
  Film,
  Close,
  ChevronDown,
  ChevronRight,
  ArrowLeft,
  Plus,
};

/** Draws a stroke icon centred inside `box`. `weight` is the stroke width. */
void draw_icon(DrawList& dl, Icon icon, Rect box, Colour c, float weight = 1.6f);

/** CSS pixel size -> font pixel size (stb_truetype height, ~1.21 em). */
inline float fs(float css_px) { return css_px * 1.18f; }

inline Colour white(float a = 1.f) { return {1.f, 1.f, 1.f, a}; }
inline Colour black(float a = 1.f) { return {0.f, 0.f, 0.f, a}; }

/** Cuts `text` to `max_w` and appends an ellipsis when needed. */
std::string elide(const DrawList& dl, const std::string& text, float size, FontRole role,
                  float max_w);

void layout_home(App& app, DrawList& dl, float w, float h);
void layout_sheet(App& app, DrawList& dl, float w, float h);
void layout_editor(App& app, DrawList& dl, float w, float h);

}  // namespace ui
}  // namespace ms
