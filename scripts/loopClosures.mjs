/*
 * Nexcord Mobile, the iOS version of Nexcord
 * Copyright (c) 2026 Axiethic Ltd NEX
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// ループの中で作った関数が、ループの 1 回ごとの変数（let・const）を覚えていないかを調べる。
//
// Discord の iOS 版の Hermes は、外から読み込んだ JS（nexcord.js）の let・const を、ループの 1 回ごとに
// 分けて扱わない（関数全体で 1 つの変数になる）。ループの中で作った関数があとで呼ばれると、どれも
// 最後の回の値を見る。v0.0.41 の実機では、パッチャーがループの中で作った「次へ」の関数がみな同じものを指し、
// 送信の関数の中で Translate のパッチが自分を呼び続けて、送信できなかった。
// Node（テスト）では正しく動くのでテストでは見つからない。この検査で同じ形を見つけて止める。
// 組み立て（scripts/build.mjs）でも、できた nexcord.js（入れたライブラリも含む）にかける。
//
// 見つけるもの：
// - ループ（for・for-of・for-in・while・do）の中で作った関数（アロー関数・function・メソッド・get・set）が、
//   そのループの 1 回ごとの変数（ループの頭の let・const と、ループの中で宣言した let・const・catch の変数）を使っている。
//   どの変数を指しているかは TypeScript の名前解決で確かめる（同じ名前の別の変数とは区別する）。
//   その場で呼ばれて終わる関数（配列の map・filter などに直接渡したもの、すぐ呼ぶ関数）は害がないので除く。
// - ループの中の、初期値のない let（Hermes では前の回の値が残るおそれがある）
//
// 使い方：node scripts/loopClosures.mjs [ファイルかフォルダ ...]（省略すると src/js）

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

/** その場で呼ばれて終わる（関数を覚えておかない）配列・文字列のメソッド。縮めた JS でも名前が残る */
const SYNC_METHODS = new Set(["map", "filter", "some", "every", "find", "findIndex", "findLast", "findLastIndex", "forEach", "reduce", "reduceRight", "sort", "flatMap", "replace", "replaceAll"]);

/** @param {ts.Node} node */
function isFunctionLike(node) {
    return ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)
        || ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)
        || ts.isConstructorDeclaration(node);
}

/** @param {ts.Node} node */
function isLoop(node) {
    return ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node);
}

/** @param {ts.VariableDeclarationList} list */
function isBlockScoped(list) {
    return (list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0;
}

/**
 * 名前を宣言している節（VariableDeclaration・BindingElement）を集める
 * @param {ts.BindingName} name
 * @param {Set<ts.Node>} out
 */
function declarationNodes(name, out) {
    if (ts.isIdentifier(name)) out.add(name.parent);
    else for (const el of name.elements) if (!ts.isOmittedExpression(el)) declarationNodes(el.name, out);
}

/**
 * ループの 1 回ごとの変数を宣言している節（入れ子の関数の中は見ない）
 * @param {ts.IterationStatement} loop
 */
function loopDeclarations(loop) {
    /** @type {Set<ts.Node>} */
    const out = new Set();
    if ((ts.isForStatement(loop) || ts.isForOfStatement(loop) || ts.isForInStatement(loop)) && loop.initializer && ts.isVariableDeclarationList(loop.initializer) && isBlockScoped(loop.initializer)) {
        for (const d of loop.initializer.declarations) declarationNodes(d.name, out);
    }
    /** @param {ts.Node} node */
    const walk = node => {
        if (isFunctionLike(node) || ts.isClassLike(node)) return;
        if (ts.isVariableDeclarationList(node) && isBlockScoped(node)) for (const d of node.declarations) declarationNodes(d.name, out);
        if (ts.isCatchClause(node) && node.variableDeclaration) declarationNodes(node.variableDeclaration.name, out);
        ts.forEachChild(node, walk);
    };
    walk(loop.statement);
    return out;
}

/**
 * その場で呼ばれて終わる関数か（配列の map などに直接渡した・すぐ呼ぶ）
 * @param {ts.Node} fn
 */
function isCalledRightAway(fn) {
    let node = fn;
    while (node.parent && ts.isParenthesizedExpression(node.parent)) node = node.parent;
    const parent = node.parent;
    if (!parent || !ts.isCallExpression(parent)) return false;
    if (parent.expression === node) return true;
    const callee = parent.expression;
    return parent.arguments.includes(/** @type {ts.Expression} */(node)) && ts.isPropertyAccessExpression(callee) && SYNC_METHODS.has(callee.name.text);
}

/**
 * @param {{ name: string; text: string; }[]} files
 * @returns {{ file: string; line: number; kind: "closure" | "uninitialized-let"; names: string[]; text: string; }[]}
 */
export function findLoopClosures(files) {
    /** @type {ts.CompilerOptions} */
    const options = { allowJs: true, noEmit: true, noLib: true, noResolve: true, types: [], target: ts.ScriptTarget.Latest, jsx: ts.JsxEmit.Preserve };
    const host = ts.createCompilerHost(options, true);
    /** @type {Map<string, ts.SourceFile>} */
    const sources = new Map();
    for (const f of files) {
        const name = ts.sys.useCaseSensitiveFileNames ? resolve(f.name) : resolve(f.name).toLowerCase();
        const kind = /\.tsx$/i.test(f.name) ? ts.ScriptKind.TSX : /\.ts$/i.test(f.name) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
        sources.set(name.replace(/\\/g, "/"), ts.createSourceFile(f.name, f.text, ts.ScriptTarget.Latest, true, kind));
    }
    /** @param {string} name */
    const key = name => (ts.sys.useCaseSensitiveFileNames ? resolve(name) : resolve(name).toLowerCase()).replace(/\\/g, "/");
    host.getSourceFile = name => sources.get(key(name));
    host.fileExists = name => sources.has(key(name));
    host.readFile = name => sources.get(key(name))?.text;
    const program = ts.createProgram({ rootNames: files.map(f => f.name), options, host });
    const checker = program.getTypeChecker();

    /** @type {ReturnType<typeof findLoopClosures>} */
    const findings = [];
    for (const f of files) {
        const source = program.getSourceFile(f.name);
        if (!source) continue;
        /** @param {ts.Node} node */
        const where = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        /** @param {ts.Node} node */
        const snippet = node => node.getText(source).replace(/\s+/g, " ").slice(0, 120);

        /**
         * 関数の中で、ループの 1 回ごとの変数を指している名前
         * @param {ts.Node} fn
         * @param {Set<ts.Node>[]} loops
         */
        const capturedNames = (fn, loops) => {
            /** @type {Set<string>} */
            const hits = new Set();
            /** @param {ts.Node} node */
            const walk = node => {
                if (ts.isIdentifier(node)) {
                    const symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
                        ? checker.getShorthandAssignmentValueSymbol(node.parent)
                        : checker.getSymbolAtLocation(node);
                    for (const decl of symbol?.declarations ?? []) {
                        if (loops.some(set => set.has(decl))) hits.add(node.text);
                    }
                }
                ts.forEachChild(node, walk);
            };
            walk(fn);
            return [...hits];
        };

        /**
         * @param {ts.Node} node
         * @param {Set<ts.Node>[]} loops いまの関数の中で、外側から順に、そのループの 1 回ごとの変数
         */
        const visit = (node, loops) => {
            if (isFunctionLike(node)) {
                if (loops.length && !isCalledRightAway(node)) {
                    const names = capturedNames(node, loops);
                    if (names.length) findings.push({ file: f.name, line: where(node), kind: "closure", names, text: snippet(node) });
                }
                // 関数の中は、新しい関数として見る（関数の中のループの変数は、呼ばれるたびに新しい）
                ts.forEachChild(node, child => visit(child, []));
                return;
            }
            if (isLoop(node)) {
                const decls = loopDeclarations(node);
                const inner = decls.size ? [...loops, decls] : loops;
                ts.forEachChild(node, child => visit(child, child === node.statement ? inner : loops));
                return;
            }
            if (loops.length && ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) && !(node.parent && (ts.isForStatement(node.parent) || ts.isForOfStatement(node.parent) || ts.isForInStatement(node.parent)))) {
                for (const d of node.declarations) {
                    if (d.initializer) continue;
                    /** @type {Set<ts.Node>} */
                    const decls = new Set();
                    declarationNodes(d.name, decls);
                    findings.push({ file: f.name, line: where(d), kind: "uninitialized-let", names: [...decls].map(n => /** @type {any} */(n).name?.getText(source) ?? "?"), text: snippet(node) });
                }
            }
            ts.forEachChild(node, child => visit(child, loops));
        };
        visit(source, []);
    }
    return findings;
}

/**
 * 見つけたものを 1 件 1 行にする
 * @param {ReturnType<typeof findLoopClosures>} findings
 */
export function formatLoopClosures(findings) {
    return findings.map(f => `${f.file}:${f.line} ${f.kind === "closure" ? "ループの変数を覚えた関数" : "初期値のない let"}（${f.names.join(", ")}）: ${f.text}`);
}

/**
 * 組み立てた nexcord.js に入っているライブラリの中で見つかるが、害のないもの。
 * ライブラリは直せないので、場所と名前を決めて通す（ここにないものが見つかったら組み立てを止める）
 */
export const KNOWN_LIBRARY_SPOTS = [
    { module: "node_modules/@noble/ciphers/aes.js", names: ["t1i", "t2i", "t3i"], why: "初期値のない let だが、毎回、使う前に両方の枝で入れている" },
    { module: "node_modules/@noble/hashes/pbkdf2.js", names: ["Ti"], why: "作った関数は await で待っていて、その回のうちに使い終わる" }
];

/**
 * 縮めずに組み立てた JS の、各行がどのファイルから来たか（esbuild が入れる「// パス」の行で分かる）
 * @param {string} text
 */
function moduleStarts(text) {
    /** @type {{ line: number; module: string; }[]} */
    const starts = [];
    text.split("\n").forEach((line, i) => {
        const m = /^\s*\/\/ ((?:src|node_modules)\/\S+\.(?:[cm]?[jt]sx?))\s*$/.exec(line);
        if (m) starts.push({ line: i + 1, module: m[1] });
    });
    return starts;
}

/**
 * 組み立てた nexcord.js を調べる。問題がなければ空の配列
 * @param {string} plain 縮めずに組み立てたもの（どのファイルから来たかを見るため）
 * @param {string | null} minified 実際に配る、縮めたもの（なければ null）
 */
export function checkBundle(plain, minified) {
    /** @type {string[]} */
    const problems = [];
    const starts = moduleStarts(plain);
    const found = findLoopClosures([{ name: "nexcord.plain.js", text: plain }]);
    for (const f of found) {
        let module = "?";
        for (const s of starts) if (s.line <= f.line) module = s.module;
        const known = KNOWN_LIBRARY_SPOTS.some(k => k.module === module && f.names.every(n => k.names.includes(n)));
        if (!known) problems.push(`${module}（組み立てた JS の ${f.line} 行目） ${formatLoopClosures([f])[0].replace(/^\S+ /, "")}`);
    }
    if (minified != null) {
        const min = findLoopClosures([{ name: "nexcord.min.js", text: minified }]);
        if (min.length > found.length) {
            problems.push(`縮めた JS で ${min.length - found.length} か所増えました（縮める処理が形を変えたおそれがあります）`);
            for (const line of formatLoopClosures(min)) problems.push(`  ${line.slice(0, 200)}`);
        }
    }
    return problems;
}

/** @param {string} path */
function listFiles(path) {
    if (statSync(path).isDirectory()) return readdirSync(path).flatMap(name => listFiles(join(path, name)));
    return /\.(ts|tsx|js|mjs)$/.test(path) && !/\.d\.ts$/.test(path) ? [path] : [];
}

/** @param {string[]} paths */
export function checkPaths(paths) {
    return findLoopClosures(paths.flatMap(listFiles).map(name => ({ name, text: readFileSync(name, "utf8") })));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const targets = process.argv.slice(2);
    const findings = checkPaths(targets.length ? targets : ["src/js"]);
    for (const line of formatLoopClosures(findings)) console.log(line);
    console.log(findings.length ? `ループの変数を覚えた関数などが ${findings.length} か所あります` : "OK（ループの変数を覚えた関数はありません）");
    process.exitCode = findings.length ? 1 : 0;
}
