import type { DraftItem, IllustrationRequest, MenuItem, RecommendResultItem } from "@mo/shared";
import type { MenuReader } from "./llm.js";
import { normalizeName } from "./util.js";

/** MOCK_LLM=1 のときに使う、APIキーなしで画面を試すための読み取り結果 */
export class MockMenuReader implements MenuReader {
  async drawIllustration(req: IllustrationRequest): Promise<string> {
    await new Promise((r) => setTimeout(r, 1500));
    const hue = [...req.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect x="20" y="20" width="360" height="360" rx="40" fill="hsl(${hue} 70% 92%)"/><ellipse cx="200" cy="250" rx="140" ry="40" fill="#fff" stroke="#8a6d4b" stroke-width="6"/><path d="M90 240 Q200 90 310 240 Z" fill="hsl(${hue} 65% 55%)" stroke="#5a3d1e" stroke-width="6"/><circle cx="160" cy="210" r="14" fill="hsl(${(hue + 40) % 360} 80% 70%)"/><circle cx="230" cy="190" r="10" fill="hsl(${(hue + 80) % 360} 80% 70%)"/></svg>`;
  }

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
