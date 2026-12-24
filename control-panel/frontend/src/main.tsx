import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppProvider } from '@bti/context/AppContext'
import { AuthProvider } from '@bti/context/AuthContext'
import App from './App'
import { loadPickedHotel } from './hotelContext'
import './index.css'

// PRISIM Control Panel. Sign-in, roles and shared pages come from the PRISIM app (software/frontend/src, as "@bti/...").
// The hotel being worked on is read first, so every request, and this browser's copy of the data, is that hotel's.
loadPickedHotel()
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AppProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </AppProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
