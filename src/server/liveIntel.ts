import { GoogleGenAI } from '@google/genai';
import type { WeatherReport } from '../core/types.ts';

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

export async function fetchLiveWeather(cityQuery: string): Promise<WeatherReport> {
  const cleanCity = cityQuery.trim();
  if (!cleanCity) {
    throw new Error('Enter a city or region name for live weather lookup.');
  }

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    cleanCity
  )}&count=1&language=en&format=json`;
  const geoResp = await fetch(geoUrl, { signal: AbortSignal.timeout(12_000) });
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

  const loc = geoData.results?.[0];
  if (!loc) {
    throw new Error(`No matching location found for "${cleanCity}".`);
  }

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&hourly=precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4`;
  const fcResp = await fetch(forecastUrl, { signal: AbortSignal.timeout(12_000) });
  if (!fcResp.ok) {
    throw new Error(`Open-Meteo weather API returned HTTP ${fcResp.status}.`);
  }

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

  if (!fc.current) {
    throw new Error('Live weather payload was incomplete.');
  }

  const dailyTimes = fc.daily?.time || [];
  const dailyForecast = dailyTimes.map((date, idx) => ({
    date,
    tempMaxC: Math.round((fc.daily?.temperature_2m_max?.[idx] ?? 0) * 10) / 10,
    tempMinC: Math.round((fc.daily?.temperature_2m_min?.[idx] ?? 0) * 10) / 10,
    condition: describeWmoCode(fc.daily?.weather_code?.[idx] ?? 0),
    precipProbMax: fc.daily?.precipitation_probability_max?.[idx] ?? 0,
  }));

  return {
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
  });

  return { analysis: res.text || '', modelUsed: 'gemini-4-hydrogen' };
}
