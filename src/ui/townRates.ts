import { STR } from '../strings';
import { CARGO } from '../sim/cargo';

/** Display names of the cargo, by id. */
const CARGO_NAMES = new Map(CARGO.map((c) => [c.id, c.name]));

/** What the town panel calls an id in its makes and uses lists, or null for one it skips. */
export function rateLabel(id: string): string | null {
  if (id === 'power') return STR.town.power;
  const name = CARGO_NAMES.get(id);
  return name === undefined ? null : name.toLowerCase();
}

/**
 * A town's weekly production or consumption as the town panel lists it: largest first, in whole
 * units, leaving out anything under half a unit and any id that is neither power nor a cargo.
 * `-` when nothing is left.
 */
export function formatRates(rec: Record<string, number>): string {
  const parts = Object.entries(rec)
    .filter(([, v]) => v >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .flatMap(([k, v]) => {
      const label = rateLabel(k);
      return label === null ? [] : [`${Math.round(v)} ${label}`];
    });
  return parts.length ? parts.join(', ') : '-';
}

/** One good in a town's balance: what the town makes and uses of it in a week, and what is left. */
export interface BalanceRow {
  id: string;
  made: number;
  used: number;
  net: number;
}

/**
 * What a town makes against what it uses, a row per good: the largest deficit first, then ties by
 * id. Leaves out any id `rateLabel` skips and any good under half a unit on both sides.
 */
export function townBalance(
  made: Record<string, number>,
  used: Record<string, number>,
): BalanceRow[] {
  const ids = new Set([...Object.keys(made), ...Object.keys(used)]);
  const rows: BalanceRow[] = [];
  for (const id of ids) {
    const m = made[id] ?? 0;
    const u = used[id] ?? 0;
    if (rateLabel(id) === null || (m < 0.5 && u < 0.5)) continue;
    rows.push({ id, made: m, used: u, net: m - u });
  }
  return rows.sort((a, b) => a.net - b.net || (a.id < b.id ? -1 : 1));
}

/** A balance row as the panels print it: whole units, the net signed and toned red or green. */
export function balanceCells(r: BalanceRow): {
  label: string;
  made: string;
  used: string;
  net: string;
  tone: '' | 'red' | 'green';
} {
  const made = Math.round(r.made);
  const used = Math.round(r.used);
  const net = made - used;
  return {
    label: rateLabel(r.id) ?? r.id,
    made: String(made),
    used: String(used),
    net: net > 0 ? `+${net}` : String(net),
    tone: net < 0 ? 'red' : net > 0 ? 'green' : '',
  };
}
