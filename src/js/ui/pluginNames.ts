/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// プラグインの、画面に出す日本語の名前と絵と色。
// プラグインの名前（name）は Windows 版と同じ英語のまま（設定の保存やプロファイルの同期で使うので変えない）。
// 設定の画面・ストア・検索では、ここの日本語の名前と、色の付いた小さな絵で見分けられるようにする。
// ここにないもの（あとから足したプラグインなど）は、英語の名前と決まった絵で出す。

import type { IconName } from "./icons";

export interface PluginLook {
    /** 画面に出す日本語の名前 */
    title: string;
    icon: IconName;
    /** 絵の色（#rrggbb） */
    color: string;
}

const PINK = "#f47fb2";
const BLUE = "#29b6f6";
const INDIGO = "#7986cb";
const GREEN = "#43b581";
const AMBER = "#ffca28";
const ORANGE = "#ff8a65";
const PURPLE = "#ab47bc";
const TEAL = "#4db6ac";
const GRAY = "#90a4ae";

const LOOKS: Record<string, PluginLook> = {
    // Nexcord オリジナル
    MireiAI: { title: "Mirei AI", icon: "mirei", color: PINK },
    NexcordTheme: { title: "テーマ", icon: "theme", color: PURPLE },
    NexcordShield: { title: "シールド", icon: "lifebuoy", color: GREEN },
    NexcordLite: { title: "軽量モード", icon: "pulse", color: AMBER },
    NexcordNoPromos: { title: "宣伝を消す", icon: "close", color: ORANGE },
    NexcordNavigator: { title: "整理パネル", icon: "list", color: BLUE },
    NexcordTabBar: { title: "タブバー", icon: "tabServers", color: INDIGO },
    NexcordProfiles: { title: "プロファイル", icon: "profile", color: INDIGO },
    NexcordPcSync: { title: "PC と同期", icon: "link", color: TEAL },
    NexcordNotifyRules: { title: "通知のルール", icon: "activity", color: PINK },
    NexcordHub: { title: "Nexcord Hub", icon: "home", color: TEAL },
    // 毎日の便利機能
    MessageClickActions: { title: "タップで操作", icon: "chat", color: BLUE },
    BetterFolders: { title: "フォルダを便利に", icon: "list", color: BLUE },
    PinDMs: { title: "DM をピン留め", icon: "chat", color: INDIGO },
    Translate: { title: "翻訳", icon: "chat", color: TEAL },
    ImageZoom: { title: "画像を拡大", icon: "photo", color: TEAL },
    ReverseImageSearch: { title: "画像で検索", icon: "search", color: TEAL },
    CallTimer: { title: "通話タイマー", icon: "activity", color: GREEN },
    QuickReply: { title: "すばやく返信", icon: "chat", color: BLUE },
    KeywordNotify: { title: "キーワード通知", icon: "search", color: ORANGE },
    Timezones: { title: "相手の時刻", icon: "activity", color: INDIGO },
    VolumeBooster: { title: "音量ブースト", icon: "pulse", color: GREEN },
    FileUpload: { title: "ファイルの送信", icon: "share", color: BLUE },
    // 見た目
    RoleColorEverywhere: { title: "ロールの色をどこでも", icon: "theme", color: PURPLE },
    BetterRoleDot: { title: "ロールの点", icon: "theme", color: PURPLE },
    ShowMeYourName: { title: "名前の出し方", icon: "profile", color: PURPLE },
    PlatformIndicators: { title: "端末の印", icon: "info", color: PURPLE },
    TypingIndicator: { title: "入力中の印", icon: "type", color: PURPLE },
    WhoReacted: { title: "リアクションした人", icon: "profile", color: PURPLE },
    Declutter: { title: "画面をすっきり", icon: "close", color: PURPLE },
    FixImagesQuality: { title: "画像を高画質で", icon: "photo", color: PURPLE },
    // プライバシー
    ClearURLs: { title: "URL の追跡を消す", icon: "link", color: GREEN },
    AnonymiseFileNames: { title: "ファイル名を匿名に", icon: "doc", color: GREEN },
    NoNitroUpsell: { title: "Nitro の宣伝を消す", icon: "close", color: GREEN },
    SilentTyping: { title: "入力中を隠す", icon: "type", color: GREEN },
    // 開発者向け
    ViewRaw: { title: "生のデータを見る", icon: "code", color: GRAY },
    PermissionsViewer: { title: "権限を見る", icon: "info", color: GRAY },
    MessageLatency: { title: "送信の遅れの印", icon: "pulse", color: GRAY },
    BotDeveloperTools: { title: "BOT 開発ツール", icon: "code", color: GRAY },
    ConsoleShortcuts: { title: "コンソールの近道", icon: "code", color: GRAY },
    BetterSessions: { title: "ログイン中の端末", icon: "gear", color: GRAY },
    // そのほか
    Signature: { title: "署名", icon: "type", color: AMBER },
    TalkInReverse: { title: "逆さ文字", icon: "reload", color: AMBER },
    Unindent: { title: "インデントを消す", icon: "code", color: AMBER },
    WriteUpperCase: { title: "文頭を大文字に", icon: "type", color: AMBER }
};

export function pluginLook(name: string): PluginLook {
    return LOOKS[name] ?? { title: name, icon: "open", color: GRAY };
}

export function pluginTitle(name: string) {
    return pluginLook(name).title;
}

/** 名前の並び（日本語の名前で並べる。Intl がなくても動くように） */
export function compareTitles(a: string, b: string) {
    const x = pluginTitle(a);
    const y = pluginTitle(b);
    try {
        return x.localeCompare(y, "ja");
    } catch {
        return x < y ? -1 : x > y ? 1 : 0;
    }
}

export const PLUGIN_LOOK_NAMES = Object.keys(LOOKS);
