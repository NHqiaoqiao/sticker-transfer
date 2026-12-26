import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import { stickerAPI } from './lib/tauri-api.js';
import { webStickerAPI } from './lib/web-api.js';

if (!window.stickerAPI) {
  const inTauri = typeof window.__TAURI_INTERNALS__ !== 'undefined';
  window.stickerAPI = inTauri ? stickerAPI : webStickerAPI;
  if (!inTauri) document.documentElement.classList.add('is-web');
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
