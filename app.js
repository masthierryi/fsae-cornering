import { buildCorner } from './model.js';
import { drawTrack, drawChart } from './view.js';

const el = id => document.getElementById(id);
const track = el('track'), position = el('prog');
const fields = [...document.querySelectorAll('#app input:not(#prog)')];
const resultFields = ['half', 'capacity', 'li', 'lo', 'delta', 'lsw', 'lrack', 'mi', 'mo', 'msw', 'ms',
    'single', 'use', 'localR', 'localMin', 'localMax', 'minR', 'radiusNote'];
const set = (id, text) => { el(id).textContent = text; };
const format = (value, digits = 1) => Number.isFinite(value) ? (Math.abs(value) < 1e-9 ? 0 : value).toFixed(digits) : '—';
let model = null, pickPosition = null, frame = false;

function setStatus(id, message, error = false) {
    set(id, message);
    el(id).dataset.error = String(error);
}

function setMeter(percent) {
    const value = Math.min(100, Math.max(0, percent));
    el('fill').style.width = value + '%';
    el('fill').style.background = model?.rackOK ? 'var(--blue)' : 'var(--purple)';
    el('meter').setAttribute('aria-valuenow', String(value));
    el('meter').setAttribute('aria-valuetext', format(percent, 0) + '% of available travel');
}

function rebuild() {
    frame = false;
    const values = Object.fromEntries(fields.map(input => [input.id, input.valueAsNumber]));
    set('xiV', format(values.xi) + '%');
    set('xfV', format(values.xf) + '%');
    let error = '';
    try {
        model = buildCorner(values);
    } catch (failure) {
        model = null;
        error = failure.message;
    }
    for (const id of ['geometry-error', 'steering-error']) {
        el(id).hidden = !error;
        setStatus(id, error, Boolean(error));
    }
    if (!model) {
        for (const id of resultFields) set(id, '—');
        for (const id of ['rackstatus', 'trackstatus', 'warning', 'motionNote']) set(id, '');
        setMeter(0);
        render();
        return;
    }

    const { concentric, cx, R_arc, half, conv, innerMax, outerMax, steeringMax,
        required, usage, rackOK, trackOK, A, angleOK } = model;
    set('motionNote', concentric ? 'Concentric trajectory: the turn center coincides with the track center.' :
        'Shifted center: constant corner radius of ' + format(R_arc, 3) + ' m.');
    set('radiusNote', concentric ? 'Constant radius (concentric turn).' : 'Center offset: ' + format(cx, 3) + ' m.');
    set('minR', format(R_arc, 3) + ' m');
    set('mi', format(innerMax, 2) + '°');
    set('mo', format(outerMax, 2) + '°');
    set('msw', format(steeringMax) + '°');
    set('ms', format(2 * required, 2) + ' mm');
    set('single', format(required, 2) + ' mm per side');
    set('half', format(half, 2) + ' mm');
    set('capacity', '±' + format(half * conv) + '°');
    set('use', format(usage, 0) + '%');
    setMeter(usage);
    setStatus('rackstatus', rackOK ? 'Rack travel is sufficient.' :
        'An additional ' + format(required - half, 2) + ' mm of rack travel is required per side.', !rackOK);
    setStatus('trackstatus', trackOK ? 'The vehicle envelope stays within the track clearance.' :
        'The vehicle envelope crosses a track boundary or the clearance margin.', !trackOK);
    const notes = [];
    if (A !== 1) notes.push('Partial Ackermann (' + format(A * 100, 0) + '%), assuming zero tire slip.');
    if (!angleOK) notes.push('A wheel angle reaches 90° or more. Disregard this result.');
    set('warning', notes.join(' '));
    render();
}

function render() {
    set('progV', format(position.valueAsNumber) + '°');
    const current = model?.state(position.valueAsNumber / 180);
    pickPosition = drawTrack(track, model, current);
    drawChart(el('angles'), model, current, false);
    drawChart(el('combined'), model, current, true);
    if (!current) return;
    set('li', format(Math.abs(current.di), 2) + '°');
    set('lo', format(Math.abs(current.dout), 2) + '°');
    set('delta', format(Math.abs(current.di) - Math.abs(current.dout), 2) + '°');
    set('localR', format(current.R, 3) + ' m');
    set('localMin', format(current.rmin, 3) + ' m');
    set('localMax', format(current.rmax, 3) + ' m');
    set('lrack', format(current.rack, 2) + ' mm');
    set('lsw', format(current.sw) + '°');
}

function pick(event) {
    if (pickPosition) {
        position.value = pickPosition(event.offsetX, event.offsetY).toFixed(1);
        render();
    }
}

for (const input of fields) input.addEventListener('input', () => {
    if (!frame) { frame = true; requestAnimationFrame(rebuild); }
});
position.addEventListener('input', render);
track.addEventListener('pointerdown', pick);
track.addEventListener('pointermove', event => { if (event.buttons === 1) pick(event); });
document.addEventListener('palettechange', render);
const observer = new ResizeObserver(render);
for (const canvas of [track, el('angles'), el('combined')]) observer.observe(canvas);

const dock = document.querySelector('.fsae-dock');
const links = [...document.querySelectorAll('.side-nav a')];
const screens = links.map(link => document.querySelector(link.hash));
let scrollFrame = false;
function updateSection() {
    scrollFrame = false;
    const dockBottom = dock.getBoundingClientRect().bottom;
    const center = (dockBottom + window.innerHeight) / 2;
    const current = screens.findIndex(screen => {
        const { top, bottom } = screen.getBoundingClientRect();
        return top <= center && bottom > center;
    });
    for (const [index, link] of links.entries()) {
        if (index === current) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
}
window.addEventListener('scroll', () => {
    if (!scrollFrame) { scrollFrame = true; requestAnimationFrame(updateSection); }
}, { passive: true });
window.addEventListener('resize', updateSection);
rebuild();
updateSection();
