import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import AdminApp from './AdminApp.jsx'
import { applyTheme, getStoredTheme } from './theme.jsx'
import './Material3.css'
import './PortfolioTheme.css'

const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'

// Both the chat app and the admin dashboard follow the saved preference,
// which defaults to the operating system theme.
applyTheme(getStoredTheme())

const app = isAdminRoute ? <AdminApp /> : <App />

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {app}
  </StrictMode>,
)
