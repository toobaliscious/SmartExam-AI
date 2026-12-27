import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import {
  authorizeRoleRegistration,
  MIN_PASSWORD_LENGTH
} from "@/lib/auth-security";
import bcrypt from "bcryptjs";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { name, email, password, role, phone } = body;
    const cleanName = typeof name === "string" ? name.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const cleanPassword = typeof password === "string" ? password : "";

    if (!cleanName || !cleanEmail || !cleanPassword) {
      return Response.json(
        { success: false, error: "Name, email, and password are required." },
        { status: 400 }
      );
    }

    if (cleanPassword.length < MIN_PASSWORD_LENGTH) {
      return Response.json(
        {
          success: false,
          error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
        },
        { status: 400 }
      );
    }

    const session = await auth();
    const roleCheck = authorizeRoleRegistration(role, session);
    if (!roleCheck.ok) {
      return Response.json(
        { success: false, error: roleCheck.error },
        { status: roleCheck.status }
      );
    }

    const existingEmail = await prisma.user.findUnique({
      where: { email: cleanEmail }
    });

    if (existingEmail) {
      return Response.json(
        { success: false, error: "Email already registered." },
        { status: 409 }
      );
    }

    if (phone) {
      const existingPhone = await prisma.user.findUnique({
        where: { phone }
      });

      if (existingPhone) {
        return Response.json(
          { success: false, error: "Phone number already registered." },
          { status: 409 }
        );
      }
    }

    const hashedPassword = await bcrypt.hash(cleanPassword, 10);

    const user = await prisma.user.create({
      data: {
        name: cleanName,
        email: cleanEmail,
        phone: phone ? phone.toString().trim() : null,
        password: hashedPassword,
        role: roleCheck.role,
        isActive: true
      }
    });

    return Response.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role
      }
    });
  } catch (error: any) {
    return Response.json(
      { success: false, error: error.message ?? "Registration failed." },
      { status: 500 }
    );
  }
}
