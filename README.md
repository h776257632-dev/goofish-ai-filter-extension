# Goofish AI Product Filter

这是一个 Edge/Chrome Manifest V3 插件，用于在当前闲鱼搜索结果页提取商品卡片，并根据本地规则与可选 AI 打分筛选候选商品。

## 功能

- 配置筛选名称/包含关键词
- 配置排除关键词和正向加分词
- 配置价格区间、发布时间、最低分
- 配置筛选间隔，默认 60 秒，并支持上下浮动秒数
- 本地规则打分
- 可选调用 SiliconFlow Chat Completions API 进行 AI 打分
- 命中商品自动下载 JSON
- 命中商品浏览器通知
- 预留后续企业微信机器人对接空间

## 安装

1. 解压插件目录。
2. 打开 Edge：`edge://extensions/`
3. 开启“开发人员模式”。
4. 点击“加载解压缩的扩展”。
5. 选择本目录。

## 使用

1. 打开 `https://www.goofish.com/search` 并搜索目标关键词。
2. 点击插件图标。
3. 配置关键词、价格、发布时间、最低分。
4. 可选填写 SiliconFlow API Key 并启用 AI 打分。
5. 点击“立即筛选”或“开始定时筛选”。
6. 符合最低分的商品会自动下载为 JSON，并可弹出浏览器通知。

## AI 配置

默认模型为：

```text
Qwen/Qwen3-8B
```

API 地址：

```text
https://api.siliconflow.cn/v1/chat/completions
```

API Key 不会写死在插件包里，需要在 popup 中手动填写。不要把密钥提交到代码仓库或分享给他人。

## 规则文件

- `default_rules.json`：默认筛选规则示例。
- `ai_scoring_prompt.md`：AI 打分提示词。

插件当前主要从 popup 配置读取规则，规则文件用于说明和后续扩展。

## 输出 JSON

命中结果会下载为：

```text
goofish_matches_时间.json
```

主要字段：

- `totalItems`：本次扫描商品数
- `roughCandidates`：本地粗筛候选数
- `matchedCount`：达到最低分的商品数
- `matches`：命中商品列表
- `scored`：所有被打分商品

每个商品包含：

- `title`
- `price`
- `originalPrice`
- `wantCount`
- `sellerCredit`
- `publishTime`
- `href`
- `image`
- `text`
- `scoreResult`
- `finalScore`

## 安全和限制

本插件只做当前页面商品提取、筛选、通知和下载，不提供绕过登录、验证码、二维码、安全验证或平台限制的能力。

筛选间隔和浮动秒数用于避免固定频率任务造成突发请求压力，不应被用于规避平台规则。请低频、人工可控地使用。

## 后续可扩展

- 企业微信机器人 webhook 通知
- 命中商品页面高亮
- CSV / Excel 导出
- 详情页二次检查
- 更细的发布时间解析
- 不同商品类型的多套规则
