// Hàng đợi bền trong chrome.storage.session (chỉ tồn tại trong phiên trình duyệt, không ghi ra đĩa).
const KEY = 'gqcQueue';
const MAX_BYTES = 9_000_000; // session storage giới hạn ~10MB

let chain = Promise.resolve();
let running = false;

// Mọi thao tác ghi đều đi qua một chuỗi tuần tự để không ghi đè nhau.
function withLock(fn) {
  const p = chain.then(fn);
  chain = p.catch(() => {});
  return p;
}

async function load() {
  return (await chrome.storage.session.get(KEY))[KEY] ?? [];
}

async function save(queue) {
  await chrome.storage.session.set({ [KEY]: queue });
}

// Trả về { position, length } để biết job đứng thứ mấy.
export function enqueue(job) {
  return withLock(async () => {
    const queue = await load();
    queue.push(job);
    if (JSON.stringify(queue).length > MAX_BYTES) {
      queue.pop();
      throw new Error('Hàng đợi đã đầy, hãy chờ các ảnh trước xử lý xong.');
    }
    await save(queue);
    return { position: queue.length, length: queue.length };
  });
}

// Chỉ một handler chạy tại một thời điểm. Job chỉ bị xóa sau khi xử lý xong,
// nên nếu Service Worker bị dừng giữa chừng, job vẫn còn trong hàng đợi.
export async function processQueue(handler) {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const head = await withLock(async () => (await load())[0]);
      if (!head) break;
      try {
        await handler(head);
      } catch (e) {
        console.error('[GQC] Lỗi xử lý job', e);
      }
      await withLock(async () => {
        const queue = await load();
        await save(queue.filter((j) => j.id !== head.id));
      });
    }
  } finally {
    running = false;
    // Kiểm tra lại: có thể job mới được thêm trong lúc vòng lặp kết thúc.
    const left = await withLock(load);
    if (left.length) processQueue(handler);
  }
}
