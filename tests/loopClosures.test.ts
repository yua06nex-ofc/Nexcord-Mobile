/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// ループの中で作った関数が、ループの変数を覚えていないかの検査（scripts/loopClosures.mjs）。
// Discord の Hermes は、ループの let・const を 1 回ごとに分けない。v0.0.41 まで、これで送信が輪になっていた。
// 最後に、Hermes と同じ扱い（let・const を var にしたもの）でパッチャーを動かし、輪にならないことを確かめる。

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";
import ts from "typescript";

import { checkBundle, checkPaths, findLoopClosures } from "../scripts/loopClosures.mjs";

const check = (text: string, name = "sample.ts") => findLoopClosures([{ name, text }]);

test("v0.0.41 までのパッチャーの形（ループの中の関数が、ループの頭と中の変数を覚える）を見つける", () => {
    const found = check(`
        function link(list: Array<(a: any[], next: Function) => any>, original: Function) {
            let call: Function = original;
            for (const hook of list) {
                const next = call;
                call = (...a: any[]) => hook(a, next);
            }
            return call;
        }
    `);
    assert.equal(found.length, 1);
    assert.equal(found[0].kind, "closure");
    assert.deepEqual([...found[0].names].sort(), ["hook", "next"]);
});

test("ループの外の関数で作るなら通す", () => {
    assert.deepEqual(check(`
        function linkOne(hook: Function, next: Function) { return (...a: any[]) => hook(a, next); }
        function link(list: Function[], original: Function) {
            let call = original;
            for (const hook of list) call = linkOne(hook, call);
            return call;
        }
    `), []);
});

test("その場で呼ぶ関数（map・filter などに直接渡す・すぐ呼ぶ）は通す", () => {
    assert.deepEqual(check(`
        function f(rows: number[][]) {
            const out: number[] = [];
            for (const row of rows) {
                const base = row[0];
                out.push(...row.map(x => x + base).filter(x => x > base));
                (() => out.push(base))();
            }
            return out;
        }
    `), []);
});

test("ループの外の変数だけを使う関数は通す", () => {
    assert.deepEqual(check(`
        function f(list: string[], cb: (s: string) => void) {
            const prefix = "a";
            for (const item of list) setTimeout(() => cb(prefix), 0);
        }
    `), []);
});

test("同じ名前の別の変数と取り違えない（関数の中で同じ名前を宣言していても、外の変数を使っていれば見つける）", () => {
    const own = check(`
        function f(list: string[]) {
            const out: Array<(key: string) => string> = [];
            for (const key of list) out.push((key: string) => key.toUpperCase());
            return out;
        }
    `);
    assert.deepEqual(own, []);
    const shadowed = check(`
        function f(list: string[]) {
            const out: Function[] = [];
            for (const key of list) {
                out.push(() => {
                    const inner = (key: number) => key + 1;
                    return key + inner(1);
                });
            }
            return out;
        }
    `);
    assert.equal(shadowed.length, 1);
    assert.deepEqual(shadowed[0].names, ["key"]);
});

test("for の頭・while・オブジェクトの get も見る", () => {
    const found = check(`
        function f(n: number, store: any, keys: string[]) {
            const fns: Function[] = [];
            for (let i = 0; i < n; i++) fns.push(() => i);
            let j = 0;
            while (j < n) { const k = j++; fns.push(() => k); }
            for (const key of keys) Object.defineProperty(store, key, { get() { return key; } });
            return fns;
        }
    `);
    assert.deepEqual(found.map(f => f.names.join(",")), ["i", "k", "key"]);
});

test("ループの中の、初期値のない let を見つける（ループの頭の let は除く）", () => {
    const found = check(`
        function f(list: number[]) {
            let total = 0;
            for (let i = 0; i < list.length; i++) {
                let hit: number | undefined;
                let ok = false;
                if (list[i] > 0) { hit = list[i]; ok = true; }
                if (ok && hit !== undefined) total += hit;
            }
            return total;
        }
    `);
    assert.equal(found.length, 1);
    assert.equal(found[0].kind, "uninitialized-let");
    assert.deepEqual(found[0].names, ["hit"]);
});

test("Nexcord のソースに、ループの変数を覚えた関数がない", () => {
    const found = checkPaths(["src/js"]);
    assert.deepEqual(found.map(f => `${f.file}:${f.line} ${f.names.join(",")}`), []);
});

test("組み立てた JS の検査：ソースの問題は止め、決めたライブラリの場所は通す", () => {
    const plain = [
        "(() => {",
        "  // node_modules/@noble/hashes/pbkdf2.js",
        "  async function p(n, eng) { for (let ti = 1; ti < n; ti++) { const Ti = ti; await run(() => { eng.rounds(2, Ti); }); } }",
        "  // src/js/api/patcher.ts",
        "  function link(list, call) { for (const hook of list) { const next = call; call = (...a) => hook(a, next); } return call; }",
        "})();"
    ].join("\n");
    const problems = checkBundle(plain, null);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /^src\/js\/api\/patcher\.ts/);

    const clean = plain.split("\n").filter(l => !/link\(|patcher/.test(l)).join("\n");
    assert.deepEqual(checkBundle(clean, null), []);
    // 縮めた方で増えていたら止める
    const minified = "(()=>{function a(l){let c;for(const h of l){const n=c;c=(...x)=>h(x,n)}return c}async function p(n,e){for(let t=1;t<n;t++){const T=t;await r(()=>{e.rounds(2,T)})}}})();";
    assert.equal(checkBundle(clean, minified).length > 0, true);
});

/** let・const を var にする（Hermes と同じく、ループの変数が 1 回ごとに分かれない JS にする） */
function asHermesScoping(code: string) {
    const toVar: ts.TransformerFactory<ts.SourceFile> = context => {
        const visit = (node: ts.Node): ts.Node => {
            if (ts.isVariableDeclarationList(node) && (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) {
                return ts.factory.createVariableDeclarationList(node.declarations.map(d => ts.visitNode(d, visit) as ts.VariableDeclaration), ts.NodeFlags.None);
            }
            return ts.visitEachChild(node, visit, context);
        };
        return source => ts.visitNode(source, visit) as ts.SourceFile;
    };
    return ts.transpileModule(code, {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.ESNext },
        transformers: { before: [toVar] }
    }).outputText;
}

test("Hermes と同じ変数の扱いでも、instead を 3 つ重ねたパッチが輪にならない", async () => {
    const bundled = await build({ entryPoints: ["src/js/api/patcher.ts"], bundle: true, format: "esm", target: "es2019", write: false, logLevel: "silent", define: { NEXCORD_VERSION: "\"test\"" } });
    const code = asHermesScoping(bundled.outputFiles[0].text);
    assert.doesNotMatch(code, /\b(let|const) [A-Za-z_$]/);
    const dir = mkdtempSync(join(tmpdir(), "nexcord-hermes-"));
    try {
        const file = join(dir, "patcher.mjs");
        writeFileSync(file, code);
        const patcher = await import(pathToFileURL(file).href) as typeof import("../src/js/api/patcher");
        const target = { send: (text: string) => `${text}!` };
        const unpatch = [
            patcher.instead(target, "send", (args, next) => `1(${next(...args)})`),
            patcher.instead(target, "send", (args, next) => `2(${next(...args)})`),
            patcher.instead(target, "send", (args, next) => `3(${next(...args)})`)
        ];
        assert.equal(target.send("a"), "3(2(1(a!)))");
        for (const off of unpatch) off();
        assert.equal(target.send("b"), "b!");
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
