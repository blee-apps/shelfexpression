import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are bundled with the site (no Google Fonts request, no flash of fallback text).
import '@fontsource/dm-serif-text/400.css'
import '@fontsource/dm-serif-text/400-italic.css'
import '@fontsource/barlow-condensed/400.css'
import '@fontsource/barlow-condensed/400-italic.css'
import '@fontsource/barlow-condensed/500.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource-variable/newsreader/opsz.css'
import '@fontsource-variable/newsreader/opsz-italic.css'
import './index.css'
import App from '../digital_bookshelf'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
