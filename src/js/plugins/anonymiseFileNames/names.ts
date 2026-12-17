/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/anonymiseFileNames（Vencord, GPL-3.0-or-later）の、新しいファイル名を作る処理。
 * 画面や Discord の中身に頼らない部分だけをここに分けた（テストのため）。
 */

export type Method = "random" | "consistent" | "timestamp" | "date";

export interface NameOptions {
    method: Method;
    randomisedLength: number;
    consistent: string;
    dateFormat: string;
    spoilerMessages: boolean;
}

/** Windows 版と同じ「.tar.gz」のような二重の拡張子 */
export const tarExtMatcher = /\.tar\.\w+$/;
/** ランダムな名前に使う文字（Windows 版と同じ。見間違えやすい文字を外してある） */
export const RANDOM_CHARS = "0123456789bdfhjkmnpqrstvwxz";
const SPOILER = "SPOILER_";

/** 拡張子（「.」から後ろ）を取り出す。なければ "" */
export function extensionOf(filename: string) {
    const tarMatch = tarExtMatcher.exec(filename);
    const extIdx = tarMatch?.index ?? filename.lastIndexOf(".");
    return extIdx !== -1 ? filename.slice(extIdx) : "";
}

/** 日付の書式（YYYY・MM・DD・HH・mm・ss・SSS）を埋める */
export function formatDate(format: string, now: Date) {
    const pad = (n: number, len = 2) => String(n).padStart(len, "0");
    return format
        .replace(/YYYY/g, String(now.getFullYear()))
        .replace(/MM/g, pad(now.getMonth() + 1))
        .replace(/DD/g, pad(now.getDate()))
        .replace(/HH/g, pad(now.getHours()))
        .replace(/mm/g, pad(now.getMinutes()))
        .replace(/ss/g, pad(now.getSeconds()))
        .replace(/SSS/g, pad(now.getMilliseconds(), 3));
}

/** ファイル名に使えない文字を「_」にする（設定に「/」などを入れても壊れないように） */
function safeName(name: string) {
    return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
}

/**
 * 新しいファイル名を作る（Windows 版の anonymise と同じ。拡張子はそのまま残す）。
 * もとの名前がネタバレ（SPOILER_ で始まる）なら、その印は残す。
 * random は 0 以上 1 未満の数を返す関数（テストで差し替える）。
 */
export function anonymiseName(original: string, options: NameOptions, now: Date, random: () => number = Math.random) {
    const wasSpoiler = original.startsWith(SPOILER);
    const ext = extensionOf(wasSpoiler ? original.slice(SPOILER.length) : original);
    const addSpoilerPrefix = (str: string) => options.spoilerMessages || wasSpoiler ? SPOILER + str : str;

    let base: string;
    switch (options.method) {
        case "consistent":
            base = safeName(options.consistent) || "image";
            break;
        case "timestamp":
            base = String(now.getTime());
            break;
        case "date":
            base = safeName(formatDate(options.dateFormat, now)) || String(now.getTime());
            break;
        default: {
            const length = Math.min(64, Math.max(1, Math.floor(options.randomisedLength) || 7));
            base = Array.from({ length }, () => RANDOM_CHARS[Math.floor(random() * RANDOM_CHARS.length) % RANDOM_CHARS.length]).join("");
        }
    }
    return addSpoilerPrefix(base + ext);
}
