/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { ENGINES, faviconUrl, imagesOf, searchUrl } from "../src/js/plugins/reverseImageSearch/engines";

test("reverseImageSearch: 検索サイトは Windows 版と同じ 7 つ", () => {
    assert.deepEqual(ENGINES.map(e => e.name), ["Google", "Yandex", "SauceNAO", "IQDB", "Bing", "TinEye", "ImgOps"]);
    const google = ENGINES[0];
    assert.equal(searchUrl(google, "https://cdn.discordapp.com/a b.png?ex=1&hm=2"), "https://lens.google.com/uploadbyurl?url=https%3A%2F%2Fcdn.discordapp.com%2Fa%20b.png%3Fex%3D1%26hm%3D2");
    assert.equal(faviconUrl(google), "https://icons.duckduckgo.com/ip3/lens.google.com.ico");
});

test("reverseImageSearch: メッセージの中の画像を集める", () => {
    const message = {
        attachments: [
            { url: "https://cdn.discordapp.com/1/cat.png", proxy_url: "https://media.discordapp.net/1/cat.png", filename: "cat.png", content_type: "image/png" },
            { url: "https://cdn.discordapp.com/1/doc.pdf", filename: "doc.pdf", content_type: "application/pdf" },
            { url: "https://cdn.discordapp.com/1/dog.JPG", filename: "dog.JPG" }
        ],
        embeds: [
            { image: { url: "https://example.com/e.webp", proxyURL: "https://images-ext.discordapp.net/e.webp" }, thumbnail: { url: "https://example.com/t.png" } },
            { thumbnail: { url: "https://cdn.discordapp.com/1/cat.png" } },
            { image: { url: "javascript:alert(1)" } }
        ],
        messageSnapshots: [{ message: { attachments: [{ url: "https://cdn.discordapp.com/2/fwd.gif", content_type: "image/gif" }] } }]
    };
    const images = imagesOf(message);
    assert.deepEqual(images.map(i => i.url), [
        "https://cdn.discordapp.com/1/cat.png",
        "https://cdn.discordapp.com/1/dog.JPG",
        "https://example.com/e.webp",
        "https://example.com/t.png",
        "https://cdn.discordapp.com/2/fwd.gif"
    ]);
    assert.equal(images[0].preview, "https://media.discordapp.net/1/cat.png");
    assert.equal(images[0].name, "cat.png");
    assert.equal(images[3].name, "t.png");
    assert.deepEqual(imagesOf({ content: "画像なし" }), []);
    assert.deepEqual(imagesOf(undefined), []);
});
