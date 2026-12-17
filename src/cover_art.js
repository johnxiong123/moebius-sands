const byId = id => document.getElementById(id);
const degree = Math.PI / 180;
const span = 75 * degree;
const directions = ['N','NE','E','SE','S','SW','W','NW'];
const symbols = {
  oasis: 'M10 1Q-3 18 10 19Q23 18 10 1ZM6 12Q6 15 10 16',
  sanctuary: 'M10 1L13 7L19 10L13 13L10 19L7 13L1 10L7 7ZM10 6V14M6 10H14',
  sundial: 'M18 10A8 8 0 1 1 2 10A8 8 0 1 1 18 10ZM5 13L10 4V13H15Z',
  leviathan: 'M2 17Q1 4 10 3Q19 4 18 17M6 17Q5 8 10 7Q15 8 14 17M10 1V13',
  cloudGate: 'M2 18V9A8 8 0 0 1 18 9V18H14V9A4 4 0 0 0 6 9V18Z',
  skiff: 'M1 14H19L15 18H5ZM10 1V12H3ZM12 5L17 12H12Z',
  tower: 'M10 1L17 10L10 19L3 10Z',
};
const wonders = ['oasis','sanctuary','sundial','leviathan','cloudGate'];

export function createCompassUI() {
  const bar = byId('compass-bar');
  const track = byId('bearings');
  const label = byId('bearing-label');
  track.replaceChildren();
  function mark(kind, text, icon) {
    const el = document.createElement('span');
    el.className = kind;
    if (icon) el.innerHTML = '<svg viewBox="0 0 20 20"><path d="' + symbols[icon] + '"/></svg>';
    else el.textContent = text;
    track.append(el);
    return el;
  }
  const ticks = Array.from({length:72}, () => mark('tick', ''));
  const cards = directions.map(d => mark(d === 'N' ? 'north' : '', d));
  const diamonds = Array.from({length:5}, () => mark('pip', '', 'tower'));
  const icons = wonders.map(key => mark('pip', '', key));
  const boat = mark('pip', '', 'skiff');
  // Cache subpixel translations so turning never allocates nodes or transform strings.
  const offsets = Array.from({length:4001}, (_, i) => 'translateX(' + (i/40-50) + '%)');
  let yaw, origin, closest, target, distance, lastName, lastDistance;
  function place(el, angle) {
    const delta = Math.atan2(Math.sin(angle-yaw), Math.cos(angle-yaw));
    const outside = Math.abs(delta) > span;
    if (el.hidden !== outside) el.hidden = outside;
    if (!outside) el.style.transform = offsets[Math.round(2000 + delta/span*2000)];
    return Math.abs(delta);
  }
  function point(el, item, name) {
    if (!item) { if (!el.hidden) el.hidden = true; return; }
    const pos = item.position ?? item.pos ?? item.spec ?? item;
    const dx = (pos.x ?? pos[0]) - origin.x;
    const dz = (pos.z ?? pos[2]) - origin.z;
    const error = place(el, Math.atan2(dx,-dz));
    if (error < closest) {
      closest = error;
      target = name;
      distance = Math.round(Math.hypot(dx,dz));
    }
  }
  function update(cameraYaw, playerPos, towers, landmarks, parkedSkiffPos) {
    yaw = cameraYaw;
    origin = playerPos;
    closest = 10*degree;
    target = '';
    for (let i=0; i<72; i++) place(ticks[i], i*5*degree);
    for (let i=0; i<8; i++) place(cards[i], i*45*degree);
    for (let i=0; i<5; i++) {
      const tower = towers?.[i];
      diamonds[i].classList.toggle('lit', !!tower?.awakened);
      point(diamonds[i], tower, tower?.spec?.name ?? tower?.name ?? '风铃塔');
      const landmark = landmarks?.[wonders[i]] ?? landmarks?.[i];
      point(icons[i], landmark, landmark?.name ?? '地标');
    }
    point(boat, parkedSkiffPos, '风帆艇');
    if (target !== lastName || distance !== lastDistance) {
      label.hidden = !target;
      label.textContent = target ? target + ' · ' + distance + ' m' : '';
      lastName = target;
      lastDistance = distance;
    }
  }
  bar.hidden = false;
  return { update, setVisible(v) { bar.hidden = !v; } };
}

export function createDialogueUI({onAdvance, onClose} = {}) {
  const card = byId('npc-dialogue');
  const line = card.querySelector('p');
  const hide = () => { card.hidden = true; };
  const isOpen = () => !card.hidden;
  function close() { hide(); onClose?.(); }
  card.onclick = event => event.target.closest('#end-talk') ? close() : onAdvance?.();
  window.addEventListener('keydown', event => {
    if (!isOpen() || document.body.dataset.mode !== 'play') return;
    if (event.code !== 'KeyE' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) event.key === 'Escape' ? close() : onAdvance?.();
  }, true);
  // Dialogue index is zero-based.
  function show({name, subtitle='', text, index=0, total=1}) {
    card.querySelector('h2').textContent = name;
    card.querySelector('i').textContent = subtitle;
    line.textContent = text;
    byId('pages').textContent = '●'.padStart(index+1,'○').padEnd(total,'○') + '  ' + (index+1) + ' / ' + total;
    card.hidden = false;
    line.scrollTop = 0;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      line.animate([{opacity:0},{opacity:1}], {duration:280});
  }
  return {show, hide, isOpen};
}

export function createActionPromptUI() {
  const prompt = byId('action-prompt');
  const key = prompt.querySelector('kbd');
  const message = prompt.querySelector('span');
  const chip = byId('mode-chip');
  return {
    setPrompt(keyLabel, text) {
      if (key.textContent !== keyLabel) key.textContent = keyLabel;
      if (message.textContent !== text) message.textContent = text;
      if (prompt.hidden) prompt.hidden = false;
    },
    clear() { if (!prompt.hidden) prompt.hidden = true; },
    setModeChip(mode) {
      const text = mode === 'foot' ? '徒步漫游 · F 登艇 · G 召回' : '风帆滑翔 · F 下船';
      if (chip.textContent !== text) chip.textContent = text;
    }
  };
}
