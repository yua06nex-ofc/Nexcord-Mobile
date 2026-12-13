/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/mireiAI.desktop/components.tsx の移植。
 * Windows 版はチャット欄のボタンからモーダルを開く。iOS 版は入力欄の上に浮かぶ雲のボタンから、
 * 下からせり上がるバー（シート）を開く。Mirei の絵（待機中・考え中・返信中）は動く WebP。
 */

import { copyToClipboard } from "../../native/modules";
import { panelColors } from "../../theme";
import { COLORS } from "../../ui/panelColors";
import { Fragment, getReact, getReactNative, h } from "../../ui/react";
import { canReadChannel, currentChannel, type MireiAnswer, type MireiTask, runMirei } from "./api";
import { chatInputState, onChatInputChange } from "./chatInput";
import { BUTTON_BOTTOM, buttonShift, type MireiState, STATE_CAPTIONS, typewriterStep } from "./motion";
import { settings } from "./settings";

declare const NEXCORD_VERSION: string;

/** Mirei の絵は、この版のタグのリポジトリから読む（nexcord.js に入れると重いので）。版の番号は組み立てのときに入る */
function assetUri(file: string) {
    const version = typeof NEXCORD_VERSION === "string" ? NEXCORD_VERSION : "0.0.0";
    return `https://raw.githubusercontent.com/yua06nex-ofc/Nexcord-Mobile/v${version}/assets/mirei/${file}`;
}
const stateUri = (state: MireiState) => assetUri(`${state}.webp`);
const stillUri = () => assetUri("idle.png");
const STATES: MireiState[] = ["idle", "thinking", "replying"];
/** 絵の縦横の比（384 × 300） */
const RATIO = 300 / 384;

let prefetched = false;
function prefetchAvatars() {
    if (prefetched) return;
    prefetched = true;
    const { Image } = getReactNative();
    for (const uri of [...STATES.map(stateUri), stillUri()]) {
        try { Image?.prefetch?.(uri); } catch { }
    }
}

const useNative = { useNativeDriver: true };

/** 動く Mirei。状態が変わると、ふわっと入れ替わる */
export function MireiAvatar(props: { state: MireiState; size: number; still?: boolean; }) {
    const React = getReact();
    const { Image, Animated } = getReactNative();
    const fade = React.useRef(Animated ? new Animated.Value(1) : null).current;
    const uri = props.still ? stillUri() : stateUri(props.state);
    React.useEffect(() => {
        if (!fade || props.still) return;
        fade.setValue(0.35);
        Animated.timing(fade, { toValue: 1, duration: 260, ...useNative }).start();
    }, [uri]);
    if (!Image) return null;
    const style = { width: props.size, height: Math.round(props.size * RATIO) };
    const image = h(Image, { key: uri, source: { uri }, style, resizeMode: "contain", accessibilityLabel: "Mirei" });
    return fade ? h(Animated.View, { style: { opacity: fade } }, image) : image;
}

function SmallButton(props: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; }) {
    const React = getReact();
    const { Pressable, Text, View, Animated } = getReactNative();
    const scale = React.useRef(Animated ? new Animated.Value(1) : null).current;
    const press = (to: number) => scale && Animated.spring(scale, { toValue: to, speed: 40, bounciness: 8, ...useNative }).start();
    const inner = (
        <Text style={{ color: props.primary ? "#ffffff" : COLORS.text, fontSize: 14, fontWeight: "600" }}>{props.label}</Text>
    );
    const box = {
        paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, alignItems: "center", justifyContent: "center",
        backgroundColor: props.primary ? COLORS.accent : COLORS.card,
        borderWidth: 1, borderColor: props.primary ? COLORS.accent : COLORS.border,
        opacity: props.disabled ? 0.45 : 1
    };
    return h(Pressable, {
        onPress: props.disabled ? undefined : props.onPress,
        onPressIn: () => press(0.94),
        onPressOut: () => press(1),
        style: { margin: 4 }
    }, scale ? h(Animated.View, { style: [box, { transform: [{ scale }] }] }, inner) : h(View, { style: box }, inner));
}

/** Mirei の本体（バーと、設定のプラグインのページの両方で使う） */
export function MireiPanel(props: { channelId?: string; compact?: boolean; }) {
    const React = getReact();
    const { View, Text, TextInput, Pressable, ActivityIndicator } = getReactNative();
    const [state, setState] = React.useState<MireiState>("idle");
    const [input, setInput] = React.useState("");
    const [answer, setAnswer] = React.useState<MireiAnswer | null>(null);
    const [shown, setShown] = React.useState(0);
    const [error, setError] = React.useState<string | null>(null);
    const [copied, setCopied] = React.useState(false);
    const alive = React.useRef(true);
    React.useEffect(() => {
        prefetchAvatars();
        return () => { alive.current = false; };
    }, []);

    const channelId = props.channelId;
    const readable = !!channelId && canReadChannel(channelId);
    const busy = state === "thinking";
    const text = input.trim();

    const run = (task: MireiTask) => {
        if (busy) return;
        setState("thinking");
        setError(null);
        setAnswer(null);
        setCopied(false);
        runMirei(task, channelId)
            .then(result => {
                if (!alive.current) return;
                setShown(0);
                setAnswer(result);
                setState("replying");
            })
            .catch((err: unknown) => {
                if (!alive.current) return;
                setError(err instanceof Error ? err.message : String(err));
                setState("idle");
            });
    };

    // 答えを 1 文字ずつ出す（Windows 版と同じ）
    React.useEffect(() => {
        if (state !== "replying" || !answer) return;
        const step = typewriterStep(answer.text.length);
        const id = setInterval(() => setShown((n: number) => Math.min(answer.text.length, n + step)), 25);
        return () => clearInterval(id);
    }, [state, answer]);
    React.useEffect(() => {
        if (state === "replying" && answer && shown >= answer.text.length) setState("idle");
    }, [shown]);

    return (
        <View style={{ paddingHorizontal: 4 }}>
            <View style={{ alignItems: "center", paddingTop: props.compact ? 0 : 6, paddingBottom: 6 }}>
                <View style={{ position: "absolute", top: props.compact ? 4 : 14, width: 190, height: 120, borderRadius: 95, backgroundColor: COLORS.accent, opacity: 0.12 }} />
                <MireiAvatar state={state} size={props.compact ? 150 : 176} />
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
                    {busy && ActivityIndicator ? <ActivityIndicator color={COLORS.accent} size="small" style={{ marginRight: 6 }} /> : null}
                    <Text style={{ color: error ? COLORS.danger : COLORS.text, fontSize: 15 }}>{error ? "うまくいきませんでした。" : STATE_CAPTIONS[state]}</Text>
                </View>
            </View>

            {channelId && !readable ? <Text style={{ color: COLORS.muted, fontSize: 13, textAlign: "center", marginBottom: 4 }}>DM は初期設定では読みません。Mirei AI の設定で「DM とグループ DM も読む」をオンにすると使えます。</Text> : null}
            {!channelId ? <Text style={{ color: COLORS.muted, fontSize: 13, textAlign: "center", marginBottom: 4 }}>チャンネルを開くと、要約と下書きが使えます。</Text> : null}

            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center" }}>
                <SmallButton label="未読を要約" primary disabled={busy || !readable} onPress={() => run({ kind: "unread" })} />
                <SmallButton label="3 行でまとめる" disabled={busy || !readable} onPress={() => run({ kind: "threeLines" })} />
                <SmallButton label="返信の下書き" disabled={busy || !readable} onPress={() => run({ kind: "draft", instruction: text })} />
            </View>

            <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 8, marginHorizontal: 4 }}>
                {TextInput ? <TextInput
                    value={input}
                    onChangeText={setInput}
                    multiline
                    placeholder="Mirei に聞く・訳したい文・返信の希望"
                    placeholderTextColor={COLORS.muted}
                    style={{ flex: 1, color: COLORS.text, fontSize: 15, minHeight: 42, maxHeight: 110, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}
                /> : null}
                <SmallButton label="聞く" primary disabled={busy || !text} onPress={() => run({ kind: "ask", question: text })} />
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <SmallButton label="翻訳" disabled={busy || !text} onPress={() => run({ kind: "translate", text })} />
                <SmallButton label="解説" disabled={busy || !text} onPress={() => run({ kind: "explain", text })} />
            </View>

            {error ? (
                <View style={{ marginTop: 10, marginHorizontal: 4, padding: 12, borderRadius: 12, borderLeftWidth: 3, borderLeftColor: COLORS.danger, backgroundColor: COLORS.card }}>
                    <Text selectable style={{ color: COLORS.text, fontSize: 14 }}>{error}</Text>
                </View>
            ) : null}
            {answer ? (
                <View style={{ marginTop: 10, marginHorizontal: 4, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}>
                    <Text selectable style={{ color: COLORS.text, fontSize: 15, lineHeight: 22 }}>{answer.text.slice(0, shown)}</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
                        <Text style={{ color: COLORS.muted, fontSize: 12 }}>{answer.provider} で作りました</Text>
                        {h(Pressable, { onPress: () => setCopied(copyToClipboard(answer.text) !== null), hitSlop: 8 },
                            <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: "600" }}>{copied ? "コピーしました" : "コピー"}</Text>)}
                    </View>
                </View>
            ) : null}
        </View>
    );
}

// ---- バー（下からせり上がるシート） ----

let barOpen = false;
const barListeners = new Set<() => void>();
export function openMireiBar() {
    barOpen = true;
    for (const l of barListeners) l();
}
function closeMireiBar() {
    barOpen = false;
    for (const l of barListeners) l();
}

function useBarOpen() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        barListeners.add(rerender);
        return () => { barListeners.delete(rerender); };
    }, []);
    return barOpen;
}

function MireiBar() {
    const React = getReact();
    const { Modal, View, Text, Pressable, ScrollView, Animated, Easing, KeyboardAvoidingView, Dimensions } = getReactNative();
    const open = useBarOpen();
    const [visible, setVisible] = React.useState(false);
    const [channelId, setChannelId] = React.useState<string | undefined>(undefined);
    const height = Math.round((Dimensions?.get?.("window")?.height ?? 800) * 0.78);
    const slide = React.useRef(new Animated.Value(height)).current;
    const dim = React.useRef(new Animated.Value(0)).current;

    React.useEffect(() => {
        if (open) {
            Object.assign(COLORS, panelColors());
            setChannelId(currentChannel()?.id);
            setVisible(true);
            slide.setValue(height);
            dim.setValue(0);
            Animated.parallel([
                Animated.spring(slide, { toValue: 0, damping: 22, stiffness: 210, mass: 0.9, ...useNative }),
                Animated.timing(dim, { toValue: 1, duration: 220, ...useNative })
            ]).start();
        } else if (visible) {
            Animated.parallel([
                Animated.timing(slide, { toValue: height, duration: 220, easing: Easing?.in?.(Easing.cubic), ...useNative }),
                Animated.timing(dim, { toValue: 0, duration: 200, ...useNative })
            ]).start(() => setVisible(false));
        }
    }, [open]);

    if (!visible) return null;
    const channel = currentChannel();
    const Avoid = KeyboardAvoidingView ?? View;
    return (
        <Modal visible transparent animationType="none" onRequestClose={closeMireiBar}>
            {h(Animated.View, { style: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#000000", opacity: Animated.multiply(dim, 0.45) } },
                h(Pressable, { style: { flex: 1 }, onPress: closeMireiBar, accessibilityLabel: "Mirei AI を閉じる" }))}
            <Avoid behavior="padding" style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
                {h(Animated.View, {
                    style: {
                        maxHeight: height, backgroundColor: COLORS.base, borderTopLeftRadius: 22, borderTopRightRadius: 22,
                        borderWidth: 1, borderColor: COLORS.border, paddingBottom: 26,
                        shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: -4 },
                        transform: [{ translateY: slide }]
                    }
                },
                <View style={{ alignItems: "center", paddingTop: 8 }}>
                    <View style={{ width: 38, height: 5, borderRadius: 3, backgroundColor: COLORS.border }} />
                </View>,
                <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4 }}>
                    <MireiAvatar state="idle" size={30} still />
                    <View style={{ flex: 1, marginLeft: 8 }}>
                        <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: "700" }}>Mirei AI</Text>
                        {channel ? <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12 }}>{channel.guildId ? "#" : ""}{channel.name}</Text> : null}
                    </View>
                    {h(Pressable, { onPress: closeMireiBar, hitSlop: 12, accessibilityLabel: "閉じる" },
                        <Text style={{ color: COLORS.muted, fontSize: 22, paddingHorizontal: 6 }}>×</Text>)}
                </View>,
                h(ScrollView, { keyboardShouldPersistTaps: "handled", contentContainerStyle: { paddingHorizontal: 12, paddingBottom: 8 } },
                    h(MireiPanel, { channelId, compact: true })))}
            </Avoid>
        </Modal>
    );
}

// ---- チャット欄の上に浮かぶ雲のボタン ----

function useChatVisible() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onChatInputChange(rerender), []);
    // 入力欄の部品が見つからない版では、チャンネルを開いている間に出す
    if (chatInputState.wrapped.length) return chatInputState.mounted > 0;
    return !!currentChannel();
}

function useKeyboardHeight() {
    const React = getReact();
    const { Keyboard } = getReactNative();
    const [height, setHeight] = React.useState({ value: 0, duration: 250 });
    React.useEffect(() => {
        if (!Keyboard?.addListener) return;
        const subs = [
            Keyboard.addListener("keyboardWillShow", (e: any) => setHeight({ value: e?.endCoordinates?.height ?? 0, duration: e?.duration ?? 250 })),
            Keyboard.addListener("keyboardWillHide", (e: any) => setHeight({ value: 0, duration: e?.duration ?? 250 }))
        ];
        return () => subs.forEach((s: any) => s?.remove?.());
    }, []);
    return height;
}

function MireiChatButton() {
    const React = getReact();
    const { View, Pressable, Animated, Easing } = getReactNative();
    const visible = useChatVisible() && settings.store.showChatButton;
    const keyboard = useKeyboardHeight();
    const appear = React.useRef(new Animated.Value(0)).current;
    const press = React.useRef(new Animated.Value(1)).current;
    const shift = React.useRef(new Animated.Value(0)).current;
    const float = React.useRef(new Animated.Value(0)).current;
    const [rendered, setRendered] = React.useState(false);

    // 出るときはぽよんと、消えるときはすっと
    React.useEffect(() => {
        if (visible) {
            setRendered(true);
            Animated.spring(appear, { toValue: 1, damping: 11, stiffness: 180, ...useNative }).start();
        } else {
            Animated.timing(appear, { toValue: 0, duration: 160, ...useNative }).start(() => setRendered(false));
        }
    }, [visible]);

    // キーボードに合わせて上下する
    React.useEffect(() => {
        Animated.timing(shift, { toValue: buttonShift(keyboard.value), duration: keyboard.duration, easing: Easing?.out?.(Easing.cubic), ...useNative }).start();
    }, [keyboard.value]);

    // 待っている間は、ふわふわ浮かぶ
    React.useEffect(() => {
        const loop = Animated.loop(Animated.sequence([
            Animated.timing(float, { toValue: -4, duration: 2000, easing: Easing?.inOut?.(Easing.sin), ...useNative }),
            Animated.timing(float, { toValue: 0, duration: 2000, easing: Easing?.inOut?.(Easing.sin), ...useNative })
        ]));
        loop.start();
        return () => loop.stop();
    }, []);

    if (!rendered && !visible) return null;
    const bounce = (to: number) => Animated.spring(press, { toValue: to, speed: 40, bounciness: 10, ...useNative }).start();
    const scale = Animated.multiply(appear, press);
    return (
        <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
            {h(Animated.View, {
                style: {
                    position: "absolute", right: 12, bottom: BUTTON_BOTTOM,
                    opacity: appear,
                    transform: [{ translateY: Animated.add(shift, float) }, { scale }]
                }
            }, h(Pressable, {
                onPress: openMireiBar,
                onPressIn: () => bounce(0.86),
                onPressOut: () => bounce(1),
                hitSlop: 6,
                accessibilityRole: "button",
                accessibilityLabel: "Mirei AI"
            }, <View style={{
                width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center",
                backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border,
                shadowColor: COLORS.accent, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }
            }}>
                <MireiAvatar state="idle" size={40} still />
            </View>))}
        </View>
    );
}

/** Discord の画面の上に重ねる部品（ボタンとバー） */
export function MireiLayer() {
    const { Animated } = getReactNative();
    if (!Animated) return null;
    Object.assign(COLORS, panelColors());
    return h(Fragment, null, h(MireiChatButton, null), h(MireiBar, null));
}
