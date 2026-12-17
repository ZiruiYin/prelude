import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/architects-daughter/400.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { forgetMeasurements } from './editor/measure.js';

// Text on the sheet is laid out by measuring it, so the drawing fonts must be in before the first render.
const fonts = ['400 16px Barlow', '600 16px Barlow', '400 15px "Architects Daughter"'];
await Promise.all(fonts.map((font) => document.fonts.load(font))).catch(() => undefined);
forgetMeasurements();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
