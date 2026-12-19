// Foxium release updater bridge. The helper verifies the signed release.
#ifndef CHROME_BROWSER_FOXIUM_UPDATE_H_
#define CHROME_BROWSER_FOXIUM_UPDATE_H_

#include <string>

#include "base/command_line.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/no_destructor.h"
#include "base/path_service.h"
#include "base/process/launch.h"
#include "base/process/process_handle.h"
#include "base/task/thread_pool.h"
#include "base/timer/timer.h"
#include "base/values.h"
#include "chrome/browser/lifetime/application_lifetime.h"
#include "chrome/common/chrome_paths.h"

namespace foxium_update {

inline base::FilePath InstallDirectory() {
  base::FilePath path;
  base::PathService::Get(base::DIR_EXE, &path);
  return path;
}

inline base::DictValue ReadState() {
  const auto root = InstallDirectory();
  std::string contents;
  base::DictValue result;
  if (base::ReadFileToStringWithMaxSize(
          root.AppendASCII("foxium-update-state.json"), &contents, 65536)) {
    auto parsed = base::JSONReader::ReadDict(contents, base::JSON_PARSE_RFC);
    if (parsed) {
      result = std::move(*parsed);
    }
  }
  result.Set("automatic",
             !base::PathExists(root.AppendASCII("foxium-update-disabled")));
  result.Set("available",
             base::PathExists(root.AppendASCII("FoxiumUpdater.exe")));
  return result;
}

inline void SetAutomatic(bool enabled) {
  const auto marker = InstallDirectory().AppendASCII("foxium-update-disabled");
  if (enabled) {
    base::DeleteFile(marker);
  } else {
    base::WriteFile(marker, "disabled");
  }
}

inline void Launch(bool automatic) {
  const auto root = InstallDirectory();
  if (automatic &&
      base::PathExists(root.AppendASCII("foxium-update-disabled"))) {
    return;
  }
  const auto helper = root.AppendASCII("FoxiumUpdater.exe");
  if (!base::PathExists(helper)) {
    return;
  }
  base::FilePath user_data;
  if (!base::PathService::Get(chrome::DIR_USER_DATA, &user_data)) {
    return;
  }
  base::CommandLine command(helper);
  command.AppendArgPath(root);
  command.AppendArgPath(user_data);
  command.AppendArg(std::to_string(base::GetCurrentProcId()));
  command.AppendArg(automatic ? "automatic" : "manual");
  base::LaunchOptions options;
  options.start_hidden = true;
  base::LaunchProcess(command, options);
}

inline void Request(bool automatic) {
  base::ThreadPool::PostTask(FROM_HERE, {base::MayBlock()},
                            base::BindOnce(&Launch, automatic));
}

inline void ApplyReadyState(base::DictValue state) {
  static bool exit_requested = false;
  const std::string* phase = state.FindString("state");
  if (!phase || *phase != "ready") {
    exit_requested = false;
    return;
  }
  if (!exit_requested &&
      state.FindInt("pid").value_or(0) ==
          static_cast<int>(base::GetCurrentProcId())) {
    exit_requested = true;
    // Let Chromium save sessions and honor beforeunload handlers.
    chrome::AttemptExit();
  }
}

inline void Poll() {
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()}, base::BindOnce(&ReadState),
      base::BindOnce(&ApplyReadyState));
}

inline void Start() {
  if (base::CommandLine::ForCurrentProcess()->HasSwitch("headless")) {
    return;
  }
  static base::NoDestructor<base::RepeatingTimer> checks;
  static base::NoDestructor<base::RepeatingTimer> status;
  base::ThreadPool::PostDelayedTask(FROM_HERE, {base::MayBlock()},
      base::BindOnce(&Launch, true), base::Seconds(30));
  checks->Start(FROM_HERE, base::Hours(6),
                base::BindRepeating(&Request, true));
  status->Start(FROM_HERE, base::Seconds(3), base::BindRepeating(&Poll));
}

}  // namespace foxium_update
#endif  // CHROME_BROWSER_FOXIUM_UPDATE_H_
