/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/callTimer（Vencord, GPL-3.0-or-later）の移植。
 * Windows 版は、接続の状態の欄に自分の通話時間を出し、音声チャンネルの一人ひとりにも時間を出す。
 * iOS 版は、自分が通話に入っている間だけ、画面の上に小さな丸い札で通話時間を出す（指でずらせる。押すとチャンネル名を出し入れ）。
 * 音声チャンネルの一人ひとりの時間・マウスを乗せたときの表示・ロールの色・大きなサーバーの追跡は、
 * Discord の画面の部品を書き換える必要があるので、iOS 版にはない。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { onSettingsChange, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { panelColors } from "../../theme";
import { addOverlayLayer } from "../../ui/overlay";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { applyVoiceStates, type CallState, clampPosition, connectedAtMs, formatDurationMs, syncCall } from "./timer";

const NAME = "CallTimer";

/** 札の初めの位置（画面の上から。Discord の見出しの下あたり） */
const DEFAULT_TOP = 108;
/** 札の大きさの見込み（はかるまでの間に使う） */
const GUESS = { w: 92, h: 30 };

function ResetPosition() {
    const { Pressable, Text, View } = getReactNative();
    return (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ color: COLORS.text, fontSize: 15 }}>札の位置</Text>
                <Text style={{ color: COLORS.muted, fontSize: 12 }}>札は指でずらせます。ずらした位置は覚えておきます。</Text>
            </View>
            {h(Pressable, { onPress: () => updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], posX: -1, posY: -1 }; }), hitSlop: 8 },
                <Text style={{ color: COLORS.accent, fontSize: 14, fontWeight: "600" }}>元に戻す</Text>)}
        </View>
    );
}

export const settings = definePluginSettings({
    format: {
        type: "select",
        label: "時間の書き方",
        options: [
            { label: "30:23:00:42", value: "stopwatch" },
            { label: "30日 23時間 00分 42秒", value: "human" }
        ],
        default: "stopwatch"
    },
    showSeconds: {
        type: "boolean",
        label: "秒も出す",
        description: "オフにすると、札が 1 分ごとに変わるだけになり、目に入りにくくなります",
        default: true
    },
    showChannelName: {
        type: "boolean",
        label: "チャンネルの名前も出す",
        description: "札を押しても出し入れできます",
        default: false
    },
    position: { type: "component", label: "札の位置", component: ResetPosition },
    posX: { type: "number", label: "札の横の位置", default: -1, hidden: true },
    posY: { type: "number", label: "札の縦の位置", default: -1, hidden: true }
});

export const callTimerState = { status: "止まっている", channel: "なし", source: "まだ調べていない" };

// ---- 通話の出入り ----

const store = (name: string) => find(byStoreName(name)) as Record<string, any> | undefined;

function myId(): string | undefined {
    try { return store("UserStore")?.getCurrentUser?.()?.id; } catch { return undefined; }
}

let call: CallState | null = null;
const listeners = new Set<() => void>();
let watchTimer: ReturnType<typeof setInterval> | undefined;
let pendingSync: ReturnType<typeof setTimeout> | undefined;
let misses = 0;
let active = false;

function emit() {
    for (const l of listeners) {
        try { l(); } catch { }
    }
}

function setCall(next: CallState | null) {
    if (next === call) return;
    call = next;
    misses = 0;
    callTimerState.channel = next ? next.channelId : "なし";
    emit();
    // 通話中だけ、取りこぼしがないかときどきストアで確かめる
    if (next && active && !watchTimer) watchTimer = setInterval(() => syncFromStores(false), 5000);
    if (!next && watchTimer) {
        clearInterval(watchTimer);
        watchTimer = undefined;
    }
}

/** Discord のストアから、いま入っている音声チャンネルを読む。ストアが 1 つもなければ undefined */
function readCurrentChannel(): { channelId: string | null; guildId: string | null; } | undefined {
    const rtc = store("RTCConnectionStore");
    const selected = store("SelectedChannelStore");
    const voice = store("VoiceStateStore");
    if (!rtc && !selected && !voice) return undefined;
    let channelId: string | null = null;
    let guildId: string | null = null;
    try {
        channelId = rtc?.getChannelId?.() ?? null;
        if (channelId) {
            callTimerState.source = "RTCConnectionStore";
            guildId = rtc?.getGuildId?.() ?? null;
        }
        if (!channelId) {
            channelId = selected?.getVoiceChannelId?.() ?? null;
            if (channelId) callTimerState.source = "SelectedChannelStore";
        }
        if (!channelId) {
            const me = myId();
            channelId = me ? voice?.getVoiceStateForUser?.(me)?.channelId ?? null : null;
            if (channelId) callTimerState.source = "VoiceStateStore";
        }
        if (channelId && !guildId) guildId = store("ChannelStore")?.getChannel?.(channelId)?.guild_id ?? null;
    } catch (err) {
        log("warn", "CallTimer: 音声チャンネルを読めませんでした", err);
    }
    return { channelId, guildId };
}

/** Discord が覚えている「つないだ時刻」（あれば。途中からプラグインを始めても正しく数えるため） */
function knownJoinedAt(channelId: string): number | null {
    const me = myId();
    if (!me) return null;
    try {
        const voice = store("VoiceStateStore");
        const state = voice?.getVoiceStateForChannel?.(channelId, me) ?? voice?.getVoiceStateForUser?.(me);
        return connectedAtMs(state?.connectedAt, Date.now());
    } catch {
        return null;
    }
}

/**
 * ストアに合わせる。force でなければ、ストアが「通話なし」と 2 回続けて言うまで終わりにしない
 * （つなぎ直しの途中で、一瞬だけ空になることがあるため）。
 */
function syncFromStores(force: boolean) {
    if (!active) return;
    const current = readCurrentChannel();
    if (!current) return;
    if (!current.channelId && call && !force && ++misses < 2) return;
    setCall(syncCall(call, current.channelId, current.guildId, Date.now(), current.channelId ? knownJoinedAt(current.channelId) : null));
}

function onVoiceStates(payload: any) {
    const me = myId();
    const states = payload?.voiceStates;
    if (!me || !Array.isArray(states)) return;
    setCall(applyVoiceStates(call, states, me, Date.now()));
}

function onVoiceChannelSelect(payload: any) {
    // 抜けたとき（channelId が null）だけここで終わりにする。入ったときは音声の状態の知らせを待つ
    if (payload && payload.channelId == null) setCall(null);
}

function onRtcState(payload: any) {
    // 画面共有の接続は数えない
    if (!payload || payload.streamKey || payload.context === "stream") return;
    if (payload.state === "RTC_CONNECTED" && typeof payload.channelId === "string") {
        setCall(syncCall(call, payload.channelId, payload.guildId ?? null, Date.now(), knownJoinedAt(payload.channelId)));
    } else if (payload.state === "RTC_DISCONNECTED") {
        clearTimeout(pendingSync);
        pendingSync = setTimeout(() => syncFromStores(true), 3000);
    }
}

function onConnectionOpen() {
    syncFromStores(true);
}

/** 例外を Discord の出来事の配り手へ投げないように包む */
function safe(label: string, handler: (payload: any) => void) {
    return (payload: any) => {
        try {
            handler(payload);
        } catch (err) {
            log("error", `CallTimer: ${label} の処理でエラーが出ました`, err);
        }
    };
}

const EVENTS: [string, (payload: any) => void][] = [
    ["VOICE_STATE_UPDATES", safe("VOICE_STATE_UPDATES", onVoiceStates)],
    ["VOICE_CHANNEL_SELECT", safe("VOICE_CHANNEL_SELECT", onVoiceChannelSelect)],
    ["RTC_CONNECTION_STATE", safe("RTC_CONNECTION_STATE", onRtcState)],
    ["CONNECTION_OPEN", safe("CONNECTION_OPEN", onConnectionOpen)]
];

// ---- 画面の上の札 ----

function channelLabel(state: CallState) {
    try {
        const channel = store("ChannelStore")?.getChannel?.(state.channelId);
        if (channel?.name) return channel.name as string;
        return state.guildId ? "音声チャンネル" : "通話";
    } catch {
        return "通話";
    }
}

function colors() {
    try { return panelColors(); } catch { return COLORS; }
}

function screenSize() {
    const { Dimensions } = getReactNative();
    const size = Dimensions?.get?.("window");
    return { width: size?.width ?? 390, height: size?.height ?? 844 };
}

const useNative = { useNativeDriver: true };

function CallTimerPill() {
    const React = getReact();
    const { View, Text, Animated, PanResponder } = getReactNative();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        listeners.add(rerender);
        const off = onSettingsChange(rerender);
        return () => { listeners.delete(rerender); off(); };
    }, []);

    const current = call;
    const showSeconds = settings.store.showSeconds;
    // 通話中だけ時計を進める（秒を出さないときは 15 秒ごとで足りる）
    React.useEffect(() => {
        if (!current) return;
        const id = setInterval(rerender, showSeconds ? 1000 : 15000);
        return () => clearInterval(id);
    }, [current?.channelId, current?.joinedAt, showSeconds]);

    const size = React.useRef({ ...GUESS });
    const placement = () => {
        const screen = screenSize();
        const x = settings.store.posX, y = settings.store.posY;
        if (x >= 0 && y >= 0) return clampPosition(x, y, size.current.w, size.current.h, screen.width, screen.height);
        return clampPosition(screen.width - size.current.w - 12, DEFAULT_TOP, size.current.w, size.current.h, screen.width, screen.height);
    };
    const at = React.useRef(placement());
    const pos = React.useRef(Animated?.ValueXY ? new Animated.ValueXY(at.current) : null).current;
    const appear = React.useRef(Animated ? new Animated.Value(0) : null).current;
    const press = React.useRef(Animated ? new Animated.Value(1) : null).current;
    const dragging = React.useRef(false);

    // 出るときはふわっと
    React.useEffect(() => {
        if (!appear || !current) return;
        appear.setValue(0);
        Animated.spring(appear, { toValue: 1, damping: 14, stiffness: 190, ...useNative }).start();
    }, [current?.channelId]);

    // 位置を「元に戻す」で消したときなど、保存した位置が変わったら動かす
    const saved = `${settings.store.posX},${settings.store.posY}`;
    React.useEffect(() => {
        if (!pos || dragging.current) return;
        const next = placement();
        if (next.x === at.current.x && next.y === at.current.y) return;
        at.current = next;
        Animated.spring(pos, { toValue: next, damping: 18, stiffness: 220, ...useNative }).start();
    }, [saved]);

    const bounce = (to: number) => press && Animated.spring(press, { toValue: to, speed: 40, bounciness: 8, ...useNative }).start();
    const pan = React.useRef(pos && PanResponder?.create?.({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e: unknown, g: any) => Math.abs(g.dx) + Math.abs(g.dy) > 4,
        onPanResponderGrant: () => {
            dragging.current = true;
            pos.stopAnimation();
            bounce(0.94);
        },
        onPanResponderMove: (_e: unknown, g: any) => pos.setValue({ x: at.current.x + g.dx, y: at.current.y + g.dy }),
        onPanResponderRelease: (_e: unknown, g: any) => {
            dragging.current = false;
            bounce(1);
            if (Math.abs(g.dx) < 5 && Math.abs(g.dy) < 5) {
                // 押しただけなら、チャンネルの名前を出し入れする
                pos.setValue(at.current);
                settings.store.showChannelName = !settings.store.showChannelName;
                return;
            }
            const screen = screenSize();
            const next = clampPosition(at.current.x + g.dx, at.current.y + g.dy, size.current.w, size.current.h, screen.width, screen.height);
            at.current = next;
            Animated.spring(pos, { toValue: next, damping: 18, stiffness: 220, ...useNative }).start();
            updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], posX: Math.round(next.x), posY: Math.round(next.y) }; });
        },
        onPanResponderTerminate: () => {
            dragging.current = false;
            bounce(1);
            Animated.spring(pos, { toValue: at.current, damping: 18, stiffness: 220, ...useNative }).start();
        }
    })).current;

    if (!current) return null;
    const c = colors();
    const elapsed = formatDurationMs(Date.now() - current.joinedAt, settings.store.format === "human", showSeconds);
    const name = settings.store.showChannelName ? channelLabel(current) : null;

    const body = (
        <View style={{
            flexDirection: "row", alignItems: "center", height: 30, paddingHorizontal: 11, borderRadius: 15,
            backgroundColor: c.card, borderWidth: 1, borderColor: c.border,
            shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }
        }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#23a55a", marginRight: 7 }} />
            <Text style={{ color: c.text, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{elapsed}</Text>
            {name ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, marginLeft: 7, maxWidth: 150 }}>{name}</Text> : null}
        </View>
    );

    const common = {
        accessible: true,
        accessibilityRole: "button",
        accessibilityLabel: `通話時間 ${elapsed}`,
        accessibilityHint: "押すとチャンネルの名前を出し入れします。指でずらせます",
        onLayout: (e: any) => {
            const layout = e?.nativeEvent?.layout;
            if (!(layout?.width > 0)) return;
            size.current = { w: layout.width, h: layout.height };
            // チャンネルの名前を出して札が広がったとき、画面の外へはみ出さないように戻す
            if (!pos || dragging.current) return;
            const screen = screenSize();
            const next = clampPosition(at.current.x, at.current.y, layout.width, layout.height, screen.width, screen.height);
            if (next.x === at.current.x && next.y === at.current.y) return;
            at.current = next;
            Animated.spring(pos, { toValue: next, damping: 18, stiffness: 220, ...useNative }).start();
        }
    };

    return (
        <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
            {pos && appear && press
                ? h(Animated.View, {
                    ...common,
                    ...(pan?.panHandlers ?? {}),
                    style: {
                        position: "absolute", left: 0, top: 0, opacity: appear,
                        transform: [...pos.getTranslateTransform(), { scale: Animated.multiply(appear.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }), press) }]
                    }
                }, body)
                : h(View, { ...common, style: { position: "absolute", left: at.current.x, top: at.current.y } }, body)}
        </View>
    );
}

// ---- 開始と停止 ----

let dispatcher: any;
/** Discord の出来事の配り手を待つのをやめる関数 */
let cancelWait: (() => void) | undefined;
let removeLayer: (() => void) | undefined;

export default definePlugin({
    name: NAME,
    description: "通話に入っている間、通話の時間を画面の上の小さな札で出します",
    note: "Windows 版は接続の状態の欄に自分の通話時間を出し、音声チャンネルの一人ひとりにも時間を出します。iOS 版は自分の通話時間だけを、画面の上の札で出します（指でずらせます。押すとチャンネルの名前を出し入れします）。ほかの人の時間・ロールの色・大きなサーバーの追跡はありません",
    settings,
    start() {
        active = true;
        callTimerState.status = "Discord の出来事を待っています";
        removeLayer = addOverlayLayer(NAME, CallTimerPill);
        cancelWait = waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active || dispatcher) return;
            dispatcher = d;
            for (const [type, handler] of EVENTS) d.subscribe(type, handler);
            callTimerState.status = "動いている";
            // プラグインを始めたときに、もう通話に入っていれば数え始める
            syncFromStores(true);
        });
    },
    stop() {
        active = false;
        cancelWait?.();
        cancelWait = undefined;
        const d = dispatcher;
        dispatcher = undefined;
        if (d) {
            for (const [type, handler] of EVENTS) {
                try { d.unsubscribe?.(type, handler); } catch { }
            }
        }
        clearTimeout(pendingSync);
        pendingSync = undefined;
        setCall(null);
        if (watchTimer) clearInterval(watchTimer);
        watchTimer = undefined;
        removeLayer?.();
        removeLayer = undefined;
        callTimerState.status = "止まっている";
    }
});
