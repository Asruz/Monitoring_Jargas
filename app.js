/* Aplikasi Monitoring & Segmentasi Pelanggan Gas Kota — Proyek 1 Magang PGN
 * Semua data berasal dari data/dashboard.json (agregat) dan model/*.json.
 * Prediksi segmen dijalankan di browser: K-Means (centroid) + JST TensorFlow.js. */
"use strict";

const PAL = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString("id-ID"));
const pct = (a, b) => (b ? (a / b) * 100 : 0);
const $ = (s) => document.querySelector(s);
// keamanan (temuan MK 5, OWASP A03): semua teks dari data di-escape sebelum disisipkan sebagai HTML
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let D, KM, JST, tfModel, WCOL = {}, charts = {}, map, mapLayer, wil = "SEMUA";

Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
Chart.defaults.color = "#52514e";
Chart.defaults.borderColor = "#ecebe7";
Chart.defaults.plugins.legend.labels.boxWidth = 12;
Chart.defaults.maintainAspectRatio = false;
Chart.defaults.interaction = { mode: "index", intersect: false };

const SEG_COL = { "Aktif Baru": PAL[2], "Aktif Lama": PAL[5], "Hampir Aktif": PAL[0], "Calon Baru": PAL[6],
  "Tertahan Awal": PAL[3], "Berisiko/Hilang": PAL[7], "Tidak Lanjut (tanpa ID)": "#9a9994" };
const SEG_AKSI = {
  "Aktif Baru": "Retensi awal: edukasi pemakaian aman, respons cepat bila ada gas mati/bocor.",
  "Aktif Lama": "Retensi & pemeliharaan rutin (rekondisi, cek kebocoran), jaga kepuasan.",
  "Hampir Aktif": "PRIORITAS: percepat jadwal SR → Gas In; pantau antrean konstruksi.",
  "Calon Baru": "Jadwalkan tagging & sosialisasi; pastikan berkas lengkap.",
  "Tertahan Awal": "Follow-up lapangan: cek kendala jaringan/berkas sebelum berubah menjadi batal.",
  "Berisiko/Hilang": "Win-back selektif; catat alasan batal untuk perbaikan program.",
  "Tidak Lanjut (tanpa ID)": "Analisis alasan batal; fokuskan sosialisasi di lokasi yang sudah ada jaringan.",
};
const KL_DESC = {
  "Tahap Awal": "Baru sampai BBG/BAKKP, belum Gas In.",
  "Pelanggan Aktif": "Sebagian besar sudah Gas In (≈95%).",
  "Progres Cepat": "Sangat baru bergerak, sedang di tahap SK/SR.",
  "Daya Tinggi": "Daya ≥ 2.200 VA, potensi pemakaian besar (mayoritas Gresik Utara).",
};

async function init() {
  [D, KM, JST] = await Promise.all(["data/dashboard.json", "model/kmeans_rfm.json", "model/jst_klaster.json"]
    .map((u) => fetch(u).then((r) => r.json())));
  D.wilayah.forEach((w, i) => (WCOL[w] = PAL[i]));
  $("#cutoff").textContent = new Date(D.meta.cutoff).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const sel = $("#fWil");
  sel.innerHTML = `<option value="SEMUA">Semua wilayah</option>` + D.wilayah.map((w) => `<option>${esc(w)}</option>`).join("");
  sel.onchange = () => { wil = sel.value; renderAll(); };
  document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  renderAll();
  initPrediksi();
}

function showTab(id) {
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === id));
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("active", s.id === id));
  if (id === "peta") renderMap();
}

function chart(id, cfg) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), cfg);
}
const wils = () => (wil === "SEMUA" ? D.wilayah : [wil]);
const sumW = (obj) => obj[wils()[0]].map((_, i) => wils().reduce((s, w) => s + obj[w][i], 0));

function renderAll() { renderKPI(); renderKum(); renderFunnel(); renderGasin(); renderKel(); renderSeg(); renderBatal(); if ($("#peta").classList.contains("active")) renderMap(); }

/* ------------------------------------------------------------------ Ringkasan */
function renderKPI() {
  const k = D.kpi[wil];
  const tgtCut = wil === "SEMUA" ? D.meta.target_sd_bbg_terakhir : null;
  const blnBBG = new Date(D.meta.bbg_terakhir + "-01").toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  const tiles = [
    ["Pendaftar (FID)", fmt(k.pendaftar), `${fmt(k.punya_id)} punya ID pelanggan`],
    ["BBG terbit", fmt(k.bbg), `${pct(k.bbg, k.target).toFixed(1)}% dari target 2025–2026 (${fmt(k.target)})`, pct(k.bbg, k.target)],
    ["Sudah Gas In", fmt(k.gasin), `${pct(k.gasin, k.bbg).toFixed(1)}% dari BBG terbit`, pct(k.gasin, k.bbg)],
    ["Sedang konstruksi", fmt(k.tagging - k.gasin), "sudah tagging, belum Gas In"],
    ["Batal / gagal / tak merespons", fmt(k.batal), `${pct(k.batal, k.pendaftar).toFixed(1)}% dari pendaftar`],
  ];
  $("#kpis").innerHTML = tiles.map(([l, v, n, b]) => `<div class="kpi"><div class="lbl">${l}</div><div class="val">${v}</div>
    <div class="note">${n}</div>${b != null ? `<div class="bar"><span style="width:${Math.min(b, 100)}%"></span></div>` : ""}</div>`).join("");
  $("#hintTarget").textContent = tgtCut
    ? `Data BBG tercatat s.d. ${blnBBG}. Target kumulatif s.d. ${blnBBG}: ${fmt(tgtCut)}; realisasi ${fmt(k.bbg)} (${pct(k.bbg, tgtCut).toFixed(1)}%).`
    : `Data BBG tercatat s.d. ${blnBBG}. Target bulanan hanya tersedia untuk total area; target ${wil} 2025–2026: ${fmt(k.target)}.`;
}

function renderKum() {
  const B = D.bulanan, real = sumW(B.bbg);
  const iLast = B.bulan.indexOf(D.meta.bbg_terakhir);
  let c = 0; const kum = real.map((v, i) => (i <= iLast ? (c += v) : null));
  let t = 0; const tk = B.target.map((v) => (t += v));
  const labels = B.bulan.map((m) => new Date(m + "-01").toLocaleDateString("id-ID", { month: "short", year: "2-digit" }));
  const ds = [{ label: "Realisasi BBG kumulatif", data: kum, borderColor: PAL[0], backgroundColor: PAL[0], borderWidth: 2, pointRadius: 0, pointHoverRadius: 5 }];
  if (wil === "SEMUA") ds.push({ label: "Target kumulatif", data: tk, borderColor: "#8a8984", borderDash: [6, 4], borderWidth: 2, pointRadius: 0, pointHoverRadius: 5 });
  chart("cKum", { type: "line", data: { labels, datasets: ds },
    options: { scales: { y: { beginAtZero: true, ticks: { callback: (v) => fmt(v) } } },
      plugins: { tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${fmt(x.raw)}` } } } } });
}

function renderFunnel() {
  const k = D.kpi[wil];
  const st = [["BBG terbit", k.bbg], ["Tagging", k.tagging], ["SK", k.sk], ["SR", k.sr], ["Gas In", k.gasin]];
  chart("cFunnel", { type: "bar", data: { labels: st.map((s) => s[0]),
      datasets: [{ data: st.map((s) => s[1]), backgroundColor: PAL[0], borderRadius: 4, barPercentage: .7 }] },
    options: { indexAxis: "y", plugins: { legend: { display: false },
        tooltip: { callbacks: { label: (x) => `${fmt(x.raw)} pelanggan (${pct(x.raw, k.bbg).toFixed(1)}% dari BBG)` } } },
      scales: { x: { beginAtZero: true, suggestedMax: k.bbg * 1.1, ticks: { callback: (v) => fmt(v) } }, y: { grid: { display: false } } } },
    plugins: [{ id: "lbl", afterDatasetsDraw(c) { const { ctx } = c; ctx.save(); ctx.font = "12px system-ui"; ctx.fillStyle = "#0b0b0b";
      c.getDatasetMeta(0).data.forEach((b, i) => ctx.fillText(` ${pct(st[i][1], k.bbg).toFixed(0)}%`, b.x + 2, b.y + 4)); ctx.restore(); } }] });
}

function renderGasin() {
  const B = D.bulanan;
  const labels = B.bulan.map((m) => new Date(m + "-01").toLocaleDateString("id-ID", { month: "short", year: "2-digit" }));
  chart("cGasin", { type: "bar", data: { labels, datasets: wils().map((w) => ({ label: w, data: B.gasin[w], backgroundColor: WCOL[w], borderRadius: 3, borderColor: "#fff", borderWidth: { top: 2 } })) },
    options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true } },
      plugins: { legend: { display: wils().length > 1 } } } });
}

/* ------------------------------------------------------------------ Kelurahan */
let kelSort = { key: "prioritas", asc: false };
function renderKel() {
  const cols = [["wilayah", "Wilayah"], ["kelurahan", "Kelurahan"], ["target", "Target"], ["bbg", "BBG"], ["pct_bbg_target", "% BBG/target"],
    ["gasin", "Gas In"], ["pct_gasin", "% Gas In"], ["hampir_aktif", "Hampir Aktif"], ["tertahan", "Tertahan Awal"], ["batal", "Batal"], ["prioritas", "Skor prioritas"]];
  const q = ($("#qKel").value || "").toUpperCase();
  let rows = D.kelurahan.filter((r) => (wil === "SEMUA" || r.wilayah === wil) && r.kelurahan && r.kelurahan.includes(q))
    .map((r) => ({ ...r, prioritas: r.hampir_aktif + r.tertahan }));
  rows.sort((a, b) => { const x = a[kelSort.key] ?? -1, y = b[kelSort.key] ?? -1; return (x > y ? 1 : x < y ? -1 : 0) * (kelSort.asc ? 1 : -1); });
  const maxP = Math.max(...rows.map((r) => r.prioritas), 1);
  $("#tKel thead").innerHTML = "<tr>" + cols.map(([k, l]) => `<th data-k="${k}" class="${kelSort.key === k ? "sorted" + (kelSort.asc ? " asc" : "") : ""}">${l}</th>`).join("") + "</tr>";
  $("#tKel tbody").innerHTML = rows.map((r) => "<tr>" + cols.map(([k]) => {
    let v = r[k];
    if (k === "pct_bbg_target") { if (v == null) return "<td class='muted'>–</td>";
      const c = v >= 100 ? "#d9f2e6" : v >= 70 ? "#fff1cc" : "#fde2dd"; return `<td><span class="pill" style="background:${c}">${v.toFixed(0)}%</span></td>`; }
    if (k === "pct_gasin") return `<td>${v.toFixed(1)}%</td>`;
    if (k === "prioritas") return `<td><span class="pill" style="background:rgba(42,120,214,${0.12 + 0.6 * v / maxP})">${fmt(v)}</span></td>`;
    return `<td>${typeof v === "number" ? fmt(v) : esc(v)}</td>`;
  }).join("") + "</tr>").join("");
  document.querySelectorAll("#tKel th").forEach((th) => (th.onclick = () => {
    kelSort = { key: th.dataset.k, asc: kelSort.key === th.dataset.k ? !kelSort.asc : false }; renderKel(); }));
}
document.addEventListener("input", (e) => { if (e.target.id === "qKel") renderKel(); });

/* ------------------------------------------------------------------ Segmen */
function renderSeg() {
  const S = D.segmen, K = D.klaster;
  const stacked = (labels, obj) => ({ labels, datasets: wils().map((w) => ({ label: w, data: obj[w], backgroundColor: WCOL[w], borderColor: "#fff", borderWidth: 1, borderRadius: 3 })) });
  const opt = { indexAxis: "y", scales: { x: { stacked: true, beginAtZero: true, ticks: { callback: (v) => fmt(v) } }, y: { stacked: true, grid: { display: false } } },
    plugins: { legend: { display: wils().length > 1 }, tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${fmt(x.raw)}` } } } };
  chart("cSeg", { type: "bar", data: stacked(S.urutan, S.per_wilayah), options: opt });
  chart("cKlaster", { type: "bar", data: stacked(K.urutan, K.per_wilayah), options: opt });
  const tot = sumW(S.per_wilayah);
  $("#aksi").innerHTML = S.urutan.map((s, i) => `<div style="--c:${SEG_COL[s]}"><b>${s}</b><span class="n">${fmt(tot[i])} pelanggan</span><p>${SEG_AKSI[s]}</p></div>`).join("");
}

/* ------------------------------------------------------------------ Batal & keluhan */
function renderBatal() {
  const B = D.batal, data = wil === "SEMUA" ? B.total : B.per_wilayah[wil];
  $("#hintBatal").textContent = `${fmt(data.reduce((a, b) => a + b, 0))} catatan calon pelanggan batal` + (wil === "SEMUA" ? " (termasuk yang tidak terhubung ke wilayah)" : "");
  chart("cBatal", { type: "bar", data: { labels: B.alasan, datasets: [{ data, backgroundColor: B.alasan.map((a) => (a === "LAINNYA" ? "#b8b7b1" : PAL[1])), borderRadius: 4 }] },
    options: { indexAxis: "y", plugins: { legend: { display: false } }, scales: { y: { grid: { display: false } } } } });
  const K = D.keluhan, n = Math.min(8, K.jenis.length);
  chart("cKeluhan", { type: "bar", data: { labels: K.jenis.slice(0, n), datasets: [{ label: "Jumlah keluhan", data: K.jumlah.slice(0, n), backgroundColor: PAL[0], borderRadius: 4 }] },
    options: { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: {
      label: (x) => `${fmt(x.raw)} keluhan • median selesai ${K.durasi_median[x.dataIndex]} hari` } } }, scales: { y: { grid: { display: false } } } } });
}

/* ------------------------------------------------------------------ Peta */
function renderMap() {
  if (!map) {
    map = L.map("map").setView([-7.25, 112.68], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "© OpenStreetMap" }).addTo(map);
    const steps = [[0, "#cde2fb"], [20, "#86b6ef"], [40, "#3987e5"], [60, "#1c5cab"], [80, "#0d366b"]];
    $("#mapLegend").innerHTML = "% sudah Gas In: " + steps.map(([v, c], i) => `<span><i style="background:${c}"></i>${v}${i < 4 ? "–" + steps[i + 1][0] : "+"}%</span>`).join("");
  }
  setTimeout(() => map.invalidateSize(), 50);
  if (mapLayer) mapLayer.remove();
  const col = (p) => (p >= 80 ? "#0d366b" : p >= 60 ? "#1c5cab" : p >= 40 ? "#3987e5" : p >= 20 ? "#86b6ef" : "#cde2fb");
  const pts = D.peta.filter((p) => wil === "SEMUA" || p[4] === wil);
  mapLayer = L.layerGroup(pts.map(([la, lo, t, g, w]) => L.circleMarker([la, lo], { radius: 3 + Math.sqrt(t) / 2.2, color: "#fff", weight: 1.5,
    fillColor: col(pct(g, t)), fillOpacity: .9 }).bindTooltip(`${esc(w)}<br>${fmt(t)} titik • ${fmt(g)} Gas In (${pct(g, t).toFixed(0)}%)`))).addTo(map);
  if (pts.length) map.fitBounds(L.latLngBounds(pts.map((p) => [p[0], p[1]])).pad(0.05));
}

/* ------------------------------------------------------------------ Prediksi */
async function initPrediksi() {
  $("#pWil").innerHTML = D.wilayah.map((w) => `<option>${esc(w)}</option>`).join("");
  $("#pDaya").innerHTML = [450, 900, 1300, 2200, 3500, 4400, 5500, 6600, 7700, 10600].map((v) => `<option ${v === 1300 ? "selected" : ""}>${v}</option>`).join("");
  $("#formPred [name=tgl]").value = "2026-06-01";
  // bangun JST di TensorFlow.js dari bobot hasil training Keras
  tfModel = tf.sequential();
  JST.layers.forEach((L, i) => tfModel.add(tf.layers.dense({ units: L.units, activation: L.activation, ...(i === 0 ? { inputShape: [JST.input_dim] } : {}) })));
  tfModel.layers.forEach((L, i) => L.setWeights([tf.tensor2d(JST.layers[i].kernel), tf.tensor1d(JST.layers[i].bias)]));
  // verifikasi: prediksi browser harus sama dengan prediksi Keras pada contoh uji
  const p = tfModel.predict(tf.tensor2d(JST.uji_contoh.x)).arraySync();
  const diff = Math.max(...p.flatMap((r, i) => r.map((v, j) => Math.abs(v - JST.uji_contoh.prob[i][j]))));
  $("#modelInfo").textContent = `Model siap: K-Means (k=${KM.centroid.length}) + JST ${JST.layers.map((l) => l.units).join("-")} di TensorFlow.js ` +
    `(${tf.getBackend()}), akurasi uji ${(JST.akurasi_uji * 100).toFixed(1)}%, selisih vs Keras ${diff.toExponential(1)}.`;
  $("#formPred").onsubmit = (e) => { e.preventDefault(); prediksi(new FormData(e.target)); };
}

function prediksi(fd) {
  const cutoff = new Date(KM.cutoff), tgl = new Date(fd.get("tgl"));
  const rec = Math.max(0, Math.round((cutoff - tgl) / 864e5));
  const tahap = fd.getAll("t"), F = tahap.length, daya = +fd.get("daya"), fid = fd.get("fid");
  const raw = [Math.log1p(rec), F, Math.log(daya)];
  const x = raw.map((v, i) => (v - KM.scaler_mean[i]) / KM.scaler_std[i]);
  const dist = KM.centroid.map((c) => c.reduce((s, cj, j) => s + (x[j] - cj) ** 2, 0));
  const kmIdx = dist.indexOf(Math.min(...dist));
  const prob = tfModel.predict(tf.tensor2d([x])).arraySync()[0];
  const jIdx = prob.indexOf(Math.max(...prob));
  // skor RFM & segmen (aturan sama dengan notebook MK 1)
  const q = KM.recency_kuintil;
  const R = rec <= q[0] ? 5 : rec <= q[1] ? 4 : rec <= q[2] ? 3 : rec <= q[3] ? 2 : 1;
  const Fs = [1, 1, 2, 3, 3, 4, 5][F], M = daya <= 450 ? 1 : daya <= 900 ? 2 : daya <= 1300 ? 3 : daya <= 2200 ? 4 : 5;
  const gas = tahap.includes("gasin");
  let seg;
  if (["BATAL", "FAILED", "NO RESPONSE"].includes(fid)) seg = "Berisiko/Hilang";
  else if (Fs === 5 || gas) seg = R >= 3 ? "Aktif Baru" : "Aktif Lama";
  else if (Fs >= 3) seg = "Hampir Aktif";
  else seg = R >= 3 ? "Calon Baru" : "Tertahan Awal";
  const names = KM.nama_klaster;
  $("#hasilIsi").innerHTML = `
    <p>Segmen RFM</p><span class="seg-badge" style="background:${SEG_COL[seg]}">${seg}</span>
    <div class="rfm"><div>R<b>${R}</b><span class="muted">${fmt(rec)} hari</span></div><div>F<b>${Fs}</b><span class="muted">${F} tahap</span></div><div>M<b>${M}</b><span class="muted">${fmt(daya)} VA</span></div></div>
    <p><b>Klaster:</b> ${names[jIdx]} — ${KL_DESC[names[jIdx]] || ""}
      <br><span class="muted">K-Means (centroid terdekat): ${names[kmIdx]} ${kmIdx === jIdx ? "✓ sama dengan JST" : "• berbeda dengan JST"}</span></p>
    <div class="prob">${prob.map((p, i) => `<span>${names[i]}</span><div class="track"><span style="width:${(p * 100).toFixed(1)}%;background:${PAL[i]}"></span></div><span>${(p * 100).toFixed(1)}%</span>`).join("")}</div>
    <div class="rekom"><b>Aksi yang disarankan:</b> ${SEG_AKSI[seg]}</div>`;
}

/* ------------------------------------------------------------------ PWA */
let deferred;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; $("#btnInstall").hidden = false; });
$("#btnInstall").onclick = async () => { if (deferred) { deferred.prompt(); deferred = null; $("#btnInstall").hidden = true; } };
if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js");
const setOff = () => ($("#offline").hidden = navigator.onLine);
window.addEventListener("online", setOff); window.addEventListener("offline", setOff); setOff();

init().catch((e) => { document.querySelector("main").innerHTML = `<div class="card">Gagal memuat data: ${esc(e.message)}. Jalankan lewat web server (lihat README), bukan dibuka langsung sebagai file.</div>`; });
