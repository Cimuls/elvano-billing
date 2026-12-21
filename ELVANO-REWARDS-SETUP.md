# ELVANO REWARDS — setup

## Current status
This branch is the isolated development branch. The existing billing app is still localStorage-based, so do not treat it as multi-device/synced yet.

## Secure points foundation
1. Open the Supabase project for ELVANO STATION.
2. Open SQL Editor.
3. Run the complete contents of `supabase/rewards_security.sql`.
4. Register the owner's account through Supabase Auth.
5. Find that account's UUID in Authentication → Users.
6. In SQL Editor, run:
   `insert into public.elvano_admins(user_id) values ('UUID-AKUN-OWNER');`
7. Keep the service_role/secret key private. Only the publishable key belongs in browser configuration.

The SQL function awards points from completed paid rental duration:
- PS3: 2 points/hour
- PS4: 3 points/hour
- Steam Deck: 3 points/hour

The source_key must be a unique transaction identifier, preventing the same transaction from earning points twice. Only a registered Elvano admin can call the awarding function.

## Important integration note
Do not connect this function to the current browser-only billing flow until billing transactions are persisted in Supabase and admin/member identity is verified. The next implementation stage is authentication + synced transaction storage, then QR member card and redemption.


## Integrasi QR dan poin otomatis (tahap uji)

1. Buka Supabase Dashboard → SQL Editor.
2. Buka file `supabase/rewards_security.sql` pada branch `fitur-elvano-rewards`.
3. Jalankan isi SQL versi terbaru. Ini menambahkan RPC `lookup_elvano_member_by_qr` dan akses baca event untuk admin.
4. Pastikan akun pemilik sudah terdaftar pada `public.elvano_admins`.
5. Setelah aplikasi versi branch ini dipublikasikan untuk pengujian, login admin terlebih dahulu.
6. Tekan MULAI RENTAL → pindai QR member. Jika pelanggan bukan member, pilih LANJUT TANPA MEMBER.
7. Saat rental selesai, sistem mengirim poin berdasarkan durasi aktual: PS3 2 poin/jam; PS4 dan Steam Deck 3 poin/jam.
8. Jika koneksi gagal saat pemberian poin, transaksi tetap selesai dan tombol KIRIM ULANG POIN muncul di riwayat.

Pemetaan unit: PS 1–4 = PS3, PS 5 = PS4, PS 6 = Steam Deck. Poin dihitung dari durasi aktual, bukan pembulatan tagihan 15 menit. Kunci transaksi mencegah satu transaksi mendapat poin dua kali.

Catatan: billing masih menyimpan sesi dan riwayat secara lokal di perangkat. Sinkronisasi transaksi lintas perangkat belum termasuk tahap ini. Jangan gabungkan ke `main` sebelum uji kamera, login admin, lookup QR, dan pemberian poin berhasil.
