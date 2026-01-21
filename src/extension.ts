import * as vscode from 'vscode';
import { WebSocketServer, WebSocket } from 'ws';

interface TerminalInfo {
  terminalId: number;
  name: string;
  cwd: string | undefined;
  sessionId: string | null;
  createdAt: Date;
}

interface FocusRequest {
  type: 'focus';
  sessionId: string;
}

interface RegisterRequest {
  type: 'register';
  sessionId: string;
  cwd: string;
}

interface ListRequest {
  type: 'list';
}

type WSMessage = FocusRequest | RegisterRequest | ListRequest;

class TerminalManager {
  private terminals: Map<number, TerminalInfo> = new Map();
  private sessionToTerminal: Map<string, number> = new Map();
  private wss: WebSocketServer | null = null;
  private outputChannel: vscode.OutputChannel;

  constructor() {
    this.outputChannel = vscode.window.createOutputChannel('Terminal ID');
  }

  private log(message: string) {
    const timestamp = new Date().toISOString();
    this.outputChannel.appendLine(`[${timestamp}] ${message}`);
  }

  activate(context: vscode.ExtensionContext) {
    this.log('Terminal ID extension activating...');

    // Track existing terminals
    vscode.window.terminals.forEach((terminal) => {
      this.addTerminal(terminal);
    });

    // Listen for new terminals
    context.subscriptions.push(
      vscode.window.onDidOpenTerminal((terminal) => {
        this.addTerminal(terminal);
      })
    );

    // Listen for closed terminals
    context.subscriptions.push(
      vscode.window.onDidCloseTerminal((terminal) => {
        this.removeTerminal(terminal);
      })
    );

    // Start WebSocket server
    this.startServer(context);

    // Register commands
    context.subscriptions.push(
      vscode.commands.registerCommand('terminal-id.focusTerminal', async () => {
        const sessionId = await vscode.window.showInputBox({
          prompt: 'Enter session ID to focus',
          placeHolder: 'e.g., c2791d464429ded82ce77328986a8d38'
        });
        if (sessionId) {
          this.focusTerminalBySessionId(sessionId);
        }
      })
    );

    context.subscriptions.push(
      vscode.commands.registerCommand('terminal-id.listTerminals', () => {
        this.showTerminalList();
      })
    );

    this.log('Terminal ID extension activated');
  }

  private addTerminal(terminal: vscode.Terminal) {
    const info: TerminalInfo = {
      terminalId: (terminal as any).processId || Date.now(),
      name: terminal.name,
      cwd: undefined,
      sessionId: null,
      createdAt: new Date()
    };

    // Try to get CWD from shell integration
    if ((terminal as any).shellIntegration?.cwd) {
      info.cwd = (terminal as any).shellIntegration.cwd.fsPath;
    }

    this.terminals.set(info.terminalId, info);
    this.log(`Terminal added: ${terminal.name} (ID: ${info.terminalId})`);
  }

  private removeTerminal(terminal: vscode.Terminal) {
    const terminalId = (terminal as any).processId;
    if (terminalId) {
      const info = this.terminals.get(terminalId);
      if (info?.sessionId) {
        this.sessionToTerminal.delete(info.sessionId);
      }
      this.terminals.delete(terminalId);
      this.log(`Terminal removed: ${terminal.name}`);
    }
  }

  registerSession(sessionId: string, cwd: string): boolean {
    // Find terminal by CWD
    for (const [terminalId, info] of this.terminals) {
      if (info.cwd === cwd || !info.sessionId) {
        info.sessionId = sessionId;
        info.cwd = cwd;
        this.sessionToTerminal.set(sessionId, terminalId);
        this.log(`Session ${sessionId} registered to terminal ${terminalId}`);
        return true;
      }
    }

    // If no matching terminal found, register with active terminal
    const activeTerminal = vscode.window.activeTerminal;
    if (activeTerminal) {
      const terminalId = (activeTerminal as any).processId || Date.now();
      let info = this.terminals.get(terminalId);
      if (!info) {
        info = {
          terminalId,
          name: activeTerminal.name,
          cwd,
          sessionId,
          createdAt: new Date()
        };
        this.terminals.set(terminalId, info);
      } else {
        info.sessionId = sessionId;
        info.cwd = cwd;
      }
      this.sessionToTerminal.set(sessionId, terminalId);
      this.log(`Session ${sessionId} registered to active terminal ${terminalId}`);
      return true;
    }

    this.log(`Failed to register session ${sessionId}`);
    return false;
  }

  focusTerminalBySessionId(sessionId: string): boolean {
    const terminalId = this.sessionToTerminal.get(sessionId);
    if (!terminalId) {
      this.log(`No terminal found for session ${sessionId}`);
      vscode.window.showWarningMessage(`No terminal found for session ${sessionId}`);
      return false;
    }

    // Find and focus the terminal
    for (const terminal of vscode.window.terminals) {
      const tid = (terminal as any).processId;
      if (tid === terminalId) {
        terminal.show();
        this.log(`Focused terminal for session ${sessionId}`);
        return true;
      }
    }

    this.log(`Terminal ${terminalId} not found for session ${sessionId}`);
    return false;
  }

  private showTerminalList() {
    const items: vscode.QuickPickItem[] = [];
    for (const [terminalId, info] of this.terminals) {
      items.push({
        label: info.name,
        description: info.sessionId ? `Session: ${info.sessionId.slice(0, 8)}...` : 'No session',
        detail: info.cwd || 'Unknown CWD'
      });
    }

    vscode.window.showQuickPick(items, {
      placeHolder: 'Select a terminal to focus'
    }).then((selected) => {
      if (selected) {
        for (const terminal of vscode.window.terminals) {
          if (terminal.name === selected.label) {
            terminal.show();
            break;
          }
        }
      }
    });
  }

  private startServer(context: vscode.ExtensionContext) {
    const config = vscode.workspace.getConfiguration('terminal-id');
    const port = config.get<number>('serverPort') || 3002;

    try {
      this.wss = new WebSocketServer({ port });
      this.log(`WebSocket server started on port ${port}`);

      this.wss.on('connection', (ws: WebSocket) => {
        this.log('Client connected');

        ws.on('message', (data: Buffer) => {
          try {
            const message: WSMessage = JSON.parse(data.toString());
            this.handleMessage(ws, message);
          } catch (error) {
            this.log(`Error parsing message: ${error}`);
          }
        });

        ws.on('close', () => {
          this.log('Client disconnected');
        });
      });

      context.subscriptions.push({
        dispose: () => {
          if (this.wss) {
            this.wss.close();
            this.log('WebSocket server closed');
          }
        }
      });
    } catch (error) {
      this.log(`Failed to start WebSocket server: ${error}`);
      vscode.window.showErrorMessage(`Terminal ID: Failed to start server on port ${port}`);
    }
  }

  private handleMessage(ws: WebSocket, message: WSMessage) {
    switch (message.type) {
      case 'focus':
        const focused = this.focusTerminalBySessionId(message.sessionId);
        ws.send(JSON.stringify({ success: focused, type: 'focus_result' }));
        break;

      case 'register':
        const registered = this.registerSession(message.sessionId, message.cwd);
        ws.send(JSON.stringify({ success: registered, type: 'register_result' }));
        break;

      case 'list':
        const terminals = Array.from(this.terminals.values()).map((info) => ({
          terminalId: info.terminalId,
          name: info.name,
          sessionId: info.sessionId,
          cwd: info.cwd
        }));
        ws.send(JSON.stringify({ type: 'list_result', terminals }));
        break;
    }
  }

  deactivate() {
    if (this.wss) {
      this.wss.close();
    }
    this.outputChannel.dispose();
  }
}

const terminalManager = new TerminalManager();

export function activate(context: vscode.ExtensionContext) {
  terminalManager.activate(context);
}

export function deactivate() {
  terminalManager.deactivate();
}
