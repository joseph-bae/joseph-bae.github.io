(() => {
  'use strict';

  const ORS_STORAGE_KEY = 'topdown_forecast_ors_key';
  const MIN_TEMP_STORAGE_KEY = 'topdown_forecast_min_temp_f';
  const DEFAULT_MIN_TEMP_F = 40;
  const RAIN_WATCH_PROB = 20;
  const RAIN_HIGH_PROB = 50;
  const RAIN_INCH_THRESHOLD = 0.02;

  const COLORS = {
    dry: '#167c70',
    watch: '#d99416',
    cold: '#5c6bc0',
    rain: '#2b6cb0',
  };

  const WMO_INFO = {
    0: { label: 'Clear sky', icon: '☀️', wet: false },
    1: { label: 'Mainly clear', icon: '🌤️', wet: false },
    2: { label: 'Partly cloudy', icon: '⛅', wet: false },
    3: { label: 'Overcast', icon: '☁️', wet: false },
    45: { label: 'Fog', icon: '🌫️', wet: false },
    48: { label: 'Rime fog', icon: '🌫️', wet: false },
    51: { label: 'Light drizzle', icon: '🌦️', wet: true },
    53: { label: 'Drizzle', icon: '🌦️', wet: true },
    55: { label: 'Heavy drizzle', icon: '🌧️', wet: true },
    56: { label: 'Freezing drizzle', icon: '🌧️', wet: true },
    57: { label: 'Freezing drizzle', icon: '🌧️', wet: true },
    61: { label: 'Light rain', icon: '🌦️', wet: true },
    63: { label: 'Rain', icon: '🌧️', wet: true },
    65: { label: 'Heavy rain', icon: '🌧️', wet: true },
    66: { label: 'Freezing rain', icon: '🌧️', wet: true },
    67: { label: 'Freezing rain', icon: '🌧️', wet: true },
    71: { label: 'Light snow', icon: '🌨️', wet: true },
    73: { label: 'Snow', icon: '🌨️', wet: true },
    75: { label: 'Heavy snow', icon: '❄️', wet: true },
    77: { label: 'Snow grains', icon: '🌨️', wet: true },
    80: { label: 'Light showers', icon: '🌦️', wet: true },
    81: { label: 'Rain showers', icon: '🌧️', wet: true },
    82: { label: 'Heavy showers', icon: '⛈️', wet: true },
    85: { label: 'Snow showers', icon: '🌨️', wet: true },
    86: { label: 'Snow showers', icon: '❄️', wet: true },
    95: { label: 'Thunderstorm', icon: '⛈️', wet: true },
    96: { label: 'Thunderstorm + hail', icon: '⛈️', wet: true },
    99: { label: 'Severe thunderstorm', icon: '⛈️', wet: true },
  };

  const state = {
    map: null,
    mapLoaded: false,
    pendingRender: null,
    markers: [],
    selectedStart: null,
    selectedEnd: null,
    routeData: null,      // { coords: [[lat, lon], ...], totalDistM, totalDurS, provider, startName, endName }
    checkpoints: [],      // [{ index, label, lat, lon, distMi, elapsedSec, coordIdx, weather: hourly }]
    departureOffsetHours: 0,
    minTempF: DEFAULT_MIN_TEMP_F,
    baseTimeUnix: Math.floor(Date.now() / 1000),
    routeRunId: 0,
    reverseGeoCache: new Map(),
  };

  const el = {};

  function init() {
    el.form = document.getElementById('routeForm');
    el.startInput = document.getElementById('startInput');
    el.endInput = document.getElementById('endInput');
    el.startSuggestions = document.getElementById('startSuggestions');
    el.endSuggestions = document.getElementById('endSuggestions');
    el.locateBtn = document.getElementById('locateBtn');
    el.swapBtn = document.getElementById('swapBtn');
    el.checkBtn = document.getElementById('checkBtn');
    el.statusBar = document.getElementById('statusBar');
    el.engineBadge = document.getElementById('engineBadge');
    el.engineBadgeText = document.getElementById('engineBadgeText');
    el.orsKeyInput = document.getElementById('orsKeyInput');
    el.orsKeyState = document.getElementById('orsKeyState');
    el.minTempInput = document.getElementById('minTempInput');
    el.saveOrsKeyBtn = document.getElementById('saveOrsKeyBtn');
    el.clearOrsKeyBtn = document.getElementById('clearOrsKeyBtn');

    el.verdictSection = document.getElementById('verdictSection');
    el.verdictBanner = document.getElementById('verdictBanner');
    el.verdictIcon = document.getElementById('verdictIcon');
    el.verdictTitle = document.getElementById('verdictTitle');
    el.verdictDetail = document.getElementById('verdictDetail');
    el.statTrip = document.getElementById('statTrip');
    el.statRain = document.getElementById('statRain');
    el.statTemp = document.getElementById('statTemp');
    el.statWind = document.getElementById('statWind');

    el.departureSlider = document.getElementById('departureSlider');
    el.departureHoursInput = document.getElementById('departureHoursInput');
    el.hoursDecBtn = document.getElementById('hoursDecBtn');
    el.hoursIncBtn = document.getElementById('hoursIncBtn');
    el.departureLabel = document.getElementById('departureLabel');
    el.bestWindowBtn = document.getElementById('bestWindowBtn');
    el.leaveNowBtn = document.getElementById('leaveNowBtn');
    el.windowStrip = document.getElementById('windowStrip');

    el.timelineSection = document.getElementById('timelineSection');
    el.checkpointCount = document.getElementById('checkpointCount');
    el.checkpointList = document.getElementById('checkpointList');

    initMap();
    loadOrsKeyUI();
    loadMinTempUI();
    bindEvents();
  }

  function initMap() {
    state.map = new maplibregl.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: [-119.4179, 36.7783],
      zoom: 5,
    });
    state.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    state.map.on('load', () => {
      state.mapLoaded = true;
      state.map.addSource('route-casing', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      state.map.addLayer({
        id: 'route-casing-layer',
        type: 'line',
        source: 'route-casing',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#263238',
          'line-opacity': 0.18,
          'line-width': 9,
        },
      });

      state.map.addSource('route-segments', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      state.map.addLayer({
        id: 'route-segments-layer',
        type: 'line',
        source: 'route-segments',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-opacity': 0.94,
          'line-width': 5.5,
        },
      });

      if (state.pendingRender) {
        const { evaluation, fitBounds } = state.pendingRender;
        state.pendingRender = null;
        renderMap(evaluation, fitBounds);
      }
    });
  }

  function getOrsKey() {
    try {
      return (localStorage.getItem(ORS_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function loadOrsKeyUI() {
    const key = getOrsKey();
    el.orsKeyInput.value = key;
    if (key) {
      el.orsKeyState.textContent = 'saved';
      el.orsKeyState.classList.add('is-set');
      setEngineBadge('OpenRouteService', true);
    } else {
      el.orsKeyState.textContent = 'optional';
      el.orsKeyState.classList.remove('is-set');
      setEngineBadge('OSRM fallback', false);
    }
  }

  function loadMinTempUI() {
    let saved = DEFAULT_MIN_TEMP_F;
    try {
      const raw = localStorage.getItem(MIN_TEMP_STORAGE_KEY);
      if (raw !== null && raw.trim() !== '') {
        const parsed = Math.round(Number(raw));
        if (Number.isFinite(parsed)) saved = Math.min(110, Math.max(-20, parsed));
      }
    } catch { /* ignore storage errors */ }
    state.minTempF = saved;
    if (el.minTempInput) el.minTempInput.value = String(saved);
  }

  function setMinTempF(val, overwriteInput = true) {
    const clamped = Math.min(110, Math.max(-20, Math.round(val)));
    state.minTempF = clamped;
    try {
      localStorage.setItem(MIN_TEMP_STORAGE_KEY, String(clamped));
    } catch { /* ignore storage errors */ }
    if (overwriteInput && el.minTempInput) {
      el.minTempInput.value = String(clamped);
    }
    if (state.routeData && state.checkpoints.length) {
      renderForDeparture(false, true);
    }
  }

  function setEngineBadge(label, isOrs) {
    el.engineBadgeText.textContent = `Routing: ${label}`;
    el.engineBadge.classList.toggle('is-ors', Boolean(isOrs));
  }

  function setStatus(message, isError = false) {
    if (!message) {
      el.statusBar.hidden = true;
      el.statusBar.textContent = '';
      el.statusBar.classList.remove('is-error');
      return;
    }
    el.statusBar.hidden = false;
    el.statusBar.textContent = message;
    el.statusBar.classList.toggle('is-error', isError);
  }

  function bindEvents() {
    setupAutocomplete(el.startInput, el.startSuggestions, (place) => {
      state.selectedStart = place;
    });
    setupAutocomplete(el.endInput, el.endSuggestions, (place) => {
      state.selectedEnd = place;
    });

    document.addEventListener('click', (evt) => {
      if (!evt.target.closest('.autocomplete-wrap')) {
        el.startSuggestions.hidden = true;
        el.endSuggestions.hidden = true;
      }
    });

    el.swapBtn.addEventListener('click', () => {
      const tmpVal = el.startInput.value;
      el.startInput.value = el.endInput.value;
      el.endInput.value = tmpVal;
      const tmpPlace = state.selectedStart;
      state.selectedStart = state.selectedEnd;
      state.selectedEnd = tmpPlace;
    });

    el.locateBtn.addEventListener('click', handleLocateMe);

    el.minTempInput.addEventListener('input', () => {
      const raw = el.minTempInput.value;
      if (raw === '' || raw === '-') return;
      const parsed = Math.round(Number(raw));
      if (!Number.isFinite(parsed)) return;
      setMinTempF(parsed, false);
    });

    el.minTempInput.addEventListener('blur', () => {
      const parsed = Math.round(Number(el.minTempInput.value));
      setMinTempF(Number.isFinite(parsed) ? parsed : DEFAULT_MIN_TEMP_F, true);
    });

    el.saveOrsKeyBtn.addEventListener('click', () => {
      const val = el.orsKeyInput.value.trim();
      try {
        if (val) localStorage.setItem(ORS_STORAGE_KEY, val);
        else localStorage.removeItem(ORS_STORAGE_KEY);
      } catch { /* ignore storage errors */ }
      loadOrsKeyUI();
      setStatus(val ? 'OpenRouteService API key saved in this browser.' : 'API key cleared; using OSRM fallback.');
    });

    el.clearOrsKeyBtn.addEventListener('click', () => {
      el.orsKeyInput.value = '';
      try { localStorage.removeItem(ORS_STORAGE_KEY); } catch { /* ignore */ }
      loadOrsKeyUI();
      setStatus('API key cleared; using OSRM fallback.');
    });

    document.querySelectorAll('.preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        el.startInput.value = chip.dataset.start;
        el.endInput.value = chip.dataset.end;
        state.selectedStart = null;
        state.selectedEnd = null;
        runRouteCheck();
      });
    });

    el.form.addEventListener('submit', (evt) => {
      evt.preventDefault();
      runRouteCheck();
    });

    el.departureSlider.addEventListener('input', () => {
      setDepartureOffset(Number(el.departureSlider.value));
    });

    el.departureHoursInput.addEventListener('input', () => {
      const raw = el.departureHoursInput.value;
      if (raw === '') return;
      const parsed = Math.round(Number(raw));
      if (!Number.isFinite(parsed)) return;
      setDepartureOffset(parsed, false);
    });

    el.departureHoursInput.addEventListener('blur', () => {
      const parsed = Math.round(Number(el.departureHoursInput.value));
      setDepartureOffset(Number.isFinite(parsed) ? parsed : 0, true);
    });

    el.hoursDecBtn.addEventListener('click', () => {
      setDepartureOffset(state.departureOffsetHours - 1);
    });

    el.hoursIncBtn.addEventListener('click', () => {
      setDepartureOffset(state.departureOffsetHours + 1);
    });

    el.leaveNowBtn.addEventListener('click', () => {
      setDepartureOffset(0);
    });

    el.bestWindowBtn.addEventListener('click', () => {
      const bestHour = findBestDepartureHour();
      if (bestHour !== null) {
        setDepartureOffset(bestHour);
      }
    });
  }

  function handleLocateMe() {
    if (!navigator.geolocation) {
      setStatus('Geolocation is not supported in this browser.', true);
      return;
    }
    setStatus('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        state.selectedStart = {
          label: 'My Location',
          shortName: 'My Location',
          lat: latitude,
          lon: longitude,
        };
        el.startInput.value = 'My Location';
        setStatus('');
        state.map.flyTo({ center: [longitude, latitude], zoom: 10, duration: 600 });
      },
      () => {
        setStatus('Could not access your location. Please type a starting address.', true);
      },
      { timeout: 10000 }
    );
  }

  function setupAutocomplete(inputEl, listEl, onSelect) {
    let debounceId = null;
    let activeIdx = -1;
    let items = [];

    const close = () => {
      listEl.hidden = true;
      listEl.innerHTML = '';
      activeIdx = -1;
      items = [];
    };

    inputEl.addEventListener('input', () => {
      onSelect(null);
      const query = inputEl.value.trim();
      clearTimeout(debounceId);
      if (query.length < 3) {
        close();
        return;
      }
      debounceId = setTimeout(async () => {
        try {
          const results = await photonSearch(query, 5);
          items = results;
          activeIdx = -1;
          if (!results.length) {
            close();
            return;
          }
          listEl.innerHTML = '';
          results.forEach((place, idx) => {
            const li = document.createElement('li');
            li.setAttribute('role', 'option');
            li.innerHTML = `<span class="sug-main"></span><span class="sug-sub"></span>`;
            li.querySelector('.sug-main').textContent = place.shortName;
            li.querySelector('.sug-sub').textContent = place.subtitle;
            li.addEventListener('mousedown', (e) => {
              e.preventDefault();
              inputEl.value = place.label;
              onSelect(place);
              close();
            });
            li.addEventListener('mouseenter', () => {
              activeIdx = idx;
              updateActive();
            });
            listEl.appendChild(li);
          });
          listEl.hidden = false;
        } catch {
          close();
        }
      }, 260);
    });

    inputEl.addEventListener('keydown', (e) => {
      if (listEl.hidden || !items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % items.length;
        updateActive();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + items.length) % items.length;
        updateActive();
      } else if (e.key === 'Enter' && activeIdx >= 0) {
        e.preventDefault();
        const chosen = items[activeIdx];
        inputEl.value = chosen.label;
        onSelect(chosen);
        close();
      } else if (e.key === 'Escape') {
        close();
      }
    });

    function updateActive() {
      Array.from(listEl.children).forEach((li, i) => {
        li.classList.toggle('is-active', i === activeIdx);
      });
    }
  }

  async function photonSearch(query, limit = 5) {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=${limit}&lang=en`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Geocoding request failed');
    const data = await res.json();
    return (data.features || []).map((f) => {
      const p = f.properties || {};
      const [lon, lat] = f.geometry.coordinates;
      const mainParts = [p.name, p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street].filter(Boolean);
      const shortName = mainParts[0] || p.city || p.state || query;
      const subParts = [p.city, p.state, p.country].filter((v) => v && v !== shortName);
      const subtitle = subParts.join(', ');
      return {
        shortName,
        subtitle,
        label: subtitle ? `${shortName}, ${subtitle}` : shortName,
        lat,
        lon,
      };
    });
  }

  async function resolvePlace(inputEl, cachedPlace) {
    if (cachedPlace) return cachedPlace;
    const text = inputEl.value.trim();
    if (!text) throw new Error('Please enter both a start and destination.');
    const results = await photonSearch(text, 1);
    if (!results.length) throw new Error(`Could not find "${text}". Try a more specific address or city.`);
    inputEl.value = results[0].label;
    return results[0];
  }

  async function fetchRoute(start, end) {
    const orsKey = getOrsKey();
    if (orsKey) {
      try {
        const res = await fetch('https://api.openrouteservice.org/v2/directions/driving-car/geojson', {
          method: 'POST',
          headers: {
            Authorization: orsKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            coordinates: [
              [start.lon, start.lat],
              [end.lon, end.lat],
            ],
          }),
        });
        if (!res.ok) {
          throw new Error(`OpenRouteService returned ${res.status}`);
        }
        const data = await res.json();
        const feat = data.features && data.features[0];
        if (!feat) throw new Error('No route found by OpenRouteService.');
        const summary = feat.properties.summary;
        const coords = feat.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
        const cumDur = buildOrsCumulativeDuration(coords, feat.properties.segments);
        setEngineBadge('OpenRouteService', true);
        return {
          coords,
          cumDur,
          etaMode: cumDur ? 'step ETAs' : 'estimated ETAs',
          totalDistM: summary.distance,
          totalDurS: summary.duration,
          provider: 'OpenRouteService',
        };
      } catch (err) {
        console.warn('ORS failed, falling back to OSRM:', err);
        setStatus('OpenRouteService key failed or hit a limit — falling back to OSRM…');
      }
    }

    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${start.lon},${start.lat};${end.lon},${end.lat}?overview=full&geometries=geojson&annotations=duration`;
    const res = await fetch(osrmUrl);
    if (!res.ok) throw new Error(`OSRM routing returned ${res.status}`);
    const data = await res.json();
    const route = data.routes && data.routes[0];
    if (!route) throw new Error('No driving route found between those locations.');
    const coords = route.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
    const cumDur = buildOsrmCumulativeDuration(coords, route.legs);
    setEngineBadge('OSRM fallback', false);
    return {
      coords,
      cumDur,
      etaMode: cumDur ? 'segment ETAs' : 'estimated ETAs',
      totalDistM: route.distance,
      totalDurS: route.duration,
      provider: 'OSRM',
    };
  }

  function buildOsrmCumulativeDuration(coords, legs) {
    if (!Array.isArray(legs) || !legs.length) return null;
    const durations = [];
    for (const leg of legs) {
      const legDurs = leg && leg.annotation && leg.annotation.duration;
      if (!Array.isArray(legDurs)) return null;
      durations.push(...legDurs);
    }
    if (durations.length !== coords.length - 1) return null;
    const cumDur = [0];
    for (let i = 0; i < durations.length; i++) {
      cumDur.push(cumDur[i] + (Number(durations[i]) || 0));
    }
    return cumDur;
  }

  function buildOrsCumulativeDuration(coords, segments) {
    if (!Array.isArray(segments) || !segments.length || coords.length < 2) return null;
    const cumDur = new Array(coords.length).fill(null);
    cumDur[0] = 0;
    let runningDur = 0;

    for (const seg of segments) {
      const steps = seg && seg.steps;
      if (!Array.isArray(steps)) return null;
      for (const step of steps) {
        if (!Array.isArray(step.way_points) || step.way_points.length !== 2) continue;
        const [startIdx, endIdx] = step.way_points;
        const stepDur = Number(step.duration) || 0;
        if (endIdx <= startIdx || startIdx < 0 || endIdx >= coords.length) continue;

        const stepDist = [0];
        for (let i = startIdx + 1; i <= endIdx; i++) {
          stepDist.push(
            stepDist[stepDist.length - 1] +
              haversineMeters(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
          );
        }
        const totalStepDist = stepDist[stepDist.length - 1];
        for (let i = startIdx + 1; i <= endIdx; i++) {
          const frac =
            totalStepDist > 0
              ? stepDist[i - startIdx] / totalStepDist
              : (i - startIdx) / (endIdx - startIdx);
          cumDur[i] = runningDur + frac * stepDur;
        }
        runningDur += stepDur;
      }
    }

    // Fill any gaps linearly
    for (let i = 1; i < cumDur.length; i++) {
      if (cumDur[i] == null) cumDur[i] = cumDur[i - 1];
    }
    return cumDur;
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function buildCheckpoints(route, startPlace, endPlace) {
    const coords = route.coords;
    const cumDist = [0];
    for (let i = 1; i < coords.length; i++) {
      cumDist.push(
        cumDist[i - 1] + haversineMeters(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
      );
    }
    const geoTotal = cumDist[cumDist.length - 1] || 1;
    const hasExactDur = Array.isArray(route.cumDur) && route.cumDur.length === coords.length;
    const durTotal = hasExactDur ? route.cumDur[route.cumDur.length - 1] || route.totalDurS : route.totalDurS;
    const targetCount = Math.min(20, Math.max(5, Math.round(durTotal / (20 * 60)) + 1));

    const checkpoints = [];
    for (let k = 0; k < targetCount; k++) {
      const frac = k / (targetCount - 1);
      let idx = 0;
      if (hasExactDur) {
        const targetDur = frac * durTotal;
        while (idx < route.cumDur.length - 1 && route.cumDur[idx] < targetDur) idx++;
      } else {
        const targetDist = frac * geoTotal;
        while (idx < cumDist.length - 1 && cumDist[idx] < targetDist) idx++;
      }
      const [lat, lon] = coords[idx];
      const distMi = ((cumDist[idx] / geoTotal) * route.totalDistM) / 1609.344;
      const elapsedSec = hasExactDur ? route.cumDur[idx] : frac * route.totalDurS;
      let label = `Mile ${Math.round(distMi)}`;
      if (k === 0) label = startPlace.shortName || 'Start';
      else if (k === targetCount - 1) label = endPlace.shortName || 'Destination';

      checkpoints.push({
        index: k,
        label,
        lat,
        lon,
        distMi,
        elapsedSec,
        coordIdx: idx,
        weather: null,
      });
    }

    return checkpoints;
  }

  async function fetchOpenMeteoBatch(checkpoints) {
    const lats = checkpoints.map((c) => c.lat.toFixed(4)).join(',');
    const lons = checkpoints.map((c) => c.lon.toFixed(4)).join(',');
    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${lats}&longitude=${lons}` +
      `&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m` +
      `&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch` +
      `&forecast_days=3&timeformat=unixtime&timezone=GMT`;

    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : [data];
    checkpoints.forEach((cp, i) => {
      cp.weather = list[i] ? list[i].hourly : null;
    });
  }

  function sampleWeatherAtUnix(hourly, targetUnix) {
    if (!hourly || !hourly.time || !hourly.time.length) return null;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < hourly.time.length; i++) {
      const diff = Math.abs(hourly.time[i] - targetUnix);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    const code = hourly.weather_code[bestIdx] ?? 0;
    const wmo = WMO_INFO[code] || { label: 'Unknown', icon: '🌡️', wet: false };
    const prob = hourly.precipitation_probability[bestIdx] ?? 0;
    const precip = hourly.precipitation[bestIdx] ?? 0;
    const temp = hourly.temperature_2m[bestIdx];
    const wind = hourly.wind_speed_10m[bestIdx];

    let severity = 'dry';
    if (prob >= RAIN_HIGH_PROB || precip >= RAIN_INCH_THRESHOLD) {
      severity = 'rain';
    } else if (prob >= RAIN_WATCH_PROB || precip > 0 || (wmo.wet && prob >= 10)) {
      severity = 'watch';
    }

    return {
      code,
      label: wmo.label,
      icon: wmo.icon,
      prob: Math.round(prob),
      precip,
      temp: temp != null ? Math.round(temp) : null,
      wind: wind != null ? Math.round(wind) : null,
      severity,
    };
  }

  function evaluateRouteForOffset(offsetHours) {
    const depUnix = state.baseTimeUnix + offsetHours * 3600;
    const samples = state.checkpoints.map((cp) => {
      const etaUnix = depUnix + cp.elapsedSec;
      return {
        cp,
        etaUnix,
        wx: sampleWeatherAtUnix(cp.weather, etaUnix),
      };
    });

    let maxProb = 0;
    let maxPrecip = 0;
    let minTemp = Infinity;
    let maxTemp = -Infinity;
    let maxWind = 0;
    let worst = 'dry';
    let worstWetSample = null;
    let firstColdLabel = null;

    for (const s of samples) {
      if (!s.wx) continue;
      maxProb = Math.max(maxProb, s.wx.prob);
      maxPrecip = Math.max(maxPrecip, s.wx.precip);
      if (s.wx.temp != null) {
        minTemp = Math.min(minTemp, s.wx.temp);
        maxTemp = Math.max(maxTemp, s.wx.temp);
        if (s.wx.temp < state.minTempF && !firstColdLabel) {
          firstColdLabel = s.cp.label;
        }
      }
      if (s.wx.wind != null) maxWind = Math.max(maxWind, s.wx.wind);

      if (s.wx.severity === 'rain') {
        if (
          worst !== 'rain' ||
          !worstWetSample ||
          s.wx.precip > worstWetSample.wx.precip ||
          (s.wx.precip === worstWetSample.wx.precip && s.wx.prob > worstWetSample.wx.prob)
        ) {
          worstWetSample = s;
        }
        worst = 'rain';
      } else if (s.wx.severity === 'watch' && worst !== 'rain') {
        if (
          worst === 'dry' ||
          !worstWetSample ||
          s.wx.prob > worstWetSample.wx.prob
        ) {
          worstWetSample = s;
        }
        worst = 'watch';
      }
    }

    const tooCold = minTemp !== Infinity && minTemp < state.minTempF;

    return {
      depUnix,
      samples,
      maxProb,
      maxPrecip,
      minTemp: minTemp === Infinity ? null : minTemp,
      maxTemp: maxTemp === -Infinity ? null : maxTemp,
      maxWind,
      worst,
      tooCold,
      worstWetSample,
      firstWetLabel: worstWetSample ? worstWetSample.cp.label : null,
      firstColdLabel,
    };
  }

  function findBestDepartureHour() {
    let bestHour = 0;
    let bestScore = Infinity;
    for (let h = 0; h < 24; h++) {
      const res = evaluateRouteForOffset(h);
      const rainPenalty = res.worst === 'rain' ? 1000 : res.worst === 'watch' ? 200 : 0;
      const coldPenalty = res.tooCold ? 600 : 0;
      const score = rainPenalty + coldPenalty + res.maxProb + res.maxPrecip * 100 + h * 0.01;
      if (score < bestScore) {
        bestScore = score;
        bestHour = h;
      }
    }
    return bestHour;
  }

  async function runRouteCheck() {
    el.checkBtn.disabled = true;
    el.checkBtn.textContent = 'Checking…';
    setStatus('Finding route and checking hourly weather along every stretch…');

    try {
      const [startPlace, endPlace] = await Promise.all([
        resolvePlace(el.startInput, state.selectedStart),
        resolvePlace(el.endInput, state.selectedEnd),
      ]);
      state.selectedStart = startPlace;
      state.selectedEnd = endPlace;

      const route = await fetchRoute(startPlace, endPlace);
      const checkpoints = buildCheckpoints(route, startPlace, endPlace);
      await fetchOpenMeteoBatch(checkpoints);

      state.routeData = {
        ...route,
        startName: startPlace.shortName,
        endName: endPlace.shortName,
      };
      state.checkpoints = checkpoints;
      state.baseTimeUnix = Math.floor(Date.now() / 1000);
      state.departureOffsetHours = Number(el.departureSlider.value) || 0;
      const runId = ++state.routeRunId;

      setStatus('');
      renderForDeparture(true);
      resolveCheckpointCities(checkpoints, runId);
    } catch (err) {
      console.error(err);
      setStatus(err.message || 'Something went wrong while fetching route weather.', true);
    } finally {
      el.checkBtn.disabled = false;
      el.checkBtn.textContent = 'Check Route';
    }
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function photonReverseCity(lat, lon) {
    const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (state.reverseGeoCache.has(cacheKey)) {
      return state.reverseGeoCache.get(cacheKey);
    }
    const url = `https://photon.komoot.io/reverse?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&limit=1&lang=en`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const feat = data.features && data.features[0];
    const p = (feat && feat.properties) || {};

    let name =
      p.city ||
      p.town ||
      p.village ||
      p.municipality ||
      p.locality ||
      p.district ||
      p.suburb ||
      null;

    if (!name && p.county) {
      name = /county/i.test(p.county) ? p.county : `${p.county} County`;
    }
    if (!name) {
      name = p.name || p.state || null;
    }

    if (name) state.reverseGeoCache.set(cacheKey, name);
    return name;
  }

  async function resolveCheckpointCities(checkpoints, runId) {
    const middle = checkpoints.slice(1, -1);
    if (!middle.length) return;

    let cursor = 0;
    const concurrency = 2;

    async function worker() {
      while (cursor < middle.length) {
        if (runId !== state.routeRunId) return;
        const cp = middle[cursor++];
        try {
          const city = await photonReverseCity(cp.lat, cp.lon);
          if (runId !== state.routeRunId) return;
          if (city && city !== cp.label) {
            cp.label = city;
            updateCheckpointLabelUI(cp.index);
          }
        } catch {
          // Leave as "Mile X" on error or throttle
        }
        await delay(120);
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, middle.length) }, worker));
  }

  function updateCheckpointLabelUI(cpIndex) {
    const cp = state.checkpoints[cpIndex];
    if (!cp) return;
    const evaluation = evaluateRouteForOffset(state.departureOffsetHours);
    updateVerdictBanner(evaluation);

    const card = el.checkpointList.children[cpIndex];
    if (card) {
      const labelEl = card.querySelector('.cp-label');
      if (labelEl) labelEl.textContent = cp.label;
    }
    const marker = state.markers[cpIndex];
    if (marker) {
      const sample = evaluation.samples[cpIndex];
      const wx = sample ? sample.wx : null;
      const dot = marker.getElement();
      if (dot) dot.title = `${cp.label}${wx ? ` — ${wx.prob}% rain` : ''}`;
      const popup = marker.getPopup();
      if (popup && sample) {
        popup.setHTML(`
          <p class="popup-title">${escapeHtml(cp.label)} ${wx ? wx.icon : ''}</p>
          <p class="popup-eta">ETA ${escapeHtml(formatDateTime(sample.etaUnix))} · Mile ${Math.round(cp.distMi)}</p>
          ${
            wx
              ? `<div class="popup-grid">
                  <span>Condition</span><strong>${escapeHtml(wx.label)}</strong>
                  <span>Rain chance</span><strong>${wx.prob}%</strong>
                  <span>Precip</span><strong>${wx.precip.toFixed(2)} in/hr</strong>
                  <span>Temp</span><strong>${wx.temp != null ? `${wx.temp}°F` : '—'}</strong>
                  <span>Wind</span><strong>${wx.wind != null ? `${wx.wind} mph` : '—'}</strong>
                </div>`
              : '<em>No forecast data</em>'
          }
        `);
      }
    }
  }

  function clampHours(val) {
    return Math.min(48, Math.max(0, Math.round(val)));
  }

  function syncDepartureControls(overwriteInput = true) {
    const h = state.departureOffsetHours;
    el.departureSlider.value = String(h);
    el.departureSlider.style.setProperty('--slider-pct', `${(h / 48) * 100}%`);
    if (overwriteInput) {
      el.departureHoursInput.value = String(h);
    }
    el.hoursDecBtn.disabled = h <= 0;
    el.hoursIncBtn.disabled = h >= 48;
  }

  function setDepartureOffset(hours, overwriteInput = true) {
    state.departureOffsetHours = clampHours(hours);
    syncDepartureControls(overwriteInput);
    if (state.routeData && state.checkpoints.length) {
      renderForDeparture(false, overwriteInput);
    }
  }

  function updateVerdictBanner(evaluation) {
    // Update verdict banner
    el.verdictBanner.classList.remove('verdict-dry', 'verdict-watch', 'verdict-cold', 'verdict-rain');
    const wetLabel = evaluation.worstWetSample ? evaluation.worstWetSample.cp.label : evaluation.firstWetLabel;
    const wetProb = evaluation.worstWetSample ? evaluation.worstWetSample.wx.prob : evaluation.maxProb;
    const wetPrecip = evaluation.worstWetSample ? evaluation.worstWetSample.wx.precip : evaluation.maxPrecip;

    if (evaluation.worst === 'rain') {
      el.verdictBanner.classList.add('verdict-rain');
      el.verdictIcon.textContent = '🌧️';
      el.verdictTitle.textContent = 'Top Up';
      const coldNote = evaluation.tooCold
        ? ` Also dips to ${evaluation.minTemp}°F near ${evaluation.firstColdLabel} (below ${state.minTempF}°F).`
        : '';
      el.verdictDetail.textContent = `Rain expected near ${wetLabel} (${wetProb}% chance / ${wetPrecip.toFixed(2)}"/hr).${coldNote}`;
    } else if (evaluation.tooCold) {
      el.verdictBanner.classList.add('verdict-cold');
      el.verdictIcon.textContent = '🥶';
      el.verdictTitle.textContent = 'Top Up — Chilly';
      const rainNote =
        evaluation.worst === 'watch'
          ? ` Spotty rain chance (${wetProb}%) near ${wetLabel}.`
          : ' Skies look dry otherwise.';
      el.verdictDetail.textContent = `Drops to ${evaluation.minTemp}°F near ${evaluation.firstColdLabel} (below your ${state.minTempF}°F min).${rainNote}`;
    } else if (evaluation.worst === 'watch') {
      el.verdictBanner.classList.add('verdict-watch');
      el.verdictIcon.textContent = '⛅';
      el.verdictTitle.textContent = 'Watch the Sky';
      el.verdictDetail.textContent = `Spotty chance of rain near ${wetLabel} (${wetProb}% chance).`;
    } else {
      el.verdictBanner.classList.add('verdict-dry');
      el.verdictIcon.textContent = '☀️';
      el.verdictTitle.textContent = 'Top Down';
      el.verdictDetail.textContent = `Dry skies and ≥ ${state.minTempF}°F expected along the entire route at your ETA.`;
    }
  }

  function renderForDeparture(fitBounds = false, overwriteInput = true) {
    syncDepartureControls(overwriteInput);
    const evaluation = evaluateRouteForOffset(state.departureOffsetHours);

    el.verdictSection.hidden = false;
    el.timelineSection.hidden = false;

    updateVerdictBanner(evaluation);

    const miles = state.routeData.totalDistM / 1609.344;
    el.statTrip.textContent = `${miles.toFixed(0)} mi · ${formatDuration(state.routeData.totalDurS)}`;
    el.statRain.textContent = `${evaluation.maxProb}%`;
    el.statTemp.textContent =
      evaluation.minTemp != null ? `${evaluation.minTemp}°–${evaluation.maxTemp}°F` : '—';
    el.statWind.textContent = `${evaluation.maxWind} mph`;

    // Departure label
    if (state.departureOffsetHours === 0) {
      el.departureLabel.textContent = `Leaving now (${formatTime(evaluation.depUnix)})`;
    } else {
      el.departureLabel.textContent = `In ${state.departureOffsetHours}h · ${formatDateTime(evaluation.depUnix)}`;
    }

    renderWindowStrip();
    renderMap(evaluation, fitBounds);
    renderTimeline(evaluation);
  }

  function renderWindowStrip() {
    el.windowStrip.innerHTML = '';
    for (let h = 0; h < 24; h++) {
      const res = evaluateRouteForOffset(h);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'window-bar';
      if (res.worst === 'rain') btn.classList.add('is-rain');
      else if (res.tooCold) btn.classList.add('is-cold');
      else if (res.worst === 'watch') btn.classList.add('is-watch');
      if (h === state.departureOffsetHours) btn.classList.add('is-selected');
      const timeText = h === 0 ? 'Now' : formatTime(res.depUnix);
      const verdictText =
        res.worst === 'rain'
          ? 'Rain'
          : res.tooCold
          ? `Chilly (${res.minTemp}°F)`
          : res.worst === 'watch'
          ? 'Chance'
          : 'Good';
      btn.title = `${timeText}: ${verdictText} (max ${res.maxProb}%${res.minTemp != null ? `, low ${res.minTemp}°F` : ''})`;
      btn.setAttribute('aria-label', btn.title);
      btn.addEventListener('click', () => {
        setDepartureOffset(h);
      });
      el.windowStrip.appendChild(btn);
    }
  }

  function visualSeverity(wx) {
    if (!wx) return 'dry';
    if (wx.severity === 'rain') return 'rain';
    if (wx.temp != null && wx.temp < state.minTempF) return 'cold';
    if (wx.severity === 'watch') return 'watch';
    return 'dry';
  }

  function worstVisualSeverity(a, b) {
    const order = { dry: 0, watch: 1, cold: 2, rain: 3 };
    const sa = visualSeverity(a);
    const sb = visualSeverity(b);
    return order[sa] >= order[sb] ? sa : sb;
  }

  function renderMap(evaluation, fitBounds) {
    if (!state.mapLoaded) {
      state.pendingRender = { evaluation, fitBounds };
      return;
    }

    state.markers.forEach((m) => m.remove());
    state.markers = [];

    const coords = state.routeData.coords; // [lat, lon]
    const samples = evaluation.samples;
    const lngLatCoords = coords.map(([lat, lon]) => [lon, lat]);

    const casingSrc = state.map.getSource('route-casing');
    if (casingSrc) {
      casingSrc.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: lngLatCoords },
            properties: {},
          },
        ],
      });
    }

    const segmentFeatures = [];
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const segCoords = lngLatCoords.slice(a.cp.coordIdx, b.cp.coordIdx + 1);
      if (segCoords.length < 2) continue;
      const sev = worstVisualSeverity(a.wx, b.wx);
      segmentFeatures.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: segCoords },
        properties: { color: COLORS[sev] },
      });
    }

    const segSrc = state.map.getSource('route-segments');
    if (segSrc) {
      segSrc.setData({
        type: 'FeatureCollection',
        features: segmentFeatures,
      });
    }

    samples.forEach((s, idx) => {
      const isEnd = idx === 0 || idx === samples.length - 1;
      const sev = visualSeverity(s.wx);

      const dot = document.createElement('div');
      dot.className = `rw-marker${isEnd ? ' is-endpoint' : ''}`;
      dot.style.backgroundColor = COLORS[sev];
      dot.title = `${s.cp.label}${s.wx ? ` — ${s.wx.prob}% rain` : ''}`;

      const wx = s.wx;
      const popupHtml = `
        <p class="popup-title">${escapeHtml(s.cp.label)} ${wx ? wx.icon : ''}</p>
        <p class="popup-eta">ETA ${escapeHtml(formatDateTime(s.etaUnix))} · Mile ${Math.round(s.cp.distMi)}</p>
        ${
          wx
            ? `<div class="popup-grid">
                <span>Condition</span><strong>${escapeHtml(wx.label)}</strong>
                <span>Rain chance</span><strong>${wx.prob}%</strong>
                <span>Precip</span><strong>${wx.precip.toFixed(2)} in/hr</strong>
                <span>Temp</span><strong>${wx.temp != null ? `${wx.temp}°F` : '—'}</strong>
                <span>Wind</span><strong>${wx.wind != null ? `${wx.wind} mph` : '—'}</strong>
              </div>`
            : '<em>No forecast data</em>'
        }
      `;

      const popup = new maplibregl.Popup({ offset: 12, closeButton: false }).setHTML(popupHtml);
      const marker = new maplibregl.Marker({ element: dot })
        .setLngLat([s.cp.lon, s.cp.lat])
        .setPopup(popup)
        .addTo(state.map);

      state.markers.push(marker);
    });

    if (fitBounds && lngLatCoords.length) {
      const bounds = new maplibregl.LngLatBounds();
      lngLatCoords.forEach((pt) => bounds.extend(pt));
      state.map.fitBounds(bounds, { padding: 48, duration: 500 });
    }
  }

  function renderTimeline(evaluation) {
    el.checkpointCount.textContent = `${evaluation.samples.length} checkpoints · ${state.routeData.provider} · ${state.routeData.etaMode || 'estimated ETAs'}`;
    el.checkpointList.innerHTML = '';

    evaluation.samples.forEach((s, idx) => {
      const wx = s.wx;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'checkpoint-card';
      const sev = visualSeverity(wx);
      if (sev === 'watch') card.classList.add('is-watch');
      if (sev === 'cold') card.classList.add('is-cold');
      if (sev === 'rain') card.classList.add('is-rain');

      card.innerHTML = `
        <div class="cp-top">
          <span class="cp-label">${escapeHtml(s.cp.label)}</span>
          <span class="cp-icon">${wx ? wx.icon : ''}</span>
        </div>
        <div class="cp-eta">ETA ${escapeHtml(formatTime(s.etaUnix))} · ${Math.round(s.cp.distMi)} mi</div>
        <div class="cp-metrics">
          <span class="cp-rain">${wx ? `${wx.prob}% rain` : '—'}</span>
          <span class="cp-temp">${wx && wx.temp != null ? `${wx.temp}°F` : '—'}</span>
        </div>
        <div class="cp-sub">${wx ? `${escapeHtml(wx.label)} · ${wx.wind ?? '—'} mph` : 'Unavailable'}</div>
      `;

      card.addEventListener('click', () => {
        const marker = state.markers[idx];
        if (marker) {
          state.map.flyTo({ center: marker.getLngLat(), duration: 350 });
          const popup = marker.getPopup();
          if (popup && !popup.isOpen()) marker.togglePopup();
        }
      });

      el.checkpointList.appendChild(card);
    });
  }

  function formatDuration(seconds) {
    const mins = Math.round(seconds / 60);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}m`;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  function formatTime(unix) {
    return new Date(unix * 1000).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function formatDateTime(unix) {
    return new Date(unix * 1000).toLocaleString([], {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
