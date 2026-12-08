import { MSG } from '../shared/messages.js';
import { getSettings } from '../shared/storage.js';
import { cropCapture } from './capture.js';
import { enqueue, processQueue } from './queue.js';
import { askGemini, testConnection } from './gemini-client.js';

const CAPTURABLE = /^https?:\/\//i;

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

// Gửi trạng thái đến khung kết quả trên tab. Nếu content script chưa có, thử nạp rồi gửi lại.
async function reportTab(tabId, payload) {
  const msg = { type: MSG.STATUS, ...payload };
  try {
    await chrome.tabs.sendMessage(tabId, msg);
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content/result-panel.js'] });
      await chrome.tabs.sendMessage(tabId, msg);
    } catch (e) {
      console.warn('[GQC] Không thể hiển thị kết quả trên tab', tabId, e.message);
    }
  }
}

function flagTab(tabId, message) {
  console.warn('[GQC]', message);
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#d93025' }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: '!' }).catch(() => {});
  chrome.action.setTitle({ tabId, title: message }).catch(() => {});
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 5000);
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'capture-region') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  if (!CAPTURABLE.test(tab.url || '')) {
    flagTab(tab.id, 'Trang này không hỗ trợ chụp ảnh (chrome://, Web Store...).');
    return;
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type: MSG.START_SELECTION });
  } catch {
    // Tab mở trước khi cài extension: nạp script bằng quyền activeTab.
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/result-panel.js', 'content/selection-overlay.js'],
      });
      await chrome.tabs.sendMessage(tab.id, { type: MSG.START_SELECTION });
    } catch (e) {
      flagTab(tab.id, 'Không thể mở lớp chọn vùng: ' + e.message);
    }
  }
});

async function handleRegion(msg, tab) {
  await reportTab(tab.id, { status: 'CAPTURING' });

  const settings = await getSettings();
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const image = await cropCapture(dataUrl, msg.rect, msg.dpr);

  const job = {
    id: crypto.randomUUID(),
    sourceTabId: tab.id,
    image,
    prompt: settings.prompt,
    createdAt: Date.now(),
  };

  const { length } = await enqueue(job);
  if (length > 1) {
    await reportTab(tab.id, { jobId: job.id, status: 'QUEUED', queued: length - 1 });
  }
  processQueue(runJob);
}

async function runJob(job) {
  const send = (payload) => reportTab(job.sourceTabId, { jobId: job.id, ...payload });
  try {
    await send({ status: 'SENDING' });
    const settings = await getSettings();
    const text = await askGemini({
      jobId: job.id,
      sourceTabId: job.sourceTabId,
      image: job.image,
      prompt: job.prompt,
      timeoutMs: settings.timeoutSec * 1000,
    });
    await send({ status: 'DONE', text });
  } catch (e) {
    await send({ status: 'ERROR', error: e.message || String(e) });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg?.type) {
    case MSG.REGION_SELECTED:
      handleRegion(msg, sender.tab)
        .then(() => sendResponse({ ok: true }))
        .catch(async (e) => {
          await reportTab(sender.tab.id, { status: 'ERROR', error: e.message || String(e) });
          sendResponse({ ok: false });
        });
      return true;

    case MSG.GEMINI_PROGRESS:
      reportTab(msg.sourceTabId, { jobId: msg.jobId, status: msg.status });
      return false;

    case MSG.TEST_CONNECTION:
      testConnection().then(sendResponse);
      return true;

    default:
      return false;
  }
});

// Khi Service Worker khởi động lại, tiếp tục các job còn trong hàng đợi.
processQueue(runJob);
