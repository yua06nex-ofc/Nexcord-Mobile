/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/roleColorEverywhere（Vencord, GPL-3.0-or-later）の、色の計算。
 * iOS のチャットの色は数で渡す。メンションの色は 0xRRGGBB、本文の色（textColor）は 0xAARRGGBB。
 */

/** 「#rrggbb」か「#rgb」を 0xRRGGBB にする。読めなければ null */
export function parseHexColor(value: unknown): number | null {
    if (typeof value !== "string") return null;
    let hex = value.trim().replace(/^#/, "");
    if (/^[\da-f]{3}$/i.test(hex)) hex = hex.split("").map(c => c + c).join("");
    if (!/^[\da-f]{6}$/i.test(hex)) return null;
    return parseInt(hex, 16);
}

export function toHex(rgb: number) {
    return "#" + (rgb & 0xffffff).toString(16).padStart(6, "0");
}

export interface RoleColors {
    colorString?: string | null;
    colorStrings?: { primaryColor?: string | null; secondaryColor?: string | null; tertiaryColor?: string | null; } | null;
}

/** メンションのノードに足す色。ロールの色がなければ null。gradient なら 2 色め・3 色めも付ける */
export function mentionColorPatch(member: RoleColors | null | undefined, gradient: boolean): Record<string, unknown> | null {
    const primary = parseHexColor(member?.colorStrings?.primaryColor ?? member?.colorString);
    if (primary === null) return null;
    const patch: Record<string, unknown> = { roleColor: primary, color: primary, colorString: toHex(primary) };
    const secondary = parseHexColor(member?.colorStrings?.secondaryColor);
    if (gradient && secondary !== null) {
        const tertiary = parseHexColor(member?.colorStrings?.tertiaryColor);
        patch.roleColors = { primaryColor: primary, secondaryColor: secondary, ...(tertiary === null ? {} : { tertiaryColor: tertiary }) };
    }
    return patch;
}

// ---- OKLab（Windows 版の color-mix(in oklab, …) と同じ混ぜ方）

type Lab = [number, number, number];

const toLinear = (c: number) => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const fromLinear = (c: number) => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

function rgbToOklab(rgb: number): Lab {
    const r = toLinear(((rgb >> 16) & 0xff) / 255), g = toLinear(((rgb >> 8) & 0xff) / 255), b = toLinear((rgb & 0xff) / 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    ];
}

function oklabToRgb([L, A, B]: Lab): number {
    const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
    const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
    const s = Math.pow(L - 0.0894841775 * A - 1.2914855480 * B, 3);
    const channel = (v: number) => Math.round(Math.min(1, Math.max(0, fromLinear(v))) * 255);
    const r = channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    const g = channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    const b = channel(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
    return (r << 16) | (g << 8) | b;
}

/** base（0xRRGGBB）に role（0xRRGGBB）を percent（0〜100）だけ混ぜる */
export function mixOklab(base: number, role: number, percent: number): number {
    const p = Math.min(100, Math.max(0, percent)) / 100;
    if (p === 0) return base & 0xffffff;
    if (p === 1) return role & 0xffffff;
    const a = rgbToOklab(base), b = rgbToOklab(role);
    return oklabToRgb([a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p]);
}

/**
 * 本文の色（0xAARRGGBB の数）にロールの色を混ぜる。透明度と、数の符号の付け方（Android 式の負の数か）はそのまま。
 */
export function tintArgb(base: number, role: number, percent: number): number {
    const alpha = (base >>> 24) & 0xff;
    const mixed = mixOklab(base & 0xffffff, role, percent);
    const result = ((alpha << 24) | mixed) >>> 0;
    return base < 0 ? result | 0 : result;
}
