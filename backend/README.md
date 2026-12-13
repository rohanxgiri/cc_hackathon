# RESILIENCE 360 backend

FastAPI serves the synthetic Indian supply-chain network, disruption simulations, and OR-Tools recovery plans. Run the commands below from the repository root in PowerShell with Python 3.11 or newer.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Set-Location backend
..\.venv\Scripts\python.exe -m app.seed
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Run the test suite from `backend`.

```powershell
..\.venv\Scripts\python.exe -m pytest -q
```

SQLite is the default. The database is `backend/resilience.sqlite3`. Startup creates tables and imports missing demo records unless `AUTO_SEED=false`. The seed data in `data/india_demo.json` uses stable identifiers. Repeating the seed preserves existing rows and saved simulations.

### PostgreSQL and Supabase

Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` to a PostgreSQL DSN. The backend uses psycopg. Set `POSTGRES_SCHEMA` to choose the dedicated schema for the application tables. The database role needs privileges to create that schema and its tables on first startup. For a persistent Supabase backend, use the direct database connection or the session pooler and configure SSL for your project. Keep `resilience360` out of the Data API’s exposed schemas. [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Supabase Data API security guide](https://supabase.com/docs/guides/api/securing-your-api)

### REST API

The React app defaults to `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1` and `VITE_DATA_MODE=api`. CORS allows both `localhost` and `127.0.0.1` on ports 5173, 4173 and 3000 by default. [Swagger UI](http://127.0.0.1:8000/docs) · [OpenAPI JSON](http://127.0.0.1:8000/openapi.json)

| Method and path under `/api/v1` | Behavior |
| --- | --- |
| `GET /health` | Check database connectivity. |
| `GET /dashboard`, `GET /network`, `GET /shipments` | Base workspace views. Supply `simulation_id` to overlay one run. |
| `GET /businesses`, `GET /materials`, `GET /scenarios` | Fixed organizations, directional grade compatibility, and scenario templates. |
| `GET /network/reachability?source_id=n-mumbai` | List reachable transport nodes. Accepts an optional `simulation_id`. |
| `GET /market` | State and grade aggregates. Filters include `state`, `material_id`, and `horizon_days`. |
| `GET /inventory` | On-hand, reserved, available, protected, and exportable stock. Filters include `business_id`, `material_id`, and `horizon_days`. |
| `POST /simulate` | Create an isolated run and return shipment and production impacts. |
| `GET /simulations/{simulation_id}` | Retrieve a run. |
| `POST /recovery/optimize` | Solve, save, and return the recovery plan and first-come-first-served comparison. Reoptimization replaces the run’s previous plan atomically. |
| `GET /simulations/{simulation_id}/recovery` | Retrieve the saved recovery plan. |
| `GET /fund` | View contributions, the liquidity holdback, and available reserves. Add `simulation_id` to see that run’s simulated aid. |
| `POST /fund/contributions` | Record a simulated member contribution using `contribution_id`, `business_id`, and `amount_inr`. Retry the same ID and values safely. |
| `POST /fund/stress-test` | Evaluate a `simulation_id` against a list of `reserve_percentages` from 0 to 100. Results are previews. |
| `POST /reset` | Delete all simulation runs, impacts, and allocations. The network and member contribution ledger persist. |

Run the flood demo from another PowerShell window after starting the server.

```powershell
$api = 'http://127.0.0.1:8000/api/v1'
$run = Invoke-RestMethod "$api/simulate" -Method Post -ContentType 'application/json' -Body (
  @{ scenario_id = 'flood-mumbai-pune'; severity = 1; additional_delay_days = 0 } | ConvertTo-Json
)
Invoke-RestMethod "$api/recovery/optimize" -Method Post -ContentType 'application/json' -Body (
  @{
    simulation_id = $run.simulation_id
    available_fund_inr = 6000
    allow_inventory_bridging = $true
    allow_rerouting = $true
    allow_shared_transport = $true
  } | ConvertTo-Json
)
```

For custom simulations, send `disruption` in place of `scenario_id`. The request accepts one of these shapes.

| Disruption type | Target fields |
| --- | --- |
| `flood` | `edge_ids` with one or more directed road edges |
| `vehicle_breakdown` | `shipment_id` for an in-transit shipment and positive `delay_hours` |
| `warehouse_closure` | `node_id` for a warehouse |
| `supplier_failure` | `supplier_id` |
| `none` | No target fields |

### Planning assumptions

- The demand planning horizon defaults to seven days and accepts 1–30 days. Simulation hour zero is the state captured in the seeded snapshot. Each demand is a production line with constant consumption. Paise and whole kilograms are used for decisions, with fractional consumption carried through the exposure calculation.
- Market `supply_kg` is scheduled inbound volume landing within the horizon. The market balance also uses `available_inventory_kg`, which excludes reserved units. Market figures are state-level statistical balances. A min-cost max-flow assigns each unit once and gives exact grades priority among equally large matches. Emergency procurement also applies site participation, protected stock, and route checks.
- Flood and warehouse closures last through the run horizon. Severity scales the number of selected flood edges and the breakdown delay. A positive severity activates a warehouse or supplier failure. Additional delay extends the breakdown wait or adds mobilization time to emergency recovery for the other disruptions. The numeric day fields use the planning horizon if a delivery is blocked. The corresponding nullable hour fields indicate the missing arrival.
- Transport edges are directed. Capacity is the volume available for recovery across the horizon after normal traffic. With sharing enabled, movements can use the same edge up to that capacity. The no-intervention case preserves unaffected arrivals and waits for disrupted shipments. Recovery routes start at the recorded current node, and replacement transport is charged at the route’s spot cost.
- Bridge stock arriving after a stockout prevents only future shortages. The bridge may use a compatible substitute on a one-for-one basis. The protection rule conservatively retains enough potentially usable stock for a supplier’s own horizon demand.
- CP-SAT selects one option per affected demand. Candidate generation considers up to three routes per origin and destination, discrete shipment and procurement quantities, up to two inventory lots per option, and up to 64 reroute combinations per demand. `OPTIMAL` is scoped to this generated option set. `FEASIBLE` reports a solution without a proof of optimality.
- Each business applies its own recovery budget first. Eligible members can cover the remaining action cost up to their payout cap and the fund’s reserves. The recovery response attributes that assistance across inventory and diversion actions. Fund assistance is a simulated transfer. Net economic benefit is disrupted production loss avoided minus incremental recovery expenses. First-come-first-served evaluates the same admissible options in fixed demand ID order.
