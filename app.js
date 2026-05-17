const SAMPLE_CODE = {
  python: `x = 0
limit = 3

while x < limit:
    if x % 2 == 0:
        state = "even"
    else:
        state = "odd"
    x = x + 1

print(state)`,
  java: `int x = 0;
int limit = 3;
String state = "";

while (x < limit) {
    if (x % 2 == 0) {
        state = "even";
    } else {
        state = "odd";
    }
    x = x + 1;
}

System.out.println(state);`,
};

const codeInput = document.getElementById("codeInput");
const lineNumbers = document.getElementById("lineNumbers");
const lineHighlight = document.getElementById("lineHighlight");
const flowCanvas = document.getElementById("flowCanvas");
const tooltipLayer = document.getElementById("tooltipLayer");
const scrubber = document.getElementById("scrubber");
const scrubMeta = document.getElementById("scrubMeta");
const stepTitle = document.getElementById("stepTitle");
const stepDescription = document.getElementById("stepDescription");
const runBtn = document.getElementById("runBtn");
const sampleBtn = document.getElementById("sampleBtn");
const langButtons = [...document.querySelectorAll(".lang-chip")];

let state = {
  language: "python",
  ast: null,
  layout: { nodes: [], links: [] },
  frames: [],
  currentFrameIndex: 0,
  animationTimer: null,
};

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function updateLineNumbers() {
  const lines = codeInput.value.split("\n").length;
  lineNumbers.innerHTML = Array.from({ length: lines }, (_, index) => `${index + 1}`).join("<br>");
}

function syncScroll() {
  lineNumbers.scrollTop = codeInput.scrollTop;
  lineHighlight.style.transform = `translateY(${24 - codeInput.scrollTop + state.currentFrameIndex * 0}px)`;
}

function setLanguage(language) {
  state.language = language;
  langButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.language === language);
  });
  codeInput.value = SAMPLE_CODE[language];
  refreshModel();
}

function countIndent(line) {
  return line.match(/^\s*/)[0].length;
}

function parseCode(code, language) {
  const lines = code.split("\n");
  const root = { type: "program", label: "Program", line: 1, body: [] };

  if (language === "python") {
    const stack = [{ indent: -1, body: root.body, node: root }];
    lines.forEach((raw, index) => {
      const lineNumber = index + 1;
      const trimmed = raw.trim();
      if (!trimmed) {
        return;
      }

      const indent = countIndent(raw);
      while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
        stack.pop();
      }

      const parent = stack[stack.length - 1];
      const node = buildNode(trimmed, lineNumber, language);

      if (node.type === "else") {
        const siblings = parent.body;
        const previous = siblings[siblings.length - 1];
        if (previous && previous.type === "if") {
          previous.elseBody = [];
          previous.hasElse = true;
          stack.push({ indent, body: previous.elseBody, node: previous });
        }
        return;
      }

      parent.body.push(node);
      if (node.opensBlock) {
        node.body = node.body || [];
        stack.push({ indent, body: node.body, node });
      }
    });
  } else {
    const stack = [{ body: root.body, node: root }];
    normalizeJavaLines(lines).forEach(({ lineNumber, text }) => {
      const trimmed = text.trim();
      if (!trimmed) {
        return;
      }

      if (trimmed === "}") {
        stack.pop();
        return;
      }

      const parent = stack[stack.length - 1];
      const clean = trimmed.replace(/^\{\s*|\s*\}$/g, "").trim();
      if (!clean) {
        return;
      }

      const node = buildNode(clean, lineNumber, language);

      if (node.type === "else") {
        const siblings = parent.body;
        const previous = siblings[siblings.length - 1];
        if (previous && previous.type === "if") {
          previous.elseBody = [];
          previous.hasElse = true;
          stack.push({ body: previous.elseBody, node: previous });
        }
        return;
      }

      parent.body.push(node);
      if (node.opensBlock) {
        node.body = node.body || [];
        stack.push({ body: node.body, node });
      }
    });
  }

  return root;
}

function normalizeJavaLines(lines) {
  const normalized = [];

  lines.forEach((raw, index) => {
    const lineNumber = index + 1;
    let text = raw.trim();
    if (!text) {
      return;
    }

    if (text.startsWith("} else")) {
      normalized.push({ lineNumber, text: "}" });
      text = text.slice(1).trim();
    }

    if (text === "{") {
      return;
    }

    if (text.endsWith("{")) {
      normalized.push({ lineNumber, text });
      return;
    }

    normalized.push({ lineNumber, text });
  });

  return normalized;
}

function buildNode(trimmed, lineNumber, language) {
  const source = trimmed.replace(/[:{]\s*$/, "").replace(/;$/, "");
  const node = {
    id: `node-${lineNumber}-${Math.random().toString(16).slice(2, 7)}`,
    raw: trimmed,
    label: source,
    line: lineNumber,
    body: [],
    elseBody: null,
    opensBlock: false,
  };

  if (/^if\b/.test(source)) {
    return { ...node, type: "if", short: "Decision", opensBlock: true };
  }
  if (/^while\b/.test(source)) {
    return { ...node, type: "while", short: "Loop", opensBlock: true };
  }
  if (/^for\b/.test(source)) {
    return { ...node, type: "for", short: "Loop", opensBlock: true };
  }
  if (/^else\b/.test(source)) {
    return { ...node, type: "else", short: "Else", opensBlock: true };
  }
  if (/^print\b|System\.out\.println/.test(source)) {
    return { ...node, type: "output", short: "Output" };
  }
  if (source.includes("=") && !source.includes("==")) {
    return { ...node, type: "assignment", short: "State" };
  }
  return {
    ...node,
    type: language === "java" && /^(int|double|float|String|boolean)\b/.test(source) ? "assignment" : "statement",
    short: "Action",
  };
}

function flattenAst(ast) {
  const nodes = [];
  const links = [];
  let cursorY = 72;
  const centerX = 450;
  const verticalGap = 110;

  function addLink(fromId, toId, label = "") {
    links.push({ fromId, toId, label });
  }

  function walk(body, parentId = null, depth = 0) {
    let previousId = parentId;
    body.forEach((node) => {
      const laneOffset = depth * 150;
      const x = centerX + (depth % 2 === 0 ? -laneOffset : laneOffset);
      const flatNode = { ...node, x, y: cursorY, width: 210, height: node.type === "if" ? 94 : 78 };
      nodes.push(flatNode);

      if (previousId) {
        addLink(previousId, flatNode.id);
      }

      cursorY += verticalGap;

      if (node.body?.length) {
        const decisionId = flatNode.id;
        const bodyEndId = walk(node.body, decisionId, depth + 1) || decisionId;

        if (node.type === "if" && node.elseBody?.length) {
          const elseAnchorY = flatNode.y + verticalGap * 0.52;
          const branchMarkerId = `${decisionId}-else-anchor`;
          nodes.push({
            id: branchMarkerId,
            type: "ghost",
            short: "Else",
            label: "Else Branch",
            line: node.line,
            x: flatNode.x + 220,
            y: elseAnchorY,
            width: 0,
            height: 0,
          });
          addLink(decisionId, branchMarkerId, "false");
          const elseEndId = walk(node.elseBody, branchMarkerId, depth + 1) || branchMarkerId;
          const mergeId = `${decisionId}-merge`;
          nodes.push({
            id: mergeId,
            type: "merge",
            short: "Merge",
            label: "Continue",
            line: node.line,
            x: flatNode.x,
            y: cursorY - verticalGap * 0.2,
            width: 146,
            height: 28,
          });
          addLink(bodyEndId, mergeId, "true");
          addLink(elseEndId, mergeId);
          previousId = mergeId;
          return;
        }

        if (node.type === "if") {
          const mergeId = `${decisionId}-merge`;
          nodes.push({
            id: mergeId,
            type: "merge",
            short: "Merge",
            label: "Continue",
            line: node.line,
            x: flatNode.x,
            y: cursorY - verticalGap * 0.34,
            width: 146,
            height: 28,
          });
          addLink(decisionId, mergeId, "false");
          addLink(bodyEndId, mergeId, "true");
          previousId = mergeId;
          return;
        }

        addLink(bodyEndId, decisionId, "loop");
        previousId = decisionId;
      } else {
        previousId = flatNode.id;
      }
    });
    return previousId;
  }

  walk(ast.body);
  return { nodes, links };
}

function extractAssignment(raw) {
  const match = raw.replace(/;$/, "").match(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)/);
  if (!match) {
    return null;
  }
  return { name: match[1], value: match[2].trim() };
}

function buildFrames(ast) {
  const frames = [];
  const variables = {};

  function traverse(body) {
    body.forEach((node) => {
      const frame = {
        nodeId: node.id,
        line: node.line,
        title: `${node.short}: ${node.label}`,
        description: describeNode(node),
        activePath: [node.id],
        variables: [],
      };

      const assignment = extractAssignment(node.label);
      if (assignment) {
        variables[assignment.name] = assignment.value;
        frame.variables.push(`${assignment.name} = ${assignment.value}`);
      }

      if (node.type === "if") {
        frame.variables.push(`Condition: ${node.label.replace(/^if\s*/, "")}`);
      }
      if (node.type === "while" || node.type === "for") {
        frame.variables.push(`Loop check: ${node.label.replace(/^(while|for)\s*/, "")}`);
      }

      frame.stateSnapshot = Object.entries(variables).map(([key, value]) => `${key} = ${value}`);
      frames.push(frame);

      if (node.body?.length) {
        traverse(node.body);
      }
      if (node.elseBody?.length) {
        traverse(node.elseBody);
      }
    });
  }

  traverse(ast.body);

  return frames.map((frame, index) => ({
    ...frame,
    index,
  }));
}

function describeNode(node) {
  switch (node.type) {
    case "assignment":
      return "State mutates here, so the tooltip mirrors the current data picture.";
    case "if":
      return "A decision node branches the truth path and highlights the live route.";
    case "while":
    case "for":
      return "The loop node keeps the execution pulse cycling until the condition releases.";
    case "output":
      return "Visible output is emitted after the current state settles.";
    default:
      return "This step keeps the program moving through its logical journey.";
  }
}

function diamondPath(x, y, width, height) {
  const midX = x + width / 2;
  const midY = y + height / 2;
  return `M ${midX} ${y} L ${x + width} ${midY} L ${midX} ${y + height} L ${x} ${midY} Z`;
}

function renderFlow() {
  const { nodes, links } = state.layout;
  const frame = state.frames[state.currentFrameIndex];
  const activeId = frame?.nodeId;
  const visitedNodeIds = new Set(state.frames.slice(0, state.currentFrameIndex + 1).map((item) => item.nodeId));

  flowCanvas.innerHTML = "";
  tooltipLayer.innerHTML = "";

  const linkSvg = links
    .map((link) => {
      const from = nodes.find((node) => node.id === link.fromId);
      const to = nodes.find((node) => node.id === link.toId);
      if (!from || !to) {
        return "";
      }
      const startX = from.x;
      const startY = from.y + (from.height || 0) / 2 + 22;
      const endX = to.x;
      const endY = to.y - (to.height || 0) / 2;
      const midY = (startY + endY) / 2;
      const isActive = activeId && (link.fromId === activeId || link.toId === activeId);
      return `
        <g>
          <path class="flow-link ${isActive ? "active" : ""}" d="M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}" />
          ${
            link.label
              ? `<text class="decision-label" x="${(startX + endX) / 2 + 8}" y="${midY - 8}">${escapeHtml(link.label)}</text>`
              : ""
          }
        </g>`;
    })
    .join("");

  const nodeSvg = nodes
    .map((node) => {
      if (node.type === "ghost") {
        return "";
      }

      const x = node.x - node.width / 2;
      const y = node.y - node.height / 2;
      const isActive = visitedNodeIds.has(node.id);
      const isCurrent = activeId === node.id;
      const classes = ["flow-node"];
      if (isActive) classes.push("active");
      if (isCurrent) classes.push("current");

      const shape =
        node.type === "if"
          ? `<path d="${diamondPath(x + 18, y + 4, node.width - 36, node.height - 8)}"></path>`
          : `<rect x="${x}" y="${y}" width="${node.width}" height="${node.height}" rx="24"></rect>`;

      return `
        <g class="${classes.join(" ")}" transform="translate(0, 0)">
          ${shape}
          <text x="${node.x}" y="${node.y - 8}" text-anchor="middle">${escapeHtml(trimLabel(node.short))}</text>
          <text class="sub" x="${node.x}" y="${node.y + 16}" text-anchor="middle">${escapeHtml(trimLabel(node.label, 26))}</text>
        </g>
      `;
    })
    .join("");

  flowCanvas.innerHTML = `${linkSvg}${nodeSvg}`;

  if (frame && (frame.variables.length || frame.stateSnapshot.length)) {
    const node = nodes.find((item) => item.id === frame.nodeId);
    if (node) {
      const tip = document.createElement("div");
      tip.className = "var-tooltip";
      tip.style.left = `${(node.x / 900) * 100}%`;
      tip.style.top = `${((node.y - 24) / 680) * 100}%`;
      const rows = [...frame.variables, ...frame.stateSnapshot.filter((item) => !frame.variables.includes(item))];
      tip.innerHTML = rows.join("<br>");
      tooltipLayer.appendChild(tip);
    }
  }
}

function trimLabel(text, max = 18) {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

function updatePlaybackUI() {
  const frame = state.frames[state.currentFrameIndex];
  const line = frame?.line ?? 0;
  scrubber.max = Math.max(state.frames.length - 1, 0);
  scrubber.value = state.currentFrameIndex;
  scrubMeta.textContent = `${state.frames.length ? state.currentFrameIndex + 1 : 0} / ${state.frames.length} frames`;
  stepTitle.textContent = frame ? frame.title : "Idle";
  stepDescription.textContent = frame ? frame.description : "Parse the code to generate a live execution story.";

  if (line) {
    lineHighlight.classList.add("active");
    lineHighlight.style.transform = `translateY(${24 + (line - 1) * 28 - codeInput.scrollTop}px)`;
  } else {
    lineHighlight.classList.remove("active");
  }
}

function refreshModel() {
  clearInterval(state.animationTimer);
  state.animationTimer = null;
  state.currentFrameIndex = 0;
  updateLineNumbers();
  const ast = parseCode(codeInput.value, state.language);
  const layout = flattenAst(ast);
  const frames = buildFrames(ast);
  state.ast = ast;
  state.layout = layout;
  state.frames = frames;
  renderFlow();
  updatePlaybackUI();
}

function playFrames() {
  clearInterval(state.animationTimer);
  if (!state.frames.length) {
    return;
  }
  state.currentFrameIndex = 0;
  updatePlaybackUI();
  renderFlow();

  state.animationTimer = setInterval(() => {
    if (state.currentFrameIndex >= state.frames.length - 1) {
      clearInterval(state.animationTimer);
      return;
    }
    state.currentFrameIndex += 1;
    updatePlaybackUI();
    renderFlow();
  }, 900);
}

codeInput.addEventListener("input", refreshModel);
codeInput.addEventListener("scroll", syncScroll);
scrubber.addEventListener("input", (event) => {
  clearInterval(state.animationTimer);
  state.currentFrameIndex = Number(event.target.value);
  updatePlaybackUI();
  renderFlow();
});
runBtn.addEventListener("click", playFrames);
sampleBtn.addEventListener("click", () => setLanguage(state.language));
langButtons.forEach((button) => {
  button.addEventListener("click", () => setLanguage(button.dataset.language));
});

setLanguage("python");
