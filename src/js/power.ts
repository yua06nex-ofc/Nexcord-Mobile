/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 電池を守るための共通の状態。軽量モード（NexcordLite）が節電を入れ、ほかの部品はここを見て、
// Nexcord 自身がずっと動かしている飾り（Mirei の雲のふわふわなど）や、定期的な処理を休ませる。
// Discord のチャット（絵文字・GIF・スタンプの動き）には手を入れない。

export interface PowerInfo {
    /** 0〜1。分からなければ undefined */
    level?: number;
    state?: "charging" | "full" | "unplugged" | "unknown";
    lowPower?: boolean;
    thermal?: "nominal" | "fair" | "serious" | "critical";
}

/** 節電中に、飾りの動きを続ける長さ（出てから、またはアプリに戻ってから） */
export const DECOR_MS = 6000;

const state = { saver: false, restDecor: true, pauseWork: true, appActive: true, info: {} as PowerInfo };
const listeners = new Set<() => void>();

function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

export function onPowerChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** 軽量モードが始まる・止まる・設定が変わったときに呼ぶ */
export function setPowerSaver(options: { saver: boolean; restDecor?: boolean; pauseWork?: boolean; }) {
    state.saver = options.saver;
    if (options.restDecor !== undefined) state.restDecor = options.restDecor;
    if (options.pauseWork !== undefined) state.pauseWork = options.pauseWork;
    emit();
}

export function setAppActive(active: boolean) {
    if (state.appActive === active) return;
    state.appActive = active;
    emit();
}

export function setPowerInfo(info: PowerInfo) {
    state.info = { ...info };
    emit();
}

export function powerSnapshot() {
    return { ...state, info: { ...state.info } };
}

/** tweak の powerState の答え（または知らせ）を PowerInfo にする。おかしな値は捨てる */
export function powerInfoFrom(value: unknown): PowerInfo {
    if (!value || typeof value !== "object") return {};
    const v = value as Record<string, unknown>;
    const info: PowerInfo = {};
    if (typeof v.level === "number" && v.level >= 0 && v.level <= 1) info.level = v.level;
    if (v.state === "charging" || v.state === "full" || v.state === "unplugged" || v.state === "unknown") info.state = v.state;
    if (typeof v.lowPower === "boolean") info.lowPower = v.lowPower;
    if (v.thermal === "nominal" || v.thermal === "fair" || v.thermal === "serious" || v.thermal === "critical") info.thermal = v.thermal;
    return info;
}

/** 低電力モード、または iPhone が熱い */
export function deviceStrained(info: PowerInfo = state.info) {
    return !!info.lowPower || info.thermal === "serious" || info.thermal === "critical";
}

/** Nexcord が定期的にする処理（通信や背景の切り替え）を、いまは休むべきか */
export function shouldPauseWork() {
    return state.saver && state.pauseWork && (!state.appActive || deviceStrained());
}

/**
 * ずっと続く飾りの動きを、どれだけ動かしてよいか（ミリ秒）。
 * null は制限なし、0 は動かさない。
 */
export function decorBudget(): number | null {
    if (!state.saver || !state.restDecor) return null;
    if (!state.appActive || deviceStrained()) return 0;
    return DECOR_MS;
}

export function resetPowerForTesting() {
    Object.assign(state, { saver: false, restDecor: true, pauseWork: true, appActive: true, info: {} });
    listeners.clear();
}
