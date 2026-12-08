// Cắt vùng ảnh từ ảnh chụp toàn viewport. Toạ độ rect là CSS px, nhân với dpr để ra pixel thật.
export async function cropCapture(dataUrl, rect, dpr, maxWidth = 1600) {
  const blob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(blob);

  const sx = Math.max(0, Math.round(rect.x * dpr));
  const sy = Math.max(0, Math.round(rect.y * dpr));
  const sw = Math.min(bitmap.width - sx, Math.round(rect.w * dpr));
  const sh = Math.min(bitmap.height - sy, Math.round(rect.h * dpr));

  if (sw < 2 || sh < 2) {
    bitmap.close();
    throw new Error('Vùng chọn quá nhỏ hoặc nằm ngoài màn hình.');
  }

  const scale = Math.min(1, maxWidth / sw);
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
  bitmap.close();

  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  return blobToDataUrl(out);
}

// FileReader không có trong Service Worker, nên dùng arrayBuffer + btoa theo từng khối.
async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type};base64,${btoa(binary)}`;
}
