// Neon Object Storage (S3-compatible) for student photos. Server-side only.
// Credentials and endpoint come from the AWS_* variables that Neon injects
// (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_ENDPOINT_URL_S3, AWS_REGION).
// The bucket name "uploads" matches neon.ts.
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const BUCKET = "uploads";

let client;
function s3() {
  // Neon requires path-style addressing.
  client ||= new S3Client({ forcePathStyle: true });
  return client;
}

export function photoKey(id) {
  return `photos/${id}`;
}

// Store a photo from a data URL ("data:image/jpeg;base64,...").
// Returns the content type used, or throws on bad input.
export async function putPhotoDataUrl(id, dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) throw new Error("Photo must be a JPEG, PNG or WebP data URL.");
  const contentType = m[1];
  const body = Buffer.from(m[2], "base64");
  if (body.length > 3 * 1024 * 1024) throw new Error("Photo is larger than 3 MB.");
  await s3().send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: photoKey(id),
      Body: body,
      ContentType: contentType,
      CacheControl: "private, max-age=300",
    }),
  );
  return contentType;
}

// Short-lived link to view a stored photo (private bucket, so no public URL).
export async function photoUrl(id, expiresIn = 300) {
  return getSignedUrl(s3(), new GetObjectCommand({ Bucket: BUCKET, Key: photoKey(id) }), {
    expiresIn,
  });
}

// Read a stored photo's bytes (used by the self-test).
export async function getPhotoBytes(id) {
  const res = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: photoKey(id) }));
  return Buffer.from(await res.Body.transformToByteArray());
}

export async function deletePhoto(id) {
  await s3().send(new DeleteObjectCommand({ Bucket: BUCKET, Key: photoKey(id) }));
}
