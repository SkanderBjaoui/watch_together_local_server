/** Identifies JPEG, PNG and WebP by their first bytes, not by what the upload claims. */
export function imageType(data: Buffer): { ext: string; mime: string } | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { ext: '.jpg', mime: 'image/jpeg' };
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return { ext: '.png', mime: 'image/png' };
  if (data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

export const imageMime = (file: string) =>
  file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
