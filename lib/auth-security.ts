export const VALID_ROLES = ["ADMIN", "TEACHER", "STUDENT"] as const;
export type UserRole = (typeof VALID_ROLES)[number];

export const MIN_PASSWORD_LENGTH = 8;

export interface SessionLike {
  user?: {
    id?: string | null;
    role?: string | null;
    email?: string | null;
  } | null;
}

export type AuthFailure = {
  ok: false;
  status: 400 | 401 | 403;
  error: string;
};

function getNormalizedRole(session: SessionLike | null | undefined): string {
  return (session?.user?.role || "").trim().toUpperCase();
}

/**
 * Resolve NextAuth JWT secret safely.
 * Never falls back to public metadata such as VERCEL_GIT_COMMIT_SHA.
 * In production, returns undefined when unset so CI builds still succeed
 * while runtime authentication fails closed.
 */
export function resolveAuthSecret(
  env: Record<string, string | undefined> = process.env
): string | undefined {
  const configured = (env.NEXTAUTH_SECRET || env.AUTH_SECRET || "").trim();
  if (configured.length > 0) {
    return configured;
  }
  return env.NODE_ENV === "production" ? undefined : "development-secret";
}

export function authorizeAuthenticatedUser(
  session: SessionLike | null | undefined
): { ok: true; userId: string; role: string } | AuthFailure {
  const userId = (session?.user?.id || "").trim();
  if (!session?.user || !userId) {
    return { ok: false, status: 401, error: "Authentication required." };
  }
  return { ok: true, userId, role: getNormalizedRole(session) };
}

export function authorizeAdminAccess(
  session: SessionLike | null | undefined
): { ok: true; userId: string } | AuthFailure {
  const authResult = authorizeAuthenticatedUser(session);
  if (!authResult.ok) return authResult;
  if (authResult.role !== "ADMIN") {
    return { ok: false, status: 403, error: "Administrator privileges required." };
  }
  return { ok: true, userId: authResult.userId };
}

export function authorizeTeacherOrAdmin(
  session: SessionLike | null | undefined
): { ok: true; userId: string; role: "TEACHER" | "ADMIN" } | AuthFailure {
  const authResult = authorizeAuthenticatedUser(session);
  if (!authResult.ok) return authResult;
  if (authResult.role !== "TEACHER" && authResult.role !== "ADMIN") {
    return { ok: false, status: 403, error: "Teacher or administrator privileges required." };
  }
  return { ok: true, userId: authResult.userId, role: authResult.role };
}

export function authorizeRoleRegistration(
  requestedRole: unknown,
  session: SessionLike | null | undefined
): { ok: true; role: UserRole } | AuthFailure {
  const normalized =
    typeof requestedRole === "string" && requestedRole.trim().length > 0
      ? requestedRole.trim().toUpperCase()
      : "STUDENT";

  if (!VALID_ROLES.includes(normalized as UserRole)) {
    return {
      ok: false,
      status: 400,
      error: "Invalid role. Allowed roles are STUDENT, TEACHER, or ADMIN.",
    };
  }

  const isAdmin = getNormalizedRole(session) === "ADMIN";
  if (normalized !== "STUDENT" && !isAdmin) {
    return {
      ok: false,
      status: 403,
      error: "Only administrators can create TEACHER or ADMIN accounts.",
    };
  }

  return { ok: true, role: normalized as UserRole };
}

export function resolveExamOwnerId(
  session: SessionLike | null | undefined,
  requestedTeacherId?: string | null
): { ok: true; teacherId: string } | AuthFailure {
  const authResult = authorizeTeacherOrAdmin(session);
  if (!authResult.ok) return authResult;
  if (authResult.role === "ADMIN" && requestedTeacherId?.trim()) {
    return { ok: true, teacherId: requestedTeacherId.trim() };
  }
  return { ok: true, teacherId: authResult.userId };
}

export function resolveResultsQueryFilter(
  session: SessionLike | null | undefined,
  requestedStudentId?: string | null,
  requestedTeacherId?: string | null
): { ok: true; where: { studentId?: string; teacherId?: string } } | AuthFailure {
  const authResult = authorizeAuthenticatedUser(session);
  if (!authResult.ok) return authResult;

  const cleanStudentId = requestedStudentId?.trim() || undefined;
  const cleanTeacherId = requestedTeacherId?.trim() || undefined;

  if (authResult.role === "STUDENT") {
    if (cleanStudentId && cleanStudentId !== authResult.userId) {
      return { ok: false, status: 403, error: "Students can only view their own results." };
    }
    return { ok: true, where: { studentId: authResult.userId } };
  }

  if (authResult.role === "TEACHER") {
    if (cleanTeacherId && cleanTeacherId !== authResult.userId) {
      return { ok: false, status: 403, error: "Teachers can only view results for their own exams." };
    }
    const where: { studentId?: string; teacherId?: string } = {
      teacherId: authResult.userId,
    };
    if (cleanStudentId) where.studentId = cleanStudentId;
    return { ok: true, where };
  }

  if (authResult.role === "ADMIN") {
    const where: { studentId?: string; teacherId?: string } = {};
    if (cleanStudentId) where.studentId = cleanStudentId;
    if (cleanTeacherId) where.teacherId = cleanTeacherId;
    return { ok: true, where };
  }

  return { ok: false, status: 403, error: "Forbidden." };
}

export function resolveResultSubmissionStudentId(
  session: SessionLike | null | undefined,
  requestedStudentId?: string | null
): { ok: true; studentId: string } | AuthFailure {
  const authResult = authorizeAuthenticatedUser(session);
  if (!authResult.ok) return authResult;

  const cleanRequested = requestedStudentId?.trim() || undefined;
  if (authResult.role === "STUDENT") {
    if (cleanRequested && cleanRequested !== authResult.userId) {
      return { ok: false, status: 403, error: "Students can only submit results for themselves." };
    }
    return { ok: true, studentId: authResult.userId };
  }

  if (authResult.role === "TEACHER" || authResult.role === "ADMIN") {
    if (!cleanRequested) {
      return { ok: false, status: 400, error: "studentId is required." };
    }
    return { ok: true, studentId: cleanRequested };
  }

  return { ok: false, status: 403, error: "Forbidden." };
}
