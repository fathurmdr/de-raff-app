# De Raff

Aplikasi dokumen gratis yang jalan penuh di browser. Dokumen nggak pernah keluar dari HP
atau laptop kamu: nggak ada server, API, atau akun.

Yang sudah ada, semuanya dari kamera atau galeri:

- **Scan dokumen.** Tepi kertas dicari otomatis, dilurusin, dibersihin pakai filter yang bisa diatur,
  lalu disimpan atau dibagikan sebagai PDF atau JPG per halaman.
- **Scan QR dan barcode.** QR: link, Wi-Fi, QRIS, kontak, dan teks biasa. Barcode produk dan paket:
  nomornya bisa disalin.
- **Ambil teks (OCR).** Arahin kamera ke teks, tekan, lalu pilih dan salin langsung di fotonya. Buat tulisan
  huruf Latin, termasuk bahasa Indonesia dan Inggris.

Tab Dokumen:

- **PDF.** Gabung, pisah, atur halaman, kompres sampai ukuran tertentu, tanda tangan, watermark, dan
  password (AES-256). Hasilnya bisa dilihat dulu sebelum disimpan. Tanda tangan bisa disimpan di perangkat.
- **Segel digital dan Cek keaslian.** PDF yang ditandatangani disegel, jadi ketahuan kalau diubah setelahnya.
- **Gambar.** Kompres sampai ukuran tertentu, ubah format (JPG, PNG, WebP), dan gambar ke PDF.

Bisa di-install ke layar utama HP (PWA) dan jalan offline. Convert Word dan Excel menyusul.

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

## Nomor versi

Ada di `package.json` dan tampil di bawah halaman utama. Naikin tiap rilis: angka tengah buat
fitur baru, angka belakang buat perbaikan.

## Isi kode

| Folder | Isi |
| --- | --- |
| `src/imaging` | Deteksi tepi, lurusin, dan filter biasa. Jalan di Web Worker. |
| `src/enhance` | Filter AI. Modelnya jalan di perangkat lewat ONNX Runtime Web. |
| `src/pdf` | Mesin PDF tools, kompres, dan ubah format gambar. qpdf buat susun halaman dan password, PDF.js buat nampilin. |
| `src/qr` | Baca QR dan barcode, dan kenali isi QR. |
| `src/ocr` | Cari dan baca teks di gambar, lewat ONNX Runtime Web. Modelnya di-download pas pertama dipakai. |
| `src/lib` | Penyimpanan (IndexedDB), bikin PDF, navigasi. |
| `src/ui` | Layar: daftar dokumen, kamera, crop, filter, dokumen. |

`vercel.json` ngatur header keamanan. CSP-nya ngeblok koneksi ke situs lain, jadi janji
"nggak ada yang di-upload" dijaga sama browser juga.

## Mode Aman

Tanda tangan dan watermark secara default dilebur ke halaman jadi satu gambar 200 dpi, jadi
nggak ada objek terpisah yang bisa dihapus atau disalin. Ini bikin susah, bukan mustahil: apa
pun yang kelihatan di layar masih bisa di-screenshot atau diedit, jadi jangan diklaim "nggak
bisa dihapus". Teks di halaman yang dilebur nggak bisa disalin lagi.

## Segel digital

Segelnya tanda tangan PDF standar (PKCS#7, RSA 2048, SHA-256) yang nutup seluruh isi file, jadi
bisa dicek juga di Adobe Acrobat atau `pdfsig`. Kuncinya dibikin baru buat tiap file dan langsung
dibuang. Segel ngebuktiin file nggak berubah, **bukan** siapa yang nyegel: siapa pun bisa ngubah
PDF lalu masang segel baru, dan aplikasi lain bakal nampilin penanda tangannya sebagai tidak dikenal.

Segel harus dipasang paling akhir (`src/pdf/seal.ts`). Fitur lain nulis ulang filenya, jadi segel
yang sudah ada, termasuk e-meterai, nggak berlaku lagi di hasilnya. Pengguna dikasih tahu dulu.

Cek keaslian nggak nyocokin sertifikat ke penerbitnya, karena itu butuh koneksi dan daftar penerbit.

## Nambah menu utama

Tambahin satu entri di `TABS` (`src/ui/TabBar.tsx`), lalu pasang `<TabBar />` di bawah layar
awal menu itu. Bar-nya baru muncul kalau isinya lebih dari satu.

## Ganti model AI

1. Bikin folder di `src/enhance/models/` yang isinya file model dan sebuah `EnhanceModel`
   (lihat `src/enhance/model.ts`): daftar file, dan fungsi yang nerima gambar halaman lalu
   balikin gambar yang sudah bersih.
2. Arahin `activeModel` di `src/enhance/active.ts` ke situ.

Bagian app yang lain nggak perlu diubah. Model lama di HP pengguna kehapus sendiri.

## Lisensi

De Raff open source dengan lisensi [MIT](LICENSE).

Model dan library yang dipakai:

- Filter AI: [GCDRNet](https://github.com/ZZZHANG-jx/GCDRNet), lisensi MIT, lihat
  `src/enhance/models/gcdrnet/LICENSE.txt`.
- Pembaca teks: PP-OCRv6 tiny dari [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), lisensi
  Apache 2.0, lihat `src/ocr/models/ppocrv6-tiny/LICENSE.txt`.
- Pembaca QR dan barcode: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), lisensi MIT, berisi
  [ZXing-C++](https://github.com/zxing-cpp/zxing-cpp), lisensi Apache 2.0.
- PDF: [qpdf](https://github.com/qpdf/qpdf) (Apache 2.0) lewat
  [@neslinesli93/qpdf-wasm](https://github.com/neslinesli93/qpdf-wasm) (ISC),
  [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0),
  [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), dan
  [fflate](https://github.com/101arrowz/fflate) (MIT).
- Segel digital: [PKI.js](https://github.com/PeculiarVentures/PKI.js) dan
  [ASN1.js](https://github.com/PeculiarVentures/ASN1.js), dua-duanya BSD 3-Clause.
