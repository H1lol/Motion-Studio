#pragma once
/**
 * Interop with other editors: Kdenlive / MLT project timelines and Blender
 * mesh exports.
 *
 * Both readers are self-contained (no MLT, no Blender): they take the file
 * text, so they build on Android and desktop alike.
 *   - Kdenlive / MLT XML (.kdenlive, .mlt): profile size / fps, tracks and
 *     clips (name, start, duration, source in-point).
 *   - Mesh files from Blender (.obj, .stl, .glb, .gltf): vertex / face counts
 *     and model bounds. FBX and USD are recognised but not parsed yet; the
 *     returned `detail` says to export GLB or OBJ instead.
 */
#include <string>
#include <vector>

namespace ms {

// ------------------------------------------------------------ Kdenlive ----

struct KdenClip {
  std::string name;       // clip name shown in the timeline
  std::string resource;   // media path inside the Kdenlive project
  double start = 0.0;     // timeline position, seconds
  double duration = 0.0;  // length on the timeline, seconds
  double source_in = 0.0; // in-point in the source, seconds
};

struct KdenTrack {
  std::string name;
  bool audio = false;  // audio-only track (hide="video"): not a visual layer
  std::vector<KdenClip> clips;
};

struct KdenProject {
  bool ok = false;
  std::string title;          // file name without extension
  int width = 1920, height = 1080;
  double fps = 30.0;
  double duration = 0.0;      // end of the last clip, seconds
  std::vector<KdenTrack> tracks;  // video tracks, bottom track first
  int clip_count = 0;         // clips on the video tracks
  int audio_tracks = 0;       // audio-only tracks (their clips are counted in audio_clips)
  int audio_clips = 0;
  std::string detail;         // error text when ok is false
};

/** Reads a Kdenlive / MLT XML project file (.kdenlive, .mlt). */
KdenProject kdenlive_read(const std::string& path);

/** True for a .kdenlive or .mlt path. */
bool is_kdenlive_file(const std::string& path);

// --------------------------------------------------------------- mesh ----

struct MeshData {
  bool ok = false;      // the file was read
  bool parsed = false;  // vertex / face counts and bounds are valid
  std::string format;   // "obj", "stl", "glb", "gltf", "fbx", "usd", ...
  int vertices = 0;
  int faces = 0;
  bool has_bounds = false;
  float min[3] = {0.f, 0.f, 0.f};
  float max[3] = {0.f, 0.f, 0.f};
  std::string detail;   // error or note when parsed is false
};

/** Reads vertex / face counts and bounds from a Blender mesh export. */
MeshData mesh_read(const std::string& path);

/** True for a Blender mesh path (.obj, .stl, .glb, .gltf, .fbx, .usd). */
bool is_mesh_file(const std::string& path);

}  // namespace ms
