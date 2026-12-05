import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import AdminApp from './AdminApp.jsx'
import './Material3.css'
import './PortfolioTheme.css'
import './PastelTheme.css'

const isAdminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin'

const app = isAdminRoute ? <AdminApp /> : <App />

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {app}
  </StrictMode>,
)
