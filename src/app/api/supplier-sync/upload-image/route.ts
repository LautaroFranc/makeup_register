import { NextRequest, NextResponse } from "next/server";
import cloudinary from "@/config/cloudinary";
import { authMiddleware } from "../../middleware";
import { uploadRemoteImageToCloudinary } from "@/lib/supplierSync";

/**
 * POST /api/supplier-sync/upload-image
 * Uploads a product image (file FormData, base64 data URI, or external URL) to Cloudinary
 * so new products already have their permanent image ready while pending arrival.
 */
export async function POST(req: NextRequest) {
  try {
    const authCheck = await authMiddleware(req);
    if (authCheck.status !== 200) return authCheck;
    await authCheck.json();

    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("image") as Blob | null;
      if (!file || file.size === 0) {
        return NextResponse.json(
          { success: false, error: "No se envió ninguna imagen" },
          { status: 400 }
        );
      }
      if (file.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: "La imagen supera el límite de 5 MB" },
          { status: 400 }
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const mime = file.type || "image/jpeg";
      const uploaded = await cloudinary.uploader.upload(
        `data:${mime};base64,${buffer.toString("base64")}`,
        { folder: "products", resource_type: "auto" }
      );
      return NextResponse.json({
        success: true,
        url: uploaded.secure_url,
      });
    }

    const body = await req.json();
    const raw = String(body?.imageDataUri || body?.imageUrl || "").trim();
    if (!raw) {
      return NextResponse.json(
        { success: false, error: "Falta imageDataUri o imageUrl" },
        { status: 400 }
      );
    }

    const url = await uploadRemoteImageToCloudinary(raw);
    if (!url) {
      return NextResponse.json(
        { success: false, error: "No se pudo subir la imagen" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      url,
    });
  } catch (error: any) {
    console.error("Error uploading supplier-sync image:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Error al subir imagen" },
      { status: 500 }
    );
  }
}
