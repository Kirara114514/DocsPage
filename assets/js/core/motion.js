// Bounded presentation-only motion. Never intercept navigation or form actions.
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const entrances = '.hero-editorial__copy, .identity-poster, .info-tile, .folder-card, .record-card, .doc-item, .home-hero__panel, .section-heading';
let initialized = false;
let controller;
let observer;
let seen = new WeakSet();
const pending = new Set();
const active = new Map();
const pulses = new Set();
let poster;
let posterRect;
let pointerFrame = 0;
let pointerX = 0;
let pointerY = 0;

export function motionAllowed() {
    return !reduced.matches && !document.hidden;
}

export function animateSurface(element, frames, options = {}) {
    if (!element?.isConnected || !element.animate || !motionAllowed()) return;
    active.get(element)?.cancel();
    // Cap concurrent effects even for large document lists.
    if (active.size >= 10) return;
    const animation = element.animate(frames, {
        duration: 380, easing: 'cubic-bezier(.16,1,.3,1)', ...options,
    });
    active.set(element, animation);
    const cleanup = () => {
        if (active.get(element) === animation) active.delete(element);
    };
    animation.onfinish = cleanup;
    animation.oncancel = cleanup;
    return animation;
}

function resetPoster() {
    if (pointerFrame) cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    posterRect = null;
    poster?.style.removeProperty('transform');
}

function stopMotion() {
    resetPoster();
    for (const animation of active.values()) animation.cancel();
    active.clear();
    for (const pulse of pulses) pulse.remove();
    pulses.clear();
}

function onPreferenceChange() {
    if (!motionAllowed()) {
        stopMotion();
        observer?.disconnect();
        pending.clear();
    } else {
        refreshMotion();
    }
}

function onClick(event) {
    if (!motionAllowed() || event.button !== 0) return;
    const target = event.target instanceof Element
        ? event.target.closest('a[href], button, input[type="button"], input[type="submit"], summary') : null;
    if (!target || target.matches(':disabled, [aria-disabled="true"]')) return;
    if (pulses.size >= 4) return;
    let x = event.clientX;
    let y = event.clientY;
    if (event.detail === 0) {
        const rect = target.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
    }
    // A small pulse survives filter re-render; it never blocks a control.
    const pulse = document.createElement('span');
    pulse.className = 'interaction-pulse';
    pulse.setAttribute('aria-hidden', 'true');
    pulse.style.left = x + 'px';
    pulse.style.top = y + 'px';
    document.body.appendChild(pulse);
    pulses.add(pulse);
    const remove = () => { pulse.remove(); pulses.delete(pulse); };
    const animation = animateSurface(pulse, [
        { transform: 'translate(-50%, -50%) rotate(45deg) scale(.4)', opacity: .8 },
        { transform: 'translate(-50%, -50%) rotate(78deg) scale(2.12)', opacity: .3, offset: .65 },
        { transform: 'translate(-50%, -50%) rotate(74deg) scale(1.97)', opacity: .1, offset: .84 },
        { transform: 'translate(-50%, -50%) rotate(75deg) scale(2)', opacity: 0 },
    ], { duration: 400, easing: 'ease-out' });
    if (!animation) { remove(); return; }
    animation.finished.then(remove, remove);
}

function bindPoster(signal) {
    poster = document.querySelector('.identity-poster');
    if (!poster) return;
    poster.addEventListener('pointerenter', () => {
        if (motionAllowed() && finePointer.matches) posterRect = poster.getBoundingClientRect();
    }, { passive: true, signal });
    poster.addEventListener('pointermove', event => {
        if (!posterRect || !motionAllowed() || !finePointer.matches) return;
        pointerX = event.clientX;
        pointerY = event.clientY;
        if (pointerFrame) return;
        pointerFrame = requestAnimationFrame(() => {
            pointerFrame = 0;
            if (!posterRect || !motionAllowed()) return;
            const x = Math.max(-.5, Math.min(.5, (pointerX - posterRect.left) / posterRect.width - .5));
            const y = Math.max(-.5, Math.min(.5, (pointerY - posterRect.top) / posterRect.height - .5));
            poster.style.transform = 'perspective(1000px) rotateX(' + (-y * 3) + 'deg) rotateY(' + (x * 3) + 'deg)';
        });
    }, { passive: true, signal });
    poster.addEventListener('pointerleave', resetPoster, { passive: true, signal });
    window.addEventListener('scroll', resetPoster, { passive: true, signal });
    window.addEventListener('resize', resetPoster, { passive: true, signal });
    finePointer.addEventListener('change', resetPoster, { signal });
}

export function initSharedMotion() {
    if (initialized) return;
    initialized = true;
    controller = new AbortController();
    const { signal } = controller;
    document.addEventListener('click', onClick, { capture: true, passive: true, signal });
    document.addEventListener('visibilitychange', onPreferenceChange, { signal });
    reduced.addEventListener('change', onPreferenceChange, { signal });
    window.addEventListener('pagehide', stopMotion, { signal });
    bindPoster(signal);
    if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(entries => {
            let index = 0;
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                observer.unobserve(entry.target);
                pending.delete(entry.target);
                seen.add(entry.target);
                // Large containers and reading content never move.
                const interactive = entry.target.matches('a, button');
                animateSurface(entry.target, [
                    { opacity: .35, transform: 'translateY(' + (interactive ? 12 : 6) + 'px)' },
                    { opacity: 1, transform: 'translateY(' + (interactive ? -1.2 : -.6) + 'px)', offset: .65 },
                    { opacity: 1, transform: 'translateY(.2px)', offset: .84 },
                    { opacity: 1, transform: 'translateY(0)' },
                ], { delay: Math.min(index++ * 28, 112), duration: interactive ? 440 : 500, easing: 'ease-out' });
            }
        }, { threshold: .06 });
    }
    refreshMotion();
}

export function refreshMotion() {
    // Drop detached nodes after search replaces its list. No MutationObserver.
    for (const element of pending) {
        if (!element.isConnected) { observer?.unobserve(element); pending.delete(element); }
    }
    for (const [element, animation] of active) {
        if (!element.isConnected) { animation.cancel(); active.delete(element); }
    }
    if (!motionAllowed() || !observer) return;
    for (const element of document.querySelectorAll(entrances)) {
        if (!seen.has(element) && !pending.has(element)) {
            observer.observe(element);
            pending.add(element);
        }
    }
}

export function destroyMotion() {
    controller?.abort();
    observer?.disconnect();
    observer = null;
    pending.clear();
    stopMotion();
    seen = new WeakSet();
    poster = null;
    initialized = false;
}
