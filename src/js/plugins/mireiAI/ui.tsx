/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/mireiAI.desktop/components.tsx の移植。
 * Windows 版はチャット欄のボタンからモーダルを開く。iOS 版は入力欄の上に浮かぶ雲のボタンから、
 * 下からせり上がるバー（シート）を開く。Mirei の絵（待機中・考え中・返信中）は動く WebP。
 */

import { getSettings, onSettingsChange, updateSettings } from "../../api/settings";
import { haptic } from "../../native/haptics";
import { canPickImage, canShareFile, pickImageForAI, shareFile } from "../../native/media";
import { copyToClipboard } from "../../native/modules";
import { panelColors, solidPalette, themeSettings } from "../../theme";
import { useDecorLoop } from "../../ui/decor";
import { Icon } from "../../ui/icons";
import { COLORS, withAlpha } from "../../ui/panelColors";
import { Fragment, getReact, getReactNative, h } from "../../ui/react";
import { canReadChannel, currentChannel, type MireiAnswer, type MireiTask, runMirei } from "./api";
import { ChatFoot, ChatGlass, installChatGlass } from "../../ui/ChatGlass";
import { setScreenFoot } from "../../theme/gradient";
import { getBoundary } from "../../ui/overlay";
import { LiquidGlass } from "../../ui/LiquidGlass";
import { chatInputState, onChatInputChange, setChatBackdrop, setChatBanner } from "./chatInput";
import { extractFiles, fileBase64, fileSize, type MireiFile } from "./files";
import { type ChannelImage, channelImages, fetchImage, jpegDataUrl, type MireiImage } from "./images";
import { BUTTON_BOTTOM, buttonShift, decideTuck, dragPosition, type MireiState, STATE_CAPTIONS, TUCK_SHIFT, typewriterStep } from "./motion";
import { settings } from "./settings";

declare const NEXCORD_VERSION: string;

/** 画面の下の帯。入力欄の様子が変わったら描き直す */
function ChatFootSlot() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onChatInputChange(rerender), []);
    return h(getBoundary(), null, h(ChatFoot, { gap: chatInputState.measuredGap, mounted: chatInputState.mounted }));
}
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
    const { Image, Animated, Easing } = getReactNative();
    // iOS の Discord では動く WebP が動かないので、静かな絵を React Native の動きで動かす
    const t = React.useRef(Animated ? new Animated.Value(0) : null).current;
    // 待っているときの動きは飾りなので、節電中は数秒で休む。考え中・返信中は動きで状態を知らせるので止めない
    useDecorLoop(() => {
        if (!t || props.still) return null;
        t.setValue(0);
        const duration = props.state === "thinking" ? 700 : props.state === "replying" ? 420 : 1800;
        const ease = Easing?.inOut?.(Easing.sin);
        return Animated.loop(Animated.sequence([
            Animated.timing(t, { toValue: 1, duration, easing: ease, ...useNative }),
            Animated.timing(t, { toValue: 0, duration, easing: ease, ...useNative })
        ]));
    }, [props.state, props.still], { always: props.state !== "idle", settle: () => t && Animated.timing(t, { toValue: 0, duration: 400, ...useNative }).start() });
    if (!Image) return null;
    const style = { width: props.size, height: Math.round(props.size * RATIO) };
    const image = h(Image, { source: { uri: stillUri() }, style, resizeMode: "contain", accessibilityLabel: "Mirei" });
    if (!t || props.still) return image;
    const lift = props.size * (props.state === "replying" ? 0.06 : 0.035);
    const transform: any[] = [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -lift] }) }];
    if (props.state === "thinking") transform.push({ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["-5deg", "5deg"] }) });
    else transform.push({ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, props.state === "replying" ? 1.05 : 1.02] }) });
    return h(Animated.View, { style: { transform } }, image);
}

function SmallButton(props: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean; }) {
    const React = getReact();
    const { Pressable, Text, View, Animated } = getReactNative();
    const scale = React.useRef(Animated ? new Animated.Value(1) : null).current;
    const press = (to: number) => scale && Animated.spring(scale, { toValue: to, speed: 40, bounciness: 8, ...useNative }).start();
    const inner = (
        <Text style={{ color: props.primary ? "#ffffff" : COLORS.text, fontSize: 13, fontWeight: "600" }}>{props.label}</Text>
    );
    const box = {
        paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, alignItems: "center", justifyContent: "center",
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
export function MireiPanel(props: { channelId?: string; compact?: boolean; initialTask?: MireiTask; }) {
    const React = getReact();
    const { View, Text, TextInput, Pressable, ActivityIndicator, Image, ScrollView } = getReactNative();
    const [state, setState] = React.useState<MireiState>("idle");
    const [image, setImage] = React.useState<MireiImage | null>(null);
    const [loadingImage, setLoadingImage] = React.useState(false);
    const [gallery, setGallery] = React.useState<ChannelImage[] | null>(null);
    const [files, setFiles] = React.useState<MireiFile[]>([]);
    const [fileNote, setFileNote] = React.useState<string | null>(null);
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
        setFiles([]);
        setFileNote(null);
        runMirei(task, channelId)
            .then(result => {
                if (!alive.current) return;
                // ファイルは取り出して、下にカードで出す
                const parsed = extractFiles(result.text);
                setShown(0);
                setFiles(parsed.files);
                setAnswer({ ...result, text: parsed.text || "ファイルを作りました。" });
                setState("replying");
            })
            .catch((err: unknown) => {
                if (!alive.current) return;
                setError(err instanceof Error ? err.message : String(err));
                setState("idle");
            });
    };

    // 画像を付ける：iPhone の写真から
    const pickPhoto = async () => {
        if (loadingImage) return;
        setLoadingImage(true);
        setGallery(null);
        try {
            const result = await pickImageForAI();
            if (!alive.current) return;
            if ("base64" in result) setImage({ dataUrl: jpegDataUrl(result.base64), label: "写真" });
            else if (result.error !== "cancelled") setError(result.error === "unsupported" ? "写真を選ぶには、新しい IPA（NexcordTweak 0.0.15 以上）が必要です。" : `写真を読めませんでした（${result.error || "不明なエラー"}）`);
        } finally {
            if (alive.current) setLoadingImage(false);
        }
    };
    // 画像を付ける：いまのチャンネルに貼られた画像から
    const attachChannelImage = async (item: ChannelImage) => {
        setGallery(null);
        setLoadingImage(true);
        try {
            const dataUrl = await fetchImage(item.url);
            if (alive.current) setImage({ dataUrl, label: `${item.author} の画像` });
        } catch (err) {
            if (alive.current) setError(err instanceof Error ? err.message : String(err));
        } finally {
            if (alive.current) setLoadingImage(false);
        }
    };
    const toggleGallery = () => {
        if (gallery) return setGallery(null);
        const list = channelId && readable ? channelImages(channelId) : [];
        if (!list.length) return setError("このチャンネルの最近のメッセージに、画像が見つかりませんでした。");
        setError(null);
        setGallery(list);
    };
    const share = async (file: MireiFile) => {
        const result = await shareFile(file.name, fileBase64(file));
        if (!alive.current) return;
        if (result.ok) setFileNote(`${file.name} を保存・共有しました。`);
        else if (!result.cancelled) setFileNote(result.error === "unsupported" ? "保存するには、新しい IPA（NexcordTweak 0.0.15 以上）が必要です。中身はコピーできます。" : `保存できませんでした（${result.error || "不明なエラー"}）`);
    };

    // バナーから開いたときは、押した操作をすぐ始める（Windows 版のメニューから開くときと同じ）
    React.useEffect(() => {
        if (props.initialTask) run(props.initialTask);
    }, []);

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
            <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4, paddingHorizontal: 6 }}>
                <MireiAvatar state={state} size={72} />
                <View style={{ flex: 1, marginLeft: 10, padding: 10, borderRadius: 14, borderTopLeftRadius: 4, backgroundColor: COLORS.card }}>
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                        {busy && ActivityIndicator ? <ActivityIndicator color={COLORS.accent} size="small" style={{ marginRight: 6 }} /> : null}
                        <Text style={{ color: error ? COLORS.danger : COLORS.text, fontSize: 14 }}>{error ? "うまくいきませんでした。" : STATE_CAPTIONS[state]}</Text>
                    </View>
                </View>
            </View>

            {channelId && !readable ? <Text style={{ color: COLORS.muted, fontSize: 13, textAlign: "center", marginBottom: 4 }}>DM は初期設定では読みません。Mirei AI の設定で「DM とグループ DM も読む」をオンにすると使えます。</Text> : null}
            {!channelId ? <Text style={{ color: COLORS.muted, fontSize: 13, textAlign: "center", marginBottom: 4 }}>チャンネルを開くと、要約と下書きが使えます。</Text> : null}

            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                <SmallButton label="未読を要約" primary disabled={busy || !readable} onPress={() => run({ kind: "unread" })} />
                <SmallButton label="3 行まとめ" disabled={busy || !readable} onPress={() => run({ kind: "threeLines" })} />
                <SmallButton label="下書き" disabled={busy || !readable} onPress={() => run({ kind: "draft", instruction: text })} />
            </View>

            <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 8, marginHorizontal: 4 }}>
                {TextInput ? <TextInput
                    value={input}
                    onChangeText={setInput}
                    multiline
                    placeholder="Mirei に聞く・訳したい文"
                    placeholderTextColor={COLORS.muted}
                    style={{ flex: 1, color: COLORS.text, fontSize: 15, minHeight: 42, maxHeight: 110, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}
                /> : null}
                <SmallButton label="聞く" primary disabled={busy || loadingImage || (!text && !image)} onPress={() => run({ kind: "ask", question: text, image: image ?? undefined })} />
            </View>

            {/* 画像を付ける */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", marginTop: 2 }}>
                <SmallButton label="翻訳" disabled={busy || !text} onPress={() => run({ kind: "translate", text })} />
                <SmallButton label="解説" disabled={busy || !text} onPress={() => run({ kind: "explain", text })} />
                {canPickImage() ? <SmallButton label="写真" disabled={busy || loadingImage} onPress={pickPhoto} /> : null}
                {readable ? <SmallButton label={gallery ? "閉じる" : "チャットの画像"} disabled={busy || loadingImage} onPress={toggleGallery} /> : null}
                {loadingImage && ActivityIndicator ? <ActivityIndicator color={COLORS.accent} size="small" style={{ marginLeft: 6 }} /> : null}
            </View>
            {gallery && ScrollView ? h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, style: { marginTop: 4, marginHorizontal: 4 } },
                gallery.map((item, i) => h(Pressable, { key: item.url + i, onPress: () => attachChannelImage(item), style: { marginRight: 8 } },
                    <View style={{ width: 84, height: 84, borderRadius: 12, overflow: "hidden", borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }}>
                        {Image ? h(Image, { source: { uri: item.url }, style: { width: "100%", height: "100%" }, resizeMode: "cover" }) : null}
                        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 4, paddingVertical: 2, backgroundColor: "rgba(0,0,0,0.55)" }}>
                            <Text numberOfLines={1} style={{ color: "#ffffff", fontSize: 10 }}>{item.author}</Text>
                        </View>
                    </View>))) : null}
            {image ? (
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, marginHorizontal: 4, padding: 8, borderRadius: 12, borderWidth: 1, borderColor: COLORS.accent, backgroundColor: COLORS.card }}>
                    {Image ? h(Image, { source: { uri: image.dataUrl }, style: { width: 48, height: 48, borderRadius: 8, marginRight: 10 }, resizeMode: "cover" }) : null}
                    <View style={{ flex: 1 }}>
                        <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: "600" }}>{image.label}を付けました</Text>
                        <Text style={{ color: COLORS.muted, fontSize: 12 }}>「聞く」で画像について質問できます（空のままなら説明します）</Text>
                    </View>
                    {h(Pressable, { onPress: () => setImage(null), hitSlop: 10 }, <Text style={{ color: COLORS.muted, fontSize: 18, marginLeft: 8 }}>×</Text>)}
                </View>
            ) : null}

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
            {answer && files.length && shown >= answer.text.length ? files.map(file => h(View, {
                key: file.name,
                style: { flexDirection: "row", alignItems: "center", marginTop: 8, marginHorizontal: 4, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card }
            },
                <View style={{ width: 38, height: 46, borderRadius: 8, marginRight: 12, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.accent }}>
                    <Text style={{ color: "#ffffff", fontSize: 11, fontWeight: "800" }}>{(file.name.split(".").pop() ?? "").slice(0, 4).toUpperCase()}</Text>
                </View>,
                <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: COLORS.text, fontSize: 15, fontWeight: "600" }}>{file.name}</Text>
                    <Text style={{ color: COLORS.muted, fontSize: 12 }}>{fileSize(file)}</Text>
                </View>,
                canShareFile() ? h(Pressable, { onPress: () => share(file), hitSlop: 8 }, <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: "700", marginLeft: 10 }}>保存・共有</Text>) : null,
                h(Pressable, { onPress: () => setFileNote(copyToClipboard(file.content) !== null ? `${file.name} の中身をコピーしました。` : "コピーできませんでした。"), hitSlop: 8 },
                    <Text style={{ color: COLORS.accent, fontSize: 14, marginLeft: 12 }}>コピー</Text>)
            )) : null}
            {fileNote ? <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 6, marginHorizontal: 6 }}>{fileNote}</Text> : null}
        </View>
    );
}

// ---- バー（下からせり上がるシート） ----

let barOpen = false;
let barTask: MireiTask | undefined;
let barSession = 0;
const barListeners = new Set<() => void>();
/** バーを開く。task を渡すと、開いてすぐその操作を始める */
export function openMireiBar(task?: MireiTask) {
    barOpen = true;
    barTask = task;
    barSession++;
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
                    h(MireiPanel, { key: barSession, channelId, compact: true, initialTask: barTask }),
                    <Text style={{ color: COLORS.muted, fontSize: 11, textAlign: "center", marginTop: 14 }}>Mirei AI for Nexcord ・ 開発元 NEX</Text>))}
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

const TUCKED_KEY = "chatButtonTucked";

function MireiChatButton() {
    const React = getReact();
    const { View, Text, Animated, Easing, PanResponder } = getReactNative();
    const visible = useChatVisible() && settings.store.showChatButton;
    const keyboard = useKeyboardHeight();
    const appear = React.useRef(new Animated.Value(0)).current;
    const press = React.useRef(new Animated.Value(1)).current;
    const shift = React.useRef(new Animated.Value(0)).current;
    const float = React.useRef(new Animated.Value(0)).current;
    const savedTucked = getSettings().plugins.MireiAI?.[TUCKED_KEY] === true;
    const slideX = React.useRef(new Animated.Value(savedTucked ? TUCK_SHIFT : 0)).current;
    const tucked = React.useRef(savedTucked);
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

    // 待っている間は、ふわふわ浮かぶ（節電中は数秒で休む）
    useDecorLoop(() => visible ? Animated.loop(Animated.sequence([
        Animated.timing(float, { toValue: -4, duration: 2000, easing: Easing?.inOut?.(Easing.sin), ...useNative }),
        Animated.timing(float, { toValue: 0, duration: 2000, easing: Easing?.inOut?.(Easing.sin), ...useNative })
    ])) : null, [visible], { settle: () => Animated.timing(float, { toValue: 0, duration: 400, ...useNative }).start() });

    const bounce = (to: number) => Animated.spring(press, { toValue: to, speed: 40, bounciness: 10, ...useNative }).start();
    const setTucked = (value: boolean) => {
        Animated.spring(slideX, { toValue: value ? TUCK_SHIFT : 0, damping: 15, stiffness: 190, ...useNative }).start();
        if (tucked.current === value) return;
        tucked.current = value;
        updateSettings(s => { s.plugins.MireiAI = { ...s.plugins.MireiAI, [TUCKED_KEY]: value }; });
    };

    // 右へはらうと画面の端にしまい、左へ引き出すと戻る。押すとバーを開く（しまっているときは出す）
    const pan = React.useRef(PanResponder?.create?.({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e: unknown, g: any) => Math.abs(g.dx) > 4,
        onPanResponderGrant: () => {
            bounce(0.9);
            slideX.stopAnimation();
        },
        onPanResponderMove: (_e: unknown, g: any) => slideX.setValue(dragPosition(tucked.current, g.dx)),
        onPanResponderRelease: (_e: unknown, g: any) => {
            bounce(1);
            const result = decideTuck(tucked.current, g.dx, g.dy, g.vx);
            if (result === "tap") {
                if (tucked.current) setTucked(false);
                else openMireiBar();
                return;
            }
            setTucked(result);
        },
        onPanResponderTerminate: () => {
            bounce(1);
            setTucked(tucked.current);
        }
    })).current;

    if (!rendered && !visible) return null;
    const scale = Animated.multiply(appear, press);
    const handleOpacity = slideX.interpolate({ inputRange: [0, TUCK_SHIFT], outputRange: [0, 1], extrapolate: "clamp" });
    return (
        <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
            {h(Animated.View, {
                ...(pan?.panHandlers ?? {}),
                accessible: true,
                accessibilityRole: "button",
                accessibilityLabel: "Mirei AI",
                accessibilityHint: "右へはらうと画面の端にしまえます",
                style: {
                    position: "absolute", right: 12, bottom: BUTTON_BOTTOM,
                    flexDirection: "row", alignItems: "center", paddingLeft: 18,
                    opacity: appear,
                    transform: [{ translateX: slideX }, { translateY: Animated.add(shift, float) }, { scale }]
                }
            },
            // しまったときに見える取っ手
            h(Animated.View, {
                style: {
                    position: "absolute", left: 0, width: 16, height: 38, borderRadius: 8, alignItems: "center", justifyContent: "center",
                    backgroundColor: COLORS.accent, opacity: handleOpacity
                }
            }, <Text style={{ color: "#ffffff", fontSize: 15, fontWeight: "800", marginTop: -2 }}>‹</Text>),
            <View style={{
                width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center",
                backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border,
                shadowColor: COLORS.accent, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }
            }}>
                <MireiAvatar state="idle" size={40} still />
            </View>)}
        </View>
    );
}

// ---- 入力欄の中のバー ----

let bannerHidden = false;
let pluginActive = false;
const bannerListeners = new Set<() => void>();
function emitBanner() {
    for (const l of bannerListeners) {
        try { l(); } catch { }
    }
}
/** プラグインの開始・停止で、バーを出したり消したりする（入力欄の中の枠にも登録する） */
export function setMireiActive(active: boolean) {
    pluginActive = active;
    setChatBanner(active ? MireiChatBar : undefined);
    // 入力欄の後ろの Liquid Glass 風のガラス（チャットの見た目が「Liquid Glass」のとき。バーと同じ箱に入れる）
    if (active) {
        try { installChatGlass(); } catch { }
    }
    setChatBackdrop(active ? ChatGlass : undefined);
    setScreenFoot(active ? ChatFootSlot : undefined);
    emitBanner();
}

function useBannerVersion() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        bannerListeners.add(rerender);
        const offSettings = onSettingsChange(rerender);
        const offInput = onChatInputChange(rerender);
        return () => { bannerListeners.delete(rerender); offSettings(); offInput(); };
    }, []);
}

const bannerOn = () => pluginActive && !bannerHidden && settings.store.showBanner;

/**
 * Windows 版のバー（src/equicordplugins/mireiAI.desktop/bar.tsx）と同じ 4 つの操作。
 * iPhone の幅に横に流さずに収まるよう、画面の名前は短くする（読み上げは Windows 版と同じ名前）
 */
const BAR_ACTIONS: { label: string; full: string; task?: MireiTask; needsChannel: boolean; }[] = [
    { label: "要約", full: "未読を要約", task: { kind: "unread" }, needsChannel: true },
    { label: "3行で", full: "3行でまとめる", task: { kind: "threeLines" }, needsChannel: true },
    { label: "下書き", full: "返信を下書き", task: { kind: "draft", instruction: "" }, needsChannel: true },
    { label: "質問", full: "質問する", needsChannel: false }
];

/** チャットの見た目が Liquid Glass のときの、ガラスの色のもとにするアクセント色（そうでなければ undefined） */
function glassAccent(): string | undefined {
    const theme = themeSettings();
    if (theme.preset === "discord" || theme.chatStyle !== "glass") return undefined;
    return solidPalette()?.accent;
}

function BarAction(props: { label: string; full: string; onPress: () => void; disabled?: boolean; glass?: string; }) {
    const { Pressable, Text, View } = getReactNative();
    // Liquid Glass のときは、すき通ったカプセル（ぼかしは入力欄の後ろのガラスに任せて、ここでは使わない）
    const face = props.glass
        ? { height: 26, paddingHorizontal: 11, borderRadius: 13, justifyContent: "center" }
        : { height: 26, paddingHorizontal: 10, borderRadius: 13, justifyContent: "center", backgroundColor: withAlpha(COLORS.sel, 0.1), borderWidth: 1, borderColor: withAlpha(COLORS.sel, 0.24) };
    return h(Pressable, {
        onPress: props.disabled ? undefined : props.onPress,
        hitSlop: 4,
        accessibilityRole: "button",
        accessibilityLabel: props.full,
        accessibilityState: { disabled: !!props.disabled },
        style: ({ pressed }: { pressed: boolean; }) => ({ marginRight: 5, opacity: props.disabled ? 0.4 : pressed ? 0.6 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] })
    },
    <View style={face}>
        {props.glass ? <LiquidGlass radius={13} accent={props.glass} variant="clear" /> : null}
        <Text style={{ color: COLORS.text, fontSize: 12.5, fontWeight: "700", letterSpacing: -0.1 }}>{props.label}</Text>
    </View>);
}

/**
 * Mirei AI のバー（Windows 版の入力欄の下のバーと同じ並び）。
 * ふだんは入力欄の中（文字の欄のすぐ下）に入る。floating のときは、入力欄の上に浮かべる（入力欄の中に入れられない版）
 */
export function MireiChatBar(props: { floating?: boolean; } = {}) {
    const { View, Text, ScrollView, Pressable } = getReactNative();
    useBannerVersion();
    if (!bannerOn()) return null;

    Object.assign(COLORS, panelColors());
    const channel = currentChannel();
    const readable = !!channel && canReadChannel(channel.id);
    const run = (task?: MireiTask) => {
        haptic("light");
        openMireiBar(task);
    };
    const floating = props.floating;
    const { Dimensions } = getReactNative();
    // 幅の狭い iPhone（SE など）では「Mirei」の字を省き、絵だけにする
    const narrow = (Dimensions?.get?.("window")?.width ?? 390) < 380;
    // 浮かべるバーは入力欄のガラスの外なので、ふだんの札のまま
    const glass = floating ? undefined : glassAccent();
    return (
        <View style={{
            flexDirection: "row", alignItems: "center", height: 38, paddingLeft: 8, paddingRight: 0,
            ...(floating
                ? { backgroundColor: COLORS.card, borderRadius: 19, borderWidth: 1, borderColor: COLORS.border, shadowColor: "#000", shadowOpacity: 0.28, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }
                : { marginTop: 1, marginBottom: 3, borderTopWidth: 1, borderTopColor: withAlpha(COLORS.text, 0.07) })
        }}>
            {h(Pressable, {
                onPress: () => run(),
                hitSlop: 6,
                accessibilityRole: "button",
                accessibilityLabel: "Mirei AI を開く",
                style: ({ pressed }: { pressed: boolean; }) => ({ flexDirection: "row", alignItems: "center", opacity: pressed ? 0.6 : 1 })
            },
            <View style={glass
                ? { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" }
                : { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: withAlpha(COLORS.sel, 0.14), borderWidth: 1, borderColor: withAlpha(COLORS.sel, 0.3) }}>
                {glass ? <LiquidGlass radius={12} accent={glass} variant="clear" sheen={false} /> : null}
                <Icon name="mirei" size={16} color={COLORS.sel} active />
            </View>,
            narrow ? null : <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "800", marginLeft: 6, letterSpacing: -0.2 }}>Mirei</Text>)}
            <View style={{ width: 1, height: 16, backgroundColor: withAlpha(COLORS.text, 0.12), marginHorizontal: 8 }} />
            {h(ScrollView, { horizontal: true, showsHorizontalScrollIndicator: false, keyboardShouldPersistTaps: "handled", style: { flex: 1 }, contentContainerStyle: { alignItems: "center", paddingRight: 4 } },
                ...BAR_ACTIONS.map(action => h(BarAction, {
                    key: action.label,
                    label: action.label,
                    full: action.full,
                    disabled: action.needsChannel && !readable,
                    glass,
                    onPress: () => run(action.task)
                })))}
            {h(Pressable, {
                onPress: () => { bannerHidden = true; emitBanner(); },
                hitSlop: 10,
                accessibilityRole: "button",
                accessibilityLabel: "バーを隠す（Discord を再起動すると戻ります）",
                style: ({ pressed }: { pressed: boolean; }) => ({ width: 32, height: 32, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })
            }, <Icon name="close" size={13} color={COLORS.muted} strokeWidth={2.2} />)}
        </View>
    );
}

/** 入力欄の中に入れられない版で、入力欄の上に浮かべるバー（キーボードを開いている間は隠す） */
function FloatingBanner() {
    const React = getReact();
    const { Animated } = getReactNative();
    useBannerVersion();
    const keyboard = useKeyboardHeight();
    const show = bannerOn() && chatInputState.mounted > 0 && keyboard.value === 0;
    const appear = React.useRef(Animated ? new Animated.Value(0) : null).current;
    React.useEffect(() => {
        if (!appear) return;
        if (show) Animated.spring(appear, { toValue: 1, damping: 14, stiffness: 170, ...useNative }).start();
        else appear.setValue(0);
    }, [show]);
    if (!show || !appear) return null;
    return h(Animated.View, {
        style: {
            position: "absolute", left: 10, right: 10, bottom: BUTTON_BOTTOM - 8,
            opacity: appear,
            transform: [{ translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }]
        }
    }, h(MireiChatBar, { floating: true }));
}

// ---- Mirei AI について ----

const ABOUT_ROWS: [string, string, string?][] = [
    ["システム名称", "Mirei AI for Nexcord"],
    ["開発者", "ゆづき 𝒀𝒖𝒛𝒖"],
    ["Discord", "@yuzuki06.jp"],
    ["GitHub", "@yua06nex-ofc", "https://github.com/yua06nex-ofc"],
    ["運営", "Axiethic Ltd（イギリス）"],
    ["開発元", "NEX"]
];

/** 設定のプラグインのページに出す、Mirei AI の紹介 */
export function MireiAbout() {
    const { View, Text, Image, Pressable, Linking } = getReactNative();
    return (
        <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
            <View style={{ alignItems: "center", paddingVertical: 14, borderRadius: 16, backgroundColor: "#f4f7ff", marginBottom: 10 }}>
                {Image ? h(Image, { source: { uri: assetUri("logo.png") }, style: { width: 240, height: 74 }, resizeMode: "contain", accessibilityLabel: "Mirei AI for Nexcord" }) : null}
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 13, marginBottom: 8 }}>
                Nexcord に組み込まれた AI アシスタントです。API キーはこの iPhone の中にだけ保存し、Discord のメッセージは、使ったときにだけ自分で選んだ AI サービスへ送ります。
            </Text>
            {ABOUT_ROWS.map(([label, value, url], i) => h(Pressable, {
                key: label,
                disabled: !url,
                onPress: url ? () => Linking?.openURL?.(url) : undefined,
                style: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: COLORS.border }
            },
            <Text style={{ color: COLORS.muted, fontSize: 14 }}>{label}</Text>,
            <Text style={{ color: url ? COLORS.accent : COLORS.text, fontSize: 14 }}>{value}</Text>))}
        </View>
    );
}

/** Discord の画面の上に重ねる部品（ボタンとバー） */
export function MireiLayer() {
    const { Animated } = getReactNative();
    if (!Animated) return null;
    Object.assign(COLORS, panelColors());
    // バーを出しているときは、雲のボタンは出さない（どちらも Mirei を開くので、1 つにする）
    return h(Fragment, null, h(MireiBannerOrButton, null), h(MireiBar, null));
}

function MireiBannerOrButton() {
    useBannerVersion();
    if (!bannerOn()) return h(MireiChatButton, null);
    // 入力欄の中に入れられたときは、上の層には何も出さない
    if (chatInputState.placement === "inside") return null;
    if (chatInputState.placement === "outside") return h(FloatingBanner, null);
    // 入力欄の部品が見つからない版では、雲のボタンだけを出す
    return chatInputState.wrapped.length ? null : h(MireiChatButton, null);
}
