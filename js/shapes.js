// =========================================================
//  Shapes for the pin wall
//
//  Every shape is an ordinary 2D drawing on a 100 x 100 board.
//  The colour channels carry meaning instead of colour:
//    red   = how far the pin is pushed out   (0 flat .. 1 full)
//    green = how polished the metal is       (0 wall .. 1 steel)
//    blue  = how much of the accent paint it wears
//  pins.js reads the drawing and moves the pins to match.
// =========================================================
import { EMBLEM, HELLO, MARHABA, ICONS, LAND } from './shape-data.js';

export const BOARD = 256;

const c = (h, tone = 1, accent = 0) =>
    `rgb(${Math.round(h * 255)},${Math.round(tone * 255)},${Math.round(accent * 255)})`;

function rr(g, x, y, w, h, r, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
}
function dot(g, x, y, r, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (v) => { v = clamp01(v); return v * v * (3 - 2 * v); };
// 0 -> 1 between a and b, inside a loop
const seg = (t, a, b) => ease((t - a) / (b - a));

/* ---------- Emblem ---------- */
// The S strands sit on top, the two rings weave behind them.
const EMBLEM_HEIGHT = [0.96, 0.96, 0.62, 0.62, 0.96, 0.8, 0.8];
const emblemPaths = EMBLEM.map((d) => new Path2D(d));
const emblem = {
    draw(g) {
        g.save();
        g.translate(50, 50);
        g.scale(0.106, 0.106);
        g.translate(-487, -455);
        [2, 3, 5, 6, 0, 1, 4].forEach((i) => {
            g.fillStyle = c(EMBLEM_HEIGHT[i]);
            g.fill(emblemPaths[i]);
        });
        g.restore();
    }
};

/* ---------- Desktop window: a cursor presses the button, the bar fills ---------- */
function cursor(g, x, y, s, fill) {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(0, 17); g.lineTo(4.4, 13.2); g.lineTo(7.4, 19.6);
    g.lineTo(10.4, 18.2); g.lineTo(7.5, 12); g.lineTo(13, 11.6);
    g.closePath();
    g.fill();
    g.restore();
}
const desktop = {
    live: true,
    draw(g, time) {
        const t = time % 7;
        const down = seg(t, 1.9, 2.05) * (1 - seg(t, 2.25, 2.5));
        const fill = seg(t, 2.4, 4.8) * (1 - seg(t, 6.3, 6.9));
        const go = seg(t, 0.6, 1.7) * (1 - seg(t, 5.2, 6.6));

        rr(g, 3, 14, 94, 72, 4, c(0.42, 0.9));                       // frame
        rr(g, 3, 14, 94, 10, [4, 4, 0, 0], c(0.6, 1));               // title bar
        g.fillStyle = c(0.86, 1);
        g.fillRect(68, 18.4, 5, 1.8);                                // minimise
        g.fillRect(78, 16.6, 5, 5);                                  // maximise
        rr(g, 87, 16.2, 6, 5.8, 1, c(0.9, 1, 1));                    // close
        rr(g, 6, 27, 24, 56, 2, c(0.24, 0.45));                      // sidebar
        for (let i = 0; i < 5; i++) rr(g, 9, 31 + i * 10, i === 1 ? 18 : 14, 5, 1.5, c(i === 1 ? 0.7 : 0.46, 1));
        rr(g, 33, 27, 61, 56, 2, c(0.2, 0.35));                      // canvas
        const bars = [0.35, 0.6, 0.45, 0.8, 0.55, 0.95, 0.7];
        bars.forEach((b, i) => {                                     // chart
            const v = b * (0.72 + 0.28 * Math.sin(time * 1.3 + i * 1.7)) * 22;
            g.fillStyle = c(0.42 + b * 0.34, 1);
            g.fillRect(37 + i * 7.8, 54 - v, 5.4, v);
        });
        rr(g, 37, 60, 26, 11, 2.5, c(0.78 - down * 0.4, 1, 1));      // button
        rr(g, 37, 75.5, 53, 4, 2, c(0.32, 0.6));                     // progress
        if (fill > 0.02) rr(g, 37, 75.5, 53 * fill, 4, 2, c(0.66, 1, 1));
        cursor(g, 82 - go * 28, 34 + go * 31, 1.25, c(1 - down * 0.22, 1));
    }
};

/* ---------- Phone: pages swipe, a notification drops in ---------- */
const phone = {
    live: true,
    draw(g, time) {
        const t = time % 8;
        rr(g, 26, 1, 48, 98, 9, c(0.66, 1));                         // body
        rr(g, 28.6, 3.8, 42.8, 92.4, 7, c(0.22, 0.3));               // glass
        g.save();
        g.beginPath();
        g.roundRect(28.6, 3.8, 42.8, 92.4, 7);
        g.clip();
        const page = seg(t, 1.2, 2.1) - seg(t, 5.4, 6.3);
        for (let p = 0; p < 2; p++) {
            const ox = (p - page) * 44;
            for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) {
                const id = p * 12 + r * 3 + k;
                const bounce = 0.05 * Math.sin(time * 1.8 + id * 1.1);
                rr(g, 32.4 + k * 12.6 + ox, 24 + r * 13, 9.6, 9.6, 2.6,
                    c(0.6 + bounce, 1, id === 4 || id === 19 ? 1 : 0));
            }
        }
        rr(g, 31, 79, 38, 14, 4.5, c(0.36, 0.7));                    // dock
        for (let k = 0; k < 3; k++) rr(g, 33.6 + k * 11.8, 81.4, 9.2, 9.2, 2.6, c(0.66, 1));
        const note = seg(t, 3, 3.4) * (1 - seg(t, 4.7, 5.1));        // notification
        if (note > 0.01) {
            const y = -14 + note * 23;
            rr(g, 31, y, 38, 12, 4, c(0.94, 1));
            dot(g, 37, y + 6, 3, c(0.8, 1, 1));
        } else rr(g, 43, 6.6, 14, 4, 2, c(0.66, 1));                 // camera island
        g.restore();
    }
};

/* ---------- Globe: real coastlines, turning ---------- */
const LW = 192, LH = 96, G = 128;
let land, globePix, globeCanvas;
function globeSetup() {
    const raw = atob(LAND);
    land = new Uint8Array(LW * LH);
    for (let i = 0; i < land.length; i++) land[i] = (raw.charCodeAt(i >> 3) >> (i & 7)) & 1;
    globeCanvas = document.createElement('canvas');
    globeCanvas.width = globeCanvas.height = G;
    const ctx = globeCanvas.getContext('2d');
    const img = ctx.createImageData(G, G);
    // Latitude and longitude of every visible point, solved once (axis tilted 18 degrees).
    const lat = new Float32Array(G * G), lon = new Float32Array(G * G), z = new Float32Array(G * G);
    const a = 0.31, ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        const x = ((i + 0.5) / G * 2 - 1) / 0.96, y = -((j + 0.5) / G * 2 - 1) / 0.96, k = j * G + i;
        const r2 = x * x + y * y;
        if (r2 >= 1) { z[k] = -1; continue; }
        const zz = Math.sqrt(1 - r2);
        const y2 = y * ca - zz * sa, z2 = y * sa + zz * ca;
        z[k] = zz; lat[k] = Math.asin(y2); lon[k] = Math.atan2(x, z2);
        img.data[k * 4 + 3] = 255;
    }
    globePix = { ctx, img, lat, lon, z };
}
const globe = {
    live: true,
    draw(g, time) {
        if (!globePix) globeSetup();
        const { ctx, img, lat, lon, z } = globePix;
        const d = img.data, spin = time * 0.32 - 0.6;
        for (let k = 0; k < z.length; k++) {
            if (z[k] < 0) continue;
            const v = Math.min(LH - 1, ((0.5 - lat[k] / Math.PI) * LH) | 0);
            let u = ((lon[k] + spin) / (Math.PI * 2) + 0.5) % 1;
            if (u < 0) u += 1;
            const on = land[v * LW + ((u * LW) | 0)];
            const base = 0.1 + z[k] * 0.62;
            d[k * 4] = (base + (on ? 0.24 : 0)) * 255;
            d[k * 4 + 1] = on ? 255 : 46;
            d[k * 4 + 2] = 0;
        }
        ctx.putImageData(img, 0, 0);
        g.drawImage(globeCanvas, 0, 0, 100, 100);
    }
};

/* ---------- Server stack: drives chatter, lights blink ---------- */
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const servers = {
    live: true,
    draw(g, time) {
        for (let r = 0; r < 4; r++) {
            const y = 6 + r * 23;
            rr(g, 6, y, 88, 19, 3, c(0.56, 1));
            rr(g, 9, y + 3, 82, 13, 2, c(0.3, 0.45));
            for (let i = 0; i < 9; i++) {
                const id = r * 9 + i;
                const beat = Math.max(0, Math.sin(time * (1.4 + hash(id) * 2.4) + hash(id + 50) * 6.3));
                g.fillStyle = c(0.46 + beat * 0.42, 1);
                g.fillRect(12 + i * 5.6, y + 5, 3.8, 9);
            }
            for (let i = 0; i < 3; i++) {
                const on = hash(Math.floor(time * (2.2 + i)) + r * 17 + i * 5) > 0.42;
                dot(g, 69 + i * 8, y + 9.5, 2.7, c(on ? 0.86 : 0.4, on ? 1 : 0.5, on ? 1 : 0));
            }
        }
    }
};

/* ---------- Padlock: opens, thinks about it, locks again ---------- */
const lock = {
    live: true,
    draw(g, time) {
        const t = time % 6;
        const open = seg(t, 2.6, 3.1) * (1 - seg(t, 4.6, 4.8));
        const lift = open * 9;
        g.lineCap = 'butt';
        g.lineWidth = 10;
        g.strokeStyle = c(0.66, 1);
        g.beginPath();
        g.moveTo(28, 62 - lift * 1.6);
        g.lineTo(28, 32 - lift);
        g.arc(50, 32 - lift, 22, Math.PI, 0);
        g.lineTo(72, 50);
        g.stroke();
        rr(g, 14, 45, 72, 52, 7, c(0.86, 1));
        rr(g, 18, 49, 64, 44, 4.5, c(0.74, 1));
        dot(g, 50, 66, 7.4, c(0.2, 0.2, 1 - open * 0.6));
        g.fillStyle = c(0.2, 0.2, 1 - open * 0.6);
        g.beginPath();
        g.moveTo(47.2, 68); g.lineTo(52.8, 68); g.lineTo(55, 84); g.lineTo(45, 84);
        g.fill();
    }
};

/* ---------- Terminal prompt ---------- */
const prompt = {
    live: true,
    draw(g, time) {
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.lineWidth = 13;
        g.strokeStyle = c(0.9, 1);
        g.beginPath();
        g.moveTo(14, 24); g.lineTo(43, 50); g.lineTo(14, 76);
        g.stroke();
        const on = time % 1.2 < 0.7;
        rr(g, 52, 71, 40, 11.5, 3, on ? c(0.9, 1, 1) : c(0.12, 0.3, 0));
    }
};

/* ---------- Greetings and brand marks ---------- */
const word = ([d, h], height) => {
    const p = new Path2D(d);
    return {
        draw(g) {
            g.save();
            g.translate(1, 50 - h * 0.098 / 2);
            g.scale(0.098, 0.098);
            g.fillStyle = c(height);
            g.fill(p);
            g.restore();
        }
    };
};
const icon = (d) => {
    const p = new Path2D(d);
    return {
        draw(g) {
            g.save();
            g.translate(9, 9);
            g.scale(82 / 24, 82 / 24);
            g.fillStyle = c(0.9);
            g.fill(p, 'evenodd');
            g.restore();
        }
    };
};

export const SHAPES = {
    emblem, desktop, phone, globe, servers, lock, prompt,
    hello: word(HELLO, 0.92),
    marhaba: word(MARHABA, 0.92),
    discord: icon(ICONS.discord),
    instagram: icon(ICONS.instagram),
    facebook: icon(ICONS.facebook),
    github: icon(ICONS.github)
};

export function paint(g, name, time) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, BOARD, BOARD);
    g.setTransform(BOARD / 100, 0, 0, BOARD / 100, 0, 0);
    if (SHAPES[name]) SHAPES[name].draw(g, time);
}
