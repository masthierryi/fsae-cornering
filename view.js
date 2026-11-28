const pi = Math.PI;

function setup(canvas) {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return null;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(document.body);
    const color = name => css.getPropertyValue('--' + name).trim();
    ctx.font = '12px ' + color('font-stack');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return { ctx, width, height, color };
}

function stroke(ctx, points, color, width = 1, dash = [], fill = null) {
    ctx.beginPath();
    for (const [i, point] of points.entries()) {
        if (i) ctx.lineTo(...point);
        else ctx.moveTo(...point);
    }
    if (fill) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
    }
    ctx.setLineDash(dash);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
}

function marker(ctx, point, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(...point, radius, 0, 2 * pi); ctx.fill();
}

export function drawTrack(canvas, model, current) {
    const surface = setup(canvas);
    if (!surface || !model) return null;
    const { ctx, width, height, color } = surface;
    const { ro, ri, maxX, maxY, depth, arc, all, wheels, half, cx, t, L } = model;
    const scale = Math.min((width - 40) / (2 * maxX), (height - 54) / (maxY + depth));
    const origin = [width / 2, (height + scale * (maxY - depth)) / 2];
    const xy = ([x, y]) => [origin[0] + scale * x, origin[1] - scale * y];
    const draw = (points, shade, weight, dash, fill) => stroke(ctx, points.map(xy), shade, weight, dash, fill);
    const road = radius => [
        [-radius, -depth],
        ...Array.from({ length: 101 }, (_, i) => {
            const theta = pi * (1 - i / 100);
            return [radius * Math.cos(theta), radius * Math.sin(theta)];
        }),
        [radius, -depth],
    ];
    draw([...road(ro), ...road(ri).reverse()], color('text-muted'), 1.3, [], color('surface-inner'));
    draw(arc.map(p => p.nearPoint), color('green'), 1.4);
    draw(arc.map(p => p.farPoint), color('orange'), 1.4);
    draw(all.map(p => p.p), color('accent'), 2.4);
    for (let i = 1; i < all.length; i++) {
        const a = all[i - 1], b = all[i];
        if (!a.ok || !b.ok) draw([a.p, b.p], color('danger'), 3.4);
        if (Math.max(Math.abs(a.rack), Math.abs(b.rack)) > half) draw([a.p, b.p], color('purple'), 1.4, [3, 3]);
    }

    const center = [current.p[0] - current.ty / current.k, current.p[1] + current.tx / current.k];
    draw([center, current.p], color('accent'), 1, [4, 3]);
    marker(ctx, xy(center), 3, color('accent'));
    marker(ctx, xy(current.nearPoint), 3, color('green'));
    marker(ctx, xy(current.farPoint), 3, color('orange'));

    const body = !current.ok ? color('danger') : Math.abs(current.rack) > half || !current.physical ? color('purple') : color('accent');
    draw(current.poly, body, 2, [], color('surface'));
    draw([current.point(0, 0), current.point(L, 0)], color('text-muted'), 1, [3, 3]);
    for (const axle of [0, L]) draw([current.point(axle, -t / 2), current.point(axle, t / 2)], color('text-muted'), 1);
    for (const wheel of wheels) {
        const [x, y] = current.point(wheel.axle, wheel.side * t / 2);
        const degrees = wheel.front ? wheel.side > 0 ? current.di : current.dout : 0;
        const heading = Math.atan2(current.ty, current.tx) + degrees * pi / 180;
        const point = (u, v) => [x + u * Math.cos(heading) - v * Math.sin(heading),
            y + u * Math.sin(heading) + v * Math.cos(heading)];
        const fill = color(wheel.front ? wheel.side > 0 ? 'green' : 'orange' : 'text-muted');
        draw([point(-0.22, -0.09), point(0.22, -0.09), point(0.22, 0.09), point(-0.22, 0.09)], color('text'), 1, [], fill);
    }
    marker(ctx, xy(current.p), 3, color('accent'));
    ctx.fillStyle = color('text-muted');
    ctx.textAlign = 'center';
    ctx.fillText('Exit', xy([-(ro + ri) / 2, 0])[0], height - 10);
    ctx.fillText('Entry', xy([(ro + ri) / 2, 0])[0], height - 10);
    return (x, y) => Math.max(0, Math.min(180,
        Math.atan2(Math.max(0, (origin[1] - y) / scale), (x - origin[0]) / scale - cx) * 180 / pi));
}

export function drawChart(canvas, model, current, rack) {
    const surface = setup(canvas);
    if (!surface || !model) return;
    const { ctx, width, height, color } = surface;
    const series = rack ? [['rack', color('accent')]] : [['di', color('green')], ['dout', color('orange')]];
    const left = 54, right = width - (rack ? 62 : 22), top = rack ? 28 : 14, bottom = height - 32;
    const maximum = Math.max(1, ...model.arc.flatMap(p => series.map(([key]) => Math.abs(p[key]))), rack ? model.half : 0) * 1.12;
    const minimum = rack ? -maximum : Math.min(0, ...model.arc.flatMap(p => series.map(([key]) => p[key]))) * 1.12;
    const X = u => left + (right - left) * u;
    const Y = v => bottom - (bottom - top) * (v - minimum) / (maximum - minimum);
    for (let j = 0; j <= 4; j++) {
        const y = minimum + (maximum - minimum) * j / 4;
        stroke(ctx, [[left, Y(y)], [right, Y(y)]], color('border'));
        ctx.fillStyle = color('text-muted');
        ctx.textAlign = 'right';
        ctx.fillText(Number(y.toPrecision(3)) + (rack ? '' : '°'), left - 5, Y(y) + 4);
        if (rack) {
            ctx.textAlign = 'left';
            ctx.fillText(Number((y * model.conv).toPrecision(3)) + '°', right + 5, Y(y) + 4);
        }
        ctx.textAlign = 'center';
        ctx.fillText(j * 45 + '°', X(j / 4), height - 10);
    }
    if (rack) {
        ctx.textAlign = 'left'; ctx.fillText('mm', left, 15);
        ctx.textAlign = 'right'; ctx.fillText('Steering wheel', right, 15);
        for (const limit of [-model.half, model.half]) {
            stroke(ctx, [[left, Y(limit)], [right, Y(limit)]], color('purple'), 1.5, [5, 4]);
        }
    }
    stroke(ctx, [[X(current.u), top], [X(current.u), bottom]], color('text-muted'), 1, [3, 3]);
    for (const [key, shade] of series) {
        const outside = rack && Math.abs(current[key]) > model.half;
        stroke(ctx, model.arc.map(p => [X(p.u), Y(p[key])]), outside ? color('purple') : shade, 2);
        marker(ctx, [X(current.u), Y(current[key])], 4, outside ? color('purple') : shade);
    }
}
