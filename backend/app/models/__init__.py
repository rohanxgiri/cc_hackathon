from sqlalchemy import (
    JSON, BigInteger, Boolean, CheckConstraint, Float, ForeignKey, Index, Integer,
    String, UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Location(Base):
    __tablename__ = "locations"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    city: Mapped[str] = mapped_column(String(80))
    state: Mapped[str] = mapped_column(String(80), index=True)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)


class Business(Base):
    __tablename__ = "businesses"
    __table_args__ = (CheckConstraint("self_funding_paise >= 0 AND payout_cap_paise >= 0"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(32))
    location_id: Mapped[str] = mapped_column(ForeignKey("locations.id"), index=True)
    fund_member: Mapped[bool] = mapped_column(Boolean)
    self_funding_paise: Mapped[int] = mapped_column(BigInteger)
    payout_cap_paise: Mapped[int] = mapped_column(BigInteger)


class Material(Base):
    __tablename__ = "materials"
    __table_args__ = (UniqueConstraint("family", "grade"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    family: Mapped[str] = mapped_column(String(48))
    grade: Mapped[str] = mapped_column(String(48))


class MaterialCompatibility(Base):
    __tablename__ = "material_compatibility"
    __table_args__ = (CheckConstraint("required_id <> offered_id"),)
    required_id: Mapped[str] = mapped_column(ForeignKey("materials.id"), primary_key=True)
    offered_id: Mapped[str] = mapped_column(ForeignKey("materials.id"), primary_key=True, index=True)


class NetworkNode(Base):
    __tablename__ = "network_nodes"
    __table_args__ = (CheckConstraint("kind IN ('supplier','warehouse','factory','hub')"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(32))
    location_id: Mapped[str] = mapped_column(ForeignKey("locations.id"), index=True)
    business_id: Mapped[str] = mapped_column(ForeignKey("businesses.id"), index=True)


class NetworkEdge(Base):
    __tablename__ = "network_edges"
    __table_args__ = (
        UniqueConstraint("source_id", "target_id"),
        CheckConstraint("source_id <> target_id AND distance_km > 0 AND travel_hours > 0"),
        CheckConstraint("cost_paise_per_kg >= 0 AND capacity_kg >= 0"),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"))
    target_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), index=True)
    distance_km: Mapped[int] = mapped_column(Integer)
    travel_hours: Mapped[int] = mapped_column(Integer)
    cost_paise_per_kg: Mapped[int] = mapped_column(Integer)
    capacity_kg: Mapped[int] = mapped_column(Integer)
    operational: Mapped[bool] = mapped_column(Boolean, default=True)


class Warehouse(Base):
    __tablename__ = "warehouses"
    __table_args__ = (CheckConstraint("storage_capacity_kg > 0"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), unique=True)
    storage_capacity_kg: Mapped[int] = mapped_column(Integer)


class Supplier(Base):
    __tablename__ = "suppliers"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), unique=True)
    participates: Mapped[bool] = mapped_column(Boolean)


class SupplyDependency(Base):
    __tablename__ = "supply_dependencies"
    __table_args__ = (
        UniqueConstraint("provider_node_id", "consumer_node_id", "material_id", "kind"),
        CheckConstraint("provider_node_id <> consumer_node_id"),
        CheckConstraint("kind IN ('supplies','distributes','depends_on')"),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    provider_node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"))
    consumer_node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), index=True)
    material_id: Mapped[str] = mapped_column(ForeignKey("materials.id"), index=True)
    kind: Mapped[str] = mapped_column(String(32))


class ProductionDemand(Base):
    __tablename__ = "production_demands"
    __table_args__ = (
        UniqueConstraint("node_id", "material_id"),
        CheckConstraint("daily_consumption_kg > 0 AND downtime_paise_per_day >= 0"),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"))
    material_id: Mapped[str] = mapped_column(ForeignKey("materials.id"), index=True)
    daily_consumption_kg: Mapped[int] = mapped_column(Integer)
    downtime_paise_per_day: Mapped[int] = mapped_column(BigInteger)


class Inventory(Base):
    __tablename__ = "inventory"
    __table_args__ = (
        CheckConstraint("on_hand_kg >= reserved_kg AND reserved_kg >= 0"),
        CheckConstraint("protected_kg >= 0 AND procurement_paise_per_kg >= 0"),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), index=True)
    material_id: Mapped[str] = mapped_column(ForeignKey("materials.id"), index=True)
    on_hand_kg: Mapped[int] = mapped_column(Integer)
    reserved_kg: Mapped[int] = mapped_column(Integer)
    protected_kg: Mapped[int] = mapped_column(Integer)
    procurement_paise_per_kg: Mapped[int] = mapped_column(Integer)
    participates: Mapped[bool] = mapped_column(Boolean)


class Shipment(Base):
    __tablename__ = "shipments"
    __table_args__ = (
        CheckConstraint("quantity_kg > 0 AND departure_hour >= 0"),
        CheckConstraint("status IN ('planned','in_transit')"),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    origin_node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), index=True)
    current_node_id: Mapped[str] = mapped_column(ForeignKey("network_nodes.id"), index=True)
    demand_id: Mapped[str] = mapped_column(ForeignKey("production_demands.id"), index=True)
    material_id: Mapped[str] = mapped_column(ForeignKey("materials.id"), index=True)
    quantity_kg: Mapped[int] = mapped_column(Integer)
    departure_hour: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16))
    route_node_ids: Mapped[list] = mapped_column(JSON)


class DisruptionScenario(Base):
    __tablename__ = "disruption_scenarios"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(32))
    description: Mapped[str] = mapped_column(String(400))
    parameters: Mapped[dict] = mapped_column(JSON)


class SimulationRun(Base):
    __tablename__ = "simulation_runs"
    __table_args__ = (CheckConstraint("horizon_days BETWEEN 1 AND 30"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    scenario_id: Mapped[str | None] = mapped_column(ForeignKey("disruption_scenarios.id"), index=True)
    horizon_days: Mapped[int] = mapped_column(Integer)
    disruption: Mapped[dict] = mapped_column(JSON)
    result: Mapped[dict] = mapped_column(JSON)
    optimization: Mapped[dict | None] = mapped_column(JSON(none_as_null=True), nullable=True)


class BusinessImpact(Base):
    __tablename__ = "business_impacts"
    __table_args__ = (UniqueConstraint("run_id", "demand_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("simulation_runs.id", ondelete="CASCADE"))
    demand_id: Mapped[str] = mapped_column(ForeignKey("production_demands.id"), index=True)
    original_loss_paise: Mapped[int] = mapped_column(BigInteger)
    details: Mapped[dict] = mapped_column(JSON)


class RecoveryPlan(Base):
    __tablename__ = "recovery_plans"
    __table_args__ = (UniqueConstraint("run_id", "demand_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[str] = mapped_column(ForeignKey("simulation_runs.id", ondelete="CASCADE"))
    demand_id: Mapped[str] = mapped_column(ForeignKey("production_demands.id"), index=True)
    strategy: Mapped[str] = mapped_column(String(40))
    remaining_loss_paise: Mapped[int] = mapped_column(BigInteger)
    recovery_cost_paise: Mapped[int] = mapped_column(BigInteger)
    details: Mapped[dict] = mapped_column(JSON)


class InventoryAllocation(Base):
    __tablename__ = "inventory_allocations"
    __table_args__ = (
        UniqueConstraint("plan_id", "inventory_id"),
        CheckConstraint("quantity_kg > 0"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("recovery_plans.id", ondelete="CASCADE"))
    inventory_id: Mapped[str] = mapped_column(ForeignKey("inventory.id"), index=True)
    quantity_kg: Mapped[int] = mapped_column(Integer)


class TransportationAllocation(Base):
    __tablename__ = "transportation_allocations"
    __table_args__ = (
        UniqueConstraint("plan_id", "edge_id"),
        CheckConstraint("quantity_kg > 0"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("recovery_plans.id", ondelete="CASCADE"))
    edge_id: Mapped[str] = mapped_column(ForeignKey("network_edges.id"), index=True)
    quantity_kg: Mapped[int] = mapped_column(Integer)


class FundContribution(Base):
    __tablename__ = "fund_contributions"
    __table_args__ = (CheckConstraint("amount_paise > 0"),)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    business_id: Mapped[str] = mapped_column(ForeignKey("businesses.id"), index=True)
    amount_paise: Mapped[int] = mapped_column(BigInteger)


class FundAllocation(Base):
    __tablename__ = "fund_allocations"
    __table_args__ = (
        CheckConstraint("amount_paise > 0"),
        Index("ix_fund_allocations_business", "business_id"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("recovery_plans.id", ondelete="CASCADE"), unique=True)
    business_id: Mapped[str] = mapped_column(ForeignKey("businesses.id"))
    amount_paise: Mapped[int] = mapped_column(BigInteger)
