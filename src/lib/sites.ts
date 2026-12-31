import { prisma } from "./prisma";
import { cidrsOverlap, normalizeCidr } from "./cidr";

export async function subnetConflict(lanSubnet: string, excludeSiteId?: string): Promise<string | null> {
  const cidr = normalizeCidr(lanSubnet);
  if (!cidr) return "LAN subnet must be an IPv4 CIDR, e.g. 10.10.1.0/24";
  const sites = await prisma.site.findMany({
    where: excludeSiteId ? { id: { not: excludeSiteId } } : undefined,
    select: { id: true, name: true, lanSubnet: true },
  });
  const clash = sites.find((s) => cidrsOverlap(cidr, s.lanSubnet));
  if (clash) return `LAN subnet overlaps ${clash.name} (${clash.lanSubnet})`;
  return null;
}
