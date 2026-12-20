'use strict';
// Integração do controlador e do parser sem TV, internet ou catálogo externo.
const assert = require('node:assert/strict');
const cache = new Map();
let action, model, screen, player, offline, busy, message;
const m3u = ['#EXTM3U', '#EXTINF:60,Água S01E01','ep1.mp4','#EXTINF:60,Água S01E02','ep2.mp4'];
for (let i=0; i<418; i++) m3u.push('#EXTINF:60,Filme '+i, i+'.mp4');
global.window = {Saimo: {
    core: {
        init(){}, destroy(){}, screenSaver(){},
        validUrl: url => /^https?:\/\//.test(url),
        load: (key,fallback) => cache.has(key) ? JSON.parse(cache.get(key)) : fallback,
        save(key, value){cache.set(key,JSON.stringify(value));return true;},
        remove:key=>cache.delete(key),
        get(url,cb){
            const job=setImmediate(()=>offline ? cb('Sem rede') : cb(null,m3u.join('\n')));
            return ()=>clearImmediate(job);
        }
    },
    ui: {
        init(fn){action=fn;}, busy(flag){busy=flag;}, toast(text){message=text;},
        show(view,data){screen=view;model=data;}, player(){}, destroy(){}
    },
    player: {
        play(item,seconds,cb){player={item,seconds,cb};}, stop(){}, destroy(){}
    }
}};
require('../app/js/catalog.js');
require('../app/js/main.js');
const S=window.Saimo;
async function wait() {
    for(let i=0; busy && i<100;i++) await new Promise(ok=>setTimeout(ok,5));
    assert.equal(busy,false);
}
async function main(){
    S.start();
    assert.equal(screen,'home');
    action('add','file:///etc/');
    assert.equal(model.sources.length,0);
    action('add','https://example.test/test.m3u');
    await wait();
    action('menu','movies');
    assert.equal(model.rows.length,5);
    assert.equal(model.rows[4].items.length,18);
    action('filter',{field:'genre',value:'inexistente'});
    await new Promise(ok=>setTimeout(ok,40));
    assert.equal(model.rows.length,0);
    action('filter',{field:'clear'});
    assert.equal(model.rows.length,5);
    action('filter',{field:'state',value:'favorite'});
    await new Promise(ok=>setTimeout(ok,40));
    assert.equal(model.rows.length,0);
    action('filter',{field:'clear'});
    assert.equal(model.rows.length,5);
    action('search','filme');
    action('search','agua');
    await wait();
    assert.equal(model.rows.length,1);
    action('open',model.rows[0].items[0]);
    assert.equal(screen,'detail');
    action('favorite',model.item);
    action('play',model.item.episodes[0]);
    player.cb('state',{position:27,duration:60});
    action('player','stop');
    action('back');
    await wait();
    assert.equal(screen,'search');
    assert.equal(model.rows[0].items[0].progress,27);
    action('menu','favorites');
    action('open',model.rows[0].items[0]);
    action('play',model.item.episodes[0]);
    assert.equal(player.seconds,27);
    const stale=player.cb;
    player.cb('end');
    assert.equal(player.item.episode,2);
    stale('end');
    player.cb('state',{position:18,duration:60});
    action('back');
    action('menu','home');
    assert.equal(model.rows[0].title,'Continuar assistindo');
    assert.equal(model.rows[0].items[0].progress,18);
    S.destroy();
    offline=true;
    S.start();
    await wait();
    assert.match(message,/Sem rede/);
    action('menu','history');
    assert.equal(model.rows[0].items[0].favorite,true);
    action('clear');
    assert.equal(model.rows.length,0);
    action('menu','settings');
    action('remove',0);
    assert.equal(model.sources.length,0);
    assert.equal(JSON.parse(cache.get('favorites')).length,0);
    assert(!Array.from(cache.keys()).some(k=>k.startsWith('cache.')));
    S.destroy();
    console.log('Controlador, paginação, retomada, histórico e cache OK');
}
main().catch(err=>{ console.error(err);process.exitCode=1; });
