# 错题本（local-wrongbook）

给 dsh-go 手机 App 用的本地原生插件：把错题、正确答案、解析、错因、知识点整理成可翻看、可搜索、可标记掌握状态的错题本。

> 本仓库只包含插件代码，不含任何题目数据。错题数据保存在手机本地 `$DSH_HOME/dsh-go/wrongbook/items.json`，不上传。

## 功能

- 输入框上方「错题本」胶囊；全部功能、对话详情页「插件」页签、聊天页面板均可打开
- 长按助手回复 →「存进错题本」，整条原样保存，之后可编辑补充
- 分块编辑：科目、标题、来源、知识点、题目、正确答案、解析、错因
- 按科目或知识点分组，支持搜索、按「全部 / 未掌握 / 已掌握」筛选
- 标记已掌握 / 没掌握；删除前二次确认
- **今日复习**：按 1、2、4、7、15、30 天间隔重复，做对进下一档、做错回到明天；先看题再显示答案并记分
- **组卷**：按科目、知识点、掌握状态和题量筛题，生成可打印的 Markdown 文字卷（默认不含答案，可开关附答案、可生成不重复的 A/B 卷），支持一键复制或导出到 `下载/DSH-Go/`
- 数据文件变动时自动重读，导入无需重启引擎

## 安装

```sh
cp -r . "$DSH_HOME/dsh-go/plugins/local-wrongbook"
dsh plugin --profile web add "$DSH_HOME/dsh-go/plugins/local-wrongbook"
```

改 `lib/` 里的代码后，需在 App 的「引擎」页重启引擎；改 `package.json` 会自动重读。

## 数据格式

`$DSH_HOME/dsh-go/wrongbook/items.json` 为 `{ "v": 1, "items": [ ... ] }`，每条包含：
`id`、`subject`、`title`、`question`、`answer`、`analysis`、`reason`、`points`、`source`、`image`、`raw`、`mastered`、`createdAt`、`updatedAt`。

## 检查

```sh
node "$DSH_HOME/skills/dsh-go-plugin/kit/bin/check.mjs" . --load --lang zh
```
