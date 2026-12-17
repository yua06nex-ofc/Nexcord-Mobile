/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/reverseImageSearch/index.tsx（Vencord, GPL-3.0-or-later）のうち、
 * 検索サイトの一覧と、検索のリンクを作る処理の移植。メッセージから画像を取り出す処理は iOS 版で足したもの
 * （Windows 版は右クリックした画像を使うが、iOS 版はメッセージを長押しするので、メッセージの中の画像を集める）。
 */

import { hostOf } from "../../lib/url";

export interface Engine {
    /** Windows 版と同じ名前 */
    name: string;
    /** この後ろに画像のリンクを付けて開く */
    url: string;
}

/** 検索サイト（Windows 版と同じもの・同じ順） */
export const ENGINES: Engine[] = [
    { name: "Google", url: "https://lens.google.com/uploadbyurl?url=" },
    { name: "Yandex", url: "https://yandex.com/images/search?rpt=imageview&url=" },
    { name: "SauceNAO", url: "https://saucenao.com/search.php?url=" },
    { name: "IQDB", url: "https://iqdb.org/?url=" },
    { name: "Bing", url: "https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:" },
    { name: "TinEye", url: "https://www.tineye.com/search?url=" },
    { name: "ImgOps", url: "https://imgops.com/start?url=" }
];

/** 画面に出す説明 */
export const ENGINE_NOTES: Record<string, string> = {
    Google: "Google レンズ",
    Yandex: "Yandex 画像検索",
    SauceNAO: "イラスト・アニメの出どころ探し",
    IQDB: "イラストの出どころ探し",
    Bing: "Bing ビジュアル検索",
    TinEye: "同じ画像を探す",
    ImgOps: "いろいろな検索をまとめて選ぶ"
};

/** 検索のリンク（Windows 版の search と同じ形） */
export function searchUrl(engine: Engine, src: string) {
    return engine.url + encodeURIComponent(src);
}

/** 検索サイトのアイコン（Windows 版と同じく DuckDuckGo のアイコンの置き場から読む） */
export function faviconUrl(engine: Engine) {
    const host = hostOf(engine.url);
    return host ? `https://icons.duckduckgo.com/ip3/${host}.ico` : undefined;
}

export interface ImageItem {
    /** 検索に使うリンク（元の画像） */
    url: string;
    /** 画面に小さく出すためのリンク */
    preview: string;
    name: string;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|heic|heif|tiff?)(?:$|[?#])/i;

function isWebUrl(value: unknown): value is string {
    return typeof value === "string" && /^https?:\/\/[^\s]+$/i.test(value);
}

function isImageAttachment(a: any) {
    if (!a || typeof a !== "object") return false;
    const type = a.content_type ?? a.contentType;
    if (typeof type === "string") return type.startsWith("image/");
    return IMAGE_EXT.test(String(a.filename ?? "")) || IMAGE_EXT.test(String(a.url ?? ""));
}

function fileNameOf(url: string) {
    const path = url.split(/[?#]/)[0];
    const name = path.slice(path.lastIndexOf("/") + 1);
    try {
        return decodeURIComponent(name) || "画像";
    } catch {
        return name || "画像";
    }
}

/**
 * メッセージの中の画像を集める（添付ファイル・埋め込みの画像とサムネイル。転送されたメッセージの中も見る）。
 * 同じリンクは 1 つにまとめる。
 */
export function imagesOf(message: any): ImageItem[] {
    const items: ImageItem[] = [];
    const seen = new Set<string>();
    const add = (url: unknown, preview: unknown, name?: unknown) => {
        const src = isWebUrl(url) ? url : isWebUrl(preview) ? preview : undefined;
        if (!src || seen.has(src)) return;
        seen.add(src);
        items.push({ url: src, preview: isWebUrl(preview) ? preview : src, name: typeof name === "string" && name ? name : fileNameOf(src) });
    };

    const sources = [message, message?.messageSnapshots?.[0]?.message].filter(m => m && typeof m === "object");
    for (const source of sources) {
        const attachments = Array.isArray(source.attachments) ? source.attachments : [];
        for (const a of attachments) {
            if (isImageAttachment(a)) add(a.url, a.proxy_url ?? a.proxyURL, a.filename);
        }
        const embeds = Array.isArray(source.embeds) ? source.embeds : [];
        for (const embed of embeds) {
            if (!embed || typeof embed !== "object") continue;
            const media = [embed.image, ...(Array.isArray(embed.images) ? embed.images : []), embed.thumbnail];
            for (const m of media) {
                if (m && typeof m === "object") add(m.url, m.proxyURL ?? m.proxy_url);
            }
        }
    }
    return items;
}
