/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 直前に動いた処理の記録（パンくず）。送信を押すと「呼び出しが深すぎる」エラーで止まる件の根本の原因を
// 突き止めるため、Nexcord が包んだ関数の呼び出しと、Discord の部品の読み込みを、直前の 400 件だけ残す。
// 呼ばれるたびに配列の 1 か所を書き換えるだけなので軽い（文字列は作らない）。
// エラーが出たときは、その瞬間の並びを別に取っておく（あとの動きで上書きされないように）。
// 呼び出しが深すぎるエラーの最中は、並びを写す余裕（スタック）がないので、書き足すのを止めるだけにして（hold）、
// 浅いところまで戻ってから写す。
// 送信を押したあとは、包んだ関数が一定の数だけ呼ばれるたびに知らせる（固まったままでも記録を残せるように）。

const SIZE = 400;
const names: string[] = new Array(SIZE);
const depths: number[] = new Array(SIZE).fill(0);
let at = 0;
let total = 0;
let held = false;
let watchEvery = 0;
let watchNext = 0;
let watchCallback: (() => void) | undefined;

/** 1 件足す。name は決まった文字列を渡す（その場で作らない） */
export function crumb(name: string, depth: number) {
    if (held) return;
    names[at] = name;
    depths[at] = depth;
    at = at === SIZE - 1 ? 0 : at + 1;
    total++;
    if (watchEvery !== 0 && total >= watchNext) {
        watchNext = total + watchEvery;
        try { watchCallback?.(); } catch { }
    }
}

/** 書き足すのを止める（エラーの瞬間の並びをそのまま残す。配列は写さないので、スタックが残り少なくても動く） */
export function holdCrumbs() {
    held = true;
}

/** every 件ごとに callback を呼ぶ（0 で止める） */
export function watchCrumbs(every: number, callback?: () => void) {
    watchEvery = every;
    watchNext = total + every;
    watchCallback = callback;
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

export interface FrozenCrumbs {
    title: string;
    list: Crumb[];
}

const MAX_FROZEN = 3;

export const crumbState = {
    /** これまでに残した数 */
    get total() { return total; },
    /** いま書き足すのを止めているか */
    get held() { return held; },
    /** エラーや固まりの瞬間の並び（最初の 3 回まで。古い順） */
    frozen: [] as FrozenCrumbs[],
    /** 最初のものの並び（古い順） */
    get atError(): Crumb[] { return crumbState.frozen[0]?.list ?? []; },
    /** 最初のものの名前 */
    get errorTitle(): string { return crumbState.frozen[0]?.title ?? ""; }
};

/** その瞬間の並びを取っておき（3 回まで）、止めていた書き足しを戻す */
export function freezeCrumbs(title: string) {
    try {
        if (crumbState.frozen.length < MAX_FROZEN) crumbState.frozen.push({ title: title.slice(0, 160), list: recentCrumbs() });
    } finally {
        held = false;
    }
}

export function resetCrumbsForTesting() {
    at = 0;
    total = 0;
    held = false;
    watchEvery = 0;
    watchNext = 0;
    watchCallback = undefined;
    crumbState.frozen = [];
}
