/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord のアプリ全体（React Native のルート）の横に、Nexcord の画面を置く場所を作る。
// AppRegistry.registerComponent に渡されるルートを包み、Modal で全画面のパネルを出す。
// Nexcord の画面で例外が出ても Discord を巻き込まないよう、必ずエラー境界で囲む。

import { log } from "../logger";
import { nameOf } from "../metro";
import { Fragment, getReact, getReactNative, h } from "./react";
import { SettingsPanel } from "./SettingsPanel";
import { installPhotoStandIn, ThemeBackground } from "./ThemeBackground";
import { ToastHost } from "./toast";

let open = false;
/** プラグインが Discord の画面の上に重ねる部品（Mirei AI のチャット欄のボタンなど） */
const layers = new Map<string, () => unknown>();

/** Discord の画面の上に部品を重ねる。外すための関数を返す */
export function addOverlayLayer(name: string, Component: () => unknown) {
    layers.set(name, Component);
    emit();
    return () => {
        if (layers.get(name) !== Component) return;
        layers.delete(name);
        emit();
    };
}
let mounted = 0;
const listeners = new Set<() => void>();

function emit() {
    for (const listener of listeners) {
        try { listener(); } catch { }
    }
}

export function openSettings() {
    if (!mounted) {
        log("warn", "Nexcord の画面がまだ組み込まれていないため、設定を開けません");
        return false;
    }
    open = true;
    emit();
    return true;
}

export function closeSettings() {
    open = false;
    emit();
}

export function overlayState() {
    return { mounted, wrapped: wrappedRoots.length ? wrappedRoots.join(", ") : "なし" };
}

let Boundary: any;

/** 子で例外が出たら何も描かないエラー境界 */
export function getBoundary() {
    if (Boundary) return Boundary;
    const React = getReact() as any;
    Boundary = class NexcordErrorBoundary extends React.Component {
        constructor(props: unknown) {
            super(props);
            this.state = { error: null };
        }
        static getDerivedStateFromError(error: unknown) {
            return { error };
        }
        componentDidCatch(error: unknown) {
            log("error", "Nexcord の画面でエラーが起きました", error);
        }
        render() {
            return this.state.error ? null : this.props.children;
        }
    };
    return Boundary;
}

function NexcordOverlay() {
    const React = getReact();
    const [, rerender] = React.useReducer((n: number) => n + 1, 0);
    React.useEffect(() => {
        const listener = () => rerender();
        listeners.add(listener);
        mounted++;
        return () => {
            listeners.delete(listener);
            mounted--;
        };
    }, []);

    const { Modal } = getReactNative();
    const Boundary = getBoundary();
    return h(Fragment, null,
        ...[...layers].map(([name, Layer]) => h(Boundary, { key: name }, h(Layer, null))),
        h(Boundary, { key: "toast" }, h(ToastHost, null)),
        <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeSettings}>
            {open ? <SettingsPanel onClose={closeSettings} /> : null}
        </Modal>
    );
}

const wrappedRoots: string[] = [];

/** ルートのコンポーネントを包む。React が見つからなければ包まずに返す */
export function wrapRoot(appKey: string, Root: unknown) {
    try {
        getReact();
        getBoundary();
    } catch (err) {
        log("warn", `${appKey} を包めませんでした`, err);
        return Root;
    }
    // テーマの背景の画像は Discord の画面の後ろ（先に描く）、Nexcord の画面は前に置く。
    // 写真のときは、Discord のグラデーションの部品の代わりにも写真を描く（画面の中の不透明な層の上に出すため）
    installPhotoStandIn();
    const Wrapped = (props: Record<string, unknown>) => h(Fragment, null,
        h(getBoundary(), null, h(ThemeBackground, null)),
        h(Root, props),
        h(getBoundary(), null, <NexcordOverlay />)
    );
    (Wrapped as { displayName?: string; }).displayName = `Nexcord(${nameOf(Root) ?? appKey})`;
    wrappedRoots.push(appKey);
    return Wrapped;
}

/** AppRegistry.registerComponent に渡されるルートを包むように差し替える */
export function patchAppRegistry(AppRegistry: { registerComponent: (...args: any[]) => unknown; }, before: (target: any, method: string, hook: (args: any[]) => any[] | void) => unknown) {
    before(AppRegistry, "registerComponent", args => {
        const [appKey, provider] = args;
        if (typeof provider !== "function") return;
        return [appKey, () => wrapRoot(String(appKey), provider()), ...args.slice(2)];
    });
}
