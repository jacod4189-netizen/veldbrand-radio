"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Program = {
  id: string;
  title: string;
  description: string | null;
  tag: string | null;
  host_id: string | null;
  days: number[];
  start_time: string;
  end_time: string;
  active: boolean | null;
};

type Row = {
  key: string;
  srcId: string | null;
  title: string;
  start: string;
  description: string | null;
  tag: string | null;
  host_id: string | null;
  active: boolean;
};

const DAE = [
  { n: 1, k: "Ma", naam: "Maandag" },
  { n: 2, k: "Di", naam: "Dinsdag" },
  { n: 3, k: "Wo", naam: "Woensdag" },
  { n: 4, k: "Do", naam: "Donderdag" },
  { n: 5, k: "Vr", naam: "Vrydag" },
  { n: 6, k: "Sa", naam: "Saterdag" },
  { n: 7, k: "So", naam: "Sondag" },
];

const FIELDS =
  "id, title, description, tag, host_id, days, start_time, end_time, active";

const short = (t: string) => t.slice(0, 5);

let teller = 0;
const nuweSleutel = () => `r${++teller}`;

const sortRows = (rows: Row[]) =>
  [...rows].sort((a, b) => a.start.localeCompare(b.start));

function bou(programs: Program[]): Record<number, Row[]> {
  const out: Record<number, Row[]> = {};
  for (const d of DAE) {
    out[d.n] = programs
      .filter((p) => p.days.includes(d.n))
      .sort((a, b) => short(a.start_time).localeCompare(short(b.start_time)))
      .map((p) => ({
        key: nuweSleutel(),
        srcId: p.id,
        title: p.title,
        start: short(p.start_time),
        description: p.description,
        tag: p.tag,
        host_id: p.host_id,
        active: p.active !== false,
      }));
  }
  return out;
}

export default function ProgramsManager({
  programs,
}: {
  programs: Program[];
}) {
  const router = useRouter();
  const [dag, setDag] = useState(1);
  const [rows, setRows] = useState<Record<number, Row[]>>(() =>
    bou(programs)
  );
  const [dirty, setDirty] = useState<Record<number, boolean>>({});
  const [besig, setBesig] = useState(false);
  const [fout, setFout] = useState("");
  const [sukses, setSukses] = useState("");

  const huidig = rows[dag] ?? [];
  const dagNaam = DAE[dag - 1].naam;

  function wysig(day: number, fn: (r: Row[]) => Row[]) {
    setRows((p) => ({ ...p, [day]: fn(p[day] ?? []) }));
    setDirty((p) => ({ ...p, [day]: true }));
    setSukses("");
    setFout("");
  }

  function setVeld(key: string, patch: Partial<Row>) {
    wysig(dag, (r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  }

  function sorteer() {
    setRows((p) => ({ ...p, [dag]: sortRows(p[dag] ?? []) }));
  }

  function voegRyBy() {
    const gesorteer = sortRows(huidig);
    let start = "06:00";
    if (gesorteer.length > 0) {
      const h = parseInt(gesorteer[gesorteer.length - 1].start.slice(0, 2), 10);
      start = `${String(Math.min(h + 1, 23)).padStart(2, "0")}:00`;
    }
    wysig(dag, (r) => [
      ...sortRows(r),
      {
        key: nuweSleutel(),
        srcId: null,
        title: "",
        start,
        description: null,
        tag: null,
        host_id: null,
        active: true,
      },
    ]);
  }

  function verwyderRy(key: string) {
    wysig(dag, (r) => r.filter((x) => x.key !== key));
  }

  function kopieer(na: number[]) {
    if (na.length === 0) return;
    const name = na.map((n) => DAE[n - 1].naam).join(", ");
    const seker = window.confirm(
      `Vervang die rooster van ${name} met dié van ${dagNaam}? Jy moet daarna nog op elke dag "Stoor" druk.`
    );
    if (!seker) return;

    const bron = sortRows(huidig);
    setRows((p) => {
      const c = { ...p };
      for (const n of na) {
        c[n] = bron.map((r) => ({ ...r, key: nuweSleutel(), srcId: null }));
      }
      return c;
    });
    setDirty((p) => {
      const c = { ...p };
      for (const n of na) c[n] = true;
      return c;
    });
    setSukses("");
    setFout("");
  }

  async function stoor() {
    setFout("");
    setSukses("");
    const day = dag;
    const lys = sortRows(rows[day] ?? []);

    for (const r of lys) {
      if (!r.title.trim() || !r.start) {
        setFout("Elke ry moet 'n tyd en 'n naam hê.");
        return;
      }
    }
    for (let i = 1; i < lys.length; i++) {
      if (lys[i].start === lys[i - 1].start) {
        setFout(
          `Twee programme begin om ${lys[i].start}. Verander een van die tye.`
        );
        return;
      }
    }

    setBesig(true);
    const supabase = createClient();

    try {
      const { data: vars, error: e0 } = await supabase
        .from("programs")
        .select(FIELDS);
      if (e0 || !vars) throw e0 ?? new Error("laai");

      const alle = vars as Program[];
      const kaart = new Map(alle.map((p) => [p.id, p]));
      const nuweDae = new Map<string, number[]>(
        alle.map((p) => [p.id, [...p.days]])
      );
      const gebruik = new Set<string>();
      const nuut: Record<string, unknown>[] = [];
      const opdaterings: { id: string; data: Record<string, unknown> }[] = [];

      const verwyderDag = (id: string) =>
        nuweDae.set(
          id,
          (nuweDae.get(id) ?? []).filter((d) => d !== day)
        );

      lys.forEach((r, i) => {
        const einde = i < lys.length - 1 ? lys[i + 1].start : "23:59";
        const titel = r.title.trim();
        const bron = r.srcId ? kaart.get(r.srcId) : undefined;

        if (bron && bron.days.includes(day) && !gebruik.has(bron.id)) {
          gebruik.add(bron.id);
          const gelyk =
            bron.title === titel &&
            short(bron.start_time) === r.start &&
            short(bron.end_time) === einde &&
            (bron.active !== false) === r.active;
          if (gelyk) return;

          if (bron.days.length === 1) {
            opdaterings.push({
              id: bron.id,
              data: {
                title: titel,
                start_time: r.start,
                end_time: einde,
                active: r.active,
              },
            });
            return;
          }

          // Program speel op meer dae: neem hierdie dag daarvan af en maak 'n nuwe een
          verwyderDag(bron.id);
          nuut.push({
            title: titel,
            description: bron.description,
            tag: bron.tag,
            host_id: bron.host_id,
            days: [day],
            start_time: r.start,
            end_time: einde,
            active: r.active,
          });
          return;
        }

        nuut.push({
          title: titel,
          description: r.description,
          tag: r.tag,
          host_id: r.host_id,
          days: [day],
          start_time: r.start,
          end_time: einde,
          active: r.active,
        });
      });

      // Programme wat uit die tabel verwyder is
      for (const p of alle) {
        if (p.days.includes(day) && !gebruik.has(p.id)) verwyderDag(p.id);
      }

      // Eers invoeg, dan opdateer, laaste verwyder (veiliger as iets skeefloop)
      if (nuut.length > 0) {
        const { error } = await supabase.from("programs").insert(nuut);
        if (error) throw error;
      }
      for (const o of opdaterings) {
        const { error } = await supabase
          .from("programs")
          .update(o.data)
          .eq("id", o.id);
        if (error) throw error;
      }
      for (const [id, nd] of nuweDae) {
        const orig = kaart.get(id)?.days ?? [];
        if (nd.length === orig.length) continue;
        if (nd.length === 0) {
          const { error } = await supabase
            .from("programs")
            .delete()
            .eq("id", id);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from("programs")
            .update({ days: nd })
            .eq("id", id);
          if (error) throw error;
        }
      }

      const { data: vers } = await supabase.from("programs").select(FIELDS);
      const b = bou((vers ?? []) as Program[]);
      setRows((p) => {
        const c = { ...b };
        for (const d of DAE) {
          if (d.n !== day && dirty[d.n]) c[d.n] = p[d.n];
        }
        return c;
      });
      setDirty((p) => ({ ...p, [day]: false }));
      setSukses(`${DAE[day - 1].naam} se rooster is gestoor.`);
      router.refresh();
    } catch {
      setFout("Kon nie stoor nie. Probeer asseblief weer.");
    } finally {
      setBesig(false);
    }
  }

  const sorted = sortRows(huidig);
  const eindVan = (r: Row) => {
    const i = sorted.findIndex((x) => x.key === r.key);
    return i >= 0 && i < sorted.length - 1 ? sorted[i + 1].start : "23:59";
  };

  const kopieerDoele = DAE.filter((d) => d.n !== dag);
  const weeksdae = [1, 2, 3, 4, 5].filter((n) => n !== dag);

  const inputClass =
    "w-full rounded-lg border border-white/10 bg-veld-black px-3 py-2 text-sm text-veld-cream [color-scheme:dark] focus:border-veld-amber/50";

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Dae van die week"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {DAE.map((d) => {
          const on = d.n === dag;
          return (
            <button
              key={d.n}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setDag(d.n);
                setFout("");
                setSukses("");
              }}
              className={`relative h-11 min-w-[3.25rem] shrink-0 rounded-full px-4 text-sm font-semibold transition-colors ${
                on
                  ? "bg-veld-glow text-veld-black"
                  : "border border-white/10 bg-white/5 text-veld-muted hover:text-veld-cream"
              }`}
            >
              {d.k}
              {dirty[d.n] && (
                <span
                  aria-label="Onbewaarde veranderinge"
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-veld-amber2 ring-2 ring-veld-black"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/8 bg-veld-charcoal2 shadow-card">
        <div className="flex items-center justify-between border-b border-white/8 px-4 py-3">
          <h2 className="font-display text-xl font-bold text-veld-cream">
            {dagNaam}
          </h2>
          <span className="text-xs text-veld-muted">
            {huidig.length} {huidig.length === 1 ? "program" : "programme"}
          </span>
        </div>

        <div className="grid grid-cols-[6rem_1fr] gap-2 border-b border-white/8 px-3 py-2 text-xs font-medium uppercase tracking-wide text-veld-muted sm:px-4">
          <span>Tyd</span>
          <span>Program</span>
        </div>

        {huidig.length === 0 ? (
          <p className="px-4 py-6 text-sm text-veld-muted">
            Niks vir {dagNaam} nie. Voeg &apos;n ry by of kopieer &apos;n ander
            dag.
          </p>
        ) : (
          <ul className="divide-y divide-white/8">
            {huidig.map((r) => (
              <li
                key={r.key}
                className={`grid grid-cols-[6rem_1fr_auto] items-center gap-2 px-3 py-2.5 sm:px-4 ${
                  r.active ? "" : "opacity-60"
                }`}
              >
                <input
                  type="time"
                  required
                  aria-label={`Begintyd${r.title ? ` van ${r.title}` : ""}`}
                  value={r.start}
                  onChange={(e) => setVeld(r.key, { start: e.target.value })}
                  onBlur={sorteer}
                  className={inputClass}
                />
                <input
                  type="text"
                  aria-label="Naam van program"
                  placeholder="Naam van program"
                  value={r.title}
                  onChange={(e) => setVeld(r.key, { title: e.target.value })}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => verwyderRy(r.key)}
                  aria-label={`Verwyder ${r.title || "ry"}`}
                  className="h-10 w-10 rounded-full border border-red-400/30 text-red-400 transition-colors hover:bg-red-400/10"
                >
                  ✕
                </button>
                <div className="col-span-3 flex items-center justify-between text-xs text-veld-muted">
                  <span>tot {eindVan(r)}</span>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={r.active}
                      onChange={(e) =>
                        setVeld(r.key, { active: e.target.checked })
                      }
                      className="h-4 w-4 accent-amber-500"
                    />
                    Wys op webwerf
                  </label>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-white/8 p-3 sm:p-4">
          <button
            type="button"
            onClick={voegRyBy}
            className="w-full rounded-full border border-white/15 px-5 py-2.5 text-sm font-semibold text-veld-cream transition-colors hover:bg-white/5"
          >
            + Voeg ry by
          </button>
        </div>
      </div>

      <section className="rounded-2xl border border-white/8 bg-veld-charcoal2 p-4 shadow-card">
        <h3 className="text-sm font-semibold text-veld-cream">
          Kopieer {dagNaam} na…
        </h3>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {weeksdae.length > 1 && (
            <button
              type="button"
              onClick={() => kopieer(weeksdae)}
              className="rounded-full border border-veld-amber/40 px-3 py-1.5 font-medium text-veld-amber2 hover:bg-veld-amber/10"
            >
              Alle weeksdae
            </button>
          )}
          {kopieerDoele.map((d) => (
            <button
              key={d.n}
              type="button"
              onClick={() => kopieer([d.n])}
              className="rounded-full border border-white/15 px-3 py-1.5 text-veld-muted hover:text-veld-cream"
            >
              {d.naam}
            </button>
          ))}
        </div>
      </section>

      <div className="sticky bottom-3 z-10 space-y-2">
        {fout && (
          <p
            role="alert"
            className="rounded-lg bg-veld-black/95 px-4 py-2 text-sm text-red-400"
          >
            {fout}
          </p>
        )}
        {sukses && (
          <p
            role="status"
            className="rounded-lg bg-veld-black/95 px-4 py-2 text-sm text-emerald-400"
          >
            {sukses}
          </p>
        )}
        <button
          type="button"
          onClick={stoor}
          disabled={besig}
          className="w-full rounded-full bg-veld-glow px-6 py-3.5 text-sm font-semibold text-veld-black shadow-glow transition-transform hover:scale-[1.01] active:scale-[0.98] disabled:opacity-60"
        >
          {besig ? "Besig..." : `Stoor ${dagNaam}`}
        </button>
      </div>
    </div>
  );
}
