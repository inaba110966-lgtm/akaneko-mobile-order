import * as cdk from "aws-cdk-lib";
import { MobileOrderStack } from "../lib/mobile-order-stack";

const app = new cdk.App();
new MobileOrderStack(app, app.node.tryGetContext("stackName") ?? "MobileOrder", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "ap-northeast-1",
  },
});
