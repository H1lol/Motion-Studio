#include "ms_terminal.hpp"

#include "ms_engine.hpp"

#include <cerrno>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <iomanip>
#include <limits>
#include <sstream>
#include <string>
#include <vector>

namespace ms {
namespace {

constexpr std::size_t kMaxCommandBytes = 4096;
constexpr std::size_t kMaxTokens = 24;

bool tokenize(const std::string& input, std::vector<std::string>& out,
              std::string& error) {
  std::string token;
  char quote = 0;
  bool escaped = false;
  bool token_started = false;

  for (unsigned char ch : input) {
    if (ch == 0 || (ch < 0x20 && ch != ' ' && ch != '\\t')) {
      error = "Control characters are not allowed.";
      return false;
    }

    if (escaped) {
      token.push_back(static_cast<char>(ch));
      escaped = false;
      token_started = true;
      continue;
    }
    if (quote != '\'' && ch == '\\\\') {
      escaped = true;
      token_started = true;
      continue;
    }
    if (quote != 0) {
      if (ch == static_cast<unsigned char>(quote)) {
        quote = 0;
      } else {
        token.push_back(static_cast<char>(ch));
      }
      token_started = true;
      continue;
    }
    if (ch == '"' || ch == '\'') {
      quote = static_cast<char>(ch);
      token_started = true;
      continue;
    }
    if (ch == ' ' || ch == '\\t') {
      if (token_started) {
        out.push_back(token);
        token.clear();
        token_started = false;
        if (out.size() > kMaxTokens) {
          error = "Too many command arguments.";
          return false;
        }
      }
      continue;
    }
    token.push_back(static_cast<char>(ch));
    token_started = true;
  }

  if (escaped) {
    error = "Command ends with an incomplete escape.";
    return false;
  }
  if (quote != 0) {
    error = "Unclosed quoted argument.";
    return false;
  }
  if (token_started) out.push_back(token);
  if (out.size() > kMaxTokens) {
    error = "Too many command arguments.";
    return false;
  }
  return true;
}

bool parse_id(const std::string& text, uint64_t& value) {
  if (text.empty() || text[0] == '-') return false;
  char* end = nullptr;
  errno = 0;
  const unsigned long long parsed = std::strtoull(text.c_str(), &end, 10);
  if (errno == ERANGE || end == text.c_str() || *end != '\0') return false;
  value = static_cast<uint64_t>(parsed);
  return true;
}

bool parse_int(const std::string& text, int& value) {
  uint64_t parsed = 0;
  if (!parse_id(text, parsed) || parsed > static_cast<uint64_t>(std::numeric_limits<int>::max()))
    return false;
  value = static_cast<int>(parsed);
  return true;
}

bool parse_number(const std::string& text, double& value) {
  if (text.empty()) return false;
  char* end = nullptr;
  errno = 0;
  const double parsed = std::strtod(text.c_str(), &end);
  if (errno == ERANGE || end == text.c_str() || *end != '\0' || !std::isfinite(parsed))
    return false;
  value = parsed;
  return true;
}

std::string failure(const std::string& message) {
  return "error: " + message;
}

std::string success(const std::string& message) {
  return "ok: " + message;
}

const char* clip_name(const ClipInfo& clip) {
  return clip.name.empty() ? "(unnamed)" : clip.name.c_str();
}

std::string help_text() {
  return
      "Motion Studio command console (editor commands only)\n"
      "  help\n"
      "  project info\n"
      "  timeline list\n"
      "  track add \"name\" [type:0-5]\n"
      "  track remove <track-id>\n"
      "  clip move <track-id> <clip-id> <start-seconds>\n"
      "  clip trim <track-id> <clip-id> <start-seconds> <duration-seconds>\n"
      "  clip remove <track-id> <clip-id>\n"
      "  clip ripple-delete <track-id> <clip-id>\n"
      "  effect add <track-id> <clip-id> <effect-id>\n"
      "  effect remove <track-id> <clip-id> <stack-index>\n"
      "  effect set <track-id> <clip-id> <stack-index> <parameter> <value>\n"
      "  transport play | transport pause | transport seek <seconds>\n"
      "  undo | redo\n"
      "\n"
      "Edits are applied through the native editor engine and are undoable. "
      "No OS shell, process, or arbitrary file commands are available.";
}

} // namespace

std::string execute_terminal_command(const std::string& command) {
  if (command.size() > kMaxCommandBytes)
    return failure("Command is too long (maximum 4096 bytes).");

  std::vector<std::string> args;
  std::string parse_error;
  if (!tokenize(command, args, parse_error)) return failure(parse_error);
  if (args.empty()) return "";

  Engine& engine = Engine::instance();
  const ProjectSession& project = engine.project();

  if (args[0] == "help" && args.size() == 1) return help_text();

  if (args[0] == "project" && args.size() == 2 && args[1] == "info") {
    const ProjectMeta& meta = project.meta();
    std::ostringstream out;
    out << meta.name << "\n"
        << meta.width << " x " << meta.height << " @ "
        << std::fixed << std::setprecision(3) << meta.fps << " fps\n"
        << "duration: " << meta.duration << " s"
        << " | tracks: " << project.tracks().size()
        << " | clips: " << project.clip_count()
        << " | dirty: " << (project.is_dirty() ? "yes" : "no");
    return out.str();
  }

  if (args[0] == "timeline" && args.size() == 2 && args[1] == "list") {
    std::ostringstream out;
    const auto& tracks = project.tracks();
    if (tracks.empty()) return "Timeline is empty.";
    for (const auto& track : tracks) {
      out << "Track " << track.id << "  " << track.name
          << "  [" << track.clips.size() << " clips]\n";
      for (const auto& clip : track.clips) {
        out << "  Clip " << clip.id << "  " << clip_name(clip)
            << "  start " << std::fixed << std::setprecision(3) << clip.start
            << " s  duration " << clip.duration << " s\n";
      }
    }
    std::string result = out.str();
    if (!result.empty() && result.back() == '\n') result.pop_back();
    return result;
  }

  if (args[0] == "track" && args.size() >= 3 && args[1] == "add" && args.size() <= 4) {
    int type = 0;
    if (args.size() == 4 && !parse_int(args[3], type))
      return failure("Track type must be an integer from 0 to 5.");
    if (type < 0 || type > 5) return failure("Track type must be from 0 to 5.");
    const TrackId id = engine.add_track(args[2], type);
    return id ? success("created track " + std::to_string(id))
              : failure("could not create track.");
  }

  if (args[0] == "track" && args.size() == 3 && args[1] == "remove") {
    uint64_t id = 0;
    if (!parse_id(args[2], id) || id == 0) return failure("Invalid track id.");
    return engine.remove_track(id) ? success("removed track " + std::to_string(id))
                                   : failure("track was not found or could not be removed.");
  }

  if (args[0] == "clip" && args.size() >= 2) {
    if (args[1] == "move" && args.size() == 5) {
      uint64_t track = 0, clip = 0;
      double start = 0;
      if (!parse_id(args[2], track) || !parse_id(args[3], clip) ||
          !parse_number(args[4], start) || start < 0)
        return failure("Usage: clip move <track-id> <clip-id> <start-seconds> (start must be >= 0).");
      return engine.move_clip(track, clip, start)
                 ? success("moved clip " + std::to_string(clip))
                 : failure("clip was not found or could not be moved.");
    }

    if (args[1] == "trim" && args.size() == 6) {
      uint64_t track = 0, clip = 0;
      double start = 0, duration = 0;
      if (!parse_id(args[2], track) || !parse_id(args[3], clip) ||
          !parse_number(args[4], start) || !parse_number(args[5], duration) ||
          start < 0 || duration <= 0)
        return failure("Usage: clip trim <track-id> <clip-id> <start-seconds> <duration-seconds>.");
      return engine.trim_clip(track, clip, start, duration)
                 ? success("trimmed clip " + std::to_string(clip))
                 : failure("clip was not found or could not be trimmed.");
    }

    if ((args[1] == "remove" || args[1] == "ripple-delete") && args.size() == 4) {
      uint64_t track = 0, clip = 0;
      if (!parse_id(args[2], track) || !parse_id(args[3], clip) || clip == 0)
        return failure("Invalid track or clip id.");
      const bool ok = args[1] == "remove" ? engine.remove_clip(track, clip)
                                           : engine.ripple_delete(track, clip);
      return ok ? success("deleted clip " + std::to_string(clip))
                : failure("clip was not found or could not be deleted.");
    }
  }

  if (args[0] == "effect" && args.size() >= 2) {
    uint64_t track = 0, clip = 0;
    if (args.size() >= 4 &&
        (!parse_id(args[2], track) || !parse_id(args[3], clip) || track == 0 || clip == 0))
      return failure("Invalid track or clip id.");

    if (args[1] == "add" && args.size() == 5) {
      const int index = engine.add_effect(track, clip, args[4]);
      return index >= 0 ? success("added effect at stack index " + std::to_string(index))
                        : failure("effect could not be added to that clip.");
    }
    if (args[1] == "remove" && args.size() == 5) {
      int index = 0;
      if (!parse_int(args[4], index)) return failure("Invalid effect stack index.");
      return engine.remove_effect(track, clip, index)
                 ? success("removed effect at stack index " + std::to_string(index))
                 : failure("effect index was not found.");
    }
    if (args[1] == "set" && args.size() == 7) {
      int index = 0;
      double value = 0;
      if (!parse_int(args[4], index) || !parse_number(args[6], value))
        return failure("Usage: effect set <track-id> <clip-id> <stack-index> <parameter> <value>.");
      return engine.set_effect_param(track, clip, index, args[5], static_cast<float>(value))
                 ? success("updated effect parameter " + args[5])
                 : failure("effect or parameter was not found.");
    }
  }

  if (args[0] == "transport" && args.size() == 2) {
    if (args[1] == "play") {
      engine.play();
      return success("playback started.");
    }
    if (args[1] == "pause") {
      engine.pause();
      return success("playback paused.");
    }
  }
  if (args[0] == "transport" && args.size() == 3 && args[1] == "seek") {
    double time = 0;
    if (!parse_number(args[2], time) || time < 0)
      return failure("Seek time must be a finite number >= 0.");
    engine.seek(time);
    return success("playhead moved to " + args[2] + " seconds.");
  }

  if (args.size() == 1 && args[0] == "undo")
    return engine.undo() ? success("undid last edit.") : failure("nothing to undo.");
  if (args.size() == 1 && args[0] == "redo")
    return engine.redo() ? success("redid last edit.") : failure("nothing to redo.");

  return failure("Unknown command or invalid arguments. Type 'help' for supported commands.");
}

} // namespace ms
