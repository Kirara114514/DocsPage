// Dependency-free controller checks: node --test tests/motion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

class Events {
    listeners = new Map();
    addEventListener(type, fn, options = {}) {
        const listeners = this.listeners.get(type) || new Set();
        listeners.add(fn);
        this.listeners.set(type, listeners);
        options.signal?.addEventListener('abort', () => listeners.delete(fn), { once: true });
    }
    emit(type, event = {}) { for (const fn of this.listeners.get(type) || []) fn(event); }
}
class Surface extends Events {
    isConnected = true;
    interactive = false;
    disabled = false;
    reads = 0;
    animations = [];
    dataset = {};
    style = { removeProperty(key) { delete this[key]; } };
    matches(selector) { return selector.includes(':disabled') ? this.disabled : this.interactive; }
    closest() { return this.interactive ? this : null; }
    setAttribute() {}
    remove() { this.isConnected = false; }
    getBoundingClientRect() { this.reads++; return { left: 0, top: 0, width: 200, height: 100 }; }
    animate(frames, options) {
        let resolve;
        const animation = {
            frames, options, cancelled: false,
            finished: new Promise(r => { resolve = r; }),
            cancel() { this.cancelled = true; this.oncancel?.(); resolve(); },
            finish() { this.onfinish?.(); resolve(); },
        };
        this.animations.push(animation);
        return animation;
    }
}

test('bounded motion, pointer batching, lifecycle and accessibility', async () => {
    const reduced = new Events(); reduced.matches = false;
    const fine = new Events(); fine.matches = true;
    const poster = new Surface();
    const surfaces = Array.from({ length: 20 }, () => new Surface());
    const created = [];
    const doc = new Events();
    doc.hidden = false;
    doc.querySelector = () => poster;
    doc.querySelectorAll = () => surfaces.filter(el => el.isConnected);
    doc.createElement = () => { const el = new Surface(); created.push(el); return el; };
    doc.body = { appendChild() {} };
    const win = new Events();
    win.matchMedia = q => q.includes('reduced-motion') ? reduced : fine;
    let io;
    class Observer {
        nodes = new Set();
        constructor(callback) { this.callback = callback; io = this; }
        observe(node) { this.nodes.add(node); }
        unobserve(node) { this.nodes.delete(node); }
        disconnect() { this.nodes.clear(); }
    }
    win.IntersectionObserver = Observer;
    let nextFrame = 0;
    const frames = new Map();
    Object.assign(globalThis, {
        window: win, document: doc, Element: Surface, IntersectionObserver: Observer,
        requestAnimationFrame: fn => { frames.set(++nextFrame, fn); return nextFrame; },
        cancelAnimationFrame: id => frames.delete(id),
    });
    const source = await readFile(new URL('../assets/js/core/motion.js', import.meta.url), 'utf8');
    const motion = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    motion.initSharedMotion();
    motion.initSharedMotion();
    assert.equal(doc.listeners.get('click').size, 1, 'one delegated listener after repeated init');
    assert.equal(doc.listeners.has('pointermove'), false, 'no document-wide pointer work');
    assert.equal(io.nodes.size, 20);
    io.callback(surfaces.map(target => ({ target, isIntersecting: true })));
    assert.equal(surfaces.reduce((n, el) => n + el.animations.length, 0), 10, 'entrance concurrency capped');
    assert.equal(io.nodes.size, 0, 'each entrance unobserves immediately');
    for (const el of surfaces) el.animations.forEach(a => a.finish());
    motion.refreshMotion();
    assert.equal(io.nodes.size, 0, 'existing surfaces do not replay');

    const replacement = new Surface(); surfaces.push(replacement);
    motion.refreshMotion();
    assert.equal(io.nodes.has(replacement), true);
    replacement.isConnected = false;
    motion.refreshMotion();
    assert.equal(io.nodes.has(replacement), false, 'detached observers are removed');

    poster.emit('pointerenter');
    for (let i = 0; i < 100; i++) poster.emit('pointermove', { clientX: i, clientY: 40 });
    assert.equal(frames.size, 1, 'pointer writes batched to one frame');
    assert.equal(poster.reads, 1, 'geometry cached across pointer moves');
    const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn());
    assert.match(poster.style.transform, /perspective/);
    win.emit('scroll');
    assert.equal(poster.style.transform, undefined);
    assert.equal(frames.size, 0, 'no idle animation loop');

    const button = new Surface(); button.interactive = true;
    const click = { target: button, detail: 0, button: 0 };
    for (let i = 0; i < 20; i++) doc.emit('click', click);
    assert.equal(created.filter(el => el.isConnected).length, 4, 'rapid clicks capped at four pulses');
    assert.equal(created[0].style.left, '100px', 'keyboard pulse is centered');
    created.forEach(el => el.animations.forEach(a => a.finish()));
    await Promise.resolve();
    assert.equal(created.filter(el => el.isConnected).length, 0, 'pulses cleaned after completion');

    button.disabled = true;
    doc.emit('click', click);
    assert.equal(created.length, 4, 'disabled controls ignored');
    button.disabled = false;
    const animation = motion.animateSurface(button, [{ opacity: 0 }, { opacity: 1 }]);
    reduced.matches = true; reduced.emit('change');
    assert.equal(animation.cancelled, true);
    assert.equal(motion.animateSurface(button, []), undefined);
    doc.emit('click', click);
    assert.equal(created.length, 4, 'reduced motion creates no effects');
    reduced.matches = false; reduced.emit('change');
    doc.hidden = true; doc.emit('visibilitychange');
    assert.equal(motion.animateSurface(button, []), undefined, 'hidden tab schedules no animation');
    doc.hidden = false; doc.emit('visibilitychange');
    fine.matches = false; fine.emit('change');
    poster.emit('pointerenter'); poster.emit('pointermove', { clientX: 10, clientY: 10 });
    assert.equal(frames.size, 0, 'touch-only devices never schedule parallax');
    motion.destroyMotion();
    assert.equal(doc.listeners.get('click').size, 0, 'teardown removes listeners');
    assert.equal(io.nodes.size, 0);
});
