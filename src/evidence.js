// Utilitas status sumber data, pemformatan angka Indonesia, sistem koordinat (CRS),
// normalisasi pemicu risiko (/api/explainability), dan saran pertanyaan kontekstual.

export function formatIntID(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return (Object.is(rounded, -0) ? 0 : rounded).toLocaleString("id-ID");
}

export function formatDecID(value, decimals = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const threshold = 0.5 * Math.pow(10, -decimals);
  const clean = Math.abs(value) < threshold ? 0 : value;
  return clean.toLocaleString("id-ID", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatPctID(value, decimals = 1) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${formatDecID(value, decimals)}%`;
}

export function localizeDecimalString(text) {
  const str = String(text ?? "").trim();
  if (!str || str.includes(",")) return str;
  /* Lokalisasi hanya angka desimal tunggal (mis. "-0.42", "+2.4 m"), biarkan format ribuan/versi utuh */
  return str.replace(/^([+-]?\d+)\.(\d+)(\s*(?:%|°C|mm|cm|m|km))?$/i, "$1,$2$3");
}

export function provenance(health, error) {
  if (error) {
    return { label: "Koneksi terputus", mode: "Terputus", tone: "offline" };
  }
  if (!health) {
    return { label: "Menghubungkan…", mode: "Memuat", tone: "loading" };
  }
  const mode = String(health?.mode_data ?? "").trim().toLowerCase();
  if (mode === "simulated") {
    return { label: "Data Simulasi", mode: "Simulasi", tone: "sim" };
  }
  if (mode === "precomputed") {
    return { label: "Data Prakomputasi", mode: "Prakomputasi", tone: "ok" };
  }
  if (mode === "live" || mode === "operational" || mode === "production") {
    return { label: "Data Aktual", mode: "Aktual", tone: "ok" };
  }
  return { label: "Terhubung", mode: mode ? String(health.mode_data) : "Terhubung", tone: "ok" };
}

export const SOURCE_LABELS = {
  llm: "Ringkasan AI",
  template: "Data Ringkas",
  placeholder: "Simulasi",
  shap: "SHAP",
  model: "Model",
};

export function formatSourceLabel(source) {
  if (!source) return null;
  const key = String(source).trim().toLowerCase();
  return SOURCE_LABELS[key] ?? String(source);
}

/* -------------------------------------------------------------------------
   Proyeksi Ellipsoidal Albers Conic Equal-Area Indonesia (Snyder 1987, WGS84)
   Persis sesuai definisi grid backend:
   +proj=aea +lat_1=-5 +lat_2=-1 +lat_0=2 +lon_0=113 +x_0=0 +y_0=0 +ellps=WGS84 +units=m
   ------------------------------------------------------------------------- */
const A_WGS84 = 6378137.0;
const F_WGS84 = 1.0 / 298.257223563;
const E2_WGS84 = 2 * F_WGS84 - F_WGS84 * F_WGS84;
const E_WGS84 = Math.sqrt(E2_WGS84);

function albersM(phi) {
  const s = Math.sin(phi);
  return Math.cos(phi) / Math.sqrt(1.0 - E2_WGS84 * s * s);
}

function albersQ(phi) {
  const s = Math.sin(phi);
  return (
    (1.0 - E2_WGS84) *
    (s / (1.0 - E2_WGS84 * s * s) -
      (1.0 / (2.0 * E_WGS84)) * Math.log((1.0 - E_WGS84 * s) / (1.0 + E_WGS84 * s)))
  );
}

const PHI1 = (-5.0 * Math.PI) / 180;
const PHI2 = (-1.0 * Math.PI) / 180;
const PHI0 = (2.0 * Math.PI) / 180;
const LAM0 = (113.0 * Math.PI) / 180;
const M1 = albersM(PHI1);
const M2 = albersM(PHI2);
const Q0 = albersQ(PHI0);
const Q1 = albersQ(PHI1);
const Q2 = albersQ(PHI2);
const N_AEA = (M1 * M1 - M2 * M2) / (Q2 - Q1);
const C_AEA = M1 * M1 + N_AEA * Q1;
const RHO0_AEA = (A_WGS84 * Math.sqrt(C_AEA - N_AEA * Q0)) / N_AEA;

export function albersForward(lonDeg, latDeg) {
  const lam = (lonDeg * Math.PI) / 180;
  const phi = (latDeg * Math.PI) / 180;
  const q = albersQ(phi);
  const inside = Math.max(0, C_AEA - N_AEA * q);
  const rho = (A_WGS84 * Math.sqrt(inside)) / N_AEA;
  const theta = N_AEA * (lam - LAM0);
  return [rho * Math.sin(theta), RHO0_AEA - rho * Math.cos(theta)];
}

export function albersInverse(x, y) {
  const sign = N_AEA >= 0 ? 1.0 : -1.0;
  const dy = RHO0_AEA - y;
  const rho = sign * Math.hypot(x, dy);
  const theta = Math.atan2(sign * x, sign * dy);
  const lam = LAM0 + theta / N_AEA;
  const q = (C_AEA - Math.pow((rho * N_AEA) / A_WGS84, 2)) / N_AEA;
  let phi = Math.asin(Math.max(-1.0, Math.min(1.0, q / 2.0)));
  for (let i = 0; i < 6; i++) {
    const sp = Math.sin(phi);
    const oneE2 = 1.0 - E2_WGS84 * sp * sp;
    const cosP = Math.cos(phi);
    if (Math.abs(cosP) < 1e-12) break;
    phi +=
      ((oneE2 * oneE2) / (2.0 * cosP)) *
      (q / (1.0 - E2_WGS84) -
        sp / oneE2 +
        (1.0 / (2.0 * E_WGS84)) * Math.log((1.0 - E_WGS84 * sp) / (1.0 + E_WGS84 * sp)));
  }
  return [(lam * 180) / Math.PI, (phi * 180) / Math.PI];
}

/* -------------------------------------------------------------------------
   Deteksi CRS ketat dari metadata /api/grid/meta.
   Mendukung:
   1. Indonesia Albers Equal-Area Conic (meter) -> konversi eksak lon/lat <-> meter
   2. Proyeksi metrik umum (UTM / meter lainnya) -> scale bar 50 km akurat tanpa derajat
   3. Derajat geografis (WGS84 / EPSG:4326) -> derajat & scale bar busur WGS84
   ------------------------------------------------------------------------- */
export function detectGridCRS(meta) {
  if (
    !meta ||
    !Number.isFinite(meta.cell) ||
    meta.cell <= 0 ||
    !Number.isFinite(meta.minx) ||
    !Number.isFinite(meta.miny) ||
    !Number.isFinite(meta.cols) ||
    !Number.isFinite(meta.rows)
  ) {
    return {
      type: "unknown",
      hasGeoTransform: false,
      metersPerUnitX: null,
      metersPerUnitY: null,
      lonLatToGrid: null,
      gridToLonLat: null,
    };
  }

  const crsText = String(meta.crs ?? meta.epsg ?? meta.srid ?? "").trim().toLowerCase();
  const unitText = String(meta.units ?? meta.unit ?? "").trim().toLowerCase();
  const maxX = meta.minx + meta.cols * meta.cell;
  const maxY = meta.miny + meta.rows * meta.cell;

  // 1. Periksa proyeksi metrik / UTM / Albers Equal-Area lebih dulu
  const explicitAlbersId = /\+proj=aea/.test(crsText) && /lon_0=113/.test(crsText);
  const explicitOtherMeters =
    !explicitAlbersId &&
    (/3264[6-9]|3274[6-9]|utm|\+units=m\b|\bmeter\b|\bmetre\b|6933|3857|cea|equal.?area|\+proj=(?!longlat|latlong)[a-z0-9_]+/.test(
      crsText
    ) ||
      unitText === "m" ||
      unitText === "meter" ||
      unitText === "meters");

  const projectedMeterCoords =
    !crsText &&
    !unitText &&
    meta.cell >= 500 &&
    meta.cell <= 25000 &&
    (Math.abs(meta.minx) >= 50000 || Math.abs(meta.miny) >= 50000);

  if (explicitAlbersId || projectedMeterCoords) {
    // Verifikasi apakah kotak batas inverse-Albers tepat berada di wilayah Riau
    const [swLon, swLat] = albersInverse(meta.minx, meta.miny);
    const [neLon, neLat] = albersInverse(maxX, maxY);
    const matchesRiauAlbers =
      swLon >= 98.5 &&
      neLon <= 105.5 &&
      swLat >= -2.5 &&
      neLat <= 3.8 &&
      neLon > swLon &&
      neLat > swLat;

    if (explicitAlbersId || matchesRiauAlbers) {
      return {
        type: "albers_id",
        hasGeoTransform: true,
        metersPerUnitX: 1,
        metersPerUnitY: 1,
        lonLatToGrid: albersForward,
        gridToLonLat: albersInverse,
      };
    }
  }

  if (explicitOtherMeters || projectedMeterCoords) {
    return {
      type: "metric",
      hasGeoTransform: false,
      metersPerUnitX: 1,
      metersPerUnitY: 1,
      lonLatToGrid: null,
      gridToLonLat: null,
    };
  }

  // 2. Periksa derajat geografis dengan batas koordinat valid [-180..180, -90..90]
  const withinDegreeBounds =
    meta.minx >= -180 &&
    maxX <= 180 &&
    meta.miny >= -90 &&
    maxY <= 90 &&
    meta.cell > 0 &&
    meta.cell <= 5;

  const explicitGeo =
    withinDegreeBounds &&
    (/4326|crs84|\+proj=(longlat|latlong)|\bgeographic\b|^wgs84$/.test(crsText) ||
      unitText === "deg" ||
      unitText === "degree" ||
      unitText === "degrees");

  const plausibleDegrees =
    !crsText &&
    !unitText &&
    meta.cell >= 0.005 &&
    meta.cell <= 0.5 &&
    meta.minx >= 94 &&
    maxX <= 142 &&
    meta.miny >= -12 &&
    maxY <= 8;

  if (explicitGeo || plausibleDegrees) {
    const midLatRad = ((meta.miny + maxY) / 2) * (Math.PI / 180);
    const sinLat = Math.sin(midLatRad);
    const denom = Math.sqrt(1 - E2_WGS84 * sinLat * sinLat);
    const metersPerDegLon = ((Math.PI / 180) * A_WGS84 * Math.cos(midLatRad)) / denom;
    const metersPerDegLat = ((Math.PI / 180) * A_WGS84 * (1 - E2_WGS84)) / Math.pow(denom, 3);
    return {
      type: "geographic",
      hasGeoTransform: true,
      metersPerUnitX: metersPerDegLon,
      metersPerUnitY: metersPerDegLat,
      lonLatToGrid: (lon, lat) => [lon, lat],
      gridToLonLat: (x, y) => [x, y],
    };
  }

  return {
    type: "unknown",
    hasGeoTransform: false,
    metersPerUnitX: null,
    metersPerUnitY: null,
    lonLatToGrid: null,
    gridToLonLat: null,
  };
}

export function formatLat(lat, decimals = 2) {
  if (!Number.isFinite(lat)) return "";
  const fmt = (v) => v.toFixed(decimals).replace(".", ",");
  if (Math.abs(lat) < Math.pow(10, -decimals) / 2) return `${fmt(0)}°`;
  return `${fmt(Math.abs(lat))}°${lat > 0 ? "LU" : "LS"}`;
}

export function formatLon(lon, decimals = 2) {
  if (!Number.isFinite(lon)) return "";
  const fmt = (v) => v.toFixed(decimals).replace(".", ",");
  return `${fmt(Math.abs(lon))}°${lon >= 0 ? "BT" : "BB"}`;
}

export function formatGeoPair(lon, lat) {
  return `${formatLat(lat, 2)} · ${formatLon(lon, 2)}`;
}

export function formatCellCode(cellIdx, withWord = true) {
  const raw = String(cellIdx ?? "").trim();
  if (!raw) return "";
  const isNumeric = /^\d+$/.test(raw);
  if (isNumeric) return withWord ? `Sel #${raw}` : `#${raw}`;
  return withWord ? `Sel ${raw}` : raw;
}

/* -------------------------------------------------------------------------
   Normalisasi respons GET /api/explainability/{cell_idx}.
   Mendukung bentuk array maupun objek dictionary dari backend (mis.
   { factors: { rainfall_anomaly_pct: -43, soil_moisture_pct: 16, peat_fraction: 0.24 } }).
   ------------------------------------------------------------------------- */
const KNOWN_FACTOR_LABELS = {
  rainfall_anomaly_pct: "Anomali Hujan",
  soil_moisture_pct: "Kelembapan Tanah",
  peat_fraction: "Proporsi Gambut",
  peat_depth_m: "Kedalaman Gambut",
  hotspot_count_14d: "Titik Panas 14 Hari",
  precipitation_14d_mm: "Curah Hujan 14 Hari",
  temperature_c: "Suhu Permukaan",
};

function humanizeFeatureName(raw) {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  const lower = str.toLowerCase();
  if (KNOWN_FACTOR_LABELS[lower]) return KNOWN_FACTOR_LABELS[lower];
  if (str.includes(" ")) return str;
  return str
    .replace(/_(pct|mm|cm|m|c|km)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function normalizeExplainability(payload) {
  if (!payload || typeof payload !== "object") return null;

  let rawList = null;
  const candidate =
    payload.factors ??
    payload.drivers ??
    payload.features ??
    payload.top_factors ??
    payload.top_features ??
    payload.explanations ??
    payload.items ??
    (Array.isArray(payload) ? payload : null);

  if (Array.isArray(candidate)) {
    rawList = candidate;
  } else if (candidate && typeof candidate === "object") {
    rawList = Object.entries(candidate).map(([rawKey, value]) =>
      value && typeof value === "object" ? { rawKey, ...value } : { rawKey, name: rawKey, value }
    );
  } else {
    const dict = payload.contributions ?? payload.feature_importances ?? payload.shap_values;
    if (dict && typeof dict === "object" && !Array.isArray(dict)) {
      rawList = Object.entries(dict).map(([rawKey, value]) => ({ rawKey, name: rawKey, value }));
    }
  }

  if (!Array.isArray(rawList) || rawList.length === 0) return null;

  const parsed = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== "object") continue;

    const rawKey = String(
      item.rawKey ?? item.feature ?? item.variable ?? item.name ?? item.factor ?? item.label ?? ""
    ).trim();
    const rawName = item.label ?? item.name ?? item.feature ?? item.factor ?? item.variable ?? rawKey;
    const label = humanizeFeatureName(rawName);
    if (!label) continue;

    const keyLower = rawKey.toLowerCase();
    const isPct = /_pct$|percent/.test(keyLower);
    const isFraction = /fraction|_frac$/.test(keyLower);

    const candidates = [
      item.importance,
      item.impact,
      item.contribution,
      item.shap_value,
      item.weight,
      item.score,
      typeof item.value === "number" ? item.value : undefined,
    ];
    const num = candidates.find((v) => typeof v === "number" && Number.isFinite(v)) ?? null;

    let valueText = null;
    let intrinsicRatio = null;

    if (typeof item.display_value === "string" && item.display_value.trim()) {
      valueText = localizeDecimalString(item.display_value.trim());
    } else if (typeof item.formatted === "string" && item.formatted.trim()) {
      valueText = localizeDecimalString(item.formatted.trim());
    } else if (typeof item.value === "string" && item.value.trim()) {
      valueText = localizeDecimalString(item.value.trim());
    } else if (num !== null) {
      if (isPct) {
        const prefix = keyLower.includes("anomaly") && num > 0 ? "+" : "";
        valueText = `${prefix}${Math.round(num).toLocaleString("id-ID")}%`;
        intrinsicRatio = Math.min(1, Math.abs(num) / 100);
      } else if (isFraction && num >= 0 && num <= 1) {
        valueText = `${Math.round(num * 100).toLocaleString("id-ID")}%`;
        intrinsicRatio = Math.min(1, Math.abs(num));
      } else {
        const hasDirection =
          item.shap_value !== undefined ||
          item.contribution !== undefined ||
          item.impact !== undefined ||
          num < 0;
        const prefix = hasDirection && num > 0 ? "+" : "";
        valueText = `${prefix}${formatDecID(num, Math.abs(num) < 10 ? 2 : 1)}`;
      }
    }

    parsed.push({
      key: `${label}-${i}`,
      label,
      num,
      valueText,
      intrinsicRatio,
      unit: typeof item.unit === "string" ? item.unit.trim() : "",
    });
  }

  if (parsed.length === 0) return null;

  const top = parsed.slice(0, 5);
  const allHaveIntrinsic = top.every((f) => f.intrinsicRatio !== null);
  const maxAbs = Math.max(...top.map((f) => (f.num !== null ? Math.abs(f.num) : 0)), 0);

  const factors = top.map((f) => {
    let ratio = null;
    if (allHaveIntrinsic) {
      ratio = Math.max(0.06, f.intrinsicRatio);
    } else if (f.intrinsicRatio !== null) {
      ratio = Math.max(0.06, f.intrinsicRatio);
    } else if (maxAbs > 0 && f.num !== null) {
      ratio = Math.max(0.08, Math.min(1, Math.abs(f.num) / maxAbs));
    }
    return {
      key: f.key,
      label: f.label,
      valueText: f.valueText
        ? f.unit && !f.valueText.includes(f.unit)
          ? `${f.valueText} ${f.unit}`
          : f.valueText
        : null,
      isNegative: f.num !== null && f.num < 0,
      ratio,
    };
  });

  return {
    source: typeof payload.source === "string" && payload.source.trim() ? payload.source.trim() : null,
    factors,
  };
}

export function buildPromptChips(selectedCell) {
  if (selectedCell) {
    const reg = selectedCell.region;
    return [
      {
        label: "Mengapa sel ini rawan?",
        query: `Bagaimana tingkat risiko pada sel ${selectedCell.cell_idx} di ${reg} dan apa pemicunya?`,
      },
      {
        label: `Bandingkan dgn ${reg}`,
        query: `Bandingkan skor risiko sel ${selectedCell.cell_idx} dengan rata-rata di ${reg}.`,
      },
      {
        label: `Kondisi ${reg}`,
        query: `Berapa sel berisiko tinggi dan sangat tinggi di ${reg} dalam 7 hari ke depan?`,
      },
    ];
  }
  return [
    {
      label: "3 wilayah paling rawan",
      query: "Sebutkan 3 kabupaten atau kota di Riau dengan rata-rata risiko tertinggi.",
    },
    {
      label: "Wilayah paling aman",
      query: "Kabupaten atau kota mana di Riau yang memiliki rata-rata risiko paling rendah?",
    },
    {
      label: "Sebaran zona kritis",
      query: "Berapa banyak sel yang masuk risiko tinggi dan sangat tinggi di Provinsi Riau?",
    },
  ];
}
