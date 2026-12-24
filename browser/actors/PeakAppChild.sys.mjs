/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export class PeakAppChild extends JSWindowActorChild {
  handleEvent(event) {
    if (event.target === this.document) {
      this.sendAsyncMessage("PeakApp:Close");
    }
  }
}
