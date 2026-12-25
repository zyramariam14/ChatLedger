import sharp from 'sharp';

// 64-bit "difference hash": images that look alike give nearly the same value
export async function lookHash(buffer) {
  try {
    const pixels = await sharp(buffer).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    let bits = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) bits = (bits << 1n) | BigInt(pixels[y * 9 + x] > pixels[y * 9 + x + 1]);
    }
    return bits.toString(16).padStart(16, '0');
  } catch {
    return null;
  }
}

export function distance(a, b) {
  return (BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2).replaceAll('0', '').length;
}
