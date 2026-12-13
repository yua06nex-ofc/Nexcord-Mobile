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
                secureTextEntry={def.type === "string" && !!def.secret}
                keyboardType={def.type === "number" ? "numeric" : "default"}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={def.type === "string" ? def.placeholder : undefined}
                placeholderTextColor={c.muted}
                onChangeText={setText}
                // 1 文字ごとに保存すると重いので、入力を終えたときに保存する
                onEndEditing={() => {
                    if (def.type === "number") {
                        const n = Number(text);
                        if (text.trim() && Number.isFinite(n)) props.onChange(n);
                        else setText(String(props.value ?? ""));
                    } else if (text !== props.value) props.onChange(text);
                }}
                returnKeyType="done"
                style={{ color: c.text, fontSize: 15, marginTop: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: c.border }}
            /> : <Text style={{ color: c.muted }}>{String(props.value)}</Text>}
        </View>
    );
}

/** プラグインの設定項目（なければ何も出さない） */
export function PluginOptionList(props: { plugin: PluginDef; c: Colors; }) {
    const React = getReact();
    const { View } = getReactNative();
    const { plugin, c } = props;
    const options = plugin.settings;
    const [, rerender] = React.useState(0);
    if (!options) return null;
    return (
        <View style={{ paddingHorizontal: 16 }}>
            {Object.entries(options.defs as Record<string, OptionDef>).map(([key, def]) => h(OptionRow, {
                key, def, c,
                value: (options.store as Record<string, unknown>)[key],
                onChange: (value: unknown) => {
                    (options.store as Record<string, unknown>)[key] = value;
                    rerender(n => n + 1);
                }
            }))}
        </View>
    );
}
