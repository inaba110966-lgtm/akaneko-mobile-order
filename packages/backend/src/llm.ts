import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";
import type { DraftItem, IllustrationRequest, MenuItem, RecommendResultItem } from "@mo/shared";

export interface ImageInput {
  data: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
}

/** 写真からメニューを読み取る処理の抽象（テストで差し替え可能） */
export interface MenuReader {
  readMenu(images: ImageInput[], existingCategories: string[]): Promise<DraftItem[]>;
  readRecommend(images: ImageInput[], existingItems: MenuItem[]): Promise<RecommendResultItem[]>;
  /** 画風サンプル（なくてもよい）に合わせて、メニューのイラストを SVG で描く */
  drawIllustration(req: IllustrationRequest, styleImages: ImageInput[], styleNote: string): Promise<string>;
}

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5";

const MenuSchema = z.object({
  items: z.array(
    z.object({
      name: z.string().describe("メニューに書かれている品名"),
      price: z.number().int().nullable().describe("税込価格（円）。読み取れなければ null"),
      description: z.string().describe("説明文。メニューに書かれていなければ空文字"),
      categoryName: z.string().describe("カテゴリ名（見出し）"),
    }),
  ),
});

const RecommendSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      price: z.number().int().nullable(),
      comment: z.string().describe("写真に書かれた推しポイント等。なければ空文字"),
      matchedItemId: z.string().nullable().describe("既存メニューの同じ品目のID。該当なしは null"),
    }),
  ),
});

const MENU_PROMPT = `あなたは飲食店のメニュー登録を手伝うアシスタントです。
添付された写真（メニュー表・黒板・お品書きなど）に載っている商品をすべて読み取り、構造化してください。

ルール:
- 写真に実際に書かれている品目だけを出力する。推測で品目を足さない。
- price は税込の円の整数。「¥780」「780円」→ 780。税抜表記しかない場合はその数字をそのまま使う。読めない・時価は null。
- 同じ品目でサイズ違い（並/大 など）は「品名（大）」のように別品目にする。
- categoryName はメニュー上の見出し（例: 焼き鳥、ドリンク、一品料理）。見出しがなければ内容から妥当なカテゴリ名を付ける。
- 既存カテゴリと意味が同じなら既存カテゴリ名をそのまま使う。
- 手書きの崩し字や略字は一般的な表記に直す（例: 生ビ→生ビール）。`;

const RECOMMEND_PROMPT = `あなたは飲食店の「本日のおすすめ」を登録するアシスタントです。
添付された写真（おすすめ黒板・手書きPOPなど）に載っているおすすめ品目をすべて読み取ってください。

ルール:
- 写真に書かれている品目だけを出力する。
- price は円の整数。読めない・書かれていない場合は null。
- 既存メニュー一覧の中に同じ品目（表記ゆれ含む）があれば、その id を matchedItemId に入れる。別の品目なら null。
  例: 「生ビ」と既存「生ビール」は同じ。「つくね（塩）」と既存「つくね」は同じとみなしてよい。
  ただし「本マグロ刺し」と既存「マグロ刺し」のように内容が違いうるものは、価格も参考に判断する。
- comment には写真に書かれている推しポイント（「旬！」「数量限定」等）を短く入れる。なければ空文字。`;

const IllustrationSchema = z.object({
  svg: z.string().describe("完成した SVG 全体（<svg ...> から </svg> まで）"),
});

const ILLUSTRATION_PROMPT = `あなたは飲食店のメニュー用イラストを描くイラストレーターです。
指定された料理・飲み物を、SVG のコードで1枚のイラストとして描いてください。

画風:
- 画像が添付されている場合は、それが「画風のサンプル」です。線の太さ・輪郭線の有無・色使い・影や質感・デフォルメの度合いをよく観察し、同じテイストで描く。サンプルの題材そのものは描かない。
- 画像がない場合は、あたたかい色合いのシンプルでかわいいフラットイラストにする。

SVG のルール:
- viewBox="0 0 400 400" の正方形。料理を中央に大きく、器やグラスも含めて描く。背景は淡い単色の円か角丸四角にする。
- 使ってよい要素は svg, g, path, circle, ellipse, rect, line, polyline, polygon, defs, linearGradient, radialGradient, stop, clipPath のみ。
- 文字(text)・画像(image)・フィルター・スクリプト・外部参照は使わない（使っても取り除かれる）。
- 見て何の料理かすぐ分かること。料理名・説明・カテゴリから、実際の見た目（食材、色、盛り付け、器）を具体的に思い浮かべて描く。
- 図形は意味のある単位で <g> にまとめ、path は滑らかな曲線にする。`;

export class ClaudeMenuReader implements MenuReader {
  private client: Anthropic;

  constructor(apiKey?: string) {
    this.client = new Anthropic(apiKey ? { apiKey } : {});
  }

  private imageBlocks(images: ImageInput[]): Anthropic.Beta.BetaImageBlockParam[] {
    return images.map((img) => ({
      type: "image",
      source: { type: "base64", media_type: img.mediaType, data: img.data.toString("base64") },
    }));
  }

  private async parse<T extends z.ZodType>(
    schema: T,
    system: string,
    content: Anthropic.Beta.BetaContentBlockParam[],
    effort: "medium" | "high" = "medium",
  ): Promise<z.infer<T>> {
    const res = await this.client.beta.messages
      .parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: betaZodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content }],
      })
      .catch((e: unknown) => {
        throw friendlyError(e);
      });
    if (res.stop_reason === "refusal") {
      throw new Error("写真を読み取れませんでした（AIが処理を拒否しました）");
    }
    if (res.stop_reason === "max_tokens") {
      throw new Error("品目が多すぎて読み取りきれませんでした。写真を分けて登録してください");
    }
    if (!res.parsed_output) {
      throw new Error("写真の読み取り結果を解析できませんでした");
    }
    return res.parsed_output as z.infer<T>;
  }

  async drawIllustration(req: IllustrationRequest, styleImages: ImageInput[], styleNote: string): Promise<string> {
    const out = await this.parse(
      IllustrationSchema,
      ILLUSTRATION_PROMPT,
      [
        ...this.imageBlocks(styleImages),
        {
          type: "text",
          text: [
            styleImages.length ? `上の${styleImages.length}枚が画風のサンプルです。` : "画風のサンプルはありません。",
            styleNote ? `画風の補足: ${styleNote}` : "",
            `描く料理: ${req.name}`,
            req.categoryName ? `カテゴリ: ${req.categoryName}` : "",
            req.description ? `説明: ${req.description}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
      "high",
    );
    return out.svg;
  }

  async readMenu(images: ImageInput[], existingCategories: string[]): Promise<DraftItem[]> {
    const out = await this.parse(MenuSchema, MENU_PROMPT, [
      ...this.imageBlocks(images),
      {
        type: "text",
        text: `既存カテゴリ: ${existingCategories.length ? existingCategories.join("、") : "（なし）"}\n写真のメニューを読み取ってください。`,
      },
    ]);
    return out.items;
  }

  async readRecommend(images: ImageInput[], existingItems: MenuItem[]): Promise<RecommendResultItem[]> {
    const list = existingItems
      .filter((i) => !i.createdByRecommend)
      .map((i) => ({ id: i.id, name: i.name, price: i.price }));
    const out = await this.parse(RecommendSchema, RECOMMEND_PROMPT, [
      ...this.imageBlocks(images),
      {
        type: "text",
        text: `既存メニュー一覧(JSON):\n${JSON.stringify(list)}\n\n写真のおすすめを読み取ってください。`,
      },
    ]);
    return out.items;
  }
}

function friendlyError(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error("LLMのAPIキーが正しくありません");
  if (e instanceof Anthropic.RateLimitError) return new Error("AIの利用が混み合っています。少し待って再度お試しください");
  if (e instanceof Anthropic.BadRequestError) return new Error(`写真を送信できませんでした: ${e.message}`);
  if (e instanceof Anthropic.APIError) return new Error(`AIの呼び出しに失敗しました (${e.status ?? "network"})`);
  return e instanceof Error ? e : new Error(String(e));
}
