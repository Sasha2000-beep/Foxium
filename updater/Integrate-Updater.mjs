import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(process.argv[2] || 'C:/QuartzBuild/src');
const changes = new Map();
function replace(path, from, to) {
  const contents = changes.get(path) ?? readFileSync(join(source, path), 'utf8').replaceAll('\r\n', '\n');
  if (contents.includes(to)) return;
  if (contents.split(from).length !== 2) throw Error('Unexpected source: ' + path + ' / ' + from);
  changes.set(path, contents.replace(from, to));
}
const main = 'chrome/browser/chrome_browser_main.cc';
replace(main, '#include "chrome/browser/first_run/first_run_features.h"', '#include "chrome/browser/first_run/first_run_features.h"\n#if BUILDFLAG(IS_WIN)\n#include "chrome/browser/foxium_update.h"\n#endif');
replace(main, '  browser_process_->browser_policy_connector()->OnBrowserStarted();', '  browser_process_->browser_policy_connector()->OnBrowserStarted();\n#if BUILDFLAG(IS_WIN)\n  foxium_update::Start();\n#endif');
const handler = 'chrome/browser/ui/webui/settings/about_handler.cc';
replace(handler, '#include "chrome/browser/browser_process.h"', '#include "chrome/browser/browser_process.h"\n#if BUILDFLAG(IS_WIN)\n#include "chrome/browser/foxium_update.h"\n#endif');
replace(handler, 'void AboutHandler::RegisterMessages() {', `void AboutHandler::RegisterMessages() {
#if BUILDFLAG(IS_WIN)
  web_ui()->RegisterMessageCallback(
      "foxiumUpdateState", base::BindRepeating(&AboutHandler::HandleFoxiumUpdateState,
                                              base::Unretained(this)));
  web_ui()->RegisterMessageCallback(
      "foxiumUpdateNow", base::BindRepeating(&AboutHandler::HandleFoxiumUpdateNow,
                                            base::Unretained(this)));
  web_ui()->RegisterMessageCallback(
      "foxiumSetAutoUpdate", base::BindRepeating(&AboutHandler::HandleFoxiumSetAutoUpdate,
                                                base::Unretained(this)));
#endif`);
replace(handler, 'void AboutHandler::HandlePageReady(const base::ListValue& args) {', `#if BUILDFLAG(IS_WIN)
void AboutHandler::HandleFoxiumUpdateState(const base::ListValue& args) {
  if (args.size() != 1 || !args[0].is_string()) {
    return;
  }
  AllowJavascript();
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(&foxium_update::ReadState),
      base::BindOnce(&AboutHandler::OnFoxiumUpdateState,
                     weak_factory_.GetWeakPtr(), args[0].GetString()));
}

void AboutHandler::OnFoxiumUpdateState(std::string callback,
                                      base::DictValue state) {
  if (IsJavascriptAllowed()) {
    ResolveJavascriptCallback(base::Value(callback), state);
  }
}

void AboutHandler::HandleFoxiumUpdateNow(const base::ListValue& args) {
  if (args.empty()) {
    foxium_update::Request(false);
  }
}

void AboutHandler::HandleFoxiumSetAutoUpdate(const base::ListValue& args) {
  if (args.size() == 1 && args[0].is_bool()) {
    base::ThreadPool::PostTask(FROM_HERE, {base::MayBlock()},
        base::BindOnce(&foxium_update::SetAutomatic, args[0].GetBool()));
  }
}
#endif

void AboutHandler::HandlePageReady(const base::ListValue& args) {`);
const header = 'chrome/browser/ui/webui/settings/about_handler.h';
replace(header, '  void HandlePageReady(const base::ListValue& args);', `  void HandlePageReady(const base::ListValue& args);
#if BUILDFLAG(IS_WIN)
  void HandleFoxiumUpdateState(const base::ListValue& args);
  void OnFoxiumUpdateState(std::string callback, base::DictValue state);
  void HandleFoxiumUpdateNow(const base::ListValue& args);
  void HandleFoxiumSetAutoUpdate(const base::ListValue& args);
#endif`);

const ts = 'chrome/browser/resources/settings/about_page/about_page.ts';
replace(ts, "import 'chrome://resources/cr_elements/cr_icon/cr_icon.js';", `import 'chrome://resources/cr_elements/cr_icon/cr_icon.js';
// <if expr="is_win">
import 'chrome://resources/cr_elements/cr_toggle/cr_toggle.js';
import {sendWithPromise} from 'chrome://resources/js/cr.js';
// </if>`);
replace(ts, '      managedByIcon_: {type: String},', `      managedByIcon_: {type: String},
      // <if expr="is_win">
      foxiumAutomatic_: {type: Boolean},
      foxiumUpdateMessage_: {type: String},
      foxiumUpdateBusy_: {type: Boolean},
      foxiumUpdateAvailable_: {type: Boolean},
      // </if>`);
replace(ts, '  override connectedCallback() {', `  // <if expr="is_win">
  protected accessor foxiumAutomatic_: boolean = true;
  protected accessor foxiumUpdateMessage_: string = '';
  protected accessor foxiumUpdateBusy_: boolean = false;
  protected accessor foxiumUpdateAvailable_: boolean = false;
  private foxiumUpdateTimer_: number = 0;
  private foxiumUpdateRequest_: boolean = false;

  private async refreshFoxiumUpdate_() {
    if (this.foxiumUpdateRequest_) {
      return;
    }
    this.foxiumUpdateRequest_ = true;
    try {
      const state = await sendWithPromise<{
        automatic: boolean, available: boolean, state?: string, message?: string,
      }>('foxiumUpdateState');
      this.foxiumAutomatic_ = state.automatic;
      this.foxiumUpdateAvailable_ = state.available;
      this.foxiumUpdateMessage_ = state.message ??
          (state.available ? 'Проверить наличие новой версии' : 'Модуль обновления отсутствует');
      this.foxiumUpdateBusy_ = ['checking', 'downloading', 'ready', 'installing'].includes(state.state ?? '');
    } finally {
      this.foxiumUpdateRequest_ = false;
    }
  }

  protected onFoxiumAutoUpdateChange_(event: CustomEvent<boolean>) {
    this.foxiumAutomatic_ = event.detail;
    chrome.send('foxiumSetAutoUpdate', [event.detail]);
  }

  protected onFoxiumUpdateClick_() {
    this.foxiumUpdateBusy_ = true;
    this.foxiumUpdateMessage_ = 'Проверка обновлений…';
    chrome.send('foxiumUpdateNow');
  }

  // </if>

  override connectedCallback() {`);
replace(ts, '    this.aboutBrowserProxy_.pageReady();', `    this.aboutBrowserProxy_.pageReady();
    // <if expr="is_win">
    void this.refreshFoxiumUpdate_();
    this.foxiumUpdateTimer_ = window.setInterval(
        () => void this.refreshFoxiumUpdate_(), 2000);
    // </if>`);
replace(ts, '  // <if expr="not is_chromeos">\n  override willUpdate', `  // <if expr="is_win">
  override disconnectedCallback() {
    super.disconnectedCallback();
    window.clearInterval(this.foxiumUpdateTimer_);
  }
  // </if>

  // <if expr="not is_chromeos">
  override willUpdate`);
const html = 'chrome/browser/resources/settings/about_page/about_page.html.ts';
replace(html, '  ${!this.settingsRefresh2026Enabled_ ? getActionRowsHtml.bind(this)() : \'\'}', `<if expr="is_win">
  <div class="cr-row two-line">
    <div class="flex cr-padded-text">
      <div class="heading">Автообновление</div>
      <div class="secondary">Автоматически скачивать и устанавливать новые версии Foxium</div>
    </div>
    <cr-toggle id="foxiumAutoUpdate" aria-label="Автообновление"
        .checked="\${this.foxiumAutomatic_}" ?disabled="\${!this.foxiumUpdateAvailable_}"
        @change="\${this.onFoxiumAutoUpdateChange_}">
    </cr-toggle>
  </div>
  <div class="cr-row two-line">
    <div class="flex cr-padded-text">
      <div class="heading">Обновить приложение</div>
      <div class="secondary" role="status">\${this.foxiumUpdateMessage_}</div>
    </div>
    <cr-button id="foxiumUpdateNow" ?disabled="\${!this.foxiumUpdateAvailable_ || this.foxiumUpdateBusy_}"
        @click="\${this.onFoxiumUpdateClick_}">Обновить приложение</cr-button>
  </div>
</if>
  \${!this.settingsRefresh2026Enabled_ ? getActionRowsHtml.bind(this)() : ''}`);

copyFileSync(join(here, 'foxium_update.h'), join(source, 'chrome/browser/foxium_update.h'));
for (const [path, contents] of changes) writeFileSync(join(source, path), contents);
const patch = execFileSync('git', ['-C', source, 'diff', '--', ...changes.keys()], { encoding: 'utf8' });
if (patch) writeFileSync(join(here, '..', 'source', '0021-foxium-updater.patch'), patch);
console.log('Foxium updater integrated into startup and About settings');
