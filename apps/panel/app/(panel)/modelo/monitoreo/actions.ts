"use server";
import { revalidatePath } from "next/cache";
import { monitoringSnapshot } from "@huequitas/core";
import { requireAdmin } from "@/lib/auth";

export async function snapshotAction() {
  await requireAdmin();
  await monitoringSnapshot();
  revalidatePath("/modelo/monitoreo");
}
