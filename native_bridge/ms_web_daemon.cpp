#include "ms_engine.hpp"
#include "ms_text.hpp"
#include "ms_image.hpp"
#include "ms_cpu_effects.hpp"
#include "ms_clip_motion.hpp"
#include "ms_mask.hpp"
#include "ms_finishing.hpp"
#include "ms_scopes.hpp"
#include "ms_ffmpeg_io.hpp"
#include "ms_animation.hpp"
#include "bridge/ms_bridge.h"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <sstream>
#include <string>
#include <unordered_map>
#include <vector>

namespace {

// ---------------------------------------------------------------------------
// Minimal standards-compliant recursive-descent JSON parser & writer
// ---------------------------------------------------------------------------
struct JsonValue {
  enum Type { Null, Bool, Number, String, Array, Object };
  Type type = Null;
  bool bool_val = false;
  double num_val = 0.0;
  std::string str_val;
  std::vector<JsonValue> arr_val;
  std::map<std::string, JsonValue> obj_val;

  bool is_null() const { return type == Null; }
  bool is_obj() const { return type == Object; }
  bool is_arr() const { return type == Array; }

  const JsonValue* get(const std::string& k) const {
    if (type != Object) return nullptr;
    auto it = obj_val.find(k);
    return it == obj_val.end() ? nullptr : &it->second;
  }

  std::string str(const std::string& k, const std::string& def = "") const {
    const JsonValue* v = get(k);
    if (!v || v->type != String) return def;
    return v->str_val;
  }

  double num(const std::string& k, double def = 0.0) const {
    const JsonValue* v = get(k);
    if (!v || v->type != Number) return def;
    return std::isfinite(v->num_val) ? v->num_val : def;
  }

  bool boolean(const std::string& k, bool def = false) const {
    const JsonValue* v = get(k);
    if (!v || v->type != Bool) return def;
    return v->bool_val;
  }
};

class JsonParser {
 public:
  explicit JsonParser(const std::string& s) : s_(s), pos_(0) {}

  bool parse(JsonValue& out) {
    skip_ws();
    if (!parse_value(out)) return false;
    skip_ws();
    return pos_ == s_.size();
  }

 private:
  const std::string& s_;
  size_t pos_;

  void skip_ws() {
    while (pos_ < s_.size() &&
           (s_[pos_] == ' ' || s_[pos_] == '\t' || s_[pos_] == '\n' || s_[pos_] == '\r')) {
      ++pos_;
    }
  }

  bool parse_value(JsonValue& out) {
    skip_ws();
    if (pos_ >= s_.size()) return false;
    char c = s_[pos_];
    if (c == '{') return parse_object(out);
    if (c == '[') return parse_array(out);
    if (c == '"') {
      out.type = JsonValue::String;
      return parse_string(out.str_val);
    }
    if (c == 't' && s_.compare(pos_, 4, "true") == 0) {
      out.type = JsonValue::Bool;
      out.bool_val = true;
      pos_ += 4;
      return true;
    }
    if (c == 'f' && s_.compare(pos_, 5, "false") == 0) {
      out.type = JsonValue::Bool;
      out.bool_val = false;
      pos_ += 5;
      return true;
    }
    if (c == 'n' && s_.compare(pos_, 4, "null") == 0) {
      out.type = JsonValue::Null;
      pos_ += 4;
      return true;
    }
    if (c == '-' || (c >= '0' && c <= '9')) return parse_number(out);
    return false;
  }

  bool parse_string(std::string& out) {
    if (pos_ >= s_.size() || s_[pos_] != '"') return false;
    ++pos_;
    out.clear();
    while (pos_ < s_.size()) {
      char c = s_[pos_++];
      if (c == '"') return true;
      if (c == '\\') {
        if (pos_ >= s_.size()) return false;
        char e = s_[pos_++];
        switch (e) {
          case '"': out.push_back('"'); break;
          case '\\': out.push_back('\\'); break;
          case '/': out.push_back('/'); break;
          case 'b': out.push_back('\b'); break;
          case 'f': out.push_back('\f'); break;
          case 'n': out.push_back('\n'); break;
          case 'r': out.push_back('\r'); break;
          case 't': out.push_back('\t'); break;
          case 'u': {
            if (pos_ + 4 > s_.size()) return false;
            unsigned int cp = 0;
            for (int i = 0; i < 4; ++i) {
              char h = s_[pos_++];
              cp <<= 4;
              if (h >= '0' && h <= '9') cp |= (h - '0');
              else if (h >= 'a' && h <= 'f') cp |= (h - 'a' + 10);
              else if (h >= 'A' && h <= 'F') cp |= (h - 'A' + 10);
              else return false;
            }
            if (cp < 0x80) {
              out.push_back(static_cast<char>(cp));
            } else if (cp < 0x800) {
              out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
              out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
            } else {
              out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
              out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
              out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
            }
            break;
          }
          default: out.push_back(e); break;
        }
      } else {
        out.push_back(c);
      }
    }
    return false;
  }

  bool parse_number(JsonValue& out) {
    size_t start = pos_;
    if (s_[pos_] == '-') ++pos_;
    while (pos_ < s_.size() && std::isdigit(static_cast<unsigned char>(s_[pos_]))) ++pos_;
    if (pos_ < s_.size() && s_[pos_] == '.') {
      ++pos_;
      while (pos_ < s_.size() && std::isdigit(static_cast<unsigned char>(s_[pos_]))) ++pos_;
    }
    if (pos_ < s_.size() && (s_[pos_] == 'e' || s_[pos_] == 'E')) {
      ++pos_;
      if (pos_ < s_.size() && (s_[pos_] == '+' || s_[pos_] == '-')) ++pos_;
      while (pos_ < s_.size() && std::isdigit(static_cast<unsigned char>(s_[pos_]))) ++pos_;
    }
    try {
      out.type = JsonValue::Number;
      out.num_val = std::stod(s_.substr(start, pos_ - start));
      return true;
    } catch (...) {
      return false;
    }
  }

  bool parse_array(JsonValue& out) {
    ++pos_;
    out.type = JsonValue::Array;
    out.arr_val.clear();
    skip_ws();
    if (pos_ < s_.size() && s_[pos_] == ']') {
      ++pos_;
      return true;
    }
    while (pos_ < s_.size()) {
      JsonValue elem;
      if (!parse_value(elem)) return false;
      out.arr_val.push_back(std::move(elem));
      skip_ws();
      if (pos_ >= s_.size()) return false;
      if (s_[pos_] == ']') {
        ++pos_;
        return true;
      }
      if (s_[pos_] != ',') return false;
      ++pos_;
    }
    return false;
  }

  bool parse_object(JsonValue& out) {
    ++pos_;
    out.type = JsonValue::Object;
    out.obj_val.clear();
    skip_ws();
    if (pos_ < s_.size() && s_[pos_] == '}') {
      ++pos_;
      return true;
    }
    while (pos_ < s_.size()) {
      skip_ws();
      std::string key;
      if (!parse_string(key)) return false;
      skip_ws();
      if (pos_ >= s_.size() || s_[pos_] != ':') return false;
      ++pos_;
      JsonValue val;
      if (!parse_value(val)) return false;
      out.obj_val[std::move(key)] = std::move(val);
      skip_ws();
      if (pos_ >= s_.size()) return false;
      if (s_[pos_] == '}') {
        ++pos_;
        return true;
      }
      if (s_[pos_] != ',') return false;
      ++pos_;
    }
    return false;
  }
};

std::string json_escape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[7];
          std::snprintf(buf, sizeof(buf), "\\u%04x", c);
          out += buf;
        } else {
          out.push_back(static_cast<char>(c));
        }
        break;
    }
  }
  return out;
}

std::string base64_encode(const uint8_t* data, size_t len) {
  static constexpr char kTbl[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.resize(((len + 2) / 3) * 4);
  size_t j = 0;
  for (size_t i = 0; i < len; i += 3) {
    uint32_t a = data[i];
    uint32_t b = (i + 1 < len) ? data[i + 1] : 0;
    uint32_t c = (i + 2 < len) ? data[i + 2] : 0;
    uint32_t triple = (a << 16) | (b << 8) | c;
    out[j++] = kTbl[(triple >> 18) & 0x3F];
    out[j++] = kTbl[(triple >> 12) & 0x3F];
    out[j++] = (i + 1 < len) ? kTbl[(triple >> 6) & 0x3F] : '=';
    out[j++] = (i + 2 < len) ? kTbl[triple & 0x3F] : '=';
  }
  return out;
}

// ---------------------------------------------------------------------------
// Color, Transform & Keyframe Helpers
// ---------------------------------------------------------------------------
struct RGBA {
  float r = 0.f, g = 0.f, b = 0.f, a = 1.f;
};

RGBA parse_hex_color(const std::string& hex, RGBA fallback = {0.05f, 0.05f, 0.07f, 1.f}) {
  if (hex == "transparent") return {0.f, 0.f, 0.f, 0.f};
  std::string s = hex;
  if (!s.empty() && s[0] == '#') s.erase(0, 1);
  if (s.size() == 3) {
    s = std::string{s[0], s[0], s[1], s[1], s[2], s[2]};
  }
  if (s.size() != 6 && s.size() != 8) return fallback;
  auto hv = [](char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
  };
  int vals[8]{};
  for (size_t i = 0; i < s.size(); ++i) {
    vals[i] = hv(s[i]);
    if (vals[i] < 0) return fallback;
  }
  RGBA out;
  out.r = ((vals[0] << 4) | vals[1]) / 255.f;
  out.g = ((vals[2] << 4) | vals[3]) / 255.f;
  out.b = ((vals[4] << 4) | vals[5]) / 255.f;
  out.a = s.size() == 8 ? ((vals[6] << 4) | vals[7]) / 255.f : 1.f;
  return out;
}

ms::CurveInterp parse_interp(const std::string& mode) {
  if (mode == "hold") return ms::CurveInterp::Hold;
  if (mode == "easeIn") return ms::CurveInterp::EaseIn;
  if (mode == "easeOut") return ms::CurveInterp::EaseOut;
  if (mode == "bezier") return ms::CurveInterp::EaseInOut;
  return ms::CurveInterp::Linear;
}

double eval_prop_curve(const JsonValue* keyframesObj, const std::string& prop, double time, double baseVal) {
  if (!keyframesObj || !keyframesObj->is_obj()) return baseVal;
  const JsonValue* arr = keyframesObj->get(prop);
  if (!arr || !arr->is_arr() || arr->arr_val.empty()) return baseVal;
  ms::AnimCurve curve;
  for (const auto& kf : arr->arr_val) {
    curve.add(kf.num("time", 0.0), kf.num("value", baseVal), parse_interp(kf.str("interpolation", "linear")));
  }
  return curve.eval(time);
}

// Anti-aliased SDF shape rasterizer into RGBA8 ImageBuffer (size outW x outH, centered)
void rasterize_shape_layer(ms::ImageBuffer& buf, int outW, int outH, float scaleX, float scaleY,
                           const std::string& shapeKind, float layerW, float layerH, float cornerRadius,
                           RGBA fill, RGBA stroke, float strokeW) {
  buf.allocate(outW, outH, ms::PixelFormat::RGBA8);
  buf.clear(0.f, 0.f, 0.f, 0.f);

  const float w = std::max(4.f, layerW * scaleX);
  const float h = std::max(4.f, layerH * scaleY);
  const float hw = w * 0.5f;
  const float hh = h * 0.5f;
  const float cx = outW * 0.5f;
  const float cy = outH * 0.5f;
  const float r = std::min({hw, hh, std::max(0.f, cornerRadius * scaleX)});
  const float sw = std::max(0.f, strokeW * scaleX);

  const int x0 = std::max(0, static_cast<int>(std::floor(cx - hw - sw - 4.f)));
  const int x1 = std::min(outW, static_cast<int>(std::ceil(cx + hw + sw + 4.f)));
  const int y0 = std::max(0, static_cast<int>(std::floor(cy - hh - sw - 4.f)));
  const int y1 = std::min(outH, static_cast<int>(std::ceil(cy + hh + sw + 4.f)));

  const bool isCircle = (shapeKind == "circle" || shapeKind == "ring");
  const bool isRounded = (shapeKind == "rounded");
  const float ringRadius = std::min(hw, hh);

  for (int y = y0; y < y1; ++y) {
    uint8_t* row = buf.data() + static_cast<size_t>(y) * buf.stride();
    const float py = (y + 0.5f) - cy;
    for (int x = x0; x < x1; ++x) {
      const float px = (x + 0.5f) - cx;
      float sdf = 0.f;
      if (isCircle) {
        const float nx = px / std::max(1.f, hw);
        const float ny = py / std::max(1.f, hh);
        sdf = (std::sqrt(nx * nx + ny * ny) - 1.f) * ringRadius;
      } else if (isRounded && r > 0.5f) {
        const float qx = std::abs(px) - (hw - r);
        const float qy = std::abs(py) - (hh - r);
        const float mx = std::max(qx, 0.f);
        const float my = std::max(qy, 0.f);
        sdf = std::sqrt(mx * mx + my * my) + std::min(std::max(qx, qy), 0.f) - r;
      } else {
        const float dx = std::abs(px) - hw;
        const float dy = std::abs(py) - hh;
        sdf = std::max(dx, dy);
      }

      float fillA = 0.f;
      if (fill.a > 0.001f) {
        fillA = std::clamp(0.5f - sdf, 0.f, 1.f) * fill.a;
      }
      float strokeA = 0.f;
      if (sw > 0.05f && stroke.a > 0.001f) {
        float edgeDist = std::abs(sdf) - sw * 0.5f;
        strokeA = std::clamp(0.5f - edgeDist, 0.f, 1.f) * stroke.a;
      }

      // Source-over stroke on top of fill (straight RGBA8)
      const float outA = strokeA + fillA * (1.f - strokeA);
      if (outA <= 1e-4f) continue;
      const float outR = (stroke.r * strokeA + fill.r * fillA * (1.f - strokeA)) / outA;
      const float outG = (stroke.g * strokeA + fill.g * fillA * (1.f - strokeA)) / outA;
      const float outB = (stroke.b * strokeA + fill.b * fillA * (1.f - strokeA)) / outA;
      uint8_t* p = row + x * 4;
      p[0] = static_cast<uint8_t>(std::clamp(outR, 0.f, 1.f) * 255.f + 0.5f);
      p[1] = static_cast<uint8_t>(std::clamp(outG, 0.f, 1.f) * 255.f + 0.5f);
      p[2] = static_cast<uint8_t>(std::clamp(outB, 0.f, 1.f) * 255.f + 0.5f);
      p[3] = static_cast<uint8_t>(std::clamp(outA, 0.f, 1.f) * 255.f + 0.5f);
    }
  }
}

void composite_transformed_layer(const ms::ImageBuffer& src, ms::ImageBuffer& dst,
                                 float tx, float ty, float sx, float sy, float rotDeg,
                                 float opacity, const std::string& blendMode) {
  if (!src.valid() || !dst.valid() || opacity <= 0.001f) return;
  if (std::abs(sx) < 1e-3f || std::abs(sy) < 1e-3f) return;

  const int W = dst.width();
  const int H = dst.height();
  const uint8_t* sdata = src.data();
  const size_t sstride = src.stride();

  // Find tight non-transparent bounding box in src to avoid scanning empty transparent margins
  int sMinX = W, sMinY = H, sMaxX = -1, sMaxY = -1;
  for (int y = 0; y < H; ++y) {
    const uint8_t* row = sdata + static_cast<size_t>(y) * sstride;
    for (int x = 0; x < W; ++x) {
      if (row[x * 4 + 3] != 0) {
        if (x < sMinX) sMinX = x;
        if (x > sMaxX) sMaxX = x;
        if (y < sMinY) sMinY = y;
        if (y > sMaxY) sMaxY = y;
      }
    }
  }
  if (sMaxX < sMinX || sMaxY < sMinY) return;

  enum class Blend { Normal, Screen, Multiply, Overlay, Add };
  Blend bm = Blend::Normal;
  if (blendMode == "screen") bm = Blend::Screen;
  else if (blendMode == "multiply") bm = Blend::Multiply;
  else if (blendMode == "overlay") bm = Blend::Overlay;
  else if (blendMode == "add") bm = Blend::Add;

  auto blend_pixel = [&](uint8_t* dp, float sr, float sg, float sb, float sa) {
    const float dr = dp[0] / 255.f;
    const float dg = dp[1] / 255.f;
    const float db = dp[2] / 255.f;
    const float da = dp[3] / 255.f;

    float br = sr, bg = sg, bb = sb;
    switch (bm) {
      case Blend::Normal: break;
      case Blend::Screen:
        br = 1.f - (1.f - dr) * (1.f - sr);
        bg = 1.f - (1.f - dg) * (1.f - sg);
        bb = 1.f - (1.f - db) * (1.f - sb);
        break;
      case Blend::Multiply:
        br = dr * sr; bg = dg * sg; bb = db * sb;
        break;
      case Blend::Overlay:
        br = dr < 0.5f ? 2.f * dr * sr : 1.f - 2.f * (1.f - dr) * (1.f - sr);
        bg = dg < 0.5f ? 2.f * dg * sg : 1.f - 2.f * (1.f - dg) * (1.f - sg);
        bb = db < 0.5f ? 2.f * db * sb : 1.f - 2.f * (1.f - db) * (1.f - sb);
        break;
      case Blend::Add:
        br = std::min(1.f, dr + sr);
        bg = std::min(1.f, dg + sg);
        bb = std::min(1.f, db + sb);
        break;
    }

    const float ia = 1.f - sa;
    dp[0] = static_cast<uint8_t>(std::clamp(br * sa + dr * ia, 0.f, 1.f) * 255.f + 0.5f);
    dp[1] = static_cast<uint8_t>(std::clamp(bg * sa + dg * ia, 0.f, 1.f) * 255.f + 0.5f);
    dp[2] = static_cast<uint8_t>(std::clamp(bb * sa + db * ia, 0.f, 1.f) * 255.f + 0.5f);
    dp[3] = static_cast<uint8_t>(std::clamp(sa + da * ia, 0.f, 1.f) * 255.f + 0.5f);
  };

  // Fast path: unrotated, unscaled integer translation
  if (std::abs(rotDeg) < 1e-3f && std::abs(sx - 1.f) < 1e-3f && std::abs(sy - 1.f) < 1e-3f &&
      std::abs(tx - std::round(tx)) < 0.15f && std::abs(ty - std::round(ty)) < 0.15f) {
    const int ox = static_cast<int>(std::round(tx));
    const int oy = static_cast<int>(std::round(ty));
    const int x0 = std::max(0, sMinX + ox);
    const int x1 = std::min(W, sMaxX + 1 + ox);
    const int y0 = std::max(0, sMinY + oy);
    const int y1 = std::min(H, sMaxY + 1 + oy);
    for (int y = y0; y < y1; ++y) {
      const uint8_t* srow = sdata + static_cast<size_t>(y - oy) * sstride;
      uint8_t* drow = dst.data() + static_cast<size_t>(y) * dst.stride();
      for (int x = x0; x < x1; ++x) {
        const uint8_t* sp = srow + (x - ox) * 4;
        if (sp[3] == 0) continue;
        const float sa = (sp[3] / 255.f) * opacity;
        if (sa <= 0.002f) continue;
        blend_pixel(drow + x * 4, sp[0] / 255.f, sp[1] / 255.f, sp[2] / 255.f, sa);
      }
    }
    return;
  }

  const float cx = W * 0.5f;
  const float cy = H * 0.5f;
  const float rad = rotDeg * 3.14159265358979f / 180.f;
  const float cf = std::cos(rad);
  const float sf = std::sin(rad);
  const float c = std::cos(-rad);
  const float s = std::sin(-rad);
  const float invSx = 1.f / sx;
  const float invSy = 1.f / sy;

  // Project the 4 corners of tight src bounding box to clip destination scanlines
  float dstMinX = static_cast<float>(W), dstMaxX = 0.f;
  float dstMinY = static_cast<float>(H), dstMaxY = 0.f;
  const float corners[4][2] = {
    {static_cast<float>(sMinX) - 1.f - cx, static_cast<float>(sMinY) - 1.f - cy},
    {static_cast<float>(sMaxX) + 2.f - cx, static_cast<float>(sMinY) - 1.f - cy},
    {static_cast<float>(sMinX) - 1.f - cx, static_cast<float>(sMaxY) + 2.f - cy},
    {static_cast<float>(sMaxX) + 2.f - cx, static_cast<float>(sMaxY) + 2.f - cy},
  };
  for (int i = 0; i < 4; ++i) {
    const float sxp = corners[i][0] * sx;
    const float syp = corners[i][1] * sy;
    const float dx = sxp * cf - syp * sf + cx + tx;
    const float dy = sxp * sf + syp * cf + cy + ty;
    dstMinX = std::min(dstMinX, dx);
    dstMaxX = std::max(dstMaxX, dx);
    dstMinY = std::min(dstMinY, dy);
    dstMaxY = std::max(dstMaxY, dy);
  }
  const int yStart = std::clamp(static_cast<int>(std::floor(dstMinY)), 0, H);
  const int yEnd = std::clamp(static_cast<int>(std::ceil(dstMaxY)), 0, H);
  const int xStart = std::clamp(static_cast<int>(std::floor(dstMinX)), 0, W);
  const int xEnd = std::clamp(static_cast<int>(std::ceil(dstMaxX)), 0, W);

  for (int y = yStart; y < yEnd; ++y) {
    uint8_t* drow = dst.data() + static_cast<size_t>(y) * dst.stride();
    const float dy = (y + 0.5f) - (cy + ty);
    for (int x = xStart; x < xEnd; ++x) {
      const float dx = (x + 0.5f) - (cx + tx);
      const float rx = (dx * c - dy * s) * invSx + cx - 0.5f;
      const float ry = (dx * s + dy * c) * invSy + cy - 0.5f;
      if (rx < sMinX - 1.f || ry < sMinY - 1.f || rx > sMaxX + 1.f || ry > sMaxY + 1.f) continue;

      const int x0 = std::clamp(static_cast<int>(std::floor(rx)), 0, W - 1);
      const int y0 = std::clamp(static_cast<int>(std::floor(ry)), 0, H - 1);
      const int x1 = std::min(x0 + 1, W - 1);
      const int y1 = std::min(y0 + 1, H - 1);
      const float fx = std::clamp(rx - x0, 0.f, 1.f);
      const float fy = std::clamp(ry - y0, 0.f, 1.f);

      const uint8_t* p00 = sdata + static_cast<size_t>(y0) * sstride + x0 * 4;
      const uint8_t* p10 = sdata + static_cast<size_t>(y0) * sstride + x1 * 4;
      const uint8_t* p01 = sdata + static_cast<size_t>(y1) * sstride + x0 * 4;
      const uint8_t* p11 = sdata + static_cast<size_t>(y1) * sstride + x1 * 4;

      if ((p00[3] | p10[3] | p01[3] | p11[3]) == 0) continue;

      const float w00 = (1.f - fx) * (1.f - fy);
      const float w10 = fx * (1.f - fy);
      const float w01 = (1.f - fx) * fy;
      const float w11 = fx * fy;

      const float sa = ((p00[3] * w00 + p10[3] * w10 + p01[3] * w01 + p11[3] * w11) / 255.f) * opacity;
      if (sa <= 0.002f) continue;

      const float sr = (p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11) / 255.f;
      const float sg = (p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11) / 255.f;
      const float sb = (p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11) / 255.f;

      blend_pixel(drow + x * 4, sr, sg, sb, sa);
    }
  }
}

std::vector<ms::EffectOp> build_cpp_effects(const JsonValue* effectsArr, float scaleX) {
  std::vector<ms::EffectOp> ops;
  if (!effectsArr || !effectsArr->is_arr()) return ops;
  for (const auto& fx : effectsArr->arr_val) {
    if (!fx.boolean("enabled", true)) continue;
    const std::string defId = fx.str("definitionId");
    const JsonValue* params = fx.get("params");
    auto pnum = [&](const std::string& k, double def) {
      return params ? params->num(k, def) : def;
    };

    if (defId == "org.motionstudio.gaussian_blur") {
      ms::EffectOp op;
      op.id = "gaussian_blur";
      op.enabled = true;
      op.params["radius"] = std::max(0.0, pnum("radius", 6.0) * scaleX);
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.brightness_contrast") {
      ms::EffectOp op;
      op.id = "brightness_contrast";
      op.enabled = true;
      op.params["brightness"] = (pnum("brightness", 100.0) - 100.0) / 100.0;
      op.params["contrast"] = pnum("contrast", 100.0) / 100.0;
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.grayscale") {
      ms::EffectOp op;
      op.id = "grayscale";
      op.enabled = true;
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.sepia") {
      ms::EffectOp op;
      op.id = "sepia";
      op.enabled = true;
      op.params["amount"] = pnum("amount", 75.0) / 100.0;
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.invert") {
      ms::EffectOp op;
      op.id = "invert";
      op.enabled = true;
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.vignette") {
      ms::EffectOp op;
      op.id = "vignette";
      op.enabled = true;
      op.params["strength"] = pnum("strength", 48.0) / 100.0;
      op.params["radius"] = std::clamp(pnum("feather", 65.0) / 70.0, 0.2, 1.5);
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.glow") {
      ms::EffectOp op;
      op.id = "glow";
      op.enabled = true;
      op.params["amount"] = 0.65;
      op.params["radius"] = std::max(1.0, pnum("intensity", 12.0) * scaleX);
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.mirror") {
      ms::EffectOp op;
      op.id = "mirror";
      op.enabled = true;
      op.params["horizontal"] = pnum("horizontal", 1.0);
      ops.push_back(std::move(op));
    } else if (defId == "org.motionstudio.chromakey") {
      ms::EffectOp op;
      op.id = "chromakey";
      op.enabled = true;
      op.params["tolerance"] = pnum("tolerance", 32.0) / 100.0;
      ops.push_back(std::move(op));
    } else if (defId == "community.pack.film_look") {
      ms::EffectOp sepiaOp;
      sepiaOp.id = "sepia";
      sepiaOp.enabled = true;
      sepiaOp.params["amount"] = pnum("warmth", 35.0) / 220.0;
      ops.push_back(std::move(sepiaOp));
      ms::EffectOp bcOp;
      bcOp.id = "brightness_contrast";
      bcOp.enabled = true;
      bcOp.params["brightness"] = 0.0;
      bcOp.params["contrast"] = pnum("contrast", 118.0) / 100.0;
      ops.push_back(std::move(bcOp));
    } else {
      ms::EffectOp op;
      op.id = defId;
      op.enabled = true;
      if (params && params->is_obj()) {
        for (const auto& kv : params->obj_val) {
          if (kv.second.type == JsonValue::Number) op.params[kv.first] = kv.second.num_val;
        }
      }
      ops.push_back(std::move(op));
    }
  }
  return ops;
}

// Media decode cache (stores decoded still/frame buffers keyed by path + quantized time)
struct MediaCache {
  struct Entry {
    ms::ImageBuffer buf;
  };
  std::unordered_map<std::string, Entry> map;

  const ms::ImageBuffer* get_or_decode(const std::string& path, double timeSec, int maxW, int maxH) {
    if (path.empty()) return nullptr;
    const int frameBucket = static_cast<int>(std::floor(timeSec * 30.0));
    const std::string key = path + "@" + std::to_string(maxW) + "x" + std::to_string(maxH) + "#" + std::to_string(frameBucket);
    auto it = map.find(key);
    if (it != map.end()) return &it->second.buf;

    ms::ImageBuffer decoded;
    ms::Error e = ms::ffmpeg_decode_frame(path, std::max(0.0, timeSec), decoded, maxW, maxH);
    if (!e.ok() || !decoded.valid()) return nullptr;
    if (map.size() > 64) map.clear();
    auto& slot = map[key];
    slot.buf.swap(decoded);
    return &slot.buf;
  }
};

MediaCache g_media_cache;
std::unordered_map<std::string, std::unique_ptr<ms::ImageBuffer>> g_layer_cache;
std::string g_last_engine_hash;

std::string make_layer_cache_key(const JsonValue& l, const JsonValue* mediaPaths,
                                 int outW, int outH, float projW, float projH,
                                 bool& isCacheable) {
  const std::string type = l.str("type");
  isCacheable = (type == "text" || type == "shape" || type == "3d" || type == "image");
  if (!isCacheable) return {};

  const JsonValue* fxArr = l.get("effects");
  if (fxArr && fxArr->is_arr()) {
    for (const auto& fx : fxArr->arr_val) {
      if (fx.boolean("enabled", true) && fx.str("definitionId") == "vhs") {
        isCacheable = false;
        return {};
      }
    }
  }

  std::ostringstream ss;
  ss << outW << "x" << outH << "|" << projW << "x" << projH
     << "|" << l.str("id") << "|" << type
     << "|" << l.str("text") << "|" << l.num("fontSize", 64.0)
     << "|" << l.str("fillColor") << "|" << l.str("strokeColor") << "|" << l.num("strokeWidth", 0.0)
     << "|" << l.str("shapeKind") << "|" << l.num("width", 320.0) << "|" << l.num("height", 180.0)
     << "|" << l.num("cornerRadius", 20.0);

  if (type == "image" && mediaPaths) {
    ss << "|M:" << mediaPaths->str(l.str("mediaId"));
  }
  const JsonValue* masks = l.get("masks");
  if (masks && masks->is_arr()) {
    for (const auto& m : masks->arr_val) {
      ss << "|MK:" << m.boolean("enabled", true) << ":" << m.str("shape")
         << ":" << m.num("widthPct", 80) << ":" << m.num("heightPct", 80)
         << ":" << m.num("feather", 0) << ":" << m.boolean("inverted", false);
    }
  }
  if (fxArr && fxArr->is_arr()) {
    for (const auto& fx : fxArr->arr_val) {
      ss << "|FX:" << fx.boolean("enabled", true) << ":" << fx.str("definitionId");
      const JsonValue* params = fx.get("params");
      if (params && params->is_obj()) {
        for (const auto& kv : params->obj_val) {
          ss << ":" << kv.first << "=" << kv.second.num_val;
        }
      }
    }
  }
  return ss.str();
}

void sync_project_into_engine(const JsonValue& proj, const JsonValue* mediaPaths) {
  std::ostringstream fp;
  fp << proj.str("id") << "|" << proj.str("name") << "|" << proj.num("width") << "x" << proj.num("height")
     << "|" << proj.num("fps");
  const JsonValue* layers = proj.get("layers");
  if (layers && layers->is_arr()) {
    fp << "|L" << layers->arr_val.size();
    for (const auto& l : layers->arr_val) {
      fp << ":" << l.str("id") << ":" << l.str("type") << ":" << l.str("text") << ":" << l.num("startTime") << ":" << l.num("duration");
    }
  }
  const JsonValue* cg = proj.get("colorGrade");
  if (cg) {
    fp << "|G" << cg->num("exposure") << ":" << cg->num("contrast", 100) << ":" << cg->num("saturation", 100);
  }
  const std::string hash = fp.str();
  ms::Engine& eng = ms::Engine::instance();
  if (hash == g_last_engine_hash && eng.is_initialized()) return;
  g_last_engine_hash = hash;

  const int w = std::max(16, static_cast<int>(proj.num("width", 1920)));
  const int h = std::max(16, static_cast<int>(proj.num("height", 1080)));
  const float fps = static_cast<float>(std::max(1.0, proj.num("fps", 30.0)));
  eng.new_project(proj.str("name", "Untitled"), w, h, fps);
  eng.project().meta().duration = std::max(0.5, proj.num("duration", 8.0));

  std::unordered_map<std::string, ms::MediaId> importedMedia;
  if (mediaPaths && mediaPaths->is_obj()) {
    for (const auto& kv : mediaPaths->obj_val) {
      if (kv.second.type == JsonValue::String && !kv.second.str_val.empty()) {
        ms::MediaId mid = eng.project().import_media(kv.second.str_val);
        if (mid) importedMedia[kv.first] = mid;
      }
    }
  }

  if (layers && layers->is_arr()) {
    // Bottom-to-top so Video 1 holds bottommost clips
    for (auto it = layers->arr_val.rbegin(); it != layers->arr_val.rend(); ++it) {
      const auto& l = *it;
      const std::string type = l.str("type");
      const ms::TrackId tid = eng.add_track(l.str("name", "Layer"), type == "audio" ? 2 : 0);
      if (!tid) continue;
      eng.set_track_flags(tid, l.boolean("muted", false), l.boolean("locked", false),
                          l.boolean("visible", true), l.boolean("solo", false));

      const double start = std::max(0.0, l.num("startTime", 0.0));
      const double dur = std::max(0.1, l.num("duration", 4.0));
      ms::ClipId cid = 0;

      if (type == "text") {
        ms::TextStyle style;
        style.font = "archivo";
        style.size = static_cast<float>(l.num("fontSize", 64.0));
        ms::set_text_color(style, l.str("fillColor", "#ffffff"));
        style.align = ms::TextAlign::Center;
        style.anchor = ms::TextAnchor::Middle;
        cid = eng.add_text_clip(tid, start, dur, l.str("text", "Text"), style);
      } else if (type == "adjustment") {
        cid = eng.add_adjustment_clip(tid, start, dur);
      } else if (type == "camera" || type == "light") {
        cid = eng.add_null_clip(tid, start, dur);
      } else {
        const std::string mediaId = l.str("mediaId");
        auto mit = importedMedia.find(mediaId);
        if (mit != importedMedia.end()) {
          cid = eng.add_clip(tid, mit->second, start, dur);
        } else {
          cid = eng.add_null_clip(tid, start, dur);
        }
      }

      if (cid) {
        const auto ops = build_cpp_effects(l.get("effects"), 1.0f);
        for (size_t ei = 0; ei < ops.size(); ++ei) {
          const int idx = eng.add_effect(tid, cid, ops[ei].id);
          if (idx >= 0) {
            for (const auto& kv : ops[ei].params) {
              eng.set_effect_param(tid, cid, idx, kv.first, static_cast<float>(kv.second));
            }
          }
        }
        const JsonValue* masks = l.get("masks");
        if (masks && masks->is_arr()) {
          for (const auto& m : masks->arr_val) {
            if (!m.boolean("enabled", true)) continue;
            const int shape = (m.str("shape") == "ellipse") ? 1 : 0;
            const float mw = static_cast<float>(m.num("widthPct", 80.0) / 100.0);
            const float mh = static_cast<float>(m.num("heightPct", 80.0) / 100.0);
            const float mx = (1.f - mw) * 0.5f;
            const float my = (1.f - mh) * 0.5f;
            eng.add_clip_mask(tid, cid, shape, mx, my, mw, mh,
                              static_cast<float>(m.num("feather", 0.0)),
                              m.boolean("inverted", false), 0);
          }
        }
      }
    }
  }

  const JsonValue* markers = proj.get("markers");
  if (markers && markers->is_arr()) {
    for (const auto& mk : markers->arr_val) {
      eng.add_marker(mk.num("time", 0.0), mk.str("label", "Marker"));
    }
  }

  if (cg && cg->is_obj()) {
    eng.set_grade(
        static_cast<float>(cg->num("exposure", 0.0)),
        static_cast<float>(cg->num("contrast", 100.0) / 100.0),
        static_cast<float>(cg->num("saturation", 100.0) / 100.0),
        static_cast<float>(cg->num("temperature", 0.0) / 50.0),
        0.f, 1.f, 1.f);
    eng.set_grade_tonal(
        static_cast<float>(cg->num("shadows", 0.0) / 50.0),
        static_cast<float>(cg->num("highlights", 0.0) / 50.0),
        0.f);
  }
}

bool render_project_frame(const JsonValue& proj, const JsonValue* mediaPaths,
                          double timeSec, int outW, int outH,
                          ms::ImageBuffer& outFrame) {
  if (!outFrame.allocate(outW, outH, ms::PixelFormat::RGBA8)) return false;
  const RGBA bg = parse_hex_color(proj.str("backgroundColor", "#0c0c12"), {0.047f, 0.047f, 0.071f, 1.f});
  outFrame.clear(bg.r, bg.g, bg.b, bg.a);

  const float projW = static_cast<float>(std::max(16.0, proj.num("width", 1920.0)));
  const float projH = static_cast<float>(std::max(16.0, proj.num("height", 1080.0)));
  const float scaleX = static_cast<float>(outW) / projW;
  const float scaleY = static_cast<float>(outH) / projH;

  const JsonValue* layers = proj.get("layers");
  if (layers && layers->is_arr()) {
    bool anySolo = false;
    for (const auto& l : layers->arr_val) {
      const std::string tp = l.str("type");
      if (l.boolean("solo", false) && tp != "audio") {
        anySolo = true;
        break;
      }
    }

    ms::ImageBuffer layerBuf, fxTmp, maskImg;

    // Render bottom-to-top
    for (auto it = layers->arr_val.rbegin(); it != layers->arr_val.rend(); ++it) {
      const auto& l = *it;
      const std::string type = l.str("type");
      if (type == "audio" || type == "camera" || type == "light") continue;
      if (!l.boolean("visible", true)) continue;
      if (anySolo && !l.boolean("solo", false)) continue;

      const double start = l.num("startTime", 0.0);
      const double dur = l.num("duration", 8.0);
      if (timeSec + 1e-6 < start || timeSec > start + dur + 1e-6) continue;

      const JsonValue* tr = l.get("transform");
      const JsonValue* kfs = l.get("keyframes");

      const float x = static_cast<float>(eval_prop_curve(kfs, "x", timeSec, tr ? tr->num("x", 0.0) : 0.0));
      const float y = static_cast<float>(eval_prop_curve(kfs, "y", timeSec, tr ? tr->num("y", 0.0) : 0.0));
      const float sc = static_cast<float>(eval_prop_curve(kfs, "scale", timeSec, tr ? tr->num("scale", 100.0) : 100.0)) / 100.f;
      const float rot = static_cast<float>(eval_prop_curve(kfs, "rotation", timeSec, tr ? tr->num("rotation", 0.0) : 0.0));
      const float rotX = tr ? static_cast<float>(tr->num("rotationX", 0.0)) : 0.f;
      const float rotY = tr ? static_cast<float>(tr->num("rotationY", 0.0)) : 0.f;
      const float opacity = static_cast<float>(eval_prop_curve(kfs, "opacity", timeSec, tr ? tr->num("opacity", 100.0) : 100.0)) / 100.f;
      if (opacity <= 0.002f) continue;

      if (type == "adjustment") {
        const auto ops = build_cpp_effects(l.get("effects"), scaleX);
        if (!ops.empty()) {
          ms::EffectStack::apply(ops, outFrame, fxTmp, timeSec - start);
          if (fxTmp.valid()) outFrame.swap(fxTmp);
        }
        continue;
      }

      bool cacheable = false;
      const std::string cacheKey = make_layer_cache_key(l, mediaPaths, outW, outH, projW, projH, cacheable);
      const ms::ImageBuffer* srcLayerPtr = nullptr;

      if (cacheable) {
        auto cit = g_layer_cache.find(cacheKey);
        if (cit != g_layer_cache.end() && cit->second && cit->second->valid()) {
          srcLayerPtr = cit->second.get();
        }
      }

      if (!srcLayerPtr) {
        bool rendered = false;
        if (type == "text") {
          ms::TextStyle style;
          style.font = "archivo";
          style.size = std::max(8.f, static_cast<float>(l.num("fontSize", 64.0)) * scaleX);
          style.align = ms::TextAlign::Center;
          style.anchor = ms::TextAnchor::Middle;
          ms::set_text_color(style, l.str("fillColor", "#ffffff"));
          ms::Error te = ms::render_text(layerBuf, outW, outH, style, l.str("text", "Text Layer"), 1.0);
          rendered = te.ok() && layerBuf.valid();
        } else if (type == "shape" || type == "3d") {
          const RGBA fill = parse_hex_color(l.str("fillColor", "#6d28d9"), {0.42f, 0.16f, 0.85f, 1.f});
          const RGBA stroke = parse_hex_color(l.str("strokeColor", "#c4b5fd"), {0.77f, 0.71f, 0.99f, 1.f});
          rasterize_shape_layer(layerBuf, outW, outH, scaleX, scaleY,
                                l.str("shapeKind", "rounded"),
                                static_cast<float>(l.num("width", 320.0)),
                                static_cast<float>(l.num("height", 180.0)),
                                static_cast<float>(l.num("cornerRadius", 20.0)),
                                fill, stroke, static_cast<float>(l.num("strokeWidth", 0.0)));
          rendered = layerBuf.valid();
        } else if ((type == "image" || type == "video") && mediaPaths) {
          const std::string mid = l.str("mediaId");
          const std::string mpath = mediaPaths->str(mid);
          const int targetW = std::max(16, static_cast<int>(std::round(l.num("width", 480.0) * scaleX)));
          const int targetH = std::max(16, static_cast<int>(std::round(l.num("height", 270.0) * scaleY)));
          const ms::ImageBuffer* decoded = g_media_cache.get_or_decode(mpath, timeSec - start, targetW, targetH);
          if (decoded && decoded->valid()) {
            layerBuf.allocate(outW, outH, ms::PixelFormat::RGBA8);
            layerBuf.clear(0.f, 0.f, 0.f, 0.f);
            const int ox = (outW - decoded->width()) / 2;
            const int oy = (outH - decoded->height()) / 2;
            for (int dy = 0; dy < decoded->height(); ++dy) {
              const int yy = oy + dy;
              if (yy < 0 || yy >= outH) continue;
              const uint8_t* sr = decoded->data() + static_cast<size_t>(dy) * decoded->stride();
              uint8_t* dr = layerBuf.data() + static_cast<size_t>(yy) * layerBuf.stride();
              for (int dx = 0; dx < decoded->width(); ++dx) {
                const int xx = ox + dx;
                if (xx < 0 || xx >= outW) continue;
                std::memcpy(dr + xx * 4, sr + dx * 4, 4);
              }
            }
            rendered = true;
          }
        }

        if (!rendered) continue;

        // Apply layer masks via C++ ms::rasterize_masks + ms::apply_mask_inplace
        const JsonValue* masks = l.get("masks");
        if (masks && masks->is_arr() && !masks->arr_val.empty()) {
          std::vector<ms::Mask> msMasks;
          const float lwNorm = std::clamp(static_cast<float>(l.num("width", 420.0)) / projW, 0.05f, 1.f);
          const float lhNorm = std::clamp(static_cast<float>(l.num("height", 240.0)) / projH, 0.05f, 1.f);
          for (const auto& m : masks->arr_val) {
            if (!m.boolean("enabled", true)) continue;
            ms::Mask mm;
            mm.shape = (m.str("shape") == "ellipse") ? ms::MaskShape::Ellipse : ms::MaskShape::Rect;
            mm.w = std::clamp(lwNorm * static_cast<float>(m.num("widthPct", 80.0) / 100.0), 0.02f, 1.f);
            mm.h = std::clamp(lhNorm * static_cast<float>(m.num("heightPct", 80.0) / 100.0), 0.02f, 1.f);
            mm.x = (1.f - mm.w) * 0.5f;
            mm.y = (1.f - mm.h) * 0.5f;
            mm.feather = static_cast<float>(m.num("feather", 0.0));
            mm.inverted = m.boolean("inverted", false);
            mm.enabled = true;
            msMasks.push_back(mm);
          }
          if (!msMasks.empty() && ms::rasterize_masks(msMasks, outW, outH, maskImg).ok() && maskImg.valid()) {
            ms::apply_mask_inplace(layerBuf, maskImg, ms::MaskMode::Alpha);
          }
        }

        // Apply layer CPU effect stack via C++ ms::EffectStack::apply
        const auto ops = build_cpp_effects(l.get("effects"), scaleX);
        if (!ops.empty()) {
          ms::EffectStack::apply(ops, layerBuf, fxTmp, timeSec - start);
          if (fxTmp.valid()) layerBuf.swap(fxTmp);
        }

        if (cacheable) {
          if (g_layer_cache.size() >= 32) g_layer_cache.clear();
          auto entry = std::make_unique<ms::ImageBuffer>();
          entry->swap(layerBuf);
          srcLayerPtr = entry.get();
          g_layer_cache[cacheKey] = std::move(entry);
        } else {
          srcLayerPtr = &layerBuf;
        }
      }

      const bool is3D = l.boolean("is3D", false);
      const float perspX = is3D ? std::cos(rotY * 3.14159265f / 180.f) : 1.f;
      const float perspY = is3D ? std::cos(rotX * 3.14159265f / 180.f) : 1.f;
      composite_transformed_layer(*srcLayerPtr, outFrame, x * scaleX, y * scaleY,
                                  sc * perspX, sc * perspY, rot, opacity, l.str("blendMode", "normal"));
    }
  }

  // Apply master finishing grade via C++ ms::apply_finishing_grade
  const JsonValue* cg = proj.get("colorGrade");
  if (cg && cg->is_obj()) {
    ms::GradeSettings g;
    g.exposure = static_cast<float>(cg->num("exposure", 0.0));
    g.contrast = static_cast<float>(cg->num("contrast", 100.0) / 100.0);
    g.saturation = static_cast<float>(cg->num("saturation", 100.0) / 100.0);
    g.temperature = static_cast<float>(cg->num("temperature", 0.0) / 50.0);
    g.shadows = static_cast<float>(cg->num("shadows", 0.0) / 50.0);
    g.highlights = static_cast<float>(cg->num("highlights", 0.0) / 50.0);
    const JsonValue* lift = cg->get("lift");
    const JsonValue* gamma = cg->get("gamma");
    const JsonValue* gain = cg->get("gain");
    if (lift && lift->is_arr() && lift->arr_val.size() >= 3) {
      g.lift = static_cast<float>((lift->arr_val[0].num_val + lift->arr_val[1].num_val + lift->arr_val[2].num_val) / 3.0);
    }
    if (gamma && gamma->is_arr() && gamma->arr_val.size() >= 3) {
      g.gamma = static_cast<float>((gamma->arr_val[0].num_val + gamma->arr_val[1].num_val + gamma->arr_val[2].num_val) / 3.0);
    }
    if (gain && gain->is_arr() && gain->arr_val.size() >= 3) {
      g.gain = static_cast<float>((gain->arr_val[0].num_val + gain->arr_val[1].num_val + gain->arr_val[2].num_val) / 3.0);
    }
    ms::apply_finishing_grade(outFrame, g);
  }

  return true;
}

void write_histogram_json(std::ostringstream& ss, const ms::ImageBuffer& buf) {
  ms::ScopeHistogram hist;
  ms::Scopes::histogram(buf, hist);
  constexpr int kBins = 48;
  int rBins[kBins]{}, gBins[kBins]{}, bBins[kBins]{}, yBins[kBins]{};
  int peak = 1;
  for (int i = 0; i < 256; ++i) {
    int bi = std::min(kBins - 1, (i * kBins) / 256);
    rBins[bi] += hist.bins_r[i];
    gBins[bi] += hist.bins_g[i];
    bBins[bi] += hist.bins_b[i];
    yBins[bi] += hist.bins_y[i];
  }
  for (int i = 0; i < kBins; ++i) {
    peak = std::max({peak, rBins[i], gBins[i], bBins[i], yBins[i]});
  }
  auto emit_arr = [&](const char* name, const int* arr) {
    ss << "\"" << name << "\":[";
    for (int i = 0; i < kBins; ++i) {
      if (i) ss << ",";
      // Log-scaled percentage 0..100 for readable scope trace
      const double norm = std::log1p(static_cast<double>(arr[i])) / std::log1p(static_cast<double>(peak));
      ss << static_cast<int>(std::round(std::clamp(norm * 100.0, 2.0, 100.0)));
    }
    ss << "]";
  };
  ss << "{";
  emit_arr("red", rBins);
  ss << ",";
  emit_arr("green", gBins);
  ss << ",";
  emit_arr("blue", bBins);
  ss << ",";
  emit_arr("luma", yBins);
  ss << "}";
}

} // namespace

int main(int argc, char** argv) {
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);

  ms::set_text_font_dir("ms/MotionStudio_Rebuild/android/app/src/main/assets/text");
  ms::Engine::instance().init(1920, 1080);

  if (argc > 1 && std::string(argv[1]) == "--pipe-export") {
    std::string line;
    if (!std::getline(std::cin, line) || line.empty()) return 2;
    JsonValue req;
    JsonParser parser(line);
    if (!parser.parse(req) || !req.is_obj()) return 3;
    const JsonValue* proj = req.get("project");
    if (!proj || !proj->is_obj()) return 4;
    const JsonValue* mediaPaths = req.get("mediaPaths");
    const int outW = std::clamp(static_cast<int>(req.num("width", 1280.0)), 64, 3840);
    const int outH = std::clamp(static_cast<int>(req.num("height", 720.0)), 64, 2160);
    const double fps = std::clamp(req.num("fps", 30.0), 1.0, 120.0);
    const double duration = std::clamp(req.num("duration", 4.0), 0.1, 120.0);
    const int totalFrames = std::max(1, static_cast<int>(std::ceil(duration * fps)));

    ms::ImageBuffer frame;
    for (int f = 0; f < totalFrames; ++f) {
      const double t = static_cast<double>(f) / fps;
      if (!render_project_frame(*proj, mediaPaths, t, outW, outH, frame)) return 5;
      const size_t bytes = static_cast<size_t>(frame.width()) * frame.height() * 4;
      std::cout.write(reinterpret_cast<const char*>(frame.data()), static_cast<std::streamsize>(bytes));
      if (!std::cout) return 6;
    }
    std::cout.flush();
    return 0;
  }

  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.empty()) continue;
    JsonValue req;
    JsonParser parser(line);
    if (!parser.parse(req) || !req.is_obj()) {
      std::cout << "{\"ok\":false,\"error\":\"invalid JSON request\"}\n" << std::flush;
      continue;
    }

    const std::string op = req.str("op");
    if (op == "health") {
      const auto& fonts = ms::bundled_text_fonts();
      std::ostringstream ss;
      ss << "{\"ok\":true,\"engine\":\"MotionStudio C++17\","
         << "\"decoderBackend\":\"" << json_escape(ms_decoder_backend()) << "\","
         << "\"fonts\":[";
      for (size_t i = 0; i < fonts.size(); ++i) {
        if (i) ss << ",";
        ss << "\"" << json_escape(fonts[i]) << "\"";
      }
      ss << "]}";
      std::cout << ss.str() << "\n" << std::flush;
      continue;
    }

    if (op == "sync_and_render") {
      const JsonValue* proj = req.get("project");
      if (!proj || !proj->is_obj()) {
        std::cout << "{\"ok\":false,\"error\":\"missing project\"}\n" << std::flush;
        continue;
      }
      const JsonValue* mediaPaths = req.get("mediaPaths");
      const double timeSec = req.num("time", 0.0);
      const int outW = std::clamp(static_cast<int>(req.num("width", 640.0)), 64, 1920);
      const int outH = std::clamp(static_cast<int>(req.num("height", 360.0)), 64, 1920);

      const auto t0 = std::chrono::steady_clock::now();
      sync_project_into_engine(*proj, mediaPaths);
      ms::ImageBuffer frame;
      if (!render_project_frame(*proj, mediaPaths, timeSec, outW, outH, frame)) {
        std::cout << "{\"ok\":false,\"error\":\"render failed\"}\n" << std::flush;
        continue;
      }
      const auto t1 = std::chrono::steady_clock::now();
      const double elapsedMs = std::chrono::duration<double, std::milli>(t1 - t0).count();

      const size_t bytes = static_cast<size_t>(frame.width()) * frame.height() * 4;
      const std::string rgbaB64 = base64_encode(frame.data(), bytes);
      const std::string msproj = ms::Engine::instance().project_to_json();

      std::ostringstream ss;
      ss << "{\"ok\":true"
         << ",\"width\":" << frame.width()
         << ",\"height\":" << frame.height()
         << ",\"frameMs\":" << elapsedMs
         << ",\"decoderBackend\":\"" << json_escape(ms_decoder_backend()) << "\""
         << ",\"histogram\":";
      write_histogram_json(ss, frame);
      ss << ",\"msprojJson\":\"" << json_escape(msproj) << "\""
         << ",\"rgbaBase64\":\"" << rgbaB64 << "\"}";
      std::cout << ss.str() << "\n" << std::flush;
      continue;
    }

    if (op == "export_raw") {
      const JsonValue* proj = req.get("project");
      const JsonValue* mediaPaths = req.get("mediaPaths");
      const std::string outRawPath = req.str("outRawPath");
      if (!proj || !proj->is_obj() || outRawPath.empty()) {
        std::cout << "{\"ok\":false,\"error\":\"invalid export arguments\"}\n" << std::flush;
        continue;
      }
      const int outW = std::clamp(static_cast<int>(req.num("width", 1280.0)), 64, 3840);
      const int outH = std::clamp(static_cast<int>(req.num("height", 720.0)), 64, 2160);
      const double fps = std::clamp(req.num("fps", 30.0), 1.0, 120.0);
      const double duration = std::clamp(req.num("duration", 4.0), 0.1, 120.0);
      const int totalFrames = std::max(1, static_cast<int>(std::ceil(duration * fps)));

      std::ofstream ofs(outRawPath, std::ios::binary);
      if (!ofs) {
        std::cout << "{\"ok\":false,\"error\":\"cannot open output raw file\"}\n" << std::flush;
        continue;
      }

      const auto t0 = std::chrono::steady_clock::now();
      ms::ImageBuffer frame;
      for (int f = 0; f < totalFrames; ++f) {
        const double t = static_cast<double>(f) / fps;
        if (!render_project_frame(*proj, mediaPaths, t, outW, outH, frame)) {
          std::cout << "{\"ok\":false,\"error\":\"frame render failed during export\"}\n" << std::flush;
          goto next_cmd;
        }
        ofs.write(reinterpret_cast<const char*>(frame.data()),
                  static_cast<std::streamsize>(frame.width()) * frame.height() * 4);
      }
      ofs.flush();
      const auto t1 = std::chrono::steady_clock::now();
      const double elapsedMs = std::chrono::duration<double, std::milli>(t1 - t0).count();

      std::ostringstream ss;
      ss << "{\"ok\":true,\"frames\":" << totalFrames
         << ",\"width\":" << outW
         << ",\"height\":" << outH
         << ",\"elapsedMs\":" << elapsedMs << "}";
      std::cout << ss.str() << "\n" << std::flush;
      continue;
    }

    if (op == "msproj") {
      const std::string msproj = ms::Engine::instance().project_to_json();
      std::cout << "{\"ok\":true,\"msprojJson\":\"" << json_escape(msproj) << "\"}\n" << std::flush;
      continue;
    }

    std::cout << "{\"ok\":false,\"error\":\"unknown op\"}\n" << std::flush;
    next_cmd:;
  }

  return 0;
}
