# 错题本（local-wrongbook）

给 dsh-go 手机 App 用的本地原生插件：把错题、正确答案、解析、错因、知识点整理成可翻看、可复习、可组卷的错题本。

> 本仓库只包含插件代码和清爽示意图，不含任何题目数据。错题数据保存在手机本地 `$DSH_HOME/dsh-go/wrongbook/items.json`，不上传。

## 界面

顶部三页签就地切换，不用退回列表：

- **错题**：分组列表（按科目 / 知识点）、搜索、掌握状态筛选；点开详情看题目、可折叠的答案与解析、重绘示意图、下次复习日期，可直接调整「提前到今天 / 延后一天」
- **复习**：按 1、2、4、7、15、30 天间隔重复；每日上限默认 5 题，先看题再显示答案，记「做对 / 做错」，显示正确率与反复错的题，支持提前复习
- **组卷**：按科目、知识点、掌握状态和题量筛题，生成可打印的 Markdown 文字卷（默认不含答案，可开关附答案、可生成不重复的 A/B 卷），支持复制或导出到 `下载/DSH-Go/`

## 顺手的地方

- 长按助手回复 →「存进错题本」：整条原样保存，并按关键词自动拆出题目、答案、解析、错因，核对后一次保存
- 编辑是一张表单一次保存，不再分块逐次提交
- 一键导出 / 导入备份（JSON，含复习记录），导出到 `下载/DSH-Go/`
- 示意图是逐帧播放的分步动画（受力构造、整体法与隔离法、装置气流流程、弹簧瞬时加速度、风洞 v-t 图像），支持暂停、单步和从头播放，不是原卷照片

## 安装

```sh
cp -r . "$DSH_HOME/dsh-go/plugins/local-wrongbook"
dsh plugin --profile web add "$DSH_HOME/dsh-go/plugins/local-wrongbook"
```

改 `lib/` 里的代码后，需在 App 的「引擎」页重启引擎；改 `package.json` 会自动重读。

## 数据格式

`$DSH_HOME/dsh-go/wrongbook/items.json` 为 `{ "v": 1, "dailyLimit": 5, "reviewLog": [], "items": [...] }`，每条包含：
`id`、`subject`、`title`、`question`、`answer`、`analysis`、`reason`、`points`、`source`、`image`、`diagram`、`raw`、`mastered`、`dueAt`、`stage`、`reviewCount`、`lastReviewedAt`、`createdAt`、`updatedAt`。

## 检查

```sh
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load --lang zh
```
