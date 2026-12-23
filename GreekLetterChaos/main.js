(() => {
'use strict';

/* ---------- 设置 ---------- */
const S = {
    enabled: true, guard: true, cool: false, hotkey: true, intensity: '正常', preview: false,
    fxScare: true, fxRandom: true, fxTier: true, fxBreak: true, fxKiai: true,
    fxMiss: true, fxIntro: true, fxResult: true,
    comboStep: 100, zoneMode: '自动识别', laneCenter: 50, laneWidth: 30, laneOpacity: 30, scareOpacity: 100,
};
const LEVEL = {
    // gap: 两次跳脸最短间隔；rnd: 随机整活间隔；n: 数量倍率；p: 断连跳脸概率
    '收敛': { gap: 20000, rnd: [25000, 45000], n: 0.5, p: 0.25 },
    '正常': { gap: 6000, rnd: [9000, 18000], n: 1, p: 0.6 },
    '发疯': { gap: 1500, rnd: [2500, 6000], n: 1.7, p: 1 },
};
// 炫酷模式：不受约束的满屏演出。无视不挡谱、整活强度、不透明度和各项演出开关，只听总开关的。
// max / letters 是同时进行的演出数和同屏字母数上限；step 是每多少连击冒一批；miss 是每次掉几个；burst 是 Kiai 里漩涡的间隔
const COOL = { gap: 3000, rnd: [1500, 3300], n: 1.3, p: 1, max: 10, letters: 120, step: 50, miss: 2, burst: 6000 };
const SUPER = { gap: 500, rnd: [350, 1000], n: 1.8, p: 1, max: 20, letters: 200, step: 10, miss: 5, burst: 2500 };
let secret = false; // 不存盘，重启 tosu 后恢复
const wild = () => S.cool || secret;
const active = () => S.enabled || secret;
const on = key => wild() || S[key];
const guarded = () => S.guard && !wild();
const lv = () => (secret ? SUPER : S.cool ? COOL : LEVEL[S.intensity] || LEVEL['正常']);
const num = (v, d, lo, hi) => {
    const n = v === '' || v === null ? NaN : Number(v);
    return Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : d));
};
let gotSettings = false, nextRandom = 0;
function applySettings(m) {
    const was = S.enabled, wasGuard = S.guard, wasCool = S.cool;
    for (const k in S) {
        if (!(k in m) || m[k] === undefined) continue;
        S[k] = typeof S[k] === 'boolean' ? m[k] === true || m[k] === 'true' : m[k];
    }
    if (secret && was && !S.enabled) secret = false; // 在设置里关总开关，什么模式都会停
    S.comboStep = num(S.comboStep, 100, 1, 100000);
    S.laneCenter = num(S.laneCenter, 50, 0, 100);
    S.laneWidth = num(S.laneWidth, 30, 0, 100);
    S.laneOpacity = num(S.laneOpacity, 30, 0, 100);
    S.scareOpacity = num(S.scareOpacity, 100, 5, 100);
    resize();
    if (!DEMO) {
        setPreview(S.preview && active());
        if (was && !active()) stopAll();
        if (gotSettings && (was !== S.enabled || (S.enabled && (wasGuard !== S.guard || wasCool !== S.cool)))) toast();
    }
    if (wasCool !== S.cool) nextRandom = S.cool ? 0 : now() + R(...lv().rnd); // 打开后马上开演
    showTiers();
    gotSettings = true;
}

/* ---------- 小工具 ---------- */
const { sin, cos, abs, min, max, PI, exp, random, floor, round, hypot } = Math;
const TAU = PI * 2;
const R = (a, b) => a + random() * (b - a);
const pick = a => a[floor(random() * a.length)];
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const prog = (t, a, b) => cl((t - a) / (b - a));
const easeIn = t => t * t * t;
const easeOut = t => 1 - (1 - t) ** 3;
const back = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const now = () => performance.now();

/* ---------- 画面大小 ---------- */
const $ = id => document.getElementById(id);
const stage = $('stage'), layers = [$('low'), $('high')], tiers = $('tiers'), toastBox = $('toast');
let W = innerWidth, H = innerHeight, visW = 0, visH = 0;
function resize() {
    W = max(1, visW || innerWidth);
    H = max(1, visH || innerHeight);
    stage.style.width = W + 'px';
    stage.style.height = H + 'px';
    stage.style.setProperty('--u', H / 100 + 'px');
    placeTiers();
}
// 插件窗口可以比游戏画面大，这里取真正看得见的那部分，任何分辨率都能自适应
new IntersectionObserver(es => {
    const r = es[es.length - 1].intersectionRect;
    if (r.width < 50 || r.height < 50) return;
    visW = r.right; visH = r.bottom;
    resize();
}, { threshold: Array.from({ length: 41 }, (_, i) => i / 40) }).observe(document.documentElement);
addEventListener('resize', () => { visW = visH = 0; resize(); });

/* ---------- 读谱区 ---------- */
// 只支持 osu!mania 4K，其他模式和键数不显示任何东西
const KEYS = 4;
const game = { ok: false, lazer: false, skin: null };
let maniaSkin = {}; // skin.ini 里 4K 的 [Mania] 段

/** 从 skin.ini 取出 4K 的轨道设置 */
function parseSkin(txt) {
    let sec = null, out = {};
    for (const raw of txt.split(/\r?\n/)) {
        const line = raw.replace(/\/\/.*$/, '').trim();
        if (/^\[.*\]$/.test(line)) { sec = /^\[mania\]$/i.test(line) ? {} : null; continue; }
        const m = sec && line.match(/^(\w+)\s*:\s*(.*)$/);
        if (!m) continue;
        sec[m[1].toLowerCase()] = m[2].trim();
        if (m[1].toLowerCase() === 'keys' && parseInt(m[2], 10) === KEYS) out = sec;
    }
    return out;
}
async function loadSkin(name) {
    game.skin = name; maniaSkin = {};
    if (game.lazer) return; // lazer 不提供皮肤文件，用默认布局估算
    try {
        const r = await fetch('/files/skin/skin.ini', { cache: 'no-store' });
        const t = r.ok ? await r.text() : '';
        if (game.skin === name) { maniaSkin = parseSkin(t); placeTiers(); }
    } catch { /* 默认皮肤没有 skin.ini，按默认值算 */ }
}
/** 轨道左右边缘（像素） */
function maniaZone() {
    if (game.lazer) {
        const w = 80 * KEYS / 768 * H;
        return [(W - w) / 2, (W + w) / 2];
    }
    const u = H / 480; // skin.ini 的坐标以 480 高为基准，从画面左边算起
    const val = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
    const sum = (v, n, d) => { const a = (v || '').split(','); let t = 0; for (let i = 0; i < n; i++) t += val(a[i], d); return t; };
    const start = val(maniaSkin.columnstart, 136);
    const w = sum(maniaSkin.columnwidth, KEYS, 30) + sum(maniaSkin.columnspacing, KEYS - 1, 0);
    return [start * u, (start + w) * u];
}
/** 读谱区的左右边缘；没在打图时为 null */
function zone() {
    if (!demoing && (!inPlay || !P)) return null;
    if (S.zoneMode === '手动') {
        const c = W * S.laneCenter / 100, w = W * S.laneWidth / 100;
        return w ? { x0: c - w / 2, x1: c + w / 2 } : null;
    }
    if (demoing) return { x0: W / 2 - H * 0.25, x1: W / 2 + H * 0.25 };
    const [a, b] = maniaZone();
    return { x0: a - H * 0.02, x1: b + H * 0.02 };
}
/** 可以放字母的地方。不挡谱时是轨道左右两侧的空地，否则是整个画面 */
function spots() {
    const z = guarded() ? zone() : null, m = H * 0.02;
    return (z ? [[0, z.x0 - m], [z.x1 + m, W]] : [[0, W]])
        .filter(([a, b]) => b - a >= H * 0.1)
        .map(([x0, x1]) => ({ x0, x1, w: x1 - x0, h: H, x: (x0 + x1) / 2, y: H / 2 }));
}
/** 升段等演出用：成对地放在两边 */
function pair() {
    const a = spots();
    if (a.length !== 1) return a;
    const s = a[0], q = s.w / 3;
    return [{ ...s, x1: s.x0 + q, w: q, x: s.x0 + q / 2 }, { ...s, x0: s.x1 - q, w: q, x: s.x1 - q / 2 }];
}
/** 把七个字母按宽度分到各块空地上，返回每个字母的 {x, w} */
function lineup() {
    const a = spots(); if (!a.length) return [];
    const total = a.reduce((s, r) => s + r.w, 0), out = [];
    let left = 7;
    a.forEach((r, i) => {
        const n = i === a.length - 1 ? left : min(left, round(7 * r.w / total)); left -= n;
        for (let j = 0; j < n; j++) out.push({ x: r.x0 + (j + 0.5) / n * r.w, w: r.w / n });
    });
    return out;
}

/* ---------- 字母素材 ---------- */
const LETTERS = [
    ['alpha1', 'alpha2', 'alpha3'], ['beta1', 'beta2', 'beta3'], ['gamma1', 'gamma2', 'gamma3'],
    ['delta1'], ['epsilon1'], ['zeta1'], ['eta1'],
].map((f, i) => ({ f, i, s: [] }));
// 每个字母两档尺寸：小图给飘落的字母用，缩小后不闪烁；大图给跳脸用
const SMALL_H = 320, pools = [];
const load = src => new Promise((ok, no) => {
    const im = new Image();
    im.src = src;
    im.decode().then(() => {
        const p = { src, w: im.naturalWidth, h: im.naturalHeight, use: [0, 0], shown: [0, 0], els: [[], []] };
        pools.push(p); ok(p);
    }, no);
});
const ready = Promise.all(LETTERS.map(L => Promise.all(L.f.map(async n => {
    try {
        const [big, small] = await Promise.all([load(`letters/${n}.png`), load(`letters/small/${n}.png`)]);
        return { big, small, ar: big.w / big.h, L };
    } catch { console.error('字母图片加载失败', n); return null; }
})).then(s => { L.s = s.filter(Boolean); })));
const spr = L => pick((L || pick(LETTERS)).s);

let layer = 0, frameZone = null, onScreen = 0;
/**
 * 画一个完整字母：只做等比缩放、旋转和整体透明度，不改字形和颜色。
 * 每个字母是一个独立的 GPU 图层，每帧只改位置，不重绘像素。
 * 所有演出都经过这里，所以“不遮挡读谱区”在这里统一保证：字母靠近读谱区就整个淡出，绝不压上去。
 */
function put(s, x, y, h, rot = 0, al = 1) {
    if (al <= 0.004 || h < 1) return;
    const z = frameZone;
    if (z && !wild() && (S.guard || !layer)) {
        const hw = (abs(cos(rot)) * h * s.ar + abs(sin(rot)) * h) / 2, m = H * 0.015;
        const gap = max(z.x0 - x - hw, x - hw - z.x1); // 与读谱区的距离，负数表示压上了
        al *= S.guard ? prog(gap, 0, m) : lerp(S.laneOpacity / 100, 1, prog(gap, -m, m));
        if (al <= 0.004) return;
    }
    const p = h > SMALL_H ? s.big : s.small, els = p.els[layer], i = p.use[layer]++;
    let e = els[i];
    if (!e) {
        e = new Image(p.w, p.h); e.src = p.src; e.alt = ''; e.decoding = 'sync';
        layers[layer].append(e); els.push(e);
    }
    e.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${rot.toFixed(4)}rad) scale(${(h / p.h).toFixed(4)}) translate(-50%,-50%)`;
    e.style.opacity = al >= 1 ? 1 : al.toFixed(3);
    if (i >= p.shown[layer]) e.style.visibility = 'visible';
}
/** 一帧画完：把这帧没用到的图层藏起来 */
function flush() {
    onScreen = 0;
    for (const p of pools) for (let k = 0; k < 2; k++) {
        for (let i = p.use[k]; i < p.shown[k]; i++) p.els[k][i].style.visibility = 'hidden';
        onScreen += p.use[k]; p.shown[k] = p.use[k]; p.use[k] = 0;
    }
}
const shakeX = a => (a ? a * sin(clock / 8.5) : 0);
const shakeY = a => (a ? a * cos(clock / 6.7) : 0);

/* ---------- 演出管理 ---------- */
// 每个演出：{ top: 是否画在最上层, step(dt) 返回 false 表示结束, draw() }
let fx = [], shows = 0, raf = 0, last = 0, paused = false, clock = 0, bpm = 120, lastScare = -1e9, allLoaded = false;

function add(e) {
    if (!allLoaded) return;
    fx.push(e); shows++;
    wake();
}
function wake() {
    if (raf || paused) return;
    last = now();
    raf = requestAnimationFrame(frame);
}
function clearAll() {
    fx = []; party = null;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    flush();
}
function frame(ts) {
    const dt = cl(ts - last, 0, 50); last = ts; clock += dt;
    // step 里可能会追加新演出，先取出旧列表再合并
    const cur = fx; fx = [];
    const alive = cur.filter(e => e.step(dt) !== false);
    fx = alive.concat(fx);
    frameZone = zone();
    layer = 0; for (const e of fx) if (!e.top) e.draw();
    layer = 1; for (const e of fx) if (e.top) e.draw();
    flush();
    raf = fx.length ? requestAnimationFrame(frame) : 0;
}

/* ---------- 跳脸 ---------- */
/** 让字母完整放进这块地方的最大高度 */
const fit = (s, r, k) => min(r.h * k, r.w * 0.88 / s.ar);
const so = () => (wild() ? 1 : S.scareOpacity / 100);
/** 跳脸的位置：炫酷模式随机占满全屏、两半或三份 */
function stagesFor() {
    const n = wild() ? pick([1, 1, 2, 3]) : 1;
    if (n === 1) return spots();
    return Array.from({ length: n }, (_, i) => ({ x0: W * i / n, x1: W * (i + 1) / n, w: W / n, h: H, x: W * (i + 0.5) / n, y: H / 2 }));
}
// 每种跳脸在每块空地上各演一份：不挡谱时两侧同时出现，否则在画面正中
const SCARES = {
    // 从远处瞬间冲到脸上
    slam(L) {
        const s = spr(L), A = stagesFor(), rot = R(-0.1, 0.1);
        let t = 0;
        return {
            top: true,
            step(dt) { t += dt; return t < 900; },
            draw() {
                const u = max(0, t - 100), out = prog(t, 720, 900);
                const k = t < 100 ? lerp(0.03, 1.06, easeIn(t / 100)) : 1 + 0.06 * exp(-u / 80) * cos(u / 26);
                for (const r of A) {
                    const h = fit(s, r, 0.86), amp = t > 100 ? h * 0.03 * exp(-u / 130) : 0;
                    put(s, r.x + shakeX(amp), r.y + shakeY(amp), h * k, rot, so() * (1 - out));
                }
            },
        };
    },
    // 从天上砸下来，停一下再掉出屏幕
    drop(L) {
        const s = spr(L), A = stagesFor(), dir = pick([-1, 1]);
        let t = 0;
        return {
            top: true,
            step(dt) { t += dt; return t < 1450; },
            draw() {
                const u = max(0, t - 260), p = easeIn(prog(t, 850, 1450));
                for (const r of A) {
                    const h = fit(s, r, 0.8), y1 = H - h / 2 - H * 0.02, amp = t > 260 ? h * 0.025 * exp(-u / 100) : 0;
                    const y = t < 260 ? lerp(-h, y1, easeIn(t / 260)) : y1 - abs(sin(u / 75)) * H * 0.07 * exp(-u / 130);
                    put(s, r.x + shakeX(amp), y + p * H * 1.2, h, dir * p * 0.3, so());
                }
            },
        };
    },
    // 从角落打着转飞到脸上
    spin(L) {
        const s = spr(L), A = stagesFor(), dir = pick([-1, 1]), fy = R(-0.1, 1.1), fx0 = pick([0, 1]);
        let t = 0;
        return {
            top: true,
            step(dt) { t += dt; return t < 1200; },
            draw() {
                const p = easeIn(prog(t, 0, 480)), q = easeIn(prog(t, 880, 1200)), u = max(0, t - 480);
                A.forEach((r, i) => {
                    const h = fit(s, r, 0.86), amp = u ? h * 0.03 * exp(-u / 110) : 0;
                    const sx = A.length > 1 ? (i ? W * 1.1 : -W * 0.1) : (fx0 ? 1.1 : -0.1) * W;
                    put(s, lerp(sx, r.x, p) + shakeX(amp), lerp(fy * H, r.y, p) + shakeY(amp) + q * H * 1.1,
                        h * lerp(0.05, 1, p), dir * (1 - p) * TAU * 2.5 + dir * q * 0.4, so());
                });
            },
        };
    },
    // 一群小字母汇聚，合成一个大字母
    swarm(L) {
        const s = spr(L), A = stagesFor(), n = A.length > 1 ? 10 : 18;
        const kids = A.flatMap(r => Array.from({ length: n }, (_, i) => ({ s: spr(), r, a: i / n * TAU + R(-0.1, 0.1), d: R(0, 130), v: R(-8, 8) })));
        let t = 0, done = false;
        return {
            top: true,
            step(dt) { t += dt; if (!done && t > 520) { done = true; add(SCARES.slam(s.L)); } return t < 560; },
            draw() {
                for (const k of kids) {
                    const p = easeIn(prog(t, k.d, 540)), D = hypot(k.r.w, k.r.h) * 0.6 * (1 - p);
                    put(k.s, k.r.x + cos(k.a + p) * D, k.r.y + sin(k.a + p) * D, min(H * 0.17, k.r.w * 0.35), k.v * (1 - p), so());
                }
            },
        };
    },
    // 从侧面整个滑进来，晃两下再缩回去
    slide(L) {
        const s = spr(L), A = stagesFor(), d = pick([-1, 1]), r = d < 0 ? A[0] : A[A.length - 1], ky = R(0.42, 0.58);
        let t = 0;
        return {
            top: true,
            step(dt) { t += dt; return !!r && t < 1900; },
            draw() {
                const h = fit(s, r, 0.72), w = h * s.ar, p = back(prog(t, 0, 380)) * (1 - easeIn(prog(t, 1600, 1900)));
                const x0 = d < 0 ? -w * 0.7 : W + w * 0.7, x1 = d < 0 ? r.x0 + w * 0.56 : r.x1 - w * 0.56;
                put(s, lerp(x0, x1, p), H * ky, h, sin(t / 230) * 0.06, so());
            },
        };
    },
};
function scare(L, kind, force) {
    if (!on('fxScare') && !force) return false;
    if (!force && now() - lastScare < lv().gap) return false;
    lastScare = now();
    add(SCARES[kind || pick(['slam', 'slam', 'drop', 'spin', 'swarm', 'slide'])](L));
    return true;
}

/* ---------- 其他演出 ---------- */
// 自由下落：落地弹几下，再掉出屏幕
function rain(n) {
    const A = spots(); if (!A.length) return;
    const total = A.reduce((s, r) => s + r.w, 0);
    const b = Array.from({ length: round(n * lv().n) }, () => {
        let q = random() * total, r = A[0];
        for (r of A) { if (q < r.w) break; q -= r.w; }
        const h = min(R(0.09, 0.22) * H, r.w * 0.5), pad = h * 0.6;
        return { s: spr(), h, r, pad, x: R(r.x0 + pad, max(r.x0 + pad, r.x1 - pad)), y: -h, vx: R(-0.1, 0.1) * H, vy: R(0, 0.3) * H, a: R(0, TAU), va: R(-4, 4), wait: R(0, 1500), hits: 0 };
    });
    add({
        step(dt) {
            const d = dt / 1000; let alive = false;
            for (const o of b) {
                if (o.y > H + o.h) continue;
                alive = true;
                if ((o.wait -= dt) > 0) continue;
                o.vy += H * 2.1 * d; o.x += o.vx * d; o.y += o.vy * d; o.a += o.va * d;
                if (o.x < o.r.x0 + o.pad && o.vx < 0 || o.x > o.r.x1 - o.pad && o.vx > 0) o.vx = -o.vx;
                if (o.hits < 3 && o.y > H - o.h * 0.5 && o.vy > 0) {
                    o.y = H - o.h * 0.5; o.hits++; o.vy *= -R(0.45, 0.62); o.va = R(-5, 5);
                }
            }
            return alive;
        },
        draw() { for (const o of b) if (o.wait <= 0) put(o.s, o.x, o.y, o.h, o.a); },
    });
}
// 弹幕：横着飞过去
function barrage(n) {
    const A = spots(); if (!A.length) return;
    const dir = pick([-1, 1]);
    const b = Array.from({ length: round(n * lv().n) }, (_, i) => ({ s: spr(), h: R(0.1, 0.22) * H, y: R(0.12, 0.88) * H, v: R(0.6, 1.2) * W, d: i * R(60, 130), w: R(0, TAU) }));
    let t = 0;
    add({
        step(dt) { t += dt; return b.some(o => (t - o.d) / 1000 * o.v < W * 1.35); },
        draw() {
            for (const o of b) {
                const p = (t - o.d) / 1000 * o.v - W * 0.15;
                if (p < -W * 0.15 || p > W * 1.2) continue;
                put(o.s, dir > 0 ? p : W - p, o.y + sin(t / 160 + o.w) * H * 0.02, o.h, sin(t / 200 + o.w) * 0.15);
            }
        },
    });
}
// DVD 待机画面：在一块空地里弹来弹去，撞墙换下一个字母
function dvd(ms = 9000) {
    const r = pick(spots()); if (!r) return;
    let s = spr(), t = 0;
    const h = min(H * 0.24, r.w * 0.45), v = r.w > H ? 1 : 0.6;
    let x = lerp(r.x0, r.x1, R(0.35, 0.65)), y = H * R(0.35, 0.65), vx = pick([-1, 1]) * H * 0.62 * v, vy = pick([-1, 1]) * H * 0.5 * v;
    add({
        step(dt) {
            t += dt; const d = dt / 1000; x += vx * d; y += vy * d;
            const hw = h * s.ar / 2, hh = h / 2;
            let hit = 0;
            if (x < r.x0 + hw && vx < 0 || x > r.x1 - hw && vx > 0) { vx = -vx; hit++; }
            if (y < hh && vy < 0 || y > H - hh && vy > 0) { vy = -vy; hit++; }
            if (hit) s = spr(LETTERS[(s.L.i + 1) % 7]);
            if (hit === 2) vortex(); // 正中角落，值得庆祝
            return t < ms;
        },
        draw() { put(s, x, y, h * back(prog(t, 0, 300)), 0, 1 - prog(t, ms - 400, ms)); },
    });
}
// 漩涡：吸到中间再甩出去
function vortex() {
    const A = spots(); if (!A.length) return;
    const n = round(22 * cl(lv().n, 0.7, 1.8) / A.length);
    const b = A.flatMap(r => Array.from({ length: n }, (_, i) => ({ r, D: hypot(r.w, r.h) * 0.58, s: spr(LETTERS[i % 7]), a: i / n * TAU, h: min(R(0.1, 0.18) * H, r.w * 0.35), v: R(-6, 6), k: R(0.95, 1.3), o: R(-0.25, 0.25) })));
    let t = 0;
    add({
        step(dt) { t += dt; return t < 2000; },
        draw() {
            const p = easeIn(min(1, t / 1000)), e = easeOut(prog(t, 1000, 2000));
            for (const o of b) {
                if (t < 1000) {
                    const a = o.a + p * 5 + t / 900, d = o.D * (1 - p);
                    put(o.s, o.r.x + cos(a) * d, o.r.y + sin(a) * d * 0.8, o.h * (1 - p * 0.6), o.v * p);
                } else {
                    const d = o.D * 1.4 * e * o.k;
                    put(o.s, o.r.x + cos(o.a + o.o) * d, o.r.y + sin(o.a + o.o) * d, o.h * (0.4 + e * 1.2), o.v * (1 + e), 1 - prog(e, 0.85, 1));
                }
            }
        },
    });
}
// 断连：当前段位的字母整个失控坠落
function fallOff(L) {
    const s = spr(L), A = spots(), dir = pick([-1, 1]);
    let t = 0;
    add({
        top: true,
        step(dt) { t += dt; return t < 1250; },
        draw() {
            const k = max(0, t - 380) / 1000;
            for (const r of A) {
                const h = fit(s, r, 0.6), amp = t < 380 ? h * 0.02 : 0;
                put(s, r.x + shakeX(amp), H * 0.42 + shakeY(amp) + H * 1.9 * k * k, h * back(min(1, t / 130)), dir * k * 0.6, so());
            }
        },
    });
}
// 升段：两侧各亮出一个完整字母
function tierUp(i) {
    const s = spr(LETTERS[i]), A = pair();
    let t = 0;
    add({
        step(dt) { t += dt; return t < 1600; },
        draw() {
            const u = max(0, t - 130), out = easeIn(prog(t, 1250, 1600));
            const k = t < 130 ? lerp(0.1, 1.05, easeIn(t / 130)) : 1 + 0.05 * exp(-u / 90) * cos(u / 30);
            for (const r of A) {
                const h = min(H * (0.36 + i * 0.03), fit(s, r, 0.85)), amp = t > 130 ? h * 0.03 * exp(-u / 100) : 0;
                put(s, r.x + shakeX(amp), H * 0.45 + shakeY(amp) - out * H * 1.1, h * k);
            }
        },
    });
}
// Kiai 蹦迪：七个字母跟着拍子跳
let party = null;
function dance() {
    if (party) { party.end = false; return; }
    const row = LETTERS.map(L => spr(L));
    let k = 0, ph = 0;
    party = {
        end: false,
        step(dt) {
            ph += dt * cl(bpm, 60, 400) / (bpm > 220 ? 120000 : 60000);
            k = cl(k + (this.end ? -dt : dt) / 450);
            if (this.end && k <= 0) { party = null; return false; }
        },
        draw() {
            const P7 = lineup(); // 每帧重算，切换“不挡谱”时立刻换位置
            P7.forEach((p, i) => {
                const s = row[i], h = min(H * 0.24, p.w * 1.05, p.w * 0.95 / s.ar), j = sin((ph + (i % 2) * 0.5) % 1 * PI);
                put(s, p.x, H - h * 0.54 - j * h * 0.7 + (1 - back(k)) * h * 2.2, h, sin(ph * PI + i) * 0.12);
            });
        },
    };
    add(party);
}
// Miss：读谱区旁边掉一个
let lastMiss = -1e9;
function missDrop(force) {
    if (!force && now() - lastMiss < (wild() ? 60 : 180)) return;
    const A = spots(); if (!A.length) return;
    lastMiss = now();
    const s = spr(), h = H * (wild() ? R(0.15, 0.32) : 0.15), z = wild() ? null : zone(), dir = pick([-1, 1]), r = dir < 0 ? A[0] : A[A.length - 1];
    const side = h * 0.75 + H * 0.02;
    let x = z ? (dir < 0 ? z.x0 - side : z.x1 + side) : wild() ? W * R(0.08, 0.92) : W * (0.5 + dir * 0.2), y = H * 0.5, t = 0, vy = -H * 0.75;
    if (x < 0 || x > W) x = r.x;
    const vx = dir * R(0.12, 0.35) * H, vr = dir * R(3, 7);
    add({
        step(dt) { t += dt; const d = dt / 1000; vy += H * 2.6 * d; x += vx * d; y += vy * d; return y < H + h; },
        draw() { put(s, x, y, h * back(min(1, t / 160)), vr * t / 1000); },
    });
}
// 列队：开场与结算。good 时齐跳退场，否则一个个掉下去
function parade(ms, good) {
    const row = LETTERS.map(L => spr(L)), P7 = lineup(), gap = 110;
    let t = 0;
    add({
        top: true,
        step(dt) { t += dt; return t < ms; },
        draw() {
            P7.forEach((p, i) => {
                const u = t - i * gap; if (u < 0) return;
                const s = row[i], h = min(H * 0.36, p.w * 0.9 / s.ar), v = max(0, u - 110);
                const k = u < 110 ? lerp(0.1, 1.06, easeIn(u / 110)) : 1 + 0.06 * exp(-v / 80) * cos(v / 28);
                const hop = t > 7 * gap + 200 && good ? max(0, sin((t - i * 70) / 150)) * h * 0.22 : 0;
                const e = easeIn(good ? prog(t, ms - 420, ms) : prog(t, ms - 1400 + i * 110, ms - 700 + i * 110));
                put(s, p.x, H * 0.45 - hop + (good ? -1 : 1) * e * H, h * k, good ? 0 : e * (i % 2 ? 0.5 : -0.5), so());
            });
        },
    });
}

/* ---------- 段位条与提示 ---------- */
let tier = 0, inPlay = false;
for (const L of LETTERS) { const im = new Image(); im.src = `letters/small/${L.f[0]}.png`; im.alt = ''; tiers.append(im); }
/** 段位条放在不挡读谱区的一侧，两侧都没位置就不显示 */
function placeTiers() {
    const z = zone(), need = H * 0.075;
    const side = !z || W - z.x1 > need ? 'right' : z.x0 > need ? 'left' : '';
    tiers.style.left = side === 'left' ? H * 0.011 + 'px' : 'auto';
    tiers.style.right = side === 'left' ? 'auto' : H * 0.011 + 'px';
    tiers.style.visibility = side ? 'visible' : 'hidden';
}
function showTiers() { placeTiers(); tiers.classList.toggle('show', (inPlay || demoing) && on('fxTier') && active()); }
function setTier(n, falling) {
    [...tiers.children].forEach((im, i) => {
        const on = i < n;
        if (falling && im.classList.contains('on') && !on) {
            im.classList.add('fall');
            setTimeout(() => im.classList.remove('on', 'fall'), 800);
        } else { im.classList.remove('fall'); im.classList.toggle('on', on); }
    });
    tier = n;
}
let toastTimer = 0;
/** 切换后在读谱区以外显示一下当前状态 */
function toast(msg, ms = 1800) {
    toastBox.textContent = msg || (secret ? '配得上的人' : !S.enabled ? '希腊字母：关' : S.cool ? '希腊字母：炫酷模式' : S.guard ? '希腊字母：开（不挡谱）' : '希腊字母：开（全屏）');
    const z = zone();
    // 打图时放到较宽的一侧，其余时候放正中偏上
    const [a, b] = z ? (z.x0 > W - z.x1 ? [0, z.x0] : [z.x1, W]) : [0, W];
    toastBox.style.left = (a + b) / 2 + 'px';
    toastBox.style.maxWidth = max(60, (b - a) * 0.86) + 'px';
    toastBox.style.top = H * 0.14 + 'px';
    toastBox.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastBox.classList.remove('show'), ms);
}

/* ---------- 游戏内切换：快速连按两次 F8 ---------- */
// 插件拿不到键盘，但 tosu 会上报聊天栏开关状态，稳定版和 lazer 都是 F8。
// 聊天栏打开后 0.9 秒内又关上，就当作一次切换；正常看聊天不会触发。
// 游戏内叠加层、OBS、浏览器可能同时开着这个插件，都会看到同一次手势。
// 所以下一档按“聊天栏打开那一刻”的状态来算，各处算出的结果相同，不会连跳两档。
// tosu 每 100~150 毫秒才刷新一次聊天栏状态，所以要等连按停下来再统一结算。
let chatWas = null, me = '';
let burst = null; // 一串连按：{ from 开始时的状态, at 每次变化的时间, opened 最近一次打开, closes 快速关上的次数 }
function hotkey(d) {
    const st = d.settings && d.settings.chatVisibilityStatus;
    if (!st) return;
    const open = Number(st.number) > 0, t = now(), flip = chatWas !== null && open !== chatWas;
    chatWas = open;
    if (t < muted) { burst = null; return; }
    if (flip && !burst && open) burst = { from: { enabled: S.enabled, guard: S.guard, cool: S.cool }, at: [], opened: t, closes: 0 };
    if (!burst) return;
    if (flip) {
        burst.at.push(t);
        if (open) burst.opened = t; else if (t - burst.opened < 900) burst.closes++;
    }
    if (t - burst.at[burst.at.length - 1] < (open ? 900 : 330)) return;
    const b = burst; burst = null;
    if (!S.hotkey || secret || !b.closes) return;
    let to = b.from;
    for (let i = 0; i < b.closes; i++) to = step(to);
    if (!switched || t - switched.t > 1500) switched = { from: b.from, t };
    switchTo(to);
}

/* ---------- F8 监听程序 ---------- */
// 聊天栏状态刷新太慢，数不准连按。helper/F8Listener.cs 直接数按键，按满时发 worthy，停手后发 rest。
// 没运行它时每 5 秒试连一次，其余功能不受影响。
let muted = 0;       // 这之前聊天栏的开关都属于连按，不拿来切档
let switched = null; // 最近一次用 F8 切档：{ from 切之前的状态, t }
function onHelper(news) {
    if (news === 'rest') muted = now() + 400; // 等 tosu 报完最后几次变化
    if (news !== 'worthy') return;
    muted = Infinity; burst = null;
    if (!S.hotkey) return;
    // 连按刚开始的几下可能已经被当成切档，退回去
    if (switched && now() - switched.t < 1500) switchTo(switched.from);
    switched = null;
    toggleSecret();
}
function connectHelper() {
    const es = new EventSource('http://127.0.0.1:24727/');
    es.onmessage = e => onHelper(e.data);
    es.onerror = () => { es.close(); if (muted === Infinity) muted = 0; setTimeout(connectHelper, 5000); };
}
function toggleSecret() {
    secret = !secret;
    clearAll(); toast(); showTiers();
    if (!active()) { setPreview(false); stopAll(); }
    nextRandom = secret ? 0 : now() + R(...lv().rnd);
}
/** 开（不挡谱） → 开（全屏） → 炫酷模式 → 关 → 开（不挡谱） */
const step = c => (!c.enabled ? { enabled: true, guard: true, cool: false }
    : c.cool ? { enabled: false, guard: true, cool: false }
    : c.guard ? { enabled: true, guard: false, cool: false }
    : { enabled: true, guard: true, cool: true });
function switchTo(next) {
    if (Object.keys(next).every(k => S[k] === next[k])) return; // 别处已经切好了
    applySettings(next);
    // 存进 tosu，下次打开还是这个状态
    fetch(`/api/counters/settings/${encodeURIComponent(me)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.entries(next).map(([uniqueID, value]) => ({ uniqueID, value }))),
    }).catch(e => console.error('设置保存失败', e));
}

/* ---------- 游戏逻辑 ---------- */
let P = null, nextBurst = 0, demoing = false, hinted = false;
const fresh = () => ({ combo: 0, miss: 0, total: 0, live: -1e9, kiai: false, brk: false, dead: false, diedAt: -1e9, diedTotal: 0 });
const schedule = () => { nextRandom = now() + R(...lv().rnd); };

function randomEvent() {
    const c = [() => rain(14), () => rain(14), () => barrage(10), () => dvd(), () => vortex()];
    if (on('fxScare')) c.push(() => scare(null, 'slide', true), () => scare(null, 'slide', true), () => scare(null, null, true));
    if (secret) for (const k of ['slam', 'drop', 'spin', 'swarm']) c.push(() => scare(null, k, true));
    pick(c)();
}
/** 还能不能再加演出 */
const room = () => fx.length < (lv().max || 8) && (!wild() || onScreen < lv().letters);
/** 炫酷模式：连击途中也不停地冒字母 */
function coolCombo(c) {
    const every = lv().step;
    if (floor(c / every) > floor(P.combo / every) && room()) pick([() => rain(6), () => barrage(6), () => { missDrop(true); missDrop(true); }])();
}
function onCombo(c) {
    if (wild()) coolCombo(c);
    const n = floor(c / S.comboStep), was = floor(P.combo / S.comboStep);
    if (n <= was || !on('fxTier')) return;
    if (n <= 7) { setTier(n); tierUp(n - 1); } // 一次跨多档也只演最高档
    else if (n % 2 === 0) { tierUp(6); if (n % 4 === 0) vortex(); }
    else rain(16);
}
function onBreak(lost) {
    const L = LETTERS[max(0, min(7, tier) - 1)];
    const big = lost >= min(50, S.comboStep);
    if (big && on('fxBreak')) fallOff(L);
    if (tier) setTier(0, true);
    if (big && random() < lv().p) setTimeout(() => { if (inPlay && !paused) scare(L); }, on('fxBreak') ? 1100 : 0);
}
function onFail() {
    clearAll();
    setTier(0, true);
    if (on('fxScare')) scare(LETTERS[6], 'slam', true);
    rain(26);
}
function begin() {
    clearAll(); P = fresh(); setTier(0); schedule();
    if (on('fxIntro')) parade(1750, true);
}
function stopAll() {
    inPlay = false; P = null;
    setPaused(false); clearAll(); setTier(0); showTiers();
}
/** 判断是不是 mania 4K，并跟踪皮肤变化 */
function track(d) {
    const p = d.play || {}, b = d.beatmap || {}, lz = game.lazer;
    const mode = (d.state.name === 'play' && p.mode && p.mode.name) || (b.mode && b.mode.name);
    const cs = b.stats && b.stats.cs; // mania 的 CS 就是键数；converted 会被 HR/EZ 改掉，所以用 original
    game.ok = mode === 'mania' && round(Number(cs && cs.original)) === KEYS;
    game.lazer = d.client === 'lazer';
    const skin = (d.folders && d.folders.skin) || '';
    if (skin !== game.skin || lz !== game.lazer) loadSkin(skin);

    // 没铺满画面时，在选歌界面提示一次怎么调整
    const r = d.settings && d.settings.resolution;
    if (!hinted && r && d.state.name === 'selectPlay' && window.parent !== window) {
        hinted = true;
        const rw = r.fullscreen ? r.widthFullscreen : r.width, rh = r.fullscreen ? r.heightFullscreen : r.height;
        if (rw > 0 && rh > 0 && (W < rw * 0.93 || H < rh * 0.93)) toast('希腊字母插件没有铺满画面：请在叠加层编辑模式里把它拖到左上角，再右键选 reset', 9000);
    }
}
function onData(d) {
    if (!d || !d.state) return;
    track(d); hotkey(d);
    if (demoing || !active()) return;
    const play = d.state.name === 'play' && game.ok, p = d.play || {}, b = d.beatmap || {};
    if (play !== inPlay) {
        const finished = inPlay && P && !P.dead && P.total > 0 && d.state.name === 'resultScreen', rank = P && P.rank;
        inPlay = play;
        if (play) {
            const seen = Object.values(p.hits || {}).some(v => v > 0);
            P = fresh();
            if (!seen) begin();
            else { clearAll(); P.live = 1e12; schedule(); } // 中途打开开关：直接接上当前进度
        } else {
            P = null; clearAll(); setTier(0); setPaused(false);
            if (finished && on('fxResult')) parade(3300, /^(X|S|SS|A)H?$/i.test(rank || (p.rank && p.rank.current) || ''));
        }
        showTiers();
    }
    if (!play) return;
    const h = p.hits || {}, live = (b.time && b.time.live) || 0;
    const miss = h['0'] | 0, combo = (p.combo && p.combo.current) | 0;
    const total = miss + (h['50'] | 0) + (h['100'] | 0) + (h['300'] | 0) + (h.geki | 0) + (h.katu | 0);
    // tosu 的 failed 只表示血量见底。NoFail、多人模式里还会继续打，所以不能当成这局结束。
    // 死亡时音乐会停，看起来和暂停一样，这时不能把死亡演出藏起来。
    const empty = !!p.failed && total > 0 && !/NF/i.test((p.mods && p.mods.name) || '');
    setPaused(isPaused(d, live) && !empty);
    const rate = b.stats && b.stats.bpm && Number(b.stats.bpm.realtime);
    if (rate > 0) bpm = rate;

    // 重开或回放倒退：重置，不当成断连
    if (total < P.total || live < P.live - 1500) {
        if (total === 0) begin();
        P.total = total; P.miss = miss; P.combo = combo; P.live = live; P.dead = false;
        setTier(min(7, floor(combo / S.comboStep)));
        return;
    }
    P.live = live;
    if (paused) return;

    if (!empty) P.dead = false;
    else if (!P.dead && now() - P.diedAt > 15000) { P.dead = true; P.diedAt = now(); P.diedTotal = total; onFail(); }
    if (P.dead && total > P.diedTotal + 2) P.dead = false; // 还有新的判定，说明没有真的结束
    if (P.dead) { P.combo = combo; P.miss = miss; P.total = total; return; }

    if (combo > P.combo) onCombo(combo);
    else if (combo < P.combo && total > P.total) onBreak(P.combo);
    if (miss > P.miss && on('fxMiss')) for (let i = lv().miss || 1; i--;) missDrop(wild());
    P.combo = combo; P.miss = miss; P.total = total;
    if (p.rank && p.rank.current && total) P.rank = p.rank.current;

    const kiai = !!b.isKiai && on('fxKiai');
    if (kiai && !P.kiai) { vortex(); dance(); nextBurst = now() + (lv().burst || 0); }
    else if (kiai && wild() && now() > nextBurst) { nextBurst = now() + lv().burst; vortex(); }
    if (secret && total > 0) dance(); // 全程蹦迪
    else if (!kiai && party) party.end = true;
    P.kiai = kiai;

    const brk = !!b.isBreak && total > 0;
    if (brk && !P.brk) { if (!scare(null, 'slide') && on('fxRandom')) dvd(6000); }
    P.brk = brk;

    if (on('fxRandom') && total > 0 && now() > nextRandom) {
        schedule();
        if (room()) randomEvent();
    }
}
/** 是否暂停。tosu 4.15.2 之前没有这个状态，改看谱面时间是不是停住了 */
let stillAt = 0, stillLive = null, pausedAt = 0;
function isPaused(d, live) {
    // 新版的 paused 也只是“这次刷新时间没走”，偶尔会误报，所以同样要持续一小段才算
    const still = d.game && typeof d.game.paused === 'boolean' ? d.game.paused : live > 0 && live === stillLive;
    stillLive = live;
    if (!still) { stillAt = now(); return false; }
    return now() - stillAt > 280;
}
function setPaused(v) {
    if (v === paused) return;
    paused = v;
    stage.classList.toggle('off', v);
    if (v) { pausedAt = now(); if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    else { nextRandom += now() - pausedAt; if (fx.length) wake(); }
}

/* ---------- 预览 ---------- */
const DEMO = !location.host || new URLSearchParams(location.search).has('demo'); // 双击打开本地文件也进预览
const SHOW = [
    ['开场亮相', () => parade(1750, true)],
    ['升段 α', () => { setTier(1); tierUp(0); }],
    ['跳脸：砸脸', () => scare(null, 'slam', true)],
    ['自由下落', () => rain(20)],
    ['跳脸：天降', () => scare(null, 'drop', true)],
    ['弹幕', () => barrage(12)],
    ['升段 η', () => { setTier(7); tierUp(6); }],
    ['跳脸：侧滑', () => scare(null, 'slide', true)],
    ['Kiai 蹦迪', () => { vortex(); dance(); setTimeout(() => { if (party) party.end = true; }, 6000); }],
    ['跳脸：旋转', () => scare(null, 'spin', true)],
    ['DVD 弹跳', () => dvd(7000)],
    ['断连坠落', () => { fallOff(pick(LETTERS)); setTier(0, true); }],
    ['跳脸：合体', () => scare(null, 'swarm', true)],
    ['Miss', () => missDrop()],
    ['结算：过了', () => parade(3300, true)],
    ['结算：没过', () => parade(3300, false)],
];
let demoTimer = 0, demoI = 0;
const autoplay = on => {
    clearTimeout(demoTimer); demoTimer = 0;
    if (!on) return;
    const go = () => {
        if (room()) SHOW[demoI++ % SHOW.length][1]();
        demoTimer = setTimeout(go, S.cool ? 1200 : 2600);
    };
    go();
};
function setPreview(on) {
    if (on === demoing) return;
    demoing = on;
    clearAll(); setTier(0); inPlay = false; P = null; showTiers(); autoplay(on);
}
function demoPanel() {
    document.body.classList.add('demo');
    const box = $('panel'), lane = $('lane'); box.hidden = false; lane.hidden = false;
    const btn = (name, fn) => { const b = document.createElement('button'); b.textContent = name; b.onclick = () => fn(b); box.append(b); return b; };
    const p = document.createElement('p'); p.textContent = '点按钮看单个演出。中间暗色条代表读谱区。'; box.append(p);
    btn('不挡谱：开', b => { S.guard = !S.guard; b.textContent = `不挡谱：${S.guard ? '开' : '关'}`; });
    btn('炫酷模式：关', b => { S.cool = !S.cool; b.textContent = `炫酷模式：${S.cool ? '开' : '关'}`; });
    btn('▶ 自动轮播', b => { const on = !demoTimer; autoplay(on); b.textContent = on ? '■ 停止轮播' : '▶ 自动轮播'; });
    for (const [name, fn] of SHOW) btn(name, fn);
}

/* ---------- 连接 tosu ---------- */
function connect(path, onOpen, onMsg, onLost) {
    let ws;
    try { ws = new WebSocket(`ws://${location.host}${path}?l=${encodeURIComponent(me)}`); }
    catch { return; }
    ws.onopen = () => onOpen(ws);
    ws.onmessage = e => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m && !m.error) onMsg(m);
    };
    ws.onclose = () => { if (onLost) onLost(); setTimeout(connect, 1500, path, onOpen, onMsg, onLost); };
}

resize();
ready.then(() => {
    allLoaded = LETTERS.every(L => L.s.length);
    // 预热：先把所有图上传到显卡，第一次出现时不卡
    let n = 0;
    add({ step: () => ++n < 4, draw() { for (const L of LETTERS) for (const s of L.s) { put(s, W * 0.05, H / 2, SMALL_H * 0.5, 0, 0.005); put(s, W * 0.05, H / 2, SMALL_H + 1, 0, 0.005); } } });
    if (DEMO) { demoing = true; demoPanel(); showTiers(); }
    if (!location.host) return; // 直接双击打开的本地文件，只能预览
    me = window.COUNTER_PATH || decodeURIComponent(location.pathname.replace(/^\/|\/[^/]*$/g, ''));
    if (DEMO) return;
    connect('/websocket/commands', ws => ws.send(`getSettings:${encodeURI(me)}`), m => {
        let v = m.message;
        if (!/^(get|update)Settings$/.test(m.command) || !v || v.error) return;
        if (Array.isArray(v)) v = Object.fromEntries(v.map(x => [x.uniqueID, x.value]));
        applySettings(v);
    });
    connectHelper();
    connect('/websocket/v2', ws => ws.send('applyFilters:' + JSON.stringify([
        'state', 'game', 'client',
        { field: 'settings', keys: ['chatVisibilityStatus', 'resolution'] },
        { field: 'folders', keys: ['skin'] },
        { field: 'play', keys: ['failed', 'hits', 'combo', 'rank', 'mode', { field: 'mods', keys: ['name'] }] },
        { field: 'beatmap', keys: ['isKiai', 'isBreak', 'time', 'mode', { field: 'stats', keys: ['bpm', 'cs'] }] },
    ])), onData, () => { chatWas = null; if (inPlay && !demoing) stopAll(); });
});
window.__glc = {
    S, SHOW, game, applySettings, onData, zone, spots, parseSkin, maniaZone, setSkin(v) { maniaSkin = v; placeTiers(); },
    get fx() { return fx.length; }, get shows() { return shows; }, get running() { return !!raf; }, get tier() { return tier; }, get secret() { return secret; }, get size() { return [W, H]; },
    get vis() { return [...stage.querySelectorAll('#low img,#high img')].filter(e => e.style.visibility === 'visible'); },
};
})();
