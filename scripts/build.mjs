/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

await build({
    entryPoints: ["src/js/index.ts"],
    outfile: "dist/nexcord.js",
    bundle: true,
    format: "iife",
    // Hermes が対応している構文に合わせる
    target: "es2019",
    minify: process.argv.includes("--minify"),
    legalComments: "inline",
    define: { NEXCORD_VERSION: JSON.stringify(version) },
    logLevel: "info"
});
