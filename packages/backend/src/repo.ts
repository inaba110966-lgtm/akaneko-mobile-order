import fs from "node:fs";
import path from "node:path";
import type { Category, ImportJob, MenuItem, Order, StoreSettings, Table } from "@mo/shared";

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: "あかねこ",
  ordersPaused: false,
  autoApplyRecommend: true,
  illustrationStyleKeys: [],
  illustrationStyleNote: "",
};

/** データストアの抽象。本番は DynamoDB、ローカルは JSON ファイル。 */
export interface Repo {
  getSettings(): Promise<StoreSettings>;
  putSettings(s: StoreSettings): Promise<void>;

  listCategories(): Promise<Category[]>;
  putCategory(c: Category): Promise<void>;
  deleteCategory(id: string): Promise<void>;

  listItems(): Promise<MenuItem[]>;
  getItem(id: string): Promise<MenuItem | undefined>;
  putItem(i: MenuItem): Promise<void>;
  deleteItem(id: string): Promise<void>;

  listTables(): Promise<Table[]>;
  getTable(id: string): Promise<Table | undefined>;
  putTable(t: Table): Promise<void>;
  deleteTable(id: string): Promise<void>;

  putOrder(o: Order): Promise<void>;
  getOrder(id: string): Promise<Order | undefined>;
  /** 営業日（YYYYMMDD, JST）ごとの注文一覧 */
  listOrders(days: string[]): Promise<Order[]>;

  putJob(j: ImportJob): Promise<void>;
  getJob(id: string): Promise<ImportJob | undefined>;
}

interface Db {
  settings?: StoreSettings;
  categories: Record<string, Category>;
  items: Record<string, MenuItem>;
  tables: Record<string, Table>;
  orders: Record<string, Order>;
  jobs: Record<string, ImportJob>;
}

/** ローカル開発・テスト用。file を渡すと JSON に永続化する。 */
export class MemoryRepo implements Repo {
  private db: Db = { categories: {}, items: {}, tables: {}, orders: {}, jobs: {} };

  constructor(private file?: string) {
    if (file && fs.existsSync(file)) {
      this.db = { ...this.db, ...JSON.parse(fs.readFileSync(file, "utf8")) };
    }
  }

  private save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.db, null, 2));
  }

  private clone<T>(v: T): T {
    return v === undefined ? v : structuredClone(v);
  }

  async getSettings() {
    return { ...DEFAULT_SETTINGS, ...this.db.settings };
  }
  async putSettings(s: StoreSettings) {
    this.db.settings = s;
    this.save();
  }

  async listCategories() {
    return Object.values(this.db.categories).map((c) => this.clone(c));
  }
  async putCategory(c: Category) {
    this.db.categories[c.id] = this.clone(c);
    this.save();
  }
  async deleteCategory(id: string) {
    delete this.db.categories[id];
    this.save();
  }

  async listItems() {
    return Object.values(this.db.items).map((i) => this.clone(i));
  }
  async getItem(id: string) {
    return this.clone(this.db.items[id]);
  }
  async putItem(i: MenuItem) {
    this.db.items[i.id] = this.clone(i);
    this.save();
  }
  async deleteItem(id: string) {
    delete this.db.items[id];
    this.save();
  }

  async listTables() {
    return Object.values(this.db.tables).map((t) => this.clone(t));
  }
  async getTable(id: string) {
    return this.clone(this.db.tables[id]);
  }
  async putTable(t: Table) {
    this.db.tables[t.id] = this.clone(t);
    this.save();
  }
  async deleteTable(id: string) {
    delete this.db.tables[id];
    this.save();
  }

  async putOrder(o: Order) {
    this.db.orders[o.id] = this.clone(o);
    this.save();
  }
  async getOrder(id: string) {
    return this.clone(this.db.orders[id]);
  }
  async listOrders(days: string[]) {
    return Object.values(this.db.orders)
      .filter((o) => days.includes(o.id.slice(0, 8)))
      .map((o) => this.clone(o));
  }

  async putJob(j: ImportJob) {
    this.db.jobs[j.id] = this.clone(j);
    this.save();
  }
  async getJob(id: string) {
    return this.clone(this.db.jobs[id]);
  }
}
