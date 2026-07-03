const state = {
  step: 0,
  transcript: "",
  summary: "",
  colorCode: "amber",
  decision: "Pending",
  loaded: false,
  approved: false,
  queue: [],
  currentItem: null,
  runTimer: null,
  runStartedAt: null,
  progressTimer: null,
};

const els = {
  steps: [...document.querySelectorAll(".step")],
  panels: [...document.querySelectorAll(".wizard-step")],
  prev: document.querySelector("#prevStep"),
  next: document.querySelector("#nextStep"),
  captureLive: document.querySelector("#captureLive"),
  loadDemo: document.querySelector("#loadDemo"),
  loadDemoTop: document.querySelector("#loadDemoTop"),
  runTranscription: document.querySelector("#runTranscription"),
  transcriptionStatus: document.querySelector("#transcriptionStatus"),
  simulate: document.querySelector("#simulatePipeline"),
  summary: document.querySelector("#configSummary"),
  transcript: document.querySelector("#transcript"),
  editedSummary: document.querySelector("#editedSummary"),
  riskColor: document.querySelector("#riskColor"),
  clipPlayer: document.querySelector("#clipPlayer"),
  tags: document.querySelector("#detectedTags"),
  reviewSummary: document.querySelector("#reviewSummary"),
  reviewTitle: document.querySelector("#reviewTitle"),
  decisionState: document.querySelector("#decisionState"),
  decisionHint: document.querySelector("#decisionHint"),
  bulletin: document.querySelector("#bulletinDraft"),
  approve: document.querySelector("#approveItem"),
  reject: document.querySelector("#rejectItem"),
  aboutButton: document.querySelector("#aboutButton"),
  aboutDialog: document.querySelector("#aboutDialog"),
  closeAbout: document.querySelector("#closeAbout"),
  metricSources: document.querySelector("#metricSources"),
  metricCategories: document.querySelector("#metricCategories"),
  metricDuration: document.querySelector("#metricDuration"),
  metricStatus: document.querySelector("#metricStatus"),
  asrStatus: document.querySelector("#asrStatus"),
  employeeQueue: document.querySelector("#employeeQueue"),
  stageFeedback: document.querySelector("#stageFeedback"),
  runMonitor: document.querySelector("#runMonitor"),
  activeStageLabel: document.querySelector("#activeStageLabel"),
  elapsedTime: document.querySelector("#elapsedTime"),
  progressBar: document.querySelector("#progressBar"),
  progressPercent: document.querySelector("#progressPercent"),
  progressDetail: document.querySelector("#progressDetail"),
  liveLog: document.querySelector("#liveLog"),
};

const stageNames = {
  capture: "Capture",
  audio: "Audio extraction",
  transcript: "Whisper transcription",
  classify: "Classification",
  review: "Employee queue",
  feedback: "Feedback",
};

const colorCodes = {
  green: { label: "Green", tone: "Routine approved", className: "bulletin-green" },
  blue: { label: "Blue", tone: "Information / archive", className: "bulletin-blue" },
  amber: { label: "Amber", tone: "Watch / medium risk", className: "bulletin-amber" },
  red: { label: "Red", tone: "Urgent / crisis attention", className: "bulletin-red" },
};

const runPlan = [
  { at: 0, percent: 5, stage: "capture", detail: "Starting live capture from Telewebion HLS." },
  { at: 6, percent: 24, stage: "capture", detail: "Recording transport stream segments." },
  { at: 30, percent: 48, stage: "audio", detail: "Capture complete. Extracting mono 16kHz audio." },
  { at: 38, percent: 62, stage: "transcript", detail: "Uploading audio to Whisper ASR." },
  { at: 62, percent: 78, stage: "transcript", detail: "Waiting for Persian transcript." },
  { at: 80, percent: 88, stage: "classify", detail: "Preparing item for classification and review." },
];

const fields = {
  sourceType: document.querySelector("#sourceType"),
  sourceUrl: document.querySelector("#sourceUrl"),
  sourceName: document.querySelector("#sourceName"),
  rssFeeds: document.querySelector("#rssFeeds"),
  categories: document.querySelector("#categories"),
  keywords: document.querySelector("#keywords"),
  humanReview: document.querySelector("#humanReview"),
  clusterOutput: document.querySelector("#clusterOutput"),
  chunkLength: document.querySelector("#chunkLength"),
  retention: document.querySelector("#retention"),
  asrEndpoint: document.querySelector("#asrEndpoint"),
  hlsUrl: document.querySelector("#hlsUrl"),
};

function config() {
  const rss = fields.rssFeeds.value.split(/\n+/).map((item) => item.trim()).filter(Boolean);
  const categories = splitList(fields.categories.value);
  const keywords = splitList(fields.keywords.value);

  return {
    sourceType: fields.sourceType.value,
    sourceUrl: fields.sourceUrl.value.trim(),
    sourceName: fields.sourceName.value.trim(),
    rss,
    categories,
    keywords,
    humanReview: fields.humanReview.checked,
    clusterOutput: fields.clusterOutput.checked,
    chunkLength: fields.chunkLength.value,
    retention: fields.retention.value,
    asrEndpoint: fields.asrEndpoint.value.trim(),
    hlsUrl: fields.hlsUrl.value.trim(),
  };
}

function splitList(value) {
  return value.split(/,|\n/).map((item) => item.trim()).filter(Boolean);
}

function updateStep(nextStep) {
  state.step = Math.max(0, Math.min(4, nextStep));
  els.steps.forEach((step, index) => step.classList.toggle("active", index === state.step));
  els.panels.forEach((panel, index) => panel.classList.toggle("active", index === state.step));
  els.prev.disabled = state.step === 0;
  els.next.textContent = state.step === 4 ? "Done" : "Next";
  updateSummary();
}

function updateSummary() {
  const cfg = config();
  const sourceCount = 1 + cfg.rss.length;
  els.metricSources.textContent = String(sourceCount);
  els.metricCategories.textContent = String(cfg.categories.length);
  els.metricDuration.textContent = `${cfg.chunkLength}s`;

  els.summary.innerHTML = "";
  const rows = [
    ["Source", cfg.sourceName || "Untitled source"],
    ["Input", cfg.sourceType],
    ["Live URL", cfg.sourceUrl || "Not set"],
    ["Categories", cfg.categories.join(", ") || "None"],
    ["Keywords", cfg.keywords.join(", ") || "None"],
    ["Chunk", `${cfg.chunkLength} seconds`],
    ["ASR", cfg.asrEndpoint || "Not set"],
    ["Review", cfg.humanReview ? "Required" : "Automatic"],
  ];

  for (const [label, value] of rows) {
    const item = document.createElement("div");
    item.innerHTML = `<dt>${label}</dt><dd>${escapeHtml(value)}</dd>`;
    els.summary.appendChild(item);
  }
}

async function captureLive() {
  const cfg = config();
  const duration = Number(cfg.chunkLength) || 30;
  setStatus("Capturing live");
  setTranscriptionStatus(`Recording ${duration}s from Telewebion, extracting audio, and calling Whisper...`);
  els.asrStatus.textContent = "Live run";
  startRunMonitor("capture", "Live capture job started.");
  markPipeline(["capture"], "capture");
  setFeedback([
    "Live capture started from Telewebion HLS.",
    "Recording, audio extraction, and transcription run in one backend job.",
    "This may take 45-90 seconds.",
  ]);

  try {
    const response = await fetch("/api/capture-live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hlsUrl: cfg.hlsUrl,
        sourceUrl: cfg.sourceUrl,
        sourceName: cfg.sourceName,
        duration,
      }),
    });
    const payload = await readJsonResponse(response);

    if (!response.ok) {
      throw new Error(payload.error || `Live capture failed: HTTP ${response.status}`);
    }

    state.queue = payload.items || [payload.item];
    applyQueueItem(payload.item);
    renderQueue();
    markPipeline(["capture", "audio", "transcript", "classify", "review"], "review");
    finishRunMonitor("review", "Live item is ready for employee review.");
    setFeedback([
      "Live clip captured and saved.",
      "Audio extracted for speech-to-text.",
      "Whisper returned a Persian transcript.",
      "Item added to the employee review queue.",
    ]);
    setStatus("Live item queued");
    setTranscriptionStatus("Fresh live capture is now in the employee queue.");
    els.asrStatus.textContent = "Live OK";
    runAnalysis();
    document.querySelector("#review").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    setStatus("Live capture failed");
    els.asrStatus.textContent = "Live error";
    setTranscriptionStatus(error.message);
    failRunMonitor(error.message);
    setFeedback(["Live run failed.", error.message]);
  }
}

async function loadDemo() {
  setStatus("Reading demo artifacts");
  setTranscriptionStatus("Loading saved transcript artifact...");
  markPipeline(["capture", "audio"]);

  try {
    const transcriptResponse = await fetch("artifacts/irinn_demo_30s_transcript.txt", { cache: "no-store" });
    if (!transcriptResponse.ok) {
      throw new Error(`Transcript fetch failed: ${transcriptResponse.status}`);
    }

    const transcript = (await transcriptResponse.text()).trim();
    applyQueueItem({
      id: "saved-demo",
      sourceName: "IRINN / شبکه خبر",
      sourceUrl: fields.sourceUrl.value,
      videoPath: "artifacts/irinn_demo_30s.mp4",
      duration: 30,
      capturedAt: "saved demo",
      transcript,
      status: "pending_review",
    });
    markPipeline(["capture", "audio", "transcript"]);
    setFeedback(["Saved demo clip loaded.", "Transcript artifact loaded.", "Item is ready for MVP analysis."]);
    setStatus("Transcript loaded");
    setTranscriptionStatus("Saved transcript loaded from artifacts/irinn_demo_30s_transcript.txt.");
    els.asrStatus.textContent = "Transcript loaded";
    runAnalysis();
  } catch (error) {
    setStatus("Load failed");
    setTranscriptionStatus(error.message);
    els.reviewSummary.textContent = error.message;
  }
}

async function runTranscriptionApi() {
  const cfg = config();
  setStatus("Calling Whisper API");
  setTranscriptionStatus("Uploading artifacts/irinn_demo_30s.wav to Whisper...");
  els.asrStatus.textContent = "Running";
  markPipeline(["capture", "audio"]);

  try {
    let text = await transcribeViaLocalProxy();
    if (!text) {
      text = await transcribeDirectly(cfg.asrEndpoint);
    }

    applyQueueItem({
      id: "asr-demo",
      sourceName: "IRINN / شبکه خبر",
      sourceUrl: fields.sourceUrl.value,
      videoPath: "artifacts/irinn_demo_30s.mp4",
      duration: 30,
      capturedAt: "demo ASR",
      transcript: text,
      status: "pending_review",
    });
    markPipeline(["capture", "audio", "transcript"]);
    setStatus("ASR transcript ready");
    setTranscriptionStatus("Whisper API returned a transcript. Showing it in the review queue.");
    els.asrStatus.textContent = "API OK";
    runAnalysis();
    document.querySelector("#review").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    setStatus("ASR failed");
    els.asrStatus.textContent = "API error";
    setTranscriptionStatus(`${error.message} If this is a browser CORS issue, run with python server.py.`);
    els.reviewSummary.textContent = error.message;
  }
}

async function transcribeViaLocalProxy() {
  const response = await fetch("/api/transcribe-demo", { method: "POST" });
  if (response.status === 404 || response.status === 405) return "";
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Local ASR proxy failed: HTTP ${response.status} ${raw.slice(0, 120)}`);
  }
  return parseAsrText(raw);
}

async function transcribeDirectly(endpoint) {
  const audioResponse = await fetch("artifacts/irinn_demo_30s.wav", { cache: "no-store" });
  if (!audioResponse.ok) throw new Error(`Could not read demo WAV: ${audioResponse.status}`);

  const audioBlob = await audioResponse.blob();
  const formData = new FormData();
  formData.append("file", audioBlob, "irinn_demo_30s.wav");
  formData.append("model", "whisper-1");
  formData.append("language", "fa");

  const asrResponse = await fetch(endpoint, { method: "POST", body: formData });
  const raw = await asrResponse.text();
  if (!asrResponse.ok) throw new Error(`ASR failed: HTTP ${asrResponse.status} ${raw.slice(0, 120)}`);
  return parseAsrText(raw);
}

async function readJsonResponse(response) {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    return { error: raw };
  }
}

function parseAsrText(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = { text: raw };
  }
  const text = String(parsed.text || "").trim();
  if (!text) throw new Error("ASR response did not include a text field.");
  return text;
}

function runAnalysis() {
  if (!state.transcript) {
    els.reviewSummary.textContent = "Load or capture a clip first so the dashboard can read the source transcript.";
    return;
  }

  const cfg = config();
  const matchedKeywords = cfg.keywords.filter((keyword) => state.transcript.includes(keyword));
  const category = inferCategory(state.transcript, cfg.categories, matchedKeywords);
  const confidence = matchedKeywords.length ? 0.78 : 0.54;

  state.summary = buildSummary(state.transcript, category, matchedKeywords);
  state.decision = cfg.humanReview ? "Pending Review" : "Auto Approved";
  state.approved = !cfg.humanReview;

  const item = state.currentItem || {};
  els.reviewTitle.textContent = `${item.sourceName || cfg.sourceName || "Broadcast"} segment`;
  els.reviewSummary.textContent = state.summary;
  els.editedSummary.value = item.editedSummary || state.summary;
  els.tags.innerHTML = "";

  const tags = [category, `${Math.round(confidence * 100)}% confidence`, ...matchedKeywords.slice(0, 5)];
  for (const tag of tags.filter(Boolean)) {
    const node = document.createElement("span");
    node.textContent = tag;
    els.tags.appendChild(node);
  }

  markPipeline(["capture", "audio", "transcript", "classify", "review"]);
  setFeedback(["Transcript read by the analysis layer.", `Classified as ${category}.`, "Waiting for employee review decision."]);
  updateDecision();
  updateBulletin();
  setStatus("Analysis ready");
}

function inferCategory(text, categories, matchedKeywords) {
  const lower = text.toLowerCase();
  const checks = [
    ["economy", ["اقتصاد", "بانک", "بازار", "ارز", "دلار"]],
    ["security", ["امنیت", "نظامی", "دفاع", "حمله", "شهید"]],
    ["politics", ["دولت", "مجلس", "وزیر", "رئیس", "انتخابات"]],
    ["foreign affairs", ["آمریکا", "اسرائیل", "اروپا", "خارجی", "جهان"]],
  ];

  for (const [category, words] of checks) {
    if (categories.includes(category) && words.some((word) => lower.includes(word))) return category;
  }
  return categories[0] || matchedKeywords[0] || "general";
}

function buildSummary(text, category, matchedKeywords) {
  const clean = text.replace(/\s+/g, " ").trim();
  const clipped = clean.length > 230 ? `${clean.slice(0, 230)}...` : clean;
  const keywordPart = matchedKeywords.length
    ? ` Matched watch terms: ${matchedKeywords.slice(0, 5).join(", ")}.`
    : " No configured keyword matched strongly.";
  return `IRINN live broadcast segment classified as ${category}. ${clipped}${keywordPart}`;
}

function approve() {
  applyEmployeeEdits();
  state.approved = true;
  state.decision = "Approved";
  markPipeline(["capture", "audio", "transcript", "classify", "review", "feedback"], "feedback");
  setProgress(100, "Feedback complete. Item approved for bulletin.");
  setActiveStage("feedback");
  addLiveLog("Employee approved the item.");
  setFeedback([
    "Employee edited and approved the queue item.",
    `Bulletin draft updated with ${colorMeta(state.colorCode).label.toLowerCase()} color code.`,
  ]);
  updateDecision();
  updateBulletin();
}

function reject() {
  applyEmployeeEdits();
  state.approved = false;
  state.decision = "Rejected";
  markPipeline(["capture", "audio", "transcript", "classify", "review", "feedback"], "feedback");
  setProgress(100, "Feedback complete. Item rejected.");
  setActiveStage("feedback");
  addLiveLog("Employee rejected the item.");
  setFeedback(["Employee rejected the queue item.", "This item will not enter the bulletin output."]);
  updateDecision();
  updateBulletin();
}

function applyEmployeeEdits() {
  const editedSummary = els.editedSummary.value.trim();
  const editedTranscript = els.transcript.value.trim();
  state.summary = editedSummary || state.summary;
  state.transcript = editedTranscript || state.transcript;
  state.colorCode = els.riskColor.value || "amber";

  if (state.currentItem) {
    state.currentItem.editedSummary = state.summary;
    state.currentItem.editedTranscript = state.transcript;
    state.currentItem.colorCode = state.colorCode;
  }
}

function updateDecision() {
  els.decisionState.textContent = state.decision;
  els.decisionHint.textContent =
    state.decision === "Rejected"
      ? "This segment will be excluded from the bulletin."
      : state.approved
        ? "This segment is ready for publication."
        : "Human review is enabled for this MVP run.";
}

function updateBulletin() {
  const cfg = config();
  const item = state.currentItem || {};
  const color = colorMeta(state.colorCode);
  if (!state.approved) {
    els.bulletin.innerHTML = `
      <h3>Broadcast Watch: ${escapeHtml(item.sourceName || cfg.sourceName || "IRINN")}</h3>
      <p>No approved item yet.</p>
    `;
    return;
  }

  els.bulletin.innerHTML = `
    <div class="bulletin-item ${color.className}">
      <div class="bulletin-item-head">
        <h3>Broadcast Watch: ${escapeHtml(item.sourceName || cfg.sourceName || "IRINN")}</h3>
        <span class="risk-badge">${escapeHtml(color.label)} - ${escapeHtml(color.tone)}</span>
      </div>
      <p>${escapeHtml(state.summary)}</p>
      <details>
        <summary>Approved transcript</summary>
        <p>${escapeHtml(state.transcript || item.transcript || "")}</p>
      </details>
    </div>
    <p><strong>Source:</strong> ${escapeHtml(item.sourceUrl || cfg.sourceUrl)}</p>
    <p><strong>Clip:</strong> ${escapeHtml(item.videoPath || "artifacts/irinn_demo_30s.mp4")}</p>
  `;
}

function colorMeta(code) {
  return colorCodes[code] || colorCodes.amber;
}

function applyQueueItem(item) {
  state.currentItem = item;
  state.transcript = item.editedTranscript || item.transcript || "";
  state.summary = item.editedSummary || item.summary || "";
  state.colorCode = item.colorCode || "amber";
  state.loaded = Boolean(state.transcript);
  state.approved = false;
  state.decision = "Pending Review";
  els.transcript.value = state.transcript;
  els.editedSummary.value = state.summary;
  els.riskColor.value = state.colorCode;
  if (item.videoPath) {
    els.clipPlayer.src = item.videoPath;
    els.clipPlayer.load();
  }
  updateDecision();
}

function renderQueue() {
  els.employeeQueue.innerHTML = "";
  if (!state.queue.length) {
    els.employeeQueue.innerHTML = `<button type="button" class="queue-empty">No live captures yet</button>`;
    return;
  }

  for (const item of state.queue) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `queue-item ${state.currentItem?.id === item.id ? "active" : ""}`;
    button.innerHTML = `
      <strong>${escapeHtml(item.sourceName || "Broadcast item")}</strong>
      <span>${escapeHtml(item.capturedAt || "")} · ${escapeHtml(item.duration || "")}s · ${escapeHtml(item.status || "pending")}</span>
    `;
    button.addEventListener("click", () => {
      applyQueueItem(item);
      renderQueue();
      runAnalysis();
    });
    els.employeeQueue.appendChild(button);
  }
}

async function loadQueue() {
  try {
    const response = await fetch("/api/queue", { cache: "no-store" });
    if (!response.ok) return renderQueue();
    const payload = await response.json();
    state.queue = payload.items || [];
    renderQueue();
  } catch {
    renderQueue();
  }
}

function startRunMonitor(stage, detail) {
  stopRunTimers();
  state.runStartedAt = Date.now();
  els.runMonitor.classList.add("running");
  els.liveLog.innerHTML = "";
  setProgress(0, detail);
  setActiveStage(stage);
  addLiveLog(detail);

  state.runTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.runStartedAt) / 1000);
    els.elapsedTime.textContent = formatElapsed(elapsed);
  }, 1000);

  state.progressTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - state.runStartedAt) / 1000);
    const current = [...runPlan].reverse().find((item) => elapsed >= item.at) || runPlan[0];
    const next = runPlan.find((item) => item.at > elapsed);
    let percent = current.percent;
    if (next) {
      const span = Math.max(1, next.at - current.at);
      const local = Math.min(1, (elapsed - current.at) / span);
      percent = Math.round(current.percent + (next.percent - current.percent) * local);
    } else {
      percent = Math.min(94, current.percent + Math.floor((elapsed - current.at) / 6));
    }
    setProgress(percent, current.detail);
    setActiveStage(current.stage);
  }, 1200);
}

function finishRunMonitor(stage, detail) {
  stopRunTimers();
  els.runMonitor.classList.remove("running");
  setActiveStage(stage);
  setProgress(96, detail);
  addLiveLog("Backend returned a queue item.");
  addLiveLog(detail);
}

function failRunMonitor(message) {
  stopRunTimers();
  els.runMonitor.classList.remove("running");
  setProgress(0, "Run failed.");
  addLiveLog(message);
}

function stopRunTimers() {
  if (state.runTimer) clearInterval(state.runTimer);
  if (state.progressTimer) clearInterval(state.progressTimer);
  state.runTimer = null;
  state.progressTimer = null;
}

function setProgress(percent, detail) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  els.progressBar.style.width = `${value}%`;
  els.progressPercent.textContent = `${value}%`;
  els.progressDetail.textContent = detail;
}

function setActiveStage(stage) {
  els.activeStageLabel.textContent = stageNames[stage] || "Idle";
  document.querySelectorAll("#pipeline [data-stage]").forEach((node) => {
    node.classList.toggle("active", node.dataset.stage === stage);
  });
}

function addLiveLog(message) {
  const li = document.createElement("li");
  li.textContent = `${new Date().toLocaleTimeString()} - ${message}`;
  els.liveLog.appendChild(li);
  els.liveLog.scrollTop = els.liveLog.scrollHeight;
}

function formatElapsed(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function markPipeline(stages, activeStage = null) {
  document.querySelectorAll("#pipeline [data-stage]").forEach((node) => {
    node.classList.toggle("done", stages.includes(node.dataset.stage));
    node.classList.toggle("active", activeStage === node.dataset.stage);
  });
}

function setStatus(value) {
  els.metricStatus.textContent = value;
}

function setTranscriptionStatus(value) {
  els.transcriptionStatus.textContent = value;
}

function setFeedback(items) {
  els.stageFeedback.innerHTML = "";
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = item;
    els.stageFeedback.appendChild(li);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

els.steps.forEach((step) => step.addEventListener("click", () => updateStep(Number(step.dataset.step))));
els.prev.addEventListener("click", () => updateStep(state.step - 1));
els.next.addEventListener("click", () => {
  if (state.step === 4) {
    document.querySelector("#review").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  updateStep(state.step + 1);
});

els.captureLive.addEventListener("click", captureLive);
els.loadDemo.addEventListener("click", loadDemo);
els.loadDemoTop.addEventListener("click", loadDemo);
els.runTranscription.addEventListener("click", runTranscriptionApi);
els.simulate.addEventListener("click", runAnalysis);
els.approve.addEventListener("click", approve);
els.reject.addEventListener("click", reject);
els.editedSummary.addEventListener("input", syncApprovedBulletin);
els.transcript.addEventListener("input", syncApprovedBulletin);
els.riskColor.addEventListener("change", syncApprovedBulletin);
els.aboutButton.addEventListener("click", () => {
  if (typeof els.aboutDialog.showModal === "function") return els.aboutDialog.showModal();
  els.aboutDialog.setAttribute("open", "");
});
els.closeAbout.addEventListener("click", () => els.aboutDialog.close());
els.aboutDialog.addEventListener("click", (event) => {
  if (event.target === els.aboutDialog) els.aboutDialog.close();
});

Object.values(fields).forEach((field) => {
  field.addEventListener("input", updateSummary);
  field.addEventListener("change", updateSummary);
});

updateStep(0);
updateSummary();
loadQueue();

function syncApprovedBulletin() {
  if (!state.approved) return;
  applyEmployeeEdits();
  updateBulletin();
}
