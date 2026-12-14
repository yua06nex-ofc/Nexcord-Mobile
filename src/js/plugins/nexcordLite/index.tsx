/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordLite（Nexcord, GPL-3.0-or-later）の移植。
 * 軽量モード。アニメーションと、GIF・アニメーション絵文字・スタンプの自動再生をまとめて止める。
 * Windows 版はアニメーションを CSS で止めるが、iOS 版には CSS がないので、Discord 自身の「動きを減らす」をオンにする。
 * 自動再生は Windows 版と同じく Discord の設定（GifAutoPlay・AnimateEmoji・AnimateStickers）を変え、
 * 止める前の値を覚えておいて、オフにしたら戻す。
 * メモリは Discord 全体の量は分からないので、スクリプト（Hermes）の分だけを出す。
 * プロフィールの装飾を消すボタン（Declutter）は、iOS 版に Declutter がないので省いた。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";

const NAME = "NexcordLite";

/** [Discord の設定の名前, 保存するときの名前（Windows 版と同じ）, 止めるときの値] */
const MEDIA = [["GifAutoPlay", "gifAutoPlay", false], ["AnimateEmoji", "animateEmoji", false], ["AnimateStickers", "animateStickers", 2]] as const;
type MediaKey = typeof MEDIA[number][1];

export const liteState = { status: "止まっている", motion: "まだ調べていない", media: "まだ調べていない" };

function raw() {
    return getSettings().plugins[NAME] ?? {};
}

function saveRaw(patch: Record<string, unknown>) {
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], ...patch }; });
}

// ---- メモリ（Hermes が数えている、スクリプトの分） ----

function hermesMemory(): { used: number | null; heap: number | null; } {
    try {
        const stats = (globalThis as any).HermesInternal?.getInstrumentedStats?.();
        const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
        return { used: num(stats?.js_allocatedBytes), heap: num(stats?.js_heapSize) };
    } catch {
        return { used: null, heap: null };
    }
}

function megabytes(bytes: number | null) {
    return bytes === null ? "計測できません" : `${Math.round(bytes / 1048576).toLocaleString()} MB`;
}

function Meter(props: { label: string; value: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flex: 1, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, marginRight: 8 }}>
            <Text style={{ color: COLORS.muted, fontSize: 12 }}>{props.label}</Text>
            <Text style={{ color: COLORS.text, fontSize: 18, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] }}>{props.value}</Text>
        </View>
    );
}

function LitePanel() {
    const React = getReact();
    const { View, Text } = getReactNative();
    const [memory, setMemory] = React.useState(hermesMemory());
    React.useEffect(() => {
        const timer = setInterval(() => setMemory(hermesMemory()), 2000);
        return () => clearInterval(timer);
    }, []);
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>メモリ使用量</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginBottom: 8 }}>Discord のスクリプト（Hermes）が使っている量です。2 秒ごとに更新します。</Text>
            <View style={{ flexDirection: "row" }}>
                <Meter label="使っている量" value={megabytes(memory.used)} />
                <Meter label="確保している量" value={megabytes(memory.heap)} />
            </View>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 8 }}>動きを減らす: {liteState.motion}</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12 }}>自動再生: {liteState.media}</Text>
        </View>
    );
}

const settings = definePluginSettings({
    panel: { type: "component", label: "メモリ使用量", component: LitePanel },
    motion: {
        type: "boolean",
        label: "アニメーションと切り替え効果をオフにする",
        description: "Discord の「動きを減らす」をオンにします。オフにすると元の設定に戻ります",
        default: true,
        onChange: () => applyLite()
    },
    media: {
        type: "boolean",
        label: "GIF・アニメーション絵文字・スタンプの自動再生を止める",
        description: "オフにすると元の設定に戻ります。Discord のアカウントの設定なので、ほかの端末にも同じく反映されます",
        default: true,
        onChange: () => applyLite()
    }
});

// ---- Discord の中身 ----

let dispatcher: any;
let active = false;
const waits: (() => void)[] = [];
let retry: ReturnType<typeof setTimeout> | undefined;

const accessibility = () => find(byStoreName("AccessibilityStore")) as Record<string, any> | undefined;
const userSettings = () => find(byProps("GifAutoPlay", "AnimateEmoji")) as Record<string, any> | undefined;

/** Discord の出来事を送る。ほかの出来事の途中で送れなかったら、少しあとでもう一度だけ試す */
function dispatch(action: Record<string, unknown>, again = true) {
    const d = dispatcher;
    if (!d) return false;
    try {
        const result = d.dispatch(action);
        result?.catch?.(() => { });
        return true;
    } catch (err) {
        if (again) {
            clearTimeout(retry);
            retry = setTimeout(() => dispatch(action, false), 50);
        } else {
            log("warn", "NexcordLite: Discord の設定を変えられませんでした", err);
        }
        return false;
    }
}

const MOTION = "ACCESSIBILITY_SET_PREFERS_REDUCED_MOTION";

function limitMotion() {
    const store = accessibility();
    if (!store || !dispatcher) {
        liteState.motion = "Discord の設定がまだ見つかりません";
        return;
    }
    const current = store.rawPrefersReducedMotion;
    if (typeof current === "string" && typeof raw().savedMotion !== "string") saveRaw({ savedMotion: current });
    if (current !== "reduce") dispatch({ type: MOTION, prefersReducedMotion: "reduce" });
    liteState.motion = "減らしている";
}

function restoreMotion() {
    const saved = raw().savedMotion;
    if (typeof saved !== "string") return;
    // Discord の仕組みが見つからないうちは覚えたままにして、次に動いたときに戻す
    if (!dispatcher) return;
    dispatch({ type: MOTION, prefersReducedMotion: saved });
    saveRaw({ savedMotion: undefined });
    liteState.motion = "元に戻した";
}

function setting(mod: Record<string, any> | undefined, name: string) {
    const s = mod?.[name];
    return typeof s?.getSetting === "function" && typeof s?.updateSetting === "function" ? s : undefined;
}

function update(s: any, value: unknown) {
    try {
        s.updateSetting(value)?.catch?.((err: unknown) => log("warn", "NexcordLite: 自動再生の設定を変えられませんでした", err));
    } catch (err) {
        log("warn", "NexcordLite: 自動再生の設定を変えられませんでした", err);
    }
}

function limitMedia() {
    const mod = userSettings();
    if (!mod) {
        liteState.media = "Discord の設定がまだ見つかりません";
        return;
    }
    const saved: Partial<Record<MediaKey, boolean | number>> = {};
    for (const [name, key, value] of MEDIA) {
        const s = setting(mod, name);
        if (!s) continue;
        try {
            const current = s.getSetting();
            saved[key] = current;
            if (current !== value) update(s, value);
        } catch (err) {
            log("warn", `NexcordLite: ${name} を読めませんでした`, err);
        }
    }
    // 止める前の値は、最初に止めたときのものだけを覚える（Windows 版の saved ??= saved と同じ）
    if (raw().savedMedia == null && Object.keys(saved).length) saveRaw({ savedMedia: saved });
    liteState.media = Object.keys(saved).length ? "止めている" : "Discord の設定が見つかりません";
}

function restoreMedia() {
    const saved = raw().savedMedia as Partial<Record<MediaKey, boolean | number>> | undefined;
    if (!saved || typeof saved !== "object") return;
    const mod = userSettings();
    if (!mod) return;
    for (const [name, key] of MEDIA) {
        const s = setting(mod, name);
        const value = saved[key];
        if (s && value !== undefined) update(s, value);
    }
    saveRaw({ savedMedia: undefined });
    liteState.media = "元に戻した";
}

function applyLite(): void {
    if (active && settings.store.motion) limitMotion();
    else restoreMotion();
    if (active && settings.store.media) limitMedia();
    else restoreMedia();
}

export default definePlugin({
    name: NAME,
    description: "軽量モード。アニメーションとメディアの自動再生をまとめてオフにし、メモリの使用量を出します",
    note: "Windows 版はアニメーションを CSS で止めますが、iOS 版は Discord の「動きを減らす」をオンにします（Nexcord の画面の動きはそのままです）。メモリは Discord 全体ではなく、スクリプトの分だけを出します。プロフィールの装飾を消すボタン（Declutter）はありません",
    settings,
    start() {
        active = true;
        liteState.status = "動いている";
        waits.push(waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            if (!active) return;
            dispatcher = d;
            waits.push(waitFor(byStoreName("AccessibilityStore"), () => {
                if (active && settings.store.motion) limitMotion();
            }));
        }));
        waits.push(waitFor(byProps("GifAutoPlay", "AnimateEmoji"), () => {
            if (active && settings.store.media) limitMedia();
        }));
    },
    stop() {
        active = false;
        for (const off of waits.splice(0)) {
            try { off(); } catch { }
        }
        clearTimeout(retry);
        retry = undefined;
        restoreMotion();
        restoreMedia();
        liteState.status = "止まっている";
    }
});
