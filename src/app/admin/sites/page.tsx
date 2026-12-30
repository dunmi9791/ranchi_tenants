import { redirect } from "next/navigation";
import { Nav } from "@/components/Nav";
import { SiteForm } from "@/components/SiteForm";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";

export default async function AdminSitesPage() {
  const session = await getSession();
  if (!session.user) redirect("/login");
  if (session.user.role !== "ADMIN") redirect("/dashboard");
  if (session.user.mustChangePassword) redirect("/account/password");

  const sites = await prisma.site.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { meters: true } } },
  });

  return (
    <div>
      <Nav user={session.user} />
      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold">Sites</h1>
          <p className="text-sm text-slate-600">
            Each building has its own LAN. Subnets must not overlap. NetBird peer and local meter keys are for a later
            LAN driver; vending stays on Tuya Cloud until that driver is enabled.
          </p>
        </div>
        <SiteForm />
        <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">LAN subnet</th>
                <th className="px-3 py-2">NetBird peer</th>
                <th className="px-3 py-2">Driver</th>
                <th className="px-3 py-2">Meters</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-3 py-2 font-medium">{s.name}</td>
                  <td className="px-3 py-2 font-mono text-xs">{s.lanSubnet}</td>
                  <td className="px-3 py-2">{s.netbirdPeer || "—"}</td>
                  <td className="px-3 py-2">{s.driver === "LOCAL" ? "Local" : "Cloud"}</td>
                  <td className="px-3 py-2">{s._count.meters}</td>
                  <td className="px-3 py-2 text-slate-600">{s.notes || "—"}</td>
                </tr>
              ))}
              {sites.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                    No sites yet. Add Grateful and Scent of water with their LAN subnets.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
