/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// 写真を選ぶ・ファイルを共有する（tweak/Sources/Media.m に頼む）。tweak 0.0.15 から。

import { requestTweak, tweakSupports } from "./commands";

/** 端末に保存した背景の写真は、この形で設定に書く（アプリの場所は更新のたびに変わるため、名前だけを持つ） */
export const LOCAL_IMAGE_PREFIX = "nexcord-local:";

export const canPickImage = () => tweakSupports("pickImage");
export const canShareFile = () => tweakSupports("shareFile");

export function isLocalImage(ref: string) {
    return ref.startsWith(LOCAL_IMAGE_PREFIX) && /^[a-z0-9-]+\.jpg$/i.test(ref.slice(LOCAL_IMAGE_PREFIX.length));
}

/** 画像の指定を、Image に渡せる URI にする（端末の写真は file://…/Documents/Nexcord/backgrounds/…） */
export function imageUri(ref: string, directory = (globalThis as { __NEXCORD_NATIVE__?: { directory?: string; }; }).__NEXCORD_NATIVE__?.directory) {
    if (!isLocalImage(ref)) return ref;
    if (!directory) return "";
    const path = `${directory.replace(/\/+$/, "")}/backgrounds/${ref.slice(LOCAL_IMAGE_PREFIX.length)}`;
    return "file://" + path.split("/").map(encodeURIComponent).join("/");
}

export type PickFailure = "cancelled" | "unsupported" | string;

/** 写真を選んで、背景用に端末へ保存する。成功したら設定に書く形（nexcord-local:…）を返す */
export async function pickBackgroundImage(): Promise<{ ref: string; } | { error: PickFailure; }> {
    const result = await requestTweak("pickImage", { purpose: "background" });
    if (result.ok && typeof result.name === "string") return { ref: LOCAL_IMAGE_PREFIX + result.name };
    return { error: result.cancelled ? "cancelled" : String(result.error ?? "") };
}

/** 写真を選んで、AI に渡す JPEG（base64）を返す */
export async function pickImageForAI(): Promise<{ base64: string; width: number; height: number; } | { error: PickFailure; }> {
    const result = await requestTweak("pickImage", { purpose: "mirei" });
    if (result.ok && typeof result.base64 === "string") return { base64: result.base64, width: Number(result.width) || 0, height: Number(result.height) || 0 };
    return { error: result.cancelled ? "cancelled" : String(result.error ?? "") };
}

/** 端末に保存した背景の写真を消す */
export function deleteLocalImage(ref: string) {
    if (!isLocalImage(ref)) return;
    void requestTweak("deleteBackground", { name: ref.slice(LOCAL_IMAGE_PREFIX.length) }, 30_000);
}

/** ファイルを作って、iOS の共有シート（「ファイル」に保存・AirDrop など）を出す */
export async function shareFile(name: string, base64: string) {
    return requestTweak("shareFile", { name, base64 });
}
