// Describe API provenance without equating a reachable model with live observations.
export function provenance(health) {
  const mode = String(health?.mode_data ?? '').toLowerCase();
  if (mode === 'simulated') return { source: 'Demo API', data: 'Simulasi' };
  if (mode === 'precomputed') return { source: 'Demo API', data: 'Prakomputasi' };
  return { source: 'Output API', data: 'Asal belum terverifikasi' };
}

export function windowSummary(summary) {
  const top = summary?.ranking?.[0];
  if (!summary) return 'Ringkasan belum tersedia.';
  return `Dari ${summary.total_cells} sel, ${summary.high_risk_cells} berkategori risiko tinggi atau sangat tinggi, termasuk ${summary.predicted_hotspots} sel berkategori sangat tinggi. ` +
    (top ? `${top.name} memiliki rata-rata skor tertinggi (${top.avg_score.toFixed(2)}). ` : '') +
    'Angka ini merangkum satu jendela tujuh hari, bukan hitungan kejadian atau prediksi per hari.';
}

// The returned payload has one probability per cell, not a daily time series.
// Restrict answers to available structured fields rather than repeat unsupported
// day-specific, weather, legal, or safety claims from the generative endpoint.
export function answerFromWindow(question, summary) {
  const q = question.trim().toLowerCase();
  const answer = text => ({ answer: text, source: 'ringkasan data' });
  if (!summary) return answer('Data belum tersedia.');
  if (/harian|hari (ke|apa|mana)|besok|lusa|tanggal|puncak|tren|t\s*\+\s*\d|daily|tomorrow|peak/.test(q)) {
    return answer('Data ini berisi satu probabilitas per sel untuk seluruh jendela tujuh hari. Waktu kejadian, puncak harian, dan tren antarhari tidak tersedia.');
  }
  if (/cuaca|hujan|suhu|angin|lembap|regulasi|undang|hukum|tindakan|evakuasi|weather|law/.test(q)) {
    return answer('Data yang ditampilkan tidak cukup untuk menjawab pertanyaan cuaca, regulasi, atau tindakan lapangan. Tampilan ini adalah demo risiko per sel.');
  }
  if (/terendah|paling rendah|aman|lowest|safest/.test(q) && summary.ranking?.length) {
    const low = summary.ranking.reduce((a,b) => a.avg_score <= b.avg_score ? a : b);
    return answer(`${low.name} memiliki rata-rata skor terendah (${low.avg_score.toFixed(2)}) dalam data ini. Skor rendah bukan jaminan aman.`);
  }
  const region = summary.ranking?.find(r => q.includes(r.name.toLowerCase()));
  if (region) return answer(`${region.name}: rata-rata skor ${region.avg_score.toFixed(2)}, dengan ${region.high_risk_cells} dari ${region.total_cells} sel berkategori tinggi atau sangat tinggi untuk seluruh jendela tujuh hari.`);
  if (/ringkas|berapa|tertinggi|paling tinggi|risiko|summary|highest|risk/.test(q)) return answer(windowSummary(summary));
  return answer('Tanyakan jumlah sel, ringkasan risiko, atau nama kabupaten dalam data ini. Prediksi harian dan saran operasional tidak tersedia.');
}
