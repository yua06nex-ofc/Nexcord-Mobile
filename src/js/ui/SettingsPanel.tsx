/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の設定画面。Windows 版の Nexcord テーマ（base #0f1530 / accent #6f86ff）に色をそろえる。

import { isRunning, startPlugin, stopPlugin, type PluginDef } from "../api/plugins";
import { getSettings, onSettingsChange, settingsStorage, updateSettings } from "../api/settings";
import { recentLogs } from "../logger";
import { countInitialized, getRegistry } from "../metro";
import { copyToClipboard } from "../native/modules";
import { plugins } from "../plugins";
import { getReact, getReactNative, h } from "./react";
import { reloadDiscord, ThemeSection } from "./ThemeSection";
import { sendTweakCommand, tweakSupports } from "../native/commands";
import { PluginOptionList } from "./PluginOptions";
import { panelColors, themeSettings } from "../theme";
import { PRESETS, type PresetName } from "../theme/colors";
import { imageActive } from "../theme/extras";
import { COLORS } from "./panelColors";
import { buildShelves } from "./storeShelves";

declare const NEXCORD_VERSION: string;

const REPO_URL = "https://github.com/yua06nex-ofc/Nexcord-Mobile";

export { COLORS };

/** 画面のほかの場所（診断など）から呼べる操作。index.ts が入れる */
export const panelActions: { showDiagnostics?: () => void; collectReport?: () => string; } = {};

function useSettingsVersion() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onSettingsChange(() => rerender()), []);
}

function Section(props: { title: string; children?: unknown; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ marginBottom: 20 }}>
            <Text style={{ color: COLORS.muted, fontSize: 12, fontWeight: "700", letterSpacing: 0.5, marginBottom: 8, marginLeft: 4 }}>
                {props.title}
            </Text>
            <View style={{ backgroundColor: COLORS.card, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, overflow: "hidden" }}>
                {props.children}
            </View>
        </View>
    );
}

function Row(props: { label: string; detail?: string; value?: string; right?: unknown; onPress?: () => void; last?: boolean; danger?: boolean; }) {
    const { View, Text, Pressable } = getReactNative();
    const content = (
        <View style={{
            flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, minHeight: 48,
            borderBottomWidth: props.last ? 0 : 1, borderBottomColor: COLORS.border
        }}>
            <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ color: props.danger ? COLORS.danger : props.onPress ? COLORS.accent : COLORS.text, fontSize: 16 }}>{props.label}</Text>
                {props.detail ? <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 2 }}>{props.detail}</Text> : null}
            </View>
            {props.value != null ? <Text style={{ color: COLORS.muted, fontSize: 15, maxWidth: "55%", textAlign: "right" }}>{props.value}</Text> : null}
            {props.right ?? null}
        </View>
    );
    if (!props.onPress) return content;
    return (
        <Pressable onPress={props.onPress} style={({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 })}>
            {content}
        </Pressable>
    );
}

function isEnabled(plugin: PluginDef) {
    return getSettings().plugins[plugin.name]?.enabled ?? !!plugin.enabledByDefault;
}

function setEnabled(plugin: PluginDef, value: boolean) {
    updateSettings(s => { s.plugins[plugin.name] = { ...s.plugins[plugin.name], enabled: value }; });
    if (value) startPlugin(plugin);
    else stopPlugin(plugin);
}

/** プラグインの一覧の 1 行。押すとそのプラグインのページを開く */
function PluginRow(props: { plugin: PluginDef; last: boolean; onOpen: () => void; }) {
    const { Switch, View, Text, Pressable } = getReactNative();
    const { plugin } = props;
    const enabled = isEnabled(plugin);
    return (
        <Pressable onPress={props.onOpen} style={({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 12, paddingVertical: 12, minHeight: 60, borderBottomWidth: props.last ? 0 : 1, borderBottomColor: COLORS.border }}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "600" }}>{plugin.name}{plugin.highRisk ? "（注意）" : ""}</Text>
                    <Text numberOfLines={2} style={{ color: COLORS.muted, fontSize: 13, marginTop: 2 }}>{plugin.description}</Text>
                    {enabled && !isRunning(plugin.name) ? <Text style={{ color: COLORS.danger, fontSize: 12, marginTop: 2 }}>動いていません（ログを確認してください）</Text> : null}
                </View>
                <Switch value={enabled} onValueChange={(v: boolean) => setEnabled(plugin, v)} trackColor={{ true: COLORS.accent }} />
                <Text style={{ color: COLORS.muted, fontSize: 22, marginLeft: 10 }}>›</Text>
            </View>
        </Pressable>
    );
}

/** プラグインごとのページ：説明・オンオフ・iOS 版での違い・設定項目 */
function PluginPage(props: { plugin: PluginDef; onBack: () => void; }) {
    const { View, Text, Pressable, Switch } = getReactNative();
    const { plugin } = props;
    const enabled = isEnabled(plugin);
    return (
        <View>
            <Pressable onPress={props.onBack} hitSlop={12}>
                <Text style={{ color: COLORS.accent, fontSize: 16, marginBottom: 12, marginLeft: 4 }}>‹ プラグインの一覧に戻る</Text>
            </Pressable>
            <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: "800", marginLeft: 4 }}>{plugin.name}</Text>
            <Text style={{ color: COLORS.muted, fontSize: 14, marginTop: 6, marginBottom: 16, marginLeft: 4 }}>{plugin.description}</Text>

            <Section title="">
                <Row label="このプラグインを使う" last right={<Switch value={enabled} onValueChange={(v: boolean) => setEnabled(plugin, v)} trackColor={{ true: COLORS.accent }} />} />
            </Section>

            {plugin.Page && enabled ? (
                <Section title="使う">
                    {h(plugin.Page, null)}
                </Section>
            ) : null}

            {plugin.settings ? (
                <Section title="設定">
                    <PluginOptionList plugin={plugin} c={COLORS} />
                    <View style={{ height: 6 }} />
                </Section>
            ) : null}

            {plugin.note ? (
                <Section title="iOS 版での違い">
                    <Text style={{ color: COLORS.muted, fontSize: 14, padding: 16 }}>{plugin.note}</Text>
                </Section>
            ) : null}
            {plugin.highRisk ? <Text style={{ color: COLORS.danger, fontSize: 13, marginLeft: 4 }}>Discord の規約上リスクの高い機能です。自分の責任で使ってください。</Text> : null}
        </View>
    );
}

function LogView() {
    const { Text, View } = getReactNative();
    const lines = recentLogs().slice(-60);
    return (
        <View style={{ padding: 12 }}>
            <Text selectable style={{ color: COLORS.muted, fontSize: 11, fontFamily: "Menlo" }}>
                {lines.length ? lines.join("\n") : "ログはありません"}
            </Text>
        </View>
    );
}

const STORE_PAGE = "__store";
const THEME_PAGE = "__theme";

/** Nexcord ストア（Windows 版のストアのタブと同じ棚の並び） */
/** 一覧に出す、いまのテーマのあらまし */
function themeSummary() {
    const t = themeSettings();
    const name = t.preset === "custom" ? "自分で選んだ色" : t.preset === "discord" ? "Discord の色のまま" : PRESETS[t.preset as PresetName]?.label ?? t.preset;
    const extra = [t.gradient ? "グラデーション" : "", imageActive(t) ? "背景の画像" : "", t.font ? "フォント" : ""].filter(Boolean).join("・");
    return extra ? `${name}（${extra}）` : name;
}

function StorePage(props: { onBack: () => void; onOpen: (name: string) => void; }) {
    const React = getReact();
    const { View, Text, Pressable, TextInput } = getReactNative();
    const [query, setQuery] = React.useState("");
    const shelves = buildShelves(plugins, query);
    const ready = plugins.length;
    const total = new Set([...shelves.flatMap(s => s.items.map(i => i.name))]).size;
    return (
        <View>
            <Pressable onPress={props.onBack} hitSlop={12}>
                <Text style={{ color: COLORS.accent, fontSize: 16, marginBottom: 12, marginLeft: 4 }}>‹ 戻る</Text>
            </Pressable>
            <Text style={{ color: COLORS.text, fontSize: 26, fontWeight: "800", marginLeft: 4 }}>Nexcord ストア</Text>
            <Text style={{ color: COLORS.muted, fontSize: 14, marginTop: 6, marginLeft: 4 }}>Nexcord チームがコードを確認したプラグインから、使いやすいものをジャンル別に集めました。スイッチひとつで追加できます。</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 6, marginBottom: 12, marginLeft: 4 }}>iOS 版で使えるもの {ready} 個。「準備中」は Windows 版から順に移植しています。</Text>
            {TextInput ? <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="ストアを検索"
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={{ color: COLORS.text, fontSize: 15, marginBottom: 16, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}
            /> : null}
            {shelves.length ? shelves.map(shelf => h(Section, { key: shelf.id, title: shelf.title },
                <Text style={{ color: COLORS.muted, fontSize: 12, paddingHorizontal: 16, paddingTop: 10 }}>{shelf.note}</Text>,
                ...shelf.items.map((item, i) => {
                    const last = i === shelf.items.length - 1;
                    if (item.kind === "plugin") return h(PluginRow, { key: item.name, plugin: item.plugin, last, onOpen: () => props.onOpen(item.name) });
                    if (item.kind === "builtIn") return h(Row, { key: item.name, label: item.name, detail: item.detail, onPress: () => props.onOpen(item.name === "NexcordTheme" ? THEME_PAGE : item.name), last });
                    return (
                        <View key={item.name} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: COLORS.border, opacity: 0.55 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: "600" }}>{item.name}</Text>
                                <Text style={{ color: COLORS.muted, fontSize: 13, marginTop: 2 }}>iOS 版は準備中です</Text>
                            </View>
                            <Text style={{ color: COLORS.muted, fontSize: 13 }}>準備中</Text>
                        </View>
                    );
                })
            )) : <Text style={{ color: COLORS.muted, marginLeft: 4 }}>「{query}」に合うものはありません（全部で {total} 個）</Text>}
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 4, marginLeft: 4 }}>ストアに並ぶのは Nexcord に同梱され、コードが確認されたプラグインだけです。外部から読み込んだコードを実行することはありません。</Text>
        </View>
    );
}

/**
 * embedded：Discord の設定の中に入れて出す（閉じるボタンは Discord の戻るボタンに任せる）。
 * そうでなければ全画面のパネル（復旧メニューから開くとき）。
 */
export function SettingsPanel(props: { onClose?: () => void; embedded?: boolean; }) {
    const React = getReact();
    const { View, Text, ScrollView, Pressable, Switch, Linking } = getReactNative();
    useSettingsVersion();
    Object.assign(COLORS, panelColors());
    const [showLogs, setShowLogs] = React.useState(false);
    const [notice, setNotice] = React.useState("");
    const [page, setPage] = React.useState<string | null>(null);
    const openedPlugin = page ? plugins.find(p => p.name === page) : undefined;
    const storeOpen = page === STORE_PAGE;
    const themeOpen = page === THEME_PAGE;
    // ストアから開いたプラグインのページは、戻るとストアに戻る
    const [fromStore, setFromStore] = React.useState(false);

    const native = (globalThis as { __NEXCORD_NATIVE__?: Record<string, unknown>; }).__NEXCORD_NATIVE__;
    const registry = getRegistry();
    const settings = getSettings();

    const copyReport = () => {
        const report = panelActions.collectReport?.() ?? "";
        setNotice(copyToClipboard(report) ? `診断をコピーしました（${report.length} 文字）` : "コピーできませんでした");
    };

    // Discord の設定の中では、見出しも一緒にスクロールさせる（Discord の上の帯と重ならないように）
    const header = (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: props.embedded ? 4 : 20, paddingTop: props.embedded ? 4 : 20, paddingBottom: props.embedded ? 20 : 12 }}>
            <View style={{ flex: 1 }}>
                <Text style={{ color: COLORS.text, fontSize: 28, fontWeight: "800" }}>Nexcord</Text>
                <Text style={{ color: COLORS.muted, fontSize: 13 }}>Nexcord Mobile {NEXCORD_VERSION}</Text>
            </View>
            {props.onClose && !props.embedded
                ? <Pressable onPress={props.onClose} hitSlop={12} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: COLORS.card }}>
                    <Text style={{ color: COLORS.accent, fontSize: 15, fontWeight: "700" }}>閉じる</Text>
                </Pressable>
                : null}
        </View>
    );

    return (
        <View style={{ flex: 1, backgroundColor: COLORS.base }}>
            {props.embedded ? null : header}

            <ScrollView key={page ?? "main"} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
                {props.embedded ? header : null}
                {notice ? <Text style={{ color: COLORS.accent, marginBottom: 12, marginLeft: 4 }}>{notice}</Text> : null}

                {openedPlugin ? <PluginPage plugin={openedPlugin} onBack={() => setPage(fromStore ? STORE_PAGE : null)} /> : null}
                {storeOpen ? <StorePage onBack={() => { setFromStore(false); setPage(null); }} onOpen={name => { setFromStore(true); setPage(name); }} /> : null}
                {themeOpen ? (
                    <View>
                        <Pressable onPress={() => setPage(fromStore ? STORE_PAGE : null)} hitSlop={12}>
                            <Text style={{ color: COLORS.accent, fontSize: 16, marginBottom: 12, marginLeft: 4 }}>‹ 戻る</Text>
                        </Pressable>
                        <Text style={{ color: COLORS.text, fontSize: 26, fontWeight: "800", marginLeft: 4 }}>Nexcord テーマ</Text>
                        <Text style={{ color: COLORS.muted, fontSize: 14, marginTop: 6, marginBottom: 16, marginLeft: 4 }}>好きな色・グラデーション・背景の画像・フォントで、Discord を Nexcord らしくします。Windows 版の NexcordTheme と同じ設定です。</Text>
                        <ThemeSection c={COLORS} Section={Section} onNotice={setNotice} />
                    </View>
                ) : null}
                {openedPlugin || storeOpen || themeOpen ? null : <View>

                {plugins.some(p => p.Page && isEnabled(p)) ? (
                    <Section title="すぐ使う">
                        {plugins.filter(p => p.Page && isEnabled(p)).map((p, i, list) => h(Row, { key: p.name, label: p.name === "MireiAI" ? "Mirei AI を開く" : `${p.name} を開く`, onPress: () => setPage(p.name), last: i === list.length - 1 }))}
                    </Section>
                ) : null}

                <Section title="">
                    <Row label="Nexcord テーマ" detail={themeSummary()} onPress={() => { setFromStore(false); setPage(THEME_PAGE); }} />
                    <Row label="Nexcord ストア" detail="ジャンル別に並んだプラグインを、スイッチひとつで追加できます。" onPress={() => { setFromStore(false); setPage(STORE_PAGE); }} last />
                </Section>

                <Section title={`プラグイン（${plugins.filter(isEnabled).length} / ${plugins.length} 個がオン）`}>
                    {plugins.length
                        ? plugins.map((p, i) => h(PluginRow, { key: p.name, plugin: p, last: i === plugins.length - 1, onOpen: () => setPage(p.name) }))
                        : <Row label="まだありません" detail="Windows 版のプラグインを順に移植しています。" last />}
                </Section>

                <Section title="Nexcord の設定">
                    <Row
                        label="起動アニメーションを表示する"
                        detail="Discord を起動したときに、Nexcord の起動アニメーションと読み込みの状況を表示します。「視差効果を減らす」がオンのときは表示しません。次の起動から反映されます。"
                        right={<Switch
                            value={settings.startupAnimation}
                            onValueChange={(v: boolean) => updateSettings(s => { s.startupAnimation = v; })}
                            trackColor={{ true: COLORS.accent }}
                        />}
                    />
                    <Row
                        label="Discord の設定に Nexcord を表示"
                        detail="Discord の「設定」の一覧のいちばん上に「Nexcord」の項目を出します。Discord の設定画面がおかしくなったときはオフにしてください。次の起動から反映されます。"
                        right={<Switch
                            value={settings.settingsEntry}
                            onValueChange={(v: boolean) => updateSettings(s => { s.settingsEntry = v; })}
                            trackColor={{ true: COLORS.accent }}
                        />}
                    />
                    <Row
                        label="Discord を再読み込み"
                        detail="「次の起動から反映」の設定を、アプリを閉じずに反映します。"
                        onPress={() => { if (!reloadDiscord()) setNotice("再読み込みできませんでした。tweak が古い（0.0.14 より前）ためです。iPhone を振って復旧メニューの「再起動」を押してください。"); }}
                    />
                    <Row
                        label="更新後に診断を表示"
                        detail="新しい nexcord.js で最初に起動したとき、診断を表示します。"
                        last
                        right={<Switch
                            value={settings.showDiagnosticsOnUpdate}
                            onValueChange={(v: boolean) => updateSettings(s => { s.showDiagnosticsOnUpdate = v; })}
                            trackColor={{ true: COLORS.accent }}
                        />}
                    />
                </Section>

                <Section title="状態">
                    <Row label="Nexcord" value={NEXCORD_VERSION} />
                    <Row label="NexcordTweak" value={String(native?.tweakVersion ?? "なし")} />
                    <Row label="読み込み方式" value={String(native?.loadPath ?? "-")} />
                    <Row label="nexcord.js の取得元" value={String(native?.bundleSource ?? "-")} />
                    <Row label="Discord のモジュール" value={registry ? `${registry.size} 個（初期化済み ${countInitialized()}）` : "見つからない"} />
                    <Row label="設定の保存先" value={settingsStorage() === "SettingsManager" ? "iPhone 本体" : "保存されません"} last />
                </Section>

                <Section title="開発者向け">
                    <Row label="診断を表示" onPress={() => {
                        if (!props.onClose) return panelActions.showDiagnostics?.();
                        props.onClose();
                        // 画面が閉じきる前にアラートを出すと iOS が表示を断るので、少し待つ
                        const timer = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; }).setTimeout;
                        if (timer) timer(() => panelActions.showDiagnostics?.(), 700);
                        else panelActions.showDiagnostics?.();
                    }} />
                    <Row label="診断の詳細をコピー" onPress={copyReport} />
                    {tweakSupports("menu") ? <Row label="復旧メニューを開く" detail="振ったり 3 本指で長押ししたりしなくても開けます。" onPress={() => sendTweakCommand("menu")} /> : null}
                    <Row label={showLogs ? "ログを隠す" : "ログを見る"} onPress={() => setShowLogs(!showLogs)} last={!showLogs} />
                    {showLogs ? <LogView /> : null}
                </Section>

                <Section title="情報">
                    <Row label="ソースコード（GitHub）" detail="GPL-3.0-or-later" onPress={() => Linking?.openURL?.(REPO_URL)} last />
                </Section>

                <Text style={{ color: COLORS.muted, fontSize: 12, textAlign: "center", marginTop: 8 }}>
                    iPhone を振るか、3 本の指で画面を長押しすると、いつでも復旧メニューを開けます。{"\n"}この画面は Discord の「設定」と復旧メニューのどちらからでも開けます。
                </Text>
                </View>}
            </ScrollView>
        </View>
    );
}

// h を JSX が使う（tsconfig の jsxFactory）
void h;
