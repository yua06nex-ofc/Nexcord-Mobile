/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 直前に動いた処理の記録（パンくず）。送信を押すと「呼び出しが深すぎる」エラーで止まる件の根本の原因を
// 突き止めるため、Nexcord が包んだ関数の呼び出しと、Discord の部品の読み込みを、直前の 400 件だけ残す。
// 呼ばれるたびに配列の 1 か所を書き換えるだけなので軽い（文字列は作らない）。
// エラーが出たときは、その瞬間の並びを別に取っておく（あとの動きで上書きされないように）。

const SIZE = 400;
const names: string[] = new Array(SIZE);
const depths: number[] = new Array(SIZE).fill(0);
let at = 0;
let total = 0;

/** 1 件足す。name は決まった文字列を渡す（その場で作らない） */
export function crumb(name: string, depth: number) {
    names[at] = name;
    depths[at] = depth;
    at = at === SIZE - 1 ? 0 : at + 1;
    total++;
}

export interface Crumb {
    name: string;
    depth: number;
}

/** 古い順の並び */
export function recentCrumbs(limit = SIZE): Crumb[] {
    const count = Math.min(total, SIZE, limit);
    const out: Crumb[] = [];
    for (let i = count; i > 0; i--) {
        const k = (at - i + SIZE) % SIZE;
        out.push({ name: names[k], depth: depths[k] });
    }
    return out;
}

/**
 * 並びを読める行にする。名前の繰り返し（1〜8 個の並びの繰り返し）はまとめて、深さの幅を添える。
 * 新しいほうが大事なので、行が多いときは古いほうを省く。
 */
export function formatCrumbs(list: Crumb[], maxLines = 40): string[] {
    const lines: string[] = [];
    let i = 0;
    while (i < list.length) {
        let done = false;
        for (let p = 1; p <= 8 && i + 2 * p <= list.length; p++) {
            let times = 1;
            while (i + (times + 1) * p <= list.length) {
                let same = true;
                for (let k = 0; k < p; k++) {
                    if (list[i + k].name !== list[i + times * p + k].name) { same = false; break; }
                }
                if (!same) break;
                times++;
            }
            if (times < 2) continue;
            const seq = list.slice(i, i + p).map(c => c.name);
            const first = list[i].depth;
            const last = list[i + times * p - 1].depth;
            lines.push(`${p === 1 ? seq[0] : `[${seq.join(" › ")}]`} ×${times}（深さ ${first === last ? first : `${first}→${last}`}）`);
            i += times * p;
            done = true;
            break;
        }
        if (!done) {
            lines.push(`${list[i].name}（深さ ${list[i].depth}）`);
            i++;
        }
    }
    return lines.length > maxLines ? [`…古い ${lines.length - maxLines} 行を省略`, ...lines.slice(-maxLines)] : lines;
}

export const crumbState = {
    /** これまでに残した数 */
    get total() { return total; },
    /** 最初のエラーのときの並び（古い順） */
    atError: [] as Crumb[],
    /** そのエラーの名前 */
    errorTitle: ""
};

/** エラーの瞬間の並びを取っておく（最初の 1 回だけ） */
export function freezeCrumbs(title: string) {
    if (crumbState.atError.length) return;
    crumbState.atError = recentCrumbs();
    crumbState.errorTitle = title.slice(0, 160);
}

export function resetCrumbsForTesting() {
    at = 0;
    total = 0;
    crumbState.atError = [];
    crumbState.errorTitle = "";
}
