import type { ImportJob } from "@mo/shared";
import type { AppContext } from "./context.js";
import type { ImageInput } from "./llm.js";
import { applyRecommend } from "./menu-service.js";
import { sanitizeSvg } from "./svg.js";
import { bySort, jstDay, newId, nowIso } from "./util.js";

/** 写真読み取りジョブを実行する（Lambda の非同期呼び出し / ローカルでは同一プロセス） */
export async function processJob(ctx: AppContext, jobId: string): Promise<void> {
  const job = await ctx.repo.getJob(jobId);
  if (!job || job.status !== "queued") return;
  await save(ctx, { ...job, status: "running" });

  try {
    if (job.type === "illustration") {
      if (!job.illustrationRequest) throw new Error("描く対象が指定されていません");
      const settings = await ctx.repo.getSettings();
      const style: ImageInput[] = [];
      for (const key of settings.illustrationStyleKeys) {
        try {
          const { data, contentType } = await ctx.storage.get(key);
          style.push({ data, mediaType: contentType as ImageInput["mediaType"] });
        } catch {
          // 削除済みのサンプルは無視
        }
      }
      const raw = await ctx.reader.drawIllustration(job.illustrationRequest, style, settings.illustrationStyleNote);
      const svg = sanitizeSvg(raw);
      const key = `illustrations/${jstDay()}/${newId()}.svg`;
      await ctx.storage.put(key, Buffer.from(svg, "utf8"), "image/svg+xml");
      await save(ctx, { ...job, status: "done", illustrationKey: key });
      return;
    }

    const images: ImageInput[] = await Promise.all(
      job.imageKeys.map(async (key) => {
        const { data, contentType } = await ctx.storage.get(key);
        return { data, mediaType: contentType as ImageInput["mediaType"] };
      }),
    );

    if (job.type === "menu") {
      const cats = (await ctx.repo.listCategories()).sort(bySort).map((c) => c.name);
      const draftItems = await ctx.reader.readMenu(images, cats);
      await save(ctx, { ...job, status: "done", draftItems });
    } else {
      const items = await ctx.repo.listItems();
      const recommendItems = await ctx.reader.readRecommend(images, items);
      const settings = await ctx.repo.getSettings();
      let applied = false;
      if (settings.autoApplyRecommend) {
        await applyRecommend(ctx, recommendItems);
        applied = true;
      }
      await save(ctx, { ...job, status: "done", recommendItems, applied });
    }
  } catch (e) {
    console.error("job failed", jobId, e);
    await save(ctx, { ...job, status: "error", error: e instanceof Error ? e.message : String(e) });
  }
}

function save(ctx: AppContext, job: ImportJob) {
  return ctx.repo.putJob({ ...job, updatedAt: nowIso() });
}
