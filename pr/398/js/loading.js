// Each segment covers a group of jobs. Elapsed time never advances a segment.
const steps = ['loadFiles', 'loadGraphics', 'loadWeather', 'loadFrame'];

function loadingPanel(hero) {
  const box = hero.querySelector('.loading');
  const line = box.querySelector('.line');
  const segments = [...line.children];
  const status = box.querySelector('p');
  const count = box.querySelector('.count');
  const wait = box.querySelector('.wait');
  const elapsed = box.querySelector('.elapsed');
  const note = box.querySelector('.start-note');
  let position, timer, closed;

  const update = (key, fraction, numbers = '') => {
    const step = steps.indexOf(key);
    // Another exposure probe can repeat an earlier pass. A late file may
    // also arrive after a sibling has failed.
    if (closed || step + fraction < position) return;
    position = step + fraction;
    if (status.dataset.t !== key) {
      status.dataset.t = key;
      status.textContent = TEXT[LANG][key];
      segments.forEach((el, i) => {
        el.classList.toggle('complete', i < step);
        el.classList.toggle('current', i === step);
      });
    }
    if (count.textContent !== numbers) count.textContent = numbers;
    segments[step].style.setProperty('--done', fraction);
    line.setAttribute('aria-valuenow', position.toFixed(2));
    line.setAttribute('aria-valuetext', [step + 1 + ' / ' + steps.length, TEXT[LANG][key], numbers].filter(Boolean).join(' · '));
  };
  const stop = () => {
    clearInterval(timer);
    closed = true;
  };
  const start = (message = '', initial = false) => {
    stop();
    closed = false;
    position = 0;
    wait.hidden = true;
    elapsed.textContent = '';
    note.hidden = !message;
    if (message) {
      note.dataset.t = message;
      note.textContent = TEXT[LANG][message];
    }
    for (const el of segments) el.style.removeProperty('--done');
    update(initial ? 'loadFiles' : 'loadGraphics', 0);
    const since = initial ? 0 : performance.now();
    timer = setInterval(() => {
      const s = Math.floor((performance.now() - since) / 1000);
      if (s < 6) return;
      elapsed.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
      wait.hidden = false;
    }, 1000);
  };
  start('', true);
  return { start, update, stop, files: (n, total) => update('loadFiles', n / total, n + ' / ' + total) };
}

// Tell the user why the first picture shows sea even over land. Once
// the initial map has settled, routine tile changes in flight stay quiet.
function mapNotice(el) {
  let initial = true, last;
  return (status, failed) => {
    const key = failed ? 'landUnavailable' : status === 'failed' ? 'landPartial'
      : initial && status === 'loading' ? 'landLoading' : '';
    if (status !== 'loading') initial = false;
    if (key === last) return;
    last = key;
    if (!key) {
      el.hidden = true;
      return;
    }
    if (el.dataset.t !== key) {
      el.dataset.t = key;
      el.textContent = TEXT[LANG][key];
    }
    el.hidden = false;
  };
}

export { loadingPanel, mapNotice };
