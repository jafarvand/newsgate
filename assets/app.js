const state = {
  step: 0,
  transcript: "",
  summary: "",
  decision: "Pending",
  loaded: false,
  approved: false,
};

const els = {
  steps: [...document.querySelectorAll(".step")],
  panels: [...document.querySelectorAll(".wizard-step")],
  prev: document.querySelector("#prevStep"),
  next: document.querySelector("#nextStep"),
  loadDemo: document.querySelector("#loadDemo"),
  loadDemoTop: document.querySelector("#loadDemoTop"),
  runTranscription: document.querySelector("#runTranscription"),
  transcriptionStatus: document.querySelector("#transcriptionStatus"),
  simulate: document.querySelector("#simulatePipeline"),
  summary: document.querySelector("#configSummary"),
  transcript: document.querySelector("#transcript"),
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
};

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
  const rss = fields.rssFeeds.value
    .split(/\n+/)
    .map((item) => item.trim())
    .filter(Boolean);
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
  return value
    .split(/,|\n/)
    .map((item) => item.trim())
    .filter(Boolean);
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

async function loadDemo() {
  setStatus("Reading demo artifacts");
  setTranscriptionStatus("Loading saved transcript artifact...");
  markPipeline(["capture", "audio"]);

  try {
    const transcriptResponse = await fetch("artifacts/irinn_demo_30s_transcript.txt", {
      cache: "no-store",
    });
    if (!transcriptResponse.ok) {
      throw new Error(`Transcript fetch failed: ${transcriptResponse.status}`);
    }

    state.transcript = (await transcriptResponse.text()).trim();
    state.loaded = true;
    els.transcript.value = state.transcript;
    markPipeline(["capture", "audio", "transcript"]);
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

    state.transcript = text;
    state.loaded = true;
    els.transcript.value = text;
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
  if (response.status === 404 || response.status === 405) {
    return "";
  }

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Local ASR proxy failed: HTTP ${response.status} ${raw.slice(0, 120)}`);
  }

  return parseAsrText(raw);
}

async function transcribeDirectly(endpoint) {
    const audioResponse = await fetch("artifacts/irinn_demo_30s.wav", { cache: "no-store" });
    if (!audioResponse.ok) {
      throw new Error(`Could not read demo WAV: ${audioResponse.status}`);
    }

    const audioBlob = await audioResponse.blob();
    const formData = new FormData();
    formData.append("file", audioBlob, "irinn_demo_30s.wav");
    formData.append("model", "whisper-1");
    formData.append("language", "fa");

    const asrResponse = await fetch(endpoint, {
      method: "POST",
      body: formData,
    });

    const raw = await asrResponse.text();
    if (!asrResponse.ok) {
      throw new Error(`ASR failed: HTTP ${asrResponse.status} ${raw.slice(0, 120)}`);
    }

  return parseAsrText(raw);
}

function parseAsrText(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = { text: raw };
  }

  const text = String(parsed.text || "").trim();
  if (!text) {
    throw new Error("ASR response did not include a text field.");
  }
  return text;
}

function runAnalysis() {
  if (!state.transcript) {
    els.reviewSummary.textContent = "Load the demo clip first so the dashboard can read the source transcript.";
    return;
  }

  const cfg = config();
  const matchedKeywords = cfg.keywords.filter((keyword) => state.transcript.includes(keyword));
  const category = inferCategory(state.transcript, cfg.categories, matchedKeywords);
  const confidence = matchedKeywords.length ? 0.78 : 0.54;

  state.summary = buildSummary(state.transcript, category, matchedKeywords);
  state.decision = cfg.humanReview ? "Pending Review" : "Auto Approved";
  state.approved = !cfg.humanReview;

  els.reviewTitle.textContent = `${cfg.sourceName || "Broadcast"} segment`;
  els.reviewSummary.textContent = state.summary;
  els.tags.innerHTML = "";

  const tags = [category, `${Math.round(confidence * 100)}% confidence`, ...matchedKeywords.slice(0, 5)];
  for (const tag of tags.filter(Boolean)) {
    const node = document.createElement("span");
    node.textContent = tag;
    els.tags.appendChild(node);
  }

  markPipeline(["capture", "audio", "transcript", "classify", "review"]);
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
    if (categories.includes(category) && words.some((word) => lower.includes(word))) {
      return category;
    }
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
  state.approved = true;
  state.decision = "Approved";
  updateDecision();
  updateBulletin();
}

function reject() {
  state.approved = false;
  state.decision = "Rejected";
  updateDecision();
  updateBulletin();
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
  if (!state.approved) {
    els.bulletin.innerHTML = `
      <h3>Broadcast Watch: ${escapeHtml(cfg.sourceName || "IRINN")}</h3>
      <p>No approved item yet.</p>
    `;
    return;
  }

  els.bulletin.innerHTML = `
    <h3>Broadcast Watch: ${escapeHtml(cfg.sourceName || "IRINN")}</h3>
    <p>${escapeHtml(state.summary)}</p>
    <p><strong>Source:</strong> ${escapeHtml(cfg.sourceUrl)}</p>
    <p><strong>Clip:</strong> artifacts/irinn_demo_30s.mp4</p>
  `;
}

function markPipeline(stages) {
  document.querySelectorAll("#pipeline [data-stage]").forEach((node) => {
    node.classList.toggle("done", stages.includes(node.dataset.stage));
  });
}

function setStatus(value) {
  els.metricStatus.textContent = value;
}

function setTranscriptionStatus(value) {
  els.transcriptionStatus.textContent = value;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

els.steps.forEach((step) => {
  step.addEventListener("click", () => updateStep(Number(step.dataset.step)));
});

els.prev.addEventListener("click", () => updateStep(state.step - 1));
els.next.addEventListener("click", () => {
  if (state.step === 4) {
    document.querySelector("#review").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  updateStep(state.step + 1);
});

els.loadDemo.addEventListener("click", loadDemo);
els.loadDemoTop.addEventListener("click", loadDemo);
els.runTranscription.addEventListener("click", runTranscriptionApi);
els.simulate.addEventListener("click", runAnalysis);
els.approve.addEventListener("click", approve);
els.reject.addEventListener("click", reject);
els.aboutButton.addEventListener("click", () => {
  if (typeof els.aboutDialog.showModal === "function") {
    els.aboutDialog.showModal();
    return;
  }
  els.aboutDialog.setAttribute("open", "");
});
els.closeAbout.addEventListener("click", () => els.aboutDialog.close());
els.aboutDialog.addEventListener("click", (event) => {
  if (event.target === els.aboutDialog) {
    els.aboutDialog.close();
  }
});

Object.values(fields).forEach((field) => {
  field.addEventListener("input", updateSummary);
  field.addEventListener("change", updateSummary);
});

updateStep(0);
updateSummary();
