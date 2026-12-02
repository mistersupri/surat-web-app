import sharp from 'sharp';

/** Lebar gambar halaman pratinjau (piksel). Cukup tajam untuk layar dan tetap ringan (sekitar 80 KB per halaman). */
const WIDTH = 1000;
/** Batas halaman agar surat berlampiran sangat panjang tidak membengkakkan respons. */
const MAX_PAGES = 30;

/**
 * Ubah PDF menjadi gambar per halaman (JPEG, data URL) dengan MuPDF. Dipakai pratinjau surat: PDF hasil LibreOffice sama dengan
 * yang diunduh pengguna, jadi pratinjau setia pada tata letak Word (kop, tabel, margin, jarak baris, nomor halaman).
 */
export async function pdfToPageImages(pdf: Buffer): Promise<string[]> {
  const mupdf = await import('mupdf');
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  try {
    const total = Math.min(doc.countPages(), MAX_PAGES);
    const out: string[] = [];
    for (let i = 0; i < total; i++) {
      const page = doc.loadPage(i);
      try {
        const [x0, , x1] = page.getBounds();
        const s = WIDTH / Math.max(1, x1 - x0);
        const pix = page.toPixmap(mupdf.Matrix.scale(s, s), mupdf.ColorSpace.DeviceRGB, false, true);
        try {
          const jpg = await sharp(Buffer.from(pix.asPNG())).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
          out.push(`data:image/jpeg;base64,${jpg.toString('base64')}`);
        } finally {
          pix.destroy();
        }
      } finally {
        page.destroy();
      }
    }
    return out;
  } finally {
    doc.destroy();
  }
}
