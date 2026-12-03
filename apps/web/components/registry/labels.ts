import type { StructureNode } from '@s3c/contracts';

/** Lista plana da árvore para selects: "Bloco A › Andar 3". */
export function flattenStructures(nodes: StructureNode[], prefix = ''): Array<{ id: string; label: string; depth: number }> {
  return nodes.flatMap((n) => {
    const label = prefix ? `${prefix} › ${n.name}` : n.name;
    return [{ id: n.id, label, depth: prefix.split(' › ').filter(Boolean).length + 1 }, ...flattenStructures(n.children, label)];
  });
}
