/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { build } from "esbuild";
import { readFileSync } from "node:fs";

import { checkBundle } from "./loopClosures.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const minify = process.argv.includes("--minify");
const options = {
    entryPoints: ["src/js/index.ts"],
    bundle: true,
    format: "iife",
    // Hermes が対応している構文に合わせる
    target: "es2019",
    legalComments: "inline",
    define: { NEXCORD_VERSION: JSON.stringify(version) }
};

await build({ ...options, outfile: "dist/nexcord.js", minify, logLevel: "info" });

// Discord の Hermes は、ループの中で作った関数がループの変数を 1 回ごとに分けて覚えない。
// その形が入っていないかを、できた JS（入れたライブラリも含む）で確かめ、あれば組み立てを止める（scripts/loopClosures.mjs）
const plain = minify
    ? (await build({ ...options, write: false, minify: false, logLevel: "warning" })).outputFiles[0].text
    : readFileSync("dist/nexcord.js", "utf8");
const problems = checkBundle(plain, minify ? readFileSync("dist/nexcord.js", "utf8") : null);
if (problems.length) {
    console.error("ループの中で作った関数が、ループの変数を覚えています（Discord の Hermes では、最後の回の値になります）:");
    for (const line of problems) console.error(`  ${line}`);
    process.exit(1);
}
console.log("ループの変数の検査: OK");
