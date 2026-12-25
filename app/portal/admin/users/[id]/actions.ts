"use server";

import { requireAdmin } from "@/lib/supabase/auth-helpers";
import { revalidatePath } from "next/cache";
import { ROLES, STATUSES } from "../options";

type Field = "role" | "status" | "manager_id";
type Value = string | null;

async function change(userId: string, field: Field, next: Value, expected: Value) {
  const { supabase } = await requireAdmin();
  if (field === "manager_id") {
    if (next === userId) return { error: "Eine Person kann sich nicht selbst betreuen." };
    if (next !== null) {
      const { data: mgr, error } = await supabase.from("profiles").select("id")
        .eq("id", next).in("role", ["manager", "admin"]).eq("status", "active").maybeSingle();
      if (error || !mgr) return { error: "Aktive Betreuung nicht gefunden." };
    }
  } else {
    const allowed: readonly string[] = field === "role" ? ROLES : STATUSES;
    if (!next || !expected || !allowed.includes(next) || !allowed.includes(expected)) {
      return { error: "Ungültige Rolle oder ungültiger Status." };
    }
  }

  // Abgleich mit der angezeigten Fassung, auch bei bisher fehlender Betreuung.
  const query = supabase.from("profiles").update({ [field]: next }).eq("id", userId);
  const guarded = expected === null ? query.is(field, null) : query.eq(field, expected);
  const { data, error } = await guarded.select("id, role, status, manager_id").maybeSingle();
  if (error || !data || data.id !== userId || data[field] !== next) {
    return { error: "Änderung nicht bestätigt. Bitte den aktuellen Stand neu laden." };
  }
  revalidatePath(`/portal/admin/users/${userId}`);
  revalidatePath("/portal/admin/users");
  revalidatePath("/portal/admin/pending");
  revalidatePath("/portal/admin");
  return { success: true };
}

export async function updateUserRole(userId: string, role: string, expected: string) {
  return change(userId, "role", role, expected);
}

export async function updateUserStatus(userId: string, status: string, expected: string) {
  return change(userId, "status", status, expected);
}

export async function updateUserManager(userId: string, managerId: Value, expected: Value) {
  return change(userId, "manager_id", managerId, expected);
}
