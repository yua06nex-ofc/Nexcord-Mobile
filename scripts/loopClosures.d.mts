/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// scripts/loopClosures.mjs の型（テストから使うため）

export interface LoopClosureFinding {
    file: string;
    line: number;
    kind: "closure" | "uninitialized-let";
    names: string[];
    text: string;
}

export const KNOWN_LIBRARY_SPOTS: { module: string; names: string[]; why: string; }[];
export function findLoopClosures(files: { name: string; text: string; }[]): LoopClosureFinding[];
export function formatLoopClosures(findings: LoopClosureFinding[]): string[];
export function checkBundle(plain: string, minified: string | null): string[];
export function checkPaths(paths: string[]): LoopClosureFinding[];
