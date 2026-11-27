/*
  RetinaCare AI - backend
  - Serves the website from /public
  - REST API for doctors, patients and appointments (JSON files in /data)
  - /api/chat : chatbot. Uses the Anthropic API when ANTHROPIC_API_KEY is set,
                otherwise falls back to a built-in rule-based assistant.
*/
require("dotenv").config();
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

/* ---------- tiny JSON "database" ---------- */
function readData(file) {
  const full = path.join(DATA_DIR, file);
  if (!fs.existsSync(full)) return [];
  try {
    return JSON.parse(fs.readFileSync(full, "utf8"));
  } catch (e) {
    return [];
  }
}
function writeData(file, data) {
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2));
}
function newId(prefix) {
  return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
}
const clean = (v, max = 200) => String(v == null ? "" : v).trim().slice(0, max);

/* ---------- Doctors ---------- */
app.get("/api/doctors", (req, res) => {
  res.json(readData("doctors.json"));
});

/* ---------- Patients ---------- */
app.get("/api/patients", (req, res) => {
  res.json(readData("patients.json"));
});

app.post("/api/patients", (req, res) => {
  const b = req.body || {};
  const name = clean(b.name, 80);
  const age = Number(b.age);
  if (!name || !age || age < 1 || age > 120) {
    return res.status(400).json({ error: "Valid name and age are required." });
  }
  const patient = {
    id: newId("p"),
    name,
    age,
    gender: clean(b.gender, 20) || "Not stated",
    phone: clean(b.phone, 15),
    village: clean(b.village, 80),
    diabetesYears: Number(b.diabetesYears) || 0,
    hba1c: Number(b.hba1c) || null,
    drLevel: Math.min(4, Math.max(0, Number(b.drLevel) || 0)),
    status: "Screened",
    doctorId: "",
    notes: clean(b.notes, 500),
  };
  if (patient.drLevel >= 2) patient.status = "Pending review";
  const list = readData("patients.json");
  list.unshift(patient);
  writeData("patients.json", list);
  res.status(201).json(patient);
});

app.patch("/api/patients/:id", (req, res) => {
  const list = readData("patients.json");
  const p = list.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: "Patient not found." });
  const b = req.body || {};
  if (b.status !== undefined) p.status = clean(b.status, 40);
  if (b.doctorId !== undefined) {
    p.doctorId = clean(b.doctorId, 20);
    if (p.doctorId) p.status = "Referred";
  }
  if (b.notes !== undefined) p.notes = clean(b.notes, 500);
  writeData("patients.json", list);
  res.json(p);
});

app.delete("/api/patients/:id", (req, res) => {
  const list = readData("patients.json");
  const next = list.filter((x) => x.id !== req.params.id);
  if (next.length === list.length) return res.status(404).json({ error: "Patient not found." });
  writeData("patients.json", next);
  res.json({ ok: true });
});

/* ---------- Appointments ---------- */
app.get("/api/appointments", (req, res) => {
  res.json(readData("appointments.json"));
});

app.post("/api/appointments", (req, res) => {
  const b = req.body || {};
  const doctors = readData("doctors.json");
  const doctor = doctors.find((d) => d.id === b.doctorId);
  if (!doctor) return res.status(400).json({ error: "Please choose a valid doctor." });
  const patientName = clean(b.patientName, 80);
  const date = clean(b.date, 12);
  if (!patientName || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "Patient name and a valid date are required." });
  }
  const appt = {
    id: newId("a"),
    doctorId: doctor.id,
    doctorName: doctor.name,
    patientName,
    patientId: clean(b.patientId, 20),
    phone: clean(b.phone, 15),
    date,
    mode: b.mode === "Telemedicine" ? "Telemedicine" : "In-person",
    reason: clean(b.reason, 300),
    status: "Confirmed",
    createdAt: new Date().toISOString(),
  };
  const list = readData("appointments.json");
  list.unshift(appt);
  writeData("appointments.json", list);

  // keep the patient record in sync
  if (appt.patientId) {
    const patients = readData("patients.json");
    const p = patients.find((x) => x.id === appt.patientId);
    if (p) {
      p.doctorId = doctor.id;
      p.status = "Referred";
      writeData("patients.json", patients);
    }
  }
  res.status(201).json(appt);
});

/* ---------- Chatbot ---------- */
function buildSystemPrompt() {
  const doctors = readData("doctors.json")
    .map(
      (d) =>
        `- ${d.name} (${d.specialty}), ${d.hospital}, ${d.city}; available ${d.available.join("/")}; ` +
        `fee Rs ${d.fee}; telemedicine: ${d.telemedicine ? "yes" : "no"}`
    )
    .join("\n");
  return `You are "RetinaCare Assistant", a friendly helper inside an AI diabetic retinopathy (DR) screening website used at primary health centres in India.

You help with:
- Explaining diabetic retinopathy in simple language (levels 0-4: no DR, mild NPDR, moderate NPDR, severe NPDR, proliferative DR; referable DR = level 2 or higher).
- Explaining how to use the site: upload a fundus (retina) photo, quality check, AI analysis, Grad-CAM heatmap, screening report, clinician review.
- Preventive advice: blood sugar and blood pressure control, annual eye screening, not smoking.
- Helping users find a suitable doctor from the directory below and how to book an appointment from the "Specialist Doctors" page.

Rules:
- You are NOT a doctor. Never give a diagnosis or prescribe medicine or doses. Say that the final decision belongs to a qualified ophthalmologist.
- Sudden vision loss, a curtain or shadow over vision, severe eye pain, or many new floaters/flashes are emergencies: tell the person to go to the nearest eye hospital or emergency immediately.
- Keep answers short (under 120 words), warm and simple. Reply in the same language the user writes in (English, Hindi or Punjabi).
- Only recommend doctors from this directory (sample data):
${doctors}
- The values shown on the site's results are prototype/simulated; mention this if asked how accurate they are.`;
}

function ruleBasedReply(text) {
  const t = text.toLowerCase();
  const doctors = readData("doctors.json");

  if (/(sudden|curtain|shadow|can'?t see|cannot see|lost vision|severe pain|flash)/.test(t)) {
    return "⚠️ Sudden vision loss, a shadow/curtain in your vision, flashes or severe eye pain can be an emergency. Please go to the nearest eye hospital or emergency department right now. Do not wait for a screening appointment.";
  }
  if (/(doctor|specialist|appointment|book|ophthalm|retina)/.test(t)) {
    const city = ["ludhiana", "chandigarh", "jalandhar", "amritsar", "patiala"].find((c) => t.includes(c));
    const list = doctors.filter((d) => !city || d.city.toLowerCase() === city).slice(0, 3);
    if (list.length) {
      return (
        "Here are some specialists from our directory:\n" +
        list.map((d) => `• ${d.name} – ${d.specialty}, ${d.city} (₹${d.fee})`).join("\n") +
        "\nOpen the “Specialist Doctors” page and press “Book” to make an appointment."
      );
    }
  }
  if (/(level|stage|grade|npdr|pdr|severity)/.test(t)) {
    return "DR is graded 0–4: 0 = no DR, 1 = mild, 2 = moderate, 3 = severe non-proliferative, 4 = proliferative. Level 2 or higher is called “referable” – the patient should be reviewed by an ophthalmologist.";
  }
  if (/(grad.?cam|heatmap|attention|explain)/.test(t)) {
    return "The Grad-CAM heatmap shows which parts of the retina the AI looked at most. Red/yellow areas = high attention (often lesions like haemorrhages or exudates). It helps the doctor verify the result quickly.";
  }
  if (/(upload|image|fundus|photo|how to use|how do i)/.test(t)) {
    return "1) Go to Screening. 2) Upload a clear fundus (retina) photo. 3) The system checks quality. 4) AI analysis runs and shows severity, lesions and a heatmap. 5) A doctor reviews and confirms. Ordinary photos are rejected automatically.";
  }
  if (/(prevent|diet|sugar|control|avoid|care)/.test(t)) {
    return "To protect your eyes: keep blood sugar (HbA1c) and blood pressure under control, take medicines regularly, avoid smoking, and get a retinal screening at least once a year – even if your vision seems fine.";
  }
  if (/(what is|retinopathy|dr\b)/.test(t)) {
    return "Diabetic retinopathy is damage to the tiny blood vessels in the retina caused by long-term high blood sugar. It often has no symptoms early on, which is why regular screening matters. Early treatment can prevent most vision loss.";
  }
  if (/(accura|reliable|trust|diagnos)/.test(t)) {
    return "This is a prototype: the numbers shown are simulated and it is not a medical diagnosis. In a real deployment, an ophthalmologist always confirms the AI result.";
  }
  if (/^(hi|hello|hey|namaste|sat sri akal)/.test(t)) {
    return "Hello! 👋 I'm the RetinaCare Assistant. Ask me about diabetic retinopathy, how to use this screening tool, or finding a specialist doctor.";
  }
  return "I can help with diabetic retinopathy basics, how to use this screening tool, prevention tips, and finding a specialist doctor. Could you tell me a little more about what you need?";
}

app.post("/api/chat", async (req, res) => {
  const incoming = Array.isArray(req.body && req.body.messages) ? req.body.messages : [];
  let messages = incoming
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 2000) }))
    .filter((m) => m.content)
    .slice(-12);

  // API requires the first message to be from the user
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return res.status(400).json({ error: "Send at least one user message." });
  }
  const lastUser = messages[messages.length - 1].content;

  // Emergency wording always gets the safe canned answer first
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    return res.json({ reply: ruleBasedReply(lastUser), mode: "offline" });
  }

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: 500,
        system: buildSystemPrompt(),
        messages,
      }),
    });
    if (!r.ok) {
      const errText = await r.text();
      console.error("Anthropic API error:", r.status, errText);
      return res.json({ reply: ruleBasedReply(lastUser), mode: "fallback" });
    }
    const data = await r.json();
    const reply = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    res.json({ reply: reply || ruleBasedReply(lastUser), mode: "ai" });
  } catch (e) {
    console.error("Chat error:", e.message);
    res.json({ reply: ruleBasedReply(lastUser), mode: "fallback" });
  }
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true, aiChat: Boolean(process.env.ANTHROPIC_API_KEY) });
});

app.listen(PORT, () => {
  console.log(`RetinaCare running at http://localhost:${PORT}`);
  console.log(process.env.ANTHROPIC_API_KEY ? "Chatbot: AI mode" : "Chatbot: offline rule-based mode (add ANTHROPIC_API_KEY to .env for AI)");
});
