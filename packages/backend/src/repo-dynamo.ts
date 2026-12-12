import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import type { Category, ImportJob, MenuItem, Order, StoreSettings, Table } from "@mo/shared";
import { DEFAULT_SETTINGS, type Repo } from "./repo.js";

/**
 * シングルテーブル設計
 *  PK=STORE        SK=SETTINGS | CATEGORY#id | ITEM#id | TABLE#id
 *  PK=ORDER#YYYYMMDD SK=id
 *  PK=JOB#id       SK=JOB   (ttl で自動削除)
 */
export class DynamoRepo implements Repo {
  private doc: DynamoDBDocumentClient;

  constructor(private tableName: string) {
    this.doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  private async get<T>(pk: string, sk: string): Promise<T | undefined> {
    const r = await this.doc.send(new GetCommand({ TableName: this.tableName, Key: { pk, sk } }));
    return r.Item ? strip<T>(r.Item) : undefined;
  }

  private async put(pk: string, sk: string, value: object) {
    await this.doc.send(new PutCommand({ TableName: this.tableName, Item: { ...value, pk, sk } }));
  }

  private async del(pk: string, sk: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.tableName, Key: { pk, sk } }));
  }

  private async query<T>(pk: string, skPrefix?: string): Promise<T[]> {
    const out: T[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: skPrefix ? "pk = :pk AND begins_with(sk, :sk)" : "pk = :pk",
          ExpressionAttributeValues: skPrefix ? { ":pk": pk, ":sk": skPrefix } : { ":pk": pk },
          ExclusiveStartKey: start,
        }),
      );
      for (const i of r.Items ?? []) out.push(strip<T>(i));
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  }

  async getSettings() {
    return { ...DEFAULT_SETTINGS, ...(await this.get<StoreSettings>("STORE", "SETTINGS")) };
  }
  putSettings(s: StoreSettings) {
    return this.put("STORE", "SETTINGS", s);
  }

  listCategories() {
    return this.query<Category>("STORE", "CATEGORY#");
  }
  putCategory(c: Category) {
    return this.put("STORE", `CATEGORY#${c.id}`, c);
  }
  deleteCategory(id: string) {
    return this.del("STORE", `CATEGORY#${id}`);
  }

  listItems() {
    return this.query<MenuItem>("STORE", "ITEM#");
  }
  getItem(id: string) {
    return this.get<MenuItem>("STORE", `ITEM#${id}`);
  }
  putItem(i: MenuItem) {
    return this.put("STORE", `ITEM#${i.id}`, i);
  }
  deleteItem(id: string) {
    return this.del("STORE", `ITEM#${id}`);
  }

  listTables() {
    return this.query<Table>("STORE", "TABLE#");
  }
  getTable(id: string) {
    return this.get<Table>("STORE", `TABLE#${id}`);
  }
  putTable(t: Table) {
    return this.put("STORE", `TABLE#${t.id}`, t);
  }
  deleteTable(id: string) {
    return this.del("STORE", `TABLE#${id}`);
  }

  putOrder(o: Order) {
    return this.put(`ORDER#${o.id.slice(0, 8)}`, o.id, o);
  }
  getOrder(id: string) {
    return this.get<Order>(`ORDER#${id.slice(0, 8)}`, id);
  }
  async listOrders(days: string[]) {
    const lists = await Promise.all(days.map((d) => this.query<Order>(`ORDER#${d}`)));
    return lists.flat();
  }

  putJob(j: ImportJob) {
    return this.put(`JOB#${j.id}`, "JOB", j);
  }
  getJob(id: string) {
    return this.get<ImportJob>(`JOB#${id}`, "JOB");
  }
}

function strip<T>(item: Record<string, unknown>): T {
  const { pk: _pk, sk: _sk, ...rest } = item;
  return rest as T;
}
