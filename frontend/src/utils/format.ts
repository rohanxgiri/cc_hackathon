import { materials } from '../mocks/network'
import type { Inventory, LocationNode, MarketRow, Material, Network, RecoveryPlan, Shipment } from '../types/api'

const indian = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const number = (value: number) => indian.format(value)
export const inr = (value: number) => money.format(value)
export const kg = (value: number) => `${number(value)} kg`
export const days = (value: number) => `${number(value)} ${value === 1 ? 'day' : 'days'}`
export const shipmentEta = (shipment: Shipment) => shipment.current_eta_hours === null ? 'Awaiting arrival estimate' : days(shipment.current_eta_days)
export const title = (value: string) => value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

export function compactInr(value: number) {
  const absolute = Math.abs(value)
  const prefix = value < 0 ? '−₹' : '₹'
  if (absolute >= 1e7) return `${prefix}${number(absolute / 1e7)} Cr`
  if (absolute >= 1e5) return `${prefix}${number(absolute / 1e5)} L`
  return inr(value)
}

export function materialName(id: string, market?: MarketRow[]) {
  return market?.find((row) => row.material_id === id)?.material_name ?? materials[id as keyof typeof materials]?.name ?? (id ? title(id) : '—')
}

export function nodeIndex(network: Network) {
  const result = new Map(network.nodes.map((node) => [node.id, node]))
  for (const node of network.nodes) if (node.business_id && !result.has(node.business_id)) result.set(node.business_id, node)
  return result
}
export const locationName = (nodes: Map<string, LocationNode>, id: string) => nodes.get(id)?.name ?? id
export const locationCity = (nodes: Map<string, LocationNode>, id: string) => nodes.get(id)?.city ?? id

export function nodeKind(value: string) {
  if (/supplier|vendor/i.test(value)) return 'supplier'
  if (/warehouse|depot/i.test(value)) return 'warehouse'
  if (/hub|distribut/i.test(value)) return 'hub'
  return 'manufacturer'
}

export const isDisrupted = (status: string) => /blocked|stuck|disrupt|delay|stranded|interrupted|closed|failed|affected|cancelled/i.test(status)
export const remainingRoute = (shipment: Shipment) => shipment.route_node_ids.slice(Math.max(0, shipment.route_node_ids.indexOf(shipment.current_node_id)))
export const usablePlan = (plan: RecoveryPlan) => ['optimal', 'feasible', 'optimal_inaccurate'].includes(plan.solver_status.trim().toLowerCase())
export const availableForTransfer = (lot: Inventory) => lot.exportable_kg ?? lot.available_kg

export function canSupplyMaterial(required: string, offered: string, catalog: Material[]) {
  return required === offered || Boolean(catalog.find((material) => material.id === required)?.compatible_material_ids.includes(offered))
}

export function recordText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.reason === 'string') return record.reason
    if (typeof record.message === 'string') return record.message
    return Object.entries(record).map(([key, entry]) => `${title(key)}: ${typeof entry === 'object' ? JSON.stringify(entry) : String(entry)}`).join(' · ')
  }
  return String(value)
}
