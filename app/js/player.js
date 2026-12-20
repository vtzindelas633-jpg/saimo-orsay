// Saimo Legacy Player. Usa o plano de vídeo do plugin Infolink do Orsay.
(function (S) {
    'use strict';
    var active, serial = 0, handlers = {}, noPlayer = 'Player Samsung Orsay indisponível neste aparelho.';

    // Métodos dos objetos nativos podem não possuir Function.prototype.apply.
    function call(p, method, a, b, c, d) {
        try {
            if (!p || !p[method]) { return false; }
            switch (arguments.length) {
            case 2: return p[method]();
            case 3: return p[method](a);
            case 4: return p[method](a, b);
            default: return p[method](a, b, c, d);
            }
        } catch (unsupported) { return false; }
    }
    function accepted(result) { return result !== false && result !== 0 && !(result < 0); }
    function now() { return +new Date(); }
    function publish(s, status) {
        var copy = {}, key;
        if (s !== active) { return; }
        if (status) { s.state.status = status; }
        // O OSD compara dois estados sucessivos antes de redesenhar controles.
        for (key in s.state) {
            if (Object.prototype.hasOwnProperty.call(s.state, key)) { copy[key] = s.state[key]; }
        }
        s.callback('state', copy);
    }
    function release(s) {
        var key, entry = handlers[s.slot];
        clearInterval(s.watch);
        clearTimeout(s.retryTimer);
        if (!entry) { return; }
        delete handlers[s.slot];
        for (key in entry) {
            if (Object.prototype.hasOwnProperty.call(entry, key)) {
                try { s.plugin[key] = ''; } catch (ignored) {}
            }
        }
        call(s.plugin, 'Stop');
    }
    function stop() {
        var s = active;
        active = null;
        if (!s) { return; }
        release(s);
        if (s.resolve) { s.resolve(); }
        if (s.subRequest) { s.subRequest(); }
        if (s.masterRequest) { s.masterRequest(); }
        S.core.screenSaver(true);
    }
    function finish(s, err) {
        if (s !== active) { return; }
        stop();
        s.callback(err ? 'error' : 'end', err);
    }
    function lost(s, message, terminal) {
        if (s !== active || !handlers[s.slot]) { return; }
        release(s);
        if (terminal || s.tries >= 2) { finish(s, message); return; }
        s.tries++;
        if (s.variants.length > 1) { s.index = (s.index + 1) % s.variants.length; }
        s.retryTimer = setTimeout(function () { start(s); }, s.tries * 1500);
        publish(s, 'Reconectando (' + s.tries + '/2)…');
    }

    function count(s, type) {
        var n = +call(s.plugin, 'GetTotalNumOfStreamID', type);
        return n > 0 && n < 100 ? n : 0;
    }
    function fit(s) {
        var width = +call(s.plugin, 'GetVideoWidth'), height = +call(s.plugin, 'GetVideoHeight'), scale;
        if (!(width > 0 && height > 0 && width < 10000 && height < 10000)) { return; }
        scale = Math.min(960 / width, 540 / height);
        width = Math.round(width * scale / 2) * 2;
        height = Math.round(height * scale / 2) * 2;
        if (width && height) {
            call(s.plugin, 'SetDisplayArea', (960 - width) / 2, (540 - height) / 2, width, height);
        }
    }
    function trackLabel(s, type, index, total) {
        var lang = call(s.plugin, 'GetStreamLanguageInfo', type, index);
        return (/^[A-Za-z]{2,3}$/.test(lang) ? lang.toUpperCase() + ' ' : '') + (index + 1) + '/' + total;
    }
    function tracks(s) {
        var ms = +call(s.plugin, 'GetDuration'), n = count(s, 1);
        if (!s.live && ms > 0 && ms < 604800000) { s.state.duration = Math.floor(ms / 1000); }
        s.state.audio = n ? trackLabel(s, 1, s.audio, n) : 'Padrão';
        fit(s);
    }
    function caption(s, time) {
        var cues = s.cues, lo = 0, hi, mid, cue;
        if (!s.external || !cues) { return ''; }
        hi = cues.length;
        while (lo < hi) {
            mid = (lo + hi) >> 1;
            if (cues[mid].start <= time) { lo = mid + 1; } else { hi = mid; }
        }
        cue = cues[lo - 1];
        return cue && time < cue.end ? cue.text : '';
    }
    function clock(s, value) {
        var t = +value, sec = Math.floor(t / 1000), text, seek;
        if (!(t >= 0) || !isFinite(t)) { return; }
        if (s.last !== t) {
            s.last = t;
            s.changed = now();
            if (s.changed - s.began > 60000) { s.tries = 0; }
        }
        if (s.seek) {
            seek = s.seek;
            s.seek = 0;
            if (!accepted(call(s.plugin, 'JumpForward', seek))) {
                publish(s, 'Este formato não permite retomar.');
            }
            return;
        }
        text = caption(s, t);
        if (s.state.position === sec && s.state.caption === text && s.playing) { return; }
        s.playing = true;
        s.state.position = sec;
        s.state.caption = text;
        publish(s, s.state.paused ? 'Pausado' : 'Reproduzindo');
    }
    function events(s) {
        var key, slot = s.slot, p = s.plugin;
        var callbacks = {
            OnConnectionFailed: function () { lost(s, 'Falha de conexão. Verifique a rede, o HTTPS ou o Bridge.'); },
            OnNetworkDisconnected: function () { lost(s, 'Rede desconectada. Confira sua conexão.'); },
            OnStreamNotFound: function () { lost(s, 'Transmissão indisponível ou expirada. Atualize a lista.'); },
            OnAuthenticationFailed: function () { lost(s, 'Acesso negado pela fonte. Confira sua conta.', true); },
            OnRenderError: function () { lost(s, 'Formato ou codec incompatível com esta TV.', s.variants.length === 1); },
            OnCurrentPlayTime: function (ms) { clock(s, ms); },
            OnRenderingComplete: function () {
                if (s.live) { lost(s, 'O canal encerrou a transmissão.'); }
                else { finish(s); }
            },
            OnBufferingStart: function () { s.playing = false; publish(s, 'Carregando…'); },
            OnBufferingProgress: function (n) {
                n = Math.max(0, Math.min(100, Math.floor(+n || 0)));
                if (n - s.percent >= 5) { s.percent = n; publish(s, 'Carregando ' + n + '%'); }
            },
            OnBufferingComplete: function () {
                s.percent = -5;
                publish(s, s.state.paused ? 'Pausado' : 'Reproduzindo');
            },
            OnResolutionChanged: function () { fit(s); },
            OnStreamInfoReady: function () { tracks(s); publish(s); }
        };
        // O plugin avalia um nome global (string) em cada evento. Separar
        // sessões impede que eventos atrasados avancem o episódio seguinte.
        handlers[slot] = callbacks;
        function guard(fn) {
            return function (value) {
                if (s === active && slot === s.slot && handlers[slot]) { fn(value); }
            };
        }
        for (key in callbacks) {
            if (Object.prototype.hasOwnProperty.call(callbacks, key)) {
                callbacks[key] = guard(callbacks[key]);
                try { p[key] = 'Saimo.player.events.' + slot + '.' + key; }
                catch (unsupported) {
                    if (key === 'OnCurrentPlayTime') { finish(s, noPlayer); return; }
                }
            }
        }
    }
    function hls(s, entry) {
        return entry.hls || (s.item.hls && entry.url === s.item.url) || /\.m3u8(?:[?#]|$)/i.test(entry.url);
    }
    function start(s) {
        if (s !== active) { return; }
        var entry = s.variants[s.index], url = S.core.media(entry.url), p = s.plugin,
            resume = s.live ? 0 : Math.floor(s.state.position), result;
        if (!url || /[|\x00-\x1F]/.test(url)) { finish(s, 'Link de mídia inválido.'); return; }
        if (hls(s, entry)) { url += '|COMPONENT=HLS'; }
        s.slot = 'p' + (++serial);
        s.changed = s.began = now();
        s.last = -1;
        s.seek = 0;
        s.audio = 0;
        s.internal = -1;
        s.percent = -5;
        s.playing = false;
        s.state.paused = false;
        s.state.caption = '';
        s.state.audio = 'Padrão';
        s.state.subtitle = s.external ? 'Externa' : 'Desligada';
        s.state.quality = (entry.label || 'Auto') + (s.variants.length > 1 ?
            ' (' + (s.index + 1) + '/' + s.variants.length + ')' : '');
        events(s);
        if (s !== active) { return; }
        S.core.screenSaver(false);
        // O plano Infolink usa coordenadas de 960 × 540 em tela cheia.
        call(p, 'SetDisplayArea', 0, 0, 960, 540);
        call(p, 'SetTotalBufferSize', (s.live ? 4 : 8) * 1024 * 1024);
        s.watch = setInterval(function () {
            if (s !== active || s.state.paused) { return; }
            if (now() - s.changed > 25000) { lost(s, 'Reprodução travada. Tente outra fonte ou qualidade.'); }
        }, 3000);
        publish(s, 'Abrindo…');
        if (s !== active) { return; }
        if (resume > 0) { result = call(p, 'ResumePlay', url, resume); }
        if (!resume || !accepted(result)) {
            if (s !== active || !handlers[s.slot]) { return; }
            s.seek = resume;
            result = call(p, 'Play', url);
        }
        if (!accepted(result)) { lost(s, 'A TV recusou o vídeo. Confira o formato ou a conexão.'); }
    }
    function compatible(entry) {
        // Só excluir quando o metadado declarar explicitamente formato incompatível.
        var label = String(entry.label || '');
        return !/(?:\b(?:4k|8k|2160p|1440p|4320p|hevc|h[ .-]?265|av1|vp9)\b)/i.test(label);
    }
    function play(item, seconds, callback) {
        stop();
        var s = active = {plugin: document.getElementById('pluginPlayer'), callback: callback,
            item: item, live: item.type === 'live', tries: 0, index: 0,
            state: {id: item.id, title: item.title, status: 'Abrindo…', position: Math.max(0, +seconds || 0),
                duration: 0, paused: false, quality: 'Auto', audio: 'Padrão', subtitle: 'Desligada', caption: ''}};
        if (!s.plugin || !s.plugin.Play) { finish(s, noPlayer); return; }
        publish(s);
        s.resolve = S.catalog.resolve(item, function (err) {
            if (s !== active) { return; }
            if (err) { finish(s, err); return; }
            s.variants = (item.variants && item.variants.length ? item.variants.slice() : [{url: item.url}]).filter(compatible);
            if (!s.variants.length) { finish(s, 'Nenhuma qualidade compatível com esta TV. Use H.264 até 1080p.'); return; }
            start(s);
        });
    }

    function changeQuality(s) {
        function cycle() {
            if (s.variants.length < 2) { publish(s, 'Somente qualidade original.'); return; }
            release(s);
            s.tries = 0;
            s.index = (s.index + 1) % s.variants.length;
            start(s);
        }
        if (s.masterRequest) { return; }
        if (s.scanned || s.variants.length > 1 || !hls(s, s.variants[0])) { cycle(); return; }
        // Sem requisição extra ao abrir. Consultar a lista mestre somente
        // quando o usuário pedir troca de resolução.
        s.masterRequest = S.core.get(s.item.url, function (err, text) {
            var rows, i, label, res, rate, url;
            if (s !== active) { return; }
            s.masterRequest = null;
            if (err) { publish(s, err); return; }
            rows = text.split(/\r?\n/);
            for (i = 0; i < rows.length && s.variants.length < 20; i++) {
                if (/^#EXT-X-STREAM-INF:/.test(rows[i])) {
                    res = /RESOLUTION=\d+x(\d+)/.exec(rows[i]);
                    rate = /BANDWIDTH=(\d+)/.exec(rows[i]);
                    label = res ? res[1] + 'p' : rate ? Math.round(rate[1] / 1000) + ' kbps' : 'HLS';
                } else if (label && rows[i] && rows[i].charAt(0) !== '#') {
                    url = S.catalog.absolute(s.item.url, rows[i].trim());
                    if (url && compatible({label:label})) { s.variants.push({url: url, label: label, hls: true}); }
                    label = '';
                }
            }
            s.scanned = true;
            cycle();
        }, {maxBytes: 262144, timeout: 8000});
    }

    function cueTime(value) {
        var f = value.replace(',', '.').split(':');
        return Math.round((+f.pop() + 60 * (+f.pop()) + 3600 * (+(f.pop() || 0))) * 1000);
    }
    function external(s, url) {
        if (s.subRequest) { s.subRequest(); }
        s.subRequest = S.core.get(url, function (err, data) {
            var cues = [], blocks, i, m;
            if (s !== active) { return; }
            s.subRequest = null;
            if (err) { publish(s, err); return; }
            blocks = data.replace(/\r/g, '').split(/\n\s*\n/);
            for (i = 0; i < blocks.length && cues.length < 12000; i++) {
                m = /(?:^|\n)([\d:]+[,.]\d+)\s*-->\s*([\d:]+[,.]\d+)[^\n]*\n([\s\S]+)/.exec(blocks[i]);
                if (m) {
                    cues.push({start: cueTime(m[1]), end: cueTime(m[2]),
                        text: m[3].replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').slice(0, 512)});
                }
            }
            if (!cues.length) { publish(s, 'Legenda inválida. Use SRT ou WebVTT em UTF-8.'); return; }
            if (s.internal >= 0) { call(s.plugin, 'SetStreamID', 5, -1); }
            s.internal = -1;
            s.external = true;
            s.cues = cues.sort(function (a, b) { return a.start - b.start; });
            s.state.subtitle = 'Externa';
            s.state.caption = caption(s, s.last);
            publish(s);
        }, {maxBytes: 1048576});
    }
    function command(name, value) {
        var s = active, n, next, result, p;
        if (!s) { return; }
        if (name === 'stop') { stop(); return; }
        if (!handlers[s.slot]) { return; }
        p = s.plugin;
        switch (name) {
        case 'pause':
        case 'play':
            if ((name === 'pause') === s.state.paused) { return; }
            result = call(p, name === 'pause' ? 'Pause' : 'Resume');
            if (accepted(result)) {
                s.state.paused = name === 'pause';
                s.changed = now();
                S.core.screenSaver(s.state.paused);
                publish(s, s.state.paused ? 'Pausado' : 'Reproduzindo');
            } else { publish(s, 'Pausa indisponível para este vídeo.'); }
            return;
        case 'ff':
        case 'rew':
            if (s.live) { publish(s, 'O canal ao vivo não permite saltos.'); return; }
            result = name === 'ff' ? call(p, 'JumpForward', 30) : call(p, 'JumpBackward', 10);
            if (!accepted(result)) { publish(s, 'Salto indisponível neste vídeo.'); }
            return;
        case 'quality': changeQuality(s); return;
        case 'audio':
            n = count(s, 1);
            next = (s.audio + 1) % n;
            if (n < 2 || !accepted(call(p, 'SetStreamID', 1, next))) {
                publish(s, 'Outra faixa de áudio indisponível.'); return;
            }
            s.audio = next;
            s.state.audio = trackLabel(s, 1, next, n);
            break;
        case 'suburl': external(s, value); return;
        case 'subtitle':
            n = count(s, 5);
            next = s.external || s.internal + 1 >= n ? -1 : s.internal + 1;
            if (!s.external && (n || s.internal >= 0) && !accepted(call(p, 'SetStreamID', 5, next))) {
                publish(s, 'Troca de legenda indisponível.'); return;
            }
            if (!n && !s.cues) { publish(s, 'Sem legenda interna. Adicione uma URL SRT ou VTT.'); return; }
            s.external = !!s.cues && next < 0 && !s.external;
            s.internal = next;
            s.state.subtitle = s.external ? 'Externa' : next < 0 ? 'Desligada' : trackLabel(s, 5, next, n);
            s.state.caption = caption(s, s.last);
            break;
        default: return;
        }
        publish(s);
    }

    S.player = {play: play, command: command, stop: stop, destroy: stop, events: handlers};
}(window.Saimo = window.Saimo || {}));
