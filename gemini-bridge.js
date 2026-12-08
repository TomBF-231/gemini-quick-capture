// Chạy trên gemini.google.com. Dùng DOM của trang với tài khoản người dùng đã đăng nhập.
// Không dùng API key, không vượt CAPTCHA.
(() => {
  if (window.__gqcBridge) return;
  window.__gqcBridge = true;

  // Selector có thể thay đổi khi Google cập nhật giao diện. Khi lỗi, thêm selector mới vào mảng tương ứng.
  const SEL = {
    input: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'div.ql-editor[contenteditable="true"]',
    ],
    send: ['button[aria-label*="Send" i]', 'button[aria-label*="Gửi" i]', 'button.send-button'],
    stop: ['button[aria-label*="Stop" i]', 'button[aria-label*="Dừng" i]'],
    response: ['model-response message-content', '.model-response-text'],
    file: ['input[type="file"]'],
  };

  const first = (list) => {
    for (const s of list) {
      const el = document.querySelector(s);
      if (el) return el;
    }
    return null;
  };

  const all = (list) => {
    for (const s of list) {
      const els = document.querySelectorAll(s);
      if (els.length) return Array.from(els);
    }
    return [];
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fail = (msg) => {
    throw new Error(msg);
  };

  async function waitUntil(fn, ms, errMsg) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(250);
    }
    fail(errMsg);
  }

  async function waitCond(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (fn()) return true;
      await sleep(200);
    }
    return false;
  }

  const isSignedOut = () =>
    location.hostname.includes('accounts.google.com') || /signin|ServiceLogin/i.test(location.href);

  const looksBlocked = () =>
    !!document.querySelector('iframe[src*="recaptcha"], iframe[title*="captcha" i]');

  function dataUrlToFile(dataUrl, name) {
    const [head, b64] = dataUrl.split(',');
    const mime = head.match(/:(.*?);/)[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: mime });
  }

  const previewCount = () => document.querySelectorAll('img[src^="blob:"]').length;

  async function attachImage(dataUrl) {
    const file = dataUrlToFile(dataUrl, 'capture.jpg');
    const dt = new DataTransfer();
    dt.items.add(file);

    const before = previewCount();
    const hasPreview = () => previewCount() > before;

    const input = await waitUntil(
      () => first(SEL.input),
      20000,
      'Không tìm thấy ô nhập của Gemini (giao diện có thể đã thay đổi).'
    );

    // Cách 1: giả lập sự kiện dán ảnh.
    input.focus();
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    if (await waitCond(hasPreview, 4000)) return;

    // Cách 2: gán trực tiếp vào input file.
    const fileInput = first(SEL.file);
    if (!fileInput) fail('Không đính kèm được ảnh vào Gemini.');
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    if (!(await waitCond(hasPreview, 10000))) {
      fail('Ảnh chưa được đính kèm (quá thời gian chờ).');
    }
  }

  async function typePrompt(text) {
    const input = first(SEL.input);
    input.focus();
    const range = document.createRange();
    range.selectNodeContents(input);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, text);

    await sleep(300);
    const now = first(SEL.input);
    if (!now.textContent.includes(text.slice(0, 20))) {
      now.textContent = text;
      now.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
  }

  const sendReady = () => {
    const b = first(SEL.send);
    return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
  };

  async function waitForAnswer(beforeCount, deadline) {
    let lastText = '';
    let stable = 0;
    while (Date.now() < deadline) {
      await sleep(800);
      const nodes = all(SEL.response);
      if (nodes.length > beforeCount) {
        const text = nodes[nodes.length - 1].innerText.trim();
        const generating = !!first(SEL.stop);
        if (text && !generating) {
          if (text === lastText) {
            if (++stable >= 2) return text;
          } else {
            lastText = text;
            stable = 0;
          }
        }
      }
    }
    fail('Quá thời gian chờ Gemini trả lời.');
  }

  async function ask(msg, progress) {
    const { image, prompt, timeoutMs } = msg;
    const deadline = Date.now() + timeoutMs;

    if (isSignedOut()) fail('Chưa đăng nhập Google trong tab Gemini. Hãy đăng nhập rồi thử lại.');
    await waitUntil(() => first(SEL.input), 20000, 'Trang Gemini chưa sẵn sàng hoặc chưa đăng nhập.');
    if (looksBlocked()) fail('Gemini yêu cầu xác minh (CAPTCHA). Hãy mở tab Gemini và hoàn tất xác minh.');

    progress('SENDING');
    const before = all(SEL.response).length;
    await attachImage(image);
    await typePrompt(prompt);

    const btn = await waitUntil(sendReady, 15000, 'Nút gửi chưa sẵn sàng, ảnh có thể chưa tải xong.');
    btn.click();

    progress('THINKING');
    return waitForAnswer(before, deadline);
  }

  function diagnose() {
    return {
      signedIn: !isSignedOut(),
      input: !!first(SEL.input),
      send: !!first(SEL.send),
      responses: all(SEL.response).length,
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'GQC_GEMINI_PING') {
      sendResponse(diagnose());
      return false;
    }

    if (msg?.type === 'GQC_GEMINI_ASK') {
      const progress = (status) =>
        chrome.runtime
          .sendMessage({
            type: 'GQC_GEMINI_PROGRESS',
            jobId: msg.jobId,
            sourceTabId: msg.sourceTabId,
            status,
          })
          .catch(() => {});

      ask(msg, progress)
        .then((text) => sendResponse({ ok: true, text }))
        .catch((e) => sendResponse({ ok: false, error: e.message || String(e) }));
      return true;
    }

    return false;
  });
})();
