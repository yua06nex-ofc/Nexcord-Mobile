/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// プラグインの設定項目の表示（スイッチ・文字・数・選択）

import type { OptionDef } from "../api/options";
import type { PluginDef } from "../api/plugins";
import { getReact, getReactNative, h } from "./react";

interface Colors { border: string; accent: string; text: string; muted: string; }

function OptionRow(props: { def: OptionDef; value: unknown; onChange: (value: unknown) => void; c: Colors; }) {
    const React = getReact();
    const { View, Text, Switch, TextInput, Pressable } = getReactNative();
    const { def, c } = props;
    const [text, setText] = React.useState(String(props.value ?? ""));

    const label = (
        <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ color: c.text, fontSize: 15 }}>{def.label}</Text>
            {def.description ? <Text style={{ color: c.muted, fontSize: 12, marginTop: 2 }}>{def.description}</Text> : null}
        </View>
    );
    const rowStyle = { paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.border };

    if (def.type === "boolean") {
        return (
            <View style={{ ...rowStyle, flexDirection: "row", alignItems: "center" }}>
                {label}
                <Switch value={!!props.value} onValueChange={props.onChange} trackColor={{ true: c.accent }} />
            </View>
        );
    }
    if (def.type === "select") {
        return (
            <View style={rowStyle}>
                {label}
                <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 6 }}>
                    {def.options.map(option => h(Pressable, { key: option.value, onPress: () => props.onChange(option.value) },
                        <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 6, marginBottom: 6, borderWidth: 1, borderColor: props.value === option.value ? c.accent : c.border }}>
                            <Text style={{ color: props.value === option.value ? c.accent : c.text, fontSize: 14 }}>{option.label}</Text>
                        </View>
                    ))}
                </View>
            </View>
        );
    }
    return (
        <View style={rowStyle}>
            {label}
            {TextInput ? <TextInput
                value={text}
                multiline={def.type === "string" && !!def.multiline}
                keyboardType={def.type === "number" ? "numeric" : "default"}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={def.type === "string" ? def.placeholder : undefined}
                placeholderTextColor={c.muted}
                onChangeText={(value: string) => {
                    setText(value);
                    if (def.type === "number") {
                        const n = Number(value);
                        if (value.trim() && Number.isFinite(n)) props.onChange(n);
                    } else props.onChange(value);
                }}
                style={{ color: c.text, fontSize: 15, marginTop: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: c.border }}
            /> : <Text style={{ color: c.muted }}>{String(props.value)}</Text>}
        </View>
    );
}

/** プラグインの説明の続きと設定項目 */
export function PluginDetails(props: { plugin: PluginDef; c: Colors; }) {
    const React = getReact();
    const { View, Text } = getReactNative();
    const { plugin, c } = props;
    const options = plugin.settings;
    const [, rerender] = React.useState(0);

    return (
        <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
            {plugin.note ? <Text style={{ color: c.muted, fontSize: 12, marginBottom: 8 }}>iOS 版の違い：{plugin.note}</Text> : null}
            {options ? Object.entries(options.defs as Record<string, OptionDef>).map(([key, def]) => h(OptionRow, {
                key, def, c,
                value: (options.store as Record<string, unknown>)[key],
                onChange: (value: unknown) => {
                    (options.store as Record<string, unknown>)[key] = value;
                    rerender(n => n + 1);
                }
            })) : null}
        </View>
    );
}
