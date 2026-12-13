import { Boxes, ClipboardList, MapPin, PackageCheck } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { InventoryTable } from '../components/ui/InventoryTable'
import { Badge, Button, Empty, PageHeading, Panel, PanelHeader } from '../components/ui/primitives'
import { useWorkspace } from '../context/Workspace'
import type { Inventory } from '../types/api'
import { availableForTransfer, canSupplyMaterial, inr, kg, materialName, title } from '../utils/format'

interface Proposal { id: number; lot: Inventory; recipient: string; quantity: number; action: 'borrow' | 'procure' }

export function Exchange() {
  const { data, simulation } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState<Inventory | null>(null)
  const [recipient, setRecipient] = useState('')
  const [quantity, setQuantity] = useState('')
  const [action, setAction] = useState<Proposal['action']>('borrow')
  const [proposals, setProposals] = useState<Proposal[]>([])
  if (!data) return null
  const { businesses, inventory, market, materials } = data
  const material = params.get('material') ?? 'all'
  const required = params.get('required')
  const recipientFilter = params.get('recipient')
  const state = params.get('state') ?? 'all'
  const availability = params.get('availability') ?? 'available'
  const buyers = businesses.filter((item) => item.daily_consumption_kg > 0)
  const lookup = new Map(businesses.map((business) => [business.id, business]))
  for (const business of businesses) if (business.business_id && !lookup.has(business.business_id)) lookup.set(business.business_id, business)
  const affected = (simulation?.business_impacts ?? []).flatMap((impact) => {
    const business = lookup.get(impact.business_id)
    return business ? [{ business, impact, required: impact.material_id ?? business.material_id }] : []
  })
  const materialIds = [...new Set(inventory.map((lot) => lot.material_id))]
  const states = [...new Set(businesses.map((item) => item.state))].sort()
  const unavailableNodes = new Set([...(simulation?.blocked_node_ids ?? []), ...(simulation?.failed_supplier_node_ids ?? [])])
  const eligible = (lot: Inventory) => availableForTransfer(lot) > 0 && !unavailableNodes.has(lot.node_id ?? lot.business_id)
  const supplies = (requiredId: string, offeredId: string) => canSupplyMaterial(requiredId, offeredId, materials)
  const lots = inventory.filter((lot) => (material === 'all' || lot.material_id === material) && (!required || supplies(required, lot.material_id)) && lot.business_id !== recipientFilter && (state === 'all' || lookup.get(lot.business_id)?.state === state) && (availability === 'all' || (availability === 'available') === eligible(lot)))
    .map((lot) => unavailableNodes.has(lot.node_id ?? lot.business_id) ? { ...lot, exportable_kg: 0, status: 'unavailable' } : lot)
  const recipients = draft ? buyers.filter((buyer) => buyer.id !== draft.business_id && buyer.business_id !== draft.business_id && (supplies(buyer.material_id, draft.material_id) || affected.some((item) => item.business.id === buyer.id && supplies(item.required, draft.material_id)))) : []
  const canSubmit = draft && recipients.some((buyer) => buyer.id === recipient) && Number(quantity) > 0 && Number(quantity) <= availableForTransfer(draft) && eligible(draft)
  const change = (key: string, value: string) => setParams((previous) => { const updated = new URLSearchParams(previous); updated.set(key, value); return updated })

  return <>
    <PageHeading description="Find compatible materials and draft peer-to-peer inventory requests within the network." action={<Badge tone="blue"><ClipboardList size={14} />Simulated proposals</Badge>} />
    <Panel>
      <PanelHeader title="Compatible inventory for affected businesses" description="Matching grades and approved substitutes from participating sources. The Recovery Engine checks routes and arrival times." />
      {affected.length ? <div className="table-scroll"><table><thead><tr><th>Affected business</th><th>Required material</th><th>Projected shortage</th><th>Matching stock</th><th></th></tr></thead><tbody>{affected.map(({ business, impact, required: requiredId }) => {
        const offers = inventory.filter((lot) => supplies(requiredId, lot.material_id) && eligible(lot) && lot.business_id !== business.id && lot.business_id !== business.business_id)
        const sources = new Set(offers.map((lot) => lot.business_id)).size
        return <tr key={impact.demand_id ?? business.id}><td className="table-strong">{business.name}<small>{business.city}</small></td><td>{materialName(requiredId, market)}</td><td>{kg(impact.shortage_kg)}</td><td>{sources} {sources === 1 ? 'source' : 'sources'} · {kg(offers.reduce((total, lot) => total + availableForTransfer(lot), 0))}</td><td><Button size="small" variant="secondary" onClick={() => setParams({ required: requiredId, recipient: business.id, availability: 'available' })}>Show offers</Button></td></tr>
      })}</tbody></table></div> : <Empty title="No affected businesses in this session" description="Run a disruption to match exposed businesses with available inventory." />}
    </Panel>
    <Panel>
      <PanelHeader title="Available materials" description={required ? `Offers compatible with ${materialName(required, market)} · before recovery allocations` : 'Transferable stock in the planning snapshot before recovery allocations.'} action={required ? <Button size="small" variant="secondary" onClick={() => setParams({})}>Clear offer filter</Button> : <Boxes size={19} className="muted" />} />
      <div className="filters"><label className="inline-field">Material<select aria-label="Material" value={material} onChange={(event) => change('material', event.target.value)}><option value="all">All materials</option>{materialIds.map((id) => <option value={id} key={id}>{materialName(id, market)}</option>)}</select></label><label className="inline-field">State<select aria-label="State" value={state} onChange={(event) => change('state', event.target.value)}><option value="all">All states</option>{states.map((item) => <option value={item} key={item}>{item}</option>)}</select></label><label className="inline-field">Availability<select aria-label="Availability" value={availability} onChange={(event) => change('availability', event.target.value)}><option value="available">Available to transfer</option><option value="unavailable">Unavailable</option><option value="all">All inventory</option></select></label></div>
      <InventoryTable lots={lots} businesses={businesses} market={market} action={(lot) => <Button variant="secondary" size="small" disabled={!eligible(lot)} onClick={() => { setDraft(lot); setRecipient(''); setQuantity(''); setAction('borrow') }}>Draft proposal</Button>} />
    </Panel>
    {draft && <Panel>
      <PanelHeader title="Draft an inventory proposal" description={`${lookup.get(draft.business_id)?.name ?? draft.business_id} · ${materialName(draft.material_id, market)} · up to ${kg(availableForTransfer(draft))}`} action={<MapPin size={18} className="muted" />} />
      <form className="panel-body form-stack" onSubmit={(event) => { event.preventDefault(); if (canSubmit) { setProposals((current) => [...current, { id: (current.at(-1)?.id ?? 0) + 1, lot: draft, recipient, quantity: Number(quantity), action }]); setDraft(null) } }}>
        <div className="filters form-filters"><label className="field">Recipient<select required value={recipient} onChange={(event) => setRecipient(event.target.value)}><option value="">Choose a compatible business</option>{recipients.map((buyer) => <option value={buyer.id} key={buyer.id}>{buyer.name}</option>)}</select></label><label className="field">Proposal type<select value={action} onChange={(event) => setAction(event.target.value as Proposal['action'])}><option value="borrow">Borrow inventory</option><option value="procure">Emergency procurement</option></select></label><label className="field">Quantity (kg)<input type="number" min="1" step="1" max={availableForTransfer(draft)} required value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label></div>
        <div className="form-actions"><Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" disabled={!canSubmit}><PackageCheck size={16} />Save simulated proposal</Button></div>
      </form>
    </Panel>}
    {proposals.length > 0 && <Panel aria-live="polite"><PanelHeader title="Draft proposals" description="Local drafts for the demo. Inventory and fund balances stay available for recovery planning." /><div className="table-scroll"><table><thead><tr><th>Recipient</th><th>Source</th><th>Type</th><th>Quantity</th><th>Indicative material value</th></tr></thead><tbody>{proposals.map((proposal) => <tr key={proposal.id}><td className="table-strong">{lookup.get(proposal.recipient)?.name ?? proposal.recipient}</td><td>{lookup.get(proposal.lot.business_id)?.name ?? proposal.lot.business_id}</td><td><Badge tone="blue">{title(proposal.action)} proposal</Badge></td><td>{kg(proposal.quantity)}</td><td>{inr(proposal.quantity * proposal.lot.unit_price_inr)}</td></tr>)}</tbody></table></div></Panel>}
  </>
}
