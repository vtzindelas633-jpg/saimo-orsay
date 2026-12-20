/* global Common, FileSystem, curWidget */
(function (S) {
    'use strict';
    var widget, plugin, listener, keys, oldShow, registered = [];
    var storage, files, folder, bridge;
    var pending = [], prefix = 'saimo.orsay.';

    // Os códigos numéricos do teclado e do controle podem coincidir.
    // Em uma TV usamos exclusivamente a tabela fornecida pelo firmware.
    function keyMap(tv) {
        var names = {
            LEFT: 'left', RIGHT: 'right', UP: 'up', DOWN: 'down',
            ENTER: 'ok', PANEL_ENTER: 'ok', RETURN: 'back', PANEL_RETURN: 'back',
            EXIT: 'exit', PLAY: 'play', PAUSE: 'pause', STOP: 'stop', FF: 'ff',
            RW: 'rew', REWIND: 'rew', INFO: 'info', RED: 'red', GREEN: 'green',
            YELLOW: 'yellow', BLUE: 'blue'
        };
        var map = {}, code, i, name;
        if (!tv) {
            map = {
                37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok',
                8: 'back', 27: 'back', 80: 'play', 32: 'pause', 83: 'stop',
                221: 'ff', 219: 'rew', 73: 'info', 112: 'red', 113: 'green',
                114: 'yellow', 115: 'blue'
            };
            for (i = 0; i < 10; i++) {
                map[48 + i] = map[96 + i] = String(i);
            }
            return map;
        }
        for (i = 0; i < 10; i++) { names[i] = String(i); }
        for (name in names) {
            if (names.hasOwnProperty(name)) {
                code = tv['KEY_' + name];
                if (typeof code === 'number' && code >= 0) {
                    map[code] = names[name];
                }
            }
        }
        return map;
    }

    function focusRemote() {
        var anchor = document.getElementById('remote');
        if (anchor) { anchor.focus(); }
    }

    function keyDown(event) {
        event = event || window.event;
        var key = keys[event.keyCode || event.which];
        if (!key) { return; }
        if (widget && (key === 'back' || key === 'exit')) {
            try { widget.blockNavigation(event); } catch (ignore) {}
        }
        if (event.preventDefault) { event.preventDefault(); }
        else { event.returnValue = false; }
        listener(key);
        return false;
    }

    function screenSaver(enabled) {
        if (!plugin) { return; }
        try {
            if (enabled) { plugin.setOnScreenSaver(); }
            else { plugin.setOffScreenSaver(); }
        } catch (ignore) {}
    }

    function init(onKey) {
        var tv, code, volume, i;
        if (listener) { destroy(); }
        listener = onKey;
        try { widget = new Common.API.Widget(); } catch (ignoreWidget) {}
        try { plugin = new Common.API.Plugin(); } catch (ignorePlugin) {}
        try { tv = new Common.API.TVKeyValue(); } catch (ignoreKeys) {}
        keys = keyMap(tv);
        document.addEventListener('keydown', keyDown, true);
        oldShow = window.onShow;
        window.onShow = focusRemote;
        focusRemote();
        if (widget) {
            try { widget.sendReadyEvent(); } catch (ignoreReady) {}
        }
        if (tv && plugin) {
            for (code in keys) {
                if (keys.hasOwnProperty(code)) {
                    try {
                        plugin.registKey(Number(code));
                        registered.push(Number(code));
                    } catch (ignoreKey) {}
                }
            }
            volume = [tv.KEY_VOL_UP, tv.KEY_VOL_DOWN, tv.KEY_MUTE];
            for (i = 0; i < volume.length; i++) {
                if (typeof volume[i] === 'number') {
                    try { plugin.unregistKey(volume[i]); } catch (ignoreVolume) {}
                }
            }
        }
        screenSaver(true);
    }

    function exit() {
        if (!widget) { return; }
        try { widget.sendExitEvent(); }
        catch (noExit) {
            try { widget.sendReturnEvent(); } catch (ignore) {}
        }
    }

    function destroy() {
        while (pending.length) { pending[0](); }
        if (!listener) { return; }
        document.removeEventListener('keydown', keyDown, true);
        if (window.onShow === focusRemote) { window.onShow = oldShow; }
        while (registered.length) {
            try { plugin.unregistKey(registered.pop()); } catch (ignore) {}
        }
        screenSaver(true);
        listener = plugin = widget = oldShow = keys = null;
    }

    // Um único backend por execução. Falta de cota ao gravar não deve
    // alternar silenciosamente para outra cópia dos dados do usuário.
    function openStorage() {
        var probe = prefix + '$probe';
        if (storage !== undefined) { return; }
        try {
            storage = window.localStorage;
            storage.setItem(probe, '1');
            storage.removeItem(probe);
            return;
        } catch (unavailable) {
            if (storage) {
                try {
                    if (storage.length > 0) { return; }
                } catch (inaccessible) {}
            }
            storage = null;
        }
        try {
            folder = curWidget.id;
            files = new FileSystem();
            if (!files.isValidCommonPath(folder)) { files.createCommonDir(folder); }
        } catch (noDisk) { files = null; }
    }

    function access(key, op, value) {
        var file, path, data;
        if (!/^[A-Za-z0-9_.-]{1,100}$/.test(key)) { return null; }
        openStorage();
        if (storage) {
            if (op === 'r') { return storage.getItem(prefix + key); }
            if (op === 'w') { storage.setItem(prefix + key, value); }
            else { storage.removeItem(prefix + key); }
            return true;
        }
        if (!files) { return null; }
        path = folder + '/' + prefix + key + '.json';
        if (op === 'delete') { return files.deleteCommonFile(path) !== false; }
        file = files.openCommonFile(path, op);
        if (!file) { return null; }
        try {
            data = op === 'r' ? file.readAll() : file.writeLine(value) !== false;
        } finally {
            files.closeCommonFile(file);
        }
        return data;
    }

    function load(key, fallback) {
        var data;
        try {
            data = access(key, 'r');
            if (typeof data === 'string') { return JSON.parse(data); }
        } catch (ignore) {}
        return fallback;
    }

    function save(key, value) {
        var json;
        if (key === 'bridge' && value !== '' && !validBridge(value)) { return false; }
        try {
            json = JSON.stringify(value);
            if (typeof json !== 'string' || !access(key, 'w', json)) { return false; }
            if (key === 'bridge') { bridge = value; }
            return true;
        } catch (ignore) { return false; }
    }

    function remove(key) {
        try {
            if (!access(key, 'delete')) { return false; }
            if (key === 'bridge') { bridge = ''; }
            return true;
        } catch (ignore) { return false; }
    }

    function validBridge(base) {
        var match = /^http:\/\/(10|172|192)\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2}):([1-9]\d{3,4})\/[\w-]{12,128}$/.exec(base);
        return typeof base === 'string' && !!match && match[2] <= 255 && match[3] <= 255 &&
            match[4] <= 255 && match[5] >= 1024 && match[5] <= 65535 && (match[1] === '10' ||
            (match[1] === '172' && match[2] >= 16 && match[2] <= 31) ||
            (match[1] === '192' && match[2] === '168'));
    }

    function validUrl(url) {
        return typeof url === 'string' && /^https?:\/\/[^\s/?#@\\]+(?:[/?#]|$)/i.test(url) &&
            !/[\x00-\x1f\\\x7f]/.test(url);
    }

    function media(url) {
        var ext;
        if (!validUrl(url)) { return ''; }
        if (bridge === undefined) { bridge = load('bridge', ''); }
        if (!bridge) { return url; }
        if (!validBridge(bridge)) { return ''; }
        if (url === bridge + '/test.mp4') { return url; }
        if (url.indexOf(bridge + '/') === 0 &&
                /^\/fetch(?:\.(?:ts|mp4|m3u8|jpg|jpeg|png|gif))?\?url=/.test(url.slice(bridge.length))) {
            return url;
        }
        // Alguns players classificam pelo sufixo do caminho, sem a query.
        ext = /\.(m3u8|mp4|ts|jpg|jpeg|png|gif)$/i.exec(url.split(/[?#]/, 1)[0]);
        try {
            return bridge + '/fetch' + (ext ? ext[0].toLowerCase() : '') +
                '?url=' + encodeURIComponent(url);
        }
        catch (invalidEncoding) { return ''; }
    }

    // Confere UTF-8 apenas se o limite puder ser ultrapassado. Em alguns
    // firmwares não há progress nem Content-Length em respostas chunked.
    function tooLarge(text, max) {
        var size = text.length, i, c;
        if (size > max) { return true; }
        if (size * 3 <= max) { return false; }
        for (i = 0; i < text.length; i++) {
            c = text.charCodeAt(i);
            if (c > 127) {
                if (c >= 55296 && c <= 56319 && (text.charCodeAt(i + 1) & 64512) === 56320) {
                    i++;
                    size += 2;
                } else { size += c > 2047 ? 2 : 1; }
            }
            if (size > max) { return true; }
        }
        return false;
    }

    function get(url, callback, options) {
        var xhr, timer, max, target, done = false;
        var networkError = 'Sem conexão com a fonte. Confira a rede, o endereço ou o Bridge.';
        var oversize = 'Resposta grande demais para a TV. Divida ou filtre a fonte.';
        options = options || {};
        max = options.maxBytes || 4194304;

        function finish(error, data, abort, silent) {
            var i, notify = callback;
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            for (i = pending.length - 1; i >= 0; i--) {
                if (pending[i] === cancel) { pending.splice(i, 1); break; }
            }
            if (xhr) {
                xhr.onreadystatechange = xhr.onprogress = xhr.onerror = null;
                if (abort) { try { xhr.abort(); } catch (ignore) {} }
            }
            xhr = callback = null;
            if (!silent) { notify(error, data); }
        }

        function cancel() { finish(null, '', true, true); }

        function receive() {
            var code, body, length;
            if (done) { return; }
            if (xhr.readyState === 2) {
                try { length = Number(xhr.getResponseHeader('Content-Length')); }
                catch (ignoreLength) {}
                if (length > max) { finish(oversize, '', true); }
                return;
            }
            if (xhr.readyState !== 4) { return; }
            try {
                code = xhr.status;
                if (code >= 200 && code < 300) { body = xhr.responseText; }
            } catch (ignoreStatus) {}
            if (typeof body !== 'string') {
                finish(code === 403 ? 'Acesso recusado (HTTP 403). Confira a autorização e os hosts do Bridge.' :
                    code === 502 ? 'Bridge ou origem indisponível (HTTP 502). Confira o diagnóstico no celular.' :
                    code ? 'A fonte respondeu com HTTP ' + code + '.' : networkError, '');
            } else if (tooLarge(body, max)) { finish(oversize, ''); }
            else { finish(null, body); }
        }

        pending.push(cancel);
        target = options.direct ? url : media(url);
        if (!validUrl(target)) {
            timer = setTimeout(function () { finish('Endereço HTTP ou HTTPS inválido.', ''); }, 0);
            return cancel;
        }
        try {
            xhr = new XMLHttpRequest();
            xhr.open('GET', target, true);
            xhr.onreadystatechange = receive;
            xhr.onprogress = function (event) {
                if (event && event.loaded > max) { finish(oversize, '', true); }
            };
            xhr.onerror = function () { finish(networkError, ''); };
            timer = setTimeout(function () {
                finish('Tempo esgotado ao consultar a fonte.', '', true);
            }, options.timeout || 15000);
            xhr.send(null);
        } catch (failed) {
            if (done) { throw failed; }
            clearTimeout(timer);
            timer = setTimeout(function () { finish(networkError, '', true); }, 0);
        }
        return cancel;
    }

    S.core = {
        init: init, exit: exit, destroy: destroy, screenSaver: screenSaver,
        load: load, save: save, remove: remove, get: get, media: media,
        validBridge: validBridge, validUrl: validUrl
    };
}(window.Saimo = window.Saimo || {}));
