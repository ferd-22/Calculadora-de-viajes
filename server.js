const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Small in-memory cache to stay polite with public OpenStreetMap/OSRM APIs
const cache = new Map();
const CACHE_TTL_MS = 1000 * 60 * 15;

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.time > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key, data) {
  if (cache.size > 200) {
    const firstKey = cache.keys().next().value;
    cache.delete(firstKey);
  }
  cache.set(key, { data, time: Date.now() });
}

const OSM_HEADERS = {
  'User-Agent': 'CalculadoraDeViajes/1.0 (https://railway.app)',
  'Accept-Language': 'es-AR,es;q=0.9,en;q=0.5'
};

// Health check for Railway
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'calculadora-de-viajes', time: new Date().toISOString() });
});

// Forward geocoding (address -> coordinates)
app.get('/api/geocode', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const country = String(req.query.country || 'ar').trim().toLowerCase();
    if (q.length < 3) {
      return res.json([]);
    }

    const cacheKey = `geo:${country}:${q.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      limit: '5',
      addressdetails: '1'
    });
    if (country && country !== 'all') {
      params.set('countrycodes', country);
    }

    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
      headers: OSM_HEADERS,
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'No se pudo consultar el servicio de direcciones.' });
    }

    const data = await response.json();
    const results = data.map((item) => ({
      name: item.display_name,
      shortName: item.name || item.display_name.split(',')[0],
      lat: Number(item.lat),
      lon: Number(item.lon)
    }));

    setCached(cacheKey, results);
    res.json(results);
  } catch (err) {
    console.error('Geocode error:', err.message);
    res.status(502).json({ error: 'Error al buscar la dirección. Podés ingresar km y minutos manualmente.' });
  }
});

// Reverse geocoding (coordinates -> address)
app.get('/api/reverse', async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Coordenadas inválidas.' });
    }

    const cacheKey = `rev:${lat.toFixed(4)}:${lon.toFixed(4)}`;
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      format: 'jsonv2',
      zoom: '18'
    });

    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, {
      headers: OSM_HEADERS,
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'No se pudo obtener la dirección.' });
    }

    const data = await response.json();
    const addr = data.address || {};
    const road = [addr.road, addr.house_number].filter(Boolean).join(' ');
    const city = addr.city || addr.town || addr.village || addr.suburb || '';
    const shortName = [road, city].filter(Boolean).join(', ') || data.display_name || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

    const result = { name: data.display_name || shortName, shortName, lat, lon };
    setCached(cacheKey, result);
    res.json(result);
  } catch (err) {
    console.error('Reverse geocode error:', err.message);
    res.status(502).json({ error: 'Error al obtener la dirección.' });
  }
});

// Route calculation via OSRM (supports 2+ waypoints)
app.get('/api/route', async (req, res) => {
  try {
    let coordPairs = [];

    if (req.query.points) {
      const rawPoints = String(req.query.points).split(';').map((p) => p.trim()).filter(Boolean);
      for (const part of rawPoints) {
        const [lonStr, latStr] = part.split(',');
        const lon = Number(lonStr);
        const lat = Number(latStr);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
          return res.status(400).json({ error: 'Coordenadas de parada inválidas.' });
        }
        coordPairs.push({ lon, lat });
      }
    } else {
      const fromLat = Number(req.query.fromLat);
      const fromLon = Number(req.query.fromLon);
      const toLat = Number(req.query.toLat);
      const toLon = Number(req.query.toLon);
      if (![fromLat, fromLon, toLat, toLon].every(Number.isFinite)) {
        return res.status(400).json({ error: 'Coordenadas de ruta inválidas.' });
      }
      coordPairs = [
        { lon: fromLon, lat: fromLat },
        { lon: toLon, lat: toLat }
      ];
    }

    if (coordPairs.length < 2) {
      return res.status(400).json({ error: 'Se necesitan al menos origen y destino.' });
    }
    if (coordPairs.length > 12) {
      return res.status(400).json({ error: 'Máximo 12 puntos por ruta.' });
    }

    const coordsPath = coordPairs.map((c) => `${c.lon},${c.lat}`).join(';');
    const cacheKey = `route:${coordPairs.map((c) => `${c.lat.toFixed(4)},${c.lon.toFixed(4)}`).join('>')}`;
    const cached = getCached(cacheKey);
    if (cached) return res.json(cached);

    const url = `https://router.project-osrm.org/route/v1/driving/${coordsPath}?overview=full&geometries=geojson&alternatives=3`;
    const response = await fetch(url, {
      headers: OSM_HEADERS,
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return res.status(502).json({ error: 'No se pudo calcular la ruta.' });
    }

    const data = await response.json();
    if (data.code !== 'Ok' || !data.routes || !data.routes.length) {
      return res.status(404).json({ error: 'No se encontró una ruta entre esos puntos.' });
    }

    const alternatives = data.routes.slice(0, 3).map((r) => ({
      distanceKm: Math.round((r.distance / 1000) * 100) / 100,
      durationMin: Math.max(1, Math.round(r.duration / 60)),
      geometry: r.geometry
    }));

    const primary = alternatives[0];
    const result = {
      distanceKm: primary.distanceKm,
      durationMin: primary.durationMin,
      geometry: primary.geometry,
      alternatives
    };

    setCached(cacheKey, result);
    res.json(result);
  } catch (err) {
    console.error('Route error:', err.message);
    res.status(502).json({ error: 'Error al calcular la ruta. Podés ingresar km y minutos manualmente.' });
  }
});

// Same-origin OSM tile proxy so the visual quote card <canvas> isn't tainted by CORS
app.get('/api/tile/:z/:x/:y.png', async (req, res) => {
  try {
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const y = Number(req.params.y);
    if (![z, x, y].every(Number.isInteger) || z < 0 || z > 19 || x < 0 || y < 0) {
      return res.status(400).send('Invalid tile');
    }

    const tileUrl = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    const response = await fetch(tileUrl, {
      headers: OSM_HEADERS,
      signal: AbortSignal.timeout(8000)
    });

    if (!response.ok) {
      return res.status(502).send('Tile unavailable');
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'public, max-age=86400');
    res.send(buffer);
  } catch (err) {
    console.error('Tile proxy error:', err.message);
    res.status(502).send('Tile error');
  }
});

// SPA fallback
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Calculadora de Viajes escuchando en http://localhost:${PORT}`);
});
