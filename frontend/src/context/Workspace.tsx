import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createHttpApi, loadWorkspace } from '../services/api'
import { createMockApi } from '../services/mockApi'
import type { DataMode, Network, OptimizeRequest, RecoveryPlan, SimulateRequest, Simulation, WorkspaceData } from '../types/api'

type Action = 'simulate' | 'optimize' | 'reset'

interface WorkspaceState {
  mode: DataMode
  setMode: (mode: DataMode) => void
  data: WorkspaceData | null
  baselineNetwork: Network | null
  isLoading: boolean
  loadError: string
  refresh: () => Promise<void>
  simulation: Simulation | null
  scenarioName: string | null
  plan: RecoveryPlan | null
  pending: Action | null
  resetVersion: number
  actionError: string
  simulate: (request: SimulateRequest) => Promise<boolean>
  optimize: (request: OptimizeRequest) => Promise<boolean>
  reset: () => Promise<boolean>
}

const WorkspaceContext = createContext<WorkspaceState | null>(null)
const message = (error: unknown) => error instanceof Error ? error.message : 'An unexpected problem occurred. Please retry.'

function WorkspaceSession({ mode, setMode, children }: { mode: DataMode; setMode: (mode: DataMode) => void; children: ReactNode }) {
  const api = useMemo(() => mode === 'mock' ? createMockApi() : createHttpApi(), [mode])
  const [data, setData] = useState<WorkspaceData | null>(null)
  const [baselineNetwork, setBaselineNetwork] = useState<Network | null>(null)
  const [isLoading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [simulation, setSimulation] = useState<Simulation | null>(null)
  const [scenarioName, setScenarioName] = useState<string | null>(null)
  const [plan, setPlan] = useState<RecoveryPlan | null>(null)
  const [pending, setPending] = useState<Action | null>(null)
  const [resetVersion, setResetVersion] = useState(0)
  const action = useRef<Action | null>(null)
  const activeId = useRef<string | undefined>(undefined)
  const currentLoad = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    currentLoad.current?.abort()
    const controller = new AbortController()
    currentLoad.current = controller
    setLoading(true)
    setLoadError('')
    try {
      const id = activeId.current
      const next = await loadWorkspace(api, controller.signal, id)
      if (!controller.signal.aborted) {
        setData(next)
        if (!id) setBaselineNetwork(next.network)
      }
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(message(error))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [api])

  useEffect(() => {
    void refresh()
    return () => currentLoad.current?.abort()
  }, [refresh])

  async function run(kind: Action, request: () => Promise<void>) {
    if (action.current) return false
    action.current = kind
    setPending(kind)
    setActionError('')
    try {
      await request()
      await refresh()
      return true
    } catch (error) {
      setActionError(message(error))
      return false
    } finally {
      action.current = null
      setPending(null)
    }
  }

  return <WorkspaceContext.Provider value={{
    mode, setMode, data, baselineNetwork, isLoading, loadError, refresh, simulation, scenarioName, plan, pending, resetVersion, actionError,
    simulate: (request) => run('simulate', async () => {
      const result = await api.simulate(request)
      activeId.current = result.simulation_id
      setSimulation(result)
      setScenarioName(data?.scenarios.find((item) => item.id === request.scenario_id)?.name ?? request.scenario_id)
      setPlan(null)
    }),
    optimize: (request) => run('optimize', async () => setPlan(await api.optimize(request))),
    reset: () => run('reset', async () => {
      await api.reset()
      activeId.current = undefined
      setSimulation(null)
      setScenarioName(null)
      setPlan(null)
      setResetVersion((version) => version + 1)
    }),
  }}>{children}</WorkspaceContext.Provider>
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<DataMode>(() => import.meta.env.VITE_DATA_MODE === 'mock' ? 'mock' : 'api')
  return <WorkspaceSession key={mode} mode={mode} setMode={setMode}>{children}</WorkspaceSession>
}

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext)
  if (!workspace) throw new Error('WorkspaceProvider is required.')
  return workspace
}
