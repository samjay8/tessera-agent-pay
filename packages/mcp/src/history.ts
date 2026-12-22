import { appendFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export interface HistoryEntry {
  time: string;
  url: string;
  reason: string;
  outcome: "free" | "paid" | "refused" | "error";
  status?: number;
  stage?: string;
  reasons?: string[];
  amount?: string;
  payee?: string;
  route?: "auto" | "human";
  txHash?: string;
  message?: string;
}

export interface History {
  add(e: HistoryEntry): void;
  last(n: number): HistoryEntry[];
  /** Oldest first. */
  all(): HistoryEntry[];
}

/** Append-only JSON lines; `file` undefined keeps it in memory (tests). */
export function createHistory(file?: string): History {
  const mem: HistoryEntry[] = [];
  if (file) mkdirSync(dirname(file), { recursive: true });
  const load = () => file && existsSync(file)
    ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as HistoryEntry)
    : mem;
  return {
    all: load,
    add(e) {
      mem.push(e);
      if (file) appendFileSync(file, JSON.stringify(e) + "\n");
    },
    last(n) {
      return load().slice(-n).reverse();
    },
  };
}
