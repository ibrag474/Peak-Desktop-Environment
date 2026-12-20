/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/* global BrowserHandler, CustomTitlebar, gBrowser, gNavToolbox */

import { startWorkspaceClock } from "./workspace-clock.mjs";
import { startWorkspaceQuickAccess } from "./workspace-quick-access.mjs";

export const TabBarVisibility = {
  _initialUpdateDone: false,
  _bottomBarStarted: false,

  update(force = false) {
    let isPopup = !window.toolbar.visible;
    let isTaskbarTab = document.documentElement.hasAttribute("taskbartab");
    let isMiniWindow = document.documentElement.hasAttribute("mini-window");
    let isSingleTabWindow = isPopup || isTaskbarTab || isMiniWindow;
    let hasWorkspace = !isSingleTabWindow;
    document.documentElement.toggleAttribute("workspace-window", hasWorkspace);

    // When `gBrowser` has not been initialized, we're opening a new window and
    // assume only a single tab is loading.
    let hasSingleTab = !gBrowser || gBrowser.visibleTabs.length == 1;

    // Hide the strip for kiosk mode and single-tab popups, taskbar tabs, and mini windows.
    let hideTabsToolbar = hasWorkspace
      ? BrowserHandler.kiosk &&
        !Services.env.exists("PEAK_DESKTOP_SESSION_FILE")
      : hasSingleTab;

    // We only want a non-customized titlebar for popups. It should not be the
    // case, but if a popup window contains more than one tab we re-enable
    // titlebar customization and display tabs.
    CustomTitlebar.allowedBy("non-popup", !(isPopup && hasSingleTab));

    // Update the browser chrome.

    let tabsToolbar = /** @type {XULElement} */ (
      document.getElementById("TabsToolbar")
    );
    let bottomBar = document.getElementById("workspace-bottom-bar");
    let clock = document.getElementById("workspace-clock");
    if (hasWorkspace && tabsToolbar.parentElement !== bottomBar) {
      bottomBar.moveBefore(tabsToolbar, clock);
    } else if (!hasWorkspace && tabsToolbar.parentElement === bottomBar) {
      gNavToolbox.moveBefore(tabsToolbar, bottomBar);
    }
    bottomBar.hidden = !hasWorkspace || hideTabsToolbar;
    if (!bottomBar.hidden && !this._bottomBarStarted) {
      startWorkspaceClock(clock);
      startWorkspaceQuickAccess(
        document.getElementById("workspace-quick-access")
      );
      this._bottomBarStarted = true;
    }

    let tabsAtTop = !hasWorkspace && !hideTabsToolbar;
    gNavToolbox.toggleAttribute("tabs-hidden", !tabsAtTop);
    tabsToolbar.classList.toggle("browser-titlebar", !hasWorkspace);
    // Should the nav-bar and the toolbars underneath it look and function like
    // a titlebar? When the tabs toolbar isn't at the top they form the top edge of the
    // window, so they share the titlebar's background and inactive styling.
    let isTitlebar = CustomTitlebar.enabled && !tabsAtTop;
    for (let id of ["nav-bar", "PersonalToolbar"]) {
      document
        .getElementById(id)
        .classList.toggle("browser-titlebar", isTitlebar);
    }

    if (
      hideTabsToolbar == tabsToolbar.collapsed &&
      !force &&
      this._initialUpdateDone
    ) {
      // No further updates needed, `TabsToolbar` already matches the expected
      // visibilty.
      return;
    }
    this._initialUpdateDone = true;

    tabsToolbar.collapsed = hideTabsToolbar;

    // When a window will only ever have a single tab, only show the option to
    // close the tab. FileMenu simplifies its text since we don't need to
    // disambiguate from closing the window.
    /** @type {XULElement} */ (
      document.getElementById("menu_closeWindow")
    ).hidden = isSingleTabWindow && hasSingleTab;
  },
};
