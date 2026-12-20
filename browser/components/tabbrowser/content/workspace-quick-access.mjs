/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const FOLDER_TITLE = "peak-quick-access";
const BOOKMARK_EVENTS = [
  "bookmark-added",
  "bookmark-removed",
  "bookmark-moved",
  "bookmark-title-changed",
  "bookmark-url-changed",
];

export function startWorkspaceQuickAccess(strip) {
  const win = strip.documentGlobal;
  const { bookmarks, observers } = win.PlacesUtils;
  let folderGuid;
  let revision = 0;

  function render(entries) {
    const buttons = new Map(
      Array.from(strip.children, button => [button.dataset.guid, button])
    );
    let next = strip.firstElementChild;
    for (const { guid, title, url, l10nId, image } of entries) {
      let button = buttons.get(guid);
      if (!button) {
        button = strip.ownerDocument.createXULElement("toolbarbutton");
        button.classList.add("bookmark-item");
        button.setAttribute("tabindex", "0");
        button.dataset.guid = guid;
        strip.insertBefore(button, next);
      } else if (button !== next) {
        strip.moveBefore(button, next);
      }

      if (l10nId) {
        strip.ownerDocument.l10n.setAttributes(button, l10nId);
      } else {
        const label = title || url.href;
        button.setAttribute("tooltiptext", label);
        button.setAttribute("aria-label", label);
      }
      if (button.dataset.url !== url.href) {
        button.dataset.url = url.href;
        button.setAttribute(
          "image",
          image ?? `page-icon:${url.href}`
        );
      }

      next = button.nextElementSibling;
      buttons.delete(guid);
    }

    for (const button of buttons.values()) {
      button.remove();
    }
  }

  async function refresh() {
    const currentRevision = ++revision;
    const matches = await bookmarks.search({ title: FOLDER_TITLE });
    if (currentRevision !== revision) {
      return;
    }
    const folder = matches
      .filter(item => item.type === bookmarks.TYPE_FOLDER)
      .sort(
        (a, b) => a.dateAdded - b.dateAdded || a.guid.localeCompare(b.guid)
      )[0];
    folderGuid = folder?.guid ?? null;

    const entries = [];
    if (Services.env.exists("PEAK_DESKTOP_SESSION_FILE")) {
      entries.push({
        guid: "peak-settings",
        l10nId: "tabbrowser-workspace-settings",
        image: "chrome://global/skin/icons/settings.svg",
        url: new URL("http://127.0.0.1:3800/"),
      });
    }
    if (Services.env.exists("PEAK_TERMINAL_SESSION_FILE")) {
      entries.push({
        guid: "peak-terminal",
        l10nId: "tabbrowser-workspace-terminal",
        image: "chrome://devtools/skin/images/command-console.svg",
        url: new URL("http://127.0.0.2:3801/terminal/"),
      });
    }
    if (folderGuid) {
      await bookmarks.fetch({ parentGuid: folderGuid }, item => {
        if (item.url?.protocol === "http:" || item.url?.protocol === "https:") {
          entries.push(item);
        }
      });
    }
    if (currentRevision === revision) {
      render(entries);
    }
  }

  function onBookmarkChanges(events) {
    if (
      events.some(
        event =>
          !event.isTagging &&
          (folderGuid === undefined ||
            (event.itemType === bookmarks.TYPE_FOLDER &&
              event.title === FOLDER_TITLE) ||
            (folderGuid &&
              [event.guid, event.parentGuid, event.oldParentGuid].includes(
                folderGuid
              )))
      )
    ) {
      refresh().catch(console.error);
    }
  }

  strip.addEventListener("command", event => {
    const url = event.target.dataset.url;
    if (url) {
      win.openWebLinkIn(url, "tab", { inBackground: false });
    }
  });
  observers.addListener(BOOKMARK_EVENTS, onBookmarkChanges);
  win.addEventListener(
    "unload",
    () => {
      observers.removeListener(BOOKMARK_EVENTS, onBookmarkChanges);
      revision++;
    },
    { once: true }
  );
  refresh().catch(console.error);
}
