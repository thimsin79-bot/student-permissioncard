// Shared Neon connection for the API routes and scripts. Server-side only.
import { neon } from "@neondatabase/serverless";

export function db() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return neon(url);
}

// Map a database row (snake_case) to the app's record shape (camelCase).
export function toStudent(r) {
  return {
    id: r.id,
    admission: r.admission,
    nameEn: r.name_en,
    nameKh: r.name_kh,
    sex: r.sex,
    sexKh: r.sex_kh,
    gradeLep: r.grade_lep,
    gradeKep: r.grade_kep,
    permission: r.permission,
    plate: r.plate,
    parentName: r.parent_name,
    parentPhone: r.parent_phone,
    allowed: r.allowed,
  };
}

// Validate and normalise an incoming student record. Returns {value} or {error}.
export function cleanStudent(input) {
  const s = input || {};
  const id = String(s.id || "").trim();
  if (!/^\d{1,4}$/.test(id)) return { error: "ID must be a number up to 4 digits." };
  const admission = String(s.admission || "").trim();
  if (!/^\d{6}$/.test(admission)) return { error: "Admission No. must be 6 digits." };
  const nameEn = String(s.nameEn || "").trim();
  if (!nameEn) return { error: "English name is required." };
  if (!["Male", "Female"].includes(s.sex)) return { error: "Sex must be Male or Female." };
  if (!["Bike", "Motorbike", "Electric Motorbike", "Walk"].includes(s.permission)) {
    return { error: "Permission is not valid." };
  }
  return {
    value: {
      id: id.padStart(4, "0"),
      admission,
      nameEn,
      nameKh: String(s.nameKh || "").trim(),
      sex: s.sex,
      sexKh: s.sex === "Male" ? "ប្រុស" : "ស្រី",
      gradeLep: String(s.gradeLep || "").trim(),
      gradeKep: String(s.gradeKep || "").trim(),
      permission: s.permission,
      plate: String(s.plate || "").trim(),
      parentName: String(s.parentName || "").trim(),
      parentPhone: String(s.parentPhone || "").replace(/\D/g, ""),
      allowed: s.allowed !== false,
    },
  };
}

// Insert or update one student (keyed by ID).
export async function saveStudent(sql, v) {
  await sql`
    INSERT INTO students (id, admission, name_en, name_kh, sex, sex_kh, grade_lep, grade_kep,
                          permission, plate, parent_name, parent_phone, allowed, updated_at)
    VALUES (${v.id}, ${v.admission}, ${v.nameEn}, ${v.nameKh}, ${v.sex}, ${v.sexKh}, ${v.gradeLep},
            ${v.gradeKep}, ${v.permission}, ${v.plate}, ${v.parentName}, ${v.parentPhone}, ${v.allowed}, now())
    ON CONFLICT (id) DO UPDATE SET
      admission = EXCLUDED.admission, name_en = EXCLUDED.name_en, name_kh = EXCLUDED.name_kh,
      sex = EXCLUDED.sex, sex_kh = EXCLUDED.sex_kh, grade_lep = EXCLUDED.grade_lep,
      grade_kep = EXCLUDED.grade_kep, permission = EXCLUDED.permission, plate = EXCLUDED.plate,
      parent_name = EXCLUDED.parent_name, parent_phone = EXCLUDED.parent_phone,
      allowed = EXCLUDED.allowed, updated_at = now()`;
}

// Access check for the API routes. Requires API_TOKEN to be set on the server
// and sent as "Authorization: Bearer <token>". With no token configured, everything is refused.
export function authorized(req) {
  const expected = process.env.API_TOKEN;
  if (!expected) return false;
  const header = req.headers.authorization || "";
  return header === "Bearer " + expected;
}
