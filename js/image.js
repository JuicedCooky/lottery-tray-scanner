// Limits for high-resolution Claude models. Sending an image already at the size
// Claude works in means the pixel coordinates it returns need no conversion.
const MAX_EDGE = 2576;
const MAX_TOKENS = 4784;

const roundHalfEven = (n) => {
  const floor = Math.floor(n);
  if (n - floor !== 0.5) return Math.round(n);
  return floor % 2 === 0 ? floor : floor + 1;
};

export function claudeSize(width, height) {
  const patches = (n) => Math.ceil(n / 28);
  const fits = (w, h) =>
    patches(w) * 28 <= MAX_EDGE && patches(h) * 28 <= MAX_EDGE && patches(w) * patches(h) <= MAX_TOKENS;
  if (fits(width, height)) return [width, height];
  if (height > width) return claudeSize(height, width).reverse();
  const aspect = width / height;
  let lo = 1;
  let hi = width;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return [lo, Math.max(roundHalfEven(lo / aspect), 1)];
}

// `turned` rotates the photo half way round, for trays photographed from behind the counter.
export async function loadPhoto(file, turned = false) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This browser can't open that photo. Use a JPEG or PNG.");
  }
  const [width, height] = claudeSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  if (turned) {
    ctx.translate(width, height);
    ctx.rotate(Math.PI);
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) throw new Error("The photo couldn't be converted to JPEG.");
  return { blob, width, height };
}

export const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
