"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Supabase,
} from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";
import { readSeen } from "@/core/seen";
import { ALLERGEN_KINDS, INGREDIENT_SOURCES, isAllergenKey } from "./constants";
import { readIngredientForm } from "./format";

const NS = "allergens";
const MANAGE = {
  namespace: NS,
  module: "allergens" as const,
  permissions: ["allergens.manage" as const],
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const optionalId = z.union([z.uuid(), z.literal("")]).transform((v) => v || null);
const get = (fd: FormData, key: string) => fd.get(key) ?? "";

/** A read that fails is an error to show, not a record that is missing. */
async function isOurs(
  supabase: Supabase,
  table: "allergen_ingredients" | "allergen_recipes",
  id: string,
  org: string,
) {
  const { data, error } = await supabase
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle();
  if (error) await throwDbError(error);
  return Boolean(data);
}

// Suppliers -------------------------------------------------------------------

const supplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contact: optionalText(200),
  notes: optionalText(1000),
});

export async function addSupplier(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = supplierSchema.safeParse({
      name: get(fd, "name"),
      contact: get(fd, "contact"),
      notes: get(fd, "notes"),
    });
    if (!parsed.success) throw new ActionError(t("errors.supplierName"));
    const { error } = await supabase
      .from("allergen_suppliers")
      .insert({ organisation_id: ws.organisation.id, ...parsed.data });
    if (error) await throwDbError(error);
    return { message: t("suppliers.added") };
  });
}

export async function archiveSupplier(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("supplierId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("allergen_suppliers")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("suppliers.archived") };
  });
}

// Ingredients -----------------------------------------------------------------

const ingredientSchema = z.object({
  name: z.string().trim().min(2).max(120),
  supplierId: optionalId,
  productCode: optionalText(60),
  source: z.union([z.enum(INGREDIENT_SOURCES), z.literal("")]).transform((v) => v || null),
});

export async function addIngredient(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(fd, MANAGE, async ({ ws, supabase, t, base }) => {
    const parsed = ingredientSchema.safeParse({
      name: get(fd, "name"),
      supplierId: get(fd, "supplierId"),
      productCode: get(fd, "productCode"),
      source: get(fd, "source"),
    });
    if (!parsed.success) throw new ActionError(t("errors.ingredientName"));
    const d = parsed.data;
    const { data, error } = await supabase
      .from("allergen_ingredients")
      .insert({
        organisation_id: ws.organisation.id,
        name: d.name,
        supplier_id: d.supplierId,
        product_code: d.productCode,
        source: d.source,
      })
      .select("id")
      .single();
    if (error) await throwDbError(error);
    destination = `${base}/allergens/ingredients/${data!.id}`;
  });
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function updateIngredient(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("ingredientId"));
    const parsed = ingredientSchema.extend({ ingredientsText: optionalText(4000) }).safeParse({
      name: get(fd, "name"),
      supplierId: get(fd, "supplierId"),
      productCode: get(fd, "productCode"),
      source: get(fd, "source"),
      ingredientsText: get(fd, "ingredientsText"),
    });
    if (!id.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.ingredientName"));
    const d = parsed.data;
    if (!(await isOurs(supabase, "allergen_ingredients", id.data, ws.organisation.id)))
      return invalidInput();
    const { error } = await supabase.rpc("allergen_update_ingredient", {
      p_ingredient: id.data,
      p_details: {
        name: d.name,
        supplier_id: d.supplierId,
        product_code: d.productCode,
        source: d.source,
        ingredients_text: d.ingredientsText,
      },
      p_seen: readSeen(fd),
    });
    if (error) await throwDbError(error);
  });
}

export async function setIngredientSpec(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("ingredientId"));
    if (!id.success) return invalidInput();
    const path = String(fd.get("specPath") ?? "");
    const prefix = `${ws.organisation.id}/${id.data}/`;
    // Only a file in this ingredient's own folder (written by the upload policy).
    if (
      path &&
      (!path.startsWith(prefix) ||
        !/^[0-9a-f-]+\.(pdf|jpg|png|webp)$/.test(path.slice(prefix.length)))
    )
      return invalidInput();
    const { data: before, error: readError } = await supabase
      .from("allergen_ingredients")
      .select("spec_path")
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle();
    if (readError) await throwDbError(readError);
    if (!before) return invalidInput();
    const old = before.spec_path;
    const update = supabase
      .from("allergen_ingredients")
      .update({ spec_path: path || null })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    // Only if the sheet is still the one just read, so two people cannot leave a file behind.
    const { data: saved, error } = await (
      old === null ? update.is("spec_path", null) : update.eq("spec_path", old)
    ).select("id");
    if (error) await throwDbError(error);
    if (!saved?.length) throw new ActionError(t("ingredient.specChanged"));
    if (old && old !== path && old.startsWith(prefix)) {
      // Best effort: the storage policy only allows a file no ingredient refers to.
      const { data: removed, error: storageError } = await supabase.storage
        .from("allergen-specs")
        .remove([old]);
      if (storageError || !removed?.length) console.error("[allergens] spec sheet clean-up failed");
    }
    return { message: path ? t("ingredient.specSaved") : t("ingredient.specRemoved") };
  });
}

export async function saveIngredientAllergens(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("ingredientId"));
    if (!id.success) return invalidInput();
    const items = readIngredientForm(fd);
    for (const item of items) {
      const allowed = ALLERGEN_KINDS[item.key] ?? [];
      if (item.kinds.some((k) => !allowed.includes(k))) return invalidInput();
      if (item.status === "contains" && allowed.length && !item.kinds.length)
        throw new ActionError(t("errors.chooseKind", { allergen: t(`names.${item.key}`) }));
      if (item.status === "may_contain" && !item.note)
        throw new ActionError(t("errors.mayContainReason", { allergen: t(`names.${item.key}`) }));
      if (item.note.length > 300) throw new ActionError(t("errors.noteLength"));
    }
    if (!(await isOurs(supabase, "allergen_ingredients", id.data, ws.organisation.id)))
      return invalidInput();
    const { error } = await supabase.rpc("allergen_save_ingredient", {
      p_ingredient: id.data,
      p_items: items,
      p_seen: readSeen(fd),
    });
    if (error) await throwDbError(error);
    return { message: t("ingredient.allergensSaved") };
  });
}

export async function archiveIngredient(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(fd, MANAGE, async ({ ws, supabase, base }) => {
    const id = uuidSchema.safeParse(fd.get("ingredientId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("allergen_ingredients")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    destination = `${base}/allergens/ingredients`;
  });
  if (destination && result.status === "success") redirect(destination);
  return result;
}

// Recipes and dishes ---------------------------------------------------------

const recipeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: optionalText(60),
  description: optionalText(500),
});

export async function addRecipe(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(fd, MANAGE, async ({ ws, supabase, t, base }) => {
    const parsed = recipeSchema.safeParse({
      name: get(fd, "name"),
      category: get(fd, "category"),
      description: get(fd, "description"),
    });
    if (!parsed.success) throw new ActionError(t("errors.recipeName"));
    const { data, error } = await supabase
      .from("allergen_recipes")
      .insert({
        organisation_id: ws.organisation.id,
        ...parsed.data,
        is_sub_recipe: fd.get("isSubRecipe") === "on",
      })
      .select("id")
      .single();
    if (error) await throwDbError(error);
    destination = `${base}/allergens/dishes/${data!.id}`;
  });
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function updateRecipe(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("recipeId"));
    const parsed = recipeSchema.safeParse({
      name: get(fd, "name"),
      category: get(fd, "category"),
      description: get(fd, "description"),
    });
    if (!id.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.recipeName"));
    if (!(await isOurs(supabase, "allergen_recipes", id.data, ws.organisation.id)))
      return invalidInput();
    const { error } = await supabase.rpc("allergen_update_recipe", {
      p_recipe: id.data,
      p_details: parsed.data,
      p_seen: readSeen(fd),
    });
    if (error) await throwDbError(error);
  });
}

export async function archiveRecipe(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(fd, MANAGE, async ({ ws, supabase, base }) => {
    const id = uuidSchema.safeParse(fd.get("recipeId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("allergen_recipes")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    destination = `${base}/allergens/dishes`;
  });
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function addRecipeItem(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const recipeId = uuidSchema.safeParse(fd.get("recipeId"));
    const item = String(fd.get("item") ?? "");
    const ref = uuidSchema.safeParse(item.slice(2));
    const component = optionalText(60).safeParse(get(fd, "component"));
    if (!recipeId.success || !component.success) return invalidInput();
    if (!ref.success || !["i:", "r:"].includes(item.slice(0, 2)))
      throw new ActionError(t("errors.chooseItem"));
    const isIngredient = item.startsWith("i:");
    const { error } = await supabase.from("allergen_recipe_items").insert({
      organisation_id: ws.organisation.id,
      recipe_id: recipeId.data,
      ingredient_id: isIngredient ? ref.data : null,
      sub_recipe_id: isIngredient ? null : ref.data,
      component: component.data,
    });
    if (error) await throwDbError(error);
    return { message: t("recipe.itemAdded") };
  });
}

export async function removeRecipeItem(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("itemId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("allergen_recipe_items")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("recipe.itemRemoved") };
  });
}

export async function saveCrossContact(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const recipeId = uuidSchema.safeParse(fd.get("recipeId"));
    const key = String(fd.get("allergenKey") ?? "");
    const note = String(fd.get("note") ?? "").trim();
    if (!recipeId.success || !isAllergenKey(key)) throw new ActionError(t("errors.chooseAllergen"));
    // The form lists the named cereals and nuts together; keep only those that
    // belong to the chosen allergen.
    const kinds = fd
      .getAll("kinds")
      .filter((v): v is string => typeof v === "string" && (ALLERGEN_KINDS[key] ?? []).includes(v));
    if (note.length < 3 || note.length > 300) throw new ActionError(t("errors.crossContactReason"));
    if (!(await isOurs(supabase, "allergen_recipes", recipeId.data, ws.organisation.id)))
      return invalidInput();
    const { error } = await supabase.rpc("allergen_write_cross_contact", {
      p_recipe: recipeId.data,
      p_allergen: key,
      p_kinds: kinds,
      p_note: note,
      p_seen: readSeen(fd),
    });
    if (error) await throwDbError(error);
    return { message: t("recipe.crossContactSaved") };
  });
}

export async function removeCrossContact(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const recipeId = uuidSchema.safeParse(fd.get("recipeId"));
    const key = String(fd.get("allergenKey") ?? "");
    if (!recipeId.success || !isAllergenKey(key)) return invalidInput();
    if (!(await isOurs(supabase, "allergen_recipes", recipeId.data, ws.organisation.id)))
      return invalidInput();
    const { error } = await supabase.rpc("allergen_write_cross_contact", {
      p_recipe: recipeId.data,
      p_allergen: key,
      p_kinds: null,
      p_note: null,
      p_seen: readSeen(fd),
      p_remove: true,
    });
    if (error) await throwDbError(error);
    return { message: t("recipe.crossContactRemoved") };
  });
}

// Approval and reading ----------------------------------------------------------

export async function approveDish(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "allergens", permissions: ["allergens.approve"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("recipeId"));
      const note = optionalText(500).safeParse(get(fd, "note"));
      if (!id.success || !note.success) return invalidInput();
      // A person must confirm they checked it: approval is never automatic.
      if (fd.get("confirm") !== "on") throw new ActionError(t("errors.confirmApproval"));
      if (!(await isOurs(supabase, "allergen_recipes", id.data, ws.organisation.id)))
        return invalidInput();
      const { data, error } = await supabase.rpc("allergen_approve", {
        p_recipe: id.data,
        p_note: note.data,
        p_expected: typeof fd.get("expected") === "string" ? (fd.get("expected") as string) : null,
      });
      if (error) await throwDbError(error);
      return { message: t("approval.approved", { number: data ?? 1 }) };
    },
  );
}

export async function acknowledgeDish(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "allergens" }, async ({ ws, supabase, t }) => {
    const ids = fd
      .getAll("versionId")
      .filter((v): v is string => typeof v === "string" && uuidSchema.safeParse(v).success);
    if (!ids.length || ids.length > 200) return invalidInput();
    const { error } = await supabase.from("allergen_acknowledgements").upsert(
      ids.map((version_id) => ({ organisation_id: ws.organisation.id, version_id })),
      { onConflict: "version_id,user_id", ignoreDuplicates: true },
    );
    if (error) await throwDbError(error);
    return { message: t("lookup.confirmed") };
  });
}

// Staff menus -------------------------------------------------------------------
// Named lists of dishes that narrow the staff Allergy check. Staff-facing only.

const menuSchema = z.object({
  menuId: optionalId,
  name: z.string().trim().min(2).max(60),
  dishes: z.array(z.uuid()).max(500),
});

export async function saveMenu(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = menuSchema.safeParse({
      menuId: get(fd, "menuId"),
      name: get(fd, "name"),
      dishes: fd.getAll("dish"),
    });
    if (!parsed.success) throw new ActionError(t("menus.nameError"));
    const { error } = await supabase.rpc("allergen_menu_save", {
      p_org: ws.organisation.id,
      p_menu: parsed.data.menuId,
      p_name: parsed.data.name,
      p_recipes: parsed.data.dishes,
      p_seen: readSeen(fd),
    });
    if (error) await throwDbError(error);
    return { message: parsed.data.menuId ? t("menus.saved") : t("menus.added") };
  });
}

export async function archiveMenu(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("menuId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("allergen_menu_archive", {
      p_org: ws.organisation.id,
      p_menu: id.data,
    });
    if (error) await throwDbError(error);
    return { message: t("menus.archived") };
  });
}
