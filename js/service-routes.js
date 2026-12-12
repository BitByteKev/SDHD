// A schematic service map, with the existing local pages as the destinations.
(() => {
  const map = document.querySelector('.county-map');
  if (!map) return;
  const routes = [
    [['Del Mar', 150, 174], ['Encinitas', 128, 130], ['Carlsbad', 103, 87], ['Oceanside', 82, 46]],
    [['Poway', 247, 166], ['Escondido', 228, 91]],
    [['La Mesa', 237, 245], ['El Cajon', 285, 226], ['Alpine', 361, 208]],
    [['Chula Vista', 221, 289], ['Imperial Beach', 205, 329]]
  ];
  const buttons = [...map.querySelectorAll('button')];
  const pages = [...document.querySelectorAll('#service-area .area-tags a')];
  const truck = map.querySelector('.route-truck');
  const link = map.querySelector('.route-link');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const origin = [188, 263];

  function svg(parent, name, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    parent.append(el);
    return el;
  }

  function stop(name, x, y, left) {
    const group = map.querySelector('.route-labels');
    svg(group, 'circle', {cx:x, cy:y, r:4});
    svg(group, 'text', {x:x + (left ? -9 : 9), y:y+5, 'text-anchor':left ? 'end' : 'start'}).textContent = name;
  }

  stop('San Diego', ...origin, true);
  const lines = routes.map((stops, index) => {
    const points = stops.map(([name, x, y]) => {
      stop(name, x, y, index === 0 || name === 'Alpine');
      return [x, y];
    });
    return svg(map.querySelector('.route-lines'), 'polyline', {points:[origin, ...points].join(' ')});
  });

  let frame;
  function select(index, animate) {
    const path = lines[index];
    const destination = routes[index].at(-1)[0];
    const page = pages.find(el => el.textContent === destination);
    link.href = page.href;
    link.textContent = destination + ' services →';
    buttons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(index === i));
      lines[i].classList.toggle('selected', index === i);
    });

    cancelAnimationFrame(frame);
    const distance = path.getTotalLength();
    const start = performance.now();
    function drive(now) {
      const t = motion.matches || !animate ? 1 : Math.min(1, Math.max(0, (now - start) / 950));
      const {x, y} = path.getPointAtLength(distance * t * t * (3 - 2 * t));
      truck.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + (index === 0 || index === 3 ? 1 : -1) + ' 1)');
      if (t < 1) frame = requestAnimationFrame(drive);
    }
    drive(start);
  }
  map.hidden = false;
  buttons.forEach((button, index) => button.addEventListener('click', () => select(index, true)));
  select(0, false);
})();
