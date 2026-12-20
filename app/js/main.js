(function (S) {
    'use strict';
    var core = S.core, ui = S.ui;
    var sources, lists, status, favorites, history, marked, remembered;
    var view, previous, detail, original, query, results, pages, live, playing, active;
    var refreshId = 0, searchId = 0, detailId = 0, playId = 0;
    var loading, looking, opening, cancelLoad, cancelDetail, cancelGuide, guideTimer;
    var filters = {movies:{}, series:{}}, filterCache = {};
    var epg, bridge, limit = 100, labels = {live: 'Ao vivo', movie: 'Filmes', series: 'Séries'};

    function busy() { ui.busy(!!(loading || looking || opening) && !playing); }

    function save(key, value) {
        var i;
        if (core.save(key, value)) { return true; }
        // Preferências e histórico têm prioridade sobre as listas descartáveis.
        for (i = 0; i < sources.length; i++) { core.remove('cache.' + sources[i].id); }
        if (core.save(key, value)) { return true; }
        ui.toast('Sem espaço para salvar. As alterações podem ser perdidas.');
        return false;
    }

    function clean(text) { return String(text || '').replace(/^\s+|\s+$/g, ''); }
    function fold(text) {
        return clean(text).toLowerCase().replace(/[áàãâä]/g, 'a').replace(/[éèêë]/g, 'e')
            .replace(/[íìîï]/g, 'i').replace(/[óòõôö]/g, 'o').replace(/[úùûü]/g, 'u').replace(/ç/g, 'c');
    }

    function identity(item) { return item._sid + ':' + item.id; }

    function decorate(item) {
        var key = identity(item), record = remembered[key];
        if (item === detail && original) { decorate(original); }
        item.favorite = !!marked[key];
        item.progress = record ? record.time : 0;
        item.duration = record ? record.duration : 0;
        if (record || marked[key]) { active[key] = item === detail ? original : item; }
        else { delete active[key]; }
    }

    function shelf(array, pending) {
        var i, items = [], item;
        for (i = 0; i < array.length; i++) {
            item = active[array[i].key];
            if (item && (!pending || (item.progress > 0 && item.type !== 'live'))) { items.push(item); }
        }
        return items;
    }

    function row(rows, title, items) {
        if (items.length) { rows.push({title: title, items: items}); }
    }

    function selectedRows(name) {
        var rule = filters[name], raw = pages[name === 'movies' ? 'movie' : 'series'] || [];
        var genre = fold(rule.genre), year = clean(rule.year), sort = rule.sort || '', state = rule.state || '';
        var key = JSON.stringify(rule), existing = filterCache[name], r = 0, c = 0, found = [];
        if (!genre && !year && !sort && !state) { return raw; }
        if (existing && existing.raw === raw && existing.key === key) { return existing.rows; }
        var cache = filterCache[name] = {raw:raw, key:key, rows:[], pending:true};
        function batch() {
            var budget = 450, item, y, group, i, groups = {}, rows = [];
            if (filterCache[name] !== cache) { return; }
            while (r < raw.length) {
                while (c < raw[r].items.length) {
                    item = raw[r].items[c++];
                    y = String(item.year || '');
                    group = item.genres ? item.genres.join(' ') : item.category || '';
                    if ((!genre || fold(group).indexOf(genre) >= 0) &&
                        (!year || (year.length === 3 ? y.slice(0,3) === year : y === year)) &&
                        (!state || (state === 'favorite' && marked[identity(item)]) ||
                            (state === 'history' && remembered[identity(item)]) ||
                            (state === 'unseen' && !remembered[identity(item)]))) {
                        found.push(item);
                    }
                    if (--budget === 0) { setTimeout(batch, 1); return; }
                }
                r++; c = 0;
            }
            if (sort) {
                found.sort(function (a,b) {
                    var x = fold(a.title), z = fold(b.title);
                    return (sort === 'year' ? (+b.year || 0) - (+a.year || 0) : 0) ||
                        (x < z ? -1 : x > z ? 1 : 0);
                });
            }
            for (i = 0; i < found.length; i++) { append(groups, rows, 'Resultados filtrados', found[i]); }
            cache.rows = rows; cache.pending = false;
            if (view === name && !playing) { render(); }
        }
        setTimeout(batch, 1);
        return cache.rows;
    }

    function render() {
        var rows = [], names = [], i, kind, group;
        if (playing) { return; }
        if (view === 'home') {
            row(rows, 'Continuar assistindo', shelf(history, true));
            row(rows, 'Favoritos', shelf(favorites, false));
            if (pages.featured) { rows = rows.concat(pages.featured); }
            for (kind in labels) {
                if (labels.hasOwnProperty(kind)) {
                    group = pages[kind];
                    if (group && group.length) { row(rows, labels[kind], group[0].items); }
                }
            }
        } else if (view === 'history') { row(rows, 'Histórico', shelf(history, false)); }
        else if (view === 'favorites') { row(rows, 'Favoritos', shelf(favorites, false)); }
        else if (view === 'search') { rows = results; }
        else if (filters[view]) { rows = selectedRows(view); }
        else { rows = pages[view] || []; }
        for (i = 0; i < sources.length; i++) {
            names.push({name: sources[i].name + '  ·  ' + (status[i] || 'Aguardando')});
        }
        ui.show(view, {rows: rows, item: detail, sources: names, query: query, epg: epg, bridge: bridge, filter: filters[view],
            filtering: !!(filterCache[view] && filterCache[view].pending)});
        busy();
    }

    // Apenas ponteiros nas fileiras. A busca e a indexação cedem tempo ao controle remoto.
    function append(groups, rows, title, item) {
        var key = '$' + title, group = groups[key];
        if (!group || group.items.length === limit) {
            group = {title: title, page: group ? group.page + 1 : 1, items: []};
            if (group.page > 1) { group.title += '  ·  ' + group.page; }
            groups[key] = group;
            rows.push(group);
        }
        group.items.push(item);
    }

    function search(value) {
        var id = ++searchId, needle = fold(value), source = 0, at = 0, groups = {}, rows = [];
        query = value;
        looking = true;
        busy();
        function scan() {
            var items, item, budget = 350;
            if (id !== searchId) { return; }
            while (source < lists.length && needle) {
                items = lists[source] || [];
                while (at < items.length) {
                    item = items[at++];
                    if (fold(item.title).indexOf(needle) >= 0) {
                        append(groups, rows, labels[item.type], item);
                    }
                    if (--budget === 0) { setTimeout(scan, 1); return; }
                }
                source++;
                at = 0;
            }
            looking = false;
            results = rows;
            render();
        }
        scan();
    }

    function index(id, done) {
        var source = 0, at = 0, groups = {movie: {}, series: {}, live: {}};
        var next = {movie: [], series: [], live: [], featured: []}, channels = [], found = {};
        var highlights = [], featured = {};
        function addFeatures(item) {
            var i, info;
            for (i = 0; i < item.features.length; i++) {
                info = item.features[i];
                highlights.push({item: item, title: info.title, order: source * 1000 + info.order});
            }
        }
        function batch() {
            var items, item, key, kind, budget = 650;
            if (id !== refreshId) { return; }
            while (source < lists.length) {
                items = lists[source] || [];
                while (at < items.length) {
                    item = items[at++];
                    item._sid = sources[source].id;
                    kind = item.type;
                    key = identity(item);
                    if (detail && key === identity(detail)) { original = item; }
                    if (marked[key] || remembered[key] || item.favorite || item.progress) {
                        decorate(item);
                        if (active[key]) { found[key] = item; }
                    }
                    if (kind === 'live') { channels.push(item); }
                    if (item.features) { addFeatures(item); }
                    append(groups[kind], next[kind], item.category || labels[kind], item);
                    if (--budget === 0) { setTimeout(batch, 1); return; }
                }
                source++;
                at = 0;
            }
            highlights.sort(function (a, b) { return a.order - b.order; });
            highlights.forEach(function (info) {
                append(featured, next.featured, info.title, info.item);
            });
            pages = next;
            filterCache = {};
            live = channels;
            active = found;
            results = [];
            if (view === 'search' && query) { search(query); }
            else if (view !== 'detail') { render(); }
            done();
        }
        batch();
    }

    function guide() {
        var id = refreshId, url = epg, i;
        if (!live.length) { return; }
        for (i = 0; !url && i < sources.length; i++) {
            if (/\/\/canais-saimo\.pages\.dev\/(catalogo\.txt)?$/i.test(sources[i].url)) {
                url = sources[i].url.replace(/catalogo\.txt$/i, '') + 'epg-leve.json';
            }
        }
        if (!url) { return; }
        cancelGuide = S.catalog.epg(url, live, function (error) {
            if (id !== refreshId) { return; }
            if (error && epg && !playing) { ui.toast('Guia indisponível. ' + error); }
            if (!error && detail && detail.type === 'live' && original) {
                detail.now = original.now;
                detail.next = original.next;
            }
            if (!error && (view === 'live' || view === 'home' || (detail && detail.type === 'live'))) {
                render();
            }
            guideTimer = setTimeout(guide, 15 * 60000);
        });
    }

    function cancelRefresh() {
        refreshId++;
        clearTimeout(guideTimer);
        if (cancelLoad) { cancelLoad(); cancelLoad = null; }
        if (cancelGuide) { cancelGuide(); cancelGuide = null; }
        loading = false;
    }

    function cache(source, items) {
        var keep = [], size = 0, i, bytes, picked = {};
        function include(entry) {
            if (picked['$' + entry.id] || keep.length >= 500 || size >= 100000) { return; }
            if (entry.episodes && entry.episodes.length > 250) { return; }
            bytes = JSON.stringify(entry).length;
            if (size + bytes > 100000) { return; }
            picked['$' + entry.id] = true;
            size += bytes;
            keep.push(entry);
        }
        for (i = 0; i < items.length; i++) {
            if (items[i].features) { include(items[i]); }
        }
        for (i = 0; i < items.length && i < 500; i++) {
            include(items[i]);
        }
        core.remove('cache.' + source.id);
        if (keep.length) { core.save('cache.' + source.id, keep); }
    }

    function refresh(cold) {
        var id, i, current = 0, errors = 0, lastError;
        cancelRefresh();
        searchId++;
        looking = false;
        id = refreshId;
        loading = !!sources.length;
        if (cold) {
            lists = [];
            status = [];
            for (i = 0; i < sources.length; i++) {
                lists[i] = core.load('cache.' + sources[i].id, []);
                if (lists[i].length) { status[i] = 'Cache local'; }
            }
        }
        function loadNext() {
            var pos = current++, source = sources[pos], available = 55000, other;
            if (id !== refreshId) { return; }
            if (!source) {
                loading = false;
                busy();
                if (view === 'settings') { render(); }
                if (!playing && sources.length) {
                    if (errors) { ui.toast(lastError); }
                    else if (!cold) { ui.toast('Listas atualizadas'); }
                }
                guide();
                return;
            }
            for (other = 0; other < lists.length; other++) {
                if (other !== pos && lists[other]) { available -= lists[other].length; }
            }
            if (available <= 0) {
                errors++;
                status[pos] = 'Limite de memória';
                lastError = 'Limite de 55 mil títulos. Remova uma lista.';
                loadNext();
                return;
            }
            status[pos] = 'Atualizando';
            cancelLoad = S.catalog.load(source, function (error, items) {
                if (id !== refreshId) { return; }
                if (error || !items || !items.length) {
                    errors++;
                    status[pos] = lists[pos] && lists[pos].length ? 'Sem rede · cache' : 'Indisponível';
                    lastError = source.name + ' · ' + (error || 'Lista vazia ou incompatível.');
                    loadNext();
                    return;
                }
                status[pos] = items.length + ' títulos' + (items.warning ? ' · metadados parciais' : '');
                if (items.warning) { errors++; lastError = source.name + ' · ' + items.warning; }
                if (items.length > available) {
                    errors++;
                    items.length = available;
                    status[pos] = available + ' títulos · parcial';
                    lastError = 'Lista parcial. Limite de 55 mil títulos no total.';
                }
                cache(source, items);
                lists[pos] = items;
                index(id, loadNext);
            });
        }
        if (cold) { index(id, loadNext); }
        else { busy(); loadNext(); }
    }

    function favorite(item) {
        var key = identity(item), i;
        if (marked[key]) {
            for (i = 0; i < favorites.length; i++) {
                if (favorites[i].key === key) { favorites.splice(i, 1); break; }
            }
            delete marked[key];
        } else {
            if (favorites.length >= 200) { ui.toast('Limite de 200 favoritos. Remova um título.'); return; }
            favorites.unshift({key: key});
            marked[key] = true;
        }
        decorate(item);
        filterCache = {};
        render();
        if (save('favorites', favorites)) { ui.toast(item.favorite ? 'Adicionado aos favoritos' : 'Favorito removido'); }
    }

    function remember(finished) {
        var item = playing.parent, key = identity(item), i, old, state = playing.state;
        var time = Math.floor(state.position || 0), duration = Math.floor(state.duration || 0);
        if (item._test) { return; }
        if (!finished && !time && item.type !== 'live') { return; }
        if (!finished && item.type === 'live' && !playing.started) { return; }
        if (item.type === 'live' || finished) { time = duration = 0; }
        for (i = 0; i < history.length; i++) {
            if (history[i].key === key) { history.splice(i, 1); break; }
        }
        old = {key: key, time: time, duration: duration, episode: playing.item.id};
        history.unshift(old);
        remembered[key] = old;
        filterCache = {};
        if (history.length > 60) {
            old = history.pop();
            delete remembered[old.key];
            if (active[old.key]) { decorate(active[old.key]); }
        }
        decorate(item);
        if (item !== playing.item) { playing.item.progress = time; playing.item.duration = duration; }
        save('history', history);
    }

    function stop(finished) {
        if (!playing) { return; }
        playId++;
        remember(finished);
        playing = null;
        S.player.stop();
        core.screenSaver(true);
        ui.player(null);
        render();
    }

    function nextEpisode(finished) {
        var i, episodes = playing.parent.episodes || [];
        for (i = 0; i + 1 < episodes.length; i++) {
            if (episodes[i].id === playing.item.id) {
                remember(finished);
                playId++;
                S.player.stop();
                play(episodes[i + 1]);
                return;
            }
        }
        if (finished) { stop(true); }
        else { ui.toast('Não há próximo episódio'); }
    }

    function play(item) {
        var parent = item.type === 'episode' ? detail : item;
        var id = ++playId, record = remembered[identity(parent)], lastSaved = 0;
        var from = record && record.episode === item.id ? record.time : 0;
        playing = {parent: parent, item: item, state: {}};
        core.screenSaver(false);
        busy();
        S.player.play(item, from, function (event, value) {
            var now;
            if (playId !== id || !playing) { return; }
            if (event === 'end') { nextEpisode(true); }
            else if (event === 'error') { stop(false); ui.toast(value); }
            else if (event === 'state') {
                playing.state = value;
                if (value.position > 0 || value.status === 'Reproduzindo') { playing.started = true; }
                ui.player(value);
                now = new Date().getTime();
                if (playing.started && now - lastSaved >= 20000 && (value.position > 0 || item.type === 'live')) {
                    remember(false);
                    lastSaved = now;
                }
            }
        });
    }

    function closeDetail() {
        detailId++;
        if (cancelDetail) { cancelDetail(); cancelDetail = null; }
        opening = false;
        original = detail = null;
    }

    function open(item) {
        var id, key, record;
        closeDetail();
        id = detailId;
        previous = view;
        view = 'detail';
        original = item;
        detail = {};
        for (key in item) {
            if (item.hasOwnProperty(key)) { detail[key] = item[key]; }
        }
        detail.episodes = [];
        opening = item.type === 'series';
        render();
        if (!opening) { return; }
        record = remembered[identity(item)];
        cancelDetail = S.catalog.episodes(item, function (err, episodes) {
            var i;
            if (id !== detailId) { return; }
            opening = false;
            detail.episodes = episodes || [];
            for (i = 0; i < detail.episodes.length; i++) {
                if (record && detail.episodes[i].id === record.episode) {
                    detail.episodes[i].progress = record.time;
                    detail.episodes[i].duration = record.duration;
                } else if (detail.episodes[i].progress) {
                    detail.episodes[i].progress = detail.episodes[i].duration = 0;
                }
            }
            render();
            if (err || !detail.episodes.length) { ui.toast(err || 'Nenhum episódio disponível'); }
        });
    }

    function configure(name, value) {
        var i, url = clean(value), host, source, prefix;
        function unrelated(entry) { return entry.key.indexOf(prefix) !== 0; }
        if (name === 'add') {
            if (sources.length >= 6) { ui.toast('Remova uma lista antes de adicionar outra (máximo de 6).'); return; }
            if (!core.validUrl(url) || url.length > 4096) { ui.toast('Informe um endereço HTTP ou HTTPS válido.'); return; }
            if (/^https?:\/\/[^/?#]+$/i.test(url)) { url += '/'; }
            for (i = 0; i < sources.length; i++) {
                if (sources[i].url === url) { ui.toast('Esta lista já foi adicionada'); return; }
            }
            host = url.split('/')[2];
            sources.push({name: host, url: url, id: String(new Date().getTime())});
            save('sources', sources);
            view = 'home';
        } else if (name === 'remove') {
            source = sources[value];
            if (!source) { return; }
            prefix = source.id + ':';
            sources.splice(value, 1);
            core.remove('cache.' + source.id);
            favorites = favorites.filter(unrelated);
            history = history.filter(unrelated);
            save('sources', sources);
            save('favorites', favorites);
            save('history', history);
            restoreMarks();
        } else if (name === 'epg') {
            if (url && !core.validUrl(url)) { ui.toast('Endereço do guia inválido'); return; }
            epg = url;
            save('epg', epg);
        } else if (name === 'bridge') {
            url = url.replace(/\/$/, '');
            if (url && !core.validBridge(url)) { ui.toast('Use o endereço local completo mostrado no Termux.'); return; }
            if (!save('bridge', url)) { return; }
            bridge = url;
        }
        refresh(true);
    }

    function action(name, value) {
        var i;
        if (name === 'exit') { stop(false); core.exit(); return; }
        if (playing) {
            if (name === 'back' || (name === 'player' && value === 'stop')) { stop(false); }
            else if (name === 'player' && value === 'next') { nextEpisode(false); }
            else if (name === 'player') { S.player.command(value); }
            else if (name === 'suburl') {
                if (!core.validUrl(value)) { ui.toast('Endereço de legenda inválido'); }
                else { S.player.command('suburl', value); }
            }
            return;
        }
        if (name === 'menu' || name === 'back') {
            searchId++;
            looking = false;
            if (detail) { closeDetail(); }
            view = name === 'menu' ? value : (view === 'detail' ? previous : 'home');
            if (view === 'search' && query) { search(query); }
            else { render(); }
        } else if (name === 'filter' && filters[view]) {
            if (value.field === 'clear') { filters[view] = {}; }
            else if (value.field === 'year') {
                if (value.value && !/^\d{3,4}$/.test(value.value)) {
                    ui.toast('Informe um ano (2020) ou década (202).'); return;
                }
                filters[view].year = value.value;
            } else if (value.field === 'genre' || value.field === 'sort' || value.field === 'state') {
                filters[view][value.field] = value.value;
            }
            delete filterCache[view];
            render();
        } else if (name === 'testVideo') {
            if (!bridge || !core.validBridge(bridge)) { ui.toast('Configure o Bridge com --test-video primeiro.'); return; }
            play({_sid:'diagnostic', id:'local-test', title:'Teste local H.264', type:'movie', url:bridge + '/test.mp4', _test:true});
        } else if (name === 'open') { open(value); }
        else if (name === 'favorite') { favorite(value); }
        else if (name === 'play') {
            if (value.type === 'series') {
                if (detail && detail.episodes.length) { play(detail.episodes[0]); }
                else if (!detail) { open(value); }
                else { ui.toast('Selecione um episódio disponível'); }
            } else { play(value); }
        } else if (name === 'refresh') { refresh(false); }
        else if (name === 'search') { view = 'search'; search(value); }
        else if (name === 'clear') {
            history = [];
            remembered = {};
            filterCache = {};
            for (i in active) {
                if (active.hasOwnProperty(i)) { decorate(active[i]); }
            }
            save('history', history);
            render();
            ui.toast('Histórico apagado');
        } else if (/^(add|epg|bridge|remove)$/.test(name)) { configure(name, value); }
    }

    function restoreMarks() {
        var i;
        marked = {};
        remembered = {};
        active = {};
        for (i = 0; i < favorites.length; i++) { marked[favorites[i].key] = true; }
        for (i = 0; i < history.length; i++) { remembered[history[i].key] = history[i]; }
    }

    S.start = function () {
        view = 'home';
        filters = {movies:{}, series:{}}; filterCache = {};
        looking = opening = false;
        pages = {};
        results = [];
        query = '';
        sources = core.load('sources', []);
        favorites = core.load('favorites', []);
        history = core.load('history', []);
        epg = core.load('epg', '');
        bridge = core.load('bridge', '');
        restoreMarks();
        ui.init(action);
        core.init(ui.key);
        refresh(true);
    };

    S.destroy = function () {
        searchId++;
        filterCache = {};
        cancelRefresh();
        closeDetail();
        if (playing) { playId++; remember(false); playing = null; }
        S.player.destroy();
        ui.destroy();
        core.destroy();
        pages = lists = active = results = live = null;
    };
}(window.Saimo = window.Saimo || {}));
