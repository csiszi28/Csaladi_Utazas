"use client";

import { ArrowRight, Check, CheckCircle2, ReceiptText } from "lucide-react";
import type { CostSettlementStatus, SettlementTransfer } from "@csaladi-utazas/shared";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Monogram } from "@/components/monogram";

export function huf(value: number) {
  return `${value.toLocaleString("hu-HU")} Ft`;
}

export function transferKey(fromId: string, toId: string, costId?: string) {
  return costId ? `${costId}:${fromId}->${toId}` : `${fromId}->${toId}`;
}

interface PayHandlers {
  amounts: Record<string, string>;
  pending: boolean;
  onAmountChange: (key: string, value: string) => void;
  onPay: (fromId: string, toId: string, maxAmount: number, costId?: string) => void;
}

function PayControl({
  fromId,
  toId,
  maxAmount,
  costId,
  amounts,
  pending,
  onAmountChange,
  onPay,
}: PayHandlers & { fromId: string; toId: string; maxAmount: number; costId?: string }) {
  const key = transferKey(fromId, toId, costId);
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Input
        type="text"
        inputMode="numeric"
        aria-label="Részösszeg"
        placeholder={huf(maxAmount)}
        value={amounts[key] ?? ""}
        onChange={(e) => onAmountChange(key, e.target.value)}
        className="h-8 min-w-0 flex-1 rounded-md text-xs tabular-nums"
      />
      <Button
        type="button"
        size="sm"
        className="h-8 shrink-0 gap-1 rounded-md px-3 text-xs"
        disabled={pending}
        onClick={() => onPay(fromId, toId, maxAmount, costId)}
      >
        <Check className="h-3.5 w-3.5" />
        Kifizetve
      </Button>
    </div>
  );
}

/** Fennmaradó átutalások tartozónként egy kártyán, kedvezményezettenként külön sorral. */
export function SettlementTransferGroups({
  transfers,
  costStatuses,
  ...pay
}: PayHandlers & {
  transfers: SettlementTransfer[];
  costStatuses: CostSettlementStatus[];
}) {
  const groups = new Map<string, SettlementTransfer[]>();
  for (const t of transfers) groups.set(t.fromId, [...(groups.get(t.fromId) ?? []), t]);

  /** A tartozó nyitott tételei ennél a fizetőnél */
  const costTitles = (fromId: string, toId: string) =>
    costStatuses
      .filter(
        (c) => c.payerId === toId && c.debtors.some((d) => d.id === fromId && d.paidHuf < d.amountHuf)
      )
      .map((c) => c.title);

  return (
    <ul className="grid items-start gap-3 lg:grid-cols-2">
      {[...groups.entries()].map(([fromId, rows]) => (
        <li key={fromId} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Monogram name={rows[0]!.fromName} memberId={fromId} className="h-9 w-9" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{rows[0]!.fromName}</p>
                <p className="text-[11px] text-muted-foreground">{rows.length} átutalás</p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-base font-bold tabular-nums">
                {huf(rows.reduce((sum, t) => sum + t.amountHuf, 0))}
              </p>
              <p className="text-[11px] text-muted-foreground">összesen</p>
            </div>
          </div>
          <ul className="divide-y">
            {rows.map((t) => {
              const titles = costTitles(t.fromId, t.toId);
              return (
                <li key={t.toId} className="space-y-2.5 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                      <Monogram name={t.toName} memberId={t.toId} className="h-7 w-7" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{t.toName}</p>
                        {titles.length > 0 ? (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {titles.join(", ")}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">
                      {huf(t.amountHuf)}
                    </p>
                  </div>
                  <PayControl
                    {...pay}
                    fromId={t.fromId}
                    toId={t.toId}
                    maxAmount={t.amountHuf}
                  />
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}

const COST_BADGE = {
  settled: {
    label: "Kifizetve",
    className: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
    tone: "success",
  },
  partial: {
    label: "Részben",
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    tone: "warning",
  },
  open: { label: "Nyitott", className: "bg-destructive/10 text-destructive", tone: "danger" },
} as const;

/** Költségenként egy kártya: fejléc, haladás, tartozók rácsban. */
export function SettlementCostCards({
  costs,
  ...pay
}: PayHandlers & { costs: CostSettlementStatus[] }) {
  return (
    <ul className="space-y-4">
      {costs.map((cost) => {
        const badge = COST_BADGE[cost.status];
        const open = cost.debtors.filter((d) => d.paidHuf < d.amountHuf);
        const done = cost.debtors.filter((d) => d.paidHuf >= d.amountHuf);
        const percent = cost.owedHuf > 0 ? Math.floor((cost.paidHuf / cost.owedHuf) * 100) : 100;
        return (
          <li key={cost.costId} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
            <div className="space-y-3 border-b bg-muted/30 px-4 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <ReceiptText className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-base font-semibold">{cost.title}</p>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                          badge.className
                        )}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Monogram name={cost.payerName} memberId={cost.payerId} className="h-4 w-4 text-[8px]" />
                      Fizette: <span className="font-medium text-foreground">{cost.payerName}</span>
                    </p>
                  </div>
                </div>
                <dl className="flex gap-6 sm:text-right">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Teljes összeg</dt>
                    <dd className="text-base font-bold tabular-nums">{huf(cost.totalHuf)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Még hátra</dt>
                    <dd
                      className={cn(
                        "text-base font-bold tabular-nums",
                        cost.status === "settled"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-amber-700 dark:text-amber-300"
                      )}
                    >
                      {huf(cost.owedHuf - cost.paidHuf)}
                    </dd>
                  </div>
                </dl>
              </div>
              {cost.owedHuf > 0 ? (
                <div className="space-y-1">
                  <ProgressBar value={percent} size="sm" tone={badge.tone} showValue={false} />
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {huf(cost.paidHuf)} / {huf(cost.owedHuf)} rendezve · {done.length} /{" "}
                    {cost.debtors.length} fő
                  </p>
                </div>
              ) : null}
            </div>

            {cost.debtors.length > 0 ? (
              <div className="space-y-3 p-3 sm:p-4">
                {open.length > 0 ? (
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {open.map((d) => (
                      <li key={d.id} className="space-y-2.5 rounded-xl border bg-muted/20 p-3">
                        <div className="flex items-center gap-2.5">
                          <Monogram name={d.name} memberId={d.id} className="h-8 w-8" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{d.name}</p>
                            <p className="truncate text-[11px] tabular-nums text-muted-foreground">
                              {d.paidHuf > 0
                                ? `${huf(d.paidHuf)} / ${huf(d.amountHuf)}`
                                : "Még nem fizetett"}
                            </p>
                          </div>
                          <p className="shrink-0 text-sm font-semibold tabular-nums">
                            {huf(d.amountHuf - d.paidHuf)}
                          </p>
                        </div>
                        <PayControl
                          {...pay}
                          fromId={d.id}
                          toId={cost.payerId}
                          maxAmount={d.amountHuf - d.paidHuf}
                          costId={cost.costId}
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
                {done.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {done.map((d) => (
                      <li
                        key={d.id}
                        className="flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 py-1 pr-3 pl-1 text-xs"
                      >
                        <Monogram name={d.name} memberId={d.id} className="h-6 w-6 text-[10px]" />
                        <span className="font-medium">{d.name}</span>
                        <span className="tabular-nums text-muted-foreground">{huf(d.amountHuf)}</span>
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400"
                          aria-label="kifizetve"
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
