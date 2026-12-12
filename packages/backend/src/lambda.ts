import crypto from "node:crypto";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { handle, type LambdaContext, type LambdaEvent } from "@hono/aws-lambda";
import { createApp } from "./app.js";
import type { AppContext } from "./context.js";
import { processJob } from "./jobs.js";
import { ClaudeMenuReader } from "./llm.js";
import { DynamoRepo } from "./repo-dynamo.js";
import { S3Storage } from "./storage.js";

const sm = new SecretsManagerClient({});
const lambda = new LambdaClient({});

async function secret(arn: string): Promise<string> {
  const r = await sm.send(new GetSecretValueCommand({ SecretId: arn }));
  return (r.SecretString ?? "").trim();
}

let ctxPromise: Promise<AppContext> | undefined;

function getContext(): Promise<AppContext> {
  ctxPromise ??= (async () => {
    const [apiKey, adminPassword] = await Promise.all([
      secret(process.env.LLM_API_KEY_SECRET_ARN!),
      secret(process.env.ADMIN_PASSWORD_SECRET_ARN!),
    ]);
    return {
      repo: new DynamoRepo(process.env.TABLE_NAME!),
      storage: new S3Storage(process.env.IMAGE_BUCKET!),
      reader: new ClaudeMenuReader(apiKey),
      adminPassword,
      tokenSecret: crypto.createHash("sha256").update(`mo-token:${adminPassword}`).digest("hex"),
      async dispatchJob(jobId: string) {
        await lambda.send(
          new InvokeCommand({
            FunctionName: process.env.AWS_LAMBDA_FUNCTION_NAME!,
            InvocationType: "Event",
            Payload: Buffer.from(JSON.stringify({ jobId })),
          }),
        );
      },
    } satisfies AppContext;
  })().catch((e) => {
    ctxPromise = undefined;
    throw e;
  });
  return ctxPromise;
}

let httpHandler: ReturnType<typeof handle> | undefined;

export async function handler(event: LambdaEvent | { jobId: string }, context: LambdaContext) {
  const ctx = await getContext();
  if ("jobId" in event) {
    await processJob(ctx, event.jobId);
    return;
  }
  httpHandler ??= handle(createApp(ctx));
  return httpHandler(event, context);
}
