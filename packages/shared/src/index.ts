// フロント・バックエンド共通の型定義

export interface StoreSettings {
  storeName: string;
  /** 注文受付を一時停止する */
  ordersPaused: boolean;
  /** おすすめ写真の読み取り結果を確認なしで即反映する */
  autoApplyRecommend: boolean;
  /** イラスト生成の画風サンプル（アップロード済み画像のキー、最大3枚） */
  illustrationStyleKeys: string[];
  /** イラストの画風についての補足（例: 「やわらかい水彩風」） */
  illustrationStyleNote: string;
}

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  /** 税込価格（円） */
  price: number;
  description: string;
  imageKey?: string;
  /** 品切れ */
  soldOut: boolean;
  /** 非表示（メニューに出さない） */
  hidden: boolean;
  /** おすすめ */
  recommended: boolean;
  /** おすすめの一言コメント */
  recommendComment?: string;
  /** おすすめ写真から自動で作られた品目（次回のおすすめ更新で外れたら削除） */
  createdByRecommend?: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface Table {
  id: string;
  name: string;
  sortOrder: number;
}

export type OrderStatus = "new" | "cooking" | "served" | "cancelled";

export interface OrderLine {
  itemId: string;
  name: string;
  price: number;
  qty: number;
}

export interface Order {
  id: string;
  tableId: string;
  tableName: string;
  lines: OrderLine[];
  note: string;
  total: number;
  status: OrderStatus;
  paid: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 写真読み取りで得られたメニュー候補 */
export interface DraftItem {
  name: string;
  price: number | null;
  description: string;
  categoryName: string;
}

export interface RecommendResultItem {
  name: string;
  price: number | null;
  comment: string;
  /** 既存メニューと一致した場合のID */
  matchedItemId: string | null;
}

export type JobType = "menu" | "recommend" | "illustration";
export type JobStatus = "queued" | "running" | "done" | "error";

export interface ImportJob {
  id: string;
  type: JobType;
  imageKeys: string[];
  status: JobStatus;
  error?: string;
  /** menu: 読み取った候補 */
  draftItems?: DraftItem[];
  /** recommend: 読み取ったおすすめ */
  recommendItems?: RecommendResultItem[];
  /** recommend: すでに反映済みか */
  applied?: boolean;
  /** illustration: 描く対象 */
  illustrationRequest?: IllustrationRequest;
  /** illustration: 生成された SVG の保存キー */
  illustrationKey?: string;
  createdAt: string;
  updatedAt: string;
  ttl?: number;
}

/** お客様向けメニュー */
export interface PublicMenu {
  storeName: string;
  ordersPaused: boolean;
  categories: Category[];
  items: MenuItem[];
}

export interface IllustrationRequest {
  name: string;
  description: string;
  categoryName: string;
}
