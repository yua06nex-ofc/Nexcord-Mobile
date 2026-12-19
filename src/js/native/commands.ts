/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// tweak への頼みごと（tweak/Sources/Commands.m）。
// SettingsManager で NSUserDefaults の "nexcord.command" に書くと、tweak が見て実行する。
// 結果を返す操作（写真を選ぶなど）は、tweak が NexcordBridge.onNativeResult(id, result) を呼んで返す。
// v0.0.34 の実機で、写真を選んでもこの返事が届かず「写真を選んでいます…」のままになった。tweak 0.0.18 からは
// 結果を NSUserDefaults の "nexcord.results" にも残すので、待っている間は SettingsManager でそれも読みに行く（予備の道）。
// tweak がどこまで進んだか（"nexcord.trace"）も読めるので、診断に出す。

import { getNativeModule } from "./modules";
import { getReactNative } from "../ui/react";

export type TweakCommand = "reload" | "menu" | "pickImage" | "shareFile" | "deleteBackground" | "setAppIcon" | "trimMemory" | "memoryUsage" | "setShortcuts" | "takeShortcut" | "powerState" | "setFrameCap";

let counter = 0;

/** tweak がその操作を受け付けるか（reload・menu は tweak 0.0.14、写真とファイルは 0.0.15、メモリ・ホーム画面のメニュー・電池は 0.0.16 から） */
export function tweakSupports(action: TweakCommand) {
    const native = (globalThis as { __NEXCORD_NATIVE__?: { commands?: unknown; }; }).__NEXCORD_NATIVE__;
    return Array.isArray(native?.commands) && native.commands.includes(action);
}

/**
 * 続けて書くときにあける間。tweak は書かれたあとにメインのスレッドで読むので、すぐ次を書くと前の頼みごとが上書きされて消える。
 * 起動したときに電池の様子・画面の書き換えの上限・ホーム画面のメニューを続けて頼むので、順番に間をあけて書く。
 */
const WRITE_GAP_MS = 300;
let nextWriteAt = 0;

function write(id: string, action: TweakCommand, payload?: Record<string, unknown>) {
    const manager = getNativeModule("SettingsManager")?.module as { setValues?: (values: Record<string, unknown>) => void; } | undefined;
    if (typeof manager?.setValues !== "function") return false;
    const value = { "nexcord.command": JSON.stringify(payload ? { id, action, payload } : { id, action }) };
    const now = Date.now();
    const wait = Math.max(0, nextWriteAt - now);
    nextWriteAt = now + wait + WRITE_GAP_MS;
    if (wait) {
        setTimeout(() => {
            try { manager.setValues!(value); } catch { }
        }, wait);
        return true;
    }
    try {
        manager.setValues(value);
        return true;
    } catch {
        return false;
    }
}

/** tweak に頼む。頼めなければ false */
export function sendTweakCommand(action: TweakCommand, payload?: Record<string, unknown>) {
    if (!tweakSupports(action)) return false;
    return write(`${Date.now()}-${++counter}`, action, payload);
}

export interface NativeResult { ok: boolean; cancelled?: boolean; error?: string; [key: string]: unknown; }

interface Pending { action: TweakCommand; at: number; resolve: (result: NativeResult) => void; timer: ReturnType<typeof setTimeout>; }

const pending = new Map<string, Pending>();

/** 診断用：頼みごとの返事の様子 */
export const nativeState = {
    sent: 0,
    /** NexcordBridge で届いた数 */
    viaBridge: 0,
    /** 予備の道（NSUserDefaults）で届いた数 */
    viaStore: 0,
    timeouts: 0,
    cancelled: 0,
    polls: 0,
    /** 予備の道が読めるか（まだ / 読める / 読めない） */
    store: "まだ",
    last: ""
};

/**
 * tweak がその仕組みを持っているか（results：結果を NSUserDefaults にも残す・trace：進み具合を残す。tweak 0.0.18 から。
 * liquidGlass：nativeID が nexcord.glass: の View にネイティブのガラスを敷く。tweak 0.0.19 から）
 */
export function tweakHas(feature: "results" | "trace" | "liquidGlass") {
    const native = (globalThis as { __NEXCORD_NATIVE__?: { features?: unknown; }; }).__NEXCORD_NATIVE__;
    return Array.isArray(native?.features) && native.features.includes(feature);
}

/** 返事が来るまでこれだけ待ってから、予備の道を読みに行く（ふつうは NexcordBridge ですぐ届くので） */
const POLL_AFTER_MS = 1200;
const POLL_EVERY_MS = 700;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function settle(id: string, value: NativeResult, via: "bridge" | "store" | "timeout" | "cancel") {
    const entry = pending.get(id);
    if (!entry) return false;
    pending.delete(id);
    clearTimeout(entry.timer);
    if (via === "bridge") nativeState.viaBridge++;
    else if (via === "store") nativeState.viaStore++;
    else if (via === "timeout") nativeState.timeouts++;
    else nativeState.cancelled++;
    const outcome = value.ok ? "成功" : value.cancelled ? "取り消し" : `失敗（${value.error ?? "-"}）`;
    const route = via === "bridge" ? "直接" : via === "store" ? "予備の道" : via === "timeout" ? "時間切れ" : "やめた";
    nativeState.last = `${entry.action}：${outcome}・${route}・${Math.round((Date.now() - entry.at) / 100) / 10} 秒`;
    entry.resolve(value);
    return true;
}

function normalize(result: unknown): NativeResult {
    const value = result && typeof result === "object" ? result as NativeResult : { ok: false };
    return { ...value, ok: value.ok === true };
}

/** NSUserDefaults をまとめて読む（SettingsManager の getConstants は呼ぶたびに今の中身を返す）。読めなければ null */
function readDefaults(): Record<string, unknown> | null {
    const manager = getNativeModule("SettingsManager")?.module as { getConstants?: () => { settings?: unknown; }; } | undefined;
    try {
        const settings = manager?.getConstants?.()?.settings;
        if (settings && typeof settings === "object") {
            nativeState.store = "読める";
            return settings as Record<string, unknown>;
        }
    } catch { }
    nativeState.store = "読めない";
    return null;
}

function parseList(raw: unknown): unknown[] {
    if (typeof raw !== "string" || !raw) return [];
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

/** 予備の道に残っている結果のうち、待っているものを渡す */
export function deliverStoredResults(raw: unknown) {
    let count = 0;
    for (const item of parseList(raw)) {
        const entry = item as { id?: unknown; result?: unknown; } | null;
        if (!entry || typeof entry !== "object" || entry.id == null) continue;
        if (settle(String(entry.id), normalize(entry.result), "store")) count++;
    }
    return count;
}

function pollStore() {
    pollTimer = undefined;
    if (!pending.size) return;
    const now = Date.now();
    if ([...pending.values()].some(p => now - p.at >= POLL_AFTER_MS)) {
        nativeState.polls++;
        const settings = readDefaults();
        if (settings) deliverStoredResults(settings["nexcord.results"]);
    }
    schedulePoll();
}

function schedulePoll() {
    if (pollTimer || !pending.size || !tweakHas("results")) return;
    pollTimer = setTimeout(pollStore, POLL_EVERY_MS);
}

/** NSUserDefaults が変わった知らせ（React Native の settingsUpdated）でも受け取る */
function listenSettings() {
    if (listening || !tweakHas("results")) return;
    listening = true;
    try {
        const emitter = (getReactNative() as { DeviceEventEmitter?: { addListener?: (name: string, fn: (body: unknown) => void) => unknown; }; }).DeviceEventEmitter;
        emitter?.addListener?.("settingsUpdated", (body: unknown) => {
            if (!pending.size || !body || typeof body !== "object") return;
            try { deliverStoredResults((body as Record<string, unknown>)["nexcord.results"]); } catch { }
        });
    } catch { }
}

/** tweak に頼んで、結果を待つ。頼めないときや、時間切れのときは ok: false */
export function requestTweak(action: TweakCommand, payload: Record<string, unknown> = {}, timeoutMs = 10 * 60_000): Promise<NativeResult> {
    if (!tweakSupports(action)) return Promise.resolve({ ok: false, error: "unsupported" });
    const id = `${Date.now()}-${++counter}`;
    listenSettings();
    return new Promise(resolve => {
        const timer = setTimeout(() => settle(id, { ok: false, error: "timeout" }, "timeout"), timeoutMs);
        pending.set(id, { action, at: Date.now(), resolve, timer });
        nativeState.sent++;
        if (!write(id, action, payload)) {
            clearTimeout(timer);
            pending.delete(id);
            nativeState.sent--;
            resolve({ ok: false, error: "unsupported" });
            return;
        }
        schedulePoll();
    });
}

/** その操作の返事を待つのをやめる（取り消したことにする）。やめた数を返す */
export function cancelTweakRequests(action: TweakCommand) {
    let count = 0;
    for (const [id, entry] of [...pending]) {
        if (entry.action === action && settle(id, { ok: false, cancelled: true }, "cancel")) count++;
    }
    return count;
}

/** NexcordBridge.onNativeResult から呼ばれる */
export function handleNativeResult(id: unknown, result: unknown) {
    return settle(String(id), normalize(result), "bridge");
}

/** 診断用：tweak が残した進み具合（新しいものから）。読めなければ空 */
export function tweakTrace(limit = 10): string[] {
    if (!tweakHas("trace")) return [];
    const settings = readDefaults();
    const list = settings ? parseList(settings["nexcord.trace"]) : [];
    return list.slice(-limit).reverse().map(item => {
        const entry = item as { at?: unknown; text?: unknown; } | null;
        const at = typeof entry?.at === "number" ? new Date(entry.at) : undefined;
        const time = at ? `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}:${String(at.getSeconds()).padStart(2, "0")}` : "--:--:--";
        return `${time} ${typeof entry?.text === "string" ? entry.text : "?"}`;
    });
}

/** 試験用：待っているものと数を消す */
export function resetCommandsForTesting() {
    for (const entry of pending.values()) clearTimeout(entry.timer);
    pending.clear();
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = undefined;
    listening = false;
    nextWriteAt = 0;
    Object.assign(nativeState, { sent: 0, viaBridge: 0, viaStore: 0, timeouts: 0, cancelled: 0, polls: 0, store: "まだ", last: "" });
}
