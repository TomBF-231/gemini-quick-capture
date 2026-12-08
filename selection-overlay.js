(() => {
  if (window.__gqcOverlay) return;
  window.__gqcOverlay = true;

  const MIN_SIZE = 6;
  let overlay = null;
  let box = null;
  let origin = null;

  function open() {
    if (overlay) return;

    overlay = document.createElement('div');
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      cursor: 'crosshair',
      background: 'rgba(15, 23, 42, 0.28)',
      userSelect: 'none',
      WebkitUserSelect: 'none',
    });

    box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      display: 'none',
      border: '2px solid #4f8cff',
      background: 'rgba(79, 140, 255, 0.18)',
      boxSizing: 'border-box',
      pointerEvents: 'none',
    });

    const hint = document.createElement('div');
    hint.textContent = 'Kéo để chọn vùng chụp • Esc để hủy';
    Object.assign(hint.style, {
      position: 'fixed',
      top: '12px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '6px 12px',
      borderRadius: '8px',
      background: 'rgba(0, 0, 0, 0.75)',
      color: '#fff',
      font: '13px system-ui, sans-serif',
      pointerEvents: 'none',
    });

    overlay.append(box, hint);
    document.documentElement.appendChild(overlay);

    overlay.addEventListener('mousedown', onDown, true);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('keydown', onKey, true);
  }

  function close() {
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('mouseup', onUp, true);
    window.removeEventListener('keydown', onKey, true);
    overlay?.remove();
    overlay = null;
    box = null;
    origin = null;
  }

  function rectFrom(a, b) {
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y),
    };
  }

  function onDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    origin = { x: e.clientX, y: e.clientY };
  }

  function onMove(e) {
    if (!origin || !box) return;
    const r = rectFrom(origin, { x: e.clientX, y: e.clientY });
    Object.assign(box.style, {
      display: 'block',
      left: r.x + 'px',
      top: r.y + 'px',
      width: r.w + 'px',
      height: r.h + 'px',
    });
    e.preventDefault();
  }

  async function onUp(e) {
    if (!origin) return;
    const r = rectFrom(origin, { x: e.clientX, y: e.clientY });
    origin = null;
    e.preventDefault();
    e.stopPropagation();

    close();

    if (r.w < MIN_SIZE || r.h < MIN_SIZE) {
      chrome.runtime.sendMessage({ type: 'GQC_CAPTURE_CANCELLED' }).catch(() => {});
      return;
    }

    // Chờ hai khung hình để overlay được gỡ hẳn khỏi màn hình trước khi chụp.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    chrome.runtime
      .sendMessage({
        type: 'GQC_REGION_SELECTED',
        rect: r,
        dpr: window.devicePixelRatio || 1,
      })
      .catch(() => {});
  }

  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
    chrome.runtime.sendMessage({ type: 'GQC_CAPTURE_CANCELLED' }).catch(() => {});
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'GQC_START_SELECTION') {
      open();
      sendResponse({ ok: true });
    }
    return false;
  });
})();
