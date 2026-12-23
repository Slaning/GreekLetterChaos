// 不需要浏览器和依赖：node test/run.mjs
// 用极简的假 DOM 和假时钟运行插件，检查触发逻辑、旧版 tosu 兼容和“不遮挡读谱区”。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../GreekLetterChaos');
const code = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const sizes = new Map(); // 每次 boot 都要用，读一次就够
const pngSize = f => { if (!sizes.has(f)) { const b = fs.readFileSync(path.join(root, f)); sizes.set(f, [b.readUInt32BE(16), b.readUInt32BE(20)]); } return sizes.get(f); };

async function boot(w = 1920, h = 1080) {
    // 固定随机种子，每次结果都一样，不会时好时坏
    let seed = 20261223;
    const FixedMath = Object.create(Math, { random: { value: () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; } } });
    let time = 1000, frames = [], timers = [], id = 0;
    const posts = [], errors = []; let es;
    class El {
        constructor() {
            this.children = []; this.hidden = false; this.textContent = '';
            this.style = { setProperty(k, v) { this[k] = v; } };
            const c = new Set(); this.names = c;
            this.classList = { add: (...a) => a.forEach(x => c.add(x)), remove: (...a) => a.forEach(x => c.delete(x)), contains: x => c.has(x), toggle: (x, on) => ((on ?? !c.has(x)) ? c.add(x) : c.delete(x)) };
        }
        append(...e) { this.children.push(...e); }
        querySelectorAll() { return [...els.low.children, ...els.high.children]; }
    }
    class Image extends El {
        constructor(iw, ih) { super(); this.width = iw; this.height = ih; }
        async decode() { [this.naturalWidth, this.naturalHeight] = pngSize(this.src); }
    }
    const els = Object.fromEntries(['stage', 'low', 'high', 'tiers', 'toast', 'panel', 'lane'].map(k => [k, new El()]));
    const sb = {
        console: { ...console, error: (...a) => errors.push(a.join(' ')) },
        Image, URLSearchParams, Math: FixedMath, performance: { now: () => time },
        document: { getElementById: k => els[k], createElement: () => new El(), body: new El(), documentElement: {} },
        location: { host: 'localhost:24050', search: '', pathname: '/GreekLetterChaos/' },
        innerWidth: w, innerHeight: h, addEventListener() {},
        IntersectionObserver: class { observe() {} },
        WebSocket: class { send() {} },
        EventSource: class { constructor() { es = this; } close() { this.closed = true; } },
        fetch: async (url, o) => { if (o && o.method === 'POST') posts.push([url, o.body]); return { ok: false }; },
        requestAnimationFrame: f => { frames.push([++id, f]); return id; },
        cancelAnimationFrame: i => { frames = frames.filter(x => x[0] !== i); },
        setTimeout: (f, d = 0, ...a) => { timers.push({ i: ++id, t: time + d, f, a }); return id; },
        setInterval: (f, e) => { timers.push({ i: ++id, t: time + e, f, a: [], e }); return id; },
        clearTimeout: i => { timers = timers.filter(x => x.i !== i); },
        clearInterval: i => { timers = timers.filter(x => x.i !== i); },
    };
    sb.window = sb; sb.parent = sb;
    vm.runInNewContext(code, sb, { filename: 'main.js' });
    for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r));
    const adv = (ms, step = 16) => {
        const end = time + ms;
        while (time < end) {
            time = Math.min(end, time + step);
            for (const x of timers.filter(y => y.t <= time)) { if (x.e) x.t += x.e; else timers = timers.filter(y => y !== x); x.f(...x.a); }
            const c = frames; frames = [];
            for (const [, f] of c) f(time);
        }
    };
    adv(200);
    const G = sb.__glc;
    /** 从 transform 算出字母旋转后的左右边缘 */
    const span = e => {
        const m = e.style.transform.match(/translate3d\(([-\d.]+)px,([-\d.]+)px,0\) rotate\(([-\d.]+)rad\) scale\(([\d.]+)\)/).slice(1).map(Number);
        const half = (Math.abs(Math.cos(m[2])) * e.width + Math.abs(Math.sin(m[2])) * e.height) * m[3] / 2;
        return [m[0] - half, m[0] + half];
    };
    return { get es() { return es; }, G, adv, els, posts, errors, span, st: () => ({ fx: G.fx, run: G.running, tier: G.tier, bar: els.tiers.classList.contains('show'), off: els.stage.classList.contains('off'), vis: G.vis.length, toast: els.toast.textContent }) };
}

let bad = 0, n = 0;
const ok = (name, pass, info) => { n++; if (!pass) { bad++; console.log('✗', name, info === undefined ? '' : JSON.stringify(info)); } };
/** 造一份 tosu v2 数据；old 表示 4.15.2 之前的版本 */
const data = (o = {}, old = false) => {
    const d = {
        state: { name: o.st || 'play' }, client: o.lazer ? 'lazer' : 'stable', folders: { skin: 'x' },
        settings: { chatVisibilityStatus: { number: o.chat ? 1 : 0 } }, game: { paused: !!o.pause, focused: true },
        play: { mode: { name: o.mode || 'mania' }, failed: !!o.fail, hits: { 0: o.miss || 0, 50: 0, 100: 0, 300: o.n || 0, geki: 0, katu: 0 }, combo: { current: o.c || 0 }, rank: { current: o.rank || 'A' }, mods: { name: o.mods || '' } },
        beatmap: { mode: { name: o.mode || 'mania' }, isKiai: !!o.kiai, isBreak: !!o.brk, time: { live: o.t || 0 }, stats: { bpm: { realtime: 180 }, cs: { original: o.keys || 4, converted: 5.2 } } },
    };
    if (old) { delete d.game; delete d.play.failed; delete d.beatmap.isKiai; delete d.beatmap.isBreak; }
    return d;
};

/* ---------- 触发逻辑 ---------- */
{
    const { G, adv, st, errors, posts, els } = await boot();
    let x; const send = (o, ms = 100, old) => { G.onData(data(o, old)); adv(ms); x = st(); };
    const wait = ms => { adv(ms); x = st(); };
    G.applySettings({ fxRandom: false, intensity: '发疯' });
    send({ st: 'selectPlay' }); ok('选歌界面不显示', x.fx === 0 && !x.run && !x.bar, x);
    send({ t: -500 }); ok('开场亮相', x.fx === 1 && x.bar, x);
    wait(4000); ok('演完停止渲染', !x.run && x.vis === 0, x);
    send({ t: 2000, n: 99, c: 99 }); ok('99 连不升段', x.tier === 0 && x.fx === 0, x);
    send({ t: 2100, n: 100, c: 100 }); ok('100 连升 α', x.tier === 1 && x.fx === 1, x); wait(3000);
    send({ t: 5000, n: 720, c: 720 }); ok('跨档直达 η 只演一次', x.tier === 7 && x.fx === 1, x); wait(3000);
    for (let i = 0; i < 6; i++) send({ t: 5200, n: 720, c: 720, pause: true }); ok('暂停时隐藏并停止渲染', !x.run && x.off, x);
    send({ t: 5200, n: 720, c: 720 }); ok('继续后恢复', !x.off, x);
    send({ t: 5400, n: 720, miss: 1, c: 0 }, 50); ok('断连', x.fx === 2 && x.tier === 0, x);
    wait(1150); ok('断连后跳脸', x.fx >= 1, x); wait(9000); ok('全部收尾', x.fx === 0 && !x.run && x.vis === 0, x);
    send({ t: 9000, n: 730, miss: 1, c: 10, kiai: true }); ok('进入 Kiai', x.fx === 2, x);
    wait(5000); ok('蹦迪持续', x.fx === 1 && x.run, x);
    send({ t: 14100, n: 740, miss: 1, c: 20 }); wait(1500); ok('Kiai 结束退场', x.fx === 0, x);
    send({ t: 100 }); ok('重开不算断连', x.fx === 1 && x.tier === 0, x); wait(4000);
    send({ t: 4000, n: 300, c: 300 }); wait(3000); send({ t: 1000, n: 120, c: 120 }); ok('回放倒退静默同步', x.fx === 0 && x.tier === 1, x);
    send({ t: 5000, n: 130, c: 130, brk: true }); ok('休息段', x.fx === 1, x); wait(12000);
    send({ t: 6000, n: 130, miss: 9, fail: true }); ok('死亡', x.fx === 2, x);
    send({ t: 6100, n: 130, miss: 9, fail: true }); ok('死亡只触发一次', x.fx === 2, x); wait(12000);
    send({ st: 'selectPlay' }); ok('退出后清空', x.fx === 0 && !x.bar, x);
    send({ t: 0 }); wait(4000); send({ t: 3000, n: 50, c: 50, rank: 'S' }); send({ st: 'resultScreen' }); ok('结算演出', x.fx === 1, x);
    wait(6000); ok('结算结束', !x.run, x); send({ st: 'selectPlay' });

    for (const o of [{ keys: 7 }, { keys: 5 }, { mode: 'osu' }, { mode: 'taiko' }, { mode: 'fruits' }]) {
        send({ t: 0, ...o }); send({ t: 3000, n: 400, c: 400, kiai: true, ...o }); send({ t: 3100, n: 400, miss: 3, ...o });
        ok('非 mania 4K 不显示 ' + JSON.stringify(o), x.fx === 0 && x.tier === 0 && !x.bar && !x.run, x); send({ st: 'selectPlay', ...o });
    }

    // 总开关与 F8
    send({ t: 3000, n: 150, c: 150 }); G.applySettings({ enabled: false }); x = st(); ok('关闭后立刻清空', x.fx === 0 && !x.run && !x.bar && x.vis === 0, x);
    for (let i = 0; i < 5; i++) send({ t: 5000 + i * 100, n: 400 + i * 200, c: i % 2 ? 0 : 500, miss: i, kiai: true }); ok('关闭期间不渲染', x.fx === 0 && !x.run, x);
    G.applySettings({ enabled: true }); wait(1000); send({ t: 7000, n: 1300, miss: 4, c: 330 }); ok('中途打开直接接上', x.fx === 0 && x.tier === 3 && x.bar, x);
    send({ st: 'selectPlay' }); wait(2000);
    const mode = () => [G.S.enabled, G.S.guard, G.S.cool].join(), tap = ms => { for (let t = 0; t < ms; t += 100) send({ st: 'selectPlay', chat: 1 }); for (let t = 0; t < 800; t += 100) send({ st: 'selectPlay' }); };
    tap(200); ok('F8×2：全屏', mode() === 'true,false,false', mode()); ok('显示状态提示', els.toast.textContent.includes('全屏'));
    tap(200); ok('F8×2：炫酷', mode() === 'true,true,true', mode()); ok('提示炫酷模式', els.toast.textContent.includes('炫酷模式'), els.toast.textContent);
    tap(200); ok('F8×2：关', mode() === 'false,true,false', mode()); tap(200); ok('F8×2：开', mode() === 'true,true,false', mode());
    ok('状态写回 tosu', posts.length === 4 && posts[0][0] === '/api/counters/settings/GreekLetterChaos', posts);
    tap(1300); ok('正常看聊天不触发', mode() === 'true,true,false'); G.applySettings({ hotkey: false }); tap(200); ok('手势可关闭', mode() === 'true,true,false');

    // 旧版 tosu：没有 game / failed / isKiai / isBreak
    const old = (o, ms = 100) => send(o, ms, true);
    old({ st: 'selectPlay' }); old({ t: -300 }); ok('旧版：开场', x.fx === 1, x); for (let i = 0; i < 30; i++) old({ t: i * 100 });
    old({ t: 4000, n: 100, c: 100 }); ok('旧版：升段', x.tier === 1 && x.fx === 1, x);
    for (let i = 0; i < 6; i++) old({ t: 4000, n: 100, c: 100 }); ok('旧版：时间停住视为暂停', x.off && !x.run, x);
    old({ t: 4100, n: 101, c: 101 }); ok('旧版：继续', !x.off && x.fx === 1, x);
    old({ t: 4300, n: 102, miss: 1 }); ok('旧版：断连', x.tier === 0 && x.fx >= 2, x); wait(9000); old({ st: 'selectPlay' });
    G.onData({ state: { name: 'play' } }); G.onData({}); G.onData(null); ok('残缺数据不报错', true);
    G.applySettings({ comboStep: '', laneWidth: 'abc', intensity: '不存在' }); ok('异常设置有兜底', G.S.comboStep === 100 && G.S.laneWidth === 30);

    // 长时间游玩不堆积
    G.applySettings({ fxRandom: true, intensity: '发疯' }); let mx = 0;
    for (let i = 1; i < 240; i++) { send({ t: i * 500, n: i * 9, miss: i / 11 | 0, c: (i % 37) * 9, kiai: i % 80 > 50 }, 500); mx = Math.max(mx, x.fx); }
    ok('发疯档两分钟不堆积', mx < 25, mx); ok('没有报错', errors.length === 0, errors);
}

/* ---------- F8 连按 ---------- */
/**
 * 模拟在 ms 毫秒内按 n 下 F8。插件每 poll 毫秒看到一次聊天栏状态；
 * helper 为 true 时监听程序也在运行：一秒内满 11 下发 worthy，停手半秒发 rest。
 */
function mash(w, n, ms, poll, { o = { st: 'selectPlay' }, phase = 0.5, helper = true } = {}) {
    const start = -poll * phase, gap = ms / n, at = i => start + gap * i; // 第 i 下的时间
    const news = [];
    if (helper && n >= 11 && gap * 10 <= 1000) news.push([at(11), 'worthy'], [at(n) + 500, 'rest']);
    let next = 0;
    for (let t = 0; t < ms + 1500; t += 10) {
        while (news.length && news[0][0] <= t) w.es.onmessage({ data: news.shift()[1] });
        if (t >= next) { next += poll; w.G.onData(data({ ...o, chat: Math.min(n, Math.max(0, Math.floor((t - start) / gap))) % 2 })); }
        w.adv(10, 10);
    }
    if (n % 2) for (let i = 0; i < 12; i++) { w.G.onData(data(o)); w.adv(100); } // 单数次会留着聊天栏，再关上
}
{
    const fresh = async () => { const w = await boot(); w.G.applySettings({ fxRandom: false, fxIntro: false }); w.G.onData(data({ st: 'selectPlay' })); return w; };
    const mode = w => [w.G.S.enabled, w.G.S.guard, w.G.S.cool, w.G.secret].join();
    // 从 11 下到 30 下，各种刷新率和时机：都能进、不切档、同样方式退出
    for (const n of [11, 12, 15, 20, 25, 30]) for (const poll of [100, 150]) for (const phase of [0.1, 0.5, 0.9]) {
        const tag = `一秒 ${n} 下/${poll}ms/${phase}：`, w = await fresh();
        mash(w, n, 1000, poll, { phase }); ok(tag + '进入隐藏模式且不切档', mode(w) === 'true,true,false,true', mode(w)); ok(tag + '提示', w.els.toast.textContent === '配得上的人', w.els.toast.textContent);
        mash(w, 2, 300, 100); ok(tag + '隐藏模式里普通双击不切档', mode(w) === 'true,true,false,true', mode(w));
        mash(w, n, 1000, poll, { phase }); ok(tag + '同样的方式退出', mode(w) === 'true,true,false,false', mode(w));
        mash(w, 2, 350, 100); ok(tag + '退出后双击照常切档', mode(w) === 'true,false,false,false', mode(w));
    }
    { const w = await fresh(); mash(w, 45, 3000, 100); ok('一直按不停只触发一次，也不切档', mode(w) === 'true,true,false,true', mode(w)); }
    { const w = await fresh(); mash(w, 10, 1000, 100); ok('一秒 10 下不进', !w.G.secret, mode(w)); }
    { const w = await fresh(); mash(w, 15, 1000, 100, { helper: false }); ok('没有监听程序时不会靠猜测进入', !w.G.secret, mode(w)); }
    { const w = await fresh(); for (let i = 0; i < 4; i++) mash(w, 2, 350, 100); ok('正常双击切换四次不会误入', mode(w) === 'true,true,false,false', mode(w)); }
    { const w = await fresh(); mash(w, 4, 800, 100); ok('连着两次双击算切两档', mode(w) === 'true,true,true,false', mode(w)); }
    { const w = await fresh(); w.G.applySettings({ enabled: false }); mash(w, 11, 1000, 100); ok('总开关关着也能进', w.G.secret); w.G.onData(data({ t: 3000, n: 50, c: 5 })); w.adv(100); w.G.onData(data({ t: 3100, n: 51, c: 6 })); w.adv(100); ok('隐藏模式正常演出', w.st().fx > 0, w.st());
        mash(w, 11, 1000, 100, { o: { t: 3200, n: 52, c: 7 } }); ok('退出后回到关闭', !w.G.secret && !w.st().run && w.st().vis === 0, w.st()); }
    { const w = await fresh(); mash(w, 11, 1000, 100); w.G.applySettings({ enabled: false }); ok('设置里关总开关能停掉隐藏模式', !w.G.secret); }
    { const w = await fresh(); w.G.applySettings({ hotkey: false }); mash(w, 15, 1000, 100); ok('关掉游戏内切换后连按无效', mode(w) === 'true,true,false,false', mode(w)); }
    { // 总开关关着、预览开着：隐藏模式里会预览，退出后要停下
        const w = await fresh(); w.G.applySettings({ enabled: false, preview: true }); mash(w, 11, 1000, 100); w.G.applySettings({ preview: true }); w.adv(3000); ok('隐藏模式里可以预览', w.st().fx > 0, w.st());
        mash(w, 11, 1000, 100); w.adv(6000); ok('退出隐藏模式后预览也停下', !w.G.secret && w.st().fx === 0 && w.st().vis === 0, w.st());
    }
    { // 监听程序中途退出：不会一直屏蔽双击，并且会自动重连
        const w = await fresh(), old = w.es; old.onmessage({ data: 'worthy' }); old.onerror(); ok('断开后关掉连接', old.closed);
        w.adv(5100); ok('断开后自动重连', w.es !== old && !w.es.closed); w.es.onmessage({ data: 'worthy' }); w.es.onmessage({ data: 'rest' }); w.adv(500);
        mash(w, 2, 350, 100); ok('断开重连后双击仍可用', mode(w) === 'true,false,false,false', mode(w));
    }
}

/* ---------- 死亡 ---------- */
{
    const go = async (set = {}) => { const w = await boot(); w.G.applySettings({ fxRandom: true, ...set }); w.G.onData(data({ st: 'selectPlay' })); w.G.onData(data({ t: 0 })); w.adv(3000); for (let i = 1; i < 50; i++) { w.G.onData(data({ t: i * 100, n: i, c: i })); w.adv(100); } return w; };
    const keep = (w, k, o) => { const from = w.G.shows; for (let i = 0; i < k; i++) { w.G.onData(data(o(i))); w.adv(100); } return w.G.shows - from; };
    for (const set of [{}, { cool: true }]) {
        const tag = set.cool ? '炫酷：' : '';
        let w = await go(set); w.G.onData(data({ t: 5000, n: 50, miss: 1, fail: true })); w.adv(100); ok(tag + '死亡演出出现', w.st().fx >= 2, w.st());
        for (let i = 0; i < 10; i++) { w.G.onData(data({ t: 5000, n: 50, miss: 1, fail: true, pause: true })); w.adv(100); } ok(tag + '死亡时音乐停住，演出不会被藏起来', !w.st().off && w.st().vis > 0, w.st());
        let c = keep(w, 600, i => ({ t: 5100 + i * 100, n: 51 + i, miss: 1, c: i })); ok(tag + '血见底但还在继续打，演出恢复', c >= 5, c);
        w = await go(set); keep(w, 600, i => ({ t: 5000 + i * 100, n: 50 + i, miss: 1, c: i, fail: true })) >= 5 || ok(tag + '血一直是 0 也继续演出', false);
        w = await go(set); w.G.onData(data({ t: 5000, n: 50, miss: 1, fail: true })); w.adv(3000); w.G.onData(data({ t: -500, fail: true })); w.adv(100);
        c = keep(w, 600, i => ({ t: i * 100, n: i, c: i, fail: i < 5 && i === 0 })); ok(tag + '死后立刻重开，新的一局正常', c >= 5 && w.st().bar, c);
    }
    let w = await go({ fxRandom: false }); const a = w.G.shows; w.G.onData(data({ t: 5000, n: 50, miss: 1, c: 1, fail: true, mods: 'NFDT' })); w.adv(100); ok('NoFail 不演死亡', w.G.shows - a <= 1, w.G.shows - a);
    w = await boot(); w.G.onData(data({ st: 'selectPlay' })); w.G.onData(data({ t: -900, fail: true })); w.adv(100); w.G.onData(data({ t: -800, fail: true })); w.adv(100); ok('开局血条还没涨起来不算死亡', w.st().fx === 1, w.st());
    w = await go({ fxRandom: true, intensity: '发疯' }); const n = keep(w, 600, i => ({ t: 5000 + i * 100, n: 50 + i, c: 1, pause: i % 3 === 0 })); ok('暂停状态偶尔误报不影响演出', n >= 8 && !w.st().off, n);
}

/* ---------- 炫酷模式：频率、负载、开关 ---------- */
{
    /** 模拟两分钟游玩，返回演出次数和同屏字母数 */
    const play = async set => {
        const w = await boot(), { G, adv, st, errors } = w; G.applySettings({ fxIntro: false, ...set }); if (set.secret) w.es.onmessage({ data: 'worthy' }); G.onData(data({ st: 'selectPlay' }));
        const from = G.shows; let vis = 0, fx = 0, c = 0, miss = 0, idle = 0, blank = 0;
        for (let i = 1; i <= 1200; i++) {
            c++; if (i % 170 === 0) { miss++; c = 0; }
            G.onData(data({ t: i * 100, n: i, miss, c: c * 3, kiai: i > 500 && i < 800 })); adv(100, 20);
            const x = st(); vis = Math.max(vis, x.vis); fx = Math.max(fx, x.fx); blank = x.vis ? 0 : blank + 100; idle = Math.max(idle, blank);
        }
        return { shows: G.shows - from, vis, fx, idle, err: errors.length };
    };
    const base = { intensity: '正常' }, normal = await play(base), crazy = await play({ intensity: '发疯' }), cool = await play({ ...base, cool: true }), hidden = await play({ ...base, secret: true });
    ok('隐藏模式密集得多', hidden.shows >= 550 && hidden.vis <= 320, hidden);
    console.log('两分钟演出次数  正常', normal.shows, ' 发疯', crazy.shows, ' 炫酷', cool.shows, ' 隐藏', hidden.shows, '\n炫酷同屏最多', cool.vis, '个字母，最长空白', cool.idle, 'ms；正常最长空白', normal.idle, 'ms');
    ok('炫酷模式两分钟 200 次左右', cool.shows >= 160 && cool.shows <= 260, [normal.shows, cool.shows]);
    ok('炫酷模式明显多于发疯', cool.shows >= crazy.shows * 1.8, [crazy.shows, cool.shows]);
    ok('炫酷模式负载有上限', cool.fx <= 20 && cool.vis <= 180, cool); ok('炫酷模式没有报错', cool.err === 0);
    const none = { fxScare: false, fxRandom: false, fxTier: false, fxBreak: false, fxKiai: false, fxMiss: false, fxIntro: false, fxResult: false };
    ok('普通模式尊重单项开关', (await play(none)).shows === 0); const free = await play({ ...none, cool: true, intensity: '收敛' });
    ok('炫酷模式无视单项开关和强度', free.shows >= 160, free);
    const { G, adv, st } = await boot(); G.applySettings({ fxIntro: false, fxRandom: true }); G.onData(data({ st: 'selectPlay' })); G.onData(data({ t: 3000, n: 50, c: 5 })); adv(200);
    G.applySettings({ cool: true }); G.onData(data({ t: 3200, n: 52, c: 7 })); adv(100); ok('打图中打开立刻开演', st().fx >= 1, st());
    G.applySettings({ enabled: false }); ok('炫酷模式下关总开关立刻清空', st().fx === 0 && st().vis === 0, st());
}

/* ---------- 叠加层和浏览器同时开着时，一次手势只切一档 ---------- */
for (const lag of ['同时', '先收到设置再收到聊天栏关闭', '一边慢一拍']) {
    const a = await boot(), b = await boot(), both = [a, b];
    const sync = () => { for (const [i, w] of both.entries()) for (const p of w.posts.splice(0)) both[1 - i].G.applySettings(Object.fromEntries(JSON.parse(p[1]).map(x => [x.uniqueID, x.value]))); };
    both.forEach(w => { w.G.applySettings({ fxRandom: false }); w.G.onData(data({ st: 'selectPlay' })); });
    const seen = [];
    const rest = (w, k) => { for (let t = 0; t < k; t++) { w.G.onData(data({ st: 'selectPlay' })); w.adv(100); } };
    for (let i = 0; i < 4; i++) {
        both.forEach(w => { w.G.onData(data({ st: 'selectPlay', chat: 1 })); w.adv(200); });
        rest(a, 6); if (lag !== '同时') sync(); if (lag === '一边慢一拍') b.adv(400);
        rest(b, 6); sync(); both.forEach(w => w.adv(300));
        seen.push(both.map(w => `${w.G.S.enabled},${w.G.S.guard},${w.G.S.cool}`).join('|'));
    }
    ok(`双开：${lag}`, seen.join(' ') === ['true,false,false', 'true,true,true', 'false,true,false', 'true,true,false'].map(x => `${x}|${x}`).join(' '), seen);
}

/* ---------- 不遮挡读谱区 ---------- */
const skins = {
    居中: 'Keys: 4\nColumnStart: 285\nColumnWidth: 70,70,70,70\nColumnSpacing: 2,2,2', 偏左: 'Keys: 4\nColumnStart: 0 //注释\nColumnWidth: 38,38,38,38',
    偏右: 'Keys: 7\nColumnStart: 1\n[Mania]\nColumnStart: 400\nColumnWidth: 40,40,40,40\nKeys: 4', 超宽: 'Keys: 4\nColumnStart: 230\nColumnWidth: 98,98,98,98', 默认: '', lazer: '',
};
let count = 0;
for (const [w, h] of [[1920, 1080], [2560, 1440], [3440, 1440], [1366, 768], [1024, 768], [3840, 2160]]) {
    const { G, adv, span, errors } = await boot(w, h);
    for (const [name, ini] of Object.entries(skins)) {
        const D = data({ t: 5000, n: 5, c: 5, lazer: name === 'lazer' });
        G.applySettings({ enabled: true, guard: true, fxRandom: false, fxIntro: false, fxResult: false });
        G.onData(data({ st: 'selectPlay' })); G.onData(D); await new Promise(r => setImmediate(r)); G.setSkin(G.parseSkin('[Mania]\n' + ini));
        const z = G.zone(); let hit = 0; const empty = [];
        for (const [label, run] of G.SHOW) {
            run(); let seen = 0;
            for (let t = 0; t < 2600; t += 48) {
                adv(48, 48); count++;
                for (const e of G.vis) { const [l, r] = span(e); if (+e.style.opacity > 0.05) seen++; if (r > z.x0 + 0.5 && l < z.x1 - 0.5) hit++; }
            }
            if (!seen) empty.push(label);
            G.applySettings({ enabled: false }); G.applySettings({ enabled: true }); G.onData(D);
        }
        ok(`${w}x${h} ${name}：不碰读谱区`, hit === 0, hit); ok(`${w}x${h} ${name}：每种演出都有内容`, !G.spots().length || !empty.length, empty);
    }
    // 炫酷模式无视不挡谱，并且字母在读谱区里也不变淡；关掉后立刻恢复避让
    G.applySettings({ enabled: true, guard: true, cool: true }); G.onData(data({ st: 'selectPlay' })); let over = 0, dim = 0, after = 0;
    for (let i = 1; i <= 200; i++) {
        G.onData(data({ t: 5000 + i * 100, n: 5 + i, c: i })); adv(100, 50); const z = G.zone();
        for (const e of G.vis) { const [l, r] = span(e); if (r > z.x0 && l < z.x1) { over++; if (+e.style.opacity < 0.99) dim++; } }
    }
    ok(`${w}x${h} 炫酷模式：盖住读谱区`, over > 100, over); ok(`${w}x${h} 炫酷模式：读谱区内不变淡`, dim < over * 0.1, [dim, over]);
    G.applySettings({ cool: false }); for (let i = 0; i < 40; i++) { adv(50); const z = G.zone(); for (const e of G.vis) { const [l, r] = span(e); if (r > z.x0 + 0.5 && l < z.x1 - 0.5) after++; } }
    ok(`${w}x${h} 退出炫酷模式后恢复避让`, after === 0, after);
    ok(`${w}x${h} 没有报错`, errors.length === 0, errors);
}
console.log(`${n - bad}/${n} 通过，避让检查 ${count} 帧`);
process.exit(bad ? 1 : 0);
