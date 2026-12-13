/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の入力欄（ChatInput）が画面に出ているかを知る。
// 入力欄の部品を包み、描かれている間だけ数を 1 増やす（画面から外れたら戻す）。
// Mirei AI のボタンは、この数が 1 以上のときだけ出す。部品が見つからない版では、チャンネルを開いている間に出す。
// 包むのは、部品が初期化されるとき（まだ一度も描かれていないとき）だけ。描かれたあとに包むと、
// React のフックの数が途中で変わって入力欄が壊れるため。同じ理由で、一度包んだら外さない。

import { after } from "../../api/patcher";
import { nameOf, onModuleInitialized, tracked } from "../../metro";
import { getReact } from "../../ui/react";

const CHAT_INPUT_PATH = /(^|\/)chat_input\/native\/ChatInput\.tsx$/;
const PROBE_PATH = /chat_input/i;

export const chatInputState = {
    /** 包んだ入力欄の部品 */
    wrapped: [] as string[],
    /** いま画面に出ている入力欄の数 */
    mounted: 0,
    /** 診断用：入力欄まわりのファイル */
    seen: [] as string[]
};

const listeners = new Set<() => void>();
export function onChatInputChange(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

/** 描いている間に呼ばれる。画面に出たら数を増やし、外れたら戻す */
function useMountCount() {
    try {
        getReact().useEffect(() => {
            chatInputState.mounted++;
            emit();
            return () => {
                chatInputState.mounted = Math.max(0, chatInputState.mounted - 1);
                emit();
            };
        }, []);
    } catch { }
}

function wrap(exports: any, label: string) {
    if (!exports || chatInputState.wrapped.includes(label)) return;
    const target = typeof exports.default === "function" ? [exports, "default"]
        : typeof exports.default?.type === "function" ? [exports.default, "type"]
        : typeof exports.default?.render === "function" ? [exports.default, "render"]
        : undefined;
    if (!target) return;
    const fn = target[0][target[1]];
    // クラスの部品は包まない（new で呼ばれるので）
    if (fn.prototype?.isReactComponent) return;
    try {
        after(target[0], target[1], () => { useMountCount(); });
        chatInputState.wrapped.push(label);
    } catch { }
}

function inspect(filePath: string | undefined, exports: any) {
    if (filePath && PROBE_PATH.test(filePath) && chatInputState.seen.length < 30) chatInputState.seen.push(filePath);
    if (filePath && CHAT_INPUT_PATH.test(filePath)) wrap(exports, filePath);
    else if (nameOf(exports?.default) === "ChatInput" || nameOf(exports?.default?.type) === "ChatInput") wrap(exports, filePath ?? "ChatInput");
}

let watching = false;

/** 入力欄の部品を見張る（1 回だけ）。すでに初期化された部品は、記録だけして包まない */
export function watchChatInput() {
    if (watching) return;
    watching = true;
    for (const mod of tracked.values()) {
        if (mod.isInitialized && mod.filePath && PROBE_PATH.test(mod.filePath) && chatInputState.seen.length < 30) {
            chatInputState.seen.push(`${mod.filePath}（起動の途中で有効にしたので包まない）`);
        }
    }
    onModuleInitialized(mod => {
        try { inspect(mod.filePath, mod.publicModule?.exports); } catch { }
    });
}
