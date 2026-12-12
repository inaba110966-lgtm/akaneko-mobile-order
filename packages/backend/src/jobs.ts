import type { ImportJob } from "@mo/shared";
import type { AppContext } from "./context.js";
import type { ImageInput } from "./llm.js";
import { applyRecommend } from "./menu-service.js";
import { bySort, nowIso } from "./util.js";

/** 写真読み取りジョブを実行する（Lambda の非同期呼び出し / ローカルでは同一プロセス） */
export async function processJob(ctx: AppContext, jobId: string): Promise<void> {
  const job = await ctx.repo.getJob(jobId);
  if (!job || job.status !== "queued") return;
  await save(ctx, { ...job, status: "running" });

  try {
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
