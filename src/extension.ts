import * as vscode from 'vscode';
import { ApiKeyStore } from './apiKey';
import { CommitMessages } from './commitMessage';
import { SECTION, describeServer, readSettings } from './config';
import { EnablementStore, SUPPORTED_DOCUMENTS, isSupported } from './enablementStore';
import { forgetLanguageNames } from './languages';
import { selectModel, setApiKey, showMenu } from './menu';
import { LocalCompletionProvider } from './provider';
import { RequestReporter } from './reporter';
import { StatusBar } from './statusBar';

/** Changing these points requests at a different server or model, so earlier failures no longer apply. */
const SERVER_SETTINGS = ['provider', 'endpoint', 'model'];

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Local AI Autocomplete', { log: true });
  const enablement = new EnablementStore(context.globalState);
  const apiKeys = new ApiKeyStore(context.secrets, log);
  const status = new StatusBar(enablement);
  const reporter = new RequestReporter(status, log, context.extension.id);
  const provider = new LocalCompletionProvider(enablement, status, reporter, apiKeys, log);
  const commitMessages = new CommitMessages(apiKeys, reporter, log);

  const settings = readSettings();
  log.info(`Using ${settings.model} on ${describeServer(settings)}`);

  const forActiveFile = (action: (document: vscode.TextDocument) => Promise<void>) => async () => {
    const document = vscode.window.activeTextEditor?.document;
    if (document && isSupported(document)) await action(document);
    else void vscode.window.showInformationMessage('Local AI Autocomplete: open a file first.');
  };

  context.subscriptions.push(
    log,
    enablement,
    status,
    apiKeys,
    commitMessages,
    vscode.languages.registerInlineCompletionItemProvider(SUPPORTED_DOCUMENTS, provider),

    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration(SECTION)) return;
      provider.clearCache();
      if (SERVER_SETTINGS.some((key) => event.affectsConfiguration(`${SECTION}.${key}`))) reporter.reset();
    }),
    vscode.extensions.onDidChange(forgetLanguageNames),
    apiKeys.onDidChange(() => {
      provider.clearCache();
      reporter.reset();
    }),

    vscode.commands.registerCommand('localAiAutocomplete.showMenu', () =>
      showMenu(enablement, status, apiKeys, context.extension.id),
    ),
    vscode.commands.registerCommand(
      'localAiAutocomplete.toggleFile',
      forActiveFile((document) => enablement.toggleFile(document)),
    ),
    vscode.commands.registerCommand(
      'localAiAutocomplete.toggleLanguage',
      forActiveFile((document) =>
        enablement.setLanguageEnabled(
          document.languageId,
          !enablement.languageEnabled(document.languageId),
          document.uri,
        ),
      ),
    ),
    vscode.commands.registerCommand('localAiAutocomplete.toggleEverywhere', () =>
      enablement.setEnabledEverywhere(!enablement.enabledEverywhere()),
    ),
    vscode.commands.registerCommand('localAiAutocomplete.selectModel', () => selectModel(log, apiKeys)),
    vscode.commands.registerCommand('localAiAutocomplete.triggerCompletion', () => {
      const editor = vscode.window.activeTextEditor;
      if (editor && isSupported(editor.document))
        void vscode.commands.executeCommand('editor.action.inlineSuggest.trigger');
    }),
    vscode.commands.registerCommand('localAiAutocomplete.generateCommitMessage', (argument?: unknown) =>
      commitMessages.run(argument),
    ),
    vscode.commands.registerCommand('localAiAutocomplete.setApiKey', () => setApiKey(apiKeys)),
    vscode.commands.registerCommand('localAiAutocomplete.forgetFileSettings', () => enablement.forgetFileSettings()),
    vscode.commands.registerCommand('localAiAutocomplete.showLog', () => log.show()),
  );
}
