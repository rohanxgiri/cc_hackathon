# Resilience 360 Frontend

## Run locally

Use Node.js 22 or newer. From the repository root, run these commands in PowerShell.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Start the FastAPI backend on port 8000 before opening the frontend. API mode loads by default with nine fictional businesses, three shipment records, and four material grades from the backend seed. [Frontend](http://127.0.0.1:5173) · [Integration report](../INTEGRATION_REPORT.md)

To use a different API URL, copy `.env.example` to `.env.local`, set the values below, and restart Vite. Select **Demo** in **Data source** to use the larger offline mock fixture. The backend must allow the chosen frontend origin in CORS.

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1
VITE_DATA_MODE=api
```

## Completed pages

| Page | Working interactions |
| --- | --- |
| Command Centre | Network KPIs, disruption alert, emergency resources, selectable map sites and links to shipment details and recovery. |
| Market Intelligence | Material filter, state supply and demand bars, regional surplus and shortage markers, inventory availability and links into filtered exchange results. |
| Supply Network | React Flow topology, transport and dependency toggles, affected-site highlighting, site details, pan, zoom and fit controls. |
| Active Shipments | Search and status filters, selectable manifests, current position, blocked and remaining route segments, and recovery diversions with ETA and cost. |
| Crisis Simulator | Scenario, severity and delay controls, preview, before and after maps, affected freight and business exposure. |
| Recovery Engine | Budget and strategy controls, solver status, loss and cost comparison, mid-transit diversions, inventory allocations, assistance and rejected options. |
| Resource Exchange | Material, state and availability filters, live compatible inventory and substitute grades, and borrowing or procurement drafts. |
| Resilience Fund | Contributions, available and reserved balances, recovery-linked allocations, and a stress test for simultaneous assistance requests. |

## Demo walkthrough

1. Open **Command Centre** and inspect a map marker or freight connection.
2. Open **Crisis Simulator** and run **Mumbai–Pune Flood** at 100% severity and zero extra days.
3. Inspect the impact table, filter **Active Shipments** to **Disrupted**, and use **Show offers** in **Resource Exchange** to compare matching grades and approved substitutes.
4. Open **Recovery Engine** and select **Generate Recovery Plan** with ₹6,000 available and all three controls enabled. Compare the ₹107,500 disrupted cost with the ₹7,616.67 recommended cost.
5. Inspect **Resilience Fund** and change the incident count or request amount to see reserve coverage change.
6. Use **Reset simulation** to restore the baseline.

## Integration and limitations

- The Vite frontend uses React, TypeScript, Tailwind, shadcn-style local primitives, React Router, React Leaflet, React Flow, Recharts and Lucide. `src/services/api.ts` implements the REST client, and `src/context/Workspace.tsx` carries the active simulation ID and plan across pages.
- API mode renders backend responses. A failed connection displays an error with **Retry** and **Activate demo** controls. State-dependent reads send the active `simulation_id` to the backend's existing dashboard, network, shipments and fund endpoints. Market and inventory use the corresponding read endpoints and their planning snapshot.
- The demo computes route and inventory decisions from a deterministic synthetic network. Its capacity- and stock-constrained planner reports a feasible heuristic result. In API mode the solver status comes from the backend. Financing is shown separately from economic savings.
- The market compares participating businesses only. The API exchange uses the backend material catalogue and applies its directional compatibility rules. The mock fixture uses exact-grade matches.
- Freight lines are schematic connections between supplied coordinates. The default map bundles public-domain regional boundaries. The optional street layer falls back to the offline map when tiles fail. [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) · [OpenStreetMap](https://www.openstreetmap.org/copyright)
- The frontend keeps the active run in memory. Reloading the browser or switching modes starts a fresh frontend session. Exchange proposals are kept locally on the exchange page and do not reserve inventory or initiate a transaction. The stress test estimates aggregate reserve coverage from scenario inputs.

## Build and verification

```powershell
npm.cmd run build
npm.cmd test
```

The production build runs TypeScript checking and writes `dist/`. Five automated tests cover the API run query, explicit errors, directional substitutions, flood and reset consistency, stock and road capacity constraints, fund limits, financial accounting, and stale simulation IDs.

The production bundle passed Chrome checks against FastAPI and isolated SQLite, including all eight pages, compatible substitutes, funded flood recovery, reoptimization and reset. The Vite development server also passed the mobile navigation and explicit Demo opt in checks. [Integration report](../INTEGRATION_REPORT.md)
