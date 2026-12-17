/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Hermes には DOM がないので lib に dom を入れず、使うものだけ宣言する。
declare const console: Record<"info" | "warn" | "error" | "log", (...args: unknown[]) => void> | undefined;

// 画面は Discord 自身の React で描く（ui/react.ts の h）。型は緩くしておく
declare namespace JSX {
    type Element = any;
    interface IntrinsicElements { [name: string]: any; }
    interface ElementChildrenAttribute { children: {}; }
    interface IntrinsicAttributes { key?: string | number; }
}
