// =========================================================
//  SAAD: page logic
//  Scroll picks the shape and flies the camera; the pins do the rest.
// =========================================================
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const tallQuery = matchMedia('(max-aspect-ratio: 21/20)');

$('#year').textContent = new Date().getFullYear();

/* ---------- Paint: one colour per chapter, steel stays steel ---------- */
const BLUE = { wall: '#1230e8', back: '#0a1a86', accent: '#ff5a1f' };
const RED = { wall: '#e3230f', back: '#8c0f08', accent: '#ffc81f' };
const GREEN = { wall: '#0c6a50', back: '#063a2d', accent: '#ff6a2b' };
const INK = { wall: '#2c3038', back: '#101216', accent: '#ff5a1f' };

/* ---------- Chapters: shape, paint, and where the camera stands ----------
   az / el: camera angle in degrees, zoom: > 1 is further away,
   side: which half of the screen the shape takes (1 right, -1 left)      */
const VIEW = {
    hero: { shape: 'emblem', look: BLUE, az: -22, el: -20, zoom: 1.0, side: 1 },
    windows: { shape: 'desktop', look: RED, az: 25, el: -17, zoom: 1.02, side: -1 },
    mobile: { shape: 'phone', look: GREEN, az: -31, el: -12, zoom: 1.08, side: 1 },
    web: { shape: 'globe', look: BLUE, az: 16, el: -10, zoom: 1.0, side: -1 },
    backend: { shape: 'servers', look: INK, az: -30, el: -20, zoom: 1.08, side: 1 },
    security: { shape: 'lock', look: RED, az: 25, el: -18, zoom: 1.08, side: -1 },
    about: { shape: 'prompt', look: GREEN, az: -20, el: -30, zoom: 1.0, side: 1 },
    contact: { shape: 'hello', look: BLUE, az: 14, el: -25, zoom: 1.0, side: -1 }
};
const sections = $$('[data-chapter]');
const views = sections.map((s) => VIEW[s.dataset.chapter]);
const railLinks = $$('.rail a');

/* ---------- Scroll position as a chapter number, e.g. 2.4 ---------- */
let anchors = [];
function measure() {
    const vh = innerHeight;
    anchors = sections.map((s) => {
        const r = s.getBoundingClientRect();
        // Upright: the words sit right under the shape. Wide: the section sits in the middle.
        if (tallQuery.matches) return $('.copy', s).getBoundingClientRect().top + scrollY - vh * 0.57;
        return r.top + scrollY + r.height / 2 - vh / 2;
    });
    anchors[0] = 0;
    const end = document.documentElement.scrollHeight - vh;
    anchors[anchors.length - 1] = Math.min(anchors[anchors.length - 1], end);
}
function chapterAt(y) {
    if (y <= anchors[0]) return 0;
    for (let i = 1; i < anchors.length; i++) {
        if (y < anchors[i]) return i - 1 + (y - anchors[i - 1]) / (anchors[i] - anchors[i - 1]);
    }
    return anchors.length - 1;
}

let active = -1;
function activate(i) {
    if (i === active) return;
    active = i;
    root.style.setProperty('--page', views[i].look.back);
    $('meta[name="theme-color"]').content = views[i].look.back;
    railLinks.forEach((a, k) => {
        if (k === i) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
}

/* ---------- Boot ---------- */
measure();
activate(Math.round(chapterAt(scrollY)));
addEventListener('resize', measure);
addEventListener('load', measure);
if (window.ResizeObserver) new ResizeObserver(measure).observe(document.body);
if (document.fonts) document.fonts.ready.then(measure);

start().catch((err) => {
    console.warn('The 3D wall could not start; showing the still version.', err);
    root.classList.add('still-page');
    const onScroll = () => activate(Math.round(chapterAt(scrollY)));
    addEventListener('scroll', onScroll, { passive: true });
});

async function start() {
    const canvas = $('#wall');
    if (!window.WebGL2RenderingContext) throw new Error('WebGL 2 is not available');
    const { createPins } = await import('./pins.js');
    const small = Math.min(screen.width, screen.height) < 700;
    const order = ['high', 'mid', 'low'];
    const pins = createPins(canvas, { still: reduced, tier: small || coarse ? 'mid' : 'high' });
    const cam = pins.camera;
    const TAN = Math.tan((cam.fov / 2) * Math.PI / 180) * 2;

    /* ----- Fit the shape to the space the layout leaves for it ----- */
    let w = 0, h = 0, tall = false, distance = 270;
    function fit() {
        w = canvas.clientWidth; h = canvas.clientHeight;
        if (!w || !h) return;
        tall = tallQuery.matches;
        const aspect = w / h;
        distance = tall
            ? Math.max(100 / (TAN * aspect * 0.86), 100 / (TAN * 0.44))
            : Math.max(100 / (TAN * 0.78), 100 / (TAN * aspect * 0.46));
        const seenW = TAN * distance * aspect, seenH = TAN * distance;
        pins.resize(w, h, tall ? Math.min(240, seenW * 1.2) : Math.min(330, seenW * 1.24), tall ? Math.min(250, seenH * 1.02) : seenH * 1.4);
        cam.aspect = aspect;
        $('#pin-count').textContent = pins.count.toLocaleString('en');
    }
    fit();
    addEventListener('resize', fit);
    if (window.ResizeObserver) new ResizeObserver(fit).observe(canvas);

    /* ----- Which shape is on the wall ----- */
    let shown = '';
    const show = (name, look, x = 0, y = 0) => {
        if (name === shown) return;
        shown = name;
        pins.setShape(name, look, x, y);
    };

    /* ----- Contact: greetings take turns, links borrow the wall ----- */
    const greet = coarse ? ['hello', 'marhaba', 'discord', 'instagram', 'facebook', 'github'] : ['hello', 'marhaba'];
    let turn = 0, turnAt = 0, borrowed = '';
    $$('[data-pin]').forEach((a) => {
        const take = () => { borrowed = a.dataset.pin; };
        const give = () => { borrowed = ''; turnAt = 0.9; };
        a.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') take(); });
        a.addEventListener('pointerleave', give);
        a.addEventListener('focus', take);
        a.addEventListener('blur', give);
    });

    /* ----- The visitor's hand ----- */
    const mouse = { x: 0, y: 0 };
    let touchedAt = performance.now();
    addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        touchedAt = performance.now();
        mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5;
        pins.pointer(e.clientX, e.clientY, true);
    }, { passive: true });
    document.addEventListener('pointerleave', () => pins.pointer(0, 0, false));
    addEventListener('pointerdown', (e) => {
        touchedAt = performance.now();
        if (!e.target.closest('a, button')) pins.ripple(e.clientX, e.clientY);
    }, { passive: true });
    const finger = (e) => { touchedAt = performance.now(); pins.pointer(e.touches[0].clientX, e.touches[0].clientY, true); };
    addEventListener('touchstart', finger, { passive: true });
    addEventListener('touchmove', finger, { passive: true });
    ['touchend', 'touchcancel'].forEach((n) => addEventListener(n, () => pins.pointer(0, 0, false), { passive: true }));

    /* ----- Camera ----- */
    const mix = (a, b, k) => a + (b - a) * k;
    const smooth = (k) => k * k * (3 - 2 * k);
    const RAD = Math.PI / 180;
    let pos = chapterAt(scrollY), intro = reduced || pos > 0.3 ? 1 : 0, lookX = 0, lookY = 0;
    function aim(dt) {
        if (dt) {
            const goal = chapterAt(scrollY);
            pos = reduced ? Math.round(goal) : mix(pos, goal, 1 - Math.exp(-dt * 5.5));
        }
        const i = Math.min(views.length - 1, Math.floor(pos)), j = Math.min(views.length - 1, i + 1);
        const f = pos - i, k = smooth(f), a = views[i], b = views[j];
        const swoop = Math.sin(Math.PI * f);
        lookX = mix(lookX, reduced ? 0 : mouse.x, 1 - Math.exp(-dt * 3));
        lookY = mix(lookY, reduced ? 0 : mouse.y, 1 - Math.exp(-dt * 3));
        intro = Math.min(1, intro + dt / 2.6);
        const arrive = Math.pow(1 - intro, 3);

        const calm = tall ? 0.62 : 1;
        const az = (mix(a.az, b.az, k) * calm + lookX * 13 + arrive * 34) * RAD;
        const el = (mix(a.el, b.el, k) * calm - swoop * 20 * calm - lookY * 9 - arrive * 34) * RAD;
        const d = distance * mix(a.zoom, b.zoom, k) * (1 - swoop * 0.16) * (1 - arrive * 0.42);
        cam.position.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
        cam.lookAt(0, 0, 4);

        const side = mix(a.side, b.side, k);
        const sx = tall ? 0 : side * 0.21, sy = tall ? 0.215 : 0;
        cam.setViewOffset(w, h, -sx * w, sy * h, w, h);
        cam.updateMatrixWorld();

        // Quiet the pins behind the text, on whichever side it is.
        const u = pins.paintU;
        if (tall) u.uShade.value.set(0, -1, -0.02, 0.16);
        else u.uShade.value.set(-side, 0, 0.0, 0.34);
        u.uShadeMax.value = tall ? 0.93 : 0.9 * Math.min(1, Math.abs(side) * 1.4 + 0.15);
        u.uSheen.value = lookX * 120 + Math.sin(clock * 0.35) * 55;
    }

    /* ----- Loop, with quality that follows the machine ----- */
    let last = 0, clock = 0, running = true, slow = 0, seen = 0, skip = false;
    function tick(now) {
        if (!running) return;
        requestAnimationFrame(tick);
        // After a while without input, half the frame rate is plenty.
        if (now - touchedAt > 15000 && (skip = !skip)) return;
        const gap = (now - last) / 1000;
        const dt = Math.min(1 / 30, last ? gap : 1 / 60);
        last = now;
        clock += dt;

        aim(dt);
        const here = Math.round(chapterAt(scrollY));
        activate(here);
        const v = views[here];
        if (v === VIEW.contact) {
            turnAt -= dt;
            if (borrowed) show(borrowed, v.look);
            else if (turnAt <= 0) { show(greet[turn++ % greet.length], v.look); turnAt = 3.6; }
        } else { turnAt = 0; turn = 0; show(v.shape, v.look); }

        pins.frame(dt);
        if (!root.classList.contains('live')) root.classList.add('live');

        // Too slow for a second or so? Use fewer pins.
        if (now - touchedAt < 14000 && gap < 0.5) {
            seen++;
            slow += gap;
            if (seen === 70) {
                const next = order[order.indexOf(pins.tier) + 1];
                if (slow / seen > 1 / 36 && next) { pins.setTier(next); $('#pin-count').textContent = pins.count.toLocaleString('en'); }
                seen = slow = 0;
            }
        }
    }
    const play = () => { running = true; last = 0; requestAnimationFrame(tick); };
    addEventListener('scroll', () => { touchedAt = performance.now(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else if (!running && !paused) play(); });
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); running = false; root.classList.remove('live'); root.classList.add('still-page'); });

    /* ----- Pause button ----- */
    let paused = false;
    const pause = $('#pause');
    pause.hidden = reduced;
    pause.addEventListener('click', () => {
        paused = !paused;
        pause.setAttribute('aria-pressed', String(paused));
        pause.title = paused ? 'Play motion' : 'Pause motion';
        running = false;
        if (!paused) requestAnimationFrame(play);
    });

    // For checking a chapter by hand: __wall.jump(2) stops the clock and shows chapter 2, settled.
    window.__wall = {
        pins,
        anchors: () => anchors,
        state: () => ({ pos, shown, tier: pins.tier, count: pins.count }),
        hold(i) { running = false; pos = i; intro = 1; aim(0); pins.frame(1 / 60); root.classList.add('live'); },
        jump(i, shape) {
            running = false;
            pos = i; intro = 1; aim(0);
            activate(Math.round(i));
            show(shape || views[Math.round(i)].shape, views[Math.round(i)].look);
            pins.settle(2.6);
            pins.frame(1 / 60);
            root.classList.add('live');
        }
    };
    play();
}
