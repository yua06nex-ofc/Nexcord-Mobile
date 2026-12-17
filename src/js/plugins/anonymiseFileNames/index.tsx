/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Windows 版 src/plugins/anonymiseFileNames（Vencord, GPL-3.0-or-later）の移植。
 * 送るファイルの名前を、ランダムな文字・決まった名前・時刻・日付に変える（拡張子はそのまま）。
 * Windows 版は Discord のアップロードの処理（uploadFiles）の始めで名前を変える。iOS 版は、
 * uploadFiles を持つモジュールやクラスと、メッセージを送る処理に渡される添付（attachmentsToUpload）の両方で変える。
 * 添付ごとに「変える・変えない」を切り替えるボタンと、/Spoiler コマンドは iOS 版にはない。
 */

import { definePluginSettings } from "../../api/options";
import { before } from "../../api/patcher";
import { definePlugin } from "../../api/plugins";
import { log } from "../../logger";
import { byProps, findAll, isProxyLike, onModuleInitialized, waitFor } from "../../metro";
import { COLORS } from "../../ui/panelColors";
import { getReactNative, h } from "../../ui/react";
import { anonymiseName, type Method, type NameOptions } from "./names";

const NAME = "AnonymiseFileNames";

function options(): NameOptions {
    return {
        method: settings.store.method as Method,
        randomisedLength: settings.store.randomisedLength,
        consistent: settings.store.consistent,
        dateFormat: settings.store.dateFormat,
        spoilerMessages: settings.store.spoilerMessages
    };
}

/** いまの方法が method でなければ true（その方法の設定を灰色にする） */
function notMethod(method: Method): boolean {
    return settings.store.method !== method;
}

/** いまの設定で「photo.jpg」がどうなるかの見本 */
function Preview() {
    const { View, Text } = getReactNative();
    let sample = "";
    try { sample = settings.store.anonymiseByDefault ? anonymiseName("photo.jpg", options(), new Date()) : "photo.jpg（変えません）"; } catch { }
    return (
        <View>
            <Text style={{ color: COLORS.text, fontSize: 15 }}>見本</Text>
            <Text style={{ color: COLORS.muted, fontSize: 12 }}>「photo.jpg」を送ると、次のような名前になります。</Text>
            <Text selectable style={{ color: COLORS.accent, fontSize: 14, fontFamily: "Menlo", marginTop: 4 }}>{sample}</Text>
        </View>
    );
}

const settings = definePluginSettings({
    anonymiseByDefault: {
        type: "boolean",
        label: "ファイル名を匿名にする",
        description: "オフにすると、名前を変えずに送ります",
        default: true
    },
    spoilerMessages: {
        type: "boolean",
        label: "ネタバレとして送る",
        description: "名前の頭に SPOILER_ を付けて、ぼかした状態で送ります（匿名にするときだけ）",
        default: false
    },
    method: {
        type: "select",
        label: "匿名にする方法",
        options: [
            { label: "ランダムな文字", value: "random" },
            { label: "決まった名前", value: "consistent" },
            { label: "タイムスタンプ", value: "timestamp" },
            { label: "日付", value: "date" }
        ],
        default: "random"
    },
    randomisedLength: {
        type: "number",
        label: "ランダムな文字の長さ",
        default: 7,
        min: 1,
        max: 64,
        disabled: () => notMethod("random")
    },
    consistent: {
        type: "string",
        label: "決まった名前",
        description: "拡張子は自動で付きます",
        default: "image",
        disabled: () => notMethod("consistent")
    },
    dateFormat: {
        type: "string",
        label: "日付の形式",
        description: "YYYY（年）・MM（月）・DD（日）・HH（時）・mm（分）・ss（秒）・SSS（ミリ秒）が使えます",
        default: "YYYY-MM-DD_HH-mm-ss-SSS",
        disabled: () => notMethod("date")
    },
    preview: { type: "component", label: "見本", component: Preview }
});

export const anonymiseState = { status: "止まっている", hooks: [] as string[], renamed: 0 };

/** 一度変えたアップロードには印を付けて、二度変えない */
const DONE = Symbol.for("nexcord.anonymised");
let active = false;

function renameUpload(upload: any) {
    if (!upload || typeof upload !== "object" || upload[DONE]) return;
    const original = upload.filename;
    if (typeof original !== "string" || !original) return;
    try { Object.defineProperty(upload, DONE, { value: true, configurable: true }); } catch { return; }
    if (!active || !settings.store.anonymiseByDefault) return;
    try {
        const next = anonymiseName(original, options(), new Date());
        upload.filename = next;
        if (upload.filename === next) anonymiseState.renamed++;
    } catch (err) {
        log("warn", "AnonymiseFileNames: ファイル名を変えられませんでした", err);
    }
}

/** 引数の中から、アップロードの並びを探して名前を変える */
function renameIn(value: any) {
    if (!value) return;
    if (Array.isArray(value)) {
        value.forEach(renameUpload);
        return;
    }
    if (typeof value !== "object") return;
    for (const key of ["uploads", "attachmentsToUpload", "files"]) {
        if (Array.isArray(value[key])) value[key].forEach(renameUpload);
    }
}

const unpatches: (() => void)[] = [];
/** stop で外す、モジュールを待つ仕組み */
const waits: (() => void)[] = [];
let patched = new WeakSet<object>();

function hook(target: any, method: string, label: string, pick: (args: any[]) => unknown[]) {
    if (!target || patched.has(target) || typeof target[method] !== "function") return false;
    try {
        unpatches.push(before(target, method, args => {
            try {
                for (const value of pick(args)) renameIn(value);
            } catch (err) {
                log("warn", `AnonymiseFileNames: ${label} で名前を変えられませんでした`, err);
            }
        }));
        patched.add(target);
        if (!anonymiseState.hooks.includes(label)) anonymiseState.hooks.push(label);
        anonymiseState.status = "動いている";
        return true;
    } catch (err) {
        log("warn", `AnonymiseFileNames: ${label} に組み込めませんでした`, err);
        return false;
    }
}

/** uploadFiles を持つクラス（Discord の CloudUploader など）か */
function isUploaderClass(value: any) {
    try {
        return typeof value === "function" && !isProxyLike(value) && typeof value.prototype?.uploadFiles === "function";
    } catch {
        return false;
    }
}

const CLASS_LABEL = "uploadFiles（クラス）";
const hookClass = (cls: any) => hook(cls.prototype, "uploadFiles", CLASS_LABEL, args => [args[0]]);

/** uploadFiles を持つクラスの prototype に組み込む。まだ読み込まれていなければ、読み込まれるのを見張る */
function hookUploaderClasses() {
    let found = false;
    try {
        for (const cls of findAll(isUploaderClass, {}, 5)) found = hookClass(cls) || found;
    } catch (err) {
        log("warn", "AnonymiseFileNames: アップロードのクラスを探せませんでした", err);
    }
    if (found) return;
    const off = onModuleInitialized(mod => {
        const exports = (mod as any)?.publicModule?.exports;
        for (const value of [exports, exports?.default]) {
            if (active && isUploaderClass(value) && hookClass(value)) off();
        }
    });
    waits.push(off);
}

export default definePlugin({
    name: NAME,
    description: "送るファイルの名前を、ランダムな文字などに変えて匿名にします",
    note: "Windows 版にある、添付ごとに「変える・変えない」を切り替えるボタンと /Spoiler コマンドはありません。FixFileExtensions と組み合わせた拡張子の直しもしません。Discord の版によっては、アップロードの処理が見つからず名前が変わらないことがあります（診断で確かめられます）",
    settings,
    start() {
        active = true;
        patched = new WeakSet();
        anonymiseState.status = "Discord のアップロードの処理を待っています";
        // 1. uploadFiles を持つモジュール（Windows 版が書き換えている関数）
        waits.push(waitFor(byProps("uploadFiles"), mod => {
            if (active) hook(mod, "uploadFiles", "uploadFiles", args => [args[0]]);
        }));
        // 2. メッセージを送る処理に渡される添付（sendMessage の 3・4 番目の引数の attachmentsToUpload）
        waits.push(waitFor(byProps("sendMessage", "editMessage"), actions => {
            if (active) hook(actions, "sendMessage", "sendMessage の添付", args => [args[2], args[3]]);
        }));
        // 3. uploadFiles を持つクラス
        hookUploaderClasses();
    },
    stop() {
        active = false;
        for (const off of waits.splice(0)) {
            try { off(); } catch { }
        }
        for (const off of unpatches.splice(0)) {
            try { off(); } catch { }
        }
        patched = new WeakSet();
        anonymiseState.hooks = [];
        anonymiseState.status = "止まっている";
    }
});
