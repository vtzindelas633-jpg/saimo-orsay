/* Saimo TV / Orsay. O foco é lógico: a TV mantém o cursor em #remote. */
(function (S) {
    'use strict';
    var pages = ['home', 'search', 'live', 'movies', 'series', 'favorites', 'history', 'settings'];
    var labels = ['Início', 'Buscar', 'Ao vivo', 'Filmes', 'Séries', 'Favoritos', 'Histórico', 'Ajustes'];
    var kinds = {live:'Ao vivo', movie:'Filme', episode:'Episódio', series:'Série'};
    var action, view, data, rows, pos, positions = {}, cards = [], options, buttons;
    var tab = 0, menu = false, cursor = 0, popup, state, control, controls;
    var clockTimer, toastTimer, hideTimer, imageTimer, sceneTimer;

    function el(id) { return document.getElementById(id); }
    function write(node, value) {
        var valueText = String(value || '');
        if (node.textContent !== valueText) { node.textContent = valueText; }
    }
    function text(id, value) { write(el(id), value); }
    function visible(node, show, display) { node.style.display = show ? display || 'block' : 'none'; }
    function show(id, flag) { visible(el(id), flag); }
    function add(parent, tag, cls, value) {
        var node = document.createElement(tag);
        node.className = cls;
        if (value) { write(node, value); }
        parent.appendChild(node);
        return node;
    }
    function bound(n, len) { return Math.max(0, Math.min(n, len - 1)); }
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function duration(seconds) {
        var s = Math.max(0, Math.floor(seconds || 0));
        return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
    }
    function progress(node, value, total) {
        node.style.width = (total > 0 ? Math.max(0, Math.min(100, 100 * value / total)) : 0) + '%';
    }
    function clock() {
        var now = new Date();
        text('clock', pad(now.getHours()) + ':' + pad(now.getMinutes()));
    }
    function fit() {
        var x = window.innerWidth || 1280, y = window.innerHeight || 720;
        var scale = 'scale(' + (x / 1280) + ',' + (y / 720) + ')';
        el('stage').style.webkitTransform = el('stage').style.transform = scale;
    }
    function toast(message) {
        clearTimeout(toastTimer);
        text('message', message);
        show('message', true);
        toastTimer = setTimeout(function () { show('message', false); }, 4400);
    }
    function choices(id, items, selected) {
        var parent = el(id), i;
        while (parent.childNodes.length > items.length) { parent.removeChild(parent.lastChild); }
        for (i = 0; i < items.length; i++) {
            var node = parent.childNodes[i] || add(parent, 'span', '');
            node.className = 'button' + (i === selected ? ' focus' : '');
            write(node, items[i][0]);
        }
    }
    function tabs() {
        var i;
        el('menu').className = menu ? 'expanded' : '';
        show('scrim', menu);
        for (i = 0; i < pages.length; i++) {
            el('tabs').childNodes[i].className = 'tab' + (i === tab ? ' selected' : '') +
                (menu && i === cursor ? ' focus' : '');
        }
    }
    function guide() {
        var node = el('guide');
        write(node, '');
        function hint(color, letter, word) {
            add(node, 'b', color, letter);
            add(node, 'span', '', word);
        }
        if (data.filter) { hint('', '1', 'Filtros'); }
        if (rows.length > 1) { hint('', '0', view === 'detail' ? 'Temporadas' : 'Categorias'); }
        if (rows.length || view === 'detail') { hint('red', 'A', 'Favorito'); }
        hint('green', 'B', 'Buscar');
        hint('yellow', 'C', 'Atualizar');
        if (view !== 'settings') { hint('blue', 'D', 'Ajustes'); }
    }

    // O navegador gerencia a cache. Cada slot só recebe um src quando visível
    // e após uma breve pausa nas teclas. Remover o atributo evita pedir a página.
    function picture(img, url) {
        if (url) {
            var size = img.id === 'scene' ? (img.className === 'portrait' ? 'w342' : 'w780') : 'w185';
            url = String(url).replace(/^(https?:\/\/image\.tmdb\.org\/t\/p\/)(?:w[0-9]+|original)\//i, '$1' + size + '/');
        }
        var source = url && /^https?:\/\//i.test(url) ? S.core.media(url) : '';
        if ((img.getAttribute('src') || '') === source && !img._saimoFailed) { return; }
        if (img._saimoFailed && img._saimoFailed === source && img._saimoRetry > +new Date()) { return; }
        img._saimoFailed = null;
        visible(img, false);
        if (img.id !== 'scene') { visible(img.previousSibling, true); }
        img.onload = img.onerror = null;
        img.removeAttribute('src');
        if (!source) { return; }
        img.onload = function () {
            if (img.id !== 'scene') { visible(img.previousSibling, false); }
            visible(img, true);
        };
        img.onerror = function () { img._saimoFailed = source; img._saimoRetry = +new Date() + 30000; visible(img, false); };
        img.src = source;
    }
    function releaseArt() {
        clearTimeout(imageTimer);
        clearTimeout(sceneTimer);
        picture(el('scene'), '');
        for (var i = 0; i < cards.length; i++) { picture(cards[i].img, ''); }
    }
    function card() {
        var node = add(el('cards'), 'div', 'card');
        return {
            node:node, fallback:add(node, 'div', 'fallback'), img:add(node, 'img', ''),
            name:add(node, 'div', 'name single'), saved:add(node, 'div', 'saved'), bar:add(node, 'div', 'bar')
        };
    }
    function row() { return rows[pos.row]; }
    function item() { return row() && row().items[pos.col]; }
    function pageSize() {
        return row() && (view === 'detail' || row().items[0].type === 'live') ? 4 : 6;
    }
    function rail() {
        var size = pageSize(), offset = Math.floor(pos.col / size) * size, i;
        var list = row().items, counter = (pos.col + 1) + ' / ' + list.length;
        pos.rowTitle = row().title;
        pos.selected = item().id;
        pos.source = item()._sid;
        text('rowTitle', row().title);
        text('counter', (rows.length > 1 ? (pos.row + 1) + ' de ' + rows.length + '    •    ' : '') + counter);
        text('nextRow', rows[pos.row + 1] ? 'A seguir   /   ' + rows[pos.row + 1].title : '');
        for (i = 0; i < cards.length; i++) {
            var c = cards[i], entry = i < size && list[i + offset];
            visible(c.node, !!entry, 'inline-block');
            if (!entry) {
                picture(c.img, '');
                continue;
            }
            c.node.className = 'card' + (size === 4 ? ' wide' : '') +
                (!menu && !pos.actions && i + offset === pos.col ? ' focus' : '');
            var name = entry.title || '';
            write(c.fallback, entry.episode ? 'E' + entry.episode : name.substr(0, 2).toUpperCase());
            write(c.name, name);
            visible(c.saved, entry.favorite);
            progress(c.bar, entry.progress, entry.duration);
            if (c.poster !== entry.poster) { picture(c.img, ''); }
            c.poster = entry.poster;
        }
        clearTimeout(imageTimer);
        imageTimer = setTimeout(function () {
            for (var j = 0; j < size && list[offset + j]; j++) {
                picture(cards[j].img, list[offset + j].poster);
            }
        }, 90);
    }
    function description(entry) {
        var lines = [];
        if (entry.now) { lines.push('Agora · ' + entry.now); }
        if (entry.next) { lines.push('A seguir · ' + entry.next); }
        if (entry.description) { lines.push(entry.description); }
        return lines.join('\n');
    }
    function info(entry) {
        var meta = [kinds[entry.type] || 'Saimo TV'], art = entry.backdrop || entry.poster;
        if (entry.year) { meta.push(entry.year); }
        if (entry.season) { meta.push('T' + entry.season + (entry.episode ? ' E' + entry.episode : '')); }
        if (entry.category) { meta.push(entry.category); }
        if (entry.progress) { meta.push('Visto até ' + duration(entry.progress)); }
        text('title', entry.title);
        text('meta', meta.join('   •   '));
        text('description', description(entry));
        clearTimeout(sceneTimer);
        sceneTimer = setTimeout(function () {
            var scene = el('scene');
            scene.className = entry.backdrop ? '' : 'portrait';
            picture(scene, art);
        }, 165);
    }
    function episodes(series) {
        var list = series.episodes || [], seasons = [], bySeason = {}, i, key, number;
        for (i = 0; i < list.length; i++) {
            number = list[i].season;
            key = 's' + (number || 0);
            if (!bySeason[key]) {
                bySeason[key] = {title:number ? 'Temporada ' + number : 'Episódios', items:[]};
                seasons.push(bySeason[key]);
            }
            bySeason[key].items.push(list[i]);
        }
        return seasons;
    }
    function detail() {
        var entry = data.item, focus = pos.actions || !rows.length;
        buttons = [];
        if (entry.type !== 'series') {
            buttons.push([entry.progress ? 'Retomar' : 'Assistir', 'play', entry]);
        } else if (rows.length) {
            buttons.push(['Episódios', 'episodes']);
        }
        buttons.push([entry.favorite ? 'Remover favorito' : 'Favoritar', 'favorite', entry]);
        if (description(entry)) { buttons.push(['Sinopse', 'synopsis', entry]); }
        buttons.push(['Voltar', 'back']);
        pos.button = bound(pos.button, buttons.length);
        info(focus ? entry : item());
        choices('buttons', buttons, focus && !menu ? pos.button : -1);
    }
    function welcome() {
        var title = labels[tab], desc = 'Nenhum item disponível nesta categoria.';
        buttons = [['Adicionar lista', 'add'], ['Ajustes', 'menu', 'settings']];
        if (view === 'home') {
            title = 'Bem-vindo ao Saimo!';
            desc = 'Adicione uma lista autorizada para assistir a filmes, séries e canais ao vivo.';
            if (data.sources && data.sources.length) {
                title = 'Suas listas';
                desc = 'Nenhum título disponível. Atualize as listas ou verifique suas fontes em Ajustes.';
                buttons[0] = ['Atualizar', 'refresh'];
            }
        } else if (data.filter && (data.filter.genre || data.filter.year || data.filter.sort || data.filter.state)) {
            desc = data.filtering ? 'Filtrando o catálogo…' : 'Nenhum título corresponde aos filtros.';
            buttons = [['Filtros', 'filters'], ['Limpar filtros', 'filterClear']];
        } else if (view === 'search') {
            title = 'Buscar';
            desc = data.query ? 'Nenhum resultado para “' + data.query.substr(0, 60) + '”.' :
                'Pesquise por título entre os filmes, séries e canais das suas listas.';
            buttons = [['Buscar', 'search']];
        } else if (view === 'favorites' || view === 'history') {
            desc = view === 'history' ? 'Os títulos assistidos aparecerão aqui.' :
                'Use a tecla vermelha do controle ou escolha Favoritar nos detalhes de um título.';
            buttons = [['Ir ao início', 'menu', 'home']];
        }
        pos.button = bound(pos.button, buttons.length);
        text('welcomeLabel', 'Saimo TV   /   Orsay Edition');
        text('welcomeTitle', title);
        text('welcomeText', desc);
        choices('startButtons', buttons, menu ? -1 : pos.button);
    }
    function settings() {
        options = [
            ['Adicionar lista', 'add', 'Informe a URL de uma lista M3U, M3U8, catálogo Saimo ou vídeo MP4 autorizado. A fonte fica salva nesta TV.'],
            ['Entrar com Xtream Codes', 'xtream', 'Use o endereço do servidor, o usuário e a senha fornecidos pelo serviço. Os dados ficarão salvos localmente na TV.'],
            ['Atualizar catálogos', 'refresh', 'Recarregue suas fontes e o guia de programação.'],
            ['Guia de programação' + (data.epg ? '   •   ativo' : ''), 'epg', 'Informe a URL do guia XMLTV ou JSON do Saimo. Deixe o campo vazio para desativar o guia.'],
            ['Saimo Legacy Bridge' + (data.bridge ? '   •   ativo' : ''), 'bridge', 'Se a conexão direta falhar, informe o endereço do Bridge na rede local. Deixe vazio para voltar ao acesso direto.'],
            ['Teste local de vídeo', 'testVideo', 'Reproduz um MP4 próprio pelo Bridge iniciado com --test-video. Não consulta fontes externas.'],
            ['Limpar histórico', 'clear', 'Apague o histórico e as posições salvas para continuar assistindo.']
        ];
        var sources = data.sources || [], i;
        for (i = 0; i < sources.length; i++) {
            options.push(['Remover · ' + sources[i].name, 'remove', 'Remova esta fonte da televisão.', i]);
        }
        pos.row = bound(pos.row, options.length);
        var first = Math.max(0, pos.row - 6), parent = el('options');
        write(parent, '');
        for (i = first; i < first + 7 && i < options.length; i++) {
            add(parent, 'div', 'option' + (!menu && i === pos.row ? ' focus' : ''), options[i][0]);
        }
        text('optionTitle', options[pos.row][0]);
        text('optionText', options[pos.row][2]);
        text('section', 'Ajustes     /     ' + (pos.row + 1) + ' de ' + options.length);
    }
    function draw() {
        tabs();
        if (view === 'settings') { settings(); return; }
        if (rows.length) { rail(); }
        if (view === 'detail') { detail(); }
        else if (rows.length) { info(item()); }
        else { welcome(); }
    }
    function display(name, model) {
        var changed = view !== name, detailView = name === 'detail', config = name === 'settings';
        view = name;
        data = model;
        rows = detailView ? episodes(data.item) : data.rows || [];
        if (changed) { menu = false; }
        // Em detalhes, uma nova seleção sempre parte do botão principal.
        if (name !== 'detail') { delete positions.detail; }
        if (!detailView) { tab = pages.indexOf(name); }
        var identity = detailView ? data.item._sid + ':' + data.item.id : view === 'search' ? data.query : '';
        pos = positions[view];
        if (!pos || identity !== pos.identity) {
            pos = positions[view] = {row:0, col:0, button:0, actions:true, identity:identity};
        }
        if (detailView && rows.length && !pos.episodeReady) {
            pos.episodeReady = true;
            for (var i = 0; i < rows.length; i++) {
                for (var j = 0; j < rows[i].items.length; j++) {
                    if (rows[i].items[j].progress > 0) { pos.row = i; pos.col = j; }
                }
            }
        }
        // Uma atualização pode inserir Favoritos ou Continuar antes da fileira ativa.
        if (!config && rows.length && pos.selected) {
            if (!row() || row().title !== pos.rowTitle) {
                for (i = 0; i < rows.length; i++) {
                    if (rows[i].title === pos.rowTitle) { pos.row = i; break; }
                }
            }
            if (row() && row().title === pos.rowTitle) {
                for (i = 0; i < row().items.length; i++) {
                    if (row().items[i].id === pos.selected && row().items[i]._sid === pos.source) {
                        pos.col = i;
                        break;
                    }
                }
            }
        }
        if (popup && popup.mode === 'category') {
            if (changed || !rows.length) { dismiss(); }
            else {
                popup.y = bound(popup.y, rows.length);
                categoryList();
            }
        }
        if (!config) { pos.row = bound(pos.row, rows.length); }
        pos.col = bound(pos.col, row() ? row().items.length : 0);
        if (!detailView || !rows.length) { pos.actions = detailView; }
        var empty = !config && !detailView && !rows.length;
        el('app').className = config ? 'settings' : empty ? 'empty' : detailView ?
            'detail' + (!rows.length ? ' plain' : '') : '';
        if (empty || config || !rows.length) { releaseArt(); }
        var poster = el('brandArt');
        if (empty && !poster.getAttribute('src')) { poster.src = 'images/saimo.png'; }
        if (!empty) { poster.removeAttribute('src'); }
        show('hero', !empty && !config);
        show('settings', config);
        show('welcome', empty);
        show('rail', !!rows.length);
        show('info', !empty && !config);
        show('buttons', detailView);
        text('section', detailView ? 'Detalhes' : labels[tab] + (name === 'search' && data.query ?
            '   /   ' + data.query.substr(0, 40) : data.filter ?
            '   /   ' + (data.filter.genre || 'Todos os gêneros') +
            (data.filter.year ? ' · ' + data.filter.year + (data.filter.year.length === 3 ? '0s' : '') : '') : ''));
        guide();
        draw();
    }

    function dialog(mode, title, help) {
        popup = {mode:mode, x:0, y:0};
        text('prompt', title);
        text('keys', '');
        text('help', help);
        el('modal').className = mode === 'confirm' ? 'short' : '';
        el('field').className = mode === 'read' ? 'long' : '';
        show('field', mode !== 'confirm');
        show('modal', true);
    }
    function dismiss() {
        popup = null;
        show('modal', false);
        text('field', '');
    }
    function confirm(title, command, value) {
        dialog('confirm', title, 'RETURN para cancelar');
        popup.options = [['Cancelar'], ['Confirmar']];
        popup.command = command;
        popup.value = value;
        choices('keys', popup.options, 0);
    }
    function synopsis(entry) {
        if (!description(entry)) { toast('Sinopse indisponível.'); return; }
        dialog('read', entry.title, 'Use cima e baixo para ler. OK para fechar.');
        text('field', description(entry));
        el('field').scrollTop = 0;
    }
    function field() {
        var p = popup;
        text('field', (p.secret ? new Array(p.value.length + 1).join('•') : p.value) + '|');
        el('field').scrollLeft = el('field').scrollWidth;
    }
    // Disposição QWERTY do VirtualKeyboard do Saimo, ampliada para URLs.
    function layout() {
        var p = popup, i, j, row, node;
        p.keys = ['1234567890', 'qwertyuiop', 'asdfghjklç', 'zxcvbnm-.@',
            p.extra ? "!$*(),'[];" : ':/?&=%_+#~',
            ['Aa', p.extra ? '123' : '!$*', 'Espaço', 'Apagar', 'Limpar', p.submit]];
        text('keys', '');
        for (i = 0; i < p.keys.length; i++) {
            row = add(el('keys'), 'div', '');
            if (typeof p.keys[i] === 'string') {
                p.keys[i] = (p.upper ? p.keys[i].toUpperCase() : p.keys[i]).split('');
            }
            for (j = 0; j < p.keys[i].length; j++) {
                node = add(row, 'span', 'key', p.keys[i][j]);
                if (i === p.keys.length - 1) { node.style.width = '109px'; }
            }
        }
        focusKey();
    }
    function focusKey() {
        var p = popup;
        if (p.node) { p.node.className = 'key'; }
        p.node = el('keys').childNodes[p.y].childNodes[p.x];
        p.node.className = 'key focus';
    }
    function keyboard(title, value, submit, done, secret) {
        dialog('type', title, '');
        add(el('help'), 'b', 'red', 'A');
        add(el('help'), 'span', '', 'Apagar   ');
        add(el('help'), 'b', 'green', 'B');
        add(el('help'), 'span', '', submit + '     •     RETURN para cancelar');
        popup.value = value;
        popup.done = done;
        popup.submit = submit;
        popup.secret = secret;
        layout();
        field();
    }
    function input(command) {
        var fields = {
            add:['URL da lista ou do catálogo', 'https://', 'Adicionar'],
            search:['O que vamos assistir?', data.query || '', 'Buscar'],
            bridge:['Endereço do Bridge com código', data.bridge || 'http://', 'Salvar'],
            epg:['Endereço do guia XMLTV ou Saimo', data.epg || 'https://', 'Salvar'],
            suburl:['URL da legenda externa', 'https://', 'Aplicar']
        }, parts = fields[command];
        keyboard(parts[0], parts[1], parts[2], function (value) { action(command, value); });
    }
    function xtream() {
        keyboard('Servidor Xtream (inclua a porta)', 'https://', 'Avançar', function (host) {
            if (!/^https?:\/\/[^\s\/?#@]+(\/[^\s?#]*)?$/i.test(host)) {
                toast('Informe o endereço do servidor, incluindo http:// ou https://.');
                return;
            }
            keyboard('Usuário Xtream', '', 'Avançar', function (user) {
                if (!user) { toast('Informe o usuário.'); return; }
                keyboard('Senha Xtream', '', 'Adicionar', function (password) {
                    if (!password) { toast('Informe a senha.'); return; }
                    action('add', host.replace(/\/+$/, '') + '/get.php?username=' + encodeURIComponent(user) +
                        '&password=' + encodeURIComponent(password) + '&type=m3u_plus&output=m3u8');
                }, true);
            });
        });
    }
    function filterState(value) {
        return value === 'favorite' ? 'Favoritos' : value === 'history' ? 'No histórico' :
            value === 'unseen' ? 'Fora do histórico' : 'Todos';
    }
    function filterMenu() {
        var rule = data.filter || {};
        dialog('filter', 'Filtros do catálogo', 'Setas para escolher · OK para alterar · RETURN para voltar');
        show('field', false);
        popup.options = ['Gênero: ' + (rule.genre || 'Todos'), 'Ano ou década: ' + (rule.year || 'Todos'),
            'Ordem: ' + (rule.sort === 'title' ? 'A–Z' : rule.sort === 'year' ? 'Mais recentes' : 'Original'),
            'Coleção: ' + filterState(rule.state), 'Limpar filtros'];
        filterOptions();
    }
    function filterOptions() {
        var i;
        text('keys', '');
        for (i = 0; i < popup.options.length; i++) {
            add(el('keys'), 'div', 'option' + (i === popup.y ? ' focus' : ''), popup.options[i]);
        }
    }
    function dialogKey(key) {
        var p = popup, column = key === 'left' ? -1 : key === 'right' ? 1 : 0;
        var line = key === 'up' ? -1 : key === 'down' ? 1 : 0, label;
        if (key === 'back') { dismiss(); return; }
        if (p.mode === 'filter') {
            if (key === 'ok') {
                var rule = data.filter || {}, choice = p.y;
                dismiss();
                if (choice === 0 || choice === 1) {
                    keyboard(choice === 0 ? 'Gênero (vazio = todos)' : 'Ano: 2020 ou década: 202',
                        choice === 0 ? rule.genre || '' : rule.year || '', 'Aplicar', function (value) {
                            action('filter', {field:choice === 0 ? 'genre' : 'year', value:value});
                        });
                } else if (choice === 2) {
                    action('filter', {field:'sort',value:!rule.sort ? 'title' : rule.sort === 'title' ? 'year' : ''});
                } else if (choice === 3) {
                    action('filter', {field:'state',value:!rule.state ? 'favorite' : rule.state === 'favorite' ? 'history' : rule.state === 'history' ? 'unseen' : ''});
                } else { action('filter',{field:'clear'}); }
            } else { p.y = bound(p.y + line, p.options.length); filterOptions(); }
        } else if (p.mode === 'category') {
            if (key === 'ok') {
                pos.actions = false;
                pos.row = p.y;
                pos.col = 0;
                dismiss();
                draw();
            } else {
                p.y = bound(p.y + line + (key === 'ff' ? 10 : key === 'rew' ? -10 : 0), rows.length);
                categoryList();
            }
        } else if (p.mode === 'read') {
            if (key === 'ok') { dismiss(); }
            else { el('field').scrollTop += line * 300; }
        } else if (p.mode === 'confirm') {
            p.x = bound(p.x + column, 2);
            choices('keys', p.options, p.x);
            if (key === 'ok') {
                dismiss();
                if (p.x) { action(p.command, p.value); }
            }
        } else if (line || column) {
            p.y = (p.y + line + p.keys.length) % p.keys.length;
            var length = p.keys[p.y].length;
            p.x = line ? bound(p.x, length) : (p.x + column + length) % length;
            focusKey();
        } else {
            if (key === 'ok') { label = p.keys[p.y][p.x]; }
            else if (key === 'red') { label = 'Apagar'; }
            else if (key === 'green') { label = p.submit; }
            else if (/^[0-9]$/.test(key)) { label = key; }
            else { return; }
            if (label === p.submit) { dismiss(); p.done(p.value); return; }
            if (label === 'Aa') { p.upper = !p.upper; layout(); }
            else if (label === '!$*' || label === '123') { p.extra = !p.extra; layout(); }
            else if (label === 'Apagar') { p.value = p.value.slice(0, -1); }
            else if (label === 'Limpar') { p.value = ''; }
            else if (p.value.length < 2048) { p.value += label === 'Espaço' ? ' ' : label; }
            field();
        }
    }

    function transport() {
        controls = [['−10 s', 'rew'], [state.paused ? 'Continuar' : 'Pausar', state.paused ? 'play' : 'pause'],
            ['+30 s', 'ff'], ['Áudio', 'audio'], ['Legenda', 'subtitle'], ['+ URL', 'suburl'],
            ['Qualidade', 'quality'], ['Próximo', 'next'], ['Sair', 'stop']];
        choices('transport', controls, control);
    }
    function osd() {
        clearTimeout(hideTimer);
        show('player', true);
        el('captions').style.bottom = '275px';
        transport();
        if (!state.paused) {
            hideTimer = setTimeout(function () {
                show('player', false);
                el('captions').style.bottom = '54px';
                control = 1;
            }, 5400);
        }
    }
    function player(next) {
        var previous = state;
        state = next;
        show('app', !state);
        if (!state) {
            clearTimeout(hideTimer);
            show('player', false);
            show('captions', false);
            if (popup) { dismiss(); }
            if (previous && view) { draw(); }
            return;
        }
        if (!previous) {
            clearTimeout(toastTimer);
            show('message', false);
            releaseArt();
            control = 1;
        }
        if (view === 'detail' && state.id && (!previous || previous.id !== state.id)) {
            for (var i = 0; i < rows.length; i++) {
                for (var j = 0; j < rows[i].items.length; j++) {
                    if (rows[i].items[j].id === state.id) {
                        pos.row = i;
                        pos.col = j;
                        pos.actions = false;
                        break;
                    }
                }
            }
        }
        text('playStatus', state.status);
        text('playTitle', state.title);
        text('tracks', 'Áudio · ' + (state.audio || 'Padrão') + '     /     Legenda · ' +
            (state.subtitle || 'Desativada') + '     /     Qualidade · ' + (state.quality || 'Auto'));
        text('elapsed', duration(state.position) + (state.duration > 0 ? ' / ' + duration(state.duration) : ''));
        progress(el('played'), state.position, state.duration);
        text('caption', state.caption);
        show('captions', !!state.caption);
        if (!previous || previous.status !== state.status || previous.paused !== state.paused ||
            previous.title !== state.title) { osd(); }
    }
    function playKey(key) {
        var command;
        if (key === 'back' || key === 'stop') { action('player', 'stop'); return; }
        if (key === 'left' || key === 'right') { control = bound(control + (key === 'left' ? -1 : 1), controls.length); }
        if (key === 'ok' && el('player').style.display !== 'none') { command = controls[control][1]; }
        else if (key === 'play' || key === 'pause' || key === 'rew' || key === 'ff') { command = key; }
        osd();
        if (command === 'suburl') { input('suburl'); }
        else if (command) { action('player', command); }
    }

    function choosePage(name) {
        menu = false;
        action('menu', name);
        if (name === 'search') { input('search'); }
    }
    function select(command, value) {
        if (command === 'filters') { filterMenu(); }
        else if (command === 'filterClear') { action('filter',{field:'clear'}); }
        else if (command === 'episodes') { pos.actions = false; draw(); }
        else if (command === 'synopsis') { synopsis(value); }
        else if (command === 'menu') { choosePage(value); }
        else if (command === 'xtream') { xtream(); }
        else if (command === 'remove') { confirm('Remover esta lista?', command, value); }
        else if (command === 'clear') { confirm('Limpar o histórico?', command); }
        else if (/^(search|add|epg|bridge)$/.test(command)) { input(command); }
        else { action(command, value); }
    }
    function key(name) {
        if (name === 'exit') { action('exit'); return; }
        if (popup) { dialogKey(name); return; }
        if (state) { playKey(name); return; }
        if (!view) { return; }
        var y = name === 'up' ? -1 : name === 'down' ? 1 : 0;
        var x = name === 'left' ? -1 : name === 'right' ? 1 : 0;
        var page = name === 'rew' ? -1 : name === 'ff' ? 1 : 0;
        var details = view === 'detail', target = details ? data.item : item(), choice;
        if (menu) {
            if (name === 'ok') { choosePage(pages[cursor]); return; }
            if (name === 'right' || name === 'back') { menu = false; }
            cursor = bound(cursor + y, pages.length);
            draw();
            return;
        }
        if (name === 'back') {
            if (details && !pos.actions) { pos.actions = true; draw(); }
            else if (view === 'home') { confirm('Sair do Saimo TV?', 'exit'); }
            else { action('back'); }
            return;
        }
        if (name === '1' && data.filter) { filterMenu(); return; }
        if (name === '0' && rows.length > 1) { categories(); return; }
        if (name === 'blue') { choosePage('settings'); return; }
        if (name === 'green') { choosePage('search'); return; }
        if (name === 'yellow') { action('refresh'); return; }
        if (name === 'red' && target) { action('favorite', target); return; }
        if (name === 'info' && target) { synopsis(details && !pos.actions ? item() : target); return; }
        if (name === 'play' && target) {
            action('play', details && rows.length ? item() : target);
            return;
        }
        if (x < 0 && (view === 'settings' || (rows.length && !pos.actions ? pos.col === 0 : pos.button === 0))) {
            menu = true;
            cursor = tab;
            draw();
            return;
        }
        if (view === 'settings') {
            if (name === 'ok') {
                choice = options[pos.row];
                select(choice[1], choice[3]);
                return;
            }
            pos.row = bound(pos.row + y + page * 7, options.length);
        } else if (pos.actions || !rows.length) {
            if (name === 'ok') {
                choice = buttons[pos.button];
                select(choice[1], choice[2]);
                return;
            }
            if (y > 0 && rows.length) { pos.actions = false; }
            pos.button = bound(pos.button + x, buttons.length);
        } else {
            if (name === 'ok') { action(details ? 'play' : 'open', item()); return; }
            if (y < 0 && pos.row === 0) {
                if (details) { pos.actions = true; }
                else if (view === 'search') { input('search'); return; }
                else { menu = true; cursor = tab; }
            }
            pos.row = bound(pos.row + y, rows.length);
            pos.col = bound(pos.col + x + page * pageSize(), row().items.length);
        }
        draw();
    }
    function categories() {
        dialog('category', view === 'detail' ? 'Temporadas' : 'Categorias', 'Avançar e retroceder pulam dez linhas. OK para abrir.');
        show('field', false);
        popup.y = pos.row;
        categoryList();
    }
    function categoryList() {
        var first = Math.max(0, popup.y - 5), i;
        text('keys', '');
        for (i = first; i < first + 7 && i < rows.length; i++) {
            add(el('keys'), 'div', 'option' + (i === popup.y ? ' focus' : ''), (i + 1) + '  ·  ' + rows[i].title);
        }
    }
    function init(callback) {
        var i, node;
        action = callback;
        fit();
        window.addEventListener('resize', fit, false);
        clock();
        clockTimer = setInterval(clock, 20000);
        for (i = 0; i < labels.length; i++) {
            node = add(el('tabs'), 'div', 'tab');
            add(node, 'i', '').style.backgroundPosition = (-32 * i) + 'px 0';
            add(node, 'span', '', labels[i]);
        }
        for (i = 0; i < 6; i++) { cards.push(card()); }
    }
    function destroy() {
        clearInterval(clockTimer);
        clearTimeout(toastTimer);
        clearTimeout(hideTimer);
        window.removeEventListener('resize', fit, false);
        releaseArt();
        dismiss();
        show('app', true);
        show('message', false);
        show('loading', false);
        show('player', false);
        show('captions', false);
        while (el('cards').firstChild) { el('cards').removeChild(el('cards').firstChild); }
        text('tabs', '');
        el('brandArt').removeAttribute('src');
        cards = [];
        positions = {};
        menu = false;
        action = view = data = rows = buttons = options = state = null;
    }
    S.ui = {init:init, key:key, show:display, player:player, toast:toast,
        busy:function (value) { show('loading', value); }, destroy:destroy};
}(window.Saimo = window.Saimo || {}));
