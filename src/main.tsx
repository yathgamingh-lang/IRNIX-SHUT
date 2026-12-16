import {createRoot} from 'react-dom/client';
import { installGlobalApiFetchBridge, setAuthHeadersProvider } from './core/apiClient';
import { auth, getFirebaseIdToken } from './core/firebaseClient';
import App from './App.tsx';
import './index.css';

installGlobalApiFetchBridge();
setAuthHeadersProvider(async () => {
  const user = auth.currentUser;
  const headers: Record<string, string> = {};
  if (user) {
    headers['x-irnix-studio-uid'] = user.uid;
    if (user.email) headers['x-irnix-studio-email'] = user.email;
    const tok = await getFirebaseIdToken();
    if (tok) headers.Authorization = `Bearer ${tok}`;
  }
  return headers;
});

createRoot(document.getElementById('root')!).render(<App />);
