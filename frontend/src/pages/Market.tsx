import { ArrowRight, Boxes, ChartNoAxesColumn, CircleAlert, MapPin } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { NetworkMap } from '../components/maps/NetworkMap'
import type { RegionalPin } from '../components/maps/NetworkMap'
import { InventoryTable } from '../components/ui/InventoryTable'
import { Badge, Button, Empty, Metric, PageHeading, Panel, PanelHeader } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { availableForTransfer, kg, materialName, number } from '../utils/format'

export function Market() {
  const { data, mode } = useWorkspace()
  const [material, setMaterial] = useState('all')
  const groups = useMemo(() => {
    const regional = new Map<string, { state: string; supply: number; demand: number; surplus: number; shortage: number }>()
    for (const row of data?.market ?? []) {
      if (material !== 'all' && row.material_id !== material) continue
      const current = regional.get(row.state) ?? { state: row.state, supply: 0, demand: 0, surplus: 0, shortage: 0 }
      current.supply += row.supply_kg + (row.available_inventory_kg ?? 0)
      current.demand += row.demand_kg
      current.surplus += row.surplus_kg
      current.shortage += row.shortage_kg
      regional.set(row.state, current)
    }
    return [...regional.values()]
  }, [data?.market, material])
  const pins = useMemo(() => groups.flatMap((group): RegionalPin[] => {
    const cities = [...new Map(data?.businesses.filter((business) => business.state === group.state).map((business) => [business.city, business])).values()]
    if (!cities.length) return []
    return [{ id: group.state, label: group.state, point: [cities.reduce((sum, item) => sum + item.latitude, 0) / cities.length, cities.reduce((sum, item) => sum + item.longitude, 0) / cities.length], detail: `${kg(group.surplus)} surplus · ${kg(group.shortage)} shortage`, radius: Math.min(28, 9 + Math.sqrt(Math.max(group.surplus, group.shortage)) / 13), tone: group.shortage > group.surplus ? 'amber' : group.surplus ? 'green' : 'neutral' }]
  }), [data?.businesses, groups])
  if (!data) return null
  const materials = [...new Set(data.market.map((row) => row.material_id))]
  const lots = data.inventory.filter((lot) => material === 'all' || lot.material_id === material)
  const periods = [...new Set(data.market.flatMap((row) => row.horizon_days ?? []))]
  const period = mode === 'mock' ? '7-day planning window' : periods.length === 1 ? `${periods[0]}-day planning window` : 'API planning window'

  return <>
    <PageHeading description="Compare regional supply and demand within the participating business network." action={<Badge tone="blue">{period}</Badge>} />
    <div className="metrics-grid three-metrics">
      <Metric label="Regional surplus" value={kg(groups.reduce((sum, group) => sum + group.surplus, 0))} detail="Sum of surpluses by state and material" tone="teal" icon={<Boxes size={17} />} />
      <Metric label="Regional shortage" value={kg(groups.reduce((sum, group) => sum + group.shortage, 0))} detail="Sum of shortages by state and material" tone="amber" icon={<CircleAlert size={17} />} />
      <Metric label="Available inventory lots" value={number(lots.filter((lot) => availableForTransfer(lot) > 0).length)} detail="Available to transfer in the network" tone="blue" icon={<MapPin size={17} />} />
    </div>
    <div className="split-layout market-layout">
      <Panel>
        <PanelHeader title="Supply versus demand" description="Participating-business quantities in kilograms" action={<label className="inline-field"><span>Material</span><select aria-label="Material" value={material} onChange={(event) => setMaterial(event.target.value)}><option value="all">All materials</option>{materials.map((id) => <option key={id} value={id}>{materialName(id, data.market)}</option>)}</select></label>} />
        {groups.length ? <div className="chart-frame"><ResponsiveContainer width="100%" height="100%" minWidth={0}><BarChart data={groups} margin={{ top: 12, right: 15, left: 3, bottom: 2 }} barGap={5}>
          <CartesianGrid vertical={false} stroke="var(--line-strong)" strokeDasharray="3 4" /><XAxis dataKey="state" tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} interval={0} /><YAxis width={52} tickFormatter={(value: number) => value >= 1000 ? `${number(value / 1000)}k` : number(value)} tick={{ fontSize: 11, fill: 'var(--muted)' }} tickLine={false} axisLine={false} />
          <Tooltip formatter={(value) => kg(Number(value))} cursor={{ fill: 'var(--control)' }} contentStyle={{ backgroundColor: 'var(--raised)', borderColor: 'var(--line-strong)', borderRadius: 6 }} labelStyle={{ color: 'var(--ink)' }} /><Legend iconType="circle" /><Bar dataKey="supply" name="Supply" fill="var(--teal)" radius={[4, 4, 0, 0]} maxBarSize={36} /><Bar dataKey="demand" name="Demand" fill="var(--accent-text)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart></ResponsiveContainer></div> : <Empty title="No regional data available" />}
      </Panel>
      <Panel><PanelHeader title="Regional balance" description="Select a state marker to inspect surplus and shortage." /><NetworkMap network={data.network} regionalPins={pins} showNodes={false} showTransport={false} compact /><div className="map-legend"><span><i className="legend-node regional-green" />Surplus dominates</span><span><i className="legend-node regional-amber" />Shortage dominates</span></div></Panel>
    </div>
    <Panel><PanelHeader title="Regional material balance" description="Surplus and shortage retain material-level differences when grouped by state." action={<ChartNoAxesColumn size={18} className="muted" />} />
      {groups.length ? <div className="table-scroll"><table><thead><tr><th>State</th><th>Supply</th><th>Demand</th><th>Surplus</th><th>Shortage</th><th>Inventory</th></tr></thead><tbody>{groups.map((group) => <tr key={group.state}><td className="table-strong">{group.state}</td><td>{kg(group.supply)}</td><td>{kg(group.demand)}</td><td><Badge tone="teal">{kg(group.surplus)}</Badge></td><td><Badge tone={group.shortage ? 'amber' : 'neutral'}>{kg(group.shortage)}</Badge></td><td><Link className="text-link" to={`/exchange?${new URLSearchParams({ state: group.state, material })}`}>Find inventory <ArrowRight size={13} /></Link></td></tr>)}</tbody></table></div> : <Empty title="No regional balances" />}
    </Panel>
    <Panel><PanelHeader title="Inventory availability" description="Current participating-business inventory by source and material grade." action={<Button asChild size="small" variant="secondary"><Link to="/exchange">Resource exchange <ArrowRight size={14} /></Link></Button>} /><InventoryTable lots={lots} businesses={data.businesses} market={data.market} /></Panel>
  </>
}
