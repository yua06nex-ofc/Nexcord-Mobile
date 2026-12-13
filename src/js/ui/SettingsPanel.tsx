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
import { ThemeSection } from "./ThemeSection";
import { PluginDetails } from "./PluginOptions";

declare const NEXCORD_VERSION: string;

const REPO_URL = "https://github.com/yua06nex-ofc/Nexcord-Mobile";

export const COLORS = {
    base: "#0f1530",
    card: "#18203f",
    border: "#26305a",
    accent: "#6f86ff",
    text: "#f2f3f5",
    muted: "#a3abc8",
    danger: "#f0475a"
};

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

function PluginRow(props: { plugin: PluginDef; last: boolean; }) {
    const React = getReact();
    const { Switch, View, Text, Pressable } = getReactNative();
    const { plugin } = props;
    const [open, setOpen] = React.useState(false);
    const enabled = getSettings().plugins[plugin.name]?.enabled ?? !!plugin.enabledByDefault;
    const toggle = (value: boolean) => {
        updateSettings(s => { s.plugins[plugin.name] = { ...s.plugins[plugin.name], enabled: value }; });
        if (value) startPlugin(plugin);
        else stopPlugin(plugin);
    };
    const hasDetails = !!plugin.note || !!plugin.settings;
    return (
        <View style={{ borderBottomWidth: props.last ? 0 : 1, borderBottomColor: COLORS.border }}>
            <Row
                label={plugin.name + (plugin.highRisk ? "（注意）" : "")}
                detail={plugin.description + (enabled && !isRunning(plugin.name) ? "\n動いていません（ログを確認してください）" : "")}
                last
                onPress={hasDetails ? () => setOpen(!open) : undefined}
                right={<Switch value={enabled} onValueChange={toggle} trackColor={{ true: COLORS.accent }} />}
            />
            {hasDetails && !open ? (
                <Pressable onPress={() => setOpen(true)}>
                    <Text style={{ color: COLORS.accent, fontSize: 13, paddingHorizontal: 16, paddingBottom: 10, marginTop: -6 }}>{plugin.settings ? "設定を開く" : "詳しく"}</Text>
                </Pressable>
            ) : null}
            {open ? <PluginDetails plugin={plugin} c={COLORS} /> : null}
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

/**
 * embedded：Discord の設定の中に入れて出す（閉じるボタンは Discord の戻るボタンに任せる）。
 * そうでなければ全画面のパネル（復旧メニューから開くとき）。
 */
export function SettingsPanel(props: { onClose?: () => void; embedded?: boolean; }) {
    const React = getReact();
    const { View, Text, ScrollView, Pressable, Switch, Linking } = getReactNative();
    useSettingsVersion();
    const [showLogs, setShowLogs] = React.useState(false);
    const [notice, setNotice] = React.useState("");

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

            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
                {props.embedded ? header : null}
                {notice ? <Text style={{ color: COLORS.accent, marginBottom: 12, marginLeft: 4 }}>{notice}</Text> : null}

                <ThemeSection c={COLORS} Section={Section} onNotice={setNotice} />

                <Section title="プラグイン">
                    {plugins.length
                        ? plugins.map((p, i) => h(PluginRow, { key: p.name, plugin: p, last: i === plugins.length - 1 }))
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
                    <Row label={showLogs ? "ログを隠す" : "ログを見る"} onPress={() => setShowLogs(!showLogs)} last={!showLogs} />
                    {showLogs ? <LogView /> : null}
                </Section>

                <Section title="情報">
                    <Row label="ソースコード（GitHub）" detail="GPL-3.0-or-later" onPress={() => Linking?.openURL?.(REPO_URL)} last />
                </Section>

                <Text style={{ color: COLORS.muted, fontSize: 12, textAlign: "center", marginTop: 8 }}>
                    iPhone を長めに振ると、いつでも復旧メニューを開けます。{"\n"}この画面は Discord の「設定」と復旧メニューのどちらからでも開けます。
                </Text>
            </ScrollView>
        </View>
    );
}

// h を JSX が使う（tsconfig の jsxFactory）
void h;
