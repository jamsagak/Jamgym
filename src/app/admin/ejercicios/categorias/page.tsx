import { AdminOnly } from "@/components/admin/AdminOnly";
import { CategoryManager } from "@/components/admin/exercises/CategoryManager";
import { PageHeader } from "@/components/ui/PageHeader";
import { listCategoriesForAdmin } from "@/server/exercises/categories";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Categorías de ejercicios" };

/** Admins: the library categories (how Ejercicios groups the library). */
export default async function AdminCategoriesPage() {
  const user = await requireUser();
  if (!user.isAdmin) return <AdminOnly title="Categorías" />;
  const categories = await listCategoriesForAdmin(user);
  return (
    <main>
      <PageHeader title="Categorías" subtitle="Cómo se agrupan los ejercicios" back={{ fallback: "/admin/ejercicios", label: "Volver a Ejercicios" }} />
      <CategoryManager
        categories={categories.map((c) => ({ id: c.id, name: c.name, muscleGroup: c.muscleGroup, isDefault: c.isDefault, exerciseCount: c.exerciseCount }))}
      />
    </main>
  );
}
