import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';

// Private link: /?key=... unlocks the app once (the server sets a cookie), then the key is removed from the address bar.
async function unlock() {
  const key = new URLSearchParams(location.search).get('key');
  if (!key) return;
  try { await fetch(`/api/unlock?key=${encodeURIComponent(key)}`); } catch { /* the app will show the private message */ }
  history.replaceState(null, '', location.pathname);
}

unlock().finally(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
));
