import { describe, it, expect } from "vitest";
import {
  resolveAuthSecret,
  authorizeAuthenticatedUser,
  authorizeAdminAccess,
  authorizeTeacherOrAdmin,
  authorizeRoleRegistration,
  resolveExamOwnerId,
  resolveResultsQueryFilter,
  resolveResultSubmissionStudentId,
} from "../lib/auth-security";

describe("SmartExam-AI Stage 1 authentication & authorization policies", () => {
  describe("1. resolveAuthSecret", () => {
    it("prefers NEXTAUTH_SECRET over AUTH_SECRET", () => {
      expect(
        resolveAuthSecret({
          NODE_ENV: "production",
          NEXTAUTH_SECRET: "prod-nextauth-secret",
          AUTH_SECRET: "prod-auth-secret",
          VERCEL_GIT_COMMIT_SHA: "public-sha",
        })
      ).toBe("prod-nextauth-secret");
    });

    it("falls back to AUTH_SECRET when NEXTAUTH_SECRET is unset", () => {
      expect(
        resolveAuthSecret({
          NODE_ENV: "production",
          AUTH_SECRET: "prod-auth-secret",
          VERCEL_GIT_COMMIT_SHA: "public-sha",
        })
      ).toBe("prod-auth-secret");
    });

    it("never falls back to VERCEL_GIT_COMMIT_SHA in production", () => {
      expect(
        resolveAuthSecret({
          NODE_ENV: "production",
          VERCEL_GIT_COMMIT_SHA: "public-git-commit-sha",
        })
      ).toBeUndefined();
    });

    it("uses development-secret only outside production", () => {
      expect(
        resolveAuthSecret({
          NODE_ENV: "development",
          VERCEL_GIT_COMMIT_SHA: "public-git-commit-sha",
        })
      ).toBe("development-secret");
    });
  });

  describe("2. authorizeAdminAccess (GET /api/users)", () => {
    it("rejects unauthenticated requests with 401", () => {
      expect(authorizeAdminAccess(null)).toEqual({
        ok: false,
        status: 401,
        error: "Authentication required.",
      });
    });

    it("rejects STUDENT and TEACHER with 403", () => {
      expect(authorizeAdminAccess({ user: { id: "s1", role: "STUDENT" } }).ok).toBe(false);
      expect(authorizeAdminAccess({ user: { id: "t1", role: "TEACHER" } })).toEqual({
        ok: false,
        status: 403,
        error: "Administrator privileges required.",
      });
    });

    it("allows ADMIN", () => {
      expect(authorizeAdminAccess({ user: { id: "a1", role: "ADMIN" } })).toEqual({
        ok: true,
        userId: "a1",
      });
    });
  });

  describe("3. authorizeRoleRegistration (POST /api/auth/register)", () => {
    it("allows public STUDENT registration", () => {
      expect(authorizeRoleRegistration("STUDENT", null)).toEqual({
        ok: true,
        role: "STUDENT",
      });
    });

    it("blocks public ADMIN and TEACHER self-registration", () => {
      expect(authorizeRoleRegistration("ADMIN", null)).toEqual({
        ok: false,
        status: 403,
        error: "Only administrators can create TEACHER or ADMIN accounts.",
      });
      expect(authorizeRoleRegistration("TEACHER", null)).toEqual({
        ok: false,
        status: 403,
        error: "Only administrators can create TEACHER or ADMIN accounts.",
      });
    });

    it("allows ADMIN to create TEACHER and ADMIN accounts", () => {
      const admin = { user: { id: "a1", role: "ADMIN" } };
      expect(authorizeRoleRegistration("TEACHER", admin)).toEqual({ ok: true, role: "TEACHER" });
      expect(authorizeRoleRegistration("ADMIN", admin)).toEqual({ ok: true, role: "ADMIN" });
    });

    it("rejects unknown role with 400", () => {
      const res = authorizeRoleRegistration("SUPERUSER", null);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(400);
    });
  });

  describe("4. authorizeTeacherOrAdmin (POST /api/ai)", () => {
    it("blocks unauthenticated and STUDENT callers", () => {
      expect(authorizeTeacherOrAdmin(null)).toEqual({
        ok: false,
        status: 401,
        error: "Authentication required.",
      });
      expect(authorizeTeacherOrAdmin({ user: { id: "s1", role: "STUDENT" } })).toEqual({
        ok: false,
        status: 403,
        error: "Teacher or administrator privileges required.",
      });
    });

    it("allows TEACHER and ADMIN callers", () => {
      expect(authorizeTeacherOrAdmin({ user: { id: "t1", role: "TEACHER" } }).ok).toBe(true);
      expect(authorizeTeacherOrAdmin({ user: { id: "a1", role: "ADMIN" } }).ok).toBe(true);
    });
  });

  describe("5. Exam access & ownership (GET/POST /api/exams)", () => {
    it("requires authentication for GET /api/exams", () => {
      expect(authorizeAuthenticatedUser(null).ok).toBe(false);
      expect(authorizeAuthenticatedUser({ user: { id: "s1", role: "STUDENT" } }).ok).toBe(true);
    });

    it("forces TEACHER exam creation to use session.user.id", () => {
      expect(resolveExamOwnerId({ user: { id: "t1", role: "TEACHER" } }, "other-teacher")).toEqual({
        ok: true,
        teacherId: "t1",
      });
    });

    it("allows ADMIN to assign a teacherId when creating exams", () => {
      expect(resolveExamOwnerId({ user: { id: "a1", role: "ADMIN" } }, "t2")).toEqual({
        ok: true,
        teacherId: "t2",
      });
    });
  });

  describe("6. Results isolation & submission (GET /api/results/get & POST /api/results)", () => {
    it("scopes STUDENT queries to own studentId and blocks snooping", () => {
      expect(resolveResultsQueryFilter({ user: { id: "s1", role: "STUDENT" } }, null, null)).toEqual({
        ok: true,
        where: { studentId: "s1" },
      });
      expect(resolveResultsQueryFilter({ user: { id: "s1", role: "STUDENT" } }, "s2", null)).toEqual({
        ok: false,
        status: 403,
        error: "Students can only view their own results.",
      });
    });

    it("scopes TEACHER queries to own teacherId and blocks other teachers", () => {
      expect(resolveResultsQueryFilter({ user: { id: "t1", role: "TEACHER" } }, "s1", "t1")).toEqual({
        ok: true,
        where: { teacherId: "t1", studentId: "s1" },
      });
      const denied = resolveResultsQueryFilter({ user: { id: "t1", role: "TEACHER" } }, null, "t2");
      expect(denied.ok).toBe(false);
      if (!denied.ok) expect(denied.status).toBe(403);
    });

    it("blocks STUDENT from forging another student's result submission", () => {
      expect(resolveResultSubmissionStudentId({ user: { id: "s1", role: "STUDENT" } }, "s1")).toEqual({
        ok: true,
        studentId: "s1",
      });
      const denied = resolveResultSubmissionStudentId({ user: { id: "s1", role: "STUDENT" } }, "s2");
      expect(denied.ok).toBe(false);
      if (!denied.ok) expect(denied.status).toBe(403);
    });
  });
});
