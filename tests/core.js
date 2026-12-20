'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('app/js/core.js', 'utf8');

function createRuntime(overrides) {
    const calls = [], requests = [], timers = new Set();
    const document = {
        addEventListener(type, cb) {
            assert.equal(type, 'keydown');
            assert(!this.listener);
            this.listener = cb;
        },
        removeEventListener(type, cb) {
            assert.equal(cb, this.listener);
            delete this.listener;
        },
        getElementById(id) {
            assert.equal(id, 'remote');
            return { focus: () => calls.push('focus') };
        }
    };
    const window = overrides && overrides.window || {
        localStorage: {
            values: {},
            getItem(k) { return this.values[k]; },
            setItem(k, v) { this.values[k] = v; },
            removeItem(k) { delete this.values[k]; }
        }
    };
    class XMLHttpRequest {
        constructor() { requests.push(this); }
        open(verb, url, async) { assert.equal(verb, 'GET'); assert(async); this.url = url; }
        send() {}
        abort() { this.aborted = true; if (this.onerror) this.onerror(); }
        reply(status, body) {
            this.status = status;
            this.responseText = body;
            this.readyState = 4;
            if (this.onreadystatechange) this.onreadystatechange();
        }
    }
    vm.runInNewContext(source, Object.assign({
        window, document, XMLHttpRequest,
        setTimeout(cb) { timers.add(cb); return cb; },
        clearTimeout(cb) { timers.delete(cb); }
    }, overrides));
    return { core: window.Saimo.core, calls, requests, timers, document, window };
}

{
    const keys = [], released = [], registered = [], screen = [];
    let blocked = 0, ready = 0, exited = 0;
    const {core, document, calls, window} = createRuntime({Common: {API: {
        TVKeyValue: class {
            constructor() {
                Object.assign(this, {KEY_ENTER: 29443, KEY_RETURN: 88, KEY_8: 13,
                    KEY_RW: 69, KEY_MUTE: 27, KEY_VOL_UP: 7, KEY_VOL_DOWN: 11});
            }
        },
        Widget: class {
            sendReadyEvent() { ready++; }
            blockNavigation() { blocked++; }
            sendExitEvent() { exited++; }
        },
        Plugin: class {
            registKey(code) { registered.push(code); }
            unregistKey(code) { released.push(code); }
            setOnScreenSaver() { screen.push(true); }
            setOffScreenSaver() { screen.push(false); }
        }
    }}});
    core.init(k => keys.push(k));
    assert.equal(ready, 1);
    window.onShow();
    assert.deepEqual(calls, ['focus', 'focus']);
    for (const keyCode of [29443, 88, 13, 69, 27]) document.listener({keyCode});
    assert.deepEqual(keys, ['ok', 'back', '8', 'rew']);
    assert.equal(blocked, 1);
    assert(!registered.includes(27));
    assert.deepEqual(released, [7, 11, 27]);
    core.screenSaver(false);
    core.exit();
    assert.equal(exited, 1);
    core.destroy();
    core.destroy();
    assert.deepEqual(screen, [true, false, true]);
    assert.deepEqual(released.slice(3), registered.reverse());
    assert.equal(document.listener, undefined);
}

{
    const {core, document, window} = createRuntime();
    const keys = [];
    core.init(k => keys.push(k));
    for (const keyCode of [37, 13, 27, 114]) document.listener({keyCode});
    assert.deepEqual(keys, ['left', 'ok', 'back', 'yellow']);
    assert(core.save('list', ['ação']));
    assert.equal(core.load('list')[0], 'ação');
    window.localStorage.setItem = () => { throw new Error('quota'); };
    assert.equal(core.save('list', []), false);
    assert.equal(core.load('list')[0], 'ação');
    assert(core.remove('list'));
    assert.equal(core.load('list', 'empty'), 'empty');
    core.destroy();
}

{
    const files = {}, window = {};
    let closed = 0;
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('unavailable'); } });
    class FileSystem {
        isValidCommonPath() { return false; }
        createCommonDir(id) { assert.equal(id, 'Saimo'); }
        openCommonFile(path, mode) {
            if (mode === 'r' && !(path in files)) return null;
            return { readAll: () => files[path], writeLine: value => { files[path] = value; } };
        }
        closeCommonFile() { closed++; }
        deleteCommonFile(path) { delete files[path]; }
    }
    const {core} = createRuntime({window, FileSystem, curWidget: {id: 'Saimo'}});
    assert(!core.save('../escape', []));
    assert(core.save('prefs', {ok: true}));
    assert.equal(core.load('prefs').ok, true);
    assert.equal(closed, 2);
    assert(core.remove('prefs'));
    assert.equal(core.load('prefs', null), null);
}

{
    const {core, requests, timers} = createRuntime();
    const base = 'http://192.168.1.4:8123/abcdef0123456789';
    const url = 'https://example.org/a.m3u8?id=4&n=5';
    assert(core.validBridge(base));
    assert(!core.validBridge('http://172.32.0.1:8080/abcdef0123456789'));
    assert(!core.validBridge('http://10.0.0.1:65536/abcdef0123456789'));
    assert(!core.validUrl('javascript:alert(1)'));
    assert(!core.validUrl('http://user:password@example.org/'));
    assert.equal(core.media(url), url);
    assert(core.save('bridge', base));
    const target = base + '/fetch.m3u8?url=' + encodeURIComponent(url);
    assert.equal(core.media(url), target);
    assert.equal(core.media(target), target);
    assert.equal(core.media(base + '/test.mp4'), base + '/test.mp4');
    const image = 'https://example.org/art.png';
    assert.equal(core.media(image), base + '/fetch.png?url=' + encodeURIComponent(image));
    const results = [];
    const record = (error, body) => results.push(error || body);
    core.get(url, record);
    assert.equal(requests[0].url, target);
    requests[0].reply(200, 'ok');
    requests[0].reply(500, '');
    core.get(url, record, {direct: true});
    assert.equal(requests[1].url, url);
    requests[1].reply(403, 'private');
    core.get(url, record, {maxBytes: 3});
    requests[2].reply(200, 'áá');
    core.get(url, record, {maxBytes: 10});
    requests[3].onprogress({loaded: 20});
    assert(requests[3].aborted);
    const cancel = core.get(url, record);
    cancel();
    cancel();
    assert(requests[4].aborted);
    core.get(url, record);
    assert.equal(timers.size, 1);
    [...timers][0]();
    assert(requests[5].aborted);
    core.get(url, record);
    core.get('file:///tmp/file', record);
    core.destroy();
    assert(requests[6].aborted);
    assert.equal(timers.size, 0);
    assert.equal(results.length, 5);
    assert.equal(results[0], 'ok');
    assert.match(results[1], /HTTP 403/);
    assert.match(results[2], /grande/);
    assert.match(results[3], /grande/);
    assert.match(results[4], /Tempo/);
}
console.log('Core: ciclo do widget, controle, armazenamento, Bridge, XHR e cancelamento OK');
