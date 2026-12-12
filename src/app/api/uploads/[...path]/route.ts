import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs";
import { getSessionUser, unauthorized, canManageStation } from "@/lib/session";

const UPLOADS_DIR = path.join(process.cwd(), "uploads");

// GET /api/uploads/[...path] — Serve uploaded files from /uploads/
export async function GET(
  req: NextRequest,
  { params }: { params: { path: string[] } }
) {
  try {
    // Uploaded files are compliance documents (IDs, permits, tax forms).
    // Only the station's owner/staff and admins may read them.
    const user = await getSessionUser();
    if (!user) return unauthorized();

    const stationId = params.path?.[0];
    if (!stationId || !(await canManageStation(user, stationId))) {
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
        "Content-Disposition": contentType === "application/pdf" || contentType.startsWith("image/") ? "inline" : "attachment",
      },
    });
  } catch (error) {
    console.error("File serve error:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
