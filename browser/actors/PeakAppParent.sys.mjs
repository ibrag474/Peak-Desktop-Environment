/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const APP_SESSION_ENV = new Map([
  ["http://127.0.0.1:3800", "PEAK_DESKTOP_SESSION_FILE"],
  ["http://127.0.0.2:3801", "PEAK_TERMINAL_SESSION_FILE"],
]);

export class PeakAppParent extends JSWindowActorParent {
  receiveMessage({ name }) {
    const context = this.browsingContext;
    if (
      name !== "PeakApp:Close" ||
      !context ||
      context.parent ||
      !this.manager?.isCurrentGlobal
    ) {
      return;
    }

    const { documentPrincipal, documentURI } = this.manager;
    const origin = documentPrincipal.originNoSuffix;
    const sessionEnv = APP_SESSION_ENV.get(origin);
    if (
      !sessionEnv ||
      !Services.env.exists(sessionEnv) ||
      documentURI?.prePath !== origin
    ) {
      return;
    }

    const browser = context.embedderElement;
    const gBrowser = browser?.getTabBrowser?.();
    const tab = gBrowser?.getTabForBrowser(browser);
    if (tab) {
      gBrowser.removeTab(tab, { animate: true, closeWindowWithLastTab: false });
    }
  }
}
