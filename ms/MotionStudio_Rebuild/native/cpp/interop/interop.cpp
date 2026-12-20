#include "ms_interop.hpp"
#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iterator>
#include <map>
#include <sstream>

namespace ms {
namespace {

std::string lower_ext(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  const size_t dot = path.find_last_of('.');
  if (dot == std::string::npos || (slash != std::string::npos && dot < slash)) return {};
  std::string e = path.substr(dot);
  for (char& c : e) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return e;
}

std::string base_name(const std::string& path) {
  const size_t slash = path.find_last_of("/\\");
  return slash == std::string::npos ? path : path.substr(slash + 1);
}

std::string stem(const std::string& path) {
  std::string b = base_name(path);
  const size_t dot = b.find_last_of('.');
  return dot == std::string::npos || dot == 0 ? b : b.substr(0, dot);
}

bool read_file(const std::string& path, std::string& out) {
  std::ifstream f(path, std::ios::binary);
  if (!f) return false;
  out.assign((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
  return true;
}

// ------------------------------------------------------------- XML bits ----

std::string xml_unescape(const std::string& in) {
  if (in.find('&') == std::string::npos) return in;
  std::string o;
  o.reserve(in.size());
  for (size_t i = 0; i < in.size(); ++i) {
    if (in[i] != '&') {
      o.push_back(in[i]);
      continue;
    }
    const size_t semi = in.find(';', i);
    if (semi == std::string::npos || semi - i > 8) {
      o.push_back(in[i]);
      continue;
    }
    const std::string ent = in.substr(i + 1, semi - i - 1);
    if (ent == "lt") o.push_back('<');
    else if (ent == "gt") o.push_back('>');
    else if (ent == "quot") o.push_back('"');
    else if (ent == "apos") o.push_back('\'');
    else if (ent == "amp") o.push_back('&');
    else {
      o += in.substr(i, semi - i + 1);
    }
    i = semi;
  }
  return o;
}

/** Value of attribute `name` inside an XML tag's attribute text. */
std::string xml_attr(const std::string& attrs, const std::string& name) {
  size_t pos = 0;
  while (true) {
    const size_t p = attrs.find(name, pos);
    if (p == std::string::npos) return {};
    const bool left_ok =
        p == 0 || std::isspace(static_cast<unsigned char>(attrs[p - 1])) || attrs[p - 1] == '/';
    size_t q = p + name.size();
    while (q < attrs.size() && std::isspace(static_cast<unsigned char>(attrs[q]))) ++q;
    if (!left_ok || q >= attrs.size() || attrs[q] != '=') {
      pos = p + name.size();
      continue;
    }
    ++q;
    while (q < attrs.size() && std::isspace(static_cast<unsigned char>(attrs[q]))) ++q;
    if (q >= attrs.size()) return {};
    const char quote = attrs[q];
    if (quote != '"' && quote != '\'') return {};
    const size_t e = attrs.find(quote, q + 1);
    if (e == std::string::npos) return {};
    return xml_unescape(attrs.substr(q + 1, e - q - 1));
  }
}

struct XmlBlock {
  std::string id;
  std::string attrs;
  std::string body;
};

/** All non-nested `<tag ...>body</tag>` blocks of the document. */
std::vector<XmlBlock> xml_blocks(const std::string& xml, const std::string& tag) {
  std::vector<XmlBlock> out;
  const std::string open = "<" + tag;
  const std::string close = "</" + tag + ">";
  size_t pos = 0;
  while (true) {
    const size_t p = xml.find(open, pos);
    if (p == std::string::npos) break;
    const size_t after = p + open.size();
    if (after >= xml.size()) break;
    const char c = xml[after];
    if (!(c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '>' || c == '/')) {
      pos = after;
      continue;
    }
    const size_t gt = xml.find('>', after);
    if (gt == std::string::npos) break;
    XmlBlock b;
    b.attrs = xml.substr(after, gt - after);
    b.id = xml_attr(b.attrs, "id");
    const bool self_closing = gt > after && xml[gt - 1] == '/';
    if (self_closing) {
      out.push_back(std::move(b));
      pos = gt + 1;
      continue;
    }
    const size_t end = xml.find(close, gt + 1);
    if (end == std::string::npos) break;
    b.body = xml.substr(gt + 1, end - gt - 1);
    out.push_back(std::move(b));
    pos = end + close.size();
  }
  return out;
}

/** Text of `<property name="...">value</property>` inside a block body. */
std::string xml_property(const std::string& body, const std::string& name) {
  const std::string open = "<property name=\"" + name + "\">";
  const size_t p = body.find(open);
  if (p == std::string::npos) return {};
  const size_t s = p + open.size();
  const size_t e = body.find("</property>", s);
  if (e == std::string::npos) return {};
  return xml_unescape(body.substr(s, e - s));
}

/** MLT clock ("HH:MM:SS.mmm" or "MM:SS.mmm") to seconds. */
double clock_seconds(const std::string& v) {
  double parts[3] = {0.0, 0.0, 0.0};
  int n = 0;
  size_t i = 0;
  while (n < 3 && i <= v.size()) {
    const size_t c = v.find(':', i);
    const std::string tok = c == std::string::npos ? v.substr(i) : v.substr(i, c - i);
    parts[n++] = std::atof(tok.c_str());
    if (c == std::string::npos) break;
    i = c + 1;
  }
  if (n == 3) return parts[0] * 3600.0 + parts[1] * 60.0 + parts[2];
  if (n == 2) return parts[0] * 60.0 + parts[1];
  return parts[0];
}

/** MLT time value (clock or frame count) to frames. Returns -1 when empty. */
long mlt_frames(const std::string& v, double fps) {
  if (v.empty()) return -1;
  if (v.find(':') != std::string::npos)
    return static_cast<long>(std::lround(clock_seconds(v) * fps));
  return std::atol(v.c_str());
}

/** Clip name of one MLT producer. */
std::string mlt_clip_name(const std::string& clipname, const std::string& service,
                          const std::string& resource) {
  if (!clipname.empty()) return clipname;
  if (service.find("title") != std::string::npos || service == "qtext" || service == "pango")
    return "Title";
  if (service == "color" || (!resource.empty() && resource[0] == '#') ||
      resource.rfind("color:", 0) == 0)
    return "Color Clip";
  if (resource.empty()) return "Clip";
  return base_name(resource);
}

// ------------------------------------------------------- mesh: OBJ/STL ----

void grow_bounds(bool& have, float mn[3], float mx[3], float x, float y, float z) {
  if (!have) {
    mn[0] = mx[0] = x;
    mn[1] = mx[1] = y;
    mn[2] = mx[2] = z;
    have = true;
    return;
  }
  mn[0] = std::min(mn[0], x);
  mn[1] = std::min(mn[1], y);
  mn[2] = std::min(mn[2], z);
  mx[0] = std::max(mx[0], x);
  mx[1] = std::max(mx[1], y);
  mx[2] = std::max(mx[2], z);
}

MeshData read_obj(const std::string& text) {
  MeshData m;
  m.ok = true;
  m.format = "obj";
  std::istringstream in(text);
  std::string line;
  float mn[3] = {0.f, 0.f, 0.f}, mx[3] = {0.f, 0.f, 0.f};
  int verts = 0, faces = 0;
  while (std::getline(in, line)) {
    if (line.size() < 2) continue;
    if (line[0] == 'v' && (line[1] == ' ' || line[1] == '\t')) {
      std::istringstream ls(line.substr(2));
      float x = 0.f, y = 0.f, z = 0.f;
      if (ls >> x >> y >> z) {
        ++verts;
        grow_bounds(m.has_bounds, mn, mx, x, y, z);
      }
    } else if (line[0] == 'f' && (line[1] == ' ' || line[1] == '\t')) {
      std::istringstream ls(line.substr(2));
      std::string tok;
      int n = 0;
      while (ls >> tok) ++n;
      if (n >= 3) ++faces;
    }
  }
  m.vertices = verts;
  m.faces = faces;
  if (m.has_bounds) {
    for (int k = 0; k < 3; ++k) {
      m.min[k] = mn[k];
      m.max[k] = mx[k];
    }
  }
  m.parsed = verts > 0;
  if (!m.parsed) m.detail = "no vertices in the OBJ file";
  return m;
}

float read_f32(const char* p) {
  float v = 0.f;
  std::memcpy(&v, p, 4);
  return std::isfinite(v) ? v : 0.f;
}

uint32_t read_u32(const char* p) {
  uint32_t v = 0;
  std::memcpy(&v, p, 4);
  return v;
}

MeshData read_stl(const std::string& data) {
  MeshData m;
  m.ok = true;
  m.format = "stl";
  // Binary STL: 80-byte header, uint32 triangle count, 50 bytes per triangle.
  uint32_t tris = 0;
  bool binary = false;
  if (data.size() >= 84) {
    tris = read_u32(data.data() + 80);
    if (tris > 0 && data.size() == 84ull + 50ull * static_cast<size_t>(tris)) binary = true;
  }
  if (binary) {
    float mn[3] = {0.f, 0.f, 0.f}, mx[3] = {0.f, 0.f, 0.f};
    for (uint32_t i = 0; i < tris; ++i) {
      const char* p = data.data() + 84 + static_cast<size_t>(i) * 50;
      for (int v = 0; v < 3; ++v) {
        const char* q = p + 12 + v * 12;
        grow_bounds(m.has_bounds, mn, mx, read_f32(q), read_f32(q + 4), read_f32(q + 8));
      }
    }
    m.vertices = static_cast<int>(tris) * 3;
    m.faces = static_cast<int>(tris);
    if (m.has_bounds)
      for (int k = 0; k < 3; ++k) {
        m.min[k] = mn[k];
        m.max[k] = mx[k];
      }
    m.parsed = true;
    return m;
  }
  // ASCII STL.
  std::istringstream in(data);
  std::string line;
  int facets = 0, verts = 0;
  float mn[3] = {0.f, 0.f, 0.f}, mx[3] = {0.f, 0.f, 0.f};
  while (std::getline(in, line)) {
    const size_t start = line.find_first_not_of(" \t");
    if (start == std::string::npos) continue;
    if (line.compare(start, 12, "facet normal") == 0) {
      ++facets;
    } else if (line.compare(start, 6, "vertex") == 0) {
      std::istringstream ls(line.substr(start + 6));
      float x = 0.f, y = 0.f, z = 0.f;
      if (ls >> x >> y >> z) {
        ++verts;
        grow_bounds(m.has_bounds, mn, mx, x, y, z);
      }
    }
  }
  m.vertices = verts;
  m.faces = facets;
  if (m.has_bounds)
    for (int k = 0; k < 3; ++k) {
      m.min[k] = mn[k];
      m.max[k] = mx[k];
    }
  m.parsed = facets > 0 && verts > 0;
  if (!m.parsed) m.detail = "not an STL file";
  return m;
}

// -------------------------------------------------------- mesh: glTF ------

size_t jskip_ws(const std::string& s, size_t i) {
  while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) ++i;
  return i;
}

/** Index just after the JSON value that starts at `i`. */
size_t jvalue_end(const std::string& s, size_t i) {
  if (i >= s.size()) return i;
  const char c = s[i];
  if (c == '"') {
    ++i;
    while (i < s.size()) {
      if (s[i] == '\\') {
        i += 2;
        continue;
      }
      if (s[i] == '"') return i + 1;
      ++i;
    }
    return i;
  }
  if (c == '{' || c == '[') {
    int depth = 0;
    while (i < s.size()) {
      const char d = s[i];
      if (d == '"') {
        i = jvalue_end(s, i);
        continue;
      }
      if (d == '{' || d == '[') ++depth;
      else if (d == '}' || d == ']') {
        --depth;
        if (depth == 0) return i + 1;
      }
      ++i;
    }
    return i;
  }
  while (i < s.size() && s[i] != ',' && s[i] != '}' && s[i] != ']' &&
         !std::isspace(static_cast<unsigned char>(s[i])))
    ++i;
  return i;
}

/** Finds member `key` in the JSON object `s[begin, end)`; returns its value span. */
bool jfind(const std::string& s, size_t begin, size_t end, const char* key, size_t& vb,
           size_t& ve) {
  if (begin >= end || s[begin] != '{') return false;
  size_t i = begin + 1;
  while (i < end) {
    i = jskip_ws(s, i);
    if (i >= end || s[i] == '}') return false;
    if (s[i] == ',') {
      ++i;
      continue;
    }
    if (s[i] != '"') return false;
    const size_t kb = i, ke = jvalue_end(s, i);
    const std::string k = s.substr(kb + 1, ke - kb - 2);
    i = jskip_ws(s, ke);
    if (i >= end || s[i] != ':') return false;
    const size_t b = jskip_ws(s, i + 1);
    const size_t e = jvalue_end(s, b);
    if (k == key) {
      vb = b;
      ve = e;
      return true;
    }
    i = e;
  }
  return false;
}

/** Calls `fn(begin, end)` for each element of the JSON array `s[begin, end)`. */
template <typename Fn>
void jarray(const std::string& s, size_t begin, size_t end, Fn fn) {
  if (begin >= end || s[begin] != '[') return;
  size_t i = begin + 1;
  while (i < end) {
    i = jskip_ws(s, i);
    if (i >= end || s[i] == ']') return;
    if (s[i] == ',') {
      ++i;
      continue;
    }
    const size_t e = jvalue_end(s, i);
    fn(i, e);
    i = e;
  }
}

bool jvec3(const std::string& s, size_t b, size_t e, float out[3]) {
  if (b >= e || s[b] != '[') return false;
  int n = 0;
  jarray(s, b, e, [&](size_t vb, size_t ve) {
    if (n < 3) out[n++] = static_cast<float>(std::atof(s.substr(vb, ve - vb).c_str()));
  });
  return n == 3;
}

MeshData read_gltf_text(const std::string& json, const std::string& fmt) {
  MeshData m;
  m.ok = true;
  m.format = fmt;
  size_t ab = 0, ae = 0;
  if (!jfind(json, 0, json.size(), "accessors", ab, ae) || ab >= json.size() || json[ab] != '[') {
    m.detail = "no accessors in the glTF file";
    return m;
  }
  std::vector<long> counts;
  std::vector<std::array<float, 3>> mins, maxs;
  std::vector<char> has_bounds;
  jarray(json, ab, ae, [&](size_t b, size_t e) {
    long count = 0;
    std::array<float, 3> mn = {0.f, 0.f, 0.f}, mx = {0.f, 0.f, 0.f};
    size_t vb = 0, ve = 0;
    if (jfind(json, b, e, "count", vb, ve)) count = std::atol(json.substr(vb, ve - vb).c_str());
    bool bounds = false;
    if (jfind(json, b, e, "min", vb, ve) && jvec3(json, vb, ve, mn.data()) &&
        jfind(json, b, e, "max", vb, ve) && jvec3(json, vb, ve, mx.data()))
      bounds = true;
    counts.push_back(count);
    mins.push_back(mn);
    maxs.push_back(mx);
    has_bounds.push_back(bounds ? 1 : 0);
  });

  size_t mb = 0, me = 0;
  if (!jfind(json, 0, json.size(), "meshes", mb, me) || mb >= json.size() || json[mb] != '[') {
    m.detail = "no meshes in the glTF file";
    return m;
  }
  int verts = 0;
  bool any = false;
  float mn[3] = {0.f, 0.f, 0.f}, mx[3] = {0.f, 0.f, 0.f};
  jarray(json, mb, me, [&](size_t b, size_t e) {
    size_t pb = 0, pe = 0;
    if (!jfind(json, b, e, "primitives", pb, pe)) return;
    jarray(json, pb, pe, [&](size_t qb, size_t qe) {
      size_t attb = 0, atte = 0, vb = 0, ve = 0;
      if (!jfind(json, qb, qe, "attributes", attb, atte)) return;
      if (!jfind(json, attb, atte, "POSITION", vb, ve)) return;
      const long idx = std::atol(json.substr(vb, ve - vb).c_str());
      if (idx < 0 || idx >= static_cast<long>(counts.size())) return;
      verts += static_cast<int>(counts[static_cast<size_t>(idx)]);
      any = true;
      if (has_bounds[static_cast<size_t>(idx)]) {
        for (int k = 0; k < 3; ++k) {
          if (!m.has_bounds) {
            mn[k] = mins[static_cast<size_t>(idx)][static_cast<size_t>(k)];
            mx[k] = maxs[static_cast<size_t>(idx)][static_cast<size_t>(k)];
          } else {
            mn[k] = std::min(mn[k], mins[static_cast<size_t>(idx)][static_cast<size_t>(k)]);
            mx[k] = std::max(mx[k], maxs[static_cast<size_t>(idx)][static_cast<size_t>(k)]);
          }
        }
        m.has_bounds = true;
      }
    });
  });
  m.vertices = verts;
  m.parsed = any && verts > 0;
  if (m.has_bounds)
    for (int k = 0; k < 3; ++k) {
      m.min[k] = mn[k];
      m.max[k] = mx[k];
    }
  if (!m.parsed) m.detail = "no POSITION data in the glTF meshes";
  return m;
}

MeshData read_glb(const std::string& data) {
  MeshData m;
  m.ok = true;
  m.format = "glb";
  if (data.size() < 20 || data.compare(0, 4, "glTF") != 0) {
    m.ok = false;
    m.detail = "not a GLB file";
    return m;
  }
  // Chunk 0 at byte 12: length (u32), type (u32), then the JSON text.
  const uint32_t clen = read_u32(data.data() + 12);
  const uint32_t ctype = read_u32(data.data() + 16);
  if (ctype != 0x4E4F534Au) {  // "JSON"
    m.ok = false;
    m.detail = "GLB has no JSON chunk";
    return m;
  }
  const size_t avail = data.size() - 20;
  const std::string json = data.substr(20, std::min(static_cast<size_t>(clen), avail));
  MeshData j = read_gltf_text(json, "glb");
  j.ok = true;
  return j;
}

}  // namespace

// ============================================================ Kdenlive ====

bool is_kdenlive_file(const std::string& path) {
  const std::string e = lower_ext(path);
  return e == ".kdenlive" || e == ".mlt";
}

KdenProject kdenlive_read(const std::string& path) {
  KdenProject out;
  std::string xml;
  if (!read_file(path, xml)) {
    out.detail = "cannot read file";
    return out;
  }
  if (xml.find("<mlt") == std::string::npos) {
    out.detail = "not an MLT / Kdenlive project";
    return out;
  }
  out.title = stem(path);

  // Profile: size and frame rate.
  double fps = 30.0;
  {
    const size_t p = xml.find("<profile");
    if (p != std::string::npos) {
      const size_t gt = xml.find('>', p);
      const std::string attrs =
          xml.substr(p + 8, gt == std::string::npos ? std::string::npos : gt - p - 8);
      const int w = std::atoi(xml_attr(attrs, "width").c_str());
      const int h = std::atoi(xml_attr(attrs, "height").c_str());
      if (w > 0 && h > 0) {
        out.width = w;
        out.height = h;
      }
      const double num = std::atof(xml_attr(attrs, "frame_rate_num").c_str());
      const double den = std::atof(xml_attr(attrs, "frame_rate_den").c_str());
      if (num > 0.0 && den > 0.0) fps = num / den;
    }
  }
  if (fps < 1.0 || fps > 240.0) fps = 30.0;
  out.fps = fps;

  // Producers and chains: resource, service and clip name.
  struct Prod {
    std::string resource, service, clipname;
    long length = -1;
  };
  std::map<std::string, Prod> prods;
  for (const char* tag : {"producer", "chain"}) {
    for (const XmlBlock& b : xml_blocks(xml, tag)) {
      if (b.id.empty()) continue;
      Prod p;
      p.resource = xml_property(b.body, "resource");
      p.service = xml_property(b.body, "mlt_service");
      p.clipname = xml_property(b.body, "kdenlive:clipname");
      if (p.clipname.empty()) p.clipname = xml_property(b.body, "shotcut:caption");
      const std::string len = xml_property(b.body, "length");
      if (!len.empty()) p.length = mlt_frames(len, fps);
      prods[b.id] = std::move(p);
    }
  }

  // Playlists: entries and blanks in order.
  struct Item {
    int kind = 0;  // 0 entry, 1 blank
    std::string producer;
    long in = -1, out = -1, length = -1;
  };
  std::map<std::string, std::vector<Item>> playlists;
  for (const XmlBlock& b : xml_blocks(xml, "playlist")) {
    if (b.id.empty()) continue;
    std::vector<Item> items;
    size_t pos = 0;
    while (true) {
      const size_t e = b.body.find("<entry", pos);
      const size_t bl = b.body.find("<blank", pos);
      if (e == std::string::npos && bl == std::string::npos) break;
      const bool is_entry = bl == std::string::npos || (e != std::string::npos && e < bl);
      const size_t p = is_entry ? e : bl;
      const size_t gt = b.body.find('>', p);
      if (gt == std::string::npos) break;
      const std::string attrs = b.body.substr(p + 6, gt - p - 6);
      pos = gt + 1;
      Item it;
      if (is_entry) {
        it.kind = 0;
        it.producer = xml_attr(attrs, "producer");
        it.in = mlt_frames(xml_attr(attrs, "in"), fps);
        it.out = mlt_frames(xml_attr(attrs, "out"), fps);
      } else {
        it.kind = 1;
        it.length = mlt_frames(xml_attr(attrs, "length"), fps);
      }
      items.push_back(std::move(it));
    }
    playlists[b.id] = std::move(items);
  }

  // Tractors: the project tractor lists the tracks (playlists).
  struct Trk {
    std::string producer, hide;
  };
  struct Tract {
    std::string id;
    bool project = false;
    std::vector<Trk> tracks;
  };
  std::vector<Tract> tractors;
  for (const XmlBlock& b : xml_blocks(xml, "tractor")) {
    Tract t;
    t.id = b.id;
    t.project = !xml_property(b.body, "kdenlive:projectTractor").empty() ||
                !xml_property(b.body, "shotcut").empty();
    size_t pos = 0;
    while (true) {
      const size_t p = b.body.find("<track", pos);
      if (p == std::string::npos) break;
      const size_t after = p + 6;
      if (after >= b.body.size() ||
          !std::isspace(static_cast<unsigned char>(b.body[after]))) {
        pos = after;
        continue;
      }
      const size_t gt = b.body.find('>', after);
      if (gt == std::string::npos) break;
      const std::string attrs = b.body.substr(after, gt - after);
      Trk tr;
      tr.producer = xml_attr(attrs, "producer");
      tr.hide = xml_attr(attrs, "hide");
      if (!tr.producer.empty()) t.tracks.push_back(std::move(tr));
      pos = gt + 1;
    }
    tractors.push_back(std::move(t));
  }

  const Tract* main = nullptr;
  for (const Tract& t : tractors)
    if (t.project) {
      main = &t;
      break;
    }
  if (!main) {
    // Fallback: the last tractor whose tracks are playlists.
    for (const Tract& t : tractors) {
      bool has_playlist = false;
      for (const Trk& tr : t.tracks)
        if (playlists.count(tr.producer)) has_playlist = true;
      if (has_playlist) main = &t;
    }
  }
  if (!main) {
    out.detail = "no timeline tractor in this file";
    return out;
  }

  double max_end = 0.0;
  int video_index = 0;
  for (const Trk& tr : main->tracks) {
    const auto pl = playlists.find(tr.producer);
    if (pl == playlists.end()) continue;
    const bool audio_only = tr.hide.find("video") != std::string::npos;
    KdenTrack kt;
    kt.audio = audio_only;
    kt.name = audio_only ? "A" : "V";
    if (!audio_only) kt.name += std::to_string(++video_index);
    long cursor = 0;
    for (const Item& it : pl->second) {
      if (it.kind == 1) {
        cursor += std::max(0L, it.length);
        continue;
      }
      auto pi = prods.find(it.producer);
      long in_frames = it.in >= 0 ? it.in : 0;
      long out_frames = it.out;
      std::string name, resource;
      if (pi != prods.end()) {
        if (out_frames < 0 && pi->second.length > 0) out_frames = pi->second.length - 1;
        resource = pi->second.resource;
        name = mlt_clip_name(pi->second.clipname, pi->second.service, resource);
      } else {
        name = "Clip";
      }
      if (out_frames < in_frames) out_frames = in_frames;
      const long dur_frames = out_frames - in_frames + 1;
      KdenClip c;
      c.name = name;
      c.resource = resource;
      c.start = static_cast<double>(cursor) / fps;
      c.duration = static_cast<double>(dur_frames) / fps;
      c.source_in = static_cast<double>(in_frames) / fps;
      kt.clips.push_back(std::move(c));
      cursor += dur_frames;
      max_end = std::max(max_end, static_cast<double>(cursor) / fps);
      if (audio_only) ++out.audio_clips;
      else ++out.clip_count;
    }
    if (audio_only) {
      ++out.audio_tracks;
    } else if (!kt.clips.empty()) {
      out.tracks.push_back(std::move(kt));
    }
  }
  out.duration = max_end;
  out.ok = out.clip_count > 0;
  if (!out.ok) out.detail = "no clips on the timeline";
  return out;
}

// ================================================================ mesh ====

bool is_mesh_file(const std::string& path) {
  const std::string e = lower_ext(path);
  return e == ".obj" || e == ".stl" || e == ".glb" || e == ".gltf" || e == ".fbx" ||
         e == ".usd" || e == ".usda" || e == ".usdc";
}

MeshData mesh_read(const std::string& path) {
  MeshData m;
  const std::string ext = lower_ext(path);
  m.format = ext.empty() ? std::string("?") : ext.substr(1);
  if (ext == ".fbx") {
    m.detail = "FBX is not parsed yet. Export .glb or .obj from Blender.";
    return m;
  }
  if (ext == ".usd" || ext == ".usda" || ext == ".usdc") {
    m.detail = "USD is not parsed yet. Export .glb or .obj from Blender.";
    return m;
  }
  if (ext != ".obj" && ext != ".stl" && ext != ".glb" && ext != ".gltf") {
    m.detail = "not a Blender mesh file";
    return m;
  }
  std::string data;
  if (!read_file(path, data)) {
    m.detail = "cannot read file";
    return m;
  }
  if (ext == ".obj") return read_obj(data);
  if (ext == ".stl") return read_stl(data);
  if (ext == ".glb") return read_glb(data);
  return read_gltf_text(data, "gltf");
}

}  // namespace ms
