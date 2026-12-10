/* Any copyright is dedicated to the Public Domain.
   http://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

async function toggleFullScreen() {
  let toggled = BrowserTestUtils.waitForEvent(window, "fullscreen");
  document.getElementById("View:FullScreen").doCommand();
  await toggled;
}

add_setup(async function () {
  await SpecialPowers.pushPrefEnv({
    set: [
      ["browser.fullscreen.autohide", false],
      ["browser.tabs.allowTabDetach", true],
    ],
  });
  registerCleanupFunction(async () => {
    if (window.fullScreen) {
      await toggleFullScreen();
    }
  });
});

add_task(
  async function test_workspace_tabs_cannot_be_dragged_to_a_new_window() {
    await BrowserTestUtils.withNewTab("about:blank", async browser => {
      const tab = gBrowser.getTabForBrowser(browser);
      await BrowserTestUtils.allTabOpenAnimationsFinished(window);
      const original = gBrowser.replaceTabsWithWindow;
      let detachAttempts = 0;
      gBrowser.replaceTabsWithWindow = () => {
        detachAttempts++;
        return null;
      };
      try {
        for (const fullscreen of [false, true]) {
          if (fullscreen) {
            await toggleFullScreen();
          }
          Assert.equal(
            window.fullScreen,
            fullscreen,
            "Expected fullscreen state"
          );
          await EventUtils.synthesizePlainDragAndDrop({
            srcElement: tab,
            destElement: null,
            stepX: 0,
            stepY: -100,
          });
          Assert.equal(
            detachAttempts,
            0,
            "Dragging off the strip cannot detach"
          );
          Assert.equal(
            tab.linkedBrowser,
            browser,
            "The tab stays in its workspace"
          );
        }
      } finally {
        gBrowser.replaceTabsWithWindow = original;
        if (window.fullScreen) {
          await toggleFullScreen();
        }
      }
    });
  }
);

add_task(async function test_workspace_move_to_new_window_commands() {
  await BrowserTestUtils.withNewTab("about:blank", async browser => {
    const tab = gBrowser.getTabForBrowser(browser);
    const menu = await openTabContextMenu(tab);
    Assert.ok(
      document.getElementById("context_openTabInWindow").disabled,
      "Move Tab to New Window is disabled"
    );
    await closeTabContextMenu(menu);
    Assert.equal(
      gBrowser.replaceTabsWithWindow(tab),
      null,
      "The detach command is blocked"
    );

    const group = gBrowser.addTabGroup([tab]);
    const editor = document.getElementById("tab-group-editor");
    const shown = BrowserTestUtils.waitForPopupEvent(editor.panel, "shown");
    editor.openEditModal(group);
    await shown;
    Assert.ok(
      document.getElementById("tabGroupEditor_moveGroupToNewWindow").disabled,
      "Move Group to New Window is disabled"
    );
    await closeTabContextMenu(editor.panel);
  });
});
