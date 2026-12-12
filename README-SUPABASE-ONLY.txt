MONITORING DATA INVESTASI — PERSIAPAN SUPABASE ONLY

Perubahan paket ini:
- Workflow GitHub Actions yang membaca Google Sheets setiap 15 menit DIHILANGKAN dari .github/workflows agar tidak berjalan otomatis setelah paket ini diunggah.
- Frontend tetap menggunakan Supabase.
- File index.ts lama yang berisi integrasi Google Sheets tetap disertakan sebagai arsip sumber; jangan deploy ulang Edge Function ini.

PENTING:
1. Jangan menghapus data lama sebelum tabel impor diverifikasi.
2. Impor CSV ke tabel staging terpisah terlebih dahulu.
3. Bandingkan jumlah, source_key, ID proyek, dan nilai agregat sebelum mengganti data produksi.
4. Setelah impor dan verifikasi selesai, hapus Edge Function sinkronisasi lama dan secret GOOGLE_SERVICE_ACCOUNT_JSON serta SYNC_SECRET jika tidak digunakan lagi oleh fungsi lain.
5. File ini belum mengubah database Supabase secara langsung.
