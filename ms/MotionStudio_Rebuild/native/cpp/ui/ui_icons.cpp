#include "ui_internal.hpp"
#include <cmath>

namespace ms {
namespace ui {

// All icons are drawn as strokes on a 24 x 24 design grid and scaled to the
// box, so they stay sharp at every phone density and need no image assets.

void draw_icon(DrawList& dl, Icon icon, Rect box, Colour c, float weight) {
  const float s = std::min(box.w, box.h) / 24.f;
  const float ox = box.x + (box.w - 24.f * s) * 0.5f;
  const float oy = box.y + (box.h - 24.f * s) * 0.5f;
  auto X = [&](float x) { return ox + x * s; };
  auto Y = [&](float y) { return oy + y * s; };
  auto L = [&](float x1, float y1, float x2, float y2) {
    dl.line(X(x1), Y(y1), X(x2), Y(y2), c, weight);
  };

  switch (icon) {
    case Icon::Close:
      L(6, 6, 18, 18);
      L(18, 6, 6, 18);
      break;
    case Icon::Plus:
      L(12, 5, 12, 19);
      L(5, 12, 19, 12);
      break;
    case Icon::ChevronDown:
      L(6, 9, 12, 15);
      L(12, 15, 18, 9);
      break;
    case Icon::ChevronRight:
      L(9, 6, 15, 12);
      L(15, 12, 9, 18);
      break;
    case Icon::ArrowLeft:
      L(19, 12, 5, 12);
      L(11, 6, 5, 12);
      L(5, 12, 11, 18);
      break;
    case Icon::Search:
      dl.ring(X(10.5f), Y(10.5f), 5.6f * s, weight, c);
      L(14.8f, 14.8f, 19.5f, 19.5f);
      break;
    case Icon::Folder:
      // Tab, then the body outline.
      L(3.5f, 8.5f, 3.5f, 5.5f);
      L(3.5f, 5.5f, 9.0f, 5.5f);
      L(9.0f, 5.5f, 11.5f, 8.0f);
      dl.round_rect_stroke({X(2.5f), Y(8.0f), 19.f * s, 11.5f * s}, 2.2f * s, c, weight);
      break;
    case Icon::Upload:
      L(4, 15, 4, 19.5f);
      L(4, 19.5f, 20, 19.5f);
      L(20, 19.5f, 20, 15);
      L(12, 16, 12, 5);
      L(6.5f, 10, 12, 4.6f);
      L(12, 4.6f, 17.5f, 10);
      break;
    case Icon::Gear: {
      dl.ring(X(12), Y(12), 4.0f * s, weight, c);
      for (int k = 0; k < 8; ++k) {
        const float a = static_cast<float>(k) * 0.78539816f + 0.39269908f;
        const float ca = std::cos(a), sa = std::sin(a);
        L(12 + ca * 6.6f, 12 + sa * 6.6f, 12 + ca * 9.4f, 12 + sa * 9.4f);
      }
      break;
    }
    case Icon::Film:
      dl.round_rect_stroke({X(3), Y(4.5f), 18.f * s, 15.f * s}, 2.4f * s, c, weight);
      L(8.2f, 5.0f, 8.2f, 19.0f);
      L(15.8f, 5.0f, 15.8f, 19.0f);
      L(3.5f, 9.2f, 8.2f, 9.2f);
      L(15.8f, 9.2f, 20.5f, 9.2f);
      L(3.5f, 14.8f, 8.2f, 14.8f);
      L(15.8f, 14.8f, 20.5f, 14.8f);
      break;
  }
}

}  // namespace ui
}  // namespace ms
