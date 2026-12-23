// 不需要浏览器和依赖：node test/run.mjs
// 用极简的假 DOM 和假时钟运行插件，检查触发逻辑、旧版 tosu 兼容和“不遮挡读谱区”。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../GreekLetterChaos');
const code = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const pngSize = f => { const b = fs.readFileSync(path.join(root, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

async function boot(w = 1920, h = 1080) {
    let time = 1000, frames = [], timers = [], id = 0;
    const posts = [], errors = [];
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
        Image, URLSearchParams, Math, performance: { now: () => time },
        document: { getElementById: k => els[k], createElement: () => new El(), body: new El(), documentElement: {} },
        location: { host: 'localhost:24050', search: '', pathname: '/GreekLetterChaos/' },
        innerWidth: w, innerHeight: h, addEventListener() {},
        IntersectionObserver: class { observe() {} },
        WebSocket: class { send() {} },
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
    return { G, adv, els, posts, errors, span, st: () => ({ fx: G.fx, run: G.running, tier: G.tier, bar: els.tiers.classList.contains('show'), off: els.stage.classList.contains('off'), vis: G.vis.length, toast: els.toast.textContent }) };
}

let bad = 0, n = 0;
const ok = (name, pass, info) => { n++; if (!pass) { bad++; console.log('✗', name, info === undefined ? '' : JSON.stringify(info)); } };
/** 造一份 tosu v2 数据；old 表示 4.15.2 之前的版本 */
const data = (o = {}, old = false) => {
    const d = {
        state: { name: o.st || 'play' }, client: o.lazer ? 'lazer' : 'stable', folders: { skin: 'x' },
        settings: { chatVisibilityStatus: { number: o.chat ? 1 : 0 } }, game: { paused: !!o.pause, focused: true },
        play: { mode: { name: o.mode || 'mania' }, failed: !!o.fail, hits: { 0: o.miss || 0, 50: 0, 100: 0, 300: o.n || 0, geki: 0, katu: 0 }, combo: { current: o.c || 0 }, rank: { current: o.rank || 'A' } },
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
    send({ t: 5200, n: 720, c: 720, pause: true }, 300); ok('暂停时隐藏并停止渲染', !x.run && x.off, x);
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
    const mode = () => [G.S.enabled, G.S.guard].join(), tap = ms => { send({ st: 'selectPlay', chat: 1 }, ms); send({ st: 'selectPlay' }, 600); };
    tap(200); ok('F8×2：全屏', mode() === 'true,false', mode()); ok('显示状态提示', els.toast.textContent.includes('全屏'));
    tap(200); ok('F8×2：关', mode() === 'false,true', mode()); tap(200); ok('F8×2：开', mode() === 'true,true', mode());
    ok('状态写回 tosu', posts.length === 3 && posts[0][0] === '/api/counters/settings/GreekLetterChaos', posts);
    tap(1300); ok('正常看聊天不触发', mode() === 'true,true'); G.applySettings({ hotkey: false }); tap(200); ok('手势可关闭', mode() === 'true,true');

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

/* ---------- 叠加层和浏览器同时开着时，一次手势只切一档 ---------- */
for (const lag of ['同时', '先收到设置再收到聊天栏关闭', '一边慢一拍']) {
    const a = await boot(), b = await boot(), both = [a, b];
    const sync = () => { for (const [i, w] of both.entries()) for (const p of w.posts.splice(0)) both[1 - i].G.applySettings(Object.fromEntries(JSON.parse(p[1]).map(x => [x.uniqueID, x.value]))); };
    both.forEach(w => { w.G.applySettings({ fxRandom: false }); w.G.onData(data({ st: 'selectPlay' })); });
    const seen = [];
    for (let i = 0; i < 4; i++) {
        both.forEach(w => { w.G.onData(data({ st: 'selectPlay', chat: 1 })); w.adv(200); });
        a.G.onData(data({ st: 'selectPlay' }));
        if (lag !== '同时') sync();
        if (lag === '一边慢一拍') b.adv(400);
        b.G.onData(data({ st: 'selectPlay' })); sync(); both.forEach(w => w.adv(300));
        seen.push(both.map(w => `${w.G.S.enabled},${w.G.S.guard}`).join('|'));
    }
    ok(`双开：${lag}`, seen.join(' ') === 'true,false|true,false false,true|false,true true,true|true,true true,false|true,false', seen);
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
    ok(`${w}x${h} 没有报错`, errors.length === 0, errors);
}
console.log(`${n - bad}/${n} 通过，避让检查 ${count} 帧`);
process.exit(bad ? 1 : 0);
