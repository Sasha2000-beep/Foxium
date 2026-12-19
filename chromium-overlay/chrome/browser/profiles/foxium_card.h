// Foxium local display card. Never a browser identity or an authorization source.
#ifndef CHROME_BROWSER_PROFILES_FOXIUM_CARD_H_
#define CHROME_BROWSER_PROFILES_FOXIUM_CARD_H_

#include "base/base64.h"
#include <optional>
#include "base/memory/weak_ptr.h"
#include "base/time/time.h"
#include "third_party/skia/include/core/SkPixmap.h"
#include "base/supports_user_data.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/profiles/profile_attributes_storage.h"
#include "chrome/browser/profiles/profile_manager.h"
#include "components/prefs/pref_service.h"
#include "third_party/skia/include/core/SkBitmap.h"
#include "ui/gfx/image/image.h"

namespace foxium {
inline constexpr char kCard[] = "foxium.account_card";
inline constexpr int kSide = 80;
inline constexpr int kBytes = kSide * kSide * 4;
inline constexpr char kPending[] = "foxium.pending";
inline constexpr char kWatch[] = "foxium.tab";

struct Pending : base::SupportsUserData::Data {
  explicit Pending(bool use_google);
  ~Pending() override;
  const bool google;
  std::string service;
  const base::TimeTicks expires = base::TimeTicks::Now() + base::Minutes(15);
  base::WeakPtrFactory<Pending> weak{this};
};

struct Link : base::SupportsUserData::Data {
  explicit Link(Pending* pending);
  ~Link() override;
  base::WeakPtr<Pending> request;
};

inline constexpr char kOthers[] = "foxium.other_accounts";

// Store display information in a Windows-user-bound encrypted preference.
std::optional<base::DictValue> SealCard(const base::DictValue& value);
base::DictValue ReadCard(Profile* profile, const char* pref = kCard);

inline std::string Provider(const base::DictValue& card) {
  const auto* id = card.FindString("provider");
  return id ? *id : std::string();
}

inline base::DictValue Accounts(Profile* profile) {
  auto cards = ReadCard(profile, kOthers);
  const auto current = ReadCard(profile);
  const auto id = Provider(current);
  if (!id.empty())
    cards.Set(id, current.Clone());
  return cards;
}

inline void Save(Profile* profile, base::DictValue card) {
  if (!profile->IsRegularProfile())
    return;
  auto* prefs = profile->GetPrefs();
  const auto active = ReadCard(profile);
  auto sealed = SealCard(card);
  if (!sealed)
    return;
  if (!card.empty() && Provider(active) != Provider(card)) {
    auto others = Accounts(profile);
    others.Remove(Provider(card));
    auto sealed_others = SealCard(others);
    if (!sealed_others)
      return;
    prefs->SetDict(kOthers, std::move(*sealed_others));
  }
  if (card.empty())
    prefs->ClearPref(kCard);
  else
    prefs->SetDict(kCard, std::move(*sealed));
  if (g_browser_process && g_browser_process->profile_manager()) {
    g_browser_process->profile_manager()->GetProfileAttributesStorage()
        .NotifyOnProfileAvatarChanged(profile->GetPath());
  }
}

inline void Forget(Profile* profile, std::string_view provider = {}) {
  if (!profile->IsRegularProfile())
    return;
  const auto current = Provider(ReadCard(profile));
  const std::string id = provider.empty() ? current : std::string(provider);
  auto* pending = static_cast<Pending*>(profile->GetUserData(kPending));
  if (pending && (provider.empty() || (pending->service.empty() ?
          (pending->google ? "google" : "yandex") : pending->service) == id))
    profile->RemoveUserData(kPending);
  auto others = ReadCard(profile, kOthers);
  if (others.Remove(id)) {
    auto sealed_others = SealCard(others);
    if (sealed_others)
      profile->GetPrefs()->SetDict(kOthers, std::move(*sealed_others));
  }
  if (current == id)
    Save(profile, {});
}

inline gfx::Image CardPhoto(const base::DictValue& card) {
  const auto* data = card.FindString("pixels");
  if (!data || data->size() != 4 * ((kBytes + 2) / 3))
    return {};
  auto bytes = base::Base64Decode(*data);
  if (!bytes || bytes->size() != kBytes)
    return {};
  SkBitmap bitmap;
  bitmap.allocN32Pixels(kSide, kSide);
  if (!bitmap.writePixels(SkPixmap(bitmap.info(), bytes->data(), kSide * 4)))
    return {};
  bitmap.setImmutable();
  return gfx::Image::CreateFrom1xBitmap(bitmap);
}
inline gfx::Image Photo(Profile& profile) {
  if (!profile.IsRegularProfile() || profile.IsEnterpriseIsolatedModeProfile())
    return {};
  return CardPhoto(ReadCard(&profile));
}
}  // namespace foxium
#endif
