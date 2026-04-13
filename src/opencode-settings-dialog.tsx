import { For, Show } from "solid-js";
import {
  type Snapshot,
  type SoundPreset,
  type SessionSummary,
  Button,
  Icon,
  IconButton,
  basename,
  cx,
  formatWhen,
} from "./web-shared";

export const SETTINGS_PANELS = [
  { id: "general", group: "桌面", label: "通用", copy: "转录显示默认项与交互行为", icon: "settings" },
  { id: "appearance", group: "桌面", label: "外观", copy: "主题、色彩模式与字体控制", icon: "panel" },
  { id: "notifications", group: "桌面", label: "通知", copy: "浏览器完成与错误提醒", icon: "bell" },
  { id: "sounds", group: "桌面", label: "声音", copy: "完成与错误提示音预设", icon: "volume-2" },
  { id: "shortcuts", group: "桌面", label: "快捷键", copy: "浏览器壳层里可用的键盘操作", icon: "menu" },
  { id: "archives", group: "会话", label: "归档", copy: "恢复被归档的会话与被隐藏的工作区", icon: "archive" },
  { id: "providers", group: "会话", label: "提供商", copy: "当前会话中可用的模型提供商", icon: "activity" },
  { id: "models", group: "会话", label: "模型", copy: "按提供商分组浏览并快速切换模型", icon: "spark" },
  { id: "runtime", group: "会话", label: "运行时", copy: "模型、思考等级与队列投递方式", icon: "spark" },
  { id: "tools", group: "会话", label: "工具", copy: "选择 Pi 下一轮可调用的能力", icon: "list" },
] as const;

export type SettingsView = (typeof SETTINGS_PANELS)[number]["id"];
export type SettingsGroup = (typeof SETTINGS_PANELS)[number]["group"];
export type ColorSchemePreference = "system" | "light" | "dark";

const SETTINGS_GROUP_ORDER: SettingsGroup[] = ["桌面", "会话"];

export const DEFAULT_UI_FONT = 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
export const DEFAULT_CODE_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

export const WEB_SHORTCUTS = [
  { keys: "Cmd/Ctrl+Enter", title: "发送或插话", copy: "提交提示词；如果 Pi 正在流式运行，则发送插话指令。" },
  { keys: "Cmd/Ctrl+S", title: "保存文件", copy: "保存右侧内联编辑器中的当前文件。" },
  { keys: "Esc", title: "关闭当前界面", copy: "关闭设置弹窗、文件选择器或退出内联重命名状态。" },
  { keys: "Arrow Up/Down", title: "切换设置分区", copy: "当焦点位于左侧分区列表时，在不同设置页之间移动。" },
  { keys: "Home / End", title: "跳到首尾分区", copy: "快速跳到设置分区列表的第一个或最后一个标签。" },
  { keys: "Enter", title: "打开搜索结果", copy: "在文件或目录选择弹窗中打开第一个匹配结果。" },
] as const;

export function groupSettingsPanels() {
  return SETTINGS_GROUP_ORDER.map((group) => ({
    group,
    items: SETTINGS_PANELS.filter((panel) => panel.group === group),
  }));
}

type AvailableProvider = {
  provider: string;
  count: number;
  active: boolean;
};

type GroupedModel = {
  provider: string;
  active: boolean;
  items: Array<{ id: string; active: boolean }>;
};

type HiddenWorkspace = {
  path: string;
  runtimeBusy?: boolean;
  runtimeLabel?: string;
  runtimeActive?: boolean;
};

function SettingsAccordion(props: {
  id: string;
  title: string;
  copy?: string;
  open: boolean;
  onToggle: (id: string) => void;
  children: import("solid-js").JSX.Element;
}) {
  return (
    <section class="oc-settings-accordion">
      <button type="button" class="oc-settings-accordion-trigger" aria-expanded={props.open} onClick={() => props.onToggle(props.id)}>
        <div class="oc-settings-accordion-copy">
          <span class="oc-settings-accordion-title">{props.title}</span>
          <Show when={props.copy}><span class="oc-settings-accordion-subtitle">{props.copy}</span></Show>
        </div>
        <span class={cx("oc-chevron", props.open && "is-open")}><Icon name="chevron-down" /></span>
      </button>
      <Show when={props.open}>
        <div class="oc-settings-accordion-body">{props.children}</div>
      </Show>
    </section>
  );
}

export function OpenCodeSettingsDialog(props: {
  dialogRef?: (el: HTMLDivElement) => void;
  settingsView: SettingsView;
  activePanel: (typeof SETTINGS_PANELS)[number];
  groupedPanels: ReturnType<typeof groupSettingsPanels>;
  snapshot?: Snapshot;
  soundEnabled: boolean;
  soundPreset: SoundPreset;
  colorScheme: ColorSchemePreference;
  uiFont: string;
  codeFont: string;
  showReasoningSummaries: boolean;
  shellToolPartsExpanded: boolean;
  editToolPartsExpanded: boolean;
  notificationsAgent: boolean;
  notificationsErrors: boolean;
  errorSoundEnabled: boolean;
  errorSoundPreset: SoundPreset;
  archivedSessionGroups: Array<[string, SessionSummary[]]>;
  hiddenWorkspaces: HiddenWorkspace[];
  availableProviders: AvailableProvider[];
  groupedModels: GroupedModel[];
  activeToolSet: Set<string>;
  onClose: () => void;
  onSetSettingsView: (view: SettingsView) => void;
  onMoveSettingsView: (next: "first" | "last" | number) => void;
  onSetShowReasoningSummaries: (value: boolean) => void;
  onSetShellToolPartsExpanded: (value: boolean) => void;
  onSetEditToolPartsExpanded: (value: boolean) => void;
  onSetColorScheme: (value: ColorSchemePreference) => void;
  onSetUIFont: (value: string) => void;
  onSetCodeFont: (value: string) => void;
  onUpdateNotificationPreference: (kind: "agent" | "errors", value: boolean) => void | Promise<void>;
  onSetSoundEnabled: (value: boolean) => void;
  onSetSoundPreset: (value: SoundPreset) => void;
  onSetErrorSoundEnabled: (value: boolean) => void;
  onSetErrorSoundPreset: (value: SoundPreset) => void;
  onPlaySound: (preset: SoundPreset) => void;
  sectionOpen: (id: string, fallback?: boolean) => boolean;
  onToggleSection: (id: string) => void;
  onUpdateModel: (value: string) => void | Promise<void>;
  onUpdateThinking: (value: string) => void | Promise<void>;
  onUpdateModes: (key: "steeringMode" | "followUpMode", value: string) => void | Promise<void>;
  onCompactNow: () => void | Promise<void>;
  onToggleTool: (name: string) => void | Promise<void>;
  onRestoreArchivedSession: (session: SessionSummary) => void | Promise<void>;
  onRestoreWorkspace: (path: string) => void | Promise<void>;
}) {
  return (
    <>
      <div class="oc-settings-dialog-backdrop" onClick={props.onClose} />
      <div class="oc-settings-dialog-shell">
        <div
          ref={props.dialogRef}
          class="oc-settings-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="oc-settings-dialog-title"
          tabIndex={-1}
        >
          <aside class="oc-settings-dialog-sidebar">
            <div class="oc-settings-dialog-sidebar-top">
              <div class="oc-settings-dialog-sidebar-title">设置</div>
            </div>
            <div class="oc-settings-dialog-nav-group">
              <For each={props.groupedPanels}>{(group) => (
                <div class="oc-settings-dialog-nav-section">
                  <div class="oc-settings-dialog-nav-title">{group.group}</div>
                  <div role="tablist" aria-label={`${group.group} settings`}>
                    <For each={group.items}>{(panel) => (
                      <button
                        type="button"
                        id={`oc-settings-tab-${panel.id}`}
                        role="tab"
                        aria-controls={`oc-settings-panel-${panel.id}`}
                        aria-selected={props.settingsView === panel.id}
                        data-selected={props.settingsView === panel.id ? "true" : undefined}
                        class={cx("oc-settings-dialog-nav", props.settingsView === panel.id && "is-active")}
                        onClick={() => props.onSetSettingsView(panel.id)}
                        onKeyDown={(event) => {
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            props.onMoveSettingsView(1);
                          }
                          if (event.key === "ArrowUp") {
                            event.preventDefault();
                            props.onMoveSettingsView(-1);
                          }
                          if (event.key === "Home") {
                            event.preventDefault();
                            props.onMoveSettingsView("first");
                          }
                          if (event.key === "End") {
                            event.preventDefault();
                            props.onMoveSettingsView("last");
                          }
                        }}
                      >
                        <span class="oc-settings-dialog-nav-icon"><Icon name={panel.icon} /></span>
                        <span class="oc-settings-dialog-nav-copy">
                          <span class="oc-settings-dialog-nav-label">{panel.label}</span>
                        </span>
                      </button>
                    )}</For>
                  </div>
                </div>
              )}</For>
            </div>
          </aside>

          <div class="oc-settings-dialog-main">
            <div class="oc-settings-dialog-header">
              <div>
                <div id="oc-settings-dialog-title" class="oc-settings-dialog-title">{props.activePanel.label}</div>
                <div class="oc-settings-dialog-copy">{props.activePanel.copy}</div>
              </div>
              <div class="oc-settings-dialog-header-actions">
                <span class="oc-settings-dialog-pill">{props.activePanel.group}</span>
                <span class="oc-settings-dialog-keyhint" aria-hidden="true">Esc</span>
                <IconButton icon="close" label="关闭设置" onClick={props.onClose} />
              </div>
            </div>

            <div class="oc-settings-dialog-body">
              <Show when={props.settingsView === "general"}>
                <section id="oc-settings-panel-general" role="tabpanel" aria-labelledby="oc-settings-tab-general" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">通用</div>
                    <div class="oc-settings-section-copy">这些选项对应 OpenCode 中最接近当前 Pi 网页壳层的时间线与交互设置。</div>
                  </div>
                  <div class="oc-settings-list">
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>显示思考摘要</strong><span>在对话时间线里展示模型的思考摘要卡片。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.showReasoningSummaries} onChange={(event) => props.onSetShowReasoningSummaries(event.currentTarget.checked)} /></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>默认展开 Shell 结果</strong><span>bash 与 shell 输出默认展开，而不是折叠显示。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.shellToolPartsExpanded} onChange={(event) => props.onSetShellToolPartsExpanded(event.currentTarget.checked)} /></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>默认展开编辑类工具</strong><span>当出现 `edit`、`write`、`apply_patch` 时自动展开详细内容。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.editToolPartsExpanded} onChange={(event) => props.onSetEditToolPartsExpanded(event.currentTarget.checked)} /></div>
                    </div>
                  </div>
                </section>
              </Show>

              <Show when={props.settingsView === "appearance"}>
                <section id="oc-settings-panel-appearance" role="tabpanel" aria-labelledby="oc-settings-tab-appearance" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">外观</div>
                    <div class="oc-settings-section-copy">OpenCode 会在这里提供主题与字体调节；现在这个网页壳层也支持在浏览器本地直接生效。</div>
                  </div>
                  <div class="oc-settings-list">
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>色彩模式</strong><span>跟随系统主题，或强制使用浅色 / 深色外观。</span></div>
                      <div class="oc-settings-row-controls"><select class="oc-select oc-settings-select" value={props.colorScheme} onChange={(event) => props.onSetColorScheme(event.currentTarget.value as ColorSchemePreference)}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>界面字体</strong><span>覆盖整个网页壳层的 UI 字体栈。</span></div>
                      <div class="oc-settings-row-controls oc-settings-input-stack"><input class="oc-settings-input" value={props.uiFont} placeholder={DEFAULT_UI_FONT} onInput={(event) => props.onSetUIFont(event.currentTarget.value)} /></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>代码字体</strong><span>覆盖代码块、shell 输出和文件编辑器使用的等宽字体栈。</span></div>
                      <div class="oc-settings-row-controls oc-settings-input-stack"><input class="oc-settings-input oc-settings-input-mono" value={props.codeFont} placeholder={DEFAULT_CODE_FONT} onInput={(event) => props.onSetCodeFont(event.currentTarget.value)} /></div>
                    </div>
                  </div>
                </section>
              </Show>

              <Show when={props.settingsView === "notifications"}>
                <section id="oc-settings-panel-notifications" role="tabpanel" aria-labelledby="oc-settings-tab-notifications" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">通知</div>
                    <div class="oc-settings-section-copy">这些是适合浏览器版 Pi 会话的 OpenCode 风格桌面提醒。</div>
                  </div>
                  <div class="oc-settings-list">
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>回复完成提醒</strong><span>当 Pi 完成回复时显示浏览器通知。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.notificationsAgent} onChange={(event) => void props.onUpdateNotificationPreference("agent", event.currentTarget.checked)} /></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>错误提醒</strong><span>当运行时错误或工具执行失败需要处理时发出通知。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.notificationsErrors} onChange={(event) => void props.onUpdateNotificationPreference("errors", event.currentTarget.checked)} /></div>
                    </div>
                  </div>
                </section>
              </Show>

              <Show when={props.settingsView === "sounds"}>
                <section id="oc-settings-panel-sounds" role="tabpanel" aria-labelledby="oc-settings-tab-sounds" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">声音</div>
                    <div class="oc-settings-section-copy">OpenCode 会按事件区分声音偏好；这里也把完成提示和错误提示拆开独立设置。</div>
                  </div>
                  <div class="oc-settings-list">
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>完成提示音</strong><span>当助手完成一轮回复时播放声音。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.soundEnabled} onChange={(event) => props.onSetSoundEnabled(event.currentTarget.checked)} /></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>完成提示音预设</strong><span>试听每次成功完成回复后所使用的提示音。</span></div>
                      <div class="oc-settings-row-controls oc-settings-inline-controls"><select class="oc-select oc-settings-select" value={props.soundPreset} onChange={(event) => props.onSetSoundPreset(event.currentTarget.value as SoundPreset)}><option value="none">无</option><option value="gentle">gentle</option><option value="glass">glass</option><option value="success">success</option></select><Button variant="ghost" size="normal" onClick={() => props.onPlaySound(props.soundPreset)}>试听</Button></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>错误提示音</strong><span>当运行时或工具报告错误时播放独立提示音。</span></div>
                      <div class="oc-settings-row-controls"><input class="oc-settings-checkbox" type="checkbox" checked={props.errorSoundEnabled} onChange={(event) => props.onSetErrorSoundEnabled(event.currentTarget.checked)} /></div>
                    </div>
                    <div class="oc-settings-row">
                      <div class="oc-settings-row-copy"><strong>错误提示音预设</strong><span>选择工具失败或运行时错误时使用的提示音。</span></div>
                      <div class="oc-settings-row-controls oc-settings-inline-controls"><select class="oc-select oc-settings-select" value={props.errorSoundPreset} onChange={(event) => props.onSetErrorSoundPreset(event.currentTarget.value as SoundPreset)}><option value="none">无</option><option value="gentle">gentle</option><option value="glass">glass</option><option value="success">success</option></select><Button variant="ghost" size="normal" onClick={() => props.onPlaySound(props.errorSoundPreset)}>试听</Button></div>
                    </div>
                  </div>
                </section>
              </Show>

              <Show when={props.settingsView === "shortcuts"}>
                <section id="oc-settings-panel-shortcuts" role="tabpanel" aria-labelledby="oc-settings-tab-shortcuts" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">快捷键</div>
                    <div class="oc-settings-section-copy">OpenCode 原版有完整的快捷键面板；这里先展示当前网页端已经实现的快捷键。</div>
                  </div>
                  <div class="oc-settings-list">
                    <For each={WEB_SHORTCUTS}>{(shortcut) => (
                      <div class="oc-settings-row">
                        <div class="oc-settings-row-copy"><strong>{shortcut.title}</strong><span>{shortcut.copy}</span></div>
                        <div class="oc-settings-row-controls"><span class="oc-settings-keycap">{shortcut.keys}</span></div>
                      </div>
                    )}</For>
                  </div>
                </section>
              </Show>

              <Show when={props.settingsView === "archives"}>
                <section id="oc-settings-panel-archives" role="tabpanel" aria-labelledby="oc-settings-tab-archives" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">归档</div>
                    <div class="oc-settings-section-copy">在这里恢复之前归档的会话，以及重新显示被你手动隐藏的工作区。</div>
                  </div>

                  <Show when={props.archivedSessionGroups.length > 0} fallback={<div class="oc-empty-state">当前没有已归档会话。</div>}>
                    <div class="oc-settings-model-groups">
                      <For each={props.archivedSessionGroups}>{([workspaceKey, sessions]) => (
                        <SettingsAccordion
                          id={`settings:archives:${workspaceKey}`}
                          title={basename(workspaceKey) || workspaceKey}
                          copy={`${sessions.length} 个已归档会话`}
                          open={props.sectionOpen(`settings:archives:${workspaceKey}`, false)}
                          onToggle={props.onToggleSection}
                        >
                          <div class="oc-settings-list">
                            <For each={sessions}>{(session) => (
                              <div class="oc-settings-row">
                                <div class="oc-settings-row-copy">
                                  <strong>{session.name || session.firstMessage || basename(session.path) || "Untitled session"}</strong>
                                  <span>{formatWhen(session.modified) || "Unknown time"} · {basename(session.cwd || workspaceKey) || workspaceKey}</span>
                                </div>
                                <div class="oc-settings-row-controls">
                                  <Button variant="secondary" size="normal" onClick={() => void props.onRestoreArchivedSession(session)}>恢复</Button>
                                </div>
                              </div>
                            )}</For>
                          </div>
                        </SettingsAccordion>
                      )}</For>
                    </div>
                  </Show>

                  <Show when={props.hiddenWorkspaces.length > 0}>
                    <div class="oc-settings-page-heading mt-6">
                      <div class="oc-settings-section-title">隐藏的工作区</div>
                      <div class="oc-settings-section-copy">这些工作区没有显示在左侧导航栏里，但你可以在这里重新显示它们。</div>
                    </div>
                    <div class="oc-settings-list">
                      <For each={props.hiddenWorkspaces}>{(workspace) => (
                        <div class="oc-settings-row">
                          <div class="oc-settings-row-copy">
                            <strong>{basename(workspace.path) || workspace.path}</strong>
                            <span>{workspace.path}</span>
                          </div>
                          <div class="oc-settings-row-controls">
                            <Button variant="secondary" size="normal" onClick={() => void props.onRestoreWorkspace(workspace.path)}>显示</Button>
                          </div>
                        </div>
                      )}</For>
                    </div>
                  </Show>
                </section>
              </Show>

              <Show when={props.settingsView === "providers"}>
                <section id="oc-settings-panel-providers" role="tabpanel" aria-labelledby="oc-settings-tab-providers" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">提供商</div>
                    <div class="oc-settings-section-copy">OpenCode 会在这里管理 provider 连接；在当前 Pi 壳层里，provider 目录来自宿主运行时，因此这里只做摘要展示。</div>
                  </div>
                  <Show when={props.availableProviders.length > 0} fallback={<div class="oc-settings-list"><div class="oc-settings-row"><div class="oc-settings-row-copy"><strong>尚未加载提供商</strong><span>当前会话还没有上报任何可用模型提供商。</span></div></div></div>}>
                    <For each={props.availableProviders}>{(provider) => (
                      <SettingsAccordion id={`settings:providers:${provider.provider}`} title={provider.provider} copy={`该提供商当前可用 ${provider.count} 个模型。`} open={props.sectionOpen(`settings:providers:${provider.provider}`, provider.active)} onToggle={props.onToggleSection}>
                        <div class="oc-settings-list">
                          <div class="oc-settings-row">
                            <div class="oc-settings-row-copy"><strong>状态</strong><span>当前激活的模型会同时在“模型”和“运行时”页中高亮显示。</span></div>
                            <div class="oc-settings-row-controls"><span class={cx("oc-settings-status", provider.active && "is-active")}>{provider.active ? "当前使用中" : "可用"}</span></div>
                          </div>
                        </div>
                      </SettingsAccordion>
                    )}</For>
                  </Show>
                </section>
              </Show>

              <Show when={props.settingsView === "models"}>
                <section id="oc-settings-panel-models" role="tabpanel" aria-labelledby="oc-settings-tab-models" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">模型</div>
                    <div class="oc-settings-section-copy">OpenCode 提供了模型管理视图；这里也可以直接浏览运行时的可用模型并在设置内切换。</div>
                  </div>
                  <div class="oc-settings-model-groups">
                    <Show when={props.groupedModels.length > 0} fallback={<div class="oc-empty-state">当前会话还没有可用模型。</div>}>
                      <For each={props.groupedModels}>{(group) => (
                        <SettingsAccordion id={`settings:models:${group.provider}`} title={group.provider} copy={group.active ? "当前提供商" : `${group.items.length} 个模型`} open={props.sectionOpen(`settings:models:${group.provider}`, group.active)} onToggle={props.onToggleSection}>
                          <div class="oc-settings-list">
                            <For each={group.items}>{(item) => (
                              <div class="oc-settings-row">
                                <div class="oc-settings-row-copy"><strong>{item.id}</strong><span>{item.active ? "当前会话正在使用这个模型。" : `切换到 ${group.provider}/${item.id}。`}</span></div>
                                <div class="oc-settings-row-controls">
                                  <Show when={item.active} fallback={<Button variant="secondary" size="normal" onClick={() => void props.onUpdateModel(`${group.provider}/${item.id}`)}>使用此模型</Button>}>
                                    <span class="oc-settings-status is-active">当前模型</span>
                                  </Show>
                                </div>
                              </div>
                            )}</For>
                          </div>
                        </SettingsAccordion>
                      )}</For>
                    </Show>
                  </div>
                </section>
              </Show>

              <Show when={props.settingsView === "runtime"}>
                <section id="oc-settings-panel-runtime" role="tabpanel" aria-labelledby="oc-settings-tab-runtime" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">运行时</div>
                    <div class="oc-settings-section-copy">模型、思考等级和队列投递。</div>
                  </div>
                  <SettingsAccordion id="settings:runtime:model-thinking" title="模型与思考" copy="收起不常调整的模型和推理选项，减少设置页长度。" open={props.sectionOpen("settings:runtime:model-thinking", true)} onToggle={props.onToggleSection}>
                    <div class="oc-settings-list">
                      <Show
                        when={props.groupedModels.length > 0}
                        fallback={
                          <div class="oc-settings-row">
                            <div class="oc-settings-row-copy"><strong>模型</strong><span>当前会话还没有上报可切换的模型。</span></div>
                            <div class="oc-settings-row-controls"><span class="oc-settings-status">暂无模型</span></div>
                          </div>
                        }
                      >
                        <div class="oc-settings-row">
                          <div class="oc-settings-row-copy"><strong>模型</strong><span>选择当前会话要使用的 provider/model 组合。</span></div>
                          <div class="oc-settings-row-controls">
                            <select class="oc-select oc-settings-select" value={props.snapshot?.model ? formatModel(props.snapshot?.model) : ""} onChange={(event) => void props.onUpdateModel(event.currentTarget.value)}>
                              <option value="" disabled>选择模型</option>
                              <For each={props.groupedModels}>{(group) => <optgroup label={`${group.provider}${group.active ? " · 当前提供商" : ""}`}><For each={group.items}>{(item) => <option value={`${group.provider}/${item.id}`}>{item.id}{item.active ? " · 当前模型" : ""}</option>}</For></optgroup>}</For>
                            </select>
                          </div>
                        </div>
                      </Show>
                      <Show when={props.snapshot?.supportsThinking && (props.snapshot?.availableThinkingLevels?.length ?? 0) > 0}>
                        <div class="oc-settings-row">
                          <div class="oc-settings-row-copy"><strong>思考等级</strong><span>根据当前任务复杂度调整 Pi 的推理强度。</span></div>
                          <div class="oc-settings-row-controls"><select class="oc-select oc-settings-select" value={props.snapshot?.thinkingLevel || ""} onChange={(event) => void props.onUpdateThinking(event.currentTarget.value)}><For each={props.snapshot?.availableThinkingLevels ?? []}>{(item) => <option value={item}>{item}</option>}</For></select></div>
                        </div>
                      </Show>
                    </div>
                  </SettingsAccordion>
                  <SettingsAccordion id="settings:runtime:queue" title="队列投递" copy="把插话和后续消息的排队策略折叠起来，避免运行时页过长。" open={props.sectionOpen("settings:runtime:queue", false)} onToggle={props.onToggleSection}>
                    <div class="oc-settings-list">
                      <div class="oc-settings-row">
                        <div class="oc-settings-row-copy"><strong>插话模式</strong><span>控制在已有运行进行中时，插话消息如何排队。</span></div>
                        <div class="oc-settings-row-controls"><select class="oc-select oc-settings-select" value={props.snapshot?.steeringMode || "all"} onChange={(event) => void props.onUpdateModes("steeringMode", event.currentTarget.value)}><option value="all">all</option><option value="one-at-a-time">one-at-a-time</option></select></div>
                      </div>
                      <div class="oc-settings-row">
                        <div class="oc-settings-row-copy"><strong>后续模式</strong><span>选择 follow-up 是自由排队还是严格一次一条。</span></div>
                        <div class="oc-settings-row-controls"><select class="oc-select oc-settings-select" value={props.snapshot?.followUpMode || "all"} onChange={(event) => void props.onUpdateModes("followUpMode", event.currentTarget.value)}><option value="all">all</option><option value="one-at-a-time">one-at-a-time</option></select></div>
                      </div>
                    </div>
                  </SettingsAccordion>
                  <SettingsAccordion id="settings:runtime:compact" title="上下文压缩" copy="需要时再展开上下文压缩操作，避免运行时页面总是铺开。" open={props.sectionOpen("settings:runtime:compact", false)} onToggle={props.onToggleSection}>
                    <div class="oc-settings-list">
                      <div class="oc-settings-row">
                        <div class="oc-settings-row-copy"><strong>手动压缩上下文</strong><span>在运行时空闲时主动压缩当前会话上下文。</span></div>
                        <div class="oc-settings-row-controls"><Button variant="secondary" size="normal" disabled={Boolean(props.snapshot?.isStreaming || props.snapshot?.isCompacting)} onClick={() => void props.onCompactNow()}>立即压缩</Button></div>
                      </div>
                    </div>
                  </SettingsAccordion>
                </section>
              </Show>

              <Show when={props.settingsView === "tools"}>
                <section id="oc-settings-panel-tools" role="tabpanel" aria-labelledby="oc-settings-tab-tools" class="oc-settings-page">
                  <div class="oc-settings-page-heading">
                    <div class="oc-settings-section-title">工具</div>
                    <div class="oc-settings-section-copy">这里映射当前加载的 Pi 工具目录，你可以不离开弹窗就控制下一轮允许使用哪些工具。</div>
                  </div>
                  <div class="oc-tool-toggle-list oc-tool-toggle-list-dialog"><For each={props.snapshot?.tools ?? []}>{(tool) => <label class="oc-tool-toggle"><input type="checkbox" checked={props.activeToolSet.has(tool.name)} onChange={() => void props.onToggleTool(tool.name)} /><div><div class="oc-tool-toggle-title">{tool.name}</div><div class="oc-tool-toggle-desc">{tool.description || tool.sourceInfo?.path || "Local tool"}</div></div></label>}</For></div>
                </section>
              </Show>

            </div>
          </div>
        </div>
      </div>
    </>
  );
}
