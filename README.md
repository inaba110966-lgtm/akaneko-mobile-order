# モバイルオーダー

行きつけのお店向けの、テーブルQRコードから注文できるモバイルオーダーシステムです。
レジ・注文管理の画面はAirレジのような、シンプルで押しやすいタブレット向けUIを目指しています。

- **お客様**: テーブルのQRを読む → メニューから選ぶ → 注文。注文履歴と合計金額も見られる
- **お店**: 注文ボード（新規→調理中→提供済み、通知音つき）、テーブル別の会計（お預かり・おつり計算）、メニュー管理、QR印刷
- **写真からメニュー登録**: メニュー表・お品書きの写真をAI（Claude）が読み取り、確認・修正してから一括登録
- **写真でおすすめ登録**: 「本日のおすすめ」黒板を撮ると、読み取ってお客様画面のおすすめ欄を入れ替え
  - 既存メニューにある品 → その品をおすすめ表示（表記ゆれもAIが照合）
  - ない品 → 「本日のおすすめ」として自動追加。翌日のおすすめから外れたら自動で削除
  - 設定で「確認してから反映」に切り替え可能
- **写真のない商品はイラストで**: 商品編集の「イラストを作る」で、料理名・説明・カテゴリからAIがSVGイラストを描きます。
  設定画面に画風のサンプル画像（最大3枚）を登録しておくと、その線・色・タッチに寄せて描きます。
  プレビューを見て「この絵を使う」「描き直す」を選べます。
  - AIが描いたSVGは、許可した図形要素だけで組み立て直してから保存します（スクリプトや外部参照は除去）。
  - 実写のようなリアルな絵は苦手で、フラット〜イラスト調向きです。1枚あたり10〜20円前後。
- カード決済なし（会計はレジで現金など）

| お客様画面 | 注文ボード | 会計 |
|---|---|---|
| <img src="docs/screenshots/4-customer.png" width="220"> | <img src="docs/screenshots/6-orders.png" width="360"> | <img src="docs/screenshots/7-register.png" width="360"> |

| 写真からメニュー登録 | おすすめ登録 |
|---|---|
| <img src="docs/screenshots/1-import.png" width="400"> | <img src="docs/screenshots/3-recommend.png" width="400"> |

## 構成

```
CloudFront ─┬─ /*         → S3（フロントエンド: React SPA）
            ├─ /images/*  → S3（メニュー写真）
            └─ /api/*     → API Gateway (HTTP API) → Lambda (Node.js 22, Hono)
                                                     ├→ DynamoDB（メニュー・注文・テーブル）
                                                     ├→ S3（アップロード写真）
                                                     ├→ Secrets Manager（APIキー・管理パスワード）
                                                     └→ Claude API（写真の読み取り）
```

- 写真の読み取りは30秒〜1分かかることがあるため、API Gateway のタイムアウトを避けて **Lambda の非同期呼び出し** でジョブとして実行し、画面はポーリングで完了を待ちます。
- 写真はブラウザ側で長辺1600pxのJPEGに縮小してから送ります（通信量とAIのトークン節約）。
- AIは構造化出力（JSON Schema）で品名・価格・カテゴリを返すので、読み取り結果がそのまま編集できる表になります。
- 費用の目安（小規模店舗）: AWS は月数百円程度（Secrets Manager 2件で約120円＋従量課金）。AIの読み取りは1回あたり10円前後（モデル・写真の枚数による）。

```
packages/
  shared/    フロント・バックエンド共通の型
  backend/   API（Hono）。lambda.ts = 本番、local.ts = ローカル開発サーバー
  frontend/  React + Vite。/t/:tableId = お客様画面、/admin = 管理画面
infra/       AWS CDK
```

## ローカルで試す（AWS不要）

```bash
npm install

# APIキーなしで画面を試す（写真読み取りはダミー結果）
MOCK_LLM=1 npm run dev:api     # http://localhost:8787
npm run dev:web                # http://localhost:5173

# 実際にClaudeで写真を読み取る
ANTHROPIC_API_KEY=sk-ant-... npm run dev:api
```

1. http://localhost:5173/admin を開き、パスワード `admin` でログイン（`ADMIN_PASSWORD` で変更可）
2. 「写真から登録」でメニュー表の写真を読み込み → 確認して登録
3. 「テーブル・QR」でテーブルを追加 → 「開く」でお客様画面を確認
4. 「おすすめ登録」でおすすめ黒板の写真を読み込み

データは `.data/` に保存されます（消すと初期化）。スマホから試すときは同じWi‑Fiで `http://<PCのIP>:5173` を開いてください。

## AWSにデプロイ（コンソールだけ・ターミナル不要）

AWS の画面から CloudFormation のテンプレート（`deploy/bootstrap.yaml`）を1つ読み込むだけでデプロイできます。
テンプレートが **CodeBuild**（AWS上のビルド環境）を作り、その中で AWS CDK が実行されて、アプリ本体が作られます。

**用意するもの**: AWS アカウント（管理者権限のユーザー）、GitHub アカウント、LLM（Anthropic）の API キー

1. **テンプレートを入手**: GitHub でこのリポジトリの `deploy/bootstrap.yaml` を開き、「Download raw file」で保存
2. **スタックを作成**: AWS コンソール → リージョンを右上で **東京 (ap-northeast-1)** にする → **CloudFormation** → 「スタックの作成」→「新しいリソースを使用」→「テンプレートファイルのアップロード」→ `bootstrap.yaml` を選択
3. **入力フォーム**: スタック名（例: `mobile-order-deploy`）、**API キー**、**管理画面のパスワード**（8文字以上）を入力。ほかは初期値のままで OK。最後の画面で「IAM リソースを作成する場合があることを承認します」にチェックして作成
4. **GitHub と接続**（初回のみ）: スタックが `CREATE_COMPLETE` になったら、「出力」タブの **Step1** のリンクを開く → 接続 `...-github` を選び「保留中の接続を更新」→ GitHub のログインと、AWS Connector for GitHub アプリの承認（このリポジトリを許可）
5. **デプロイ開始**: 「出力」タブの **Step2** のリンクを開き、「ビルドを開始」を押す。10分ほどで完了（ログはその画面で見られます。ビルド履歴が「成功」になれば完了）
6. **URL を確認**: **Step3** のリンク（または CloudFormation で `MobileOrder` スタック）の「出力」タブに、`AdminUrl`（管理画面）と `Url`（お客様画面の元URL）が出ます。管理画面に手順3のパスワードでログイン

その後の運用:

| やりたいこと | 方法 |
|---|---|
| コードを更新して反映 | GitHub に変更を取り込み → CodeBuild で「ビルドを開始」（Branch を変えたいときは、CloudFormation でスタックを「更新」してパラメータを変更） |
| API キーやパスワードを変える | **Secrets Manager** コンソールでシークレットの値を編集 → Lambda コンソールで環境変数を保存し直す（反映のため） |
| モデルを変える | CloudFormation でデプロイ用スタックを更新し「使用するモデル」を変更 → CodeBuild で再ビルド |
| すべて削除 | CloudFormation で `MobileOrder`（アプリ）スタックを削除 → 最後にデプロイ用スタックを削除。メニューや注文のデータ（DynamoDB）と画像のバケットは、誤削除防止のため残ります（コンソールから手動で削除） |

注意:
- デプロイ用の CodeBuild には、CDK がリソースを作るために**管理者権限**を付けています。使い終わったら（再デプロイが不要なら）デプロイ用スタックを削除しても、アプリ本体はそのまま動きます。
- リポジトリが **private** のため GitHub との接続（手順4）が必要です。
- 独自ドメインを使う場合は CloudFront に ACM 証明書とドメインを追加してください（QRコードはURLを含むので、ドメインを決めてから印刷するのがおすすめです）。

### ターミナルからデプロイする場合（開発者向け）

前提: AWS CLI の認証設定済み、Node.js 22 以上。

```bash
npm install
npx cdk bootstrap --app "npx tsx infra/bin/app.ts"   # 初回のみ（アカウント・リージョンごと）
npm run deploy                                        # 既定のリージョン: ap-northeast-1（東京）
```

この場合は、デプロイ後に出力される値を使ってシークレットを登録します。

```bash
# 1. LLM（Anthropic）のAPIキーを登録
aws secretsmanager put-secret-value \
  --secret-id <LlmApiKeySecretArn> --secret-string 'sk-ant-...'

# 2. 管理画面のパスワードを確認（自動生成されています）
aws secretsmanager get-secret-value \
  --secret-id <AdminPasswordSecretArn> --query SecretString --output text

#   好きなパスワードに変える場合
aws secretsmanager put-secret-value \
  --secret-id <AdminPasswordSecretArn> --secret-string '新しいパスワード'
```

シークレットは Lambda の起動時に読み込まれるため、変更したら Lambda を一度再起動してください（Lambda コンソールで環境変数を保存し直すのが簡単です）。

- 管理画面: `https://<出力の Url>/admin`
- お客様画面は「テーブル・QR」で印刷したQRコードから開きます

### 設定できる項目

| 項目 | 方法 |
|---|---|
| 使用するClaudeモデル | `npx cdk deploy -c anthropicModel=claude-sonnet-5-5`（既定: `claude-opus-5-5`） |
| スタック名 | `-c stackName=...`（複数店舗を同じアカウントに置く場合） |
| 店名・注文受付の一時停止・おすすめ自動反映 | 管理画面の「設定」 |

## 開発

```bash
npm test          # バックエンドのテスト（写真登録→注文→会計、おすすめ入れ替えなど）
npm run typecheck # 全パッケージの型チェック
```

## 注意点・今後の拡張候補

- お客様画面は認証なしです。テーブルIDはランダムな値なので推測されにくいですが、いたずら注文が気になる場合は注文ボードで取り消せます。
- 管理画面はパスワード1つの簡易認証です。スタッフごとのアカウントが必要になったら Amazon Cognito への置き換えを検討してください。
- 注文の表示・会計対象は「今日と昨日」の注文です（深夜営業にも対応）。過去の売上集計が必要なら、DynamoDB の注文データから集計する画面を追加できます。
- トッピング・オプション選択、税率（軽減税率）別の集計、レシート印刷は未対応です。
