# Resilience 360 Integration Report

## Architecture and API contract

The React and Vite frontend starts in API mode. FastAPI validates requests with Pydantic, seeds the local SQLite workspace through SQLAlchemy, uses NetworkX for directed routing, and runs the recovery optimizer with OR-Tools CP-SAT. The frontend keeps the active `simulation_id` and supplies it when it reads the dashboard, network, shipments and fund. The recovery endpoint writes the selected plan and its allocations to the same run.

The API seed contains nine businesses and nine sites, 25 directed roads, four grades, and three shipment records. One load is in transit at the healthy baseline. The market, graph, simulator, shipment manifest, Resource Exchange and fund all use that seed in API mode. The larger mock fixture is available when you explicitly choose **Demo**.

| Live route under `/api/v1` | Contract exercised |
| --- | --- |
| `GET /health`, `/dashboard`, `/businesses`, `/network`, `/shipments` | Connected seed, business and site IDs, directed freight, exportable emergency stock, nullable arrival hours, and views scoped to the run. |
| `GET /market`, `/inventory`, `/materials`, `/scenarios` | Planning quantities, exportable lots, directional grade substitution and server supplied scenario IDs. |
| `POST /simulate` | Scenario ID, numeric severity from 0 through 1, and extra delay in days. HTTP 201 returns the run ID, blocked edges and computed impacts. |
| `POST /recovery/optimize` | Run ID, INR budget to paise precision, and the three strategy switches. HTTP 200 returns solver status, costs and allocations. |
| `GET /fund`, `POST /fund/stress-test`, `POST /reset` | Run assistance, reserve sensitivity and reset. Reset deletes simulation records, including saved recovery and allocation records. |

OpenAPI describes the material catalogue, per diversion funding, and reset response. The HTTP checks use the generated schema and the served responses. [OpenAPI JSON](http://127.0.0.1:8000/openapi.json) · [Swagger UI](http://127.0.0.1:8000/docs)

## Run locally

Use Python 3.11 or newer and Node.js 22 or newer. From the project root, start the backend in one PowerShell terminal. Startup automatically seeds the default local SQLite database.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

From the same project root in another terminal, start the frontend.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open the frontend and confirm **API connected** in the top bar. If a backend is already running from an earlier build, restart it to load the updated schema. If you change the backend URL, set `VITE_API_BASE_URL` in `frontend/.env.local` and restart Vite. The default API base is `http://127.0.0.1:8000/api/v1`, which matches the Uvicorn IPv4 binding. CORS allows `localhost` and `127.0.0.1` on ports 5173 and 4173 for Vite development and preview, and on 3000 for the existing React origin. [Frontend](http://127.0.0.1:5173) · [API health](http://127.0.0.1:8000/api/v1/health)

To serve the production build locally after installing dependencies, run these commands from `frontend` while the backend is running. [Production preview](http://127.0.0.1:4173)

```powershell
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

## Primary demonstration

1. Open **Command Centre**. The baseline has zero disrupted loads, 2,690 kg of exportable emergency stock, and ₹6,000 in available reserves. Open **Supply Network** or inspect the map to see the domestic network.
2. In **Crisis Simulator**, keep **Mumbai–Pune Flood** selected at **100% severity** and **0 days** of additional delay. Choose **Simulate Disruption**. Both Mumbai–Pune road directions close, two consignments are affected, and the seven day model projects **₹1,07,500** of production loss.
3. Open **Active Shipments** and filter to **Disrupted**. `sh-pune-001` is stuck in Mumbai with no scheduled arrival. `sh-chakan-001` has a blocked planned route. The Pune shipment shows the earliest candidate diversion estimate before the optimizer selects a plan.
4. Open **Resource Exchange** and choose **Show offers** for an affected A36 steel buyer. The list includes approved A572 Grade 50 substitute stock and excludes stainless steel 304. The optimizer checks routes, quantities and usable arrival times before selecting stock.
5. In **Recovery Engine**, keep **₹6,000** available and leave rerouting, inventory bridging and shared transportation enabled. Select **Generate Recovery Plan**. Inspect the route from the shipment's current location, emergency inventory deliveries, and the cost breakdown.
6. Open **Resilience Fund**. The plan allocates **₹2,899** to recovery, leaving **₹3,101** available. The aid is recorded against the selected actions.
7. Select **Reset simulation**. The command centre returns to its healthy baseline, the fund shows the original ₹6,000 available, and the removed run ID returns HTTP 404.

| Metric | Live flood run |
| --- | ---: |
| Disrupted production loss | ₹1,07,500.00 |
| Remaining production loss | ₹2,291.67 |
| Recovery expense | ₹5,325.00 |
| Optimized total economic cost | ₹7,616.67 |
| First come, first served cost | ₹10,504.20 |
| Net economic loss avoided | **₹99,883.33** |
| Simulated fund assistance | ₹2,899.00 |

The selected plan diverts the 620 kg Pune load through Mumbai, Nashik, Chakan and Pune. It sends 180 kg of A36 from Kolhapur and 220 kg of A572 from Nashik to Chakan. The bridge arrivals are 32 and 96 hours after simulation start. The two bridge loads use 400 kg of shared Pune to Chakan capacity.

## Financial and feasibility assumptions

- The disrupted baseline holds the original schedule and waits for blocked deliveries. All exposed production lines use constant demand and a seven day default planning window. A blocked shipment has no confirmed arrival. A bridge arriving after a stockout prevents only subsequent shortages.
- The optimizer sums remaining production losses and procurement or transport expenses in integer paise. Net economic benefit is disrupted production loss minus that combined cost. Fund assistance covers a portion of those expenses and is a transfer, so it is excluded from the savings equation.
- Funding uses company budgets first. Each eligible member has a payout cap. The plan must also respect the requested budget, the shared reserve and the ₹1,000 liquidity holdback. Bridge and diversion amounts reconcile to the fund ledger. Regenerating a plan replaces its existing allocations and can reuse that amount.
- The solver excludes blocked directed roads and closed sites. Each planned movement consumes the specified lot and road capacity. Shared transport uses the remaining capacity of the same road. The Command Centre's emergency inventory totals exportable stock and excludes closed and failed sites. Substitutions apply in the direction and grade specified by the material catalogue.

## Automated checks

From the project root, run the backend suite from `backend` and the frontend checks from `frontend`.

```powershell
Set-Location backend
..\.venv\Scripts\python.exe -m pytest -q
```

```powershell
Set-Location frontend
npm.cmd exec -- tsc --noEmit
npm.cmd run build
npm.cmd test
```

| Check | Observed result |
| --- | --- |
| Backend tests | 30 passed. Starlette emitted one TestClient dependency deprecation warning. Tests cover scenarios, late arrivals, blocked route exclusion, stock and capacity contention, payout limits, run persistence, and reset. |
| Frontend | TypeScript and production build passed. All five frontend tests passed, including the direction of grade substitution and the API error path. |
| Live HTTP | OpenAPI and all ten workspace reads returned 200. Preview CORS preflight returned 200. Simulation returned 201. Recovery, fund sensitivity, and reset returned 200. The removed run returned 404, and the dashboard and fund matched their original values. |
| Production Chrome | All eight pages opened in API mode. The checks exercised the map controls and tile fallback, graph controls, market filter, shipment search and status, compatible offers and proposal form, funded recovery, all three strategy switches, the fund calculator and reset. The console reported no uncaught application errors. |
| Development Chrome | The default source was API at a 390 px viewport. Navigation fit the viewport. An interrupted API connection displayed an error and allowed an explicit switch to Demo. |

The browser and HTTP checks used an isolated seed database and port 8016. The regular backend port 8000 already had a listener. The reroute only check produced ₹596 of diversion aid, which matched the fund ledger. Disabling shared transportation increased the modeled total cost from ₹7,616.67 to ₹13,660.37. The checks also summed each selected lot and road load against its reported limit, and confirmed the selected routes used neither blocked edge.

## Known limitations

- The dataset and exchanges are synthetic. Exchange drafts are local proposals. The inventory and market pages show the planning snapshot and the Recovery Engine shows the run's selected allocations.
- CP-SAT optimality applies to generated candidates. Candidate generation samples routes and lot quantities. The model treats road capacity over the planning window and closures over the duration of the run.
- Reserves are simulated separately for each run. The reset action is intended for this local demo workspace and clears all saved runs. The member contribution ledger and seed persist.
- The app holds the current run ID in memory. Refreshing or changing data sources opens a fresh frontend session. Freight lines are schematic. The bundled basemap works offline.
- The fund page's incident calculator multiplies the entered request by incident count and compares it with the live balance. The backend reserve sensitivity endpoint runs optimizer previews for reserve percentages. Neither creates a new allocation.
- The current integration uses SQLite. Hosted Supabase and live financial or logistics systems were outside this verification.
