import type { SupplyApi, WorkspaceData } from '../types/api'

export const apiBaseUrl = (import.meta.env?.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1').replace(/\/+$/, '')

const forSimulation = (path: string, id?: string) => id ? `${path}?${new URLSearchParams({ simulation_id: id })}` : path

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) { super(message) }
}

function errorDetail(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(errorDetail).filter(Boolean).join(' · ')
  if (value && typeof value === 'object' && 'msg' in value) return String(value.msg)
  return ''
}

export function createHttpApi(baseUrl = apiBaseUrl): SupplyApi {
  async function request<T>(path: string, signal?: AbortSignal, init?: RequestInit): Promise<T> {
    let response: Response
    const timeout = AbortSignal.timeout(45_000)
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new ApiError(timeout.aborted ? 'The API took too long to respond. Retry the request.' : `Cannot reach ${baseUrl}. Confirm the backend is running and allows this frontend origin.`)
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      const detail = errorDetail(body?.detail ?? body?.message)
      throw new ApiError(detail || `Request to ${path} failed (HTTP ${response.status}).`, response.status)
    }
    if (response.status === 204) return undefined as T
    try { return await response.json() as T }
    catch { throw new ApiError(`${path} returned a response that was not JSON.`) }
  }

  const post = <T,>(path: string, body?: object) => request<T>(path, undefined, { method: 'POST', body: body && JSON.stringify(body) })
  return {
    health: (signal) => request('/health', signal), dashboard: (signal, id) => request(forSimulation('/dashboard', id), signal),
    businesses: (signal) => request('/businesses', signal), materials: (signal) => request('/materials', signal),
    network: (signal, id) => request(forSimulation('/network', id), signal),
    shipments: (signal, id) => request(forSimulation('/shipments', id), signal), market: (signal) => request('/market', signal),
    inventory: (signal) => request('/inventory', signal), scenarios: (signal) => request('/scenarios', signal),
    fund: (signal, id) => request(forSimulation('/fund', id), signal), simulate: (body) => post('/simulate', body),
    optimize: (body) => post('/recovery/optimize', body), reset: () => post('/reset'),
  }
}

export async function loadWorkspace(api: SupplyApi, signal?: AbortSignal, simulationId?: string): Promise<WorkspaceData> {
  const [dashboard, businesses, materials, network, shipments, market, inventory, scenarios, fund] = await Promise.all([
    api.dashboard(signal, simulationId), api.businesses(signal), api.materials(signal), api.network(signal, simulationId), api.shipments(signal, simulationId), api.market(signal), api.inventory(signal), api.scenarios(signal), api.fund(signal, simulationId),
  ])
  return { dashboard, businesses, materials, network, shipments, market, inventory, scenarios, fund }
}
