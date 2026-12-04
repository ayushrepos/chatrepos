import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import AdminApp from './AdminApp.jsx'
import { applyTheme, getStoredTheme } from './theme.jsx'
import './Material3.css'
import './PortfolioTheme.css'

const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'

// The admin dashboard keeps its original light styling; the chat app follows
// the visitor's saved theme preference.
applyTheme(isAdminRoute ? 'light' : getStoredTheme())

const app = isAdminRoute ? <AdminApp /> : <App />

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {app}
  </StrictMode>,
)
