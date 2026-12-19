/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord テーマ（Windows 版の NexcordTheme）の iOS 版。
// iOS の Discord は CSS を使わず、色の名前（BACKGROUND_BASE_LOW など）を resolveSemanticColor で
// 実際の色に直して描いている。その関数を包んで、Nexcord のパレットの色を返す。
// 明るいテーマ（ライト）のときは何もしない（Windows 版も暗いテーマ用の色だけを持つ）。
// Discord が見つからない・形が違うときは何もせず、診断に様子を残す。

import { after, before } from "../api/patcher";
import { getSettings, onSettingsChange } from "../api/settings";
import { describeDeep, describeExports, isObject } from "../lib/describe";
import { log } from "../logger";
import { isProxyLike, onModuleInitialized } from "../metro";
import { tracked } from "../metro/hook";
import { blend, type ChatStyle, isChatStyle, isHexColor, makePalette, type Palette, PRESETS, type PresetName, retintBrand, tintNeutral, toDiscordColor, TOKEN_MAP } from "./colors";
import { EXTRA_DEFAULTS, type ExtraSettings, imageActive, overlayActive, pickExtras, translucent } from "./extras";
import { chatRowsReport, installChatRows } from "./chatRows";
import { glassReport } from "./glassState";
import { installFont, installRotation, themeRuntimeState } from "./runtime";
import { discordGradientSuppressed, GRADIENT_DEFAULTS, gradientActive, type GradientSettings, gradientReport, gradientTokenColor, installGradient, noteGradientContext, patchGradientContext, patchGradientRawColors, photoGroundColor } from "./gradient";

/** グラデーション中は、背景の色を置き換えない（Discord が背景を透かしてグラデーションを見せるため） */
const BACKGROUND_KEYS = new Set<keyof Palette>(["bg0", "bg1", "bg2", "bg3", "bg4", "float", "input", "hover"]);

export interface ThemeSettings extends GradientSettings, ExtraSettings {
    /** プリセット名、custom（自分で選んだ色）、discord（Discord の色のまま） */
    preset: PresetName | "custom" | "discord";
    customBase: string;
    customAccent: string;
    /** チャットの見た目（iOS 版だけ。共有コードには入らない） */
    chatStyle: ChatStyle;
}

export const THEME_DEFAULTS: ThemeSettings = {
    ...GRADIENT_DEFAULTS,
    ...EXTRA_DEFAULTS,
    preset: "nexcord",
    customBase: "#0f1530",
    customAccent: "#6f86ff",
    chatStyle: "glass"
};

/** 診断用 */
export const themeState = {
    names: "未発見",
    resolver: "未発見",
    calls: 0,
    replaced: 0,
    /** 置き換えた色の名前（初めて置き換えたときに記録） */
    hits: new Set<string>(),
    /** 最初の呼び出しの引数の形 */
    sample: "",
    /** 名前の分からなかった呼び出しの数と、その中身 */
    unknown: 0,
    unknownSample: "",
    rawColors: "未発見",
    /** 対応表にない名前を、色の見た目で変えた回数と名前 */
    brandTinted: 0,
    brandNames: new Set<string>(),
    neutralTinted: 0,
    neutralNames: new Set<string>(),
    /** 写真のとき、グラデーションの地の色で塗るところを薄くした回数と名前 */
    groundCleared: 0,
    groundNames: new Set<string>(),
    /** 色・グラデーションまわりのモジュールの中身（グラデーションの準備のため） */
    modules: [] as string[]
};

export function themeSettings(): ThemeSettings {
    const saved = getSettings().theme;
    if (!isObject(saved)) return { ...THEME_DEFAULTS };
    const out = { ...THEME_DEFAULTS, ...saved, ...pickExtras(saved) } as ThemeSettings;
    if (!isChatStyle(out.chatStyle)) out.chatStyle = THEME_DEFAULTS.chatStyle;
    return out;
}

/** いまの設定のパレット。Discord の色のままにするときは null。背景の画像を使うときは、背景の色を透かす */
export function currentPalette(): Palette | null {
    const solid = solidPalette();
    const theme = themeSettings();
    return solid && imageActive(theme) ? translucent(solid, theme.panelOpacity) : solid;
}

/** 透かさないパレット（Nexcord の設定画面の色に使う） */
export function solidPalette(): Palette | null {
    const { preset, customBase, customAccent, chatStyle } = themeSettings();
    if (preset === "discord") return null;
    if (preset === "custom") {
        return makePalette(isHexColor(customBase) ? customBase : PRESETS.nexcord.base, isHexColor(customAccent) ? customAccent : PRESETS.nexcord.accent, chatStyle);
    }
    const p = PRESETS[preset as PresetName] ?? PRESETS.nexcord;
    return makePalette(p.base, p.accent, chatStyle);
}

let palette: Palette | null = null;
/** 色の名前のオブジェクト → 名前 */
const tokenNames = new Map<unknown, string>();

function learnNames(map: Record<string, unknown>) {
    for (const [name, token] of Object.entries(map)) {
        if (token != null && (typeof token === "object" || typeof token === "string" || typeof token === "symbol")) tokenNames.set(token, name);
    }
}

/** 色の名前のオブジェクトの中の、名前を持つ隠れた鍵（Symbol）。最初に見つけたものを使い回す */
let nameSymbol: symbol | undefined;

function hiddenName(token: Record<PropertyKey, any>): string | undefined {
    if (nameSymbol && typeof token[nameSymbol] === "string") return token[nameSymbol];
    for (const sym of Object.getOwnPropertySymbols(token)) {
        if (typeof token[sym] === "string") {
            nameSymbol = sym;
            return token[sym];
        }
    }
    for (const key of Object.getOwnPropertyNames(token)) {
        if (/^(name|key|token)$/.test(key) && typeof token[key] === "string") return token[key];
    }
    return undefined;
}

export function tokenName(token: unknown): string | undefined {
    if (typeof token === "string") return tokenNames.get(token) ?? token;
    const known = tokenNames.get(token);
    if (known) return known;
    if (isObject(token)) return hiddenName(token);
    return undefined;
}

/** 診断用：見分けられなかった色の名前のオブジェクトの中身 */
function describeToken(token: unknown) {
    if (!isObject(token)) return typeof token;
    const own = Object.getOwnPropertyNames(token);
    const syms = Object.getOwnPropertySymbols(token).map(sym => `${String(sym)}=${typeof token[sym as any]}`);
    return `名前 [${own.join(",")}] / Symbol [${syms.join(",")}]`;
}

function isLightTheme(theme: unknown) {
    const name = typeof theme === "string" ? theme : isObject(theme) ? theme.theme ?? theme.name ?? theme.id : undefined;
    return typeof name === "string" && /light/i.test(name);
}

function patchResolver(holder: Record<string, any>, where: string) {
    // 色を決める前に、テーマ情報の中のグラデーションの色を Nexcord のものにする（書き換える前の形は診断に残す）
    before(holder, "resolveSemanticColor", args => {
        if (gradientActive() && isObject(args[2])) {
            noteGradientContext(args[2]);
            patchGradientContext(args[2]);
        }
        return undefined;
    });
    // 返す色は 16 進にそろえる（Discord の hexWithOpacity は rgba(…) を読めずに落ちる。toDiscordColor を見る）
    after(holder, "resolveSemanticColor", (args, result) => {
        const color = replaceSemanticColor(args, result);
        return typeof color === "string" ? toDiscordColor(color) : color;
    });
    themeState.resolver = `差し替え済み（${where}）`;
    log("info", "Discord の色を Nexcord テーマに差し替えました");
}

/** resolveSemanticColor の結果を Nexcord の色にする。変えないときは undefined */
function replaceSemanticColor(args: unknown[], result: unknown): string | undefined {
    themeState.calls++;
    if (!themeState.sample) themeState.sample = describeDeep(args, 2).slice(0, 300) + " → " + describeDeep(result, 1);
    const name = tokenName(args[1]);
    if (name && gradientActive()) {
        const color = gradientTokenColor(name);
        if (color) {
            themeState.replaced++;
            themeState.hits.add(name);
            return color;
        }
    }
    if (!palette || isLightTheme(args[0])) return undefined;
    // 写真のとき：Discord がグラデーションの地の色で塗る色は、ほとんど透明にして写真を見せる（theme/gradient.ts の photoGroundColor）。
    // 文字・アイコンの色は、たまたま同じ色でも消さない
    const ground = name && /TEXT|ICON/.test(name) ? undefined : photoGroundColor(result);
    if (ground) {
        themeState.groundCleared++;
        if (name && themeState.groundNames.size < 30) themeState.groundNames.add(name);
        return ground;
    }
    if (!name) {
        themeState.unknown++;
        if (!themeState.unknownSample) themeState.unknownSample = describeToken(args[1]);
    }
    const key = name ? TOKEN_MAP[name] : undefined;
    if (!key) return byLook(name, result);
    // Discord のグラデーション中は背景を透かす（写真のときも、Discord にはグラデーションと見せて透かす）。ただし Nexcord の単色のときは Discord のグラデーションを止めているので、Nexcord の色で塗る
    if (BACKGROUND_KEYS.has(key) && isObject(args[2]) && args[2].gradient && !discordGradientSuppressed()) return undefined;
    // チャットの見た目が「Discord のまま」のときは、チャットの色は空（Discord の色を使う）
    const color = palette[key];
    if (!color) return undefined;
    themeState.replaced++;
    if (!themeState.hits.has(name!)) themeState.hits.add(name!);
    return color;
}

/** 対応表にない名前は、色の見た目で変える。灰色に色味を付けない名前 */
const KEEP_NEUTRAL = /TEXT|ICON|SCRIM|SHADOW|BORDER|SPOILER|SKELETON/;
const lookCache = new Map<string, string | null>();

function byLook(name: string | undefined, result: unknown): string | undefined {
    if (!palette || typeof result !== "string") return undefined;
    const cacheKey = (name && KEEP_NEUTRAL.test(name) ? "k" : "n") + result;
    let out = lookCache.get(cacheKey);
    if (out === undefined) {
        const brand = retintBrand(result, palette.accent);
        const neutral = brand ? undefined : cacheKey[0] === "n" ? tintNeutral(result, palette.bg2) : undefined;
        out = brand ?? neutral ?? null;
        if (lookCache.size < 2000) lookCache.set(cacheKey, out);
    }
    if (!out) return undefined;
    if (retintBrand(result, palette.accent)) {
        themeState.brandTinted++;
        if (name && themeState.brandNames.size < 40) themeState.brandNames.add(name);
    } else {
        themeState.neutralTinted++;
        if (name && themeState.neutralNames.size < 60) themeState.neutralNames.add(name);
    }
    return out;
}

/**
 * Nexcord の設定画面の色。地は灰色（ほんの少しだけテーマの色を混ぜる）、選んでいるものはアクセントを淡くした色。
 * Discord の色のままのときは Discord の青紫を使う
 */
export function panelColors() {
    const p = solidPalette();
    const accent = p ? p.accent : "#5865f2";
    const tint = p ? p.bg1 : "#1e1f22";
    const sel = blend(accent, "#f5f3ef", 0.52);
    return {
        base: blend("#121315", tint, 0.1),
        card: blend("#1b1c1f", tint, 0.1),
        tile: blend("#232427", tint, 0.08),
        border: blend("#36373b", tint, 0.06),
        accent,
        sel,
        onSel: blend("#17141a", accent, 0.1),
        text: "#f5f3ef",
        muted: "#a6a7ae",
        danger: "#f0475a"
    };
}

/** resolveSemanticColor を持つオブジェクトを、export の中から探す */
function findResolverHolder(exports: any): [Record<string, any>, string] | undefined {
    const candidates: [unknown, string][] = [
        [exports, "exports"],
        [exports?.default, "default"],
        [exports?.default?.meta, "default.meta"],
        [exports?.default?.internal, "default.internal"],
        [exports?.meta, "meta"],
        [exports?.internal, "internal"]
    ];
    for (const [value, where] of candidates) {
        if (isObject(value) && !isProxyLike(value) && typeof value.resolveSemanticColor === "function") return [value, where];
    }
    return undefined;
}

/** 見つけた生の色の表（あとで設定が変わったときにも使う） */
const rawMaps: Record<string, any>[] = [];
/** 起動したときに読んだテーマ（診断用） */
let bootPreset = "";

/** ブランドの生の色（RawColor の BRAND_*）もアクセント色にそろえる */
function patchRawColors(map: Record<string, any>) {
    if (!palette) {
        themeState.rawColors = "テーマが Discord の色のままなので触らない";
        return;
    }
    let changed = 0;
    for (const name of Object.keys(map)) {
        if (!/^BRAND_\d+$/.test(name) || typeof map[name] !== "string") continue;
        const step = Number(name.slice(6));
        const color = step <= 500 ? palette.accent : step <= 560 ? palette.accentHover : palette.accentActive;
        try {
            map[name] = color;
            if (map[name] === color) changed++;
        } catch { }
    }
    themeState.rawColors = changed ? `BRAND を ${changed} 色差し替え` : "差し替えできず";
}

const PROBE = /client_themes\/|ThemeContextProvider|getGradientTheme|tokens\/native|useToken|SemanticColorContext|ThemedGradient|ExpressiveGradient/;

function recordModule(path: string, exports: unknown) {
    if (themeState.modules.length >= 40) return;
    let line = `${path.replace(/^(\.\.\/discord_common\/js\/packages\/|modules\/)/, "")} → ${describeExports(exports)}`;
    // グラデーションのプリセットらしいものは中身の形も残す
    if (isObject(exports)) {
        for (const key of Object.keys(exports)) {
            if (/GRADIENT|Gradient.*Preset|PRESET/.test(key) && isObject(exports[key])) {
                line += `\n      ${key}=${describeDeep(exports[key], 3).slice(0, 400)}`;
            }
        }
    }
    themeState.modules.push(line);
}

/** テーマを組み込む。Discord の JS より先（Metro の横取りの直後）に呼ぶ */
export function installTheme() {
    palette = currentPalette();
    bootPreset = themeSettings().preset;
    // 設定が変わったら色の組を作り直す（起動し直さなくても、これから決まる色には効く）
    onSettingsChange(() => {
        const next = currentPalette();
        const wasNull = !palette;
        palette = next;
        lookCache.clear();
        if (next && (wasNull || themeState.rawColors.startsWith("テーマが"))) for (const map of rawMaps) patchRawColors(map);
    });
    try {
        installGradient();
    } catch (err) {
        log("error", "グラデーションを組み込めませんでした", err);
    }
    try {
        installFont();
        installRotation();
    } catch (err) {
        log("error", "フォントか背景の画像を組み込めませんでした", err);
    }
    // チャットの見た目（メンションの行の左の線）。テーマが Discord 標準か、チャットが「Discord のまま」なら何もしない
    try {
        if (palette?.mention) installChatRows(() => palette);
    } catch (err) {
        log("error", "チャットの見た目を組み込めませんでした", err);
    }
    let namesDone = false;
    let resolverDone = false;
    let rawDone = false;

    const inspect = (exports: any) => {
        if (!isObject(exports) || isProxyLike(exports)) return;
        if (!namesDone && isObject(exports.SemanticColor) && !isProxyLike(exports.SemanticColor)) {
            learnNames(exports.SemanticColor);
            if (isObject(exports.default?.colors) && !isProxyLike(exports.default.colors)) learnNames(exports.default.colors);
            namesDone = true;
            themeState.names = `${tokenNames.size} 個`;
        }
        if (!rawDone) {
            const maps = [exports.RawColor, exports.unsafe_rawColors, exports.default?.unsafe_rawColors]
                .filter((m, i, all) => isObject(m) && !isProxyLike(m) && all.indexOf(m) === i) as Record<string, any>[];
            if (maps.length) {
                rawDone = true;
                for (const map of maps) {
                    rawMaps.push(map);
                    patchRawColors(map);
                    patchGradientRawColors(map);
                }
            }
        }
        if (!resolverDone) {
            const found = findResolverHolder(exports);
            if (found) {
                resolverDone = true;
                try {
                    patchResolver(found[0], found[1]);
                } catch (err) {
                    themeState.resolver = "差し替えできず";
                    log("error", "Discord の色を差し替えられませんでした", err);
                }
            }
        }
    };

    // すでに初期化されたもの（ふつうはない）と、これから初期化されるもの
    for (const mod of tracked.values()) if (mod.isInitialized) inspect(mod.publicModule?.exports);
    const off = onModuleInitialized(mod => {
        const exports = mod.publicModule?.exports;
        try { inspect(exports); } catch { }
        if (mod.filePath && PROBE.test(mod.filePath)) {
            try { recordModule(mod.filePath, exports); } catch { }
        }
        if (namesDone && resolverDone && rawDone && themeState.modules.length >= 40) off();
    });
}

/** 診断用の行 */
export function themeReport() {
    const lines = [
        `テーマ: ${themeSettings().preset}（起動したとき ${bootPreset || "未読み込み"}） / 色の名前 ${themeState.names} / 変換 ${themeState.resolver} / 呼ばれた ${themeState.calls} 回、置き換え ${themeState.replaced} 回 / 生の色 ${themeState.rawColors}`
    ];
    lines.push(gradientReport());
    const t = themeSettings();
    lines.push(`  チャットの見た目: ${t.chatStyle}`);
    lines.push(chatRowsReport());
    lines.push(glassReport());
    lines.push(`  背景の画像: ${imageActive(t) ? `使っている（${t.images.length} 枚、暗さ ${t.dim}%、ぼかし ${t.blur}px、パネル ${t.panelOpacity}%${overlayActive(t) ? `、グラデーションを ${t.gradientOverlay}% 重ねる` : ""}）` : t.images.length ? `${t.images.length} 枚あるが使っていない` : "なし"} / 切り替え ${themeRuntimeState.rotation} / フォント ${themeRuntimeState.font}`);
    if (themeState.hits.size) lines.push(`  置き換えた色: ${[...themeState.hits].join(",")}`);
    lines.push(`  見た目で変えた色: 青紫→アクセント ${themeState.brandTinted} 回、灰色→色付け ${themeState.neutralTinted} 回`);
    if (themeState.brandNames.size) lines.push(`    青紫だった名前: ${[...themeState.brandNames].join(",")}`);
    if (themeState.neutralNames.size) lines.push(`    灰色だった名前: ${[...themeState.neutralNames].join(",")}`);
    if (themeState.groundCleared) lines.push(`  写真で薄くした地の色: ${themeState.groundCleared} 回（${[...themeState.groundNames].join(",") || "名前なし"}）`);
    if (themeState.sample) lines.push(`  呼び出しの形: ${themeState.sample}`);
    if (themeState.unknown) lines.push(`  名前の分からなかった呼び出し: ${themeState.unknown} 回（${themeState.unknownSample}）`);
    const names = [...tokenNames.values()];
    if (names.length) {
        const bg = names.filter(n => /BACKGROUND|^BG_|CHAT|CARD|INPUT|MODAL|BRAND|NAV|HOME|SURFACE/.test(n));
        lines.push(`  背景などの色の名前（${bg.length}）: ${bg.join(",")}`);
    }
    if (themeState.modules.length) lines.push("  色まわりの部品:\n" + themeState.modules.map(l => "    " + l).join("\n"));
    return lines.join("\n");
}
