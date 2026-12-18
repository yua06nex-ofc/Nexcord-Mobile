/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordTheme の、背景の画像・フォント・共有コードの部分の移植。
 */

// テーマの追加の設定（背景の画像・フォント）と、Windows 版と同じ形の共有コード（NX1.）。
// 共有コードは Windows 版の SHARE_KEYS と同じ 19 個のキーを、同じ JSON・同じ base64 で書くので、
// Windows 版で作ったコードを iPhone で、iPhone で作ったコードを Windows 版で読める。

import { GRADIENT_PRESETS, isHexColor, makePalette, type Palette, PRESETS, rgba } from "./colors";
import { isLocalImage } from "../native/media";

export type ImageFit = "cover" | "contain" | "tile" | "center";
export type Rotation = "off" | "start" | "15" | "60" | "180";

export interface ExtraSettings {
    /** 背景の画像の URL（https）。最大 24 枚 */
    images: string[];
    /** いま使っている画像（images のどれか。空なら画像なし） */
    activeImage: string;
    imageFit: ImageFit;
    /** 画像を暗くする（%） */
    dim: number;
    /** 画像をぼかす（px） */
    blur: number;
    /** 画像の上のパネルの濃さ（%） */
    panelOpacity: number;
    rotation: Rotation;
    /** iPhone に入っているフォントの名前（空なら Discord のまま） */
    font: string;
    /** 字の間（文字の 100 分の 1） */
    fontSpacing: number;
    // ここから下は Windows 版との共有コードで行き来させるために持つだけ（iOS 版では描けない）
    radius: string;
    gradientStyle: string;
    gradientAnimate: boolean;
    gradientOverlay: number;
    fontPreset: string;
}

export const EXTRA_DEFAULTS: ExtraSettings = {
    images: [],
    activeImage: "",
    imageFit: "cover",
    dim: 30,
    blur: 0,
    panelOpacity: 70,
    rotation: "off",
    font: "",
    fontSpacing: 0,
    radius: "default",
    gradientStyle: "linear",
    gradientAnimate: false,
    gradientOverlay: 0,
    fontPreset: ""
};

export const MAX_IMAGES = 24;
export const IMAGE_FITS: { label: string; value: ImageFit; }[] = [
    { label: "画面いっぱい", value: "cover" },
    { label: "全体を入れる", value: "contain" },
    { label: "並べる", value: "tile" },
    { label: "まんなかに原寸", value: "center" }
];
export const ROTATIONS: { label: string; value: Rotation; }[] = [
    { label: "しない", value: "off" },
    { label: "起動のたびに", value: "start" },
    { label: "15 分ごと", value: "15" },
    { label: "1 時間ごと", value: "60" },
    { label: "3 時間ごと", value: "180" }
];
export const SLIDERS = {
    dim: { markers: [0, 15, 30, 45, 60, 75, 90], unit: "%" },
    blur: { markers: [0, 5, 10, 15, 20, 30], unit: "px" },
    panelOpacity: { markers: [0, 20, 40, 60, 80, 100], unit: "%" },
    fontSpacing: { markers: [0, 2, 4, 6, 8, 10, 15, 20], unit: "" }
} as const;

/** iPhone にもともと入っているフォント（Windows 版の Google フォントは、iOS では読み込めないため） */
export const IOS_FONTS: { family: string; ja: string; group: string; }[] = [
    { family: "Hiragino Maru Gothic ProN", ja: "ヒラギノ丸ゴ", group: "かわいい" },
    { family: "Arial Rounded MT Bold", ja: "Arial Rounded", group: "かわいい" },
    { family: "Chalkboard SE", ja: "チョークボード", group: "かわいい" },
    { family: "Noteworthy", ja: "ノートワーシー（手書き）", group: "手書き" },
    { family: "Marker Felt", ja: "マーカー", group: "手書き" },
    { family: "Hiragino Sans", ja: "ヒラギノ角ゴ", group: "すっきり" },
    { family: "Avenir Next", ja: "Avenir Next", group: "すっきり" },
    { family: "Helvetica Neue", ja: "Helvetica Neue", group: "すっきり" },
    { family: "Futura", ja: "Futura", group: "すっきり" },
    { family: "Gill Sans", ja: "Gill Sans", group: "すっきり" },
    { family: "Hiragino Mincho ProN", ja: "ヒラギノ明朝", group: "きちんと" },
    { family: "Georgia", ja: "Georgia", group: "きちんと" },
    { family: "Optima", ja: "Optima", group: "きちんと" },
    { family: "American Typewriter", ja: "タイプライター", group: "個性的" },
    { family: "Menlo", ja: "Menlo（等幅）", group: "個性的" }
];

export function isImageUrl(value: unknown): value is string {
    return typeof value === "string" && /^https:\/\/[^\s"'<>]{4,2000}$/.test(value);
}

/** 背景に使える画像：https の URL か、端末に保存した写真（nexcord-local:…） */
export function isThemeImage(value: unknown): value is string {
    return isImageUrl(value) || (typeof value === "string" && isLocalImage(value));
}

export function pickExtras(theme: Record<string, unknown>): Partial<ExtraSettings> {
    const out: Partial<ExtraSettings> = {};
    if (Array.isArray(theme.images)) out.images = theme.images.filter(isThemeImage).slice(0, MAX_IMAGES);
    if (typeof theme.activeImage === "string") out.activeImage = theme.activeImage;
    if (IMAGE_FITS.some(f => f.value === theme.imageFit)) out.imageFit = theme.imageFit as ImageFit;
    if (ROTATIONS.some(r => r.value === theme.rotation)) out.rotation = theme.rotation as Rotation;
    for (const key of ["dim", "blur", "panelOpacity", "fontSpacing", "gradientOverlay"] as const) {
        if (typeof theme[key] === "number" && Number.isFinite(theme[key])) out[key] = theme[key] as number;
    }
    for (const key of ["font", "radius", "gradientStyle", "fontPreset"] as const) {
        if (typeof theme[key] === "string") out[key] = theme[key] as string;
    }
    if (typeof theme.gradientAnimate === "boolean") out.gradientAnimate = theme.gradientAnimate;
    return out;
}

/** 背景の画像を使っているか（テーマが Discord の色のままのときは使わない。Windows 版は使えるが、iOS 版は背景の色を透かす元がないため） */
export function imageActive(theme: { preset: string; images: string[]; activeImage: string; }) {
    return theme.preset !== "discord" && !!theme.activeImage && theme.images.includes(theme.activeImage);
}

/** 写真の上にグラデーションを重ねる濃さの範囲（Windows 版と同じ 0〜80%）と、重ね始めたときの濃さ */
export const OVERLAY_RANGE = { min: 5, max: 80, initial: 45 };

/** 写真の上にグラデーションを重ねているか（Windows 版と同じく、写真・グラデーション・重ねる濃さがそろったとき） */
export function overlayActive(theme: { preset: string; images: string[]; activeImage: string; gradient: boolean; gradientOverlay: number; }) {
    return imageActive(theme) && theme.gradient && theme.gradientOverlay > 0;
}

/** 画像の上では、背景の色を透かす（Windows 版の image.css と同じ濃さ） */
export function translucent(p: Palette, panelOpacity: number): Palette {
    const layer = Math.min(1, Math.max(0, panelOpacity / 100));
    const alpha = (factor: number, floor = 0) => Math.max(layer, floor) * factor;
    return {
        ...p,
        bg0: rgba(p.bg0, alpha(0.6)),
        bg1: rgba(p.bg1, alpha(0.55)),
        bg2: rgba(p.bg2, alpha(0.5)),
        bg3: rgba(p.bg3, alpha(0.75, 0.2)),
        bg4: rgba(p.bg4, alpha(0.85, 0.2)),
        float: rgba(p.float, alpha(1, 0.92)),
        input: rgba(p.input, alpha(1, 0.35))
    };
}

/** 次に出す画像。random なら今のもの以外から選ぶ */
export function nextImage(images: string[], current: string, random: boolean, roll = Math.random()) {
    if (images.length < 2) return images[0] ?? "";
    if (random) {
        const others = images.filter(url => url !== current);
        return others[Math.floor(roll * others.length) % others.length];
    }
    const index = images.indexOf(current);
    return images[(index + 1) % images.length];
}

/** フォントの名前から、太さを読む（Discord の ggsans-Semibold など） */
export function weightOf(family: string | undefined): string {
    if (!family) return "400";
    if (/ExtraBold|Heavy|Black/i.test(family)) return "800";
    if (/Semi|Demi/i.test(family)) return "600";
    if (/Bold/i.test(family)) return "700";
    if (/Medium/i.test(family)) return "500";
    return "400";
}

/** 置き換えてよい Discord の文字のフォント（等幅やアイコンのフォントは置き換えない） */
export function replaceableFont(family: string | undefined) {
    return !family || /gg ?sans|ginto|whitney|noto ?sans|^system$|-apple-system/i.test(family);
}

// ---- 共有コード（Windows 版と同じ形） ----

const SHARE_PREFIX = "NX1.";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function utf8Bytes(text: string) {
    const bytes: number[] = [];
    for (const char of text) {
        let cp = char.codePointAt(0)!;
        if (cp < 0x80) bytes.push(cp);
        else if (cp < 0x800) bytes.push(0xc0 | cp >> 6, 0x80 | cp & 63);
        else if (cp < 0x10000) bytes.push(0xe0 | cp >> 12, 0x80 | cp >> 6 & 63, 0x80 | cp & 63);
        else { bytes.push(0xf0 | cp >> 18, 0x80 | cp >> 12 & 63, 0x80 | cp >> 6 & 63, 0x80 | cp & 63); }
    }
    return bytes;
}

function utf8Text(bytes: number[]) {
    let out = "";
    for (let i = 0; i < bytes.length;) {
        const b = bytes[i++];
        let cp = b;
        if (b >= 0xf0) cp = (b & 7) << 18 | (bytes[i++] & 63) << 12 | (bytes[i++] & 63) << 6 | bytes[i++] & 63;
        else if (b >= 0xe0) cp = (b & 15) << 12 | (bytes[i++] & 63) << 6 | bytes[i++] & 63;
        else if (b >= 0xc0) cp = (b & 31) << 6 | bytes[i++] & 63;
        out += String.fromCodePoint(cp);
    }
    return out;
}

export function toBase64(bytes: number[]) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const n = bytes[i] << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0);
        out += B64[n >> 18 & 63] + B64[n >> 12 & 63] + (i + 1 < bytes.length ? B64[n >> 6 & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
    }
    return out;
}

export function fromBase64(text: string): number[] | null {
    const clean = text.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4) return null;
    const bytes: number[] = [];
    for (let i = 0; i < clean.length; i += 4) {
        const n = [0, 1, 2, 3].map(j => clean[i + j] === "=" ? 0 : B64.indexOf(clean[i + j]));
        const v = n[0] << 18 | n[1] << 12 | n[2] << 6 | n[3];
        bytes.push(v >> 16 & 255);
        if (clean[i + 2] !== "=") bytes.push(v >> 8 & 255);
        if (clean[i + 3] !== "=") bytes.push(v & 255);
    }
    return bytes;
}

export function encodeShareCode(data: Record<string, unknown>) {
    return SHARE_PREFIX + toBase64(utf8Bytes(JSON.stringify(data)));
}

export function decodeShareCode(code: string): Record<string, unknown> | null {
    const body = code.trim();
    if (!body.startsWith(SHARE_PREFIX) || body.length > 4096) return null;
    const bytes = fromBase64(body.slice(SHARE_PREFIX.length));
    if (!bytes) return null;
    try {
        const data: unknown = JSON.parse(utf8Text(bytes));
        return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
    } catch {
        return null;
    }
}

/** 共有コードに書く値（Windows 版の SHARE_KEYS と同じ並び） */
export function themeShareData(theme: Record<string, any>, gradientColors: string[]) {
    const [from, ...rest] = gradientColors;
    const to = rest.length ? rest[rest.length - 1] : from;
    return {
        preset: theme.preset,
        customBase: theme.customBase,
        customAccent: theme.customAccent,
        gradient: !!theme.gradient,
        gradientFrom: from,
        gradientTo: to,
        gradientMid: gradientColors.length >= 3 ? gradientColors[1] : "",
        gradientAngle: theme.gradientAngle,
        gradientStyle: theme.gradientStyle,
        gradientAnimate: !!theme.gradientAnimate,
        gradientOverlay: theme.gradientOverlay,
        imageFit: theme.imageFit,
        dim: theme.dim,
        blur: theme.blur,
        panelOpacity: theme.panelOpacity,
        radius: theme.radius,
        fontPreset: theme.fontPreset,
        fontSpacing: theme.fontSpacing,
        font: theme.font
    };
}

const inRange = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/**
 * 共有コードを読んで、テーマの設定に入れる値にする（Windows 版の isShareValue と同じ確かめ方）。
 * 読めなければ null。iPhone にないフォントは入れない。
 */
export function readShareCode(code: string): { patch: Record<string, unknown>; count: number; } | null {
    const data = decodeShareCode(code);
    if (!data) return null;
    const patch: Record<string, unknown> = {};
    const presets = [...Object.keys(PRESETS), "custom", "discord"];
    if (presets.includes(data.preset as string)) patch.preset = data.preset;
    for (const key of ["customBase", "customAccent"]) if (typeof data[key] === "string" && isHexColor(data[key] as string)) patch[key] = data[key];
    if (typeof data.gradient === "boolean") patch.gradient = data.gradient;
    if (inRange(data.gradientAngle, 0, 360)) patch.gradientAngle = Math.round(data.gradientAngle as number);
    if (["linear", "radial", "conic", "mesh"].includes(data.gradientStyle as string)) patch.gradientStyle = data.gradientStyle;
    if (typeof data.gradientAnimate === "boolean") patch.gradientAnimate = data.gradientAnimate;
    if (inRange(data.gradientOverlay, 0, 80)) patch.gradientOverlay = data.gradientOverlay;
    if (IMAGE_FITS.some(f => f.value === data.imageFit)) patch.imageFit = data.imageFit;
    if (inRange(data.dim, 0, 90)) patch.dim = data.dim;
    if (inRange(data.blur, 0, 30)) patch.blur = data.blur;
    if (inRange(data.panelOpacity, 0, 100)) patch.panelOpacity = data.panelOpacity;
    if (["default", "sharp", "soft", "round"].includes(data.radius as string)) patch.radius = data.radius;
    if (inRange(data.fontSpacing, 0, 20)) patch.fontSpacing = data.fontSpacing;
    if (typeof data.fontPreset === "string" && data.fontPreset.length <= 60) patch.fontPreset = data.fontPreset;
    if (data.font === "" || IOS_FONTS.some(f => f.family === data.font)) patch.font = data.font;

    // グラデーションの色：プリセットと同じならその名前に、違えば自分で選んだ色にする
    const from = data.gradientFrom, to = data.gradientTo, mid = data.gradientMid;
    if (typeof from === "string" && typeof to === "string" && isHexColor(from) && isHexColor(to)) {
        const colors = typeof mid === "string" && isHexColor(mid) ? [from, mid, to] : [from, to];
        const same = Object.entries(GRADIENT_PRESETS).find(([, list]) => list.length === colors.length && list.every((c, i) => c.toLowerCase() === colors[i].toLowerCase()));
        if (same) patch.gradientPreset = same[0];
        else {
            patch.gradientPreset = "custom";
            patch.gradientCustom = colors.length === 3 ? colors : [from, "", to];
        }
    }
    const count = Object.keys(patch).length;
    return count ? { patch, count } : null;
}

/** 画像を使うときの、背景の色を透かしたパレット */
export function imagePalette(base: string, accent: string, panelOpacity: number) {
    return translucent(makePalette(base, accent), panelOpacity);
}
