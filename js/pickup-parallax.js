// Both pickups share the same photographed cargo and its flight into the bed.
(() => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = value => Math.max(0, Math.min(1, value));

  function placeItem(item, t) {
    const eased = t * t * (3 - 2 * t);
    item.style.setProperty('--remaining', 1 - eased);
    item.style.setProperty('--lift', (Math.sin(Math.PI * t) * 28) + '%');
  }

  function setupHero(scene, art) {
    const items = Array.from(art.querySelectorAll('.pickup-item'));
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
        placeItem(item, t);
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
  }

  function setupPricing(builder, heroArt) {
    // Start with the exact hero composition, then add the upper layer and tarp
    // behind the truck photo so the side of the bed hides the cargo bases.
    const art = heroArt.cloneNode(true);
    const half = Array.from(art.querySelectorAll('.pickup-item'));
    const truck = art.querySelector('.pickup-truck');
    truck.removeAttribute('fetchpriority');
    truck.before(builder.querySelector('.load-extras').content);
    const full = Array.from(art.querySelectorAll('.pickup-item'));
    const loads = { single: half.slice(0, 1), half, full };
    const cover = art.querySelector('.load-cover');
    builder.querySelector('.load-stage').replaceChildren(art);

    const buttons = Array.from(builder.querySelectorAll('[data-load]'));
    const price = builder.querySelector('[data-load-price]');
    const note = builder.querySelector('[data-load-note]');
    let selected = buttons.find(button => button.getAttribute('aria-pressed') === 'true');
    let frame = 0;

    function show(button, animate) {
      cancelAnimationFrame(frame);
      selected = button;
      const pieces = loads[button.dataset.load];
      const covered = pieces === full;
      buttons.forEach(choice => {
        choice.classList.toggle('is-active', choice === button);
        choice.setAttribute('aria-pressed', String(choice === button));
      });
      price.textContent = button.dataset.price;
      note.textContent = button.dataset.note;
      full.forEach(item => { item.hidden = !pieces.includes(item); });
      cover.hidden = !covered;

      const flight = 650;
      const stagger = 220;
      const landed = flight + stagger * (pieces.length - 1);
      const coverStart = landed + 350;
      const coverTime = 380;
      const duration = covered ? coverStart + coverTime : landed;
      const start = performance.now();

      function render(elapsed) {
        pieces.forEach((piece, index) => {
          placeItem(piece, clamp((elapsed - index * stagger) / flight));
        });
        if (covered) cover.style.setProperty('--cover', clamp((elapsed - coverStart) / coverTime));
      }

      function tick(now) {
        const elapsed = now - start;
        render(elapsed);
        if (elapsed < duration) frame = requestAnimationFrame(tick);
      }

      if (animate && !motion.matches) {
        render(0);
        frame = requestAnimationFrame(tick);
      } else {
        render(duration);
      }
    }

    buttons.forEach((button, index) => {
      button.addEventListener('click', () => show(button, true));
      button.addEventListener('keydown', event => {
        const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
        if (!direction) return;
        event.preventDefault();
        const next = buttons[(index + direction + buttons.length) % buttons.length];
        next.focus();
        next.click();
      });
    });
    motion.addEventListener('change', () => show(selected, false));
    show(selected, false);
  }

  const scene = document.querySelector('.pickup-hero .pickup-scene');
  if (!scene) return;
  const art = scene.querySelector('.pickup-art');
  const builder = document.getElementById('loadBuilder');
  if (builder) setupPricing(builder, art);
  setupHero(scene, art);
})();
