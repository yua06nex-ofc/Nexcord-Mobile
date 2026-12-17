/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 使い方:
//   npm run ipa -- inspect <Discord.ipa>
//   npm run ipa -- build <Discord.ipa> [--parts <フォルダ>] [--out <Nexcord.ipa>] [--keep-extensions] [--force]
//
// --parts を省くと、GitHub の最新リリースから NexcordTweak.dylib と NexcordResources.bundle.zip を取ってくる。

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildIpa, DISCORD_BUNDLE_ID, inspectIpa, readResourcesZip, type Report } from "./ipa";

const RELEASE = "https://github.com/yua06nex-ofc/Nexcord-Mobile/releases/latest/download/";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function fail(message: string): never {
    console.error(`エラー: ${message}`);
    process.exit(1);
}

function printReport(r: Report) {
    const ok = (good: boolean) => good ? "OK" : "要確認";
    console.log(`SHA-256        ${r.sha256}`);
    console.log(`バンドル ID     ${r.bundleId}  [${ok(r.bundleId === DISCORD_BUNDLE_ID)}]`);
    console.log(`バージョン      ${r.version}（ビルド ${r.build}）  ← App Store の最新版と同じか確認してください`);
    console.log(`暗号化          ${r.encrypted ? "されている（使えません）" : "復号済み"}  [${ok(!r.encrypted)}]`);
    console.log(`余計な読み込み  ${r.suspiciousDylibs.length ? r.suspiciousDylibs.join(", ") : "なし"}  [${ok(!r.suspiciousDylibs.length)}]`);
    console.log(`怪しい同梱物    ${r.extraFrameworks.length ? r.extraFrameworks.join(", ") : "なし"}  [${ok(!r.extraFrameworks.length)}]`);
    console.log(`拡張機能        ${r.extensions.length} 個（組み立て時に外します）`);
    if (r.alreadyNexcord) console.log("※ すでに Nexcord が組み込まれています");
}

function isClean(r: Report) {
    return r.bundleId === DISCORD_BUNDLE_ID && !r.encrypted && !r.suspiciousDylibs.length && !r.extraFrameworks.length;
}

async function download(name: string) {
    console.log(`取得中: ${RELEASE}${name}`);
    const res = await fetch(RELEASE + name);
    if (!res.ok) fail(`${name} を取得できませんでした（HTTP ${res.status}）。--parts で手元のファイルを指定してください`);
    return new Uint8Array(await res.arrayBuffer());
}

async function main() {
    const [command, input, ...rest] = process.argv.slice(2);
    const flag = (name: string) => rest.includes(name);
    const value = (name: string) => {
        const i = rest.indexOf(name);
        return i >= 0 ? rest[i + 1] : undefined;
    };

    if (!command || !input || !["inspect", "build"].includes(command)) {
        fail("使い方: npm run ipa -- inspect <Discord.ipa>  または  npm run ipa -- build <Discord.ipa> [--parts <フォルダ>] [--out <Nexcord.ipa>]");
    }
    if (!existsSync(input)) fail(`${input} が見つかりません`);

    const ipa = new Uint8Array(readFileSync(input));
    const report = inspectIpa(ipa);
    printReport(report);
    if (command === "inspect") return;

    if (!isClean(report) && !flag("--force")) fail("確認で問題が見つかったため、組み立てを止めました（理由を確かめたうえで --force を付けると続けます）");

    const parts = value("--parts");
    const dylib = parts ? new Uint8Array(readFileSync(join(parts, "NexcordTweak.dylib"))) : await download("NexcordTweak.dylib");
    const resourcesZip = parts ? new Uint8Array(readFileSync(join(parts, "NexcordResources.bundle.zip"))) : await download("NexcordResources.bundle.zip");
    const iconPath = join(ROOT, "assets", "icon-large.png");

    console.log("組み立て中…");
    const out = buildIpa(ipa, {
        dylib,
        resources: readResourcesZip(resourcesZip),
        icon: existsSync(iconPath) ? new Uint8Array(readFileSync(iconPath)) : undefined,
        alternateIcons: readAlternateIcons(join(ROOT, "assets", "icons")),
        keepExtensions: flag("--keep-extensions")
    });
    const outPath = resolve(value("--out") ?? "Nexcord.ipa");
    writeFileSync(outPath, out);
    console.log(`できました: ${outPath}（${(out.length / 1024 / 1024).toFixed(1)} MB）`);
    console.log("iPhone を USB でつなぎ、iloader の IPA を入れる操作でこのファイルを選んでください。");
}

main().catch(err => fail(err instanceof Error ? err.message : String(err)));

/** assets/icons の「名前-120.png・名前-152.png・名前-180.png」をまとめる（3 つそろったものだけ） */
function readAlternateIcons(dir: string) {
    if (!existsSync(dir)) return undefined;
    const icons: Record<string, { 120: Uint8Array; 152: Uint8Array; 180: Uint8Array; }> = {};
    for (const file of readdirSync(dir)) {
        const match = /^([A-Za-z0-9]+)-180\.png$/.exec(file);
        if (!match) continue;
        const read = (size: number) => join(dir, `${match[1]}-${size}.png`);
        if (![120, 152].every(size => existsSync(read(size)))) continue;
        icons[match[1]] = { 120: new Uint8Array(readFileSync(read(120))), 152: new Uint8Array(readFileSync(read(152))), 180: new Uint8Array(readFileSync(read(180))) };
    }
    return icons;
}
