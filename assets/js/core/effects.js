import { animateSurface, initSharedMotion } from './motion.js?v=20260913m5';

// Final values appear immediately, without per-frame text layout.
export function animateCounter(element, target) {
    if (!element) return;
    element.textContent = String(target);
    if (element.dataset.counted === 'true') return;
    element.dataset.counted = 'true';
    animateSurface(element, [{ opacity: .45 }, { opacity: 1 }], { duration: 280 });
}

// Preserve the API; replace per-character DOM writes with one reveal.
export function typewriterEffect(element, text) {
    if (!element || !text) return;
    element.textContent = text;
    animateSurface(element, [{ opacity: 0 }, { opacity: 1 }], { duration: 420 });
}

// Compatibility exports. Shared controller owns all interaction decoration.
export function initCursorGlow() {}
export function initPageProgress() {}
export function addRipple() {}
export function initTagFloat() {}
export function initGlowBorder() {}
export function initEffects() { initSharedMotion(); }
