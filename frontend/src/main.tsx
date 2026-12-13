import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/geist'
import { App } from './App'
import { WorkspaceProvider } from './context/Workspace'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><WorkspaceProvider><App /></WorkspaceProvider></BrowserRouter></StrictMode>,
)
