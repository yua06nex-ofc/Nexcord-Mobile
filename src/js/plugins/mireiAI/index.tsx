/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/mireiAI.desktop（Mirei AI for Nexcord）の移植。
 * 未読の要約・3 行まとめ・返信の下書き・翻訳・解説・質問。自分で用意した AI サービスの無料枠を、設定した順に使う。
 * チャット欄のボタンは、入力欄の上に浮かぶ雲のボタンにした（押すと下からバーが開く。右へはらうと端にしまえる）。
 * 入力欄のすぐ上には、Windows 版と同じ「未読を要約・3行でまとめる・返信を下書き・質問する」のバーを出す。
 * Windows 版のメッセージの右クリックメニューと /mirei コマンドは、iOS 版ではまだない。
 */

import { definePlugin } from "../../api/plugins";
import { addOverlayLayer } from "../../ui/overlay";
import { Fragment, h } from "../../ui/react";
import { currentChannel } from "./api";
import { watchChatInput } from "./chatInput";
import { settings } from "./settings";
import { MireiAbout, MireiLayer, MireiPanel, setMireiActive } from "./ui";

let removeLayer: (() => void) | undefined;

/** 設定のプラグインのページに出す画面 */
function MireiPage() {
    return h(Fragment, null, h(MireiPanel, { channelId: currentChannel()?.id }), h(MireiAbout, null));
}

export default definePlugin({
    name: "MireiAI",
    description: "Mirei AI for Nexcord。未読の要約・3 行まとめ・返信の下書き・翻訳・解説を、自分で用意した AI サービスの無料枠で行います",
    note: "チャット欄のボタンは入力欄の上に浮かぶ雲のボタンで、右へはらうと画面の端にしまえます。入力欄のすぐ上に、Windows 版と同じ Mirei AI のバー（未読を要約・3行でまとめる・返信を下書き・質問する）が出ます。iPhone の写真やチャットの画像を付けて質問でき、かんたんなファイル（テキスト・CSV・JSON・プログラムなど）も作れます（写真と保存には NexcordTweak 0.0.15 以上が必要）。画像を作ることはできません。メッセージのメニューと /mirei コマンドはまだありません。API キーはこの iPhone の中にだけ保存します",
    settings,
    Page: MireiPage,
    start() {
        watchChatInput();
        // バーは入力欄の中に入れる（chatInput.ts）。入れられない版と、開いたあとの Mirei のシートは、画面の上の層（MireiLayer）に出す
        setMireiActive(true);
        removeLayer = addOverlayLayer("MireiAI", MireiLayer);
    },
    stop() {
        removeLayer?.();
        removeLayer = undefined;
        setMireiActive(false);
    }
});
