import { FolderTree, Plus, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { AdminOnly } from "@/components/admin/AdminOnly";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { EmptyState } from "@/components/ui/EmptyState";
import { FilterChips } from "@/components/ui/FilterChips";
import { ListRow } from "@/components/ui/ListRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { listLibraryExercisesForAdmin } from "@/server/exercises/admin";
import { listCategories } from "@/server/exercises/categories";
import { isMediaStorageEnabled } from "@/server/media/storage";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ejercicios y categorías" };

const TITLE = "Ejercicios y categorías";

type Filters = { q: string; cat: string; archived: boolean };

function hrefFor(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.cat) params.set("cat", filters.cat);
  if (filters.archived) params.set("archivados", "1");
  const query = params.toString();
  return `/admin/ejercicios${query ? `?${query}` : ""}`;
}

/** Admins: the shared exercise library (search, category and archived filters). Linked from Perfil → Administración. */
export default async function AdminExercisesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!user.isAdmin) return <AdminOnly title={TITLE} />;
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  const filters: Filters = { q: one(params.q).slice(0, 80), cat: one(params.cat), archived: one(params.archivados) === "1" };

  const [items, categories] = await Promise.all([
    listLibraryExercisesForAdmin(user, { query: filters.q, categoryId: filters.cat || null, archived: filters.archived }),
    listCategories(),
  ]);

  return (
    <main>
      <PageHeader
        title={TITLE}
        subtitle="La biblioteca que ven todos los socios"
        back={{ fallback: "/perfil", label: "Volver a Perfil" }}
        action={
          <Link href="/admin/ejercicios/nuevo" className="btn-primary btn-sm">
            <Plus className="size-4" aria-hidden="true" /> Agregar ejercicio
          </Link>
        }
      />
      <div className="flex flex-col gap-4">
        {!isMediaStorageEnabled() && <p className="card t-meta">Para subir archivos falta configurar el disco de medios.</p>}

        <div className="list-group">
          <ListRow href="/admin/ejercicios/categorias" icon={FolderTree} title="Categorías" subtitle="Agregar, renombrar, ordenar y eliminar" chevron />
        </div>

        <form action="/admin/ejercicios" method="get" role="search" className="relative">
          {filters.cat && <input type="hidden" name="cat" value={filters.cat} />}
          {filters.archived && <input type="hidden" name="archivados" value="1" />}
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-dim" aria-hidden="true" />
          <input name="q" defaultValue={filters.q} className="input pl-11" placeholder="Buscar ejercicio…" aria-label="Buscar ejercicio" />
        </form>

        <FilterChips
          label="Estado"
          active={filters.archived ? "archived" : "active"}
          items={[
            { key: "active", label: "Activos", href: hrefFor({ ...filters, archived: false }) },
            { key: "archived", label: "Archivados", href: hrefFor({ ...filters, archived: true }) },
          ]}
        />
        <FilterChips
          label="Filtrar por categoría"
          active={filters.cat || "all"}
          items={[
            { key: "all", label: "Todas", href: hrefFor({ ...filters, cat: "" }) },
            ...categories.map((c) => ({ key: c.id, label: c.name, href: hrefFor({ ...filters, cat: c.id }) })),
          ]}
        />

        {items.length === 0 ? (
          <div className="card">
            <EmptyState
              compact
              icon={SearchX}
              title={filters.archived && !(filters.q || filters.cat) ? "No hay ejercicios archivados" : "Sin resultados"}
              body={
                !filters.archived
                  ? "No hay ejercicios que coincidan."
                  : filters.q || filters.cat
                    ? "No hay ejercicios archivados que coincidan."
                    : "Los ejercicios que elimines aparecen aquí y se pueden restaurar."
              }
            />
          </div>
        ) : (
          <ul className="list-group">
            {items.map((e) => (
              <li key={e.id}>
                <ListRow
                  href={`/admin/ejercicios/${e.id}`}
                  leading={<ExerciseThumb image={e.thumbnail} cardio={e.type === "cardio"} size="md" />}
                  title={e.name}
                  subtitle={[e.categoryName, e.equipment].filter(Boolean).join(" · ")}
                  trailing={e.archived ? <span className="chip">Archivado</span> : undefined}
                  chevron
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
