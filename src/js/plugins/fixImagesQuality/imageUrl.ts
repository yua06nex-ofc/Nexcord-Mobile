/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/fixImagesQuality（Vencord, GPL-3.0-or-later）の、画像の URL を作り直す処理。
 * React Native の URL は searchParams などが使えないことがあるので、文字のまま分けて組み立てる。
 */

const MEDIA_HOSTS = ["cdn.discordapp.com", "media.discordapp.net"];
const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|avif|bmp|heic|heif)$/i;
/** チャットで読み込む画像の大きさの上限（Windows 版と同じ 2000×1200 の画素数） */
export const PIXEL_LIMIT = 2000 * 1200;

interface ParsedUrl {
    scheme: string;
    host: string;
    path: string;
    /** 値は、「=」がない項目なら null */
    params: [string, string | null][];
    hash: string;
}

function parse(src: string): ParsedUrl | null {
    const match = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?(#.*)?$/i.exec(src);
    if (!match) return null;
    const params: [string, string | null][] = [];
    for (const part of (match[4] ?? "").split("&")) {
        if (!part) continue;
        const eq = part.indexOf("=");
        params.push(eq === -1 ? [part, null] : [part.slice(0, eq), part.slice(eq + 1)]);
    }
    return { scheme: match[1].toLowerCase(), host: match[2].toLowerCase(), path: match[3] ?? "/", params, hash: match[5] ?? "" };
}

function format(url: ParsedUrl) {
    const query = url.params.map(([k, v]) => v === null ? k : `${k}=${v}`).join("&");
    return `${url.scheme}://${url.host}${url.path}${query ? "?" + query : ""}${url.hash}`;
}

function setParam(url: ParsedUrl, key: string, value: string) {
    const found = url.params.find(([k]) => k === key);
    if (found) found[1] = value;
    else url.params.push([key, value]);
}

function deleteParam(url: ParsedUrl, key: string) {
    url.params = url.params.filter(([k]) => k !== key);
}

export interface ImageInfo {
    width?: unknown;
    height?: unknown;
    contentType?: unknown;
    filename?: unknown;
}

/** 画像か（種類が分かればそれで、分からなければファイル名か URL の拡張子で決める） */
export function isImage(info: ImageInfo, path: string) {
    if (typeof info.contentType === "string" && info.contentType) return info.contentType.startsWith("image/");
    if (typeof info.filename === "string" && info.filename) return IMAGE_EXT.test(info.filename);
    return IMAGE_EXT.test(path);
}

const positive = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;

/**
 * 添付の画像の URL を、きれいに見える URL にする。変えないときは null。
 * - original が false：元の解像度で読み込む。大きすぎる画像（2000×1200 の画素数を超える）は、その大きさまで縮める
 * - original が true：縮めない元の画像（cdn.discordapp.com）を読み込む
 * どちらでも、アニメーションする画像は動かす（animated=true）。
 */
export function improveImageUrl(src: unknown, info: ImageInfo, original: boolean): string | null {
    if (typeof src !== "string" || !src || src.startsWith("data:")) return null;
    const url = parse(src);
    if (!url || !MEDIA_HOSTS.includes(url.host) || !url.path.startsWith("/attachments/")) return null;
    if (!isImage(info, url.path)) return null;

    setParam(url, "animated", "true");
    if (original) {
        url.host = "cdn.discordapp.com";
        deleteParam(url, "width");
        deleteParam(url, "height");
    } else {
        const width = positive(info.width), height = positive(info.height);
        // 大きさが分からないときは、Discord が決めた大きさのままにする
        if (width && height) {
            const pixels = width * height;
            if (pixels <= PIXEL_LIMIT) {
                deleteParam(url, "width");
                deleteParam(url, "height");
            } else {
                const scale = Math.sqrt(pixels / PIXEL_LIMIT);
                setParam(url, "width", String(Math.round(width / scale)));
                setParam(url, "height", String(Math.round(height / scale)));
            }
        }
    }
    const next = format(url);
    return next === src ? null : next;
}
