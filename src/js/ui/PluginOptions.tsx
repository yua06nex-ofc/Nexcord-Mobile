/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// プラグインの設定項目の表示（スイッチ・文字・数・選択）

import type { OptionDef } from "../api/options";
import type { PluginDef } from "../api/plugins";
import { readClipboard } from "../native/modules";
import { getReact, getReactNative, h } from "./react";

/** 文字の欄は、打ち終わってこの時間がたったら保存する */
const SAVE_DELAY = 600;

/** 文字の欄の値を、保存する形にする（数は数に。読めなければ undefined） */
export function parseOptionText(def: OptionDef, text: string): unknown {
    if (def.type === "number") {
        const n = Number(text);
        if (!text.trim() || !Number.isFinite(n)) return undefined;
        const min = def.min ?? -Infinity, max = def.max ?? Infinity;
        return Math.min(max, Math.max(min, n));
    }
    return def.type === "string" && def.secret ? text.trim() : text;
}

interface Colors { border: string; accent: string; text: string; muted: string; }

function OptionRow(props: { def: OptionDef; value: unknown; onChange: (value: unknown) => void; c: Colors; }) {
    const React = getReact();
    const { View, Text, Switch, TextInput, Pressable } = getReactNative();
    const { def, c } = props;
    const [text, setText] = React.useState(String(props.value ?? ""));
    const [reveal, setReveal] = React.useState(false);
    const [saved, setSaved] = React.useState(false);
    // 打ち終わって少ししたら保存する。画面を離れるときも、まだ保存していなければ保存する
    // （入力を終える前に戻ると、前は保存されずに消えていた）
    const pending = React.useRef<{ text: string; timer: unknown; } | null>(null);
    const onChange = React.useRef(props.onChange);
    onChange.current = props.onChange;
    const flush = () => {
        const job = pending.current;
        if (!job) return;
        pending.current = null;
        clearTimeout(job.timer as number);
        const value = parseOptionText(def, job.text);
        if (value === undefined) return;
        onChange.current(value);
        setSaved(true);
    };
    const edit = (next: string) => {
        setText(next);
        setSaved(false);
        if (pending.current) clearTimeout(pending.current.timer as number);
        pending.current = { text: next, timer: setTimeout(flush, SAVE_DELAY) };
    };
    React.useEffect(() => () => flush(), []);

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
    const secret = def.type === "string" && !!def.secret;
    const link = (title: string, onPress: () => void) => h(Pressable, { onPress, hitSlop: 8, style: { marginLeft: 14 } },
        <Text style={{ color: c.accent, fontSize: 13, fontWeight: "600" }}>{title}</Text>);
    return (
        <View style={rowStyle}>
            <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                {label}
                {saved ? <Text style={{ color: c.muted, fontSize: 12 }}>保存しました</Text> : null}
            </View>
            {secret ? (
                <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 4 }}>
                    {link("貼り付け", () => { readClipboard().then(v => { if (v?.trim()) { edit(v.trim()); flush(); } }); })}
                    {text ? link(reveal ? "隠す" : "表示", () => setReveal(!reveal)) : null}
                    {text ? link("消す", () => { edit(""); flush(); }) : null}
                </View>
            ) : null}
            {TextInput ? <TextInput
                value={text}
                multiline={def.type === "string" && !!def.multiline}
                secureTextEntry={secret && !reveal}
                keyboardType={def.type === "number" ? "numeric" : "default"}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder={def.type === "string" ? def.placeholder : undefined}
                placeholderTextColor={c.muted}
                onChangeText={edit}
                onEndEditing={() => {
                    flush();
                    if (def.type === "number" && parseOptionText(def, text) === undefined) setText(String(props.value ?? ""));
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
