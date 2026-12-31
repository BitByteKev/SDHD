// Both pickups share the same photographed cargo and its flight into the bed.
(() => {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = value => Math.max(0, Math.min(1, value));

  function placeItem(item, t) {
    const eased = t * t * (3 - 2 * t);
    item.style.setProperty('--remaining', 1 - eased);
    item.style.setProperty('--lift', (Math.sin(Math.PI * t) * 28) + '%');
  }

  // The suspension acts on the body and its cargo, leaving the tires on the road.
  function addSuspension(art) {
    const rig = art.querySelector('.pickup-rig');
    const chassis = document.createElement('div');
    chassis.className = 'pickup-chassis';
    chassis.append(...rig.children);
    rig.append(chassis);
    for (const side of ['front', 'rear']) {
      const wheel = document.createElement('div');
      wheel.className = 'pickup-wheel ' + side + '-wheel';
      rig.append(wheel);
    }
  }

  function loadCargo(art, pieces, progress) {
    let dip = 0;
    pieces.forEach((piece, index) => {
      const time = progress(index);
      placeItem(piece, clamp(time));
      // A little compression, rebound and a small persistent squat per item.
      const impact = Math.max(0, time - .92);
      dip += clamp((time - .9) * 10) * .055 + .68 * Math.sin(impact * 16) * Math.exp(-impact * 6);
    });
    art.style.setProperty('--dip', dip.toFixed(3) + 'deg');
  }

  function setupHero(scene, art) {
    const story = scene.closest('.haul-story');
    const stage = story.querySelector('.haul-stage');
    const items = Array.from(art.querySelectorAll('.pickup-item'));
    const cue = story.querySelector('.pickup-cue');
    const result = story.querySelector('.cleanup');
    const range = result.querySelector('input');
    const frame = result.querySelector('.compare-frame');
    const landscape = scene.querySelector('.pickup-landscape');
    let start = 0, distance = 1, animation = 0, previous = -1;
    let manual = false;
    const smooth = t => t * t * (3 - 2 * t);
    const interval = (t, from, to) => clamp((t - from) / (to - from));
    const set = (name, value) => story.style.setProperty('--' + name, value.toFixed(4));

    function compare(value) {
      range.value = Math.round(value);
      frame.style.setProperty('--pos', range.value + '%');
    }
    range.addEventListener('pointerdown', () => { manual = true; });
    range.addEventListener('input', () => { manual = true; compare(range.value); });

    function draw() {
      animation = 0;
      const still = motion.matches;
      const t = still ? 0 : clamp((window.scrollY - start) / distance);
      if (t === previous) return;
      previous = t;
      const loaded = still ? 1 : interval(t, 0, .5);
      // Keep the background and the truck on different depth planes.
      const drive = interval(t, .54, .81) ** 2;
      const reveal = still ? 1 : smooth(interval(t, .65, .84));
      set('load', loaded);
      set('drive', drive);
      set('lights', smooth(interval(t, .46, .55)));
      set('tracks', .75 * interval(t, .55, .66) * (1 - interval(t, .69, .81)));
      set('reveal', reveal);
      landscape.style.opacity = 1 - smooth(interval(t, .685, .8));
      art.style.setProperty('--spin', (loaded * 6 - drive * 110) * 360 / (Math.PI * 12.8) + 'deg');
      loadCargo(art, items, i => still ? 4 : (t - i * .085) / .235);
      if (result.inert !== (reveal < .99)) result.inert = reveal < .99;
      if (!manual) compare(still ? 52 : 78 - 48 * smooth(interval(t, .82, 1)));
      const label = t < .48 ? 'Scroll to load the truck' : t < .84 ? 'See the cleanup' : 'See pickup steps';
      if (cue.lastElementChild.textContent !== label) cue.lastElementChild.textContent = label;
    }

    function schedule() {
      if (!animation) animation = requestAnimationFrame(draw);
    }

    function measure() {
      // Short screens scroll through all the copy before the scene sticks.
      const offset = Math.min(0, window.innerHeight - stage.offsetHeight);
      story.style.setProperty('--pin-top', offset + 'px');
      start = story.getBoundingClientRect().top + window.scrollY - offset;
      distance = Math.max(1, story.offsetHeight - stage.offsetHeight);
      previous = -1;
      schedule();
    }
    function setMotion() {
      story.classList.toggle('driving', !motion.matches);
      cue.hidden = motion.matches;
      window.removeEventListener('scroll', schedule);
      if (!motion.matches) window.addEventListener('scroll', schedule, { passive: true });
      measure();
    }

    cue.addEventListener('click', () => {
      if (previous >= .84) {
        document.getElementById('how-it-works').scrollIntoView();
      } else {
        window.scrollTo({ top: start + distance, behavior: 'smooth' });
      }
    });
    motion.addEventListener('change', setMotion);
    window.addEventListener('resize', measure);
    window.addEventListener('pageshow', measure);
    if ('ResizeObserver' in window) new ResizeObserver(measure).observe(stage);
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
    addSuspension(art);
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
      const duration = covered ? coverStart + coverTime : landed + 520;
      const start = performance.now();

      function render(elapsed) {
        loadCargo(art, pieces, index => (elapsed - index * stagger) / flight);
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

  const scene = document.querySelector('.haul-story .pickup-scene');
  if (!scene) return;
  const art = scene.querySelector('.pickup-art');
  const builder = document.getElementById('loadBuilder');
  if (builder) setupPricing(builder, art);
  addSuspension(art);
  setupHero(scene, art);
  const arrival = document.querySelector('.arrival');
  if (arrival && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      arrival.classList.add('parked');
      observer.disconnect();
    });
    observer.observe(arrival);
  }
})();
