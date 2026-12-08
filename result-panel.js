(() => {
  if (window.__gqcPanel) return;
  window.__gqcPanel = true;

  const DEFAULTS = {
    autoCloseSec: 15,
    fontSize: 14,
    panelWidth: 360,
    panelMaxHeight: 320,
    opacity: 0.95,
    theme: 'light',
    showPanel: true,
  };

  let settings = { ...DEFAULTS };
  let host = null;
  let root = null;
  let els = null;
  let hideTimer = null;
  let currentJobId = null;

  function ensure() {
    if (host) return;

    host = document.createElement('div');
    host.id = 'gqc-panel-host';
    host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483646;display:none;';

    root = host.attachShadow({ mode: 'open' });

    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = chrome.runtime.getURL('content/panel.css');

    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="card">
        <div class="header" id="drag">
          <span class="title">Gemini Quick Capture</span>
          <span class="badge" id="badge"></span>
        </div>
        <div class="body" id="body"></div>
        <div class="footer">
          <button class="btn" id="copy" disabled>Copy</button>
          <button class="btn ghost" id="close">Close</button>
        </div>
      </div>`;

    root.append(link, wrapper);

    els = {
      card: root.querySelector('.card'),
      drag: root.querySelector('#drag'),
      badge: root.querySelector('#badge'),
      body: root.querySelector('#body'),
      copy: root.querySelector('#copy'),
      close: root.querySelector('#close'),
    };

    els.close.addEventListener('click', hide);
    els.copy.addEventListener('click', copyText);
    attachDrag();

    document.documentElement.appendChild(host);
    applySettings();
    restorePosition();
  }

  function applySettings() {
    if (!els) return;
    els.card.classList.toggle('dark', settings.theme === 'dark');
    els.card.style.setProperty('--alpha', String(settings.opacity));
    els.card.style.setProperty('--font-size', settings.fontSize + 'px');
    els.card.style.width = settings.panelWidth + 'px';
    els.body.style.maxHeight = settings.panelMaxHeight + 'px';
  }

  function restorePosition() {
    chrome.storage.local.get('gqcPanelPos').then(({ gqcPanelPos }) => {
      if (!gqcPanelPos || !host) return;
      const x = Math.min(Math.max(0, gqcPanelPos.x), window.innerWidth - 120);
      const y = Math.min(Math.max(0, gqcPanelPos.y), window.innerHeight - 60);
      host.style.left = x + 'px';
      host.style.top = y + 'px';
      host.style.right = 'auto';
    });
  }

  function attachDrag() {
    let offset = null;

    els.drag.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = host.getBoundingClientRect();
      offset = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      els.drag.setPointerCapture(e.pointerId);
      e.preventDefault();
    });

    els.drag.addEventListener('pointermove', (e) => {
      if (!offset) return;
      const maxX = window.innerWidth - host.offsetWidth;
      const maxY = window.innerHeight - 40;
      const x = Math.min(Math.max(0, e.clientX - offset.dx), maxX);
      const y = Math.min(Math.max(0, e.clientY - offset.dy), maxY);
      host.style.left = x + 'px';
      host.style.top = y + 'px';
      host.style.right = 'auto';
    });

    els.drag.addEventListener('pointerup', () => {
      if (!offset) return;
      offset = null;
      const r = host.getBoundingClientRect();
      chrome.storage.local.set({ gqcPanelPos: { x: Math.round(r.left), y: Math.round(r.top) } });
    });
  }

  function hide() {
    clearTimeout(hideTimer);
    if (host) host.style.display = 'none';
  }

  function show() {
    ensure();
    host.style.display = 'block';
  }

  function setBody(node, isError = false) {
    els.body.classList.toggle('error', isError);
    els.body.replaceChildren(node);
  }

  function textNode(text) {
    return document.createTextNode(text);
  }

  function spinnerLine(text) {
    const frag = document.createDocumentFragment();
    const s = document.createElement('span');
    s.className = 'spinner';
    frag.append(s, textNode(text));
    return frag;
  }

  function render(p) {
    if (!settings.showPanel) {
      hide();
      return;
    }
    show();

    if (p.jobId && p.jobId !== currentJobId) {
      currentJobId = p.jobId;
      els.copy.disabled = true;
      els.copy.textContent = 'Copy';
    }

    clearTimeout(hideTimer);
    els.badge.textContent = p.status;
    els.badge.dataset.status = p.status;

    switch (p.status) {
      case 'CAPTURING':
        setBody(spinnerLine('Đang xử lý vùng đã chọn...'));
        break;
      case 'QUEUED':
        setBody(textNode(`Đang chờ, còn ${p.queued} ảnh phía trước.`));
        break;
      case 'SENDING':
        setBody(spinnerLine('Đang gửi ảnh đến Gemini...'));
        break;
      case 'THINKING':
        setBody(spinnerLine('Gemini đang suy nghĩ...'));
        break;
      case 'DONE':
        setBody(textNode(p.text || '(Gemini không trả về nội dung)'));
        els.copy.disabled = false;
        scheduleAutoClose();
        break;
      case 'ERROR':
        setBody(textNode(p.error || 'Đã xảy ra lỗi không xác định.'), true);
        scheduleAutoClose();
        break;
    }
  }

  function scheduleAutoClose() {
    if (settings.autoCloseSec > 0) {
      hideTimer = setTimeout(hide, settings.autoCloseSec * 1000);
    }
  }

  async function copyText() {
    const text = els.body.textContent;
    try {
      await navigator.clipboard.writeText(text);
      els.copy.textContent = 'Đã copy';
    } catch {
      els.copy.textContent = 'Lỗi copy';
    }
    setTimeout(() => (els.copy.textContent = 'Copy'), 1500);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'GQC_STATUS') render(msg);
    return false;
  });

  chrome.storage.sync.get(DEFAULTS).then((stored) => {
    settings = { ...DEFAULTS, ...stored };
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const key of Object.keys(changes)) settings[key] = changes[key].newValue;
    applySettings();
    if (!settings.showPanel) hide();
  });
})();
