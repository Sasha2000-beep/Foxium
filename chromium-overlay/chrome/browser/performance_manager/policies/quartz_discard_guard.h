// Copyright 2026 Quartz contributors. BSD-3-Clause.
#ifndef CHROME_BROWSER_PERFORMANCE_MANAGER_POLICIES_QUARTZ_DISCARD_GUARD_H_
#define CHROME_BROWSER_PERFORMANCE_MANAGER_POLICIES_QUARTZ_DISCARD_GUARD_H_

namespace content {
class BrowserContext;
}

namespace performance_manager::policies::quartz {
enum class DownloadState { kLoading, kBusy, kIdle };
DownloadState CheckDownloads(content::BrowserContext* context);

// Collected on the UI thread after candidate selection. Never grants permission
// to discard a page: every upstream eligibility check remains in effect.
struct Activity {
  bool visible = false;
  bool active_or_pinned = false;
  bool audible = false;
  bool playing_video = false;
  bool picture_in_picture = false;
  bool using_webrtc = false;
  bool capturing = false;
  bool form_interaction = false;
  bool user_edits = false;
  bool opted_out = false;
  bool download_pending = false;
};

constexpr bool MustKeep(const Activity& state) {
  return state.visible || state.active_or_pinned || state.audible ||
         state.playing_video || state.picture_in_picture || state.using_webrtc ||
         state.capturing || state.form_interaction || state.user_edits ||
         state.opted_out || state.download_pending;
}

}  // namespace performance_manager::policies::quartz

#endif  // CHROME_BROWSER_PERFORMANCE_MANAGER_POLICIES_QUARTZ_DISCARD_GUARD_H_
