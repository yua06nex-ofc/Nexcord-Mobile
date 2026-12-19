/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord の画面のアイコン。Nexcord-Settings-Kit のタブの絵（24 の升目、線は 1.7、角は丸）と、
// それに合わせて描いたアイコン。Discord に入っている react-native-svg で描く。
// react-native-svg が見つからないとき（Discord がまだ読み込んでいないときもある）は、同じ絵の白い PNG（iconImages.ts）を
// Image の tintColor で色付けして出す。v0.0.34 の実機で、Mirei のバーのアイコンが空白になったため。グラデーションは細い帯で塗る。

import { find, isProxyLike } from "../metro";
import { BOLD_ICONS } from "./iconImageNames";
import { ICON_IMAGES } from "./iconImages";
import { gradientBands } from "./customizeModel";
import { COLORS } from "./panelColors";
import { getReact, getReactNative, h } from "./react";
import { UI_ICONS } from "./uiIcons";

interface SvgParts {
    Svg: unknown; Path: unknown; Defs?: unknown; LinearGradient?: unknown; Stop?: unknown; Rect?: unknown;
}

let svgCache: SvgParts | null | undefined;
/** 見つからなかったときの時刻（Discord のモジュールを全部見るのは重いので、すぐには探し直さない） */
let missedAt = 0;

/** Discord の react-native-svg（Svg・Path・LinearGradient など）。見つからなければ null */
export function svgParts(): SvgParts | null {
    if (svgCache) return svgCache;
    if (missedAt && Date.now() - missedAt < 5000) return null;
    try {
        const mod = find(m => !isProxyLike(m) && m.Path != null && m.Svg != null && m.Defs != null && m.LinearGradient != null);
        if (mod) svgCache = { Svg: mod.Svg, Path: mod.Path, Defs: mod.Defs, LinearGradient: mod.LinearGradient, Stop: mod.Stop, Rect: mod.Rect };
    } catch { }
    if (!svgCache) missedAt = Date.now();
    return svgCache ?? null;
}

/** 試験用：見つけたものを忘れる */
export function resetSvgForTesting() {
    svgCache = undefined;
    missedAt = 0;
}

interface IconDef {
    /** ふだん（線で描く） */
    rest: string;
    /** 選んでいるとき（塗りで描く）。ないときは rest を使う */
    active?: readonly string[];
}

// Nexcord-Settings-Kit/Tab-Icons の絵
const KIT: Record<string, IconDef> = {
    theme: {
        rest: "M4 6.8A1.8 1.8 0 0 1 5.8 5h10.4L20 8.8v8.4a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 17.2z M4.7 10h14 M8.2 13v3 M11.8 13.5h4.5",
        active: ["M5.5 4h10.9L21 8.6v8.9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4Zm-.4 5v1.7h13.8V9ZM7 13v4h1.8v-4Zm4.5.3V15h5v-1.7Z"]
    },
    background: {
        rest: "M3.5 16.5 12 11l8.5 5.5L12 21z M3.5 11.7 12 6.3l8.5 5.4 M3.5 7 12 1.8 20.5 7",
        active: ["m2.5 7 9.5-6 9.5 6-2.1 1.3L12 3.7 4.6 8.3zm0 5 9.5-6 9.5 6-2.1 1.3L12 8.7l-7.4 4.6zm0 5 9.5-6 9.5 6-9.5 6z"]
    },
    type: {
        rest: "M3.2 18.7 9 4.5h1.5l5.8 14.2 M5.9 13.2h7.7 M16.5 10.2h4.1 M18.6 10.5v8.1 M16.5 18.7h4.1",
        active: ["M2 19.8 8.2 3.7h3.2l6.4 16.1h-3l-1.5-4H6.5l-1.5 4ZM7.4 13.2h4.9L9.85 6.6Z", "M16 9.3h5.9v2h-1.8v6.4h1.8v2H18v-8.4h-2z"]
    },
    icon: {
        rest: "M6.5 3.5h9L20.5 8v9.3a3.2 3.2 0 0 1-3.2 3.2H6.7a3.2 3.2 0 0 1-3.2-3.2V6.7a3.2 3.2 0 0 1 3-3.2z M7.4 15.5 9.8 8.6l4.6 6.2 2.2-6.3",
        active: ["M6.7 2.5h9.4l5.4 5.1v9.7a4.2 4.2 0 0 1-4.2 4.2H6.7a4.2 4.2 0 0 1-4.2-4.2V6.7a4.2 4.2 0 0 1 4.2-4.2Zm-.6 14h2.4l1.9-5.4 4.4 5.5h1.3l2.7-8.7h-2.4l-1.6 5.2-4.4-5.5H8.9z"]
    },
    home: {
        rest: "M3.8 10 12 3.6l8.2 6.4v8.4a1.7 1.7 0 0 1-1.7 1.7h-4V14h-5v6.1h-4a1.7 1.7 0 0 1-1.7-1.7z",
        active: ["M2.8 9.3 12 2.2l9.2 7.1v9.1a2.7 2.7 0 0 1-2.7 2.7h-5.2V15h-2.6v6.1H5.5a2.7 2.7 0 0 1-2.7-2.7z"]
    },
    chat: {
        rest: "M4 6.5A2 2 0 0 1 6 4.5h10.3L20 8.2V16a2 2 0 0 1-2 2h-6.2l-5.6 3v-3H6a2 2 0 0 1-2-2z M8 9.5h7.7 M8 13h4.8",
        active: ["M6 3.5h10.8L21 7.7V16a3 3 0 0 1-3 3h-6l-6.8 3.6V19A3 3 0 0 1 3 16V6.5a3 3 0 0 1 3-3Zm1.8 5.3v1.8h8V8.8zm0 3.5v1.8h5v-1.8z"]
    },
    activity: {
        rest: "M4.4 16.7h15.2l-2.1-3.4V9a5.5 5.5 0 0 0-11 0v4.3z M9.5 19.1a2.7 2.7 0 0 0 5 0 M12 2v1.3",
        active: ["M11 1.7h2v1.1a6.6 6.6 0 0 1 5.6 6.5v3.8l2.6 4.4H2.8l2.6-4.4V9.3A6.6 6.6 0 0 1 11 2.8zm-2.4 17h6.8a3.6 3.6 0 0 1-6.8 0z"]
    },
    profile: {
        rest: "M3.7 6.5a2.4 2.4 0 0 1 2.4-2.4h10.4l3.8 3.8v9.6a2.4 2.4 0 0 1-2.4 2.4H6.1a2.4 2.4 0 0 1-2.4-2.4z M14.4 9.9a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 1 1 4.8 0z M7.8 16.7c.4-3.7 8-3.7 8.4 0",
        active: ["M6 3h10.8l4.5 4.5v10.2a3.3 3.3 0 0 1-3.3 3.3H6a3.3 3.3 0 0 1-3.3-3.3V6.3A3.3 3.3 0 0 1 6 3Zm6 4a2.9 2.9 0 1 0 0 5.8A2.9 2.9 0 0 0 12 7Zm-5 10h10c-.6-4.4-9.4-4.4-10 0Z"]
    },
    store: {
        rest: "M5 8h14l1 11.5H4z M8.8 8V6.1a3.2 3.2 0 0 1 6.4 0V8 M8.7 12.5l2.5 2.4 4.2-4.4",
        active: ["M8 7V6a4 4 0 0 1 8 0v1h3.9L21 20.6H3L4.1 7Zm2 0h4V6a2 2 0 0 0-4 0Zm-2.5 5.6 3.8 3.6 5.4-5.6-1.4-1.4-4.1 4.3-2.3-2.3Z"]
    },
    mirei: {
        rest: "M6.4 17.7a4.4 4.4 0 0 1-.9-8.7 5.4 5.4 0 0 1 9.9-2.1 5.6 5.6 0 0 1 1.7 10.8z M9.7 10.7l.3 1.5 M13.4 10.2l.3 1.5",
        active: ["M6 18.7a5.3 5.3 0 0 1-1.2-10.4A6.4 6.4 0 0 1 16 5.9a6.5 6.5 0 0 1 1.1 12.8Zm3.1-8.5.4 2.2 1.6-.3-.4-2.2zm3.8-.6.4 2.2 1.6-.3-.4-2.2z"]
    }
};

// キットの絵に合わせて描いたもの（同じ升目・同じ線）
const MORE: Record<string, IconDef> = {
    search: { rest: "M15.2 15.2 20 20 M10.6 4.6a6 6 0 1 1 0 12 6 6 0 1 1 0-12z" },
    reload: { rest: "M19.4 12.6a7.5 7.5 0 1 1-2.1-6 M19.6 3.9v3.9h-3.9" },
    pulse: { rest: "M3 12.5h3.6l2.3-5.5 3.6 10.5 2.6-6.2 1.3 1.2H21" },
    copy: { rest: "M9 8.7h8.7a1.8 1.8 0 0 1 1.8 1.8v8.7a1.8 1.8 0 0 1-1.8 1.8H9a1.8 1.8 0 0 1-1.8-1.8v-8.7A1.8 1.8 0 0 1 9 8.7z M15.3 6.3V5.3a1.8 1.8 0 0 0-1.8-1.8H5.3a1.8 1.8 0 0 0-1.8 1.8v8.2a1.8 1.8 0 0 0 1.8 1.8h1" },
    lifebuoy: { rest: "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 1 1 0-17z M12 8.6a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 1 1 0-6.8z M6 6l3.6 3.6 M18 6l-3.6 3.6 M6 18l3.6-3.6 M18 18l-3.6-3.6" },
    doc: { rest: "M6.5 3.5h7.3l4.7 4.7v10.3a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z M13.5 3.8v4.7h4.7 M8.3 12.5h7.4 M8.3 16h5" },
    info: { rest: "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 1 1 0-17z M12 11v5.2 M12 7.9v.1" },
    code: { rest: "M8.5 7.5 4 12l4.5 4.5 M15.5 7.5 20 12l-4.5 4.5 M13.4 5.5l-2.8 13" },
    open: { rest: "M13.5 4.5h6v6 M19.2 4.8 11.5 12.5 M17.5 13.5v4.2a1.8 1.8 0 0 1-1.8 1.8H6.3a1.8 1.8 0 0 1-1.8-1.8V8.3a1.8 1.8 0 0 1 1.8-1.8h4.2" },
    photo: { rest: "M5.5 4.5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z M3.8 16.2l4.6-4.4 3.4 3.2 2.6-2.4 5.8 5.2 M15.2 8.4a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 1 1 0-2.6z" },
    check: { rest: "M5 12.5l4.3 4.2L19 7" },
    chevron: { rest: "M9.5 5.5 16 12l-6.5 6.5" },
    back: { rest: "M14.5 5.5 8 12l6.5 6.5" },
    down: { rest: "M5.5 9.5 12 16l6.5-6.5" },
    close: { rest: "M6.5 6.5l11 11 M17.5 6.5l-11 11" },
    plus: { rest: "M12 5v14 M5 12h14" },
    link: { rest: "M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7L11.5 6.8 M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7l1.6-1.6" },
    trash: { rest: "M4.5 7h15 M9.5 7V4.8h5V7 M6.5 7l.9 12.2a1.6 1.6 0 0 0 1.6 1.3h6a1.6 1.6 0 0 0 1.6-1.3L17.5 7 M10.3 11v5.5 M13.7 11v5.5" },
    list: { rest: "M8.5 6h11.5 M8.5 12h11.5 M8.5 18h11.5 M4.4 6h.2 M4.4 12h.2 M4.4 18h.2" },
    share: { rest: "M12 14.5V3.8 M8 7.5l4-3.8 4 3.8 M7 10.5H5.8A1.8 1.8 0 0 0 4 12.3v6.9A1.8 1.8 0 0 0 5.8 21h12.4a1.8 1.8 0 0 0 1.8-1.8v-6.9a1.8 1.8 0 0 0-1.8-1.8H17" },
    paste: { rest: "M9 4.5H6.5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-12a2 2 0 0 0-2-2H15 M9 3.5h6v3H9z M8.5 12h7 M8.5 15.5h4.5" },
    gear: { rest: "M12 9a3 3 0 1 1 0 6 3 3 0 1 1 0-6z M12 2.8v2.4 M12 18.8v2.4 M2.8 12h2.4 M18.8 12h2.4 M5.5 5.5l1.7 1.7 M16.8 16.8l1.7 1.7 M5.5 18.5l1.7-1.7 M16.8 7.2l1.7-1.7" },
    warning: { rest: "M12 3.8 21 19.5H3z M12 10v4.5 M12 17v.1" }
};

// Nexcord-UI-Icons（タブバー・フォルダ・自動のフォルダ）は uiIcons.ts（scripts/icons/importUiIcons.mts で作る）
const ICONS: Record<string, IconDef> = { ...KIT, ...MORE, ...UI_ICONS };

/** アイコンの絵の定義（scripts/icons で PNG の予備を作るときに読む） */
export const ICON_DEFS: Readonly<Record<string, Readonly<IconDef>>> = ICONS;

export type IconName = keyof typeof KIT | keyof typeof MORE | keyof typeof UI_ICONS;

export function hasIcon(name: string): name is IconName {
    return name in ICONS;
}

const imageUris = new Map<string, string>();

/** SVG が使えないときの、アイコンの白い PNG（data: の URI）。なければ undefined */
export function iconImageUri(name: string, options: { active?: boolean; bold?: boolean; } = {}) {
    const key = options.active && ICON_IMAGES[`${name}@active`] ? `${name}@active`
        : options.bold && (BOLD_ICONS as readonly string[]).includes(name) ? `${name}@bold`
        : name;
    const data = ICON_IMAGES[key];
    if (!data) return undefined;
    let uri = imageUris.get(key);
    if (!uri) {
        uri = `data:image/png;base64,${data}`;
        imageUris.set(key, uri);
    }
    return uri;
}

/** 線の絵（active なら塗りの絵があればそれを使う） */
export function Icon(props: { name: IconName; size?: number; color?: string; active?: boolean; strokeWidth?: number; }) {
    const { View } = getReactNative();
    const size = props.size ?? 22;
    const color = props.color ?? COLORS.text;
    const def = ICONS[props.name];
    const svg = svgParts();
    if (!svg || !def) {
        const image = iconImageUri(props.name, { active: !!(props.active && def?.active), bold: (props.strokeWidth ?? 0) >= 2 });
        const { Image } = getReactNative();
        if (image && Image) return h(Image, { source: { uri: image }, style: { width: size, height: size, tintColor: color }, resizeMode: "contain", accessibilityIgnoresInvertColors: true });
        return h(View, { style: { width: size, height: size } });
    }
    const filled = props.active && def.active;
    return h(svg.Svg, { width: size, height: size, viewBox: "0 0 24 24" },
        ...(filled
            ? def.active!.map((d, i) => h(svg.Path, { key: i, d, fill: color, fillRule: "evenodd" }))
            : [h(svg.Path, { key: "r", d: def.rest, stroke: color, strokeWidth: props.strokeWidth ?? 1.7, fill: "none", strokeLinejoin: "round", strokeLinecap: "round" })]));
}

let gradientId = 0;

/** 色を [#rrggbb, 透明度] に分ける（#rgb・#rrggbb・#rrggbbaa・rgb()・rgba()）。読めなければ undefined */
export function splitAlpha(color: string): [string, number] | undefined {
    const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
    const v = color.trim();
    let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
    if (m) return [`#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase(), 1];
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v);
    if (m) return [`#${m[1].toLowerCase()}`, m[2] ? parseInt(m[2], 16) / 255 : 1];
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(v);
    if (m) return [`#${hex2(+m[1])}${hex2(+m[2])}${hex2(+m[3])}`, m[4] == null ? 1 : Math.max(0, Math.min(1, +m[4]))];
    return undefined;
}

/** 透明度のある色の帯（SVG がないとき）。gradientBands と同じ向き・並びで、透明度もなめらかにつなぐ */
export function alphaBands(colors: readonly string[], angle: number, count = 24) {
    const stops = colors.map(splitAlpha).filter((c): c is [string, number] => !!c);
    const list = stops.length >= 2 ? stops : stops.length === 1 ? [stops[0], stops[0]] : [["#000000", 1], ["#000000", 1]] as [string, number][];
    const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const { direction, bands: order } = gradientBands(Array.from({ length: count }, (_, i) => `#${i.toString(16).padStart(2, "0")}0000`), angle, count);
    // gradientBands の並び（逆向きなら逆）を、目印の色から読み取る
    const reversed = order[0] !== "#000000";
    const bands: string[] = [];
    for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : i / (count - 1);
        const pos = t * (list.length - 1);
        const index = Math.min(list.length - 2, Math.floor(pos));
        const f = pos - index;
        const a = rgb(list[index][0]), b = rgb(list[index + 1][0]);
        const c = a.map((x, k) => Math.round(x + (b[k] - x) * f));
        const alpha = Math.round((list[index][1] + (list[index + 1][1] - list[index][1]) * f) * 1000) / 1000;
        bands.push(`rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`);
    }
    if (reversed) bands.reverse();
    return { direction, bands };
}

/**
 * なめらかなグラデーションで、親いっぱいを塗る（向きは CSS と同じ：0 が上へ、90 が右へ）。
 * react-native-svg がなければ、細い帯で塗る
 */
export function GradientFill(props: { colors: readonly string[]; angle: number; radius?: number; }) {
    const { View } = getReactNative();
    // 描き直しても同じ名前を使う（名前が替わると、グラデーションを作り直すので）。フックは分かれ道より前に呼ぶ
    const idRef = getReact().useRef("");
    if (!idRef.current) idRef.current = `nxg${++gradientId}`;
    const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: props.radius, overflow: "hidden" };
    const colors = props.colors.length ? props.colors : ["#000000"];
    const svg = svgParts();
    // 透明度のある色（rgba・#rrggbbaa）を含むか。SVG の stopColor は rgba の透明度を無視するので、stopOpacity に分けて渡す
    const translucent = colors.some(c => (splitAlpha(c)?.[1] ?? 1) < 1 || /^rgba?\(/i.test(c.trim()));
    if (!svg?.LinearGradient || !svg.Defs || !svg.Stop || !svg.Rect) {
        const { direction, bands } = translucent ? alphaBands(colors, props.angle) : gradientBands(colors, props.angle);
        return h(View, { style: { ...fill, flexDirection: direction } }, ...bands.map((color, i) => h(View, { key: i, style: { flex: 1, backgroundColor: color } })));
    }
    const id = idRef.current;
    const rad = props.angle * Math.PI / 180;
    const dx = Math.sin(rad) / 2, dy = Math.cos(rad) / 2;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return h(View, { style: fill, pointerEvents: "none" },
        h(svg.Svg, { width: "100%", height: "100%" },
            h(svg.Defs, null,
                h(svg.LinearGradient, { id, x1: round(0.5 - dx), y1: round(0.5 + dy), x2: round(0.5 + dx), y2: round(0.5 - dy) },
                    ...colors.map((color, i) => gradientStop(svg.Stop, color, i, colors.length)))),
            h(svg.Rect, { x: 0, y: 0, width: "100%", height: "100%", fill: `url(#${id})` })));
}

/** グラデーションの 1 つの色。透明度は stopOpacity に分ける（v0.0.43 の実機で、rgba のつやが真っ白な不透明になった） */
function gradientStop(Stop: unknown, color: string, i: number, count: number) {
    const split = splitAlpha(color);
    const offset = count === 1 ? 0 : Math.round(i / (count - 1) * 1000) / 1000;
    return h(Stop, { key: i, offset, stopColor: split ? split[0] : color, stopOpacity: split ? split[1] : 1 });
}

void h;
