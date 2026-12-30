'use strict';
var DB='pyk',ST='k';
var SCOPE=new URL('./',self.location).pathname;
var APP=SCOPE+'app/';
var man=null,key=null,keyRaw=null,cache=new Map();
function idbGet(k){return new Promise(function(res,rej){var r=indexedDB.open(DB,1);r.onupgradeneeded=function(){r.result.createObjectStore(ST)};r.onerror=function(){rej(r.error)};r.onsuccess=function(){var q=r.result.transaction(ST).objectStore(ST).get(k);q.onsuccess=function(){res(q.result)};q.onerror=function(){rej(q.error)}}})}
function idbDel(k){return new Promise(function(res){var r=indexedDB.open(DB,1);r.onerror=res;r.onsuccess=function(){var t=r.result.transaction(ST,'readwrite');t.objectStore(ST).delete(k);t.oncomplete=res;t.onerror=res}})}
function reset(){man=null;key=null;keyRaw=null;cache.clear()}
function same(a,b){if(!a||!b||a.length!==b.length)return false;for(var i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true}
// returns true when key + manifest are ready
var pend=null;
function ready(){
  if(pend)return pend;
  pend=ready0();var c=function(){pend=null};pend.then(c,c);return pend;
}
function ready0(){
  return idbGet('raw').then(function(kb){
    if(!kb)return false;
    kb=new Uint8Array(kb);
    if(man&&key&&same(kb,keyRaw))return true;
    reset();
    return fetch(SCOPE+'m.bin',{cache:'no-cache'}).then(function(r){if(!r.ok)throw new Error('m');return r.arrayBuffer()}).then(function(b){
      var m=new Uint8Array(b);
      return crypto.subtle.importKey('raw',kb,'AES-GCM',false,['decrypt']).then(function(k){
        return crypto.subtle.decrypt({name:'AES-GCM',iv:m.slice(20,32)},k,m.slice(32)).then(function(pt){
          man=JSON.parse(new TextDecoder().decode(pt));key=k;keyRaw=kb;return true;
        },function(){return idbDel('raw').then(function(){return false})});
      });
    });
  });
}
function blob(ent){
  if(cache.has(ent.b))return Promise.resolve(cache.get(ent.b));
  return fetch(SCOPE+'e/'+ent.b+'.bin').then(function(r){if(!r.ok)throw new Error('b');return r.arrayBuffer()}).then(function(b){
    var iv=new Uint8Array(b,0,12);
    return crypto.subtle.decrypt({name:'AES-GCM',iv:iv},key,new Uint8Array(b,12));
  }).then(function(pt){cache.set(ent.b,pt);return pt});
}
function resp(req,ent,pt){
  var h={'Content-Type':ent.t,'Accept-Ranges':'bytes','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  var len=pt.byteLength,rg=req.headers.get('range');
  if(rg){
    var m=/^bytes=(\d*)-(\d*)$/.exec(rg.trim());
    if(m&&(m[1]!==''||m[2]!=='')){
      var s,e;
      if(m[1]===''){s=Math.max(0,len-parseInt(m[2],10));e=len-1}
      else{s=parseInt(m[1],10);e=m[2]===''?len-1:Math.min(parseInt(m[2],10),len-1)}
      if(s>=len||s>e)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+len}});
      h['Content-Range']='bytes '+s+'-'+e+'/'+len;h['Content-Length']=String(e-s+1);
      return new Response(req.method==='HEAD'?null:pt.slice(s,e+1),{status:206,headers:h});
    }
  }
  h['Content-Length']=String(len);
  return new Response(req.method==='HEAD'?null:pt,{status:200,headers:h});
}
// The gift remains password-protected. Amend only the decrypted application code,
// never the encrypted manifest or media.
function mediaPatch(rel, pt) {
  if (rel !== 'audio.js' && rel !== 'game.js') return pt;
  var original = new TextDecoder().decode(pt), s = original;
  var ok = true;
  function swap(a,b) {
    if (s.indexOf(a) < 0 || s.indexOf(a) !== s.lastIndexOf(a)) { ok = false; return; }
    s = s.replace(a, function(){return b;});
  }
  if (rel === 'audio.js') {
    swap('function unlock() {', 'function unlock() {\n    if (ST.mediaHold) return;');
    swap('function wakeCtx() {', 'function wakeCtx() { if (ST.mediaHold) return; if (ST.mediaFileWanted && ST.fileEl && !ST.muted && !ST.hidden) { const p = ST.fileEl.play(); p && p.catch && p.catch(() => {}); ST.mediaFileWanted = false; }');
    swap('const p = ST.fileEl.play(); p && p.catch && p.catch(() => { }); ST.curId', 'if (ST.mediaHold) ST.mediaFileWanted = true; else { const p = ST.fileEl.play(); p && p.catch && p.catch(() => { }); } ST.curId');
    swap('    duck(on) {', `    holdForMedia(on) {
      on = !!on;
      if (on === !!ST.mediaHold) return;
      ST.mediaHold = on;
      if (on) {
        if (ST.fileEl && !ST.fileEl.paused) { ST.mediaFileWanted = true; ST.fileEl.pause(); }
        suspendCtx();
        if (ST.el) ST.el.pause();
      } else if (!ST.muted && !ST.hidden) {
        wakeCtx();
      }
    },
    duck(on) {`);
  } else {
    swap('let VOX = null;', `let VOX = null;
const activeMemories = new Set();
let memoryRelease = 0;
function syncMemorySound() {
  clearTimeout(memoryRelease);
  if (activeMemories.size) {
    if (Sound.holdForMedia) Sound.holdForMedia(true);
  } else {
    memoryRelease = setTimeout(() => {
      if (!activeMemories.size && Sound.holdForMedia) Sound.holdForMedia(false);
    }, 60);
  }
}
function trackMemoryMedia(el) {
  const start = () => { if (!el.paused && !el.ended) { activeMemories.add(el); syncMemorySound(); } };
  const end = () => { activeMemories.delete(el); syncMemorySound(); };
  el.addEventListener('play', start);
  el.addEventListener('playing', start);
  ['pause', 'ended', 'error', 'abort', 'emptied'].forEach(e => el.addEventListener(e, end));
  return el;
}
function releaseMemoryMedia(el) {
  if (!el) return;
  el.pause();
  activeMemories.delete(el);
  syncMemorySound();
}`);
    swap('const a = new Audio(v.src); VOX = a;', 'const a = trackMemoryMedia(new Audio(v.src)); VOX = a;');
    swap('VO.el = new Audio(VO.src);', 'VO.el = trackMemoryMedia(new Audio(VO.src));');
    swap("box.innerHTML = ''; box.classList.remove('land');", "releaseMemoryMedia(box.querySelector('video')); box.innerHTML = ''; box.classList.remove('land');");
    swap("const v = document.createElement('video'); v.src = it.src;", "const v = trackMemoryMedia(document.createElement('video')); v.src = it.src;");
    swap("if (v) v.pause(); hide($('#viewer'));", "if (v) releaseMemoryMedia(v); hide($('#viewer'));");
  }
  return ok ? new TextEncoder().encode(s).buffer : pt;
}

function handle(req){
  var u=new URL(req.url),rel=decodeURIComponent(u.pathname.slice(APP.length));
  if(rel===''||rel.slice(-1)==='/')rel+='index.html';
  var back=function(){return req.mode==='navigate'?Response.redirect(new URL(SCOPE,self.location.origin).href,302):new Response('',{status:401})};
  return ready().then(function(ok){
    if(!ok)return back();
    var ent=man[rel];
    if(!ent)return new Response('Not found',{status:404});
    return blob(ent).then(function(pt){return resp(req,ent,mediaPatch(rel,pt))});
  }).catch(function(){return new Response('',{status:503})});
}
self.addEventListener('install',function(){self.skipWaiting()});
self.addEventListener('activate',function(e){e.waitUntil(self.clients.claim())});
self.addEventListener('fetch',function(e){
  var r=e.request,u=new URL(r.url);
  if(u.origin!==self.location.origin||u.pathname.indexOf(APP)!==0)return;
  if(r.method!=='GET'&&r.method!=='HEAD')return;
  e.respondWith(handle(r));
});
