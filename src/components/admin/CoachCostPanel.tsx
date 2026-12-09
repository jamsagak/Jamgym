import { CircleDollarSign } from "lucide-react";
import type { CoachCostReport } from "@/server/coach/usageEvents";

/** Small amounts (per message) need more decimals than totals. */
function usd(amount: number): string {
  const digits = amount > 0 && amount < 0.1 ? 4 : 2;
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-zinc-900/60 p-3">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
      {hint && <p className="text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

/** "Coste del coach" (admins): estimated Claude API spend of the last days, per member and per model. */
export function CoachCostPanel({ report, models }: { report: CoachCostReport; models: { fast: string; smart: string } }) {
  const memberHint = `${report.activeMembers} ${report.activeMembers === 1 ? "persona activa" : "personas activas"}${
    report.membersExcludeAdmins ? ", sin contar administradores" : ""
  }`;
  return (
    <section>
      <h2 className="section-title">
        <CircleDollarSign className="size-4 text-emerald-300" /> Coste del coach
      </h2>
      <div className="card flex flex-col gap-4">
        <p className="text-sm text-zinc-400">
          Últimos {report.days} días. Importes estimados a partir de los tokens que devuelve la API y los precios de
          Anthropic del {report.pricesAsOf}; la factura real puede variar.
        </p>

        {report.turns === 0 ? (
          <p className="text-sm text-zinc-500">Todavía no hay mensajes con el coach en este periodo.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Total estimado" value={usd(report.totalUsd)} />
              <Stat label="Mensajes" value={String(report.turns)} />
              <Stat label="Por mensaje (estimado)" value={usd(report.avgPerTurnUsd)} />
              <Stat label="Por miembro al mes (estimado)" value={usd(report.monthlyPerMemberUsd)} hint={memberHint} />
            </div>

            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">Modelo que respondió</p>
              <div className="flex h-2 overflow-hidden rounded-full bg-zinc-800" aria-hidden>
                <div className="bg-sky-400" style={{ width: `${report.fastPct}%` }} />
                <div className="bg-amber-400" style={{ width: `${report.smartPct}%` }} />
              </div>
              <p className="text-xs text-zinc-400">
                <span className="text-sky-300">Rápido ({models.fast}): {report.fastPct} %</span> ·{" "}
                <span className="text-amber-300">Avanzado ({models.smart}): {report.smartPct} %</span>
                {report.escalations > 0 &&
                  ` · ${report.escalations} ${report.escalations === 1 ? "mensaje reintentado" : "mensajes reintentados"} con el avanzado`}
              </p>
            </div>

            {report.byModel.length > 0 && (
              <ul className="flex flex-col gap-1 text-sm">
                {report.byModel.map((m) => (
                  <li key={m.model} className="flex justify-between gap-2">
                    <span className="truncate text-zinc-300">{m.model}</span>
                    <span className="shrink-0 text-zinc-400">
                      {m.attempts} {m.attempts === 1 ? "respuesta" : "respuestas"} · {usd(m.costUsd)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">Por persona</p>
              <ul className="flex flex-col divide-y divide-zinc-800">
                {report.perUser.map((u) => (
                  <li key={u.userId} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm">
                        {u.name || u.email || "Sin nombre"}
                        {u.isAdmin && <span className="ml-1 text-xs text-zinc-500">(admin)</span>}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {u.turns} {u.turns === 1 ? "mensaje" : "mensajes"}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm text-zinc-300">{usd(u.costUsd)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
