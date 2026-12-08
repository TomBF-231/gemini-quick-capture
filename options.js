import { DEFAULT_SETTINGS, getSettings, saveSettings } from '../shared/storage.js';

const $ = (id) => document.getElementById(id);
const KEYS = Object.keys(DEFAULT_SETTINGS);
const RANGES = {
  timeoutSec: [30, 300],
  autoCloseSec: [0, 300],
  fontSize: [10, 24],
  panelWidth: [260, 600],
  panelMaxHeight: [120, 700],
  opacity: [0.3, 1],
};

function fill(settings) {
  for (const k of KEYS) {
    const el = $(k);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!settings[k];
    else el.value = settings[k];
  }
}

function collect() {
  const out = {};
  for (const k of KEYS) {
    const el = $(k);
    if (!el) continue;
    if (el.type === 'checkbox') {
      out[k] = el.checked;
    } else if (k in RANGES) {
      const [lo, hi] = RANGES[k];
      out[k] = Math.min(hi, Math.max(lo, Number(el.value) || DEFAULT_SETTINGS[k]));
    } else {
      out[k] = el.value.trim() || DEFAULT_SETTINGS[k];
    }
  }
  return out;
}

async function init() {
  fill(await getSettings());
  const cmds = await chrome.commands.getAll();
  $('shortcut').textContent = cmds.find((c) => c.name === 'capture-region')?.shortcut || '(chưa gán)';
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const values = collect();
  await saveSettings(values);
  fill(values);
  $('saved').textContent = 'Đã lưu cài đặt.';
  setTimeout(() => ($('saved').textContent = ''), 2000);
});

$('reset').addEventListener('click', async () => {
  await saveSettings(DEFAULT_SETTINGS);
  fill(DEFAULT_SETTINGS);
  $('saved').textContent = 'Đã khôi phục mặc định.';
});

$('test').addEventListener('click', async () => {
  const list = $('checks');
  list.replaceChildren();
  const pending = document.createElement('li');
  pending.textContent = 'Đang kiểm tra...';
  list.append(pending);

  let res;
  try {
    res = await chrome.runtime.sendMessage({ type: 'GQC_TEST_CONNECTION' });
  } catch (e) {
    res = { ok: false, checks: [{ name: 'Service Worker', ok: false, detail: e.message }] };
  }

  list.replaceChildren();
  for (const c of res?.checks ?? []) {
    const li = document.createElement('li');
    li.className = c.ok ? 'ok' : 'bad';
    li.textContent = `${c.ok ? '✔' : '✘'} ${c.name}${c.detail ? ' — ' + c.detail : ''}`;
    list.append(li);
  }
});

init();
