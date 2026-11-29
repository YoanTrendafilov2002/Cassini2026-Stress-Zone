const KINDS = {
  archive: { heading: 'Tagus replay time', step: 3600, unit: 'h', stepLabel: 'replay hour', description: 'replay' },
  scenario: { heading: 'Tagus scenario hour', step: 1, unit: 'h', stepLabel: 'scenario hour', description: 'scenario' },
  story: { heading: 'Sentinel-1 acquisition', step: 1, unit: 'scene', stepLabel: 'radar scene', description: 'radar scenes' },
};

export function mountTagusNativeTimeline(host, { onInput, onPlay } = {}) {
  host.innerHTML = `<div class="tlh">
    <div class="seg" role="group" aria-label="Tagus timeline controls">
      <button type="button" id="tagus-native-previous">−1 h</button>
      <button type="button" id="tagus-native-play" aria-pressed="false" hidden>Play</button>
      <button type="button" id="tagus-native-next">+1 h</button>
    </div>
    <output class="read" for="tagus-native-range" aria-live="off"><b></b></output>
  </div>
  <div class="tagus-native-track">
    <div class="tagus-native-ruler" aria-hidden="true">
      <div class="tagus-native-marks"></div><span class="tagus-native-cursor"></span>
    </div>
    <input type="range" id="tagus-native-range" class="tagus-native-range" step="1">
  </div>`;

  const previous = host.querySelector('#tagus-native-previous');
  const play = host.querySelector('#tagus-native-play');
  const next = host.querySelector('#tagus-native-next');
  const read = host.querySelector('.read b');
  const range = host.querySelector('#tagus-native-range');
  const markLayer = host.querySelector('.tagus-native-marks');
  const cursor = host.querySelector('.tagus-native-cursor');
  let state = null;
  let rulerKey = '';

  function hide() {
    state = null;
    host.hidden = true;
  }

  function seek(value) {
    if (!state || !Number.isFinite(value)) return;
    range.valueAsNumber = Math.max(state.min, Math.min(state.max, value));
    onInput?.(range.valueAsNumber, state.kind);
  }

  function drawRuler(kind, min, max, position, marks) {
    const scale = value => max === min ? 0 : 100 * (value - min) / (max - min);
    const key = JSON.stringify([kind, min, max, marks]);
    if (key !== rulerKey) {
      rulerKey = key;
      markLayer.replaceChildren(...marks.filter(mark => mark.value >= min && mark.value <= max).map(mark => {
        const tick = document.createElement('span');
        tick.className = mark.event ? 'tagus-native-mark tagus-native-event' : 'tagus-native-mark';
        tick.style.left = `${scale(mark.value)}%`;
        if (mark.label) {
          const label = document.createElement('small');
          label.textContent = mark.label;
          tick.append(label);
        }
        return tick;
      }));
    }
    cursor.hidden = min === max;
    cursor.style.left = `${scale(position)}%`;
  }

  function set(nextState) {
    if (!nextState || !Object.hasOwn(KINDS, nextState.kind) ||
        ![nextState.min, nextState.max, nextState.value].every(Number.isFinite) || nextState.max < nextState.min) {
      hide();
      return;
    }

    const { kind, label, min, max, value, canPlay, playing, marks = [] } = nextState;
    const { heading, step, unit, stepLabel, description } = KINDS[kind];
    const position = Math.max(min, Math.min(max, value));
    state = { kind, min, max, step, canPlay: Boolean(canPlay) };
    host.hidden = false;
    host.dataset.kind = kind;
    range.min = String(min);
    range.max = String(max);
    range.valueAsNumber = position;
    range.disabled = min === max;
    range.setAttribute('aria-label', heading);
    const readout = String(label ?? position);
    range.setAttribute('aria-valuetext', readout);
    read.textContent = readout;
    drawRuler(kind, min, max, position, marks);

    previous.textContent = `−1 ${unit}`;
    next.textContent = `+1 ${unit}`;
    previous.setAttribute('aria-label', `Previous ${stepLabel}`);
    next.setAttribute('aria-label', `Next ${stepLabel}`);
    previous.disabled = position <= min;
    next.disabled = position >= max;

    const playback = playing ? 'Pause' : 'Play';
    play.hidden = !state.canPlay;
    play.textContent = playback;
    play.setAttribute('aria-label', `${playback} ${description} from timeline`);
    play.setAttribute('aria-pressed', String(Boolean(playing)));
  }

  range.addEventListener('input', () => seek(range.valueAsNumber));
  previous.addEventListener('click', () => { if (state) seek(range.valueAsNumber - state.step); });
  next.addEventListener('click', () => { if (state) seek(range.valueAsNumber + state.step); });
  play.addEventListener('click', () => {
    if (state?.canPlay) onPlay?.(state.kind);
  });

  hide();
  return { set, hide };
}
