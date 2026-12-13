/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/mireiAI.desktop（Mirei AI for Nexcord）の移植。
 * 未読の要約・3 行まとめ・返信の下書き・翻訳・解説・質問。自分で用意した AI サービスの無料枠を、設定した順に使う。
 * チャット欄のボタンは、入力欄の上に浮かぶ雲のボタンにした（押すと下からバーが開く）。
 * Windows 版のメッセージの右クリックメニューと /mirei コマンドは、iOS 版ではまだない。
 */

import { definePlugin } from "../../api/plugins";
import { addOverlayLayer } from "../../ui/overlay";
import { h } from "../../ui/react";
import { currentChannel } from "./api";
import { watchChatInput } from "./chatInput";
import { settings } from "./settings";
import { MireiLayer, MireiPanel } from "./ui";

let removeLayer: (() => void) | undefined;

/** 設定のプラグインのページに出す画面 */
function MireiPage() {
    return h(MireiPanel, { channelId: currentChannel()?.id });
}

export default definePlugin({
    name: "MireiAI",
    description: "Mirei AI for Nexcord。未読の要約・3 行まとめ・返信の下書き・翻訳・解説を、自分で用意した AI サービスの無料枠で行います",
    note: "チャット欄のボタンは、入力欄の上に浮かぶ雲のボタンです。メッセージのメニューと /mirei コマンドはまだありません。API キーはこの iPhone の中にだけ保存します",
    settings,
    Page: MireiPage,
    start() {
        watchChatInput();
        removeLayer = addOverlayLayer("MireiAI", MireiLayer);
    },
    stop() {
        removeLayer?.();
        removeLayer = undefined;
    }
});
