/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルの画面。下からせり上がるシートに、ホーム・フォルダ・未読・DM の 4 つのタブを並べ、名前で探せる。
// v0.0.34 の実機で「目当てが探しにくい・地味」と言われたので作り直した：
//   ・未読はサーバーごとのカードにまとめ、サーバーの絵で見分けられるようにする（# の四角を並べない）
//   ・検索の結果は、サーバー・チャンネル・DM に分け、チャンネルにはサーバーの絵を付ける
//   ・フォルダは、開かずに中身（サーバーの絵・未読・メンション）が分かるカードにする。自動でまとまるフォルダ
//     （メンション・未読・よく使う・通話中・ミュート中）と、自分で作るフォルダ（名前・色・アイコン）、Discord のフォルダ
//   ・フォルダを長押しすると「集める」になり、押したサーバーがそのフォルダに入る（もう一度押すと出る）
// 押すとそこを開き、チャンネル・DM・サーバーの長押しでピン留めする。画面の左の端の細いつまみから開く。

import { onSettingsChange } from "../../api/settings";
import { haptic } from "../../native/haptics";
import { openChannel, openGuild } from "../../native/navigate";
import { panelColors } from "../../theme";
import { Icon, type IconName } from "../../ui/icons";
import { COLORS, tones, withAlpha } from "../../ui/panelColors";
import { Fragment, getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import {
    autoFolders, discordFolders, dmItems, FOLDER_COLORS, FOLDER_ICONS, folderContents, type FolderIcon, guildItem, mineFolderViews, type NavFolderView, type NavItem, type NavSource,
    normalize, pinnedItems, recentItems, searchSections, unreadGroups, type UnreadGroup, unreadSummary
} from "./data";
import { settings } from "./settings";
import { createFolder, deleteFolder, folders as savedFolders, onKeysChange, pins, recents, renameSavedFolder, toggleFolderGuild, togglePinned, updateFolder, usage } from "./state";
import { discordSource, markRead } from "./stores";

export type NavFilter = "home" | "folders" | "unread" | "dm";
const TABS: [NavFilter, string][] = [["home", "ホーム"], ["folders", "フォルダ"], ["unread", "未読"], ["dm", "DM"]];

export const navigatorState = { opened: 0, jumps: 0, failed: 0 };

const useNative = { useNativeDriver: true };

// ---- 開く・閉じる ----

let sheetOpen = false;
let sheetFilter: NavFilter = "home";
let session = 0;
const sheetListeners = new Set<() => void>();

function emitSheet() {
    for (const listener of sheetListeners) {
        try { listener(); } catch { }
    }
}

export function openNavigator(filter: NavFilter = "home") {
    sheetOpen = true;
    sheetFilter = filter;
    session++;
    navigatorState.opened++;
    emitSheet();
}

export function closeNavigator() {
    sheetOpen = false;
    emitSheet();
}

function useSheetOpen() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        sheetListeners.add(rerender);
        return () => { sheetListeners.delete(rerender); };
    }, []);
    return sheetOpen;
}

/** そこを開く。先にシートを閉じてから、少し待って Discord の画面を移す（閉じる動きとぶつからないように） */
export function jumpTo(item: NavItem, close: () => void, delay = 280) {
    haptic("selection");
    close();
    setTimeout(() => {
        const ok = item.kind === "guild" ? openGuild(item.id) : openChannel(item.id, item.guildId ?? null);
        if (ok) {
            navigatorState.jumps++;
            return;
        }
        navigatorState.failed++;
        showToast({ title: "開けませんでした", body: "Discord の画面を移す仕組みが見つかりませんでした。診断の「整理パネル」の行を送ってください" });
    }, delay);
}

// ---- 小さな部品 ----

function pressedStyle(scale = 0.97) {
    return ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? scale : 1 }] });
}

/** サーバー・DM の絵。絵がなければ頭文字（サーバーは角の丸い四角、DM は丸） */
function Avatar(props: { uri?: string; glyph: string; size: number; round?: boolean; tint?: string; }) {
    const { View, Text, Image } = getReactNative();
    const { size } = props;
    const radius = props.round ? size / 2 : Math.round(size * 0.3);
    if (props.uri && Image) return h(Image, { source: { uri: props.uri }, style: { width: size, height: size, borderRadius: radius, backgroundColor: COLORS.tile } });
    return (
        <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: withAlpha(props.tint ?? COLORS.sel, 0.22), alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: COLORS.text, fontSize: Math.round(size * 0.42), fontWeight: "800" }}>{props.glyph}</Text>
        </View>
    );
}

function Badge(props: { mentions: number; unread?: boolean; }) {
    const { View, Text } = getReactNative();
    if (props.mentions > 0) {
        return (
            <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: COLORS.danger, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: COLORS.base }}>
                <Text style={{ color: "#ffffff", fontSize: 11, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{props.mentions > 99 ? "99+" : props.mentions}</Text>
            </View>
        );
    }
    if (props.unread) return <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.text, borderWidth: 2, borderColor: COLORS.base }} />;
    return null;
}

/** 見出し。右に操作を 1 つ置ける */
function Heading(props: { title: string; aside?: string; action?: { label: string; onPress: () => void; tone?: string; }; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 22, marginBottom: 9, paddingHorizontal: 4 }}>
            <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: "800", letterSpacing: -0.3 }}>{props.title}</Text>
            {props.aside ? <Text style={{ color: COLORS.muted, fontSize: 12, marginLeft: 8, marginBottom: 2 }}>{props.aside}</Text> : null}
            <View style={{ flex: 1 }} />
            {props.action ? h(Pressable, { onPress: props.action.onPress, hitSlop: 10, accessibilityRole: "button" },
                <Text style={{ color: props.action.tone ?? COLORS.sel, fontSize: 13, fontWeight: "700", marginBottom: 1 }}>{props.action.label}</Text>) : null}
        </View>
    );
}

function Card(props: { children?: unknown; style?: Record<string, unknown>; }) {
    const { View } = getReactNative();
    return <View style={{ backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: withAlpha(COLORS.text, 0.06), overflow: "hidden", ...props.style }}>{props.children}</View>;
}

function Empty(props: { text: string; }) {
    const { Text } = getReactNative();
    return <Text style={{ color: COLORS.muted, fontSize: 13, textAlign: "center", paddingVertical: 22, lineHeight: 19 }}>{props.text}</Text>;
}

/** 1 行の淡い説明 */
function Hint(props: { icon?: IconName; text: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, paddingVertical: 4 }}>
            {props.icon ? <View style={{ marginRight: 6 }}><Icon name={props.icon} size={14} color={tones().faint} /></View> : null}
            <Text style={{ flex: 1, color: tones().faint, fontSize: 12, lineHeight: 17 }}>{props.text}</Text>
        </View>
    );
}

interface RowProps { item: NavItem; onPress: () => void; onLongPress?: () => void; pinned?: boolean; /** チャンネルにサーバーの絵を付ける */ withParent?: boolean; right?: unknown; }

/** チャンネル・DM・サーバーの 1 行 */
function NavRow(props: RowProps) {
    const { View, Text, Pressable } = getReactNative();
    const t = tones();
    const { item } = props;
    const strong = item.unread || item.mentions > 0;
    const channel = item.kind === "channel";
    const subtitle = channel ? (props.withParent ? item.parentTitle : item.voice ? "ボイス" : undefined) : item.subtitle;
    let icon: unknown;
    if (channel && props.withParent) {
        icon = (
            <View>
                <Avatar uri={item.parentIcon} glyph={(item.parentTitle ?? "#").slice(0, 1)} size={36} />
                <View style={{ position: "absolute", right: -4, bottom: -4, width: 18, height: 18, borderRadius: 9, backgroundColor: COLORS.base, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: COLORS.muted, fontSize: item.voice ? 9 : 11, fontWeight: "800" }}>{item.glyph}</Text>
                </View>
            </View>
        );
    } else if (channel) {
        icon = (
            <View style={{ width: 22, alignItems: "center" }}>
                <Text style={{ color: strong ? COLORS.text : COLORS.muted, fontSize: item.voice ? 13 : 18, fontWeight: "600" }}>{item.glyph}</Text>
            </View>
        );
    } else {
        icon = <Avatar uri={item.icon} glyph={item.glyph} size={36} round={item.kind === "dm"} />;
    }
    return h(Pressable, {
        onPress: props.onPress,
        onLongPress: props.onLongPress,
        delayLongPress: 380,
        accessibilityRole: "button",
        accessibilityLabel: `${channel ? "チャンネル " : ""}${item.title}${item.parentTitle && channel ? `（${item.parentTitle}）` : ""}${item.mentions ? `、メンション ${item.mentions} 件` : item.unread ? "、未読あり" : ""}`,
        accessibilityHint: props.onLongPress ? "長押しでピン留め" : undefined,
        style: ({ pressed }: { pressed: boolean; }) => ({ backgroundColor: pressed ? t.pressed : "transparent", borderRadius: 12 })
    },
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: channel && !props.withParent ? 40 : 52, paddingHorizontal: 10, opacity: item.muted && !item.mentions ? 0.5 : 1 }}>
        {icon}
        <View style={{ flex: 1, marginLeft: 12 }}>
            <Text numberOfLines={1} style={{ color: strong ? COLORS.text : withAlpha(COLORS.text, 0.78), fontSize: 15.5, fontWeight: strong ? "700" : "500", letterSpacing: -0.2 }}>{item.title}</Text>
            {subtitle ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12, marginTop: 1 }}>{subtitle}</Text> : null}
        </View>
        {props.pinned ? <View style={{ marginRight: 8 }}><Text style={{ color: COLORS.sel, fontSize: 11 }}>★</Text></View> : null}
        {props.right ?? <Badge mentions={item.mentions} unread={item.unread} />}
    </View>);
}

/** ピン留めのタイル */
function PinTile(props: { item: NavItem; onPress: () => void; onLongPress: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    const { item } = props;
    const channel = item.kind === "channel";
    return h(Pressable, {
        onPress: props.onPress, onLongPress: props.onLongPress, delayLongPress: 380,
        accessibilityRole: "button", accessibilityLabel: item.title, accessibilityHint: "長押しでピン留めを外す",
        style: pressedStyle()
    },
    <View style={{ width: 70, alignItems: "center", marginRight: 8 }}>
        <View>
            <Avatar uri={channel ? item.parentIcon : item.icon} glyph={channel ? "#" : item.glyph} size={54} round={item.kind === "dm"} />
            {channel ? (
                <View style={{ position: "absolute", right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: COLORS.base, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: COLORS.text, fontSize: 12, fontWeight: "800" }}>{item.glyph}</Text>
                </View>
            ) : null}
            <View style={{ position: "absolute", top: -5, right: -6 }}><Badge mentions={item.mentions} unread={item.unread} /></View>
        </View>
        <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 11.5, fontWeight: "600", marginTop: 6, maxWidth: 70, textAlign: "center" }}>{item.title}</Text>
    </View>);
}

/** タブ（数を添えられる） */
function Tabs(props: { value: NavFilter; onChange: (value: NavFilter) => void; counts: Partial<Record<NavFilter, number>>; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", padding: 3, borderRadius: 12, backgroundColor: withAlpha(COLORS.text, 0.06) }}>
            {TABS.map(([value, label]) => {
                const on = props.value === value;
                const count = props.counts[value];
                return h(Pressable, {
                    key: value,
                    onPress: () => { if (!on) haptic("selection"); props.onChange(value); },
                    accessibilityRole: "tab", accessibilityState: { selected: on },
                    style: { flex: 1 }
                },
                <View style={{ height: 34, borderRadius: 9, flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: on ? COLORS.sel : "transparent" }}>
                    <Text style={{ color: on ? COLORS.onSel : COLORS.muted, fontSize: 13.5, fontWeight: on ? "800" : "600" }}>{label}</Text>
                    {count ? <Text style={{ color: on ? withAlpha(COLORS.onSel, 0.7) : tones().faint, fontSize: 11.5, fontWeight: "700", marginLeft: 4, fontVariant: ["tabular-nums"] }}>{count > 99 ? "99+" : count}</Text> : null}
                </View>);
            })}
        </View>
    );
}

function SearchBox(props: { value: string; onChange: (value: string) => void; placeholder?: string; }) {
    const { View, TextInput, Pressable } = getReactNative();
    if (!TextInput) return null;
    return (
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: withAlpha(COLORS.text, 0.07), borderRadius: 13, paddingHorizontal: 12, height: 44, marginBottom: 12 }}>
            <Icon name="search" size={18} color={COLORS.muted} />
            <TextInput
                value={props.value}
                onChangeText={props.onChange}
                placeholder={props.placeholder ?? "サーバー・チャンネル・DM を探す"}
                placeholderTextColor={withAlpha(COLORS.muted, 0.85)}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={{ flex: 1, color: COLORS.text, fontSize: 16, marginLeft: 8, paddingVertical: 0 }}
            />
            {props.value ? h(Pressable, { onPress: () => props.onChange(""), hitSlop: 10, accessibilityLabel: "検索の言葉を消す" },
                <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: withAlpha(COLORS.muted, 0.35), alignItems: "center", justifyContent: "center" }}>
                    <Icon name="close" size={11} color={COLORS.base} strokeWidth={2.4} />
                </View>) : null}
        </View>
    );
}

// ---- 未読（サーバーごとのカード） ----

function UnreadCard(props: { group: UnreadGroup; limit: number; go: (item: NavItem) => void; pin: (item: NavItem) => void; read: (group: UnreadGroup) => void; }) {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const [open, setOpen] = React.useState(false);
    const { group } = props;
    const shown = open ? group.items : group.items.slice(0, props.limit);
    const rest = group.items.length - shown.length;
    const title = group.guild?.title ?? "DM";
    return (
        <Card style={{ marginBottom: 10 }}>
            {h(Pressable, {
                onPress: group.guild ? () => props.go(group.guild!) : undefined,
                disabled: !group.guild,
                accessibilityRole: group.guild ? "button" : undefined,
                accessibilityLabel: group.guild ? `${title} を開く` : title,
                style: ({ pressed }: { pressed: boolean; }) => ({ backgroundColor: pressed ? tones().pressed : "transparent" })
            },
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingTop: 11, paddingBottom: 7 }}>
                {group.guild ? <Avatar uri={group.guild.icon} glyph={group.guild.glyph} size={30} /> : (
                    <View style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: withAlpha(COLORS.sel, 0.2), alignItems: "center", justifyContent: "center" }}>
                        <Icon name="chat" size={17} color={COLORS.sel} active />
                    </View>
                )}
                <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 15, fontWeight: "800", letterSpacing: -0.2 }}>{title}</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 11.5, marginTop: 1 }}>{`未読 ${group.items.length} 件${group.mentions ? `・メンション ${group.mentions}` : ""}`}</Text>
                </View>
                {h(Pressable, { onPress: () => props.read(group), hitSlop: 8, accessibilityRole: "button", accessibilityLabel: `${title} の未読を既読にする`, style: pressedStyle(0.94) },
                    <View style={{ height: 28, paddingHorizontal: 11, borderRadius: 14, backgroundColor: withAlpha(COLORS.text, 0.08), justifyContent: "center" }}>
                        <Text style={{ color: COLORS.text, fontSize: 12, fontWeight: "700" }}>既読</Text>
                    </View>)}
            </View>)}
            <View style={{ paddingHorizontal: 4, paddingBottom: 6 }}>
                {shown.map(item => h(NavRow, { key: item.key, item, onPress: () => props.go(item), onLongPress: () => props.pin(item) }))}
                {rest > 0 ? h(Pressable, { onPress: () => { haptic("selection"); setOpen(true); }, style: { paddingHorizontal: 12, paddingVertical: 8 } },
                    <Text style={{ color: COLORS.sel, fontSize: 13, fontWeight: "700" }}>{`ほか ${rest} 件を見る`}</Text>) : null}
            </View>
        </Card>
    );
}

// ---- フォルダ ----

/** フォルダの中のサーバーの絵を、2×2 に並べる（5 つ以上なら 4 つめに残りの数） */
function Mosaic(props: { items: NavItem[]; size: number; color: string; }) {
    const { View, Text } = getReactNative();
    const cell = Math.floor((props.size - 4) / 2);
    const shown = props.items.length > 4 ? props.items.slice(0, 3) : props.items.slice(0, 4);
    const more = props.items.length - shown.length;
    if (!props.items.length) {
        return (
            <View style={{ width: props.size, height: props.size, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", borderColor: withAlpha(props.color, 0.6), alignItems: "center", justifyContent: "center" }}>
                <Icon name="plus" size={18} color={props.color} />
            </View>
        );
    }
    return (
        <View style={{ width: props.size, height: props.size, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignContent: "space-between" }}>
            {shown.map(item => h(View, { key: item.key }, h(Avatar, { uri: item.icon, glyph: item.glyph, size: cell, tint: props.color })))}
            {more > 0 ? (
                <View style={{ width: cell, height: cell, borderRadius: Math.round(cell * 0.3), backgroundColor: withAlpha(props.color, 0.28), alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: COLORS.text, fontSize: Math.round(cell * 0.4), fontWeight: "800" }}>{`+${more}`}</Text>
                </View>
            ) : null}
        </View>
    );
}

interface FolderCardProps { folder: NavFolderView; src: NavSource; width: number; onPress: () => void; onLongPress: () => void; active?: boolean; }

/** フォルダのカード。開かずに中身（サーバーの絵・数・未読・メンション）が分かる */
function FolderCard(props: FolderCardProps) {
    const { View, Text, Pressable } = getReactNative();
    const { folder } = props;
    const contents = folderContents(props.src, folder);
    const meta = `${contents.items.length} サーバー${contents.unread ? `・未読 ${contents.unread}` : ""}`;
    return h(Pressable, {
        onPress: props.onPress, onLongPress: props.onLongPress, delayLongPress: 420,
        accessibilityRole: "button",
        accessibilityLabel: `フォルダ ${folder.name}、${meta}${contents.mentions ? `、メンション ${contents.mentions} 件` : ""}`,
        accessibilityHint: folder.kind === "mine" ? "長押しで、押したサーバーをこのフォルダに入れます" : "長押しで、この中身から自分のフォルダを作ります",
        style: pressedStyle(0.96)
    },
    <View style={{
        width: props.width, borderRadius: 18, padding: 12, marginBottom: 10,
        backgroundColor: withAlpha(folder.color, props.active ? 0.26 : 0.12),
        borderWidth: props.active ? 2 : 1, borderColor: withAlpha(folder.color, props.active ? 0.9 : 0.3)
    }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
            <Mosaic items={contents.items} size={58} color={folder.color} />
            <View style={{ flex: 1 }} />
            <View style={{ alignItems: "flex-end" }}>
                <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: withAlpha(folder.color, 0.24), alignItems: "center", justifyContent: "center" }}>
                    <Icon name={folder.icon} size={18} color={folder.color} active />
                </View>
                {contents.mentions ? <View style={{ marginTop: 6 }}><Badge mentions={contents.mentions} /></View> : null}
            </View>
        </View>
        <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 15, fontWeight: "800", marginTop: 10, letterSpacing: -0.2 }}>{folder.name}</Text>
        <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 11.5, marginTop: 2 }}>{meta}</Text>
    </View>);
}

function NewFolderCard(props: { width: number; onPress: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return h(Pressable, { onPress: props.onPress, accessibilityRole: "button", accessibilityLabel: "新しいフォルダを作る", style: pressedStyle(0.96) },
        <View style={{ width: props.width, minHeight: 128, borderRadius: 18, marginBottom: 10, borderWidth: 1.5, borderStyle: "dashed", borderColor: withAlpha(COLORS.text, 0.22), alignItems: "center", justifyContent: "center", padding: 12 }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: withAlpha(COLORS.sel, 0.18), alignItems: "center", justifyContent: "center" }}>
                <Icon name="plus" size={20} color={COLORS.sel} strokeWidth={2.2} />
            </View>
            <Text style={{ color: COLORS.text, fontSize: 13.5, fontWeight: "700", marginTop: 8 }}>新しいフォルダ</Text>
        </View>);
}

/** サーバーの絵のタイル（4 つずつ並べる）。集めているときは、入っているものに印を付ける */
function ServerTile(props: { item: NavItem; width: number; onPress: () => void; onLongPress?: () => void; mark?: "in" | "out"; color?: string; }) {
    const { View, Text, Pressable } = getReactNative();
    const { item } = props;
    const marked = props.mark === "in";
    const size = Math.min(54, props.width - 20);
    return h(Pressable, {
        onPress: props.onPress, onLongPress: props.onLongPress, delayLongPress: 380,
        accessibilityRole: "button",
        accessibilityLabel: `${item.title}${props.mark ? marked ? "、フォルダに入っています" : "、フォルダに入っていません" : ""}`,
        style: pressedStyle(0.92)
    },
    <View style={{ width: props.width, alignItems: "center", marginBottom: 12 }}>
        <View style={{ padding: 3, borderRadius: Math.round(size * 0.36), borderWidth: 2, borderColor: marked ? props.color ?? COLORS.sel : "transparent", opacity: props.mark === "out" ? 0.55 : 1 }}>
            <Avatar uri={item.icon} glyph={item.glyph} size={size} />
            <View style={{ position: "absolute", top: -4, right: -5 }}><Badge mentions={item.mentions} unread={item.unread && !item.muted} /></View>
            {marked ? (
                <View style={{ position: "absolute", right: -5, bottom: -5, width: 22, height: 22, borderRadius: 11, backgroundColor: props.color ?? COLORS.sel, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: COLORS.base }}>
                    <Icon name="check" size={12} color="#ffffff" strokeWidth={2.6} />
                </View>
            ) : null}
        </View>
        <Text numberOfLines={1} style={{ color: props.mark === "out" ? COLORS.muted : COLORS.text, fontSize: 11, fontWeight: "600", marginTop: 5, maxWidth: props.width - 6, textAlign: "center" }}>{item.title}</Text>
    </View>);
}

/** 集めているときに上に出す帯 */
function GatherBar(props: { folder: NavFolderView; count: number; onDone: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", borderRadius: 16, padding: 12, marginBottom: 12, backgroundColor: withAlpha(props.folder.color, 0.22), borderWidth: 1, borderColor: withAlpha(props.folder.color, 0.6) }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: withAlpha(props.folder.color, 0.4), alignItems: "center", justifyContent: "center" }}>
                <Icon name={props.folder.icon} size={20} color={COLORS.text} active />
            </View>
            <View style={{ flex: 1, marginLeft: 10 }}>
                <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 14.5, fontWeight: "800" }}>{`「${props.folder.name}」に集めています`}</Text>
                <Text style={{ color: withAlpha(COLORS.text, 0.75), fontSize: 12, marginTop: 2 }}>{`押すと入る・もう一度で出す（いま ${props.count}）`}</Text>
            </View>
            {h(Pressable, { onPress: props.onDone, hitSlop: 8, accessibilityRole: "button", style: pressedStyle(0.94) },
                <View style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: COLORS.sel, justifyContent: "center" }}>
                    <Text style={{ color: COLORS.onSel, fontSize: 13.5, fontWeight: "800" }}>完了</Text>
                </View>)}
        </View>
    );
}

/** フォルダのアイコンを選ぶ升（選んでいるものは塗りの絵とフォルダの色） */
function folderIconChoice(icon: FolderIcon, label: string, selected: boolean, color: string, onPress: () => void) {
    const { View, Pressable } = getReactNative();
    return h(Pressable, {
        key: icon, onPress, hitSlop: 2, style: pressedStyle(0.9),
        accessibilityRole: "button", accessibilityLabel: `アイコン ${label}`, accessibilityState: { selected }
    },
    <View style={{
        width: 42, height: 42, borderRadius: 13, marginRight: 7, marginBottom: 7, alignItems: "center", justifyContent: "center",
        backgroundColor: selected ? withAlpha(color, 0.26) : withAlpha(COLORS.text, 0.05),
        borderWidth: selected ? 1.5 : 1, borderColor: selected ? withAlpha(color, 0.85) : withAlpha(COLORS.text, 0.08)
    }}>
        <Icon name={icon} size={22} color={selected ? color : withAlpha(COLORS.text, 0.72)} active={selected} />
    </View>);
}

/** 2 列のカードの並び */
function Grid(props: { children?: unknown; }) {
    const { View } = getReactNative();
    return <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>{props.children}</View>;
}

/** フォルダの中を開いた画面（自分のフォルダなら、名前・色・アイコンを変えられる） */
function FolderDetail(props: { folder: NavFolderView; src: NavSource; width: number; back: () => void; go: (item: NavItem) => void; gather: () => void; adopt: () => void; flash: (text: string) => void; }) {
    const React = getReact();
    const { View, Text, Pressable, TextInput } = getReactNative();
    const { folder } = props;
    const mine = folder.kind === "mine";
    const [name, setName] = React.useState(folder.name);
    const [confirmDelete, setConfirmDelete] = React.useState(false);
    const contents = folderContents(props.src, folder);
    const tile = Math.floor(props.width / 4);
    const commitName = () => {
        if (name.trim() && name.trim() !== folder.name) {
            renameSavedFolder(folder.id, name);
            props.flash("名前を変えました");
        }
    };
    return (
        <View>
            {h(Pressable, { onPress: props.back, hitSlop: 10, accessibilityRole: "button", accessibilityLabel: "フォルダの一覧にもどる", style: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", paddingVertical: 4, paddingRight: 10 } },
                <Icon name="back" size={18} color={COLORS.sel} strokeWidth={2} />,
                <Text style={{ color: COLORS.sel, fontSize: 14, fontWeight: "700", marginLeft: 2 }}>フォルダ</Text>)}
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 10, marginBottom: 14 }}>
                <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: withAlpha(folder.color, 0.3), alignItems: "center", justifyContent: "center" }}>
                    <Icon name={folder.icon} size={30} color={folder.color} active />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                    {mine && TextInput ? (
                        <TextInput value={name} onChangeText={setName} onEndEditing={commitName} onSubmitEditing={commitName} returnKeyType="done" maxLength={24}
                            accessibilityLabel="フォルダの名前"
                            style={{ color: COLORS.text, fontSize: 22, fontWeight: "800", paddingVertical: 2, borderBottomWidth: 1, borderBottomColor: withAlpha(folder.color, 0.6) }} />
                    ) : <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 22, fontWeight: "800" }}>{folder.name}</Text>}
                    <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 3 }}>{folder.hint ?? `${contents.items.length} サーバー${contents.unread ? `・未読 ${contents.unread}` : ""}${folder.kind === "discord" ? "・Discord のフォルダ" : ""}`}</Text>
                </View>
            </View>

            {mine ? (
                <View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 6 }}>
                        {FOLDER_COLORS.map(color => h(Pressable, {
                            key: color, onPress: () => { haptic("selection"); updateFolder(folder.id, f => ({ ...f, color })); },
                            accessibilityRole: "button", accessibilityLabel: "フォルダの色", accessibilityState: { selected: color === folder.color }, hitSlop: 4
                        },
                        <View style={{ width: 30, height: 30, borderRadius: 15, marginRight: 9, marginBottom: 8, backgroundColor: color, borderWidth: color === folder.color ? 3 : 0, borderColor: COLORS.text }} />))}
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginBottom: 10 }}>
                        {FOLDER_ICONS.map(([icon, label]) => folderIconChoice(icon, label, folder.icon === icon, folder.color, () => {
                            haptic("selection");
                            updateFolder(folder.id, f => ({ ...f, icon }));
                        }))}
                    </View>
                </View>
            ) : null}

            <View style={{ flexDirection: "row", marginBottom: 6 }}>
                {h(Pressable, { onPress: mine ? props.gather : props.adopt, accessibilityRole: "button", style: (s: { pressed: boolean; }) => ({ flex: 1, ...pressedStyle(0.97)(s) }) },
                    <View style={{ height: 42, borderRadius: 12, backgroundColor: COLORS.sel, flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
                        <Icon name={mine ? "plus" : "copy"} size={17} color={COLORS.onSel} strokeWidth={2.2} />
                        <Text style={{ color: COLORS.onSel, fontSize: 14, fontWeight: "800", marginLeft: 6 }}>{mine ? "サーバーを集める" : "この中身で自分のフォルダを作る"}</Text>
                    </View>)}
                {mine ? h(Pressable, {
                    onPress: () => {
                        if (!confirmDelete) { haptic("light"); setConfirmDelete(true); return; }
                        deleteFolder(folder.id);
                        haptic("success");
                        props.flash(`「${folder.name}」を消しました（サーバーはそのまま）`);
                        props.back();
                    },
                    accessibilityRole: "button", style: pressedStyle(0.95)
                },
                <View style={{ height: 42, marginLeft: 8, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: withAlpha(COLORS.danger, 0.6), justifyContent: "center" }}>
                    <Text style={{ color: COLORS.danger, fontSize: 13.5, fontWeight: "700" }}>{confirmDelete ? "もう一度で消す" : "消す"}</Text>
                </View>) : null}
            </View>

            <Heading title="中のサーバー" aside={contents.items.length ? `${contents.items.length}` : undefined} />
            {contents.items.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {contents.items.map(item => h(ServerTile, {
                        key: item.key, item, width: tile, onPress: () => props.go(item),
                        onLongPress: mine ? () => { toggleFolderGuild(folder.id, item.id); haptic("light"); props.flash(`「${item.title}」をフォルダから出しました`); } : undefined
                    }))}
                </View>
            ) : <Empty text={mine ? "まだ空です。「サーバーを集める」を押してから、入れたいサーバーを押してください。" : "サーバーがありません。"} />}
            {mine && contents.items.length ? <Hint icon="info" text="サーバーを長押しすると、このフォルダから出します。" /> : null}
        </View>
    );
}

// ---- 中身 ----

/** 整理パネルの中身。シートと、設定のプラグインのページの両方で使う */
export interface NavigatorStart {
    filter?: NavFilter;
    /** 開いておくフォルダの id */
    folder?: string;
    /** 集めておく自分のフォルダの id */
    gathering?: string;
    query?: string;
}

export function NavigatorContent(props: { initialFilter?: NavFilter; start?: NavigatorStart; onClose: () => void; delay?: number; source?: NavSource; width?: number; }) {
    const React = getReact();
    const { View, Text, ScrollView, Dimensions } = getReactNative();
    const start = props.start ?? {};
    const [filter, setFilter] = React.useState<NavFilter>(start.filter ?? props.initialFilter ?? "home");
    const [query, setQuery] = React.useState(start.query ?? "");
    const [flash, setFlash] = React.useState("");
    const [confirmRead, setConfirmRead] = React.useState(false);
    const [openFolder, setOpenFolder] = React.useState<string | null>(start.folder ?? null);
    const [gathering, setGathering] = React.useState<string | null>(start.gathering ?? null);
    const [, bump] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onKeysChange(bump), []);
    React.useEffect(() => {
        if (!flash) return;
        const timer = setTimeout(() => setFlash(""), 2400);
        return () => clearTimeout(timer);
    }, [flash]);
    React.useEffect(() => {
        if (!confirmRead) return;
        const timer = setTimeout(() => setConfirmRead(false), 3500);
        return () => clearTimeout(timer);
    }, [confirmRead]);

    // ストアは開いたときに 1 回だけ探す。未読などの中身は描くたびに読む
    const source = React.useRef<NavSource | null>(null);
    if (!source.current) source.current = props.source ?? discordSource();
    const src = source.current;
    const width = props.width ?? Math.round((Dimensions?.get?.("window")?.width ?? 390) - 24);
    const half = Math.floor((width - 10) / 2);
    const tile = Math.floor(width / 4);

    const pinKeys = pins();
    const pinned = new Set(pinKeys);
    const summary = unreadSummary(src);
    const mine = mineFolderViews(savedFolders());
    const auto = autoFolders(src, usage());
    const fromDiscord = discordFolders(src);
    const allFolders = [...auto, ...mine, ...fromDiscord];
    const gatherFolder = gathering ? mine.find(f => f.id === gathering) : undefined;
    const detailFolder = openFolder ? allFolders.find(f => f.id === openFolder) : undefined;

    const go = (item: NavItem) => jumpTo(item, props.onClose, props.delay);
    const pin = (item: NavItem) => {
        const added = togglePinned(item.key);
        haptic(added ? "success" : "light");
        setFlash(added ? `「${item.title}」をピン留めしました` : `「${item.title}」のピン留めを外しました`);
    };
    const row = (item: NavItem, extra: Partial<RowProps> = {}) => h(NavRow, { key: item.key, item, onPress: () => go(item), onLongPress: () => pin(item), pinned: pinned.has(item.key), ...extra });

    const readGroup = (group: UnreadGroup) => {
        const count = markRead(group.items.filter(i => i.kind !== "guild").map(i => i.id));
        haptic("success");
        setFlash(count ? `${group.guild?.title ?? "DM"} の ${count} 件を既読にしました` : "既読にできるものがありませんでした");
        setTimeout(bump, 400);
    };
    const readAll = (items: NavItem[]) => {
        if (!confirmRead) {
            haptic("light");
            setConfirmRead(true);
            return;
        }
        setConfirmRead(false);
        const count = markRead(items.filter(i => i.kind !== "guild").map(i => i.id));
        haptic("success");
        setFlash(count ? `${count} 件を既読にしました` : "既読にできるものがありませんでした");
        setTimeout(bump, 400);
    };

    const startGather = (folder: NavFolderView) => {
        haptic("success");
        setOpenFolder(null);
        setFilter("folders");
        setGathering(folder.id);
    };
    /** 長押し：自分のフォルダなら集める。自動・Discord のフォルダなら、その中身で自分のフォルダを作って集める */
    const holdFolder = (folder: NavFolderView) => {
        if (folder.kind === "mine") return startGather(folder);
        const made = createFolder(folder.guildIds);
        updateFolder(made.id, f => ({ ...f, name: folder.name, color: folder.color }));
        setFlash(`「${folder.name}」の中身で、自分のフォルダを作りました`);
        startGather({ ...folder, id: made.id, kind: "mine" });
    };
    const newFolder = () => {
        const made = createFolder();
        haptic("success");
        setFlash(`「${made.name}」を作りました。入れたいサーバーを押してください`);
        setFilter("folders");
        setOpenFolder(null);
        setGathering(made.id);
    };
    const toggleInGather = (item: NavItem) => {
        if (!gatherFolder) return;
        const added = toggleFolderGuild(gatherFolder.id, item.id);
        haptic(added ? "light" : "selection");
    };

    const folderCard = (folder: NavFolderView, cardWidth: number) => h(FolderCard, {
        key: folder.id, folder, src, width: cardWidth,
        active: folder.id === gathering,
        onPress: () => { haptic("selection"); setGathering(null); setFilter("folders"); setOpenFolder(folder.id); },
        onLongPress: () => holdFolder(folder)
    });

    let body: unknown;
    if (filter === "folders" && gatherFolder) {
        // 集めている間は、検索欄でサーバーを絞り込む（探してすぐ入れられるように）
        const members = new Set(gatherFolder.guildIds);
        const q = normalize(query);
        const guilds = src.guilds().map(g => guildItem(src, g)).filter(item => !q || normalize(item.title).includes(q));
        body = h(Fragment, null,
            h(GatherBar, { folder: gatherFolder, count: members.size, onDone: () => { haptic("success"); setQuery(""); setGathering(null); setOpenFolder(gatherFolder.id); } }),
            guilds.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {guilds.map(item => h(ServerTile, { key: item.key, item, width: tile, mark: members.has(item.id) ? "in" : "out", color: gatherFolder.color, onPress: () => toggleInGather(item) }))}
                </View>
            ) : <Empty text="その名前のサーバーはありません。" />);
    } else if (query.trim()) {
        const sections = searchSections(src, query, 60);
        body = sections.length
            ? h(Fragment, null, ...sections.map(section => h(Fragment, { key: section.title },
                h(Heading, { title: section.title, aside: `${section.items.length}` }),
                h(Card, null, ...section.items.map(item => row(item, { withParent: true }))))))
            : <Empty text="見つかりませんでした。名前の一部でも探せます。" />;
    } else if (filter === "folders" && detailFolder) {
        body = h(FolderDetail, {
            key: detailFolder.id, folder: detailFolder, src, width, back: () => setOpenFolder(null), go,
            gather: () => startGather(detailFolder), adopt: () => holdFolder(detailFolder), flash: setFlash
        });
    } else if (filter === "folders") {
        const guilds = src.guilds().map(g => guildItem(src, g));
        body = h(Fragment, null,
            <View style={{ marginTop: 10 }}>{h(Hint, { icon: "info", text: "フォルダを長押しすると「集める」になり、押したサーバーがそのフォルダに入ります。" })}</View>,
            auto.length ? h(Heading, { title: "自動でまとまる" }) : null,
            auto.length ? h(Grid, null, ...auto.map(f => folderCard(f, half))) : null,
            h(Heading, { title: "自分のフォルダ", aside: mine.length ? `${mine.length}` : undefined }),
            h(Grid, null, ...mine.map(f => folderCard(f, half)), h(NewFolderCard, { key: "new", width: half, onPress: newFolder })),
            fromDiscord.length ? h(Heading, { title: "Discord のフォルダ" }) : null,
            fromDiscord.length ? h(Grid, null, ...fromDiscord.map(f => folderCard(f, half))) : null,
            h(Heading, { title: "すべてのサーバー", aside: `${guilds.length}` }),
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {guilds.map(item => h(ServerTile, { key: item.key, item, width: tile, onPress: () => go(item), onLongPress: () => pin(item) }))}
            </View>);
    } else if (filter === "unread") {
        const groups = unreadGroups(src);
        const items = groups.flatMap(g => g.items);
        body = h(Fragment, null,
            h(Heading, {
                title: "未読", aside: summary.unread ? `${summary.unread} 件${summary.mentions ? `・メンション ${summary.mentions}` : ""}` : undefined,
                action: items.length ? { label: confirmRead ? "もう一度で、すべて既読" : "すべて既読", onPress: () => readAll(items), tone: confirmRead ? COLORS.danger : undefined } : undefined
            }),
            groups.length ? h(Fragment, null, ...groups.map(group => h(UnreadCard, { key: group.key, group, limit: 6, go, pin, read: readGroup }))) : <Empty text="未読はありません。すっきりしています。" />);
    } else if (filter === "dm") {
        const items = dmItems(src, 80);
        body = items.length ? h(Card, { style: { marginTop: 14 } }, ...items.map(item => row(item))) : <Empty text="DM はまだありません。" />;
    } else {
        const pinnedList = pinnedItems(src, pinKeys);
        const groups = unreadGroups(src, 3);
        const recent = recentItems(src, recents(), 10).filter(i => !pinned.has(i.key)).slice(0, 8);
        const dms = dmItems(src, 4);
        const strip = [...auto.filter(f => f.id !== "auto-muted"), ...mine].slice(0, 8);
        body = h(Fragment, null,
            pinnedList.length ? h(Heading, { title: "ピン留め" }) : null,
            pinnedList.length
                ? h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, contentContainerStyle: { paddingHorizontal: 4, paddingTop: 4 } },
                    ...pinnedList.map(item => h(PinTile, { key: item.key, item, onPress: () => go(item), onLongPress: () => pin(item) })))
                : h(View, { style: { marginTop: 10 } }, h(Hint, { icon: "info", text: "チャンネル・DM・サーバーを長押しすると、ここにピン留めできます。" })),
            h(Heading, { title: "フォルダ", action: { label: "すべて", onPress: () => setFilter("folders") } }),
            h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, contentContainerStyle: { paddingRight: 4 } },
                ...strip.map(f => h(View, { key: f.id, style: { marginRight: 10 } }, folderCard(f, 156))),
                h(View, { key: "new" }, h(NewFolderCard, { width: 120, onPress: newFolder }))),
            h(Heading, {
                title: "未読", aside: summary.unread ? `${summary.unread} 件${summary.mentions ? `・メンション ${summary.mentions}` : ""}` : undefined,
                action: summary.unread ? { label: "すべて", onPress: () => setFilter("unread") } : undefined
            }),
            groups.length ? h(Fragment, null, ...groups.map(group => h(UnreadCard, { key: group.key, group, limit: 3, go, pin, read: readGroup }))) : <Empty text="未読はありません。" />,
            recent.length ? h(Heading, { title: "最近" }) : null,
            recent.length ? h(Card, null, ...recent.map(item => row(item, { withParent: true }))) : null,
            h(Heading, { title: "DM", action: { label: "すべて", onPress: () => setFilter("dm") } }),
            dms.length ? h(Card, null, ...dms.map(item => row(item))) : <Empty text="DM はまだありません。" />);
    }

    return (
        <View>
            <SearchBox value={query} onChange={setQuery} placeholder={gatherFolder && filter === "folders" ? "入れたいサーバーを探す" : undefined} />
            {query.trim() && !(gatherFolder && filter === "folders") ? null : h(Tabs, {
                value: filter,
                onChange: (value: NavFilter) => { setFilter(value); setOpenFolder(null); if (value !== "folders" && gathering) { setGathering(null); setQuery(""); } },
                counts: { unread: summary.unread, folders: mine.length || undefined }
            })}
            {flash ? (
                <View style={{ marginTop: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 11, backgroundColor: tones().accentSoft }}>
                    <Text style={{ color: COLORS.text, fontSize: 13 }}>{flash}</Text>
                </View>
            ) : null}
            <View style={{ marginTop: filter === "folders" && (gatherFolder || detailFolder) && !query.trim() ? 14 : 2 }}>{body}</View>
        </View>
    );
}

// ---- シート ----

function NavigatorSheet() {
    const React = getReact();
    const { Modal, View, Text, Pressable, ScrollView, Animated, Easing, KeyboardAvoidingView, Dimensions } = getReactNative();
    const open = useSheetOpen();
    const [visible, setVisible] = React.useState(false);
    const height = Math.round((Dimensions?.get?.("window")?.height ?? 800) * 0.88);
    const slide = React.useRef(new Animated.Value(height)).current;
    const dim = React.useRef(new Animated.Value(0)).current;

    React.useEffect(() => {
        if (open) {
            Object.assign(COLORS, panelColors());
            setVisible(true);
            slide.setValue(height);
            dim.setValue(0);
            haptic("light");
            Animated.parallel([
                Animated.spring(slide, { toValue: 0, damping: 22, stiffness: 220, mass: 0.9, ...useNative }),
                Animated.timing(dim, { toValue: 1, duration: 200, ...useNative })
            ]).start();
        } else if (visible) {
            Animated.parallel([
                Animated.timing(slide, { toValue: height, duration: 210, easing: Easing?.in?.(Easing.cubic), ...useNative }),
                Animated.timing(dim, { toValue: 0, duration: 190, ...useNative })
            ]).start(() => setVisible(false));
        }
    }, [open]);

    if (!visible) return null;
    const Avoid = KeyboardAvoidingView ?? View;
    return (
        <Modal visible transparent animationType="none" onRequestClose={closeNavigator}>
            {h(Animated.View, { style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#000000", opacity: Animated.multiply(dim, 0.5) } },
                h(Pressable, { style: { flex: 1 }, onPress: closeNavigator, accessibilityLabel: "整理パネルを閉じる" }))}
            <Avoid behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
                {h(Animated.View, {
                    style: {
                        height, backgroundColor: COLORS.base, borderTopLeftRadius: 26, borderTopRightRadius: 26,
                        borderWidth: 1, borderColor: withAlpha(COLORS.text, 0.08),
                        shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 22, shadowOffset: { width: 0, height: -6 },
                        transform: [{ translateY: slide }]
                    }
                },
                <View style={{ alignItems: "center", paddingTop: 8 }}>
                    <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: withAlpha(COLORS.text, 0.22) }} />
                </View>,
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12 }}>
                    <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: withAlpha(COLORS.sel, 0.18), alignItems: "center", justifyContent: "center", marginRight: 10 }}>
                        <Icon name="list" size={19} color={COLORS.sel} />
                    </View>
                    <Text style={{ flex: 1, color: COLORS.text, fontSize: 22, fontWeight: "800", letterSpacing: -0.4 }}>整理</Text>
                    {h(Pressable, { onPress: closeNavigator, hitSlop: 12, accessibilityRole: "button", accessibilityLabel: "閉じる", style: pressedStyle(0.92) },
                        <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: withAlpha(COLORS.text, 0.08), alignItems: "center", justifyContent: "center" }}>
                            <Icon name="close" size={14} color={COLORS.muted} strokeWidth={2.4} />
                        </View>)}
                </View>,
                h(ScrollView, { keyboardShouldPersistTaps: "handled", keyboardDismissMode: "on-drag", contentContainerStyle: { paddingHorizontal: 12, paddingBottom: 48 } },
                    h(NavigatorContent, { key: session, initialFilter: sheetFilter, onClose: closeNavigator })))}
            </Avoid>
        </Modal>
    );
}

// ---- 左の端のつまみ ----

function useKeyboardOpen() {
    const React = getReact();
    const { Keyboard } = getReactNative();
    const [open, setOpen] = React.useState(false);
    React.useEffect(() => {
        if (!Keyboard?.addListener) return;
        const subs = [
            Keyboard.addListener("keyboardWillShow", () => setOpen(true)),
            Keyboard.addListener("keyboardWillHide", () => setOpen(false))
        ];
        return () => subs.forEach((s: any) => s?.remove?.());
    }, []);
    return open;
}

function EdgeHandle() {
    const React = getReact();
    const { View, PanResponder, Dimensions } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(rerender), []);
    const keyboard = useKeyboardOpen();
    const open = useSheetOpen();
    const pan = React.useRef(PanResponder?.create?.({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e: unknown, g: any) => Math.abs(g.dx) > 4,
        onPanResponderRelease: (_e: unknown, g: any) => {
            const tap = Math.abs(g.dx) < 8 && Math.abs(g.dy) < 8;
            if (tap || g.dx > 16) openNavigator();
        }
    })).current;
    if (!settings.store.showHandle || keyboard || open) return null;
    const top = Math.round((Dimensions?.get?.("window")?.height ?? 800) * 0.42);
    return (
        <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
            {h(View, {
                ...(pan?.panHandlers ?? {}),
                accessible: true,
                accessibilityRole: "button",
                accessibilityLabel: "整理パネル",
                accessibilityHint: "サーバー・チャンネル・DM・フォルダを開きます",
                hitSlop: { top: 12, bottom: 12, right: 18 },
                style: {
                    position: "absolute", left: 0, top, width: 7, height: 58,
                    borderTopRightRadius: 6, borderBottomRightRadius: 6,
                    backgroundColor: withAlpha(COLORS.accent, 0.85),
                    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 1, height: 1 }
                }
            })}
        </View>
    );
}

/** Discord の画面の上に重ねる部品（つまみとシート） */
export function NavigatorLayer() {
    const { Animated } = getReactNative();
    if (!Animated) return null;
    Object.assign(COLORS, panelColors());
    return h(Fragment, null, h(EdgeHandle, null), h(NavigatorSheet, null));
}
