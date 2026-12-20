/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord のタブバー（iOS 版だけ）。Discord 357 の画面の下の帯（あなたの帯：modules/main_tabs_v2/native/you_bar）を、
// Liquid Glass のタブバーにする。
//
// 帯の枠・アバター（押すと「あなた」の画面）・ベル（押すと通知）は Discord のものをそのまま使う。
// 「あなた」の画面は帯の中の画面の重なり（YouBarStackNavigator）から出るので、帯ごと置き換えると動かなくなるため。
//   - 名前と状態の欄（YouBarName）→ Nexcord のタブ（サーバー・DM・整理パネル・Mirei AI）
//   - 名前の飾り（YouBarNameplate）→ 出さない
//   - ベル（YouBarNotificationsButton）→ 押せるまま、絵を Nexcord の通知のアイコンにする
//   - 帯の地（YouBarBackground）→ Liquid Glass
// 元の部品は必ず呼んでから、描いたものを差し替える（ui/wrapPart.ts）。Discord の部品の形は Hermes のバイトコードで読めないので、
// 包めたかどうかと、元の部品の描いたものの形を診断に出す。

import { definePluginSettings } from "../../api/options";
import { definePlugin, isRunning } from "../../api/plugins";
import { log } from "../../logger";
import { byStoreName, find, nameOf, waitForFilePath } from "../../metro";
import { haptic } from "../../native/haptics";
import { learnSettingsModule, openDirectMessages, openDiscordSettings, openGuild, settingsOpenReport } from "../../native/navigate";
import { panelColors, solidPalette } from "../../theme";
import { blend } from "../../theme/colors";
import { Icon } from "../../ui/icons";
import { LiquidGlass } from "../../ui/LiquidGlass";
import { getBoundary, openSettings } from "../../ui/overlay";
import { COLORS, withAlpha } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { wrapExports } from "../../ui/wrapPart";
import { openMireiBar } from "../mireiAI/ui";
import { openNavigator } from "../nexcordNavigator";
import { discordSource } from "../nexcordNavigator/stores";
import { activeTab, serverTarget, type TabDef, type TabId, tabLabelSize, tabsWidth, visibleTabs } from "./tabs";

const NAME = "NexcordTabBar";
const YOU_BAR = "modules/main_tabs_v2/native/you_bar/";

export const tabBarState = {
    /** 包めた部品（ファイル：書き出し（形）） */
    parts: [] as string[],
    /** 包めなかった部品 */
    missed: [] as string[],
    /** 元の部品の描いたものの形（はじめの 1 回） */
    shapes: [] as string[],
    renders: 0,
    presses: 0,
    failed: 0,
    last: ""
};

export function tabBarReport() {
    return `包んだ ${tabBarState.parts.join(" / ") || "まだ"}・包めない ${tabBarState.missed.join(" / ") || "なし"}・描いた ${tabBarState.renders} 回・押した ${tabBarState.presses} 回・開けなかった ${tabBarState.failed} 回・最後 ${tabBarState.last || "-"}\n    設定を開く：${settingsOpenReport()}\n    元の形：${tabBarState.shapes.join(" / ") || "まだ"}`;
}

const settings = definePluginSettings({
    showLabels: {
        type: "boolean",
        label: "タブの名前を出す",
        description: "アイコンの下に「サーバー」「DM」などの名前を出します",
        default: true
    },
    glassBar: {
        type: "boolean",
        label: "帯を Liquid Glass にする",
        description: "下の帯の地をガラスにします（NexcordTweak 0.0.19 からは iOS 26 の本物の Liquid Glass）",
        default: true
    }
});

let active = false;

// ---- Discord のストア ----

type Store = Record<string, any> | undefined;
let guildStore: Store;

function selectedGuildStore(): Store {
    if (guildStore) return guildStore;
    try {
        guildStore = find(byStoreName("SelectedGuildStore")) as Store;
    } catch { }
    return guildStore;
}

function call(target: Store, name: string): unknown {
    try {
        const fn = target?.[name];
        return typeof fn === "function" ? fn.call(target) : undefined;
    } catch {
        return undefined;
    }
}

const asId = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/** いま開いているサーバー（DM なら undefined）。変わったら描き直す */
function useSelectedGuildId() {
    const React = getReact();
    const [, bump] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        const store = selectedGuildStore();
        if (typeof store?.addChangeListener !== "function") return undefined;
        store.addChangeListener(bump);
        return () => { try { store.removeChangeListener?.(bump); } catch { } };
    }, []);
    return asId(call(selectedGuildStore(), "getGuildId"));
}

// ---- タブを押したとき ----

function pressTab(id: TabId) {
    tabBarState.presses++;
    tabBarState.last = id;
    haptic("selection");
    let ok = true;
    switch (id) {
        case "servers": {
            const store = selectedGuildStore();
            const current = asId(call(store, "getGuildId"));
            const first = (() => {
                try { return discordSource().guilds()[0]?.id; } catch { return undefined; }
            })();
            const target = serverTarget(current, asId(call(store, "getLastSelectedGuildId")), first);
            if (target) ok = openGuild(target);
            else if (!current) ok = false;
            break;
        }
        case "dm":
            ok = openDirectMessages();
            break;
        case "organize":
            openNavigator();
            break;
        case "mirei":
            openMireiBar();
            break;
        case "settings":
            // Discord の設定画面を開く。Nexcord の設定には切り替えない（v0.0.51 では切り替わり、Discord の設定が開けなかった）。
            // Nexcord の設定は長押しで開く
            if (!openDiscordSettings()) {
                tabBarState.failed++;
                showToast({ title: "Discord の設定を開けませんでした", body: "アバターを押して「あなた」の歯車から一度開くと、次からこのボタンで開けます。Nexcord の設定はこのボタンの長押しで開きます" });
            }
            return;
    }
    if (!ok) {
        tabBarState.failed++;
        showToast({ title: "開けませんでした", body: "Discord の画面を移す仕組みが見つかりませんでした。診断の「タブバー」の行を送ってください" });
    }
}

// ---- 部品 ----

function accentColor() {
    return solidPalette()?.accent ?? COLORS.accent;
}

function TabButton(props: { tab: TabDef; selected: boolean; accent: string; labels: boolean; width: number; }) {
    const { View, Text, Pressable } = getReactNative();
    const { tab, selected, accent } = props;
    const color = selected ? accent : withAlpha(COLORS.text, 0.8);
    // 選んだタブの名前は、色のついたカプセルの上でも読めるよう、アクセントを白に寄せる
    const labelColor = selected ? blend(accent, "#ffffff", 0.55) : color;
    return h(Pressable, {
        onPress: () => pressTab(tab.id),
        onLongPress: tab.id === "settings" ? () => { tabBarState.last = "settings（長押し）"; openSettings(); } : undefined,
        hitSlop: 4,
        accessibilityRole: "button",
        accessibilityLabel: tab.a11y,
        accessibilityState: { selected },
        style: ({ pressed }: { pressed: boolean; }) => ({ width: props.width, alignItems: "center", transform: [{ scale: pressed ? 0.92 : 1 }] })
    },
    <View style={{ width: Math.min(60, props.width - 4), height: props.labels ? 56 : 46, alignItems: "center", justifyContent: "center" }}>
        {selected ? <LiquidGlass radius={props.labels ? 18 : 16} accent={accent} variant="clear" sheen={false} tint={`${accent}38`} interactive /> : null}
        <Icon name={tab.icon} size={props.labels ? 25 : 27} color={color} active={selected} />
        {props.labels ? <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: labelColor, fontSize: tabLabelSize(props.width), fontWeight: selected ? "800" : "600", marginTop: 2, letterSpacing: -0.2, maxWidth: props.width - 2 }}>{tab.label}</Text> : null}
    </View>);
}

/** 名前と状態の欄の代わりに出すタブの並び */
function NexcordTabs() {
    const { View, Dimensions } = getReactNative();
    const guildId = useSelectedGuildId();
    tabBarState.renders++;
    const selected = activeTab(guildId);
    const accent = accentColor();
    const labels = settings.store.showLabels !== false;
    const tabs = visibleTabs({ navigator: isRunning("NexcordNavigator"), mirei: isRunning("MireiAI") });
    const width = tabsWidth(Dimensions?.get?.("window")?.width ?? 390);
    const each = Math.floor(width / Math.max(1, tabs.length));
    // タブの間を押しても、外側（Discord の「あなた」の画面を開く押し場所）に届かないようにする
    return h(View, {
        onStartShouldSetResponder: () => true,
        style: { width, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }
    }, ...tabs.map(tab => h(TabButton, { key: tab.id, tab, selected: tab.id === selected, accent, labels, width: each })));
}

/** ベル：押せるまま（Discord の部品をほとんど透明にして残す）、上に Nexcord の通知のアイコンを重ねる */
function BellLook(props: { original: unknown; }) {
    const { View } = getReactNative();
    return (
        <View>
            <View style={{ opacity: 0.02 }}>{props.original}</View>
            <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
                <Icon name="tabNotifications" size={24} color={withAlpha(COLORS.text, 0.85)} />
            </View>
        </View>
    );
}

// ---- 元の部品の描いたもの ----

interface ElementLike { type: unknown; props: Record<string, any>; }
function isElementLike(value: unknown): value is ElementLike {
    return !!value && typeof value === "object" && "type" in value && "props" in value && !!(value as any).props && typeof (value as any).props === "object";
}

function flattenStyle(style: unknown): Record<string, any> {
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
    return style && typeof style === "object" ? style as Record<string, any> : {};
}

function typeName(type: unknown) {
    if (typeof type === "string") return type;
    return nameOf(type) ?? (typeof type === "function" ? "無名" : String((type as any)?.$$typeof?.description ?? typeof type));
}

const described = new Set<string>();
function noteShape(label: string, out: unknown) {
    if (described.has(label)) return;
    described.add(label);
    try {
        if (!isElementLike(out)) {
            tabBarState.shapes.push(`${label}: ${out == null ? "なし" : typeof out}`);
            return;
        }
        const style = flattenStyle(out.props.style);
        const keys = Object.keys(style).slice(0, 10).map(k => typeof style[k] === "number" || typeof style[k] === "string" ? `${k}=${style[k]}` : k).join(",");
        tabBarState.shapes.push(`${label}: ${typeName(out.type)}{${keys}} props ${Object.keys(out.props).slice(0, 8).join(",")}`.slice(0, 260));
    } catch { }
}

/** 帯の角の丸み（元の箱に丸みがなければ、v0.0.42 の実機の帯に近い丸み） */
const BAR_RADIUS = 24;

/** 帯の地の濃さ。後ろのメッセージが透けて読みにくかったので、ほとんど透けない板にする（v0.0.50 の実機） */
export const BAR_ALPHA = 0.94;

/**
 * 帯の地。透けない板の上に、縁だけガラスのように光らせる（外の縁は上が明るく下が暗い 2 本、内の縁はうすい 1 本）
 */
function BarGlass(props: { radius: number; }) {
    const { View } = getReactNative();
    const accent = accentColor();
    const base = panelColors().base ?? "#1e1f22";
    const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: props.radius };
    const inner = { position: "absolute", top: 1, left: 1, right: 1, bottom: 1, borderRadius: props.radius - 1 };
    return (
        <View pointerEvents="none" style={{ ...fill, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 } }}>
            <View style={{ ...fill, overflow: "hidden" }}>
                <LiquidGlass radius={props.radius} accent={accent} variant="regular" />
                <View style={{ ...fill, backgroundColor: withAlpha(base, BAR_ALPHA) }} />
                {/* 上半分にだけ、うすい光（ガラスのつや） */}
                <View style={{ position: "absolute", top: 0, left: 0, right: 0, height: "50%", backgroundColor: withAlpha("#ffffff", 0.035) }} />
            </View>
            <View style={{ ...fill, borderWidth: 1, borderColor: withAlpha("#ffffff", 0.16), borderTopColor: withAlpha("#ffffff", 0.34), borderBottomColor: withAlpha("#000000", 0.35) }} />
            <View style={{ ...inner, borderWidth: 1, borderColor: withAlpha(accent, 0.12), borderTopColor: withAlpha("#ffffff", 0.1) }} />
        </View>
    );
}

/** アバターは帯より大きくはみ出していたので、帯の高さに収まる大きさにする */
// 0.8 でも、飾り（アバターデコレーション）の付いたアイコンが帯の上下からはみ出した（v0.0.49 の実機）
const AVATAR_SCALE = 0.68;
function fitAvatar(out: unknown) {
    const { View } = getReactNative();
    if (out == null || !View) return out;
    return h(View, { style: { transform: [{ scale: AVATAR_SCALE }] } }, out as any);
}

/** 帯の地を Liquid Glass にする。元の箱（View）の形はそのまま使い、中身と地の色だけ差し替える */
function glassBackground(out: unknown) {
    const React = getReact();
    const { View } = getReactNative();
    if (isElementLike(out) && typeof React.cloneElement === "function" && (typeof out.type === "string" || /View/.test(typeName(out.type)))) {
        const style = flattenStyle(out.props.style);
        const radius = typeof style.borderRadius === "number" && style.borderRadius > 0 ? style.borderRadius : BAR_RADIUS;
        return React.cloneElement(out as any, { style: [out.props.style, { backgroundColor: "transparent", borderRadius: radius, overflow: "hidden" }] },
            h(BarGlass, { key: "nexcord-glass", radius }));
    }
    return h(View, { pointerEvents: "none", style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } }, h(BarGlass, { radius: BAR_RADIUS }));
}

// ---- Discord の部品を包む ----

function watchPart(file: string, test: RegExp, render: (out: unknown) => unknown) {
    waitForFilePath(`${YOU_BAR}${file}.tsx`, exports => {
        try {
            const done = wrapExports(exports, test, out => {
                noteShape(file, out);
                return active ? render(out) : out;
            });
            if (done.length) tabBarState.parts.push(`${file}：${done.join(",")}`);
            else tabBarState.missed.push(`${file}（${Object.keys(exports ?? {}).slice(0, 6).join(",") || "書き出しなし"}）`);
        } catch (err) {
            tabBarState.missed.push(`${file}（エラー）`);
            log("warn", `タブバー：${file} を包めませんでした`, err);
        }
    });
}

/** 包むのは 1 回だけ（止めても包んだままにして、オフの間は元の描いたものを返す。入れ直したときに二重に包まないように） */
let watching = false;
function watchParts() {
    if (watching) return;
    watching = true;
    // 関数に分けて呼ぶ（Hermes では、ループの中で作った関数がループの変数をまとめて見ることがあるため）
    watchPart("YouBarName", /^YouBarName$/, () => h(getBoundary(), null, h(NexcordTabs, null)));
    watchPart("YouBarNameplate", /^YouBarNameplate$/, () => null);
    watchPart("YouBarNotificationsButton", /^YouBarNotificationsButton$/, out => h(getBoundary(), null, h(BellLook, { original: out })));
    watchPart("YouBarBackground", /^YouBarBackground$/, out => settings.store.glassBar === false ? out : glassBackground(out));
    watchPart("YouBarAvatar", /^YouBarAvatar$/, out => fitAvatar(out));
    // 診断用：帯のいちばん外の形（変えない）
    watchPart("YouBar", /^YouBar$/, out => out);
}

export default definePlugin({
    name: NAME,
    description: "下の帯を Liquid Glass のタブバーにします。サーバー・DM・整理パネル・Mirei AI にすぐ移れます。アバターを押すと「あなた」、ベルで通知が開きます（Discord のまま）",
    note: "Discord 357 の下の帯（あなたの帯）の中身を差し替えます。iOS 26 の本物の Liquid Glass は NexcordTweak 0.0.19 から使えます",
    enabledByDefault: true,
    settings,
    start() {
        active = true;
        watchParts();
        learnSettingsModule();
    },
    stop() {
        // 包んだ部品はそのまま残し、元の描いたものを返すようにする（描いている途中に外すと、React がずれることがあるため）
        active = false;
    }
});
