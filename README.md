# ⚔️💰 WarEra Economy & War Intelligence Discord Bot

Bot Discord modular untuk game **WarEra** yang mendukung **Slash Commands (`/`)** sekaligus **Prefix Commands (`!`)**, lengkap dengan **tombol interaktif (Refresh, Battle Bonus, Switch War, Delete)** dan **pembuatan grafik/gambar PNG otomatis** (riwayat harga, ranking donasi negara, dan saran rotasi karyawan).

---

## ✨ Daftar Fitur Lengkap

### 💰 Economy Guide
| Slash Command | Prefix Command | Fungsi |
|---|---|---|
| `/spy <username> [days]` | `!spy <username> [1-30]` | Cek **Total Wealth**, **Total Damage**, **Last Online**, **Last Worked**, serta perbandingan kenaikan/penurunan dibanding kemarin (`1` hari default, maks `30` hari). |
| `/trade <username> [period]` | `!trade <username> [days/alltime]` | Ringkasan trading pemain: total jual, total beli, untung/rugi bersih, serta **Top 3 item paling untung & Top 3 item paling rugi**. |
| `/stock <username> [days]` | `!stock <username> [1-7]` | Rata-rata harga beli stok belum terjual (*unsold stock*) & unrealized P/L. |
| `/holders <item> [days]` | `!holders <item> [1-14]` | Top 10 penimbun (*stockpilers*) per item + rata-rata harga beli & P/L. |
| `/orderbook <item>` | `!orderbook <item>` / `!ob <item>` | Menampilkan order book Buy (Bid) & Sell (Ask) serta spread. |
| `/queue <username> <item> [side]` | `!queue <user> <item> [buy/sell]` | Posisi antrean order pemain di dalam order book item. |
| `/orders <username> [item]` | `!orders <username> [item]` | Seluruh open order aktif milik pemain beserta posisi antreannya. |
| `/history <item> [days]` | `!history <item> [1-30]` | **Grafik PNG riwayat harga & volume** + rekomendasi jam terbaik menjual (UTC & WIB). |
| `/movers [range]` | `!movers [6h/1d/7d]` | Top 5 item kenaikan tertinggi (*Gainers*) & penurunan terdalam (*Losers*). |
| `/pnl <username> [days] [choose]` | `!pnl <user> [1-7] [choose]` | Profit & Loss harian Item Market per tipe equipment (biaya craft vs penjualan nyata). |
| `/market` | `!market` | Tabel semua komoditas: Best Buy, Best Sell, Spread %, dan Volume 24 jam. |
| `/ae [level]` | `!ae [1-7]` | Daftar item paling menguntungkan untuk **Automated Engine** (AE Lv. 1–7). |
| `/factory <username> [item]` | `!factory <user> [item]` | Estimasi pendapatan pabrik harian: **AE + NPC Karyawan + Self-Work**. |
| `/moves <username>` | `!moves <username>` | Analisis & saran pindah/tukar karyawan antar perusahaan (**dikirim sebagai gambar PNG**). |
| `/items` | `!items` | Daftar seluruh kode item WarEra beserta harga pasar terkini. |
| `/donation <country> [weeks]` | `!donation <negara> [1-4]` | Ranking donatur kas negara & rincian harian (**dikirim sebagai gambar PNG**). |
| `/craft [rarity] [choose]` | `!craft [rarity] [choose]` | Kalkulator biaya crafting & hasil dismantle (utuh vs rusak) + menu interaktif. |
| `/giveaways [limit]` | `!giveaways [1-20]` | Daftar **giveaway aktif** (drop tertanam di artikel, semua kategori), diurutkan dari hadiah terbesar. |
| `/giveawaychannel [channel] [role]` | `!giveawaychannel [#channel] [@role]` | Atur channel & role tujuan notif giveaway baru (dicek tiap `ALERT_INTERVAL_MINUTES`). Kosongkan argumen = channel saat ini; `off` = matikan. |

### ⚔️ War Guide
| Slash Command | Prefix Command | Fungsi |
|---|---|---|
| `/build <username> <soldier/looter>` | `!build <username> <soldier/looter>` | **Build Simulator 3-Tingkat (PNG)**: optimasi skill, weapon & equipment sesuai level/akun pemain (Battle Bonus 70%, 3 urutan `Cost/1M` untuk `soldier` atau Case Farming untuk `looter`). |
| `/idcard <username>` | `!idcard <username>` | Kartu identitas tempur: negara, MU, bar HP/Hunger/Energy, gear terpasang, battle stats & potensi burst damage. |
| `/mu <mu_name>` | `!mu <mu_name>` | Spy Military Unit: daftar anggota diurutkan dari aktivitas, HP, hunger, build, level & potensi damage + **tombol simulasi Battle Bonus**. |
| `/mugrowth <mu_name>` | `!mugrowth <mu_name>` / `!mu growth <mu>` | Total damage & wealth tiap anggota MU beserta kenaikan/penurunan hari ini. |
| `/league [mu_name]` | `!league [mu_name]` | Klasemen liga mingguan MU, zona promosi/degradasi, pot hadiah & persentase bagian tiap anggota. |
| `/war <country> [opponent]` | `!war <negara> [vs <negara2>]` | **Live War Card** interaktif lengkap dengan tombol **🔄 Refresh**, **🔀 Switch Battle**, **💰 Cek Merc Dmg**, dan **🗑️ Delete**. |
| `/wars` | `!wars` | Daftar seluruh perang/battle yang sedang berlangsung + menu dropdown pembuka Live War Card. |
| `/contracts [mu_name]` | `!contracts [mu_name]` | Daftar lelang kontrak mercenary terbuka + cek siapa yang berhak melakukan bid (`MU_ID` atau argumen nama MU). |
| `/mercdmg <country> [opponent]` | `!mercdmg <negara> [vs <negara2>]` | Estimasi sisa damage kontrak mercenary yang belum masuk per kubu & proyeksi pemenang ronde. |

---

## 🚀 Cara Menjalankan Bot

1. **Siapkan Bot Discord di Developer Portal:**
   - Buka [Discord Developer Portal](https://discord.com/developers/applications) → **New Application**.
   - Masuk ke menu **Bot**:
     - Salin **Bot Token** ke `DISCORD_TOKEN` di file `.env`.
     - Aktifkan **Message Content Intent** (agar Prefix Command seperti `!spy` berjalan).
   - Masuk ke menu **OAuth2**:
     - Salin **Client ID** ke `DISCORD_CLIENT_ID` di file `.env`.
     - Undang bot ke server Anda dengan scope `bot` + `applications.commands` dan permission `Send Messages`, `Embed Links`, `Attach Files`, `Manage Messages`.

2. **Cek Konfigurasi `.env`:**
   Token API WarEra Anda sudah dikonfigurasi di `.env` menggunakan endpoint resmi `https://api2.warera.io/trpc` (catatan: `api4.warera.io` menolak API token dengan HTTP 403 dan mewajibkan `api2.warera.io`).

3. **Daftarkan Slash Commands ke Discord:**
   ```bash
   npm run deploy
   ```

4. **Jalankan Bot:**
   ```bash
   npm start
   ```
