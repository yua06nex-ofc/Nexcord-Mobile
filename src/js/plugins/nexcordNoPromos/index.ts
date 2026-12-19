/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/equicordplugins/nexcordNoPromos（Nexcord, GPL-3.0-or-later）の移植。
 * Discord の「お知らせ」（DismissibleContent：新機能のポップアップ・コーチマーク・Nitro やショップの売り込み）のうち、
 * 宣伝にあたるものを候補から外して、出てこないようにする。Windows 版と同じ名前の決まりで見分ける。
 * Windows 版は候補を選ぶ処理の中を書き換えるが、iOS 版は候補を選ぶフックと部品に渡す前の並びから外す。
 * Windows 版のギフトボタン・Nitro のタブ・ショップ・ブーストのバー・Discord 本家のテーマの設定を隠す部分は、
 * iOS 版の画面の作りが違うのでまだない（Nitro の宣伝の多くは NoNitroUpsell で消える）。
 */

import { definePlugin } from "../../api/plugins";
import { before } from "../../api/patcher";
import { log } from "../../logger";
import { find, waitFor, waitForFilePath } from "../../metro";
import { contentEnumOf, createFilter, type ContentNames } from "./promo";

/** 候補を選ぶフックと部品のファイル（Discord 357 の iOS 版の中にあるもの） */
const PATHS = [
    "modules/dismissible_content/hooks/useSelectedDismissibleContent.tsx",
    "modules/dismissible_content/useSelectedDismissibleContentShared.tsx",
    "modules/dismissible_content/native/SelectedDismissibleContent.tsx"
];

export const noPromosState = { status: "止まっている", names: "未発見", patched: [] as string[], hidden: [] as string[] };

let active = false;
let names: ContentNames | undefined;
const cleanups: (() => void)[] = [];
const filter = createFilter(name => {
    if (noPromosState.hidden.length < 40 && !noPromosState.hidden.includes(name)) noPromosState.hidden.push(name);
});

/** フックの最初の引数（候補の並び）か、部品の props の contentTypes から宣伝を外す */
function strip(args: any[]): any[] | void {
    if (!active || !names) return;
    const first = args[0];
    if (Array.isArray(first)) {
        const kept = filter(names, first);
        if (kept !== first) return [kept, ...args.slice(1)];
        return;
    }
    if (first && typeof first === "object" && Array.isArray(first.contentTypes)) {
        const kept = filter(names, first.contentTypes);
        if (kept !== first.contentTypes) return [{ ...first, contentTypes: kept }, ...args.slice(1)];
    }
}

/** export を 1 つ読む。読めなければ undefined（ループの中で let を後から入れる形にしないため。api/patcher.ts を参照） */
function readExport(exports: any, key: string): unknown {
    try { return exports[key]; } catch { return undefined; }
}

/** ファイルが読み込まれたら手を入れる。ループの中で関数を作らないよう、1 つずつここで待つ */
function watchPath(path: string) {
    return waitForFilePath(path, exports => patchModule(path, exports));
}

function patchModule(path: string, exports: any) {
    if (!active || !exports || typeof exports !== "object") return;
    for (const key of Object.keys(exports)) {
        const value = readExport(exports, key);
        if (typeof value !== "function" || (value as any).prototype?.isReactComponent) continue;
        try {
            cleanups.push(before(exports, key, strip));
            noPromosState.patched.push(`${path.split("/").pop()}#${key}`);
        } catch (err) {
            log("warn", `NexcordNoPromos: ${key} に手を入れられませんでした`, err);
        }
    }
    noPromosState.status = "動いている";
}

export default definePlugin({
    name: "NexcordNoPromos",
    description: "Nitro・ショップ・ブーストの宣伝と、新機能のお知らせのポップアップを消します",
    note: "Discord の「お知らせ」の仕組みで出てくるものを消します。Windows 版のギフトボタン・ショップ・ブーストのバー・Discord 本家のテーマの設定を隠す部分は、iOS 版ではまだありません（Nitro の宣伝の多くは NoNitroUpsell で消えます）",
    enabledByDefault: true,
    start() {
        active = true;
        noPromosState.status = "Discord の部品を待っています";
        names = contentEnumOf(find(m => !!contentEnumOf(m)));
        if (names) noPromosState.names = "見つけた";
        else {
            cleanups.push(waitFor(m => !!contentEnumOf(m), exports => {
                names = contentEnumOf(exports);
                noPromosState.names = names ? "見つけた" : "形が違う";
            }));
        }
        for (const path of PATHS) cleanups.push(watchPath(path));
    },
    stop() {
        active = false;
        for (const off of cleanups.splice(0)) {
            try { off(); } catch { }
        }
        noPromosState.status = "止まっている";
        noPromosState.patched = [];
    }
});
