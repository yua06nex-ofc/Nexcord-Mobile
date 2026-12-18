/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 著作権表記とロゴ：アプリが読むロゴの画像がリポジトリにあり、大きさが合っていること、
// README と NOTICE が新しい社名で書かれていること

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BRAND_LOGOS, brandLogoUri, COPYRIGHT } from "../src/js/ui/BrandFooter";

const root = new URL("../", import.meta.url);

function pngSize(path: string) {
    const bytes = readFileSync(new URL(path, root));
    assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG", `${path} は PNG ではありません`);
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test("ロゴの画像はこの版のタグから読む", () => {
    assert.equal(brandLogoUri("nex-logo-on-dark.png", "0.0.33"), "https://raw.githubusercontent.com/yua06nex-ofc/Nexcord-Mobile/v0.0.33/assets/brand/nex-logo-on-dark.png");
    assert.equal(brandLogoUri("nex-logo-on-dark.png", ""), "https://raw.githubusercontent.com/yua06nex-ofc/Nexcord-Mobile/main/assets/brand/nex-logo-on-dark.png");
});

test("アプリが読むロゴの画像があり、縦横の大きさが合っている", () => {
    for (const logo of BRAND_LOGOS) {
        assert.deepEqual(pngSize(`assets/brand/${logo.file}`), { width: logo.width, height: logo.height }, logo.file);
    }
});

test("README のロゴはすべてリポジトリにある", () => {
    const readme = readFileSync(new URL("README.md", root), "utf8");
    const files = [...readme.matchAll(/(?:src|srcset)="(assets\/brand\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(files.length >= 5, "Nexcord・Axiethic・NEX のロゴ（明るい地と暗い地）");
    for (const file of files) pngSize(file);
});

test("著作権表記は新しい社名で書く", () => {
    const readme = readFileSync(new URL("README.md", root), "utf8");
    const notice = readFileSync(new URL("NOTICE", root), "utf8");
    assert.equal(COPYRIGHT, "© 2026 Axiethic Ltd NEX");
    assert.match(readme, /Copyright © 2026 Axiethic Ltd NEX/);
    assert.match(notice, /^Copyright \(c\) 2026 Axiethic Ltd NEX$/m);
    // 旧社名は、社名を変えたことを知らせる文の中にだけ出る
    for (const text of [readme, notice]) {
        for (const line of text.split("\n").filter(l => l.includes("Nexus Inc."))) assert.match(line, /Nexus Inc\. から Axiethic Ltd に/);
    }
});
