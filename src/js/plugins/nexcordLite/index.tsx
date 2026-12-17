/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordLite（Nexcord, GPL-3.0-or-later）の移植。
 * iOS 版の軽量モードは電池向け。Discord の絵文字・GIF・スタンプの動きと見た目には手を入れず、次のことをする。
 *   ・動きの書き換えを 1 秒 60 回までにする（ProMotion の iPhone。tweak/Sources/Device.m、0.0.16 から）
 *   ・Nexcord 自身がずっと動かしている飾り（Mirei の雲のふわふわなど）を、数秒で休ませる（../../power）
 *   ・裏にいる間と低電力モードでは、Nexcord の定期的な処理（通信・背景の切り替え）を休む
 *   ・ホーム画面に戻ったら、使っていないメモリを iOS に返す（閉じられて開き直すと電池を使うため。15 分に 1 回まで）
 *   ・電池の残り・充電・低電力モード・温度を見せ、真っ黒の背景（有機 EL で電池が長持ち）にワンタップで切り替える
 * 前の版の軽量モードは「動きを減らす」と自動再生を止めていたので、そのとき覚えた元の値があれば戻す。
 */

import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { getSettings, onSettingsChange, updateSettings } from "../../api/settings";
import { log } from "../../logger";
import { byProps, byStoreName, find, waitFor } from "../../metro";
import { type NativeResult, requestTweak, tweakSupports } from "../../native/commands";
import { onNativeEvent } from "../../native/events";
import { deviceStrained, onPowerChange, powerInfoFrom, powerSnapshot, setAppActive, setPowerInfo, setPowerSaver } from "../../power";
import { themeSettings } from "../../theme";
import { Cell, PrimaryButton } from "../../ui/controls";
import { COLORS } from "../../ui/panelColors";
import { getReact, getReactNative, h } from "../../ui/react";
import { reloadDiscord, RELOAD_FAILED } from "../../ui/ThemeSection";
import { batteryLabel, chargeLabel, FRAME_CAP, frameCapLine, isOledBlack, oledPatch, savedTheme, shouldTrimNow, thermalLabel } from "./battery";
import { ago, megabytes, type TrimRecord, trimRecord } from "./memory";

const NAME = "NexcordLite";

/** [Discord の設定の名前, 前の版が保存した名前] */
const MEDIA = [["GifAutoPlay", "gifAutoPlay"], ["AnimateEmoji", "animateEmoji"], ["AnimateStickers", "animateStickers"]] as const;
type MediaKey = typeof MEDIA[number][1];

export const liteState = { status: "止まっている", trims: 0, last: "まだ返していない", restored: "なし", frameCap: "まだ設定していない", power: "まだ分からない" };

function raw() {
    return getSettings().plugins[NAME] ?? {};
}

function saveRaw(patch: Record<string, unknown>) {
    updateSettings(s => { s.plugins[NAME] = { ...s.plugins[NAME], ...patch }; });
}

export const canTrim = () => tweakSupports("trimMemory");

// ---- メモリ ----

function hermesMemory(): number | null {
    try {
        const used = (globalThis as any).HermesInternal?.getInstrumentedStats?.()?.js_allocatedBytes;
        return typeof used === "number" && Number.isFinite(used) ? used : null;
    } catch {
        return null;
    }
}

function inCall() {
    try {
        const store = find(byStoreName("SelectedChannelStore")) as { getVoiceChannelId?(): string | null; } | undefined;
        return !!store?.getVoiceChannelId?.();
    } catch {
        return false;
    }
}

function remember(result: NativeResult) {
    const record = trimRecord(result);
    if (!result.ok || !record) return null;
    liteState.trims++;
    liteState.last = `${megabytes(record.freed)} を返した（${megabytes(record.before)} → ${megabytes(record.after)}）`;
    return record;
}

let active = false;
let lastBackgroundTrim = 0;

/** バックグラウンドに入ったら tweak に頼む。tweak は少し待って、まだ戻っていなければ返す */
function onBackground() {
    if (!active || !canTrim() || !settings.store.trimInBackground) return;
    if (inCall()) {
        liteState.last = "通話中なので返さなかった";
        return;
    }
    const now = Date.now();
    if (!shouldTrimNow(now, lastBackgroundTrim)) return;
    lastBackgroundTrim = now;
    requestTweak("trimMemory", { background: true }, 60_000).then(remember, () => { });
}

// ---- 電池 ----

const canReadPower = () => tweakSupports("powerState");
const canCapFrames = () => tweakSupports("setFrameCap");
let frameCapResult: { cap?: number; screenMax?: number; } = {};
let sentCap: number | undefined;

function refreshPower() {
    if (!canReadPower()) return;
    requestTweak("powerState", {}, 5000).then(result => {
        if (!result.ok) return;
        setPowerInfo(powerInfoFrom(result));
        if (typeof result.screenMax === "number") frameCapResult = { ...frameCapResult, screenMax: result.screenMax };
        const info = powerSnapshot().info;
        liteState.power = `${batteryLabel(info)}・${chargeLabel(info)}・低電力モード${info.lowPower ? "オン" : "オフ"}・温度${thermalLabel(info)}`;
    }, () => { });
}

/** 画面の書き換えの上限を tweak に伝える（変わったときだけ） */
function applyFrameCap() {
    const cap = active && settings.store.frameCap ? FRAME_CAP : 0;
    if (!canCapFrames() || cap === sentCap) return;
    sentCap = cap;
    requestTweak("setFrameCap", { fps: cap }, 5000).then(result => {
        if (!result.ok) {
            liteState.frameCap = "tweak が上限をかけられなかった";
            return;
        }
        frameCapResult = { cap: Number(result.cap) || 0, screenMax: Number(result.screenMax) || undefined };
        liteState.frameCap = cap ? `1 秒 ${cap} 回まで（画面の最大 ${frameCapResult.screenMax ?? "?"}、${Number(result.links) || 0} 個にかけた）` : "かけていない";
    }, () => { });
}

function applySaver() {
    setPowerSaver({ saver: active, restDecor: settings.store.restDecor, pauseWork: settings.store.pauseWork });
    applyFrameCap();
}

// ---- 前の版が止めていた設定を戻す ----

let dispatcher: any;

function restoreMotion() {
    const saved = raw().savedMotion;
    if (typeof saved !== "string" || !dispatcher) return;
    try {
        dispatcher.dispatch({ type: "ACCESSIBILITY_SET_PREFERS_REDUCED_MOTION", prefersReducedMotion: saved })?.catch?.(() => { });
        saveRaw({ savedMotion: undefined });
        liteState.restored = liteState.restored === "なし" ? "動きを減らす" : `${liteState.restored}・動きを減らす`;
    } catch (err) {
        log("warn", "NexcordLite: 「動きを減らす」を戻せませんでした", err);
    }
}

function restoreMedia(mod: Record<string, any> | undefined) {
    const saved = raw().savedMedia as Partial<Record<MediaKey, boolean | number>> | undefined;
    if (!saved || typeof saved !== "object" || !mod) return;
    for (const [name, key] of MEDIA) {
        const setting = mod[name];
        const value = saved[key];
        if (value === undefined || typeof setting?.updateSetting !== "function") continue;
        try {
            setting.updateSetting(value)?.catch?.(() => { });
        } catch (err) {
            log("warn", `NexcordLite: ${name} を戻せませんでした`, err);
        }
    }
    saveRaw({ savedMedia: undefined });
    liteState.restored = liteState.restored === "なし" ? "自動再生" : `${liteState.restored}・自動再生`;
}
// ---- 設定の画面 ----

function Meter(props: { label: string; value: string; tone?: string; }) {
    const { View, Text } = getReactNative();
    return (
        <View style={{ flex: 1, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, marginRight: 8 }}>
            <Text numberOfLines={1} style={{ color: COLORS.muted, fontSize: 12 }}>{props.label}</Text>
            <Text numberOfLines={1} style={{ color: props.tone ?? COLORS.text, fontSize: 17, fontWeight: "700", marginTop: 2, fontVariant: ["tabular-nums"] }}>{props.value}</Text>
        </View>
    );
}

function useRerender(subscribe: (listener: () => void) => () => void) {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => subscribe(rerender), []);
}

/** 電池の様子と、いま節電していること */
function BatteryPanel() {
    const React = getReact();
    const { View, Text } = getReactNative();
    useRerender(onPowerChange);
    useRerender(onSettingsChange);
    React.useEffect(() => {
        refreshPower();
        const timer = setInterval(refreshPower, 30_000);
        return () => clearInterval(timer);
    }, []);

    const { info } = powerSnapshot();
    const known = canReadPower();
    const strained = deviceStrained(info);
    const store = settings.store;
    const rows: [string, string][] = [
        ["動きの書き換え", frameCapLine({ supported: canCapFrames(), enabled: store.frameCap, screenMax: frameCapResult.screenMax, cap: frameCapResult.cap })],
        ["Nexcord の飾りの動き", !store.restDecor ? "オフ（ずっと動かす）" : strained ? "いまは止めている（低電力モードか、iPhone が熱い）" : "出てから数秒で休ませる"],
        ["定期的な処理", store.pauseWork ? "裏にいる間と低電力モードでは休む" : "オフ（いつも動かす）"],
        ["ホーム画面に戻ったとき", !store.trimInBackground ? "オフ" : canTrim() ? "使っていないメモリを返す（15 分に 1 回まで）" : "新しい IPA で、メモリを返せます"]
    ];
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>電池</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, marginBottom: 8, lineHeight: 17 }}>
                Discord の絵文字・GIF・スタンプの動きと見た目はそのままで、電池の無駄づかいを減らします。
            </Text>
            {known ? (
                <View style={{ flexDirection: "row" }}>
                    <Meter label={chargeLabel(info)} value={batteryLabel(info)} />
                    <Meter label="低電力モード" value={info.lowPower ? "オン" : "オフ"} tone={info.lowPower ? "#f5c451" : undefined} />
                    <Meter label="温度" value={thermalLabel(info)} tone={strained && !info.lowPower ? COLORS.danger : undefined} />
                </View>
            ) : (
                <Text style={{ color: COLORS.muted, fontSize: 12, lineHeight: 17 }}>
                    電池の残りや温度を見るには、NexcordTweak 0.0.16 以上が必要です。新しい IPA を作り直して、入れ直してください。
                </Text>
            )}
            <View style={{ marginTop: 10, padding: 10, borderRadius: 14, backgroundColor: COLORS.card }}>
                <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "700", marginBottom: 4 }}>いま節電していること</Text>
                {rows.map(([label, value]) => (
                    <View key={label} style={{ flexDirection: "row", paddingVertical: 3 }}>
                        <Text style={{ color: COLORS.accent, fontSize: 12, marginRight: 6 }}>●</Text>
                        <Text style={{ flex: 1, color: COLORS.muted, fontSize: 12, lineHeight: 17 }}>
                            <Text style={{ color: COLORS.text, fontWeight: "600" }}>{label}：</Text>{value}
                        </Text>
                    </View>
                ))}
            </View>
            <OledBlack />
        </View>
    );
}

/** 背景を真っ黒にする（有機 EL の iPhone では、黒いところは光らないので電池が長持ちする） */
function OledBlack() {
    const React = getReact();
    const { View, Text } = getReactNative();
    const [changed, setChanged] = React.useState(false);
    const [note, setNote] = React.useState("");
    const theme = themeSettings();
    const black = isOledBlack(theme);
    const saved = savedTheme(raw().savedTheme);

    const toBlack = () => {
        const { patch, saved: previous } = oledPatch(theme);
        saveRaw({ savedTheme: previous });
        updateSettings(s => { s.theme = { ...themeSettings(), ...patch }; });
        setChanged(true);
    };
    const restore = () => {
        if (!saved) return;
        updateSettings(s => { s.theme = { ...themeSettings(), ...saved }; });
        saveRaw({ savedTheme: undefined });
        setChanged(true);
    };

    return (
        <View style={{ marginTop: 12 }}>
            <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: "700" }}>背景を真っ黒にする</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12, lineHeight: 17, marginTop: 2, marginBottom: 8 }}>
                有機 EL の iPhone（iPhone X 以降の多く）は、黒いところが光らないので電池が長持ちします。テーマの背景を黒にして、グラデーションと写真の背景を止めます。
            </Text>
            {black ? (
                <View>
                    <Text style={{ color: COLORS.text, fontSize: 13 }}>いまは真っ黒の背景です。</Text>
                    {saved ? <Cell title="前のテーマに戻す" tone="accent" onPress={restore} /> : null}
                </View>
            ) : (
                <PrimaryButton label="真っ黒にする" onPress={toBlack} />
            )}
            {changed ? (
                <View style={{ marginTop: 8 }}>
                    <PrimaryButton label="再読み込みして反映" onPress={() => { if (!reloadDiscord()) setNote(RELOAD_FAILED); }} />
                    {note ? <Text style={{ color: COLORS.danger, fontSize: 12, marginTop: 6 }}>{note}</Text> : null}
                </View>
            ) : null}
        </View>
    );
}

/** メモリの様子（前の版の軽量モードの画面を小さくしたもの） */
function MemoryPanel() {
    const React = getReact();
    const { View, Text } = getReactNative();
    const supported = canTrim();
    const [footprint, setFootprint] = React.useState<number | null>(null);
    const [last, setLast] = React.useState<TrimRecord | null>(null);
    const [script, setScript] = React.useState(hermesMemory());
    const [busy, setBusy] = React.useState(false);
    const [note, setNote] = React.useState("");

    React.useEffect(() => {
        let alive = true;
        const read = () => {
            setScript(hermesMemory());
            if (!supported) return;
            requestTweak("memoryUsage", {}, 5000).then(result => {
                if (!alive || !result.ok) return;
                if (typeof result.footprint === "number") setFootprint(result.footprint);
                setLast(trimRecord(result.last));
            }, () => { });
        };
        read();
        const timer = setInterval(read, 5000);
        return () => {
            alive = false;
            clearInterval(timer);
        };
    }, []);

    const trimNow = async () => {
        setBusy(true);
        setNote("");
        try {
            const result = await requestTweak("trimMemory", {}, 30_000);
            const record = remember(result);
            if (record) {
                setLast(record);
                setFootprint(record.after);
                setNote(`${megabytes(record.freed)} を iOS に返しました。`);
            } else {
                setNote(result.error === "wait" ? "さっき返したばかりです。30 秒ほど待ってから、もう一度押してください。" : "いまは返せませんでした。");
            }
        } finally {
            setBusy(false);
        }
    };

    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: "700" }}>メモリ</Text>
            <View style={{ flexDirection: "row", marginTop: 6 }}>
                <Meter label="Discord 全体" value={supported ? megabytes(footprint) : "新しい IPA で表示"} />
                <Meter label="スクリプト" value={megabytes(script)} />
            </View>
            {last ? (
                <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 8 }}>
                    {`前回（${ago(last.at)}）は ${megabytes(last.freed)} を返しました（${megabytes(last.before)} → ${megabytes(last.after)}）。`}
                </Text>
            ) : null}
            {supported ? (
                <View style={{ marginTop: 10 }}>
                    <PrimaryButton label={busy ? "返しています…" : "今すぐ軽くする"} disabled={busy} onPress={trimNow} />
                    <Text style={{ color: COLORS.muted, fontSize: 12, marginTop: 6, lineHeight: 17 }}>
                        {note || "画面に出ている画像を、読み込み直すことがあります。"}
                    </Text>
                </View>
            ) : null}
        </View>
    );
}

void h;

const settings = definePluginSettings({
    battery: { type: "component", label: "電池", component: BatteryPanel },
    frameCap: {
        type: "boolean",
        label: "動きの書き換えを 1 秒 60 回までにする",
        description: "ProMotion（120Hz）の iPhone で、動き・動く絵文字・GIF の書き換えを、ふつうの iPhone と同じ 1 秒 60 回までにします。動きは止まりません。絵文字や GIF はもともと 60 コマ以下なので、見た目は変わりません。なめらかさが気になるときはオフにしてください（NexcordTweak 0.0.16 から）",
        default: true,
        onChange: () => applyFrameCap()
    },
    restDecor: {
        type: "boolean",
        label: "Nexcord の飾りの動きを休ませる",
        description: "Mirei の雲のふわふわなど、Nexcord がずっと動かしている飾りを、出てから数秒で止めます。低電力モードと、iPhone が熱いときは最初から止めます。Mirei が考えている・答えているときの動きは止めません",
        default: true,
        onChange: () => applySaver()
    },
    pauseWork: {
        type: "boolean",
        label: "裏にいる間と低電力モードでは、定期的な処理を休む",
        description: "新しいログインの確認や、背景の写真の切り替えなど、Nexcord が時間ごとにする処理を休みます",
        default: true,
        onChange: () => applySaver()
    },
    trimInBackground: {
        type: "boolean",
        label: "ホーム画面に戻ったら、使っていないメモリを返す",
        description: "iOS に閉じられにくくなり、開き直し（電池をたくさん使う）が減ります。戻ったときに画像を読み直さないよう、15 分に 1 回までにしています。通話中は何もしません",
        default: true
    },
    memory: { type: "component", label: "メモリ", component: MemoryPanel }
});

// ---- 始める・止める ----

const waits: (() => void)[] = [];
let appStateSub: { remove?(): void; } | undefined;

function watchAppState(appState: any) {
    if (!active || appStateSub || typeof appState?.addEventListener !== "function") return;
    try {
        appStateSub = appState.addEventListener("change", (next: string) => {
            setAppActive(next === "active");
            if (next === "active") refreshPower();
            if (next === "background") onBackground();
        });
        setAppActive(appState.currentState === undefined || appState.currentState === "active");
    } catch (err) {
        log("warn", "NexcordLite: アプリの状態を見張れませんでした", err);
    }
}

export default definePlugin({
    name: NAME,
    description: "軽量モード（電池）。Discord の絵文字・GIF・スタンプの動きと見た目はそのままで、画面の書き換えを 60 回までにしたり、Nexcord の飾りの動きを休ませたりして、電池の無駄づかいを減らします",
    note: "画面の書き換えの上限・電池の表示・メモリを返すのは NexcordTweak 0.0.16 からです（IPA を作り直すと入ります）。前の版の軽量モードが止めていた「動きを減らす」と GIF などの自動再生は、元の設定に戻します",
    settings,
    start() {
        active = true;
        liteState.status = tweakSupports("setFrameCap") ? "動いている" : "動いている（tweak が古いので、画面の書き換えの上限と電池の表示はなし）";
        setPowerSaver({ saver: true, restDecor: settings.store.restDecor, pauseWork: settings.store.pauseWork });
        // tweak の返事は nexcord.js を読み終えてからでないと届かないので、少し待って頼む
        const timer = setTimeout(() => {
            applyFrameCap();
            refreshPower();
        }, 1500);
        waits.push(() => clearTimeout(timer));
        waits.push(onNativeEvent("power", payload => {
            setPowerInfo(powerInfoFrom(payload));
        }));
        waits.push(waitFor(byProps("addEventListener", "currentState"), watchAppState));
        waits.push(waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), d => {
            dispatcher = d;
            restoreMotion();
        }));
        waits.push(waitFor(byProps("GifAutoPlay", "AnimateEmoji"), restoreMedia));
    },
    stop() {
        active = false;
        for (const off of waits.splice(0)) {
            try { off(); } catch { }
        }
        try { appStateSub?.remove?.(); } catch { }
        appStateSub = undefined;
        applySaver();
        setAppActive(true);
        liteState.status = "止まっている";
    }
});
