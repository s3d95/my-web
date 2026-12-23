// =========================================================
//  The pin wall
//
//  Tens of thousands of metal pins in one draw call. Each pin is a
//  damped spring whose height lives in a texture and is integrated
//  on the GPU, so shapes push through with real weight and overshoot.
//
//  1. trail pass : where the visitor's hand is, slowly fading
//  2. spring pass: target height -> velocity -> height
//  3. light pass : shadow and occlusion, once per pin
//  4. draw pass  : one instanced mesh, lit by a small studio
//
//  World units: a shape's board is 100 x 100, +z faces the camera.
// =========================================================
import * as THREE from './lib/three.js';
import { BOARD, SHAPES, paint } from './shapes.js';

const HEIGHT = 15;                       // full travel of a pin, in world units
const LIGHT = [-0.62, 0.7, 0.52];        // direction shadows are cast from
const TIERS = {                          // pins across a shape, max pixel ratio
    high: { n: 88, dpr: 1.75, seg: 8, rings: 3 },
    mid: { n: 68, dpr: 1.5, seg: 7, rings: 2 },
    low: { n: 54, dpr: 1.25, seg: 6, rings: 2 }
};

const QUAD_VS = /* glsl */`
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0., 1.); }`;

// Shared by every pass: pin index -> place on the wall, and back.
const GRID = /* glsl */`
uniform vec2 uGrid;    // columns, rows
uniform float uS;      // distance between pins
vec2 pinPos(vec2 ij) {
    float odd = mod(ij.y, 2.);
    return vec2((ij.x - uGrid.x * .5 + .25 + odd * .5) * uS, (ij.y - uGrid.y * .5 + .5) * uS * .8660254);
}
vec2 pinUv(vec2 p) {
    return vec2(p.x / uS + uGrid.x * .5, p.y / (uS * .8660254) + uGrid.y * .5) / uGrid;
}`;

const TRAIL_FS = /* glsl */`
precision highp float;
uniform sampler2D uPrev;
uniform vec4 uStroke;  // from, to
uniform float uPress, uKeep, uR;
${GRID}
out vec4 o;
void main() {
    vec2 p = pinPos(floor(gl_FragCoord.xy));
    vec2 ab = uStroke.zw - uStroke.xy, ap = p - uStroke.xy;
    float k = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-4), 0., 1.);
    float d = length(ap - ab * k) / uR;
    float brush = uPress * exp(-d * d * 1.6);
    o = vec4(max(texelFetch(uPrev, ivec2(gl_FragCoord.xy), 0).r * uKeep, brush), 0., 0., 1.);
}`;

const SPRING_FS = /* glsl */`
precision highp float;
uniform sampler2D uState, uTrail, uFrom, uTo;
uniform float uTime, uDt, uFront, uIdle, uShow;
uniform vec2 uOrigin;
uniform vec4 uRipple[4];   // x, y, age, strength
${GRID}
out vec4 o;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 board(sampler2D t, vec2 p) {
    vec2 uv = p / 100. + .5;
    if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return vec3(0.);
    return texture(t, uv).rgb;
}
void main() {
    ivec2 ij = ivec2(gl_FragCoord.xy);
    vec2 p = pinPos(vec2(ij));
    vec4 s = texelFetch(uState, ij, 0);

    // A wavefront carries the new shape outward from uOrigin.
    float edge = uFront * 190. - length(p - uOrigin);
    vec3 a = board(uFrom, p), b = board(uTo, p);
    vec3 t = mix(a, b, smoothstep(-2., 6., edge)) * uShow;
    float ridge = exp(-pow(edge / 9., 2.)) * step(.001, uFront) * (1. - uFront);
    float h = t.r + ridge * .55 * (1. - t.r * .6);

    // The empty wall is never quite still.
    float wall = 1. - smoothstep(0., .12, t.r);
    float swell = sin(p.x * .055 + uTime * .55) * sin(p.y * .07 - uTime * .4) + sin((p.x + p.y) * .035 - uTime * .3);
    h += wall * uIdle * (.07 + .04 * swell);

    // The visitor's hand, and waves from clicks.
    h += texelFetch(uTrail, ij, 0).r * mix(.62, .22, t.r);
    for (int i = 0; i < 4; i++) {
        vec4 r = uRipple[i];
        float d = length(p - r.xy) - r.z * 78.;
        h += r.w * sin(d * .22) * exp(-abs(d) * .07 - r.z * 1.5) * .5;
    }

    // Semi-implicit damped spring; every pin has slightly different friction.
    float k = mix(95., 190., hash(vec2(ij)));
    float c = 2. * sqrt(k) * .46;
    float v = s.g + (k * (h - s.r) - c * s.g) * uDt;
    float x = s.r + v * uDt;
    float soft = 1. - exp(-uDt * 9.);
    o = vec4(clamp(x, -.35, 1.5), clamp(v, -30., 30.), mix(s.b, t.g, soft), mix(s.a, t.b, soft));
}`;

// Light reaching each pin, at its head (r) and at its foot (g). Worked out once
// per pin here, so the draw pass only has to look it up.
const LIGHT_FS = /* glsl */`
precision highp float;
uniform sampler2D uState;
${GRID}
const float H = ${HEIGHT.toFixed(1)};
const vec3 L = vec3(${LIGHT.map((v) => v.toFixed(3)).join(',')});
out vec4 o;
float light(vec2 p, float z) {
    // Shadow: walk toward the lamp through the height field.
    float block = 0.;
    for (int i = 1; i <= 8; i++) {
        float f = float(i);
        float d = f * 1.1 + f * f * .22;
        float hh = texture(uState, pinUv(p + L.xy * d)).r * H;
        block = max(block, (hh - z - L.z * d) / (1. + f * .22));
    }
    // Occlusion: how buried is this point among its neighbours?
    float bury = 0.;
    for (int i = 0; i < 6; i++) {
        float a = float(i) * 1.0472;
        vec2 q = vec2(cos(a), sin(a)) * uS;
        bury += max(0., texture(uState, pinUv(p + q * 1.5)).r * H - z) * .6;
        bury += max(0., texture(uState, pinUv(p + q * 4.)).r * H - z) * .4;
    }
    return (1. - .72 * smoothstep(0., 2.2, block)) / (1. + bury * .07);
}
void main() {
    vec2 p = pinPos(floor(gl_FragCoord.xy));
    float top = texelFetch(uState, ivec2(gl_FragCoord.xy), 0).r * H;
    o = vec4(light(p, top), light(p, -H * .45), 0., 1.);
}`;

function pinGeometry(seg, rings, radius) {
    // position.z: 0 = foot, 1 = shoulder, 1 + height = dome.
    const pos = [], nor = [], idx = [];
    const ring = (r, z, nz) => {
        for (let i = 0; i < seg; i++) {
            const a = (i / seg) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), n = Math.sqrt(1 - nz * nz);
            pos.push(x * r, y * r, z); nor.push(x * n, y * n, nz);
        }
    };
    const join = (a, b) => {
        for (let i = 0; i < seg; i++) {
            const j = (i + 1) % seg;
            idx.push(a + i, a + j, b + i, a + j, b + j, b + i);
        }
    };
    ring(radius, 0, 0);
    ring(radius, 1, 0);
    join(0, seg);
    let last = seg;
    for (let k = 1; k < rings; k++) {
        const a = (k / rings) * Math.PI / 2;
        ring(radius * Math.cos(a), 1 + radius * 0.8 * Math.sin(a), Math.sin(a));
        join(last, last + seg);
        last += seg;
    }
    const tip = pos.length / 3;
    pos.push(0, 0, 1 + radius * 0.8); nor.push(0, 0, 1);
    for (let i = 0; i < seg; i++) idx.push(last + i, last + (i + 1) % seg, tip);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    g.setIndex(idx);
    return g;
}

// A dark studio with a few large soft lamps: what the metal reflects.
function studio(renderer) {
    const room = new THREE.Scene();
    const lamp = (x, y, z, w, h, power, tint = 0xffffff) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
            new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: 2 }));
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        room.add(m);
    };
    room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16),
        new THREE.MeshBasicMaterial({ color: 0x15181f, side: THREE.BackSide })));
    lamp(-5, 9, 7, 12, 3.4, 15);           // long strip above the camera
    lamp(-11, 0, 3, 2.6, 13, 10);           // tall strip, left
    lamp(11, -2, 4, 3, 9, 5, 0xdfe6ff);  // cool fill, right
    lamp(3, -10, 3, 12, 2, 4.5);           // low kicker
    lamp(2, 3, 12, 4.4, 2, 6);       // small one behind the lens
    const pmrem = new THREE.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(room, 0.035).texture;
    room.traverse((o) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } });
    pmrem.dispose();
    return tex;
}

export function createPins(canvas, { still = false, tier: firstTier }) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    if (!renderer.capabilities.isWebGL2 || !renderer.extensions.get('EXT_color_buffer_float') &&
        !renderer.extensions.get('EXT_color_buffer_half_float')) {
        renderer.dispose();
        throw new Error('Float render targets are not available');
    }
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.autoClear = false;

    const scene = new THREE.Scene();
    scene.environment = studio(renderer);
    const camera = new THREE.PerspectiveCamera(26, 1, 1, 1200);

    // ---- Boards ----
    const makeBoard = () => {
        const cv = document.createElement('canvas');
        cv.width = cv.height = BOARD;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.NoColorSpace;
        tex.generateMipmaps = false;
        tex.minFilter = tex.magFilter = THREE.LinearFilter;
        const g = cv.getContext('2d');
        paint(g, '', 0);
        return { g, tex };
    };
    let from = makeBoard(), to = makeBoard();
    let shape = '', front = 1;
    const clear = new THREE.Color();

    // ---- Simulation passes ----
    const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    quadScene.add(quad);
    const grid = { uGrid: { value: new THREE.Vector2() }, uS: { value: 1 } };
    const pass = (fragmentShader, uniforms) => new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: QUAD_VS, fragmentShader,
        uniforms: { ...grid, ...uniforms }, depthTest: false, depthWrite: false
    });
    const trailMat = pass(TRAIL_FS, {
        uPrev: { value: null }, uStroke: { value: new THREE.Vector4() },
        uPress: { value: 0 }, uKeep: { value: 1 }, uR: { value: 9 }
    });
    const springMat = pass(SPRING_FS, {
        uState: { value: null }, uTrail: { value: null }, uFrom: { value: null }, uTo: { value: null },
        uTime: { value: 0 }, uDt: { value: 0 }, uFront: { value: 1 }, uIdle: { value: still ? 0 : 1 }, uShow: { value: 1 },
        uOrigin: { value: new THREE.Vector2() },
        uRipple: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 9, 0)) }
    });

    const lightMat = pass(LIGHT_FS, { uState: { value: null } });

    // ---- The pins ----
    const paintU = {
        uState: { value: null }, uLit: { value: null }, uSteel: { value: new THREE.Color(0xf1f2f4) },
        uWall: { value: [new THREE.Color(), new THREE.Color()] },
        uAccent: { value: [new THREE.Color(), new THREE.Color()] },
        uBack: { value: [new THREE.Color(), new THREE.Color()] },   // page colour, kept in sRGB
        uFront: { value: 1 }, uOrigin: { value: new THREE.Vector2() },
        uPool: { value: new THREE.Vector2(-18, 22) }, uSheen: { value: -40 },
        uView: { value: new THREE.Vector2(1, 1) },
        uShade: { value: new THREE.Vector4(-1, 0, 0.1, 0.6) }, uShadeMax: { value: 0.9 },
        uHalf: { value: new THREE.Vector2(135, 92) }
    };
    const material = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.3, envMapIntensity: 1 });
    material.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, grid, paintU);
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', /* glsl */`#include <common>
                precision highp sampler2D;
                in vec2 aIJ;
                uniform sampler2D uState, uLit;
                uniform float uFront;
                uniform vec2 uOrigin, uPool;
                uniform float uSheen;
                uniform vec2 uHalf;
                ${GRID}
                const float H = ${HEIGHT.toFixed(1)};
                out vec4 vPin;      // polish, accent, light, grain
                out vec3 vWave;      // new paint, distance, lamp pool`)
            .replace('#include <begin_vertex>', /* glsl */`
                vec2 wp = pinPos(aIJ);
                vec4 st = texelFetch(uState, ivec2(aIJ), 0);
                float top = st.r * H;
                vec3 transformed = vec3(position.xy * uS + wp,
                    position.z > .5 ? top + (position.z - 1.) * uS : -H * .45);

                vec2 lit = texelFetch(uLit, ivec2(aIJ), 0).rg;
                float light = position.z > .5 ? lit.r : lit.g;
                float grain = fract(sin(dot(aIJ, vec2(12.9898, 78.233))) * 43758.5453);
                vPin = vec4(st.b, clamp(st.a, 0., 1.), light, grain);
                float edge = uFront * 190. - length(wp - uOrigin);
                float pool = length((wp - uPool) / vec2(1.25, 1.));
                vWave = vec3(smoothstep(-3., 3., edge), length(wp / uHalf), .5 + .75 * exp(-pool * pool / 5200.));
                float band = (dot(wp, vec2(.8, -.6)) - uSheen) / 15.;
                vWave.z += exp(-band * band) * .55 * st.b;`);
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', /* glsl */`#include <common>
                uniform vec3 uSteel, uWall[2], uAccent[2], uBack[2];
                uniform vec2 uView;
                uniform vec4 uShade;
                uniform float uShadeMax;
                in vec4 vPin;
                in vec3 vWave;`)
            .replace('#include <color_fragment>', /* glsl */`
                float polish = smoothstep(0., 1., vPin.x);
                vec3 wall = mix(uWall[0], uWall[1], vWave.x), accent = mix(uAccent[0], uAccent[1], vWave.x);
                diffuseColor.rgb = mix(mix(wall, uSteel, polish), accent, vPin.y) * (.88 + .24 * vPin.w);`)
            .replace('#include <roughnessmap_fragment>', /* glsl */`
                float roughnessFactor = mix(mix(.4, .17, polish), .34, vPin.y) + vPin.w * .05;`)
            .replace('#include <metalnessmap_fragment>', /* glsl */`
                float metalnessFactor = mix(1., .35, vPin.y);`)
            .replace('#include <opaque_fragment>', /* glsl */`
                outgoingLight *= vPin.z * vWave.z;
                #include <opaque_fragment>`)
            .replace('#include <colorspace_fragment>', /* glsl */`#include <colorspace_fragment>
                // Sink into the page colour: far away, and wherever text needs calm.
                vec2 sp = gl_FragCoord.xy / uView - .5;
                float calm = smoothstep(uShade.z, uShade.w, dot(sp, uShade.xy)) * uShadeMax;
                float far = smoothstep(.7, .97, vWave.y);
                gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uBack[0], uBack[1], vWave.x), 1. - (1. - calm) * (1. - far));`);
    };
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(LIGHT[0] * 100, LIGHT[1] * 100, LIGHT[2] * 100 + 60);
    scene.add(key);

    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.frustumCulled = false;
    scene.add(mesh);

    // ---- Everything that depends on the quality tier or the window ----
    let tier = TIERS[firstTier] ? firstTier : 'high';
    let state = [], trail = [], lit = null, W = 1, H = 1, spanX = 270, spanY = 185, builtFor = '';
    const target = (w, h) => new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false
    });
    function build() {
        const T = TIERS[tier];
        const id = [tier, spanX, spanY].join();
        if (id === builtFor) return;
        builtFor = id;
        const s = 100 / T.n;
        const cols = Math.round(spanX / s), rows = Math.round(spanY / (s * 0.866));
        grid.uGrid.value.set(cols, rows);
        grid.uS.value = s;
        paintU.uHalf.value.set(spanX / 2, spanY / 2);
        const ij = new Float32Array(cols * rows * 2);
        for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i < cols; i++) { ij[k++] = i; ij[k++] = j; }
        mesh.geometry.dispose();
        const g = pinGeometry(T.seg, T.rings, 0.46);
        g.setAttribute('aIJ', new THREE.InstancedBufferAttribute(ij, 2));
        g.instanceCount = cols * rows;
        mesh.geometry = g;
        [...state, ...trail, lit].forEach((r) => r && r.dispose());
        lit = target(cols, rows);
        state = [target(cols, rows), target(cols, rows)];
        trail = [target(cols, rows), target(cols, rows)];
        [...state, ...trail].forEach((r) => { renderer.setRenderTarget(r); renderer.setClearColor(0, 0); renderer.clear(); });
        renderer.setRenderTarget(null);
    }
    // w, h: canvas size in CSS pixels. wide, high: how much wall must be covered, in world units.
    function resize(w, h, wide = 270, high = 185) {
        W = w; H = h;
        spanX = Math.ceil(wide / 15) * 15; spanY = Math.ceil(high / 15) * 15;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, TIERS[tier].dpr));
        renderer.setSize(w, h, false);
        paintU.uView.value.set(renderer.domElement.width, renderer.domElement.height);
        build();
    }

    // ---- Visitor's hand ----
    const hand = { on: false, x: 0, y: 0, px: 0, py: 0, fresh: true };
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
    const wallPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HEIGHT * 0.4);
    let lastNdc = null;
    function locate(cx, cy) {
        ndc.set((cx / W) * 2 - 1, -(cy / H) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        return ray.ray.intersectPlane(wallPlane, hit);
    }
    let nextRipple = 0;

    // ---- One step of the springs ----
    let time = 0;
    function step(dt) {
        time += dt;
        if (front < 1) front = Math.min(1, front + dt / 1.15);
        if (lastNdc && locate(lastNdc[0], lastNdc[1])) {
            hand.px = hand.fresh ? hit.x : hand.x; hand.py = hand.fresh ? hit.y : hand.y;
            hand.x = hit.x; hand.y = hit.y; hand.fresh = false;
        }
        const tu = trailMat.uniforms;
        tu.uPrev.value = trail[0].texture;
        tu.uStroke.value.set(hand.px, hand.py, hand.x, hand.y);
        tu.uPress.value = hand.on ? 1 : 0;
        tu.uKeep.value = Math.exp(-dt * 2.1);
        quad.material = trailMat;
        renderer.setRenderTarget(trail[1]);
        renderer.render(quadScene, quadCam);
        trail.reverse();

        const su = springMat.uniforms;
        su.uRipple.value.forEach((r) => { r.z += dt; if (r.z > 4) r.w = 0; });
        su.uTrail.value = trail[0].texture;
        su.uFrom.value = from.tex; su.uTo.value = to.tex;
        su.uTime.value = time;
        su.uFront.value = front;
        quad.material = springMat;
        const n = dt > 0.018 ? 2 : 1;
        su.uDt.value = dt / n;
        for (let i = 0; i < n; i++) {
            su.uState.value = state[0].texture;
            renderer.setRenderTarget(state[1]);
            renderer.render(quadScene, quadCam);
            state.reverse();
        }
        renderer.setRenderTarget(null);
    }

    let shapeTime = 0, sincePaint = 1;
    function animate(dt) {
        shapeTime += dt;
        sincePaint += dt;
        if (!still && SHAPES[shape] && SHAPES[shape].live && sincePaint > 1 / 32) {
            sincePaint = 0;
            paint(to.g, shape, shapeTime);
            to.tex.needsUpdate = true;
        }
    }

    const api = {
        renderer, camera, scene, paintU,
        get tier() { return tier; },
        get count() { return mesh.geometry.instanceCount; },
        resize,
        setTier(t) { tier = t; resize(W, H, spanX, spanY); api.settle(1.2); },
        setShape(name, look, ox = 0, oy = 0) {
            if (name === shape) return;
            const { uWall, uAccent, uBack } = paintU;
            [uWall, uAccent, uBack].forEach((u) => u.value.reverse());
            uWall.value[1].set(look.wall);
            uAccent.value[1].set(look.accent);
            uBack.value[1].setStyle(look.back, THREE.NoColorSpace);
            if (!shape) [uWall, uAccent, uBack].forEach((u) => u.value[0].copy(u.value[1]));
            clear.next = look.back;
            if (still || !shape) clear.set(look.back);
            [from, to] = [to, from];
            shape = name;
            shapeTime = still ? 2.6 : 0;
            paint(to.g, name, shapeTime);
            from.tex.needsUpdate = to.tex.needsUpdate = true;
            springMat.uniforms.uOrigin.value.set(ox, oy);
            paintU.uOrigin.value.set(ox, oy);
            front = still ? 1 : 0;
        },
        pointer(x, y, on) {
            if (still) return;
            lastNdc = on ? [x, y] : null;
            if (on && !hand.on) hand.fresh = true;
            hand.on = on;
        },
        ripple(x, y) {
            if (still || !locate(x, y)) return;
            const r = springMat.uniforms.uRipple.value[nextRipple++ % 4];
            r.set(hit.x, hit.y, 0, 1);
        },
        frame(dt) {
            animate(dt);
            step(dt);
            quad.material = lightMat;
            lightMat.uniforms.uState.value = state[0].texture;
            renderer.setRenderTarget(lit);
            renderer.render(quadScene, quadCam);
            renderer.setRenderTarget(null);
            paintU.uState.value = state[0].texture;
            paintU.uLit.value = lit.texture;
            paintU.uFront.value = front;
            if (front > 0.66) clear.set(clear.next);       // the wave has reached the edges
            renderer.setClearColor(clear, 1);
            renderer.clear();
            renderer.render(scene, camera);
        },
        // Run the springs without drawing (used to arrive settled).
        settle(seconds) { for (let t = 0; t < seconds; t += 1 / 60) { animate(1 / 60); step(1 / 60); } }
    };
    return api;
}
