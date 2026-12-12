/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Nexus Inc. NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Hermes には DOM がないので lib に dom を入れず、使うものだけ宣言する。
declare const console: Record<"info" | "warn" | "error" | "log", (...args: unknown[]) => void> | undefined;
