// El cliente convierte las fotos a JPEG antes de enviarlas. Nunca se aceptan URL externas.
export function validPhotos(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  let total = 0;
  const prefix = 'data:image/jpeg;base64,';
  return value.every(photo => {
    if (typeof photo !== 'string' || !photo.startsWith(prefix)) return false;
    total += photo.length;
    if (total > 4_000_000) return false;
    const encoded = photo.slice(prefix.length);
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length < 32 || bytes.toString('base64') !== encoded ||
        bytes.readUIntBE(0, 3) !== 0xffd8ff || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
    let frame = false;
    for (let offset = 2; offset + 4 < bytes.length;) {
      if (bytes[offset] !== 0xff) return false;
      const marker = bytes[offset + 1];
      const size = bytes.readUInt16BE(offset + 2);
      if (size < 2 || offset + size + 2 >= bytes.length) return false;
      if (marker === 0xda) return frame;
      if (marker === 0xc0 || marker === 0xc2) {
        if (size < 11) return false;
        const height = bytes.readUInt16BE(offset + 5);
        const width = bytes.readUInt16BE(offset + 7);
        frame = width > 0 && height > 0 && Math.max(width, height) <= 1440;
      }
      offset += size + 2;
    }
    return false;
  });
}
