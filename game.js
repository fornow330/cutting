
(function(){
"use strict";

/* ================= 画布 ================= */
var cvs = document.getElementById('game');
/* alpha:false 是可选优化：老浏览器会忽略这个选项（不会失败），但被插件禁用 Canvas 时会直接返回 null */
var ctx = null;
try { ctx = cvs.getContext('2d', { alpha: false }) || cvs.getContext('2d'); } catch(e){ ctx = null; }
if (!ctx){
  try{
    document.body.innerHTML = '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;'
      + 'padding:24px;text-align:center;font:14px/1.7 system-ui,sans-serif;color:#dfe9e6;background:#071012">'
      + '当前浏览器无法创建 Canvas 2D 画布，游戏不能运行。<br>请升级浏览器，或在设置里关闭「禁止画布/指纹追踪」类选项后刷新。</div>';
  }catch(e){}
  return;
}
var VW = 0, VH = 0, DPR = 1, VZ = 1, VWW = 0, VHH = 0, SAFE_T = 0, SAFE_B = 0, SAFE_L = 0, SAFE_R = 0;
var AUTOQ = {on:false, lv:0, slow:0, fast:0};
/* 安全模式：设备级兜底，不跟存档走。连续异常退出后降 DPR/粒子/敌人上限，
   连续干净局再逐级恢复；正常玩家不会看到。 */
var SAFEQ = {lv:0, crashes:0, clean:0, last:0};
var SAFE_KEY = 'gz_safe_v1';
function autoQOn(){ return !!(S && S.set && S.set.autoQ !== false); }
var bgLayer = null, bgVigLayer = null, _bgTheme = -1;

var _lastVW = -1, _lastVH = -1, _lastDPR = -1, _lastUi = '';
var _lastRawDPR = -1;
function resize(){
  _lastRawDPR = window.devicePixelRatio || 1;
  var dprCap = (typeof S !== 'undefined' && S && S.set && S.set.quality === 'low') ? 1.5 : 2;
  /* 安全模式先于用户画质设置收口：设备已经异常退出过，先保证能启动 */
  if (SAFEQ.lv >= 1) dprCap = Math.min(dprCap, 1.5);
  if (SAFEQ.lv >= 2) dprCap = Math.min(dprCap, 1.2);
  if (SAFEQ.lv >= 3) dprCap = Math.min(dprCap, 1.0);
  /* 省电模式限了 30fps 但分辨率还是 2x，每帧像素量翻倍；压到 1x 才是真的省 */
  if (typeof S !== 'undefined' && S && S.set && S.set.eco) dprCap = Math.min(dprCap, 1.0);
  if (AUTOQ.lv === 1) dprCap = Math.min(dprCap, 1.3);
  if (AUTOQ.lv === 2) dprCap = Math.min(dprCap, 1.0);
  if (AUTOQ.lv >= 3) dprCap = Math.min(dprCap, 0.8);
  DPR = Math.min(window.devicePixelRatio || 1, dprCap);
  VW = window.innerWidth; VH = window.innerHeight;
  /* 画布是全屏的（viewport-fit=cover），刘海/灵动岛会盖住顶部 HUD，这里读出安全区高度给 HUD 让位 */
  var _cs = getComputedStyle(document.documentElement);
  SAFE_T = Math.min(64, parseFloat(_cs.getPropertyValue('--sat')) || 0);
  SAFE_B = Math.min(48, parseFloat(_cs.getPropertyValue('--sab')) || 0);
  /* 横屏时刘海/挖孔在左侧或右侧：HUD 必须让开，否则左上角的等级/血量会被直接压掉 */
  SAFE_L = Math.min(72, parseFloat(_cs.getPropertyValue('--sal')) || 0);
  SAFE_R = Math.min(72, parseFloat(_cs.getPropertyValue('--sar')) || 0);
  /* 低画质/省电：面板不再做实时模糊 */
  try {
    var lfx = !!(S && S.set && (S.set.quality === 'low' || S.set.eco || SAFEQ.lv >= 2));
    if (lfx !== !!document.body.classList.contains('lowfx')) document.body.classList.toggle('lowfx', lfx);
  } catch(e){}
  VZ = clamp(1, Math.min(VW, VH) / 520, 2.4);
  VWW = VW / VZ; VHH = VH / VZ;
  var ui = clamp(1, Math.min(VW*0.92/580, VH*0.88/560), 2.2);
  /* 用户在设置里选的缩放要乘在自动缩放之上，否则小屏永远是 1.0 */
  ui *= (S && S.set && S.set.uiScale) || 1;
  var uiS = ui.toFixed(3);
  if (uiS !== _lastUi){ document.documentElement.style.setProperty('--ui', uiS); _lastUi = uiS; }
  /* 地址栏伸缩会连续触发 resize：尺寸没真变就别重设画布、更别重烘背景层 */
  if (VW === _lastVW && VH === _lastVH && DPR === _lastDPR) return;
  _lastVW = VW; _lastVH = VH; _lastDPR = DPR;
  /* 尺寸/DPR 变了以后旧精灵全部按旧 ENK 烘焙，不会再命中；不清就一直占着最多 8MB，
     还要在 LRU 里被反复扫描淘汰。这里直接释放，下一帧按新比例重烘 */
  if (typeof _sprC !== 'undefined' && _sprC){ _sprC.clear(); _sprB = 0; }
  cvs.width = Math.round(VW*DPR); cvs.height = Math.round(VH*DPR);
  cvs.style.width = VW + 'px'; cvs.style.height = VH + 'px';
  buildVignette();
  _needDraw = 1;
}

/* ================= 皮肤（更换调色板即可整套换风格） ================= */
var SKIN_STORE = 'gz_skin';
var SKIN = 'huaxia';
try { var _sk = localStorage.getItem(SKIN_STORE); if (_sk === 'huaxia' || _sk === 'classic') SKIN = _sk; } catch(e){}
var PAL_ROWS = {
  classic: {bg0:'#050c0d', bgA:'#102a2c', bgB:'#0a1a1c', grid:'rgba(79,209,197,0.11)',
            cy:'#4fd1c5', cyRGB:'79,209,197', scout:'#8fd6a0', scoutRGB:'143,214,160',
            steel:'#8fb8d8', steelRGB:'143,184,216',
            am:'#f0b429', amRGB:'240,180,41', amSoft:'#ffd166',
            ink:'#dfe9e6', inkRGB:'223,233,230', dim:'#8fa6a0', dimRGB:'143,166,160',
            red:'#ff6a4a', redRGB:'255,106,74',
            e1:'#8fbf6a', e2:'#e07a5f', e3:'#9aa7b1', e4:'#d96b8a', e5:'#c9d36a'},
  huaxia:  {bg0:'#0f0d0a', bgA:'#211d16', bgB:'#14110c', grid:'rgba(200,180,130,0.10)',
            cy:'#7fb3a0', cyRGB:'127,179,160', scout:'#a3b98a', scoutRGB:'163,185,138',
            steel:'#87a6b4', steelRGB:'135,166,180',
            am:'#d8b45c', amRGB:'216,180,92', amSoft:'#e8c87c',
            ink:'#f2e9d6', inkRGB:'242,233,214', dim:'#9a8e76', dimRGB:'154,142,118',
            red:'#c0392b', redRGB:'192,57,43',
            e1:'#8ba36a', e2:'#b5674a', e3:'#9a9484', e4:'#a35a70', e5:'#b7a25a'}
};
var P = PAL_ROWS[SKIN];
/* 颜色字符串缓存：每帧几十次拼接会产生大量垃圾，命中率很高 */
var _rgbaCache = Object.create(null), _rgbaN = 0;
function rgbaOf(rgb, a){
  /* 原来 key = rgb + '|' + a，每帧几十次拼接本身就在制造垃圾。
     改成两级表 + alpha 量化到 1/1000，纯数字 key，零字符串分配 */
  var m = _rgbaCache[rgb];
  if (!m){ m = _rgbaCache[rgb] = Object.create(null); }
  var q = Math.round(a * 1000);
  if (q < 0) q = 0; else if (q > 1000) q = 1000;
  var v = m[q];
  if (v === undefined){
    v = 'rgba(' + rgb + ',' + (q / 1000) + ')';
    if (_rgbaN < 1024){ m[q] = v; _rgbaN++; }
  }
  return v;
}
P.rgba = rgbaOf;
var THEME_CLASSIC = [
  {name:'苔原', tint:'rgba(20,64,54,0.16)',  fill:'rgba(22,42,42,0.5)',  line:'rgba(79,209,197,0.09)'},
  {name:'熔渣', tint:'rgba(92,34,16,0.20)',  fill:'rgba(54,26,18,0.55)', line:'rgba(255,138,80,0.10)'},
  {name:'冰原', tint:'rgba(24,50,84,0.20)',  fill:'rgba(20,34,52,0.55)', line:'rgba(143,176,194,0.10)'},
  {name:'虚空', tint:'rgba(46,24,66,0.22)',  fill:'rgba(34,24,46,0.55)', line:'rgba(190,140,255,0.10)'}
];
var THEME_HX = [
  {name:'青岚', tint:'rgba(38,70,52,0.16)',  fill:'rgba(28,40,32,0.50)', line:'rgba(200,180,130,0.09)'},
  {name:'丹霞', tint:'rgba(96,40,22,0.20)',  fill:'rgba(58,30,20,0.55)', line:P.rgba(P.amRGB,0.10)},
  {name:'寒潭', tint:'rgba(26,52,66,0.20)',  fill:'rgba(20,32,42,0.55)', line:'rgba(160,190,190,0.10)'},
  {name:'玄夜', tint:'rgba(40,28,48,0.22)', fill:'rgba(30,24,34,0.55)', line:'rgba(190,160,150,0.10)'}
];

function applyHand(){
  if (!document.body) return;
  document.body.classList.toggle('handmode', !!(S && S.set && S.set.hand));
}
function applySkin(){
  P = PAL_ROWS[SKIN] || PAL_ROWS.classic;
  P.rgba = rgbaOf;
  try { document.body.dataset.skin = SKIN; } catch(e){}
  THEME = (SKIN === 'huaxia' ? THEME_HX : THEME_CLASSIC);
  CHARS.vanguard.color = P.cy; CHARS.gunner.color = P.am; CHARS.scout.color = P.scout;
  CHARS.engineer.color = P.steel; CHARS.berserker.color = P.red;
  /* 场上角色也存了一份生成时拷的 color；若在局内切皮肤，旧色会留在角色身上 */
  if (G && G.player && G.player.char && CHARS[G.player.char]) G.player.color = CHARS[G.player.char].color;
  /* BDEF/THEME_HX 里也有加载时拷进去的调色板值；换肤后不补，下一次召出的
     碾碎者还是上一套皮肤的红色，丹霞地貌的金线也停在旧金色。 */
  if (BDEF && BDEF[0]) BDEF[0].col = P.red;
  if (THEME_HX && THEME_HX[1]) THEME_HX[1].line = P.rgba(P.amRGB, 0.10);
  EDEF.grunt.col = P.e1; EDEF.runner.col = P.e2; EDEF.tank.col = P.e3;
  EDEF.shooter.col = P.e4; EDEF.swarm.col = P.e5; EDEF.elite.col = P.am;
  /* 换肤色后这些缓存的渐变对象还带着旧调色板，不清掉会一直发光晕旧颜色 */
  drawPlayer._glow = null;
  /* 血条颜色表只在第一次 drawBars 时按 P 建一次；换肤后不清，
     下一局普通怪的血条仍是上一套皮肤的暗色。连分组表一起置空，下一次绘制重建。 */
  _barG = null; _barC = null;
  /* 固定色首领（孵化者/裂地者）的精灵里也烘了 P.ink 内框，而精灵 key 只看 col：
     它们的 col 不随皮肤变，换肤后会一直用旧内框。整批清掉，下一帧按新调色板重烘。 */
  if (typeof _sprC !== 'undefined' && _sprC){ _sprC.clear(); _sprB = 0; }
  if (G){ G.comboGrad = null; G.comboGradW = -1; }
  /* 敌人的 col 是在生成时拷进实例的：换皮肤后场上的旧怪还穿旧配色，
     和新刷出来的颜色混在一起很明显，这里按类型重新上一次色 */
  if (typeof G !== 'undefined' && G && G.enemies){
    for (var ei = 0; ei < G.enemies.length; ei++){
      var en = G.enemies[ei];
      /* 首领/迷你首领的 col 来自 bossDef，精英来自 EDEF；
         原来这里把三类全跳过，换肤后场上旧首领/精英仍是上一套配色，和新怪混在一起。 */
      if (en.boss || en.mini){
        if (en.bossDef && en.bossDef.col) en.col = en.bossDef.col;
        continue;
      }
      var ed = EDEF[en.type];
      if (ed && ed.col) en.col = ed.col;
    }
  }
  buildVignette();
}

function buildVignette(){
  bgLayer = document.createElement('canvas');
  bgLayer.width = Math.max(1, Math.round(VW/2)); bgLayer.height = Math.max(1, Math.round(VH/2));
  var bc = bgLayer.getContext('2d');
  var bg2 = bc.createRadialGradient(bgLayer.width/2, bgLayer.height/2, 4,
                                    bgLayer.width/2, bgLayer.height/2, Math.max(bgLayer.width,bgLayer.height)*0.85);
  bg2.addColorStop(0,P.bgA);
  bg2.addColorStop(0.45,P.bgB);
  bg2.addColorStop(1,P.bg0);
  bc.fillStyle = bg2; bc.fillRect(0,0,bgLayer.width,bgLayer.height);
  /* 地貌底色是半透明全屏叠加，每帧合一次很贵（DPR=2 时更贵）；
     直接烘进这张半分辨率底图，只有换地貌/换皮/改窗口大小时才重建 */
  var bth = THEME[(typeof G !== 'undefined' && G && G.theme) || 0];
  if (bth){ bc.fillStyle = bth.tint; bc.fillRect(0,0,bgLayer.width,bgLayer.height); }
  /* 四周压暗的氛围也是静态渐变，以前每帧在全分辨率画布上再铺一次；
     这里按半分辨率烘进底图，随后的 drawImage 顺带上屏，每帧少一次全屏渐变填充 */
  var aw = bgLayer.width, ah = bgLayer.height;
  var ag = bc.createRadialGradient(aw*0.5, ah*0.48, Math.min(aw,ah)*0.18, aw*0.5, ah*0.5, Math.max(aw,ah)*0.78);
  ag.addColorStop(0, 'rgba(4,12,14,0)');
  ag.addColorStop(0.62, 'rgba(3,10,12,0.16)');
  ag.addColorStop(1, 'rgba(2,7,9,0.46)');
  bc.fillStyle = ag; bc.fillRect(0, 0, aw, ah);
  /* 暗角单独一张：低画质/自动降档要跳过它，不能直接烘进所有画质共用的底图。
     正常画质下底图+氛围+暗角合成一张，整屏从三次绘制降到一次。 */
  bgVigLayer = document.createElement('canvas');
  bgVigLayer.width = bgLayer.width; bgVigLayer.height = bgLayer.height;
  var vc = bgVigLayer.getContext('2d');
  vc.drawImage(bgLayer, 0, 0);
  var vw = bgVigLayer.width, vh = bgVigLayer.height;
  var g = vc.createRadialGradient(vw/2, vh/2, Math.min(vw,vh)*0.42,
                                  vw/2, vh/2, Math.max(vw,vh)*0.78);
  g.addColorStop(0,'rgba(0,0,0,0)');
  g.addColorStop(1,'rgba(0,0,0,0.55)');
  vc.fillStyle = g; vc.fillRect(0,0,vw,vh);
  /* 记下这张底图烘的是哪一档地貌。新开一局会把 G.theme 重置为 0，
     但底图不会自动重建；draw 每帧对比这个值，发现漂移就补烘一次。 */
  _bgTheme = (typeof G !== 'undefined' && G && G.theme) ? G.theme : 0;
}

/* ================= 配置表 ================= */
var CFG = { world:1600, waveLen:40, maxEnemies:300 };

var EDEF = {
  grunt:  {hp:9,   spd:80,  r:12, dmg:5,  col:'#8ba36a', xp:1, shape:'hex'},
  runner: {hp:6,   spd:152, r:10, dmg:4,  col:'#b5674a', xp:1, shape:'tri'},
  tank:   {hp:40,  spd:48,  r:20, dmg:9,  col:'#9a9484', xp:3, shape:'box'},
  shooter:{hp:16,  spd:58,  r:13, dmg:6,  col:'#a35a70', xp:2, shape:'dia', shoot:true},
  swarm:  {hp:4,   spd:128, r:7,  dmg:2,  col:'#b7a25a', xp:1, shape:'dot'},
  elite:  {hp:120, spd:66,  r:23, dmg:11, col:P.am, xp:8, shape:'box', shoot:true}
};


/* ================= 语言（自动跟随浏览器） ================= */
var LANG_PREF = null;
try { LANG_PREF = localStorage.getItem('gz_lang'); } catch(e){}
var EN_LANG = LANG_PREF ? (LANG_PREF === 'en') : !/^zh/i.test((navigator.language || navigator.userLanguage || 'zh'));
try { if (!LANG_PREF){ if (/[?&]lang=en/.test(location.search)) EN_LANG = true; if (/[?&]lang=zh/.test(location.search)) EN_LANG = false; } } catch(e){}
/* 适龄入口/弹层标题原本是静态中文，英文界面会漏出来 */
(function(){
  if (!EN_LANG) return;
  try{
    var _sp = document.querySelector('.legalrow span'), _en = document.querySelector('[data-legal]');
    if (_sp) _sp.textContent = 'Age rating: 12+';
    if (_en) _en.textContent = 'Age & privacy';
    var _lt = document.getElementById('legalTitle'); if (_lt) _lt.textContent = 'Age Rating & Privacy';
    var _lc = document.querySelector('[data-legalclose]'); if (_lc) _lc.textContent = 'Got it';
  }catch(e){}
})();



var UI_EN = null, EN_DATA = null, _enPackDone = 0;
/* 英文表放在页面里的 #enPack JSON 块里：中文模式下完全不解析、也不进混淆器，
   切到英文时第一次用到才 JSON.parse 一次 */
function ensureEN(){
  if (_enPackDone) return;
  _enPackDone = 1;
  try{
    var node = document.getElementById('enPack');
    var p = JSON.parse((node && node.textContent) || '{}');
    UI_EN = p.ui || {}; EN_DATA = p.en || {};
  }catch(e){ UI_EN = {}; EN_DATA = {}; }
}
var TXC = Object.create(null), TXN = 0, TXCQ = [];
function tx(v){
  if (!EN_LANG || v == null) return v;
  ensureEN();
  var t = String(v);
  if (!/[\u4e00-\u9fa5]/.test(t)) return v;
  var hit = TXC[t];
  if (hit !== undefined) return hit;
  if (UI_EN[t] !== undefined){ TXC[t] = UI_EN[t]; TXCQ.push(t); TXN++; return UI_EN[t]; }
  t = t.replace(/^第\s*(\d+)\s*波$/, 'Wave $1')
       .replace(/^击杀\s*([\d,]+)$/, 'Kills $1')
       .replace(/^金币\s*([\d,.]+)$/, 'Gold $1')
       .replace(/^等级\s*(\d+)$/, 'Level $1')
       .replace(/^下一波\s*([\d.]+)s?/, 'Next wave $1s')
       .replace(/^Lv\s*(\d+)\s*/, 'Lv $1 ')
       .replace(/^等级\s*(\d+)\s*\/\s*(\d+)/, 'Lv $1 / $2')
       .replace(/第\s*(\d+)\s*周目上限/g, 'cycle $1 cap')
       .replace(/^共\s*(\d+)\s*局\s*·\s*平均\s*(\d+)\s*波/, '$1 runs · avg wave $2')
       .replace(/^射速\s*([\d.]+)/, 'AS $1')
       .replace(/场上\s*/g, 'alive ')
       .replace(/减伤\s*/g, 'DR ')
       .replace(/暴击\s*/g, 'Crit ')
       .replace(/射速\s*/g, 'AS ')
       .replace(/^异变\s*(\d+)\s*条$/, 'Mutations $1')
       .replace(/^最坑：/, 'Worst: ')
       .replace(/^守关\s*(\d+)s$/, 'Gate $1s')
       .replace(/^悬赏\s*(\d+)m$/, 'Bounty $1m')
       .replace(/^支线 · 不受伤$/, 'Side · no damage')
       .replace(/^支线\s*(\d+)\/(\d+)$/, 'Side $1/$2')
       .replace(/^喘息 · /, 'Breather · ')
       .replace(/^周(\d+) · /, 'Cycle $1 · ')
       .replace(/异变\s*/g, 'Mutations ')
       .replace(/每日挑战\s*/g, 'Daily ')
       .replace(/最佳\s*/g, 'Best ')
       .replace(/继续上一局 · 第 /g, 'Continue · wave ')
       .replace(/生命/g, 'HP')
       .replace(/伤害/g, 'Damage')
       .replace(/移速/g, 'Speed')
       .replace(/护甲/g, 'Armor')
       .replace(/拾取/g, 'Pickup')
       .replace(/\u3000/g, '   ');
  TXC[v] = t; TXCQ.push(v); TXN++;
  if (TXN > 600){
    var _tcut = TXCQ.splice(0, 128);
    for (var _tqi=0; _tqi<_tcut.length; _tqi++) delete TXC[_tcut[_tqi]];
    TXN -= _tcut.length;
  }
  return t;
}



function localizeData(){
  if (!EN_LANG) return;
  ensureEN();
  function ap(arr, key, field){ var t = EN_DATA[key] || {}; for (var i=0;i<arr.length;i++){ var d = t[arr[i].id]; if (!d) continue; if (Array.isArray(d)){ if (!arr[i]._zh) arr[i]._zh = arr[i].name; arr[i].name = d[0]; if (d[1]) arr[i][field || 'desc'] = d[1]; } } }
  ap(UPG,'upg'); ap(EVO,'evo'); ap(MODS,'mods','tip'); ap(SHOP_POOL,'shop'); ap(META,'meta'); ap(ACH,'ach');
  var ch = EN_DATA.chars; for (var ck in CHARS){ if (ch[ck]){ CHARS[ck].name = ch[ck][0]; CHARS[ck].desc = ch[ck][1]; } }
  for (var dk in DIFF){ if (EN_DATA.diff[dk]) DIFF[dk].name = EN_DATA.diff[dk]; }
  for (var bk=0; bk<BDEF.length; bk++){ var bd = EN_DATA.bdef[BDEF[bk].key]; if (bd){ BDEF[bk].name = bd[0]; BDEF[bk].desc = bd[1]; } }
  for (var ek in EDEF){ if (EN_DATA.edef[ek]) EDEF[ek].name = EN_DATA.edef[ek]; }
  for (var ti=0; ti<THEME.length; ti++){ if (EN_DATA.theme[ti]) THEME[ti].name = EN_DATA.theme[ti]; }
  var sc = {ball:['Ballistics','Projectiles +1, pierce +1, fire rate +20%','Ballistics Surge'],
            blast:['Blast','Hits splash 40% damage nearby','Fission Warhead'],
            field:['Field','Shock and burn radius +60%, regen +0.8','Field Resonance']};
  for (var sk in SCHOOLS){ if (sc[sk]){ SCHOOLS[sk].name = sc[sk][0]; SCHOOLS[sk].desc = sc[sk][1]; SCHOOLS[sk].title = sc[sk][2]; } }
}

/* ================= 界面英文化 ================= */
function localizeDOM(){
  if (!EN_LANG || !document.body) return;
  ensureEN();
  /* 这句被 <kbd> 拆成三段文本节点，走文本节点翻译会漏；直接整句替换 */
  var ph = document.querySelector('#scrPause .sub');
  if (ph && ph.querySelector('kbd')) ph.innerHTML = 'Press <kbd>P</kbd> or tap the button below to resume.';
  /* 横屏提示原来被粘在皮肤按钮的分支里，英文模式启动时根本走不到 */
  var rt0 = document.getElementById('rotTip');
  if (rt0) rt0.textContent = 'Landscape squashes the view · portrait recommended';
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
  var n, list = [];
  while ((n = walker.nextNode())){ if (/[\u4e00-\u9fa5]/.test(n.nodeValue)) list.push(n); }
  for (var i=0;i<list.length;i++){
    var raw = list[i].nodeValue, lead = (raw.match(/^\s*/) || [''])[0], tail = (raw.match(/\s*$/) || [''])[0];
    var core = raw.trim();
    if (!core || !/[\u4e00-\u9fa5]/.test(core)) continue;
    var out = UI_EN[core];
    if (out === undefined) out = tx(core);
    if (out !== core) list[i].nodeValue = lead + out + tail;
  }
  var btns = document.querySelectorAll('button,a,span.best');
  for (var b=0;b<btns.length;b++){
    var t2 = btns[b].textContent.trim();
    if (t2 && /[\u4e00-\u9fa5]/.test(t2) && UI_EN[t2] !== undefined && btns[b].children.length === 0) btns[b].textContent = UI_EN[t2];
  }
}

if (EN_LANG){
  document.documentElement.lang = 'en';
  var _ft = ctx.fillText;
  ctx.fillText = function(t, x, y, mw){ return _ft.call(ctx, tx(t), x, y, mw); };
  var boot = function(){
    localizeData();
    var br = document.getElementById('brand');
    if (br) br.innerHTML = 'HORDE <span>TIDE</span>';
    localizeDOM();
    var _lm0 = document.getElementById('legalModal');
    if (_lm0 && !_lm0.__gzTap){
      _lm0.__gzTap = 1;
      _lm0.addEventListener('click', function(e){
        if (e.target === _lm0) closeLegal();
      });
    }
  };
  if (document.readyState === 'complete') setTimeout(boot, 0);
  else window.addEventListener('load', boot);
  setTimeout(boot, 0);
  /* 战斗中 HUD 全走 canvas、DOM 基本不动，这轮全量遍历纯属白烧；
     只有面板层（升级/商店/暂停/结算）才需要补翻译，切屏时 showScreen 也会补一次 */
  setInterval(function(){
    if (!EN_LANG || document.hidden) return;
    if (G && G.state === 'playing') return;
    localizeDOM();
  }, 1500);
  /* 设置页/角色页/图鉴每次重渲染都会把中文模板重新塞进 DOM，
     只靠 1.5 秒的定时器会先闪一屏中文。这里观察变更立刻补一次翻译 */
  try{
    var _locT = 0, _locBusy = 0;
    var _locRun = function(){
      _locT = 0;
      if (!EN_LANG || _locBusy || document.hidden) return;
      if (G && G.state === 'playing') return;
      _locBusy = 1;
      try{ localizeDOM(); }catch(e){}
      _locBusy = 0;
    };
    var _locMo = new MutationObserver(function(){
      if (_locT || _locBusy) return;
      _locT = setTimeout(_locRun, 40);
    });
    _locMo.observe(document.body, {childList:true, subtree:true, characterData:true});
  }catch(e){}
}

/* 主题表只留 THEME_HX 一份：这里原先又抄了同样的四行，
   既多一份加载期主题源，也会让 THEME 在 applySkin 前指向第三份副本。
   换肤时 applySkin 仍会在 THEME_CLASSIC / THEME_HX 之间切换。 */
var THEME = THEME_HX;

var BDEF = [
  {key:'crush',  name:'碾碎者', hp:860,  spd:46, r:42, dmg:26, col:P.red, pattern:'fan',    interval:2.0, desc:'正面扇形炮击，逼你绕后。'},
  {key:'hatch',  name:'孵化者', hp:1000, spd:34, r:44, dmg:22, col:'#6aa9ff', pattern:'summon', interval:2.6, desc:'不断生出小怪，拖久了会被围死。'},
  {key:'lancer', name:'裂地者', hp:940,  spd:62, r:38, dmg:30, col:'#b5563a', pattern:'dash',   interval:3.0, desc:'周期性俯冲撞击，注意横向拉扯。'}
];

var UPG = [
  {id:'dmg',    name:'重型弹头', desc:'全部伤害 +25%（加法叠加）', max:12, apply:function(p){p.dmgAdd+=0.25;}},
  {id:'rate',   name:'快速扳机', desc:'射速 +22%',                     max:12, apply:function(p){p.rate*=1.22;}},
  {id:'shot',   name:'多管齐射', desc:'每次射击 +1 发弹丸',             max:5, apply:function(p){p.shots++;}},
  {id:'pierce', name:'穿甲弹芯', desc:'弹丸穿透 +1 个敌人',             max:5, apply:function(p){p.pierce++;}},
  {id:'spd',    name:'轻量装甲', desc:'移动速度 +12%',                  max:8, apply:function(p){p.spd*=1.12;}},
  {id:'hp',     name:'强化装甲', desc:'生命上限 +40 并立即回复',        max:8, apply:function(p){p.hpMax+=40;p.hp+=40;}},
  {id:'regen',  name:'自愈模块', desc:'每秒回复 +0.9 生命',             max:7, apply:function(p){p.regen+=0.9;}},
  {id:'crit',   name:'弱点洞察', desc:'暴击率 +10%，暴击伤害 +10%',     max:8, apply:function(p){p.crit+=0.10;p.cmul+=0.10;}},
  {id:'collect',name:'磁力回收', desc:'经验拾取范围 +35%',              max:6, apply:function(p){p.collect*=1.35;}},
  {id:'range',  name:'远距校准', desc:'射程 +20%，弹速 +15%',           max:6, apply:function(p){p.rng*=1.2;p.pbs*=1.15;}},
  {id:'shock',  name:'冲击发生器',desc:'每 3.5 秒释放一次环形冲击',      max:4, apply:function(p){p.shock++;}},
  {id:'aura',   name:'灼烧领域', desc:'身边持续灼烧贴近的敌人',          max:4, apply:function(p){p.aura++;}},
  {id:'armor',  name:'复合涂层', desc:'护甲 +10%（减伤收益递减）',       max:6, apply:function(p){p.armor+=0.10;}},
  {id:'core',   name:'资源回收', desc:'本局星核收益 +20%',              max:4, apply:function(p){p.coreGain+=0.2;}},
  {id:'luck',   name:'幸运齿轮', desc:'补给掉落概率 +6%',               max:4, apply:function(p){p.luck+=0.06;}},
  {id:'heal',   name:'战场急救', desc:'立即回复 45% 生命',              max:0, apply:function(p){p.hp=Math.min(p.hpMax,p.hp+p.hpMax*0.45);}},
  /* 稀有卡：第 8 波后、12 级后才进池，用代价换更高的上限 */
  {id:'over',   name:'过载核心', desc:'伤害 +30%、射速 +18%，代价是生命上限 -12%', max:2, rare:true,
   apply:function(p){p.dmgAdd+=0.30;p.rate*=1.18;mulRunMaxHp(p,0.88);}},
  {id:'wing',   name:'双翼齐射', desc:'每次射击 +2 发弹丸，射速 -15%', max:2, rare:true,
   apply:function(p){p.shots+=2;p.rate*=0.85;}},
  {id:'vein',   name:'星核矿脉', desc:'本局星核结算收益 +35%（可叠加）', max:2, rare:true,
   apply:function(p){p.coreGain+=0.35;}}
];

/* 双卡合成进化：两张卡各达到 req 级后必定出现 */
var EVO = [
  {id:'evo_a', name:'湮灭弹头', need:['dmg','crit'],  req:3, desc:'重型弹头 + 弱点洞察 → 伤害 +60%，暴击率 +15%、暴击伤害 +20%；命中后 78 范围爆炸 35%',
   apply:function(p){p.dmgAdd+=0.6;p.crit+=0.15;p.cmul+=0.2;}},
  {id:'evo_b', name:'散射风暴', need:['shot','pierce'], req:3, desc:'多管齐射 + 穿甲弹芯 → 弹丸 +2，穿透 +2；每颗弹首次命中弹射一次 55%',
   apply:function(p){p.shots+=2;p.pierce+=2;}},
  {id:'evo_c', name:'领域超载', need:['shock','aura'], req:3, desc:'冲击发生器 + 灼烧领域 → 范围翻倍，伤害 +40%',
   apply:function(p){p.dmg*=1.4;p.shockR=(p.shockR||1)*2;p.auraR=(p.auraR||1)*2;}},
  {id:'evo_d', name:'穿云弹道', need:['range','rate'], req:3, desc:'远距校准 + 快速扳机 → 射程 +30%，弹速 +25%，射速 +30%；飞得越远伤害最高 +75%',
   apply:function(p){p.rng*=1.3;p.pbs*=1.25;p.rate*=1.3;}},
  {id:'evo_e', name:'钢铁壁垒', need:['hp','armor'],  req:3, desc:'强化装甲 + 复合涂层 → 上限 +60，减伤 +12%',
   apply:function(p){p.hpMax+=60;p.hp+=60;p.armor+=0.12;}},
  {id:'evo_f', name:'嗜血回收', need:['collect','regen'], req:3, desc:'磁力回收 + 自愈模块 → 拾取 +70%，回复 +1.5',
   apply:function(p){p.collect*=1.7;p.regen+=1.5;}}
];

/* 同系三张 → 质变（不占卡位，自动触发） */
var SCHOOL_OF = {dmg:'blast', crit:'blast', shock:'blast', rate:'ball', shot:'ball', pierce:'ball', range:'ball',
                 regen:'field', aura:'field', armor:'field'};
for (var su=0; su<UPG.length; su++) UPG[su].school = SCHOOL_OF[UPG[su].id] || null;

var SCHOOLS = {
  ball: {name:'弹道', need:3, title:'弹幕质变',
         desc:'弹丸 +1、穿透 +1、射速 +20%',
         apply:function(p){p.shots+=1;p.pierce+=1;p.rate*=1.2;}},
  blast:{name:'爆裂', need:3, title:'裂变弹头',
         desc:'命中时对周围敌人溅射 40% 伤害',
         apply:function(p){p.splash=(p.splash||0)+0.4;}},
  field:{name:'领域', need:3, title:'领域共振',
         desc:'冲击与灼烧范围 +60%，秒回 +0.8',
         apply:function(p){p.shockR=(p.shockR||1)*1.6;p.auraR=(p.auraR||1)*1.6;p.regen+=0.8;}}
};

/* 每 5 波补给站里的战前契约：只在下一波生效，风险和收益都写清楚 */
var CONTRACTS = [
  {id:'hunt', name:'猎杀契约', nameEn:'Hunt Contract',
   desc:'本波敌人伤害 +25%；金币 +65%，精英额外 +1 星核', descEn:'Enemy damage +25% this wave; gold +65%, elites +1 Core'},
  {id:'harvest', name:'丰饶契约', nameEn:'Harvest Contract',
   desc:'本波怪物更密、经验 +40%；补给掉落 +25%', descEn:'Denser enemies and +40% XP this wave; +25% supply drops'}
];
function contractOn(){
  return (G && G.contract && G.contract.wave === G.wave) ? G.contract.type : null;
}
function contractPick(type){
  if (!G || G.state !== 'shop') return;
  var def = null;
  for (var ci=0; ci<CONTRACTS.length; ci++) if (CONTRACTS[ci].id === type) def = CONTRACTS[ci];
  if (!def) return;
  if (G.contract && G.contract.wave === G.wave){ toast(EN_LANG ? 'A contract is already active this wave' : '本波已经签过契约'); return; }
  G.contract = {type:type, wave:G.wave};
  renderContract();
  try{ saveCheckpoint(); }catch(e){}
  toast(EN_LANG ? (def.nameEn + ' signed · this wave only') : (def.name + ' 已签 · 仅本波生效'));
  sfx('coin');
}
function renderContract(){
  var box = document.getElementById('contractBox');
  var host = document.getElementById('contracts');
  if (!box || !host) return;
  /* 契约是商店里的战前选择：练习场没有商店，结算/主菜单也不该出现 */
  if (!G || G.state !== 'shop'){ box.classList.remove('on'); return; }
  box.classList.add('on');
  var head = document.getElementById('contractHead');
  if (head) head.textContent = EN_LANG ? 'PRE-WAVE CONTRACT · THIS WAVE ONLY' : '战前契约 · 本波生效';
  var chosen = contractOn();
  var sub = document.getElementById('contractSub');
  if (sub) sub.textContent = chosen
    ? (EN_LANG ? 'Signed for this wave. It ends when the wave ends.' : '本波契约已生效，换波自动结束。')
    : (EN_LANG ? 'Choose one before entering the wave. Only one can be signed.' : '进入本波前选一项，本波只能签一份。');
  var html = '';
  for (var i=0; i<CONTRACTS.length; i++){
    var c = CONTRACTS[i], on = chosen === c.id;
    html += '<button class="contractBtn' + (on ? ' chosen' : '') + '" data-contract="' + c.id + '"' + (chosen ? ' disabled' : '') + '>'
      + '<b>' + (EN_LANG ? c.nameEn : c.name) + (on ? (EN_LANG ? ' · SIGNED' : ' · 已签') : '') + '</b>'
      + '<span>' + (EN_LANG ? c.descEn : c.desc) + '</span></button>';
  }
  host.innerHTML = html;
}
var MODS = [
  {id:'fog',   name:'雾潮',    tip:'视野压缩，怪物从暗处涌来', k:'down'},
  {id:'gem',   name:'结晶雨',  tip:'晶体成片落下，本波升级飞快', k:'up'},
  {id:'air',   name:'补给空投', tip:'怪物变少，补给与金币翻倍', k:'mix'},
  {id:'elite', name:'精英潮',  tip:'刷怪只出精英与重甲（开场小怪除外），击杀额外星核', k:'mix'},
  {id:'hunter',name:'追猎者',  tip:'一只杀不死的猎手持续逼近', k:'down'},
  {id:'zone',  name:'收缩毒圈', tip:'安全区不断缩小，出界持续掉血', k:'down'},
  {id:'hold',  name:'战线守护', tip:'守住脚下发生器，离场 5 秒失守并扣 25% 生命（受护甲/减伤影响，飞剑可整次挡下）', k:'mix'},
  {id:'storm', name:'静电风暴', tip:'射速 +40%、射程 -30%、弹道随机偏转', k:'mix'},
  {id:'reso',  name:'同系共鸣', tip:'某一系强化权重翻倍，质变只需 2 张', k:'up'},
  {id:'twin',  name:'双生首领', tip:'两只弱化小首领同时出现', k:'down'},
  {id:'bloodmoon', name:'血月', tip:'敌人伤害 +40%，金币 ×3', k:'mix'},
  {id:'swift', name:'疾行潮',  tip:'敌人移速 +35%，经验 ×1.6', k:'mix'},
  {id:'meteor',name:'陨石雨',  tip:'陨石连续砸落，命中范围敌人', k:'up'},
  {id:'magnet',name:'磁力过载', tip:'拾取范围 ×3，晶体落地即吸附', k:'up'},
  {id:'split', name:'分裂体',  tip:'普通怪死亡 30% 分裂成两只小虫', k:'down'},
  {id:'hunt',  name:'精英围猎', tip:'每 7 秒刷出一只强化精英', k:'mix'},
  {id:'rush',  name:'铁壁潮',  tip:'敌人数量减少，血量 +60%', k:'mix'},
  {id:'greed', name:'贪欲',    tip:'金币 ×2，敌人血量 +25%', k:'mix'},
  {id:'barrage', name:'弹幕压制', tip:'敌方远程射速 +70%、弹速 +25%', k:'down'},
  {id:'gravity', name:'重力井',  tip:'你的移速 -20%，但攻击力 +35%', k:'mix'},
  {id:'echo',   name:'回响弹',  tip:'每发子弹有 20% 概率额外射出一发', k:'up'},
  {id:'thunder',name:'链电',    tip:'每 2.2 秒落下一道闪电，连锁 3 个目标', k:'up'},
  {id:'famine', name:'饥荒',    tip:'经验 -40%，金币 +40%', k:'mix'},
  {id:'brittle',name:'脆甲',    tip:'护甲 -35%，移速 +15%、射速 +10%', k:'mix'},
  {id:'phantom',name:'虚影',    tip:'每 6 秒进入 0.9 秒无敌', k:'up'},
  {id:'siege',  name:'围城',    tip:'敌人数量 +45%，但血量 -15%', k:'mix'},
  {id:'armored', name:'铁甲潮',  tip:'所有敌人受到的伤害 -25%', k:'down'},
  {id:'frenzy',  name:'濒死狂化', tip:'敌人血量低于 35% 时移速 +50%', k:'down'},
  {id:'sniper',  name:'狙击手',  tip:'远程敌人弹速 +60%、伤害 +35%', k:'down'},
  {id:'swarmlord',name:'虫群领主', tip:'每波额外刷出 6 只小怪', k:'down'},
  {id:'noheal',  name:'绝疗',    tip:'治疗掉落 -70%，自然回血 -40%', k:'down'},
  {id:'bossrage',name:'首领狂怒', tip:'首领攻速 +25%、伤害 +25%', k:'down'},
  {id:'pact',    name:'血债',    tip:'伤害 +50%，生命上限 -20%', k:'mix'},
  {id:'shadow',  name:'疾影',    tip:'移速 +35%，护甲 -50%', k:'mix'},
  {id:'greedpact',name:'贪婪契约', tip:'金币 ×3，经验 -35%', k:'mix'},
  {id:'allin',   name:'孤注',    tip:'射速 +60%，受到的伤害 +30%', k:'mix'}
];

var SHOP_POOL = [
  {id:'med',    name:'急救包',   base:26, desc:'缺血越多补得越多；满血时不能购买',
   apply:function(p){ var miss = Math.min(1, Math.max(0, 1 - p.hp/(p.hpMax||1))); p.hp = Math.min(p.hpMax, p.hp + p.hpMax*(0.2 + 0.3*miss)); }},
  {id:'plate',  name:'装甲板',   base:32, desc:'生命上限 +30，并回满这部分',    apply:function(p){p.hpMax+=30;p.hp+=30;}},
  {id:'ammo',   name:'弹头校准', base:38, desc:'全部伤害 +12%',                apply:function(p){p.dmgAdd+=0.12;}},
  {id:'loader', name:'快速装填', base:38, desc:'射速 +10%',                    apply:function(p){p.rate*=1.1;}},
  {id:'magnet', name:'磁力核心', base:26, desc:'拾取范围 +30%',                apply:function(p){p.collect*=1.3;}},
  {id:'boots',  name:'轻装鞋',   base:30, desc:'移动速度 +8%',                 apply:function(p){p.spd*=1.08;}},
  {id:'luck',   name:'幸运护符', base:28, max:4, desc:'补给掉落概率 +6%',            apply:function(p){p.luck+=0.06;}},
  {id:'reroll', name:'战术重抽', base:24, desc:'本局重抽次数 +1',        apply:function(p){G.rerollExtra=(G.rerollExtra||0)+1; G.rerolls++;}},
  {id:'shock',  name:'冲击电容', base:44, max:4, desc:'冲击发生器 +1 级', school:'blast', apply:function(p){p.shock++;}},
  {id:'aura',   name:'灼烧核心', base:44, max:4, desc:'灼烧领域 +1 级',   school:'field', apply:function(p){p.aura++;}},
  {id:'ap',     name:'穿甲弹',   base:50, max:8, desc:'弹丸穿透 +1（最多 8 层，满层后不再上架）', apply:function(p){p.pierce++;}}
];
/* 首领战利品池：急救包在满血时会被浪费，单独排除 */
var LOOT_POOL = SHOP_POOL.filter(function(d){ return d.id !== 'med'; });

var META = [
  {id:'power',  name:'动能校准', desc:'全部伤害 +5%',        max:10, cost:60},
  {id:'vigor',  name:'结构加固', desc:'生命上限 +12',        max:10, cost:55},
  {id:'swift',  name:'步频优化', desc:'移动速度 +3%',        max:8,  cost:70},
  {id:'magnet', name:'磁力线圈', desc:'拾取范围 +6%',        max:6,  cost:80},
  {id:'focus',  name:'目标锁定', desc:'暴击率 +2%',          max:6,  cost:95},
  {id:'fortune',name:'资源回收', desc:'星核获取 +10%',       max:6,  cost:110},
  {id:'armor',  name:'复合涂层', desc:'护甲 +3%（减伤收益递减）', max:6, cost:130}
];

var CHARS = {
  /* school 是起手流派被动：blast 溅射 12%、ball 额外 +1 穿透、field 秒回 +0.4。
     旧版三个角色都没写 school，全部落到 ||'blast'，角色差异其实只有数值。 */
  vanguard:{key:'vanguard', name:'先锋',   desc:'均衡型：生命、火力、机动都在平均线上，适合第一次出战。起手爆裂系（命中溅射 12%）。弹道标准，扩散中等。', hp:130, dmg:13, rate:2.4,  spd:255, collect:74,  shots:2, color:P.cy, cost:0, school:'blast', wep:{spread:0.13, r:5,   life:1.4,  pb:1}},
  gunner:  {key:'gunner',   name:'炮手',   desc:'高单发伤害、低射速、血薄，需要用走位换取输出窗口。起手弹道系（自带 +1 穿透）。重弹：弹体大、初速慢、飞得更远。',   hp:100, dmg:19, rate:1.75, spd:245, collect:70,  shots:2, color:P.am, cost:900, school:'ball', wep:{spread:0.05, r:7,   life:1.9,  pb:0.9}},
  scout:   {key:'scout',    name:'侦察兵', desc:'移速与拾取范围极高，靠吃满经验快速滚雪球，但很脆。起手领域系（秒回 +0.4）。轻弹：弹体小、初速快、扩散大。',   hp:110, dmg:12, rate:2.6,  spd:305, collect:112, shots:2, color:P.scout, cost:1600, school:'field', wep:{spread:0.22, r:3.5, life:1.1,  pb:1.3}},
  engineer:{key:'engineer', name:'工兵',   desc:'重装型：生命最高、起手护甲 +10%，移速最慢。起手领域系，适合正面扛线。重炮：弹体最大、初速最慢、命中判定宽。', hp:160, dmg:10.5, rate:2.2, spd:225, collect:80, shots:2, color:P.steel, cost:2600, school:'field', armor:0.10, wep:{spread:0.10, r:8.5, life:1.35, pb:0.85}},
  berserker:{key:'berserker', name:'狂战士', desc:'极端输出：单发最高、射速慢、血薄。起手爆裂系，贴脸换伤害。霰弹：扩散最大、射程最短。', hp:88, dmg:23, rate:1.7, spd:272, collect:66, shots:2, color:P.red, cost:3600, school:'blast', wep:{spread:0.42, r:5, life:0.9, pb:1.05}}
};

var DIFF = {
  easy:     {key:'easy',      name:'休闲', hpMul:0.80, rateMul:0.82, reward:0.70},
  normal:   {key:'normal',    name:'普通', hpMul:1.00, rateMul:1.00, reward:1.0},
  hard:     {key:'hard',      name:'困难', hpMul:1.32, rateMul:1.28, reward:1.6},
  nightmare:{key:'nightmare', name:'噩梦', hpMul:1.75, rateMul:1.55, reward:2.3},
  inferno:  {key:'inferno',   name:'地狱', hpMul:2.20, rateMul:1.90, reward:3.2}
};

var ACH = [
  {id:'first', name:'第一次活下来', desc:'完成一局游戏',        check:function(s){return s.stats.runs >= 1;}, reward:40},
  {id:'w10',   name:'十波老手',     desc:'单局撑过 10 波',      check:function(s){return s.best.wave >= 10;}, reward:60},
  {id:'w20',   name:'二十波怪物',   desc:'单局撑过 20 波',      check:function(s){return s.best.wave >= 20;}, reward:100},
  {id:'k500',  name:'清场专家',     desc:'单局击杀 500 只',     check:function(s){return s.best.kills >= 500;}, reward:80},
  {id:'boss3', name:'首领终结者',   desc:'击败全部 3 种首领',   check:function(s){var b=s.stats.bosses; return !!(b.crush&&b.hatch&&b.lancer);}, reward:120},
  {id:'total', name:'长期战线',     desc:'累计击杀 3000 只',    check:function(s){return s.stats.kills >= 3000;}, reward:100},
  {id:'lv15',  name:'进化完成',     desc:'单局升到 15 级',      check:function(s){return s.stats.maxLevel >= 15;}, reward:90},
  {id:'w30',   name:'三十波幸存',   desc:'单局撑过 30 波',      check:function(s){return s.best.wave >= 30;}, reward:150},
  {id:'w50',   name:'五十波传奇',   desc:'单局撑过 50 波',      check:function(s){return s.best.wave >= 50;}, reward:200},
  {id:'runs10',name:'十局老兵',     desc:'累计完成 10 局',      check:function(s){return s.stats.runs >= 10;}, reward:90},
  {id:'k1k',   name:'千人斩',       desc:'单局击杀 1000 只',    check:function(s){return s.best.kills >= 1000;}, reward:130},
  {id:'allch', name:'全员集结',     desc:'解锁全部角色',        check:function(s){ var c=s.chars||{}; for (var k in CHARS){ if (!c[k]) return false; } return true; }, reward:250}
];
/* 每个成就补一个进度函数：图鉴里能直接看到"还差多少"，比干瞪着一个未点亮的条目有用 */
var ACH_F = 0;   /* 成就页：1=只看未达成 */
var DH_SORT = 0;  /* 每日历史清单：0=按日期倒序，1=按波次倒序 */
var _dhUndo = null; /* 本次会话内清空前的快照，供撤销恢复 */
var POISON_FILL_W = -1, POISON_FILL = 'rgba(90,220,120,0.045)';
var ACH_PROG = {
  first: function(s){ return [s.stats.runs || 0, 1]; },
  w10:   function(s){ return [(s.best && s.best.wave) || 0, 10]; },
  w20:   function(s){ return [(s.best && s.best.wave) || 0, 20]; },
  k500:  function(s){ return [(s.best && s.best.kills) || 0, 500]; },
  boss3: function(s){ var b = (s.stats && s.stats.bosses) || {}; return [(b.crush?1:0)+(b.hatch?1:0)+(b.lancer?1:0), 3]; },
  total: function(s){ return [(s.stats && s.stats.kills) || 0, 3000]; },
  lv15:  function(s){ return [(s.stats && s.stats.maxLevel) || 0, 15]; },
  w30:   function(s){ return [(s.best && s.best.wave) || 0, 30]; },
  w50:   function(s){ return [(s.best && s.best.wave) || 0, 50]; },
  runs10:function(s){ return [(s.stats && s.stats.runs) || 0, 10]; },
  k1k:   function(s){ return [(s.best && s.best.kills) || 0, 1000]; },
  allch: function(s){ var c = s.chars || {}, n = 0, t = 0; for (var k in CHARS){ t++; if (c[k]) n++; } return [n, t]; }
};

/* ================= 安全模式 ================= */
/* 独立于主存档：主存档损坏/清档时安全模式仍要生效；导入存档也不该把设备级降级状态带走。 */
function safeLoad(){
  try{
    var d = JSON.parse(localStorage.getItem(SAFE_KEY) || 'null');
    if (!d || typeof d !== 'object' || Array.isArray(d)) return;
    SAFEQ.lv = Math.max(0, Math.min(3, Math.floor(Number(d.lv) || 0)));
    SAFEQ.crashes = Math.max(0, Math.min(99, Math.floor(Number(d.crashes) || 0)));
    SAFEQ.clean = Math.max(0, Math.min(99, Math.floor(Number(d.clean) || 0)));
    SAFEQ.last = Math.max(0, Number(d.last) || 0);
  }catch(e){}
}
function safeWrite(){
  try{
    SAFEQ.last = Date.now();
    localStorage.setItem(SAFE_KEY, JSON.stringify({lv:SAFEQ.lv, crashes:SAFEQ.crashes, clean:SAFEQ.clean, last:SAFEQ.last}));
  }catch(e){}
}
function safeCrash(why){
  /* 同一次页面只记一次：一个异常常会连带触发多个 error/unhandledrejection */
  if (window.__safeCrashed) return;
  window.__safeCrashed = 1;
  SAFEQ.crashes++;
  SAFEQ.clean = 0;
  var lv = 1;
  if (SAFEQ.crashes >= 3) lv = 2;
  if (SAFEQ.crashes >= 5) lv = 3;
  SAFEQ.lv = Math.max(SAFEQ.lv, lv);
  safeWrite();
  try{ if (window.console && console.warn) console.warn('safe mode', why || '', SAFEQ); }catch(e){}
}
function safeCleanRun(){
  if (!G || G.practice || G.time < 60 || G.wave < 5) return;
  /* 有复活机会且还没用掉的死亡不是最终结算：玩家点复活后这一局还会继续。
     先记 clean 会让 L1/L2 靠“死一次再复活”反复恢复，和设备稳定性无关。 */
  if (G.canRevive && !G.revived && !G.daily) return;
  SAFEQ.clean++;
  var need = 3 + SAFEQ.lv * 2;
  if (SAFEQ.lv > 0 && SAFEQ.clean >= need){
    SAFEQ.lv--;
    SAFEQ.clean = 0;
    if (SAFEQ.lv === 0) SAFEQ.crashes = 0;
    safeWrite();
    try{ resize(); }catch(e){}
    try{ toast(EN_LANG ? ('Safe mode recovered · level ' + SAFEQ.lv) : ('安全模式已恢复 · 等级 ' + SAFEQ.lv)); }catch(e){}
  } else {
    safeWrite();
  }
}
function safeBootNote(){
  /* 启动 900ms 后才弹：玩家可能已经点开始进局了，这时再弹“安全模式”会盖在战斗画面上，
     看起来像开局异常提示。只在仍停留在主菜单时提示。 */
  if (!SAFEQ.lv || !G || G.state !== 'menu') return;
  try{
    toast(EN_LANG
      ? ('Safe mode L' + SAFEQ.lv + ' · previous run ended abnormally; effects reduced. Clean runs restore it.')
      : ('安全模式 L' + SAFEQ.lv + ' · 上次异常退出，已自动降低画质与敌人量；连续正常结算会逐级恢复。'));
  }catch(e){}
}

/* ================= 存档 ================= */
var SAVE_KEY = 'gz_survivor_v2';
var S = null;

function defaultSave(){
  return {
    core:0,
    v:2,
    best:{wave:0, time:0, kills:0, dps:0},
    runs:[],
    stats:{runs:0, kills:0, maxLevel:1, bosses:{crush:false, hatch:false, lancer:false}},
    up:{}, chars:{vanguard:true}, char:'vanguard', diff:'normal',
    set:{sfx:true, bgm:true, bgmSet:false, vib:true, vibLv:1, hand:false, fpsCap:0, quality:'high', stick:'fixed', speed:1, cycle:1, keys:'both', volHit:0.8, perf:false, shakeOff:false,
         /* 开关类默认值必须真的落进存档：缺键时 renderSettings 显示"开"，点一下 !undefined 还是"开" */
         autoPause:true, hudInfo:true, dmgSize:'auto', uiScale:1, autoQ:true,
         aimMode:'nearest',
         autoDetail:false, takenTh:50, dhSort:0,
         /* v167：loadSave 只按这里的键回填。下面这些后期新增的设置不在默认表里，
            重启后会被丢弃：音量回到 .8、图鉴筛选/搜索词/页签复位、
            地狱首通 hellClear 归零还能再领一次奖励、已锁升级与折叠状态全丢。 */
         vol:0.8, volBgm:0.8, padSens:1, eco:false, shakeManual:false,
         achFilter:0, upgFilter:0, gradeBest:'C', hellClear:0,
         lastQ:'', lastTab:'mon', menOpen:false, sGradeSfx:true, tipWaveSeen:false,
         grpOpen:{}, lockUpg:{}, qHist:[]},
    ach:{}, achPaid:{}, tutorial:false, modSeen:{}, modBest:{}, daily:{date:'', best:0, corePaid:false},
    pickStats:{}, bossBook:{}, checkpoint:null, autoResume:false, lastRescue:0, _savedAt:0,
    /* 这些字段一直在用，但没进默认表：loadSave 只按默认表的键回填，
       于是每次重启都会丢——按难度最佳、按难度评级、各周目最佳、连续登录、怪物击杀、战绩上限 */
    runsCap:30, bestByDiff:{}, gradeByDiff:{}, cycBest:{}, monKills:{}, dailyHist:[],
    streak:{last:'', days:0, total:0},
    /* 同一类坑：下面这些也在读写，但不在默认表里就等于每次启动都清零 */
    bestCy:1, coreEarned:0,
    today:{d:'', wave:0, kills:0, runs:0},
    charBest:{}, shopLock:{}, achFilter:0,
    quests:{date:'', runs:0, boss:0, best:0, paid:{}}
  };
}

function dayKeyValid(s){
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0,10) === s;
}

function loadSave(){
  var base = defaultSave();
  try{
    var raw = localStorage.getItem(SAVE_KEY);
    if (raw){
      var d = JSON.parse(raw);
      if (d && typeof d === 'object' && d.v === undefined){
        try{ localStorage.setItem(SAVE_KEY + '_v1bak', raw); }catch(e){}
        d.v = 2;
      }
      for (var k in base){
        if (d[k] === undefined) continue;
        if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])){
          var dv = d[k];
          /* 存档里这个键被写成 null / 数字 / 字符串时，直接拿它去下钻会抛异常，
             整段 try 吞掉后等于把全部进度清空，所以坏字段一律保留默认 */
          if (!dv || typeof dv !== 'object' || Array.isArray(dv)) continue;
          for (var k2 in base[k]){ if (dv[k2] === undefined) dv[k2] = base[k][k2]; }
          base[k] = dv;
        } else {
          base[k] = d[k];
        }
      }
      /* 主存档可用时清掉旧版备份，避免长期占配额 */
      try{ if (raw.length > 60000) localStorage.removeItem(SAVE_KEY + '_v1bak'); }catch(e){}
    }
  }catch(e){}
  S = base;
  /* v77：自动降档是运行期状态，换存档（清档/导入/重载）时必须从头评估；
     否则清完档画布仍停在 0.8/1.0 的降档分辨率，设置页还在报"检测到掉帧已下调" */
  try{ AUTOQ.lv = 0; AUTOQ.on = false; AUTOQ.slow = 0; AUTOQ.fast = 0; }catch(e){}
  if (!S.up) S.up = {};
  /* 坏存档/手改存档里的 char 可能是不存在的 id 或未解锁角色：开局会回退到先锋，
     但 charUsed 仍是坏 id，角色页没有出战中、charBest 还会记到一个不存在的角色上 */
  if (!S.chars || typeof S.chars !== 'object' || Array.isArray(S.chars)) S.chars = {};
  /* 解锁表只认 true/1：只导战绩写进来的 "false" 是字符串，真值判断下等于白送付费角色；
     不认识的 id 直接丢掉，角色页也不会出现幽灵条目 */
  for (var _ck in S.chars){
    if (!CHARS[_ck] || S.chars[_ck] !== true && S.chars[_ck] !== 1){ delete S.chars[_ck]; if (_ck === 'vanguard') S.chars.vanguard = true; }
  }
  if (!S.chars.vanguard) S.chars.vanguard = true;
  /* 星核/累计星核被写成字符串后，商店扣费会变成字符串减法（NaN），余额直接坏掉 */
  ['core','coreEarned','bestCy'].forEach(function(nk){
    var nv = Number(S[nk]);
    /* 导入档可以把星核写成 1e308，商店价格/周目成本会溢出成 Infinity；按现实上限收口 */
    S[nk] = (isFinite(nv) && nv >= 0) ? Math.min(1e15, nv) : 0;
  });
  /* 最高纪录同样可能来自手改/旧包：字符串波次会让 "if (G.wave > S.best.wave)" 比较失真，
     缺字段的 best 对象则可能永远不再更新 */
  if (!S.best || typeof S.best !== 'object' || Array.isArray(S.best)) S.best = {wave:0, time:0, kills:0, dps:0};
  ['wave','time','kills','dps'].forEach(function(bk0){
    var bv0 = Number(S.best[bk0]);
    S.best[bk0] = (isFinite(bv0) && bv0 >= 0) ? bv0 : 0;
  });
  /* 元升级等级被写成字符串时，lv+1 会拼成 "91" 这种怪物等级。
     v148：上限不是固定的 m.max——第 2 周目起 metaCap 会每档多 2 级；
     这里仍按 base max 截断，会把玩家花星核买到的周目加层在刷新时悄悄删掉。 */
  if (!S.up || typeof S.up !== 'object' || Array.isArray(S.up)) S.up = {};
  var _cycLoad = Math.min(1000, Math.max(1, Math.floor(Number(S.set && S.set.cycle) || 1)));
  if (!isFinite(_cycLoad)) _cycLoad = 1;
  /* 周目数必须落成数字：导入档/手改档写成字符串 "2" 时，结算里
     S.set.cycle = (S.set.cycle || 1) + 1 会拼成 "21"，下一局直接跳到第 21 周目 */
  S.set.cycle = _cycLoad;
  for (var _mi2 = 0; _mi2 < META.length; _mi2++){
    var _m2 = META[_mi2], _uv = Number(S.up[_m2.id]);
    var _capUp = _m2.max + (_cycLoad - 1) * 2;
    S.up[_m2.id] = (isFinite(_uv) && _uv >= 0) ? Math.min(_capUp, Math.floor(_uv)) : 0;
  }
  /* 首领讨伐标记只认真正的 true/1，"false" 字符串会把「首领终结者」白送出去 */
  if (!S.stats.bosses || typeof S.stats.bosses !== 'object' || Array.isArray(S.stats.bosses)) S.stats.bosses = {};
  ['crush','hatch','lancer'].forEach(function(bk2){
    S.stats.bosses[bk2] = (S.stats.bosses[bk2] === true || S.stats.bosses[bk2] === 1);
  });
  /* 今日任务计数与“完成一局”判定直接相加比较：字符串会拼成 "01" 导致任务永远差一格 */
  if (!S.quests || typeof S.quests !== 'object' || Array.isArray(S.quests)) S.quests = {};
  ['runs','boss','best'].forEach(function(qk){
    var qv = Number(S.quests[qk]);
    S.quests[qk] = (isFinite(qv) && qv >= 0) ? Math.min(1e9, Math.floor(qv)) : 0;
  });
  if (!S.quests.paid || typeof S.quests.paid !== 'object' || Array.isArray(S.quests.paid)) S.quests.paid = {};
  for (var _qp in S.quests.paid){ if (S.quests.paid[_qp] !== true && S.quests.paid[_qp] !== 1) delete S.quests.paid[_qp]; }
  /* 未知异变/抽取 id 会永久占图鉴计数，让“已收集 n/m”比实际大 */
  var _modIds = {}, _pickIds = {};
  for (var _mz=0; _mz<MODS.length; _mz++) _modIds[MODS[_mz].id] = 1;
  for (var _uz=0; _uz<UPG.length; _uz++) _pickIds[UPG[_uz].id] = 1;
  for (var _ez=0; _ez<EVO.length; _ez++) _pickIds['evo:' + EVO[_ez].id] = 1;
  /* 商店锁定键必须是真实商品：坏档/导入档塞垃圾 key 会占满 Object.keys 的 3 个锁定名额，
     让玩家再也锁不上任何商品，rollShop 却根本看不到这些条目 */
  var _shopIds = {};
  for (var _sz=0; _sz<SHOP_POOL.length; _sz++) _shopIds[SHOP_POOL[_sz].id] = 1;
  /* 这些“id→标记”的小表也可能被只导战绩/手改成字符串或数组：
     设置页保存折叠、锁定升级、商店锁定都会直接对其写属性，严格模式下会抛 TypeError */
  ['lockUpg','grpOpen','shopLock'].forEach(function(bk4){
    var bo = (bk4 === 'shopLock') ? S.shopLock : S.set[bk4];
    if (bk4 === 'lockUpg' || bk4 === 'grpOpen'){
      if (!bo || typeof bo !== 'object' || Array.isArray(bo)) bo = {};
      for (var bko in bo){
        if (bk4 === 'lockUpg' && !_pickIds[bko]){ delete bo[bko]; continue; }
        if (bk4 === 'grpOpen'){
          if (bo[bko] !== true && bo[bko] !== false) delete bo[bko];
        } else if (bo[bko] !== true && bo[bko] !== 1) delete bo[bko];
      }
      S.set[bk4] = bo;
    } else {
      if (!bo || typeof bo !== 'object' || Array.isArray(bo)) bo = {};
      /* 商店锁定只保留前 3 个：v77 的全锁曾把同名锁定攒到 5 个，
         而 rollShop 只认排在前 3 的，旧档里多出来的锁定既不生效也没入口提示。
         导入的外部存档同样可能带一堆合法 id，这里一并裁到 3 个。 */
      var _shopLockN = 0;
      for (var bks in bo){
        if (!_shopIds[bks] || (bo[bks] !== true && bo[bks] !== 1)){ delete bo[bks]; continue; }
        if (++_shopLockN > 3) delete bo[bks];
      }
      S.shopLock = bo;
    }
  });
  /* 图鉴筛选同样是字符串 "false" 会被当真；只认 1/true */
  S.set.upgFilter = (S.set.upgFilter === 1 || S.set.upgFilter === '1' || S.set.upgFilter === true) ? 1 : 0;
  var _hc0 = Number(S.set.hellClear);
  /* 地狱首通标记也只可能落在 1..1000 周目：导入档写十亿会让首通奖励永远不再触发 */
  S.set.hellClear = (isFinite(_hc0) && _hc0 >= 0) ? Math.min(1000, Math.floor(_hc0)) : 0;
  if (typeof S.set.lastQ !== 'string') S.set.lastQ = '';
  /* 抽取统计/异变遭遇次数：图鉴百分比与最近一局对比会读出 NaN */
  ['pickStats','modSeen'].forEach(function(mk3){
    var mm3 = S[mk3];
    if (!mm3 || typeof mm3 !== 'object' || Array.isArray(mm3)){ S[mk3] = {}; return; }
    var _allow = mk3 === 'modSeen' ? _modIds : _pickIds;
    for (var kk3 in mm3){
      if (!_allow[kk3]){ delete mm3[kk3]; continue; }
      var vv3 = Number(mm3[kk3]);
      if (!isFinite(vv3) || vv3 < 0) mm3[kk3] = 0; else mm3[kk3] = Math.min(1e9, Math.floor(vv3));
    }
  });
  /* 每日/今日/连续登录的计数同样要过一遍数字校验 */
  [['daily','best'],['today','wave'],['today','kills'],['today','runs'],['streak','days'],['streak','total']].forEach(function(pk){
    if (!S[pk[0]] || typeof S[pk[0]] !== 'object') S[pk[0]] = {};
    var pv = Number(S[pk[0]][pk[1]]);
    var capPv = (pk[0] === 'daily' || pk[0] === 'today') ? (pk[1] === 'best' || pk[1] === 'wave' ? 2000 : 1e9)
              : 36500;
    S[pk[0]][pk[1]] = (isFinite(pv) && pv >= 0) ? Math.min(capPv, Math.floor(pv)) : 0;
  });
  if (!S.char || !CHARS[S.char] || !S.chars[S.char]) S.char = 'vanguard';
  if (!S.ach || typeof S.ach !== 'object' || Array.isArray(S.ach)) S.ach = {};
  /* 成就表只认 ACH 里存在的 id：脏档/合并文本里的幽灵键会虚增“成就 n/12” */
  (function(){
    var _akOk = {};
    for (var _ai2=0; _ai2<ACH.length; _ai2++) _akOk[ACH[_ai2].id] = 1;
    for (var _akx in S.ach){ if (!_akOk[_akx] || (S.ach[_akx] !== true && S.ach[_akx] !== 1)) delete S.ach[_akx]; }
    if (!S.achPaid || typeof S.achPaid !== 'object' || Array.isArray(S.achPaid)) S.achPaid = {};
    for (var _apx in S.achPaid){ if (!_akOk[_apx] || !S.ach[_apx] || (S.achPaid[_apx] !== true && S.achPaid[_apx] !== 1)) delete S.achPaid[_apx]; }
  })();
  /* 只导战绩写进来的 "0"/"false" 字符串在真值判断下都是“开”，筛选会莫名生效 */
  S.set.achFilter = (S.set.achFilter === 1 || S.set.achFilter === '1' || S.set.achFilter === true) ? 1 : 0;
  ACH_F = S.set.achFilter ? 1 : 0;
  var _dsN = Number(S.set.dhSort); S.set.dhSort = (_dsN === 1 || _dsN === 2) ? _dsN : 0;
  if (!Array.isArray(S.runs)) S.runs = [];
  /* v155：runs 是导入/分享档里唯一没逐条消毒的数组。以前只在渲染时把 w/lv 转数字，
     但 r.mu/r.cy 会直接进战绩页 innerHTML，diffSuggest 还会拿 r.w 做字符串求和。
     这里统一把每条记录收敛成有限数字 + 有长度上限的字符串，导入档不能再污染后续逻辑。 */
  for (var _rn0=0; _rn0<S.runs.length; _rn0++){
    var _rr0 = S.runs[_rn0];
    if (!_rr0 || typeof _rr0 !== 'object' || Array.isArray(_rr0)){ S.runs[_rn0] = {w:0,lv:1,k:0,core:0,ts:0,c:'',d:'',dk:'',cy:1,mu:0}; continue; }
    /* 数字合法还不够：导入档能写 w:999999999，主菜单/战绩页的最高波次会被一条记录顶到十亿。
       按游戏真实上限夹紧，坏档只能显示一个不可能但不会误导的数据。 */
    var _rwN = Number(_rr0.w); _rr0.w = (isFinite(_rwN) && _rwN >= 0) ? Math.min(2000, Math.round(_rwN)) : 0;
    var _rlvN = Number(_rr0.lv); _rr0.lv = (isFinite(_rlvN) && _rlvN >= 1) ? Math.min(LEVEL_CAP, Math.round(_rlvN)) : 1;
    var _rkN = Number(_rr0.k); _rr0.k = (isFinite(_rkN) && _rkN >= 0) ? Math.min(1e9, Math.round(_rkN)) : 0;
    var _rcN = Number(_rr0.core); _rr0.core = (isFinite(_rcN) && _rcN >= 0) ? Math.min(1e9, Math.round(_rcN)) : 0;
    /* 和 set.cycle / G.cycle 的 1000 周目上限一致：夹到 99 会让 100+ 周目的战绩行显示成 99 */
    var _rcyN = Number(_rr0.cy); _rr0.cy = (isFinite(_rcyN) && _rcyN >= 1) ? Math.min(1000, Math.round(_rcyN)) : 1;
    var _rmuN = Number(_rr0.mu); _rr0.mu = (isFinite(_rmuN) && _rmuN > 0) ? Math.min(100, Math.round(_rmuN)) : 0;
    /* 导入档把时间写成 1e20 时，战绩页的 new Date(ts) 会是 Invalid Date，表头显示 NaN/NaN。
       真实记录不可能来自未来一天，超出就当作无时间记录，渲染时显示“—”。 */
    var _rtsN = Number(_rr0.ts);
    _rr0.ts = (isFinite(_rtsN) && _rtsN > 0 && _rtsN <= Date.now() + 86400000) ? _rtsN : 0;
    if (typeof _rr0.c !== 'string') _rr0.c = '';
    else if (_rr0.c.length > 80) _rr0.c = _rr0.c.slice(0,80);
    if (typeof _rr0.d !== 'string') _rr0.d = '';
    else if (_rr0.d.length > 24) _rr0.d = _rr0.d.slice(0,24);
    if (typeof _rr0.dk !== 'string' || !DIFF[_rr0.dk]) _rr0.dk = '';
  }
  if (!S.modSeen || typeof S.modSeen !== 'object' || Array.isArray(S.modSeen)) S.modSeen = {};
  /* 异变图鉴次数必须是数字：导入档写成 "2" 后 applyModifier 的 +1 会变成 "21" */
  for (var _msx in S.modSeen){
    var _msn = Number(S.modSeen[_msx]);
    if (isFinite(_msn) && _msn >= 0) S.modSeen[_msx] = Math.floor(_msn); else delete S.modSeen[_msx];
  }
  if (!S.daily || typeof S.daily !== 'object' || Array.isArray(S.daily)) S.daily = {date:'', best:0, kills:0, ran:false, corePaid:false};
  S.daily.date = (typeof S.daily.date === 'string') ? S.daily.date : '';
  S.daily.best = (typeof S.daily.best === 'number' && isFinite(S.daily.best) && S.daily.best >= 0) ? Math.min(2000, Math.floor(S.daily.best)) : 0;
  /* 每日击杀上限：旧档没有 kills 时按 0 处理；手改档写成字符串会让增量变 NaN */
  S.daily.kills = (typeof S.daily.kills === 'number' && isFinite(S.daily.kills) && S.daily.kills >= 0) ? Math.min(1e9, Math.floor(S.daily.kills)) : 0;
  S.daily.ran = (S.daily.ran === true || S.daily.ran === 1);
  /* corePaid 是“首通星核已领”的标记，"false" 字符串会被当真，第二天重打也拿不到奖励 */
  S.daily.corePaid = (S.daily.corePaid === true || S.daily.corePaid === 1);
  /* 今日战报同样可能来自旧档/只导战绩包：缺 runs 时结算里会变成字符串拼接或 NaN */
  if (S.today && typeof S.today === 'object' && !Array.isArray(S.today)){
    S.today.d = (typeof S.today.d === 'string') ? S.today.d : '';
    for (var _tdk in {wave:0, kills:0, runs:0}){
      S.today[_tdk] = (typeof S.today[_tdk] === 'number' && isFinite(S.today[_tdk]) && S.today[_tdk] >= 0) ? Math.floor(S.today[_tdk]) : 0;
    }
    /* 今日战报只来自真实局，但导入档可以随便写；超过游戏上限会让菜单显示“今日第 999999 波” */
    S.today.wave = Math.min(2000, S.today.wave);
    S.today.kills = Math.min(1e9, S.today.kills);
    S.today.runs = Math.min(1e9, S.today.runs);
    /* 跨日打开游戏时先清掉昨天的“今日”战报，否则菜单上的今日任务会显示成已完成，
       直到下一局结算才真正重置。 */
    var _tkNow = todayKey();
    if (S.today.d !== _tkNow) S.today = {d:_tkNow, wave:0, kills:0, runs:0};
  } else {
    S.today = {d:todayKey(), wave:0, kills:0, runs:0};
  }
  /* 连续天数/累计天数同样是结算时 +1 的字段：导入档写成 "3" 会变成 "31"，菜单直接显示 31 天 */
  if (!S.streak || typeof S.streak !== 'object' || Array.isArray(S.streak)) S.streak = {last:'', days:0, total:0};
  S.streak.last = (typeof S.streak.last === 'string') ? S.streak.last : '';
  ['days','total'].forEach(function(sk2){
    var sn2 = Number(S.streak[sk2]);
    /* 连续天数最多 100 年：手改档写 999999 会让菜单显示“连续 999999 天” */
    S.streak[sk2] = (isFinite(sn2) && sn2 >= 0) ? Math.min(36500, Math.floor(sn2)) : 0;
  });
  /* 引导完成标记只认布尔/1：导入档写成字符串 "false" 会被 if(!S.tutorial) 判成已完成 */
  if (typeof S.tutorial !== 'boolean') S.tutorial = (S.tutorial === true || S.tutorial === 1 || S.tutorial === 'true');
  /* 自动续局/降档救助时间同样是布尔与时间戳：字符串 false 会被当成真，刷新时直接进旧局 */
  if (typeof S.autoResume !== 'boolean') S.autoResume = (S.autoResume === true || S.autoResume === 1);
  var _lrs = Number(S.lastRescue);
  S.lastRescue = (isFinite(_lrs) && _lrs >= 0) ? _lrs : 0;
  if (typeof S.set.vol !== 'number') S.set.vol = 0.8;
  if (typeof S.set.volBgm !== 'number') S.set.volBgm = 0.8;
  if (!S.pickStats || typeof S.pickStats !== 'object' || Array.isArray(S.pickStats)) S.pickStats = {};
  /* 选取次数同理：字符串会在 chooseUpgrade 里做字符串拼接 */
  for (var _psx in S.pickStats){
    var _psn = Number(S.pickStats[_psx]);
    if (isFinite(_psn) && _psn >= 0) S.pickStats[_psx] = Math.floor(_psn); else delete S.pickStats[_psx];
  }
  /* 这几个开关不能只补默认值：导入 JSON/文本里的 "false"/"0" 字符串在 JS 里是真值，
     会把实时面板、自动暂停、自动降档变成永远打开 */
  var _boolDef = function(v, dflt){
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === '1' || v === 'true') return true;
    if (v === 0 || v === '0' || v === 'false') return false;
    return dflt;
  };
  S.set.hudInfo = _boolDef(S.set.hudInfo, true);
  S.set.autoPause = _boolDef(S.set.autoPause, true);
  /* 存档里的数值不做范围校验就是坑：uiScale=99 会让整个界面溢出屏幕，
     takenTh=0 会让每一波都被标成“重受创”，quality 非法值时设置页两个状态都不亮 */
  var _ui3 = Number(S.set.uiScale);
  S.set.uiScale = (!isFinite(_ui3) || _ui3 < 0.9 || _ui3 > 1.1) ? 1 : _ui3;
  var _tth = Number(S.set.takenTh);
  S.set.takenTh = ([25, 35, 50].indexOf(_tth) >= 0) ? _tth : 50;
  if (S.set.quality !== 'low' && S.set.quality !== 'high') S.set.quality = 'high';
  /* 按键模式非法时 mvSrc 与 mvMode 永远不相等，WASD/方向键会被整段 return 掉 */
  if (['both','wasd','arrow','numpad'].indexOf(S.set.keys) < 0) S.set.keys = 'both';
  /* 摇杆模式只认 fixed/float；字符串脏数据会让设置页两个状态都不亮 */
  if (S.set.stick !== 'fixed' && S.set.stick !== 'float') S.set.stick = 'fixed';
  /* 瞄准策略只认三种；脏字符串会让按钮标签和实际目标逻辑不一致 */
  if (['nearest','weak','boss'].indexOf(S.set.aimMode) < 0) S.set.aimMode = 'nearest';
  /* 白名单原来写的是 1.15/1.3，界面实际给的是 0.85/1/1.25，两边对不上等于没校验 */
  if (S.set.dmgSize !== 'auto'){
    var _dzs = Number(S.set.dmgSize);
    S.set.dmgSize = ([0.85, 1, 1.25].indexOf(_dzs) >= 0) ? _dzs : 'auto';
  }
  /* fpsCap 一直没有消毒：手改成 "60" 之类字符串后，设置页四个档位一个都不亮，限帧也不生效 */
  if ([0, 30, 60, 90, 120].indexOf(Number(S.set.fpsCap)) < 0) S.set.fpsCap = 0;
  else S.set.fpsCap = Number(S.set.fpsCap);
  S.set.autoQ = _boolDef(S.set.autoQ, true);
  S.set.autoDetail = _boolDef(S.set.autoDetail, false);
  S.set.vol = Math.min(1, Math.max(0, Number(S.set.vol)));
  S.set.volBgm = Math.min(1, Math.max(0, Number(S.set.volBgm)));
  if (!isFinite(S.set.vol)) S.set.vol = 0.8;
  if (!isFinite(S.set.volBgm)) S.set.volBgm = 0.8;
  /* 系统开启"减少动态效果"（前庭/晕动症用户常开）时，屏幕震动默认关闭，可在设置里改回来 */
  if (typeof S.set.shakeOff !== 'boolean'){
    var _rm = false;
    try{ _rm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){}
    /* 导入档里的 "false"/0 不能回落到系统偏好：那会把用户明确关掉的震动重新打开 */
    S.set.shakeOff = _boolDef(S.set.shakeOff, _rm);
  }
  S.set.eco = _boolDef(S.set.eco, false);
  /* 布尔开关只认 true/1/字符串 "true"：只导战绩/手改档写进来的 "false"
     在 JS 里是真值，会让关闭的音效、震动、单手模式、性能面板反而全部打开。
     缺字段时不能一律写成 false：音效/震动默认是开的，旧档没有这几项会被静音。 */
  var _bDef = {sfx:true, bgm:true, vib:true, hand:false, perf:false, bgmSet:false, shakeManual:false};
  ['sfx','bgm','vib','hand','perf','bgmSet','shakeManual'].forEach(function(sbk){
    var sbv = S.set[sbk];
    if (typeof sbv === 'boolean') return;
    if (sbv === 1 || sbv === '1' || sbv === 'true') S.set[sbk] = true;
    /* 明确写 0/"0"/"false" 是关闭；只有缺字段（null/undefined）才回落到默认。
       以前把显式 false 也回落到默认，导致导入档里关掉的音效/震动被重新打开 */
    else if (sbv === 0 || sbv === '0' || sbv === 'false') S.set[sbk] = false;
    else if (sbv === null || sbv === undefined) S.set[sbk] = _bDef[sbk];
    else S.set[sbk] = false;
  });
  if (S.set.sGradeSfx !== undefined && typeof S.set.sGradeSfx !== 'boolean'){
    S.set.sGradeSfx = (S.set.sGradeSfx === true || S.set.sGradeSfx === 1 || S.set.sGradeSfx === 'true');
  }
  if (S.set.menOpen !== undefined && typeof S.set.menOpen !== 'boolean'){
    S.set.menOpen = (S.set.menOpen === true || S.set.menOpen === 1 || S.set.menOpen === 'true');
  }
  if (S.set.tipWaveSeen !== undefined && typeof S.set.tipWaveSeen !== 'boolean'){
    S.set.tipWaveSeen = (S.set.tipWaveSeen === true || S.set.tipWaveSeen === 1 || S.set.tipWaveSeen === 'true');
  }
  if (!S.bossBook || typeof S.bossBook !== 'object') S.bossBook = {};
  /* 首领簿外来数据可能是 null / 字符串，图鉴与战报会直接读 rec.kills，先清成统一结构 */
  for (var _bk in S.bossBook){
    var _bv = S.bossBook[_bk];
    if (!_bv || typeof _bv !== 'object'){
      S.bossBook[_bk] = {kills:0, best:0};
    } else {
      if (typeof _bv.kills !== 'number' || !isFinite(_bv.kills)) _bv.kills = 0;
      if (typeof _bv.best !== 'number' || !isFinite(_bv.best)) _bv.best = 0;
    }
  }
  if (!S.quests) S.quests = {date:'', runs:0, boss:0, best:0, paid:{}};
  if (!S.stats || typeof S.stats !== 'object' || Array.isArray(S.stats)) S.stats = {runs:0, kills:0, maxLevel:1, bosses:{}};
  if (!S.stats.bosses) S.stats.bosses = {crush:false, hatch:false, lancer:false};
  /* 只导战绩的包/手改存档里 stats 可能是 {}：runs++ 与 kills += 会变成 NaN，
     之后局数、累计击杀、长期成就全部失效且再也回不来，必须逐项消毒 */
  S.stats.runs = (typeof S.stats.runs === 'number' && isFinite(S.stats.runs) && S.stats.runs >= 0) ? Math.min(1e9, Math.floor(S.stats.runs)) : 0;
  S.stats.kills = (typeof S.stats.kills === 'number' && isFinite(S.stats.kills) && S.stats.kills >= 0) ? Math.min(1e12, Math.floor(S.stats.kills)) : 0;
  S.stats.maxLevel = (typeof S.stats.maxLevel === 'number' && isFinite(S.stats.maxLevel) && S.stats.maxLevel >= 1) ? Math.min(LEVEL_CAP, Math.floor(S.stats.maxLevel)) : 1;
  /* 同一个坑：只导战绩能带进来 best:{}，之后比最佳波次、算评级、成就全拿 undefined 去比 */
  if (!S.best || typeof S.best !== 'object' || Array.isArray(S.best)) S.best = {};
  ['wave','time','kills','dps'].forEach(function(bk){
    S.best[bk] = (typeof S.best[bk] === 'number' && isFinite(S.best[bk]) && S.best[bk] >= 0) ? S.best[bk] : 0;
  });
  /* 这些“纪录”会被主菜单/里程碑直接展示：导入档写 999999999 会让下一里程碑差十亿波 */
  S.best.wave = Math.floor(Math.min(2000, S.best.wave));
  S.best.time = Math.min(1e7, S.best.time);
  S.best.kills = Math.floor(Math.min(1e9, S.best.kills));
  S.best.dps = Math.min(1e12, S.best.dps);
  /* 同一类脏档：分难度纪录/周目纪录/角色最佳/异变最佳都可能是只导战绩带进来的空对象或字符串 */
  if (!S.bestByDiff || typeof S.bestByDiff !== 'object' || Array.isArray(S.bestByDiff)) S.bestByDiff = {};
  for (var _bdk in S.bestByDiff){
    var _bdo = S.bestByDiff[_bdk];
    if (!_bdo || typeof _bdo !== 'object'){ S.bestByDiff[_bdk] = {wave:0, kills:0}; continue; }
    _bdo.wave = (typeof _bdo.wave === 'number' && isFinite(_bdo.wave) && _bdo.wave >= 0) ? Math.floor(Math.min(2000, _bdo.wave)) : 0;
    _bdo.kills = (typeof _bdo.kills === 'number' && isFinite(_bdo.kills) && _bdo.kills >= 0) ? Math.floor(Math.min(1e9, _bdo.kills)) : 0;
  }
  ['cycBest','charBest','modBest'].forEach(function(mapk){
    if (!S[mapk] || typeof S[mapk] !== 'object' || Array.isArray(S[mapk])) S[mapk] = {};
    for (var _mk in S[mapk]){
      var _mv = S[mapk][_mk];
      S[mapk][_mk] = (typeof _mv === 'number' && isFinite(_mv) && _mv >= 0) ? Math.floor(Math.min(2000, _mv)) : 0;
    }
  });
  /* 首领档案/怪物击杀同样会被只导战绩覆盖：bb.kills += 1 遇到字符串立刻变 NaN */
  if (!S.bossBook || typeof S.bossBook !== 'object' || Array.isArray(S.bossBook)) S.bossBook = {};
  /* 首领图鉴只认 BDEF 里存在的 key，未知条目会占“已击杀 n/m”的坑 */
  (function(){
    var _bk2 = {};
    for (var _bi2=0; _bi2<BDEF.length; _bi2++) _bk2[BDEF[_bi2].key] = 1;
    for (var _bkey in S.bossBook){ if (!_bk2[_bkey]) delete S.bossBook[_bkey]; }
  })();
  for (var _bbk in S.bossBook){
    var _bbo = S.bossBook[_bbk];
    if (!_bbo || typeof _bbo !== 'object'){ delete S.bossBook[_bbk]; continue; }
    _bbo.kills = (typeof _bbo.kills === 'number' && isFinite(_bbo.kills) && _bbo.kills >= 0) ? Math.min(1e9, Math.floor(_bbo.kills)) : 0;
    _bbo.best = (typeof _bbo.best === 'number' && isFinite(_bbo.best) && _bbo.best >= 0) ? Math.min(1e7, Math.floor(_bbo.best)) : 0;
  }
  if (!S.monKills || typeof S.monKills !== 'object' || Array.isArray(S.monKills)) S.monKills = {};
  for (var _mnk in S.monKills){
    var _mnv = S.monKills[_mnk];
    S.monKills[_mnk] = (typeof _mnv === 'number' && isFinite(_mnv) && _mnv >= 0) ? Math.min(1e9, Math.floor(_mnv)) : 0;
  }
  /* 战绩数组的单条记录也要过一遍：坏档里可能有 null/字符串 w，趋势箭头和结算对比会读出 undefined */
  if (!Array.isArray(S.runs)) S.runs = [];
  for (var _ri = S.runs.length - 1; _ri >= 0; _ri--){
    var _r0 = S.runs[_ri];
    if (!_r0 || typeof _r0 !== 'object' || Array.isArray(_r0)){ S.runs.splice(_ri, 1); continue; }
    ['w','lv','k','t','core','ts','cy','mu'].forEach(function(rk){
      _r0[rk] = (typeof _r0[rk] === 'number' && isFinite(_r0[rk])) ? _r0[rk] : 0;
    });
    if (typeof _r0.d !== 'string') _r0.d = '普通';
    if (typeof _r0.dk !== 'string') _r0.dk = 'normal';
    if (typeof _r0.c !== 'string') _r0.c = '—';
  }
  /* 每日榜历史：字符串日期/坏数值会让战绩页的 7 日曲线画出 NaN 高度；
     导入/手改档还可能出现同一天两条，曲线和“已存 N 天”会重复计数。
     这里按日期合并，保留当天的最高波次。 */
  if (!Array.isArray(S.dailyHist)) S.dailyHist = [];
  var _dhKeys = {}, _dhClean = [];
  for (var _dh = 0; _dh < S.dailyHist.length; _dh++){
    var _dhe = S.dailyHist[_dh];
    if (!_dhe || typeof _dhe !== 'object' || !dayKeyValid(_dhe.d)) continue;
    var _dhb = Number(_dhe.best);
    _dhe.best = (isFinite(_dhb) && _dhb >= 0) ? Math.min(2000, Math.floor(_dhb)) : 0;
    if (_dhKeys[_dhe.d]){ _dhKeys[_dhe.d].best = Math.max(_dhKeys[_dhe.d].best || 0, _dhe.best); continue; }
    _dhKeys[_dhe.d] = _dhe; _dhClean.push(_dhe);
  }
  S.dailyHist = _dhClean;
  S.dailyHist.sort(function(a2,b2){ return a2.d < b2.d ? 1 : (a2.d > b2.d ? -1 : 0); });
  if (S.dailyHist.length > 30) S.dailyHist.length = 30;
  /* 分难度评级只认 C/B/A/S：坏档写进来的小写/数字会让战绩页显示空白，且永远升不了级 */
  if (!S.gradeByDiff || typeof S.gradeByDiff !== 'object' || Array.isArray(S.gradeByDiff)) S.gradeByDiff = {};
  for (var _gdk in S.gradeByDiff){
    if (['easy','normal','hard','nightmare','inferno'].indexOf(_gdk) < 0){ delete S.gradeByDiff[_gdk]; continue; }
    if (['C','B','A','S'].indexOf(S.gradeByDiff[_gdk]) < 0) S.gradeByDiff[_gdk] = 'C';
  }
  /* 关键数值被写坏（NaN/字符串）时，后面 Math.max/min 会一路传毒，这里统一收口 */
  var _nf = function(o, key, dflt){ if (typeof o[key] !== 'number' || !isFinite(o[key])) o[key] = dflt; };
  _nf(S.set, 'cycle', 1); _nf(S.set, 'speed', 1); _nf(S.set, 'volHit', 0.8);
  if (S.set.cycle < 1) S.set.cycle = 1;
  /* 周目必须是 1..1000 的整数：手改/导入档写 1.5 会让菜单、战绩页和敌人倍率都出现半周目 */
  S.set.cycle = Math.floor(Math.min(1000, S.set.cycle));
  /* 第 50 波结算时 set.cycle 会先加到下一周目，但 bestCy 只按本局的 G.cycle 算，
     结算页“已解锁第 2 周目”而战绩页“最高周目”还停在 1。读档时也把旧档补齐。 */
  /* bestCy 同样可能是导入档里的字符串：不落成数字，Math.max 比较时会被隐式转换，
     显示页却把 "2" 原样输出，和新档的 2 混在一起 */
  var _bcN = Math.floor(Number(S.bestCy));
  S.bestCy = (isFinite(_bcN) && _bcN >= 1) ? Math.min(1000, _bcN) : 1;
  if (S.bestCy < S.set.cycle) S.bestCy = S.set.cycle;
  /* 倍速只认面板能选的四档，否则 HUD 会显示 ×99 且与降速逻辑打架 */
  if ([0.5,1,2,3,5,10].indexOf(S.set.speed) < 0) S.set.speed = 1;
  /* 震动强度按钮只有 1/2/3 三档，非法值会让设置页三个按钮全不亮 */
  if ([1,2,3].indexOf(Number(S.set.vibLv)) < 0) S.set.vibLv = 1; else S.set.vibLv = Number(S.set.vibLv);
  S.set.volHit = Math.min(1, Math.max(0, Number(S.set.volHit)));
  if (!isFinite(S.set.volHit)) S.set.volHit = 0.8;
  /* 手柄灵敏度滑杆只有 0.6~2.0，坏档给 0 会让摇杆死区无限大 */
  var _ps = Number(S.set.padSens);
  S.set.padSens = (isFinite(_ps) && _ps >= 0.6 && _ps <= 2) ? _ps : 1;
  /* 历史最佳评级只认 C/B/A/S：坏档写个小写 s 会让弹窗显示非法字母并卡住升级 */
  if (['C','B','A','S'].indexOf(S.set.gradeBest) < 0) S.set.gradeBest = 'C';
  _nf(S, 'core', 0);
  /* v167：主菜单“存档更新”读的是 _savedAt，坏档/旧档没有这个键时不能显示 Invalid Date */
  _nf(S, '_savedAt', 0);
  /* 导入档可以写 1e300：new Date(1e300) 是 Invalid Date，主菜单“存档更新”会显示 NaN.NaN。
     存档时间不可能来自未来一天，超出范围直接当作无时间记录。 */
  if (S._savedAt < 0 || S._savedAt > Date.now() + 86400000) S._savedAt = 0;
  if (S.best && typeof S.best === 'object'){ _nf(S.best,'wave',0); _nf(S.best,'time',0); _nf(S.best,'kills',0); }
  else S.best = {wave:0, time:0, kills:0};
  if (!S.bestByDiff || typeof S.bestByDiff !== 'object') S.bestByDiff = {};
  /* 战绩列表外来数据：必须是数组、按 runsCap 截断、关键字段转数字，否则统计与导出体积都被污染 */
  if (!Array.isArray(S.runs)) S.runs = [];
  S.runs = S.runs.filter(function(r){ return r && typeof r === 'object'; });
  var _capA = (typeof S.runsCap === 'number' && isFinite(S.runsCap)) ? S.runsCap : 30;
  _capA = Math.floor(Math.max(5, Math.min(60, _capA)));
  S.runsCap = _capA;
  for (var _ri = 0; _ri < S.runs.length; _ri++){
    var _r = S.runs[_ri];
    ['w','k','lv','t','cy','core','ce'].forEach(function(kk){
      /* 战绩页直接展示这些字段：导入档写 1.5 会显示“第 1.5 波/1.5 级”，负数时长也会原样打印 */
      var _rn = typeof _r[kk] === 'number' && isFinite(_r[kk]) && _r[kk] >= 0 ? _r[kk] : 0;
      _r[kk] = Math.floor(_rn);
    });
    /* 白名单只列了三档：困难/噩梦的局一刷新就被改判成普通，分难度中位线与对比全错位 */
    if (!(_r.dk && DIFF[_r.dk])) _r.dk = 'normal';
    if (typeof _r.d !== 'string') _r.d = '';
  }
  if (S.runs.length > _capA) S.runs.length = _capA;
  /* 导入/坏档里可能有 15 级以上的局，maxLevel 不同步会让“进化完成”成就永远差一截 */
  for (var _mi = 0; _mi < S.runs.length; _mi++){
    if ((S.runs[_mi].lv || 0) > (S.stats.maxLevel || 1)) S.stats.maxLevel = S.runs[_mi].lv;
  }
  /* 旧版/第三方只导战绩包可能只带 runs 不带 stats：stats 默认 0 时，
     战绩页会显示“总击杀 0 / 出战局数 0”，但下面列着几十条有击杀的记录。
     这里用可见战绩补一个下限；有真实累计值时不会被改动。 */
  if (S.runs.length && S.stats.runs === 0 && S.stats.kills === 0){
    var _rsumK = 0;
    for (var _rki = 0; _rki < S.runs.length; _rki++) _rsumK += (S.runs[_rki].k || 0);
    S.stats.runs = S.runs.length;
    S.stats.kills = Math.min(1e12, _rsumK);
  }
  /* 搜索历史：只留字符串，限量 3 条，避免脏档在图鉴里生成 [object Object] 按钮 */
  if (!Array.isArray(S.set.qHist)) S.set.qHist = [];
  S.set.qHist = S.set.qHist.filter(function(x){ return typeof x === 'string' && x.length > 0 && x.length <= 24; }).slice(0, 3);
  /* 续局点必须是对象且波次合法：导入/坏档写个字符串或数组，菜单会显示 [object Object]，
     续局也可能拿坏字段一路算下去 */
  if (S.checkpoint && (typeof S.checkpoint !== 'object' || Array.isArray(S.checkpoint))) S.checkpoint = null;
  if (S.checkpoint && (typeof S.checkpoint.wave !== 'number' || !isFinite(S.checkpoint.wave) || S.checkpoint.wave < 1)) S.checkpoint = null;
  /* needPick 可能被旧档/手改写成 "false" 或 0：用真值判断会把“不需要选卡”的续局挡在门外，
     统一收敛成布尔；只有真正的 true/1/"true" 才表示有待选卡。 */
  if (S.checkpoint){
    var _cpNeed = S.checkpoint.needPick;
    S.checkpoint.needPick = (_cpNeed === true || _cpNeed === 1 || _cpNeed === '1' || _cpNeed === 'true');
  }
  /* 难度收敛为 3 档：旧的困难/噩梦映射到现档位 */
  if (S.diff === 'hard') S.diff = 'normal';
  else if (S.diff === 'nightmare') S.diff = 'inferno';
  if (!DIFF[S.diff]) S.diff = 'normal';
  /* 读档/导入/恢复默认后把图鉴的两个筛选开关同步到内存：
     UPGF_ON / ACH_F 在文件后半段才初始化，启动时先按默认值跑，loadSave 后如果不补，
     刷新前选中的「只看未锁/只看未达成」会被悄悄重置成全部。 */
  try{
    ACH_F = (S.set && S.set.achFilter) ? 1 : 0;
    UPGF_ON = (S.set && S.set.upgFilter) ? 1 : 0;
    UPG_F = UPGF_ON ? 'unl' : 'all';
  }catch(e){}
}
/* 图鉴"只看未锁"筛选要记住：刷新后不能自己跳回"全部" */
try{ UPGF_ON = (S && S.set && S.set.upgFilter) ? 1 : 0; UPG_F = UPGF_ON ? 'unl' : 'all'; }catch(e){}

function purgeBigCaches(){
  try{
    var ks = [], i;
    for (i=0;i<localStorage.length;i++){
      var k = localStorage.key(i);
      if (!k) continue;
      if (k.indexOf('gzpk_') === 0 || k === SAVE_KEY + '_v1bak') ks.push(k);
    }
    for (i=0;i<ks.length;i++) localStorage.removeItem(ks[i]);
  }catch(e){}
}
var _saveTimer = 0, _savePending = false;
/* 设置页每点一下、商店每刷一次都会连着触发存档。原来每次都同步 stringify + 写盘，
   短时间连点会明显卡一下；这里把 120ms 内的多次写盘合并，关键路径（结算/退出/切后台）仍走立即写 */
function saveNow(immediate){
  if (!immediate){
    if (_savePending) return;
    _savePending = true;
    clearTimeout(_saveTimer);
    _saveTimer = setTimeout(function(){ _savePending = false; saveNow(true); }, 120);
    return;
  }
  _savePending = false;
  clearTimeout(_saveTimer);
  saveNowReal();
}

var _saveWarned = false;
function saveNowReal(){
  S.v = 2;
  /* 时间戳先写进待存对象，写入成功才保留；三次都失败就回滚。
     原来成功后再赋值，会让 localStorage 里永远存的是“上一次”的保存时间；
     写成一开始就赋值则失败时又会显示成功，两种情况都要避开。 */
  var _prevSavedAt = S._savedAt;
  S._savedAt = Date.now();
  var txt = '';
  try{ txt = JSON.stringify(S); }catch(e){ S._savedAt = _prevSavedAt; return; }
  try{ localStorage.setItem(SAVE_KEY, txt); return; }catch(e){}
  /* 配额满：清缓存/旧备份后重试，仍不行就精简战绩再试 */
  purgeBigCaches();
  try{ localStorage.setItem(SAVE_KEY, txt); return; }catch(e){}
  try{
    var _capQ = (typeof S.runsCap === 'number' && isFinite(S.runsCap)) ? S.runsCap : 30;
    _capQ = Math.max(5, Math.min(60, _capQ));
    if (S.runs && S.runs.length > _capQ) S.runs = S.runs.slice(0, _capQ);
    txt = JSON.stringify(S);
    localStorage.setItem(SAVE_KEY, txt);
    return;
  }catch(e){}
  S._savedAt = _prevSavedAt;
  /* 三次都写不进去：多半是无痕/隐私模式或站点存储被禁用。别静默失败，让玩家知道进度不会保存 */
  if (!_saveWarned){
    _saveWarned = true;
    try{ toast(EN_LANG ? 'Storage unavailable: this run will not be saved' : '本地存储不可用：本局进度不会保存，刷新后无法继续'); }catch(e){}
  }
}

/* ================= 音效 ================= */
var AU = {ctx:null, bgmTimer:null, step:0};
var BGM_NOTES = [396,0,440,0,349,0,392,0,330,0,392,0,294,0,330,0];

function audioCtx(){
  if (!AU.ctx){
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    AU.ctx = new AC();
  }
  if (AU.ctx.state === 'suspended'){ try{ AU.ctx.resume(); }catch(e){} }
  return AU.ctx;
}

var _toneLast = {t:0, f:0};

function tone(freq, dur, type, vol, music, hit, force){
  /* 开关统一在这里把住：sfx() 里有检查，但开局音、BGM 二次音这些直接调 tone 的地方会漏 */
  if (!force && typeof S !== 'undefined' && S && S.set){
    if (music){ if (S.set.bgm === false) return; }
    else if (S.set.sfx === false) return;
  }
  var now = Date.now();
  if (Math.abs(freq - _toneLast.f) < 1 && now - _toneLast.t < 55) return;
  _toneLast.f = freq; _toneLast.t = now;
  var ac = audioCtx();
  if (!ac) return;
  try{
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'square';
    o.frequency.value = freq;
    var mv = (S && S.set) ? (music ? (typeof S.set.volBgm === 'number' ? S.set.volBgm : 0.8)
                                   : (typeof S.set.vol === 'number' ? S.set.vol : 1)) : 1;
    if (hit && S && S.set && typeof S.set.volHit === 'number') mv *= S.set.volHit;
    var vv = (vol || 0.04) * mv;
    g.gain.value = Math.max(0.0001, vv);
    o.connect(g); g.connect(ac.destination);
    /* 播完主动断开：振荡器被 destination 引用，不 disconnect 会一直挂在音频图上 */
    o.onended = function(){ try{ o.disconnect(); g.disconnect(); }catch(e){} };
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.stop(ac.currentTime + dur + 0.02);
  }catch(e){}
}

var _sfxKillT = 0, _sfxCritT = 0, _sfxHurtT = 0, _sfxCoinT = 0;
/* 四个节流时间戳都必须在严格模式下显式声明，否则读未声明变量直接抛 ReferenceError（曾让重抽整条链路中断） */
function sfx(kind){
  if (!S.set.sfx) return;
  if (G && G.speed >= 5 && (kind === 'shoot' || kind === 'kill')) return;
  if (kind === 'shoot')  tone(940, 0.035, 'square', 0.016);
  if (kind === 'kill'){
    /* 连杀时每秒几十次击杀，音效必须节流，否则每只怪都新建振荡器 */
    var kt = Date.now();
    if (kt - (_sfxKillT || 0) < 55) return;
    _sfxKillT = kt;
    tone(520 + Math.min(G.comboK || 0, 10)*22, 0.06, 'triangle', 0.025, false, true);
  }
  if (kind === 'killBig'){ tone(560, 0.16, 'triangle', 0.05, false, true); tone(300, 0.22, 'sine', 0.04, false, true); }
  /* 暴击/受击/拾取在高密度战斗里每帧可能触发十几次，每次都会新建振荡器；
     人耳在 60~80ms 内分辨不出两次同样的短音，按类型各自节流 */
  if (kind === 'crit'){
    var ct = Date.now();
    if (ct - (_sfxCritT || 0) < 70) return;
    _sfxCritT = ct;
    tone(900, 0.07, 'square', 0.03, false, true);
  }
  if (kind === 'hurt'){
    var ht = Date.now();
    if (ht - (_sfxHurtT || 0) < 85) return;
    _sfxHurtT = ht;
    tone(180, 0.09,  'sawtooth', 0.05);
  }
  if (kind === 'level'){ tone(660, 0.12, 'sine', 0.06); setTimeout(function(){ tone(880, 0.14, 'sine', 0.06); }, 90); }
  if (kind === 'boss')   tone(110, 0.55,  'sawtooth', 0.07);
  if (kind === 'coin'){
    var nt = Date.now();
    if (nt - (_sfxCoinT || 0) < 55) return;
    _sfxCoinT = nt;
    tone(1240, 0.05, 'sine', 0.03);
  }
  if (kind === 'ui')     tone(640, 0.05, 'sine', 0.04);
  if (kind === 'revive'){ tone(300,0.18,'sine',0.06); setTimeout(function(){ tone(540,0.2,'sine',0.06); }, 140); }
}

function bgmApply(){
  if (AU.bgmTimer){ clearInterval(AU.bgmTimer); AU.bgmTimer = null; }
  if (!S.set.bgm) return;
  AU.step = 0;
  AU.bgmTimer = setInterval(function(){
    /* 暂停、升级弹窗、结算时把节拍挂起，别在面板背后继续演奏 */
    if (G && G.state && G.state !== 'playing') return;
    var tense = !!(G && G.boss);
    var low = !!(G && G.player && G.player.hp < G.player.hpMax*0.3);
    var arr = tense ? [262,0,247,0,233,0,247,0] : BGM_NOTES;
    var f = arr[AU.step % arr.length];
    AU.step++;
    if (f) tone(f * (tense ? 0.5 : 1) * (low ? 0.55 : 1), 0.85, 'sine', 0.028, true);
    if (AU.step % 8 === 0) tone(low ? 84 : 196, 1.6, 'triangle', 0.012, true);
  }, 900);
}

var SRC_NAME = {swarm:'虫群', grunt:'爬行者', runner:'疾行虫', tank:'重甲兽', shooter:'吐酸者', elite:'精英', boss:'首领', hunter:'猎手', zone:'毒圈', hold:'发生器'};
var SRC_NAME_EN = {swarm:'Swarm', grunt:'Crawler', runner:'Runner', tank:'Heavy Brute', shooter:'Acid Spitter', elite:'Elite', boss:'Boss', hunter:'Hunter', zone:'Shrinking Zone', hold:'Spawner'};

/* ================= 工具 ================= */
/* 死因是存档里的中文字符串，英文界面显示时做一次反查 */
var DC_EN = {'虫群':'Swarm Bug','爬行者':'Crawler','疾行虫':'Runner','重甲兽':'Heavy Brute','吐酸者':'Acid Spitter',
  '精英':'Elite','首领':'Boss','猎手':'Hunter','毒圈':'Shrinking Zone','发生器':'Generator','未知':'Unknown'};
function dcEN(v){
  if (!v) return v;
  var m = v.match(/首领「([^」]+)」(.*)/);
  if (m){
    var bzh = m[1], bkey = null;
    /* 首领名本身是中文定义：英文模式不能只把「首领」换成 Boss，名字还得走一遍 bdef 词表 */
    var BOSS_CN = { '碾碎者':'crush', '孵化者':'hatch', '裂地者':'lancer' };
    if (BOSS_CN[bzh]) bkey = BOSS_CN[bzh];
    if (!bkey && typeof BDEF !== 'undefined'){
      for (var i=0;i<BDEF.length;i++){ if (BDEF[i].name === bzh){ bkey = BDEF[i].key; break; } }
    }
    if (bkey && typeof enName === 'function') bzh = enName('bdef', bkey) || bzh;
    var tail = m[2] ? m[2].replace(/首领/,'Boss').replace('一阶段','Phase 1').replace('二阶段','Phase 2').replace('狂暴','Enrage') : '';
    return 'Boss "' + bzh + '"' + tail;
  }
  return DC_EN[v] || v;
}
/* 英文局里存下来的死因在中文界面下也要能看懂：反查表 + Boss "name" 形态 */
var DC_ZH = {'Swarm Bug':'虫群','Swarm':'虫群','Crawler':'爬行者','Runner':'疾行虫','Heavy Brute':'重甲兽',
  'Acid Spitter':'吐酸者','Elite':'精英','Boss':'首领','Hunter':'猎手','Shrinking Zone':'毒圈',
  'Spawner':'发生器','Generator':'发生器','Unknown':'未知'};
function dcZH(v){
  if (!v) return v;
  var m = /^Boss "([^"]+)"([\s\S]*)$/.exec(v);
  if (m){
    var bzh = m[1];
    if (typeof BDEF !== 'undefined' && typeof enName === 'function'){
      for (var i=0;i<BDEF.length;i++){
        if ((enName('bdef', BDEF[i].key) || BDEF[i].name) === bzh){ bzh = BDEF[i].name; break; }
      }
    }
    var tail = m[2].replace(/ · Phase 1/g, ' · 一阶段').replace(/ · Phase 2/g, ' · 二阶段').replace(/ · Enrage/g, ' · 狂暴');
    return '首领「' + bzh + '」' + tail;
  }
  return DC_ZH[v] || v;
}
/* 战绩/主菜单里的旧局死因按当前语言显示，避免中英切换后一半中文一半英文 */
function runCauseText(c){ if (!c) return '—'; return EN_LANG ? dcEN(c) : dcZH(c); }

function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
/* 金币内部允许小数（异变倍率会产出 1.4 枚），显示与花钱判断统一向下取整 */
function coinNow(){ var c = (G && typeof G.coins === 'number' && isFinite(G.coins)) ? G.coins : 0; return Math.max(0, Math.floor(c + 1e-9)); }
/* 本局金币收入：结算里的“金币/分”必须用它，不能用余额（余额含上局剩下的，还会被商店消费吃掉） */
function coinAdd(v){
  /* NaN/Infinity 一旦写进 G.coins，coinNow 会一直返回 NaN，商店所有购买判定都失效 */
  if (!G || typeof v !== 'number' || !isFinite(v) || v === 0) return;
  G.coins = (G.coins || 0) + v;
  G.coinEarned = (G.coinEarned || 0) + v;
}
function rnd(a,b){ return a + Math.random()*(b-a); }
function dist2(ax,ay,bx,by){ var dx=ax-bx, dy=ay-by; return dx*dx + dy*dy; }
/* 数组顺序不影响表现的回收：把末尾元素补到空位再截断，O(1) 替代 splice 的整体前移。
   只能用在倒序遍历、且末尾元素已经处理过的场景。 */
function swapDrop(a, i){
  var last = a.length - 1;
  if (i < 0 || i > last) return;
  if (i !== last) a[i] = a[last];
  a.length = last;
}
/* toLocaleString 在手机上很贵且 HUD 每帧都要调用，这里手写千分位。
   HUD 里击杀、金币、DPS 每帧交替调用，单槽缓存会互相顶掉、每一帧都重算，
   改成小字典缓存（64 个后清空），多值交替时直接命中 */
var _fmtCache = Object.create(null), _fmtN = 0, _fmtQ = [];
function fmt(n){
  n = Math.round(n);
  /* 溢出成 Infinity 时原来一律显示 0：周目很高时基地强化价格会变成“0 星核”，
     点下去却提示星核不足，前后矛盾。这里把非有限值显示成明确符号，NaN 仍按 0 处理。 */
  if (!isFinite(n)) return n === Infinity ? '∞' : (n === -Infinity ? '-∞' : '0');
  var _raw = n;
  var hit = _fmtCache[_raw];
  if (hit !== undefined) return hit;
  var neg = n < 0; if (neg) n = -n;
  var str = '' + n, out = '', cnt = 0;
  for (var i=str.length-1; i>=0; i--){
    out = str.charAt(i) + out;
    if (++cnt % 3 === 0 && i > 0) out = ',' + out;
  }
  out = neg ? ('-' + out) : out;
  _fmtCache[_raw] = out; _fmtQ.push(_raw);
  if (++_fmtN > 256){
    var _cut = _fmtQ.splice(0, 64);
    for (var _qi=0; _qi<_cut.length; _qi++) delete _fmtCache[_cut[_qi]];
    _fmtN -= _cut.length;
  }
  return out;
}

/* 结算页一行要放得下：上万的数改写成"2.4万 / 1.0亿"，避免被折成第三行。
   结算页一次要渲染几十个数值，toFixed + replace 每次都新建字符串，这里同样做小缓存；
   键带语言前缀，运行中切语言不会读到旧单位 */
var _kfCache = Object.create(null), _kfN = 0, _kfQ = [];
function kfmt(n){
  n = Math.round(n);
  if (!isFinite(n) || n <= 0) return '0';
  var key = (EN_LANG ? 'e' : 'z') + n;
  var hit = _kfCache[key];
  if (hit !== undefined) return hit;
  var out;
  /* 英文界面里不能再吐"万/亿"：结算详情会变成 "taken 10万" */
  if (EN_LANG){
    if (n >= 1e9) out = (n/1e9).toFixed(1).replace(/\.0$/, '') + 'B';
    else if (n >= 1e6) out = (n/1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    else if (n >= 1e4) out = (n/1e3).toFixed(0) + 'K';
    else out = fmt(n);
  } else {
    if (n >= 1e8) out = (n/1e8).toFixed(1).replace(/\.0$/, '') + '亿';
    else if (n >= 1e4) out = (n/1e4).toFixed(1).replace(/\.0$/, '') + '万';
    else out = fmt(n);
  }
  _kfCache[key] = out; _kfQ.push(key);
  if (++_kfN > 256){
    var _kcut = _kfQ.splice(0, 64);
    for (var _kqi=0; _kqi<_kcut.length; _kqi++) delete _kfCache[_kcut[_kqi]];
    _kfN -= _kcut.length;
  }
  return out;
}

/* ================= 局内状态 ================= */
var G = null;
var keys = {};
var JOY = {active:false, id:null, bx:0, by:0, dx:0, dy:0, tx:0, ty:0};

function newGame(){
  /* 模块级异变标志是新局最容易漏刷的一处：不清就等于继承上一局的判定 */
  MODF.armored = false; MODF.swift = false; MODF.famine = false; COINMUL = 1;
  var ch = CHARS[S.char] || CHARS.vanguard;
  var m = S.up || {};

  var p = {
    x:0, y:0, r:14,
    spd: ch.spd * (1 + 0.03*(m.swift||0)),
    hpMax: ch.hp + 12*(m.vigor||0), hp: ch.hp + 12*(m.vigor||0),
    regen:0, regenBoost:0, armor: 0.03*(m.armor||0) + (ch.armor||0),
    dmg: ch.dmg * (1 + 0.05*(m.power||0)), dmgAdd:0,
    rate: ch.rate, cd:0,
    shots: ch.shots, pierce:0, pbs:1250, rng:Math.max(175, Math.min(430, Math.min(VWW||VW,VHH||VH)*0.52)),
    crit: 0.05 + 0.02*(m.focus||0), cmul:1.9,
    collect: ch.collect * (1 + 0.06*(m.magnet||0)),
    coreGain: 1 + 0.10*(m.fortune||0),
    luck:0,
    vx:0, vy:0, mvx:0, mvy:0, smvx:0, smvy:0,
    level:1, exp:0, expNext:32,
    shock:0, aura:0, shockR:1, auraR:1, aim:-Math.PI/2,
    char: ch.key, charName: ch.name, color: ch.color,
    invul:0, hurtFlash:0
  };
  /* 玩法扩展：流派被动 */
  p.school = ch.school || 'blast';
  if (p.school === 'blast') p.splash = (p.splash||0) + 0.12;
  if (p.school === 'ball') p.pierce += 1;
  if (p.school === 'field') p.regen += 0.4;
  /* 角色专属弹道：同一把武器换角色后手感要能立刻分辨（重弹/轻弹/霰弹/重炮） */
  var wz = ch.wep || {};
  p.bSpread = (typeof wz.spread === 'number') ? wz.spread : 0.13;
  p.bR = (typeof wz.r === 'number') ? wz.r : 5;
  p.bLife = (typeof wz.life === 'number') ? wz.life : 1.4;
  if (wz.pb) p.pbs *= wz.pb;

  var dust = [];
  /* 尘埃/装饰是纯视觉，必须用 vrnd 而不是 rnd：每日挑战的 rnd 是固定种子，
     这里若消耗种子，将来调整尘埃数量或画质就会把整局刷怪序列一起改掉，破坏每日公平性 */
  for (var d0=0;d0<70;d0++){
    dust.push({x:vrnd(-CFG.world,CFG.world), y:vrnd(-CFG.world,CFG.world), r:vrnd(0.8,2.2), a:vrnd(0,6.28)});
  }
  var deco = [];
  for (var i=0;i<32;i++){
    deco.push({
      x: vrnd(-CFG.world*0.92, CFG.world*0.92),
      y: vrnd(-CFG.world*0.92, CFG.world*0.92),
      r: vrnd(16,48), rot: vrnd(0,6.28), n: 3 + Math.floor(vrnd(0,3))
    });
  }

  /* 开局补给：脚边撒三枚小晶体，warmup 时不用干站着。
     首级经验阈值在 v184 提到 32：开局 6 颗晶体 + 起始 6 只小怪合计约 12 经验，
     原来 8/14 的门槛下都会在清完起始怪前弹第一次选卡；
     32 把首卡推到约 22 秒，既保留晶体引导，又不再打断开局走位。 */
  var starterGems = [
    {x:p.x+118, y:p.y-16, v:2, pull:false, age:0},
    {x:p.x-104, y:p.y+58, v:2, pull:false, age:0},
    {x:p.x+22, y:p.y-126, v:2, pull:false, age:0}
  ];

  return {
    state:'playing', rerolls:2, rerollExtra:0, speed:1,
    maxPurged:false, _purgeMag:false,
    time:0, wave:1, waveT:0, waveLen:CFG.waveLen, half:CFG.world,
    kills:0, coreEarned:0, coinEarned:0, coins:0,
    cam:{x:p.x, y:p.y},
    player:p, stacks:{}, evoDone:{}, school:{}, schoolDone:{},
    enemies:[], bullets:[], ebullets:[], gems: starterGems.slice(), pickups:[],
    parts:[], partPool:[], dmgs:[], rings:[],
    deco: deco, dust: dust,
    spawnT:0.35, shockT:3.5, auraT:0, guard:null, shopBuys:0, shopRolls:0, splitQ:[],
    shake:0, hitstop:0, comboK:0, comboT:0, comboBreak:0, waveHeal:0, deathCause:'', lastSrc:'', _lastBossDef:null, _lastBossPhase:0, heartT:0, saveUsed:false, bossKills:0, breathe:false, wdmg:0, wtaken:0, runDmg:0, runTaken:0, hist:[], hellBonus:0,
    boss:null, bossDef:null,
    contract:null, bossIntro:null, muzzle:0, slowmo:0,
    mods:[], modState:{}, modUsed:[], hunter:null, zone:null, hold:null, meteors:[], zaps:[], coresBonus:0,
    cycle: Math.max(1, S.set.cycle || 1), theme:0, bossWarn:null,
    diff: DIFF[S.diff] || DIFF.normal,
    revived:false, canRevive:true,
    swords:0, swordDmg:false, swordCool:[0,0,0], swordBlock:0, gate:null, quest:null,
    training:false, practice:false, daily:false, escortT:0, meteorT2:0, comboBest:0,
    bountyRef:null, bountyDone:0, expOver:0, bountyWave:0, bountyPending:0, gatePending:0,
    bossWaveDone:0, questWave:0, gateDoneWave:0,
    bossThin:0,
    /* 动态压力导演：只在第 6 波后、非每日/练习/训练时生效。
       harm=近几秒每秒掉血比例，reach=普通怪最近死亡点离屏幕边缘的归一化距离。
       连续状态写入续局点，刷新不能把高压局重置成零压力。 */
    ten:{lv:0, harm:0, reach:0.35, lastHp:p.hp, lastKill:0, active:false},
    shopDoneWave:0, shopSoldLk:{}
  };
}

/* ================= 实体工具 ================= */
function modHpMul(){
  var m = 1;
  if (modOn('rush')) m *= 1.6;
  if (modOn('greed')) m *= 1.25;
  if (modOn('siege')) m *= 0.85;
  return m;
}

function enemyCap(){
  var c = CFG.maxEnemies;
  if (VW < 640) c = Math.min(c, 200);
  /* 安全模式是设备级兜底：连续异常退出后先保命，不追求满屏 */
  if (SAFEQ.lv >= 1) c = Math.min(c, 180);
  if (SAFEQ.lv >= 2) c = Math.min(c, 150);
  if (SAFEQ.lv >= 3) c = Math.min(c, 120);
  if (AUTOQ.lv >= 1) c = Math.min(c, 220);
  if (AUTOQ.lv >= 2) c = Math.min(c, 160);
  if (AUTOQ.lv >= 3) c = Math.min(c, 120);
  return c;
}

/* ================= 动态压力导演 =================
   目标不是“难度自适应到玩家永远不死”，而是只修正两端的体验：
   玩家在屏幕边缘无伤清怪 → 小幅加压；玩家持续掉血/低血 → 小幅减压。
   数量上限不动，优先动刷新间隔、出生距离、移速和精英率，避免帧率被数量拖垮。
   所有倍率都限制在 ±20% 以内，且只在中后期生效，避免开局节奏忽快忽慢。 */
function tenOn(){
  return !!(G && !G.daily && !G.practice && !G.training && G.wave >= 6 && G.time >= 90);
}
function tenLoot(){
  if (!tenOn()) return 1;
  var lv = G.ten.lv || 0;
  /* 刷得越多，单只掉落越少；刷得少，单只补回来。保持整波收益大致不变。 */
  return 1 / (1 + 0.18*Math.max(0,lv) - 0.12*Math.min(0,lv));
}
function tenRateK(){
  if (!tenOn()) return 1;
  return Math.max(0.82, Math.min(1.20, 1 + 0.20*(G.ten.lv || 0)));
}
function tenNearK(){
  if (!tenOn()) return 1;
  return 1 - 0.35*Math.max(0, G.ten.lv || 0);
}
function tenSpeedK(){
  if (!tenOn()) return 1;
  return Math.max(0.94, Math.min(1.06, 1 + 0.06*(G.ten.lv || 0)));
}
function tenEliteK(){
  if (!tenOn()) return 0;
  return 0.06*(G.ten.lv || 0);
}
function tenKill(e){
  if (!G || !G.ten || !e || e.boss || e.gate || e.mini || e.bounty || G.training) return;
  /* 普通怪死得越靠屏幕边缘，说明玩家清场越轻松；死在脚边则说明压力已经贴上脸 */
  var dx = Math.abs(e.x - G.player.x) / Math.max(1, VWW*0.5);
  var dy = Math.abs(e.y - G.player.y) / Math.max(1, VHH*0.5);
  var edge = Math.max(dx, dy);
  G.ten.reach = G.ten.reach*0.92 + Math.max(0, Math.min(1.2, edge))*0.08;
  G.ten.lastKill = G.time;
}
function tenTick(dt, p){
  if (!G || !G.ten || !p) return;
  var t = G.ten;
  var active = tenOn();
  t.active = active;
  if (active){
    var loss = Math.max(0, t.lastHp - p.hp) / Math.max(1, p.hpMax);
    var lossRate = loss / Math.max(0.001, dt);
    /* 7 秒滑动平均：一次贴身碰撞不该立刻把整波难度打下去 */
    t.harm += (lossRate - t.harm) * Math.min(1, dt/7);
    if (G.time - (t.lastKill || 0) > 8){
      t.reach += (0.35 - t.reach) * Math.min(1, dt/6);
    }
    var edge = Math.max(0, Math.min(1, (t.reach - 0.45) / 0.40));
    var hurt = Math.max(0, Math.min(1, t.harm / 0.012));   /* 每秒掉 1.2% 血 = 最大减压 */
    var low = (p.hp < p.hpMax*0.35) ? 1 : 0;
    var want = edge*0.85 - hurt*1.0 - low*0.35;
    want = Math.max(-1, Math.min(1, want));
    /* 第 6 波开始，到第 20 波才允许满幅度；避免开局几波被导演推着走 */
    var ceil = Math.max(0, Math.min(1, (G.wave - 6) / 14));
    t.lv += (want*ceil - t.lv) * Math.min(1, dt/6);
  } else {
    t.lv += (0 - t.lv) * Math.min(1, dt/6);
    t.harm = 0;
  }
  t.lv = Math.max(-1, Math.min(1, t.lv));
  t.lastHp = p.hp;
}
var ELITE_AFFIXES = ['shield','regen','haste','split'];
function assignEliteAffix(e){
  if (!e || !e.elite || e.mini || e.boss || e.affix) return;
  var a = ELITE_AFFIXES[Math.floor(rnd(0, ELITE_AFFIXES.length))] || 'shield';
  e.affix = a;
  if (a === 'shield'){
    e.shieldHp = e.shieldMax = Math.max(1, e.hpMax * 0.26);
  } else if (a === 'regen'){
    e.regen = Math.max(1, e.hpMax * 0.012);
  } else if (a === 'haste'){
    e.spd *= 1.18;
    e._baseSpd = (typeof e._baseSpd === 'number') ? e._baseSpd * 1.18 : e.spd;
    e._spdMod = (e._spdMod || 1) * 1.18;
  }
}
function spawnEnemy(type, atX, atY){
  if (G.enemies.length >= enemyCap()) return null;
  var t = EDEF[type], p = G.player;
  var ang = rnd(0, Math.PI*2);
  if (p.mvx*p.mvx + p.mvy*p.mvy > 0.02) ang = Math.atan2(p.mvy, p.mvx) + rnd(-1.15, 1.15);
  var ca = Math.cos(ang), sa = Math.sin(ang);
  /* 压力导演只把出生点从屏幕外 60~140 收到 39~91（仍保证在屏幕外），
     不做“怪直接贴脸生成”，否则会变成无法反应的偷袭 */
  var nearK = tenNearK();
  var rad = Math.min(920, Math.max((VWW/2 + rnd(60,140)*nearK) / Math.max(1e-3, Math.abs(ca)),
                                   (VHH/2 + rnd(60,140)*nearK) / Math.max(1e-3, Math.abs(sa))));
  var wN = Math.max(0, G.wave - 20);
  var lvK = Math.min(2.0, 1 + 0.022 * Math.max(0, (p.level || 1) - 1));
  var k = (1 + 0.07*(G.wave-1)) * Math.sqrt(G.diff.hpMul)
        * (wN > 0 ? Math.min(1800, Math.pow(1.052, wN)) : 1)
        * lvK
        * (1 + 0.12*Math.max(0, (G.cycle||1)-1));   /* 周目血量倍率：普通/精英/悬赏同样生效 */
  var hpMulCached = modHpMul();
  /* 速度拆成“基础”和“本波加成”两部分：swift/守关狂暴只持续本波，
     换波时要能还原，不能让上一波的加速永久烘进存活怪身上 */
  var spdBase = t.spd*(1 + 0.017*(G.wave-1))*(1 + 0.08*Math.max(0,(G.cycle||1)-1))*(G.wave <= 3 ? 0.85 : 1);
  var spdMod = (MODF.swift ? 1.35 : 1)*(G.enrageW === G.wave ? 1.3 : 1)*tenSpeedK();
  /* 伤害同理：血月/猎杀契约只持续本波，生成时乘进 e.dmg 的同时记下倍率，
     换波由 stripWaveDamageBuffs 除回去，别让跨波存活的怪永久加伤 */
  var _con0 = contractOn();
  var _wdm = (_con0 === 'hunt' ? 1.25 : 1) * (modOn('bloodmoon') ? 1.4 : 1);
  var e = {
    type:type,
    x: atX !== undefined ? atX : p.x + Math.cos(ang)*rad,
    y: atY !== undefined ? atY : p.y + Math.sin(ang)*rad,
    r: t.r,
    hp: t.hp*k*hpMulCached, hpMax: t.hp*k*hpMulCached,
    spd: spdBase*spdMod,
    dmg: t.dmg*Math.min(4.2, (1 + 0.055*(G.wave-1)) * (wN > 0 ? Math.min(3.2, Math.pow(1.045, wN)) : 1))*_wdm, col: t.col, xp: t.xp, shape: t.shape,
    rot: rnd(0,6.28), tcd:0, shootT: rnd(0.8,2.4),
    hurt:0, dead:false, boss:false, shoot:!!t.shoot, elite:false
  };
  e._baseSpd = spdBase;
  e._spdMod = spdMod;
  e._waveDmgMul = _wdm;
  /* 血量异变（rush/greed/siege）同样只持续本波：记下 hp 的乘区，
     换波由 stripWaveHpBuffs 还原并保持当前血量百分比 */
  e._waveHpMul = hpMulCached;
  /* 丰饶的经验 +40% 统一在 addGem 里乘一次；这里再乘会和掉落处叠加成 +96% */
  var hb = (G.half || CFG.world) - 26;
  e.x = clamp(e.x, -hb, hb); e.y = clamp(e.y, -hb, hb);
  G.enemies.push(e);
  return e;
}

/* 换波时撤掉只属于上一波的速度加成：swift、守关超时狂暴 */
function stripWaveSpeedBuffs(){
  if (!G || !G.enemies) return;
  for (var i=0;i<G.enemies.length;i++){
    var e = G.enemies[i];
    if (!e || e.dead) continue;
    if (typeof e._baseSpd === 'number' && isFinite(e._baseSpd) && e._baseSpd >= 0){
      e.spd = e._baseSpd;
    } else {
      var m = e._spdMod;
      if (typeof m === 'number' && isFinite(m) && m > 1) e.spd /= m;
    }
    e._spdMod = 1;
  }
}

/* 换波同样要撤掉只属于上一波的伤害/首领急速加成：bloodmoon、hunt 契约、bossrage
   都在生成时直接乘进 e.dmg / e.haste。速度有 _baseSpd 兜底，伤害没有，
   跨波活下来的坦克/首领就会永久带着 +40% 伤害（bossrage 还多 25% 攻速）。 */
function stripWaveDamageBuffs(){
  if (!G || !G.enemies) return;
  for (var i=0;i<G.enemies.length;i++){
    var e = G.enemies[i];
    if (!e || e.dead) continue;
    var dm = e._waveDmgMul;
    if (typeof dm === 'number' && isFinite(dm) && dm > 1) e.dmg /= dm;
    e._waveDmgMul = 1;
    var hm = e._waveHasteMul;
    if (typeof hm === 'number' && isFinite(hm) && hm > 0 && hm !== 1){
      if (typeof e._baseHaste === 'number' && isFinite(e._baseHaste)) e.haste = e._baseHaste;
      else e.haste = (e.haste || 1) / hm;
    }
    e._waveHasteMul = 1;
  }
}

/* 换波撤掉只属于上一波的血量乘区：rush/greed/siege 在生成时把倍率直接乘进
   hp/hpMax，跨波活下来的坦克会永久多 60% 血（siege 则永久少 15%）。
   还原时按当前血量百分比缩放，避免残血怪换波后直接满血。 */
function stripWaveHpBuffs(){
  if (!G || !G.enemies) return;
  for (var i=0;i<G.enemies.length;i++){
    var e = G.enemies[i];
    if (!e || e.dead) continue;
    var m = e._waveHpMul;
    if (!(typeof m === 'number' && isFinite(m) && m > 0) || m === 1){
      e._waveHpMul = 1;
      continue;
    }
    if (!(e.hpMax > 0) || !isFinite(e.hpMax)){ e._waveHpMul = 1; continue; }
    var ratio = Math.max(0, Math.min(1, (isFinite(e.hp) ? e.hp : e.hpMax) / e.hpMax));
    e.hpMax /= m;
    e.hp = Math.min(e.hpMax, e.hpMax * ratio);
    e._waveHpMul = 1;
  }
}

function aimLead(e, speed){
  var p = G.player;
  var adx = p.x-e.x, ady = p.y-e.y;
  var t = Math.min(1.1, Math.sqrt(adx*adx + ady*ady) / Math.max(1, speed));
  return Math.atan2(p.y + (p.vy||0)*t - e.y, p.x + (p.vx||0)*t - e.x);
}

var _bossUid = 0;
function spawnBoss(){
  if (G.bossWaveDone === G.wave) return;
  var idx = (Math.floor(G.wave/5) - 1) % BDEF.length;
  if (idx < 0) idx = 0;
  var b = BDEF[idx], p = G.player;
  var ang = rnd(0, Math.PI*2);
  if (p.mvx*p.mvx + p.mvy*p.mvy > 0.02) ang = Math.atan2(p.mvy, p.mvx) + rnd(-1.15, 1.15);
  var ca = Math.cos(ang), sa = Math.sin(ang);
  var rad = Math.min(900, Math.max((VWW/2 + 90) / Math.max(1e-3, Math.abs(ca)),
                                   (VHH/2 + 90) / Math.max(1e-3, Math.abs(sa))));
  var k = (1 + 0.34*(G.wave-5)) * G.diff.hpMul * 2.4
        * (1 + 0.12*Math.max(0, (G.cycle||1)-1));
  /* 每次预警分配唯一编号：同一只旧首领跨波存活时，下一只同类型首领的 key 会和它相同，
     续局只比 key 会把“新首领预警”误判成“本体已在场”而吞掉整只新首领。 */
  G.bossWarn = {t:3.0, def:b, ang:ang, rad:rad, k:k, uid:(_bossUid = (_bossUid || 0) + 1)};
  /* 预警 3 秒 + 落地后 9 秒：首领波开场减杂兵，读完招再恢复正常密度。
     续局如果存档里已有精确 bossThin，不能让 waveStart 重挂预警时又写回 12 秒。 */
  if (!(G.resuming && G._resumeBossThinValid)) G.bossThin = 12;
  sfx('boss');
  return null;
}

function strongestSelf(){
  var bw = 0, bl = 1, runs = S.runs || [];
  for (var i=0;i<runs.length;i++){
    var r = runs[i];
    if ((r.w||0) > bw){ bw = r.w; bl = r.lv || 1; }
    else if ((r.w||0) === bw && (r.lv||1) > bl) bl = r.lv || 1;
  }
  if (!bw && S.best && S.best.wave) bw = S.best.wave;
  var fb = !bw;
  if (fb){ bw = 30; bl = 30; }
  return {w:bw, lv:bl, fb:fb};
}

function spawnGuard(){
  var ss = strongestSelf();
  var p = G.player;
  var hp = Math.round(140 + ss.w*22 + ss.lv*9);
  G.guard = {x:p.x+34, y:p.y-40, hp:hp, hpMax:hp, r:22, t:0, hurt:0, ss:ss};
  G.shake = Math.max(G.shake, 6);
  toast(EN_LANG ? (ss.fb ? 'No save yet · a wave-30 stand-in takes the hit for you'
                          : ('Best save · your wave-' + ss.w + ' self takes the hit'))
                : (ss.fb ? '无存档记录 · 三十关标准的自己替你挡枪' : ('存档最强 · 第' + ss.w + '波的自己替你挡枪')));
  sfx('revive');
}

function guardHit(dmg){
  var g = G.guard;
  if (!g) return;
  g.hp -= dmg; g.hurt = 0.24;
  G.shake = Math.max(G.shake, 3);
  if (g.hp <= 0){
    burst(g.x, g.y, '#a8d0c2', 160, 12);
    G.guard = null;
    toast(EN_LANG ? 'Guard clone faded' : '援护分身已消散');
  }
}

function updateGuard(dt){
  var g = G.guard;
  if (!g || !G.player) return;
  var p = G.player;
  g.t += dt;
  if (g.hurt > 0) g.hurt -= dt;
  var ax = p.x, ay = p.y - 48;
  var tgt = nearestEnemy(p.x, p.y, 460);
  if (tgt){
    var a = Math.atan2(tgt.y-p.y, tgt.x-p.x);
    ax = p.x + Math.cos(a)*58; ay = p.y + Math.sin(a)*58;
  }
  var k = Math.min(1, dt*7);
  g.x += (ax-g.x)*k; g.y += (ay-g.y)*k;
}

function spawnBossNow(w){
  var b = w.def, p = G.player;
  G.bossWarn = null;
  G.bossThin = Math.max(G.bossThin || 0, 10);
  var _rage0 = modOn('bossrage');
  /* 血月是“敌人伤害 +40%”，首领也是敌人；漏掉它会让血月波的首领伤害完全不变。 */
  var _wdm = (_rage0 ? 1.25 : 1) * (contractOn() === 'hunt' ? 1.25 : 1) * (modOn('bloodmoon') ? 1.4 : 1);
  var _whm = _rage0 ? 0.8 : 1;
  /* 主首领同样是敌人：铁壁/贪欲/围城的血量、迅捷潮的速度都要吃。
     双生小首领和普通精英已经按敌人处理，主首领漏掉会让同一个异变对同一场战斗里的不同首领效果不一致。 */
  var _bhpm = modHpMul();
  var _bwsm = MODF.swift ? 1.35 : 1;
  var _bspd0 = b.spd*(1 + 0.08*Math.max(0,(G.cycle||1)-1));
  var e = {
    type:'boss',
    x: p.x + Math.cos(w.ang)*w.rad,
    y: p.y + Math.sin(w.ang)*w.rad,
    r: b.r, hp: b.hp*w.k*_bhpm, hpMax: b.hp*w.k*_bhpm,
    spd: _bspd0*_bwsm,
    dmg: b.dmg * (1 + 0.035*Math.max(0, G.wave-5)) * _wdm, col: b.col, xp:20,
    rot:0, tcd:0, timer:1.2, hurt:0, dead:false,
    boss:true, shoot:true, bossDef:b, dashT:0, dashVX:0, dashVY:0,
    dashWind:0, dashAX:0, dashAY:0,
    phase:1, haste:_whm, introT:0.6, uid:((w && w.uid) || (_bossUid = (_bossUid || 0) + 1)),
    wpAng:rnd(0,6.28), wpR:b.r*0.38, wpPulse:0
  };
  e._baseSpd = _bspd0;
  e._spdMod = _bwsm;
  /* 把本波倍率记下来，换波由 stripWaveDamageBuffs / stripWaveHpBuffs / stripWaveSpeedBuffs 还原；
     _baseHaste/_baseSpd 只放阶段成长，不把异变烘成永久属性。 */
  e._waveDmgMul = _wdm;
  e._waveHpMul = _bhpm;
  e._waveHasteMul = _whm;
  e._baseHaste = 1;
  G.enemies.push(e);
  G.boss = e; G.bossDef = b;
  G.shake = 14;
  var bn0 = EN_LANG ? (enName('bdef', b.key) || b.name) : b.name;
  toast(EN_LANG ? (bn0 + ' appears') : (b.name + ' 出现'));
  G.bossIntro = {name:bn0, key:b.key, t:0.9, max:0.9};
  return e;
}

var GRID = {cell:96, map:null, bm:null};
/* 网格键用整数：nearestEnemy 每帧要查 100+ 个格子，字符串键的 hash 成本不小 */
function gKey(cx, cy){ return (cx + 1024) * 4096 + (cy + 1024); }
function gridBuild(){
  var cell = GRID.cell;
  /* 每帧新建 Map 与上百个格子数组纯属浪费，桶对象复用，只把长度清零。
     但无限波次里玩家会不断走进新格子，Map 的键只增不减；键太多时直接换一张新表，
     旧表连同格子数组一起回收。 */
  var m = GRID.bm;
  if (m && m.size > 2048){ m = GRID.bm = new Map(); }
  if (m){
    var it = m.values(), v = it.next();
    while (!v.done){ v.value.length = 0; v = it.next(); }
  } else {
    m = GRID.bm = new Map();
  }
  for (var i=0;i<G.enemies.length;i++){
    var e = G.enemies[i];
    if (e.dead) continue;
    /* 坏档把坐标写成 NaN 时，Math.floor 得到 NaN，Map 键也会变成 NaN，
       最近的搜索会静默跳过这只怪；这里直接不建桶，避免脏键长期留在网格里 */
    if (typeof e.x !== 'number' || typeof e.y !== 'number' || !isFinite(e.x) || !isFinite(e.y)) continue;
    var key = gKey(Math.floor(e.x/cell), Math.floor(e.y/cell));
    var arr = m.get(key);
    if (arr) arr.push(e); else m.set(key, [e]);
  }
  GRID.map = m;
}
function nearestEnemy(x,y,range,mode){
  /* 空场直接返回：菜单/补给波每帧都可能查询，没必要为此建一遍空间网格 */
  if (!G || !G.enemies || G.enemies.length === 0) return null;
  var r0 = nearestEnemyCore(x,y,range,mode);
  if (r0 || nearestEnemy.allowTrain) return r0;
  /* 只有练习场才存在"被过滤掉的假人"，普通模式空场直接返回，省掉第二次全网格扫描 */
  if (!(G.practice || G.training)) return null;
  nearestEnemy.allowTrain = true;
  var r1 = nearestEnemyCore(x,y,range,mode);
  nearestEnemy.allowTrain = false;
  return r1;
}
function nearestEnemyCore(x,y,range,mode){
  /* 导入/手改档可能把射程写成 1e999→Infinity 或极大数：按格子半径循环会直接把页面卡死。
     正常射程上限远低于 4000，超出的一律夹回安全值 */
  range = Number(range);
  if (!isFinite(range) || range <= 0) range = 420;
  else if (range > 4000) range = 4000;
  var best = null, bestScore = Infinity, bestD = range*range;
  var lowMode = mode === 'weak', bossMode = mode === 'boss';
  var m = GRID.map;
  if (!m){ gridBuild(); m = GRID.map; }
  var cell = GRID.cell, rc = Math.ceil(range/cell);
  var cx0 = Math.floor(x/cell), cy0 = Math.floor(y/cell);
  for (var cx=cx0-rc; cx<=cx0+rc; cx++){
    for (var cy=cy0-rc; cy<=cy0+rc; cy++){
      var arr = m.get((cx + 1024) * 4096 + (cy + 1024));
      if (!arr) continue;
      for (var i=0;i<arr.length;i++){
        var e = arr[i];
        if (e.dead) continue;
        if (e.training && !nearestEnemy.allowTrain) continue;
        var d = dist2(x,y,e.x,e.y);
        if (d > bestD) continue;
        var score = d;
        if (lowMode){
          /* 残血优先：同血量时仍按距离，避免每次都在两只同血怪之间来回切换 */
          var hr0 = (e.hpMax > 0) ? Math.max(0, e.hp / e.hpMax) : 1;
          score = hr0 * 1e9 + d;
        } else if (bossMode){
          /* 首领优先，其次精英，最后普通；同类里按距离 */
          var rank = e.boss ? 0 : (e.elite ? 1 : 2);
          score = rank * 1e9 + d;
        }
        if (score < bestScore){ bestScore = score; best = e; }
      }
    }
  }
  return best;
}

/* 粒子总上限由画质/省电/帧率共同决定；爆发粒子与击杀碎屑必须共用同一个口子，
   否则碎屑按 420 的旧硬上限绕过了省电 70 / 低帧 24 的限制 */
function partCap(){
  var cap = (S && S.set && S.set.eco) ? 70 : 240;
  var fps = (G && G.fps) ? G.fps : 60;
  if (fps < 40) cap = 60;
  if (fps < 30) cap = 24;
  return cap;
}
function burst(x,y,col,size,count){
  if (S.set.quality === 'low') count = Math.ceil(count*0.5);
  if (SAFEQ.lv === 1) count = Math.ceil(count*0.72);
  if (SAFEQ.lv === 2) count = Math.ceil(count*0.45);
  if (SAFEQ.lv >= 3) count = Math.ceil(count*0.22);
  if (AUTOQ.lv === 1) count = Math.ceil(count*0.55);
  if (AUTOQ.lv === 2) count = Math.ceil(count*0.25);
  if (AUTOQ.lv >= 3) count = Math.ceil(count*0.12);
  var fps = (G && G.fps) ? G.fps : 60;
  if (fps < 50) count = Math.ceil(count*0.35);
  if (fps < 40) count = Math.ceil(count*0.15);
  if (fps < 30) return;
  if (count < 1) return;
  var capParts = partCap();
  var pool = G.partPool || (G.partPool = []);
  for (var i=0;i<count;i++){
    if (G.parts.length >= capParts) break;
    /* 粒子是纯视觉：必须走真随机，不能消耗每日挑战的固定种子。
       粒子数还会随 fps/画质设置变化，走 Math.random 会让同一种子在不同设备跑出不同结果。 */
    var ang = vrnd(0,6.28), spd = vrnd(40,size);
    var life = vrnd(0.2,0.55);
    /* max 跟 life 走，粒子才是"出生满亮、逐渐淡出"；对象走池，不再每颗都新建 */
    var pt = pool.length ? pool.pop() : {};
    pt.x = x; pt.y = y;
    pt.vx = Math.cos(ang)*spd; pt.vy = Math.sin(ang)*spd;
    pt.life = life; pt.max = life; pt.col = col; pt.r = vrnd(1.5,3.5);
    G.parts.push(pt);
  }
}

function addDmg(x,y,v,big,ent){
  /* 合并条件必须确认这枚飘字仍归这个敌人所有：对象池回收后会换主人，
     否则伤害数字会叠到别人的数字上，或者写进已经下屏的飘字里直接消失 */
  var own = ent && ent._dt && ent._dt.ent === ent && ent._dt.t < 0.28 && ent._dt.life > 0;
  if (own){
    ent._dt.acc += v; ent._dt.t = 0; ent._dt.x = ent.x + vrnd(-4,4); ent._dt.y = ent.y - 10;
    ent._dt.v = Math.round(ent._dt.acc);
    return;
  }
  var pool = window._DMG_POOL || (window._DMG_POOL = []);
  var ref;
  /* 飘字每帧每条一次 fillText，是文字渲染里最贵的一类；
     上限从 48 收到 30，卡顿时更狠，视觉上也更清爽 */
  var dmgCap = 30;
  if (SAFEQ.lv >= 1) dmgCap = Math.min(dmgCap, 22);
  if (SAFEQ.lv >= 2) dmgCap = Math.min(dmgCap, 14);
  if (SAFEQ.lv >= 3) dmgCap = Math.min(dmgCap, 8);
  /* 满级之后经验已经折成金币，伤害数字只是背景噪声：30 条同时飞会糊住一半屏幕，
     而且每条都是一次 fillText。收到 12 条，既省字渲染也不挡视线 */
  if (G && G.player && G.player.level >= LEVEL_CAP) dmgCap = 12;
  if (G && G.fps && G.fps < 45) dmgCap = 14;
  if (G && G.fps && G.fps < 30) dmgCap = 8;
  /* 上限必须一次压到 dmgCap：满级把上限从 30 收到 12、低 fps 再降到 8 时，
     只丢一条会让旧飘字按 30 条继续飞半秒，既挡视线也白烧 fillText */
  if (G.dmgs.length >= dmgCap){
    /* 先腾出一条空位再 push，数组最终恰好停在 dmgCap，不会多出 cap+1 条 */
    var dropN = G.dmgs.length - dmgCap + 1;
    while (dropN-- > 0){
      ref = G.dmgs.shift();
      /* 断开敌人到飘字的反向引用；不清会让敌人在下一次受伤前一直指向已回收的对象 */
      if (ref.ent && ref.ent._dt === ref) ref.ent._dt = null;
      ref.ent = null;
      pool.push(ref);
      if (pool.length > 40){
        var drop = pool.shift();
        if (drop && drop.ent && drop.ent._dt === drop) drop.ent._dt = null;
      }
    }
  }
  var lastN = G.dmgs[G.dmgs.length-1];
  if (!big && !ent && lastN && lastN.t < 0.14 && Math.abs(lastN.x - x) < 26 && Math.abs(lastN.y - y) < 26){
    lastN.acc += v; lastN.v = Math.round(lastN.acc); lastN.t = 0;
    return;
  }
  ref = pool.pop() || {};
  ref.x = x + vrnd(-6,6); ref.y = y - 10; ref.v = Math.round(v); ref.acc = v;
  ref.t = 0; ref.life = big ? 0.85 : 0.7; ref.big = !!big;
  ref.ent = ent || null;
  if (ent) ent._dt = ref;
  G.dmgs.push(ref);
}

/* 治疗衰减：每波恢复量超过生命上限 40% 后，后续治疗仅 25% 生效 */
function healPlayer(amt){
  /* 先判 G 再取 player：返回菜单后残留的定时回调/外部调试调用不能再把整段脚本打断 */
  if (!G || !G.player) return 0;
  var p = G.player;
  amt = Number(amt);
  if (!isFinite(amt) || amt <= 0) return 0;
  var cap = p.hpMax * 0.4;
  var used = G.waveHeal || 0;
  var eff = amt;
  if (used >= cap) eff = amt * 0.25;
  else if (used + amt > cap) eff = (cap - used) + (amt - (cap - used)) * 0.25;
  var before = p.hp;
  p.hp = Math.min(p.hpMax, p.hp + eff);
  var gain = p.hp - before;
  /* 只按实际回血量记本波额度：满血/被生命上限截断的部分不该烧掉后续治疗额度 */
  G.waveHeal = used + gain;
  return gain;
}

var BUL_CAP = 240;   /* 射速×弹数×回响最多也就几十颗在飞，超过 240 纯属极端数值，直接封顶 */
function fire(t){
  var p = G.player;
  if (!t) t = nearestEnemy(p.x, p.y, p.rng);   /* 调用方常已有目标，别再扫一遍网格 */
  if (!t) return;

  /* 预判提前量：按飞行时间估算目标位移 */
  var tx = t.x - p.x, ty = t.y - p.y;
  var td = Math.sqrt(tx*tx + ty*ty) || 1;
  var ft = td / p.pbs;
  var leadX = t.x - (tx / td) * t.spd * ft;
  var leadY = t.y - (ty / td) * t.spd * ft;
  var base = Math.atan2(leadY - p.y, leadX - p.x);
  var n = p.shots, spread = (typeof p.bSpread === 'number') ? p.bSpread : 0.13;
  var bR = (typeof p.bR === 'number') ? p.bR : 5;
  var bLife = (typeof p.bLife === 'number') ? p.bLife : 1.4;
  var echoOn = modOn('echo');      /* 每颗子弹都遍历一遍异变表，白烧 */
  var stormOn = modOn('storm');
  G.muzzle = 0.11;
  for (var i=0;i<n;i++){
    if (G.bullets.length >= BUL_CAP) break;
    var a = base + (n===1 ? 0 : (-spread*(n-1)/2 + spread*i));
    if (stormOn) a += rnd(-0.06, 0.06);
    G.bullets.push({
      x:p.x+Math.cos(a)*20, y:p.y+Math.sin(a)*20,
      sx:p.x+Math.cos(a)*20, sy:p.y+Math.sin(a)*20,
      vx:Math.cos(a)*p.pbs, vy:Math.sin(a)*p.pbs,
      r:bR, pierce:p.pierce, life:bLife, hits:[]
    });
    if (echoOn){
      if (G.bullets.length < BUL_CAP && Math.random() < 0.2){
        var ea = a + rnd(-0.09, 0.09);
        G.bullets.push({
          x:p.x+Math.cos(ea)*20, y:p.y+Math.sin(ea)*20,
          sx:p.x+Math.cos(ea)*20, sy:p.y+Math.sin(ea)*20,
          vx:Math.cos(ea)*p.pbs, vy:Math.sin(ea)*p.pbs,
          r:bR, pierce:p.pierce, life:bLife, hits:[]
        });
      }
    }
  }
  sfx('shoot');
}

/* 首领弱点：随本体旋转的亮斑，命中时伤害 +35% 并留下金色环 */
function bossWeakPos(e){
  var a = (e.wpAng || 0) + (DRAW_LOWQ ? 0 : (e.rot || 0) * 0.2);
  var rr = e.r * 0.52;
  return {x:e.x + Math.cos(a)*rr, y:e.y + Math.sin(a)*rr};
}

function distSeg2(px, py, ax, ay, bx, by){
  var dx = bx-ax, dy = by-ay;
  var len2 = dx*dx + dy*dy;
  var t = 0;
  if (len2 > 1e-6) t = Math.max(0, Math.min(1, ((px-ax)*dx + (py-ay)*dy)/len2));
  var qx = ax + dx*t, qy = ay + dy*t;
  return (px-qx)*(px-qx) + (py-qy)*(py-qy);
}

var PHASE_NAME = ['', '一阶段', '二阶段', '狂暴'];
/* 画布里的阶段名也要走英文，否则首领血条那行永远中英混排 */
var PHASE_EN = ['', 'Phase 1', 'Phase 2', 'Enrage'];
function phaseName(i){ return (EN_LANG ? PHASE_EN : PHASE_NAME)[i] || ''; }

/* 伤害飘字固定字体：每帧拼字号字符串会持续产生垃圾 */
var FFS = '"Noto Serif SC","Songti SC","STSong",serif';
var FFSANS = '-apple-system,"PingFang SC","Helvetica Neue","Microsoft YaHei",sans-serif';
var FONT_DMG = '700 13px ' + FFS;
var FONT_DMG_BIG = '900 18px ' + FFS;

/* 经验晶体：落点就近合并，避免满屏碎晶 */
var GEM_CAP = 240;
function addGem(x, y, v, pull){
  if (contractOn() === 'harvest') v *= 1.40;
  var arr = G.gems, best = -1, bd = 64*64;
  /* 后期每秒几百次击杀，晶体不设上限会堆到三四百颗：每颗每帧要算距离、要进合批路径。
     超限时把最老的一颗"吃掉"，经验并进新晶体，玩家不会白丢 */
  if (arr.length >= GEM_CAP){
    var g0 = arr.shift();
    if (g0) v += (g0.v || 0);
  }
  for (var i=0;i<arr.length;i++){
    var d2 = (arr[i].x-x)*(arr[i].x-x) + (arr[i].y-y)*(arr[i].y-y);
    if (d2 < bd){ bd = d2; best = i; }
  }
  if (best >= 0){ arr[best].v += v; if (pull) arr[best].pull = true; return; }
  if (arr.length >= 120){ arr[Math.floor(Math.random()*arr.length)].v += v; return; }
  arr.push({x:x, y:y, v:v, pull:!!pull, age:0});
}

function hitEnemy(e, dmg, big, noSplash){
  /* 溅射是递归调用的：第一只怪被【上一发】打到升级弹出选卡后，外层溅射循环
     还会继续命中后面的怪，在选卡界面背后重复升级、把 pendingPicks 覆盖掉。
     命中入口统一挡住非 playing 状态，递归/弹幕/冲击波都走这一道。 */
  if (!G || G.state !== 'playing') return;
  if (e.dead) return;
  if (MODF.armored) dmg *= 0.75;
  /* 精英护盾：护盾值先吃掉伤害，剩余部分在护盾未破时再削 35%。
     旧实现只扣盾值、不把吃掉的伤害从 dmg 里减掉，等于盾在时白送 35% 减伤，
     破盾后同一发又打满血，盾值形同虚设 */
  var shieldAbs = 0;
  if (e.affix === 'shield' && (e.shieldHp || 0) > 0){
    var sh0 = Math.min(e.shieldHp, dmg);
    e.shieldHp -= sh0;
    dmg -= sh0;
    shieldAbs = sh0;
    /* 只有护盾仍未破时，穿过护盾的剩余伤害才减伤；破盾这一击按全额结算，
       否则破盾瞬间盾已经归零却还额外吃 35% 减伤，和护盾描述不一致 */
    if (e.shieldHp > 0 && dmg > 0) dmg *= 0.65;
    if (e.shieldHp <= 0){
      e.shieldHp = 0;
      burst(e.x, e.y, '#7fd6cb', 160, 8);
    }
  }
  e.hp -= dmg;
  if (e.training) e.tDmg = (e.tDmg || 0) + dmg;
  /* 打在护盾上的伤害也是实际输出：只统计扣血会让护盾精英把 DPS 读数压低 */
  var _dealt = dmg + shieldAbs;
  G.wdmg = (G.wdmg || 0) + _dealt;
  G.runDmg = (G.runDmg || 0) + _dealt;
  if (e.boss && !e.dead){
    var ratio = e.hp / e.hpMax;
    var want = ratio <= 0.15 ? 3 : (ratio <= 0.4 ? 2 : 1);
    if (want > (e.phase || 1) && ratio > 0){
      var _oldPhase = e.phase || 1;
      e.phase = want;
      /* 一记高伤可能从 1 阶段直接跳进 3 阶段，加速要按跳过的阶段数补足，
         否则血条已经是第三阶段、移速只吃到一次 +8% */
      var _step = want - _oldPhase;
      var _spdK = Math.pow(1.08, _step);
      e._baseHaste = Math.pow(0.86, want - 1);
      /* bossrage 的本波急速要叠在阶段急速上，不能把阶段值直接覆盖回去 */
      e.haste = e._baseHaste * (e._waveHasteMul || 1);
      /* 阶段加速是这只首领的永久状态，换波时 stripWaveSpeedBuffs 会把 spd 拉回 _baseSpd。
         只乘 spd 不乘 _baseSpd，跨波存活的首领就会掉回上一阶段的移速，
         血条已经显示第二阶段、追人却比刚进二阶段更慢。 */
      if (typeof e._baseSpd === 'number' && isFinite(e._baseSpd)) e._baseSpd *= _spdK;
      e.spd *= _spdK;
      G.shake = Math.max(G.shake, 16);
      G.slowmo = 1.2;
      burst(e.x, e.y, P.amSoft, 260, 16);
      /* 阶段切换是这场 Boss 战最该被"看见"的一刻：全屏浅红一闪 */
      G.flash = 0.62;
      toast(phaseName(want) + (EN_LANG ? ': ' : '：') + (EN_LANG ? 'Boss' : '首领'));
      sfx('boss');
    }
  }
  e.hurt = 0.12;
  addDmg(e.x, e.y, dmg, big, e);
  if (!noSplash && G.player && G.player.splash){
    var R = 64, sd = dmg * G.player.splash, R2 = R*R;
    /* 敌人少时直接扫全场（最准，且本来就不贵）；满屏时改走已有的敌方格子表，
       只查周边 5×5 格再精确验距 —— 原来每次溅射命中都要扫几百个敌人 */
    if (G.enemies.length <= 60){
      for (var si=0; si<G.enemies.length; si++){
        var o0 = G.enemies[si];
        if (o0 === e || o0.dead) continue;
        if (dist2(o0.x, o0.y, e.x, e.y) < R2) hitEnemy(o0, sd, false, true);
      }
    } else {
      if (!GRID.map) gridBuild();
      var gm = GRID.map, gcell = GRID.cell;
      var gcx = Math.floor(e.x/gcell), gcy = Math.floor(e.y/gcell);
      for (var scx=gcx-2; scx<=gcx+2; scx++){
        for (var scy=gcy-2; scy<=gcy+2; scy++){
          var sarr = gm.get((scx + 1024) * 4096 + (scy + 1024));
          if (!sarr) continue;
          for (var si=0; si<sarr.length; si++){
            var o = sarr[si];
            if (o === e || o.dead) continue;
            if (dist2(o.x, o.y, e.x, e.y) < R2) hitEnemy(o, sd, false, true);
          }
        }
      }
    }
    /* 字段必须和更新循环一致：life/mx 缺一个，这个环就永远不消失（会一直累积） */
    /* 爆裂击杀的范围环去掉：只留冲击发生器的环，避免满屏线团 */
  }
  if (e.hp <= 0) killEnemy(e);
}

var COMBO_CORES = {30: 3, 60: 8, 100: 16};
function killEnemy(e){
  if (!e || e.dead) return;
  /* 练习假人是无限血靶子：单次伤害超过 1e7（高波、暴击、陨石叠乘）时
     仍会走到这里被标 dead，update 只复位“未死假人”的血，靶子就永远消失。
     假人不计数、不掉落、不触发连杀，直接把血补满保持在场。 */
  if (e.training){ e.hp = e.hpMax; return; }
  e.dead = true;
  G.kills++;
  tenKill(e);
  /* 图鉴战绩：按怪种累计击杀数。每日是固定种子可以无限重开、练习场是无限假人，
     这两个模式往里灌数等于图鉴与「收集进度」可以刷 */
  if (!e.boss && !e.gate && !e.mini && e.type && !G.daily && !G.practice){
    S.monKills = S.monKills || {};
    S.monKills[e.type] = (S.monKills[e.type] || 0) + 1;
  }
  var cm = COINMUL * ((e.boss || e.gate || e.mini || e.bounty) ? 1 : tenLoot());
  if (contractOn() === 'hunt') cm *= 1.65;
  if (e.bounty){
    G.bountyDone = (G.bountyDone || 0) + 1;
    G.bountyRef = null;
    var bcGold = Math.round(45 * cm), bcCore = 3 + ((modOn('elite') && e.elite) ? 1 : 0);
    coinAdd(bcGold);
    G.coresBonus += bcCore;
    G.shake = Math.max(G.shake, 6);
    toast(EN_LANG ? ('Bounty cleared · +' + bcGold + ' Gold +' + bcCore + ' Cores')
                  : ('悬赏已清除 · +' + bcGold + ' 金币 +' + bcCore + ' 星核'));
    sfx('coin');
  }
  /* 不再逐笔 Math.round：小数增益（异变倍率 1.4/1.6 等）会被每只怪舍掉，累积少给很多 */
  coinAdd(((e.boss ? 20 : (e.elite ? 6 : ({tank:3, shooter:2}[e.type] || 1))) * cm));
  /* 悬赏的精英加成已在上面 bcCore 里计入，这里跳过，避免同一只怪 +2 星核 */
  if (modOn('elite') && e.elite && !e.bounty) G.coresBonus++;
  if (contractOn() === 'hunt' && e.elite && !e.bounty) G.coresBonus++;
  var affixSplit = (e.affix === 'split' && !e.mini);
  if (!e.boss && !e.gate && (affixSplit || (!e.elite && modOn('split') && Math.random() < 0.3))){
    /* 分裂怪不能当场 push：正在 for(enemies)/子弹遍历里，新增会被同一遍历立刻命中且绕过上限。记入队列，帧末 updateSpawn 统一生成。 */
    var sq = G.splitQ || (G.splitQ = []);
    /* 队列也设上限：后期一帧死几十只时不能无限堆积；每项带剩余只数，满员时留到下一帧再补 */
    if (sq.length < 120) sq.push({x: e.x, y: e.y, n: 2});
  }
  burst(e.x, e.y, e.col, e.boss ? 320 : 200, e.boss ? 34 : 9);
  /* 击杀碎片：几片带方向的小碎屑，给“打碎了”的手感；与爆发粒子共用总上限 */
  var capKill = partCap();
  if (G.parts.length < capKill){
    for (var sh0=0; sh0<(e.boss ? 10 : 4) && G.parts.length < capKill; sh0++){
      /* 碎屑是纯视觉：必须和 burst 一样走 vrnd，不能消耗每日挑战的固定种子；
         否则省电模式碎屑少几片，后续出怪/掉落序列就和标准画质对不上了 */
      var sa0 = vrnd(0,6.28), sv0 = vrnd(40,150);
      G.parts.push({x:e.x, y:e.y, vx:Math.cos(sa0)*sv0, vy:Math.sin(sa0)*sv0 - 25,
        life:vrnd(0.42,0.58), max:0.58, r:vrnd(1.4,2.8), col:e.col});
    }
  }
  G.comboK = (G.comboK || 0) + 1;
  G.comboT = 0.7;
  if (G.comboK > (G.comboBest || 0)) G.comboBest = G.comboK;
  /* 连杀里程碑：30/60/100 各给一次星核碎片，不掺进金币经济 */
  var cmMark = COMBO_CORES;
  if (cmMark[G.comboK]){
    G.comboCores = (G.comboCores || 0) + cmMark[G.comboK];
    comboToast(EN_LANG ? ('Combo ' + G.comboK + ' · +' + cmMark[G.comboK] + ' Cores')
                       : ('连杀 ' + G.comboK + ' · 星核 +' + cmMark[G.comboK]));
    sfx('coin');
  }
  if (e.boss) G.shake = Math.max(G.shake, 12);
  if (G.speed <= 3) G.hitstop = Math.max(G.hitstop || 0, e.boss ? 0.09 : 0.035);
  sfx('kill');

  if (e.boss){
    G.bossKills = (G.bossKills || 0) + 1;
    /* 首领可能跨波存活：低 DPS 时上一只还没打死，下一只首领波又开了新首领。
       以前这里无条件把 G.boss 置空并把 bossWaveDone 记到当前波，打死旧首领
       会把新首领的血条/引用一起清掉，还会让本波首领提前判定为已完成。 */
    if (G.boss === e){
      /* 如果新一波的首领预警已经挂起，当前 G.boss 其实还是上一波没打死的旧首领。
         这时打死它不能把 bossWaveDone 记到本波，否则新首领还没落地就被判“已完成”，
         刷新后续局也会因 bossWaveDone===wave 吞掉预警，整波首领白跳。 */
      G.boss = null;
      /* 跨波旧首领还活着时，主指针不能停在 null：顶部首领血条会直接消失，
         玩家看不到场上还有一只首领。把下一只存活首领提上来，保持 HUD 正确。 */
      for (var _bk=0; _bk<G.enemies.length; _bk++){
        var _be0 = G.enemies[_bk];
        if (_be0 && _be0 !== e && _be0.boss && !_be0.dead){ G.boss = _be0; G.bossDef = _be0.bossDef; break; }
      }
      if (!G.boss) G.bossDef = null;
      /* 必须等“有没有其他首领”判断完再标记本波首领完成；提前标记会让
         多首领同场时存活首领在续局里丢失，waveStart 直接跳成普通波。 */
      if (!G.bossWarn && !G.boss) G.bossWaveDone = G.wave;
      if (!G.bossWarn) G.bossThin = 0;
    }
    G.shake = 18;
    if (e.bossDef && e.bossDef.key && !G.practice && !G.daily){
      S.stats.bosses[e.bossDef.key] = true;
      var bb = S.bossBook[e.bossDef.key] || {kills:0, best:0};
      bb.kills += 1;
      if (!bb.best || G.time < bb.best) bb.best = Math.floor(G.time);
      S.bossBook[e.bossDef.key] = bb;
    }
    G.player.hp = Math.min(G.player.hpMax, G.player.hp + G.player.hpMax*0.3);
    for (var i=0;i<8;i++) addGem(e.x+rnd(-46,46), e.y+rnd(-46,46), 6, false);
    pushPickup({type:'chest', x:e.x, y:e.y, t:0});
    /* 首领战利品：每 10 波一次的固定收益，给一件随机补给（急救包满血会浪费，已排除）
       满层道具（穿甲弹 8 层）要走商店同一套过滤，否则战利品能把上限顶穿 */
    var lp2 = LOOT_POOL.filter(function(d0){ return !shopMaxed(d0); });
    var loot = lp2.length ? lp2[Math.floor(Math.random() * lp2.length)] : null;
    if (loot){
      loot.apply(G.player);
      /* 首领战利品也可能直接给冲击/灼烧：和商店购买一样计入等级与同系进度 */
      recordShopLevel(loot);
      addLootFx(e.x, e.y, loot.name);
    }
  } else {
    var waveK = 1 + Math.min(2.2, (G.wave - 1) * 0.032);
    var gv = e.xp * waveK * (MODF.swift ? 1.6 : 1) * (MODF.famine ? 0.6 : 1) * (modOn('greedpact') ? 0.65 : 1) * tenLoot();
    if (G.player.level >= LEVEL_CAP){
      /* 满级后晶体没意义（吃进去也升不了级），直接按 0.1 折成金币，
         既不生成满地吸不完的宝石，也不让收益白白蒸发 */
      coinAdd(Math.round(gv * 2) / 10);   /* 与 addExp 的 0.2 倍对齐：同一颗晶体两条路收益一致 */
    } else if (gv > 0){
      addGem(e.x, e.y, gv, false);
    }
    if (e.elite) pushPickup({type:'chest', x:e.x, y:e.y, t:0});
  }

  var dropChance = 0.055 + (G.player.luck || 0);
  if (contractOn() === 'harvest') dropChance *= 1.25;
  if (modOn('air')) dropChance *= 2;
  if (modOn('noheal')) dropChance *= 0.3;
  if (G.breathe) dropChance *= 2;
  /* 场上掉落越多，新掉落越少；满血时不掉补血包（吃了也是浪费） */
  dropChance *= Math.max(0.15, 1 - G.pickups.length / 18);
  if (!e.boss && Math.random() < dropChance){
    var maxed = G.player.level >= LEVEL_CAP;
    var ptype = Math.random() < 0.65 ? 'med' : 'magnet';
    /* 满级后没有晶体可吸，磁铁完全没用 → 改补血 */
    if (maxed && ptype === 'magnet') ptype = 'med';
    if (ptype === 'med' && G.player.hp >= G.player.hpMax * 0.92) ptype = maxed ? null : 'magnet';
    if (ptype) pushPickup({type: ptype, x:e.x, y:e.y, t:0});
  }
}

/* 掉落统一入口：后期 luck/异变叠加后每只怪都可能掉，不设上限会铺满屏幕，
   图标互相压成一坨既看不清也吃不到 */
var PICKUP_MAX = 14;
function pushPickup(o){
  if (!G || !G.pickups) return;
  if (G.pickups.length >= PICKUP_MAX){
    /* 满了先挤掉一件普通补给，精英/BOSS 的补给箱要留住 */
    var ri = -1;
    for (var pi=0; pi<G.pickups.length; pi++) if (G.pickups[pi].type !== 'chest'){ ri = pi; break; }
    if (ri >= 0) G.pickups.splice(ri,1);
    /* 满场全是宝箱时，新掉落的普通补给直接不生成；原来 shift 会挤掉一只首领/精英宝箱 */
    else if (o.type !== 'chest') return;
    else {
      /* 满场都是宝箱时宁可软超上限，也不能把首领/精英宝箱挤掉；但软上限只放 4 格，防止无限堆 */
      if (G.pickups.length >= PICKUP_MAX + 4) G.pickups.shift();
      G.pickups.push(o); return;
    }
  }
  G.pickups.push(o);
}

function armorTaken(armor){
  /* 减伤封顶 60%，避免堆满护甲后完全免疫 */
  return Math.max(0.4, 1 / (1 + Math.max(0, armor)));
}
function pdmg(){
  var p = G.player;
  var combo = 1 + Math.min(60, G.comboK || 0) * 0.008;
  return p.dmg * (1 + (p.dmgAdd || 0)) * combo;
}

/* 面板 DPS（老算法：单发 × 弹数 × 射速 × 暴击期望），飞剑伤害与 HUD 共用 */
function dpsEst(){
  var p = G.player;
  return pdmg() * (p.shots || 1) * p.rate * (1 + (p.crit || 0) * ((p.cmul || 1.9) - 1));
}

/* 前 10 波保命护盾：抽成函数，毒圈这类不走 damagePlayer 的伤害也要能吃到 */
function saveShield(){
  var p = G.player;
  if (!(p.hp <= 0) || G.wave > 10 || G.saveUsed) return false;
  G.saveUsed = true;
  p.hp = Math.max(1, p.hpMax * 0.35);
  G.waveHeal = Math.min(G.waveHeal || 0, p.hpMax * 0.15); /* 放开本波治疗额度，保证能回血 */
  p.invul = 2.6;
  p.regenBoost = 8;
  G.shake = Math.max(G.shake, 12);
  toast(EN_LANG ? 'Emergency shield: first 10 waves save you once, back to 35% HP'
                : '紧急护盾：前 10 波保你一命，回复至 35% 生命');
  sfx('revive');
  spawnGuard();
  /* 护盾是一次性保命资源：不立刻落档，刷新页面就能把 saveUsed 洗回去再白拿一次。 */
  try{ saveCheckpoint(); }catch(e){}
  return true;
}

function damagePlayer(raw, src, bx){
  var p = G.player;
  /* 商店/选卡/结算期间不再接受伤害：否则同一帧里毒圈先 gameOver，后面的贴身碰撞还能再触发一次结算 */
  if (G.state !== 'playing') return false;
  /* 练习场文案写的是"无限生命"，实际 130 血被小怪碰几下就死，死了还会进结算页写评级、
     弹复活框。练习场只测输出，这里直接免伤 */
  if (G.practice) return false;
  if (p.invul > 0) return false;
  /* 飞剑替挡：消耗一把、这一次伤害全额不算，并给极短无敌，
     否则同一帧里多段伤害会把三把剑连着吃掉 */
  if ((G.swords || 0) > 0){
    G.swords--;
    G.swordBlock = (G.swordBlock || 0) + 1;
    p.invul = Math.max(p.invul, 0.2);
    G.shake = Math.max(G.shake, 3);
    burst(p.x, p.y, P.amSoft, 16, 11);
    sfx('coin');
    var bt2 = PNow();
    if (!window.__blkT || bt2 - window.__blkT > 2000){ window.__blkT = bt2; toast(EN_LANG ? 'Flying sword blocked the hit' : '飞剑挡下这一击'); }
    /* 飞剑也是消耗品：挡完立即落档，避免刷新页面把剑数回滚。 */
    try{ saveCheckpoint(); }catch(e){}
    return false;
  }
  var d = raw * armorTaken(p.armor) * (p.dmgTake || 1);
  /* 旧续局/手改档里的敌人伤害或减伤字段可能是字符串/NaN：d 一旦是 NaN，
     p.hp 会被写成 NaN，之后永远不触发死亡，血条和结算全部失效 */
  if (!isFinite(d) || d < 0) return false;
  G.wtaken = (G.wtaken || 0) + d;
  G.runTaken = (G.runTaken || 0) + d;
  p.hp -= d;
  if (src) G.lastSrc = src;
  /* 跨波双首领时 G.boss 可能已经换成新首领，死因要认"这一次真正打中你的首领" */
  if (src === 'boss'){
    /* 跨波时旧首领可能仍在场，G.boss 却已指向新首领：按真正命中的实体记死因 */
    var bsrc = (bx && bx.boss && bx.bossDef) ? bx : null;
    G._lastBossDef = (bsrc ? bsrc.bossDef : (G.bossDef || G._lastBossDef));
    G._lastBossPhase = (bsrc ? (bsrc.phase || 1) : ((G.boss && G.boss.phase) || G._lastBossPhase || 1));
  }
  p.hurtFlash = 0.28;
  G.shake = Math.max(G.shake, 4);
  addDmg(p.x, p.y-26, d, false);
  sfx('hurt');
  if (S.set.vib && navigator.vibrate) navigator.vibrate(14 + 14 * (S.set.vibLv || 1));
  if (saveShield()) return false;
  if (p.hp <= 0){
    p.hp = 0;
    if (G.lastSrc === 'boss'){
      var _bd = G._lastBossDef || G.bossDef;
      var _bp = G._lastBossPhase || (G.boss && G.boss.phase) || 1;
      G.deathCause = EN_LANG
        ? ('Boss "' + (_bd ? _bd.name : 'Unknown') + '"' + (_bp > 1 ? ' · ' + phaseName(_bp) : ''))
        : ('首领「' + (_bd ? _bd.name : '未知') + '」' + (_bp > 1 ? ' · ' + phaseName(_bp) : ''));
    }
    else G.deathCause = (EN_LANG ? SRC_NAME_EN : SRC_NAME)[G.lastSrc] || (EN_LANG ? 'Unknown' : '未知');
    gameOver(); return true;
  }
  return false;
}

function boundTarget(){
  var w = G ? G.wave : 1;
  var cyc = Math.max(0, ((G && G.cycle) || 1) - 1);
  var base = CFG.world * (1 - Math.min(0.22, 0.07*cyc)); /* 周目越高，活动区越小 */
  if (w <= 55) return Math.round(base);
  var t = Math.min(1, (w - 55) / 65);
  return Math.round(base * (1 - 0.6*t));
}

function waveStart(){
  /* 支线结算窗口：updateQuest 在 update 里排在波次递增之前，但最后一击可能发生在
     本帧更晚的弹道阶段。若恰好卡在换波帧，下一帧 waveStart 先换波、支线直接被判过期，
     玩家明明打够了也拿不到奖励。这里在换波前补判一次；续局不重放，避免用未恢复的 wtaken 误判。 */
  if (!G.resuming) updateQuest();
  G.waveHeal = 0;
  /* endModifiers 会把异变清空，先把本波用过的异变名字留下来，给结算图的「崩盘波」追因 */
  G.lastWaveMods = (G.mods && G.mods.length) ? G.mods.map(function(m){ return m.name; }) : [];
  /* 上一波没打完的悬赏作废：只把 ref 置空，怪还留在场上，
     击杀时仍按 e.bounty 发 +45 金币 +3 星核，等于把过期悬赏拖到后面白拿。
     这里顺手抹掉悬赏标记，怪继续当普通精英，但不再结算悬赏奖励。 */
  if (G.bountyRef && !G.bountyRef.dead) G.bountyRef.bounty = false;
  G.bountyRef = null;
  /* 续局时 cp.mods 已经恢复到 G.mods（尚未结算属性），这里不能清零：
     否则本波刷怪会按“无异变”生成，随后才补异变，首批怪永久少速度/血量/数量加成 */
  if (!G.resuming) endModifiers();
  /* 续局会带着本波已经打出的 wdmg/wtaken 重跑一次 waveStart：若这里照常记战史，
     同一波会先留下一条“续局时的半波”记录，真正打完换波时再记一条完整记录，
     战史/每波 DPS/崩盘波会出现两个同 wave 条目，统计被重复计入。
     续局不补记，本波由下一次换波或结算时按完整数据记一次。 */
  if (!G.resuming && (G.wdmg || G.wtaken)){
    /* 这里尚未执行 G.wave++，G.wave 就是刚打完的波次；以前写 G.wave-1，
       从第 2 波起战史、DPS 走势和崩盘波追因全部少一波。 */
    G.hist.push({w:Math.max(1, G.wave), dps:Math.round((G.wdmg || 0) / G.waveLen), t:Math.round(G.wtaken || 0),
                 k:Math.max(0, (G.kills || 0) - (G.wk0 || 0)), mods:G.lastWaveMods});
    if (G.hist.length > 24) G.hist.shift();
  }
  G.wdmg = 0; G.wtaken = 0;
  /* DPS 采样也跟着本波清零：只清 wdmg 不清 dpsPrev，下一波第一次采样会把
     “0 - 上一波累计伤害”钳成 0，HUD 开波前 0.4 秒显示 DPS 0。峰值保留。 */
  G.dpsPrev = 0; G.dpsW = 0; G.dpsShow = 0;
  G.wk0 = (G.kills || 0);   /* 每波击杀的起点：结算页要按波拆开看 */
  G.wave++;
  /* 换波先还原上一波存活怪的速度，再按新波异变重新刷怪 */
  stripWaveSpeedBuffs();
  stripWaveDamageBuffs();
  stripWaveHpBuffs();
  /* 上一波剩不到 3 秒的预警不能带进下一波：否则新波刚开打，旧首领就从玩家背后落地。 */
  if (!G.resuming) G.bossWarn = null;
  /* 满员没挤进来的守关不能直接作废：改挂到当前波，腾出位置后由 waveExtras/updateSpawn 补生成 */
  /* 守关塔只属于发起它的那一波：上一波没打完的塔如果继续留在场上，
     下一波的守关会一直被 spawnGate 的 "已有 gate" 挡掉，玩家连打两波都等不到新塔。
     这里在换波时清掉旧塔实体，旧塔不再结算奖励。 */
  if (!G.resuming && G.gate){
    var _og = G.gate.e;
    /* 换波检查在本帧的 updateGate 之前：守关塔如果在上一帧最后一发子弹里被打死，
       下一帧会先走到这里直接把塔清掉，updateGate 再也没机会发 +2 星核 / +60 金币。
       清塔前先按死亡状态补发一次，迟到的击杀不能白打。 */
    if (_og && (_og.dead || _og.hp <= 0)){
      G.gateDoneWave = G.wave;
      G.coresBonus += 2;
      coinAdd(60);
      toast(EN_LANG ? 'Gate cleared · +2 Cores, +60 gold (kill drops counted separately)'
                  : '守关达成 · 星核 +2，金币 +60（击杀掉落另计）');
    }
    if (_og && G.enemies.indexOf(_og) >= 0) G.enemies.splice(G.enemies.indexOf(_og), 1);
    G.gate = null;
    GRID.map = null;
  }
  G.gatePending = G.gatePending ? G.wave : 0;
  G.breathe = (!G.practice && G.wave >= 20 && G.wave % 5 === 0);
  if (G.breathe) toast(EN_LANG ? 'Breathing wave: fewer enemies, double drops' : '喘息波：怪物变少，掉落翻倍');
  var thIdx = Math.floor((G.wave - 1) / 10) % THEME.length;
  if (thIdx !== (G.theme || 0)){
    G.theme = thIdx;
    buildVignette();   /* 地貌底色烘在底图里，换地貌要重烘一次 */
    toast((EN_LANG ? 'Terrain shift · ' : '地貌变化 · ') + THEME[thIdx].name);
  }
  G.waveT = 0;
  /* 首领预警/落地后的减杂兵窗口是战斗状态的一部分：续局重跑 waveStart 时
     不能一律清零，否则刷新一下就把“首领波前 12 秒的减杂兵”白送掉，
     玩家会在预警期间突然被满密度杂兵包围。续局值由 resumeRun 提前放进 _resumeBossThin。 */
  G.bossThin = G.resuming ? Math.max(0, Math.min(12, Number(G._resumeBossThin) || 0)) : 0;
  /* 续局会重跑 waveStart；这里再补 6% 等于每刷新一次白回一次血。
     正常换波才回，读档保持存档那一刻的血量。 */
  if (!G.resuming) G.player.hp = Math.min(G.player.hpMax, G.player.hp + G.player.hpMax*0.06);
  /* 第 56 波正好也是补给站波（56 % 5 === 1），提示必须放在进店 return 之前，否则永远看不到 */
  if (!G.practice && G.wave === 56) toast(EN_LANG ? 'The play area is shrinking — the edge is closing in' : '活动区开始收缩，边界逼近');
  /* 本波异变必须在进店 return 之前抽：以前放在 shop 判断之后，第 11/16/21… 波
     在 waveStart 阶段永远抽不到新异变，openShop 的空表兜底又因 G.mods 非空不触发。
     非商店波的位置不变；商店波现在先抽本波异变，再开商店。 */
  if (!G.resuming && G.wave >= 6 && !G.practice) pickModifiers();
  var skipShopThisWave = !!(G.resuming && G.shopDoneWave === G.wave);
  /* 练习场是连续测 DPS 的沙盘：每隔 5 波弹一次三格商店会打断读数和手感 */
  if (!G.practice && G.wave > 1 && G.wave % 5 === 1 && !skipShopThisWave) { openShop(); return; }
  if (!S.tutorial && G.wave <= 3){
    /* 引导带进度，玩家知道还有几步就结束，不会以为是随机提示 */
    if (G.wave === 2) hint(EN_LANG ? 'Guide 2/3 · walk over teal crystals for XP, then pick a card'
                                   : '引导 2/3：走到青色晶体上吸经验，升级时选一张强化', 4800);
    if (G.wave === 3){
      hint(EN_LANG ? 'Guide 3/3 · every 5 waves opens a shop — Gold buys supplies'
                   : '引导 3/3：每 5 波开一次波间商店，金币换补给', 4800);
      S.tutorial = true;
      try { saveNow(); } catch(e){}
      toast(EN_LANG ? 'Guide finished' : '引导完成，放手打');
    }
  } else if (!S.tutorial && G.wave > 3 && !G.practice){
    /* 练习场从第 20 波起步：这里原来会顺手把 tutorial 置 true，
       新号先玩一把练习，正式局的 引导 1/3 就再也不会出现 */
    S.tutorial = true; saveNow();
  }
  /* 练习场只测输出：毒圈/猎手/迷雾会改写读数，甚至把玩家打死 */
  if (!G.resuming){
    /* 这一次快照早于 spawnWaveContent：mobs 里是上一波残留。
       显式打标，续局时保留新生成的普通怪再追加旧怪，不能靠 waveT===0 猜。 */
    G._mobPreSpawnSave = true;
    try{ saveCheckpoint(); }catch(e){}
    G._mobPreSpawnSave = false;
  }
  /* skipShopThisWave 只该跳过“重新开商店”，不能连本波内容一起跳过：
     商店关掉后的快照里没有小怪实体，跳过后刷新会得到一个空波。
     但“停在商店”的续局例外：本波内容交给 closeShop 只生成一次，避免特殊内容刷两遍。 */
  if (!(G.resuming && (G._resumeShop || G._resumeShopDone) && skipShopThisWave)){ spawnWaveContent(); waveExtras(); }
  /* 本波内容生成后必须再存一次：waveStart 中间那次快照早于 boss/悬赏/守关/支线生成，
     玩家在自动存档的 6 秒内刷新，会重跑一遍本波内容（首领回满、悬赏多一只）。
     续局本身不覆盖，最后由 resumeRun 统一保存。 */
  if (!G.resuming){ try{ saveCheckpoint(); }catch(e){} }
}

/* 悬赏 / 守关 / 支线是本波内容的一部分：补给波原来在 waveStart 里直接 openShop 后 return，
   这些整段被跳过，11、21、31… 的支线和 6、11、16… 的悬赏永远不生成 */
function waveExtras(){
  if (!G) return;
  /* 练习场只测输出：悬赏精英会在假人旁边乱跑并抢走伤害统计，别刷。 */
  if (!G.practice) spawnBounty();
  /* 练习场也不是主线：第 20 波再刷一只带血条的守关塔、再弹周目收缩提示，纯属误导 */
  if (!G.training && !G.practice){
    if (G.gatePending && !G.gate) spawnGate();
    if (G.wave % 10 === 0 && G.gateDoneWave !== G.wave) spawnGate();
    /* 支线原来挂在 wave%10==1（11/21/31…），可这些波全是补给波：waveStart 在 openShop 后
       直接 return，waveExtras 根本走不到，支线至今一次都没生成过。挪到 %10==2（12/22/32…）才有战斗可打 */
    if (G.wave % 10 === 2 && G.wave > 2) startQuest();
    if (G.wave % 10 === 1 && (G.cycle || 1) >= 2) toast(EN_LANG ? 'Cycle rule · the arena has shrunk, keep moving' : '周目规则：活动区已收缩，务必注意走位');
  }
}

function deathAdvice(cause){
  if (!cause) return '';
  var en = EN_LANG;
  /* 死因在英文模式下来自 edef/bdef 的英文名；只匹配中文会让所有建议退化成通用句 */
  if (/吐酸者|Acid Spitter|精英|Elite/.test(cause))
    return en ? 'Tip: sidestep before ranged shots land, or stack armor/regen to outlast the poke.'
              : '建议：远程弹道出现前先横移一步，或堆护甲/回血顶过消耗。';
  if (/疾行虫|Runner/.test(cause))
    return en ? 'Tip: Runners are fast — keep an escape lane, do not get pinned in a corner.'
              : '建议：疾行虫速度快，留一条退路，别把自己压进角落。';
  if (/重甲|Heavy Brute/.test(cause))
    return en ? 'Tip: Heavy Brutes have thick HP; take pierce and burst damage instead of grinding.'
              : '建议：重甲兽血厚，优先拿穿透与高倍伤害，别靠磨。';
  if (/毒圈|Shrinking Zone/.test(cause))
    return en ? 'Tip: return to the center early when the zone shrinks; do not loot on the edge.'
              : '建议：毒圈收缩时提前回到中心，别在边缘捡东西。';
  if (/首领|Boss/.test(cause))
    return en ? 'Tip: pull back when the boss changes phase, then re-engage after its burst.'
              : '建议：首领转阶段时先拉开距离，等它交完一轮技能再贴。';
  if (/猎手|Hunter/.test(cause))
    return en ? 'Tip: the Hunter never stops chasing — circle instead of running straight, then turn on it.'
              : '建议：猎手会持续追击，别直线逃，绕圈拉开再反打。';
  return en ? 'Tip: watch the next-wave preview and plan your position early.'
            : '建议：留意波次提示，提前规划下一波的站位。';
}

/* 敌人身上的 _dt 是指向伤害飘字的反向引用（飘字.ent 又指回敌人），
   直接 JSON.stringify 会抛 circular，呼叫方 catch 后把整只怪丢掉。
   续局因此会静默少掉“最近被打过”的怪，首领波尤其明显。存档深拷贝统一剔掉 _dt。 */
function saveEnemySnapshot(e){
  try{
    return JSON.parse(JSON.stringify(e, function(k, v){ return k === '_dt' ? undefined : v; }));
  }catch(_){ return null; }
}

function saveCheckpoint(persist, force){
  if (!G) return;
  if (G.practice) return;
  if (G.state !== 'playing' && G.state !== 'paused' && G.state !== 'levelup' && G.state !== 'shop') return;
  /* 每日挑战本身不存档（续局会串奖励），但不能顺手把主线的续局点删了：
     原来这里 S.checkpoint=null，玩一局每日就把主线进度无声清空 */
  if (G.daily) return;
  try{
    S.checkpoint = {
      wave: G.wave, waveT: G.waveT, time: G.time, kills: G.kills, coins: G.coins,
      contract: (G.contract && G.contract.wave === G.wave) ? {type:G.contract.type, wave:G.contract.wave} : null,
      /* 当前实际倍速要入档：低帧率救援会把本局临时降到 ×1，但只存 S.set.speed 时，
         暂停/刷新后 resumeRun 又按玩家偏好接回 ×10，救援等于白做。 */
      speed: G.speed || 1,
      /* 低帧率救援会把“实际生效倍速”压到 slowSp，但玩家选的 G.speed 仍是 ×10。
         只存 G.speed 会让刷新后续局直接回到 ×10，低帧率救援等于白做。 */
      slowSp: G.slowSp || 0,
      coinEarned: G.coinEarned || 0,
      coresBonus: G.coresBonus || 0, cycle: G.cycle || 1, swords: G.swords || 0,
      dmg: G.runDmg || 0, tkn: G.runTaken || 0,
      rerollExtra: G.rerollExtra || 0,
      swordDmg: !!G.swordDmg, swordBlock: G.swordBlock || 0,
      /* 飞剑冷却与冲击波/光环计时都是一次性战斗节奏：不入档的话，暂停/切后台回来点继续，
         已淬锋的飞剑会立刻白打一轮，冲击波/光环也会提前触发。 */
      swordCool: (G.swordCool || []).slice(0, 3).map(function(v){
        var n = Number(v);
        return (isFinite(n) && n > 0) ? Math.min(100, n) : 0;
      }),
      shockT: G.shockT || 0, auraT: G.auraT || 0,
      bountyDone: G.bountyDone || 0, expOver: G.expOver || 0,
      /* 本波一次性内容标记：不带档，续局会把悬赏/首领/支线重新发一遍 */
      /* 悬赏实体不入档：刷新生效时把波次标记归零，让续局在 waveExtras 重新刷一只。
         直接存当前波会让“本波已刷过”把新局里的悬赏整条跳过。 */
      /* 悬赏本体也要入档：只把 bountyWave 置 0 再刷新，会让 waveStart 重新掷一只满血悬赏，
         存档里的那只直接消失，等于刷新一次就能重抽悬赏。 */
      bounty: (G.bountyRef && !G.bountyRef.dead && (G.enemies || []).indexOf(G.bountyRef) >= 0)
        ? saveEnemySnapshot(G.bountyRef) : null,
      bountyWave: (G.bountyRef && !G.bountyRef.dead) ? 0 : (G.bountyWave || 0),
      bountyPending: G.bountyPending || 0, gatePending: G.gatePending || 0, bossWaveDone: G.bossWaveDone || 0, questWave: G.questWave || 0,
      bossThin: G.bossThin || 0,
      /* 一次性资源/累计价格必须入档，否则读档被刷新：saveUsed 护盾、shopBuys 单局涨价、comboCores 连杀星核、comboBest 最高连杀。 */
      saveUsed: !!G.saveUsed, shopBuys: G.shopBuys || 0, shopRolls: G.shopRolls || 0,
      comboCores: G.comboCores || 0, comboBest: G.comboBest || 0, waveHeal: G.waveHeal || 0,
      /* 连杀计时是战斗状态：只存 comboK 不存 comboT，续局后计时器为 0，
         连杀加成会一直挂着，直到下一次击杀才重新开始倒计时 */
      comboT: G.comboT || 0,
      /* 本波统计与无伤支线进度：不存 wtaken，刷新一下就能把已经挨过的伤害洗成 0，
         “本波不受伤”支线直接白拿；wdmg/wk0 同理会让本波 DPS 与击杀数断层 */
      wdmg: G.wdmg || 0, wtaken: G.wtaken || 0, wk0: G.wk0 || 0,
      dpsPrev: G.dpsPrev || 0, dpsW: G.dpsW || 0, dpsPeak: G.dpsPeak || 0,
      /* 这三项以前没入档：重抽次数刷新回满、活动区半径刷新回满、商店商品刷新整组重掷（免费重刷） */
      rerolls: G.rerolls || 0, half: (typeof G.half === 'number' ? G.half : 1600),
      shopSwords: G.shopSwordsAtOpen || 0,
      /* 该波补给站已经关过：续局不能再开一次白店，也不能重跑本波开场/悬赏 */
      shopDoneWave: G.shopDoneWave || 0,
      shop: (G.state === 'shop' ? {wave: (typeof shopWave === 'number' ? shopWave : G.wave),
        list: shopItems.map(function(x){ return {id: x.def.id, price: x.price, sold: !!x.sold}; })} : null),
      /* 毒圈/猎手发生器/守点都是"场上一旦存在就持续生效"的实体，刷新重建等于原地复活一次 */
      fx: {
        zone: G.zone ? {x:G.zone.x, y:G.zone.y, r:G.zone.r, r0:G.zone.r0, t:G.zone.t, speed:G.zone.speed} : null,
        hunter: G.hunter ? {x:G.hunter.x, y:G.hunter.y, tcd:G.hunter.tcd, grow:G.hunter.grow} : null,
        hold: G.hold ? {x:G.hold.x, y:G.hold.y, r:G.hold.r, out:G.hold.out, warn:G.hold.warn, done:!!G.hold.done} : null
      },
      /* 锁定商品买过之后刷新/续局不能重新上架，否则同一件能无限买 */
      shopSoldLk: G.shopSoldLk || null,
      /* 锁定项属于这一份续局：只放在 S.shopLock 里时，开练习场/每日挑战会把
         S.shopLock 清空，回到主线再续局锁定就丢了。跟着续局点单独存一份。 */
      locks: S.shopLock || null,
      /* 这几项以前没存，刷新页面就能白拿一次复活、每日任务的"击杀首领"也会从 0 重新数 */
      revived: !!G.revived, canRevive: G.canRevive !== false,
      bossKills: G.bossKills || 0, comboK: G.comboK || 0,
      quest: (G.quest ? {
        type: G.quest.type === 'nohit' ? 'nohit' : 'kill',
        need: G.quest.need || 0, kills0: G.quest.kills0 || 0, taken0: G.quest.taken0 || 0,
        done: !!G.quest.done, wave0: G.quest.wave0
      } : null),
      /* 守关（第 10/20/… 波的重甲）不存就会在续局时重新 spawn，50 秒计时和塔血一起回满 */
      /* 选卡中被刷新/切后台不能只记“有待选”：重新发牌等于白送一次重抽，
         玩家可以反复刷新刷出想要的卡。把当前 3 张的 kind/id 一起存下来。 */
      needPick: G.state === 'levelup',
      picks: (G.state === 'levelup' && typeof pendingPicks !== 'undefined' && pendingPicks && pendingPicks.length)
        ? pendingPicks.map(function(pk0){ return {kind: pk0.kind, id: pk0.def.id}; })
        : null,
      gateDoneWave: G.gateDoneWave || 0, enrageW: G.enrageW || 0,
      /* 动态压力导演的连续状态要入档：以前只存 lastHp，lv/harm/reach 刷新后从 0 重来，
         高压局刷新一次就把难度重置成“零压力”，而且 first tenTick 会重新采样 harm。 */
      ten: G.ten ? {
        lv: G.ten.lv || 0, harm: G.ten.harm || 0,
        reach: (typeof G.ten.reach === 'number' ? G.ten.reach : 0.35),
        lastKill: G.ten.lastKill || 0
      } : null,
      gate: (G.gate && G.gate.e && G.gate.e.hp > 0) ? {t:G.gate.t, max:G.gate.max, hp:G.gate.e.hp, x:G.gate.e.x, y:G.gate.e.y} : null,
      /* 首领本体必须入档：只存 bossWaveDone 不够，刷新时 boss 还活着但副本不在，
         waveStart 会重新 spawn 一只满血首领，等于刷新白重置整场首领战 */
      boss: (G.boss && !G.boss.dead) ? {
        key: G.boss.bossDef && G.boss.bossDef.key,
        x:G.boss.x, y:G.boss.y, r:G.boss.r, hp:G.boss.hp, hpMax:G.boss.hpMax,
        spd:G.boss.spd, dmg:G.boss.dmg, col:G.boss.col, xp:G.boss.xp,
        rot:G.boss.rot, tcd:G.boss.tcd, timer:G.boss.timer, hurt:G.boss.hurt,
        phase:G.boss.phase, haste:G.boss.haste, introT:G.boss.introT,
        dashT:G.boss.dashT, dashVX:G.boss.dashVX, dashVY:G.boss.dashVY,
        dashWind:G.boss.dashWind || 0, dashAX:G.boss.dashAX || 0, dashAY:G.boss.dashAY || 0,
        wpAng:G.boss.wpAng || 0, wpR:G.boss.wpR || 0,
        baseSpd:G.boss._baseSpd, uid:G.boss.uid || 0,
        baseHaste:G.boss._baseHaste, waveHasteMul:G.boss._waveHasteMul || 1,
        waveDmgMul:G.boss._waveDmgMul || 1, waveHpMul:G.boss._waveHpMul || 1
      } : null,
      /* 旧首领跨波还活着、新首领已经顶上来时，G.boss 只指向新首领；
         旧首领不单独入档，刷新一次就白消失。这里把其余存活首领一并存下。 */
      extraBosses: (G.enemies || []).filter(function(e){
        return e && e.boss && !e.dead && e !== G.boss && e.bossDef && e.bossDef.key;
      }).slice(0, 4).map(function(e){
        return saveEnemySnapshot(e);
      }).filter(Boolean),
      bossWarn: (G.bossWarn && G.bossWarn.def) ? {
        t:G.bossWarn.t, key:G.bossWarn.def.key, ang:G.bossWarn.ang, rad:G.bossWarn.rad, k:G.bossWarn.k,
        uid:G.bossWarn.uid || 0
      } : null,
      /* 首领登场卡只有 0.9 秒：在它显示期间暂停/切后台，不存就会在续局时凭空消失；
         只存 key 与剩余时间，名字按当前语言重建，避免换语言后留下旧文案。 */
      bossIntro: (G.bossIntro && G.bossIntro.key && G.bossIntro.t > 0) ? {
        key:G.bossIntro.key, t:G.bossIntro.t, max:G.bossIntro.max || 0.9
      } : null,
      /* 击杀慢镜与首领入场顿帧也是战斗状态：刷新/切后台续局时丢掉，
         会让已经触发的慢镜和停顿直接消失。按剩余秒数接回。 */
      slowmo: G.slowmo || 0, hitstop: G.hitstop || 0,
      /* 普通怪/精英必须入档：以前只存特殊实体，刷新续局时 waveStart 会重刷本波小怪、
         上一波还没打死的怪也一起消失，等于刷一次页面白清半屏。这里存整只怪的运行态，
         读档按原坐标/血量接回，不再由 waveStart 重造。 */
      mobs: (G.enemies || []).filter(function(e){
        return e && !e.dead && !e.boss && !e.mini && !e.gate && !e.bounty;
      }).slice(0, 400).map(function(e){
        return saveEnemySnapshot(e);
      }).filter(function(e){ return e && typeof e.type === 'string'; }),
      /* 换波开场那次存档发生在 spawnWaveContent 之前：快照里的普通怪其实全是上一波
         的残留。续局时要把 waveStart 新生成的几只保留下来，再把旧怪补回去。 */
      mobsPreSpawn: !!G._mobPreSpawnSave,
      /* 地面经验晶体与补给同样要入档：刷新时只清怪不清晶体，等于把已经打出来的经验、
         磁铁和宝箱全部吞掉；首领宝箱更是直接丢一件战利品。 */
      gems: (G.gems || []).slice(0, 240).map(function(g){
        return {x:g.x, y:g.y, v:g.v, pull:!!g.pull, age:g.age || 0};
      }),
      pickups: (G.pickups || []).filter(function(pk){
        /* 满级后磁铁没有作用，不能在选卡/暂停落档时继续写进 checkpoint；
           否则续局还要靠等级兜底清理一次。这里直接在源头过滤，存档更干净。 */
        return !(pk && pk.type === 'magnet' && G.player && G.player.level >= LEVEL_CAP);
      }).slice(0, 22).map(function(pk){
        return {type:pk.type, x:pk.x, y:pk.y, t:pk.t || 0};
      }),
      /* 敌方弹幕/陨石预警/分裂延迟队列：刷新时全部清掉等于免费躲一次伤害，
         尤其首领弹幕和陨石，重开页面就能把已经压到脸上的攻击抹掉。 */
      ebullets: (G.ebullets || []).slice(0, 260).map(function(b){
        return {x:b.x, y:b.y, vx:b.vx, vy:b.vy, r:b.r, dmg:b.dmg, life:b.life, bk:b.bk || '', bp:b.bp || 1};
      }),
      meteors: (G.meteors || []).slice(0, 24).map(function(me){
        return {x:me.x, y:me.y, t:me.t, r:me.r, hit:!!me.hit};
      }),
      splitQ: (G.splitQ || []).slice(0, 120).map(function(sq){
        return {x:sq.x, y:sq.y, n:(typeof sq.n === 'number' ? sq.n : 2)};
      }),
      /* 刷怪/护卫/陨石计时与经验总量也接回：否则刷新后第一只护卫/陨石会提前，
         暂停页的平均经验速率也会从 0 重算。 */
      spawnT: G.spawnT || 0, escortT: G.escortT || 0, meteorT2: G.meteorT2 || 0,
      expTotal: G.expTotal || 0,
      /* 双生首领的两只小首领不是 G.boss，刷新不存就只剩主首领，白少打两只 */
      minis: (G.enemies || []).filter(function(e){ return e && e.mini && !e.dead; }).map(function(e){
        return { key:e.bossDef && e.bossDef.key, x:e.x, y:e.y, r:e.r, hp:e.hp, hpMax:e.hpMax,
          spd:e.spd, baseSpd:e._baseSpd, dmg:e.dmg, col:e.col, xp:e.xp, rot:e.rot, tcd:e.tcd, timer:e.timer,
          hurt:e.hurt, shootT:e.shootT, waveDmgMul:e._waveDmgMul || 1, waveHpMul:e._waveHpMul || 1 };
      }),
      diff: (G.diff && G.diff.key) || S.diff, char: G.charUsed || S.char, hist: G.hist || [],
      /* 急救护盾召唤的援护分身也入场了：不存的话刷新页面它直接消失，
         而 saveUsed 已经记成用掉，等于白丢一次保命资源 */
      guard: (G.guard ? {x:G.guard.x, y:G.guard.y, hp:G.guard.hp, hpMax:G.guard.hpMax,
        r:G.guard.r, t:G.guard.t, ss:G.guard.ss} : null),
      player: JSON.parse(JSON.stringify(G.player)),
      stacks: JSON.parse(JSON.stringify(G.stacks || {})),
      evoDone: JSON.parse(JSON.stringify(G.evoDone || {})),
      school: JSON.parse(JSON.stringify(G.school || {})),
      schoolDone: JSON.parse(JSON.stringify(G.schoolDone || {})),
      mods: (G.mods || []).map(function(m){
        if (!m) return null;
        /* st 里的 _ok 只是运行时校验标记：带进存档后，resume 的 ensureModSt 会以为已经校验过，
           手改档只写 {id:'storm',st:{_ok:true}} 就能让 endModifiers 除出 NaN。这里只存数值字段。 */
        var mst = {};
        if (m.st && typeof m.st === 'object'){
          for (var msk in m.st){
            if (msk === '_ok') continue;
            /* reso 的 school 是枚举字符串（blast/ball/field），只存数值会把同系共鸣的
               指定系别丢掉，续局后 reset 成默认 ball，强化权重和保底都跟着跑偏。 */
            if (msk === 'school' && typeof m.st[msk] === 'string') { mst[msk] = m.st[msk]; continue; }
            if (typeof m.st[msk] === 'number' && isFinite(m.st[msk])) mst[msk] = m.st[msk];
          }
        }
        return {id:m.id, name:m.name, tip:m.tip, st:mst};
      }).filter(Boolean)
    };
    /* 每 6 秒的例行存档只更新内存快照；真正落盘放到换波/商店/暂停/退出，
       避免每 6 秒一次 localStorage 同步写卡掉一帧 */
    if (persist !== false) saveNow(force === true);
  }catch(err){}
}

function resumeRun(){
  var cp = S.checkpoint;
  if (!cp) return;
  /* ==== 存档消毒 ==== 存档可能来自分享/手改/断电截断，单个坏字段（"abc"/null/Infinity）就能把 time 拼成字符串、给 swords 塞 NaN，几帧内整局崩。下面每个字段过 cpNum：非有限数回落默认值，可转数字的字符串也接受。 */
  var cpNum = function(v, d, lo, hi){
    var n = v;
    if (typeof n === 'string' && n.trim() !== '') n = Number(n);
    if (typeof n !== 'number' || !isFinite(n)) n = d;
    if (lo !== undefined && n < lo) n = lo;
    if (hi !== undefined && n > hi) n = hi;
    return n;
  };
  var cpObj = function(v){ return (v && typeof v === 'object' && !Array.isArray(v)) ? v : null; };
  /* 续局里的布尔字段同样可能来自手改/导入档：字符串 "false" 会被 !! 判成 true，
     白送/吞掉复活次数、让飞剑伤害、守关塔完成态、援护分身状态全部反着来。 */
  var cpBool = function(v, d){
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === '1' || v === 'true') return true;
    if (v === 0 || v === '0' || v === 'false') return false;
    return d;
  };
  var prevChar = S.char, prevDiff = S.diff;
  S.char = (typeof cp.char === 'string' && S.chars && S.chars[cp.char]) ? cp.char : S.char;
  S.diff = (typeof cp.diff === 'string' && DIFF[cp.diff]) ? cp.diff : S.diff;
  /* v77：startRun 会给"开新局"清空锁定，续局也走它，于是刷新/切后台回来锁定全没。
     锁定是同一局内记住想买的，必须在 startRun 之后原样还回去。
     v146：续局点自己也存了一份 locks，练习场/每日挑战清空全局锁定时不会把主线锁定一起带走。 */
  var keepLocks = {};
  var _cpLocks = cpObj(cp.locks);
  if (_cpLocks){
    /* 续局点里的锁也按 true/1 认：手改档写进 "false" 会变成字符串真值，
       续局后白白锁住一件商品，还会把它挤进锁定位 */
    /* 同时只认补给站真实商品 id：坏档/导入档塞进来的垃圾 key 以前会占满
       “最多锁 3 件”的名额，玩家进店后一件也锁不上。
       旧版全锁留下的第 4、5 个锁定实际不生效，这里也只接前 3 个。 */
    var _keepLockN = 0;
    for (var _lk in _cpLocks){
      if (_cpLocks[_lk] !== true && _cpLocks[_lk] !== 1) continue;
      for (var _lks=0; _lks<SHOP_POOL.length; _lks++){
        if (SHOP_POOL[_lks].id === _lk){
          if (_keepLockN >= 3) break;
          keepLocks[_lk] = true; _keepLockN++;
          break;
        }
      }
    }
  } else {
    keepLocks = S.shopLock || {};
  }
  /* keepCp：续局必须留住当前续局点，不能走“开新局清旧档”的分支 */
  startRun(false, null, null, true);
  S.shopLock = keepLocks;
  S.char = prevChar; S.diff = prevDiff;
  /* startRun 会先按第 1 波塞 6 只小怪再回来：续局必须把它们清掉，
     否则读档到 40/50 波时，这 6 只 1 波小怪会当作“当前波新生成”留在场上。
     当前波真正的怪物由下面 waveStart 按 cp.wave 生成。 */
  G.enemies = [];
  G.gems = [];
  G.pickups = [];
  G.ebullets = [];
  G.bullets = [];
  G.wave = cpNum(cp.wave, 1, 1, 2000) - 1;
  var cpc0 = cpObj(cp.contract);
  if (cpc0 && typeof cpc0.type === 'string' && cpc0.type){
    G.contract = {type:cpc0.type, wave:cpNum(cpc0.wave, G.wave, 0, 2000)};
  } else {
    G.contract = null;
  }
  /* 续局接回存档时的实际倍速，而不是 S.set.speed 里的“偏好倍速”。
     老档没有 speed 字段时仍回退到当前设置，保持兼容。 */
  var _cpSpd = cpNum(cp.speed, G.speed || 1, 0.5, 10);
  G.slowSp = cpNum(cp.slowSp, 0, 0, 10);
  G.speed = SPEEDS.indexOf(_cpSpd) >= 0 ? _cpSpd : 1;
  applySpeedLabel();
  /* 续局也要把瞄准按钮同步回当前设置：从主菜单续局、导入存档或改过设置时，
     按钮可能还停在上一局/上一语言的文案 */
  applyAimLabel();
  G.gateDoneWave = cpNum(cp.gateDoneWave, 0, 0, 2000);
  G.shopDoneWave = cpNum(cp.shopDoneWave, 0, 0, 2000);
  /* 存档停在商店界面时，waveStart 不能因为 shopDoneWave 还是旧值就再 openShop 一次：
     那会先免费重掷一组商品、再被下面的 cp.shop 覆盖，中间还会多写一次档。
     直接把当前波标成“商店已处理”，后面按 cp.shop 精确恢复商品即可。 */
  if (cpObj(cp.shop)) G.shopDoneWave = cpNum(cp.wave, 1, 1, 2000);
  /* 旧版续局点没有 shopDoneWave：补给波且没有开着的商店，说明当时商店已经关了，补推断避免白开一次。
     但换波开场那次快照发生在 openShop 之前，商店同样还是 null——这时不能推断成“已关”，否则续局会吞掉整次补给站。 */
  if (!G.shopDoneWave){
    var cpW0 = cpNum(cp.wave, 1, 1, 2000);
    if (cpW0 % 5 === 1 && !cpObj(cp.shop) && !cpBool(cp.mobsPreSpawn,false)) G.shopDoneWave = cpW0;
  }
  /* 超时的狂暴要跟着续局一起回来：否则刷新一下就白拿一次"取消惩罚" */
  G.enrageW = cpNum(cp.enrageW, 0, 0, 2000);
  /* 压力导演也接回存档：lv/harm/reach 不清零，刷新不能重置难度；
     lastHp 在下面按恢复后的真实生命再对齐，避免把缺的血算成读档瞬间掉血。 */
  var cpTen = cpObj(cp.ten);
  if (G.ten && cpTen){
    G.ten.lv = cpNum(cpTen.lv, 0, -1, 1);
    G.ten.harm = cpNum(cpTen.harm, 0, 0, 10);
    G.ten.reach = cpNum(cpTen.reach, 0.35, 0, 1.2);
    G.ten.lastKill = cpNum(cpTen.lastKill, 0, 0, 1e7);
  }
  G.time = cpNum(cp.time, 0, 0, 1e7);
  /* 坏档可能把 lastKill 写到比当前 time 还大；不清掉会让“8 秒没击杀就回落 reach”
     永远不触发，压力导演一直按“玩家在边缘清场”加压。 */
  if (G.ten) G.ten.lastKill = Math.min(G.ten.lastKill || 0, G.time);
  G.kills = cpNum(cp.kills, 0, 0, 1e9);
  G.coins = cpNum(cp.coins, 0, 0, 1e9);
  G.coinEarned = cpNum(cp.coinEarned, 0, 0, 1e12);
  G.coresBonus = cpNum(cp.coresBonus, 0, 0, 1e9);
  /* 续局后统计不能从 0 起，否则结算页的"本局输出"只算最后一段 */
  G.runDmg = cpNum(cp.dmg, 0, 0);
  G.runTaken = cpNum(cp.tkn, 0, 0);
  G.bountyDone = cpNum(cp.bountyDone, 0, 0, 1e6); G.expOver = cpNum(cp.expOver, 0, 0, 1e9); G.bountyRef = null;
  G.bountyWave = cpNum(cp.bountyWave, 0, 0, 2000); G.bountyPending = cpNum(cp.bountyPending, 0, 0, 2000); G.gatePending = cpNum(cp.gatePending, 0, 0, 2000); G.bossWaveDone = cpNum(cp.bossWaveDone, 0, 0, 2000); G.questWave = cpNum(cp.questWave, 0, 0, 2000);
  /* 精确接回存档的减杂兵剩余时间：不能用 Math.max(G.bossThin, cp.bossThin)。
     waveStart 若在本波重新挂了一只首领预警，会先把 G.bossThin 写成 12；
     Math.max 会让存档里只剩 9 秒的窗口被拉回 12 秒，刷新反而白赚减杂兵。
     旧档没有 bossThin 时才退回 waveStart 刚设的值。 */
  var _cpThinRaw = cp.bossThin;
  var _cpThinValid = (_cpThinRaw !== undefined && _cpThinRaw !== null && _cpThinRaw !== '');
  var _cpThin = _cpThinValid ? cpNum(_cpThinRaw, 0, 0, 12) : (G.bossThin || 0);
  G.bossThin = _cpThin;
  /* waveStart 会在续局时重跑并清零 bossThin；先把存档值留一份给 waveStart 使用，
     否则首领预警期间的减杂兵窗口刷新一次就丢失。 */
  G._resumeBossThin = G.bossThin;
  G._resumeBossThinValid = _cpThinValid;
  /* 周目上限必须和 set.cycle 的 1000 一致：继续到 99 会把 100+ 周目的续局
     悄悄降回 99 周目，敌人血量/速度变低，结算页的周目也对不上 */
  G.cycle = cpNum(cp.cycle, 1, 1, 1000);
  /* 活动区半径必须在 waveStart 之前接回：waveStart 的 spawnWaveContent 用 G.half 决定刷怪范围。
     原来放到 waveStart 之后才恢复，80 波以后续局会先按 1600 的旧半径刷怪，再把边界缩回 1200，
     新刷的小怪直接落在圈外。 */
  G.half = cpNum(cp.half, G.half, 200, 1e5);
  G.swords = cpNum(cp.swords, 0, 0, 3);
  /* 重抽次数是商店可以反复买的资源：正常一局可能买到 20 次以上，
     存档夹到 20 会在续局时悄悄吞掉玩家已购买的次数。这里只防坏档，不设游戏上限。 */
  G.rerollExtra = cpNum(cp.rerollExtra, 0, 0, 999);
  G.swordDmg = cpBool(cp.swordDmg,false); G.swordCool = [0,0,0]; G.swordBlock = cpNum(cp.swordBlock, 0, 0, 1e6);
  /* 飞剑冷却按存档恢复：之前固定清零，暂停页刷新/续局后淬锋飞剑会立刻再打一轮。 */
  if (Array.isArray(cp.swordCool)){
    for (var scI=0; scI<3; scI++) G.swordCool[scI] = cpNum(cp.swordCool[scI], 0, 0, 100);
  }
  G.saveUsed = cpBool(cp.saveUsed,false);
  G.shopBuys = cpNum(cp.shopBuys, 0, 0, 1e6);
  /* 刷新次数也存：不存的话在商店里刷新页面，本轮刷新价就回到最低档 */
  G.shopRolls = cpNum(cp.shopRolls, 0, 0, 40);
  G.shopSoldLk = cpObj(cp.shopSoldLk) || {};
  for (var sslk in G.shopSoldLk){ if (G.shopSoldLk[sslk] !== true && G.shopSoldLk[sslk] !== 1 && G.shopSoldLk[sslk] !== '1' && G.shopSoldLk[sslk] !== 'true') delete G.shopSoldLk[sslk]; }
  G.comboCores = cpNum(cp.comboCores, 0, 0, 1e6);
  G.comboBest = cpNum(cp.comboBest, 0, 0, 1e6);
  /* 复活机会只能给一次，读档必须还原这个状态，否则刷新页面等于白送一次复活 */
  G.revived = cpBool(cp.revived,false);
  G.canRevive = cpBool(cp.canRevive,true);
  G.bossKills = cpNum(cp.bossKills, 0, 0, 1e6);
  G.comboK = cpNum(cp.comboK, 0, 0, 1e6);
  G.comboT = cpNum(cp.comboT, 0, 0, 10);
  /* 旧档只存了 comboK、没有 comboT：计时器已归零，不能把连杀加成留到续局后 */
  if (!(G.comboT > 0)) G.comboK = 0;
  G.quest = null;
  var cq = cpObj(cp.quest);
  if (cq && typeof cq.wave0 !== 'undefined'){
    var qWave0 = cpNum(cq.wave0, -1, 0, 2000);
    if (qWave0 > 0){
      G.quest = {
        type: cq.type === 'nohit' ? 'nohit' : 'kill',
        need: cpNum(cq.need, 0, 0, 1e4), kills0: cpNum(cq.kills0, 0, 0, 1e9),
        taken0: cpNum(cq.taken0, 0, 0, 1e9), done: cpBool(cq.done,false), wave0: qWave0
      };
    }
  }
  G.hist = [];
  if (Array.isArray(cp.hist)){
    /* hist 的每一项是对象（波次/DPS/承伤/击杀/异变）：原来把整项丢给 cpNum 判数字，
       对象永远得 null，续局后 DPS 走势、平均输出、崩盘波追因全部清空 */
    for (var hi2=0; hi2<cp.hist.length && hi2<40; hi2++){
      var hv = cp.hist[hi2];
      if (!hv || typeof hv !== 'object' || Array.isArray(hv)) continue;
      var hmods = [];
      if (Array.isArray(hv.mods)){
        for (var hm2=0; hm2<hv.mods.length && hm2<8; hm2++){ if (typeof hv.mods[hm2] === 'string') hmods.push(hv.mods[hm2]); }
      }
      G.hist.push({
        w: Math.round(cpNum(hv.w, 1, 1, 2000)),
        dps: Math.round(cpNum(hv.dps, 0, 0, 1e9)),
        t: Math.round(cpNum(hv.t, 0, 0, 1e7)),
        k: Math.round(cpNum(hv.k, 0, 0, 1e9)),
        mods: hmods
      });
    }
  }
  G.enemies = []; G.ebullets = []; G.bullets = []; G.gems = []; G.pickups = [];
  var cpPlayer = cpObj(cp.player);
  if (cpPlayer){
    /* 读档必须深拷贝：直接接管 cp.player 会让存档与当前角色同一对象，之后的回血/掉血写回存档，下次恢复就不是那一刻的状态；缺字段/NaN 也会传染整局。 */
    /* v121：player 被写成字符串/数组时，原先把值赋到不可写的基本类型属性会抛 TypeError，整段续局中断只剩默认角色；先过 cpObj 再深拷贝。 */
    var pp = JSON.parse(JSON.stringify(cpPlayer));
    /* 存档的 player 可能缺大半字段（老版本/手改）：缺 vx/smvx/cd/aim 会让镜头算出 NaN、地图索引踩 bins[NaN]。先用新角色默认值补齐，坏值再由 numF/numP 兜。 */
    var bpl = G.player || {};
    for (var bk in bpl){
      if (pp[bk] === undefined){
        var bv = bpl[bk];
        if (typeof bv === 'number' || typeof bv === 'boolean' || typeof bv === 'string') pp[bk] = bv;
      }
    }
    var numF = function(k, d){ if (typeof pp[k] !== 'number' || !isFinite(pp[k])) pp[k] = d; };
    numF('hpMax', 100); numF('hp', pp.hpMax); numF('exp', 0); numF('expNext', 8); numF('level', 1);
    /* 经验不能是负数：旧档/手改档写出 -N 后经验条会画成反向矩形，
       之后每颗晶体都要先填平负数才升级，读起来像"经验被吞了"。 */
    pp.exp = Math.max(0, pp.exp);
    /* 坐标缺失/NaN 会把相机、敌人网格的索引算成 NaN（bin 里 bins[NaN].push 直接抛异常整局卡死） */
    numF('x', 0); numF('y', 0);
    numF('rate', 1.6); numF('dmg', 12); numF('spd', 190); numF('rng', 420);
    numF('collect', 70); numF('crit', 0.05); numF('cmul', 1.9); numF('armor', 0); numF('regen', 0);
    /* 这几个为 0 或负数会直接算出 Infinity/NaN（rate=0 → 冷却 1/0），必须回落到默认正值 */
    var numP = function(k, d){ if (!(pp[k] > 0) || !isFinite(pp[k])) pp[k] = d; };
    numP('rate', 1.6); numP('dmg', 12); numP('rng', 420); numP('spd', 190); numP('cmul', 1.9);
    /* 结算/战斗会直接拿这些字段做乘法或画角色：坏档写进字符串会让本局星核、伤害、
       相机速度变成 NaN，轻则结算页显示 NaN，重则整局物理失效 */
    numF('r', 14); numF('regenBoost', 0); numF('dmgAdd', 0); numF('splash', 0);
    numF('luck', 0); numF('vx', 0); numF('vy', 0); numF('smvx', 0); numF('smvy', 0); numF('mvx', 0); numF('mvy', 0);
    /* 幸运每级 6%，商店/卡池都写死 4 级；坏档写进 99 会让掉落概率离谱 */
    pp.luck = Math.max(0, Math.min(0.24, Number(pp.luck) || 0));
    numF('cd', 0); numF('aim', -Math.PI/2); numF('shock', 0); numF('aura', 0);
    /* 冲击/灼烧等级最高 4，坏档写进 99 会让半径和伤害离谱；倍率也夹紧到 0.5~8 */
    pp.shock = Math.max(0, Math.min(4, Math.round(Number(pp.shock) || 0)));
    pp.aura  = Math.max(0, Math.min(4, Math.round(Number(pp.aura)  || 0)));
    pp.shockR = Math.max(0.5, Math.min(8, Number(pp.shockR) || 1));
    pp.auraR  = Math.max(0.5, Math.min(8, Number(pp.auraR)  || 1));
    numF('invul', 0); numF('hurtFlash', 0); numF('bSpread', 0.13); numF('pierce', 0);
    pp.pierce = Math.max(0, Math.min(8, Math.round(Number(pp.pierce) || 0)));
    numP('coreGain', 1); numP('dmgTake', 1); numP('pbs', 1250); numP('bR', 5); numP('bLife', 1.4);
    numP('shots', 1);
    /* 手改成对象/数组时 Math.round 会得到 NaN，射速循环直接 0 发、穿透循环也失效；
       统一先转 Number，再钳到有效范围 */
    var _shN = Math.round(Number(pp.shots));
    pp.shots = isFinite(_shN) ? Math.max(1, Math.min(20, _shN)) : 1;
    var _pcN = Math.round(Number(pp.pierce));
    pp.pierce = isFinite(_pcN) ? Math.max(0, Math.min(8, _pcN)) : 0;
    /* 这几个值为 0 或负会直接出事：expNext 为 0 → addExp 的 while 永远减不掉经验，
       hpMax 为 0 → 血条上限归零、hp 被钳成 0 却还活着。
       等级必须先取整/夹紧：旧档只有整数级，坏档写 1.5 会让面板和经验曲线一起出错 */
    pp.level = Math.floor(Math.max(1, Math.min(LEVEL_CAP, Number(pp.level) || 1)));
    /* 缺失/坏掉的 expNext 以前一律回落 8：v184 新局首级阈值改成 32，开局约 24 秒才第一次选卡 */
    if (!(pp.expNext > 0)){
      pp.expNext = pp.level === 1 ? 32 : Math.min(1e12, Math.round(8 * Math.pow(1.19, pp.level - 1)));
    }
    /* 旧续局点可能把阈值写成 8/10/14：首级旧档统一提到 32，其它等级最低 14，避免倒挂。
       满级是唯一例外：120 级阈值必须是 1，不能被 14 的保底重新抬高。 */
    if (pp.level >= LEVEL_CAP){
      /* 满级经验已经不会再涨：旧档/手改档留下的正经验不能被续局带回去，
         否则经验条/跳过选卡/下一颗晶体的折算都会读到一个不存在的"半满"状态。 */
      pp.exp = 0;
      pp.expNext = 1;
    }
    else if (pp.level === 1 && pp.expNext < 32) pp.expNext = 32;
    else if (pp.expNext < 14) pp.expNext = 14;
    if (!(pp.hpMax > 0)) pp.hpMax = 100;
    if (!(pp.rate > 0)) pp.rate = 1.6;
    if (!(pp.dmg > 0)) pp.dmg = 12;
    if (!(pp.spd > 0)) pp.spd = 190;
    if (!(pp.rng > 0)) pp.rng = 420;
    /* 射程是网格搜索的半径：坏档写进 1e9 会让 nearestEnemy 一次遍历上亿个格子。
       正常强化叠满也到不了 4000，超出的直接夹回安全上限 */
    if (pp.rng > 4000) pp.rng = 4000;
    pp.level = Math.max(1, Math.min(LEVEL_CAP, pp.level));
    pp.hp = Math.min(Math.max(1, pp.hp), pp.hpMax);
    /* 续局存档里的角色名/颜色是按存档当时的语言与皮肤写死的：
       切到英文或换肤后再继续上一局，HUD 会留下旧语言的角色名、角色本体也还是旧皮肤色。
       但要按存档里的角色取当前语言/皮肤下的配色，不能拿 S.char：
       玩家在角色页换人后点「继续上一局」，属性/弹道仍来自存档角色，
       若把名字和颜色改成新选角色，就会出现“界面是工兵、数值是先锋”。 */
    var _chKey = (typeof pp.char === 'string' && CHARS[pp.char]) ? pp.char
               : ((typeof S.char === 'string' && CHARS[S.char]) ? S.char : 'vanguard');
    var _chRe = CHARS[_chKey];
    if (_chRe){
      pp.char = _chKey;
      pp.charName = _chRe.name;
      pp.color = _chRe.color;
    }
    G.player = pp;
    /* 相机从新局原点开始会先把镜头从错误位置拉回玩家，续局落地应直接对准存档坐标 */
    G.cam.x = pp.x; G.cam.y = pp.y;
  }
  var cg = cpObj(cp.guard);
  if (cg){
    var gss = cpObj(cg.ss) || {};
    G.guard = {
      x: cpNum(cg.x, G.player.x + 34, -1e5, 1e5),
      y: cpNum(cg.y, G.player.y - 40, -1e5, 1e5),
      hpMax: cpNum(cg.hpMax, 140, 1, 1e6),
      hp: cpNum(cg.hp, 140, 1, 1e6),
      r: cpNum(cg.r, 22, 4, 200),
      t: cpNum(cg.t, 0, 0, 1e4),
      hurt: 0,
      ss: {w: cpNum(gss.w, 30, 1, 2000), lv: cpNum(gss.lv, 30, 1, 999), fb: cpBool(gss.fb,false)}
    };
    if (G.guard.hp > G.guard.hpMax) G.guard.hp = G.guard.hpMax;
  }
  if (G.player.level >= LEVEL_CAP){ G.player.level = LEVEL_CAP; G.player.exp = 0; G.player.expNext = 1; }
  /* 这四个是"id → 次数/标记"的字典，被写坏成数组或字符串时直接当对象用会在严格模式下抛 TypeError */
  G.stacks = cpObj(cp.stacks) || {}; G.evoDone = cpObj(cp.evoDone) || {};
  G.school = cpObj(cp.school) || {}; G.schoolDone = cpObj(cp.schoolDone) || {};
  /* 层数/学派次数必须是数字：手改成 "2" 后 chooseUpgrade 的 +1 会变成字符串拼接，
     下一级再拿它和 max/进化门槛比较就可能永久卡在错误层数 */
  /* 强化层数只认 UPG 里真实存在的 id，并按该卡自己的 max 夹紧：
     损坏续局/手改档写进来的幽灵 id 会占构筑面板，超过 max 的层数还能提前满足进化条件。 */
  (function(){
    var _upgOk = {};
    for (var _ui0=0; _ui0<UPG.length; _ui0++) _upgOk[UPG[_ui0].id] = UPG[_ui0].max;
    for (var stk in G.stacks){
      if (_upgOk[stk] === undefined){ delete G.stacks[stk]; continue; }
      var stv = cpNum(G.stacks[stk], 0, 0, 99);
      /* max:0 表示“无上限”（战场急救），不能当成 0 层上限把读档层数直接抹成 0 */
      var _capU = _upgOk[stk] > 0 ? _upgOk[stk] : 99;
      if (stv > 0) G.stacks[stk] = Math.min(_capU, Math.round(stv)); else delete G.stacks[stk];
    }
    var _evoOk = {}, _schOk = {};
    for (var _ei0=0; _ei0<EVO.length; _ei0++) _evoOk[EVO[_ei0].id] = 1;
    for (var _si0 in SCHOOLS) _schOk[_si0] = 1;
    for (var edk in G.evoDone){ if (!_evoOk[edk]) delete G.evoDone[edk]; else G.evoDone[edk] = cpBool(G.evoDone[edk], false); }
    for (var sdk in G.schoolDone){ if (!_schOk[sdk]) delete G.schoolDone[sdk]; else G.schoolDone[sdk] = cpBool(G.schoolDone[sdk], false); }
  })();
  for (var sck in G.school){
    var scv = cpNum(G.school[sck], 0, 0, 99);
    if (scv > 0) G.school[sck] = Math.round(scv); else delete G.school[sck];
  }
  /* 旧档/坏档里商店买过的冲击、灼烧、穿甲可能没有写入 stacks：
     以实际等级补回层数，否则卡池会继续发同一张卡，把冲击/穿透顶过 4/8 上限。 */
  if (G.player){
    G.stacks.shock = Math.max(G.stacks.shock || 0, Math.min(4, G.player.shock || 0));
    G.stacks.aura  = Math.max(G.stacks.aura  || 0, Math.min(4, G.player.aura  || 0));
    G.stacks.pierce = Math.max(G.stacks.pierce || 0, Math.min(5, G.player.pierce || 0));
    G.stacks.luck = Math.max(G.stacks.luck || 0, Math.min(4, Math.round((G.player.luck || 0) / 0.06)));
    if (G.stacks.shock) G.stacks.shock = Math.min(4, G.stacks.shock);
    if (G.stacks.aura) G.stacks.aura = Math.min(4, G.stacks.aura);
    if (G.stacks.pierce) G.stacks.pierce = Math.min(5, G.stacks.pierce);
    if (G.stacks.luck) G.stacks.luck = Math.min(4, G.stacks.luck);
  }
  G.mods = (Array.isArray(cp.mods) ? cp.mods : []).map(function(m){
    /* 存档里的 mods 可能被写坏（null / 字符串 / 不存在的 id）：这里读 m.st 会直接抛，
       而整段在一个 try 里，抛出去等于整局异变信息全丢 */
    if (!m || typeof m !== 'object' || typeof m.id !== 'string') return null;
    var known = false;
    for (var mz=0; mz<MODS.length; mz++) if (MODS[mz].id === m.id){ known = true; break; }
    if (!known) return null;
    var st = cpObj(m.st) || {};
    /* 必须在 ensureModSt 之前删 _ok：旧存档/手改档带着 _ok:true 时，
       校验函数会以为字段已验证而直接跳过，缺的乘数会被 endModifiers 除成 Infinity/NaN */
    if (st && st._ok !== undefined) delete st._ok;
    ensureModSt(st);
    if (st._ok) delete st._ok;   /* 校验标记不进运行时，下次存档重新写一次 */
    return {id:m.id, name:(typeof m.name === 'string' ? m.name : ''), tip:(typeof m.tip === 'string' ? m.tip : ''), st:st};
  }).filter(Boolean);
  G.escortT = 0; G.meteorT2 = 0;
  G.modState = {};
  refreshModFlags();   /* 读档恢复的异变也要立刻反映到预算标志 */
  /* waveStart 会按 G.player 的坐标与等级刷本波内容（首领预警、悬赏、守关等）。
     续局时 player 的完整恢复在 waveStart 之后，若不先把这三项接回来，
     这些实体就会围绕新局原点生成、敌人血量也按 Lv1 算。普通怪稍后会被 mobs 快照替换，
     但首领预警/悬赏/守关/双生不会被替换，位置与强度会明显错位。 */
  var cpPlPre = cpObj(cp.player);
  if (cpPlPre){
    G.player.x = cpNum(cpPlPre.x, G.player.x, -1e5, 1e5);
    G.player.y = cpNum(cpPlPre.y, G.player.y, -1e5, 1e5);
    G.player.level = Math.floor(cpNum(cpPlPre.level, 1, 1, LEVEL_CAP));
    G.cam.x = G.player.x; G.cam.y = G.player.y;
  }
  /* waveStart 会在下面 cp.shop 恢复之前执行：停商店的续局必须先让 _resumeShop 生效，
     否则它会先按补给波刷一遍本波内容，closeShop 再刷一遍，怪/首领/悬赏全部翻倍。 */
  G._resumeShop = false;
  /* 补给波关店后的快照（shopDoneWave 已记到本波、且带 mobs 快照）说明本波内容
     已经生成过一次。旧逻辑只跳过“重新开店”，仍会再跑 spawnWaveContent/waveExtras，
     新刷出的悬赏/特殊实体要等后面 mobs 过滤才清掉，遇到快照缺失就会白赚一只。
     这里把“已生成内容”也标记出来，交给 waveStart 一次跳过。 */
  G._resumeShopDone = !!(Array.isArray(cp.mobs) &&
    cpNum(cp.shopDoneWave, 0, 0, 2000) === cpNum(cp.wave, 1, 1, 2000) &&
    cpNum(cp.shopDoneWave, 0, 0, 2000) > 0);
  var cpShopEarly = cpObj(cp.shop);
  if (cpShopEarly && Array.isArray(cpShopEarly.list) && cpShopEarly.list.length){
    for (var cse=0; cse<cpShopEarly.list.length; cse++){
      var cseIt = cpObj(cpShopEarly.list[cse]);
      if (!cseIt || typeof cseIt.id !== 'string') continue;
      for (var csp=0; csp<SHOP_POOL.length; csp++){
        if (SHOP_POOL[csp].id === cseIt.id){ G._resumeShop = true; break; }
      }
      if (G._resumeShop) break;
    }
  }
  G.resuming = true;
  waveStart();
  /* 悬赏续局：waveStart 在快照里 bountyWave 为 0 时会重掷一只新的，先把新掷的清掉，
     再按存档原坐标/血量接回旧悬赏；否则刷新就是免费重抽悬赏。 */
  var cpbounty = cpObj(cp.bounty);
  if (cpbounty && typeof cpbounty.type === 'string' && EDEF[cpbounty.type]){
    G.enemies = G.enemies.filter(function(e){ return !(e && e.bounty); });
    G.bountyRef = null;
    cpbounty.dead = false; cpbounty.training = false;
    cpbounty.boss = false; cpbounty.mini = false; cpbounty.gate = false;
    cpbounty.bounty = true; cpbounty.elite = true; cpbounty.shoot = false; cpbounty.shootT = 0;
    cpbounty.x = cpNum(cpbounty.x, G.player.x, -1e5, 1e5);
    cpbounty.y = cpNum(cpbounty.y, G.player.y, -1e5, 1e5);
    cpbounty.r = cpNum(cpbounty.r, 18, 2, 400);
    cpbounty.hp = cpNum(cpbounty.hp, 1, 1, 1e12);
    cpbounty.hpMax = cpNum(cpbounty.hpMax, cpbounty.hp, 1, 1e12);
    if (cpbounty.hp > cpbounty.hpMax) cpbounty.hp = cpbounty.hpMax;
    cpbounty.spd = cpNum(cpbounty.spd, 40, 0, 1e4);
    cpbounty._baseSpd = cpNum(cpbounty._baseSpd, cpbounty.spd, 0, 1e4);
    cpbounty.dmg = cpNum(cpbounty.dmg, 1, 0, 1e6);
    cpbounty._waveDmgMul = cpNum(cpbounty._waveDmgMul, 1, 1, 10);
    cpbounty._waveHpMul = cpNum(cpbounty._waveHpMul, 1, 0.1, 10);
    cpbounty.xp = cpNum(cpbounty.xp, 8, 0, 1e6);
    /* 悬赏本体颜色跟当前皮肤走：存档里存的是存档当时的 EDEF.col，
       换肤后继续上一局会留下旧皮肤色 */
    cpbounty.col = EDEF[cpbounty.type].col;
    cpbounty.timer = cpNum(cpbounty.timer, 0, 0, 1e6);
    cpbounty.tcd = cpNum(cpbounty.tcd, 0, 0, 1e6);
    cpbounty.hurt = cpNum(cpbounty.hurt, 0, 0, 1e6);
    cpbounty.rot = cpNum(cpbounty.rot, 0, -1e6, 1e6);
    G.enemies.push(cpbounty);
    G.bountyRef = cpbounty;
    G.bountyWave = G.wave;   /* 已有一只悬赏在场，本波不能再生成第二只 */
    G.bountyPending = 0;
  }
  /* 首领战续局：waveStart 只会重新挂 3 秒预警，必须把存档里的首领本体和预警接回来。
     否则刷新页面等于白重置一次满血首领。 */
  var cpb = cpObj(cp.boss);
  var cpw0 = cpObj(cp.bossWarn);
  if (cpb && typeof cpb.key === 'string' && G.bossWaveDone !== G.wave){
    var rbdef = null;
    for (var rbk=0; rbk<BDEF.length; rbk++){ if (BDEF[rbk].key === cpb.key){ rbdef = BDEF[rbk]; break; } }
    if (rbdef){
      /* 存档里有预警就由下面按 cp.bossWarn 统一重建；如果没有预警，只有
         “waveStart 刚挂的预警和 cpb 是同一只首领”时才清掉它（本体已在场，别重复）。
         旧首领跨波还活着时 cp.bossWarn 可能为空，这时新首领的预警必须保留，
         否则换波开场存档会让本该来的新首领整只消失。 */
      if ((cpw0 && typeof cpw0.key === 'string') || (G.bossWarn && G.bossWarn.def && G.bossWarn.def.key === cpb.key)) G.bossWarn = null;
      var rbe = {
        type:'boss', x:cpNum(cpb.x, 0, -1e5, 1e5), y:cpNum(cpb.y, 0, -1e5, 1e5),
        r:cpNum(cpb.r, rbdef.r, 8, 200), hp:cpNum(cpb.hp, 1, 1, 1e12),
        hpMax:cpNum(cpb.hpMax, 1, 1, 1e12), spd:cpNum(cpb.spd, rbdef.spd, 0, 1000),
        dmg:cpNum(cpb.dmg, rbdef.dmg, 0, 1000), col:rbdef.col, xp:20,
        rot:cpNum(cpb.rot, 0, -1e4, 1e4), tcd:cpNum(cpb.tcd, 0, 0, 100),
        timer:cpNum(cpb.timer, 1.2, 0, 100), hurt:cpNum(cpb.hurt, 0, 0, 10),
        dead:false, boss:true, shoot:true, bossDef:rbdef,
        phase:cpNum(cpb.phase, 1, 1, 3), haste:cpNum(cpb.haste, 1, 0.1, 10),
        introT:cpNum(cpb.introT, 0, 0, 10), dashT:cpNum(cpb.dashT, 0, 0, 100),
        dashVX:cpNum(cpb.dashVX, 0, -1e4, 1e4), dashVY:cpNum(cpb.dashVY, 0, -1e4, 1e4),
        dashWind:cpNum(cpb.dashWind, 0, 0, 10), dashAX:cpNum(cpb.dashAX, 0, -1, 1), dashAY:cpNum(cpb.dashAY, 0, -1, 1),
        wpAng:cpNum(cpb.wpAng, 0, -1e4, 1e4), wpR:cpNum(cpb.wpR, 0, 0, 100),
        uid:cpNum(cpb.uid, 0, 0, 1e9)
      };
      if (rbe.hp > rbe.hpMax) rbe.hp = rbe.hpMax;
      /* 旧档没有弱点字段：补齐，否则续局的首领永远没有可打击的亮斑 */
      if (!(rbe.wpR > 0)) rbe.wpR = rbe.r * 0.38;
      rbe._baseSpd = cpNum(cpb.baseSpd, rbe.spd, 0, 1000);
      /* 本波伤害/急速倍率也要接回：否则存档里的首领在换波时剥不掉 bossrage，
         或者续局后 stage 急速与 bossrage 的叠加关系丢失 */
      rbe._waveDmgMul = cpNum(cpb.waveDmgMul, 1, 1, 10);
      rbe._waveHpMul = cpNum(cpb.waveHpMul, 1, 0.1, 10);
      rbe._waveHasteMul = cpNum(cpb.waveHasteMul, 1, 0.1, 2);
      rbe._baseHaste = cpNum(cpb.baseHaste, rbe.haste / rbe._waveHasteMul, 0.1, 10);
      G.enemies.push(rbe); G.boss = rbe; G.bossDef = rbdef;
    }
  }
  /* 其余跨波存活的首领：G.boss 只存了一个，这里把额外首领接回来。
     如果当前主首领已死（G.boss 为空），把第一只额外首领提为 G.boss，HUD 才有血条。 */
  var cpxb = Array.isArray(cp.extraBosses) ? cp.extraBosses : null;
  if (cpxb){
    for (var xbi=0; xbi<cpxb.length && xbi<4; xbi++){
      var xb = cpObj(cpxb[xbi]);
      if (!xb || !xb.bossDef || typeof xb.bossDef.key !== 'string') continue;
      var xbdef = null;
      for (var xbk=0; xbk<BDEF.length; xbk++){ if (BDEF[xbk].key === xb.bossDef.key){ xbdef = BDEF[xbk]; break; } }
      if (!xbdef) continue;
      /* 存档里的 bossDef 是完整对象（可能还是切换语言前的名字），按 key 换上当前 BDEF，
         否则额外首领提为主首领后 HUD 会显示另一种语言的名字；col 也必须跟着当前 BDEF 刷新，
         不然换肤后继续上一局，这只额外首领仍是旧皮肤色。 */
      xb.bossDef = xbdef;
      xb.col = xbdef.col;
      if (G.enemies.indexOf(xb) >= 0) continue;
      xb.dead = false; xb.boss = true; xb.mini = false; xb.gate = false; xb.bounty = false; xb.training = false;
      xb.x = cpNum(xb.x, G.player.x, -1e5, 1e5); xb.y = cpNum(xb.y, G.player.y, -1e5, 1e5);
      xb.r = cpNum(xb.r, xb.bossDef.r || 30, 8, 300); xb.hp = cpNum(xb.hp, 1, 1, 1e12);
      xb.hpMax = cpNum(xb.hpMax, xb.hp, 1, 1e12); if (xb.hp > xb.hpMax) xb.hp = xb.hpMax;
      xb.spd = cpNum(xb.spd, xb.bossDef.spd || 40, 0, 1000);
      xb._baseSpd = cpNum(xb._baseSpd, xb.spd, 0, 1000);
      xb._spdMod = cpNum(xb._spdMod, 1, 0.1, 10);
      xb._waveDmgMul = cpNum(xb._waveDmgMul, 1, 1, 10);
      xb._waveHpMul = cpNum(xb._waveHpMul, 1, 0.1, 10);
      xb._waveHasteMul = cpNum(xb._waveHasteMul, 1, 0.1, 2);
      xb.dmg = cpNum(xb.dmg, xb.bossDef.dmg || 10, 0, 1000);
      xb.xp = cpNum(xb.xp, 20, 0, 1e6); xb.rot = cpNum(xb.rot, 0, -1e4, 1e4);
      xb.tcd = cpNum(xb.tcd, 0, 0, 100); xb.timer = cpNum(xb.timer, 1.2, 0, 100);
      xb.hurt = cpNum(xb.hurt, 0, 0, 10); xb.phase = cpNum(xb.phase, 1, 1, 3);
      xb.haste = cpNum(xb.haste, 1, 0.1, 10); xb.introT = cpNum(xb.introT, 0, 0, 10);
      xb._baseHaste = cpNum(xb._baseHaste, xb.haste / xb._waveHasteMul, 0.1, 10);
      xb.dashT = cpNum(xb.dashT, 0, 0, 100); xb.dashVX = cpNum(xb.dashVX, 0, -1e4, 1e4);
      xb.dashVY = cpNum(xb.dashVY, 0, -1e4, 1e4);
      xb.dashWind = cpNum(xb.dashWind, 0, 0, 10); xb.dashAX = cpNum(xb.dashAX, 0, -1, 1); xb.dashAY = cpNum(xb.dashAY, 0, -1, 1);
      xb.uid = cpNum(xb.uid, 0, 0, 1e9);
      G.enemies.push(xb);
      if (!G.boss){ G.boss = xb; G.bossDef = xb.bossDef; }
    }
  }
  /* 双生小首领：独立于主首领，按存档恢复，避免刷新后双生战直接少两只。
     waveStart 在 resuming 时也会按异变重放 spawnTwinBosses，先清掉它新刷的那一对，
     否则刷新一次会从 2 只变成 4 只。只有存档里带 minis 字段（v131+）才清，兼容旧档。 */
  var cpminis = Array.isArray(cp.minis) ? cp.minis : [];
  /* 换波开场存档发生在 twin 生成之前：这时 cp.minis 为空并不代表本波没有双生，
     保留 waveStart 刚生成的双生小首领，不能拿空快照把整对清掉。 */
  if (Array.isArray(cp.minis) && G.resuming && !cpBool(cp.mobsPreSpawn,false)){
    G.enemies = G.enemies.filter(function(e){ return !(e && e.mini); });
  }
  for (var cmi=0; cmi<cpminis.length; cmi++){
    var cm0 = cpObj(cpminis[cmi]);
    if (!cm0 || typeof cm0.key !== 'string') continue;
    var cmdef = null;
    for (var cmk=0; cmk<BDEF.length; cmk++){ if (BDEF[cmk].key === cm0.key){ cmdef = BDEF[cmk]; break; } }
    if (!cmdef) continue;
    var cmini = {
      type:'elite', x:cpNum(cm0.x, 0, -1e5, 1e5), y:cpNum(cm0.y, 0, -1e5, 1e5),
      r:cpNum(cm0.r, cmdef.r*0.8, 8, 200), hp:cpNum(cm0.hp, 1, 1, 1e12),
      hpMax:cpNum(cm0.hpMax, 1, 1, 1e12), spd:cpNum(cm0.spd, cmdef.spd, 0, 1000),
      dmg:cpNum(cm0.dmg, cmdef.dmg, 0, 1000), col:cmdef.col, xp:14,
      rot:cpNum(cm0.rot, 0, -1e4, 1e4), tcd:cpNum(cm0.tcd, 0, 0, 100),
      timer:cpNum(cm0.timer, 1.6, 0, 100), hurt:cpNum(cm0.hurt, 0, 0, 10),
      shootT:cpNum(cm0.shootT, 1.6, 0.2, 100), dead:false, boss:false, elite:true, mini:true,
      shoot:true, bossDef:cmdef
    };
    cmini._baseSpd = cpNum(cm0.baseSpd, cmini.spd, 0, 1000);
    cmini._waveDmgMul = cpNum(cm0.waveDmgMul, 1, 1, 10);
    cmini._waveHpMul = cpNum(cm0.waveHpMul, 1, 0.1, 10);
    G.enemies.push(cmini);
  }
  var cpw = cpw0;
  if (cpw && typeof cpw.key === 'string' && G.bossWaveDone !== G.wave){
    var wbdef = null;
    for (var wbk=0; wbk<BDEF.length; wbk++){ if (BDEF[wbk].key === cpw.key){ wbdef = BDEF[wbk]; break; } }
    /* 旧首领本体还在、且新预警就是另一只首领时，两者都恢复；
       同一只则跳过，避免同一首领被本体+预警各生成一次 */
    var cpwUid = cpNum(cpw.uid, 0, 0, 1e9), cpbUid = cpNum(cpb && cpb.uid, 0, 0, 1e9);
    /* 新档带 uid：只有同一只首领才跳过；旧档没有 uid 时退回按 key 比较，保持兼容。 */
    if (wbdef && (!cpb || cpw.key !== cpb.key || (cpwUid && cpbUid && cpwUid !== cpbUid))){
      G.bossWarn = {
        t:cpNum(cpw.t, 3, 0, 3), def:wbdef,
        ang:cpNum(cpw.ang, 0, -10, 10), rad:cpNum(cpw.rad, 600, 0, 1e5), k:cpNum(cpw.k, 1, 0.01, 1e6),
        uid:cpNum(cpw.uid, 0, 0, 1e9)
      };
    }
  }
  /* waveStart 不知道存档里本波首领已经打完，会按 bossWaveDone=0 重新挂一次预警；
     如果这里按存档 bossWaveDone===wave 却不清理，续局 3 秒后会白刷一只已领过奖励的首领。 */
  if (G.bossWaveDone === G.wave) G.bossWarn = null;
  /* 首领登场卡只活 0.9 秒，暂停时会照常显示；读档不恢复就会直接跳过这段提示。
     key 必须能对上当前 BDEF，名字按当前语言重建，换语言续局也不会闪回旧文案。 */
  var cpbi = cpObj(cp.bossIntro);
  if (cpbi && typeof cpbi.key === 'string'){
    var bidef = null;
    for (var bdki=0; bdki<BDEF.length; bdki++){ if (BDEF[bdki].key === cpbi.key){ bidef = BDEF[bdki]; break; } }
    var biT = cpNum(cpbi.t, 0, 0, 10);
    if (bidef && biT > 0){
      G.bossIntro = {
        name: EN_LANG ? (enName('bdef', bidef.key) || bidef.name) : bidef.name,
        key: bidef.key, t: biT,
        max: Math.max(biT, cpNum(cpbi.max, 0.9, 0, 10))
      };
    }
  }
  G.slowmo = cpNum(cp.slowmo, 0, 0, 2);
  G.hitstop = cpNum(cp.hitstop, 0, 0, 1);
  /* 读档保留本波异变：waveStart 的 endModifiers 会整体撤掉异变，撒手会让战力掉回基线、守点/毒圈/猎手消失。这里按存档值重放并重建实体。 */
  var rmods = Array.isArray(cp.mods) ? cp.mods : [];
  if (rmods.length){
    /* 关键：续局的玩家属性已经是“异变生效后”的终值（存档直接存了 player）。
       这里如果为了恢复 HUD 再调 applyModifier，会把 storm/gravity/pact 等属性再乘一遍，
       读档后射速、血量、易伤全翻倍。所以只重建 G.mods 与 st，不重放属性；
       毒圈/猎手/守点的实体由下面的 cp.fx 精确接回。 */
    G.mods = [];
    for (var rmi=0; rmi<rmods.length; rmi++){
      var rm0 = rmods[rmi];
      /* 存档里的 mods 可能被写坏（null / 字符串 / 不存在的 id）：直接读 .id 就会抛 */
      if (!rm0 || typeof rm0 !== 'object' || typeof rm0.id !== 'string') continue;
      var rdef = null;
      for (var rmk=0; rmk<MODS.length; rmk++){ if (MODS[rmk].id === rm0.id){ rdef = MODS[rmk]; break; } }
      if (!rdef) continue;
      var rst = cpObj(rm0.st) || {};
      /* 这里还有第二遍 mods 重建（前面那次之后又执行了一次），同样必须先删 _ok 再校验；
         只修第一遍会被这一遍覆盖掉，手改档仍能让 st 缺乘数并在换波时除出 NaN。 */
      if (rst._ok !== undefined) delete rst._ok;
      ensureModSt(rst);
      if (rst._ok) delete rst._ok;
      /* reso 的系别是枚举字符串，必须保证存在，否则同系权重/保底会读到 undefined */
      if (rdef.id === 'reso' && (typeof rst.school !== 'string' || !SCHOOLS[rst.school])) rst.school = 'ball';
      G.mods.push({id:rdef.id, name:rdef.name, tip:rdef.tip, st:rst});
    }
    G.modState = {};
    G.modCache = null;
    G._mnC = null; G._wmC = null;
    refreshModFlags();
  }
  G.resuming = false;
  G.waveT = cpNum(cp.waveT, 0, 0, Math.max(0, G.waveLen - 1));
  /* 重抽次数、毒圈/猎手/守点：读档要精确回到存档那一刻，否则刷新页面就能把毒圈缩回满、
     能白捡 2 次重抽。活动区半径 G.half 已在 waveStart 前恢复（刷怪范围要用它），这里不再重复赋值。 */
  G.rerolls = cpNum(cp.rerolls, G.rerolls, 0, 2 + (G.rerollExtra || 0));
  var cfx = cpObj(cp.fx);
  if (cfx){
    var cz2 = cpObj(cfx.zone);
    if (cz2){
      /* v133 改成“不重放 applyModifier”后，G.zone 不会再被创建；这里必须先用存档字段
         把实体重建出来，否则刷新一下毒圈就消失，G.mods 还显示着“收缩毒圈”。 */
      if (!G.zone){
        var zr0 = cpNum(cz2.r0, cpNum(cz2.r, 900, 60, 1e5), 60, 1e5);
        G.zone = {x:cpNum(cz2.x, G.player.x, -1e5, 1e5), y:cpNum(cz2.y, G.player.y, -1e5, 1e5),
                  r:zr0, r0:zr0, min:Math.min(210, Math.min(VW,VH)*0.3), t:0, speed:1};
      }
      G.zone.x = cpNum(cz2.x, G.zone.x, -1e5, 1e5); G.zone.y = cpNum(cz2.y, G.zone.y, -1e5, 1e5);
      G.zone.r = cpNum(cz2.r, G.zone.r, 60, 1e5); G.zone.r0 = cpNum(cz2.r0, G.zone.r0, 60, 1e5);
      G.zone.t = cpNum(cz2.t, G.zone.t, 0, 1e4); G.zone.speed = cpNum(cz2.speed, G.zone.speed, 0.1, 10);
    } else if (!cz2) G.zone = null;
    var ch2 = cpObj(cfx.hunter);
    if (ch2){
      if (!G.hunter) G.hunter = {x:cpNum(ch2.x, G.player.x, -1e5, 1e5), y:cpNum(ch2.y, G.player.y, -1e5, 1e5), r:22, spd:205, tcd:0, grow:0};
      G.hunter.x = cpNum(ch2.x, G.hunter.x, -1e5, 1e5); G.hunter.y = cpNum(ch2.y, G.hunter.y, -1e5, 1e5);
      G.hunter.tcd = cpNum(ch2.tcd, G.hunter.tcd, 0, 1e4); G.hunter.grow = cpNum(ch2.grow, G.hunter.grow, 0, 1e4);
    } else if (!ch2) G.hunter = null;
    var cho2 = cpObj(cfx.hold);
    if (cho2){
      if (!G.hold){
        G.hold = {x:cpNum(cho2.x, G.player.x, -1e5, 1e5), y:cpNum(cho2.y, G.player.y, -1e5, 1e5),
                  r:cpNum(cho2.r, Math.min(165, Math.min(VW,VH)*0.34), 40, 1000), out:0, warn:0, done:false};
      }
      G.hold.x = cpNum(cho2.x, G.hold.x, -1e5, 1e5); G.hold.y = cpNum(cho2.y, G.hold.y, -1e5, 1e5);
      G.hold.r = cpNum(cho2.r, G.hold.r, 40, 1000); G.hold.out = cpNum(cho2.out, G.hold.out, 0, 1e4);
      G.hold.warn = cpNum(cho2.warn, G.hold.warn, 0, 1e4); G.hold.done = cpBool(cho2.done,false);
    }
    else if (!cho2) G.hold = null;
  }
  /* 老存档没有 cp.fx / cp.fx 字段为空，但 G.mods 里有 zone/hunter/hold：
     按默认位置补建实体，避免旧档刷新后异变只剩一个名字。 */
  if (!G.practice){
    for (var rmi=0; rmi<G.mods.length; rmi++){
      var rmod = G.mods[rmi];
      if (rmod.id === 'zone' && !G.zone){
        var zr1 = Math.min(1600, Math.min(VW,VH)*0.72);
        G.zone = {x:G.player.x, y:G.player.y, r:zr1, r0:zr1, min:Math.min(210, Math.min(VW,VH)*0.3), t:0, speed:1};
      }
      if (rmod.id === 'hunter' && !G.hunter){
        var ha2 = Math.random()*6.28;
        G.hunter = {x:G.player.x+Math.cos(ha2)*700, y:G.player.y+Math.sin(ha2)*700, r:22, spd:205, tcd:0, grow:0};
      }
      if (rmod.id === 'hold' && !G.hold){
        G.hold = {x:G.player.x, y:G.player.y, r:Math.min(165, Math.min(VW,VH)*0.34), out:0, warn:0, done:false};
      }
    }
  }
  /* 前面的 waveStart 与异变重放会顺手治一次血（waveStart 的波次治疗），
     读档应当是"精确回到存档那一刻"，所以最后再把生命拉回存档值 */
  var _cph = cpNum(cpPlayer && cpPlayer.hp, -1, -1, 1e12);
  if (cpPlayer && _cph >= 0){
    var rhp = Math.min(G.player.hpMax, Math.max(1, _cph));
    if (G.player.hp > rhp) G.player.hp = rhp;
  }
  /* 动态压力导演的 lastHp 是 newGame 里按满血初始化的；续局把玩家生命拉回存档值后，
     如果不同步 lastHp，第一次 tenTick 会把“读档时缺的那部分血”当成 0.016 秒内掉的血，
     harm 瞬间打满，读档后前 7 秒难度被错误地压到最低。直接对齐当前生命即可。 */
  if (G.ten) G.ten.lastHp = G.player.hp;
  /* 本波治疗额度必须在 waveStart 之后恢复：waveStart 每波都会把额度清零，
     早于它赋值等于白写（读档后又能蹭一次满额回血） */
  G.waveHeal = cpNum(cp.waveHeal, 0, 0, 1e12);
  /* waveStart 会把本波累计清零；这里补回存档值，保证无伤支线与本波统计不被刷新重置 */
  G.wdmg = cpNum(cp.wdmg, 0, 0, 1e12);
  G.wtaken = cpNum(cp.wtaken, 0, 0, 1e12);
  G.wk0 = cpNum(cp.wk0, G.kills, 0, 1e9);
  G.dpsPrev = cpNum(cp.dpsPrev, 0, 0, 1e12);
  G.dpsW = cpNum(cp.dpsW, 0, 0, 1e6);
  /* 峰值 DPS 是结算页「构筑速览」的一项：不入档的话，刷新后续局会显示“无峰值”，
     之前打出的最高输出被静默吞掉。 */
  G.dpsPeak = cpNum(cp.dpsPeak, 0, 0, 1e12);
  /* 续局重建的守关塔要接回存档的剩余时间与血量，否则刷一次页面就白赚 50 秒 */
  if (G.gateDoneWave === G.wave) G.gate = null;
  /* 旧版/边界情况：存档里有激活中的守关塔，但 waveStart 没有在本次波次重新生成它
     （例如塔来自上一波的 pending 补刷），这里按存档剩余时间和血量补建，避免刷新直接丢掉守关。 */
  var cpg = cpObj(cp.gate);
  if (cpg && G.gateDoneWave !== G.wave){
    if (!G.gate){ try{ spawnGate(); }catch(e){} }
    if (G.gate){
      /* t=0 也是真实状态（塔刚好超时/将超时）：不能过滤 0。
         cpNum 同时兜住字符串/NaN，否则 Math.min 会把塔的倒计时写成 NaN。 */
      G.gate.t = cpNum(cpg.t, G.gate.max, 0, G.gate.max);
      if (G.gate.e){
        G.gate.e.hp = cpNum(cpg.hp, G.gate.e.hpMax, 1, G.gate.e.hpMax);
        /* 守关塔是站桩实体：旧档只存了血量/倒计时，刷新后 spawnGate 会在玩家附近随机重生成一座，
           位置一换等于白送一段安全距离。这里把存档里的坐标接回来（旧档没有 x/y 时保持新生成点）。 */
        G.gate.e.x = cpNum(cpg.x, G.gate.e.x, -1e5, 1e5);
        G.gate.e.y = cpNum(cpg.y, G.gate.e.y, -1e5, 1e5);
      }
    }
  }
  /* 普通怪快照：waveStart 会重刷本波若干小怪，先把刚生成的普通怪撤掉，再按存档
     原坐标/血量接回。只有新档带 mobs 字段才做替换，旧档继续走原来的重刷逻辑。
     waveT===0 且快照为空是“换波开场那一帧”的存档，此时本波小怪本来就还没生成，
     不能把 waveStart 刚生成的几只又撤掉。 */
  var cpmobs = Array.isArray(cp.mobs) ? cp.mobs : null;
  if (cpmobs){
    /* 悬赏也要留下：waveStart 刚刷的悬赏如果被快照替换掉，G.bountyRef 会指向
       一个不在数组里的实体，本波悬赏再也打不到、也不会补刷。 */
    /* 只要不是换波开场存档，快照就代表“存档那一刻场上的普通怪”：
       快照为空说明当时确实清场了，不能把 waveStart 重刷出来的小怪留下，否则刷新等于白刷一波。 */
    if (!cpBool(cp.mobsPreSpawn,false)){
      G.enemies = G.enemies.filter(function(e){ return e && (e.boss || e.mini || e.gate || e.bounty); });
    }
    for (var cmi2=0; cmi2<cpmobs.length && cmi2<400; cmi2++){
      var cmob = cpObj(cpmobs[cmi2]);
      if (!cmob || typeof cmob.type !== 'string' || !EDEF[cmob.type]) continue;
      if (cmob.boss || cmob.mini || cmob.gate || cmob.bounty) continue;
      cmob.dead = false; cmob.training = false; cmob.mini = false; cmob.gate = false; cmob.boss = false;
      cmob.x = cpNum(cmob.x, G.player.x, -1e5, 1e5); cmob.y = cpNum(cmob.y, G.player.y, -1e5, 1e5);
      cmob.r = cpNum(cmob.r, 14, 2, 400); cmob.hp = cpNum(cmob.hp, 1, 1, 1e12);
      cmob.hpMax = cpNum(cmob.hpMax, cmob.hp, 1, 1e12);
      if (cmob.hp > cmob.hpMax) cmob.hp = cmob.hpMax;
      cmob.spd = cpNum(cmob.spd, 40, 0, 1e4); cmob.dmg = cpNum(cmob.dmg, 1, 0, 1e6);
      cmob._baseSpd = cpNum(cmob._baseSpd, cmob.spd, 0, 1e4);
      cmob._spdMod = cpNum(cmob._spdMod, 1, 1, 10);
      cmob._waveDmgMul = cpNum(cmob._waveDmgMul, 1, 1, 10);
      cmob._waveHpMul = cpNum(cmob._waveHpMul, 1, 0.1, 10);
      cmob.xp = cpNum(cmob.xp, 1, 0, 1e6); cmob.timer = cpNum(cmob.timer, 0, 0, 1e6);
      cmob.tcd = cpNum(cmob.tcd, 0, 0, 1e6); cmob.hurt = cpNum(cmob.hurt, 0, 0, 1e6);
      cmob.rot = cpNum(cmob.rot, 0, -1e6, 1e6);
      /* 普通/精英/重甲的 col 也要换成当前皮肤：存档里的颜色是存档当时烘焙的，
         换肤后继续上一局会把整屏旧配色接回来 */
      cmob.col = EDEF[cmob.type].col;
      cmob.shoot = cpBool(cmob.shoot,false) || !!(EDEF[cmob.type] && EDEF[cmob.type].shoot);
      if (cmob.shoot) cmob.shootT = cpNum(cmob.shootT, 0.8, 0.05, 1e4);
      cmob.elite = cpBool(cmob.elite,false); cmob.bounty = false;
      if (cmob.elite && !cmob.mini){
        if (ELITE_AFFIXES.indexOf(cmob.affix) < 0) cmob.affix = null;
        cmob.shieldHp = cpNum(cmob.shieldHp, 0, 0, 1e12);
        cmob.shieldMax = cpNum(cmob.shieldMax, cmob.shieldHp, 0, 1e12);
        cmob.regen = cpNum(cmob.regen, 0, 0, 1e9);
        /* 老档/半截档只存了词缀名没存数值：补回该词缀的基准量，
           否则续局后 护盾/再生 精英挂着词缀却完全没有效果 */
        if (cmob.affix === 'shield' && !(cmob.shieldMax > 0)){
          cmob.shieldHp = cmob.shieldMax = Math.max(1, cmob.hpMax * 0.26);
        }
        if (cmob.affix === 'regen' && !(cmob.regen > 0)) cmob.regen = Math.max(1, cmob.hpMax * 0.012);
      } else {
        cmob.affix = null; cmob.shieldHp = 0; cmob.regen = 0;
      }
      G.enemies.push(cmob);
    }
    GRID.map = null;
  }
  /* 地面经验晶体/补给：旧档没有这两个字段就保持 startRun 的空数组；
     新档按坐标与数值接回，避免刷新吞掉已打出的经验、磁铁和首领宝箱。 */
  var cpgems = Array.isArray(cp.gems) ? cp.gems : null;
  if (cpgems){
    G.gems = [];
    for (var cgi=0; cgi<cpgems.length && cgi<240; cgi++){
      var gem0 = cpObj(cpgems[cgi]);
      if (!gem0) continue;
      var gv0 = cpNum(gem0.v, 0, 0, 1e9);
      if (!(gv0 > 0)) continue;
      G.gems.push({
        x: cpNum(gem0.x, G.player.x, -1e5, 1e5),
        y: cpNum(gem0.y, G.player.y, -1e5, 1e5),
        v: gv0, pull: cpBool(gem0.pull,false),
        age: cpNum(gem0.age, 0, 0, 1e6)
      });
    }
  }
  var cppk = Array.isArray(cp.pickups) ? cp.pickups : null;
  if (cppk){
    G.pickups = [];
    for (var cpi=0; cpi<cppk.length && cpi<22; cpi++){
      var pk0 = cpObj(cppk[cpi]);
      if (!pk0) continue;
      if (pk0.type !== 'med' && pk0.type !== 'magnet' && pk0.type !== 'chest') continue;
      G.pickups.push({
        type: pk0.type,
        x: cpNum(pk0.x, G.player.x, -1e5, 1e5),
        y: cpNum(pk0.y, G.player.y, -1e5, 1e5),
        t: cpNum(pk0.t, 0, 0, 12)
      });
    }
  }
  /* 满级时清磁铁是临时标记，不进存档：如果玩家在满级升级弹窗/暂停瞬间刷新，
     checkpoint 里会留下磁铁，续局后标记丢失，磁铁就再也清不掉。续局按等级重新清一次。 */
  if (G.player.level >= LEVEL_CAP){
    G.maxPurged = true;
    G._purgeMag = true;
    flushPurgedMagnets();
  }
  /* 敌方弹幕/陨石/分裂队列接回：旧档没有这些字段就保持 waveStart 后的空数组。 */
  var cpeb = Array.isArray(cp.ebullets) ? cp.ebullets : null;
  if (cpeb){
    G.ebullets = [];
    for (var cbei=0; cbei<cpeb.length && cbei<260; cbei++){
      var eb0 = cpObj(cpeb[cbei]);
      if (!eb0) continue;
      var eblife = cpNum(eb0.life, 0, 0, 10);
      if (!(eblife > 0)) continue;
      G.ebullets.push({
        x: cpNum(eb0.x, G.player.x, -1e5, 1e5),
        y: cpNum(eb0.y, G.player.y, -1e5, 1e5),
        vx: cpNum(eb0.vx, 0, -1e4, 1e4),
        vy: cpNum(eb0.vy, 0, -1e4, 1e4),
        r: cpNum(eb0.r, 6, 1, 100),
        dmg: cpNum(eb0.dmg, 1, 0, 1e6),
        life: eblife, bk: typeof eb0.bk === 'string' ? eb0.bk : '', bp: cpNum(eb0.bp, 1, 1, 3)
      });
    }
  }
  var cpme = Array.isArray(cp.meteors) ? cp.meteors : null;
  if (cpme){
    G.meteors = [];
    for (var cmi3=0; cmi3<cpme.length && cmi3<24; cmi3++){
      var me0 = cpObj(cpme[cmi3]);
      if (!me0) continue;
      G.meteors.push({
        x: cpNum(me0.x, G.player.x, -1e5, 1e5),
        y: cpNum(me0.y, G.player.y, -1e5, 1e5),
        t: cpNum(me0.t, 0.75, -1, 10),
        r: cpNum(me0.r, 92, 10, 1000),
        hit: cpBool(me0.hit,false)
      });
    }
  }
  var cpsq = Array.isArray(cp.splitQ) ? cp.splitQ : null;
  if (cpsq){
    G.splitQ = [];
    for (var csqi=0; csqi<cpsq.length && csqi<120; csqi++){
      var sq0 = cpObj(cpsq[csqi]);
      if (!sq0) continue;
      G.splitQ.push({x:cpNum(sq0.x, G.player.x, -1e5, 1e5), y:cpNum(sq0.y, G.player.y, -1e5, 1e5),
        n:cpNum(sq0.n, 2, 1, 2)});
    }
  }
  G.spawnT = cpNum(cp.spawnT, G.spawnT, 0, 1e4);
  G.escortT = cpNum(cp.escortT, 0, 0, 1e4);
  G.meteorT2 = cpNum(cp.meteorT2, 0, 0, 1e4);
  /* 冲击波/灼烧光环的剩余冷却也接回：刷新后固定从满冷却开始，
     本来马上要触发的一轮会被凭空推迟；若存档里已归零，则会立刻连打一轮。 */
  G.shockT = cpNum(cp.shockT, G.shockT, 0, 100);
  G.auraT = cpNum(cp.auraT, G.auraT, 0, 100);
  G.expTotal = cpNum(cp.expTotal, 0, 0, 1e12);
  /* waveStart 在 resuming 里跳过了存档，这里把"钉回存档值后的状态"补存一次，
     否则内存与存档不一致，下次继续又会从旧血值算起 */
  if (cpBool(cp.needPick,false) && G.state === 'playing'){
    /* 有 pick 快照就原样恢复同一组三选一；只有旧档/坏档才重新发牌。
       否则刷新一次就换一组卡，等于无限免费重抽。 */
    var _cpPicks = Array.isArray(cp.picks) ? cp.picks : null;
    var _restoredPicks = [];
    if (_cpPicks){
      for (var _pi=0; _pi<_cpPicks.length && _pi<3; _pi++){
        var _pk0 = _cpPicks[_pi];
        if (!_pk0 || typeof _pk0 !== 'object' || typeof _pk0.id !== 'string') continue;
        if (_pk0.kind === 'evo'){
          for (var _pe=0; _pe<EVO.length; _pe++){
            if (EVO[_pe].id === _pk0.id){
              if (!G.evoDone[EVO[_pe].id]) _restoredPicks.push({kind:'evo', def:EVO[_pe]});
              break;
            }
          }
        } else if (_pk0.kind === 'upg'){
          for (var _pu=0; _pu<UPG.length; _pu++){
            var _pud = UPG[_pu];
            if (_pud.id !== _pk0.id) continue;
            /* 坏档/旧档快照可能存着已经满层的卡；恢复时先按当前实际等级过滤，
               否则选下去只会让层数超过 max 或给已经满层的属性继续加 */
            if (_pud.max > 0 && (G.stacks[_pud.id] || 0) >= _pud.max) break;
            if ((_pud.id === 'shock' || _pud.id === 'aura') && (G.player[_pud.id] || 0) >= _pud.max) break;
            if (_pud.id === 'pierce' && (G.player.pierce || 0) >= 8) break;
            if (_pud.id === 'luck' && (G.player.luck || 0) >= 0.24 - 1e-9) break;
            if (_pud.id === 'heal' && G.player.hp >= G.player.hpMax * 0.98) break;
            _restoredPicks.push({kind:'upg', def:_pud});
            break;
          }
        }
      }
    }
    /* 旧档/坏档快照可能只留下 1–2 张有效卡（另一张已满层、已进化或回血卡在当前
       血量下失效）。只恢复剩下的卡会让三选一变成“一选一”甚至“二选二”，
       玩家少拿强化；这里保持原卡顺序，再用当前卡池补满 3 张，且按 id 去重。 */
    if (_restoredPicks.length && _restoredPicks.length < 3){
      var _fillNames = [];
      for (var _fn=0; _fn<_restoredPicks.length; _fn++) _fillNames.push(_restoredPicks[_fn].def.name);
      var _fill = buildPicks(_fillNames);
      if (!_fill.length && S.set && S.set.lockUpg) _fill = buildPicks(_fillNames, true);
      for (var _fi=0; _fi<_fill.length && _restoredPicks.length<3; _fi++){
        var _fid = _fill[_fi].def.id, _fdup = false;
        for (var _fj=0; _fj<_restoredPicks.length; _fj++){
          if (_restoredPicks[_fj].def.id === _fid){ _fdup = true; break; }
        }
        if (!_fdup) _restoredPicks.push(_fill[_fi]);
      }
    }
    if (_restoredPicks.length){
      G.state = 'levelup';
      JOY.active = false; JOY.dx = 0; JOY.dy = 0;
      G.rerolls = cpNum(cp.rerolls, 2 + (G.rerollExtra || 0), 0, 2 + (G.rerollExtra || 0));
      renderPicks(_restoredPicks);
      showScreen('scrLevel');
    } else {
      try{ showUpgrade(); }catch(e){}
    }
  }
  /* 重抽次数是本级一次性资源：showUpgrade 每次发牌都会重置成 2，读档要把它压回存档值，
     否则选卡界面刷新一次就白捡 2 次重抽 */
  if (G.state === 'levelup') G.rerolls = cpNum(cp.rerolls, G.rerolls, 0, 2 + (G.rerollExtra || 0));
  /* 商店是这一波的一次性窗口：商品不入档，刷新页面就整组重掷，等于免费重刷还能只挑好货 */
  var csh = cpObj(cp.shop);
  if (csh && Array.isArray(csh.list) && csh.list.length){
    var reShop = [];
    for (var rsi=0; rsi<csh.list.length; rsi++){
      var rit = cpObj(csh.list[rsi]); if (!rit) continue;
      var rdef2 = null;
      for (var rsp=0; rsp<SHOP_POOL.length; rsp++){ if (SHOP_POOL[rsp].id === rit.id){ rdef2 = SHOP_POOL[rsp]; break; } }
      if (!rdef2) continue;
      /* 满层商品在旧货架上可能还挂着锁定；续局时不能再恢复成可报价商品，
         否则「全买」报价会把它算进去，实际 buyAll 却跳过它。锁定也一并清掉。 */
      if (shopMaxed(rdef2)){
        if (S.shopLock) delete S.shopLock[rit.id];
        continue;
      }
      /* v77：锁定标记必须一起还原。少了它，续局后买锁定商品不会写 shopSoldLk、也不会解锁，
         下一刷同一件又以未售上架，可以无限重复买 */
      reShop.push({def:rdef2, price:cpNum(rit.price, shopPrice(rdef2), 1, 1e6), sold:cpBool(rit.sold,false),
        locked: !!(S.shopLock && S.shopLock[rit.id])});
    }
    if (reShop.length){
      shopItems = reShop;
      shopOrder = [];
      for (var rso=0; rso<reShop.length; rso++) shopOrder.push(rso);
      shopWave = cpNum(csh.wave, G.wave, 1, 2000);
      /* 淬锋的解锁门槛按进店时手上的剑数冻结：不带档，续局后淬锋会消失 */
      G.shopSwordsAtOpen = cpNum(cp.shopSwords, G.swords || 0, 0, 9);
      G.shopRolls = cpNum(cp.shopRolls, 0, 0, 40);   /* openShop 会清零本波刷新数，续局必须压回存档值 */
      G.state = 'shop';
      showScreen('scrShop');
      try{ renderShop(); }catch(e){}
    } else if (G._resumeShop){
      /* 存档里的商品刚好全部满层/失效：waveStart 因 _resumeShop 跳过了本波刷怪，
         这里必须补回来，否则续局会停在一个空场景。 */
      G._resumeShop = false;
      try{ spawnWaveContent(); waveExtras(); }catch(e){}
    }
  }
  G._resumeShop = false;
  G._resumeShopDone = false;
  try { saveCheckpoint(); } catch(e){}
  toast(EN_LANG ? ('Resumed · wave ' + G.wave) : ('继续 · 第 ' + (G.wave) + ' 波'));
}

/* 续局是外来/旧版存档最可能出异常的一条路径：损坏字段不应把整个页面卡死，
   失败时清掉这个续局点回主菜单，至少还能开新局。 */
function safeResumeRun(){
  try{ resumeRun(); }
  catch(err){
    try{ console.error(err); }catch(_){}
    try{ S.checkpoint = null; S.autoResume = false; saveNow(true); }catch(_){}
    try{
      G = newGame();
      G.state = 'menu';
      applySpeedLabel(); renderMenu(); showScreen('scrMenu');
    }catch(_){}
    try{ toast(EN_LANG ? 'Save could not be resumed — returned to menu' : '存档无法恢复，已返回主菜单'); }catch(_){}
  }
}

/* 悬赏精英：每波随机来一只强化精英，击杀给金币与星核；走丢/超时不给 */
function spawnBounty(){
  if (G.training || G.practice) return;
  if (G.wave < 3 || G.wave % 5 === 0) return;   /* 首领波已经有 boss，不再叠一只 */
  /* 本波已经刷过：续局会重跑 waveStart，不记标记等于刷新一次白拿一只悬赏（金币+星核） */
  if (G.bountyWave === G.wave) return;
  /* 同一时间只能有一只悬赏：跨波没打死的旧悬赏会在 waveStart 被抹掉悬赏标记，
     正常不会走到这里；但续局/异常入口一旦让旧悬赏仍然带 bounty 标记，
     再生成一只就会让 G.bountyRef 只认新的，旧怪变成“无奖励精英”继续追人。 */
  if (G.bountyRef && !G.bountyRef.dead && (G.enemies || []).indexOf(G.bountyRef) >= 0) return;
  var e = spawnEnemy(G.wave >= 6 ? 'tank' : 'swarm');
  /* 先置标记再检查生成结果：场上满员时 spawnEnemy 返回 null，
     标记却已经落下，这一波的悬赏就被整条吞掉、之后也不再补 */
  if (!e){ G.bountyPending = G.wave; return; }
  G.bountyWave = G.wave;
  G.bountyPending = 0;
  e.elite = true;
  e.bounty = true;
  e.hp *= 4.5; e.hpMax *= 4.5;   /* 悬赏要比同波精英硬得多，不能一枪就没了 */
  /* 悬赏的 +12% 速度是这只精英的永久特征，换波时 stripWaveSpeedBuffs 会把 spd
     拉回 _baseSpd。只乘当前 spd 不乘基准，跨波活下来的悬赏会悄悄掉回普通坦克速度。 */
  e.spd *= 1.12;
  if (typeof e._baseSpd === 'number' && isFinite(e._baseSpd)) e._baseSpd *= 1.12;
  G.bountyRef = e;
  if (G.wave === 3) hint(EN_LANG ? 'Bounty elite spotted: kill it for extra gold and Cores'
                                  : '悬赏精英出现了：击杀它额外拿金币与星核', 4200);
}

function spawnWaveContent(){
  var bossWave = (G.wave % 5 === 0);
  /* 本波首领已经结算过（通常在击杀首领后读档回来）：
     不能再补刷基怪/双生小首领，否则每次刷新都能白拿一批经验与精英掉落。 */
  var bossCleared = !!(bossWave && G.bossWaveDone === G.wave);
  /* 练习场固定从第 20 波（首领波）起步：真首领不算战绩、平白多一个血条，直接按普通波处理 */
  if (bossWave && G.practice){
    toast(EN_LANG ? 'Wave ' + G.wave : ('第 ' + G.wave + ' 波'));
    for (var wp=0; wp<3; wp++) spawnEnemy('grunt');
  } else if (bossWave){
    /* 首领已被击杀：只提示波次，不再补刷小怪。补刷的普通怪虽然会被续局快照替换，
       但旧档没有 mobs 字段时会真的多出 3 只；统一交给存档里的怪恢复。 */
    if (bossCleared){ toast(EN_LANG ? ('Wave ' + G.wave) : ('第 ' + G.wave + ' 波')); }
    else spawnBoss();
  }
  else {
    toast(EN_LANG ? ('Wave ' + G.wave) : ('第 ' + G.wave + ' 波'));
    for (var wi=0; wi<3 && wi<G.wave; wi++) spawnEnemy('grunt');
  }
  /* 虫群领主：首领波以前直接跳进 spawnBoss/补怪分支，导致“每波额外刷 6 只”在每 5 波失效。
     统一放在分支外，练习场除外。 */
  if (!G.practice && modOn('swarmlord') && !bossCleared){
    /* 首领波已经有主首领与召唤物，虫群领主再塞 6 只会把“减杂兵”抵消掉；
       预警/落地窗口内只留 2 只，保证变异仍可见但不抢首领戏份。 */
    var _slN = (G.bossThin > 0) ? 2 : 6;
    for (var sl=0; sl<_slN; sl++) spawnEnemy('grunt');
  }
  /* 双生首领以前只写在 else 分支里，首领波永远遇不到这一条异变。
     现在首领波也叠一对，但血量/伤害再砍一档，别让一局同时吃三个首领。
     首领已结算的波不再补双生：否则击杀主首领后反复刷新，每次都能白拿两只精英。 */
  if (modOn('twin') && !bossCleared){
    spawnTwinBosses(bossWave);
    if (bossWave) comboToast(EN_LANG ? 'Twin minis joined the fight' : '双生小首领加入战场');
  }
  showModToast();
  tone(660, 0.12, 'sine', 0.05);
}

/* --- 倍速 --- */
var SPEEDS = [0.5,1,2,3,5,10];

function applySpeedLabel(){
  var b = document.getElementById('btnSpeed');
  if (!b) return;
  var base = (G && G.speed) || (S && S.set.speed) || 1;
  /* 低帧率自动降速时实际步长按 sp 限流，但 G.speed 仍是玩家点的 ×5；
     按钮只显示 ×5、旁边又写“已降速 ×3”会自相矛盾。这里优先显示实际生效值。 */
  if (G && G.slowSp && G.slowSp < base) base = G.slowSp;
  b.textContent = '×' + base;
  /* ×1/×10/×0.5 的按钮宽度不同，按钮又是右对齐的：换倍速后左边界会移动。
     之前 hudSpeedLeft() 按 VW 缓存位置，切到 ×0.5 后仍用旧左边界，
     280/320 宽时波次标签右端会压进按钮 2~3px。标签一变就作废重测。 */
  _hudSpeedL = -1; _hudSpeedVW = -1;
  /* 每日挑战/练习场都锁 ×1：练习场的 DPS 是按模拟时间采样的，
     带着 ×10 进来会把假人伤害放大十倍，和“近 3 秒实测”口径不符 */
  var lock = !!(G && (G.daily || G.practice));
  b.disabled = lock;
  b.style.opacity = lock ? '0.45' : '';
  b.title = lock ? (EN_LANG
    ? (G.daily ? 'Daily runs are fixed at ×1 speed' : 'Practice is fixed at ×1 speed')
    : (G.daily ? '每日挑战固定 ×1' : '练习场固定 ×1')) : '';
}

var AIM_NAMES = {nearest:['最近','Nearest'], weak:['残血','Weakest'], boss:['首领','Boss']};
function applyAimLabel(){
  var b = document.getElementById('btnAim');
  if (!b || !S || !S.set) return;
  var m = S.set.aimMode || 'nearest';
  var nm = AIM_NAMES[m] || AIM_NAMES.nearest;
  b.textContent = EN_LANG ? nm[1] : nm[0];
  b.title = EN_LANG
    ? 'Auto-aim priority: nearest / lowest HP / boss first (tap to cycle)'
    : '自动瞄准优先级：最近 / 残血 / 首领优先（点击切换）';
}
function cycleAimMode(){
  if (!S || !S.set) return;
  var order = ['nearest','weak','boss'];
  var i = order.indexOf(S.set.aimMode);
  S.set.aimMode = order[(i + 1 + order.length) % order.length];
  applyAimLabel();
  saveNow();
  var nm = AIM_NAMES[S.set.aimMode];
  toast(EN_LANG ? ('Targeting · ' + nm[1]) : ('瞄准优先级 · ' + nm[0]));
  sfx('ui');
}

function setSpeed(v){
  if (!G) return;
  if (G.daily || G.practice){
    toast(EN_LANG
      ? (G.daily ? 'Daily runs are fixed at ×1 speed' : 'Practice is fixed at ×1 speed')
      : (G.daily ? '每日挑战固定 ×1 倍速' : '练习场固定 ×1 倍速'));
    return;
  }
  G.speed = v;
  applySpeedLabel();
  /* 每日/练习局的回正不该把玩家在设置里选的偏好倍速覆盖成 1，下次普通局还要用 */
  S.set.speed = v;
  saveNow();
  toast(EN_LANG ? ('Speed ×' + v) : ('速度 ×' + v));
}

function cycleSpeed(dir){
  if (!G) return;
  if (G.daily || G.practice){
    toast(EN_LANG
      ? (G.daily ? 'Daily runs are fixed at ×1 speed' : 'Practice is fixed at ×1 speed')
      : (G.daily ? '每日挑战固定 ×1 倍速' : '练习场固定 ×1 倍速'));
    return;
  }
  var cur = G.speed || 1;
  var idx = 0, bestGap = 1e9;
  for (var i=0;i<SPEEDS.length;i++){
    if (SPEEDS[i] === cur){ idx = i; bestGap = 0; break; }
    /* 自动降速后 G.speed 可能不在档位表里（例如 1.5），按最近的档位继续切 */
    var gap = Math.abs(SPEEDS[i] - cur);
    if (gap < bestGap){ bestGap = gap; idx = i; }
  }
  idx = (idx + dir + SPEEDS.length) % SPEEDS.length;
  if (SPEEDS[idx] === cur) return;
  setSpeed(SPEEDS[idx]);
  sfx('ui');
}

/* --- 波间异变（可叠加） --- */
/* 每帧要写两次（完整串 + 三条摘要），每次都新建数组 + 线性查重。
   异变只在开波变化，按"条数+末条 id"做一次缓存就够了 */
function modLocName(id, fallback){
  for (var mi=0; mi<MODS.length; mi++){
    if (MODS[mi].id === id) return EN_LANG ? (enName('mods', id) || MODS[mi].name) : MODS[mi].name;
  }
  return fallback || id;
}

function modNames(limit){
  var cache = G._mnC;
  var key = (EN_LANG ? 'E|' : 'Z|') + G.mods.length + '|' + (G.mods.length ? G.mods[G.mods.length-1].id : '');
  if (!cache || cache[key] === undefined){
    var out0 = [], seen = {};
    for (var j=0;j<G.mods.length;j++){
      var nm = modLocName(G.mods[j].id, G.mods[j].name);
      if (!seen[nm]) { seen[nm] = 1; out0.push(nm); }
    }
    cache = G._mnC = {};
    cache[key] = {all: out0.join(' · '), arr: out0};
  }
  var e = cache[key], out = e.arr;
  if (limit && out.length > limit){
    return out.slice(0, limit).join(' · ')
      + (EN_LANG ? (' +' + (out.length - limit) + ' more') : (' 等' + out.length + '种'));
  }
  return e.all;
}

/* 最坑的一条：按削弱玩家的程度排序挑一条显示 */
var WORST_ORDER = ['noheal','armored','bossrage','rush','siege','swarmlord','famine',
                   'allin','pact','brittle','shadow','gravity','bloodmoon','barrage','sniper',
                   'frenzy','hunt','hunter','greedpact','greed','storm'];
function worstMod(){
  if (!G || !G.mods || !G.mods.length) return null;
  /* 每帧都要画「最坑」，异变只在开波变，按条数+末条 id 记住结果 */
  var wkey = G.mods.length + '|' + (G.mods[G.mods.length-1].id || '');
  var wc = G._wmC;
  if (wc && wc.k === wkey) return wc.v;
  var best = null, bestRank = 1e9;
  for (var i=0;i<G.mods.length;i++){
    var r = WORST_ORDER.indexOf(G.mods[i].id);
    if (r < 0) continue;
    if (r < bestRank){ bestRank = r; best = G.mods[i]; }
  }
  G._wmC = {k: wkey, v: best};
  return best;
}

function showModToast(){
  if (!G.mods.length) return;
  if (G.mods.length <= 2) toast((EN_LANG ? 'Mutations · ' : '异变 · ') + modNames());
  else toast(EN_LANG
    ? ('Mutations · ' + G.mods.length + ' active at once')
    : ('异变 · ' + G.mods.length + ' 条同时生效'));
}

/* 命中与击杀是每帧几十次的热路径，modOn 每次都要用字符串键查一遍缓存表；
   这里把常查的几项预算成布尔/倍率，异变集合变化时统一刷新 */
var MODF = {armored:false, swift:false, famine:false};
var COINMUL = 1;
function refreshModFlags(){
  MODF.armored = modOn('armored');
  MODF.swift = modOn('swift');
  MODF.famine = modOn('famine');
  var cm = 1;
  if (modOn('air')) cm *= 2;
  if (modOn('bloodmoon')) cm *= 3;
  if (modOn('greed')) cm *= 2;
  if (modOn('famine')) cm *= 1.4;
  if (modOn('greedpact')) cm *= 3;
  COINMUL = cm;
}

function modOn(id){
  var c = G.modCache;
  if (!c){ c = G.modCache = {}; }
  if (c[id] === undefined){
    var v = false;
    for (var i=0;i<G.mods.length;i++) if (G.mods[i].id === id){ v = true; break; }
    c[id] = v;
  }
  return c[id];
}

function modPickCount(wave){
  var base = wave < 10 ? 1 : (Math.floor(wave / 10) + 1);
  /* 异变同波不重复：条数超过 MODS 总数后，多出来的部分根本抽不到，
     界面却还写着「异变 +N 条」。这里直接按实际上限封顶，显示与实况一致 */
  return Math.min(MODS.length, base + Math.max(0, (G.cycle || 1) - 1));
}

function pickModifiers(){
  var n = modPickCount(G.wave);
  /* 同一条异变本轮不抽第二次：两个 armored 叠起来等于难度翻倍，
     而 HUD 的「异变 N 条」按名字去重，玩家看到条数和名字对不上 */
  var used = {};
  for (var u=0;u<G.mods.length;u++) used[G.mods[u].id] = 1;
  var guard = 0;
  while (n > 0 && guard++ < 400){
    var m = MODS[Math.floor(Math.random()*MODS.length)];
    if (used[m.id]) continue;
    used[m.id] = 1;
    applyModifier(m);
    n--;
  }
}

/* 永久性的生命上限乘区（过载核心）在“血债”期间会被 0.8 临时缩小：
   血债结算用的是加法 hpLoss，若只乘 hpMax 而不缩放 hpLoss，换波归还时会把
   被 -12% 削掉的那部分又按血债前的基数补回来。这里按实际乘上的比例同步缩放。 */
function mulRunMaxHp(p, k){
  if (!p || !(p.hpMax > 0) || !(k > 0)) return;
  var old = p.hpMax;
  p.hpMax = Math.max(40, p.hpMax * k);
  var applied = p.hpMax / old;
  if (G && G.mods){
    for (var i=0;i<G.mods.length;i++){
      var m = G.mods[i];
      if (m && m.id === 'pact' && m.st &&
          typeof m.st.hpLoss === 'number' && isFinite(m.st.hpLoss)){
        m.st.hpLoss *= applied;
      }
    }
  }
  p.hp = Math.min(p.hp, p.hpMax);
}

function applyModifier(m){
  G.modCache = null;
  var p = G.player;
  if (!G.daily && !G.practice && !G.resuming) S.modSeen[m.id] = (S.modSeen[m.id] || 0) + 1;
  var inst = {id:m.id, name:m.name, tip:m.tip, st:{}};
  G.mods.push(inst);
  /* 异变名单/最坑缓存的键只用了"条数+末条 id"：换波后可能条数与末条都相同，
     却换了前面的条目，必须作废，否则 HUD 会继续显示上一波的旧名字 */
  G._mnC = null; G._wmC = null;
  if (m.id === 'storm'){
    inst.st.rateMul = 1.4; inst.st.rngMul = 0.7;
    p.rate *= 1.4; p.rng *= 0.7;
  }
  if (m.id === 'reso'){
    var keys = ['ball','blast','field'];
    inst.st.school = keys[Math.floor(Math.random()*keys.length)];
    var pool = 1;
    for (var rp=0; rp<G.mods.length-1; rp++){
      if (G.mods[rp].id === 'reso' && G.mods[rp].st.school === inst.st.school) pool++;
    }
    if (pool > 1){
      // 重复共鸣：让该系权重继续累加，质变门槛再降 1
      inst.st.schoolBonus = pool;
    }
  }
  if (m.id === 'magnet'){
    p.collect *= 3;
    inst.st.collectMul = 3;
  }
  if (m.id === 'hunter' && !G.hunter){
    var ha = rnd(0, 6.28);
    G.hunter = {x:p.x+Math.cos(ha)*700, y:p.y+Math.sin(ha)*700, r:22, spd:205, tcd:0, grow:0};
  }
  if (m.id === 'zone' && !G.zone){
    var zr = Math.max(VW, VH)*0.9;
    G.zone = {x:p.x, y:p.y, r:zr, r0:zr, min:Math.min(210, Math.min(VW,VH)*0.3), t:0, speed:1};
  }
  if (m.id === 'hold' && !G.hold){
    G.hold = {x:p.x, y:p.y, r:Math.min(165, Math.min(VW,VH)*0.34), out:0, warn:0, done:false};
  }
  if (m.id === 'gravity'){
    p.spd *= 0.8; p.dmg *= 1.35;
    inst.st.spdMul = 0.8; inst.st.dmgMul = 1.35;
  }
  if (m.id === 'brittle'){
    var _ar0 = p.armor;
    p.armor *= 0.65; p.spd *= 1.15; p.rate *= 1.1;
    inst.st.armorMul = 0.65; inst.st.armorLoss = Math.max(0, _ar0 - p.armor);
    inst.st.spdMul = 1.15; inst.st.rateMul = 1.1;
  }
  if (m.id === 'pact'){
    var _hp0 = p.hpMax;
    p.dmgAdd += 0.5; p.hpMax *= 0.8; p.hp = Math.min(p.hp, p.hpMax);
    /* 记“实际被削掉多少”而不是只记 0.8：本波里再拿 +最大生命强化时，
       换波按 hpMax/0.8 还原会把新增的那部分也乘 1.25，生命上限永久变大。 */
    inst.st.hpMul = 0.8; inst.st.hpLoss = Math.max(0, _hp0 - p.hpMax); inst.st.dmgAdd = 0.5;
  }
  if (m.id === 'shadow'){
    var _ar1 = p.armor;
    p.spd *= 1.35; p.armor *= 0.5;
    inst.st.spdMul = 1.35; inst.st.armorMul = 0.5; inst.st.armorLoss = Math.max(0, _ar1 - p.armor);
  }
  if (m.id === 'allin'){
    p.rate *= 1.6; p.dmgTake = (p.dmgTake || 1) * 1.3;
    inst.st.rateMul = 1.6; inst.st.dmgTakeMul = 1.3;   /* 同上：易伤是本波限定的 */
  }
  if (m.id === 'phantom') inst.st.phantomT = 6;
  if (m.id === 'thunder') inst.st.thunderT = 1.5;
  if (m.id === 'gem') inst.st.gemT = 0.2;
  if (m.id === 'meteor') inst.st.meteorT = 1.2;
  if (m.id === 'hunt') inst.st.huntT = 7;
  /* 必须放在 push 之后：放前面算出来的还是"没有这条异变"的旧标志，
     armored/swift/famine/air/bloodmoon 会在抽到的那一波完全失效 */
  G.modCache = null;
  refreshModFlags();
}

function endModifiers(){
  G.modCache = null;
  refreshModFlags();
  for (var i=0;i<G.mods.length;i++){
    var m = G.mods[i];
    /* 坏存档里 st 缺字段时，除出来就是 NaN，属性一崩整局就废 */
    var st = ensureModSt(m.st);
    if (m.id === 'storm'){
      G.player.rate /= st.rateMul;
      G.player.rng /= st.rngMul;
    }
    if (m.id === 'magnet'){
      G.player.collect /= st.collectMul;
    }
    if (m.id === 'gravity'){
      G.player.spd /= st.spdMul;
      G.player.dmg /= st.dmgMul;
    }
    if (m.id === 'brittle'){
      /* 护甲是加法强化：本波拿了 +护甲时，直接除以 0.65 会把新增部分也放大。
         新档用 armorLoss 做加法还原；旧档没有该字段时退回原来的除法。 */
      if (st.armorLoss > 0) G.player.armor += st.armorLoss;
      else G.player.armor /= st.armorMul;
      G.player.spd /= st.spdMul;
      G.player.rate /= st.rateMul;
    }
    if (m.id === 'pact'){
      /* 同上：最大生命有 +40/+30 这类加法强化，按 0.8 除会把本波新增上限再放大 25%。
         新档按 hpLoss 加法归还；旧档没有该字段时退回除法。 */
      if (st.hpLoss > 0) G.player.hpMax += st.hpLoss;
      else G.player.hpMax /= st.hpMul;
      /* 伤害加成是异变给的，换波必须减回去，否则"血债"每波白送 +50% 永久伤害 */
      G.player.dmgAdd = Math.max(0, (G.player.dmgAdd || 0) - (st.dmgAdd || 0));
      G.player.hp = Math.min(G.player.hp, G.player.hpMax);
    }
    if (m.id === 'shadow'){
      G.player.spd /= st.spdMul;
      if (st.armorLoss > 0) G.player.armor += st.armorLoss;
      else G.player.armor /= st.armorMul;
    }
    if (m.id === 'allin'){
      G.player.rate /= st.rateMul;
      /* 同理：易伤 ×1.3 不还原，几波后叠成秒杀 */
      if (G.player.dmgTake && st.dmgTakeMul) G.player.dmgTake = Math.max(1, G.player.dmgTake / st.dmgTakeMul);
    }
  }
  G.mods = []; G.modState = {};
  G._mnC = null; G._wmC = null;
  /* 上面那次 refreshModFlags 是按“旧异变还在”算的；清空后必须再算一次。
     否则上一波的 armored/swift/famine 标志和金币倍率会漏到下一波，
     持续整波加速/加血，直到下一次抽到异变才被覆盖。 */
  G.modCache = null; refreshModFlags();
  G.hunter = null; G.zone = null; G.hold = null; G.meteors = [];
}

/* 异变状态字段的默认值：任何一条 st 缺字段或被存档写坏，都会让 xxx -= dt 变成 NaN，
   之后这个异变就永久哑火（gemT 那种还会每帧都触发一次）。每个异变只校验一次。 */
var ST_DEF = {gemT:0.55, zoneSfx:0, thunderT:1.5, phantomT:6, meteorT:2.4, huntT:0,
              rateMul:1, rngMul:1, spdMul:1, dmgMul:1, armorMul:1, hpMul:1, collectMul:1,
              schoolBonus:1, dmgTakeMul:1, dmgAdd:0, hpLoss:0, armorLoss:0};
/* 这些字段在换波时做除数：0/负数会把角色属性除成 Infinity 或反向，必须单独收紧 */
var ST_POS = {rateMul:1, rngMul:1, spdMul:1, dmgMul:1, armorMul:1, hpMul:1, collectMul:1, dmgTakeMul:1};
/* st 校验抽成函数：updateModifiers 与 endModifiers 都要用。
   原来只在 update 里校验，但换波时 endModifiers 先跑，坏字段会直接除出 NaN。 */
function ensureModSt(st){
  if (!st || typeof st !== 'object' || Array.isArray(st)) st = {};
  if (st._ok !== true){
    st._ok = true;
    for (var sk in ST_DEF){
      if (typeof st[sk] !== 'number' || !isFinite(st[sk])) st[sk] = ST_DEF[sk];
      if (ST_POS[sk] && !(st[sk] > 0)) st[sk] = ST_DEF[sk];
      if (sk === 'dmgAdd' && st[sk] < 0) st[sk] = 0;
    }
  }
  return st;
}

function updateModifiers(dt){
  var p = G.player;
  for (var mi=0; mi<G.mods.length; mi++){
    /* 陨石/雷链可能在本轮把玩家打升级：升级界面弹出后，后面的毒圈/猎手/守点不能再扣血 */
    if (G.state !== 'playing') return;
    var m = G.mods[mi];
    var st = ensureModSt(m.st);

    if (m.id === 'gem'){
      st.gemT -= dt;
      if (st.gemT <= 0){
        st.gemT = 0.55;
        for (var gi=0; gi<3; gi++){
          addGem(p.x+rnd(-460,460), p.y+rnd(-420,420), 1, false);
        }
      }
    }

    if (m.id === 'hunter' && G.hunter){
      var h = G.hunter;
      h.grow += dt; h.spd = 205 + h.grow*4.2;
      var ha = Math.atan2(p.y-h.y, p.x-h.x);
      h.x += Math.cos(ha)*h.spd*dt; h.y += Math.sin(ha)*h.spd*dt;
      h.tcd -= dt;
      var hart = h.r + p.r + 4;
      if (dist2(h.x,h.y,p.x,p.y) < hart*hart && h.tcd <= 0){
        h.tcd = 0.9;
        G.shake = Math.max(G.shake, 8);
        if (damagePlayer(14, 'hunter')) return;
      }
    }

    if (m.id === 'zone' && G.zone){
      var z = G.zone;
      z.t += dt;
      z.r = Math.max(z.min, z.r0 - (z.r0 - z.min) * (G.waveT / G.waveLen));
      if (dist2(p.x,p.y,z.x,z.y) > z.r*z.r && p.invul <= 0 && !G.practice){
        /* 无敌帧（受击后/虚影异变）期间毒圈不扣血；这里不能用 continue，
           否则这一帧后面的守点/陨石/雷链/猎手异变会被一起跳过。 */
        /* 毒圈以前只吃护甲、不吃“脆弱/承伤加成”，同一只怪撞上来比站在圈里还疼，
           异变对毒圈完全失效。补上 dmgTake，并拦住坏档造成的非数字伤害。 */
        var zd = 9*dt*armorTaken(p.armor)*(p.dmgTake || 1);
        if (!isFinite(zd) || zd < 0) zd = 0;
        p.hp -= zd;
        /* 毒圈也是伤害：不记进承伤，结算的「承受伤害/承伤每秒」就永远少一段 */
        G.wtaken = (G.wtaken || 0) + zd;
        G.runTaken = (G.runTaken || 0) + zd;
        p.hurtFlash = Math.max(p.hurtFlash, 0.18);
        if (G.time > (st.zoneSfx || 0)){ st.zoneSfx = G.time + 0.9; sfx('hurt'); }
        if (p.hp <= 0){
          p.hp = 0;
          G.lastSrc = 'zone';
          if (!saveShield()){
            G.deathCause = '毒圈';
            gameOver(); return;
          }
        }
      }
    }

    if (m.id === 'hold' && G.hold){
      var ho = G.hold;
      if (!ho.done){
        if (dist2(p.x,p.y,ho.x,ho.y) > ho.r*ho.r){
          ho.out += dt;
          if (ho.out >= 5){
            ho.done = true;
            toast(EN_LANG ? 'Generator lost' : '发生器失守');
            if (damagePlayer(p.hpMax*0.25, 'hold')) return;
          }
        } else ho.out = Math.max(0, ho.out - dt*1.6);
      }
    }

    if (m.id === 'meteor'){
      st.meteorT -= dt;
      if (st.meteorT <= 0){
        st.meteorT = 2.4;
        var mx = p.x + rnd(-VW*0.45, VW*0.45);
        var my = p.y + rnd(-VH*0.45, VH*0.45);
        G.meteors.push({x:mx, y:my, t:0.75, r:92, hit:false});
      }
      for (var md=G.meteors.length-1; md>=0; md--){
        var me = G.meteors[md];
        me.t -= dt;
        if (me.t <= 0 && !me.hit){
          me.hit = true;
          var mdmg = pdmg()*4.5;
          for (var ei=0; ei<G.enemies.length; ei++){
            var ee = G.enemies[ei];
            if (ee.dead) continue;
            if (dist2(ee.x, ee.y, me.x, me.y) < me.r*me.r) hitEnemy(ee, mdmg, true);
            if (G.state !== 'playing') return;
          }
          burst(me.x, me.y, '#b5563a', 300, 16);
          /* 陨石落点的范围环同样去掉，落点圈由 drawMeteors 的准星承担 */
          G.shake = Math.max(G.shake, 6);
          sfx('boss');
        }
        if (me.t < -0.5) swapDrop(G.meteors, md);
      }
    }

    if (m.id === 'phantom'){
      st.phantomT -= dt;
      if (st.phantomT <= 0){ st.phantomT = 6; p.invul = Math.max(p.invul, 0.9); }
    }

    if (m.id === 'thunder'){
      st.thunderT -= dt;
      if (st.thunderT <= 0){
        st.thunderT = 2.2;
        var te = nearestEnemy(p.x, p.y, 560);
        if (te){
          var tdmg = pdmg()*2.5, chain = [te];
          hitEnemy(te, tdmg, false);
          if (G.state !== 'playing') return;
          G.zaps.push({x1:p.x, y1:p.y-20, x2:te.x, y2:te.y, t:0.32});
          for (var ch=0; ch<2; ch++){
            var last = chain[chain.length-1], best = null, bd = 110*110;
            for (var ci=0; ci<G.enemies.length; ci++){
              var ce = G.enemies[ci];
              if (ce.dead || chain.indexOf(ce) >= 0) continue;
              var cdd = dist2(ce.x, ce.y, last.x, last.y);
              if (cdd < bd){ bd = cdd; best = ce; }
            }
            if (!best) break;
            chain.push(best);
            hitEnemy(best, tdmg*0.8, false);
            if (G.state !== 'playing') return;
            G.zaps.push({x1:last.x, y1:last.y, x2:best.x, y2:best.y, t:0.32});
          }
          sfx('boss');
        }
      }
    }

    if (m.id === 'hunt'){
      st.huntT -= dt;
      if (st.huntT <= 0){
        st.huntT = 7;
        var he = spawnEnemy('elite');
        if (he){ he.elite = true; he.hp *= 1.5; he.hpMax *= 1.5; }
      }
    }
  }
  for (var zi=G.zaps.length-1; zi>=0; zi--){
    G.zaps[zi].t -= dt;
    if (G.zaps[zi].t <= 0) swapDrop(G.zaps, zi);
  }
}

function spawnTwinBosses(withBoss){
  var p = G.player;
  var hpK = withBoss ? 0.2 : 0.34, dmgK = withBoss ? 0.42 : 0.55;
  /* 双生小首领也要吃周目倍率：原来只有大首领按周目加血，周目规则写的“怪速+8%/血量+12%”对它们不生效 */
  var cycHP = 1 + 0.12*Math.max(0, (G.cycle||1)-1);
  var cycSPD = 1 + 0.08*Math.max(0, (G.cycle||1)-1);
  /* 双生小首领是直接构造的实体，不走 spawnEnemy：血月/猎杀契约的伤害倍率
     必须在这里补上并记录，否则“敌人伤害 +40%”对它们完全失效，换波也无从还原。 */
  var _wdm = (contractOn() === 'hunt' ? 1.25 : 1) * (modOn('bloodmoon') ? 1.4 : 1);
  /* 双生小首领是 elite 实体，血量/速度异变必须和普通精英一致：rush/greed/siege
     改血量，swift 改速度；两者都只属于本波，生成时记录并在换波还原。 */
  var _whm = modHpMul();
  var _wsm = MODF.swift ? 1.35 : 1;
    /* 首领波叠双生只在普通/困难保持原系数，噩梦、地狱再各削一档 */
    if (withBoss){
      var dk2 = (G.diff && G.diff.key === 'inferno') ? 0.7 : ((G.diff && G.diff.key === 'nightmare') ? 0.82 : 1);
      hpK *= dk2; dmgK *= dk2;
    }
  for (var ti=0; ti<2; ti++){
    var b = BDEF[(G.wave + ti) % BDEF.length];
    var ang = rnd(0, 6.28);
    var rad = Math.max(340, Math.min(390, Math.min(VW,VH)*0.9));
    var spdBase = b.spd*1.1*cycSPD;
    var e = {
      type:'elite', x:p.x+Math.cos(ang)*rad, y:p.y+Math.sin(ang)*rad, r:b.r*0.8,
      hp:b.hp*hpK*G.diff.hpMul*cycHP*_whm, hpMax:b.hp*hpK*G.diff.hpMul*cycHP*_whm,
      spd:spdBase*_wsm, dmg:b.dmg*dmgK*_wdm, col:b.col, xp:14,
      /* shoot:true 但没给 shootT，updateEnemies 里 e.shootT -= dt 得到 NaN，
         两只双生小首领整局都不会开火。给一个首轮延迟。 */
      rot:0, tcd:0, timer:1.6, hurt:0, dead:false, shootT:rnd(0.8,2.4),
      boss:false, elite:true, mini:true, shoot:true, bossDef:b
    };
    e._baseSpd = spdBase;
    e._spdMod = _wsm;
    e._waveHpMul = _whm;
    e._waveDmgMul = _wdm;
    G.enemies.push(e);
  }
}

/* --- 波间商店 --- */
var shopItems = [], shopWave = 0;
var shopOrder = [];   /* 当前显示顺序：renderShop 重排后写回，键盘 1/2/3 与界面上"1. 2. 3."的序号对齐 */

function openShop(){
  /* 重复调用会把「本波已刷 N 次」清零，等于白送一次低价重刷，也会重复掷异变 */
  /* 练习场/已结束的局不该再开补给站：老页面或调试入口直接调 openShop 时，
     会把 state 改回 shop，结束后还能继续买补给，练习场也会被三格商店打断读数 */
  if (!G || G.state === 'shop' || G.state === 'over' || G.practice) return;
  shopWave = G.wave;
  /* 过期契约不跨波：换到新店时上一波的风险/收益必须归零 */
  if (G.contract && G.contract.wave !== G.wave) G.contract = null;
  G.shopRolls = 0;   /* 刷新加价按"本波"算，进新一波要清零，否则一局内永远封顶 12 */
  /* 已售锁定标记只在本店有效：买过的锁定商品在下一家店重新锁定时，
     以前会读到上一家店的 sold 记录，永远显示"已售"、怎么点都买不到。 */
  G.shopSoldLk = {};
  /* 淬锋的解锁门槛按"进店时手上的剑数"冻结：本店里现买满三把不能当场开锋，
     否则同一格先卖剑再卖升级，等于把两次决策压成一次 */
  G.shopSwordsAtOpen = G.swords || 0;
  /* 练习场只测输出：毒圈/猎手/迷雾会改变读数，甚至把假人旁边的玩家打死 */
  /* 续局时存档里的异变会被 resumeRun 原样重放，这里再掷一次就是凭空多两条异变
     （还会把随机到的 id 再记一遍 S.modSeen）。补给波续局只补存档状态，不再发新的 */
  /* waveStart 在进店前已经 pickModifiers 过一次；这里再掷会把 6/11/16… 波的异变翻倍。
     只有直接从其他入口打开商店且当前没有异变时才补掷。 */
  if (G.wave >= 6 && !G.practice && !G.resuming && !(G.mods && G.mods.length)) pickModifiers();
  /* 波 56 的收缩提示已统一在 waveStart 里发，进店这里不再重发一遍 */
  G.state = 'shop';
  JOY.active = false; JOY.dx = 0; JOY.dy = 0;
  document.getElementById('shopKicker').textContent = (EN_LANG
      ? ('Before wave ' + G.wave + ' · Supply Drop' + (G.mods.length ? (' · Mutations ' + modNames(4)) : ''))
      : ('第 ' + G.wave + ' 波前 · 补给站' + (G.mods.length ? (' · 异变 ' + modNames(4)) : '')));
  /* 锁定项在首次进店也要落位，否则玩家锁了还得再花一次刷新钱才能看到 */
  rollShop(true);
  showScreen('scrShop');
  /* 补给波在 waveStart 里是 openShop 后直接 return，走不到那行 saveCheckpoint：
     不在这里补一次，进店后刷新会退回上一波，本店买的东西与金币全部作废 */
  try{ saveCheckpoint(); }catch(e){}
  sfx('coin');
}

function shopPrice(it){
  var buys = (G && G.shopBuys) || 0;
  var rolls = (G && G.shopRolls) || 0;
  var waveM = 1 + 0.10 * Math.max(0, (shopWave || 0) - 5);
  var cumM = 1 + 0.26 * buys + 0.12 * rolls;   /* 单局累计涨价收敛：买 10 件约 ×3.6，而不是原来的 ×5.2 */
  /* 急救包按缺血浮动：满血虽是半价，但不可购买；越缺血越贵（补贴越多） */
  var hpM = 1;
  if (it.id === 'med' && G && G.player){
    var miss = Math.min(1, Math.max(0, 1 - G.player.hp / (G.player.hpMax || 1)));
    hpM = 0.5 + miss;
  }
  return Math.round(it.base * waveM * cumM * hpM);
}

function shopMaxed(it){
  if (!it || !it.max || !G || !G.player) return false;
  var p = G.player;
  /* 以前统一拿 pierce 和 max 比：穿透买到 4 层后，冲击/灼烧/幸运这些 max=4 的商品
     会被一起判成已满层，直接从商店消失。每个商品要按自己的层数算。 */
  if (it.id === 'ap') return (p.pierce || 0) >= it.max;
  if (it.id === 'shock') return (p.shock || 0) >= it.max;
  if (it.id === 'aura') return (p.aura || 0) >= it.max;
  if (it.id === 'luck') return (p.luck || 0) >= it.max * 0.06 - 1e-9;
  return false;
}
function rollShop(keepLocks){
  var pool = SHOP_POOL.filter(function(it0){ return !shopMaxed(it0); });
  var locked = [], locks = S.shopLock || {};
  for (var lk3=0; lk3<SHOP_POOL.length; lk3++){
    /* 锁定上限 3 件：再多的锁会把商店撑成 10 行长列表，键盘 1-3 也买不到后面几件 */
    if (locked.length >= 3) break;
    var it3 = SHOP_POOL[lk3];
    if (shopMaxed(it3)){
      /* 已满层的商品不会再上架，但旧锁定还挂在 S.shopLock 里会永久占掉 1/3 锁位，
         玩家在界面上连解锁入口都看不到；这里顺手把失效锁清掉。 */
      if (keepLocks && locks[it3.id]) delete locks[it3.id];
      continue;
    }
    if (keepLocks && locks[it3.id]){
      /* 已买过的锁定商品刷新后不能"复活"重新上架：那等于同一件无限重复购买 */
      locked.push({def:it3, sold:!!(G && G.shopSoldLk && G.shopSoldLk[it3.id]), locked:true, price:shopPrice(it3)});
    }
  }
  /* 锁定的商品不参与随机池，刷新后原样留在原位 */
  for (var lp=0; lp<locked.length; lp++){
    for (var pp=0; pp<pool.length; pp++) if (pool[pp].id === locked[lp].def.id){ pool.splice(pp,1); break; }
  }
  shopItems = locked.slice();
  while (shopItems.length < 3 && pool.length){
    var idx = Math.floor(Math.random()*pool.length);
    var it = pool.splice(idx,1)[0];
    shopItems.push({def:it, sold:false, price:shopPrice(it)});
  }
  shopItems.sort(function(a,b){ return (b.locked ? 1 : 0) - (a.locked ? 1 : 0); });
  renderShop();
}

/* 每次买完/刷新前重算未售商品价格：shopPrice 里含 shopBuys 累计涨价，
   但 shopItems 的 price 是进店/刷新时的快照，不重算就会让同一家店后续商品继续卖旧价。 */
function refreshShopPrices(){
  for (var ri=0; ri<shopItems.length; ri++){
    var it = shopItems[ri];
    if (it && !it.sold) it.price = shopPrice(it.def);
  }
}

/* 商店“全买 N 件需 X / 现可买 N 件”必须和 buyAllShop 的真实逐件涨价一致：
   每买一件 shopBuys+1，剩余商品价格会立刻上浮；只按当前快照求和会少报。
   这里模拟 buyAllShop 的“每次选当前最便宜且买得起”的购买顺序。 */
function shopQuote(coins){
  var list = [];
  for (var qi=0; qi<shopItems.length; qi++){
    var it = shopItems[qi];
    /* 与 buyAllShop 的筛选完全一致：满血时急救包不会回血，一键全买会跳过它；
       报价若仍把它算进"全买 N 件"，就会出现报价比实际多一件、总价也偏高。 */
    if (it && !it.sold && !shopMaxed(it.def)
        && !(it.def.id === 'med' && G && G.player && G.player.hp >= G.player.hpMax * 0.98)) list.push(it.def);
  }
  var baseBuys = (G && G.shopBuys) || 0;
  var rolls = (G && G.shopRolls) || 0;
  var baseSwords = (G && G.swords) || 0;
  var startDmg = !!(G && G.swordDmg);
  var swordsAtOpen = (G && G.shopSwordsAtOpen) || 0;
  var waveM = 1 + 0.10 * Math.max(0, (shopWave || 0) - 5);
  /* 急救包价格在 simulate 里随模拟中的 hp 逐次重算，不能在这里固定 */
  function unit(def2, buys2, hpNow, hpMaxNow){
    var hpM = 1;
    if (def2.id === 'med' && hpMaxNow > 0){
      var missNow = Math.min(1, Math.max(0, 1 - hpNow / hpMaxNow));
      hpM = 0.5 + missNow;
    }
    return Math.round(def2.base * waveM * (1 + 0.26 * buys2 + 0.12 * rolls) * hpM);
  }
  function simulate(limit){
    var items = list.slice();
    var buys2 = baseBuys, ns = baseSwords, dmg = startDmg;
    var hpNow = (G && G.player) ? G.player.hp : 100;
    var hpMaxNow = (G && G.player && G.player.hpMax) ? G.player.hpMax : 100;
    var left = limit, total = 0, count = 0;
    for (var round=0; round<10; round++){
      var opts = [];
      for (var ii=0; ii<items.length; ii++){
        /* 模拟过程中的急救包也要按当前模拟血量动态跳过：买了装甲板把血补满后，
           真实 buyAllShop 下一轮不再买满血急救包，报价不能还继续把它算进去。 */
        if (items[ii].id === 'med' && hpMaxNow > 0 && hpNow >= hpMaxNow * 0.98) continue;
        opts.push({p:unit(items[ii], buys2, hpNow, hpMaxNow), k:0, i:ii});
      }
      if (ns < 3) opts.push({p:70 + ns*80, k:1});
      else if (!dmg && swordsAtOpen >= 3) opts.push({p:220, k:2});
      if (!opts.length) break;
      opts.sort(function(a,b){ return a.p - b.p; });
      var pick = opts[0];
      /* limit=null 表示“钱无限”，只算全买总价；否则模拟真实购买，买不起更贵的一律停 */
      if (left !== null && left < pick.p) break;
      if (left !== null) left -= pick.p;
      total += pick.p; count++;
      if (pick.k === 0){
        var boughtDef = items[pick.i];
        items.splice(pick.i, 1);
        buys2++;
        /* 急救包/装甲板会改变后续急救包的缺血价格；不复算会和真实全买差几金币 */
        if (boughtDef.id === 'plate'){ hpMaxNow += 30; hpNow += 30; if (hpNow > hpMaxNow) hpNow = hpMaxNow; }
        else if (boughtDef.id === 'med' && hpMaxNow > 0){
          var missBuy = Math.min(1, Math.max(0, 1 - hpNow / hpMaxNow));
          hpNow = Math.min(hpMaxNow, hpNow + hpMaxNow * (0.2 + 0.3 * missBuy));
        }
      }
      else if (pick.k === 1) ns++;
      else dmg = true;
    }
    return {total: total, count: count};
  }
  var all = simulate(null);
  var aff = simulate(coins);
  return {n: all.count, total: all.total, affordN: aff.count, affordSpent: aff.total};
}

function renderShop(){
  refreshShopPrices();
  document.getElementById('shopCoins').textContent = fmt(coinNow());
  renderContract();
  /* 价格随购买次数和重抽次数上浮，但不告诉玩家就会觉得"怎么越来越贵" */
  var stEl = document.getElementById('shopTip');
  if (stEl){
    var nb = (G && G.shopBuys) || 0, nr = (G && G.shopRolls) || 0;
    stEl.textContent = (nb || nr)
      ? (EN_LANG ? ('Bought ' + nb + ' · rerolled ' + nr + ' · current prices +' + Math.round(26 * nb + 12 * nr) + '%')
                 : ('本局已买 ' + nb + ' 件 · 重抽 ' + nr + ' 次 · 当前价格上浮 ' + Math.round(26 * nb + 12 * nr) + '%'))
      : (shopWave > 5
          ? (EN_LANG ? ('This wave ×' + (1 + 0.10 * (shopWave - 5)).toFixed(1) + ' base price')
                     : ('本波价位 ×' + (1 + 0.10 * (shopWave - 5)).toFixed(1) + '（随波次上浮）'))
          : (EN_LANG ? 'First buy at base price' : '首次购买按基础价'));
    /* 全买预算：直接模拟 buyAllShop 的逐件涨价，不能再用当前价格快照求和 */
    var qAll = shopQuote(coinNow());
    if (qAll.n){
      var left0 = coinNow() - qAll.total;
      stEl.textContent += ' · ' + (EN_LANG
        ? ('all ' + qAll.n + ' = ' + fmt(qAll.total) + ' · ' + (left0 >= 0 ? ('left ' + fmt(left0)) : ('short ' + fmt(-left0) + ' · can take ' + qAll.affordN)))
        : ('全买 ' + qAll.n + ' 件需 ' + fmt(qAll.total) + ' · ' + (left0 >= 0 ? ('余 ' + fmt(left0)) : ('缺 ' + fmt(-left0) + ' · 现可买 ' + qAll.affordN + ' 件')))
        + (qAll.affordN > 0 && qAll.affordN < qAll.n ? (EN_LANG ? (' (' + fmt(qAll.affordSpent) + ')') : ('（' + fmt(qAll.affordSpent) + '）')) : ''));
    }
  }
  /* 排序按钮：不改 shopItems 本身，只改这一屏的显示顺序，买价与索引仍按原数组 */
  var soEl = document.getElementById('shopSort');
  if (soEl){
    var sopt = [['0', EN_LANG ? 'Default' : '默认'], ['1', EN_LANG ? 'Cheapest' : '便宜优先'], ['2', EN_LANG ? 'Biggest markup' : '涨幅优先']];
    soEl.innerHTML = sopt.map(function(o2){
      var on3 = String(SHOP_SORT) === o2[0];
      return '<button data-ssort="' + o2[0] + '" style="-webkit-appearance:none;appearance:none;font-family:inherit;font-size:11px;line-height:1.6;padding:7px 10px;border-radius:7px;'
        + 'border:1px solid ' + (on3 ? 'rgba(200,162,78,.55)' : 'rgba(143,166,160,.22)') + ';'
        + 'background:' + (on3 ? 'rgba(200,162,78,.16)' : 'rgba(255,255,255,.02)') + ';'
        + 'color:' + (on3 ? '#e8c87c' : '#7d938b') + ';cursor:pointer">' + o2[1] + '</button>';
    }).join('');
  }
  var ordr = [];
  for (var oi3=0; oi3<shopItems.length; oi3++) ordr.push(oi3);
  if (SHOP_SORT === 1) ordr.sort(function(a,b){ return shopItems[a].price - shopItems[b].price; });
  else if (SHOP_SORT === 2) ordr.sort(function(a,b){ return (shopItems[b].price - shopItems[b].def.base) - (shopItems[a].price - shopItems[a].def.base); });
  /* 界面上写的是"1. 2. 3."的显示序号，键盘也按显示序买：
     排序打开后原来按原始下标买，会买到列表里根本不是第 1 行的东西 */
  shopOrder = ordr.slice();
  var html = '';
  for (var oq=0; oq<ordr.length; oq++){
    var i = ordr[oq];
    var s2 = shopItems[i], d = s2.def;
    /* 满层商品即使还没打上 sold（旧续局/异常商品）也不能再显示成可购买，
       否则玩家点下去只会收到“已满层”，行内价格与全买按钮的口径也不一致。 */
    var isMaxed2 = shopMaxed(d);
    /* 某件商品在本次店里刚被买到满层时，旧锁定会变成永远无法解锁的死锁 */
    if (isMaxed2 && S.shopLock && S.shopLock[d.id]) delete S.shopLock[d.id];
    var isLk = !!(S.shopLock && S.shopLock[d.id]);
    /* 满血急救包与一键全买/报价一样视为不可买，按钮直接写“满血”而不是价格 */
    var medFull = d.id === 'med' && G.player && G.player.hp >= G.player.hpMax * 0.98;
    var can = coinNow() >= s2.price && !s2.sold && !isMaxed2 && !medFull;
    var extra = s2.price - (d.base || 0);
    var pct2 = Math.round(extra / (d.base || 1) * 100);
    var priceNote = d.base
      ? (EN_LANG ? '　<span style="font-size:10px;opacity:.55">base ' + d.base + ' · ' + (pct2 >= 0 ? '+' : '') + pct2 + '%</span>'
                 : '　<span style="font-size:10px;opacity:.55">基础 ' + d.base + ' · ' + (pct2 >= 0 ? '+' : '') + pct2 + '%</span>')
      : '';
    /* 原本文案写"已涨 +N"，但 N 里混了波次涨幅，读起来像"我买贵了 N" */
    html += '<div class="row" data-shoprow="' + i + '"' + (s2.sold ? ' style="opacity:.45"' : '') + '><div class="info"><h4>' + (oq+1) + '. ' + d.name + '</h4>'
      + '<p>' + d.desc + priceNote
      + (isLk ? '<span style="display:block;font-size:9.5px;color:#c8a24e;opacity:.8">'
          + (EN_LANG ? 'locked · survives reroll' : '锁定中 · 刷新不换') + '</span>' : '')
      + '</p></div>'
      + '<button class="lockbtn" data-slock="' + s2.def.id + '" title="' + (EN_LANG ? 'Lock item' : '锁定商品') + '"'
      + ' style="font-family:inherit;background:transparent;border:1px solid ' + (isLk ? 'rgba(200,162,78,.6)' : 'rgba(143,166,160,.22)')
      + ';color:' + (isLk ? '#e8c87c' : '#7d938b') + ';border-radius:6px;font-size:11px;padding:0 6px;margin-left:4px;cursor:pointer">'
      + (isLk ? '🔒' : '🔓') + '</button>'
      + (s2.sold ? ('<button class="buy" disabled>' + (EN_LANG ? 'Owned ✓' : '已购 ✓') + '</button>')
                 : isMaxed2 ? ('<button class="buy" disabled>' + (EN_LANG ? 'Maxed' : '已满层') + '</button>')
                 : medFull ? ('<button class="buy" disabled>' + (EN_LANG ? 'Full HP' : '满血') + '</button>')
                 : '<button class="buy" data-shop="' + i + '"' + (can ? '' : ' disabled') + '>' + fmt(s2.price)
                   + (can ? '' : '<span style="display:block;font-size:9px;line-height:1.1;opacity:.65;font-weight:400">'
                     + (EN_LANG ? (fmt(s2.price - coinNow()) + ' short') : ('还差 ' + fmt(s2.price - coinNow()))) + '</span>')
                   + '</button>')
      + '</div>';
  }
  var ns = G.swords || 0;
  var bl = document.getElementById('buildList');
  if (bl) bl.innerHTML = '';
  if (ns < 3){
    var sprice = 70 + ns*80, needC = sprice - coinNow();
    html += '<div class="row"><div class="info"><h4>' + (EN_LANG ? 'Sword · Guard' : '飞剑 · 护身') + '</h4>'
      + '<p>' + (EN_LANG
          ? ('No. ' + (ns+1) + ' · orbits you and blocks one hit (one block each); max 3 (have ' + ns + ' / 3)')
          : ('第 ' + (ns+1) + ' 把 · 环绕周身替你挡下一次伤害（一把只能挡一次）；最多 3 把（已有 ' + ns + ' / 3）'))
      + (needC > 0 ? (EN_LANG ? '　<span style="color:#c8a24e;opacity:.8">' + fmt(needC) + ' short</span>'
                              : '　<span style="color:#c8a24e;opacity:.8">还差 ' + fmt(needC) + ' 金币</span>') : '') + '</p></div>'
      + '<button class="buy" data-sword="1"' + (coinNow() >= sprice ? '' : ' disabled') + '>' + fmt(sprice) + '</button>'
      + '</div>';
  } else if (!G.swordDmg){
    if ((G.shopSwordsAtOpen || 0) < 3){
      /* 本店才把三把凑齐：这一格先锁上，等下个补给站再开锋 */
      html += '<div class="row" style="opacity:.55"><div class="info"><h4>' + (EN_LANG ? 'Sword · Temper' : '飞剑 · 淬锋') + '</h4>'
        + '<p>' + (EN_LANG ? 'All 3 gathered · tempering unlocks at the <b>next supply drop</b>'
                            : '三把齐了（3 / 3）· 刃口淬锋要等<b>下一次补给站</b>——本店先收剑，下店才能开锋') + '</p></div>'
        + '<button class="buy" disabled>' + (EN_LANG ? 'Next drop' : '下次补给站') + '</button></div>';
    } else {
      /* 三把是上一站就凑满的，这一格给「淬锋」升级：飞剑开始带伤害 */
      var upPrice = 220;
      html += '<div class="row"><div class="info"><h4>' + (EN_LANG ? 'Sword · Temper' : '飞剑 · 淬锋') + '</h4>'
        + '<p>' + (EN_LANG ? 'All 3 owned · blades now cut: each deals half your current DPS, once per 0.5s, scaling with waves'
                           : '三把已满（3 / 3）· 刃口带上伤害：贴着敌人各削一次「当前 DPS 的一半」，每把 0.5 秒一次，且随波次成长') + '</p></div>'
        + '<button class="buy" data-swordup="1"' + (coinNow() >= upPrice ? '' : ' disabled') + '>' + fmt(upPrice) + '</button>'
        + '</div>';
    }
  } else {
    html += '<div class="row"><div class="info"><h4>' + (EN_LANG ? 'Sword · Tempered' : '飞剑 · 已淬锋') + '</h4>'
      + '<p>' + (EN_LANG ? 'All three blades are tempered — guard and cut' : '三把剑都已开锋，护身与杀伤并存') + '</p></div>'
      + '<button class="buy" disabled>' + (EN_LANG ? 'Maxed' : '已满') + '</button></div>';
  }
  document.getElementById('shopList').innerHTML = html;
  var sr = document.getElementById('btnShopReroll');
  var sc = shopRollCost();
  sr.disabled = coinNow() < sc;
  var srl = (G.shopRolls || 0);
  /* 刷新前先给出这一波可能出现的价位区间：刷完发现全是买不起的会很气 */
  var pmin = Infinity, pmax = 0;
  for (var pri=0; pri<SHOP_POOL.length; pri++){
    var pv = shopPrice(SHOP_POOL[pri]);
    if (pv < pmin) pmin = pv;
    if (pv > pmax) pmax = pv;
  }
  var band = (pmax > 0 ? ' · ' + (EN_LANG ? ('range ' + fmt(pmin) + '–' + fmt(pmax)) : ('价位 ' + fmt(pmin) + '–' + fmt(pmax))) : '');
  sr.textContent = EN_LANG
    ? ('Refresh · ' + sc + ' Gold' + (srl ? ' (' + srl + ' this wave)' : '') + band + '　key 4')
    : ('刷新商品 · ' + sc + ' 金币' + (srl ? '（本波已刷 ' + srl + ' 次）' : '') + band + '　键 4');
  /* 一键买：从便宜的买起，钱够全买就全买，钱不够就买到买不起为止 */
  var sa = document.getElementById('btnShopAll');
  if (sa){
    var cnt2 = 0, minP = Infinity;
    for (var bi2=0; bi2<shopItems.length; bi2++){
      var it2 = shopItems[bi2];
      if (it2 && !it2.sold && !shopMaxed(it2.def)
          && !(it2.def.id === 'med' && G.player && G.player.hp >= G.player.hpMax * 0.98)){
        cnt2++; if (it2.price < minP) minP = it2.price;
      }
    }
    var ns2 = G.swords || 0;
    /* 飞剑是一次一把地卖，按钮却按“一个商品位”只加 1：0/3 时写“共 1 项”，
       实际按住全买会连买 3 把，玩家看到的总数对不上。按剩余把数计入。 */
    if (ns2 < 3){ cnt2 += (3 - ns2); var sp2 = 70 + ns2*80; if (sp2 < minP) minP = sp2; }
    else if (!G.swordDmg && (G.shopSwordsAtOpen || 0) >= 3){ cnt2++; if (220 < minP) minP = 220; }
    if (!cnt2){ sa.disabled = true; sa.textContent = EN_LANG ? 'Sold out' : '本店已买完'; }
    else if (coinNow() < minP){ sa.disabled = true; sa.textContent = EN_LANG ? 'Not enough Gold' : '金币不足'; }
    else {
      sa.disabled = false;
      /* 一次买一件更可控：连点就是逐件，按住能一次买完 */
      sa.textContent = EN_LANG ? ('Buy next · ' + cnt2 + ' left (hold = all)') : ('买下一件 · 共 ' + cnt2 + ' 项（按住全买）');
    }
  }
}

function buyAllShop(maxN){
  if (!G || G.state !== 'shop') return;
  var limit = (typeof maxN === 'number' && maxN > 0) ? maxN : 999;
  /* 强化卡、飞剑、淬锋统一进候选，按现价从低到高，能买就买；飞剑每买一把价会涨，所以一轮一轮算 */
  var done = 0, spent = 0, rounds = 0, hadOpts = false;
  while (rounds++ < 10 && done < limit){
    var opts = [];
    for (var i=0; i<shopItems.length; i++){
      var s2 = shopItems[i];
      /* 价格必须现算：本轮每买一件，shopBuys 就 +1，货架上旧 price 是上一轮的快照，
         沿用旧价会让“按住全买”绕过逐件累计涨价，比单买便宜。 */
      /* 满血时急救包不会回血，"一键全买"不应先把它买掉再买真正有用的东西 */
      if (s2 && !s2.sold && !shopMaxed(s2.def) && !(s2.def.id === 'med' && G.player && G.player.hp >= G.player.hpMax * 0.98)) opts.push({p: shopPrice(s2.def), k: 0, it: s2});
    }
    var ns = G.swords || 0;
    if (ns < 3) opts.push({p: 70 + ns*80, k: 1});
    else if (!G.swordDmg && (G.shopSwordsAtOpen || 0) >= 3) opts.push({p: 220, k: 2});
    if (!opts.length) break;
    hadOpts = true;
    opts.sort(function(a,b){ return a.p - b.p; });
    var pick = null;
    for (var j=0; j<opts.length; j++){ if (coinNow() >= opts[j].p){ pick = opts[j]; break; } }
    if (!pick) break;
    if (pick.k === 0){
      G.coins -= pick.p;
      pick.it.price = pick.p;
      pick.it.sold = true;
      /* v77：条目上的 locked 只在刷新时打；"先点锁、马上买"这个顺序下它是 undefined，
         旧判断不写 shopSoldLk、不解锁，刷新后同一件仍以未售锁定返场——同一件可反复买。
         锁定池里有 id 也算锁定 */
      var pLk = !!(pick.it.locked || (S.shopLock && S.shopLock[pick.it.def.id]));
      if (pLk){ G.shopSoldLk = G.shopSoldLk || {}; G.shopSoldLk[pick.it.def.id] = 1;
        if (S.shopLock) delete S.shopLock[pick.it.def.id]; pick.it.locked = false; }
      G.shopBuys = (G.shopBuys || 0) + 1;
      pick.it.def.apply(G.player);
      recordShopLevel(pick.it.def);
    } else {
      G.coins -= pick.p;
      if (pick.k === 1) addBlade(); else upgradeBlades();
    }
    done++; spent += pick.p;
  }
  renderShop();
  if (!done){
    /* 一件都没买不等于金币不够：商店已经售罄/全部满层时也走这里，
       继续提示“金币不足”会让玩家以为自己钱不够，实际是货架空了 */
    toast(hadOpts
      ? (EN_LANG ? 'Not enough Gold' : '金币不足')
      : (EN_LANG ? 'Shop is sold out' : '本店已无货可买'));
    return;
  }
  /* 单件购买每次都会落档，一键全买却只在关店时存：买完立刻关页/切后台会回滚金币和商品 */
  try{ saveCheckpoint(); }catch(e){}
  toast(EN_LANG ? ('Bought ' + done + ' · spent ' + fmt(spent) + ' Gold') : ('已买 ' + done + ' 项 · 花费 ' + fmt(spent) + ' 金币'));
  sfx('coin');
}


/* 商店直接卖的冲击/灼烧是“+1 级”，不是独立的临时加成：
   计入 G.stacks 才能和强化卡共用 4 级上限、参与进化条件，也计入同系质变进度。 */
function recordShopLevel(def){
  if (!def) return;
  /* 穿甲（商店 id 是 ap，强化卡 id 是 pierce）同样计入层数，
     否则商店/战利品买的穿甲不计入进化条件，卡池也可能重复顶到上限。 */
  if (def.id === 'ap'){
    G.stacks.pierce = Math.min(5, (G.stacks.pierce || 0) + 1);
    G.player.pierce = Math.max(0, Math.min(8, Number(G.player.pierce) || 0));
    return;
  }
  if (def.id === 'luck'){
    G.stacks.luck = Math.min(4, (G.stacks.luck || 0) + 1);
    G.player.luck = Math.max(0, Math.min(0.24, Number(G.player.luck) || 0));
    return;
  }
  if (def.id !== 'shock' && def.id !== 'aura') return;
  G.stacks[def.id] = Math.min(4, (G.stacks[def.id] || 0) + 1);
  G.player[def.id] = Math.max(0, Math.min(4, Math.round(Number(G.player[def.id]) || 0)));
  var schKey = def.school;
  if (!schKey || !SCHOOLS[schKey]) return;
  G.school[schKey] = (G.school[schKey] || 0) + 1;
  var sd = SCHOOLS[schKey];
  if (G.school[schKey] >= schoolNeed(schKey) && !G.schoolDone[schKey]){
    G.schoolDone[schKey] = true;
    sd.apply(G.player);
    G.player.shockR = Math.max(0.5, Math.min(8, Number(G.player.shockR) || 1));
    G.player.auraR = Math.max(0.5, Math.min(8, Number(G.player.auraR) || 1));
    toast(EN_LANG ? ('School · ' + sd.title + ': ' + sd.desc) : ('质变 · ' + sd.title + '：' + sd.desc));
    G.shake = Math.max(G.shake, 10);
    sfx('coin');
  }
}

function buyShopItem(i){
  /* 关店后残留的点击/连点不能再扣钱加属性 */
  if (!G || G.state !== 'shop') return;
  var s2 = shopItems[i];
  if (!s2 || s2.sold) return;
  /* 满血时急救包不会回血，单买不能让玩家花金币买空气；与一键全买、报价口径一致 */
  if (s2.def.id === 'med' && G.player && G.player.hp >= G.player.hpMax * 0.98){
    toast(EN_LANG ? 'Full HP — First Aid Kit would not heal' : '满血 · 急救包不会回血');
    return;
  }
  if (shopMaxed(s2.def)){
    if (S.shopLock) delete S.shopLock[s2.def.id];
    toast(EN_LANG ? 'Already maxed' : '已满层');
    renderShop();
    return;
  }
  if (coinNow() < s2.price){ toast(EN_LANG ? 'Not enough Gold' : '金币不足'); return; }
  G.coins -= s2.price;
  s2.sold = true;
  /* v77：同 buyAll —— 刚点锁的条目还没经过刷新，locked 字段不存在，必须再看锁定池 */
  var sLk = !!(s2.locked || (S.shopLock && S.shopLock[s2.def.id]));
  if (sLk){ G.shopSoldLk = G.shopSoldLk || {}; G.shopSoldLk[s2.def.id] = 1;
    if (S.shopLock) delete S.shopLock[s2.def.id]; s2.locked = false; }
  G.shopBuys = (G.shopBuys || 0) + 1;
  s2.def.apply(G.player);
  recordShopLevel(s2.def);
  toast(EN_LANG ? (enName('shop', s2.def.id) || s2.def.name) : s2.def.name);
  sfx('coin');
  renderShop();
  /* 每次购买后立刻落档：否则关页/切后台丢掉的东西下次续局回来还在账上出过钱 */
  try{ saveCheckpoint(); }catch(e){}
}

function shopRollCost(){
  /* 同一波内越刷越贵，防无限刷经济 */
  return Math.min(12, 3 + 2 * (G.shopRolls || 0));
}
function rerollShop(){
  var c = shopRollCost();
  if (coinNow() < c){ toast(EN_LANG ? 'Not enough Gold' : '金币不足'); return; }
  G.coins -= c;
  G.shopRolls = (G.shopRolls || 0) + 1;
  /* 同一家店里刷新出新货架：上一轮「锁定后买入」记下的售罄标记只对旧货架有效，
     不在这里清掉，随机到同 id 的新商品会被误标成 sold，锁也删了，玩家再也买不到 */
  G.shopSoldLk = {};
  rollShop(true);   /* 刷新保留玩家锁定的商品 */
  try{ saveCheckpoint(); }catch(e){}   /* 刷新花的钱与新的商品一起入档 */
  sfx('ui');
  var nm4 = [];
  for (var si4=0; si4<shopItems.length; si4++){
    var it4 = shopItems[si4];
    if (S.shopLock && S.shopLock[it4.def.id]) nm4.push(it4.def.name);
  }
  /* 锁定的东西没被这轮货架抽到就不要弹「保留锁定：」空列表，
     说的是"本店保留了几件"，不是"你一共锁了几件" */
  if (nm4.length){
    toast(EN_LANG ? (nm4.length + ' locked kept: ' + nm4.slice(0,2).join('/') + (nm4.length > 2 ? '+' : ''))
                  : ('保留锁定：' + nm4.slice(0,2).join('/') + (nm4.length > 2 ? ' 等 ' + nm4.length + ' 件' : '')));
  }
}

function closeShop(){
  /* 连点/双击时按钮还会被命中第二次：不拦就把同一波内容生成两遍，怪直接翻倍而波数不变 */
  if (!G || G.state !== 'shop') return;
  G.state = 'playing';
  G.shopDoneWave = G.wave;
  showScreen(null);
  spawnWaveContent();
  waveExtras();
  /* 关店后立刻落盘：本波怪/首领/悬赏已经生成，再等 120ms 节流写入，
     玩家在这段时间强杀页面会读回“还停在商店”的旧档，重新进店再刷一遍本波内容 */
  try{ saveCheckpoint(true,true); }catch(e){}
}

var LEVEL_CAP = 120;

/* 满级后磁铁彻底没用了：一次性把场上残留的磁铁清掉，别留着占画面 */
function purgeMagnetPickups(){
  if (!G || G.maxPurged) return;
  G.maxPurged = true;
  /* 不能在这里直接 splice：addExp 在拾取补给箱/晶体时就会触发满级清理，
     而补给遍历是倒序按下标走的。若当前遍历到箱子、这里又删掉前面几个磁铁，
     数组会瞬间变短，循环继续 i-- 时读到 undefined（pk.t 抛异常），
     箱子还可能被重复结算。只打标记，由 update 的补给段在安全位置统一清。 */
  G._purgeMag = true;
}
function flushPurgedMagnets(){
  if (!G || !G._purgeMag || !G.pickups) return;
  G._purgeMag = false;
  for (var mp = G.pickups.length - 1; mp >= 0; mp--){
    var pk0 = G.pickups[mp];
    if (pk0 && pk0.type === 'magnet') G.pickups.splice(mp,1);
  }
}

function addExp(v){
  var p = G.player;
  /* 经验总量只用来算平均 XP/s，暂停页能判断这波是不是"刷不动了" */
  if (v > 0) G.expTotal = (G.expTotal || 0) + v;
  /* 选卡界面已经打开时，这一帧后面溅射/冲击波打死的怪不能再走升级流程：
     否则会连续 showUpgrade，把已经发出来的 pendingPicks 和重抽次数覆盖掉。
     经验先记在身上，选完卡由 chooseUpgrade 的溢出结算统一续升。 */
  if (G.state === 'levelup' && p.level < LEVEL_CAP){
    if (v > 0) p.exp += v;
    return;
  }
  if (p.level >= LEVEL_CAP){
    /* 满级后经验阈值必须是 1：旧档/坏档可能在 120 级留下更大的阈值，
       经验条和“是否还能升级”的判定会一直处于半满状态。 */
    p.level = LEVEL_CAP; p.exp = 0; p.expNext = 1;
    if (v > 0){ coinAdd(Math.round(v * 2) / 10); G.expOver = (G.expOver || 0) + v; }
    if (!G.maxTip){ G.maxTip = true; toast(EN_LANG ? 'Max level: XP converts to Gold, magnets stop dropping' : '已满级：经验自动折成金币，磁铁不再掉落'); }
    purgeMagnetPickups();
    return;
  }
  p.exp += v;
  var guard = 0;
  while (p.exp >= p.expNext){
    if (++guard > 120){ p.exp = 0; break; }
    p.exp -= p.expNext;
    p.level++;
    /* 经验阈值不能倒挂：首级现在是 32，2 级按旧公式只有 10，
       二级反而比一级更快，升级节奏忽快忽慢。后续曲线低于当前阈值时保持当前值。 */
    var _nextExp = Math.round(8 * Math.pow(1.19, p.level-1));
    if (_nextExp < p.expNext) _nextExp = p.expNext;
    p.expNext = Math.min(1e12, _nextExp);
    /* 练习场不计战绩：原来这里照样写最高等级，练到 15 级再去打一局就能白拿「进化完成」成就 */
    /* 每日挑战是独立榜，写进主线最高等级会白拿「进化完成」成就 */
    if (!G.practice && !G.daily && p.level > S.stats.maxLevel) S.stats.maxLevel = p.level;
    if (p.level >= LEVEL_CAP){
      /* 升级到 120 时这一级剩余的溢出经验也要折金币：原来直接清零，等于最后一颗大晶体白吃 */
      var _xpCap = Math.max(0, p.exp);
      p.level = LEVEL_CAP; p.exp = 0; p.expNext = 1;
      if (_xpCap > 0){ coinAdd(Math.round(_xpCap * 2) / 10); G.expOver = (G.expOver || 0) + _xpCap; }
      purgeMagnetPickups();
      showUpgrade();
      return;
    }
    if (showUpgrade() === false){
      /* 全池已满：经验再挂着会变成"每颗晶体都重跑一次池子"的常态开销 */
      var _xpL = Math.max(0, p.exp);
      p.exp = 0;
      if (_xpL > 0) coinAdd(Math.round(_xpL * 2) / 10);
      if (!G.fullTip){ G.fullTip = true; toast(EN_LANG ? 'All upgrades maxed · extra XP becomes Gold' : '强化已全满：多余经验自动折成金币'); }
      break;
    }
    if (G.state !== 'playing') return;
  }
}

/* 敌方弹幕统一入口：异变叠多个首领时子弹会无上限堆积，几百颗就能把中端机拖到 30fps 以下。满了丢新弹，老弹正常飞完。 */
var EB_CAP = 260;
function pushEB(o){
  if (G.ebullets.length >= EB_CAP) return null;
  G.ebullets.push(o);
  return o;
}

/* ================= BOSS 行为 ================= */
function bossAct(e, dt, p){
  var adx = p.x-e.x, ady = p.y-e.y;   /* 只算一次差值与长度，bossAct 里到处要用 */
  var d = Math.sqrt(adx*adx + ady*ady) || 1;
  var ux = adx/d, uy = ady/d;
  var def = e.bossDef;

  /* 冲锋先摇 0.7 秒并画出地面预警线，再真正位移；冲刺方向在预警开始时就锁定，
     玩家看到线后可以横移躲开，而不是被无预警冲锋直接撞上。 */
  if (e.dashWind > 0){
    e.dashWind -= dt;
    if (e.dashWind <= 0){
      e.dashVX = (e.dashAX || ux)*340;
      e.dashVY = (e.dashAY || uy)*340;
      e.dashT = 0.42;
      e.dashWind = 0;
    }
    return;
  }

  if (e.dashT > 0){
    e.dashT -= dt;
    e.x += e.dashVX*dt;
    e.y += e.dashVY*dt;
    return;
  }

  /* 掉队太远时加速追赶，保证画面里始终有怪 */
  var targetSpd = e.spd;
  if (modOn('frenzy') && e.hp < e.hpMax*0.35) targetSpd *= 1.5;
  if (d > 300) targetSpd *= Math.min(2.4, 1 + (d - 300) / 300);
  if (d > e.r + p.r + 10){ e.x += ux*targetSpd*dt; e.y += uy*targetSpd*dt; }

  e.timer -= dt;
  if (e.timer > 0) return;
  e.timer = def.interval * (e.haste || 1);

  if (def.pattern === 'fan'){
    var base = Math.atan2(p.y-e.y, p.x-e.x);
    var n = 7;
    for (var i=0;i<n;i++){
      var a = base + (-0.6 + i*(1.2/(n-1)));
      pushEB({x:e.x+Math.cos(a)*e.r, y:e.y+Math.sin(a)*e.r,
        vx:Math.cos(a)*205, vy:Math.sin(a)*205, r:8, dmg:e.dmg, life:3.4,
        bk:(e.bossDef && e.bossDef.key) || '', bp:e.phase || 1});
    }
    tone(160, 0.2, 'sawtooth', 0.05);
  } else if (def.pattern === 'summon'){
    for (var k=0;k<4;k++){
      var aa = rnd(0, Math.PI*2);
      spawnEnemy('grunt', e.x + Math.cos(aa)*e.r*1.4, e.y + Math.sin(aa)*e.r*1.4);
    }
    burst(e.x, e.y, def.col, 220, 12);
  } else if (def.pattern === 'dash'){
    e.dashAX = ux; e.dashAY = uy; e.dashWind = 0.7;
    burst(e.x, e.y, def.col, 220, 9);
    tone(150, 0.34, 'sawtooth', 0.05);
  }
}

/* ================= 主更新 ================= */

/* ================= 玩法扩展：飞剑 / 守关 / 周目规则 / 支线 / 练习场 ================= */
/* 飞剑：环绕玩家，一把替玩家挡下一次伤害后碎掉；每次商店都能买，最多 3 把 */
function addBlade(){
  if ((G.swords || 0) >= 3){ toast(EN_LANG ? 'Flying swords maxed (3)' : '飞剑已满 3 把'); return false; }
  G.swords = (G.swords || 0) + 1;
  burst(G.player.x, G.player.y, P.amSoft, 12, 9);
  toast(EN_LANG ? 'Flying sword acquired — it can block one hit for you'
                : '获得飞剑 · 可替你挡下一次伤害');
  return true;
}

function upgradeBlades(){
  if (G.swordDmg){ toast(EN_LANG ? 'Flying swords already quenched' : '飞剑已淬锋'); return false; }
  if ((G.swords || 0) < 3){ toast(EN_LANG ? 'Collect all 3 flying swords before quenching' : '先凑齐 3 把飞剑再淬锋'); return false; }
  /* 门槛看"进店时的剑数"：本店刚买满的这次不给开锋 */
  if ((G.shopSwordsAtOpen || 0) < 3){ toast(EN_LANG ? 'Quenching unlocks at the next Supply Station' : '淬锋要等下一次补给站'); return false; }
  G.swordDmg = true;
  G.swordCool = [0,0,0];
  burst(G.player.x, G.player.y, P.amSoft, 22, 13);
  toast(EN_LANG ? 'Flying swords quenched — each graze cuts half of their DPS'
                : '飞剑淬锋 · 擦到敌人即削掉 DPS 的一半');
  return true;
}

/* 淬锋后的飞剑：贴着敌人就造成一次「当前 DPS 的一半」伤害，每把 0.5 秒一次 */
function updateSwords(dt){
  var n = Math.min(3, G.swords || 0);
  if (!n || !G.swordDmg) return;
  if (!G.swordCool) G.swordCool = [0,0,0];
  var p = G.player, step = 6.283 / n;
  /* 淬锋飞剑随波成长：每波 +1.5%、封顶 +60%（约第 40 波到顶），
     让它在后期不至于连精英的护甲都磨不动 */
  var grow = 1 + Math.min(0.6, Math.max(0, (G.wave || 1) - 1) * 0.015);
  var base = dpsEst() * 0.5 * grow;
  /* 三把剑都在冷却时没必要每帧重建敌人格子表：先递减冷却，全部没准备好就直接返回 */
  var anyReady = false;
  for (var c0=0; c0<n; c0++){
    if (G.swordCool[c0] > 0){
      G.swordCool[c0] -= dt;
      if (G.swordCool[c0] <= 0) anyReady = true;
    } else anyReady = true;
  }
  if (!anyReady) return;
  /* 飞剑只在离身 56px 内找人：原实现每把剑都扫一遍全场敌人（后期一帧几百次距离计算），
     改用子弹那套格子表，只看身边 3×3 格 */
  bgBuild();
  var sbins = BG.bins, sbc = BG.c, sbn = BG.n, sbox = BG.ox, sboy = BG.oy;
  for (var i=0;i<n;i++){
    if (G.swordCool[i] > 0) continue;
    var ang = G.time * 2.0 + i * step;
    var sx = p.x + Math.cos(ang) * 42, sy = p.y + Math.sin(ang) * 42;
    var best = null, bd = 1e9;
    var gx0 = Math.floor((sx - sbox)/sbc), gy0 = Math.floor((sy - sboy)/sbc);
    var cx0 = gx0 - 1, cx1 = gx0 + 1, cy0 = gy0 - 1, cy1 = gy0 + 1;
    if (cx0 < 0) cx0 = 0; if (cy0 < 0) cy0 = 0;
    if (cx1 >= sbn) cx1 = sbn - 1; if (cy1 >= sbn) cy1 = sbn - 1;
    for (var cyy=cy0; cyy<=cy1; cyy++){
      var srow = cyy*sbn;
      for (var cxx=cx0; cxx<=cx1; cxx++){
        var scell = sbins[srow + cxx];
        for (var si2=0; si2<scell.length; si2++){
          var e2x = scell[si2];
          if (e2x.dead || e2x.hp <= 0) continue;
          var edx = e2x.x - sx, edy = e2x.y - sy, err = e2x.r + 14;
          var ed2 = edx*edx + edy*edy;
          if (ed2 < err*err && ed2 < bd){ bd = ed2; best = e2x; }
        }
      }
    }
    if (!best){ G.swordCool[i] = 0.12; continue; }
    G.swordCool[i] = 0.5;
    hitEnemy(best, base, false);
    if (G.state !== 'playing') return;
    burst(best.x, best.y, P.amSoft, 6, 6);
  }
}

/* 飞剑绕身：只画不更新，位置完全由 G.time 推导，不需要每帧存状态 */
function drawSwords(){
  if (!G || !G.swords) return;
  var p = G.player;
  var n = Math.min(3, G.swords);
  var step = 6.283 / n;
  for (var i=0;i<n;i++){
    var ang = G.time * 2.0 + i * step;
    var sx = p.x + Math.cos(ang) * 42;
    var sy = p.y + Math.sin(ang) * 42 + Math.sin(G.time*3.2 + i*1.7) * 2;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang + Math.PI * 0.5);
    /* 淬锋后加一圈刃光，看得出它现在带伤害 */
    if (G.swordDmg){
      ctx.fillStyle = 'rgba(255,242,200,0.26)';
      ctx.beginPath(); ctx.arc(0,0,9.5,0,6.28); ctx.fill();
    }
    /* 剑锋 */
    ctx.fillStyle = G.swordDmg ? 'rgba(255,248,220,0.98)' : P.rgba(P.amRGB, 0.95);
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(-1, 2.6); ctx.lineTo(-1, -2.6);
    ctx.closePath(); ctx.fill();
    /* 剑柄 */
    ctx.fillStyle = 'rgba(245,232,196,0.9)';
    ctx.fillRect(-7, -1.3, 5.5, 2.6);
    ctx.restore();
  }
}

function spawnGate(){
  /* 同一波只允许一个守关：waveStart 与场上腾位后的补生成都会走这里 */
  if (!G) return;
  if (G.gate) return;
  if (G.gateDoneWave === G.wave){ G.gatePending = 0; return; }
  var e = spawnEnemy('tank');
  /* 满员时不能直接丢掉：第 20/30 波怪多，守关会整只消失；记下本波排队，腾位后补 */
  if (!e){ G.gatePending = G.wave; return; }
  G.gatePending = 0;
  e.gate = true; e.r = 34;
  /* 守关重甲也是敌人：血量异变必须和同波普通怪一致。这里自定义了血量公式，
     不能把 spawnEnemy 已经乘好的 HP 丢掉，否则 _waveHpMul 记录了倍率、实际血量却没变。 */
  var _ghm = modHpMul();
  e.hpMax = 900 * (1 + 0.34*Math.max(0, G.wave-10)) * 1.9 * Math.sqrt(G.diff.hpMul) * _ghm;
  e.hp = e.hpMax;
  e._waveHpMul = _ghm;
  e.spd *= 0.62; e._baseSpd = (typeof e._baseSpd === 'number' ? e._baseSpd*0.62 : e.spd); e.dmg *= 1.35;
  G.gate = {e:e, t:50, max:50};
  toast(EN_LANG ? 'Gate guard appeared · kill it within 50s or the horde enrages'
                : '守关重甲出现 · 50 秒内击杀，超时全场狂暴');
  burst(e.x, e.y, P.red, 18, 22);
}

function updateGate(dt){
  if (!G.gate) return;
  var g = G.gate;
  if (g.e.dead || g.e.hp <= 0){
    if (g.e && G.enemies.indexOf(g.e) >= 0) G.enemies.splice(G.enemies.indexOf(g.e), 1);
    GRID.map = null;
    G.gate = null; G.gateDoneWave = G.wave; G.coresBonus += 2; coinAdd(60);
    toast(EN_LANG ? 'Gate cleared · +2 Cores, +60 gold (kill drops counted separately)'
                  : '守关达成 · 星核 +2，金币 +60（击杀掉落另计）');
    try{ saveCheckpoint(); }catch(e){}
    return;
  }
  g.t -= dt;
  if (g.t <= 0){
    /* 超时后塔必须从场上撤掉：只把 G.gate 置空会让这只会站桩的塔继续占敌人上限，
       后面几波的刷怪被它卡住，玩家还对着一个没有奖励的塔白打。 */
    if (g.e && G.enemies.indexOf(g.e) >= 0) G.enemies.splice(G.enemies.indexOf(g.e), 1);
    GRID.map = null;
    G.gate = null;
    G.gateDoneWave = G.wave;
    /* 狂暴按"本波"生效：当场这批先加速，之后本波新刷的怪也要吃到（见 spawnEnemy） */
    G.enrageW = G.wave;
    for (var i=0;i<G.enemies.length;i++){
      var _ee = G.enemies[i];
      if (!_ee || _ee.dead) continue;
      /* 没有基础速度的旧存档怪：记下倍率，换波时按倍率还原 */
      if (typeof _ee._baseSpd !== 'number' || !isFinite(_ee._baseSpd)) _ee._spdMod = (isFinite(_ee._spdMod) && _ee._spdMod > 1 ? _ee._spdMod : 1) * 1.3;
      _ee.spd *= 1.3;
    }
    toast(EN_LANG ? 'Gate timed out · the horde enrages' : '守关超时 · 全场敌人狂暴');
    try{ saveCheckpoint(); }catch(e){}
  }
}

function cycleMeteor(){
  var p = G.player;
  var mx = p.x + rnd(-260,260), my = p.y + rnd(-240,240);
  for (var i=0;i<G.enemies.length;i++){
    var e = G.enemies[i];
    if (e.dead) continue;
    var ddxm = e.x-mx, ddym = e.y-my;
    if (ddxm*ddxm + ddym*ddym < 16900) hitEnemy(e, pdmg()*2.2, false);
  }
  burst(mx, my, P.red, 26, 26);
}

function updateCycleRules(dt){
  if (G.practice) return;   /* 练习场只测输出：周目增援与陨石会打乱假人读数 */
  var cyc = G.cycle || 1;
  if (cyc >= 3){
    G.escortT += dt;
    if (G.escortT > 9){
      G.escortT = 0;
      /* spawnEnemy('elite') 只给 EDEF.elite 的身板，elite 标记仍为 false；
         不补这一行，周目增援就只是“血厚的普通怪”，击杀不给精英额外星核。 */
      var _cyE = spawnEnemy('elite');
      if (_cyE) _cyE.elite = true;
    }
  }
  if (cyc >= 4){
    G.meteorT2 += dt;
    if (G.meteorT2 > 8){ G.meteorT2 = 0; cycleMeteor(); }
  }
}

function startQuest(){
  if (G.wave % 10 !== 2 || G.wave <= 2) return;
  /* 同「悬赏」：续局重跑 waveExtras 会再发一次支线，完成过的那条可以反复刷增伤 */
  if (G.questWave === G.wave) return;
  G.questWave = G.wave;
  var nohit = G.wave >= 11 && Math.random() < 0.4;
  G.quest = nohit
    ? {type:'nohit', need:0, taken0:G.wtaken, kills0:G.kills, done:false, wave0:G.wave}
    : {type:'kill', need:20 + G.wave*2, kills0:G.kills, taken0:G.wtaken, done:false, wave0:G.wave};
  toast(nohit
    ? (EN_LANG ? 'Side quest · take no damage this wave' : '支线：本波不受伤')
    : (EN_LANG ? ('Side quest · kill ' + G.quest.need + ' this wave') : ('支线：本波击杀 ' + G.quest.need + ' 只')));
}

function updateQuest(){
  var q = G.quest;
  if (!q || q.done) return;
  /* 支线只在本波有效：换波就作废。原来不清理，下一波 wtaken 被清零，
     "本波不受伤"会和 0 比出恒真，白送金币与增伤（真 bug，已复现） */
  if (typeof q.wave0 === 'number' && G.wave !== q.wave0){ G.quest = null; return; }
  /* 无伤支线要接近整波结束才算过：原来只要求撑过 12 秒，
     之后挨打也不影响，和“本波不受伤”的提示不符，等于半程就白送增伤。
     留 1 秒判定窗，避开通关帧里 waveStart 先换波、支线还没来得及结算的问题。 */
  var ok = (q.type === 'nohit') ? (G.wtaken - q.taken0 <= 0 && G.waveT >= Math.max(12, G.waveLen - 1))
                               : (G.kills - q.kills0 >= q.need);
  if (!ok) return;
  q.done = true;
  G.player.dmgAdd += 0.12;
  coinAdd(40);
  toast(EN_LANG ? 'Side quest cleared · +12% damage, +40 Gold' : '支线达成 · 增伤 +12%，金币 +40');
  /* 增伤是永久属性：不立即落档，刷新页面会回到未完成状态再刷一次 */
  try{ saveCheckpoint(); }catch(e){}
}

function spawnDummies(){
  for (var i=0;i<3;i++){
    var e = spawnEnemy('tank', (i-1)*150, -60);
    if (!e) continue;
    e.x = (i-1)*150; e.y = -60;
    e.training = true; e.spd = 0; e.dmg = 0; e.hp = e.hpMax = 1e7;
    e.r = 30; e.rot = 0;
  }
}

function startPractice(){
  tone(440, 0.16, 'sine', 0.05);
  /* keepCp：练习场不写续局点，也不能顺手删掉主线的续局点 */
  startRun(false, null, null, true);
  /* 练习场从第 20 波开始，但 startRun 已经按第 1 波生成了 6 只小怪和初始晶体。
     不清掉就会带着一堆 1 波小怪和免费经验进练习场，测 DPS 时混入非假人目标。 */
  G.enemies = []; G.ebullets = []; G.bullets = []; G.gems = []; G.pickups = [];
  G.practice = true;
  G.training = true;   /* 冻结 waveT：否则 20 波的 waveLen 一到就 waveStart，30 秒后又刷进 3 只小怪 */
  /* 练习场只测输出，倍速也必须锁 ×1：DPS 采样用的是模拟 dt，
     ×10 会把同一套构筑的读数放大十倍，和其他局无法对照 */
  G.speed = 1; G.slowSp = 0; G.slowNote = ''; applySpeedLabel();
  try{ sessionStorage.setItem('gz_practice', '1'); }catch(e){}
  G.cycle = 1;
  /* 练习场的假人 HP 也会吃当前难度倍率：从菜单带着地狱档进来，假人血量和
     读数口径就与普通档不同，同一个构筑前后不可比。练习场统一按普通档跑。 */
  G.diff = DIFF["normal"];
  G.wave = 19;
  waveStart();
  if (G.state === 'shop') closeShop();
  /* waveStart 在第 20 波练习场分支仍会刷 3 只 grunt（用来给“第20波”提示配画面）。
     练习场只测假人，先把这些真怪清掉，否则自动瞄准/伤害统计会被它们分走。 */
  G.enemies = []; G.ebullets = []; G.bullets = [];
  spawnDummies();
  toast(EN_LANG ? 'Practice · from wave 20, infinite HP, fixed ×1, test DPS on the dummy'
                : '练习场 · 20 波起，无限生命，固定 ×1，中央假人测 DPS');
  hint(EN_LANG ? 'Practice: no Cores or records; fixed ×1; bottom shows measured 3s DPS' : '练习场不计星核与战绩；固定 ×1 倍速；底部显示近 3 秒实测 DPS', 6500);
}

/* --- 敌人 --- */
function updateEnemies(dt){
  var p = G.player, e, i;
  var _mBarrage = modOn('barrage'), _mSniper = modOn('sniper'), _mFrenzy = modOn('frenzy');
  for (i=0;i<G.enemies.length;i++){
    e = G.enemies[i];
    if (e.dead) continue;
    if (e.elite && !e.mini && !e.boss && !e.affix) assignEliteAffix(e);
    if (e.affix === 'regen' && e.hp < e.hpMax) e.hp = Math.min(e.hpMax, e.hp + (e.regen || 0) * dt);
    if (e.hurt > 0) e.hurt -= dt;
    /* 接触伤害冷却必须按真实时间递减：以前只在“正贴着玩家/护卫”时减，
       被击退或绕开一段时间后再贴回来，冷却还停在旧值，第一次接触要白等一秒 */
    if (e.tcd > 0) e.tcd -= dt;
    e.rot += dt * (e.boss ? 0.6 : 1.6);
    if (e.boss) e.wpAng = (e.wpAng || 0) + dt * 0.42;

    /* 首领入场定格：先亮一圈再动手，给玩家反应时间。
       定格期间不会移动，距离/单位向量这组 sqrt+除法等落地后再算。 */
    if (e.introT > 0){
      e.introT -= dt;
      G.shake = Math.max(G.shake, e.introT > 0.25 ? 8 : 4);
      continue;
    }

    var ax = p.x-e.x, ay = p.y-e.y;
    var d2 = ax*ax + ay*ay;
    var d = Math.sqrt(d2) || 1;
    var ux = ax/d, uy = ay/d;

    if (e.boss){
      bossAct(e, dt, p);
    } else {
      /* 濒死狂化：普通怪/精英掉到 35% 血以下也要 +50% 移速。
         以前只在 bossAct 里判断，异变文案说“敌人”，实际只有首领吃得到。 */
      var fzSpd = (_mFrenzy && e.hpMax > 0 && e.hp < e.hpMax*0.35) ? e.spd * 1.5 : e.spd;
      if (e.type === 'shooter'){
        if (d > 330) { e.x += ux*fzSpd*dt; e.y += uy*fzSpd*dt; }
        else if (d < 240) { e.x -= ux*fzSpd*dt; e.y -= uy*fzSpd*dt; }
        else { e.x += -uy*fzSpd*0.55*dt; e.y += ux*fzSpd*0.55*dt; }
      } else {
        e.x += ux*fzSpd*dt;
        e.y += uy*fzSpd*dt;
      }
    }

    /* 远程小怪与精英（开关在循环外取一次，别每只怪反复查缓存） */
    if (e.shoot && !e.boss){
      e.shootT -= dt;
      if (e.shootT <= 0 && d < 620){
        var bk = _mBarrage ? 0.58 : 1;
        e.shootT = (e.elite ? 2.4 : 2.8) * bk;
        var bv = _mBarrage ? 306 : 245;
        if (_mSniper) bv *= 1.6;
        var ba = aimLead(e, bv);
        pushEB({x:e.x+Math.cos(ba)*e.r, y:e.y+Math.sin(ba)*e.r,
          vx:Math.cos(ba)*bv, vy:Math.sin(ba)*bv, r:e.elite?9:6, dmg:e.dmg*(_mSniper?1.35:1), life:3.2,
          bk:(e.mini && e.bossDef && e.bossDef.key) || '', bp:e.phase || 1});
      }
      /* 原这里的 aimA/aimT/aimMax 只在写入、没有任何绘制/逻辑读取，
         还每帧为每只远程怪额外算一次 aimLead；删掉这组死字段，热路径少三次属性写和一次三角函数预测。 */
    }

    /* 群体推挤统一交给 separateEnemies（网格加速） */

    /* 贴身伤害 */
    if (G.guard && dist2(G.guard.x,G.guard.y,e.x,e.y) < (e.r+G.guard.r+16)*(e.r+G.guard.r+16)){
      if (e.tcd <= 0){
        e.tcd = e.boss ? 1.1 : 1.0;
        var gg = G.guard;
        if (gg) burst(gg.x, gg.y, '#cf6a4e', 90, 5);
        guardHit(e.dmg * (e.boss ? 1.2 : 0.9));
      }
      continue;
    }
    if (d2 < (e.r+p.r)*(e.r+p.r)){
      if (e.tcd <= 0){
        e.tcd = e.boss ? 1.1 : 1.0;
        burst(p.x, p.y, P.red, 110, 6);
        if (e.boss){ G._lastBossDef = e.bossDef || G._lastBossDef; G._lastBossPhase = e.phase || 1; }
        if (damagePlayer(e.dmg, e.boss ? 'boss' : e.type, e.boss ? e : null)) return;
      }
    }
  }
  /* 本帧所有敌人已经移动过：自动瞄准时建的网格是旧坐标，留给子弹溅射/索敌会打偏。
     BG 还可能在 updateSwords 里先建过，子弹必须强制重建一次。 */
  GRID.map = null;
  BG.built = 0;

}

/* --- 玩家子弹 --- */
/* 子弹网格：每帧按 128px 把敌人索引一次（16×16 覆盖相机 2048 方区），子弹只扫周围 5×5 格；桶数组复用，清空用 length=0。 */
var BG = {c:128, n:16, bins:null, ox:0, oy:0, built:-1};
function bgBuild(){
  var b = BG;
  /* 同一帧内可能被飞剑、子弹各问一次：建一次就够。
     帧序号由 update() 维护，敌人一帧移动不到 3px，跨调用复用误差可忽略 */
  if (b.bins && b.built === G.frameSeq) return;
  b.built = G.frameSeq;
  var n = b.n, c = b.c;
  if (!b.bins){
    b.bins = [];
    for (var k=0;k<n*n;k++) b.bins.push([]);
  }
  for (var z=0;z<n*n;z++) if (b.bins[z].length) b.bins[z].length = 0;
  var half = c*n*0.5;
  b.ox = G.cam.x - half; b.oy = G.cam.y - half;
  var ens = G.enemies;
  for (var m2=0;m2<ens.length;m2++){
    var e = ens[m2];
    if (e.dead) continue;
    var ix = Math.floor((e.x - b.ox)/c), iy = Math.floor((e.y - b.oy)/c);
    /* 坐标被写坏时 Math.floor 会得到 NaN，而 NaN 和任何数比大小都是 false，
       "在范围内"的判断会漏过它，最后落到 bins[NaN].push 上抛异常 */
    if (!isFinite(ix) || !isFinite(iy)) continue;
    if (ix < 0 || ix >= n || iy < 0 || iy >= n) continue;   /* 远处敌人与子弹无关，直接丢 */
    b.bins[iy*n + ix].push(e);
  }
}
function updateBullets(dt){
  var p = G.player, i;
  /* 没子弹时不必重建 16×16 的敌人桶；飞剑若需要会自己调 bgBuild */
  if (!G.bullets.length) return;
  bgBuild();
  var evoA = !!(G.evoDone && G.evoDone.evo_a);
  var evoB = !!(G.evoDone && G.evoDone.evo_b);
  var evoD = !!(G.evoDone && G.evoDone.evo_d);
  var bins = BG.bins, bc = BG.c, bn = BG.n, box = BG.ox, boy = BG.oy;
  for (i=G.bullets.length-1;i>=0;i--){
    var b = G.bullets[i];
    var bx0 = b.x, by0 = b.y;
    b.x += b.vx*dt; b.y += b.vy*dt; b.life -= dt;
    var gone = b.life <= 0;
    /* 240 粗筛 ≈ 2 格，查 5×5 就够；子弹一直在相机附近，越界只可能是敌人桶，clamp 即可 */
    var gx = Math.floor((b.x - box)/bc), gy = Math.floor((b.y - boy)/bc);
    var x0 = gx - 2, x1 = gx + 2, y0 = gy - 2, y1 = gy + 2;
    if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0;
    if (x1 >= bn) x1 = bn - 1; if (y1 >= bn) y1 = bn - 1;
    for (var yy=y0; yy<=y1 && !gone; yy++){
      var rowOff = yy*bn;
      for (var xx=x0; xx<=x1 && !gone; xx++){
        var cell = bins[rowOff + xx];
        for (var ci=0; ci<cell.length; ci++){
          var en = cell[ci];
          if (en.dead) continue;
          if (b.hits.indexOf(en) >= 0) continue;
          if (Math.abs(en.x-b.x) > 240 || Math.abs(en.y-b.y) > 240) continue;
          var br = en.r + b.r;
          if (distSeg2(en.x, en.y, bx0, by0, b.x, b.y) < br*br){
            var crit = Math.random() < p.crit;
            var dmg0 = pdmg() * (crit ? p.cmul : 1);
            /* 穿云弹道：飞行越远伤害越高，最多 +75% */
            if (evoD && typeof b.sx === 'number' && typeof b.sy === 'number'){
              var trv0 = Math.sqrt((b.x-b.sx)*(b.x-b.sx) + (b.y-b.sy)*(b.y-b.sy));
              dmg0 *= 1 + Math.min(0.75, trv0 / 520 * 0.75);
            }
            /* 首领弱点：子弹落在亮斑附近时额外 35% 伤害 */
            var weak = false;
            if (en.boss && en.wpR){
              var wpp = bossWeakPos(en);
              if (dist2(wpp.x, wpp.y, b.x, b.y) < (en.wpR + b.r) * (en.wpR + b.r)){
                weak = true;
                dmg0 *= 1.35;
              }
            }
            hitEnemy(en, dmg0, crit || weak);
            if (G.state !== 'playing') return;
            burst(b.x, b.y, weak ? P.amSoft : P.am, 150, weak ? 7 : (crit ? 5 : 3));
            b.hits.push(en);
            /* 湮灭弹头：穿透命中后在小范围炸一次，继承 35% 伤害 */
            if (evoA){
              var er0 = 78, er2 = er0*er0;
              for (var ei0=0; ei0<G.enemies.length; ei0++){
                var eo0 = G.enemies[ei0];
                if (!eo0 || eo0.dead || eo0 === en) continue;
                if (dist2(eo0.x, eo0.y, b.x, b.y) < er2) hitEnemy(eo0, dmg0*0.35, false, true);
              }
              G.rings.push({x:b.x, y:b.y, r:er0, col:P.amRGB, life:0.22, max:0.22});
              if (G.state !== 'playing') return;
            }
            /* 散射风暴：每颗弹第一次命中时向附近另一只怪弹射 55% 伤害 */
            if (evoB && !b.evoB){
              b.evoB = 1;
              var chainBest = null, chainD = 160*160;
              for (var ei1=0; ei1<G.enemies.length; ei1++){
                var eo1 = G.enemies[ei1];
                if (!eo1 || eo1.dead || eo1 === en) continue;
                if (b.hits.indexOf(eo1) >= 0) continue;
                var cd0 = dist2(eo1.x, eo1.y, b.x, b.y);
                if (cd0 < chainD){ chainD = cd0; chainBest = eo1; }
              }
              if (chainBest){
                hitEnemy(chainBest, dmg0*0.55, false, true);
                G.rings.push({x:chainBest.x, y:chainBest.y, r:34, col:P.amRGB, life:0.16, max:0.16});
                if (G.state !== 'playing') return;
              }
            }
            if (b.pierce > 0) b.pierce--;
            else { gone = true; break; }
          }
        }
      }
    }
    if (gone || Math.abs(b.x-G.cam.x) > VW*0.9 || Math.abs(b.y-G.cam.y) > VH*0.9){
      /* 倒序遍历、末尾已处理：O(1) 补位回收，避免 splice 整体前移 */
      swapDrop(G.bullets, i);
    }
  }

}

/* --- 刷怪 --- */
function updateSpawn(dt){
  /* 练习场只测假人：waveStart 清掉 3 只开场兵后，if 这里仍按 20 波的刷怪预算
     继续吐普通怪，几秒内就会混进十几只真怪，DPS 读数和自动瞄准全被分走。
     练习场不再执行任何常规刷怪/悬赏/守关队列。 */
  if (G.practice) return;
  if (G.splitQ && G.splitQ.length){
    var capS = enemyCap(), q = G.splitQ;
    G.splitQ = [];
    var pending = [];
    for (var qi=0; qi<q.length; qi++){
      if (!q[qi]) continue;
      /* 满员时以前直接清空队列：分裂异变在高波几乎等于失效。
         改成记住剩余只数，等这一帧尸体清理腾出上限后下一帧继续补 */
      var left = (typeof q[qi].n === 'number' && q[qi].n > 0) ? Math.min(2, q[qi].n) : 2;
      for (var qs=0; qs<2 && left>0 && G.enemies.length < capS; qs++){
        var sm = spawnEnemy('swarm', q[qi].x+rnd(-16,16), q[qi].y+rnd(-16,16));
        if (!sm) break;
        sm.hp = sm.hpMax = Math.max(3, sm.hp*0.7);
        left--;
      }
      if (left > 0) pending.push({x:q[qi].x, y:q[qi].y, n:left});
    }
    if (pending.length) G.splitQ = pending.slice(0, 120);
  }
  /* 上一波满员没挤进来的悬赏，空出位置就立刻补上 */
  /* 悬赏因满员挂起后不绑死某一波：刷新后按存档恢复，只要场上有位就补刷 */
  if (G.bountyPending && G.enemies.length < enemyCap()){ spawnBounty(); }
  /* 守关同理：第 10/20/30… 波满员时先排队，别让整只守关被 spawnEnemy 的 null 吞掉 */
  if (G.gatePending === G.wave && G.enemies.length < enemyCap()) spawnGate();
  G.spawnT -= dt;
  if (G.spawnT <= 0 && G.enemies.length < enemyCap()){
    var areaK = Math.min(1.5, Math.sqrt((VW*VH) / (414*860)));
    var thin = (G.bossThin || 0) > 0;
    G.spawnT = Math.max(0.045, 0.50 - 0.020*G.wave) / G.diff.rateMul / areaK / tenRateK() * rnd(0.8, 1.2);
    if (G.wave <= 3) G.spawnT *= 1.15;
    if (modOn('air')) G.spawnT *= 1.9;
    if (modOn('rush')) G.spawnT *= 1.4;
    if (modOn('siege')) G.spawnT *= 0.7;
    if (contractOn() === 'harvest') G.spawnT *= 0.78;
    if (G.breathe) G.spawnT *= 1.9;
    /* 首领落地/预警的前 12 秒，把普通刷怪压到约一半，并停掉额外双刷与精英潮，
       给玩家留出读首领动作的空间；首领自己的召唤和双生小首领不受影响。 */
    if (thin) G.spawnT *= 1.8;
    if (thin){
      spawnEnemy('grunt');
    } else if (modOn('elite')){
      var em = spawnEnemy(Math.random() < 0.72 ? 'elite' : 'tank');
      if (em){
        em.elite = true;
        if (em.type === 'elite'){ em.hp *= 1.6; em.hpMax *= 1.6; }
      }
    } else {
      var pool = ['grunt'];
      if (G.wave >= 2) pool.push('runner');
      if (G.wave >= 4) pool.push('swarm');
      if (G.wave >= 5) pool.push('tank');
      if (G.wave >= 7) pool.push('shooter');
      var type = pool[Math.floor(Math.random()*pool.length)];
      spawnEnemy(type);
      if (G.wave >= 6 && Math.random() < 0.62) spawnEnemy(type);
      if (G.wave >= 12 && Math.random() < 0.30) spawnEnemy(type);
      var eliteP = Math.max(0.04, Math.min(0.16, 0.1 + tenEliteK()));
      if (G.wave >= 6 && Math.random() < eliteP){
        var el = spawnEnemy('elite');
        if (el){ el.elite = true; el.hp *= 1.8; el.hpMax *= 1.8; }
      }
    }
  }

}

function update(dt){
  GRID.map = null;
  G.frameSeq = (G.frameSeq || 0) + 1;
  /* 护盾援护分身是战斗实体：商店/选卡/暂停/结算里不能继续计时、跟随和占用近敌扫描。
     以前它在状态检查之前更新，界面开着时也在后台跑，白白消耗每帧网格查询。 */
  /* 商店/选卡/暂停时 update 仍会被调用：首领预警不能在这时继续倒数，
     否则玩家还在看商店，首领已经在界面背后落地并开始攻击。 */
  if (G.state === 'playing' && G.bossWarn){
    G.bossWarn.t -= dt;
    if (G.bossWarn.t <= 0) spawnBossNow(G.bossWarn);
  }
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt*40);
  if (G.flash > 0) G.flash = Math.max(0, G.flash - dt*2.6);
  if (G.muzzle > 0) G.muzzle = Math.max(0, G.muzzle - dt);
  if (G.bossIntro && G.bossIntro.t > 0) G.bossIntro.t = Math.max(0, G.bossIntro.t - dt);
  if (G.shakeCd > 0) G.shakeCd = Math.max(0, G.shakeCd - dt);
  if (G.state === 'playing' && G.comboT > 0){
    G.comboT -= dt;
    if (G.comboT <= 0){
      if (G.comboK >= 3) G.comboBreak = 0.45;
      G.comboK = 0;
    }
  }
  if (G.comboBreak > 0) G.comboBreak = Math.max(0, G.comboBreak - dt);
  if (G.state === 'playing' && G.player && G.player.hp < G.player.hpMax*0.3){
    G.heartT = (G.heartT || 0) - dt;
    if (G.heartT <= 0 && S.set.sfx){
      var hr = G.player.hp / G.player.hpMax;
      tone(64 + hr*26, 0.16, 'sine', 0.028);
      setTimeout(function(){
        /* 死亡/暂停/结算后不能再响第二声心跳 */
        if (G && G.state === 'playing' && G.player && G.player.hp > 0) tone(56 + hr*20, 0.2, 'sine', 0.022);
      }, 160);
      G.heartT = 0.85 - hr*0.4;
    }
  }
  if (G.state !== 'playing') return;

  updateGuard(dt);
  var p = G.player, i, j, e;
  G.time += dt;
  G.waveT += dt;
  if (G.bossThin > 0) G.bossThin = Math.max(0, G.bossThin - dt);
  tenTick(dt, p);
  G.ckT = (G.ckT || 0) + dt;
  if (G.ckT > 6){ G.ckT = 0; saveCheckpoint(false); }
  if (p.invul > 0) p.invul -= dt;
  if (p.hurtFlash > 0) p.hurtFlash -= dt;
  if (G.training) G.waveT = 0;
  else if (G.waveT >= G.waveLen) waveStart();
  /* 补给波在 waveStart 里直接 openShop 并把 state 切到 shop；不在这里收口，
     这一帧还会继续跑移动、开火和碰撞，玩家在商店界面背后仍可能被怪撞掉血 */
  if (G.state !== 'playing') return;
  /* 飞剑/守关/支线/周目事件都可能触发升级选卡；每一步后都要停，
     否则选卡界面背后还会走完守关计时和支线结算 */
  updateSwords(dt);
  if (G.state !== 'playing') return;
  updateGate(dt);
  if (G.state !== 'playing') return;
  updateQuest();
  if (G.state !== 'playing') return;
  updateCycleRules(dt);
  if (G.state !== 'playing') return;
  G.dpsW = (G.dpsW || 0) + dt;
  /* 练习场文案承诺“底部显示近 3 秒实测 DPS”，采样窗口就必须是 3 秒；
     普通局保持 0.4 秒的瞬时读数，HUD 走面板估算 */
  var dpsWin = G.practice ? 3.0 : 0.4;
  if (G.dpsW > dpsWin){
    G.dpsShow = Math.max(0, ((G.wdmg||0) - (G.dpsPrev||0)) / G.dpsW);
    G.dpsPrev = G.wdmg||0; G.dpsW = 0;
    if (G.dpsShow > (G.dpsPeak || 0)) G.dpsPeak = G.dpsShow;
  }
  if (G.practice || G.training){
    p.hp = p.hpMax;
    for (i = 0; i < G.enemies.length; i++){
      e = G.enemies[i];
      if (!e.training) continue;
      if (e.hp < e.hpMax) e.hp = e.hpMax;
      e.tT = (e.tT || 0) + dt;
      if (e.tT >= 1){
        e.tT = 0;
        var tdps = Math.round(e.tDmg || 0);
        if (tdps > 0) addDmg(e.x + (Math.random()-0.5)*18, e.y - e.r - 24, tdps, true, e);
        e.tDmg = 0;
      }
    }
  }

  /* --- 移动 --- */
  var dx = 0, dy = 0;
  if (keys['a'] || keys['arrowleft']) dx--;
  if (keys['d'] || keys['arrowright']) dx++;
  if (keys['w'] || keys['arrowup']) dy--;
  if (keys['s'] || keys['arrowdown']) dy++;
  var ratio = 1;
  if (JOY.active){
    var jk = Math.min(1, dt*20);
    JOY.dx += (JOY.tx - JOY.dx) * jk;
    JOY.dy += (JOY.ty - JOY.dy) * jk;
    dx = JOY.dx; dy = JOY.dy;
    var jm = Math.sqrt(dx*dx + dy*dy);
    ratio = Math.min(1, jm);
    if (jm > 0.001){ dx /= jm; dy /= jm; } else { dx = 0; dy = 0; ratio = 0; }
  }
  var hadPad = !!(PAD.x || PAD.y);
  if (hadPad){ dx += PAD.x * 1.1; dy += PAD.y * 1.1; }
  if (!JOY.active){
    var km = Math.sqrt(dx*dx + dy*dy);
    ratio = Math.min(1, km);
    if (km > 0.02){ dx /= km; dy /= km; } else { dx = 0; dy = 0; ratio = 0; }
  } else if (hadPad){
    /* 摇杆已经归一过，再叠手柄方向必须重新归一，否则 1 + 1.1 = 2.1 倍速 */
    var jm2 = Math.sqrt(dx*dx + dy*dy);
    if (jm2 > 1e-3){ dx /= jm2; dy /= jm2; }
  }
  /* 摇杆为模拟量：推得越远走得越快，键盘恒为满速 */
  if (ratio > 0.02){
    p.mvx = dx; p.mvy = dy;
    p.vx = dx*p.spd*ratio; p.vy = dy*p.spd*ratio;
    p.x += p.vx*dt; p.y += p.vy*dt;
  } else { p.vx = 0; p.vy = 0; p.mvx = 0; p.mvy = 0; }
  G.half += (boundTarget() - G.half) * Math.min(1, dt*0.55);
  var preX = p.x, preY = p.y, WB = G.half - 16;
  p.x = clamp(p.x, -WB, WB);
  p.y = clamp(p.y, -WB, WB);
  if ((p.x !== preX || p.y !== preY) && G.time > (G.edgeCool || 0)){
    toast(EN_LANG ? 'Map edge reached' : '已抵达地图边界');
    G.edgeCool = G.time + 5;
  }
  if (p.regen > 0 || p.regenBoost > 0){
    /* 临时回血加成是计时 buff：即使此刻满血也必须继续倒计时。
       以前倒计时写在 hp<hpMax 分支里，满血时计时冻结，之后受伤还能白嫖一段回血。 */
    if (p.hp < p.hpMax){
      var rAmt = (p.regen + (p.regenBoost > 0 ? 2.2 : 0))*dt*(modOn('noheal') ? 0.6 : 1);
      healPlayer(rAmt); /* healPlayer 返回的是本次回复量，不能拿来覆盖生命 */
    }
    if (p.regenBoost > 0) p.regenBoost = Math.max(0, p.regenBoost - dt);
  }
  updateModifiers(dt);
  /* 毒圈/猎手/守点可能在本帧直接把玩家打死；gameOver 后再继续刷怪/开火会多跑一帧已结束的局 */
  if (G.state !== 'playing') return;

  /* --- 镜头 --- */
  p.smvx += (p.vx - p.smvx) * Math.min(1, dt*12);
  p.smvy += (p.vy - p.smvy) * Math.min(1, dt*12);
  var tx = p.x + clamp(p.smvx*0.16, -56, 56);
  var ty = p.y + clamp(p.smvy*0.16, -56, 56);
  G.cam.x += (tx - G.cam.x) * Math.min(1, dt*5.5);
  G.cam.y += (ty - G.cam.y) * Math.min(1, dt*5.5);

  /* --- 自动开火 --- */
  var tgt = nearestEnemy(p.x, p.y, p.rng, S.set.aimMode || 'nearest');
  if (tgt){
    p.aim = Math.atan2(tgt.y-p.y, tgt.x-p.x);
    p.cd -= dt;
    if (p.cd <= 0){ p.cd = 1/p.rate; fire(tgt); }
  } else {
    p.cd = Math.min(p.cd, 0.15);
  }

  updateSpawn(dt);

  updateEnemies(dt);
  /* 贴身碰撞可能已经结算死亡；后面的弹幕/刷怪不能再跑 */
  if (G.state !== 'playing') return;
  updateBullets(dt);
  /* 子弹击杀也能触发升级/守关结算：立即停在当前帧，别让冲击波/灼烧在选卡界面背后继续吃经验 */
  if (G.state !== 'playing') return;

  /* --- 敌方子弹 --- */
  for (i=G.ebullets.length-1;i>=0;i--){
    var eb = G.ebullets[i];
    eb.x += eb.vx*dt; eb.y += eb.vy*dt; eb.life -= dt;
    if (G.guard && dist2(eb.x,eb.y,G.guard.x,G.guard.y) < (G.guard.r+eb.r+6)*(G.guard.r+eb.r+6)){
      guardHit(eb.dmg * 0.85);
      burst(eb.x, eb.y, '#a8d0c2', 120, 5);
      swapDrop(G.ebullets, i);
      continue;
    }
    if (dist2(eb.x,eb.y,p.x,p.y) < (p.r+eb.r)*(p.r+eb.r)){
      swapDrop(G.ebullets, i);
      /* 首领/双生小首领的弹幕要能记到具体首领，不能一律算成“远程小怪” */
      var _ebD = null;
      if (eb.bk){
        for (var _ebi=0; _ebi<BDEF.length; _ebi++){ if (BDEF[_ebi].key === eb.bk){ _ebD = BDEF[_ebi]; break; } }
      }
      var _ebB = _ebD ? {boss:true, bossDef:_ebD, phase:(eb.bp || 1)} : null;
      if (damagePlayer(eb.dmg, _ebB ? 'boss' : 'shooter', _ebB)) return;
      continue;
    }
    if (eb.life <= 0) swapDrop(G.ebullets, i);
  }

  /* --- 冲击波 --- */
  if (p.shock > 0){
    G.shockT -= dt;
    if (G.shockT <= 0){
      G.shockT = 3.5;
      var R = (118 + 26*p.shock) * (p.shockR || 1);
      G.rings.push({x:p.x, y:p.y, r:10, mx:R, life:0.45, max:0.45, col:P.cyRGB});
      for (j=0;j<G.enemies.length;j++){
        var se = G.enemies[j];
        if (!se.dead && dist2(p.x,p.y,se.x,se.y) < R*R){
          hitEnemy(se, pdmg()*1.6*p.shock, false);
          if (G.state !== 'playing') return;
        }
      }
      tone(300, 0.22, 'sine', 0.05);
    }
  }

  /* --- 灼烧领域 --- */
  if (p.aura > 0){
    G.auraT -= dt;
    if (G.auraT <= 0){
      G.auraT = 0.5;
      var AR = (96 + 14*p.aura) * (p.auraR || 1);
      for (j=0;j<G.enemies.length;j++){
        var ae = G.enemies[j];
        if (!ae.dead && dist2(p.x,p.y,ae.x,ae.y) < AR*AR){
          hitEnemy(ae, pdmg()*0.55*p.aura, false);
          if (G.state !== 'playing') return;
        }
      }
    }
  }

  /* --- 清理尸体 --- */
  /* 倒序 splice 每删一只都要把后面的元素整体前移，后期一帧死几十只时纯属白搬。
     改成写指针原地压缩：一趟 O(n)、零分配，顺序不变 */
  var aliveN = 0, ensArr = G.enemies, ensW = 0, ensLen = ensArr.length;
  for (i=0;i<ensLen;i++){
    var ensE = ensArr[i];
    if (ensE.dead) continue;
    ensArr[ensW++] = ensE; aliveN++;
  }
  if (ensW < ensLen) ensArr.length = ensW;
  /* 场上次显示真实存活数：直接读 length 会把本帧刚死的尸体算进去，高 DPS 时数字虚高 */
  G.aliveN = aliveN;
  separateEnemies();

  /* --- 经验晶体 --- */
  /* magnet 判定提到循环外：满屏几百颗晶体时，每颗每帧查一次异变表是白烧；距离也改平方比较，只在真要移动时开方 */
  var gMagT = modOn('magnet') ? 0.35 : 1.25;
  var gCol2 = p.collect * p.collect;
  for (i=G.gems.length-1;i>=0;i--){
    var g = G.gems[i];
    g.age = (g.age || 0) + dt;
    var gd2 = dist2(g.x,g.y,p.x,p.y);
    if (gd2 < gCol2 || g.age > gMagT) g.pull = true;
    var gd = 0;
    if (g.pull){
      gd = Math.sqrt(gd2);
      var gv = Math.max(340, p.spd*1.8) + Math.max(0, p.collect - gd) * 5;
      g.x += (p.x-g.x)/(gd||1)*gv*dt;
      g.y += (p.y-g.y)/(gd||1)*gv*dt;
      /* 用移动后的距离判定：否则高速/掉帧时会先穿过拾取半径、下一帧才吃掉，
         看起来像“晶体在人物身上绕了一圈”。 */
      gd2 = dist2(g.x, g.y, p.x, p.y);
    }
    if (gd2 < 676){
      swapDrop(G.gems, i);
      addExp(g.v);
      if (G.state !== 'playing') return;
    }
  }

  /* --- 补给 --- */
  /* 满级清磁铁必须放在遍历之外执行：遍历中删元素会让下标错位/读到空槽 */
  flushPurgedMagnets();
  for (i=G.pickups.length-1;i>=0;i--){
    var pk = G.pickups[i];
    if (!pk) continue;
    pk.t += dt;
    var pd = Math.sqrt(dist2(pk.x,pk.y,p.x,p.y));
    if (pk.t > 2.5 && pd > 26){
      var pkv = 300 + (pd - 26) * 2;
      pk.x += (p.x-pk.x)/(pd||1) * pkv * dt;
      pk.y += (p.y-pk.y)/(pd||1) * pkv * dt;
      pd = Math.sqrt(dist2(pk.x,pk.y,p.x,p.y));
    }
    if (pd < 30){
      if (pk.type === 'med'){
        /* 医疗包拾取时只按实际缺口回血，飘字也必须是真实回复量：
           原来固定显示 +25% 上限，满血边缘拾取只回 1 点却飘出 +250，读数明显骗人 */
        var _medHeal = Math.max(0, Math.min(p.hpMax - p.hp, p.hpMax*0.25));
        p.hp = Math.min(p.hpMax, p.hp + _medHeal);
        if (_medHeal > 0) addDmg(p.x, p.y-30, _medHeal, true);
      } else if (pk.type === 'magnet'){
        for (j=0;j<G.gems.length;j++) G.gems[j].pull = true;
        var mt2 = PNow();
        if (!window.__magT || mt2 - window.__magT > 4000){ window.__magT = mt2; toast(EN_LANG ? 'XP magnet' : '经验磁铁'); }
      } else if (pk.type === 'chest'){
        p.hp = Math.min(p.hpMax, p.hp + p.hpMax*0.15);
        if (p.level >= LEVEL_CAP){
          coinAdd(80);
          toast(EN_LANG ? 'Supply crate · +80 Gold' : '补给箱 · +80 金币');
        } else {
          toast(EN_LANG ? 'Supply crate' : '补给箱');
          addExp(p.expNext);
        }
      }
      swapDrop(G.pickups, i);
      sfx('coin');
      if (G.state !== 'playing') return;
      continue;
    }
    if (pk.t > 12) swapDrop(G.pickups, i);
  }
  /* 箱子在本帧升到满级时标记会在这里落下，下一帧开头再清一次 */
  flushPurgedMagnets();

  /* --- 粒子 / 数字 / 环 --- */
  /* 粒子寿命只有 0.2~0.55s，满屏 240 颗时每帧要死几十个。
     倒序 splice 每删一颗都要把后面的元素整体往前搬，这里改成写指针原地压缩：
     一趟遍历、零额外分配、顺序不变 */
  var pn = 0, pats = G.parts, plen = pats.length, pool = G.partPool;
  for (i=0;i<plen;i++){
    var pt = pats[i];
    pt.x += pt.vx*dt; pt.y += pt.vy*dt;
    pt.vx *= 0.92; pt.vy *= 0.92;
    pt.life -= dt;
    if (pt.life > 0){ pats[pn++] = pt; continue; }
    if (pool && pool.length < 400) pool.push(pt);
  }
  pats.length = pn;
  /* 飘字数量随击杀/受击暴涨，倒序 splice 每删一条都要搬后面的元素；
     同粒子一样改成写指针原地压缩，一趟遍历、零额外分配。 */
  var dnN = 0, dms = G.dmgs;
  for (i=0;i<dms.length;i++){
    var dn = dms[i];
    dn.t += dt; dn.y -= 34*dt;
    if (dn.t >= dn.life){
      dn.ent = null;   /* 断开与敌人的绑定，避免下次受伤写进这枚已消失的飘字 */
      continue;
    }
    dms[dnN++] = dn;
  }
  dms.length = dnN;
  var rgN = 0, rgs = G.rings;
  for (i=0;i<rgs.length;i++){
    var rg = rgs[i];
    /* 兜底：老格式（只有 t / max=半径）的环补上 life 与 mx，否则 NaN 会让它永不回收 */
    if (typeof rg.life !== 'number' || !isFinite(rg.life)) rg.life = (typeof rg.t === 'number' ? rg.t : 0.8);
    if (typeof rg.mx !== 'number' || !isFinite(rg.mx)) rg.mx = (rg.max > 8 ? rg.max : (rg.r || 0));
    if (typeof rg.max !== 'number' || !isFinite(rg.max) || rg.max > 8) rg.max = rg.life;
    rg.life -= dt;
    rg.r += (rg.mx-rg.r) * Math.min(1, dt*14);
    /* 视野外的环即使扩到最大半径也看不见：直接丢掉，省掉后续帧的扩张与描边 */
    var rhw = VW*0.5/VZ + 40, rhh = VH*0.5/VZ + 40;
    var rmax = (typeof rg.mx === 'number' && rg.mx > rg.r) ? rg.mx : rg.r;
    if (Math.abs(rg.x - G.cam.x) - rmax > rhw || Math.abs(rg.y - G.cam.y) - rmax > rhh) continue;
    if (!isFinite(rg.r) || rg.life <= 0) continue;
    rgs[rgN++] = rg;
  }
  rgs.length = rgN;
}

/* ================= 绘制 ================= */
var SEP_OFFS = [[1,0],[0,1],[1,1],[-1,1]];
/* 分离网格键不能再用 kx*1024+ky：导入/手改档可以把 G.half 写到 1e5，
   坐标除以 64 后 ky 会超过 1024，和相邻 kx 的键撞成同一格，造成错误的推挤。
   和 GRID.gKey 一样把两个轴都偏移后放大，覆盖到 ±1e5 的世界范围。 */
function sepKey(cx, cy){ return (cx + 1024) * 4096 + (cy + 1024); }
/* 分离计算每帧都要建一张格子表，这里把表和桶都留着复用，只清键与长度 */
var SEP_GRID = Object.create(null), SEP_KEYS = [], SEP_POOL = [];
var SEP_CELLS = [], SEP_CXS = [], SEP_CYS = [];
function separateEnemies(){
  var arr = G.enemies, n = arr.length;
  if (n < 2) return;
  var CS = 64;
  /* 整数键 + 预存坐标：原来每帧要拼 200 个 "x,y" 字符串再 split 回来，纯浪费。
     表、桶、坐标数组全部复用，每帧只做清空 */
  var grid = SEP_GRID, keys = SEP_KEYS, pool = SEP_POOL;
  var cells = SEP_CELLS, cxs = SEP_CXS, cys = SEP_CYS;
  /* 用赋值 null 代替 delete：delete 会让这个热点对象反复退回字典模式，
     而这里可能的格子键是有限的（世界坐标除以 64），留着键不会无限增长 */
  for (var kz=0; kz<keys.length; kz++) grid[keys[kz]] = null;
  keys.length = 0; cells.length = 0; cxs.length = 0; cys.length = 0;
  var np = 0;
  for (var i=0;i<n;i++){
    var a = arr[i];
    if (a.dead) continue;
    if (typeof a.x !== 'number' || typeof a.y !== 'number' || !isFinite(a.x) || !isFinite(a.y)) continue;
    var kx = (Math.floor(a.x / CS) + 512), ky = (Math.floor(a.y / CS) + 512);
    var key = sepKey(kx, ky);
    var cell = grid[key];
    if (cell){ cell.push(a); }
    else {
      var bucket = pool[np] || (pool[np] = []);
      np++;
      bucket.length = 0;
      bucket.push(a);
      grid[key] = bucket; keys.push(key);
      cells.push(bucket); cxs.push(kx); cys.push(ky);
    }
  }
  for (var ci=0; ci<cells.length; ci++){
    var here = cells[ci], cx = cxs[ci], cy = cys[ci];
    for (var ai=0; ai<here.length; ai++){
      for (var bi=ai+1; bi<here.length; bi++) resolvePair(here[ai], here[bi]);
    }
    for (var oi=0; oi<4; oi++){
      var other = grid[sepKey(cx + SEP_OFFS[oi][0], cy + SEP_OFFS[oi][1])];
      if (!other) continue;
      for (var a2=0; a2<here.length; a2++){
        for (var b2=0; b2<other.length; b2++) resolvePair(here[a2], other[b2]);
      }
    }
  }
}

function resolvePair(A, B){
  if (A.dead || B.dead) return;
  var dx = B.x - A.x, dy = B.y - A.y;
  var rr = (A.r + B.r) * 0.9;
  var d2 = dx*dx + dy*dy;
  if (d2 > 0.01 && d2 < rr*rr){
    var d = Math.sqrt(d2), k = (rr - d) / d * 0.5;
    A.x -= dx*k; A.y -= dy*k;
    B.x += dx*k; B.y += dy*k;
  }
}

var _GRID_SKIN = null, _GRID_HX = false;
function drawAirMotes(){
  if (DRAW_LOWQ) return;
  ctx.fillStyle = 'rgba(216,180,92,0.10)';
  /* 10 颗尘埃合成一条 path 一次 fill：原来 10 次 fillRect 在 DPR=2 时要跑 10 次栅格化 */
  ctx.beginPath();
  for (var i=0;i<10;i++){
    var mx = ((G.time*7 + i*137) % (VW + 80)) - 40;
    var my = ((G.time*11 + i*211) % (VH + 80)) - 40 + Math.sin(G.time*1.2 + i)*8;
    ctx.rect(mx, my, 1.4, 1.4);
  }
  ctx.fill();
}

function drawGrid(camX, camY){
  var step = 96;
  if (_GRID_SKIN !== SKIN){ _GRID_SKIN = SKIN; _GRID_HX = (SKIN === 'huaxia'); }
  if (_GRID_HX){
    /* 斜方格席纹，比直网格更接近国风织物 */
    var gy0 = Math.floor((camY - VH/2 - step*2)/step)*step;
    var gy1 = camY + VH/2 + step;
    var gx0 = Math.floor((camX - VW/2 - step*2)/step)*step;
    var gx1 = camX + VW/2 + step;
    ctx.strokeStyle = P.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (var d=gx0-step*2; d<=gx1+step*2; d+=step){
      ctx.moveTo(d, gy0); ctx.lineTo(d + (gy1-gy0), gy1);
      ctx.moveTo(d, gy0); ctx.lineTo(d - (gy1-gy0), gy1);
    }
    ctx.stroke();
    return;
  }
  var x0 = Math.floor((camX - VW/2)/step)*step;
  var y0 = Math.floor((camY - VH/2)/step)*step;
  var x1 = camX + VW/2, y1 = camY + VH/2;
  ctx.strokeStyle = P.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (var x=x0;x<=x1;x+=step){ ctx.moveTo(x,y0); ctx.lineTo(x,y1); }
  for (var y=y0;y<=y1;y+=step){ ctx.moveTo(x0,y); ctx.lineTo(x1,y); }
  ctx.stroke();
}

/* 装饰几何静态：局部顶点按 rot 旋转再平移到世界坐标，合并成一份 Path2D，每帧只 fill/stroke（原每装饰 7 条命令）。 */
function decoLocal(d, huaxia){
  if (d._p && d._pk === SKIN) return;
  var p2 = new Path2D();
  if (huaxia){
    for (var k2=0;k2<d.n;k2++){
      var a2 = k2*Math.PI*2/d.n;
      var rr2 = (k2 % 2 === 0) ? d.r : d.r*0.40;
      p2.lineTo(Math.cos(a2)*rr2, Math.sin(a2)*rr2*0.62);
    }
  } else {
    for (var k=0;k<d.n;k++){
      var a = k*Math.PI*2/d.n;
      p2.lineTo(Math.cos(a)*d.r, Math.sin(a)*d.r*0.72);
    }
  }
  p2.closePath();
  d._p = p2; d._pk = SKIN;
  if (huaxia){
    var pb = new Path2D();
    pb.moveTo(-d.r*0.45, d.r*0.1); pb.lineTo(0, -d.r*0.42); pb.lineTo(d.r*0.4, d.r*0.06);
    d._pb = pb;
  }
}
function buildDecoBake(){
  var huaxia = (SKIN === 'huaxia');
  var main = new Path2D(), extra = new Path2D();
  for (var i=0;i<G.deco.length;i++){
    var d = G.deco[i];
    decoLocal(d, huaxia);
    var co = Math.cos(d.rot), si = Math.sin(d.rot);
    var m = new DOMMatrix([co, si, -si, co, d.x, d.y]);
    main.addPath(d._p, m);
    if (huaxia && d._pb) extra.addPath(d._pb, m);
  }
  G._decoBk = {key: SKIN + '|' + (G.theme || 0), main: main, extra: extra, th: THEME[G.theme || 0]};
}
function drawDeco(camX, camY){
  var key = SKIN + '|' + (G.theme || 0);
  if (!G._decoBk || G._decoBk.key !== key) buildDecoBake();
  var b = G._decoBk;
  if (SKIN === 'huaxia'){
    /* 水墨山石：起伏棱角 + 皴笔，不作团状云块 */
    ctx.fillStyle = 'rgba(24,21,16,0.9)';
    ctx.fill(b.main);
    /* 两条大路径描边在低画质下省掉：山石轮廓还在，只是没有皴笔与金边 */
    if (!DRAW_LOWQ){
      ctx.strokeStyle = P.rgba(P.dimRGB, 0.2);
      ctx.lineWidth = 1;
      ctx.stroke(b.main);
      ctx.strokeStyle = P.rgba(P.amRGB, 0.12);
      ctx.stroke(b.extra);
    }
  } else {
    ctx.fillStyle = b.th.fill;
    ctx.fill(b.main);
    /* 青瓷的描边同样只是装饰：低画质/省电下要一起省掉，
       否则省电模式在默认皮肤下仍会逐帧描一遍整屏装饰路径 */
    if (!DRAW_LOWQ){
      ctx.strokeStyle = b.th.line;
      ctx.lineWidth = 1;
      ctx.stroke(b.main);
    }
  }
}

function drawDust(camX, camY){
  /* 低画质/省电下这层纯装饰最先砍：40 颗的合批与插值都不便宜，玩家几乎看不出少了 */
  if (DRAW_LOWQ) return;
  /* 尘埃同样合批：透明度量化到 5 档，40 颗只留几次 fill */
  dotReset();
  for (var i=0;i<G.dust.length;i++){
    var d = G.dust[i];
    if (Math.abs(d.x-camX) > VW/2+20 || Math.abs(d.y-camY) > VH/2+20) continue;
    dotAdd('#7ce8d4', d.x, d.y, d.r, Math.round((0.3 + Math.sin(G.time*1.6 + d.a)*0.18)*10)/10);
  }
  dotFlush();
}

var POLY = (function(){
  function ring(n, k, rot){
    var arr = [];
    for (var i=0;i<n;i++){ var a = i*Math.PI/rot; arr.push([Math.cos(a)*k, Math.sin(a)*k]); }
    return arr;
  }
  return {
    miniE: ring(12, 1, 6), miniI: ring(12, 0.7, 6),
    bossE: ring(16, 1, 8), bossI: ring(16, 0.72, 8),
    hex: ring(6, 1, 3)
  };
})();

/* 入场冲击波的径向渐变按「半径档 + 进度档」缓存：
   以前每个入场敌人每帧都 createRadialGradient + 两次字符串拼接，
   一波怪同时入场就是几百个渐变对象，全变成 GC 垃圾 */
var INTRO_GRAD = {}, INTRO_GRAD_N = 0;
function introSweep(r, ip){
  var key = Math.round(r) + '_' + Math.round(ip * 16);
  var o = INTRO_GRAD[key];
  if (o) return o;
  var swR = r + 6 + ip * r * 3.4;
  var sg = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, swR);
  sg.addColorStop(0, 'rgba(255,240,210,0)');
  sg.addColorStop(0.55, 'rgba(255,214,150,' + (0.16 * (1 - ip)).toFixed(2) + ')');
  sg.addColorStop(1, 'rgba(255,170,120,0)');
  o = { g: sg, swR: swR, sc: 'rgba(255,255,255,' + (0.55 * (1 - ip)).toFixed(2) + ')' };
  if (INTRO_GRAD_N < 240){ INTRO_GRAD[key] = o; INTRO_GRAD_N++; }
  return o;
}

/* 精英/吐酸/首领光环按三种颜色分三组 path 各描一次（原每只各一次 beginPath+arc+stroke，满屏精英上百次）。 */
var _ringB = [], _ringE = [], _ringS = [];
/* 相机矩阵（draw 内每帧算一次）：敌人逐个 setTransform 用，
   省掉每只一次 save/translate/rotate/restore 四次状态栈操作 */
var ENK = 1, ENTX = 0, ENTY = 0;
function camReset(){ ctx.setTransform(ENK, 0, 0, ENK, ENTX, ENTY); }

/* 圆点合批：同色/同透明度的圆合成一条 path，一次 fill。
   敌人中心高光、尘埃、粒子都走这里，减少大量 beginPath+fill 调用 */
var _dotMap = Object.create(null), _dotKeys = [], _dotMeta = Object.create(null);
var _gemBuckets = [[],[],[]];
var _GEM_COLS = ['rgba(240,180,41,0.74)','rgba(240,180,41,0.86)','rgba(240,180,41,0.97)'];
var _ebBk = [[],[],[]];
function dotReset(){
  for (var i=0;i<_dotKeys.length;i++) _dotMap[_dotKeys[i]].length = 0;
}
function dotAdd(col, x, y, r, alpha){
  var key = (alpha === undefined) ? col : (col + '|' + alpha);
  var a = _dotMap[key];
  if (!a){ a = _dotMap[key] = []; _dotKeys.push(key); _dotMeta[key] = { c: col, a: alpha }; }
  a.push(x, y, r);
}
/* 冲击环合批：同来源色 + 同透明度档的环合成一条 path，一次描边；
   视野外的环在 update 里直接丢弃，不再扩张也不再描边 */
var _rngG = Object.create(null), _rngK = [], _rngMeta = Object.create(null);
function ringReset(){
  for (var i=0;i<_rngK.length;i++) _rngG[_rngK[i]].length = 0;
}
function ringAdd(x, y, r, col, alpha){
  var ab = Math.round(alpha*4)/4;
  if (ab <= 0) return;
  var key = col + '|' + ab;
  var a = _rngG[key];
  if (!a){ a = _rngG[key] = []; _rngK.push(key); _rngMeta[key] = { c: col, a: ab, s: P.rgba(col, ab) }; }
  a.push(x, y, r);
}
function ringFlush(){
  for (var i=0;i<_rngK.length;i++){
    var key = _rngK[i], a = _rngG[key], mt = _rngMeta[key];
    if (!a.length) continue;
    ctx.strokeStyle = mt.s;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (var j=0;j<a.length;j+=3){
      ctx.moveTo(a[j] + a[j+2], a[j+1]);
      ctx.arc(a[j], a[j+1], a[j+2], 0, 6.28);
    }
    ctx.stroke();
  }
}

/* 血条合批：受伤的小怪每帧各画两次 fillRect + 一次 camReset，
   满屏残血时是几百次调用；改成先记账，最后按三种颜色各画一条 path */
var _barB = [], _barE = [], _barD = [];
var _barG = null, _barC = null;
var _visE = [];
function drawBars(){
  /* 空场/菜单帧没有任何血条：原来仍会执行 beginPath + 两次整屏 fill */
  if (!_barB.length && !_barE.length && !_barD.length) return;
  if (!_barG){ _barG = [_barB, _barE, _barD]; _barC = [P.red, P.am, P.dim]; }
  var groups = _barG, cols = _barC;
  var gi, ar, j;
  ctx.beginPath();
  for (gi=0; gi<3; gi++){
    ar = groups[gi];
    if (!ar.length) continue;
    for (j=0;j<ar.length;j+=4) ctx.rect(ar[j], ar[j+1], ar[j+2], 4);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fill();
  for (gi=0; gi<3; gi++){
    ar = groups[gi];
    if (!ar.length) continue;
    ctx.beginPath();
    for (j=0;j<ar.length;j+=4){
      var ww = ar[j+2]*ar[j+3];
      if (ww > 0.5) ctx.rect(ar[j], ar[j+1], ww, 4);
    }
    ctx.fillStyle = cols[gi]; ctx.fill();
  }
  _barB.length = 0; _barE.length = 0; _barD.length = 0;
}

function dotFlush(){
  for (var i=0;i<_dotKeys.length;i++){
    var key = _dotKeys[i], a = _dotMap[key], mt = _dotMeta[key];
    if (!a.length) continue;
    ctx.globalAlpha = mt.a === undefined ? 1 : mt.a;
    ctx.beginPath();
    for (var j=0;j<a.length;j+=3){ ctx.moveTo(a[j] + a[j+2], a[j+1]); ctx.arc(a[j], a[j+1], a[j+2], 0, 6.28); }
    ctx.fillStyle = mt.c;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawEnemyRings(camX, camY){
  var b = _ringB, el = _ringE, sh = _ringS;
  b.length = 0; el.length = 0; sh.length = 0;
  _visE.length = 0;
  if (!G.enemies || !G.enemies.length) return;
  var wx = VW/2+96, wy = VH/2+96;
  for (var i=0;i<G.enemies.length;i++){
    var e = G.enemies[i];
    if (Math.abs(e.x-camX) > wx || Math.abs(e.y-camY) > wy) continue;
    _visE.push(e);
    if (e.boss) b.push(e);
    else if (e.elite) el.push(e);
    else if (e.shoot || e.type === 'shooter') sh.push(e);
  }
  if (b.length){ ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 2.5; ringStroke(b, 3.5); }
  if (el.length){ ctx.strokeStyle = 'rgba(255,209,102,0.85)'; ctx.lineWidth = 1.6; ringStroke(el, 3.5); }
  if (sh.length){ ctx.strokeStyle = 'rgba(255,92,122,0.9)'; ctx.lineWidth = 1.6; ringStroke(sh, 3.5); }
}
function ringStroke(list, pad){
  ctx.beginPath();
  for (var i=0;i<list.length;i++){
    var e = list[i], r = e.r + pad;
    ctx.moveTo(e.x + r, e.y);   /* 不先 moveTo，arc 会把上一个圆的终点连过来 */
    ctx.arc(e.x, e.y, r, 0, 6.28);
  }
  ctx.stroke();
}

/* 敌人形状画在给定 ctx（原点=中心，单位=世界坐标）；drawEnemy 按「形状+颜色+尺寸+DPR」预渲染精灵，之后每帧只剩 setTransform+drawImage。 */
function paintEnemy(c, e, col, eGlow){
  if (e.mini){
    c.beginPath();
    for (var mk=0;mk<12;mk++){
      var mv = (mk%2===0) ? POLY.miniE[mk] : POLY.miniI[mk];
      c.lineTo(mv[0]*e.r, mv[1]*e.r);
    }
    c.closePath();
    c.fillStyle = 'rgba(74,20,18,0.95)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 3; c.stroke();
    if (eGlow){ c.beginPath(); c.arc(0, 0, e.r*0.24, 0, 6.28); c.fillStyle = col; c.fill(); }
  } else if (e.boss){
    c.beginPath();
    for (var k=0;k<16;k++){
      var kv = (k%2===0) ? POLY.bossE[k] : POLY.bossI[k];
      c.lineTo(kv[0]*e.r, kv[1]*e.r);
    }
    c.closePath();
    c.fillStyle = 'rgba(40,14,12,0.92)';
    c.fill();
    c.strokeStyle = col; c.lineWidth = 3; c.stroke();
    if (eGlow){ c.beginPath(); c.arc(0, 0, e.r*0.26, 0, 6.28); c.fillStyle = col; c.fill(); }
    c.beginPath(); c.arc(0,0,e.r*1.12,0,6.28);
    c.strokeStyle = 'rgba(255,255,255,0.1)'; c.lineWidth = 1.5; c.stroke();
  } else if (e.shape === 'hex'){
    c.beginPath();
    for (var h=0;h<6;h++){ var hv = POLY.hex[h]; c.lineTo(hv[0]*e.r, hv[1]*e.r); }
    c.closePath();
    c.fillStyle = 'rgba(18,38,28,0.85)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 2; c.stroke();
    if (eGlow){ c.beginPath(); c.arc(0, 0, e.r*0.3, 0, 6.28); c.fillStyle = col; c.fill(); }
  } else if (e.shape === 'tri'){
    c.beginPath();
    c.moveTo(0,-e.r*1.5); c.lineTo(e.r,e.r); c.lineTo(-e.r,e.r);
    c.closePath();
    c.fillStyle = 'rgba(44,22,16,0.9)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 2; c.stroke();
  } else if (e.shape === 'box'){
    c.fillStyle = e.elite ? 'rgba(48,36,10,0.92)' : 'rgba(28,34,38,0.9)';
    c.strokeStyle = col; c.lineWidth = 2.5;
    c.beginPath(); c.rect(-e.r,-e.r,e.r*2,e.r*2); c.fill(); c.stroke();
    c.beginPath(); c.rect(-e.r*0.45,-e.r*0.45,e.r*0.9,e.r*0.9);
    c.strokeStyle = P.rgba(P.inkRGB,0.35); c.lineWidth = 1.5; c.stroke();
  } else if (e.shape === 'dia'){
    c.beginPath();
    c.moveTo(0,-e.r*1.25); c.lineTo(e.r*1.25,0); c.lineTo(0,e.r*1.25); c.lineTo(-e.r*1.25,0);
    c.closePath();
    c.fillStyle = 'rgba(44,18,30,0.9)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 2; c.stroke();
    if (eGlow){ c.beginPath(); c.arc(0, 0, e.r*0.28, 0, 6.28); c.fillStyle = col; c.fill(); }
  } else {
    c.beginPath(); c.arc(0,0,e.r,0,6.28);
    c.fillStyle = 'rgba(34,40,18,0.9)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 1.6; c.stroke();
  }
}

/* 玩家子弹精灵：朝 +x 方向烘一张，绘制时按弹道角度旋转。
   尾焰画在中心左侧，跟着方向自然拖在后面 */
var _bSprC = Object.create(null), _bSprN = 0;
function bulletSprite(r, skin){
  var key = skin + '|' + (Math.round(r*20)/20).toFixed(2) + '|' + ENK.toFixed(2);
  var got = _bSprC[key];
  if (got) return got;
  var half = Math.ceil(r * ENK * 3.2), sz = half*2;
  if (sz > 256) return null;
  var cn = document.createElement('canvas');
  cn.width = cn.height = sz;
  var c2 = cn.getContext('2d');
  c2.translate(sz*0.5, sz*0.5);
  c2.scale(ENK, ENK);
  try{
    if (skin === 'huaxia'){
      c2.fillStyle = P.rgba(P.amRGB, 0.16);
      c2.beginPath(); c2.ellipse(-r*0.15, 0, r*0.85, r*1.7, 0, 0, 6.28); c2.fill();
      c2.beginPath();
      c2.moveTo(r*0.55, 0); c2.lineTo(-r*0.1, r*0.62);
      c2.lineTo(-r*0.55, 0); c2.lineTo(-r*0.1, -r*0.62);
      c2.closePath();
      c2.fillStyle = 'rgba(252,244,220,0.96)'; c2.fill();
      c2.strokeStyle = P.rgba(P.amRGB, 0.85); c2.lineWidth = 1; c2.stroke();
    } else {
      c2.fillStyle = P.rgba(P.amRGB, 0.3);
      c2.beginPath(); c2.arc(-r, 0, r*1.7, 0, 6.28); c2.fill();
      c2.fillStyle = 'rgba(255,224,160,0.96)';
      c2.beginPath(); c2.arc(0, 0, r, 0, 6.28); c2.fill();
    }
  }catch(err){ return null; }
  if (_bSprN > 24){ _bSprC = Object.create(null); _bSprN = 0; }
  got = _bSprC[key] = {c: cn, size: sz};
  _bSprN++;
  return got;
}

/* 精灵缓存：key 里带 ENK（DPR×缩放），窗口尺寸变了自然换一批，读到的永远是 1:1 像素，
   不会出现整屏被放大后糊掉的问题 */
var _sprC = new Map();   /* 精灵缓存：LRU，命中即移到队尾；同时受张数与字节数双限 */
var _sprB = 0;           /* 精灵缓存总字节数（size²×4），首领大图很占内存 */
var SPR_PAD = 8;   /* 设备像素留白，给描边外扩 */
function enemySprite(e, col, eGlow){
  /* key 挂在怪身上复用：同屏几百只时，每帧每只拼 ~60 字符的 key 是全场景最大的字符串分配源，
     只有受击闪白（col 变白）、半径变化、换皮肤/改窗口时才需要重拼 */
  if (e._sk === undefined || e._skR !== e.r || e._skENK !== ENK || e._skCol !== col || e._skShape !== e.shape
      || e._skE !== (e.elite?1:0) + (e.boss?1:0) || e._skGlow !== eGlow){
    e._skR = e.r; e._skENK = ENK; e._skCol = col; e._skShape = e.shape; e._skE = (e.elite?1:0) + (e.boss?1:0); e._skGlow = eGlow;
    e._sk = e.shape + '|' + col + '|' + (e.elite ? 1 : 0) + '|' + (e.boss ? 1 : 0)
          + '|' + (eGlow ? 1 : 0) + '|' + Math.round(e.r) + '|' + ENK.toFixed(2);
  }
  var key = e._sk;
  var got = _sprC.get(key);
  if (got){ _sprC.delete(key); _sprC.set(key, got); return got; }
  var halfD = Math.ceil(e.r * ENK), szD = halfD*2 + SPR_PAD*2;
  if (szD > 512) return null;              /* 极端尺寸就别缓存了，直接走原路径 */
  var cn = document.createElement('canvas');
  cn.width = cn.height = szD;
  var c2 = cn.getContext('2d');
  c2.translate(szD*0.5, szD*0.5);
  c2.scale(ENK, ENK);
  try { paintEnemy(c2, e, col, eGlow); } catch(err){ return null; }
  /* 双限：张数 96，字节 8MB。大精灵（首领/精英）重画一次要几十条路径，
     所以淘汰时扫队首若干张、挑最小的一张，小图重建便宜 */
  while (_sprC.size >= 96 || _sprB > 8388608){
    if (_sprC.size <= 1) break;
    var it = _sprC.keys(), kn = it.next(), victim = kn.value, vSz = _sprC.get(victim).size;
    for (var pi=0; pi<8; pi++){
      var nx = it.next(); if (nx.done) break;
      var sz2 = _sprC.get(nx.value).size;
      if (sz2 < vSz){ victim = nx.value; vSz = sz2; }
    }
    _sprB -= vSz * vSz * 4;
    _sprC.delete(victim);
  }
  got = {c: cn, size: szD};
  _sprB += szD * szD * 4;
  _sprC.set(key, got);
  return got;
}

var _diN = 0;   /* 本帧敌方精灵 drawImage 次数，性能面板用 */
/* 精灵缓存近似占用：每张按 size²×4 字节算，首领大图能占几 MB，光看张数看不出来 */
function sprMem(){
  var b = _sprB;
  return b < 1048576 ? (Math.round(b/1024) + 'KB') : ((b/1048576).toFixed(1) + 'MB');
}

function drawEnemy(e){
  /* 矩阵直接算到位：相机 × 平移 × 旋转，一次 setTransform 取代原本的
     save/translate/rotate/restore 四步 */
  var lowq = DRAW_LOWQ;
  var ang;
  /* 低画质先判、后算角：普通怪不旋转时连 atan2/rot 都不用取 */
  if (lowq && !e.boss) ang = 0;
  else if (e.mini) ang = e.rot*0.25;
  else if (e.boss) ang = e.rot*0.2;
  else if (e.shape === 'hex') ang = e.rot;
  else if (e.shape === 'tri') ang = Math.atan2(G.player.y-e.y, G.player.x-e.x) + Math.PI/2;
  else if (e.shape === 'box') ang = e.rot*0.35;
  else if (e.shape === 'dia') ang = e.rot*0.5;
  else ang = 0;
  /* 低画质/省电：普通怪不旋转 + 受击不换白帧。
     旋转省一对三角函数；白闪原本会让每只受击怪重拼一个精灵 key、往 LRU 里插一张新图，
     清屏后这些白图全成垃圾。低画质下直接沿用本色，血条已经够表达受击 */
  var ca, sa;
  if (ang === 0){ ca = 1; sa = 0; } else { ca = Math.cos(ang); sa = Math.sin(ang); }
  ctx.setTransform(ENK*ca, ENK*sa, -ENK*sa, ENK*ca, ENK*e.x + ENTX, ENK*e.y + ENTY);
  var _flashRing = e.hurt > 0 && !lowq && !e.boss && !e.elite;
  var col = (e.hurt > 0 && !lowq && (e.boss || e.elite)) ? '#ffffff' : e.col;
  /* 普通怪的中心高光只有 2~4px，被描边色压住基本看不见，却要占一条 arc + moveTo；
     精英/首领/迷你体和受击闪白才保留 */
  var eGlow = !!(e.elite || e.boss || e.mini || (e.hurt > 0 && !lowq));

  if (e.introT > 0){
    /* 入场定格：由内向外推开的冲击波 + 光环（渐变走缓存，见 introSweep） */
    var ip = 1 - Math.max(0, Math.min(1, e.introT / 0.6));
    var iv = introSweep(e.r, ip);
    ctx.fillStyle = iv.g;
    ctx.beginPath(); ctx.arc(0, 0, iv.swR, 0, 6.28); ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, e.r + 6 + ip * e.r * 2.2, 0, 6.28);
    ctx.strokeStyle = iv.sc;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  var spr = enemySprite(e, col, eGlow);
  if (spr){
    _diN++;
    var wsz = spr.size / ENK;
    ctx.drawImage(spr.c, -wsz*0.5, -wsz*0.5, wsz, wsz);
    /* 低画质不再烘焙白闪精灵，改用一圈细描边表达受击：一条 arc 比重画精灵便宜得多 */
    if ((lowq || _flashRing) && e.hurt > 0){
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, e.r + 1, 0, 6.2832); ctx.stroke();
    }
  } else {
    paintEnemy(ctx, e, col, eGlow);   /* 尺寸超 512 或首帧绘制失败，退回直接画 */
  }

  /* 首领弱点与阶段光环：回到世界坐标画，避免跟着本体旋转变成斜椭圆 */
  if (e.boss && e.wpR){
    camReset();
    var wpv = bossWeakPos(e);
    var wpr = e.wpR * (1 + Math.sin(G.time*5 + (e.uid || 0))*0.08);
    ctx.fillStyle = 'rgba(240,201,106,0.18)';
    ctx.beginPath(); ctx.arc(wpv.x, wpv.y, wpr*2.2, 0, 6.28); ctx.fill();
    ctx.strokeStyle = 'rgba(255,230,170,0.82)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(wpv.x, wpv.y, wpr, 0, 6.28); ctx.stroke();
    ctx.fillStyle = 'rgba(255,244,210,0.9)';
    ctx.beginPath(); ctx.arc(wpv.x, wpv.y, Math.max(2, wpr*0.34), 0, 6.28); ctx.fill();
    if ((e.phase || 1) >= 2){
      ctx.strokeStyle = 'rgba(255,106,74,' + (0.16 + Math.sin(G.time*3)*0.06).toFixed(3) + ')';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r*1.38, 0, 6.28); ctx.stroke();
    }
  }

  /* 冲锋预警：只在这 0.7 秒画一次，不进入每帧烘焙精灵；低画质也保留，
     因为这是可读性而不是特效。 */
  if (e.boss && (e.dashWind || 0) > 0){
    camReset();
    var _tw = Math.max(0, Math.min(1, e.dashWind / 0.7));
    var _tp = 1 - _tw;
    var _tax = e.dashAX || 1, _tay = e.dashAY || 0;
    ctx.strokeStyle = 'rgba(255,86,56,' + (0.34 + 0.46*_tp).toFixed(3) + ')';
    ctx.lineWidth = 2 + 3*_tp;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r + 9 + _tp*10, 0, 6.2832);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(e.x + _tax*e.r, e.y + _tay*e.r);
    ctx.lineTo(e.x + _tax*(e.r + 250), e.y + _tay*(e.r + 250));
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,80,' + (0.25 + 0.45*_tp).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(e.x + _tax*(e.r + 258), e.y + _tay*(e.r + 258), 4 + 3*_tp, 0, 6.2832);
    ctx.fill();
  }

  /* 精英圈和假人文字要按世界坐标轴对齐（稀有，按需回相机矩阵）；
     血条只记账，循环结束统一合批，省掉每只两次 fillRect 与一次重置矩阵 */
  if (e.elite || e.training){
    camReset();
    if (e.elite){
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r*1.5, 0, 6.28);
      ctx.strokeStyle = P.rgba(P.amRGB,0.35);
      ctx.lineWidth = 2;
      ctx.stroke();
      /* 精英词缀：护盾青色厚环、再生绿色点、疾行橙色箭头、分裂紫色双环 */
      if (e.affix && !e.mini){
        var afc = e.affix === 'shield' ? '127,214,203' : (e.affix === 'regen' ? '126,219,138' : (e.affix === 'haste' ? '255,177,92' : '199,155,255'));
        ctx.strokeStyle = P.rgba(afc, 0.62);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r*1.72 + (e.affix === 'shield' && e.shieldHp > 0 ? 2.5 : 0), 0, 6.28);
        ctx.stroke();
        ctx.fillStyle = P.rgba(afc, 0.82);
        ctx.beginPath();
        ctx.arc(e.x + e.r*0.85, e.y - e.r*1.7, 3.2, 0, 6.28);
        ctx.fill();
      }
    }
    if (e.training){
      ctx.textAlign = 'center';
      ctx.font = '700 11px ' + FFS;
      ctx.fillStyle = P.rgba(P.amRGB,0.75);
      ctx.fillText(EN_LANG ? 'Dummy · Infinite HP' : '假人 · 无限血', e.x, e.y - e.r - 8);
      ctx.textAlign = 'left';
    }
  }
  if (e.boss || e.elite || e.gate || (e.hurt || 0) > 0){
    var bw = e.boss ? 90 : e.r*2.2;
    var grp = e.boss ? _barB : (e.elite ? _barE : _barD);
    grp.push(e.x - bw/2, e.y - e.r - 12, bw, Math.max(0, e.hp/e.hpMax));
  }
}

function drawMuzzle(){
  if (!(G && G.muzzle > 0) || !G.player) return;
  var p = G.player, a = p.aim;
  var mx = p.x + Math.cos(a) * 23, my = p.y + Math.sin(a) * 23;
  var q = Math.max(0, Math.min(1, G.muzzle / 0.11));
  ctx.fillStyle = 'rgba(255,224,150,' + (0.5*q).toFixed(3) + ')';
  ctx.beginPath(); ctx.arc(mx, my, 4 + q*4, 0, 6.28); ctx.fill();
  ctx.fillStyle = 'rgba(255,248,220,' + (0.9*q).toFixed(3) + ')';
  ctx.beginPath(); ctx.arc(mx, my, 2 + q*2.4, 0, 6.28); ctx.fill();
}

function drawPlayer(){
  var p = G.player;
  ctx.save();
  ctx.translate(p.x, p.y);

  if (!drawPlayer._glow){
    drawPlayer._glow = ctx.createRadialGradient(0,0,4,0,0,90);
    drawPlayer._glow.addColorStop(0,P.rgba(P.cyRGB,0.18));
    drawPlayer._glow.addColorStop(1,P.rgba(P.cyRGB,0));
  }
  ctx.fillStyle = drawPlayer._glow;
  ctx.beginPath(); ctx.arc(0,0,90,0,6.28); ctx.fill();

  if (p.aura > 0){
    var ar = (96 + 14*p.aura) * (p.auraR || 1);
    ctx.beginPath(); ctx.arc(0,0,ar,0,6.28);
    ctx.strokeStyle = 'rgba(240,120,60,0.22)';
    ctx.fillStyle = 'rgba(240,110,40,0.028)';
    ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
  }

  ctx.globalAlpha = p.invul > 0 ? (0.6 + Math.sin(G.time*24)*0.35) : 1;
  ctx.rotate(p.aim + Math.PI/2);
  if (SKIN === 'huaxia'){
    /* 飞剑：剑尖、剑脊、剑格、剑柄、红缨 */
    ctx.beginPath();
    ctx.moveTo(0,-24); ctx.lineTo(3.8,-15); ctx.lineTo(3.4,-1);
    ctx.lineTo(-3.4,-1); ctx.lineTo(-3.8,-15);
    ctx.closePath();
    ctx.fillStyle = 'rgba(240,231,210,0.96)'; ctx.fill();
    ctx.strokeStyle = P.am; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.strokeStyle = P.rgba(P.amRGB,0.55); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0,-19); ctx.lineTo(0,-2); ctx.stroke();
    ctx.fillStyle = P.am;
    ctx.fillRect(-8.5,-2.6,17,3);
    ctx.fillStyle = '#7d5a2f';
    ctx.fillRect(-2.2,0.4,4.4,8.5);
    ctx.fillStyle = P.am;
    ctx.beginPath(); ctx.arc(0,9.6,2.2,0,6.28); ctx.fill();
    ctx.strokeStyle = P.red; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(0,8); ctx.quadraticCurveTo(5,13,3,19); ctx.stroke();
  } else {
    var evA0 = !!(G.evoDone && G.evoDone.evo_a);
    var evB0 = !!(G.evoDone && G.evoDone.evo_b);
    var evD0 = !!(G.evoDone && G.evoDone.evo_d);
    var nose0 = evD0 ? -27 : -20;
    ctx.beginPath();
    ctx.moveTo(0,nose0); ctx.lineTo(13,12); ctx.lineTo(0,6); ctx.lineTo(-13,12);
    ctx.closePath();
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.strokeStyle = P.ink; ctx.lineWidth = 1.6; ctx.stroke();
    /* 武器随进化改外形：湮灭弹头加金色尖芯，散射风暴加双翼，穿云弹道加长枪管 */
    if (evD0){
      ctx.strokeStyle = P.rgba(P.amRGB,0.75); ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0,nose0+2); ctx.lineTo(0,nose0-7); ctx.stroke();
      ctx.fillStyle = 'rgba(240,201,106,0.9)';
      ctx.beginPath(); ctx.arc(0,nose0-9,2.1,0,6.28); ctx.fill();
    }
    if (evB0){
      ctx.fillStyle = 'rgba(216,180,92,0.45)';
      ctx.beginPath(); ctx.moveTo(-13,12); ctx.lineTo(-22,10); ctx.lineTo(-13,5); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(13,12); ctx.lineTo(22,10); ctx.lineTo(13,5); ctx.closePath(); ctx.fill();
    }
    if (evA0){
      ctx.fillStyle = 'rgba(255,224,150,0.95)';
      ctx.beginPath(); ctx.moveTo(0,nose0+4); ctx.lineTo(4.2,-6); ctx.lineTo(-4.2,-6); ctx.closePath(); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  ctx.beginPath();
  ctx.arc(p.x,p.y,p.collect,0,6.28);
  ctx.strokeStyle = P.rgba(P.scoutRGB,0.10);
  ctx.lineWidth = 1; ctx.stroke();
}

var _HFS = Object.create(null), _HFK = -1;
var _hudSpeedL = -1, _hudSpeedVW = -1;
/* HUD 左上角色名/波次标签每帧都要 measureText 才能避让；名字与波次在一次运行里
   只在升级/换波/换语言/转屏时变化，按这些键缓存字宽与最终文案，省掉每帧三次文字测量 */
var _hudNameVW = -1, _hudNameVZ = -1, _hudNameWave = -1, _hudNameLv = -1;
var _hudNameCh = '', _hudNameLang = -1, _hudNameHand = -1, _hudNameWre = -99999;
var _hudWaveW = 0, _hudNameTxt = '';
function hudSpeedLeft(){
  /* 倍速按钮是右对齐的，宽度随字号/屏宽变；实测一次后按 VW 缓存，避免每帧读布局 */
  if (_hudSpeedVW !== VW || _hudSpeedL <= 0){
    try{
      var b = document.getElementById('btnSpeed');
      var r = b && b.getBoundingClientRect();
      if (r && r.width > 0){ _hudSpeedL = r.left; _hudSpeedVW = VW; }
    }catch(e){}
  }
  return _hudSpeedL > 0 ? _hudSpeedL : (VW - 150);
}
function drawHud(){
  /* 主菜单/结算等非战斗界面不画战斗 HUD：以前菜单背后还挂着 Lv1、Wave 1、Pause，
     玩家会误以为已经开局，甚至以为“属性选择”提前弹出来了。 */
  if (!G || G.state === 'menu' || G.state === 'over') return;
  var p = G.player;
  /* canvas 每帧重设同一串 font 也有解析成本，drawHud 内同一字体只设一次 */
  var _lf = '';
  function useF(f){ if (f !== _lf){ ctx.font = f; _lf = f; } }
  var k = clamp(0.86, Math.min(VW/414, VH/820), 1.95);
  function F(n){ return Math.round(n*k); }
  /* 字号字典跨帧复用：以前每帧新建一个对象再塞十来个 key，白送 GC 一点活 */
  if (_HFK !== k){ _HFS = Object.create(null); _HFK = k; }
  function FN(w, size){
    var key = w + '_' + size, v = _HFS[key];
    if (!v){ v = _HFS[key] = w + ' ' + F(size) + 'px "Noto Serif SC","Songti SC","STSong",serif'; }
    return v;
  }
  /* 可用宽度先扣掉左右安全区，横屏也能完整显示（竖屏 SAFE_L/R 为 0，行为与原来一致） */
  var aw = VW - SAFE_L - SAFE_R;
  var HWW = Math.min(aw, VWW || aw), HX = SAFE_L + (aw - HWW) / 2;
  var pad = HX + F(16);
  var top = F(10);
  /* 安全区：刘海/灵动岛机型上画布是全屏的，顶部 HUD 会被盖住，统一下移 SAFE_T */
  var SY = SAFE_T, SB = SAFE_B;

  /* 华夏风皮肤：四角回纹框（路径按尺寸预生成，避免每帧重算 8 段） */
  if (SKIN === 'huaxia'){
    var fkey = HX + '|' + HWW + '|' + VH + '|' + SY + '|' + SB + '|' + k.toFixed(2);
    var fc = G.framePath;
    if (!fc || G.frameKey !== fkey){
      var cL = F(26);
      var fOut = new Path2D(), fIn = new Path2D();
      var cs = [[HX+F(10),F(8)+SY,1,1],[HX+HWW-F(10),F(8)+SY,-1,1],[HX+F(10),VH-F(8)-SB,1,-1],[HX+HWW-F(10),VH-F(8)-SB,-1,-1]];
      for (var ci=0; ci<cs.length; ci++){
        var c = cs[ci];
        fOut.moveTo(c[0]+c[2]*cL, c[1]);
        fOut.lineTo(c[0], c[1]);
        fOut.lineTo(c[0], c[1]+c[3]*cL);
        fIn.moveTo(c[0]+c[2]*(cL-F(9)), c[1]+c[3]*F(4));
        fIn.lineTo(c[0]+c[2]*F(4), c[1]+c[3]*F(4));
        fIn.lineTo(c[0]+c[2]*F(4), c[1]+c[3]*(cL-F(9)));
      }
      fc = G.framePath = {outer: fOut, inner: fIn};
      G.frameKey = fkey;
    }
    ctx.strokeStyle = P.rgba(P.amRGB,0.34);
    ctx.lineWidth = Math.max(1, F(2));
    ctx.stroke(fc.outer);
    ctx.stroke(fc.inner);
  }

  ctx.save();
  ctx.translate(0, SY);

  var ew = HWW - F(32);
  ctx.fillStyle = P.rgba(P.cyRGB,0.12);
  ctx.fillRect(pad, top, ew, F(4));
  var maxed = p.level >= LEVEL_CAP;
  ctx.fillStyle = maxed ? P.am : P.cy;
  ctx.fillRect(pad, top, maxed ? ew : ew*Math.min(1, p.exp/p.expNext), F(4));

  ctx.textAlign = 'left';
  useF(FN(900,15));
  ctx.fillStyle = P.ink;
  ctx.fillText('Lv ' + p.level, pad, F(38));
  useF(FN(700,11));
  ctx.fillStyle = P.rgba(P.inkRGB,0.5);
  /* 280 宽 + 满级时 “Vanguard · MAX” 会伸进右侧波次数字（2000 这种四位波最明显）。
     先按当前波次标签的真实字宽算出剩余空间：先去掉 · MAX，再放不下就不画角色名，
     Lv 与波次都保住，不再两段字叠在一起。 */
  var _wtx0 = EN_LANG ? ('Wave ' + G.wave) : ('第 ' + G.wave + ' 波');
  var _wsz0 = VW < 380 ? 12 : (G.wave >= 1000 ? 13 : 15);
  if (VW < 380) _wtx0 = EN_LANG ? ('W' + G.wave) : ('第' + G.wave + '波');
  if (VW < 300 && G.wave >= 100){ _wsz0 = 10; _wtx0 = '' + G.wave; }
  var _hand0 = document.body.classList.contains('handmode');
  var _wre0 = _hand0 ? (VW - F(12)) : (hudSpeedLeft() - F(8));
  var _wr0 = Math.min(VW/2 + F(44), _wre0);
  var _nx0 = pad + F(46);
  useF(FN(900,_wsz0));
  var _ww0, _name0;
  if (_hudNameVW === VW && _hudNameVZ === VZ && _hudNameWave === G.wave && _hudNameLv === p.level
      && _hudNameCh === p.charName && _hudNameLang === EN_LANG && _hudNameHand === _hand0
      && _hudNameWre === _wre0){
    _ww0 = _hudWaveW; _name0 = _hudNameTxt;
  } else {
    _ww0 = ctx.measureText(_wtx0).width;
    var _room0 = _wr0 - _ww0 - F(3) - _nx0;
    useF(FN(700,11));
    _name0 = p.charName + (maxed ? (EN_LANG ? ' · MAX' : ' · 满级') : '');
    if (ctx.measureText(_name0).width > _room0 && maxed) _name0 = p.charName;
    if (ctx.measureText(_name0).width > _room0) _name0 = '';
    _hudNameVW = VW; _hudNameVZ = VZ; _hudNameWave = G.wave; _hudNameLv = p.level;
    _hudNameCh = p.charName; _hudNameLang = EN_LANG; _hudNameHand = _hand0; _hudNameWre = _wre0;
    _hudWaveW = _ww0; _hudNameTxt = _name0;
  }
  ctx.fillText(_name0, _nx0, F(38));

  var bx = pad, by = F(44);
  var bw = Math.round(Math.min(F(170), HWW * (VW < 400 ? 0.36 : 0.44))), bh = F(11);
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(bx, by, bw, bh);
  var hr = Math.max(0, p.hp/p.hpMax);
  ctx.fillStyle = hr > 0.35 ? p.color : P.red;
  ctx.fillRect(bx, by, bw*hr, bh);
  ctx.strokeStyle = P.rgba(P.inkRGB,0.18); ctx.lineWidth = 1;
  ctx.strokeRect(bx, by, bw, bh);
  useF(FN(700,11));
  ctx.fillStyle = P.rgba(P.inkRGB,0.75);
  ctx.fillText((G.practice || G.training) ? (EN_LANG ? 'Practice · Infinite HP' : '练习场 · 无限生命') : (Math.max(0, Math.ceil(p.hp)) + ' / ' + Math.round(p.hpMax)), bx+F(6), by+F(10));

  /* 飞剑余量：血条右侧三枚小菱形，挡掉一次就暗一枚，淬锋后转亮金 —— 免伤是有限资源，得一眼看得见 */
  if (G.swords > 0 || G.swordDmg){
    var fqy = by + bh*0.5, fqs = Math.max(3.2, F(4.2)), fq0 = bx + bw + F(12);
    for (var fqi=0; fqi<3; fqi++){
      var fqOn = fqi < (G.swords || 0), fqx = fq0 + fqi*F(13);
      ctx.beginPath();
      ctx.moveTo(fqx, fqy-fqs); ctx.lineTo(fqx+fqs*0.62, fqy);
      ctx.lineTo(fqx, fqy+fqs); ctx.lineTo(fqx-fqs*0.62, fqy);
      ctx.closePath();
      ctx.fillStyle = fqOn ? (G.swordDmg ? '#ffe7a0' : P.cy) : P.rgba(P.inkRGB, 0.2);
      ctx.fill();
    }
  }

  /* 右上角三个按钮从屏幕右侧压进来，画布中央的波次文字在 414 宽也会被 ×1 盖住末位。
     改为右对齐贴住倍速按钮左侧，窄屏再用短标签；这样任何宽度都不会被按钮吃掉。 */
  var waveTxt = EN_LANG ? ('Wave ' + G.wave) : ('第 ' + G.wave + ' 波');
  var waveSize = VW < 380 ? 12 : (G.wave >= 1000 ? 13 : 15);
  if (VW < 380) waveTxt = EN_LANG ? ('W' + G.wave) : ('第' + G.wave + '波');
  /* 280 宽这类极窄屏，三位数波次加 W 会顶到角色名；改成纯数字并缩到 10px，名字和波次都留住 */
  if (VW < 300 && G.wave >= 100){ waveSize = 10; waveTxt = '' + G.wave; }
  /* 宽屏按钮离得远，波次贴到最右侧会显得偏；把右边界夹在“屏幕中线右侧一点”和“倍速按钮左侧”之间。
     单手模式下按钮在底部，不能拿底部按钮当顶部避让基准，否则波次会被推到角色名旁边。 */
  var _waveEdge = document.body.classList.contains('handmode') ? (VW - F(12)) : (hudSpeedLeft() - F(8));
  var waveRight = Math.min(VW/2 + F(44), _waveEdge);
  ctx.textAlign = 'right';
  useF(FN(900,waveSize));
  ctx.fillStyle = P.am;
  ctx.fillText(waveTxt, waveRight, F(31));
  useF(FN(700,12));
  var pillW = Math.round(Math.min(F(190), HWW*0.66)), pillH = F(17);
  var pillX = VW/2 - pillW/2, pillY = F(58);
  var prog = G.waveLen > 0 ? Math.min(1, Math.max(0, G.waveT / G.waveLen)) : 0;
  var bossOn = G.boss && !G.boss.dead;
  if (bossOn) prog = Math.max(0, Math.min(1, G.boss.hp / G.boss.hpMax));
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.fillRect(pillX, pillY, pillW, pillH);
  /* 二阶段阈值是 40%，血条转红也跟着真实阶段走，别再按 50% 提前变红 */
  var bossPhase2 = bossOn && G.boss.hp / G.boss.hpMax <= 0.40;
  ctx.fillStyle = bossOn
    ? (bossPhase2 ? 'rgba(196,64,52,0.72)' : 'rgba(224,110,96,0.42)')
    : P.rgba(P.cyRGB, 0.24);
  ctx.fillRect(pillX, pillY, pillW*prog, pillH);
  if (bossOn){
    /* 阶段阈值是 40% 与 15%（代码里 ratio<=0.4 → 二阶段，<=0.15 → 狂暴），
       刻度必须从左边按血量比例画；以前用 1-ratio 画在 60%/85%，和底部首领血条对不上 */
    var ths = [[0.40, '#e0796a'], [0.15, '#ff9c3d']];
    for (var tk2=0; tk2<ths.length; tk2++){
      var tx2 = pillX + pillW * ths[tk2][0];
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(tx2 - 1, pillY, 2, pillH);
      ctx.fillStyle = ths[tk2][1];
      ctx.fillRect(tx2 - 0.5, pillY + pillH - F(2), 1, F(2));
    }
  }
  ctx.strokeStyle = P.rgba(P.inkRGB, 0.16); ctx.lineWidth = 1;
  ctx.strokeRect(pillX + .5, pillY + .5, pillW - 1, pillH - 1);
  var sub = (EN_LANG ? 'Next wave ' : '下一波 ') + Math.max(0, Math.ceil(G.waveLen - G.waveT)) + (EN_LANG ? 's · alive ' : 's · 场上 ') + (G.aliveN === undefined ? G.enemies.length : G.aliveN);
  if (G.breathe) sub = (EN_LANG ? 'Breather · ' : '喘息 · ') + sub;
  if ((G.cycle || 1) > 1) sub = (EN_LANG ? 'Cycle ' + G.cycle : '周' + G.cycle) + ' · ' + sub;
  if (bossOn){
    /* 首领波只写名字与百分比，场内数量挤不下就省掉 */
    var bd0 = G.boss.bossDef || {};
    sub = (bd0.name || (EN_LANG?'Boss':'首领')) + ' · ' + Math.max(0, Math.round(G.boss.hp / G.boss.hpMax * 100)) + '%'
      + (phaseName(G.boss.phase || 1) ? ' · ' + phaseName(G.boss.phase || 1) : '');
  }
  useF(FN(700,11));
  ctx.fillStyle = P.rgba(P.inkRGB,0.82);
  ctx.fillText(sub, VW/2, pillY + pillH*0.5 + F(3.5));
  if (G.mods.length){
    var names = modNames();
    var wm = worstMod();
    ctx.fillStyle = P.scout;
    if (G.mods.length <= 2){
      useF(FN(700,11));
      ctx.fillText((EN_LANG?'Mutations · ':'异变 · ') + names, VW/2, F(90));
    } else {
      useF(FN(700,11));
      ctx.fillText(EN_LANG ? ('Mutations ' + G.mods.length) : ('异变 ' + G.mods.length + ' 条'), VW/2, F(88));
      useF(FN(700,9.5));
      ctx.fillText(modNames(3), VW/2, F(102));
    }
    if (wm){
      useF(FN(700,10));
      ctx.fillStyle = '#e0796a';
      ctx.fillText((EN_LANG?'Worst: ':'最坑：') + wm.name, VW/2, F(118));
    }
  }

  if (S.set.hudInfo && G.player){
    var pp = G.player;
    /* DPS/减伤/暴击只在升级或换装时变，没必要 60fps 重算 + 重拼字符串；10Hz 足够跟手 */
    var _hb = (G.time * 10) | 0;
    if (G._hudB !== _hb || !G._hudL){
      /* 练习场显示真实 3 秒采样；普通局这才是面板估算 DPS */
      var dps = G.practice ? (G.time >= 3 ? Math.round(G.dpsShow || 0) : null) : Math.round(dpsEst());
      var dpsTxt = dps === null ? '—' : fmt(dps);
      var dpsTag = G.practice ? (EN_LANG ? 'DPS 3s ~' : 'DPS 3s≈') : (EN_LANG ? 'DPS ~' : 'DPS≈');
      var arm = Math.round((1 - armorTaken(pp.armor))*100);
      G._hudL = EN_LANG
        ? [dpsTag + dpsTxt, 'Armor ' + arm + '% · Crit ' + Math.round((pp.crit||0)*100) + '%']
        : [dpsTag + dpsTxt, '减伤 ' + arm + '% · 暴击 ' + Math.round((pp.crit||0)*100) + '%'];
      G._hudB = _hb;
    }
    ctx.textAlign = 'left';
    useF(FN(700,10.5));
    ctx.fillStyle = P.rgba(P.scoutRGB,0.72);
    var dLine = G._hudL[0];
    var dLine2 = G._hudL[1];
    /* 底部固定三行：DPS / 减伤暴击 / 首领名，各自占一行不互相压 */
    var _he = _hintElC || (_hintElC = document.getElementById('hint'));
    var _hs = (_he && !_he.classList.contains('off') && !_he.classList.contains('hide')) ? (_he._h || 0) + F(6) : 0;
    ctx.fillText(dLine, pad, VH - SB - SY - F(96) - _hs);
    ctx.fillText(dLine2, pad, VH - SB - SY - F(82) - _hs);
  }

  ctx.textAlign = 'right';
  useF(FN(700,12));
  ctx.fillStyle = P.rgba(P.inkRGB,0.66);
  /* 击杀/金币以前直接拼数字，五位数之后就糊成一片，跟商店、结算页的千分位也对不上 */
  ctx.fillText((EN_LANG?'Kills ':'击杀 ') + fmt(G.kills), HX + HWW - F(16), F(84));
  ctx.fillStyle = P.am;
  ctx.fillText((EN_LANG?'Gold ':'金币 ') + fmt(coinNow()), HX + HWW - F(16), F(104));
  /* 状态条：同一位置按优先级只显示最要紧的一条 */
  var stTxt = '', stCol = P.cy;
  if (G.gate){ stTxt = (EN_LANG?'Hold ':'守关 ') + Math.max(0, Math.ceil(G.gate.t)) + 's'; stCol = '#e0796a'; }
  else if (G.bountyRef && !G.bountyRef.dead && G.enemies.indexOf(G.bountyRef) >= 0){
    var bdx = G.bountyRef.x - G.player.x, bdy = G.bountyRef.y - G.player.y;
    stTxt = (EN_LANG?'Bounty ':'悬赏 ') + Math.round(Math.sqrt(bdx*bdx + bdy*bdy)) + 'm'; stCol = P.am;
  }
  else if (G.quest && !G.quest.done){
    stTxt = G.quest.type === 'nohit' ? (EN_LANG?'Side · No hits':'支线 · 不受伤')
         : ((EN_LANG?'Side ':'支线 ') + (G.kills - G.quest.kills0) + '/' + G.quest.need);
    stCol = P.scout;
  } else if ((G.cycle || 1) > 1){
    stTxt = EN_LANG ? ('Cycle ' + G.cycle) : ('第' + G.cycle + '周目'); stCol = P.dim;
  }
  if (stTxt){
    ctx.fillStyle = stCol;
    ctx.fillText(stTxt, HX + HWW - F(16), F(124));
  }
  /* 连杀只用一条细色带表示，长度=倍率进度，不再占一行数字 */
  var cbw = Math.min(F(66), HWW*0.3), cbh = Math.max(2, F(3));
  var cbx = HX + HWW - F(16) - cbw, cby = stTxt ? F(131) : F(114);
  if (G.comboK >= 3){
    var cprog = Math.min(1, G.comboK / 60);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(cbx, cby, cbw, cbh);
    /* 渐变色带按宽度缓存，别每帧 new 一个 Gradient */
    if (!G.comboGrad || G.comboGradW !== cbw || G.comboGradX !== cbx){
      var cg = ctx.createLinearGradient(cbx, 0, cbx + cbw, 0);
      cg.addColorStop(0, P.cy);
      cg.addColorStop(0.6, P.am);
      cg.addColorStop(1, '#e0796a');
      G.comboGrad = cg; G.comboGradW = cbw; G.comboGradX = cbx;
    }
    ctx.fillStyle = G.comboGrad;
    ctx.fillRect(cbx, cby, cbw * cprog, cbh);
  } else if (G.comboBreak > 0){
    /* 断连瞬间闪一下，让人知道倍率没了 */
    var fl = Math.sin(G.comboBreak * 46) > 0;
    ctx.fillStyle = fl ? 'rgba(224,121,106,0.9)' : 'rgba(224,121,106,0.28)';
    ctx.fillRect(cbx, cby - F(1), cbw, cbh + F(2));
  }
  /* 自动降档的短期提示，避免玩家以为画质莫名变差 */
  if (G.qNoteUntil && Date.now() < G.qNoteUntil){
    ctx.textAlign = 'right';
    useF(FN(700,10.5));
    ctx.fillStyle = P.rgba(P.amRGB,0.82);
    ctx.fillText((EN_LANG ? 'Q↓ L' : '画质↓ L') + AUTOQ.lv, HX + HWW - F(16), F(150));
  }

  if (G.boss && !G.boss.dead){
    /* 横屏时可视高度只有竖屏的一半，默认位置会压到底部 DPS/暴击行，抬高并收窄 */
    var land = VW > VH;
    var w2 = Math.min(F(land ? 320 : 430), HWW*(land ? 0.5 : 0.68)), x2 = (VW-w2)/2;
    var y2 = VH - SB - SY - F(land ? 74 : 50);
    /* 底部居中的提示条与首领血条位置重叠：提示条在时必须把血条整体抬到它上方 */
    if (_hintElC && !_hintElC.classList.contains('off') && !_hintElC.classList.contains('hide')){
      y2 -= (_hintElC._h || 44) + F(8);
    }
    /* 血条剩不到 30% 时外圈脉动：手机上余光就能感到"快死了"，不用死盯数字 */
    var hpR2 = Math.max(0, (G.boss.hp || 0) / (G.boss.hpMax || 1));
    if (hpR2 <= 0.3){
      var pl2 = 0.5 + 0.5 * Math.sin((G.time || 0) * 9);
      ctx.fillStyle = 'rgba(224,121,106,' + (0.10 + 0.18 * pl2).toFixed(3) + ')';
      ctx.fillRect(x2 - F(4), y2 - F(4), w2 + F(8), F(10) + F(8));
    }
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x2, y2, w2, F(10));
    ctx.fillStyle = P.red;
    ctx.fillRect(x2, y2, w2*Math.max(0,G.boss.hp/G.boss.hpMax), F(10));
    /* 阶段刻度：40% 与 15% 两条断点 */
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(x2 + w2*0.40, y2 - F(2), Math.max(1, F(1.2)), F(14));
    ctx.fillRect(x2 + w2*0.15, y2 - F(2), Math.max(1, F(1.2)), F(14));
    var pn = (G.boss.phase || 1);
    /* 阶段进度条：血条下方一条细色带，颜色跟阶段走，扫一眼就知道还剩几段 */
    ctx.fillStyle = pn >= 3 ? 'rgba(224,121,106,.95)' : (pn === 2 ? 'rgba(200,162,78,.9)' : 'rgba(127,179,160,.85)');
    ctx.fillRect(x2, y2 + F(11), w2, Math.max(2, F(2)));
    ctx.textAlign = 'center';
    useF(FN(900,11));
    ctx.fillStyle = '#d98a78';
    /* 首领名单独占一行，夹在血条与底部状态行之间 */
    ctx.fillText((G.bossDef ? G.bossDef.name : (EN_LANG ? 'Boss' : '首领')) + ' · ' + phaseName(pn), VW/2, y2-F(7));
  }

  if (G.bossWarn){
    var wt = G.bossWarn.t;
    var ww = Math.min(F(330), HWW*0.7), wx = (VW-ww)/2, wy = VH*0.34;
    ctx.textAlign = 'center';
    useF(FN(900,15));
    ctx.fillStyle = '#d98a78';
    ctx.fillText(EN_LANG ? (G.bossWarn.def.name + ' incoming') : ('首领 · ' + G.bossWarn.def.name + ' 即将抵达'), VW/2, wy - F(16));
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(wx, wy, ww, F(6));
    ctx.fillStyle = P.red; ctx.fillRect(wx, wy, ww*(1 - wt/3), F(6));
    useF(FN(900,22));
    ctx.fillStyle = P.amSoft;
    ctx.fillText(Math.ceil(wt), VW/2, wy + F(42));
  }

  ctx.restore();

  if (JOY.active){
    var jr = F(46);
    ctx.beginPath(); ctx.arc(JOY.bx, JOY.by, jr, 0, 6.28);
    ctx.strokeStyle = P.rgba(P.cyRGB,0.35);
    ctx.fillStyle = P.rgba(P.cyRGB,0.05);
    ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.arc(JOY.bx + JOY.dx*jr*0.72, JOY.by + JOY.dy*jr*0.72, jr*0.42, 0, 6.28);
    ctx.fillStyle = P.rgba(P.cyRGB,0.45); ctx.fill();
  }
}

/* 地图边界：外侧禁区 + 发光警戒线（按视口裁剪，避免大面积填充） */
var _B_SEGW = 0, _B_SEGS = null, _B_DASH = [18,14];
function drawBoundary(camX, camY){
  var W = (G && G.half) ? G.half : CFG.world;
  if (_B_SEGW !== W){
    _B_SEGW = W;
    _B_SEGS = [[-W,-W, W,-W], [-W,W, W,W], [-W,-W, -W,W], [W,-W, W,W]];
  }
  /* 玩家在场中央时四条边界都在视野外：这里每帧的 save/restore、8 次 fillRect、
     一条 path 加三次描边全是空跑（其中一次还是虚线描边）。先判可见性直接返回 */
  if (Math.abs(-W - camX) > VW/2 + 60 && Math.abs(W - camX) > VW/2 + 60 &&
      Math.abs(-W - camY) > VH/2 + 60 && Math.abs(W - camY) > VH/2 + 60) return;
  var vx0 = camX - VW/2 - 60, vx1 = camX + VW/2 + 60;
  var vy0 = camY - VH/2 - 60, vy1 = camY + VH/2 + 60;
  var px = G.player ? G.player.x : camX, py = G.player ? G.player.y : camY;
  var near = Math.max(0, 1 - Math.min(W-Math.abs(px), W-Math.abs(py)) / 120);

  ctx.save();
  // 外侧禁区
  ctx.fillStyle = 'rgba(255,106,74,0.06)';
  if (vy0 < -W) ctx.fillRect(vx0, vy0, vx1-vx0, -W-vy0);
  if (vy1 >  W) ctx.fillRect(vx0,  W,  vx1-vx0, vy1-W);
  var by0 = Math.max(vy0,-W), by1 = Math.min(vy1,W);
  if (vx0 < -W) ctx.fillRect(vx0, by0, -W-vx0, by1-by0);
  if (vx1 >  W) ctx.fillRect( W, by0, vx1-W,  by1-by0);

  // 紧贴边界的暗带
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  var D = 46;
  var iy0 = Math.max(vy0,-W), iy1 = Math.min(vy1,W), ix0 = Math.max(vx0,-W), ix1 = Math.min(vx1,W);
  if (iy0 <= -W+D) ctx.fillRect(ix0, -W, ix1-ix0, D);
  if (iy1 >=  W-D) ctx.fillRect(ix0,  W-D, ix1-ix0, D);
  if (ix0 <= -W+D) ctx.fillRect(-W, iy0, D, iy1-iy0);
  if (ix1 >=  W-D) ctx.fillRect( W-D, iy0, D, iy1-iy0);

  var glow = 0.28 + near*0.6 + Math.sin(G.time*4)*0.06;
  var segs = _B_SEGS;
  /* 三层描边共用同一条 path：原来每层都重新 beginPath + 重建四条线，纯重复劳动 */
  ctx.beginPath();
  for (var gi=0; gi<segs.length; gi++){
    var g2 = segs[gi];
    // 水平边只看 x 区间相交，垂直边看 y 区间相交
    if (g2[1] === g2[3]){
      if (g2[1] < vy0 || g2[1] > vy1) continue;
      ctx.moveTo(Math.max(g2[0],vx0), g2[1]);
      ctx.lineTo(Math.min(g2[2],vx1), g2[1]);
    } else {
      if (g2[0] < vx0 || g2[0] > vx1) continue;
      ctx.moveTo(g2[0], Math.max(g2[1],vy0));
      ctx.lineTo(g2[0], Math.min(g2[3],vy1));
    }
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(216,180,92,' + (0.12 + near*0.5) + ')'; ctx.lineWidth = 20;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,214,120,' + glow + ')'; ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.setLineDash(_B_DASH);
  ctx.strokeStyle = 'rgba(255,236,190,' + (0.18 + near*0.55) + ')'; ctx.lineWidth = 6;
  ctx.stroke();
  ctx.setLineDash([]);

  // 四角标记（仅当附近可见）
  ctx.fillStyle = 'rgba(216,180,92,' + (0.35 + near*0.4) + ')';
  for (var cx=-1; cx<=1; cx+=2){
    if (Math.abs(cx*W - camX) > VW/2 + 40) continue;
    for (var cy=-1; cy<=1; cy+=2){
      if (Math.abs(cy*W - camY) > VH/2 + 40) continue;
      var hx = cx*W, hy = cy*W;
      ctx.fillRect(Math.min(hx, hx - cx*44), hy - 6, 44, 12);
      ctx.fillRect(hx - 6, Math.min(hy, hy - cy*44), 12, 44);
    }
  }
  ctx.restore();
}

function drawModGround(camX, camY){
  /* 收缩毒圈 */
  if (G.zone){
    var z = G.zone;
    /* 毒圈半径常常是几倍屏宽：整圈 2000+ px 的路径 + 整圆填充全都要光栅化。
       这里只画视野里能看到的那段弧，光晕改成整屏矩形填充（径向渐变的采样结果完全一样）。 */
    var zwh = VW*0.5/VZ, zhh = VH*0.5/VZ;
    var zcdx = camX - z.x, zcdy = camY - z.y, zcd = Math.sqrt(zcdx*zcdx + zcdy*zcdy);
    var zvr = Math.sqrt(zwh*zwh + zhh*zhh);
    var zb0 = 0, zb1 = 6.283;
    if (zcd - z.r > zvr + 24 || z.r - zcd > zvr + 24) zb1 = -1;   /* 圈边完全在屏外 */
    else {
      var zth = Math.atan2(zcdy, zcdx);
      var zal = Math.asin(Math.min(1, zvr / Math.max(1, zcd))) + 0.1;
      zb0 = zth - zal; zb1 = zth + zal;
    }
    if (zb1 > zb0){
      ctx.beginPath(); ctx.arc(z.x, z.y, z.r, zb0, zb1);
      ctx.strokeStyle = 'rgba(120,230,140,0.8)'; ctx.lineWidth = 4; ctx.stroke();
      if (!DRAW_LOWQ){
        ctx.save();
        ctx.setLineDash([10, 9]);
        ctx.lineDashOffset = -G.time * 14;
        ctx.strokeStyle = 'rgba(240,255,245,0.6)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(z.x, z.y, z.r - 3, zb0, zb1); ctx.stroke();
        ctx.restore();
        ctx.strokeStyle = 'rgba(160,240,170,0.32)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(z.x, z.y, z.r - 16, zb0, zb1); ctx.stroke();
      }
    }
    /* 毒圈光晕的渐变按半径档位缓存：每帧重建渐变对象是纯浪费 */
    var gk = Math.round(z.r / 20);
    /* 原来比较的是未取整的 z.x/z.y：毒圈每帧都在动，坐标浮点永远不相等，
       缓存一次都没命中过，等于每帧仍重建渐变。按 6px 网格比较才真正复用 */
    var gx = Math.round(z.x / 6), gy = Math.round(z.y / 6);
    if (!z._zg || z._gk !== gk || z._gx !== gx || z._gy !== gy){
      var zg = ctx.createRadialGradient(z.x, z.y, z.r, z.x, z.y, z.r + 180);
      zg.addColorStop(0, 'rgba(90,220,120,0.12)');
      zg.addColorStop(1, 'rgba(90,220,120,0)');
      z._zg = zg; z._gk = gk; z._gx = gx; z._gy = gy;
    }
    if (!DRAW_LOWQ){
      ctx.fillStyle = z._zg;
      ctx.fillRect(camX - zwh - 8, camY - zhh - 8, zwh*2 + 16, zhh*2 + 16);
    } else {
      /* 低画质不画渐变，但完全不填会让毒圈只剩一条线、辨识度太低：极淡纯色替代 */
      var _pw2 = (G.wave || 0);
      if (POISON_FILL_W !== _pw2){
        POISON_FILL_W = _pw2;
        POISON_FILL = 'rgba(90,220,120,' + (0.045 + Math.min(0.05, _pw2 * 0.001)).toFixed(3) + ')';
      }
      ctx.fillStyle = POISON_FILL;
      ctx.fillRect(camX - zwh - 8, camY - zhh - 8, zwh*2 + 16, zhh*2 + 16);
    }
  }

  drawMeteors();
  drawZaps();
  drawLootFx();

  /* 战线守护：中央发生器 */
  if (G.hold){
    var ho = G.hold;
    ctx.beginPath(); ctx.arc(ho.x, ho.y, ho.r, 0, 6.28);
    ctx.fillStyle = ho.out > 0 ? 'rgba(255,106,74,0.10)' : P.rgba(P.cyRGB,0.10);
    ctx.fill();
    ctx.strokeStyle = ho.out > 0 ? 'rgba(255,106,74,0.7)' : P.rgba(P.cyRGB,0.55);
    ctx.lineWidth = 3; ctx.stroke();
    ctx.save();
    ctx.translate(ho.x, ho.y);
    ctx.rotate(G.time*0.8);
    ctx.strokeStyle = P.rgba(P.cyRGB,0.9); ctx.lineWidth = 2.5;
    ctx.strokeRect(-16,-16,32,32);
    ctx.restore();
    ctx.font = '700 11px ' + FFS;
    ctx.textAlign = 'center';
    ctx.fillStyle = ho.out > 0 ? '#cf6a4e' : P.rgba(P.scoutRGB,0.9);
    ctx.fillText(ho.out > 0 ? ((EN_LANG ? 'Breach in ' : '失守倒计时 ') + Math.ceil(5-ho.out) + 's')
                            : (EN_LANG ? 'Defend the generator' : '守住发生器'), ho.x, ho.y - 30);
  }
}

function addLootFx(x, y, name){
  G.lootFx = G.lootFx || [];
  /* 先腾位再算 lane：原来先 push 再 shift，被挤掉的旧浮字仍占着 lane，
     连爆时新浮字可能和仍在屏上的那条同槽 */
  if (G.lootFx.length >= 6) G.lootFx.shift();
  G.lootSeq = (G.lootSeq || 0) + 1;
  var _slot = ((G.lootSeq - 1) % 3) - 1;          /* -1 / 0 / 1 三槽横排 */
  /* lane 按当前存活条目挑最小空槽，不再用全局计数取模：
     浮字过期后槽位会释放，后来者能补进空位，不会 6 条之后循环撞位 */
  var _mask = 0;
  for (var _li=0; _li<G.lootFx.length; _li++) _mask |= 1 << (G.lootFx[_li].lane || 0);
  var _lane = 0;
  while (_lane < 6 && (_mask & (1 << _lane))) _lane++;
  G.lootFx.push({x:x, y:y, t:G.time, life:0.9, name:name, ox:_slot * 46, oy:((G.lootSeq - 1) % 2) * 15, lane:_lane});
}
function drawLootFx(){
  var lf = G.lootFx;
  if (!lf || !lf.length) return;
  /* 画质由 draw() 每帧缓存一次，这里直接用，不再每条浮字读 S.set */
  var lowq = DRAW_LOWQ;
  var _pre = EN_LANG ? 'Boss loot · ' : '首领战利品 · ';
  /* 字体/对齐/文字色在 6 条浮字里完全一样，提到循环外只设一次；
     整段只 save/restore 一次，不再每条浮字进出状态栈 */
  ctx.save();
  ctx.font = '700 12px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#f4e2b0';
  var _lim = Math.max(8, VW * 0.5 / VZ - 96);
  for (var i=lf.length-1; i>=0; i--){
    var f = lf[i], age = G.time - f.t;
    if (age > f.life){ lf.splice(i,1); continue; }
    var pr = age / f.life;
    var r0 = 14 + pr * 54;
    ctx.globalAlpha = Math.max(0, 1 - pr) * 0.9;
    ctx.strokeStyle = '#e8c87c'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(f.x, f.y, r0, 0, 6.283); ctx.stroke();
    if (!lowq){
      ctx.strokeStyle = 'rgba(255,236,180,.55)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(f.x, f.y, r0 * 0.62, 0, 6.283); ctx.stroke();
    }
    ctx.globalAlpha = Math.max(0, 1 - pr);
    ctx.fillStyle = '#f4e2b0';
    /* 同点连爆三件时横排三槽 + 奇偶错高，不再靠随机抖动互相压字 */
    /* 窄屏下左右两槽会顶出画面：按当前视野夹一下，浮字始终留在屏内 */
    var _tx = f.x + (f.ox || 0);
    if (_tx - G.cam.x > _lim) _tx = G.cam.x + _lim;
    else if (_tx - G.cam.x < -_lim) _tx = G.cam.x - _lim;
    /* 夹边后多件可能落在同一 x：按存活序号再错一层，六件以内不重合 */
    ctx.fillText(_pre + f.name, _tx, f.y - 26 - pr * 18 + (f.oy || 0) + (f.lane || 0) * 13);
  }
  ctx.restore();
}
function drawZaps(){
  if (!G.zaps || !G.zaps.length) return;
  var camX = G.cam.x, camY = G.cam.y, wx = VW/2+40, wy = VH/2+40;
  var seg = 5;
  for (var i=0;i<G.zaps.length;i++){
    var z = G.zaps[i];
    if (!(z.t > 0)) continue;   /* 已过期的残影不再进路径构建 */
    /* 两端都在屏外就不进路径构建：满屏连锁闪电时这里是纯浪费 */
    if ((z.x1-camX>wx && z.x2-camX>wx) || (z.x1-camX<-wx && z.x2-camX<-wx) ||
        (z.y1-camY>wy && z.y2-camY>wy) || (z.y1-camY<-wy && z.y2-camY<-wy)) continue;
    var al = Math.max(0, z.t/0.32);
    /* 用 globalAlpha 代替每帧拼两条 rgba 字符串；颜色固定，透明度单独变 */
    ctx.globalAlpha = al * 0.9;
    ctx.strokeStyle = '#8cdcff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(z.x1, z.y1);
    for (var sgi=1; sgi<seg; sgi++){
      var tt = sgi/seg;
      ctx.lineTo(z.x1 + (z.x2-z.x1)*tt + vrnd(-9,9), z.y1 + (z.y2-z.y1)*tt + vrnd(-9,9));
    }
    ctx.lineTo(z.x2, z.y2);
    ctx.stroke();
    ctx.globalAlpha = al * 0.5;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4; ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawMeteors(){
  if (!G.meteors || !G.meteors.length) return;
  var camX = G.cam.x, camY = G.cam.y, wx = VW/2+24, wy = VH/2+24;
  var _mpaint = false;
  for (var i=0;i<G.meteors.length;i++){
    var me = G.meteors[i];
    if (!(me.t > 0)) continue;
    if (Math.abs(me.x-camX) > wx+me.r || Math.abs(me.y-camY) > wy+me.r) continue;
    var k = Math.max(0, me.t/0.75);
    if (!_mpaint){ ctx.fillStyle = '#b5563a'; _mpaint = true; }
    ctx.beginPath(); ctx.arc(me.x, me.y, me.r, 0, 6.28);
    ctx.strokeStyle = 'rgba(255,106,74,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(me.x, me.y, me.r*k, 0, 6.28);
    ctx.strokeStyle = 'rgba(255,154,74,0.85)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.beginPath();
    ctx.arc(me.x + me.r*0.55*k, me.y - me.r*0.55*k, 7, 0, 6.28);
    ctx.fill();
  }
}

function drawGuard(){
  var g = G.guard;
  if (!g) return;
  ctx.save();
  ctx.translate(g.x, g.y);
  var pulse = 0.55 + Math.sin(g.t*6)*0.15;
  ctx.globalAlpha = g.hurt > 0 ? 0.95 : pulse;
  ctx.beginPath();
  ctx.moveTo(0,-18); ctx.lineTo(12,11); ctx.lineTo(0,5); ctx.lineTo(-12,11);
  ctx.closePath();
  ctx.fillStyle = 'rgba(126,240,220,0.30)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(126,240,220,0.95)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.beginPath(); ctx.arc(0,0,g.r,0,6.28);
  ctx.strokeStyle = 'rgba(126,240,220,0.35)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
  var w2 = 46, hpr = Math.max(0, g.hp/g.hpMax);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(g.x-w2/2, g.y-32, w2, 4);
  ctx.fillStyle = '#a8d0c2'; ctx.fillRect(g.x-w2/2, g.y-32, w2*hpr, 4);
  ctx.fillStyle = 'rgba(190,255,240,0.75)';
  ctx.font = '700 10px ' + FFS; ctx.textAlign = 'center';
  ctx.fillText(EN_LANG ? 'Support' : '援护', g.x, g.y+40);
  ctx.textAlign = 'left';
}

function drawHunter(){
  if (!G.hunter) return;
  var h = G.hunter;
  ctx.save();
  ctx.translate(h.x, h.y);
  var pl = 0.5 + Math.sin(G.time*6)*0.3;
  ctx.beginPath(); ctx.arc(0,0,h.r+16,0,6.28);
  ctx.strokeStyle = 'rgba(255,60,40,'+pl*0.5+')'; ctx.lineWidth = 3; ctx.stroke();
  ctx.rotate(G.time*3);
  ctx.beginPath();
  for (var i=0;i<3;i++){
    var a = i*2.094;
    ctx.moveTo(Math.cos(a)*h.r, Math.sin(a)*h.r);
    ctx.lineTo(Math.cos(a+0.6)*h.r*0.5, Math.sin(a+0.6)*h.r*0.5);
  }
  ctx.strokeStyle = '#ff4a3a'; ctx.lineWidth = 5; ctx.stroke();
  ctx.restore();
  ctx.font = '900 10px ' + FFS;
  ctx.textAlign = 'center'; ctx.fillStyle = P.red;
  ctx.fillText(EN_LANG ? 'Stalker' : '追猎者', h.x, h.y - h.r - 10);
}

var _fogCv = null, _fogW = 0, _fogH = 0, _fogR = 0;
/* 迷雾层缓存：每帧 createRadialGradient + 全屏 fillRect 太贵，
   改成一张按屏幕尺寸预渲染的遮罩，按玩家偏移贴图，边缘用纯色补齐 */
function fogLayer(W, H, R){
  if (_fogCv && _fogW === W && _fogH === H && Math.abs(_fogR - R) < 0.5) return _fogCv;
  var cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(W/2)); cv.height = Math.max(1, Math.round(H/2));
  var c2 = cv.getContext('2d');
  var sx = cv.width/2, sy = cv.height/2, r = R*0.5;
  var g = c2.createRadialGradient(sx, sy, r*0.45, sx, sy, r*1.3);
  g.addColorStop(0, 'rgba(3,10,11,0.02)');
  g.addColorStop(0.6, 'rgba(3,10,11,0.5)');
  g.addColorStop(1, 'rgba(3,10,11,0.72)');
  c2.fillStyle = g;
  c2.fillRect(0, 0, cv.width, cv.height);
  _fogCv = cv; _fogW = W; _fogH = H; _fogR = R;
  return cv;
}

function drawFog(){
  var p = G.player;
  var sx = p.x - G.cam.x + VW/2, sy = p.y - G.cam.y + VH/2;
  var R = Math.min(VW, VH)*0.40;
  var layer = fogLayer(VW, VH, R);
  var ox = sx - VW/2, oy = sy - VH/2;   /* 遮罩相对屏幕的偏移 */
  ctx.fillStyle = 'rgba(3,10,11,0.72)';
  if (oy > 0) ctx.fillRect(0, 0, VW, Math.min(oy, VH));
  if (oy < 0) ctx.fillRect(0, Math.min(VH, oy + VH), VW, VH - Math.min(VH, oy + VH));
  var top = Math.max(0, oy), hh = Math.min(VH, oy + VH) - top;
  if (hh > 0){
    if (ox > 0) ctx.fillRect(0, top, Math.min(ox, VW), hh);
    else if (ox < 0) ctx.fillRect(Math.min(VW, ox + VW), top, VW - Math.min(VW, ox + VW), hh);
  }
  ctx.drawImage(layer, ox, oy, VW, VH);
}

/* 徽记直接按世界坐标画：满屏掉落物时这里省掉每枚一次的 save/translate/restore */
var DRAW_LOWQ = false;
function draw(){
  _diN = 0;
  DRAW_LOWQ = !!(S && S.set && (S.set.quality === 'low' || S.set.eco))
    || AUTOQ.lv >= 2 || SAFEQ.lv >= 2;
  /* 新局/回菜单会把 G.theme 归 0，但底图还烘着上一局的高阶地貌色。
     不比对就会看到「第 1 波」配着上一局的红/蓝底色。这里只在漂移时补烘一次。 */
  if (G && bgLayer && _bgTheme !== (G.theme || 0)) buildVignette();
  var camX = G.cam.x, camY = G.cam.y;
  ctx.setTransform(DPR,0,0,DPR,0,0);
  /* bgLayer 是不透明的径向渐变，铺满即遮住底色；只有它不存在时才需要先填底，
     省掉每帧一次全屏 fillRect（DPR=2 时是 4 倍像素量）。
     正常画质用 bgVigLayer（底图+氛围+暗角已烘成一张），整屏只一次 drawImage；
     低画质/自动降档跳过暗角，改用不带暗角的 bgLayer。 */
  var useVig = bgVigLayer && S && S.set && !DRAW_LOWQ && AUTOQ.lv < 2;
  var bgImg = useVig ? bgVigLayer : bgLayer;
  if (bgImg){
    ctx.drawImage(bgImg, 0, 0, VW, VH);
  } else {
    ctx.fillStyle = P.bg0;
    ctx.fillRect(0,0,VW,VH);
    var th0 = THEME[G.theme || 0];
    if (th0){ ctx.fillStyle = th0.tint; ctx.fillRect(0, 0, VW, VH); }
  }
  drawAirMotes();

  var sh = (G.shake > 0 && !(S.set && S.set.shakeOff)) ? G.shake * 0.5 : 0;
  /* 抖动不该消耗每日种子随机，否则帧率越高消耗越多，榜单结果跟着变 */
  var ox = -camX + VW/2 + (sh ? (REAL_RND()-0.5)*sh : 0);
  var oy = -camY + VH/2 + (sh ? (REAL_RND()-0.5)*sh : 0);

  ctx.save();
  ctx.translate(VW/2, VH/2);
  ctx.scale(VZ, VZ);
  ctx.translate(-VW/2, -VH/2);
  ctx.translate(ox, oy);
  drawGrid(camX, camY);
  drawBoundary(camX, camY);
  drawModGround(camX, camY);
  drawDust(camX, camY);
  drawDeco(camX, camY);

  var i;
  /* 宝石合批：整屏同色宝石按 3 档亮度合成三条 path，内方孔再合一条，
     单枚原来 5~7 次调用，现在整屏十几次 */
  var GB = _gemBuckets;
  GB[0].length = 0; GB[1].length = 0; GB[2].length = 0;
  for (i=0;i<G.gems.length;i++){
    var g = G.gems[i];
    if (Math.abs(g.x-camX) > VW/2+30 || Math.abs(g.y-camY) > VH/2+30) continue;
    var gsz = Math.min(10, 3 + Math.sqrt(g.v) * 0.55);
    var pulse = 0.85 + Math.sin(G.time*6 + g.x*0.05)*0.15;
    var bk = pulse < 0.8 ? 0 : (pulse < 0.92 ? 1 : 2);
    GB[bk].push(g.x, g.y, gsz);
  }
  var gemCols = _GEM_COLS;
  if (SKIN === 'huaxia'){
    for (var gbi=0; gbi<3; gbi++){
      var garr = GB[gbi];
      if (!garr.length) continue;
      ctx.beginPath();
      for (var gj=0; gj<garr.length; gj+=3){
        var gr = Math.max(4.2, garr[gj+2]*1.15);
        ctx.moveTo(garr[gj]+gr, garr[gj+1]);
        ctx.arc(garr[gj], garr[gj+1], gr, 0, 6.28);
      }
      ctx.fillStyle = gemCols[gbi]; ctx.fill();
    }
    /* 描边只画一次，粗细统一 */
    ctx.beginPath();
    for (var gs0=0; gs0<3; gs0++){
      var ga0 = GB[gs0];
      for (var gj0=0; gj0<ga0.length; gj0+=3){
        var gr0 = Math.max(4.2, ga0[gj0+2]*1.15);
        ctx.moveTo(ga0[gj0]+gr0, ga0[gj0+1]);
        ctx.arc(ga0[gj0], ga0[gj0+1], gr0, 0, 6.28);
      }
    }
    ctx.strokeStyle = 'rgba(255,240,200,0.8)'; ctx.lineWidth = 1.6; ctx.stroke();
    /* 内方孔合成一条 path */
    ctx.beginPath();
    for (var gs1=0; gs1<3; gs1++){
      var ga1 = GB[gs1];
      for (var gj1=0; gj1<ga1.length; gj1+=3){
        var gr1 = Math.max(4.2, ga1[gj1+2]*1.15), gh1 = Math.max(2.6, gr1*0.46);
        ctx.rect(ga1[gj1]-gh1/2, ga1[gj1+1]-gh1/2, gh1, gh1);
      }
    }
    ctx.fillStyle = 'rgba(24,16,6,0.92)'; ctx.fill();
  } else {
    for (var gbi2=0; gbi2<3; gbi2++){
      var garr2 = GB[gbi2];
      if (!garr2.length) continue;
      ctx.beginPath();
      for (var gj2=0; gj2<garr2.length; gj2+=3){
        var ghd = garr2[gj2+2]*0.7071, gx2 = garr2[gj2], gy2 = garr2[gj2+1];
        ctx.moveTo(gx2, gy2-ghd); ctx.lineTo(gx2+ghd, gy2);
        ctx.lineTo(gx2, gy2+ghd); ctx.lineTo(gx2-ghd, gy2);
      }
      ctx.fillStyle = gemCols[gbi2]; ctx.fill();
    }
  }

  /* 掉落图标原来是 22–24px 再加一个角标徽记，满地掉落时会糊成一片；
     缩到 16px、去掉角标，并做视口裁剪 */
  /* 掉落图标：同样按世界坐标直画，每件省掉一次 save/translate/restore */
  var pkM = 46;
  for (i=0;i<G.pickups.length;i++){
    var pk = G.pickups[i];
    if (Math.abs(pk.x-camX) > VW/2+pkM || Math.abs(pk.y-camY) > VH/2+pkM) continue;
    var pby = pk.y + Math.sin(G.time*3 + pk.x)*1.5;
    if (pk.type === 'med'){
      ctx.fillStyle = 'rgba(20,50,45,0.9)';
      ctx.fillRect(pk.x-8, pby-8, 16, 16);
      ctx.strokeStyle = '#c9b382'; ctx.lineWidth = 1.6; ctx.strokeRect(pk.x-8, pby-8, 16, 16);
      ctx.fillStyle = '#c9b382';
      ctx.fillRect(pk.x-2, pby-5.2, 4, 10.4); ctx.fillRect(pk.x-5.2, pby-2, 10.4, 4);
    } else if (pk.type === 'magnet'){
      ctx.beginPath(); ctx.arc(pk.x, pby, 8, 0, 6.28);
      ctx.fillStyle = 'rgba(50,40,16,0.9)'; ctx.fill();
      ctx.strokeStyle = P.am; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = P.am;
      ctx.fillRect(pk.x-3.6, pby-5, 2.2, 7.4);
      ctx.fillRect(pk.x+1.4, pby-5, 2.2, 7.4);
      ctx.fillRect(pk.x-3.6, pby+1.4, 7.2, 2.2);
    } else {
      ctx.fillStyle = 'rgba(52,38,12,0.95)';
      ctx.fillRect(pk.x-9, pby-7.5, 18, 15);
      ctx.strokeStyle = P.am; ctx.lineWidth = 1.6; ctx.strokeRect(pk.x-9, pby-7.5, 18, 15);
      ctx.beginPath(); ctx.moveTo(pk.x-9, pby-7.5); ctx.lineTo(pk.x, pby-15); ctx.lineTo(pk.x+9, pby-7.5);
      ctx.strokeStyle = P.am; ctx.stroke();
    }
  }

  ringReset();
  for (i=0;i<G.rings.length;i++){
    var rg = G.rings[i];
    if (Math.abs(rg.x-camX) > VW/2+rg.r+40 || Math.abs(rg.y-camY) > VH/2+rg.r+40) continue;
    ringAdd(rg.x, rg.y, rg.r, rg.col || P.cyRGB, rg.life/rg.max*0.8);
  }
  ringFlush();

  drawEnemyRings(camX, camY);
  ENK = DPR*VZ; ENTX = DPR*(VZ*(ox-VW/2) + VW/2); ENTY = DPR*(VZ*(oy-VH/2) + VH/2);
  _barB.length = 0; _barE.length = 0; _barD.length = 0;
  dotReset();
  /* drawEnemyRings 已经按同一套边界筛过一遍，这里直接复用它产出的可见列表 */
  for (i=0;i<_visE.length;i++) drawEnemy(_visE[i]);
  camReset();
  dotFlush();
  drawBars();

  /* 敌弹合批：按半径三档各合成一条 path，50 颗弹从 200 条命令压到 12 条 */
  var EBK = _ebBk;
  EBK[0].length = 0; EBK[1].length = 0; EBK[2].length = 0;
  for (i=0;i<G.ebullets.length;i++){
    var eb = G.ebullets[i];
    if (Math.abs(eb.x-camX) > VW/2+40 || Math.abs(eb.y-camY) > VH/2+40) continue;
    EBK[eb.r >= 8.5 ? 2 : (eb.r >= 7 ? 1 : 0)].push(eb.x, eb.y, eb.r);
  }
  for (var ebi=0; ebi<3; ebi++){
    var eba = EBK[ebi];
    if (!eba.length) continue;
    ctx.beginPath();
    for (var ebj=0; ebj<eba.length; ebj+=3){
      ctx.moveTo(eba[ebj]+eba[ebj+2], eba[ebj+1]);   /* 不先 moveTo，arc 会把上一个圆连过来 */
      ctx.arc(eba[ebj], eba[ebj+1], eba[ebj+2], 0, 6.28);
    }
    ctx.fillStyle = 'rgba(217,107,138,0.9)'; ctx.fill();
    /* 低画质（自动降档 L2 起）不描边：一圈额外 path 在满屏弹时是最贵的那一遍 */
    if (!(AUTOQ && AUTOQ.lv >= 2)){
      ctx.strokeStyle = 'rgba(255,190,206,0.7)'; ctx.lineWidth = ebi === 2 ? 1.7 : 1.5; ctx.stroke();
    }
  }

  /* 玩家子弹预渲染朝右弹体，每颗只剩 setTransform+drawImage（原华夏皮肤每颗约 9 条命令，射速拉满是最大命令源）。 */
  for (i=0;i<G.bullets.length;i++){
    var b = G.bullets[i];
    if (Math.abs(b.x-camX) > VW/2+60 || Math.abs(b.y-camY) > VH/2+60) continue;
    /* 弹道拖尾：子弹不多时叠一小段尾线，满屏弹时自动关闭 */
    if (!DRAW_LOWQ && G.bullets.length < 90){
      ctx.strokeStyle = P.rgba(P.amRGB, 0.20);
      ctx.lineWidth = Math.max(1, b.r*0.55);
      ctx.beginPath();
      ctx.moveTo(b.x - b.vx*0.026, b.y - b.vy*0.026);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    var bspr = bulletSprite(b.r, SKIN);
    if (bspr){
      var ban = Math.atan2(b.vy, b.vx), bc = Math.cos(ban), bsn = Math.sin(ban);
      var bws = bspr.size / ENK;
      ctx.setTransform(ENK*bc, ENK*bsn, -ENK*bsn, ENK*bc, ENK*b.x + ENTX, ENK*b.y + ENTY);
      ctx.drawImage(bspr.c, -bws*0.5, -bws*0.5, bws, bws);
      continue;
    }
    if (SKIN === 'huaxia'){
      /* 剑气：一段细长光刃，随飞行方向拉出尾芒 */
      var bAng = Math.atan2(b.vy, b.vx);
      var bLen = Math.max(8, b.r*3), bW = Math.max(1.3, b.r*0.62);
      ctx.save();
      ctx.translate(b.x, b.y); ctx.rotate(bAng);
      ctx.fillStyle = P.rgba(P.amRGB, 0.16);
      ctx.beginPath(); ctx.ellipse(-bLen*0.15, 0, bLen*0.85, bW*1.7, 0, 0, 6.28); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bLen*0.55, 0);
      ctx.lineTo(-bLen*0.1, bW);
      ctx.lineTo(-bLen*0.55, 0);
      ctx.lineTo(-bLen*0.1, -bW);
      ctx.closePath();
      ctx.fillStyle = 'rgba(252,244,220,0.96)'; ctx.fill();
      ctx.strokeStyle = P.rgba(P.amRGB, 0.85); ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = P.rgba(P.amRGB,0.3);
      ctx.beginPath(); ctx.arc(b.x-b.vx*0.012, b.y-b.vy*0.012, b.r*1.7, 0, 6.28); ctx.fill();
      ctx.fillStyle = 'rgba(255,224,160,0.96)';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.28); ctx.fill();
    }
  }
  camReset();   /* 子弹逐颗改过矩阵，画角色前必须还原成世界变换 */

  drawPlayer();
  drawMuzzle();
  drawSwords();
  drawGuard();
  drawHunter();

  /* 粒子：透明度量化到 4 档后按颜色合批，整屏只剩几次 fill */
  dotReset();
  for (i=0;i<G.parts.length;i++){
    var pt = G.parts[i];
    if (Math.abs(pt.x-camX) > VW/2+40 || Math.abs(pt.y-camY) > VH/2+40) continue;
    var pfa = pt.life/pt.max;
    if (pfa <= 0.02) continue;
    dotAdd(pt.col, pt.x, pt.y, pt.r, Math.round(pfa*4)/4);
  }
  dotFlush();

  ctx.textAlign = 'center';
  for (i=0;i<G.dmgs.length;i++){
    var dn = G.dmgs[i];
    if (Math.abs(dn.x-camX) > VW/2+60 || Math.abs(dn.y-camY) > VH/2+60) continue;
    ctx.globalAlpha = Math.max(0, 1 - dn.t/dn.life);
    /* 字号固定、不用 shadowBlur：这两个在移动端每帧都最贵 */
    if (dn.big){
      ctx.font = FONT_DMG_BIG;
      ctx.fillStyle = '#ff9c3d';
    } else {
      ctx.font = FONT_DMG;
      ctx.fillStyle = P.rgba(P.inkRGB,0.85);
    }
    /* 飘字大小：手机远看/近看差异很大，给一个三档缩放 */
    var dzr = S.set && S.set.dmgSize;
    var dz0 = (dzr === 'auto') ? ((S.set.quality === 'low') ? 0.85 : 1) : (dzr || 1);
    if (dz0 !== 1){
      ctx.save();
      ctx.translate(dn.x, dn.y);
      ctx.scale(dz0, dz0);
      ctx.fillText(dn.v, 0, 0);
      ctx.restore();
    } else ctx.fillText(dn.v, dn.x, dn.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (modOn('fog')) drawFog();

  var p = G.player;
  if (p.hurtFlash > 0){
    ctx.fillStyle = 'rgba(255,60,40,'+(p.hurtFlash*0.55)+')';
    ctx.fillRect(0,0,VW,VH);
  }
  if (G.state === 'playing' && p.hp/p.hpMax < 0.3) drawHurtEdge();

  drawBountyMark(camX, camY);
  /* 阶段闪现：只叠一层半透明，不新建画布，掉帧风险极低 */
  if (G.flash > 0){
    ctx.fillStyle = 'rgba(236,168,132,' + (G.flash * 0.38).toFixed(3) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
  drawHud();
  drawBossIntro();
}

/* 首领登场卡：0.9 秒，只画一次名字与阶段提示；不参与每帧 HUD 字体缓存 */
function drawBossIntro(){
  var bi = G && G.bossIntro;
  if (!bi || bi.t <= 0 || (G.state !== 'playing' && G.state !== 'paused')) return;
  var q = Math.max(0, Math.min(1, bi.t / (bi.max || 0.9)));
  var a = Math.min(1, (1 - q) * 1.7) * Math.min(1, q * 3.2);
  var cx = VW/2, cy = Math.max(84, VH*0.17);
  var w = Math.min(VW*0.72, 520);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(5,12,13,0.72)';
  ctx.fillRect(cx-w/2, cy-30, w, 62);
  ctx.strokeStyle = 'rgba(216,180,92,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx-w/2, cy-30); ctx.lineTo(cx+w/2, cy-30); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx-w/2, cy+32); ctx.lineTo(cx+w/2, cy+32); ctx.stroke();
  ctx.fillStyle = '#e8c87c';
  ctx.font = '900 ' + Math.round(Math.max(20, Math.min(32, VW*0.065))) + 'px "Noto Serif SC","Songti SC","STSong",serif';
  ctx.fillText(bi.name || '', cx, cy + 4);
  ctx.fillStyle = 'rgba(223,233,230,0.62)';
  ctx.font = '600 ' + Math.round(Math.max(10, Math.min(13, VW*0.029))) + 'px ' + FFS;
  ctx.fillText(EN_LANG ? 'WEAK POINT EXPOSED · 1.35× DAMAGE' : '弱点暴露 · 命中亮斑 1.35 倍伤害', cx, cy + 23);
  ctx.restore();
}

/* 低血红晕只画四边渐变（全屏 alpha 混合在移动端最贵）；渐变按尺寸缓存，尺寸/DPR 变了才重建，否则交界线露馅。 */
var _edgeC = null;
function drawHurtEdge(){
  var eh = Math.round(Math.min(92, VH*0.115));
  var lw = Math.round(Math.max(22, VW*0.10));
  var c = _edgeC;
  if (!c || c.w !== VW || c.h !== VH || c.eh !== eh || c.lw !== lw){
    var R = 'rgba(255,40,30,';
    var gTop = ctx.createLinearGradient(0, 0, 0, eh);
    gTop.addColorStop(0, R+'1)'); gTop.addColorStop(1, R+'0)');
    var gBot = ctx.createLinearGradient(0, VH, 0, VH-eh);
    gBot.addColorStop(0, R+'1)'); gBot.addColorStop(1, R+'0)');
    var gLef = ctx.createLinearGradient(0, 0, lw, 0);
    gLef.addColorStop(0, R+'1)'); gLef.addColorStop(1, R+'0)');
    var gRig = ctx.createLinearGradient(VW, 0, VW-lw, 0);
    gRig.addColorStop(0, R+'1)'); gRig.addColorStop(1, R+'0)');
    c = _edgeC = {w:VW, h:VH, eh:eh, lw:lw, top:gTop, bot:gBot, lef:gLef, rig:gRig};
  }
  var pulse2 = 0.15 + Math.sin(G.time*5)*0.08;
  ctx.globalAlpha = Math.min(0.62, pulse2*1.35);
  ctx.fillStyle = c.top; ctx.fillRect(0, 0, VW, c.eh);
  ctx.fillStyle = c.bot; ctx.fillRect(0, VH-c.eh, VW, c.eh);
  ctx.fillStyle = c.lef; ctx.fillRect(0, 0, c.lw, VH);
  ctx.fillStyle = c.rig; ctx.fillRect(VW-c.lw, 0, c.lw, VH);
  ctx.globalAlpha = 1;
}

/* 悬赏精英不在视野内时，在屏幕边缘给一个指向箭头（世界→屏幕要乘 VZ） */
function drawBountyMark(camX, camY){
  var e = G.bountyRef;
  if (!e || e.dead) return;
  if (G.enemies.indexOf(e) < 0){ G.bountyRef = null; return; }
  var vz = VZ || 1;
  var sx = (e.x - camX) * vz + VW/2, sy = (e.y - camY) * vz + VH/2;
  var m = 26;
  if (sx > m && sx < VW - m && sy > SAFE_T + m && sy < VH - m) return;
  var cx = VW/2, cy = VH/2, dx = sx - cx, dy = sy - cy;
  var tx = (cx - m) / Math.max(1e-4, Math.abs(dx));
  var ty = (cy - SAFE_T - m) / Math.max(1e-4, Math.abs(dy));
  var t = Math.min(tx, ty, 1);
  var px = cx + dx*t, py = cy + dy*t;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.globalAlpha = 0.62 + Math.sin(G.time*7)*0.22;
  ctx.fillStyle = P.am;
  ctx.beginPath();
  ctx.moveTo(12, 0); ctx.lineTo(-6, 6.5); ctx.lineTo(-6, -6.5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ================= UI ================= */
var SCREENS = ['scrMenu','scrMeta','scrChars','scrCodex','scrStats','scrSet','scrLevel','scrShop','scrPause','scrOver'];
var elToast = document.getElementById('toast');
var elComboToast = document.getElementById('comboToast');
var toastTimer = null;
var hintTimer = null;
var _hintElC = null;   /* 缓存的提示条节点：drawHud 每帧要用，别重复查 DOM */

/* 英文模式下的短提示：toast/hint 里大量直接写死中文，tx() 只覆盖了少数正则，
   玩家在最需要反馈的时刻（金币不足/守关超时/飞剑已满）看到的是中文。
   这里做一张精确+模式两段式对照表，命中就换，没命中保持原样（不会再退回乱码） */
var _EN_MSG = {
'金币不足':'Not enough Gold', '星核不足':'Not enough Cores',
'复活':'Revived', '速度 ×1':'Speed ×1',
'守关重甲出现 · 50 秒内击杀，超时全场狂暴':'Gate Brute · kill in 50s or all enrage',
'守关达成 · 星核 +2，金币 +60':'Gate cleared · +2 cores, +60 coins',
'守关超时 · 全场敌人狂暴':'Gate failed · all enemies enraged',
'悬赏已清除 · +45 金币 +3 星核':'Bounty cleared · +45 coins, +3 cores',
'喘息波：怪物变少，掉落翻倍':'Breathing wave · fewer foes, double drops',
'活动区开始收缩，边界逼近':'Arena shrinking · edges closing in',
'周目规则：活动区已收缩，务必注意走位':'Cycle rule · arena shrank, mind your footing',
'已满级：经验自动折成金币，磁铁不再掉落':'Max level · XP turns into coins',
'飞剑已满 3 把':'Swords already at 3',
'获得飞剑 · 可替你挡下一次伤害':'Sword gained · blocks one hit',
'飞剑已淬锋':'Sword already sharpened',
'先凑齐 3 把飞剑再淬锋':'Collect 3 swords first',
'淬锋要等下一次补给站':'Sharpen at the next supply stop',
'飞剑淬锋 · 擦到敌人即削掉 DPS 的一半':'Sword sharpened · graze halves DPS',
'经验磁铁':'XP magnet', '补给箱':'Supply crate', '补给箱 · +80 金币':'Supply crate · +80 coins',
'强化已全满：回复 35% 生命，+20 金币':'Upgrades maxed · heal 35%, +20 coins',
'已抵达地图边界':'Map edge reached',
'发电机失守':'Generator lost',
'援护分身已消散':'Escort clone faded',
'另一个窗口也在玩 · 存档会互相覆盖，建议只留一个':'Another window is playing · saves will collide',
'帧率偏低 · 已自动降画质并降到 ×1，不打断本局':'Low FPS · quality lowered, speed reset',
'存档已导入 · 缺失字段已补默认':'Save imported · missing fields filled',
'存档格式不对或版本过旧':'Bad save format or too old',
'存档已清除':'Save cleared', '导出失败':'Export failed',
'已锁定本页商品':'This tab locked', '已解锁本页商品':'This tab unlocked',
'已结算 +':'Settled +', '再点一次「返回主菜单」＝结算并放弃本局':'Tap again to settle and quit',
'每日挑战':'Daily challenge', '第 1 波':'Wave 1',
'检测到中文输入法：WASD 可能无效，请切到英文输入再移动':'Chinese IME detected · switch to English for WASD',
'引导完成，放手打':'Guide done · go wild',
'引导 1/3：拖动屏幕或用 WASD 移动，武器会按当前瞄准优先级开火（顶部可切换）':'Guide 1/3 · drag or WASD to move; weapons fire by the current aim priority (top bar)',
'引导 2/3：走到青色晶体上吸经验，升级时选一张强化':'Guide 2/3 · walk onto cyan shards for XP, pick a card on level up',
'引导 3/3：每 5 波开一次波间商店，金币换补给':'Guide 3/3 · shop opens every 5 waves',
'悬赏精英出现了：击杀它额外拿金币与星核':'Bounty elite: kill it for bonus coins and cores',
'练习场不计星核与战绩；底部显示近 3 秒实测 DPS':'Practice: no cores or records; bottom shows live DPS',
'练习模式：不计星核与战绩':'Practice mode · no cores or records',
'本地存储不可用：本局进度不会保存，刷新后无法继续':'Storage unavailable · progress will not be saved'
};
var _LOC_C = Object.create(null), _LOC_N = 0, _LOC_Q = [];
function locMsg(text){
  if (!text) return text;
  if (_EN_MSG[text]) return _EN_MSG[text];
  if (_LOC_C[text] !== undefined) return _LOC_C[text];
  var _o = _locMsgRaw(text);
  _LOC_C[text] = _o; _LOC_Q.push(text);
  if (++_LOC_N > 300){
    var _lcut = _LOC_Q.splice(0, 64);
    for (var _lqi=0; _lqi<_lcut.length; _lqi++) delete _LOC_C[_lcut[_lqi]];
    _LOC_N -= _lcut.length;
  }
  return _o;
}
function _locMsgRaw(text){
  var m;
  if ((m = text.match(/^第\s*(\d+)\s*波$/))) return 'Wave ' + m[1];
  if ((m = text.match(/^第\s*(\d+)\s*周目$/))) return 'Cycle ' + m[1];
  if (text === '支线 · 不受伤') return 'Side · no damage';
  if ((m = text.match(/^支线 (\d+)\/(\d+)$/))) return 'Side ' + m[1] + '/' + m[2];
  if ((m = text.match(/^速度 ×([\d.]+)$/))) return 'Speed ×' + m[1];
  if ((m = text.match(/^异变 · (.*)$/))) return 'Mutation · ' + m[1];
  if (text === '双生首领加入战场') return 'Twin bosses incoming';
  if (text === '发生器失守') return 'Generator lost';
  if ((m = text.match(/^守关重甲出现 · 50 秒内击杀，超时全场狂暴$/))) return 'Gate guardian: kill in 50s or enemies enrage';
  if (text === '守关达成 · 星核 +2，金币 +60') return 'Gate cleared · Cores +2, Gold +60';
  if (text === '守关超时 · 全场敌人狂暴') return 'Gate timeout · all enemies enraged';
  if (text === '支线达成 · 增伤 +12%，金币 +40') return 'Side quest done · +12% damage, +40 Gold';
  if ((m = text.match(/^地貌变化 · (.*)$/))) return 'Terrain shift · ' + m[1];
  if ((m = text.match(/^继续 · 第 (\d+) 波$/))) return 'Continue · wave ' + m[1];
  if ((m = text.match(/^每日挑战 (.+)$/))) return 'Daily challenge · ' + m[1];
  if ((m = text.match(/^进化：(.*)$/))) return 'Evolution: ' + m[1];
  if ((m = text.match(/^质变 · (.*)$/))) return 'Ascension · ' + m[1];
  if ((m = text.match(/^帧率偏低 · 本段已自动降到 ×(.*)$/))) return 'Low FPS · auto speed ×' + m[1];
  if ((m = text.match(/^运行异常：(.*)$/))) return 'Runtime error: ' + m[1];
  if ((m = text.match(/^连杀 (\d+) · 星核 \+(\d+)$/))) return 'Streak ' + m[1] + ' · Cores +' + m[2];
  if ((m = text.match(/^已结算 \+(.*)$/))) return 'Settled +' + m[1];
  if (text.indexOf('活动区') === 0) return 'Arena event';
  return text;
}

function toast(text){
  /* toast 是 textContent 直接写入，不经过 DOM 翻译；英文模式下这里统一过一次 tx，
     否则"已锁定 / 跳过强化 / 存档已清除"这类提示会孤零零地闪一行中文 */
  /* 顺序很关键：tx 会把"伤害/生命/移速"这类词全局替换，
     先 tx 再 locMsg 会让 _EN_MSG 里的整句键全部失配，出现"挡下一次Damage"这种半中半英。
     先按整句精确翻译，没命中再退回 tx 的逐词替换 */
  var _tm = text;
  if (EN_LANG){
    _tm = locMsg(text);
    if (_tm === text) _tm = tx(text);
  }
  elToast.textContent = _tm;
  /* 长句压到首领血条就收一档字号 */
  try{ elToast.classList.toggle('long', String(elToast.textContent).length > 12); }catch(e){}
  elToast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ elToast.classList.remove('on'); }, 1500);
}

var comboToastTimer = null;
function comboToast(text){
  if (!elComboToast) return;
  var t2 = EN_LANG ? locMsg(text) : text;
  /* 连杀每几秒就弹一次，同文案只该写一次 DOM */
  if (elComboToast.textContent === t2 && elComboToast.classList.contains('on')){ return; }
  elComboToast.textContent = t2;
  elComboToast.classList.add('on');
  clearTimeout(comboToastTimer);
  comboToastTimer = setTimeout(function(){ elComboToast.classList.remove('on'); }, 1200);
}

function hint(text, ms){
  var el = document.getElementById('hint');
  /* v76：整条 .hint 是 pointer-events:none（否则会挡住底部摇杆/走位触控），
     绑在它身上的 click 永远收不到事件，等于"点一下关闭"从来没生效。
     改成一个独立的小 × 按钮，只给它自己开 pointer-events:auto */
  var ht = el.querySelector('.htxt');
  if (!ht){
    el.innerHTML = '';
    ht = document.createElement('span'); ht.className = 'htxt'; el.appendChild(ht);
    var hx = document.createElement('button');
    hx.type = 'button'; hx.className = 'hx'; hx.textContent = '×';
    hx.setAttribute('aria-label', EN_LANG ? 'close hint' : '关闭提示');
    hx.addEventListener('click', function(ev2){
      try{ ev2.preventDefault(); ev2.stopPropagation(); }catch(e){}
      el.classList.add('off'); clearTimeout(hintTimer);
    });
    el.appendChild(hx);
    el._b = 1;
  }
  ht.textContent = EN_LANG ? locMsg(text) : text;
  el.classList.remove('off', 'hide');
  _hintElC = el;
  el._h = el.offsetHeight || el._h || 0;   /* 提示条高度实测一次，底部 HUD 据此让位 */
  clearTimeout(hintTimer);
  hintTimer = setTimeout(function(){ el.classList.add('off'); }, ms || 6000);
}

function showScreen(id){
  /* 切页面时把连杀播报收掉，别在菜单/结算页上还飘着一行 */
  if (elComboToast){ elComboToast.classList.remove('on'); clearTimeout(comboToastTimer); }
  for (var i=0;i<SCREENS.length;i++){
    var s = document.getElementById(SCREENS[i]);
    if (s) s.classList.add('hide');
  }
  if (id){
    var t = document.getElementById(id);
    if (t) t.classList.remove('hide');
  }
  /* 暂停/倍速悬浮条只属于战斗画面：菜单、暂停、选卡、商店、结算页面都该让开，
     否则菜单里就能点到“暂停”，看起来像已经开局了。 */
  var _tools = document.querySelector('.tools');
  if (_tools) _tools.style.display = id ? 'none' : 'flex';
  /* 角色/基地/战绩/设置/商店都是每次重渲染 innerHTML 出来的中文，启动时那次 localizeDOM 管不到 */
  if (typeof EN_LANG !== 'undefined' && EN_LANG) localizeDOM();
}

function metaCycle(){ return Math.max(1, S.set.cycle || 1); }

function metaCap(m){ return m.max + (metaCycle() - 1) * 2; }

function metaCost(m, lv){
  var cyc = metaCycle();
  var raw = m.cost * Math.pow(1.7, lv) * Math.pow(1.7, cyc - 1);
  /* 周目/等级叠到极高时 1.7^n 会溢出成 Infinity：按钮价格会显示异常，
     购买判定也永远为假。星核本体上限是 1e15，这里同步收口，保证价格始终可显示、可比较。 */
  if (!isFinite(raw)) return 1e15;
  return Math.min(1e15, Math.max(1, Math.round(raw)));
}

function renderMenu(){
  document.getElementById('menCore').textContent = fmt(S.core);
  var bdCur = (S.bestByDiff || {})[S.diff] || null;
  document.getElementById('menBest').textContent = EN_LANG
    ? ((bdCur && bdCur.wave > 0 ? ('This difficulty: wave ' + bdCur.wave + '　') : '')
      + (S.best.wave > 0
        ? ('All-time: wave ' + S.best.wave + ' / ' + fmt(S.best.kills) + ' kills')
        : 'Best: no runs yet'))
    : ((bdCur && bdCur.wave > 0 ? ('本档最佳：第 ' + bdCur.wave + ' 波　') : '')
      + (S.best.wave > 0
        ? ('总纪录：第 ' + S.best.wave + ' 波 / 击杀 ' + fmt(S.best.kills))
        : '最佳：尚未出战'));
  /* 最佳波次到下一个整十档的进度：比单纯一行"最佳 12 波"更能催一把 */
  (function(){
    var bw = (S.best && S.best.wave) || 0;
    var nxt = bw < 10 ? 10 : (Math.floor(bw/10)+1)*10;
    var prev = bw < 10 ? 0 : Math.floor(bw/10)*10;
    var pct = Math.max(0, Math.min(100, Math.round((bw - prev) / (nxt - prev) * 100)));
    var host2 = document.getElementById('menBest');
    var pb = document.getElementById('menProg');
    if (!pb){
      pb = document.createElement('div');
      pb.id = 'menProg';
      pb.style.cssText = 'margin:6px 0 0;height:3px;border-radius:2px;background:rgba(143,166,160,.16);overflow:hidden';
      pb.innerHTML = '<i style="display:block;height:100%;width:0;background:linear-gradient(90deg,#7fb3a0,#c8a24e)"></i>';
      /* menBest 在 meta-line 这个 flex 行里；进度条/存档/今日统计都是整行文本，
         插进 flex 行会被挤成一条窄列。统一插到 meta-line 之后。 */
      var meta2 = host2 ? host2.closest('.meta-line') : null;
      if (meta2 && meta2.parentNode) meta2.parentNode.insertBefore(pb, meta2.nextSibling);
      else if (host2 && host2.parentNode) host2.parentNode.insertBefore(pb, host2.nextSibling);
    }
    var f2 = pb.querySelector('i');
    if (f2) f2.style.width = pct + '%';
    pb.title = EN_LANG ? ('Wave ' + bw + ' · next milestone ' + nxt) : ('第 ' + bw + ' 波 · 下一里程碑 ' + nxt + ' 波');
  })();
  (function(){
    var host3 = document.getElementById('menProg');
    var ms2 = document.getElementById('menSaved');
    if (!ms2){
      ms2 = document.createElement('p');
      ms2.id = 'menSaved';
      ms2.className = 'sub';
      ms2.style.cssText = 'margin:4px 0 0;font-size:10.5px;opacity:.5';
      /* menProg 已在 meta-line 外；旧页面里如果还在 flex 行内，也一并挪出来 */
      var metaS = host3 ? host3.closest('.meta-line') : null;
      if (metaS && metaS.parentNode) metaS.parentNode.insertBefore(ms2, metaS.nextSibling);
      else if (host3 && host3.parentNode) host3.parentNode.insertBefore(ms2, host3.nextSibling);
    }
    var st2 = S._savedAt || 0;
    if (st2 && !isFinite(new Date(st2).getTime())) st2 = 0;
    if (st2){
      var d2 = new Date(st2);
      ms2.textContent = (EN_LANG ? 'Saved ' : '存档更新 ')
        + ('0'+(d2.getMonth()+1)).slice(-2) + '.' + ('0'+d2.getDate()).slice(-2)
        + ' ' + ('0'+d2.getHours()).slice(-2) + ':' + ('0'+d2.getMinutes()).slice(-2);
    } else ms2.textContent = '';
  })();
  (function(){
    var bd3 = document.getElementById('menToday');
    if (!bd3){
      bd3 = document.createElement('p');
      bd3.id = 'menToday';
      bd3.className = 'sub';
      bd3.style.cssText = 'margin:2px 0 0;font-size:10.5px;opacity:.55';
      var ms3 = document.getElementById('menSaved');
      /* 今日统计是整段长文本，不能塞进 meta-line 的 flex 行 */
      var metaT = ms3 ? ms3.closest('.meta-line') : null;
      if (metaT && metaT.parentNode) metaT.parentNode.insertBefore(bd3, metaT.nextSibling);
      else if (ms3 && ms3.parentNode) ms3.parentNode.insertBefore(bd3, ms3.nextSibling);
    }
    var td = todayKey();
    /* v148：S.today 每天都会初始化成 0/0/0，只看对象存在会把“今天还没打”
       显示成“今日最佳：第 0 波 / 击杀 0”。至少有一局或一次击杀才算有战绩。 */
    var tdy = (S.today && S.today.d === td && ((S.today.runs || 0) > 0 || (S.today.wave || 0) > 0 || (S.today.kills || 0) > 0))
      ? S.today : null;
    bd3.textContent = tdy
      ? (EN_LANG ? ('Today best: wave ' + tdy.wave + ' · ' + fmt(tdy.kills || 0) + ' kills')
                 : ('今日最佳：第 ' + tdy.wave + ' 波 / 击杀 ' + fmt(tdy.kills || 0)))
      : (EN_LANG ? 'Today best: none yet' : '今日最佳：还没打');
    /* 下一角色还差多少星核：角色页要进去才看得到，主菜单直接给个数 */
    var lkChar = null;
    for (var ck in CHARS){
      var cd = CHARS[ck];
      if (S.chars[cd.key]) continue;
      if (!lkChar || cd.cost < lkChar.cost) lkChar = cd;
    }
    if (lkChar){
      var short0 = Math.max(0, lkChar.cost - (S.core || 0));
      bd3.textContent += short0
        ? (EN_LANG ? ('　·　next survivor ' + short0 + ' Cores away') : ('　·　解锁「' + lkChar.name + '」还差 ' + fmt(short0) + ' 星核'))
        : (EN_LANG ? ('　·　next survivor ready: ' + lkChar.name) : ('　·　可解锁「' + lkChar.name + '」'));
    }
    /* 本周目进度：周目越高怪越硬，玩家需要知道自己在第几周目、打到了哪 */
    var cyNow = (S.set && S.set.cycle) || 1;
    var cb2 = (S.cycBest || {})[cyNow] || 0;
    bd3.textContent += (EN_LANG ? ('　·　cycle ' + cyNow + ' best wave ' + cb2)
                                : ('　·　第' + cyNow + '周目最佳 第 ' + cb2 + ' 波'));
    /* 累计星核：看得到长期收入才愿意继续刷 */
    if (S.coreEarned){
      bd3.textContent += EN_LANG
        ? ('　·　earned ' + fmt(S.coreEarned) + ' Cores')
        : ('　·　累计 ' + fmt(S.coreEarned) + ' 星核');
    }
    if (tdy && tdy.runs) bd3.textContent += EN_LANG ? ('　·　' + tdy.runs + ' runs today') : ('　·　今日已玩 ' + tdy.runs + ' 局');
    /* 里程碑与周目奖励：不依赖累计星核，新号也该看到 */
    {
      var bw2 = (S.best && S.best.wave) || 0;
      var nx2 = bw2 < 10 ? 10 : (Math.floor(bw2/10)+1)*10;
      bd3.textContent += EN_LANG
        ? ('　·　' + Math.max(0, nx2 - bw2) + ' waves to ' + nx2)
        : ('　·　距下一里程碑（' + nx2 + ' 波）还差 ' + Math.max(0, nx2 - bw2) + ' 波');
      /* 本周目 10 波奖励是否已领（地狱档首通） */
      var cy10 = (S.set && S.set.cycle) || 1;
      bd3.textContent += (S.set.hellClear || 0) >= cy10
        ? (EN_LANG ? '　·　cycle bonus claimed' : ('　·　第' + cy10 + '周目 10 波奖励已领'))
        : (EN_LANG ? '　·　cycle bonus unclaimed' : ('　·　第' + cy10 + '周目 10 波奖励未领'));
    }
    if (S.streak && S.streak.days > 1){
      bd3.textContent += EN_LANG
        ? ('　·　streak ' + S.streak.days + 'd')
        : ('　·　连续 ' + S.streak.days + ' 天');
    }
    /* 上一局死在哪：主菜单应该一句话交代，进战绩页才知道太绕 */
    var lr0 = (S.runs && S.runs[0]) || null;
    if (lr0){
      bd3.textContent += EN_LANG
        ? ('　·　last: wave ' + lr0.w + ' · ' + runCauseText(lr0.c))
        : ('　·　上局 第 ' + lr0.w + ' 波 · ' + runCauseText(lr0.c));
    }
    /* 一行塞六七段信息在小屏上会折成三行，主按钮被挤下去：
       首行只留"今日最佳"，其余塞进可折叠的详细行 */
    (function(){
      var parts0 = (bd3.textContent || '').split('　·　');
      var rest0 = parts0.slice(1).join('　·　');
      bd3.textContent = parts0[0] || '';
      var dt2 = document.getElementById('menDetail');
      if (!dt2){
        dt2 = document.createElement('p');
        dt2.id = 'menDetail';
        dt2.className = 'sub';
        dt2.style.cssText = 'margin:2px 0 0;font-size:10.5px;opacity:.55;display:' + (S.set.menOpen ? 'block' : 'none');
        bd3.parentNode.insertBefore(dt2, bd3.nextSibling);
      }
      dt2.textContent = rest0;
      if (!dt2._jb){
        dt2._jb = 1;
        dt2.style.cursor = 'pointer';
        dt2.addEventListener('click', function(){
          var sb = document.querySelector('[data-scr="scrStats"]');
          if (sb) sb.click();
        });
      }
      var tg2 = document.getElementById('menMore');
      if (!tg2){
        tg2 = document.createElement('button');
        tg2.id = 'menMore';
        tg2.style.cssText = 'font-family:inherit;margin:3px 0 0;background:transparent;border:0;color:#8fb3a6;font-size:10.5px;padding:0;cursor:pointer;text-decoration:underline';
        dt2.parentNode.insertBefore(tg2, dt2.nextSibling);
        tg2.addEventListener('click', function(){
          S.set.menOpen = !S.set.menOpen;
          dt2.style.display = S.set.menOpen ? 'block' : 'none';
          tg2.textContent = S.set.menOpen ? (EN_LANG ? 'Less' : '收起') : (EN_LANG ? 'More info' : '更多信息');
          try{ saveNow(); }catch(e){}
        });
      }
      tg2.textContent = S.set.menOpen ? (EN_LANG ? 'Less' : '收起') : (EN_LANG ? 'More info' : '更多信息');
      /* 没内容时别再挂一个“更多信息”按钮：新档只有“今日最佳：还没打”，
         点开下面一片空白，看起来像按钮坏了 */
      tg2.style.display = rest0 ? '' : 'none';
      dt2.style.display = (rest0 && S.set.menOpen) ? 'block' : 'none';
    })();
  })();
  var seg = document.getElementById('segDiff').children;
  for (var i=0;i<seg.length;i++){
    seg[i].classList.toggle('on', seg[i].getAttribute('data-d') === S.diff);
  }
    var mc = document.getElementById('menCycle');
    if (mc){
      /* 异变每波不重复，条数上限就是 MODS.length；不封顶的话周目越高越会写出
         “异变 +999 条”，实际最多只抽到 36 种，玩家会以为机制坏了 */
      var _mutMax = (typeof MODS !== 'undefined' ? MODS.length : 36);
      var _mutN = Math.min(_mutMax, Math.max(0, (S.set.cycle || 1) - 1));
      mc.style.fontSize = '12px';
      mc.title = EN_LANG ? ('Per cycle: Mutations +1 (max ' + _mutMax + ' unique per wave), enemy speed +8%, enemy HP +12%, arena shrinks 7% (max 22%)')
                         : ('每进一个周目：异变 +1 条（单波最多 ' + _mutMax + ' 种）· 怪速 +8% · 血量 +12% · 活动区 -7%（最多 -22%）');
      var left = Math.max(0, 50 - (S.best.wave||0));
      if (EN_LANG){
        mc.textContent = (S.set.cycle > 1)
          ? ('Cycle ' + S.set.cycle + ' · Mutations +' + _mutN)
          : (left + ' waves to Cycle 2');
      } else {
        mc.textContent = (S.set.cycle > 1)
          ? ('第 ' + S.set.cycle + ' 周目 · 异变 +' + _mutN + ' 条')
          : ('第 1 周目 · 还差 ' + left + ' 波进第 2 周目');
      }
      mc.style.cursor = 'help';
    }
  var dd = DIFF[S.diff] || DIFF.normal;
  var rsv = document.getElementById('btnContinueRun');
  if (rsv){
    /* 只看 wave>1 会漏掉"第 1 波内暂停/切语言/关页"的存档点：存档其实在，按钮却不给，
       用户以为丢了就点开始，新局直接把存档覆盖掉。给 10 秒进度就算有效 */
    /* 停在第 1 波前 10 秒的选卡/商店续局点也要给「继续」：
       自动续局已跳过 needPick，若这里再隐藏按钮，玩家会以为存档丢了。 */
    if (S.checkpoint && (S.checkpoint.wave > 1 || (S.checkpoint.time || 0) >= 10 || !!S.checkpoint.needPick)){
      rsv.style.display = '';
      rsv.textContent = (EN_LANG ? 'Continue · W' : '继续 · 第 ') + S.checkpoint.wave + (EN_LANG ? '' : ' 波');
    } else rsv.style.display = 'none';
  }
  var qb = document.getElementById('questBox');
  if (qb) qb.innerHTML = questBar();
  var tag = document.getElementById('menTodayTag');
  if (tag){
    var dn = (window._questDone || 0);
    var ddone = (S.daily && S.daily.date === todayKey() && S.daily.best > 0);
    tag.textContent = (EN_LANG ? '' : '') + dn + '/' + QUESTS.length
      + (ddone ? ((EN_LANG ? ' · best ' : ' · 最佳 ') + S.daily.best + (EN_LANG ? '' : ' 波')) : '');
  }
  var ds = document.getElementById('btnDailyStart');
  if (ds) ds.onclick = function(){ sfx('ui'); startDaily(); };
  var el = document.getElementById('diffDesc');
  if (el){
    var line = EN_LANG
      ? ('Enemy HP ×' + dd.hpMul.toFixed(2) + ' · Spawn ×' + dd.rateMul.toFixed(2) + ' · Cores ×' + dd.reward.toFixed(1))
      : ('敌人血量 ×' + dd.hpMul.toFixed(2) + '　刷怪密度 ×' + dd.rateMul.toFixed(2) + '　星核收益 ×' + dd.reward.toFixed(1));
    var tip = diffSuggest();
    if (tip) line += '<br><span style="color:#c8a24e">' + tip + '</span>';
    el.innerHTML = line;
  }
}

function diffSuggest(){
  if (!S.runs || S.runs.length < 3) return '';
  /* v147：只拿当前难度的最近几局做判断。混入地狱/休闲局再套普通难度基准，
     会出现"最近 5 局平均 12 波，建议降档"这类完全看错样本的建议。 */
  var recent = [], i0;
  for (i0 = 0; i0 < S.runs.length && recent.length < 5; i0++){
    var r0d = S.runs[i0];
    if (runDiffKey(r0d, '__none') === S.diff) recent.push(r0d);
  }
  if (recent.length < 3) return '';
  var sum = 0;
  for (var i=0;i<recent.length;i++) sum += recent[i].w;
  var avg = sum / recent.length;
  var base = {easy:10, normal:18, inferno:48}[S.diff] || 18;
  var keys = ['easy','normal','inferno'];
  var idx = keys.indexOf(S.diff);
  if (idx < 0) idx = 1;
  var LBL = {easy:'休闲',normal:'普通',inferno:'地狱'};
  if (EN_LANG){
    var enl = function(k){ var d = DIFF[k]; return (d && d.name) || k; };
    if (avg < base*0.62 && idx > 0) return 'Last ' + recent.length + ' runs averaged wave ' + Math.round(avg) + ' — try ' + enl(keys[idx-1]) + ' next.';
    if (avg > base*1.35 && idx < keys.length-1) return 'Last ' + recent.length + ' runs averaged wave ' + Math.round(avg) + ' — ' + enl(keys[idx+1]) + ' is worth a shot.';
    return '';
  }
  if (avg < base*0.62 && idx > 0) return '最近 ' + recent.length + ' 局平均 ' + Math.round(avg) + ' 波，可以考虑降到「' + LBL[keys[idx-1]] + '」';
  if (avg > base*1.35 && idx < keys.length-1) return '最近 ' + recent.length + ' 局平均 ' + Math.round(avg) + ' 波，已经偏轻松，可以试试「' + LBL[keys[idx+1]] + '」';
  return '';
}

function renderMeta(){
  document.getElementById('metaCore').textContent = fmt(S.core);
  var GROUPS = {power:'基础', vigor:'基础', swift:'基础', magnet:'资源', focus:'资源', fortune:'资源'};
  var html = '', lastG = '';
  for (var i=0;i<META.length;i++){
    var m = META[i];
    var grp = GROUPS[m.id] || '其他';
    if (grp !== lastG){
      lastG = grp;
      html += '<div class="qrow" style="margin-top:6px;opacity:.6">' + grp + '</div>';
    }
    var lv = S.up[m.id] || 0;
    var cap = metaCap(m);
    var maxed = lv >= cap;
    html += '<div class="row">'
      + '<div class="info"><h4>' + m.name + '</h4><p>' + m.desc + '</p>'
      + '<div class="lv">等级 ' + lv + ' / ' + cap + '　第' + metaCycle() + '周目上限</div></div>'
      + (maxed ? '<button class="buy" disabled>已满级</button>'
               : '<button class="buy" data-buy="' + m.id + '">' + fmt(metaCost(m, lv)) + '</button>')
      + '</div>';
  }
  document.getElementById('metaList').innerHTML = html;
}

function renderChars(){
  document.getElementById('charCore').textContent = fmt(S.core);
  var html = '';
  var keys = Object.keys(CHARS);
  for (var i=0;i<keys.length;i++){
    var c = CHARS[keys[i]];
    var owned = !!S.chars[c.key];
    var sel = S.char === c.key;
    var cbest = (S.charBest || {})[c.key] || 0;
    html += '<div class="charrow' + (sel ? ' on' : '') + '">'
      + '<span class="chart" style="color:' + c.color + '"></span>'
      + '<div class="info"><h4>' + c.name + (sel ? ' <span style="font-size:10px;color:#7fb3a0">出战中</span>' : '') + '</h4>'
      + '<p>' + c.desc + (cbest ? (EN_LANG ? ('　·　best wave ' + cbest) : ('　·　最佳 第 ' + cbest + ' 波')) : '') + '</p>'
      + (function(){
          /* 基地强化是乘在角色基础值上的：只显示 c.hp/c.dmg，玩家会以为加成没生效 */
          var mm = S.up || {};
          var eHp = c.hp + 12 * (mm.vigor || 0);
          var eDmg = Math.round(c.dmg * (1 + 0.05 * (mm.power || 0)) * 10) / 10;
          var eSpd = Math.round(c.spd * (1 + 0.03 * (mm.swift || 0)));
          var eCol = Math.round(c.collect * (1 + 0.06 * (mm.magnet || 0)));
          var eCr = (0.05 + 0.02 * (mm.focus || 0)) * 100;
          var eAr = Math.round(((c.armor || 0) + 0.03 * (mm.armor || 0)) * 100);
          var hasM = !!(mm.vigor || mm.power || mm.swift || mm.magnet || mm.focus || mm.armor || c.armor);
          return '<details class="numfold"><summary>' + (EN_LANG ? 'Stats' : '数值')
            + (hasM ? (EN_LANG ? ' · incl. bonuses' : ' · 含加成') : '') + '</summary><p>'
            + (EN_LANG
                ? ('HP ' + eHp + ' · DMG ' + eDmg + ' · Rate ' + c.rate.toFixed(2) + '/s · Speed ' + eSpd + ' · Pickup ' + eCol + ' · Crit ' + eCr.toFixed(0) + '% · Armor ' + eAr + '%')
                : ('生命 ' + eHp + ' · 伤害 ' + eDmg
                  + ' · 射速 ' + c.rate.toFixed(2) + '/s · 移速 ' + eSpd + ' · 拾取 ' + eCol
                  + ' · 暴击 ' + eCr.toFixed(0) + '% · 护甲 ' + eAr + '%'))
            + '</p></details>';
        })() + '</div>';
    if (!owned){
      var lack0 = Math.max(0, c.cost - (S.core || 0));
      html += '<button class="buy" data-unlock="' + c.key + '">' + fmt(c.cost)
        + (lack0 > 0 ? '<i style="display:block;font-style:normal;font-size:9px;opacity:.72">'
            + (EN_LANG ? (fmt(lack0) + ' short') : ('差 ' + fmt(lack0))) + '</i>' : '')
        + '</button>';
    }
    else if (!sel) html += '<button class="buy" data-char="' + c.key + '">选择</button>';
    html += '</div>';
  }
  document.getElementById('charList').innerHTML = html;
}

function renderBuild(){
  var el = document.getElementById('buildPanel');
  if (!el || !G || !G.player) return;
  var p = G.player;
  var ups = [], evos = [], schs = [];
  for (var id in G.stacks){ if (G.stacks[id] > 0){ for (var i=0;i<UPG.length;i++) if (UPG[i].id === id) ups.push(UPG[i].name + ' ×' + G.stacks[id]); } }
  for (var eid in G.evoDone){ if (G.evoDone[eid]){ for (var j=0;j<EVO.length;j++) if (EVO[j].id === eid) evos.push(EVO[j].name); } }
  for (var sk in G.schoolDone){ if (G.schoolDone[sk] && SCHOOLS[sk]) schs.push(SCHOOLS[sk].title); }
  var mods = [];
  for (var k=0;k<G.mods.length;k++){
    /* 暂停页原来只列异变名字，看不出这一条是帮自己还是坑自己；用图鉴同款色条标出来 */
    var mk = G.mods[k], kind = '';
    for (var mq=0; mq<MODS.length; mq++) if (MODS[mq].id === mk.id){ kind = MODS[mq].k; break; }
    var bar = kind === 'up' ? '<i style="color:#7fb3a0;font-style:normal">▎</i>'
            : (kind === 'down' ? '<i style="color:#e0796a;font-style:normal">▎</i>'
            : (kind === 'mix' ? '<i style="color:#c8a24e;font-style:normal">▎</i>' : ''));
    /* 只写名字要玩家自己去图鉴查；把这一条到底干什么顺手带一句，中英文各自取 */
    var tipTxt = '';
    for (var mt=0; mt<MODS.length; mt++){
      if (MODS[mt].id !== mk.id) continue;
      if (EN_LANG){
        var enTip = (EN_DATA && EN_DATA.mods && EN_DATA.mods[mk.id] && EN_DATA.mods[mk.id][1]) || '';
        tipTxt = enTip;
      } else tipTxt = MODS[mt].tip || '';
      break;
    }
    if (tipTxt) tipTxt = ' <span style="opacity:.6;font-size:11px">' + tipTxt + '</span>';
    mods.push(bar + '<span data-mod2="' + mk.id + '" style="cursor:pointer;border-bottom:1px dotted rgba(168,59,82,.5)">'
      + mk.name + '</span>' + tipTxt);
  }
  function row(title, arr, col){
    if (!arr.length) return '';
    return '<div class="row"><div class="info"><h4 style="color:' + col + '">' + title + '</h4><p>' + arr.join(' · ') + '</p></div></div>';
  }
  /* 距离最近的三条进化：告诉玩家再拿几张强化就能出，比只列"已进化"有用 */
  var nearEv = [];
  for (var ne=0; ne<EVO.length; ne++){
    var ev3 = EVO[ne];
    if (G.evoDone && G.evoDone[ev3.id]) continue;
    var gap = 0;
    for (var nn=0; nn<ev3.need.length; nn++){
      var have2 = G.stacks[ev3.need[nn]] || 0;
      var miss = evoNeed(ev3) - have2;
      if (miss > gap) gap = miss;
    }
    if (gap > 0) nearEv.push({n: ev3.name, id: ev3.id, g: gap});
  }
  nearEv.sort(function(a,b){ return a.g - b.g; });
  var nearTxt = [];
  for (var nv=0; nv<nearEv.length && nv<3; nv++){
    var enN = enName('evo', nearEv[nv].id) || nearEv[nv].n;
    nearTxt.push('<span data-evo="' + enN + '" style="cursor:pointer;border-bottom:1px dotted rgba(143,166,160,.45)">'
      + (EN_LANG ? (enN + ' · ' + nearEv[nv].g + ' more')
                 : (nearEv[nv].n + ' · 差 ' + nearEv[nv].g + ' 级')) + '</span>');
  }
  var goals = [];
  if (G.gate) goals.push(EN_LANG
    ? ('Hold · ' + Math.max(0, Math.ceil(G.gate.t)) + 's left')
    : ('守关 · 剩余 ' + Math.max(0, Math.ceil(G.gate.t)) + 's'));
  if (G.quest && !G.quest.done){
    goals.push(G.quest.type === 'nohit'
      ? (EN_LANG ? 'Side · no damage' : '支线 · 不受伤')
      : (EN_LANG ? ('Side · ' + (G.kills - G.quest.kills0) + '/' + G.quest.need)
                 : ('支线 · ' + (G.kills - G.quest.kills0) + '/' + G.quest.need)));
  }
  if (!goals.length) goals.push(EN_LANG ? 'No goal — just farm' : '暂无目标，安心刷怪');
  if ((G.cycle || 1) > 1) goals.push(EN_LANG ? ('Cycle ' + G.cycle) : ('第' + G.cycle + '周目'));
  /* 下一波构成预览：Boss 波提前知道，好决定要不要先买装备 */
  var nw = G.wave + 1;
  if (!G.practice && !G.training){
    goals.push(nw % 5 === 0
      ? (EN_LANG ? ('Next wave · wave ' + nw + ' Boss fight') : ('下一波 · 第 ' + nw + ' 波 Boss 战'))
      : (EN_LANG ? ('Next wave · wave ' + nw + ' mobs') : ('下一波 · 第 ' + nw + ' 波小怪')));
  }
  el.innerHTML =
      '<div class="meta-line buildmeta"><span class="lbl">生命</span><b>' + Math.ceil(p.hp) + ' / ' + Math.round(p.hpMax) + '</b>'
    + '<span class="best">伤害 ' + Math.round(p.dmg) + ' · 射速 ' + p.rate.toFixed(2) + '/s · 移速 ' + Math.round(p.spd) + '</span></div>'
    + '<div style="display:flex;gap:8px;margin-top:8px">'
    + '<button class="btn ghost" id="btnCopyBuild" style="flex:1;margin:0;font-size:11.5px;padding:7px">'
    + (EN_LANG ? 'Copy build' : '复制本局构筑') + '</button></div>'
    + '<div class="list" style="margin-top:10px">'
    + row(EN_LANG ? 'Run goals' : '本局目标', goals, '#c8a24e')
    + row(EN_LANG ? 'Closest evolution' : '最近进化', nearTxt, '#8fb3a6')
    + row(EN_LANG ? 'Economy' : '本局经济',
        [ (EN_LANG ? 'Gold ' : '金币 ') + fmt(coinNow())
          + (EN_LANG ? ' · bought ' : ' · 已买 ') + (G.shopBuys || 0) + (EN_LANG ? '' : ' 件')
          + (EN_LANG ? ' · rerolls ' : ' · 重抽 ') + (G.shopRolls || 0) + (EN_LANG ? '' : ' 次')
          + (G.kills ? (EN_LANG ? ' · ' + fmt(G.kills) + ' kills' : ' · 击杀 ' + fmt(G.kills)) : '') ],
        '#8ea49b')
    + row(EN_LANG ? 'XP rate' : '经验速率',
        [ (EN_LANG ? 'XP/s ~' : '经验/s≈') + (G.time > 1 ? ((G.expTotal || 0) / G.time).toFixed(1) : '0')
          + (p.level >= LEVEL_CAP ? (EN_LANG ? ' · capped' : ' · 已满级') : '')
          + (p.level >= LEVEL_CAP ? '' : (EN_LANG ? (' · ' + Math.ceil(Math.max(0, p.expNext - p.exp)) + ' to Lv ' + (p.level + 1)) : (' · 到 Lv' + (p.level + 1) + ' 还差 ' + Math.ceil(Math.max(0, p.expNext - p.exp)))))
        ],
        '#9db0a8')
    + row(EN_LANG ? 'Wave progress' : '本波进度',
        [ (G.waveLen > 0 ? Math.round(Math.min(1, Math.max(0, G.waveT / G.waveLen)) * 100) : 0) + '%'
          + (EN_LANG ? ' · alive ' : ' · 场上 ') + (G.aliveN === undefined ? G.enemies.length : G.aliveN)
          + (EN_LANG ? ' · kills this wave ' : ' · 本波击杀 ') + fmt(Math.max(0, (G.kills || 0) - (G.wk0 || 0))) ],
        '#7fb3a0')
    + row(EN_LANG ? 'Stat details' : '关键数值',
        [ (EN_LANG ? 'armor ' : '护甲 ') + Math.round((1 - armorTaken(p.armor)) * 100) + '%'
          + (EN_LANG ? ' · ehp ' : ' · 等效血 ') + Math.round(p.hpMax / armorTaken(p.armor))
          + (EN_LANG ? (' · max cut ' + Math.round((1 - 0.4) * 100) + '%') : (' · 减伤上限 60%，再堆只加血量'))
          + (EN_LANG ? ' · crit ' : ' · 暴击 ') + Math.round((p.crit || 0) * 100) + '%'
          + (EN_LANG ? ' · x' + (p.cmul || 1.9).toFixed(1) : ' · 暴伤 ×' + (p.cmul || 1.9).toFixed(1))
          + (EN_LANG ? ' · pickup ' : ' · 拾取 ') + Math.round(p.collect || 0)
          + (EN_LANG ? ' · regen ' : ' · 回血 ') + (p.regen || 0).toFixed(1) + '/s' ],
        '#8fb3a6')
    + row(EN_LANG ? 'Battle rate' : '当前速率',
        [ (EN_LANG ? 'DPS ~' : 'DPS≈') + Math.round((G.wdmg || 0) / Math.max(1, G.waveT || 0))
          + (EN_LANG ? ' · taken/s ' : ' · 承伤/s ') + Math.round((G.wtaken || 0) / Math.max(1, G.waveT || 0)) ],
        '#d98a78')
    + row(EN_LANG ? 'Upgrades' : '强化', ups, P.am)
    + row(EN_LANG ? 'Evolutions' : '进化', evos, P.amSoft)
    + row(EN_LANG ? 'Ascensions' : '质变', schs, '#b5563a')
    + row(EN_LANG ? 'Mutations' : '异变', mods, '#a83b52')
    + ((G.swords || G.swordDmg) ? row(EN_LANG ? 'Swords' : '飞剑', [(G.swords || 0) + ' / 3'
        + (G.swordDmg ? (EN_LANG ? ' · tempered' : ' · 已淬锋') : (EN_LANG ? ' · untempered' : ' · 未淬锋'))
        + (G.swordBlock ? (EN_LANG ? (' · blocked ' + G.swordBlock) : (' · 已挡下 ' + G.swordBlock + ' 次')) : '')], P.cy) : '')
    + '</div>';
  /* 一键复制本局构筑：论坛/群里问"你这套怎么配的"直接粘，省得截图 */
  /* 点"最近进化"直接跳到图鉴里那张进化卡，省得自己翻 */
  if (!el._evoBind){
    el._evoBind = 1;
    el.addEventListener('click', function(ev){
      var dm = ev.target.closest ? ev.target.closest('[data-mod2]') : null;
      if (dm){
        var mq2 = document.getElementById('codexQ');
        try{
          document.querySelector('[data-scr="scrCodex"]').click();
          var mt = document.querySelector('#codexTabs [data-tab="mod"]');
          if (mt) mt.click();
          /* 只清 value 不重跑过滤：上一次搜索留下的 display:none 还在，
             跳过来就是"搜索框空着、卡片只剩两三张"的坏图鉴 */
          if (mq2){ mq2.value = ''; if (S.set) S.set.lastQ = ''; }
          try{ filterCodex(); }catch(e){}
          var idm = dm.getAttribute('data-mod2');
          for (var mz3=0; mz3<MODS.length; mz3++){
            if (MODS[mz3].id !== idm) continue;
            var md3 = MODS[mz3];
            toast(EN_LANG ? (md3.name + ' — ' + (md3.tip || '')) : (md3.name + ' —— ' + (md3.tip || '')));
            break;
          }
        }catch(e){}
        return;
      }
      var d = ev.target.closest ? ev.target.closest('[data-evo]') : null;
      if (!d) return;
      var q = document.getElementById('codexQ');
      var nm = d.getAttribute('data-evo') || '';
      try{
        document.querySelector('[data-scr="scrCodex"]').click();
        var tab = document.querySelector('#codexTabs [data-tab="upg"]');
        if (tab) tab.click();
        if (q){ q.value = nm; filterCodex(); }
      }catch(e){}
    });
  }
  var cbBtn = document.getElementById('btnCopyBuild');
  if (cbBtn){
    cbBtn.onclick = function(){
      var lines = [];
      lines.push((EN_LANG ? 'HORDE TIDE · wave ' : '怪潮幸存者 · 第 ') + G.wave + (EN_LANG ? ' · Lv ' : ' 波 · Lv ') + p.level);
      if (ups.length) lines.push((EN_LANG ? 'Upgrades: ' : '强化：') + ups.join('、'));
      if (evos.length) lines.push((EN_LANG ? 'Evolutions: ' : '进化：') + evos.join('、'));
      if (schs.length) lines.push((EN_LANG ? 'Schools: ' : '质变：') + schs.join('、'));
      if (mods.length) lines.push((EN_LANG ? 'Mutations: ' : '异变：') + mods.map(function(m){ return String(m).replace(/<[^>]*>/g, ''); }).join('、'));
      if (G.swords) lines.push((EN_LANG ? 'Swords: ' : '飞剑：') + G.swords + ' / 3');
      var txt = lines.join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(txt).then(function(){ toast(EN_LANG ? 'Build copied' : '构筑已复制'); },
          function(){ window.prompt(EN_LANG ? 'Copy this' : '复制下面这段构筑', txt); });
      } else window.prompt(EN_LANG ? 'Copy this' : '复制下面这段构筑', txt);
    };
  }
}

/* 战绩 / 图鉴 / 成就三页共用一套卡片模板：
   row   —— 左标题右数值（战绩流水、首领图鉴）
   codex —— 网格卡（敌人、异变、升级、进化）
   ach   —— 成就行（含已达成标记） */
/* 中文界面里也允许按英文名搜卡：名字从 enPack 取，不覆盖当前数据 */
function enName(kind, id){
  try { if (!EN_DATA) ensureEN(); } catch(e){ return ''; }
  var t = EN_DATA && EN_DATA[kind];
  if (!t) return '';
  var d = t[id];
  if (!d) return '';
  return Array.isArray(d) ? (d[0] || '') : String(d);
}

var PY1={一:'y',万:'w',三:'s',上:'s',下:'x',不:'b',与:'y',专:'z',且:'q',世:'s',东:'d',丢:'d',两:'l',严:'y',个:'g',中:'z',串:'c',临:'l',丸:'w',丹:'d',为:'w',主:'z',举:'j',久:'j',么:'m',义:'y',之:'z',乎:'h',乐:'l',乘:'c',也:'y',习:'x',买:'m',了:'l',事:'s',二:'e',于:'y',亏:'k',云:'y',互:'h',五:'w',井:'j',些:'x',亡:'w',交:'j',产:'c',享:'x',亮:'l',人:'r',亿:'y',什:'s',仅:'j',今:'j',仍:'r',从:'c',他:'t',代:'d',令:'l',以:'y',们:'m',件:'j',价:'j',任:'r',份:'f',伏:'f',休:'x',优:'y',会:'h',传:'c',伤:'s',估:'g',伸:'s',似:'s',但:'d',位:'w',低:'d',住:'z',体:'t',何:'h',余:'y',作:'z',你:'n',佳:'j',使:'s',例:'l',依:'y',侦:'z',侧:'c',便:'b',保:'b',信:'x',俯:'f',倍:'b',倒:'d',候:'h',债:'z',值:'z',假:'j',偏:'p',做:'z',停:'t',偿:'c',储:'c',像:'x',儿:'e',允:'y',元:'y',充:'c',先:'x',光:'g',免:'m',兜:'d',入:'r',全:'q',共:'g',关:'g',兵:'b',其:'q',具:'j',典:'d',兼:'j',兽:'s',内:'n',再:'z',写:'x',冰:'b',冲:'c',决:'j',况:'k',冷:'l',冻:'d',净:'j',准:'z',减:'j',凑:'c',几:'j',出:'c',击:'j',函:'h',刃:'r',分:'f',切:'q',划:'h',列:'l',刘:'l',则:'z',刚:'g',创:'c',删:'s',判:'p',利:'l',别:'b',到:'d',制:'z',刷:'s',刻:'k',削:'x',前:'q',剑:'j',剩:'s',剪:'j',副:'f',割:'g',力:'l',加:'j',务:'w',动:'d',励:'l',劳:'l',势:'s',包:'b',化:'h',匹:'p',区:'q',十:'s',千:'q',升:'s',半:'b',华:'h',卓:'z',单:'d',卖:'m',占:'z',卡:'k',即:'j',却:'q',厂:'c',历:'l',压:'y',厚:'h',原:'y',去:'q',又:'y',及:'j',友:'y',双:'s',反:'f',发:'f',取:'q',受:'s',变:'b',叠:'d',口:'k',句:'j',另:'l',只:'z',可:'k',台:'t',史:'s',右:'y',号:'h',吃:'c',各:'g',合:'h',同:'t',名:'m',后:'h',吐:'t',向:'x',吞:'t',否:'f',含:'h',启:'q',吸:'x',告:'g',员:'y',周:'z',命:'m',和:'h',品:'p',响:'x',哑:'y',哪:'n',商:'s',啰:'l',喘:'c',嗜:'s',嗦:'s',器:'q',噩:'e',噪:'z',四:'s',回:'h',因:'y',团:'t',困:'k',围:'w',固:'g',国:'g',图:'t',圆:'y',圈:'q',在:'z',地:'d',场:'c',圾:'j',址:'z',均:'j',坏:'h',坐:'z',坑:'k',块:'k',坨:'t',垂:'c',垃:'l',型:'x',垒:'l',埃:'a',城:'c',域:'y',基:'j',堆:'d',塔:'t',塞:'s',填:'t',境:'j',增:'z',墨:'m',壁:'b',声:'s',处:'c',备:'b',复:'f',夏:'x',外:'w',多:'d',夜:'y',够:'g',大:'d',天:'t',太:'t',央:'y',失:'s',头:'t',夹:'j',奏:'z',契:'q',奖:'j',套:'t',好:'h',如:'r',始:'s',婪:'l',子:'z',孔:'k',字:'z',存:'c',孤:'g',孵:'f',它:'t',守:'s',安:'a',完:'w',定:'d',宜:'y',宝:'b',实:'s',害:'h',家:'j',容:'r',宽:'k',密:'m',寒:'h',察:'c',寸:'c',对:'d',导:'d',寿:'s',封:'f',射:'s',将:'j',小:'x',少:'s',尔:'e',尖:'j',尘:'c',尚:'s',就:'j',尸:'s',尺:'c',尾:'w',局:'j',层:'c',屏:'p',展:'z',属:'s',山:'s',岚:'l',岛:'d',峰:'f',崩:'b',工:'g',左:'z',差:'c',己:'j',已:'y',币:'b',布:'b',带:'d',帧:'z',席:'x',帮:'b',常:'c',帽:'m',幅:'f',幕:'m',干:'g',平:'p',并:'b',幸:'x',序:'x',应:'y',底:'d',店:'d',废:'f',度:'d',座:'z',庭:'t',廓:'k',延:'y',建:'j',开:'k',异:'y',弃:'q',式:'s',引:'y',张:'z',弧:'h',弱:'r',弹:'d',强:'q',归:'g',当:'d',录:'l',形:'x',影:'y',彻:'c',往:'w',径:'j',很:'h',律:'l',得:'d',循:'x',徽:'h',心:'x',必:'b',志:'z',快:'k',忽:'h',态:'t',怎:'z',怒:'n',急:'j',性:'x',怪:'g',总:'z',恒:'h',恢:'h',息:'x',悄:'q',悬:'x',情:'q',惑:'h',惯:'g',想:'x',愈:'y',意:'y',感:'g',慎:'s',慢:'m',戏:'x',成:'c',我:'w',戒:'j',或:'h',战:'z',截:'j',戳:'c',户:'h',所:'s',扁:'b',扇:'s',手:'s',才:'c',打:'d',扣:'k',执:'z',扩:'k',扫:'s',扯:'c',扳:'b',批:'p',找:'z',承:'c',技:'j',把:'b',投:'t',抖:'d',折:'z',抛:'p',抢:'q',护:'h',报:'b',抬:'t',抵:'d',抽:'c',担:'d',拆:'c',拉:'l',拍:'p',拖:'t',拟:'n',拦:'l',拨:'b',择:'z',拷:'k',拼:'p',拾:'s',拿:'n',持:'c',挂:'g',指:'z',按:'a',挑:'t',挖:'w',挡:'d',挤:'j',挪:'n',振:'z',捕:'b',捡:'j',换:'h',据:'j',捷:'j',掉:'d',排:'p',接:'j',控:'k',推:'t',掷:'z',掺:'c',描:'m',提:'t',插:'c',援:'y',搜:'s',搬:'b',摇:'y',摘:'z',摸:'m',撑:'c',撒:'s',撞:'z',撤:'c',播:'b',操:'c',擦:'c',攒:'z',支:'z',收:'s',改:'g',攻:'g',放:'f',效:'x',敌:'d',敏:'m',救:'j',敛:'l',散:'s',数:'s',整:'z',文:'w',斗:'d',斜:'x',断:'d',新:'x',方:'f',旋:'x',无:'w',既:'j',日:'r',旦:'d',旧:'j',早:'z',时:'s',明:'m',易:'y',星:'x',映:'y',是:'s',显:'x',晕:'y',晚:'w',普:'p',景:'j',晰:'x',晶:'j',暂:'z',暗:'a',暴:'b',更:'g',曾:'c',替:'t',最:'z',月:'y',有:'y',望:'w',朝:'c',期:'q',未:'w',末:'m',本:'b',术:'s',机:'j',杀:'s',权:'q',杆:'g',束:'s',条:'t',来:'l',松:'s',板:'b',极:'j',构:'g',析:'x',枚:'m',果:'g',枪:'q',柄:'b',某:'m',染:'r',查:'c',柱:'z',栅:'z',标:'b',栈:'z',栏:'l',校:'x',样:'y',核:'h',根:'g',格:'g',框:'k',案:'a',桌:'z',档:'d',桶:'t',梦:'m',检:'j',棱:'l',概:'g',槛:'k',模:'m',横:'h',次:'c',欲:'y',款:'k',止:'z',正:'z',此:'c',步:'b',武:'w',死:'s',残:'c',段:'d',母:'m',每:'m',毒:'d',比:'b',毫:'h',气:'q',水:'s',永:'y',池:'c',汰:'t',没:'m',治:'z',沿:'y',法:'f',波:'b',注:'z',洞:'d',活:'h',派:'p',流:'l',测:'c',济:'j',浏:'l',浪:'l',浮:'f',海:'h',涂:'t',消:'x',涌:'y',涨:'z',淆:'x',淘:'t',淡:'d',淬:'c',深:'s',混:'h',淹:'y',清:'q',渐:'j',渣:'z',渲:'x',游:'y',湮:'y',溅:'j',源:'y',滑:'h',滚:'g',满:'m',滤:'l',漏:'l',演:'y',潭:'t',潮:'c',激:'j',濒:'b',火:'h',灭:'m',灵:'l',灼:'z',炮:'p',炸:'z',点:'d',烘:'h',烧:'s',热:'r',焙:'b',焦:'j',焰:'y',然:'r',照:'z',熔:'r',爆:'b',爬:'p',爽:'s',片:'p',版:'b',物:'w',状:'z',狂:'k',狙:'j',狠:'h',独:'d',狱:'y',猎:'l',玄:'x',率:'l',玩:'w',环:'h',现:'x',球:'q',理:'l',瓷:'c',甚:'s',生:'s',用:'y',由:'y',甲:'j',电:'d',画:'h',畅:'c',界:'j',留:'l',略:'l',疗:'l',疫:'y',疾:'j',症:'z',痕:'h',白:'b',百:'b',的:'d',皮:'p',皴:'c',益:'y',盖:'g',盘:'p',目:'m',直:'z',相:'x',盾:'d',省:'s',看:'k',真:'z',眼:'y',着:'z',瞄:'m',瞬:'s',知:'z',矩:'j',短:'d',矮:'a',石:'s',矿:'k',砍:'k',砸:'z',础:'c',硬:'y',确:'q',碎:'s',碑:'b',碰:'p',碾:'n',磁:'c',磨:'m',示:'s',禁:'j',离:'l',私:'s',种:'z',秒:'m',积:'j',移:'y',稀:'x',程:'c',稳:'w',空:'k',穿:'c',突:'t',窄:'z',窗:'c',立:'l',竖:'s',站:'z',章:'z',端:'d',笔:'b',符:'f',第:'d',等:'d',筑:'z',策:'c',筛:'s',签:'q',简:'j',算:'s',管:'g',箭:'j',箱:'x',类:'l',粒:'l',粗:'c',粘:'z',精:'j',糊:'h',系:'x',素:'s',索:'s',紧:'j',累:'l',红:'h',约:'y',级:'j',纪:'j',纯:'c',纹:'w',线:'x',练:'l',组:'z',细:'x',织:'z',终:'z',经:'j',绑:'b',结:'j',绕:'r',绘:'h',给:'g',绝:'j',统:'t',继:'j',绩:'j',续:'x',维:'w',缓:'h',缘:'y',缨:'y',缩:'s',缺:'q',网:'w',罩:'z',置:'z',群:'q',翻:'f',翼:'y',老:'l',考:'k',者:'z',而:'e',耗:'h',耳:'e',肤:'f',背:'b',能:'n',脆:'c',脉:'m',脊:'j',脏:'z',脚:'j',自:'z',至:'z',致:'z',舍:'s',色:'s',节:'j',芒:'m',芯:'x',花:'h',苔:'t',若:'r',英:'y',范:'f',草:'c',荐:'j',荒:'h',荡:'d',莫:'m',获:'h',菜:'c',菱:'l',落:'l',蒸:'z',薄:'b',虑:'l',虚:'x',虫:'c',血:'x',行:'x',衡:'h',补:'b',表:'b',衰:'s',被:'b',裁:'c',裂:'l',装:'z',西:'x',要:'y',覆:'f',见:'j',规:'g',视:'s',览:'l',觉:'j',角:'j',解:'j',触:'c',言:'y',警:'j',计:'j',认:'r',让:'r',议:'y',记:'j',许:'x',设:'s',证:'z',诉:'s',词:'c',译:'y',试:'s',话:'h',询:'x',该:'g',详:'x',语:'y',误:'w',说:'s',请:'q',读:'d',谁:'s',调:'d',谨:'j',象:'x',貌:'m',贝:'b',负:'f',败:'b',账:'z',质:'z',贪:'t',购:'g',贴:'t',贵:'g',费:'f',资:'z',赋:'f',赏:'s',赖:'l',走:'z',赶:'g',起:'q',超:'c',越:'y',趋:'q',趟:'t',足:'z',跑:'p',距:'j',跟:'g',跨:'k',路:'l',跳:'t',踩:'c',踪:'z',蹭:'c',身:'s',车:'c',转:'z',轮:'l',软:'r',轴:'z',轻:'q',载:'z',较:'j',辑:'j',输:'s',辨:'b',边:'b',达:'d',过:'g',运:'y',近:'j',返:'f',还:'h',这:'z',进:'j',远:'y',连:'l',迟:'c',迷:'m',追:'z',退:'t',送:'s',适:'s',逃:'t',选:'x',透:'t',逐:'z',递:'d',通:'t',速:'s',造:'z',逻:'l',逼:'b',遇:'y',遍:'b',道:'d',遭:'z',遮:'z',避:'b',那:'n',部:'b',都:'d',配:'p',酸:'s',采:'c',释:'s',里:'l',重:'z',野:'y',量:'l',金:'j',鉴:'j',针:'z',钉:'d',钢:'g',钮:'n',钱:'q',钳:'q',钻:'z',铁:'t',铺:'p',链:'l',锁:'s',锋:'f',锐:'r',键:'j',镜:'j',长:'z',门:'m',闪:'s',闭:'b',问:'w',闲:'x',间:'j',阈:'y',队:'d',防:'f',阵:'z',阶:'j',附:'f',际:'j',降:'j',限:'x',除:'c',陨:'y',随:'s',隐:'y',隔:'g',难:'n',集:'j',雨:'y',雪:'x',零:'l',雾:'w',需:'x',震:'z',霞:'x',露:'l',青:'q',静:'j',非:'f',靠:'k',面:'m',鞋:'x',音:'y',页:'y',顶:'d',项:'x',顺:'s',须:'x',顿:'d',预:'y',领:'l',频:'p',颗:'k',题:'t',颜:'y',额:'e',风:'f',飘:'p',飞:'f',饥:'j',饰:'s',馅:'x',馈:'k',首:'s',验:'y',高:'g',鸣:'m',默:'m',鼠:'s',齐:'q',齿:'c'};   /* 汉字→拼音首字母，供图鉴搜索匹配 */
function py1(s){ var o=''; for (var i=0;i<s.length;i++){ var p=PY1[s.charAt(i)]; if (p) o+=p; } return o; }
/* 存档/导入文本会进 innerHTML（战绩死因、历史异变名）。这不是系统文案，
   可能来自手改或分享文件，必须转义，否则一个 <img onerror> 就能在战绩页执行。 */
function escHTML(v){
  return String(v == null ? '' : v).replace(/[&<>"']/g, function(ch){
    return ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;';
  });
}
function cardHTML(kind, t, p, o){
  o = o || {};
  var h4 = '<h4' + (o.col ? ' style="color:' + o.col + '"' : '') + '>' + t + '</h4><p>' + p + '</p>';
  if (kind === 'ach') return '<div class="ach' + (o.done ? ' done' : '') + '"><span class="dot"></span><div>' + h4 + '</div></div>';
  if (kind === 'codex'){
    var st = (o.style ? o.style : '') + (o.accent ? (o.style ? ';' : '') + 'border-left:3px solid ' + o.accent : '');
    return '<div class="codexCard" data-py="' + py1(o.zh || String(t).replace(/<[^>]*>$/,'')) + '"' + (o.data || '') + (o.zh ? ' data-zh="' + o.zh + '"' : '') + (o.en ? ' data-en="' + o.en + '"' : '') + (st ? ' style="' + st + '"' : '') + '>' + h4 + '</div>';
  }
  return '<div class="row"' + (o.data || '') + '><div class="info">' + h4 + '</div>' + (o.right ? '<div class="price">' + o.right + '</div>' : '') + '</div>';
}

/* 战绩条目在旧版本里只存了显示名（中文或英文），不能拿它和当前语言的难度名直接比。
   优先用 dk；没有 dk 时把中英文旧名都映射回难度键。 */
var RUN_DIFF_NAME2KEY = {easy:'easy', normal:'normal', hard:'hard', nightmare:'nightmare', inferno:'inferno',
  '休闲':'easy', '普通':'normal', '困难':'hard', '噩梦':'nightmare', '地狱':'inferno',
  Casual:'easy', Normal:'normal', Hard:'hard', Nightmare:'nightmare', Inferno:'inferno'};
function runDiffKey(r, fallback){
  if (r && typeof r.dk === 'string' && DIFF[r.dk]) return r.dk;
  if (r && typeof r.d === 'string'){
    if (DIFF[r.d]) return r.d;
    if (RUN_DIFF_NAME2KEY[r.d]) return RUN_DIFF_NAME2KEY[r.d];
  }
  return fallback || 'normal';
}

function renderStats(){
  var gd = document.getElementById('statsGrid');
  if (gd){
    var bestW = 0, bestCy = 1, kills = 0;
    /* 战绩列表只留最近 runsCap 局，真局数在 stats.runs：直接显示 runs.length 会永远卡在 30 */
    var totalRuns = Math.max(Math.floor((S.stats && S.stats.runs) || 0), S.runs.length);
    for (var b0=0;b0<S.runs.length;b0++){
      var r0 = S.runs[b0];
      if ((r0.w||0) > bestW){ bestW = r0.w; }
      if ((r0.cy||1) > bestCy) bestCy = r0.cy;
      kills += (r0.k || 0);
    }
    if (S.best && S.best.wave > bestW) bestW = S.best.wave;
    if ((S.bestCy || 1) > bestCy) bestCy = S.bestCy;
    /* 0 是合法累计值：不能用 `a || b`，否则 stats.kills=0 时会回退到最近记录求和 */
    var totalKills = (S.stats && typeof S.stats.kills === 'number' && isFinite(S.stats.kills)) ? S.stats.kills : kills;
    gd.innerHTML =
        '<div class="stat"><div class="k">' + (EN_LANG?'Best Wave':'最佳波次') + '</div><div class="v">' + bestW + '<span class="u">' + (EN_LANG?'w':'波') + '</span></div></div>'
      + '<div class="stat"><div class="k">' + (EN_LANG?'Total Kills':'总击杀') + '</div><div class="v">' + fmt(totalKills) + '<span class="u">' + (EN_LANG?'':'只') + '</span></div></div>'
      + '<div class="stat"><div class="k">' + (EN_LANG?'Runs':'出战局数') + '</div><div class="v">' + totalRuns + '<span class="u">' + (EN_LANG?'':'局') + '</span></div></div>'
      + '<div class="stat"><div class="k">' + (EN_LANG?'Best Cycle':'最高周目') + '</div><div class="v">' + bestCy + '<span class="u">' + (EN_LANG?'':'周目') + '</span></div></div>';
  }
  var total = document.getElementById('statsTotal');
  if (total){
    var avg = 0, avgN3 = 0, _mainN = S.runs.length;
    for (var a=0;a<_mainN;a++){
      var ww3 = S.runs[a] && S.runs[a].w;
      if (typeof ww3 === 'number' && isFinite(ww3)){ avg += ww3; avgN3++; }
    }
    avg = avgN3 ? Math.round(avg/avgN3) : 0;
    if (totalRuns <= 0){
      total.textContent = EN_LANG ? 'No runs yet — start a run to build records' : '还没有战绩：打一局后这里会显示平均波次';
    } else if (!_mainN){
      /* 只玩每日挑战时 stats.runs 会累加，但主线战绩列表仍为空：此时不能拿 avg=0 冒充平均波次 */
      total.textContent = EN_LANG ? ('Runs ' + totalRuns + ' · no mainline run records yet') : ('共 ' + totalRuns + ' 局 · 暂无主线战绩');
    } else {
      /* stats.runs 含每日首通，平均波次只按主线 S.runs：两者不一致时把“主线平均”写清楚 */
      var _mainOnly = totalRuns > _mainN;
      total.textContent = (EN_LANG
          ? ('Runs ' + totalRuns + ' · ' + (_mainOnly ? 'mainline avg ' : 'avg ') + avg + ' waves' + (_mainOnly ? ' (mainline ' + _mainN + ')' : ''))
          : ('共 ' + totalRuns + ' 局 · ' + (_mainOnly ? '主线平均 ' : '平均 ') + avg + ' 波' + (_mainOnly ? '（主线 ' + _mainN + ' 局）' : '')))
        + (avgN3 && avgN3 < _mainN ? (EN_LANG ? (' (' + avgN3 + ' valid)') : ('（' + avgN3 + ' 局有效）')) : '');
    }
  }
  /* 近 7 日每日最佳：小柱状图，跨天不再只剩“今日最佳”一个数字 */
  var dEl = document.getElementById('statsDaily');
  if (!dEl && total && total.parentNode){
    dEl = document.createElement('p');
    dEl.id = 'statsDaily';
    dEl.className = 'sub';
    dEl.style.cssText = 'margin:6px 0 0;font-size:11px;line-height:1.5;display:flex;align-items:flex-end;gap:7px;flex-wrap:wrap';
    total.parentNode.insertBefore(dEl, total.nextSibling);
  }
  if (dEl){
    var dh = (S.dailyHist || []).slice(0, 7).reverse();
    if (!dh.length){ dEl.textContent = ''; dEl.style.display = 'none'; }
    else {
      dEl.style.display = 'flex';
      var mx = 1;
      for (var _i=0;_i<dh.length;_i++) mx = Math.max(mx, dh[_i].best || 0);
      var bars = '';
      for (var _j=0;_j<dh.length;_j++){
        var _b = dh[_j].best || 0, _h = 4 + Math.round(22 * _b / mx);
        var _isToday = (String(dh[_j].d || '') === todayKey());
        var _lab = _isToday ? (EN_LANG ? 'today' : '今天') : String(dh[_j].d || '').slice(5);
        bars += '<span data-dhdate="' + (dh[_j].d || '') + '" data-dhbest="' + _b + '" title="' + (dh[_j].d || '') + ' · ' + _b + '" style="display:inline-flex;flex-direction:column;align-items:center;gap:2px;width:28px;cursor:pointer">'
              + '<b style="font-weight:600;font-size:' + (_b >= 1000 ? 7 : 8) + 'px;line-height:1;color:' + (_isToday ? '#e8c87c' : '#8fa6a0') + '">' + _b + '</b>'
              + '<i style="display:block;width:7px;height:' + _h + 'px;border-radius:2px;background:' + (_isToday ? '#e8c87c' : 'rgba(200,162,78,.75)') + '"></i>'
              + '<em style="font-style:normal;font-size:9px;color:' + (_isToday ? '#d8b96a' : '#7d938b') + ';white-space:nowrap">' + _lab + '</em></span>';
      }
      dEl.innerHTML = '<span style="color:#8fa6a0;flex:none">' + (EN_LANG ? 'Daily best · last 7' : '每日最佳 · 近 7 日') + '</span>' + bars;
      /* 柱下只有 MM-DD，跨年分不清；点一下给出完整日期和当天的波次 */
      dEl.title = EN_LANG ? 'Tap a bar for the full date' : '点柱子查看完整日期';
    }
  }
  /* 历史最多留 30 天，但曲线只画 7 根：更早的成绩给一个折叠清单，并提供清空入口 */
  var dAll = document.getElementById('statsDailyAll');
  if (!dAll && dEl && dEl.parentNode){
    dAll = document.createElement('div');
    dAll.id = 'statsDailyAll';
    dAll.style.cssText = 'margin:2px 0 0;font-size:11px';
    dEl.parentNode.insertBefore(dAll, dEl.nextSibling);
  }
  if (dAll){
    var _dhAll = (S.dailyHist || []).slice(0, 30);
    if (_dhAll.length === 0){
      dAll.style.display = ''; dAll.style.margin = '0';
      dAll.innerHTML = '<div style="color:#6f857f;padding:0">' + (EN_LANG ? 'No daily records yet — finish a daily run to start the trend.' : '还没有每日记录，完成一局每日挑战后这里会出现趋势。') + '</div>'
        + (_dhUndo ? '<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(143,166,160,.18)"><button data-dhundel="1" class="btn ghost" style="padding:4px 9px;font-size:10px;opacity:.85;margin:0">'
            + (EN_LANG ? 'Undo clear' : '撤销清空') + '</button></div>' : '');
    }
    else if (_dhAll.length <= 7){
      dAll.style.display = ''; dAll.style.margin = '2px 0 0';
      var _dhS2 = 0;
      for (var _dm2 = 0; _dm2 < _dhAll.length; _dm2++){ _dhS2 += Number(_dhAll[_dm2].best) || 0; }
      var _dhA2 = (_dhS2 / _dhAll.length).toFixed(1);
      dAll.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;color:#6f857f">'
        + '<span>' + (EN_LANG ? (_dhAll.length + ' day(s) · avg ' + _dhA2) : ('已存 ' + _dhAll.length + ' 天 · 平均 ' + _dhA2)) + '</span>'
        + '<span style="display:flex;gap:6px;flex-wrap:wrap">'
        + '<button data-dhclear="1" class="btn ghost" style="padding:4px 9px;font-size:10px;opacity:.7;margin:0">'
        + (EN_LANG ? 'Clear daily history' : '清空每日历史') + '</button>'
        + (_dhUndo ? '<button data-dhundel="1" class="btn ghost" style="padding:4px 9px;font-size:10px;opacity:.85;margin:0">'
            + (EN_LANG ? 'Undo clear' : '撤销清空') + '</button>' : '')
        + '</span></div>';
    }
    else {
      dAll.style.display = ''; dAll.style.margin = '2px 0 0';
      DH_SORT = S.set.dhSort || 0;   /* 0 日期 / 1 波次降 / 2 波次升 */
      var _dhMax = 0, _dhMin = 1e9, _dhSum = 0;
      for (var _dm = 0; _dm < _dhAll.length; _dm++){ var _dv = Number(_dhAll[_dm].best) || 0; _dhSum += _dv; if (_dv > _dhMax) _dhMax = _dv; if (_dv < _dhMin) _dhMin = _dv; }
      var _dhAvg = (_dhSum / _dhAll.length).toFixed(1);
      if (DH_SORT) _dhAll = _dhAll.slice().sort(function(a3,b3){
        var _dif = (b3.best||0) - (a3.best||0);
        if (DH_SORT === 2) _dif = -_dif;
        return _dif || (a3.d < b3.d ? 1 : -1);
      });
      var _dhRows = _dhAll.map(function(h0){
        var _isT2 = (String(h0.d || '') === todayKey());
        return '<span style="color:' + (_isT2 ? '#d8b96a' : '#7d938b') + '">' + (_isT2 ? '★ ' : '') + (h0.d || '') + ' · ' + (h0.best || 0) + '</span>';
      }).join('');
      dAll.innerHTML = '<details><summary style="cursor:pointer;color:#8fa6a0">'
        + (EN_LANG ? ('All ' + _dhAll.length + ' daily records') : ('全部 ' + _dhAll.length + ' 天每日记录'))
        + ' <em style="font-style:normal;color:#6f857f;font-size:10px">' + (EN_LANG ? ('max ' + _dhMax + ' · min ' + _dhMin + ' · avg ' + _dhAvg + ' over ' + _dhAll.length) : ('最高 ' + _dhMax + ' · 最低 ' + _dhMin + ' · 平均 ' + _dhAvg + '（' + _dhAll.length + ' 天）')) + '</em></summary>'
        + '<div style="display:flex;justify-content:flex-end;margin:2px 0"><button data-dhsort="1" style="font-family:inherit;font-size:10px;padding:2px 7px;min-width:96px;text-align:center;border-radius:6px;border:1px solid rgba(143,166,160,.3);background:transparent;color:#8fa6a0;cursor:pointer">'
        + (EN_LANG ? (DH_SORT === 1 ? 'sort: wave ↓' : (DH_SORT === 2 ? 'sort: wave ↑' : 'sort: by date')) : (DH_SORT === 1 ? '排序：波次↓' : (DH_SORT === 2 ? '排序：波次↑' : '排序：按日期'))) + '</button></div>'
        + '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:2px 8px;margin:4px 0 6px">' + _dhRows + '</div>'
        + '<button data-dhfold="1" class="btn ghost" style="padding:3px 9px;font-size:10px;opacity:.65;margin:0 0 2px">'
        + (EN_LANG ? 'Collapse' : '收起') + '</button></details>'
        + '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 0">'
        + '<button data-dhclear="1" class="btn ghost" style="padding:4px 9px;font-size:10px;opacity:.7;margin:0">'
        + (EN_LANG ? 'Clear daily history' : '清空每日历史') + '</button>'
        + (_dhUndo ? '<button data-dhundel="1" class="btn ghost" style="padding:4px 9px;font-size:10px;opacity:.85;margin:0">'
            + (EN_LANG ? 'Undo clear' : '撤销清空') + '</button>' : '')
        + '</div>';
    }
  }
  var html = '';
  /* 各难度最佳评级：一眼看出自己哪个难度还没打过 A/S */
  var gb = S.gradeByDiff || {};
  var gbk = Object.keys(gb);
  if (gbk.length){
    var DIFF_ORDER = ['easy','normal','hard','nightmare','inferno'];
    var DIFF_CN = {easy:'休闲', normal:'普通', hard:'困难', nightmare:'噩梦', inferno:'地狱'};
    var parts0 = [];
    for (var dq=0; dq<DIFF_ORDER.length; dq++){
      var dk1 = DIFF_ORDER[dq];
      if (gb[dk1]) parts0.push((EN_LANG ? dk1 : DIFF_CN[dk1]) + ' ' + gb[dk1]);
    }
    var gradeRow = '';
    for (var dq2=0; dq2<DIFF_ORDER.length; dq2++){
      var dk2 = DIFF_ORDER[dq2];
      if (!gb[dk2]) continue;
      gradeRow += '<span data-gbdiff="' + dk2 + '" style="cursor:pointer;border-bottom:1px dotted rgba(143,166,160,.4)">'
        + (EN_LANG ? dk2 : DIFF_CN[dk2]) + ' ' + gb[dk2] + '</span>　';
    }
    html += '<div style="font-size:10.5px;opacity:.6;margin:2px 0 6px">'
      + (EN_LANG ? 'best grade by difficulty: ' : '各难度最佳评级：') + gradeRow + '</div>';
  }
  if (!S.runs.length){
    html += EN_LANG
      ? cardHTML('row', 'No records yet', 'Finish a run and your wave, level and cause of death appear here.')
      : cardHTML('row', '还没有记录', '打一局，这里就会出现你的波次、等级和死因。');
  } else {
    for (var i=0;i<S.runs.length;i++){
      var r = S.runs[i];
      var t = new Date(r.ts || 0);
      var badTime = !isFinite(t.getTime()) || !r.ts;
      var mm = ('0'+(t.getMonth()+1)).slice(-2), dd = ('0'+t.getDate()).slice(-2);
      var hh = ('0'+t.getHours()).slice(-2), mi = ('0'+t.getMinutes()).slice(-2);
      var dateTxt = badTime ? '—' : (mm+'/'+dd+' '+hh+':'+mi);
      var firstMark = (i === 0) ? (EN_LANG ? '· NEW ' : '<span data-recent="1" style="cursor:pointer;border-bottom:1px dotted #8fb3a6">· 最近</span> ') : '';
      /* 老档/被手改的存档里 runs 可能缺 lv/k/core，直接拼就是 Lv undefined、+undefined */
      var rw3 = (typeof r.w === 'number' && isFinite(r.w)) ? Math.round(r.w) : 0;
      var rl3 = (typeof r.lv === 'number' && isFinite(r.lv)) ? Math.round(r.lv) : 1;
      var rk3 = (typeof r.k === 'number' && isFinite(r.k)) ? Math.round(r.k) : 0;
      var rc3 = (typeof r.core === 'number' && isFinite(r.core)) ? Math.round(r.core) : 0;
      /* v155：r.cy/r.mu 来自可导入/手改的 runs，原来直接拼进 innerHTML，
         导入一段带 onerror 的文本就能在战绩页执行；统一转成有限数字再显示 */
      var _rcyN = Number(r.cy), _rmuN = Number(r.mu);
      var rcy3 = (isFinite(_rcyN) && _rcyN > 1) ? Math.round(_rcyN) : 1;
      var rmu3 = (isFinite(_rmuN) && _rmuN > 0) ? Math.round(_rmuN) : 0;
      var dfKey = (r.dk && DIFF[r.dk]) ? r.dk : (r.d && RUN_DIFF_NAME2KEY[r.d] ? RUN_DIFF_NAME2KEY[r.d] : '');
      var dfTxt = dfKey
        ? (EN_LANG ? (enName('diff', dfKey) || DIFF[dfKey].name) : DIFF[dfKey].name)
        : (r.d || '—');
      /* dcEN 是"中文死因→英文"的映射：中文界面直接显示原文，否则「虫群」会被改成「Swarm Bug」 */
      var dcTxt = r.c ? runCauseText(r.c) : '—';
      html += cardHTML('row',
        firstMark + (EN_LANG ? ('Wave ' + rw3 + ' · Lv ' + rl3)
                             : ('第 ' + rw3 + ' 波 · Lv ' + rl3)),
        escHTML(dfTxt)
        + (EN_LANG ? ((rcy3 > 1 ? ' · cycle ' + rcy3 : '') + ' · ' + rk3 + ' kills'
                     + (rmu3 ? ' · ' + rmu3 + ' mutations' : '') + ' · ' + escHTML(dcTxt))
                   : ((rcy3 > 1 ? ' · ' + rcy3 + ' 周目' : '') + ' · 击杀 ' + rk3
                     + (rmu3 ? ' · 异变 ' + rmu3 : '') + ' · ' + escHTML(dcTxt)))
        + '　' + dateTxt, {right: '+' + rc3});
    }
  }
  document.getElementById('statsList').innerHTML = html;
  /* 点难度评级 = 看那个难度的最好一局，省得自己翻列表 */
  var sl0 = document.getElementById('statsList');
  if (sl0 && !sl0._gbd){
    sl0._gbd = 1;
    sl0.addEventListener('click', function(ev){
      var rc0 = ev.target.closest ? ev.target.closest('[data-recent]') : null;
      if (rc0 && S.runs && S.runs[0]){
        var r0z = S.runs[0];
        toast(EN_LANG
          ? ('last run: W' + r0z.w + ' · Lv ' + r0z.lv + ' · kills ' + r0z.k + ' · ' + runCauseText(r0z.c) + ' · +' + (r0z.core || 0) + ' cores')
          : ('最近一局：第 ' + r0z.w + ' 波 · Lv ' + r0z.lv + ' · 击杀 ' + r0z.k + ' · ' + runCauseText(r0z.c) + ' · +' + (r0z.core || 0) + ' 星核'));
        return;
      }
      var sp0 = ev.target.closest ? ev.target.closest('[data-gbdiff]') : null;
      if (!sp0) return;
      var dk3 = sp0.getAttribute('data-gbdiff');
      var best0 = null;
      var rs1 = S.runs || [];
      for (var i1=0; i1<rs1.length; i1++){
        var r1b = rs1[i1];
        if (runDiffKey(r1b, '__none') === dk3){
          if (!best0 || (r1b.w || 0) > (best0.w || 0)) best0 = r1b;
        }
      }
      var dLabel3 = EN_LANG ? (enName('diff', dk3) || dk3)
                            : ({easy:'休闲', normal:'普通', hard:'困难', nightmare:'噩梦', inferno:'地狱'}[dk3] || dk3);
      toast(best0
        ? (EN_LANG ? ('best ' + dLabel3 + ': W' + best0.w + ' · Lv ' + best0.lv + ' · ' + runCauseText(best0.c))
                   : (dLabel3 + '档最佳：第 ' + best0.w + ' 波 · Lv ' + best0.lv + ' · ' + runCauseText(best0.c)))
        : (EN_LANG ? 'no runs on this difficulty' : '这个难度还没有记录'));
    });
  }
}

/* 图鉴搜索：只过滤已渲染的卡片，不重跑渲染，输入时零卡顿 */

/* 搜索命中数：放在 filterCodex 末尾调用，这时的 display 才是最终状态 */
var _qhListC = null, _qhPaneC = null, _qhKeyC = '';
function updateQHits(){
  var qin = document.getElementById('codexQ');
  if (!qin || !qin.value) {
    var h0 = document.getElementById('codexQHistHits');
    if (h0) h0.textContent = '';
    return;
  }
  var hcEl = document.getElementById('codexQHistHits');
  if (!hcEl){
    hcEl = document.createElement('span');
    hcEl.id = 'codexQHistHits';
    hcEl.style.cssText = 'font-size:10px;opacity:.5;margin-top:4px;display:block;cursor:pointer';
    hcEl.title = EN_LANG ? 'click to clear' : '点击清空';
    hcEl.addEventListener('click', function(){
      if (!qin.value) return;
      qin.value = ''; if (S.set) S.set.lastQ = ''; filterCodex();
    });
    var hb0 = document.getElementById('codexQHist');
    if (hb0 && hb0.parentNode) hb0.parentNode.insertBefore(hcEl, hb0.nextSibling);
    else if (qin.parentNode) qin.parentNode.insertBefore(hcEl, qin.nextSibling);
  }
  /* 以前分三趟查 DOM：先找当前页签、再数本页、再数全页。80+ 张卡时每次按键白跑两遍，
     现在一趟走完：以当前页签节点做归属判断，本页/全部同时累计 */
  var paneNow = null;
  if (_qhKeyC !== _cxKey || !_qhListC || !_qhPaneC){
    _qhKeyC = _cxKey;
    _qhPaneC = document.querySelectorAll('#scrCodex .tabpane');
    _qhListC = document.querySelectorAll('#scrCodex .codexCard, #scrCodex .ach, #scrCodex .row');
  }
  var panesA = _qhPaneC;
  for (var pa=0; pa<panesA.length; pa++) if (panesA[pa].style.display === 'block'){ paneNow = panesA[pa]; break; }
  var inPane = 0, inPaneAll = 0, allN0 = 0, allOn0 = 0;
  var acs0 = _qhListC;
  for (var az=0; az<acs0.length; az++){
    var el0 = acs0[az], on0 = (el0.style.display !== 'none');
    allN0++; if (on0) allOn0++;
    if (paneNow && (paneNow === el0 || paneNow.contains(el0))){ inPaneAll++; if (on0) inPane++; }
  }
  var paneTxt = inPaneAll ? (EN_LANG ? ('this tab ' + inPane + ' / ' + inPaneAll + '　·　') : ('本页 ' + inPane + ' / ' + inPaneAll + '　·　')) : '';
  hcEl.textContent = paneTxt + (EN_LANG ? ('all tabs ' + allOn0 + ' / ' + allN0) : ('全部页签 ' + allOn0 + ' / ' + allN0));
}

function filterCodex(){
  var qin = document.getElementById('codexQ');
  if (!qin) return;
  /* 重建历史条时也会回调本函数：带着标记进来就不再排新的 900ms 定时器，
     否则每 0.9 秒重建一次 DOM 并 saveNow 一次，永远停不下来 */
  var _qhS = qin._qskip ? 1 : 0; qin._qskip = 0;
  var q = (qin.value || '').trim().toLowerCase();
  if (S.set){
    S.set.lastQ = qin.value || '';
    /* lastQ 也要落盘，否则关掉再进图鉴会恢复成旧搜索词 */
    clearTimeout(window._lqT);
    window._lqT = setTimeout(function(){ if (S.set) { try{ saveNow(); }catch(e){} } }, 400);
    /* 只在输入停顿后累计历史，避免每个字符都进历史 */
    if (!_qhS && qin.value && qin.value.trim().length >= 2){
      clearTimeout(window._qhT);
      window._qhT = setTimeout(function(){
        var hv0 = qin.value.trim();
        var hq0 = Array.isArray(S.set.qHist) ? S.set.qHist.slice() : [];
        hq0 = hq0.filter(function(x){ return x !== hv0; });
        hq0.unshift(hv0);
        S.set.qHist = hq0.slice(0, 3);
        try{ saveNow(); }catch(e){}
        /* 历史条只在“清空按钮第一次创建”时生成，新词因此要等清空重输才出现；
           这里把旧的丢回重建流程，让新词立刻可见 */
        (function(){
          var c1 = document.getElementById('codexClr'); if (c1 && c1.parentNode) c1.parentNode.removeChild(c1);
          var h1 = document.getElementById('codexQHist'); if (h1 && h1.parentNode) h1.parentNode.removeChild(h1);
          qin._qskip = 1;
          filterCodex();
        })();
      }, 900);
    }
  }
  var clr0 = document.getElementById('codexClr');
  if (qin.value && !clr0){
    clr0 = document.createElement('button');
    clr0.id = 'codexClr';
    clr0.textContent = '✕';
    clr0.style.cssText = 'font-family:inherit;margin-left:6px;background:transparent;border:1px solid rgba(143,166,160,.3);border-radius:6px;color:#7d938b;font-size:11px;padding:0 8px;cursor:pointer';
    /* 最近 3 条搜索：来回试关键词时不用重打 */
    var qh0 = (S.set && Array.isArray(S.set.qHist)) ? S.set.qHist : [];
    var histBox = document.getElementById('codexQHist');
    if (qh0.length && !histBox){
      histBox = document.createElement('div');
      histBox.id = 'codexQHist';
      histBox.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;margin-top:5px';
      qh0.forEach(function(hw){
        var hb = document.createElement('button');
        hb.textContent = hw;
        hb.style.cssText = 'font-family:inherit;font-size:10px;padding:3px 7px;border-radius:6px;border:1px solid rgba(143,166,160,.25);background:transparent;color:#7d938b;cursor:pointer';
        if (qin.value && qin.value === hw) hb.style.borderColor = '#c8a24e';
        if (qin.value && qin.value === hw) hb.style.color = '#e8c87c';
        hb.addEventListener('click', function(){
          /* 长按刚删掉这一条时，浏览器仍会补发 click：不拦就会“删了又自动填回搜索框” */
          if (hb._delT){ hb._delT = 0; return; }
          qin.value = hw; if (S.set) S.set.lastQ = hw; filterCodex();
        });
        /* 历史词用久了会残留无效关键词：长按 600ms 删掉这一条 */
        var hbt = null;
        hb.addEventListener('pointerdown', function(){
          hbt = setTimeout(function(){
            hbt = null;
            if (S.set && Array.isArray(S.set.qHist)){
              S.set.qHist = S.set.qHist.filter(function(x){ return x !== hw; });
              try{ saveNow(); }catch(e){}
            }
            hb._delT = 1;
            /* 删除后这一行马上会被重建；标记只在这一轮有效，300ms 后自动作废 */
            setTimeout(function(){ hb._delT = 0; }, 300);
            /* 历史条同样要重建：不重建的话删掉的那颗按钮还留在屏幕上，点它又能搜回旧词 */
            var c2 = document.getElementById('codexClr'); if (c2 && c2.parentNode) c2.parentNode.removeChild(c2);
            var h2 = document.getElementById('codexQHist'); if (h2 && h2.parentNode) h2.parentNode.removeChild(h2);
            filterCodex();
            toast(EN_LANG ? ('removed "' + hw + '"') : ('已删除历史「' + hw + '」'));
          }, 600);
        });
        hb.addEventListener('pointerup', function(){ if (hbt){ clearTimeout(hbt); hbt = null; } });
        hb.addEventListener('pointerleave', function(){ if (hbt){ clearTimeout(hbt); hbt = null; } });
        histBox.appendChild(hb);
      });
      if (qin.parentNode) qin.parentNode.insertBefore(histBox, qin.nextSibling.nextSibling || null);
    } else if (!qh0.length && histBox && histBox.parentNode){
      histBox.parentNode.removeChild(histBox);
    }
    /* 历史词后面带上本次命中数（没历史词也要显示） */
    if (q){
      var anchor0 = histBox ? histBox.nextSibling : null;
      if (!anchor0 && !histBox && qin.parentNode) anchor0 = qin.nextSibling;
      var hcEl = document.getElementById('codexQHistHits');
      if (!hcEl){
        hcEl = document.createElement('span');
        hcEl.id = 'codexQHistHits';
        hcEl.style.cssText = 'font-size:10px;opacity:.5;margin-top:4px;display:block';
        (histBox ? histBox.parentNode : qin.parentNode).insertBefore(hcEl, anchor0);
      }
      updateQHits();
    }
    if (document.getElementById('codexQHistHits') && !document.getElementById('codexQHistHits')._bc){
      var he0 = document.getElementById('codexQHistHits');
      he0._bc = 1;
      he0.style.cursor = 'pointer';
      he0.title = EN_LANG ? 'click to clear' : '点击清空';
      he0.addEventListener('click', function(){
        if (!qin.value) return;
        qin.value = ''; if (S.set) S.set.lastQ = ''; filterCodex();
      });
    }
    var clrT0 = null;
    clr0.addEventListener('click', function(){ qin.value=''; if (S.set){ S.set.lastQ=''; } filterCodex(); });
    clr0.addEventListener('pointerdown', function(){
      clrT0 = setTimeout(function(){
        clrT0 = null;
        qin.value = '';
        if (S.set) S.set.lastQ = '';
        MOD_F = 'all'; MOD_SEEN = 0;
        UPGF_ON = 0; UPG_F = 'all';
        if (S.set) S.set.upgFilter = 0;
        renderCodex(); filterCodex();
        toast(EN_LANG ? 'clear search & filters' : '已清空搜索与筛选');
      }, 600);
    });
    clr0.addEventListener('pointerup', function(){ if (clrT0){ clearTimeout(clrT0); clrT0 = null; } });
    clr0.addEventListener('pointerleave', function(){ if (clrT0){ clearTimeout(clrT0); clrT0 = null; } });
    if (qin.parentNode) qin.parentNode.insertBefore(clr0, qin.nextSibling);
  } else if (!qin.value && clr0 && clr0.parentNode) clr0.parentNode.removeChild(clr0);
  /* 空格当"与"：输入"雾 潮"或"heavy armor"都能筛，比一整串更宽容 */
  var terms = q ? q.split(/\s+/).filter(Boolean) : [];
  /* 支持排除词：输入 "-雾" 表示排除含"雾"的卡 */
  var negs3 = [];
  terms = terms.filter(function(tm){
    if (tm.length > 1 && tm.charAt(0) === '-'){ negs3.push(tm.slice(1)); return false; }
    return true;
  });
  var cards = document.querySelectorAll('#scrCodex .codexCard, #scrCodex .ach, #scrCodex .row');
  var hit = 0, hitAll = 0, firstPane = null;
  for (var i=0;i<cards.length;i++){
    var hay = (cards[i].textContent + ' ' + (cards[i].getAttribute('data-zh') || '') + ' '
      + (cards[i].getAttribute('data-en') || '') + ' ' + (cards[i].getAttribute('data-py') || '')).toLowerCase();
    var on = !q;
    if (!on){
      on = true;
      for (var wi=0; wi<terms.length; wi++){
        var tm2 = terms[wi];
        var hit2;
        if (tm2.length > 1 && tm2.charAt(tm2.length-1) === '*'){
          hit2 = hay.indexOf(tm2.slice(0, -1)) >= 0;   /* 前缀通配：雾* */
        } else hit2 = hay.indexOf(tm2) >= 0;
        if (!hit2){ on = false; break; }
      }
      if (on) for (var ng=0; ng<negs3.length; ng++) if (hay.indexOf(negs3[ng]) >= 0){ on = false; break; }
    }
    /* 类型筛选独立于搜索词：只切"全部/有利/不利/双刃"时也要立即生效 */
    var lu2 = cards[i].getAttribute('data-lockupg');
    if (on && UPGF_ON && lu2 !== null){
      var lk2 = !!(S.set.lockUpg && S.set.lockUpg[lu2]);
      if (lk2) on = false;
    }
    var bk2 = cards[i].getAttribute('data-bkilled');
    if (on && bk2 !== null && BOSS_F && BOSS_F !== 'all' && bk2 !== BOSS_F) on = false;
    var kk2 = cards[i].getAttribute('data-kind');
    if (on && kk2 && MOD_F && MOD_F !== 'all' && kk2 !== MOD_F) on = false;
    cards[i].style.display = on ? '' : 'none';
    /* 只数当前页签里的卡，否则切到异变页签时会报出怪物的命中数 */
    if (on){
      hitAll++;
      var pn = cards[i].closest ? cards[i].closest('.tabpane') : null;
      if (!pn || pn.style.display !== 'none') hit++;
      else if (!firstPane && pn) firstPane = pn.getAttribute('data-pane');
    }
  }
  /* 搜索没有反馈是最大的困惑：原来搜不到就是一片空白，用户分不清是"没这个词"还是"页面坏了" */
  /* 搜索把一组全筛掉时，组标题还挂着会显示「弹道 · 4」下面空白，顺手收掉 */
  var grps = document.querySelectorAll('#scrCodex [data-grp]');
  for (var gi=0; gi<grps.length; gi++){
    var nxt = grps[gi].nextElementSibling, anyOn = false;
    if (nxt && nxt.className.indexOf('codexGrid') >= 0){
      var kids = nxt.children;
      for (var ki=0; ki<kids.length; ki++){ if (kids[ki].style.display !== 'none'){ anyOn = true; break; } }
    }
    grps[gi].style.display = anyOn ? '' : 'none';
  }
  var tip = document.getElementById('codexHit');
  if (!tip){
    tip = document.createElement('p');
    tip.id = 'codexHit';
    tip.className = 'sub';
    tip.style.cssText = 'font-size:11.5px;margin:6px 0 0;opacity:.7';
    if (qin.parentNode) qin.parentNode.insertBefore(tip, qin.nextSibling);
  }
  if (!tip._b){
    tip._b = 1;
    /* 点提示直接跳到有命中的页签，省掉让玩家自己一个个翻 */
    tip.addEventListener('click', function(){
      if (!tip._tab) return;
      var tb = document.querySelector('#codexTabs [data-tab="' + tip._tab + '"]');
      if (tb){ tb.click(); filterCodex(); }
    });
  }
  tip._tab = (!hit && hitAll) ? firstPane : null;
  tip.style.cursor = tip._tab ? 'pointer' : 'default';
  if (!q){ tip.style.display = 'none'; return; }
  tip.style.display = '';
  /* 关键词命中可能落在别的页签上：只报"本页 0 张"会让玩家以为没有这张卡 */
  tip.textContent = hit
    ? (EN_LANG ? (hit + ' matched') : ('匹配 ' + hit + ' 张'))
    : (hitAll
        ? (EN_LANG ? ('None on this tab · ' + hitAll + ' on other tabs')
                   : ('本页没有 · 其他页签还有 ' + hitAll + ' 张'))
        : (EN_LANG ? 'No match — try another word' : '没有匹配的卡 · 换个词试试'));
  if (!hit && hitAll) tip.textContent += (EN_LANG ? '　(tap to jump)' : '　（点这里跳过去）');
  updateQHits();
}

var MOD_F = 'all';   /* 图鉴异变类型筛选 */
var UPG_F = 'all', UPGF_ON = 0;   /* 强化页签：all / unl 只看未锁 */
var BOSS_F = 'all';   /* 首领页签：all / 1 已击杀 / 0 未击杀 */
var MOD_SEEN = 0;   /* 异变页签：0 全部 / 1 只看已遭遇 */
var MOD_SORT = 0;   /* 异变页签：0 默认 / 1 按遭遇次数 */
var SHOP_SORT = 0;   /* 商店排序：0 原序 / 1 便宜优先 / 2 涨幅优先（不改商品本身顺序） */   /* 图鉴异变页签的类型筛选：all / up / down / mix */
var MON_NAME = {grunt:'爬行者', runner:'疾行虫', tank:'重甲兽', shooter:'吐酸者', swarm:'虫群', elite:'精英重甲'};

var _cxKey = '';
function codexKey(){
  var k = [];
  k.push(EN_LANG ? 'e' : 'z');
  k.push(MOD_F || 'all');
  k.push(S.stats.runs, S.stats.kills, (S.best && S.best.wave) || 0);
  k.push(Object.keys(S.modSeen || {}).length, Object.keys(S.ach || {}).length);
  k.push(Object.keys(S.pickStats || {}).length);
  k.push('ps' + Object.keys(S.pickStats || {}).sort().map(function(id){ return id + ':' + (S.pickStats[id] || 0); }).join(','));
  k.push(Object.keys(S.set.lockUpg || {}).sort().join(','));
  k.push(Object.keys(S.bossBook || {}).length, Object.keys(S.monKills || {}).length);
  k.push('u' + (UPGF_ON || 0) + 'a' + (ACH_F || 0));
  k.push('s' + (MOD_SORT || 0) + 'n' + (MOD_SEEN || 0) + 'f' + (MOD_F || 'all') + 'b' + (BOSS_F || 'all'));
  /* 搜索词/历史条也是界面状态：不带进来时切页签会复用旧 DOM，历史条直接消失 */
  k.push('q' + ((S.set && S.set.lastQ) || '') + 'h' + ((S.set && Array.isArray(S.set.qHist)) ? S.set.qHist.join(',') : ''));
  return k.join('|');
}
function renderCodex(){
  /* 搜索词回填要放在“走复用还是重建”之前：重建分支以前不回填，
     一换页签/一改语言搜索词就被清空，历史条也跟着消失 */
  var _qR = document.getElementById('codexQ');
  if (_qR && !_qR.value && S.set && S.set.lastQ) _qR.value = S.set.lastQ;
  /* 图鉴一张卡 4 条节点、整页 80+ 张，每切一次页签都全量重建会卡顿；
     数据没变（同一个 key）就沿用上一次的 DOM，只重跑搜索过滤 */
  var _k = codexKey();
  var _hostOK = document.getElementById('pickList') && document.getElementById('pickList').innerHTML;
  if (_k === _cxKey && _hostOK){
  
  if (document.getElementById('codexQ') && document.getElementById('codexQ').value) filterCodex();
    return;
  }
  _cxKey = _k;
  var qin = document.getElementById('codexQ');
  if (qin && !qin._bound){
    qin._bound = 1;
    /* 拼音/五笔组字期间每敲一个字母都重建 40 张卡纯属浪费，上屏那一刻再过滤 */
    qin.addEventListener('input', function(ev){ if (qin._cmp) return; filterCodex(ev); });
    qin.addEventListener('compositionstart', function(){ qin._cmp = 1; });
    qin.addEventListener('compositionend', function(){ qin._cmp = 0; filterCodex(); });
  }
  if (qin) qin.placeholder = EN_LANG ? 'Search cards / keywords' : '搜索卡名 / 关键词';
  var achN = 0;
  for (var ai=0; ai<ACH.length; ai++){ if (S.ach && S.ach[ACH[ai].id]) achN++; }
  document.getElementById('codexTotal').textContent = EN_LANG
    ? ('Runs ' + S.stats.runs + ' / Kills ' + fmt(S.stats.kills) + ' / Achievements ' + achN + '/' + ACH.length)
    : ('局数 ' + S.stats.runs + ' / 累计击杀 ' + fmt(S.stats.kills) + ' / 成就 ' + achN + '/' + ACH.length);
  /* 总收集度：一眼知道图鉴还差多少，不是只看到几个百分比 */
  (function(){
    var mons = Object.keys(EDEF).length, mods2 = MODS.length, upgs2 = UPG.length, evos2 = EVO.length, bossN = BDEF.length;
    /* 图鉴有 6 类页签，收集度却只统计了 3 类：Bosses/Upgrades/Evolutions 全没解锁也能显示 100% */
    var tot = mons + mods2 + ACH.length + bossN + upgs2 + evos2;
    var monGot = 0, modGot = 0, bossGot = 0, upgGot = 0, evoGot = 0, ps2 = S.pickStats || {};
    for (var mk2 in EDEF){ if ((S.monKills || {})[mk2]) monGot++; }
    for (var mm2=0; mm2<MODS.length; mm2++){ if (S.modSeen && S.modSeen[MODS[mm2].id]) modGot++; }
    for (var bi2=0; bi2<BDEF.length; bi2++){ if (S.bossBook && S.bossBook[BDEF[bi2].key]) bossGot++; }
    for (var ui2=0; ui2<UPG.length; ui2++){ if (ps2[UPG[ui2].id]) upgGot++; }
    for (var vi2=0; vi2<EVO.length; vi2++){ if (ps2['evo:' + EVO[vi2].id]) evoGot++; }
    var got = monGot + modGot + achN + bossGot + upgGot + evoGot, pct = tot ? Math.round(got / tot * 100) : 0;
    var host = document.getElementById('codexTotal');
    var bar = document.getElementById('codexProg');
    if (!bar){
      bar = document.createElement('div');
      bar.id = 'codexProg';
      bar.style.cssText = 'margin:8px 0 0;height:4px;border-radius:2px;background:rgba(143,166,160,.16);overflow:hidden';
      bar.innerHTML = '<i style="display:block;height:100%;width:0;background:linear-gradient(90deg,#7fb3a0,#c8a24e)"></i>';
      if (host && host.parentNode) host.parentNode.insertBefore(bar, host.nextSibling);
    }
    var fill = bar.querySelector('i');
    if (fill) fill.style.width = pct + '%';
    bar.title = EN_LANG
      ? ('Collected ' + pct + '% · enemies ' + monGot + '/' + mons + ' · mutations ' + modGot + '/' + mods2
         + ' · bosses ' + bossGot + '/' + bossN + ' · upgrades ' + upgGot + '/' + upgs2
         + ' · evolutions ' + evoGot + '/' + evos2 + ' · achievements ' + achN + '/' + ACH.length)
      : ('收集 ' + pct + '% · 怪物 ' + monGot + '/' + mons + ' · 异变 ' + modGot + '/' + mods2
         + ' · 首领 ' + bossGot + '/' + bossN + ' · 强化 ' + upgGot + '/' + upgs2
         + ' · 进化 ' + evoGot + '/' + evos2 + ' · 成就 ' + achN + '/' + ACH.length);
  })();
  var html = '<div class="codexGrid">';
  var ekeys = Object.keys(EDEF);
  for (var i=0;i<ekeys.length;i++){
    var d = EDEF[ekeys[i]];
    var nm = EN_LANG ? ((EN_DATA && EN_DATA.edef && EN_DATA.edef[ekeys[i]]) || MON_NAME[ekeys[i]])
                : (MON_NAME[ekeys[i]] || ekeys[i]);
    var mkv = (S.monKills || {})[ekeys[i]] || 0;
    var st = EN_LANG ? ('HP ' + d.hp + ' · DMG ' + d.dmg + ' · SPD ' + d.spd + (d.shoot ? ' · ranged' : ''))
                : ('生命 ' + d.hp + ' · 伤害 ' + d.dmg + ' · 移速 ' + d.spd + (d.shoot ? ' · 远程' : ''));
    var kl = EN_LANG ? ('Killed ' + (mkv ? fmt(mkv) : '0')) : ('已击杀 ' + (mkv ? fmt(mkv) : '0') + ' 只');
    html += cardHTML('codex', nm, st + '<br>' + kl,
      {col: d.col, data: ' data-mon="' + ekeys[i] + '"', style: 'cursor:pointer', zh: MON_NAME[ekeys[i]] || '',
       en: enName('edef', ekeys[i])});
  }
  for (var k=0;k<BDEF.length;k++){
    var b = BDEF[k];
    var bdesc = b.desc + (EN_LANG ? ' · Weak point: the gold spot takes 1.35× damage.'
                                  : ' · 弱点：金色亮斑受到 1.35 倍伤害。');
    html += cardHTML('codex', (EN_LANG ? 'Boss · ' : '首领·') + b.name, bdesc, {col: b.col, zh: b._zh || b.name,
      en: enName('bdef', b.key)});
  }
  html += '</div>';
  /* 精英词缀在图鉴里给出可读说明：只靠外圈颜色，新玩家无法判断护盾/再生/疾行/分裂 */
  html += '<p class="sub" style="font-size:11px;line-height:1.6;margin:8px 2px 0">'
    + (EN_LANG ? 'Elite Brutes may carry one affix: Shield (absorbs damage first), Regen, Haste or Split.'
               : '精英暴徒可能携带一种词缀：护盾（先吸收伤害）、再生、疾行、分裂。')
    + '</p>';
  document.getElementById('codexList').innerHTML = html;
  var cx = document.getElementById('codexList');
  if (cx && !cx._bound){
    cx._bound = true;
    cx.addEventListener('click', function(ev){
      var t = ev.target.closest ? ev.target.closest('[data-mon],[data-boss]') : null;
      if (!t) return;
      var key = t.getAttribute('data-mon');
      if (key){
        /* 与 updateSpawn 的解锁波次保持一致：runner 2 / swarm 4 / tank 5 / shooter 7 / elite 6 */
        var d = EDEF[key], at = {grunt:1, runner:2, swarm:4, tank:5, shooter:7, elite:6}[key] || 1;
        toast(EN_LANG ? ('Appears from wave ' + at + ' · HP ' + d.hp + ' · DMG ' + d.dmg + ' · SPD ' + d.spd)
                 : ('第 ' + at + ' 波起出现 · 生命 ' + d.hp + ' · 伤害 ' + d.dmg + ' · 移速 ' + d.spd));
      }
    });
  }

  var mh = '';
  var modA = [], modB = [];
  for (var mi=0; mi<MODS.length; mi++){
    var md = MODS[mi], seen = S.modSeen[md.id] || 0;
    var seenTxt = seen ? (EN_LANG ? ('　Seen ' + seen + ' · best wave ' + (S.modBest[md.id] || 0))
                                  : ('　遭遇 ' + seen + ' 次 · 最高第 ' + (S.modBest[md.id] || 0) + ' 波')) : '';
    var card = cardHTML('codex', md.name, md.tip + seenTxt,
      {col: seen ? P.ink : 'rgba(234,255,248,.5)',
       accent: md.k === 'up' ? '#7fb3a0' : (md.k === 'down' ? '#e0796a' : '#c8a24e'), zh: md._zh || md.name,
       en: enName('mods', md.id),
       data: ' data-modcard="' + md.id + '" data-kind="' + (md.k || 'mix') + '"', style: 'cursor:pointer'});
    if (seen) modA.push({h: card, s: seen, k: md.k || 'mix'}); else modB.push(card);
  }
  mh += '<p class="sub" style="font-size:11px;margin:8px 0 0">' + (EN_LANG
      ? ('Seen ' + modA.length + ' / ' + MODS.length + '　·　starts at wave 6')
      : ('已遭遇 ' + modA.length + ' / ' + MODS.length + '　·　第 6 波起出现'
        + (function(){
            var dn2 = 0, up2 = 0, mx2 = 0;
            for (var c4=0; c4<modA.length; c4++){
              if (modA[c4].k === 'down') dn2++; else if (modA[c4].k === 'up') up2++; else mx2++;
            }
            return '　·　<span data-mstat="1" style="border-bottom:1px dotted #8fb3a6;cursor:pointer">不利 '
              + dn2 + ' / 有利 ' + up2 + ' / 双刃 ' + mx2 + '</span>';
          })())) + '</p>'
    + '<div id="modFilter" style="display:flex;gap:6px;margin:8px 0 0">'
    + ['all','up','down','mix'].map(function(f){
        var label = f === 'all' ? (EN_LANG?'All':'全部') : (f === 'up' ? (EN_LANG?'Helps':'有利') : (f === 'down' ? (EN_LANG?'Hurts':'不利') : (EN_LANG?'Mixed':'双刃')));
        var on2 = (MOD_F || 'all') === f;
        var col = f === 'up' ? '#7fb3a0' : (f === 'down' ? '#e0796a' : (f === 'mix' ? '#c8a24e' : '#9db0a8'));
        return '<button data-mk="' + f + '" style="font-family:inherit;font-size:11px;line-height:1.6;padding:6px 9px;border-radius:7px;'
             + 'border:1px solid ' + (on2 ? col : 'rgba(143,166,160,.25)') + ';background:' + (on2 ? 'rgba(255,255,255,.06)' : 'transparent') + ';'
             + 'color:' + (on2 ? col : '#7d938b') + ';cursor:pointer">' + label + '</button>';
      }).join('')
    + '</div>'
    + '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap"><button data-msort="1" style="font-family:inherit;font-size:10.5px;padding:5px 8px;border-radius:6px;'
    + 'border:1px solid ' + (MOD_SORT ? 'rgba(200,162,78,.5)' : 'rgba(143,166,160,.22)') + ';'
    + 'background:' + (MOD_SORT ? 'rgba(200,162,78,.14)' : 'transparent') + ';color:' + (MOD_SORT ? '#e8c87c' : '#7d938b') + ';cursor:pointer">'
    + (MOD_SORT === 1 ? (EN_LANG ? 'Sorted by encounters' : '已按遭遇排序')
        : (MOD_SORT === 2 ? (EN_LANG ? 'Harmful first' : '不利优先')
        : (EN_LANG ? 'Sort by encounters' : '按遭遇排序'))) + '</button>'
    + '<button data-mseen="1" style="font-family:inherit;font-size:10.5px;padding:5px 8px;border-radius:6px;'
    + 'border:1px solid ' + (MOD_SEEN ? 'rgba(127,179,160,.55)' : 'rgba(143,166,160,.22)') + ';'
    + 'background:' + (MOD_SEEN ? 'rgba(127,179,160,.14)' : 'transparent') + ';color:' + (MOD_SEEN ? '#9fcdbc' : '#7d938b') + ';cursor:pointer">'
    + (MOD_SEEN ? (EN_LANG ? 'Seen only' : '只看已遭遇') : (EN_LANG ? 'All mutations' : '全部异变')) + '</button></div>'
    + '<p class="sub" style="font-size:10.5px;margin:6px 0 0;opacity:.62">'
    + (EN_LANG ? '<i style="color:#7fb3a0">▎</i>helps you　<i style="color:#e0796a">▎</i>hurts you　<i style="color:#c8a24e">▎</i>mixed'
               : '<i style="color:#7fb3a0">▎</i>有利　<i style="color:#e0796a">▎</i>不利　<i style="color:#c8a24e">▎</i>双刃') + '</p>';
  if (modA.length){
    var mL = modA.slice();
    if (MOD_SORT === 1) mL.sort(function(a,b){ return b.s - a.s; });
  else if (MOD_SORT === 2) mL.sort(function(a,b){ return (b.k === 'down' ? 1 : 0) - (a.k === 'down' ? 1 : 0); });
    mh += '<div class="codexGrid">' + mL.map(function(x){ return x.h; }).join('') + '</div>';
  }
  if (modB.length){
    mh += '<p class="sub" style="font-size:11px;margin:10px 0 0;opacity:.6"' + (MOD_SEEN ? ' hidden' : '') + '>' + (EN_LANG
      ? (modB.length + ' not yet seen')
      : ('未遭遇 ' + modB.length + ' 种')) + '</p>'
      + '<div class="codexGrid"' + (MOD_SEEN ? ' style="display:none"' : '') + '>' + modB.join('') + '</div>';
  }
  var mbox = document.getElementById('modList');
  if (mbox){
    mbox.innerHTML = mh;
    if (!mbox._b){
      mbox._b = 1;
      /* 异变卡点一下给出完整信息（类型 + 遭遇次数），省得只看到一个名字 */
      mbox.addEventListener('click', function(ev){
        var mseen0 = ev.target.closest ? ev.target.closest('[data-mseen]') : null;
        if (mseen0){ MOD_SEEN = MOD_SEEN ? 0 : 1; renderCodex(); filterCodex(); return; }
        var mstat2 = ev.target.closest ? ev.target.closest('[data-mstat]') : null;
        if (mstat2){ MOD_F = (MOD_F === 'down') ? 'all' : 'down'; renderCodex(); filterCodex(); return; }
        var ms0 = ev.target.closest ? ev.target.closest('[data-msort]') : null;
        if (ms0){ MOD_SORT = (MOD_SORT + 1) % 3; renderCodex(); filterCodex(); return; }
        var uf0 = ev.target.closest ? ev.target.closest('[data-uf]') : null;
        if (uf0){
          UPG_F = uf0.getAttribute('data-uf') || 'all';
          UPGF_ON = UPGF_ON ? 0 : 1;
          try{ S.set.upgFilter = UPGF_ON ? 1 : 0; saveNow(); }catch(e){}
          renderCodex(); filterCodex(); return;
        }
        var fk = ev.target.closest ? ev.target.closest('[data-mk]') : null;
        if (fk){
          MOD_F = fk.getAttribute('data-mk') || 'all';
          renderCodex(); filterCodex();
          return;
        }
        var t = ev.target.closest ? ev.target.closest('[data-modcard]') : null;
        if (!t) return;
        var id = t.getAttribute('data-modcard');
        for (var mz2=0; mz2<MODS.length; mz2++){
          if (MODS[mz2].id !== id) continue;
          var md2 = MODS[mz2];
          var seen2 = S.modSeen[id] || 0, best2 = S.modBest[id] || 0;
          var kindTxt = md2.k === 'up' ? (EN_LANG ? 'Helps you' : '有利')
                      : (md2.k === 'down' ? (EN_LANG ? 'Hurts you' : '不利')
                      : (EN_LANG ? 'Mixed' : '双刃'));
          toast(kindTxt + (EN_LANG ? ' · seen ' + seen2 + ' · best wave ' + best2 : ' · 遭遇 ' + seen2 + ' 次 · 最高第 ' + best2 + ' 波'));
          break;
        }
      });
    }
  }

  var bh = cardHTML('row', EN_LANG ? 'Boss Codex' : '首领图鉴', EN_LANG ? 'Kills and fastest kill time' : '击杀次数与最快击杀时间', {col: '#e8c87c'})
    + '<div style="display:flex;gap:6px;margin:6px 0 8px">'
    + [['all', EN_LANG ? 'All' : '全部'], ['1', EN_LANG ? 'Defeated' : '已击杀'], ['0', EN_LANG ? 'Alive' : '未击杀']].map(function(pr){
        var on3 = (BOSS_F || 'all') === pr[0];
        return '<button data-bf="' + pr[0] + '" style="font-family:inherit;font-size:11px;padding:6px 9px;border-radius:7px;'
          + 'border:1px solid ' + (on3 ? '#c8a24e' : 'rgba(143,166,160,.25)') + ';background:' + (on3 ? 'rgba(255,255,255,.06)' : 'transparent') + ';'
          + 'color:' + (on3 ? '#e8c87c' : '#7d938b') + ';cursor:pointer">' + pr[1] + '</button>';
      }).join('')
    + '</div>';
  for (var bi=0; bi<BDEF.length; bi++){
    var bd = BDEF[bi], rec = S.bossBook[bd.key];
    bh += cardHTML('row', bd.name, rec
      ? (EN_LANG ? ('Killed ' + rec.kills + ' · fastest ' + rec.best + 's') : ('击杀 ' + rec.kills + ' 次 · 最快 ' + rec.best + ' 秒'))
      : (EN_LANG ? 'Not defeated yet' : '尚未击杀'),
      {col: rec ? P.ink : 'rgba(234,255,248,.5)',
       data: ' data-bkilled="' + (rec ? 1 : 0) + '"'});
  }
  var bbox = document.getElementById('bossList');
  if (bbox){
    bbox.innerHTML = bh;
    if (!bbox._b){
      bbox._b = 1;
      bbox.addEventListener('click', function(ev){
        var bf0 = ev.target.closest ? ev.target.closest('[data-bf]') : null;
        if (!bf0) return;
        BOSS_F = bf0.getAttribute('data-bf') || 'all';
        renderCodex(); filterCodex();
      });
    }
  }

  var ps = S.pickStats || {};
  var locks = S.set.lockUpg || {};
  var ph = '<p class="sub" style="font-size:11px;margin:8px 0 0">' + (EN_LANG
    ? 'Tap a card to lock it — locked cards stop appearing in level-ups'
    : '点卡片可锁定：锁定的卡不再出现在升级选项里') + '</p>'
    + '<div style="display:flex;gap:6px;margin:6px 0 0">'
    + [['all', EN_LANG ? 'All' : '全部'], ['unl', EN_LANG ? 'Unlocked' : '只看未锁']].map(function(uf){
        var onu = (UPG_F || 'all') === uf[0];
        return '<button data-uf="' + uf[0] + '" style="font-family:inherit;font-size:11px;padding:6px 9px;border-radius:7px;'
          + 'border:1px solid ' + (onu ? '#c8a24e' : 'rgba(143,166,160,.25)') + ';background:' + (onu ? 'rgba(255,255,255,.06)' : 'transparent') + ';'
          + 'color:' + (onu ? '#e8c87c' : '#7d938b') + ';cursor:pointer">' + uf[1] + '</button>';
      }).join('')
    + '</div>';
  /* 强化卡按派系分组：同系三张会触发质变，先看清楚自己在凑哪一套 */
  var GNAMES = {ball: EN_LANG ? 'Ballistics' : '弹道', blast: EN_LANG ? 'Blast' : '爆裂',
                field: EN_LANG ? 'Field' : '领域', x: EN_LANG ? 'Utility' : '通用'};
  var gb = {ball: '', blast: '', field: '', x: ''}, gc = {ball: 0, blast: 0, field: 0, x: 0};
  for (var ui=0; ui<UPG.length; ui++){
    var u = UPG[ui], un = ps[u.id] || 0, lk = !!locks[u.id];
    var gk = (u.school && GNAMES[u.school]) ? u.school : 'x';
    gc[gk]++;
    gb[gk] += cardHTML('codex', u.name + (lk ? ' <span style="color:#c8a24e;font-size:10.5px;font-weight:400">' + (EN_LANG ? 'LOCKED' : '已锁') + '</span>' : ''),
      (un ? (EN_LANG ? ('Picked ' + un) : ('选取 ' + un + ' 次')) : (EN_LANG ? 'Never picked' : '未选过'))
      + (u.max ? (EN_LANG ? (' · max ' + u.max) : (' · 上限 ' + u.max)) : ''),
      {data: ' data-lockupg="' + u.id + '"', style: 'cursor:pointer' + (lk ? ';opacity:.55' : ''), zh: u._zh || u.name,
       en: enName('upg', u.id)});
  }
  var gorder = ['ball','blast','field','x'];
  for (var gi=0; gi<gorder.length; gi++){
    var gkey = gorder[gi];
    if (!gc[gkey]) continue;
    ph += '<p class="sub" data-grp="1" style="font-size:11px;margin:10px 0 0;opacity:.72">'
        + '<i style="color:' + (gkey === 'ball' ? '#7fb3a0' : gkey === 'blast' ? '#e0796a' : gkey === 'field' ? '#c8a24e' : '#9db0a8') + ';font-style:normal">▎</i>'
        + GNAMES[gkey] + ' · ' + gc[gkey] + (EN_LANG ? '' : ' 张') + '</p>'
        + '<div class="codexGrid">' + gb[gkey] + '</div>';
  }
  ph += '<p class="sub" data-grp="1" style="font-size:11px;margin:12px 0 0;opacity:.72">'
      + '<i style="color:#e8c87c;font-style:normal">▎</i>' + (EN_LANG ? 'Evolution routes · 2 cards' : '进化路线 · 两张卡')
      + '</p><div class="codexGrid">';
  for (var ej=0; ej<EVO.length; ej++){
    var ev2 = EVO[ej], done2 = (G && G.evoDone) ? !!G.evoDone[ev2.id] : false;
    var needTxt = [];
    for (var ni2=0; ni2<ev2.need.length; ni2++){
      var nmn = ev2.need[ni2];
      for (var un2=0; un2<UPG.length; un2++) if (UPG[un2].id === nmn) nmn = UPG[un2].name;
      needTxt.push(nmn + '×' + evoNeed(ev2));
    }
    ph += cardHTML('codex', (EN_LANG ? 'Evolved · ' : '进化 · ') + ev2.name, needTxt.join(' + '),
      {col: '#e8c87c', style: done2 ? '' : 'opacity:.55', zh: ev2._zh || ev2.name, en: enName('evo', ev2.id)});
  }
  ph += '</div>';
  var pbox = document.getElementById('pickList');
  if (pbox){
    pbox.innerHTML = ph;
    if (!pbox._uf){
      pbox._uf = 1;
      pbox.addEventListener('click', function(ev){
        var uf0 = ev.target.closest ? ev.target.closest('[data-uf]') : null;
        if (!uf0) return;
        var v0 = uf0.getAttribute('data-uf');
        UPGF_ON = (v0 === 'unl') ? (UPGF_ON ? 0 : 1) : 0;
        UPG_F = UPGF_ON ? 'unl' : 'all';
        try{ S.set.upgFilter = UPGF_ON ? 1 : 0; saveNow(); }catch(e){}
        renderCodex(); filterCodex();
      });
    }
  }

  var achGotN = 0, achAllR = 0, achPaidR = 0;
  for (var ai=0; ai<ACH.length; ai++){
    var aa = ACH[ai];
    achAllR += (aa.reward || 0);
    if (S.ach[aa.id]) achGotN++;
    if (S.achPaid && S.achPaid[aa.id]) achPaidR += (aa.reward || 0);
  }
  var undoneN = ACH.length - achGotN;
  var ah = '<div style="font-size:11px;color:#8fa6a0;padding:2px 2px 8px;line-height:1.7;display:flex;justify-content:space-between;align-items:center;gap:8px">'
        + (EN_LANG
          ? ('Achievements ' + achGotN + '/' + ACH.length + '　·　Cores earned ' + fmt(achPaidR) + ' / ' + fmt(achAllR))
          : ('成就 ' + achGotN + '/' + ACH.length + '　·　已领 ' + fmt(achPaidR) + ' / 可得 ' + fmt(achAllR) + ' 星核'))
        + '<button data-achf="1"' + (undoneN ? '' : ' disabled') + ' style="font-family:inherit;flex:none;font-size:10px;padding:2px 8px;border-radius:6px;border:1px solid rgba(143,166,160,.35);background:' + (ACH_F && undoneN ? 'rgba(200,162,78,.18)' : 'transparent') + ';color:' + (ACH_F && undoneN ? '#d8b96a' : '#7d938b') + ';cursor:' + (undoneN ? 'pointer' : 'default') + ';opacity:' + (undoneN ? '1' : '.6') + '">'
        + (!undoneN
            ? (EN_LANG ? ('all done · ' + ACH.length) : ('全部达成 · ' + ACH.length))
            : (EN_LANG ? (ACH_F ? ('show all · ' + undoneN + ' undone') : ('undone only · ' + undoneN))
                       : (ACH_F ? ('显示全部 · 未达成 ' + undoneN) : ('只看未达成 · ' + undoneN)) ))
        + '</button>'
        + '</div>';
  for (var j=0;j<ACH.length;j++){
    var a = ACH[j], done = !!S.ach[a.id];
    /* 全部达成时再“只看未达成”就是一片空白：这个状态下筛选直接失效，至少让 12 张卡都在 */
    if (ACH_F && done && undoneN > 0) continue;
    var pg = (ACH_PROG[a.id] ? ACH_PROG[a.id](S) : null);
    var prog2 = '';
    if (!done && pg){
      var cur0 = Math.min(pg[0], pg[1]);
      var pgTxt = EN_LANG ? (fmt(cur0) + '/' + fmt(pg[1]) + ' · ' + fmt(pg[1] - cur0) + ' to go')
                          : (fmt(cur0) + '/' + fmt(pg[1]) + ' · 还差 ' + fmt(pg[1] - cur0));
      var bar2 = '';
      if (pg[1] > 1){
        var p0 = Math.min(pg[0], pg[1]);
        bar2 = '<span class="achbar"><i style="width:' + Math.round(p0 / pg[1] * 100) + '%"></i></span>';
      }
      prog2 = '<span class="achprog">' + bar2 + '<span class="achtxt">' + pgTxt + '</span></span>';
    }
    ah += cardHTML('ach', a.name, a.desc
      + (a.reward ? (EN_LANG ? (' · +' + a.reward + ' Cores') : (' · +' + a.reward + ' 星核')) : '')
      + prog2 + (done ? (EN_LANG ? '　Unlocked' : '　已达成') : ''), {done: done});
  }
  var achBox = document.getElementById('achList');
  achBox.innerHTML = ah;
  /* 容器级委托实测收不到（#achList 在多层 tabpane 里，链上某处把事件吃掉了）；
     每次重建后直接把 onclick 挂到这颗新按钮上，最稳 */
  var afBtn = achBox.querySelector('[data-achf]');
  if (undoneN === 0 && ACH_F){ ACH_F = 0; if (S.set) S.set.achFilter = 0; try{ saveNow(); }catch(e){} }
  if (afBtn && undoneN) afBtn.onclick = function(){ ACH_F = ACH_F ? 0 : 1; if (S.set) S.set.achFilter = ACH_F ? 1 : 0; try{ saveNow(); }catch(e){} renderCodex(); };
  /* 重渲染会把卡全部恢复成可见，但搜索框里的词还在——不重过滤就会出现
     「框里写着搜索词、下面 70 张全都在」的假象 */
  /* 页签上带条目数：不用切进去就知道这一页有多少张卡 */
  (function(){
    var TN = {mon: [EN_LANG ? 'Enemies' : '怪物', Object.keys(EDEF).length],
              mod: [EN_LANG ? 'Mutations' : '异变', MODS.length],
              boss:[EN_LANG ? 'Bosses' : '首领', BDEF.length],
              pick:[EN_LANG ? 'Upgrades' : '强化', UPG.length + EVO.length],
              ach: [EN_LANG ? 'Achievements' : '成就', ACH.length]};
    var tbs = document.querySelectorAll('#codexTabs button');
    for (var ti=0; ti<tbs.length; ti++){
      var kt = tbs[ti].getAttribute('data-tab'), tv = TN[kt];
      if (tv) tbs[ti].textContent = tv[0] + ' ' + tv[1];
    }
  })();
  if (document.getElementById('codexQ') && document.getElementById('codexQ').value) filterCodex();
  /* 回到上次看的页签：每次都要重选"异变"太烦 */
  if (S.set && S.set.lastTab && ['mon','mod','boss','pick','ach'].indexOf(S.set.lastTab) >= 0){
    var bt0 = document.querySelector('#codexTabs [data-tab="' + S.set.lastTab + '"]');
    if (bt0 && !bt0.classList.contains('on')){
      var panes0 = document.querySelectorAll('#scrCodex .tabpane');
      var tbs0 = document.querySelectorAll('#codexTabs button');
      for (var pz=0; pz<panes0.length; pz++) panes0[pz].style.display = (panes0[pz].getAttribute('data-pane') === S.set.lastTab) ? 'block' : 'none';
      for (var tz=0; tz<tbs0.length; tz++) tbs0[tz].classList.toggle('on', tbs0[tz] === bt0);
    }
  }
}

function setVolume(v){
  S.set.vol = Math.max(0, Math.min(1, parseInt(v,10)/100));
  saveNow();
}

function setVolumeBgm(v){
  S.set.volBgm = Math.max(0, Math.min(1, parseInt(v,10)/100));
  saveNow();
}

function setPadSens(v){
  S.set.padSens = Math.max(0.6, Math.min(2, parseInt(v,10)/100));
  saveNow();
}

function renderSettings(){
  var EN = EN_LANG;
  function rowSwitch(id, name, desc, on){
    return '<div class="toggle-row"><div class="info"><h4>' + name + '</h4><p>' + desc + '</p></div>'
      + '<button class="switch' + (on ? ' on' : '') + '" data-set="' + id + '"><i></i></button></div>';
  }
  function rowRange(attr, name, desc, val, minV, maxV){
    var lo = (typeof minV === 'number') ? minV : 0;
    var hi = (typeof maxV === 'number') ? maxV : 100;
    return '<div class="toggle-row setrange"><div class="info"><h4>' + name + '</h4><p>' + desc + '</p></div>'
      + '<input type="range" min="' + lo + '" max="' + hi + '" value="' + val + '" style="width:110px" ' + attr + '></div>';
  }
  var langRow = '<div class="toggle-row setseg"><div class="info"><h4>' + (EN?'Language / 语言':'语言 / Language') + '</h4><p>'
    + (EN ? 'Interface language; reloads after switching' : '界面语言，切换后自动刷新') + '</p></div>'
    + '<div style="display:flex;gap:6px">'
    + '<button class="btn ghost" style="padding:6px 10px;font-size:12px;' + (!EN ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.6') + '" data-lang="zh">中文</button>'
    + '<button class="btn ghost" style="padding:6px 10px;font-size:12px;' + (EN ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.6') + '" data-lang="en">English</button>'
    + '</div></div>';
  var skinRow = '<div class="toggle-row skinrow"><div class="info"><h4>' + (EN?'Skin':'皮肤') + '</h4><p>'
    + (EN?'Switch the whole art style; applies instantly':'华夏 / 青瓷两套画风，切换即刻生效并记住') + '</p></div>'
    + '<div class="choices" style="display:flex;gap:6px">'
    + '<button class="btn ghost" style="padding:6px 10px;font-size:12px;' + (SKIN!=='huaxia' ? 'border-color:var(--am);color:var(--am)' : 'opacity:.6') + '" data-skin-choice="classic">' + (EN?'Classic':'青瓷') + '</button>'
    + '<button class="btn ghost" style="padding:6px 10px;font-size:12px;' + (SKIN==='huaxia' ? 'border-color:var(--am);color:var(--am)' : 'opacity:.6') + '" data-skin-choice="huaxia">' + (EN?'Huaxia':'华夏') + '</button>'
    + '</div></div>';
  var km = S.set.keys || 'both';
  var kmName = {both:'WASD + 方向键', wasd:'仅 WASD', arrow:'仅方向键', numpad:'仅小键盘 8/2/4/6'}[km] || km;
  if (EN) kmName = {both:'WASD + Arrows', wasd:'WASD only', arrow:'Arrows only', numpad:'Numpad 8/2/4/6'}[km] || kmName;
  var volB = Math.round((S.set.volBgm === undefined ? 0.8 : S.set.volBgm)*100);
  var volS = Math.round((S.set.vol === undefined ? 0.8 : S.set.vol)*100);
  var volH = Math.round((S.set.volHit === undefined ? 0.8 : S.set.volHit)*100);

  /* 折叠状态记住：每次进设置都重建 DOM，不记的话刚折起的分组又弹开 */
  var grpO = S.set.grpOpen || {};
  function dop(k){ return grpO[k] === false ? '' : ' open'; }
  var gView = '<details class="setgrp" data-gk="view"' + dop('view') + '><summary>' + (EN?'View':'画面') + '</summary>'
    + skinRow
    + '<div class="toggle-row"><div class="info"><h4>' + (EN?'Particles':'粒子质量') + '</h4><p>'
      + (EN?'Low quality reduces explosions':'低画质会减少爆炸粒子，提升低端机流畅度') + '</p></div>'
      + '<button class="switch' + (S.set.quality === 'high' ? ' on' : '') + '" data-quality="1"><i></i></button></div>'
    + rowSwitch('shakeOff', EN?'No Screen Shake':'关闭屏幕震动', '镜头不再抖动（晕动症更友好）', !!S.set.shakeOff)
    + rowSwitch('eco', EN?'Power Saver':'省电模式', '限 30fps、减少粒子', !!S.set.eco)
    + '<div class="toggle-row"><div class="info"><h4>' + (EN?'Auto quality drop':'自动降档') + '</h4><p>'
      + (EN?'Lower render scale automatically when frames drop':'掉帧时自动下调渲染精度（手动改过画质会关闭）') + '</p></div>'
      + '<button class="switch' + (S.set.autoQ !== false ? ' on' : '') + '" data-autoq="1"><i></i></button></div>'
    + rowSwitch('hudInfo', EN?'Build HUD':'实时构筑面板', '显示 DPS、护甲与暴击', !!S.set.hudInfo)
    + '<div class="toggle-row"><div class="info"><h4>' + (EN?'Auto open details':'结算自动展开') + '</h4><p>'
      + (EN?'Details open automatically in results':'结算页直接显示每波明细') + '</p></div>'
      + '<button class="switch' + (S.set.autoDetail ? ' on' : '') + '" data-autodt="1"><i></i></button></div>'
    + '<div class="toggle-row setseg"><div class="info"><h4>' + (EN?'Heavy-hit threshold':'重受创阈值') + '</h4><p>'
      + (EN?'Waves above this share of max HP are flagged red':'单波受创超过这个比例就标红') + '</p></div>'
      + '<div style="display:flex;gap:5px">'
      + [25, 35, 50].map(function(tv){
          var on8 = (S.set.takenTh || 50) === tv;
          return '<button class="btn ghost" data-tth="' + tv + '" style="padding:5px 8px;font-size:11px;margin:0;'
            + (on8 ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.55') + '">' + tv + '%</button>';
        }).join('') + '</div></div>'
    + '<div class="toggle-row"><div class="info"><h4>' + (EN?'S grade jingle':'S 评级音效') + '</h4><p>'
      + (EN?'Play a short jingle when you score S':'拿到 S 评级时播一段提示音') + '</p></div>'
      + '<button class="switch' + (S.set.sGradeSfx !== false ? ' on' : '') + '" data-sjingle="1"><i></i></button></div>'

    + '<div class="toggle-row" data-arminfo="1" style="cursor:pointer"><div class="info"><h4>' + (EN?'Armor cap':'护甲上限')
      + ' <span style="opacity:.5;font-size:10px">' + (EN?'tap for example':'点看示例') + '</span></h4><p>'
      + (EN ? 'Damage cut tops out at 60%; extra armor only raises HP' : '减伤最高 60% 封顶，再往上堆护甲只换算成血量，不会更抗打')
      + '</p></div></div>'
    + '<div class="toggle-row setseg"><div class="info"><h4>' + (EN?'Damage text size':'飘字大小') + '</h4><p>'
      + (EN ? ('Floating damage numbers' + (S.set.dmgSize === 'auto' ? (' · auto ×' + ((S.set.quality === 'low') ? '0.85' : '1')) : ''))
            : '伤害数字在三档之间缩放') + '</p></div>'
      + '<div style="display:flex;gap:5px">'
      + [[0.85,EN?'S':'小'],[1,EN?'M':'中'],[1.25,EN?'L':'大'],['auto',EN?'Auto':'自动']].map(function(dz){
          var cur0 = S.set.dmgSize || 1;
          var onz = (dz[0] === 'auto') ? (cur0 === 'auto') : (cur0 !== 'auto' && Math.abs(cur0 - dz[0]) < 0.01);
          var lbl0 = dz[1];
          /* 280 宽时第 4 个按钮只有 54px，"Auto 0.85/1" 会溢出 2px 被切掉；
             自动档的生效倍率放进说明里，按钮只留 Auto。 */
          return '<button class="btn ghost" data-dmgsz="' + dz[0] + '" style="padding:5px 8px;font-size:11px;margin:0;'
            + (onz ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.55') + '">' + lbl0 + '</button>';
        }).join('')
      + '</div></div>'
    + '<div class="toggle-row setseg"><div class="info"><h4>' + (EN?'Frame cap':'帧率上限') + '</h4><p>'
      + (EN?'Cap redraw rate; lower saves battery on phones':'限制重绘帧率；手机发热时压到 60 更稳') + '</p></div>'
      + '<div style="display:flex;gap:5px">'
      + [[0,'∞'],[30,'30'],[60,'60'],[90,'90'],[120,'120']].map(function(fp){
          var onf = (S.set.fpsCap || 0) === fp[0];
          return '<button class="btn ghost" data-fps="' + fp[0] + '" style="padding:5px 7px;font-size:11px;margin:0;'
            + (onf ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.6') + '">' + fp[1] + '</button>';
        }).join('')
      + '</div></div>'
    + '<div class="toggle-row setseg"><div class="info"><h4>' + (EN?'UI scale':'界面缩放') + '</h4><p>'
      + (EN?'Scale menus and panels':'菜单与面板整体放大或缩小') + '</p></div>'
      + '<div style="display:flex;gap:5px">'
      + [[90,'90%'],[100,'100%'],[110,'110%']].map(function(us){
          var onu2 = (Math.round((S.set.uiScale || 1) * 100) === us[0]);
          return '<button class="btn ghost" data-uiz="' + us[0] + '" style="padding:5px 7px;font-size:11px;margin:0;'
            + (onu2 ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.6') + '">' + us[1] + '</button>';
        }).join('')
      + '</div></div>'
    + rowSwitch('hand', EN?'One-hand mode':'单手模式', EN?'Pause and speed buttons drop to the bottom-right thumb zone':'暂停/倍速按钮移到右下拇指区，单手也够得到', !!S.set.hand)
    + rowSwitch('perf', EN?'Perf Panel':'性能面板', EN?'Frame rate and entity counts at the bottom':'设置页底部显示帧数与敌人量', !!S.set.perf)
    + '</details>';

  var gAudio = '<details class="setgrp" data-gk="audio"' + dop('audio') + '><summary>' + (EN?'Audio':'音频') + '</summary>'
    + '<div class="toggle-row setaudio"><div class="info"><h4>' + (EN?'Sound Effects':'音效') + '</h4><p>' + (EN?'Shots, hits, level-up cues':'射击、受击、升级提示音') + '</p></div>'
      + '<div style="display:flex;align-items:center;gap:8px">'
      + '<input type="range" min="0" max="100" value="' + volS + '" style="width:90px" data-vol="1">'
      + '<button class="switch' + (S.set.sfx ? ' on' : '') + '" data-set="sfx"><i></i></button></div></div>'
    + '<div class="toggle-row setaudio"><div class="info"><h4>' + (EN?'Background Music':'背景音乐') + '</h4><p>' + (EN?'Low ambient loop':'低频环境音') + '</p></div>'
      + '<div style="display:flex;align-items:center;gap:8px">'
      + '<input type="range" min="0" max="100" value="' + volB + '" style="width:90px" data-volbgm="1">'
      + '<button class="switch' + (S.set.bgm ? ' on' : '') + '" data-set="bgm"><i></i></button></div></div>'
    + rowRange('data-volhit="1"', EN?'Hit Sound':'打击音', EN?'Kill and crit cues':'击杀与暴击提示音', volH)
    + '</details>';

  var stickTxt = S.set.stick === 'fixed'
    ? (EN?'Fixed: centered on touch':'固定：以触点为中心')
    : (EN?'Floating: anywhere you touch':'浮动：任意处落点');
  var gOp = '<details class="setgrp" data-gk="op"' + dop('op') + '><summary>' + (EN?'Controls':'操作') + '</summary>'
    + '<div class="toggle-row"><div class="info"><h4>' + (EN?'Joystick Mode':'摇杆模式') + '</h4><p>' + stickTxt + '</p></div>'
      + '<button class="switch' + (S.set.stick === 'fixed' ? ' on' : '') + '" data-stick="1"><i></i></button></div>'
    + rowRange('data-pad="1"', EN?'Gamepad Sensitivity':'手柄灵敏度', EN?'Left stick dead zone and response':'左摇杆死区与响应幅度', Math.round((S.set.padSens||1)*100).toString(), 60, 200)
    + rowSwitch('vib', EN?'Haptics':'震动反馈', EN?'Vibrate on damage (supported devices only)':'受伤时震动（仅部分设备支持）', !!S.set.vib)
    + '<div class="toggle-row setseg"><div class="info"><h4>' + (EN?'Vibration strength':'震动强度') + '</h4><p>'
      + (EN?'Only affects hit feedback':'只影响受伤反馈，弱档更省电') + '</p></div>'
      + '<div style="display:flex;gap:5px">'
      + [[1,EN?'Light':'弱'],[2,EN?'Medium':'中'],[3,EN?'Strong':'强']].map(function(vv){
          var onv = (S.set.vibLv || 1) === vv[0];
          return '<button class="btn ghost" data-viblv="' + vv[0] + '" style="padding:5px 8px;font-size:11px;margin:0;'
            + (onv ? 'border-color:#c8a24e;color:#c8a24e' : 'opacity:.55') + '">' + vv[1] + '</button>';
        }).join('')
      + '</div></div>'
    + '<div class="toggle-row"><div class="info"><h4>' + (EN?'Movement Keys':'移动键') + '</h4><p>'
      + (EN ? ('Current: ' + kmName) : ('当前：' + kmName + '（按键冲突时换一套）')) + '</p></div>'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px" data-keys="1">' + (EN?'Switch':'切换') + '</button></div>'
    + '</details>';

  var setResetRow = '<div class="toggle-row" style="margin-top:6px"><div class="info"><h4>'
    + (EN ? 'Restore defaults' : '恢复默认设置') + '</h4><p>'
    + (EN ? 'Reset switches, sensitivity and volumes (progress kept)' : '画质/音效/手感开关全部回到出厂值，战绩与基地保留')
    + '</p></div><button class="btn ghost" data-set-reset="1" style="margin:0;padding:8px 12px;font-size:12px">'
    + (EN ? 'Reset' : '恢复') + '</button></div>';
  var safeRow = SAFEQ.lv
    ? '<div class="toggle-row" style="margin-top:6px"><div class="info"><h4>'
      + (EN ? ('Safe Mode L' + SAFEQ.lv) : ('安全模式 L' + SAFEQ.lv)) + '</h4><p>'
      + (EN ? 'Previous run ended abnormally; DPR, particles and enemy cap are reduced. Clean runs restore it.'
            : '上次异常退出，已自动降低分辨率、粒子与敌人上限；连续正常结算会自动恢复。')
      + '</p></div><button class="btn ghost" data-safe-reset="1" style="margin:0;padding:8px 12px;font-size:12px">'
      + (EN ? 'Turn off' : '关闭') + '</button></div>'
    : '';
  var gOther = '<details class="setgrp" data-gk="other"' + dop('other') + '><summary>' + (EN?'Others':'其他') + '</summary>'
    + safeRow
    + setResetRow
    + rowSwitch('autoPause', EN?'Auto Pause':'自动暂停',
        EN ? 'Pause when the window loses focus or goes background' : '切到别的窗口或切后台时自动暂停',
        S.set.autoPause !== false)
    + '<div class="save-row"><div class="info"><h4>' + (EN?'Save Data':'存档转移') + '</h4><p>'
      + (EN ? 'Export text or file to another device to keep progress' : '可导出文本或文件，换设备或清缓存后原地恢复') + '</p></div>'
      + '<div class="save-btns">'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px" data-save-exp="1">' + (EN?'Copy':'复制文本') + '</button>'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px" data-save-expfile="1">' + (EN?'Export':'导出文件') + '</button>'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px" data-save-imp="1">' + (EN?'Paste':'粘贴导入') + '</button>'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px" data-save-impfile="1">' + (EN?'Import':'导入文件') + '</button>'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px;opacity:.75" data-save-ach="1">' + (EN?'Merge':'合并成就') + '</button>'
      + '<button class="btn ghost" style="padding:6px 10px;font-size:12px;opacity:.75" data-save-wipe="1">' + (EN?'Clear':'清除') + '</button>'
      + '</div></div>'
    + langRow + '</details>';

  /* 性能面板：开关在"画面"组里，读数固定在设置页最底部 */
  var qRow = (AUTOQ && AUTOQ.lv > 0)
    ? ('<div class="toggle-row" style="margin-top:6px"><div class="info"><h4>'
      + (EN ? 'Auto quality' : '自动降档') + ' · L' + AUTOQ.lv + '</h4><p>'
      + (EN ? 'Frames dropped, render scale was lowered' : '检测到掉帧，渲染精度已自动下调') + '</p></div>'
      + '<button class="btn ghost" data-qreset="1" style="margin:0;padding:8px 12px;font-size:12px">'
      + (EN ? 'Reset' : '恢复满画质') + '</button></div>')
    : '';
  var fpsRow = S.set.perf ? ('<div id="setFpsLine" style="margin-top:10px;padding:8px 11px;border-radius:8px;'
    + 'background:rgba(0,0,0,.34);font-family:inherit;font-size:11.5px;line-height:1.7;color:#9db0a8;letter-spacing:.2px;'
    + 'word-break:break-all">FPS —</div>') : '';
  document.getElementById('setList').innerHTML = gView + qRow + gAudio + gOp + gOther + fpsRow;
  var sl0 = document.getElementById('setList');
  if (sl0 && !sl0._gk){
    sl0._gk = 1;
    /* toggle 不冒泡到普通监听，用捕获阶段接 */
    sl0.addEventListener('toggle', function(ev){
      var d0 = ev.target;
      if (!d0 || !d0.getAttribute || !d0.getAttribute('data-gk')) return;
      S.set.grpOpen = S.set.grpOpen || {};
      S.set.grpOpen[d0.getAttribute('data-gk')] = !!d0.open;
      saveNow();
    }, true);
  }
}
/* JS 侧耗时探针：性能面板要分清“卡在脚本”还是“卡在画布”。
   模块级计数器，比赛期间 G 可能还没建立；两个 PNow 每帧只多花几十纳秒 */
var JSM = {u:0, d:0, peak:0};
(function(){
  var _u = update, _d = draw;
  update = function(dt9){
    var t0 = PNow(), r0 = _u(dt9), e0 = PNow()-t0;
    JSM.u = JSM.u*0.85 + e0*0.15;
    if (e0 > JSM.peak) JSM.peak = e0;
    return r0;
  };
  draw = function(){
    var t0 = PNow(); _d(); var e0 = PNow()-t0;
    JSM.d = JSM.d*0.85 + e0*0.15;
    if (e0 > JSM.peak) JSM.peak = e0;
  };
})();

setInterval(function(){
  var el = document.getElementById('setFpsLine');
  if (!el || !el.offsetParent) return;
  var q = AUTOQ && AUTOQ.lv > 0 ? ('自动降档 L' + AUTOQ.lv) : '满档';
  /* 这一行是 setInterval 直接写 textContent 的：它的频率比 MutationObserver 的批量回调还快，
     英文模式下一直显示中文。这里按语言自己拼，别再指望 DOM 翻译兜底 */
  var E1 = !!EN_LANG;
  var qE = AUTOQ && AUTOQ.lv > 0 ? ('Auto L' + AUTOQ.lv) : 'full';
  if (S.set.perf){
    var cv0 = document.querySelector('canvas');
    var mag = cv0 ? (cv0.width / Math.max(1, (window.innerWidth || 1))) : 1;
    el.textContent = 'FPS ' + Math.round(G && G.fps ? G.fps : 0)
      + (E1 ? ' · parts ' : ' · 粒子 ') + (G && G.parts ? G.parts.length : 0)
      + (E1 ? ' · foes ' : ' · 敌人 ') + (G && G.enemies ? G.enemies.length : 0)
      + (E1 ? ' · bullets ' : ' · 弹幕 ') + (G && G.ebullets ? G.ebullets.length : 0)
      + (E1 ? ' · sprites ' : ' · 精灵 ') + _sprC.size + '/96' + (E1 ? ' · draws ' : ' · 绘制 ') + _diN
      + (E1 ? ' · cache ' : ' · 缓存 ') + sprMem()
      + (cv0 ? (' · ' + (E1 ? 'canvas ' : '画布 ') + cv0.width + '×' + cv0.height + (E1 ? ' · scale ' : ' · 倍率 ') + mag.toFixed(2)) : '')
      + (' · JS ' + (JSM.u+JSM.d).toFixed(1) + 'ms' + (E1 ? '(peak ' : '(峰 ') + JSM.peak.toFixed(1) + ')'
          + (E1 ? ' · bound by ' + ((JSM.u + JSM.d) > 8 ? 'script' : 'raster') : ' · 瓶颈 ' + ((JSM.u + JSM.d) > 8 ? '脚本' : '绘制')))
      + ' · ' + (E1 ? qE : q) + (G && G.slowNote ? (' · ' + G.slowNote) : '');
  } else {
    el.textContent = 'FPS ' + Math.round(G && G.fps ? G.fps : 0) + (E1 ? ' · quality ' : ' · 画质 ') + (E1 ? qE : q);
  }
}, 700);

/* --- 升级卡 --- */
var pendingPicks = [];

/* 同系共鸣的说明写的是"质变只需 2 张"，但旧实现只降了同系质变计数，
   进化（evo）门槛一直硬用 req=3，文案与玩法不一致。这里按共鸣系别把进化门槛降到 2 级。 */
function evoNeed(ev){
  var base = (ev && ev.req) || 3;
  var rs = resoSchools();
  if (!rs.length) return base;
  for (var i=0;i<ev.need.length;i++){
    var sc = SCHOOL_OF[ev.need[i]];
    if (sc && rs.indexOf(sc) >= 0) return Math.max(2, base - 1);
  }
  return base;
}
function evoReady(ev){
  if (G.evoDone[ev.id]) return false;
  var needLv = evoNeed(ev);
  for (var i=0;i<ev.need.length;i++){
    if ((G.stacks[ev.need[i]] || 0) < needLv) return false;
  }
  return true;
}

function resoSchools(){
  var out = [];
  for (var i=0;i<G.mods.length;i++) if (G.mods[i].id === 'reso') out.push(G.mods[i].st.school);
  return out;
}

function schoolNeed(key){
  var hit = 0, list = resoSchools();
  for (var i=0;i<list.length;i++) if (list[i] === key) hit++;
  if (!hit) return SCHOOLS[key].need;
  return Math.max(1, SCHOOLS[key].need - hit);
}

function readyEvos(){
  var out = [];
  for (var k=0;k<EVO.length;k++) if (evoReady(EVO[k])) out.push({kind:'evo', def:EVO[k]});
  return out;
}

function upgPool(noLock){
  var p = G.player, pool = [];
  for (var i=0;i<UPG.length;i++){
    var u = UPG[i], lv = G.stacks[u.id] || 0;
    if (u.max > 0 && lv >= u.max) continue;
    /* 冲击/灼烧还能从商店直接买等级；实际等级到上限时也不能再从卡池发同一张 */
    if ((u.id === 'shock' || u.id === 'aura') && (p[u.id] || 0) >= u.max) continue;
    /* 穿甲弹商店也能买到 8 层；卡池最多 5 层，两者叠加不能超过商店写死的总上限 8 */
    if (u.id === 'pierce' && (p.pierce || 0) >= 8) continue;
    /* 幸运护符商店也能买到 4 层；实际概率到 0.24 后卡池不能再发 */
    if (u.id === 'luck' && (p.luck || 0) >= u.max * 0.06 - 1e-9) continue;
    if (!noLock && S.set.lockUpg && S.set.lockUpg[u.id]) continue;
    if (u.id === 'heal' && p.hp >= p.hpMax*0.98) continue;
    /* 稀有卡不早期出现：池子脏会挤掉基础强化，前 8 波也很难吃下代价 */
    if (u.rare && (G.wave < 8 || p.level < 12)) continue;
    pool.push({kind:'upg', def:u});
  }
  return pool;
}

function showUpgrade(){
  /* 走统一的 buildPicks：普通升级也要吃「同系共鸣」的权重翻倍与同系保底，
     以前这里自己写了一套无权重抽取，只有重抽才生效，异变等于半个摆设 */
  var picks = buildPicks();
  if (!picks.length && S.set.lockUpg){
    /* 玩家把常用强化全锁了不等于"强化已全满"：忽略锁定再抽一遍，
       否则每次升级都按全满处理，白送 35% 血 + 20 金币，可以故意锁满无限刷 */
    picks = buildPicks(null, true);
  }
  if (!picks.length){
    /* 真正全满：安静跳过，不发奖励（否则等于把升级变成回血提款机） */
    return false;
  }

  /* 每级固定 2 次，加上商店「战术重抽」买到的累计次数——
     原来直接写 2，等于把花钱买的次数在下一级悄悄没收 */
  G.rerolls = 2 + (G.rerollExtra || 0);
  G.state = 'levelup';
  JOY.active = false; JOY.dx = 0; JOY.dy = 0;
  sfx('level');
  /* 发牌瞬间落档：否则刷新时 checkpoint 还写着 needPick=false，三选一直接丢。
     先把 pendingPicks 写好，续局才能恢复同一组卡而不是免费重抽。 */
  pendingPicks = picks;
  try{ saveCheckpoint(); }catch(e){}
  renderPicks(picks);
  showScreen('scrLevel');
  return true;
}

/* 生成一批强化卡（重抽复用） */
function buildPicks(avoidNames, noLock){
  var pool = upgPool(noLock);
  var rl = resoSchools();
  /* 先把命中的卡收集到临时数组再追加：
     原来边遍历边 push，pool.length 会随着 push 一起变长，条件永远成立 → 重抽时死循环卡死 */
  for (var ri=0; ri<rl.length; ri++){
    var sz = [];
    for (var rp=0; rp<pool.length; rp++) if (pool[rp].def.school === rl[ri]) sz.push(pool[rp]);
    for (var rz=0; rz<sz.length; rz++) pool.push(sz[rz]);
  }
  var evos = readyEvos();
  var picks = [];
  if (evos.length) picks.push(evos[Math.floor(Math.random()*evos.length)]);
  if (rl.length && picks.length){
    var hasSchool = false;
    for (var hs=0; hs<picks.length; hs++) if (rl.indexOf(picks[hs].def.school) >= 0) hasSchool = true;
    if (!hasSchool){
      var schoolPick = null;
      for (var rs=0; rs<pool.length; rs++){
        var cit = pool[rs];
        if (rl.indexOf(cit.def.school) < 0) continue;
        var dupSchool = false;
        for (var ds=0; ds<picks.length; ds++) if (picks[ds].def.id === cit.def.id){ dupSchool = true; break; }
        if (!dupSchool){ schoolPick = cit; break; }
      }
      /* 同系保底不能顶掉进化：原来直接替换最后一张，进化+共鸣时会把进化卡吃掉。
         有空位就追加，满 3 张才找一个非进化位替换。 */
      if (schoolPick){
        if (picks.length < 3) picks.push(schoolPick);
        else {
          for (var rp2=0; rp2<picks.length; rp2++){
            if (picks[rp2].kind !== 'evo'){ picks[rp2] = schoolPick; break; }
          }
        }
      }
    }
  }
  var copy = pool.slice(), guard = 0;
  while (picks.length < 3 && copy.length && guard++ < 200){
    var idx = Math.floor(Math.random()*copy.length);
    var item = copy[idx];
    /* 同系权重会把同一张卡在池里重复追加；抽卡必须按 id 去重，
       否则一次三选一可能给出两张同名卡，选两次等于白拿一级。 */
    var dupPick = false;
    for (var dp=0; dp<picks.length; dp++) if (picks[dp].def.id === item.def.id){ dupPick = true; break; }
    if (dupPick){ copy.splice(idx,1); continue; }
    if (avoidNames && avoidNames.indexOf(item.def.name) >= 0 && copy.length > 3){ copy.splice(idx,1); continue; }
    copy.splice(idx,1);
    picks.push(item);
  }
  return picks;
}

function pickScore(pk){
  var sc = 0;
  if (pk.kind === 'evo') return 999;
  for (var e2=0; e2<EVO.length; e2++){
    if (EVO[e2].need.indexOf(pk.def.id) >= 0 && !G.evoDone[EVO[e2].id]){
      var mxgap = 0;
      for (var n2=0; n2<EVO[e2].need.length; n2++) mxgap = Math.max(mxgap, evoNeed(EVO[e2]) - (G.stacks[EVO[e2].need[n2]] || 0));
      sc = Math.max(sc, 80 - mxgap*15);
    }
  }
  if (pk.def.school){
    var need2 = schoolNeed(pk.def.school);
    sc = Math.max(sc, 50 + (G.school[pk.def.school] || 0) / need2 * 30);
  }
  sc += (G.stacks[pk.def.id] || 0) * 2;
  return sc;
}

/* 推荐标签的一句话说清理由 */
function pickReason(pk){
  if (!pk || pk.kind === 'evo') return EN_LANG ? 'Evolve now' : '直接进化';
  var bestGap = 99;
  for (var e3=0; e3<EVO.length; e3++){
    var evd3 = EVO[e3];
    if (evd3.need.indexOf(pk.def.id) < 0 || G.evoDone[evd3.id]) continue;
    var mx = 0;
    for (var n3=0; n3<evd3.need.length; n3++){
      mx = Math.max(mx, evoNeed(evd3) - (G.stacks[evd3.need[n3]] || 0));
    }
    if (mx < bestGap){ bestGap = mx; }
  }
  if (bestGap <= 0) return EN_LANG ? 'Evolve ready' : '可进化';
  if (bestGap <= 1) return EN_LANG ? 'Evolve · 1 lv left' : '进化差1级';
  if (bestGap <= 2) return EN_LANG ? ('Evolve · ' + bestGap + ' lv left') : ('进化差' + bestGap + '级');
  if (pk.def.school) return EN_LANG ? 'School sync' : '同系质变';
  return EN_LANG ? 'Fill the gap' : '补短板';
}

function renderPicks(picks){
  pendingPicks = picks;
  var bestIdx = 0, bestSc = -1;
  for (var bj=0; bj<picks.length; bj++){ var scj = pickScore(picks[bj]); if (scj > bestSc){ bestSc = scj; bestIdx = bj; } }
  var recTxt = pickReason(picks[bestIdx]);
  var html = '';
  for (var c=0;c<picks.length;c++){
    var pk = picks[c], def = pk.def;
    var isEvo = pk.kind === 'evo';
    var gl = isEvo ? '进' : (def.school === 'blast' ? '爆' : (def.school === 'field' ? '域' : (def.school === 'ball' ? '弹' : '装')));
    /* 无学派的功能卡不再套弹道系青色边框：那会让护甲/治疗看起来像弹道强化 */
    var schCls = (isEvo || !def.school) ? '' : (' school-' + def.school);
    var stackTxt;
    if (isEvo){
      var pair = [];
      for (var q=0;q<def.need.length;q++){
        for (var qq=0;qq<UPG.length;qq++) if (UPG[qq].id === def.need[q]) pair.push(UPG[qq].name);
      }
      stackTxt = EN_LANG ? 'Evolve · Fusion' : '进化 · 合成';
    } else {
      var sch = def.school && SCHOOLS[def.school];
      stackTxt = (EN_LANG ? (sch ? 'Sync ' : 'Upg ') : (sch ? '质变 ' : '强化 ')) + ((G.stacks[def.id]||0)+1) + (def.max ? ('/' + def.max) : '')
        + (sch ? ('<br>' + sch.name + (EN_LANG ? ' · ' : '系 ') + Math.min(schoolNeed(def.school), (G.school[def.school]||0)+1) + '/' + schoolNeed(def.school)) : '');
      for (var ev=0; ev<EVO.length; ev++){
        var evd = EVO[ev];
        if (evd.need.indexOf(def.id) < 0 || G.evoDone[evd.id]) continue;
        var gaps = [];
        for (var ni=0; ni<evd.need.length; ni++){
          var need = evd.need[ni];
          var gn = evoNeed(evd) - (G.stacks[need] || 0);
          if (gn > 0){
            var nm = need;
            for (var nu=0; nu<UPG.length; nu++) if (UPG[nu].id === need) nm = UPG[nu].name;
            gaps.push({ nm: nm, g: gn });
          }
        }
        if (gaps.length){
          stackTxt += '<span class="evoHint"><b>' + (EN_LANG ? ('Evolve: ' + evd.name) : ('进化「' + evd.name + '」')) + '</b>';
          for (var gi=0; gi<gaps.length; gi++){
            stackTxt += '<span class="evoLine"><em>' + gaps[gi].nm + '</em><s>' + (EN_LANG ? (gaps[gi].g + ' lv left') : ('差' + gaps[gi].g + '级')) + '</s></span>';
          }
          stackTxt += '</span>';
        }
      }
    }
    html += '<button class="card' + (isEvo ? ' evo' : '') + (def.rare ? ' rare' : '') + schCls + '" data-i="' + c + '">'
      + '<span class="idx">' + (c+1) + '</span>'
      + '<span class="glyph">' + gl + '</span>'
      + (c === bestIdx ? '<span class="rec">' + (EN_LANG ? 'TOP' : '推荐') + '</span>' : '')
      + '<div class="stack">' + stackTxt + '</div>'
      + '<h3>' + (def.rare ? '<span class="rTag">' + (EN_LANG ? 'RARE' : '稀有') + '</span>' : '') + def.name + (c === bestIdx ? ' <span class="recTag">' + recTxt + '</span>' : '') + '</h3>'
      + '<p>' + def.desc + '</p>'
      + '</button>';
  }
  document.getElementById('cards').innerHTML = html;
  var chip = document.getElementById('lockChip');
  if (chip){
    var lkNames = [], lkMap = S.set.lockUpg || {};
    for (var li=0; li<UPG.length; li++) if (lkMap[UPG[li].id]) lkNames.push(UPG[li].name);
    chip.textContent = lkNames.length
      ? (EN_LANG ? (lkNames.length + ' locked · ' + lkNames.slice(0,2).join(' / ') + (lkNames.length > 2 ? ' …' : '') + ' (tap to edit)')
                 : ('已锁 ' + lkNames.length + ' 张 · ' + lkNames.slice(0,2).join(' / ') + (lkNames.length > 2 ? ' …' : '') + '（点此调整）'))
      : (EN_LANG ? 'No locks · tap to exclude some cards' : '未锁定技能 · 点此挑几张不再出现');
  }
  var rbtn = document.getElementById('btnReroll');
  /* 390 宽就换行了：原来"重抽强化 · 快捷键 4（剩 2 次）"太长，压成"重抽(键4) · 剩2" */
  rbtn.textContent = EN_LANG ? ('Reroll (key 4) · ' + G.rerolls + ' left') : ('重抽(键4) · 剩 ' + G.rerolls);
  rbtn.disabled = G.rerolls <= 0;
  var sbtn = document.getElementById('btnSkipPick');
  if (sbtn) sbtn.textContent = EN_LANG ? ('Skip · +' + skipCoins() + ' Gold') : ('跳过 · +' + skipCoins() + ' 金币');
}

/* 跳过补偿随波次涨：早期少跳，后期卡池脏了跳一次不亏 */
function skipCoins(){
  return 6 + Math.min(14, Math.floor(((G && G.wave) || 1) / 3) * 2);
}

/* 跳过本次三选一，换金币 */
function skipPicks(){
  if (G.state !== 'levelup') return;
  var c = skipCoins();
  coinAdd(c);
  pendingPicks = [];
  G.state = 'playing';
  showScreen(null);
  toast(EN_LANG ? ('Upgrade skipped · +' + c + ' Gold') : ('跳过强化 · +' + c + ' 金币'));
  sfx('coin');
  /* 跳过只发金币、不结算溢出经验：exp 已经超过 expNext 时要立刻续升级链，
     否则经验挂账，要等下一颗晶体才连升，等于跳过就吞掉一级 */
  if (G.player.exp >= G.player.expNext) addExp(0);
  try{ saveCheckpoint(); }catch(e){}   /* 跳过的金币和跳级进度立刻落档 */
}

function rerollPicks(){  if (G.state !== 'levelup' || G.rerolls <= 0) return;
  var names = [];
  for (var i=0;i<pendingPicks.length;i++) names.push(pendingPicks[i].def.name);
  var picks = buildPicks(names);
  /* 和 showUpgrade 同口径：常用强化被玩家全锁住时不能把重抽直接吞掉，
     否则按重抽没反应；忽略锁定再抽一遍，真正全满才停 */
  if (!picks.length && S.set.lockUpg) picks = buildPicks(names, true);
  if (!picks.length){
    toast(EN_LANG ? 'No upgrades left to reroll' : '没有可重抽的强化');
    return;
  }
  G.rerolls--;
  /* 重抽后的三张卡必须同步写回 pendingPicks：原来只 render 了新卡，
     saveCheckpoint 仍存旧的一组；刷新页面会回到重抽前的卡，重抽次数却已经扣掉。 */
  pendingPicks = picks;
  sfx('coin');
  renderPicks(picks);
  /* 重抽次数是有限资源：刷新页面不能把次数回滚。 */
  try{ saveCheckpoint(); }catch(e){}
}

function chooseUpgrade(i){
  if (G.state !== 'levelup') return;
  var pk = pendingPicks[i];
  if (!pk) return;
  if (!S.pickStats) S.pickStats = {};
  var pkId = pk.kind === 'evo' ? ('evo:' + pk.def.id) : pk.def.id;
  /* 图鉴的「选取次数/是否解锁」应按主线算：练习场和每日挑战不该往统计里灌水 */
  if (!G.practice && !G.daily) S.pickStats[pkId] = (S.pickStats[pkId] || 0) + 1;
  if (pk.kind === 'evo'){
    G.evoDone[pk.def.id] = true;
    pk.def.apply(G.player);
    /* 进化也能叠穿透/范围倍率：商店买到上限后再进化时夹回总上限，避免越过 8 层/8 倍 */
    if (pk.def.id === 'evo_b') G.player.pierce = Math.min(8, G.player.pierce);
    G.player.shockR = Math.max(0.5, Math.min(8, Number(G.player.shockR) || 1));
    G.player.auraR = Math.max(0.5, Math.min(8, Number(G.player.auraR) || 1));
    toast(EN_LANG ? ('Evolve · ' + (enName('evo', pk.def.id) || pk.def.name)) : ('进化：' + pk.def.name));
  } else {
    G.stacks[pk.def.id] = (G.stacks[pk.def.id] || 0) + 1;
    /* 续局快照/手改档里的卡可能已经超过该卡自己的 max：先按 max 夹紧，避免层数
       越过上限、提前满足进化条件；正常发牌路径 upgPool 已经挡过一次 */
    if (pk.def.max > 0 && G.stacks[pk.def.id] > pk.def.max) G.stacks[pk.def.id] = pk.def.max;
    pk.def.apply(G.player);
    if (pk.def.id === 'shock') G.player.shock = Math.min(4, G.player.shock);
    if (pk.def.id === 'aura')  G.player.aura  = Math.min(4, G.player.aura);
    if (pk.def.id === 'pierce') G.player.pierce = Math.min(8, G.player.pierce);
    if (pk.def.id === 'luck') G.player.luck = Math.min(0.24, G.player.luck);
    G.player.shockR = Math.max(0.5, Math.min(8, Number(G.player.shockR) || 1));
    G.player.auraR = Math.max(0.5, Math.min(8, Number(G.player.auraR) || 1));
    var schKey = pk.def.school;
    if (schKey){
      G.school[schKey] = (G.school[schKey] || 0) + 1;
      var sd = SCHOOLS[schKey];
      if (G.school[schKey] >= schoolNeed(schKey) && !G.schoolDone[schKey]){
        G.schoolDone[schKey] = true;
        sd.apply(G.player);
        G.player.shockR = Math.max(0.5, Math.min(8, Number(G.player.shockR) || 1));
        G.player.auraR = Math.max(0.5, Math.min(8, Number(G.player.auraR) || 1));
        toast(EN_LANG ? ('School · ' + sd.title + ': ' + sd.desc) : ('质变 · ' + sd.title + '：' + sd.desc));
        G.shake = Math.max(G.shake, 10);
        sfx('coin');
      }
    }
  }
  /* 进化条件刚凑齐时提示一次：很多玩家不知道"两张卡各 3 级"才是进化门槛 */
  try {
    G.evoHinted = G.evoHinted || {};
    for (var evh=0; evh<EVO.length; evh++){
      var eh = EVO[evh];
      if (G.evoDone[eh.id] || G.evoHinted[eh.id]) continue;
      var ok = true;
      for (var en=0; en<eh.need.length; en++){
        if ((G.stacks[eh.need[en]] || 0) < evoNeed(eh)){ ok = false; break; }
      }
      if (ok){
        G.evoHinted[eh.id] = true;
        hint(EN_LANG ? ('Evolution ready: ' + (enName('evo', eh.id) || eh.name) + ' — it will show up in the next pick')
                     : ('进化已就绪：' + eh.name + '，下次升级选项里一定会出现'), 4600);
        sfx('coin');
      }
    }
  } catch(e){}
  sfx('ui');
  pendingPicks = [];
  G.state = 'playing';
  showScreen(null);
  /* 一颗大晶体一次跨两级时，原来只发一次三选一，剩下的经验挂在身上要等下一颗晶体；
     这里当场把溢出经验继续结算（升级 → 继续发牌），跳级不再被拖慢 */
  if (G.player && G.player.level < LEVEL_CAP && G.player.exp >= G.player.expNext){
    try{ addExp(0); }catch(e){}
  }
  /* 选择的强化/进化已经生效；立刻落档，避免刷新后卡牌和层数回滚。 */
  try{ saveCheckpoint(); }catch(e){}
}

/* --- 结算 --- */
function checkAch(quiet){
  var got = [], pay = 0;
  for (var i=0;i<ACH.length;i++){
    var a = ACH[i];
    if (!S.ach[a.id] && a.check(S)){ S.ach[a.id] = true; got.push(a.name); }
  }
  /* 奖励只发一次：老档已点亮但没领过的成就这轮补发；新解锁的同一轮领 */
  if (!S.achPaid || typeof S.achPaid !== 'object') S.achPaid = {};
  for (var j=0;j<ACH.length;j++){
    var b = ACH[j];
    if (S.ach[b.id] && !S.achPaid[b.id]){
      S.achPaid[b.id] = true;
      if (b.reward){ S.core = (S.core || 0) + b.reward; S.coreEarned = (S.coreEarned || 0) + b.reward; pay += b.reward; }
    }
  }
  if (pay) { try { saveNow(); } catch(e){} }
  if (!got.length) return [got, pay];
  if (!quiet){
    /* 一次解锁好几个不刷屏，合并成一条 */
    toast((EN_LANG ? 'Achievement · ' : '成就达成 · ')
      + (got.length > 2 ? (got.slice(0,2).join(' / ') + (EN_LANG ? (' +' + (got.length-2) + ' more') : (' 等 ' + got.length + ' 项'))) : got.join(' / '))
      + (pay ? (EN_LANG ? (' · +' + pay + ' Cores') : (' · +' + pay + ' 星核')) : ''));
    try { sfx('level'); } catch(e){}
  }
  return [got, pay];
}

function settleRun(){
  if (G.practice){
    /* 练习场早退不清上一次的结算数字：over 页会直接显示上一局的星核与四项饼图 */
    G.settled = true; G.lastCore = 0; G.hellBonus = 0; G.coreParts = null;
    /* 成就行同理：不重置的话，练习局结算页会挂着上一局主线刚拿到的成就 */
    G.achNew = null; G.achPay = 0;
    return 0;
  }
  if (G.settled) return G.lastCore || 0;
  G.settled = true;
  /* 战史只在下一波 waveStart 时补记上一波，玩家死在当前波时这一波永远不会入 hist：
     结算页的每波 DPS、平均 DPS 和“哪波开始崩盘”都会漏掉真正致命的最后一波。
     这里在结算前按本波已进行的实际秒数补一条；复活时会随 settleSnap 一起撤回。 */
  if (G.waveT > 0.5 && (G.wdmg || G.wtaken || ((G.kills || 0) - (G.wk0 || 0)) > 0)){
    var _lastH = (G.hist && G.hist.length) ? G.hist[G.hist.length - 1] : null;
    if (!_lastH || _lastH.w !== G.wave){
      var _hMods = (G.mods || []).map(function(m){ return m.name; });
      G.hist = G.hist || [];
      G.hist.push({
        w: Math.max(1, Math.floor(G.wave || 1)),
        dps: Math.round((G.wdmg || 0) / Math.max(1, Math.min(G.waveLen || CFG.waveLen, G.waveT))),
        t: Math.round(G.wtaken || 0),
        k: Math.max(0, (G.kills || 0) - (G.wk0 || 0)),
        mods: _hMods
      });
      if (G.hist.length > 24) G.hist.shift();
    }
  }
  var p = G.player;
  var coreMul = (G.diff.reward || 1) * (p.coreGain || 1);
  var coreParts = {
    k: Math.floor((G.kills || 0) * 1.2 * coreMul),
    w: Math.floor((G.wave || 0) * 40 * coreMul),
    t: Math.floor((G.time || 0) * 1.0 * coreMul),
    b: (G.coresBonus || 0) + (G.comboCores || 0)
  };
  var core = coreParts.k + coreParts.w + coreParts.t + coreParts.b;
  /* 地狱档本周目首通奖励 */
  var cyc0 = S.set.cycle || 1;
  G.hellBonus = 0;
  /* 每日挑战是固定种子的独立榜：不能顺手把主线本周目的地狱首通标记花掉/记走 */
  if (!G.daily && G.diff && G.diff.key === 'inferno' && G.wave >= 10 && (S.set.hellClear || 0) < cyc0){
    S.set.hellClear = cyc0;
    G.hellBonus = 300 + 150 * (cyc0 - 1);
    core += G.hellBonus;
    coreParts.h = G.hellBonus;
    coreParts.b = (coreParts.b || 0) + G.hellBonus;
  }
  /* 每日挑战是固定种子：同一套路线重打一遍就能再拿一次星核，等于无限刷。
     当天只结算首通的收益，重打只更新最佳波次，不再进账 */
  if (G.daily && S.daily && S.daily.date === G.dailyKey && S.daily.corePaid){
    core = 0; G.hellBonus = 0;
    coreParts = {k:0, w:0, t:0, b:0};
  }
  G.coreParts = coreParts;
  G.lastCore = core;
  S.core += core;
  S.coreEarned = (S.coreEarned || 0) + core;
  if (!Array.isArray(S.runs)) S.runs = [];
  var tk0 = todayKey();
  if (!S.today || S.today.d !== tk0) S.today = {d:tk0, wave:0, kills:0, runs:0};
  /* 与 stats.runs/战绩列表同口径：每日挑战是独立榜，不混进「今日」统计 */
  if (!G.daily){
    S.today.runs = (S.today.runs || 0) + 1;
    if (G.wave > (S.today.wave || 0)){ S.today.wave = G.wave; S.today.kills = G.kills || 0; }
    else if (G.wave === S.today.wave) S.today.kills = Math.max(S.today.kills || 0, G.kills || 0);
  }
  /* 每日局不写主线战绩，拿 S.runs[0] 就是拿主线上一局做对比，趋势箭头会乱指 */
  G.prevRun = (!G.daily && S.runs && S.runs[0]) || null;   /* 归档前先留一份，结算页要跟上一局比 */
  if (!G.daily) S.runs.unshift({w:G.wave, lv:p.level, k:G.kills, t:Math.floor(G.time), d:(G.diff && G.diff.name) || '普通',
                  dk:((G.diff && G.diff.key) || 'normal'),
                  cy:(G.cycle||1), mu:(G.mods? G.mods.length : 0),
                  c:(G.deathCause || '—'), core:core, ts:Date.now()});
  var _cap3 = S.runsCap;
  if (typeof _cap3 !== 'number' || !isFinite(_cap3) || _cap3 < 5 || _cap3 > 60) _cap3 = 30;
  _cap3 = Math.floor(_cap3);
  S.runsCap = _cap3;
  if (S.runs.length > _cap3) S.runs.length = _cap3;
  /* 每日挑战是同一起点的独立榜：不准写主线的最佳波次/分难度纪录/战绩列表，
     否则玩一局每日就能把"普通难度最佳 20 波"顶上去 */
  if (!G.daily){
    for (var mbi=0; mbi<G.mods.length; mbi++){
      var mid2 = G.mods[mbi].id;
      S.modBest[mid2] = Math.max(S.modBest[mid2] || 0, G.wave);
    }
    if (G.charUsed){
      S.charBest = S.charBest || {};
      S.charBest[G.charUsed] = Math.max(S.charBest[G.charUsed] || 0, G.wave);
    }
    S.cycBest = S.cycBest || {};
    S.cycBest[(G.cycle || 1)] = Math.max(S.cycBest[(G.cycle || 1)] || 0, G.wave);
    S.stats.runs++;
    S.stats.kills += G.kills;
    S.checkpoint = null;
  } else {
    /* 每日挑战不进最佳波次，但击杀按“当日最高击杀”的增量计入长期成就：
       同一日期反复重开不能把 G.kills 一遍遍累加，否则 3000 击杀可以无限刷。 */
    if (!S.daily || S.daily.date !== G.dailyKey) S.daily = {date:G.dailyKey, best:0, corePaid:false, ran:false, kills:0};
    /* 局数同理：只玩每日的玩家「十局老兵」永远空着。固定种子能无限重开，
       所以同一日期只计一局，既算完成过一局，又不能拿来刷局数 */
    /* 只算首局又会让首局低的玩家永远吃亏，所以按历史最高击杀的增量补。 */
    var _dkPrev = (typeof S.daily.kills === 'number' && isFinite(S.daily.kills) && S.daily.kills >= 0) ? Math.floor(S.daily.kills) : 0;
    var _dkAdd = Math.max(0, (G.kills || 0) - _dkPrev);
    if (_dkAdd > 0) S.stats.kills += _dkAdd;
    S.daily.kills = Math.max(_dkPrev, G.kills || 0);
    if (!S.daily.ran){ S.stats.runs++; S.daily.ran = true; }
  }
  try { sessionStorage.removeItem('gz_live'); } catch(e){}
  if (!G.daily && G.wave >= 50){
    /* 与 loadSave 的 max 1000 对齐：1000 周目再 +1 会被下次启动悄悄夹回 1000，
       玩家会以为“打完 50 波却没进下一周目”。
       已经到 1000 时不能再把 cycleUp 设成 1000，否则结算页会误报“已解锁第 1000 周目”。 */
    var _cycNow = (typeof S.set.cycle === 'number' && isFinite(S.set.cycle)) ? Math.floor(S.set.cycle) : 1;
    if (_cycNow < 1) _cycNow = 1;
    var _cycNext = Math.min(1000, _cycNow + 1);
    if (_cycNext > _cycNow){
      S.set.cycle = _cycNext;
      G.cycleUp = _cycNext;
    } else {
      S.set.cycle = _cycNow;
      G.cycleUp = 0;
    }
  }
  if (G.daily){
    if (!S.daily || S.daily.date !== G.dailyKey) S.daily = {date:G.dailyKey, best:0, corePaid:false, ran:true, kills:G.kills || 0};
    G.dailyPrevBest = S.daily.best || 0;   /* 结算页要用它做“每日榜”对比，不能被本局成绩顶掉 */
    if (G.wave > S.daily.best) S.daily.best = G.wave;
    /* 历史每日最佳按日期留一条，战绩页画近 7 日曲线 */
    S.dailyHist = Array.isArray(S.dailyHist) ? S.dailyHist : [];
    var _dhit = -1;
    for (var _dhi=0; _dhi<S.dailyHist.length; _dhi++){ if (S.dailyHist[_dhi] && S.dailyHist[_dhi].d === G.dailyKey){ _dhit = _dhi; break; } }
    if (_dhit >= 0){ S.dailyHist[_dhit].best = Math.max(S.dailyHist[_dhit].best || 0, G.wave); }
    else S.dailyHist.unshift({d:G.dailyKey, best:G.wave});
    _dhUndo = null;   /* 清空后已经有新记录，旧快照再恢复会把这次成绩抹掉 */
    if (S.dailyHist.length > 30) S.dailyHist.length = 30;
    /* 首通标记按“本日已结算”记，不按收益是否 > 0：0 分首通漏标会让重打继续被当成首通 */
    S.daily.corePaid = true;
  }
  /* 每日局与「今日战报」同口径不计数：固定种子可以无限重开，任务会被一键刷满 */
  var q = questToday();
  if (!G.daily){
    q.runs += 1;
    q.boss += (G.bossKills || 0);
    if (G.wave > q.best) q.best = G.wave;
  }
  for (var qi=0; qi<QUESTS.length; qi++){
    var qd = QUESTS[qi];
    if (!q.paid[qd.id] && questVal(qd.id) >= qd.goal){
      q.paid[qd.id] = true;
      S.core += 30;
      S.coreEarned = (S.coreEarned || 0) + 30;   /* 菜单「累计星核」漏算任务奖励 */
      core += 30;
      coreParts.b = (coreParts.b || 0) + 30;
    }
  }
  /* 任务奖励在 lastCore 定稿之后才发，结算页会显示得比饼图少 30×N */
  if (core !== G.lastCore) G.lastCore = core;
  /* 战绩条目在发奖之前就入队了：回填一次，别让战绩里的星核比结算页少 30×N */
  if (!G.daily && S.runs && S.runs[0] && S.runs[0].ts > Date.now() - 86400000) S.runs[0].core = core;
  if (!G.daily && G.wave > S.best.wave) S.best.wave = G.wave;
  /* 最高周目必须单独记：战绩只留最近 30 局，被截断后从 runs 里算就会倒退 */
  /* 第 50 波会先把 set.cycle 推到下一周目；bestCy 要跟解锁后的周目一致，
     否则结算页说“已解锁第 2 周目”，战绩页仍写“最高周目 1”。 */
  if (!G.daily) S.bestCy = Math.max(S.bestCy || 1, G.cycle || 1, (S.set && S.set.cycle) || 1);
  if (!G.daily && G.time > S.best.time) S.best.time = G.time;
  if (!G.daily && G.kills > S.best.kills) S.best.kills = G.kills;
  var _dpsSum = 0, _dpsN = 0;
  for (var _dj=0; _dj<(G.hist||[]).length; _dj++){ _dpsSum += (G.hist[_dj].dps || 0); _dpsN++; }
  var _avgDps = _dpsN ? Math.round(_dpsSum / _dpsN) : 0;
  if (!G.daily && _avgDps > (S.best.dps || 0)) S.best.dps = _avgDps;
  /* 分难度纪录：让每档都有自己的目标线。先记下结算前旧纪录，
     结算页才能算“本局是否真的破了纪录”（S.bestByDiff 随后会被本局成绩顶掉）。 */
  var dk = (G.diff && G.diff.key) || 'normal';
  if (!G.daily){
    S.bestByDiff = S.bestByDiff || {};
    G.prevBestByDiffWave = (S.bestByDiff[dk] && S.bestByDiff[dk].wave) || 0;
    var bdd = S.bestByDiff[dk] || {wave:0, kills:0};
    if (G.wave > bdd.wave) bdd.wave = G.wave;
    if (G.kills > bdd.kills) bdd.kills = G.kills;
    S.bestByDiff[dk] = bdd;
  }
  G.achNew = null; G.achPay = 0;
  var ar0 = null;
  try{ ar0 = checkAch(); }catch(e){}
  if (ar0 && ar0[0] && ar0[0].length){ G.achNew = ar0[0]; G.achPay = ar0[1] || 0; }
  saveNow(true);
  return core;
}

/* 结算四格趋势：与最近几局均值比，只给方向不啰嗦 */
function trendMark(id, cur, list, key){
  var el = document.getElementById(id);
  if (!el) return;
  var sum = 0, n = 0;
  for (var i=0;i<list.length;i++){
    var v = list[i][key];
    if (typeof v === 'number' && isFinite(v)){ sum += v; n++; }
  }
  if (n < 2){ el.textContent = ''; el.title = ''; return; }
  var avg = sum / n, d = cur - avg, pct = avg > 0 ? d / avg : 0;
  el.textContent = Math.abs(pct) < 0.06 ? '≈' : (d > 0 ? '▲' : '▼');
  el.style.color = Math.abs(pct) < 0.06 ? 'rgba(234,255,248,.42)' : (d > 0 ? '#7fb3a0' : '#e0796a');
  el.style.cursor = 'pointer';
  el.onclick = function(){ if (el.title) toast(el.title); };
  el.title = EN_LANG ? ('avg of last ' + n + ' runs ' + Math.round(avg) + '　this run ' + (pct > 0 ? '+' : '') + Math.round(pct*100) + '%')
                     : ('近 ' + n + ' 局均值 ' + Math.round(avg) + '　本局 ' + (pct > 0 ? '+' : '') + Math.round(pct*100) + '%');
}

function gameOver(){
  /* 同一帧可能被毒圈/碰撞/弹幕连续打穿：重复结算会覆盖 settleSnap，复活时就撤不回第一次的结算前状态 */
  if (G.state === 'over') return;
  G.state = 'over';
  releaseAwake();
  G.shake = 20;
  /* 死亡时通常还握着摇杆/按着方向键：结算页会盖住 canvas，松开手指的
     pointerup 可能收不到，复活后就带着旧方向自己跑。这里把输入状态清掉。 */
  JOY.active = false; JOY.dx = 0; JOY.dy = 0; JOY.tx = 0; JOY.ty = 0;
  keys = {};
  /* 死亡会中断连杀：计时器在 over 状态不再递减，如果复活时原样带回去，
     死亡瞬间冻结的 comboK / comboT 会变成复活后白送的伤害加成。最高连杀记录保留。 */
  G.comboK = 0;
  G.comboT = 0;
  G.comboBreak = 0;
  var p = G.player;

  /* 复活会让这一局继续打，但结算已经把战绩与星核落定；先存一份结算前快照，复活时整体撤回 */
  try{
    G.settleSnap = JSON.stringify({
      core:S.core, coreEarned:S.coreEarned, ach:S.ach, achPaid:S.achPaid, runs:S.runs, stats:S.stats, best:S.best,
      bestByDiff:S.bestByDiff, gradeByDiff:S.gradeByDiff, cycBest:S.cycBest, charBest:S.charBest,
      modBest:S.modBest, bossBook:S.bossBook, monKills:S.monKills, today:S.today, quests:S.quests,
      runsCap:S.runsCap, checkpoint:S.checkpoint, setCycle:(S.set && S.set.cycle), hellClear:(S.set && S.set.hellClear),
      /* settleRun 会把“死亡当波”补进 hist 用于结算图；复活继续打时这一条要撤回，
         否则同一波会留下一条按死亡时刻截断的假战史 */
      hist:G.hist,
      /* 这三项是结算里一起写的，漏了就变成"死了先记一笔评级/纪录，复活后还留着" */
      gradeBest:((S.set && S.set.gradeBest) || null), bestCy:(S.bestCy || 1), daily:S.daily, streak:S.streak,
      dailyHist:S.dailyHist
    });
  }catch(e){}
  var core = settleRun();
  try{ safeCleanRun(); }catch(e){}
  /* 死亡结算会改 S.core / 战绩 / S.checkpoint=null，但这里原来一次盘都不落：
     玩家在结算页直接关页或刷新，这一局的星核和纪录就白丢，旧续局点还会留在菜单里。 */
  try{ saveNow(true); }catch(e){}
  restoreRnd();
  G.deathMods = G.mods ? G.mods.map(function(m){ return modLocName(m.id, m.name); }) : [];

  document.getElementById('overKicker').textContent = EN_LANG
    ? ((G.practice ? 'Practice · no Cores or records'
      : ('This run　+' + fmt(core) + ' Cores' + (G.hellBonus ? (' (incl. Inferno first clear +' + fmt(G.hellBonus) + ')') : '')))
      + (G.bountyDone ? ('　· ' + G.bountyDone + ' bounty kills') : '')
      + (G.swordBlock ? ('　· ' + G.swordBlock + ' sword blocks') : '')
      + (G.deathMods && G.deathMods.length ? ('\nMutations · ' + G.deathMods.slice(0,5).join(' / ') + (G.deathMods.length > 5 ? (' +' + (G.deathMods.length - 5) + ' more') : '')) : ''))
    : ((G.practice ? '练习局 · 不结算星核与战绩'
      : ('本局结算　+' + fmt(core) + ' 星核' + (G.hellBonus ? ('（含地狱首通 +' + fmt(G.hellBonus) + '）') : '')))
      + (G.bountyDone ? ('　· 悬赏清除 ' + G.bountyDone + ' 只') : '')
      + (G.swordBlock ? ('　· 飞剑挡伤 ' + G.swordBlock + ' 次') : '')
      + (G.deathMods && G.deathMods.length ? ('\n异变 · ' + G.deathMods.slice(0,5).join(' / ') + (G.deathMods.length > 5 ? ' 等' + G.deathMods.length + ' 条' : '')) : ''));
  document.getElementById('overTitle').textContent = EN_LANG ? 'Overrun by the Horde' : '你被怪潮淹没了';
  /* 死因与建议节点必须复用：原来每死一次都新建一个建议段落，
     连死几局后结算页会堆满重复文字；死因不更新时还会残留上一局的死因 */
  var dc = document.getElementById('overCause');
  var adv = document.getElementById('overAdv');
  if (G.deathCause){
    if (!dc){
      dc = document.createElement('p');
      dc.id = 'overCause';
      dc.className = 'sub';
      dc.style.margin = '4px 0 0';
      var dv = document.getElementById('overDetail');
      dv.insertBefore(dc, dv.firstChild);
    }
    dc.textContent = (EN_LANG ? 'Cause · ' : '死因 · ') + (EN_LANG ? dcEN(G.deathCause) : dcZH(G.deathCause));
    if (!adv){
      adv = document.createElement('p');
      adv.id = 'overAdv';
      adv.className = 'sub';
      adv.style.margin = '2px 0 0';
      adv.style.fontSize = '12px';
    }
    adv.textContent = deathAdvice(G.deathCause || '');
    if (dc.nextSibling !== adv) dc.parentNode.insertBefore(adv, dc.nextSibling);
  } else {
    if (dc) dc.textContent = '';
    if (adv) adv.textContent = '';
  }
  if (G.cycleUp){
    document.getElementById('overTitle').textContent = EN_LANG
      ? ('Unlocked cycle ' + G.cycleUp)
      : ('已解锁第 ' + G.cycleUp + ' 周目');
  }
  document.getElementById('stTime').textContent = Math.floor(G.time);
  document.getElementById('stWave').textContent = G.wave;
  document.getElementById('stKill').textContent = fmt(G.kills);
  document.getElementById('stLv').textContent = p.level;
  /* 主线本局已 unshift 到 S.runs[0]；每日/练习不写 S.runs，不能也切掉第 1 条。
     v147：每日/练习也不该拿主线战绩做趋势基准——那是别的难度/别的模式，箭头会指反。 */
  var histT = (G.practice || G.daily) ? [] : (S.runs || []).slice(1, 6);
  trendMark('stTimeTr', Math.floor(G.time), histT, 't');
  trendMark('stWaveTr', G.wave, histT, 'w');
  trendMark('stKillTr', G.kills, histT, 'k');
  trendMark('stLvTr', p.level, histT, 'lv');

  var cmp = document.getElementById('overCompare');
  if (!cmp){
    cmp = document.createElement('p');
    cmp.id = 'overCompare'; cmp.className = 'sub';
    cmp.style.margin = '3px 0 0'; cmp.style.fontSize = '11px';
    var anchor = document.getElementById('overCause');
    (anchor ? anchor.parentNode : document.getElementById('overTitle').parentNode).insertBefore(cmp, (anchor || document.getElementById('overTitle')).nextSibling);
  }
  var curDiffName = (G.diff && G.diff.name) || '普通';
  var curDk = (G.diff && G.diff.key) || 'normal';
  /* 比的是难度键不是显示名：中英文模式下历史记录的 d 是各自语言的名字，按名比对会永远匹配不上。
     v147：每日/练习不是主线局，不能拿主线同难度中位数冒充本模式对比。 */
  var others = (G.practice || G.daily) ? [] : (S.runs || []).slice(1).filter(function(r){
    return runDiffKey(r, '__none') === curDk;
  });
  if (others.length >= 3){
    var ws = others.map(function(r){ return r.w; }).sort(function(a,b){ return a-b; });
    var ks = others.map(function(r){ return r.k; }).sort(function(a,b){ return a-b; });
    var wMed = ws[Math.floor(ws.length/2)], kMed = ks[Math.floor(ks.length/2)];
    cmp.textContent = EN_LANG
      ? (enName('diff', curDk) + ' median: wave ' + wMed + ' · ' + fmt(kMed) + ' kills (' + others.length + ' runs)')
      : (curDiffName + ' 同难度中位：第 ' + wMed + ' 波 · 击杀 ' + fmt(kMed) + '（' + others.length + ' 局）');
  } else cmp.textContent = '';

  /* 本局输出 / 承伤：单独一行小字。挂在 kicker 上会挤成三行，所以放这里 */
  var sumEl = document.getElementById('overSum');
  if (G.runDmg || G.runTaken){
    if (!sumEl){
      sumEl = document.createElement('p');
      sumEl.id = 'overSum'; sumEl.className = 'sub';
      sumEl.style.margin = '3px 0 0'; sumEl.style.fontSize = '11px';
      /* 死因存在时 cmp 会被挪进折叠详情里，所以固定挂在详情容器之前，四格正下方 */
      var _dv = document.getElementById('overDetail');
      (_dv ? _dv.parentNode : cmp.parentNode).insertBefore(sumEl, _dv || cmp.nextSibling);
    }
    var rRatio = (G.runDmg > 0) ? (G.runTaken / G.runDmg * 100) : 0;
    sumEl.textContent = EN_LANG
      ? ('Dealt ' + kfmt(G.runDmg) + ' · taken ' + kfmt(G.runTaken)
        + (G.runTaken ? (' (' + (rRatio >= 999 ? '999+' : Math.round(rRatio)) + '% of output)') : ' (no damage taken)'))
      : ('本局输出 ' + kfmt(G.runDmg) + ' · 承伤 ' + kfmt(G.runTaken)
        + (G.runTaken ? ('（占输出 ' + (rRatio >= 999 ? '999+' : Math.round(rRatio)) + '%）') : '（零承伤）'));
  } else if (sumEl) sumEl.textContent = '';

  /* 本周目历史最佳（不含本局）：差几波一目了然 */
  (function(){
    var el6 = document.getElementById('overCycDiff');
    if (!el6){
      el6 = document.createElement('p');
      el6.id = 'overCycDiff'; el6.className = 'sub';
      el6.style.cssText = 'margin:3px 0 0;font-size:11px;opacity:.72';
      var an = document.getElementById('overCoreParts') || document.getElementById('overSum');
      if (an && an.parentNode) an.parentNode.insertBefore(el6, an.nextSibling);
    }
    /* 每日局不写主线战绩，拿 S.runs 比就是拿主线纪录冒充“本周目最佳”，
       结算文案会让人以为每日破了主线纪录 */
    if (G.practice){
      el6.textContent = ''; return;
    }
    if (G.daily){
      var prevD = G.dailyPrevBest || 0;
      var dwD = G.wave - prevD;
      el6.style.display = '';
      el6.textContent = EN_LANG
        ? ('Daily ' + G.wave + ' · previous daily best ' + prevD
          + (prevD ? (dwD > 0 ? ('　·　new daily record +' + dwD) : (dwD === 0 ? '　·　tied' : ('　·　' + (-dwD) + ' short'))) : '　·　first daily run'))
        : ('每日 ' + G.wave + ' 波 · 今日此前最佳 ' + prevD
          + (prevD ? (dwD > 0 ? ('　·　每日新纪录 +' + dwD) : (dwD === 0 ? '　·　追平' : ('　·　差 ' + (-dwD) + ' 波'))) : '　·　今日首局'));
      return;
    }
    var cy6 = G.cycle || 1, bw6 = 0;
    var rs6 = (S.runs || []).slice(1);   /* [0] 是本局，已入列 */
    for (var ri6=0; ri6<rs6.length; ri6++){
      if ((rs6[ri6].cy || 1) !== cy6) continue;
      if ((rs6[ri6].w || 0) > bw6) bw6 = rs6[ri6].w || 0;
    }
    if (!bw6){ el6.textContent = ''; return; }
    var dw6 = G.wave - bw6;
    el6.textContent = EN_LANG
      ? ('This wave ' + G.wave + ' · cycle ' + cy6 + ' best ' + bw6
        + (dw6 >= 0 ? (dw6 ? ('　·　new record +' + dw6) : '　·　tied the record') : ('　·　' + (-dw6) + ' short')))
      : ('本局 ' + G.wave + ' 波 · 第' + cy6 + '周目最佳 ' + bw6
        + (dw6 >= 0 ? (dw6 ? ('　·　新纪录 +' + dw6) : '　·　追平纪录') : ('　·　差 ' + (-dw6) + ' 波')));
  })();

  /* 星核构成：只给总数的话，玩家搞不清"多打一波"和"多杀怪"哪个更值 */
  var cpEl = document.getElementById('overCoreParts');
  if (!cpEl){
    cpEl = document.createElement('p');
    cpEl.id = 'overCoreParts'; cpEl.className = 'sub';
    cpEl.style.cssText = 'margin:3px 0 0;font-size:11px;opacity:.72';
    var refEl = document.getElementById('overSum') || document.getElementById('overDetail');
    if (refEl && refEl.parentNode) refEl.parentNode.insertBefore(cpEl, refEl.nextSibling);
  }
  var cbar = document.getElementById('overCoreBar');
  if (!cbar){
    cbar = document.createElement('div');
    cbar.id = 'overCoreBar';
    cbar.style.cssText = 'display:flex;height:5px;border-radius:3px;overflow:hidden;margin-top:4px;max-width:280px';
    cpEl.parentNode.insertBefore(cbar, cpEl.nextSibling);
  }
  /* 等级分：波次为主、均 DPS 为辅，给个 S/A/B/C 的直观结论 */
  (function(){
    var sc0 = 0;
    var wv0 = G.wave || 0;
    sc0 += wv0 >= 30 ? 3 : (wv0 >= 20 ? 2.4 : (wv0 >= 12 ? 1.8 : (wv0 >= 6 ? 1.1 : 0.5)));
    var dm0 = 0, dn0 = 0;
    for (var i0=0; i0<(G.hist||[]).length; i0++){ dm0 += (G.hist[i0].dps||0); dn0++; }
    var av0 = dn0 ? dm0 / dn0 : 0;
    sc0 += av0 >= 6000 ? 1.6 : (av0 >= 3000 ? 1.1 : (av0 >= 1200 ? 0.7 : 0.3));
    var gr0 = sc0 >= 4.2 ? 'S' : (sc0 >= 3.3 ? 'A' : (sc0 >= 2.4 ? 'B' : 'C'));
    var col0 = gr0 === 'S' ? '#c8a24e' : (gr0 === 'A' ? '#7fb3a0' : (gr0 === 'B' ? '#9db0a8' : '#7d938b'));
    var gEl = document.getElementById('overGrade');
    if (!gEl){
      gEl = document.createElement('p');
      gEl.id = 'overGrade';
      gEl.style.cssText = 'margin:2px 0 0;font-size:11.5px;letter-spacing:.04em';
      var ref0 = document.getElementById('overSum') || document.getElementById('overDetail');
      if (ref0 && ref0.parentNode) ref0.parentNode.insertBefore(gEl, ref0.nextSibling);
    }
    /* 评级按难度分开记：休闲的 S 和地狱的 C 不是一回事 */
    var dk0 = (G.diff && G.diff.key) || 'normal';
    /* 练习场不结算任何战绩：这里原来只挡了每日，练两把就能把"历史最佳评级"和分难度评级刷上去 */
    var noRec = !!(G.daily || G.practice);
    if (!noRec) S.gradeByDiff = S.gradeByDiff || {};
    /* 每日/练习不写入本局评级；原来的“历史最佳”位置却显示本局评级，和点击后的真实历史最佳不一致。
       这里统一显示真正的全局历史最佳。 */
    var gBest0 = (noRec ? ((S.set && S.set.gradeBest) || 'C') : (S.gradeByDiff[dk0] || 'C'));
    var ord0 = {'C':0, 'B':1, 'A':2, 'S':3};
    if (!noRec && (ord0[gr0] || 0) >= (ord0[gBest0] || 0)){ S.gradeByDiff[dk0] = gr0; gBest0 = gr0; }
    /* S.set.gradeBest 之前只有读、没有写，评级门槛弹窗的“历史最佳”永远显示 C */
    var _gbAll = S.set.gradeBest || 'C';
    if (!noRec && (ord0[gr0] || 0) > (ord0[_gbAll] || 0)) S.set.gradeBest = gr0;
    /* 差多少波能升一级：只看波次门槛，给出具体目标 */
    var nextTxt = '';
    if (gr0 === 'C') nextTxt = EN_LANG ? 'wave 6 + high avg DPS for B' : '撑到第 6 波并保持高均 DPS 可冲 B';
    else if (gr0 === 'B') nextTxt = EN_LANG ? 'wave 12 + high avg DPS for A' : '撑到第 12 波并保持高均 DPS 可冲 A';
    else if (gr0 === 'A') nextTxt = EN_LANG ? 'wave 30 + high avg DPS for S' : '撑到第 30 波并保持高均 DPS 可冲 S';
    if (gr0 === 'S' && !G._sSfxDone && !G.practice && S.set.sGradeSfx !== false){
      G._sSfxDone = 1;
      try{ sfx('level'); }catch(e){}
      setTimeout(function(){ try{ sfx('revive'); }catch(e){} }, 260);
    }
    gEl.innerHTML = (EN_LANG ? 'Grade <b style="color:' + col0 + '">' + gr0 + '</b>'
                             : '本局评级 <b style="color:' + col0 + '">' + gr0 + '</b>')
      + '<span style="opacity:.55;font-size:10px;margin-left:6px">'
      + (EN_LANG ? ('wave ' + wv0 + ' · avg dps ' + fmt(Math.round(av0))) : ('第 ' + wv0 + ' 波 · 均 DPS ' + fmt(Math.round(av0))))
      + '</span>'
      + '<span data-grbest="1" data-gb="' + gBest0 + '" style="opacity:.6;font-size:10px;margin-left:6px;border-bottom:1px dotted #8fb3a6;cursor:pointer">'
      + (EN_LANG ? ('best ' + gBest0) : ('历史最佳 ' + gBest0)) + '</span>'
      + (nextTxt ? '<span style="opacity:.5;font-size:10px;margin-left:6px">· ' + nextTxt
          + (function(){
              var need0 = gr0 === 'C' ? 6 : (gr0 === 'B' ? 12 : (gr0 === 'A' ? 30 : 0));
              if (!need0) return '';
              var gap0 = Math.max(0, need0 - (wv0 || 0));
              return gap0 ? (EN_LANG ? (' (' + gap0 + ' more)') : ('（还差 ' + gap0 + ' 波）')) : '';
            })() + '</span>' : '')
      /* 分数进度条：4.2 分封顶，并标出 B/A/S 档线（2.4 / 3.3 / 4.2） */
      + '<div style="position:relative;height:3px;border-radius:2px;background:rgba(143,166,160,.18);margin-top:4px;max-width:210px">'
      + '<i style="display:block;height:3px;border-radius:2px;width:' + Math.min(100, Math.round(sc0 / 4.2 * 100)) + '%;background:' + col0 + '"></i>'
      + '<i data-gline="B" style="position:absolute;top:-1px;left:' + (2.4/4.2*100).toFixed(1) + '%;width:3px;height:5px;background:rgba(157,176,168,.55);cursor:pointer"></i>'
      + '<i data-gline="A" style="position:absolute;top:-1px;left:' + (3.3/4.2*100).toFixed(1) + '%;width:3px;height:5px;background:rgba(157,176,168,.55);cursor:pointer"></i>'
      + '<i data-gline="S" style="position:absolute;top:-1px;left:99%;width:3px;height:5px;background:rgba(200,162,78,.7);cursor:pointer"></i>'
      + '</div>'
      + '<div style="font-size:9px;opacity:.42;margin-top:1px;max-width:210px;display:flex;justify-content:space-between">'
      + '<span>B</span><span>A</span><span>S</span></div>';
  })();

  /* 点评级文字给出门槛与历史最佳 */
  (function(){
    var gEl0 = document.getElementById('overGrade');
    if (!gEl0 || gEl0._gb) return;
    gEl0._gb = 1;
    gEl0.addEventListener('click', function(ev){
      var gl0 = ev.target.closest ? ev.target.closest('[data-gline]') : null;
      if (gl0){
        var gr2 = gl0.getAttribute('data-gline');
        toast(EN_LANG
          ? ('Grade ' + gr2 + ' needs wave ' + (gr2 === 'B' ? 6 : (gr2 === 'A' ? 12 : 30)))
          : ('拿 ' + gr2 + ' 需要撑到第 ' + (gr2 === 'B' ? 6 : (gr2 === 'A' ? 12 : 30)) + ' 波'));
        return;
      }
      var b0 = ev.target.closest ? ev.target.closest('[data-grbest]') : null;
      var gbNow = (b0 && b0.getAttribute('data-gb')) || (S.set && S.set.gradeBest) || 'C';
      toast(EN_LANG
        ? ('Grade: B w6 · A w12 · S w30 with high DPS' + (b0 ? ' · best so far ' + gbNow : ''))
        : ('评级门槛：B 6 波 · A 12 波 · S 30 波且均DPS够高' + (b0 ? '；历史最佳 ' + gbNow : '')));
    });
  })();

  var cpp0 = G.coreParts;
  if (cpp0 && (cpp0.k + cpp0.w + cpp0.t + cpp0.b) > 0){
    var tot0 = cpp0.k + cpp0.w + cpp0.t + cpp0.b;
    var segs0 = [[cpp0.k, '#8fb3a6'], [cpp0.w, '#c8a24e'], [cpp0.t, '#7d938b'], [cpp0.b, '#d98a78']];
    cbar.innerHTML = segs0.map(function(sg){
      return sg[0] > 0 ? '<i style="display:block;width:' + (sg[0] / tot0 * 100) + '%;background:' + sg[1] + '"></i>' : '';
    }).join('');
    cbar.style.display = 'flex';
  } else cbar.style.display = 'none';
  var cpp = G.coreParts;
  if (cpp){
    var lg = function(c0, t0){ return '<i style="display:inline-block;width:6px;height:6px;border-radius:1px;background:' + c0 + ';margin:0 4px 0 6px;vertical-align:middle"></i>' + t0; };
    var items0 = (EN_LANG
      ? [['#8fb3a6','kills ' + fmt(cpp.k)],['#c8a24e','waves ' + fmt(cpp.w)],['#7d938b','time ' + fmt(cpp.t)]]
      : [['#8fb3a6','击杀 ' + fmt(cpp.k)],['#c8a24e','波次 ' + fmt(cpp.w)],['#7d938b','时间 ' + fmt(cpp.t)]])
      .concat(cpp.b ? [[ '#d98a78', (EN_LANG?'bonus ':'额外 ') + fmt(cpp.b)]] : []);
    var ctot0 = (cpp.k + cpp.w + cpp.t + cpp.b) || 1;
    var pctOf = function(v){ return ' ' + Math.round(v / ctot0 * 100) + '%'; };
    items0 = items0.map(function(it, ix){
      /* 星核四项各占多少：只写绝对值，看不出"波次其实给得很少" */
      var raw = [cpp.k, cpp.w, cpp.t, cpp.b][ix] || 0;
      var pc3 = Math.round(raw / ctot0 * 100);
      return [it[0], '<i style="font-style:normal;opacity:' + (pc3 < 5 ? '.4' : '1') + '">' + it[1]
        + '<i style="opacity:.55;font-style:normal">' + pctOf(raw) + '</i></i>'];
    });
    var _totA = (G.lastCore || 0) + (G.achPay || 0);
    cpEl.innerHTML = (EN_LANG
      ? ('Cores ' + fmt(G.lastCore || 0) + (G.achPay ? ' · +' + fmt(G.achPay) + ' from achievements · total ' + fmt(_totA) : ''))
      : ('星核 ' + fmt(G.lastCore || 0) + (G.achPay ? (' · 成就 +' + fmt(G.achPay) + ' · 本局合计 ' + fmt(_totA)) : '')))
      + '<div class="cpGrid">'
      + items0.map(function(it){ return '<span style="white-space:nowrap">' + lg(it[0], it[1]) + '</span>'; }).join('')
      + '</div>';
  } else cpEl.textContent = '';

  /* 结算页直接给今日任务进度：以前只有回菜单/暂停才看得到，打完一局不知道还差什么 */
  var qEl = document.getElementById('overQuest');
  if (!G.practice){
    var qn = questToday(), qDone = 0;
    for (var qi3=0; qi3<QUESTS.length; qi3++){ if (qn.paid[QUESTS[qi3].id]) qDone++; }
    if (!qEl){
      qEl = document.createElement('p');
      qEl.id = 'overQuest'; qEl.className = 'sub';
      qEl.style.margin = '3px 0 0'; qEl.style.fontSize = '11px';
      var _dv3 = document.getElementById('overDetail');
      (_dv3 ? _dv3.parentNode : cmp.parentNode).insertBefore(qEl, _dv3 || cmp.nextSibling);
    }
    qEl.style.display = '';
    qEl.textContent = EN_LANG
      ? (qDone >= QUESTS.length
        ? ('Daily quests ' + qDone + '/' + QUESTS.length + ' · all done')
        : ('Daily quests ' + qDone + '/' + QUESTS.length + ' · +30 Cores each (resets daily)'))
      : (qDone >= QUESTS.length
        ? '今日任务 ' + qDone + '/' + QUESTS.length + ' · 已全部完成'
        : '今日任务 ' + qDone + '/' + QUESTS.length + ' · 每项 +30 星核（次日刷新）');
  } else if (qEl){ qEl.textContent = ''; qEl.style.display = 'none'; }

  /* 本局新点亮的成就：toast 只显示前两条且一闪而过，结算页留一行可回看 */
  var achEl = document.getElementById('overAch');
  if (G.achNew && G.achNew.length){
    var apn = (G.achPay || 0);
    if (!achEl){
      achEl = document.createElement('p');
      achEl.id = 'overAch'; achEl.className = 'sub';
      achEl.style.margin = '3px 0 0'; achEl.style.fontSize = '11px'; achEl.style.color = '#d8b96a';
      /* 同局解锁 4 条以上时整行会顶出屏宽：允许换行并按词断，别横向溢出 */
      achEl.style.whiteSpace = 'normal'; achEl.style.wordBreak = 'break-word'; achEl.style.overflowWrap = 'anywhere';
      var _dv4 = document.getElementById('overDetail');
      (_dv4 ? _dv4.parentNode : cmp.parentNode).insertBefore(achEl, _dv4 || cmp.nextSibling);
    }
    achEl.style.display = '';
    achEl.style.whiteSpace = 'normal'; achEl.style.wordBreak = 'break-word'; achEl.style.overflowWrap = 'anywhere';
    /* 一局解锁 6 条以上时整块会顶掉结算按钮：只铺前 4 条，其余归并成“等 N 条” */
    var _anShow = G.achNew.slice(0, 4);
    var _anRest = G.achNew.slice(4);
    achEl.textContent = (EN_LANG ? 'Achievements · ' : '成就达成 · ')
      + _anShow.join(' / ')
      + (_anRest.length ? ('\n' + (EN_LANG ? ('+' + _anRest.length + ' more: ' + _anRest.join(' / ')) : ('另 ' + _anRest.length + ' 条：' + _anRest.join('、')))) : '')
      + (apn ? (EN_LANG ? ('　+' + apn + ' Cores (already added to total)') : ('　+' + apn + ' 星核（已计入累计）')) : '');
    achEl.style.whiteSpace = _anRest.length ? 'pre-line' : 'normal';
  } else if (achEl){ achEl.textContent = ''; achEl.style.display = 'none'; }

  /* 每日挑战的击杀现在会计入「累计击杀」长期成就，结算页要说一声 */
  var dkEl = document.getElementById('overDailyK');
  if (G.daily && G.kills){
    if (!dkEl){
      dkEl = document.createElement('p');
      dkEl.id = 'overDailyK'; dkEl.className = 'sub';
      dkEl.style.margin = '3px 0 0'; dkEl.style.fontSize = '11px'; dkEl.style.color = '#8fa6a0';
      var _dv5 = document.getElementById('overDetail');
      (_dv5 ? _dv5.parentNode : cmp.parentNode).insertBefore(dkEl, _dv5 || cmp.nextSibling);
    }
    dkEl.style.display = '';
    dkEl.textContent = EN_LANG
      ? ('Daily kills ' + fmt(G.kills) + ' · added to lifetime kills')
      : ('每日击杀 ' + fmt(G.kills) + ' · 已计入累计击杀');
  } else if (dkEl){ dkEl.textContent = ''; dkEl.style.display = 'none'; }

  var chart = document.getElementById('overChart');
  if (chart){
    if (G.hist && G.hist.length > 1){
      var mx = 1;
      for (var hi=0; hi<G.hist.length; hi++) mx = Math.max(mx, G.hist[hi].dps);
      var bars = '';
      for (var hj=0; hj<G.hist.length; hj++){
        var hd2 = G.hist[hj];
        var hm2 = (hd2.mods && hd2.mods.length) ? escHTML(hd2.mods.join(' / ')) : '';
        var ht2 = (hd2.mods && hd2.mods.length) ? escHTML(hd2.mods.join('/')) : '';
        bars += '<i data-w="' + hd2.w + '" data-dps="' + Math.round(hd2.dps) + '" data-k="' + (hd2.k || 0) + '" data-mod="' + hm2 + '"'
             + ' title="' + (EN_LANG
                 ? ('Wave ' + hd2.w + ' · DPS ' + fmt(hd2.dps) + (ht2 ? ' · ' + ht2 : ''))
                 : ('第 ' + hd2.w + ' 波 · DPS ' + fmt(hd2.dps) + (ht2 ? ' · ' + ht2 : ''))) + '"'
             + ' style="flex:1;min-width:0;height:' + Math.max(6, Math.round(hd2.dps/mx*40)) + 'px;background:rgba(200,162,78,.55);border-radius:2px"></i>';
      }
      chart.innerHTML = '<div style="font-size:11px;opacity:.6;margin-bottom:3px">' + (EN_LANG ? 'DPS per Wave (tap a bar)' : '每波 DPS（点柱子看详情）') + '</div>'
        + '<div id="chartBars" style="display:flex;align-items:flex-end;gap:2px;height:40px;cursor:pointer">' + bars + '</div>';
      if (!chart._b){
        chart._b = 1;
        /* 柱子太细，手指点不准：把点击落在整条柱上，并用 title 兜住桌面端悬停 */
        chart.addEventListener('click', function(ev){
          var b2 = ev.target.closest ? ev.target.closest('i[data-w]') : null;
          if (!b2) return;
          var wv = b2.getAttribute('data-w'), dv = b2.getAttribute('data-dps'), mv = b2.getAttribute('data-mod');
          var kv2 = b2.getAttribute('data-k');
          toast((EN_LANG ? ('Wave ' + wv + ' · DPS ' + fmt(Number(dv)) + (kv2 ? ' · kills ' + kv2 : ''))
                         : ('第 ' + wv + ' 波 · DPS ' + fmt(Number(dv)) + (kv2 ? ' · 击杀 ' + kv2 : '')))
            + (mv ? (EN_LANG ? (' · ' + mv) : (' · 异变 ' + mv)) : ''));
        });
      }
    } else {
      chart.innerHTML = '';
    }
  }

  /* 每波明细：DPS 图只看高低，"哪波杀多少"要靠这张小表 */
  if (chart){
    var tbl2 = document.getElementById('overWaveTbl');
    if (!tbl2){
      tbl2 = document.createElement('div');
      tbl2.id = 'overWaveTbl';
      tbl2.style.cssText = 'margin-top:6px;font-size:11px;opacity:.8;line-height:1.75';
      tbl2.setAttribute('data-two', '1');
      chart.parentNode.insertBefore(tbl2, chart.nextSibling);
    }
    var hz2 = (G.hist || []).slice(-8);
    var hpNow0 = (G.player && G.player.hpMax) || 100;
    var thRed0 = (S.set && S.set.takenTh ? S.set.takenTh : 50) / 100;   /* 标红阈值可在设置里调 */
    var thAmb0 = thRed0 * 0.5;
    var avgD = 0, avgN = 0;
    for (var ai=0; ai<(G.hist||[]).length; ai++){ avgD += (G.hist[ai].dps || 0); avgN++; }
    avgD = avgN ? Math.round(avgD / avgN) : 0;   /* 受创占满血的比例决定颜色 */
    var rows2 = '';
    var mx2b = 1;
    for (var rx=0; rx<hz2.length; rx++) mx2b = Math.max(mx2b, hz2[rx].dps || 0);
    for (var r1=0; r1<hz2.length; r1++){
      var rw = hz2[r1];
      var ccol = (rw.dps >= mx2b * 0.7) ? '#7fb3a0' : ((rw.dps >= mx2b * 0.4) ? '#c8a24e' : '#e0796a');
      var barW = Math.round(Math.max(2, (rw.dps || 0) / mx2b * 26));
      var prevD = (r1 > 0 && hz2[r1-1]) ? (hz2[r1-1].dps || 0) : null;
      /* 小幅波动画箭头全是噪音：只有超过 10% 才算真变化 */
      var arrow = '';
      if (prevD !== null && prevD > 0){
        var chg = ((rw.dps || 0) - prevD) / prevD;
        if (chg >= 0.10) arrow = '<i style="color:#7fb3a0;font-style:normal;font-size:9px">▲' + Math.round(chg*100) + '%</i>';
        else if (chg <= -0.10) arrow = '<i style="color:#e0796a;font-style:normal;font-size:9px">▼' + Math.round(-chg*100) + '%</i>';
      }
      rows2 += '<div style="display:flex;justify-content:space-between;gap:5px;align-items:center">'
        + '<span>' + (EN_LANG ? 'Wave ' : '第 ') + rw.w + (EN_LANG ? '' : ' 波') + '</span>'
        + '<span style="opacity:.75">' + (EN_LANG ? ('kills ' + (rw.k || 0)) : ('击杀 ' + (rw.k || 0)))
          + ' <i style="font-style:normal;opacity:.9;color:' + ((rw.t || 0) >= (hpNow0 || 1) * thRed0 ? '#e0796a'
              : ((rw.t || 0) >= (hpNow0 || 1) * thAmb0 ? '#c8a24e' : 'rgba(157,176,168,.65)')) + '">'
          + (EN_LANG ? ('· taken ' + (rw.t || 0)) : ('· 受创 ' + (rw.t || 0)))
          + ' <i style="font-style:normal;opacity:.55">' + Math.round((rw.t || 0) / (hpNow0 || 1) * 100) + '%</i></i></span>'
        + '<span style="opacity:.75;color:' + ccol + '" data-wm="' + (rw.mods && rw.mods.length ? escHTML(rw.mods.join('/')) : '') + '" data-w="' + rw.w + '">DPS ' + fmt(rw.dps) + (rw.mods && rw.mods.length
            ? ' <i style="color:#a83b52;font-style:normal">· ' + escHTML(rw.mods.slice(0,2).join('/')) + (rw.mods.length>2 ? '+' : '') + '</i>'
            : '') + '</span>'
        + arrow
        + '<i style="display:inline-block;width:' + barW + 'px;height:2.5px;border-radius:2px;background:'
        + ccol + ';opacity:.55;margin-left:2px;flex:0 0 auto"></i></div>';
    }
    if (hz2.length){
      var hiW = null, loW = null;
      for (var hx=0; hx<hz2.length; hx++){
        var r3 = hz2[hx];
        if (!hiW || (r3.dps || 0) > (hiW.dps || 0)) hiW = r3;
        if (!loW || (r3.dps || 0) < (loW.dps || 0)) loW = r3;
      }
      var swTxt = (hiW && loW && hiW !== loW)
        ? (EN_LANG
            ? ('　· best <span data-wmark="' + hiW.w + '" style="border-bottom:1px dotted #7fb3a0;cursor:pointer">W' + hiW.w + '</span>'
               + ' / worst <span data-wmark="' + loW.w + '" style="border-bottom:1px dotted #e0796a;cursor:pointer">W' + loW.w + '</span>')
            : ('　· 最强 <span data-wmark="' + hiW.w + '" style="border-bottom:1px dotted #7fb3a0;cursor:pointer">第 ' + hiW.w + ' 波</span>'
               + ' / 最弱 <span data-wmark="' + loW.w + '" style="border-bottom:1px dotted #e0796a;cursor:pointer">第 ' + loW.w + ' 波</span>'))
        : '';
      /* 本局吃到的异变种类：只列每波标签，全局一局到底吃了多少种看不出来 */
      var mset = {};
      for (var my=0; my<hz2.length; my++){
        var mm = hz2[my].mods || [];
        for (var mz=0; mz<mm.length; mz++) if (mm[mz]) mset[mm[mz]] = 1;
      }
      var mcnt = Object.keys(mset).length;
      var perMin = (G.time && G.time > 30) ? Math.round((G.lastCore || 0) / (G.time / 60)) : 0;
      var coinMin = (G.time && G.time > 30) ? Math.round((G.coinEarned || G.coins || 0) / (G.time / 60)) : 0;
      var sumK = 0, sumD = 0, sumT = 0;
      for (var sz=0; sz<hz2.length; sz++){ sumK += (hz2[sz].k||0); sumD += (hz2[sz].dps||0); sumT += (hz2[sz].t||0); }
      var sumRow = (EN_LANG
        ? 'total: kills ' + fmt(sumK) + ' · taken ' + fmt(sumT)
          + (hz2.length ? (' (avg ' + Math.round(sumT / hz2.length) + '/wave)') : '')
          + ' · dps sum ' + fmt(sumD)
          + (G.time ? ' · ' + Math.floor(G.time/60) + 'm' + Math.round(G.time%60) + 's' : '')
        : '合计：击杀 ' + fmt(sumK) + ' · 受创 ' + fmt(sumT)
          + (hz2.length ? ('（均 <span style="color:' + ((sumT / hz2.length) >= (hpNow0 || 1) * (((S.set && S.set.takenTh) || 50) / 200) ? '#e0796a' : 'inherit')
              + '">' + Math.round(sumT / hz2.length) + '</span>/波）') : '')
          + (hz2.length ? (' · 均击杀 ' + Math.round(sumK / hz2.length) + '/波') : '')
          + ' · DPS 合计 ' + fmt(sumD)
          + (G.time ? ' · 时长 ' + Math.floor(G.time/60) + '分' + Math.round(G.time%60) + '秒' : ''));
      var hdTxt = (EN_LANG ? 'Wave detail (last 8)' : '每波明细（最近 8 波）')
        + (perMin ? (EN_LANG ? ('　· cores ' + fmt(perMin) + '/min' + (coinMin ? ' · gold ' + fmt(coinMin) + '/min' : ''))
                            : ('　· 星核 ' + fmt(perMin) + '/分' + (coinMin ? ' · 金币 ' + fmt(coinMin) + '/分' : ''))) : '')
        + (coinMin ? (function(){
            /* 和商店价位比一比：一分钟的金币够买几件 */
            var avgS0 = 0, cntS0 = 0;
            for (var q5=0; q5<shopItems.length; q5++){ avgS0 += (shopItems[q5].def.base || 0); cntS0++; }
            avgS0 = cntS0 ? Math.round(avgS0 / cntS0) : 0;
            if (!avgS0) return '';
            var buys = (coinMin / avgS0);
            var topS0 = 0;
            for (var q6=0; q6<shopItems.length; q6++) topS0 = Math.max(topS0, shopItems[q6].price || shopItems[q6].def.base || 0);
            var topTxt = topS0
              ? (buys >= (topS0 / avgS0)
                  ? (EN_LANG ? (' · covers the priciest') : (' · 够买最贵的'))
                  : (EN_LANG ? (' · priciest ' + fmt(topS0)) : (' · 最贵 ' + fmt(topS0))))
              : '';
            return EN_LANG ? (' · ~' + buys.toFixed(1) + ' item/min' + topTxt)
                           : (' · 约 ' + buys.toFixed(1) + ' 件/分' + topTxt);
          })() : '')
        + (function(){
            /* 只认“同一难度”的局：以前拿显示名比对，切语言后就全部失配，
               又用 rs6[0]（最近一局，可能是别的难度）兜底，最后还回落到全局最佳，
               结果是把别的难度的纪录标成“该难度最佳” */
            var bw6 = 0, dk6 = (G.diff && G.diff.key) || 'normal';
            /* S.runs[0] 是本局（主线已 unshift）；每日/练习不写 runs，不能切掉最新主线局 */
            var rs6 = (S.runs || []).slice((G.daily || G.practice) ? 0 : 1);
            if (G.prevRun && rs6.indexOf(G.prevRun) < 0) rs6.push(G.prevRun);
            for (var q7=0; q7<rs6.length; q7++){
              var r7 = rs6[q7];
              if (runDiffKey(r7, '__none') === dk6) bw6 = Math.max(bw6, r7.w || 0);
            }
            /* runs 被截断/本局是首局时，回落到结算前旧纪录，不能用已被本局顶掉的 bestByDiff */
            if (!bw6 && G.prevBestByDiffWave) bw6 = G.prevBestByDiffWave;
            if (!bw6) return '';
            var gap7 = (G.wave || 0) - bw6;
            var beat0 = gap7 > 0;
            var bcol = beat0 ? '#e8c87c' : 'inherit';
            return '<span style="color:' + bcol + '">' + (EN_LANG ? ('　· vs best W' + bw6) : ('　· 该难度最佳 第 ' + bw6 + ' 波'))
              + (gap7 === 0 ? (EN_LANG ? ' (tie)' : '（持平）')
                            : (EN_LANG ? (' (' + (gap7 > 0 ? '+' : '') + gap7 + ')')
                                       : ('（' + (gap7 > 0 ? '+' : '') + gap7 + '）')))
              + (beat0 ? (EN_LANG ? ' new best' : ' 新纪录') : '') + '</span>';
          })()
        + (avgN ? (EN_LANG ? ('　· avg ' + fmt(avgD)) : ('　· 均 ' + fmt(avgD)))
            + (function(){
                var bd0 = (S.best && S.best.dps) || 0;
                if (!bd0 || !avgN) return '';
                var dd0 = avgD - bd0;
                if (Math.abs(dd0) < bd0 * 0.03) return EN_LANG ? (' · on par with best') : ('　· 与最佳局持平');
                return EN_LANG ? (' · ' + (dd0 > 0 ? '+' : '') + Math.round(dd0 / bd0 * 100) + '% vs best')
                               : ('　· 较最佳局 ' + (dd0 > 0 ? '+' : '') + Math.round(dd0 / bd0 * 100) + '%');
              })() : '')
        + (mcnt ? (EN_LANG
            ? ('　· <span data-mjump="1" style="border-bottom:1px dotted #c8a24e;cursor:pointer">' + mcnt + ' mutations</span>')
            : ('　· <span data-mjump="1" style="border-bottom:1px dotted #c8a24e;cursor:pointer">吃到 ' + mcnt + ' 种异变</span>')) : '');
      var durTxt = G.time ? ((EN_LANG ? '　· ' + Math.floor(G.time/60) + 'm' + Math.round(G.time%60) + 's'
                                       : '　· 时长 ' + Math.floor(G.time/60) + '分' + Math.round(G.time%60) + '秒')) : '';
      var pr0 = G.prevRun;
      var prTxt = '';
      if (pr0){
        var dw5 = (G.wave || 0) - (pr0.w || 0);
        prTxt = EN_LANG
          ? ('　· last run W' + pr0.w + (dw5 === 0 ? ' (tie)' : (dw5 > 0 ? ' (+' + dw5 + ')' : ' (' + dw5 + ')')))
          : ('　· 上局第 ' + pr0.w + ' 波' + (dw5 === 0 ? '（持平）' : (dw5 > 0 ? '（+' + dw5 + '）' : ('（' + dw5 + '）'))));
        prTxt = prTxt.replace('上局第', '<span data-prv="1" style="border-bottom:1px dotted #8fb3a6;cursor:pointer">上局第')
                       .replace('波' + (dw5 === 0 ? '（持平）' : (dw5 > 0 ? '（+' + dw5 + '）' : ('（' + dw5 + '）'))), '波</span>' + (dw5 === 0 ? '（持平）' : (dw5 > 0 ? '（+' + dw5 + '）' : ('（' + dw5 + '）'))));
      }
      tbl2.innerHTML = '<div style="opacity:.55;margin-bottom:2px">' + hdTxt + durTxt + prTxt
        + '<span style="opacity:.85">' + swTxt + '</span>'
        + '<span data-mjump="1" style="float:right;opacity:' + ((S.set && S.set.tipWaveSeen) ? '.35' : '.75')
        + ';border-bottom:1px dotted #8fb3a6;cursor:pointer">'
        + (EN_LANG ? 'open codex' : '去图鉴看异变') + '</span></div>'
        + (function(){
            if (!S.set || S.set.tipWaveSeen) return '';
            S.set.tipWaveSeen = 1;
            try{ saveNow(); }catch(e){}
            return '';
          })()
        + '<div style="display:grid;grid-template-columns:1.15fr 1.6fr 1fr;gap:0 6px;opacity:.45;margin-bottom:1px">'
        + '<span>' + (EN_LANG?'wave':'波') + '</span><span>' + (EN_LANG?'kills / taken':'击杀 / 受创') + '</span><span>' + (EN_LANG?'dps':'DPS') + '</span></div>'
        + '<div style="display:grid;grid-template-columns:1.15fr 1.6fr 1fr;gap:0 6px">' + rows2 + '</div>'
        + '<div style="opacity:.5;font-size:10px;border-top:1px solid rgba(143,166,160,.16);margin-top:2px;padding-top:2px">' + sumRow + '</div>'
        + '<div style="opacity:.42;font-size:10px;margin-top:2px" data-tklg="1">'
        + '<i data-swatch="red" style="cursor:pointer;display:inline-block;width:7px;height:7px;border-radius:2px;background:#e0796a;margin-right:3px;vertical-align:-1px"></i>'
        + (EN_LANG ? ('&gt;' + Math.round(thRed0*100) + '% HP　') : ('&gt;' + Math.round(thRed0*100) + '% 血量　'))
        + '<i data-swatch="amber" style="cursor:pointer;display:inline-block;width:7px;height:7px;border-radius:2px;background:#c8a24e;margin-right:3px;vertical-align:-1px"></i>'
        + (EN_LANG ? ('&gt;' + Math.round(thAmb0*100) + '%　') : ('&gt;' + Math.round(thAmb0*100) + '%　'))
        + '<i style="display:inline-block;width:7px;height:7px;border-radius:2px;background:rgba(157,176,168,.65);margin-right:3px;vertical-align:-1px"></i>'
        + (EN_LANG ? 'minor' : '少量')
        + '<span style="opacity:.85">' + (EN_LANG ? ' (tap: list worst waves)' : '（点一下列出受创重波）') + '</span>'
        + '</div>';
    } else tbl2.innerHTML = '';
    if (!tbl2._b){
      tbl2._b = 1;
      tbl2.addEventListener('pointerdown', function(ev){
        var rowp = ev.target.closest ? ev.target.closest('[data-wm]') : null;
        if (!rowp || !rowp.getAttribute('data-wm')) return;
        var wv4 = rowp.getAttribute('data-wm').split('/')[0];
        var lp5 = setTimeout(function(){
          var cbx5 = document.querySelector('[data-scr="scrCodex"]');
          if (cbx5) cbx5.click();
          setTimeout(function(){
            var mb5 = document.querySelector('#codexTabs [data-tab="mod"]');
            if (mb5) mb5.click();
            var qq5 = document.getElementById('codexQ');
            if (qq5){ qq5.value = wv4; if (S.set) S.set.lastQ = qq5.value; filterCodex(); }
            toast(EN_LANG ? ('codex filtered: ' + wv4) : ('图鉴已筛：' + wv4));
          }, 60);
        }, 620);
        var cancel5 = function(){ clearTimeout(lp5); };
        rowp.addEventListener('pointerup', cancel5, {once:true});
        rowp.addEventListener('pointerleave', cancel5, {once:true});
      });
      tbl2.addEventListener('click', function(ev){
        var pv2 = ev.target.closest ? ev.target.closest('[data-prv]') : null;
        if (pv2 && G.prevRun){
          toast(EN_LANG
            ? ('last run: W' + G.prevRun.w + ' · Lv ' + (G.prevRun.lv || '?') + ' · ' + runCauseText(G.prevRun.c))
            : ('上一局：第 ' + G.prevRun.w + ' 波 · Lv ' + (G.prevRun.lv || '?') + ' · 死因 ' + runCauseText(G.prevRun.c)));
          var stb0 = document.querySelector('[data-scr="scrStats"]');
          if (stb0) setTimeout(function(){ stb0.click(); }, 260);
          return;
        }
        var sw2 = ev.target.closest ? ev.target.closest('[data-swatch]') : null;
        if (sw2){
          sw2._on2 = !sw2._on2;
          /* 选中态必须有可见反馈，否则点完只剩一条 toast，看不出色块是开着还是关着 */
          sw2.style.outline = sw2._on2 ? '2px solid rgba(255,255,255,.6)' : '';
          sw2.style.outlineOffset = '1px';
          /* 两个色块可以同时选中：是并集，不是互斥 */
          var redOn2 = (document.querySelector('#overWaveTbl [data-swatch="red"]') || {})._on2;
          var ambOn2 = (document.querySelector('#overWaveTbl [data-swatch="amber"]') || {})._on2;
          var rowsW = document.querySelectorAll('#overWaveTbl [data-wm]');
          var hitLst = [];
          for (var rq=0; rq<rowsW.length; rq++){
            var wq = rowsW[rq].getAttribute('data-w');
            var tvq = 0;
            for (var fq=0; fq<hz2.length; fq++) if (String(hz2[fq].w) === String(wq)) tvq = hz2[fq].t || 0;
            var hotRed = redOn2 && (tvq >= hpNow0 * 0.5);
            var hotAmb = ambOn2 && (tvq >= hpNow0 * 0.25 && tvq < hpNow0 * 0.5);
            var hot2 = hotRed || hotAmb;
            var hp2 = rowsW[rq].parentNode;
            if (hp2 && hot2){ hp2.style.boxShadow = 'inset 2px 0 0 ' + (hotRed ? '#e0796a' : '#c8a24e'); hitLst.push(wq); }
            else if (hp2) hp2.style.boxShadow = '';
          }
          var anyOn2 = redOn2 || ambOn2;
          var tail2 = hitLst.length ? (hitLst.join('/') + ' 波')
                     : (anyOn2 ? (EN_LANG ? ' none this run' : ' 0 波（本局无波达标）') : (EN_LANG ? ' none' : ' 无 波'));
          toast(EN_LANG
            ? ('marked' + tail2 + (redOn2 && ambOn2 ? ' (red+amber)' : ''))
            : ('已标出：' + tail2 + (redOn2 && ambOn2 ? '（红+黄并集）' : '')));
          return;
        }
        var tk2 = ev.target.closest ? ev.target.closest('[data-tklg]') : null;
        if (tk2){
          var bad = [], warm = [];
          for (var bq=0; bq<hz2.length; bq++){
            var tv0 = hz2[bq].t || 0;
            if (tv0 >= hpNow0 * 0.5) bad.push(hz2[bq].w);
            else if (tv0 >= hpNow0 * 0.25) warm.push(hz2[bq].w);
          }
          if (!bad.length && !warm.length){
            toast(EN_LANG ? 'no wave took over a quarter HP' : '没有哪一波受创超过四分之一血');
            return;
          }
          var onNow = !!tk2._on;
          tk2._on = onNow ? 0 : 1;
          var rws = document.querySelectorAll('#overWaveTbl [data-wm]');
          for (var rz=0; rz<rws.length; rz++){
            var rwv = rws[rz].getAttribute('data-w');
            var hot = bad.indexOf(Number(rwv)) >= 0 || bad.indexOf(rwv) >= 0;
            var wm6 = warm.indexOf(Number(rwv)) >= 0 || warm.indexOf(rwv) >= 0;
            var holder = rws[rz].parentNode;
            if (holder) holder.style.boxShadow = tk2._on ? (hot ? 'inset 2px 0 0 #e0796a' : (wm6 ? 'inset 2px 0 0 #c8a24e' : '')) : '';
          }
          if (tk2._on) toast(EN_LANG
            ? ('red >50%: ' + (bad.join('/') || 'none') + (warm.length ? ' · amber >25%: ' + warm.join('/') : ''))
            : ('红 >50%：第 ' + (bad.join('/') || '无') + ' 波' + (warm.length ? ' · 黄 >25%：第 ' + warm.join('/') + ' 波' : '')));
          else toast(EN_LANG ? 'marks cleared' : '已取消标记');
          return;
        }
        var mj2 = ev.target.closest ? ev.target.closest('[data-mjump]') : null;
        if (mj2){
          var cbx2 = document.querySelector('[data-scr="scrCodex"]');
          if (cbx2) cbx2.click();
          var lastMod0 = '';
          for (var lz=hz2.length-1; lz>=0; lz--){
            if (hz2[lz].mods && hz2[lz].mods.length){ lastMod0 = hz2[lz].mods[0]; break; }
          }
          setTimeout(function(){
            var mb2 = document.querySelector('#codexTabs [data-tab="mod"]');
            if (mb2) mb2.click();
            if (lastMod0){
              var qq8 = document.getElementById('codexQ');
              if (qq8){ qq8.value = lastMod0; if (S.set) S.set.lastQ = lastMod0; filterCodex(); }
            }
          }, 60);
          return;
        }
        var wm2 = ev.target.closest ? ev.target.closest('[data-wmark]') : null;
        if (wm2){
          var wn2 = wm2.getAttribute('data-wmark');
          var found = null;
          for (var f3=0; f3<hz2.length; f3++) if (String(hz2[f3].w) === String(wn2)) found = hz2[f3];
          if (found){
            var msx = (found.mods && found.mods.length) ? found.mods.join('/') : (EN_LANG ? 'no mutations' : '无异变');
            toast((EN_LANG ? ('Wave ' + wn2 + ' · DPS ' + fmt(found.dps) + ' · ') : ('第 ' + wn2 + ' 波 · DPS ' + fmt(found.dps) + ' · ')) + msx);
            /* 点最强/最弱不只是看数：直接把这波的异变筛到图鉴里 */
            if (found.mods && found.mods.length){
              var cbx = document.querySelector('[data-scr="scrCodex"]');
              if (cbx) cbx.click();
              setTimeout(function(){
                var mbt = document.querySelector('#codexTabs [data-tab="mod"]');
                if (mbt) mbt.click();
                var qq = document.getElementById('codexQ');
                if (qq){ qq.value = found.mods[0]; if (S.set) S.set.lastQ = qq.value; filterCodex(); }
              }, 60);
            }
          }
          return;
        }
        var sp = ev.target.closest ? ev.target.closest('[data-wm]') : null;
        if (!sp) return;
        var full = sp.getAttribute('data-wm');
        /* 长按改走"跳图鉴筛异变"：想细看说明，弹个提示不够用 */
        if (sp._lpt === undefined) sp._lpt = 0;
        if (!full){ toast(EN_LANG ? ('Wave ' + sp.getAttribute('data-w') + ' · no mutations') : ('第 ' + sp.getAttribute('data-w') + ' 波 · 无异变')); return; }
        toast(EN_LANG ? ('Wave ' + sp.getAttribute('data-w') + ' · ' + full) : ('第 ' + sp.getAttribute('data-w') + ' 波 · ' + full));
      });
    }
  }

  var tl = document.getElementById('overTimeline');
  if (tl){
    var hh = G.hist || [];
    if (hh.length > 2){
      var peak = 1, peakW = hh[0].w, crashW = 0;
      for (var ti=0; ti<hh.length; ti++){ if (hh[ti].dps > peak){ peak = hh[ti].dps; peakW = hh[ti].w; } }
      for (var tj=0; tj<hh.length; tj++){
        if (hh[tj].w > peakW && !crashW && hh[tj].dps < peak*0.5){ crashW = hh[tj].w; break; }
      }
      var segs2 = '', runMax = 1;
      for (var tk=0; tk<hh.length; tk++){
        runMax = Math.max(runMax, hh[tk].dps);
        var d3 = hh[tk].dps / runMax;
        var col2 = d3 >= 0.6 ? P.cy : (d3 >= 0.4 ? P.am : P.red);
        segs2 += '<i style="flex:1;min-width:0;height:10px;background:' + col2 + ';opacity:.85"></i>';
      }
      var startW = Math.max(1, Math.floor(Number(hh[0].w) || 1));
      var cap2 = EN_LANG ? ('Wave ' + startW + ' → ' + G.wave) : ('第 ' + startW + ' → ' + G.wave + ' 波');
      if (crashW){
        var cmn = '';
        for (var tc=0; tc<hh.length; tc++){
          if (hh[tc].w === crashW && hh[tc].mods && hh[tc].mods.length){ cmn = hh[tc].mods.slice(0,2).join('/'); break; }
        }
        cap2 += EN_LANG ? (' · DPS collapsed at wave ' + crashW + (cmn ? ' (' + cmn + ')' : ''))
                        : (' · 第 ' + crashW + ' 波开始崩盘' + (cmn ? '（异变 ' + cmn + '）' : ''));
      }
      else cap2 += EN_LANG ? ' · steady throughout' : ' · 全程输出稳定';
      tl.innerHTML = '<div style="font-size:11px;opacity:.6;margin-bottom:3px">' + (EN_LANG ? 'Run · ' : '战况 · ') + cap2 + '</div>'
        + '<div style="display:flex;align-items:flex-end;gap:1px;height:10px">' + segs2 + '</div>';
    } else tl.innerHTML = '';
  }

  /* 本局构筑速览：进化、质变、锁定卡 */
  var bld = document.getElementById('overBuild');
  if (!bld){
    bld = document.createElement('p');
    bld.id = 'overBuild';
    bld.className = 'sub';
    bld.style.cssText = 'margin:6px 0 0;font-size:11px;line-height:1.5;opacity:.85';
    var dvb = document.getElementById('overDetail');
    dvb.insertBefore(bld, dvb.firstChild ? dvb.firstChild.nextSibling : null);
  }
  var evoN = [], schN = [];
  var evoD = G.evoDone || {}, schD = G.schoolDone || {};
  for (var ei in evoD){ if (evoD[ei]){ for (var ej=0; ej<EVO.length; ej++) if (EVO[ej].id === ei) evoN.push(EVO[ej].name); } }
  for (var si in schD){ if (schD[si] && SCHOOLS[si]) schN.push(SCHOOLS[si].title); }
  var locksN = S.set.lockUpg ? Object.keys(S.set.lockUpg).filter(function(k){ return S.set.lockUpg[k]; }) : [];
  var btxt = EN_LANG
    ? ('Build · evolved ' + (evoN.length ? evoN.join(' / ') : 'none')
      + (schN.length ? ('　ascended ' + schN.join(' / ')) : '')
      + (locksN.length ? ('　' + locksN.length + ' locked') : '')
      + '　best streak ' + (G.comboBest || G.comboK || 0)
      + (G.dpsPeak ? ('　peak DPS ' + fmt(Math.round(G.dpsPeak))) : ''))
    : ('构筑 · 进化 ' + (evoN.length ? evoN.join(' / ') : '无')
      + (schN.length ? ('　质变 ' + schN.join(' / ')) : '')
      + (locksN.length ? ('　锁 ' + locksN.length + ' 张') : '')
      + '　最高连杀 ' + (G.comboBest || G.comboK || 0)
      + (G.dpsPeak ? ('　峰值 DPS ' + fmt(Math.round(G.dpsPeak))) : ''));
  bld.textContent = btxt;

  /* 异变构成统计：这局被几条异变拖累、又吃了几条红利，结算页应该一句话说清 */
  var msEl = document.getElementById('overModStat');
  if (!msEl){
    msEl = document.createElement('p');
    msEl.id = 'overModStat';
    msEl.className = 'sub';
    msEl.style.cssText = 'margin:3px 0 0;font-size:11px;line-height:1.5;opacity:.8';
    if (bld.parentNode) bld.parentNode.insertBefore(msEl, bld.nextSibling);
  }
  var mU = 0, mD = 0, mM = 0, mTot = (G.mods || []).length;
  for (var mu=0; mu<mTot; mu++){
    var mkk = null, mid = G.mods[mu] && G.mods[mu].id;
    for (var mv=0; mv<MODS.length; mv++) if (MODS[mv].id === mid){ mkk = MODS[mv].k; break; }
    if (mkk === 'up') mU++; else if (mkk === 'down') mD++; else if (mkk === 'mix') mM++;
  }
  if (mTot){
    msEl.style.display = '';
    msEl.innerHTML = EN_LANG
      ? ('Mutations ' + mTot + ' · <i style="color:#7fb3a0;font-style:normal">▎</i>' + mU + ' helpful　<i style="color:#e0796a;font-style:normal">▎</i>' + mD + ' harmful　<i style="color:#c8a24e;font-style:normal">▎</i>' + mM + ' mixed')
      : ('异变 ' + mTot + ' 条 · <i style="color:#7fb3a0;font-style:normal">▎</i>有利 ' + mU + '　<i style="color:#e0796a;font-style:normal">▎</i>不利 ' + mD + '　<i style="color:#c8a24e;font-style:normal">▎</i>双刃 ' + mM);
  } else msEl.style.display = 'none';

  /* 本局到底捡了哪些强化：原来只有一行"进化/质变"摘要，想复盘得回暂停页。
     这里给一份明细，默认折叠成一行，点开列出 名×层 与进化/质变。 */
  var pkEl = document.getElementById('overPicks');
  if (!pkEl){
    pkEl = document.createElement('p');
    pkEl.id = 'overPicks';
    pkEl.className = 'sub';
    pkEl.style.cssText = 'margin:4px 0 0;font-size:11px;line-height:1.6;opacity:.8;cursor:pointer';
    if (bld.parentNode) bld.parentNode.insertBefore(pkEl, bld.nextSibling);
  }
  var takeList = [], takeN = 0;
  for (var tk in (G.stacks || {})){
    var tv = G.stacks[tk];
    if (!(tv > 0)) continue;
    var tn = tk;
    for (var tq=0; tq<UPG.length; tq++) if (UPG[tq].id === tk){ tn = UPG[tq].name; break; }
    takeList.push(tn + ' ×' + tv); takeN++;
  }
  pkEl._open = pkEl._open === true;
  pkEl._data = takeList.join(' · ');
  pkEl._extra = (evoN.length ? ((EN_LANG ? 'Evolved: ' : '进化：') + evoN.join(' / ')) : '')
              + (schN.length ? ((EN_LANG ? '  Ascended: ' : '  质变：') + schN.join(' / ')) : '');
  if (takeN || pkEl._extra){
    pkEl.style.display = '';
    pkEl._n = takeN;   /* 折叠头要读最新一局的张数，不能靠首次绑定时闭包里的旧值 */
    var head = EN_LANG ? ('Upgrades taken · ' + takeN) : ('本局拾取 · ' + takeN + ' 张');
    pkEl.textContent = pkEl._open ? (pkEl._data + (pkEl._extra ? '　|　' + pkEl._extra : '')) : (head + (EN_LANG ? ' (tap)' : '（点开看）'));
    if (!pkEl._b){
      pkEl._b = 1;
      pkEl.addEventListener('click', function(){
        pkEl._open = !pkEl._open;
        var h2 = EN_LANG ? ('Upgrades taken · ' + (pkEl._n || 0)) : ('本局拾取 · ' + (pkEl._n || 0) + ' 张');
        pkEl.textContent = pkEl._open ? (pkEl._data + (pkEl._extra ? '　|　' + pkEl._extra : '')) : (h2 + (EN_LANG ? ' (tap)' : '（点开看）'));
      });
    }
  } else pkEl.style.display = 'none';

  var box = document.getElementById('reviveBox');
  if (G.canRevive && !G.revived && !G.daily){
    box.classList.remove('used');
    document.getElementById('reviveDesc').textContent = EN_LANG
      ? 'One revive left: restore half HP, clear nearby regular enemies and get brief invulnerability.'
      : '本局还有 1 次复活机会：恢复一半生命，清空身边普通怪物并短暂无敌。';
  } else {
    box.classList.add('used');
    /* 复活按钮已经隐藏/置灰，说明文字不能还写“本局还有 1 次复活机会”：
       每日挑战本来就不允许复活，已复活/用完的局也要明确告诉玩家次数已耗尽。 */
    document.getElementById('reviveDesc').textContent = G.daily
      ? (EN_LANG ? 'Daily runs cannot use emergency revive.' : '每日挑战不能使用紧急复活。')
      : (EN_LANG ? 'No emergency revives left this run.' : '本局紧急复活次数已用完。');
  }
  showScreen('scrOver');
  /* 想看明细的人每局都要点一次"查看详情"，给个开关直接展开 */
  if (S.set && S.set.autoDetail){
    var dvA = document.getElementById('overDetail');
    var btA = document.getElementById('btnOverDetail');
    if (dvA && dvA.classList.contains('hide')){
      dvA.classList.remove('hide');
      if (btA) btA.textContent = EN_LANG ? 'Hide details' : '收起详情';
    }
  }
  hint(EN_LANG ? 'Run finished — Cores saved to base' : '本轮已结束，星核已存入基地', 4200);
  /* 结算页后半段才更新分难度评级/历史最佳/今日任务展示，早先那次 saveNow
     落在评级写入之前：此时直接关页，评级与历史最佳会丢。收尾再同步写一次。 */
  try{ saveNow(true); }catch(e){}
}

function reviveRun(){
  if (!G.canRevive || G.revived || G.daily) return;
  /* 撤回死亡瞬间那次结算：不然复活只是"再打一会儿"，最终波次不会记账、星核也不会补 */
  if (G.settleSnap){
    try{
      var sn0 = JSON.parse(G.settleSnap);
      S.core = sn0.core; S.coreEarned = sn0.coreEarned; S.ach = sn0.ach; S.achPaid = sn0.achPaid; S.runs = sn0.runs; S.stats = sn0.stats;
      S.best = sn0.best; S.bestByDiff = sn0.bestByDiff; S.gradeByDiff = sn0.gradeByDiff; S.cycBest = sn0.cycBest;
      S.charBest = sn0.charBest; S.modBest = sn0.modBest; S.bossBook = sn0.bossBook; S.monKills = sn0.monKills;
      S.today = sn0.today; S.quests = sn0.quests; S.runsCap = sn0.runsCap; S.checkpoint = sn0.checkpoint;
      S.bestCy = sn0.bestCy || 1; S.daily = sn0.daily; S.streak = sn0.streak;
      if (sn0.dailyHist) S.dailyHist = sn0.dailyHist;
      /* 撤回结算时补写的“死亡当波”战史，继续打完后由下一次结算重新按完整时长记录 */
      if (Array.isArray(sn0.hist)) G.hist = sn0.hist;
      if (S.set){
        var _sc0 = Number(sn0.setCycle);
        S.set.cycle = (isFinite(_sc0) && _sc0 >= 1) ? Math.min(1000, Math.floor(_sc0)) : 1;
        S.set.hellClear = sn0.hellClear; S.set.gradeBest = sn0.gradeBest || null;
      }
      G.settled = false; G.lastCore = 0; G.hellBonus = 0; G.coreParts = null;
      /* v124：周目提升/成就横幅属于本次结算的产物，随结算一起撤回；
         否则 50 波死亡复活后，下一局低波次结算会错误显示「已解锁第 2 周目」 */
      G.cycleUp = 0; G.achNew = null; G.achPay = 0;
    }catch(e){}
    G.settleSnap = null;
  }
  G.revived = true;
  G.canRevive = false;
  var p = G.player;
  p.hp = p.hpMax * 0.5;
  p.invul = 3;
  /* 死亡瞬间的镜头慢动作/顿帧/红闪属于那一击的演出，不是复活后的战斗状态。
     不清理的话，在首领阶段被打死再复活，会带着最多 1.2 秒的慢镜和 0.5 秒顿帧继续打，
     看起来像复活后卡住；红闪也会压在新一轮开局画面上。 */
  G.slowmo = 0; G.hitstop = 0; G._hsDrawn = 0; G.flash = 0;
  /* 每波治疗有 40% 生命上限的递减额度：死亡前已经把额度用光时，
     复活恢复的 50% 血会让药包/回复几乎只能按 25% 生效，和“重新进场”不一致。
     和紧急护盾一样至少留出 25% 额度（把已用额度压到 15% 以内）。 */
  G.waveHeal = Math.min(G.waveHeal || 0, p.hpMax * 0.15);
  /* 复活只清近身普通怪，之前已经在飞的敌方子弹和陨石不会消失：
     3 秒无敌一结束，原来那一轮弹幕正好落到复活点上，等于复活后必死一次。
     （实测第 11 波被射死，复活时场上还留 15 发弹，4 秒内再次 gameOver。）
     复活是重新进场，不是继续挨上一轮的子弹，这里把在途伤害一起清掉。 */
  G.ebullets = [];
  G.meteors = [];
  /* 分裂队列是已经击杀但还没落地的普通怪：复活只清场上怪，不清队列的话，
     刚复活的 3 秒无敌里会从脚边补出两只分裂虫，等于“清空身边普通怪”没清干净 */
  G.splitQ = [];

  for (var i=G.enemies.length-1;i>=0;i--){
    var e = G.enemies[i];
    /* 首领、双生小首领、悬赏、守关塔都是场上唯一/带状态的实体：复活时一并删掉
       会留下 G.gate 指向一只已经不在数组里的塔，血条还在走、却永远打不到，
       最后白送一次全场狂暴。只清普通怪，特殊实体保留。 */
    if (!e.boss && !e.mini && !e.gate && !e.bounty && dist2(e.x,e.y,p.x,p.y) < 340*340){
      burst(e.x, e.y, e.col, 200, 8);
      swapDrop(G.enemies, i);
    }
  }
  /* 网格里还留着刚被清掉的敌人，不置空同一帧的武器还会朝它们开火 */
  GRID.map = null;
  /* 复活后所有首领与双生小首领都要退到 700 外：以前只挪 G.boss，
     跨波带进来的额外首领和双生会原地贴着玩家，3 秒无敌一结束就被贴脸打死。 */
  for (var _rvB = G.enemies.length - 1; _rvB >= 0; _rvB--){
    var _rvE = G.enemies[_rvB];
    if (!_rvE || _rvE.dead || !(_rvE.boss || _rvE.mini)) continue;
    var _rvA = Math.atan2(_rvE.y - p.y, _rvE.x - p.x);
    _rvE.x = p.x + Math.cos(_rvA) * 700;
    _rvE.y = p.y + Math.sin(_rvA) * 700;
  }
  /* 猎手不可击杀，也不会被复活时的近身清怪带走：它若正好贴在死亡点，
     复活后 3 秒无敌一结束就会被继续贴脸。和首领一样先退到 700 外，重新拉开追逐距离。 */
  if (G.hunter){
    var _hvA = Math.atan2(G.hunter.y - p.y, G.hunter.x - p.x);
    G.hunter.x = p.x + Math.cos(_hvA) * 700;
    G.hunter.y = p.y + Math.sin(_hvA) * 700;
  }
  G.state = 'playing';
  /* gameOver 里已经 releaseAwake；复活后必须重新申请，否则移动端会在续战中熄屏。 */
  try{ keepAwake(); }catch(e){}
  try { sessionStorage.setItem('gz_live', '1'); } catch(e){}
  /* 复活是一次性额度：必须同步落盘，避免刷新后 revived/canRevive 回到旧值再领一次。
     无参数的 saveCheckpoint 会走 120ms 合并写，那一刻关页仍可能丢。 */
  try{ saveCheckpoint(true, true); }catch(e){}
  showScreen(null);
  toast(EN_LANG ? 'Revived' : '复活');
  sfx('revive');
  G.shake = 10;
}

/* 原始随机函数固定在这里。种子随机一旦被当成"原始"存进备份，
   就会在每日挑战结束后仍替换着 Math.random，整局甚至整盘都变成可复现序列 */
var REAL_RND = Math.random;
/* 纯视觉抖动必须走真随机：每日挑战期间 Math.random 被换成固定种子，
   镜头抖动和闪电折线若消耗种子，同一局在不同帧率设备上会跑出不同结果 */
function vrnd(a,b){ return a + REAL_RND()*(b-a); }
function seedRnd(seed){
  var a = seed >>> 0;
  var f = function(){
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.__gzSeed = true;
  return f;
}

var QUESTS = [
  {id:'runs', txt:'今日完成 3 局', goal:3},
  {id:'boss', txt:'今日击杀 2 个首领', goal:2},
  {id:'best', txt:'单局到达第 15 波', goal:15}
];

function questToday(){
  if (!S.quests || S.quests.date !== todayKey()){
    S.quests = {date: todayKey(), runs:0, boss:0, best:0, paid:{}};
    saveNow();
  }
  /* 同一天但字段缺失（老版本存档/被改坏的存档）：paid 缺了结算里 q.paid[id] 会直接抛，
     数值缺了 += 一路把 NaN 传下去，这里补一次 */
  var q = S.quests;
  if (!q.paid || typeof q.paid !== 'object' || Array.isArray(q.paid)) q.paid = {};
  /* paid 只认 true/1：导入档/手改档写 "false" 是字符串真值，会让任务显示已完成、
     但结算里 !q.paid[id] 为假，30 星核永远发不出来 */
  for (var _qpk in q.paid){
    if (q.paid[_qpk] !== true && q.paid[_qpk] !== 1) delete q.paid[_qpk];
  }
  q.runs = (typeof q.runs === 'number' && isFinite(q.runs) && q.runs >= 0) ? Math.min(1e9, Math.floor(q.runs)) : 0;
  q.boss = (typeof q.boss === 'number' && isFinite(q.boss) && q.boss >= 0) ? Math.min(1e9, Math.floor(q.boss)) : 0;
  q.best = (typeof q.best === 'number' && isFinite(q.best) && q.best >= 0) ? Math.min(2000, Math.floor(q.best)) : 0;
  return q;
}

function questVal(id){
  var q = questToday();
  return id === 'runs' ? q.runs : id === 'boss' ? q.boss : q.best;
}

function questBar(){
  var q = questToday();
  var qh = EN_LANG ? 'Resets daily · +30 Cores each' : '每天刷新 · 每项 +30 星核';
  var qt = EN_LANG ? {runs:'Finish 3 runs today', boss:'Kill 2 bosses today', best:'Reach wave 15 in one run'} : {};
  var html = '<div class="qrow" style="opacity:.55">' + qh + '</div>';
  var doneN = 0;
  html += '<div class="qgrid">';
  for (var i=0;i<QUESTS.length;i++){
    var it = QUESTS[i], val = Math.min(it.goal, questVal(it.id)), done = val >= it.goal;
    if (done) doneN++;
    html += '<div class="qrow"><span style="color:' + (done ? P.am : P.ink) + '">' + (EN_LANG && qt[it.id] ? qt[it.id] : it.txt) + '</span>'
      + '<span style="opacity:.62">' + val + '/' + it.goal + (done ? ' ✓' : '') + '</span></div>';
  }
  html += '</div>';
  window._questDone = doneN;
  html += '<button class="btn" id="btnDailyStart" style="margin-top:9px;min-height:44px;width:100%">' + (EN_LANG ? 'Start Daily · fixed seed, any survivor' : '开始每日挑战 · 固定种子 角色自选') + '</button>';
  return html;
}

function streakTick(){
  /* 连续登录：只按自然日算，同一天多次进游戏不递增 */
  var tk = todayKey();
  var st = S.streak || {last:'', days:0, total:0};
  /* 手改/旧档把 days 写成字符串时，+1 会变成 "31" 这种拼接值 */
  if (typeof st.days !== 'number' || !isFinite(st.days) || st.days < 0) st.days = 0;
  if (typeof st.total !== 'number' || !isFinite(st.total) || st.total < 0) st.total = 0;
  st.days = Math.floor(st.days); st.total = Math.floor(st.total);
  /* 100 年已经远超正常签到跨度：没有上限时 days 会一直加到 36501，
     菜单显示的“连续 N 天”会越过后面的夹紧值，导出后也不一致 */
  if (st.days > 36500) st.days = 36500;
  if (st.total > 36500) st.total = 36500;
  if (typeof st.last !== 'string') st.last = '';
  if (st.last !== tk){
    var y = new Date(); y.setDate(y.getDate() - 1);
    var yk = y.getFullYear() + '-' + ('0'+(y.getMonth()+1)).slice(-2) + '-' + ('0'+y.getDate()).slice(-2);
    st.days = (st.last === yk) ? (st.days || 0) + 1 : 1;
    st.total = (st.total || 0) + 1;
    if (st.days > 36500) st.days = 36500;
    if (st.total > 36500) st.total = 36500;
    st.last = tk;
    S.streak = st;
    try{ saveNow(); }catch(e){}
  }
  S.streak = st;
}
function todayKey(){
  var d = new Date();
  return d.getFullYear() + '-' + ('0'+(d.getMonth()+1)).slice(-2) + '-' + ('0'+d.getDate()).slice(-2);
}

function restoreRnd(){
  /* 无条件回到真正的 Math.random：只认备份的话，备份本身可能就是种子函数 */
  Math.random = REAL_RND;
  if (G) G._rndBackup = null;
}

function startDaily(){
  var key = todayKey();
  var seed = 0;
  for (var i=0;i<key.length;i++) seed = (seed * 31 + key.charCodeAt(i)) >>> 0;
  startRun(true, key, seed);
}

var _wakeLock = null;

function keepAwake(){
  if (!navigator.wakeLock || _wakeLock) return;
  try{
    navigator.wakeLock.request('screen').then(function(l){
      _wakeLock = l;
      /* 切后台/切标签时浏览器会自动释放屏幕锁；不把引用清掉，回来再调 keepAwake
         会以为还持有锁而直接 return，之后整局都可能熄屏。 */
      try{
        l.addEventListener('release', function(){ if (_wakeLock === l) _wakeLock = null; });
      }catch(e){}
    }).catch(function(){});
  }catch(e){}
}

function releaseAwake(){
  if (!_wakeLock) return;
  try{ _wakeLock.release(); }catch(e){}
  _wakeLock = null;
}

function startRun(isDaily, dayKey, seed, keepCp){
  /* 备份必须是真随机，不能是上一次留下的种子函数 */
  var prevRnd = REAL_RND;
  _fixAcc = 0;
  tone(440, 0.16, 'sine', 0.05);
  if (isDaily){
    Math.random = seedRnd(seed || 1);
  } else if (Math.random !== REAL_RND){
    /* 普通局不能继承上一局每日挑战留下的种子函数，否则整局随机变成固定序列 */
    Math.random = REAL_RND;
  }
  G = newGame();
  /* v155：开新主线局必须把上一局的续局点清掉，否则新局 6 秒内刷新/关页，
     启动自动续局会拿旧 checkpoint 把玩家送回上一局。练习场/每日/续局传 keepCp，不动主线续局点。 */
  if (!isDaily && !keepCp && S.checkpoint){
    S.checkpoint = null; S.autoResume = false;
    /* 必须立刻落盘：saveNow() 是 120ms 合并写，玩家点完开始再马上刷新，
       旧续局点还在 localStorage 里，启动会直接把上一局接回来 */
    try{ saveNow(true); }catch(e){}
  }
  /* 新开主线局统一从 ×1 起步：旧版会把上一局留下的 ×5/×10 直接带进新局，
     刚落地就被怪潮追着跑，玩家会误以为“开局节奏失控/直接进高压状态”。
     续局（keepCp）保留原来的倍速，避免暂停后回来突然变慢；每日/练习场随后各自锁 ×1。 */
  var _savedSp = (S.set && SPEEDS.indexOf(S.set.speed) >= 0) ? S.set.speed : 1;
  G.speed = (!isDaily && !keepCp) ? 1 : _savedSp;
  /* 新局实际按 ×1 跑，就把偏好也同步成 ×1：否则暂停/刷新后续局会按 S.set 里的旧 ×10 接回来，
     又变成“开局节奏突然变快”。对局内点倍速仍会正常写回 S.set。 */
  if (!isDaily && !keepCp && S.set) S.set.speed = 1;
  /* 每日榜同种子同起点：不同倍速会让模拟步数和随机消耗完全不同，必须锁 ×1 */
  if (isDaily) G.speed = 1;
  G.daily = !!isDaily;
  applySpeedLabel();
  G.dailyKey = dayKey || '';
  G._rndBackup = isDaily ? prevRnd : null;
  if (isDaily){
    G.diff = DIFF["normal"];
    /* 每日挑战是"所有人同一起点"的榜：继承个人周目就会多刷精英/陨石，难度随人变 */
    G.cycle = 1;
  }
  /* 锁定商品是"本局内记住想买的"：入口不止 btnStart，每日挑战/练习场也走这里，
     只在那两处清就会把上一局的锁定带进新局 */
  S.shopLock = {}; try{ saveNow(); }catch(e){}
  G.charUsed = S.char;   /* 记下本局用的角色：中途在角色页换了别的，也不影响"同角色再来" */
  G.state = 'playing';
  try {
    sessionStorage.setItem('gz_live', '1');
    /* 每日挑战/练习场没有可续的局面：单独打标，刷新时不要拿主线的旧续局点顶上 */
    if (isDaily) sessionStorage.setItem('gz_daily', '1'); else sessionStorage.removeItem('gz_daily');
    sessionStorage.removeItem('gz_practice');
  } catch(e){}
  keepAwake();
  JOY.active = false; JOY.dx = 0; JOY.dy = 0;
  /* 从暂停页/结算页按着方向键点“继续/再来一局”时，旧键值会被新局继承 */
  keys = {};
  showScreen(null);
  /* keepCp 的调用只有续局/练习场/练习场重开：它们都不是“新开第 1 波”。
     原来无条件 toast「第 1 波」/ 引导 1/3，续局会被先闪一条“第 1 波”再报真实波次，
     练习场也会先报第 1 波，和“20 波起”的提示自相矛盾。 */
  if (!keepCp){
    toast(isDaily ? (EN_LANG ? 'Daily Challenge · ' + dayKey : '每日挑战 ' + dayKey)
                  : (EN_LANG ? 'Wave 1' : '第 1 波'));
    if (!S.tutorial){
      hint(EN_LANG ? 'Guide 1/3 · drag to move or use WASD — weapons fire by the current aim priority (top bar)'
                   : '引导 1/3：拖动屏幕或用 WASD 移动，武器会按当前瞄准优先级开火（顶部可切换）', 5600);
    }
  }
  for (var sb=0; sb<6; sb++) spawnEnemy('grunt');
}

function safeCleanAbandon(){
  /* 死亡时还有复活机会，gameOver 会跳过 clean 计数，等玩家决定是否复活。
     如果玩家直接返回菜单/重开（放弃复活），这一局就算完整结束，补记一次 clean；
     否则安全模式会永远因为“死时还有复活额度”而无法自愈。 */
  if (G && G.state === 'over' && G.canRevive && !G.revived && !G.daily){
    /* safeCleanRun 自己也把“还有复活额度”视为未结束；放弃复活离开时先关掉额度再记。 */
    G.canRevive = false;
    safeCleanRun();
  }
}

function goHome(){
  safeCleanAbandon();
  restoreRnd();
  releaseAwake();
  if (G && G.state !== 'menu' && (G.kills > 0 || G.time > 10)){
    var wasSettled = G.settled;
    var gained = settleRun();
    if (!wasSettled && gained > 0) toast(EN_LANG ? ('Settled +' + fmt(gained) + ' Cores') : ('已结算 +' + fmt(gained) + ' 星核'));
  }
  /* 没触发结算的提前返回（击杀 0、时长不足 10 秒）也要清掉续局点并落盘，
     否则菜单里的「继续上一局」还能把已经放弃的局接回来 */
  /* v122：练习场不写续局点，也不该顺手删掉主线的续局点；和每日挑战一样只清本局内存 */
  if (G && G.state !== 'menu' && !G.daily && !G.practice){ S.checkpoint = null; }
  try{ sessionStorage.removeItem('gz_daily'); sessionStorage.removeItem('gz_practice'); sessionStorage.removeItem('gz_live'); }catch(e){}
  G = newGame();
  /* 菜单/新局统一显示 ×1：新主线开局固定从 ×1 起步，玩家进局后再点倍速；
     菜单再显示上一局的 ×10 会让人以为下一局也会直接 ×10 开局。 */
  G.speed = 1;
  G.state = 'menu';
  applySpeedLabel();
  JOY.active = false; JOY.dx = 0; JOY.dy = 0;
  var h = document.getElementById('hint');
  h.classList.add('off');
  renderMenu();
  showScreen('scrMenu');
  try{ saveNow(true); }catch(e){}
}

function togglePause(){
  if (!G) return;
  if (G.state === 'playing'){
    G.state = 'paused';
    /* 暂停是离开战斗：手动点暂停时手指可能还压在摇杆上，overlay 出现后
       pointerup 不一定会回到 canvas，旧的 dx/dy 会一直留着，继续后角色自己跑。 */
    JOY.active = false; JOY.dx = 0; JOY.dy = 0; JOY.tx = 0; JOY.ty = 0;
    keys = {};
    renderBuild();
    showScreen('scrPause');
    /* 暂停是玩家主动离开战斗：立刻落盘，避免崩溃/被系统杀掉后回到更早的存档。
       saveCheckpoint() 默认走 120ms 节流，这里必须 force，才是真正的“立刻”。 */
    try{ saveCheckpoint(true,true); }catch(e){}
  } else if (G.state === 'paused'){
    G.state = 'playing';
    /* 从暂停回来要重新确认屏幕锁：切后台时系统会释放，旧实现不会重新申请 */
    try{ keepAwake(); }catch(e){}
    showScreen(null);
  }
}

/* ================= 输入 ================= */
function typingInField(t){
  if (!t) return false;
  var tag = (t.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}
var _legalSY = 0, _legalOv = '';
function openLegal(){
  var m = document.getElementById('legalModal');
  if (!m) return;
  _legalSY = window.scrollY || window.pageYOffset || 0;
  _legalOv = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  m.classList.add('on'); m.setAttribute('aria-hidden','false');
  var cb = m.querySelector('[data-legalclose]');
  if (cb) setTimeout(function(){ try{ cb.focus({preventScroll:true}); }catch(e){ cb.focus(); } }, 30);
}
function closeLegal(){
  var m = document.getElementById('legalModal');
  if (!m || !m.classList.contains('on')) return;
  m.classList.remove('on'); m.setAttribute('aria-hidden','true');
  /* 恢复打开前的内联值：页面若本来就有 overflow 设置，不能被弹层直接清掉 */
  document.body.style.overflow = _legalOv;
  try{ window.scrollTo(0, _legalSY); }catch(e){}
  var entry = document.querySelector('[data-legal]');
  if (entry) try{ entry.focus({preventScroll:true}); }catch(e){ entry.focus(); }
}

function onKeyDown(ev){
  if (ev.__gz) return; ev.__gz = 1;
  if (!G) return;   /* 首帧 boot 完成前按键，G 还是 null，后面 G.state 会直接抛 */
  /* 光标在输入框里时，所有热键和移动键都要让位：
     否则图鉴搜索框打不出 w/a/s/d（被 preventDefault 吃掉），
     而结算/升级/商店状态下连 r、1-4、Enter 还会误操作游戏 */
  if (typingInField(ev.target)) return;
  var KC = {KeyW:'w', KeyA:'a', KeyS:'s', KeyD:'d', Numpad8:'w', Numpad2:'s', Numpad4:'a', Numpad6:'d'};
  var KC2 = {87:'w', 65:'a', 83:'s', 68:'d', 104:'w', 98:'s', 100:'a', 102:'d'};
  var code = ev.code || '';
  var kc = ev.keyCode || ev.which || 0;
  var k = KC[code] || KC2[kc] || (ev.key ? ev.key.toLowerCase() : '');
  /* 隐私弹层是模态：打开时不能把空格/方向键漏给后台游戏，Esc 只负责关弹层 */
  var _lmo = document.getElementById('legalModal');
  if (_lmo && _lmo.classList.contains('on')){
    ev.preventDefault();
    if (k === 'escape'){ closeLegal(); return; }
    if (k === 'tab'){
      /* 焦点循环只在弹层内转，避免 Tab 跑到背后的菜单按钮 */
      var _lf = _lmo.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])');
      if (_lf.length){
        var _ln = _lf.length;
        var _lidx = Array.prototype.indexOf.call(_lf, document.activeElement);
        if (_lidx < 0) _lidx = ev.shiftKey ? 0 : _ln - 1;
        _lf[(_lidx + (ev.shiftKey ? -1 : 1) + _ln) % _ln].focus();
      }
    }
    return;
  }
  if (!k) return;
  var mvSrc = (code.indexOf('Arrow') === 0 || kc >= 37 && kc <= 40) ? 'arrow'
    : (code.indexOf('Numpad') === 0 || (kc >= 98 && kc <= 104)) ? 'numpad' : 'wasd';
  var mvMode = (S && S.set && S.set.keys) || 'both';
  /* 方向键的 ev.key 是 arrowup/down/left/right：只过滤 wasd 会让“仅 WASD / 仅方向键”
     两档形同虚设，选哪档方向键都能走。四套键都算移动键，再按来源挡。 */
  if (['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].indexOf(k) >= 0 && mvMode !== 'both' && mvMode !== mvSrc){
    if (mvSrc === 'arrow') ev.preventDefault();
    return;
  }
  if (KC[code] || KC2[kc]) { ev.preventDefault(); ev.stopPropagation(); }
  keys[k] = true;
  /* 系统长按重复（ev.repeat）只对"按住持续生效"的移动键有意义；
     放在开关类按键上会出事：按住 + 一路切到 ×10、按住 1 连选两张卡、按住 4 连刷商店把钱刷光 */
  if (!ev.repeat){
    if (k === 'p' && (G.state === 'playing' || G.state === 'paused')) togglePause();
    /* 桌面习惯：Esc 就是暂停。以前 playing 时按 Esc 完全没反应，只能去点右上角 */
    if (k === 'escape' && (G.state === 'playing' || G.state === 'paused')){ ev.preventDefault(); togglePause(); }
    if (k === '+' || k === '=' ) { ev.preventDefault(); cycleSpeed(1); }
    if (k === '-' ) { ev.preventDefault(); cycleSpeed(-1); }
    if (G.state === 'levelup'){
      if (k === '1') chooseUpgrade(0);
      if (k === '2') chooseUpgrade(1);
      if (k === '3') chooseUpgrade(2);
      if (k === '4' || k === 'r') rerollPicks();
    }
    /* 结算页也给键盘：R/回车再来一局，Esc 回主菜单。手机上没键盘，桌面上省一次挪鼠标 */
    if (G.state === 'over'){
      if (k === 'r' || k === 'enter'){ ev.preventDefault(); restartRun(); }
      if (k === 'escape'){ ev.preventDefault(); goHome(); }
    }
    if (G.state === 'shop'){
      if (k === '1' && shopOrder[0] != null) buyShopItem(shopOrder[0]);
      if (k === '2' && shopOrder[1] != null) buyShopItem(shopOrder[1]);
      if (k === '3' && shopOrder[2] != null) buyShopItem(shopOrder[2]);
      if (k === '4' || k === 'r') rerollShop();
      if (k === 'enter' || k === ' ' || k === 'escape' || k === 'n') closeShop();
    }
  }
  if (['arrowup','arrowdown','arrowleft','arrowright',' '].indexOf(k) >= 0) ev.preventDefault();
  if (['w','a','s','d'].indexOf(k) >= 0) ev.preventDefault();
}
function onKeyUp(ev){
  if (ev.__gzu) return; ev.__gzu = 1;
  var KC = {KeyW:'w', KeyA:'a', KeyS:'s', KeyD:'d', Numpad8:'w', Numpad2:'s', Numpad4:'a', Numpad6:'d'};
  var KC2 = {87:'w', 65:'a', 83:'s', 68:'d', 104:'w', 98:'s', 100:'a', 102:'d'};
  var k = KC[ev.code || ''] || KC2[ev.keyCode || ev.which || 0] || (ev.key ? ev.key.toLowerCase() : '');
  if (k) keys[k] = false;
}
/* 捕获阶段优先拿到键盘，避免被页面/浏览器插件先吃掉 */
document.addEventListener('keydown', onKeyDown, true);
document.addEventListener('keyup', onKeyUp, true);
window.addEventListener('keydown', onKeyDown, false);
window.addEventListener('keyup', onKeyUp, false);
/* 中文输入法激活时字母键会被输入法吃掉，给一次提示 */
var imeHinted = false;
window.addEventListener('compositionstart', function(){
  if (imeHinted) return;
  if (G && G.state === 'playing'){
    imeHinted = true;
    toast(EN_LANG ? 'Chinese IME detected: WASD may not work. Switch to English input to move.' : '检测到中文输入法：WASD 可能无效，请切到英文输入再移动');
  }
}, true);

/* 触摸兼容层：没有 PointerEvent 的 iOS 12 / 老 WebView 直接绑 pointerdown 会让摇杆失灵。pBind()：有指针就用指针，没有退回 touch 并补 pointerId/clientX。 */
var HAS_PE = !!window.PointerEvent;
var _PE_MAP = { pointerdown:'touchstart', pointermove:'touchmove', pointerup:'touchend', pointercancel:'touchcancel' };
function pBind(el, type, fn){
  if (HAS_PE){ el.addEventListener(type, fn, {passive: type === 'pointermove'}); return; }
  var tt = _PE_MAP[type];
  if (!tt) return;
  /* touchstart/touchend 必须非 passive 才能 preventDefault，否则部分浏览器会连带触发滚动/合成点击 */
  el.addEventListener(tt, function(e){
    var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
    if (!t) return;
    fn({ pointerId: (t.identifier === undefined ? 0 : t.identifier) + 1,
         clientX: t.clientX, clientY: t.clientY, target: el });
    if (type !== 'pointermove' && e.cancelable){ try{ e.preventDefault(); }catch(_){} }
  }, {passive: type === 'pointermove'});
}

/* 部分浏览器（如 QQ 浏览器多标签）焦点停在地址栏，点击画面后把焦点拉回画布 */
pBind(cvs, 'pointerdown', function(){
  try{ cvs.focus(); }catch(e){}
});

pBind(cvs, 'pointerdown', function(ev){
  if (G.state !== 'playing') return;
  if (G.bossWarn){ G.bossWarn.t = 0.01; return; }
  /* 已经有一根手指在推摇杆了：第二根手指（另一只手点暂停/点画面）不能把摇杆抢走，
     否则先按下的那根抬起来时 id 对不上，角色会一直往一个方向跑 */
  if (JOY.active && JOY.id !== ev.pointerId) return;
  JOY.active = true; JOY.id = ev.pointerId;
  /* 单手模式：把摇杆原点钉在右下拇指区，手指往哪推就往哪走，
     不用先"摸到"角色附近才能开始拖 */
  if (S && S.set && S.set.hand){
    JOY.bx = window.innerWidth * 0.82;
    JOY.by = window.innerHeight * 0.80;
  } else {
    JOY.bx = ev.clientX; JOY.by = ev.clientY;
  }
  JOY.dx = 0; JOY.dy = 0; JOY.tx = 0; JOY.ty = 0;
  try{ cvs.setPointerCapture(ev.pointerId); }catch(e){}
});
pBind(cvs, 'pointermove', function(ev){
  if (!JOY.active || ev.pointerId !== JOY.id) return;
  var dx = ev.clientX - JOY.bx, dy = ev.clientY - JOY.by;
  var m = Math.sqrt(dx*dx + dy*dy);
  /* 浮动模式：手指走得比半径远就让底座跟上来，才不会"够不到"某个方向；
     固定模式底座不动，手指回到中心即可停住 */
  if (S.set.stick !== 'fixed' && m > 64){
    JOY.bx += dx * (1 - 64/m);
    JOY.by += dy * (1 - 64/m);
    dx = ev.clientX - JOY.bx; dy = ev.clientY - JOY.by;
    m = 64;
  }
  var gain = Math.min(1, Math.max(0, (m - 14)/46));
  if (m < 6){ JOY.tx = 0; JOY.ty = 0; return; }
  JOY.tx = dx/m*gain; JOY.ty = dy/m*gain;
});
function endJoy(ev){
  if (ev.pointerId !== JOY.id) return;
  JOY.active = false; JOY.dx = 0; JOY.dy = 0; JOY.tx = 0; JOY.ty = 0;
}
pBind(cvs, 'pointerup', endJoy);
pBind(cvs, 'pointercancel', endJoy);
/* 指针捕获在个别浏览器/系统手势下会失效，手指在 canvas 外抬起时
   canvas 收不到 pointerup，摇杆就定在最后方向。全局兜一层，仍按 pointerId 校验。 */
if (HAS_PE){
  window.addEventListener('pointerup', endJoy, true);
  window.addEventListener('pointercancel', endJoy, true);
}

document.addEventListener('visibilitychange', function(){
  if (document.hidden && G){
    /* 切后台拿不到 pointerup / keyup，摇杆和键盘方向键都不清干净，回来就等于一直按着 */
    JOY.active = false; JOY.dx = 0; JOY.dy = 0; JOY.tx = 0; JOY.ty = 0;
    keys = {};
    /* saveCheckpoint 自己认 paused/levelup/shop 四态，这里别再收窄成 playing */
    saveCheckpoint(true, true);
    if (G.state === 'playing' && S.set.autoPause !== false) togglePause();
    /* 关掉"自动暂停"的人后台还在跑，BGM 会一直响；把整个音频图挂起更彻底 */
    if (AU.ctx && AU.ctx.state === 'running'){ try{ AU.ctx.suspend(); }catch(e){} }
  } else if (!document.hidden){
    if (AU.ctx && AU.ctx.state === 'suspended'){ try{ AU.ctx.resume(); }catch(e){} }
    if (G && G.state === 'playing'){ try{ keepAwake(); }catch(e){} }
  }
});
window.addEventListener('blur', function(){
  JOY.active = false; JOY.dx = 0; JOY.dy = 0; JOY.tx = 0; JOY.ty = 0;
  /* 失焦时浏览器不会再补发 keyup：按住 D 切到别的窗口，回来角色会一直往右跑 */
  keys = {};
  /* 练习场也走同一套自动暂停：否则切出去一会儿回来已经被怪打死，和切后台的行为不一致 */
  if (G && G.state === 'playing' && S.set.autoPause !== false) togglePause();
});
/* 页面要走了必须立刻落盘：延迟合并的定时器不会再有机会执行 */
/* 暂停/选卡/商店里关页也要落盘，否则回来只剩上一次 6 秒前的档 */
window.addEventListener('pagehide', function(){ if (G) saveCheckpoint(true, true); });
window.addEventListener('beforeunload', function(){ if (G) saveCheckpoint(true, true); });

/* ================= 按钮绑定 ================= */
function bind(id, fn){
  var el = document.getElementById(id);
  if (el) el.addEventListener('click', function(){ sfx('ui'); fn(); });
}

bind('btnStart', function(){
  /* 商店锁定是"本局内记住想买的"，写进存档跨局生效会让以后每一局的补给站都被旧锁定占位 */
  /* 开新局必须立刻废掉旧续局点：否则开局 6 秒内刷新/切后台，
     beforeunload 之前内存里还是旧的 S.checkpoint，会被自动续局拉回上一局 */
  /* localStorage 被禁用/配额满时 saveNow 会抛异常：不能因此把「开始战斗」整段卡住 */
  S.shopLock = {}; S.checkpoint = null;
  try{ saveNow(true); }catch(e){}
  startRun(false);
});
bind('btnPractice', function(){ startPractice(); });
bind('lockChip', function(){
  if (!G || G.state !== 'levelup') return;
  renderCodex();
  showScreen('scrCodex');
  var tabs = document.querySelectorAll('#codexTabs button');
  for (var i=0; i<tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].getAttribute('data-tab') === 'pick');
  var panes = document.querySelectorAll('#scrCodex .tabpane');
  for (var j=0; j<panes.length; j++) panes[j].style.display = panes[j].getAttribute('data-pane') === 'pick' ? 'block' : 'none';
});
bind('btnToday', function(){
  var qb = document.getElementById('questBox');
  if (!qb) return;
  var show = qb.style.display === 'none';
  qb.style.display = show ? 'block' : 'none';
  if (show) renderMenu();
});
bind('btnContinueRun', safeResumeRun);
/* 结算页就能改"自动展开明细"，不用回设置页 */
(function(){
  var ov = document.getElementById('overDetail');
  if (!ov || !ov.parentNode) return;
  var host = ov.parentNode;
  if (document.getElementById('ovAutoDetail')) return;
  var wrap = document.createElement('label');
  wrap.id = 'ovAutoDetail';
  wrap.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:10.5px;opacity:.6;margin-top:6px;cursor:pointer';
  wrap.innerHTML = '<input type="checkbox" id="ovAutoChk" style="width:13px;height:13px;accent-color:#c8a24e">'
    + '<span id="ovAutoTxt" style="border-bottom:1px dotted rgba(143,166,160,.4)">' + (EN_LANG ? 'auto open details (applies to all runs)' : '结算自动展开明细（全局生效，设置页同步）') + '</span>';
  host.insertBefore(wrap, ov);
  var chk = wrap.querySelector('#ovAutoChk');
  /* 这段在脚本初始化阶段就跑，S 可能还没建好 */
  chk.checked = !!(typeof S !== 'undefined' && S && S.set && S.set.autoDetail);
  var ot0 = wrap.querySelector('#ovAutoTxt');
  if (ot0) ot0.addEventListener('click', function(ev){
    ev.preventDefault();
    toast(EN_LANG
      ? 'on: results open with the wave table · off: you tap Details yourself'
      : '开：结算直接显示每波表；关：需要自己点「查看详情」');
  });
  chk.addEventListener('change', function(){
    if (typeof S !== 'undefined' && S && S.set) S.set.autoDetail = chk.checked;
    try{ saveNow(); }catch(e){}
    try{ renderSettings(); }catch(e){}   /* 设置页那个开关同步一下，别两处显示不一致 */
    sfx('ui');
  });
})();
bind('btnOverDetail', function(){
  var d = document.getElementById('overDetail');
  var b = document.getElementById('btnOverDetail');
  if (!d) return;
  var show = d.classList.contains('hide');
  d.classList.toggle('hide', !show);
  if (b) b.textContent = EN_LANG ? (show ? 'Hide details' : 'Details') : (show ? '收起详情' : '查看详情');
});

function restartRun(){
  /* 结算页的"再来一局"按钮双击会在同一帧被命中两次：第二次把刚建好的局又重置一遍 */
  if (Date.now() - (restartRun._t || 0) < 600) return;
  safeCleanAbandon();
  restartRun._t = Date.now();
  /* 每日挑战卡着同一个种子：这时候"再来一局"应该是再来一次每日，而不是偷偷换成普通局 */
  /* 锁定商品是一次性的：每日挑战走的是另一条早退分支，以前它不清锁，
     上一局锁的补给会原样带进新的一局 */
  S.shopLock = {}; try{ saveNow(); }catch(e){}
  if (G && G.daily){ startDaily(); return; }
  var wasP = !!(G && G.practice);
  /* 主线重开必须立刻废掉旧续局点：结算页/暂停页重开后的 6 秒内刷新，
     旧 checkpoint 仍可能把玩家拉回上一局。练习场保留主线续局点。 */
  if (!wasP){ S.checkpoint = null; try{ saveNow(true); }catch(e){} }
  /* 练习场重开用 keepCp，别把主线续局点清掉；主线重开仍走默认清档 */
  startRun(false, null, null, wasP);
  if (wasP){
    G.enemies = []; G.ebullets = []; G.bullets = []; G.gems = []; G.pickups = [];
    G.practice = true;
    G.training = true;   /* 与首次进入一致：练习场不推进波次，不再刷真怪 */
    /* 重开也必须回到 ×1：否则上一局在练习场点过 ×10，重开后 DPS 读数继续放大 */
    G.speed = 1; G.slowSp = 0; G.slowNote = ''; applySpeedLabel();
    try{ sessionStorage.setItem('gz_practice', '1'); }catch(e){}
    G.wave = 19;
    /* 练习场只测输出：继承个人周目会让敌人 HP/移速按周目加成，同一个假人读数前后不可比 */
    G.cycle = 1;
    /* 与首次进入一致：难度也回普通档，否则地狱档的假人 HP 倍率会污染 DPS 对照 */
    G.diff = DIFF["normal"];
    waveStart();
    /* 第 20 波开局会先弹波间商店；练习场重开也必须像首次进入一样直接关掉，
       否则画面停在三格补给上，假人还没生成就被商店挡住。 */
    if (G.state === 'shop') closeShop();
    /* 与首次进入一致：第 20 波 waveStart 会先刷 3 只 grunt，清掉后再放假人；
       startRun 的 3 枚开局晶体也要清掉，否则重开练习场会比首次多出经验球、提前升级。 */
    G.enemies = []; G.ebullets = []; G.bullets = []; G.gems = []; G.pickups = [];
    /* 重开也要有假人：只在 startPractice 里生成，重开就只有 3 只小怪，底部 DPS 读数没目标可打 */
    spawnDummies();
    hint(EN_LANG ? 'Practice: no Cores or records; fixed ×1; bottom shows measured 3s DPS' : '练习场不计星核与战绩；固定 ×1 倍速；底部显示近 3 秒实测 DPS', 6500);
    toast(EN_LANG ? 'Practice: no Cores or records; fixed ×1' : '练习模式：不计星核与战绩；固定 ×1 倍速');
  }
}
bind('btnRestart', restartRun);
bind('btnShareSys', function(){
  var txt = (EN_LANG ? 'HORDE TIDE · wave ' : '怪潮幸存者 · 第 ') + ((G && G.wave) || 1)
    + (EN_LANG ? ' · kills ' : ' 波 · 击杀 ') + ((G && G.kills) || 0)
    + '\n' + 'https://fornow330.github.io/cutting/';
  var copyFallback = function(){
    try{
      if (navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(txt).then(function(){ toast(EN_LANG ? 'Copied' : '已复制到剪贴板'); }, function(){
          try{ window.prompt(EN_LANG ? 'Copy' : '复制', txt); }catch(e){}
        });
      } else window.prompt(EN_LANG ? 'Copy' : '复制', txt);
    }catch(e){ try{ window.prompt(EN_LANG ? 'Copy' : '复制', txt); }catch(_){} }
  };
  if (navigator.share){
    var sp = null;
    try{ sp = navigator.share({ title: EN_LANG ? 'HORDE TIDE' : '怪潮幸存者', text: txt }); }
    catch(e){ sp = null; copyFallback(); return; }
    if (sp && sp.then) sp.then(function(){}, function(err){
      /* 用户在系统分享面板点了取消不是失败：再偷偷复制一遍像“取消后又自己复制了”。
         只有真正的分享失败才退回复制。 */
      if (err && err.name === 'AbortError') return;
      copyFallback();
    });
  } else copyFallback();
});
bind('btnPickChar', function(){
  showScreen('scrChars');
  try{ renderChars(); }catch(e){}
});
bind('btnAgainChar', function(){
  if (G && G.charUsed && S.chars && S.chars[G.charUsed]){ S.char = G.charUsed; saveNow(); }
  restartRun();
});
function makeShareCard(){
  if (!G || !G.player) return;
  var W = 720, H = 1040;
  var cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  var c = cv.getContext('2d');
  var p = G.player;
  var L = function(zh, en){ return EN_LANG ? en : zh; };
  c.fillStyle = '#12100c'; c.fillRect(0,0,W,H);
  var grd = c.createLinearGradient(0,0,W,H);
  grd.addColorStop(0,'#0e1a1f'); grd.addColorStop(1,'#12100c');
  c.fillStyle = grd; c.fillRect(0,0,W,H);
  c.strokeStyle = 'rgba(200,162,78,.12)'; c.lineWidth = 1;
  for (var gx=40; gx<W; gx+=48){ c.beginPath(); c.moveTo(gx,0); c.lineTo(gx,H); c.stroke(); }
  for (var gy=40; gy<H; gy+=48){ c.beginPath(); c.moveTo(0,gy); c.lineTo(W,gy); c.stroke(); }
  c.fillStyle = P.am;
  c.beginPath(); c.moveTo(90,86); c.lineTo(112,124); c.lineTo(90,152); c.lineTo(68,124); c.closePath(); c.fill();
  c.font = '600 34px ' + FFSANS;
  c.fillStyle = P.ink; c.fillText(L('怪潮幸存者','HORDE TIDE'), 132, 118);
  c.font = '500 22px ' + FFSANS;
  c.fillStyle = 'rgba(234,223,196,.7)'; c.fillText(L('本局战报','Run Report'), 132, 150);

  var badges = [];
  if (S.best && G.wave >= S.best.wave && G.wave > 0) badges.push(L('历史最高波次','Personal Best Wave'));
  var bcnt = 0;
  for (var bk in S.bossBook) bcnt += S.bossBook[bk].kills || 0;
  if (bcnt > 0) badges.push(L('累计首领击杀 ','Bosses slain ') + bcnt);
  if (G.cycle > 1) badges.push(L('第 ' + G.cycle + ' 周目','Cycle ' + G.cycle));
  if (G.daily) badges.push(L('每日挑战','Daily Run'));
  var bxx = 56, byy = 186;
  c.font = '600 18px ' + FFSANS;
  for (var bi2=0; bi2<badges.length; bi2++){
    var tw = c.measureText(badges[bi2]).width + 24;
    c.fillStyle = 'rgba(200,162,78,.12)';
    c.fillRect(bxx, byy, tw, 30);
    c.strokeStyle = 'rgba(200,162,78,.35)'; c.lineWidth = 1;
    c.strokeRect(bxx, byy, tw, 30);
    c.fillStyle = '#cfe6d9';
    c.fillText(badges[bi2], bxx + 12, byy + 21);
    bxx += tw + 10;
  }
  var bigs = [[String(G.wave), L('波次','Wave')],[String(p.level), L('等级','Level')],[fmt(G.kills), L('击杀','Kills')],[String(Math.floor(G.time))+'s', L('存活','Survived')]];
  for (var i=0;i<4;i++){
    var bx = 56 + i*164, by = 240;
    c.fillStyle = 'rgba(200,162,78,.06)'; c.fillRect(bx,by,148,132);
    c.font = '700 46px ' + FFSANS; c.fillStyle = P.am;
    c.fillText(bigs[i][0], bx+18, by+74);
    c.font = '500 20px ' + FFSANS; c.fillStyle = 'rgba(234,255,248,.6)';
    c.fillText(bigs[i][1], bx+18, by+108);
  }
  var lines = [];
  var dKey0 = (G.diff && G.diff.key) || 'normal';
  var dName0 = EN_LANG ? (enName('diff', dKey0) || dKey0)
                       : ((DIFF[dKey0] && DIFF[dKey0].name) || '普通');
  var cKey0 = S.char || 'vanguard';
  var cName0 = EN_LANG ? (enName('chars', cKey0) || cKey0)
                       : ((CHARS[cKey0] && CHARS[cKey0].name) || '先锋');
  lines.push(L('难度 · ','Difficulty · ') + dName0
    + ((G.cycle||1) > 1 && G.cycle > 1 && !badges.some(function(v){ return /Cycle|周目/.test(v); })
        ? (L(' · 第',' · Cycle ') + G.cycle + L('周目','')) : ''));
  lines.push(L('角色 · ','Survivor · ') + cName0);
  lines.push(L('死因 · ','Cause · ') + ((EN_LANG ? dcEN(G.deathCause) : G.deathCause) || '—'));
  var evos = [], schs = [];
  for (var eid in G.evoDone) if (G.evoDone[eid]) for (var j=0;j<EVO.length;j++) if (EVO[j].id === eid) evos.push(EVO[j].name);
  for (var sk in G.schoolDone) if (G.schoolDone[sk] && SCHOOLS[sk]) schs.push(SCHOOLS[sk].title);
  if (evos.length) lines.push(L('进化 · ','Evolved · ') + evos.join(' / '));
  if (schs.length) lines.push(L('质变 · ','Ascended · ') + schs.join(' / '));
  if (G.mods.length) lines.push(L('异变 · ' + G.mods.length + ' 条','Mutations · ' + G.mods.length));
  c.font = '500 24px ' + FFSANS;
  /* 文本行多时收窄行距，保证 6 行也不会压到下面的 DPS 曲线 */
  var lineStep0 = (lines.length > 5) ? 36 : 44;
  for (var li=0; li<lines.length; li++){
    c.fillStyle = li === 0 ? 'rgba(234,255,248,.88)' : 'rgba(234,223,196,.6)';
    c.fillText(lines[li], 58, 440 + li*lineStep0);
  }
  var lastLineY0 = 440 + Math.max(0, lines.length - 1) * lineStep0;
  /* 战绩卡里带一条本局 DPS 走势：单看数字不如看曲线，一眼知道第几波崩的 */
  var hz = (G.hist && G.hist.length) ? G.hist.slice(-12) : [];
  var chartTop0 = Math.max(640, lastLineY0 + 28);
  var chartBot0 = chartTop0 + 66;
  if (hz.length > 1){
    var dvMax = 1, bx0 = 56, bx1 = W-56, by0 = chartTop0, by1 = chartBot0;
    for (var hi=0; hi<hz.length; hi++) dvMax = Math.max(dvMax, hz[hi].dps || 0);
    c.font = '500 18px ' + FFSANS; c.fillStyle = 'rgba(234,223,196,.45)';
    c.fillText(L('DPS 走势（最近 12 波）','DPS trend (last 12 waves)'), bx0, by0 - 12);
    var bw2 = (bx1 - bx0) / hz.length;
    for (var hj=0; hj<hz.length; hj++){
      var hh = Math.max(2, (hz[hj].dps || 0) / dvMax * (by1 - by0));
      c.fillStyle = hj === hz.length - 1 ? 'rgba(200,162,78,.85)' : 'rgba(127,179,160,.45)';
      c.fillRect(bx0 + hj*bw2 + 1, by1 - hh, Math.max(2, bw2 - 4), hh);
    }
  }
  var fy0 = (hz.length > 1) ? (chartBot0 + 18) : (lastLineY0 + 24);
  c.strokeStyle = 'rgba(200,162,78,.18)'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(56, fy0); c.lineTo(W-56, fy0); c.stroke();
  c.font = '500 22px ' + FFSANS; c.fillStyle = 'rgba(234,255,248,.5)';
  c.fillText(L('星核 +','Cores +') + (G.lastCore || 0), 58, fy0 + 46);
  var d = new Date();
  c.fillText((d.getFullYear()) + '.' + ('0'+(d.getMonth()+1)).slice(-2) + '.' + ('0'+d.getDate()).slice(-2), 58, fy0 + 86);
  c.font = '700 26px ' + FFSANS; c.fillStyle = P.am;
  c.fillText('fornow330.github.io/cutting', 58, 940);
  c.font = '500 20px ' + FFSANS; c.fillStyle = 'rgba(234,223,196,.45)';
  c.fillText(L('割草 · 塔防 · 无限波次','Horde Tide · Tower Defense · Endless Waves'), 58, 978);

  var url = cv.toDataURL('image/png');
  var ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(4,8,10,.92);z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:18px';
  ov.innerHTML = '<img src="' + url + '" style="max-width:92%;max-height:74%;border-radius:10px;border:1px solid rgba(200,162,78,.2)">'
    + '<a download="' + L('怪潮战绩.png','horde-run.png') + '" href="' + url + '" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#c8a24e;color:#1c1710;font:600 15px sans-serif;text-decoration:none">' + L('保存战绩卡','Save Card') + '</a>'
    + '<button style="padding:10px 18px;border-radius:8px;border:1px solid rgba(234,223,196,.3);background:transparent;color:#eadfc4;font:500 14px sans-serif">' + L('关闭','Close') + '</button>';
  ov.querySelector('button').addEventListener('click', function(){ ov.remove(); });
  document.body.appendChild(ov);
}
bind('btnShareCard', function(){ makeShareCard(); });
bind('btnCopyRun', function(){
  var g = G; if (!g || !g.player) return;
  var dl = (DIFF[g.diff && g.diff.key] || DIFF.normal);
  var dNameCp = EN_LANG ? (enName('diff', (g.diff && g.diff.key) || 'normal') || dl.name || 'Normal')
                        : (dl.name || '普通');
  var txt = EN_LANG
    ? ('HORDE TIDE · ' + dNameCp
      + ' · Wave ' + g.wave
      + ' · Lv ' + g.player.level
      + ' · ' + g.kills + ' kills'
      + ' · survived ' + Math.floor(g.time) + 's'
      + (g.comboBest ? ' · best streak ' + g.comboBest : '')
      + ((g.cycle || 1) > 1 ? ' · cycle ' + g.cycle : '')
      + (g.mods && g.mods.length ? ' · ' + g.mods.length + ' mutations' : ''))
    : ('怪潮幸存者 · ' + dNameCp
      + ' · 第 ' + g.wave + ' 波'
      + ' · Lv ' + g.player.level
      + ' · 击杀 ' + g.kills
      + ' · 存活 ' + Math.floor(g.time) + ' 秒'
      + (g.comboBest ? ' · 最高连杀 ' + g.comboBest : '')
      + ((g.cycle || 1) > 1 ? ' · 第 ' + g.cycle + ' 周目' : '')
      + (g.mods && g.mods.length ? ' · 异变 ' + g.mods.length + ' 条' : ''));
  try{
    if (navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(txt).then(function(){ toast(EN_LANG ? 'Run copied — paste anywhere' : '战绩已复制，可直接粘贴分享'); },
        function(){ window.prompt(EN_LANG ? 'Copy this run' : '复制下面这段战绩', txt); });
    } else window.prompt(EN_LANG ? 'Copy this run' : '复制下面这段战绩', txt);
  }catch(e){ try{ window.prompt(EN_LANG ? 'Copy this run' : '复制下面这段战绩', txt); }catch(_){} }
});
bind('btnResume', togglePause);
var _homeArm = 0;
bind('btnHome', function(){
  /* 手滑碰到就会当场结算、这局的连杀星核与进度直接落定，改成两下确认 */
  var risky = !!(G && G.state !== 'menu' && G.state !== 'over' && (G.kills > 0 || G.time > 10));
  if (risky && Date.now() - _homeArm > 2000){
    _homeArm = Date.now();
    toast(EN_LANG ? 'Tap Back to Menu again = settle and abandon this run' : '再点一次「返回主菜单」＝结算并放弃本局');
    return;
  }
  _homeArm = 0;
  goHome();
});
bind('btnRevive', reviveRun);
bind('btnPause', togglePause);
bind('btnSpeed', function(){ cycleSpeed(1); });
bind('btnAim', cycleAimMode);
applySpeedLabel();
applyAimLabel();
bind('btnQuit', function(){
  /* 只有主线局才清续局点：每日挑战本来就不该动主线存档 */
  /* persist 这个函数根本不存在，ReferenceError 会被 catch 吞掉，导致续局点只清了内存、没落盘 */
  try{ if (!(G && (G.daily || G.practice))){ S.checkpoint = null; saveNow(true); } }catch(e){}
  goHome();
});


document.getElementById('segDiff').addEventListener('click', function(ev){
  var d = ev.target.getAttribute('data-d');
  if (!d) return;
  S.diff = d; saveNow(); renderMenu(); sfx('ui');
});

/* ==== v125：存档压缩 / 文件导入导出 ==== */
function saveB64Legacy(obj){
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
}
function bytesToB64Url(u8){
  var s = '';
  for (var i=0;i<u8.length;i+=8192){
    s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i+8192, u8.length)));
  }
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function b64UrlToBytes(str){
  var s = String(str || '').replace(/\s+/g,'').replace(/-/g,'+').replace(/_/g,'/');
  while (s.length % 4) s += '=';
  var bin = atob(s);
  var u8 = new Uint8Array(bin.length);
  for (var i=0;i<bin.length;i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
function packSaveText(obj){
  var json;
  try{ json = JSON.stringify(obj); }catch(e){ return Promise.reject(e); }
  if (!json) return Promise.resolve('');
  var C = window.CompressionStream;
  if (!C) return Promise.resolve('HT0.' + saveB64Legacy(obj));
  var bytes = new TextEncoder().encode(json);
  function zip(fmt, prefix){
    return Promise.resolve().then(function(){
      return new Response(new Blob([bytes]).stream().pipeThrough(new C(fmt))).arrayBuffer();
    }).then(function(buf){ return prefix + bytesToB64Url(new Uint8Array(buf)); });
  }
  return zip('deflate-raw','HT2.').catch(function(){
    return zip('deflate','HT3.');
  }).catch(function(){ return 'HT0.' + saveB64Legacy(obj); });
}
function unpackSaveText(text){
  var t = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!t) return Promise.reject(new Error('empty save'));
  if (t.charAt(0) === '{'){
    try{ return Promise.resolve(JSON.parse(t)); }catch(e){ return Promise.reject(e); }
  }
  var fmt = '', prefix = '';
  if (t.slice(0,4) === 'HT2.'){ fmt = 'deflate-raw'; prefix = 'HT2.'; }
  else if (t.slice(0,4) === 'HT3.'){ fmt = 'deflate'; prefix = 'HT3.'; }
  else if (t.slice(0,4) === 'HT0.'){ prefix = 'HT0.'; }
  if (fmt){
    var D = window.DecompressionStream;
    if (!D) return Promise.reject(new Error('no DecompressionStream'));
    return Promise.resolve().then(function(){
      return new Response(new Blob([b64UrlToBytes(t.slice(4))]).stream().pipeThrough(new D(fmt))).arrayBuffer();
    }).then(function(buf){ return JSON.parse(new TextDecoder().decode(buf)); });
  }
  var body = prefix ? t.slice(4) : t;
  try{
    return Promise.resolve(JSON.parse(decodeURIComponent(escape(atob(body.replace(/\s+/g,''))))));
  }catch(e){ return Promise.reject(e); }
}
function askExportScope(){
  return window.confirm(EN_LANG
    ? 'Export stats only?\nOK = stats only (base levels, characters, skins stay here)\nCancel = full save'
    : '只导出战绩？\n确定 = 只导战绩（基地等级/角色/皮肤留在本机）\n取消 = 完整存档');
}
function exportSaveObj(statOnly){
  if (!statOnly) return S;
  return { v: S.v, stats: S.stats, runs: S.runs, runsCap: S.runsCap, best: S.best, bestCy: S.bestCy,
           bestByDiff: S.bestByDiff, gradeByDiff: S.gradeByDiff, cycBest: S.cycBest,
           monKills: S.monKills, bossBook: S.bossBook, modSeen: S.modSeen, modBest: S.modBest,
           ach: S.ach, achPaid: S.achPaid, quests: S.quests,
           today: S.today, streak: S.streak, charBest: S.charBest, coreEarned: S.coreEarned,
           pickStats: S.pickStats, gradeBest: (S.set && S.set.gradeBest) || 'C',
           daily: S.daily, dailyHist: S.dailyHist, partial: 1 };
}
function downloadSaveText(txt, statOnly){
  var nm = (EN_LANG ? 'horde-tide-' : '怪潮幸存者-')
         + (statOnly ? (EN_LANG ? 'stats-' : '战绩-') : (EN_LANG ? 'save-' : '存档-'))
         + todayKey() + '.txt';
  var blob = new Blob([txt], {type:'text/plain;charset=utf-8'});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = nm; a.style.display = 'none';
  document.body.appendChild(a); a.click();
  setTimeout(function(){
    try{ URL.revokeObjectURL(url); }catch(e){}
    if (a.parentNode) a.parentNode.removeChild(a);
  }, 1200);
}
function importSaveObject(obj){
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('bad save');
  if (obj.v === undefined) obj.v = 2;
  if (obj.partial || (obj.stats && obj.core === undefined && obj.set === undefined)){
    /* 只导战绩会直接改内存里的 S，最后才写 localStorage。写入失败（配额满/隐私模式）
       时如果只 throw，页面上的战绩、成就已经变成“导入了一半”的状态，
       后续任何一次自动存档还会把它写进去。先留一份内存快照，写盘失败就回滚。 */
    var _prevSaveSnap = null;
    try{ _prevSaveSnap = JSON.stringify(S); }catch(e){}
    var keys = ['stats','runs','runsCap','best','bestCy','bestByDiff','gradeByDiff','cycBest','monKills','bossBook','modSeen','modBest','ach','achPaid','quests',
                'today','streak','charBest','coreEarned','pickStats','gradeBest','daily','dailyHist'];
    var _impAchKeys = [];
    for (var ki2=0; ki2<keys.length; ki2++){
      var kk2 = keys[ki2], vv2 = obj[kk2];
      if (vv2 === undefined) continue;
      if (kk2 === 'ach' && vv2 && typeof vv2 === 'object' && !Array.isArray(vv2)){
        S.ach = S.ach || {};
        /* 只认 true/1：手改/第三方文本里的 "false" 是字符串真值，直接写 true
           等于白送一个成就和它的星核奖励 */
        for (var ak2 in vv2){
          if (vv2[ak2] === true || vv2[ak2] === 1){ S.ach[ak2] = true; _impAchKeys.push(ak2); }
        }
        continue;
      }
      /* v147：achPaid 不能整块覆盖。只导战绩时本机已有成就不在导入文件里，
         覆盖后这些成就变成"已解锁但未领奖"，checkAch 会把本机奖励再发一遍。 */
      if (kk2 === 'achPaid' && vv2 && typeof vv2 === 'object' && !Array.isArray(vv2)){
        S.achPaid = S.achPaid || {};
        for (var ap2 in vv2){ if (vv2[ap2] === true || vv2[ap2] === 1) S.achPaid[ap2] = true; }
        continue;
      }
      /* gradeBest 存在 S.set 里，不能走通用 S[kk2]，否则会写到不存在的 S.gradeBest */
      if (kk2 === 'gradeBest'){
        if (S.set && ['C','B','A','S'].indexOf(vv2) >= 0) S.set.gradeBest = vv2;
        continue;
      }
      S[kk2] = vv2;
    }
    /* 旧版“只导战绩”文本不带 achPaid：把导入的成就标成已领，
       否则 checkAch 会把别人的成就奖励在本机重新发一遍 */
    if (obj.achPaid === undefined && _impAchKeys.length){
      S.achPaid = S.achPaid || {};
      for (var _iak=0; _iak<_impAchKeys.length; _iak++) S.achPaid[_impAchKeys[_iak]] = true;
    }
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); }
    catch(e){
      if (_prevSaveSnap){
        try{
          var _prevS = JSON.parse(_prevSaveSnap);
          if (_prevS && typeof _prevS === 'object' && !Array.isArray(_prevS)) S = _prevS;
        }catch(_){}
      }
      throw e;
    }
    loadSave(); saveNow(); renderMenu(); renderSettings(); applyAimLabel();
    try{ applyHand(); applySpeedLabel(); applyAimLabel(); resize(); }catch(e){}
    try{ checkAch(); renderCodex(); }catch(e){}
    return 'partial';
  }
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(obj)); } catch(e){ throw e; }
  loadSave(); saveNow(); applySkin(); renderMenu(); renderSettings(); renderCodex();
  try{ applyHand(); applySpeedLabel(); applyAimLabel(); resize(); bgmApply(); }catch(e){}
  try{ checkAch(); }catch(e){}
  return 'full';
}
function applyAchievementMerge(achObj){
  if (!achObj || typeof achObj !== 'object') throw new Error('bad achievements');
  var _aOk = {};
  for (var _ai3=0; _ai3<ACH.length; _ai3++) _aOk[ACH[_ai3].id] = 1;
  /* 先统计、再确认、最后写入：原来的顺序是先改 S.ach 再 confirm，
     用户点"取消"时内存里的 S.ach 已经被污染，之后任何一次自动存档都会把"没确认的成就"写进本地。 */
  var _acN = 0;
  if (achObj.ach && typeof achObj.ach === 'object'){
    for (var _aak in achObj.ach){ if (_aOk[_aak] && (achObj.ach[_aak] === true || achObj.ach[_aak] === 1)) _acN++; }
  }
  if (!_acN){ toast(EN_LANG ? 'No achievements in this save text' : '这段文本里没有可合并的成就'); return; }
  if (!window.confirm(EN_LANG
    ? ('Merge ' + _acN + ' achievements? Best-wave/run records in the text are ignored.')
    : ('将合并 ' + _acN + ' 个成就，文本里的最佳波次/战绩不会导入，本机纪录保持不变。确定？'))) return;
  /* 写盘失败（配额满/隐私模式）时，上面已经写进内存的成就不能留在 S 里，
     否则下一次自动存档会把“没写成功的合并”带进本地。先留快照。 */
  var _prevAchMergeSnap = null;
  try{ _prevAchMergeSnap = JSON.stringify(S); }catch(e){}
  if (achObj.ach && typeof achObj.ach === 'object'){
    S.ach = S.ach || {};
    for (var _aak2 in achObj.ach){
      if (_aOk[_aak2] && (achObj.ach[_aak2] === true || achObj.ach[_aak2] === 1)) S.ach[_aak2] = true;
    }
  }
  if (achObj.achPaid && typeof achObj.achPaid === 'object'){
    S.achPaid = S.achPaid || {};
    for (var _apk in achObj.achPaid){
      if (achObj.achPaid[_apk] !== true && achObj.achPaid[_apk] !== 1) continue;
      var _apKnown = false;
      for (var _apj=0; _apj<ACH.length; _apj++){ if (ACH[_apj].id === _apk){ _apKnown = true; break; } }
      if (_apKnown && S.ach && S.ach[_apk]) S.achPaid[_apk] = true;
    }
  }
  var _coreBefore = S.core || 0;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); }
  catch(e){
    if (_prevAchMergeSnap){ try{ S = JSON.parse(_prevAchMergeSnap); }catch(_e2){} }
    throw e;
  }
  loadSave(); saveNow(); renderMenu(); renderSettings(); applyAimLabel();
  try{ checkAch(); renderCodex(); }catch(e){}
  var _coreGain = (S.core || 0) - _coreBefore;
  toast(EN_LANG
    ? ('Achievements merged · records untouched' + (_coreGain > 0 ? (' · +' + _coreGain + ' Cores from unlocks') : ''))
    : ('成就已合并 · 战绩未改动' + (_coreGain > 0 ? (' · 补发 ' + _coreGain + ' 星核') : '')));
}

var screenRoot = document.getElementById('ui');
screenRoot.addEventListener('click', function(ev){
  var tb = ev.target.closest ? ev.target.closest('[data-tab]') : null;
  if (tb && S.set){
    S.set.lastTab = tb.getAttribute('data-tab');
    try{ saveNow(); }catch(e){}
    /* 长按"怪物"页签 = 把记住的页签复位成默认。只在第一次点击时挂一次，
       原来每次点击都 addEventListener({once:true})，连点几次后长按会叠加多个定时器。 */
    if (tb.getAttribute('data-tab') === 'mon' && !tb._lpBound){
      tb._lpBound = 1;
      var lp4 = null;
      var _lpClear = function(){ if (lp4){ clearTimeout(lp4); lp4 = null; } };
      tb.addEventListener('pointerdown', function(){
        _lpClear();
        lp4 = setTimeout(function(){
          lp4 = null;
          if (S.set){ S.set.lastTab = 'mon'; try{ saveNow(); }catch(e){} }
          toast(EN_LANG ? 'default tab restored' : '已复位为默认页签');
        }, 600);
      });
      tb.addEventListener('pointerup', _lpClear);
      tb.addEventListener('pointerleave', _lpClear);
      tb.addEventListener('pointercancel', _lpClear);
    }
  }
  if (!tb) return;
  var tab = tb.getAttribute('data-tab');
  var tabs = document.querySelectorAll('#codexTabs button');
  for (var ti=0; ti<tabs.length; ti++) tabs[ti].classList.toggle('on', tabs[ti] === tb);
  var panes = document.querySelectorAll('#scrCodex .tabpane');
  for (var pi=0; pi<panes.length; pi++) panes[pi].style.display = (panes[pi].getAttribute('data-pane') === tab) ? 'block' : 'none';
}, true);


screenRoot.addEventListener('input', function(ev){
  var t = ev.target;
  if (t && t.getAttribute && t.getAttribute('data-vol')) setVolume(t.value);
  if (t && t.getAttribute && t.getAttribute('data-volbgm')){
    setVolumeBgm(t.value);
    /* BGM 没在播时拖滑杆听不到任何变化：给一段短试听，按新音量走 music 通道 */
    if (!(S.set.bgm && G && G.state === 'playing')){
      var _pvT = Date.now();
      if (!window.__bgmPrevT || _pvT - window.__bgmPrevT > 260){ window.__bgmPrevT = _pvT; tone(523, 0.16, 'sine', 0.05, true, false, true); }
    }
  }
  if (t && t.getAttribute && t.getAttribute('data-pad')) setPadSens(t.value);
});

screenRoot.addEventListener('click', function(ev){
  var t = ev.target;
  /* 每日柱状图：标签只有 MM-DD，点击给出完整日期与波次，跨年也能确认 */
  if (t && t.getAttribute && t.getAttribute('data-dhsort')){
    DH_SORT = (DH_SORT + 1) % 3;
    S.set.dhSort = DH_SORT;
    saveNow(); renderStats();
    return;
  }
  if (t && t.getAttribute && t.getAttribute('data-dhundel')){
    if (!_dhUndo) return;
    var _dhN = _dhUndo.hist.length;
    S.dailyHist = _dhUndo.hist;
    if (S.daily && S.daily.date === _dhUndo.date) S.daily.best = _dhUndo.best;
    _dhUndo = null;
    saveNow(); renderStats(); renderMenu();
    toast(EN_LANG ? ('Daily history restored · ' + _dhN + ' entries') : ('每日历史已恢复 · ' + _dhN + ' 条'));
    return;
  }
  if (t && t.getAttribute && t.getAttribute('data-legal')){ openLegal(); return; }
  if (t && t.getAttribute && t.getAttribute('data-legalclose')){ closeLegal(); return; }
  if (t && t.getAttribute && t.getAttribute('data-dhfold')){
    var _dtl = t.closest ? t.closest('details') : null;
    if (_dtl) _dtl.open = false;
    var _sd = document.getElementById('scrStats');
    if (_sd) _sd.scrollTop = 0;
    var _db = document.getElementById('statsDaily');
    if (_db && _db.scrollIntoView) _db.scrollIntoView({block:'start'});
    return;
  }
  if (t && t.getAttribute && t.getAttribute('data-dhclear')){
    if (window.confirm(EN_LANG ? 'Clear all daily best history? Today\'s best tag is also reset; run records stay.' : '清空全部每日最佳历史？今日最佳标签也会归零，战绩记录保留。')){
      _dhUndo = { hist: (S.dailyHist || []).map(function(h1){ return { d: h1.d, best: h1.best }; }), best: (S.daily && S.daily.best) || 0, date: (S.daily && S.daily.date) || '' };
      S.dailyHist = [];
      /* 菜单“今日最佳”读的是 S.daily.best：只清历史会留下两个口径不一致 */
      if (S.daily && S.daily.date === todayKey()) S.daily.best = 0;
      saveNow(); renderStats(); renderMenu();
      toast(EN_LANG ? 'Daily history cleared' : '每日历史已清空');
    }
    return;
  }
  var _dhBar = t && t.closest ? t.closest('[data-dhdate]') : null;
  if (_dhBar){
    var _dhD = _dhBar.getAttribute('data-dhdate') || '';
    var _dhB = _dhBar.getAttribute('data-dhbest') || '0';
    toast(EN_LANG ? (_dhD + ' · best ' + _dhB) : (_dhD + ' · 最佳 ' + _dhB + ' 波'));
    return;
  }
  var scr = t.getAttribute && t.getAttribute('data-scr');
  if (scr){
    sfx('ui');
    if (scr === 'scrMeta') renderMeta();
    if (scr === 'scrChars') renderChars();
    if (scr === 'scrCodex') renderCodex();
    if (scr === 'scrStats') renderStats();
    if (scr === 'scrSet') renderSettings();
    showScreen(scr);
    return;
  }
  var back = t.getAttribute && t.getAttribute('data-back');
  if (back){
    sfx('ui');
    /* 从升级界面进图鉴调整锁定后，返回要回到选卡而不是主菜单 */
    if (back === 'scrMenu' && G && G.state === 'levelup'){
      renderPicks(pendingPicks);
      showScreen('scrLevel');
      return;
    }
    if (back === 'scrMenu') renderMenu();
    showScreen(back);
    return;
  }
  var buy = t.getAttribute && t.getAttribute('data-buy');
  if (buy){
    var m = null;
    for (var i=0;i<META.length;i++) if (META[i].id === buy) m = META[i];
    /* 旧 DOM/被外部脚本改过的 data-buy 可能带一个不存在的 id：metaCost(m,lv)
       会直接读 m.cost，m 为 null 时整段点击处理抛异常，连按钮都不响应。 */
    if (!m) return;
    var lv = S.up[buy] || 0;
    var cost = metaCost(m, lv);
    if (lv >= metaCap(m)){ toast(EN_LANG ? 'Max level' : '已满级'); return; }
    if (S.core >= cost){
      S.core -= cost; S.up[buy] = lv + 1; saveNow(); renderMeta(); sfx('coin');
    } else {
      toast(EN_LANG ? 'Not enough Cores' : '星核不足');
    }
    return;
  }
  var unlock = t.getAttribute && t.getAttribute('data-unlock');
  if (unlock){
    var ch = CHARS[unlock];
    if (!ch) return;
    if (S.chars[unlock]){ toast(EN_LANG ? 'Already unlocked' : '已解锁'); return; }
    if (S.core >= ch.cost){
      S.core -= ch.cost; S.chars[unlock] = true; S.char = unlock;
      var ares = null; try{ ares = checkAch(true); }catch(e){}
      saveNow(); renderChars(); sfx('coin');
      toast((EN_LANG ? ('Unlocked: ' + ch.name + ' · now active') : ('已解锁：' + ch.name + ' · 已切换出战'))
        + (ares && ares[0] && ares[0].length ? ((EN_LANG ? ' · Achievement: ' : ' · 成就：') + ares[0].join(' / ')) : '')
        + (ares && ares[1] ? (EN_LANG ? (' · +' + ares[1] + ' Cores') : (' · +' + ares[1] + ' 星核')) : ''));
    } else toast(EN_LANG ? 'Not enough Cores' : '星核不足');
    return;
  }
  var pick = t.getAttribute && t.getAttribute('data-char');
  if (pick){
    /* 只接受已经解锁的角色：旧页面/手改 DOM 传进来的锁定角色不能直接写进 S.char，
       否则 startRun 会拿一个未拥有的角色开局。 */
    if (!CHARS[pick] || !S.chars[pick]) return;
    S.char = pick; saveNow(); renderChars(); sfx('ui'); return;
  }

  var sk = t.getAttribute && t.getAttribute('data-skin-choice');
  if (sk){
    SKIN = sk;
    try { localStorage.setItem(SKIN_STORE, sk); } catch(e){}
    applySkin();
applyHand();
try{ streakTick(); }catch(e){}
renderSettings(); renderMenu(); sfx('ui');
    return;
  }
  var lang = t.getAttribute && t.getAttribute('data-lang');
  if (lang){
    try { localStorage.setItem('gz_lang', lang); } catch(e){}
    /* 切语言要整页刷新：暂停/选卡/商店时也必须先落盘，否则刷新就等于丢这一局。
       saveCheckpoint 内部会按状态自行判断，这里强制写盘一次 */
    try { saveCheckpoint(true, true); } catch(e){}
    location.reload();
    return;
  }
  if (t.getAttribute && t.getAttribute('data-save-exp')){
    var statOnly = askExportScope();
    packSaveText(exportSaveObj(statOnly)).then(function(expTxt){
      var okMsg = (statOnly ? (EN_LANG ? 'Stats copied' : '战绩已复制') : (EN_LANG ? 'Save copied' : '存档已复制'))
                + ' · ' + expTxt.length + (EN_LANG ? ' chars' : ' 字符');
      if (navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(expTxt).then(function(){ toast(okMsg); },
          function(){ window.prompt(EN_LANG ? 'Copy this save text' : '复制下面这段存档', expTxt); });
      } else window.prompt(EN_LANG ? 'Copy this save text' : '复制下面这段存档', expTxt);
    }).catch(function(){ toast(EN_LANG ? 'Export failed' : '导出失败'); });
    return;
  }
  if (t.getAttribute && t.getAttribute('data-save-expfile')){
    var statOnlyF = askExportScope();
    packSaveText(exportSaveObj(statOnlyF)).then(function(expTxt){
      downloadSaveText(expTxt, statOnlyF);
      toast((statOnlyF ? (EN_LANG ? 'Stats file exported' : '战绩文件已导出') : (EN_LANG ? 'Save file exported' : '存档文件已导出'))
        + ' · ' + expTxt.length + (EN_LANG ? ' chars' : ' 字符'));
    }).catch(function(){ toast(EN_LANG ? 'Export failed' : '导出失败'); });
    return;
  }
  if (t.getAttribute && t.getAttribute('data-save-ach')){
    /* 只合并成就与解锁：换设备时不想让旧设备的战绩/最佳波次盖掉本机纪录 */
    var achInp = window.prompt(EN_LANG ? 'Paste save text (merge achievements only)' : '粘贴存档文本（只合并成就，不动本机战绩）');
    if (!achInp) return;
    unpackSaveText(achInp).then(function(achObj){ applyAchievementMerge(achObj); })
      .catch(function(){ toast(EN_LANG ? 'Merge failed' : '合并失败，检查存档文本'); });
    return;
  }
  if (t.getAttribute && t.getAttribute('data-save-imp')){
    var inp = window.prompt(EN_LANG
      ? 'Paste save text (full save overwrites progress; stats text only imports records)'
      : '粘贴存档文本（完整存档会覆盖当前进度；战绩文本只导入战绩，本机战绩按文件覆盖）');
    if (!inp) return;
    unpackSaveText(inp).then(function(obj){
      var res = importSaveObject(obj);
      toast(res === 'partial'
        ? (EN_LANG ? 'Stats imported · local records replaced by the file' : '战绩已导入 · 本机战绩按文件覆盖')
        : (EN_LANG ? 'Save imported · missing fields restored' : '存档已导入 · 缺失字段已补默认'));
    }).catch(function(){ toast(EN_LANG ? 'Bad or outdated save text' : '存档格式不对或版本过旧'); });
    return;
  }
  if (t.getAttribute && t.getAttribute('data-save-impfile')){
    var fi = document.createElement('input');
    fi.type = 'file';
    fi.accept = '.txt,.json,.gzs,text/plain,application/json';
    fi.style.display = 'none';
    var cleanFile = function(){ if (fi.parentNode) fi.parentNode.removeChild(fi); };
    fi.onchange = function(){
      var f = fi.files && fi.files[0];
      if (!f){ cleanFile(); return; }
      /* 存档文件正常只有几百 KB；超大文件先读进内存再解包会直接卡死浏览器 */
      if (f.size > 8 * 1024 * 1024){
        toast(EN_LANG ? 'Save file too large (over 8 MB)' : '存档文件过大（超过 8MB）');
        cleanFile(); return;
      }
      var rd = new FileReader();
      rd.onload = function(){
        unpackSaveText(String(rd.result || '')).then(function(obj){
          /* 先解包再确认：只导战绩的文件不会动基地等级/角色/皮肤，
             原来一律提示“会覆盖当前进度”，玩家会以为连局外成长一起清掉。 */
          var _partFile = !!(obj && (obj.partial || (obj.stats && obj.core === undefined && obj.set === undefined)));
          if (!window.confirm(_partFile
            ? (EN_LANG ? ('Import stats file "' + f.name + '"? Local records will be replaced by the file; base upgrades, survivors and skins stay. Achievements are merged.')
                        : ('导入战绩文件「' + f.name + '」？本机战绩记录会按文件覆盖，基地强化、角色和皮肤保持不变，成就合并。'))
            : (EN_LANG ? ('Import save file "' + f.name + '"? Current progress will be overwritten.')
                        : ('导入存档文件「' + f.name + '」？会覆盖当前进度。')))){
            cleanFile(); return;
          }
          var res = importSaveObject(obj);
          toast(res === 'partial'
            ? (EN_LANG ? 'Stats file imported · local records replaced' : '战绩文件已导入 · 本机战绩按文件覆盖')
            : (EN_LANG ? 'Save file imported' : '存档文件已导入'));
          cleanFile();
        }).catch(function(){ toast(EN_LANG ? 'Bad or outdated save file' : '存档文件格式不对或版本过旧'); cleanFile(); });
      };
      rd.onerror = function(){ toast(EN_LANG ? 'Could not read the file' : '无法读取文件'); cleanFile(); };
      rd.readAsText(f, 'utf-8');
    };
    document.body.appendChild(fi);
    fi.click();
    return;
  }
  if (t.getAttribute && t.getAttribute('data-save-wipe')){
    if (window.confirm(EN_LANG ? 'Clear all save data? Cores, upgrades and survivor unlocks will be lost.'
                               : '确定清除全部存档？星核、强化、角色解锁都会丢失。')){
      try{ localStorage.removeItem(SAVE_KEY); }catch(e){}
      loadSave(); saveNow(); applySkin(); renderMenu(); renderSettings(); applySpeedLabel(); applyAimLabel();
      /* v77：清档把 AUTOQ 档位清了，但画布不会自己重排，仍停在降档的 312×675；
         补一次 resize 才会回到满分辨率 */
      try{ resize(); }catch(e){}
      toast(EN_LANG ? 'Save cleared' : '存档已清除');
    }
    return;
  }
  var lku = t.getAttribute && t.getAttribute('data-lockupg');
  if (lku){
    S.set.lockUpg = S.set.lockUpg || {};
    var nowLock = !S.set.lockUpg[lku];
    S.set.lockUpg[lku] = nowLock;
    saveNow();
    sfx('ui');
    var uname = lku;
    for (var ui2=0; ui2<UPG.length; ui2++) if (UPG[ui2].id === lku) uname = UPG[ui2].name;
    toast(EN_LANG ? ((nowLock ? 'Locked · ' : 'Unlocked · ') + uname)
                  : ((nowLock ? '已锁定 · ' : '已解锁 · ') + uname));
    renderCodex();
    return;
  }
  if (t.getAttribute && t.getAttribute('data-autoq')){
    S.set.autoQ = !(S.set.autoQ !== false);
    AUTOQ.slow = 0; AUTOQ.fast = 0;
    /* 关掉自动降档必须把已降的档位一起清掉并重排画布：
       否则开关显示“关”，画布分辨率仍卡在 L1~L3，看起来怎么关都糊 */
    if (S.set.autoQ === false){ AUTOQ.lv = 0; AUTOQ.on = false; try{ resize(); }catch(e){} }
    saveNow(); renderSettings(); sfx('ui');
    return;
  }
  if (t.getAttribute && t.getAttribute('data-safe-reset')){
    SAFEQ.lv = 0; SAFEQ.crashes = 0; SAFEQ.clean = 0;
    safeWrite();
    try{ resize(); }catch(e){}
    renderSettings();
    toast(EN_LANG ? 'Safe mode off' : '安全模式已关闭');
    return;
  }
  if (t.getAttribute && t.getAttribute('data-qreset')){
    AUTOQ.lv = 0; AUTOQ.on = false; AUTOQ.slow = 0; AUTOQ.fast = 0; AUTOQ.cool = Date.now() + 60000;
    try{ resize(); }catch(e){}
    sfx('ui');
    toast(EN_LANG ? 'Quality reset to full' : '已恢复满画质');
    renderSettings();
    return;
  }
  if (t.getAttribute && t.getAttribute('data-set-reset')){
    /* 只重置"手感/画质/音效"这类开关，不动战绩、基地等级与解锁 */
    /* 只回到默认"手感"，进度类字段必须原样留着：
       以前这里整块替换，cycle 被打回 1、hellClear 被抹掉可以重领地狱首通、lockUpg/upgFilter 全清 */
    var _dset = defaultSave().set;
    _dset.cycle = (S.set && S.set.cycle) || 1;
    _dset.hellClear = S.set && S.set.hellClear;
    _dset.lockUpg = (S.set && S.set.lockUpg) || null;
    _dset.upgFilter = S.set && S.set.upgFilter;
    _dset.menOpen = S.set && S.set.menOpen;
    /* 这几项不是"手感开关"：历史最佳评级是战绩、搜索历史/页签是使用记录，被重置等于丢进度 */
    _dset.gradeBest = S.set && S.set.gradeBest;
    _dset.qHist = (S.set && S.set.qHist) || [];
    _dset.lastQ = S.set && S.set.lastQ;
    _dset.lastTab = S.set && S.set.lastTab;
    _dset.achFilter = S.set && S.set.achFilter;
    _dset.tipWaveSeen = S.set && S.set.tipWaveSeen;
    _dset.bgmSet = true;
    S.set = _dset;
    saveNow();
    try { bgmApply(); } catch(e){}
    /* 单手模式是 body 上的 class，不重新 apply 就会一直停在侧边布局；
       自动降档的级别也不在 set 里，只归零开关等于画质回不去 */
    try { applyHand(); } catch(e){}
    AUTOQ.lv = 0; AUTOQ.on = false; AUTOQ.slow = 0; AUTOQ.fast = 0; AUTOQ.cool = Date.now() + 60000;
    try { resize(); } catch(e){}
    /* 只导战绩写进来的 "0"/"false" 字符串在真值判断下都是“开”，筛选会莫名生效 */
  S.set.achFilter = (S.set.achFilter === 1 || S.set.achFilter === '1' || S.set.achFilter === true) ? 1 : 0;
  ACH_F = S.set.achFilter ? 1 : 0;
    renderSettings();
    toast(EN_LANG ? 'Settings restored to defaults' : '设置已恢复默认');
    return;
  }
  var setk = t.getAttribute && t.getAttribute('data-set');
  if (setk){
    S.set[setk] = !S.set[setk];
    saveNow();
    /* 单手模式立刻把按钮挪走，别等下一次进战斗 */
    if (setk === 'hand'){ try{ applyHand(); }catch(e){} }
    /* 省电模式改的是渲染分辨率，必须立刻重排画布，否则要等下一次转屏才生效 */
    if (setk === 'eco') resize();
    /* 用户自己拨过震动开关：之后系统级"减少动态效果"变化不再覆盖他的选择 */
    if (setk === 'shakeOff') S.set.shakeManual = true;
    /* 首次拨动音乐开关不能把用户的选择改回去：原来这里无条件把 bgm 置 true，
       默认开着的状态下第一次点“关”等于没点，必须再点一次才生效 */
    if (setk === 'bgm' && S && S.set){ S.set.bgmSet = true; saveNow(); }
bgmApply();
    if (setk === 'sfx' && S.set.sfx) sfx('ui');
    renderSettings();
    return;
  }
  if (t.closest && t.closest('[data-arminfo]')){
    var pp0 = null;
    try{ pp0 = G && G.player; }catch(e){}
    var curTxt = '';
    if (pp0 && pp0.hpMax){
      var ehp0 = Math.round(pp0.hpMax / armorTaken(pp0.armor));
      curTxt = EN_LANG ? (' · now EHP ' + ehp0) : ('；当前 ' + Math.round(pp0.hpMax) + ' 血 → ' + ehp0 + ' 等效血');
    }
    toast(EN_LANG
      ? ('EHP = HP / (1 - cut); 60% cap makes 100 HP worth 250' + curTxt)
      : ('等效血 = 血量 ÷（1 − 减伤）；封顶 60% 时 100 血 = 250 等效血' + curTxt));
    return;
  }
  if (t.getAttribute && t.getAttribute('data-dmgsz')){
    var dzv = t.getAttribute('data-dmgsz');
    S.set.dmgSize = (dzv === 'auto') ? 'auto' : (parseFloat(dzv) || 1);
    saveNow(); renderSettings(); return;
  }
  if (t.getAttribute && t.getAttribute('data-uiz')){
    var uz = parseInt(t.getAttribute('data-uiz'), 10);
    S.set.uiScale = (uz === 100) ? 1 : (uz / 100);
    saveNow(); resize(); renderSettings(); return;
  }
  if (t.getAttribute && t.getAttribute('data-viblv')){
    S.set.vibLv = parseInt(t.getAttribute('data-viblv'), 10) || 1;
    saveNow(); renderSettings();
    if (S.set.vib && navigator.vibrate) navigator.vibrate(14 + 14 * S.set.vibLv);
    return;
  }
  if (t.getAttribute && t.getAttribute('data-fps')){
    S.set.fpsCap = parseInt(t.getAttribute('data-fps'), 10) || 0;
    saveNow(); renderSettings(); return;
  }
  if (t.getAttribute && t.getAttribute('data-vol')){
    setVolume(t.value);
    return;
  }
  if (t.getAttribute && t.getAttribute('data-volbgm')){
    setVolumeBgm(t.value);
    return;
  }
  if (t.getAttribute && t.getAttribute('data-hud')){
    S.set.hudInfo = !S.set.hudInfo; saveNow(); renderSettings(); return;
  }
  if (t.getAttribute && t.getAttribute('data-eco')){
    S.set.eco = !S.set.eco; saveNow(); resize(); renderSettings(); return;
  }
  if (t.getAttribute && t.getAttribute('data-stick')){
    S.set.stick = (S.set.stick === 'fixed') ? 'float' : 'fixed';
    saveNow(); renderSettings(); return;
  }
  if (t.getAttribute && t.getAttribute('data-pad')){
    setPadSens(t.value);
    return;
  }
  if (t.getAttribute && t.getAttribute('data-volhit')){
    S.set.volHit = Math.max(0, Math.min(1, parseInt(t.value,10)/100));
    saveNow();
    return;
  }
  if (t.getAttribute && t.getAttribute('data-keys')){
    var order = ['both','wasd','arrow','numpad'];
    var ci = order.indexOf(S.set.keys || 'both');
    S.set.keys = order[(ci + 1) % order.length];
    saveNow(); renderSettings(); sfx('ui');
    return;
  }
  if (t.getAttribute && t.getAttribute('data-tth')){
    S.set.takenTh = parseInt(t.getAttribute('data-tth'), 10) || 50;
    saveNow(); renderSettings(); sfx('ui');
    return;
  }
  if (t.getAttribute && t.getAttribute('data-sjingle')){
    S.set.sGradeSfx = (S.set.sGradeSfx === false);
    saveNow(); renderSettings(); sfx('ui');
    return;
  }
  if (t.getAttribute && t.getAttribute('data-autodt')){
    S.set.autoDetail = !S.set.autoDetail;
    saveNow(); renderSettings();
    var ovc = document.getElementById('ovAutoChk');
    if (ovc) ovc.checked = !!S.set.autoDetail;
    sfx('ui');
    return;
  }
  if (t.getAttribute && t.getAttribute('data-quality')){
    S.set.quality = S.set.quality === 'high' ? 'low' : 'high';
    /* 用户手动拨了画质：自动降档必须让位，否则两秒后又被它改回去 */
    S.set.autoQ = false;
    /* 只关开关不够：AUTOQ.lv 还挂着之前的降档级别，resize 依旧按 1.0/0.8 压分辨率，
       手动切回"高"看起来毫无变化，必须同时把自动降档的档位清掉 */
    AUTOQ.lv = 0; AUTOQ.on = false; AUTOQ.slow = 0; AUTOQ.fast = 0;
    resize();
    saveNow(); renderSettings(); sfx('ui');
    return;
  }
});

document.getElementById('btnReroll').addEventListener('click', function(){
  rerollPicks();
});
document.getElementById('btnSkipPick').addEventListener('click', function(){
  skipPicks();
});

document.getElementById('buildList').addEventListener('click', function(ev){
  if (!G || G.state !== 'shop') return;
  var t = ev.target.closest ? ev.target.closest('[data-sword]') : null;
  if (!t) return;
  var sp = 70 + (G.swords || 0)*80;
  if (coinNow() < sp){ toast(EN_LANG ? 'Not enough Gold' : '金币不足'); return; }
  /* 先加剑再扣钱：连点/按钮尚未移除时 addBlade 会因满 3 把拒绝，不能白扣金币 */
  if (!addBlade()) return;
  G.coins -= sp; renderShop();
  /* 飞剑也是商店交易：不立刻落档，买完刷新会连金币带剑一起回滚 */
  try{ saveCheckpoint(); }catch(e){}
});
document.getElementById('contracts').addEventListener('click', function(ev){
  var t = ev.target.closest ? ev.target.closest('[data-contract]') : null;
  if (!t) return;
  contractPick(t.getAttribute('data-contract'));
});
document.getElementById('shopList').addEventListener('click', function(ev){
  if (!G || G.state !== 'shop') return;
  var t = ev.target.closest ? ev.target.closest('[data-shop],[data-sword],[data-swordup]') : null;
  if (!t) return;
  if (t.hasAttribute('data-sword')){
    var sp = 70 + (G.swords || 0)*80;
    if (coinNow() < sp){ toast(EN_LANG ? 'Not enough Gold' : '金币不足'); return; }
    if (!addBlade()) return;
    G.coins -= sp; renderShop(); try{ saveCheckpoint(); }catch(e){}; return;
  }
  if (t.hasAttribute('data-swordup')){
    if (G.swordDmg){ toast(EN_LANG ? 'Blades already quenched' : '飞剑已淬锋'); return; }
    if ((G.swords || 0) < 3 || (G.shopSwordsAtOpen || 0) < 3){
      toast(EN_LANG ? 'Tempering unlocks at the next Supply Station' : '淬锋要等下一次补给站'); return;
    }
    if (coinNow() < 220){ toast(EN_LANG ? 'Not enough Gold' : '金币不足'); return; }
    if (!upgradeBlades()) return;
    G.coins -= 220; renderShop(); try{ saveCheckpoint(); }catch(e){}; return;
  }
  buyShopItem(parseInt(t.getAttribute('data-shop'), 10));
});
(function(){
  var soHost = document.getElementById('shopSort');
  if (!soHost) return;
  soHost.addEventListener('click', function(ev){
    var b2 = ev.target.closest ? ev.target.closest('[data-ssort]') : null;
    if (!b2) return;
    SHOP_SORT = parseInt(b2.getAttribute('data-ssort'), 10) || 0;
    renderShop(); sfx('ui');
  });
})();
/* 长按商品行 450ms 弹详情：手机上 hover 不存在，只能靠长按 */
(function(){
  var lst = document.getElementById('shopList');
  if (!lst || lst._lp) return;
  lst._lp = 1;
  var timer = 0, fired = false;
  lst.addEventListener('pointerdown', function(ev){
    var r2 = ev.target.closest ? ev.target.closest('[data-shoprow]') : null;
    if (!r2) return;
    /* 锁定必须立刻生效：塞进长按定时器里的话，轻点等于没点 */
    var lk4 = ev.target.closest ? ev.target.closest('[data-slock]') : null;
    if (lk4){
      var lid = lk4.getAttribute('data-slock');
      /* 已购的卡再点锁定没有意义：它没有 soldLk 标记，刷新后会以未购状态重新上架，
         同一家店可以把同一件再买一遍（绕过"本店售罄"和累计涨价） */
      var ri5 = parseInt(r2.getAttribute('data-shoprow'), 10);
      var it5 = (shopItems[ri5] && !isNaN(ri5)) ? shopItems[ri5] : null;
      if (it5 && it5.sold){ toast(EN_LANG ? 'Already bought · nothing to lock' : '已购 · 无需锁定'); try{ ev.preventDefault(); }catch(e){} return; }
      if (it5 && shopMaxed(it5.def)){
        if (S.shopLock) delete S.shopLock[lid];
        try{ saveNow(); }catch(e){} try{ saveCheckpoint(); }catch(e){}
        renderShop();
        toast(EN_LANG ? 'Already maxed · no lock needed' : '已满层 · 无需锁定');
        try{ ev.preventDefault(); }catch(e){} return;
      }
      S.shopLock = S.shopLock || {};
      if (S.shopLock[lid]) delete S.shopLock[lid];
      else {
        /* 商店只保留 3 件锁定：第 4 件锁了也不会被保留，先说清楚 */
        if (Object.keys(S.shopLock).length >= 3){
          toast(EN_LANG ? 'Lock limit 3 — unlock one first' : '最多锁 3 件 · 先解锁一件再加');
          try{ ev.preventDefault(); }catch(e){}
          return;
        }
        S.shopLock[lid] = true;
      }
      try{ saveNow(); }catch(e){}
      try{ saveCheckpoint(); }catch(e){}
      renderShop();
      try{ ev.preventDefault(); }catch(e){}
      return;
    }
    fired = false;
    timer = setTimeout(function(){
      fired = true;
      var i2 = parseInt(r2.getAttribute('data-shoprow'), 10);
      var it2 = shopItems[i2];
      if (it2 && it2.def){
        toast(it2.def.name + (EN_LANG ? ': ' : '：') + it2.def.desc + ' · ' + (EN_LANG
          ? ('base ' + it2.def.base + ' → now ' + it2.price)
          : ('基础 ' + it2.def.base + ' → 现价 ' + it2.price)));
        sfx('ui');
      }
    }, 450);
  });
  ['pointerup','pointerleave','pointercancel'].forEach(function(evn){
    lst.addEventListener(evn, function(){
      clearTimeout(timer);
      /* v76：长按弹过详情后如果手指是滑出行的（没有后续 click），fired 会一直挂着，
         下一次正常点击会被下面的捕获监听吞掉，表现为"第一下点不动"。放到 click 之后再复位 */
      if (fired) setTimeout(function(){ fired = false; }, 0);
    });
  });
  /* 长按已经弹过详情时，别再让它顺手买一件 */
  lst.addEventListener('click', function(ev){
    if (fired){ fired = false; ev.stopImmediatePropagation(); }
  }, true);
})();
bind('btnShopGo', function(){ closeShop(); });
bind('btnShopLock', function(){
  var anyUnlocked = false, soldN = 0, pageLocked = 0;
  for (var i=0; i<shopItems.length; i++){
    var d = shopItems[i].def;
    if (shopItems[i].sold){ soldN++; continue; }
    /* 已满层商品不会再上架，锁它只会白占 1/3 锁位；顺手把旧锁定清掉 */
    if (shopMaxed(d)){
      if (S.shopLock) delete S.shopLock[d.id];
      soldN++; continue;
    }
    if (S.shopLock && S.shopLock[d.id]) pageLocked++;
    else anyUnlocked = true;
  }
  S.shopLock = S.shopLock || {};
  G.shopSoldLk = G.shopSoldLk || {};
  var lockN = Object.keys(S.shopLock).length;
  /* v77：上限是 3 件，但全锁从来不看上限：跨波已锁 2 件时再全锁 3 件会攒到 5 件，
     而 rollShop 只保留排在前 3 的，剩下的既不生效也没有任何提示 */
  if (anyUnlocked && lockN >= 3 && pageLocked === 0){
    /* 本页一件都没锁、旧锁定又占满名额：这一下改成清空旧锁定，否则玩家没有入口解开不在本页的锁 */
    S.shopLock = {};
    try{ saveNow(); }catch(e){}
    try{ saveCheckpoint(); }catch(e){}
    renderShop();
    toast(EN_LANG ? 'Lock limit 3 · old locks cleared, lock again' : '锁定上限 3 件 · 已清空旧锁定，可重新锁定');
    return;
  }
  var added = 0, skipped = 0;
  for (var j=0; j<shopItems.length; j++){
    var dj = shopItems[j].def;
    if (shopItems[j].sold){ delete S.shopLock[dj.id]; G.shopSoldLk[dj.id] = 1; continue; }
    if (shopMaxed(dj)){ delete S.shopLock[dj.id]; continue; }
    if (anyUnlocked){
      if (!S.shopLock[dj.id]){
        if (lockN < 3){ S.shopLock[dj.id] = true; lockN++; added++; }
        else skipped++;
      }
    } else delete S.shopLock[dj.id];
  }
  try{ saveNow(); }catch(e){}
  try{ saveCheckpoint(); }catch(e){}
  renderShop();
  if (soldN >= shopItems.length){ toast(EN_LANG ? 'All sold/maxed here · nothing to lock' : '本页已售罄/满层 · 锁无可锁'); return; }
  if (skipped){ toast(EN_LANG ? ('Lock limit 3 · ' + skipped + ' skipped') : ('锁定上限 3 件 · 已略过 ' + skipped + ' 件')); return; }
  toast(anyUnlocked ? (EN_LANG ? 'Locked this page' : '已锁定本页商品') : (EN_LANG ? 'Unlocked this page' : '已解锁本页商品'));
});
bind('btnShopReroll', function(){ rerollShop(); });
/* 单击买一件、长按 600ms 一次买完：手机上逐件挑更省钱，全买仍然保留 */
(function(){
  var el = document.getElementById('btnShopAll');
  if (!el) return;
  var holdT = 0, fired = false;
  el.addEventListener('pointerdown', function(){
    /* 双指同时按/上一次 pointerup 丢了时，先清旧定时器，避免 600ms 后跑两次买光整店 */
    clearTimeout(holdT);
    fired = false;
    holdT = setTimeout(function(){ fired = true; buyAllShop(999); }, 600);
  });
  el.addEventListener('pointerup', function(){
    clearTimeout(holdT);
    if (!fired) buyAllShop(1);
  });
  el.addEventListener('pointerleave', function(){ clearTimeout(holdT); });
  /* 手指滑出/系统取消时不会再发 pointerup：不清定时器会在 600ms 后意外买光整店 */
  el.addEventListener('pointercancel', function(){ clearTimeout(holdT); });
})();

document.getElementById('cards').addEventListener('click', function(ev){
  var btn = ev.target.closest ? ev.target.closest('.card') : null;
  if (!btn) return;
  chooseUpgrade(parseInt(btn.getAttribute('data-i'), 10));
});

/* ================= 启动 ================= */

safeLoad();
try{
  window.addEventListener('error', function(ev){ if (ev && ev.message) safeCrash('error:' + ev.message); });
  window.addEventListener('unhandledrejection', function(){ safeCrash('unhandledrejection'); });
}catch(e){}
applySkin();
resize();
/* resize 节流：手机地址栏伸缩会连续触发，重建背景层很贵 */
var _rzT = 0;
window.addEventListener('resize', function(){
  clearTimeout(_rzT);
  _rzT = setTimeout(resize, 160);
});
/* iOS：旋转后 innerWidth/innerHeight 会比 orientationchange 晚几百毫秒才更新，
   只靠 resize 会拿到旧尺寸；这里补两次 */
window.addEventListener('orientationchange', function(){
  setTimeout(resize, 60);
  setTimeout(resize, 320);
});
/* 地址栏收起、软键盘弹出这类只改 visualViewport 的场合，resize 不一定触发 */
(function(){
  var vv = window.visualViewport;
  if (!vv || !vv.addEventListener) return;
  var lw = Math.round(vv.width), lh = Math.round(vv.height), vt = 0;
  vv.addEventListener('resize', function(){
    var w = Math.round(vv.width), h = Math.round(vv.height);
    if (Math.abs(w-lw) < 2 && Math.abs(h-lh) < 2) return;
    lw = w; lh = h;
    clearTimeout(vt); vt = setTimeout(resize, 220);
  });
})();
loadSave();
/* 读档前 applyHand/resize 只能拿到默认存档：用户存过的单手布局、低画质、省电、倍率缩放
   在启动时不会生效，要等下一次 resize 才突然变。读档后补一次应用。 */
try{ applyHand(); applySpeedLabel(); applyAimLabel(); resize(); }catch(e){}
try{ checkAch(true); }catch(e){}
try{
  var achFloor = 0;
  for (var af=0; af<ACH.length; af++){ if (S.achPaid && S.achPaid[ACH[af].id]) achFloor += (ACH[af].reward || 0); }
  if ((S.coreEarned || 0) < achFloor){ S.coreEarned = achFloor; saveNow(); }
}catch(e){}
/* 连续登录只在"点皮肤"时结算过，正常每天开局根本不涨天数：启动就记一次 */
try{ streakTick(); }catch(e){}
/* 系统级的"减少动态效果"开着时把屏幕震动关掉；用户自己动过开关就不再覆盖 */
try {
  var _rmq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  if (_rmq && _rmq.addEventListener){
    _rmq.addEventListener('change', function(ev){
      if (S.set.shakeManual) return;
      S.set.shakeOff = !!ev.matches;
      saveNow();
    });
  }
} catch(e){}
bgmApply();
G = newGame();
G.state = 'menu';
renderMenu();
showScreen('scrMenu');
setTimeout(safeBootNote, 900);
var LIVE = false, DAILY_LIVE = false, PRACTICE_LIVE = false;
try {
  LIVE = sessionStorage.getItem('gz_live') === '1';
  DAILY_LIVE = sessionStorage.getItem('gz_daily') === '1';
  PRACTICE_LIVE = sessionStorage.getItem('gz_practice') === '1';
} catch(e){}
/* 每日挑战和练习场本身不写续局点；刷新时如果拿主线的旧 checkpoint 顶上，
   会从每日/练习场直接跳进一条主线旧局。清掉本次标记，回到菜单。 */
if (DAILY_LIVE || PRACTICE_LIVE){
  LIVE = false;
  try{ sessionStorage.removeItem('gz_daily'); sessionStorage.removeItem('gz_practice'); sessionStorage.removeItem('gz_live'); }catch(e){}
}
try { if (EN_LANG) document.title = 'Horde Tide'; } catch(e){}
if (!DAILY_LIVE && !PRACTICE_LIVE && (S.autoResume || LIVE) && S.checkpoint){
  /* 启动不再自动跳进续局：高波续局一落地就可能因攒着的经验立刻弹强化三选一，
     玩家看到的就是“刚开局就选属性、节奏很快”。主菜单保留“继续上一局”，
     由玩家自己决定什么时候回到旧局；也避免损坏续局在启动阶段被自动拉起来。 */
  S.autoResume = false; saveNow();
}

var last = 0;
/* 非 playing 状态下画面是静止的，节流用 */
var _lastDk = '', _idleDr = 0, _needDraw = 1;
var PAD = {x:0, y:0, pausePrev:false};

/* 没有手柄时每帧调 getGamepads() 是白花的（部分机型还要做一次内部枚举），
   用连接事件维护开关，只有真插过手柄才每帧轮询 */
/* 页面加载前就已经插着手柄时不会补发 gamepadconnected，PAD_ON 会一直为 false；
   多手柄场景下拔掉一个手柄就关掉总开关，另一个还插着也不再轮询。启动先扫一次，
   断开时按剩余手柄重新判定。 */
function padAnyConnected(){
  try{
    if (!navigator.getGamepads) return false;
    var gps = navigator.getGamepads();
    if (!gps) return false;
    for (var i=0;i<gps.length;i++){ if (gps[i]) return true; }
  }catch(e){}
  return false;
}
var PAD_ON = padAnyConnected();
/* 另一个窗口/标签页也在玩时，两边都会写同一份存档（后写的覆盖先写的）。提示一次就好，不去抢 */
window.addEventListener('storage', function(e){
  if (!e || e.key !== SAVE_KEY) return;
  if (!G || (G.state !== 'playing' && G.state !== 'paused' && G.state !== 'shop' && G.state !== 'levelup')) return;
  if (window.__multiTold) return;
  window.__multiTold = 1;
  toast(EN_LANG ? 'Another window is playing · saves may overwrite each other; keep one tab' : '另一个窗口也在玩 · 存档会互相覆盖，建议只留一个');
});
window.addEventListener('gamepadconnected', function(){ PAD_ON = true; PAD.pausePrev = false; });
window.addEventListener('gamepaddisconnected', function(){
  /* 还有其它手柄连着就继续轮询；全部拔掉才关总开关 */
  PAD_ON = padAnyConnected();
  PAD.x = 0; PAD.y = 0; PAD.pausePrev = false;
});

function pollPad(){
  PAD.x = 0; PAD.y = 0;
  if (!PAD_ON || !navigator.getGamepads) return;
  var gps = navigator.getGamepads();
  var _padFound = false;
  for (var i=0;i<gps.length;i++){
    var gp = gps[i];
    if (!gp) continue;
    _padFound = true;
    var ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    var dz = 0.18 / (S.set.padSens || 1);
    var sens = S.set.padSens || 1;
    if (ax*ax + ay*ay > dz*dz){ PAD.x = ax * sens; PAD.y = ay * sens; }
    var b9 = gp.buttons && gp.buttons[9] && gp.buttons[9].pressed;
    if (b9 && !PAD.pausePrev && G && (G.state === 'playing' || G.state === 'paused')) togglePause();
    PAD.pausePrev = b9;
    break;
  }
  /* 浏览器没发断开事件、但列表已空时，别把暂停键的“上次按下”状态一直留着，
     否则下次接手柄按 Start 会被判成一直按住而不触发暂停 */
  if (!_padFound) PAD.pausePrev = false;
}

var _ecoLast = 0;

/* 高精度计时器提到模块级：high-speed 补帧循环里每步都要用，别再逐次查 window.performance */
var PNow = (window.performance && window.performance.now)
  ? function(){ return window.performance.now(); }
  : function(){ return Date.now(); };

var _capLast = 0;
/* 每日挑战固定步长：dt 随设备帧率变化时，每秒的随机判定次数也跟着变，
   同一个种子会跑出不同结果。这里按 1/60 秒切片，和屏幕刷新解耦 */
var _fixAcc = 0;
function frame(ts){
  /* 帧率上限：在 120Hz 屏上不限制会白烧电，也给低端机一个稳 60 的选项 */
  if (S && S.set && S.set.fpsCap && ts - _capLast < 1000 / S.set.fpsCap - 2){
    requestAnimationFrame(frame); return;
  }
  if (S && S.set && S.set.fpsCap) _capLast = ts;
  if (S && S.set && S.set.eco){
    if (ts - _ecoLast < 32){ requestAnimationFrame(frame); return; }
    _ecoLast = ts;
  }
  if (!last) last = ts;
  var rawDt = Math.min((ts-last)/1000, 2);
  /* 任何模式都限在 0.05s：每日挑战若是掉帧到 5fps，0.4s 一步会让敌人/子弹在碰撞检测前
     直接跳过一大段距离，固定种子局也会出现“明明没碰到却穿过去”的不公平判定。 */
  var dt = Math.min((ts-last)/1000, 0.05);
  last = ts;
  /* 慢动作是战斗时间，不是现实时间：暂停/商店/选卡时继续扣，会把还没播完的
     击杀慢镜消耗在界面里，继续后直接恢复常速。顿帧期间游戏画面也是静止的，
     慢镜剩余时间同样不能被这些冻结帧吃掉；只在正常 playing 帧推进。 */
  if (G && G.state === 'playing' && G.slowmo > 0 && !(G.hitstop > 0)){ dt *= 0.35; G.slowmo -= Math.min(rawDt, 0.1); }
  if (G && rawDt > 0.002){
    var f = 1/rawDt;
    G.fps = G.fps ? (G.fps*0.62 + f*0.38) : f;
  }

  /* 顿帧同样只在战斗时间推进：暂停/选卡时冻结，继续后仍能看到完整的首领入场停顿 */
  if (G && G.state === 'playing' && G.hitstop > 0){
    G.hitstop -= dt;
    if (G.hitstop < 0) G.hitstop = 0;
    /* 顿帧时画面完全静止，继续每帧全屏重绘等于白烧像素（首领入场 0.6s ≈ 36 帧）。
       只在进入顿帧的第一帧画一次，其余帧把上一帧留在画布上走 */
    if (!G._hsDrawn){ G._hsDrawn = 1; try { draw(); } catch(err){ if (!window.__drErr){ window.__drErr = 1; console.error(err); } } }
    if (G.hitstop <= 0) G._hsDrawn = 0;
    requestAnimationFrame(frame);
    return;
  }

  pollPad();
  /* 外接屏、页面缩放、系统"更大字号"会改变 devicePixelRatio，但不会触发 resize 事件，
     不查的话画面会一直是旧的像素密度（发虚或过锐） */
  G._dprTick = (G._dprTick | 0) + 1;
  if ((G._dprTick & 63) === 0){
    var rdp = window.devicePixelRatio || 1;
    if (rdp !== _lastRawDPR){ resize(); }
  }
  /* 阈值取 40ms：30fps 的机器本身就是 33ms，不该被判定为掉帧一路降到最低画质 */
  var jsCost = JSM.u + JSM.d;
  if (dt > 0.040 || jsCost > 9){ AUTOQ.slow += Math.max(dt, jsCost/1000); AUTOQ.fast = 0; } else { AUTOQ.fast += dt; AUTOQ.slow = 0; }
  if (AUTOQ.slow > 2.5 && autoQOn()){
    AUTOQ.slow = 0;
    if (AUTOQ.lv < 3){
      AUTOQ.lv++; AUTOQ.on = AUTOQ.lv > 0; AUTOQ.fast = 0; AUTOQ.cool = Date.now() + 90000; resize();
      G.qNoteUntil = Date.now() + 8000;
      toast(EN_LANG
        ? (AUTOQ.lv === 1 ? 'Frames dropped · render scale lowered'
          : (AUTOQ.lv === 2 ? 'Still heavy · switched to low quality' : 'Very heavy · extra-low quality on'))
        : (AUTOQ.lv === 1 ? '检测到掉帧 · 已自动降低渲染精度'
          : (AUTOQ.lv === 2 ? '仍偏卡 · 已切到最低画质' : '非常卡 · 已开到极低画质')));
    }
  } else if (AUTOQ.fast > 25 && AUTOQ.lv > 0 && autoQOn() && Date.now() > (AUTOQ.cool || 0)){
    /* 恢复档位要比降档谨慎得多：稳定 25 秒才升一档，且降档后 90 秒内不许升。
       否则刚降档画面变轻、立刻又快起来、升回去又卡，玩家会看到画质反复跳 */
    AUTOQ.fast = 0; AUTOQ.cool = Date.now() + 90000; AUTOQ.lv--; AUTOQ.on = AUTOQ.lv > 0; resize();
    /* 升档也要说一声，否则玩家会突然发现画面变清晰却不知道发生了什么 */
    /* 升回 0 档就是满画质，别写 L0；用户自己选了低画质时也不该报"已恢复" */
    if (S.set.quality !== 'low'){
      toast(EN_LANG ? (AUTOQ.lv > 0 ? ('Quality restored · L' + AUTOQ.lv) : 'Full quality restored')
                    : (AUTOQ.lv > 0 ? ('画质已恢复 · L' + AUTOQ.lv) : '已恢复满画质'));
    }
  }
  var fpsNow = (G && G.fps) ? G.fps : 60;
  if (G && G.state === 'playing' && !G.daily){
    /* 用真实帧间隔累计“慢帧时长”，不依赖平滑值，避免阈值永远达不到 */
    if (rawDt > 0.08){ G.lowFpsT = (G.lowFpsT || 0) + rawDt; }
    else G.lowFpsT = 0;
    var nowR = Date.now();
    if ((G.lowFpsT || 0) > 3.5 && !G.rescuing && (!S.lastRescue || nowR - S.lastRescue > 30000)){
      G.rescuing = true;
      G.lowFpsT = 0;
      /* 先把本局降到 ×1 再存档：saveCheckpoint 现在带 speed 字段，
         顺序反了会把救援前的 ×10 写进续局点，暂停后立刻又回到高速。 */
      if (G.speed > 1){ G.speed = 1; applySpeedLabel(); }
      saveCheckpoint();
      S.lastRescue = Date.now();
      saveNow();
      AUTOQ.lv = 2; AUTOQ.on = true; resize();
      /* 自动救帧只把本局临时降到 ×1；不要走 setSpeed(1)，否则会把玩家在设置里
         选好的 ×2/×3 偏好永久改成 ×1，下一局还得手动调回来。 */
      toast(EN_LANG ? 'Low FPS · quality lowered and speed set to ×1; run continues' : '帧率偏低 · 已自动降画质并降到 ×1，不打断本局');
      setTimeout(function(){ if (G) G.rescuing = false; }, 12000);
    }
  }
  /* 每日挑战每帧回正倍速：按钮和快捷键已经挡住，但控制台直接改 G.speed 还能绕过 */
  if (G && G.daily && G.speed !== 1){ G.speed = 1; applySpeedLabel(); }
  var sp = (G && G.speed) ? G.speed : 1;
  var maxSp = 10;
  if (fpsNow < 45) maxSp = 5;
  if (fpsNow < 40) maxSp = 3;
  if (fpsNow < 30) maxSp = 1;
  if (sp > maxSp){
    sp = maxSp;
    if (G){
      G.slowNote = (EN_LANG ? 'Speed ×' : '已降速 ×') + sp;
      if (G.slowSp !== sp){ G.slowSp = sp; applySpeedLabel(); }
    }
    var nowMs = PNow();
    /* 只提示一次，之后靠 HUD 的慢速标记；否则卡顿时会反复弹 */
    if (!window.__autoSpT || nowMs - window.__autoSpT > 20000){
      window.__autoSpT = nowMs;
      toast(EN_LANG ? ('Low FPS · auto speed set to ×' + sp) : ('帧率偏低 · 本段已自动降到 ×' + sp));
    }
  } else {
    if (G && G.slowSp){ G.slowSp = 0; applySpeedLabel(); }
    if (G && G.slowNote && sp === (G.speed || 1)){
      G.slowNote = '';  /* 帧率回来了就把"已降速"标记擦掉 */
    }
  }
  if (sp === 1){
    try {
      if (G && G.daily){
        /* 商店/选卡/暂停时不能继续攒固定步长：否则关店第一帧会把攒下的 0.4 秒
           一口气追完，怪潮瞬移式涌出；后台/商店期间也白烧 24 次 update。 */
        if (G.state === 'playing'){
          _fixAcc += dt;
          var _FS = 1/60, _maxFix = _FS * 24;
          if (_fixAcc > _maxFix) _fixAcc = _maxFix;
          while (_fixAcc >= _FS){
            update(_FS); _fixAcc -= _FS;
            if (G.state !== 'playing'){ _fixAcc = 0; break; }
          }
        } else {
          _fixAcc = 0;
        }
      } else {
        update(dt);
      }
    } catch(err){ if (!window.__upErr){ window.__upErr = 1; toast((EN_LANG ? 'Runtime error: ' : '运行异常：') + (err && err.message || err)); console.error(err); } }
  } else {
    /* 高倍速步长要粗：10x 时 0.05 步长要 10 次 update，14ms 预算只够 7 次→实际只有 7 倍。倍速越高步长越大，总步数封顶 16。 */
    var stepMax = sp >= 8 ? 0.1 : (sp >= 5 ? 0.08 : 0.05);
    var total = Math.min(dt * sp, 0.6), guard = 0;
    var step = Math.min(stepMax, total);
    var t0 = PNow();
    var budget = sp >= 5 ? 20 : 14;
    while (total > 0.0005 && guard++ < 16){
      if (t0 && (PNow() - t0) > budget) break;
      try { update(step); } catch(err){ if (!window.__upErr){ window.__upErr = 1; toast(EN_LANG ? ('Runtime error: ' + (err && err.message || err)) : ('运行异常：' + (err && err.message || err))); console.error(err); } }
      total -= step;
      if (G.state !== 'playing') break;
      step = Math.min(stepMax, total);
    }
  }
  /* 面板打开时游戏静止，全屏重绘白烧像素（低端机还连带重算 backdrop-filter）。状态切换/重排/每 8 帧兜底各画一次，其余帧留上一帧。 */
  var dk = G.state + '|' + (G.paused ? 1 : 0) + '|' + VW + 'x' + VH + '|' + DPR + '|' + (S.set.hudInfo ? 1 : 0) + '|' + (S.set.quality || '') + '|' + (AUTOQ.lv || 0);
  if (G.state === 'playing' || _needDraw || dk !== _lastDk || (++_idleDr & 31) === 0){
    _lastDk = dk; _needDraw = 0; _idleDr = 0;
    try { draw(); } catch(err){ if (!window.__drErr){ window.__drErr = 1; console.error(err); } }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
