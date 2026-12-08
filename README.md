# DeepSeek Harness paper workbench

一个面向计算机视觉论文阅读的 DeepSeek Harness（DSH）插件：把 PDF 变成带页码锚点的索引，然后提供四个阅读功能——**翻译、定位、图解、答疑**。

## 它做什么

| 功能 | 行为 |
|---|---|
| 翻译 | 学术中文，术语首次出现保留英文，沿用本篇论文的术语表 |
| 定位 | 「作者在哪说了什么」→ 章节 + 页码 + 原文引用 |
| 图解 | 方法图解析成编号模块 + 箭头 + 中文说明，叠加在页面上并可导出 SVG |
| 答疑 | 术语或难句的语境化解释 |

两种界面共用同一份论文库：

- **整页工作台**：左侧栏「论文台」图标进入。章节树 / 页面视图，右栏两格常驻四个功能（上格翻译↔图解，下格答疑↔定位）。
- **右栏快捷面板**：右栏 `+` → 论文台。标签式，适合边读边问。

整页的功能走本机同源接口 `/paper-bench/api`，结果只显示在面板里，**不进入对话上下文**；右栏面板另有「交给 Agent」按钮，把问题转给主会话做多步检索。

## 环境要求

- DeepSeek Harness（桌面版或 `dsh web`），profile 已启用 Web GUI
- Node.js + pnpm（仅用于安装插件自己的依赖 `pdfjs-dist`）
- 可选：一个放输出的目录（见下）

## 安装

```bash
git clone <this-repo> dsh-paper-bench
cd dsh-paper-bench
pnpm install     # 或 npm install，只装 pdfjs-dist
```

然后在 DSH 里安装这个本地目录：

- 图形界面：**Plugins → Add plugin → 选择本地目录**
- 或对 agent 说：用 `plugin_manager` 的 `install_bundle` 安装 `<绝对路径>`

安装后重启 DSH（冷启动会重新加载插件与客户端 bundle），在新会话里打开左侧栏的「论文台」。

## 用法

```
/paper E:\papers\TokAG.pdf      # 用本地 PDF
/paper 2607.03595               # 或 arXiv 编号
/paper list                     # 已载入的论文
```

之后：

- 整页工作台读章节 / 看原页面 / 用右栏四个功能
- 直接对 agent 提问，它有 `paper_info`、`paper_locate`、`paper_read`、`paper_open`、`paper_glossary` 五个工具
- 术语译法不满意：对 agent 说「把 exocentric 统一成外中心」，它会写进术语表并强制后续复用

## 数据放在哪

每篇论文一个文件夹，**文件夹名就是论文标题**：

```
<PAPER_BENCH_ROOT>\
└─ Selective Contrastive Learning for Weakly Supervised Affordance Grounding\
   ├─ source.pdf          PDF 副本，整个目录可拷到别的机器继续用
   ├─ meta.json          标题 / 作者 / 摘要 / 章节树 / 图表清单
   ├─ blocks.jsonl       带页码与章节锚点的段落
   ├─ text.txt           页面标记纯文本（可 grep）
   ├─ glossary.json      术语表（人工固定的译法优先）
   ├─ translations.json  译文缓存
   ├─ pages\p3@200.png   页面渲染缓存
   └─ figures\fig2.svg   带标注的图 + fig2.ann.json
```

输出根目录的取值顺序（前面的优先）：

1. 环境变量 `PAPER_BENCH_ROOT`
2. `%USERPROFILE%\.dsh\paper-bench\settings.json` 里的 `outputRoot`
3. Windows 且存在 E: 盘 → `E:\Article\paper`
4. 否则 `<DSH_HOME>\paper-bench\papers`

### 指定盘符 / 目录

GUI 从图标启动，改环境变量要重启应用，所以更推荐写配置文件：

```json
// %USERPROFILE%\.dsh\paper-bench\settings.json
{ "outputRoot": "D:\\Papers" }
```

保存后在 DSH 里**禁用再启用插件**（或重启 DSH）即可生效。目录不存在会自动创建。

换根目录时，旧目录里的论文不会自动搬走：把旧的论文文件夹整体拷到新根目录下，当前论文指针按文件夹名匹配，拷完直接能用；或者重新 `/paper` 一次。诊断文件 `plugin-status.json` 里的 `outputRoot` 会显示当前生效的路径。

所以没有 E 盘的机器会落到 `%USERPROFILE%\.dsh\paper-bench\papers`，功能不受影响。把整篇论文的文件夹拷过去时，`source.pdf` 让页面渲染仍然可用；若想省磁盘，设 `PAPER_BENCH_KEEP_SOURCE=0` 可关掉副本（此时渲染依赖原始 PDF 路径）。

删除某个论文文件夹 = 删除该论文的全部资料，不会留下索引残留。运行状态（当前论文指针、`plugin-status.json`）在 `<DSH_HOME>\paper-bench\`。

## 已知限制

- 双栏排版页里，图内小标签可能混进正文段落（它们的字号接近正文）。
- 跨行的软连字符会保留（`cur-rent`），复合词（`cross-attention`）因此正确。
- 图解的 bbox 由视觉模型给出，粒度到模块级，边界不精确。
- 索引来自 PDF 文本层：公式的下标/符号会丢失，公式密集的句子请对照「页面」视图。
- 定位是词法检索 + 一次模型作答，换关键词排名会变，不跨页串联论证。

## 故障排查

- 面板报错「后端返回了无法解析的内容」或载入失败：先看 `<DSH_HOME>\paper-bench\plugin-status.json`。
  - `"api": "registered"` 表示接口已挂上；`"no-web-server"` 一般是启动了没有 Web GUI 的 profile。
- 冷启动时插件可能比 web server 先激活，插件会等待服务出现（最多 60 秒）后再挂载接口，无需手动处理。
- 页面视图提示「找不到这篇论文的 PDF」：论文目录里没有 `source.pdf`，且入站时的原始路径已失效。用 `/paper` 指向本地 PDF 重新载入即可（会复用同一文件夹，不会产生副本目录）。
- 接口只在 Web GUI 的同源页面下可用（`http://127.0.0.1:<port>/paper-bench/api`）；桌面窗口用 `file://` 加载时不适用。

## 开发

- 插件入口 `index.js`（命令 + 五个工具 + 论文卡片 + 接口），浏览器端 `client.js`。
- `lib/` 下分层：`pdf.js`（文本层与双栏切分）、`structure.js`（章节/段落/图注）、`locate.js`（BM25）、`ops.js`（四个功能）、`pages.js`（页面渲染）、`figures.js`、`glossary.js`、`api.js`、`store.js`、`migrate.js`。
- 开发时的调试脚本（`spike-*.mjs`）不进入仓库。
