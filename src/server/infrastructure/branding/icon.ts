import sharp from 'sharp';

/** Ukuran ikon yang boleh diminta: favicon (32, 64), ikon layar utama ponsel (180), dan tampilan besar (512). */
export const ICON_SIZES = [32, 64, 180, 512] as const;

/**
 * Ikon unggahan admin sering bergaris tepi lebar atau tidak persegi, sehingga di tab peramban (16 sampai 32 px) tampil kecil dan
 * kabur. Di sini tepi polos dipangkas, gambar diletakkan di kanvas persegi transparan, lalu diperkecil ke ukuran yang diminta.
 */
export async function squareIcon(source: Buffer, size: number): Promise<Buffer> {
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  let img = sharp(source, { failOn: 'none', limitInputPixels: 40e6 }).rotate();
  try {
    const trimmed = await img.clone().trim({ threshold: 12 }).toBuffer();
    img = sharp(trimmed, { failOn: 'none' });
  } catch { /* gambar tanpa tepi polos: dipakai apa adanya */ }
  return img.resize(size, size, { fit: 'contain', background: clear, kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
}
