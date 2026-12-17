/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 整理パネルの画面。下からせり上がるシートに、ピン留め・未読・最近・DM・サーバー（フォルダーごと）を並べ、名前で探せる。
// 押すとそこを開き、長押しでピン留めする。画面の左の端の細いつまみから開く。

import { onSettingsChange } from "../../api/settings";
import { haptic } from "../../native/haptics";
import { openChannel, openGuild } from "../../native/navigate";
import { panelColors } from "../../theme";
import { Glyph } from "../../ui/controls";
import { COLORS, tones, withAlpha } from "../../ui/panelColors";
import { Fragment, getReact, getReactNative, h } from "../../ui/react";
import { showToast } from "../../ui/toast";
import { channelItem, dmItems, type GuildGroup, guildGroups, type NavItem, type NavSource, pinnedItems, recentItems, searchItems, unreadItems, unreadSummary } from "./data";
import { settings } from "./settings";
import { onKeysChange, pins, recents, togglePinned } from "./state";
import { discordSource, markRead } from "./stores";

export type NavFilter = "all" | "unread" | "dm" | "servers";
const FILTERS: [NavFilter, string][] = [["all", "すべて"], ["unread", "未読"], ["dm", "DM"], ["servers", "サーバー"]];

export const navigatorState = { opened: 0, jumps: 0, failed: 0 };

const useNative = { useNativeDriver: true };

// ---- 開く・閉じる ----

let sheetOpen = false;
let sheetFilter: NavFilter = "all";
let session = 0;
const sheetListeners = new Set<() => void>();

function emitSheet() {
    for (const listener of sheetListeners) {
        try { listener(); } catch { }
    }
}

export function openNavigator(filter: NavFilter = "all") {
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

function ItemIcon(props: { item: NavItem; size: number; }) {
    const { View, Text, Image } = getReactNative();
    const { item, size } = props;
    const radius = item.kind === "guild" ? Math.round(size * 0.32) : size / 2;
    if (item.icon && Image) return h(Image, { source: { uri: item.icon }, style: { width: size, height: size, borderRadius: radius, backgroundColor: COLORS.card } });
    const channel = item.kind === "channel";
    return (
        <View style={{ width: size, height: size, borderRadius: channel ? Math.round(size * 0.3) : radius, backgroundColor: channel ? tones().field : withAlpha(COLORS.accent, 0.28), alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: channel ? COLORS.muted : COLORS.text, fontSize: Math.round(size * (channel ? 0.5 : 0.42)), fontWeight: "700" }}>{item.glyph}</Text>
        </View>
    );
}

function Badge(props: { item: NavItem; }) {
    const { View, Text } = getReactNative();
    if (props.item.mentions > 0) {
        return (
            <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: COLORS.danger, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ color: "#ffffff", fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{props.item.mentions > 99 ? "99+" : props.item.mentions}</Text>
            </View>
        );
    }
    if (props.item.unread) return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.text }} />;
    return null;
}

interface RowProps { item: NavItem; onPress: () => void; onLongPress?: () => void; pinned?: boolean; indent?: boolean; right?: unknown; subtitle?: string; }

function NavRow(props: RowProps) {
    const { View, Text, Pressable } = getReactNative();
    const t = tones();
    const { item } = props;
    const subtitle = props.subtitle ?? item.subtitle;
    return h(Pressable, {
        onPress: props.onPress,
        onLongPress: props.onLongPress,
        delayLongPress: 380,
        accessibilityRole: "button",
        accessibilityLabel: `${item.title}${item.mentions ? `、メンション ${item.mentions} 件` : item.unread ? "、未読あり" : ""}`,
        accessibilityHint: props.onLongPress ? "長押しでピン留め" : undefined,
        style: ({ pressed }: { pressed: boolean; }) => ({ backgroundColor: pressed ? t.pressed : "transparent", borderRadius: 12 })
    },
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 7, paddingLeft: props.indent ? 30 : 8, paddingRight: 10, opacity: item.muted ? 0.5 : 1 }}>
        <ItemIcon item={item} size={props.indent ? 26 : 34} />
        <View style={{ flex: 1, marginLeft: 10 }}>
            <Text numberOfLines={1} style={{ color: item.unread || item.mentions ? COLORS.text : withAlpha(COLORS.text, 0.82), fontSize: props.indent ? 15 : 16, fontWeight: item.unread || item.mentions ? "700" : "500" }}>
                {item.title}
            </Text>
            {subtitle ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12, marginTop: 1 }}>{subtitle}</Text> : null}
        </View>
        {props.pinned ? <Text style={{ color: COLORS.accent, fontSize: 12, marginRight: 8 }}>★</Text> : null}
        {props.right ?? <Badge item={item} />}
    </View>);
}

function SectionTitle(props: { title: string; aside?: string; action?: { label: string; onPress: () => void; tone?: string; }; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 16, marginBottom: 4, paddingHorizontal: 8 }}>
            <Text style={{ color: COLORS.muted, fontSize: 13, fontWeight: "700", letterSpacing: 0.3 }}>{props.title}</Text>
            {props.aside ? <Text style={{ color: COLORS.muted, fontSize: 12, marginLeft: 6 }}>{props.aside}</Text> : null}
            <View style={{ flex: 1 }} />
            {props.action ? h(Pressable, { onPress: props.action.onPress, hitSlop: 8 },
                <Text style={{ color: props.action.tone ?? COLORS.accent, fontSize: 13, fontWeight: "600" }}>{props.action.label}</Text>) : null}
        </View>
    );
}

function PinTile(props: { item: NavItem; onPress: () => void; onLongPress: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    const { item } = props;
    return h(Pressable, {
        onPress: props.onPress, onLongPress: props.onLongPress, delayLongPress: 380,
        accessibilityRole: "button", accessibilityLabel: item.title, accessibilityHint: "長押しでピン留めを外す",
        style: ({ pressed }: { pressed: boolean; }) => ({ width: 72, alignItems: "center", marginRight: 6, opacity: pressed ? 0.6 : 1 })
    },
    <View>
        <ItemIcon item={item} size={48} />
        <View style={{ position: "absolute", top: -4, right: -6 }}><Badge item={item} /></View>
    </View>,
    <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 12, marginTop: 5, maxWidth: 70, textAlign: "center" }}>{item.kind === "channel" ? `#${item.title}` : item.title}</Text>);
}

function Chips(props: { value: NavFilter; onChange: (value: NavFilter) => void; unread: number; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ flexDirection: "row", marginTop: 2, marginBottom: 2 }}>
            {FILTERS.map(([value, label]) => {
                const on = props.value === value;
                return h(Pressable, {
                    key: value,
                    onPress: () => { haptic("selection"); props.onChange(value); },
                    accessibilityRole: "button", accessibilityState: { selected: on },
                    style: { marginRight: 6 }
                },
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: on ? COLORS.accent : tones().field }}>
                    <Text style={{ color: on ? "#ffffff" : COLORS.text, fontSize: 13, fontWeight: "600" }}>{label}</Text>
                    {value === "unread" && props.unread ? <Text style={{ color: on ? "#ffffff" : COLORS.muted, fontSize: 12, marginLeft: 4, fontVariant: ["tabular-nums"] }}>{props.unread > 99 ? "99+" : props.unread}</Text> : null}
                </View>);
            })}
        </View>
    );
}

function Empty(props: { text: string; }) {
    const { Text } = getReactNative();
    return <Text style={{ color: COLORS.muted, fontSize: 13, textAlign: "center", paddingVertical: 22, lineHeight: 19 }}>{props.text}</Text>;
}

function SearchBox(props: { value: string; onChange: (value: string) => void; }) {
    const { View, Text, TextInput, Pressable } = getReactNative();
    if (!TextInput) return null;
    return (
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: tones().field, borderRadius: 12, paddingHorizontal: 10, height: 40, marginBottom: 10 }}>
            <Glyph name="search" size={16} color={COLORS.muted} />
            <TextInput
                value={props.value}
                onChangeText={props.onChange}
                placeholder="サーバー・チャンネル・DM を探す"
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={{ flex: 1, color: COLORS.text, fontSize: 16, marginLeft: 7, paddingVertical: 0 }}
            />
            {props.value ? h(Pressable, { onPress: () => props.onChange(""), hitSlop: 10, accessibilityLabel: "消す" },
                <Text style={{ color: COLORS.muted, fontSize: 18, paddingHorizontal: 4 }}>×</Text>) : null}
        </View>
    );
}

// ---- 中身 ----

/** 整理パネルの中身。シートと、設定のプラグインのページの両方で使う */
export function NavigatorContent(props: { initialFilter?: NavFilter; onClose: () => void; delay?: number; }) {
    const React = getReact();
    const { View, Text } = getReactNative();
    const [filter, setFilter] = React.useState<NavFilter>(props.initialFilter ?? "all");
    const [query, setQuery] = React.useState("");
    const [expanded, setExpanded] = React.useState<string[]>([]);
    const [flash, setFlash] = React.useState("");
    const [confirmRead, setConfirmRead] = React.useState(false);
    const [, bump] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onKeysChange(bump), []);
    React.useEffect(() => {
        if (!flash) return;
        const timer = setTimeout(() => setFlash(""), 2200);
        return () => clearTimeout(timer);
    }, [flash]);
    React.useEffect(() => {
        if (!confirmRead) return;
        const timer = setTimeout(() => setConfirmRead(false), 3500);
        return () => clearTimeout(timer);
    }, [confirmRead]);

    // ストアは開いたときに 1 回だけ探す。未読などの中身は描くたびに読む
    const source = React.useRef<NavSource | null>(null);
    if (!source.current) source.current = discordSource();
    const src = source.current;
    const pinKeys = pins();
    const pinned = new Set(pinKeys);
    const summary = unreadSummary(src);

    const go = (item: NavItem) => jumpTo(item, props.onClose, props.delay);
    const pin = (item: NavItem) => {
        const added = togglePinned(item.key);
        haptic(added ? "success" : "light");
        setFlash(added ? `「${item.title}」をピン留めしました` : `「${item.title}」のピン留めを外しました`);
    };
    const row = (item: NavItem, extra: Partial<RowProps> = {}) => h(NavRow, { key: item.key, item, onPress: () => go(item), onLongPress: () => pin(item), pinned: pinned.has(item.key), ...extra });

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

    const toggleGuild = (id: string) => {
        haptic("selection");
        setExpanded(expanded.includes(id) ? expanded.filter(e => e !== id) : [...expanded, id]);
    };

    let body: unknown;
    if (query.trim()) {
        const results = searchItems(src, query, 50);
        body = results.length ? h(Fragment, null, ...results.map(item => row(item))) : <Empty text="見つかりませんでした。" />;
    } else if (filter === "unread") {
        const items = unreadItems(src, 120);
        body = h(Fragment, null,
            <SectionTitle title="未読" aside={summary.mentions ? `メンション ${summary.mentions}` : undefined}
                action={items.length ? { label: confirmRead ? "もう一度押すと既読にします" : "すべて既読にする", onPress: () => readAll(items), tone: confirmRead ? COLORS.danger : undefined } : undefined} />,
            items.length ? h(Fragment, null, ...items.map(item => row(item))) : <Empty text="未読はありません。すっきりしています。" />);
    } else if (filter === "dm") {
        const items = dmItems(src, 80);
        body = items.length ? h(Fragment, null, ...items.map(item => row(item))) : <Empty text="DM はまだありません。" />;
    } else if (filter === "servers") {
        const groups = guildGroups(src);
        body = groups.length ? h(Fragment, null, ...groups.map(group => h(GuildGroupView, { key: group.key, group, expanded, toggle: toggleGuild, row, src, go }))) : <Empty text="サーバーが見つかりませんでした。" />;
    } else {
        const pinnedList = pinnedItems(src, pinKeys);
        const unread = unreadItems(src, 5);
        const recent = recentItems(src, recents(), 10).filter(i => !pinned.has(i.key)).slice(0, 6);
        const dms = dmItems(src, 5);
        const { ScrollView } = getReactNative();
        body = h(Fragment, null,
            <SectionTitle title="ピン留め" aside={pinnedList.length ? undefined : "長押しで追加"} />,
            pinnedList.length
                ? h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, contentContainerStyle: { paddingHorizontal: 6, paddingTop: 6, paddingBottom: 2 } },
                    ...pinnedList.map(item => h(PinTile, { key: item.key, item, onPress: () => go(item), onLongPress: () => pin(item) })))
                : <Text style={{ color: COLORS.muted, fontSize: 12, paddingHorizontal: 8, lineHeight: 17 }}>よく使うチャンネル・DM・サーバーを長押しすると、ここに並びます。</Text>,
            <SectionTitle title="未読" aside={summary.unread ? `${summary.unread} 件${summary.mentions ? `・メンション ${summary.mentions}` : ""}` : undefined}
                action={summary.unread > unread.length ? { label: "すべて見る", onPress: () => setFilter("unread") } : undefined} />,
            unread.length ? h(Fragment, null, ...unread.map(item => row(item))) : <Empty text="未読はありません。" />,
            recent.length ? <SectionTitle title="最近" /> : null,
            ...recent.map(item => row(item)),
            <SectionTitle title="DM" action={{ label: "すべて見る", onPress: () => setFilter("dm") }} />,
            dms.length ? h(Fragment, null, ...dms.map(item => row(item))) : <Empty text="DM はまだありません。" />);
    }

    return (
        <View>
            <SearchBox value={query} onChange={setQuery} />
            {query.trim() ? null : <Chips value={filter} onChange={setFilter} unread={summary.unread} />}
            {flash ? (
                <View style={{ marginTop: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: tones().accentSoft }}>
                    <Text style={{ color: COLORS.text, fontSize: 13 }}>{flash}</Text>
                </View>
            ) : null}
            {body}
        </View>
    );
}

function GuildGroupView(props: { group: GuildGroup; expanded: string[]; toggle: (id: string) => void; row: (item: NavItem, extra?: Partial<RowProps>) => unknown; src: NavSource; go: (item: NavItem) => void; }) {
    const { View, Text } = getReactNative();
    const { group } = props;
    const unread = group.items.filter(i => i.unread || i.mentions).length;
    return (
        <View style={{ marginTop: group.title ? 10 : 4 }}>
            {group.title ? (
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 8, marginBottom: 2 }}>
                    <View style={{ width: 4, height: 16, borderRadius: 2, backgroundColor: group.color ?? COLORS.accent, marginRight: 8 }} />
                    <Text numberOfLines={1} style={{ flex: 1, color: COLORS.text, fontSize: 14, fontWeight: "700" }}>{group.title}</Text>
                    {unread ? <Text style={{ color: COLORS.muted, fontSize: 12 }}>{`未読 ${unread}`}</Text> : null}
                </View>
            ) : null}
            {group.items.map(item => {
                const open = props.expanded.includes(item.id);
                return (
                    <View key={item.key}>
                        {props.row(item, {
                            onPress: () => props.toggle(item.id),
                            subtitle: open ? "押すとたたみます" : undefined,
                            right: <View style={{ flexDirection: "row", alignItems: "center" }}><Badge item={item} /><Text style={{ color: COLORS.muted, fontSize: 18, marginLeft: 8, transform: [{ rotate: open ? "90deg" : "0deg" }] }}>›</Text></View>
                        })}
                        {open ? <GuildChannels guild={item} src={props.src} row={props.row} go={props.go} /> : null}
                    </View>
                );
            })}
        </View>
    );
}

function GuildChannels(props: { guild: NavItem; src: NavSource; row: (item: NavItem, extra?: Partial<RowProps>) => unknown; go: (item: NavItem) => void; }) {
    const { View, Text, Pressable } = getReactNative();
    const channels = props.src.channelsOf(props.guild.id).map(c => channelItem(props.src, c)).filter((i): i is NavItem => !!i).map(i => ({ ...i, subtitle: i.voice ? "ボイス" : undefined }));
    return (
        <View>
            {h(Pressable, { onPress: () => props.go(props.guild), style: { paddingLeft: 30, paddingVertical: 6 } },
                <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: "600" }}>サーバーを開く</Text>)}
            {channels.map(item => props.row(item, { indent: true }))}
        </View>
    );
}

// ---- シート ----

function NavigatorSheet() {
    const React = getReact();
    const { Modal, View, Text, Pressable, ScrollView, Animated, Easing, KeyboardAvoidingView, Dimensions } = getReactNative();
    const open = useSheetOpen();
    const [visible, setVisible] = React.useState(false);
    const height = Math.round((Dimensions?.get?.("window")?.height ?? 800) * 0.86);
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
            {h(Animated.View, { style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#000000", opacity: Animated.multiply(dim, 0.45) } },
                h(Pressable, { style: { flex: 1 }, onPress: closeNavigator, accessibilityLabel: "整理パネルを閉じる" }))}
            <Avoid behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
                {h(Animated.View, {
                    style: {
                        height, backgroundColor: COLORS.base, borderTopLeftRadius: 24, borderTopRightRadius: 24,
                        borderWidth: 1, borderColor: COLORS.border,
                        shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: -4 },
                        transform: [{ translateY: slide }]
                    }
                },
                <View style={{ alignItems: "center", paddingTop: 8 }}>
                    <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: COLORS.border }} />
                </View>,
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingTop: 8, paddingBottom: 8 }}>
                    <Text style={{ flex: 1, color: COLORS.text, fontSize: 20, fontWeight: "800" }}>整理</Text>
                    {h(Pressable, { onPress: closeNavigator, hitSlop: 12, accessibilityLabel: "閉じる" },
                        <Text style={{ color: COLORS.muted, fontSize: 24, paddingHorizontal: 4 }}>×</Text>)}
                </View>,
                h(ScrollView, { keyboardShouldPersistTaps: "handled", keyboardDismissMode: "on-drag", contentContainerStyle: { paddingHorizontal: 12, paddingBottom: 40 } },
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
    const { View, Text, PanResponder, Dimensions } = getReactNative();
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
                accessibilityHint: "サーバー・チャンネル・DM を開きます",
                hitSlop: { top: 10, bottom: 10, right: 16 },
                style: {
                    position: "absolute", left: 0, top, width: 12, height: 54,
                    borderTopRightRadius: 8, borderBottomRightRadius: 8,
                    backgroundColor: withAlpha(COLORS.accent, 0.82), alignItems: "center", justifyContent: "center",
                    shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 1, height: 1 }
                }
            }, <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "800", marginTop: -2 }}>›</Text>)}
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
