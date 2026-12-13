# RESILIENCE 360 backend status

## Completed functionality

- FastAPI with request validation, response schemas, OpenAPI, and local React CORS. The API follows the paths and response fields used by the frontend client.
- SQLite by default and PostgreSQL through psycopg. The idempotent seed contains nine fictional businesses, nine sites, 25 directed transport edges, four material grades, three shipments, and four disruptions plus a reference scenario.
- State and grade market aggregation, directional material substitution, protected inventory, transport reachability, downstream dependencies, and current-node rerouting.
- Isolated simulation runs for flood, breakdown, warehouse closure, and supplier failure. Results include interrupted shipments, arrival estimates, inventory runway, shortages, downtime, and financial exposure.
- CP-SAT recovery optimization with no intervention, rerouting, emergency procurement, combined plans, and shared roads. The model constrains each business’s budget and payout cap, available reserves, stock, and transport capacity. Results include allocations, reasons for rejected options, and a first-come-first-served comparison.
- Simulated member contributions, action-linked assistance, reserve stress tests, transactional recovery persistence, and simulation reset.

## Working endpoints

All paths below use `/api/v1`. [Swagger UI](http://localhost:8000/docs) · [OpenAPI JSON](http://localhost:8000/openapi.json)

| Capability | Endpoints |
| --- | --- |
| Workspace | `GET /health`, `GET /dashboard`, `GET /businesses`, `GET /materials` |
| Transport and inventory | `GET /network`, `GET /network/reachability`, `GET /shipments`, `GET /market`, `GET /inventory` |
| Simulation | `GET /scenarios`, `POST /simulate`, `GET /simulations/{simulation_id}`, `POST /reset` |
| Recovery | `POST /recovery/optimize`, `GET /simulations/{simulation_id}/recovery` |
| Fund | `GET /fund`, `POST /fund/contributions`, `POST /fund/stress-test` |

## Test results

- **30 automated tests passed** on Python 3.14 with SQLite. Coverage includes the frontend API contract, development and preview CORS, all scenarios, a manually calculated CP-SAT optimum, stock and road contention, funding limits, matching action assistance to the fund ledger, concurrent reoptimization, and reset. The installed Starlette version emitted one TestClient deprecation warning about its HTTP client dependency.
- The live Uvicorn HTTP smoke test seeded SQLite and exercised health, flood simulation, and recovery. A separate PostgreSQL 18 smoke test verified repeated seeding, idempotent contributions, recovery replacement, and reset.

| Seven-day Mumbai–Pune flood demo | INR |
| --- | ---: |
| Expected production loss without intervention | 107,500.00 |
| Remaining production loss under the selected plan | 2,291.67 |
| Incremental recovery expense | 5,325.00 |
| Optimized total economic cost | 7,616.67 |
| First-come-first-served total economic cost | 10,504.20 |
| Net economic benefit of recovery | 99,883.33 |
| Simulated fund assistance | 2,899.00 |

## Known limitations

- Solver optimality applies to the generated discrete candidates. The planner samples up to three paths per origin and destination and supports up to two emergency inventory lots per option. Transport capacity is aggregated across the planning horizon.
- The backend models a synthetic snapshot, constant consumption, and horizon-long closures. Amounts represent simulated economic losses, expenses, and transfers.
- The PostgreSQL connection and schema were verified locally. A hosted Supabase connection remains unverified.

## Integration instructions

The frontend defaults to `http://127.0.0.1:8000/api/v1`. The demo starts with `flood-mumbai-pune`. The optimizer, dashboard, network, shipments and fund use the returned `simulation_id` for that run’s results. [Backend setup and API examples](README.md) · [Integration report](../INTEGRATION_REPORT.md)
