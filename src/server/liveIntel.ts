import { GoogleGenAI } from '@google/genai';
import type { WeatherReport } from '../core/types.ts';

export type WeatherLookupInput =
  | string
  | {
      city?: string;
      lat?: number;
      lon?: number;
    };

const WEATHER_CACHE_TTL_MS = 120_000;
const weatherCache = new Map<string, { report: WeatherReport; expiresAt: number }>();

export function clearWeatherCache(): void {
  weatherCache.clear();
}

function describeWmoCode(code: number): string {
  const map: Record<number, string> = {
    0: 'Clear sky',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Fog',
    48: 'Depositing rime fog',
    51: 'Light drizzle',
    53: 'Moderate drizzle',
    55: 'Dense drizzle',
    61: 'Slight rain',
    63: 'Moderate rain',
    65: 'Heavy rain',
    71: 'Slight snow',
    73: 'Moderate snow',
    75: 'Heavy snow',
    80: 'Slight rain showers',
    81: 'Moderate rain showers',
    82: 'Violent rain showers',
    95: 'Thunderstorm',
    96: 'Thunderstorm with slight hail',
    99: 'Thunderstorm with heavy hail',
  };
  return map[code] ?? `Weather code ${code}`;
}

export function normalizeWeatherInput(input: WeatherLookupInput): {
  mode: 'coords' | 'city';
  city?: string;
  lat?: number;
  lon?: number;
} {
  if (typeof input === 'string') {
    const cleanCity = input.trim();
    if (!cleanCity) {
      throw new Error('Enter a city or region name for live weather lookup.');
    }
    return { mode: 'city', city: cleanCity };
  }

  if (input && typeof input.lat === 'number' && typeof input.lon === 'number') {
    if (!Number.isFinite(input.lat) || !Number.isFinite(input.lon)) {
      throw new Error('Invalid latitude or longitude coordinates.');
    }
    if (input.lat < -90 || input.lat > 90 || input.lon < -180 || input.lon > 180) {
      throw new Error('Coordinates out of valid geographic bounds (lat -90..90, lon -180..180).');
    }
    return { mode: 'coords', lat: input.lat, lon: input.lon };
  }

  const cleanCity = (input?.city || '').trim();
  if (!cleanCity) {
    throw new Error('Provide either a city name or valid GPS coordinates (lat/lon).');
  }
  return { mode: 'city', city: cleanCity };
}

async function reverseGeocodeCoords(lat: number, lon: number): Promise<{ name: string; country?: string }> {
  try {
    const bdcUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
      String(lat)
    )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`;
    const bdcResp = await fetch(bdcUrl, { signal: AbortSignal.timeout(4000) });
    if (bdcResp.ok) {
      const bdc = (await bdcResp.json()) as {
        city?: string;
        locality?: string;
        principalSubdivision?: string;
        countryName?: string;
      };
      const name = bdc.city || bdc.locality || bdc.principalSubdivision;
      if (name) {
        return { name, country: bdc.countryName || undefined };
      }
    }
  } catch {
    // Fallback cleanly to Nominatim or coordinate label
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(
      String(lat)
    )}&lon=${encodeURIComponent(String(lon))}&format=jsonv2`;
    const nomResp = await fetch(nomUrl, {
      headers: { 'User-Agent': 'IRNIX-SHUT-Weather/2.0' },
      signal: AbortSignal.timeout(4000),
    });
    if (nomResp.ok) {
      const nom = (await nomResp.json()) as {
        address?: { city?: string; town?: string; village?: string; state?: string; country?: string };
      };
      const addr = nom.address;
      const name = addr?.city || addr?.town || addr?.village || addr?.state;
      if (name) {
        return { name, country: addr?.country || undefined };
      }
    }
  } catch {
    // Coordinate label fallback below ensures weather telemetry never fails due to reverse geocode timeouts
  }

  return { name: `GPS (${lat.toFixed(2)}, ${lon.toFixed(2)})` };
}

async function fetchOpenWeatherFallback(
  lat: number,
  lon: number,
  locationName: string,
  country?: string
): Promise<WeatherReport | null> {
  const owmKey = (process.env.OPENWEATHER_API_KEY || '').trim();
  if (!owmKey) return null;

  const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&appid=${encodeURIComponent(
    owmKey
  )}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) return null;
  const data = (await resp.json()) as {
    name?: string;
    sys?: { country?: string };
    main?: { temp?: number; feels_like?: number; humidity?: number; temp_max?: number; temp_min?: number };
    wind?: { speed?: number };
    weather?: Array<{ description?: string }>;
  };
  if (typeof data.main?.temp !== 'number') return null;

  const today = new Date().toISOString().slice(0, 10);
  const condition = data.weather?.[0]?.description
    ? data.weather[0].description.replace(/^\w/, (c) => c.toUpperCase())
    : 'Current conditions';

  return {
    location: data.name || locationName,
    country: data.sys?.country || country,
    latitude: lat,
    longitude: lon,
    temperatureC: Math.round(data.main.temp * 10) / 10,
    feelsLikeC: Math.round((data.main.feels_like ?? data.main.temp) * 10) / 10,
    humidity: data.main.humidity ?? 0,
    windKmh: Math.round((data.wind?.speed ?? 0) * 3.6 * 10) / 10,
    precipitationProb: 0,
    condition,
    dailyForecast: [
      {
        date: today,
        tempMaxC: Math.round((data.main.temp_max ?? data.main.temp) * 10) / 10,
        tempMinC: Math.round((data.main.temp_min ?? data.main.temp) * 10) / 10,
        condition,
        precipProbMax: 0,
      },
    ],
    lastUpdated: new Date().toISOString(),
    source: 'OpenWeather Live Telemetry',
  };
}

export async function fetchLiveWeather(input: WeatherLookupInput): Promise<WeatherReport> {
  const normalized = normalizeWeatherInput(input);
  const cacheKey =
    normalized.mode === 'coords'
      ? `coord:${normalized.lat!.toFixed(2)},${normalized.lon!.toFixed(2)}`
      : `city:${normalized.city!.toLowerCase()}`;

  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.report;
  }

  let loc: { name: string; country?: string; latitude: number; longitude: number };

  if (normalized.mode === 'coords') {
    const rev = await reverseGeocodeCoords(normalized.lat!, normalized.lon!);
    loc = {
      name: rev.name,
      country: rev.country,
      latitude: normalized.lat!,
      longitude: normalized.lon!,
    };
  } else {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      normalized.city!
    )}&count=1&language=en&format=json`;
    const geoResp = await fetch(geoUrl, { signal: AbortSignal.timeout(10_000) });
    if (!geoResp.ok) {
      throw new Error(`Geocoding service unavailable (HTTP ${geoResp.status}).`);
    }
    const geoData = (await geoResp.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };

    const found = geoData.results?.[0];
    if (!found) {
      throw new Error(`No matching location found for "${normalized.city}".`);
    }
    loc = found;
  }

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&hourly=precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4`;

  let report: WeatherReport | null = null;
  let openMeteoErr: string | null = null;

  try {
    const fcResp = await fetch(forecastUrl, { signal: AbortSignal.timeout(10_000) });
    if (!fcResp.ok) {
      openMeteoErr = `Open-Meteo weather API returned HTTP ${fcResp.status}.`;
    } else {
      const fc = (await fcResp.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          apparent_temperature?: number;
          wind_speed_10m?: number;
          weather_code?: number;
        };
        hourly?: {
          precipitation_probability?: number[];
        };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
        };
      };

      if (fc.current) {
        const dailyTimes = fc.daily?.time || [];
        const dailyForecast = dailyTimes.map((date, idx) => ({
          date,
          tempMaxC: Math.round((fc.daily?.temperature_2m_max?.[idx] ?? 0) * 10) / 10,
          tempMinC: Math.round((fc.daily?.temperature_2m_min?.[idx] ?? 0) * 10) / 10,
          condition: describeWmoCode(fc.daily?.weather_code?.[idx] ?? 0),
          precipProbMax: fc.daily?.precipitation_probability_max?.[idx] ?? 0,
        }));

        report = {
          location: loc.name,
          country: loc.country,
          latitude: loc.latitude,
          longitude: loc.longitude,
          temperatureC: Math.round((fc.current.temperature_2m ?? 0) * 10) / 10,
          feelsLikeC: Math.round((fc.current.apparent_temperature ?? fc.current.temperature_2m ?? 0) * 10) / 10,
          humidity: fc.current.relative_humidity_2m ?? 0,
          windKmh: Math.round((fc.current.wind_speed_10m ?? 0) * 10) / 10,
          precipitationProb: fc.hourly?.precipitation_probability?.[0] ?? dailyForecast[0]?.precipProbMax ?? 0,
          condition: describeWmoCode(fc.current.weather_code ?? 0),
          dailyForecast,
          lastUpdated: new Date().toISOString(),
          source: 'Open-Meteo Live Weather API',
        };
      } else {
        openMeteoErr = 'Live weather payload was incomplete.';
      }
    }
  } catch (err) {
    openMeteoErr = err instanceof Error ? err.message : 'Weather provider timeout.';
  }

  if (!report) {
    report = await fetchOpenWeatherFallback(loc.latitude, loc.longitude, loc.name, loc.country);
  }
  if (!report) {
    throw new Error(openMeteoErr || 'Unable to retrieve live weather telemetry.');
  }

  if (weatherCache.size > 200) {
    weatherCache.clear();
  }
  weatherCache.set(cacheKey, { report, expiresAt: Date.now() + WEATHER_CACHE_TTL_MS });
  return report;
}

export async function runLiveInternetResearch(query: string): Promise<{
  answer: string;
  sources: Array<{ title: string; url: string }>;
  fetchedAt: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required for live search-grounded research.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const resp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Provide a factual, up-to-date briefing with citations for:\n${query}`,
    config: {
      systemInstruction:
        'You are IRNIX SEARCH. Report verified facts strictly from Search grounding results. Include publication context and never invent data.',
      tools: [{ googleSearch: {} }],
      abortSignal: AbortSignal.timeout(30_000),
    },
  });

  const sources: Array<{ title: string; url: string }> = [];
  const chunks = (
    resp.candidates?.[0]?.groundingMetadata as
      | { groundingChunks?: Array<{ web?: { title?: string; uri?: string } }> }
      | undefined
  )?.groundingChunks;

  if (chunks) {
    for (const c of chunks) {
      if (c.web?.uri && !sources.some((s) => s.url === c.web?.uri)) {
        sources.push({ title: c.web.title || c.web.uri, url: c.web.uri });
      }
    }
  }

  return {
    answer: resp.text || 'No grounded results returned.',
    sources: sources.slice(0, 8),
    fetchedAt: new Date().toISOString(),
  };
}

export async function analyzeMediaAsset(params: {
  mode: 'vision' | 'ocr' | 'audio' | 'document';
  mimeType: string;
  dataBase64?: string;
  textContent?: string;
  prompt: string;
}): Promise<{ analysis: string; modelUsed: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required for multimodal media analysis.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  if (params.mode === 'audio' && params.dataBase64) {
    const res = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          { inlineData: { mimeType: params.mimeType || 'audio/mp3', data: params.dataBase64 } },
          { text: params.prompt || 'Transcribe this audio accurately and summarize key action items.' },
        ],
      },
      config: {
        abortSignal: AbortSignal.timeout(45_000),
      },
    });
    return { analysis: res.text || '', modelUsed: 'gemini-3.5-transcribe' };
  }

  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  if (params.dataBase64) {
    parts.push({ inlineData: { mimeType: params.mimeType, data: params.dataBase64 } });
  }
  if (params.textContent) {
    parts.push({ text: params.textContent.slice(0, 30000) });
  }
  const taskDirective =
    params.mode === 'ocr'
      ? 'Extract all visible text verbatim with clean Markdown formatting, then summarize key errors or fields.'
      : 'Analyze the visual/document media cleanly and answer the user query accurately without guessing unseen text.';
  parts.push({ text: `${taskDirective}\n\nUser request: ${params.prompt || 'Analyze this media.'}` });

  const res = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      abortSignal: AbortSignal.timeout(45_000),
    },
  });

  return { analysis: res.text || '', modelUsed: 'gemini-4-hydrogen' };
}
