// Scratch generator for three Bedform logo concepts (pixel art, 32 and 64 px).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire("E:/Bedform/package.json");
const { PNG } = require("pngjs");

const OutDir = process.argv[2];
fs.mkdirSync(OutDir, { recursive: true });

const hex = (h) => [ parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255 ];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, y, s) =>
{
    let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function Canvas(n)
{
    return { n, px: new Array(n * n).fill(null) };
}

function save(c, file, scale = 1)
{
    const n = c.n * scale;
    const png = new PNG({ width: n, height: n });
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            const p = c.px[Math.floor(y / scale) * c.n + Math.floor(x / scale)] ?? [ 0, 0, 0, 0 ];
            const i = (y * n + x) * 4;
            png.data[i] = p[0]; png.data[i + 1] = p[1]; png.data[i + 2] = p[2]; png.data[i + 3] = p[3];
        }
    }
    fs.writeFileSync(file, PNG.sync.write(png));
}

// Tile mask: square with stepped (pixel-rounded) corners.
function inTile(n, x, y)
{
    const r = n >= 64 ? 3 : 2;
    const cx = x < r ? r - x : x >= n - r ? x - (n - r - 1) : 0;
    const cy = y < r ? r - y : y >= n - r ? y - (n - r - 1) : 0;
    return cx + cy <= r;
}

// Hillshade from a sampled height grid (heights in pixels).
function shadeGrid(n, H, light = [ -1, -1, 1.1 ])
{
    const L = Math.hypot(...light);
    const l = light.map((v) => v / L);
    const S = new Float64Array(n * n);
    const g = (x, y) => H[clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)];
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            const dx = (g(x + 1, y) - g(x - 1, y)) / 2;
            const dy = (g(x, y + 1) - g(x, y - 1)) / 2;
            const m = Math.hypot(dx, dy, 1);
            S[y * n + x] = (-dx * l[0] - dy * l[1] + l[2]) / m - l[2];
        }
    }
    return S;
}

function castShadow(n, H, x, y, tanE = 0.55)
{
    const h0 = H[y * n + x];
    for (let t = 1; t < n * 0.5; t++)
    {
        const sx = Math.round(x - t * 0.7071);
        const sy = Math.round(y - t * 0.7071);
        if (sx < 0 || sy < 0) { return false; }
        if (H[sy * n + sx] > h0 + t * tanE) { return true; }
    }
    return false;
}

/* ---------------------------------------------------------------- Barchan */

function barchanHeight(u0, v0, cx, cy, s, th = Math.PI / 4)
{
    const ru = u0 - cx;
    const rv = v0 - cy;
    const u = cx + ru * Math.cos(th) + rv * Math.sin(th);
    const v = cy - ru * Math.sin(th) + rv * Math.cos(th);
    const a = 0.36 * s;
    const b = 0.34 * s;
    const dx = (u - cx) / a;
    const dy = (v - cy) / b;
    const e = 1 - dx * dx - dy * dy;
    if (e <= 0) { return { h: 0, face: false }; }
    let h = Math.pow(e, 0.75) * 0.16 * s;
    const c2x = cx + 0.16 * s;
    const r2 = 0.25 * s;
    const d2 = Math.hypot(u - c2x, v - cy);
    let face = false;
    if (d2 < r2)
    {
        const depth = (r2 - d2) / (0.07 * s);
        h *= Math.max(0, 1 - depth);
        face = depth < 1;
    }
    return { h, face };
}

function Barchan(n, opts)
{
    const P = {
        floor: hex("#6e4220"),
        floorLight: hex("#82512a"),
        floorShadow: hex("#4a2b15"),
        floorDeep: hex("#3a2112"),
        rim: hex("#2c190d"),
        sand: [ hex("#fff2c8"), hex("#ffd98f"), hex("#f5b866"), hex("#d48f45"), hex("#a8642a"), hex("#7c4520") ]
    };
    const c = Canvas(n);
    const H = new Float64Array(n * n);
    const F = new Uint8Array(n * n);
    const dunes = opts.small
        ? [ [ 0.47, 0.47, 0.88 ], [ 0.8, 0.8, 0.3 ] ]
        : [ [ 0.5, 0.5, 1.02 ] ];
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            const u = (x + 0.5) / n;
            const v = (y + 0.5) / n;
            let h = 0;
            let face = false;
            for (const [ cx, cy, s ] of dunes)
            {
                const r = barchanHeight(u, v, cx, cy, s);
                if (r.h > h) { h = r.h; face = r.face; }
            }
            if (h > 0 && !face && opts.ripple)
            {
                h += opts.ripple * Math.sin(((u + v) * 0.7071 * opts.rippleFreq + 0.12 * Math.sin((u - v) * 9)) * Math.PI * 2) * Math.min(1, h * 40);
            }
            H[y * n + x] = h * n;
            F[y * n + x] = face ? 1 : 0;
        }
    }
    const S = shadeGrid(n, H, [ -1, -0.7, 1.0 ]);
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            if (!inTile(n, x, y)) { continue; }
            const i = y * n + x;
            const h = H[i];
            const s = S[i];
            let col;
            if (h < 0.35)
            {
                const shadow = castShadow(n, H, x, y, 0.8);
                const nz = hash(x, y, 7);
                col = shadow ? P.floorShadow : (nz > 0.86 ? P.floorLight : P.floor);
                if (!shadow && nz < 0.06) { col = P.floorShadow; }
            }
            else
            {
                let k;
                if (s > 0.12) { k = 0; }
                else if (s > -0.02) { k = 1; }
                else if (s > -0.16) { k = 2; }
                else if (s > -0.32) { k = 3; }
                else if (s > -0.5) { k = 4; }
                else { k = 5; }
                col = P.sand[k];
            }
            c.px[i] = col;
        }
    }
    return c;
}

/* ------------------------------------------------------ Cross-bedded block */

function CrossBed(n)
{
    const top = { base: hex("#f6e2b3"), hi: hex("#fff5d6"), lee: hex("#d7b67c") };
    // Navajo-sandstone sets, light to dark per face: [left base, left lamina, right base, right lamina]
    const sets = [
        [ hex("#f2d7a4"), hex("#c9a46c"), hex("#c4a272"), hex("#9e7c4e") ],
        [ hex("#ec9f63"), hex("#b9632f"), hex("#b9764a"), hex("#8a4a24") ],
        [ hex("#f4cf98"), hex("#c98f50"), hex("#c09a69"), hex("#93693c") ],
        [ hex("#d9714a"), hex("#9a3f25"), hex("#a95538"), hex("#76301c") ]
    ];
    const bound = [ hex("#6e3620"), hex("#4e2616") ];
    const bedrockL = [ hex("#8b8b8b"), hex("#666666"), hex("#4a4a4a"), hex("#2f2f2f") ];
    const bedrockR = [ hex("#666666"), hex("#4a4a4a"), hex("#333333"), hex("#1f1f1f") ];
    const edges = n >= 64 ? [ 0, 0.16, 0.38, 0.58, 0.78 ] : [ 0, 0.13, 0.44, 0.75, 0.75001 ];
    const c = Canvas(n);
    const W = n;
    const Hs = n / 2;
    const cx = n / 2;
    const t = 0;
    const ripples = n >= 64 ? 5 : 3.5;
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            const px = x + 0.5;
            const py = y + 0.5;
            const a = (px - cx) * 2 / W;
            const b = (py - t) * 4 / W;
            const X = (a + b) / 2;
            const Z = (b - a) / 2;
            if (X >= 0 && X <= 1 && Z >= 0 && Z <= 1)
            {
                // Ripple marks; flow runs along +X, crests parallel to Z.
                const p = X * ripples + 0.12 * Math.sin(Z * Math.PI * 2.2) + 0.25;
                const f = p - Math.floor(p);
                const lee = 1 / (n >= 64 ? 6 : 4);
                let col = top.base;
                if (f > 1 - lee) { col = top.lee; }
                else if (f < 0.32) { col = top.hi; }
                c.px[y * n + x] = col;
                continue;
            }
            let face;
            let along;
            let Y;
            if (px < cx)
            {
                along = a + 1;
                Y = (py - t - (along + 1) * W / 4) / Hs;
                face = 0;
            }
            else
            {
                const Zr = 1 - a;
                along = Zr;
                Y = (py - t - (1 + Zr) * W / 4) / Hs;
                face = 1;
            }
            if (Y < 0 || Y > 1) { continue; }
            const i = y * n + x;
            const yy = Math.floor(Y * Hs);
            const nz = hash(x, y, 3);
            if (Y >= edges[edges.length - 1])
            {
                const pal = face === 0 ? bedrockL : bedrockR;
                const k = nz < 0.18 ? 0 : nz < 0.55 ? 1 : nz < 0.85 ? 2 : 3;
                c.px[i] = pal[k];
                continue;
            }
            let j = 0;
            while (Y >= edges[j + 1]) { j++; }
            const y0 = edges[j];
            const y1 = edges[j + 1];
            const yn = (Y - y0) / (y1 - y0);
            // Bounding surface: first pixel row of each set below the top one.
            const rowTop = Math.floor(y0 * Hs + 1e-6);
            if (j > 0 && yy === rowTop)
            {
                c.px[i] = bound[face];
                continue;
            }
            const set = sets[j];
            const rowBot = Math.floor(y1 * Hs - 1e-6);
            const r = yy - rowTop;
            const rows = rowBot - rowTop + 1;
            let lam;
            if (j === 0)
            {
                lam = false;
            }
            else if (face === 0)
            {
                // Tabular cross-bedding: 45-degree foresets dipping downstream, flattening tangentially at the base.
                const sp = n >= 64 ? 11 : 8;
                const step = (k) => (k >= rows - 1 ? 2 : 1);
                const w = (k) => (k >= rows - 1 ? 4 : 2);
                let cum = 0;
                for (let k = 1; k <= r; k++) { cum += step(k); }
                const q = (((x - cum + j * 4) % sp) + sp) % sp;
                lam = r > 0 && q < w(r);
            }
            else
            {
                // Trough cross-bedding across flow: concave-up scoops.
                const wid = n >= 64 ? 15 : 10;
                const arc = (xx, d) =>
                {
                    const lx = xx - n / 2 + j * 5;
                    const q = ((lx % wid) + wid) % wid;
                    const zc = (q + 0.5) / wid * 2 - 1;
                    return 1 + (d - 1) * (1 - zc * zc);
                };
                const depths = n >= 64 ? [ rows - 1, rows - 3 ] : [ rows - 1 ];
                lam = depths.some((d) =>
                {
                    const a0 = arc(x, d);
                    const tol = 0.5 + Math.min(1.5, Math.abs(arc(x + 1, d) - arc(x - 1, d)) / 4);
                    return Math.abs(r - a0) < tol;
                });
            }
            c.px[i] = lam ? set[face * 2 + 1] : set[face * 2];
        }
    }
    return c;
}

/* ---------------------------------------------------------- Braided "B" */

function ellipse(u, v, cx, cy, rx, ry)
{
    const dx = (u - cx) / rx;
    const dy = (v - cy) / ry;
    return dx * dx + dy * dy <= 1;
}

function box(u, v, x0, y0, x1, y1)
{
    return u >= x0 && u <= x1 && v >= y0 && v <= y1;
}

function bShape(u, v, g)
{
    const outer =
        box(u, v, g.l, g.t, g.m1, g.mid + 0.01)
        || ellipse(u, v, g.m1, (g.t + g.mid) / 2, g.r1, (g.mid - g.t) / 2)
        || box(u, v, g.l, g.mid - 0.01, g.m2, g.b)
        || ellipse(u, v, g.m2, (g.mid + g.b) / 2, g.r2, (g.b - g.mid) / 2);
    const c1 = box(u, v, g.l + g.st, g.t + g.sh, g.m1, g.mid - g.sh * 0.6)
        || ellipse(u, v, g.m1, (g.t + g.mid) / 2, g.r1 - g.st, (g.mid - g.t) / 2 - g.sh);
    const c2 = box(u, v, g.l + g.st, g.mid + g.sh * 0.6, g.m2, g.b - g.sh)
        || ellipse(u, v, g.m2, (g.mid + g.b) / 2, g.r2 - g.st, (g.b - g.mid) / 2 - g.sh);
    return { outer, counter: (c1 && v < g.mid) || (c2 && v > g.mid) };
}

function Braid(n)
{
    const P = {
        grass: [ hex("#a0e081"), hex("#6cc349"), hex("#52a535"), hex("#3c8527"), hex("#2a641c") ],
        dirt: hex("#8b6a45"),
        dirtDark: hex("#593d29"),
        sand: [ hex("#fff4cf"), hex("#f2dfa5"), hex("#dcc283"), hex("#b99a5c") ],
        water: [ hex("#a9c5ff"), hex("#5b8ee6"), hex("#345eb4"), hex("#24468f"), hex("#172645") ]
    };
    const g = n >= 64
        ? { l: 0.3, t: 0.13, mid: 0.48, b: 0.87, m1: 0.5, m2: 0.52, r1: 0.2, r2: 0.22, st: 0.12, sh: 0.11 }
        : { l: 0.28, t: 0.12, mid: 0.47, b: 0.88, m1: 0.5, m2: 0.52, r1: 0.21, r2: 0.23, st: 0.13, sh: 0.11 };
    const c = Canvas(n);
    const H = new Float64Array(n * n);
    const K = new Uint8Array(n * n); // 0 water, 1 sand, 2 bank
    const D = new Float64Array(n * n);
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            const u = (x + 0.5) / n;
            const v = (y + 0.5) / n;
            const i = y * n + x;
            const bankL = 0.1 + 0.035 * Math.sin(v * Math.PI * 2 * 0.9 + 0.6);
            const bankR = 0.9 + 0.035 * Math.sin(v * Math.PI * 2 * 0.9 + 2.4);
            const s = bShape(u, v, g);
            if (u < bankL || u > bankR)
            {
                K[i] = 2;
                H[i] = 3.2 + Math.min(u < bankL ? bankL - u : u - bankR, 0.06) * 20;
            }
            else if (s.outer && !s.counter)
            {
                K[i] = 1;
                H[i] = 1.6;
            }
            else
            {
                K[i] = 0;
                H[i] = 0;
                const db = Math.min(u - bankL, bankR - u);
                D[i] = s.counter ? 0.5 : db;
            }
        }
    }
    // Rounded bar tops: height grows with distance inside sand.
    const dist = new Float64Array(n * n).fill(1e9);
    for (let i = 0; i < n * n; i++) { if (K[i] !== 1) { dist[i] = 0; } }
    for (let pass = 0; pass < n; pass++)
    {
        let changed = false;
        for (let y = 0; y < n; y++)
        {
            for (let x = 0; x < n; x++)
            {
                const i = y * n + x;
                if (K[i] !== 1) { continue; }
                let m = dist[i];
                for (const [ ox, oy ] of [ [ 1, 0 ], [ -1, 0 ], [ 0, 1 ], [ 0, -1 ] ])
                {
                    const xx = x + ox;
                    const yy = y + oy;
                    if (xx < 0 || yy < 0 || xx >= n || yy >= n) { continue; }
                    m = Math.min(m, dist[yy * n + xx] + 1);
                }
                if (m < dist[i]) { dist[i] = m; changed = true; }
            }
        }
        if (!changed) { break; }
    }
    for (let i = 0; i < n * n; i++)
    {
        if (K[i] === 1) { H[i] = 1 + Math.min(dist[i], n / 16) * 0.9; }
    }
    const S = shadeGrid(n, H, [ -1, -1, 1.0 ]);
    const HS = H.map((h, i) => (K[i] === 2 ? 0 : h));
    for (let y = 0; y < n; y++)
    {
        for (let x = 0; x < n; x++)
        {
            if (!inTile(n, x, y)) { continue; }
            const i = y * n + x;
            const s = S[i];
            const nz = hash(x, y, 11);
            let col;
            const near = (kind, rad) =>
            {
                for (let oy = -rad; oy <= rad; oy++)
                {
                    for (let ox = -rad; ox <= rad; ox++)
                    {
                        const xx = x + ox;
                        const yy = y + oy;
                        if (xx < 0 || yy < 0 || xx >= n || yy >= n) { continue; }
                        if (Math.abs(ox) + Math.abs(oy) > rad) { continue; }
                        if (K[yy * n + xx] === kind) { return true; }
                    }
                }
                return false;
            };
            if (K[i] === 2)
            {
                const u = (x + 0.5) / n;
                if (near(0, 1))
                {
                    col = u < 0.5 ? P.dirtDark : P.dirt;
                }
                else
                {
                    const lit = s > 0.1;
                    col = lit ? P.grass[1] : (nz < 0.22 ? P.grass[3] : P.grass[2]);
                    if (nz > 0.92) { col = P.grass[1]; }
                }
            }
            else if (K[i] === 1)
            {
                col = s > 0.1 ? P.sand[0] : s > -0.1 ? P.sand[1] : s > -0.3 ? P.sand[2] : P.sand[3];
            }
            else
            {
                const shadow = castShadow(n, HS, x, y, 0.6);
                const d = D[i];
                let k = d === 0.5 ? 4 : d < 0.06 ? 2 : 3;
                if (d !== 0.5 && near(1, n >= 64 ? 2 : 1)) { k = 1; }
                if (d !== 0.5 && near(2, 1)) { k = Math.min(k, 2); }
                if (shadow) { k = Math.min(4, k + 1); }
                col = P.water[k];
            }
            c.px[i] = col;
        }
    }
    return c;
}

const results = {
    "Barchan-64": Barchan(64, { small: true, ripple: 0.0035, rippleFreq: 13 }),
    "Barchan-32": Barchan(32, { small: false, ripple: 0, rippleFreq: 8 }),
    "CrossBed-64": CrossBed(64),
    "CrossBed-32": CrossBed(32),
    "Braid-64": Braid(64),
    "Braid-32": Braid(32)
};

for (const [ name, c ] of Object.entries(results))
{
    save(c, path.join(OutDir, `${ name }.png`));
}

// Review sheet: each 64 at x6, each 32 at x12 (same footprint), on dark backdrop.
const sheetW = 3 * 384 + 4 * 24;
const sheetH = 2 * 384 + 3 * 24;
const sheet = new PNG({ width: sheetW, height: sheetH });
for (let i = 0; i < sheet.data.length; i += 4)
{
    sheet.data[i] = 0x12; sheet.data[i + 1] = 0x14; sheet.data[i + 2] = 0x12; sheet.data[i + 3] = 255;
}
const names = [ "Barchan", "CrossBed", "Braid" ];
names.forEach((nm, col) =>
{
    [ 64, 32 ].forEach((sz, row) =>
    {
        const cv = results[`${ nm }-${ sz }`];
        const sc = 384 / sz;
        const ox = 24 + col * (384 + 24);
        const oy = 24 + row * (384 + 24);
        for (let y = 0; y < 384; y++)
        {
            for (let x = 0; x < 384; x++)
            {
                const p = cv.px[Math.floor(y / sc) * sz + Math.floor(x / sc)];
                if (!p) { continue; }
                const i = ((oy + y) * sheetW + ox + x) * 4;
                sheet.data[i] = p[0]; sheet.data[i + 1] = p[1]; sheet.data[i + 2] = p[2];
            }
        }
    });
});
fs.writeFileSync(path.join(OutDir, "_sheet.png"), PNG.sync.write(sheet));
for (const [ name, c ] of Object.entries(results)) { save(c, path.join(OutDir, `_zoom-${ name }.png`), 640 / c.n); }
console.log("ok");
