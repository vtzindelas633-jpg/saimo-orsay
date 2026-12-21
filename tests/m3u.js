'use strict';
// Parser M3U/EXTINF com lista sintética. Nenhum stream, lista ou credencial real.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = 'https://example.test/';
const replies = {};
const S = {core: {
    get(url, fn) {
        const timer = setImmediate(() => {
            if (url in replies) fn(null, replies[url]);
            else fn('HTTP 404', '');
        });
        return () => clearImmediate(timer);
    },
    media: url => url
}};
const context = vm.createContext({
    window: {Saimo: S}, Saimo: S,
    setTimeout, setInterval, clearTimeout, clearInterval,
    document: {getElementById: () => null}
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app', 'js', 'catalog.js'), 'utf8'), context);
function load(url) {
    return new Promise((ok, fail) => {
        S.catalog.load({url}, (err, value) => err ? fail(new Error(err)) : ok(value));
    });
}

async function main() {
    const url = root + 'lista.m3u';
    replies[url] = [
        '#EXTM3U',
        // Formatos citados no README: T01E02, 1x02 e S01E02, fora de ordem.
        '#EXTINF:-1 group-title="Séries",Maré Alta T01E02', root + 'mare-t1e2.mp4',
        '#EXTINF:-1 group-title="Séries",Maré Alta T01E01', root + 'mare-t1e1.mp4',
        '#EXTINF:-1 group-title="Séries",Maré Alta 1x03', root + 'mare-1x3.mp4',
        // Sem group-title: não pode virar uma segunda série "Maré Alta".
        '#EXTINF:-1,Maré Alta S02E01', root + 'mare-s2e1.mp4',
        // Título com vírgula fora das aspas e fallback para tvg-name.
        '#EXTINF:-1,Filme, com vírgula', root + 'filme.mp4',
        '#EXTINF:-1 tvg-name="Nome TVG",', root + 'tvg.m3u8',
        // Categoria pela linha EXTGRP.
        '#EXTINF:-1,Canal Grupo', '#EXTGRP:Notícias', root + 'canal.m3u8',
        // Mesmo episódio repetido vira variante, não episódio novo.
        '#EXTINF:-1,Duplicado S01E01', root + 'dup-a.mp4',
        '#EXTINF:-1,Duplicado S01E01', root + 'dup-b.mp4',
        ''
    ].join('\n');
    const list = await load(url);
    const series = list.filter(item => item.type === 'series');
    assert.equal(series.length, 2, 'séries: Maré Alta e Duplicado');
    const mare = series[0];
    assert.equal(mare.title, 'Maré Alta');
    assert.equal(mare.category, 'Séries');
    // JSON porque os objetos nascem no contexto vm (outro realm).
    assert.equal(JSON.stringify(mare.episodes.map(ep => [ep.season, ep.episode])),
        '[[1,1],[1,2],[1,3],[2,1]]', 'episódios agrupados e ordenados');
    assert.equal(mare.episodes[3].url, root + 'mare-s2e1.mp4');
    const filme = list.find(item => item.title === 'Filme, com vírgula');
    assert.equal(filme.type, 'movie');
    const tvg = list.find(item => item.title === 'Nome TVG');
    assert.equal(tvg.type, 'live');
    const canal = list.find(item => item.title === 'Canal Grupo');
    assert.equal(canal.category, 'Notícias');
    const duplicado = series[1];
    assert.equal(duplicado.episodes.length, 1);
    assert.equal(duplicado.episodes[0].variants.length, 2);
    console.log('Parser M3U/EXTINF e agrupamento de episódios OK');
}
main().catch(err => { console.error(err); process.exit(1); });
