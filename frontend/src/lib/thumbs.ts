/** Browser-side thumbnail capture for videos and PDFs, sent with the upload. */

const W = 960;
const H = 540;

function drawCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number) {
  const scale = Math.max(W / sw, H / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((res) => canvas.toBlob((b) => res(b), "image/jpeg", 0.85));
}

export function videoThumbnail(file: File): Promise<{ thumb: Blob | null; duration: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let done = false;
    const finish = (thumb: Blob | null, duration: number | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      video.load();
      resolve({ thumb, duration });
    };
    const timer = setTimeout(() => finish(null, Number.isFinite(video.duration) ? video.duration : null), 10_000);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onloadedmetadata = () => {
      const d = video.duration;
      video.currentTime = Number.isFinite(d) ? Math.min(Math.max(d * 0.12, 0.5), 8) : 1;
    };
    video.onseeked = async () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        drawCover(canvas.getContext("2d")!, video, video.videoWidth || W, video.videoHeight || H);
        const blob = await toJpeg(canvas);
        clearTimeout(timer);
        finish(blob, Number.isFinite(video.duration) ? video.duration : null);
      } catch {
        clearTimeout(timer);
        finish(null, null);
      }
    };
    video.onerror = () => {
      clearTimeout(timer);
      finish(null, null);
    };
    video.src = url;
  });
}

export async function pdfThumbnail(file: File): Promise<Blob | null> {
  try {
    const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: (W / base.width) * 1.2 });
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = Math.ceil(viewport.width);
    pageCanvas.height = Math.ceil(viewport.height);
    await page.render({ canvas: pageCanvas, viewport }).promise;
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    // top-aligned crop: show the title area of the first page
    const scale = W / pageCanvas.width;
    ctx.drawImage(pageCanvas, 0, 0, W, pageCanvas.height * scale);
    await task.destroy();
    return toJpeg(out);
  } catch {
    return null;
  }
}

export async function imageThumbnail(file: File): Promise<Blob | null> {
  if (/svg/i.test(file.type) || /\.svg$/i.test(file.name) || file.size > 60 * 1024 * 1024) return null;
  try {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    drawCover(canvas.getContext("2d")!, bmp, bmp.width, bmp.height);
    bmp.close();
    return toJpeg(canvas);
  } catch {
    return null; // the server falls back to generating it from the stored file
  }
}

export async function makeClientThumbnail(file: File): Promise<{ thumb: Blob | null; duration: number | null }> {
  if (file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)) return videoThumbnail(file);
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) return { thumb: await pdfThumbnail(file), duration: null };
  if (file.type.startsWith("image/")) return { thumb: await imageThumbnail(file), duration: null };
  return { thumb: null, duration: null };
}
