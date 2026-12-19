"use strict";

{
  const panel = document.getElementById("account-menu");
  const badge = document.getElementById("account-menu-avatar");
  const avatar = document.getElementById("account-avatar");
  const signOut = document.getElementById("open-sign-out");
  const confirmation = document.getElementById("account-sign-out");
  const cancel = document.getElementById("cancel-sign-out");
  const avatarDialog = document.getElementById("avatar-dialog");

  panel.addEventListener("toggle", ({ newState }) => {
    confirmation.hidden = true;
    if (newState !== "open") return;
    const picture = avatar.hidden ? avatar.previousElementSibling : avatar;
    const preview = picture.cloneNode(true);
    preview.removeAttribute("id");
    badge.replaceChildren(preview);
  });
  document.getElementById("edit-account-avatar").addEventListener("click", () => {
    panel.hidePopover();
    avatarDialog.showModal();
  });
  document.getElementById("close-avatar").addEventListener("click", () => avatarDialog.close());
  signOut.addEventListener("click", () => {
    confirmation.hidden = false;
    cancel.focus();
  });
  cancel.addEventListener("click", () => {
    confirmation.hidden = true;
    signOut.focus();
  });
}
