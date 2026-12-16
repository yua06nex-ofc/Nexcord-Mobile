/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 設定の画面で使う小さな部品（Nexcord の設定・プラグインの設定・テーマの画面で共通）。
// 見た目は iOS の設定アプリに寄せる：小さな見出し、角の丸いまとまり、行の間は細い線（左を少しあける）。
// 動きは React Native の Animated（useNativeDriver）で、短く・控えめに。Animated が見つからなければ動かさずに出す。

import { clampSlider } from "../api/options";
import { COLORS, tones, withAlpha } from "./panelColors";
import { getReact, getReactNative, h } from "./react";

export interface ControlColors { border: string; accent: string; text: string; muted: string; }

// ---- 動き ----

function easeOut() {
    const { Easing } = getReactNative();
    try {
        return Easing?.out && Easing?.cubic ? Easing.out(Easing.cubic) : undefined;
    } catch {
        return undefined;
    }
}

/** 出てくるときに、ふわっと現れる（from の向きから少しずれて入る） */
export function FadeIn(props: { children?: unknown; from?: "left" | "right" | "below" | "none"; duration?: number; style?: unknown; }) {
    const React = getReact();
    const { View, Animated } = getReactNative();
    const progress = React.useRef<any>(null);
    if (Animated?.Value && !progress.current) {
        try { progress.current = new Animated.Value(0); } catch { }
    }
    React.useEffect(() => {
        const value = progress.current;
        if (!value || !Animated?.timing) return;
        let animation: { start(): void; stop(): void; } | undefined;
        try {
            animation = Animated.timing(value, { toValue: 1, duration: props.duration ?? 220, easing: easeOut(), useNativeDriver: true });
            animation!.start();
        } catch {
            try { value.setValue(1); } catch { }
        }
        return () => { try { animation?.stop(); } catch { } };
    }, []);
    const value = progress.current;
    if (!Animated?.View || !value) return h(View, { style: props.style }, props.children);
    const from = props.from ?? "below";
    const dx = from === "right" ? 20 : from === "left" ? -20 : 0;
    const dy = from === "below" ? 6 : 0;
    return h(Animated.View, {
        style: [props.style, {
            opacity: value,
            transform: [
                { translateX: value.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
                { translateY: value.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) }
            ]
        }]
    }, props.children);
}

/** 開いているときだけ中身を出す（開くときにふわっと） */
export function Reveal(props: { open: boolean; children?: unknown; }) {
    return props.open ? h(FadeIn, { from: "below", duration: 180 }, props.children) : null;
}

/** 開く・閉じるの矢印（開くと下を向く） */
function TurningChevron(props: { open: boolean; }) {
    const React = getReact();
    const { Text, Animated } = getReactNative();
    const turn = React.useRef<any>(null);
    if (Animated?.Value && !turn.current) {
        try { turn.current = new Animated.Value(props.open ? 1 : 0); } catch { }
    }
    React.useEffect(() => {
        try { Animated.timing(turn.current, { toValue: props.open ? 1 : 0, duration: 180, easing: easeOut(), useNativeDriver: true }).start(); } catch { }
    }, [props.open]);
    const arrow = <Text style={{ color: COLORS.muted, fontSize: 20, lineHeight: 22 }}>›</Text>;
    if (!Animated?.View || !turn.current) return <Text style={{ color: COLORS.muted, fontSize: 20, lineHeight: 22 }}>{props.open ? "⌄" : "›"}</Text>;
    return h(Animated.View, { style: { marginLeft: 8, transform: [{ rotate: turn.current.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "90deg"] }) }] } }, arrow);
}

// ---- まとまりと行 ----

function hairline() {
    return getReactNative().StyleSheet?.hairlineWidth || 0.5;
}

function flatten(children: unknown): unknown[] {
    const out: unknown[] = [];
    const walk = (child: unknown) => {
        if (Array.isArray(child)) child.forEach(walk);
        else if (child != null && child !== false && child !== "") out.push(child);
    };
    walk(children);
    return out;
}

/** 行を縦に並べ、間に左を inset だけあけた細い線を引く */
export function Separated(props: { inset?: number; children?: unknown; }) {
    const { View } = getReactNative();
    const t = tones();
    return h(View, null, ...flatten(props.children).map((child, i) => h(View, { key: i },
        i ? <View style={{ height: hairline(), marginLeft: props.inset ?? 16, backgroundColor: t.separator }} /> : null,
        child)));
}

/**
 * 行のまとまり。見出しは小さく上に、補足（footer）は下に 1〜2 行。
 * 行と行の間には、左を inset だけあけた細い線を引く。
 */
export function Group(props: { title?: string; aside?: string; footer?: string; inset?: number; children?: unknown; plain?: boolean; }) {
    const { View, Text } = getReactNative();
    const t = tones();
    const items = flatten(props.children);
    if (!items.length && !props.title) return null;
    return (
        <View style={{ marginBottom: 26 }}>
            {props.title ? (
                <View style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 7, marginHorizontal: 16 }}>
                    <Text style={{ flex: 1, color: COLORS.muted, fontSize: 13, fontWeight: "600", letterSpacing: 0.2 }}>{props.title}</Text>
                    {props.aside ? <Text style={{ color: t.faint, fontSize: 13 }}>{props.aside}</Text> : null}
                </View>
            ) : null}
            {items.length ? (
                <View style={{ backgroundColor: props.plain ? "transparent" : COLORS.card, borderRadius: 12, overflow: "hidden" }}>
                    {items.map((child, i) => h(View, { key: i },
                        i ? <View style={{ height: hairline(), marginLeft: props.inset ?? 16, backgroundColor: t.separator }} /> : null,
                        child))}
                </View>
            ) : null}
            {props.footer ? <Text style={{ color: t.faint, fontSize: 12, lineHeight: 17, marginTop: 7, marginHorizontal: 16 }}>{props.footer}</Text> : null}
        </View>
    );
}

export interface CellProps {
    key?: string | number;
    title: string;
    subtitle?: string;
    /** 右に出す短い値（版の番号など） */
    value?: string;
    icon?: unknown;
    right?: unknown;
    onPress?: () => void;
    onLongPress?: () => void;
    /** ほかの画面へ移る行に付ける「›」 */
    chevron?: boolean;
    /** accent：押すと何かが起きる行。danger：消すなど */
    tone?: "accent" | "danger";
    /** 名前の横の小さな札（「注意」など） */
    badge?: string;
    /** 説明を赤で出す（動いていないなど） */
    warn?: boolean;
    tall?: boolean;
    dim?: boolean;
    subtitleLines?: number;
}

/** 1 行。title は短く、subtitle は必要なときだけ 1 行 */
export function Cell(props: CellProps) {
    const { View, Text, Pressable } = getReactNative();
    const t = tones();
    const color = props.tone === "danger" ? COLORS.danger : props.tone === "accent" ? COLORS.accent : COLORS.text;
    const body = (
        <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 14, paddingVertical: props.tall ? 12 : 10, minHeight: props.tall ? 60 : 46, opacity: props.dim ? 0.5 : 1 }}>
            {props.icon ? <View style={{ marginRight: 12 }}>{props.icon}</View> : null}
            <View style={{ flex: 1, paddingRight: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text numberOfLines={1} style={{ flexShrink: 1, color, fontSize: 16, fontWeight: props.tall ? "600" : "400" }}>{props.title}</Text>
                    {props.badge ? (
                        <View style={{ marginLeft: 6, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: 1, borderColor: COLORS.danger }}>
                            <Text style={{ color: COLORS.danger, fontSize: 10, fontWeight: "700" }}>{props.badge}</Text>
                        </View>
                    ) : null}
                </View>
                {props.subtitle ? <Text numberOfLines={props.subtitleLines ?? 1} style={{ color: props.warn ? COLORS.danger : COLORS.muted, fontSize: 13, lineHeight: 17, marginTop: 2 }}>{props.subtitle}</Text> : null}
            </View>
            {props.value != null ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 15, maxWidth: "55%", textAlign: "right" }}>{props.value}</Text> : null}
            {props.right ?? null}
            {props.chevron ? <Text style={{ color: t.faint, fontSize: 20, lineHeight: 22, marginLeft: 8 }}>›</Text> : null}
        </View>
    );
    if (!props.onPress && !props.onLongPress) return body;
    return h(Pressable, {
        onPress: props.onPress, onLongPress: props.onLongPress,
        style: ({ pressed }: { pressed: boolean; }) => ({ backgroundColor: pressed ? t.pressed : "transparent" })
    }, body);
}

export function NexSwitch(props: { value: boolean; onChange: (value: boolean) => void; disabled?: boolean; }) {
    const { Switch } = getReactNative();
    return <Switch value={props.value} disabled={props.disabled} onValueChange={props.onChange} trackColor={{ true: COLORS.accent }} />;
}

/** スイッチの行 */
export function SwitchCell(props: Omit<CellProps, "right" | "onPress" | "chevron"> & { checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; }) {
    return <Cell {...props} right={<NexSwitch value={props.checked} onChange={props.onChange} disabled={props.disabled} />} />;
}

/** たたんだ中身を開く行（矢印が回る） */
export function DisclosureCell(props: { key?: string | number; title: string; subtitle?: string; open: boolean; onToggle: () => void; icon?: unknown; }) {
    const { View, Text, Pressable } = getReactNative();
    const t = tones();
    return h(Pressable, { onPress: props.onToggle, style: ({ pressed }: { pressed: boolean; }) => ({ backgroundColor: pressed ? t.pressed : "transparent" }) },
        <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 14, paddingVertical: 10, minHeight: 46 }}>
            {props.icon ? <View style={{ marginRight: 12 }}>{props.icon}</View> : null}
            <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={{ color: COLORS.text, fontSize: 16 }}>{props.title}</Text>
                {props.subtitle && !props.open ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 13, marginTop: 2 }}>{props.subtitle}</Text> : null}
            </View>
            <TurningChevron open={props.open} />
        </View>);
}

// ---- 画面の頭・検索・お知らせ ----

/** 画面の頭：戻る・大きな名前・ひとこと */
export function PageHeader(props: { title?: string; subtitle?: string; back?: { label: string; onPress: () => void; }; right?: unknown; }) {
    const { View, Text, Pressable } = getReactNative();
    return (
        <View style={{ marginBottom: 18, paddingHorizontal: 4 }}>
            {props.back || props.right ? (
                <View style={{ flexDirection: "row", alignItems: "center", minHeight: 32, marginBottom: props.title ? 6 : 0 }}>
                    {props.back ? h(Pressable, { onPress: props.back.onPress, hitSlop: 12, style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.5 : 1 }) },
                        <Text style={{ color: COLORS.accent, fontSize: 17 }}>‹ {props.back.label}</Text>) : null}
                    <View style={{ flex: 1 }} />
                    {props.right ?? null}
                </View>
            ) : null}
            {props.title ? <Text style={{ color: COLORS.text, fontSize: 30, fontWeight: "700", letterSpacing: -0.3 }}>{props.title}</Text> : null}
            {props.subtitle ? <Text style={{ color: COLORS.muted, fontSize: 14, lineHeight: 20, marginTop: 4 }}>{props.subtitle}</Text> : null}
        </View>
    );
}

/** 検索の欄 */
export function SearchField(props: { value: string; onChange: (value: string) => void; placeholder: string; }) {
    const { View, Text, TextInput, Pressable } = getReactNative();
    if (!TextInput) return null;
    const t = tones();
    return (
        <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: t.field, borderRadius: 10, paddingHorizontal: 10, height: 38, marginBottom: 22 }}>
            <Glyph name="search" size={16} color={COLORS.muted} />
            <TextInput
                value={props.value}
                onChangeText={props.onChange}
                placeholder={props.placeholder}
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                clearButtonMode="never"
                returnKeyType="search"
                style={{ flex: 1, color: COLORS.text, fontSize: 16, marginLeft: 7, paddingVertical: 0 }}
            />
            {props.value ? h(Pressable, { onPress: () => props.onChange(""), hitSlop: 10 },
                <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: withAlpha(COLORS.muted, 0.5), alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ color: COLORS.card, fontSize: 13, fontWeight: "700", lineHeight: 15 }}>×</Text>
                </View>) : null}
        </View>
    );
}

/** 画面の上に出す短いお知らせ */
export function Notice(props: { text: string; }) {
    const { Text } = getReactNative();
    if (!props.text) return null;
    return h(FadeIn, { from: "below", style: { backgroundColor: tones().accentSoft, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 16 } },
        <Text style={{ color: COLORS.text, fontSize: 14, lineHeight: 20 }}>{props.text}</Text>);
}

/** アクセントの色の、幅いっぱいのボタン */
export function PrimaryButton(props: { label: string; onPress: () => void; disabled?: boolean; }) {
    const { View, Text, Pressable } = getReactNative();
    return h(Pressable, { onPress: props.onPress, disabled: props.disabled, style: ({ pressed }: { pressed: boolean; }) => ({ opacity: props.disabled ? 0.5 : pressed ? 0.75 : 1 }) },
        <View style={{ backgroundColor: COLORS.accent, borderRadius: 12, paddingVertical: 13, alignItems: "center" }}>
            <Text style={{ color: "#ffffff", fontSize: 16, fontWeight: "600" }}>{props.label}</Text>
        </View>);
}

// ---- 小さな絵（文字の飾りではなく、線と丸で描く） ----

export type GlyphName = "theme" | "store" | "sparkle" | "reload" | "pulse" | "copy" | "lifebuoy" | "doc" | "info" | "code" | "search" | "photo" | "open" | "type" | "appIcon";

/** 単色の小さな絵。Discord の設定の一覧（IconComponent）でも使う */
export function Glyph(props: { name: GlyphName; size?: unknown; color?: unknown; }) {
    const { View, Text } = getReactNative();
    const s = typeof props.size === "number" ? props.size : 22;
    const col = typeof props.color === "string" ? props.color : COLORS.text;
    const line = Math.max(1.5, s / 13);
    const box = (children: unknown) => h(View, { style: { width: s, height: s } }, children);
    const abs = (style: Record<string, unknown>) => h(View, { style: { position: "absolute", ...style } });
    switch (props.name) {
        case "theme":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: 0, top: 0, width: s * 0.66, height: s * 0.66, borderRadius: s, borderWidth: line, borderColor: col } }),
                h(View, { key: 2, style: { position: "absolute", right: 0, bottom: 0, width: s * 0.5, height: s * 0.5, borderRadius: s, backgroundColor: col } })
            ]);
        case "store":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.1, right: s * 0.1, bottom: s * 0.06, height: s * 0.6, borderRadius: s * 0.12, borderWidth: line, borderColor: col } }),
                h(View, { key: 2, style: { position: "absolute", left: s * 0.32, width: s * 0.36, top: s * 0.08, height: s * 0.34, borderTopLeftRadius: s * 0.2, borderTopRightRadius: s * 0.2, borderWidth: line, borderBottomWidth: 0, borderColor: col } })
            ]);
        case "sparkle":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.14, top: s * 0.24, width: s * 0.48, height: s * 0.48, backgroundColor: col, borderRadius: s * 0.06, transform: [{ rotate: "45deg" }] } }),
                h(View, { key: 2, style: { position: "absolute", right: s * 0.06, top: s * 0.04, width: s * 0.22, height: s * 0.22, backgroundColor: col, borderRadius: s * 0.03, transform: [{ rotate: "45deg" }] } })
            ]);
        case "reload":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.12, top: s * 0.12, width: s * 0.76, height: s * 0.76, borderRadius: s, borderWidth: line, borderColor: col, borderTopColor: "transparent", transform: [{ rotate: "45deg" }] } }),
                h(View, { key: 2, style: { position: "absolute", right: s * 0.1, top: s * 0.12, width: s * 0.2, height: s * 0.2, borderTopWidth: line, borderRightWidth: line, borderColor: col } })
            ]);
        case "pulse":
            return box([0.4, 0.8, 0.58].map((height, i) => h(View, { key: i, style: { position: "absolute", bottom: s * 0.1, left: s * (0.14 + i * 0.27), width: s * 0.17, height: s * height, borderRadius: s * 0.05, backgroundColor: col } })));
        case "copy":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.08, top: s * 0.08, width: s * 0.58, height: s * 0.62, borderRadius: s * 0.12, borderWidth: line, borderColor: withAlpha(col, 0.55) } }),
                h(View, { key: 2, style: { position: "absolute", right: s * 0.08, bottom: s * 0.06, width: s * 0.58, height: s * 0.62, borderRadius: s * 0.12, borderWidth: line, borderColor: col } })
            ]);
        case "lifebuoy":
            return box(h(View, { style: { position: "absolute", left: s * 0.08, top: s * 0.08, width: s * 0.84, height: s * 0.84, borderRadius: s, borderWidth: s * 0.17, borderColor: col, borderTopColor: withAlpha(col, 0.35), borderBottomColor: withAlpha(col, 0.35) } }));
        case "doc":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.16, right: s * 0.16, top: s * 0.06, bottom: s * 0.06, borderRadius: s * 0.12, borderWidth: line, borderColor: col } }),
                ...[0.34, 0.5, 0.66].map((top, i) => h(View, { key: `l${i}`, style: { position: "absolute", left: s * 0.32, right: i === 2 ? s * 0.44 : s * 0.32, top: s * top, height: line, backgroundColor: col } }))
            ]);
        case "info":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.06, top: s * 0.06, width: s * 0.88, height: s * 0.88, borderRadius: s, borderWidth: line, borderColor: col } }),
                h(View, { key: 2, style: { position: "absolute", left: s * 0.5 - line / 2, top: s * 0.26, width: line, height: line, backgroundColor: col } }),
                h(View, { key: 3, style: { position: "absolute", left: s * 0.5 - line / 2, top: s * 0.42, width: line, height: s * 0.32, backgroundColor: col } })
            ]);
        case "code":
            return box(<Text style={{ color: col, fontSize: s * 0.5, lineHeight: s, textAlign: "center", fontWeight: "700", fontFamily: "Menlo" }}>{"</>"}</Text>);
        case "search":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: 0, top: 0, width: s * 0.7, height: s * 0.7, borderRadius: s, borderWidth: line, borderColor: col } }),
                h(View, { key: 2, style: { position: "absolute", left: s * 0.6, top: s * 0.68, width: s * 0.36, height: line * 1.2, borderRadius: line, backgroundColor: col, transform: [{ rotate: "45deg" }] } })
            ]);
        case "photo":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.04, right: s * 0.04, top: s * 0.14, bottom: s * 0.14, borderRadius: s * 0.12, borderWidth: line, borderColor: col } }),
                h(View, { key: 2, style: { position: "absolute", right: s * 0.22, top: s * 0.3, width: s * 0.16, height: s * 0.16, borderRadius: s, backgroundColor: col } }),
                h(View, { key: 3, style: { position: "absolute", left: s * 0.18, bottom: s * 0.26, width: s * 0.34, height: s * 0.34, backgroundColor: col, transform: [{ rotate: "45deg" }, { translateY: s * 0.12 }] } })
            ]);
        case "type":
            return box(<Text style={{ color: col, fontSize: s * 0.62, lineHeight: s, textAlign: "center", fontWeight: "700" }}>Aa</Text>);
        case "appIcon":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.1, top: s * 0.1, width: s * 0.8, height: s * 0.8, borderRadius: s * 0.24, borderWidth: line, borderColor: col } }),
                h(View, { key: 2, style: { position: "absolute", left: s * 0.36, top: s * 0.36, width: s * 0.28, height: s * 0.28, borderRadius: s, backgroundColor: col } })
            ]);
        case "open":
            return box([
                h(View, { key: 1, style: { position: "absolute", left: s * 0.08, bottom: s * 0.08, width: s * 0.66, height: s * 0.66, borderRadius: s * 0.1, borderWidth: line, borderColor: col } }),
                abs({ key: 2, right: s * 0.08, top: s * 0.08, width: s * 0.38, height: s * 0.38, borderTopWidth: line, borderRightWidth: line, borderColor: col })
            ]);
    }
    return box(null);
}

/** 入口の行の頭に置く、アクセントの淡い地の上の絵 */
export function GlyphTile(props: { name: GlyphName; }) {
    const { View } = getReactNative();
    return (
        <View style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: tones().accentSoft, alignItems: "center", justifyContent: "center" }}>
            <Glyph name={props.name} size={19} color={COLORS.accent} />
        </View>
    );
}

// ---- 値を選ぶ部品 ----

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
    const field = withAlpha(c.text, 0.07);
    const step = props.step ?? 1;
    const set = (value: number) => {
        if (props.disabled) return;
        const next = clampSlider(props, Math.round(value / step) * step);
        if (next !== props.value) props.onChange(next);
    };
    const unit = props.unit ?? "";
    const min = markers[0], max = markers[markers.length - 1];
    const ratio = max > min ? (props.value - min) / (max - min) : 0;
    const nudge = (label: string, delta: number) => h(Pressable, {
        onPress: () => set(props.stickToMarkers ? nextMarker(markers, props.value, delta) : props.value + delta * step), hitSlop: 8,
        style: ({ pressed }: { pressed: boolean; }) => ({ opacity: pressed ? 0.5 : 1 })
    },
    <View style={{ width: 34, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: field }}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{label}</Text>
    </View>);
    return (
        <View style={{ marginTop: 8, opacity: props.disabled ? 0.45 : 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
                {nudge("−", -1)}
                <View style={{ flex: 1, marginHorizontal: 12 }}>
                    <View style={{ height: 4, borderRadius: 2, backgroundColor: field }}>
                        <View style={{ width: `${Math.round(Math.max(0, Math.min(1, ratio)) * 100)}%`, height: 4, borderRadius: 2, backgroundColor: c.accent }} />
                    </View>
                    <Text style={{ color: c.text, fontSize: 13, textAlign: "center", marginTop: 5 }}>{props.value}{unit}</Text>
                </View>
                {nudge("＋", 1)}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 6, marginHorizontal: -3 }}>
                {markers.map(m => h(Pressable, { key: String(m), onPress: () => set(m) },
                    <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999, margin: 3, backgroundColor: props.value === m ? c.accent : field }}>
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
    const field = withAlpha(c.text, 0.07);
    return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, opacity: props.disabled ? 0.45 : 1 }}>
            {props.options.map(option => h(Pressable, { key: option.value, onPress: () => { if (!props.disabled) props.onChange(option.value); } },
                <View style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8, marginRight: 6, marginBottom: 6, backgroundColor: props.value === option.value ? c.accent : field }}>
                    <Text style={{ color: props.value === option.value ? "#ffffff" : c.text, fontSize: 14 }}>{option.label}</Text>
                </View>
            ))}
        </View>
    );
}
