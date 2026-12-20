/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の IPA を調べる（inspect）・Nexcord を組み込む（build）。
// 署名はしない。出来上がった IPA は SideStore で署名して入れる。

import { createHash } from "node:crypto";

import * as bplist from "bplist-parser";
import { unzipSync, zipSync, type Zippable } from "fflate";
import * as plist from "plist";

import { inspectMachO, insertDylib } from "./macho";

export const DISCORD_BUNDLE_ID = "com.hammerandchisel.discord";
export const DYLIB_NAME = "NexcordTweak.dylib";
export const DYLIB_LOAD_PATH = `@executable_path/Frameworks/${DYLIB_NAME}`;
const RESOURCE_BUNDLE = "NexcordResources.bundle";
const ICON_NAME = "NexcordIcon";

type Files = Record<string, Uint8Array<ArrayBufferLike>>;
type PlistDict = Record<string, unknown>;

export function readPlist(data: Uint8Array): PlistDict {
    const buf = Buffer.from(data);
    if (buf.subarray(0, 8).toString("latin1") === "bplist00") return bplist.parseBuffer(buf)[0] as PlistDict;
    return plist.parse(buf.toString("utf8")) as PlistDict;
}

export function writePlist(value: PlistDict): Uint8Array {
    return Buffer.from(plist.build(value as Parameters<typeof plist.build>[0]), "utf8");
}

function findApp(files: Files) {
    const plistPath = Object.keys(files).find(name => /^Payload\/[^/]+\.app\/Info\.plist$/.test(name));
    if (!plistPath) throw new Error("Payload/*.app/Info.plist が見つかりません。IPA ではないようです");
    return plistPath.slice(0, -"Info.plist".length);
}

export interface Report {
    sha256: string;
    appDir: string;
    bundleId: string;
    version: string;
    build: string;
    executable: string;
    encrypted: boolean;
    dylibs: string[];
    /** アプリの中に入っている dylib / フレームワーク以外の読み込み先（第三者の改造を疑うもの） */
    suspiciousDylibs: string[];
    extraFrameworks: string[];
    extensions: string[];
    alreadyNexcord: boolean;
}

/** 第三者サイトの IPA を使う前の確認。中身を読むだけで、何も実行しない */
export function inspectIpa(ipa: Uint8Array): Report {
    const files: Files = unzipSync(ipa);
    const appDir = findApp(files);
    const info = readPlist(files[appDir + "Info.plist"]);
    const executable = String(info.CFBundleExecutable ?? "");
    const binary = files[appDir + executable];
    if (!binary) throw new Error(`実行ファイル ${executable} が見つかりません`);

    const slices = inspectMachO(Buffer.from(binary));
    const dylibs = [...new Set(slices.flatMap(s => s.dylibs))];
    const system = /^\/(System|usr)\/lib|^\/System\/Library\//;
    // アプリ同梱の読み込み先は @rpath / @executable_path / @loader_path。そのうち、実在しないものや中身の見えないものを疑う
    const suspiciousDylibs = dylibs.filter(path => {
        if (system.test(path)) return false;
        if (path === DYLIB_LOAD_PATH) return false;
        const rel = path.replace(/^@(rpath|executable_path\/Frameworks|loader_path\/Frameworks)\//, "Frameworks/").replace(/^@executable_path\//, "");
        if (rel === path) return true; // /Library/... などアプリ外を指すもの
        return !Object.keys(files).some(name => name.startsWith(appDir + rel));
    });
    const frameworks = new Set(Object.keys(files)
        .filter(name => name.startsWith(appDir + "Frameworks/"))
        .map(name => name.slice((appDir + "Frameworks/").length).split("/")[0]));
    const extraFrameworks = [...frameworks].filter(name => /\.dylib$/i.test(name) || /substrate|ellekit|substitute|libhooker|tweak|inject/i.test(name));
    const extensions = [...new Set(Object.keys(files)
        .filter(name => name.startsWith(appDir + "PlugIns/") || name.startsWith(appDir + "Extensions/"))
        .map(name => name.slice(appDir.length).split("/").slice(0, 2).join("/")))];

    return {
        sha256: createHash("sha256").update(ipa).digest("hex"),
        appDir,
        bundleId: String(info.CFBundleIdentifier ?? ""),
        version: String(info.CFBundleShortVersionString ?? ""),
        build: String(info.CFBundleVersion ?? ""),
        executable,
        encrypted: slices.some(s => s.encrypted),
        dylibs,
        suspiciousDylibs,
        extraFrameworks,
        extensions,
        alreadyNexcord: dylibs.includes(DYLIB_LOAD_PATH)
    };
}

export interface BuildOptions {
    dylib: Uint8Array;
    /** NexcordResources.bundle の中身（bundle 内の相対パス → データ） */
    resources: Files;
    icon?: Uint8Array;
    /** 切り替えて使うアイコン（名前 → 大きさごとの PNG。120 は iPhone の @2x、180 は @3x、152 は iPad） */
    alternateIcons?: Record<string, { 120: Uint8Array; 152: Uint8Array; 180: Uint8Array; }>;
    displayName?: string;
    keepExtensions?: boolean;
}

/** Nexcord の切り替えアイコンの、IPA の中の名前（tweak に渡す名前と同じ） */
export function alternateIconName(name: string) {
    return `NexcordAlt-${name}`;
}

export function buildIpa(ipa: Uint8Array, options: BuildOptions): Uint8Array {
    const files: Files = unzipSync(ipa);
    const appDir = findApp(files);
    const info = readPlist(files[appDir + "Info.plist"]);
    const executable = String(info.CFBundleExecutable ?? "");
    if (!files[appDir + executable]) throw new Error(`実行ファイル ${executable} が見つかりません`);
    if (!options.resources["nexcord.js"]) throw new Error("NexcordResources.bundle に nexcord.js がありません");

    // 1. 実行ファイルに NexcordTweak.dylib の読み込みを足す
    files[appDir + executable] = insertDylib(Buffer.from(files[appDir + executable]), DYLIB_LOAD_PATH);

    // 2. 部品を入れる
    files[appDir + "Frameworks/" + DYLIB_NAME] = options.dylib;
    for (const name of Object.keys(files)) if (name.startsWith(appDir + RESOURCE_BUNDLE + "/")) delete files[name];
    for (const [name, data] of Object.entries(options.resources)) files[`${appDir}${RESOURCE_BUNDLE}/${name}`] = data;

    // 3. 無料の Apple ID では拡張機能の分だけ App ID を使ってしまうため外す
    if (!options.keepExtensions) {
        for (const name of Object.keys(files)) {
            const rel = name.slice(appDir.length);
            if (name.startsWith(appDir) && /^(PlugIns|Extensions|Watch|AppClips)\//.test(rel)) delete files[name];
        }
    }

    // 4. 名前とアイコン
    info.CFBundleDisplayName = options.displayName ?? "Nexcord";
    delete info.UISupportedDevices;
    if (options.icon) {
        files[`${appDir}${ICON_NAME}60x60@2x.png`] = options.icon;
        files[`${appDir}${ICON_NAME}60x60@3x.png`] = options.icon;
        const primary = { CFBundleIconFiles: [`${ICON_NAME}60x60`] };
        // Discord の切り替えアイコン（アプリのアイコンの設定）は残し、Nexcord のアイコンを足す
        const oldAlternates = ((info.CFBundleIcons as PlistDict | undefined)?.CFBundleAlternateIcons ?? {}) as PlistDict;
        const alternates: PlistDict = { ...oldAlternates };
        for (const [name, sizes] of Object.entries(options.alternateIcons ?? {})) {
            const file = alternateIconName(name);
            files[`${appDir}${file}@2x.png`] = sizes[120];
            files[`${appDir}${file}@3x.png`] = sizes[180];
            files[`${appDir}${file}@2x~ipad.png`] = sizes[152];
            alternates[file] = { CFBundleIconFiles: [file], UIPrerenderedIcon: false };
        }
        info.CFBundleIcons = Object.keys(alternates).length ? { CFBundlePrimaryIcon: primary, CFBundleAlternateIcons: alternates } : { CFBundlePrimaryIcon: primary };
        delete info["CFBundleIcons~ipad"];
        delete info.CFBundleIconName;
    }
    // 5. 起動画面（Discord のロゴ）を、Nexcord の起動画面（起動の動画の最初のコマ）にする
    if (installLaunchScreen(files, appDir, options.resources)) info.UILaunchStoryboardName = LAUNCH_NAME;
    files[appDir + "Info.plist"] = writePlist(info);

    // 古い署名は SideStore が付け直す
    for (const name of Object.keys(files)) if (name.startsWith(appDir + "_CodeSignature/")) delete files[name];

    const zippable: Zippable = {};
    for (const [name, data] of Object.entries(files)) {
        if (name.endsWith("/")) continue;
        // 実行ファイルや画像はすでに圧縮済みのことが多いので、速さを優先して軽く圧縮する
        zippable[name] = [data, { level: 1 }];
    }
    return zipSync(zippable);
}

/** Nexcord の起動画面の名前（NexcordLaunch.storyboardc と、その中で使う NexcordLaunch.png） */
export const LAUNCH_NAME = "NexcordLaunch";
const LAUNCH_DIR = "launch/";

/**
 * NexcordResources.bundle の launch/ にある起動画面（CI が組み立てたもの）を、アプリのいちばん上に置く。
 * 組み立てた起動画面と画像の両方があるときだけ置いて true を返す（片方だけだと、何もない画面になるため）
 */
export function installLaunchScreen(files: Files, appDir: string, resources: Files): boolean {
    const board = `${LAUNCH_DIR}${LAUNCH_NAME}.storyboardc/`;
    const image = `${LAUNCH_DIR}${LAUNCH_NAME}.png`;
    const boardFiles = Object.keys(resources).filter(name => name.startsWith(board));
    if (!resources[image] || !boardFiles.includes(`${board}Info.plist`)) return false;
    for (const name of Object.keys(files)) if (name.startsWith(`${appDir}${LAUNCH_NAME}.storyboardc/`)) delete files[name];
    for (const name of boardFiles) files[appDir + name.slice(LAUNCH_DIR.length)] = resources[name];
    files[`${appDir}${LAUNCH_NAME}.png`] = resources[image];
    return true;
}

/** NexcordResources.bundle.zip（CI の成果物）を bundle 内の相対パスに直す */
export function readResourcesZip(zip: Uint8Array): Files {
    const out: Files = {};
    for (const [name, data] of Object.entries(unzipSync(zip))) {
        if (name.endsWith("/")) continue;
        const rel = name.replace(/^NexcordResources\.bundle\//, "");
        if (rel !== name) out[rel] = data;
    }
    if (!out["nexcord.js"]) throw new Error("NexcordResources.bundle.zip に nexcord.js がありません");
    return out;
}
