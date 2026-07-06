import {
  App,
  Editor,
  MarkdownView,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  WorkspaceLeaf,
  ItemView,
  normalizePath
} from "obsidian";

const VIEW_TYPE_TABLE_TO_MERMAID = "table-to-mermaid-graph-view";

type GraphDirection = "TD" | "LR" | "BT" | "RL";
type NodeShape = "box" | "round" | "circle" | "stadium";

type ParsedTable = {
  name: string;
  markdown: string;
  startLine: number;
  rows: Record<string, string>[];
};

type EdgeRow = {
  source: string;
  target: string;
  relationship: string;
  sourceClass?: string;
  targetClass?: string;
  rowClass?: string;
  direction?: string;
};

type RelationshipSemantic = {
  match: string;
  arrow?: string;
  edgeStyle?: string;
  sourceClass?: string;
  targetClass?: string;
};

type PluginSettings = {
  defaultDirection: GraphDirection;
  defaultShape: NodeShape;
  includeClassDefs: boolean;
  outputFolder: string;
  relationshipSemantics: RelationshipSemantic[];
};

const DEFAULT_RELATIONSHIP_SEMANTICS: RelationshipSemantic[] = [
  { match: "drops", arrow: "-->", edgeStyle: "stroke:#c62828,stroke-width:2px", sourceClass: "malware", targetClass: "malware" },
  { match: "deploys", arrow: "-->", edgeStyle: "stroke:#ad1457,stroke-width:2px", sourceClass: "malware", targetClass: "malware" },
  { match: "connects to", arrow: "-->", edgeStyle: "stroke:#1565c0,stroke-width:2px", targetClass: "infrastructure" },
  { match: "c2", arrow: "-->", edgeStyle: "stroke:#1565c0,stroke-width:3px", targetClass: "infrastructure" },
  { match: "resolves to", arrow: "-->", edgeStyle: "stroke:#00838f,stroke-width:2px", sourceClass: "domain", targetClass: "ip" },
  { match: "targets", arrow: "-->", edgeStyle: "stroke:#2e7d32,stroke-width:2px", targetClass: "victim" },
  { match: "uses", arrow: "-->", edgeStyle: "stroke:#ef6c00,stroke-width:2px" }
];

const DEFAULT_SETTINGS: PluginSettings = {
  defaultDirection: "LR",
  defaultShape: "box",
  includeClassDefs: true,
  outputFolder: "Mermaid Graphs",
  relationshipSemantics: DEFAULT_RELATIONSHIP_SEMANTICS
};

const CLASS_DEFS: Record<string, string> = {
  malware: "fill:#ffe1e1,stroke:#c62828,color:#111",
  ransomware: "fill:#fce4ec,stroke:#ad1457,color:#111",
  infra: "fill:#e1ecff,stroke:#1565c0,color:#111",
  infrastructure: "fill:#e1ecff,stroke:#1565c0,color:#111",
  actor: "fill:#fff4d6,stroke:#ef6c00,color:#111",
  victim: "fill:#e8f5e9,stroke:#2e7d32,color:#111",
  host: "fill:#ede7f6,stroke:#5e35b1,color:#111",
  ip: "fill:#e0f7fa,stroke:#00838f,color:#111",
  domain: "fill:#f3e5f5,stroke:#6a1b9a,color:#111",
  default: "fill:#f5f5f5,stroke:#666,color:#111"
};

function normaliseHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function cleanCell(value: string): string {
  return value.trim().replace(/^`|`$/g, "").trim();
}

function splitMarkdownRow(line: string): string[] {
  let src = line.trim();
  if (src.startsWith("|")) src = src.slice(1);
  if (src.endsWith("|")) src = src.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  let escaped = false;

  for (const ch of src) {
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      current += ch;
      continue;
    }
    if (ch === "|") {
      cells.push(cleanCell(current));
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(cleanCell(current));
  return cells;
}

function isSeparatorRow(line: string): boolean {
  const cells = splitMarkdownRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function looksLikeTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes("|") && !trimmed.startsWith("```");
}

function parseMarkdownTable(markdown: string, name = "Pasted table", startLine = 0): ParsedTable | null {
  const lines = markdown.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return null;

  const headerIndex = lines.findIndex((line, index) => looksLikeTableRow(line) && lines[index + 1] && isSeparatorRow(lines[index + 1]));
  if (headerIndex === -1) return null;

  const headers = splitMarkdownRow(lines[headerIndex]).map(normaliseHeader);
  const rows: Record<string, string>[] = [];

  for (let i = headerIndex + 2; i < lines.length; i++) {
    const line = lines[i];
    if (!looksLikeTableRow(line)) break;
    const cells = splitMarkdownRow(line);
    if (cells.length === 0) continue;
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    rows.push(row);
  }

  if (rows.length === 0) return null;
  return { name, markdown, startLine, rows };
}

function findTables(markdown: string): ParsedTable[] {
  const lines = markdown.split(/\r?\n/);
  const tables: ParsedTable[] = [];
  let i = 0;

  while (i < lines.length - 1) {
    if (looksLikeTableRow(lines[i]) && isSeparatorRow(lines[i + 1])) {
      const start = i;
      const block: string[] = [lines[i], lines[i + 1]];
      i += 2;
      while (i < lines.length && looksLikeTableRow(lines[i]) && lines[i].trim().length > 0) {
        block.push(lines[i]);
        i++;
      }
      const parsed = parseMarkdownTable(block.join("\n"), `Table ${tables.length + 1} at line ${start + 1}`, start);
      if (parsed) tables.push(parsed);
    } else {
      i++;
    }
  }

  return tables;
}

function getFirst(row: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const key = normaliseHeader(alias);
    if (row[key] !== undefined && row[key].trim() !== "") return row[key].trim();
  }
  return "";
}

function rowsToEdges(rows: Record<string, string>[]): EdgeRow[] {
  return rows.map((row) => ({
    source: getFirst(row, ["source", "from", "src", "node1", "parent"]),
    target: getFirst(row, ["target", "to", "dst", "node2", "child"]),
    relationship: getFirst(row, ["relationship", "relation", "type", "label", "edge"]),
    sourceClass: getFirst(row, ["source class", "from class", "sourceclass", "src class", "source group", "source type"]),
    targetClass: getFirst(row, ["target class", "to class", "targetclass", "dst class", "target group", "target type"]),
    rowClass: getFirst(row, ["class", "group", "type"]),
    direction: getFirst(row, ["direction", "arrow"])
  })).filter((edge) => edge.source && edge.target);
}

function slugId(label: string): string {
  const slug = label
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || `node_${Math.random().toString(36).slice(2, 8)}`;
}

function escapeMermaidLabel(label: string): string {
  return label.replace(/\\/g, "\\\\").replace(/"/g, "&quot;").replace(/\|/g, "&#124;").replace(/\n/g, " ");
}

function escapeEdgeLabel(label: string): string {
  return label.replace(/\|/g, "/").replace(/\n/g, " ").trim();
}

function className(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_").replace(/_+/g, "_");
}

function renderNode(id: string, label: string, shape: NodeShape, cls?: string): string {
  const safe = escapeMermaidLabel(label);
  let node: string;
  if (shape === "circle") node = `${id}(("${safe}"))`;
  else if (shape === "round") node = `${id}("${safe}")`;
  else if (shape === "stadium") node = `${id}(["${safe}"])`;
  else node = `${id}["${safe}"]`;
  return cls ? `${node}:::${className(cls)}` : node;
}

function safeArrow(value?: string): string {
  const v = (value ?? "-->").trim();
  if (["-->", "---", "-.-", "==>", "-.->", "<-->", "o--o", "x--x"].includes(v)) return v;
  return "-->";
}

function semanticKey(value: string): string {
  return value.trim().toLowerCase();
}

function findRelationshipSemantic(value: string, semantics: RelationshipSemantic[]): RelationshipSemantic | undefined {
  const key = semanticKey(value);
  return semantics.find((semantic) => semanticKey(semantic.match) === key);
}

function generateMermaid(
  edges: EdgeRow[],
  direction: GraphDirection,
  shape: NodeShape,
  includeClassDefs: boolean,
  relationshipSemantics: RelationshipSemantic[] = []
): string {
  const nodeIds = new Map<string, string>();
  const nodeClasses = new Map<string, string>();
  const usedIds = new Set<string>();

  const getNodeId = (label: string) => {
    if (nodeIds.has(label)) return nodeIds.get(label)!;
    let base = slugId(label);
    if (/^[0-9]/.test(base)) base = `N_${base}`;
    let id = base;
    let count = 2;
    while (usedIds.has(id)) id = `${base}_${count++}`;
    usedIds.add(id);
    nodeIds.set(label, id);
    return id;
  };

  edges.forEach((edge) => {
    getNodeId(edge.source);
    getNodeId(edge.target);
    const semantic = findRelationshipSemantic(edge.relationship, relationshipSemantics);
    const sourceClass = edge.sourceClass || semantic?.sourceClass || edge.rowClass;
    const targetClass = edge.targetClass || semantic?.targetClass || edge.rowClass;
    if (sourceClass) nodeClasses.set(edge.source, sourceClass);
    if (targetClass) nodeClasses.set(edge.target, targetClass);
  });

  const lines: string[] = [`graph ${direction}`];
  lines.push("");

  for (const [label, id] of nodeIds.entries()) {
    lines.push(`  ${renderNode(id, label, shape, nodeClasses.get(label))}`);
  }

  lines.push("");

  const linkStyles: string[] = [];

  edges.forEach((edge, index) => {
    const from = getNodeId(edge.source);
    const to = getNodeId(edge.target);
    const semantic = findRelationshipSemantic(edge.relationship, relationshipSemantics);
    const arrow = safeArrow(edge.direction || semantic?.arrow);
    const label = escapeEdgeLabel(edge.relationship);
    if (label) lines.push(`  ${from} ${arrow}|${label}| ${to}`);
    else lines.push(`  ${from} ${arrow} ${to}`);
    if (semantic?.edgeStyle) linkStyles.push(`  linkStyle ${index} ${semantic.edgeStyle}`);
  });

  if (linkStyles.length) {
    lines.push("");
    lines.push(...linkStyles);
  }

  if (includeClassDefs) {
    const classes = new Set(Array.from(nodeClasses.values()).map(className).filter(Boolean));
    if (classes.size) lines.push("");
    for (const cls of classes) {
      const def = CLASS_DEFS[cls] ?? CLASS_DEFS.default;
      lines.push(`  classDef ${cls} ${def}`);
    }
  }

  return `\`\`\`mermaid\n${lines.join("\n")}\n\`\`\``;
}

function getActiveMarkdownFile(app: App): TFile | null {
  const activeFile = app.workspace.getActiveFile();
  if (activeFile && activeFile.extension === "md") return activeFile;

  const markdownLeaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf of markdownLeaves) {
    const view = leaf.view;
    if (view instanceof MarkdownView && view.file) return view.file;
  }

  return null;
}

function getEditorForFile(app: App, file: TFile): Editor | null {
  const activeView = app.workspace.getActiveViewOfType(MarkdownView);
  if (activeView?.file?.path === file.path) return activeView.editor;

  const markdownLeaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf of markdownLeaves) {
    const view = leaf.view;
    if (view instanceof MarkdownView && view.file?.path === file.path) return view.editor;
  }

  return null;
}

async function appendToMarkdownFile(app: App, file: TFile, text: string) {
  const current = await app.vault.read(file);
  const separator = current.trim().length ? "\n\n" : "";
  await app.vault.modify(file, `${current}${separator}${text}\n`);
}

function renderHelp(container: HTMLElement) {
  const details = container.createEl("details", { cls: "ttm-help" });
  details.createEl("summary", { text: "Help: table model and relationship semantics" });

  const body = details.createDiv({ cls: "ttm-help-body" });
  body.createEl("p", { text: "Each Markdown table row becomes one Mermaid edge: Source -- Relationship --> Target." });
  body.createEl("pre", { text: `| Source | Target | Relationship | Class | Source Class | Target Class | Direction |
|---|---|---|---|---|---|---|
| Emotet | TrickBot | Drops | malware | malware | malware | --> |
| example.com | 1.2.3.4 | Resolves To | | domain | ip | --> |` });

  body.createEl("h4", { text: "Required columns" });
  body.createEl("p", { text: "Source is the starting node. Target is the destination node. Relationship is the edge label." });

  body.createEl("h4", { text: "Optional columns" });
  body.createEl("ul").append(
    createEl("li", { text: "Class or Group: applies a Mermaid class to both nodes in the row." }),
    createEl("li", { text: "Source Class / Target Class: applies classes to only one side of the relationship." }),
    createEl("li", { text: "Direction or Arrow: overrides the Mermaid arrow for that row, such as -->, ---, -.->, or ==> ." })
  );

  body.createEl("h4", { text: "Relationship semantics" });
  body.createEl("p", { text: "Settings can map labels such as Drops, C2, Resolves To, or Targets to default arrows, edge styles, and node classes. Explicit table columns win over semantic defaults." });
}

class TableToMermaidView extends ItemView {
  plugin: TableToMermaidPlugin;
  tables: ParsedTable[] = [];
  selectedTableIndex = 0;
  textarea!: HTMLTextAreaElement;
  preview!: HTMLTextAreaElement;
  tableSelect!: HTMLSelectElement;
  directionSelect!: HTMLSelectElement;
  shapeSelect!: HTMLSelectElement;
  includeClassesValue = true;

  constructor(leaf: WorkspaceLeaf, plugin: TableToMermaidPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_TABLE_TO_MERMAID;
  }

  getDisplayText(): string {
    return "Table to Mermaid";
  }

  getIcon(): string {
    return "git-fork";
  }

  async onOpen() {
    this.render();
    await this.loadTablesFromActiveNote();
  }

  render() {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("ttm-view");

    container.createEl("h2", { text: "Table to Mermaid" });
    renderHelp(container);

    new Setting(container)
      .setName("Active note table")
      .setDesc("Pick a Markdown table from the current note.")
      .addDropdown((dropdown) => {
        this.tableSelect = dropdown.selectEl;
        dropdown.onChange((value) => {
          this.selectedTableIndex = Number(value);
          const table = this.tables[this.selectedTableIndex];
          if (table) this.textarea.value = table.markdown;
          this.generatePreview();
        });
      })
      .addButton((button) => button.setButtonText("Reload").onClick(() => this.loadTablesFromActiveNote()));

    new Setting(container)
      .setName("Graph direction")
      .addDropdown((dropdown) => {
        this.directionSelect = dropdown.selectEl;
        ["LR", "TD", "BT", "RL"].forEach((dir) => dropdown.addOption(dir, dir));
        dropdown.setValue(this.plugin.settings.defaultDirection);
        dropdown.onChange(() => this.generatePreview());
      });

    new Setting(container)
      .setName("Node shape")
      .addDropdown((dropdown) => {
        this.shapeSelect = dropdown.selectEl;
        dropdown.addOption("box", "Box");
        dropdown.addOption("round", "Rounded");
        dropdown.addOption("circle", "Circle");
        dropdown.addOption("stadium", "Stadium");
        dropdown.setValue(this.plugin.settings.defaultShape);
        dropdown.onChange(() => this.generatePreview());
      });

    new Setting(container)
      .setName("Include class definitions")
      .addToggle((toggle) => {
        this.includeClassesValue = this.plugin.settings.includeClassDefs;
        toggle.setValue(this.plugin.settings.includeClassDefs);
        toggle.onChange((value) => {
          this.includeClassesValue = value;
          this.generatePreview();
        });
      });

    container.createEl("h3", { text: "Markdown table input" });
    this.textarea = container.createEl("textarea", { cls: "ttm-input" });
    this.textarea.placeholder = "Paste a Markdown table here...";
    this.textarea.addEventListener("input", () => this.generatePreview());

    new Setting(container)
      .addButton((button) => button.setButtonText("Generate preview").setCta().onClick(() => this.generatePreview()))
      .addButton((button) => button.setButtonText("Insert into note").onClick(() => this.insertIntoCurrentNote()))
      .addButton((button) => button.setButtonText("Create graph note").onClick(() => this.createGraphNote()));

    container.createEl("h3", { text: "Mermaid output" });
    this.preview = container.createEl("textarea", { cls: "ttm-preview" });
    this.preview.readOnly = false;
  }

  async loadTablesFromActiveNote() {
    const file = getActiveMarkdownFile(this.app);
    if (!file) {
      new Notice("Open a Markdown note first, then reload tables.");
      return;
    }

    const content = await this.app.vault.read(file);
    this.tables = findTables(content);
    this.tableSelect.empty();

    if (!this.tables.length) {
      this.tableSelect.createEl("option", { text: "No tables found", value: "0" });
      new Notice("No Markdown tables found in active note.");
      return;
    }

    this.tables.forEach((table, index) => {
      this.tableSelect.createEl("option", { text: table.name, value: String(index) });
    });

    this.selectedTableIndex = 0;
    this.textarea.value = this.tables[0].markdown;
    this.generatePreview();
  }

  generatePreview() {
    const parsed = parseMarkdownTable(this.textarea.value);
    if (!parsed) {
      this.preview.value = "";
      return;
    }

    const edges = rowsToEdges(parsed.rows);
    if (!edges.length) {
      this.preview.value = "No valid Source/Target rows found.";
      return;
    }

    this.preview.value = generateMermaid(
      edges,
      this.directionSelect.value as GraphDirection,
      this.shapeSelect.value as NodeShape,
      this.includeClassesValue,
      this.plugin.settings.relationshipSemantics
    );
  }

  async insertIntoCurrentNote() {
    this.generatePreview();
    const mermaid = this.preview.value;
    if (!mermaid.startsWith("```mermaid")) {
      new Notice("No valid Mermaid output to insert.");
      return;
    }

    const file = getActiveMarkdownFile(this.app);
    if (!file) {
      new Notice("Open a Markdown note first.");
      return;
    }

    const editor = getEditorForFile(this.app, file);
    if (editor) {
      editor.replaceSelection(`\n\n${mermaid}\n`);
      new Notice(`Mermaid graph inserted into ${file.basename}.`);
      return;
    }

    await appendToMarkdownFile(this.app, file, mermaid);
    new Notice(`Mermaid graph appended to ${file.basename}.`);
  }

  async createGraphNote() {
    this.generatePreview();
    const mermaid = this.preview.value;
    if (!mermaid.startsWith("```mermaid")) {
      new Notice("No valid Mermaid output to save.");
      return;
    }

    const folder = normalizePath(this.plugin.settings.outputFolder || "Mermaid Graphs");
    if (!(await this.app.vault.adapter.exists(folder))) {
      await this.app.vault.createFolder(folder);
    }

    const filename = normalizePath(`${folder}/graph-${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
    const file = await this.app.vault.create(filename, `# Mermaid Graph\n\n${mermaid}\n`);
    await this.app.workspace.getLeaf(true).openFile(file);
    new Notice("Graph note created.");
  }
}

class TableToMermaidSettingTab extends PluginSettingTab {
  plugin: TableToMermaidPlugin;

  constructor(app: App, plugin: TableToMermaidPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Table to Mermaid Graph settings" });

    new Setting(containerEl)
      .setName("Default graph direction")
      .addDropdown((dropdown) => {
        ["LR", "TD", "BT", "RL"].forEach((dir) => dropdown.addOption(dir, dir));
        dropdown.setValue(this.plugin.settings.defaultDirection);
        dropdown.onChange(async (value) => {
          this.plugin.settings.defaultDirection = value as GraphDirection;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Default node shape")
      .addDropdown((dropdown) => {
        dropdown.addOption("box", "Box");
        dropdown.addOption("round", "Rounded");
        dropdown.addOption("circle", "Circle");
        dropdown.addOption("stadium", "Stadium");
        dropdown.setValue(this.plugin.settings.defaultShape);
        dropdown.onChange(async (value) => {
          this.plugin.settings.defaultShape = value as NodeShape;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Output folder")
      .setDesc("Folder used when creating a new graph note.")
      .addText((text) => {
        text.setValue(this.plugin.settings.outputFolder);
        text.onChange(async (value) => {
          this.plugin.settings.outputFolder = value.trim() || "Mermaid Graphs";
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("Include class definitions by default")
      .addToggle((toggle) => {
        toggle.setValue(this.plugin.settings.includeClassDefs);
        toggle.onChange(async (value) => {
          this.plugin.settings.includeClassDefs = value;
          await this.plugin.saveSettings();
        });
      });

    containerEl.createEl("h3", { text: "Relationship semantics" });
    containerEl.createEl("p", {
      text: "Map relationship labels to Mermaid arrows, edge styling, and default source/target classes. Match is case-insensitive and exact."
    });

    const textarea = containerEl.createEl("textarea", { cls: "ttm-settings-json" });
    textarea.value = JSON.stringify(this.plugin.settings.relationshipSemantics, null, 2);

    new Setting(containerEl)
      .addButton((button) => {
        button.setButtonText("Save semantics").setCta().onClick(async () => {
          try {
            const parsed = JSON.parse(textarea.value);
            if (!Array.isArray(parsed)) throw new Error("Expected an array");
            this.plugin.settings.relationshipSemantics = parsed
              .filter((item) => item && typeof item.match === "string")
              .map((item) => ({
                match: String(item.match),
                arrow: item.arrow ? String(item.arrow) : undefined,
                edgeStyle: item.edgeStyle ? String(item.edgeStyle) : undefined,
                sourceClass: item.sourceClass ? String(item.sourceClass) : undefined,
                targetClass: item.targetClass ? String(item.targetClass) : undefined
              }));
            await this.plugin.saveSettings();
            new Notice("Relationship semantics saved.");
          } catch (error) {
            new Notice(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
          }
        });
      })
      .addButton((button) => {
        button.setButtonText("Reset defaults").onClick(async () => {
          this.plugin.settings.relationshipSemantics = [...DEFAULT_RELATIONSHIP_SEMANTICS];
          textarea.value = JSON.stringify(this.plugin.settings.relationshipSemantics, null, 2);
          await this.plugin.saveSettings();
          new Notice("Default relationship semantics restored.");
        });
      });
  }
}

export default class TableToMermaidPlugin extends Plugin {
  settings: PluginSettings;

  async onload() {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_TABLE_TO_MERMAID, (leaf) => new TableToMermaidView(leaf, this));

    this.addRibbonIcon("git-fork", "Table to Mermaid", () => this.activateView());

    this.addCommand({
      id: "open-table-to-mermaid-view",
      name: "Open Table to Mermaid view",
      callback: () => this.activateView()
    });

    this.addCommand({
      id: "convert-selected-table-to-mermaid",
      name: "Convert selected Markdown table to Mermaid",
      editorCallback: (editor: Editor) => {
        const selected = editor.getSelection();
        const parsed = parseMarkdownTable(selected);
        if (!parsed) {
          new Notice("Select a valid Markdown table first.");
          return;
        }
        const edges = rowsToEdges(parsed.rows);
        const mermaid = generateMermaid(
          edges,
          this.settings.defaultDirection,
          this.settings.defaultShape,
          this.settings.includeClassDefs,
          this.settings.relationshipSemantics
        );
        editor.replaceSelection(mermaid);
        new Notice("Selection converted to Mermaid.");
      }
    });

    this.addSettingTab(new TableToMermaidSettingTab(this.app, this));
  }

  onunload() {
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_TABLE_TO_MERMAID);
  }

  async activateView() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_TABLE_TO_MERMAID);
    if (leaves.length) {
      this.app.workspace.revealLeaf(leaves[0]);
      return;
    }

    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    await leaf.setViewState({ type: VIEW_TYPE_TABLE_TO_MERMAID, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}
