#include "../include/ms_terminal.hpp"
#include "../bridge/ms_bridge.h"
#include "../include/ms_engine.hpp"

#include <cstdio>
#include <string>

static int failures = 0;

static void check(bool condition, const char* label) {
  std::printf("%s %s\n", condition ? "ok  " : "FAIL", label);
  if (!condition) ++failures;
}

int main() {
  auto& engine = ms::Engine::instance();
  check(engine.new_project("Terminal Regression", 640, 360, 30.f),
        "create project for terminal commands");

  const std::string info = ms::execute_terminal_command("project info");
  check(info.find("Terminal Regression") != std::string::npos &&
        info.find("640 x 360") != std::string::npos,
        "project info reports active project metadata");


  char* bridge_output = ms_terminal_execute("project info");
  check(bridge_output && std::string(bridge_output).find("Terminal Regression") != std::string::npos,
        "C ABI exposes terminal commands to Android hosts");
  ms_free_string(bridge_output);

  const std::string help = ms::execute_terminal_command("help");
  check(help.find("clip move") != std::string::npos &&
        help.find("No OS shell") != std::string::npos,
        "help documents editor commands and shell boundary");

  const ms::TrackId first_track = engine.project().tracks().front().id;
  const ms::ClipId clip = engine.add_null_clip(first_track, 0.0, 5.0);
  check(clip != 0, "create test clip");

  const std::string list = ms::execute_terminal_command("timeline list");
  check(list.find("Clip " + std::to_string(clip)) != std::string::npos,
        "timeline list shows native track and clip records");

  const std::string moved = ms::execute_terminal_command(
      "clip move " + std::to_string(first_track) + " " +
      std::to_string(clip) + " 2.5");
  const ms::ClipInfo* moved_clip = engine.project().find_clip(first_track, clip);
  check(moved.find("ok:") == 0 && moved_clip && moved_clip->start == 2.5,
        "clip move uses the native editing engine");

  const std::string undone = ms::execute_terminal_command("undo");
  const ms::ClipInfo* restored_clip = engine.project().find_clip(first_track, clip);
  check(undone.find("ok:") == 0 && restored_clip && restored_clip->start == 0.0,
        "terminal edits participate in native undo history");

  const std::string added_track =
      ms::execute_terminal_command("track add \"Dialogue Track\" 2");
  const std::string timeline = ms::execute_terminal_command("timeline list");
  check(added_track.find("ok:") == 0 && timeline.find("Dialogue Track") != std::string::npos,
        "quoted track names are parsed and added");

  const std::string invalid = ms::execute_terminal_command("clip move 1 1 nan");
  check(invalid.find("error:") == 0, "non-finite numeric input is rejected");

  const std::string unsafe = ms::execute_terminal_command("!rm -rf /");
  check(unsafe.find("error:") == 0, "arbitrary shell commands are not executed");

  const std::string unclosed = ms::execute_terminal_command("track add \"unfinished");
  check(unclosed.find("error:") == 0, "unclosed quoted arguments are rejected");

  engine.shutdown();
  std::printf("\n%s (%d failures)\n", failures == 0 ? "PASS" : "FAIL", failures);
  return failures == 0 ? 0 : 1;
}
