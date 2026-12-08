import { MSG } from '../shared/messages.js';

const GEMINI_URL = 'https://gemini.google.com/app';
const TAB_KEY = 'geminiTabId';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function waitForComplete(tabId, ms) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const tab = await chrome.tabs.get(tabId);
        if (tab.status === 'complete') {
          clearInterval(timer);
          resolve(tab);
        } else if (Date.now() - started > ms) {
          clearInterval(timer);
          reject(new Error('Tab Gemini tải quá lâu.'));
        }
      } catch {
        clearInterval(timer);
        reject(new Error('Tab Gemini đã bị đóng.'));
      }
    }, 400);
  });
}

// Tái sử dụng tab Gemini nền. Tab được tạo với active:false nên không chuyển tab đang dùng.
export async function ensureGeminiTab() {
  const { [TAB_KEY]: storedId } = await chrome.storage.local.get(TAB_KEY);
  let tab = null;
  if (storedId) {
    try {
      tab = await chrome.tabs.get(storedId);
    } catch {
      tab = null;
    }
  }

  if (!tab) {
    tab = await chrome.tabs.create({ url: GEMINI_URL, active: false });
    await chrome.storage.local.set({ [TAB_KEY]: tab.id });
  } else if (
    !tab.url?.startsWith('https://gemini.google.com') &&
    !tab.url?.includes('accounts.google.com')
  ) {
    await chrome.tabs.update(tab.id, { url: GEMINI_URL });
  }

  await waitForComplete(tab.id, 30000);
  return tab.id;
}

// Gọi content script trong tab Gemini. Chỉ thử lại khi script chưa có mặt,
// tức là prompt chắc chắn chưa được gửi, nên không gây gửi trùng.
async function callBridge(tabId, message, timeoutMs) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      return await withTimeout(
        chrome.tabs.sendMessage(tabId, message),
        timeoutMs,
        'Gemini không phản hồi trong thời gian chờ.'
      );
    } catch (e) {
      if (!/Receiving end does not exist|Could not establish connection/i.test(e.message)) {
        throw e;
      }
      await sleep(1500);
      await chrome.tabs.reload(tabId).catch(() => {});
      await waitForComplete(tabId, 30000).catch(() => {});
    }
  }
  throw new Error('Không kết nối được với tab Gemini. Hãy kiểm tra tab đã đăng nhập chưa.');
}

export async function askGemini({ jobId, sourceTabId, image, prompt, timeoutMs }) {
  const tabId = await ensureGeminiTab();
  const res = await callBridge(
    tabId,
    { type: MSG.GEMINI_ASK, jobId, sourceTabId, image, prompt, timeoutMs },
    timeoutMs + 15000
  );
  if (!res?.ok) throw new Error(res?.error || 'Gemini trả về lỗi không xác định.');
  return res.text;
}

// Kiểm tra từng bước để người dùng biết chính xác lỗi nằm ở đâu.
export async function testConnection() {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });

  try {
    add(
      'Quyền truy cập gemini.google.com',
      await chrome.permissions.contains({ origins: ['https://gemini.google.com/*'] }),
      'host permission'
    );
    add('API chụp tab khả dụng', typeof chrome.tabs.captureVisibleTab === 'function');

    const tabId = await ensureGeminiTab();
    add('Tab Gemini nền sẵn sàng', true, `tab #${tabId}`);

    const r = await callBridge(tabId, { type: MSG.GEMINI_PING }, 15000);
    add('Đã đăng nhập Google', r.signedIn, r.signedIn ? '' : 'Mở tab Gemini và đăng nhập');
    add('Tìm thấy ô nhập prompt', r.input, r.input ? '' : 'Selector có thể đã lỗi thời');
  } catch (e) {
    add('Kết nối tab Gemini', false, e.message);
  }

  return { ok: checks.every((c) => c.ok), checks };
}
