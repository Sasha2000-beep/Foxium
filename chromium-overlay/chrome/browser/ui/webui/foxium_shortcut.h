#ifndef CHROME_BROWSER_UI_WEBUI_FOXIUM_SHORTCUT_H_
#define CHROME_BROWSER_UI_WEBUI_FOXIUM_SHORTCUT_H_
#include "base/supports_user_data.h"
#include "base/time/time.h"
#include "content/public/browser/web_contents.h"
#include "url/gurl.h"

namespace foxium {
inline constexpr char kNewShortcut[] = "foxium.new_shortcut";
struct Shortcut final : base::SupportsUserData::Data {
  Shortcut();
  ~Shortcut() override;
  GURL page;
  base::TimeTicks deadline;
};
inline void MarkShortcut(content::WebContents* tab, const GURL& url) {
  if (!tab || !url.SchemeIsHTTPOrHTTPS() || url.has_username() ||
      url.has_password())
    return;
  auto pending = std::make_unique<Shortcut>();
  pending->page = url;
  pending->deadline = base::TimeTicks::Now() + base::Minutes(1);
  tab->SetUserData(kNewShortcut, std::move(pending));
}
}
#endif
