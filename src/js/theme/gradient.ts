/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord のグラデーション背景（Windows 版の NexcordTheme の gradient）の iOS 版。
// iOS の Discord には自前のグラデーションテーマ（client_themes）がある。その中の「Aurora」のプリセット
// （色の名前 BG_GRADIENT_AURORA_1〜5 を使う）を借りて、色の数・向きを Nexcord のものに書き換え、
// 色の名前の変換（theme/index.ts）で Nexcord の色を返す。そのうえで Discord の
// UPDATE_BACKGROUND_GRADIENT_PRESET を流して、このプリセットを使わせる。
// 流すのはこの iPhone の中だけの操作で、アカウントの設定は変えない。

import { getSettings, updateSettings } from "../api/settings";
import { describeDeep, isObject } from "../lib/describe";
import { log } from "../logger";
import { byProps, isProxyLike, waitFor, waitForFilePath } from "../metro";
import { GRADIENT_PRESETS, type GradientPresetName, isHexColor } from "./colors";

const CONSTANTS_PATH = "modules/client_themes/ClientThemesConstants.tsx";
const BORROWED = /^BG_GRADIENT_AURORA_(\d)$/;
const ACTION = "UPDATE_BACKGROUND_GRADIENT_PRESET";

export interface GradientSettings {
    gradient: boolean;
    gradientPreset: GradientPresetName | "custom";
    gradientCustom: string[];
    gradientAngle: number;
}

export const GRADIENT_DEFAULTS: GradientSettings = {
    gradient: false,
    gradientPreset: "aurora",
    gradientCustom: ["#38c8f0", "", "#a66bff"],
    gradientAngle: 135
};

/** 診断用 */
export const gradientState = {
    status: "オフ",
    presetId: undefined as number | undefined,
    original: "",
    dispatched: 0,
    /** 色の変換に届いた、グラデーション中の補足（3 つめの引数）の形 */
    contextSample: ""
};

/** いま使うグラデーションの色（オフなら null） */
let activeColors: string[] | null = null;

export function gradientColorsFor(settings: GradientSettings): string[] {
    const list = settings.gradientPreset === "custom"
        ? settings.gradientCustom.filter(isHexColor)
        : [...(GRADIENT_PRESETS[settings.gradientPreset] ?? GRADIENT_PRESETS.aurora)];
    return list.length >= 2 ? list.slice(0, 5) : [...GRADIENT_PRESETS.aurora];
}

/** 借りた色の名前（BG_GRADIENT_AURORA_n）なら、Nexcord の色を返す */
export function gradientTokenColor(name: string): string | undefined {
    if (!activeColors) return undefined;
    const match = BORROWED.exec(name);
    if (!match) return undefined;
    const index = Number(match[1]) - 1;
    return activeColors[Math.min(index, activeColors.length - 1)];
}

export function gradientActive() {
    return !!activeColors;
}

export function noteGradientContext(context: unknown) {
    if (gradientState.contextSample || !isObject(context) || !context.gradient) return;
    gradientState.contextSample = describeDeep(context.gradient, 2).slice(0, 300);
}

interface Preset {
    id: number;
    theme?: string;
    colors: { token: string; stop: number; }[];
    angle: number;
    midpointPercentage?: number;
}

function findBorrowedPreset(constants: Record<string, any>): Preset | undefined {
    for (const key of ["BACKGROUND_GRADIENT_PRESETS_MOBILE", "BACKGROUND_GRADIENT_PRESETS", "DARK_BACKGROUND_GRADIENT_PRESETS"]) {
        const list = constants[key];
        if (!Array.isArray(list)) continue;
        const found = list.find(p => isObject(p) && Array.isArray(p.colors) && p.colors.some((c: any) => BORROWED.test(String(c?.token))));
        if (found) return found as Preset;
    }
    return undefined;
}

/** プリセットの色・向きを Nexcord のものにする */
export function rewritePreset(preset: Preset, colors: string[], angle: number) {
    const tokens = preset.colors.map(c => c.token).filter(t => BORROWED.test(t)).sort();
    const count = Math.min(colors.length, tokens.length);
    preset.colors = Array.from({ length: count }, (_, i) => ({ token: tokens[i], stop: count === 1 ? 0 : Math.round(i / (count - 1) * 10000) / 100 }));
    preset.angle = angle;
    preset.midpointPercentage = 50;
}

/** グラデーションを組み込む。テーマ（installTheme）と一緒に、起動の早いうちに呼ぶ */
export function installGradient() {
    const settings = { ...GRADIENT_DEFAULTS, ...pickGradient(getSettings().theme) };
    if (!settings.gradient) {
        // 前に Nexcord がグラデーションを入れていたら、Discord の既定に戻す
        if (getSettings().gradientApplied) resetWhenReady();
        return;
    }
    activeColors = gradientColorsFor(settings);
    gradientState.status = "Discord の部品を待っています";

    waitForFilePath(CONSTANTS_PATH, constants => {
        try {
            const preset = isObject(constants) && !isProxyLike(constants) ? findBorrowedPreset(constants) : undefined;
            if (!preset) {
                gradientState.status = "借りるプリセットが見つからない";
                return;
            }
            gradientState.original = describeDeep({ id: preset.id, colors: preset.colors, angle: preset.angle }, 3).slice(0, 300);
            rewritePreset(preset, activeColors!, settings.gradientAngle);
            gradientState.presetId = preset.id;
            gradientState.status = "プリセットを書き換えました";
            applyWhenReady(preset.id);
        } catch (err) {
            gradientState.status = "書き換えに失敗";
            log("error", "グラデーションを組み込めませんでした", err);
        }
    });
}

function pickGradient(theme: unknown): Partial<GradientSettings> {
    if (!isObject(theme)) return {};
    const out: Partial<GradientSettings> = {};
    if (typeof theme.gradient === "boolean") out.gradient = theme.gradient;
    if (typeof theme.gradientPreset === "string") out.gradientPreset = theme.gradientPreset as GradientSettings["gradientPreset"];
    if (Array.isArray(theme.gradientCustom)) out.gradientCustom = theme.gradientCustom.map(v => isHexColor(v) ? v : "");
    if (typeof theme.gradientAngle === "number" && Number.isFinite(theme.gradientAngle)) out.gradientAngle = theme.gradientAngle;
    return out;
}

function withDispatcher(run: (dispatcher: any) => void) {
    waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), dispatcher => {
        try { run(dispatcher); } catch (err) { log("error", "グラデーションの切り替えに失敗しました", err); }
    });
}

function applyWhenReady(presetId: number) {
    withDispatcher(dispatcher => {
        const apply = () => {
            dispatcher.dispatch({ type: ACTION, presetId });
            gradientState.dispatched++;
            gradientState.status = `適用しました（プリセット ${presetId}）`;
        };
        // ログインの処理が終わるとアカウントの設定で上書きされることがあるので、そのあとにもう一度流す
        const onOpen = () => {
            dispatcher.unsubscribe?.("CONNECTION_OPEN", onOpen);
            setTimeoutSafe(apply, 500);
        };
        dispatcher.subscribe("CONNECTION_OPEN", onOpen);
        setTimeoutSafe(apply, 0);
        if (!getSettings().gradientApplied) updateSettings(s => { s.gradientApplied = true; });
    });
}

function resetWhenReady() {
    withDispatcher(dispatcher => {
        setTimeoutSafe(() => {
            dispatcher.dispatch({ type: ACTION, presetId: null });
            updateSettings(s => { s.gradientApplied = false; });
            gradientState.status = "Discord の既定に戻しました";
        }, 0);
    });
}

function setTimeoutSafe(fn: () => void, ms: number) {
    const timer = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown; }).setTimeout;
    const run = () => { try { fn(); } catch (err) { log("error", "グラデーションの切り替えに失敗しました", err); } };
    if (timer) timer(run, ms);
    else run();
}

/** 診断用の 1 行 */
export function gradientReport() {
    const lines = [`グラデーション: ${gradientState.status} / 流した回数 ${gradientState.dispatched}`];
    if (gradientState.original) lines.push(`  借りたプリセット（元）: ${gradientState.original}`);
    if (gradientState.contextSample) lines.push(`  グラデーション中の補足: ${gradientState.contextSample}`);
    return lines.join("\n");
}
