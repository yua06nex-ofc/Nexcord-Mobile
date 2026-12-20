/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord のグラデーション背景（Windows 版の NexcordTheme の gradient）の iOS 版。
// iOS の Discord には自前のグラデーションテーマ（client_themes）がある。その中の「Aurora」のプリセット
// （色の名前 BG_GRADIENT_AURORA_1〜5 を使う）を借りて、色の数・向きを Nexcord のものに書き換え、
// 色の名前の変換（theme/index.ts）で Nexcord の色を返す。そのうえで Discord の
// UPDATE_BACKGROUND_GRADIENT_PRESET を流して、このプリセットを使わせる。
// 流すのはこの iPhone の中だけの操作で、アカウントの設定は変えない。
//
// 写真の背景も、この仕組みで出す（v0.0.36 から）。Discord はグラデーションテーマを使っているときだけ
// チャットや一覧の地を透かす（isNextScreenTransparent・useIsUsingClientTheme）。v0.0.35 までは写真のとき
// Discord のグラデーションを止めていたので、DM やメッセージの一覧の地が Discord の灰色（#1c1c1c）で塗られ、
// 後ろに敷いた写真が見えなかった。写真のときは、Discord にはグラデーションを使っていると見せたまま、
// グラデーションを描く部品（ThemedGradient）の代わりに、写真（ui/ThemeBackground の PhotoFill）を描く。
// v0.0.36 の実機では、透明な箱にしただけだと、チャットの画面の地が黒（#080808）になった。Discord の画面の中に
// 不透明な層があり、全体の後ろに敷いた写真はそこで隠れる。グラデーションの部品はその層より上にあるので、そこで写真を描く。

import { after, before, instead } from "../api/patcher";
import { getSettings, updateSettings } from "../api/settings";
import { imageActive, pickExtras } from "./extras";
import { describeDeep, describeExports, isObject } from "../lib/describe";
import { log } from "../logger";
import { byProps, isProxyLike, nameOf, waitFor, waitForFilePath } from "../metro";
import { onModuleInitialized, tracked } from "../metro/hook";
import { getReact, getReactNative, h } from "../ui/react";
import { wrapExports } from "../ui/wrapPart";
import { GRADIENT_PRESETS, type GradientPresetName, isHexColor, mix, parseColor as parseCssColor, PRESETS, type PresetName, toHex } from "./colors";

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
    /** Discord が戻したのを見つけて、流し直した回数 */
    restored: 0,
    /** 戻す操作を流れる前に書き換えた回数 */
    blocked: 0,
    /** テーマ情報のグラデーションの色を書き換えた回数（そのまま／作り直し） */
    contextPatched: 0,
    contextCopied: 0,
    /** 色の変換に届いた、グラデーション中の補足（3 つめの引数）の形 */
    contextSample: "",
    /** 生の色の表（RawColor）の Aurora の色の差し替え */
    raw: "まだ",
    /** アプリが戻った・設定が同期されたなどのあとに流し直した回数 */
    reasserted: 0,
    /** 背景のグラデーションが無くなったところを Nexcord のもので埋めた回数 */
    filled: 0,
    /** 写真のとき：写真に差し替えたグラデーションの部品（場所・名前）と、差し替えて描いた回数 */
    photoParts: [] as string[],
    photoRenders: 0,
    /** 写真のとき：部品ごとの写真で描いた回数 */
    photoHits: {} as Record<string, number>,
    /** 写真のとき：地を描く部品の、元の形（部品ごとに最初の 1 回） */
    photoShapes: [] as string[],
    /** サーバーの一覧の地をグラデーションにした回数と、列のいちばん外の形 */
    railFades: 0,
    railShape: "",
    /** 列を入れている箱（親）の地を透かした回数と、その地の色 */
    railParents: 0,
    /** 写真のとき、黒い影を薄くした回数 */
    scrimSoftened: 0,
    railParentColor: "",
    /** 中の地の色を透かした部品（スタンプのあいさつ）の回数 */
    clearedParts: 0,
    /** 写真のとき：グラデーションを描く土台の部品（LinearGradient）と、写真にした回数・テーマの色ではないので残した回数 */
    linearParts: [] as string[],
    linearHits: 0,
    linearKept: 0,
    linearKeptSamples: [] as string[],
    /** 写真のとき：Discord がグラデーションの端の色で塗る帯（ClientThemesOverrides）を透明にした様子 */
    overrideSamples: [] as string[],
    /** 写真のとき：メッセージの一覧のすぐ後ろに写真を敷いた部品と、その元の形（部品ごとに最初の 1 回） */
    behindParts: [] as string[],
    behindShapes: [] as string[],
    /** 写真のとき：地の色を透明にしたネイティブの部品（チャットの一覧・入力欄）。部品ごとに、元の色と回数 */
    nativeGround: {} as Record<string, { found: boolean; before: string; count: number; }>,
    /** 写真のとき：グラデーションの地の色の板を透かした回数と、包んだ要素づくりの関数 */
    plates: 0,
    plateHooks: [] as string[],
    /** iOS のぼかしの部品の形 */
    blurParts: [] as string[]
};

/** いま使うグラデーションの色（オフなら null） */
let activeColors: string[] | null = null;
/**
 * Nexcord のテーマ（単色・写真）を使っている間は、Discord 自身のグラデーションテーマ（アカウントの「アプリテーマ」）を
 * この iPhone の画面の中だけで止める。止めないと、Discord のオーロラなどが Nexcord の色や写真の上にかぶさる。
 * アカウントの設定は変えない（Discord の操作は流さず、読むところだけを「グラデーションなし」に見せる）。
 */
let suppressDiscord = false;
/** 写真の背景を使っているか（Discord にはグラデーションと見せ、グラデーションの絵だけを消す） */
let photoMode = false;
let activeAngle = 135;
let borrowed: Preset | undefined;
let redispatch: (() => void) | undefined;

/** 診断用：Discord のグラデーションの計算の呼ばれ方（関数ごとに最初の 2 回） */
export const gradientCalls: string[] = [];
const callCounts = new Map<string, number>();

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

/**
 * 生の色の表（RawColor / unsafe_rawColors）の BG_GRADIENT_AURORA_n を Nexcord の色にする。
 * v0.0.18 の実機で、プリセットの色の名前は色の変換（resolveSemanticColor）を通らず、
 * この表から直接読まれていると分かった（テーマ情報の primary #062053 が AURORA の生の色）。
 * 書き換えた数を返す
 */
export function patchGradientRawColors(map: Record<string, any>): number {
    if (!activeColors) return 0;
    let changed = 0;
    const previous: string[] = [];
    for (const name of Object.keys(map).sort()) {
        if (!BORROWED.test(name) || typeof map[name] !== "string") continue;
        const color = gradientTokenColor(name)!;
        previous.push(`${name.slice(-1)}=${map[name]}`);
        try {
            map[name] = color;
            if (map[name] === color) changed++;
        } catch { }
    }
    if (previous.length) {
        gradientState.raw = changed
            ? `AURORA を ${changed} 色差し替え（元 ${previous.join(" ")}）`
            : `差し替えできず（${previous.join(" ")}）`;
    } else if (gradientState.raw === "まだ") {
        gradientState.raw = "表に AURORA の色がない";
    }
    return changed;
}

export function gradientActive() {
    return !!activeColors;
}

/** Discord のグラデーションを画面の中で止めているか */
export function discordGradientSuppressed() {
    return suppressDiscord;
}

/** 写真の背景を使っているか（Discord にはグラデーションと見せて、絵だけを写真にしている） */
export function photoActive() {
    return photoMode;
}

/** テーマ情報のグラデーションの色のうち、地を塗るのに使われる暗い色の名前（primary・secondary は元の明るい色なので除く） */
const GROUND_KEYS = ["gradient.start", "gradient.mid", "gradient.end", "gradient.top", "gradient.bottom"];
/** 写真のとき、グラデーションの地の色で塗るところに残す濃さ（元の濃さに掛ける） */
const PHOTO_GROUND_ALPHA = 0.2;

/**
 * 写真のとき：Discord がグラデーションの地の色（gradient.start〜bottom）で塗った色なら、同じ色をほとんど透明にして返す。
 * v0.0.42 の実機では、入力欄のまわりと下のタブの帯が、グラデーションの端の色（#271c33）の板になり、写真が見えなかった。
 * 16 進（#rrggbb・#rrggbbaa）だけを見る（Discord の色の関数は 16 進しか読めないので、返すのも 16 進）。当てはまらなければ undefined
 */
export function photoGroundColor(value: unknown): string | undefined {
    if (!photoMode || typeof value !== "string") return undefined;
    const ours = ourContextColors();
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value.trim());
    if (!ours || !hex) return undefined;
    const rgb = "#" + hex[1].toLowerCase();
    if (!GROUND_KEYS.some(key => ours[key]?.toLowerCase() === rgb)) return undefined;
    const alpha = hex[2] ? parseInt(hex[2], 16) / 255 : 1;
    return rgb + Math.round(alpha * PHOTO_GROUND_ALPHA * 255).toString(16).padStart(2, "0");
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

/**
 * 写真のときに Discord のグラデーションの形で使う色。グラデーションの絵は消すので見えないが、
 * Discord はこの色から見出しなどの地の色を作るので、テーマの地の色に近い暗い色にする
 */
export function photoGradientColors(theme: unknown): string[] {
    const t = isObject(theme) ? theme : {};
    const preset = typeof t.preset === "string" ? t.preset : "nexcord";
    const base = preset === "custom" && isHexColor(t.customBase)
        ? t.customBase
        : (PRESETS[preset as PresetName] ?? PRESETS.nexcord).base;
    return [mix(base, "black", 0.1), base, mix(base, "black", 0.3)];
}

/** iOS のぼかしの部品の形を診断に残す（本物のすりガラスを使う準備） */
const BLUR_PATH = /BackgroundBlur(View|Fill)\.native\.tsx$|BlurVisualEffectView\.tsx$/;
let blurProbe: (() => void) | undefined;
function probeBlurParts() {
    if (blurProbe) return;
    blurProbe = onModuleInitialized(mod => {
        const path = typeof mod.filePath === "string" ? mod.filePath : "";
        if (!BLUR_PATH.test(path)) return;
        try {
            gradientState.blurParts.push(`${path.split("/").pop()} → ${describeExports(mod.publicModule?.exports)}`.slice(0, 300));
        } catch { }
        if (gradientState.blurParts.length >= 3) blurProbe?.();
    });
}

/** グラデーションを組み込む。テーマ（installTheme）と一緒に、起動の早いうちに呼ぶ */
export function installGradient() {
    try { probeBlurParts(); } catch { }
    const settings = { ...GRADIENT_DEFAULTS, ...pickGradient(getSettings().theme) };
    const theme = getSettings().theme as Record<string, unknown> | undefined;
    // 写真かどうかは、テーマの色（theme/index.ts の themeSettings）と同じ確かめ方で決める（食い違うと地が透けない）
    const extras = isObject(theme) ? pickExtras(theme) : {};
    const withImage = isObject(theme) && imageActive({ preset: String(theme.preset ?? "nexcord"), images: extras.images ?? [], activeImage: extras.activeImage ?? "" });
    if (!settings.gradient && !withImage) {
        const preset = isObject(theme) && typeof theme.preset === "string" ? theme.preset : "nexcord";
        // 前に Nexcord がグラデーションを入れていたら、Discord の既定に戻す（Discord のアカウントに残らないように）
        if (getSettings().gradientApplied) resetWhenReady();
        if (preset !== "discord") {
            // Nexcord の単色：Discord のグラデーション（アカウントのアプリテーマなど）は、読むところで「なし」に見せる
            suppressDiscord = true;
            gradientState.status = "単色なので、Discord のグラデーションを止めています";
            watchGradientModules();
        }
        return;
    }
    if (withImage) {
        // 写真：Discord にはグラデーションを使っていると見せて地を透かし、グラデーションの絵だけを消す。
        // 写真の上にグラデーションを重ねるときは、その色を Discord にも渡す（見出しなどの地の色がそろう）。
        // 重ねるグラデーションそのものは、写真と一緒に ThemeBackground が描く
        photoMode = true;
        const overlay = settings.gradient && (extras.gradientOverlay ?? 0) > 0;
        activeColors = overlay ? gradientColorsFor(settings) : photoGradientColors(theme);
        activeAngle = overlay ? settings.gradientAngle : 180;
        watchThemedGradients();
    } else {
        activeColors = gradientColorsFor(settings);
        activeAngle = settings.gradientAngle;
    }
    gradientState.status = "Discord の部品を待っています";
    watchGradientModules();
    watchGradientTheme();

    waitForFilePath(CONSTANTS_PATH, constants => {
        try {
            const preset = isObject(constants) && !isProxyLike(constants) ? findBorrowedPreset(constants) : undefined;
            if (!preset) {
                gradientState.status = "借りるプリセットが見つからない";
                return;
            }
            gradientState.original = describeDeep({ id: preset.id, colors: preset.colors, angle: preset.angle }, 3).slice(0, 300);
            rewritePreset(preset, activeColors!, activeAngle);
            borrowed = preset;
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

/** アプリが前に戻ったら知らせる（React Native の AppState） */
function watchAppState(onActive: () => void) {
    waitFor(byProps("addEventListener", "currentState"), appState => {
        if (!isObject(appState) || typeof appState.addEventListener !== "function") return;
        try {
            let previous = appState.currentState;
            appState.addEventListener("change", (next: string) => {
                if (next === "active" && previous !== "active") onActive();
                previous = next;
            });
        } catch (err) {
            log("warn", "アプリの状態を見張れませんでした", err);
        }
    });
}

function withDispatcher(run: (dispatcher: any) => void) {
    waitFor(byProps("dispatch", "subscribe", "_actionHandlers"), dispatcher => {
        try { run(dispatcher); } catch (err) { log("error", "グラデーションの切り替えに失敗しました", err); }
    });
}

function applyWhenReady(presetId: number) {
    withDispatcher(dispatcher => {
        let ours = false;
        const apply = () => {
            ours = true;
            try {
                dispatcher.dispatch({ type: ACTION, presetId });
            } finally {
                ours = false;
            }
            gradientState.dispatched++;
            gradientState.status = photoMode
                ? `写真：Discord にはグラデーション（プリセット ${presetId}）と見せ、絵だけを消しています（重ねるグラデーションは Nexcord が描きます）`
                : `適用しました（プリセット ${presetId}）`;
        };

        // ① Discord がプリセットを切り替える操作（UPDATE_BACKGROUND_GRADIENT_PRESET）は、流れる前に Nexcord のものに書き換える
        before(dispatcher, "dispatch", args => {
            const action = args[0];
            if (ours || !activeColors || !isObject(action) || action.type !== ACTION || action.presetId === presetId) return undefined;
            noteRevert(`${ACTION}（${String(action.presetId)}）を書き換え`);
            gradientState.blocked++;
            return [{ ...action, presetId }, ...args.slice(1)];
        });

        // ② それ以外の操作（ログイン・アカウントの設定の同期など）で戻されたら、すぐ流し直す
        after(dispatcher, "dispatch", args => {
            if (ours || !activeColors) return undefined;
            const type = isObject(args[0]) && typeof args[0].type === "string" ? args[0].type : "";
            if (type) {
                noteAction(type);
                // ③ Store を見ても分からない戻し方があるので、きっかけになりそうな操作のあとは流し直す
                if (type !== ACTION && REASSERT_ON.test(type)) reassert?.(type);
            }
            const current = rawPresetId();
            if (current === undefined || current === presetId) return undefined;
            const action = args[0];
            noteRevert(isObject(action) && typeof action.type === "string" ? action.type : "不明な操作");
            redispatch?.();
            return undefined;
        });

        // 流し直しは 1 秒に 1 回まで。1 分に 20 回を超えたら、Discord とのけんかになっているので止める
        let last = 0;
        const recent: number[] = [];
        redispatch = () => {
            const now = Date.now();
            if (now - last < 1000) return;
            while (recent.length && now - recent[0] > 60000) recent.shift();
            if (recent.length >= 20) {
                gradientState.status = "Discord が戻し続けるので、流し直しを止めました";
                return;
            }
            last = now;
            recent.push(now);
            gradientState.restored++;
            setTimeoutSafe(apply, 0);
        };

        // ③ の流し直し。続けて来たものは 0.3 秒待ってまとめる。1 分に 30 回まで
        let pending = false;
        const reassertTimes: number[] = [];
        reassert = cause => {
            reassertCauses.set(cause, (reassertCauses.get(cause) ?? 0) + 1);
            if (pending) return;
            const now = Date.now();
            while (reassertTimes.length && now - reassertTimes[0] > 60000) reassertTimes.shift();
            if (reassertTimes.length >= 30) return;
            reassertTimes.push(now);
            pending = true;
            setTimeoutSafe(() => {
                pending = false;
                gradientState.reasserted++;
                apply();
            }, 300);
        };
        watchAppState(() => reassert?.("アプリが前に戻った"));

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

/** 直前に流れた Discord の操作（診断用、新しいものが後ろ） */
const recentActions: string[] = [];
function noteAction(type: string) {
    if (recentActions[recentActions.length - 1] === type) return;
    recentActions.push(type);
    if (recentActions.length > 8) recentActions.shift();
}
/** 背景のグラデーションがあり→なし、なし→ありになった記録 */
const transitions: string[] = [];
let lastHadBackground: boolean | undefined;
function noteBackground(has: boolean) {
    if (lastHadBackground === has) return;
    const first = lastHadBackground === undefined;
    lastHadBackground = has;
    if (first || transitions.length >= 10) return;
    transitions.push(`${has ? "なし→あり" : "あり→なし"}（直前の操作: ${recentActions.slice(-5).join(", ") || "なし"}）`);
}

/** 流し直すきっかけにする操作（アプリが戻った・アカウントの設定の同期・テーマの変更・つなぎ直し） */
const REASSERT_ON = /APP_STATE|USER_SETTINGS_PROTO|CONNECTION_OPEN|THEME|CUSTOM_THEME|ACCESSIBILITY|WINDOW_FOCUS|BACKGROUND_SYNC/;
const reassertCauses = new Map<string, number>();
let reassert: ((cause: string) => void) | undefined;

/** 戻した操作の名前を診断に残す（同じものは数だけ数える） */
const revertCauses = new Map<string, number>();
function noteRevert(cause: string) {
    revertCauses.set(cause, (revertCauses.get(cause) ?? 0) + 1);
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
    const lines = [`グラデーション: ${gradientState.status} / 流した回数 ${gradientState.dispatched}（戻す操作の書き換え ${gradientState.blocked}、戻されて流し直し ${gradientState.restored}）`];
    lines.push(`  流し直し（アプリが戻ったときなど）: ${gradientState.reasserted} 回 / 無くなった背景を埋めた: ${gradientState.filled} 回`);
    if (reassertCauses.size) lines.push(`  流し直しのきっかけ: ${[...reassertCauses].map(([k, n]) => `${k} ×${n}`).join(", ")}`);
    if (transitions.length) lines.push(`  背景の切り替わり: ${transitions.join(" / ")}`);
    if (revertCauses.size) lines.push(`  戻そうとした操作: ${[...revertCauses].map(([k, n]) => `${k} ×${n}`).join(", ")}`);
    if (gradientState.original) lines.push(`  借りたプリセット（元）: ${gradientState.original}`);
    if (photoMode) {
        const hits = Object.entries(gradientState.photoHits).map(([k, n]) => `${k} ${n}`).join(", ");
        lines.push(`  写真：写真を描く部品 ${gradientState.photoParts.join(", ") || "まだ見つからない"} / 写真で描いた ${gradientState.photoRenders} 回（${hits || "まだ"}）${PhotoStandIn ? "" : "（写真の部品が未登録なので透明）"}`);
        lines.push(`  写真：グラデーションの土台 ${gradientState.linearParts.join(", ") || "まだ見つからない"} / 写真にした ${gradientState.linearHits} 回・テーマの色ではないので残した ${gradientState.linearKept} 回${gradientState.linearKeptSamples.length ? `（${gradientState.linearKeptSamples.join(" / ")}）` : ""}`);
        if (gradientState.photoShapes.length) lines.push(`  写真：地を描く部品の形 ${gradientState.photoShapes.join(" / ")}`);
        lines.push(`  写真：サーバーの一覧 グラデーションにした ${gradientState.railFades} 回・形 ${gradientState.railShape || "まだ描いていない"}・親の地を透かした ${gradientState.railParents} 回（${gradientState.railParentColor || "色なし"}）`);
        lines.push(`  写真：中の地を透かした部品（スタンプのあいさつ） ${gradientState.clearedParts} 回・黒い影を薄くした ${gradientState.scrimSoftened} 回`);
        lines.push(`  写真：メッセージの一覧の後ろ ${gradientState.behindParts.join(", ") || "まだ見つからない"} / 元の形 ${gradientState.behindShapes.join(" / ") || "まだ描いていない"}`);
        lines.push(`  写真：ネイティブの部品の地 ${nativeGroundReport()}`);
        lines.push(`  写真：地の色の板 ${gradientState.plateHooks.join(", ") || "包めていない"} / 透かした ${gradientState.plates} 回（地の色 ${[...groundSet() ?? []].join(", ") || "まだ分からない"}）`);
        if (gradientState.overrideSamples.length) lines.push(`  写真：透明にした帯の色 ${gradientState.overrideSamples.join(" / ")}`);
    }
    if (gradientState.blurParts.length) lines.push(`  ぼかしの部品: ${gradientState.blurParts.join(" / ")}`);
    lines.push(`  生の色の表: ${gradientState.raw}`);
    lines.push(`  テーマ情報の色の書き換え: ${gradientState.contextPatched} 回（作り直し ${gradientState.contextCopied} 回）`);
    if (gradientState.contextSample) lines.push(`  グラデーション中の補足（書き換え前）: ${gradientState.contextSample}`);
    if (gradientCalls.length) lines.push("  Discord のグラデーションの計算:\n" + gradientCalls.map(l => "    " + l).join("\n"));
    return lines.join("\n");
}

// ---- Discord のグラデーションの計算を押さえる ----
// プリセットの色の名前を変換するだけでは色が変わらなかった（v0.0.15 の実機）。Discord は別の道で
// 色を作っているので、グラデーションの色・向きを返す関数を包んで、Nexcord の色・向きに置き換える。

const STORE_PATH = "modules/client_themes/ClientThemesBackgroundStore.tsx";
const UTIL_PATHS = [
    "modules/client_themes/native/ClientThemesUtils.tsx",
    "modules/client_themes/ClientThemesUtils.tsx",
    "modules/client_themes/native/MobileThemesUtils.tsx",
    "modules/client_themes/native/ClientThemesOverrides.tsx",
    "modules/client_themes/native/useColorThemeBackground.tsx"
];
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(.*\))$/i;

function parseColor(value: string): number[] | null {
    if (/^#[0-9a-f]{6}/i.test(value)) {
        const n = parseInt(value.slice(1, 7), 16);
        return [n >> 16 & 255, n >> 8 & 255, n & 255];
    }
    return null;
}

/** 0〜100 の位置での Nexcord の色 */
export function colorAt(colors: string[], percent: number) {
    const p = Math.min(100, Math.max(0, percent)) / 100 * (colors.length - 1);
    const i = Math.min(colors.length - 2, Math.floor(p));
    const a = parseColor(colors[i]), b = parseColor(colors[i + 1]);
    if (!a || !b) return colors[Math.round(p)];
    const t = p - i;
    return toHex(a.map((v, k) => v + (b[k] - v) * t));
}

/** Nexcord の色を、Discord が返した数にそろえる */
export function resample(colors: string[], count: number) {
    if (count === colors.length) return [...colors];
    return Array.from({ length: count }, (_, i) => colorAt(colors, count === 1 ? 0 : i / (count - 1) * 100));
}

function isColorList(value: unknown): value is string[] {
    return Array.isArray(value) && value.length >= 2 && value.every(v => typeof v === "string" && COLOR_RE.test(v));
}

/** Discord の返した値のうち、グラデーションの色・向きを Nexcord のものにする。変えなければ undefined */
export function replaceGradientValue(fnName: string, args: unknown[], result: unknown): unknown {
    if (!activeColors) return undefined;
    if (isColorList(result)) return resample(activeColors, result.length);
    if (typeof result === "number" && /angle/i.test(fnName)) return activeAngle;
    if (typeof result === "string" && COLOR_RE.test(result) && /percentage/i.test(fnName)) {
        const percent = args.find(a => typeof a === "number" && a >= 0 && a <= 100) as number | undefined;
        return percent === undefined ? undefined : colorAt(activeColors, percent);
    }
    if (isObject(result) && !Array.isArray(result)) {
        let changed = false;
        const copy: Record<string, unknown> = { ...result };
        if (isColorList(copy.colors)) { copy.colors = resample(activeColors, copy.colors.length); changed = true; }
        if (typeof copy.angle === "number") { copy.angle = activeAngle; changed = true; }
        return changed ? copy : undefined;
    }
    return undefined;
}

function record(where: string, args: unknown[], result: unknown, replaced: unknown) {
    const n = callCounts.get(where) ?? 0;
    if (n >= 2 || gradientCalls.length >= 60) return;
    callCounts.set(where, n + 1);
    const text = `${where}(${describeDeep(args, 2).slice(1, -1)}) → ${describeDeep(result, 2)}${replaced !== undefined ? " ⇒ 置き換え" : ""}`;
    gradientCalls.push(text.slice(0, 400));
}

function wrapUtils(path: string, exports: Record<string, any>) {
    const short = path.replace(/^modules\/client_themes\//, "");
    for (const key of Object.keys(exports)) {
        // フック（use〜）と部品（大文字）は包まない
        if (typeof exports[key] !== "function" || /^use|^[A-Z]/.test(key)) continue;
        wrapUtil(path, short, exports, key);
    }
}

/**
 * グラデーションの計算の関数を 1 つ包む。包む関数はループの中で作らない
 * （Hermes では、どの関数もループの最後の名前で置き換え・記録されていた。api/patcher.ts を参照）
 */
function wrapUtil(path: string, short: string, exports: Record<string, any>, key: string) {
    try {
        const isBackgroundHook = /useColorThemeBackground/.test(path) && key === "default";
        after(exports, key, (args, result) => {
            if (isBackgroundHook) {
                noteBackground(isObject(result));
                if (suppressDiscord) {
                    if (result != null) gradientState.filled++;
                    return null;
                }
                // ④ Discord が背景のグラデーションを無しにしても、Nexcord のものを返す
                if (result == null && activeColors && borrowed && gradientState.dispatched > 0) {
                    gradientState.filled++;
                    record(`${short}.${key}`, args, result, borrowed);
                    return borrowed;
                }
            }
            const replaced = replaceGradientValue(key, args, result);
            record(`${short}.${key}`, args, result, replaced);
            return replaced;
        });
    } catch { }
}

let storeRef: Record<string, any> | undefined;
let bypass = false;

/** Discord が本当に使っているプリセットの番号（包む前の値）。分からなければ undefined */
function rawPresetId(): number | null | undefined {
    if (!storeRef || typeof storeRef.gradientPreset !== "function") return undefined;
    bypass = true;
    try {
        const preset = storeRef.gradientPreset();
        return isObject(preset) && typeof preset.id === "number" ? preset.id : null;
    } catch {
        return undefined;
    } finally {
        bypass = false;
    }
}

function wrapStore(store: Record<string, any>) {
    storeRef = store;
    if (typeof store.gradientPreset === "function") {
        instead(store, "gradientPreset", (args, original) => {
            const result = original(...args);
            if (bypass) return result;
            if (suppressDiscord) return null;
            try {
                record("Store.gradientPreset", args, isObject(result) ? { id: result.id, angle: result.angle } : result, undefined);
            } catch { }
            if (!activeColors || !borrowed) return result;
            // Discord が別のもの（または無し）に戻していたら、借りたプリセットを返し、もう一度流す
            if (!isObject(result) || result.id !== borrowed.id) {
                redispatch?.();
                return borrowed;
            }
            return result;
        });
    }
    if (typeof store.getLinearGradient === "function") {
        after(store, "getLinearGradient", (args, result) => {
            if (suppressDiscord && !bypass) return null;
            const replaced = replaceGradientValue("getLinearGradient", args, result);
            record("Store.getLinearGradient", args, result, replaced);
            return replaced;
        });
    }
}

/** ファイルが読み込まれたら包む。ループの中で関数を作らないよう、1 つずつここで待つ（api/patcher.ts を参照） */
function watchUtilPath(path: string) {
    waitForFilePath(path, exports => {
        if (isObject(exports) && !isProxyLike(exports)) {
            try { wrapUtils(path, exports); } catch (err) { log("warn", "グラデーションの計算を包めませんでした", err); }
        }
    });
}

function watchGradientModules() {
    for (const path of UTIL_PATHS) watchUtilPath(path);
    waitForFilePath(STORE_PATH, exports => {
        const store = isObject(exports) ? exports.default : undefined;
        if (isObject(store) && !isProxyLike(store)) {
            try { wrapStore(store); } catch (err) { log("warn", "グラデーションの保存場所を包めませんでした", err); }
        }
    });
}

// ---- テーマ情報の中のグラデーションの色 ----
// v0.0.17 の実機の診断で、Discord はグラデーションの色を、計算済みの値としてテーマ情報
// （resolveSemanticColor の 3 つめの引数の gradient）に持っていると分かった：
//   {theme, colors: {gradient.start, gradient.mid, gradient.end, gradient.top, gradient.bottom, gradient.primary, gradient.secondary}}
// primary・secondary が元の色、start・mid・end はそれを黒に 80% 寄せた色（#062053 → #010611）。
// この色の組を Nexcord の色で作り直して書き換える。

const DARKEN = 0.8;
const PATCHED = Symbol.for("nexcord.gradientColors");

/** Nexcord の色から、Discord のテーマ情報と同じ形の色の組を作る */
export function gradientContextColors(colors: string[], angle: number): Record<string, string> {
    const first = colors[0], last = colors[colors.length - 1];
    const middle = colors.length >= 3 ? colors[Math.floor(colors.length / 2)] : colorAt(colors, 50);
    const start = mix(first, "black", DARKEN), end = mix(last, "black", DARKEN);
    // 向きが下向き（90〜270 度）なら上に終わりの色が来る（Discord の 239 度のときと同じ並び）
    const endOnTop = Math.cos(angle * Math.PI / 180) < 0;
    return {
        "gradient.start": start,
        "gradient.mid": mix(middle, "black", DARKEN),
        "gradient.end": end,
        "gradient.top": endOnTop ? end : start,
        "gradient.bottom": endOnTop ? start : end,
        "gradient.primary": first,
        "gradient.secondary": last
    };
}

let contextColors: Record<string, string> | null = null;

function ourContextColors() {
    if (!activeColors) return null;
    return contextColors ??= gradientContextColors(activeColors, activeAngle);
}

/**
 * グラデーションの情報（{theme, colors}）の色を Nexcord のものにする。
 * 書き換えられたら同じものを、書き換えられない（凍っている）ときは作り直したものを返す。変えなければ undefined
 */
export function rewriteGradientInfo(gradient: unknown): Record<string, any> | undefined {
    const ours = ourContextColors();
    if (!ours || !isObject(gradient) || !isObject(gradient.colors)) return undefined;
    const colors = gradient.colors as Record<string, unknown>;
    if (!Object.keys(colors).some(k => k.startsWith("gradient."))) return undefined;
    if ((colors as any)[PATCHED]) return gradient;
    noteOriginalGrounds(colors);
    const next: Record<string, unknown> = { ...colors };
    for (const key of Object.keys(ours)) if (key in next) next[key] = ours[key];

    if (!Object.isFrozen(colors)) {
        try {
            Object.assign(colors, next);
            Object.defineProperty(colors, PATCHED, { value: true });
            gradientState.contextPatched++;
            return gradient;
        } catch { }
    }
    const copy = { ...gradient, colors: next };
    Object.defineProperty(next, PATCHED, { value: true });
    gradientState.contextCopied++;
    return copy;
}

/** resolveSemanticColor の前に呼ぶ：渡されたテーマ情報のグラデーションの色を書き換える */
export function patchGradientContext(context: unknown) {
    if (!activeColors || !isObject(context) || !isObject(context.gradient)) return;
    const rewritten = rewriteGradientInfo(context.gradient);
    if (rewritten && rewritten !== context.gradient && !Object.isFrozen(context)) {
        try { context.gradient = rewritten; } catch { }
    }
}

/** テーマ情報を作る Discord の関数（getGradientThemeFromFlags）を包む */
function watchGradientTheme() {
    waitFor(byProps("getGradientThemeFromFlags"), exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        try {
            after(exports, "getGradientThemeFromFlags", (args, result) => {
                const rewritten = rewriteGradientInfo(result);
                record("getGradientThemeFromFlags", args, result, rewritten);
                return rewritten;
            });
        } catch (err) {
            log("warn", "グラデーションのテーマ情報を包めませんでした", err);
        }
    });
}

// ---- 写真のとき：テーマのグラデーションを描くところに、写真を描く ----
// v0.0.37 の実機では、ThemedGradient などを写真にしても、チャットの画面はテーマのグラデーションの色のままだった
// （入力欄のまわりの帯が、グラデーションの端の色 #271c33 とほぼ同じ #251d32）。チャットの地は別の部品が描いている。
// そこで 3 つの段で写真を描く。どれも、写真は画面の左上にそろえるので、重なっても継ぎ目は出ない。
// 1. ThemedGradient・ScreenAlignedThemedGradient：元の部品を描いたうえで、その外側の形（style）のまま写真の箱にする
// 2. グラデーションを描く土台（LinearGradient）：色がテーマのグラデーションの色なら、同じ形の写真の箱にする
// 3. チャットの地・見出し・入力欄の下の幕を描く部品：いちばん下に写真を敷き、地の色を透かす
// 4. メッセージの一覧（ChatView）：一覧のすぐ後ろ（同じ親の中の 1 つ前）に写真を置き、一覧の地を透かす（v0.0.43 から）。
//    v0.0.42 の実機では、チャットの一覧が #080808 の黒い地になった。その黒い層は一覧より奥にあり、どの部品かは
//    分からなかったので、一覧のすぐ後ろに写真を置いて、奥の層に左右されないようにする。
// あわせて、Discord がグラデーションの端の色で塗る帯（ClientThemesOverrides の色）を、写真のときだけ透明にする。

const THEMED_GRADIENT_PATHS = [
    "modules/client_themes/native/ThemedGradient.tsx",
    "modules/channel_list_v2/native/ScreenAlignedThemedGradient.tsx"
];
/**
 * 外の形を借りずに、親の箱いっぱいに写真を描く部品。ScreenAlignedThemedGradient は画面にそろえるため左にずらした箱で、
 * その形を借りると、v0.0.42 の実機ではチャンネル一覧・DM 一覧の右の 4 分の 1 ほどが写真のない暗い地になった
 */
const FILL_PARENT = /ScreenAlignedThemedGradient/;
/** メッセージの一覧の部品（その 1 つ前に写真を置く） */
const PHOTO_BEHIND_PATHS = [
    "modules/chat/native/ChatView.tsx"
];
const FILL_STYLE = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 };
/** 地を描く部品（中のいちばん下に写真を敷く） */
const PHOTO_BACKGROUND_PATHS = [
    "modules/main_tabs_v2/native/panels/MainTabsBackgroundChat.tsx",
    // チャットの画面の枠（見出し・一覧・入力欄をまとめた、横から滑って入る箱）。ここに写真がないと、
    // 見出しのところで下の一覧が透けて、見出しの文字が重なった（v0.0.44 の実機）
    "modules/main_tabs_v2/native/panels/ChannelScreenFrameContainer.tsx",
    // VC の詳細（参加する前の、話している人の一覧）。地が透けて、後ろの一覧が見えて読みにくかった（v0.0.44 の実機）
    "modules/voice_panel/native/VoicePanelContainer.tsx",
    "modules/main_tabs_v2/native/panels/ThemedHeaderBackgroundGradient.tsx",
    "modules/chat_input/native/ChatInputScrimGradient.tsx",
    // 下の帯（タブバー）の後ろの影。写真のとき、帯の下半分から画面の下までが紫の帯になっていた（v0.0.48 の実機）
    "modules/main_tabs_v2/native/you_bar/YouBarFloatingShade.tsx",
    // DM の「手を振る」のスタンプ。v0.0.45 で地の色の板を透かしたが、v0.0.47 の実機でもスタンプの後ろが紫の地のままだった。
    // v0.0.48 で部品の中に写真を敷いたが、一覧と一緒に動くので、スクロールすると写真がずれて継ぎ目が出た（v0.0.50 の実機）。
    // いまは写真を敷かず、中の地の色を透かす（CLEAR_PARTS）
    "modules/messages/native/DMMessageStickerGreeting.tsx",
    // サーバーの名前・検索の見出し。透けて、後ろのチャンネルの一覧が見出しの文字と重なっていた（v0.0.48 の実機）
    "modules/channel_list_v2/native/RedesignGuildHeader.tsx",
    // 一覧をスクロールしたときに上に出る、固定の見出し（サーバーの名前・人数・検索）。v0.0.49 の実機でも、
    // ここが透けて、下を流れるチャンネルの名前が見出しの文字に重なっていた
    "modules/channel_list_v2/native/components/ChannelListStickyHeader.tsx"
];
/** 見出しの部品（画面全体の大きさの箱だったときは写真を敷かない。一覧ごと隠さないため） */
const HEADER_PART = /ChannelListStickyHeader|RedesignGuildHeader/;
/** サーバーの一覧（左の列）。写真のとき、黒い不透明な地が写真とくっきり分かれていたので、横のグラデーションにする */
const RAIL_PATHS = ["modules/guilds_bar/native/GuildsBar.tsx"];
/** 列の地の濃さ（左の端 → 右の端）。右の端は、となりの一覧の地の濃さに近づける */
export const RAIL_FADE = [0.62, 0.55, 0.48, 0.42, 0.37, 0.33];
/**
 * 写真のときは何も描かない部品（入力欄の後ろの影・タブバーの後ろの影）。影はグラデーションの地の色で
 * 塗られて紫の帯になっていた（v0.0.47 の実機）。v0.0.48 では代わりに写真を貼ったが、貼った写真の端が
 * メッセージの上に段になって見えた（v0.0.48 の実機）。写真を足さず、何も描かずに後ろの写真をそのまま見せる
 */
const PHOTO_ONLY = /ChatInputScrimGradient|YouBarFloatingShade/;
/** 写真を敷かず、描いたものの中の地の色を透かす部品（一覧と一緒に動くので、写真を敷くとずれる） */
const CLEAR_PARTS = /DMMessageStickerGreeting/;
const OVERRIDES_PATH = "modules/client_themes/native/ClientThemesOverrides.tsx";
const OVERRIDE_HOOKS = ["useGradientBottom", "useGradientTop", "useGradientMidpoint"];
const REACT_MEMO = Symbol.for("react.memo");
const REACT_FORWARD_REF = Symbol.for("react.forward_ref");
const REACT_FRAGMENT = Symbol.for("react.fragment");

/** グラデーションの代わりに描く写真の部品（ui/ThemeBackground の PhotoFill。読み込みが輪にならないように、あとから登録する） */
let PhotoStandIn: unknown;
export function setPhotoStandIn(component: unknown) {
    PhotoStandIn = component;
}

function countHit(label: string) {
    gradientState.photoHits[label] = (gradientState.photoHits[label] ?? 0) + 1;
}

function isElementLike(value: unknown): value is { type: any; key: any; props: Record<string, any>; } {
    return isObject(value) && "type" in value && isObject((value as any).props);
}

/** 写真を敷いた箱（大きさ・位置は渡した style のまま。中身はその上にそのまま） */
export function photoStandIn(props: unknown): unknown {
    gradientState.photoRenders++;
    const p = isObject(props) ? props : {};
    try {
        const { View } = getReactNative();
        if (View) return h(View, { style: p.style, pointerEvents: "box-none" }, PhotoStandIn ? h(PhotoStandIn, null) : null, p.children);
    } catch { }
    return p.children ?? null;
}

/** 元の部品が描いたもののいちばん外の形（style）を使って、写真の箱にする（大きさを元とそろえる） */
export function photoFromRendered(rendered: unknown, props: unknown): unknown {
    const p = isObject(props) ? props : {};
    const style = isElementLike(rendered) && rendered.props.style != null ? rendered.props.style : p.style;
    return photoStandIn({ style, children: p.children });
}

/**
 * 部品（関数・memo・forwardRef）を、写真のときだけ写真の箱にする。包めたら true。
 * 元の部品はいつも描く（中で使う React のフックの数を、写真のときとそうでないときで変えないため）
 */
function standInComponent(holder: Record<string, any>, key: string, label: string, fillParent = false): boolean {
    const value = holder[key];
    if (typeof value === "function") {
        instead(holder, key, (args, original) => {
            const out = original(...args);
            if (!photoMode) return out;
            // 元の部品はもう描いたので、ここから先で失敗しても元の結果を返す（元の部品をもう一度描かない）
            try {
                countHit(label);
                if (fillParent) return photoStandIn({ style: FILL_STYLE, children: isObject(args[0]) ? args[0].children : undefined });
                return photoFromRendered(out, args[0]);
            } catch {
                return out;
            }
        });
        gradientState.photoParts.push(fillParent ? `${label}（親いっぱい）` : label);
        return true;
    }
    if (!isObject(value)) return false;
    if (value.$$typeof === REACT_MEMO) return standInComponent(value, "type", `${label}（memo）`, fillParent);
    if (value.$$typeof === REACT_FORWARD_REF && typeof value.render === "function") return standInComponent(value, "render", `${label}（forwardRef）`, fillParent);
    return false;
}

function typeLabel(type: unknown): string {
    if (typeof type === "string") return type;
    if (type === REACT_FRAGMENT) return "Fragment";
    return nameOf(type) ?? (typeof type === "function" ? "無名" : String((type as any)?.$$typeof?.description ?? typeof type));
}

/** 診断用：描いたもののいちばん外の形（部品の種類・style の中身・子の数） */
function describeRendered(rendered: unknown): string {
    if (!isElementLike(rendered)) return rendered == null ? "なし" : typeof rendered;
    const style = flattenStyle(rendered.props.style);
    const keys = Object.keys(style).slice(0, 8).join(",");
    const bg = typeof style.backgroundColor === "string" ? ` 地=${style.backgroundColor}` : "";
    const kids = rendered.props.children;
    const count = Array.isArray(kids) ? kids.length : kids == null ? 0 : 1;
    const colors = Array.isArray(rendered.props.colors) ? ` 色=${rendered.props.colors.slice(0, 4).join(",")}` : "";
    return `${typeLabel(rendered.type)}{${keys}}${bg}${colors} 子${count}`;
}

function flattenStyle(style: unknown): Record<string, any> {
    if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
    return isObject(style) ? style : {};
}

/** チャット画面のいちばん下（ホームバーの分）に敷く部品。Mirei AI が入力欄の板とつなげるために登録する */
let ScreenFoot: (() => unknown) | undefined;
export function setScreenFoot(component: (() => unknown) | undefined) {
    ScreenFoot = component;
}
/** チャット画面の枠（画面いっぱい）。入力欄の箱は画面の下の手前で切れるので、下の帯はこちらに敷く */
const SCREEN_FRAME = /ChannelScreenFrameContainer\.default$/;

/** 地を描く部品の描いたものの、いちばん下に写真を敷く（ネイティブの箱なら地の色も透かす） */
export function underlayPhoto(rendered: unknown, foot?: unknown): unknown {
    if (!isElementLike(rendered) || !PhotoStandIn) return rendered;
    const React = getReact();
    if (typeof React.cloneElement !== "function") return rendered;
    const photo = h(PhotoStandIn, { key: "nexcord-photo" });
    const type = rendered.type;
    // 下の帯は写真のすぐ上・中身より下に置く（中身を隠さない）
    const under = foot ? [photo, foot] : [photo];
    if (type === REACT_FRAGMENT) return React.cloneElement(rendered, undefined, ...under, rendered.props.children);
    const name = typeLabel(type);
    const hostLike = typeof type === "string" || /View/.test(name);
    const props = hostLike ? { style: [rendered.props.style, { backgroundColor: "transparent" }] } : undefined;
    return React.cloneElement(rendered, props, ...under, rendered.props.children);
}

/** 描いたもののいちばん外の箱が、親いっぱい（上下とも 0、または flex: 1）か */
export function fillsScreen(rendered: unknown): boolean {
    if (!isElementLike(rendered)) return false;
    const style = flattenStyle(rendered.props.style);
    if (style.flex === 1 || style.flexGrow === 1) return true;
    const topZero = style.top === 0 || style.inset === 0;
    const bottomZero = style.bottom === 0 || style.inset === 0;
    return style.position === "absolute" && topZero && bottomZero;
}

/**
 * 写真のとき、影の部品の影を描かない（後ろの写真をそのまま見せる）。中身（子）は残す。
 * v0.0.49 では丸ごと描かなかったため、影の中にある「入力中」の表示まで消えた（v0.0.50 の実機）
 */
export function photoOnly(rendered: unknown, keepChildren = true): unknown {
    if (!isElementLike(rendered) || !PhotoStandIn) return rendered;
    // タブバーの後ろの影（Fragment に影が 3 つ）は、子も影なので何も描かない。v0.0.51 で子を残したら、画面の下に紫の帯が戻った
    if (!keepChildren) return null;
    // 子のうち、影そのもの（グラデーションの部品・colors を持つもの）は描かない。v0.0.51 では子を全部残したため、
    // 入力欄の後ろの影の子にあった紫のグラデーションが、DM の下半分を塗りつぶした（実機）
    const kids = (Array.isArray(rendered.props.children) ? rendered.props.children : [rendered.props.children])
        .filter(child => child != null && child !== false && !isShadeChild(child));
    if (!kids.length) return null;
    const { View } = getReactNative();
    const style = { ...flattenStyle(rendered.props.style) };
    delete style.backgroundColor;
    const inner = kids.map(child => clearInside(child));
    if (!View) return inner.length === 1 ? inner[0] : inner;
    return h(View, { style, pointerEvents: rendered.props.pointerEvents ?? "box-none" }, ...inner);
}

/** 影そのものの子か（グラデーションの部品、または colors を持つ部品） */
function isShadeChild(child: unknown): boolean {
    if (!isElementLike(child)) return false;
    if (Array.isArray(child.props.colors)) return true;
    return /Gradient|Scrim|Shade|Blur/.test(typeLabel(child.type));
}

/** 描いたもの（要素の木）の中の、地の色を持つ箱をすべて透かす。たどる数には上限を置く */
export function clearInside(rendered: unknown): unknown {
    const clone = getReact().cloneElement;
    if (typeof clone !== "function") return rendered;
    let budget = 200;
    let cleared = 0;
    const walk = (node: unknown): unknown => {
        if (budget-- <= 0) return node;
        if (Array.isArray(node)) return node.map(walk);
        if (!isElementLike(node)) return node;
        const kids = node.props.children;
        const nextKids = kids == null ? kids : walk(kids);
        const hostLike = typeof node.type === "string" || /View/.test(typeLabel(node.type));
        const clear = hostLike && opaqueBackground(flattenStyle(node.props.style));
        if (!clear && nextKids === kids) return node;
        if (clear) cleared++;
        const props = clear ? { style: [node.props.style, { backgroundColor: "transparent" }] } : undefined;
        return kids == null ? clone(node as any, props) : clone(node as any, props, ...(Array.isArray(nextKids) ? nextKids : [nextKids]));
    };
    const out = walk(rendered);
    if (cleared) gradientState.clearedParts++;
    return out;
}

/** 地の色を、左から右へ薄くなるグラデーションにする（細い縦の帯を並べて描く） */
export function railFadeColors(base: string): string[] {
    const c = readColor(base);
    if (!c) return [];
    const rgb = `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, `;
    return RAIL_FADE.map(a => `${rgb}${a})`);
}

function RailFade(props: { colors: string[]; }) {
    const { View } = getReactNative();
    if (!View) return null;
    return h(View, { pointerEvents: "none", style: { ...FILL_STYLE, flexDirection: "row" } },
        ...props.colors.map((color, i) => h(View, { key: `f${i}`, style: { flex: 1, backgroundColor: color } })));
}

/** 列のいちばん外の箱が不透明な地なら、地を透かして、横のグラデーションを敷く */
export function fadeRail(rendered: unknown): unknown {
    if (!isElementLike(rendered)) return rendered;
    const React = getReact();
    if (typeof React.cloneElement !== "function") return rendered;
    const hostLike = typeof rendered.type === "string" || /View/.test(typeLabel(rendered.type));
    if (!hostLike) return rendered;
    const style = flattenStyle(rendered.props.style);
    if (!opaqueBackground(style)) return rendered;
    const colors = railFadeColors(String(style.backgroundColor));
    if (!colors.length) return rendered;
    gradientState.railFades++;
    return React.cloneElement(rendered, { style: [rendered.props.style, { backgroundColor: "transparent" }] }, h(RailFade, { key: "nexcord-rail", colors }), rendered.props.children);
}

/** サーバーの一覧の部品（包んだあとのもの）。この部品を子に持つ箱の地を透かす */
const railTypes = new Set<unknown>();
/** 列の幅（Discord の左の列はおよそ 60。となりの一覧の丸い角の下まで少し広く塗る） */
const RAIL_WIDTH = 64;

function hasRailChild(children: unknown, depth: number): boolean {
    if (depth > 2 || children == null) return false;
    if (Array.isArray(children)) {
        for (const child of children) if (hasRailChild(child, depth)) return true;
        return false;
    }
    if (!isElementLike(children)) return false;
    if (railTypes.has(children.type)) return true;
    return hasRailChild(children.props.children, depth + 1);
}

/**
 * サーバーの一覧を中に持つ箱の地が不透明なら、地を透かし、列の幅だけ横のグラデーションを敷いた props を返す。違えば undefined。
 * v0.0.49 で列の部品そのものの地を変えたが、黒い地は列を入れている箱のほうにあり、変わらなかった（v0.0.50 の実機）
 */
export function clearRailParent(props: Record<string, any>): Record<string, any> | undefined {
    // 要素を作るたびに呼ばれるので、安い確かめから順に行う
    if (!railTypes.size || props.children == null) return undefined;
    const bg = lastBackground(props.style);
    if (typeof bg !== "string" || !hasRailChild(props.children, 0)) return undefined;
    const c = readColor(bg);
    if (!c || c[3] < 0.9) return undefined;
    const colors = railFadeColors(String(bg));
    if (!colors.length) return undefined;
    gradientState.railParents++;
    if (!gradientState.railParentColor) gradientState.railParentColor = String(bg);
    const { View } = getReactNative();
    const fade = View ? h(View, { key: "nexcord-rail-parent", pointerEvents: "none", style: { position: "absolute", top: 0, bottom: 0, left: 0, width: RAIL_WIDTH, zIndex: -1 } }, h(RailFade, { colors })) : null;
    const kids = Array.isArray(props.children) ? props.children : [props.children];
    return { ...props, style: [props.style, { backgroundColor: "transparent" }], children: fade ? [...kids, fade] : kids };
}

function watchRailPart(path: string) {
    const short = path.replace(/^modules\//, "").replace(/\.tsx$/, "");
    waitForFilePath(path, exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        try {
            const done = wrapExports(exports, /GuildsBar$/, out => {
                if (!photoMode) return out;
                if (!gradientState.railShape) gradientState.railShape = describeRendered(out).slice(0, 200);
                return fadeRail(out);
            });
            for (const key of Object.keys(exports)) if (key === "default" || /GuildsBar$/.test(key)) railTypes.add(exports[key]);
            gradientState.photoParts.push(done.length ? `${short.split("/").pop()}（列のグラデーション）` : `${short}（包めない）`);
        } catch (err) {
            log("warn", "サーバーの一覧の地を変えられませんでした", err);
        }
    });
}

function watchBackgroundPart(path: string) {
    const short = path.replace(/^modules\//, "").replace(/\.tsx$/, "");
    waitForFilePath(path, exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        try {
            let wrapped = false;
            for (const key of Object.keys(exports)) {
                wrapped = underlayComponent(exports, key, `${short.split("/").pop()}.${key}`) || wrapped;
            }
            if (!wrapped) gradientState.photoParts.push(`${short}（形が分からず包めない：${Object.keys(exports).join(",")}）`);
        } catch (err) {
            log("warn", "地を描く部品に写真を敷けませんでした", err);
        }
    });
}

function underlayComponent(holder: Record<string, any>, key: string, label: string): boolean {
    const value = holder[key];
    if (typeof value === "function") {
        // 名前が use で始まるものはフック（部品ではない）
        if (/^use[A-Z]/.test(key) || /^use[A-Z]/.test(value.name ?? "")) return false;
        let described = false;
        instead(holder, key, (args, original) => {
            const out = original(...args);
            if (!photoMode) return out;
            if (!described) {
                described = true;
                try { gradientState.photoShapes.push(`${label}: ${describeRendered(out)}`.slice(0, 220)); } catch { }
            }
            countHit(label);
            try {
                if (PHOTO_ONLY.test(label)) return photoOnly(out, !/YouBarFloatingShade/.test(label));
                if (CLEAR_PARTS.test(label)) return clearInside(out);
                if (HEADER_PART.test(label) && fillsScreen(out)) return out;
                const foot = ScreenFoot && SCREEN_FRAME.test(label) ? h(ScreenFoot, { key: "nexcord-foot" }) : undefined;
                return underlayPhoto(out, foot);
            } catch { return out; }
        });
        gradientState.photoParts.push(label);
        return true;
    }
    if (!isObject(value)) return false;
    if (value.$$typeof === REACT_MEMO) return underlayComponent(value, "type", `${label}（memo）`);
    if (value.$$typeof === REACT_FORWARD_REF && typeof value.render === "function") return underlayComponent(value, "render", `${label}（forwardRef）`);
    return false;
}

// ---- メッセージの一覧のすぐ後ろに写真を置く ----

/** 地の色が見えるほど濃いか（透明・ほぼ透明の色はそのまま） */
function opaqueBackground(style: Record<string, any>): boolean {
    const c = readColor(style.backgroundColor);
    return !!c && c[3] > 0.05;
}

/**
 * 一覧の部品が描いたものの 1 つ前に写真を置く（Fragment で並べる。前にあるほうが奥に描かれる）。
 * 一覧のいちばん外がネイティブの箱で、見えるほど濃い地を持っていれば、その地を透かす
 */
export function photoBehind(rendered: unknown): unknown {
    if (!PhotoStandIn || rendered == null || typeof rendered !== "object") return rendered;
    const React = getReact() as { cloneElement?: (...args: any[]) => unknown; Fragment?: unknown; };
    let main: unknown = rendered;
    if (isElementLike(rendered) && typeof React.cloneElement === "function") {
        const hostLike = typeof rendered.type === "string" || /View/.test(typeLabel(rendered.type));
        if (hostLike && opaqueBackground(flattenStyle(rendered.props.style))) {
            main = React.cloneElement(rendered, { style: [rendered.props.style, { backgroundColor: "transparent" }] });
        }
    }
    return h((React.Fragment ?? REACT_FRAGMENT) as any, null, h(PhotoStandIn, { key: "nexcord-photo-behind" }), main);
}

/** 部品（関数・クラス・memo・forwardRef）を、写真のときだけ「写真＋元の部品」にする。包めたら true */
function behindComponent(holder: Record<string, any>, key: string, label: string): boolean {
    const value = holder[key];
    if (typeof value === "function") {
        if (/^use[A-Z]/.test(key) || /^use[A-Z]/.test(value.name ?? "")) return false;
        const proto = value.prototype;
        if (proto && typeof proto.render === "function") return behindComponent(proto, "render", `${label}（クラス）`);
        let described = false;
        instead(holder, key, (args, original) => {
            const out = original(...args);
            if (!photoMode) return out;
            if (!described) {
                described = true;
                try { gradientState.behindShapes.push(`${label}: ${describeRendered(out)}`.slice(0, 220)); } catch { }
            }
            countHit(label);
            try { return photoBehind(out); } catch { return out; }
        });
        gradientState.behindParts.push(label);
        return true;
    }
    if (!isObject(value)) return false;
    if (value.$$typeof === REACT_MEMO) return behindComponent(value, "type", `${label}（memo）`);
    if (value.$$typeof === REACT_FORWARD_REF && typeof value.render === "function") return behindComponent(value, "render", `${label}（forwardRef）`);
    return false;
}

// ---- チャットの一覧・入力欄のネイティブの部品の地の色 ----
// iOS のチャットの一覧（DCDChat）と入力欄（DCDChatInput）はネイティブの部品で、地の色を style とは別の
// backgroundColor で受け取る。写真のとき、Discord はここに 9 割ほど不透明な暗い色（一覧）や、グラデーションの端の色
// （入力欄のまわりの帯、#271c33 など）を渡すので、後ろに敷いた写真が隠れていた（v0.0.43 の実機で、チャットだけ
// 一覧の 3 分の 1 の明るさになり、入力欄のまわりが紫の帯になった）。写真のときだけ、この色を透明にする。

const NATIVE_GROUND_PARTS: readonly (readonly [string, string])[] = [
    ["../discord_common/js/packages/rtn-codegen/js/ChatNativeComponent.tsx", "チャットの一覧"],
    ["../discord_common/js/packages/rtn-codegen/js/ChatInputNativeComponent.tsx", "入力欄"]
];
const CLEAR = "#00000000";

/** 見える色か（透明・ほぼ透明でない） */
function visibleColor(value: unknown) {
    const c = readColor(value);
    return !!c && c[3] > 0.02;
}

/**
 * ネイティブの部品に渡す props の地の色（backgroundColor と style の backgroundColor）を透明にした写しを返す。
 * 変えるものがないときは、同じ props を返す。note には元の色を渡す
 */
export function clearGroundProps<T>(props: T, note?: (before: string) => void): T {
    if (!isObject(props)) return props;
    const src = props as Record<string, any>;
    let next: Record<string, any> | undefined;
    if (visibleColor(src.backgroundColor)) {
        next = { ...src, backgroundColor: CLEAR };
        note?.(String(src.backgroundColor));
    }
    const styleColor = flattenStyle(src.style).backgroundColor;
    if (visibleColor(styleColor)) {
        next = { ...(next ?? src), style: [src.style, { backgroundColor: "transparent" }] };
        note?.(`style ${String(styleColor)}`);
    }
    return (next ?? props) as T;
}

function noteNativeGround(label: string, before: string) {
    const entry = gradientState.nativeGround[label];
    if (!entry) return;
    entry.count++;
    if (!entry.before.includes(before) && entry.before.length < 80) entry.before = entry.before ? `${entry.before}, ${before}` : before;
}

function nativeGroundReport() {
    const parts = NATIVE_GROUND_PARTS.map(([, label]) => {
        const entry = gradientState.nativeGround[label];
        if (!entry) return `${label} まだ見つからない`;
        if (!entry.found) return `${label} 包めない`;
        return entry.count ? `${label} ${entry.before} → 透明（${entry.count} 回）` : `${label} 包んだ（まだ写真で描いていない）`;
    });
    return parts.join(" / ");
}

/** ネイティブの部品（default）を、写真のときだけ地の色を透明にして描く部品に差し替える。差し替えられたら true */
export function wrapNativeGround(exports: Record<string, any>, label: string): boolean {
    const original = exports.default;
    if (original == null || (typeof original !== "string" && typeof original !== "function" && typeof original !== "object")) return false;
    const React = getReact() as { forwardRef?: (render: (props: any, ref: any) => unknown) => any; createElement?: (...args: any[]) => unknown; };
    if (typeof React.forwardRef !== "function" || typeof React.createElement !== "function") return false;
    const create = React.createElement;
    // 部品の中で使う ref（スクロールなどの命令）は、そのまま元の部品に渡す
    const Wrapped = React.forwardRef((props: Record<string, any>, ref: unknown) => {
        const next = photoMode ? clearGroundProps(props, before => noteNativeGround(label, before)) : props;
        return create(original, ref == null ? next : { ...next, ref });
    });
    try { Wrapped.displayName = `Nexcord(${typeof original === "string" ? original : label})`; } catch { }
    try {
        exports.default = Wrapped;
    } catch {
        return false;
    }
    return exports.default === Wrapped;
}

function watchNativeGround(path: string, label: string) {
    waitForFilePath(path, exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        try {
            gradientState.nativeGround[label] = { found: wrapNativeGround(exports, label), before: "", count: 0 };
        } catch (err) {
            log("warn", `${label}の地の色を透明にできませんでした`, err);
        }
    });
}

// ---- 写真のとき、グラデーションの地の色で塗った板を透かす ----
// Discord は、グラデーションの端の色（gradient.end など）を、色の名前を通さずに style の地の色として直接塗ることがある
// （入力欄のまわりの帯、DM の「手を振る」の地など。v0.0.44 の実機で、どちらも #271c33 の不透明な板だった）。
// React の要素を作る関数（jsx・createElement）で、地の色がその色そのものの style だけを、ほとんど透明にする。
// 色を比べるだけなので、写真でないときや style のない要素では何もしない。

/** 板に残す濃さ（元の色の濃さに掛ける） */
const PLATE_ALPHA = 0.12;
/** Discord が持っていた（書き換える前の）グラデーションの地の色 */
const originalGrounds = new Set<string>();
let groundCache: { from: unknown; size: number; set: Set<string>; } | undefined;

function noteOriginalGrounds(colors: Record<string, unknown>) {
    for (const key of GROUND_KEYS) {
        const value = colors[key];
        if (typeof value === "string" && /^#[0-9a-f]{6}/i.test(value)) originalGrounds.add(value.slice(0, 7).toLowerCase());
    }
}

/** 透かす地の色（Nexcord が渡した色と、Discord が持っていた色。#rrggbb の小文字） */
function groundSet(): Set<string> | undefined {
    const ours = ourContextColors();
    if (!ours && !originalGrounds.size) return undefined;
    if (groundCache && groundCache.from === ours && groundCache.size === originalGrounds.size) return groundCache.set;
    const set = new Set(originalGrounds);
    for (const key of GROUND_KEYS) {
        const value = ours?.[key];
        if (typeof value === "string" && /^#[0-9a-f]{6}/i.test(value)) set.add(value.slice(0, 7).toLowerCase());
    }
    groundCache = { from: ours, size: originalGrounds.size, set };
    return set;
}

/** style の中の、いちばん後ろ（効くほう）の地の色 */
function lastBackground(style: unknown, depth = 0): unknown {
    if (depth > 4 || style == null || typeof style !== "object") return undefined;
    if (Array.isArray(style)) {
        for (let i = style.length - 1; i >= 0; i--) {
            const found = lastBackground(style[i], depth + 1);
            if (found !== undefined) return found;
        }
        return undefined;
    }
    return "backgroundColor" in style ? (style as Record<string, unknown>).backgroundColor : undefined;
}

/**
 * style の地の色が、グラデーションの地の色そのもの（不透明）なら、ほとんど透明にした style を返す。違えば undefined
 */
export function clearGroundPlate(style: unknown, grounds: ReadonlySet<string>): unknown[] | undefined {
    const bg = lastBackground(style);
    if (typeof bg !== "string") return undefined;
    const v = bg.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}(ff)?$/.test(v)) return undefined;
    const rgb = v.slice(0, 7);
    if (!grounds.has(rgb)) return undefined;
    return [style, { backgroundColor: rgb + Math.round(PLATE_ALPHA * 255).toString(16).padStart(2, "0") }];
}

/** 要素を作る関数を包む（props の場所は propsIndex 番目）。包めたら true */
function patchCreator(holder: Record<string, any>, key: string, propsIndex: number): boolean {
    if (!holder || typeof holder[key] !== "function") return false;
    try {
        instead(holder, key, (args, original) => {
            if (!photoMode) return original(...args);
            const props = args[propsIndex] as Record<string, any> | null | undefined;
            if (!props || typeof props !== "object" || props.style == null) return original(...args);
            const grounds = groundSet();
            const style = grounds && grounds.size ? clearGroundPlate(props.style, grounds) : undefined;
            if (!style) {
                const rail = railTypes.size ? clearRailParent(props) : undefined;
                if (!rail) return original(...args);
                const next = args.slice();
                next[propsIndex] = rail;
                return original(...next);
            }
            gradientState.plates++;
            const next = args.slice();
            next[propsIndex] = { ...props, style };
            return original(...next);
        });
        gradientState.plateHooks.push(key);
        return true;
    } catch {
        return false;
    }
}

let platesWatching = false;
function watchGroundPlates() {
    if (platesWatching) return;
    platesWatching = true;
    waitFor(byProps("jsx", "jsxs"), runtime => {
        if (!isObject(runtime) || isProxyLike(runtime)) return;
        patchCreator(runtime, "jsx", 1);
        patchCreator(runtime, "jsxs", 1);
    });
    waitFor(byProps("createElement", "useState"), React => {
        if (!isObject(React) || isProxyLike(React)) return;
        patchCreator(React, "createElement", 1);
    });
}

/** 一覧のファイルの default を包む。default が包めなければ、名前に Chat を含む部品を包む */
function watchBehindPart(path: string) {
    const short = path.replace(/^modules\//, "").replace(/\.tsx$/, "");
    const file = short.split("/").pop();
    waitForFilePath(path, exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        try {
            const keys = Object.keys(exports);
            let wrapped = keys.includes("default") && behindComponent(exports, "default", `${file}.default`);
            if (!wrapped) {
                for (const key of keys.filter(k => /^[A-Z]/.test(k) && /Chat/.test(k))) {
                    wrapped = behindComponent(exports, key, `${file}.${key}`) || wrapped;
                }
            }
            if (!wrapped) gradientState.behindParts.push(`${short}（形が分からず包めない：${keys.join(",")}）`);
        } catch (err) {
            log("warn", "メッセージの一覧の後ろに写真を置けませんでした", err);
        }
    });
}

// ---- グラデーションを描く土台（LinearGradient）：テーマの色のときだけ写真にする ----

type Rgba = [number, number, number, number];

/** 色を [r, g, b, a] にする（#rgb・#rrggbb・#rrggbbaa・rgb()・rgba()・processColor 後の数 0xAARRGGBB） */
export function readColor(value: unknown): Rgba | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        const n = value >>> 0;
        return [n >> 16 & 255, n >> 8 & 255, n & 255, (n >>> 24) / 255];
    }
    if (typeof value !== "string") return undefined;
    const v = value.trim();
    if (v === "transparent") return [0, 0, 0, 0];
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
    if (short) return [parseInt(short[1] + short[1], 16), parseInt(short[2] + short[2], 16), parseInt(short[3] + short[3], 16), 1];
    const parsed = parseCssColor(v);
    return parsed ? [...parsed.rgb, parsed.alpha] as Rgba : undefined;
}

let themeKeysFor = "";
let themeKeys: Rgba[] = [];

/** いまのテーマのグラデーションの色（Discord に渡した色と、そこから作った見出しなどの色） */
function themeGradientKeys(): Rgba[] {
    const colors = activeColors ?? [];
    const id = colors.join(",") + "/" + activeAngle;
    if (id === themeKeysFor) return themeKeys;
    themeKeysFor = id;
    const all = colors.length >= 2 ? [...colors, ...Object.values(gradientContextColors(colors, activeAngle))] : [...colors];
    themeKeys = all.map(readColor).filter((c): c is Rgba => !!c);
    return themeKeys;
}

/** 土台の色の並びが、テーマのグラデーションの色か（見えている色がみなテーマの色に近い。3 色以上なら 1 色までは違ってよい） */
export function isThemeGradientColors(colors: unknown): boolean {
    if (!Array.isArray(colors) || colors.length < 2) return false;
    const keys = themeGradientKeys();
    if (!keys.length) return false;
    let visible = 0, matched = 0;
    for (const value of colors) {
        const c = readColor(value);
        if (!c) return false;
        if (c[3] < 0.05) continue;
        visible++;
        if (keys.some(k => Math.abs(k[0] - c[0]) + Math.abs(k[1] - c[1]) + Math.abs(k[2] - c[2]) <= 12)) matched++;
    }
    return matched >= 1 && (matched === visible || (visible >= 3 && matched >= visible - 1));
}

/** 黒い影の最初の色に掛ける濃さ */
export const SCRIM_SOFTEN = 0.45;
/**
 * 黒から透明への影（2 色・最初が濃い黒）なら、最初の色を薄くした色の並びを返す。違えば undefined。
 * 写真のとき、左のサーバーの一覧は、Discord が黒 70% の影を重ねていて、写真の上でほとんど黒く見えた（v0.0.51 の実機の色を測った）
 */
export function softenBlackScrim(colors: unknown[]): string[] | undefined {
    if (colors.length !== 2) return undefined;
    const first = readColor(colors[0]);
    const last = readColor(colors[1]);
    if (!first || !last) return undefined;
    if (first[0] > 8 || first[1] > 8 || first[2] > 8 || first[3] < 0.5 || last[3] > 0.05) return undefined;
    return [`rgba(0, 0, 0, ${Math.round(first[3] * SCRIM_SOFTEN * 100) / 100})`, "rgba(0, 0, 0, 0)"];
}

function keptSample(colors: unknown) {
    gradientState.linearKept++;
    if (gradientState.linearKeptSamples.length >= 4 || !Array.isArray(colors)) return;
    const text = colors.slice(0, 4).map(c => typeof c === "number" ? "#" + (c >>> 0).toString(16).padStart(8, "0") : String(c)).join(",");
    if (!gradientState.linearKeptSamples.includes(text)) gradientState.linearKeptSamples.push(text);
}

const patchedLinear = new Set<unknown>();

function patchLinearGradient(holder: Record<string, any>, key: string, where: string) {
    const value = holder[key];
    if (typeof value !== "function" || patchedLinear.has(value) || patchedLinear.size >= 4) return;
    patchedLinear.add(value);
    const proto = value.prototype;
    if (proto && typeof proto.render === "function") {
        // クラスの部品（react-native-linear-gradient）：描くときの this.props を見る（フックはないので、元を呼ばなくてよい）
        const original = proto.render;
        proto.render = function (this: { props?: Record<string, any>; }, ...rest: unknown[]) {
            const p = this?.props;
            if (photoMode && p && Array.isArray(p.colors)) {
                try {
                    if (isThemeGradientColors(p.colors)) {
                        gradientState.linearHits++;
                        return photoStandIn({ style: p.style, children: p.children });
                    }
                    keptSample(p.colors);
                    const softer = softenBlackScrim(p.colors);
                    if (softer) {
                        gradientState.scrimSoftened++;
                        const self = Object.create(this);
                        self.props = { ...p, colors: softer };
                        return original.apply(self, rest);
                    }
                } catch { }
            }
            return original.apply(this, rest);
        };
        gradientState.linearParts.push(`${where}（クラス）`);
        patchedLinear.add(proto.render);
        return;
    }
    instead(holder, key, (args, original) => {
        const p = isObject(args[0]) ? args[0] : undefined;
        let themed = true;
        try { themed = !p || !Array.isArray(p.colors) || isThemeGradientColors(p.colors); } catch { }
        if (photoMode && p && !themed) {
            keptSample(p.colors);
            let softer: string[] | undefined;
            try { softer = softenBlackScrim(p.colors); } catch { }
            if (!softer) return original(...args);
            gradientState.scrimSoftened++;
            return original({ ...p, colors: softer }, ...args.slice(1));
        }
        const out = original(...args);
        if (!photoMode || !p || !Array.isArray(p.colors)) return out;
        try {
            gradientState.linearHits++;
            return photoFromRendered(out, p);
        } catch {
            return out;
        }
    });
    patchedLinear.add(holder[key]);
    gradientState.linearParts.push(where);
}

function isLinearGradientValue(value: unknown): boolean {
    return typeof value === "function" && (nameOf(value) === "LinearGradient" || (value as { displayName?: string; }).displayName === "LinearGradient");
}

/** モジュールの export の中から LinearGradient を探して包む（default と LinearGradient の名前の export だけを見る） */
function checkLinearModule(mod: { publicModule?: { exports?: any; }; filePath?: unknown; id?: unknown; }) {
    const exports = mod.publicModule?.exports;
    if (exports == null || (typeof exports !== "object" && typeof exports !== "function") || isProxyLike(exports)) return;
    const where = typeof mod.filePath === "string" ? mod.filePath.split("/").slice(-2).join("/") : `モジュール ${String(mod.id)}`;
    try {
        if (isLinearGradientValue(exports.default)) patchLinearGradient(exports, "default", `${where}.default`);
        if (isLinearGradientValue(exports.LinearGradient)) patchLinearGradient(exports, "LinearGradient", `${where}.LinearGradient`);
    } catch { }
}

let linearWatch: (() => void) | undefined;
function watchLinearGradients() {
    if (linearWatch) return;
    linearWatch = onModuleInitialized(mod => checkLinearModule(mod as any));
    for (const mod of tracked.values()) {
        if ((mod as any).isInitialized) checkLinearModule(mod as any);
    }
}

// ---- Discord がグラデーションの端の色で塗る帯を、写真のときだけ透明にする ----

/** 色を、同じ書き方のまま透明にする（Discord の色の関数は 16 進しか読めないので、#rrggbb は #rrggbb00 にする） */
export function clearColor(value: unknown): unknown {
    if (typeof value !== "string") return value;
    const v = value.trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v + "00";
    if (/^#[0-9a-f]{8}$/i.test(v)) return v.slice(0, 7) + "00";
    const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*[\d.]+\s*)?\)$/i.exec(v);
    if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, 0)`;
    return value;
}

function clearOverride(value: unknown): unknown {
    if (typeof value === "string") return clearColor(value);
    if (isObject(value) && !Array.isArray(value)) {
        let changed = false;
        const copy: Record<string, unknown> = { ...value };
        for (const [k, v] of Object.entries(value)) {
            if (typeof v !== "string") continue;
            const cleared = clearColor(v);
            if (cleared !== v) { copy[k] = cleared; changed = true; }
        }
        return changed ? copy : value;
    }
    return value;
}

function watchOverrides() {
    waitForFilePath(OVERRIDES_PATH, exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        for (const key of OVERRIDE_HOOKS) {
            if (typeof exports[key] === "function") wrapOverride(exports, key);
        }
    });
}

/** 写真のとき、帯の色を透明にする。包む関数はループの中で作らない（api/patcher.ts を参照） */
function wrapOverride(exports: Record<string, any>, key: string) {
    let samples = 0;
    try {
        after(exports, key, (_args, result) => {
            if (!photoMode) return undefined;
            const cleared = clearOverride(result);
            if (samples < 1) {
                samples++;
                gradientState.overrideSamples.push(`${key}: ${describeDeep(result, 1).slice(0, 60)} → ${describeDeep(cleared, 1).slice(0, 60)}`);
            }
            return cleared === result ? undefined : cleared;
        });
    } catch (err) {
        log("warn", `${key} を包めませんでした`, err);
    }
}

function watchThemedGradientPath(path: string) {
    const short = path.replace(/^modules\//, "").replace(/\.tsx$/, "");
    waitForFilePath(path, exports => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        try {
            let wrapped = false;
            const fillParent = FILL_PARENT.test(path);
            for (const key of Object.keys(exports)) {
                if (key !== "default" && !/ThemedGradient/.test(key)) continue;
                wrapped = standInComponent(exports, key, `${short.split("/").pop()}.${key}`, fillParent) || wrapped;
            }
            if (!wrapped) gradientState.photoParts.push(`${short}（形が分からず包めない：${Object.keys(exports).join(",")}）`);
        } catch (err) {
            log("warn", "グラデーションの部品を写真にできませんでした", err);
        }
    });
}

let photoWatching = false;
function watchThemedGradients() {
    if (photoWatching) return;
    photoWatching = true;
    // ループの中の関数が同じ path を見ないように（Hermes 向けの変換で、ループの変数がまとめられることがある）、関数に分ける
    for (const path of THEMED_GRADIENT_PATHS) watchThemedGradientPath(path);
    for (const path of PHOTO_BACKGROUND_PATHS) watchBackgroundPart(path);
    for (const path of RAIL_PATHS) watchRailPart(path);
    for (const path of PHOTO_BEHIND_PATHS) watchBehindPart(path);
    for (const [path, label] of NATIVE_GROUND_PARTS) watchNativeGround(path, label);
    try { watchGroundPlates(); } catch (err) { log("warn", "地の色の板を透かす仕組みを入れられませんでした", err); }
    try { watchLinearGradients(); } catch (err) { log("warn", "グラデーションの土台を探せませんでした", err); }
    try { watchOverrides(); } catch { }
}
