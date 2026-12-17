/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/fixImagesQuality（Vencord, GPL-3.0-or-later）の移植。
 * 画像を元の解像度で読み込んで、きれいに見せる。
 * Windows 版は画像の部品の getSrc を差し替えるが、iOS 版はチャットをネイティブが描くので、
 * メッセージの行のデータ（api/messageRows.ts）の、添付の画像の URL を書き換える。
 * 画像を全画面で開いたときの表示は Discord に任せる（Windows 版は全画面では元の画像を読み込む）。
 */

import { addRowTransform, setRowField, type NativeRow } from "../../api/messageRows";
import { definePluginSettings } from "../../api/options";
import { definePlugin } from "../../api/plugins";
import { improveImageUrl } from "./imageUrl";

const settings = definePluginSettings({
    originalImagesInChat: {
        type: "boolean",
        label: "チャットでも元の画像を読み込む",
        description: "初期設定では、チャットでは最適化された元の解像度の画像を読み込みます（大きすぎる画像は 2000×1200 ほどに縮めます）。オンにすると、チャットでも元の画像をそのまま読み込みます。アニメーションする画像（GIF・WebP など）が常に動き、重くなることがあります。",
        default: false
    }
});

/** 診断に出す状態 */
export const fixImagesQualityState = { status: "止まっている", images: 0 };

/** 画像の URL が入っている項目の名前（Discord の版で変わるので、あるものだけ使う） */
const URL_KEYS = ["url", "proxyUrl", "proxyURL", "previewUrl", "previewURL", "uri"];
const MAX_DEPTH = 4;

/** 添付や埋め込みの中の画像の URL を書き換える（写しを作る。変わらなければ同じものを返す） */
export function improveMedia(value: unknown, original: boolean, depth = 0): unknown {
    if (depth > MAX_DEPTH || !value || typeof value !== "object") return value;
    if (Array.isArray(value)) {
        let copy: unknown[] | undefined;
        value.forEach((item, i) => {
            const next = improveMedia(item, original, depth + 1);
            if (next === item) return;
            if (!copy) copy = value.slice();
            copy[i] = next;
        });
        return copy ?? value;
    }

    const obj = value as Record<string, unknown>;
    let copy: Record<string, unknown> | undefined;
    const info = { width: obj.width, height: obj.height, contentType: obj.contentType ?? obj.content_type, filename: obj.filename };
    for (const key of URL_KEYS) {
        if (typeof obj[key] !== "string") continue;
        const next = improveImageUrl(obj[key], info, original);
        if (!next) continue;
        if (!copy) copy = { ...obj };
        copy[key] = next;
    }
    for (const key of Object.keys(obj)) {
        const child = obj[key];
        if (!child || typeof child !== "object") continue;
        const next = improveMedia(child, original, depth + 1);
        if (next === child) continue;
        if (!copy) copy = { ...obj };
        copy[key] = next;
    }
    return copy ?? obj;
}

function transform(row: NativeRow) {
    const message = row.message;
    const original = settings.store.originalImagesInChat;
    for (const key of ["attachments", "embeds"]) {
        const list = message[key];
        if (!Array.isArray(list) || !list.length) continue;
        const next = improveMedia(list, original);
        if (next !== list && setRowField(message, key, next)) fixImagesQualityState.images++;
    }
}

let off: (() => void) | undefined;

export default definePlugin({
    name: "FixImagesQuality",
    description: "画像を元の解像度で読み込んで、画質をよくします",
    note: "iOS 版では、チャットのメッセージの添付の画像の URL を書き換えます。iPhone のチャットが、渡した URL をそのまま使わない版の Discord では、変わらないことがあります。全画面で開いたときの表示は Discord に任せます。設定の変更は、新しく表示されたメッセージから反映されます",
    settings,
    start() {
        if (off) return;
        off = addRowTransform(transform, { order: 0, name: "FixImagesQuality" });
        fixImagesQualityState.status = "動いている";
    },
    stop() {
        off?.();
        off = undefined;
        fixImagesQualityState.status = "止まっている";
    }
});
