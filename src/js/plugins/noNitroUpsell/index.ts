/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/noNitroUpsell（Equicord, GPL-3.0-or-later）の移植。
 * Discord に Nitro を持っていると思わせて、Nitro の宣伝を消す。この iPhone の表示だけで、アカウントは変わらない。
 * 動きは Windows 版と同じ：始めたときに OverridePremiumTypeStore の premiumTypeOverride を 2 にし、
 * 接続し直したとき（CONNECTION_OPEN）にも同じ条件で付け直し、止めたら元に戻す。
 * iOS 版は、途中で入り切りしても画面に伝わるように、書き換えたあとに store の変化を知らせる。
 */

import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";

/** Nitro の種類（2 は Nitro） */
const NITRO = 2;

/** 診断に出す様子 */
export const noNitroUpsellState = { status: "止まっている", store: "未発見", dispatcher: "未発見" };

let active = false;
let dispatcher: any;
const waits: (() => void)[] = [];

function premiumStore() {
    return find(byStoreName("OverridePremiumTypeStore")) as { getState?(): Record<string, unknown>; emitChange?(): void; } | undefined;
}

/** 書き換えたことを画面に知らせる（できなければ次に描き直すときに反映される） */
function notify(store: { emitChange?(): void; } | undefined) {
    try { store?.emitChange?.(); } catch { }
}

/** 接続し直したときの処理（Windows 版の flux.CONNECTION_OPEN と同じ条件） */
export function reapplyOnOpen(state: Record<string, unknown> | undefined) {
    if (!state || state.premiumTypeActual !== NITRO || state.premiumTypeOverride === NITRO) return false;
    state.premiumTypeOverride = NITRO;
    return true;
}

function apply() {
    if (!active) return;
    const store = premiumStore();
    const state = store?.getState?.();
    if (!state) {
        noNitroUpsellState.store = "見つかったが状態を読めず";
        return;
    }
    if (state.premiumTypeOverride !== NITRO) {
        state.premiumTypeOverride = NITRO;
        notify(store);
    }
    noNitroUpsellState.store = "書き換え済み";
    noNitroUpsellState.status = "動いている";
}

function onOpen() {
    try {
        const store = premiumStore();
        if (reapplyOnOpen(store?.getState?.())) notify(store);
    } catch (err) {
        log("warn", "NoNitroUpsell: 接続し直したときの処理でエラーが出ました", err);
    }
}

export default definePlugin({
    name: "NoNitroUpsell",
    description: "Nitroを持っているとクライアントに思わせて、Discordのすべての Nitro の宣伝を消します。",
    note: "この iPhone の表示だけを変えます。Nitro の機能が使えるようになるわけではありません。iOS 版では宣伝が残る画面もあります",
    start() {
        active = true;
        noNitroUpsellState.status = "Discord の部品を待っています";
        waits.push(waitFor(byStoreName("OverridePremiumTypeStore"), () => {
            try { apply(); } catch (err) { log("warn", "NoNitroUpsell: 書き換えられませんでした", err); }
        }));
        waits.push(waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active || dispatcher) return;
            try {
                d.subscribe("CONNECTION_OPEN", onOpen);
                dispatcher = d;
                noNitroUpsellState.dispatcher = "つないだ";
            } catch (err) {
                noNitroUpsellState.dispatcher = "つなげず";
                log("warn", "NoNitroUpsell: Discord の出来事につなげませんでした", err);
            }
        }));
    },
    stop() {
        active = false;
        waits.splice(0).forEach(off => off());
        try { dispatcher?.unsubscribe?.("CONNECTION_OPEN", onOpen); } catch { }
        dispatcher = undefined;
        try {
            const store = premiumStore();
            const state = store?.getState?.();
            if (state) {
                state.premiumTypeOverride = undefined;
                notify(store);
            }
        } catch { }
        noNitroUpsellState.status = "止まっている";
        noNitroUpsellState.store = "未発見";
        noNitroUpsellState.dispatcher = "未発見";
    }
});
