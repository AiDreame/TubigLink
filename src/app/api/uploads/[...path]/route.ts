import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

/**
 * Who may read an uploaded file:
 *  - uploads/disputes/<random uuid>  : any logged-in user (names are unguessable)
 *  - uploads/<stationId>/delivery/*  : station owner/staff, admins, and the
 *                                      customer whose order shows that photo
 *  - uploads/<stationId>/<docType>/* : station owner/staff and admins only
 *                                      (compliance documents: IDs, permits, BIR)
 */
async function canReadUpload(user: { id: string; role?: string }, segments: string[]): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const [first, second] = segments;
  if (!first) return false;
  if (first === "disputes") return true;

  const station = await prisma.station.findUnique({ where: { id: first }, select: { userId: true } });
  if (!station) return false;
  if (station.userId === user.id) return true;
  const staff = await prisma.stationStaff.findFirst({
    where: { stationId: first, userId: user.id, status: "ACTIVE" },
    select: { id: true },
  });
  if (staff) return true;

  if (second === "delivery") {
    const url = `/api/uploads/${segments.join("/")}`;
    const order = await prisma.order.findFirst({
      where: { userId: user.id, stationId: first, deliveryPhoto: { in: [url, url.replace("/api/uploads/", "/uploads/")] } },
      select: { id: true },
    });
    return !!order;
  }
  return false;
}

// GET /api/uploads/[...path] — Serve uploaded files from /uploads/
export async function GET(
  req: NextRequest,
  { params }: { params: { path: string[] } }
) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as any;
    if (!user?.id) return new NextResponse("Unauthorized", { status: 401 });
    if (!(await canReadUpload(user, params.path || []))) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const filePath = path.join(UPLOADS_DIR, ...params.path);

    // Prevent directory traversal
    const resolvedPath = path.resolve(filePath);
    if (!resolvedPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    if (!fs.existsSync(resolvedPath) || fs.statSync(resolvedPath).isDirectory()) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const fileBuffer = fs.readFileSync(resolvedPath);
    const ext = path.extname(resolvedPath).toLowerCase();

    // Map extensions to MIME types
    const mimeTypes: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".pdf": "application/pdf",
      ".gif": "image/gif",
      ".webp": "image/webp",
    };

    const contentType = mimeTypes[ext] || "application/octet-stream";

    return new NextResponse(fileBuffer, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("File serve error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
