import prodJson from '../../config/production.json' with { type: 'json' };
export const DEFAULT_PRODUCTION_URL = String(prodJson.productionBaseUrl || 'https://irnix-shut.onrender.com').trim().replace(/\/+$/, '');
