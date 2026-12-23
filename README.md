# 轻阅 · 离线文档阅读器

一个用于手机本地阅读的轻量工具，支持 **Markdown、PDF、Word（.docx）、CSV / TSV、TXT、JSON、YAML、XML 和常见代码文件**，并预留 Excel（.xlsx）解析入口。无需登录，导入的文件只保存在本机，断网也能继续阅读。

[下载轻阅 1.7 与查看更新说明](https://github.com/Mj-coder686/md-app/releases/tag/v1.7.0) · [完整更新记录](CHANGELOG.md)

旧 1.2 安装包被用户的小米手机管家标记为 `a.gray.BulimiaTGen.f`。目前不能确认误报，也尚未验证新包是否被该引擎放行。如果手机仍提示高风险，请先不要绕过提示安装。1.3 起使用关闭调试标记的 release 构建，沿用旧证书以兼容覆盖升级。

安装包与校验文件在版本页面的附件中提供。

## 1.7 iOS 极简效率版

- **全新界面**：全局 `#F2F2F7` 分组背景与白色圆角卡片，大标题「文档」、胶囊搜索栏、横向格式筛选（右侧渐隐）、最近阅读列表与右下角悬浮 `＋`；设置页改为 iOS 分组卡片，带主题实时预览。
- **新图标与启动屏**：更换蓝色插画应用图标，包含自适应图标（圆形 / 圆角方形遮罩均完整显示）、各密度传统图标、启动屏图标与网页 favicon。
- **全面屏返回手势**：系统返回按层级处理——先关闭最上层抽屉，再从阅读页 / 设置页回到文档列表（编辑态自动保存草稿），列表内先清搜索再重置分类；首页 2 秒内二次返回才退出，避免误触直接退出应用。
- **统一数据层**：`md-reader-state-v2` 新状态结构，首次启动自动从 v1 迁移并保留旧数据备份；文档元数据、阅读进度、设置与自定义正则规则全部只存本机。
- **多格式阅读**：
  - **Markdown / Word**：保留原有即时编辑、正则规则面板、KaTeX、代码高亮、目录、搜索与双指缩放。
  - **PDF**：16px 页面留白、浮动页码控制条、缩放 / 翻页 / 双指缩放、大纲抽屉与页码记忆。
  - **CSV / TSV**：自动识别 UTF-8 / GBK 与分隔符，虚拟滚动、斑马纹、冻结首行 / 首列、数字等宽右对齐；超大文件仅预览前 20000 行并在顶部提示。
  - **JSON / YAML / XML / 代码 / TXT**：行号、语法高亮、括号 / 缩进折叠、大纲跳转、一键复制、自动换行与字号调整。
  - **Excel**：`.xlsx` 解析接口已预留，当前可查看占位页并导出原文件。
- **文件管理**：白名单导入（单文件 / 批量 / 新建 Markdown）、文件名即时搜索、分类计数、按最近打开 / 名称 / 大小 / 类型排序、重命名、文件详情、导出原文件、从书架移除；同一文件按内容指纹去重。
- **异常兜底**：损坏文件、编码异常、旧版 `.doc` / `.xls`、超大文件、本机空间不足均有明确提示，不白屏；外部应用可通过「打开方式 / 分享」把 CSV、JSON、YAML、代码等文件交给轻阅。

## 开发与验证

项目使用 TypeScript、Vite 和 Capacitor；PDF 基于 [PDF.js](https://github.com/mozilla/pdf.js)，DOCX 基于 [Mammoth](https://github.com/mwilliamson/mammoth.js)，Markdown 阅读使用 Marked、DOMPurify、KaTeX 和 Highlight.js，Markdown 即时编辑使用 CodeMirror 6，YAML 解析使用 `yaml`。

```sh
npm ci
npm run dev
npm run build
npm run sync
```

`npm run sync` 将构建资源复制到 Android 工程。Android 构建需要 JDK 21 和 Android SDK（compileSdk / targetSdk 36）。release 关闭调试标记，但仍使用原有本机 Android Debug 证书，以便覆盖升级；维护者本机证书未提交到仓库。其他开发者自行构建可能无法覆盖现有安装。

```sh
# 设置 CHROME_PATH 指向 Chrome/Chromium，然后运行离线阅读集成检查。
npm test
# Windows
android\gradlew.bat -p android assembleRelease
```

自动检查覆盖 v1→v2 迁移、Markdown 阅读 / 即时编辑 / 正则规则、PDF 绘制 / 缓存 / 大纲 / 双指缩放、Word、CSV（UTF-8 / GBK / 虚拟滚动 / 截断提示）、JSON / YAML / TXT / 代码 / XML 阅读器、Excel 占位、损坏文件与旧格式提示、批量导入、搜索 / 筛选 / 排序、重命名 / 详情 / 导出 / 删除、设置与主题持久化、返回手势、320–1100px 响应式布局与完全离线无报错。浏览器检查通过不等于 Android 真机验证，实际手机流畅度仍建议真机复查。

详见 [更新记录](CHANGELOG.md)。
