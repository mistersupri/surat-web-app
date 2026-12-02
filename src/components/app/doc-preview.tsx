'use client';

/**
 * Pratinjau surat. Utamanya gambar halaman hasil render LibreOffice, sama dengan unduhan PDF: kop, tabel, margin, dan jarak baris
 * mengikuti Word. Bila server tidak dapat merender halaman, dipakai HTML yang lebih sederhana (tata letak tidak persis sama).
 */
export function DocPreview({ halaman, html }: { halaman?: string[]; html?: string }) {
  if (halaman?.length) {
    return (
      <div className="flex flex-col items-center gap-4">
        {halaman.map((src, i) => (
          <img key={i} src={src} alt={`Halaman ${i + 1} dari ${halaman.length}`} className="block h-auto w-full max-w-[210mm] rounded-sm bg-white shadow-md ring-1 ring-black/5" />
        ))}
        {halaman.length > 1 && <p className="text-xs text-muted-foreground">{halaman.length} halaman</p>}
      </div>
    );
  }
  if (html) return <div className="preview-doc mx-auto max-w-[210mm] overflow-x-auto rounded-lg p-4 shadow-sm sm:p-10" dangerouslySetInnerHTML={{ __html: html }} />;
  return null;
}
