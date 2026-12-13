from dataclasses import dataclass
from itertools import islice, pairwise

import networkx as nx

from ..repositories import SupplyData


@dataclass(frozen=True)
class Path:
    node_ids: tuple[str, ...]
    edge_ids: tuple[str, ...]
    travel_hours: int
    distance_km: int
    cost_paise_per_kg: int
    capacity_kg: int | None


class TransportNetwork:
    def __init__(self, data: SupplyData):
        self.edges = data.edges
        self.graph = nx.DiGraph()
        self.graph.add_nodes_from(data.nodes)
        self.graph.add_edges_from(
            (edge.source_id, edge.target_id, {"id": edge.id, "hours": edge.travel_hours})
            for edge in data.edges.values()
        )

    def operating_graph(self, blocked_edges=frozenset(), blocked_nodes=frozenset(), min_kg: int = 0):
        def usable_edge(source, target):
            edge = self.edges[self.graph[source][target]["id"]]
            return edge.operational and edge.id not in blocked_edges and edge.capacity_kg >= min_kg

        return nx.subgraph_view(
            self.graph, filter_node=lambda node: node not in blocked_nodes, filter_edge=usable_edge
        )

    def describe(self, graph, node_ids) -> Path | None:
        if not node_ids or any(node not in graph for node in node_ids):
            return None
        pairs = list(pairwise(node_ids))
        if any(not graph.has_edge(*pair) for pair in pairs):
            return None
        edges = [self.edges[graph[source][target]["id"]] for source, target in pairs]
        return Path(
            tuple(node_ids),
            tuple(edge.id for edge in edges),
            sum(edge.travel_hours for edge in edges),
            sum(edge.distance_km for edge in edges),
            sum(edge.cost_paise_per_kg for edge in edges),
            min((edge.capacity_kg for edge in edges), default=None),
        )

    def alternatives(
        self, source: str, target: str, *, blocked_edges=frozenset(), blocked_nodes=frozenset(),
        min_kg: int = 1, limit: int = 3,
    ) -> list[Path]:
        graph = self.operating_graph(blocked_edges, blocked_nodes, min_kg)
        if source not in graph or target not in graph:
            return []
        try:
            return [
                self.describe(graph, node_ids)
                for node_ids in islice(nx.shortest_simple_paths(graph, source, target, weight="hours"), limit)
            ]
        except nx.NetworkXNoPath:
            return []

    def reachable(self, source: str, blocked_edges=frozenset(), blocked_nodes=frozenset()) -> list[str]:
        graph = self.operating_graph(blocked_edges, blocked_nodes, min_kg=1)
        return sorted(nx.descendants(graph, source)) if source in graph else []


def downstream_businesses(data: SupplyData, risks: set[tuple[str, str | None]]) -> set[str]:
    graph = nx.DiGraph()
    graph.add_edges_from(
        ((edge.provider_node_id, edge.material_id), (edge.consumer_node_id, edge.material_id))
        for edge in data.dependencies.values()
    )
    downstream = set()
    for node_id, material_id in sorted(risks, key=lambda item: (item[0], item[1] or "")):
        roots = [(node_id, material_id)] if material_id else [vertex for vertex in graph if vertex[0] == node_id]
        for root in roots:
            if root in graph:
                downstream.update(nx.descendants(graph, root))
    return {
        data.nodes[node_id].business_id
        for node_id, _material_id in downstream
        if data.nodes[node_id].kind == "factory"
    }
