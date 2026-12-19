/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// アイコンの PNG の予備に描くものの一覧（build.mts とテストで使う）。

import { createHash } from "node:crypto";

import { ICON_DEFS } from "../../src/js/ui/icons";
import { BOLD_ICON_WIDTH, BOLD_ICONS, hasIconImage, ICON_IMAGE_SIZE, REST_ICON_WIDTH } from "../../src/js/ui/iconImageNames";

export { ICON_IMAGE_SIZE };

export interface IconImageItem { key: string; mode: "stroke" | "fill"; width: number; paths: string[]; }

const ARG_COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/**
 * SVG のパスを、すべて絶対座標の命令にする。WPF は「Z のあとの相対の m」を SVG と違う点から数えるため
 * （テーマの塗りのアイコンの穴が消えた）。
 */
export function absolutePath(d: string): string {
    const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
    const out: string[] = [];
    let x = 0, y = 0, sx = 0, sy = 0;
    let command = "";
    let i = 0;
    const num = () => Number(tokens[i++]);
    const fmt = (n: number) => String(Math.round(n * 10000) / 10000);
    while (i < tokens.length) {
        if (/^[A-Za-z]$/.test(tokens[i])) command = tokens[i++];
        else if (!command) throw new Error(`パスの書き方が分かりません: ${d}`);
        const upper = command.toUpperCase();
        const relative = command !== upper;
        if (upper === "Z") {
            out.push("Z");
            x = sx; y = sy;
            command = "";
            continue;
        }
        if (i + ARG_COUNTS[upper] > tokens.length) throw new Error(`数が足りません: ${d}`);
        switch (upper) {
            case "M": {
                const nx = num() + (relative ? x : 0), ny = num() + (relative ? y : 0);
                out.push(`M${fmt(nx)} ${fmt(ny)}`);
                x = sx = nx; y = sy = ny;
                // M のあとに続く座標は L として読む
                command = relative ? "l" : "L";
                break;
            }
            case "L": case "T": {
                const nx = num() + (relative ? x : 0), ny = num() + (relative ? y : 0);
                out.push(`${upper}${fmt(nx)} ${fmt(ny)}`);
                x = nx; y = ny;
                break;
            }
            case "H": { x = num() + (relative ? x : 0); out.push(`H${fmt(x)}`); break; }
            case "V": { y = num() + (relative ? y : 0); out.push(`V${fmt(y)}`); break; }
            case "C": case "S": case "Q": {
                const pairs = ARG_COUNTS[upper] / 2;
                const values: number[] = [];
                for (let p = 0; p < pairs; p++) values.push(num() + (relative ? x : 0), num() + (relative ? y : 0));
                out.push(upper + values.map(fmt).join(" "));
                x = values[values.length - 2]; y = values[values.length - 1];
                break;
            }
            case "A": {
                const rx = num(), ry = num(), rotation = num(), large = num(), sweep = num();
                const nx = num() + (relative ? x : 0), ny = num() + (relative ? y : 0);
                out.push(`A${[rx, ry, rotation, large, sweep, nx, ny].map(fmt).join(" ")}`);
                x = nx; y = ny;
                break;
            }
            default:
                throw new Error(`知らない命令です: ${command}`);
        }
    }
    return out.join(" ");
}

export const ICON_IMAGE_ITEMS: IconImageItem[] = Object.entries(ICON_DEFS).filter(([name]) => hasIconImage(name)).flatMap(([name, def]) => {
    const rest = absolutePath(def.rest);
    const items: IconImageItem[] = [{ key: name, mode: "stroke", width: REST_ICON_WIDTH, paths: [rest] }];
    if ((BOLD_ICONS as readonly string[]).includes(name)) items.push({ key: `${name}@bold`, mode: "stroke", width: BOLD_ICON_WIDTH, paths: [rest] });
    if (def.active?.length) items.push({ key: `${name}@active`, mode: "fill", width: 0, paths: def.active.map(absolutePath) });
    return items;
});

/** 描くものの指紋。定義が変わったら PNG を作り直す */
export function iconSourceHash() {
    return createHash("sha256").update(JSON.stringify({ size: ICON_IMAGE_SIZE, items: ICON_IMAGE_ITEMS })).digest("hex").slice(0, 16);
}
