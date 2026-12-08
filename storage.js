export const DEFAULT_SETTINGS = {
  prompt: 'Hãy phân tích nội dung hình ảnh. Trả lời ngắn gọn, chính xác và giải thích thật ngắn nếu cần.',
  autoCloseSec: 15,      // 0 = không tự đóng
  timeoutSec: 120,       // thời gian chờ tối đa cho một ảnh
  fontSize: 14,
  panelWidth: 360,
  panelMaxHeight: 320,
  opacity: 0.95,
  theme: 'light',        // 'light' | 'dark'
  showPanel: true,
};

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(partial) {
  await chrome.storage.sync.set(partial);
}
