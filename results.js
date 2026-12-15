import { mapping, refinement, localization } from './benchmarks.js?v=2';

const section = document.querySelector('#quantitative-results');
const dialog = document.querySelector('.metrics-dialog');
const board = section.querySelector('.bench-board');
const note = section.querySelector('.bench-summary p');
const more = section.querySelector('.all-metrics');
const scene = section.querySelector('.sfm-setup select');
const narrow = matchMedia('(max-width: 750px)');
const smallTable = matchMedia('(max-width: 840px)');
const detectors = ['DeepLSD', 'LSD', 'ScaleLSD'];
const measures = ['Recall', 'Inliers', 'Support'];
const taskHashes = ['#quantitative-results', '#sfm-refinement', '#visual-localization'];
const names = {
  limap: 'LIMAP', increlm: 'IncreLM', clmap: 'CLMAP', hloc: 'HLoc', lip: 'LiP-Map',
  colmap: 'COLMAP', lipV: 'LiP-Map <span>(VGGT)</span>',
  oursM: 'FoundLine <span>(Metric3Dv2)</span>', oursV: 'FoundLine <span>(VGGT)</span>'
};
const priors = [['M', 'Metric3Dv2'], ['V', 'VGGT']];
const variants = {};
for (const n of [1, 4]) {
  for (const [key, prior] of priors) {
    const id = 'lip' + key + n;
    const label = 'LiP-Map <span>(' + prior + ')</span>';
    names[id] = label + ' <small>n<sub>v</sub> = ' + n + '</small>';
    variants[id] = '<div class="variant">' + label +
      ' <small title="Minimum supporting views">≥' + n + '</small></div>';
  }
}

let task = Math.max(0, taskHashes.indexOf(location.hash));
let detector = 0, dataset = 0, fullDataset = 0, measure = 0;

// Native buttons retain their keyboard behavior. Arrow keys also move within a group.
function group(el, labels, onSelect) {
  if (labels) {
    el.replaceChildren(...labels.map(label => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      return b;
    }));
  }
  const buttons = Array.from(el.children);
  buttons.forEach((b, i) => {
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-pressed') !== 'true') onSelect(i);
    });
    b.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const index = (buttons.length + i + (e.key === 'ArrowRight' ? 1 : -1)) % buttons.length;
      buttons[index].focus({ preventScroll: true });
      buttons[index].click();
    });
  });
  return index => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
}

function changeTask(i) {
  task = i;
  dataset = 0;
  showDatasets = datasetGroup();
  render();
}
const selectTask = group(section.querySelector('.bench-tasks'), null, i => {
  history.replaceState(history.state, '', taskHashes[i]);
  changeTask(i);
});
window.addEventListener('hashchange', () => {
  const i = taskHashes.indexOf(location.hash);
  if (i >= 0 && i !== task) changeTask(i);
});
scene.replaceChildren(...refinement.map(d => new Option(d.name)));
scene.addEventListener('change', render);
const selectDetector = group(section.querySelector('.bench-filters'), detectors, i => {
  const widths = Array.from(board.querySelectorAll('.bar-track i'), el => el.style.width);
  detector = i;
  render();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    board.querySelectorAll('.bar-track i').forEach((el, k) => {
      el.animate?.([{ width: widths[k] }, { width: el.style.width }], { duration: 230, easing: 'ease-out' });
    });
  }
});
function datasetGroup() {
  const datasets = task === 2 ? localization : mapping;
  return group(section.querySelector('.bench-datasets'), datasets.map(d => d.name), i => {
    dataset = i;
    render();
  });
}
let showDatasets = datasetGroup();

const arr = (label, down = false) => label + ' <span class="direction">' + (down ? '↓' : '↑') + '</span>';
const column = text => '<th scope="col">' + text + '</th>';
const row = (key, cells, label = names[key]) => '<tr class="' + key + '"><th scope="row">' + label + '</th>' + cells + '</tr>';
const value = (n, digits) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const lengthText = (data, n) => value(n, data === mapping[0] ? 1 : 0);
const scores = data => data[detectors[detector]];
const five = data => data.thresholds.indexOf(5);
const recall = (data, key) => scores(data)[key][0][five(data)];
const highlight = (text, best) => best ? '<strong>' + text + '</strong>' : text;

function barCell(width, text) {
  return '<td class="bar-cell"><div><span class="bar-track" aria-hidden="true"><i style="width:' +
    width + '%"></i></span><span>' + text + '</span></div></td>';
}

function recallCells(data, key) {
  const results = scores(data);
  const k = five(data);
  const length = results[key][0][k];
  const inliers = results[key][1][k];
  const all = Object.values(results);
  const max = Math.max(...all.map(m => m[0][k]));
  const maxInliers = Math.max(...all.map(m => m[1][k]));
  return barCell((100 * length / max).toFixed(3), highlight(lengthText(data, length), length === max)) +
    '<td class="rate">' + highlight(value(inliers, 1) + '%', inliers === maxInliers) + '</td>';
}

function mappingTable(data) {
  const rows = Object.keys(scores(data)).map(key => row(key, recallCells(data, key), variants[key])).join('');
  const headings = ['Method', arr('Recall (m)'), arr('Inliers')].map(column).join('');
  const caption = data.name + '<span class="visually-hidden"> with ' + detectors[detector] +
    ' at 5 mm. Recall bars are scaled separately for each dataset.</span>';
  const captionTag = narrow.matches ? '<caption class="visually-hidden">' : '<caption>';
  return '<table class="scores map">' + captionTag + caption + '</caption>' +
    '<colgroup><col class="method-col"><col><col class="rate-col"></colgroup>' +
    '<thead><tr>' + headings + '</tr></thead><tbody>' + rows + '</tbody></table>';
}

function gainTable(shown) {
  const headings = column('Prior') + shown.map(d => column(d.name)).join('');
  const rows = priors.map(([id, prior]) => {
    const key = 'ours' + id;
    const cells = shown.map(d => {
      const gain = 100 * (recall(d, key) / recall(d, 'clmap') - 1);
      return '<td>' + (gain > 0 ? '+' : '') + value(gain, 1) + '%</td>';
    }).join('');
    return row(key, cells, prior);
  }).join('');
  return '<div class="gain-panel"><table class="scores gains"><caption>FoundLine’s recall gain over CLMAP</caption>' +
    '<thead><tr>' + headings + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function poseCells(data, key, sfm) {
  const result = data.scores[key];
  if (!result) return '<td class="missing" colspan="3" aria-label="Not reported">—</td>';
  const reported = Object.values(data.scores).filter(Boolean);
  const digits = [1, sfm ? 3 : 2, 1];
  return result.map((n, i) => {
    const accuracy = i === 2;
    const best = (accuracy ? Math.max : Math.min)(...reported.map(values => values[i]));
    const text = highlight(value(n, digits[i]) + (accuracy ? '%' : ''), n === best);
    if (sfm && accuracy) return barCell(n, text);
    return (accuracy ? '<td class="rate">' : '<td>') + text + '</td>';
  }).join('');
}

function poseRows(shown, sfm) {
  const baseline = sfm ? 'colmap' : 'hloc';
  return Object.keys(shown[0].scores).map(key => {
    const label = (key === baseline ? '' : '+') + names[key];
    return row(key, shown.map(d => poseCells(d, key, sfm)).join(''), label);
  }).join('');
}

function table(style, description, datasets, titles, cols, rows) {
  const headers = datasets.map(name => '<th scope="colgroup" colspan="' + titles.length + '">' + name + '</th>').join('');
  board.innerHTML = '<table class="scores ' + style + '">' +
    '<caption class="visually-hidden">' + description + '</caption>' +
    '<colgroup><col class="method-col"></colgroup>' + ('<colgroup>' + cols + '</colgroup>').repeat(datasets.length) +
    '<thead><tr><th rowspan="2" scope="col">Method</th>' + headers + '</tr><tr>' +
    titles.map(column).join('').repeat(datasets.length) + '</tr></thead><tbody>' + rows + '</tbody></table>';
}

function renderMapping() {
  const shown = narrow.matches ? [mapping[dataset]] : mapping;
  // Only Hypersim includes LiP-Map. Use the space under the shorter table for gains.
  const columns = shown.map((d, i) => '<div>' + mappingTable(d) +
    (i === shown.length - 1 ? gainTable(shown) : '') + '</div>');
  board.innerHTML = '<div class="mapping-tables">' + columns.join('') + '</div>';
  note.innerHTML = 'Length recall and inlier percentage at <strong>5 mm</strong>.' +
    (shown.includes(mapping[0]) ? ' For LiP-Map, ≥1 and ≥4 indicate the minimum number of supporting views.' : '');
}

function renderRefinement() {
  const data = refinement[scene.selectedIndex];
  const titles = narrow.matches
    ? [arr('e<sub>t</sub> (mm)', true), arr('e<sub>r</sub> (°)', true), arr('Acc.')]
    : [arr('Translation (mm)', true), arr('Rotation (°)', true), arr('Pose accuracy')];
  table('pose sfm', 'Hypersim ' + data.name + '. Median relative translation and rotation errors and pose accuracy at 5 mm / 0.5°.',
    ['Hypersim'], titles, '<col><col><col class="acc-col">', poseRows([data], true));
  const base = data.scores.colmap[2], refined = data.scores.oursV[2];
  const accuracy = n => '<strong>' + value(n, 1) + '%</strong>';
  note.innerHTML = 'At 5 mm / 0.5°, ' + (base === refined
    ? 'COLMAP and COLMAP + FoundLine both achieve ' + accuracy(base) + ' pose accuracy.'
    : 'FoundLine raises COLMAP pose accuracy from ' + accuracy(base) + ' to ' + accuracy(refined) +
      ' (<strong>+' + value(refined - base, 1) + ' percentage points</strong>).');
}

function renderLocalization() {
  const shown = narrow.matches ? [localization[dataset]] : localization;
  table('pose', 'Median translation and rotation errors and localization accuracy at 5 cm / 5°.',
    shown.map(d => d.name), [arr('e<sub>t</sub> (cm)', true), arr('e<sub>r</sub> (°)', true), arr(narrow.matches ? 'Acc.' : 'Accuracy')],
    '<col><col><col class="acc-col">', poseRows(shown, false));
  note.innerHTML = 'Each “+” row adds line matches to HLoc. We report median errors and accuracy at <strong>5 cm / 5°</strong>.' +
    (shown.includes(localization[1]) ? ' A dash indicates an unreported result.' : '');
}

function render() {
  selectTask(task);
  selectDetector(detector);
  showDatasets(dataset);
  section.querySelector('.bench-detector').hidden = task !== 0;
  section.querySelector('.bench-datasets').hidden = task === 1;
  section.querySelector('.sfm-setup').hidden = task !== 1;
  section.querySelector('.loc-setup').hidden = task !== 2;
  more.hidden = task !== 0;
  [renderMapping, renderRefinement, renderLocalization][task]();
}

// Full table, including LiP-Map for Hypersim only. Phones show one metric group at a time.
const chooseSet = group(dialog.querySelector('.metrics-datasets'), mapping.map(d => d.name), i => {
  fullDataset = i;
  renderDetails();
});
const chooseDetector = group(dialog.querySelector('.bench-detector .bench-filters'), detectors, i => {
  detector = i;
  renderDetails();
});
const chooseMeasure = group(dialog.querySelector('.metrics-choices'), measures, i => {
  measure = i;
  renderDetails();
});
function renderDetails() {
  chooseSet(fullDataset);
  chooseDetector(detector);
  chooseMeasure(measure);
  const data = mapping[fullDataset];
  const groups = smallTable.matches ? [measure] : [0, 1, 2];
  const labels = ['Length recall (m) ↑', 'Inliers (%) ↑', 'Mean support'];
  const headings = groups.map(j => '<th scope="colgroup" colspan="' + (j === 2 ? 2 : 3) + '">' + labels[j] + '</th>').join('');
  const columns = groups.map(j => (j === 2 ? ['Images', '2D lines'] : data.thresholds.map(t => t + ' mm')).map(column).join('')).join('');
  const all = Object.values(scores(data));
  const rows = Object.entries(scores(data)).map(([key, metrics]) => row(key, groups.map(j =>
    metrics[j].map((n, k) => {
      const text = j === 0 ? lengthText(data, n) : value(n, 1);
      const best = Math.max(...all.map(m => m[j][k]));
      return '<td>' + highlight(text, n === best) + '</td>';
    }).join('')
  ).join(''))).join('');
  dialog.querySelector('.metrics-table').innerHTML =
    '<table class="scores full"><caption class="visually-hidden">' + data.name + ' with ' + detectors[detector] +
    '</caption><colgroup><col class="method-col"></colgroup>' +
    groups.map(j => '<colgroup span="' + (j === 2 ? 2 : 3) + '"></colgroup>').join('') +
    '<thead><tr><th scope="col" rowspan="2">Method</th>' + headings + '</tr><tr>' + columns +
    '</tr></thead><tbody>' + rows + '</tbody></table>';
  dialog.querySelector('.metrics-note').innerHTML = 'Mean support counts images and 2D segments per 3D line track. ' +
    (fullDataset ? 'LiP-Map has no reported results on this benchmark.' :
      'For LiP-Map, <i>n</i><sub>v</sub> denotes the minimum number of supporting views.');
}
more.addEventListener('click', () => {
  fullDataset = narrow.matches ? dataset : 0;
  measure = 0;
  renderDetails();
  dialog.showModal();
  dialog.scrollTop = 0;
  playIfVisible();
});
dialog.addEventListener('close', () => {
  dataset = fullDataset;
  render();
});
narrow.addEventListener('change', render);
smallTable.addEventListener('change', () => { if (dialog.open) renderDetails(); });
render();
section.querySelector('.bench-controls').hidden = false;
