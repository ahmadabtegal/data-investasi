MONITORING DATA INVESTASI — TAHAP LOGIN ADMIN

Isi paket:
- index.html: dashboard publik diperbarui agar tabel proyek hanya memanggil get_public_oss_projects() (proyek terpilih).
- login.html: login email/password melalui Supabase Auth dan pemeriksaan profiles.role=admin.
- admin.html: halaman terlindungi sesi admin; saat ini hanya verifikasi identitas, belum CRUD/publikasi.

Pemasangan:
1. Cadangkan index.html yang sedang aktif di repository GitHub Pages.
2. Unggah index.html, login.html, dan admin.html ke root repository (sejajar).
3. Pertahankan folder assets yang sudah ada, termasuk logo.
4. Buka index.html lalu klik Login Admin.
5. Login menggunakan email admin yang telah dibuat di Supabase Auth.

Konfigurasi memakai Supabase URL dan publishable key. Tidak ada service_role/secret key di frontend.

PENTING: Sebelum paket dipasang, fungsi get_public_oss_projects() dan tabel profiles harus sudah berhasil dibuat di Supabase. Tabel oss_project_publications harus ada. RPC admin untuk melihat seluruh OSS dan mengubah status publikasi belum dibuat; halaman admin sengaja belum menyediakan tombol CRUD agar tidak memberi kesan fitur sudah siap.
