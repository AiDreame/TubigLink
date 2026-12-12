import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import path from "path";
import fs from "fs";
import { writeFile } from "fs/promises";

const UPLOADS_BASE = path.join(process.cwd(), "uploads");

// Allowed file types and max size
const ALLOWED_TYPES = ["image/jpeg", "image/png", "application/pdf"];
const ALLOWED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".pdf"];
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

// Valid document types
const VALID_DOCUMENT_TYPES = [
  "DTI_CERT", "SEC_CERT", "BIR_2303", "MAYORS_PERMIT",
  "BARANGAY_CLEARANCE", "SANITARY_PERMIT", "WATER_TEST_BACTERIOLOGICAL",
  "WATER_TEST_PHYSICAL_CHEMICAL", "GOVT_ID", "FIRE_SAFETY_CERT",
  "PROOF_OF_ADDRESS", "STATION_PHOTO", "VIDEO_WALKTHROUGH",
];

// POST /api/station/documents/upload — Upload a compliance document
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    // Get the user's station
    const station = await prisma.station.findFirst({
      where: { userId },
    });

    if (!station) {
      return NextResponse.json(
        { error: "No station found for this user. Please create a station first." },
        { status: 404 }
      );
    }

    // Parse multipart form data
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const documentType = formData.get("type") as string | null;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    if (!documentType || !VALID_DOCUMENT_TYPES.includes(documentType)) {
      return NextResponse.json(
        { error: `Invalid document type. Must be one of: ${VALID_DOCUMENT_TYPES.join(", ")}` },
        { status: 400 }
      );
    }

    // Validate file type
    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json(
        { error: "Invalid file type. Only PDF, JPG, and PNG files are allowed." },
        { status: 400 }
      );
    }

    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "File too large. Maximum size is 10MB." },
        { status: 400 }
      );
    }

    // Create directory structure: uploads/{stationId}/{documentType}/
    const stationDir = path.join(UPLOADS_BASE, station.id, documentType);
    fs.mkdirSync(stationDir, { recursive: true });

    // Generate unique filename to prevent collisions
    const timestamp = Date.now();
    const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const fileName = `${timestamp}-${safeFileName}`;
    const filePath = path.join(stationDir, fileName);

    // Check the file's actual contents, not just its name
    const buffer = Buffer.from(await file.arrayBuffer());
    const isPdf = buffer.subarray(0, 5).toString("latin1") === "%PDF-";
    const isPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const detectedMime = isPdf ? "application/pdf" : isPng ? "image/png" : isJpeg ? "image/jpeg" : null;
    const expectedMime = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg";
    if (!detectedMime || detectedMime !== expectedMime) {
      return NextResponse.json(
        { error: "File contents do not match a PDF, JPG, or PNG file." },
        { status: 400 }
      );
    }

    // Write file to disk
    await writeFile(filePath, buffer);

    // Create database record
    const document = await prisma.stationDocument.create({
      data: {
        stationId: station.id,
        type: documentType,
        fileUrl: `/uploads/${station.id}/${documentType}/${fileName}`,
        fileName: file.name,
        fileSize: file.size,
        mimeType: detectedMime,
        verificationStatus: "PENDING",
      },
    });

    // Create verification log entry
    await prisma.verificationLog.create({
      data: {
        stationId: station.id,
        action: "DOCUMENT_UPLOADED",
        performedById: userId,
        details: JSON.stringify({
          documentId: document.id,
          documentType,
          fileName: file.name,
          fileSize: file.size,
        }),
      },
    });

    // Discord review embed (fire-and-forget): pushes a live Approve/Reject
    // embed into the station-docs channel. Never blocks/fails the upload.
    {
      const owner = await prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
      });
      const { pushStationDocEmbed } = await import("@/lib/discord-docs");
      void pushStationDocEmbed(
        {
          id: document.id,
          type: document.type,
          fileName: document.fileName,
          fileUrl: document.fileUrl,
          verificationStatus: document.verificationStatus,
          uploadedAt: document.uploadedAt,
        },
        { name: station.name },
        owner?.name || ""
      ).catch((e) => console.warn("[upload] discord docs push failed", (e as Error).message));
    }

    return NextResponse.json(
      { success: true, data: document },
      { status: 201 }
    );
  } catch (error) {
    console.error("Document upload error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to upload document" },
      { status: 500 }
    );
  }
}
