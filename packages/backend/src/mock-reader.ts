import type { DraftItem, MenuItem, RecommendResultItem } from "@mo/shared";
import type { MenuReader } from "./llm.js";
import { normalizeName } from "./util.js";

/** MOCK_LLM=1 のときに使う、APIキーなしで画面を試すための読み取り結果 */
export class MockMenuReader implements MenuReader {
  async readMenu(): Promise<DraftItem[]> {
    await new Promise((r) => setTimeout(r, 1500));
    return [
      { categoryName: "ドリンク", name: "生ビール（中）", price: 600, description: "" },
      { categoryName: "ドリンク", name: "ハイボール", price: 500, description: "" },
      { categoryName: "ドリンク", name: "レモンサワー", price: 480, description: "自家製レモン" },
      { categoryName: "焼き鳥", name: "ねぎま", price: 180, description: "塩・タレ" },
      { categoryName: "焼き鳥", name: "つくね", price: 220, description: "卵黄付き" },
      { categoryName: "焼き鳥", name: "皮", price: 160, description: "" },
      { categoryName: "一品料理", name: "だし巻き玉子", price: 480, description: "" },
      { categoryName: "一品料理", name: "鶏の唐揚げ", price: 580, description: "5個" },
      { categoryName: "一品料理", name: "刺身盛り合わせ", price: null, description: "時価" },
    ];
  }

  async readRecommend(_: unknown, existing: MenuItem[]): Promise<RecommendResultItem[]> {
    await new Promise((r) => setTimeout(r, 1500));
    const find = (n: string) => existing.find((i) => normalizeName(i.name).includes(normalizeName(n)))?.id ?? null;
    return [
      { name: "つくね", price: 220, comment: "名物！", matchedItemId: find("つくね") },
      { name: "秋刀魚の塩焼き", price: 780, comment: "旬の脂のり", matchedItemId: null },
      { name: "白子ポン酢", price: 680, comment: "数量限定", matchedItemId: null },
    ];
  }
}
