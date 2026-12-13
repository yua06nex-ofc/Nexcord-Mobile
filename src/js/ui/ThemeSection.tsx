/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 設定画面の「テーマ」。Windows 版の NexcordTheme の色の選び方（プリセット・カスタム・Discord のまま）と同じ。
// Discord の画面は色を描くときに一度だけ読むので、変えたら再読み込みで反映する。

import { updateSettings } from "../api/settings";
import { sendTweakCommand } from "../native/commands";
import { getNativeModule } from "../native/modules";
import { isHexColor, PRESETS, type PresetName } from "../theme/colors";
import { THEME_DEFAULTS, themeSettings, type ThemeSettings } from "../theme";
import { getReact, getReactNative, h } from "./react";

interface Colors { base: string; card: string; border: string; accent: string; text: string; muted: string; }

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

function setTheme(patch: Partial<ThemeSettings>) {
    updateSettings(s => { s.theme = { ...themeSettings(), ...patch }; });
}

function Swatch(props: { colors: string[]; size?: number; }) {
    const { View } = getReactNative();
    const size = props.size ?? 22;
    return (
        <View style={{ flexDirection: "row" }}>
            {props.colors.map((color, i) => h(View, {
                key: i,
                style: { width: size, height: size, borderRadius: size / 2, backgroundColor: color, marginLeft: i ? -size / 3 : 0, borderWidth: 2, borderColor: "rgba(255,255,255,0.15)" }
            }))}
        </View>
    );
}

function Choice(props: { label: string; colors?: string[]; selected: boolean; onPress: () => void; last?: boolean; c: Colors; }) {
    const { View, Text, Pressable } = getReactNative();
    const { c } = props;
    return (
        <Pressable onPress={props.onPress} style={({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, minHeight: 48, borderBottomWidth: props.last ? 0 : 1, borderBottomColor: c.border }}>
                {props.colors ? <View style={{ marginRight: 12 }}><Swatch colors={props.colors} /></View> : null}
                <Text style={{ flex: 1, color: c.text, fontSize: 16 }}>{props.label}</Text>
                {props.selected ? <Text style={{ color: c.accent, fontSize: 18, fontWeight: "700" }}>✓</Text> : null}
            </View>
        </Pressable>
    );
}

function HexInput(props: { label: string; value: string; onChange: (value: string) => void; c: Colors; last?: boolean; }) {
    const React = getReact();
    const { View, Text, TextInput } = getReactNative();
    const [text, setText] = React.useState(props.value);
    const { c } = props;
    const valid = isHexColor(text);
    return (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: props.last ? 0 : 1, borderBottomColor: c.border }}>
            <Swatch colors={[valid ? text : props.value]} />
            <Text style={{ flex: 1, color: c.text, fontSize: 16, marginLeft: 12 }}>{props.label}</Text>
            {TextInput ? <TextInput
                value={text}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={7}
                placeholder="#0f1530"
                placeholderTextColor={c.muted}
                onChangeText={(value: string) => {
                    setText(value);
                    if (isHexColor(value)) props.onChange(value.toLowerCase());
                }}
                style={{ color: valid ? c.text : "#f0475a", fontSize: 16, fontFamily: "Menlo", minWidth: 96, textAlign: "right", paddingVertical: 4 }}
            /> : <Text style={{ color: c.muted }}>{props.value}</Text>}
        </View>
    );
}

export function ThemeSection(props: { c: Colors; Section: (p: { title: string; children?: unknown; }) => unknown; onNotice: (text: string) => void; }) {
    const React = getReact();
    const { View, Text, Pressable } = getReactNative();
    const { c, Section } = props;
    const theme = themeSettings();
    const [changed, setChanged] = React.useState(false);

    const pick = (patch: Partial<ThemeSettings>) => {
        setTheme(patch);
        setChanged(true);
    };
    const names = Object.keys(PRESETS) as PresetName[];

    return (
        <View>
            {h(Section, { title: "テーマ" },
                ...names.map(name => h(Choice, {
                    key: name, c,
                    label: PRESETS[name].label,
                    colors: [PRESETS[name].base, PRESETS[name].accent, ...("gradient" in PRESETS[name] ? (PRESETS[name] as { gradient: readonly string[]; }).gradient : [])],
                    selected: theme.preset === name,
                    onPress: () => pick({ preset: name })
                })),
                h(Choice, { key: "custom", c, label: "自分で色を選ぶ", colors: [theme.customBase, theme.customAccent], selected: theme.preset === "custom", onPress: () => pick({ preset: "custom" }) }),
                h(Choice, { key: "discord", c, label: "Discord の色のまま", selected: theme.preset === "discord", onPress: () => pick({ preset: "discord" }), last: true })
            )}

            {theme.preset === "custom" ? h(Section, { title: "自分で選ぶ色" },
                <HexInput c={c} label="背景の色" value={theme.customBase} onChange={value => pick({ customBase: value })} />,
                <HexInput c={c} label="アクセントの色" value={theme.customAccent} onChange={value => pick({ customAccent: value })} />,
                <Pressable onPress={() => pick({ customBase: THEME_DEFAULTS.customBase, customAccent: THEME_DEFAULTS.customAccent })}>
                    <Text style={{ color: c.accent, fontSize: 15, paddingHorizontal: 16, paddingVertical: 12 }}>Nexcord の色に戻す</Text>
                </Pressable>
            ) : null}

            {changed ? (
                <Pressable onPress={() => { if (!reloadDiscord()) props.onNotice("再読み込みできませんでした。tweak が古い（0.0.14 より前）ためです。iPhone を振って復旧メニューの「再起動」を押してください。"); }}>
                    <View style={{ backgroundColor: c.accent, borderRadius: 12, paddingVertical: 12, alignItems: "center", marginTop: -8, marginBottom: 20 }}>
                        <Text style={{ color: "#ffffff", fontSize: 16, fontWeight: "700" }}>Discord を再読み込みして反映</Text>
                    </View>
                </Pressable>
            ) : null}
        </View>
    );
}

void h;
