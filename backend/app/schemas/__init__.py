from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Identifier = Annotated[str, Field(min_length=1, max_length=64)]
HorizonDays = Annotated[int, Field(ge=1, le=30)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Flood(Input):
    type: Literal["flood"]
    edge_ids: list[Identifier] = Field(min_length=1, max_length=100)


class Breakdown(Input):
    type: Literal["vehicle_breakdown"]
    shipment_id: Identifier
    delay_hours: int = Field(gt=0, le=720)


class Closure(Input):
    type: Literal["warehouse_closure"]
    node_id: Identifier


class SupplierFailure(Input):
    type: Literal["supplier_failure"]
    supplier_id: Identifier


class NoDisruption(Input):
    type: Literal["none"]


Disruption = Annotated[Flood | Breakdown | Closure | SupplierFailure | NoDisruption, Field(discriminator="type")]


class SimulateRequest(Input):
    scenario_id: Identifier | None = None
    disruption: Disruption | None = None
    severity: float = Field(default=1, ge=0, le=1)
    additional_delay_days: Decimal = Field(default=Decimal("0"), ge=0, le=30, max_digits=8)
    horizon_days: HorizonDays = 7

    @model_validator(mode="after")
    def require_one_disruption(self):
        if (self.scenario_id is None) == (self.disruption is None):
            raise ValueError("Provide exactly one scenario_id or disruption.")
        return self


class OptimizeRequest(Input):
    simulation_id: Identifier
    available_fund_inr: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    allow_inventory_bridging: bool = True
    allow_rerouting: bool = True
    allow_shared_transport: bool = True


class FundStressRequest(Input):
    simulation_id: Identifier
    reserve_percentages: list[Annotated[int, Field(ge=0, le=100)]] = Field(
        default_factory=lambda: [0, 25, 50, 75, 100], min_length=1, max_length=10,
    )


class FundContributionRequest(Input):
    contribution_id: Identifier
    business_id: Identifier
    amount_inr: Decimal = Field(gt=0, max_digits=14, decimal_places=2)


class FundContribution(BaseModel):
    contribution_id: str
    business_id: str
    amount_inr: float


class Dashboard(BaseModel):
    total_businesses: int
    active_shipments: int
    affected_businesses: int
    disrupted_shipments: int
    available_inventory_kg: int
    emergency_inventory_kg: int
    estimated_loss_inr: float
    fund_balance_inr: float


class NetworkNode(BaseModel):
    id: str
    name: str
    type: str
    city: str
    state: str
    latitude: float
    longitude: float
    business_id: str


class Business(NetworkNode):
    material_id: str
    inventory_kg: int
    daily_consumption_kg: int
    downtime_cost_per_day_inr: float


class MaterialGrade(BaseModel):
    id: str
    name: str
    family: str
    grade: str
    compatible_material_ids: list[str]


class NetworkEdge(BaseModel):
    id: str
    source: str
    target: str
    distance_km: int
    travel_days: float
    travel_hours: int
    cost_inr: float
    cost_paise_per_kg: int
    capacity_kg: int
    status: str


class Network(BaseModel):
    nodes: list[NetworkNode]
    edges: list[NetworkEdge]
    supply_dependencies: list[dict]


class Shipment(BaseModel):
    id: str
    origin_id: str
    destination_id: str
    current_node_id: str
    material_id: str
    quantity_kg: int
    planned_eta_days: float
    current_eta_days: float
    current_eta_hours: int | None
    status: str
    route_node_ids: list[str]


class MarketRow(BaseModel):
    state: str
    material_id: str
    material_name: str
    grade: str
    horizon_days: int
    supply_kg: int
    available_inventory_kg: int
    demand_kg: int
    surplus_kg: int
    shortage_kg: int
    compatible_supply_used_kg: int


class InventoryRow(BaseModel):
    id: str
    business_id: str
    node_id: str
    state: str
    material_id: str
    on_hand_kg: int
    available_kg: int
    reserved_kg: int
    protected_kg: int
    exportable_kg: int
    unit_price_inr: float
    status: str


class Scenario(BaseModel):
    id: str
    name: str
    type: str
    description: str
    affected_edge_ids: list[str]
    affected_node_ids: list[str]
    default_delay_days: float
    parameters: dict


class BusinessImpact(BaseModel):
    business_id: str
    demand_id: str
    material_id: str
    opening_inventory_kg: int
    inventory_runway_days: float
    expected_eta_days: float
    expected_eta_hours: int | None
    shortage_kg: float
    downtime_days: float
    estimated_loss_inr: float
    estimated_loss_paise: int
    incremental_loss_inr: float


class ShipmentImpact(BaseModel):
    shipment_id: str
    original_eta_days: float
    disrupted_eta_days: float
    disrupted_eta_hours: int | None
    earliest_recovery_eta_hours: int | None
    current_node_id: str
    status: str
    reason: str


class Simulation(BaseModel):
    simulation_id: str
    horizon_days: int
    affected_business_ids: list[str]
    downstream_business_ids: list[str]
    affected_shipment_ids: list[str]
    blocked_edge_ids: list[str]
    blocked_node_ids: list[str]
    failed_supplier_node_ids: list[str]
    baseline_loss_inr: float
    disrupted_loss_inr: float
    disrupted_loss_paise: int
    business_impacts: list[BusinessImpact]
    shipment_impacts: list[ShipmentImpact]


class Allocation(BaseModel):
    demand_id: str
    business_id: str
    source_business_id: str
    inventory_id: str
    material_id: str
    required_material_id: str
    quantity_kg: int
    arrival_days: float
    route_node_ids: list[str]
    route_edge_ids: list[str]
    procurement_cost_inr: float
    transport_cost_inr: float
    funding_assistance_inr: float
    estimated_loss_avoided_inr: float


class RouteChange(BaseModel):
    demand_id: str
    shipment_id: str
    original_route_node_ids: list[str]
    alternative_route_node_ids: list[str]
    alternative_route_edge_ids: list[str]
    original_eta_days: float
    revised_eta_days: float
    additional_cost_inr: float
    funding_assistance_inr: float | None = None


class RecoveryMetrics(BaseModel):
    remaining_loss_inr: float
    recovery_cost_inr: float
    total_cost_inr: float
    net_loss_avoided_inr: float


class StrategyComparison(RecoveryMetrics):
    strategies: dict[str, str]


class RecoveryAction(BaseModel):
    demand_id: str
    business_id: str
    strategy: str
    remaining_loss_paise: int
    remaining_shortage_kg: float
    remaining_downtime_days: float
    recovery_cost_paise: int


class RecoveryActionResources(RecoveryAction):
    inventory_kg: dict[str, int]
    transportation_kg: dict[str, int]


class FundAllocation(RecoveryAction):
    amount_paise: int
    amount_inr: float


class RejectedOption(BaseModel):
    demand_id: str
    reason: str
    strategy: str | None = None
    resource_id: str | None = None
    option_count: int | None = None


class RecoveryPlan(RecoveryMetrics):
    simulation_id: str
    solver_status: str
    baseline_loss_inr: float
    original_expected_loss_inr: float
    fund_available_inr: float
    fund_used_inr: float
    businesses_recovered: int
    allocations: list[Allocation]
    route_changes: list[RouteChange]
    fund_allocations: list[FundAllocation]
    plans: list[RecoveryActionResources]
    rejected_options: list[RejectedOption]
    explanation: list[str]
    first_come_first_served: StrategyComparison


class Fund(BaseModel):
    total_contributions_inr: float
    available_balance_inr: float
    reserved_amount_inr: float
    total_allocated_inr: float
    allocations: list[FundAllocation]
    members: list[dict]


class FundStressResult(RecoveryMetrics):
    reserve_percent: int
    fund_available_inr: float
    fund_used_inr: float
    funding_gap_to_full_reserve_plan_inr: float
    solver_status: str


class ResetResult(BaseModel):
    status: Literal["ok"]
    deleted_simulations: int
