import type { Business, Inventory, MarketRow } from '../../types/api'
import { materials } from '../../mocks/network'
import { availableForTransfer, inr, kg, materialName, title } from '../../utils/format'
import { Badge, Empty } from './primitives'

export function InventoryTable({ lots, businesses, market, action }: { lots: Inventory[]; businesses: Business[]; market: MarketRow[]; action?: (lot: Inventory) => React.ReactNode }) {
  const lookup = new Map(businesses.map((business) => [business.id, business]))
  if (!lots.length) return <Empty title="No matching inventory" description="Adjust the material, location or availability filters." />
  return <div className="table-scroll"><table><thead><tr><th>Inventory source</th><th>Material / specification</th><th>Available to transfer</th><th>Reserved</th><th>Unit price</th><th>Availability</th>{action && <th>Proposal</th>}</tr></thead><tbody>
    {lots.map((lot) => {
      const business = lookup.get(lot.business_id)
      const spec = market.find((row) => row.material_id === lot.material_id)?.grade ?? materials[lot.material_id as keyof typeof materials]?.specification
      return <tr key={lot.id}><td><strong>{business?.name ?? lot.business_id}</strong><small>{[business?.city, business?.state].filter(Boolean).join(', ')}</small></td><td><strong>{materialName(lot.material_id, market)}</strong>{spec && <small>{spec}</small>}</td><td className="table-strong">{kg(availableForTransfer(lot))}</td><td>{kg(lot.reserved_kg)}</td><td>{inr(lot.unit_price_inr)} / kg</td><td><Badge tone={availableForTransfer(lot) > 0 ? 'teal' : 'neutral'}>{title(lot.status)}</Badge></td>{action && <td>{action(lot)}</td>}</tr>
    })}
  </tbody></table></div>
}
