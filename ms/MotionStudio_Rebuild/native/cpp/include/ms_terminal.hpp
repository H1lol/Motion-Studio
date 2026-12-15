#pragma once

#include <string>

namespace ms {

/**
 * Executes one allow-listed Motion Studio editor command.
 *
 * This is intentionally not an operating-system shell. It cannot launch
 * processes, access arbitrary paths, or evaluate arbitrary code. Commands are
 * routed through Engine so edits use the same validation and undo history as
 * the visual editor.
 */
std::string execute_terminal_command(const std::string& command);

} // namespace ms
