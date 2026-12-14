/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 設定画面の「テーマ」。Windows 版の NexcordTheme の色の選び方（プリセット・カスタム・Discord のまま）と同じ。
// 「かんたん」（色の組み合わせを丸で選ぶ・背景の写真）と、「くわしい設定」（たたんでおく）に分ける。
// Discord の画面は色を描くときに一度だけ読むので、変えたら再読み込みで反映する。

import { updateSettings } from "../api/settings";
import { sendTweakCommand } from "../native/commands";
import { getNativeModule } from "../native/modules";
import { GRADIENT_PRESETS, type GradientPresetName, isHexColor, PRESETS, type PresetName } from "../theme/colors";
import { THEME_DEFAULTS, themeSettings, type ThemeSettings } from "../theme";
import { Cell, ChoiceChips, DisclosureCell, Group, PrimaryButton, Reveal, SwitchCell } from "./controls";
import { COLORS, tones } from "./panelColors";
import { getReact, getReactNative, h } from "./react";
import { APP_ICONS, canSetAppIcon, currentAppIcon, iconPreviewUri, setAppIcon } from "../native/appIcon";
import { BackgroundDetails, BackgroundPhotos, FontGroup, NotYetOnIOS, ShareCodeGroup } from "./ThemeExtras";

/**
 * Discord を再読み込みする。できなければ false。
 * 公開版の Discord では JS からは再読み込みできないので、tweak（0.0.14 から）に頼む。
 * 古い tweak では、Discord のネイティブの仕組みを順に試す。
 */
export function reloadDiscord() {
    if (sendTweakCommand("reload")) return true;
    for (const [name, method] of [["BundleUpdaterManager", "reload"], ["DevSettings", "reload"]] as const) {
        const mod = getNativeModule(name)?.module as Record<string, unknown> | undefined;
        const fn = mod?.[method];
        if (typeof fn !== "function") continue;
        try {
            fn.call(mod, "Nexcord の設定を反映");
            return true;
        } catch { }
    }
    return false;
}

export const RELOAD_FAILED = "再読み込みできませんでした。tweak が古い（0.0.14 より前）ためです。iPhone を振って復旧メニューの「再起動」を押してください。";

function setTheme(patch: Partial<ThemeSettings>) {
    updateSettings(s => { s.theme = { ...themeSettings(), ...patch }; });
}

/** 色の丸。theme は地の色の上にアクセントの点、stripes はグラデーションの色を縦の帯で */
function ColorDot(props: { colors: string[]; kind: "theme" | "stripes"; label: string; selected: boolean; onPress: () => void; }) {
    const { View, Text, Pressable } = getReactNative();
    const [first, second] = props.colors;
    return h(Pressable, { onPress: props.onPress, style: ({ pressed }: { pressed: boolean; }) => ({ width: "25%", alignItems: "center", marginBottom: 12, opacity: pressed ? 0.6 : 1 }) },
        <View style={{ width: 52, height: 52, borderRadius: 26, padding: 3, borderWidth: 2, borderColor: props.selected ? COLORS.accent : "transparent" }}>
            <View style={{ flex: 1, borderRadius: 22, overflow: "hidden", backgroundColor: first, alignItems: "center", justifyContent: "center", flexDirection: props.kind === "stripes" ? "row" : "column" }}>
                {props.kind === "stripes"
                    ? props.colors.filter(Boolean).map((color, i) => h(View, { key: i, style: { flex: 1, alignSelf: "stretch", backgroundColor: color } }))
                    : second ? <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: second }} /> : null}
            </View>
        </View>,
        <Text numberOfLines={1} style={{ color: props.selected ? COLORS.text : COLORS.muted, fontSize: 11, marginTop: 5, maxWidth: "92%", fontWeight: props.selected ? "600" : "400" }}>{props.label}</Text>);
}

function DotGrid(props: { children?: unknown; }) {
    const { View } = getReactNative();
    return <View style={{ flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 4, paddingTop: 14, paddingBottom: 2 }}>{props.children}</View>;
}

function HexInput(props: { key?: string | number; label: string; value: string; onChange: (value: string) => void; }) {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [text, setText] = React.useState(props.value);
    const valid = isHexColor(text);
    return (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 9, minHeight: 46 }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: valid ? text : props.value, borderWidth: 1, borderColor: tones().separator }} />
            <Text style={{ flex: 1, color: COLORS.text, fontSize: 16, marginLeft: 12 }}>{props.label}</Text>
            {TextInput ? <TextInput
                value={text}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={7}
                placeholder="#0f1530"
                placeholderTextColor={COLORS.muted}
                onChangeText={(value: string) => {
                    setText(value);
                    if (isHexColor(value)) props.onChange(value.toLowerCase());
                }}
                style={{ color: valid ? COLORS.text : COLORS.danger, fontSize: 15, fontFamily: "Menlo", minWidth: 96, textAlign: "right", paddingVertical: 4 }}
            /> : <Text style={{ color: COLORS.muted }}>{props.value}</Text>}
        </View>
    );
}

const ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
const GRADIENT_LABELS: Record<GradientPresetName, string> = {
    aurora: "Aurora", twilight: "Twilight", sakura: "Sakura", peach: "Peach", cotton: "Cotton Candy", lavender: "Lavender",
    mint: "Mint", lemon: "Lemon", sunset: "Sunset", ocean: "Ocean", neon: "Neon", berry: "Berry", fire: "Fire",
    forest: "Forest", night: "Night", rainbow: "Rainbow"
};

/** くわしい設定：グラデーション */
function GradientGroups(props: { theme: ThemeSettings; pick: (patch: Partial<ThemeSettings>) => void; }) {
    const { theme, pick } = props;
    const names = Object.keys(GRADIENT_PRESETS) as GradientPresetName[];
    // 自分で選ぶ色は [はじめ, まんなか, おわり]。まんなかは空でもよい（古い形 [はじめ, おわり] も読む）
    const saved = theme.gradientCustom;
    const custom = saved.length >= 3 ? [saved[0], saved[1], saved[2]] : [saved[0] ?? "#38c8f0", "", saved[1] ?? "#a66bff"];
    const setCustom = (index: number, value: string) => {
        const next = [...custom];
        next[index] = value;
        pick({ gradientCustom: next });
    };
    return (
        <Group title="グラデーション" footer="Discord のグラデーションテーマの仕組みを借ります。この iPhone の中だけで、アカウントの設定は変えません。">
            <SwitchCell title="背景をグラデーションにする" checked={theme.gradient} onChange={v => pick({ gradient: v })} />
            {theme.gradient ? (
                <DotGrid>
                    {names.map(name => h(ColorDot, { key: name, kind: "stripes", label: GRADIENT_LABELS[name], colors: [...GRADIENT_PRESETS[name]], selected: theme.gradientPreset === name, onPress: () => pick({ gradientPreset: name }) }))}
                    {h(ColorDot, { key: "custom", kind: "stripes", label: "自分で", colors: custom.filter(Boolean), selected: theme.gradientPreset === "custom", onPress: () => pick({ gradientPreset: "custom" }) })}
                </DotGrid>
            ) : null}
            {theme.gradient && theme.gradientPreset === "custom" ? [
                <HexInput key="a" label="はじめの色" value={custom[0]} onChange={value => setCustom(0, value)} />,
                <HexInput key="b" label="まんなかの色" value={custom[1] || "#7c8cff"} onChange={value => setCustom(1, value)} />,
                <HexInput key="c" label="おわりの色" value={custom[2]} onChange={value => setCustom(2, value)} />,
                custom[1]
                    ? <Cell key="d" title="まんなかの色を使わない（2 色にする）" tone="accent" onPress={() => setCustom(1, "")} />
                    : null
            ] : null}
            {theme.gradient ? (
                <AngleRow value={theme.gradientAngle} onChange={v => pick({ gradientAngle: v })} />
            ) : null}
        </Group>
    );
}

function AngleRow(props: { value: number; onChange: (value: number) => void; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ paddingHorizontal: 16, paddingVertical: 11 }}>
            <Text style={{ color: COLORS.text, fontSize: 16 }}>向き</Text>
            <ChoiceChips c={COLORS} options={ANGLES.map(a => ({ label: `${a}°`, value: String(a) }))} value={String(props.value)} onChange={v => props.onChange(Number(v))} />
        </View>
    );
}

/** テーマのページの中身（頭の部分は SettingsPanel が出す） */
export function ThemeSection(props: { onNotice: (text: string) => void; advancedOpen?: boolean; }) {
    const React = getReact();
    const { View } = getReactNative();
    const theme = themeSettings();
    const [changed, setChanged] = React.useState(false);
    const [advanced, setAdvanced] = React.useState(!!props.advancedOpen);

    const pick = (patch: Partial<ThemeSettings>) => {
        setTheme(patch);
        setChanged(true);
    };
    const names = Object.keys(PRESETS) as PresetName[];
    const extras = { pick, onNotice: props.onNotice };

    return (
        <View>
            {changed ? (
                <View style={{ marginBottom: 22 }}>
                    <PrimaryButton label="Discord を再読み込みして反映" onPress={() => { if (!reloadDiscord()) props.onNotice(RELOAD_FAILED); }} />
                </View>
            ) : null}

            <Group title="色の組み合わせ" footer={theme.preset === "custom" ? undefined : "選んだ色は、Discord を再読み込みすると全体に反映されます。"}>
                <DotGrid>
                    {names.map(name => h(ColorDot, {
                        key: name, kind: "theme",
                        label: PRESETS[name].label,
                        colors: [PRESETS[name].base, PRESETS[name].accent],
                        selected: theme.preset === name,
                        onPress: () => pick({ preset: name })
                    }))}
                    {h(ColorDot, { key: "custom", kind: "theme", label: "自分で", colors: [theme.customBase, theme.customAccent], selected: theme.preset === "custom", onPress: () => pick({ preset: "custom" }) })}
                    {h(ColorDot, { key: "discord", kind: "theme", label: "Discord のまま", colors: ["#313338", "#5865f2"], selected: theme.preset === "discord", onPress: () => pick({ preset: "discord" }) })}
                </DotGrid>
                {theme.preset === "custom" ? [
                    <HexInput key="base" label="背景の色" value={theme.customBase} onChange={value => pick({ customBase: value })} />,
                    <HexInput key="accent" label="アクセントの色" value={theme.customAccent} onChange={value => pick({ customAccent: value })} />,
                    <Cell key="reset" title="Nexcord の色に戻す" tone="accent" onPress={() => pick({ customBase: THEME_DEFAULTS.customBase, customAccent: THEME_DEFAULTS.customAccent })} />
                ] : null}
            </Group>

            <BackgroundPhotos {...extras} />

            <AppIconGroup onNotice={props.onNotice} />

            <Group>
                <DisclosureCell title="くわしい設定" subtitle="グラデーション・画像の調整・フォント・共有コード" open={advanced} onToggle={() => setAdvanced(!advanced)} />
            </Group>
            <Reveal open={advanced}>
                <GradientGroups theme={theme} pick={pick} />
                <BackgroundDetails {...extras} />
                <FontGroup pick={pick} />
                <ShareCodeGroup {...extras} />
                <NotYetOnIOS />
            </Reveal>
        </View>
    );
}

void h;

/** ホーム画面のアプリのアイコン（ゆづきさんの Nexcord のアイコンから選ぶ） */
function AppIconGroup(props: { onNotice: (text: string) => void; }) {
    const React = getReact();
    const { View, Text, Pressable, Image, ScrollView } = getReactNative();
    const [current, setCurrent] = React.useState(currentAppIcon());
    const [busy, setBusy] = React.useState(false);
    const usable = canSetAppIcon();
    const choose = async (id: string) => {
        if (busy || id === current) return;
        setBusy(true);
        try {
            const result = await setAppIcon(id);
            if (result.ok) setCurrent(id);
            else props.onNotice(`アイコンを替えられませんでした（${result.error || "不明なエラー"}）`);
        } finally {
            setBusy(false);
        }
    };
    const tiles = APP_ICONS.map(icon => {
        const selected = icon.id === current;
        return h(Pressable, { key: icon.id, onPress: () => usable && choose(icon.id), accessibilityLabel: icon.label, style: { alignItems: "center", marginRight: 14, opacity: usable ? 1 : 0.5 } },
            <View style={{ padding: 3, borderRadius: 19, borderWidth: 2, borderColor: selected ? icon.accent : "transparent" }}>
                {Image ? h(Image, { source: { uri: iconPreviewUri(icon.id) }, style: { width: 56, height: 56, borderRadius: 14 } }) : null}
            </View>,
            <Text style={{ color: selected ? COLORS.text : COLORS.muted, fontSize: 12, marginTop: 4, fontWeight: selected ? "600" : "400" }}>{icon.label}</Text>);
    });
    return (
        <Group title="アプリのアイコン" footer={usable ? "ホーム画面の Nexcord のアイコンを替えます。替えると iOS の確認が出ます。" : "アイコンを替えるには、新しい IPA を入れ直してください。"}>
            {ScrollView ? h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, contentContainerStyle: { paddingHorizontal: 14, paddingVertical: 12 } }, tiles) : <View style={{ flexDirection: "row", flexWrap: "wrap", padding: 12 }}>{tiles}</View>}
        </Group>
    );
}
