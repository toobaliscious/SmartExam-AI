import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { resolveResultsQueryFilter } from "@/lib/auth-security";

export async function GET(req: Request) {
  const session = await auth();
  const url = new URL(req.url);
  const studentId = url.searchParams.get("studentId");
  const teacherId = url.searchParams.get("teacherId");

  const filterCheck = resolveResultsQueryFilter(session, studentId, teacherId);
  if (!filterCheck.ok) {
    return Response.json({ error: filterCheck.error }, { status: filterCheck.status });
  }

  const results = await prisma.result.findMany({
    where: filterCheck.where,
    orderBy: { createdAt: "desc" },
    include: {
      examPaper: { select: { title: true } },
      student: { select: { name: true } },
      teacher: { select: { name: true } }
    }
  });

  return Response.json(results);
}
