/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/noNitroUpsell（Equicord, GPL-3.0-or-later）の移植。
 * Discord に Nitro を持っていると思わせて、Nitro の宣伝を消す。この iPhone の表示だけで、アカウントは変わらない。
 */

import { definePlugin } from "../../api/plugins";
import { byStoreName, find, waitFor } from "../../metro";

let active = false;
let dispatcher: any;

function storeState() {
    return find(byStoreName("OverridePremiumTypeStore"))?.getState?.() as Record<string, unknown> | undefined;
}

function apply() {
    const state = storeState();
    if (state && active) state.premiumTypeOverride = 2;
}

function onOpen() {
    const state = storeState();
    if (!state || state.premiumTypeActual !== 2 || state.premiumTypeOverride === 2) return;
    state.premiumTypeOverride = 2;
}

export default definePlugin({
    name: "NoNitroUpsell",
    description: "Discord に Nitro を持っていると思わせて、Nitro の宣伝を消します",
    note: "この iPhone の表示だけを変えます。Nitro の機能が使えるようになるわけではありません。宣伝が残る画面もあります",
    start() {
        active = true;
        waitFor(byStoreName("OverridePremiumTypeStore"), () => apply());
        waitFor(m => typeof m.dispatch === "function" && typeof m.subscribe === "function" && "_actionHandlers" in m, d => {
            if (!active || dispatcher) return;
            dispatcher = d;
            d.subscribe("CONNECTION_OPEN", onOpen);
        });
    },
    stop() {
        active = false;
        dispatcher?.unsubscribe?.("CONNECTION_OPEN", onOpen);
        dispatcher = undefined;
        const state = storeState();
        if (state) state.premiumTypeOverride = undefined;
    }
});
