// The scene follows the document scroll position so wheel, swipe and keyboard
// input all produce the same load, including when scrolling back up.
(() => {
  const scene = document.querySelector('.pickup-scene');
  if (!scene) return;

  const art = scene.querySelector('.pickup-art');
  const items = Array.from(art.querySelectorAll('.pickup-item'));
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = value => Math.max(0, Math.min(1, value));
  let start = 0;
  let distance = 1;
  let frame = 0;
  let previous = -1;

  function draw() {
    frame = 0;
    const progress = motion.matches ? 1 : clamp((window.scrollY - start) / distance);
    if (progress === previous) return;
    previous = progress;
    scene.style.setProperty('--load', progress);

    // Stagger overlapping arcs and finish with every item behind the bed wall.
    const stagger = 0.17;
    const flight = 1 - stagger * (items.length - 1);
    items.forEach((item, index) => {
      const t = clamp((progress - index * stagger) / flight);
      const eased = t * t * (3 - 2 * t);
      item.style.setProperty('--remaining', 1 - eased);
      item.style.setProperty('--lift', (Math.sin(Math.PI * t) * 28) + '%');
    });
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function measure() {
    const { top, height } = art.getBoundingClientRect();
    const pageTop = top + window.scrollY;
    // On phones the scene follows the copy. Start when the pile comes into
    // view, and land the last item while the bed is still below the navbar.
    start = Math.max(0, pageTop + height * 0.85 - window.innerHeight * 0.92);
    const end = pageTop + height * 0.35 - Math.max(112, window.innerHeight * 0.18);
    distance = Math.max(1, end - start);
    schedule();
  }

  function setMotion() {
    scene.classList.toggle('is-animating', !motion.matches);
    window.removeEventListener('scroll', schedule);
    if (!motion.matches) window.addEventListener('scroll', schedule, { passive: true });
    measure();
  }

  motion.addEventListener('change', setMotion);
  window.addEventListener('resize', measure);
  window.addEventListener('pageshow', measure);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(scene.closest('.hero-layout'));
  setMotion();
})();
