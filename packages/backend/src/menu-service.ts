import type { Category, DraftItem, MenuItem, RecommendResultItem } from "@mo/shared";
import type { AppContext } from "./context.js";
import { newId, normalizeName, nowIso } from "./util.js";

export const RECOMMEND_CATEGORY_NAME = "本日のおすすめ";

async function ensureCategory(ctx: AppContext, cats: Category[], name: string, sortOrder?: number) {
  const key = normalizeName(name);
  let cat = cats.find((c) => normalizeName(c.name) === key);
  if (!cat) {
    cat = {
      id: newId(),
      name: name.trim() || "その他",
      sortOrder: sortOrder ?? (cats.length ? Math.max(...cats.map((c) => c.sortOrder)) + 1 : 0),
    };
    cats.push(cat);
    await ctx.repo.putCategory(cat);
  }
  return cat;
}

/** 写真から読み取った候補をメニューに登録する。同名の既存品目は価格・説明を更新する。 */
export async function commitDraftItems(ctx: AppContext, drafts: DraftItem[]) {
  const cats = await ctx.repo.listCategories();
  const items = await ctx.repo.listItems();
  let created = 0;
  let updated = 0;
  for (const d of drafts) {
    const name = d.name.trim();
    if (!name) continue;
    const cat = await ensureCategory(ctx, cats, d.categoryName || "その他");
    const existing = items.find((i) => !i.createdByRecommend && normalizeName(i.name) === normalizeName(name));
    if (existing) {
      existing.price = d.price ?? existing.price;
      existing.description = d.description || existing.description;
      existing.categoryId = cat.id;
      existing.updatedAt = nowIso();
      await ctx.repo.putItem(existing);
      updated++;
    } else {
      const inCat = items.filter((i) => i.categoryId === cat.id);
      const item: MenuItem = {
        id: newId(),
        categoryId: cat.id,
        name,
        price: d.price ?? 0,
        description: d.description ?? "",
        soldOut: false,
        // 価格が読めなかった品目は確認されるまで非表示にしておく
        hidden: d.price == null,
        recommended: false,
        sortOrder: inCat.length ? Math.max(...inCat.map((i) => i.sortOrder)) + 1 : 0,
        updatedAt: nowIso(),
      };
      items.push(item);
      await ctx.repo.putItem(item);
      created++;
    }
  }
  return { created, updated };
}

export interface ApplyRecommendResult {
  matched: string[];
  created: string[];
  hiddenNoPrice: string[];
}

/**
 * おすすめを入れ替える。
 * - 既存メニューと一致したものは recommended=true
 * - 一致しないものは「本日のおすすめ」カテゴリに品目を作る（前回作ったものは再利用）
 * - 前回のおすすめは外し、前回自動作成した品目で今回含まれないものは削除
 */
export async function applyRecommend(ctx: AppContext, recs: RecommendResultItem[]): Promise<ApplyRecommendResult> {
  const items = await ctx.repo.listItems();
  const cats = await ctx.repo.listCategories();
  const byId = new Map(items.map((i) => [i.id, i]));
  const result: ApplyRecommendResult = { matched: [], created: [], hiddenNoPrice: [] };
  const touched = new Set<string>();

  let order = 0;
  for (const r of recs) {
    const name = r.name.trim();
    if (!name) continue;
    const matched = r.matchedItemId ? byId.get(r.matchedItemId) : undefined;
    let target: MenuItem | undefined =
      matched && !matched.createdByRecommend
        ? matched
        : // ID が無い/不正でも、名前が完全一致する既存品目があればそれを使う
          items.find((i) => !i.createdByRecommend && normalizeName(i.name) === normalizeName(name));

    if (target) {
      result.matched.push(target.name);
    } else {
      target = items.find((i) => i.createdByRecommend && normalizeName(i.name) === normalizeName(name));
      if (!target) {
        const cat = await ensureCategory(ctx, cats, RECOMMEND_CATEGORY_NAME, -1);
        target = {
          id: newId(),
          categoryId: cat.id,
          name,
          price: r.price ?? 0,
          description: "",
          soldOut: false,
          hidden: false,
          recommended: true,
          createdByRecommend: true,
          sortOrder: 0,
          updatedAt: nowIso(),
        };
        items.push(target);
        byId.set(target.id, target);
      }
      if (r.price != null) target.price = r.price;
      target.hidden = r.price == null && !target.price;
      if (target.hidden) result.hiddenNoPrice.push(name);
      result.created.push(name);
    }
    target.recommended = true;
    target.recommendComment = r.comment || undefined;
    target.sortOrder = target.createdByRecommend ? order : target.sortOrder;
    target.updatedAt = nowIso();
    touched.add(target.id);
    order++;
  }

  for (const item of items) {
    if (touched.has(item.id)) {
      await ctx.repo.putItem(item);
    } else if (item.createdByRecommend) {
      await ctx.repo.deleteItem(item.id);
    } else if (item.recommended) {
      item.recommended = false;
      item.recommendComment = undefined;
      item.updatedAt = nowIso();
      await ctx.repo.putItem(item);
    }
  }
  return result;
}
