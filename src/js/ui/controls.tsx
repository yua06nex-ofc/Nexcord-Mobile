/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 設定の画面で使う小さな部品（プラグインの設定とテーマの画面で共通）

import { clampSlider } from "../api/options";
import { getReactNative, h } from "./react";

export interface ControlColors { border: string; accent: string; text: string; muted: string; }

/**
 * 目盛り付きの値（Windows 版のスライダー）。iOS の React Native にはスライダーがないので、
 * 目盛りのボタンと、− / ＋ で細かく動かすボタンで選ぶ。
 */
export function StepSlider(props: {
    value: number; markers: number[]; stickToMarkers?: boolean; step?: number; unit?: string;
    onChange: (value: number) => void; c: ControlColors; disabled?: boolean;
}) {
    const { View, Text, Pressable } = getReactNative();
    const { c, markers } = props;
    const step = props.step ?? 1;
    const set = (value: number) => {
        if (props.disabled) return;
        const next = clampSlider(props, Math.round(value / step) * step);
        if (next !== props.value) props.onChange(next);
    };
    const unit = props.unit ?? "";
    const min = markers[0], max = markers[markers.length - 1];
    const ratio = max > min ? (props.value - min) / (max - min) : 0;
    const nudge = (label: string, delta: number) => h(Pressable, { onPress: () => set(props.stickToMarkers ? nextMarker(markers, props.value, delta) : props.value + delta * step), hitSlop: 8 },
        <View style={{ width: 34, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border }}>
            <Text style={{ color: c.text, fontSize: 17, fontWeight: "700" }}>{label}</Text>
        </View>);
    return (
        <View style={{ marginTop: 6, opacity: props.disabled ? 0.45 : 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
                {nudge("−", -1)}
                <View style={{ flex: 1, marginHorizontal: 10 }}>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border }}>
                        <View style={{ width: `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`, height: 6, borderRadius: 3, backgroundColor: c.accent }} />
                    </View>
                    <Text style={{ color: c.text, fontSize: 13, textAlign: "center", marginTop: 4 }}>{props.value}{unit}</Text>
                </View>
                {nudge("＋", 1)}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 4 }}>
                {markers.map(m => h(Pressable, { key: String(m), onPress: () => set(m) },
                    <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, margin: 3, borderWidth: 1, borderColor: props.value === m ? c.accent : c.border, backgroundColor: props.value === m ? c.accent : "transparent" }}>
                        <Text style={{ color: props.value === m ? "#ffffff" : c.muted, fontSize: 12 }}>{m}{unit}</Text>
                    </View>))}
            </View>
        </View>
    );
}

function nextMarker(markers: number[], value: number, delta: number) {
    if (delta > 0) return markers.find(m => m > value) ?? markers[markers.length - 1];
    return [...markers].reverse().find(m => m < value) ?? markers[0];
}

/** 選択肢のボタンを並べる */
export function ChoiceChips<T extends string>(props: { options: { label: string; value: T; }[]; value: T; onChange: (value: T) => void; c: ControlColors; disabled?: boolean; }) {
    const { View, Text, Pressable } = getReactNative();
    const { c } = props;
    return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 6, opacity: props.disabled ? 0.45 : 1 }}>
            {props.options.map(option => h(Pressable, { key: option.value, onPress: () => { if (!props.disabled) props.onChange(option.value); } },
                <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginRight: 6, marginBottom: 6, borderWidth: 1, borderColor: props.value === option.value ? c.accent : c.border, backgroundColor: props.value === option.value ? c.accent : "transparent" }}>
                    <Text style={{ color: props.value === option.value ? "#ffffff" : c.text, fontSize: 14 }}>{option.label}</Text>
                </View>
            ))}
        </View>
    );
}
