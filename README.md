# De Raff

Aplikasi dokumen gratis yang jalan penuh di browser. Dokumen nggak pernah keluar dari HP
atau laptop kamu: nggak ada server, API, atau akun.

Yang sudah ada: scan dokumen. Foto dari kamera atau galeri, tepi kertas dicari otomatis,
dilurusin, dibersihin, lalu disimpan jadi PDF. Bisa di-install ke layar utama HP (PWA) dan
jalan offline. Convert menyusul.

PDF tools: gabung, pisah, atur halaman, kecilin, gambar ke PDF, tanda tangan, watermark, dan
password (AES-256).

## Jalanin

Butuh Node 22.12 ke atas.

```bash
npm install
npm run dev       # development
npm test          # tes
npm run build     # hasilnya di dist/
npm run preview   # jalanin hasil build, dengan header yang sama kayak di Vercel
```

Kamera cuma bisa dibuka lewat HTTPS atau `localhost`. Buat coba di HP, paling gampang
pakai preview deployment Vercel.

## Isi kode

| Folder | Isi |
| --- | --- |
| `src/imaging` | Deteksi tepi, lurusin, dan filter biasa. Jalan di Web Worker. |
| `src/enhance` | Filter AI. Modelnya jalan di perangkat lewat ONNX Runtime Web. |
| `src/pdf` | Mesin PDF tools. qpdf buat susun halaman dan password, PDF.js buat nampilin. |
| `src/lib` | Penyimpanan (IndexedDB), bikin PDF, navigasi. |
| `src/ui` | Layar: daftar dokumen, kamera, crop, filter, dokumen. |

`vercel.json` ngatur header keamanan. CSP-nya ngeblok koneksi ke situs lain, jadi janji
"nggak ada yang di-upload" dijaga sama browser juga.

## Mode Aman

Tanda tangan dan watermark secara default dilebur ke halaman jadi satu gambar 200 dpi, jadi
nggak ada objek terpisah yang bisa dihapus atau disalin. Tanda tangan juga dilewati tulisan
kecil soal dokumennya dipakai buat apa. Ini bikin susah, bukan mustahil: apa pun yang
kelihatan di layar masih bisa di-screenshot atau diedit, jadi jangan diklaim "nggak bisa
dihapus". Teks di halaman yang dilebur nggak bisa disalin lagi.

## Ganti model AI

1. Bikin folder di `src/enhance/models/` yang isinya file model dan sebuah `EnhanceModel`
   (lihat `src/enhance/model.ts`): daftar file, dan fungsi yang nerima gambar halaman lalu
   balikin gambar yang sudah bersih.
2. Arahin `activeModel` di `src/enhance/active.ts` ke situ.

Bagian app yang lain nggak perlu diubah. Model lama di HP pengguna kehapus sendiri.

## Lisensi pihak ketiga

Model AI: [GCDRNet](https://github.com/ZZZHANG-jx/GCDRNet), lisensi MIT, lihat
`src/enhance/models/gcdrnet/LICENSE.txt`.

PDF: [qpdf](https://github.com/qpdf/qpdf) (Apache 2.0) lewat
[@neslinesli93/qpdf-wasm](https://github.com/neslinesli93/qpdf-wasm) (ISC),
[PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0),
[pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), dan
[fflate](https://github.com/101arrowz/fflate) (MIT).
