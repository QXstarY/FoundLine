'use strict';

(() => {
  const section = document.querySelector('#results');
  const strip = section.querySelector('.scene-strip');
  const modes = section.querySelector('.result-modes');
  const pair = section.querySelector('.result-pair');
  const panels = [...pair.querySelectorAll('a')];
  const comparison = section.querySelector('.result-comparison');
  const status = section.querySelector('.results-status');
  const modal = document.querySelector('.result-viewer');
  const lightbox = modal.querySelector('.result-zoom');
  const zoom = modal.querySelector('.zoom-image');
  const picker = modal.querySelector('.stage-picker');
  const stages = [...picker.querySelectorAll('button')];
  const labels = Object.fromEntries(stages.map(button => [button.dataset.layer, button.textContent]));
  const views = {
    pair: ['optimized-planes', 'final-lines'],
    planes: ['prior-planes', 'optimized-planes'],
    lines: ['initial-lines', 'final-lines']
  };
  let scene = strip.querySelector('[aria-pressed=true]');
  let mode = 'pair';

  const path = layer => 'assets/results/' + scene.dataset.scene + '/' + layer + '.png';
  const description = layer => scene.dataset.source + ' — ' + labels[layer];

  // Native buttons support tab and enter. Arrows also navigate within a group.
  function selection(group, action) {
    const buttons = [...group.querySelectorAll('button')];
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => {
        buttons.forEach(other => other.setAttribute('aria-pressed', String(other === button)));
        action(button);
      });
      button.addEventListener('keydown', event => {
        const delta = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!delta) return;
        event.preventDefault();
        const next = buttons[(i + delta + buttons.length) % buttons.length];
        next.focus({ preventScroll: true });
        next.click();
      });
    });
  }

  function updateSplit(figure) {
    const slider = figure.querySelector('input');
    const [before, after] = views[mode];
    figure.style.setProperty('--split', slider.value + '%');
    slider.setAttribute('aria-valuetext', labels[before] + ' ' + slider.value + '%, ' +
      labels[after] + ' ' + (100 - slider.value) + '%');
  }

  function render() {
    const [left, right] = views[mode];
    pair.hidden = mode !== 'pair';
    comparison.hidden = !pair.hidden;
    if (!pair.hidden) {
      panels.forEach((panel, i) => {
        const layer = views.pair[i];
        panel.href = path(layer);
        const image = panel.querySelector('img');
        image.src = panel.href;
        image.alt = description(layer);
      });
    } else {
      // Both frames come from the same camera and have identical pixel bounds.
      const before = comparison.querySelector('.before');
      const after = comparison.querySelector('.after');
      const slider = comparison.querySelector('input');
      before.onload = () => {
        comparison.style.setProperty('--ratio', before.naturalWidth / before.naturalHeight);
      };
      before.src = path(left);
      after.src = path(right);
      before.alt = description(left);
      after.alt = description(right);
      comparison.querySelector('.before-label').textContent = labels[left];
      comparison.querySelector('.after-label').textContent = labels[right];
      slider.setAttribute('aria-label', 'Reveal ' + labels[left] + ' on the left and ' + labels[right] + ' on the right');
      slider.value = 50;
      updateSplit(comparison);
    }
    status.textContent = scene.dataset.source + ' — ' + labels[left] + ' and ' + labels[right];
  }

  strip.querySelectorAll('button').forEach(button => { button.title = button.dataset.source; });
  selection(strip, button => {
    if (scene === button) return;
    scene = button;
    strip.dispatchEvent(new CustomEvent('scenechange', { detail: scene.dataset.scene }));
    // Only scroll the thumbnail row, preserving the reader's vertical position.
    if (strip.scrollWidth > strip.clientWidth) {
      const bounds = button.getBoundingClientRect();
      const row = strip.getBoundingClientRect();
      strip.scrollLeft += bounds.left + bounds.width / 2 - row.left - row.width / 2;
    }
    if (!section.querySelector('#paper-figures').hidden) render();
  });
  section.addEventListener('showfigures', render);
  selection(modes, button => {
    if (mode === button.dataset.mode) return;
    const bottom = modes.getBoundingClientRect().bottom;
    mode = button.dataset.mode;
    render();
    // On phones the two panels stack. Keep the switch in reach as they reopen.
    const nextBottom = modes.getBoundingClientRect().bottom;
    if (nextBottom > window.innerHeight && nextBottom > bottom) {
      window.scrollBy(0, nextBottom - bottom);
    }
  });
  comparison.querySelector('input').addEventListener('input', () => updateSplit(comparison));

  function setZoom(enlarged) {
    zoom.setAttribute('aria-pressed', String(enlarged));
    zoom.setAttribute('aria-label', enlarged ? 'Fit image' : 'Zoom in');
  }

  function showLayer(layer) {
    setZoom(false);
    stages.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.layer === layer)));
    const image = zoom.querySelector('img');
    image.src = path(layer);
    image.alt = description(layer);
    lightbox.scrollTo(0, 0);
  }

  function openViewer(layer) {
    modal.querySelector('h2').textContent = scene.dataset.source;
    picker.hidden = zoom.hidden = !layer;
    if (layer) {
      showLayer(layer);
    } else {
      // Share the same slider and selection without collapsing the section behind it.
      comparison.parentElement.style.minHeight = comparison.offsetHeight + 'px';
      lightbox.append(comparison);
    }
    modal.showModal();
    playIfVisible();
  }

  panels.forEach((panel, i) => {
    panel.addEventListener('click', event => {
      if (!modal.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openViewer(views.pair[i]);
    });
  });
  selection(picker, button => showLayer(button.dataset.layer));
  zoom.addEventListener('click', event => {
    const image = zoom.querySelector('img');
    if (!image.naturalWidth) return;
    const bounds = image.getBoundingClientRect();
    const scale = Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight);
    const enlarge = zoom.getAttribute('aria-pressed') !== 'true';
    const x = event.detail ? .5 + (event.clientX - bounds.left - bounds.width / 2) / (scale * image.naturalWidth) : .5;
    const y = event.detail ? .5 + (event.clientY - bounds.top - bounds.height / 2) / (scale * image.naturalHeight) : .5;
    setZoom(enlarge);
    lightbox.scrollLeft = x * lightbox.scrollWidth - lightbox.clientWidth / 2;
    lightbox.scrollTop = y * lightbox.scrollHeight - lightbox.clientHeight / 2;
  });
  const expand = comparison.querySelector('.expand-comparison');
  expand.addEventListener('click', () => openViewer());
  modal.addEventListener('close', () => {
    if (!lightbox.contains(comparison)) return;
    pair.after(comparison);
    comparison.parentElement.style.minHeight = '';
    expand.focus({ preventScroll: true });
  });

  strip.hidden = modes.hidden = false;
  if (!modal.showModal) expand.hidden = true;
})();
