let cyInstance = null;
let activeCsvText = "";
let activeSourceLabel = "None";

let fullNodes = [];
let fullEdges = [];

let currentNodes = [];
let currentEdges = [];
let currentMajor = null;
let currentMetrics = [];

let baseViewNodes = [];
let baseViewEdges = [];
let baseViewLabel = "Full CPN";

let lpigApplied = false;
let lpigThresholdUsed = null;

let activeGradeCsvText = "";
let gradeDataMap = {};
cytoscape.use(cytoscapeDagre);

document.addEventListener("DOMContentLoaded", () => {
  const fullCsvFile = document.getElementById("fullCsvFile");
  const majorCsvFile = document.getElementById("majorCsvFile");
  const gradeCsvFile = document.getElementById("gradeCsvFile");

  fullCsvFile.addEventListener("change", (event) => {
    handleFileUpload(event, "Full university CSV");
  });

  majorCsvFile.addEventListener("change", (event) => {
    handleFileUpload(event, "Major-specific CSV");
  });

  if (gradeCsvFile) {
    gradeCsvFile.addEventListener("change", (event) => {
      handleGradeFileUpload(event);
    });
  }

  updateSourceLabel();
  updateCurrentView("Full CPN");
});

function handleFileUpload(event, sourceLabel) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = function (e) {
    const text = e.target.result;
    activeCsvText = text;
    activeSourceLabel = `${sourceLabel}: ${file.name}`;
    document.getElementById("csvInput").value = text;
    updateSourceLabel();
  };

  reader.readAsText(file);
}
function handleGradeFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();

  reader.onload = function (e) {
    activeGradeCsvText = e.target.result;
  };

  reader.readAsText(file);
}

function loadSamplePerformanceData() {
  const mode = document.getElementById("performanceMode").value;

  if (mode === "aggregated") {
    activeGradeCsvText = `course,passRate
CS140,0.82
CS150,0.71
CS234,0.76
CS340,0.68
MATH125,0.79
MATH150,0.66`;
  } else {
    activeGradeCsvText = `studentId,course,term,grade
1001,MATH125,Fall2022,A
1001,MATH150,Spring2023,B
1001,CS140,Fall2023,A
1001,CS150,Spring2024,B
1002,MATH125,Fall2022,C
1002,MATH150,Spring2023,D
1002,CS140,Fall2023,B
1003,MATH125,Fall2022,B
1003,CS140,Spring2023,A
1003,CS150,Fall2023,C`;

    document.getElementById("studentIdColumn").value = "studentId";
    document.getElementById("courseColumn").value = "course";
    document.getElementById("termColumn").value = "term";
    document.getElementById("gradeColumn").value = "grade";
  }
}

function clearGradeData() {
  activeGradeCsvText = "";
  gradeDataMap = {};

  const output = document.getElementById("jointAnalysisOutput");
  if (output) output.innerText = "";

  const gradeCsvFile = document.getElementById("gradeCsvFile");
  if (gradeCsvFile) gradeCsvFile.value = "";
}

function parseGenericCSV(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((row) => row.split(/[\t,]+/).map((cell) => cell.trim()));
}

function parseAggregatedPerformanceCSV(text) {
  const rows = parseGenericCSV(text);
  if (!rows.length) return {};

  let startIndex = 0;
  const firstCell = (rows[0][0] || "").toLowerCase();
  if (firstCell === "course") {
    startIndex = 1;
  }

  const map = {};

  for (let i = startIndex; i < rows.length; i++) {
    const course = rows[i][0];
    const passRate = Number(rows[i][1]);

    if (!course || Number.isNaN(passRate)) continue;

    map[course] = {
      attempts: null,
      passes: null,
      passRate: passRate
    };
  }

  return map;
}

function parseTranscriptPerformanceCSV(text, mapping) {
  const rows = parseGenericCSV(text);
  if (!rows.length) return {};

  const headers = rows[0].map((h) => h.trim());
  const headerIndex = {};
  headers.forEach((h, idx) => {
    headerIndex[h] = idx;
  });

  const studentIdIdx = headerIndex[mapping.studentId];
  const courseIdx = headerIndex[mapping.course];
  const termIdx = headerIndex[mapping.term];
  const gradeIdx = headerIndex[mapping.grade];

  if (
    studentIdIdx === undefined ||
    courseIdx === undefined ||
    termIdx === undefined ||
    gradeIdx === undefined
  ) {
    throw new Error("One or more transcript column names do not match the uploaded file.");
  }

  const map = {};

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const studentId = row[studentIdIdx];
    const course = row[courseIdx];
    const term = row[termIdx];
    const grade = row[gradeIdx];

    if (!studentId || !course || !grade) continue;

    if (!map[course]) {
      map[course] = {
        attempts: 0,
        passes: 0,
        passRate: 0,
        gradeCounts: {
          A: 0,
          B: 0,
          C: 0,
          D: 0,
          F: 0,
          OTHER: 0
        },
        terms: new Set()
      };
    }

    map[course].attempts += 1;
    map[course].terms.add(term);

    const normalizedGrade = String(grade).toUpperCase();

    if (normalizedGrade === "A" || normalizedGrade === "B" || normalizedGrade === "C") {
      map[course].passes += 1;
      map[course].gradeCounts[normalizedGrade] += 1;
    } else if (normalizedGrade === "D" || normalizedGrade === "F") {
      map[course].gradeCounts[normalizedGrade] += 1;
    } else {
      map[course].gradeCounts.OTHER += 1;
    }
  }

  Object.keys(map).forEach((course) => {
    const item = map[course];
    item.passRate = item.attempts > 0 ? Number((item.passes / item.attempts).toFixed(4)) : 0;
    item.termCount = item.terms.size;
    delete item.terms;
  });

  return map;
}

function applyPerformanceData() {
  if (!currentMetrics.length) {
    alert("Please generate a graph first.");
    return;
  }

  if (!activeGradeCsvText.trim()) {
    alert("Please upload performance data or load sample data first.");
    return;
  }

  const mode = document.getElementById("performanceMode").value;

  try {
    if (mode === "aggregated") {
      gradeDataMap = parseAggregatedPerformanceCSV(activeGradeCsvText);
    } else {
      const mapping = {
        studentId: document.getElementById("studentIdColumn").value.trim(),
        course: document.getElementById("courseColumn").value.trim(),
        term: document.getElementById("termColumn").value.trim(),
        grade: document.getElementById("gradeColumn").value.trim()
      };

      if (!mapping.studentId || !mapping.course || !mapping.term || !mapping.grade) {
        alert("Please fill in all transcript column names before applying transcript data.");
        return;
      }

      gradeDataMap = parseTranscriptPerformanceCSV(activeGradeCsvText, mapping);
    }

    const joined = currentMetrics
      .filter((m) => gradeDataMap[m.course])
      .map((m) => {
        const perf = gradeDataMap[m.course];
        const passRate = perf.passRate;
        const riskScore = Number((m.reach * (1 - passRate)).toFixed(4));

        return {
          course: m.course,
          passRate: passRate,
          attempts: perf.attempts,
          passes: perf.passes,
          reach: m.reach,
          outDegree: m.outDegree,
          betweenness: m.betweenness,
          normalizedBetweenness: m.normalizedBetweenness,
          riskScore: riskScore
        };
      })
      .sort((a, b) => b.riskScore - a.riskScore);

    let output = "";
    joined.forEach((row) => {
      output += `${row.course} | PassRate: ${row.passRate} | Attempts: ${row.attempts ?? "NA"} | Passes: ${row.passes ?? "NA"} | OutDegree: ${row.outDegree} | Reach: ${row.reach} | Betweenness: ${row.betweenness} | NormBetweenness: ${row.normalizedBetweenness} | RiskScore: ${row.riskScore}\n`;
    });

    const panel = document.getElementById("jointAnalysisOutput");
    if (panel) {
      panel.innerText = output || "No matching performance data found for the current graph.";
    }
  } catch (err) {
    alert(err.message);
  }
}
function updateSourceLabel() {
  document.getElementById("activeSource").innerText = activeSourceLabel;
}

function updateCurrentView(text) {
  document.getElementById("currentView").innerText = text;
}

function parseCSV(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((row) => row.split(/[\t,]+/).map((cell) => cell.trim()));
}

function getMajorPrefix(courseCode) {
  const match = String(courseCode).match(/^[A-Za-z]+/);
  return match ? match[0].toUpperCase() : "OTHER";
}

function deduplicateEdges(edges) {
  const seen = new Set();
  const unique = [];

  edges.forEach((e) => {
    const key = `${e.source}->${e.target}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(e);
    }
  });

  return unique;
}

function generateGraph() {
  const text = document.getElementById("csvInput").value.trim();

  if (!text) {
    alert("Please upload a CSV file or load sample data first.");
    return;
  }

  const rows = parseCSV(text);
  const nodes = new Set();
  const edges = [];

  let startIndex = 0;
  if (rows.length > 0) {
    const firstCell = (rows[0][0] || "").toLowerCase();
    if (firstCell === "course") {
      startIndex = 1;
    }
  }

  for (let i = startIndex; i < rows.length; i++) {
    const course = rows[i][0];
    if (!course) continue;

    nodes.add(course);

    for (let j = 1; j < rows[i].length; j++) {
      const prereq = rows[i][j];
      if (prereq) {
        nodes.add(prereq);
        edges.push({ source: prereq, target: course });
      }
    }
  }

  fullNodes = Array.from(nodes).sort();
  fullEdges = deduplicateEdges(edges);

  currentMajor = null;
  lpigApplied = false;
  lpigThresholdUsed = null;

  setBaseView(fullNodes, fullEdges, "Full CPN");
  restoreBaseView();

  populateMajorList(fullNodes);
  highlightActiveMajorButton(null);
}

function setBaseView(nodes, edges, label) {
  baseViewNodes = [...nodes];
  baseViewEdges = [...edges];
  baseViewLabel = label;
}

function restoreBaseView() {
  currentNodes = [...baseViewNodes];
  currentEdges = [...baseViewEdges];
  calculateMetrics(currentNodes, currentEdges);
  drawGraph(currentNodes, currentEdges);
  updateCurrentView(baseViewLabel);
}

function buildAdjacency(nodes, edges) {
  const adj = {};
  nodes.forEach((n) => {
    adj[n] = [];
  });

  edges.forEach((e) => {
    if (adj[e.source]) {
      adj[e.source].push(e.target);
    }
  });

  return adj;
}

function computeBetweennessCentrality(nodes, edges) {
  const adj = buildAdjacency(nodes, edges);
  const CB = {};

  nodes.forEach((v) => {
    CB[v] = 0;
  });

  nodes.forEach((s) => {
    const S = [];
    const P = {};
    const sigma = {};
    const dist = {};

    nodes.forEach((v) => {
      P[v] = [];
      sigma[v] = 0;
      dist[v] = -1;
    });

    sigma[s] = 1;
    dist[s] = 0;

    const Q = [s];

    while (Q.length > 0) {
      const v = Q.shift();
      S.push(v);

      adj[v].forEach((w) => {
        if (dist[w] < 0) {
          Q.push(w);
          dist[w] = dist[v] + 1;
        }

        if (dist[w] === dist[v] + 1) {
          sigma[w] += sigma[v];
          P[w].push(v);
        }
      });
    }

    const delta = {};
    nodes.forEach((v) => {
      delta[v] = 0;
    });

    while (S.length > 0) {
      const w = S.pop();

      P[w].forEach((v) => {
        if (sigma[w] !== 0) {
          delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
        }
      });

      if (w !== s) {
        CB[w] += delta[w];
      }
    }
  });

  return CB;
}

function calculateMetrics(nodes, edges) {
  const outDegree = {};
  const adj = {};

  nodes.forEach((n) => {
    outDegree[n] = 0;
    adj[n] = [];
  });

  edges.forEach((e) => {
    if (adj[e.source]) {
      outDegree[e.source]++;
      adj[e.source].push(e.target);
    }
  });

  function bfs(start) {
    const visited = new Set();
    const queue = [...adj[start]];

    while (queue.length > 0) {
      const current = queue.shift();

      if (!visited.has(current)) {
        visited.add(current);

        for (const next of adj[current]) {
          if (!visited.has(next)) {
            queue.push(next);
          }
        }
      }
    }

    return visited.size;
  }

  const rawBetweenness = computeBetweennessCentrality(nodes, edges);

  const n = nodes.length;
  const normalizationFactor = (n > 2) ? ((n - 1) * (n - 2)) : 1;

  const metrics = nodes.map((node) => ({
    course: node,
    outDegree: outDegree[node],
    reach: bfs(node),
    betweenness: Number(rawBetweenness[node].toFixed(3)),
    normalizedBetweenness: Number((rawBetweenness[node] / normalizationFactor).toFixed(6))
  }));

  const sortBy = document.getElementById("sortMetric").value;

  if (sortBy === "outDegree") {
    metrics.sort((a, b) => b.outDegree - a.outDegree || a.course.localeCompare(b.course));
  } else if (sortBy === "reach") {
    metrics.sort((a, b) => b.reach - a.reach || a.course.localeCompare(b.course));
  } else if (sortBy === "betweenness") {
    metrics.sort((a, b) => b.betweenness - a.betweenness || a.course.localeCompare(b.course));
  } else if (sortBy === "normalizedBetweenness") {
    metrics.sort((a, b) => b.normalizedBetweenness - a.normalizedBetweenness || a.course.localeCompare(b.course));
  } else {
    metrics.sort((a, b) => a.course.localeCompare(b.course));
  }

  currentMetrics = metrics;

  let output = "";
  metrics.forEach((m) => {
    output += `${m.course} | OutDegree: ${m.outDegree} | Reach: ${m.reach} | Betweenness: ${m.betweenness} | Normalized Betweenness: ${m.normalizedBetweenness}\n`;
  });

  document.getElementById("metrics").innerText = output;
}

function drawGraph(nodes, edges) {
  const metricMap = {};
  currentMetrics.forEach((m) => {
    metricMap[m.course] = m;
  });

  const elements = [];

  nodes.forEach((n) => {
    const m = metricMap[n] || { outDegree: 0, reach: 0, betweenness: 0, normalizedBetweenness: 0 };
    elements.push({
      data: {
        id: n,
        label: n,
        major: getMajorPrefix(n),
        outDegree: m.outDegree,
        reach: m.reach,
        betweenness: m.betweenness,
        normalizedBetweenness: m.normalizedBetweenness
      }
    });
  });

  edges.forEach((e) => {
    elements.push({
      data: {
        id: `${e.source}->${e.target}`,
        source: e.source,
        target: e.target
      }
    });
  });

  if (cyInstance) {
    cyInstance.destroy();
  }

  cyInstance = cytoscape({
    container: document.getElementById("cy"),
    elements: elements,
    style: [
      {
        selector: "node",
        style: {
          label: "data(label)",
          "background-color": "#4CAF50",
          color: "#ffffff",
          "text-valign": "center",
          "text-halign": "center",
          "font-size": "14px",
          "text-wrap": "wrap",
          "text-max-width": "110px",
          padding: "12px",
          shape: "round-rectangle",
          width: 50,
          height: 36,
          "border-width": 1,
          "border-color": "#2e7d32"
        }
      },
      {
        selector: "edge",
        style: {
          width: 3,
          "curve-style": "bezier",
          "target-arrow-shape": "triangle",
          "line-color": "#9ca3af",
          "target-arrow-color": "#9ca3af"
        }
      }
    ],
    layout: {
      name: "dagre",
      rankDir: "LR",
      nodeSep: 40,
      rankSep: 80,
      padding: 20
    }
  });
}

function applyVisualMapping() {
  if (!cyInstance || !currentMetrics.length) {
    alert("Please generate a graph first.");
    return;
  }

  const visualMetric = document.getElementById("visualMetric").value;
  if (visualMetric === "none") {
    resetVisualMapping();
    return;
  }

  const values = currentMetrics.map((m) => Number(m[visualMetric]) || 0);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);

  if (minVal === maxVal) {
    cyInstance.style()
      .selector("node")
      .style("width", 70)
      .style("height", 44)
      .style("background-color", "#2563eb")
      .update();
    return;
  }

  cyInstance.style()
    .selector("node")
    .style("width", `mapData(${visualMetric}, ${minVal}, ${maxVal}, 50, 140)`)
    .style("height", `mapData(${visualMetric}, ${minVal}, ${maxVal}, 36, 80)`)
    .style("background-color", `mapData(${visualMetric}, ${minVal}, ${maxVal}, #93c5fd, #1d4ed8)`)
    .update();
}

function resetVisualMapping() {
  if (!cyInstance) return;

  cyInstance.style()
    .selector("node")
    .style("width", 50)
    .style("height", 36)
    .style("background-color", "#4CAF50")
    .update();
}

function recalculateCurrentMetrics() {
  if (!currentNodes.length) {
    alert("Please generate a graph first.");
    return;
  }

  calculateMetrics(currentNodes, currentEdges);
  drawGraph(currentNodes, currentEdges);
}

function populateMajorList(nodes) {
  const majors = Array.from(new Set(nodes.map(getMajorPrefix))).sort();
  const majorList = document.getElementById("majorList");
  majorList.innerHTML = "";

  if (majors.length === 0) {
    majorList.innerHTML = `<div class="empty-text">Upload or load data first</div>`;
    return;
  }

  majors.forEach((major) => {
    const button = document.createElement("button");
    button.className = "major-item";
    button.textContent = major;
    button.dataset.major = major;
    button.onclick = () => showMajorSubgraph(major);
    majorList.appendChild(button);
  });
}

function highlightActiveMajorButton(major) {
  const buttons = document.querySelectorAll(".major-item");
  buttons.forEach((btn) => {
    if (major && btn.dataset.major === major) {
      btn.classList.add("active");
    } else {
      btn.classList.remove("active");
    }
  });
}

function showMajorSubgraph(selectedMajor) {
  if (!fullNodes.length) {
    alert("Please generate the full graph first.");
    return;
  }

  const reverseAdj = {};
  fullNodes.forEach((n) => {
    reverseAdj[n] = [];
  });

  fullEdges.forEach((e) => {
    if (reverseAdj[e.target]) {
      reverseAdj[e.target].push(e.source);
    }
  });

  const keep = new Set();
  const queue = [];

  fullNodes.forEach((node) => {
    if (getMajorPrefix(node) === selectedMajor) {
      keep.add(node);
      queue.push(node);
    }
  });

  while (queue.length > 0) {
    const current = queue.shift();
    const parents = reverseAdj[current] || [];

    parents.forEach((prev) => {
      if (!keep.has(prev)) {
        keep.add(prev);
        queue.push(prev);
      }
    });
  }

  const filteredNodes = fullNodes.filter((n) => keep.has(n));
  const filteredEdges = fullEdges.filter(
    (e) => keep.has(e.source) && keep.has(e.target)
  );

  currentMajor = selectedMajor;
  lpigApplied = false;
  lpigThresholdUsed = null;

  setBaseView(filteredNodes, filteredEdges, `MIG_R for ${selectedMajor}`);
  restoreBaseView();
  highlightActiveMajorButton(selectedMajor);
}

function showFullGraph() {
  if (!fullNodes.length) {
    alert("Please generate the graph first.");
    return;
  }

  currentMajor = null;
  lpigApplied = false;
  lpigThresholdUsed = null;

  setBaseView(fullNodes, fullEdges, "Full CPN");
  restoreBaseView();
  highlightActiveMajorButton(null);
}

function topologicalOrder(nodes, edges) {
  const nodeSet = new Set(nodes);
  const indegree = {};
  const adj = {};

  nodes.forEach((n) => {
    indegree[n] = 0;
    adj[n] = [];
  });

  edges.forEach((e) => {
    if (nodeSet.has(e.source) && nodeSet.has(e.target)) {
      adj[e.source].push(e.target);
      indegree[e.target]++;
    }
  });

  const queue = [];
  nodes.forEach((n) => {
    if (indegree[n] === 0) queue.push(n);
  });

  const topo = [];
  while (queue.length > 0) {
    const current = queue.shift();
    topo.push(current);

    adj[current].forEach((next) => {
      indegree[next]--;
      if (indegree[next] === 0) {
        queue.push(next);
      }
    });
  }

  return { topo, adj };
}

function computeLPIG(nodes, edges, threshold) {
  const { topo, adj } = topologicalOrder(nodes, edges);

  if (topo.length !== nodes.length) {
    return { nodes: [], edges: [] };
  }

  const longestFromStart = {};
  nodes.forEach((n) => {
    longestFromStart[n] = 0;
  });

  topo.forEach((u) => {
    adj[u].forEach((v) => {
      longestFromStart[v] = Math.max(longestFromStart[v], longestFromStart[u] + 1);
    });
  });

  const longestToEnd = {};
  nodes.forEach((n) => {
    longestToEnd[n] = 0;
  });

  for (let i = topo.length - 1; i >= 0; i--) {
    const u = topo[i];
    adj[u].forEach((v) => {
      longestToEnd[u] = Math.max(longestToEnd[u], longestToEnd[v] + 1);
    });
  }

  const keep = new Set();
  nodes.forEach((n) => {
    const totalPathLength = longestFromStart[n] + longestToEnd[n];
    if (totalPathLength >= threshold) {
      keep.add(n);
    }
  });

  const filteredNodes = nodes.filter((n) => keep.has(n));
  const filteredEdges = edges.filter((e) => keep.has(e.source) && keep.has(e.target));

  return { nodes: filteredNodes, edges: filteredEdges };
}

function applyLPIG() {
  if (!baseViewNodes.length) {
    alert("Please generate a graph first.");
    return;
  }

  //const thresholdValue = Number(document.getElementById("lpigThreshold").value);
  const inputValue = document.getElementById("lpigThreshold").value;
  const thresholdValue = inputValue ? Number(inputValue) : 3;


  if (!Number.isInteger(thresholdValue) || thresholdValue < 0) {
    alert("Please enter a valid non-negative integer threshold.");
    return;
  }

  const result = computeLPIG(baseViewNodes, baseViewEdges, thresholdValue);

  currentNodes = [...result.nodes];
  currentEdges = [...result.edges];
  lpigApplied = true;
  lpigThresholdUsed = thresholdValue;

  calculateMetrics(currentNodes, currentEdges);
  drawGraph(currentNodes, currentEdges);

  const label = `${baseViewLabel} + LPIG(t=${thresholdValue})`;
  updateCurrentView(label);
}

function resetLPIG() {
  if (!baseViewNodes.length) {
    alert("Please generate a graph first.");
    return;
  }

  lpigApplied = false;
  lpigThresholdUsed = null;
  restoreBaseView();
}

function toGML(nodes, edges) {
  const idMap = {};
  nodes.forEach((node, index) => {
    idMap[node] = index;
  });

  const metricMap = {};
  currentMetrics.forEach((m) => {
    metricMap[m.course] = m;
  });

  let gml = "graph [\n";
  gml += "  directed 1\n";

  nodes.forEach((node) => {
    const m = metricMap[node] || {
      outDegree: 0,
      reach: 0,
      betweenness: 0,
      normalizedBetweenness: 0
    };

    gml += "  node [\n";
    gml += `    id ${idMap[node]}\n`;
    gml += `    label "${escapeGML(node)}"\n`;
    gml += `    major "${escapeGML(getMajorPrefix(node))}"\n`;
    gml += `    outDegree ${Number(m.outDegree)}\n`;
    gml += `    reach ${Number(m.reach)}\n`;
    gml += `    betweenness ${Number(m.betweenness).toFixed(6)}\n`;
    gml += `    normalizedBetweenness ${Number(m.normalizedBetweenness).toFixed(6)}\n`;
    gml += "  ]\n";
  });

  edges.forEach((edge) => {
    gml += "  edge [\n";
    gml += `    source ${idMap[edge.source]}\n`;
    gml += `    target ${idMap[edge.target]}\n`;
    gml += "  ]\n";
  });

  gml += "]\n";
  return gml;
}

function escapeGML(text) {
  return String(text).replace(/"/g, '\\"');
}

function downloadTextFile(filename, content, mimeType = "text/plain") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  URL.revokeObjectURL(url);
}

function downloadCurrentGML() {
  if (!currentNodes.length) {
    alert("Please generate a graph first.");
    return;
  }

  let suffix = currentMajor ? `${currentMajor}_MIG_R` : "full_CPN";
  if (lpigApplied) {
    suffix += `_LPIG_t${lpigThresholdUsed}`;
  }

  const gml = toGML(currentNodes, currentEdges);
  downloadTextFile(`${suffix}.gml`, gml, "text/plain");
}

function metricsToCSV(metrics) {
  let csv = "course,outDegree,reach,betweenness,normalizedBetweenness\n";
  metrics.forEach((m) => {
    csv += `${m.course},${m.outDegree},${m.reach},${m.betweenness},${m.normalizedBetweenness}\n`;
  });
  return csv;
}

function downloadCurrentMetricsCSV() {
  if (!currentMetrics.length) {
    alert("Please generate a graph first.");
    return;
  }

  let suffix = currentMajor ? `${currentMajor}_metrics` : "full_CPN_metrics";
  if (lpigApplied) {
    suffix += `_LPIG_t${lpigThresholdUsed}`;
  }

  const csv = metricsToCSV(currentMetrics);
  downloadTextFile(`${suffix}.csv`, csv, "text/csv");
}

function loadSample() {
  const sample = `course,prereq1,prereq2
CS140,MATH125,
CS150,CS140,
CS240,CS150,
CS314,CS240,MATH152
MATH125,,
MATH152,MATH125,`;

  activeCsvText = sample;
  activeSourceLabel = "Sample data";
  document.getElementById("csvInput").value = sample;
  updateSourceLabel();
}

function clearAllData() {
  activeCsvText = "";
  activeSourceLabel = "None";

  fullNodes = [];
  fullEdges = [];
  currentNodes = [];
  currentEdges = [];
  currentMajor = null;
  currentMetrics = [];
  baseViewNodes = [];
  baseViewEdges = [];
  baseViewLabel = "Full CPN";
  lpigApplied = false;
  lpigThresholdUsed = null;

  document.getElementById("csvInput").value = "";
  document.getElementById("metrics").innerText = "";
  document.getElementById("fullCsvFile").value = "";
  document.getElementById("majorCsvFile").value = "";
  document.getElementById("majorList").innerHTML = `<div class="empty-text">Upload or load data first</div>`;
  document.getElementById("sortMetric").value = "name";
  document.getElementById("lpigThreshold").value = "";

  const visualMetric = document.getElementById("visualMetric");
  if (visualMetric) visualMetric.value = "none";

  updateSourceLabel();
  updateCurrentView("Full CPN");

  if (cyInstance) {
    cyInstance.destroy();
    cyInstance = null;
  }
  activeGradeCsvText = "";
gradeDataMap = {};

const jointOutput = document.getElementById("jointAnalysisOutput");
if (jointOutput) jointOutput.innerText = "";

const gradeCsvFile = document.getElementById("gradeCsvFile");
if (gradeCsvFile) gradeCsvFile.value = "";

const performanceMode = document.getElementById("performanceMode");
if (performanceMode) performanceMode.value = "aggregated";

const studentIdColumn = document.getElementById("studentIdColumn");
const courseColumn = document.getElementById("courseColumn");
const termColumn = document.getElementById("termColumn");
const gradeColumn = document.getElementById("gradeColumn");

if (studentIdColumn) studentIdColumn.value = "";
if (courseColumn) courseColumn.value = "";
if (termColumn) termColumn.value = "";
if (gradeColumn) gradeColumn.value = "";
}