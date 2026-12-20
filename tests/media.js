'use strict';
// Fixtures em memória. Nenhum pedido HTTP, stream real ou chave de acesso.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = 'https://example.test/';
const replies = {}, requests = [], calls = [], plugin = {}, timers = new Map();
let time = Date.UTC(2026, 1, 1, 17), seq = 0, last, error, ended;
function later(fn, delay) {
    const id = ++seq;
    timers.set(id, {fn, delay});
    return id;
}
function run(delay) {
    const entry = Array.from(timers).find(([, item]) => item.delay === delay);
    assert.ok(entry, 'temporizador ausente ' + delay);
    timers.delete(entry[0]);
    entry[1].fn();
}
const S = {core: {
    get(url, fn) {
        requests.push(url);
        const timer = setImmediate(() => {
            if (url in replies) fn(null, replies[url]);
            else fn('HTTP 404', '');
        });
        return () => clearImmediate(timer);
    },
    media: url => url,
    screenSaver: on => calls.push(['screenSaver', on])
}};
const context = vm.createContext({
    window: {Saimo: S}, Saimo: S,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [time])); } },
    document: {getElementById: id => id === 'pluginPlayer' && plugin},
    setTimeout: later, setInterval: later,
    clearTimeout: id => timers.delete(id), clearInterval: id => timers.delete(id)
});
for (const file of ['catalog.js', 'player.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'app', 'js', file), 'utf8'), context);
}
function invoke(name, ...args) {
    return new Promise((ok, fail) => {
        S.catalog[name](...args, (err, value) => err ? fail(new Error(err)) : ok(value));
    });
}
function load(url) { return invoke('load', {url}); }
function event(name) {
    assert.equal(typeof plugin[name], 'string');
    return plugin[name].split('.').reduce((a, key) => a[key], context);
}
function callback(type, value) {
    if (type === 'state') last = value;
    if (type === 'error') error = value;
    if (type === 'end') ended = true;
}
function called(...args) { assert.ok(calls.some(c => JSON.stringify(c) === JSON.stringify(args)), args.join(' ')); }

async function main() {
    const guide = root + 'epg-leve.json', m3u = root + 'media/channels.m3u', channel = root + 'catalogo.txt';
    replies[channel] = 'canal: Notícias\ncategoria: TV\nlogo: ' + root + 'tv.png\nfonte: ' + root +
        'a.m3u8\nqualidade: HD\nfonte: ' + root + 'b.m3u8\nchave: bloqueada\ncanal: Vídeo\nfonte: ' +
        root + 'c.mpd\ncanal: Restrito\nfonte: ' + root + 'd.mp4\nreferer: exigido';
    const list = await load(channel);
    assert.equal(list.length, 1);
    assert.equal(list[0].variants.length, 1);
    assert.equal(list[0].variants[0].label, 'HD');
    assert.equal(list[0].poster, root + 'tv.png');
    replies[root + 'public.json'] = JSON.stringify([
        {name:'Canal aberto',url:'/public.m3u8',logo:'/public.png',category:'Educação'},
        {name:'Protegido',url:'/protected.m3u8',drm:true}
    ]);
    const publicList = await load(root + 'public.json');
    assert.equal(publicList.length,1);
    assert.equal(publicList[0].url,root + 'public.m3u8');
    assert.equal(publicList[0].poster,root + 'public.png');
    replies[root + 'guia.txt'] = 'meuguia\tNoticias\tN1';
    replies[guide] = JSON.stringify({m: {N1: [
        [time / 1000 - 15, time / 1000 + 15, 'Agora'], [time / 1000 + 15, time / 1000 + 50, 'Depois']
    ]}});
    await invoke('epg', guide, list);
    assert.equal(list[0].now, 'Agora');
    assert.equal(list[0].next, 'Depois');
    replies[m3u] = '#EXTM3U\n#EXTINF:-1 group-title="TV, Brasil" tvg-id="local",TV 1\n../tv.m3u8\n' +
        '#EXTINF:250,Filme\nv.mp4\n#EXTINF:-1,Um S01E02\ne2.mp4\n#EXTINF:-1,Um S01E01\ne1.mp4\n' +
        '#EXTINF:-1,Bloqueado\njavascript:alert(1)\n#EXTINF:-1,Bloqueado\n' + root + 'v.ts|arg=1';
    const parsed = await load(m3u);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0].url, root + 'tv.m3u8');
    assert.equal(parsed[0].category, 'TV, Brasil');
    assert.equal(parsed[1].type, 'movie');
    assert.equal(parsed[2].type, 'series');
    assert.equal(parsed[2].episodes[0].url, root + 'media/e1.mp4');
    assert.equal(parsed[2].episodes[1].seriesId, parsed[2].id);
    replies[root + 'tv.xml'] = '<tv><programme channel="local" start="20260201130000 -0300" stop="20260201150000 -0300">' +
        '<title>A &amp; B</title></programme></tv>';
    await invoke('epg', root + 'tv.xml', parsed);
    assert.equal(parsed[0].now, 'A & B');
    await assert.rejects(load(root + 'missing'), /404/);
    await assert.rejects(load('file:///app'), /inválido/);
    S.catalog.load({url: m3u}, () => assert.fail('pedido cancelado respondeu'))();
    const direct = load(root + 'direct.mp4');
    run(1);
    assert.equal((await direct)[0].type, 'movie');
    assert.ok(!requests.includes(root + 'direct.mp4'));

    const base = root + 'vod/';
    replies[base + 'indice.txt'] = 'base: 0 ' + root + 'assets/\n#\t1\t1';
    replies[base + 'busca.txt'] = '1 Série\ts\t#\t2020\n2 Filme\tf\t#\n1917\tf\t#\t2019\n(2007)\tf\t#\t2007';
    replies[base + 'fichas.txt'] = 'capa: ' + root + 'img\ns\t1 Série\t1\t/serie.png\tDrama,TV';
    replies[base + 'filmes-%23.txt'] = '2 Filme\tdub=0:1001\tleg=0:1002';
    replies[base + 'series-%23.txt'] = '1 Série\t2020\t0\t2';
    replies[base + 'series-%23-0.txt'] = '@1 Série\t2020\n1\t1\tdub\t0:ep1\n1\t1\tleg\t0:ep1-leg\n2\t1\tdub\t0:ep2';
    replies[base + 'destaques.txt'] = 'fila\tEm alta\ns\t1 Série\t#\t2020\t/serie.png';
    const titles = await load(base + 'indice.txt');
    assert.equal(titles[0].poster, root + 'img/serie.png');
    assert.equal(titles[0].category, 'Drama');
    assert.equal(titles[0].genres.length, 2);
    assert.equal(titles[0].features[0].title, 'Em alta');
    assert.equal(titles[1].url, undefined);
    assert.equal(titles.length,3);
    assert.equal(titles[2].title,'1917');
    const movie = await invoke('resolve', titles[1]);
    assert.equal(movie.url, root + 'assets/1001.mp4');
    assert.equal(movie.variants.length, 2);
    const episodes = await invoke('episodes', titles[0]);
    assert.equal(episodes.length, 2);
    assert.equal(episodes[0].variants.length, 2);
    assert.equal(episodes[1].season, 2);

    const query = '?username=test&password=a%2Bb', api = root + 'player_api.php' + query, action = api + '&action=get_';
    replies[api] = '{"user_info":{"auth":1,"status":"Active"}}';
    replies[action + 'live_categories'] = '[{"category_id":3,"category_name":"TV"}]';
    replies[action + 'live_streams'] = '[{"stream_id":5,"name":"TV","category_id":3}]';
    replies[action + 'vod_streams'] = '[{"stream_id":8,"name":"Movie","container_extension":"mp4"}]';
    replies[action + 'series'] = '[{"series_id":1,"name":"Show"}]';
    replies[action + 'series_info&series_id=1'] = '{"episodes":{"1":[{"id":7,"episode_num":1,"container_extension":"mp4"}]}}';
    const xt = await load(root + 'get.php' + query + '&type=m3u_plus');
    assert.equal(xt[0].url, root + 'live/test/a%2Bb/5.m3u8');
    assert.equal(xt[1].url, root + 'movie/test/a%2Bb/8.mp4');
    assert.equal((await invoke('episodes', xt[2]))[0].url, root + 'series/test/a%2Bb/7.mp4');
    replies[api] = '{"user_info":{"auth":0}}';
    await assert.rejects(load(api), /incorretas/);

    const media = root + 'master.m3u8';
    replies[media] = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720\nhd/index.m3u8';
    const hls = (await load(media))[0];
    assert.equal(hls.type, 'live');
    S.player.play(movie, 0, callback);
    assert.match(error, /Orsay/);
    error = '';
    for (const name of ['Play', 'ResumePlay', 'SetDisplayArea', 'SetTotalBufferSize', 'Pause', 'Resume',
        'JumpForward', 'JumpBackward', 'Stop', 'GetTotalNumOfStreamID', 'SetStreamID', 'GetDuration']) {
        plugin[name] = (...args) => {
            calls.push([name, ...args]);
            return name === 'GetDuration' ? 123000 : name === 'GetTotalNumOfStreamID' ? 2 : 1;
        };
    }
    plugin.GetVideoWidth = () => 640;
    plugin.GetVideoHeight = () => 480;
    plugin.GetStreamLanguageInfo = (type, track) => track === 0 ? 'por' : 'eng';
    S.player.play(movie, 15, callback);
    called('ResumePlay', movie.url, 15);
    called('SetDisplayArea', 0, 0, 960, 540);
    event('OnStreamInfoReady')();
    called('SetDisplayArea', 120, 0, 720, 540);
    event('OnCurrentPlayTime')(16400);
    assert.equal(last.position, 16);
    assert.equal(last.duration, 123);
    const old = last;
    S.player.command('pause');
    assert.equal(last.paused, true);
    assert.equal(old.paused, false);
    for (const command of ['play', 'ff', 'rew', 'audio', 'subtitle']) S.player.command(command);
    called('Resume');
    called('JumpForward', 30);
    called('JumpBackward', 10);
    called('SetStreamID', 1, 1);
    called('SetStreamID', 5, 0);
    assert.equal(last.audio, 'ENG 2/2');
    replies[root + 'sub.vtt'] = 'WEBVTT\n\n00:16.000 --> 00:17.500\n<b>Sim</b>\n\n';
    S.player.command('suburl', root + 'sub.vtt');
    await new Promise(setImmediate);
    assert.equal(last.caption, 'Sim');
    event('OnCurrentPlayTime')(17750);
    assert.equal(last.caption, '');
    const staleEnd = event('OnRenderingComplete');
    S.player.command('quality');
    called('ResumePlay', movie.variants[1].url, 17);
    staleEnd();
    assert.ok(!ended);
    event('OnRenderingComplete')();
    assert.ok(ended);
    assert.equal(Object.keys(S.player.events).length, 0);
    assert.equal(timers.size, 0);

    const before = requests.length;
    S.player.play(hls, 0, callback);
    called('Play', media + '|COMPONENT=HLS');
    assert.equal(requests.length, before);
    S.player.command('quality');
    await new Promise(setImmediate);
    called('Play', root + 'hd/index.m3u8|COMPONENT=HLS');
    time += 30000;
    run(3000);
    run(1500);
    event('OnConnectionFailed')();
    run(3000);
    event('OnConnectionFailed')();
    assert.match(error, /conexão/);
    S.player.destroy();
    called('Stop');
    called('screenSaver', true);
    assert.equal(Object.keys(S.player.events).length, 0);
    assert.equal(timers.size, 0);
    console.log('Catálogos, EPG, Xtream e contrato do plugin Orsay em ambiente simulado OK');
}
main().catch(err => { console.error(err); process.exitCode = 1; });
