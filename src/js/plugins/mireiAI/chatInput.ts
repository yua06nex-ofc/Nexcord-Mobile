/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord の入力欄（ChatInput）が画面に出ているかを知り、入力欄の中に Mirei のバーを入れる。
// 入力欄の部品を包み、描かれている間だけ数を 1 増やす（画面から外れたら戻す）。
// 入力欄のいちばん外の箱（View）の最後に、Mirei のバーの枠を足す。こうすると、バーは入力欄の文字の欄のすぐ下に
// つながって出て、キーボードを開いても入力欄といっしょに動く（Windows 版の、入力欄の下のバーと同じ置き方）。
// いちばん外が View でない版では足さず、画面の上の層（ui.tsx の MireiLayer）が入力欄の上に浮かべて出す。
// 包むのは、部品が初期化されるとき（まだ一度も描かれていないとき）だけ。描かれたあとに包むと、
// React のフックの数が途中で変わって入力欄が壊れるため。同じ理由で、一度包んだら外さない。

import { after } from "../../api/patcher";
import { nameOf, onModuleInitialized, tracked } from "../../metro";
import { getBoundary } from "../../ui/overlay";
import { getReact, getReactNative, h } from "../../ui/react";

/** 入力欄の中に入れる部品（Mirei のバー）。ui.tsx から登録する（読み込みが輪にならないように） */
let Banner: (() => unknown) | undefined;
export function setChatBanner(component: (() => unknown) | undefined) {
    Banner = component;
    emit();
}

/** 入力欄の中に必ず置く枠。中身がなければ何も描かない（入力欄の形を変えないように、枠はいつも置く） */
function BannerSlot() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => onChatInputChange(rerender), []);
    return Banner ? h(getBoundary(), null, h(Banner, null)) : null;
}

/** 入力欄のいちばん外が、中に足してよい箱（View・Animated.View・ネイティブの箱）か */
function isBox(type: unknown) {
    // ネイティブの部品は、ふつうの箱（RCTView）だけ。文字の欄などの中には入れない
    if (typeof type === "string") return type === "RCTView";
    const RN = getReactNative() as { View?: unknown; Animated?: { View?: unknown; }; };
    if (type != null && (type === RN.View || type === RN.Animated?.View)) return true;
    const name = nameOf(type);
    return name === "View" || name === "AnimatedComponent(View)" || name === "Animated(View)";
}

/** 入力欄の描いた結果の、いちばん外の箱の最後にバーの枠を足す。足せなければ undefined */
export function withBanner(result: any) {
    if (!result || typeof result !== "object" || !("props" in result) || !isBox(result.type)) return undefined;
    const React = getReact();
    if (typeof React.cloneElement !== "function") return undefined;
    // 元の中身はそのまま 1 つ目に置く（並びを変えないので、入力欄の部品は作り直されない）
    return React.cloneElement!(result, undefined, result.props.children, h(BannerSlot, { key: "nexcord-mirei-bar" }));
}

const CHAT_INPUT_PATH = /(^|\/)chat_input\/native\/ChatInput\.tsx$/;
const PROBE_PATH = /chat_input/i;

export const chatInputState = {
    /** 包んだ入力欄の部品 */
    wrapped: [] as string[],
    /** バーを入力欄の中に入れられたか（inside：中に入れた / outside：入れられないので上に浮かべる / 空：まだ描かれていない） */
    placement: "" as "" | "inside" | "outside",
    /** 診断用：入力欄のいちばん外の部品の名前 */
    rootType: "",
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
        after(target[0], target[1], (_args, result) => {
            useMountCount();
            if (result == null) return undefined;
            try {
                const placed = withBanner(result);
                const placement = placed ? "inside" : "outside";
                if (chatInputState.placement !== placement) {
                    chatInputState.placement = placement;
                    chatInputState.rootType = typeof (result as any)?.type === "string" ? (result as any).type : nameOf((result as any)?.type) ?? typeof (result as any)?.type;
                    emit();
                }
                return placed;
            } catch {
                return undefined;
            }
        });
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
