'use strict';

const movie = document.querySelector('#movie');
const controls = document.querySelector('.controls');
const motion = document.querySelector('#motion');
const steps = [...document.querySelectorAll('.steps button')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 760px)');
const affiliations = document.querySelector('.affiliations');

function layout() {
  affiliations.open = !narrow.matches;
}
narrow.addEventListener('change', layout);
layout();

let paused = reduced.matches;
let inView = true;
let stageIndex = 0;

// The banner is one silent H.264 track, split at keyframes without re-encoding.
// Use native HLS where available. Otherwise stream the same local fMP4 parts.
async function loadBanner() {
  const playlist = new URL(movie.dataset.playlist, document.baseURI);
  if (movie.canPlayType('application/vnd.apple.mpegurl')) {
    movie.src = playlist.href;
    return;
  }

  const request = async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Banner request failed (' + response.status + ')');
    return response;
  };
  const manifest = await (await request(playlist)).text();
  const init = manifest.match(/#EXT-X-MAP:URI="([^"]+)"/)[1];
  const parts = [init, ...manifest.trim().split(/\r?\n/).filter(line => line && !line.startsWith('#'))];
  const read = async part => (await request(new URL(part, playlist))).arrayBuffer();
  const codec = 'video/mp4; codecs="avc1.640032"';
  if (!window.MediaSource?.isTypeSupported(codec)) {
    const data = await Promise.all(parts.map(read));
    movie.src = URL.createObjectURL(new Blob(data, { type: 'video/mp4' }));
    return;
  }

  const stream = new MediaSource();
  const ready = new Promise(resolve => stream.addEventListener('sourceopen', resolve, { once: true }));
  movie.src = URL.createObjectURL(stream);
  await ready;
  const buffer = stream.addSourceBuffer(codec);
  stream.duration = 17;
  for (const part of parts) {
    const bytes = await read(part);
    if (stream.readyState !== 'open') return;
    await new Promise((resolve, reject) => {
      buffer.addEventListener('updateend', resolve, { once: true });
      buffer.addEventListener('error', reject, { once: true });
      buffer.appendBuffer(bytes);
    });
  }
  if (stream.readyState === 'open') stream.endOfStream();
}

function setPlayButton() {
  motion.classList.toggle('playing', !movie.paused);
  motion.title = movie.paused ? 'Play animation' : 'Pause animation';
  motion.setAttribute('aria-label', motion.title);
}

function playIfVisible() {
  if (!movie.hasAttribute('src')) return;
  if (paused || !inView || document.hidden || document.querySelector('dialog[open]')) {
    movie.pause();
  } else if (movie.paused) {
    movie.play().catch(setPlayButton);
  }
}

// The final transition returns to the first stage 0.4 s before the loop ends.
function syncStage() {
  const current = movie.currentTime >= 16.61666 ? 0 : movie.currentTime;
  const next = steps.reduce((last, step, i) => current >= Number(step.dataset.start) ? i : last, 0);
  if (next === stageIndex) return;
  steps[stageIndex].setAttribute('aria-pressed', 'false');
  steps[next].setAttribute('aria-pressed', 'true');
  document.querySelector('#number').textContent = String(next + 1).padStart(2, '0');
  document.querySelector('#stage').textContent = steps[next].getAttribute('aria-label');
  stageIndex = next;
}

steps.forEach(step => {
  step.addEventListener('click', () => {
    paused = true;
    movie.pause();
    movie.currentTime = Number(step.dataset.seek);
    syncStage();
  });
});
motion.addEventListener('click', () => {
  paused = !movie.paused;
  playIfVisible();
});
movie.addEventListener('timeupdate', syncStage);
movie.addEventListener('seeked', syncStage);
movie.addEventListener('play', setPlayButton);
movie.addEventListener('pause', setPlayButton);
movie.addEventListener('error', () => { controls.hidden = true; });
document.addEventListener('visibilitychange', playIfVisible);
reduced.addEventListener('change', () => {
  paused = reduced.matches;
  playIfVisible();
});
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    playIfVisible();
  }).observe(movie);
}
movie.addEventListener('loadedmetadata', () => {
  controls.hidden = false;
  playIfVisible();
});
loadBanner().catch(error => {
  controls.hidden = true;
  movie.removeAttribute('src');
  movie.load();
  console.error(error);
});
setPlayButton();

// Native anchors handle the abstract. The citation link opens a shareable dialog.
const dialogs = [...document.querySelectorAll('dialog')];
function showResource() {
  const target = dialogs.find(dialog => '#' + dialog.id === location.hash);
  for (const dialog of dialogs) {
    if (dialog.open && dialog !== target) dialog.close();
  }
  if (target && !target.open) {
    target.showModal();
    target.scrollTop = 0;
  }
  playIfVisible();
}
for (const dialog of dialogs) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (location.hash === '#' + dialog.id) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    playIfVisible();
  });
}
window.addEventListener('hashchange', showResource);
showResource();

const copy = document.querySelector('#copy');
let resetCopy;
copy.addEventListener('click', async () => {
  const citation = document.querySelector('#bibtex code');
  try {
    await navigator.clipboard.writeText(citation.textContent);
    copy.textContent = 'Copied';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(citation);
    copy.textContent = 'Text selected · copy manually';
  }
  clearTimeout(resetCopy);
  resetCopy = setTimeout(() => { copy.textContent = 'Copy BibTeX'; }, 2200);
});
