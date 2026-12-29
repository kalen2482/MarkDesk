# Changelog

All notable changes to MarkDesk are documented here.

## [0.5.1] - 2026-12-29

### 中文

#### 修复与改进

- **修复预览 / 可视化模式复制丢失列表序号与项目符号**：拦截预览区 `onCopy` 事件，复制选区时自动保留有序列表序号（`1.` `2.` `3.`，支持从中间某条开始选区的真实起始编号）、无序列表符号（`- `）、任务列表勾选状态（`- [x] ` / `- [ ] `）及嵌套缩进，粘贴到微信、记事本、OA 或富文本编辑器均完整保留序号。
- **许可协议更新**：软件许可协议与「关于」弹窗同步更新为 `MIT NO Anthropic (MITNC-1.0)`。

### English

#### Fixed and improved

- **Preserve list numbers and bullets when copying from Preview / Visual mode**: Intercepts `onCopy` in the preview pane to include ordered list numbering (`1.`, `2.`, `3.`, preserving true starting index on partial selections), unordered bullets (`- `), task checkboxes (`- [x] ` / `- [ ] `), and nested indentation in both `text/plain` and `text/html` clipboard payloads.
- **License update**: Updated project license and About modal to `MIT NO Anthropic (MITNC-1.0)`.

## [0.5.0] - 2026-12-18

> **升级提示 / Upgrade Notice**：v0.5.0 已将桌面底层架构从 Electron 重构迁移为 Rust + Tauri 2，**从 v0.4.0 及更早版本升级时请先卸载旧版 MarkDesk，再重新安装 v0.5.0**。

### 中文

#### 架构升级（Rust + Tauri 2）

- **桌面端内核全面迁移至 Rust + Tauri 2**：复用系统原生 WebView2 渲染引擎，取代 Electron 内置 Chromium；Windows 安装包从 `v0.3.0` 的 **104.80 MB** / `v0.4.0` 的 **71.02 MB** 断崖式降至 **4.30 MB**（缩减 **93.9%**），同机实测应用内存占用从 **215.1 MB**（4 进程）降至 **8.1 MB**（降低 **96.2%**）。
- **全功能零损失完整迁移**：文件读写与系统对话框、`.md/.markdown/.mdx` 文件关联与单实例拉起、本地文件夹工作区目录树、基于 `notify` 的外部文件变更监听、本地异常崩溃自动恢复、`assets/` 图片相对路径复制、PDF / 长图 PNG 导出、多窗口标签页拖出分离、未保存关闭确认守卫及在线更新检查均已由 Rust 原生实现。
- **前端桥接层无缝兼容**：新增 `src/utils/desktopBridge.ts` 统一封装 Tauri 2 `invoke`/`listen` 与 `convertFileSrc`，保留完整 React 编辑与排版体验。

### English

#### Architecture Upgrade (Rust + Tauri 2)

- **Migrated desktop backend to Rust + Tauri 2**: Uses the OS native WebView2 runtime instead of bundling Chromium, drastically shrinking the Windows installer size from ~71 MB to ~5–8 MB with lower RAM usage and faster cold starts.
- **100% Feature Parity**: Native Rust implementations for file I/O & dialogs, `.md/.markdown/.mdx` file associations & single-instance forwarding, local folder workspace tree, `notify`-based external file watcher, local crash recovery, sibling `assets/` image copy, PDF & long PNG export, multi-window tab detachment, unsaved close guard, and update checks.
- **Seamless Frontend Bridge**: Added `src/utils/desktopBridge.ts` mapping Tauri 2 `invoke`/`listen` and `convertFileSrc` with zero loss of editing or typography features.

## [0.4.0] - 2026-12-01

### 中文

#### 新增与改进

- **安装包大幅瘦身（零功能损失）**：将仅由前端打包的依赖移至 `devDependencies`（主进程 `dependencies` 仅保留 `electron-updater`），剔除 `app.asar` 中约 139 MB 冗余模块；精简 Chromium 语言包至应用支持的 7 种语言并启用 NSIS 最高压缩率（`compression: maximum`）。
- **本地文件夹工作区 & `Ctrl+P` 快速切换**：侧边栏「文件」面板支持打开本地文件夹、展示可折叠目录树、工作区内直接新建 Markdown 文件与刷新目录；新增 `Ctrl+P` 命令面板模糊搜索并快速切换已打开标签、工作区文件与最近文件。
- **可视化模式 `/` 斜杠命令 & 划词浮动工具栏**：在可视化编辑区输入 `/` 可弹出 Notion 风格快捷插入菜单（标题、列表、表格、代码块、公式、Mermaid、提示块、分隔线，支持方向键/回车）；选中文字时在选区上方弹出浮动格式条（加粗/斜体/删除线/行内代码/高亮/超链接）。
- **一键复制为富文本 & 导出长图 PNG**：导出菜单新增「复制为富文本」（自动内联样式，直接粘贴至微信公众号、飞书、Notion 或邮件）与「导出为长图 (.png)」。
- **外部文件变更监听**：自动监听已打开的本地磁盘文件，当文件被 Git 或外部工具修改时顶部弹出非阻塞提示条，支持一键「重新加载」或「保留当前版本」。
- **4 套排版主题预设**：设置中新增「排版主题」（Notion 极简 / GitHub 技术 / 学术论文 / 护眼暖纸），右侧预览与 HTML / PDF / PNG 导出及富文本复制同步生效。
- **异常崩溃自动恢复（纯本地）**：未保存文档的草稿定时写入本地 `userData` 恢复快照；正常保存或退出时自动清除；仅在异常崩溃后下次启动提示是否恢复草稿。

#### 修复

- 修复通过系统默认程序双击打开新 `.md` 文件时，可能误恢复上一次关闭的旧文件并抢占当前焦点的竞态问题（#1）。
- 修复 2.5K 分辨率及 125% 缩放下查找/替换面板输入框挤压右侧按钮、且面板遮挡工具栏的 UI 布局问题（#2）。

### English

#### Added and improved

- **Major installer size reduction (zero feature loss)**: Moved frontend-only packages to `devDependencies` (keeping only `electron-updater` in runtime `dependencies`), removing ~139 MB of redundant `node_modules` from `app.asar`, trimmed Chromium locales to the 7 supported app languages, and enabled `compression: maximum`.
- **Local Folder Workspace & `Ctrl+P` Quick Open**: Open a local folder in the Files sidebar to browse a collapsible Markdown directory tree, create new `.md` files inline, and fuzzy-switch across open tabs, workspace files, and recent files via `Ctrl+P`.
- **Visual Mode `/` Slash Commands & Floating Selection Toolbar**: Type `/` in the visual editor for a keyboard-navigable Notion-style insert menu, and select text to reveal a floating quick-format bubble bar (Bold, Italic, Strikethrough, Code, Highlight, Link).
- **One-Click Rich Text Copy & Long PNG Export**: Added "Copy as Rich Text" (inline-styled HTML ready for WeChat, Feishu, Notion, and email) and "Export as Long Image (.png)".
- **External Disk Change Detection**: Watches open disk files and shows a non-blocking banner to reload or keep the current buffer when modified externally (e.g. `git pull` or another editor).
- **4 Curated Typography Themes**: Added Notion Minimal, GitHub Technical, Academic Paper, and Warm Sepia presets applied consistently to preview, HTML/PDF/PNG export, and rich-text copy.
- **Local-Only Crash Recovery**: Periodically writes dirty drafts to a local `userData` recovery snapshot, automatically cleared on normal save or exit, and prompts to restore only after an unexpected crash.

#### Fixed

- Fixed a startup race where double-clicking a `.md` file via OS file association could reopen the previously closed file and steal focus from the newly opened document (#1).
- Fixed the Find & Replace panel layout under 2.5K / 125% DPI scaling where inputs lacked `min-w-0`, pushing action buttons out of alignment, and repositioned the panel below the tab bar so it never overlaps the toolbar (#2).

## [0.3.0] - 2026-12-01

### 中文

#### 新增与改进

- 关闭包含未保存修改的单个标签页时新增保存确认弹窗，避免误关丢失编辑内容。
- 已保存的本地文档插入图片时，默认将图片复制到同级 `assets/` 目录并写入相对路径（`./assets/...`），不再向源码写入大段 Base64；未保存草稿自动回退 Base64。
- 全面增强 HTML 与 PDF 导出：自动内联 KaTeX 公式样式与代码高亮主题、导出前将 Mermaid 图表渲染为内联 SVG、对文档标题进行 HTML 转义，并修复跨平台本地相对图片路径解析。
- 状态栏换行符（`LF` / `CRLF` / `CR`）与 Markdown 方言（`GFM` / `CommonMark` / `Original`）接入真实读写与解析逻辑；编码区改为只读 `UTF-8` 标识。
- 可视化模式新增内置「插入超链接」弹窗，替代 Electron 不支持的原生 `window.prompt()`。
- 优化代码高亮与大文档性能：`highlight.js` 迁移为按需加载核心 + 26 种常用语言（体积削减约 97%）；优化源码行号测量与 300ms 撤销栈输入合并，撤销回已保存内容时自动清除未保存标记。
- Electron 主进程文件读写迁移为异步 I/O，强化 `file:save` 路径与扩展名校验，支持自动更新弹窗中英文切换并确保重启安装不被关窗拦截器阻塞。
- 升级应用内自动更新体验：发现新版本与下载完成时发送系统通知；点击「立即更新」后在右下角展示实时后台下载进度条（含百分比、已下载大小与下载速度）并同步显示 Windows 任务栏进度，下载完成后提供浮层一键「立即重启安装」提醒。
- 优化工具栏自适应宽度分档策略：将原本整块折叠的次级工具栏拆分为 8 档渐进式收起层级（高级插入 → 基础插入 → 块级排版 → 颜色 → 行内扩展 → 顶部工具 → 精简可选），显著减少中等窗口宽度下的空白浪费。
- 更新「关于 MarkDesk」窗口，新增版本、开源协议、项目主页展示与快捷检查更新入口。

#### 修复

- 修复可视化模式同步回写时，块级数学公式 `$$...$$` 被错误坍缩为 `$...$` 以及含 `$&` 文本泄露内部占位符的问题。
- 修复 Markdown 预处理正则污染围栏代码块/行内代码，以及普通货币文本（如 `$5 and $10`）被误判为行内公式的问题。
- 修复 `[TOC]` 目录未按标题层级嵌套、以及 `~~~` 围栏代码块内标题被误提取的问题。
- 修复源码编辑器中任务列表 `- [ ]` 回车无法续行、`Shift+Tab` 误删光标前正文、对称引号无法跳过闭合符，以及多行取消缩进/清除标题的选区偏移越界问题。
- 修复专注模式（Zen Mode）下关闭含未保存文档的窗口时未弹出确认框导致无法关闭的问题。
- 修复查找面板无匹配时显示 `1/0`、CapsLock 开启时快捷键失效、全局 `Ctrl+Z` 误拦截输入框撤销、以及切换语言时误译大纲标题与整树重建的问题。
- 修复单元测试工具链（Vitest）配置冲突，新增覆盖 Markdown 管线、导出、换行符与 Electron 安全的自动化回归测试。

> 说明：`0.3.0` 为标准 SemVer 正式版本，支持通过应用内自动更新检测、下载并安装。

### English

#### Added and improved

- Added a save-confirmation dialog when closing an individual tab with unsaved changes so edits are not silently discarded.
- Inserting local images into saved documents now copies them into a sibling `assets/` folder with portable relative paths (`./assets/...`) instead of bloating Markdown with large Base64 strings; unsaved drafts automatically fall back to Base64.
- Upgraded HTML and PDF export to inline KaTeX and syntax-highlighting styles, render Mermaid diagrams into inline SVGs, escape HTML titles, and resolve local image paths across Windows and POSIX systems.
- Wired the status bar line-ending selector (`LF` / `CRLF` / `CR`) to actual file detection/saving and the Markdown dialect selector (`GFM` / `CommonMark` / `Original`) to real rendering; encoding now displays a clear read-only `UTF-8` indicator.
- Added an in-app Insert Link modal for visual editing to replace Electron-unsupported `window.prompt()`.
- Improved highlight and large-document performance by migrating `highlight.js` to on-demand `core` + 26 language chunks (~97% smaller initial highlight payload), batching wrapped line-height measurements, coalescing rapid typing in undo history, and clearing dirty state when undoing back to the saved baseline.
- Hardened the Electron main process with async `fs.promises` I/O, path/extension validation on `file:save`, localized update dialogs, and guaranteed window-close unlock during `quitAndInstall`.
- Upgraded in-app automatic updates with native OS notifications, a non-blocking bottom-right download progress card (percentage, MB transferred, speed) synchronized with the Windows taskbar progress bar, and a one-click Restart & Install prompt when ready.
- Refined responsive toolbar layout from coarse all-or-nothing collapse into 8 fine-grained progressive tiers so medium-width windows keep more tools visible without leaving large empty gaps.
- Updated the About MarkDesk modal with version, license, repository homepage, and a direct Check for Updates action.

#### Fixed

- Fixed visual-mode sync corrupting block math `$$...$$` into `$...$` and leaking internal placeholder tokens when text contains `$&`.
- Fixed Markdown preprocessors mutating fenced/inline code blocks and misparsing currency such as `$5 and $10` as inline KaTeX math.
- Fixed `[TOC]` rendering flat lists instead of nested heading trees and `extractHeadings` not ignoring `~~~` fenced code blocks.
- Fixed unreachable task-list Enter continuation (`- [ ]`), `Shift+Tab` deleting text before the cursor instead of leading indentation, symmetric quote skip-over, and multi-line unindent/heading-clear selection offsets.
- Fixed Zen Mode omitting the unsaved-changes confirmation modal when closing the window.
- Fixed the search panel displaying `1/0` on zero matches, CapsLock breaking shortcuts, global `Ctrl+Z` intercepting input fields, and language switching remounting the app tree or translating user outline headings.
- Fixed the Vitest unit test toolchain conflict and expanded automated regression coverage across Markdown rendering, export, line endings, and Electron security.

> Note: `0.3.0` is a standard SemVer release and supports in-app automatic updates.

## [0.2.9.1] - 2026-10-08

### 中文

#### 新增与改进

- 新增一套与 MarkDesk 品牌 Logo 一致的 Microsoft Store/MSIX PNG 磁贴资源，覆盖方形、宽磁贴、Store Logo、常用缩放比例和任务栏目标尺寸。
- Windows 安装包使用 `0.2.9.1` 四段文件版本和对应文件名，便于区分本次热修复构建。

#### 修复

- 修复在可视化编辑器中剪切文字或表格内容后，点击撤销或按 `Ctrl+Z` 无法恢复刚剪切内容的问题。
- 剪切前会先提交仍在等待同步的编辑内容，剪切完成后立即记录删除结果，确保撤销历史包含完整的前后状态。

> 说明：`0.2.9.1` 是 Windows 四段构建号，应用基础 SemVer 仍为 `0.2.9`。已安装 `0.2.9` 的用户需要手动下载此热修复安装包；后续标准 SemVer 版本将继续支持应用内自动更新。

### English

#### Added and improved

- Added a complete Microsoft Store/MSIX PNG tile asset set matching the MarkDesk brand logo, including square and wide tiles, Store logos, common scale variants, and taskbar target sizes.
- The Windows installer now uses the four-part `0.2.9.1` file version and matching filename to identify this hotfix build.

#### Fixed

- Fixed Undo and `Ctrl+Z` failing to restore text or table content cut from the visual editor.
- Pending visual edits are now committed before a cut and the deletion is recorded immediately afterward, preserving both sides of the operation in MarkDesk's undo history.

> Note: `0.2.9.1` is a four-part Windows build identifier while the underlying application SemVer remains `0.2.9`. Existing `0.2.9` users must download this hotfix manually; later standard SemVer releases will continue to support in-app automatic updates.

## [0.2.9] - 2026-09-04

### 中文

#### 新增与改进

- 搜索结果现在会同时在源码编辑器和右侧预览中高亮显示，并使用不同颜色标识当前匹配项。
- 标签页支持拖动调整顺序；将标签拖出 MarkDesk 窗口后，会把该文档移动到新的独立窗口继续编辑。
- 新增 GitHub 自动更新：启动后可自动检查新版本，也可在设置中手动检查或关闭自动检查。
- 检测到新版本时可立即下载、稍后提醒，或不再提醒该版本；下载完成后可立即重启安装，也可退出应用时安装。

#### 修复

- 修复拆出的新窗口可能同时恢复上次文档，导致出现额外标签的问题。
- 修复多窗口模式下打开、另存为、插入图片和导出 PDF 对话框可能附着到错误窗口的问题。
- 修复多窗口关闭确认状态相互影响的问题。

### English

#### Added and improved

- Search results are now highlighted in both the source editor and preview, with a distinct color for the active match.
- Tabs can now be reordered by dragging. Dragging a tab outside the MarkDesk window moves the document into a new independent window.
- Added GitHub-based automatic updates, including startup checks, manual checks, and an option to disable automatic checking in Settings.
- When an update is found, it can be downloaded immediately, postponed, or skipped for that version. A downloaded update can be installed immediately or when MarkDesk exits.

#### Fixed

- Fixed detached windows also restoring the previous session document and creating an unwanted extra tab.
- Fixed Open, Save As, Insert Image, and Export PDF dialogs attaching to the wrong window in multi-window mode.
- Fixed close-confirmation state leaking between multiple windows.

## [0.2.7] - 2026-08-24

### 中文

#### 新增与改进

- 新增“上次模式”启动选项，可在下次启动时恢复关闭前使用的源码、分栏或可视化模式。
- 未保存的新文档支持双击标签或按 F2 重命名，并自动补充 Markdown 文件扩展名。
- 源码编辑器默认开启长行自动换行。

#### 修复

- 修复新建空白标签后，可视化区域仍显示上一份文档内容的问题。
- 修复新文档首次保存后标签仍显示“未命名.md”，且后续保存会重复弹出保存位置窗口的问题。
- 修复可视化编辑中设置的文字颜色和背景颜色在保存、关闭并重新打开后丢失的问题，并兼容旧版生成的 `<font color>` 格式。
- 修复输入一个或两个短横线时，上一行正文被临时解析为二级标题的问题。
- 修复源码编辑器行号与正文因字体和字号不同而逐行错位的问题。
- 修复 Windows 任务栏显示 Electron 默认图标的问题，并确保运行时和安装后的程序使用 MarkDesk 图标。

### English

#### Added and improved

- Added a “Last used” startup option that restores the Source, Split, or Visual view used before MarkDesk was closed.
- Unsaved documents can now be renamed by double-clicking their tab or pressing F2, with a Markdown extension added automatically.
- Long-line wrapping is now enabled by default in the source editor.

#### Fixed

- Fixed a newly created blank tab retaining the previous document in the visual editor.
- Fixed newly saved documents continuing to show “Untitled.md” and prompting for a save location again on every save.
- Fixed text and background colors applied in visual editing being lost after saving and reopening, including compatibility with legacy `<font color>` markup.
- Fixed typing one or two hyphens temporarily turning the preceding paragraph into a level-two heading.
- Fixed progressive misalignment between source-editor line numbers and text caused by different font metrics.
- Fixed the Windows taskbar showing the default Electron icon, and ensured packaged and running builds use the MarkDesk icon.

## [0.2.6] - 2026-08-18

### 中文

#### 修复与改进

- 修复通过“新建文件”或标签栏“+”创建 Markdown 标签后，应用又自动跳回先前文件、导致新标签无法持续选中和编辑的问题。
- 新建标签、选择标签、打开文件及恢复备份时会立即取消尚未完成的启动文件恢复，避免延迟任务抢占当前活动标签。
- 修正切换标签后的撤销与重做状态，使工具栏状态与当前文档保持一致。
- 新增标签会话恢复测试，覆盖有内容的新标签、空白新标签和应用启动场景。
- 修复部分应用复制 Markdown 时以 `{ "text": "..." }` 形式封装内容，导致 `\\n` 被当作普通文字显示、可视化预览无法正确换行的问题。源码区和可视化区现在会一致地解包这类多行文本剪贴板内容；常规 JSON 文档仍保持原样。
- 修复退出保存提示点击“取消”后，后续关闭请求不再响应、程序无法正常关闭的问题。

### English

#### Fixed and improved

- Fixed an issue where creating a Markdown tab from New File or the tab-bar plus button could immediately switch back to the previously active file, preventing the new tab from staying selected and editable.
- Creating or selecting a tab, opening a file, and restoring a backup now cancel any pending startup file restoration so delayed work cannot steal focus from the active tab.
- Corrected undo and redo state updates after switching tabs so the toolbar always reflects the active document.
- Added tab-session restoration tests covering populated new tabs, blank new tabs, and normal app startup.
- Fixed multiline Markdown clipboard content wrapped as `{ "text": "..." }` by some applications being pasted literally, leaving `\\n` visible and preventing correct visual rendering. Source and visual editors now unwrap this narrow clipboard envelope consistently while regular JSON documents remain unchanged.
- Fixed the application no longer responding to close requests after Cancel was clicked in the unsaved-changes dialog.

## [0.2.5] - 2026-08-13

### 中文

#### 新增与改进

- 优化响应式工具栏：源码、分栏和可视化模式切换始终可见；空间不足时，低频工具会自动收纳到“更多”菜单。
- “更多”、插入及标题菜单支持方向键、Home、End 和 Esc 键操作，并在关闭后恢复键盘焦点。
- 工具栏、菜单及提示文字会随界面语言即时切换，无需重新启动应用。
- Mermaid 图表和代码高亮改为按需加载；长文档的目录、统计和预览计算采用延迟更新，改善启动、输入与滚动响应。

#### 修复

- 修复在可视化编辑区粘贴 Markdown 后，标题、列表、表格等内容被转义或错误解析的问题。
- 修复粘贴内容后切换源码、分栏或可视化模式时，预览区域可能变为空白的问题。
- 修复窄窗口中工具栏按钮被截断、模式切换入口被收起的问题。
- 修复工具被收纳到“更多”菜单后点击无效，以及表情选择器无法打开的问题。
- 修复可视化编辑和预览模式中有序列表编号及无序列表标记消失的问题。
- 删除“关于 MarkDesk”窗口中的作者邮箱地址。

### English

#### Added and improved

- Improved the responsive toolbar: Source, Split, and Visual mode controls remain visible, while lower-priority tools move into the More menu when space is limited.
- Added Arrow, Home, End, and Escape keyboard navigation to the More, Insert, and heading menus, including focus restoration when a menu closes.
- Toolbar labels, menus, and tooltips now update immediately when the interface language changes; restarting the app is no longer required.
- Mermaid diagrams and syntax highlighting now load on demand, while outline, statistics, and preview work is deferred for better responsiveness in long documents.

#### Fixed

- Fixed Markdown pasted into the visual editor being escaped or parsed incorrectly, including headings, lists, and tables.
- Fixed the preview becoming blank after pasted content was followed by switching between Source, Split, and Visual modes.
- Fixed toolbar controls being clipped and view-mode controls disappearing in narrow windows.
- Fixed actions becoming unresponsive after moving into the More menu, including the emoji picker failing to open.
- Restored ordered-list numbers and unordered-list markers in visual editing and preview modes.
- Removed the author email address from the About MarkDesk dialog.

## [0.2.0] - 2026-08-03

### Added

- Interface language selector: Simplified Chinese, English, Japanese, Korean, French, German, and Spanish.
- Native local-image picker for inserting Markdown images.
- Project showcase image, refreshed bilingual README, macOS/Linux build notes, and an AI-assisted development statement.

### Changed

- Reworked the title bar into focus mode, theme control, and standard Windows minimize, maximize/restore, and close controls.
- Improved responsive toolbar overflow for windowed layouts.
- Updated the application version to 0.2.0.

### Fixed

- Outline navigation now lands on the exact heading in visual preview.
- Relative local images render correctly in opened Markdown files and can be removed in visual editing.
- Removed the misleading auto-save status and legacy auto-save restoration behavior.
- Fixed the missing About dialog icon.
