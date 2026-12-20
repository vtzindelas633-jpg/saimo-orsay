// Run on the build host only. The widget has no Node dependencies.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const acorn = require('acorn');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..', 'app');
const unsupported = new Set([
    'Promise', 'fetch', 'URLSearchParams', 'WebAssembly', 'MediaSource',
    'RTCPeerConnection', 'WeakMap', 'WeakSet', 'Set', 'Map', 'Symbol',
    'BigInt', 'Proxy', 'Reflect', 'AbortController', 'IntersectionObserver',
    'tizen', 'webapis', 'android', 'Android', 'avplay', 'WebSocket',
    'includes', 'endsWith', 'startsWith', 'padStart', 'padEnd', 'flatMap',
    'findIndex', 'replaceAll', 'globalThis', 'eval', 'Function'
]);

function checkJS(source, file) {
    const tree = acorn.parse(source, {ecmaVersion: 5, sourceFile: file, locations: true});
    function inspect(node, parent) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(child => inspect(child, parent));
        if (node.type === 'BlockStatement' && !/^Function/.test(parent.type)) {
            assert(!node.body.some(child => child.type === 'FunctionDeclaration'),
                file + ':' + node.loc.start.line + ' — função declarada em bloco fora do padrão ES5');
        }
        if (node.type === 'Identifier' && unsupported.has(node.name)) {
            throw new Error(file + ':' + node.loc.start.line + ' — API incompatível: ' + node.name);
        }
        if (node.type === 'MemberExpression' && node.object.type === 'Identifier') {
            const name = node.object.name + '.' + node.property.name;
            assert(!/^(Array\.(from|of)|Object\.(assign|entries|values|fromEntries)|Number\.is(Finite|NaN|Integer))$/.test(name),
                file + ':' + node.loc.start.line + ' — API incompatível: ' + name);
        }
        Object.keys(node).forEach(k => { if (k !== 'loc') inspect(node[k], node); });
    }
    inspect(tree);
}
function asset(name) {
    assert(/^[\w./-]+$/.test(name) && !name.startsWith('/') && !name.includes('..'), name);
    assert(fs.statSync(path.join(root, name)).isFile(), 'Recurso ausente: ' + name);
}
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(m => m[1]);
assert.deepEqual(scripts.filter(s => !s.startsWith('$MANAGER_WIDGET/')),
    ['js/core.js', 'js/catalog.js', 'js/player.js', 'js/ui.js', 'js/main.js']);
assert(!/<script\b[^>]*>\s*[^\s<]/i.test(html), 'Script embutido fora da validação ES5');
for (const [, name] of html.matchAll(/<(?:script|img|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/ig)) {
    if (!/^\$MANAGER_WIDGET\/Common\/API\/\w+\.js$/.test(name)) asset(name);
}
for (const [, code] of html.matchAll(/\bon\w+=["']([^"']+)["']/ig)) checkJS(code, 'index.html');
assert(html.includes('SAMSUNG-INFOLINK-PLAYER') || html.includes('SAMSUNG-INFOLINK-SEF'));
for (const name of fs.readdirSync(root, {recursive: true})) {
    const full = path.join(root, name);
    assert(!fs.lstatSync(full).isSymbolicLink(), name);
    if (/\.js$/.test(name)) checkJS(fs.readFileSync(full, 'utf8'), name);
    if (/\.css$/.test(name)) {
        const css = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        assert(!/\b(?:var|clamp)\(|display\s*:\s*(?:grid|flex)\b|@import/.test(css), name);
        for (const [, ref] of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g))
            asset(path.posix.normalize(path.posix.join(path.posix.dirname(name), ref)));
    }
}
console.log('ES5 (Acorn), APIs e recursos locais OK');
