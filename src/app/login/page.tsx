import { Dumbbell } from "lucide-react";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Entrar · Jamgym" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-[80dvh] flex-col items-center justify-center gap-6">
      <div className="flex flex-col items-center gap-2">
        <div className="rounded-2xl bg-lime-400/15 p-4 text-lime-300">
          <Dumbbell className="size-10" />
        </div>
        <h1 className="text-2xl font-bold">Jamgym</h1>
        <p className="text-sm text-zinc-400">Introduce tu contraseña para continuar</p>
      </div>
      <LoginForm next={next ?? "/"} />
    </main>
  );
}
