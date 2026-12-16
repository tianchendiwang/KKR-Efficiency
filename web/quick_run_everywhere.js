/**
 * KKR eff. button — ComfyUI 便捷按钮
 * ---------------------------------------------------------------------------
 * 需求：
 *   1) 选中某个节点时，出现一个悬浮球；点击悬浮球即可「运行到该节点」。
 *   2) 也可以直接把某个可运行节点「固定绑定」到悬浮球上，之后无论选中谁，
 *      悬浮球永远运行被绑定的那个节点（可编程指定）。
 *   3) 外观参考 weilin 悬浮球（圆形、可拖拽、渐变底色、悬浮加深阴影），
 *      底色使用鲜橙色。
 *
 * 实现要点：
 *   - 通过 app.graphToPrompt() 拿到完整 API Prompt（含子图展开、旁路处理）。
 *   - 通过 api.queuePrompt(0, {output, workflow}, {partialExecutionTargets}) 提交
 *     POST /api/prompt，并携带 partial_execution_targets 字段做「部分执行」。
 *   - ComfyUI 的部分执行只认 OUTPUT_NODE（PreviewImage / SaveImage / …）。
 *     如果目标不是输出节点，则自动追加一个 PreviewAny 汇点节点指向它，
 *     这样任意「可运行节点」都能被单独跑到。
 */

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const EXT_NAME = "QuickRunEverywhere";
const VERSION = "1.9.0";

/* -------------------------------------------------------------------------- */
/* i18n                                                                       */
/* -------------------------------------------------------------------------- */

const LANG = (() => {
  const pick = (loc) => {
    const l = String(loc || "").toLowerCase();
    if (l.startsWith("zh")) return "zh";
    if (l.startsWith("ja")) return "ja";
    if (l.startsWith("ko")) return "ko";
    return "en";
  };
  try {
    const loc = app?.ui?.settings?.getSettingValue?.("Comfy.Locale");
    if (typeof loc === "string" && loc) return pick(loc);
  } catch (e) {
    /* ignore */
  }
  return pick(navigator.language || "en");
})();

const I18N = {
  zh: {
    tipNoTarget: "还没选中/绑定节点，点击悬浮球选择节点",
    tipPinned: "已固定绑定",
    tipPinnedMulti: "绑定 {i}/{n}",
    tipFollow: "跟随选中节点",
    tipScrollSwitch: "滚轮切换目标",
    tipPinMissing: "绑定的节点不在当前工作流里",
    tipClickToRun: "点击运行到该节点",
    menuTitle: "KKR eff. button",
    menuRun: "运行到该节点",
    menuPin: "绑定选中节点",
    menuBindSelected: "绑定选中节点",
    menuUnbindOne: "移除当前绑定",
    menuClearPins: "清空所有绑定",
    menuPinsTitle: "绑定列表",
    menuUnpin: "清空绑定，改为跟随选择",
    menuNextTarget: "切换到下一个绑定目标",
    menuHide: "隐藏悬浮球",
    menuShow: "显示悬浮球",
    menuSettings: "设置…",
    menuHelp: "使用说明",
    wheelMove: "移动",
    wheelBind: "绑定",
    wheelEdit: "编辑",
    wheelSettings: "设置",
    wheelColor: "颜色",
    wheelBindNoSelection: "先选中要绑定的节点",
    wheelBindHint: "绑定当前选中的节点",
    wheelEditHint: "编辑绑定",
    wheelSettingsHint: "打开设置",
    wheelColorHint: "打开颜色更换界面",
    editBindingsTitle: "编辑绑定",
    useBinding: "切换",
    currentBinding: "当前",
    noBindings: "还没有绑定目标",
    colorTitle: "KKR eff. button 颜色",
    hotkey: "自定义热键（默认 Alt + -）",
    noNonRunningBound: "没有绑定的非运行节点",
    wheelCancel: "停止",
    wheelCancelTip: "取消所有任务",
    wheelCancelDone: "已取消所有任务",
    wheelCancelFailed: "取消任务部分失败",
    noTarget: "没有可运行的目标节点",
    noTargetHint: "请先选中一个节点，或右键悬浮球固定绑定一个节点。",
    nodeDisabled: "目标节点被禁用（静音/绕过）或未连接到可执行图，无法运行。",
    nodeNotExecutable: "该节点不在可执行图里（注释/原始值这类节点，或没有连接到任何输出）。",
    nodeNoOutput: "目标节点没有输出，无法单独运行。",
    nodeGone: "之前绑定的节点已经不存在了，请重新绑定。",
    queued: "已提交运行：{name}",
    queueFailed: "提交失败：{msg}",
    runFailed: "运行失败：{msg}",
    queueFailTitle: "提交失败",
    queueFailNodes: "有问题的节点（点「定位」跳到画布上）",
    queueFailHint:
      "常见原因：节点的必填输入没连线（例如 VAEDecode 的 vae 空着）、上游节点被删除或旁路、模型/图片文件缺失或改名。",
    locate: "定位",
    copyDetails: "复制详情",
    copied: "错误详情已复制到剪贴板",
    copyFailed: "复制失败，详情已打印到控制台（F12）",
    targetLabel: "目标",
    nodeNotFound: "当前工作流里找不到这个节点（可能已经被删除）",
    wrapDisabled: "已关闭「非输出节点自动用 PreviewAny 汇点」，而这个节点不是输出节点，无法单独运行。",
    retryWithSink: "服务端没把这个节点当成输出节点，已改用 PreviewAny 汇点重试",
    errOutputsFailed: "目标节点的依赖链里有节点校验不通过（详见下面的节点列表）",
    errNoOutputs: "服务端没找到可执行的输出节点（目标可能被禁用、旁路或没连上输出）",
    errMissingNodeType: "工作流里含有未安装的节点类型",
    shape: "悬浮球形状",
    highlightColor: "绑定框颜色",
    highlightFollow: "绑定框颜色跟随悬浮球",
    labelOnNode: "在绑定框上方显示名字和编号",
    menuRename: "重命名当前目标",
    renameTitle: "给绑定目标起名字",
    renameLabel: "显示名字（留空则只显示编号）",
    clearName: "清除名字",
    renamed: "已重命名为：{name}",
    clearedName: "已清除自定义名字",
    nodeGroup: "{n} 个节点",
    menuBindSelectedMulti: "绑定选中的 {n} 个节点（作为一组）",
    tipMulti: "一起运行 {n} 个节点",
    skippedTargets: "有 {n} 个节点被跳过（静音/旁路或没有输出）",
    pinnedGroup: "已绑定 {n} 个节点",
    framePadding: "绑定框留白（像素）",
    moveTo: "移动到",
    moveToHint: "移动到目标节点（把画布居中到它）",
    movedTo: "已定位到：{name}",
    notOnCanvas: "目标节点不在当前画布上（可能在子图里）",
    showPaddle: "显示左侧「移动到」按钮",
    finished: "运行完成：{name}",
    pinned: "已固定绑定：{name}",
    pinnedMulti: "已绑定 {i}/{n}：{name}",
    pinRemoved: "已移除绑定：{name}",
    unpinned: "已清空绑定，悬浮球现在跟随选中节点。",
    noPinsHint: "还没有绑定目标：先选中节点，再右键悬浮球绑定",
    onlyOnePin: "只绑定了 1 个目标，绑定更多节点后可用滚轮切换",
    ballShown: "已显示悬浮球",
    ballHidden: "已隐藏悬浮球",
    settingsTitle: "KKR eff. button 设置",
    size: "悬浮球大小",
    autoHide: "跟随选择时，未选中节点自动隐藏悬浮球",
    usePreviewAny: "目标不是输出节点时，自动用 PreviewAny 汇点运行（推荐开启）",
    highlight: "高亮标注目标节点",
    showId: "悬浮球上显示节点编号",
    color: "悬浮球颜色",
    resetPos: "重置悬浮球位置",
    save: "保存",
    close: "关闭",
    helpTitle: "KKR eff. button 使用说明",
    helpBody: `左键点击悬浮球 = 运行到目标节点（只跑该节点及其依赖，其它分支不动）。
拖拽悬浮球 = 移动到任意位置（自动记忆）。
鼠标悬停悬浮球 = 展开轮盘：移动 / 绑定 / 编辑绑定 / 设置 / 颜色。
右键悬浮球 = 打开菜单：绑定 / 重命名 / 移除绑定 / 清空绑定 / 隐藏 / 设置。
鼠标悬停在悬浮球上 + 滚轮 = 在多个绑定目标之间切换。
Ctrl + 滚轮 = 快速调整悬浮球大小。
Alt + - = 在绑定的非运行节点之间依次快速移动（可在设置中修改热键）。

给绑定起的名字会显示在悬浮球上（大字），下面用小字标出它的 #编号；
绑定框（目标节点外框）上方也会显示「名字 + #编号」，方便对照。
设置里可以改悬浮球颜色、绑定框颜色和自定义热键（形状固定为方形）。

「跟随选择」模式：悬浮球自动指向当前选中的节点。
「绑定」模式：不管选中谁，悬浮球永远运行当前绑定的节点（可以绑定多个，滚轮切换）。

控制台可编程调用（F12）：
  qre.run()                     // 运行到当前目标
  qre.run(23)                   // 运行到 #23
  qre.run("Save Image")         // 按标题匹配
  qre.bind(23)                      // 追加绑定 #23
  qre.bind(7, { replace: true })    // 只绑定 #7，清掉其它
  qre.targets()                     // 查看绑定列表
  qre.use(1) / qre.next() / qre.prev()  // 切换当前目标
  qre.remove(23) / qre.clear()      // 移除 / 清空绑定
  qre.target() / qre.list()         // 查看目标 / 列出所有可运行节点`,
    settingsSaved: "设置已保存",
    queueWaiting: "排队中",
    running: "运行中",
  },
  en: {
    tipNoTarget: "No node selected / bound yet",
    tipPinned: "Pinned",
    tipPinnedMulti: "Bound {i}/{n}",
    tipFollow: "Following selection",
    tipScrollSwitch: "wheel to switch",
    tipPinMissing: "Bound node is not in this workflow",
    tipClickToRun: "Click to run up to this node",
    menuTitle: "KKR eff. button",
    menuRun: "Run to this node",
    menuPin: "Bind selected node",
    menuBindSelected: "Bind selected node",
    menuUnbindOne: "Remove current binding",
    menuClearPins: "Clear all bindings",
    menuPinsTitle: "Bindings",
    menuUnpin: "Clear bindings (follow selection)",
    menuNextTarget: "Switch to next bound target",
    menuHide: "Hide ball",
    menuShow: "Show ball",
    menuSettings: "Settings…",
    menuHelp: "How to use",
    wheelMove: "Move",
    wheelBind: "Bind",
    wheelEdit: "Edit",
    wheelSettings: "Settings",
    wheelColor: "Color",
    wheelBindNoSelection: "Select a node to bind first",
    wheelBindHint: "Bind the currently selected node",
    wheelEditHint: "Edit bindings",
    wheelSettingsHint: "Open settings",
    wheelColorHint: "Open color settings",
    editBindingsTitle: "Edit bindings",
    useBinding: "Use",
    currentBinding: "Current",
    noBindings: "No bound targets yet",
    colorTitle: "KKR eff. button colors",
    hotkey: "Custom hotkey (default Alt + -)",
    noNonRunningBound: "No bound non-running nodes",
    wheelCancel: "Stop",
    wheelCancelTip: "Cancel all tasks",
    wheelCancelDone: "All tasks cancelled",
    wheelCancelFailed: "Failed to cancel some tasks",
    noTarget: "No runnable target",
    noTargetHint: "Select a node first, or right-click the ball to pin one.",
    nodeDisabled: "Target node is muted/bypassed or not part of the executable graph.",
    nodeNotExecutable:
      "This node is not part of the executable graph (note/primitive node, or not connected to any output).",
    nodeNoOutput: "Target node has no output, cannot be run alone.",
    nodeGone: "The pinned node no longer exists. Please pin again.",
    queued: "Queued: {name}",
    queueFailed: "Failed to queue: {msg}",
    runFailed: "Execution failed: {msg}",
    queueFailTitle: "Submission failed",
    queueFailNodes: "Nodes with problems (click Locate to jump to it)",
    queueFailHint:
      "Common causes: a required input is not connected (e.g. an empty vae on VAEDecode), an upstream node was deleted/bypassed, or a model/image file is missing.",
    locate: "Locate",
    copyDetails: "Copy details",
    copied: "Error details copied",
    copyFailed: "Copy failed - details were printed to the console (F12)",
    targetLabel: "Target",
    nodeNotFound: "That node is not in the current workflow (maybe deleted)",
    wrapDisabled: "The PreviewAny wrapping option is disabled and this node is not an output node.",
    retryWithSink: "Server did not treat it as an output node - retried with a PreviewAny sink",
    errOutputsFailed: "A node in the target's dependency chain failed validation (see the list below)",
    errNoOutputs: "The server found no executable output node (target may be muted, bypassed or unconnected)",
    errMissingNodeType: "The workflow contains a node type that is not installed",
    shape: "Ball shape",
    highlightColor: "Highlight frame color",
    highlightFollow: "Highlight frame follows ball color",
    labelOnNode: "Show name and id above the frame",
    menuRename: "Rename current target",
    renameTitle: "Name this binding",
    renameLabel: "Display name (empty = show id only)",
    clearName: "Clear name",
    renamed: "Renamed to: {name}",
    clearedName: "Custom name cleared",
    nodeGroup: "{n} nodes",
    menuBindSelectedMulti: "Bind selected {n} nodes as one group",
    tipMulti: "runs {n} nodes together",
    skippedTargets: "{n} node(s) skipped (muted/bypassed or no output)",
    pinnedGroup: "Bound {n} nodes",
    framePadding: "Highlight frame padding (px)",
    moveTo: "Focus",
    moveToHint: "Center the canvas on the target node",
    movedTo: "Centered on: {name}",
    notOnCanvas: "Target is not on the current canvas (maybe inside a subgraph)",
    showPaddle: "Show the Move-to button on the left",
    finished: "Finished: {name}",
    pinned: "Pinned: {name}",
    pinnedMulti: "Bound {i}/{n}: {name}",
    pinRemoved: "Binding removed: {name}",
    unpinned: "All bindings cleared, following selection again.",
    noPinsHint: "No bound target yet: select a node, then right-click the ball to bind it",
    onlyOnePin: "Only 1 target bound — bind more nodes to switch with the wheel",
    ballShown: "Ball shown",
    ballHidden: "Ball hidden",
    settingsTitle: "KKR eff. button settings",
    size: "Ball size",
    autoHide: "Auto-hide the ball when nothing is selected",
    usePreviewAny: "Wrap non-output nodes with PreviewAny (recommended)",
    highlight: "Highlight the target node",
    showId: "Show node id on the ball",
    color: "Ball color",
    resetPos: "Reset ball position",
    save: "Save",
    close: "Close",
    helpTitle: "KKR eff. button — how to use",
    helpBody: `Left click the ball = run up to the target node (only that node and its dependencies).
Drag the ball = move it anywhere (position is remembered).
Hover the ball = open the wheel: Move / Bind / Edit bindings / Settings / Color.
Right click the ball = menu: bind / rename / remove binding / clear bindings / hide / settings.
Wheel over the ball = switch between multiple bound targets.
Ctrl + wheel = quickly resize the ball.
Alt + - = cycle through bound non-running nodes in binding order (customizable in settings).

A custom name shows as the big text on the ball with its #id underneath in small text;
the frame drawn around the target node also shows "name + #id" above it.
Settings let you change the ball color, the frame color, and the custom hotkey (shape is fixed to square).

"Follow selection" mode: the ball always targets the currently selected node.
"Pinned" mode: no matter what you select, the ball always runs the bound node (bind several, switch with the wheel).

Programmatic API (F12 console):
  qre.run()                     // run to current target
  qre.run(23)                   // run to node #23
  qre.run("Save Image")         // match by title
  qre.bind(23)                      // append binding for #23
  qre.bind(7, { replace: true })    // bind only #7
  qre.targets()                     // list bindings
  qre.use(1) / qre.next() / qre.prev()  // switch active target
  qre.remove(23) / qre.clear()      // remove / clear bindings
  qre.target() / qre.list()         // inspect target / list runnable nodes`,
    settingsSaved: "Settings saved",
    queueWaiting: "Queued",
    running: "Running",
  },
  ja: {
    tipNoTarget: "ノード未選択 / 未バインドです。ボールをクリックしてノードを選択",
    tipPinned: "固定バインド済み",
    tipPinnedMulti: "バインド {i}/{n}",
    tipFollow: "選択ノードに追従",
    tipScrollSwitch: "ホイールで切替",
    tipPinMissing: "バインドされたノードが現在のワークフローにありません",
    tipClickToRun: "クリックでこのノードまで実行",
    menuTitle: "KKR eff. button",
    menuRun: "このノードまで実行",
    menuPin: "選択ノードをバインド",
    menuBindSelected: "選択ノードをバインド",
    menuUnbindOne: "現在のバインドを解除",
    menuClearPins: "すべてのバインドをクリア",
    menuPinsTitle: "バインド一覧",
    menuUnpin: "バインドをクリアして選択追従に戻る",
    menuNextTarget: "次のバインド先へ切替",
    menuHide: "ボールを隠す",
    menuShow: "ボールを表示",
    menuSettings: "設定…",
    menuHelp: "使い方",
    wheelMove: "移動",
    wheelBind: "バインド",
    wheelEdit: "編集",
    wheelSettings: "設定",
    wheelColor: "色",
    wheelBindNoSelection: "先にバインドするノードを選択してください",
    wheelBindHint: "現在の選択ノードをバインド",
    wheelEditHint: "バインドを編集",
    wheelSettingsHint: "設定を開く",
    wheelColorHint: "色変更画面を開く",
    editBindingsTitle: "バインドを編集",
    useBinding: "切替",
    currentBinding: "現在",
    noBindings: "バインド先がありません",
    colorTitle: "KKR eff. button の色",
    hotkey: "カスタムショートカット（既定 Alt + -）",
    noNonRunningBound: "バインドされた非実行ノードがありません",
    wheelCancel: "停止",
    wheelCancelTip: "すべてのタスクをキャンセル",
    wheelCancelDone: "すべてのタスクをキャンセルしました",
    wheelCancelFailed: "一部のタスクをキャンセルできませんでした",
    noTarget: "実行可能な対象ノードがありません",
    noTargetHint: "先にノードを選択するか、ボールを右クリックして固定バインドしてください。",
    nodeDisabled: "対象ノードがミュート/バイパスされているか、実行可能グラフに接続されていないため実行できません。",
    nodeNotExecutable: "このノードは実行可能グラフにありません（ノート/プリミティブなど、または出力に接続されていません）。",
    nodeNoOutput: "対象ノードに出力がないため単独実行できません。",
    nodeGone: "以前のバインド先ノードが存在しません。再バインドしてください。",
    queued: "実行をキューに追加: {name}",
    queueFailed: "投入失敗: {msg}",
    runFailed: "実行失敗: {msg}",
    queueFailTitle: "投入失敗",
    queueFailNodes: "問題のあるノード（「移動」でキャンバスへ）",
    queueFailHint:
      "よくある原因: 必須入力が未接続（例: VAEDecode の vae）、上流ノードの削除/バイパス、モデル/画像ファイルの欠落や名前変更。",
    locate: "移動",
    copyDetails: "詳細をコピー",
    copied: "エラー詳細をクリップボードにコピーしました",
    copyFailed: "コピー失敗。詳細をコンソールに出力しました（F12）",
    targetLabel: "対象",
    nodeNotFound: "現在のワークフローにこのノードが見つかりません（削除された可能性）",
    wrapDisabled: "「非出力ノードを PreviewAny シンクで自動実行」がオフで、このノードは出力ノードではないため単独実行できません。",
    retryWithSink: "サーバーが出力ノードと認識しなかったため、PreviewAny シンクで再試行しました",
    errOutputsFailed: "対象ノードの依存チェーンに検証失敗のノードがあります（下の一覧を参照）",
    errNoOutputs: "サーバーに実行可能な出力ノードが見つかりません（対象が無効/バイパス/未接続）",
    errMissingNodeType: "ワークフローに未インストールのノードタイプがあります",
    shape: "ボールの形状",
    highlightColor: "ハイライト枠の色",
    highlightFollow: "ハイライト枠をボールの色に追従",
    labelOnNode: "枠の上に名前と番号を表示",
    menuRename: "現在の対象を名前変更",
    renameTitle: "バインド先に名前を付ける",
    renameLabel: "表示名（空欄なら番号のみ）",
    clearName: "名前をクリア",
    renamed: "名前を変更しました: {name}",
    clearedName: "カスタム名をクリアしました",
    nodeGroup: "{n} ノード",
    menuBindSelectedMulti: "選択中の {n} ノードをグループとしてバインド",
    tipMulti: "{n} ノードをまとめて実行",
    skippedTargets: "{n} ノードをスキップしました（ミュート/バイパスまたは出力なし）",
    pinnedGroup: "{n} ノードをバインドしました",
    framePadding: "ハイライト枠の余白（px）",
    moveTo: "移動",
    moveToHint: "対象ノードへ移動（キャンバスを中央に）",
    movedTo: "移動しました: {name}",
    notOnCanvas: "対象ノードが現在のキャンバスにありません（サブグラフ内の可能性）",
    showPaddle: "左側の「移動」ボタンを表示",
    finished: "実行完了: {name}",
    pinned: "固定バインド: {name}",
    pinnedMulti: "バインド {i}/{n}: {name}",
    pinRemoved: "バインドを解除: {name}",
    unpinned: "すべてのバインドをクリアし、選択追従に戻りました。",
    noPinsHint: "バインド先がありません: 先にノードを選択し、ボールを右クリックしてバインド",
    onlyOnePin: "対象は1つだけです。複数バインドするとホイールで切替できます",
    ballShown: "ボールを表示しました",
    ballHidden: "ボールを隠しました",
    settingsTitle: "KKR eff. button 設定",
    size: "ボールのサイズ",
    autoHide: "選択追従時、ノード未選択なら自動で隠す",
    usePreviewAny: "非出力ノードは PreviewAny シンクで自動実行（推奨）",
    highlight: "対象ノードをハイライト",
    showId: "ボールにノード番号を表示",
    color: "ボールの色",
    resetPos: "ボール位置をリセット",
    save: "保存",
    close: "閉じる",
    helpTitle: "KKR eff. button の使い方",
    helpBody: `左クリック = 対象ノードまで実行（そのノードと依存のみ）。
ドラッグ = ボールを移動（位置を記憶）。
ホバー = ホイールを展開: 移動 / バインド / 編集 / 設定 / 色。
右クリック = メニュー（バインド / 名前変更 / 解除 / クリア / 非表示 / 設定）。
ホイール操作 = 複数バインド先を切替。
Ctrl + ホイール = ボールのサイズを変更。
Alt + - = バインド済みの非実行ノードを順に移動（設定で変更可）。

設定ではボール色、枠色、カスタムショートカットを変更できます（形状は方形固定）。
「選択追従」= 選択したノードを実行対象にする。
「バインド」= 選択に関係なくバインド先を実行（複数バインドはホイールで切替）。`,
    settingsSaved: "設定を保存しました",
    queueWaiting: "待機中",
    running: "実行中",
  },
  ko: {
    tipNoTarget: "노드가 선택/바인딩되지 않았습니다. 볼을 클릭해 노드를 선택하세요",
    tipPinned: "고정 바인딩됨",
    tipPinnedMulti: "바인딩 {i}/{n}",
    tipFollow: "선택 노드 추종",
    tipScrollSwitch: "휠로 전환",
    tipPinMissing: "바인딩된 노드가 현재 워크플로에 없습니다",
    tipClickToRun: "클릭하여 이 노드까지 실행",
    menuTitle: "KKR eff. button",
    menuRun: "이 노드까지 실행",
    menuPin: "선택 노드 바인딩",
    menuBindSelected: "선택 노드 바인딩",
    menuUnbindOne: "현재 바인딩 해제",
    menuClearPins: "모든 바인딩 지우기",
    menuPinsTitle: "바인딩 목록",
    menuUnpin: "바인딩 지우고 선택 추종으로",
    menuNextTarget: "다음 바인딩 대상으로",
    menuHide: "볼 숨기기",
    menuShow: "볼 표시",
    menuSettings: "설정…",
    menuHelp: "사용법",
    wheelMove: "이동",
    wheelBind: "바인딩",
    wheelEdit: "편집",
    wheelSettings: "설정",
    wheelColor: "색상",
    wheelBindNoSelection: "먼저 바인딩할 노드를 선택하세요",
    wheelBindHint: "현재 선택 노드 바인딩",
    wheelEditHint: "바인딩 편집",
    wheelSettingsHint: "설정 열기",
    wheelColorHint: "색상 변경 화면 열기",
    editBindingsTitle: "바인딩 편집",
    useBinding: "전환",
    currentBinding: "현재",
    noBindings: "바인딩 대상이 없습니다",
    colorTitle: "KKR eff. button 색상",
    hotkey: "사용자 지정 단축키 (기본 Alt + -)",
    noNonRunningBound: "바인딩된 비실행 노드가 없습니다",
    wheelCancel: "중지",
    wheelCancelTip: "모든 작업 취소",
    wheelCancelDone: "모든 작업을 취소했습니다",
    wheelCancelFailed: "일부 작업을 취소하지 못했습니다",
    noTarget: "실행 가능한 대상 노드가 없습니다",
    noTargetHint: "먼저 노드를 선택하거나 볼을 마우스 오른쪽 버튼으로 클릭해 고정 바인딩하세요.",
    nodeDisabled: "대상 노드가 음소거/우회되었거나 실행 가능한 그래프에 연결되지 않아 실행할 수 없습니다.",
    nodeNotExecutable: "이 노드는 실행 가능한 그래프에 없습니다(노트/원시 값 또는 출력에 연결되지 않음).",
    nodeNoOutput: "대상 노드에 출력이 없어 단독 실행할 수 없습니다.",
    nodeGone: "이전에 바인딩한 노드가 존재하지 않습니다. 다시 바인딩하세요.",
    queued: "실행 대기열에 추가됨: {name}",
    queueFailed: "제출 실패: {msg}",
    runFailed: "실행 실패: {msg}",
    queueFailTitle: "제출 실패",
    queueFailNodes: "문제가 있는 노드 (「이동」을 눌러 캔버스로)",
    queueFailHint:
      "흔한 원인: 필수 입력 미연결(예: VAEDecode의 vae), 업스트림 노드 삭제/우회, 모델/이미지 파일 누락 또는 이름 변경.",
    locate: "이동",
    copyDetails: "세부 정보 복사",
    copied: "오류 세부 정보를 클립보드에 복사했습니다",
    copyFailed: "복사 실패. 세부 정보를 콘솔에 출력했습니다(F12)",
    targetLabel: "대상",
    nodeNotFound: "현재 워크플로에서 이 노드를 찾을 수 없습니다(삭제되었을 수 있음)",
    wrapDisabled: "「비출력 노드를 PreviewAny 싱크로 자동 실행」이 꺼져 있고 이 노드는 출력 노드가 아니어서 단독 실행할 수 없습니다.",
    retryWithSink: "서버가 출력 노드로 인식하지 않아 PreviewAny 싱크로 재시도했습니다",
    errOutputsFailed: "대상 노드의 의존 체인에 검증 실패 노드가 있습니다(아래 목록 참조)",
    errNoOutputs: "서버에서 실행 가능한 출력 노드를 찾지 못했습니다(대상이 비활성/우회/미연결)",
    errMissingNodeType: "워크플로에 설치되지 않은 노드 유형이 있습니다",
    shape: "볼 모양",
    highlightColor: "바인딩 프레임 색상",
    highlightFollow: "프레임 색상을 볼 색상에 맞춤",
    labelOnNode: "프레임 위에 이름과 번호 표시",
    menuRename: "현재 대상 이름 변경",
    renameTitle: "바인딩 대상 이름 지정",
    renameLabel: "표시 이름(비우면 번호만 표시)",
    clearName: "이름 지우기",
    renamed: "이름 변경됨: {name}",
    clearedName: "사용자 지정 이름을 지웠습니다",
    nodeGroup: "{n}개 노드",
    menuBindSelectedMulti: "선택한 {n}개 노드를 그룹으로 바인딩",
    tipMulti: "{n}개 노드 함께 실행",
    skippedTargets: "{n}개 노드를 건너뜀(음소거/우회 또는 출력 없음)",
    pinnedGroup: "{n}개 노드 바인딩됨",
    framePadding: "바인딩 프레임 여백(px)",
    moveTo: "이동",
    moveToHint: "대상 노드로 이동(캔버스 중앙 정렬)",
    movedTo: "이동됨: {name}",
    notOnCanvas: "대상 노드가 현재 캔버스에 없습니다(서브그래프 내부일 수 있음)",
    showPaddle: "왼쪽 「이동」 버튼 표시",
    finished: "실행 완료: {name}",
    pinned: "고정 바인딩: {name}",
    pinnedMulti: "바인딩 {i}/{n}: {name}",
    pinRemoved: "바인딩 해제: {name}",
    unpinned: "모든 바인딩을 지우고 선택 추종으로 돌아왔습니다.",
    noPinsHint: "바인딩 대상이 없습니다: 먼저 노드를 선택한 뒤 볼을 마우스 오른쪽 버튼으로 클릭해 바인딩하세요",
    onlyOnePin: "대상이 1개뿐입니다. 여러 개를 바인딩하면 휠로 전환할 수 있습니다",
    ballShown: "볼을 표시했습니다",
    ballHidden: "볼을 숨겼습니다",
    settingsTitle: "KKR eff. button 설정",
    size: "볼 크기",
    autoHide: "선택 추종 시 노드가 없으면 볼 자동 숨기기",
    usePreviewAny: "비출력 노드를 PreviewAny 싱크로 자동 실행(권장)",
    highlight: "대상 노드 강조",
    showId: "볼에 노드 번호 표시",
    color: "볼 색상",
    resetPos: "볼 위치 초기화",
    save: "저장",
    close: "닫기",
    helpTitle: "KKR eff. button 사용법",
    helpBody: `왼쪽 클릭 = 대상 노드까지 실행(해당 노드와 의존성만).
드래그 = 볼 이동(위치 기억).
호버 = 휠 펼치기: 이동 / 바인딩 / 편집 / 설정 / 색상.
우클릭 = 메뉴(바인딩 / 이름 변경 / 해제 / 모두 지우기 / 숨기기 / 설정).
휠 = 여러 바인딩 대상 전환.
Ctrl + 휠 = 볼 크기 조절.
Alt + - = 바인딩된 비실행 노드를 순서대로 이동(설정에서 변경 가능).

설정에서 볼 색상, 프레임 색상, 사용자 지정 단축키를 변경할 수 있습니다(모양은 사각형 고정).
「선택 추종」= 선택한 노드를 실행 대상으로.
「바인딩」= 선택과 무관하게 바인딩된 노드를 실행(여러 개는 휠로 전환).`,
    settingsSaved: "설정이 저장되었습니다",
    queueWaiting: "대기 중",
    running: "실행 중",
  },
};

const T = (key, vars) => {
  let text = I18N[LANG]?.[key] ?? I18N.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
};

/* -------------------------------------------------------------------------- */
/* 悬浮球形状                                                                  */
/* -------------------------------------------------------------------------- */

const SHAPES = [
  { key: "circle", zh: "圆形", en: "Circle" },
  { key: "square", zh: "矩形", en: "Rectangle" },
];

const shapeLabel = (key) => {
  const s = SHAPES.find((x) => x.key === key) ?? SHAPES[0];
  return LANG === "zh" ? s.zh : s.en;
};

/** 兼容传入 key / 中文名 / 英文名 */
const shapeKey = (value) => {
  const s = SHAPES.find((x) => x.key === value || x.zh === value || x.en === value);
  return s ? s.key : SHAPES[0].key;
};

const SHAPE_POLYGONS = {
  triangle: { points: [[50, 3], [97, 93], [3, 93]], radius: 0 },
  triangleRound: { points: [[50, 3], [97, 93], [3, 93]], radius: 16 },
  triangleDown: { points: [[3, 7], [97, 7], [50, 97]], radius: 0 },
  triangleDownRound: { points: [[3, 7], [97, 7], [50, 97]], radius: 16 },
  diamond: { points: [[50, 2], [98, 50], [50, 98], [2, 50]], radius: 10 },
};

/**
 * 把多边形转成「带圆角」的 clip-path 多边形（坐标用百分比，容器是正方形所以圆角是正圆）。
 * radius = 0 时就是普通多边形。
 */
function roundedPolygonPoints(points, radius) {
  const src = points.map(([x, y]) => [x, y]);
  if (radius <= 0) {
    return src;
  }
  const n = src.length;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const len = (v) => Math.hypot(v[0], v[1]) || 1e-6;
  const unit = (v) => [v[0] / len(v), v[1] / len(v)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const out = [];

  for (let i = 0; i < n; i++) {
    const prev = src[(i - 1 + n) % n];
    const cur = src[i];
    const next = src[(i + 1) % n];
    const v1 = unit(sub(prev, cur));
    const v2 = unit(sub(next, cur));
    const r = Math.min(radius, len(sub(prev, cur)) / 2.2, len(sub(next, cur)) / 2.2);
    const theta = Math.acos(Math.max(-1, Math.min(1, dot(v1, v2))));
    const bis = unit([v1[0] + v2[0], v1[1] + v2[1]]);
    const dist = r / Math.max(0.2, Math.sin(theta / 2));
    const center = [cur[0] + bis[0] * dist, cur[1] + bis[1] * dist];
    const a1 = [cur[0] + v1[0] * r, cur[1] + v1[1] * r];
    const a2 = [cur[0] + v2[0] * r, cur[1] + v2[1] * r];
    const start = Math.atan2(a1[1] - center[1], a1[0] - center[0]);
    const end = Math.atan2(a2[1] - center[1], a2[0] - center[0]);
    let delta = end - start;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    for (let s = 0; s <= 6; s++) {
      const a = start + (delta * s) / 6;
      out.push([center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r]);
    }
  }
  return out;
}

const clipPathFromPoints = (pts) =>
  `polygon(${pts.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(", ")})`;

const shapeClipPath = (shape) => {
  const def = SHAPE_POLYGONS[shapeKey(shape)];
  return def ? clipPathFromPoints(roundedPolygonPoints(def.points, def.radius)) : "";
};

/** 任意形状的外轮廓多边形（0~100 的百分比坐标），用来算侧键该贴多高 */
function shapePolygonPoints(shape) {
  const key = shapeKey(shape);
  const def = SHAPE_POLYGONS[key];
  if (def) return roundedPolygonPoints(def.points, def.radius);

  const rect = [[0, 0], [100, 0], [100, 100], [0, 100]];
  if (key === "rounded") return roundedPolygonPoints(rect, 28);
  if (key === "square") return roundedPolygonPoints(rect, 12);

  // 圆形：48 边形近似
  const pts = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    pts.push([50 + 50 * Math.cos(a), 50 + 50 * Math.sin(a)]);
  }
  return pts;
}

/** 竖直线 x = xPercent 与多边形相交的上下端点（百分比） */
function shapeSpanAtX(points, xPercent) {
  const ys = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const lo = Math.min(a[0], b[0]);
    const hi = Math.max(a[0], b[0]);
    if (xPercent < lo || xPercent > hi) continue;
    const dx = b[0] - a[0];
    const t = Math.abs(dx) < 1e-6 ? 0 : (xPercent - a[0]) / dx;
    ys.push(a[1] + t * (b[1] - a[1]));
  }
  if (!ys.length) return null;
  return [Math.min(...ys), Math.max(...ys)];
}

/* -------------------------------------------------------------------------- */
/* 持久化 / 配置                                                              */
/* -------------------------------------------------------------------------- */

const LS = {
  config: "qre.config.v1",
  pins: "qre.pins.v2",
  legacyPin: "qre.pin.v1",
  ball: "qre.ball.v1",
};

const DEFAULT_CONFIG = {
  ballSize: 60,
  autoHide: true,
  usePreviewAny: true,
  highlight: true,
  showId: true,
  color: "#b8693a",
  shape: "circle",
  highlightFollow: true,
  highlightColor: "#b8693a",
  labelOnNode: true,
  framePadding: 12,
  showPaddle: false,
  hotkey: "Alt+-",
};

// 设置面板 id <-> 配置字段
const SETTING_IDS = {
  "QuickRunEverywhere.BallSize": "ballSize",
  "QuickRunEverywhere.AutoHide": "autoHide",
  "QuickRunEverywhere.UsePreviewAny": "usePreviewAny",
  "QuickRunEverywhere.HighlightTarget": "highlight",
  "QuickRunEverywhere.ShowNodeId": "showId",
  "QuickRunEverywhere.Color": "color",
  "QuickRunEverywhere.Shape": "shape",
  "QuickRunEverywhere.HighlightFollow": "highlightFollow",
  "QuickRunEverywhere.HighlightColor": "highlightColor",
  "QuickRunEverywhere.ShowLabelOnNode": "labelOnNode",
  "QuickRunEverywhere.FramePadding": "framePadding",
  "QuickRunEverywhere.Hotkey": "hotkey",
};

const FIELD_TO_SETTING_ID = Object.fromEntries(
  Object.entries(SETTING_IDS).map(([id, field]) => [field, id])
);

// "registering" 期间来自原生设置 store 的 onChange 是初始化调用，不能覆盖本地配置
let bootPhase = "registering";

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (e) {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* ignore */
  }
}

const config = Object.assign({}, DEFAULT_CONFIG, readJSON(LS.config, {}));
config.color = matteColor(config.color);
config.highlightColor = matteColor(config.highlightColor);
// 悬浮球位置/尺寸
const ballState = Object.assign({ x: null, y: null, hidden: false }, readJSON(LS.ball, {}));

/* -------------------------------------------------------------------------- */
/* 绑定列表：可以绑定多个目标，鼠标悬停在悬浮球上用滚轮切换                        */
/* -------------------------------------------------------------------------- */

function clampIndex(index, length) {
  if (!length) return 0;
  return ((Math.trunc(index) % length) + length) % length;
}

const pinState = (() => {
  const saved = readJSON(LS.pins, null);
  const legacy = readJSON(LS.legacyPin, null);
  const raw = saved && Array.isArray(saved.items) ? saved.items : legacy ? [legacy] : [];
  const items = raw.map(normalizePinItem).filter((it) => it.nodes.length > 0);
  return { items, index: clampIndex(Number(saved?.index) || 0, items.length) };
})();

/**
 * 一条绑定 = 一组节点：`{ name?, nodes: [{ id, title, type }] }`
 * （v1/v2 的单节点绑定会自动迁移过来）
 */
function normalizePinItem(raw) {
  if (!raw) return { nodes: [] };
  if (Array.isArray(raw.nodes)) {
    return {
      name: raw.name,
      nodes: raw.nodes
        .filter((n) => n && n.id !== undefined)
        .map((n) => ({ id: n.id, title: n.title, type: n.type })),
    };
  }
  if (raw.id !== undefined) {
    return { name: raw.name, nodes: [{ id: raw.id, title: raw.title, type: raw.type }] };
  }
  return { nodes: [] };
}

function savePins() {
  writeJSON(LS.pins, { items: pinState.items, index: pinState.index });
}

const hasPins = () => pinState.items.length > 0;
const activePin = () => (hasPins() ? pinState.items[clampIndex(pinState.index, pinState.items.length)] : null);
const pinNodes = (item) => (item && Array.isArray(item.nodes) ? item.nodes : []);

/** 绑定里的编号文本：#70 / #70,#41 / #70 +2 */
function pinIdText(item) {
  const ids = pinNodes(item).map((n) => `#${n.id}`);
  if (!ids.length) return "";
  if (ids.length <= 2) return ids.join(",");
  return `${ids[0]} +${ids.length - 1}`;
}

/** 绑定显示名：自定义名字 > 单节点标题 > "N 个节点" */
function pinLabel(item) {
  if (!item) return "";
  if (item.name) return item.name;
  const nodes = pinNodes(item);
  if (nodes.length === 1) return nodes[0].title ?? "";
  return T("nodeGroup", { n: nodes.length });
}

const runtime = {
  targets: [],
  target: null,
  targetSource: "follow", // follow | pin
  phase: "idle", // idle | queued | running | done | error
  progress: 0,
  activePromptId: null,
  hover: false,
  menuOpen: false,
};

function saveConfig() {
  writeJSON(LS.config, config);
}

/* -------------------------------------------------------------------------- */
/* 通用小工具                                                                  */
/* -------------------------------------------------------------------------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function nodeLabel(node) {
  if (!node) return "?";
  return `${node.title || node.type || "Node"} #${node.id}`;
}

function clamp(v, min, max) {
  return Math.min(Math.max(v, min), max);
}

function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex).trim());
  if (!m) return null;
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
}

/** 亮一点 / 暗一点的同色系，用于渐变 */
function shade(hex, amount) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const f = (c) => {
    const v = amount >= 0 ? c + (255 - c) * amount : c * (1 + amount);
    return Math.round(clamp(v, 0, 255));
  };
  return `rgb(${f(rgb.r)}, ${f(rgb.g)}, ${f(rgb.b)})`;
}

function rgbToHex(r, g, b) {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
    }
    h /= 6;
  }
  return { h, s, l };
}

function hslToRgb(h, s, l) {
  const hue = ((h % 1) + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const conv = (t) => {
    let v = t;
    if (v < 0) v += 1;
    if (v > 1) v -= 1;
    if (v < 1 / 6) return p + (q - p) * 6 * v;
    if (v < 1 / 2) return q;
    if (v < 2 / 3) return p + (q - p) * (2 / 3 - v) * 6;
    return p;
  };
  return { r: conv(hue + 1 / 3) * 255, g: conv(hue) * 255, b: conv(hue - 1 / 3) * 255 };
}

/** 限亮度、降饱和的哑光色：避免糖果色高反光 / 高亮刺眼。 */
function matteColor(value, maxS = 0.56, maxL = 0.5) {
  const rgb = hexToRgb(toHex6(value)) || hexToRgb(DEFAULT_CONFIG.color);
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const s = Math.min(hsl.s, maxS);
  const l = Math.min(Math.max(hsl.l, 0.18), maxL);
  const out = hslToRgb(hsl.h, s, l);
  return rgbToHex(out.r, out.g, out.b);
}

/* -------------------------------------------------------------------------- */
/* 节点工具                                                                    */
/* -------------------------------------------------------------------------- */

/** 遍历所有图层（含子图）的节点 */
function collectNodes(graph, out = []) {
  if (!graph) return out;
  const list = graph._nodes ?? [];
  for (const n of list) {
    out.push(n);
    if (n?.subgraph) collectNodes(n.subgraph, out);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 几何缓存：画布每帧都要画绑定框，绝不能每帧去查 DOM / 遍历整张图               */
/* -------------------------------------------------------------------------- */

const domRectDelta = new Map(); // nodeId -> { left, top, right, bottom, at }
const DOM_RECT_TTL = 2000;
let nodeListCache = null;
let nodeListCacheAt = 0;

/** 图变了（加载工作流、增删节点等）就把缓存清掉 */
function invalidateGeometryCache() {
  domRectDelta.clear();
  nodeListCache = null;
  nodeListCacheAt = 0;
}

function allNodes() {
  // 图还没初始化时不要去碰 app.rootGraph / app.graph（它们会往控制台报错）
  if (!app?.isGraphReady) return [];
  const now = Date.now();
  // 悬停/切目标时会反复要节点列表，缓存 1 秒（图变了会被 graphChanged 立刻清掉）
  if (nodeListCache && now - nodeListCacheAt < 1000) return nodeListCache;
  nodeListCache = collectNodes(app.rootGraph);
  nodeListCacheAt = now;
  return nodeListCache;
}

function activeGraph() {
  return app?.canvas?.graph ?? app?.rootGraph ?? app?.graph ?? null;
}

function findNodeById(id) {
  const list = allNodes();
  return list.find((n) => String(n.id) === String(id)) ?? null;
}

/** 把各种「节点引用」解析成节点对象：数字 / "#12" / 标题 / "标题 #12" / 类名 / 节点对象 */
function resolveNodeRef(ref) {
  if (!ref) return null;
  if (typeof ref === "object" && ref.id !== undefined && ref.pos) return ref; // LGraphNode

  const list = allNodes();
  if (typeof ref === "number") {
    return list.find((n) => String(n.id) === String(ref)) ?? null;
  }

  const s = String(ref).trim();
  if (!s) return null;
  if (s.startsWith("#")) {
    const id = s.slice(1);
    const byId = list.find((n) => String(n.id) === id);
    if (byId) return byId;
  }
  if (/^\d+$/.test(s)) {
    const byId = list.find((n) => String(n.id) === s);
    if (byId) return byId;
  }

  const lower = s.toLowerCase();
  const exactTitle = list.find((n) => String(n.title ?? "").toLowerCase() === lower);
  if (exactTitle) return exactTitle;

  const titleWithId = list.find((n) => `${n.title ?? ""} #${n.id}`.toLowerCase() === lower);
  if (titleWithId) return titleWithId;

  const byType = list.filter((n) => String(n.comfyClass ?? n.type ?? "").toLowerCase() === lower);
  if (byType.length) return byType[byType.length - 1];

  const contains = list.filter((n) => String(n.title ?? "").toLowerCase().includes(lower));
  return contains.length ? contains[contains.length - 1] : null;
}

/** 是否是 OUTPUT_NODE（服务端部分执行只认这类节点） */
let outputNodeTypes = null;
async function loadOutputNodeTypes() {
  if (outputNodeTypes) return outputNodeTypes;
  outputNodeTypes = new Set();
  try {
    const defs = await api.getNodeDefs();
    for (const [type, def] of Object.entries(defs ?? {})) {
      if (def?.output_node) outputNodeTypes.add(type);
    }
  } catch (e) {
    console.warn("[QuickRunEverywhere] 读取 /object_info 失败，回退到本地判断", e);
  }
  return outputNodeTypes;
}

async function isOutputNode(node) {
  const type = node?.comfyClass ?? node?.type;
  if (!type) return false;
  await loadOutputNodeTypes();
  if (outputNodeTypes?.size) return outputNodeTypes.has(type);
  // 兜底：前端本地标记
  return Boolean(node?.constructor?.nodeData?.output_node);
}

const MODE_NEVER = 2;
const MODE_BYPASS = 4;
const isDisabledNode = (node) => node?.mode === MODE_NEVER || node?.mode === MODE_BYPASS;

/**
 * 在 API Prompt 中找出该节点对应的执行 id。
 * 根图节点就是 String(node.id)；子图节点会被展开成 "12:3" 这样的执行 id。
 */
function resolveExecutionId(node, promptOutput) {
  const idStr = String(node.id);
  const type = node?.comfyClass ?? node?.type;
  const sameType = (key) => {
    const cls = promptOutput[key]?.class_type;
    return cls === type || cls === node?.type;
  };

  if (promptOutput[idStr] && sameType(idStr)) return idStr;

  const candidates = Object.keys(promptOutput).filter(sameType);
  if (!candidates.length) return null;

  const tail = candidates.find((k) => k === idStr || k.endsWith(`:${idStr}`));
  if (tail) return tail;

  const title = node?.title;
  if (title) {
    const byTitle = candidates.find((k) => promptOutput[k]?._meta?.title === title);
    if (byTitle) return byTitle;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* UI：toast                                                                   */
/* -------------------------------------------------------------------------- */

let toastBox = null;

function toast(message, kind = "info", ms = 2600) {
  if (!toastBox) {
    toastBox = el("div", "qre-toasts");
    document.body.appendChild(toastBox);
  }
  const item = el("div", `qre-toast ${kind}`, message);
  toastBox.appendChild(item);
  setTimeout(() => {
    item.style.transition = "opacity .25s ease, transform .25s ease";
    item.style.opacity = "0";
    item.style.transform = "translateY(-6px)";
    setTimeout(() => item.remove(), 260);
  }, ms);
}

/* -------------------------------------------------------------------------- */
/* 排错                                                                       */
/* -------------------------------------------------------------------------- */

class QreError extends Error {
  constructor(code, detail) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

function describeError(err) {
  if (err instanceof QreError) {
    switch (err.code) {
      case "no-target":
        return T("noTargetHint");
      case "node-disabled":
        return `${T("nodeDisabled")}${err.detail ? ` (${err.detail})` : ""}`;
      case "node-not-executable":
        return T("nodeNotExecutable");
      case "no-output":
        return T("nodeNoOutput");
      case "wrap-disabled":
        return T("wrapDisabled");
      case "node-gone":
        return T("nodeGone");
      default:
        return err.message;
    }
  }
  const resp = err?.response ?? err?.responseJson;
  if (resp?.error) {
    const e = resp.error;
    if (typeof e === "string") return e;
    return e.message ? `${e.message}${e.details ? ` — ${e.details}` : ""}` : JSON.stringify(e);
  }
  const nodeErrors = resp?.node_errors;
  if (nodeErrors && typeof nodeErrors === "object") {
    const first = Object.values(nodeErrors)[0];
    const msg = first?.errors?.[0]?.message ?? first?.message;
    if (msg) return msg;
  }
  return err?.message || String(err);
}

/** 从服务端返回里提取每个出错节点的信息 */
function collectNodeErrors(err) {
  const resp = err?.response ?? err?.responseJson ?? null;
  const nodeErrors = resp?.node_errors;
  if (!nodeErrors || typeof nodeErrors !== "object") return [];
  const out = [];
  for (const [id, info] of Object.entries(nodeErrors)) {
    const list = Array.isArray(info?.errors) ? info.errors : [];
    for (const e of list) {
      out.push({
        id: String(id),
        classType: info?.class_type ?? "",
        message: e?.message ?? "",
        details: e?.details ?? "",
        inputName: e?.extra_info?.input_name ?? "",
      });
    }
  }
  return out;
}

/** 服务端返回里的一句话描述 */
function errorSummary(err) {
  const resp = err?.response ?? err?.responseJson ?? null;
  const e = resp?.error;
  if (typeof e === "string") return e;
  if (e && typeof e === "object") {
    const known = {
      prompt_outputs_failed_validation: T("errOutputsFailed"),
      prompt_no_outputs: T("errNoOutputs"),
      missing_node_type: T("errMissingNodeType"),
    };
    if (e.type && known[e.type]) return known[e.type];
    const parts = [e.message, e.details].filter(Boolean);
    if (parts.length) return parts.join(" / ");
    if (e.type) return e.type;
  }
  return err?.message || String(err);
}

/**
 * 提交失败时给用户看的那句话。
 * 「Prompt outputs failed validation」这种套话没用，优先落到具体节点上。
 */
function describeQueueError(err) {
  if (err instanceof QreError) return describeError(err);
  const nodes = collectNodeErrors(err);
  if (nodes.length === 1) {
    const n = nodes[0];
    return `${n.classType || "node"} #${n.id}: ${n.message}${n.details ? ` (${n.details})` : ""}`;
  }
  const summary = errorSummary(err);
  return nodes.length > 1 ? `${summary} (${nodes.length} nodes)` : summary;
}

/** 服务端说「没有输出」= 它不认这个节点是输出节点 */
function isNoOutputsError(err) {
  const resp = err?.response ?? err?.responseJson ?? null;
  const e = resp?.error;
  const type = e && typeof e === "object" ? e.type : null;
  const msg = typeof e === "string" ? e : e?.message ?? err?.message ?? "";
  return type === "prompt_no_outputs" || /no outputs/i.test(String(msg));
}

/** 把画布定位到某个节点 */
function focusNode(node) {
  const canvas = app?.canvas;
  if (!canvas || !node) return false;
  try {
    canvas.centerOnNode?.(node);
    if (typeof canvas.selectNode === "function") canvas.selectNode(node);
    else canvas.selectNodes?.([node]);
    canvas.setDirty?.(true, true);
    return true;
  } catch (e) {
    console.warn("[QuickRunEverywhere] locate node failed", e);
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* 核心：运行到某个节点                                                         */
/* -------------------------------------------------------------------------- */

/**
 * 构造并提交「部分执行」请求。
 * @returns {Promise<{prompt_id?: string, number?: number}>}
 */
/** 把「要跑的节点」整理成任务列表：静音的/没有输出的直接跳过 */
async function collectRunTasks(nodes) {
  const tasks = [];
  for (const node of nodes ?? []) {
    if (!node) continue;
    if (isDisabledNode(node)) continue;
    const isOutput = await isOutputNode(node);
    if (!isOutput && !node.outputs?.length) continue;
    if (!isOutput && !config.usePreviewAny) continue;
    tasks.push({ node, isOutput });
  }
  return tasks;
}

/** 提交「一组节点」的部分执行 */
async function queueToNodes(nodes) {
  const requested = (nodes ?? []).filter(Boolean);
  if (!requested.length) throw new QreError("no-target");

  const tasks = await collectRunTasks(requested);
  if (!tasks.length) {
    const muted = requested.filter(isDisabledNode);
    throw new QreError(muted.length ? "node-disabled" : "no-output", requested[0]?.type);
  }
  const skipped = requested.length - tasks.length;
  if (skipped > 0) toast(T("skippedTargets", { n: skipped }), "warn", 2600);

  // 尽量走原生 app.queuePrompt：Use Everywhere / Anything Everywhere 这类扩展
  // 只在 app.queuePrompt 的调用栈里才把广播连接注入到 prompt（它内部有
  // in_queuePrompt 判断），自己直接调 graphToPrompt 会拿到「没注入连接」的图，
  // 于是 vae 之类的输入就是空的。顺便控件的 beforeQueued / afterQueued 钩子也能正常跑。
  if (typeof app.queuePrompt === "function") {
    return await queueViaApp(tasks);
  }

  // 老前端兜底：自己拼 prompt 提交（这条路径拿不到其它扩展的入队钩子）
  const graphPrompt = await app.graphToPrompt();
  const baseOutput = graphPrompt?.output ?? {};
  const resolved = [];
  for (const t of tasks) {
    const execId = resolveExecutionId(t.node, baseOutput);
    if (execId) resolved.push({ node: t.node, execId, isOutput: t.isOutput });
  }
  if (!resolved.length) throw new QreError("node-not-executable", tasks[0].node.type);
  const plan = buildQueuePlan(baseOutput, resolved);
  return await submitPrompt(plan, graphPrompt?.workflow);
}

/**
 * 借原生 app.queuePrompt 提交，并在它调用 api.queuePrompt 的那一刻，
 * 把请求换成「部分执行 + 必要时带 PreviewAny 汇点」的版本。
 */
async function queueViaApp(tasksIn) {
  await waitWhileAppBusy();

  const originalApiQueue = api.queuePrompt;
  let captured = null;
  let capturedError = null;

  api.queuePrompt = async function (number, body, options) {
    try {
      const output = Object.assign({}, body?.output ?? {});

      const resolved = [];
      for (const t of tasksIn) {
        const execId = resolveExecutionId(t.node, output);
        if (!execId || !output[execId]) continue;
        resolved.push({ node: t.node, execId, isOutput: t.isOutput });
      }
      if (!resolved.length) throw new QreError("node-not-executable", tasksIn[0]?.node?.type);

      const submit = (plan) =>
        originalApiQueue.call(
          this,
          number,
          Object.assign({}, body, { output: plan.prompt }),
          Object.assign({}, options, { partialExecutionTargets: plan.targets })
        );

      let plan = buildQueuePlan(output, resolved);
      try {
        captured = await submit(plan);
      } catch (err) {
        // 兜底：个别自定义节点把 OUTPUT_NODE 写成非 True 的等价写法，
        // 前端 /object_info 认为它是输出节点、服务端的 is True 判断却不认 -> 用汇点再试
        if (plan.mode !== "direct" || !isNoOutputsError(err)) throw err;
        console.warn("[QuickRunEverywhere] server rejected output node, retrying with PreviewAny sink");
        toast(T("retryWithSink"), "info", 2200);
        plan = buildQueuePlan(output, resolved, true);
        captured = await submit(plan);
      }
      return captured;
    } catch (err) {
      capturedError = err;
      throw err;
    }
  };

  try {
    await app.queuePrompt(0, 1, { queueNodeIds: tasksIn.map((t) => String(t.node.id)) });
  } finally {
    api.queuePrompt = originalApiQueue;
  }

  if (capturedError) throw capturedError;
  return captured ?? {};
}

/**
 * 原生队列一次只处理一个提交：如果它正忙，我们的请求会被丢进它自己的队列里，
 * 那时再注入汇点就晚了。所以先等它空下来。
 */
async function waitWhileAppBusy(maxMs = 30000) {
  const started = Date.now();
  while ((app?.processingQueue || (app?.queueItems?.length ?? 0) > 0) && Date.now() - started < maxMs) {
    await new Promise((r) => setTimeout(r, 120));
  }
}

/** 往 prompt 里加一个 PreviewAny 汇点，让这个节点也能作为部分执行目标 */
function addSink(prompt, execId) {
  const base = `__qre_sink__${execId}`.replace(/[^\w:.-]/g, "_");
  let sinkId = base;
  let i = 1;
  while (prompt[sinkId]) sinkId = `${base}_${i++}`;

  prompt[sinkId] = {
    inputs: { source: [execId, 0] },
    class_type: "PreviewAny",
    _meta: { title: "KKR eff. button" },
  };
  return sinkId;
}

/**
 * 组装一次提交：prompt + partial_execution_targets。
 * 输出节点直接用自己，其它节点各加一个 PreviewAny 汇点；
 * forceSink = true 时（服务端不认输出节点的兜底）全部改用汇点。
 */
function buildQueuePlan(baseOutput, resolved, forceSink = false) {
  const prompt = Object.assign({}, baseOutput);
  const targets = [];
  let usedSink = false;
  for (const t of resolved) {
    if (forceSink || !t.isOutput) {
      targets.push(addSink(prompt, t.execId));
      usedSink = true;
    } else {
      targets.push(t.execId);
    }
  }
  return { prompt, targets, mode: usedSink ? "sink" : "direct" };
}

/** 真正发请求：POST /api/prompt + partial_execution_targets */
async function submitPrompt(plan, workflow) {
  const body = { output: plan.prompt, workflow };
  const options = { partialExecutionTargets: plan.targets };

  if (typeof api.queuePrompt === "function") {
    return (await api.queuePrompt(0, body, options)) ?? {};
  }

  // 极老版本前端兜底：直接 POST /prompt
  const res = await api.fetchApi("/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: api.clientId ?? "",
      prompt: plan.prompt,
      partial_execution_targets: plan.targets,
      extra_data: { extra_pnginfo: { workflow } },
    }),
  });
  if (res.status !== 200) {
    let detail = await res.text();
    try {
      detail = JSON.parse(detail);
    } catch (e) {
      /* 保持文本 */
    }
    const err = new Error(typeof detail === "string" ? detail : detail?.error?.message ?? "submit failed");
    err.response = detail;
    throw err;
  }
  return (await res.json()) ?? {};
}

async function runToTarget() {
  const nodes = (runtime.targets ?? []).filter(Boolean);
  if (!nodes.length) {
    toast(T("noTarget"), "warn");
    return null;
  }
  if (runtime.phase === "queued" || runtime.phase === "running") {
    // 允许继续排队（与 ComfyUI 原生行为一致）
  }

  try {
    const res = await queueToNodes(nodes);
    runtime.activePromptId = res.prompt_id ?? null;
    setPhase("queued");
    // 看门狗：极端情况下（打断、事件丢失）别让球一直转
    setTimeout(
      () => {
        if (runtime.phase === "queued" || runtime.phase === "running") setPhase("idle");
      },
      5 * 60 * 1000
    );
    flash("ok");
    toast(T("queued", { name: describeTargets() }), "ok");
    return res;
  } catch (err) {
    console.warn("[QuickRunEverywhere] queue failed:", err?.message ?? err, err);
    setPhase("idle");
    flash("error");
    toast(T("queueFailed", { msg: describeQueueError(err) }), "error", 8000);
    showQueueErrorDialog(err, nodes[0]);
    return null;
  }
}

/** 轮盘「停止」：中断正在运行的任务 + 清空所有排队任务。 */
async function cancelAllTasks() {
  const headers = { "Content-Type": "application/json" };
  const post = (path, body) =>
    api.fetchApi(path, { method: "POST", headers, body: JSON.stringify(body) });
  const results = await Promise.allSettled([
    post("/interrupt", {}),
    post("/queue", { clear: true }),
  ]);
  setPhase("idle");
  runtime.progress = 0;
  const failed = results.some(
    (r) => r.status === "rejected" || (r.value && r.value.ok === false)
  );
  toast(failed ? T("wheelCancelFailed") : T("wheelCancelDone"), failed ? "error" : "ok", failed ? 4000 : 1800);
  return !failed;
}

/** 「当前目标」的简短描述：单节点是 标题 #id，多节点是 标题 #id +N */
function describeTargets() {
  const nodes = (runtime.targets ?? []).filter(Boolean);
  if (!nodes.length) return "-";
  if (nodes.length === 1) return nodeLabel(nodes[0]);
  return `${nodeLabel(nodes[0])} +${nodes.length - 1}`;
}

/** 把画布居中到当前目标（一组节点就居中到它们的外框中心，装不下还会自动缩小） */
function focusTargets(nodes) {
  const list = (nodes ?? runtime.targets ?? []).filter(Boolean);
  if (!list.length) {
    toast(T("noTarget"), "warn");
    return false;
  }
  const canvas = app?.canvas;
  if (!canvas) return false;

  const onCanvas = list.filter((n) => !canvas.graph || !n.graph || canvas.graph === n.graph);
  if (!onCanvas.length) {
    toast(T("notOnCanvas"), "warn", 2600);
    return false;
  }

  const rects = onCanvas.map(nodeVisualRect);
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;

  try {
    const ds = canvas.ds;
    const dpr = window.devicePixelRatio || 1;
    const cssW = (canvas.canvas?.width ?? 0) / dpr || window.innerWidth;
    const cssH = (canvas.canvas?.height ?? 0) / dpr || window.innerHeight;
    const margin = 120;
    const fitScale = Math.min(
      (cssW - margin) / Math.max(1, right - left),
      (cssH - margin) / Math.max(1, bottom - top),
      ds.scale
    );
    if (Number.isFinite(fitScale) && fitScale < ds.scale) ds.scale = clamp(fitScale, 0.12, 3);
    ds.offset[0] = -cx + cssW / 2 / ds.scale;
    ds.offset[1] = -cy + cssH / 2 / ds.scale;
  } catch (e) {
    // 退路：让 litegraph 自己居中第一个节点
    if (typeof canvas.centerOnNode === "function") canvas.centerOnNode(onCanvas[0]);
  }
  canvas.setDirty?.(true, true);
  flash("ok");
  toast(T("movedTo", { name: describeTargets() }), "info", 1600);
  return true;
}

/* -------------------------------------------------------------------------- */
/* 悬浮球 / 菜单 / 设置面板                                                     */
/* -------------------------------------------------------------------------- */

const BOLT_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 4.4 13.4H11l-1 8.6 8.6-11.4H12l1-8.6Z"/></svg>`;

let ballEl = null;
let ballIdEl = null;
let ballBadgeEl = null;
let ballNameEl = null;
let ballIconEl = null;
let ballSvgEl = null;
let ballFillPathEl = null;
let ballHlPathEl = null;
let ballStrokePathEl = null;
let ballProgressPathEl = null;
let ballPathLength = 0;
let ballDividerEl = null;
let zoneFocusEl = null;
let zoneRunEl = null;
let moveBodyEl = null;
let moveOutlineEl = null;
let moveTextEl = null;
let ballGeometry = null;
let tipEl = null;
let menuEl = null;
let dialogEl = null;
let rafPending = false;

/* 轮盘按钮：鼠标停在主按钮上展开，悬停某项时该项放大、其余与主按钮缩小 */
let wheelStageEl = null;
let wheelEl = null;
let wheelItems = [];
let wheelOpen = false;
let wheelActiveId = null;
let wheelCloseTimer = null;
let wheelTipEl = null;
let hotkeyCycleIndex = 0;

const WHEEL_SPEC = [
  {
    id: "move",
    icon: "⇤",
    labelKey: "wheelMove",
    titleKey: "moveToHint",
    className: "qre-wheel-move",
    action: () => focusTargets(),
  },
  {
    id: "bind",
    icon: "📌",
    labelKey: "wheelBind",
    titleKey: "wheelBindHint",
    action: () => {
      const selected = getSelectedNodesArray();
      if (!selected.length) {
        toast(T("wheelBindNoSelection"), "warn");
        return;
      }
      bindNodes(selected);
    },
  },
  {
    id: "edit",
    icon: "✎",
    labelKey: "wheelEdit",
    titleKey: "wheelEditHint",
    action: () => openBindingsDialog(),
  },
  {
    id: "settings",
    icon: "⚙",
    labelKey: "wheelSettings",
    titleKey: "wheelSettingsHint",
    action: () => openSettings(),
  },
  {
    id: "color",
    icon: "🎨",
    labelKey: "wheelColor",
    titleKey: "wheelColorHint",
    action: () => openColorDialog(),
  },
  {
    id: "cancel",
    icon: "✕",
    labelKey: "wheelCancel",
    titleKey: "wheelCancelTip",
    tipKey: "wheelCancelTip",
    className: "qre-wheel-cancel",
    action: () => cancelAllTasks(),
  },
];

const WHEEL_ANGLES = [0, -48, -96, -144, -192, -240];

function injectStyle() {
  if (document.getElementById("qre-style")) return;
  const style = el("style");
  style.id = "qre-style";
  style.textContent = `
/* ---------------- 悬浮球 ---------------- */
.qre-ball{
  position:fixed; z-index:100000; cursor:grab; user-select:none; touch-action:none;
  transition: opacity .2s ease;
  border-radius:12%;
  -webkit-backdrop-filter:blur(10px) saturate(1.06);
  backdrop-filter:blur(10px) saturate(1.06);
  will-change: left, top;
}
.qre-ball[data-shape="circle"]{ border-radius:50%; }
.qre-ball[data-shape="square"]{ border-radius:12%; }
.qre-ball.qre-dragging{ cursor:grabbing; }
.qre-ball.qre-idle{ filter:grayscale(.55) saturate(.7); opacity:.62; }
.qre-ball.qre-hidden{ opacity:0; pointer-events:none; }
.qre-ball *{ pointer-events:none; }

/* 轻微星光高光：低透明度、缓慢呼吸，不做高亮反光 */
.qre-ball::after{
  content:""; position:absolute; z-index:3; width:40%; height:40%; right:9%; top:8%;
  border-radius:50%; pointer-events:none;
  background:radial-gradient(circle, rgba(255,255,255,.34) 0%, rgba(255,255,255,.10) 30%, rgba(255,255,255,0) 66%);
  filter:blur(.6px); opacity:.26; animation:qre-star-twinkle 4.2s ease-in-out infinite;
  transition:opacity .2s ease;
}
@keyframes qre-star-twinkle{
  0%,100%{ opacity:.14; transform:scale(.92); }
  50%{ opacity:.36; transform:scale(1.06); }
}
.qre-ball.qre-wheel-open.qre-wheel-has-active::after{ opacity:.08; }

/* ---------------- 轮盘按钮 ---------------- */
.qre-ball .qre-wheel-stage{
  position:absolute; z-index:0; pointer-events:none; border-radius:50%;
}
.qre-ball.qre-wheel-open .qre-wheel-stage{ pointer-events:auto; }
.qre-wheel-items{ position:absolute; inset:0; }
.qre-ball .qre-wheel-item{
  position:absolute; z-index:10; box-sizing:border-box; pointer-events:none;
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px;
  border:1px solid rgba(255,255,255,.22); border-radius:8px;
  background:linear-gradient(145deg, rgba(68,62,56,.78), rgba(28,25,23,.86));
  color:#f1ebe4; cursor:pointer; user-select:none;
  -webkit-backdrop-filter:blur(10px) saturate(1.06);
  backdrop-filter:blur(10px) saturate(1.06);
  box-shadow:0 4px 14px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.08);
  opacity:0; transform:translate(var(--qre-tx,0), var(--qre-ty,0)) scale(.35);
  transition:transform .22s cubic-bezier(.2,.8,.2,1), opacity .18s ease,
             border-color .18s ease, box-shadow .18s ease;
}
.qre-ball.qre-wheel-open .qre-wheel-item{
  opacity:1; pointer-events:auto; transform:translate(0,0) scale(var(--qre-item-scale,1));
}
.qre-ball.qre-wheel-open .qre-wheel-item.qre-wheel-active{
  border-color:#d8a376;
  box-shadow:0 0 0 1px rgba(216,163,118,.35), 0 6px 18px rgba(0,0,0,.4);
}
.qre-wheel-item .qre-wheel-ico{ font-size:1.15em; line-height:1; }
.qre-wheel-item .qre-wheel-label{ font-size:.78em; line-height:1; white-space:nowrap; }
.qre-wheel-item.qre-wheel-move::before{
  content:""; position:absolute; inset:-1px; border-radius:9px; padding:2px;
  background:linear-gradient(90deg,#b8693a,#d8a376,#b8693a,#d8a376);
  background-size:200% 100%; animation:qre-border-flow 1.3s linear infinite;
  -webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite:xor; mask-composite:exclude; pointer-events:none;
}
@keyframes qre-border-flow{ from{ background-position:0 0; } to{ background-position:200% 0; } }
.qre-wheel-item.qre-wheel-cancel{
  border-radius:50%; border-color:rgba(255,90,90,.55);
  background:radial-gradient(circle at 35% 30%, rgba(110,34,34,.92), rgba(38,12,12,.96));
}
.qre-wheel-item.qre-wheel-cancel .qre-wheel-label{ display:none; }
.qre-wheel-item.qre-wheel-cancel .qre-wheel-ico{ color:#ff4d4d; font-size:1.55em; font-weight:900; }
.qre-ball.qre-wheel-open .qre-wheel-item.qre-wheel-cancel.qre-wheel-active{
  border-color:#ff6b6b;
  box-shadow:0 0 0 1px rgba(255,90,90,.45), 0 6px 18px rgba(0,0,0,.45);
}
.qre-wheel-tip{
  position:fixed; z-index:100005; pointer-events:none; white-space:nowrap;
  background:rgba(24,18,14,.96); color:#fff; border:1px solid rgba(255,110,110,.55);
  border-radius:8px; padding:6px 10px; font-size:12px; font-weight:700; line-height:1.4;
  box-shadow:0 8px 22px rgba(0,0,0,.45); opacity:0; transform:translateY(4px);
  transition:opacity .15s ease, transform .15s ease;
}
.qre-wheel-tip.show{ opacity:1; transform:translateY(0); }
.qre-shape-host, .qre-zone-run{
  transform-origin:50% 50%; transition:transform .18s ease;
  transform:translate(var(--qre-main-dx,0px), var(--qre-main-dy,0px));
}

/* 一体形状：一条 path 负责填充与描边，左侧矩形从形状的上下顶点往左延伸 */
.qre-shape-host{ position:absolute; }
.qre-shape{ position:absolute; inset:0; width:100%; height:100%; overflow:visible; }
.qre-shape .qre-shape-fill{ stroke:none; }
.qre-shape .qre-shape-stroke{ fill:none; stroke:rgba(255,255,255,.32); stroke-width:1.6; transition:stroke .18s ease; }
.qre-shape .qre-shape-divider{ stroke:rgba(255,255,255,.5); stroke-width:1.5; }
.qre-ball.qre-flash-ok .qre-shape-stroke{ stroke:#7fbf8c; }
.qre-ball.qre-flash-err .qre-shape-stroke{ stroke:#c97f78; }

/* 两个功能区：左侧矩形 = 移动到，右侧形状 = 运行 */
.qre-zone{
  position:absolute; pointer-events:auto; box-sizing:border-box;
  display:flex; align-items:center; justify-content:center;
  color:#fff; line-height:1; text-shadow:0 1px 2px rgba(0,0,0,.45);
  transition:filter .14s ease, opacity .2s ease;
}
.qre-zone-focus{ font-weight:700; cursor:pointer; }
.qre-move-text{
  position:absolute; inset:0; z-index:2;
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:.1em;
}
.qre-zone-run{ flex-direction:column; cursor:pointer; text-align:center; }
.qre-zone:hover{ filter:brightness(1.07); }
.qre-zone.qre-pressed{ filter:brightness(.88); }
.qre-ball.qre-no-paddle .qre-zone-focus{ display:none; }
.qre-ball.qre-paddle-dim .qre-zone-focus{ opacity:.45; }

.qre-zone-run .qre-ico{ display:block; line-height:0; margin-left:auto; margin-right:auto; }
.qre-zone-run .qre-ico svg{ width:.92em; height:.92em; display:block; }
.qre-zone-run .qre-name{
  font-size:.44em; font-weight:700; letter-spacing:.01em; margin-top:0;
  width:100%; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:center;
}
.qre-zone-run .qre-id{ font-size:.42em; font-weight:700; margin-top:.18em; letter-spacing:.02em; opacity:.96; width:100%; text-align:center; }
.qre-ball.qre-named .qre-id{ font-size:.3em; margin-top:.12em; opacity:.85; }

/* 运行球独有的「边框读条」：沿形状描边走一圈的进度 */
.qre-shape .qre-shape-progress{
  fill:none; stroke:rgba(255,255,255,.96); stroke-width:3.5; stroke-linecap:round;
  opacity:0; transition:opacity .2s ease;
}
.qre-ball.qre-queued .qre-shape-progress, .qre-ball.qre-running .qre-shape-progress{ opacity:1; }
.qre-ball.qre-queued .qre-shape-progress{
  stroke-dasharray:14 12; animation:qre-march .9s linear infinite;
}
@keyframes qre-march{ from{ stroke-dashoffset:26; } to{ stroke-dashoffset:0; } }

.qre-badge{
  position:absolute; top:-7px; right:-9px; min-width:20px; padding:1px 5px; display:none;
  background:#2a211b; color:#d8a376; border:1px solid rgba(216,163,118,.55);
  border-radius:999px; font-size:9px; font-weight:700; line-height:1.4; letter-spacing:.02em;
  text-align:center; box-shadow:0 2px 6px rgba(0,0,0,.5);
}
.qre-ball.qre-multi .qre-badge{ display:block; }

/* 左侧矩形里的竖排文字 */
.qre-zone-focus .qre-paddle-ch{ display:block; }
.qre-move-outline{ position:absolute; inset:-2.5px; background:rgba(255,255,255,.75); }
.qre-move-body{
  position:absolute; inset:0;
  background:
    radial-gradient(120% 120% at 30% 22%, rgba(255,255,255,.45) 0%, rgba(255,255,255,0) 46%),
    linear-gradient(140deg, var(--qre-c1, #ffb347) 0%, var(--qre-c2, #ff7a18) 48%, var(--qre-c3, #ff5c00) 100%);
}

/* 切换目标时的小弹动 */
/* 成功/失败只改边框颜色，不做光晕或动画 */
.qre-ball-outline{ transition:background .18s ease; }
.qre-ball.qre-flash-ok .qre-ball-outline{ background:#5ad24a; }
.qre-ball.qre-flash-err .qre-ball-outline{ background:#ff5a5a; }

/* ---------------- 悬停提示 ---------------- */
.qre-tip{
  position:fixed; z-index:100001; pointer-events:none;
  background:rgba(30,21,14,.95); color:#fff; border:1px solid rgba(255,138,0,.45);
  padding:7px 11px; border-radius:9px; font-size:12px; line-height:1.5; max-width:300px;
  box-shadow:0 8px 22px rgba(0,0,0,.4); opacity:0; transition:opacity .15s ease;
}
.qre-tip.show{ opacity:1; }
.qre-tip b{ color:#ffb066; font-weight:600; }
.qre-tip span{ opacity:.72; }

/* ---------------- 右键菜单 ---------------- */
.qre-menu{
  position:fixed; z-index:100002; min-width:210px; padding:6px;
  background:linear-gradient(180deg, #2c1d12, #1b120b); color:#fff;
  border:1px solid rgba(255,138,0,.35); border-radius:12px;
  box-shadow:0 14px 34px rgba(0,0,0,.5); font-size:13px;
}
.qre-menu .qre-head{
  display:flex; flex-direction:column; gap:2px; padding:8px 10px 9px;
  border-bottom:1px solid rgba(255,255,255,.12); margin-bottom:5px;
}
.qre-menu .qre-head b{ color:#ff9a3c; font-size:12.5px; letter-spacing:.02em; }
.qre-menu .qre-head span{ font-size:11.5px; opacity:.7; word-break:break-all; }
.qre-menu .qre-mi{
  display:flex; align-items:center; gap:9px; padding:8px 10px; border-radius:8px;
  cursor:pointer; white-space:nowrap;
}
.qre-menu .qre-mi:hover{ background:linear-gradient(90deg, rgba(255,122,24,.3), rgba(255,122,24,.06)); }
.qre-menu .qre-mi .qre-ico{ width:15px; text-align:center; opacity:.95; }
.qre-menu .qre-mi.qre-primary{ font-weight:600; color:#ffd7ad; }
.qre-menu .qre-sep{ height:1px; background:rgba(255,255,255,.12); margin:5px 6px; }
.qre-menu .qre-sub{ padding:6px 10px 3px; font-size:11px; opacity:.62; letter-spacing:.02em; }
.qre-menu .qre-pin-row{ position:relative; padding-right:48px; }
.qre-menu .qre-pin-row.qre-active{
  background:linear-gradient(90deg, rgba(255,122,24,.32), rgba(255,122,24,.06)); color:#ffd7ad; font-weight:600;
}
.qre-menu .qre-pin-row .qre-del{
  position:absolute; right:8px; top:50%; transform:translateY(-50%);
  opacity:.5; font-size:11px; padding:1px 4px; border-radius:5px;
}
.qre-menu .qre-pin-row .qre-del:hover{ opacity:1; background:rgba(255,77,79,.28); }
.qre-menu .qre-pin-row .qre-edit{
  position:absolute; right:26px; top:50%; transform:translateY(-50%);
  opacity:.55; font-size:11px; padding:1px 4px; border-radius:5px;
}
.qre-menu .qre-pin-row .qre-edit:hover{ opacity:1; background:rgba(255,138,0,.26); }

/* ---------------- 设置面板 ---------------- */
.qre-mask{
  position:fixed; inset:0; z-index:100003; background:rgba(0,0,0,.35);
  backdrop-filter:blur(2px); display:flex; align-items:center; justify-content:center;
}
.qre-dialog{
  width:min(460px, 92vw); background:linear-gradient(180deg,#2c1d12,#1c120b); color:#fff;
  border:1px solid rgba(255,138,0,.35); border-radius:14px; overflow:hidden;
  box-shadow:0 24px 60px rgba(0,0,0,.55); font-size:13px;
}
.qre-dialog header{
  display:flex; align-items:center; justify-content:space-between;
  padding:12px 16px; background:linear-gradient(90deg, rgba(255,122,24,.35), rgba(255,122,24,.08));
}
.qre-dialog header b{ font-size:14px; }
.qre-dialog header .qre-x{ cursor:pointer; opacity:.8; padding:0 4px; }
.qre-dialog .qre-body{ padding:14px 16px; display:flex; flex-direction:column; gap:12px; max-height:60vh; overflow:auto; }
.qre-row{ display:flex; align-items:center; gap:10px; justify-content:space-between; }
.qre-row label{ flex:1; line-height:1.5; }
.qre-row input[type="number"], .qre-row input[type="text"]{
  width:130px; padding:6px 9px; border-radius:8px; border:1px solid rgba(255,255,255,.18);
  background:rgba(0,0,0,.32); color:#fff; font-size:12.5px; outline:none;
}
.qre-row input:focus{ border-color:#ff8a00; }
.qre-row input[type="checkbox"]{ width:17px; height:17px; accent-color:#ff7a18; }
.qre-dialog .qre-pre{
  white-space:pre-wrap; font-family:Consolas, "Courier New", monospace; font-size:12px;
  background:rgba(0,0,0,.35); border:1px solid rgba(255,255,255,.1); border-radius:10px;
  padding:10px 12px; line-height:1.6; max-height:52vh; overflow:auto;
}
.qre-dialog .qre-msg{ font-weight:600; color:#ffd7ad; line-height:1.6; }
.qre-dialog .qre-sub2{ font-size:11.5px; opacity:.68; margin-top:2px; word-break:break-all; }
.qre-dialog .qre-failrow{
  display:flex; flex-direction:column; gap:6px; padding:9px 11px; border-radius:9px;
  background:rgba(255,77,79,.1); border:1px solid rgba(255,77,79,.35);
}
.qre-dialog .qre-failhead{ display:flex; align-items:center; gap:8px; font-size:12.5px; }
.qre-dialog .qre-failid{ font-weight:700; color:#ff9a3c; }
.qre-dialog .qre-failcls{ opacity:.8; }
.qre-dialog .qre-failmsg{ font-size:12px; line-height:1.55; color:#ffdede; word-break:break-all; }
.qre-dialog .qre-hint{ font-size:11.5px; opacity:.6; line-height:1.65; }
.qre-btn.qre-tiny{ padding:4px 10px; font-size:11.5px; align-self:flex-start; }
.qre-dialog .qre-row select{
  width:132px; padding:6px 9px; border-radius:8px; border:1px solid rgba(255,255,255,.18);
  background:rgba(0,0,0,.32); color:#fff; font-size:12.5px; outline:none;
}
.qre-dialog .qre-row select:focus{ border-color:#ff8a00; }
.qre-dialog .qre-colorwrap{ display:flex; align-items:center; gap:6px; }
.qre-dialog .qre-colorwrap.qre-off{ opacity:.38; }
.qre-dialog input[type="color"]{
  width:36px; height:27px; padding:0; border:1px solid rgba(255,255,255,.25);
  border-radius:7px; background:transparent; cursor:pointer;
}
.qre-dialog input[type="color"]:disabled{ cursor:not-allowed; }
.qre-dialog input.qre-hex{
  width:88px; padding:5px 7px; border-radius:7px; border:1px solid rgba(255,255,255,.18);
  background:rgba(0,0,0,.32); color:#fff; font-size:12px; outline:none;
}
.qre-dialog input.qre-grow{ width:200px; }
.qre-dialog footer{ display:flex; gap:8px; justify-content:flex-end; padding:12px 16px; border-top:1px solid rgba(255,255,255,.1); }
.qre-btn{
  padding:7px 15px; border-radius:9px; border:1px solid rgba(255,255,255,.16); cursor:pointer;
  background:rgba(255,255,255,.06); color:#fff; font-size:12.5px;
}
.qre-btn:hover{ background:rgba(255,255,255,.13); }
.qre-btn.qre-primary{
  border:none; background:linear-gradient(135deg,#ffb347,#ff7a18); font-weight:600; color:#2a1500;
}
.qre-btn.qre-primary:hover{ filter:brightness(1.06); }

/* ---------------- toast ---------------- */
.qre-toasts{
  position:fixed; left:50%; top:16px; transform:translateX(-50%); z-index:100004;
  display:flex; flex-direction:column; gap:8px; align-items:center; pointer-events:none;
}
.qre-toast{
  background:rgba(30,21,14,.95); color:#fff; border-left:4px solid #ff8a00;
  padding:9px 15px; border-radius:9px; font-size:13px; max-width:520px;
  box-shadow:0 10px 26px rgba(0,0,0,.45); animation:qre-in .18s ease;
}
.qre-toast.ok{ border-color:#52c41a; }
.qre-toast.warn{ border-color:#ffc53d; }
.qre-toast.error{ border-color:#ff4d4f; }
@keyframes qre-in{ from{ opacity:0; transform:translateY(-8px);} to{ opacity:1; transform:none;} }
`;
  document.head.appendChild(style);
}

function defaultPosition(size) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return { x: Math.max(12, w - size - 28), y: Math.max(12, Math.round(h * 0.52)) };
}

function createWheel() {
  if (!ballEl || wheelStageEl) return;
  wheelStageEl = el("div", "qre-wheel-stage");
  wheelEl = el("div", "qre-wheel-items");
  wheelStageEl.appendChild(wheelEl);

  wheelItems = WHEEL_SPEC.map((spec) => {
    const itemEl = el("div", `qre-wheel-item${spec.className ? ` ${spec.className}` : ""}`);
    itemEl.title = spec.tipKey ? "" : T(spec.titleKey);
    itemEl.append(
      el("span", "qre-wheel-ico", spec.icon),
      el("span", "qre-wheel-label", T(spec.labelKey))
    );
    itemEl.addEventListener("pointerdown", (e) => e.stopPropagation());
    itemEl.addEventListener("click", (e) => {
      e.stopPropagation();
      closeWheel();
      spec.action?.();
    });
    itemEl.addEventListener("mouseenter", () => {
      if (!wheelOpen) return;
      setActiveWheelItem(spec.id);
      if (spec.tipKey) showWheelTip(spec, itemEl);
      else hideWheelTip();
    });
    return { ...spec, el: itemEl };
  });
  for (const item of wheelItems) wheelEl.appendChild(item.el);
  ballEl.appendChild(wheelStageEl);
  layoutWheel();
}

function layoutWheel() {
  if (!ballEl || !wheelStageEl || !wheelItems.length) return;
  const size = config.ballSize;
  const small = Math.max(30, Math.round(size * 0.56));
  const moveSize = Math.round(small * 1.2);
  const radius = Math.max(42, Math.round(size * 0.98));
  const maxItem = Math.max(small, moveSize);
  const stageSize = Math.ceil(radius * 2 + maxItem + 8);
  wheelStageEl.style.width = `${stageSize}px`;
  wheelStageEl.style.height = `${stageSize}px`;
  wheelStageEl.style.left = `${size / 2 - stageSize / 2}px`;
  wheelStageEl.style.top = `${size / 2 - stageSize / 2}px`;

  const angles = WHEEL_ANGLES;
  const cx = stageSize / 2;
  const cy = stageSize / 2;
  wheelItems.forEach((item, i) => {
    const s = item.id === "move" ? moveSize : small;
    const rad = (angles[i % angles.length] * Math.PI) / 180;
    const dx = Math.cos(rad) * radius;
    const dy = Math.sin(rad) * radius;
    item.el.style.width = `${s}px`;
    item.el.style.height = `${s}px`;
    item.el.style.left = `${cx + dx - s / 2}px`;
    item.el.style.top = `${cy + dy - s / 2}px`;
    item.el.style.fontSize = `${Math.max(9, Math.round(s * 0.24))}px`;
    item.el.style.setProperty("--qre-tx", `${-dx}px`);
    item.el.style.setProperty("--qre-ty", `${-dy}px`);
    item.el.style.transitionDelay = `${i * 32}ms`;
  });
}

function openWheel() {
  if (!ballEl || wheelOpen || !wheelItems.length) return;
  wheelOpen = true;
  wheelActiveId = null;
  ballEl.classList.add("qre-wheel-open");
  ballEl.classList.remove("qre-wheel-has-active");
  ballEl.style.setProperty("--qre-main-dx", "0px");
  ballEl.style.setProperty("--qre-main-dy", "0px");
  for (const item of wheelItems) {
    item.el.classList.remove("qre-wheel-active");
    item.el.style.setProperty("--qre-item-scale", "1");
  }
  layoutWheel();
  hideTip();
  hideWheelTip();
}

function closeWheel() {
  clearTimeout(wheelCloseTimer);
  wheelCloseTimer = null;
  if (!wheelOpen) return;
  wheelOpen = false;
  wheelActiveId = null;
  ballEl?.classList.remove("qre-wheel-open", "qre-wheel-has-active");
  ballEl?.style.setProperty("--qre-main-dx", "0px");
  ballEl?.style.setProperty("--qre-main-dy", "0px");
  for (const item of wheelItems) {
    item.el.classList.remove("qre-wheel-active");
    item.el.style.setProperty("--qre-item-scale", "1");
  }
  hideWheelTip();
}

function setActiveWheelItem(id) {
  wheelActiveId = id;
  const activeIndex = id ? wheelItems.findIndex((item) => item.id === id) : -1;
  const maxDist =
    activeIndex >= 0
      ? Math.max(1, ...wheelItems.map((_, i) => Math.abs(i - activeIndex)))
      : 1;
  for (let i = 0; i < wheelItems.length; i += 1) {
    const item = wheelItems[i];
    const active = item.id === id;
    item.el.classList.toggle("qre-wheel-active", active);
    // 错峰延迟只用于展开；悬停切换时立即缩放
    item.el.style.transitionDelay = "0ms";
    let scale = 1;
    if (activeIndex >= 0) {
      const d = Math.abs(i - activeIndex);
      if (d === 0) scale = 1.22;
      else if (d === 1) scale = 1;
      else scale = 1 - ((d - 1) / Math.max(1, maxDist - 1)) * (1 - 0.78);
    }
    item.el.style.setProperty("--qre-item-scale", scale.toFixed(3));
  }
  ballEl?.classList.toggle("qre-wheel-has-active", Boolean(id));
  if (activeIndex >= 0) {
    const rad = (WHEEL_ANGLES[activeIndex % WHEEL_ANGLES.length] * Math.PI) / 180;
    const offset = Math.max(4, Math.round(config.ballSize * 0.08));
    ballEl?.style.setProperty("--qre-main-dx", `${(-Math.cos(rad) * offset).toFixed(2)}px`);
    ballEl?.style.setProperty("--qre-main-dy", `${(-Math.sin(rad) * offset).toFixed(2)}px`);
  } else {
    ballEl?.style.setProperty("--qre-main-dx", "0px");
    ballEl?.style.setProperty("--qre-main-dy", "0px");
  }
}

function scheduleCloseWheel() {
  clearTimeout(wheelCloseTimer);
  wheelCloseTimer = setTimeout(() => {
    if (wheelOpen && ballEl && !ballEl.matches(":hover")) closeWheel();
  }, 120);
}

function ensureWheelTip() {
  if (wheelTipEl) return wheelTipEl;
  wheelTipEl = el("div", "qre-wheel-tip");
  document.body.appendChild(wheelTipEl);
  return wheelTipEl;
}

function showWheelTip(spec, itemEl) {
  const tip = ensureWheelTip();
  tip.textContent = T(spec.tipKey);
  tip.classList.add("show");
  const r = itemEl.getBoundingClientRect();
  const w = tip.offsetWidth || 120;
  const h = tip.offsetHeight || 30;
  tip.style.left = `${clamp(r.left + r.width / 2 - w / 2, 8, Math.max(8, window.innerWidth - w - 8))}px`;
  tip.style.top = `${Math.max(8, r.top - h - 8)}px`;
}

function hideWheelTip() {
  wheelTipEl?.classList.remove("show");
}

function ensureBall() {
  if (ballEl) return;
  injectStyle();

  ballEl = el("div", "qre-ball");

  // 轮盘容器放在主按钮下面，展开后小按钮围绕主按钮分布
  createWheel();

  // 一体形状：一条 path 同时画填充与描边（左侧矩形是从形状上下顶点延伸出去的）
  ballSvgEl = el("div", "qre-shape-host");
  ballSvgEl.innerHTML =
    `<svg class="qre-shape" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">` +
    `<defs>` +
    `<linearGradient id="qreBodyGrad" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0"></stop><stop offset="0.48"></stop><stop offset="1"></stop>` +
    `</linearGradient>` +
    `<radialGradient id="qreHlGrad" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0"></stop><stop offset="0.46"></stop>` +
    `</radialGradient>` +
    `</defs>` +
    `<path class="qre-shape-fill" fill="url(#qreBodyGrad)"></path>` +
    `<path class="qre-shape-hl" fill="url(#qreHlGrad)"></path>` +
    `<path class="qre-shape-stroke"></path>` +
    `<path class="qre-shape-progress"></path>` +
    `<line class="qre-shape-divider"></line>` +
    `</svg>`;
  ballFillPathEl = ballSvgEl.querySelector(".qre-shape-fill");
  ballHlPathEl = ballSvgEl.querySelector(".qre-shape-hl");
  ballStrokePathEl = ballSvgEl.querySelector(".qre-shape-stroke");
  ballProgressPathEl = ballSvgEl.querySelector(".qre-shape-progress");
  ballDividerEl = ballSvgEl.querySelector(".qre-shape-divider");
  ballEl.appendChild(ballSvgEl);

  // 主按钮（运行）；移动按钮已移入轮盘
  zoneRunEl = el("div", "qre-zone qre-zone-run");
  zoneRunEl.addEventListener("pointerdown", onBallPointerDown);
  zoneRunEl.addEventListener("mouseenter", () => {
    if (wheelOpen) {
      setActiveWheelItem(null);
      hideWheelTip();
    }
  });

  ballIconEl = el("span", "qre-ico");
  ballIconEl.innerHTML = BOLT_SVG;
  ballNameEl = el("span", "qre-name");
  ballIdEl = el("span", "qre-id");
  zoneRunEl.append(ballIconEl, ballNameEl, ballIdEl);
  ballEl.append(zoneRunEl);

  ballBadgeEl = el("span", "qre-badge");
  ballEl.appendChild(ballBadgeEl);

  document.body.appendChild(ballEl);

  applyBallLook();
  ballEl.addEventListener("pointerdown", onBallPointerDown);
  ballEl.addEventListener("mouseenter", () => {
    clearTimeout(wheelCloseTimer);
    runtime.hover = true;
    openWheel();
    showTip();
  });
  ballEl.addEventListener("mouseleave", () => {
    runtime.hover = false;
    hideTip();
    scheduleCloseWheel();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (wheelOpen && ballEl && !ballEl.contains(e.target)) closeWheel();
    },
    true
  );
  ballEl.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu();
  });
  ballEl.addEventListener(
    "wheel",
    (e) => {
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        // Ctrl / Cmd + 滚轮 = 调整悬浮球大小
        setConfigValue("ballSize", clamp(Math.round(config.ballSize + (e.deltaY > 0 ? -4 : 4)), 28, 180), true);
        return;
      }
      // 普通滚轮 = 在绑定的多个目标之间切换
      switchPin(e.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );

  window.addEventListener("resize", () => {
    positionBall();
    if (menuEl) closeMenu();
  });
}

function applyBallLook() {
  if (!ballEl) return;
  const size = config.ballSize;
  ballEl.style.width = `${size}px`;
  ballEl.style.height = `${size}px`;
  ballEl.style.fontSize = `${size * 0.4}px`;
  const base = matteColor(config.color);
  ballEl.style.setProperty("--qre-c1", shade(base, 0.16));
  ballEl.style.setProperty("--qre-c2", base);
  ballEl.style.setProperty("--qre-c3", shade(base, -0.22));
  renderShape();
  applyGradients();
  layoutWheel();
  positionBall();
}

/**
 * 计算「一体形状」：球体形状 + 从它的上顶点/下顶点往左延伸出来的矩形。
 * 返回的 path 是一条闭合路径，填充和描边都用它，所以两块天然是一体的，
 * 中间只有一条边界线（divider）。
 */
function computeGeometry() {
  const size = config.ballSize;
  const shape = shapeKey(config.shape);
  const poly = shapePolygonPoints(shape);
  const pts = poly.map(([x, y]) => [(x / 100) * size, (y / 100) * size]);
  const path = `M${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" L")} Z`;

  // 左侧独立的「移动到」按钮：运行按钮的 2/3 大小，和球完全分开
  const moveSize = Math.max(18, Math.round((size * 2) / 3));
  const gap = Math.max(6, Math.round(size * 0.12));

  return { size, shape, path, poly, moveSize, gap, moveLeft: -(moveSize + gap), moveTop: (size - moveSize) / 2 };
}

/** 形状在接缝右侧的轮廓点：从最高顶点出发，沿多边形顺序走一圈 */
function rightBoundary(poly, xJoin) {
  const n = poly.length;
  let start = 0;
  for (let i = 1; i < n; i++) if (poly[i][1] < poly[start][1]) start = i;
  const inside = (p) => p[0] >= xJoin - 1e-9;
  const pts = [];
  const push = (p) => {
    const last = pts[pts.length - 1];
    if (!last || Math.abs(last[0] - p[0]) > 1e-6 || Math.abs(last[1] - p[1]) > 1e-6) pts.push(p);
  };
  for (let k = 0; k < n; k++) {
    const cur = poly[(start + k) % n];
    const next = poly[(start + k + 1) % n];
    if (inside(cur)) push(cur);
    if (inside(cur) !== inside(next)) {
      const t = (xJoin - cur[0]) / ((next[0] - cur[0]) || 1e-6);
      push([xJoin, cur[1] + t * (next[1] - cur[1])]);
    }
  }
  return pts;
}

/** 把算好的形状应用到 SVG 与两个功能区上 */
function renderShape() {
  if (!ballEl) return;
  const g = computeGeometry();
  ballGeometry = g;
  ballEl.dataset.shape = g.shape;

  if (ballSvgEl) {
    const pad = 6;
    ballSvgEl.style.left = `${-pad}px`;
    ballSvgEl.style.top = `${-pad}px`;
    ballSvgEl.style.width = `${g.size + pad * 2}px`;
    ballSvgEl.style.height = `${g.size + pad * 2}px`;
    const svg = ballSvgEl.querySelector ? ballSvgEl.querySelector("svg") : null;
    if (svg) svg.setAttribute("viewBox", `${-pad} ${-pad} ${g.size + pad * 2} ${g.size + pad * 2}`);
    for (const p of [ballFillPathEl, ballHlPathEl, ballStrokePathEl]) {
      if (p) p.setAttribute("d", g.path);
    }
    if (ballProgressPathEl) {
      ballProgressPathEl.setAttribute("d", g.path);
      ballPathLength = 0;
      try {
        ballPathLength = ballProgressPathEl.getTotalLength?.() || 0;
      } catch (e) {
        ballPathLength = 0;
      }
      if (ballPathLength) {
        ballProgressPathEl.setAttribute("pathLength", String(ballPathLength));
        ballProgressPathEl.style.strokeDasharray = `${ballPathLength}`;
        ballProgressPathEl.style.strokeDashoffset = `${ballPathLength}`;
      }
    }
    if (ballDividerEl) {
      ballDividerEl.setAttribute("x1", 0);
      ballDividerEl.setAttribute("x2", 0);
      ballDividerEl.setAttribute("y1", 0);
      ballDividerEl.setAttribute("y2", 0);
    }
  }

  if (zoneFocusEl) {
    zoneFocusEl.style.left = `${g.moveLeft}px`;
    zoneFocusEl.style.top = `${g.moveTop}px`;
    zoneFocusEl.style.width = `${g.moveSize}px`;
    zoneFocusEl.style.height = `${g.moveSize}px`;
    zoneFocusEl.style.fontSize = `${Math.max(6, Math.floor((g.moveSize - 10) / 3))}px`;
    // 按钮自己的形状（和运行按钮同一种形状）
    const clip = shapeClipPath(g.shape);
    const radius = g.shape === "circle" ? "50%" : g.shape === "rounded" ? "28%" : g.shape === "square" ? "12%" : "0";
    for (const node of [moveBodyEl, moveOutlineEl]) {
      if (!node) continue;
      node.style.clipPath = clip;
      node.style.webkitClipPath = clip;
      node.style.borderRadius = radius;
    }
  }
  if (zoneRunEl) {
    zoneRunEl.style.left = "0px";
    zoneRunEl.style.top = "0px";
    zoneRunEl.style.width = `${g.size}px`;
    zoneRunEl.style.height = `${g.size}px`;
  }
}

/** 把当前颜色写进 SVG 渐变 */
function applyGradients() {
  const g = ballGeometry;
  if (!g || !ballSvgEl?.querySelectorAll) return;
  const linear = ballSvgEl.querySelector("#qreBodyGrad");
  if (linear) {
    linear.setAttribute("x1", "0");
    linear.setAttribute("y1", "0");
    linear.setAttribute("x2", String(g.size));
    linear.setAttribute("y2", String(g.size));
    const stops = linear.querySelectorAll("stop");
    const base = matteColor(config.color);
    const colors = [shade(base, 0.16), base, shade(base, -0.22)];
    stops.forEach((s, i) => {
      s.setAttribute("stop-color", colors[i] ?? base);
      s.setAttribute("stop-opacity", i === 1 ? "0.88" : "0.92");
    });
  }
  const hl = ballSvgEl.querySelector("#qreHlGrad");
  if (hl) {
    hl.setAttribute("cx", String(g.size * 0.3));
    hl.setAttribute("cy", String(g.size * 0.22));
    hl.setAttribute("r", String(g.size * 0.95));
    const stops = hl.querySelectorAll("stop");
    if (stops[0]) stops[0].setAttribute("stop-color", "rgba(255,255,255,0.16)");
    if (stops[1]) stops[1].setAttribute("stop-color", "rgba(255,255,255,0)");
  }
}

/** 绑定框（高亮框）当前该用什么颜色 */
function frameColor() {
  const base = config.highlightFollow ? config.color : config.highlightColor || config.color;
  return matteColor(base);
}

/** 当前绑定目标的自定义名字（跟随选择时没有名字） */
function targetCustomName() {
  if (runtime.targetSource !== "pin") return "";
  return String(activePin()?.name ?? "").trim();
}

function positionBall() {
  if (!ballEl) return;
  const size = config.ballSize;
  if (ballState.x === null || ballState.y === null) {
    const p = defaultPosition(size);
    ballState.x = p.x;
    ballState.y = p.y;
  }
  ballState.x = clamp(ballState.x, 2, Math.max(2, window.innerWidth - size - 2));
  ballState.y = clamp(ballState.y, 2, Math.max(2, window.innerHeight - size - 2));
  ballEl.style.left = `${ballState.x}px`;
  ballEl.style.top = `${ballState.y}px`;
}

function render() {
  if (!ballEl) return;
  const size = config.ballSize;
  if (ballEl.style.width !== `${size}px`) applyBallLook();

  // 左侧拨片：显示开关 + 没有目标时变淡
  if (zoneFocusEl) {
    ballEl.classList.toggle("qre-no-paddle", !config.showPaddle);
    ballEl.classList.toggle("qre-paddle-dim", !runtime.target);
    if (config.showPaddle) renderPaddleText();
  }

  const hasTarget = Boolean(runtime.target);
  const follow = runtime.targetSource !== "pin";
  const autoHidden = follow && config.autoHide && !hasTarget;
  const hidden = ballState.hidden || autoHidden;

  ballEl.classList.toggle("qre-hidden", hidden);
  ballEl.classList.toggle("qre-idle", !hasTarget && !ballState.hidden);
  ballEl.classList.toggle("qre-queued", runtime.phase === "queued");
  ballEl.classList.toggle("qre-running", runtime.phase === "running");
  // 运行球独有的边框读条：沿形状描边走一圈
  if (ballProgressPathEl && ballPathLength) {
    if (runtime.phase === "queued") {
      // 排队中交给 CSS 跑马灯，别把内联 dash 写进去跟动画打架
      ballProgressPathEl.style.strokeDasharray = "";
      ballProgressPathEl.style.strokeDashoffset = "";
    } else {
      const pct = clamp(runtime.progress, 0, 100) / 100;
      ballProgressPathEl.style.strokeDasharray = `${ballPathLength}`;
      ballProgressPathEl.style.strokeDashoffset = `${ballPathLength * (1 - pct)}`;
    }
  }

  if (ballIdEl) {
    const count = runtime.targets.length;
    const text = !config.showId
      ? ""
      : !hasTarget
        ? "?"
        : count > 1
          ? `#${runtime.targets[0].id} +${count - 1}`
          : `#${runtime.targets[0].id}`;
    if (ballIdEl.textContent !== text) ballIdEl.textContent = text;
  }

  // 自定义名字：大字显示名字，小字显示 #编号
  const customName = hasTarget ? targetCustomName() : "";
  ballEl.classList.toggle("qre-named", Boolean(customName));
  if (ballNameEl) {
    if (ballNameEl.textContent !== customName) ballNameEl.textContent = customName;
    ballNameEl.style.display = customName ? "" : "none";
    // 名字长的时候自动缩一点字，尽量少出现省略号
    const nameEm = customName.length <= 6 ? 0.44 : customName.length <= 10 ? 0.36 : 0.3;
    ballNameEl.style.fontSize = `${nameEm}em`;
  }
  if (ballIconEl) ballIconEl.style.display = customName ? "none" : "";

  if (ballBadgeEl) {
    const multi = pinState.items.length > 1;
    ballEl.classList.toggle("qre-multi", multi);
    const badge = multi ? `${pinState.index + 1}/${pinState.items.length}` : "";
    if (ballBadgeEl.textContent !== badge) ballBadgeEl.textContent = badge;
  }

  if (runtime.hover) showTip();
}

/** 把「移动到」竖排塞进拨片里 */
function renderPaddleText() {
  if (!moveTextEl) return;
  const label = T("moveTo");
  if (moveTextEl.dataset.label === label) return;
  moveTextEl.dataset.label = label;
  moveTextEl.replaceChildren(...[...label].map((ch) => el("span", "qre-paddle-ch", ch)));
}

/** 切换/绑定目标时的反馈：按需求不做缩放动效，只重新渲染 */
function pulseBall() {
  scheduleRender();
}

function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    render();
  });
}

function flash(kind) {
  if (!ballEl) return;
  const cls = kind === "error" ? "qre-flash-err" : "qre-flash-ok";
  ballEl.classList.remove("qre-flash-ok", "qre-flash-err");
  void ballEl.offsetWidth;
  ballEl.classList.add(cls);
  setTimeout(() => ballEl?.classList.remove(cls), 600);
}

function setPhase(phase) {
  runtime.phase = phase;
  if (phase === "idle" || phase === "done" || phase === "error") {
    runtime.progress = 0;
    if (phase !== "running") runtime.activePromptId = null;
  }
  scheduleRender();
}

/* ---------------------------- 拖拽 / 点击 --------------------------------- */

let dragInfo = null;

/** 拖拽（悬浮球和左侧拨片都能拖着走）；没拖动就当作点击，调用 onTap */
function beginDrag(e, onTap) {
  if (e.button === 2) return; // 右键交给菜单
  // 拨片就在球里面，不拦住的话 pointerdown 会冒泡到球体，变成「点拨片=运行」
  e.stopPropagation();
  hideTip();
  closeMenu();
  const source = e.currentTarget ?? ballEl;
  dragInfo = {
    source,
    onTap,
    startX: e.clientX,
    startY: e.clientY,
    offsetX: e.clientX - (ballState.x ?? 0),
    offsetY: e.clientY - (ballState.y ?? 0),
    moved: false,
    pointerId: e.pointerId,
    longPressTimer: null,
  };
  try {
    source.setPointerCapture(e.pointerId);
  } catch (err) {
    /* ignore */
  }
  source.addEventListener("pointermove", onBallPointerMove);
  source.addEventListener("pointerup", onBallPointerUp);
  source.addEventListener("pointercancel", onBallPointerUp);

  if (e.pointerType === "touch") {
    dragInfo.longPressTimer = setTimeout(() => {
      if (dragInfo && !dragInfo.moved) {
        const el2 = dragInfo.source;
        dragInfo = null;
        endDragListeners(el2);
        openMenu();
      }
    }, 520);
  }
  e.preventDefault();
}

function onBallPointerDown(e) {
  beginDrag(e, () => {
    closeWheel();
    runToTarget();
  });
}

/** 左侧拨片：点一下 = 把画布移动到目标节点 / 节点组 */
function onPaddlePointerDown(e) {
  const zone = e.currentTarget;
  beginDrag(e, () => {
    if (zone) {
      zone.classList.add("qre-pressed");
      setTimeout(() => zone.classList.remove("qre-pressed"), 160);
    }
    focusTargets();
  });
}

function onBallPointerMove(e) {
  if (!dragInfo) return;
  const dx = e.clientX - dragInfo.startX;
  const dy = e.clientY - dragInfo.startY;
  if (!dragInfo.moved && Math.hypot(dx, dy) < 4) return;
  if (!dragInfo.moved) {
    dragInfo.moved = true;
    clearTimeout(dragInfo.longPressTimer);
    ballEl.classList.add("qre-dragging");
    hideTip();
  }
  const size = config.ballSize;
  ballState.x = clamp(e.clientX - dragInfo.offsetX, 2, Math.max(2, window.innerWidth - size - 2));
  ballState.y = clamp(e.clientY - dragInfo.offsetY, 2, Math.max(2, window.innerHeight - size - 2));
  ballEl.style.left = `${ballState.x}px`;
  ballEl.style.top = `${ballState.y}px`;
}

function endDragListeners(el = dragInfo?.source ?? ballEl) {
  el?.removeEventListener("pointermove", onBallPointerMove);
  el?.removeEventListener("pointerup", onBallPointerUp);
  el?.removeEventListener("pointercancel", onBallPointerUp);
}

function onBallPointerUp(e) {
  if (!dragInfo) return;
  const info = dragInfo;
  dragInfo = null;
  clearTimeout(info.longPressTimer);
  endDragListeners(info.source);
  ballEl?.classList.remove("qre-dragging");
  try {
    info.source?.releasePointerCapture(e.pointerId);
  } catch (err) {
    /* ignore */
  }
  if (info.moved) {
    writeJSON(LS.ball, ballState);
    return;
  }
  if (e.button === 0) info.onTap?.();
}

/* ------------------------------- 提示条 ----------------------------------- */

function tipText() {
  if (!runtime.target) {
    return `<b>${hasPins() ? T("tipPinMissing") : T("tipNoTarget")}</b>`;
  }
  const total = pinState.items.length;
  const customName = targetCustomName();
  const mode =
    runtime.targetSource === "pin"
      ? total > 1
        ? T("tipPinnedMulti", { i: pinState.index + 1, n: total })
        : T("tipPinned")
      : T("tipFollow");
  const switchHint = total > 1 ? ` · ${T("tipScrollSwitch")}` : "";
  const multiHint = runtime.targets.length > 1 ? ` · ${T("tipMulti", { n: runtime.targets.length })}` : "";
  const targetText = escapeHtml(describeTargets());
  const head = customName
    ? `<b>${escapeHtml(customName)}</b><br/><span>${targetText}</span>`
    : `<b>${targetText}</b>`;
  return `${head}<br/><span>${mode}${switchHint} · ${T("tipClickToRun")}${multiHint}</span>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function showTip() {
  if (!ballEl || !runtime.hover || wheelOpen) return;
  if (!tipEl) {
    tipEl = el("div", "qre-tip");
    document.body.appendChild(tipEl);
  }
  tipEl.innerHTML = tipText();
  tipEl.classList.add("show");
  const size = config.ballSize;
  const rect = { x: ballState.x ?? 0, y: ballState.y ?? 0 };
  const tipW = tipEl.offsetWidth || 220;
  const tipH = tipEl.offsetHeight || 40;
  let left = rect.x + size + 12;
  if (left + tipW > window.innerWidth - 8) left = Math.max(8, rect.x - tipW - 12);
  let top = rect.y + size / 2 - tipH / 2;
  top = clamp(top, 8, window.innerHeight - tipH - 8);
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${top}px`;
}

function hideTip() {
  tipEl?.classList.remove("show");
}

/* -------------------------------- 菜单 ------------------------------------ */

function closeMenu() {
  if (!menuEl) return;
  menuEl.remove();
  menuEl = null;
  runtime.menuOpen = false;
  document.removeEventListener("pointerdown", onDocPointerDown, true);
  window.removeEventListener("keydown", onMenuKeyDown, true);
}

function onDocPointerDown(e) {
  if (menuEl && !menuEl.contains(e.target)) closeMenu();
}

function onMenuKeyDown(e) {
  if (e.key === "Escape") closeMenu();
}

function openMenu() {
  closeMenu();
  ensureBall();
  injectStyle();
  closeWheel();
  runtime.menuOpen = true;
  menuEl = el("div", "qre-menu");
  document.body.appendChild(menuEl);
  renderMenu();

  // 定位（尽量贴着悬浮球，且不超出视口）
  const size = config.ballSize;
  const w = menuEl.offsetWidth;
  const h = menuEl.offsetHeight;
  let left = (ballState.x ?? 0) - w - 12;
  if (left < 8) left = clamp((ballState.x ?? 0) + size + 12, 8, window.innerWidth - w - 8);
  let top = clamp((ballState.y ?? 0), 8, Math.max(8, window.innerHeight - h - 8));
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;

  setTimeout(() => {
    document.addEventListener("pointerdown", onDocPointerDown, true);
    window.addEventListener("keydown", onMenuKeyDown, true);
  }, 0);
}

function menuItem(icon, text, onClick, className) {
  const item = el("div", `qre-mi${className ? ` ${className}` : ""}`);
  item.appendChild(el("span", "qre-ico", icon));
  item.appendChild(el("span", "qre-txt", text));
  item.addEventListener("click", (e) => {
    e.stopPropagation();
    closeMenu();
    onClick?.();
  });
  return item;
}

function renderMenu() {
  if (!menuEl) return;
  menuEl.replaceChildren();

  const head = el("div", "qre-head");
  head.appendChild(el("b", null, T("menuTitle")));
  const total = pinState.items.length;
  const mode = runtime.targetSource === "pin" ? T("tipPinned") : T("tipFollow");
  const headLine = runtime.target
    ? `${describeTargets()} · ${mode}${total > 1 ? ` · ${pinState.index + 1}/${total}` : ""}`
    : hasPins()
      ? T("tipPinMissing")
      : T("tipNoTarget");
  head.appendChild(el("span", null, headLine));
  menuEl.appendChild(head);

  const runItem = menuItem("▶", T("menuRun"), () => runToTarget(), "qre-primary");
  if (!runtime.target) {
    runItem.style.opacity = ".5";
    runItem.style.pointerEvents = "none";
  }
  menuEl.appendChild(runItem);

  const moveItem = menuItem("⇤", T("moveTo"), () => focusTargets());
  if (!runtime.target) {
    moveItem.style.opacity = ".5";
    moveItem.style.pointerEvents = "none";
  }
  menuEl.appendChild(moveItem);

  menuEl.appendChild(el("div", "qre-sep"));

  // 绑定列表：点一行切换目标，点行尾 ✕ 移除
  const selected = getSelectedNodesArray();

  if (total) {
    menuEl.appendChild(el("div", "qre-sub", `${T("menuPinsTitle")} · ${total}`));
    for (let i = 0; i < total; i++) menuEl.appendChild(pinRow(pinState.items[i], i));
  }

  const bindItem = menuItem(
    "📌",
    selected.length > 1 ? T("menuBindSelectedMulti", { n: selected.length }) : T("menuBindSelected"),
    () => {
      if (!selected.length) {
        toast(T("noTarget"), "warn");
        return;
      }
      bindNodes(selected);
    }
  );
  if (!selected.length) {
    bindItem.style.opacity = ".5";
    bindItem.style.pointerEvents = "none";
  }
  menuEl.appendChild(bindItem);

  if (total) {
    menuEl.appendChild(menuItem("✎", T("menuRename"), () => openRenameDialog(activePin())));
    menuEl.appendChild(menuItem("📍", T("menuUnbindOne"), () => removePin(activePin())));
    menuEl.appendChild(menuItem("🗑", T("menuClearPins"), () => clearPins()));
  }

  menuEl.appendChild(
    menuItem(ballState.hidden ? "👁" : "🙈", ballState.hidden ? T("menuShow") : T("menuHide"), () => {
      ballState.hidden = !ballState.hidden;
      writeJSON(LS.ball, ballState);
      ensureBall();
      scheduleRender();
      toast(ballState.hidden ? T("ballHidden") : T("ballShown"), "info", 1500);
    })
  );

  menuEl.appendChild(el("div", "qre-sep"));
  menuEl.appendChild(menuItem("⚙", T("menuSettings"), () => openSettings()));
  menuEl.appendChild(menuItem("?", T("menuHelp"), () => openHelp()));
}

/** 菜单里的一行绑定目标 */
function pinRow(item, index) {
  const row = el("div", `qre-mi qre-pin-row${index === pinState.index ? " qre-active" : ""}`);
  const missing = resolvePinNodes(item).length === 0;
  row.appendChild(el("span", "qre-ico", index === pinState.index ? "●" : "○"));
  const text = `${pinLabel(item)} ${pinIdText(item)}`;
  row.appendChild(el("span", "qre-txt", `${text}${missing ? " ⚠" : ""}`));

  const edit = el("span", "qre-edit", "✎");
  edit.title = T("menuRename");
  edit.addEventListener("click", (e) => {
    e.stopPropagation();
    openRenameDialog(item);
  });
  row.appendChild(edit);

  const del = el("span", "qre-del", "✕");
  del.addEventListener("click", (e) => {
    e.stopPropagation();
    removePin(item);
    if (menuEl) renderMenu();
  });
  row.appendChild(del);

  row.addEventListener("click", (e) => {
    e.stopPropagation();
    usePin(index);
  });
  return row;
}

/** 在绑定列表里按 id / 标题 / 自定义名字找一条绑定 */
function findPinItem(ref) {
  if (ref === undefined || ref === null) return null;
  if (Array.isArray(ref)) {
    const want = ref.map((v) => String(v?.id ?? v)).sort().join(",");
    return pinNodes2Find(want) ?? null;
  }
  const raw = typeof ref === "object" ? ref.id : ref;
  const wanted = String(raw);
  return (
    pinState.items.find(
      (it) => it.name === ref || pinNodes(it).some((n) => String(n.id) === wanted || n.title === ref)
    ) ?? null
  );
}

function pinNodes2Find(sortedIds) {
  return pinState.items.find((it) => pinNodes(it).map((n) => String(n.id)).sort().join(",") === sortedIds);
}

/** 给绑定起名字（传空字符串 = 清除） */
function renamePin(item, name) {
  if (!item) return false;
  const clean = String(name ?? "").trim().slice(0, 24);
  if (clean) item.name = clean;
  else delete item.name;
  savePins();
  scheduleRender();
  toast(clean ? T("renamed", { name: clean }) : T("clearedName"), "info", 1600);
  return true;
}

/** 改名对话框 */
function openRenameDialog(item) {
  if (!item) {
    toast(T("noTarget"), "warn");
    return;
  }
  let value = String(item.name ?? "");
  buildDialog(
    T("renameTitle"),
    (body) => {
      body.appendChild(el("div", "qre-sub2", `${pinLabel(item)} ${pinIdText(item)}`.trim()));
      const row = el("div", "qre-row");
      row.appendChild(el("label", null, T("renameLabel")));
      const input = document.createElement("input");
      input.type = "text";
      input.className = "qre-grow";
      input.value = value;
      input.placeholder = pinNodes(item)[0]?.title ?? "";
      input.addEventListener("input", () => {
        value = input.value;
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          renamePin(item, value);
          closeDialog();
        }
      });
      row.appendChild(input);
      body.appendChild(row);
    },
    [
      {
        text: T("clearName"),
        onClick: () => {
          renamePin(item, "");
          closeDialog();
        },
      },
      { text: T("close"), onClick: closeDialog },
      {
        text: T("save"),
        primary: true,
        onClick: () => {
          renamePin(item, value);
          closeDialog();
        },
      },
    ]
  );
}

/* ----------------------------- 设置 / 帮助 -------------------------------- */

function closeDialog() {
  dialogEl?.remove();
  dialogEl = null;
}

function buildDialog(title, buildBody, buttons) {
  closeDialog();
  injectStyle();
  const mask = el("div", "qre-mask");
  const dlg = el("div", "qre-dialog");
  const header = el("header");
  header.appendChild(el("b", null, title));
  const x = el("span", "qre-x", "✕");
  x.addEventListener("click", closeDialog);
  header.appendChild(x);
  const body = el("div", "qre-body");
  const footer = el("footer");
  dlg.append(header, body, footer);
  mask.appendChild(dlg);
  mask.addEventListener("pointerdown", (e) => {
    if (e.target === mask) closeDialog();
  });
  buildBody(body);
  for (const b of buttons ?? []) {
    const btn = el("button", `qre-btn${b.primary ? " qre-primary" : ""}`, b.text);
    btn.addEventListener("click", () => b.onClick?.());
    footer.appendChild(btn);
  }
  document.body.appendChild(mask);
  dialogEl = mask;
  return { mask, dlg, body, footer };
}

function booleanRow(label, value, onChange) {
  const row = el("div", "qre-row");
  row.appendChild(el("label", null, label));
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = Boolean(value);
  input.addEventListener("change", () => onChange(input.checked));
  row.appendChild(input);
  return row;
}

function textRow(label, value, onChange, type = "text") {
  const row = el("div", "qre-row");
  row.appendChild(el("label", null, label));
  const input = document.createElement("input");
  input.type = type;
  input.value = value;
  input.addEventListener("change", () => onChange(type === "number" ? Number(input.value) : input.value));
  row.appendChild(input);
  return row;
}

function selectRow(label, value, options, onChange) {
  const row = el("div", "qre-row");
  row.appendChild(el("label", null, label));
  const select = document.createElement("select");
  for (const opt of options) {
    const o = document.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === value) o.selected = true;
    select.appendChild(o);
  }
  select.addEventListener("change", () => onChange(select.value));
  row.appendChild(select);
  return row;
}

/** 颜色行：取色器 + 十六进制输入框，可整体禁用（勾了「跟随悬浮球」时） */
function colorRow(label, value, onChange) {
  const row = el("div", "qre-row");
  row.appendChild(el("label", null, label));
  const wrap = el("div", "qre-colorwrap");

  const picker = document.createElement("input");
  picker.type = "color";
  picker.value = toHex6(value);

  const hex = document.createElement("input");
  hex.type = "text";
  hex.className = "qre-hex";
  hex.value = value;

  picker.addEventListener("input", () => {
    hex.value = picker.value;
    onChange(picker.value);
  });
  hex.addEventListener("change", () => {
    const v = hex.value.trim() || DEFAULT_CONFIG.color;
    picker.value = toHex6(v);
    hex.value = v;
    onChange(v);
  });

  wrap.append(picker, hex);
  row.appendChild(wrap);

  return {
    row,
    setEnabled: (on) => {
      picker.disabled = !on;
      hex.disabled = !on;
      wrap.classList.toggle("qre-off", !on);
    },
  };
}

/** 转成 #rrggbb（给 <input type="color"> 用）；识别不了就用默认色 */
function toHex6(value) {
  const s = String(value ?? "").trim();
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}`.toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  const rgb = hexToRgb(s);
  if (rgb) return `#${[rgb.r, rgb.g, rgb.b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  return DEFAULT_CONFIG.color;
}

/** 轮盘「编辑绑定」：列出全部绑定，可切换 / 改名 / 移除 / 清空 */
function openBindingsDialog() {
  closeWheel();
  closeMenu();
  buildDialog(
    T("editBindingsTitle"),
    (body) => {
      if (!pinState.items.length) {
        body.appendChild(el("div", "qre-sub2", T("noBindings")));
        return;
      }
      pinState.items.forEach((item, index) => {
        const row = el("div", "qre-row");
        row.appendChild(el("label", null, `${index + 1}. ${pinLabel(item)} ${pinIdText(item)}`.trim()));
        const actions = el("div", "qre-colorwrap");

        const use = el("button", "qre-btn qre-tiny", index === pinState.index ? T("currentBinding") : T("useBinding"));
        use.addEventListener("click", () => {
          usePin(index);
          closeDialog();
        });
        const rename = el("button", "qre-btn qre-tiny", "✎");
        rename.title = T("menuRename");
        rename.addEventListener("click", () => openRenameDialog(item));
        const del = el("button", "qre-btn qre-tiny", "✕");
        del.title = T("menuUnbindOne");
        del.addEventListener("click", () => {
          removePin(item, true);
          closeDialog();
          openBindingsDialog();
        });
        actions.append(use, rename, del);
        row.appendChild(actions);
        body.appendChild(row);
      });

      const clear = el("button", "qre-btn qre-tiny", T("menuClearPins"));
      clear.addEventListener("click", () => {
        clearPins(true);
        closeDialog();
      });
      body.appendChild(clear);
    },
    [{ text: T("close"), primary: true, onClick: closeDialog }]
  );
}

/** 轮盘「颜色」：直接修改悬浮球颜色与绑定框颜色 */
function openColorDialog() {
  closeWheel();
  closeMenu();
  const draft = {
    color: config.color,
    highlightColor: config.highlightColor,
    highlightFollow: config.highlightFollow,
  };
  let frameCtl = null;
  buildDialog(
    T("colorTitle"),
    (body) => {
      body.appendChild(
        colorRow(T("color"), draft.color, (v) => {
          draft.color = v;
          setConfigValue("color", v, true);
        }).row
      );
      body.appendChild(
        booleanRow(T("highlightFollow"), draft.highlightFollow, (v) => {
          draft.highlightFollow = v;
          setConfigValue("highlightFollow", v, true);
          frameCtl?.setEnabled(!v);
        })
      );
      frameCtl = colorRow(T("highlightColor"), draft.highlightColor, (v) => {
        draft.highlightColor = v;
        setConfigValue("highlightColor", v, true);
      });
      body.appendChild(frameCtl.row);
      frameCtl.setEnabled(!draft.highlightFollow);
    },
    [{ text: T("close"), primary: true, onClick: closeDialog }]
  );
}

function openSettings() {
  closeWheel();
  closeMenu();
  const draft = { ...config };
  let frameColorControl = null;
  buildDialog(
    T("settingsTitle"),
    (body) => {
      body.appendChild(textRow(T("size"), draft.ballSize, (v) => (draft.ballSize = clamp(Math.round(v) || 60, 28, 180)), "number"));
      body.appendChild(
        selectRow(
          T("shape"),
          shapeKey(draft.shape),
          SHAPES.map((s) => ({ value: s.key, label: LANG === "zh" ? s.zh : s.en })),
          (v) => (draft.shape = shapeKey(v))
        )
      );
      body.appendChild(colorRow(T("color"), draft.color, (v) => (draft.color = v)).row);

      frameColorControl = colorRow(T("highlightColor"), draft.highlightColor, (v) => (draft.highlightColor = v));
      body.appendChild(
        booleanRow(T("highlightFollow"), draft.highlightFollow, (v) => {
          draft.highlightFollow = v;
          frameColorControl.setEnabled(!v);
        })
      );
      body.appendChild(frameColorControl.row);
      frameColorControl.setEnabled(!draft.highlightFollow);

      body.appendChild(booleanRow(T("highlight"), draft.highlight, (v) => (draft.highlight = v)));
      body.appendChild(booleanRow(T("labelOnNode"), draft.labelOnNode, (v) => (draft.labelOnNode = v)));
      body.appendChild(
        textRow(
          T("framePadding"),
          draft.framePadding,
          (v) => (draft.framePadding = clamp(Math.round(v) || 0, 0, 60)),
          "number"
        )
      );
      body.appendChild(booleanRow(T("showId"), draft.showId, (v) => (draft.showId = v)));
      body.appendChild(textRow(T("hotkey"), draft.hotkey, (v) => (draft.hotkey = String(v || "Alt+-"))));
      body.appendChild(booleanRow(T("autoHide"), draft.autoHide, (v) => (draft.autoHide = v)));
      body.appendChild(booleanRow(T("usePreviewAny"), draft.usePreviewAny, (v) => (draft.usePreviewAny = v)));
      const reset = el("button", "qre-btn", T("resetPos"));
      reset.addEventListener("click", () => {
        ballState.x = null;
        ballState.y = null;
        ballState.hidden = false;
        writeJSON(LS.ball, ballState);
        positionBall();
        scheduleRender();
      });
      body.appendChild(reset);
    },
    [
      { text: T("close"), onClick: closeDialog },
      {
        text: T("save"),
        primary: true,
        onClick: () => {
          for (const [key, value] of Object.entries(draft)) setConfigValue(key, value, true);
          closeDialog();
          toast(T("settingsSaved"), "ok", 1600);
        },
      },
    ]
  );
}

function openHelp() {
  buildDialog(T("helpTitle"), (body) => {
    body.appendChild(el("div", "qre-pre", T("helpBody")));
  }, [{ text: T("close"), primary: true, onClick: closeDialog }]);
}

/** 提交失败时，把「到底哪个节点不行」直接摆出来，并可一键定位 */
function showQueueErrorDialog(err, targetNode) {
  const nodes = collectNodeErrors(err);
  const summary = errorSummary(err);
  const text = [
    `[KKR eff. button] ${T("queueFailTitle")}`,
    summary,
    `${T("targetLabel")}: ${targetNode ? nodeLabel(targetNode) : "-"}`,
    ...nodes.map((n) => `- #${n.id} ${n.classType}: ${n.message}${n.details ? ` (${n.details})` : ""}`),
    `raw: ${JSON.stringify(err?.response ?? err?.responseJson ?? err?.message ?? String(err))}`,
  ].join("\n");
  console.warn("[QuickRunEverywhere] submit failed\n" + text);

  buildDialog(
    T("queueFailTitle"),
    (body) => {
      body.appendChild(el("div", "qre-msg", summary));
      body.appendChild(el("div", "qre-sub2", `${T("targetLabel")}: ${targetNode ? nodeLabel(targetNode) : "-"}`));

      if (nodes.length) {
        body.appendChild(el("div", "qre-sub2", T("queueFailNodes")));
        for (const n of nodes) {
          const row = el("div", "qre-failrow");
          const head = el("div", "qre-failhead");
          head.appendChild(el("span", "qre-failid", `#${n.id}`));
          head.appendChild(el("span", "qre-failcls", n.classType));
          row.appendChild(head);
          row.appendChild(el("div", "qre-failmsg", `${n.message}${n.details ? `: ${n.details}` : ""}`));

          const locate = el("button", "qre-btn qre-tiny", T("locate"));
          locate.addEventListener("click", () => {
            const node = findNodeById(n.id);
            if (node && focusNode(node)) closeDialog();
            else toast(T("nodeNotFound"), "warn", 2600);
          });
          row.appendChild(locate);
          body.appendChild(row);
        }
      }

      body.appendChild(el("div", "qre-hint", T("queueFailHint")));
    },
    [
      {
        text: T("copyDetails"),
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(text);
            toast(T("copied"), "ok", 1600);
          } catch (e) {
            console.warn("[QuickRunEverywhere] copy failed\n" + text);
            toast(T("copyFailed"), "warn", 3000);
          }
        },
      },
      { text: T("close"), primary: true, onClick: closeDialog },
    ]
  );
}

/**
 * 更新配置；syncSetting=true 时同步写入 ComfyUI 原生设置。
 * 原生设置面板的改动走 applyNativeSetting()（不会反向回写），因此不会死循环。
 */
function setConfigValue(key, value, syncSetting = false) {
  config[key] = value;
  saveConfig();

  const needsLook = key === "ballSize" || key === "shape" || key === "color";

  if (key === "ballSize" && ballState.x !== null && ballState.y !== null) {
    // 注意：只有已经确定过位置时才重新夹紧，避免首次加载把球挤到左上角
    ballState.x = clamp(ballState.x, 2, Math.max(2, window.innerWidth - value - 2));
    ballState.y = clamp(ballState.y, 2, Math.max(2, window.innerHeight - value - 2));
    writeJSON(LS.ball, ballState);
  }

  if (ballEl && needsLook) {
    applyBallLook();
    render();
  } else {
    scheduleRender();
  }

  // 绑定框颜色之类的改动要顺手触发一次画布重绘
  app?.canvas?.setDirty?.(true, true);

  if (syncSetting) {
    const id = FIELD_TO_SETTING_ID[key];
    if (!id) return;
    try {
      if (app.ui?.settings?.getSettingValue?.(id) !== value) {
        app.ui?.settings?.setSettingValue?.(id, value);
      }
    } catch (e) {
      /* ignore */
    }
  }
}

/** 来自 ComfyUI 原生设置面板的值 */
function applyNativeSetting(settingId, rawValue) {
  if (bootPhase === "registering") return;
  const key = SETTING_IDS[settingId];
  if (!key) return;
  let value = rawValue;
  if (key === "ballSize") value = clamp(Math.round(Number(value) || DEFAULT_CONFIG.ballSize), 28, 180);
  else if (key === "framePadding") value = clamp(Math.round(Number(value) || 0), 0, 60);
  else if (key === "color" || key === "highlightColor") value = String(value || DEFAULT_CONFIG[key]);
  else if (key === "shape") value = shapeKey(value);
  else if (key === "hotkey") value = String(value || DEFAULT_CONFIG.hotkey);
  else value = Boolean(value);
  setConfigValue(key, value, false);
}

/** 启动时把「用户确实在原生设置里改过」的值同步进来 */
function syncFromNativeSettings() {
  const values = app?.ui?.settings?.settingsValues;
  if (!values) return;
  for (const id of Object.keys(SETTING_IDS)) {
    if (Object.prototype.hasOwnProperty.call(values, id) && values[id] !== undefined) {
      applyNativeSetting(id, values[id]);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* 目标同步                                                                    */
/* -------------------------------------------------------------------------- */

let prevSelectionIds = [];
let lastPrimaryId = null;

function getSelectedNodesArray() {
  const map = app?.canvas?.selected_nodes ?? {};
  return Object.values(map).filter(Boolean);
}

/** 多选时优先取「最新被选中的那个」 */
function pickPrimary(nodes) {
  const ids = nodes.map((n) => n.id);
  const added = ids.filter((id) => !prevSelectionIds.some((p) => String(p) === String(id)));
  let primaryId;
  if (added.length) primaryId = added[added.length - 1];
  else if (lastPrimaryId !== null && ids.some((id) => String(id) === String(lastPrimaryId))) primaryId = lastPrimaryId;
  else primaryId = ids[ids.length - 1];
  prevSelectionIds = ids;
  lastPrimaryId = primaryId;
  return nodes.find((n) => String(n.id) === String(primaryId)) ?? nodes[nodes.length - 1];
}

/** 把一条绑定里的所有记录解析成当前工作流里的节点（顺便修正失效的 id） */
function resolvePinNodes(item) {
  const out = [];
  let changed = false;
  for (const rec of pinNodes(item)) {
    let node = rec.id !== undefined ? findNodeById(rec.id) : null;
    if (!node && rec.title) {
      const list = allNodes();
      node =
        list.find((n) => n.title === rec.title && (!rec.type || (n.comfyClass ?? n.type) === rec.type)) ??
        list.find((n) => n.title === rec.title) ??
        null;
      if (node) {
        rec.id = node.id;
        rec.type = node.comfyClass ?? node.type;
        changed = true;
      }
    }
    if (node) out.push(node);
  }
  if (changed) savePins();
  return out;
}

/** 取第一个解析出来的节点（兼容旧调用） */
function resolvePin(item) {
  return resolvePinNodes(item)[0] ?? null;
}

/** 多选时把「最后选中的」排最前，其余保持选择顺序 */
function orderSelection(nodes) {
  const list = (nodes ?? []).filter(Boolean);
  if (list.length <= 1) return list;
  const primary = pickPrimary(list);
  return [primary, ...list.filter((n) => n !== primary)];
}

function syncTarget() {
  if (hasPins()) {
    runtime.targetSource = "pin";
    runtime.targets = resolvePinNodes(activePin());
  } else {
    runtime.targetSource = "follow";
    runtime.targets = orderSelection(getSelectedNodesArray());
  }
  runtime.target = runtime.targets[0] ?? null;
}

/* -------------------------------------------------------------------------- */
/* 画布钩子：选中变化 + 目标节点高亮                                            */
/* -------------------------------------------------------------------------- */

let hookedCanvas = null;

function installCanvasHooks() {
  const canvas = app?.canvas;
  if (!canvas || canvas === hookedCanvas) return;

  const prevSelection = canvas.onSelectionChange;
  canvas.onSelectionChange = function (...args) {
    try {
      prevSelection?.apply(this, args);
    } catch (e) {
      console.error("[QuickRunEverywhere] onSelectionChange", e);
    }
    syncTarget();
    scheduleRender();
  };

  const prevForeground = canvas.onDrawForeground;
  canvas.onDrawForeground = function (ctx, area) {
    try {
      prevForeground?.apply(this, arguments);
    } catch (e) {
      /* ignore */
    }
    try {
      drawTargetHighlight(ctx);
    } catch (e) {
      /* ignore */
    }
  };

  hookedCanvas = canvas;
}

function drawTargetHighlight(ctx) {
  if (!config.highlight) return;
  const canvas = app.canvas;
  if (!canvas) return;
  const targets = (runtime.targets ?? []).filter(Boolean);
  if (!targets.length) return;
  const visible = runtime.targetSource === "pin" || runtime.hover || runtime.phase === "running" || runtime.phase === "queued";
  if (!visible) return;

  const color = frameColor();
  const scale = canvas.ds?.scale || 1;
  const pad = clamp(Number(config.framePadding) || 12, 0, 60) / scale;
  const name = targetCustomName();

  for (const node of targets) {
    if (!node.pos || !node.size) continue;
    // 只画当前画布上的节点
    if (canvas.graph && node.graph && canvas.graph !== node.graph) continue;
    drawFrame(ctx, nodeVisualRect(node), color, scale, pad, name, node);
  }
}

/**
 * 节点的视觉外框：litegraph 的 pos/size，和 DOM 节点的真实外框取并集。
 * Nodes 2.0（Vue 节点）是 DOM 渲染的，DOM 框往往比 pos/size 高一点，
 * 只按 pos/size 画就会出现「上边缘贴太紧 / 切到标题」的问题。
 */
function nodeVisualRect(node) {
  const bx = node.pos[0];
  const by = node.pos[1];
  const bw = node.size[0];
  const bh = node.size[1];

  const key = String(node.id);
  const now = Date.now();
  let d = domRectDelta.get(key);
  if (!d || now - d.at > DOM_RECT_TTL) {
    const measured = measureDomRectDelta(node);
    if (measured) {
      d = { ...measured, at: now };
      domRectDelta.set(key, d);
    } else {
      domRectDelta.delete(key);
      d = null;
    }
  }
  if (!d) return { x: bx, y: by, w: bw, h: bh };

  return {
    x: bx - d.left,
    y: by - d.top,
    w: bw + d.left + d.right,
    h: bh + d.top + d.bottom,
  };
}

/**
 * 量一次「DOM 节点真实外框比 pos/size 大出来多少」（四条边各扩多少），之后都直接用缓存算。
 * 这是之前切换绑定目标卡顿的根源：每帧都 getBoundingClientRect 会强制同步重排。
 */
function measureDomRectDelta(node) {
  try {
    const el = document.querySelector(`[data-node-id="${String(node.id)}"]`);
    const toCanvas = app?.clientPosToCanvasPos;
    if (!el || typeof el.getBoundingClientRect !== "function" || typeof toCanvas !== "function") return null;
    const r = el.getBoundingClientRect();
    const [x1, y1] = toCanvas.call(app, [r.left, r.top]);
    const [x2, y2] = toCanvas.call(app, [r.right, r.bottom]);
    if (![x1, y1, x2, y2].every((v) => Number.isFinite(v))) return null;
    return {
      left: Math.max(0, node.pos[0] - x1),
      top: Math.max(0, node.pos[1] - y1),
      right: Math.max(0, x2 - (node.pos[0] + node.size[0])),
      bottom: Math.max(0, y2 - (node.pos[1] + node.size[1])),
    };
  } catch (e) {
    return null;
  }
}

/** 画一个目标：虚线框 + 框上方的「名字 #编号」 */
function drawFrame(ctx, rect, color, scale, pad, name, node) {
  const x = rect.x - pad;
  const y = rect.y - pad;
  const w = rect.w + pad * 2;
  const h = rect.h + pad * 2;

  ctx.save();
  ctx.lineWidth = 2.5 / scale;
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10 / scale;
  ctx.setLineDash([9 / scale, 5 / scale]);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, 10 / scale);
  else ctx.rect(x, y, w, h);
  ctx.stroke();

  // 绑定框上方写出「名字 + #编号」，方便和目标对照
  if (config.labelOnNode) {
    const label = `${name ? `${name}  ` : ""}#${node.id}`;
    const fontPx = 12 / scale;
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.font = `${fontPx}px ui-sans-serif, system-ui, "Microsoft YaHei", sans-serif`;
    const textW = typeof ctx.measureText === "function" ? ctx.measureText(label).width : label.length * fontPx * 0.6;
    const padX = 7 / scale;
    const boxH = fontPx + 8 / scale;
    const bx = x;
    const by = y - boxH - 6 / scale;

    ctx.fillStyle = "rgba(24,16,10,.88)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2 / scale;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(bx, by, textW + padX * 2, boxH, 6 / scale);
    else ctx.rect(bx, by, textW + padX * 2, boxH);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx + padX, by + boxH / 2);
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* 执行状态监听                                                                */
/* -------------------------------------------------------------------------- */

function bindApiEvents() {
  // 工作流变了（加载/增删节点）就把几何缓存清掉
  api.addEventListener("graphChanged", () => invalidateGeometryCache());
  api.addEventListener("execution_start", (e) => {
    if (!runtime.activePromptId || e?.detail?.prompt_id !== runtime.activePromptId) return;
    setPhase("running");
  });
  api.addEventListener("progress", (e) => {
    const d = e?.detail;
    if (!d) return;
    if (runtime.activePromptId && d.prompt_id && d.prompt_id !== runtime.activePromptId) return;
    if (!runtime.activePromptId) return;
    runtime.progress = d.max ? (d.value / d.max) * 100 : 0;
    scheduleRender();
  });
  api.addEventListener("executing", (e) => {
    if (runtime.phase !== "running" && runtime.phase !== "queued") return;
    if (e?.detail === null || e?.detail === undefined) {
      if (runtime.phase === "running") {
        setPhase("done");
        setTimeout(() => {
          if (runtime.phase === "done") setPhase("idle");
        }, 1200);
      }
    }
  });
  api.addEventListener("execution_success", (e) => {
    if (!runtime.activePromptId || e?.detail?.prompt_id !== runtime.activePromptId) return;
    if (runtime.target) toast(T("finished", { name: nodeLabel(runtime.target) }), "ok", 1800);
    setPhase("done");
    setTimeout(() => {
      if (runtime.phase === "done") setPhase("idle");
    }, 1200);
  });
  api.addEventListener("execution_error", (e) => {
    const d = e?.detail;
    if (runtime.activePromptId && d?.prompt_id && d.prompt_id !== runtime.activePromptId) return;
    setPhase("error");
    flash("error");
    toast(T("runFailed", { msg: d?.exception_message ?? d?.node_type ?? "unknown" }), "error", 6000);
    setTimeout(() => {
      if (runtime.phase === "error") setPhase("idle");
    }, 1500);
  });
  api.addEventListener("execution_interrupted", () => {
    setPhase("idle");
  });
}

/* -------------------------------------------------------------------------- */
/* 对外可编程 API                                                              */
/* -------------------------------------------------------------------------- */

const publicAPI = {
  version: VERSION,

  /** 运行到当前目标节点 */
  run: (ref) => {
    if (ref !== undefined) {
      const list = (Array.isArray(ref) ? ref : [ref]).map((r) => resolveNodeRef(r)).filter(Boolean);
      if (!list.length) {
        toast(T("noTarget"), "warn");
        return Promise.resolve(null);
      }
      runtime.targets = list;
      runtime.target = list[0];
      runtime.targetSource = hasPins() ? "pin" : "follow";
      scheduleRender();
      return runToTarget();
    }
    return runToTarget();
  },

  /**
   * 绑定节点（追加到绑定列表）。支持 id / "#12" / 标题 / 类名 / 节点对象，
   * 也支持传数组把一组节点绑成一个组合。
   * opts.replace === true 时清空其它绑定，只留这一个。
   */
  bind: (ref, opts = {}) => {
    const list = (Array.isArray(ref) ? ref : [ref]).map((r) => resolveNodeRef(r)).filter(Boolean);
    if (!list.length) {
      toast(T("noTarget"), "warn");
      return null;
    }
    const item = bindNodes(list, opts);
    return item ? { ids: pinNodes(item).map((n) => n.id), name: item.name ?? null } : null;
  },

  /** 当前实际会跑的节点（跟随选择时就是所有选中的节点） */
  targetNodes: () => (runtime.targets ?? []).map(nodeInfo),

  /** 当前「一体形状」的几何（调试/自动化用） */
  geometry: () => {
    const g = ballGeometry ?? computeGeometry();
    return {
      shape: g.shape,
      size: g.size,
      moveSize: g.moveSize,
      gap: g.gap,
      moveLeft: g.moveLeft,
      path: g.path,
    };
  },

  /** 绑定列表 */
  targets: () =>
    pinState.items.map((item, index) => ({
      index,
      id: pinNodes(item)[0]?.id,
      ids: pinNodes(item).map((n) => n.id),
      title: pinNodes(item)[0]?.title,
      titles: pinNodes(item).map((n) => n.title),
      name: item.name ?? null,
      size: pinNodes(item).length,
      active: index === pinState.index,
      resolved: resolvePinNodes(item).length > 0,
    })),

  /** 起名字：qre.rename("第一步") 改当前绑定；qre.rename(23, "第一步") 改指定绑定 */
  rename: (target, name) => {
    const item = name === undefined ? activePin() : findPinItem(target) ?? activePin();
    if (!item) return null;
    renamePin(item, name === undefined ? target : name);
    return { ids: pinNodes(item).map((n) => n.id), name: item.name ?? null };
  },

  /** 切换当前绑定目标：可传下标、id、标题；找不到就当新绑定处理 */
  use: (target) => {
    if (typeof target === "number" && Number.isInteger(target) && target >= 0 && target < pinState.items.length) {
      return nodeInfo(usePin(target));
    }
    const wanted = String(target);
    const index = pinState.items.findIndex((it) => String(it.id) === wanted || it.title === target);
    if (index >= 0) return nodeInfo(usePin(index));
    return publicAPI.bind(target);
  },
  next: () => switchPin(1),
  prev: () => switchPin(-1),

  /** 移除某个绑定（按 id / 标题 / 名字 / id 数组匹配；不传参数则移除当前绑定） */
  remove: (ref) => {
    const item = ref === undefined ? activePin() : findPinItem(ref);
    if (!item) return false;
    return removePin(item, true);
  },

  /** 清空全部绑定，改为跟随选择 */
  clear: () => clearPins(),
  unbind: () => clearPins(),

  /** 当前目标信息 */
  target: () => (runtime.target ? nodeInfo(runtime.target) : null),

  /** 列出图中所有节点（可选只看输出节点） */
  list: (onlyOutput = false) =>
    allNodes()
      .filter((n) => (onlyOutput ? outputNodeTypes?.has(n.comfyClass ?? n.type) : true))
      .map(nodeInfo),

  /** 悬浮球显隐 */
  show: () => setBallVisible(true),
  hide: () => setBallVisible(false),
  toggle: () => setBallVisible(ballState.hidden),

  /** 把画布移动到当前目标（也可以传节点/节点组） */
  focus: (ref) => {
    if (ref === undefined) return focusTargets();
    const list = (Array.isArray(ref) ? ref : [ref]).map((r) => resolveNodeRef(r)).filter(Boolean);
    if (!list.length) {
      toast(T("noTarget"), "warn");
      return false;
    }
    return focusTargets(list);
  },

  /** 读写配置 */
  config: () => ({ ...config }),
  setConfig: (patch) => {
    for (const [k, v] of Object.entries(patch ?? {})) {
      if (k in DEFAULT_CONFIG) setConfigValue(k, v, true);
    }
    return { ...config };
  },

  /** 打开设置 / 使用说明 */
  openSettings,
  openHelp,
};

function nodeInfo(node) {
  return {
    id: node.id,
    title: node.title,
    type: node.comfyClass ?? node.type,
    mode: node.mode,
    outputs: node.outputs?.length ?? 0,
    isOutput: Boolean(outputNodeTypes?.has(node.comfyClass ?? node.type)),
  };
}

/**
 * 追加（或替换）一条绑定，并把当前目标切到它。
 * nodes 可以是单个节点，也可以是一组节点（框选多节点时整组绑成一条）。
 */
function bindNodes(nodes, opts = {}) {
  const list = (Array.isArray(nodes) ? nodes : [nodes]).filter(Boolean);
  if (!list.length) return null;
  const { replace = false, quiet = false, name } = opts;
  const item = { nodes: list.map((n) => ({ id: n.id, title: n.title, type: n.comfyClass ?? n.type })) };
  if (typeof name === "string" && name.trim()) item.name = name.trim().slice(0, 24);
  const myKey = pinNodes(item).map((n) => String(n.id)).sort().join(",");
  const sameItem = (it) => pinNodes(it).map((n) => String(n.id)).sort().join(",") === myKey;

  if (replace) {
    pinState.items = [item];
    pinState.index = 0;
  } else {
    const at = pinState.items.findIndex(sameItem);
    if (at >= 0) {
      if (!item.name && pinState.items[at]?.name) item.name = pinState.items[at].name;
      pinState.items[at] = item;
      pinState.index = at;
    } else {
      pinState.items.push(item);
      pinState.index = pinState.items.length - 1;
    }
  }
  pinState.index = clampIndex(pinState.index, pinState.items.length);
  savePins();

  runtime.targets = list;
  runtime.target = list[0];
  runtime.targetSource = "pin";
  ballState.hidden = false;
  writeJSON(LS.ball, ballState);
  ensureBall();
  scheduleRender();
  pulseBall();

  if (!quiet) {
    const total = pinState.items.length;
    const label = pinLabel(item);
    toast(
      total > 1
        ? T("pinnedMulti", { i: pinState.index + 1, n: total, name: label })
        : list.length > 1
          ? T("pinnedGroup", { n: list.length })
          : T("pinned", { name: label }),
      "ok",
      2000
    );
  }
  return item;
}

/** 绑定单个节点 */
function bindNode(node, opts = {}) {
  return bindNodes([node], opts);
}

/** 移除一条绑定 */
function removePin(item, quiet = false) {
  if (!item) return false;
  const index = pinState.items.findIndex((it) => it === item);
  if (index < 0) return false;

  pinState.items.splice(index, 1);
  if (!pinState.items.length) {
    clearPins(quiet);
    return true;
  }
  pinState.index = clampIndex(Math.min(index, pinState.items.length - 1), pinState.items.length);
  savePins();
  syncTarget();
  scheduleRender();
  if (!quiet) toast(T("pinRemoved", { name: `${pinLabel(item)} ${pinIdText(item)}`.trim() }), "info", 1800);
  return true;
}

/** 清空所有绑定，回到「跟随选择」 */
function clearPins(quiet = false) {
  pinState.items = [];
  pinState.index = 0;
  try {
    localStorage.removeItem(LS.pins);
    localStorage.removeItem(LS.legacyPin);
  } catch (e) {
    /* ignore */
  }
  syncTarget();
  scheduleRender();
  if (!quiet) toast(T("unpinned"), "info", 2000);
}

/** 切到第 index 个绑定 */
function usePin(index) {
  if (!hasPins()) return null;
  pinState.index = clampIndex(index, pinState.items.length);
  savePins();
  syncTarget();
  scheduleRender();
  pulseBall();
  if (runtime.hover) showTip();
  return runtime.target;
}

/** 滚轮切换：step = +1 / -1 */
function switchPin(step) {
  const total = pinState.items.length;
  if (!total) {
    hint(T("noPinsHint"));
    return null;
  }
  if (total === 1) {
    hint(T("onlyOnePin"));
    return runtime.target;
  }
  return usePin(pinState.index + step);
}

/* ------------------------------ 自定义热键 --------------------------------- */

function normalizeHotkeyKey(key) {
  const k = String(key ?? "").trim().toLowerCase();
  if (k === "-" || k === "minus" || k === "numpadsubtract" || k === "subtract") return "minus";
  return k;
}

function parseHotkey(spec) {
  const raw = String(spec || DEFAULT_CONFIG.hotkey).trim();
  const parts = raw.split("+").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) {
    return { alt: true, ctrl: false, shift: false, meta: false, key: "minus" };
  }
  const key = normalizeHotkeyKey(parts[parts.length - 1]);
  const mods = new Set(parts.slice(0, -1).map((m) => m.toLowerCase()));
  return {
    alt: mods.has("alt"),
    ctrl: mods.has("ctrl") || mods.has("control"),
    shift: mods.has("shift"),
    meta: mods.has("meta") || mods.has("cmd") || mods.has("win"),
    key,
  };
}

function hotkeyMatches(e, spec) {
  const p = parseHotkey(spec);
  if (
    Boolean(e.altKey) !== p.alt ||
    Boolean(e.ctrlKey) !== p.ctrl ||
    Boolean(e.shiftKey) !== p.shift ||
    Boolean(e.metaKey) !== p.meta
  ) {
    return false;
  }
  const key = String(e.key || "").toLowerCase();
  if (p.key === "minus") {
    return key === "-" || e.code === "Minus" || e.code === "NumpadSubtract";
  }
  return key === p.key || String(e.code || "").toLowerCase() === p.key;
}

/** 非运行节点：不是输出节点（例如 String / primitive / 中间处理节点），或当前被静音/旁路。 */
function isNonRunningNode(node) {
  if (!node) return false;
  if (isDisabledNode(node)) return true;
  const type = node.comfyClass ?? node.type;
  const localOut = Boolean(node?.constructor?.nodeData?.output_node);
  return !(localOut || Boolean(outputNodeTypes?.has(type)));
}

/** 按绑定先后顺序收集所有绑定的非运行节点。 */
function collectNonRunningBoundNodes() {
  const out = [];
  const seen = new Set();
  for (const item of pinState.items) {
    for (const node of resolvePinNodes(item)) {
      if (!isNonRunningNode(node)) continue;
      const id = String(node.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(node);
    }
  }
  return out;
}

/** 热键：在绑定的非运行节点之间按绑定顺序循环定位，不切换运行目标、不触发执行。 */
function cycleNonRunningBoundNode() {
  const nodes = collectNonRunningBoundNodes();
  if (!nodes.length) {
    hint(T("noNonRunningBound"));
    return null;
  }
  const node = nodes[hotkeyCycleIndex % nodes.length];
  hotkeyCycleIndex = (hotkeyCycleIndex + 1) % nodes.length;
  focusNode(node);
  toast(T("movedTo", { name: nodeLabel(node) }), "info", 1200);
  return node;
}

function onGlobalHotkey(e) {
  if (e.repeat) return;
  if (dialogEl || menuEl) return;
  const target = e.target;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  ) {
    return;
  }
  if (!hotkeyMatches(e, config.hotkey)) return;
  e.preventDefault();
  e.stopPropagation();
  cycleNonRunningBoundNode();
}

let lastHintAt = 0;
function hint(message) {
  const now = Date.now();
  if (now - lastHintAt < 3000) return;
  lastHintAt = now;
  toast(message, "info", 1800);
}

function setBallVisible(visible) {
  ballState.hidden = !visible;
  writeJSON(LS.ball, ballState);
  ensureBall();
  scheduleRender();
  toast(visible ? T("ballShown") : T("ballHidden"), "info", 1500);
}

/* -------------------------------------------------------------------------- */
/* 扩展注册                                                                    */
/* -------------------------------------------------------------------------- */

const extension = {
  name: EXT_NAME,

  settings: [
    {
      id: "QuickRunEverywhere.BallSize",
      name: "KKR eff. button · " + T("size"),
      type: "number",
      defaultValue: DEFAULT_CONFIG.ballSize,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.BallSize", v),
    },
    {
      id: "QuickRunEverywhere.Color",
      name: "KKR eff. button · " + T("color"),
      type: "text",
      defaultValue: DEFAULT_CONFIG.color,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.Color", v),
    },
    {
      id: "QuickRunEverywhere.Shape",
      name: "KKR eff. button · " + T("shape"),
      type: "combo",
      options: SHAPES.map((s) => (LANG === "zh" ? s.zh : s.en)),
      defaultValue: shapeLabel("circle"),
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.Shape", v),
    },
    {
      id: "QuickRunEverywhere.HighlightFollow",
      name: "KKR eff. button · " + T("highlightFollow"),
      type: "boolean",
      defaultValue: DEFAULT_CONFIG.highlightFollow,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.HighlightFollow", v),
    },
    {
      id: "QuickRunEverywhere.HighlightColor",
      name: "KKR eff. button · " + T("highlightColor"),
      type: "text",
      defaultValue: DEFAULT_CONFIG.highlightColor,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.HighlightColor", v),
    },
    {
      id: "QuickRunEverywhere.ShowLabelOnNode",
      name: "KKR eff. button · " + T("labelOnNode"),
      type: "boolean",
      defaultValue: DEFAULT_CONFIG.labelOnNode,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.ShowLabelOnNode", v),
    },
    {
      id: "QuickRunEverywhere.FramePadding",
      name: "KKR eff. button · " + T("framePadding"),
      type: "number",
      defaultValue: DEFAULT_CONFIG.framePadding,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.FramePadding", v),
    },
    {
      id: "QuickRunEverywhere.Hotkey",
      name: "KKR eff. button · " + T("hotkey"),
      type: "text",
      defaultValue: DEFAULT_CONFIG.hotkey,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.Hotkey", v),
    },
    {
      id: "QuickRunEverywhere.AutoHide",
      name: "KKR eff. button · " + T("autoHide"),
      type: "boolean",
      defaultValue: DEFAULT_CONFIG.autoHide,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.AutoHide", v),
    },
    {
      id: "QuickRunEverywhere.UsePreviewAny",
      name: "KKR eff. button · " + T("usePreviewAny"),
      type: "boolean",
      defaultValue: DEFAULT_CONFIG.usePreviewAny,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.UsePreviewAny", v),
    },
    {
      id: "QuickRunEverywhere.HighlightTarget",
      name: "KKR eff. button · " + T("highlight"),
      type: "boolean",
      defaultValue: DEFAULT_CONFIG.highlight,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.HighlightTarget", v),
    },
    {
      id: "QuickRunEverywhere.ShowNodeId",
      name: "KKR eff. button · " + T("showId"),
      type: "boolean",
      defaultValue: DEFAULT_CONFIG.showId,
      onChange: (v) => applyNativeSetting("QuickRunEverywhere.ShowNodeId", v),
    },
  ],

  commands: [
    {
      id: "QuickRunEverywhere.RunToTarget",
      label: "KKR eff. button: " + T("menuRun"),
      icon: "pi pi-bolt",
      function: () => runToTarget(),
    },
    {
      id: "QuickRunEverywhere.BindSelected",
      label: "KKR eff. button: " + T("menuBindSelected"),
      icon: "pi pi-thumbtack",
      function: () => {
        const selected = getSelectedNodesArray();
        const node = selected[selected.length - 1];
        if (!node) return toast(T("noTarget"), "warn");
        bindNode(node);
      },
    },
    {
      id: "QuickRunEverywhere.NextTarget",
      label: "KKR eff. button: " + T("menuNextTarget"),
      icon: "pi pi-arrow-right-arrow-left",
      function: () => switchPin(1),
    },
    {
      id: "QuickRunEverywhere.MoveToTarget",
      label: "KKR eff. button: " + T("moveToHint"),
      icon: "pi pi-crosshairs",
      function: () => focusTargets(),
    },
    {
      id: "QuickRunEverywhere.Unbind",
      label: "KKR eff. button: " + T("menuUnpin"),
      icon: "pi pi-times-circle",
      function: () => clearPins(),
    },
    {
      id: "QuickRunEverywhere.ToggleBall",
      label: "KKR eff. button: " + T("menuShow") + " / " + T("menuHide"),
      icon: "pi pi-eye",
      function: () => setBallVisible(ballState.hidden),
    },
  ],

  async setup() {
    window.QuickRunEverywhere = publicAPI;
    window.qre = publicAPI;

    ensureBall();
    installCanvasHooks();
    bindApiEvents();
    window.addEventListener("keydown", onGlobalHotkey, true);
    syncFromNativeSettings();
    await loadOutputNodeTypes().catch(() => {});
    syncTarget();
    scheduleRender();

    // 设置可能比扩展注册晚一步加载完成，再补同步一次
    setTimeout(() => syncFromNativeSettings(), 1500);

    // 兜底轮询：画布实例切换（进出子图）、加载工作流等场景
    setInterval(() => {
      installCanvasHooks();
      if (!hasPins()) {
        const nodes = getSelectedNodesArray();
        if (nodes.length) pickPrimary(nodes);
      }
      syncTarget();
      scheduleRender();
    }, 400);

    console.log(
      `%c[KKR eff. button] v${VERSION} 已加载%c  选中节点后点击橙色悬浮球即可运行到该节点；` +
        `控制台可使用 qre.run() / qre.bind(id) / qre.list()`,
      "color:#ff7a18;font-weight:700",
      "color:#888"
    );
  },
};

// 注册扩展：期间 setting store 会用默认值调用一次 onChange（初始化），
// 注册完成后切成 ready，之后的 onChange 才是用户真实改动。
app.registerExtension(extension);
bootPhase = "ready";
