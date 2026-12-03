import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppProvider } from '@bti/context/AppContext'
import { AuthProvider } from '@bti/context/AuthContext'
import App from './App'
import './index.css'

// Prisim Control Panel. Sign-in, roles and shared pages come from the BTI app (software/frontend/src, as "@bti/...").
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
