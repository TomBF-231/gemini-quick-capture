// Tên message dùng chung giữa background và các trang.
// Content script không dùng được ES module, nên các file trong content/ lặp lại đúng các chuỗi này.
export const MSG = {
  START_SELECTION: 'GQC_START_SELECTION',
  REGION_SELECTED: 'GQC_REGION_SELECTED',
  CAPTURE_CANCELLED: 'GQC_CAPTURE_CANCELLED',
  STATUS: 'GQC_STATUS',
  GEMINI_ASK: 'GQC_GEMINI_ASK',
  GEMINI_PING: 'GQC_GEMINI_PING',
  GEMINI_PROGRESS: 'GQC_GEMINI_PROGRESS',
  TEST_CONNECTION: 'GQC_TEST_CONNECTION',
};
