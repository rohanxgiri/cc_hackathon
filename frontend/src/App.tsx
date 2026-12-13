import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './components/layout/Shell'
import { CommandCentre } from './pages/CommandCentre'

const Exchange = lazy(async () => ({ default: (await import('./pages/Exchange')).Exchange }))
const Fund = lazy(async () => ({ default: (await import('./pages/Fund')).Fund }))
const Market = lazy(async () => ({ default: (await import('./pages/Market')).Market }))
const Recovery = lazy(async () => ({ default: (await import('./pages/Recovery')).Recovery }))
const Shipments = lazy(async () => ({ default: (await import('./pages/Shipments')).Shipments }))
const Simulator = lazy(async () => ({ default: (await import('./pages/Simulator')).Simulator }))
const SupplyNetwork = lazy(async () => ({ default: (await import('./pages/SupplyNetwork')).SupplyNetwork }))

export function App() {
  return <Routes><Route element={<Shell />}>
    <Route index element={<CommandCentre />} />
    <Route path="market" element={<Market />} />
    <Route path="network" element={<SupplyNetwork />} />
    <Route path="shipments" element={<Shipments />} />
    <Route path="simulator" element={<Simulator />} />
    <Route path="recovery" element={<Recovery />} />
    <Route path="exchange" element={<Exchange />} />
    <Route path="fund" element={<Fund />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Route></Routes>
}
