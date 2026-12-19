import path from "node:path";
import { fileURLToPath } from "node:url";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as secrets from "aws-cdk-lib/aws-secretsmanager";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

/**
 * 構成
 *   CloudFront ─┬─ /*        → S3 (フロントエンド SPA)
 *               ├─ /images/* → S3 (メニュー画像)
 *               └─ /api/*    → API Gateway (HTTP API) → Lambda → DynamoDB / S3 / LLM API
 */
export class MobileOrderStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ---- データ ----
    const table = new dynamodb.TableV2(this, "Table", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      timeToLiveAttribute: "ttl",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const imageBucket = new s3.Bucket(this, "Images", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const siteBucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // ---- シークレット ----
    // コンソールからのデプロイ（deploy/bootstrap.yaml）では、入力フォームの値で作成済みのシークレットを渡す。
    // 渡されなかった場合はこのスタックで作る（LLM のキーはデプロイ後に Secrets Manager で登録する）。
    const llmKeyArn = this.node.tryGetContext("llmApiKeySecretArn") as string | undefined;
    const adminPwArn = this.node.tryGetContext("adminPasswordSecretArn") as string | undefined;
    const llmApiKey: secrets.ISecret = llmKeyArn
      ? secrets.Secret.fromSecretCompleteArn(this, "LlmApiKey", llmKeyArn)
      : new secrets.Secret(this, "LlmApiKey", {
          description: "Anthropic API key for menu photo reading",
          secretStringValue: cdk.SecretValue.unsafePlainText("REPLACE_ME"),
        });
    const adminPassword: secrets.ISecret = adminPwArn
      ? secrets.Secret.fromSecretCompleteArn(this, "AdminPassword", adminPwArn)
      : new secrets.Secret(this, "AdminPassword", {
          description: "Mobile order admin password",
          generateSecretString: { passwordLength: 16, excludePunctuation: true },
        });

    // ---- API ----
    const fn = new nodejs.NodejsFunction(this, "Api", {
      entry: path.join(root, "packages/backend/src/lambda.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 1024,
      // 写真読み取りジョブ（非同期実行）に余裕を持たせる
      timeout: cdk.Duration.minutes(5),
      // 非同期呼び出し（写真読み取り）は失敗しても再実行しない（LLM の二重課金を防ぐ）
      retryAttempts: 0,
      logGroup: new logs.LogGroup(this, "ApiLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
      environment: {
        TABLE_NAME: table.tableName,
        IMAGE_BUCKET: imageBucket.bucketName,
        LLM_API_KEY_SECRET_ARN: llmApiKey.secretArn,
        ADMIN_PASSWORD_SECRET_ARN: adminPassword.secretArn,
        ANTHROPIC_MODEL: this.node.tryGetContext("anthropicModel") ?? "claude-opus-5-5",
      },
      bundling: {
        format: nodejs.OutputFormat.ESM,
        target: "node22",
        minify: true,
        sourceMap: true,
        mainFields: ["module", "main"],
        // ESM で require を使う依存のため
        banner: "import { createRequire } from 'module';const require = createRequire(import.meta.url);",
      },
    });
    table.grantReadWriteData(fn);
    imageBucket.grantReadWrite(fn);
    llmApiKey.grantRead(fn);
    adminPassword.grantRead(fn);
    // 写真読み取りジョブは自分自身を非同期呼び出しする（循環参照を避けるため ARN をワイルドカードで組み立て）
    fn.addToRolePolicy(
      new cdk.aws_iam.PolicyStatement({
        actions: ["lambda:InvokeFunction"],
        resources: [`arn:${this.partition}:lambda:${this.region}:${this.account}:function:${this.stackName}-*`],
      }),
    );
    (fn.node.defaultChild as lambda.CfnFunction).functionName = `${this.stackName}-api`;

    const httpApi = new apigw.HttpApi(this, "HttpApi", {
      defaultIntegration: new HttpLambdaIntegration("ApiIntegration", fn),
    });
    // 簡易レート制限（注文の連打・総当たり対策）
    const stage = httpApi.defaultStage!.node.defaultChild as apigw.CfnStage;
    stage.defaultRouteSettings = { throttlingBurstLimit: 50, throttlingRateLimit: 20 };

    // ---- 配信 ----
    const spaRewrite = new cloudfront.Function(this, "SpaRewrite", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var req = event.request;
  if (req.uri.indexOf('.') === -1) req.uri = '/index.html';
  return req;
}`),
    });

    const apiOrigin = new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split("/", httpApi.apiEndpoint)));

    const distribution = new cloudfront.Distribution(this, "Cdn", {
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        "/images/*": {
          origin: origins.S3BucketOrigin.withOriginAccessControl(imageBucket, { originPath: "" }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          functionAssociations: [
            {
              eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
              function: new cloudfront.Function(this, "StripImagesPrefix", {
                runtime: cloudfront.FunctionRuntime.JS_2_0,
                code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var req = event.request;
  req.uri = req.uri.replace(/^\\/images\\//, '/');
  return req;
}`),
              }),
            },
          ],
        },
        "/api/*": {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    new s3deploy.BucketDeployment(this, "DeploySite", {
      sources: [s3deploy.Source.asset(path.join(root, "packages/frontend/dist"))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ["/*"],
    });

    new cdk.CfnOutput(this, "Url", { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, "AdminUrl", { value: `https://${distribution.distributionDomainName}/admin` });
    new cdk.CfnOutput(this, "LlmApiKeySecretArn", { value: llmApiKey.secretArn });
    new cdk.CfnOutput(this, "AdminPasswordSecretArn", { value: adminPassword.secretArn });
  }
}
