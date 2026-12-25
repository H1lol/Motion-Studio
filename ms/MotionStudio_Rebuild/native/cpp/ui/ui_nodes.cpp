#include "ui_internal.hpp"
#include <algorithm>
#include <vector>

namespace ms {
namespace ui {

// Nodes workspace: compositing graph on a phone canvas.
//
// Top bar: title, node / edge counts, Layout and Add chips. The graph canvas
// shows the node cards (title, category colour dot, input and output ports)
// and the edges as curves. A card can be dragged; tapping an output port and
// then an input port connects the nodes (cycles are blocked). The Add chip
// opens a menu with the eight addable categories. The inspector panel under
// the canvas shows the selected node's parameters and its edges, plus the
// graph summary (connected to output, contrast multiply, blur radius).

float* node_param_ptr(GraphNode& node, int field) {
  switch (field) {
    case NpfContrast:
      return &node.contrast;
    case NpfSaturation:
      return &node.saturation;
    case NpfExposure:
      return &node.exposure;
    case NpfRadius:
      return &node.radius;
    case NpfTolerance:
      return &node.tolerance;
    case NpfSoftness:
      return &node.softness;
    case NpfSpill:
      return &node.spill;
    case NpfAmount:
      return &node.amount;
    case NpfThreshold:
      return &node.threshold;
    case NpfLevels:
      return &node.levels;
    case NpfRotation:
      return &node.rotation;
    case NpfScale:
      return &node.scale;
    case NpfMix:
      return &node.mix;
    default:
      return nullptr;
  }
}

const float* node_param_ptr(const GraphNode& node, int field) {
  return node_param_ptr(const_cast<GraphNode&>(node), field);
}

namespace {

struct NodeParamDef {
  int field;
  const char* label;
  float lo, hi, step;
  const char* unit;
  int decimals;
};

std::vector<NodeParamDef> node_param_defs(NodeCategory cat) {
  switch (cat) {
    case NodeCategory::Color:
      return {{NpfContrast, "Contrast", 50.f, 150.f, 1.f, "%", 0},
              {NpfSaturation, "Saturation", 0.f, 200.f, 1.f, "%", 0},
              {NpfExposure, "Exposure", -2.f, 2.f, 0.05f, " EV", 2}};
    case NodeCategory::Blur:
      return {{NpfRadius, "Radius", 0.f, 40.f, 1.f, " px", 0}};
    case NodeCategory::Keying:
      return {{NpfTolerance, "Tolerance", 0.01f, 0.6f, 0.01f, "", 2},
              {NpfSoftness, "Softness", 0.f, 0.4f, 0.01f, "", 2},
              {NpfSpill, "Spill Kill", 0.f, 1.f, 0.05f, "", 2}};
    case NodeCategory::Glow:
      return {{NpfAmount, "Amount", 0.f, 1.f, 0.05f, "", 2},
              {NpfRadius, "Radius", 1.f, 40.f, 1.f, " px", 0},
              {NpfThreshold, "Threshold", 0.f, 1.f, 0.05f, "", 2}};
    case NodeCategory::Stylize:
      return {{NpfAmount, "Amount", 0.f, 1.f, 0.05f, "", 2},
              {NpfLevels, "Levels", 2.f, 32.f, 1.f, "", 0}};
    case NodeCategory::Transform:
      return {{NpfRotation, "Rotation", -180.f, 180.f, 1.f, "\xC2\xB0", 0},
              {NpfScale, "Scale", 10.f, 300.f, 1.f, "%", 0}};
    case NodeCategory::Merge:
      return {{NpfMix, "Mix", 0.f, 1.f, 0.05f, "", 2}};
    default:
      return {};
  }
}

const char* kBlendNames[] = {"Over", "Screen", "Multiply", "Add"};

Colour node_colour(NodeCategory cat) {
  switch (cat) {
    case NodeCategory::Input:
      return hex(0x38bdf8);
    case NodeCategory::Color:
      return hex(0xf59e0b);
    case NodeCategory::Blur:
      return hex(0xa78bfa);
    case NodeCategory::Keying:
      return hex(0x22d3ee);
    case NodeCategory::Stylize:
      return hex(0xf472b6);
    case NodeCategory::Glow:
      return hex(0xfb923c);
    case NodeCategory::Merge:
      return hex(0x10b981);
    case NodeCategory::Transform:
      return hex(0x818cf8);
    case NodeCategory::Utility:
      return hex(0x94a3b8);
    case NodeCategory::Output:
      return hex(0xf43f5e);
    default:
      return hex(0x818cf8);
  }
}

const char* node_category_label(NodeCategory cat) {
  switch (cat) {
    case NodeCategory::Input:
      return "Input";
    case NodeCategory::Color:
      return "Color";
    case NodeCategory::Blur:
      return "Blur";
    case NodeCategory::Keying:
      return "Keying";
    case NodeCategory::Stylize:
      return "Stylize";
    case NodeCategory::Glow:
      return "Glow";
    case NodeCategory::Transform:
      return "Transform";
    case NodeCategory::Merge:
      return "Merge";
    case NodeCategory::Utility:
      return "Utility";
    case NodeCategory::Output:
      return "Output";
    default:
      return "Node";
  }
}

int node_index_of(const App& app, const std::string& id) {
  for (int i = 0; i < static_cast<int>(app.nodes.size()); ++i)
    if (app.nodes[static_cast<size_t>(i)].id == id) return i;
  return -1;
}

bool input_connected(const App& app, const std::string& node_id, int port) {
  for (const GraphEdge& e : app.edges)
    if (e.to_id == node_id && e.to_port == port) return true;
  return false;
}

struct GraphSummary {
  bool connected = false;
  float contrast = 1.f;
  float blur = 0.f;
};

GraphSummary graph_summary(const App& app) {
  GraphSummary s;
  const int n = static_cast<int>(app.nodes.size());
  int out = -1;
  for (int i = 0; i < n; ++i)
    if (app.nodes[static_cast<size_t>(i)].category == NodeCategory::Output) out = i;
  if (out < 0) return s;
  std::vector<char> seen(static_cast<size_t>(n), 0);
  std::vector<int> stack{out};
  seen[static_cast<size_t>(out)] = 1;
  while (!stack.empty()) {
    const int cur = stack.back();
    stack.pop_back();
    const GraphNode& node = app.nodes[static_cast<size_t>(cur)];
    if (node.category == NodeCategory::Input) s.connected = true;
    if (!node.bypassed) {
      if (node.category == NodeCategory::Color) s.contrast *= node.contrast / 100.f;
      if (node.category == NodeCategory::Blur) s.blur += node.radius;
    }
    for (const GraphEdge& e : app.edges) {
      if (e.to_id != node.id) continue;
      const int fi = node_index_of(app, e.from_id);
      if (fi >= 0 && !seen[static_cast<size_t>(fi)]) {
        seen[static_cast<size_t>(fi)] = 1;
        stack.push_back(fi);
      }
    }
  }
  return s;
}

}  // namespace

Rect node_screen_rect(const App& app, const GraphNode& node) {
  const Rect c = app.node_canvas_rect;
  const float sx = std::max(0.01f, (c.w - 24.f - kNodeCardW) / kNodeVirtualW);
  const float sy = std::max(0.01f, (c.h - 28.f - kNodeCardH) / kNodeVirtualH);
  const float nx = std::clamp(node.x, 0.f, kNodeVirtualW);
  const float ny = std::clamp(node.y, 0.f, kNodeVirtualH);
  return {c.x + 12.f + nx * sx, c.y + 14.f + ny * sy, kNodeCardW, kNodeCardH};
}

// ------------------------------------------------------------ node ops ------

int App::node_add(NodeCategory category) {
  GraphNode n;
  n.category = category;
  n.id = "node_" + std::to_string(++node_seq_);
  n.inputs = {"rgba"};
  n.outputs = {"rgba"};
  switch (category) {
    case NodeCategory::Color:
      n.title = "Grade";
      break;
    case NodeCategory::Blur:
      n.title = "Blur";
      break;
    case NodeCategory::Keying:
      n.title = "ChromaKey";
      break;
    case NodeCategory::Stylize:
      n.title = "Stylize";
      break;
    case NodeCategory::Glow:
      n.title = "Glow";
      break;
    case NodeCategory::Transform:
      n.title = "Transform";
      break;
    case NodeCategory::Merge:
      n.title = "Merge";
      n.inputs = {"bg", "fg"};
      break;
    case NodeCategory::Utility:
      n.title = "Premult";
      break;
    default:
      n.title = "Node";
      break;
  }
  const int k = static_cast<int>(nodes.size());
  n.x = 160.f + static_cast<float>((k * 71) % 190);
  n.y = 40.f + static_cast<float>((k * 53) % 170);
  nodes.push_back(n);
  selected_node = static_cast<int>(nodes.size()) - 1;
  node_notice.clear();
  node_link_from = -1;
  needs_frame = true;
  return selected_node;
}

void App::node_delete(int index) {
  if (index < 0 || index >= static_cast<int>(nodes.size())) return;
  const NodeCategory cat = nodes[static_cast<size_t>(index)].category;
  if (cat == NodeCategory::Input || cat == NodeCategory::Output) return;
  const std::string id = nodes[static_cast<size_t>(index)].id;
  edges.erase(std::remove_if(edges.begin(), edges.end(),
                             [&](const GraphEdge& e) { return e.from_id == id || e.to_id == id; }),
              edges.end());
  nodes.erase(nodes.begin() + index);
  selected_node =
      nodes.empty() ? -1 : std::min(index, static_cast<int>(nodes.size()) - 1);
  if (node_link_from == index)
    node_link_from = -1;
  else if (node_link_from > index)
    --node_link_from;
  needs_frame = true;
}

void App::node_toggle_bypass(int index) {
  if (index < 0 || index >= static_cast<int>(nodes.size())) return;
  nodes[static_cast<size_t>(index)].bypassed = !nodes[static_cast<size_t>(index)].bypassed;
  needs_frame = true;
}

void App::node_remove_edge(int edge_index) {
  if (edge_index < 0 || edge_index >= static_cast<int>(edges.size())) return;
  edges.erase(edges.begin() + edge_index);
  needs_frame = true;
}

void App::node_disconnect_input(int to, int to_port) {
  if (to < 0 || to >= static_cast<int>(nodes.size())) return;
  const std::string id = nodes[static_cast<size_t>(to)].id;
  for (size_t i = 0; i < edges.size(); ++i) {
    if (edges[i].to_id == id && edges[i].to_port == to_port) {
      edges.erase(edges.begin() + static_cast<long>(i));
      needs_frame = true;
      return;
    }
  }
}

bool App::node_connect(int from, int to, int to_port) {
  node_link_from = -1;
  if (from < 0 || to < 0 || from >= static_cast<int>(nodes.size()) ||
      to >= static_cast<int>(nodes.size()) || from == to)
    return false;
  const GraphNode& dst = nodes[static_cast<size_t>(to)];
  if (dst.category == NodeCategory::Input) return false;
  if (to_port < 0 || to_port >= static_cast<int>(dst.inputs.size())) to_port = 0;
  // A new edge from -> to closes a loop when `from` is reachable from `to`.
  std::vector<char> seen(nodes.size(), 0);
  std::vector<int> stack{to};
  seen[static_cast<size_t>(to)] = 1;
  while (!stack.empty()) {
    const int cur = stack.back();
    stack.pop_back();
    if (cur == from) {
      node_notice = "Cycle blocked \xE2\x80\x94 the graph must stay acyclic.";
      needs_frame = true;
      return false;
    }
    for (const GraphEdge& e : edges) {
      if (e.from_id != nodes[static_cast<size_t>(cur)].id) continue;
      const int nx = node_index_of(*this, e.to_id);
      if (nx >= 0 && !seen[static_cast<size_t>(nx)]) {
        seen[static_cast<size_t>(nx)] = 1;
        stack.push_back(nx);
      }
    }
  }
  const std::string from_id = nodes[static_cast<size_t>(from)].id;
  const std::string to_id = dst.id;
  node_disconnect_input(to, to_port);
  edges.push_back({from_id, to_id, to_port});
  node_notice.clear();
  needs_frame = true;
  return true;
}

void App::node_auto_layout() {
  const int n = static_cast<int>(nodes.size());
  if (n == 0) return;
  std::vector<int> depth(static_cast<size_t>(n), 0);
  for (int pass = 0; pass < n; ++pass) {
    bool changed = false;
    for (const GraphEdge& e : edges) {
      const int fi = node_index_of(*this, e.from_id);
      const int ti = node_index_of(*this, e.to_id);
      if (fi < 0 || ti < 0 || fi == ti) continue;
      if (depth[static_cast<size_t>(ti)] < depth[static_cast<size_t>(fi)] + 1) {
        depth[static_cast<size_t>(ti)] = depth[static_cast<size_t>(fi)] + 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  int maxd = 0;
  for (int d : depth) maxd = std::max(maxd, d);
  const float col_w = maxd > 0 ? std::max(0.f, kNodeVirtualW - 90.f) / static_cast<float>(maxd) : 0.f;
  std::vector<int> row(static_cast<size_t>(n), 0);
  std::vector<int> rows(static_cast<size_t>(maxd + 1), 0);
  for (int i = 0; i < n; ++i) row[static_cast<size_t>(i)] = rows[static_cast<size_t>(depth[static_cast<size_t>(i)])]++;
  for (int i = 0; i < n; ++i) {
    const int d = depth[static_cast<size_t>(i)];
    const int cnt = rows[static_cast<size_t>(d)];
    const int r = row[static_cast<size_t>(i)];
    nodes[static_cast<size_t>(i)].x = std::clamp(static_cast<float>(d) * col_w, 0.f, kNodeVirtualW);
    nodes[static_cast<size_t>(i)].y =
        cnt > 1 ? (kNodeVirtualH - 40.f) * static_cast<float>(r) / static_cast<float>(cnt - 1)
                : kNodeVirtualH * 0.4f;
  }
  node_notice.clear();
  needs_frame = true;
}

// ---------------------------------------------------------------- layout ----

void layout_nodes(App& app, DrawList& dl, const Theme& t, float w, float h, float top) {
  dl.rect({0, top, w, h - top}, t.viewer_bg);
  const int n = static_cast<int>(app.nodes.size());
  const int ne = static_cast<int>(app.edges.size());

  // ------------------------------------------------------------------ bar ---
  const float bar_h = 44.f;
  dl.rect({0, top, w, bar_h}, t.panel);
  dl.line(0, top + bar_h, w, top + bar_h, t.line, 1.f);
  dl.text({12.f, top, 96.f, bar_h}, "Node Graph", fs(12.5f), t.text, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  const float title_w = dl.text_width("Node Graph", fs(12.5f), FontRole::Semibold);

  const float chip_s = fs(10.5f), chip_h = 30.f;
  const float add_tw = dl.text_width("Add", chip_s, FontRole::Semibold);
  const float add_w = 11.f + 13.f + 5.f + add_tw + 8.f;
  const Rect add_r{w - 10.f - add_w, top + (bar_h - chip_h) * 0.5f, add_w, chip_h};
  const float lay_w = 9.f + 13.f + 4.f + dl.text_width("Layout", chip_s, FontRole::Semibold) + 10.f;
  const Rect lay_r{add_r.x - 6.f - lay_w, top + (bar_h - chip_h) * 0.5f, lay_w, chip_h};
  // Add: filled accent pill with the plus icon (open state gets a soft ring).
  dl.round_rect_grad(add_r, 10.f, t.accent, mix(t.accent, white(), t.dark ? 0.26f : 0.10f));
  if (app.node_add_menu)
    dl.round_rect_stroke({add_r.x - 2.f, add_r.y - 2.f, add_r.w + 4.f, add_r.h + 4.f}, 12.f,
                         with_alpha(t.accent, 0.45f), 1.f);
  draw_icon(dl, Icon::Plus, {add_r.x + 11.f, add_r.cy() - 6.5f, 13.f, 13.f}, t.accent_fg, 2.2f);
  dl.text({add_r.x + 11.f + 13.f + 5.f, add_r.y, add_tw + 6.f, add_r.h}, "Add", chip_s,
          t.accent_fg, FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f);
  app.hits.push_back({{add_r.x - 3.f, top, add_r.w + 6.f, bar_h}, ActNodeAddMenu, 0});
  chip_button(dl, lay_r, "Layout", chip_s, t, false, false, static_cast<int>(Icon::Layers));
  app.hits.push_back({{lay_r.x - 3.f, top, lay_r.w + 6.f, bar_h}, ActNodeAutoLayout, 0});

  const std::string counts =
      std::to_string(n) + "n \xC2\xB7 " + std::to_string(ne) + "e";
  const float cs = fs(10.f);
  const float cnt_x = 12.f + title_w + 8.f;
  const float cnt_w = std::max(10.f, lay_r.x - 8.f - cnt_x);
  dl.text({cnt_x, top, cnt_w, bar_h}, elide(dl, counts, cs, FontRole::Mono, cnt_w), cs,
          t.text_muted, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);

  // Notice strip (link hint or blocked cycle message).
  const bool linking = app.node_link_from >= 0 && app.node_link_from < n;
  const bool has_note = linking || !app.node_notice.empty();
  float y = top + bar_h;
  if (has_note) {
    const float note_h = 22.f;
    dl.rect({0, y, w, note_h}, t.panel_alt);
    dl.line(0, y + note_h, w, y + note_h, t.line_soft, 1.f);
    if (!app.node_notice.empty()) {
      dl.text({12.f, y, w - 24.f, note_h},
              elide(dl, "\xC2\xB7 " + app.node_notice, fs(9.5f), FontRole::Medium, w - 24.f),
              fs(9.5f), hex(0xfb7185), FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
    } else {
      dl.text({12.f, y, w - 24.f, note_h},
              "Tap an input port to connect \xC2\xB7 tap the output port again to cancel",
              fs(9.5f), t.accent, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
    }
    y += note_h;
  }

  // ---------------------------------------------------------------- canvas ---
  const float body_h = std::max(0.f, h - y);
  float panel_h = std::clamp(body_h * 0.42f, 190.f, 250.f);
  if (body_h - panel_h < 130.f) panel_h = std::max(0.f, body_h - 130.f);
  const float canvas_h = std::max(0.f, body_h - panel_h);
  const Rect canvas{0, y, w, canvas_h};
  app.node_canvas_rect = canvas;
  app.page_rect = {};

  dl.rect(canvas, t.viewer_bg);
  dl.push_clip(canvas);
  // Dot grid, like a node editor backdrop: one dot every 26 dp, larger every
  // fourth dot in both directions.
  {
    const Colour dot_c = t.dark ? white(0.13f) : with_alpha(t.border_strong, 0.55f);
    const Colour dot_c2 = t.dark ? white(0.24f) : with_alpha(t.border_strong, 0.9f);
    int row = 0;
    for (float gy = canvas.y + 16.f; gy < canvas.bottom(); gy += 26.f, ++row) {
      int col = 0;
      for (float gx = canvas.x + 16.f; gx < canvas.right(); gx += 26.f, ++col) {
        const bool major = (row % 4 == 0) && (col % 4 == 0);
        dl.circle(gx, gy, major ? 1.3f : 0.8f, major ? dot_c2 : dot_c);
      }
    }
  }

  // Edges under the cards: coloured by the source node category.
  for (const GraphEdge& e : app.edges) {
    const int fi = node_index_of(app, e.from_id);
    const int ti = node_index_of(app, e.to_id);
    if (fi < 0 || ti < 0) continue;
    const Rect fr = node_screen_rect(app, app.nodes[static_cast<size_t>(fi)]);
    const Rect tr = node_screen_rect(app, app.nodes[static_cast<size_t>(ti)]);
    const float x1 = fr.right(), y1 = fr.y + 32.f;
    const float x2 = tr.x, y2 = tr.y + 32.f + static_cast<float>(std::clamp(e.to_port, 0, 1)) * 14.f;
    const float c1x = (x1 + x2) * 0.5f;
    const Colour src = node_colour(app.nodes[static_cast<size_t>(fi)].category);
    const Colour ec =
        (app.node_link_from == fi) ? t.accent : with_alpha(mix(src, white(), 0.15f), 0.9f);
    float px = x1, py = y1;
    for (int s = 1; s <= 14; ++s) {
      const float u = static_cast<float>(s) / 14.f;
      const float v = 1.f - u;
      const float qx = v * v * v * x1 + 3.f * v * v * u * c1x + 3.f * v * u * u * c1x + u * u * u * x2;
      const float qy = v * v * v * y1 + 3.f * v * v * u * y1 + 3.f * v * u * u * y2 + u * u * u * y2;
      dl.line(px, py, qx, qy, ec, 2.f);
      px = qx;
      py = qy;
    }
  }

  // Cards and hits: coloured title band, round colour sockets, drop shadow.
  const float head_h = 22.f;
  const Colour sock_c = hex(0xfacc15);  // colour socket, in the style of a node editor
  for (int i = 0; i < n; ++i) {
    const GraphNode& node = app.nodes[static_cast<size_t>(i)];
    const Rect r = node_screen_rect(app, node);
    if (r.bottom() < canvas.y || r.y > canvas.bottom()) continue;
    const float na = node.bypassed ? 0.55f : 1.f;
    const bool selected = i == app.selected_node;
    const Colour accent = node_colour(node.category);
    const Colour body = t.dark ? mix(t.panel, black(), 0.12f) : t.panel;
    const Colour head_fill = mix(t.dark ? t.panel_alt : t.surface, accent, t.dark ? 0.70f : 0.62f);
    const Colour socket_bg = with_alpha(t.dark ? hex(0x0b0f18) : hex(0xffffff), na);

    dl.round_rect({r.x + 1.f, r.y + 3.f, r.w, r.h}, 10.f, black(t.dark ? 0.34f : 0.12f));
    dl.round_rect(r, 10.f, with_alpha(body, na));
    dl.round_rect({r.x, r.y, r.w, head_h}, 10.f, with_alpha(head_fill, na));
    dl.rect({r.x, r.y + head_h - 9.f, r.w, 9.f}, with_alpha(head_fill, na));
    dl.rect({r.x, r.y + head_h, r.w, 1.f}, with_alpha(black(0.35f), na));
    dl.round_rect_stroke(r, 10.f, selected ? t.accent : with_alpha(accent, na * 0.55f),
                         selected ? 2.f : 1.f);
    if (selected)
      dl.round_rect_stroke({r.x - 2.f, r.y - 2.f, r.w + 4.f, r.h + 4.f}, 12.f,
                           with_alpha(t.accent, 0.28f), 1.f);
    dl.circle(r.x + 10.f, r.y + head_h * 0.5f, 3.f, with_alpha(white(0.92f), na));
    dl.text({r.x + 17.f, r.y, r.w - 22.f, head_h},
            elide(dl, node.title, fs(9.5f), FontRole::Semibold, r.w - 22.f), fs(9.5f),
            with_alpha(white(0.98f), na), FontRole::Semibold, Align::Left, TextAnchor::Middle,
            1.f);

    const int nports = std::min(2, static_cast<int>(node.inputs.size()));
    for (int p = 0; p < nports; ++p) {
      const float py = r.y + 32.f + static_cast<float>(p) * 14.f;
      const bool conn = input_connected(app, node.id, p);
      const Colour ring_c = with_alpha(sock_c, na * (conn ? 1.f : 0.85f));
      dl.circle(r.x + 5.f, py, 3.4f, socket_bg);
      if (conn) dl.circle(r.x + 5.f, py, 2.9f, ring_c);
      else dl.ring(r.x + 5.f, py, 2.9f, 1.5f, ring_c);
      dl.text({r.x + 12.f, py - 7.f, r.w - 40.f, 14.f},
              elide(dl, node.inputs[static_cast<size_t>(p)], fs(8.f), FontRole::Mono, r.w - 40.f),
              fs(8.f), with_alpha(t.text_muted, na), FontRole::Mono, Align::Left,
              TextAnchor::Middle, 1.f);
    }
    if (!node.outputs.empty()) {
      const float py = r.y + 32.f;
      const bool from_here = app.node_link_from == i;
      dl.circle(r.right() - 5.f, py, 3.4f, socket_bg);
      dl.circle(r.right() - 5.f, py, 2.9f, from_here ? t.accent : with_alpha(sock_c, na));
      dl.text({r.x + 8.f, py - 7.f, r.w - 20.f, 14.f}, node.outputs[0], fs(8.f),
              with_alpha(t.text_muted, na), FontRole::Mono, Align::Right, TextAnchor::Middle,
              1.f);
    }
    if (node.bypassed) {
      dl.round_rect({r.right() - 30.f, r.y + 6.f, 24.f, 11.f}, 5.5f, with_alpha(t.viewer_bg, 0.85f));
      dl.text({r.right() - 30.f, r.y + 6.f, 24.f, 11.f}, "OFF", fs(6.5f), t.text_dim,
              FontRole::Mono, Align::Center, TextAnchor::Middle, 1.f);
    }

    // Card hit first, then ports, so the ports win in hit_at() (last match).
    app.hits.push_back({r, ActNodeSelect, i});
    for (int p = 0; p < nports; ++p) {
      const float py = r.y + 32.f + static_cast<float>(p) * 14.f;
      const float hx0 = std::max(0.f, r.x - 12.f);
      app.hits.push_back({{hx0, py - 9.f, r.x + 34.f - hx0, 18.f}, ActNodeIn, i * 4 + p});
    }
    if (!node.outputs.empty())
      app.hits.push_back({{r.right() - 30.f, r.y + 23.f, 34.f, 18.f}, ActNodeOut, i});
  }
  dl.pop_clip();
  dl.line(0, canvas.bottom(), w, canvas.bottom(), t.line, 1.f);

  // --------------------------------------------------------------- panel ---
  const float panel_top = canvas.bottom();
  const float panel_bottom = panel_top + panel_h;
  dl.rect({0, panel_top, w, panel_h}, t.panel);
  if (panel_h <= 0.f) return;

  const bool has_node =
      app.selected_node >= 0 && app.selected_node < static_cast<int>(app.nodes.size());
  dl.text({14.f, panel_top, 90.f, 34.f}, "Inspector", fs(12.f), t.text, FontRole::Semibold,
          Align::Left, TextAnchor::Middle, 1.f, -0.1f);
  if (!has_node) {
    dl.text({14.f, panel_top + 34.f, w - 28.f, std::max(0.f, panel_h - 40.f)},
            "Select a node to edit its parameters.", fs(10.5f), t.text_muted, FontRole::Body,
            Align::Center, TextAnchor::Middle, 1.4f, 0.f, w - 28.f);
    return;
  }

  GraphNode& node = app.nodes[static_cast<size_t>(app.selected_node)];
  dl.text({14.f, panel_top, w - 28.f, 34.f},
          elide(dl, node.title, fs(11.f), FontRole::Semibold, w - 28.f), fs(11.f), t.text,
          FontRole::Semibold, Align::Right, TextAnchor::Middle, 1.f);
  const std::string sub = std::string(node_category_label(node.category)) + " \xC2\xB7 " + node.id;
  dl.text({14.f, panel_top + 32.f, w - 28.f, 16.f},
          elide(dl, sub, fs(9.f), FontRole::Mono, w - 28.f), fs(9.f), t.text_dim, FontRole::Mono,
          Align::Left, TextAnchor::Middle, 1.f);

  float py = panel_top + 52.f;

  // Edge rows touching the selected node (max two) and the footer summary.
  std::vector<int> touching;
  for (int i = 0; i < ne; ++i)
    if (app.edges[static_cast<size_t>(i)].from_id == node.id ||
        app.edges[static_cast<size_t>(i)].to_id == node.id)
      touching.push_back(i);
  const int shown_edges = std::min(2, static_cast<int>(touching.size()));
  const float edge_block = shown_edges > 0 ? 16.f + static_cast<float>(shown_edges) * 26.f : 0.f;
  const float footer_y = panel_bottom - 22.f;

  const std::vector<NodeParamDef> defs = node_param_defs(node.category);
  const bool is_merge = node.category == NodeCategory::Merge;
  const int rows = static_cast<int>(defs.size()) + (is_merge ? 1 : 0);
  float row_h = 36.f;
  if (rows > 0) {
    const float avail = footer_y - 4.f - edge_block - py;
    row_h = std::clamp(avail / static_cast<float>(rows), 24.f, 38.f);
  }

  if (is_merge) {
    const Rect row{10.f, py, w - 20.f, row_h};
    dl.text({row.x, row.y, 64.f, row.h}, "Blend", fs(10.5f), t.text_muted, FontRole::Medium,
            Align::Left, TextAnchor::Middle, 1.f);
    const Rect cr{row.x + 64.f, row.y + 2.f, row.w - 64.f, std::max(20.f, row.h - 4.f)};
    dl.round_rect(cr, 8.f, t.chip);
    dl.round_rect_stroke(cr, 8.f, t.line, 1.f);
    dl.text(cr, kBlendNames[std::clamp(node.blend, 0, 3)], fs(10.f), t.text, FontRole::Semibold,
            Align::Center, TextAnchor::Middle, 1.f);
    app.hits.push_back({row, ActNodeBlend, 0});
    py += row_h;
  }

  for (const NodeParamDef& d : defs) {
    const float* vp = node_param_ptr(node, d.field);
    const float v = vp ? *vp : 0.f;
    const Rect row{10.f, py, w - 20.f, row_h};
    slider_row(app, dl, t, row, SlNodeBase + d.field, d.label, d.lo, d.hi, d.step, v,
               fmt_value(v, d.decimals, d.unit));
    py += row_h;
  }

  // Edges list.
  float ey = footer_y - 4.f - edge_block + 4.f;
  if (shown_edges > 0) {
    dl.text({14.f, ey, 80.f, 14.f}, "EDGES", fs(8.f), t.text_dim, FontRole::Semibold,
            Align::Left, TextAnchor::Middle, 1.f, 0.8f);
    ey += 16.f;
    for (int k = 0; k < shown_edges; ++k) {
      const int ei = touching[static_cast<size_t>(k)];
      const GraphEdge& e = app.edges[static_cast<size_t>(ei)];
      const int other = node_index_of(app, e.from_id == node.id ? e.to_id : e.from_id);
      std::string label;
      if (e.from_id == node.id)
        label = "\xE2\x86\x92 " + (other >= 0 ? app.nodes[static_cast<size_t>(other)].title : e.to_id);
      else {
        const std::string port = e.to_port >= 0 && e.to_port < static_cast<int>(node.inputs.size())
                                     ? node.inputs[static_cast<size_t>(e.to_port)]
                                     : std::string("rgba");
        label = (other >= 0 ? app.nodes[static_cast<size_t>(other)].title : e.from_id) + " \xE2\x86\x92 " + port;
      }
      const Rect er{14.f, ey, w - 28.f, 24.f};
      dl.round_rect(er, 7.f, t.panel_alt);
      dl.round_rect_stroke(er, 7.f, t.line_soft, 1.f);
      dl.text({er.x + 8.f, er.y, er.w - 42.f, er.h},
              elide(dl, label, fs(9.5f), FontRole::Mono, er.w - 42.f), fs(9.5f), t.text_muted,
              FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);
      draw_icon(dl, Icon::Unlink, {er.right() - 26.f, er.cy() - 7.f, 14.f, 14.f}, hex(0xfb7185),
                1.5f);
      app.hits.push_back({{er.right() - 32.f, er.y, 32.f, er.h}, ActNodeUnlink, ei});
      ey += 26.f;
    }
  }

  // Footer: graph summary.
  const GraphSummary sum = graph_summary(app);
  const std::string foot = std::string(sum.connected ? "\xE2\x86\x92 Out" : "unconnected") +
                           " \xC2\xB7 C " +
                           std::to_string(static_cast<int>(sum.contrast * 100.f + 0.5f)) + "% \xC2\xB7 B " +
                           std::to_string(static_cast<int>(sum.blur + 0.5f)) + "px";
  dl.text({14.f, footer_y, w - 28.f, 20.f}, elide(dl, foot, fs(9.f), FontRole::Mono, w - 28.f),
          fs(9.f), t.text_dim, FontRole::Mono, Align::Left, TextAnchor::Middle, 1.f);

  // ------------------------------------------------------------ add menu ----
  if (app.node_add_menu) {
    static const NodeCategory kAddable[8] = {
        NodeCategory::Color, NodeCategory::Blur,  NodeCategory::Keying,    NodeCategory::Stylize,
        NodeCategory::Glow,  NodeCategory::Transform, NodeCategory::Merge, NodeCategory::Utility};
    const float mw = std::min(w - 16.f, 210.f);
    const float mpad = 6.f, mrow = 40.f, mhdr = 24.f;
    const float mh = mpad * 2.f + mhdr + 8.f * mrow;
    const float mx = std::clamp(add_r.x + add_r.w - mw, 8.f, std::max(8.f, w - mw - 8.f));
    const float my = std::clamp(top + bar_h + 4.f, 8.f, std::max(8.f, h - mh - 8.f));
    const Rect box{mx, my, mw, mh};
    app.hits.push_back({{0, 0, w, h}, ActNodeAddMenuClose, 0});
    dl.round_rect({box.x + 1.5f, box.y + 5.f, box.w, box.h}, 14.f,
                  black(t.dark ? 0.42f : 0.16f));
    dl.round_rect(box, 14.f, t.panel_alt);
    dl.round_rect_stroke(box, 14.f, t.border_strong, 1.f);
    const float hy = box.y + mpad;
    dl.text({box.x + 12.f, hy, box.w - 24.f, mhdr}, "Add node", fs(9.5f), t.text_muted,
            FontRole::Semibold, Align::Left, TextAnchor::Middle, 1.f, 0.8f);
    dl.line(box.x + mpad, hy + mhdr, box.right() - mpad, hy + mhdr, t.line_soft, 1.f);
    float ry = hy + mhdr;
    for (int i = 0; i < 8; ++i) {
      const Rect r{box.x + mpad, ry + 2.f, box.w - 2.f * mpad, mrow - 4.f};
      dl.circle(r.x + 12.f, r.cy(), 4.f, node_colour(kAddable[i]));
      dl.text({r.x + 26.f, r.y, r.w - 34.f, r.h}, node_category_label(kAddable[i]), fs(11.f),
              t.text, FontRole::Medium, Align::Left, TextAnchor::Middle, 1.f);
      app.hits.push_back({r, ActNodeAdd, static_cast<int>(kAddable[i])});
      ry += mrow;
    }
  }
}

}  // namespace ui
}  // namespace ms
