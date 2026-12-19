// Compiles without the Windows SDK using Chromium's pinned clang-cl.
#include "../source/quartz_discard_guard.h"

using performance_manager::policies::quartz::Activity;
using performance_manager::policies::quartz::MustKeep;

constexpr bool CheckAllInputs() {
  for (unsigned mask = 0; mask < (1u << 11); ++mask) {
    const Activity state{
        bool(mask & 1),   bool(mask & 2),   bool(mask & 4),    bool(mask & 8),
        bool(mask & 16),  bool(mask & 32),  bool(mask & 64),   bool(mask & 128),
        bool(mask & 256), bool(mask & 512), bool(mask & 1024)};
    if (MustKeep(state) != (mask != 0)) {
      return false;
    }
  }
  return true;
}

static_assert(CheckAllInputs());
static_assert(!MustKeep({}));
static_assert(MustKeep({.playing_video = true}));
static_assert(MustKeep({.using_webrtc = true}));
static_assert(MustKeep({.user_edits = true}));
static_assert(MustKeep({.download_pending = true}));

// Freestanding entry for the small test only. No CRT imports.
extern "C" int QuartzTest() {
  return CheckAllInputs() ? 0 : 1;
}
