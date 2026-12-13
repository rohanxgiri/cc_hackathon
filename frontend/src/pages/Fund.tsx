import { ArrowRight, Banknote, Coins, HandCoins, Landmark, Shield } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Empty, Help, Metric, PageHeading, Panel, PanelHeader } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import { inr, locationName, nodeIndex, number, title } from '../utils/format'

export function Fund() {
  const { data } = useWorkspace()
  const [incidents, setIncidents] = useState(4)
  const [request, setRequest] = useState('500000')
  if (!data) return null
  const { fund, network } = data
  const nodes = nodeIndex(network)
  const valid = request.trim() !== '' && Number.isFinite(Number(request)) && Number(request) >= 0
  const stress = valid ? incidents * Number(request) : 0
  const covered = Math.min(stress, fund.available_balance_inr)
  const shortfall = Math.max(0, stress - covered)
  const capacity = Math.max(0, fund.available_balance_inr - covered)
  const coverage = stress ? covered / stress : 0

  return <>
    <PageHeading description="Track simulated financial assistance and test available reserves against simultaneous disruptions." action={<Badge tone="blue"><Shield size={14} />Simulated financial assistance</Badge>} />
    <div className="metrics-grid">
      <Metric label="Total contributions" value={inr(fund.total_contributions_inr)} detail="Simulated member contributions" tone="blue" icon={<Landmark size={17} />} />
      <Metric label="Available balance" value={inr(fund.available_balance_inr)} detail="Remaining financial capacity" tone="teal" icon={<Banknote size={17} />} />
      <Metric label="Reserved amount" value={inr(fund.reserved_amount_inr)} detail="Held in reserve" tone="amber" icon={<Shield size={17} />} />
      <Metric label="Allocated assistance" value={inr(fund.total_allocated_inr)} detail="Linked to recovery spending" tone="blue" icon={<HandCoins size={17} />} help="Assistance is a financial transfer and is excluded from network-wide economic savings." />
    </div>
    <div className="split-layout fund-layout">
      <Panel><PanelHeader title="Reserve stress test" description="Estimate how much assistance could be funded during concurrent incidents." action={<Coins size={18} className="muted" />} />
        <div className="panel-body form-stack"><label className="field range-field"><span>Concurrent disruptions <strong>{incidents}</strong></span><input type="range" min="1" max="12" step="1" value={incidents} onChange={(event) => setIncidents(event.target.valueAsNumber)} /><small><span>1 incident</span><span>12 incidents</span></small></label><label className="field" htmlFor="stress-request"><span>Assistance requested per incident</span><div className="input-unit input-prefix"><span>₹</span><input id="stress-request" type="number" min="0" step="any" value={request} required aria-invalid={!valid} onChange={(event) => setRequest(event.target.value)} /></div>{!valid && <small className="danger-text">Enter a non-negative amount.</small>}</label></div>
      </Panel>
      <Panel><PanelHeader title="Funding capacity" description="Estimated results using current available reserves" action={<Badge tone={shortfall > 0 ? 'amber' : 'green'}>{shortfall > 0 ? 'Funding gap' : 'Within reserves'}</Badge>} />
        <div className="panel-body comparison-body" aria-live="polite"><div className="comparison-line"><div><span>Scenario demand</span><strong>{inr(stress)}</strong></div><div className="cost-track"><span className="cost-recovery" style={{ width: `${coverage * 100}%` }} /><span className="cost-baseline" style={{ width: stress ? `${(1 - coverage) * 100}%` : '0%' }} /></div></div><div className="comparison-key"><span><i className="key-recovery" />Covered <b>{inr(covered)}</b></span><span><i className="key-loss" />Unfunded <b>{inr(shortfall)}</b></span></div><div className="simple-callout"><strong>{inr(capacity)} remaining</strong><p>{stress ? `${number(coverage * 100)}% of simulated assistance demand covered.` : 'Enter a positive amount to estimate coverage.'} <Help label="stress test">This estimate assumes the same request per incident and does not allocate money or apply individual eligibility caps.</Help></p></div></div>
      </Panel>
    </div>
    <Panel><PanelHeader title="Recovery-linked allocations" description="Simulated assistance issued against selected recovery actions." action={<Button asChild variant="secondary" size="small"><Link to="/recovery">Recovery Engine <ArrowRight size={14} /></Link></Button>} />
      {fund.allocations.length ? <div className="table-scroll"><table><thead><tr><th>Recipient</th><th>Recovery action</th><th>Reference</th><th className="numeric">Assistance</th></tr></thead><tbody>{fund.allocations.map((item, index) => {
        const amount = item.amount_inr
        const reference = item.simulation_id ?? item.demand_id
        return <tr key={String(reference ?? index) + index}><td className="table-strong">{typeof item.business_id === 'string' ? locationName(nodes, item.business_id) : 'Participating business'}</td><td>{typeof item.strategy === 'string' ? title(item.strategy) : typeof item.source_business_id === 'string' ? `Inventory bridge from ${locationName(nodes, item.source_business_id)}` : 'Recovery support'}</td><td>{typeof reference === 'string' ? reference : '—'}</td><td className="numeric table-strong">{typeof amount === 'number' ? inr(amount) : '—'}</td></tr>
      })}</tbody></table></div> : <Empty title="No financial assistance allocated" description="Allocations will appear when a recovery plan uses the simulated fund." />}
    </Panel>
  </>
}
