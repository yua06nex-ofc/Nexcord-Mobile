/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// タブバーのタブと、どのタブを選んでいるかの決まり（画面を持たないので、テストで確かめる）。

export type TabId = "servers" | "dm" | "organize" | "mirei" | "settings";

export interface TabDef {
    id: TabId;
    label: string;
    /** ui/uiIcons.ts のアイコンの名前（Nexcord-UI-Icons のタブバーの絵） */
    icon: "tabServers" | "tabDm" | "tabOrganize" | "tabMireiAi" | "tabSettings";
    /** 読み上げ */
    a11y: string;
}

export const TABS: readonly TabDef[] = [
    { id: "servers", label: "サーバー", icon: "tabServers", a11y: "サーバーを開く" },
    { id: "dm", label: "DM", icon: "tabDm", a11y: "DM の一覧を開く" },
    { id: "organize", label: "整理", icon: "tabOrganize", a11y: "整理パネルを開く" },
    { id: "mirei", label: "Mirei", icon: "tabMireiAi", a11y: "Mirei AI を開く" },
    { id: "settings", label: "設定", icon: "tabSettings", a11y: "Discord の設定を開く。長押しで Nexcord の設定" }
];

/** 出すタブ。整理パネル・Mirei AI は、そのプラグインがオンのときだけ */
export function visibleTabs(running: { navigator: boolean; mirei: boolean; }) {
    return TABS.filter(t => (t.id !== "organize" || running.navigator) && (t.id !== "mirei" || running.mirei));
}

const isGuild = (id: string | null | undefined): id is string => typeof id === "string" && id.length > 0 && id !== "@me";

/** いま選んでいるタブ（サーバーを開いていればサーバー、そうでなければ DM） */
export function activeTab(guildId: string | null | undefined): TabId {
    return isGuild(guildId) ? "servers" : "dm";
}

/**
 * タブの並びの幅。名前の欄には幅が決まっていない（v0.0.43 の実機で、タブが 1 か所に重なった）ので、画面の幅から決める。
 * 左のアバター（約 95）と右のベル（約 70）の分を引く（v0.0.44 の実機の帯で測った幅）
 */
export function tabsWidth(screenWidth: number) {
    const width = Number.isFinite(screenWidth) && screenWidth > 0 ? screenWidth : 390;
    return Math.round(Math.max(170, Math.min(380, width - 165)));
}

/** 1 つのタブの名前の文字の大きさ（タブが狭いときは少し小さくする。「サーバー」が 1 行に入るように） */
export function tabLabelSize(tabWidth: number) {
    return tabWidth < 44 ? 9 : tabWidth < 50 ? 9.5 : 10;
}

/**
 * サーバーのタブを押したときに開くサーバー。いまサーバーを開いていれば undefined（そのまま）。
 * 最後に開いていたサーバー、なければ一覧のいちばん上
 */
export function serverTarget(current: string | null | undefined, last: string | null | undefined, first: string | null | undefined) {
    if (isGuild(current)) return undefined;
    if (isGuild(last)) return last;
    return isGuild(first) ? first : undefined;
}
