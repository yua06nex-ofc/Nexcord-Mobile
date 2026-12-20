/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "../../api/options";

/** 設定が変わったときに index.ts が呼んでほしい処理（読み込みが輪にならないように、ここでは名前だけ持つ） */
export const settingsHooks: { quickActionsChanged?: () => void; } = {};

export const settings = definePluginSettings({
    showHandle: {
        type: "boolean",
        label: "画面の左の端に、整理パネルのつまみを出す",
        description: "押すか右へはらうと開きます。オフでも、下のタブバーの「整理」、3 本の指で長押しして出るメニュー、ホーム画面の Discord のアイコンの長押しから開けます",
        // タブバーに「整理」ができたので、初めはつまみを出さない（v0.0.48 の実機で、左の端のつまみが邪魔だった）
        default: false
    },
    quickActions: {
        type: "boolean",
        label: "ホーム画面のアイコンの長押しに、最近のチャンネルを出す",
        description: "Discord のアイコンを長押しすると、整理パネルと、最近開いたチャンネル・DM（3 つまで）が出ます。押すとすぐそこが開きます（NexcordTweak 0.0.16 から）",
        default: true,
        onChange: () => settingsHooks.quickActionsChanged?.()
    }
});
