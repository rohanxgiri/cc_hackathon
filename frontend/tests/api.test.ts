import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHttpApi } from '../src/services/api'
import { canSupplyMaterial } from '../src/utils/format'

test('matching honours directional, explicitly compatible grades', () => {
  const catalog = [{ id: 'steel-a36', name: 'Carbon steel A36', family: 'carbon-steel', grade: 'A36', compatible_material_ids: ['steel-a572'] }]
  assert.equal(canSupplyMaterial('steel-a36', 'steel-a36', catalog), true)
  assert.equal(canSupplyMaterial('steel-a36', 'steel-a572', catalog), true)
  assert.equal(canSupplyMaterial('steel-a572', 'steel-a36', catalog), false)
  assert.equal(canSupplyMaterial('steel-a36', 'steel-304', catalog), false)
})

test('live requests carry the active run ID and surface API errors', async (context) => {
  const api = createHttpApi('http://localhost:8000/api/v1')
  const fetchMock = context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.includes('/dashboard')) return Response.json({ affected_businesses: 2 })
    if (url.includes('/simulate')) {
      assert.equal(init.method, 'POST')
      assert.deepEqual(JSON.parse(String(init.body)), { scenario_id: 'flood', severity: .75, additional_delay_days: 2 })
      return Response.json({ detail: 'Unknown scenario.' }, { status: 422 })
    }
    throw new TypeError('Network unavailable')
  })
  assert.equal((await api.dashboard(undefined, 'test/run')).affected_businesses, 2)
  assert.equal(fetchMock.mock.calls[0].arguments[0], 'http://localhost:8000/api/v1/dashboard?simulation_id=test%2Frun')
  await assert.rejects(api.simulate({ scenario_id: 'flood', severity: .75, additional_delay_days: 2 }), /Unknown scenario/)
  await assert.rejects(api.inventory(), /Cannot reach/)
  assert.equal(fetchMock.mock.callCount(), 3)
})
