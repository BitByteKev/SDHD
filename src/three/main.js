import { LoadBuilder } from './load-builder.js';
import { getQuality, webglAvailable } from './util.js';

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

  // Only start the pricing renderer when the section is close to view.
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

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootLoadBuilder, { once: true });
} else {
  bootLoadBuilder();
}
