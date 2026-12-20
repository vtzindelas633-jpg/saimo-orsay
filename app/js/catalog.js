// Formatos e regras de composição adaptados do Saimo-Site (MIT, ver LICENSE).
(function (S) {
    'use strict';
    var MAX = 50000, EMPTY = 'Nenhuma fonte compatível. Confira a lista e as permissões.',
        bad = 'Catálogo inválido ou protegido.', indices = {}, recent = [], enc = encodeURIComponent;

    function valid(url) {
        return typeof url === 'string' && /^https?:\/\/[^\s/?#@]+(?:[/?#][^\s|\\]*)?$/i.test(url) &&
            !/[\x00-\x1F|\\]/.test(url) && !/\.mpd(?:[?#]|$)/i.test(url);
    }

    // Não depender de URL(), ausente no WebKit da TV.
    function absolute(base, part) {
        if (!part || typeof part !== 'string' || /^[a-z][\w+.-]*:/i.test(part)) {
            return valid(part) ? part : '';
        }
        var root = /^(https?:)\/\/[^/?#]+/i.exec(base), path, pieces, stack = [], i;
        if (!root) { return ''; }
        if (part.slice(0, 2) === '//') { return absolute(base, root[1] + part); }
        path = base.substring(root[0].length).split(/[?#]/)[0];
        if (part.charAt(0) === '?') { return absolute(base, root[0] + path + part); }
        path = part.charAt(0) === '/' ? part : path.substring(0, path.lastIndexOf('/') + 1) + part;
        pieces = path.split(/[?#]/)[0].split('/');
        for (i = 0; i < pieces.length; i++) {
            if (pieces[i] === '..') { stack.pop(); }
            else if (pieces[i] && pieces[i] !== '.') { stack.push(pieces[i]); }
        }
        return absolute(base, root[0] + '/' + stack.join('/') + path.substring(path.split(/[?#]/)[0].length));
    }

    function id(s) {
        var a = 5381, b = 0, i;
        for (i = 0; i < s.length; i++) {
            a = (a * 33) ^ s.charCodeAt(i);
            b = (b * 31 + s.charCodeAt(i)) | 0;
        }
        return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
    }

    function parse(text) {
        try { return JSON.parse(text); } catch (ignore) { return null; }
    }

    // Uma transferência por operação. O cancelamento abrange também lotes na fila.
    function job(cb) {
        var done = false, timer, cancel;
        function finish(err, values) {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            cb(err, values);
        }
        function get(url, fn, max, timeout) {
            if (done) { return; }
            cancel = S.core.get(url, function (err, text) {
                if (!done) { fn(err, text || ''); }
            }, {timeout: timeout || 25000, maxBytes: max || 4194304});
        }
        function lines(text, each, end) {
            var pos = 0;
            function batch() {
                var left = 420, start, stop;
                if (done) { return; }
                while (pos < text.length && left--) {
                    start = pos;
                    stop = text.indexOf('\n', pos);
                    if (stop < 0) { stop = text.length; }
                    pos = stop + 1;
                    if (each(text.substring(start, stop).replace(/\r$/, '')) === false) {
                        pos = text.length;
                        break;
                    }
                }
                if (pos < text.length) { timer = setTimeout(batch, 1); }
                else { text = ''; end(); }
            }
            batch();
        }
        return {
            get: get, lines: lines, finish: finish,
            defer: function (fn) { timer = setTimeout(fn, 1); },
            cancel: function () {
                done = true;
                clearTimeout(timer);
                if (cancel) { cancel(); }
            }
        };
    }

    function episode(parent, season, number, title, url) {
        return {type: 'episode', id: parent.id + '-' + season + '-' + number,
            seriesId: parent.id, title: title || (parent.title + ' · T' + season + ' E' + number),
            season: +season, episode: +number, url: url, poster: parent.poster || ''};
    }

    function order(a, b) { return a.season - b.season || a.episode - b.episode; }

    function source(item, url, name) {
        if (!valid(url)) { return; }
        if (!item.url) { item.url = url; }
        if (!item.variants) { item.variants = []; }
        var i;
        for (i = 0; i < item.variants.length; i++) { if (item.variants[i].url === url) { return; } }
        if (item.variants.length < 32) {
            item.variants.push({url: url, label: name || 'Fonte ' + (item.variants.length + 1)});
        }
    }

    function attr(line, name) {
        var m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"', 'i').exec(line);
        return m ? m[1].trim() : '';
    }

    function playlist(j, url, text, callback) {
        var list = [], byKey = {}, ep = {}, current, pending, info, n = 0;
        if (/^#EXT-X-(?:TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|VERSION):/im.test(text)) {
            callback([{id: id(url), type: /#EXT-X-ENDLIST/i.test(text) ? 'movie' : 'live',
                title: url.split('/')[2], category: 'HLS', url: url, hls: true}]);
            return;
        }
        function flush() {
            if (pending && current && !pending.skip) { source(current, pending.url, pending.name); }
            pending = null;
        }
        function add(item) {
            if (item && item.url && list.length < MAX) { list.push(item); }
        }
        function entry(line) {
            if (++n > MAX || list.length >= MAX) { return false; }
            var name = info.title, group = info.category, link = absolute(url, line),
                match = /^(.+?)\s*[-–.: ]*\b(?:S|T)(\d{1,3})[ ._-]*E(\d{1,4})\b/i.exec(name) ||
                    /^(.+?)\s*[-–.: ]*\b(\d{1,3})x(\d{1,4})\b/i.exec(name),
                movie = /\/movie\/|\.(?:mp4|mkv|avi|mov)(?:$|\?)/i.test(link) ||
                    /filme|movies|\bvod\b/i.test(group) || info.duration > 0, key, item, series;
            if (!link || info.skip || !name) { return; }
            key = (match ? '$s' : '$v') + group + ':' + (match ? match[1] : name);
            item = byKey[key];
            if (match) {
                series = item;
                if (!series) {
                    series = byKey[key] = {id: id(url + key), title: match[1].trim(),
                        type: 'series', category: group || 'Séries', poster: info.poster, episodes: []};
                    list.push(series);
                }
                if (!series.episodes) { return; }
                item = episode(series, +match[2], +match[3], name, '');
                if (!ep[item.id]) {
                    ep[item.id] = item;
                    series.episodes.push(item);
                } else { item = ep[item.id]; }
            } else if (!item) {
                item = byKey[key] = {id: id(url + key), type: movie ? 'movie' : 'live', title: name,
                    category: group || (movie ? 'Filmes' : 'TV'), poster: info.poster,
                    tvg: info.tvg, description: info.description};
                list.push(item);
            }
            source(item, link);
        }
        j.lines(text, function (line) {
            var i, name, value, quoted = false;
            line = line.trim();
            if (!line || list.length >= MAX) { return; }
            if (/^#EXTINF:/i.test(line)) {
                for (i = 0; i < line.length; i++) {
                    if (line.charAt(i) === '"') { quoted = !quoted; }
                    if (line.charAt(i) === ',' && !quoted) { break; }
                }
                info = {title: line.slice(i + 1).trim() || attr(line, 'tvg-name') || attr(line, 'tvg-id'),
                    poster: absolute(url, attr(line, 'tvg-logo')), category: attr(line, 'group-title'),
                    duration: parseFloat(line.slice(8)), tvg: attr(line, 'tvg-id'), description: attr(line, 'tvg-description')};
            } else if (info) {
                if (/^#EXTGRP:/i.test(line)) { info.category = line.slice(8).trim(); }
                else if (/^#(?:KODIPROP|EXTVLCOPT:http-|EXTHTTP)/i.test(line)) { info.skip = true; }
                else if (line.charAt(0) !== '#') { i = entry(line); info = null; return i; }
            } else if (line.charAt(0) !== '#') {
                i = line.indexOf(':');
                name = line.slice(0, i).toLowerCase();
                value = line.slice(i + 1).trim();
                if (name === 'canal' && value) {
                    flush(); add(current);
                    current = {type: 'live', title: value, id: id(url + ':' + value), category: 'TV'};
                } else if (current) {
                    if (name === 'logo') { current.poster = absolute(url, value); }
                    if (name === 'categoria') { current.category = value; }
                    if (name === 'fonte') { flush(); pending = {url: absolute(url, value)}; }
                    if (pending && /^(referer|agente|chave)$/.test(name)) { pending.skip = true; }
                    if (pending && /^(nome|qualidade)$/.test(name)) { pending.name = value; }
                }
            }
        }, function () {
            flush(); add(current);
            var i;
            for (i = 0; i < list.length; i++) {
                if (list[i].episodes) { list[i].episodes.sort(order); }
            }
            callback(list);
        });
    }

    // Catálogos Saimo. A lista de busca referencia a letra. Somente o título aberto
    // exige o arquivo de filmes / séries e, para episódios, o pedaço daquela série.
    function index(j, base, refresh, cb) {
        if (!refresh && indices[base]) { cb(null, indices[base]); return; }
        j.get(base + 'indice.txt', function (err, text) {
            var bases = {}, count = 0;
            j.lines(text, function (line) {
                var m = /^base:\s*(\d+)\s+(.+)/.exec(line);
                if (m && valid(m[2])) { bases[m[1]] = m[2]; }
                if (/^[A-Z#]\t\d+\t\d+/.test(line)) { count++; }
            }, function () {
                if (!count) { cb(err || bad); return; }
                if (!indices[base]) {
                    recent.push(base);
                    if (recent.length > 6) { delete indices[recent.shift()]; }
                }
                indices[base] = bases;
                cb(null, bases);
            });
        });
    }

    function vod(j, base) {
        var results = [], dict = {}, groups = {}, seed = id(base);
        // Use apenas títulos encontrados no índice atual. Um destaque ausente
        // ou de outra seção não deve criar uma opção sem fonte no carrossel.
        function highlights() {
            j.get(base + 'destaques.txt', function (error, text) {
                if (error && !results.warning) { results.warning = 'Destaques: ' + error; }
                var group, prefix = '', count = 0;
                j.lines(text, function (line) {
                    var f = line.split('\t'), item;
                    if (line.slice(0, 5) === 'capa:') { prefix = line.slice(5).trim(); return; }
                    if (f[0] === 'fila') { group = f[1]; return; }
                    if (!group || !/^[fs]$/.test(f[0])) { return; }
                    item = dict[f[0] + '|' + f[1]];
                    if (!item || (item.year && f[3] && item.year !== f[3])) { return; }
                    if (!item.poster && f[4]) {
                        item.poster = absolute(base, valid(f[4]) ? f[4] : prefix + f[4]);
                    }
                    if (!item.features) { item.features = []; }
                    item.features.push({title: group, order: ++count});
                    return count < 400;
                }, function () { dict = null; j.finish(null, results); });
            }, 524288, 12000);
        }
        index(j, base, true, function (err) {
            if (err) { j.finish(err); return; }
            j.get(base + 'busca.txt', function (fail, text) {
                if (fail) { j.finish(fail); return; }
                j.lines(text, function (line) {
                    var f = line.split('\t'), key, group, item;
                    if (!f[0] || /^\s*\(?\d{4}\)?\s*$/.test(f[0]) || !/^[fs]$/.test(f[1]) || !/^[A-Z#]$/.test(f[2])) { return; }
                    group = groups[f[2]] || (groups[f[2]] = {base: base, letter: f[2]});
                    key = f[1] + '|' + f[0];
                    item = {id: seed + '-' + id(key + '|' + (f[3] || '')), title: f[0],
                        year: f[3] || '', type: f[1] === 's' ? 'series' : 'movie',
                        category: f[2], vod: group, poster: ''};
                    results.push(item);
                    dict[key] = item;
                    return results.length < MAX;
                }, function () {
                    if (!results.length) { j.finish(bad); return; }
                    j.get(base + 'fichas.txt', function (error, data) {
                        if (error) { results.warning = 'Metadados: ' + error; }
                        var prefix = '';
                        j.lines(data, function (line) {
                            var f, item;
                            if (line.slice(0, 5) === 'capa:') { prefix = line.slice(5).trim(); return; }
                            f = line.split('\t');
                            item = dict[f[0] + '|' + f[1]];
                            if (!item) { return; }
                            if (f[3]) { item.poster = absolute(base, valid(f[3]) ? f[3] : prefix + f[3]); }
                            if (f[4]) { item.genres = f[4].split(',').map(function (g) { return g.trim(); }).filter(function (g) { return !!g; }); item.category = item.genres[0] || item.category; }
                        }, highlights);
                    }, 8388608, 45000);
                });
            });
        });
    }

    function expand(item, bases, links, label) {
        var values = links.split(','), i, match, url;
        for (i = 0; i < values.length; i++) {
            url = values[i].trim();
            match = /^(\d+):(.+)$/.exec(url);
            if (match && bases[match[1]]) {
                url = bases[match[1]] + match[2] + (match[2].indexOf('.') < 0 ? '.mp4' : '');
            }
            source(item, url, label);
        }
    }

    function resolveVod(j, item, series) {
        var base = item.vod.base, letter = enc(item.vod.letter),
            prefix = base + (series ? 'series-' : 'filmes-') + letter;
        index(j, base, false, function (err, bases) {
            if (err) { j.finish(err); return; }
            j.get(prefix + '.txt', function (fail, text) {
                var piece = '', within = false, eps = [], map = {};
                if (fail) { j.finish(fail); return; }
                j.lines(text, function (line) {
                    var f = line.split('\t'), i, k;
                    if (f[0] !== item.title) { return; }
                    if (series) {
                        if (item.year && f[1] && f[1] !== item.year) { return; }
                        if (/^\d+$/.test(f[2])) { piece = f[2]; }
                    } else {
                        for (i = 1; i < f.length; i++) {
                            k = f[i].indexOf('=');
                            if (k > 0) { expand(item, bases, f[i].slice(k + 1), f[i].slice(0, k)); }
                        }
                    }
                    return false;
                }, function () {
                    if (!series) { j.finish(item.url ? null : EMPTY, item); return; }
                    if (!piece) { j.finish(EMPTY); return; }
                    j.get(prefix + '-' + piece + '.txt', function (problem, chunk) {
                        j.lines(chunk, function (line) {
                            var f, key, ep;
                            if (line.charAt(0) === '@') {
                                if (within) { return false; }
                                f = line.slice(1).split('\t');
                                within = f[0] === item.title && (!item.year || !f[1] || f[1] === item.year);
                            } else if (within) {
                                f = line.split('\t');
                                if (!f[3] || !/^\d+$/.test(f[0]) || !/^\d+$/.test(f[1])) { return; }
                                key = f[0] + '-' + f[1];
                                ep = map[key] || episode(item, f[0], f[1], '', '');
                                expand(ep, bases, f[3], f[2]);
                                if (ep.url && !map[key]) { map[key] = ep; eps.push(ep); }
                            }
                        }, function () { j.finish(problem || (eps.length ? null : EMPTY), eps.sort(order)); });
                    });
                });
            });
        });
    }

    function xtream(url) {
        var match = /^(https?:\/\/.+?)\/(?:get|player_api)\.php\?(.*)$/i.exec(url), u, p;
        if (!match) { return null; }
        u = /(?:^|&)username=([^&#]+)/i.exec(match[2]);
        p = /(?:^|&)password=([^&#]+)/i.exec(match[2]);
        if (!u || !p) { return null; }
        try {
            u = enc(decodeURIComponent(u[1].replace(/\+/g, ' ')));
            p = enc(decodeURIComponent(p[1].replace(/\+/g, ' ')));
        } catch (invalid) { return null; }
        return {base: match[1], auth: '/' + u + '/' + p + '/',
            query: '?username=' + u + '&password=' + p};
    }

    function xtStream(account, type, number, ext) {
        if (!/^\d+$/.test(number) || !/^[a-z0-9]{1,8}$/i.test(ext)) { return ''; }
        return account.base + '/' + type + account.auth + number + '.' + ext;
    }

    function xtLoad(j, account, url) {
        var api = account.base + '/player_api.php' + account.query, seed = id(api),
            types = ['live', 'vod', 'series'], list = [], error;
        function fallback() {
            var address = /\/get\.php\?/i.test(url) ? url :
                account.base + '/get.php' + account.query + '&type=m3u_plus&output=m3u8';
            j.get(address, function (err, text) {
                playlist(j, address, text, function (items) {
                    j.finish(items.length ? null : (err || error || EMPTY), items);
                });
            });
        }
        function next() {
            var type = types.shift(), categories = {};
            if (!type || list.length >= MAX) {
                if (!list.length) { fallback(); } else { j.finish(null, list); }
                return;
            }
            j.get(api + '&action=get_' + type + '_categories', function (err, data) {
                var cats = parse(data), i, c;
                if (Array.isArray(cats)) {
                    for (i = 0; i < cats.length; i++) {
                        c = cats[i];
                        if (c) { categories['$' + c.category_id] = String(c.category_name || ''); }
                    }
                }
                j.get(api + '&action=get_' + type + (type === 'series' ? '' : '_streams'), function (fail, text) {
                    var rows = parse(text), row, number, item, poster, k;
                    if (fail) { error = fail; }
                    if (Array.isArray(rows)) {
                        for (k = 0; k < rows.length && list.length < MAX; k++) {
                            row = rows[k];
                            if (!row || !row.name) { continue; }
                            number = type === 'series' ? row.series_id : row.stream_id;
                            if (!/^\d+$/.test(number)) { continue; }
                            poster = row.stream_icon || row.cover;
                            item = {id: seed + type + number, title: String(row.name),
                                category: categories['$' + row.category_id] || 'Sem categoria',
                                poster: valid(poster) ? poster : '', description: String(row.plot || ''),
                                year: String(row.year || ''), type: type === 'vod' ? 'movie' : type};
                            if (type === 'series') {
                                item.xt = account;
                                item.xtId = number;
                            } else if (type === 'live') {
                                item.tvg = String(row.epg_channel_id || '');
                                source(item, xtStream(account, type, number, 'm3u8'), 'HLS');
                                source(item, xtStream(account, type, number, 'ts'), 'TS');
                            } else {
                                item.url = xtStream(account, 'movie', number, row.container_extension || 'mp4');
                                if (!item.url) { continue; }
                            }
                            list.push(item);
                        }
                    }
                    next();
                });
            });
        }
        j.get(api, function (err, text) {
            var data = parse(text), info = data && data.user_info;
            if (!info) { fallback(); return; }
            if (!/^(1|true)$/i.test(info.auth) || (info.status && !/^active$/i.test(info.status))) {
                j.finish('Conta Xtream inativa ou credenciais incorretas.'); return;
            }
            next();
        });
    }

    function xtEpisodes(j, item) {
        j.get(item.xt.base + '/player_api.php' + item.xt.query +
            '&action=get_series_info&series_id=' + enc(item.xtId), function (err, text) {
            var data = parse(text), seasons = (data && data.episodes) || {}, k, rows, i, row, link, ep, out = [];
            for (k in seasons) {
                if (!Object.prototype.hasOwnProperty.call(seasons, k)) { continue; }
                rows = seasons[k];
                if (!Array.isArray(rows)) { continue; }
                for (i = 0; i < rows.length; i++) {
                    row = rows[i];
                    if (!row || !/^\d+$/.test(row.episode_num)) { continue; }
                    link = xtStream(item.xt, 'series', row.id, row.container_extension || 'mp4');
                    if (!link) { continue; }
                    ep = episode(item, +(row.season || k) || 0, row.episode_num, String(row.title || ''), link);
                    ep.description = String((row.info && row.info.plot) || '');
                    out.push(ep);
                }
            }
            j.finish(err || (out.length ? null : EMPTY), out.sort(order));
        });
    }

    function jsonList(text, url) {
        var data = parse(text), groups = data && data.categories, items = [], i, k, rows, c, link, entry;
        if (!Array.isArray(groups)) {
            rows = Array.isArray(data) ? data : data && data.channels;
            if (!Array.isArray(rows)) { return items; }
            groups = [{name:'TV', channels:rows}];
        }
        for (i = 0; i < groups.length; i++) {
            rows = groups[i] && groups[i].channels;
            if (!Array.isArray(rows)) { continue; }
            for (k = 0; k < rows.length && items.length < MAX; k++) {
                c = rows[k];
                if (!c || !c.name || c.headers || c.drm || c.referer || c.key || c.license) { continue; }
                link = absolute(url, c.streamUrl || c.url);
                if (!valid(link)) { continue; }
                entry = {type: 'live', id: id(url + ':' + (c.id || c.name)), title: String(c.name),
                    category: String(c.category || groups[i].name || 'TV'), tvg: String(c.id || ''),
                    poster: absolute(url, c.logoUrl || c.logo)};
                source(entry, link);
                items.push(entry);
            }
        }
        return items;
    }

    function load(src, cb) {
        var j = job(cb), url = src.url, account, base;
        function read(address, reserve) {
            j.get(address, function (err, text) {
                function submit(items) {
                    if (!items.length && reserve) { read(reserve); return; }
                    j.finish(items.length ? null : (err || EMPTY), items);
                }
                if (/^\s*[\[{]/.test(text)) { submit(jsonList(text, address)); }
                else { playlist(j, address, text, submit); }
            });
        }
        if (!valid(url)) { j.finish(bad); return j.cancel; }
        account = xtream(url);
        base = url.replace(/\/(catalogo|indice)\.txt$/i, '/');
        if (account) { xtLoad(j, account, url); }
        else if (/\.mp4(?:[?#]|$)/i.test(url)) {
            // Uma URL de vídeo direta nunca deve ser baixada como texto.
            j.defer(function () {
                j.finish(null, [{id: id(url), type: 'movie', category: 'Filmes', title: url.split('/')[2], url: url}]);
            });
        }
        else if (/^https?:\/\/filmes-saimo\.pages\.dev\/?$/i.test(url) || /\/indice\.txt$/i.test(url)) {
            vod(j, base.replace(/\/?$/, '/'));
        } else if (/^https?:\/\/canais-saimo\.pages\.dev\/?$/i.test(url) || /\/catalogo\.txt$/i.test(url)) {
            base = base.replace(/\/?$/, '/');
            read(base + 'catalogo.txt', base + 'canais.txt');
        } else { read(url); }
        return j.cancel;
    }

    function normalize(s) {
        return String(s || '').toLowerCase().replace(/[áàãâ]/g, 'a').replace(/[éèê]/g, 'e')
            .replace(/[íìî]/g, 'i').replace(/[óòôõ]/g, 'o').replace(/[úùûü]/g, 'u')
            .replace(/ç/g, 'c').replace(/[^a-z0-9]/g, '');
    }

    function stamp(s) {
        var m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\s*([+-])(\d\d)(\d\d))?/.exec(s);
        if (!m) { return 0; }
        return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) -
            (m[7] ? (m[7] === '+' ? 1 : -1) * (m[8] * 60 + (+m[9])) * 60000 : 0);
    }

    function epg(url, items, cb) {
        var j = job(cb), now = +new Date(), slots = {}, aliases = {}, live = [], index = {}, i;
        function link(code, name) {
            var key = '$' + normalize(code), target = '$' + normalize(name);
            if (index[target]) { aliases[key] = target; }
        }
        for (i = 0; i < items.length; i++) {
            if (items[i].type === 'live') {
                live.push(items[i]);
                index['$' + normalize(items[i].title)] = true;
                if (items[i].tvg) { index['$' + normalize(items[i].tvg)] = true; }
            }
        }
        function programme(code, start, end, title) {
            var key = '$' + normalize(code), slot;
            if (!index[key]) { key = aliases[key]; }
            if (!key || !title || !start || !(end > now)) { return; }
            slot = slots[key] || (slots[key] = {});
            if (start <= now) { slot.now = title; }
            else if (!slot.time || start < slot.time) { slot.time = start; slot.next = title; }
        }
        function complete() {
            var item, k, slot, count = 0;
            for (k = 0; k < live.length; k++) {
                item = live[k];
                slot = (item.tvg && slots['$' + normalize(item.tvg)]) || slots['$' + normalize(item.title)];
                if (slot) { count++; }
                item.now = slot && slot.now || '';
                item.next = slot && slot.next || '';
            }
            j.finish(count ? null : 'Guia sem programação para os canais atuais. Confira a hora da TV.');
        }
        function central(table) {
            var k, row, p;
            for (k in table) {
                if (!Object.prototype.hasOwnProperty.call(table, k) || !Array.isArray(table[k])) { continue; }
                for (p = 0; p < table[k].length; p++) {
                    row = table[k][p];
                    if (row) { programme(k, row[0] * 1000, row[1] * 1000, String(row[2] || '')); }
                }
            }
        }
        function read() {
            j.get(url, function (err, text) {
                var data, xml;
                if (err) { j.finish(err); return; }
                if (/^\s*\{/.test(text)) {
                    data = parse(text);
                    if (!data || (!data.g && !data.m)) { j.finish(bad); return; }
                    central(data.g); central(data.m); complete(); return;
                }
                // XMLTV pode vir minificado. Só se retêm dois títulos por canal.
                xml = /<(programme|channel)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
                function scan() {
                    var m, title, left = 200;
                    while (left-- && (m = xml.exec(text))) {
                        title = /<(?:title|display-name)\b[^>]*>([\s\S]*?)<\/(?:title|display-name)>/i.exec(m[3]);
                        if (!title) { continue; }
                        title = title[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
                            .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
                        if (m[1] === 'channel') { link(attr(m[2], 'id'), title); }
                        else { programme(attr(m[2], 'channel'), stamp(attr(m[2], 'start')), stamp(attr(m[2], 'stop')), title); }
                    }
                    if (left < 0) { j.defer(scan); }
                    else { complete(); }
                }
                scan();
            }, 8388608);
        }
        if (/\/epg(?:-leve)?\.json$/i.test(url)) {
            j.get(url.replace(/[^/]+$/, 'guia.txt'), function (ignored, text) {
                j.lines(text, function (line) {
                    var f = line.split('\t');
                    if (f[2] && /^(meuguia|guiadetv|alias)$/.test(f[0])) { link(f[2], f[1]); }
                }, read);
            });
        } else { read(); }
        return j.cancel;
    }

    S.catalog = {
        load: load, epg: epg, absolute: absolute,
        episodes: function (item, cb) {
            var j = job(cb);
            if (item.episodes && item.episodes.length) { j.finish(null, item.episodes); }
            else if (item.vod) { resolveVod(j, item, true); }
            else if (item.xt) { xtEpisodes(j, item); }
            else { j.finish(EMPTY); }
            return j.cancel;
        },
        resolve: function (item, cb) {
            var j = job(cb);
            if (item.url) { j.finish(valid(item.url) ? null : EMPTY, item); }
            else if (item.vod) { resolveVod(j, item, false); }
            else { j.finish(EMPTY); }
            return j.cancel;
        }
    };
}(window.Saimo = window.Saimo || {}));
