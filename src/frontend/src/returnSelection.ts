import type { ReturnLine, ReturnPick } from "./returnTypes";

export function selectRemaining(lines: ReturnLine[], sales: boolean): Record<number, ReturnPick> {
  const reserved = new Map<number | null, number>();
  return Object.fromEntries(
    lines.map((l) => {
      // Lots of one product can share the same pool of whole packs at the counter.
      const used = reserved.get(l.medicine_id) ?? 0;
      const counter = sales
        ? 0
        : Math.min(l.counter, Math.max(0, l.counter_stock - used), Math.max(0, l.remaining - l.warehouse));
      reserved.set(l.medicine_id, used + counter);
      return [
        l.id,
        {
          quantity: sales ? l.remaining : Math.min(l.remaining, l.warehouse + counter),
          counter_quantity: counter,
          expires: "",
        },
      ];
    }),
  );
}

export function selectedLines(lines: ReturnLine[], picks: Record<number, ReturnPick>) {
  return lines
    .filter((l) => picks[l.id]?.quantity > 0)
    .map((l) => ({
      line_id: l.id,
      quantity: picks[l.id].quantity,
      counter_quantity: picks[l.id].counter_quantity,
      expires: picks[l.id].expires || null,
    }));
}
