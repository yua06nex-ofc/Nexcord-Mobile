/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の IPA・バイナリや署名関係のファイルがリポジトリに入っていないか確かめる。

import { execFileSync } from "node:child_process";

const FORBIDDEN = /\.(ipa|dylib|deb|p12|cer|mobileprovision|pem|key)$|\.app\//i;

const tracked = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
const bad = tracked.filter(f => FORBIDDEN.test(f));

if (bad.length) {
    console.error("リポジトリに入れてはいけないファイルがあります:\n" + bad.map(f => `  ${f}`).join("\n"));
    process.exit(1);
}
console.log(`OK（${tracked.length} ファイルを確認）`);
