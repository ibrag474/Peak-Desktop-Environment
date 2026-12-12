/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

"use strict";

add_setup(() =>
  SpecialPowers.pushPrefEnv({
    set: [["test.wait300msAfterTabSwitch", true]],
  })
);

const { SearchTestUtils } = ChromeUtils.importESModule(
  "resource://testing-common/SearchTestUtils.sys.mjs"
);
SearchTestUtils.init(this);

async function assertContentActiveElement(browser, selector, message) {
  await SpecialPowers.spawn(browser, [selector, message], async (sel, msg) => {
    await ContentTaskUtils.waitForCondition(
      () =>
        content.document.activeElement === content.document.querySelector(sel),
      msg
    );
  });
}

add_task(async function test_WorkspaceBottomTabs() {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.startup.page", 0],
      ["sidebar.verticalTabs", true],
    ],
  });
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const { document, gBrowser: tabbrowser } = win;
  const bar = document.getElementById("workspace-bottom-bar");
  const clock = document.getElementById("workspace-clock");
  const strip = document.getElementById("TabsToolbar");
  const bottomIsVisible = () => {
    const { bottom, height, left, right } = bar.getBoundingClientRect();
    return (
      height > 0 &&
      Math.abs(bottom - win.innerHeight) < 1 &&
      left === 0 &&
      Math.abs(right - win.innerWidth) < 1
    );
  };

  try {
    const first = tabbrowser.selectedTab;
    Assert.equal(tabbrowser.visibleTabs.length, 1, "The workspace has one tab");
    Assert.ok(bottomIsVisible(), "A single tab has a full-width bottom bar");
    Assert.ok(bar.contains(strip), "The bottom bar contains the native strip");
    Assert.ok(clock.value, "The clock is populated with one tab");
    Assert.ok(strip.contains(first), "The tab is in the horizontal strip");
    Assert.ok(!tabbrowser.tabContainer.verticalMode, "Tabs stay horizontal");
    Assert.ok(
      Services.prefs.getBoolPref("sidebar.verticalTabs"),
      "The saved vertical tabs preference is preserved"
    );
    for (const id of ["tabs-newtab-button", "new-tab-button"]) {
      Assert.equal(
        document.getElementById(id).getBoundingClientRect().height,
        0,
        "The bottom strip has no new-tab button"
      );
    }
    const newTab = document.getElementById("workspace-new-tab-button");
    Assert.ok(
      newTab.closest("#nav-bar") && newTab.getBoundingClientRect().height > 0,
      "The new-tab button is visible next to the address bar"
    );

    const second = await BrowserTestUtils.openNewForegroundTab(
      tabbrowser,
      "data:text/html,<!doctype html><title>Second page</title>"
    );
    await BrowserTestUtils.switchTab(tabbrowser, first);
    const frontPanel = tabbrowser.getPanel(first.linkedBrowser);
    const rearPanel = tabbrowser.getPanel(second.linkedBrowser);
    const title = frontPanel.querySelector(".workspace-title");
    const { left, top } = title.getBoundingClientRect();
    EventUtils.synthesizeMouseAtPoint(
      left + 8,
      top + 8,
      { type: "mousedown" },
      win
    );
    for (const type of ["mousemove", "mouseup"]) {
      EventUtils.synthesizeMouseAtPoint(8, win.innerHeight - 2, { type }, win);
    }
    const panelRect = frontPanel.getBoundingClientRect();
    const tabRect = second.getBoundingClientRect();
    const x =
      (Math.max(tabRect.left, panelRect.left) +
        Math.min(tabRect.right, panelRect.right)) /
      2;
    const y = tabRect.top + tabRect.height / 2;
    Assert.ok(
      x > panelRect.left &&
        x < panelRect.right &&
        y > panelRect.top &&
        y < panelRect.bottom,
      "The front panel extends behind the second tab"
    );
    Assert.equal(document.elementFromPoint(x, y)?.closest("tab"), second);
    await BrowserTestUtils.switchTab(tabbrowser, () => {
      EventUtils.synthesizeMouseAtPoint(x, y, {}, win);
    });
    Assert.equal(
      tabbrowser.selectedTab,
      second,
      "Clicking the bottom tab selects it"
    );
    Assert.greater(
      Number(win.getComputedStyle(rearPanel).zIndex),
      Number(win.getComputedStyle(frontPanel).zIndex),
      "The selected panel rises to the front"
    );

    const browser = second.linkedBrowser;
    browser.focus();
    const root = document.documentElement;
    await SpecialPowers.spawn(browser, [], async () => {
      content.document.notifyUserGestureActivation();
      await content.document.documentElement.requestFullscreen();
    });
    await TestUtils.waitForCondition(() =>
      root.hasAttribute("inDOMFullscreen")
    );
    Assert.equal(
      win.getComputedStyle(bar).visibility,
      "collapse",
      "Page fullscreen hides the bottom bar"
    );
    Assert.equal(win.getComputedStyle(clock).visibility, "collapse");
    await SpecialPowers.spawn(browser, [], () =>
      content.document.exitFullscreen()
    );
    await TestUtils.waitForCondition(
      () => !root.hasAttribute("inDOMFullscreen")
    );
    Assert.ok(bottomIsVisible(), "Exiting page fullscreen restores the bar");
  } finally {
    await BrowserTestUtils.closeWindow(win);
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function test_EmptyWorkspace() {
  const { TabStateFlusher } = ChromeUtils.importESModule(
    "moz-src:///browser/components/sessionstore/TabStateFlusher.sys.mjs"
  );
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.tabs.closeWindowWithLastTab", true],
      ["dom.require_user_interaction_for_beforeunload", false],
    ],
  });
  await SearchTestUtils.installSearchExtension(
    {
      name: "Peak Workspace Search",
      search_url: "https://example.com/",
      search_url_get_params: "q={searchTerms}",
    },
    { setAsDefault: true }
  );
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const { document, gBrowser: tabbrowser, gURLBar: urlbar } = win;
  const page = "https://example.com/document-builder.sjs?html=workspace";
  const bookmarkPage = "https://example.com/document-builder.sjs?html=bookmark";
  const { bookmarks } = PlacesUtils;
  let folder;

  function assertEmpty() {
    Assert.ok(!win.closed, "The browser window stays open");
    Assert.equal(tabbrowser.tabs.length, 0, "There are zero tabs");
    Assert.equal(tabbrowser.selectedTab, null, "There is no selected tab");
    Assert.equal(
      tabbrowser.selectedBrowser,
      null,
      "There is no selected browser"
    );
    Assert.equal(
      tabbrowser.tabpanels.selectedPanel,
      null,
      "There is no selected panel"
    );
    Assert.ok(!document.querySelector(".workspace-titlebar"));
    Assert.ok(
      BrowserTestUtils.isVisible(
        document.getElementById("workspace-bottom-bar")
      )
    );
    Assert.ok(document.getElementById("workspace-clock").value);
    Assert.equal(urlbar.value, "", "The address bar is empty");
    Assert.equal(
      document.activeElement,
      urlbar.inputField,
      "The address bar has focus"
    );
    for (let id of [
      "Browser:Back",
      "Browser:Forward",
      "Browser:Reload",
      "cmd_find",
    ]) {
      Assert.ok(
        document.getElementById(id).hasAttribute("disabled"),
        id + " is disabled"
      );
    }
  }

  function assertFirstTab(tab) {
    Assert.equal(tabbrowser.tabs.length, 1, "Exactly one tab was opened");
    Assert.equal(tabbrowser.selectedTab, tab, "The first tab is selected");
    Assert.ok(
      BrowserTestUtils.isVisible(
        tabbrowser
          .getPanel(tab.linkedBrowser)
          .querySelector(".workspace-titlebar")
      ),
      "The first tab displays a workspace window"
    );
  }

  try {
    const loaded = BrowserTestUtils.browserLoaded(
      tabbrowser.selectedBrowser,
      false,
      page
    );
    BrowserTestUtils.startLoadingURIString(tabbrowser.selectedBrowser, page);
    await loaded;
    await TabStateFlusher.flush(tabbrowser.selectedBrowser);
    await SimpleTest.promiseFocus(win);
    const closeButton = tabbrowser
      .getPanel(tabbrowser.selectedBrowser)
      .querySelector(".workspace-close");
    const browser = tabbrowser.selectedBrowser;
    await SpecialPowers.spawn(browser, [], () => {
      content.onbeforeunload = event => event.preventDefault();
    });
    await TestUtils.waitForCondition(() => browser.hasBeforeUnload);
    let promptShown = false;
    const cancelClose = subject => {
      promptShown = true;
      subject.Dialog.ui.button1.click();
    };
    Services.obs.addObserver(cancelClose, "common-dialog-loaded");
    try {
      closeButton.click();
      Assert.ok(promptShown, "Closing the last tab still runs beforeunload");
      Assert.equal(
        tabbrowser.selectedBrowser,
        browser,
        "Cancelling keeps the tab open"
      );
    } finally {
      Services.obs.removeObserver(cancelClose, "common-dialog-loaded");
      await SpecialPowers.spawn(browser, [], () => {
        content.onbeforeunload = null;
      });
    }

    closeButton.click();
    assertEmpty();
    EventUtils.synthesizeKey("w", { accelKey: true }, win);
    Assert.ok(!win.closed, "Closing a tab in an empty workspace has no effect");

    let opened = BrowserTestUtils.waitForNewTab(tabbrowser, page);
    EventUtils.synthesizeKey("t", { accelKey: true, shiftKey: true }, win);
    assertFirstTab(await opened);
    Assert.ok(
      !document.getElementById("Browser:Reload").hasAttribute("disabled")
    );

    tabbrowser.selectedTab.querySelector(".tab-close-button").click();
    assertEmpty();
    opened = BrowserTestUtils.waitForEvent(tabbrowser.tabContainer, "TabOpen");
    document.getElementById("workspace-new-tab-button").doCommand();
    assertFirstTab((await opened).target);

    EventUtils.synthesizeKey("w", { accelKey: true }, win);
    assertEmpty();
    opened = BrowserTestUtils.waitForNewTab(tabbrowser, page);
    EventUtils.sendString(page, win);
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    assertFirstTab(await opened);

    EventUtils.synthesizeKey("w", { accelKey: true }, win);
    assertEmpty();
    opened = BrowserTestUtils.waitForNewTab(
      tabbrowser,
      "https://example.com/?q=empty+workspace"
    );
    EventUtils.sendString("empty workspace", win);
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    assertFirstTab(await opened);

    await BrowserTestUtils.openNewForegroundTab(tabbrowser, bookmarkPage);
    tabbrowser.removeTabs([...tabbrowser.tabs], { animate: false });
    assertEmpty();

    folder = await bookmarks.insert({
      parentGuid: bookmarks.toolbarGuid,
      type: bookmarks.TYPE_FOLDER,
      title: "peak-quick-access",
    });
    await bookmarks.insert({ parentGuid: folder.guid, url: bookmarkPage });
    const quickAccess = document.getElementById("workspace-quick-access");
    await TestUtils.waitForCondition(() => quickAccess.firstElementChild);
    opened = BrowserTestUtils.waitForNewTab(tabbrowser, bookmarkPage);
    quickAccess.firstElementChild.doCommand();
    assertFirstTab(await opened);

    EventUtils.synthesizeKey("w", { accelKey: true }, win);
    assertEmpty();
    opened = BrowserTestUtils.waitForEvent(tabbrowser.tabContainer, "TabOpen");
    EventUtils.synthesizeKey("t", { accelKey: true }, win);
    assertFirstTab((await opened).target);

    EventUtils.synthesizeKey("w", { accelKey: true }, win);
    const closed = BrowserTestUtils.windowClosed(win);
    document.getElementById("cmd_closeWindow").doCommand();
    await closed;
  } finally {
    if (!win.closed) {
      await BrowserTestUtils.closeWindow(win);
    }
    if (folder) {
      await bookmarks.remove(folder.guid);
    }
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function test_WorkspaceClock() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const bar = win.document.getElementById("workspace-bottom-bar");
  const clock = win.document.getElementById("workspace-clock");
  try {
    for (const pattern of ["h:mm a", "HH:mm"]) {
      await SpecialPowers.pushPrefEnv({
        set: [["intl.date_time.pattern_override.time_short", pattern]],
      });
      try {
        clock.value = "";
        const beforeWake = new Date();
        Services.obs.notifyObservers(null, "wake_notification");
        const wakeTimes = [beforeWake, new Date()];
        const timeFormat = new Services.intl.DateTimeFormat(undefined, {
          timeStyle: "short",
        });
        const dateFormat = new Services.intl.DateTimeFormat(undefined, {
          dateStyle: "full",
        });
        Assert.ok(
          wakeTimes.some(date => clock.value === timeFormat.format(date)),
          `The clock follows the configured ${pattern} format after wake`
        );
        Assert.ok(
          wakeTimes.some(
            date =>
              clock.getAttribute("tooltiptext") === dateFormat.format(date)
          ),
          "The clock tooltip shows the full date"
        );
      } finally {
        await SpecialPowers.popPrefEnv();
      }
    }

    win.resizeTo(640, 480);
    await TestUtils.waitForCondition(() => win.outerWidth <= 640);
    await BrowserTestUtils.overflowTabs(null, win);
    const strip = win.document.getElementById("TabsToolbar");
    const clockRect = clock.getBoundingClientRect();
    Assert.greater(clockRect.width, 0, "The clock stays visible with overflow");
    Assert.lessOrEqual(
      strip.getBoundingClientRect().right,
      clockRect.left,
      "The overflowing strip leaves room for the clock"
    );
    Assert.lessOrEqual(
      clockRect.right,
      win.innerWidth,
      "The clock stays inside the window"
    );

    Assert.equal(win.getComputedStyle(bar).backgroundColor, "rgb(25, 25, 25)");
    Assert.equal(
      win.getComputedStyle(strip).backgroundColor,
      win.getComputedStyle(bar).backgroundColor,
      "The tab toolbar shares the bottom bar's background"
    );
    win.browsingContext.forcedColorsOverride = "active";
    await TestUtils.waitForCondition(
      () => win.matchMedia("(forced-colors: active)").matches
    );
    Assert.notEqual(
      win.getComputedStyle(bar).backgroundColor,
      "rgb(25, 25, 25)",
      "The bar uses the forced-colors palette"
    );
    Assert.equal(
      win.getComputedStyle(strip).backgroundColor,
      win.getComputedStyle(bar).backgroundColor,
      "The tab toolbar shares the bar's forced-colors background"
    );
    Assert.equal(
      win.getComputedStyle(clock).color,
      win.getComputedStyle(bar).color,
      "The clock uses the bar's forced-colors foreground"
    );
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

add_task(async function test_WorkspaceQuickAccess() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const { bookmarks } = PlacesUtils;
  const strip = win.document.getElementById("workspace-quick-access");
  const tabs = win.document.getElementById("TabsToolbar");
  const clock = win.document.getElementById("workspace-clock");
  const title = "peak-quick-access";
  const firstUrl = "https://example.com/?workspace-quick-access";
  const secondUrl = "https://example.org/?workspace-quick-access";
  let folder;
  let outside;

  const urls = () => Array.from(strip.children, button => button.dataset.url);
  const waitForUrls = expected =>
    TestUtils.waitForCondition(
      () => JSON.stringify(urls()) === JSON.stringify(expected),
      `Quick access shows ${expected.join(", ")}`
    );

  try {
    Assert.equal(
      strip.getBoundingClientRect().width,
      0,
      "No folder takes no space"
    );
    folder = await bookmarks.insert({
      parentGuid: bookmarks.toolbarGuid,
      type: bookmarks.TYPE_FOLDER,
      title,
    });
    outside = await bookmarks.insert({
      parentGuid: bookmarks.toolbarGuid,
      url: "https://example.net/?outside-workspace-quick-access",
    });
    const [first, second] = await bookmarks.insertTree({
      guid: folder.guid,
      children: [
        { title: "First site", url: firstUrl },
        { title: "Second site", url: secondUrl },
        { type: bookmarks.TYPE_SEPARATOR },
        {
          type: bookmarks.TYPE_FOLDER,
          title: "Nested",
          children: [{ url: "https://example.net/?nested-quick-access" }],
        },
      ],
    });
    await waitForUrls([firstUrl, secondUrl]);
    Assert.equal(
      strip.firstElementChild.getAttribute("image"),
      `page-icon:${firstUrl}`
    );
    Assert.ok(
      !strip.firstElementChild.hasAttribute("label"),
      "The icon has no visible text"
    );
    Assert.equal(
      strip.firstElementChild.getAttribute("aria-label"),
      "First site"
    );
    Assert.equal(
      strip.firstElementChild.getAttribute("tooltiptext"),
      "First site"
    );

    await bookmarks.update({ guid: second.guid, index: 0 });
    await waitForUrls([secondUrl, firstUrl]);
    await bookmarks.remove(second.guid);
    await waitForUrls([firstUrl]);
    await bookmarks.update({ guid: first.guid, title: "Renamed site" });
    await TestUtils.waitForCondition(
      () =>
        strip.firstElementChild.getAttribute("aria-label") === "Renamed site"
    );
    await bookmarks.update({ guid: folder.guid, title: "Other folder" });
    await waitForUrls([]);
    Assert.equal(
      strip.getBoundingClientRect().width,
      0,
      "An empty strip takes no space"
    );
    await bookmarks.update({ guid: folder.guid, title });
    await waitForUrls([firstUrl]);

    await SimpleTest.promiseFocus(win);
    strip.firstElementChild.focus();
    Assert.equal(win.document.activeElement, strip.firstElementChild);
    const opened = BrowserTestUtils.waitForNewTab(win.gBrowser, firstUrl);
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    const tab = await opened;
    Assert.equal(
      win.gBrowser.selectedTab,
      tab,
      "Keyboard activation opens a foreground tab"
    );

    win.resizeTo(640, 480);
    await TestUtils.waitForCondition(() => win.outerWidth <= 640);
    await bookmarks.insertTree({
      guid: folder.guid,
      children: Array.from({ length: 16 }, (_, index) => ({
        url: `https://example.org/?quick-access=${index}`,
      })),
    });
    await TestUtils.waitForCondition(() => strip.overflowing);
    Assert.lessOrEqual(
      strip.getBoundingClientRect().right,
      tabs.getBoundingClientRect().left,
      "The bookmark scroller leaves room for tabs"
    );
    Assert.lessOrEqual(
      tabs.getBoundingClientRect().right,
      clock.getBoundingClientRect().left,
      "The tab strip leaves room for the clock"
    );

    const fullscreen = BrowserTestUtils.waitForEvent(win, "fullscreen");
    EventUtils.synthesizeKey("KEY_F11", {}, win);
    await fullscreen;
    Assert.ok(win.fullScreen, "F11 enters browser fullscreen");
    Assert.equal(win.getComputedStyle(strip).visibility, "visible");
  } finally {
    await BrowserTestUtils.closeWindow(win);
    if (folder) {
      await bookmarks.remove(folder.guid);
    }
    if (outside) {
      await bookmarks.remove(outside.guid);
    }
  }
});

add_task(async function test_WorkspacePanelActivationAndDrag() {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.startup.page", 0],
      ["browser.engagement.ctrlTab.has-used", true],
      ["browser.ctrlTab.sortByRecentlyUsed", true],
      ["browser.tabs.remote.tabCacheSize", 2],
      ["sidebar.openTabsPanel.enabled", true],
      ["devtools.everOpened", false],
      ["devtools.toolbox.selectedTool", "webconsole"],
    ],
  });
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const tabbrowser = win.gBrowser;
  try {
    const first = tabbrowser.selectedTab;
    const firstURL =
      "data:text/html,<!doctype html><title>First page</title><input>";
    const firstLoaded = BrowserTestUtils.browserLoaded(
      first.linkedBrowser,
      false,
      firstURL
    );
    BrowserTestUtils.startLoadingURIString(first.linkedBrowser, firstURL);
    await firstLoaded;
    const second = await BrowserTestUtils.openNewForegroundTab(
      tabbrowser,
      "data:text/html,<!doctype html><title>Second page</title><input>"
    );
    const browsers = [first.linkedBrowser, second.linkedBrowser];
    const panels = browsers.map(browser => tabbrowser.getPanel(browser));
    const deck = tabbrowser.tabpanels;
    const assertLive = async () => {
      await TestUtils.waitForCondition(
        () =>
          browsers.every(
            browser =>
              browser.docShellIsActive &&
              browser.renderLayers &&
              browser.hasLayers
          ),
        "Both workspace browsers are active and have layers"
      );
      const workspacePanels = deck.querySelectorAll(
        ":scope > [workspace-panel]"
      );
      Assert.equal(workspacePanels.length, 2, "Two panels are admitted");
      for (const [i, tab] of [first, second].entries()) {
        Assert.equal(
          tab.linkedBrowser,
          browsers[i],
          "The tab keeps its browser"
        );
        Assert.equal(
          workspacePanels[i],
          panels[i],
          "The panel keeps its deck position"
        );
      }
      const selectedPanels = deck.querySelectorAll(":scope > .deck-selected");
      Assert.equal(
        selectedPanels.length,
        1,
        "Exactly one panel is deck-selected"
      );
      Assert.equal(
        selectedPanels[0],
        tabbrowser.getPanel(tabbrowser.selectedBrowser),
        "The selected browser's panel is deck-selected"
      );
    };

    await assertLive();
    win.minimize();
    try {
      await TestUtils.waitForCondition(
        () =>
          win.document.hidden &&
          browsers.every(browser => !browser.docShellIsActive),
        "Minimizing hides the window and releases the workspace browsers"
      );
    } finally {
      win.restore();
      win.focus();
    }
    await TestUtils.waitForCondition(
      () => !win.document.hidden,
      "Restoring makes the workspace visible again"
    );
    await assertLive();

    const titleBar = panels[0].querySelector(".workspace-title");
    Assert.equal(
      titleBar.textContent,
      first.label,
      "The title mirrors the tab label"
    );
    await SpecialPowers.spawn(browsers[0], [], () => {
      content.document.title = "Renamed page";
    });
    await TestUtils.waitForCondition(
      () => titleBar.textContent == "Renamed page",
      "The title bar follows page title changes"
    );

    const [inputX, inputY] = await SpecialPowers.spawn(browsers[0], [], () => {
      const { left, top, width, height } = content.document
        .querySelector("input")
        .getBoundingClientRect();
      return [left + width / 2, top + height / 2];
    });
    const browserRect = browsers[0].getBoundingClientRect();
    const clickX = browserRect.left + inputX;
    const clickY = browserRect.top + inputY;
    Assert.equal(
      win.document.elementFromPoint(clickX, clickY),
      browsers[0],
      "The rear input is under an exposed part of the panel"
    );
    EventUtils.synthesizeMouseAtPoint(clickX, clickY, {}, win);
    await TestUtils.waitForCondition(
      () => tabbrowser.selectedTab == first,
      "Clicking the rear page selects its tab"
    );
    await assertContentActiveElement(
      browsers[0],
      "input",
      "The clicked input retains focus"
    );
    Assert.greater(
      Number(win.getComputedStyle(panels[0]).zIndex),
      Number(win.getComputedStyle(panels[1]).zIndex),
      "The clicked panel rises above the other panel"
    );

    await BrowserTestUtils.switchTab(tabbrowser, second);
    const titleRect = titleBar.getBoundingClientRect();
    const iconRect = titleBar
      .querySelector(".workspace-title-icon")
      .getBoundingClientRect();
    const x = iconRect.left + iconRect.width / 2;
    const y = iconRect.top + iconRect.height / 2;
    const pointerId = win.windowUtils.DEFAULT_MOUSE_POINTER_ID;
    EventUtils.synthesizeMouseAtPoint(x, y, { type: "mousedown" }, win);
    Assert.equal(
      tabbrowser.selectedTab,
      first,
      "Dragging from the title icon selects its tab"
    );
    Assert.ok(
      titleBar.hasPointerCapture(pointerId),
      "The title bar captures the pointer"
    );
    EventUtils.synthesizeMouseAtPoint(
      x + 24,
      y + 40,
      { type: "mousemove" },
      win
    );
    EventUtils.synthesizeMouseAtPoint(x + 24, y + 40, { type: "mouseup" }, win);
    await TestUtils.waitForCondition(
      () => win.document.activeElement == browsers[0],
      "The page receives focus after title-bar activation"
    );
    Assert.ok(
      !titleBar.hasPointerCapture(pointerId),
      "Pointer-up releases capture"
    );
    Assert.greater(
      titleBar.getBoundingClientRect().left,
      titleRect.left,
      "The panel moves right"
    );
    Assert.greater(
      titleBar.getBoundingClientRect().top,
      titleRect.top,
      "The panel moves down"
    );

    let clearedLayers = 0;
    const onLayersCleared = event => {
      if (browsers.includes(event.originalTarget)) {
        clearedLayers++;
      }
    };
    win.addEventListener("MozLayerTreeCleared", onLayersCleared);
    for (const tab of [second, first, second, first]) {
      await BrowserTestUtils.switchTab(tabbrowser, tab);
      await assertLive();
    }
    win.removeEventListener("MozLayerTreeCleared", onLayersCleared);
    Assert.equal(clearedLayers, 0, "Switching leaves both layer trees intact");

    Assert.ok(
      tabbrowser._tabLayerCache.includes(second),
      "The rear tab is cached"
    );
    await BrowserTestUtils.reloadTab(second);
    Assert.ok(
      !tabbrowser._tabLayerCache.includes(second),
      "Reloading the rear tab evicts its cache entry"
    );
    await assertLive();

    for (const fullscreen of [true, false]) {
      const changed = BrowserTestUtils.waitForEvent(win, "fullscreen");
      EventUtils.synthesizeKey("KEY_F11", {}, win);
      await changed;
      Assert.equal(
        win.fullScreen,
        fullscreen,
        "F11 toggles browser fullscreen"
      );
      const bar = win.document.getElementById("workspace-bottom-bar");
      Assert.equal(
        win.getComputedStyle(bar).visibility,
        "visible",
        "The bottom bar stays visible on entering and exiting F11"
      );
      Assert.less(
        Math.abs(bar.getBoundingClientRect().bottom - win.innerHeight),
        1,
        "The bar stays at the bottom"
      );
      await assertLive();
    }

    const opened = BrowserTestUtils.waitForEvent(
      tabbrowser.tabContainer,
      "TabOpen"
    );
    win.document.getElementById("workspace-new-tab-button").doCommand();
    const { target: third } = await opened;
    const thirdPanel = tabbrowser.getPanel(third.linkedBrowser);
    Assert.ok(
      thirdPanel.hasAttribute("workspace-panel"),
      "A new tab immediately gets a window"
    );
    const thirdURL =
      "data:text/html,<!doctype html><title>Third page</title>Third page";
    const thirdLoaded = BrowserTestUtils.browserLoaded(
      third.linkedBrowser,
      false,
      thirdURL
    );
    BrowserTestUtils.startLoadingURIString(third.linkedBrowser, thirdURL);
    await thirdLoaded;
    await TestUtils.waitForCondition(
      () => third.selected && third.linkedBrowser.hasLayers,
      "The new tab's page is visible"
    );
    Assert.ok(
      browsers.every(browser => browser.docShellIsActive),
      "The two other pages stay active"
    );
    Assert.ok(
      !win.SidebarController.sidebars.has("viewOpenTabsSidebar"),
      "The open-tabs sidebar is unavailable in the workspace"
    );
    await BrowserTestUtils.switchTab(tabbrowser, () => {
      EventUtils.synthesizeKey("KEY_Tab", { ctrlKey: true }, win);
    });
    Assert.notEqual(
      tabbrowser.selectedTab,
      third,
      "Ctrl+Tab switches panels directly"
    );

    const unloaded = tabbrowser.addTrustedTab("https://example.com/", {
      createLazyBrowser: true,
      lazyTabTitle: "Unloaded page",
    });
    const unloadedTitle = [...deck.querySelectorAll(".workspace-title")].find(
      title => title.textContent == unloaded.label
    );
    Assert.ok(
      unloadedTitle,
      "An unloaded tab has a window with its saved title"
    );
    Assert.ok(!unloaded.linkedPanel, "The tab stays unloaded until activation");
    const restored = BrowserTestUtils.waitForEvent(unloaded, "SSTabRestored");
    await BrowserTestUtils.switchTab(tabbrowser, () => unloadedTitle.click());
    await restored;
    Assert.ok(
      unloaded.linkedPanel,
      "Activating the title restores the browser"
    );
    Assert.equal(
      tabbrowser
        .getPanel(unloaded.linkedBrowser)
        .querySelector(".workspace-title"),
      unloadedTitle,
      "Restoring the browser retains the window title bar"
    );

    await BrowserTestUtils.switchTab(tabbrowser, third);
    const closed = BrowserTestUtils.waitForTabClosing(third);
    const closeButton = thirdPanel.querySelector(".workspace-close");
    await win.document.l10n.translateElements([closeButton]);
    Assert.ok(closeButton.ariaLabel, "The close button has a localized label");
    closeButton.click();
    await closed;
    Assert.ok(
      !thirdPanel.hasAttribute("workspace-panel"),
      "Closing the window removes it from the workspace"
    );
    if (tabbrowser.selectedTab != first) {
      await BrowserTestUtils.switchTab(tabbrowser, first);
    }
    const { require } = ChromeUtils.importESModule(
      "resource://devtools/shared/loader/Loader.sys.mjs"
    );
    const { gDevTools } = require("devtools/client/framework/devtools");
    const toolbox = await gDevTools.showToolboxForTab(first, {
      toolId: "webconsole",
      hostType: "bottom",
    });
    try {
      await SpecialPowers.spawn(browsers[1], [], async () => {
        const page = content.document.documentElement;
        for (const color of ["red", "blue", "green"]) {
          await new Promise(resolve => {
            content.requestAnimationFrame(() => {
              content.addEventListener("MozAfterPaint", resolve, {
                once: true,
              });
              page.style.backgroundColor = color;
            });
          });
        }
      });
      Assert.equal(
        tabbrowser.selectedTab,
        first,
        "The rear page repaints while the Toolbox is open"
      );
    } finally {
      await toolbox.destroy();
    }

    await SpecialPowers.pushPrefEnv({ set: [["sidebar.verticalTabs", true]] });
    try {
      Assert.ok(!tabbrowser.tabContainer.verticalMode, "Tabs stay horizontal");
      Assert.equal(
        win.document.getElementById("vertical-tabs").getBoundingClientRect()
          .width,
        0,
        "The vertical tab selector stays hidden in vertical mode"
      );
      Assert.ok(deck.hasAttribute("workspace"), "The workspace stays visible");
    } finally {
      await SpecialPowers.popPrefEnv();
    }
  } finally {
    await BrowserTestUtils.closeWindow(win);
    await SpecialPowers.popPrefEnv();
  }
});

add_task(async function test_WorkspaceWindowFavicons() {
  const { HttpServer } = ChromeUtils.importESModule(
    "resource://testing-common/httpd.sys.mjs"
  );
  const server = new HttpServer();
  server.registerPathHandler("/", (request, response) => {
    response.setHeader("Content-Type", "text/html", false);
    response.write("<!doctype html><title>Workspace favicon</title>");
    if (request.queryString) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="${request.queryString}"/></svg>`;
      response.write(
        `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(svg)}">`
      );
    }
  });
  server.start(-1);
  const port = server.identity.primaryPort;
  server.identity.add("http", "localhost", port);
  const page = `http://localhost:${port}/`;
  registerCleanupFunction(() => new Promise(resolve => server.stop(resolve)));

  const win = await BrowserTestUtils.openNewBrowserWindow();
  const { gBrowser: tabbrowser } = win;
  const panelFor = tab => tabbrowser.getPanel(tab.linkedBrowser);
  const faviconFor = tab =>
    panelFor(tab).querySelector(".workspace-title-icon");
  const navigate = async (browser, url) => {
    const loaded = BrowserTestUtils.browserLoaded(browser, false, url);
    BrowserTestUtils.startLoadingURIString(browser, url);
    await loaded;
  };
  const waitForFavicon = (tab, icon, previousSrc) =>
    TestUtils.waitForCondition(
      () =>
        icon.src != previousSrc &&
        icon.src == tab.getAttribute("image") &&
        icon.complete &&
        icon.naturalWidth > 0,
      "The title bar displays the tab's loaded favicon"
    );

  try {
    const first = tabbrowser.selectedTab;
    const firstIcon = faviconFor(first);
    const fallback = "chrome://global/skin/icons/defaultFavicon.svg";
    await navigate(first.linkedBrowser, page + "?red");
    await waitForFavicon(first, firstIcon, fallback);
    const firstSrc = firstIcon.src;

    const second = await BrowserTestUtils.openNewForegroundTab(
      tabbrowser,
      page + "?blue"
    );
    const secondIcon = faviconFor(second);
    await waitForFavicon(second, secondIcon, fallback);
    const secondSrc = secondIcon.src;
    Assert.notEqual(firstSrc, secondSrc, "Each window has its own favicon");

    const panel = panelFor(first);
    const titleLabel = panel.querySelector(".workspace-title-label");
    Assert.equal(
      titleLabel.textContent,
      first.label,
      "The title still updates"
    );
    const iconRect = firstIcon.getBoundingClientRect();
    Assert.equal(iconRect.width, 16, "The favicon is 16 pixels wide");
    Assert.equal(iconRect.height, 16, "The favicon is 16 pixels high");
    Assert.lessOrEqual(
      iconRect.right,
      titleLabel.getBoundingClientRect().left,
      "The favicon appears before the title"
    );

    await navigate(first.linkedBrowser, page + "?green");
    await waitForFavicon(first, firstIcon, firstSrc);
    const updatedSrc = firstIcon.src;
    Assert.equal(secondIcon.src, secondSrc, "The other window keeps its icon");

    panel.querySelector(".workspace-maximize").click();
    Assert.ok(panel.hasAttribute("workspace-maximized"));
    Assert.greater(firstIcon.getBoundingClientRect().width, 0);
    panel.querySelector(".workspace-minimize").click();
    Assert.equal(firstIcon.getBoundingClientRect().width, 0);
    EventUtils.synthesizeMouseAtCenter(first, {}, win);
    Assert.greater(firstIcon.getBoundingClientRect().width, 0);
    Assert.equal(firstIcon.src, updatedSrc, "Restoring keeps the favicon");

    await navigate(first.linkedBrowser, page);
    await TestUtils.waitForCondition(
      () =>
        !first.hasAttribute("image") &&
        firstIcon.src == fallback &&
        firstIcon.complete &&
        firstIcon.naturalWidth > 0,
      "Navigating to a page without a favicon shows the generic icon"
    );
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

add_task(async function test_WorkspaceWindowControls() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const { gBrowser: tabbrowser, document } = win;
  const deck = tabbrowser.tabpanels;
  const dock = document.getElementById("workspace-bottom-bar");
  const first = tabbrowser.selectedTab;
  const browser = first.linkedBrowser;
  const panel = tabbrowser.getPanel(browser);
  const minimize = panel.querySelector(".workspace-minimize");
  const maximize = panel.querySelector(".workspace-maximize");
  const click = element => EventUtils.synthesizeMouseAtCenter(element, {}, win);
  const assertNear = (actual, expected, message) => {
    Assert.lessOrEqual(Math.abs(actual - expected), 1, message);
  };
  const assertRect = (actual, expected, message) => {
    for (const property of ["left", "top", "width", "height"]) {
      assertNear(
        actual[property],
        expected[property],
        `${message} (${property})`
      );
    }
  };
  const resizeBrowser = async (width, height) => {
    win.resizeTo(width, height);
    await TestUtils.waitForCondition(
      () =>
        Math.abs(win.outerWidth - width) <= 1 &&
        Math.abs(win.outerHeight - height) <= 1,
      `The browser reaches ${width} × ${height}`
    );
  };
  const assertMaximized = async () => {
    await TestUtils.waitForCondition(() => {
      const { bottom } = panel.getBoundingClientRect();
      return Math.abs(bottom - dock.getBoundingClientRect().top) <= 1;
    }, "The maximized panel reaches the top of the dock");
    const rect = panel.getBoundingClientRect();
    const bounds = deck.getBoundingClientRect();
    assertNear(
      rect.top,
      bounds.top,
      "Maximized window reaches the workspace top"
    );
    assertNear(
      rect.left,
      bounds.left,
      "Maximized window reaches the left edge"
    );
    assertNear(
      rect.right,
      bounds.right,
      "Maximized window reaches the right edge"
    );
    const style = win.getComputedStyle(panel);
    for (const side of ["top", "left", "right", "bottom"]) {
      Assert.equal(
        style.getPropertyValue(`border-${side}-width`),
        "0px",
        `The maximized window has no ${side} border`
      );
    }
    Assert.greater(
      parseFloat(style.paddingTop),
      0,
      "The maximized window keeps its top padding"
    );
    for (const side of ["left", "right", "bottom"]) {
      Assert.equal(
        style.getPropertyValue(`padding-${side}`),
        "0px",
        `The maximized window has no ${side} padding`
      );
    }
    Assert.equal(
      panel.querySelector(".workspace-resize-frame").getBoundingClientRect()
        .height,
      0,
      "The maximized window has no resize handles"
    );
    const tabRect = first.getBoundingClientRect();
    Assert.equal(
      document
        .elementFromPoint(tabRect.left + 5, tabRect.top + tabRect.height / 2)
        ?.closest("tab"),
      first,
      "The dock tab is clickable while the window is maximized"
    );
  };

  try {
    await document.l10n.translateElements([minimize, maximize]);
    for (const button of [minimize, maximize]) {
      Assert.ok(button.title, "The title bar control has a tooltip");
      Assert.equal(button.getAttribute("aria-label"), button.title);
    }

    click(minimize);
    Assert.equal(
      panel.getBoundingClientRect().height,
      0,
      "The window is hidden"
    );
    Assert.equal(tabbrowser.selectedTab, first, "The only tab stays selected");
    Assert.greater(
      first.getBoundingClientRect().height,
      0,
      "The tab stays visible"
    );
    click(first);
    Assert.greater(
      panel.getBoundingClientRect().height,
      0,
      "Click restores the window"
    );
    Assert.equal(first.linkedBrowser, browser, "Restoring keeps the same page");

    minimize.focus();
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    Assert.equal(panel.getBoundingClientRect().height, 0, "Enter minimizes");
    Assert.equal(
      document.activeElement,
      first,
      "Focus returns to the dock tab"
    );
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    Assert.greater(
      panel.getBoundingClientRect().height,
      0,
      "Enter restores from the dock"
    );

    await resizeBrowser(900, 700);
    const eastHandle = panel.querySelector('[data-direction="e"]');
    const { left, top } = eastHandle.getBoundingClientRect();
    EventUtils.synthesizeMouseAtPoint(
      left + 2,
      top + 60,
      { type: "mousedown" },
      win
    );
    for (const type of ["mousemove", "mouseup"]) {
      EventUtils.synthesizeMouseAtPoint(left + 212, top + 60, { type }, win);
    }
    const original = panel.getBoundingClientRect();
    Assert.greater(original.width, 700, "The floating window was resized");
    const maximizeLabel = maximize.getAttribute("aria-label");
    maximize.focus();
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    await assertMaximized();
    await TestUtils.waitForCondition(
      () => maximize.getAttribute("aria-label") != maximizeLabel,
      "The maximize button is relabeled to restore"
    );
    Assert.equal(maximize.title, maximize.getAttribute("aria-label"));
    Assert.ok(!win.fullScreen, "Maximize keeps Peak in workspace mode");
    EventUtils.synthesizeKey("KEY_Enter", {}, win);
    assertRect(
      panel.getBoundingClientRect(),
      original,
      "Restore uses the floating rectangle"
    );
    const restoredStyle = win.getComputedStyle(panel);
    for (const side of ["top", "left", "right", "bottom"]) {
      Assert.greater(
        parseFloat(restoredStyle.getPropertyValue(`border-${side}-width`)),
        0,
        `The floating window has a ${side} border again`
      );
      Assert.greater(
        parseFloat(restoredStyle.getPropertyValue(`padding-${side}`)),
        0,
        `The floating window has ${side} padding again`
      );
    }

    const second = await BrowserTestUtils.openNewForegroundTab(
      tabbrowser,
      "about:blank"
    );
    const third = await BrowserTestUtils.openNewForegroundTab(
      tabbrowser,
      "about:blank"
    );
    await BrowserTestUtils.switchTab(tabbrowser, first);
    click(maximize);
    await assertMaximized();
    await BrowserTestUtils.switchTab(tabbrowser, () => click(minimize));
    Assert.equal(
      tabbrowser.selectedTab,
      third,
      "Minimize selects the most recent visible tab"
    );
    Assert.equal(
      panel.getBoundingClientRect().height,
      0,
      "The maximized window hides"
    );
    Assert.ok(
      tabbrowser.visibleTabs.includes(first),
      "Minimize preserves the tab"
    );
    Assert.ok(
      tabbrowser.visibleTabs.includes(second),
      "Other tabs stay in the dock"
    );
    await BrowserTestUtils.switchTab(tabbrowser, () => click(first));
    await assertMaximized();

    await resizeBrowser(700, 500);
    await assertMaximized();
    click(maximize);
    const fitted = panel.getBoundingClientRect();
    const bounds = deck.getBoundingClientRect();
    assertNear(fitted.width, bounds.width, "Restoring clamps the wide window");
    Assert.lessOrEqual(
      fitted.bottom,
      bounds.bottom + 1,
      "The window fits vertically"
    );
    await resizeBrowser(900, 700);
    assertRect(
      panel.getBoundingClientRect(),
      original,
      "Growing the workspace recovers the original rectangle"
    );

    click(maximize);
    browser.focus();
    await SpecialPowers.spawn(browser, [], async () => {
      content.document.notifyUserGestureActivation();
      await content.document.documentElement.requestFullscreen();
    });
    const root = document.documentElement;
    await TestUtils.waitForCondition(() =>
      root.hasAttribute("inDOMFullscreen")
    );
    Assert.equal(win.getComputedStyle(dock).visibility, "collapse");
    await SpecialPowers.spawn(browser, [], () =>
      content.document.exitFullscreen()
    );
    await TestUtils.waitForCondition(
      () => !root.hasAttribute("inDOMFullscreen")
    );
    await assertMaximized();

    for (const fullscreen of [true, false]) {
      const changed = BrowserTestUtils.waitForEvent(win, "fullscreen");
      EventUtils.synthesizeKey("KEY_F11", {}, win);
      await changed;
      Assert.equal(
        win.fullScreen,
        fullscreen,
        "F11 toggles browser fullscreen"
      );
      await assertMaximized();
    }
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});

add_task(async function test_WorkspacePanelResize() {
  const win = await BrowserTestUtils.openNewBrowserWindow();
  const tabbrowser = win.gBrowser;
  const deck = tabbrowser.tabpanels;
  const first = tabbrowser.selectedTab;
  const url = "https://example.com/";
  const loaded = BrowserTestUtils.browserLoaded(
    first.linkedBrowser,
    false,
    url
  );
  BrowserTestUtils.startLoadingURIString(first.linkedBrowser, url);

  const assertNear = (actual, expected, message) => {
    Assert.lessOrEqual(Math.abs(actual - expected), 1, message);
  };
  const assertRect = (actual, expected, message) => {
    for (const property of ["left", "top", "width", "height"]) {
      assertNear(
        actual[property],
        expected[property],
        `${message} (${property})`
      );
    }
  };
  const resizeBrowser = async (width, height) => {
    win.resizeTo(width, height);
    await TestUtils.waitForCondition(
      () =>
        Math.abs(win.outerWidth - width) <= 1 &&
        Math.abs(win.outerHeight - height) <= 1,
      "The outer browser reaches the requested size"
    );
  };

  try {
    await loaded;
    await resizeBrowser(900, 700);
    const second = await BrowserTestUtils.openNewForegroundTab(
      tabbrowser,
      "data:text/html,<!doctype html><title>Second page</title>"
    );
    const panel = tabbrowser.getPanel(first.linkedBrowser);
    const otherPanel = tabbrowser.getPanel(second.linkedBrowser);
    const otherRect = otherPanel.getBoundingClientRect();
    const viewportWidth = () =>
      SpecialPowers.spawn(first.linkedBrowser, [], () => content.innerWidth);

    const pointerId = win.windowUtils.DEFAULT_MOUSE_POINTER_ID;
    const dragHandle = async (direction, offsetX, offsetY, move) => {
      const handle = panel.querySelector(`[data-direction="${direction}"]`);
      const { left, top } = handle.getBoundingClientRect();
      const x = left + offsetX;
      const y = top + offsetY;
      Assert.equal(win.document.elementFromPoint(x, y), handle, "Hit the grip");
      EventUtils.synthesizeMouseAtPoint(x, y, { type: "mousedown" }, win);
      let endX = x;
      let endY = y;
      try {
        Assert.ok(
          handle.hasPointerCapture(pointerId),
          "The grip captures the pointer"
        );
        await move(
          (clientX, clientY) => {
            endX = clientX;
            endY = clientY;
            EventUtils.synthesizeMouseAtPoint(
              endX,
              endY,
              { type: "mousemove" },
              win
            );
          },
          x,
          y
        );
      } finally {
        EventUtils.synthesizeMouseAtPoint(endX, endY, { type: "mouseup" }, win);
      }
      Assert.ok(!handle.hasPointerCapture(pointerId), "Release ends resizing");
    };

    const start = panel.getBoundingClientRect();
    const startViewportWidth = await viewportWidth();
    await dragHandle("w", 3, 80, async (move, x, y) => {
      move(x - 24, y);
      Assert.equal(
        tabbrowser.selectedTab,
        first,
        "Resizing raises the rear tab"
      );
      await TestUtils.waitForCondition(
        async () => (await viewportWidth()) == startViewportWidth + 24,
        "The page viewport resizes while the grip is held"
      );
    });
    const wider = panel.getBoundingClientRect();
    assertNear(wider.width, start.width + 24, "The west edge changes width");
    assertNear(wider.right, start.right, "The east edge stays fixed");
    assertNear(wider.height, start.height, "The height stays fixed");
    assertRect(
      otherPanel.getBoundingClientRect(),
      otherRect,
      "The other tab keeps its geometry"
    );

    await dragHandle("nw", 8, 3, move =>
      move(wider.right - 10, wider.bottom - 10)
    );
    const smallest = panel.getBoundingClientRect();
    assertNear(smallest.width, 240, "The corner stops at the minimum width");
    assertNear(smallest.height, 120, "The corner stops at the minimum height");
    assertNear(smallest.right, wider.right, "The right edge stays fixed");
    assertNear(smallest.bottom, wider.bottom, "The bottom edge stays fixed");

    const bounds = deck.getBoundingClientRect();
    await dragHandle("se", 4, 9, move =>
      move(bounds.right - 1, bounds.bottom - 1)
    );
    const expanded = panel.getBoundingClientRect();
    assertNear(
      expanded.right,
      bounds.right,
      "The east edge stops at the workspace"
    );
    assertNear(
      expanded.bottom,
      bounds.bottom,
      "The south edge stops at the workspace"
    );
    assertNear(expanded.left, smallest.left, "The left edge stays fixed");
    assertNear(expanded.top, smallest.top, "The top edge stays fixed");

    await dragHandle("nw", 8, 3, move => move(bounds.left + 1, bounds.top + 1));
    const preferred = panel.getBoundingClientRect();
    const { outerWidth, outerHeight } = win;
    win.resizeTo(outerWidth - 150, outerHeight - 150);
    await TestUtils.waitForCondition(() => {
      const { width, height } = deck.getBoundingClientRect();
      return width < preferred.width && height < preferred.height;
    }, "The workspace shrinks below the preferred size");
    const fitted = panel.getBoundingClientRect();
    const smallerBounds = deck.getBoundingClientRect();
    assertRect(
      fitted,
      smallerBounds,
      "The rectangle fits the smaller workspace"
    );
    await resizeBrowser(outerWidth, outerHeight);
    assertRect(
      panel.getBoundingClientRect(),
      preferred,
      "Growing the workspace restores the rectangle"
    );

    await BrowserTestUtils.switchTab(tabbrowser, second);
    await tabbrowser.prepareDiscardBrowser(first);
    Assert.ok(tabbrowser.discardBrowser(first), "Unload the resized tab");
    const placeholder = [...deck.querySelectorAll("[workspace-panel]")].find(
      element => element != otherPanel
    );
    assertRect(
      placeholder.getBoundingClientRect(),
      preferred,
      "The placeholder keeps the rectangle"
    );
    const restored = BrowserTestUtils.waitForEvent(first, "SSTabRestored");
    await BrowserTestUtils.switchTab(tabbrowser, () => {
      placeholder.querySelector(".workspace-title").click();
    });
    await restored;
    assertRect(
      tabbrowser.getPanel(first.linkedBrowser).getBoundingClientRect(),
      preferred,
      "The restored panel keeps the rectangle"
    );
  } finally {
    await BrowserTestUtils.closeWindow(win);
  }
});
