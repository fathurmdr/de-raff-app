# De Raff

Aplikasi dokumen gratis yang jalan penuh di browser. Dokumen nggak pernah keluar dari HP
atau laptop kamu: nggak ada server, API, atau akun.

Yang sudah ada: scan dokumen. Foto dari kamera atau galeri, tepi kertas dicari otomatis,
dilurusin, dibersihin pakai filter yang bisa diatur, lalu disimpan atau dibagikan sebagai PDF
atau JPG per halaman. Bisa di-install ke layar utama HP (PWA) dan
jalan offline. PDF tools dan convert menyusul.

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
| `src/enhance` | Filter AI dan Haluskan. Modelnya jalan di perangkat lewat ONNX Runtime Web. |
| `src/lib` | Penyimpanan (IndexedDB), bikin PDF, navigasi. |
| `src/ui` | Layar: daftar dokumen, kamera, crop, filter, dokumen. |

`vercel.json` ngatur header keamanan. CSP-nya ngeblok koneksi ke situs lain, jadi janji
"nggak ada yang di-upload" dijaga sama browser juga.

## Ganti model AI

1. Bikin folder di `src/enhance/models/` yang isinya file model dan sebuah `EnhanceModel`
   (lihat `src/enhance/model.ts`): daftar file, dan fungsi yang nerima gambar halaman lalu
   balikin gambar yang sudah bersih.
2. Arahin tugasnya (`ai` buat filter AI, `smooth` buat Haluskan) di `src/enhance/active.ts` ke situ.

Bagian app yang lain nggak perlu diubah. Model lama di HP pengguna kehapus sendiri.

## Lisensi

De Raff open source dengan lisensi [MIT](LICENSE).

Model yang dipakai:

- Filter AI: [GCDRNet](https://github.com/ZZZHANG-jx/GCDRNet), lisensi MIT, lihat
  `src/enhance/models/gcdrnet/LICENSE.txt`.
- Haluskan: [SCUNet](https://github.com/cszn/SCUNet), lisensi Apache 2.0, lihat
  `src/enhance/models/scunet/LICENSE.txt`. Perubahan dari versi aslinya ditulis di situ juga.
