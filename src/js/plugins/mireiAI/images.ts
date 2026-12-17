/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Mirei に渡す画像。iPhone の写真から選ぶ（tweak 0.0.15 から）か、いまのチャンネルに貼られた画像を使う。
// どちらも data URL（data:image/…;base64,…）にして、AI サービスに送る。

import { byStoreName, find } from "../../metro";

export interface MireiImage { dataUrl: string; label: string; }
export interface ChannelImage { url: string; name: string; author: string; }

const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif|heic|heif)$/i;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_SIDE = 1280;

/** Discord の画像の URL を、大きすぎない大きさで取る URL にする（media.discordapp.net の縮小） */
export function sizedImageUrl(url: string, width?: number, height?: number, gif = false) {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return url; }
    if (!/(^|\.)discordapp\.(net|com)$/.test(parsed.hostname)) return url;
    if (width && height && Math.max(width, height) > MAX_SIDE) {
        const scale = MAX_SIDE / Math.max(width, height);
        parsed.searchParams.set("width", String(Math.round(width * scale)));
        parsed.searchParams.set("height", String(Math.round(height * scale)));
    }
    // 動く GIF は最初のコマだけにする（AI サービスの多くは GIF を読めないため）
    if (gif) parsed.searchParams.set("format", "png");
    return parsed.toString();
}

function isImageAttachment(a: any) {
    const type = String(a?.content_type ?? a?.contentType ?? "");
    if (IMAGE_TYPES.test(type)) return true;
    return !type && /\.(png|jpe?g|webp|gif|heic)(\?|$)/i.test(String(a?.filename ?? a?.url ?? ""));
}

/** いまのチャンネルの、新しい順の画像（添付ファイルと、埋め込みの画像） */
export function channelImages(channelId: string, limit = 8): ChannelImage[] {
    const raw = find(byStoreName("MessageStore"))?.getMessages?.(channelId);
    const list: any[] = raw?._array ?? raw?.toArray?.() ?? (Array.isArray(raw) ? raw : []);
    const out: ChannelImage[] = [];
    for (let i = list.length - 1; i >= 0 && out.length < limit; i--) {
        const m = list[i];
        const author = m?.author?.globalName ?? m?.author?.global_name ?? m?.author?.username ?? "?";
        for (const a of m?.attachments ?? []) {
            if (out.length >= limit || !isImageAttachment(a)) continue;
            const gif = /gif/i.test(String(a.content_type ?? a.filename ?? ""));
            const url = sizedImageUrl(String(a.proxy_url ?? a.proxyURL ?? a.url ?? ""), a.width, a.height, gif);
            if (url.startsWith("https://")) out.push({ url, name: String(a.filename ?? "画像"), author });
        }
        for (const e of m?.embeds ?? []) {
            if (out.length >= limit) break;
            const img = e?.image ?? e?.thumbnail;
            const src = String(img?.proxyURL ?? img?.proxy_url ?? img?.url ?? "");
            if (src.startsWith("https://")) out.push({ url: sizedImageUrl(src, img?.width, img?.height), name: String(e?.title ?? "埋め込みの画像"), author });
        }
    }
    return out;
}

/** 画像を取ってきて data URL にする */
export async function fetchImage(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`画像を取れませんでした（${res.status}）`);
    const blob: any = await res.blob();
    const type = String(blob?.type ?? res.headers.get("content-type") ?? "").split(";")[0];
    if (!IMAGE_TYPES.test(type)) throw new Error("この画像の形式は読めません");
    if (typeof blob?.size === "number" && blob.size > MAX_IMAGE_BYTES) throw new Error("画像が大きすぎます");
    const Reader = (globalThis as { FileReader?: any; }).FileReader;
    if (typeof Reader !== "function") throw new Error("この Discord では画像を読み込めません");
    const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new Reader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("画像を読み込めませんでした"));
        reader.readAsDataURL(blob);
    });
    if (!/^data:image\/[\w.+-]+;base64,/.test(dataUrl)) throw new Error("画像を読み込めませんでした");
    // 中身の種類が octet-stream になることがあるので、確かめた種類に直す
    return dataUrl.replace(/^data:[^;]+;/, `data:${type};`);
}

export const jpegDataUrl = (base64: string) => `data:image/jpeg;base64,${base64}`;
