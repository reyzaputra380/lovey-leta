# Panduan Deploy Backend Supabase — Loveyleta

Loveyleta menggunakan **Supabase** untuk menyimpan data kartu (`public.cards`), mengunggah foto terkompresi WebP ke Storage (`card-photos`), dan menghitung reaksi hati secara persisten (`increment_card_reaction` / `mark_card_opened`).

## 1. Setup Project Supabase
1. Buat project baru di [Supabase Dashboard](https://supabase.com/dashboard).
2. Buka **SQL Editor → New query**, salin isi file `supabase/migrations/001_loveyleta_schema.sql`, lalu klik **Run**.
   - Ini otomatis membuat tabel `public.cards`, mengaktifkan **RLS**, membuat RPC aman (`increment_card_reaction`, `mark_card_opened`), dan membuat bucket publik `card-photos` (maks. 2 MB, WebP/PNG/JPEG).
3. *(Opsional)* Jika ingin memakai Edge Function `card-api`:
   ```bash
   supabase link --project-ref <PROJECT_REF>
   supabase db push
   supabase functions deploy card-api --no-verify-jwt
   ```

## 2. Ambil Keys & Pasang Environment Variables
Di Supabase Dashboard → **Project Settings → API**, salin:
- **Project URL** → `VITE_SUPABASE_URL`
- **anon / public key** → `VITE_SUPABASE_ANON_KEY`

Pasang kedua variabel tersebut di:
- **Lokal:** salin `.env.example` menjadi `.env` lalu isi nilainya.
- **Netlify / Vercel:** masuk ke **Site configuration → Environment variables**, tambahkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`, lalu redeploy.

> Jika `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` belum diisi, aplikasi otomatis berjalan dalam mode *offline/stateless* menggunakan URL hash `#d=...` (`lz-string`).
