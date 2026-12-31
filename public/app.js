(() => {
  'use strict';

  const STORAGE_SETTINGS = 'viajes_calc_settings_v1';
  const STORAGE_HISTORY = 'viajes_calc_history_v1';
  const STORAGE_THEME = 'viajes_calc_theme_v1';
  const STORAGE_PLACES = 'viajes_calc_places_v1';

  const CURRENCIES = {
    ARS: {
      symbol: '$',
      label: 'ARS · Argentina',
      country: 'ar',
      locale: 'es-AR',
      decimals: 0,
      center: [-34.9214, -57.9545], // La Plata, Buenos Aires
      defaults: {
        baseFare: 1500,
        ratePerKm: 750,
        ratePerMin: 180,
        waitRatePerMin: 220,
        minFare: 3500,
        roundingStep: 100,
        fuelType: 'Nafta',
        fuelPrice: 1450,
        fuelConsumption: 8.5,
        wearPerKm: 180
      }
    },
    USD: {
      symbol: 'US$',
      label: 'USD · Dólar',
      country: 'all',
      locale: 'en-US',
      decimals: 2,
      center: [25.7617, -80.1918],
      defaults: {
        baseFare: 2.5,
        ratePerKm: 0.9,
        ratePerMin: 0.2,
        waitRatePerMin: 0.25,
        minFare: 5,
        roundingStep: 0,
        fuelType: 'Nafta',
        fuelPrice: 1.0,
        fuelConsumption: 8.5,
        wearPerKm: 0.15
      }
    },
    MXN: {
      symbol: '$',
      label: 'MXN · México',
      country: 'mx',
      locale: 'es-MX',
      decimals: 0,
      center: [19.4326, -99.1332],
      defaults: {
        baseFare: 15,
        ratePerKm: 7.5,
        ratePerMin: 2.2,
        waitRatePerMin: 2.5,
        minFare: 45,
        roundingStep: 0,
        fuelType: 'Nafta',
        fuelPrice: 24,
        fuelConsumption: 8.5,
        wearPerKm: 1.8
      }
    },
    CLP: {
      symbol: '$',
      label: 'CLP · Chile',
      country: 'cl',
      locale: 'es-CL',
      decimals: 0,
      center: [-33.4489, -70.6693],
      defaults: {
        baseFare: 1200,
        ratePerKm: 520,
        ratePerMin: 120,
        waitRatePerMin: 150,
        minFare: 2500,
        roundingStep: 100,
        fuelType: 'Nafta',
        fuelPrice: 1300,
        fuelConsumption: 8.5,
        wearPerKm: 140
      }
    },
    COP: {
      symbol: '$',
      label: 'COP · Colombia',
      country: 'co',
      locale: 'es-CO',
      decimals: 0,
      center: [4.711, -74.0721],
      defaults: {
        baseFare: 3500,
        ratePerKm: 1500,
        ratePerMin: 350,
        waitRatePerMin: 400,
        minFare: 7000,
        roundingStep: 100,
        fuelType: 'Nafta',
        fuelPrice: 4100,
        fuelConsumption: 8.5,
        wearPerKm: 450
      }
    },
    UYU: {
      symbol: '$U',
      label: 'UYU · Uruguay',
      country: 'uy',
      locale: 'es-UY',
      decimals: 0,
      center: [-34.9011, -56.1645],
      defaults: {
        baseFare: 75,
        ratePerKm: 28,
        ratePerMin: 7,
        waitRatePerMin: 9,
        minFare: 160,
        roundingStep: 0,
        fuelType: 'Nafta',
        fuelPrice: 78,
        fuelConsumption: 8.5,
        wearPerKm: 8
      }
    },
    EUR: {
      symbol: '€',
      label: 'EUR · Europa',
      country: 'es',
      locale: 'es-ES',
      decimals: 2,
      center: [40.4168, -3.7038],
      defaults: {
        baseFare: 2.5,
        ratePerKm: 1.05,
        ratePerMin: 0.25,
        waitRatePerMin: 0.35,
        minFare: 5,
        roundingStep: 0,
        fuelType: 'Nafta',
        fuelPrice: 1.65,
        fuelConsumption: 7.5,
        wearPerKm: 0.16
      }
    }
  };

  // ---------- State ----------
  let settings = loadSettings();
  let history = loadHistory();
  let savedPlaces = loadSavedPlaces();
  let pendingNewPlaceCoords = null;
  let lastCalc = null;

  // Map state (multi-stop)
  const LA_PLATA_CENTER = [-34.9214, -57.9545];
  let map = null;
  let routeLayer = null;
  let altRouteLayers = [];
  let routeAlternatives = [];
  let selectedRouteIdx = 0;
  let lastRouteGeometry = null;
  let stops = [
    { text: '', coords: null, marker: null },
    { text: '', coords: null, marker: null }
  ];
  let gpsAutoTried = false;
  let isMapFullscreen = false;

  // ---------- DOM helpers ----------
  const $ = (id) => document.getElementById(id);

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || 'null');
      if (saved && CURRENCIES[saved.currency]) {
        return { waitGraceMin: 2, ...CURRENCIES[saved.currency].defaults, ...saved };
      }
    } catch {
      // ignore
    }
    return { currency: 'ARS', waitGraceMin: 2, ...CURRENCIES.ARS.defaults };
  }

  function saveSettings() {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }

  function loadHistory() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_HISTORY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  function saveHistory() {
    localStorage.setItem(STORAGE_HISTORY, JSON.stringify(history));
  }

  function loadSavedPlaces() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_PLACES) || '[]');
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  function savePlaces() {
    localStorage.setItem(STORAGE_PLACES, JSON.stringify(savedPlaces));
  }

  function getCurrency() {
    return CURRENCIES[settings.currency] || CURRENCIES.ARS;
  }

  function fmt(value) {
    const cur = getCurrency();
    const num = Number.isFinite(value) ? value : 0;
    const formatted = Math.abs(num).toLocaleString(cur.locale, {
      minimumFractionDigits: cur.decimals,
      maximumFractionDigits: cur.decimals
    });
    const sign = num < 0 ? '-' : '';
    return `${sign}${cur.symbol} ${formatted}`;
  }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function roundUpOrNearest(value, step) {
    if (!step || step <= 0) return value;
    return Math.round(value / step) * step;
  }

  function numVal(id) {
    const v = parseFloat($(id).value);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }

  // ---------- Theme ----------
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_THEME, theme);
  }

  const initialTheme = localStorage.getItem(STORAGE_THEME) || 'dark';
  applyTheme(initialTheme);

  $('themeToggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  // ---------- Tabs ----------
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab').forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', String(b === btn));
      });
      document.querySelectorAll('.panel').forEach((p) => {
        p.classList.toggle('active', p.id === `tab-${target}`);
      });
      if (target === 'calc' && map) {
        setTimeout(() => map.invalidateSize(), 150);
      }
    });
  });

  // ---------- Mode switch (Map + GPS / Manual) ----------
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      const mapSection = $('mapSection');
      mapSection.classList.toggle('hidden', mode !== 'map');

      if (mode === 'map') {
        renderStopsUI();
        initMap();
        setTimeout(() => {
          map && map.invalidateSize();
          syncGpsMapOverlay();
          if (!gpsAutoTried && !stops[0].coords) {
            gpsAutoTried = true;
            tryAutoGps();
          }
        }, 120);
      }
    });
  });

  // ---------- Settings binding ----------
  const settingFields = [
    'baseFare', 'ratePerKm', 'ratePerMin', 'waitRatePerMin', 'waitGraceMin', 'minFare',
    'roundingStep', 'fuelType', 'fuelPrice', 'fuelConsumption', 'wearPerKm'
  ];

  function populateSettingsUI() {
    const cur = getCurrency();
    $('currencySelect').value = settings.currency;
    $('currencyBadge').textContent = cur.label;
    document.querySelectorAll('.cur-sym').forEach((el) => {
      el.textContent = cur.symbol;
    });

    settingFields.forEach((key) => {
      const el = $(key);
      if (el) el.value = settings[key];
    });
  }

  $('currencySelect').addEventListener('change', (e) => {
    const code = e.target.value;
    if (!CURRENCIES[code]) return;
    settings = { currency: code, waitGraceMin: 2, ...CURRENCIES[code].defaults };
    saveSettings();
    populateSettingsUI();
    calculate();
    renderHistory();
    if (map && !stops.some((s) => s.coords)) {
      map.setView(CURRENCIES[code].center, 13);
    }
    showToast(`Moneda cambiada a ${code}`);
  });

  settingFields.forEach((key) => {
    const el = $(key);
    if (!el) return;
    el.addEventListener('input', () => {
      if (key === 'fuelType') {
        settings[key] = el.value;
      } else {
        const v = parseFloat(el.value);
        settings[key] = Number.isFinite(v) && v >= 0 ? v : 0;
      }
      saveSettings();
      calculate();
    });
  });

  $('resetSettingsBtn').addEventListener('click', () => {
    const code = settings.currency;
    settings = { currency: code, waitGraceMin: 2, ...CURRENCIES[code].defaults };
    saveSettings();
    populateSettingsUI();
    calculate();
    showToast('Valores de referencia restaurados');
  });

  // ---------- Surge controls ----------
  function setSurge(val) {
    const clamped = Math.min(2.5, Math.max(1, Number(val) || 1));
    $('surge').value = clamped;
    let label = `${clamped.toFixed(1)}x`;
    if (clamped === 1) label += ' Normal';
    else if (clamped <= 1.3) label += ' Moderada';
    else if (clamped <= 1.7) label += ' Alta';
    else label += ' Muy alta';
    $('surgeLabel').textContent = label;

    document.querySelectorAll('#surgeChips .chip').forEach((chip) => {
      chip.classList.toggle('active', Math.abs(parseFloat(chip.dataset.surge) - clamped) < 0.01);
    });
    calculate();
  }

  $('surge').addEventListener('input', (e) => setSurge(e.target.value));
  document.querySelectorAll('#surgeChips .chip').forEach((chip) => {
    chip.addEventListener('click', () => setSurge(chip.dataset.surge));
  });

  // ---------- Calculation ----------
  function calculate() {
    const baseInputKm = numVal('distanceKm');
    const baseInputMin = numVal('durationMin');
    const waitMin = numVal('waitMin');
    const tolls = numVal('tolls');
    const surge = parseFloat($('surge').value) || 1;
    const roundTrip = $('roundTrip').checked;

    const km = roundTrip ? baseInputKm * 2 : baseInputKm;
    const min = roundTrip ? baseInputMin * 2 : baseInputMin;
    const totalTimeMin = min + waitMin;

    const hasTripData = km > 0 || min > 0 || waitMin > 0 || tolls > 0;
    const baseFare = hasTripData ? settings.baseFare : 0;
    const distanceCharge = km * settings.ratePerKm;
    const timeCharge = min * settings.ratePerMin;
    const waitCharge = waitMin * settings.waitRatePerMin;

    const subtotal = baseFare + distanceCharge + timeCharge + waitCharge;
    const surgeAmount = hasTripData ? subtotal * (surge - 1) : 0;
    const withSurge = subtotal + surgeAmount;

    let appliedMinFare = false;
    let preRoundFare = withSurge;
    if (km > 0 && preRoundFare < settings.minFare) {
      preRoundFare = settings.minFare;
      appliedMinFare = true;
    }

    const totalBeforeTolls = hasTripData ? roundUpOrNearest(preRoundFare, settings.roundingStep) : 0;
    const finalPrice = totalBeforeTolls + tolls;

    // Driver real costs
    const fuelCost = (km * settings.fuelConsumption / 100) * settings.fuelPrice;
    const wearCost = km * settings.wearPerKm;
    const totalCost = fuelCost + wearCost + tolls;

    const netProfit = finalPrice - totalCost;
    const marginPct = finalPrice > 0 ? (netProfit / finalPrice) * 100 : 0;
    const hourlyRate = totalTimeMin > 0 ? (netProfit / totalTimeMin) * 60 : 0;
    const pricePerKm = km > 0 ? finalPrice / km : 0;
    const pricePerMin = totalTimeMin > 0 ? finalPrice / totalTimeMin : 0;

    // Update hero
    $('suggestedPrice').textContent = fmt(finalPrice);
    $('pricePerKm').textContent = fmt(pricePerKm);
    $('pricePerMin').textContent = fmt(pricePerMin);
    $('totalCost').textContent = fmt(totalCost);
    $('costDetail').textContent = `Comb. ${fmt(fuelCost)} + mant. ${fmt(wearCost)}`;
    $('netProfit').textContent = fmt(netProfit);
    $('profitMargin').textContent = `${marginPct.toFixed(0)}% margen`;
    $('hourlyRate').textContent = `${fmt(hourlyRate)}/h`;
    $('effectiveTime').textContent = `${totalTimeMin} min total`;

    const minBadge = $('minFareBadge');
    if (appliedMinFare) {
      minBadge.textContent = 'Tarifa mínima aplicada';
      minBadge.classList.add('warn');
    } else if (roundTrip) {
      minBadge.textContent = 'Ida y vuelta';
      minBadge.classList.remove('warn');
    } else {
      minBadge.textContent = 'Tarifa calculada';
      minBadge.classList.remove('warn');
    }

    // Breakdown list
    const rows = [
      ['Bajada / Tarifa base', fmt(baseFare)],
      [`Distancia (${km.toFixed(1)} km × ${fmt(settings.ratePerKm)})`, fmt(distanceCharge)],
      [`Tiempo (${min} min × ${fmt(settings.ratePerMin)})`, fmt(timeCharge)]
    ];
    if (waitMin > 0) {
      rows.push([`Espera (${waitMin} min × ${fmt(settings.waitRatePerMin)})`, fmt(waitCharge)]);
    }
    if (surge > 1) {
      rows.push([`Demanda dinámica (${surge.toFixed(1)}x)`, `+${fmt(surgeAmount)}`, 'pos']);
    }
    if (appliedMinFare) {
      rows.push(['Ajuste por tarifa mínima', fmt(settings.minFare)]);
    }
    if (tolls > 0) {
      rows.push(['Peajes / Extras', `+${fmt(tolls)}`]);
    }
    rows.push(['Precio al pasajero', fmt(finalPrice), 'total-row']);
    rows.push([`Costo combustible (${settings.fuelType})`, `-${fmt(fuelCost)}`, 'neg']);
    rows.push(['Desgaste y mantenimiento', `-${fmt(wearCost)}`, 'neg']);
    if (tolls > 0) {
      rows.push(['Peajes (reintegro)', `-${fmt(tolls)}`, 'neg']);
    }
    rows.push(['Tu ganancia neta', fmt(netProfit), 'total-row pos']);

    $('breakdownList').innerHTML = rows
      .map(([label, val, cls]) => `<li class="${cls || ''}"><span>${label}</span><span>${val}</span></li>`)
      .join('');

    const namedStops = stops.map((s) => s.text.trim()).filter(Boolean);
    lastCalc = {
      km,
      min,
      waitMin,
      tolls,
      surge,
      roundTrip,
      finalPrice,
      fuelCost,
      wearCost,
      totalCost,
      netProfit,
      marginPct,
      hourlyRate,
      note: $('tripNote').value.trim(),
      stopsText: namedStops
    };
  }

  ['distanceKm', 'durationMin', 'waitMin', 'tolls', 'tripNote', 'roundTrip'].forEach((id) => {
    $(id).addEventListener('input', calculate);
    $(id).addEventListener('change', calculate);
  });

  // ---------- Quote copy (works on HTTP & HTTPS / mobile) ----------
  function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);

    ta.focus();
    ta.select();
    try {
      ta.setSelectionRange(0, text.length);
    } catch {
      // ignore
    }

    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function getPublicStopAddress(stop) {
    if (!stop) return '';
    if (stop.address && stop.address.trim()) return stop.address.trim();
    if (stop.coords) {
      const fav = savedPlaces.find(
        (p) => Math.abs(p.lat - stop.coords.lat) < 0.0001 && Math.abs(p.lon - stop.coords.lon) < 0.0001
      );
      if (fav && fav.address) return fav.address.trim();
    }
    return (stop.text || '').trim();
  }

  function buildQuoteText() {
    if (!lastCalc) return '';
    const lines = ['Presupuesto de viaje'];
    if (lastCalc.note) lines.push(`Ref: ${lastCalc.note}`);
    const publicStops = stops
      .filter((s) => s.coords || (s.text && s.text.trim()))
      .map((s) => getPublicStopAddress(s))
      .filter(Boolean);
    if (publicStops.length >= 2) {
      lines.push(`Origen: ${publicStops[0]}`);
      publicStops.slice(1, -1).forEach((s, i) => lines.push(`Parada ${i + 1}: ${s}`));
      lines.push(`Destino final: ${publicStops[publicStops.length - 1]}`);
    }
    lines.push(`Distancia: ${lastCalc.km.toFixed(1)} km${lastCalc.roundTrip ? ' (ida y vuelta)' : ''}`);
    lines.push(`Tiempo aprox.: ${lastCalc.min} min`);
    if (lastCalc.waitMin > 0) lines.push(`Espera: ${lastCalc.waitMin} min`);
    if (lastCalc.tolls > 0) lines.push(`Peajes/Extras: ${fmt(lastCalc.tolls)}`);
    lines.push(`Total estimado: ${fmt(lastCalc.finalPrice)}`);
    return lines.join('\n');
  }

  async function copyQuoteText() {
    const text = buildQuoteText();
    if (!text) return;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        showToast('Texto copiado para compartir');
        return;
      } catch {
        // fall through to legacy copy
      }
    }
    if (fallbackCopyText(text)) {
      showToast('Texto copiado para compartir');
    } else {
      window.prompt('Copiá el presupuesto manualmente:', text);
    }
  }

  // ---------- Visual quote card (<canvas> with real OSM map tiles) ----------
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function lngLatToWorldPx(lon, lat, z) {
    const scale = 256 * Math.pow(2, z);
    const x = ((lon + 180) / 360) * scale;
    const sinLat = Math.sin((lat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function truncateText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let s = text;
    while (s.length > 4 && ctx.measureText(s + '…').width > maxWidth) {
      s = s.slice(0, -1);
    }
    return s + '…';
  }

  async function renderQuoteCanvas(options = {}) {
    const isFinal = Boolean(options && options.isFinal);
    const modalTitleEl = $('quoteModalTitle');
    if (modalTitleEl) modalTitleEl.textContent = isFinal ? 'Resumen del viaje' : 'Presupuesto visual';
    const canvas = $('quoteCanvas');
    if (!canvas || !lastCalc) return;
    const ctx = canvas.getContext('2d');
    const W = 900;
    const validStops = stops.filter((s) => s.coords);
    const hasMapRoute = validStops.length >= 2 && lastRouteGeometry && Array.isArray(lastRouteGeometry.coordinates);

    // Dynamic height so stops fit cleanly
    const extraStops = Math.min(Math.max(validStops.length, lastCalc.stopsText.length), 6);
    const mapH = hasMapRoute ? 460 : 190;
    const stopsBlockH = extraStops > 0 ? 34 + extraStops * 40 : 0;
    const H = 135 + mapH + 28 + stopsBlockH + 115 + 195;
    canvas.width = W;
    canvas.height = H;

    // Background
    ctx.fillStyle = '#090e1a';
    ctx.fillRect(0, 0, W, H);

    // Subtle top accent bar
    const barGrad = ctx.createLinearGradient(0, 0, W, 0);
    barGrad.addColorStop(0, '#10b981');
    barGrad.addColorStop(1, '#0ea5e9');
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, 0, W, 10);

    // Header
    ctx.fillStyle = '#10b981';
    ctx.font = '700 20px Inter, system-ui, sans-serif';
    ctx.fillText(isFinal ? 'VIAJE FINALIZADO' : 'PRESUPUESTO DE VIAJE', 44, 62);

    const dateStr = new Date().toLocaleString(getCurrency().locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    const dw = ctx.measureText(dateStr).width;
    ctx.fillText(dateStr, W - 44 - dw, 62);

    ctx.fillStyle = '#f3f6fb';
    ctx.font = '800 34px Inter, system-ui, sans-serif';
    const defaultTitle = isFinal ? 'Recorrido realizado' : 'Detalle estimado del recorrido';
    const titleText = lastCalc.note ? truncateText(ctx, lastCalc.note, W - 88) : defaultTitle;
    ctx.fillText(titleText, 44, 108);

    // Map / route visual box
    const mx = 44;
    const my = 135;
    const mw = W - 88;
    ctx.save();
    roundRectPath(ctx, mx, my, mw, mapH, 24);
    ctx.clip();

    if (hasMapRoute) {
      ctx.fillStyle = '#111827';
      ctx.fillRect(mx, my, mw, mapH);

      // Compute bounds from route geometry + stops
      let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
      const coords = lastRouteGeometry.coordinates;
      coords.forEach(([lon, lat]) => {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
      });
      validStops.forEach((s) => {
        const { lat, lon } = s.coords;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
      });

      // Pick best zoom level so route fits with padding
      const pad = 54;
      let zoom = 15;
      for (let z = 16; z >= 9; z--) {
        const nw = lngLatToWorldPx(minLon, maxLat, z);
        const se = lngLatToWorldPx(maxLon, minLat, z);
        if (se.x - nw.x <= mw - pad * 2 && se.y - nw.y <= mapH - pad * 2) {
          zoom = z;
          break;
        }
        zoom = z;
      }

      const centerLat = (minLat + maxLat) / 2;
      const centerLon = (minLon + maxLon) / 2;
      const centerPx = lngLatToWorldPx(centerLon, centerLat, zoom);
      const topLeftWorldX = centerPx.x - mw / 2;
      const topLeftWorldY = centerPx.y - mapH / 2;

      const tileMinX = Math.floor(topLeftWorldX / 256);
      const tileMaxX = Math.floor((topLeftWorldX + mw) / 256);
      const tileMinY = Math.floor(topLeftWorldY / 256);
      const tileMaxY = Math.floor((topLeftWorldY + mapH) / 256);
      const maxTileIdx = Math.pow(2, zoom) - 1;

      const tileJobs = [];
      for (let tx = tileMinX; tx <= tileMaxX; tx++) {
        for (let ty = tileMinY; ty <= tileMaxY; ty++) {
          if (tx < 0 || ty < 0 || tx > maxTileIdx || ty > maxTileIdx) continue;
          const dx = mx + tx * 256 - topLeftWorldX;
          const dy = my + ty * 256 - topLeftWorldY;
          tileJobs.push(
            loadImage(`/api/tile/${zoom}/${tx}/${ty}.png`).then((img) => ({ img, dx, dy }))
          );
        }
      }

      const loadedTiles = await Promise.all(tileJobs);
      ctx.save();
      ctx.filter = 'invert(0.92) hue-rotate(180deg) brightness(0.92) contrast(0.92)';
      loadedTiles.forEach(({ img, dx, dy }) => {
        if (img) ctx.drawImage(img, dx, dy, 256, 256);
      });
      ctx.restore();

      // Route polyline glow + main line
      const toCanvas = (lon, lat) => {
        const p = lngLatToWorldPx(lon, lat, zoom);
        return { x: mx + (p.x - topLeftWorldX), y: my + (p.y - topLeftWorldY) };
      };

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      coords.forEach(([lon, lat], i) => {
        const p = toCanvas(lon, lat);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.lineWidth = 14;
      ctx.stroke();

      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 6.5;
      ctx.stroke();

      // Markers
      validStops.forEach((s, i) => {
        const p = toCanvas(s.coords.lon, s.coords.lat);
        const color = getStopColor(i, validStops.length);
        const badge = i === 0 ? 'A' : i === validStops.length - 1 ? String.fromCharCode(65 + Math.min(i, 25)) : String(i);

        ctx.beginPath();
        ctx.arc(p.x, p.y, 17, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '800 16px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, p.x, p.y + 1);
      });
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // Tiny OSM attribution chip
      ctx.fillStyle = 'rgba(9, 14, 26, 0.72)';
      ctx.fillRect(mx + mw - 172, my + mapH - 28, 172, 28);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      ctx.fillText('© OpenStreetMap', mx + mw - 158, my + mapH - 9);
    } else {
      // Stylized manual-mode panel
      const g = ctx.createLinearGradient(mx, my, mx + mw, my + mapH);
      g.addColorStop(0, '#111827');
      g.addColorStop(1, '#1a2335');
      ctx.fillStyle = g;
      ctx.fillRect(mx, my, mw, mapH);

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.moveTo(mx + 90, my + mapH / 2);
      ctx.lineTo(mx + mw - 90, my + mapH / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(mx + 90, my + mapH / 2, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(mx + mw - 90, my + mapH / 2, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();

      ctx.fillStyle = '#f3f6fb';
      ctx.font = '800 42px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${lastCalc.km.toFixed(1)} km · ${lastCalc.min} min`, mx + mw / 2, my + mapH / 2 - 22);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 19px Inter, system-ui, sans-serif';
      ctx.fillText(lastCalc.roundTrip ? 'Recorrido ida y vuelta' : 'Cálculo manual del viaje', mx + mw / 2, my + mapH / 2 + 44);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // Border around map
    ctx.strokeStyle = '#253147';
    ctx.lineWidth = 2;
    roundRectPath(ctx, mx, my, mw, mapH, 24);
    ctx.stroke();

    // Stops list (always show real street addresses in shared quote, never personal favorite aliases)
    let curY = my + mapH + 34;
    const displayStops = validStops.length > 0
      ? validStops.map((s) => getPublicStopAddress(s) || `${s.coords.lat.toFixed(4)}, ${s.coords.lon.toFixed(4)}`)
      : stops.map((s) => getPublicStopAddress(s)).filter(Boolean);

    if (displayStops.length > 0) {
      displayStops.slice(0, 6).forEach((text, i) => {
        const total = Math.min(displayStops.length, 6);
        const color = getStopColor(i, total);
        const lbl = getStopLabel(i, total);

        ctx.beginPath();
        ctx.arc(mx + 14, curY + 11, 8, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 19px Inter, system-ui, sans-serif';
        ctx.fillText(`${lbl}:`, mx + 34, curY + 18);
        const lw = ctx.measureText(`${lbl}: `).width;

        ctx.fillStyle = '#f3f6fb';
        ctx.font = '600 20px Inter, system-ui, sans-serif';
        ctx.fillText(truncateText(ctx, text, mw - 44 - lw), mx + 34 + lw, curY + 18);
        curY += 40;
      });
      curY += 16;
    }

    // Metrics boxes
    const metrics = [
      { label: 'DISTANCIA', value: `${lastCalc.km.toFixed(1)} km${lastCalc.roundTrip ? ' (I/V)' : ''}` },
      { label: isFinal ? 'TIEMPO' : 'TIEMPO APROX.', value: `${lastCalc.min} min` }
    ];
    if (lastCalc.waitMin > 0 || lastCalc.tolls > 0) {
      if (lastCalc.waitMin > 0) metrics.push({ label: 'ESPERA', value: `${lastCalc.waitMin} min` });
      if (lastCalc.tolls > 0) metrics.push({ label: 'PEAJES / EXTRAS', value: fmt(lastCalc.tolls) });
    }

    const gap = 14;
    const boxW = (mw - gap * (metrics.length - 1)) / metrics.length;
    metrics.forEach((m, i) => {
      const bx = mx + i * (boxW + gap);
      roundRectPath(ctx, bx, curY, boxW, 92, 18);
      ctx.fillStyle = '#111827';
      ctx.fill();
      ctx.strokeStyle = '#253147';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 15px Inter, system-ui, sans-serif';
      ctx.fillText(m.label, bx + 20, curY + 33);

      ctx.fillStyle = '#f3f6fb';
      ctx.font = '800 26px Inter, system-ui, sans-serif';
      ctx.fillText(m.value, bx + 20, curY + 70);
    });

    curY += 116;

    // Total box
    roundRectPath(ctx, mx, curY, mw, 152, 24);
    const totalGrad = ctx.createLinearGradient(mx, curY, mx + mw, curY + 152);
    totalGrad.addColorStop(0, 'rgba(16, 185, 129, 0.22)');
    totalGrad.addColorStop(1, 'rgba(14, 165, 233, 0.14)');
    ctx.fillStyle = totalGrad;
    ctx.fill();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#10b981';
    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillText(isFinal ? 'TOTAL DEL VIAJE' : 'TOTAL ESTIMADO', mx + 34, curY + 50);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 66px Inter, system-ui, sans-serif';
    ctx.fillText(fmt(lastCalc.finalPrice), mx + 34, curY + 122);
  }

  function openQuoteModal() {
    if (!lastCalc) return;
    $('quoteModal').classList.remove('hidden');
    $('quoteLoading').classList.remove('hidden');
    renderQuoteCanvas()
      .catch(() => showToast('Error al generar la imagen'))
      .finally(() => $('quoteLoading').classList.add('hidden'));
  }

  function closeQuoteModal() {
    $('quoteModal').classList.add('hidden');
  }

  function canvasToBlob() {
    return new Promise((resolve) => {
      $('quoteCanvas').toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  $('copyQuoteBtn').addEventListener('click', openQuoteModal);
  $('closeQuoteModalBtn').addEventListener('click', closeQuoteModal);
  $('copyQuoteTextBtn').addEventListener('click', copyQuoteText);

  $('quoteModal').addEventListener('click', (e) => {
    if (e.target === $('quoteModal')) closeQuoteModal();
  });

  $('downloadQuoteImgBtn').addEventListener('click', async () => {
    const blob = await canvasToBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `presupuesto-viaje-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Imagen descargada');
  });

  $('shareQuoteImgBtn').addEventListener('click', async () => {
    const blob = await canvasToBlob();
    if (!blob) return;
    const file = new File([blob], 'presupuesto-viaje.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'Presupuesto de viaje',
          text: buildQuoteText()
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    // Fallback: download PNG so the user can attach it on WhatsApp
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `presupuesto-viaje-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Imagen descargada para compartir en WhatsApp');
  });

  // ---------- History ----------
  function renderHistory() {
    $('historyCount').textContent = String(history.length);

    let sumRev = 0;
    let sumCost = 0;
    let sumProf = 0;
    history.forEach((item) => {
      sumRev += item.finalPrice || 0;
      sumCost += item.totalCost || 0;
      sumProf += item.netProfit || 0;
    });

    $('sumTrips').textContent = String(history.length);
    $('sumRevenue').textContent = fmt(sumRev);
    $('sumCosts').textContent = fmt(sumCost);
    $('sumProfit').textContent = fmt(sumProf);

    const listEl = $('historyList');
    if (!history.length) {
      listEl.innerHTML = '<p class="empty-state">Todavía no guardaste viajes. Calculá un viaje y tocá <strong>Guardar viaje</strong>.</p>';
      return;
    }

    listEl.innerHTML = history
      .map((t, idx) => {
        const title = escapeHtml(t.label);
        const dateStr = new Date(t.date).toLocaleString(getCurrency().locale, {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        });
        return `
          <div class="history-item">
            <div class="history-left">
              ${t.routeImg ? `<img class="history-thumb" src="${t.routeImg}" alt="Recorrido" data-img-idx="${idx}" title="Ver imagen del recorrido" />` : ''}
              <div class="history-meta">
                <span class="history-title">${title}</span>
                <span class="history-sub">${dateStr} · ${Number(t.km).toFixed(1)} km · ${t.min} min${t.roundTrip ? ' · Ida/vuelta' : ''}</span>
              </div>
            </div>
            <div class="history-right">
              <div class="history-money">
                <strong>${fmt(t.finalPrice)}</strong>
                <small>Ganancia ${fmt(t.netProfit)}</small>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" data-share="${idx}" title="Compartir viaje">Compartir</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-del="${idx}" title="Eliminar">×</button>
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-share]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const t = history[Number(btn.dataset.share)];
        if (!t) return;

        if (!t.routeImg) {
          showToast('Este viaje no tiene imagen guardada');
          return;
        }

        if (navigator.canShare) {
          try {
            const resp = await fetch(t.routeImg);
            const blob = await resp.blob();
            const file = new File([blob], 'recorrido-viaje.jpg', { type: blob.type || 'image/jpeg' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({ files: [file] });
              return;
            }
          } catch (err) {
            if (err && err.name === 'AbortError') return;
          }
        }

        const a = document.createElement('a');
        a.href = t.routeImg;
        a.download = `recorrido-${String(t.date || '').slice(0, 10) || 'viaje'}.jpg`;
        a.click();
        showToast('Imagen descargada para compartir');
      });
    });

    listEl.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.del);
        history.splice(idx, 1);
        saveHistory();
        renderHistory();
        showToast('Viaje eliminado');
      });
    });

    listEl.querySelectorAll('[data-img-idx]').forEach((img) => {
      img.addEventListener('click', () => {
        const t = history[Number(img.dataset.imgIdx)];
        if (!t || !t.routeImg) return;
        const win = window.open('', '_blank');
        if (win) {
          win.document.write(`<title>Recorrido</title><body style="margin:0;background:#090e1a;display:grid;place-items:center;min-height:100vh;"><img src="${t.routeImg}" style="max-width:100%;height:auto;border-radius:12px;" /></body>`);
        }
      });
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  $('saveTripBtn').addEventListener('click', () => {
    if (!lastCalc || lastCalc.km <= 0) {
      showToast('Ingresá una distancia mayor a 0');
      return;
    }
    const label =
      lastCalc.note ||
      (lastCalc.stopsText && lastCalc.stopsText.length >= 2
        ? lastCalc.stopsText.join(' → ')
        : `Viaje de ${lastCalc.km.toFixed(1)} km`);

    history.unshift({
      date: new Date().toISOString(),
      label,
      km: lastCalc.km,
      min: lastCalc.min,
      waitMin: lastCalc.waitMin,
      tolls: lastCalc.tolls,
      roundTrip: lastCalc.roundTrip,
      finalPrice: lastCalc.finalPrice,
      totalCost: lastCalc.totalCost,
      netProfit: lastCalc.netProfit
    });
    saveHistory();
    renderHistory();
    showToast('Viaje guardado en el historial');
  });

  $('clearHistoryBtn').addEventListener('click', () => {
    if (!history.length) return;
    history = [];
    saveHistory();
    renderHistory();
    showToast('Historial vaciado');
  });

  $('exportCsvBtn').addEventListener('click', () => {
    if (!history.length) {
      showToast('No hay viajes para exportar');
      return;
    }
    const headers = ['Fecha', 'Referencia', 'Km', 'Min', 'Espera', 'Peajes', 'Precio', 'Costo', 'GananciaNeta'];
    const lines = [headers.join(',')];
    history.forEach((t) => {
      const ref = `"${String(t.label).replace(/"/g, '""')}"`;
      lines.push([t.date, ref, t.km, t.min, t.waitMin || 0, t.tolls || 0, t.finalPrice, t.totalCost.toFixed(2), t.netProfit.toFixed(2)].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `viajes_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('CSV descargado');
  });

  // ---------- Map (Leaflet + OSRM/Nominatim via backend, multi-stop) ----------
  function getStopLabel(index, total) {
    if (index === 0) return 'Origen';
    if (index === total - 1) return total > 2 ? 'Destino final' : 'Destino';
    return `Parada ${index}`;
  }

  function getStopColor(index, total) {
    if (index === 0) return '#10b981'; // emerald
    if (index === total - 1) return '#ef4444'; // red
    return '#f59e0b'; // amber
  }

  function getNextEmptyStopIndex() {
    const idx = stops.findIndex((s) => !s.coords);
    return idx === -1 ? -1 : idx;
  }

  function updatePickHint() {
    const labelEl = $('mapPickLabel');
    if (!labelEl) return;
    const nextIdx = getNextEmptyStopIndex();
    if (nextIdx !== -1) {
      labelEl.parentElement.innerHTML = `Mantené apretado el mapa para marcar <strong id="mapPickLabel">${getStopLabel(nextIdx, stops.length)}</strong>, o arrastrá los marcadores.`;
    } else if (meter.status === 'running' || meter.status === 'waiting') {
      labelEl.parentElement.innerHTML = 'Viaje en curso: podés mover y hacer zoom libremente. Usá <strong id="mapPickLabel">+</strong> para sumar paradas.';
    } else {
      labelEl.parentElement.innerHTML = 'Todos los puntos están marcados. Usá <strong id="mapPickLabel">+</strong> para sumar otra parada.';
    }
  }

  function makeMarkerIcon(color, text) {
    return L.divIcon({
      className: 'custom-pin',
      html: `<div style="width:24px;height:24px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:grid;place-items:center;color:#fff;font-size:11px;font-weight:800;font-family:Inter,sans-serif;">${text}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
  }

  function buildMarkerPopupEl(stopIdx) {
    const stop = stops[stopIdx];
    const wrap = document.createElement('div');
    wrap.className = 'map-pin-popup';

    const title = document.createElement('strong');
    title.textContent = getStopLabel(stopIdx, stops.length);
    wrap.appendChild(title);

    const addr = document.createElement('small');
    addr.textContent = stop && stop.text ? stop.text : 'Buscando dirección...';
    wrap.appendChild(addr);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'popup-save-btn';
    btn.textContent = '★ Guardar en favoritas';
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!stop || !stop.coords) return;
      const name = window.prompt('Nombre corto para guardar esta dirección (ej: Casa, Estación):', '');
      if (!name || !name.trim()) return;
      savedPlaces.unshift({
        id: Date.now(),
        name: name.trim(),
        address: stop.text || `${stop.coords.lat.toFixed(4)}, ${stop.coords.lon.toFixed(4)}`,
        lat: stop.coords.lat,
        lon: stop.coords.lon
      });
      savePlaces();
      renderSavedPlaces();
      showToast(`"${name.trim()}" guardada en Favoritas`);
      if (stop.marker) stop.marker.closePopup();
    });
    wrap.appendChild(btn);

    return wrap;
  }

  function syncMarkers() {
    if (!map) return;
    stops.forEach((stop, i) => {
      const color = getStopColor(i, stops.length);
      const badge = i === 0 ? 'A' : i === stops.length - 1 ? String.fromCharCode(65 + Math.min(i, 25)) : String(i);
      if (stop.coords) {
        if (stop.marker) {
          stop.marker.setLatLng([stop.coords.lat, stop.coords.lon]);
          stop.marker.setIcon(makeMarkerIcon(color, badge));
          stop.marker.bindPopup(() => buildMarkerPopupEl(stops.findIndex((s) => s.marker === stop.marker)));
        } else {
          stop.marker = L.marker([stop.coords.lat, stop.coords.lon], {
            draggable: true,
            icon: makeMarkerIcon(color, badge)
          }).addTo(map);
          stop.marker.bindPopup(() => buildMarkerPopupEl(stops.findIndex((s) => s.marker === stop.marker)));
          stop.marker.on('dragend', async (ev) => {
            const p = ev.target.getLatLng();
            const currentIdx = stops.findIndex((s) => s.marker === ev.target);
            if (currentIdx === -1) return;
            stops[currentIdx].coords = { lat: p.lat, lon: p.lng };
            await reverseFillStop(currentIdx, p.lat, p.lng);
            if (stops[currentIdx].marker) stops[currentIdx].marker.openPopup();
            await fetchRoute();
          });
        }
      } else if (stop.marker) {
        map.removeLayer(stop.marker);
        stop.marker = null;
      }
    });
  }

  function renderStopsUI() {
    const container = $('stopsContainer');
    if (!container) return;
    container.innerHTML = '';

    stops.forEach((stop, i) => {
      const label = getStopLabel(i, stops.length);
      const color = getStopColor(i, stops.length);
      const row = document.createElement('div');
      row.className = 'stop-row autocomplete-wrap';

      const lbl = document.createElement('label');
      lbl.innerHTML = `<span class="stop-dot" style="background:${color}"></span>${label}`;
      row.appendChild(lbl);

      const inputRow = document.createElement('div');
      inputRow.className = 'stop-input-row';

      // Drag handle for reordering stops (touch long-press or mouse drag)
      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'stop-drag-handle';
      dragHandle.title = 'Mantener apretado para reordenar';
      dragHandle.setAttribute('aria-label', `Reordenar ${label}`);
      dragHandle.textContent = '⋮⋮';
      inputRow.appendChild(dragHandle);
      bindStopReorder(row, dragHandle, i);

      const inputWrap = document.createElement('div');
      inputWrap.className = 'stop-input-wrap';

      const input = document.createElement('input');
      input.type = 'text';
      input.autocomplete = 'off';
      input.placeholder = i === 0 ? 'Buscar dirección de salida...' : `Buscar ${label.toLowerCase()}...`;
      input.value = stop.text || '';
      input.dataset.stopIndex = String(i);

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'stop-clear-btn';
      clearBtn.title = `Borrar ${label.toLowerCase()}`;
      clearBtn.setAttribute('aria-label', `Borrar ${label.toLowerCase()}`);
      clearBtn.textContent = '×';
      const toggleClearBtn = () => {
        const hasContent = Boolean(input.value || stops[i].coords);
        clearBtn.classList.toggle('hidden', !hasContent);
      };
      toggleClearBtn();

      input.addEventListener('input', () => {
        stops[i].text = input.value;
        toggleClearBtn();
      });

      clearBtn.addEventListener('click', async () => {
        stops[i].text = '';
        stops[i].address = '';
        stops[i].coords = null;
        if (stops[i].marker && map) {
          map.removeLayer(stops[i].marker);
          stops[i].marker = null;
        }
        renderStopsUI();
        syncMarkers();
        updatePickHint();
        await fetchRoute();
        calculate();
        const freshInput = document.querySelector(`[data-stop-index="${i}"]`);
        if (freshInput) freshInput.focus();
      });

      inputWrap.appendChild(input);
      inputWrap.appendChild(clearBtn);
      inputRow.appendChild(inputWrap);

      if (stops[i].coords) {
        const starBtn = document.createElement('button');
        starBtn.type = 'button';
        starBtn.className = 'stop-save-btn';
        starBtn.title = 'Guardar esta dirección en Favoritas';
        starBtn.textContent = '★';
        starBtn.addEventListener('click', () => {
          const name = window.prompt('Nombre corto para guardar esta dirección (ej: Casa, Estación):', '');
          if (!name || !name.trim()) return;
          savedPlaces.unshift({
            id: Date.now(),
            name: name.trim(),
            address: stops[i].text || `${stops[i].coords.lat.toFixed(4)}, ${stops[i].coords.lon.toFixed(4)}`,
            lat: stops[i].coords.lat,
            lon: stops[i].coords.lon
          });
          savePlaces();
          renderSavedPlaces();
          showToast(`"${name.trim()}" guardada en Favoritas`);
        });
        inputRow.appendChild(starBtn);
      }

      if (stops.length > 2) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'stop-del-btn';
        delBtn.title = `Quitar ${label}`;
        delBtn.textContent = '×';
        delBtn.addEventListener('click', async () => {
          const [removed] = stops.splice(i, 1);
          if (removed && removed.marker && map) {
            map.removeLayer(removed.marker);
          }
          renderStopsUI();
          syncMarkers();
          updatePickHint();
          await fetchRoute();
        });
        inputRow.appendChild(delBtn);
      }

      row.appendChild(inputRow);

      const list = document.createElement('ul');
      list.className = 'suggestions hidden';
      row.appendChild(list);

      bindStopAutocomplete(input, list, i);
      container.appendChild(row);
    });

    updatePickHint();
  }

  function bindStopReorder(row, handle, fromIndex) {
    let dragging = false;
    let targetIndex = fromIndex;
    let holdTimer = null;

    const getRowIndexAtY = (clientY) => {
      const rows = Array.from(document.querySelectorAll('#stopsContainer .stop-row'));
      let best = fromIndex;
      for (let idx = 0; idx < rows.length; idx++) {
        const rect = rows[idx].getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) {
          best = idx;
          break;
        }
      }
      return best;
    };

    const clearHighlights = () => {
      document.querySelectorAll('#stopsContainer .stop-row').forEach((r) => {
        r.classList.remove('dragging', 'drag-over');
      });
    };

    const startDrag = () => {
      dragging = true;
      row.classList.add('dragging');
      if (navigator.vibrate) {
        try { navigator.vibrate(20); } catch {}
      }
    };

    const onMove = (e) => {
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      if (!dragging) return;
      if (e.cancelable) e.preventDefault();
      targetIndex = getRowIndexAtY(clientY);
      document.querySelectorAll('#stopsContainer .stop-row').forEach((r, idx) => {
        r.classList.toggle('drag-over', idx === targetIndex && idx !== fromIndex);
      });
    };

    const onEnd = async () => {
      clearTimeout(holdTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      clearHighlights();

      if (!dragging) return;
      dragging = false;
      if (targetIndex !== fromIndex) {
        const [moved] = stops.splice(fromIndex, 1);
        stops.splice(targetIndex, 0, moved);
        renderStopsUI();
        syncMarkers();
        updatePickHint();
        await fetchRoute();
        calculate();
        showToast('Orden de paradas actualizado');
      }
    };

    handle.addEventListener('pointerdown', (e) => {
      if (stops.length < 2) return;
      targetIndex = fromIndex;
      // Quick start on handle; long-press works naturally on mobile too
      holdTimer = setTimeout(startDrag, e.pointerType === 'mouse' ? 80 : 220);
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    });
  }

  function initMap() {
    if (map) return;
    if (typeof L === 'undefined') {
      $('routeStatus').textContent = 'Mapa no disponible sin conexión.';
      return;
    }

    const center = getCurrency().center || LA_PLATA_CENTER;
    map = L.map('map').setView(center, 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    // Long-press on mobile (or right-click on desktop) drops a pin — taps/double-taps strictly pan & zoom
    map.on('contextmenu', async (e) => {
      const idx = getNextEmptyStopIndex();
      // Never auto-create a new stop; use "+" button to add more
      if (idx === -1) {
        showToast('Tocá "+" para agregar otro destino');
        return;
      }
      const { lat, lng } = e.latlng;
      stops[idx].coords = { lat, lon: lng };
      syncMarkers();
      updatePickHint();
      await reverseFillStop(idx, lat, lng);
      if (stops[idx] && stops[idx].marker) {
        stops[idx].marker.openPopup();
      }
      await fetchRoute();
      if (navigator.vibrate) {
        try { navigator.vibrate(25); } catch {}
      }
    });
  }

  async function reverseFillStop(index, lat, lon) {
    try {
      const res = await fetch(`/api/reverse?lat=${lat}&lon=${lon}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.shortName && stops[index]) {
        stops[index].text = data.shortName;
        stops[index].address = data.shortName;
        const input = document.querySelector(`[data-stop-index="${index}"]`);
        if (input) {
          input.value = data.shortName;
          const clr = input.parentElement && input.parentElement.querySelector('.stop-clear-btn');
          if (clr) clr.classList.remove('hidden');
        }
        calculate();
      }
    } catch {
      // ignore
    }
  }

  function updateFsHud(text) {
    const hud = $('fsRouteHud');
    if (!hud) return;
    if (isMapFullscreen && text) {
      hud.textContent = text;
      hud.classList.remove('hidden');
    } else {
      hud.classList.add('hidden');
    }
  }

  function clearAlternativeLayers() {
    altRouteLayers.forEach((lyr) => {
      if (map) map.removeLayer(lyr);
    });
    altRouteLayers = [];
  }

  function clearRouteOptionsUI() {
    routeAlternatives = [];
    selectedRouteIdx = 0;
    clearAlternativeLayers();
    const bar = $('routeOptionsBar');
    const list = $('routeOptionsList');
    if (bar) bar.classList.add('hidden');
    if (list) list.innerHTML = '';
  }

  function selectRouteOption(idx) {
    if (!routeAlternatives[idx]) return;
    selectedRouteIdx = idx;
    const chosen = routeAlternatives[idx];

    $('distanceKm').value = chosen.distanceKm;
    $('durationMin').value = chosen.durationMin;
    lastRouteGeometry = chosen.geometry;
    calculate();

    // Redraw layers so chosen route is highlighted on top and others are clickable dashed lines
    clearAlternativeLayers();
    if (routeLayer && map) {
      map.removeLayer(routeLayer);
      routeLayer = null;
    }

    routeAlternatives.forEach((alt, i) => {
      if (i === idx) return;
      const altLayer = L.geoJSON(alt.geometry, {
        style: { color: '#64748b', weight: 5, opacity: 0.65, dashArray: '8, 8' }
      }).addTo(map);
      altLayer.on('click', () => selectRouteOption(i));
      altRouteLayers.push(altLayer);
    });

    routeLayer = L.geoJSON(chosen.geometry, {
      style: { color: '#10b981', weight: 6, opacity: 0.95 }
    }).addTo(map);

    const validCount = stops.filter((s) => s.coords).length;
    const stopsTag = validCount > 2 ? ` · ${validCount} puntos` : '';
    const summary = `${chosen.distanceKm} km · ${chosen.durationMin} min${stopsTag}`;
    $('routeStatus').textContent = summary;
    updateFsHud(summary);

    // Update active state in route option buttons
    const list = $('routeOptionsList');
    if (list) {
      list.querySelectorAll('.route-option-btn').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.routeIdx) === idx);
      });
    }
  }

  function renderRouteOptionsUI() {
    const bar = $('routeOptionsBar');
    const list = $('routeOptionsList');
    if (!bar || !list) return;

    if (routeAlternatives.length <= 1) {
      bar.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    const minDur = Math.min(...routeAlternatives.map((r) => r.durationMin));
    const minDist = Math.min(...routeAlternatives.map((r) => r.distanceKm));

    list.innerHTML = routeAlternatives
      .map((alt, i) => {
        let tag = '';
        if (alt.durationMin === minDur && alt.distanceKm === minDist) {
          tag = 'Más rápida y corta';
        } else if (alt.durationMin === minDur) {
          tag = 'Más rápida';
        } else if (alt.distanceKm === minDist) {
          tag = 'Más corta';
        }
        return `
          <button type="button" class="route-option-btn ${i === selectedRouteIdx ? 'active' : ''}" data-route-idx="${i}">
            <strong>Opción ${i + 1}</strong>
            <span>${alt.distanceKm} km · ${alt.durationMin} min</span>
            ${tag ? `<span class="route-option-tag">${tag}</span>` : ''}
          </button>
        `;
      })
      .join('');

    list.querySelectorAll('.route-option-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectRouteOption(Number(btn.dataset.routeIdx));
      });
    });

    bar.classList.remove('hidden');
  }

  async function fetchRoute() {
    const validStops = stops.filter((s) => s.coords);
    if (validStops.length < 2) {
      if (routeLayer && map) {
        map.removeLayer(routeLayer);
        routeLayer = null;
      }
      clearRouteOptionsUI();
      lastRouteGeometry = null;
      $('routeStatus').textContent = '';
      updateFsHud('');
      return;
    }

    $('routeStatus').textContent = 'Calculando ruta...';
    try {
      const points = validStops.map((s) => `${s.coords.lon},${s.coords.lat}`).join(';');
      const res = await fetch(`/api/route?points=${encodeURIComponent(points)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error de ruta');

      routeAlternatives = Array.isArray(data.alternatives) && data.alternatives.length
        ? data.alternatives
        : [{ distanceKm: data.distanceKm, durationMin: data.durationMin, geometry: data.geometry }];

      selectRouteOption(0);
      renderRouteOptionsUI();

      // Fit bounds covering all returned route options so user can compare visually
      if (map) {
        const bounds = L.latLngBounds([]);
        if (routeLayer) bounds.extend(routeLayer.getBounds());
        altRouteLayers.forEach((lyr) => bounds.extend(lyr.getBounds()));
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [32, 32] });
      }
    } catch (err) {
      clearRouteOptionsUI();
      $('routeStatus').textContent = err.message || 'No se pudo calcular la ruta';
      updateFsHud('');
    }
  }

  function bindStopAutocomplete(input, list, index) {
    let timer = null;

    function getMatchingPlaces(q) {
      const needle = q.trim().toLowerCase();
      if (!needle) return savedPlaces.slice(0, 6);
      return savedPlaces.filter(
        (p) =>
          p.name.toLowerCase().includes(needle) ||
          (p.address && p.address.toLowerCase().includes(needle))
      );
    }

    function renderDropdown(placeMatches, geoMatches) {
      const items = [];
      placeMatches.forEach((p) => {
        items.push({ kind: 'place', label: `★ ${p.name} — ${p.address || ''}`, shortName: p.name, address: p.address || p.name, lat: p.lat, lon: p.lon });
      });
      geoMatches.forEach((r) => {
        items.push({ kind: 'geo', label: r.name, shortName: r.shortName, address: r.shortName, lat: r.lat, lon: r.lon });
      });

      if (!items.length) {
        list.classList.add('hidden');
        list.innerHTML = '';
        return;
      }

      list.innerHTML = items
        .map((it, i) => `<li data-idx="${i}" class="${it.kind === 'place' ? 'fav-suggestion' : ''}">${escapeHtml(it.label)}</li>`)
        .join('');
      list.classList.remove('hidden');

      list.querySelectorAll('li').forEach((li) => {
        li.addEventListener('click', async () => {
          const item = items[Number(li.dataset.idx)];
          stops[index].text = item.shortName;
          stops[index].address = item.address || item.shortName;
          stops[index].coords = { lat: item.lat, lon: item.lon };
          input.value = item.shortName;
          list.classList.add('hidden');
          initMap();
          syncMarkers();
          updatePickHint();
          const validCount = stops.filter((s) => s.coords).length;
          if (validCount >= 2) {
            await fetchRoute();
          } else if (map) {
            map.setView([item.lat, item.lon], 14);
          }
          calculate();
        });
      });
    }

    input.addEventListener('focus', () => {
      const q = input.value.trim();
      const favs = getMatchingPlaces(q);
      if (favs.length > 0 && q.length < 3) {
        renderDropdown(favs, []);
      }
    });

    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      const favs = getMatchingPlaces(q);

      if (q.length < 3) {
        renderDropdown(favs, []);
        return;
      }

      // Show matching favorites immediately while geocoding runs
      if (favs.length > 0) {
        renderDropdown(favs, []);
      }

      timer = setTimeout(async () => {
        try {
          const country = getCurrency().country;
          const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&country=${country}`);
          if (!res.ok) return;
          const results = await res.json();
          renderDropdown(getMatchingPlaces(input.value.trim()), results);
        } catch {
          // ignore
        }
      }, 380);
    });

    document.addEventListener('click', (e) => {
      if (!input.contains(e.target) && !list.contains(e.target)) {
        list.classList.add('hidden');
      }
    });
  }

  function applyGpsPosition(latitude, longitude, silent) {
    initMap();
    stops[0].coords = { lat: latitude, lon: longitude };
    syncMarkers();
    updatePickHint();
    reverseFillStop(0, latitude, longitude);
    if (map) map.setView([latitude, longitude], 14);
    if (stops.filter((s) => s.coords).length >= 2) {
      fetchRoute();
    } else if (!silent) {
      $('routeStatus').textContent = 'Ubicación fijada';
    }
  }

  function tryAutoGps() {
    if (!navigator.geolocation || !window.isSecureContext) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => applyGpsPosition(pos.coords.latitude, pos.coords.longitude, true),
      () => {}, // Stay calmly on La Plata if denied/unavailable
      { enableHighAccuracy: false, timeout: 5000 }
    );
  }

  function addStopSlot() {
    if (stops.length >= 12) {
      showToast('Máximo 12 paradas por ruta');
      return;
    }
    stops.push({ text: '', coords: null, marker: null });
    renderStopsUI();
    syncMarkers();
    if (isMapFullscreen) setMapFullscreen(false);
    const lastInput = document.querySelector(`[data-stop-index="${stops.length - 1}"]`);
    if (lastInput) {
      lastInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      lastInput.focus();
    }
    showToast('Nuevo destino agregado');
  }

  $('addStopBtn').addEventListener('click', addStopSlot);
  $('mapAddStopFab').addEventListener('click', addStopSlot);

  $('gpsBtn').addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Tu navegador no soporta GPS');
      return;
    }
    $('routeStatus').textContent = 'Buscando ubicación...';
    navigator.geolocation.getCurrentPosition(
      (pos) => applyGpsPosition(pos.coords.latitude, pos.coords.longitude, false),
      () => {
        $('routeStatus').textContent = '';
        showToast('No se pudo obtener tu ubicación (requiere HTTPS y permiso GPS)');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  $('swapBtn').addEventListener('click', async () => {
    stops.reverse();
    renderStopsUI();
    syncMarkers();
    updatePickHint();
    await fetchRoute();
    calculate();
  });

  $('centerLaPlataBtn').addEventListener('click', () => {
    initMap();
    if (map) map.setView(LA_PLATA_CENTER, 13);
  });

  $('clearMapBtn').addEventListener('click', () => {
    stops.forEach((s) => {
      if (s.marker && map) map.removeLayer(s.marker);
    });
    stops = [
      { text: '', coords: null, marker: null },
      { text: '', coords: null, marker: null }
    ];
    if (routeLayer && map) {
      map.removeLayer(routeLayer);
      routeLayer = null;
    }
    clearRouteOptionsUI();
    lastRouteGeometry = null;
    $('distanceKm').value = 0;
    $('durationMin').value = 0;
    $('waitMin').value = 0;
    $('routeStatus').textContent = '';
    updateFsHud('');
    renderStopsUI();
    calculate();
  });

  // ---------- Fullscreen map toggle ----------
  function setMapFullscreen(enable) {
    isMapFullscreen = enable;
    const wrapper = $('mapWrapper');
    const enterIcon = $('fsEnterIcon');
    const exitIcon = $('fsExitIcon');
    const fsBtn = $('fullscreenMapBtn');
    if (enable) {
      wrapper.classList.add('fullscreen');
      if (enterIcon) enterIcon.classList.add('hidden');
      if (exitIcon) exitIcon.classList.remove('hidden');
      if (fsBtn) {
        fsBtn.title = 'Salir de pantalla completa';
        fsBtn.setAttribute('aria-label', 'Salir de pantalla completa');
      }
      document.body.style.overflow = 'hidden';
      updateFsHud($('routeStatus').textContent);
    } else {
      wrapper.classList.remove('fullscreen');
      if (enterIcon) enterIcon.classList.remove('hidden');
      if (exitIcon) exitIcon.classList.add('hidden');
      if (fsBtn) {
        fsBtn.title = 'Pantalla completa';
        fsBtn.setAttribute('aria-label', 'Pantalla completa');
      }
      document.body.style.overflow = '';
      updateFsHud('');
    }
    renderMeterUI();
    applyMapHeading(currentHeading);
    setTimeout(() => map && map.invalidateSize(), 150);
  }

  $('fullscreenMapBtn').addEventListener('click', () => {
    initMap();
    setMapFullscreen(!isMapFullscreen);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('waitModal').classList.contains('hidden')) {
        // Keep wait active if user presses Escape; use button to resume
        return;
      }
      if (!$('quoteModal').classList.contains('hidden')) {
        closeQuoteModal();
      } else if (isMapFullscreen) {
        setMapFullscreen(false);
      }
    }
  });

  // ---------- Real-time GPS Taximeter (integrated on the main Map) ----------
  const STORAGE_METER = 'viajes_calc_meter_v1';
  let meterWatchId = null;
  let meterTimerId = null;
  let wakeLock = null;
  let gpsTrackLine = null;
  let gpsStartMarker = null;
  let gpsCurrentMarker = null;
  let gpsFollow = false;
  let currentHeading = 0;
  let continuousHeading = 0;
  let lastHeadingAnchor = null;
  let autoRecenterTimer = null;

  let meter = loadMeterState();

  function defaultMeterState() {
    return {
      status: 'idle', // 'idle' | 'running' | 'waiting' | 'finished'
      distanceKm: 0,
      driveMs: 0,
      waitMs: 0,
      currentWaitMs: 0,
      billableWaitMs: 0,
      lastTickAt: null,
      lastSpeedKmh: 0,
      lastAccuracyM: null,
      agreedFare: 0,
      plannedDurationMin: 0,
      track: [] // [[lon, lat], ...]
    };
  }

  function loadMeterState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_METER) || 'null');
      if (saved && ['idle', 'running', 'waiting', 'finished'].includes(saved.status)) {
        return { ...defaultMeterState(), ...saved };
      }
    } catch {
      // ignore
    }
    return defaultMeterState();
  }

  function saveMeterState() {
    try {
      localStorage.setItem(STORAGE_METER, JSON.stringify(meter));
    } catch {
      // ignore quota issues
    }
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatMMSS(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  }

  function advanceMeterClock() {
    const now = Date.now();
    if (!meter.lastTickAt) {
      meter.lastTickAt = now;
      return;
    }
    const delta = Math.max(0, now - meter.lastTickAt);
    meter.lastTickAt = now;
    if (meter.status === 'running') {
      meter.driveMs += delta;
    } else if (meter.status === 'waiting') {
      meter.waitMs += delta;
      meter.currentWaitMs = (meter.currentWaitMs || 0) + delta;
    }
  }

  function computeLiveMeterFare() {
    const km = meter.distanceKm;
    const driveMin = meter.driveMs / 60000;
    const waitMin = meter.waitMs / 60000;
    const tolls = numVal('tolls');
    const surge = parseFloat($('surge').value) || 1;
    const subtotal =
      settings.baseFare +
      km * settings.ratePerKm +
      driveMin * settings.ratePerMin +
      waitMin * settings.waitRatePerMin;
    const withSurge = subtotal * surge;
    const withMin = meter.status !== 'idle' ? Math.max(withSurge, settings.minFare) : withSurge;
    return withMin + tolls;
  }

  function computeBearing(lat1, lon1, lat2, lon2) {
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;
    const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
    const x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function setHeadingTarget(deg) {
    if (!Number.isFinite(deg)) return;
    const norm = ((deg % 360) + 360) % 360;
    const delta = ((norm - (continuousHeading % 360) + 540) % 360) - 180;
    // Ignore tiny jitter (< 2.5 degrees)
    if (Math.abs(delta) < 2.5) return;
    continuousHeading += delta;
    currentHeading = norm;
  }

  function getRouteInitialBearing(lat, lon) {
    if (!lastRouteGeometry || !Array.isArray(lastRouteGeometry.coordinates) || lastRouteGeometry.coordinates.length < 2) {
      return null;
    }
    const coords = lastRouteGeometry.coordinates;
    // Find nearest vertex along the planned route
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < coords.length - 1; i++) {
      const [cLon, cLat] = coords[i];
      const d = haversineKm(lat, lon, cLat, cLon);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    // Look ~40m ahead along the route for a stable road direction
    for (let j = bestIdx + 1; j < coords.length; j++) {
      const [tLon, tLat] = coords[j];
      const ahead = haversineKm(coords[bestIdx][1], coords[bestIdx][0], tLat, tLon);
      if (ahead >= 0.04 || j === coords.length - 1) {
        return computeBearing(coords[bestIdx][1], coords[bestIdx][0], tLat, tLon);
      }
    }
    return null;
  }

  function applyMapHeading(deg) {
    const rotator = $('mapRotator');
    const arrow = $('navArrow');
    const wrapper = $('mapWrapper');
    if (!rotator) return;
    const activeNav = isMapFullscreen && gpsFollow && (meter.status === 'running' || meter.status === 'waiting');
    if (activeNav) {
      const w = (wrapper && wrapper.clientWidth) || window.innerWidth;
      const h = (wrapper && wrapper.clientHeight) || window.innerHeight;
      const coverScale = Math.max(1.45, Math.min(2.25, Math.hypot(w, h) / Math.max(1, Math.min(w, h))));
      const angle = Number.isFinite(continuousHeading) ? continuousHeading : deg;
      rotator.style.transform = `rotate(${-angle}deg) scale(${coverScale.toFixed(2)})`;
      if (arrow) arrow.classList.remove('hidden');
    } else {
      rotator.style.transform = '';
      if (arrow) arrow.classList.add('hidden');
    }
  }

  function renderMeterUI() {
    const startBtn = $('meterStartBtn');
    const waitBtn = $('meterWaitBtn');
    const finishBtn = $('meterFinishBtn');
    const navOverlay = $('navControlsOverlay');
    const navWaitBtn = $('navWaitBtn');
    const navStatusPill = $('navStatusPill');
    const wrapper = $('mapWrapper');
    if (!startBtn) return;

    const isActive = meter.status === 'running' || meter.status === 'waiting';

    if (meter.status === 'idle') {
      startBtn.textContent = 'Iniciar viaje';
      startBtn.disabled = false;
      waitBtn.disabled = true;
      waitBtn.classList.remove('active');
      waitBtn.textContent = 'Espera';
      finishBtn.disabled = true;
    } else if (meter.status === 'running') {
      startBtn.textContent = 'Viajando...';
      startBtn.disabled = true;
      waitBtn.disabled = false;
      waitBtn.classList.remove('active');
      waitBtn.textContent = 'Espera';
      finishBtn.disabled = false;
    } else if (meter.status === 'waiting') {
      startBtn.textContent = 'En espera';
      startBtn.disabled = true;
      waitBtn.disabled = false;
      waitBtn.classList.add('active');
      waitBtn.textContent = 'Reanudar';
      finishBtn.disabled = false;
    } else if (meter.status === 'finished') {
      startBtn.textContent = 'Iniciar viaje';
      startBtn.disabled = false;
      waitBtn.disabled = true;
      waitBtn.classList.remove('active');
      waitBtn.textContent = 'Espera';
      finishBtn.disabled = true;
    }

    // Floating fullscreen navigation bar (fixed fare — never ticks up like a taximeter)
    if (navOverlay) {
      const showNav = isMapFullscreen && isActive;
      navOverlay.classList.toggle('hidden', !showNav);
      if (wrapper) wrapper.classList.toggle('nav-mode', showNav);
      if (showNav) {
        const priceEl = $('navLivePrice');
        if (meter.agreedFare && meter.agreedFare > 0) {
          priceEl.textContent = fmt(meter.agreedFare);
        } else {
          priceEl.textContent = 'En viaje';
        }
        const timeStr = meter.status === 'waiting' ? `Espera ${formatMMSS(meter.currentWaitMs || 0)}` : formatMMSS(meter.driveMs);
        $('navLiveMeta').textContent = `${meter.distanceKm.toFixed(2)} km · ${timeStr} · ${Math.round(meter.lastSpeedKmh || 0)} km/h`;
        navStatusPill.textContent = meter.status === 'waiting' ? 'En espera' : meter.agreedFare > 0 ? 'Tarifa fija' : 'En viaje';
        navStatusPill.classList.toggle('waiting', meter.status === 'waiting');
        navWaitBtn.textContent = meter.status === 'waiting' ? 'Reanudar' : 'Espera';
        navWaitBtn.classList.toggle('active', meter.status === 'waiting');
        // Hide the basic bottom pill so it doesn't overlap the nav overlay
        const hud = $('fsRouteHud');
        if (hud) hud.classList.add('hidden');
      }
    }

    applyMapHeading(currentHeading);
    renderWaitModal();
  }

  function syncGpsMapOverlay(currentLat, currentLon) {
    initMap();
    if (!map) return;
    const latLngs = meter.track.map(([lon, lat]) => [lat, lon]);

    if (latLngs.length > 0) {
      const start = latLngs[0];
      if (!gpsStartMarker) {
        gpsStartMarker = L.marker(start, { icon: makeMarkerIcon('#10b981', 'A') }).addTo(map);
      } else {
        gpsStartMarker.setLatLng(start);
      }
    } else if (gpsStartMarker) {
      map.removeLayer(gpsStartMarker);
      gpsStartMarker = null;
    }

    if (latLngs.length >= 2) {
      if (!gpsTrackLine) {
        gpsTrackLine = L.polyline(latLngs, { color: '#0ea5e9', weight: 6, opacity: 0.92 }).addTo(map);
      } else {
        gpsTrackLine.setLatLngs(latLngs);
      }
    } else if (gpsTrackLine) {
      map.removeLayer(gpsTrackLine);
      gpsTrackLine = null;
    }

    const pos =
      currentLat != null && currentLon != null
        ? [currentLat, currentLon]
        : latLngs.length > 0
          ? latLngs[latLngs.length - 1]
          : null;

    if (pos) {
      if (!gpsCurrentMarker) {
        gpsCurrentMarker = L.marker(pos, {
          icon: L.divIcon({
            className: 'gps-live-pin',
            html: '<div style="width:18px;height:18px;border-radius:50%;background:#0ea5e9;border:3px solid #fff;box-shadow:0 0 0 6px rgba(14,165,233,0.32);"></div>',
            iconSize: [18, 18],
            iconAnchor: [9, 9]
          })
        }).addTo(map);
      } else {
        gpsCurrentMarker.setLatLng(pos);
      }

      if (gpsFollow) {
        map.panTo(pos, { animate: true });
      }
    }
  }

  function makeCompactSnapshot() {
    try {
      const src = $('quoteCanvas');
      if (!src || !src.width || !src.height) return null;
      const targetW = 540;
      const scale = targetW / src.width;
      const off = document.createElement('canvas');
      off.width = targetW;
      off.height = Math.round(src.height * scale);
      off.getContext('2d').drawImage(src, 0, 0, off.width, off.height);
      return off.toDataURL('image/jpeg', 0.78);
    } catch {
      return null;
    }
  }

  function recenterAndZoomOnGps() {
    if (!map) return;
    const navZoom = 17;
    if (meter.track.length > 0) {
      const [lon, lat] = meter.track[meter.track.length - 1];
      map.setView([lat, lon], navZoom, { animate: true });
    } else if (gpsCurrentMarker) {
      map.setView(gpsCurrentMarker.getLatLng(), navZoom, { animate: true });
    } else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (map) map.setView([pos.coords.latitude, pos.coords.longitude], navZoom, { animate: true });
        },
        () => {}
      );
    }
  }

  function scheduleAutoRecenter() {
    clearTimeout(autoRecenterTimer);
    if (meter.status !== 'running' && meter.status !== 'waiting') return;
    autoRecenterTimer = setTimeout(() => {
      if (meter.status !== 'running' && meter.status !== 'waiting') return;
      gpsFollow = true;
      const btn = $('gpsFollowBtn');
      if (btn) btn.classList.add('active');
      syncGpsMapOverlay();
      recenterAndZoomOnGps();
      applyMapHeading(currentHeading);
    }, 8000);
  }

  function clearAutoRecenter() {
    clearTimeout(autoRecenterTimer);
    autoRecenterTimer = null;
  }

  function fitFullRoute() {
    initMap();
    if (!map) return;

    const bounds = L.latLngBounds([]);
    if (routeLayer && typeof routeLayer.getBounds === 'function') {
      bounds.extend(routeLayer.getBounds());
    }
    if (gpsTrackLine && typeof gpsTrackLine.getBounds === 'function') {
      bounds.extend(gpsTrackLine.getBounds());
    }
    stops.forEach((s) => {
      if (s.coords) bounds.extend([s.coords.lat, s.coords.lon]);
    });

    if (!bounds.isValid()) {
      showToast('No hay recorrido marcado todavía');
      return;
    }

    gpsFollow = false;
    $('gpsFollowBtn').classList.remove('active');
    applyMapHeading(currentHeading);

    const padBottom = isMapFullscreen && (meter.status === 'running' || meter.status === 'waiting') ? 160 : 52;
    setTimeout(() => {
      map.fitBounds(bounds, {
        paddingTopLeft: [40, 64],
        paddingBottomRight: [40, padBottom],
        animate: true,
        maxZoom: 17
      });
    }, 60);

    if (meter.status === 'running' || meter.status === 'waiting') {
      scheduleAutoRecenter();
    }
  }

  $('fitRouteBtn').addEventListener('click', fitFullRoute);

  $('gpsFollowBtn').addEventListener('click', () => {
    clearAutoRecenter();
    gpsFollow = !gpsFollow;
    $('gpsFollowBtn').classList.toggle('active', gpsFollow);
    if (gpsFollow) {
      if (map && (meter.status === 'running' || meter.status === 'waiting')) {
        map.setZoom(Math.max(map.getZoom(), 16));
      }
      syncGpsMapOverlay();
      if (!meter.track.length && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (map) map.setView([pos.coords.latitude, pos.coords.longitude], 16);
          },
          () => {}
        );
      }
    }
    applyMapHeading(currentHeading);
    renderWaitModal();
  });

  function getWaitGraceMin() {
    const v = Number(settings.waitGraceMin);
    return Number.isFinite(v) && v >= 0 ? v : 2;
  }

  function getWaitGraceMs() {
    return getWaitGraceMin() * 60000;
  }

  function commitCurrentWaitSession() {
    const sessionBillable = Math.max(0, (meter.currentWaitMs || 0) - getWaitGraceMs());
    meter.billableWaitMs = (meter.billableWaitMs || 0) + sessionBillable;
    meter.currentWaitMs = 0;
  }

  function getBillableWaitMs() {
    const activeSessionBillable = meter.status === 'waiting'
      ? Math.max(0, (meter.currentWaitMs || 0) - getWaitGraceMs())
      : 0;
    return (meter.billableWaitMs || 0) + activeSessionBillable;
  }

  function renderWaitModal() {
    const modal = $('waitModal');
    if (!modal) return;
    const shouldShow = meter.status === 'waiting';
    modal.classList.toggle('hidden', !shouldShow);
    if (!shouldShow) return;

    const graceMs = getWaitGraceMs();
    const graceMinLabel = formatMMSS(graceMs);
    const sessionWaitMs = meter.currentWaitMs || 0;
    const totalBillableMs = getBillableWaitMs();
    const inGrace = graceMs > 0 && sessionWaitMs < graceMs;

    const clockEl = $('waitModalClock');
    const subEl = $('waitModalSub');
    const badgeEl = $('waitGraceBadge');
    const barEl = $('waitGraceBar');
    const chargeEl = $('waitModalCharge');

    clockEl.textContent = formatMMSS(sessionWaitMs);
    clockEl.classList.toggle('billing', !inGrace);
    barEl.classList.toggle('billing', !inGrace);
    chargeEl.classList.toggle('billing', !inGrace && totalBillableMs > 0);

    if (inGrace) {
      const remainingMs = graceMs - sessionWaitMs;
      const pct = Math.max(0, Math.min(100, (remainingMs / graceMs) * 100));
      barEl.style.width = `${pct}%`;
      badgeEl.textContent = 'Gracia: sin cargo';
      badgeEl.classList.remove('warn');
      subEl.textContent = `Tiempo de gracia restante: ${formatMMSS(remainingMs)}`;
      if (totalBillableMs > 0) {
        const prevCost = (totalBillableMs / 60000) * settings.waitRatePerMin;
        chargeEl.textContent = `Sin cargo en esta pausa (acumulado: +${fmt(prevCost)})`;
      } else {
        chargeEl.textContent = 'Sin cargo adicional por espera';
      }
    } else {
      const extraCost = (totalBillableMs / 60000) * settings.waitRatePerMin;
      barEl.style.width = '100%';
      badgeEl.textContent = 'Cobrando espera';
      badgeEl.classList.add('warn');
      subEl.textContent = graceMs > 0
        ? `Facturable en esta pausa: ${formatMMSS(sessionWaitMs - graceMs)} (luego de ${graceMinLabel} min)`
        : `Facturable en esta pausa: ${formatMMSS(sessionWaitMs)}`;
      chargeEl.textContent = `Recargo acumulado de espera: +${fmt(extraCost)}`;
    }
  }

  function syncMeterToCalculator() {
    const distKm = Math.round(meter.distanceKm * 100) / 100;
    $('distanceKm').value = distKm;
    const actualDriveMin = Math.round(meter.driveMs / 60000);
    // Base expected duration: planned route duration if set, otherwise ~30 km/h urban average (2 min/km)
    const baseExpectedMin = meter.plannedDurationMin > 0
      ? meter.plannedDurationMin
      : distKm > 0
        ? Math.max(1, Math.round(distKm * 2))
        : 0;

    let billedDurationMin = baseExpectedMin;
    let significantDelayMin = 0;

    if (baseExpectedMin > 0) {
      const threshold = Math.max(8, Math.round(baseExpectedMin * 0.5));
      if (actualDriveMin > baseExpectedMin + threshold) {
        billedDurationMin = actualDriveMin;
        significantDelayMin = actualDriveMin - baseExpectedMin;
      }
    }

    const billableWaitMin = Math.ceil(getBillableWaitMs() / 60000);

    $('durationMin').value = billedDurationMin;
    $('waitMin').value = billableWaitMin;
    calculate();
    return { actualDriveMin, billedDurationMin, significantDelayMin, billableWaitMin };
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => {
          wakeLock = null;
        });
      }
    } catch {
      // ignore if unsupported/denied
    }
  }

  function releaseWakeLock() {
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  function startMeterLoop() {
    if (meterTimerId) clearInterval(meterTimerId);
    meterTimerId = setInterval(() => {
      advanceMeterClock();
      renderMeterUI();
      if (meter.status === 'running' || meter.status === 'waiting') {
        saveMeterState();
      }
    }, 1000);
  }

  function stopMeterLoop() {
    if (meterTimerId) {
      clearInterval(meterTimerId);
      meterTimerId = null;
    }
  }

  let nativeBgWatchId = null;

  function getNativeBgGeo() {
    return (
      window.Capacitor &&
      window.Capacitor.isNativePlatform &&
      window.Capacitor.isNativePlatform() &&
      window.Capacitor.Plugins &&
      window.Capacitor.Plugins.BackgroundGeolocation
    ) || null;
  }

  function handleGpsPosition(latitude, longitude, accuracy, speed, heading) {
    meter.lastAccuracyM = accuracy;
    meter.lastSpeedKmh = speed != null && Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : meter.lastSpeedKmh;

    // Ignore poor GPS readings to avoid phantom distance while stopped
    if (accuracy && accuracy > 30) {
      renderMeterUI();
      return;
    }

    // Update heading-up angle from GPS heading, accumulated movement bearing, or planned route
    if (heading != null && Number.isFinite(heading) && (speed == null || speed > 0.6)) {
      setHeadingTarget(heading);
      lastHeadingAnchor = { lat: latitude, lon: longitude };
    } else {
      if (!lastHeadingAnchor) {
        lastHeadingAnchor = { lat: latitude, lon: longitude };
        const routeBearing = getRouteInitialBearing(latitude, longitude);
        if (routeBearing != null) setHeadingTarget(routeBearing);
      } else {
        const movedFromAnchor = haversineKm(lastHeadingAnchor.lat, lastHeadingAnchor.lon, latitude, longitude);
        if (movedFromAnchor >= 0.01) {
          setHeadingTarget(computeBearing(lastHeadingAnchor.lat, lastHeadingAnchor.lon, latitude, longitude));
          lastHeadingAnchor = { lat: latitude, lon: longitude };
        }
      }
    }

    if (meter.status === 'running') {
      const isStationary = speed != null && Number.isFinite(speed) && speed < 0.8; // < ~2.9 km/h
      if (meter.track.length === 0) {
        meter.track.push([longitude, latitude]);
      } else if (!isStationary) {
        const [prevLon, prevLat] = meter.track[meter.track.length - 1];
        const stepKm = haversineKm(prevLat, prevLon, latitude, longitude);
        // Ignore GPS jitter (< 15 meters) and impossible teleports (>= 2 km)
        if (stepKm >= 0.015 && stepKm < 2.0) {
          meter.distanceKm += stepKm;
          meter.track.push([longitude, latitude]);
        }
      }
      saveMeterState();
    }
    syncGpsMapOverlay(latitude, longitude);
    renderMeterUI();
  }

  function stopGpsWatch() {
    if (nativeBgWatchId !== null) {
      const bgGeo = getNativeBgGeo();
      const idToRemove = nativeBgWatchId;
      nativeBgWatchId = null;
      if (bgGeo) {
        bgGeo.removeWatcher({ id: idToRemove }).catch(() => {});
      }
    }
    if (meterWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(meterWatchId);
      meterWatchId = null;
    }
  }

  function startGpsWatch() {
    const bgGeo = getNativeBgGeo();
    if (bgGeo) {
      // Avoid recreating an already-active native foreground service watcher
      if (nativeBgWatchId !== null) return true;
      bgGeo
        .addWatcher(
          {
            backgroundTitle: 'Viaje en curso',
            backgroundMessage: 'Registrando el recorrido con GPS...',
            requestPermissions: true,
            stale: false,
            distanceFilter: 10
          },
          (location, error) => {
            if (error) {
              if (error.code === 'NOT_AUTHORIZED') {
                showToast('Activá el permiso de ubicación "Todo el tiempo" en Ajustes.');
              }
              return;
            }
            if (location) {
              handleGpsPosition(
                location.latitude,
                location.longitude,
                location.accuracy,
                location.speed,
                location.bearing
              );
            }
          }
        )
        .then((id) => {
          nativeBgWatchId = id;
        })
        .catch(() => {
          showToast('No se pudo iniciar el GPS en segundo plano');
        });
      return true;
    }

    if (!navigator.geolocation) {
      showToast('Tu navegador no soporta GPS');
      return false;
    }
    stopGpsWatch();
    meterWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        handleGpsPosition(latitude, longitude, accuracy, speed, heading);
      },
      (err) => {
        if (err && err.code === 1) {
          showToast('Permiso de GPS denegado. Activá la ubicación en tu navegador.');
        } else {
          showToast('Señal GPS no disponible (requiere HTTPS en celular).');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 10000
      }
    );
    return true;
  }

  $('meterStartBtn').addEventListener('click', () => {
    if (!getNativeBgGeo() && !navigator.geolocation) {
      showToast('Tu navegador no soporta GPS');
      return;
    }
    // Lock the quoted fare and planned duration at trip start (if a route/distance was set)
    const hasPlannedDistance = numVal('distanceKm') > 0 && lastCalc && lastCalc.finalPrice > 0;
    const agreedFare = hasPlannedDistance ? lastCalc.finalPrice : 0;
    const plannedDurationMin = hasPlannedDistance ? Math.round(numVal('durationMin')) : 0;

    meter = {
      status: 'running',
      distanceKm: 0,
      driveMs: 0,
      waitMs: 0,
      currentWaitMs: 0,
      billableWaitMs: 0,
      lastTickAt: Date.now(),
      lastSpeedKmh: 0,
      lastAccuracyM: null,
      agreedFare,
      plannedDurationMin,
      track: []
    };
    saveMeterState();
    $('roundTrip').checked = false;
    gpsFollow = true;
    currentHeading = 0;
    continuousHeading = 0;
    lastHeadingAnchor = null;
    if (stops[0] && stops[0].coords) {
      const initBearing = getRouteInitialBearing(stops[0].coords.lat, stops[0].coords.lon);
      if (initBearing != null) {
        currentHeading = initBearing;
        continuousHeading = initBearing;
      }
    }
    $('gpsFollowBtn').classList.add('active');
    // Ensure map section is visible and open fullscreen navigation immediately on tap
    const mapSection = $('mapSection');
    if (mapSection) mapSection.classList.remove('hidden');
    document.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === 'map');
    });
    initMap();
    setMapFullscreen(true);
    if (map) {
      map.setZoom(17);
    }
    renderMeterUI();
    updatePickHint();

    // Start background GPS / timers safely after opening navigation view
    try {
      startGpsWatch();
    } catch {
      showToast('No se pudo iniciar el GPS');
    }
    startMeterLoop();
    requestWakeLock();
    showToast(agreedFare > 0 ? `Viaje iniciado · Tarifa fija ${fmt(agreedFare)}` : 'Viaje iniciado · Modo navegación');
  });

  function toggleMeterWait() {
    advanceMeterClock();
    if (meter.status === 'running') {
      meter.status = 'waiting';
      meter.currentWaitMs = 0; // Fresh grace period each time "Espera" is pressed
      meter.lastSpeedKmh = 0;
      const gMin = getWaitGraceMin();
      showToast(gMin > 0 ? `Modo espera activado · ${gMin} min de gracia` : 'Modo espera activado');
    } else if (meter.status === 'waiting') {
      commitCurrentWaitSession();
      meter.status = 'running';
      showToast('Viaje reanudado');
    }
    saveMeterState();
    renderMeterUI();
  }

  function resetMapToZero() {
    stops.forEach((s) => {
      if (s.marker && map) map.removeLayer(s.marker);
    });
    stops = [
      { text: '', address: '', coords: null, marker: null },
      { text: '', address: '', coords: null, marker: null }
    ];
    if (routeLayer && map) {
      map.removeLayer(routeLayer);
      routeLayer = null;
    }
    if (gpsTrackLine && map) {
      map.removeLayer(gpsTrackLine);
      gpsTrackLine = null;
    }
    if (gpsStartMarker && map) {
      map.removeLayer(gpsStartMarker);
      gpsStartMarker = null;
    }
    if (gpsCurrentMarker && map) {
      map.removeLayer(gpsCurrentMarker);
      gpsCurrentMarker = null;
    }
    clearRouteOptionsUI();
    lastRouteGeometry = null;
    $('distanceKm').value = 0;
    $('durationMin').value = 0;
    $('waitMin').value = 0;
    $('routeStatus').textContent = '';
    updateFsHud('');
    renderStopsUI();
    calculate();
    if (map) {
      map.setView(LA_PLATA_CENTER, 13);
    }
  }

  $('meterWaitBtn').addEventListener('click', toggleMeterWait);
  $('navWaitBtn').addEventListener('click', toggleMeterWait);
  $('resumeFromWaitBtn').addEventListener('click', toggleMeterWait);
  $('finishFromWaitBtn').addEventListener('click', finishMeterTrip);

  async function finishMeterTrip() {
    advanceMeterClock();
    if (meter.status === 'waiting') {
      commitCurrentWaitSession();
    }
    meter.status = 'finished';
    meter.lastTickAt = null;
    meter.lastSpeedKmh = 0;
    stopGpsWatch();
    stopMeterLoop();
    releaseWakeLock();
    saveMeterState();
    const syncInfo = syncMeterToCalculator();
    renderMeterUI();

    // Load recorded GPS track into route geometry so the visual quote card shows the real driven route!
    if (meter.track.length >= 2) {
      lastRouteGeometry = {
        type: 'LineString',
        coordinates: meter.track
      };
      const first = meter.track[0];
      const last = meter.track[meter.track.length - 1];
      stops.forEach((s) => {
        if (s.marker && map) map.removeLayer(s.marker);
      });
      stops = [
        { text: 'Inicio (GPS)', coords: { lat: first[1], lon: first[0] }, marker: null },
        { text: 'Fin (GPS)', coords: { lat: last[1], lon: last[0] }, marker: null }
      ];
      if (map && gpsTrackLine) {
        map.fitBounds(gpsTrackLine.getBounds(), { padding: [28, 28] });
      }
      await Promise.all([
        reverseFillStop(0, first[1], first[0]),
        reverseFillStop(1, last[1], last[0])
      ]);
      calculate();
    }

    if (isMapFullscreen) setMapFullscreen(false);
    clearAutoRecenter();
    gpsFollow = false;
    $('gpsFollowBtn').classList.remove('active');
    updatePickHint();

    // Automatically generate the route image modal and save snapshot to history
    $('quoteModal').classList.remove('hidden');
    $('quoteLoading').classList.remove('hidden');
    try {
      await renderQuoteCanvas({ isFinal: true });
      const routeImg = makeCompactSnapshot();
      if (lastCalc && lastCalc.km > 0) {
        const label =
          lastCalc.note ||
          (lastCalc.stopsText && lastCalc.stopsText.length >= 2
            ? lastCalc.stopsText.join(' → ')
            : `Viaje GPS de ${lastCalc.km.toFixed(1)} km`);
        history.unshift({
          date: new Date().toISOString(),
          label,
          km: lastCalc.km,
          min: lastCalc.min,
          waitMin: lastCalc.waitMin,
          tolls: lastCalc.tolls,
          roundTrip: false,
          finalPrice: lastCalc.finalPrice,
          totalCost: lastCalc.totalCost,
          netProfit: lastCalc.netProfit,
          routeImg
        });
        saveHistory();
        renderHistory();
      }
    } catch {
      showToast('No se pudo generar la imagen del recorrido');
    } finally {
      $('quoteLoading').classList.add('hidden');
    }

    if (syncInfo && syncInfo.significantDelayMin > 0) {
      showToast(`Viaje finalizado · Demora significativa (+${syncInfo.significantDelayMin} min) aplicada`);
    } else {
      showToast('Viaje finalizado · Guardado en Historial');
    }

    // Reset map & inputs back to 0 ready for the next trip (quote modal stays open with the generated image)
    meter = defaultMeterState();
    saveMeterState();
    resetMapToZero();
    renderMeterUI();
  }

  $('meterFinishBtn').addEventListener('click', finishMeterTrip);
  $('navFinishBtn').addEventListener('click', finishMeterTrip);

  // Restore ongoing meter state if page was reloaded mid-trip
  if (meter.status === 'running' || meter.status === 'waiting') {
    advanceMeterClock();
    startGpsWatch();
    startMeterLoop();
    requestWakeLock();
  }
  renderMeterUI();

  // Re-acquire GPS watch and screen wake lock when returning from another app (e.g. WhatsApp)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (meter.status === 'running' || meter.status === 'waiting')) {
      advanceMeterClock();
      startGpsWatch();
      requestWakeLock();
      renderMeterUI();
    }
  });

  // Toggle collapsible favorites dropdown
  if ($('savedPlacesToggle')) {
    $('savedPlacesToggle').addEventListener('click', () => {
      const panel = $('savedPlacesChips');
      const btn = $('savedPlacesToggle');
      if (!panel || !btn) return;
      const isClosed = panel.classList.contains('hidden');
      panel.classList.toggle('hidden', !isClosed);
      btn.setAttribute('aria-expanded', String(isClosed));
    });
  }

  // ---------- Saved Places (Favoritas) ----------
  function renderSavedPlaces() {
    const bar = $('savedPlacesBar');
    const chips = $('savedPlacesChips');
    const list = $('savedPlacesList');

    if (bar && chips) {
      const countEl = $('savedPlacesCount');
      const toggleBtn = $('savedPlacesToggle');
      if (countEl) countEl.textContent = String(savedPlaces.length);

      if (savedPlaces.length === 0) {
        bar.classList.add('hidden');
        chips.classList.add('hidden');
        if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
        chips.innerHTML = '';
      } else {
        bar.classList.remove('hidden');
        chips.innerHTML = savedPlaces
          .map((p) => `<button type="button" class="place-chip" data-place-id="${p.id}">★ ${escapeHtml(p.name)}</button>`)
          .join('');

        chips.querySelectorAll('[data-place-id]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const place = savedPlaces.find((p) => String(p.id) === btn.dataset.placeId);
            if (!place) return;
            // Auto-collapse favorites dropdown after choosing one
            chips.classList.add('hidden');
            if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
            await selectSavedPlaceAsDestination(place);
          });
        });
      }
    }

    if (list) {
      if (savedPlaces.length === 0) {
        list.innerHTML = '<p class="empty-state" style="padding:14px 8px;">Todavía no guardaste direcciones favoritas. También podés tocar <strong>★</strong> al lado de cualquier parada en el mapa.</p>';
      } else {
        list.innerHTML = savedPlaces
          .map((p) => `
            <div class="saved-place-item">
              <div class="saved-place-info">
                <strong>★ ${escapeHtml(p.name)}</strong>
                <small>${escapeHtml(p.address)}</small>
              </div>
              <button type="button" class="btn btn-danger-ghost btn-sm" data-del-place="${p.id}" title="Eliminar">×</button>
            </div>
          `)
          .join('');

        list.querySelectorAll('[data-del-place]').forEach((btn) => {
          btn.addEventListener('click', () => {
            savedPlaces = savedPlaces.filter((p) => String(p.id) !== btn.dataset.delPlace);
            savePlaces();
            renderSavedPlaces();
            showToast('Dirección eliminada');
          });
        });
      }
    }
  }

  async function selectSavedPlaceAsDestination(place) {
    initMap();
    // Target the last empty destination slot; if Origin is also empty, use Destino (index 1)
    let targetIdx = stops.findIndex((s, i) => i > 0 && !s.coords);
    if (targetIdx === -1) {
      // If all destinations are filled, replace the final destination
      targetIdx = stops.length - 1;
    }

    stops[targetIdx].text = place.name;
    stops[targetIdx].address = place.address || place.name;
    stops[targetIdx].coords = { lat: place.lat, lon: place.lon };
    renderStopsUI();
    syncMarkers();
    updatePickHint();

    const validCount = stops.filter((s) => s.coords).length;
    if (validCount >= 2) {
      await fetchRoute();
      showToast(`Ruta trazada hacia ${place.name}`);
      calculate();
      return;
    }

    // Only destination was set so far: try GPS for Origin to trace the route automatically!
    if (navigator.geolocation && window.isSecureContext) {
      $('routeStatus').textContent = 'Buscando tu ubicación para trazar la ruta...';
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          stops[0].coords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          syncMarkers();
          updatePickHint();
          reverseFillStop(0, pos.coords.latitude, pos.coords.longitude);
          await fetchRoute();
          showToast(`Ruta trazada hacia ${place.name}`);
        },
        () => {
          if (map) map.setView([place.lat, place.lon], 14);
          $('routeStatus').textContent = `Destino: ${place.name} (marcá el origen)`;
          showToast(`Destino fijado: ${place.name}. Marcá el origen.`);
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      if (map) map.setView([place.lat, place.lon], 14);
      $('routeStatus').textContent = `Destino: ${place.name} (marcá el origen)`;
      showToast(`Destino fijado: ${place.name}. Marcá el origen.`);
    }
  }

  // Autocomplete for adding a new saved place in Settings
  (function initNewPlaceAutocomplete() {
    const input = $('newPlaceAddr');
    const list = $('newPlaceResults');
    if (!input || !list) return;
    let timer = null;

    input.addEventListener('input', () => {
      pendingNewPlaceCoords = null;
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 3) {
        list.classList.add('hidden');
        list.innerHTML = '';
        return;
      }
      timer = setTimeout(async () => {
        try {
          const country = getCurrency().country;
          const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&country=${country}`);
          if (!res.ok) return;
          const results = await res.json();
          if (!results.length) {
            list.classList.add('hidden');
            return;
          }
          list.innerHTML = results
            .map((r, i) => `<li data-idx="${i}">${escapeHtml(r.name)}</li>`)
            .join('');
          list.classList.remove('hidden');

          list.querySelectorAll('li').forEach((li) => {
            li.addEventListener('click', () => {
              const item = results[Number(li.dataset.idx)];
              input.value = item.shortName;
              pendingNewPlaceCoords = { lat: item.lat, lon: item.lon, address: item.shortName };
              list.classList.add('hidden');
            });
          });
        } catch {
          // ignore
        }
      }, 380);
    });

    document.addEventListener('click', (e) => {
      if (!input.contains(e.target) && !list.contains(e.target)) {
        list.classList.add('hidden');
      }
    });
  })();

  $('addPlaceBtn').addEventListener('click', async () => {
    const name = $('newPlaceName').value.trim();
    const addrText = $('newPlaceAddr').value.trim();
    if (!name) {
      showToast('Ingresá un nombre corto (ej: Casa)');
      $('newPlaceName').focus();
      return;
    }
    if (!pendingNewPlaceCoords) {
      if (addrText.length < 3) {
        showToast('Buscá y elegí una dirección de la lista');
        $('newPlaceAddr').focus();
        return;
      }
      // Try quick geocode lookup if user didn't click a suggestion
      try {
        const country = getCurrency().country;
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(addrText)}&country=${country}`);
        const results = await res.json();
        if (!results.length) {
          showToast('No encontramos esa dirección. Elegí una opción de la lista.');
          return;
        }
        pendingNewPlaceCoords = { lat: results[0].lat, lon: results[0].lon, address: results[0].shortName };
      } catch {
        showToast('Error al buscar la dirección');
        return;
      }
    }

    savedPlaces.unshift({
      id: Date.now(),
      name,
      address: pendingNewPlaceCoords.address || addrText,
      lat: pendingNewPlaceCoords.lat,
      lon: pendingNewPlaceCoords.lon
    });
    savePlaces();
    renderSavedPlaces();
    $('newPlaceName').value = '';
    $('newPlaceAddr').value = '';
    pendingNewPlaceCoords = null;
    showToast(`"${name}" guardada en Favoritas`);
  });

  // Disable auto-follow when user pans the map
  initMap();
  if (map) {
    map.on('dragstart', () => {
      gpsFollow = false;
      const btn = $('gpsFollowBtn');
      if (btn) btn.classList.remove('active');
      applyMapHeading(currentHeading);
      scheduleAutoRecenter();
    });
    map.on('dragend', () => {
      if (!gpsFollow) scheduleAutoRecenter();
    });
  }

  // ---------- Init (opens directly on Map + GPS) ----------
  populateSettingsUI();
  setSurge(1);
  renderHistory();
  renderSavedPlaces();
  renderStopsUI();
  setTimeout(() => {
    map && map.invalidateSize();
    syncGpsMapOverlay();
    if (!gpsAutoTried && !stops[0].coords) {
      gpsAutoTried = true;
      tryAutoGps();
    }
  }, 150);
})();
