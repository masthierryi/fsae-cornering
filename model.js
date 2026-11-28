const PI = Math.PI, DEG = 180 / PI;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// Clip the vehicle polygon at the junction between the straight and the arc.
function clip(poly, sign) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const pa = sign * a[1] >= 0, pb = sign * b[1] >= 0;
    if (pa) out.push(a);
    if (pa !== pb) {
      const t = a[1] / (a[1] - b[1]);
      out.push([a[0] + t * (b[0] - a[0]), 0]);
    }
  }
  return out;
}

// Extrema relative to the track: radial distance in the semicircle,
// absolute lateral position on the straight. Includes entire polygon edges.
function trackBounds(poly) {
  let lo = Infinity, hi = 0;
  const top = clip(poly, 1), bottom = clip(poly, -1);
  if (top.length) {
    let pos = false, neg = false, area = 0;
    for (let i = 0; i < top.length; i++) {
      const a = top[i], b = top[(i + 1) % top.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy;
      const t = q ? clamp(-(a[0] * dx + a[1] * dy) / q, 0, 1) : 0;
      lo = Math.min(lo, Math.hypot(a[0] + t * dx, a[1] + t * dy));
      hi = Math.max(hi, Math.hypot(...a));
      const cross = -dx * a[1] + dy * a[0];
      if (cross > 1e-9) pos = true;
      if (cross < -1e-9) neg = true;
      area += a[0] * b[1] - a[1] * b[0];
    }
    if (Math.abs(area) > 1e-9 && !(pos && neg)) lo = 0;
  }
  if (bottom.length) {
    const a = Math.min(...bottom.map(p => p[0]));
    const b = Math.max(...bottom.map(p => p[0]));
    lo = Math.min(lo, a <= 0 && b >= 0 ? 0 : Math.min(Math.abs(a), Math.abs(b)));
    hi = Math.max(hi, Math.abs(a), Math.abs(b));
  }
  return [lo, hi];
}

export function buildCorner(values) {
    const { ro, pw, mg, w, l: L, t, tkp, bf, br: B, stroke, pitch, gain, ratio, ack, xi, xf } = values;
    const ri = ro - pw, F = L + bf, A = ack / 100;
    if (![ro, pw, mg, w, L, t, tkp, bf, B, stroke, pitch, gain, ratio, A, xi, xf].every(Number.isFinite) ||
        !(ro > pw && pw > w && w > 0 && L > 0 && t > 0 && tkp > 0 && t <= w && tkp <= w &&
          F >= L && B >= 0 && mg >= 0 && stroke > 0 && pitch > 0 && gain > 0 && ratio > 0 &&
          xi >= 0 && xi <= 100 && xf >= 0 && xf <= 100)) {
        throw new Error('Check the track and vehicle dimensions and the steering parameters.');
    }

    const half = stroke / 2;
    const conv = 360 * ratio / pitch;

    // Normalize laterally available space: 0 = inner wall, 100 = outer wall.
    const radial = x => ri + w / 2 + (pw - w) * x / 100;
    const r0 = radial(xi), r1 = radial(xf);

    // Shifted-circle geometry: tangent semicircle connecting x = +r0 to x = -r1.
    const cx = (r0 - r1) / 2;
    const R_arc = (r0 + r1) / 2;
    const k_arc = 1 / R_arc;
    const concentric = Math.abs(xi - xf) < 1e-9;


    function pose(p, tx, ty, k, u) {
      const R = Math.abs(k) < 1e-12 ? Infinity : 1 / Math.abs(k);
      const sign = Number.isFinite(R) ? Math.sign(k) : 0;

      // Exact Ackermann with kingpin track (tkp) and angle interpolation:
      // do = di100 - A * (di100 - do100)
      let di = 0, dout = 0;
      if (Number.isFinite(R)) {
        const di100 = Math.atan2(L, R - tkp / 2) * DEG;
        const do100 = Math.atan2(L, R + tkp / 2) * DEG;
        di = sign * di100;
        dout = sign * (di100 - A * (di100 - do100));
      }

      const rack = gain * (di + dout) / 2;
      const sw = conv * rack;
      const point = (a, b) => [p[0] + a * tx - b * ty, p[1] + a * ty + b * tx];
      const poly = [point(F, w / 2), point(F, -w / 2), point(-B, -w / 2), point(-B, w / 2)];
      const [inner, outer] = trackBounds(poly);

      // Radii about the instantaneous center of rotation (ICR).
      const side = sign || 1, farA = F >= B ? F : -B;
      const nearB = Number.isFinite(R) ? clamp(side * R, -w / 2, w / 2) : side * w / 2;
      const nearPoint = point(0, nearB), farPoint = point(farA, -side * w / 2);
      const rmin = Number.isFinite(R) ? Math.max(0, R - w / 2) : Infinity;
      const rmax = Number.isFinite(R) ? Math.hypot(R + w / 2, Math.max(F, B)) : Infinity;

      return {
        p, tx, ty, k, R, rmin, rmax, nearPoint, farPoint, u, di, dout, rack, sw, point, poly,
        ok: inner >= ri + mg - 1e-8 && outer <= ro - mg + 1e-8,
        physical: Math.max(Math.abs(di), Math.abs(dout)) < 90
      };
    }

    function state(u) {
      const th = PI * u, c = Math.cos(th), s = Math.sin(th);
      return pose([cx + R_arc * c, R_arc * s], -s, c, k_arc, u);
    }

    const arc = seq(361, i => state(i / 360));
    const approach = Math.max(2.4, F + B + .2);
    const ext0 = seq(81, i => pose([r0, -approach + approach * i / 81], 0, 1, 0, -1));
    const ext1 = seq(81, i => pose([-r1, -approach * (i + 1) / 81], 0, -1, 0, 2));
    const all = [...ext0, ...arc, ...ext1];

    const max = key => Math.max(...arc.map(p => Math.abs(p[key])));
    const required = max('rack');
    const usage = 100 * required / half;
    const trackOK = all.every(p => p.ok);
    const rackOK = required <= half + 1e-8;
    const angleOK = arc.every(p => p.physical);

    const steeringMax = max('sw');
    if (![required, usage, conv, steeringMax].every(Number.isFinite)) {
        throw new Error('The parameters exceed the numeric range of the model.');
    }

    const extent = all.flatMap(a => a.poly);
    const maxX = Math.max(ro, ...extent.map(a => Math.abs(a[0])));
    const maxY = Math.max(ro, ...extent.map(a => a[1]));
    const depth = Math.max(approach + B + .1, ...extent.map(a => -a[1]));
    const wheels = [
        { axle: 0, side: 1, front: false }, { axle: 0, side: -1, front: false },
        { axle: L, side: 1, front: true }, { axle: L, side: -1, front: true },
    ];

    return {
        ro, ri, w, L, t, tkp, F, B, half, conv, arc, all, approach, state, A, maxX, maxY, depth,
        R_arc, cx, concentric, wheels, required, usage, trackOK, rackOK, angleOK,
        steeringMax, innerMax: max('di'), outerMax: max('dout'),
    };
}
