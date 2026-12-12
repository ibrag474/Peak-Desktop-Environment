/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export function startWorkspaceClock(clock) {
  const win = clock.documentGlobal;
  const minute = 60_000;
  const refreshTopics = [
    "default-timezone-changed",
    "intl:app-locales-changed",
    "wake_notification",
  ];
  let timeout;

  function refresh() {
    win.clearTimeout(timeout);
    const now = new Date();
    const time = new Services.intl.DateTimeFormat(undefined, {
      timeStyle: "short",
    }).format(now);
    const date = new Services.intl.DateTimeFormat(undefined, {
      dateStyle: "full",
    }).format(now);
    if (clock.getAttribute("value") !== time) {
      clock.setAttribute("value", time);
    }
    if (clock.getAttribute("tooltiptext") !== date) {
      clock.setAttribute("tooltiptext", date);
    }
    timeout = win.setTimeout(refresh, minute - (now.getTime() % minute));
  }

  refresh();
  for (const topic of refreshTopics) {
    Services.obs.addObserver(refresh, topic);
  }
  win.addEventListener("activate", refresh);
  win.addEventListener(
    "unload",
    () => {
      for (const topic of refreshTopics) {
        Services.obs.removeObserver(refresh, topic);
      }
      win.clearTimeout(timeout);
    },
    { once: true }
  );
}
