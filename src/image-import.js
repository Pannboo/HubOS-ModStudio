import { maxAssetBytes, pngPrefix, readPng } from './project.js';

export const acceptedImages = '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp';

const artLimits = { bytes: maxAssetBytes, side: 2048, pixels: 2048 * 2048 };

// Project artwork has HubOS limits. A sheet that is only cut up can be larger.
export async function loadRaster(file, limits = artLimits) {
  if (file.size > limits.bytes) throw new Error('Choose a PNG, JPEG or WebP smaller than ' + limits.bytes / 1024 / 1024 + ' MiB.');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...header);
  let type;
  if (signature.startsWith('\x89PNG\r\n\x1a\n')) type = 'image/png';
  else if (header[0] === 255 && header[1] === 216 && header[2] === 255) type = 'image/jpeg';
  else if (signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP') type = 'image/webp';
  else throw new Error('Choose a PNG, JPEG or WebP.');

  const url = URL.createObjectURL(file.slice(0, file.size, type));
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('The image could not be decoded.'); });
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h || w > limits.side || h > limits.side || w * h > limits.pixels) {
      throw new Error('Use an image up to ' + limits.side + ' × ' + limits.side + ' pixels' +
        (limits.pixels < limits.side ** 2 ? ' and ' + limits.pixels / 1024 / 1024 + ' megapixels.' : '.'));
    }
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return { canvas, type };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function importRaster(file, fit) {
  const { canvas, type } = await loadRaster(file);
  if (fit && (canvas.width !== fit[0] || canvas.height !== fit[1])) {
    const [width, height] = fit;
    const scale = Math.min(width / canvas.width, height / canvas.height);
    const w = Math.max(1, Math.round(canvas.width * scale));
    const h = Math.max(1, Math.round(canvas.height * scale));
    const fitted = document.createElement('canvas');
    fitted.width = width;
    fitted.height = height;
    const ctx = fitted.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, Math.floor((width - w) / 2), Math.floor((height - h) / 2), w, h);
    return { name: file.name.replace(/\.[^.]+$/, '') + '-fitted.png', data: fitted.toDataURL('image/png') };
  }
  const data = type === 'image/png' ? await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(pngPrefix + String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  }) : canvas.toDataURL('image/png');
  readPng(data);
  return { name: file.name.replace(/\.[^.]+$/, '') + '.png', data };
}
