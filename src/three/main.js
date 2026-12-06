import { HeroExperience } from './hero.js';
import { LoadBuilder } from './load-builder.js';
import { getQuality, prefersReducedMotion, webglAvailable } from './util.js';

function bootHero() {
  const root = document.getElementById('home');
  if (!root) return;
  const canvas = root.querySelector('.hero-canvas');
  if (!canvas) return;

  if (prefersReducedMotion() || !webglAvailable()) {
    root.classList.add('hero--static');
    return;
  }

  const quality = getQuality();

  try {
    const hero = new HeroExperience(root, { quality });
    // Reveal the canvas only after a couple of frames so the photo backdrop
    // covers the gap on slow devices.
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('hero--ready')));
    window.addEventListener('pagehide', () => hero.dispose(), { once: true });
  } catch (error) {
    console.error('[hero] 3D scene failed, keeping photo fallback', error);
    root.classList.add('hero--static');
  }
}

function bootLoadBuilder() {
  const root = document.getElementById('loadBuilder');
  if (!root) return;

  if (!webglAvailable()) {
    root.classList.add('no-webgl');
    return;
  }

  let builder = null;
  const ensure = () => {
    if (builder) return builder;
    try {
      builder = new LoadBuilder(root, { quality: getQuality() });
      window.addEventListener('pagehide', () => builder.dispose(), { once: true });
    } catch (error) {
      console.error('[pricing] 3D load builder failed', error);
      root.classList.add('no-webgl');
    }
    return builder;
  };

  // Only spin up a second WebGL context when the section is close to view.
  const io = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting) {
      ensure();
      io.disconnect();
    }
  }, { rootMargin: '400px' });
  io.observe(root);

  root.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-load]');
    if (!tab) return;
    const instance = ensure();
    instance?.setTier(tab.dataset.load);
  });

  root.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const tabs = Array.from(root.querySelectorAll('[data-load]'));
    const current = tabs.indexOf(document.activeElement);
    if (current === -1) return;
    event.preventDefault();
    const next = tabs[(current + (event.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    next.click();
  });
}

function boot() {
  bootHero();
  bootLoadBuilder();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
