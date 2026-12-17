/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// プラグインの設定項目の表示（スイッチ・文字・数・選択・目盛り・自由な画面）。Windows 版の設定の種類と同じ

import { clampSlider, type OptionDef } from "../api/options";
import type { PluginDef } from "../api/plugins";
import { readClipboard } from "../native/modules";
import { ChoiceChips, PrimaryButton, StepSlider } from "./controls";
import { withAlpha } from "./panelColors";
import { getReact, getReactNative, h } from "./react";
import { reloadDiscord } from "./ThemeSection";

/** 文字の欄は、打ち終わってこの時間がたったら保存する */
const SAVE_DELAY = 600;

/** 文字の欄の値を、保存する形にする（数は数に。読めなければ undefined） */
export function parseOptionText(def: OptionDef, text: string): unknown {
    if (def.type === "slider") {
        const n = Number(text);
        return text.trim() && Number.isFinite(n) ? clampSlider(def, n) : undefined;
    }
    if (def.type === "number") {
        const n = Number(text);
        if (!text.trim() || !Number.isFinite(n)) return undefined;
        const min = def.min ?? -Infinity, max = def.max ?? Infinity;
        return Math.min(max, Math.max(min, n));
    }
    return def.type === "string" && def.secret ? text.trim() : text;
}

interface Colors { border: string; accent: string; text: string; muted: string; danger?: string; }

/** 入力の確かめ。正しければ null、だめならその理由 */
export function validateOption(def: OptionDef, value: unknown): string | null {
    if (def.type === "component" || !def.isValid) return null;
    try {
        const result = (def.isValid as (v: unknown) => true | string)(value);
        return result === true ? null : result || "この値は使えません";
    } catch {
        return "この値は使えません";
    }
}

function OptionRow(props: { def: OptionDef; value: unknown; onChange: (value: unknown) => void; c: Colors; first?: boolean; }) {
    const React = getReact();
    const { View, Text, Switch, TextInput, Pressable } = getReactNative();
    const { c } = props;
    const def = props.def as Exclude<OptionDef, { type: "component"; }>;
    const [error, setError] = React.useState<string | null>(null);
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
        const problem = validateOption(def, value);
        setError(problem);
        if (problem) return;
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

    const disabled = !!def.disabled?.();
    // スイッチ・選択・目盛りは、確かめてからすぐ保存する
    const pick = (value: unknown) => {
        if (disabled) return;
        const problem = validateOption(def, value);
        setError(problem);
        if (!problem) props.onChange(value);
    };
    const label = (
        <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ color: c.text, fontSize: 16 }}>{def.label}</Text>
            {def.description || def.restartNeeded
                ? <Text style={{ color: c.muted, fontSize: 13, lineHeight: 17, marginTop: 2 }}>{[def.description, def.restartNeeded ? "再起動で反映されます" : ""].filter(Boolean).join("。")}</Text>
                : null}
        </View>
    );
    const rowStyle = optionRowStyle(c, !!props.first, disabled);
    const problem = error ? <Text style={{ color: c.danger ?? "#f0475a", fontSize: 12, marginTop: 4 }}>{error}</Text> : null;

    if (def.type === "boolean") {
        return (
            <View style={rowStyle}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                    {label}
                    <Switch value={!!props.value} disabled={disabled} onValueChange={pick} trackColor={{ true: c.accent }} />
                </View>
                {problem}
            </View>
        );
    }
    if (def.type === "select") {
        return (
            <View style={rowStyle}>
                {label}
                <ChoiceChips c={c} options={def.options} value={String(props.value)} onChange={pick} disabled={disabled} />
                {problem}
            </View>
        );
    }
    if (def.type === "slider") {
        return (
            <View style={rowStyle}>
                {label}
                <StepSlider c={c} value={Number(props.value)} markers={def.markers} stickToMarkers={def.stickToMarkers} step={def.step} unit={def.unit} onChange={pick} disabled={disabled} />
                {problem}
            </View>
        );
    }
    const secret = def.type === "string" && !!def.secret;
    const link = (title: string, onPress: () => void) => h(Pressable, { onPress, hitSlop: 8, style: { marginLeft: 16 } },
        <Text style={{ color: c.accent, fontSize: 14 }}>{title}</Text>);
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
                editable={!disabled}
                placeholder={def.type === "string" || def.type === "number" ? def.placeholder : undefined}
                placeholderTextColor={c.muted}
                onChangeText={edit}
                onEndEditing={() => {
                    flush();
                    if (def.type === "number" && parseOptionText(def, text) === undefined) setText(String(props.value ?? ""));
                }}
                returnKeyType="done"
                style={{ color: c.text, fontSize: 15, marginTop: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: withAlpha(c.text, 0.06) }}
            /> : <Text style={{ color: c.muted }}>{String(props.value)}</Text>}
            {problem}
        </View>
    );
}

/** 設定の 1 行の外側。行の間は、左を少しあけた細い線（iOS の設定と同じ） */
function optionRowStyle(c: Colors, first: boolean, disabled: boolean) {
    return {
        paddingHorizontal: 16, paddingVertical: 11, opacity: disabled ? 0.5 : 1,
        ...first ? {} : { borderTopWidth: 0.5, borderTopColor: withAlpha(c.text, 0.09) }
    };
}

/** プラグインの設定項目（なければ何も出さない） */
export function PluginOptionList(props: { plugin: PluginDef; c: Colors; }) {
    const React = getReact();
    const { View } = getReactNative();
    const { plugin, c } = props;
    const options = plugin.settings;
    const [, rerender] = React.useState(0);
    const [restart, setRestart] = React.useState(false);
    if (!options) return null;
    const store = options.store as Record<string, unknown>;
    const visible = Object.entries(options.defs as Record<string, OptionDef>).filter(([, def]) => !def.hidden);
    return (
        <View>
            {visible.map(([key, def], index) => {
                if (def.type === "component") {
                    return h(View, { key, style: optionRowStyle(c, index === 0, !!def.disabled?.()) }, h(def.component, null));
                }
                return h(OptionRow, {
                    key, def, c, first: index === 0,
                    value: store[key],
                    onChange: (value: unknown) => {
                        store[key] = value;
                        try { (def.onChange as ((v: unknown) => void) | undefined)?.(value); } catch { }
                        if (def.restartNeeded) setRestart(true);
                        rerender(n => n + 1);
                    }
                });
            })}
            {restart ? <View style={{ padding: 12 }}><PrimaryButton label="Discord を再起動して反映" onPress={() => { reloadDiscord(); }} /></View> : null}
        </View>
    );
}
