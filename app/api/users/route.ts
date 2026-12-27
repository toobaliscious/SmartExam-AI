import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { authorizeAdminAccess } from "@/lib/auth-security";

export async function GET() {
  const session = await auth();
  const access = authorizeAdminAccess(session);
  if (!access.ok) {
    return Response.json({ error: access.error }, { status: access.status });
  }

  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true
    },
    orderBy: { createdAt: "desc" }
  });

  return Response.json(users);
}
