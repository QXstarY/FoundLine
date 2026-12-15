import { mapping, localization } from './benchmarks.js?v=1';

const section = document.querySelector('#quantitative-results');
const dialog = document.querySelector('.metrics-dialog');
const board = section.querySelector('.bench-board');
const note = section.querySelector('.bench-summary p');
const more = section.querySelector('.all-metrics');
const narrow = matchMedia('(max-width: 750px)');
const smallTable = matchMedia('(max-width: 840px)');
const detectors = ['DeepLSD', 'LSD', 'ScaleLSD'];
const measures = ['Recall', 'Inliers', 'Support'];
const mainMethods = ['limap', 'increlm', 'clmap', 'oursM', 'oursV'];
const names = {
  limap: 'LIMAP', increlm: 'IncreLM', clmap: 'CLMAP', hloc: 'HLoc', lip: 'LiP-Map',
  oursM: 'FoundLine <span>(Metric3Dv2)</span>', oursV: 'FoundLine <span>(VGGT)</span>'
};
for (const n of [1, 4]) {
  for (const [key, prior] of [['M', 'Metric3Dv2'], ['V', 'VGGT']]) {
    names['lip' + key + n] = 'LiP-Map <span>(' + prior + ')</span> <small>n<sub>v</sub> = ' + n + '</small>';
  }
}

let task = 0, detector = 0, dataset = 0, fullDataset = 0, measure = 0;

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

const selectTask = group(section.querySelector('.bench-tasks'), null, i => {
  task = i;
  dataset = 0;
  showDatasets = datasetGroup();
  render();
});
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
  return group(section.querySelector('.bench-datasets'), (task ? localization : mapping).map(d => d.name), i => {
    dataset = i;
    render();
  });
}
let showDatasets = datasetGroup();

const arr = (label, down = false) => label + ' <span class="direction">' + (down ? '↓' : '↑') + '</span>';
const column = text => '<th scope="col">' + text + '</th>';
const row = (key, cells) => '<tr class="' + key + '"><th scope="row">' + names[key] + '</th>' + cells + '</tr>';
const value = (n, digits) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const lengthText = (data, n) => value(n, data === mapping[0] ? 1 : 0);
const scores = data => data[detectors[detector]];
const five = data => data.thresholds.indexOf(5);
const recall = (data, key) => scores(data)[key][0][five(data)];
const gain = data => value((recall(data, 'oursV') / recall(data, 'clmap') - 1) * 100, 1) + '%';
const highlight = (text, best) => best ? '<strong>' + text + '</strong>' : text;

function recallCells(data, key) {
  const length = recall(data, key);
  const inliers = scores(data)[key][1][five(data)];
  // The scales have a true zero. Raw values are printed for cross-dataset comparisons.
  const max = Math.max(...mainMethods.map(id => recall(data, id)));
  const maxInliers = Math.max(...mainMethods.map(id => scores(data)[id][1][five(data)]));
  const width = (100 * length / max).toFixed(3);
  return '<td class="length"><div><span class="bar-track" aria-hidden="true"><i style="width:' +
    width + '%"></i></span><span>' + highlight(lengthText(data, length), length === max) + '</span></div></td>' +
    '<td class="rate">' + highlight(value(inliers, 1) + '%', inliers === maxInliers) + '</td>';
}

function poseCells(data, key) {
  const result = data.scores[key];
  if (!result) return '<td class="missing" colspan="3" aria-label="Not reported">—</td>';
  const reported = Object.values(data.scores).filter(Boolean);
  return result.map((n, i) => {
    const accuracy = i === 2;
    const best = (accuracy ? Math.max : Math.min)(...reported.map(values => values[i]));
    const text = value(n, i === 1 ? 2 : 1) + (accuracy ? '%' : '');
    return (accuracy ? '<td class="rate">' : '<td>') + highlight(text, n === best) + '</td>';
  }).join('');
}

function render() {
  const pose = task === 1;
  const sets = pose ? localization : mapping;
  const shown = narrow.matches ? [sets[dataset]] : sets;
  const methods = pose ? Object.keys(localization[0].scores) : mainMethods;
  const titles = pose
    ? [arr('e<sub>t</sub> (cm)', true), arr('e<sub>r</sub> (°)', true), arr(narrow.matches ? 'Acc.' : 'Accuracy')]
    : [arr('Length recall (m)'), arr('Inliers')];
  const description = pose ? 'Median translation and rotation errors and localization accuracy at 5 cm and 5°'
    : detectors[detector] + ' line mapping at 5 mm. Bars show length recall within each dataset.';
  selectTask(task);
  selectDetector(detector);
  showDatasets(dataset);
  section.querySelector('.bench-detector').hidden = pose;
  section.querySelector('.loc-setup').hidden = !pose;
  more.hidden = pose;
  const headers = shown.map(d => '<th scope="colgroup" colspan="' + titles.length + '">' + d.name + '</th>').join('');
  const cols = pose ? '<col><col><col class="acc-col">' : '<col><col class="rate-col">';
  const cells = pose ? poseCells : recallCells;
  board.innerHTML = '<table class="scores ' + (pose ? 'pose' : 'map') + '">' +
    '<caption class="visually-hidden">' + description + '</caption>' +
    '<colgroup><col class="method-col"></colgroup>' + ('<colgroup>' + cols + '</colgroup>').repeat(shown.length) +
    '<thead><tr><th rowspan="2" scope="col">Method</th>' + headers + '</tr><tr>' +
    titles.map(column).join('').repeat(shown.length) + '</tr></thead><tbody>' +
    methods.map(key => row(key, shown.map(d => cells(d, key)).join(''))).join('') +
    '</tbody></table>';
  if (pose) {
    note.innerHTML = 'Median translation and rotation errors are shown alongside accuracy at <strong>5 cm / 5°</strong>. A dash indicates an unreported result.';
  } else {
    const stats = shown.map(d => '<strong>' + gain(d) + '</strong> on ' + d.name).join(' and ');
    note.innerHTML = 'At 5 mm, FoundLine (VGGT) improves length recall over CLMAP by ' + stats + '.';
  }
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
