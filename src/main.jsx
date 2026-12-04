import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import AdminApp from './AdminApp.jsx'
import { applyStoredTheme } from './theme.jsx'
import './Material3.css'
import './PortfolioTheme.css'

applyStoredTheme()

const app = window.location.pathname.replace(/\/+$/, '') === '/admin'
  ? <AdminApp />
  : <App />

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {app}
  </StrictMode>,
)
