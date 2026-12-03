import { redirect } from "next/navigation";
import { getCurrentUser, isManager } from "@/lib/auth";

// Calendário de fechamento: superadmin e admins, como o Control (cada admin vê só o próprio escopo — a API filtra).
// Esconder do menu não basta: protege a rota direta.
export default async function CalendarioLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || !isManager(user.role)) redirect("/");
  return <>{children}</>;
}
