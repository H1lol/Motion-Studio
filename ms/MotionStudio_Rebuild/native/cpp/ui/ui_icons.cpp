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
    case Icon::Cursor:
      L(5, 3, 5, 18.5f);
      L(5, 18.5f, 9.2f, 14.6f);
      L(9.2f, 14.6f, 11.8f, 20.2f);
      L(11.8f, 20.2f, 14.3f, 19.1f);
      L(14.3f, 19.1f, 11.7f, 13.6f);
      L(11.7f, 13.6f, 17.2f, 13.6f);
      L(17.2f, 13.6f, 5, 3);
      break;
    case Icon::Activity:
      L(3, 12, 7, 12);
      L(7, 12, 10, 5);
      L(10, 5, 14, 19);
      L(14, 19, 17, 12);
      L(17, 12, 21, 12);
      break;
    case Icon::Layers:
      L(12, 3, 21, 8);
      L(21, 8, 12, 13);
      L(12, 13, 3, 8);
      L(3, 8, 12, 3);
      L(3, 12, 12, 17);
      L(12, 17, 21, 12);
      L(3, 16, 12, 21);
      L(12, 21, 21, 16);
      break;
    case Icon::Branch:
      dl.ring(X(6), Y(5), 2.6f * s, weight, c);
      dl.ring(X(6), Y(19), 2.6f * s, weight, c);
      dl.ring(X(18), Y(12), 2.6f * s, weight, c);
      L(6, 7.6f, 6, 16.4f);
      L(8.4f, 6.2f, 15.6f, 10.8f);
      L(8.4f, 17.8f, 15.6f, 13.2f);
      break;
    case Icon::Cube:
      L(12, 3, 20, 7.5f);
      L(20, 7.5f, 20, 16.5f);
      L(20, 16.5f, 12, 21);
      L(12, 21, 4, 16.5f);
      L(4, 16.5f, 4, 7.5f);
      L(4, 7.5f, 12, 3);
      L(12, 12, 20, 7.5f);
      L(12, 12, 4, 7.5f);
      L(12, 12, 12, 21);
      break;
    case Icon::Palette:
      dl.ring(X(12), Y(12), 8.6f * s, weight, c);
      dl.circle(X(8.4f), Y(10.2f), 1.5f * s, c);
      dl.circle(X(12), Y(7.6f), 1.5f * s, c);
      dl.circle(X(15.6f), Y(10.2f), 1.5f * s, c);
      dl.circle(X(14.6f), Y(15.6f), 1.5f * s, c);
      break;
    case Icon::Code:
      L(8, 7, 3.5f, 12);
      L(3.5f, 12, 8, 17);
      L(16, 7, 20.5f, 12);
      L(20.5f, 12, 16, 17);
      L(13.6f, 5, 10.4f, 19);
      break;
    case Icon::Download:
      L(12, 3, 12, 15);
      L(7, 10.5f, 12, 15.5f);
      L(17, 10.5f, 12, 15.5f);
      L(4, 19.5f, 20, 19.5f);
      break;
    case Icon::Play:
      L(7.5f, 4.5f, 19, 12);
      L(19, 12, 7.5f, 19.5f);
      L(7.5f, 19.5f, 7.5f, 4.5f);
      break;
    case Icon::Pause:
      L(8.5f, 5, 8.5f, 19);
      L(15.5f, 5, 15.5f, 19);
      break;
    case Icon::Loop:
      L(4, 8, 19, 8);
      L(15.5f, 4.5f, 19, 8);
      L(15.5f, 11.5f, 19, 8);
      L(20, 16, 5, 16);
      L(8.5f, 12.5f, 5, 16);
      L(8.5f, 19.5f, 5, 16);
      break;
    case Icon::StepBack:
      L(15, 6, 9, 12);
      L(9, 12, 15, 18);
      L(6, 6, 6, 18);
      break;
    case Icon::StepForward:
      L(9, 6, 15, 12);
      L(15, 12, 9, 18);
      L(18, 6, 18, 18);
      break;
    case Icon::Sliders:
      L(4, 7, 20, 7);
      L(4, 12, 20, 12);
      L(4, 17, 20, 17);
      dl.circle(X(9), Y(7), 2.3f * s, c);
      dl.circle(X(15), Y(12), 2.3f * s, c);
      dl.circle(X(8), Y(17), 2.3f * s, c);
      break;
    case Icon::Copy:
      dl.round_rect_stroke({X(9), Y(9), 11.f * s, 11.f * s}, 2.2f * s, c, weight);
      L(15.5f, 5.2f, 6.8f, 5.2f);
      L(6.8f, 5.2f, 5.2f, 6.8f);
      L(5.2f, 6.8f, 5.2f, 15.5f);
      break;
    case Icon::Trash:
      L(4, 6.5f, 20, 6.5f);
      L(9.2f, 6.5f, 10.0f, 4.2f);
      L(10.0f, 4.2f, 14.0f, 4.2f);
      L(14.0f, 4.2f, 14.8f, 6.5f);
      L(6.2f, 6.5f, 7.2f, 20.0f);
      L(7.2f, 20.0f, 16.8f, 20.0f);
      L(16.8f, 20.0f, 17.8f, 6.5f);
      L(10, 10.2f, 10, 16.2f);
      L(14, 10.2f, 14, 16.2f);
      break;
    case Icon::Diamond:
      L(12, 3.6f, 20.4f, 12);
      L(20.4f, 12, 12, 20.4f);
      L(12, 20.4f, 3.6f, 12);
      L(3.6f, 12, 12, 3.6f);
      break;
    case Icon::Scissors:
      dl.ring(X(6), Y(7), 2.6f * s, weight, c);
      dl.ring(X(6), Y(17), 2.6f * s, weight, c);
      L(8.2f, 8.6f, 20, 16.6f);
      L(8.2f, 15.4f, 20, 7.4f);
      break;
    case Icon::Refresh: {
      // Open circle with an arrow head at the top right.
      float px = 0.f, py = 0.f;
      for (int k = 0; k <= 24; ++k) {
        const float a = 0.75f + static_cast<float>(k) / 24.f * 4.9f;
        const float qx = 12.f + std::cos(a) * 7.f;
        const float qy = 12.f + std::sin(a) * 7.f;
        if (k > 0) L(px, py, qx, qy);
        px = qx;
        py = qy;
      }
      L(19.4f, 4.6f, 18.9f, 9.4f);
      L(18.9f, 9.4f, 14.2f, 8.6f);
      break;
    }
    case Icon::Terminal:
      dl.round_rect_stroke({X(3), Y(4.5f), 18.f * s, 15.f * s}, 2.4f * s, c, weight);
      L(7, 9.5f, 10.5f, 12);
      L(10.5f, 12, 7, 14.5f);
      L(12.8f, 15, 17, 15);
      break;
    case Icon::Eye:
    case Icon::EyeOff: {
      // Lens outline from two sine arcs plus the pupil.
      float tx = 0.f, ty = 0.f, bx = 0.f, by = 0.f;
      for (int k = 0; k <= 10; ++k) {
        const float u = static_cast<float>(k) / 10.f;
        const float qx = 2.5f + 19.f * u;
        const float qy = 12.f - 6.2f * std::sin(3.14159265f * u);
        const float rx = 2.5f + 19.f * u;
        const float ry = 12.f + 6.2f * std::sin(3.14159265f * u);
        if (k > 0) {
          L(tx, ty, qx, qy);
          L(bx, by, rx, ry);
        }
        tx = qx;
        ty = qy;
        bx = rx;
        by = ry;
      }
      dl.ring(X(12), Y(12), 2.6f * s, weight, c);
      if (icon == Icon::EyeOff) L(4.5f, 4.5f, 19.5f, 19.5f);
      break;
    }
    case Icon::Unlink:
      dl.round_rect_stroke({X(3.5f), Y(8.6f), 9.f * s, 5.6f * s}, 2.7f * s, c, weight);
      dl.round_rect_stroke({X(11.5f), Y(9.8f), 9.f * s, 5.6f * s}, 2.7f * s, c, weight);
      L(4, 20, 20, 4);
      break;
    case Icon::Undo: {
      // Arrow head at the left, then a loop that runs right and curls down.
      L(9.5f, 5.5f, 4.5f, 10);
      L(4.5f, 10, 9.5f, 14.5f);
      float px = 4.5f, py = 10.f;
      for (int k = 1; k <= 10; ++k) {
        const float a = -1.5708f + static_cast<float>(k) / 10.f * 2.9f;
        const float qx = 13.5f + std::cos(a) * 7.f;
        const float qy = 12.6f + std::sin(a) * 5.4f;
        L(px, py, qx, qy);
        px = qx;
        py = qy;
      }
      break;
    }
    case Icon::Save:
      L(12, 4, 12, 14.5f);
      L(8, 10.8f, 12, 14.8f);
      L(12, 14.8f, 16, 10.8f);
      L(4.5f, 15.5f, 4.5f, 19.5f);
      L(4.5f, 19.5f, 19.5f, 19.5f);
      L(19.5f, 19.5f, 19.5f, 15.5f);
      break;
    case Icon::Plug: {
      // Puzzle piece: body with a top tab and a side tab.
      L(4.2f, 10.4f, 4.2f, 19.6f);
      L(4.2f, 19.6f, 19.8f, 19.6f);
      L(19.8f, 19.6f, 19.8f, 10.4f);
      L(4.2f, 10.4f, 9.0f, 10.4f);
      L(15.0f, 10.4f, 19.8f, 10.4f);
      dl.ring(X(12.f), Y(7.6f), 3.0f * s, weight, c);
      // Inner notch on the right edge.
      dl.ring(X(20.2f), Y(15.f), 2.2f * s, weight, c);
      break;
    }
    case Icon::Sun: {
      dl.ring(X(12), Y(12), 4.2f * s, weight, c);
      for (int k = 0; k < 8; ++k) {
        const float a = static_cast<float>(k) * 0.78539816f;
        const float ca = std::cos(a), sa = std::sin(a);
        L(12 + ca * 6.6f, 12 + sa * 6.6f, 12 + ca * 9.2f, 12 + sa * 9.2f);
      }
      break;
    }
    case Icon::Magnet: {
      // Horseshoe magnet: two legs, an arc over the top and banded poles.
      L(6.5f, 19, 6.5f, 9.2f);
      L(17.5f, 19, 17.5f, 9.2f);
      float px = 0.f, py = 0.f;
      for (int k = 0; k <= 14; ++k) {
        const float a = 3.14159265f + static_cast<float>(k) / 14.f * 3.14159265f;
        const float qx = 12.f + std::cos(a) * 5.5f;
        const float qy = 9.2f + std::sin(a) * 5.5f;
        if (k > 0) L(px, py, qx, qy);
        px = qx;
        py = qy;
      }
      // Pole bands and closed tips at the open bottom.
      L(6.5f, 15.f, 10.2f, 15.f);
      L(6.5f, 19.f, 10.2f, 19.f);
      L(13.8f, 15.f, 17.5f, 15.f);
      L(13.8f, 19.f, 17.5f, 19.f);
      L(10.2f, 15.f, 10.2f, 19.f);
      L(13.8f, 15.f, 13.8f, 19.f);
      break;
    }
    case Icon::Moon: {
      // Crescent: outer arc down the left, then the inner arc back up.
      float px = 0.f, py = 0.f;
      for (int k = 0; k <= 22; ++k) {
        const float a = 1.0f + static_cast<float>(k) / 22.f * 4.283f;
        const float qx = 12.f + std::cos(a) * 7.5f;
        const float qy = 12.f + std::sin(a) * 7.5f;
        if (k > 0) L(px, py, qx, qy);
        px = qx;
        py = qy;
      }
      for (int k = 0; k <= 22; ++k) {
        const float a = -1.879f - static_cast<float>(k) / 22.f * 2.525f;
        const float qx = 18.05f + std::cos(a) * 6.61f;
        const float qy = 12.f + std::sin(a) * 6.61f;
        L(px, py, qx, qy);
        px = qx;
        py = qy;
      }
      break;
    }
  }
}

}  // namespace ui
}  // namespace ms
