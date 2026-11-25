# RFS Risk Calculator — static web version

Refeeding syndrome (RFS) risk calculator for critically ill patients, re-implemented as a
**pure static site**: no R server, no Shiny, no backend, no CDN. Everything runs in the browser.

The prediction engine is the same 5 × 1,000-tree random forest ensemble from
`rfs_rf_deploy.RData`, exported tree-by-tree and re-executed in JavaScript.

---

## 文件结构

```
rfs-calculator/
├── index.html                 # 单页界面（英文）
├── .nojekyll                  # 让 GitHub Pages 跳过 Jekyll
├── README.md
└── assets/
    ├── model.js               # 导出的 5000 棵树（base64，约 1.3 MB）
    ├── scorer.js              # 打分引擎（纯函数，无依赖）
    ├── fig-importance.png     # 变量重要性图
    └── fig-roc.png            # ROC 曲线
```

## 本地预览

直接双击 `index.html` 即可，不需要起服务器（资源都是相对路径，没有 fetch）。
首次打开时模型需解析约 1.3 MB 数据，按钮会从 disabled 变为可点，通常 < 1 秒。

## 部署到 GitHub Pages（网页操作，5 步）

1. GitHub 首页 → 右上角 `+` → **New repository**
   - Repository name: `rfs-calculator`
   - 选 **Public**（免费账号的 Pages 只支持公开仓库）
   - 勾选 Add a README → **Create repository**
2. 仓库页 → **Add file → Upload files**
   - 把 `index.html`、`.nojekyll`、`README.md` 和整个 `assets/` 文件夹拖进去
   - **注意保持结构**：`index.html` 必须在仓库最外层，`assets/` 是它的同级子目录
   - 点 **Commit changes**
3. **Settings** → 左侧 **Pages**
4. **Build and deployment → Source** 选 `Deploy from a branch`，
   Branch 选 `main`，目录选 `/(root)` → **Save**
5. 等 1–2 分钟刷新 Pages 页面，出现 “Your site is live at …” 即可访问：

```
https://<你的用户名>.github.io/rfs-calculator/
```

> 首次部署后头几分钟可能 404，是正常的构建延迟。
> 以后更新页面只要重新上传文件覆盖，Pages 会自动重建。

## 与 R 版的一致性

引擎经逐条比对验证：

| 测试集 | 用例数 | 与 R `predict()` 完全一致 | 最大绝对误差 |
|---|---|---|---|
| 真实训练队列输入（由 `X_train_mm` 反推） | 707 | 707 | 0 |
| 随机组合（临床区间内） | 600 | 600 | 0 |
| **合计** | **1307** | **1307** | **0** |

校验方式：R 端用与应用完全相同的管线（`model.matrix` → 按 `MODEL_VARS` 重排 → 5 个模型
`predict(type="prob")` 取均值），JS 端用同一批输入独立计算，逐条比对 `p` 以及每个单模型
的概率，要求每一位都相同（容差 1e-12，实际为 0）。

默认输入（界面初始值）下：**p = 30.86%**，5 个模型分别 30.2% / 28.7% / 36.5% / 31.1% / 27.8%。

## 关于实现细节

- 随机森林在分类问题里每棵树只投一票，所以 5000 棵树的票数和 ÷ 5000
  严格等于「5 个模型概率的均值」，不需要近似。
- 树的判定规则为 `x <= split` 走左支（已用 40 条真实样本对 `predict()` 逐位核对确认）。
- 分裂值以 **float64 二进制**原样导出，避免 JSON 文本精度损失导致边界判断翻转
  （这是本项目踩过的坑：`jsonlite` 会把 `0.80999999999999961` 写成 `0.81`）。
- 23 个设计矩阵列（4 组哑变量 + 7 个连续变量）与 `rownames(model$importance)` 顺序一致。

## 重新生成（模型更新后）

构建脚本在 `F:\DSH\rfs-build\`，不随站点发布：

```powershell
# 1. 导出森林 + 参考预测值（读取 rfs_rf_deploy.RData）
& 'E:\R-4.5.2\R-4.5.2\bin\x64\Rscript.exe' --vanilla F:\DSH\rfs-build\01_export.R

# 2. 打包成 assets/model.js
node F:\DSH\rfs-build\03_build.js

# 3. 一致性校验（必须 1307/1307、max diff = 0）
node F:\DSH\rfs-build\04_verify.js

# 4. 重绘两张图
& 'E:\R-4.5.2\R-4.5.2\bin\x64\Rscript.exe' --vanilla F:\DSH\rfs-build\08_plots.R
```

模型文件路径写在 `01_export.R` 开头的 `SRC` 常量里，换模型时改这一行。

## 隐私与运行环境

- 所有计算在浏览器本地完成，输入值**不会**发送到任何服务器，也没有埋点。
- 页面无外部依赖（无 Google Fonts、无 CDN、无统计脚本），断网可用，医院内网也能跑。
- 兼容 Chrome / Edge / Firefox / Safari 的近几年版本（用到 `atob`、`Uint16Array`、
  `Float64Array`、CSS Grid）。

## 免责声明

该计算器基于回顾性危重症队列开发，仅供科研与教学使用。预测概率是模型估计值，
不替代临床判断，也不构成医疗建议。
