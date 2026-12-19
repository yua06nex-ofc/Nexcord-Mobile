/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Nexcord-UI-Icons（タブバー・フォルダ・自動フォルダのアイコン）を、src/js/ui/uiIcons.ts に取り込む。
//   npx tsx scripts/icons/importUiIcons.mts <Nexcord-UI-Icons を展開したフォルダ>
// そのあと npx tsx scripts/icons/build.mts で PNG の予備を作り直す。
//
// ふだんの絵（線）は、path・circle・ellipse・rect と rotate(...) だけの SVG を、線 1 本の path にまとめる
// （react-native-svg と、PNG の予備を描く WPF の両方で同じに見えるよう、回転は座標に焼き込み、H・V は L にする）。
// 選んでいるときの絵（塗り）は、穴あき（evenodd）の path をそのまま使う。

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

interface Entry { name: string; jp: string; id: string; normal: { svg: string; }; selected: { svg: string; }; }

/** 取り込むときの名前（icons.tsx の名前）。グループの頭を付けて、いまのアイコンと重ならないようにする */
const GROUP_PREFIX: Record<string, string> = { "tab-bar": "tab", "folders": "folder", "auto-folders": "auto" };

const ARG_COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

type Point = [number, number];
type Command = { op: string; args: number[]; };

const fmt = (n: number) => {
    // 24 の升目なら 0.01 で十分（72 px の PNG でも 0.03 px）
    const v = Math.round(n * 100) / 100;
    return String(Object.is(v, -0) ? 0 : v);
};

function camel(group: string, name: string) {
    const prefix = GROUP_PREFIX[group];
    if (!prefix) throw new Error(`知らないグループ: ${group}`);
    return prefix + name.split("-").map(s => s[0].toUpperCase() + s.slice(1)).join("");
}

function attrs(text: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const m of text.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) out[m[1]] = m[2];
    return out;
}

/** path の d を、すべて絶対座標の命令にする（H・V は L に） */
function parsePath(d: string): Command[] {
    const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
    const out: Command[] = [];
    let x = 0, y = 0, sx = 0, sy = 0, i = 0, command = "";
    const num = () => Number(tokens[i++]);
    while (i < tokens.length) {
        if (/^[A-Za-z]$/.test(tokens[i])) command = tokens[i++];
        else if (!command) throw new Error(`パスの書き方が分かりません: ${d}`);
        const upper = command.toUpperCase();
        const rel = command !== upper;
        if (upper === "Z") { out.push({ op: "Z", args: [] }); x = sx; y = sy; command = ""; continue; }
        if (i + ARG_COUNTS[upper] > tokens.length) throw new Error(`数が足りません: ${d}`);
        const px = (v: number) => v + (rel ? x : 0), py = (v: number) => v + (rel ? y : 0);
        switch (upper) {
            case "M": { x = sx = px(num()); y = sy = py(num()); out.push({ op: "M", args: [x, y] }); command = rel ? "l" : "L"; break; }
            case "L": case "T": { x = px(num()); y = py(num()); out.push({ op: upper, args: [x, y] }); break; }
            case "H": { x = px(num()); out.push({ op: "L", args: [x, y] }); break; }
            case "V": { y = py(num()); out.push({ op: "L", args: [x, y] }); break; }
            case "C": { const a = [px(num()), py(num()), px(num()), py(num()), px(num()), py(num())]; out.push({ op: "C", args: a }); x = a[4]; y = a[5]; break; }
            case "S": case "Q": { const a = [px(num()), py(num()), px(num()), py(num())]; out.push({ op: upper, args: a }); x = a[2]; y = a[3]; break; }
            case "A": { const a = [num(), num(), num(), num(), num(), px(num()), py(num())]; out.push({ op: "A", args: a }); x = a[5]; y = a[6]; break; }
        }
    }
    return out;
}

/** 円・楕円（rx・ry）を、半分ずつの弧 2 本の path にする */
function ellipsePath(cx: number, cy: number, rx: number, ry: number): Command[] {
    return [
        { op: "M", args: [cx - rx, cy] },
        { op: "A", args: [rx, ry, 0, 1, 0, cx + rx, cy] },
        { op: "A", args: [rx, ry, 0, 1, 0, cx - rx, cy] },
        { op: "Z", args: [] }
    ];
}

function rectPath(x: number, y: number, w: number, hgt: number, rx: number, ry: number): Command[] {
    rx = Math.min(rx, w / 2); ry = Math.min(ry, hgt / 2);
    if (!rx || !ry) return parsePath(`M${x} ${y}H${x + w}V${y + hgt}H${x}Z`);
    return [
        { op: "M", args: [x + rx, y] },
        { op: "L", args: [x + w - rx, y] },
        { op: "A", args: [rx, ry, 0, 0, 1, x + w, y + ry] },
        { op: "L", args: [x + w, y + hgt - ry] },
        { op: "A", args: [rx, ry, 0, 0, 1, x + w - rx, y + hgt] },
        { op: "L", args: [x + rx, y + hgt] },
        { op: "A", args: [rx, ry, 0, 0, 1, x, y + hgt - ry] },
        { op: "L", args: [x, y + ry] },
        { op: "A", args: [rx, ry, 0, 0, 1, x + rx, y] },
        { op: "Z", args: [] }
    ];
}

/** rotate(角度 cx cy) を座標に焼き込む（弧は傾きに角度を足す） */
function rotate(commands: Command[], transform: string | undefined): Command[] {
    if (!transform) return commands;
    const m = transform.trim().match(/^rotate\(\s*([-\d.]+)(?:[\s,]+([-\d.]+)[\s,]+([-\d.]+))?\s*\)$/);
    if (!m) throw new Error(`回転のほかの変形には対応していません: ${transform}`);
    const deg = Number(m[1]);
    if (!deg) return commands;
    const cx = Number(m[2] ?? 0), cy = Number(m[3] ?? 0);
    const rad = deg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const turn = (px: number, py: number): Point => [cx + (px - cx) * cos - (py - cy) * sin, cy + (px - cx) * sin + (py - cy) * cos];
    return commands.map(c => {
        if (c.op === "Z") return c;
        if (c.op === "A") {
            const [ex, ey] = turn(c.args[5], c.args[6]);
            return { op: "A", args: [c.args[0], c.args[1], c.args[2] + deg, c.args[3], c.args[4], ex, ey] };
        }
        const args: number[] = [];
        for (let k = 0; k < c.args.length; k += 2) args.push(...turn(c.args[k], c.args[k + 1]));
        return { op: c.op, args };
    });
}

/** 命令の並びを d にする。同じ命令が続くときは文字を省く（SVG の決まりどおり、数だけ続ければ同じ命令になる） */
function stringify(commands: Command[]) {
    let prev = "";
    return commands.map(c => {
        const same = c.op === prev && c.op !== "M" && c.op !== "Z";
        prev = c.op;
        return (same ? "" : c.op) + c.args.map(fmt).join(" ");
    }).join(" ");
}

/** ふだんの絵：図形を全部、線 1 本の path にまとめる */
export function strokePath(svg: string): string {
    const root = attrs(svg.match(/<svg\b([^>]*)>/)?.[1] ?? "");
    if (root.viewBox !== "0 0 24 24") throw new Error(`24 の升目ではありません: ${root.viewBox}`);
    if (root.fill !== "none" || root["stroke-width"] !== "1.7") throw new Error("線の太さ 1.7・塗りなしの絵ではありません");
    const parts: string[] = [];
    for (const m of svg.matchAll(/<(\w+)\b([^>]*?)\/?>/g)) {
        const tag = m[1];
        if (tag === "svg") continue;
        const a = attrs(m[2]);
        const n = (k: string) => Number(a[k] ?? 0);
        let commands: Command[];
        switch (tag) {
            case "path": commands = parsePath(a.d); break;
            case "circle": commands = ellipsePath(n("cx"), n("cy"), n("r"), n("r")); break;
            case "ellipse": commands = ellipsePath(n("cx"), n("cy"), n("rx"), n("ry")); break;
            case "rect": commands = rectPath(n("x"), n("y"), n("width"), n("height"), n(a.rx != null ? "rx" : "ry"), n(a.ry != null ? "ry" : "rx")); break;
            default: throw new Error(`この図形には対応していません: <${tag}>`);
        }
        if (a.fill && a.fill !== "none" || a.stroke && a.stroke !== "currentColor" || a["stroke-width"]) throw new Error(`<${tag}> に別の色・太さが付いています`);
        parts.push(stringify(rotate(commands, a.transform)));
    }
    if (!parts.length) throw new Error("図形がありません");
    return parts.join(" ");
}

/** 選んでいるときの絵：穴あき塗りの path（1 本以上） */
export function fillPaths(svg: string): string[] {
    const root = attrs(svg.match(/<svg\b([^>]*)>/)?.[1] ?? "");
    if (root.viewBox !== "0 0 24 24" || root.fill !== "currentColor" || root["fill-rule"] !== "evenodd") throw new Error("穴あき塗りの 24 の升目の絵ではありません");
    const out: string[] = [];
    for (const m of svg.matchAll(/<(\w+)\b([^>]*?)\/?>/g)) {
        if (m[1] === "svg") continue;
        if (m[1] !== "path") throw new Error(`塗りの絵は path だけにしてください: <${m[1]}>`);
        const a = attrs(m[2]);
        if (a.transform) throw new Error("塗りの絵の変形には対応していません");
        out.push(stringify(parsePath(a.d)));
    }
    if (!out.length) throw new Error("塗りの path がありません");
    return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const dir = process.argv[2];
    if (!dir) throw new Error("Nexcord-UI-Icons を展開したフォルダを渡してください");
    const entries = JSON.parse(readFileSync(join(dir, "icons.json"), "utf8")) as Entry[];
    const lines: string[] = [];
    let group = "";
    for (const e of entries) {
        if (!/^[a-z-]+$/.test(e.name)) throw new Error(`名前がおかしい: ${e.name}`);
        if (e.id !== group) {
            group = e.id;
            lines.push(`    // ${{ "tab-bar": "タブバー", "folders": "フォルダ", "auto-folders": "自動のフォルダ" }[group] ?? group}`);
        }
        const rest = strokePath(readFileSync(join(dir, e.normal.svg), "utf8"));
        const active = fillPaths(readFileSync(join(dir, e.selected.svg), "utf8"));
        lines.push(`    /** ${e.jp.replace(/\*\//g, "")} */`);
        lines.push(`    ${camel(e.id, e.name)}: {\n        rest: ${JSON.stringify(rest)},\n        active: ${JSON.stringify(active)}\n    }`);
    }
    const body = lines.map((l, k) => l.startsWith("    //") || l.startsWith("    /**") || k === lines.length - 1 ? l : `${l},`).join("\n");
    const text = `/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 自動で作ったファイル（scripts/icons/importUiIcons.mts）。手で直さない。
// Nexcord-UI-Icons のアイコン（タブバー・フォルダ・自動のフォルダ）。24 の升目、線は 1.7。
// rest はふだん（線）、active は選んでいるとき（穴あきの塗り）。

export const UI_ICONS = {
${body}
} as const satisfies Record<string, { rest: string; active: readonly string[]; }>;
`;
    const root = fileURLToPath(new URL("../../", import.meta.url));
    writeFileSync(join(root, "src/js/ui/uiIcons.ts"), text);
    console.log(`src/js/ui/uiIcons.ts に ${entries.length} 個を書きました（${Math.round(text.length / 1024)} KB）`);
}
